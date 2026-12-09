# Phase 6: University Administrator Moderation (backend only)

Complete SQL: `../migrations/20261126000500_university_administrator_moderation.sql`.
Apply manually as the project owner after Events Phases 1–5 and existing Club Posts
image/download migrations. This deliverable has not been applied to Supabase.
No scheduler, account changes, frontend, messaging or payments are included.

## Existing architecture and changes

Announcements are `club_posts`, independent from standalone `club_event_plans`,
immutable arrangement revisions and published `club_events`. Existing post,
comment, like, audit and image tables are RPC-only: RLS is enabled and browser
table privileges are revoked. Ordinary post reads previously passed an audience
helper that ignored club status; feed/search called that helper without checking
the individual post. Author-tools reads intentionally returned generic post
metadata after audience loss. Those paths needed explicit moderation filtering.

The migration adds `club_posts.is_archived` (false for every existing post) and
the RLS-enabled, RPC-only `club_post_moderation_history`. Each archive/unarchive
requires a meaningful reason, exact optimistic version, current verified existing
platform administrator, and club -> post locks. Authorization is rechecked after
locks. The moderation row includes actor UUID/name snapshot, action, reason,
previous/new versions and timestamp. It has no Auth FK, preserving accountability
after account deletion. UPDATE/DELETE are rejected by an immutable-history
trigger. State/version and audit insert are one transaction; failure rolls back
everything. Deleted posts remain deleted and cannot be restored by unarchiving.

Regular post reads require an active club, nondeleted/nonarchived post, and the
original audience rules. Administrators do not bypass those audience checks in
normal student RPCs; inspection uses dedicated administrator RPCs. Normal writes
reject archived posts and inactive clubs, including author deletion, unlike and
comment deletion paths that previously permitted actions after access loss.
Original-author deletion still works after role/audience loss for unarchived
posts in active clubs. No private title leaks through the authored-posts fallback.

Unarchiving changes neither visibility nor content and cannot reactivate a club.
An unarchived Officer-only post remains Officer-only; an inactive club remains
hidden until reactivated. Existing likes/comments/audit/image metadata are retained.

## New public RPCs

Every new RPC requires `is_platform_administrator()`, which already checks the
current authenticated account's verified Taylor's email and private administrator
assignment. EXECUTE is authenticated-only; the database helper enforces actual
authorization. PUBLIC/anon/service_role EXECUTE is revoked. Every function uses
SECURITY DEFINER with an empty fixed search path. New private helpers have no
API-role EXECUTE. No new role assignment or membership bypass exists.

- `moderate_club_post(p_post_id, p_expected_version, p_archive, p_reason)`:
  archive/unarchive; returns post ID, current archive flag and new version.
- `get_admin_club_posts(p_club_id=null, p_state='all', p_search='', p_limit=20,
  p_offset=0)`: cross-club announcement queue; literal case-insensitive title
  substring, all/archived/unarchived/deleted state; no bodies in queue rows.
- `get_admin_club_post(p_post_id)`: announcement detail, author display snapshot,
  original audience, club/status/version, reaction totals and attached image paths.
- `get_admin_club_post_comments(p_post_id, p_limit=20, p_offset=0)`:
  comments including soft-deleted history, display names and timestamps.
- `get_club_post_moderation_history(p_post_id, p_limit=20, p_offset=0)`:
  immutable moderation decisions/reasons and administrator display snapshot.
- `get_admin_club_events(p_club_id=null, p_status=null, p_search='', p_limit=20,
  p_offset=0)`: plans plus published Events, including private proposals, drafts,
  submitted arrangements and terminal/frozen states. Effective status uses the
  existing database-time Phase 5 helper; reads do not mutate lifecycle state.
- `get_admin_club_event_plan(p_plan_id)`: concept/decision/origin, current draft
  and published Event state; no participant or invitation records.
- `get_admin_club_event_revisions(p_plan_id, p_limit=20, p_offset=0)`:
  immutable historical arrangements, exact review, effective flag and booking
  summary. Revision history is paginated separately from the plan queue.
- `get_admin_club_event_audit(p_plan_id, p_limit=20, p_offset=0)`:
  action, actor display snapshot/system flag, reason, timestamp. Raw before/after
  payloads are excluded because they can contain participant/account identifiers.

Pages are limited to 1–50 rows, offset 0–1,000,000 with deterministic timestamp/ID
ordering. Search is applied before pagination. Queue searches are literal partial
matches, not SQL wildcard matching. Detail reads return one object; attached
images follow the existing five-image limit. Actor account IDs are not projected;
internal post/plan/Event/venue/revision IDs are retained for secure operations.
Image object paths necessarily remain internal download locators.

## Existing functions deliberately replaced

The migration contains explicit CREATE OR REPLACE definitions; no dynamic source
rewriting occurs at deployment. Signatures, ownership, ACLs and security modes are
retained, verified by the runner:

1. `has_club_management_permission`: allow only post_public/post_club/post_officers
   during a vacancy for still-eligible accepted Officers. Existing code required
   a nonnull Leader even for posting; this corrects the mismatch with the current
   requirement. Manage Members/Invitations retain their old vacancy restrictions.
   Administrator status is not consulted and does not grant any club permission.
2. `can_read_club_post_audience`: requires active club; keeps audience rules.
3. `can_read_club_post`: adds the archive boundary.
4. `can_engage_club_post`: adds archive denial; previous Officer-only engagement
   vacancy restrictions remain unchanged (publishing is the narrow exception).
5. `lock_club_post`: blocks ordinary mutations of archived/inactive announcements.
6. `read_club_posts`: uses the post-level helper, closing feed/detail bypasses.
7. `search_club_posts_feed`: uses the same helper before filtering/pagination.
8. `get_my_club_authored_posts`: omits archived/inactive posts entirely, retaining
   generic prior-author metadata only for otherwise eligible active posts.
9. `get_my_club_post_tools`: inactive false; authored-post eligibility ignores
   archived posts. Current active Leaders/Officers still have their publishing tools.
10. `club_post_image_access`: adds administrator-only attached-image inspection
    in its read branch; ordinary users use the full current post boundary.
    Upload/deletion/cleanup predicates are unchanged.

All other function definitions and RLS policies are fingerprint-checked unchanged.
Events authorization helpers and Phase 1–5 public RPCs are not modified.

## Storage and privacy

Existing private bucket policies still permit only authenticated info/download
operations for reads. Listing, signed/public downloads, replacement, and unrelated
bucket permissions are unchanged. Administrators obtain image locators from the
new detail read, then use authenticated Storage downloads; their administrative
status must still be valid. Ordinary author/member/Leader reads are denied after
post archival or club inactivation. Cleanup of already-detached/deleted objects
remains available under existing ownership rules; this does not grant GET access.

Cached/downloaded image bytes and content already delivered before moderation
cannot be recalled. Fresh requests enforce current rules; in-flight requests may
finish under their original database snapshot. No signed URLs are introduced.
Current UI object URLs and cached post content will need refresh/invalidation on
navigation/focus and moderation updates in a later frontend phase.

## Regression validation

Run locally only:

```powershell
node supabase/tests/run_club_events.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs
node supabase/tests/run_club_events.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs public
```

The runner replays existing migrations and tests before the upgrade, then applies
Phase 6, verifies unchanged unrelated functions/policies and existing function
owners/ACLs/security modes, and reruns compatible image/Events suites plus
`university_moderation.sql`. Legacy Posts/Officer suites intentionally assert
superseded inactive-club reads and vacancy-posting denial, so they run before
Phase 6; the new suite tests the changed requirements after upgrade.

New coverage: every new RPC denied to Leaders, Officers, members, nonmembers and
unverified administrator; no admin club-role grants; private content inspection;
archive visibility across detail/feed/search/author tools/action flags/images/
comments/reactions; original Public/Club/Officer audience restoration; optimistic
version failures; late audit rollback; history immutability; administrator
revocation; image Storage RLS under authenticated info/get versus signed/list
operations; private concept/draft/submitted/historical/frozen/cancelled/completed
Events; pagination/filtering; suspended/archived clubs; vacancy publishing with
membership-management denial. Existing queued capacity/version tests also run.

PGlite is serialized and its minimal Auth/Storage fixtures emulate SQL policy
context, not hosted Storage HTTP. Native independent-session archive/edit/comment
and permission-revocation races, hosted Storage GETs, and PostgREST schema-cache
integration require staging tests. No live Supabase success is claimed.

## Deferred frontend and rollout work

After independent SQL review, manually apply this migration as project owner;
it includes schema-cache notification. No scheduler is required or installed.
Later frontend work needs administrator announcement/Event queues, separate
moderation detail/comment/history pages, archive/unarchive confirmation with
mandatory reasons and version conflict handling, private authenticated image
downloads, and current permission rechecks. Existing student screens should handle
empty/denied responses and discard cached hidden content. No event-editing powers,
membership permissions, student chat or payment processing are added here.
