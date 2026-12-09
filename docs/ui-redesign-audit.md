# CampusLink UI redesign — initial audit

Audit date: **2026-12-02 (Asia/Kuala_Lumpur)**. Scope: local source, route/component/style/test inventory. **No application UI code or database files were changed by this audit.** Fresh whole-app visual testing is pending; source findings below are not represented as rendered-browser findings.

## Inventory and evidence

- **60 concrete route patterns**, including two Coming soon feature routes, excluding wildcard fallbacks. Full inventory and route-to-component mapping: `C:/CampusLink/docs/ui-redesign-progress.md`.
- **68 TSX modules**, not 68 independent pages; approximately **35 route-facing component names** with many tabs, role variants and states.
- **8 CSS files, approximately 1186 lines** at audit start, plus inline styles and component markup. No shared semantic token layer yet.
- **26 frontend test files** configured by npm; the fresh audit run passed all 33 reported tests. Build and lint also passed; details and verification limits are recorded in the progress file.
- Existing implementation/reporting is distributed across uncommitted tracked files and entire untracked source directories. Git diff alone cannot inventory all current work. Never reset or replace these directories on resume.

Sources inspected include `C:/CampusLink/src/App.tsx`, `C:/CampusLink/src/clubs/Clubs.tsx`, `C:/CampusLink/src/clubs/events/eventRoutes.ts`, `C:/CampusLink/src/marketplace/Marketplace.tsx`, workspace navigation/guards, all eight stylesheet files, route-facing feature families and their shared components. Security/business APIs remain references for preservation, not redesign targets.

## Major cross-application findings

| ID / priority | Finding and source evidence | Recommended presentation work | Regression boundary |
|---|---|---|---|
| F01 / P0 foundation | `C:/CampusLink/src/App.css`: global main padding grows to 4rem; welcome heading grows to 4rem; section cards use 1rem radii. These differ substantially from the newer compact post pages. | Semantic spacing/type/container tokens; opt-in PageHeader and reading/workflow widths. Refine the Home welcome rather than removing it. | Avoid blanket changes to every main/card in the first batch. |
| F02 / P0 foundation | `C:/CampusLink/src/auth/auth.css`, `C:/CampusLink/src/clubs/clubs.css`, `C:/CampusLink/src/marketplace/marketplace.css`, `C:/CampusLink/src/clubs/events/events.css` each define overlapping inputs, buttons, labels and gaps. `.event-student-page button` gives all Event buttons a 44px minimum even on desktop. | One control sizing/variant contract, then migrate call sites. | Preserve touch targets, disabled fields, validation and file inputs. |
| F03 / P0 foundation | Compact primitives exist under `C:/CampusLink/src/clubs/ActivityControls.tsx`, but most pages still use other pagination, refresh, filter and feedback patterns. | Generalize with compatible exports; reuse Lucide and existing controls. | No new control library/dependency or new backend calls. |
| F04 / P1 navigation | Workspace mode and primary navigations are already separated, but header wrapping, tabs and contextual links have different sizing/active styles. | Shared navigation rhythm, labeled essential destinations and compact workspace selector. | Preserve direct admin URLs, role revalidation, preference scoping and Back/Forward. |
| F05 / P1 hierarchy | Global Clubs heading plus local page titles, embedded club sections and technical descriptions can create competing headings. `.section-card small { margin-top:auto; font-weight:650 }` and `.clubs .clubs-card p { margin:0 }` also affect reused metadata unexpectedly. | Page-specific heading ownership; explicit metadata/feedback classes; remove only verified repetition. | Do not hide safety explanations or student-facing official notices. |
| F06 / P1 search/paging | Explore Clubs, member/admin queues and history use persistent search or text Refresh/Clear controls. EventPages always renders controls, unlike CompactPages and conditional ClubPageControls. | Choose visible vs expandable search by purpose; one reusable lookahead paginator. | Preserve server-side filters, URL state and useful Previous on later empty pages. |
| F07 / P1 feedback | Several management/lifecycle pages show notices, errors, retry instructions and reload controls in separate paragraphs. | Group one action's feedback near its controls; reserve disclosures for secondary history/help. | Keep uncertain-write acknowledgement and version conflicts; never turn denial into success. |
| F08 / P1 icons | Recent post/activity controls use Lucide; venue landing links still use Unicode glyphs and many older pages use text-only secondary actions. | Apply the documented icon map gradually. | No anonymous icon navigation; keep official/destructive action text. |
| F09 / P1 maintainability | Long TSX files combine screen variants, permission reads, mutation flows and dense markup. | Extract purely presentational subcomponents without rewriting data flow. | Avoid moving form keys or remounting fields during background checks. |
| F10 / P1 documentation | `C:/CampusLink/src/clubs/events/README.md` still describes Stages 1–2 and static organizer/admin shells; route descriptions also contain historical future tense. | Update explanatory UI/docs during the appropriate batch, using current route implementation. | Do not infer that an old shell description means a backend feature is missing. |

P0 here means order-of-work/high blast-radius attention, not a newly discovered production security vulnerability. P1 is primary modernization work; P2 is consistency polish after high-risk workflows are covered.

## Page-family audit and recommendations

| Area / files | Current findings | Batch / priority |
|---|---|---|
| Shared shell/Home: `C:/CampusLink/src/App.tsx`, `C:/CampusLink/src/workspaces/WorkspaceLayout.tsx`, `C:/CampusLink/src/App.css` | Existing workspace split is valuable. Home has a large dark welcome panel; Campus Activity Home link goes directly to announcements, while primary nav goes to the hub. Evaluate destination labels before changing behavior. Academic Forums/Messages cards accurately remain Coming soon. | B foundations then C shell/Home, P1. |
| Auth: `C:/CampusLink/src/auth/AuthPage.tsx`, auth stylesheet | Simple visible labels and autocomplete are already present; panel/input/heading spacing is inherited independently. Errors are primarily form-level. | C account batch; keep login/signup/verification rules and form names untouched. |
| Profile: `C:/CampusLink/src/profile/ProfilePage.tsx` | Own editable name/course and read-only identity details share a stacked auth-panel form; no dedicated visual grouping. Preserve draft-on-error behavior and read-only fields. | C account batch, P1. |
| Marketplace browse/My Listings: `C:/CampusLink/src/marketplace/ListingsPage.tsx`, `MarketplaceSearch.tsx` | Good server/URL search and suggestions, consistent 4:3 photo frame. Search/filter container adds card nesting; status/action controls can dominate seller rows. Keep search visible. | C Marketplace batch, P1. |
| Marketplace create/edit/details: `C:/CampusLink/src/marketplace/ListingForm.tsx`, `ListingDetails.tsx` | Long stacked form and five-row description; seller/details hierarchy and management links differ from Clubs. Uploads are offered on creation; do not invent new editing capabilities. | C Marketplace batch, P1; add dedicated mutation/identity tests first. |
| Activity/discovery: `C:/CampusLink/src/clubs/events/ActivityHub.tsx`, `EventDiscoveryPage.tsx` | Recently refined search/icons/paging are a starting point, not a reason to redo the work. Event metadata remains text-dense and generic Event rules can override compact sizing. | C student consistency batch, P2 after foundation. |
| Announcements/detail/comments: `C:/CampusLink/src/clubs/PostCard.tsx`, `ClubPosts.tsx`, `AnnouncementInteractions.tsx`, `PostOptions.tsx` | Existing native title links, real Like/Dislike, local comment errors, compact menus and authenticated media should be preserved. Feed composer is currently visible, whereas the new direction asks for expand-on-Comment. Global public feed has no title-search RPC. | C posts batch, P1 incremental; no reaction rewrite. |
| Clubs directory/My Clubs: `C:/CampusLink/src/clubs/ClubStudentPages.tsx` | Explore uses a persistent plain search, cards rely on inherited title styles; My Clubs has multiple legitimate role/history sections. | C Clubs batch; preserve led/joined distinctions and membership history. |
| Club Home/About: same source and `C:/CampusLink/src/clubs/ClubMembership.tsx` | Dedicated Home/About split already exists. Home embeds complete Event/announcement components within a club card; About combines membership summaries and role-specific links. Review nested surfaces and heading repetition. | C Clubs then D management. |
| Members/restrictions/officers: `C:/CampusLink/src/clubs/ClubMembers.tsx`, `ClubOfficers.tsx`, `ClubMemberSearch.tsx` | Compact directory rows and focused officer editors already exist. Secondary remove/refresh actions and permission descriptions can be quieter. Independent group pagination must remain independent. | D membership batch, P1. |
| Membership/leadership invitations and settings: `C:/CampusLink/src/clubs/ClubInvitations.tsx`, `InvitationForm.tsx`, `ClubLeadership.tsx`, `ClubManagementPages.tsx` | Three inbox categories and dedicated pending pages are intentional. Several status/fee/external-arrangement paragraphs repeat; required cancellation reasons and account binding remain essential. | D membership batch, P1. |
| Officer proposals/Leader arrangements: `C:/CampusLink/src/clubs/events/EventProposals.tsx`, `ProposalForm.tsx`, `EventArrangements.tsx`, `ArrangementForm.tsx` | Existing proposal/arrangement distinction and three-step editor should remain. Six-row descriptions, fieldset/card nesting and duplicated save/help text need focused review. | D planning batch; preserve draft/media/version state. |
| Leader dashboard/participation/lifecycle: `C:/CampusLink/src/clubs/events/LeaderEventDashboard.tsx`, `EventManagementPage.tsx`, `EventLifecyclePage.tsx` | Server-filtered categories and university notice are useful. Participation cards, repeated capacity prose, reload controls and historical sections compete. Lifecycle has critical freeze, cancellation and version information that cannot disappear. | D published-Event batch, P1, role/state matrix required. |
| Admin overview/club applications: `C:/CampusLink/src/clubs/AdminOverview.tsx`, `ClubsAdmin.tsx`, `ManageClubs.tsx`, `ClubApplicationHistory.tsx` | Existing three tabs and one primary admin navigation are good. Search/history/filter controls and club management panels still differ in density and feedback placement. | E club administration batch. |
| University reviews/history: `C:/CampusLink/src/clubs/events/AdminEventReviews.tsx`, `AdminEventReviewForm.tsx`, `eventReviewDisplay.tsx` | Cohesive review decision/verification layout already exists. Keep it; reduce only redundant copy and align typography/control tokens. Some user-facing copy refers to authoritative state/schema updates. | E review batch, high regression sensitivity. |
| Admin Event inspection/lifecycle: `C:/CampusLink/src/clubs/events/AdminEventInspection.tsx`, `OfficialAdminQueues.tsx`, `EventCancellationRequests.tsx` | Recent grouped Administrative Actions and hash-focus navigation are already implemented. Long revision/audit lists can use optional organized history. Current official reads differ from older private-planning UI fallbacks. | E inspection batch; do not reopen unsubmitted draft access. |
| Venues/calendar: `C:/CampusLink/src/clubs/events/AdminEventVenues.tsx`, `VenueCalendar.tsx`, `VenueAlternativePage.tsx`, `VenueBufferSettings.tsx`, `VenueEditorForm.tsx`, `UnassignedVenueRequests.tsx` | One-purpose routes exist. Some large landing cards/glyphs, directory filters, help text and calendar control rows need unification. Calendar itself legitimately needs a wider layout. | E venue batch, separate from generic form migration. |
| Announcement moderation: `C:/CampusLink/src/clubs/events/AdminAnnouncements.tsx` | Admin-only reads, private images, reasons and immutable history are distinct from student posts. Queue controls and comment/history cards remain verbose. | E moderation batch; presentation reuse only, not public-read API reuse. |
| Academic Forums/Messaging: FeaturePage in `C:/CampusLink/src/App.tsx` | Placeholder routes only. There is no implemented forum/thread/inbox to redesign. | C shell consistency only, P2; no feature invention. |

## Shared component opportunities

1. **Tokens + compatible primitives:** generalize ActivityControls without breaking existing imports. Add explicit primary/secondary/destructive text-button variants, form field/error and metadata patterns only when a second call site needs them.
2. **PageHeader + Toolbar:** consistent heading, optional contextual Back, primary action and compact secondary actions; filter search remains controlled by the feature.
3. **Pagination adapters:** CompactPages, ClubPageControls, EventPages and Marketplace controls share presentation while retaining their actual paging calculations.
4. **Feedback/status:** one local action-feedback group; field errors separate from request-level errors. Preserve the distinction between busy, blocked, denied and missing capability.
5. **Post stack:** reuse existing primitives; do not duplicate reactions/comments/media or author permissions.
6. **History/disclosures:** consistent optional audit/history presentation with paginated reads, without hiding required decisions or cancellation notices.

## Visual and functional regression risks

- CSS cascade/order and generic class reuse can change unrelated forms, native selects, disabled states, textareas, file inputs and metadata. No global density reset in Batch B1.
- Changing component keys, conditional rendering or form nesting can erase selected photos/drafts; preserve existing persistence and exact optimistic versions.
- Replacing links with div click handlers breaks keyboard/modifier-click; replacing tabs with generic buttons can break hash/history navigation.
- Icon-only labels affect current tests that find visible text. Update tests to accessible names while keeping permission/mutation assertions intact.
- Reducing controls must not hide mandatory reasons, external availability verification, nomination authorization or irreversible-operation confirmations.
- Collapsed history must not misclassify pending revisions as effective, or scheduled maintenance as the boundary for logical cancellation.
- Admin mode is not club authority. Ordinary members can read allowed directories without receiving management actions or detailed officer permissions.
- Current API limitations, disabled/offline RPCs and missing media must stay honest. No fake counts, availability or success states.

## Testing and visual verification capability

Current test infrastructure uses Node test runner, happy-dom/React act and a TypeScript/Vite module loader with mocked Supabase. Tests cover many Clubs/Events, role checks, account switching, stale/uncertain writes, images and route regressions. `tests/storage-request-auth.test.mjs` exercises the installed SDK against mocked requests, not a hosted account. SQL-source contract tests read migration definitions; they do not establish live schema state.

There is no configured screenshot-diff suite, automated accessibility scanner, or npm E2E command. Marketplace and Profile/Auth have less direct feature-level coverage than Clubs/Events; add focused tests before those batches. Do not install a new test framework automatically.

Browser tools previously rendered an isolated mock preview in Edge; local server visibility required running the localhost-only preview outside the sandbox. The existing restricted Firefox session must not be inspected or bypassed. No credentials or service-role keys are needed for mock visual work. Authenticated end-to-end testing requires approved accounts/disposable data and must remain marked pending until performed.

Historical Activity/post screenshots at 390px and 1280px are documented in `C:/CampusLink/docs/campus-activity-ui-refinement.md`; they are not current full-application 1440/1024/390 verification. This audit did not create or inspect a fresh browser preview. Baseline automated results and batch-specific visual gates are tracked separately in the progress document.

## Batch 1 follow-up

F02/F03 partially addressed: shared tokens and compatible compact controls now exist under src/ui. The Activity pilot's desktop button minimum is scoped to shared controls rather than changing generic Event buttons. Existing forms and other page families retain their styles. No additional backend capabilities were assumed. Browser validation is blocked and remains an acceptance item; automated results are recorded in the progress ledger.

## Batch 2 follow-up

F03/F05/F06/F08 partially addressed on student Activity/Club Home/post surfaces only: retained existing post menus and media stack; compact author/sort/action groups; hidden repeated global section headings; removed duplicate Club Home breadcrumb name; icon creation/management actions. Collapsed feed composers now expand in place and preserve draft/retry/privacy behavior. No unsupported global announcement search was introduced. Existing restricted browser sessions were not accessed; visual acceptance at the requested widths remains pending. Final automated results are in the progress ledger.

## Batch 2 final refinement follow-up

The remaining inline Create Post editor and separate Your posts Edit/Delete controls were replaced by a focused editor panel and the existing PostOptions pattern. Compact settings/actions and guarded dirty cancellation improve draft handling without persisting private content in browser storage. Redundant full-thread text-link branches became one accessible icon. Back/Forward route blocking and rendered desktop/mobile acceptance remain explicit outstanding items; this work does not claim to resolve those.

## Batch 3 Marketplace follow-up

Marketplace browse/mine/details/create/edit now adopt scoped compact tokens and shared controls. Persistent live search and suggestions retain their original logic. Seller metadata reuses the existing authorized RPC with an explicit field projection and one page read. New focused tests cover the previously under-tested Marketplace surfaces and actual API owner/session filtering against mocked transport. Image editing/reordering are not existing features and were not invented. Dirty navigation limits and pending rendered checks are tracked in progress.

## Marketplace final refinement

The latest user direction supersedes the earlier persistent-search recommendation for Marketplace: search now expands from an icon while retaining its existing live/autocomplete behavior. A single owner-only detail-header menu replaces the bottom edit link; shared My Listings management behavior remains. Rendered layout checks remain pending; progress records automated results.

## Batch 4 Club Management follow-up

About/management navigation, member/restriction rows, officer editing/appointments, membership forms and student application presentation now use an opt-in compact layer. New mocked tests cover previously thin member/officer/application interaction coverage. Leadership nomination belongs to administrator screens excluded from this batch; no join-approval/payment-proof feature exists to add. Member expiry requires an authoritative read field not currently returned by the directory; no backend changes were made. Pending browser checks remain in progress.

## Batch 4.1 findings and corrections

The three critical actions already had native confirmations, but these did not provide the requested explicit in-app button labels/consistent target display. They now use a shared dialog at the existing mutation boundaries, preserving authorization rechecks. Officer permissions/settings changes also gain focused confirmation; existing revocation reasons, leave/withdrawal safeguards and administrator leadership flow are preserved. About navigation has been structurally promoted into a compact tile dashboard, secondary metadata disclosed, student navigation made overflow-contained, and personal lists/inboxes compacted. No inferred membership/expiry/notification facts or new backend capability was introduced. Rendered validation is still outstanding. Batch 5 remains deferred as recorded in progress.

## Batch 5.1 pre-implementation planning audit

Inspected EventArrangements/NewPlan, ArrangementForm, ProposalForm, EventProposals, EventPhotos, validation/time conversion helpers and planning tests before source edits. Existing initial arrangements already have three stable steps and a deliberately persistent private photo child; replacing this wizard would risk image/draft loss. Draft saves require complete validated arrangements, optimistic plan versions and a fresh authorized read. Saved on-campus revisions submit for approval; off-campus publish uses a separate confirmed RPC. These rules remain unchanged.

Findings: duplicate private-draft/status/help paragraphs; inline location errors far from venue fields; native required-field validation can precede custom attempted state; eight/ six-row concept descriptions; loosely grouped review paragraphs; large text Refresh controls; generic Event CSS imposes 44px desktop buttons. No draft-navigation guard exists. NewPlan's form can unmount during focus revalidation. Planned presentation work: opt-in planning shell/controls, retained steps/photo mounting, concise context guidance, section-linked validation, definition-list summary, and local dirty/reload/link/cancel guards. No equipment/category fields exist to add. Registered venue and typed-request paths both need preservation. Browser Back/Forward remains constrained by the current BrowserRouter.

## Batch 5.2 pre-implementation role/workflow audit

Inspected proposal reads/action flags, initial Leader arrangements/history, official admin queues, initial and published-revision detail reads, shared review comparison, decision form and admin read/write hooks. Ordinary students/members have no private planning/review rights. Eligible Officers see their own proposals/decisions; Leaders see club proposals and their own active club's university submissions/feedback. Administrator status is independent, grants official submission review only and does not grant club planning authority. Dual-role accounts retain each independent boundary. Existing reason/external verification/reference, venue-buffer checks, current version/actionability reads and admin recheck must stay.

Presentation gaps: queue refresh/pagination are text-heavy; queue history expands all comparisons; supported official title search unused; initial review layout is already structured and should be refined rather than replaced; published revision comparison needs the same visual rhythm. Existing native confirmations are explicit but need the shared accessible cancellation/processing pattern and tests. Feedback is unstructured free text, so preserve it verbatim rather than invent section categories.

## Batch 5.2 implementation — review surfaces

Official review queues now use existing server-side title search, compact refresh/pagination and expandable history. Exact feedback and original/suggested arrangements remain readable. Administrator detail presentation is opt-in scoped; Leader feedback uses the shared comparison timeline. Decisions have a focused final confirmation, while required verification/reference, version checks and authorization remain unchanged. Role-denial regressions cover ordinary students, members, Officers, unrelated Leaders and platform-only administrators. Rendered desktop/tablet/mobile acceptance remains pending; see progress matrix. Batch 5.3 is deferred.

## Batch 5.3 — Event system refinement

Audit and implementation cover the initial editor, Leader five-tab dashboard, proposal list, audience-authorized details, organizer invitations/participants, published lifecycle/revisions and personal Updates. Exact routes, role matrix and file inventory are in the progress ledger. Confirmed corrections: unchanged saved drafts exposed submission only after redundant saving; photo move-later did not flag dirty state; always-open management lists/composer; text-heavy controls/history; duplicated retry guidance; potential pending participant-dialog retention after access loss. Existing private reads/action checks, versions, capacity/booking boundaries and freeze deadline semantics retained.

Event Updates trace found generation calls and supported read/UI handling for freeze, resume, cancellation and effective arrangements. Existing recipients are confirmed registrations, unexpired pending invitation rows and cancellation cohorts, not general viewers/organizers. The live reported absence is unresolved without recipient/timing/outbox evidence; no migration or fabricated notice added. See docs/event-updates-investigation.md. BrowserRouter Back/Forward protection and rendered visual acceptance remain explicit limitations.

## Event management consolidation — source findings and corrections

The official inspection list's all category excludes effective cancellations and includes completed Events. Calendar entries and Event inspection are different datasets; no backend missing-record defect was established. UI now states scope precisely and links to mixed Review & Cancellation History rather than pretending to provide a cancelled-only server category.

Admin inspection and lifecycle duplicated overview/history and split actions. Both URLs now render one shared operational workspace with original mutation functions, official revision/photo/booking reads and one cancellation-request component. Mismatched Event/plan IDs are rejected. Transient focus reads hide private UI while preserving the operation controller; confirmed role/session loss clears the full surface. Only nonprivate same-account API-version metadata is retained during checks. Actual mutation role/version authorization remains mandatory.

User-supplied hosted evidence establishes visible freeze/resume/cancel notices; NULL delivered_at is not a feed predicate. Time/venue/combined effective changes pass local SQL but remain hosted-unverified. Exact old/new display needs an explicit immutable notice-revision binding, not timestamp inference; proposed privately in docs/event-update-change-payload-proposal.md. Notification cards distinguish historical transition from current Event status, with one Event link. Responsive browser verification remains pending.
