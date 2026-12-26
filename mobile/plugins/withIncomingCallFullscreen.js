const fs = require('node:fs');
const path = require('node:path');
const {
  AndroidConfig,
  withAndroidManifest,
  withAppBuildGradle,
  withDangerousMod,
  withMainActivity,
  withMainApplication,
} = require('expo/config-plugins');

const PACKAGE_NAME = 'com.devsoftmc.bizchat';
const SERVICE_NAME = '.IncomingCallMessagingService';
const FULL_SCREEN_PERMISSION = 'android.permission.USE_FULL_SCREEN_INTENT';

const serviceSource = `package ${PACKAGE_NAME}

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

class IncomingCallMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    if (remoteMessage.data["type"] != "incoming_call") {
      super.onMessageReceived(remoteMessage)
      return
    }

    val callId = remoteMessage.data["callId"] ?: return
    val callType = remoteMessage.data["callType"] ?: "audio"
    val title = remoteMessage.data["title"] ?: "Incoming \${callType} call"
    val body = remoteMessage.data["body"] ?: "A colleague is calling"

    createIncomingCallChannel()

    val openCallIntent = Intent(this, MainActivity::class.java).apply {
      action = ACTION_INCOMING_CALL
      flags = Intent.FLAG_ACTIVITY_NEW_TASK or
        Intent.FLAG_ACTIVITY_SINGLE_TOP or
        Intent.FLAG_ACTIVITY_CLEAR_TOP
      putExtra(EXTRA_INCOMING_CALL, true)
      putExtra(EXTRA_CALL_ID, callId)
    }
    val pendingIntent = PendingIntent.getActivity(
      this,
      notificationId(callId),
      openCallIntent,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    val notification = NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(R.drawable.notification_icon)
      .setContentTitle(title)
      .setContentText(body)
      .setCategory(NotificationCompat.CATEGORY_CALL)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setContentIntent(pendingIntent)
      .setFullScreenIntent(pendingIntent, true)
      .setOngoing(true)
      .setAutoCancel(false)
      .setTimeoutAfter(ALERT_TIMEOUT_MS)
      .setVibrate(longArrayOf(0, 700, 350, 700, 350, 700))
      .build()

    val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    notificationManager.notify(notificationId(callId), notification)
  }

  private fun createIncomingCallChannel() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return

    val ringtoneUri = Uri.parse("android.resource://$packageName/\${R.raw.incoming_ring}")
    val audioAttributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
      .build()
    val channel = NotificationChannel(
      CHANNEL_ID,
      "Incoming calls",
      NotificationManager.IMPORTANCE_HIGH
    ).apply {
      description = "Rings and opens Nexochat for incoming audio and video calls"
      lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
      enableLights(true)
      lightColor = Color.WHITE
      enableVibration(true)
      vibrationPattern = longArrayOf(0, 700, 350, 700, 350, 700)
      setSound(ringtoneUri, audioAttributes)
    }

    val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    notificationManager.createNotificationChannel(channel)
  }

  companion object {
    const val EXTRA_INCOMING_CALL = "devchat_incoming_call"
    const val EXTRA_CALL_ID = "devchat_call_id"
    private const val ACTION_INCOMING_CALL = "${PACKAGE_NAME}.INCOMING_CALL"
    private const val CHANNEL_ID = "incoming_calls_fullscreen"
    private const val ALERT_TIMEOUT_MS = 45_000L

    fun notificationId(callId: String): Int = callId.hashCode() and Int.MAX_VALUE
  }
}
`;

const permissionModuleSource = `package ${PACKAGE_NAME}

import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class IncomingCallPermissionModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {
  override fun getName(): String = "IncomingCallPermission"

  @ReactMethod
  fun canUseFullScreenIntent(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      promise.resolve(true)
      return
    }

    val notificationManager = reactContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    promise.resolve(notificationManager.canUseFullScreenIntent())
  }

  @ReactMethod
  fun openFullScreenIntentSettings(promise: Promise) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
      promise.resolve(false)
      return
    }

    try {
      val intent = Intent(
        Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
        Uri.parse("package:\${reactContext.packageName}")
      ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      reactContext.startActivity(intent)
      promise.resolve(true)
    } catch (error: Exception) {
      promise.reject("full_screen_settings_unavailable", error)
    }
  }
}
`;

const permissionPackageSource = `package ${PACKAGE_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class IncomingCallPermissionPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(IncomingCallPermissionModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`;

const recordingAudioFocusModuleSource = `package ${PACKAGE_NAME}

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class RecordingAudioFocusModule(
  private val reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {
  private val audioManager = reactContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private val focusChangeListener = AudioManager.OnAudioFocusChangeListener { }
  private var focusRequest: AudioFocusRequest? = null
  private var hasFocus = false

  override fun getName(): String = "RecordingAudioFocus"

  @ReactMethod
  fun requestExclusiveFocus(promise: Promise) {
    if (hasFocus) {
      promise.resolve(true)
      return
    }

    val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()
        )
        .setAcceptsDelayedFocusGain(false)
        .setOnAudioFocusChangeListener(focusChangeListener)
        .build()
      focusRequest = request
      audioManager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(
        focusChangeListener,
        AudioManager.STREAM_MUSIC,
        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE
      )
    }

    hasFocus = result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    promise.resolve(hasFocus)
  }

  @ReactMethod
  fun abandonFocus(promise: Promise) {
    if (hasFocus) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
      } else {
        @Suppress("DEPRECATION")
        audioManager.abandonAudioFocus(focusChangeListener)
      }
    }
    focusRequest = null
    hasFocus = false
    promise.resolve(true)
  }
}
`;

const recordingAudioFocusPackageSource = `package ${PACKAGE_NAME}

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

class RecordingAudioFocusPackage : ReactPackage {
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> {
    return listOf(RecordingAudioFocusModule(reactContext))
  }

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    return emptyList()
  }
}
`;

function addMainActivitySupport(source) {
  if (!source.includes('import android.app.NotificationManager')) {
    source = source.replace(
      'import android.os.Build',
      `import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Build`
    );
  }
  if (!source.includes('import android.view.WindowManager')) {
    source = source.replace('import android.os.Bundle', 'import android.os.Bundle\nimport android.view.WindowManager');
  }
  if (!source.includes('applyIncomingCallWindowFlags(intent)')) {
    source = source.replace(
      'setTheme(R.style.AppTheme);',
      `setTheme(R.style.AppTheme);
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    applyIncomingCallWindowFlags(intent)`
    );
  }
  if (!source.includes('override fun onNewIntent(intent: Intent)')) {
    source = source.replace(
      '  /**\n   * Returns the name of the main component registered from JavaScript.',
      `  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    applyIncomingCallWindowFlags(intent)
  }

  private fun applyIncomingCallWindowFlags(intent: Intent?) {
    if (intent?.getBooleanExtra(IncomingCallMessagingService.EXTRA_INCOMING_CALL, false) != true) return

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
          WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
      )
    }

    val callId = intent.getStringExtra(IncomingCallMessagingService.EXTRA_CALL_ID)
    if (!callId.isNullOrBlank()) {
      val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      notificationManager.cancel(IncomingCallMessagingService.notificationId(callId))
    }
  }

  /**
   * Returns the name of the main component registered from JavaScript.`
    );
  }
  return source;
}

function withIncomingCallFullscreen(config) {
  config = AndroidConfig.Permissions.withPermissions(config, [FULL_SCREEN_PERMISSION]);

  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    manifest.$['xmlns:tools'] = manifest.$['xmlns:tools'] || 'http://schemas.android.com/tools';
    const application = AndroidConfig.Manifest.getMainApplicationOrThrow(mod.modResults);
    application.service = (application.service || []).filter(
      (service) => ![
        SERVICE_NAME,
        'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService',
        'expo.modules.notifications.service.ExpoFirebaseMessagingService',
      ].includes(service.$?.['android:name'])
    );
    application.service.push(
      {
        $: {
          'android:name': 'io.invertase.firebase.messaging.ReactNativeFirebaseMessagingService',
          'tools:node': 'remove',
        },
      },
      {
        $: {
          'android:name': 'expo.modules.notifications.service.ExpoFirebaseMessagingService',
          'tools:node': 'remove',
        },
      },
      {
        $: {
          'android:name': SERVICE_NAME,
          'android:exported': 'false',
        },
        'intent-filter': [{
          $: { 'android:priority': '1000' },
          action: [{ $: { 'android:name': 'com.google.firebase.MESSAGING_EVENT' } }],
        }],
      }
    );
    return mod;
  });

  config = withMainActivity(config, (mod) => {
    mod.modResults.contents = addMainActivitySupport(mod.modResults.contents);
    return mod;
  });

  config = withMainApplication(config, (mod) => {
    if (!mod.modResults.contents.includes('add(IncomingCallPermissionPackage())')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        'PackageList(this).packages.apply {',
        `PackageList(this).packages.apply {
          add(IncomingCallPermissionPackage())`
      );
    }
    if (!mod.modResults.contents.includes('add(RecordingAudioFocusPackage())')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        'add(IncomingCallPermissionPackage())',
        `add(IncomingCallPermissionPackage())
          add(RecordingAudioFocusPackage())`
      );
    }
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('com.google.firebase:firebase-messaging')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        'implementation("com.facebook.react:react-android")',
        `implementation("com.facebook.react:react-android")
    implementation(platform("com.google.firebase:firebase-bom:34.15.0"))
    implementation("com.google.firebase:firebase-messaging")`
      );
    }
    return mod;
  });

  return withDangerousMod(config, ['android', async (mod) => {
    const sourceDir = path.join(
      mod.modRequest.platformProjectRoot,
      'app/src/main/java',
      ...PACKAGE_NAME.split('.')
    );
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.writeFileSync(path.join(sourceDir, 'IncomingCallMessagingService.kt'), serviceSource);
    fs.writeFileSync(path.join(sourceDir, 'IncomingCallPermissionModule.kt'), permissionModuleSource);
    fs.writeFileSync(path.join(sourceDir, 'IncomingCallPermissionPackage.kt'), permissionPackageSource);
    fs.writeFileSync(path.join(sourceDir, 'RecordingAudioFocusModule.kt'), recordingAudioFocusModuleSource);
    fs.writeFileSync(path.join(sourceDir, 'RecordingAudioFocusPackage.kt'), recordingAudioFocusPackageSource);
    return mod;
  }]);
}

module.exports = withIncomingCallFullscreen;
