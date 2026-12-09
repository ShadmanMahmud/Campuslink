# Campus Activity and announcement UI refinement

Implemented locally. No hosted SQL, deployment, commit, production account or live Supabase mutation was used.

## Scope and behavior

- /events: compact Browse/Sort controls, collapsed search with autofocus, active-filter indication, clear/close/Escape support, icon refresh and useful-only arrow pagination. Server-side discovery search/filter/sort and one-row lookahead paging are unchanged.
- /events/announcements: centered compact cards with linked club identity, muted author/date, linked title, bounded body preview, existing images, inline Like/Dislike/counts, a one-line expanding comment composer and permission-based post options. No redundant Open post link or feed comment-thread fetch.
- /clubs/:clubId/posts/:postId: compact identity/content header, icon reload, accessible More options disclosure for existing Edit/Delete actions, reaction row, compact composer and naturally grouped comments/replies. Authorized comment deletion uses a small trash icon and confirmation. Pagination appears only when a previous or next page is useful.
- Lucide icons have accessible labels/tooltips, visible focus states and disabled states. Desktop icon controls are 34px; mobile touch controls are 44px. CSS is scoped to the activity/post surfaces, preserving editorial link underlines and unrelated application styling.
- Search close/Escape does not erase the active query. Opening search restores its value. Clear search and Clear filters remain explicit actions. Empty first pages do not render unusable pagination; later empty pages retain a way back.
- Post title and club links remain native links. Reaction/comment/menu clicks do not trigger post navigation. Post menus are keyboard operable and close on Escape/focus exit. Comment links focus the full discussion.

## Backend reuse and limitations

Dislikes ARE already supported by the installed announcement-interactions migration: get_club_post_interactions, set_club_post_reaction, get_club_post_thread and reply_to_club_post_comment. The frontend uses these exact RPCs. A missing interactions RPC falls back to existing Like/comment reads and hides unsupported Dislike/reply controls. No RPC or migration was invented.

The global get_public_club_posts RPC has no title-search/filter/sort parameters. The global Announcements toolbar therefore exposes Refresh only; it does not search an incomplete loaded page or pretend to have server-side search. Existing club-scoped title/author/sort filtering remains intact through search_club_posts_feed. A future global-search requirement would need a separately reviewed additive backend read capability; none was created here.

Existing post action RPCs supply edit/delete capabilities. The feed batches action reads once per page, while each interaction panel reads authoritative counts/permissions once. Comments are not fetched until the full discussion is opened. Writes recheck engagement/settings and use existing backend authorization. Edit/delete and image-cleanup paths are preserved.

## Privacy and safe mutations

- Verified-student route guards and account-keyed parent trees remain unchanged.
- Private post bodies/images/comments disappear after confirmed read loss or moderation invalidation. Moderation invalidation explicitly changes the retained-response scope; successful ordinary refreshes retain cards and typed drafts.
- Failed comment sends retain typed text and block unsafe automatic retries until explicit current-state reload. Single-flight locks prevent duplicate reaction/comment submissions.
- Interaction/comment mutations use abort signals on unmount; aborted permission reads cannot continue into a write after the account/route has changed.
- The confirmed-access-loss notification is guarded against repeatedly refreshing itself.
- Images continue to use the existing private authenticated download component and object-URL cleanup. No Storage or RLS changes were made.

## Changed files

- package.json (Lucide dependency and new test entry)
- package-lock.json
- src/clubs/ActivityControls.tsx (new)
- src/clubs/activity.css (new)
- src/clubs/PostOptions.tsx (new)
- src/clubs/AnnouncementInteractions.tsx
- src/clubs/ClubPosts.tsx
- src/clubs/PostCard.tsx
- src/clubs/posts.css
- src/clubs/usePostRefresh.ts
- src/clubs/events/EventDiscoveryPage.tsx
- tests/activity-ui.test.mjs (new)
- tests/posts.test.mjs
- tests/student-events.test.mjs
- tests/club-home-interactions.test.mjs
- tests/event-routes.test.mjs
- tests/admin-moderation.test.mjs
- docs/campus-activity-ui-refinement.md (this report)

## Validation

- npm run build: PASS.
- npm run lint: PASS, no warnings in the final run.
- npm run test:frontend: PASS, all 33 tests.
- Focused activity/post/moderation regressions rerun after final refinements.
- Coverage includes collapsed search/focus/Escape/filter retention; server-side discovery filters/paging; native links; real existing reaction RPC contracts; switching/toggling reactions; inline comment counts and no navigation; draft retention across failure/focus refresh; read-only controls; menus/ownership; delete confirmation; reply access; missing RPC behavior; hidden content and image URL clearing; existing editing/image upload and Event/administrator regressions.

Visual checks used a temporary isolated Edge preview with real components/styles and hard-coded disposable mock data. No authentication or Supabase connection was present. Reviewed the Event discovery page, announcement feed, expanded search, full post discussion and More options menu at desktop and mobile sizes (including 390x844 and 1280x900). The browser viewport was reset and preview tab/server were closed. Temporary preview files were removed.

## Manual hosted browser checklist

1. Using an approved test account, verify /events search open/type/clear/close/Escape, filter combinations, refresh, empty state and both paging directions.
2. In /events/announcements, check native title/club links (including Ctrl/Command-click), Like/Dislike switching and removal, accurate counts and inline comment send without leaving the feed.
3. Verify comment failure preserves typed text and requires an explicit state check before retrying. Check commenting-disabled and read-only club states.
4. Confirm Leader/author Edit/Delete menu eligibility, former-author deletion rights and comment-owner/moderator trash controls on disposable posts. Keep destructive confirmations.
5. Verify private images, archived announcements and account/permission switching with actual Supabase. No hosted integration success is claimed by mocked tests or the offline visual preview.
6. Check long names/bodies/URLs, image lightbox, menu positioning, keyboard navigation and narrow screens on the actual deployment. No new backend rollout is required for this UI if the previously installed announcement RPCs are present.
