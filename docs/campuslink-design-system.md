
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

The isolated Academic Forums design uses a short Midnight Blue header with an original open-book illustration. A category rail sits beside dense discussion cards on desktop. Tablets and phones move categories into a native select alongside the 16px icon-only collapsed search and sorting. Controls use 32px desktop surfaces and 44px touch targets. Cards show the title, category, question or discussion type, excerpt, initials, author, Malaysia-local date and reply count.

Thread details use a single reading column. A heading and author context lead into the question or discussion body. Answers have a sage accent and explicit label. Secondary replies remain independently labeled. The composer offers a reply-type control for questions and gives validation feedback close to the field. Create Discussion uses a title, category, type and content with a clear return action and focus on the first invalid field. My activity separates a student's discussions and replies, and selecting a reply takes focus to its position in the thread.

Run npm run dev:components and open the [Academic Forums preview](http://localhost:5188/?view=forums). Set the surface query parameter to details, new, activity or replies to open another screen. The empty, loading and error fixtures are available on discovery. Open the new surface with fixture=submit-error to exercise a failed first submission. The design uses synthetic in-memory state that resets on reload. The verified-student production page remains a Coming soon placeholder.
