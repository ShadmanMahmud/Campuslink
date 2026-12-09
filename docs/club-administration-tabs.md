# Club Administration tabs and application-history dependency

`/clubs/admin/clubs` has one page heading, Club Administration, and three
URL-backed navigation tabs. The existing administrator workspace and its single
Club Applications & Management navigation entry remain unchanged.

- Default: Pending Applications, `?tab=pending-applications`.
- Existing directory/actions: Manage Clubs, `?tab=manage-clubs`.
- Application History, `?tab=application-history`: read-only reviewed applications.

Only the selected panel mounts. The pending queue retains its server pagination,
approval/rejection controls, refresh and withdrawal subscription. Manage Clubs
retains its existing RPCs, status eligibility, explanations, histories and
leadership nomination/acceptance workflow. The redundant top Manage Clubs anchor
and repeated directory heading were removed. No management permissions changed.

Refresh, Back/Forward and direct query links preserve the tab. Legacy
`/clubs/admin/clubs#manage-clubs` opens Manage Clubs; the older
`/clubs/admin#manage-clubs` redirects there after the existing administrator gate.
A valid explicit `tab` takes precedence over a legacy hash.

## History read integration

The project owner confirmed the secure history migration has been manually
applied. `ClubApplicationHistory.tsx` now uses it through
`clubApplicationHistoryApi.ts`; the prior placeholder is removed. It displays
original application details, applicant/reviewer names, submitted/reviewed dates,
decision/rejection reason and a link to the club's existing About page where
available. No private profile reads or direct table queries are introduced.

Search is debounced 275 ms. Decision and search filters are passed to Supabase
before pagination (20 visible records plus one lookahead). Filter changes reset
the page; counts are not invented. Backend order is preserved. Loading/error
states hide previous rows, and permission failures notify the existing admin
guard/workspace. Tab/account changes unmount protected history state. Refresh,
focus and the existing UI refresh interval revalidate the read. There are no
history mutation controls. Missing/schema-cache errors fail safely with no
profile-read fallback.

## Applied read dependency (project-owner confirmation)

`supabase/migrations/20261128000200_club_application_history_reads.sql`

Adds only a partial reviewed-date pagination index and:

```sql
public.get_admin_club_application_history(
  p_decision text default null, p_search text default '',
  p_limit integer default 20, p_offset integer default 0
)
```

Verified platform administrators only, using the existing private helper.
SECURITY DEFINER with empty fixed search_path, default function execution revoked
from PUBLIC/anon/authenticated/service_role, then granted to authenticated callers
with an internal administrator check. Apply as the same trusted project owner as
the existing migrations; do not transfer the function to an untrusted owner.

Returns application ID, original name/description, applicant name, submitted
date, approved/rejected decision, administrator name, review date, rejection
reason and optional linked club ID/current club name. It does not return profile
email, Student ID, course, applicant Auth ID or reviewer Auth ID. Profile policies
and application decisions stay unchanged. Names are available current profile
names, not historical snapshots; unavailable/deleted names use Name unavailable.
Original application text is distinct from a subsequently renamed linked club.

Filtering is server-side before LIMIT/OFFSET: approved/rejected/all reviewed,
literal case-insensitive partial search across original text and authorized
display names (160 characters maximum), limit 1–50, offset 0–1,000,000. Ordering
is reviewed_at DESC, application ID DESC. Pending/withdrawn applications are
excluded; student-dismissed reviewed applications remain in administrator history.
Existing unique keys keep the joins one row per application. Stable offset pages
can still move under concurrent new reviews; refreshing is required after writes.
The index may encounter lock_timeout on a busy database; the transaction safely
rolls back and can be reviewed/retried by the project owner.

No additional migration is needed for this integration. Codex did not execute
hosted SQL or modify the applied migration.

## Verification

`tests/club-administration.test.mjs` mounts the actual administration and directory
components with mocked APIs, exercising exclusive panels, decision controls,
status/leadership/history access, refresh, URL history and legacy links. Existing
workspace tests cover the administrator route and account boundary separately.
`tests/application-history.test.mjs` additionally covers the RPC contract,
approved/rejected rendering, display-name fallbacks, linked club, private-field
omission, server filters/search/pagination, read-only controls, refresh,
loading/empty/error states and authorization-loss clearing. Tests use mocks, not
authenticated live requests.

`supabase/tests/club_application_history_reads.sql` validates the proposed read
against disposable local fixtures: administrator/nonadministrator/unverified and
revoked access, private-field omission, names/fallback, original records, club
linkage, filters, pagination, newest-first ordering and no record mutation.

Local SQL command (both extension locations supported; never hosted):

```powershell
$env:CAMPUSLINK_TEST_CLUB_APPLICATION_HISTORY='1'
node supabase/tests/run_club_home.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs
node supabase/tests/run_club_home.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs public
```

Live administrator/ordinary-student browser checks and mobile visual QA remain
necessary. No live browser success is claimed by the mocked tests. No deployed
migrations, permissions or Pending Applications/Manage Clubs operations changed.
