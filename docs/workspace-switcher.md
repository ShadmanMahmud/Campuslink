# Student and Administrator workspaces

The primary layout uses the existing `get_my_clubs_admin_status()` RPC. Its
private helper checks verified Taylor's student eligibility and membership in
`campuslink_private.platform_administrators`, independently of Club roles. All
existing administrator component guards, write checks and Supabase permissions
remain in place. Mode selection does not change an Auth role or database row.

## Routing and preference

- Student Mode keeps existing student destinations, including My Events and
  Invitations through Clubs & Societies. No admin link is added to student menus.
- Only verified backend-authorized administrators see both selector options.
- Switching to Administrator Mode opens `/clubs/admin` (Administration Overview).
- `/clubs/admin/clubs` reuses the existing club application and management
  component. Its approval, status, leadership and history controls are preserved.
- Event reviews, inspection, venues, lifecycle and announcement routes are
  unchanged. Administrator navigation appears once, in the application header.
- The header contains one workspace selector and five administration links.
  There is no separate mode-return button or duplicate overview navigation/cards.
  The overview remains available at `/clubs/admin` and through the wordmark.
- Switching back to Student Mode opens `/`. Explicit deep links and browser
  history determine the visible workspace after authorization verification.
- Preference is stored under `campuslink.workspace.v1.<authenticated user ID>`.
  It contains only `student` or `administrator`, never credentials or permissions.
- A remembered admin preference can restore the workspace only when entering
  `/`, after a successful fresh backend check. Explicit student deep links win.
- Logout clears the preference for that account. Account changes reset the
  layout state and abort previous reads. Storage failures safely disable memory.

## Access changes

Eligibility is rechecked on route/authentication changes, focus and the existing
60-second UI refresh. Administrator content/navigation is withheld during checks
and removed on denial or error. This UI refresh is not a lifecycle scheduler.
Existing administrator readers' access-loss signal closes the workspace and
requires explicit rechecking. A latch prevents inaccessible records from causing
endless remount/recheck loops. A preference or navigation action never bypasses
these checks. Backend RPCs remain authoritative between refreshes.

## Verification

`tests/workspace.test.mjs` mounts the actual App, workspace layout and Clubs routes
with mocked backend responses and lightweight feature panels. It covers modes,
deep links, history, preference isolation/forgery, denied/failed checks, delayed
responses, logout, account changes, revocation and storage failure. Existing
frontend suites separately exercise the administrative feature components.
These tests do not establish live Supabase integration or visual mobile QA.

Manual browser checks:

1. Administrator: switch Student → Administrator → Student without logout;
   refresh and use Back/Forward on each admin page. Check the active navigation.
2. Open Club Applications & Management and verify existing application, status
   and leadership controls. Check Event reviews, venues and moderation pages.
3. Ordinary student: verify no Administrator option or navigation appears, even
   after setting a forged local preference or opening an admin URL directly.
4. Logout/login as another account and confirm no prior protected content appears.
   Using an approved test environment, verify revoked privileges close the UI.
5. Check the native selector with keyboard and narrow/mobile
   viewports. Verify Marketplace, Campus Activity, Profile, My Events and
   Invitations retain their original behavior.

No SQL migrations, permissions, deployment or authentication-account changes
are required by this frontend change.
