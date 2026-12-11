# Attendance roster contract and deployment

## What the existing reads support

| Read | Supports | Limit |
| --- | --- | --- |
| `get_club_event_execution` | Aggregate counts, operational state and permission hints | No participant rows. Walk-in totals are available to Leaders. Confirmed registrations already include confirmed walk-ins. The historical count uses the latest recorded outcome for each registration, so corrected check-ins may be excluded. |
| `search_club_event_execution_people` | Authorized name or exact Student ID lookup, registration identifier and current check-in flag | Requires a search term and stops at 20 matches. Returns no cursor, check-in timestamp, or registration classification. |
| `get_club_event_execution_history` | Paginated check-in and correction activity, times and recorded names | An activity log. It can contain repeated actions and does not include participants with no activity. Leaders can also see operational activity. |
| `get_club_event_participants` | Paginated confirmed registrations | Requires separate participant-management authority and carries no attendance state. |

The Attendance tab loads the roster when the RPC is available. On a missing-function response it retains the existing lookup and activity history. Authorization errors hide roster results and receive no fallback. The UI uses “No current check-in” for registrations without an effective check-in.

## Read contract

The authenticated, read-only `get_club_event_attendance_roster` is scoped to one Event. It checks the existing attendance capability before reading any participant data. This includes verified Leaders and Officers with an accepted appointment, a current membership term and Manage Attendance for the active club. Propose Events is independent. The existing mutations continue to enforce their own lifecycle and authorization checks.

The read filters by recorded name or unique exact Student ID and caps each request at 50 rows. The UI requests 21 rows to show 20 with a next-page indicator. Registration UUID order provides a stable cursor independent of attendance changes. A roster page is a current read, so rows can move in or out of a filter as check-ins change. Finalized cancellations use only captured confirmed participants, excluding pending invitations. Before cancellation is finalized the roster uses the currently confirmed registrations. The latest check-in or correction determines the effective status. The RPC returns the registration key, recorded name, status, effective time and a walk-in flag. Student ID and student UUID stay server-side. Activity history remains a separate read.

## Deployment sequence

1. Open the target project SQL Editor as `postgres`. Run [the metadata preflight](../supabase/diagnostics/preflight_club_event_attendance_roster.sql). Require every row to say `PASS`. Then run [the existing execution verification](../supabase/diagnostics/verify_club_event_execution.sql) and require eight true rows. This verifies the execution install, including the attendance authorization helper and existing write privileges. Apply the roster after `20261204000300_club_event_execution.sql`. The photo and identity migrations are independent.
2. After explicit deployment approval, paste the entire [attendance roster migration](../supabase/migrations/20261211000100_club_event_attendance_roster.sql) into a fresh SQL Editor tab and run it once. It adds one function and three indexes in one transaction. Index creation blocks writes on the target tables, so use a maintenance window. Record version `20261211000100` in the project's migration tracking using its normal process.
3. Run [the roster verification](../supabase/diagnostics/verify_club_event_attendance_roster.sql) and check that all three metadata checks pass. After the API schema cache has reloaded, verify the Attendance tab with authorized synthetic test accounts and a disposable Event. Confirm access before and after revocation, and validate ongoing check-in alongside frozen, completed and cancelled read-only views.
4. If rollback is approved, run the following as one transaction. Reload the API schema cache and verify that the Attendance tab uses the existing lookup. Keep the rollback recorded in migration history.

```sql
BEGIN;
DROP FUNCTION public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer);
DROP INDEX public.club_event_confirmed_roster_page;
DROP INDEX public.club_event_cancelled_roster_page;
DROP INDEX campuslink_private.event_execution_walk_in_registration;
COMMIT;
```

The [local SQL regression](../supabase/tests/club_event_attendance_roster.sql) runs through the disposable Club Home runner, with the dashboard, administration, integrity, cancellation-request, cancellation-lifecycle and Event-execution suites enabled. Hosted API behavior was outside the local run.
