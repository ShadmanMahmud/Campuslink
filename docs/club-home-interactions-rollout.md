# Club Home interactions, Event photos and venue requests

All changes are local. No hosted SQL, authenticated hosted testing, deployment or commit was performed.

## Backend inventory and implementation

The existing post system has RPC-only likes and soft-deleted flat comments. Phase 6 audience helpers hide archived announcements and inactive-club posts. Post images use a private bucket, authenticated Blob downloads and immutable upload paths. The hosted authenticated download requires both `object.get_authenticated_info` and `object.get_authenticated` operations.

Event arrangements use Leader-authorized drafts, optimistic plan versions, immutable submitted revisions and administrator reviews. Effective on-campus reservations reference an approved revision's exact venue/time tuple. The exclusion constraint controls CampusLink overlaps; external university availability is separately verified.

The new migrations preserve these boundaries:

1. `20261127000100_club_announcement_interactions.sql`: comments-enabled flag, one-level reply FK, private dislikes table, explicit reaction setter, interaction/thread readers, and atomic announcement writes with image/comment settings. `like_club_post` additionally clears dislikes. A comment INSERT trigger protects legacy clients as well as replies. Existing comments survive disabling and visibility cannot broaden after comments exist. Table grants remain RPC-only. Only `get_club_post_interactions` and the thread reader expose additional engagement data after the existing audience check.
2. `20261127000200_club_event_venue_requests.sql`: optional requested venue text in drafts/revisions, narrowly replaced location constraints, a new draft save RPC, an amended snapshot helper and submission RPC, and a review queue supporting unresolved requests. `review_club_event_venue_request` resolves approval to a **new** immutable revision with the registered venue ID, then delegates the actual review/publication to the existing RPC. Both the request and resolved revision receive immutable review records. Capacity, enabled venue, active club, leadership revision, external verification, booking conflicts and transaction rollback remain enforced. Rejection/change requests continue through the original review logic. Requested text is never itself a reservation.
3. `20261127000300_club_event_photos.sql`: private `club-event-images` bucket, staged image metadata, up to five draft image IDs, immutable revision/image relationships, revision snapshot trigger, authenticated operation-scoped policies, image reservation/read/cleanup RPCs and a combined arrangement/media save RPC. The first photo is the cover. No permanent public URLs, list access, signing access, replacement permission or anonymous access is granted. Guards are neutral for other buckets.

New read flags are presentation hints; every write independently checks permissions under locks. All new definer functions use an empty fixed search path and authenticated-only execution. Trigger helpers are not callable by browser roles. Apply as the same trusted project owner as previous migrations.

## Photos and immutable history

Initial draft photo additions/removals become effective only with the published immutable arrangement revision. An unresolved venue's resolution revision keeps the submitted photo snapshot. Published Event photo replacement uses `revise_published_club_event_media`, which passes a protected transaction-local photo intent into the existing Phase 5 revision workflow. On-campus photo-only revisions still require university approval; off-campus changes follow the existing direct-activation rules. Until approval, participants retain the old effective photos. Ordinary revisions without photo changes inherit their base-revision photos. No published schedule or approval can be changed through an upload RPC. Free-text venue resolution is for initial publication; published rescheduling retains the existing registered-venue approval workflow.

Private draft photos are visible only to the verified current active-club Leader and administrators. Published image access requires current audience/organizer authority and a noncancelled effective Event in an active club; essential-only participation history is not sufficient. Storage rechecks authorization on each authenticated download. Previously downloaded bytes cannot be remotely revoked. The app releases Blob URLs and revalidates on focus/periodic refresh; server revocation cannot recall screenshots or files already saved by a user.

Cleanup tombstones unused images under club → plan locks before Storage permits deletion. A tombstoned upload cannot be attached or uploaded again. This avoids attachment/deletion races and makes failed/abandoned uploads recoverable. Saving retries cleanup; the photo editor also has an explicit cleanup button. Historical revision images are intentionally retained. There is no scheduler, automatic retention worker or unbounded cleanup loop; inactive former uploaders can reclaim their own unused files using the authenticated cleanup RPC. Metadata remains for identity/history.

## Frontend behavior before migrations

- Create Event/Propose Event links use the existing secure proposal-role read, independent of membership management permissions.
- Inline Like and flat comments work with the existing backend.
- Missing new interaction RPCs disable Dislike and reply/comment-setting controls and display a database-update explanation. Counts are never invented.
- Missing media support leaves text-only arrangements usable and explains why uploads are unavailable.
- Missing venue-request support preserves the registered-venue workflow. No arbitrary text is sent as a venue ID.
- Only successful feature checks enable new writes. No automatic write retry is performed.

## Deployment order (manual)

1. Independently review all three complete SQL files and the local regression fixtures.
2. Back up and apply migration 001 manually; verify the new authenticated RPCs and legacy post/image writes.
3. Apply migration 002 manually. Review the constraint replacement and unresolved-to-resolved revision path. Verify queue, request save and administrator resolution functions.
4. Apply migration 003 manually **after 002**. Verify bucket MIME/size/private settings and all operation guards. Confirm the real hosted Storage request operations match the tested authenticated allowlist.
5. Let PostgREST reload its schema cache, then load the local frontend against an approved test project. No automatic schema-cache or SQL requests are made by the app.
6. Browser-test each role and workflow below before a separate, explicitly authorized deployment.

Do not deploy older admin clients expecting every review-queue venue ID to be non-null once unresolved venue requests are enabled. The updated validators explicitly allow null venue IDs and preserve optional requested text. Existing registered-venue Events and old RPC signatures remain valid.

## RPC integration

Existing RPCs reused: `get_club_event_proposals`, `get_club_post`, `get_club_post_actions`, `like_club_post`, `unlike_club_post`, `get_club_post_comments`, `get_club_comment_actions`, `comment_on_club_post`, `delete_club_post_comment`, all existing post-image staging/save/cleanup RPCs, arrangement/submission/review reads, venue administration and the original arrangement review/publication RPCs.

New announcement RPCs: `get_club_announcement_features`, `get_club_post_interactions`, `set_club_post_reaction`, `get_club_post_thread`, `reply_to_club_post_comment`, `set_club_post_commenting`, `create_club_announcement`, `edit_club_announcement`.

New Event RPCs: `get_club_event_venue_request_features`, `save_club_event_arrangements_request`, `review_club_event_venue_request`, `get_club_event_media_features`, `reserve_club_event_image`, `save_club_event_draft_photos`, `save_club_event_arrangements_media`, `get_club_event_images`, `get_club_event_image_cleanup`, `revise_published_club_event_media`, plus boolean Storage helper `club_event_image_access`.

## Local verification and manual checklist

Final local results: build passed; lint passed without warnings; all 23 frontend tests passed. Migration replay, new regressions and the relevant existing post-image, proposal, arrangements, lifecycle, moderation and frontend-read SQL suites passed after the new migrations in both default and preinstalled-public `btree_gist` configurations. These are local PostgreSQL/WASM results, not hosted Supabase or browser results. Operation-scoped Storage SELECT policies were exercised under the authenticated database role for authenticated GET metadata/content, signing denial and listing denial.

Run `npm run build`, `npm run lint`, `npm run test:frontend`. The new mounted frontend tests use mocked RPCs/Storage and prove no hosted behavior.

Run disposable PostgreSQL/WASM tests, without hosted credentials:

```powershell
node supabase/tests/run_club_home.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs
node supabase/tests/run_club_home.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs public
```

The runner includes the preexisting staged compatibility suites and new Club Home SQL regressions. PGlite serializes requests: true independent-session races and hosted Storage must be checked separately.

Manual multi-account tests:

- Leader sees Create Event; eligible Officer sees Propose Event; ordinary member and vacant-club Officer do not get new-plan controls.
- Inline Like/Dislike toggle and switch, comments/replies paginate, only authorized comment deletion appears, and uncertain responses require checking state before retrying.
- Disabled comments retain existing discussions but reject comments/replies through both old and new direct RPCs. Reactions still work. Officer cannot change another author's settings.
- Archived/private/inactive-club announcements and images disappear on refresh and account switching. Unrelated members cannot use reaction/thread RPCs to discover content.
- Draft photo selection, removal, replacement, cover ordering, file signature/size validation, failed uploads and cleanup retries work on desktop/mobile. Inspect actual authenticated downloads; signed/list/public endpoints must fail.
- Save LT21 without an inventory ID, submit, inspect requested text as administrator, create a venue if needed, resolve and acknowledge external availability. Capacity/conflict failure must leave the original request undecided and publish nothing.
- Reject/request changes, revise and resubmit; check original immutable revisions and existing registered-venue Events.
- Verify published cards, My Events and details show only effective-authorized photos; cancellation, club suspension, membership/officer loss and account switching revoke future downloads.
- Check old proposal, review, participation, announcement, Profile and Marketplace workflows. No payment handling was introduced.

## Changed-file manifest

Frontend components and styling:

- `src/clubs/ClubHomeEventActions.tsx` (new)
- `src/clubs/ClubStudentPages.tsx`
- `src/clubs/AnnouncementInteractions.tsx` (new)
- `src/clubs/PostCard.tsx`
- `src/clubs/ClubPosts.tsx`
- `src/clubs/PostEditor.tsx`
- `src/clubs/postImagesApi.ts`
- `src/clubs/posts.css`
- `src/clubs/events/EventPhotos.tsx` (new)
- `src/clubs/events/eventPhotosApi.ts` (new)
- `src/clubs/events/EventArrangements.tsx`
- `src/clubs/events/ArrangementForm.tsx`
- `src/clubs/events/arrangementPresentation.ts`
- `src/clubs/events/eventTypes.ts`
- `src/clubs/events/eventArrangementsApi.ts`
- `src/clubs/events/EventLifecyclePage.tsx`
- `src/clubs/events/eventLifecycleApi.ts`
- `src/clubs/events/AdminEventReviews.tsx`
- `src/clubs/events/AdminEventReviewForm.tsx`
- `src/clubs/events/EventDiscoveryPage.tsx`
- `src/clubs/events/EventDetailsPage.tsx`
- `src/clubs/events/StudentEventLists.tsx`
- `src/clubs/events/events.css`

Frontend tests/configuration:

- `tests/club-home-interactions.test.mjs` (new)
- `tests/posts.test.mjs` (card-import test harness updated for the new child component)
- `tests/club-activity-navigation.test.mjs` (new secure role-read dependency mocked)
- `tests/event-arrangements.test.mjs` and `tests/event-lifecycle.test.mjs` (explicit missing-RPC fixtures retain old-deployment coverage)
- `tests/admin-moderation.test.mjs` (new comment-setting read follows the same mocked audience gate)
- `package.json` (new test added to the existing frontend command)

SQL tests and documentation:

- `supabase/tests/club_home_interactions.sql` (new)
- `supabase/tests/run_club_home.cjs` (new; existing runners unchanged)
- This document, plus the three new migrations listed above.
