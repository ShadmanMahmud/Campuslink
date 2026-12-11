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

1. Obtain separate approval for hosted deployment. Check that the target already has the Event execution migration `20261204000300_club_event_execution.sql` and the confirmed cancellation cohort. Run [the existing execution verification](../supabase/diagnostics/verify_club_event_execution.sql) and confirm all checks pass. The photo and identity migrations are independent.
2. Apply [the attendance roster migration](../supabase/migrations/20261211000100_club_event_attendance_roster.sql) in a reviewed maintenance window. It adds one function and three indexes in one transaction. Index creation takes a write lock on each indexed table. Retain the migration as applied in the project’s migration history.
3. Run [the roster verification](../supabase/diagnostics/verify_club_event_attendance_roster.sql) and check that all three metadata checks pass. After the API schema cache has reloaded, verify the Attendance tab with authorized synthetic test accounts and a disposable Event. Confirm access before and after revocation, and validate ongoing check-in alongside frozen, completed and cancelled read-only views.
4. If rollback is required, remove the new function by its full signature `public.get_club_event_attendance_roster(uuid,text,boolean,text,uuid,integer)` and remove the three indexes named in the migration with a separately reviewed rollback migration. The UI falls back when the API reports the function missing. Attendance writes and historical records are unaffected by removing this read.

The [local SQL regression](../supabase/tests/club_event_attendance_roster.sql) runs through the disposable Club Home runner, with the dashboard, administration, integrity, cancellation-request, cancellation-lifecycle and Event-execution suites enabled. Hosted API behavior was outside the local run.
