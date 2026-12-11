# Attendance roster contract proposal

## What the existing reads support

| Read | Supports | Limit |
| --- | --- | --- |
| `get_club_event_execution` | Aggregate counts, operational state and permission hints | No participant rows. Walk-in totals are available to Leaders. Confirmed registrations already include confirmed walk-ins. The historical count uses the latest recorded outcome for each registration, so corrected check-ins may be excluded. |
| `search_club_event_execution_people` | Authorized name or exact Student ID lookup, registration identifier and current check-in flag | Requires a search term and stops at 20 matches. Returns no cursor, check-in timestamp, or registration classification. |
| `get_club_event_execution_history` | Paginated check-in and correction activity, times and recorded names | An activity log. It can contain repeated actions and does not include participants with no activity. Leaders can also see operational activity. |
| `get_club_event_participants` | Paginated confirmed registrations | Requires separate participant-management authority and carries no attendance state. |

The Attendance destination provides the summary, existing participant lookup and authorized activity history. It cannot provide a complete roster or accurate roster filters through these reads. Cancelled Events retain their existing confirmed participation view and any accessible activity history.

## Minimal additional read, pending approval

Add an authenticated, read-only `get_club_event_attendance_roster` scoped to a single Event. Authorize verified users through the existing attendance permission helper for that Event's club, including the current Leader where the helper grants access. Apply authorization before querying registrations or attendance data. Preserve separate lifecycle and write checks, with no extra access for other Officers, students, or administrators.

Inputs would include an Event ID, optional name or exact Student ID search, an all/checked-in/no-current-check-in filter, a bounded page size, and a stable cursor. Filter before paginating. Read from the Event's confirmed registrations or authorized cancellation snapshot and join the latest attendance audit by registration ID. Return only a registration key, recorded student name, confirmed-registration or confirmed-walk-in classification where known, current check-in state and effective check-in time when available. Keep Student ID as an exact-match input under existing lookup authorization. A missing or untracked check-in must remain distinct from an absence. Where a historical snapshot cannot reliably associate attendance with a registration, retain the activity separately.

Before deployment, verify pagination and corrections, historical and partial records, cross-club denial, membership expiry, dismissal and permission revocation. Existing check-in, correction, walk-in and lifecycle writes would remain in use. This proposal has no migration or hosted changes.
