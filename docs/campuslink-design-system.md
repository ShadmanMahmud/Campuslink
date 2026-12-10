
# CampusLink design system

## Color and appearance

The Midnight Blue palette is defined in [tokens.css](../src/ui/tokens.css). Import the tokens once at the application entry point. Feature styles consume semantic variables. Photographs and other uploaded content keep their original colors.

| Role | Light | Dark |
| --- | --- | --- |
| App background | #F8FAFC | #0F172A |
| Surface | #FFFFFF | #111827 |
| Secondary / elevated surface | #F1F5F9 / #FFFFFF | #1E293B |
| Border | #E2E8F0 | #334155 |
| Main text | #0F172A | #F8FAFC |
| Secondary text | #5B6B81 | #A4B2C5 |
| Primary action | #2563EB | #3B82F6 |
| Primary hover | #1D4ED8 | #60A5FA |
| Action foreground | #FFFFFF | #0F172A |

Use blue for interaction. Use the dedicated foreground/background pairs for success, warning, error and information. Use the separate destructive fill and contrasting foreground for destructive confirmation. Use control borders for inputs that need a clearer edge. Keep a textual label for each status.

Appearance defaults to System. The selector in Account and appearance stores Light, Dark or System on this browser. The entry document applies the preference before the app renders. System follows device changes, and tabs on the same origin synchronize through the browser storage event. Appearance has no bearing on account or workspace authorization.

## Typography and spacing

The font stack starts with Inter when installed and falls back to the system UI font. No webfont request is required. Standard scales are 26px page title, 18px section heading, 16px card title, 14px body and form labels, and 12px supporting metadata. Use one meaningful page heading and group related fields with their labels.

The spacing scale is 4, 8, 12, 16, 20, 24 and 32px. Typical corners are 7px for controls and 10px for cards. Use a single border for routine separation. Use elevation for floating panels such as the account disclosure. Content is centered up to 72rem inside the available shell width.

## Navigation and interaction

- Desktop uses a 216px sidebar or a 64px collapsed icon rail. Each destination keeps its accessible name when collapsed.
- At 768px and below, the same navigation uses a bottom bar with 44px targets, safe-area insets and reserved content space. The header retains the avatar and its account actions.
- Student destinations are Home, Marketplace, Clubs & Societies, Campus Activity and Academic Forums. The mobile labels are Home, Marketplace, Clubs, Activity and Forums.
- The verified administrator workspace uses Clubs, Event Reviews, Events, University Venues and Announcements. The CampusLink wordmark leads to the existing administrator overview in that workspace. Direct routes, account selection and server authorization continue to use the existing workspace checks.
- The account avatar uses initials from the existing verified student's profile name. If no name is available, the avatar shows a neutral user icon. The menu contains My Profile, appearance, authorized workspace switching, Messages in the student workspace and sign-out. Escape closes the disclosure and returns focus to its trigger. Outside pointer input and navigation close it as well.

[Shared foundations](../src/ui/foundations.css) style native controls, existing operation feedback and route fallback skeletons. Keep existing compact icon, pagination and search controls from [CompactControls.tsx](../src/ui/CompactControls.tsx). Use 34px desktop controls, approximately 18px Lucide icons and 44px touch targets. Keep confirmations and real status/alert messages associated with their operation. The shell shows a dismissible confirmation after successful sign-out. Existing workflow feedback remains inline beside the relevant action.

Use 140ms for hover and disclosure entry, and 200ms for rail resizing. Reduced-motion preferences disable these transitions. Shell headers and mobile navigation are on layer 20, menus on layer 24, the skip link on layer 30, and native modal dialogs use the browser top layer. Preserve a visible keyboard outline, accessible control names, motion preferences, and focus restoration. Screen-reader loading announcements accompany the visible skeletons.


## Shared interactive components

| Component | Use |
| --- | --- |
| [ContextMenu](../src/ui/ContextMenu.tsx) | Secondary item actions with icons, clear labels, optional separators and disabled explanations. Build the action list from existing authorized capabilities. Keep the main workflow action visible. |
| [ConfirmationDialog and useConfirmation](../src/ui/ConfirmationDialog.tsx) | Short confirmations and destructive decisions. Supply a concise consequence and a required reason when the workflow calls for one. Keep complex forms in their existing pages. |
| [ActionButton](../src/ui/InteractionControls.tsx) | Primary, secondary, ghost and destructive actions. Supply real pending state from the caller and keep the mutation guard in the workflow. |
| [CompactControls](../src/ui/CompactControls.tsx) | Labeled icon actions, expandable search, compact toolbars and page navigation. Keep filter state and server pagination in the feature. |
| [TabNavigation and SegmentedControl](../src/ui/InteractionControls.tsx) | Route-backed sections use navigation links and current-page semantics. Local single-choice settings use a labeled native radio group. Retain feature URLs and deep links. |
| [ResultState and StatusBadge](../src/ui/InteractionControls.tsx) | Use separate states for loading, no results and errors. Status text remains visible in every theme. Offer retry when the underlying read can be repeated safely. |
| [Toast](../src/ui/Toast.tsx) | Dismissible feedback for confirmed outcomes. Keep validation, authorization information and consequential errors beside the relevant action. |

The menu uses the browser top layer where supported and positions itself against the usable viewport. Short menus and confirmations become mobile sheets with safe-area padding. Escape and outside interaction dismiss menus, with focus returned where appropriate. Confirmation dialogs trap focus and protect pending actions from dismissal and duplicate activation. Use native labels, visible focus outlines, and the semantic palette in both appearances. Menu, dialog and toast entry motion stays brief and respects the operating system's reduced-motion setting.

Marketplace and invitation search share keyboard option traversal. Each workflow still owns its input threshold, debounce, response invalidation and authorization. Keep simple filters as native selects and use visible labels for ambiguous choices.

Use compact Lucide controls for recognizable actions across all three workspaces. Typical actions are search, refresh, opening filters or sorting, history, edit, back, and close. Reuse the shared controls and keep the visible glyph around 16–18px. An icon-only control needs a descriptive accessible name, a tooltip available on hover and keyboard focus, and a visible focus indicator. Keep its mobile hit area at least 44×44px without enlarging the artwork or adding heavy padding and borders. When a filter or sort control displays a selected value, keep that value legible.

Place multiple secondary actions for the same record in the shared three-dot contextual menu. Keep concise visible labels for important, ambiguous, and destructive actions, including destructive entries inside menus. Existing confirmation and authorization behavior continue to govern those actions.

### Review evidence

Verify changes through the normal production components and routes. Use existing synthetic adapters when safe fixtures are needed. Publish one or two representative PNGs per affected page to the private review repository, covering desktop and mobile where relevant. Add screenshots only when they demonstrate a material functional or permission difference. Keep broader viewport and theme validation in the test summary and record source, dimensions, theme and reproduction routes in the inventory.

### Local component preview

From the repository root, run `npm run dev:components` and open [the local preview](http://localhost:5188/). Try Light and Dark, the contextual menu, the reason-required confirmation, feedback, tabs, search and paging. The preview is served under its own Vite configuration with fictional state and no application authentication or backend requests. Its entry point is separate from the production application.

## Phase 3 student surfaces

- Home shows a Malaysia-local greeting and date, with separate sections for invitations, upcoming registrations and campus updates. Use bounded, account-scoped reads and omit sections without useful data. Display approved times as scheduled times. Leave private and terminal Event details to their existing authorized views.
- Profile groups the student's editable name and programme separately from verified university identity. The identity header uses initials or a neutral fallback. Keep personal navigation links compact.
- Marketplace uses photo-first product cards and a two-column grid at readable phone widths. Use contained images in the detail gallery, labeled thumbnail and arrow controls, and existing authenticated photo downloads. The listing editor groups photos, product information and pricing. My Listings uses shared menus and destructive confirmation.

## Design System 2.0 — Editorial Home pilot

The editorial tokens retain the Midnight Blue palette and the existing Light, Dark, and System preference. They add a fluid 28–40px display tier, a 19px section heading, 40px and 48px spacing steps, and 16px and 20px editorial radii. Use the existing compact control sizes. Reserve editorial typography and elevation for opted-in surfaces.

Use `BentoGrid` with `EditorialHeader` and `VisualCard`. Cards follow document order. The grid responds to its content width, including the space occupied by the desktop rail. Use `wide` for featured content or a card that stands alone. `EditorialMedia` accepts an approved image and shows the decorative SVG when no image is supplied or the image fails. `VisualAvatar` provides initials and a generic fallback. Use informative alternative text only for images that convey information. Decorative graphics are hidden from assistive technology.

Home preserves the existing Malaysia-local greeting and date. Pending invitations lead the content, followed by effective upcoming registrations, campus updates, and discovery links. Empty Home uses real destinations. Loading and recoverable errors use the existing accessible result component with an opt-in editorial class.

To preview without signing in, run `npm run dev:components` and open [Student Home preview](http://localhost:5188/?view=home). Switch appearance, fixture state and simulated sidebar width. This uses the production Home view with fictional data and no Supabase reads.

### Student Home composition refinement

The Home banner uses a compact display tier and a smaller reserved photography area. Home addresses the student using the first word of the saved name. Profile and account identity continue to use the existing name. Invitations precede the discovery tiles, which use paired Light and Dark blue, sage, and amber tokens. The Events tile spans two rows when the content width allows. The Club and Marketplace tiles stack alongside it, or sit below it at narrower widths. Tail off the decorative art behind copy and keep focus outlines outside the tile.

Campus updates use a neutral surface with distinct text and icons for Event notices and Club announcements. When both types are present, Home highlights the first of each and keeps additional authorized entries available in a native disclosure. All displayed entries keep their existing destinations.

### Student Profile and Account Menu

The Profile uses a Midnight Blue masthead with a square portrait area, decorative line art, the full name, and the verified-student badge. The shared `VisualAvatar` derives initials from the saved name and falls back to a neutral user icon for missing names. Keep the portrait decorative when the adjacent text names the student.

The Profile Bento grid places editable personal information beside read-only university identity whenever the content width allows. The edit action focuses the name field. Save and cancel return focus to the edit action, and an unsuccessful save keeps both draft fields visible. The university, student ID, and university email stay in a definition list during editing. Personal activity links use the blue, sage, and amber surfaces from Student Home.

The shared account disclosure uses the same avatar and an identity block for verified students. Keep native labeled selects for appearance and authorized workspace switching. Keep the existing Profile, Messages and session actions, current-page styling, outside-pointer dismissal, Escape focus return and normal Tab order.

Run `npm run dev:components` and open [the Profile preview](http://localhost:5188/?view=profile) to review initials, the fictional illustrated portrait, loading, errors and the simulated sidebar widths. Use the avatar menu to change appearance. The production Profile and account menu show initials or the neutral icon. The illustrated portrait is served only by the isolated local preview.

### Login and registration

Login and registration share a Midnight Blue editorial panel and an adjacent form panel. The panels stack on tablets and phones, with a compact illustration and full-width form controls. The original architectural illustration is decorative and stored with the auth UI. Use an approved campus photograph only when its use rights and subject permissions are documented.

Keep the Taylor’s verification requirement beside the form heading and the exact `@sd.taylors.edu.my` domain beside the student email field. Password controls use native buttons and keep the appropriate login or new-password autofill hints. Validation identifies and focuses the affected field. Pending submission disables the controls and announces progress. Successful registration focuses the check-inbox heading and links back to login. Keep the account disclosure available for appearance changes on both auth routes.

Run `npm run dev:components` and open the [login preview](http://localhost:5188/?view=auth) or the [registration preview](http://localhost:5188/?view=auth&mode=signup). The isolated preview can exercise confirmation and client validation by submitting fictional data. Add `fixture=expired`, `fixture=unconfirmed`, `fixture=invalid`, `fixture=network`, or `fixture=pending` to the query string to see the other states. The fixtures make no Supabase calls.

### Marketplace

Marketplace uses a compact Midnight Blue banner with a local parcel illustration and a prominent Sell an Item action. The filter toolbar uses 29px neutral surfaces, 13px labels, a 16px search icon, and 8px gaps. Its native dropdowns default to Category and Sort by. Touch targets stay at least 44px tall on mobile while the visible surfaces retain their compact height. The 38px expanded search field sits beside the desktop filters and temporarily replaces the mobile toolbar. Closing search restores the mobile filters with their selected values. A reset icon appears when filters are active. Search retains live filtering, keyboard suggestions, and URL state. The photo-first grid uses the available workspace width to select two, three, or four columns.

Cards show the listing photo, category, condition, RM price, seller initials and a status badge. Availability stays readable as text in every theme. Available uses the success palette, Reserved uses amber, and Sold uses the neutral palette. Detail galleries show the complete image with previous and next controls and selectable thumbnails. Keep seller actions in the existing authorized menu.

Group the editor into photo, product information, and pricing fieldsets. The native photo picker accepts batches and appends unique files in order. Keep individual remove controls and the selected count beside the picker. The first remaining photo is the cover. Report upload progress as files complete, preserve the five-photo limit, and show published photos as read-only when editing. Use inline validation messages for inputs and the shared result state for loading, empty results, or a failed read.

Run `npm run dev:components` and open the [Marketplace preview](http://localhost:5188/?view=marketplace). Use `surface=details`, `surface=new`, `surface=edit`, or `surface=mine` to open the other routes. The `empty`, `loading`, and `error` surfaces exercise the result states. Listings and product illustrations are fictional, and the preview uses an isolated adapter with no hosted calls.

### Clubs & Societies

The directory pairs a compact Midnight Blue banner with a cover-first grid. Club card widths drive a two-, three-, or four-column layout. Blue, sage and amber illustrations provide decorative cover fallbacks, and initials identify each club. Directory search follows the compact icon pattern with a 16px glyph, a 30px desktop button and a 44px tablet and phone target. Search retains the existing server-side name match over active clubs.

Club Home and About share a cover and identity header. Leadership, membership and existing activity fall into Bento sections. Keep status badges readable as text in both themes. Membership terms display the current joining mode, dates and external fee arrangements where relevant. Application decisions retain their reasons and history. Club posts display author initials, a Malaysia-local timestamp and an audience label. Image previews use the existing authenticated gallery and retain its enlargement controls.

Run `npm run dev:components` and open the [Clubs preview](http://localhost:5188/?view=clubs). The `home`, `about`, `restricted`, `mine`, `invitations`, `applications`, `members` and `post` surfaces use isolated fixtures. Club logo and cover fallbacks use local vector artwork.

Use the Clubs drawer for the seven student destinations. Its dialog places navigation over the workspace and returns focus to the trigger on dismissal. Individual club pages keep their own navigation. Club Home gives leadership the full Bento row and links to the club’s membership panel in About.

Member rows use initials, name, role and a shared three-dot menu. The club-scoped details route shows authorized dates and permissions. Invitation management pairs compact lookup controls with a duration and fee summary. Payment instructions appear for paid offers. The four student invitation categories mount independently, use one refresh control each and keep secondary details in disclosures.

### Campus Activity and Events

Campus Activity uses a compact Midnight Blue header and two labeled destinations. Club Events use cover-first cards and a Malaysia-local date tile. Announcements use a reading column with author, timestamp and audience metadata. The shared Event cards show schedule, venue, admission and status. Use authenticated Event photos where available and decorative vector art for the fallback. Keep searchable period and sort controls compact, with a 16px collapsed search glyph and larger touch targets on smaller screens.

Event Details places the Event title and schedule before the registration panel on phones, with the gallery below. On wider screens the gallery sits beside the Event identity. Gallery arrows support touch and keyboard interaction, and position indicators announce the current photo. Keep one primary registration action and use an amber hold notice for frozen Events. My Events aligns date, time, venue and admission across each row of cards and retains separate Event, registration and attendance information. Upcoming discovery suppresses the redundant Upcoming badge and retains specific operational states. The active-only club directory omits the Active badge. In the four-category invitation inbox, put Refresh alongside the tabs and show short Accept and Decline labels with descriptive accessible names.

The [isolated Activity preview](http://localhost:5188/?view=clubs&surface=activity) also supports `announcements`, `event-detail`, `club-events`, `frozen-event`, `events`, `updates`, `event-invitations`, `paid-event`, `closed-event`, `cancelled-event` and `completed-event`. Add `scenario=empty`, `scenario=loading` or `scenario=error` to the Activity preview to review result states. Preview records and media are fictional.

### Academic Forums

The isolated Academic Forums design pairs a compact Midnight Blue header with a full-width question feed. The toolbar uses the shared icon-only search toggle, native module, course and status filters, and sorting. A linked module code on each card takes students to matching questions. Cards show module context, question excerpts, initials, Malaysia-local publication dates and reply counts. Archived questions carry an explicit status.

The reading layout puts question context above a chronological thread within each reply branch. Indentation is capped at 48px on desktop and 16px at 768px or narrower. Parent links and contextual composers preserve the relationship when indentation reaches its cap. My Questions and My Replies reuse the same display conventions, and reply links focus the exact response.

Ask Question uses student-entered title, module code, course or module name, and description. Native suggestions reuse synthetic module values. The form accepts new values and normalizes module codes. Validation focuses the first invalid field and a failed save retains the draft. The administrator preview uses the shared confirmation dialog to collect an archive reason and displays the moderation record in the archived detail view.

Run npm run dev:components and open the [Academic Forums preview](http://localhost:5188/?view=forums). See [Academic Forums requirements](academic-forums-requirements.md) for preview routes, behavior, and future backend scope.

### Messaging

Messaging uses the Midnight Blue editorial banner, compact search and a split desktop workspace. Mobile conversation screens replace the inbox and provide a clear return control. Use spacing, typography and contrasting surfaces to separate the inbox, header, messages and composer. Keep dividers only where needed to communicate a boundary. Incoming and outgoing bubbles use distinct surfaces, and official university and club group identities use labeled icon treatments.

A listing-bound thread retains the compact image and status context. Messages retain timestamps, sender-only sent status, reply context and a secondary three-dot action menu. Composer attachments use a removable preview. A read-only explanation replaces the composer when current eligibility is lost. See the [Messaging requirements](messaging-requirements.md) for the isolated student and administrator workflows and future implementation scope.

### Club Management workspace

The Leader and Officer workspace shares the application header and account menu. Place the club selector and permission-dependent destinations on a dedicated rail. Move that rail into a dialog on mobile and restore focus on Escape. Keep overview metrics in a four-column desktop grid and a two-column mobile grid. Reserve the strongest action style for the first available primary shortcut and use small rows for attention items.

Use the operational forms and confirms inside the workspace. Use compact role-grouped directories, Event and post lists, and section-level heading hierarchy. Leave unsupported or preview-only features explicitly labeled in the isolated design. See the [management workspace audit](club-management-workspace.md) for capability and permission boundaries.

Use native 16px checkbox artwork within a compact label row. On mobile the label provides a 44px interaction area. Group Event permission flags by planning, participants and invitations, and operations. Read-only dependency states retain visible labels. Keep search for confirmed roster management inside its list. Attendance and walk-in lookup use distinct authorized queries with shared visual controls, selectable result rows and explicit status.

### CampusLink brand identity

Open Curve is the production wordmark and favicon from Stage 12B. Use `CampusBrand` for the named logo and `CampusMark` for decorative contexts such as route loading. The mark and administrator shield remain independent. The existing semantic tokens continue to govern application controls and states. Alternate concepts remain in the isolated Stage 12A showcase. [Brand specifications and usage](campuslink-branding.md)

Use compact content-width lifecycle badges, with separate registration and review status text. For access failures, pair a shared result state with a descriptive recovery link or recheck action. Secondary administrator record actions use the shared context menu. Preserve complete keyboard focus and mobile touch targets even when dense workspaces use less visual padding.

### University Administration

Use the shared application header with an administrator shield tied to verified administrator access. The desktop rail collapses, while the mobile dialog closes on navigation and returns focus on Escape. Group the existing Event workflows under one destination and keep operational links and synthetic preview entries distinct. Use a compact task overview and show a total only when the authorized read returns its complete result. Use record-level statuses and preserve the exact values, confirmation requirements and decision histories in existing forms. See the [administrator inventory](administrator-workspace.md).
