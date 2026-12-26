# Nexochat Mobile

Expo React Native app for Nexochat companies. Legacy package, Firebase, URL, and deployment identifiers retain the `bizchat` name for upgrade compatibility.
The authenticated company supplies the in-app company name and initials, so the same build supports multiple companies.

Sign-in uses an international mobile number plus password, without asking for a company first. If the credentials match one active company, the app enters it directly; if they match multiple companies, the user chooses a company for that session after authentication. The last successfully opened company supplies the next sign-in screen's name and initials without restricting the account to that company. Backend username compatibility remains available for legacy accounts, while the current mobile UI is streamlined for mobile-number accounts. User administration stores each employee's work-location country code and timezone; the company timezone is the default.

Company Admins can list users, create accounts, activate or suspend users, edit user details and department assignments, and set a new password. Regular users see the company People Directory.

All authenticated users can create private groups from the People screen, select active colleagues, exchange group messages and attachments, and start group audio or video calls. Video calls show the local camera preview for the host and arrange multiple remote cameras in a participant grid.

Company Admins and regular users can open People, select a colleague, and exchange stored one-to-one text messages. Socket.IO now updates online availability and message receipts immediately, with the five-second refresh retained as a fallback.

Direct-chat availability shows the receiver name in green with `Online` while connected, or in black with the last-seen time while offline. Outgoing messages use one yellow tick for sent, two yellow ticks for delivered, and two green ticks for read.

Direct Chat supports voice messages on Android, iOS, and secure web origins. Tap the microphone to record, cancel with the X button, or tap stop to send. Voice files use the same authenticated, recipient-only attachment route as private documents. Completed messages explicitly rewind for reliable replay, and web/iPhone playback loads the protected file through an authenticated local blob URL.

On web, users can attach images, PDF, text, Word, and Excel files with the paperclip button or paste a clipboard image/file directly into an open chat. Attachments are limited to 10 MB and remain recipient-only. Native iOS/Android document selection is a following milestone.

The web app includes a notification bell with unread counts and a recent-conversation inbox. Settings > Background notifications registers an authenticated Web Push subscription for message, meeting, and incoming-call alerts while Nexochat is closed. On iPhone, the user must first add Nexochat to the Home Screen in Safari and then enable notifications from the installed app. Notification taps preserve company, conversation, call, and meeting deep-link context. A polling-based foreground alert remains as a fallback for browsers without an active push subscription.

The primary workspace navigation now contains Chats, Calendar, Calls, and Settings. New Chat, Create Group, and Notifications remain available from the Chats header so the navigation change does not remove existing communication flows.

Calendar supports searching the company directory by name, job title, or department; selecting one or more participants; and creating, reviewing, and removing scheduled meetings. Meetings are company-scoped in the backend, appear in each invitee's Calendar, and send FCM plus realtime notifications after creation. Calls uses the authenticated `/api/calls/history` route to show total, outgoing, missed, audio, video, date, and duration summaries from real call records.

Native Android and iOS builds register an FCM device token after login and send it to `/api/devices/push-token`; logout revokes that token, and token refreshes are re-registered automatically. The installed web app uses the same endpoint with a serialized Web Push subscription. Native background push requires Firebase app configuration plus `FCM_SERVICE_ACCOUNT_BASE64`; web background push requires the backend VAPID variables documented in `backend/.env.production.example`. Native iOS delivery also requires an APNs authentication key uploaded to Firebase, Apple signing, and verification on a signed device build.

Users can tap their DP in the People header to choose and upload their own profile photo. Photos are limited to JPG, PNG, or WebP up to 3 MB and remain behind authenticated company-scoped API routes.

Direct Chat also includes one-to-one audio and video calling through LiveKit. Set `EXPO_PUBLIC_REALTIME_URL` when Socket.IO is hosted on a different origin and `EXPO_PUBLIC_SOCKET_IO_PATH` when the backend uses a custom proxy path. Native calling requires a development build (`npm run ios` or `npm run android`); it does not run in Expo Go because LiveKit/WebRTC contains native modules. Background native call UI is deferred, so the full incoming-call screen currently appears while Nexochat is active, with FCM supplying the background alert.

## Run

Keep the backend running on port `5001`, then:

```bash
cd mobile
npm start
```

Use `npm run ios`, `npm run android`, or `npm run web` for a specific target.

The default API address works for web and the iOS simulator. Android emulators
automatically use `http://10.0.2.2:5001/api`. For a physical phone, create
`mobile/.env` and set `EXPO_PUBLIC_API_URL` to the computer's LAN IP.

Production API for mobile builds:

```text
https://chatto.nexovantsolutions.com/api
```

This Vercel route proxies to `https://chatto.api.nexovantsolutions.com/bizchat/api` and avoids
Wi-Fi filters that block the direct API host during login/basic requests.

Production web app:

```text
https://chatto.nexovantsolutions.com
```

Latest Android release: `android/app/build/outputs/apk/release/app-release.apk` (version `1.6.5`, code `30`). This build sends recorded Android voice-message files through the native multipart file uploader instead of converting a React Native URI through `expo/fetch`.
