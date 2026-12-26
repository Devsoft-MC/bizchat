import { Platform } from 'react-native';
import { getWebPushConfig, registerPushToken, unregisterPushToken } from './api';

export type WebPushState = {
  status: 'unsupported' | 'needs_install' | 'available' | 'enabled' | 'denied' | 'unconfigured';
  title: string;
  description: string;
};

const ENABLED_KEY = 'chatto_web_push_enabled';

function isIosDevice() {
  if (Platform.OS !== 'web' || typeof navigator === 'undefined') return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function isStandaloneWebApp() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches
    || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);
}

function webPushSupported() {
  return Platform.OS === 'web'
    && typeof window !== 'undefined'
    && 'Notification' in window
    && 'serviceWorker' in navigator
    && 'PushManager' in window;
}

function applicationServerKey(value: string) {
  const padding = '='.repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  return Uint8Array.from([...raw].map((character) => character.charCodeAt(0)));
}

function subscriptionToken(subscription: PushSubscription) {
  return JSON.stringify(subscription.toJSON());
}

function rememberEnabled(enabled: boolean) {
  try {
    if (enabled) window.localStorage.setItem(ENABLED_KEY, '1');
    else window.localStorage.removeItem(ENABLED_KEY);
  } catch {
    // Private browsing can disable local storage; the subscription remains authoritative.
  }
}

export function webPushSubscriptionKnown() {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(ENABLED_KEY) === '1';
  } catch {
    return false;
  }
}

export async function getWebPushState(authToken: string): Promise<WebPushState> {
  if (!webPushSupported()) {
    return { status: 'unsupported', title: 'Not supported', description: 'This browser cannot receive background notifications.' };
  }
  if (isIosDevice() && !isStandaloneWebApp()) {
    return { status: 'needs_install', title: 'Add Nexochat to Home Screen', description: 'In Safari, tap Share, choose Add to Home Screen, then open Nexochat from its icon.' };
  }
  if (Notification.permission === 'denied') {
    return { status: 'denied', title: 'Notifications blocked', description: 'Allow notifications in the phone or browser settings, then return to Nexochat.' };
  }
  const config = await getWebPushConfig(authToken);
  if (!config.enabled || !config.publicKey) {
    return { status: 'unconfigured', title: 'Server setup required', description: 'Web Push keys have not been configured on the Nexochat server.' };
  }
  if (Notification.permission !== 'granted') {
    return { status: 'available', title: 'Background notifications are off', description: 'Enable alerts for messages and incoming calls when Nexochat is closed.' };
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    rememberEnabled(false);
    return { status: 'available', title: 'Background notifications are off', description: 'Enable alerts for messages and incoming calls when Nexochat is closed.' };
  }
  rememberEnabled(true);
  return { status: 'enabled', title: 'Background notifications are on', description: 'Messages and incoming calls can alert this device while Nexochat is closed.' };
}

async function subscribe(authToken: string) {
  const config = await getWebPushConfig(authToken);
  if (!config.enabled || !config.publicKey) throw new Error('Web Push is not configured on the server.');
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  const subscription = existing || await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: applicationServerKey(config.publicKey),
  });
  await registerPushToken(authToken, subscriptionToken(subscription), 'web', navigator.userAgent.slice(0, 160));
  rememberEnabled(true);
  return subscription;
}

export async function enableWebPushNotifications(authToken: string) {
  if (!webPushSupported()) throw new Error('This browser cannot receive background notifications.');
  if (isIosDevice() && !isStandaloneWebApp()) throw new Error('Add Nexochat to the iPhone Home Screen first, then open it from the icon.');
  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notification permission was not granted.');
  await subscribe(authToken);
  return getWebPushState(authToken);
}

export async function refreshWebPushSubscription(authToken: string) {
  if (!webPushSupported() || Notification.permission !== 'granted') return;
  if (isIosDevice() && !isStandaloneWebApp()) return;
  await subscribe(authToken);
}

export async function disableWebPushNotifications(authToken: string) {
  if (!webPushSupported()) return;
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.getSubscription();
  if (subscription) {
    await unregisterPushToken(authToken, subscriptionToken(subscription)).catch(() => {});
    await subscription.unsubscribe();
  }
  rememberEnabled(false);
}
