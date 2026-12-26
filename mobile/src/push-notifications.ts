import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Alert, NativeModules, Platform } from 'react-native';
import { registerPushToken, unregisterPushToken } from './api';
import { getFirebasePushToken, listenForFirebasePushTokenChanges } from './firebase-push-token';
import type { DeviceType } from './types';

let stopTokenRefreshListener: (() => void) | null = null;
let fullScreenPermissionPromptShown = false;

type IncomingCallPermissionModule = {
  canUseFullScreenIntent: () => Promise<boolean>;
  openFullScreenIntentSettings: () => Promise<boolean>;
};

const incomingCallPermission = NativeModules.IncomingCallPermission as IncomingCallPermissionModule | undefined;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

function nativeDeviceType(): DeviceType | null {
  if (Platform.OS === 'android') return 'android';
  if (Platform.OS === 'ios') return 'ios';
  return null;
}

function nativeDeviceName() {
  return [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || Device.deviceName || undefined;
}

async function promptForFullScreenCallPermission() {
  if (Platform.OS !== 'android' || !incomingCallPermission || fullScreenPermissionPromptShown) return;

  try {
    if (await incomingCallPermission.canUseFullScreenIntent()) return;
    fullScreenPermissionPromptShown = true;
    Alert.alert(
      'Allow full-screen calls',
      'Android is currently holding incoming Nexochat calls behind the lock screen. Allow full-screen notifications so calls can wake the phone and display Answer and Decline.',
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Open settings',
          onPress: () => incomingCallPermission.openFullScreenIntentSettings().catch(() => {}),
        },
      ]
    );
  } catch {
    // Push registration must continue even if this manufacturer hides the special-access screen.
  }
}

export async function registerNativePushToken(authToken: string) {
  const deviceType = nativeDeviceType();
  if (!deviceType || !Device.isDevice) return;

  if (Platform.OS === 'android') {
    await Promise.all([
      Notifications.setNotificationChannelAsync('messages', {
        name: 'Messages',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
      }),
      Notifications.setNotificationChannelAsync('incoming_calls', {
        name: 'Incoming calls',
        description: 'Rings for incoming Nexochat audio and video calls',
        importance: Notifications.AndroidImportance.MAX,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        vibrationPattern: [0, 700, 350, 700, 350, 700],
        sound: 'incoming_ring.wav',
        audioAttributes: {
          usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE,
          contentType: Notifications.AndroidAudioContentType.SONIFICATION,
        },
      }),
    ]);
  }

  const currentPermissions = await Notifications.getPermissionsAsync();
  const finalPermissions = currentPermissions.granted
    ? currentPermissions
    : await Notifications.requestPermissionsAsync();
  if (!finalPermissions.granted) return;

  const pushToken = await getFirebasePushToken();
  await registerPushToken(authToken, pushToken, deviceType, nativeDeviceName());
  await promptForFullScreenCallPermission();

  stopTokenRefreshListener?.();
  stopTokenRefreshListener = listenForFirebasePushTokenChanges((refreshedToken) => {
    registerPushToken(authToken, refreshedToken, deviceType, nativeDeviceName()).catch(() => {});
  });
}

export async function unregisterNativePushToken(authToken: string) {
  stopTokenRefreshListener?.();
  stopTokenRefreshListener = null;

  const deviceType = nativeDeviceType();
  if (!deviceType || !Device.isDevice) return;

  const permissions = await Notifications.getPermissionsAsync();
  if (!permissions.granted) return;

  const pushToken = await getFirebasePushToken();
  await unregisterPushToken(authToken, pushToken);
}

export async function dismissConversationNotifications(conversationId: string) {
  if (Platform.OS === 'web') {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const registration = await navigator.serviceWorker.ready;
    const notifications = await registration.getNotifications({ tag: `chatto-${conversationId}` });
    notifications.forEach((notification) => notification.close());
    return;
  }

  const presented = await Notifications.getPresentedNotificationsAsync();
  const matching = presented.filter((notification) =>
    String(notification.request.content.data?.conversationId || '') === conversationId
  );
  await Promise.all(matching.map((notification) =>
    Notifications.dismissNotificationAsync(notification.request.identifier)
  ));
  if (matching.length === presented.length) {
    await Notifications.setBadgeCountAsync(0).catch(() => false);
  }
}
