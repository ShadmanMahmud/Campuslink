# CampusLink

CampusLink is a university community homepage built with React, TypeScript, and Vite. The navigation links jump to on-page placeholders for Marketplace, Events, Academic Forums, and Messages.

## Run locally

Install a [Node.js version supported by Vite](https://vite.dev/guide/#scaffolding-your-first-vite-project). From the project folder, run:

```sh
npm install
npm run dev
```

Open the local URL printed by Vite, usually http://localhost:5173.

Run `npm run build` to type-check and create a production build in `dist/`. Run `npm run preview` to serve that build locally.

## Project files

- `src/App.tsx` defines the homepage, navigation, and feature placeholders.
- `src/App.css` handles the homepage layout and responsive styling.
- `src/index.css` defines shared typography, colors, and keyboard focus styles.
- `index.html` provides the page metadata and loads `src/main.tsx`, which mounts React.
- `vite.config.ts` configures Vite’s React plugin, and the `tsconfig*.json` files configure TypeScript.
- `package.json` lists scripts and dependencies, and `package-lock.json` records the installed dependency versions.

This first version is frontend-only. PWA installation can be added later with a web app manifest and icons, with a service worker for offline behavior.

## Supabase student authentication

1. In **Authentication → Sign In / Providers**, enable **Email** and **Confirm email**. Enable **Allow new users to sign up**, and leave anonymous sign-ins and unused providers disabled.
2. Run [supabase/before-user-created.sql](supabase/before-user-created.sql) in the **SQL Editor**. In **Authentication → Auth Hooks**, enable **Before User Created** using the Postgres function `public.campuslink_before_user_created`. The function checks every new user's email on Supabase, including sign-ups made directly through the Auth API.
3. In **Authentication → URL Configuration**, set **Site URL** to your app origin (usually `http://localhost:5173` locally). Add the exact login redirect URL, usually `http://localhost:5173/login`. Use the host and port shown by Vite. Keep the default **Confirm signup** template with its verification link.
4. In **Authentication → Emails → SMTP Settings**, configure custom SMTP if your test student email is outside the Supabase organization team. Supabase's built-in sender only delivers to team members and has a low email rate limit.

To test, try an outside email and a mismatched password on `/signup`, then sign up with a real student inbox. Try logging in before confirming, open the verification link, then check a feature route such as `/events`. Log out and open that route again to confirm it redirects to login.

The hook enforces the domain at account creation. Existing users and later email changes are outside its scope. When adding protected data or APIs, enforce the verified student identity on the server and in Supabase Row Level Security policies. React Router gates page access in the browser.

### Event frontend Stage 3: proposals

The three proposal routes are `/clubs/:clubId/event-proposals`, `/clubs/:clubId/event-proposals/new`, and `/clubs/:clubId/event-proposals/:planId`. They use the existing seven Phase 2 RPC contracts and response validators. No database changes are required.

Navigation and the new-concept form use a successful authorized proposal read plus the club's current active status and leader ID as UI hints. They do not use officer membership-management permissions or administrator status. Every write remains authorized by Supabase. The current RPC also permits the Leader to edit/cancel pending proposals; the interface follows the server's returned flags. Vacancy permits eligible Officers to edit/cancel their own pending proposals, but blocks submission and Leader review.

Edits and decisions retain the selected version, re-read before writing, and never automatically retry writes. After an uncertain creation response, inspect the proposal list before intentionally starting another submission: the existing creation RPC has no idempotency key. Private reads clear on account/source changes, refresh, or authorization failure. Focus and periodic refresh recheck current access.

Manual testing: use an ordinary member (no proposal content), an accepted basic Officer without management permissions (create/edit/cancel own concepts), and the Leader (pending list, accept/reject with reasons). Test vacancy, officer dismissal, membership expiry, inactive clubs, two-tab version conflicts, pagination, account switching and interrupted requests. Acceptance must only advance to arrangements. Browser/live authorization and mobile visual checks remain required; local tests use mocked Supabase responses and do not establish live success.

### Event frontend Stage 4: Leader arrangements and initial publication

Leader routes `/clubs/:clubId/event-plans/new` and `/clubs/:clubId/event-plans/:planId/arrangements` now use the deployed Phase 3 APIs. Leader-created concepts and accepted Officer proposals retain distinct origin labels. The proposal navigation includes Plans and Arrangements, which opens the server-filtered arrangements list. No SQL changes are required.

Draft saves, immutable on-campus submissions and off-campus publication are separate explicit operations using the plan's optimistic version. The saved summary is reviewed before submission/publication; unsaved editor input survives focus refresh without rebasing its version. Saved drafts persist in Supabase. Local unsaved drafts are intentionally not stored in browser storage and are discarded on route exit, account change or confirmed read/access failure. Failed writes are not automatically retried. Uncertain plan creation requires checking existing arrangements before intentionally restarting; the existing RPC has no idempotency key.

Inputs and displayed schedules use Asia/Kuala_Lumpur. Datetime-local values are validated and converted explicitly with UTC+08:00, independent of the browser timezone. Venue selection is paginated and does not establish university availability; unavailable names use a safe label without IDs. Submission reads display immutable revisions, review decisions/reasons and suggested venues/times. Only backend-confirmed publication is labelled published. No Announcement is created and no payment/refund processing is implemented.

Manual Stage 4 checks: current Leader creation; accepted Officer proposal handoff; save/reopen draft; stale two-tab saves; fee/open-registration validation; Malaysia dates from another browser timezone; enabled venue pagination; on-campus submission and externally performed review/changes-requested/rejection; off-campus confirmation and publication; uncertain responses; leadership replacement/vacancy; suspension; account switching; mobile/keyboard layout. Administrator review screens, published revisions and participation management remain deferred. Local mocked tests do not establish live browser success.

### Event frontend Stage 5: university reviews, venues and bookings

The administrator guard now mounts functional `/clubs/admin/events/reviews`, `/clubs/admin/events/requests/:requestId`, and `/clubs/admin/event-venues` pages. Initial immutable submissions open from the review queue using its revision query parameter. Initial reviews and actionable published revisions retain separate server-paginated queues. Review forms use exact revision/version tokens and explicit confirmations; on-campus approval requires external university availability confirmation/reference, while off-campus destinations do not. Frozen schedule approval additionally requires a separate version-bound authorization acknowledgement. Existing effective arrangements and bookings remain in force until Supabase confirms activation.

Venue administration supports manual creation, capacity/enabled/reference updates and audited reasons, using existing optimistic versions. Bookings show cross-club approved CampusLink reservations by selected venue and an explicit Malaysia-time range of at most 366 days, optionally including historical bookings. No student registration/invitation data is fetched for booking display. CampusLink booking results never establish actual university facility availability.

All private reads recheck platform administrator status separately from club authority. Confirmed authorization loss clears sibling administrator panels. Writes have no automatic retries; uncertain results trigger authoritative refresh and require inspection before another deliberate attempt. Venue creation has no idempotency key, so inspect the refreshed directory before creating again. Account changes unmount private state. No migrations, schedulers, database changes, moderation controls or payment features were added.

Contract limitation: the existing APIs expose paginated actionable queues, without a single actionable request read. Review deep links/preflight therefore scan secure server-filtered queue pages (50 records per request within the backend offset limit). This is correct for authorization but may be slower for very large queues. No contract mismatch or required migration was found. Venue availability source is displayed; the save RPC supports manual records and does not accept a source-change argument.

Browser testing remains required: administrator/non-administrator access; initial approve/reject/request-changes; exact revision conflicts and leadership changes; independent queue pagination; current versus proposed arrangements; on-campus/off-campus transitions; external verification; frozen reschedule acknowledgement; venue creation/editing/conflicts; booking ranges and history; failed-response recovery; account switching/revocation; keyboard and mobile layouts. Administrator Event inspection and announcement moderation remain later-stage shells. Local tests use mocked RPCs and do not establish live success.

### Event frontend Stage 6: invitations and participant management

`/clubs/:clubId/events/:eventId/manage` now provides server-authorized organizer workflows, linked from Event Details when the backend grants organizer read access. It uses the deployed Phase 4 and Stage 0 contracts without database changes. Private details/capabilities, invitation history and confirmed participants refresh together, with independent list pagination. Only authoritative occupied capacity is shown; loaded-page participant counts are explicitly not totals because the current RPCs return no aggregate confirmed/pending counts.

Candidate lookup is scoped to the Event. Name search uses a 275 ms debounce, abort/source isolation, keyboard-accessible suggestions and exact Student ID mode. Duplicate name results cannot be guessed from names: use exact Student ID to disambiguate. The API exposes no additional privacy-safe identity label; UUIDs, Student IDs and emails are not rendered in results. Confirmed/pending conflicts remain unselectable. Every issuance rechecks capabilities and the selected candidate, then relies on the secure mutation's final capacity/eligibility checks. Invitations reserve a place for 12 hours using server timestamps.

Cancellation follows each invitation's `can_cancel`, not just the general capability. Leaders can cancel permitted pending invitations; Officers only their own. Participant removal uses `can_remove`, a required reason, confirmation and a fresh Event-scoped record lookup. It does not remove Club membership or impose a rejoining ban. Lifecycle flags prevent organizer mutations during freezes, inactivity or after start; eligible Officers retain organizer workflows during leadership vacancies. Stage 2 student response/withdrawal behavior is unchanged. Leader lifecycle controls remain a Stage 7 placeholder.

Writes never automatically retry. After uncertain responses, private state is refreshed and another action requires a successful explicit authoritative reload. Account changes, access loss and search authorization errors clear affected private data. Read-only list refreshes use the existing focus/periodic pattern; no scheduler or notification service was added. Read preflight may scan server-paginated Event lists to locate an older selected record; no new single-record read RPC exists.

Manual checks: Leader versus Officer cancellation ownership; names/duplicate names/exact and ambiguous Student IDs; keyboard selection; expired invitations; last-place contention; issue/cancel reasons; confirmed participant removal; stale permissions; vacancies; frozen/started/completed/cancelled Events; suspended/archived clubs; account changes; uncertain writes; mobile layout. Local frontend tests use mocked RPCs and do not establish live success. No backend contract mismatches or migration requirements were found.

### Event frontend Stage 7: published lifecycle management

Leader lifecycle routes are `/clubs/:clubId/events/:eventId/lifecycle`, linked from Event Details and Event Management. The administrator Event index now lists server-filtered published plans, linking to `/clubs/admin/events/:eventId/lifecycle?plan=:planId`. The plan query is verified against the administrator inspection read and is not treated as authorization. Existing Stage 5 administrator revision reviews remain responsible for exact-revision and separately authorized frozen rescheduling approval.

Lifecycle pages separate current arrangements from immutable proposed/historical revisions and student-facing status notices. Leader revision forms capture the Event version at editor opening, use Malaysia-local date/time conversion, require reasons, and never silently rebase. Supabase decides whether changes activate directly or remain pending. Any revision from or to on-campus arrangements, and frozen schedule changes, await the appropriate university approval. No Leader control modifies freeze metadata. Confirmed registrations are preserved after rescheduling. Supabase rejects audience/admission/fee changes after any participation activity and capacities below occupied places. There is no aggregate historical-participation flag in current read contracts, so the interface explains these restrictions and relies on the write RPC rather than inferring eligibility from current lists.

Leader cancellation requires a reason, student-facing notice and explicit confirmation. The deployed Phase 5 policy permits ongoing Event cancellation; the UI retains it through `can_cancel_event`. Administrators get separate reason/notice freeze and unfreeze controls, not Leader rights. Freeze deadlines are shown exactly as returned. Deadline-effective cancellation blocks unfreezing even before maintenance persists terminal state. Freezing an already-started published Event may immediately cancel it under the existing Phase 5 policy; the confirmation warns about this. No reconciliation RPC or scheduler is invoked by the interface.

Cancellation snapshots keep confirmed participants separate from pending invitees, with no attendance/payment inference. Pagination is over the server's combined cohort page; headings explicitly refer to that page. An effectively cancelled Event may have no persisted cohort until secure maintenance records it, and the UI does not misreport that as absence of affected students. Inactive-club Leaders see only permitted minimal lifecycle data; private history/cohorts are not queried. Administrators retain separate inspection access. Account changes, authorization failures, focus refreshes and mutation outcomes invalidate private reads. Uncertain writes require an explicit successful authoritative reload before another attempt.

Manual checks: Leader versus Officer/member denial; off-campus direct and on-campus pending revisions; original versus proposed reservation/schedule; occupied-capacity and historical-participation restrictions; stale editor versions; Leader cancellation before/during an Event; administrator freeze/unfreeze; deadline passage while a form is open; frozen reschedule review; cancelled/completed terminal states; separate cancellation cohorts; suspended/archived minimal views; role/account changes; mobile/keyboard layouts. Local mocked regression tests do not establish live Supabase or browser success. No migrations or backend contract changes were needed. No payment processing, notification delivery, moderation or maintenance service was added.

### Event frontend Stage 8: administrator moderation and private inspection

The existing administrator routes now provide an announcement queue/detail and full Event inspection queue/detail. `/clubs/admin/announcements` uses `get_admin_club_posts` with server-side title, Club and all/archived/unarchived/deleted filters before pagination. Details use only `get_admin_club_post`, `get_admin_club_post_comments` and `get_club_post_moderation_history`. Attachments come from the administrator metadata read and use the existing authenticated `club-post-images` download path, no-store requests and revocable object URLs. No ordinary post read or signed/public URL is used to inspect administrator content.

Archive/unarchive uses `moderate_club_post` with mandatory reason, explicit confirmation, captured version and preflight read. Deleted announcements have no restore action. Original audience values are never changed by this workflow. After uncertain responses, reload the post/history and explicitly acknowledge the authoritative result before another action; writes never automatically retry. Administrator status is rechecked on private reads and writes separately from Club roles.

`/clubs/admin/events` now includes private Officer concepts, Leader plans and all supported Event states, with backend status/title/Club filters. `/clubs/admin/events/plans/:planId` displays the original concept, attributed decision, arrangement draft, immutable revisions/reviews, published/historical status, booking state and paginated audit reasons. Existing approval, venue and lifecycle navigation remains available. Ordinary student/proposal APIs are not used for private inspection. Club filter choices use only id/name/status from the existing RLS-protected clubs table, with separately paginated options covering all Club lifecycle states. No profile fields are queried.

Hidden-content correction: ordinary post details no longer render retained data after a failed refresh or authorization failure. Successful background refreshes preserve editing drafts and original optimistic versions. Moderation invalidation immediately rechecks open announcement views and authenticated images in this tab and, when BroadcastChannel is available, other same-origin tabs. Only an invalidation marker is broadcast. Image failures clear/revoke object URLs, and unmount/account changes abort outstanding reads. Other clients still rely on existing focus/periodic checks; there is no new Realtime subscription, scheduler or delivery service. Already downloaded files cannot be retroactively revoked.

No migrations or genuine RPC signature mismatches were found. Inspection revision/draft reads return internal venue references rather than joined venue names; the interface does not display UUIDs and links to existing venue/review tools for further inspection. Cleaned-up image files may be unavailable even though historical administrator metadata remains. Local mocked tests do not establish live browser success.

Manual checks: ordinary-user administrator denial; restricted and inactive-Club announcement inspection; images and deleted comments; all queue filters and independent pagination; archive/unarchive preserving Public/Club-only/Officer-only audiences; deleted post restoration blocked; stale and uncertain writes; moderation history; ordinary read/image clearing in a second tab; private proposals/drafts/reviews and Event audit inspection; frozen/cancelled/completed Event links; administrator revocation/account switching; responsive and keyboard layouts. No database changes, payments, notification delivery, lifecycle scheduler, deployment or commit were performed.
