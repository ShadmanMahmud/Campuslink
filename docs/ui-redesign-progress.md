# CampusLink UI redesign — persistent progress

**Central source of truth. Last updated: 2026-12-04, Asia/Kuala_Lumpur.**

## Current checkpoint — read this first

- **Active phase:** Event execution, live registration and optional attendance. Local implementation prepared for migration review.
- **Status:** New `20261204000300_club_event_execution.sql` and matching frontend are local. The user’s existing reclamation and cancellation migrations are prerequisites.
- **Next action:** Review the [execution workflow](event-execution-and-attendance.md) and run controlled staging checks, including real concurrent PostgreSQL sessions and authenticated browser role flows.
- **Do not reset the working tree.** Large existing tracked modifications and untracked source directories predate this project. They contain working CampusLink functionality and previous refinements.

Companion documents:

- `C:/CampusLink/docs/ui-redesign-audit.md`: source findings, priorities, feature inventory, regression risks and verification gaps.
- `C:/CampusLink/docs/ui-redesign-design-system.md`: user-approved design direction and proposed implementation standards.

## Objectives and non-negotiable rules

Make the whole existing application elegant, compact and consistent through incremental presentation work. Use neutral surfaces, quiet 1px borders, restrained radii/shadows, readable 24/18/15/14/12px hierarchy, Lucide icons, 34–36px desktop controls and approximately 44px touch targets. Keep essential navigation and official/destructive actions labeled. Preserve editorial link recognition, keyboard focus, long content and mobile usability.

No business logic, SQL migrations, RLS, permissions, authentication requirements, approval flows, membership/Officer/Leader authority, Marketplace ownership, image security, Event lifecycle/booking rules or payment boundaries may change. Do not invent functionality or remove working features for appearance. No hosted SQL, deployment, commits, pushes, schedulers or notification services. Work autonomously within an approved batch, then stop at agreed review checkpoints.

## Existing work to preserve, not repeat

- Student/Administrator workspace split with account-scoped preference, backend administrator verification and protected deep links.
- Three Club Administration tabs; secure application history; dedicated Officer and pending membership-invitation pages.
- Existing Club Home/About separation, permission-based tools, directory role groups, nomination/appointment/membership workflows.
- Full implemented Event proposals, arrangements/editor steps, Leader dashboard, participant tools, initial/revision review, venue calendars/buffers, lifecycle and official inspection.
- Grouped administrator Event actions and Lifecycle-to-details focus link.
- Recent compact Activity/post UI: Lucide buttons, retained search filters, native links, real dislikes, inline comments, private images, post options and discussion pagination.
- Existing tests, validation, immutable versions and uncertain-write recovery. The latest “expand composer on Comment” requirement is a future reviewable change; current visible feed composer must not be mistaken for an already completed requirement.

No prior page is automatically accepted as fully modernized. Reuse good work and inspect only its remaining inconsistencies.

## Route inventory

**60 concrete route patterns** below; wildcard dispatch/fallbacks are listed separately and are not counted as pages. Approximate scope is **35 route-facing component names, 68 TSX modules and eight CSS files**. Component count is not a claim of 68 screens. Source roots are `C:/CampusLink/src/` and `C:/CampusLink/src/clubs/events/`.

Access shorthand: **V** = existing verified-student guard plus backend authorization; **A** = verified platform administrator (independent of club authority); **L** = current eligible Leader; **O** = eligible Officer. Hints/hidden controls never authorize a mutation. All role/state variants still require backend checks.

### App, account, Activity and Marketplace — 13 routes

| # | Route | Current component / source | Access and key states |
|---|---|---|---|
| 01 | `/` | HomePage — `C:/CampusLink/src/App.tsx` | Public welcome/feature cards; workspace preference can restore admin landing |
| 02 | `/signup` | AuthPage — `C:/CampusLink/src/auth/AuthPage.tsx` | Public; confirmation-sent/error/form states |
| 03 | `/login` | AuthPage — same file | Public; verified account redirects home |
| 04 | `/profile` | ProfilePage — `C:/CampusLink/src/profile/ProfilePage.tsx` | V; own editable/read-only identity fields |
| 05 | `/academic-forums` | FeaturePage — `C:/CampusLink/src/App.tsx` | V; **Coming soon placeholder**, no forum feature |
| 06 | `/messages` | FeaturePage — same file | V; **Coming soon placeholder**, no messaging feature |
| 07 | `/events` | ActivityHub → EventDiscoveryPage — `C:/CampusLink/src/clubs/events/ActivityHub.tsx` | V; server-filtered global Event discovery |
| 08 | `/events/announcements` | ActivityHub → PostsFeed — `C:/CampusLink/src/clubs/ClubPosts.tsx` | V; public announcements and existing interactions |
| 09 | `/marketplace` | ListingsPage — `C:/CampusLink/src/marketplace/ListingsPage.tsx` | V; search/suggestions/category/sort/paging |
| 10 | `/marketplace/mine` | ListingsPage (mine) — same file | V; own listing status/edit/delete controls |
| 11 | `/marketplace/new` | NewListing — `C:/CampusLink/src/marketplace/ListingForm.tsx` | V; existing upload/create validation |
| 12 | `/marketplace/:listingId` | ListingDetails — `C:/CampusLink/src/marketplace/ListingDetails.tsx` | V; permitted listing/seller information |
| 13 | `/marketplace/:listingId/edit` | EditListing — `C:/CampusLink/src/marketplace/ListingForm.tsx` | V + actual seller authorization |

### Clubs and membership — 14 routes

All are nested in `C:/CampusLink/src/clubs/Clubs.tsx` under V.

| # | Route | Current component | Additional boundary |
|---|---|---|---|
| 14 | `/clubs` | ExploreClubs | Active eligible directory; full server search |
| 15 | `/clubs/mine` | MyClubs | Led/joined clubs and membership history |
| 16 | `/clubs/invitations` | MyInvitations | Own Club/Event/Officer categories; leadership inbox preserved |
| 17 | `/clubs/applications` | ClubApplications | Own club applications, submission/withdrawal/history |
| 18 | `/clubs/:clubId` | ClubDetails (Home) | Eligible club read; embedded Events/posts; role actions |
| 19 | `/clubs/:clubId/about` | ClubDetails (About) | Membership summary and permitted management navigation |
| 20 | `/clubs/:clubId/members` | ClubMembers | Authorized ordinary member directory; management actions separately protected |
| 21 | `/clubs/:clubId/posts` | PostsFeed | Audience-scoped feed/search/sort/author filter; permitted author tools |
| 22 | `/clubs/:clubId/posts/:postId` | PostDetails | Audience read; action flags; author deletion rights remain separately supported |
| 23 | `/clubs/:clubId/officers` | ClubOfficerPage | Current L of active club only for appointment management |
| 24 | `/clubs/:clubId/settings` | ClubManagementPage (settings) | Current L, active club |
| 25 | `/clubs/:clubId/invitations` | ClubManagementPage (invitations) | Active Restricted club; authorized Invite Members capability |
| 26 | `/clubs/:clubId/invitations/pending` | PendingInvitations | Scoped read/cancellation ownership permissions |
| 27 | `/clubs/:clubId/my-events` | LeaderEventDashboard | Active club/current L; server categories and private notices |

Source families: `C:/CampusLink/src/clubs/ClubStudentPages.tsx`, `ClubInvitations`, `ClubMembers`, `ClubPosts`, `ClubOfficers`, `ClubManagementPages` components and `C:/CampusLink/src/clubs/events/LeaderEventDashboard.tsx`. Concrete component modules are inventoried by the audit; the identifiers here distinguish views, not new routes.

### Student/Officer/Leader Events — 13 routes

Route metadata: `C:/CampusLink/src/clubs/events/eventRoutes.ts`; actual component wiring: `C:/CampusLink/src/clubs/Clubs.tsx`.

| # | Route | Current component | Additional boundary |
|---|---|---|---|
| 28 | `/clubs/events` | EventDiscoveryPage | Authorized published discovery |
| 29 | `/clubs/my-events` | MyEventsPage | Own participation/history |
| 30 | `/clubs/event-updates` | EventUpdatesPage | Own backend outbox notices; no delivery/unread claims |
| 31 | `/clubs/:clubId/events` | EventDiscoveryPage | Club-scoped authorized discovery |
| 32 | `/clubs/:clubId/events/:eventId` | EventDetailsPage | Audience or existing essential-only participation read |
| 33 | `/clubs/:clubId/events/:eventId/lifecycle` | EventLifecyclePage | Current L; inactive-club minimal read rules remain |
| 34 | `/clubs/:clubId/events/:eventId/manage` | EventManagementPage | Eligible organizers; server record/action permissions |
| 35 | `/clubs/:clubId/event-proposals` | EventProposals | L/all or O/own, exact proposal RPC rules |
| 36 | `/clubs/:clubId/event-proposals/new` | EventProposals (create) | Eligible O; active club/current Leader required |
| 37 | `/clubs/:clubId/event-proposals/:planId` | EventProposals (detail/history) | Owner O/current L; vacancy own-edit/cancel rules preserved |
| 38 | `/clubs/:clubId/event-plans/new` | EventArrangements (Leader plan) | Current eligible L only |
| 39 | `/clubs/:clubId/event-plans/:planId/arrangements/history` | EventArrangements (history) | Authorized Leader planning read |
| 40 | `/clubs/:clubId/event-plans/:planId/arrangements` | EventArrangements | Authorized L, exact versions/media/draft/submission rules |

### University administration — 20 routes

All require A through existing workspace and route guards plus authoritative RPC checks. Platform administrator status alone does not grant L/O/member powers. Current official inspection boundaries must remain; older descriptions of unrestricted proposal/draft inspection are not authorization.

| # | Route | Current component / purpose |
|---|---|---|
| 41 | `/clubs/admin` | AdminOverview; legacy `#manage-clubs` redirects into Club Administration |
| 42 | `/clubs/admin/clubs` | ClubsAdmin: Pending Applications / Manage Clubs / Application History |
| 43 | `/clubs/admin/events` | AdminEventInspection → official published Event queue |
| 44 | `/clubs/admin/events/:eventId/lifecycle` | EventLifecyclePage (administrator); Freeze/Unfreeze and history |
| 45 | `/clubs/admin/events/reviews` | AdminEventReviews; pending/history and initial revision query |
| 46 | `/clubs/admin/events/plans/:planId` | AdminEventInspection; Event Details / Administrative Actions |
| 47 | `/clubs/admin/events/requests/:requestId` | AdminEventReviews; exact submitted published-revision review |
| 48 | `/clubs/admin/event-venues` | AdminEventVenues landing |
| 49 | `/clubs/admin/event-venues/new` | AdminEventVenues → VenueEditorForm |
| 50 | `/clubs/admin/event-venues/all` | AdminEventVenues directory |
| 51 | `/clubs/admin/event-venues/unassigned` | UnassignedVenueRequests |
| 52 | `/clubs/admin/event-venues/:venueId` | AdminEventVenues overview |
| 53 | `/clubs/admin/event-venues/:venueId/edit` | VenueEditorForm for selected venue |
| 54 | `/clubs/admin/event-venues/:venueId/scheduling` | VenueBufferSettings |
| 55 | `/clubs/admin/event-venues/:venueId/bookings` | VenueCalendar |
| 56 | `/clubs/admin/event-venues/:venueId/bookings/history` | VenueCalendar historical view |
| 57 | `/clubs/admin/event-venues/:venueId/bookings/:bookingId` | AdminEventVenues booking detail |
| 58 | `/clubs/admin/events/reviews/:revisionId/alternative` | VenueAlternativePage; calendar suggestion without reservation |
| 59 | `/clubs/admin/announcements` | AdminAnnouncements moderation queue |
| 60 | `/clubs/admin/announcements/:postId` | AdminAnnouncements inspection / archive decisions / history |

### Existing navigation state to preserve

- Marketplace: `q`, `category`, `sort`, `page` URL parameters and suggestion keyboard behavior.
- Club Administration: `?tab=pending-applications|manage-clubs|application-history`; legacy `#manage-clubs` remains supported.
- My Invitations: `#club-invitations`, `#event-invitations`, `#officer-invitations`; own leadership invitations are existing content, not a fourth primary tab to invent/remove.
- Members: `?view=restrictions` deep link.
- Leader dashboard: `?tab=drafts|pending_approval|published|needs_attention|history`.
- University reviews: `?tab=pending-approvals|review-history`, existing compatibility aliases, `?revision=...`; calendar suggestion state is bound to account/revision/version.
- Administrator lifecycle: `?plan=...`; Request Cancellation links back to `#administrative-actions` and focuses it.
- Post details: `#comments`; `location.state.editPost`; editor/media versions and draft preservation.
- Venue calendars: preserve existing view/date/filter state as implemented; do not invent a new URL contract while restyling.
- Unknown App path redirects to `/`; unknown nested Clubs/Marketplace/Activity/admin paths show their existing unavailable states. Router wildcards and layout wrappers are not extra feature pages.

## Prioritized phase/batch checklist

### A — audit and checkpoint (current)

- [x] Inspect actual router and route-facing components; distinguish placeholders from working features.
- [x] Inventory shared primitives, CSS duplication, permissions/state boundaries and existing prior work.
- [x] Create audit and design-system specifications.
- [x] Create this progress/recovery document.
- [x] Finish fresh baseline checks and documentation-only fingerprint verification.
- [x] User approved initial audit and B1.

### B — shared foundations (B1 implemented)

- [x] **B1 implementation: tokens + compatible compact primitives**, limited Activity pilot. Automated results below; rendered acceptance pending.
- [ ] **B2: shared page hierarchy/layout/navigation**, opt-in PageHeader/Toolbar/feedback conventions and Home/workspace shell; stop for review before broad feature migration.

### C — student-facing batches (not started)

- [ ] C1: login/signup/Profile presentation (3 routes); add direct Auth/Profile tests before changing forms.
- [x] C2 implementation: Marketplace browse/mine/details/create/edit (5 routes), Batch 3. Automated checks pass; rendered visual acceptance pending.
- [x] C3 implementation: directory/My Clubs/Home/About/My Applications (Batches 2/4/4.1). Rendered visual acceptance pending.
- [ ] C4: Activity/announcements/post details/shared comments (about 5 overlapping route/embedded surfaces); build on existing refinement; explicit composer expansion review.
- [ ] C5: My Events, Event Updates, Event details and invitation inbox states; preserve categories, own/private history and eligibility.
- [ ] C6: Home and Forums/Messages placeholder consistency only; no implementation of absent features.

### D — club management batches (not started)

- [x] D1 implementation (Batch 4): members/restrictions, membership settings/invites and officers; ordinary read access remains separate from manager permissions. Rendered visual acceptance pending.
- [ ] D2: proposal list/create/detail, Leader plan/arrangements/history and My Club Events dashboard (7 route patterns plus state variants).
- [ ] D3: published participant management and Leader lifecycle/revision/cancellation/history; preserve notices and all lifecycle restrictions.

### E — university administration batches (not started)

- [ ] E1: overview and three-tab Club Administration, club status/nomination/history.
- [ ] E2: initial/revision reviews, review history and calendar alternatives; keep mandatory external verification.
- [ ] E3: official Event inspection/lifecycle and announcement moderation; retain distinct privileged reads.
- [ ] E4: venue landing/directory/unassigned requests/create/overview/edit/scheduling/calendar/history/booking views (10 venue-related route patterns including the landing).

### F — cross-application acceptance (not started)

- [ ] Review every route/state against shared control/type/spacing/icon patterns.
- [ ] Review desktop 1440px, tablet 1024px and mobile 390px, with keyboard/zoom/long content.
- [ ] Verify authorization-based visibility, account switches, hidden media, uncertain writes and history navigation.
- [ ] Run final build/lint/frontend regressions; document any backend/operational gaps without changing them.
- [ ] User acceptance checkpoint. No deployment/commit implied.

## Exact proposed first implementation batch — B1

**Approved and implemented.** Small reusable foundation; no global restyle.

1. Add a semantic token stylesheet (proposed `C:/CampusLink/src/ui/tokens.css`) and a deliberate import in `C:/CampusLink/src/main.tsx`. Defining tokens must not change global root font size or existing element selectors.
2. Generalize the existing IconButton/CompactSearch/CompactPages implementations into a shared UI location, retaining compatible exports from `C:/CampusLink/src/clubs/ActivityControls.tsx`. Keep CommentComposer's functionality unchanged in B1.
3. Move/alias only the necessary control styles to shared scoped classes, using tokens. Preserve 34px desktop/44px touch dimensions, focus/disabled states, search persistence and page lookahead behavior.
4. Use the already-refined Activity toolbar as the pilot consumer. Keep routes, labels, data fetching, debounce, filters, post reactions and forms unchanged; no new API calls.
5. Add/extend focused accessible-control regressions and run existing Activity/post/route/account tests. Then run build, lint and the full frontend suite.
6. Render that pilot at 1440/1024/390 in an isolated mock browser preview, plus keyboard/active-filter/pagination states; record real screenshots or mark a concrete blocker.
7. Update all three documents with exact files, results, unresolved issues and next action; stop for review before B2.

Estimated batch footprint: **6–9 source/test/config files plus the three progress documents**, approximately **three shared primitives and two global Activity route surfaces**. No Marketplace/Auth/administrator form migration, no dependency install and no broad CSS cleanup. Final file names may follow repository conventions, but scope must remain this small.

## Testing and verification ledger

| Check | Current audit status | Meaning |
|---|---|---|
| `npm run build` | PASS | TypeScript + Vite; no deployment |
| `npm run lint` | PASS | Source lint, not visual verification |
| `npm run test:frontend` | PASS: 33 tests, 0 failures/skips | 26 configured test files; mocked UI/API and source contracts, not live Supabase |
| Fresh 1440/1024/390 visual review | NOT RUN in initial audit | Per-batch gate; no whole-app visual success claimed |
| Historical Activity/post preview | Previously documented only | Offline mock Edge at 390/1280; not current whole-app acceptance |
| Authenticated hosted Supabase tests | NOT RUN | No credentials, live mutations, approvals or hosted SQL used |
| Native concurrency / SQL regression runs | NOT RUN, outside this presentation audit | Existing SQL/security logic is not being changed |
| Application/tests/migrations/package content unchanged | PASS: before/after SHA-256 fingerprints match | 132 src files, 30 test/support files, 54 migration files, package.json and package-lock.json unchanged |

Existing frontend test files: activity-ui, posts, post-image-selection, storage-request-auth, event-api, event-routes, student-events, event-proposals, event-arrangements, event-dashboard, workspace, club-administration, application-history, admin-events, venue-buffers, venue-creation-integration, venue-calendar, event-management, event-cancellation-requests, event-lifecycle, admin-moderation, local-audit, sql-contract-source, club-activity-navigation, invitation-tabs and club-home-interactions. All live-data claims must be separated from their mocked/API/source checks.

## Known issues, limitations and decisions awaiting review

- Approve B1 scope before UI implementation. Do not automatically start phases C–F after this audit.
- Global public announcement title search is not supported by its current RPC. No backend change is authorized for this redesign.
- Forums and Messages are placeholders. A complete chat/forum system is not part of this work.
- Existing UI documentation contains stale stage/shell descriptions. Treat actual route wiring/source as authoritative.
- Older and newer CSS patterns coexist. Global selector changes are high risk; token adoption is opt-in and incremental.
- Most automated tests are mocked UI/API/source-contract tests. No current screenshot-diff or automated contrast/a11y scanner is configured. Auth/Profile/Marketplace need more direct regression coverage before their batches.
- Browser tooling can support isolated mock rendering; prior localhost access needed a server outside the sandbox. Never inspect the previously restricted Firefox session or bypass URL enforcement. Do not use production credentials/data to obtain screenshots.
- Official administrative inspection and ordinary post/club reads have different boundaries. Do not broaden either while aligning appearance.
- Review existing rescheduling/revision/cancellation UI without adding new workflows or changing whether the backend authorizes them.

## Files changed in this audit only

1. `C:/CampusLink/docs/ui-redesign-progress.md` — new central ledger.
2. `C:/CampusLink/docs/ui-redesign-audit.md` — new source findings and opportunities.
3. `C:/CampusLink/docs/ui-redesign-design-system.md` — new design contract.

All existing source/package/test/migration working-tree changes predate this audit and must be preserved. Temporary command logs are not deliverables and should be removed after results are recorded.

## Resume protocol and exact next action

1. Read this document, the audit and the design-system specification **before editing**.
2. Inspect `git status --short`, `git diff --stat` and actual untracked source files; do not rely on tracked diffs alone. Never reset, clean, revert or overwrite existing work automatically.
3. Compare actual files/tests with the current checklist. A historical “passed” result is not proof an interrupted later edit is complete.
4. If Phase A baseline recording is still pending, finish those checks and the hash comparison, update the ledger, and stop for review.
5. If the audit has been accepted and B1 explicitly approved, inspect current ActivityControls/activity CSS/tests and implement only B1. Preserve compatible imports and security/data-flow behavior.
6. At each meaningful batch update active phase, incomplete task, exact changed files, test commands/results, visual evidence, known issues and next action. Record failure/blocking conditions immediately rather than marking the batch complete.
7. Usage-limit interruption does not authorize commits or guarantee unattended continuation. Resume from the last incomplete approved batch once work is available.

## Batch 1 implementation ledger — 2026-12-02

- Added semantic tokens without global element/root-font changes.
- Extracted IconButton, CompactSearch and CompactPages; retained old exports and Activity class aliases. Added CompactToolbar. CommentComposer logic unchanged.
- Event discovery toolbar uses the shared group; announcement heading/refresh uses it without inventing unsupported global title search. Filters, debounce, RPCs, pagination and permission flows unchanged.
- Removed duplicate Activity toolbar sizing rules; scoped the Event 44px blanket override to opt-in toolbar/pagination. Desktop controls 34px, icons 18px, mobile targets 44px; expandable search retains values and focus behavior.
- Files: src/ui/tokens.css; src/ui/controls.css; src/ui/CompactControls.tsx; src/main.tsx; src/clubs/ActivityControls.tsx; src/clubs/activity.css; src/clubs/events/EventDiscoveryPage.tsx; src/clubs/ClubPosts.tsx; tests/activity-ui.test.mjs; these three redesign documents.
- Focused regressions cover export identity, accessible toolbar/button names, disabled actions, busy/last-page paging, token/scoping source contracts, plus existing search focus/Escape/clear/retention and post privacy/interaction tests.
- Browser verification: BLOCKED by automatic approval review on browser-state inventory because it could inspect the previously restricted session. No alternate browser automation or indirect workaround attempted. 1440/1024/390, actual geometry, contrast and keyboard rendering are NOT VERIFIED. Require a separately approved isolated preview target; do not retry restricted Firefox.
- No SQL, backend, dependencies, Marketplace, authentication or administrator workflow changes. No deployment/commit.
- Exact next action: stop for user review. Before B2, complete the visual gate in an approved isolated preview and review this pilot.

### Batch 1 final validation

- npm run build: PASS (TypeScript + Vite).
- npm run lint: PASS.
- node --test tests/activity-ui.test.mjs: PASS, 1 reported test file containing focused interaction/source-contract assertions.
- npm run test:frontend: PASS, 33 tests, 0 failed/cancelled/skipped, final run after all component/test changes. Mocked/local results only.
- 1440px/1024px/390px visual and rendered keyboard checks: BLOCKED / NOT VERIFIED, as explained above. B1 is ready for code review; visual acceptance remains outstanding.
- Temporary logs removed after recording results. No application implementation continues until the next review checkpoint.

## Batch 2 — approved student-interface implementation

Scope: /events, /events/announcements, Club Home and post details/shared student components. The user accepted Batch 1 and approved this focused student batch (distinct from the older proposed B2 shell batch). No unrelated page modernization is authorized.

### Completed

- Campus Activity keeps one visible page heading and the existing labeled Event/Announcement navigation. Global discovery/announcement headings remain available to assistive technology without repeated visible titles; standalone/Club section titles remain visible.
- Club Home omits its repeated current-club breadcrumb name, keeps the name/status header and all Home/About destinations, applies scoped compact typography/surfaces, and uses labeled CalendarPlus Create/Propose links with unchanged role reads.
- Announcement filters reuse CompactToolbar with slim author/sort selects and retained expandable search. Create Post/Manage Posts use accessible icons grouped in an action toolbar, with unchanged authorization and editors. Global public feed does not invent unavailable title search.
- Feed Comment opens a compact inline composer (collapsed by default), focuses it, and preserves drafts across collapse/reopen and recoverable refresh. Posting remains local; View comments retains native full-discussion navigation, including for read-only viewers. Permission loss removes the composer. No reaction/comment RPC changes.
- Existing shared PostCard/three-dot management menu, deletion confirmations, media enlargement, paginated discussions, trash controls, visibility/action flags and post detail interface retained. Shared student typography/spacing refined; no competing social component introduced.

### Changed files in Batch 2 only

- src/clubs/AnnouncementInteractions.tsx
- src/clubs/ClubPosts.tsx
- src/clubs/ClubHomeEventActions.tsx
- src/clubs/ClubStudentPages.tsx
- src/clubs/ClubActivityNavigation.tsx
- src/clubs/events/ActivityHub.tsx
- src/clubs/events/EventDiscoveryPage.tsx
- src/clubs/activity.css
- src/clubs/posts.css
- tests/activity-ui.test.mjs
- tests/club-home-interactions.test.mjs
- tests/club-activity-navigation.test.mjs
- tests/post-image-selection.test.mjs
- docs/ui-redesign-progress.md, docs/ui-redesign-audit.md, docs/ui-redesign-design-system.md

### Validation and continuity

- Initial focused run caught text-only action selectors after icon conversion; updated those to accessible names while retaining permission, destination and upload assertions. An additional assertion covers collapsed composer focus/draft retention and read-only discussion navigation.
- Final focused suite: PASS, 4/4 files (activity-ui, club-home-interactions, club-activity-navigation, post-image-selection).
- Final npm run test:frontend: PASS, 33/33 tests, 0 failed/cancelled/skipped.
- Final npm run build: PASS (TypeScript + Vite). Final npm run lint: PASS.
- These are local mocked UI/API/source-contract results, not hosted integration or rendered visual verification.
- Rendered 1440/1024/390 checks: PENDING / NOT VERIFIED. Prior browser restriction remains in force; no browser inventory, restricted session, alternate automation or workaround attempted in Batch 2.
- No database/migration/RLS/API/permission changes, dependencies, deployment or commits. Existing dirty/untracked work preserved.
- Exact resume action: read this ledger and inspect the working tree; wait for Batch 2 review before further implementation. Temporary logs were removed after results were recorded. Next batch must be agreed separately; no automatic Marketplace/Auth/admin changes.

## Batch 2 final post refinement — 2026-12-02

### Implemented

- Create Post now opens a focused, contained editor panel instead of expanding the announcement feed. Feed/filter state stays in the parent; existing role checks remain authoritative. No new route or RPC.
- Editor retains Title/Body/Audience/Allow comments/private image selection and saving. Compact aligned settings, optional audience guidance and sticky Publish/Save + Cancel actions. Title receives focus. Reloading details no longer explicitly closes an active edit.
- Dirty drafts require confirmation before Cancel, warn on document reload/close and guard ordinary anchor navigation (including navigation while busy). Refusing Cancel keeps selected pictures and text. No localStorage persistence of private content. Authorization/account loss intentionally retains its existing privacy behavior.
- Your posts now reuses PostOptions, with authorized Edit and Delete in a top-right overflow menu. Existing destination/edit intent, busy disablement, original-author deletion and confirmation in parent are preserved. Feed/detail already used this menu and are retained.
- Feed has one icon-only full-discussion link when comments expand; duplicate text View comments render branches removed. Inline composer/draft behavior unchanged. Reload interactions is visually secondary with visible hover/focus.

### Exact changed files

- src/clubs/ClubPosts.tsx
- src/clubs/PostEditor.tsx
- src/clubs/AuthoredPostActions.tsx
- src/clubs/AnnouncementInteractions.tsx
- src/clubs/posts.css
- tests/posts.test.mjs
- tests/activity-ui.test.mjs
- tests/post-image-selection.test.mjs
- docs/ui-redesign-progress.md, docs/ui-redesign-design-system.md, docs/ui-redesign-audit.md

### Validation / remaining work

- Focused regressions pass: 3/3 files. Include editor focus/isolation, successful creation/image payloads, editing/version preservation, cancellation refusal/confirmation, reload/link dirty guards, menu edit navigation/disabled actions, Escape focus and existing deletion confirmation, reactions/privacy.
- Final npm run build: PASS. npm run lint: PASS. npm run test:frontend: PASS, 33/33 tests, 0 failed/cancelled/skipped. All local mocked/source checks; no live integration claim.
- Earlier run exposed the test's lack of a discard-confirmation response; test now explicitly covers refusing then accepting discard. No authorization assertions removed.
- Browser visual/geometry checks at 1440/1024/390: PENDING, not attempted due to existing restricted-browser boundary. DOM keyboard/focus tests are not rendered-browser verification.
- Limitation: native Back/Forward client-side navigation is not intercepted by the local anchor guard. Full route blocking requires a separate router integration review; no guarantee of automatic draft recovery is made. Use Cancel (with confirmation) or Publish/Save before leaving. Browser reload warnings remain subject to normal browser policies.
- No SQL/migration/RLS/backend/dependency changes, hosted requests, deploy or commits.
- Exact next action: wait for refinement review; no next batch authorized. Temporary command logs removed after results were recorded.

## Batch 3 — Marketplace

### Completed scope

- Browse/My Listings header uses one title with a discoverable compact Create listing action. Removed duplicate create navigation link; all existing URLs remain routable.
- Visible Marketplace search retains existing URL/debounce/autocomplete/keyboard behavior, with a shared icon submit action. Category/sort use CompactToolbar; paging uses shared CompactPages with unchanged server paging/lookahead.
- Responsive card grid, consistent 4:3 images, restrained type, RM prices/Negotiable metadata, seller name and explicit Available/Reserved/Sold labels. Existing get_marketplace_sellers RPC projection reused once per page rather than querying private profiles or per-card requests. Missing names use Name unavailable.
- My Listings reuses ownership-filtered records, keeps status selection and deletion confirmation, and moves Edit/Delete into a keyboard-accessible three-dot menu (Escape/outside focus close).
- Listing details retain authenticated images, authorized seller identity/university, own-edit action and grouped status/category/condition/description. No new messaging/payment features.
- Create/Edit forms have aligned fields, compact inputs, inline native field errors and unchanged listingFields/validatePhotos/server-write checks. Creation has local selected-photo previews with URL cleanup; native file input remains the upload source. Existing edit cannot replace/reorder images; no such capability was invented.
- Unsaved Cancel confirmation and reload/close warning. No browser storage of private drafts. Internal navigation/Back/Forward route blocking remains outside this batch; no automatic recovery guarantee.

### Files changed

- src/marketplace/Marketplace.tsx
- src/marketplace/ListingsPage.tsx
- src/marketplace/MarketplaceSearch.tsx
- src/marketplace/ListingDetails.tsx
- src/marketplace/ListingForm.tsx
- src/marketplace/marketplaceApi.ts (read-only seller projection extraction; mutation/security logic unchanged)
- src/marketplace/marketplace.css
- tests/marketplace-ui.test.mjs (new mounted/transport-mocked regression suite)
- package.json (include new test in existing frontend command; no dependency changes)
- docs/ui-redesign-progress.md, docs/ui-redesign-design-system.md, docs/ui-redesign-audit.md

### Validation and remaining work

- Final focused Marketplace suite: PASS (1 file with mounted interaction/native validation and real API transport-mock assertions).
- Test harness initially mocked only the file input's public getter; corrected to use happy-dom's files setter so native FormData receives the selection, and asserts the file payload.
- Initial synchronous preview-state effect lint warning removed: URL creation occurs in selection handler, cleanup on replacement/unmount. No lint suppression.
- Final npm run build: PASS. npm run lint: PASS with no warnings. npm run test:frontend: PASS, 34 tests, 0 failed/cancelled/skipped across 27 configured files. Local mocks/source contracts only.
- Visual checks at 1440/1024/390: PENDING / NOT VERIFIED. Restricted sessions not inspected, no browser inventory/retry/workaround. CSS/DOM tests are not visual acceptance.
- No SQL, RLS, hosted requests, migration changes, new dependencies, deployment or commits. Existing unrelated work preserved.
- Exact resume action: read this ledger and inspect the working tree; wait for Batch 3 review. Temporary logs removed after recording results. Next batch is not yet approved; do not automatically redesign Profile/Auth or administration.

## Batch 3 final targeted refinement — 2026-12-02

- Marketplace search starts as a 34px icon (44px mobile); opens/autofocuses a 260px desktop input with responsive mobile width. Clear explicitly resets the filter; Close/Escape retain it and return focus. Active color/dot, tooltip and screen-reader text identify retained queries. Existing suggestion ranking/debounce/URL filtering/keyboard selection and cancellation helper unchanged; closing hides/cancels suggestion reads.
- Extracted the existing seller menu to ListingMenu. Detail header shows its pencil + Edit link only for the owner; bottom duplicate removed. My Listings retains its existing Edit/Delete and confirmation, now with shared outside-pointer/Escape/focus dismissal. No extra detail-delete action.
- Changed files: src/marketplace/MarketplaceSearch.tsx; src/marketplace/ListingDetails.tsx; src/marketplace/ListingMenu.tsx (new); src/marketplace/ListingsPage.tsx (reuse extracted menu); src/marketplace/marketplace.css; tests/marketplace-ui.test.mjs; the three redesign documents.
- Final validation: npm run build PASS; npm run lint PASS without warnings; focused Marketplace suite PASS; npm run test:frontend 34/34 PASS, 0 failures/cancellations/skips (including the late-suggestion and responsive CSS assertions). Mocked/local tests only.
- Tests cover closed initial state, opening focus, Close/Escape/filter retention/reopen/clear, autocomplete arrows/Enter, late results after collapse, owner-only one edit action, actual edit navigation, outside click/Escape/focus and existing seller/create/edit/delete regressions. CSS assertions are not browser geometry verification.
- Rendered 1440/1024/390 checks remain PENDING / UNVERIFIED; restricted browser sessions not accessed or retried. No backend/API/SQL/schema/RLS/auth changes, deploy or commits.
- Next action: wait for refinement review. No next batch authorized. Temporary logs removed after recording results.

## Batch 4 — Club Management

### Scope and actual architecture

- About & Management, member directory/rejoin restrictions, membership settings, Restricted membership invitation management/pending view, officer management, student club applications. Scoped styling only for these surfaces.
- Existing system uses Open Club join/leave and account-bound Restricted invitations/renewals. There is no separate student join-request approval queue or payment-proof upload interface to redesign. No payment/proof feature was invented.
- Leadership nomination/replacement is an administrator workflow excluded by this batch. ClubLeadership/administrator workflows and their confirmations remain unchanged. Officer acceptance/inbox behavior is retained; only shared management pagination is reused.

### Completed

- About identity header and role-gated management destinations organized into Event planning / Membership & people groups; labels and URLs retained.
- Opt-in compact style layer: 24px page/18px section headings, 14px body/12px metadata, 34px desktop controls and 44px mobile controls/checkbox labels; focused search fields, neutral borders, consistent responsive widths and visible focus. No global override of administration, Marketplace or Activity.
- Member role sections retain independent sorting/search/pagination and server flags. Compact name/role/join-date rows, accessible removal icon, compact refresh, unchanged removal/lift confirmations and permission rechecks.
- Accepted officers use a reusable three-dot menu with focused permission editor; pending appointments retain explicit Cancel Appointment in the menu. Dismissal/cancellation keep confirmation and ordinary memberships intact. Manage Members checkbox continues to include Manage Invitations. Outdated Posts future-release text corrected.
- Officer/member pagination adapts existing lookahead counts to shared CompactPages; no server pagination/filter changes.
- Membership settings and invitation forms remain focused on their dedicated routes; duration, fee, external arrangements, cancellation reasons, eligibility and all mutation logic preserved.
- Student applications have compact submission/history panels, native inline required-field errors and unchanged 3–120 / 10–3000 character checks. Existing statuses, decisions, reasons, withdrawal/dismissal and history retained.

### Files changed

- src/clubs/ClubManagementControls.tsx (new menu and pagination adapters)
- src/clubs/club-management.css (new opt-in stylesheet)
- src/clubs/Clubs.tsx (stylesheet import only)
- src/clubs/ClubStudentPages.tsx (About/application presentation and inline validation)
- src/clubs/ClubMembership.tsx (group existing management links only)
- src/clubs/ClubManagementPages.tsx (scoped root class)
- src/clubs/ClubInvitations.tsx (pending-management scoped root class only)
- src/clubs/ClubMembers.tsx (compact actions/pagination/scoped root)
- src/clubs/ClubOfficers.tsx (menus/pagination/refresh/copy/scoped root)
- tests/club-management-ui.test.mjs (new mounted mocked regression suite)
- package.json (include new test; dependencies unchanged)
- docs/ui-redesign-progress.md, docs/ui-redesign-design-system.md, docs/ui-redesign-audit.md

### Validation / remaining limitations

- Focused management suite PASS: menu Escape/outside dismissal/focus, permission-editor Save/Cancel, Manage Members inclusion, appointments/cancellation, ordinary/basic Officer denial, member readonly/manager controls, name search/sort, restrictions, join/leave, role navigation, settings save, application validation/history and inactive denial. Mocked APIs; not hosted verification.
- Final npm run build PASS; npm run lint PASS without warnings; npm run test:frontend PASS, 35 tests / 28 configured files, 0 failed/cancelled/skipped. Focused management suite PASS. Local mocked/source tests only.
- The directory RPC returns join dates and role/action flags, not per-member expiration. Own membership/history expiry displays remain unchanged. No invented expiry or broadened profile read.
- Visual 1440/1024/390 acceptance remains PENDING / NOT VERIFIED; no restricted browser/session inspection or workaround attempted. DOM assertions do not prove rendered responsiveness.
- Existing leadership nomination and university approval/payment boundaries unchanged. No SQL/API/migration/RLS/auth/backend changes or new dependencies; no hosted calls, deploy or commits.
- Exact next action: wait for Batch 4 review. Temporary logs removed after recording results. No automatic next batch.

## Batch 4.1 — complete student Clubs & Societies refinement

### Completed pages and structure

- Student Clubs navigation: compact single-row internally scrollable links, preserved seven destinations/active state, active-link scroll-into-view on direct navigation. Home/About navigation retained; redundant current-club breadcrumb removed from About.
- Explore Clubs: expandable shared search with existing server substring query/debounce, 120-character cap and stale request protection, compact consistent grid/description previews. No fake join state, policy or filter invented from missing directory fields. Titles open existing Club Home. My Clubs keeps Leader/current/history sections, authorized role/status/dates and direct links.
- About & Management: compact identity/description, current role from existing membership/permission reads, six maximum role-filtered icon tiles brought forward. Full description/creation/leadership metadata in Club Details; secondary policy disclosure; inactive/restriction/vacancy warnings stay visible. No permission condition broadened.
- Club Events listing uses existing compact controls with student-shell-only card styling; no changes to shared global Campus Activity or discovery RPCs. My Events/invitation lists use shared compact pagination and refresh; empty first-page controls hidden, later empty-page Previous retained.
- Event Updates: concise notice cards with event/club/status, actual notice and effective timestamp; delivery clarification is optional help. No invented email/push/unread behavior.
- My Invitations: existing three categories, status/expiry/accept/decline/history/account isolation retained with scoped compact presentation; reduced nested-card surfaces.
- My Applications: concise submission/history panels, existing inline validation and actual status/reasons/date fields retained; added local draft Cancel/reset confirmation. No university approval changes.
- Member/restriction/officer management retains existing server action flags, search/sort/group pagination and effective permissions. No fabricated member expiry.

### Confirmation safeguards and action audit

- Reusable native modal dialog + controller: action-specific title/target/consequences, safe Cancel focus, focus containment/Tab wrap, Escape/outside cancellation, return focus to the initiating control or containing section after row removal, busy lock and explicit final confirmation. No mutation on initial click, Cancel, Escape or outside dismissal.
- Remove Member: named student, explains loss of membership and rejoining restriction; final Confirm Remove Member delegates to existing permission recheck/remove RPC.
- Remove Officer: named officer/title, explains officer appointment ends while ordinary membership continues; final Confirm Remove Officer delegates to existing Leader recheck/dismiss RPC. Pending appointment cancellation uses same safeguard with distinct wording.
- Lift Restriction: names student and imposing actor where available; explains eligible rejoining becomes possible but no membership is automatically restored. Only Confirm Lift Restriction executes existing permission recheck/lift RPC.
- Officer permission changes and consequential membership-setting changes also require confirmation before existing writes. Existing typed invitation revocation reason forms/native confirmations, named club-leave confirmations and application withdrawal confirmations were already present and retained; no duplicate dialogs. Explicit invitation issuance/acceptance rules unchanged. Administrator leadership nominations remain outside this student-only batch.

### Files changed in this batch

- src/ui/ConfirmationDialog.tsx; src/ui/useConfirmation.tsx; src/ui/confirmation.css (new shared confirmation pattern)
- src/clubs/Clubs.tsx; src/clubs/ClubActivityNavigation.tsx
- src/clubs/ClubStudentPages.tsx; src/clubs/ClubMembership.tsx
- src/clubs/ClubMembers.tsx; src/clubs/ClubOfficers.tsx; src/clubs/ClubManagementPages.tsx
- src/clubs/ClubInvitations.tsx (student inbox presentation class)
- src/clubs/club-management.css
- src/clubs/events/StudentEventLists.tsx (personal lists only, no Event planning/lifecycle API changes)
- tests/club-management-ui.test.mjs; tests/club-activity-navigation.test.mjs; tests/event-dashboard.test.mjs
- These three redesign documents. No package/dependency or database changes.

### Verification and limitations

- Final focused checks PASS: 5/5 files (club management, student Events, Club navigation, invitation tabs, Leader dashboard). Full npm run test:frontend PASS: 35 tests / 28 configured files, 0 failed/cancelled/skipped. Final npm run build PASS; npm run lint PASS without warnings.
- One old dashboard source assertion required My Club Events text immediately after the Link opening tag; updated it to retain the Leader-only route assertion plus the new label span. Mounted role/navigation assertions remain. No authorization assertion dropped.
- Focused coverage includes named target identity, each final confirm action, cancel/no mutation, Escape/backdrop/no mutation, safe focus/Tab containment/return, duplicate confirmation while processing, denied permission after opening, expiry-free directory rows, pagination/search/sort, applications/settings and existing roles. All mocked/local.
- Rendered 1440/1024/390 checks: PENDING / NOT VERIFIED. No restricted browser inventory/session/retry/workaround; passing DOM/CSS tests is not visual acceptance.
- Directory lacks per-student expiry/policy/Officer-role metadata for every discovery/list card; do not infer it. Existing own history/expiry and authorized About roles remain. No new payment-proof or join-request workflow exists.
- Existing draft Back/Forward protection limitation remains; not part of this batch. Browser-native modal focus/backdrop rendering still requires the authorized visual gate.
- No hosted SQL, data mutation, schema/RLS/RPC/auth changes, deployment or commits.

### Exact next checkpoint

Wait for Batch 4.1 user review. Temporary logs removed after recording results. **Do not begin Batch 5.** The next proposed batch is: **Complete Event Planning and Event Management UI/UX redesign, including Event Plans, Proposals, university review states, revisions, published Event management, and Event details.** This is recorded, not approved/started.

## Batch 5.1 active checkpoint

Read/audited actual initial Leader plans, arrangements, proposals, photos and validators. Retain existing three steps, photo mounting, version checks, fresh authorization, immutable approval/publication and safe uncertain-write recovery. Implement only student planning presentation/draft guards. Do not change API signatures, SQL or administrative/published lifecycle screens. Exact current action: implement opt-in planning shell, grouped/inline validation, concise review summary and dirty guards; then add focused regressions and run all checks.

## Batch 5.1 — Event Planning and Creation implementation

### Actual pages / structure

- Leader New Event Plan: focused concept form, concise origin guidance and existing confirmed create path. Dirty concept stays mounted across safe background access revalidation; uncertain creation retains disabled input instead of silently losing it, while retry remains blocked. Confirmed read/authorization failure still removes private input.
- Initial Event Arrangements, including accepted Officer plans: preserved three steps and private photo child. Event information, date/location, admission, attendance/capacity and fee are logically grouped. Date/location share an opt-in group; published revision form order remains unchanged. Field labels/requirements, Malaysia conversion and existing timestamp precision helpers untouched.
- Review & Submit: definition-list summary of schedule/location/audience/registration/attendance/capacity/fee, authoritative draft/pending status, section-linked missing-field list. Complete Event Details reveals inline errors and focuses the first invalid field. Save, reopen, submit and publish remain separate existing operations with confirmations.
- Officer proposal list/create/detail/edit: compact opt-in planning styling and icon refresh, controlled concept input retained over background reads. Manual refresh/cancel warns before discard; failed writes retain a private read-only local copy while existing retry/version/authorization recovery remains authoritative.
- Existing Leader Approval History remains available with compact pagination; administrator reviews and published lifecycle/revision screens are not redesigned.

### Draft safety and compatibility

- New usePlanningDraftGuard handles browser reload/close and ordinary navigation links; processing prevents link navigation. Cancel/discard and explicit use-refreshed-state paths warn if dirty. Save-success redirects are allowed and never treated as unsaved links. No browser storage of private drafts.
- No history monkey-patching or unsupported useBlocker integration: SPA Back/Forward remains unguarded by this BrowserRouter and is an explicit limitation. Native unload prompts depend on browser rules.
- Photo dirty callbacks are optional and used only by the initial planner; selection, cover/order, file validation, private uploads, preparation ref and revision snapshots retain their existing behavior. Child stays mounted between steps/focus refreshes.
- Draft saving still requires the existing complete/valid arrangement fields. No partial-draft backend capability, equipment/category fields, availability result, payment verification or new Event transitions were invented. Enabled venue records/capacity do not imply external availability; existing university verification/approval warnings remain.
- Shared ArrangementForm changes are opt-in for grouping/density and add accessible inline location/native-validation feedback; its published form ordering and all validation/input construction stay intact. ProposalForm input/guard props are additive. No Supabase wrapper or validator/time-helper changes.

### Files changed

- src/clubs/events/EventArrangements.tsx
- src/clubs/events/ArrangementForm.tsx
- src/clubs/events/ProposalForm.tsx
- src/clubs/events/EventProposals.tsx
- src/clubs/events/EventPhotos.tsx (optional local dirty callback only)
- src/clubs/events/event-planning.css (new scoped presentation)
- src/clubs/events/usePlanningDraftGuard.ts (new local warning hook)
- tests/event-arrangements.test.mjs
- tests/event-proposals.test.mjs
- docs/ui-redesign-progress.md, docs/ui-redesign-design-system.md, docs/ui-redesign-audit.md

### Validation / checkpoint

- Final focused Event arrangements/proposals/Club Home suites PASS: 3/3 files. Final npm run test:frontend PASS: 35 tests / 28 configured files, 0 failed/cancelled/skipped. Final npm run build PASS; npm run lint PASS without warnings. These are local mocked/source-contract results, not hosted integration or rendered verification.
- Added regressions: concept DOM/state persistence on focus; local reload/link/cancel guards with no writes; arrangement discard refusal/confirmation; section validation navigation/focus; blocked uncertain creation retains disabled input and cannot issue another create; controlled proposal retention and discard-refresh refusal. Existing early/late flows, roles, stale versions, immutable submissions, venue requests, photos, external approval and publication tests remain.
- The former uncertain-create test expected the form to disappear. Updated to assert retained disabled draft and unchanged create count; the blocked/inspect-before-retry assertions remain. No business/security assertions removed.
- Rendered 1440/1024/390 checks: PENDING / NOT VERIFIED. No restricted browser session accessed/retried; local DOM tests are not visual acceptance or hosted Supabase validation.
- No SQL, migrations, RLS, RPC definitions, auth, availability algorithm, admin review, Marketplace or unrelated Clubs changes. No deployment/commit/dependencies/schedulers.
- Exact next action: wait for Batch 5.1 review. Temporary logs removed after recording results. Do not start 5.2/5.3 automatically.

### Deferred — not started

**Batch 5.2: University Event Reviews and Revision Interfaces.**

**Batch 5.3: Published Event Management, Details, Freeze/Resume, Cancellation Requests and History.**

Neither batch is authorized by this implementation checkpoint.

## Batch 5.2 — Event Reviews and Revisions (2026-12-02)

Implementation complete; local validation recorded below. Stop for review before Batch 5.3.

### Pages and safeguards

- Official administrator Pending Approvals / Review History: compact server-side title search, icon refresh, compact pagination and expandable historical comparisons. Existing category filtering and official-submission authorization remain authoritative.
- Initial review and published-revision review: scoped neutral, compact responsive layout; original/effective and proposed arrangements remain separate. All decisions use the shared cancellable confirmation showing Event title, version and entered feedback. Cancel, Escape and backdrop never submit; processing prevents duplicate confirmation.
- Existing validation, mandatory reason, genuine external availability reference and explicit verification, venue/buffer checks, frozen rescheduling requirements, fresh-record/version checks and administrator revalidation remain intact. No RPC mutation parameters or booking rules changed.
- Leader Approval History uses the shared compact feedback/timeline presentation. Existing original/suggested schedules, disabled historical venue names, exact reasons and reviewer attribution are preserved. Officer concepts and Leader decisions retain their distinct existing permissions; no membership-management permission is repurposed.
- Search is supported only by the existing official queue RPC; no client-side pagination/search simulation added to legacy queues. No new notification delivery or private-read capabilities introduced.

### Role-by-page verification matrix

Full status labels below distinguish automated checks from visual acceptance. Role fixtures are isolated; Administrator means platform-only authority, without assumed club membership/Officer/Leader rights. Dual-role users require each independent authorization.

| Page / interface | Normal Student | Club Member | Club Officer | Club Leader | University Administrator |
| --- | --- | --- | --- | --- | --- |
| Private proposal list, details and history | Not applicable | Not applicable | Implemented but visually unverified — own proposals | Implemented but visually unverified — own club | Not applicable |
| Proposal acceptance/rejection | Not applicable | Not applicable | Not applicable | Implemented but visually unverified | Not applicable |
| Leader arrangements, university feedback and Approval History | Not applicable | Not applicable | Not applicable | Implemented but visually unverified — own active club | Not applicable |
| Official review queues, title search and history | Not applicable | Not applicable | Not applicable | Not applicable | Implemented but visually unverified |
| Initial submission decision and registered alternatives | Not applicable | Not applicable | Not applicable | Not applicable | Implemented but visually unverified |
| Published revision review, effective/proposed comparison | Not applicable | Not applicable | Not applicable | Not applicable | Implemented but visually unverified |
| Rejection of unauthorized private review access | Implemented and tested | Implemented and tested | Implemented and tested | Implemented and tested — unrelated club/admin pages | Implemented and tested — private unsubmitted club planning |
| Administrator revocation/account-switch clearing during review | Not applicable | Not applicable | Not applicable | Not applicable | Implemented and tested |

Authorized rows have local DOM/API regression coverage but rendered layout remains unverified. Not applicable means the role must not receive the interface, not that authorization is skipped. Tests verify hidden forms/private content and no protected read dispatch for denied administrator roles; proposal/arrangement fixtures cover ordinary students, members, Officers, platform-only administrators and unrelated Leaders. Existing Officer vacancy editing and Leader-only decisions remain. Existing recipient-only Event Updates remains unchanged and does not grant private review access.

### Files changed in this batch

- src/clubs/events/AdminEventReviewForm.tsx
- src/clubs/events/AdminEventReviews.tsx
- src/clubs/events/OfficialAdminQueues.tsx
- src/clubs/events/officialAdminApi.ts
- src/clubs/events/event-reviews.css (new scoped stylesheet)
- src/clubs/events/eventReviewDisplay.tsx
- src/clubs/events/EventArrangements.tsx (history class only)
- tests/admin-events.test.mjs
- tests/event-proposals.test.mjs
- tests/event-arrangements.test.mjs
- docs/ui-redesign-progress.md
- docs/ui-redesign-audit.md
- docs/ui-redesign-design-system.md

### Validation and remaining limitations

- Focused administrator suite passes: approval/reject/change confirmations, dismissal, keyboard focus, duplicate prevention, required validation, exact versions, revoked privileges, official search and account isolation. Proposal/arrangement tests include role denial, unrelated Leader denial and review confirmation cancellation.
- Final build/lint/full-suite outcome appended after completion. All tests use local mocks/source contracts, not hosted Supabase.
- Rendered 1440px desktop, 1024px tablet and 390px mobile: unverified. Restricted browser interaction was not retried. DOM tests do not establish visual polish or real Storage/approval integration.
- No SQL/migrations/RLS/authentication rules, production records, dependencies, schedulers, deployment or commits changed.
- Exact next action: review Batch 5.2 and perform authorized responsive visual checks. Do not begin the next batch without approval.
- Next batch: **Batch 5.3 — Published Event Management, Event Details, Freeze/Resume, Cancellation Requests and Event History.** Carry this five-role matrix and isolated permission/visibility tests into that batch.


Final Batch 5.2 results: npm run build PASS; npm run lint PASS; npm run test:frontend PASS — 35 tests across 28 configured files, 0 failures/cancellations/skips. Focused administrator suite PASS after adding final confirmation and role fixtures. Temporary logs removed. Local automated validation complete; waiting for user review and authorized visual checks. Earlier Batch 5.1 deferred notes are historical and superseded by this checkpoint.

## Batch 5.3 — Comprehensive Event refinement (2026-12-03)

### Stage 1 — nine-problem route/source audit

1. Draft editor: `/clubs/:clubId/event-plans/:planId/arrangements`, optional `/history`; existing three-step component and photo child must remain mounted. Redundant draft save gating identified (see below). Venue lookup was separate from requested-venue input.
2. My Club Events: `/clubs/:clubId/my-events?tab=...`; five categories already server-filtered. Permanent search, large refresh/pagination, repeated missing fields and duplicate timing labels were presentation gaps.
3. Proposals: `/clubs/:clubId/event-proposals`, `/new`, `/:planId`; authorized Officer concepts and Leader decisions remain separate from arrangements. Leader-created plans have origin=leader and arrangements status; the shared Accepted listing is not a required route.
4. Draft-to-review: dashboard already links directly to arrangements. A clean reopened editor still required another save to expose submission. Corrected locally without bypassing any acceptance, validation, optimistic version or university review requirement.
5. Student details: `/clubs/:clubId/events/:eventId`; authorized details/capabilities are authoritative. Essential-only/historical projection must never show private descriptions/photos. Cancelled Event and confirmed registration are different facts.
6. Organizer management: `/clubs/:clubId/events/:eventId/manage`; invitations/participants and composer were always open. Record-level can_cancel/can_remove must remain distinct from organizer capability flags. No reliable total count exists in these list contracts.
7. Lifecycle/revisions: `/clubs/:clubId/events/:eventId/lifecycle`, administrator `/clubs/admin/events/:eventId/lifecycle?plan=...`; revision editor already opens on demand. Long rules, always-open histories, bulky reload/pagination and repeated retry instructions needed refinement.
8. Updates: `/clubs/event-updates`; traced lifecycle writes → immutable history/outbox → recipient read → validators/UI. All requested notice types are supported locally. Live cause remains unconfirmed; exact findings and prerequisites are in docs/event-updates-investigation.md.
9. Roles: reviewed independent student/member/Officer/Leader/admin capabilities. Platform administration does not grant club organizer/planning privileges. Existing server RPC authorization remains the security boundary.

### Stages 2–4 — implementation

- Added scoped event-management-workspace styling using existing tokens: compact controls, neutral cards, focused registration/management groups, responsive facts, horizontal category tabs and readable disclosures. No global EventPages replacement or unrelated layout reset.
- Dashboard now uses expandable search with retained query, icon refresh and compact lookahead pagination, preserving server search/category/offset. Incomplete drafts show one concise indicator. Effective published and pending revision details remain separate; action/cancellation notice permissions unchanged.
- Draft editor retains its three steps, mounted private photo state, exact timestamp handling and dirty guard. A saved unchanged draft can submit/publish directly from Review & Submit; changed details/photos require saving first. Registered venues can be selected alongside typed requests; the two inputs clear each other rather than implying a typed name is assigned. External availability and university authorization remain separate.
- Photo cover/reorder/removal uses accessible icons; unused-upload cleanup is secondary. Moving a photo later now also signals dirty state, preventing an order change from being treated as an unchanged saved draft. Existing upload limits, authenticated reads, snapshots and cleanup APIs remain intact.
- Proposal list uses the compact surface and My Club Events link for Leaders. Existing Officer creation/own edit/cancel, Leader accept/reject and vacancy rules unchanged; no membership-management permission substituted.
- Details separate Event facts from My Registration and authorized Event Management. Payment/refund limitations remain in contextual help. Explicit cancelled status does not imply historical confirmed registrations are active participation. Essential-only/private-media rules remain.
- Invitations and participants are independent native disclosures, both closed initially. Composer starts closed. Headers report returned page counts explicitly, never Event totals. Removal uses compact overflow action and the shared accessible confirmation; required reason, fresh capability/per-record checks, account binding, expiry and no-retry barriers remain.
- Confirmation Cancel/Escape/backdrop do not mutate. Added an additive dismiss method to the shared confirmation hook so confirmed organizer access loss removes a pending private dialog; ordinary callers remain compatible. Account change still remounts protected components.
- Lifecycle uses compact reload/pagination, collapsed Revision History/Lifecycle History, one effective title and contextual revision rules. Freeze deadline and effective cancellation stay prominent. Published revision dirty input/photo changes get existing supported link/unload safeguards; explicit discard is confirmed. Native consequential freeze/resume/cancel/revision confirmations remain; no second confirmation added. Retry guidance is shown once, with blocked uncertain writes unchanged.

### Draft safety limitation

Current BrowserRouter does not expose a supported navigation blocker. Existing ordinary-link/unload safeguards remain; no history monkey-patching or fragile popstate reversal added. SPA Back/Forward remains unguarded, and browser-native unload prompts depend on browser rules. No private drafts are persisted to localStorage. Frozen deadlines, terminal state, active booking/effective revision references and university approval rules are unchanged.

### Role-by-page matrix — Batch 5.3

Authorized UI rows below are **Implemented but visually unverified**: local automated fixtures pass, but actual desktop/tablet/mobile rendering is not verified. **Not applicable** means the interface is not authorized, not that denial is skipped. Platform-only administrator fixtures have no implicit club role; dual-role accounts retain independent permissions.

| Interface | Normal Student | Club Member | Officer | Club Leader | University Administrator |
| --- | --- | --- | --- | --- | --- |
| Audience-authorized Event Details / own registration | Implemented but visually unverified | Implemented but visually unverified | Implemented but visually unverified | Implemented but visually unverified | Implemented but visually unverified — ordinary student view rules |
| Officer concepts / own proposal controls | Not applicable | Not applicable | Implemented but visually unverified | Implemented but visually unverified — review own club | Not applicable |
| Draft dashboard / initial arrangements / Review & Submit | Not applicable | Not applicable | Not applicable | Implemented but visually unverified | Not applicable |
| Invitations / participant disclosures and permitted mutations | Not applicable | Not applicable | Implemented but visually unverified | Implemented but visually unverified | Not applicable |
| Published revision / Leader cancellation | Not applicable | Not applicable | Not applicable | Implemented but visually unverified | Not applicable |
| Administrator freeze/resume / separate lifecycle inspection | Not applicable | Not applicable | Not applicable | Not applicable | Implemented but visually unverified |
| Personal Event Updates | Implemented but visually unverified — recipient only | Implemented but visually unverified — recipient only | Implemented but visually unverified — recipient only | Implemented but visually unverified — recipient only | Implemented but visually unverified — recipient only |
| Private management denial / capability-controlled action visibility | Implemented and tested | Implemented and tested | Implemented and tested — Leader-only denial | Implemented and tested — admin-only denial | Implemented and tested — club authority not implied |

Tests use isolated role/account/capability fixtures, not real accounts or production roles. Shared personal Updates has no club-role branch: its recipient/session isolation and each notice type are tested; no five independent live-account delivery claim is made. Existing admin review/private planning guards remain covered by the full suite.

### Files changed

- src/clubs/events/LeaderEventDashboard.tsx
- src/clubs/events/EventArrangements.tsx
- src/clubs/events/ArrangementForm.tsx
- src/clubs/events/EventProposals.tsx
- src/clubs/events/EventPhotos.tsx
- src/clubs/events/EventDetailsPage.tsx
- src/clubs/events/EventManagementPage.tsx
- src/clubs/events/EventLifecyclePage.tsx
- src/clubs/events/StudentEventLists.tsx
- src/clubs/events/event-management.css (new)
- src/ui/useConfirmation.tsx (compatible dismiss helper)
- tests/event-dashboard.test.mjs
- tests/event-arrangements.test.mjs
- tests/student-events.test.mjs
- tests/event-management.test.mjs
- tests/event-lifecycle.test.mjs
- tests/club-home-interactions.test.mjs
- tests/sql-contract-source.test.mjs
- docs/event-updates-investigation.md (new)
- docs/ui-redesign-progress.md
- docs/ui-redesign-audit.md
- docs/ui-redesign-design-system.md

### Validation / unresolved work

Focused local suites passed for direct saved-draft submission without redundant save, unchanged/photo dirty state, role visibility, collapsed management, reason/permission checks, safe dismissal, access-loss dialog clearing, history defaults, exact versions, lifecycle no-retry handling and all supported Update types. Icon/search selectors were updated to accessible names; existing authorization/expiry/capacity/booking assertions retained. SQL source assertions prove local definitions, not live database execution.

Final command results are recorded below when complete. No SQL was executed and no migration, backend RPC, RLS, authentication rule, scheduler, delivery service or production record changed. No dependency, deployment or commit.

Rendered 1440/1024/390 checks remain **unverified**. Restricted browser control was not retried. Hosted upload/download, recipient outbox and real multi-role workflows require approved disposable-account testing. See Event Updates investigation for exact evidence still needed; no live notification fix is claimed.

**Exact next action:** review Batch 5.3, perform authorized responsive checks and controlled recipient/outbox verification. Do not start another batch, create a backend correction, or broaden notifications without review. Earlier Batch 5.2 checkpoint/deferred notes are historical.


### Final Batch 5.3 validation — 2026-12-03

- npm run build: PASS (TypeScript and Vite).
- npm run lint: PASS.
- npm run test:frontend: PASS — 36 tests across 28 configured test files, 0 failed/cancelled/skipped. Includes focused arrangements, dashboard, student, participant-management, lifecycle, proposal, private-photo, role/account and SQL-source contract coverage.
- Participant dialog isolation: explicit Cancel/Escape/backdrop preserve mutation counts; confirmed access loss clears the dialog/private participant name. Shared dismiss helper remains additive and other callers pass the full suite.
- Added required-detail links in Review & Submit which return to and focus the corresponding inline validation error. Existing validation criteria are unchanged.
- No hosted requests or database regression execution; SQL checks in this batch inspect local source contracts only. No live notification correction is claimed.
- Temporary edit scripts/test logs removed. Preserve all pre-existing unrelated working-tree changes. Stop for user review.

## Critical follow-up — published photos and unresolved Event Updates (2026-12-03)

### Confirmed PHOTO_REVALIDATING cause and fix

- `EventPhotos.tsx` generates PHOTO_REVALIDATING in frontend preparation when parent read revalidation is pending; it is not a Supabase error. Native `window.confirm` can emit focus, which invalidates the protected lifecycle read. The photo child deliberately remains mounted, but its imperative handle changes to a closure with `revalidating=true`. The submission previously fetched that new handle only after awaiting fresh Event checks, producing a pre-RPC failure even for time-only changes with valid unchanged photos.
- Regression reproduced before the fix: focus-on-confirm plus asynchronous reads resulted in zero revision RPC calls where one was expected. It passes after the fix.
- The lifecycle handler now captures the authorized photo-preparation context before native confirmation. It still rechecks the exact Event version and Leader authority before preparation, checks cancellation afterward and invokes the mutation once. No read-retention privacy relaxation or silent retry was introduced. Changed image references remain subject to server validation/Storage authorization.
- An unchanged published photo set returns no replacement IDs or uploads. Existing `snapshot_club_event_photos()` inherits the exact immutable base revision photos in the ordinary revision RPC. Changed ordering, cover, additions or removals still prepare/validate explicit IDs and use the existing media RPC. Current revalidation guards remain effective for genuinely unavailable/unauthorized preparation.
- PHOTO_REVALIDATING occurs before photo uploads and before revise RPC invocation in this path. It cannot itself mean that this particular revision mutation succeeded. Network/metadata/save errors remain potentially uncertain and block retries until explicit authoritative reload. An earlier separate attempt may still require checking current history.
- Added a compact single visible error panel, safe technical code disclosure, Reload Event State action and scoped lifecycle spacing. Hidden blocked photo input retains local state until reload; private child error text does not compete with the main visible error. Mandatory versions, venue validation, frozen deadlines, approval and uncertain-write barriers are unchanged.

### Event Updates investigation

- Added real local SQL integration coverage to the existing lifecycle suite: generation, recipient selection and safe reads for freeze, resume, cancellation, effective time change and administrator-approved venue change. Pending changes create no effective notice. Five notices reach confirmed participant and pending invitee; unrelated student, nonparticipating Leader/admin receive none. Ordering, offset/empty pages, duplicate prevention and denied direct-table access are checked.
- Full local media suites cover immutable base-photo inheritance, photo-only/reordered/new/removed images, validation, rollback and queued cleanup; focused frontend tests cover confirmation-focus reproduction, unchanged photos/no uploads, retained guard, failed preparation/no revision RPC, versions, uncertain responses/reload and no duplicate revision requests.
- Personal Updates fixtures now cover all supported notice types, ordering/pagination/empty feeds and account-specific mock responses. These complement SQL tests; neither is hosted evidence.
- Live generation, recipient association and retrieval remain UNKNOWN until the read-only diagnostic and the actual recipient's Network response are reviewed. No frontend filter or confirmed backend defect was found to justify changing the notification policy. Do not claim Updates is fixed.
- Proposed manual diagnostics: supabase/diagnostics/club_event_updates_readonly.sql (not executed). Exact step-by-step evidence requirements and per-change local/live matrix: docs/event-updates-investigation.md. No migration created; no hosted requests or production mutations.

### Changed files for this follow-up

- src/clubs/events/EventLifecyclePage.tsx
- src/clubs/events/EventPhotos.tsx
- src/clubs/events/event-management.css
- tests/event-lifecycle.test.mjs
- tests/club-home-interactions.test.mjs
- tests/student-events.test.mjs
- supabase/tests/club_event_lifecycle.sql (tests only)
- supabase/diagnostics/club_event_updates_readonly.sql (new SELECT-only manual diagnostic)
- docs/event-updates-investigation.md
- docs/ui-redesign-progress.md

### Validation and checkpoint

- Focused lifecycle/photo/student suites: PASS after fixing test fixture restoration following the new empty-feed assertion. Existing link assertions were preserved.
- Local SQL: Event Phase 1–6/Stage 0 suites PASS with btree_gist default extensions schema and preinstalled public schema. Club Home + targeted Event photo suites PASS in both configurations. These run disposable PGlite with mocked auth/Storage metadata, not hosted Supabase or native multi-session races.
- Final build/lint/full frontend results appended below. No installed migration, RLS, backend function, production record, dependency or scheduler changed. No deployment or commit.
- Rendered browser checks remain unverified. Restricted browser interaction was not retried.
- Exact next action: review the local photo fix, then obtain the narrow read-only hosted evidence for a controlled Event/recipient. Do not broaden recipients, fabricate notices or install a migration without confirming the failed boundary and reviewing the correction.


Final targeted follow-up validation: npm run build PASS; npm run lint PASS; npm run test:frontend PASS — 36 tests, 0 failed/cancelled/skipped. Focused tests PASS. Real local SQL lifecycle and Event-photo suites PASS in both btree_gist configurations. No hosted SQL/requests or production mutations. Removed temporary scripts/logs; stop for review. No Event Updates live fix claimed.

## Event Management consolidation and Updates refinement — 2026-12-03

### Current hosted evidence (supersedes earlier “all live notices unknown” notes)

The project owner confirmed active/frozen history and two distinct recipient outbox records for a freeze at 2026-12-02 16:03:43 UTC (2026-12-03 00:03:43 Malaysia). Frozen, Resumed and Cancelled notices were subsequently visible in the hosted Updates page. These have meaningful positive evidence; NULL delivered_at does not prevent the in-app RPC read. Hosted effective time/venue changes remain unverified. Updated docs/event-updates-investigation.md separates these facts from local tests and historical investigation entries.

### Event Updates implementation / backend boundary

- New EventUpdateCard presents a compact typed historical notice, one Event title/link, verbatim server text, Malaysia-local effective timestamp and a separately labeled Current Event status. Frozen history alongside a current Cancelled Event is explicit, not contradictory. Existing server ordering, pagination and recipient-only reads unchanged. No unread/email/push/delivery claim.
- Local SQL coverage now includes time-only direct activation, approved venue-only activation, approved combined time/venue change, rejection and resubmission. Pending/rejected changes retain existing notices/effective arrangements. Six effective changes (freeze/resume/time/venue/combined/cancel) generate six rows for each affected recipient, not organizers/viewers by default.
- The current personal RPC lacks a reliable exact old/new revision pair. No timestamp inference, JSON audit scraping, client-side fabricated values or recipient expansion added. Exact previous/updated time/venue display is BLOCKED on reviewed backend support.
- docs/event-update-change-payload-proposal.md proposes an additive private immutable notice-to-revision association, a compatible private insertion helper, exact activation bindings and a nullable allowlisted recipient read projection. No migration created or executed; old generic notices remain valid. Review security/essential-only rules before implementation.

### Unified administrator workspace

- Canonical `/clubs/admin/events/plans/:planId` and legacy `/clubs/admin/events/:eventId/lifecycle` now share one Event Management renderer. Legacy `?plan=...` remains supported and checked against the Event; plan-less URLs resolve through the existing admin-authorized lifecycle read. Existing hash anchors and URL paths remain. No redirect loop or duplicate cancellation submission form.
- EventLifecycleWorkspace extracts the existing operational code from EventLifecyclePage. Leader routes keep the same revision/photo/cancel flow. Admin rendering composes one effective overview, one Administrative Actions group containing the original freeze/unfreeze form and cancellation-request component, then expandable official revisions/photos/reviews/bookings, lifecycle history, cancellation cohorts and immutable audit.
- Removed competing Event Details / Request Cancellation navigation links and listing-level Freeze/Unfreeze links. The Event title opens management; the old routes remain usable. Existing university review queue remains contextual to official revisions.
- Existing exact fresh-version checks, role rechecks, native consequential confirmations, explicit reasons/student notice, frozen deadlines, terminal rules and no-retry barriers retained. Successful writes and explicit reload refresh the parent audit/inspection; failed or uncertain writes do not remount away their blocked controller. Success feedback is shown once.
- Same-account API **version metadata only** is retained through focus revalidation. This is not authorization. Private reads still clear during refresh, hidden operational controllers remain mounted, and confirmed access/session loss clears the full shared administrator surface through the existing revocation event. User/plan keys reset retained state. A native-confirmation focus regression verifies one real mocked freeze call, not a silent aborted operation.

### Inspection / University Venues

- Source finding: get_admin_published_club_events(category='all') excludes effectively cancelled Events but includes upcoming, ongoing, frozen and completed published records. This is not a confirmed missing-Event bug. Label now reads All non-cancelled Events; Completed remains an authoritative server category.
- Search expands from an icon; category/search/club/offset remain server-side. Compact refresh/pagination replaces bulky controls. Unneeded first-page Club-choice paging is hidden.
- Review & Cancellation History links to the existing server-paginated history queue. It is honestly a mixed reviewed/cancellation history, not a fabricated cancelled-only dataset. No client-side filtering of a page to simulate a new server category. Existing cancelled official details remain reachable.
- Venue calendar remains separate: day/week/month, history, preparation/cleanup, booking states and external-availability caveat unchanged. Refresh is compact. Booking details clearly label booking state and link to canonical Event Management. No Event status is inferred from active booking state; booking detail RPC does not return it.
- Effective university venue names in admin management use the existing authorized venue-detail read, including disabled/historical entries, instead of depending on the first enabled selector page. No private profile reads added.

### Role verification matrix

Implemented but visually unverified means local DOM/API tests pass but real rendered 1440/1024/390 acceptance remains pending. Administrator means platform-only authority, with no assumed club role.

| Surface | Normal Student | Club Member | Officer | Club Leader | University Administrator |
| --- | --- | --- | --- | --- | --- |
| Personal Event Updates / authorized Event link | Implemented but visually unverified — own recipient feed | Implemented but visually unverified — own recipient feed | Implemented but visually unverified — own recipient feed | Implemented but visually unverified — own recipient feed | Implemented but visually unverified — own recipient feed |
| Unified administrator overview/actions/revisions/audit | Not applicable | Not applicable | Not applicable | Not applicable | Implemented but visually unverified |
| Venue calendar / booking management link | Not applicable | Not applicable | Not applicable | Not applicable | Implemented but visually unverified |
| Existing Leader lifecycle/photo/revision/cancel controls | Not applicable | Not applicable | Not applicable | Implemented but visually unverified | Not applicable unless independently current Leader |
| Denied administrator routes and private-data/action hiding | Implemented and tested | Implemented and tested | Implemented and tested | Implemented and tested | Implemented and tested — account switch/revocation/mismatched Event-plan |

No production roles/data modified. Mocked role/account fixtures, actual local SQL recipient tests and owner-reported hosted evidence are distinct. User-observed lifecycle notices do not prove every role/account or arrangement-change delivery scenario live.

### Files changed

- src/clubs/events/EventUpdateCard.tsx (new)
- src/clubs/events/event-updates.css (new)
- src/clubs/events/StudentEventLists.tsx
- src/clubs/events/EventLifecyclePage.tsx
- src/clubs/events/EventLifecycleWorkspace.tsx (new, extracted shared operational implementation)
- src/clubs/events/AdminEventInspection.tsx
- src/clubs/events/EventCancellationRequests.tsx (additive status-controls slot; existing callers compatible)
- src/clubs/events/OfficialAdminQueues.tsx
- src/clubs/events/officialAdminApi.ts (same-account version metadata retention only)
- src/clubs/events/AdminInspectionComponents.tsx
- src/clubs/events/AdminEventVenues.tsx
- src/clubs/events/VenueCalendar.tsx
- src/clubs/events/eventRoutes.ts (titles only, URLs retained)
- src/clubs/events/event-management.css
- tests/event-lifecycle.test.mjs
- tests/admin-moderation.test.mjs
- tests/student-events.test.mjs
- tests/venue-calendar.test.mjs
- tests/helpers/frontendLoader.mjs
- supabase/tests/club_event_lifecycle.sql (isolated tests only)
- docs/event-updates-investigation.md
- docs/event-update-change-payload-proposal.md (new design proposal, no SQL installation)
- docs/ui-redesign-progress.md
- docs/ui-redesign-design-system.md
- docs/ui-redesign-audit.md

### Test infrastructure / validation limits

The expanded module graph exposed exponential nested data-URL growth in the existing test loader: one route run took about 376 seconds. The loader now compiles into isolated temporary .mjs modules with absolute file URLs and guarded cleanup of its own generated directories. Mock overrides and all assertions remain; no environment files/credentials/network involved. Focused route/lifecycle runs are again a few seconds. This is a test transport fix, not a claim about production rendering performance.

Focused tests cover canonical/legacy/plan-less URLs, action anchors, independent admin permissions/revocation, mismatched Event/plan rejection, no mutation on dismissal, focus confirmation, one historical type/current-state display, one Event link, filter RPC arguments, completed/cancelled scope, booking navigation and account isolation. Real SQL exercises effective versus pending/rejected changes, recipient visibility, ordering and uniqueness. Existing venue/admin SQL regressions verify completed and cancelled classification and booking safeguards.

Final build/lint/full-suite results appended below. No installed migration, RPC signature, RLS, recipient policy, booking rule, authentication rule, production data, scheduler, delivery service, dependency, deployment or commit changed.

Rendered browser checks remain UNVERIFIED; restricted browser interaction was not retried. Hosted effective time/venue notices and exact old/new payload support remain pending. Exact next action: review this refinement and the backend snapshot proposal, then perform authorized responsive and controlled hosted arrangement-change verification. Stop here; do not install SQL or start another redesign batch.


### Final refinement validation — 2026-12-03

- npm run build: PASS.
- npm run lint: PASS, no warnings.
- npm run test:frontend: PASS — 36 tests across 28 configured files; 0 failed/cancelled/skipped. Focused canonical/legacy route, role/access loss, confirmation-focus, notification, moderation and calendar suites also PASS.
- Disposable SQL Event Phase 1–6/Stage 0 suites PASS in both btree_gist configurations with the expanded six-notice/rejection/combined-change fixture. Official administration/venue calendar/booking/operating-hours compatibility suites PASS in both configurations.
- These are real local SQL/serialized-engine tests plus mocked frontend tests; no hosted, native multi-session, actual Storage backend or rendered visual verification was performed. User-reported hosted evidence remains separately attributed.
- No migrations created or altered, no hosted SQL, no deployment/commit. Temporary task edit/debug/log files removed; unrelated working-tree changes preserved. Stop for user review.

## Cancellation request after approved arrangements — safe investigation/fix (2026-12-03)

### Policy finding

Current rules implement persistent original notices, not automatic arrangement-based expiry. The unique immutable request captures its issue-time revision/version, but read status depends only on Event lifecycle. Later approval, freeze/resume or version increments do not withdraw it. Needs Attention correctly reflects the server result while the Event is published. The previous UI omitted the distinction between original request and subsequently approved arrangements; its unconditional Action Required label was misleading when cancellation was unavailable.

See docs/event-cancellation-request-investigation.md for exact source findings, Case A behavior, the unmodelled business-resolution policy and an administrator-only append-only resolution migration design for review. No migration created/installed; no statuses or rules changed.

### Frontend changes

- Added CancellationRequestTiming.tsx for concise verified chronology, original-pending context and current Event version/status/schedule.
- Added cancellationRequestContext.ts: existing authorized lifecycle read plus review-display lookup for the exact effective revision. Matching IDs/plan are validated. Missing context cannot resolve or silently hide an authorized request; authorization failures still clear private data.
- EventCancellationRequests.tsx uses that context on both administrator and Leader surfaces, preserving original reason/date, request history and duplicate prevention. No new response or mutation action.
- LeaderEventDashboard.tsx batches exact effective-revision approval context with existing review reads, keeps authoritative server categories and pagination, removes unconditional Action Required for cancellation rows, shows current frozen/ongoing status accurately, and keeps one cancellation link only when server capabilities permit it.
- No current-schedule inference from pending/rejected proposals, no parsing free-text reasons and no automatic cancellation/dismissal/deletion. A later timestamp establishes chronology only when bound to the exact effective approved revision; it never establishes resolution.

### Files changed

- src/clubs/events/CancellationRequestTiming.tsx (new)
- src/clubs/events/cancellationRequestContext.ts (new)
- src/clubs/events/EventCancellationRequests.tsx
- src/clubs/events/LeaderEventDashboard.tsx
- tests/event-cancellation-requests.test.mjs
- tests/event-dashboard.test.mjs
- supabase/tests/club_event_cancellation_requests.sql (isolated regression only)
- docs/event-cancellation-request-investigation.md (new)
- docs/ui-redesign-progress.md

### Verification scope

Local SQL now reproduces request → pending/rejected/corrected approved arrangements → freeze/resume → explicit cancellation. It asserts unchanged immutable request snapshots, changed effective revision/version, correct Needs Attention/pending status, duplicate rejection and booking history integrity. Existing role, succession, rollback and direct-write denials remain.

Mocked UI covers exact effective approval context, original reason/date, pending/rejected/unchanged contexts, frozen/resumed/cancelled states, no automatic mutation, no duplicate cancellation links/requests, no cancellation action when capabilities deny it, and account/privacy checks. Administrator and Leader permissions remain separate; no new Officer/member/student access.

Final validation results follow. Hosted Event records were not read or changed. Rendered desktop/mobile remains unverified; no restricted browser interaction attempted. No deployed migrations, RPCs, RLS, backend lifecycle/booking logic or dependencies changed. No deployment/commit.

Exact next action: review this context fix and decide whether an explicit administrator resolution/withdrawal policy is desired. Do not automatically resolve requests or implement the proposed backend workflow without approval.


### Final cancellation-context validation — 2026-12-03

- npm run build: PASS.
- npm run lint: PASS, no warnings.
- Focused cancellation/dashboard tests: PASS, including no cancel link or Action Required label when server permission is unavailable.
- npm run test:frontend: PASS — 36 tests across 28 configured files, 0 failed/cancelled/skipped.
- Real disposable SQL cancellation, dashboard, official administration and venue/calendar compatibility suites: PASS in both supported btree_gist configurations. Extended persistence-through-revision test passes with immutable row equality and preserved booking history.
- Tests are local mocked frontend plus actual serialized PostgreSQL/WASM. No hosted or native multi-session verification. Browser rendering remains unverified.
- No installed migrations/schema/RLS/RPC changes, no production records, deployment or commit. Temporary scripts/logs removed. Stop for review.

## My Club Events tab consistency — 2026-12-03

### Finding and safe scope

The existing RPC's final category equality makes tabs mutually exclusive before pagination. A cancellation request intentionally takes Needs Attention priority, so the published Event is omitted from Published. This cannot be corrected by merging frontend pages without breaking full-dataset pagination/sorting.

Prepared **unapplied** 20261203000100_club_leader_event_dashboard_published_view.sql: only the existing read function's final selection and returned view label change. Published includes active/started/frozen Events, including genuine attention cases; other tabs retain their existing category predicate. History, immutable records, cancellation policy, role checks, function signature/owner/ACL, JSON fields, search and ordering are unchanged. No table or permission changes. Existence precondition prevents accidental default-granted function creation. No SQL executed.

### UI / tests

Published uses a subtle Needs Attention link based on server flags. Actual current status/effective details remain; full cancellation details and later-approved-arrangement context stay in Needs Attention. No request dismissal, invented history, private table fetch or frontend page merging. The response validator still requires category to match the requested view.

Focused source/DOM checks cover a clean Published Event, overlapping pending cancellation, frozen Event, completed/cancelled History, denied Leader access, server search/offsets and badge/context preservation. A source equality test restores only the two edited clauses and confirms the remaining read function text is unchanged apart from line endings. No database integration tests run: user explicitly prohibited SQL execution.

### Files

- supabase/migrations/20261203000100_club_leader_event_dashboard_published_view.sql (new, proposed/unapplied read-only correction)
- src/clubs/events/LeaderEventDashboard.tsx
- src/clubs/events/event-management.css
- tests/event-dashboard.test.mjs
- tests/sql-contract-source.test.mjs
- docs/my-club-events-tab-consistency.md (new)
- docs/ui-redesign-progress.md

Final build/lint/frontend results appended below. Detailed mapping and manual installation prerequisites are in docs/my-club-events-tab-consistency.md. Full live fix is blocked on review/manual application of the read-function correction; current deployed RPC will continue omitting those rows until then. No migration was installed and no SQL/schema/permission/lifecycle data was changed. No deployment or commit. Rendered browser checks remain unverified.

Exact next action: review the unapplied read-function correction, then authorize/manual-install and verify full-dataset overlap/pagination in an approved environment. Stop here; no further SQL, deployment or redesign work without review.


### Final tab-consistency validation

- npm run build: PASS.
- npm run lint: PASS, no warnings.
- Focused dashboard/source-contract tests: PASS (8 Node test entries).
- npm run test:frontend: PASS — 38 tests, 0 failed/cancelled/skipped.
- No SQL executed, including local PostgreSQL tests. Database execution, migration installation and rendered browser behavior remain unverified. Tests are source checks and isolated frontend mocks.
- No deployed schema, permission, lifecycle or cancellation-rule changes. No deployment/commit. Temporary task scripts/logs removed. Stop for review.

## 2026-12-04 — cancellation-request lifecycle checkpoint

Completed: immutable outcome model; one-pending-per-Event protection and future reissue; atomic actual-schedule activation closure; conservative historical evidence backfill; issuer-only reasoned withdrawal; authoritative read flags/history; preserved Published overlap; compact confirmation/editor; private-state clearing; regression coverage. No backend approval/booking/freeze/notification rules were bypassed.

Files changed in this batch:
- `supabase/migrations/20261204000100_club_event_cancellation_request_lifecycle.sql` (new/unapplied)
- `supabase/tests/club_event_cancellation_lifecycle_backfill.sql`, `club_event_cancellation_lifecycle.sql`, `run_club_home.cjs`
- `src/clubs/events/eventCancellationRequestsApi.ts`, `EventCancellationRequests.tsx`, `cancellationRequestContext.ts`, `EventLifecycleWorkspace.tsx` (authorized effective-arrangement anchor only)
- `tests/event-cancellation-requests.test.mjs`, `tests/sql-contract-source.test.mjs`
- this progress file and `docs/event-cancellation-request-investigation.md`

Validation: `npm run build`, `npm run lint`, `npm run test:frontend` (38/38); configured local `run_club_home.cjs` with cancellation lifecycle, existing cancellation, dashboard, administration and venue-calendar flags in default extensions and public btree_gist configurations. SQL exercises real local functions; frontend uses isolated mocked RPCs. No native multisession or hosted/browser checks claimed.

Role verification for this focused batch:

| Page / content | Student | Member | Officer | Club Leader | University Administrator |
|---|---|---|---|---|---|
| Private cancellation notices | Not applicable | Not applicable | Not applicable | Implemented but visually unverified | Implemented but visually unverified |
| Withdrawal control | Not applicable | Not applicable | Not applicable | Not applicable | Implemented but visually unverified (issuer only; isolated automated tests passed) |
| Leader Published / Needs Attention | Not applicable | Not applicable | Not applicable | Implemented but visually unverified (local SQL passed) | Not applicable unless independently current Leader |

Remaining: manual migration/security review, controlled staging install, authenticated role tests and 1440/1024/390px browser/keyboard checks; real independent-session contention. Existing investigation includes exact rollout and reconciliation procedure. No further redesign batch started.

## 2026-12-04 — cancellation migration pre-deployment audit

- Completed lock, audit JSON, lifecycle/time-boundary, RPC ACL/ownership and dashboard compatibility review.
- Corrected ONLY the proposed migration: removed historical scan from broad-lock schema transaction; completion uses ends_at, not maintenance time; reconciliation time is captured after locks; effective deadline bounds historical proof; documented private index as unclosed work rather than authoritative pending business state. Existing applied migrations and frontend behavior are untouched.
- Added `supabase/diagnostics/preview_club_event_cancellation_request_lifecycle.sql` (pre-install READ ONLY), `supabase/diagnostics/verify_club_event_cancellation_request_lifecycle.sql` (post-install READ ONLY), and `supabase/maintenance/reconcile_club_event_cancellation_requests.sql` (separately reviewed owner-only 50-request transactional batches with explicit cursor).
- Tests changed: `supabase/tests/run_club_home.cjs`, historical fixture `club_event_cancellation_lifecycle_backfill.sql`, new `club_event_cancellation_lifecycle_boundaries.sql`. SQL covers actual direct/admin JSON evidence, preview agreement, schema/backfill transaction separation, idempotence, exact ownership/grant preservation, natural completion and freeze/inactivity deadlines. Both btree_gist configurations pass; build/lint/full 38 frontend tests pass. No UI changes needed.
- Exact deployment order and lock risks are recorded in `docs/event-cancellation-request-investigation.md`. Historical reschedule outcomes are conservative until separate backfill completes; do not release frontend before reconciliation/verification. Terminal timestamp-derived states are already authoritative before physical maintenance; no scheduler added.
- Remaining: independent review, manual staging preview/cutover/backfill/verification, authenticated browser and real independent-session contention. No hosted SQL, deployment, commit, production mutations or browser access performed. Stop here for review.

## Venue reclamation checkpoint

The new Event lifecycle actions, Leader attention and revision UI, discovery checks, Event Updates and local regression fixtures are recorded in [university-venue-reclamation.md](university-venue-reclamation.md). Hosted behavior, independent-session races and visual layout are pending staging verification.

## Venue reclamation final migration review

Reclamation attention now persists through replacement approval until authorized resumption or terminal status. Verified the original deadline through repeated approvals, replaced the inaccessible notification status with an explicit unavailable projection, and added a single read-only post-install verification script. See [the workflow and installation checks](university-venue-reclamation.md).

Final review checks passed in both btree_gist placements, with the deployed integrity-context prerequisite. Build, lint, and 38 of 38 frontend tests passed.


## Unified Club Leader Event Management

Before this batch, published Event cards linked separately to student details, lifecycle controls and participation. Cancel and reschedule led to the same lifecycle screen. Now Published, Needs Attention and History use one Manage Event action. Previously published terminal Events enter read-only History. Proposal, draft and initial approval routes retain their existing entry points.

- Overview shows the current schedule, location, description, photos, admission and capacity information within existing read permissions. Leaders see pending cancellation requests and reclamation details. Cancel opens the existing confirmation flow.
- Arrangements reuses the published revision editor and separates effective arrangements from proposed revisions and review decisions.
- Participation reuses the invitation and participant actions, confirmation, pagination and server checks. Counts on a page are labelled as such. Frozen Events explain why invitation issuance is paused.
- History retains revisions, status notices, cancellation requests and cancellation snapshots. The existing Lifecycle response supplies the latest detailed reclamation record. Older reclamations can appear as notices in lifecycle history. No new private history endpoint was added.

The canonical route is `/clubs/:clubId/events/:eventId/manage`. The `tab` query parameter preserves selection on reload. The `from` parameter returns dashboard users to the originating category. Legacy Leader `/lifecycle` bookmarks render the same workspace with Arrangements selected initially. Student Event Details keeps personal participation and links authorized organizers to management.

The workspace gates Leader lifecycle reads on server capabilities and retains the RPC checks for every privileged operation. Eligible Officers keep participation management without Leader-only tabs or reads. Account changes and failed authorization clear displayed data. The limited inactive-club fallback uses the existing Leader-only Lifecycle authorization and shows status without private arrangements. Administrator routes continue to render the existing administrator workspace.

Changed frontend files: `EventManagementPage.tsx`, `EventLifecycleWorkspace.tsx`, `EventLifecyclePage.tsx`, `EventCancellationRequests.tsx`, `EventDetailsPage.tsx`, `LeaderEventDashboard.tsx`, and `event-management.css`. Updated dashboard, lifecycle, participation, route, student Events and cancellation notice regression tests.

The local SQL integration replay passed with installed-workflow prerequisites, including venue reclamation, cancellation requests, deadline transitions and dashboard overlap. Frontend tests use mocked RPCs. Real desktop/mobile layout and hosted role flows remain unverified. No migration or RPC changes.

Validation passed for build, lint and all 38 frontend tests. Mounted regressions cover one dashboard action, the legacy route, selected-tab deep links, terminal history, officer access without lifecycle reads, existing cancellation confirmation and authorized participation.

## Event execution and attendance

Local implementation adds Leader commencement and completion, live registration, optional attendance, Officer permissions and walk-in workflows inside the unified Event workspace. See [event execution and attendance](event-execution-and-attendance.md) for the migration order, policy decisions, test scope and staging checks.

## Event execution predeployment review

Paid open walk-ins, separate Officer execution access, historical attendance totals and elapsed buffer cleanup have been reviewed locally. Operational freeze and reclamation policy changes await approval. See [the execution review](event-execution-and-attendance.md).

## Operational freeze and interactive preview

Finalized the scheduled-end cutoff for commenced Events, retained the pre-commencement freeze and reclamation rules, and added a standalone local sandbox with an isolated clock and role switching. Launch with `npm run dev:event-sandbox`. See [execution and sandbox instructions](event-execution-and-attendance.md).

Validation passed: production build, lint, 38 frontend tests, four sandbox tests (including mounted controls and bundle isolation), and local SQL suites in both btree_gist configurations. The localhost route and module requests passed. Manual browser and native multi-session verification remain pending.

## Event business-rule finalization

The unapplied Event Execution migration now implements the finalized participation cutoffs, paid open registration, selectable invitation expiry, six granular Officer grants, personal attendance, exact commencement supersession, authorized receipt history and service-role-only maintenance. Issued invitation history stays immutable. A replacement can shorten its effective expiry, and a subsequent change cannot extend it. Existing eligible accepted Officers retain the four legacy responsibilities; new appointments have all six flags off.

The production Leader workspace keeps its four tabs. Participation adds permission-scoped roster search and contextual execution sections. Event Details and My Events show only personal attendance. An inactive-club Leader can reach the existing read-only execution history. Admin lifecycle shows operational start and booking status. Sandbox fixtures now simulate the adjusted expiry, commencement pause, paid admission, permissions and recipient snapshots independently of Supabase.

Changed production files under `src/clubs/events`: `EventDetailsPage.tsx`, `EventDiscoveryPage.tsx`, `EventExecution.tsx`, `EventInviteSearch.tsx`, `EventLifecycleWorkspace.tsx`, `EventManagementPage.tsx`, `EventOfficerPermissions.tsx`, `StudentEventComponents.tsx`, `StudentEventLists.tsx`, `event-management.css`, `eventExecutionApi.ts`, `eventParticipationApi.ts`, `eventTypes.ts` and `studentEventPresentation.ts`. Sandbox changes are in `Sandbox.jsx` and `model.mjs`. SQL fixture/runner, mounted invitation/student tests, SQL contract checks and sandbox tests cover the changes.

The [final rules and rollout reference](event-business-rules.md) is the current policy reference. The historical audit and original execution notes cross-link to it. Use the [single read-only verification script](../supabase/diagnostics/verify_club_event_execution.sql) following authorized staging installation.

Checkpoint: migration review and staging verification. No hosted migration or scheduler was run. Browser rendering could not be verified because the local browser tool reported access denied. Native independent-session PostgreSQL races and hosted jobs remain unverified.


Final local validation: production build and lint passed, all 38 frontend tests passed, all five sandbox tests passed including production bundle isolation, and the Club Home/Event SQL replay passed in both supported btree_gist placements with the authenticated deferred-integrity prerequisite. The SQL fixture includes legacy permission audit, separate authorization, paid admission, early/frozen withdrawal, shortened offer expiry, personal correction, actual receipt retrieval, commencement supersession and maintenance idempotency. PGlite is serialized. The full named source and migration inventory is above.

## Global redesign Phase 1 — Midnight Blue and application shell

Implemented the theme layer, compact desktop rail, single responsive student/admin navigation, and account appearance controls in the actual application. Existing routes and access checks are reused. The user-confirmed installed Event Execution migration and hosted maintenance are outside this frontend batch.

Changed entry/shell files: index.html, src/main.tsx, src/App.tsx, src/App.css, src/index.css, src/workspaces/WorkspaceLayout.tsx, workspaceNavigation.ts, workspace.css, AccountMenu.tsx and appearance.ts. src/ui/tokens.css and foundations.css define the shared styles. Existing confirmation, authentication, Marketplace, Club and Event styles now use the palette tokens. Authentication UI, administrator overview copy and workspace regressions were updated.

See [the CampusLink design system](campuslink-design-system.md) for tokens, responsive dimensions and interaction conventions. Review the actual application in both themes at 1440, 1280, 768, 390 and 360px before starting Phase 2. Feature-level density, page-specific layouts and feedback placement remain for their dedicated design passes.


Validation passed: production build, lint, all 38 frontend tests, and all five sandbox tests including production bundle isolation. The mounted shell tests also verify appearance startup and persistence, system changes, keyboard dismissal, sign-out feedback, workspace boundaries and the single navigation tree. Source checks did not find decorative pink, rose or magenta palette values. Both isolated localhost browser entry points timed out, so real visual checks at the five requested widths are pending. Phase 1 stops at this visual review checkpoint.

## Phase 1 navigation refinement

Academic Forums replaces Profile in the shared desktop and mobile student navigation. The mobile labels are Home, Marketplace, Clubs, Activity and Forums. Home content and administrator destinations retain their existing structure.

The header avatar uses the verified student's own saved name and initials. The existing profile model has no image field. A neutral user icon covers an unset or unavailable name. My Profile, appearance, authorized workspace switching and sign-out share one account disclosure. The existing Messages destination stays in the student account menu. The profile name read is account-scoped, and saving the Profile refreshes it.

Changed files: App.tsx, profile/ProfilePage.tsx, profile/studentProfile.ts, workspaces/AccountMenu.tsx, workspaces/WorkspaceLayout.tsx, workspaces/workspaceNavigation.ts, workspaces/workspace.css and tests/workspace.test.mjs. The design-system guide reflects the new navigation and menu.

Validation passed: production build, lint and all 38 frontend tests. Coverage includes the destination order and mobile labels, sidebar collapse, authorization and account changes, Profile and Messages links, appearance persistence, Escape and outside dismissal. Actual browser rendering remains for visual review before Phase 2.


## Global redesign Phase 2 — Shared components and interactions

Implemented the shared contextual menu, responsive confirmation with optional reason, action button, route navigation and local segmented choice, result and status presentation, and dismissible feedback. Existing compact search and pagination remain reusable. Marketplace and Event invitation autocomplete now share keyboard option traversal with their existing request and access rules. Marketplace seller actions, club member management and Event participant removal use the shared menu. Event Management and administrator Review Queues use shared navigation styles. Event discovery uses shared result and status components. Confirmed Event participation actions and sign-out use the shared toast. Removed duplicate menu implementations and simplified search and loading copy while retaining critical workflow explanations.

Changed shared files: src/ui/ContextMenu.tsx, InteractionControls.tsx, interactions.css, ConfirmationDialog.tsx, confirmation.css, Toast.tsx, toast.css and optionNavigation.ts. Feature integrations: src/App.tsx, src/workspaces/workspace.css, src/marketplace/ListingMenu.tsx, Marketplace.tsx, MarketplaceSearch.tsx and marketplace.css, src/clubs/ClubManagementControls.tsx, ClubsAdmin.tsx and club-management.css, src/clubs/events/EventManagementPage.tsx, event-management.css, OfficialAdminQueues.tsx, EventInviteSearch.tsx, EventDiscoveryPage.tsx and StudentEventComponents.tsx. Preview and validation: dev/component-preview/index.html, dev/component-preview/main.tsx, vite.component-preview.config.ts, package.json, tests/shared-interactions.test.mjs and tests/workspace.test.mjs.

Validation passed: production build, lint, 41 frontend tests (including three focused shared interaction tests) and five Event sandbox tests. Production bundle checks found neither development preview. Local HTTP smoke checks returned 200 for the preview page and its entry module. The browser connection to the local preview timed out. Visual verification of Light and Dark at 1440, 1280, 768, 390 and 360px remains pending, including sheet placement with the mobile keyboard open.

Checkpoint: Phase 2 implementation is ready for visual review. Resume by inspecting the preview and representative authorized application views at the five requested widths. Continue with the next page redesign only after review.

## Global redesign Phase 3 — Home, Profile and Marketplace

Resumed the interrupted implementation and retained the existing navigation, authentication and Marketplace contracts. Home uses the saved profile-name read, personal Event registrations, Event invitations, Club invitations, Event notifications, current Club memberships and the authorized announcement feeds. The dashboard performs bounded reads and prioritizes announcements from up to two active joined Clubs. The previews reflect the first page of each source. Profile uses the existing personal profile read and save, with a separate draft, cancellation, and read-only university identity. Marketplace has a compact Sell action, responsive grid, clear filters, photo navigation, grouped listing forms and seller actions in the shared menu. The published listing editor displays existing images. Image removal and cover selection apply to pending uploads on creation because the existing edit contract accepts listing fields only.

Changed files include src/App.tsx, src/profile/StudentHome.tsx, src/profile/ProfilePage.tsx, src/profile/student.css, src/marketplace/ListingDetails.tsx, ListingForm.tsx, ListingMenu.tsx, ListingsPage.tsx and marketplace.css. Updated package.json and the student-experience, marketplace-ui, workspace and event-routes frontend tests. Workspace and route tests stub the Home feature at the same integration boundary as other destinations. The mounted student experience suite tests Home independently.

The browser connection to the local app timed out. Light and Dark browser checks at 1440, 1280, 768, 390 and 360px remain pending. Checkpoint is Phase 3 review.

Final automated validation passed. Production build and lint completed successfully. All 43 frontend checks and five Event sandbox tests passed, including production bundle isolation for both local previews. The frontend run used local fixtures and mocked API responses.

## Design System 2.0 — Stage 1 Student Home pilot

Implemented on the separate `design/editorial-bento` branch for visual review. The shared editorial grid, header, card, avatar and decorative media are scoped to the opted-in components. Student Home now gives actionable invitations priority, groups upcoming Events and campus updates, and offers existing discovery links when activity is sparse. Home retains its existing bounded account-scoped reads and visibility filtering. The welcome media uses an original Midnight Blue SVG until approved campus photography is available.

Files changed are `src/ui/tokens.css`, `src/ui/EditorialLayout.tsx`, `src/ui/VisualMedia.tsx`, `src/ui/editorial.css`, `src/ui/InteractionControls.tsx`, `src/profile/StudentHome.tsx`, `src/profile/StudentHomeView.tsx`, `src/profile/student-home.css`, `dev/component-preview/main.tsx`, `dev/component-preview/home-preview.css`, `tests/student-experience.test.mjs`, `tests/shared-interactions.test.mjs`, and these two design documents.

Local validation covered build, lint, 43 frontend checks and five Event sandbox checks. The focused Home tests exercise populated, empty, loading, error/retry and account switching against fixtures. The reserved media area and decorative SVG are also covered. Local HTTP smoke checks returned 200 for the preview and its modules. The browser connection to localhost timed out before rendering. Screenshots and the requested visual matrix at 1440, 1280, 768, 390 and 360px in Light and Dark remain pending, including expanded and collapsed rail layouts. Live Supabase behavior was outside this presentation pilot.

Checkpoint is owner visual review of the Student Home pilot on the design branch.

### Stage 1 visual refinement

Refined the welcome banner, first-name greeting, illustrated discovery grid and Campus updates hierarchy on `design/editorial-bento`. Updated `src/profile/StudentHome.tsx`, `src/profile/StudentHomeView.tsx`, `src/profile/student-home.css`, `src/ui/tokens.css`, the isolated component preview, the Student Home regression test and both design documents.

Build, lint, 43 frontend checks, five sandbox checks and the tile token contrast checks passed. Contrast checks covered main text, secondary text and icon accents against each of the three solid tile surfaces in both themes. Home regressions cover invitation priority, discovery destinations, first-name greeting, account isolation, notice labels and expansion. Browser review was attempted again. The local preview connection timed out before rendering, so viewport screenshots and rendered Light/Dark checks remain pending. Approved campus photography remains pending. Pause at the Student Home review checkpoint.

## Design System 2.0 — Stage 2B photo foundations

Prepared private identity photo metadata, closed-by-default upload RPCs, bucket-scoped policies, role checks, and durable cleanup contracts on the editorial branch. See the [Stage 2B implementation and deployment review](identity-photo-stage-2b.md).

### Stage 2B hosted profile and cleanup follow-up

The owner supplied the hosted profile policy predicates, direct API-role grants and Marketplace seller compatibility findings. Profile hardening now precedes the photo foundation and Storage migrations. The local seller fixture verifies listing-backed reads, current verified Auth eligibility and the existing three-field projection. The hosted RPC itself is preserved.

Across-slot reservation abuse is bounded by an actor lock and rolling quotas. Completed cleanup paths have a bounded reconciliation sweep for late arrivals. The private rollout flag remains disabled and cross-student avatar reads remain closed. Dedicated SQL checks, both Club Home replay configurations, build, lint and all 43 frontend checks passed locally. The [Stage 2B review guide](identity-photo-stage-2b.md) includes the read-only preflight and post-installation checks and the manual SQL Editor sequence. Hosted execution, native concurrent sessions and real Storage requests remain pending.

## Design System 2.0 — Student Profile and Account Menu

The Student Profile now uses the editorial portrait masthead and adaptive Bento cards. The two editable profile fields retain their existing save contract. The verified university identity and personal activity destinations remain accessible in the redesigned layout. The account disclosure adds a verified identity block and shares the Profile initials fallback. Appearance persistence, authorized workspace switching, routes and sign-out continue through the existing shell.

The local Profile preview includes a fictional portrait and loading and error fixtures. Production profile and account avatars use initials or the neutral icon. The project owner deferred backup and hosted photo deployment work. This stage is limited to the Profile and Account Menu UI.

Production build, lint and all 43 frontend tests passed. Headless Edge rendered the isolated preview at 1440, 1280, 768, 390 and 360px in Light and Dark. Checks covered horizontal overflow, dropdown placement and Escape focus return, plus the illustrated portrait, edit focus, and narrow form controls. Screenshots use fictional data. Hosted sign-in, saves and photo behavior were outside the preview run.

## Design System 2.0 — Login and registration

The authentication routes now use an editorial split layout with original local campus art, focused student email and password forms, and a stacked layout at tablet and phone widths. The application header retains the account and appearance controls. The workspace destination rail is hidden on the two authentication routes.

In-place password visibility, field-level validation focus, pending submission, expired-link recovery and the check-inbox confirmation use the existing Supabase password and email confirmation contracts. The student-domain rule, `/login` confirmation redirect, session listener, and verified-student route guards are preserved. No backend deployment or photo work was part of this stage.

Production build, lint and all 44 frontend tests passed. Headless Edge checked both forms at 1440, 1280, 768, 390 and 360px in Light and Dark, including fit and layout transitions. It also exercised Tab and Space password controls, error and confirmation focus, return to login, and expired, unconfirmed and pending states. These checks used isolated fixtures. Hosted sign-in and email delivery were outside this validation.

## Design System 2.0 — Marketplace

Marketplace browsing now uses the Midnight Blue welcome banner, a compact filter bar, and a photo-first grid. Detail pages place the full-image gallery alongside price, availability, product details and seller identity. The editor groups photos, product information and pricing, and reports completion of each photo upload. My Listings shares the redesigned cards and retains its authorized edit, status and confirmed deletion actions.

Marketplace continues to use the existing listing and Storage requests, image restrictions, ownership checks and search URL contract. The preview adapter is loaded only by the local component preview and uses fictional listings with original product illustrations. No backend, authentication, migration or photo deployment work was included.

Production build, lint and all 44 frontend tests passed. Headless Edge verified browsing, details, create, edit and My Listings at 1440, 1280, 768, 390 and 360px in Light and Dark. The screenshot set also covers autocomplete, the seller menu and loading, empty and error states. Local frontend regressions exercise search and filter behavior, the gallery, seller actions, upload previews and pending progress. Hosted listing writes and authenticated Storage traffic were outside this validation.

The Create Listing picker now appends unique files across selections. An over-limit batch leaves the current selection intact, and removing the cover promotes the first remaining photo. The chooser requested multiple selection in Edge at desktop and touch-emulated phone widths. Build, lint and all 44 frontend tests passed, including selection order in the upload payload.

The Marketplace filter toolbar now uses an icon-only collapsed search, compact native filters and an accessible reset icon. Build, lint and the Marketplace regression suite passed. Local Edge verified the layout and search interactions at 1440, 1280, 768, 390 and 360px in Light and Dark, including reduced motion.

A follow-up replaced the outlined toolbar controls with 29px neutral surfaces and reduced the gaps above and below the row from 16px to 8px. Edge confirmed 13px labels and 44px mobile targets in both themes. The measurements and screenshots use isolated Marketplace fixtures.

Expanded search now replaces the compact row on mobile and sits beside the filters on desktop. Edge verified the 38px field, 1px focus outline, 14px mobile and 16px desktop grid clearance, autocomplete layering, reduced motion, and filter restoration at 360, 390 and 1440px in both themes. Production build, lint and all 44 frontend tests passed.

## Design System 2.0 — Stage 6 Clubs & Societies

The student directory now uses an editorial banner, illustrated cover cards and an icon-only collapsed search. Club Home and About share a cover and club identity, with leadership, membership, Events and posts arranged in responsive cards. My Clubs, membership invitations and renewals, and club creation applications use clearer state and history presentation. Club post cards pair author identity and timestamps with audience labels and the existing image lightbox.

The current implementation exposes Open and Restricted membership. Restricted membership and renewals use invitations, with payment arrangements handled externally. The repository has no student join-request or membership payment-proof submission screen to restyle. The redesign preserves existing membership and authorization contracts and the management routes. Club photo uploads remain deferred.

Production build, lint and all 44 frontend tests passed. Headless Edge captured nine club views at 1440, 1280, 768, 390 and 360px in Light and Dark. It checked document overflow and the directory's 30px desktop search control, 44px tablet and phone target, and 16px icon. The preview uses isolated fixtures, and production bundle inspection confirmed they are excluded. Hosted Supabase writes and authenticated Storage requests were outside this validation.

Fixture interaction checks passed for name search and Escape focus recovery, Club Home and About navigation, free joining, restricted payment disclosure, renewal confirmation, application submission and decisions, the image lightbox, post reactions, and the visibility of student-only actions.

### Stage 6 refinement

Club Home now focuses on the current club. Invitation management uses two compact navigation options and a fee summary. The member directory keeps date and permission information on its club-scoped details page. My Events removes the help disclosure below Refresh and keeps separate Event and registration statuses. My Invitations now has a dedicated Leadership category alongside Club, Event and Officer invitations. A keyboard-accessible drawer contains the seven global Clubs destinations and leaves individual club navigation in place.

Event Updates uses the existing recipient-only RPC. The RPC orders deliveries and paginates raw notices, so the client checks page boundaries and reads through the recipient’s history before grouping by Event ID, ranking by effective timestamp and notification ID, and paginating the resulting cards. Older notices remain in the database. The contract has no read-tracking field. Long histories cost additional requests and a history that exceeds the RPC’s offset range or repeatedly changes during the scan produces a retry state. A future server-side latest-per-Event read could make grouping and pagination atomic if that becomes necessary.

Production build, lint and all 44 frontend tests passed. Headless Edge captured 11 views at 1440, 1280, 768, 390 and 360px in Light and Dark. The layout checks found no document overflow. Desktop lookup and sort controls measured 33–34px and drawer links measured 36px. The corresponding tablet and mobile controls reached 44px. Frontend regressions covered member details and permission revocation, four isolated invitation categories, and latest Event updates spanning multiple server pages. Browser and automated checks used local fixtures.

## Design System 2.0 — Stage 7 Campus Activity & Events

Campus Activity now uses an editorial header, compact switches and a dedicated reading layout for announcements. Events in Campus Activity and individual clubs share the responsive media cards and server-filtered toolbar. Event Details presents the existing photos in a keyboard-operable gallery, with registration and secondary details in responsive panels. My Events uses the same cards and separately labeled registration status, retaining attendance and withdrawal. Updates have clearer notice types and still use the Stage 6 latest-per-Event feed. Event Invitation cards retain the four-category inbox and existing response workflow.

The redesign uses the existing active schedule, recipient-specific update history, Event photo downloads and participation checks. Schedule and venue changes remain documented in Event Updates. The Event detail contract returns the effective arrangements and lifecycle state, so it carries no separate rescheduled classification. Organizer and administrator workflows retain their existing presentations.

Production build, lint and all 44 frontend tests passed. The isolated Headless Edge preview captured eight views at 1440, 1280, 768, 390 and 360px in Light and Dark. Discovery uses 30px desktop controls, 44px tablet and phone controls, a 16px search glyph and 12px card gaps. The viewport checks found no horizontal overflow. Fixture tests exercised search, sorting, period filters, club scope, gallery selection, registration confirmation and cancellation, withdrawal, Event invitation acceptance, and latest-notice grouping. Hosted Supabase and Storage were outside this validation.

### Stage 7 independent visual review refinement

Student club pages use a compact context bar with the existing navigation. The Event title appeared about 267px from the top of the isolated 360px and 390px previews in both themes. The single registration panel precedes the gallery on mobile. The gallery uses previous and next arrows, position dots and full image containment. A frozen Event shows a prominent hold message. My Events aligns card facts across each row. Event invitation actions fit together on mobile, and Refresh sits alongside the existing invitation categories.

Headless Edge captured 14 interfaces at 1440, 1280, 768, 390 and 360px in Light and Dark. Three separate discovery result states were captured at 1440 and 390px in both themes. The matrix checked horizontal overflow, control sizing, and desktop card alignment. Production build, lint and all 44 frontend tests passed. Isolated Edge interactions passed for gallery arrows and keyboard navigation, registration and withdrawal, invitation acceptance and decline, invitation tabs, the Clubs drawer and the latest-per-Event update display. The preview used synthetic data and isolated adapters. Hosted Supabase participation and authenticated Storage were outside this validation.

## Design System 2.0 — Stage 8 Academic Forums

The production audit found a verified-student route, desktop and mobile navigation, and a Coming soon page. The repository has no Academic Forums data contract, discussion feed, category taxonomy, reply or publishing workflow, or personal academic activity. Stage 8 implements these designs within the existing localhost-only component preview. Production routes and guards retain their existing behavior.

The preview provides a compact category-led discussion feed, a reading view with answer and discussion replies, an accessible discussion editor, and separate personal discussions and replies. It supports local search, sorting, category filters, bookmarks and local in-memory submission. Synthetic scenarios cover empty, loading, error and failed submission with draft recovery.

Production build, lint and all 44 frontend tests passed, including a regression assertion that the production Forum route still renders its placeholder. A targeted TypeScript check passed for the forum preview. The production build excludes its code and fixture copy. Headless Edge checked all eight primary and result-state views at 1440, 1280, 768, 390 and 360px in Light and Dark, with no horizontal overflow. It also exercised mobile search and Escape focus return, category and sort changes, discussion and reply validation, draft recovery, bookmarking, retry and personal activity links. The browser preview made no outbound HTTP requests. The private review inventory records 90 synthetic captures. Hosted forum behavior is outside this UI preview.

### Stage 8 requirements revision

The isolated design now uses module-based academic questions, threaded replies and author-only editing. Students can enter new module details or use native suggestions, search questions by title, description, module code and course name, and filter active and archived questions. My Questions and My Replies link students to their contributions. An administrator preview can inspect threads and archive questions with a required reason. Archived threads remain discoverable and read-only, with restrictions enforced in the preview mutation logic. The [Academic Forums requirements](academic-forums-requirements.md) record the agreed student workflow, proposed archive behavior and future backend requirements.

Production build, lint, the targeted preview TypeScript check, all 44 frontend regressions and four forum model tests passed. The model tests exercised direct unauthorized and archived mutations, cross-question parent rejection and a 50-level reply chain. Headless Edge exercised module search and filters, creating and editing questions, direct and nested replies, draft recovery, personal links and the archive flow without outbound HTTP requests. It rendered 14 primary views at 1440, 1280, 768, 390 and 360px in Light and Dark, with no horizontal overflow. The screenshot set includes 154 files, and the initial 90 captures are historical. The production bundle excludes the preview.

### Stage 12 backlog

The project owner requested celebration animations and a reusable motion system for Stage 12. Define the interaction patterns and reduced-motion behavior during that stage.

## Design System 2.0 — Stage 9 Messaging

The production audit found a verified-student Messages placeholder reached through the account menu. The localhost preview adds a compact student inbox, official university conversations, club contacts and group threads, membership enquiries, and listing-bound Marketplace chats. Administrator screens cover student lookup, official messaging, purpose-limited group history and private message reports. Preview state logic enforces eligibility and redaction for direct or stale actions.

Messaging uses spacing and subtle surface differences in place of repetitive divider lines. The [requirements document](messaging-requirements.md) records the confirmed rules, unresolved Marketplace and group-history policies, and future backend checks. The celebration and reusable motion system remains scheduled for Stage 12.

Production build, lint, the preview TypeScript check, 44 frontend regressions, seven messaging model tests and four forum model regressions passed. Headless Edge verified 27 synthetic interfaces and states at 1440, 1280, 768, 390 and 360px in Light and Dark. It exercised club contact selection, Marketplace and official conversations, quote and image composition, send failure and retry, edit and deletion, reporting and audited group access. The preview made no outbound HTTP requests, and production bundle inspection found no messaging preview assets or fixture copy. The private review set contains 212 PNGs.

## Design System 2.0 — Stage 10 Club Management

Leader and Officer tools now share a club-scoped workspace with an authorized club selector, an adaptive navigation rail and a mobile drawer. Existing membership, invitation, officer, Event and publishing workflows retain their route-level and record-level checks. Integrated member and post routes keep their approved student-facing counterparts available. Scoped overview counts and attention links use existing reads.

The [workspace audit](club-management-workspace.md) records the existing capabilities and the gaps that require separate backend work. Messaging, club appearance, post approvals and Leader-initiated leadership transfer are demonstrated with synthetic preview data.

Production build, lint, application and preview TypeScript checks, 44 frontend regressions and 13 management, forum and messaging tests passed. Headless Edge verified 27 primary views and states at 1440, 1280, 768, 390 and 360px in Light and Dark with no document-level horizontal overflow. Synthetic interactions covered club switching, drawer dismissal and focus, member details, officer appointment, Event participation and attendance, post publishing and sample approval, the sample leadership confirmation, draft protection and administrator workspace switching. The preview made no outbound HTTP requests. The independent review set contains 200 PNGs, including seven interaction states in both themes. These checks used local fixtures, and live Supabase behavior remains unverified.

### Stage 10 role-based refinement

Officers can reach Club Event tools without proposal authority. Published records are filtered using the existing per-Event capability response, while each action retains its server-issued flag and lifecycle checks. The Club About page links officers to those tools. The workspace uses compact, grouped permission controls and places the attendance, walk-in and confirmed-roster searches next to their respective results.

The [permission inventory](club-management-permissions.md) records roles, dependencies, route scope and SQL authorization. Production build, lint, application and preview TypeScript checks, 44 frontend regressions and 15 management, forum and messaging tests passed. Headless Edge checked 23 synthetic perspectives at 1440, 1280, 768, 390 and 360px in Light and Dark. The [private review report](https://github.com/ShadmanMahmud/campuslink_ui_review/blob/main/stage-10-club-management/role-permission-review.md) records expected and observed navigation, action outcomes and individual PNGs, including the six Event flags and mixed-club authority. The original Stage 10 review set is retained under its source commit. Hosted eligibility, production state transitions and Events outside the discovery response remain outside the local verification.

### Stage 12 carry-forward

Keep the remaining student and group messaging banners, message action menu density, duplicate walk-in headings outside the refined workspace, full-width Event status strips on remaining surfaces, Event management spacing, ordinary-member About & Management terminology, excess divider lines, and inconsistent unavailable states on the final polish list. The reusable motion and celebration system remains deferred to Stage 12.

## Design System 2.0 — Stage 11 University Administration

The shared shell adds a verified administrator identity, collapsible sidebar, mobile navigation drawer, and compact overview. Existing Club, Event, venue and moderation routes remain available under their existing authorization. Club and pending application records have stable inspection links and search across the existing authorized reads.

Students, Marketplace administration, Academic Forums, official messaging, university announcements and consolidated audit records use isolated synthetic previews. The [administrator audit](administrator-workspace.md) lists each operational contract and future dependency. The [private review report](https://github.com/ShadmanMahmud/campuslink_ui_review/blob/main/stage-11-university-administration/administrative-review.md) records perspective coverage, response states and screenshot reproduction routes. Local fixtures and regression tests do not verify hosted Supabase authorization.

Production build, lint, application and preview TypeScript, and all 67 automated tests passed. Headless Edge verified 44 views and result states at 1440, 1280, 768, 390 and 360px in both themes. Interaction checks covered the collapsible rail, drawer focus and dismissal, student lookup, workspace switching and revocation, Club application rejection, Event rejection, lifecycle filters, venue search, reasoned Club post archive, group access logging and private report evidence. The local preview made no outbound requests. The review repository contains 217 individual synthetic PNGs.

## Stage 12A · CampusLink brand identity and logo

Three independently selectable CL candidates share the Midnight Blue palette. The localhost brand showcase compares small-size marks, workspace headers, static login and registration, favicons, app icons and launch screens. The existing production branding and the administrator shield remain in use. [Candidate specifications and preview](campuslink-branding.md)

Production build, lint, application and preview TypeScript, and all 67 automated tests passed. Headless Edge checked 36 combinations at 1440×1000 and 390×1200 in Light and Dark, with no page-level overflow or outbound requests from the preview. Keyboard candidate selection, appearance switching, favicon updates and the seven symbol sizes from 16 to 128px were verified. The independent review will determine the final mark. [Synthetic screenshot set](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/stage-12a-brand-identity/current)

The remaining UI stages are 12B Application-wide UI Refinement, 12C Motion and Launch Animation Showcase, 12D Animation Integration and 12E Final Comprehensive Quality Review. Stage 12B includes the isolated authentication and onboarding designs. Production changes to authentication, profile enforcement and related database rules are deferred to Stage 13. [Authentication and mandatory onboarding requirements](authentication-onboarding-requirements.md)

| Stage | Approved roadmap |
| --- | --- |
| 13 | Authentication and Mandatory Onboarding |
| 14 | Profile Photos and Club Branding |
| 15 | Academic Forums Backend |
| 16 | Messaging Backend |
| 17 | Outstanding Club and Administrator Features |
| 18 | Complete System and Security Testing |
| 19 | Production Deployment |

## Stage 12B · Application refinement and Open Curve integration

Candidate A is the production brand mark. The shared shell, authentication surfaces, favicon and application metadata use the approved assets. UI refinements preserve the established route, data and access boundaries. The interactive authentication proposal covers OTP verification, mandatory profile completion and password recovery with local state. [Refinement report](stage-12b-ui-refinement.md) · [Authentication requirements](authentication-onboarding-requirements.md)

Validation includes production build, lint, both TypeScript projects, 68 automated tests, and Edge coverage in Light and Dark at 1440, 1280, 768, 390 and 360px. The review inventory records 1440px and 390px synthetic captures, source commit, fixture and reproduction steps. Hosted Auth and permissions require separate verification. [Independent review evidence](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/stage-12b-ui-refinement)

### Production UI recovery

The operational Club directory, applications, Event queues, venues and moderation now use compact records and existing detail routes. The venue directory is the default venue surface. Student Club Home and Club Information show a compact leadership row and an authorized link to Club Management, where existing tools remain available. Application history uses the existing paginated read for detail records. Pending applications do not expose an applicant name through the existing read. [Recovery screenshots](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/production-ui-recovery/current)

The follow-up tightened Application History, Event Management, the Venue Directory and Calendar, Moderation, Member Management, and Attendance. Attendance search is directly visible for authorized users, and the partial-record warning remains beside the existing totals. [Seven representative screenshots](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/production-ui-recovery-follow-up/current)

### Event System UI recovery

Event proposal, plan and revision forms group concept, venue, schedule and admission fields. Student detail distinguishes upcoming, ongoing, frozen and cancelled Events. Cancelled Events offer a separate personal record or organizer cohort view according to existing access. Participant and invitation lists use compact records, and university review, venue alternatives, lifecycle and audit history retain their own controls and warnings.

Production build, lint, TypeScript and 44 automated tests passed. Headless Edge exercised 19 synthetic views at 1440px and 390px across Light and Dark, plus the normal unauthenticated Event review redirect at localhost:5173. Hosted Event actions, venue availability and Supabase permissions require separate verification. The existing participation contract provides no waitlist state. [Event screenshot inventory](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/event-system-ui-recovery/current)

### Consolidated production UI correction

- [x] Batch 1 — Global design corrections. Independently approved.
- [x] Batch 2 — Event proposal and creation. Ready for independent review.
- [ ] Batch 3 — University Event review.
- [ ] Batch 4 — Event management and lifecycle.
- [ ] Batch 5 — Participation, invitations and attendance.
- [ ] Batch 6 — Student Event experience.
- [ ] Batch 7 — University venue management.
- [ ] Batch 8 — Club and university administration.
- [ ] Batch 9 — Final production integration review.

The earlier Event System recovery is the baseline for Batches 2–6, including cancelled participation records and role-dependent operations. The master brief still governs the outstanding workflow changes. [Batch 1 review screenshots](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/consolidated-correction-batch-1/current)

Batch 1 validation covered build, lint, TypeScript and 44 frontend tests. Headless Edge inspected 15 synthetic production views at 1440px and 390px across Light and Dark, including computed palette values, tab borders, card hover and mobile search focus. Hosted sessions and Supabase reads were outside this verification.

### Priority Event operations

- [x] Correction 1 — Officer Event discovery. Independently approved.
- [x] Correction 2 — Individual Officer permission editor. Independently approved. Hosted verification remains outstanding.
- [x] Correction 3 — Dedicated Attendance destination, operational tools, and activity history. Independently reviewed.
- [x] Complete attendance roster and status filters. Migration prepared and tested locally. Hosted deployment requires separate approval.

The repository's `discover_club_events` started period returns both ongoing Events and elapsed scheduled starts awaiting actual commencement. The frontend now accepts both with distinct labels. Club Management checks per-Event capabilities across a bounded discovery window and keeps a continuation when more candidates remain. The Propose Events permission controls proposal actions only. The existing server checks continue to use accepted appointments, current membership, assigned permissions, Event audience and lifecycle. Build, lint, seven focused suites and synthetic Edge role checks passed. [Correction 1 screenshots](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/priority-event-correction-1/current)

The affected hosted appointment and deployed RPC definitions were outside this verification. If the hosted discovery call omits an otherwise eligible Event, compare its deployed definition and the appointment's assigned flags, membership term and Event audience before changing permissions. If server-side organizer pagination is needed, propose a dedicated club-scoped read that applies existing organizer capabilities before pagination and returns only Event summary fields. Keep the existing detail and write checks and obtain approval before deploying changes to that contract.

The Officers directory now opens one editor per accepted, eligible appointment. Club and Event changes use their existing separate writes, skip unchanged groups, and reread saved values after a failed or uncertain write. Event permissions remain assignable after acceptance because the appointment contract accepts only Club flags. Build, lint, focused regressions and synthetic Edge checks covered distinct Officer grants, revocation and partial failure. Hosted writes were outside this verification. [Correction 2 screenshots](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/priority-event-correction-2/current)

The mandatory [UI design contract](ui-design-contract.md) governs frontend verification. Correction 3 applies it to Attendance. Existing ordinary listing filters and page-specific layout corrections remain on the consolidated recovery checklist.

Attendance opens on the paginated roster with name or exact Student ID lookup, status filters, registration type and effective check-in times. Ongoing check-in and Leader correction still use existing writes. Frozen, completed and cancelled records remain inspectable within existing authorization. Confirmed counts include walk-ins and the partial-record warning remains visible. If the RPC is absent, the tab retains its authorized participant lookup and activity history. [Read contract and deployment steps](event-attendance-roster-proposal.md)

### Event proposal and creation

The Proposal Directory uses compact status filtering and title or submitter search within the authorized page. Detail records group proposal facts and show human-readable decisions and versions. Edit and Cancel sit in the proposal menu. Accept, Reject and Cancel use the shared confirmation sheet with the existing reason requirements.

My Club Events uses linked records across Drafts, Pending Approval, Published, Needs Attention and History. Cancelled rows open the historical view. Direct Leader plans and accepted Officer proposals use a three-step editor with compact fields, private photo controls and a saved-arrangements submission summary. An unsaved draft cannot be submitted. Suggested venue and time changes stay local until saved, and the pending review status follows successful resubmission.

Local SQL checks cover roster authorization, lifecycle, pagination, check-in corrections and visibility after revocation. Mocked frontend regressions cover the Officer and Leader proposal flows, photo save, university feedback and resubmission. The independent visual evidence uses synthetic data with production components. [Attendance and planning screenshots](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/event-attendance-and-planning/current)

### Prototype Completion Batch 1

Attendance and Event Proposal passed independent visual review. The Attendance migration has a read-only hosted preflight, installation verification and an explicit rollback. The preflight passes on the expected disposable schema before installation and detects installed objects afterward. [Attendance deployment](event-attendance-roster-proposal.md)

Student, Club Management and University Administration share the compact Messages and account controls. Messages opens the current workspace destination. The unread marker appears only when supplied with unread state, and the prototype has no Messaging backend.

Authentication uses the shared responsive sign-in and registration shell. Recovery supports the Supabase recovery event and an optional email OTP path. Required onboarding gates student app routes, and the new Forums backend checks verified identity and profile completion. Existing administrator permissions govern administrator routes. Confirm email and any OTP template and Auth hook changes need separate hosted approval. [Authentication deployment](authentication-onboarding-requirements.md)

Academic Forums now uses the production Student and Administrator routes with server-backed questions, nested replies, contribution tabs, search, and archive audit. Local SQL regressions cover author edits, cross-question parent denial, profile and role checks, and archive write protection. The authorized hosted migration and live verification remain pending. [Forums deployment](academic-forums-requirements.md) · [Synthetic screen review](https://github.com/ShadmanMahmud/campuslink_ui_review/tree/main/prototype-completion-batch-1/current)

## Prototype Completion Batch 2

Production routes now cover scoped text messaging, club group and contact entry points, university announcement publishing and the dynamic Student Home. The student and administrator identity surfaces still use initials where trusted photos are unavailable. Forum records retain module discovery and use fewer decorative controls. Existing Auth, Attendance and Event arrangements contracts remain in place.

The batch adds three reviewed migrations and metadata preflight/verification. Disposable SQL tests exercise listing scope, private read tracking, administrator ownership, club contact privacy, group revocation and redaction, and university announcement publication. Edge evidence uses synthetic accounts with production components. Hosted deployment, native concurrent-session verification, independent treatment of additional club joining policies and photo processing remain pending. See [Batch 2 deployment review](prototype-batch-2-deployment.md).

## Prototype Completion Batch 3

Corrected mobile Messaging, server-verified Club communication affordances, Club identity and member directory, and the layout and notice selection of dynamic Home. Added administrator Students and Marketplace inspection and a read-only audit directory with announcement-history access. The user-facing activity and audit surfaces preserve existing authorization and do not add moderation powers. Independent native PostgreSQL 17 sessions verified all nine priority race cases. Hosted installation and real-account verification remain pending. [Consolidated deployment checklist](prototype-deployment-checklist.md)

## Phase 4A security hardening

Prepared the reviewed Profile hardening and added Marketplace database and Storage restrictions. The frontend requests only the seller identities shown on the current listing page and preserves image bytes when deleting a listing or recovering a failed save. Native PostgreSQL verifies Profile creation and eligibility races and reruns the Messaging and Forum cases with the security migrations installed. Storage policy checks use simulated operations. A protected backup and restore drill, hosted compatibility checks and approval remain required. [Security and recovery](phase-4a-security-recovery.md)

## Final prototype preparation

Verified the linked Supabase read-only connection and prepared the exact migration manifest, pre-install Marketplace hold and Vercel SPA routing. Local verification covers the 14 reviewed migrations and the separately gated Profile and Club photo candidate. The photo check uses a real decoder with synthetic Supabase transport. Recovery, hosted installation, remaining membership approval and payment-proof workflows, and scoped peer photos remain pending. [Final prototype readiness](final-prototype-readiness.md)

### Optional prototype follow-up

Added Club joining policy selection, student membership requests and Leader decisions, and Officer invitation proposals in the existing membership and invitations screens. Paid invitations retain external verification. Added seller opt-in to the existing photo panel and conditional avatars to Marketplace listing details. The reviewed prototype batch and hosted settings remain untouched. Disposable SQL checks cover the authorization and lifecycle contracts. The two frontend features are disabled by default. [Follow-up and deployment boundaries](final-prototype-readiness.md#optional-club-membership-and-marketplace-avatar-follow-up)

## Identity photo editor

Added in-image camera buttons and one responsive crop dialog for personal avatars, Club logos and Club covers. The shared account menu updates the current student’s photo when a save or removal succeeds. Club focus refreshes keep the picker and editor mounted through a background read while retaining server checks on each write. The photo crop and upload contracts, hosted authorization, and peer-avatar hold remain in effect.

Browser tests against hosted Supabase used a temporary student and synthetic Club to verify uploads, replacement, removal, cancellation, and refresh. The named Club’s current Leader also passed hosted permission and reservation checks in a rollback transaction. [Photo implementation and rollout](identity-photo-stage-2b.md)

The Club directory and other existing Club branding surfaces now use the same authorized photo reader as Club Home. The workspace account button and menu use the signed-in student's own Profile photo slot. A read-only Edge session on localhost:5173 displayed the existing No fireworks club cover and logo in the directory, on Club Home and under My Clubs. The Club logo also appeared in Club Management, the administrator Club list and the official group inbox. The student's portrait appeared in the account button and menu after a reload. A synthetic regression covers photo replacement, removal, and account switching. [Photo rendering and access](identity-photo-stage-2b.md)

Added optional private payment proof for paid join and renewal invitations. The current Club Leader reviews receipts in Manage Invitations. Students upload in the existing invitation panel, and the server requires proof approval before acceptance for invitations in the configured rollout window. Added separate opt-in avatars in Club member directories, Club posts and nonofficial message history. Initials remain the default. Native PostgreSQL exercised the migration order and permission checks. Headless Edge rendered the receipt submission, review queue and consent controls in light and dark at 390px and 1440px with synthetic data. [Optional installation manifest](prototype-follow-up-installation-manifest.md)
