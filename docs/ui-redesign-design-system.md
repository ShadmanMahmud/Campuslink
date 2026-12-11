# CampusLink UI redesign — design system

Last reviewed: **2026-12-02, Asia/Kuala_Lumpur**. Status: **Batch 1 tokens/compact controls implemented; broader standards remain migration targets**.

The user's visual direction and safeguards are approved requirements. Batches 1–2 were accepted; Batch 3 Marketplace is implemented and awaits review. This document distinguishes targets from the current implementation; it is not evidence that the whole application already follows these rules.

## Direction and boundaries

Refine the existing green CampusLink identity: white/neutral surfaces, quiet borders, compact controls, readable hierarchy, predictable actions. Use Lucide, which is already installed. No new visual framework or font dependency is needed. Do not invent forums, messaging, payment features or backend capabilities. Preserve routes, role checks, validation, pagination, private media, account isolation and all mutation safeguards.

## Typography

| Role | Target | Notes |
|---|---|---|
| Page title | 24px / 1.25, 650–700 | Allowed range 22–26px; one primary title per page |
| Section title | 18px / 1.35, 600–650 | Range 16–19px |
| Card title | 15px / 1.4, 600–650 | Range 14–16px; long titles wrap |
| Body | 14px / 1.5 | Prefer readability over squeezing content |
| Field label / compact action | 13–14px / 1.4 | Labels remain visible on forms |
| Metadata | 12px / 1.5 | 11px only for genuinely secondary information after visual review |

Retain the existing Inter/system-ui stack. Inter is not guaranteed to be installed; do not assume a downloaded font exists. Do not set a tiny root font size to shrink every rem-based element. Use scoped typography tokens. On mobile, consider 16px editable input text to avoid browser auto-zoom; keep controls large enough for touch and body text readable. Support browser zoom and text enlargement.

## Palette, surfaces and tokens

Suggested token names are a future implementation contract, not CSS already added:

| Token family | Initial target grounded in current colors |
|---|---|
| `--cl-color-text` | `#182c24` |
| `--cl-color-muted` | `#485b51`; lighter metadata needs contrast verification |
| `--cl-color-primary` | `#20553b` |
| `--cl-color-canvas` | `#f4f7f3` |
| `--cl-color-surface` | `#ffffff` |
| `--cl-color-border` | `#dce6dd` |
| `--cl-color-focus` | `#256344` |
| `--cl-color-danger` | Existing dark red, e.g. `#9f2525`; verify contrast |

No decorative gradients or arbitrary new colors. Status colors communicate backend state and must have text labels; color alone never conveys approval, cancellation or permissions. Do not restyle state names into different business meanings.

## Spacing, shape and layout

- Spacing scale: **4, 8, 12, 16, 20, 24, 32px**. Typical toolbar gap 8px, card padding 16px desktop / 12–16px mobile, section gap 16–24px.
- Border: 1px. Small controls radius 6–8px; cards 8–12px; ordinary badges modestly rounded, not giant pills.
- Shadows: none on ordinary cards; restrained shadow only when a floating menu/dialog needs separation.
- Page width: around existing 68rem (1088px at a 16px root). Reading/feed width around 46rem; simple account forms around 29rem. Treat these as maximums with fluid gutters, not fixed widths.
- Avoid nesting a card inside a card merely to group labels. Prefer heading, grid, divider, fieldset or disclosure.
- Complex workflows keep dedicated pages and existing steps; do not force long editors into modals.

## Controls

| Control | Desktop | Touch/mobile |
|---|---|---|
| Icon button | 34px square; allowed 32–36px | Approximately 44px square |
| Text button | 34–36px minimum height, modest inline padding | Approximately 44px touch target |
| Input/select | 34–36px visual height | Comfortable interaction size, usually 44px |
| Icon | 16–18px | Same visual size inside larger touch target |
| Comment composer | One compact row, grows with content | Same, no clipping or accidental send |

Use one clear primary text action per workflow. Keep text for Save Changes, Submit, Approve, Reject, Confirm Cancellation and Send Official Request. Secondary Refresh/Edit/Delete can be icons where context is obvious; destructive confirmations retain explicit labels and the relevant target. Disabling a control must not falsely show “Submitting” unless a mutation is actually running.

Existing `IconButton`, `CompactSearch`, `CompactPages`, `CommentComposer` in `C:/CampusLink/src/clubs/ActivityControls.tsx` are the seed implementations. First refactor must retain their API/behavior through compatibility exports; do not duplicate a second competing control family.

## Icon conventions

Use the existing `lucide-react` dependency. Search → Search; Refresh → RefreshCw; Edit → Pencil; Delete → Trash2; Create → Plus; Event creation → CalendarPlus; Post creation → SquarePen; Settings → Settings; More → Ellipsis; Like/Dislike → ThumbsUp/ThumbsDown; Comment → MessageCircle; Send → Send; Close → X; Filters → ListFilter; Sort → ArrowDownUp; Calendar/Events → CalendarDays; Updates → Bell; Marketplace → ShoppingBag; Clubs → Users; Messages → MessageSquare; Profile → UserRound; History → History; View → Eye; Back → ArrowLeft.

Each icon-only button has an accessible name, optional contextual tooltip, focus state, disabled state and meaningful busy feedback. Mark decorative SVGs aria-hidden. Do not remove essential navigation labels or invent a message/notification count. A tooltip alone is not an accessible name.

## Search, filtering and pagination

- Secondary search starts as an icon, expands to roughly 240px, autofocuses, supports clear/close/Escape and restores focus to its trigger.
- Closing must retain active queries and visibly indicate that a filter remains active. Preserve the existing debounce and URL behavior.
- Marketplace is search-heavy: keep its main search visible and its suggestion keyboard behavior intact.
- Use compact horizontal filters that wrap. Keep server-side search/filter/sort **before pagination**; never fake a full search by filtering the loaded page.
- Hide pagination on a first page with no next page. Keep a valid Previous action on later empty pages. Retain lookahead semantics and independent section pagination.
- Global announcement title search is currently absent from its RPC: document that limitation instead of adding a misleading input.

## Links, menus and navigation

Navigation, titles, action links and breadcrumbs use no persistent underline, but retain visible hover, active and keyboard focus states. Editorial body links keep meaningful underlines. No global `a { text-decoration: none }` reset.

Use native links for navigation, including modifier-click/new-tab behavior. Buttons perform actions. Native accessible disclosures can serve compact options menus; preserve Escape/focus behavior and do not add ARIA menu roles unless implementing their keyboard contract. Use one primary navigation per workspace; contextual Back/Details/action links remain legitimate.

## Forms and feedback

- Visible associated labels, required indicators and field-specific errors linked using aria-describedby/aria-invalid.
- Keep typed input across recoverable failures and successful background refreshes; discard protected state on account/authorization changes.
- Keep destructive, external availability, university authorization, stale-version and uncertain-outcome safeguards. Concision is not permission to remove these.
- Group related fields and show only decision-relevant controls. Use disclosure for secondary history/help, not required validation or private official notices.
- Explain blocked/missing API states honestly. No fabricated successful saves, counts, permissions, payment verification or delivery claims.
- Existing native confirmations may remain initially. Do not globally replace them before their authorization/retry tests are covered.

## Posts and comments

Reuse the existing PostCard/PostOptions/AnnouncementInteractions/CommentComposer stack. Keep image access, media enlargement, reactions, thread pagination, author deletion rights and moderation behavior. Batch 2 implements feed composer expansion from Comment, with focus and draft persistence across closing/reopening, plus native View comments navigation. Full post discussion keeps its compact existing composer.

Keep ordinary student posts distinct from administrator inspection APIs. Do not let a style refactor replace admin-specific reads with public reads. No new social graph, reaction system, chat system or Storage URL mechanism.

## Responsive and accessibility acceptance

For each migrated batch inspect **1440px, 1024px and 390px** layouts, plus zoom/long content where relevant. Prior 1280px screenshots do not satisfy a fresh 1440/1024 review. Check focus order, Enter/Space/Escape, search clear/close, menus near edges, validation, empty/loading/errors and permission variants. No horizontal overflow or hidden focused controls. Prefer wrapping over clipped text and ambiguous icons.

Target WCAG AA text contrast; verify actual computed colors. Keep visible 2px-or-stronger focus indicators, approximately 44px touch targets, reduced-motion support if motion is added, and understandable live status messages. Automated DOM tests do not prove contrast, touch geometry or visual quality.

## Migration strategy

Add shared tokens/primitives in small opt-in batches. Do not broadly shrink `.auth-form`, `.clubs-secondary`, `.event-student-page button`, `main` or `.section-card` in the first change. Re-export old public component names until callers are migrated. Separate presentation from Supabase wrappers and permission hooks. Keep each completed batch documented, tested and reviewable before expanding to the next area.

## Batch 1 implementation status

The semantic token layer now lives in src/ui/tokens.css (imported by main.tsx). Shared compact primitives and toolbar live in src/ui/CompactControls.tsx and controls.css, with compatible exports from ActivityControls.tsx. Existing Activity aliases remain for consumers; broader feature forms are not migrated. The Event discovery toolbar and announcement heading/refresh are the initial consumers. No global element or root font-size reset was introduced. Desktop 34px controls/18px icons and mobile 44px targets are implemented in CSS; actual rendered geometry at the three required widths remains unverified due to browser approval restrictions.

## Batch 2 student adoption

Activity global headings are visually deduplicated while semantic section labels remain. Club Home uses scoped type/surface rules. Announcement author/sort filters and creation/management actions reuse CompactToolbar; existing authorization controls their presence. Feed composers are collapsed until Comment is chosen; drafts survive toggle/refresh and are removed on access loss through existing privacy handling. Read-only readers retain discussion navigation. Visual geometry and contrast remain pending browser verification; no rendered quality claim is made.

## Post refinement adoption

Creation uses a focused in-page editor surface rather than a long modal or inline feed expansion. Dirty cancellation/reload/link safeguards preserve drafts; browser history blocking is outside this local component change. Authored-post management reuses PostOptions, with server-derived edit availability and original-author deletion preserved. One full-thread icon accompanies expanded feed comments, with a quieter reload action. Existing private media and versioned saves are unchanged. Rendered visual verification remains pending.

## Batch 3 Marketplace adoption

The latest approved Marketplace refinement uses collapsible search (260px expanded desktop; 34px icon / 44px mobile), retaining active filters on close. It uses compact shared search/paging/filter controls. Typography, neutral cards/statuses, 4:3 imagery, concise metadata and owner overflow menus follow the shared system. Create/Edit use scoped two-column fields with mobile stacking, native inline validation and local creation-photo previews. Existing API ownership and authenticated media remain intact. No global CSS reset or new dependency. Requested visual widths remain unverified.

Marketplace detail ownership actions share the existing seller overflow menu; only Edit appears on details and it is shown only to the owner. Escape/outside-pointer/focus dismissal and native edit links are retained.

## Batch 4 Club Management adoption

Club management opts into club-management-surface styling; no generic administrator styles are changed. Major destinations retain text and role gates, organized by purpose. Member actions use accessible compact icons; officer actions share a focused overflow menu/editor. Application field errors remain beside fields. Independent paginated role lists retain server lookahead behavior. No status/date data is inferred when an RPC omits it. Rendered geometry remains unverified.

## Batch 4.1 refinements

Student navigation uses a single overflow-contained horizontal row with normal links, active states and focus visibility. About becomes a compact icon tile dashboard (three desktop/two mobile columns where roles allow), with secondary details in disclosure and critical warnings always visible. Personal Event updates emphasize the notice rather than repeating full arrangements. Shared confirmation dialogs use safe Cancel focus, native modal semantics, Tab containment, Escape/backdrop dismissal and a synchronous processing lock; only explicit final confirmation invokes existing operations. Browser-native behavior/geometry remains pending authorized visual validation. No changes to global Campus Activity or Marketplace.

## Batch 5.1 planning adoption

Initial planning opts into event-planning-page: 24/18/14/12px hierarchy, compact controls, neutral section separators, stable three-step navigation, adjacent date/location groups and a definition-list review summary. Review error navigation exposes/focuses inline errors without changing validation criteria. Private photos remain mounted across steps. Draft guards distinguish actual processing from a blocked/uncertain recovery state; neither UI flags nor draft persistence replace server authorization. Published/admin forms retain their layout. Back/Forward and rendered geometry are explicit pending limitations.

## Batch 5.2 — review presentation conventions

- Scope administrator review density under event-review-workspace; use existing neutral tokens, 34px desktop controls and 44px mobile targets. Preserve 16px mobile form text and visible focus.
- Keep effective/original arrangements distinct from suggestions; do not promote pending revisions into published facts. Preserve multiline official reasons and attributed timestamps.
- Use compact searchable server-filtered queues and expandable secondary history. Keep consequential decisions labeled; shared confirmation shows the exact Event, review version and feedback, defaults to safe Cancel and prevents duplicate processing.
- Shared authorized review feedback may use the compact timeline independently of administrator pages. Presentation never grants access; role-specific layouts and actions require independent backend checks.
- Responsive rendering at 1440/1024/390 remains pending, not proven by DOM/build tests.

## Batch 5.3 — Event management surfaces

Opt-in event-management-workspace shares the existing 24/18/15/14/12 scale, 34px desktop/44px mobile controls, neutral 1px borders, compact facts and restrained 10px cards. Active tabs set both foreground/background explicitly. Description links keep underlines; navigation uses hover/focus affordances. Native disclosure headers retain keyboard semantics and show only clearly labeled page counts.

Keep primary facts/status visible; put secondary rules/history in disclosures. Separate current Event status, registration record and historical notice type. Pending arrangements never replace effective facts. Keep fixed freeze deadlines and effective cancellation visible even when maintenance history is delayed. Photo actions use accessible cover/up/down/trash controls; uploaded private state remains mounted across wizard steps.

Use labeled consequential actions and safe confirmation focus/escape/dismissal; presentation-only pending dialogs must be discarded on confirmed access loss. Keep stale/uncertain mutation barriers and single retry guidance. All five roles require independent authorization fixtures; actual geometry at 1440/1024/390 remains pending.

## Consolidated administration and notification center

Use one canonical Event Management presentation for both administrator Event URLs. Overview is effective; history is expandable and separately attributed. Related status/cancellation actions share one compact section; critical deadlines stay visible. Preserve native confirmations and existing operation controllers through focus revalidation, hide private UI while reads are pending, and discard it on confirmed access loss. Retained API version flags never authorize operations.

Personal notices use an 18px type icon, compact type/timestamp row, one Event title/link, verbatim notice text and a muted explicitly labeled current-status footer. Historical notice type is not current Event state. Do not invent previous arrangements, delivery/read counts or notification subtypes absent authoritative fields.

Inspection uses expandable search, compact server filters and honest dataset labels. Venue calendars remain dedicated booking surfaces; preparation/cleanup and history are not university availability assertions. Actual rendered layout/keyboard geometry at 1440/1024/390 remains pending authorized visual verification.

### Event lifecycle presentation

Use the shared lifecycle badge and a short hold notice for frozen and cancelled Events. Keep review decisions and effective lifecycle status distinct. Link cancelled Events to a separate authorized cohort record for organizers and administrators or a personal participation disclosure for students. Preserve freeze deadlines, venue release notices, external-payment restrictions and partial attendance warnings alongside the actions they qualify.

### Shared colour and control rules

Use Midnight Blue surfaces across all workspaces. Light uses background `#F8FAFC`, surface `#FFFFFF`, primary `#2563EB`, text `#0F172A`, and secondary surface `#F1F5F9`. Dark uses background `#0F172A`, surface `#111827`, primary `#3B82F6`, text `#F8FAFC`, and secondary surface `#1E293B`. Keep routine counts neutral and reserve green, amber, and red for actual outcomes or warnings.

Use background and text colour for active tabs and action hover states. Preserve underlines in prose, visible keyboard focus and meaningful form, calendar and table boundaries. Use compact shared actions, with at least 44px touch targets on narrow or touch layouts. Show the date once when a time range starts and ends on the same Malaysia calendar day.

Open Officer permissions from the named record’s contextual menu. Keep Club and Event groups in one editor and identify the appointment by name and position. Show partial-write feedback separately from success and reload the saved permissions before retrying.

### Attendance and Event planning

Use a visible 36–40px roster search field, an icon filter and compact paginated records. Show a direct check-in action only while authorized. Group Leader correction in the record menu and require a reason. Use neutral totals and “No current check-in” for missing or corrected records. Keep activity history accessible as a separate record.

Use compact proposal and Event records with a status badge and chevron. Keep university decision actions visible and group secondary actions in menus. Retain reasons and version information in the chronological history. In the planning editor, keep Details, Photos and Review & Submit content-width. Give date/time controls fixed-height layout, keep related fields aligned and stack sections on mobile. Indicate the cover in the photo strip and use one menu per thumbnail for reordering and removal.

Keep unsaved changes visible and require a successful save before submission. Show the administrator’s reason and the changed suggested values next to the original schedule. Keep Approval History as a separate destination. A suggested venue or time still requires approval.
