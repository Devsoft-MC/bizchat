# NexoChat Studio design brief

NexoChat is a licensed organization workspace for managing social media content, with built-in chat, calls, and meetings for the team doing the work. Social Media Studio is the primary destination for licensed users with Studio access. Team communication remains available in the same app and uses the same organization login.

Use the current NexoChat product as the source for existing screen behavior. Use the Social Media Studio PDF for functional inspiration only. Develop the redesign within NexoChat's visual identity, with original layouts and sample content.

## Organization and access

Nexovant provisions an organization, creates its first admin login, and enables Studio for that organization. The organization admin manages users and departments, assigns Studio permissions, and manages connected social accounts. One organization is active at a time. The first-release design supports several social platforms and multiple handles or pages on the same platform under one organization and brand. Multiple brands are a later addition.

| Role | Main actions |
| --- | --- |
| Nexovant Super Admin | Create the organization and first admin, manage Studio access by organization |
| Organization Admin | Manage users, departments, Studio permissions, and social account settings |
| Studio Editor | Create and edit drafts, upload media, prepare captions, submit for review |
| Studio Approver | Review the submitted version, leave feedback, request changes, approve |
| Studio Publisher | Schedule or publish an approved version, handle publishing failures |
| Team member | Use existing chat, calls, meetings, and personal settings according to workspace access |

Editor and Approver permissions exist in the current code. Publisher and social account management are proposed additions. One person may hold more than one Studio permission. Admins can assign account-specific access so, for example, an employee can edit or publish to Instagram while a different employee manages LinkedIn.

## Navigation and landing screens

On desktop, use an organization switcher and a single navigation rail. The full product structure is **Home**, **Plan**, **Create**, **Library**, **Publish**, **Engage**, **Analyze**, and **Admin**, with **Team** in a separate group on the same rail. Studio names the social workspace as a whole.

| Destination | What it contains | Availability |
| --- | --- | --- |
| Home | Drafts in progress, review tasks, upcoming posts, publishing failures | First release |
| Plan | Content Calendar, scheduled work and planning; campaign briefs can follow | First release |
| Create | New posts, drafts, caption translation, media preview, and Approvals for users with review access | First release |
| Library | Searchable content and existing media; reusable brand assets can follow | First release |
| Publish | Approved queue, schedule, publication history, failures and retries | First release |
| Engage | External social comments and messages | Later release |
| Analyze | Social channel, post, and campaign performance | Later release |
| Admin | Organization users, departments, roles, and social account settings. Nexovant provisioning is available to Super Admins | First release, role-based |
| Team | Internal chats, people, groups, calls, and meetings | Existing, redesigned |

On mobile, use **Home**, **Plan**, **Create**, **Publish**, and **More** for Studio users. Put Library, Team, and role-appropriate Admin in More, with quick links to Library assets from Create and to Approvals from Home. Team-only users land in Team and get direct navigation to their communication tools. Put notifications and profile in the app header, and personal settings under Profile. Label the two calendars **Content Calendar** and **Meetings**. Show Engage and Analyze in the roadmap designs and introduce them in the app when their features are available.

## Screen inventory

| Area | Screens and actions | Scope |
| --- | --- | --- |
| Account and workspace | Sign in by username or mobile number, choose or switch organization when applicable, profile, notifications, appearance, ringtone and sign-out | Redesign existing |
| Nexovant administration | Organizations, create organization, first admin setup, Studio enablement | Redesign existing |
| Organization administration | User list and details, add/edit users, department assignment, account activation and password reset, Studio role assignment | Redesign existing |
| Home | Drafts in progress, items waiting for review, upcoming posts, publishing failures, new post action | New |
| Content | Searchable content list, new post, caption and media upload, draft editing, preview, translation, submit for review | Redesign existing draft and review flow. Search and a version history view are additions |
| Approvals | Review queue, submitted caption and media, feedback, request changes, approve, activity history | Separate screen for the existing review flow, with activity history added |
| Content Calendar | Scheduled posts, list and calendar views, status filters, organization time zone, reschedule and cancel | New |
| Publishing | Approved queue, destination preview, schedule or publish, publication result, failure details and retry | New |
| Social Accounts | List, connect, reconnect, and manage access for multiple social accounts. Show platform, account name or handle, connection status, and publishing capabilities per account | New |
| Team communication | Inbox and unread state, People directory and presence, group creation, direct and group conversations, voice notes and attachments, voice/video call and incoming call screens | Redesign existing |
| Meetings | Upcoming meetings, participant selection, create/edit/cancel, meeting notifications | Redesign existing |

Show role-specific actions and design empty, loading, permission, and failure states. On mobile, prioritize creating a draft, reviewing a post, checking the schedule, and reaching the team. Preserve access to existing calling and messaging controls.

## First-release social workflow

1. An editor drafts a post or Reel and selects one or more authorized destinations. Start with shared caption and media, with per-destination overrides and previews. Translation is optional and starts from the post.
2. The editor submits it for review. The approver sees the exact caption and media for each destination, then approves or requests changes. Editing an approved destination version requires reapproval for that destination.
3. The publisher uses approved destination versions for scheduling or publishing, with a shared time or separate times. Show which accounts support automatic publishing and which use manual export.
4. The calendar and publishing queue show the status and live link, when available, for each destination. A failure on one account leaves the other accounts' outcomes intact. Retry only the affected destination.

Show Instagram and a second destination, such as Facebook, YouTube, or LinkedIn, in the prototype. The actual launch connectors and automatic publishing capabilities depend on integration verification. Include a manual publishing path for each destination with copy caption, download media, and record the live link. Label that outcome **Published manually**.

The first release supports organic promotional posts on the organization's own channels. Paid campaigns, budgets, targeting, multi-brand publishing, a unified social inbox, advanced analytics, and a full media timeline belong in later releases. The current Studio code includes provider-dependent translation, transcription, and AI voice tools. Design the translation flow for the main release and preserve a place for the existing clip tools where available. Treat full dubbing, subtitle workflows, and independently approved language variants as later additions.

Use a separate, permission-checked Studio link when teammates share a post in chat. Keep approval decisions and feedback on the post. Studio assets and private team conversations follow their own access and storage rules.

## Prototype journeys

- Nexovant creates an organization and enables Studio. The organization admin signs in, adds staff, assigns Studio permissions, and opens Social Accounts.
- An editor prepares a promotional Reel for two accounts. An approver requests a change to one version, then approves the revision. A publisher schedules both, sees each outcome, and retries or publishes manually on the affected account if one fails.
- A Team-only employee signs in, opens a group conversation, takes a call, and checks an upcoming meeting.
