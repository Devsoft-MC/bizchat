# Nexochat Backend

Express API for Nexochat, backed by PostgreSQL. Existing `bizchat` process, database, path, and environment identifiers are retained for production compatibility.

## Run Locally

```bash
cd backend
npm install
npm run dev
```

The API runs at `http://localhost:5001` by default. Port 5001 is used because
macOS AirPlay commonly occupies port 5000.

Production runs on the Contabo VPS as the systemd service `bizchat-backend`, from
`/opt/bizchat/backend`, with its settings in `/etc/bizchat/backend.env`. Do not run
`deploy/install-vps.sh` there: it is a first-install script that resets credentials.
The service is bound to `127.0.0.1:5001` and
proxied by Nginx at `https://chatto.api.nexovantsolutions.com/bizchat/api`.

## Verify

```bash
curl http://localhost:5001/api/health
curl http://localhost:5001/api/health/ready
npm test
```

## Initial Setup

`POST /api/setup` creates the first company and super admin. It works only when
the `companies` table is empty. After setup, authenticate with
`POST /api/auth/login` using the company slug, username or mobile number, and password.

## API Routes

- `GET /api/health` - API process health
- `GET /api/health/ready` - API and PostgreSQL readiness
- `POST /api/setup` - first company and super-admin setup
- Keep `/api/setup` limited to first installation; subsequent tenants must be created through authenticated `POST /api/companies`
- `POST /api/auth/login` - username or international mobile-number login with password
- `GET /api/auth/me` - current authenticated user
- `POST /api/companies` - super-admin creation of another company, its first company admin, and initial departments
- `GET|PATCH /api/companies/current` - current company
- `GET|POST /api/departments` - list or create departments
- `DELETE /api/departments/:id` - deactivate a department
- `GET|POST /api/users` - list or create company users
- `GET /api/users/directory` - active colleagues in the authenticated user's company
- `PATCH /api/users/:id` - update a company user's details, role, and departments
- `PATCH /api/users/:id/password` - set a new password for a company user
- `PATCH /api/users/:id/status` - activate, suspend, or deactivate a user
- `POST /api/conversations/direct` - create or reuse a direct conversation with an active colleague
- `GET /api/conversations` - recipient-scoped conversation inbox with latest-message preview and unread count
- `GET /api/conversations/:id/messages` - list messages for an authenticated conversation member
- `POST /api/conversations/:id/delivered` - acknowledge that the signed-in recipient device received the conversation's pending messages
- `POST /api/conversations/:id/read` - mark the signed-in recipient's unread messages as read
- `POST /api/conversations/:id/messages` - send a text message as an authenticated conversation member
- `POST /api/conversations/:id/attachments` - upload one private image, voice message, or document up to 10 MB
- `POST /api/users/me/photo` - replace the signed-in user's own JPG, PNG, or WebP profile photo up to 3 MB
- `GET /api/users/:id/photo/:fileName` - read an active colleague's profile photo within the authenticated company
- `GET /api/conversations/:id/attachments/:attachmentId` - authenticated recipient download
- `GET /api/devices/web-push-config` - return the authenticated web client's public VAPID configuration
- `POST /api/devices/push-token` - register or refresh a native FCM token or encrypted web-push subscription
- `DELETE /api/devices/push-token` - revoke the signed-in user's current device token on logout
- `GET /api/meetings` - list meetings where the signed-in user is the organizer or a participant
- `POST /api/meetings` - schedule a company-scoped meeting and notify selected participants
- `DELETE /api/meetings/:meetingId` - remove a meeting created by the signed-in organizer

Direct chats are private to exactly two active conversation members. Administrative roles do not grant access to conversations unless that administrator is one of those two recipients.
Attachment files are stored under `backend/uploads/chat` (or `CHAT_UPLOAD_DIR`) and are never served as a public static directory.
Profile photos are stored under `backend/uploads/profile-photos` (or `PROFILE_PHOTO_DIR`) and are served only through authenticated, company-scoped routes.
Audio attachments are stored through the same recipient-only route and recorded as `audio` messages. Existing databases must apply `database/migrations/002_voice_messages.sql` before deploying voice-message uploads.

Android background push requires `FCM_SERVICE_ACCOUNT_BASE64` in the private backend environment. Never commit the Firebase Admin service-account JSON. Invalid FCM tokens are automatically marked revoked after a failed delivery.

iPhone Home Screen and desktop background notifications use standard Web Push. Generate one VAPID key pair with `npx web-push generate-vapid-keys`, then set `WEB_PUSH_PUBLIC_KEY`, `WEB_PUSH_PRIVATE_KEY`, and `WEB_PUSH_SUBJECT` in the private backend environment. The public key is exposed only to authenticated clients; the private key must never be committed. Expired web subscriptions are automatically revoked after a 404/410 response.

Meeting scheduling requires `database/migrations/006_meetings.sql`. Meeting invitations reuse registered FCM device tokens and are also emitted through Socket.IO for active web/mobile sessions.

## Audio and Video Calls

Apply `database/migrations/003_livekit_calls.sql`, then configure `LIVEKIT_URL`, `LIVEKIT_API_KEY`, and `LIVEKIT_API_SECRET`. Socket.IO uses `SOCKET_IO_PATH` (default `/socket.io`). Keep all LiveKit credentials in the private backend environment.

- `GET /api/calls/incoming` - get the current ringing call
- `GET /api/calls/history` - list the signed-in user's recent calls
- `POST /api/calls` - start a one-to-one audio or video call in a direct conversation
- `POST /api/calls/:callId/respond` - accept, decline, or mark a call busy
- `POST /api/calls/:callId/token` - obtain a short-lived, room-scoped LiveKit token
- `POST /api/calls/:callId/end` - end or cancel an active call

Production must route the public Socket.IO path to this Node process and provide a TLS-enabled LiveKit endpoint reachable by mobile devices. CallKit/PushKit-style background call presentation is intentionally deferred.

The VPS deployment templates use the existing `chatto.api.nexovantsolutions.com` certificate for LiveKit WebSockets at `/rtc`, while LiveKit media uses TCP `7881` and UDP `7882`. Install `livekit-server`, copy `deploy/livekit.yaml.example` to `/etc/livekit.yaml`, install `deploy/livekit.service`, open those two media ports in both the host and provider firewalls, and keep the generated API key/secret synchronized with the private Nexochat `.env`.

## Create iCON Systems Locally

After applying `database/migrations/001_user_location.sql`, run:

```bash
npm run create-company -- --name "iCON Systems" --slug icon --country India --timezone Asia/Kolkata --admin-first Manoj --admin-last Chendran --mobile +966536547919 --email manojchendran@gmail.com --department Management
```

The command creates a strong temporary password and prints it once. Change it after the first login.

All protected routes require `Authorization: Bearer <token>`. Company scoping is
taken from the signed JWT and is never accepted from client request data.

## Studio workflow verification

Apply migrations 007 through 023 before deploying the Studio backend to an existing database.
Publishers can schedule manual posting and record the live HTTPS link in Studio.
For a connected Instagram account, they can also publish an approved destination immediately or schedule it for automatic publishing.

To enable automatic Instagram publishing, configure `STUDIO_META_APP_ID`, `STUDIO_META_APP_SECRET`,
`STUDIO_INSTAGRAM_CONFIG_ID`, and a persistent `STUDIO_SOCIAL_TOKEN_KEY` in the private backend environment.
Use the parent Meta app credentials and the Instagram Unified Login configuration ID. The configuration
must allow `instagram_content_publish`. Register the exact `STUDIO_INSTAGRAM_REDIRECT_URL` in Meta
and keep `STUDIO_PUBLIC_API_URL` publicly reachable so Meta can fetch the media during publishing.
In Studio web, an organization admin adds the exact Instagram handle and selects **Connect Instagram**.
Use an authorized tester to verify login and publication before requesting access for other organizations.

Studio schedules JPEG/PNG uploads as single-photo Instagram posts and MP4 uploads as Reels.
Install FFmpeg with the `libx264` and AAC encoders on the backend host. The service uses `ffmpeg`
from its PATH by default, or an explicit executable path in `STUDIO_FFMPEG_PATH`.
After submission, Studio converts the Reel in the background to a Fast Start MP4 with H.264 and
AAC audio when present. The original stays available for review and download. A Reel can be
scheduled while it is being prepared. The publisher waits until preparation succeeds, and a
conversion failure appears on the destination instead of sending the original MP4 to Meta.

For Facebook Page photo publishing, configure `STUDIO_FACEBOOK_CONFIG_ID` with a separate Facebook Login
for Business configuration using a User access token, Facebook Page assets, and `pages_show_list`,
`pages_read_engagement`, and `pages_manage_posts`. Register `STUDIO_FACEBOOK_REDIRECT_URL` in Meta
(production default `https://chatto.nexovantsolutions.com/facebook-connect`). In Studio, register the
Page using its numeric Page ID and connect it with an account that can create content on that Page.
Keep the Meta app secret and Page tokens on the backend. Facebook videos currently use manual posting.

For organization-level Meta Ads account discovery, configure `STUDIO_META_ADS_CONFIG_ID` with a separate
Meta Login for Business configuration, `STUDIO_META_ADS_REDIRECT_URL` with the exact registered callback
(production default `https://chatto.nexovantsolutions.com/meta-ads-connect`), and the existing Meta app
credentials and persistent `STUDIO_SOCIAL_TOKEN_KEY`. The Login for Business configuration must request
`ads_management` and `ads_read`. Each organization admin authorizes that organization's Meta business and
selects from the ad accounts available to their Meta user; tokens are stored encrypted and are never sent
to the client. Account discovery requests the account ID, name, status, currency, and timezone, but not
nested business details, which require the separate `business_management` permission. Meta Business
Verification does not grant Marketing API permissions: the app's required permissions and Marketing API
access tier must be approved before connecting production customer accounts.
Studio can search Meta's read-only city/region targeting catalog for an approved paid destination,
using an organization-selected active ad account, then persist the canonical location key into its
planning brief. This is a location lookup, not a guarantee of delivery or audience size. It does not
create campaigns, publish ads, or authorize any spend.
An organization admin can explicitly record approval of the exact current brief and the stated maximum
budget; this approval is version-bound, auditable, and invalidated by any subsequent brief edit. Recording
approval still does not submit anything to Meta or authorize an actual charge.

To include the Studio integration test, point the PostgreSQL `PGHOST`, `PGPORT`, and `PGUSER`
settings at a disposable database cluster, then run `STUDIO_TEST_DATABASE=studio_test npm test`
from `backend/`. Use a database with the current schema already installed. The test rolls back
its fixtures and mocks the transcription provider.

## Creator and reviewer workflow

Apply `database/migrations/024_studio_review_delivery.sql` before updating an existing API, then update the web client. The new approval endpoint can incur real advertising charges. The older internal approvals and paused setups have no delivery job and remain untouched.

1. The creator selects the destination, caption, delivery mode and timing, then submits the plan. Paid and Both are available for Instagram MP4 Reels. Select a Meta city or region and the linked Page if several are connected.
2. The account reviewer can request changes or edit and approve for immediate or scheduled publishing. Organic posts use the existing publisher. Unsupported accounts can use manual posting.
3. For paid plans the reviewer must be a company administrator. Confirm the ad is outside special categories and explicitly authorize the displayed lifetime amount. The server checks the configured account, Meta minimum, company cap, identity and location. A changed budget requires a fresh decision.

The worker processes a 24-hour Awareness ad using the approved video and caption. Both waits for organic publication and creates a separate ad. A scheduled campaign keeps its original end time even if processing delays delivery. The worker saves provider IDs, checks the budget, end time and child objects, then activates the ad, ad set and campaign in that order. Activation does not confirm impressions. Inspect Ads Manager for delivery, spending and any job marked `needs_review`. An uncertain write never triggers an automatic second creation attempt.

## Legacy promotion briefs and paused setups

Paid promotion briefs capture the objective, audience location, optional city radius, budget, call
to action, and schedule. Publishers can request a Meta audience estimate from a saved Facebook or
Instagram brief. Organization admins can use a selected ad account with `ads_read` to see campaign
impressions, reach, clicks, and spend.

To enable paused Facebook boost testing, set `STUDIO_META_ADS_TEST_ACCOUNT_ID` to the numeric ID of
the authorized test ad account and `STUDIO_META_ADS_TEST_BUDGET_MINOR` to its maximum lifetime
budget in the account's minor currency units. Leaving either setting blank disables creation.
Use the connected Facebook Page's published `PageID_PostID`, an approved Awareness brief for the
test account with a verified city or region and a future schedule, and a post outside Meta's Special
Ad Categories. Studio creates the campaign, ad set, and ad as paused. The creative uses the existing
Page post. The ad set uses the approved lifetime budget, schedule, and geography for Facebook.

For a paused Instagram Reels video ad, use a connected Instagram account and its connected Facebook
Page. Upload the MP4 into Studio and approve the Instagram destination. In its paid Awareness brief,
select an active account and a verified city or region, choose a start, then use Meta's minimum for
24 hours. Save and approve the brief. The admin can upload the video to the configured Meta test
account, then finish ad creation when Meta returns the processed video thumbnail. Studio uses the
approved caption and video without a call-to-action button. The campaign, ad set, and ad are paused.
After creation, use the delivery and preview check to see Meta's current status and open its preview
link when available.

If Meta setup stalls or fails, use the Studio setup reference to find the objects in Ads Manager
and reconcile the saved IDs before creating a replacement. Studio keeps one setup record per
destination and submits no automatic retries after a write could have reached Meta.
