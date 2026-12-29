# Nexochat

Nexochat is a device-first business communication platform for private collaboration within a company domain, with later support for explicitly approved external collaborators.

> Compatibility note: existing technical identifiers such as `bizchatdb`, `bizchat-api`, `/bizchat/api`, `com.devsoftmc.bizchat`, Firebase project IDs, repository paths, and deployment URLs remain unchanged during the rename so current installations and production integrations continue working.

## Current Status and Handoff — 29 December 2026

Read this section first. It is the latest record of the project, and where an older note below disagrees, this section is correct.

### Rules for anyone working on this project

- **The VPS data is final.** Local databases hold dummy data. Send only code and migrations to the VPS, never local data.
- **Production is the Contabo VPS and Vercel only**, using `chatto.nexovantsolutions.com` (web) and `chatto.api.nexovantsolutions.com` (API, live updates, calls). Do not add any other domain to the project.
- **Other live sites share the VPS.** Touch only the `bizchat-backend` service, `/opt/bizchat`, `/etc/bizchat`, the `bizchatdb` database, and the `chatto.api` Nginx site.
- **Do not run `backend/deploy/install-vps.sh` on the live server.** It is for first-time setup and would replace the settings and database password.
- **Show changes in a local preview and get the owner's approval before releasing.**
- **Release Android last**, after all other development is finished.
- **Never commit** `.env` files, keys, passwords, or personal phone numbers. The GitHub repository is currently public.
- **Resume from this handoff before coding.** Treat the completed-work ledger below as already implemented; inspect the listed code before changing it, and do not rebuild those features. No deferred item is authorized to start until the owner asks to continue.

### What is live

| Part | Status |
| --- | --- |
| Web app | Phase 1 is live on 29 December. Creators submit a posting plan per social account. Reviewers edit, request changes, approve and publish, or approve and schedule. |
| API | Release `2407efb` supports Organic, Paid and Both for Instagram MP4 Reels. A company administrator must explicitly authorize the displayed amount and confirm the ad category before paid delivery. The current account limit is ₹93.39. |
| Database | Migrations through 024 are applied. Existing posts and paused setups were not queued for activation. |
| Android | Installed apps still have the old design and cannot show the new company password prompt |
| Git | The Studio release branch is `studio-workspace-and-account-security`. `main` is still on the July release. |

### Phase 1 release on 29 December

For new posts, select the social account and timing in the editor. Each account has its own review. The reviewer can edit the caption, location or timing before deciding. Paid uses the connected account's current minimum for a 24-hour Awareness campaign. Both waits for successful organic publication, then creates a separate ad. For scheduled campaigns the selected end time remains fixed. Manual posting remains available when automatic publishing is unavailable.

The worker checks the approved amount, linked account, audience and video. Activation happens only after the campaign contents and budget are verified. Check Ads Manager for actual delivery and for any uncertain write. Historical reporting is deferred to Phase 2. Older instructions below describe legacy workflows.

The release passed 53 backend tests with isolated PostgreSQL and simulated Meta requests, TypeScript, a phone-width review test and the web build. Production readiness, authentication and the web bundle were verified without placing a new ad. The rollback backup is in `/var/backups/bizchat/pre-release-2407efb` and the previous API is in `/opt/bizchat/backend-previous-2407efb`.

### Completed on 26 December

1. **Studio foundation** (`4d5aaf6`): organization enablement, Editor/Approver roles, drafts, review and approval, social accounts, post destinations, manual scheduling and publishing, caption translation, transcription, and voice tracks.
2. **Account security** (`94786ec`):
   - Every request and socket checks that the account and company are still active.
   - Switching to another company requires that account's password.
   - Alerts and calls cross companies only between accounts the same person has proven they own (`users.account_link_id`, migration 013). An administrator password reset removes the link.
   - Signing out stops alerts on that device for every account.
3. **Server and domain cleanup**: configuration and docs now name only the Contabo VPS and the `chatto` addresses. Added an [Nginx template](backend/deploy/nginx-bizchat.conf.example). The live upload limit is 26 MB, and Web Push keys are configured on the server.
4. **New design** (`ed54c32`), built from the Google Stitch export:
   - Sign-in with one field for username or mobile number, and organization selection.
   - Workspace Home for Studio organizations. Organizations without Studio open in Team chat.
   - Organization Admin overview and Super Admin console, including suspending and reactivating a customer organization.
   - Calls ring on every screen, and answering or declining does not lose a post being written.
   - The blue `enterprise` theme is the default. The previous cream theme is still in Settings.
   - Mockup claims that are not true today, such as SOC 2, SSO, and end-to-end encryption, were left out on purpose.
5. **Caption alignment** (`d135a61`, migration 014): left, centre, right, or justify, saved with each post. It shows only inside Nexochat because social platforms display captions as plain text.
6. **Translation enabled on the live server**: `STUDIO_OPENAI_API_KEY` and `STUDIO_OPENAI_MODEL` are set in `/etc/bizchat/backend.env`. Sarvam is optional and not configured.

### Verification from the 26 December release

- All 53 backend tests passed on PostgreSQL, and the app typecheck passed.
- All 22 browser checks passed for the new design. The affected checks were run again for caption alignment.
- Translation was tested from the live server in Hindi, Tamil, Telugu, and Malayalam. One Malayalam request failed once, then four repeats succeeded; the cause was not found.
- **Not tested:** screens behind the sign-in on the live site, calls between real devices, Web Push on real phones, and transcription and voice tracks with the live key.

### Where the main code is

| Area | Files |
| --- | --- |
| Sign-in and organization selection | `mobile/src/LoginScreen.tsx`, `mobile/src/dial-codes.ts` |
| Workspace shell and Home | `mobile/src/StudioScreen.tsx`, `mobile/src/StudioHome.tsx` |
| Admin overview and Super Admin console | `mobile/src/AdminOverview.tsx`, `mobile/src/PlatformConsole.tsx` |
| Shared design parts and themes | `mobile/src/ui.tsx`, `mobile/src/theme.tsx` |
| Post editor and per-account versions | `mobile/src/StudioPosts.tsx`, `mobile/src/StudioPostDestinations.tsx` |
| Social accounts | `mobile/src/StudioSocialAccounts.tsx`, `backend/src/routes/studio-social-accounts.js` |
| Translation and audio | `backend/src/lib/studio-translation.js`, `backend/src/lib/studio-audio.js` |
| Browser checks | `mobile/scripts/visual-check.mjs` |

### Paid-promotion planning and paused-boost setup deployed on 27–28 December

The live API can save a paid-promotion brief. Meta Ads is authorized for the organization, with the active Nexovant INR ad account selected. The Nexovant Solutions Facebook Page and `@nexovantsolutions` Instagram account are both connected, and Meta confirms the Page/Instagram link. The paused Instagram Reels pilot from commit `3b707bf` is deployed. Meta's 24-hour minimum for the selected INR account is ₹93.39 (9,339 minor units); the production pilot cap is set to exactly that amount. Meta returned Punnayurkulam, Kerala as a verified location (key `2676994`). The pilot creates campaign objects as paused and provides no activation or spend workflow; no production ad has been created yet.

1. **Organic vs. paid destination choice** — promotion route is stored per approved destination. Paid-selected destinations cannot be organically scheduled, auto-published, or manually marked as posted; the background publisher claims organic destinations only. Existing organic publishing remains in place.
2. **Planning-only promotion brief** — stores objective, country/area, optional radius, proposed total budget/currency, call to action, and schedule. The radius is descriptive planning data only, not an applied Meta radius target.
3. **Organization-scoped Meta Ads connection and account selection** — admin-only OAuth/account discovery, encrypted organization token storage, and selected-account inventory are implemented. The token is not sent to the mobile client.
4. **Canonical city/region lookup** — authorized publishers can make a read-only Meta targeting-catalog search and save a returned city/region key with the brief. A successful lookup is not a delivery or audience guarantee.
5. **Internal budget approval** — an organization admin can approve the exact saved brief version and proposed maximum budget. The approval is auditable, becomes non-current when the brief changes, and can be revoked with a reason. It is not Meta authorization or spend consent.
6. **Schema and verification** — migrations 017–021 passed rehearsal against a disposable PostgreSQL database created from the pre-promotion schema, then were applied to production. Migration 022 adds company-scoped Meta setup records; migration 023 adds Instagram video-ad run state. Both are applied on production. All 53 backend tests passed with the PostgreSQL Studio workflow enabled, including mocked Meta account, reporting, audience, Facebook paused boost, and Instagram Reels paused-ad requests. Mobile typecheck and web export passed. On production, the active INR account's ₹93.39 minimum, linked Page/Instagram identity, and Punnayurkulam location were checked against Meta. No campaign or ad has been created in production; the signed-in end-to-end paused setup test remains pending.

Key implementation locations: `backend/src/lib/meta-ads.js`, `backend/src/routes/studio-meta-ads.js`, `backend/src/routes/studio-paid-promotions.js`, `backend/src/routes/studio-post-destinations.js`, `backend/src/lib/studio-publisher.js`, `mobile/src/StudioPostDestinations.tsx`, `mobile/src/StudioSocialAccounts.tsx`, `mobile/src/api.ts`, `database/migrations/017_studio_destination_promotion_mode.sql` through `database/migrations/021_studio_paid_promotion_approvals.sql`, and `backend/test/studio-workflow.test.js`. The backend and database READMEs contain operational/API details.

### Studio workflow and 28 December web release

- On a phone, open Nexochat in the web browser. Under **More → My drafts**, open a destination version, choose **Edit caption → Save**, then **Submit destination**. An approver can approve it from **More → Content review**. The approved destination then appears under **More → Ready to publish**.
- For organic publishing, **Schedule post** schedules automatic delivery when the social account and media format support it. **Post manually** opens the manual workflow. Publish the approved media and caption in the social app, then return and choose **Save published link**. Fully published source posts and destination versions are filtered out of Create. A post with unfinished destination versions remains there.
- For paid planning, open an approved, unpublished destination and choose **Choose paid promotion → Configure paid campaign brief**. Save a basic plan with a country, city or region, budget, and schedule. A typed area is a planning note. Verified targets and internal budget approval require a configured Meta Ads connection, a selected active account, and a verified location.
- Choose a country by name from a searchable list of 249 countries and territories. The form saves the ISO code automatically. Objective, account, radius, currency and call to action use selectors. Start and end use browser date and time pickers in the device time zone. The budget amount stays editable. The layout was checked at 320 px, and approval is offered only when the saved brief meets the prerequisites.
- Promotion controls appear when the API reports paid-promotion support. The web build, typecheck, phone-width paid form submission check and organic manual publishing check passed. The selectors are in `mobile/src/StudioPostDestinations.tsx` and `mobile/src/campaign-countries.ts`. The browser checks are in `mobile/scripts/visual-check.mjs`.
- Open a saved draft in the editor and choose **Remove draft**. Choose **Confirm removal** to delete the draft or **Keep draft** to continue editing.

### Paid-promotion work deliberately deferred — do these later only

**Do not begin any item below unless the owner explicitly asks to continue.** Continue from this list and the implementation locations above; first inspect current code and Meta's current review state, then implement only the newly requested item. Do not recreate completed items 1–6 above.

- [ ] Configure and verify the Meta Ads Login for Business configuration, callback URL, private backend environment, and real organization authorization. Do not read or expose `.env` secrets.
- [ ] Complete Meta App Review and Marketing API access-tier approval for the required permissions. The last user-shared dashboard state showed `ads_management`, `ads_read`, and the access tier as staged/ready for testing, not submitted/approved. Business Verification was verified, but that alone does not grant API access.
- [x] Phase 1 adds authorized Instagram Reel activation. Legacy paused boosts keep their original behavior.
- [ ] Verify production Meta configuration and a signed-in organization workflow only after the app permissions, Login for Business configuration, callback, and test account are approved.
- [ ] Reconcile any partial paused-boost setup in Ads Manager before manual action. Studio stores returned object IDs and will not automatically retry a write with an unknown outcome.

### Phase 2 — Paid post performance history (planned)

- [ ] Save timestamped Meta reports for each paid post, linked to its organization, social account, campaign, ad set and ad. Keep the reporting period, campaign schedule, currency, budget, amount spent, impressions, reach, clicks and Meta delivery status at each level.
- [ ] Show the latest report on the paid post and let authorized users open earlier reports after the campaign ends. Include remaining budget, percentage spent, campaign end time and last successful sync in the viewer’s time zone. Keep missing metrics distinct from reported zeros.
- [ ] Verify that a Reel activated directly in Meta shows its latest delivery status even if Studio recorded it as paused at creation. Retain the last successful report if a refresh fails and mark it as out of date.

### Other deferred project work

These items are also future work, not instructions to start now:

1. Media Library and editing organization details.
2. New layouts for Team chat, Users, and the post editor, which have only the new colours so far.
3. Dependency updates and a supported Node.js version on the VPS.
4. Make the GitHub repository private and bring `main` up to date.
5. Testing on real phones, then the Android release. Release Android last, after all other development is finished.
6. Any additional social-platform publishing beyond the organic Instagram/Facebook support already described in the backend README.

Saving a basic brief on a real phone with a production account remains to be verified. Check Meta's setup and review status before selecting any follow-up integration work. Read this handoff plus `backend/README.md` and `database/README.md` before changing the backend.

### Release procedure

The 27 December paid-promotion API release used `/var/backups/bizchat/pre-release-paid-21eb17b.iudXF8` for the pre-release database dump, backend and settings archive, and previous files. The five migrations ran in a single transaction as `bizchat_app`. The replacement API passed a read-only check on a spare port before the matching files were installed and `bizchat-backend` restarted.

1. Commit, then back up the database, uploads, settings, and code to `/var/backups/bizchat/pre-release-<time>`.
2. Unpack the new backend beside the live one and start it on a spare port with a read-only database session.
3. Confirm that nobody is on a call. Apply new migrations after `SET ROLE bizchat_app`.
4. Swap the folders, move `uploads` across, restart `bizchat-backend`, and check `/api/health/ready`. The previous version stays in `/opt/bizchat/backend-previous-<time>`.
5. Run `vercel deploy --prod` from `mobile/`, then check the live site.

The 28 December API release used `/var/backups/bizchat/pre-release-4a6c4e6-20261228-082909` and retained `/opt/bizchat/backend-previous-4a6c4e6-20261228-084907` for rollback. The Instagram pilot release used `/var/backups/bizchat/pre-release-instagram-3b707bf-20261228-151204` and retained `/opt/bizchat/backend-previous-instagram-3b707bf-20261228-151506`. Migration 023 ran transactionally as `bizchat_app`; the staged read-only API, production API, and canonical web bundle checks passed. The paused-only test cap is 9,339 INR minor units. The signed-in setup for a real draft is still pending, and no campaign has been created.

## Project Goals
- Support one-to-one and group messaging for internal business users
- Support department-level and team-level organization
- Keep access boundaries clear for one business group first
- Prepare the system for future voice/video calls
- Allow future expansion for external partners or vendors
- Keep the architecture open for future facility controls such as lights, electrical switches, and IP camera viewing

## Product Direction
- First priority: internal team communication and collaboration
- Second priority: business unit administration features
- Third priority: optional support for vendors and external users later
- Keep the design flexible enough for future organization expansion

## Privacy Architecture Decision
- Message, attachment, voice-note, and call content belongs on participant devices, not in permanent cloud storage
- The server permanently stores only company identity, user accounts, company membership, group membership, device routing data, public encryption keys, and essential security metadata
- Undelivered messages and files may be held temporarily only as end-to-end-encrypted ciphertext and must expire automatically
- Decrypted content and private encryption keys must never be available to the backend, Company Admins, Super Admins, infrastructure providers, or Nexochat operators
- Calls must use client-side LiveKit end-to-end encryption, with no recording or server-known media key
- Company boundaries are enforced with immutable `company_id` values and unique company slugs/domains; the company name is display metadata, not a security boundary
- Push notifications must not contain message text or attachment details
- The initial privacy-focused release has no cloud chat backup; secure device-to-device transfer can be added later

See [docs/device-first-privacy.md](docs/device-first-privacy.md) for the migration design and retention rules.

## Current MVP Scope
- Login and user management
- Company setup
- Department setup
- Group creation and membership
- Direct and group conversations
- Message delivery/read status
- Basic admin controls

## Recommended Feature Roadmap

### Phase 1: Communication MVP
- Login and user management
- Company and department setup
- One-to-one chat
- Group chat
- Realtime messaging
- Message delivery and read status
- Basic admin controls

### Phase 2: Business Administration
- Company dashboard
- Department and business unit management
- Employee/user administration
- Role-based permissions
- Activity logs for important actions
- User active/inactive control
- Approval levels for sensitive actions
- Internal announcements

### Phase 3: Work Management
- Task assignment
- Task status tracking
- Due dates and reminders
- Department-wise task boards
- Manager approval for completed work
- Daily work summary

### Phase 4: Staff Administration
- Attendance entry
- Leave request and approval
- Staff availability status
- Shift or duty roster
- Late and absent reports

### Phase 5: Documents and Requests
- Internal file sharing
- Company document storage
- Department-wise documents
- Document approval flow
- Important notices and circulars
- Complaint or request tracking
- Maintenance request tracking
- Purchase or expense request approval
- Visitor or vendor entry records

### Phase 6: Reports
- Department activity report
- Employee activity report
- Pending task report
- Attendance report
- Admin action report
- Approval status report

### Phase 7: Facility and Smart Office Controls
- Light switch on/off control
- Electrical switch control
- IP camera viewing
- Device access permissions
- Device action history
- Emergency disable controls
- Device usage and action reports

Facility and smart office controls should be added only after the core communication and administration system is stable.

## Recommended Tech Direction
- Backend: Node.js with Express or NestJS
- Realtime: Socket.IO
- Database: PostgreSQL
- Web: React or Next.js
- Mobile: React Native
- Hosting: existing VPS

## Documentation
- [Current status and handoff](#current-status-and-handoff--27-december-2026)
- [52-screen implementation tracker](#52-screen-implementation-tracker)
- [bizchat-project-decisions.md](bizchat-project-decisions.md)
- [docs/sdlc.md](docs/sdlc.md)
- [docs/db-structure.md](docs/db-structure.md)
- [database/README.md](database/README.md)
- [backend/README.md](backend/README.md)
- [mobile/README.md](mobile/README.md)

## Local Development Database
- Use PostgreSQL locally first to reduce VPS dependency during early development
- Recommended local database name: `bizchat_local`
- Schema file: [database/schema.sql](database/schema.sql)
- Backend local env file: [backend/.env.example](backend/.env.example)

## Production Database
- Host: Contabo VPS
- Web app: `https://chatto.nexovantsolutions.com` (Vercel), which forwards `/api` to the VPS
- API, live updates, and calls: `https://chatto.api.nexovantsolutions.com`
- The VPS data is final. Local databases hold dummy development data and must never be copied to the VPS
- PostgreSQL database: `bizchatdb`
- Application role: `bizchat_app`
- PostgreSQL remains private; remote administration uses a DBeaver SSH tunnel

## Current Progress
- Studio is live and includes Home, the multi-destination editor, grouped review, the content calendar, and the manual publishing queue. See the [52-screen implementation tracker](#52-screen-implementation-tracker) for what is still pending.
- Product branding is Nexochat across the web/mobile UI, native app labels, permission prompts, notifications, backend-facing text, and documentation; legacy technical identifiers remain for upgrade compatibility
- Device-first privacy architecture is approved and documented in [docs/device-first-privacy.md](docs/device-first-privacy.md)
- Production migration `004_device_first_delivery.sql` is applied, adding empty company-scoped tables for public device key bundles, one-time public prekeys, and temporary opaque encrypted delivery envelopes
- Authenticated device-key registration is implemented locally with active-device ownership checks and company scoping; current plaintext messaging remains active until encrypted clients and verified local storage are ready
- Project planning documents are created
- Feature roadmap is documented in this README
- Database structure is documented in [docs/db-structure.md](docs/db-structure.md)
- Local PostgreSQL database was created: `bizchat_local`
- Local schema was loaded successfully from [database/schema.sql](database/schema.sql)
- Verified local database table count: 24 tables
- Backend environment files were added under `backend/`
- `.gitignore` was added to avoid committing local env files and build output
- Express backend foundation is implemented under `backend/`
- Health and PostgreSQL readiness APIs are available on local port `5001`
- Initial company setup and username-or-mobile/password JWT login are implemented
- Protected company, department, and user management APIs are implemented
- Backend API tests cover health, validation, authentication, tenant scoping, and 404 responses
- Expo React Native mobile app is available under `mobile/`
- Mobile Super Admin flow supports login and user creation with department assignment
- Sri Vallavan Finance is configured with company slug `finance`
- Super Admin account is created and login is verified
- Administration, Accounts, Management, and Collection departments are active
- Mobile login asks only for username or mobile number plus password; one matching company opens directly, while multiple password-matched companies produce a post-authentication company chooser for that session; email login is not enabled
- Mobile TypeScript check passes and Expo Doctor passes all 21 checks
- Mobile login and create-user screens passed the phone-sized visual smoke check
- Backend coverage includes Studio translation and PostgreSQL workflow tests for uploads, account roles, scheduling, and manual publication.
- Secure second-company creation is implemented for authenticated Super Admins
- Super Admins can open a company and create its first Company Admin from the app; Company Admins can then create users with either a username or a mobile login selected by international country calling code
- Mobile branding now follows the authenticated company instead of being fixed to Sri Vallavan Finance
- International-format mobile numbers and per-user work-location country/timezone fields are implemented
- iCON Systems onboarding is prepared with slug `icon`, country India, default timezone `Asia/Kolkata`, and Management department
- The existing local database still needs `database/migrations/001_user_location.sql` applied before creating iCON Systems because PostgreSQL access was unavailable in the managed session
- Contabo VPS production database `bizchatdb` is created and owned by `bizchat_app`
- Production schema verification passed: 24 tables, 0 missing tables, 25 custom indexes, `audit_logs` present, `pgcrypto` present, and 0 invalid constraints
- Backend/schema field alignment, backend JavaScript syntax, international-number unit handling, and mobile TypeScript compilation were rechecked successfully against the production schema
- iCON Systems is created in production with slug `icon`, Manoj Chendran as active Company Admin, Management department membership, and a repaired `companies.created_by` audit link
- DevChat backend is deployed on the Contabo VPS as the systemd service `bizchat-backend`, with settings in `/etc/bizchat/backend.env`, bound privately to `127.0.0.1:5001`
- Nginx exposes the API at `https://chatto.api.nexovantsolutions.com/bizchat/api`
- HTTPS is enabled with a dedicated Let's Encrypt certificate for `chatto.api.nexovantsolutions.com`
- Production health and database-readiness checks pass over public HTTPS
- PostgreSQL now listens only on VPS localhost and the exposed database password was rotated into the private backend environment
- Mobile local and release API configuration targets `https://chatto.nexovantsolutions.com/api`, which proxies to the VPS API and avoids Wi-Fi restrictions on the direct `chatto.api.nexovantsolutions.com` host for login/basic requests
- Mobile now opens on a tenant-scoped User List after login instead of remaining on Create User
- User List shows iCON Systems branding, role, mobile, department, and active/suspended status for each account
- Mobile admins can navigate to Add User, return automatically to Users after creation, refresh the list, and activate/suspend other users without suspending themselves
- Production user-list API now includes department names and was deployed under PM2; visual verification passed with all three iCON accounts and no browser errors
- Mobile landing is role-aware: Company Admins open User Administration while regular users open a read-only People Directory
- Mobile admins can open a User Details screen, edit employee/contact/access fields, and update department assignments
- Mobile admins can set a new password for a company user from a dedicated Change Password screen
- User updates and password resets are company-scoped in the backend, and admins cannot remove their own administrator role
- Production `bizchat-api` now includes the user edit and password-reset routes; PM2 restart and public HTTPS health verification passed
- Direct Chat MVP is implemented: users and Company Admins can open People, start or reuse a one-to-one conversation, load stored messages, send text messages, and receive five-second refresh updates
- Direct conversations and messages enforce authenticated company membership on the backend; the production route is deployed under PM2
- Direct-chat privacy is recipient-only: only the two active conversation members can read or send messages, and Company Admin/Super Admin roles receive no chat-viewing bypass
- DevChat web Direct Chat supports private image/document attachments through the paperclip button and direct clipboard image/file paste; files are limited to 10 MB and downloads require conversation membership
- Direct Chat supports private voice messages with microphone recording, cancel or stop-and-send controls, authenticated in-chat playback, and voice-specific inbox/push previews
- Web message notifications are implemented: recipient-specific unread counts, a notification inbox, read-state updates when chats open, and optional browser alerts while DevChat is running
- Online availability and message receipts are implemented locally: direct-chat names turn green with `Online` while connected, offline users show a black name with their last-seen time, and outgoing messages show one yellow tick for sent, two yellow ticks for delivered, and two green ticks for read
- Delivery receipts now reflect a real recipient-device acknowledgement instead of being assigned when the server merely stores the message; authenticated Socket.IO events update presence and receipts immediately while the existing polling path remains as a fallback
- The availability/receipt frontend and matching backend are deployed in production; the backend now records Socket.IO presence, acknowledges real recipient-device delivery, emits receipt updates, and is backed up at `/opt/bizchat/backups/presence-receipts-20260704-114820`
- Android FCM plumbing is implemented locally: native token registration, authenticated device storage, message-triggered multicast sends, logout revocation, and automatic retirement of invalid tokens
- A fresh Firebase-enabled Android release APK was built successfully; the private Firebase Admin service account and authenticated device-token route are deployed on the VPS, with a two-device background-delivery test still pending
- The iOS Firebase Messaging client is integrated locally with FCM token registration and refresh handling; signed-device delivery still needs Apple signing, an APNs key in Firebase, and physical-device verification
- Multi-company active-workspace behavior is implemented locally: one user can actively work in one company at a time, company accounts linked by signing in to each of them receive company-labeled message and call pushes, and opening a notification or answering a call from another company asks for that company's password before switching
- The production `/api/users/directory` endpoint returns only active colleagues from the signed-in user's company, excludes the requester, and does not expose admin-only contact/status controls
- Production verification as Mrudul's real `user` role returned HTTP 200 with both active Manoj colleagues; the admin visual regression also passed without browser errors
- Expo web production is deployed on Vercel at `https://chatto.nexovantsolutions.com` and visually verified with the production API configuration
- Vercel web and native mobile API requests use the `/api` proxy path, which securely proxies to the VPS API to avoid client-side DNS and cross-origin connectivity problems
- Sign-in asks for the company code so administrators and users from newly opened companies can access the correct tenant
- Express trusts the single production Nginx proxy so login rate limiting reads forwarded visitor addresses correctly
- GitHub source is available at `https://github.com/Devsoft-MC/bizchat`; the latest work is on branch `studio-workspace-and-account-security`

## Local Run

Start the backend:

```bash
cd backend
npm run dev
```

Backend URL: `http://localhost:5001`

Start the mobile app in another terminal:

```bash
cd mobile
npm start
```

Web preview URL: `http://localhost:8081`

## iOS Version Progress

Completed locally on 28 June 2026:

- Firebase iOS app configuration is connected with bundle ID `com.devsoftmc.bizchat` and `GoogleService-Info.plist`
- React Native Firebase App and Messaging clients are installed and linked through CocoaPods
- iOS now requests notification permission, obtains an FCM registration token, registers it with `/api/devices/push-token`, re-registers refreshed tokens, and revokes the token on logout
- Push Notifications entitlement, remote-notification background mode, foreground banner/sound/badge presentation, and static Firebase framework linking are configured
- Firebase-enabled iOS simulator compilation succeeds in Xcode 26.5
- Mobile TypeScript checking, Expo web export, Expo Doctor 21/21, and backend tests 15/15 pass

Deferred Apple account and physical-device work:

- Enroll in the paid Apple Developer Program; the currently configured free Personal Team does not support the Push Notifications capability
- After enrollment, add the paid development team to Xcode and create the signing certificate/provisioning profile for `com.devsoftmc.bizchat`
- Create an APNs authentication key in the Apple Developer account and upload it to Firebase Cloud Messaging with its Key ID and Apple Team ID
- Connect, trust, and enable Developer Mode on a physical iPhone
- Make a signed iPhone build, sign in to DevChat, confirm the iOS FCM token is stored in `user_devices`, and verify foreground, background, and terminated-app message delivery

## 52-Screen Implementation Tracker

The Stitch export contains 26 desktop/mobile pairs. Each row below covers one desktop screen and one mobile screen. The two interactive prototypes and the 10 newer design screens released on 26 December are separate from the 52-screen count.

| Status | Screen count |
| --- | ---: |
| Implemented and live on the web, with remaining differences tracked below | 50 |
| Awaiting live connector support | 2 |

The audit compares the export with the current source and previously verified preview flows. It does not represent a fresh browser walkthrough of every screen. The design reference is the Stitch export. See also the [design handoff](docs/nexochat-figma-handoff.md).

### Design-based screens

| Pair | Screen | Implemented | Still pending |
| --- | --- | --- | --- |
| H01 | Studio Home | Live drafts, review, schedule, and ready-to-publish dashboard. Responsive desktop sidebar and mobile navigation. | Library, publishing alerts, and the remaining layout details. |
| C02 | Post or Reel editor | Shared media upload, per-account captions, responsive preview, and batch save or submit for review. Caption translation and audio conversion are available when the provider is configured. | Platform-specific fields, Library picker, and remaining design details. Caption alignment is implemented. |
| C06 | Review detail | Grouped destination versions, shared media preview, per-account approval and change requests, and batch approval. | Review checklist, organizer and reviewer detail, and a combined approve-and-schedule action. |
| P01 | Content Calendar | Agenda, week, and month views, date navigation, account and scheduled/published filters, and destination details in the organization time zone. | Draft and review items without planning dates, platform failures, and remaining design details. |
| U01 | Publish queue and history | Grouped ready, scheduled, and manually published destinations, with account filtering and per-destination details. | Automatic outcomes, failure alerts, and remaining layout details. |
| U02 | Schedule or publish | Schedule one or several approved destinations for manual posting with a shared time. Individual rescheduling and cancellation are available. | Automatic publishing, publish-now, and per-account timing within a single batch. |
| U04 | Publish manually | Guided per-destination flow to download approved media, copy the caption, and record the live link. | Platform-specific export packages and recovery from a failed automatic upload. |

### Account, administration, and Team screens

| Pair | Screen | Implemented | Still pending |
| --- | --- | --- | --- |
| A01 | Sign-in states | Username and mobile sign-in, loading, errors, and administrator-assisted password recovery instructions. | Self-service password recovery and remaining styling differences. |
| A02 | Organization chooser and switcher | Password-matched workspace cards and signed-in switching with reauthentication. | Per-workspace activity counts and remaining layout differences. |
| O01 | Nexovant organizations | Searchable Super Admin console, Studio status filters, staff counts, Studio enablement, and suspending or reactivating a customer organization. | Licensing and an audit log UI. |
| O02 | Create organization and first admin | One form provisions the organization, first admin, departments, and Studio access. | Administrator supplies the temporary password. Automatic password generation is pending in the form. |
| O03 | Users and departments | Staff search, department filters, department creation and editing, and user assignments. | Remaining exported layout differences. |
| O04 | User details and permissions | Profile, status, department, Studio role, and per-account permissions in user details. Password reset is linked from the screen. | Remaining exported layout differences. |
| O05 | Social accounts | Responsive account cards, platform filters, manual account registration, and staff permissions. | Provider OAuth, reconnect, and connection status. |
| O06 | User administration forms | Add and edit, assign departments, change Studio access, activate or suspend, and open password reset. | Password reset is a separate form and does not end the user's existing sessions. Suspension, deletion, and role changes apply to existing sessions immediately. |
| N01 | Notifications center | Message activity, unread filter, mark messages read in bulk, meeting invitations, and missed-call links. | Persisted read status for call and meeting alerts and group mention alerts. |
| S01 | Profile and settings | Profile identity, photo upload and removal, themes, ringtone, web notification settings, and sign-out. | Granular per-event notification preferences. |
| T01 | Team inbox and people | Searchable chat inbox and separate People navigation on desktop and mobile. | Combined desktop inbox and directory panel from the export. |
| T02 | People and new group | Searchable directory, online filter, and searchable group member selection. | Group creation opens as a separate form. |
| T03 | Direct and group chat | Desktop chat rail, mobile conversation view, attachments, voice notes, and call entry points. | Remaining visual differences and inline document preview. |
| T04 | Active call | Existing answer, decline, and connected controls, with elapsed time and participant status. | Live call verification on target devices and remaining visual details. |
| T05 | Meetings list and editor | List, schedule, edit, and cancel. Join opens the organizer's optional HTTPS meeting link. | Provisioning a native Nexochat meeting room. |
| T06 | Direct chat delivery states | Labeled sent, delivered, and read indicators with message times. | Separate timestamps for delivery and read events. |
| T07 | Group chat delivery states | Sender-visible reader names and delivery counts for group messages. | Expanded recipient receipt detail view. |
| T08 | Call states and history | Incoming and outgoing call states, audio/video controls, duration, and filterable history. | Live cross-device verification and remaining visual details. |

### Screens without a corresponding workflow

| Pair | Screen | Still pending |
| --- | --- | --- |
| U03 | Publishing result and recovery | Automatic publication results per account, attempt log, and retry or manual fallback from a failed attempt. |

Complete the screen layouts and manual publishing flow first. Live Instagram and YouTube publishing requires authorized test accounts and verified connector access.

### Local-to-VPS handoff

Use the local preview for acceptance before updating production. Back up the VPS database and current release, verify its migration history, then apply the missing migrations in order through `014_studio_caption_alignment.sql`. Migration 013 pauses push alerts on devices shared by several accounts until the app is next opened on them. Deploy the matching API before the web client and verify health, login, Studio review, manual scheduling, and Team flows. Keep the VPS database, signing keys, push configuration, and Studio provider settings in the server environment. The local demo database and credentials are for the preview only.

## Screen Design Direction — Development Started

- Use the supplied TeamTalk preview only as screen-layout inspiration; do not copy its features, backend behavior, branding, credentials, or data model
- Keep all existing DevChat functionality, privacy rules, company separation, calling, presence, and message-status behavior unchanged during the visual redesign
- Layout ideas approved for exploration: strong branded login header with a rounded login panel, compact app header, clean conversation cards with avatars and status, bottom navigation, rounded message bubbles/composer, and consistent spacing, typography, and icon sizing
- The hybrid visual structure is approved: dark branded headers, light readable content surfaces, rounded cards and panels, and restrained use of the active accent colour
- The complete core design set is Login, People, Direct Chat, Notifications, and Settings; Login, People, and Direct Chat remain the representative comparison screens
- A gear button on the People header opens Settings → Appearance without crowding the Direct Chat call controls
- People and group cards use the same direct interaction: tapping the name or anywhere on the card opens the conversation, with no separate Message button
- Signed-in users can tap their own DP in the People header to upload a JPG, PNG, or WebP profile photo up to 3 MB; the photo appears in People, notifications, group member selection, user administration, and direct-chat headers, with initials as the fallback
- Theme selection is device-persisted, applies immediately, and includes System default plus all five approved palettes
- Default palette since 26 December 2026: the blue `enterprise` theme in `mobile/src/theme.tsx`, which replaces the original **Midnight Blue** default
- Other palettes retained for comparison:
  - **Forest Dark:** deep green `#0D2818`, emerald `#00C853`, soft white text
  - **Royal Purple:** rich dark purple `#1A0533`, vibrant violet `#7C3AED`, lavender text
  - **Slate & Coral:** charcoal `#1C1C2E`, coral `#FF6B6B`, warm white text
  - **Gunmetal & Gold:** dark gunmetal `#1A1A2E`, gold `#FFD700`, light grey text
- Semantic message indicators remain independent of the chosen theme: one yellow tick for sent, two yellow ticks for delivered, and two green ticks for read
- The five-screen theme system is deployed to the iPhone-accessible web app at `https://chatto.nexovantsolutions.com`; production returned HTTP 200 and the phone-sized live visual check passed with no browser errors
- The simplified tap-anywhere People card layout is deployed to the same Vercel production link and included in the latest APK
- Self-service profile-photo upload is deployed end to end: Vercel frontend plus a narrow production VPS route that enforces authentication, active-user ownership, and company-scoped photo reads
- Android release `DevChat-1.5.1-profile-photo.apk` was built with package `com.devsoftmc.bizchat`, version code `16`, production API/realtime endpoints, tap-anywhere People cards, self-service profile-photo upload, and the existing compatible sideload signing key

## Deferred Settings Roadmap — Implement One by One

1. **Account** — profile photo, personal details, change password, sign out, and later sign out from all devices
2. **Notifications** — master switch plus separate message, group-message, and call controls; sound, vibration, test alert, and later per-conversation mute
3. **Privacy** — controls for online status, last seen, read receipts, and company-colleague profile-photo visibility while preserving mandatory recipient-only chat access
4. **Language** — device-persisted language selection, centralized translations, and RTL support before enabling Arabic; initial language list must be agreed before implementation
5. **Appearance** — retain System Default and the five existing themes, with optional text-size and compact/comfortable layout controls later

Implementation order when work resumes: build the Settings section menu, complete Account and connect Appearance, add server-backed Notification preferences, add backend-enforced Privacy preferences, then implement Language/RTL. Verify each item on Vercel before Android and iPhone device testing. Appearance and language may begin as device preferences; account, notification, and privacy settings must remain server-backed for multi-device consistency.

## Device Testing Still Open
For the current project state and explicitly deferred work, see [Current Status and Handoff](#current-status-and-handoff--27-december-2026). These device checks remain from July and belong with the final Android and iOS work:
- On physical Android devices, verify full-screen permission, locked-screen ringing, photo upload, theme persistence, messaging, and calling
- Verify background message and incoming-call delivery on two signed-in Android devices
- Resume the iOS Apple signing, APNs, and physical-device checklist after paid Apple Developer enrollment

## Audio and Video Calling Progress

Completed and deployed on 7 July 2026:

- The user-facing app name is now Nexochat across the mobile/web UI, native Android app label, permission prompts, browser notifications, and notification-channel text while legacy package, database, API, and deployment identifiers remain unchanged for compatibility
- Group video calls now avoid a horizontal-only participant strip: one or two remote video participants stack vertically, while larger calls use the existing grid layout on Android and web
- The host/caller ringing state now uses the same full-screen visual treatment as the receiver ringing screen, with a single Cancel action while waiting for participants to answer
- Vercel production deployment `dpl_FTJcYJzRLRrSL2AT3e9362b94Jfv` is live at `https://chatto.nexovantsolutions.com`; the web root serves title `Chatto`, and `/api/health` through the Vercel alias returned `status: ok`
- Android release `Chatto-1.5.8-group-video-ringing.apk` uses package `com.devsoftmc.bizchat`, version code `23`, version name `1.5.8`, app label `Chatto`, production API/realtime endpoints, v2 signing, and no embedded `localhost:5001` or `10.0.2.2:5001` API endpoint
- Vercel production deployment `dpl_ELXRVrFquroXEfpCdbt9ibety546` is live at `https://chatto.nexovantsolutions.com`; Android release `Chatto-1.5.9-wifi-api-unread.apk` uses version code `24`, version name `1.5.9`, the Vercel API proxy for login/basic API, and the production realtime endpoint

Completed and deployed on 5 July 2026:

- Online presence now stays connected for the full authenticated app session instead of only while People or Direct Chat is mounted; legacy null Last Seen values fall back to the user's last login, and backend restart cleanup records a final Last Seen timestamp
- Protected voice messages on web/iPhone now load through an authenticated blob URL, reactivate the audio subsystem before playback, and explicitly rewind after completion; an automated first-play/second-play regression passed without browser errors
- The presence/Last Seen backend update is live under PM2 with backup `/opt/bizchat/backups/presence-audio-1.5.4-20260705-161631`, and the matching iPhone web release is live at `https://chatto.nexovantsolutions.com`
- Android release `DevChat-1.5.4-presence-audio-replay.apk` uses version code `19`, includes the production API and realtime endpoints, and passed TypeScript, Gradle, APK metadata, v2 signature, embedded-endpoint, and localhost-exclusion checks
- Android locked-screen incoming calls now use a native high-priority FCM data handler that creates a call-category full-screen notification, wakes the display, and opens the existing authenticated Answer/Decline screen over the keyguard
- The full-screen call implementation is preserved through Expo prebuild by `mobile/plugins/withIncomingCallFullscreen.js`; it adds the Android permission, Firebase service, notification channel, activity flags, and direct Firebase Messaging dependency
- Production incoming-call pushes now use the Android data-only path with a 45-second expiry while retaining visible APNs alerts for iOS; the previous server file is backed up at `/opt/bizchat/backups/locked-screen-calls-20260705-2125`
- Android release `DevChat-1.5.5-locked-screen-calls.apk` uses version code `20`, packages the full-screen call service and production endpoints, excludes localhost endpoints, and passed TypeScript, backend tests 29/29, Kotlin, Gradle, manifest, APK metadata, and v2 signature checks
- Android release `DevChat-1.5.6-full-screen-permission.apk` uses version code `21` and detects Android 14+ full-screen-intent denial after sign-in; when blocked, DevChat explains why calls remain behind the keyguard and opens the app-specific full-screen notification special-access page
- Settings now opens a reusable section menu with separate Appearance and Ringtones pages; Classic Ring, Soft Pulse, and Silent are stored per device and used for in-app incoming calls
- Android incoming-call pushes use a dedicated maximum-importance `incoming_calls` channel with lock-screen visibility, call-style vibration, and the bundled `incoming_ring` sound; the production backend was backed up at `/opt/bizchat/backups/call-alerts-20260705-153` before activation
- The iPhone web call screen now switches the host camera by recreating the local camera publication with the requested front/rear facing mode, and the updated web bundle is deployed at `https://chatto.nexovantsolutions.com`
- Android release `DevChat-1.5.3-call-alerts-settings-camera.apk` uses version code `18`, includes the production API endpoint and custom Android call sound resource, and passed TypeScript, Gradle, signature, metadata, and embedded-bundle verification
- Online/Last Seen remains driven by authenticated Socket.IO presence with a 25-second disconnect grace period; the People and direct-chat screens consume the realtime update and API fallback fields

Completed and deployed on 3 July 2026:

- Users can create private custom groups by naming the group and selecting active company colleagues
- Group conversations appear alongside direct conversations, support text, attachment, and voice messages, and show sender names inside group chat
- Group audio and video calls invite every active group member; later invitees can still answer after the first member joins, and a guest can leave without ending the call for everyone
- Native and web call rooms render all remote camera tracks in a participant grid
- Host self-video now attaches from the local camera publication directly; Android also gives the local `RTCView` an explicit higher native `zOrder` so the guest video surface cannot cover the host preview
- Backend tests, mobile TypeScript checking, production web export, and mocked mobile-width group creation/chat visual verification pass
- Production backend and Vercel web were updated; Android release `DevChat-1.3.1-host-video-layer-fix.apk` uses version code `12` and includes the native video-layer fix

Completed and deployed on 28 June 2026:

- One-to-one audio and video call buttons are available in Direct Chat, with incoming-call answer/decline screens and in-call microphone, camera, and hang-up controls
- Authenticated call creation, response, session-token, history, and end APIs enforce company and direct-conversation membership
- LiveKit room tokens are short-lived and restricted to one call room; the browser and native Android/iOS clients use the same call flow
- Socket.IO sends incoming and updated call state in realtime, with API polling retained as a recovery fallback
- Incoming calls also trigger FCM alerts for registered devices
- Database migration `database/migrations/003_livekit_calls.sql`, backend tests, mobile type checking, web export, iOS simulator compilation, Android standalone APK build, and native LiveKit/WebRTC linking are complete
- Production `bizchat-api` includes the authenticated call routes, and both voice-message migration `002` and call migration `003` are applied to `bizchatdb`
- LiveKit Server `1.13.2` runs under systemd on the Contabo VPS; Nginx exposes its TLS WebSocket endpoint at `https://chatto.api.nexovantsolutions.com/rtc`, with TCP `7881` and UDP `7882` available for media
- Production Socket.IO is proxied at `/bizchat/socket.io`, the updated web app is deployed to `https://chatto.nexovantsolutions.com`, and Android standalone build `1.0.1` packages the production realtime configuration

Remaining device work:

- Install `DevChat-1.5.6-full-screen-permission.apk` on the receiving Android phone, sign in, select **Open settings** if DevChat reports that full-screen calls are blocked, enable the permission, and verify that an incoming call wakes the locked phone and displays Answer/Decline
- Continue the two-device call checks on separate networks, including microphone/camera permissions, reconnect, decline, and hang-up behavior
- Login/basic API requests now route through the Vercel proxy. If an office Wi-Fi filter still blocks `chatto.api.nexovantsolutions.com`, perform realtime/call media testing on mobile data because Socket.IO and LiveKit still use the direct API host.
- Native iPhone full-screen incoming-call UI remains pending: iPhone Safari cannot run CallKit/PushKit, and a signed native iPhone build still needs paid Apple Developer signing, VoIP/PushKit entitlement, and APNs credentials

## Notes on Future Growth
- External/vendor collaboration is a later-stage expansion, not the immediate MVP focus
- Facility control features such as switch on/off controls and IP camera views should be treated as a separate future module with strict permissions and audit logging
