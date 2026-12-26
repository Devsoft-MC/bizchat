# NexoChat Studio — Figma design handoff

## Assignment

Design a complete, clickable desktop and mobile prototype for **NexoChat**, a licensed organization workspace centered on social media management. Internal chats, calls, people, and meetings are part of the same product. Deliver editable Figma frames, components, variables, and prototype links. Use synthetic data and placeholder media that the team can replace.

Nexovant creates the customer organization, provisions its first admin login, and enables Studio. The customer admin then manages staff and access. One organization is active at a time. The first-release design uses one brand with multiple social accounts. An organization can connect accounts on different platforms and more than one handle or page on the same platform. Design organic promotional posts for the organization's own channels. Use Instagram and a second platform in the prototype. The design should represent automatic publishing only for verified capabilities and show manual publishing as an account-level option. Place paid ads, multiple brands, Engage, Analyze, advanced editing, and full dubbing in a clearly marked roadmap page.

Use current NexoChat screenshots and logo files as visual inputs if supplied. Preserve existing chat and call actions. Use the supplied Guruvayur Events screenshot as the color reference across desktop and mobile. The default palette uses cream page backgrounds (`#FDF6E8`), warm cream surfaces (`#FFFAF1`), burgundy headings (`#681A33`), dark body text (`#2C1820`), teal actions and links (`#146A5A`), and warm borders (`#E2C9C5`). Keep distinct status colors and high-contrast video controls. The Social Media Studio PDF remains a functional reference.

## Figma file structure

- **00 — Read me**. Product scope, roles, navigation map, prototype entry points, and assumptions.
- **01 — Foundations**. Semantic color variables, typography, spacing, grid, icons, elevation, and focus states.
- **02 — Components**. App shell, navigation, forms, tables, filters, previews, calendar, audio player, chat and call controls, upload, statuses, sheets, dialogs, and alerts.
- **03 — Desktop**. Primary frames at 1440 px wide. Use a persistent navigation rail, flexible content area, and optional detail panel.
- **04 — Mobile**. Primary frames at 390 px wide. Check key flows at 360 px as well. Use stacked content and full-screen editors or bottom sheets. Keep primary actions reachable above the bottom bar or keyboard.
- **05 — Prototypes**. Named start points for Studio, Organization Admin, Nexovant Admin, and Team.
- **06 — Roadmap**. Separate concepts for Engage, Analyze, paid campaigns, multi-brand navigation, and advanced media tools.

Use Auto Layout, reusable component variants, and semantic variables. Use the current NexoChat theme as the baseline where available. Include readable Malayalam and Latin type in the sample previews. Show keyboard focus, text labels for status, and accessible mobile touch targets. Supply empty, loading, error, disabled, and permission states as instances and include representative full-screen examples.

## App shell and role behavior

**Desktop** uses Home, Plan, Create, Library, Publish, and role-based Admin, with Team in a separate rail group. **Mobile** uses Home, Plan, Create, Publish, and More. More includes Library, Team, and role-based Admin. Organization switching, notifications, and profile are in the shell. Engage and Analyze join the desktop navigation when their features are available.

- **Editor** sees drafts, feedback, and Create actions. Can upload, edit, and submit.
- **Approver** sees the review queue through Home and Create. Can request changes or approve the submitted version.
- **Publisher** sees approved items and publishing results. Can schedule, publish, retry where available, or complete the manual flow.
- **Organization Admin** manages people, departments, Studio roles, social accounts, and staff access by account. Users can hold more than one Studio permission and can have different permissions on different accounts.
- **Nexovant Super Admin** has an organization provisioning view with Studio enablement and first-admin setup.
- **Team-only member** lands in Team and has direct access to Chats, People, Calls, and Meetings.

When a person belongs to multiple organizations, show the organization name during switching and scope all content, people, and menus to the selected organization.

## Frame specification

Create a frame for each named screen or overlay below. Use IDs such as `D-C02` and `M-C02` for desktop and mobile. Design all common and Studio screens at both widths. For Admin, provide a full desktop set and mobile layouts for the same setup and user-management tasks. Sheets and dialogs may share a parent frame when their states are separately inspectable.

| ID | Frame | Required content and interactions |
| --- | --- | --- |
| A01 | Sign in | NexoChat identity, username or mobile, password, show password, sign in. Include invalid credentials and submitting states. |
| A02 | Choose or switch organization | Organization names, selected organization, confirm or open. Show during sign-in where a choice is required and from the workspace header. |
| A03 | Notifications | Unread states and entries for reviews, publishing results, messages and meetings. Tap to open a permitted destination in the correct organization. |
| A04 | Profile and personal settings | Profile photo, appearance, ringtone, and sign out. |
| H01 | Studio Home | New post action, My drafts, Needs review, Upcoming posts, and Publishing issues. Show actions based on role. Each item opens the matching detail. |
| P01 | Content Calendar | Month/list views and week view on desktop, date navigation, status filters, timezone, post summaries. Tap a post to view schedule details. Use agenda view as the mobile default. |
| P02 | Calendar post details | Caption/media summary, scheduled time and timezone, destination, status, reschedule and cancel actions where permitted. |
| C01 | Drafts | Own drafts and changes requested, search/filter, new post and resume draft. Reviewers can navigate to Approvals from Create. |
| C02 | Post or Reel editor | Format, title, base caption and media, and a multi-select list of authorized destination accounts. Show the platform and handle for each destination, with per-destination caption/media overrides, previews, and validation. Include Save draft and Submit for review. Desktop editor and preview sit side by side. Mobile preview opens full-screen. |
| C03 | Upload and validation states | Empty drop/pick area, progress, uploaded preview, replace, cancel and retry. Show errors beside the relevant media or caption field. |
| C04 | Caption translation and clip tools | Original text, target language, translation progress, editable result, Apply to draft. Preserve access to configured transcription and AI voice tools with job and failure states. |
| C05 | Approval queue | Submitted items with thumbnail, author, submission time and relevant status. Select an item to review. |
| C06 | Review detail | Destination selector, exact submitted caption/media version, feedback and activity. Request changes with a reason or approve the selected destination version. Show the returned item in the editor's drafts with reviewer feedback. |
| L01 | Library | Search and filter approved and previously used content/media. Provide grid and list views, preview and open details. Show an asset picker from the editor. |
| L02 | Content and version details | Caption, media, owner, file details, version history, review activity, linked publication. Keep published versions inspectable. |
| U01 | Publish queue and history | Sections for Ready, Scheduled, Published and Failed, with filters for platform and account. Group destinations under each post and show each one's approved version, date, status and next action. |
| U02 | Schedule or publish | Preview and approval state by destination. Allow a shared schedule or separate times, with timezone and confirmation. Show automatic, manual, and blocked states per account. |
| U03 | Publishing result | Show mixed outcomes on one post, such as Instagram published and YouTube failed. Display the live link when available. Reconnect, retry or switch to manual publishing for the affected account only. |
| U04 | Publish manually | Selected platform and handle, approved media download, copy caption, record live link and confirm. Display outcome as Published manually for that destination. |
| O01 | Nexovant organizations | Organization list, Studio entitlement switch, open organization, create organization. |
| O02 | Create organization and first admin | Organization details and timezone, first admin username setup, Studio enablement, completion with next actions. |
| O03 | Organization users and departments | Users list, search, department filter, add user, departments and member assignment. Show active and suspended states. |
| O04 | User details and permissions | User information, login type, department, account status, password change, assign Editor, Approver, or Publisher permissions. |
| O05 | Social accounts | Account list grouped by platform, Add account, identity/handle, connection and publishing capability, reconnect and manage staff access. Show two platforms and two handles on one platform. Include connected, disconnected, expired and denied states. |
| T01 | Team inbox and People | Direct/group conversations, unread badges, People directory, presence, new chat and group creation entry points. |
| T02 | Create group | Group name, people search, member selection, selected count and create action. |
| T03 | Direct and group chat | Message history, composer, attachment and voice-note controls, media/document preview, send/delivery/read states and existing call entry points. |
| T04 | Incoming call, active call, and call history | Incoming identity and accept/decline/message actions. Calling, connecting, connected, ended, and failure states. Include audio/video room controls and history. |
| T05 | Meetings list and editor | Date/time, duration, searchable participants, notes, create/edit/cancel and meeting details. |

## State and interaction rules

- **Content status** follows Draft → In review → Changes requested or Approved. Changes requested returns to the editor, who can resubmit the affected version. A change to an approved caption or asset requires reapproval for each destination using that changed version.
- **Publication status** follows Ready → Scheduled → Publishing → Published or Failed for each destination. The manual path ends at Published manually. Show the outcome, account, and next action independently. Filter the content calendar by platform and account as well as status.
- Surface review feedback on the content item. A post link shared in Team opens the item only for people with access. Keep private conversations separate from Studio activity.
- Use real-looking, fictional data across the flows so names, account handles, timestamps and statuses stay consistent. Suggested sample is **Harbor Café**, **@harborcafe.example**, and a **Weekend Specials Reel**. Include one long Malayalam caption and an English preview to exercise wrapping.

## Required clickable flows

1. **Provision a workspace**. Nexovant Super Admin creates an organization, sets up the first admin and enables Studio. Organization Admin signs in, connects multiple social accounts, adds a user, and assigns account-specific Studio roles.
2. **Take a Reel from draft to publication**. Editor uploads a Reel, selects two destinations and adapts the caption for one. Approver requests changes for one destination. Editor revises and resubmits that version for approval. Publisher schedules both approved versions and opens each result from the calendar.
3. **Recover a failed publication**. One destination succeeds and another fails. The publisher opens the failure and can proceed through the manual path for the affected destination. The successful publication retains its status and live link.
4. **Use Team independently**. A Team-only user opens a group conversation, views a voice note, answers an incoming call, and opens Meetings.

Use separate prototype start points for role changes. On desktop and mobile, wire the primary actions, return paths, and key error branches. The handoff is ready when reviewers can complete these flows, inspect reusable components and states, and identify which frames are first release or roadmap.
