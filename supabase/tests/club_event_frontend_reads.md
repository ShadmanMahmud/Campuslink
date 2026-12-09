# Frontend integration Stage 0: missing Event reads

Migration: `../migrations/20261126000600_club_event_frontend_reads.sql`.
Manual project-owner application after Events Phases 1–6. Unapplied locally;
no live Supabase SQL was executed. No frontend files or existing migration files
are modified. This migration creates four new read RPCs and two nonunique indexes;
it contains no production-row INSERT/UPDATE/DELETE and replaces no existing RPC,
helper, RLS policy, trigger, grant or mutation behavior.

## Contracts

### `discover_club_events`

```sql
public.discover_club_events(
  p_club_id uuid DEFAULT NULL, p_search text DEFAULT '',
  p_period text DEFAULT 'upcoming', p_sort text DEFAULT 'soonest',
  p_limit integer DEFAULT 20, p_offset integer DEFAULT 0
)
```

One RPC supports global discovery and optional club filtering. Returns table rows:
`event_id, club_id, club_name, title, starts_at, ends_at, campus_kind, location,
audience, registration_mode, fee_myr, capacity, occupied, available_places,
effective_status, server_now`.

Verified Taylor's students only, with no administrator audience bypass.
`p_period` is exactly `upcoming`, `started` or `completed`; `p_sort` is `soonest`
or `latest` by start date then Event ID in the same direction. Literal,
case-insensitive partial title search (max 160 characters, space-trimmed).
Audience filtering occurs in a materialized authorized set before pagination.
Public means all verified Taylor's students, not anonymous access. Club/Officer
audiences use existing current eligibility, including automatic Leader membership,
expiration and applicable rejoin restrictions. Historical registrants who lost
eligibility must use their existing essential/personal views, not discovery.

Only published Event records (including persisted completed records) are scanned;
unpublished concepts/drafts are never joined. Effective database-time state filters
out due cancellations and selects the requested lifecycle period even before
maintenance materializes completion. Frozen Events and inactive clubs are excluded.
Only effective arrangement fields are returned; private pending revisions and
descriptions are not exposed. Location uses the existing external location or
current venue display name, not private external availability notes.

`occupied` follows existing confirmed + effectively valid pending capacity rules;
`available_places` is remaining physical capacity, not permission to register.
Started/completed/invitation-only results may have spare places without allowing
open registration. The UI must consult Event capabilities. No total count or
restricted-feed metadata is returned. Pagination: limit 1–50, offset 0–1,000,000.

### `search_club_event_invite_candidates`

```sql
public.search_club_event_invite_candidates(
  p_event_id uuid, p_search text, p_mode text DEFAULT 'name',
  p_limit integer DEFAULT 10
)
```

Returns table rows: `student_uuid, display_name, ambiguous_name,
has_confirmed_registration, has_pending_invitation, can_invite`.

Requires current Event organizer role via Phase 4 `require_event_organizer`, an
active club, pre-start/unfrozen/effectively active Event and available capacity.
Full Events return `PT409`; unavailable organizer operations return the existing
safe authorization/state error. Basic Officers can search without membership
management permissions and during leadership vacancies, matching Event issuance.

Name mode: case-insensitive literal substring after 3–120 characters; Student ID
mode: exact 1–120 characters with surrounding whitespace removed and case folded.
Results are bounded 1–20, deterministically ordered by name and internal UUID.
No general student-list endpoint or UUID-search mode is introduced. Missing names
use `Name unavailable` when an exact Student ID resolves them. Duplicate display
names are flagged; the future UI should refine by exact Student ID rather than
displaying UUID suffixes. Email addresses and Student IDs are never returned.

Student ID ambiguity is checked across matching profiles BEFORE eligibility:
even an unverified/ineligible duplicate results in no selectable result. Missing,
ambiguous and ineligible matches all return an empty result, not private details.
Only currently audience-eligible verified accounts appear. Public Event eligibility
intentionally follows Phase 4: club-specific rejoin restrictions do not ban a
student from a Public Event; Club/Officer audience checks remain restrictive.

Confirmed or valid-pending conflicts are returned marked `can_invite=false`.
Expired/invalidated pending records do not count as valid reservations, and reads
never rewrite them. Existing Event issuance rechecks permissions, capacity and
participation under locks. This read does not add a self-invite prohibition that
the existing Event issuance RPC does not have.

### `get_club_event_capabilities`

```sql
public.get_club_event_capabilities(p_event_id uuid)
```

Returns JSON with Event ID/effective status/server timestamp, latest own
registration ID/status (confirmed first), confirmed registration ID if applicable,
valid own pending invitation ID/expiry/server-derived milliseconds remaining,
own Leader/organizer indicators and explicit boolean action flags:

- `can_register`, `can_respond`, `can_withdraw`, `can_invite`;
- `can_view_participants`, `can_view_invitations`, `can_manage_participants`;
- `can_cancel_invitations`, `can_edit_arrangements`, `can_cancel_event`.

Uses existing full/essential participation-read authorization; an unrelated
student cannot probe private Event IDs. Existing administrators and current
Leaders also retain their already-authorized lifecycle metadata inspection. This
endpoint does not return private content, other students' identities, or counts.
Administrator status alone grants no Event organizer or Leader action flags.

Flags match existing mutation preconditions, not hypothetical new powers.
`can_register` includes conversion of the caller's own valid reservation when
capacity is full. An invitation-only/paid Event never returns `can_register=true`.
Previously issued valid offers can be answered during suspension/freeze; own
confirmed registrations can be withdrawn before start, even after later audience
eligibility loss. Terminal/effectively cancelled Events deny participation actions.
Eligible Officers retain published-Event organization during leadership vacancies,
but cannot edit arrangements or cancel the Event. The Leader can cancel during
the started period until completion, matching Phase 5; arrangement edits remain
pre-start only. Frozen organizer invitation/participant mutations are disabled;
Leader arrangement proposals and whole-Event cancellation follow Phase 5 instead.

`can_cancel_invitations` indicates the organizer workflow is open, NOT permission
to cancel every invitation. Existing `get_club_event_invitations().can_cancel`
remains the per-row issuer/Leader decision. Similarly, participant removal uses
the existing per-row `can_remove` and mutation check. All values are snapshot UI
hints; writes remain authoritative and require refresh after races or errors.

### Focused action-flag comparison with Phases 4–5

| Flag | Exact existing rule represented |
| --- | --- |
| `can_register` | New confirmation via `register_for_club_event`: active club, effectively active pre-start Event, free/open mode, current audience eligibility, not already confirmed, and a free place OR the caller's own valid reserved offer. An existing confirmation can still receive the RPC's idempotent `already_confirmed` response when the flag is false. |
| `can_respond` | A valid own pending invitation according to `event_invitation_valid`; includes eligible acceptance/decline during freeze or suspension. Expired/closed/replayed responses can return historical outcomes without the flag becoming true. |
| `can_withdraw` | Own confirmed row; effective active/frozen Event before revised start. No new current-membership requirement or active-club condition is imposed. |
| `can_invite` | `require_event_organizer(...,true,...)` conditions plus available capacity. Recipient eligibility and duplicate conflicts remain specific to issuance/search results. |
| `can_view_participants`, `can_view_invitations` | `require_event_organizer(...,false,...)`: current eligible Event organizer and active club, including read-only terminal/started/frozen inspection. |
| `can_manage_participants` | Organizer mutation window is open (active club and effectively active pre-start Event). It does not authorize a specific registration or waive the mandatory removal reason. |
| `can_cancel_invitations` | General organizer mutation window only. It can be true even when every pending invitation belongs to another Officer. Per-row `can_cancel` and `cancel_club_event_invitation` still require issuer/current Leader authorization. |
| `can_edit_arrangements` | Current verified Leader, active club, published nonterminal Event before current start, including a frozen Event before its fixed deadline. It permits submitting a valid revision, not applying arbitrary changes without review. |
| `can_cancel_event` | Current verified Leader, active club, published nonterminal Event in active/frozen/started state. Ongoing cancellation is intentionally permitted by deployed Phase 5 until effective completion; it is not a participant-removal action. |

Frozen arrangement behavior is unchanged: all on-campus transitions/revisions
require administrator review; an off-campus text-only revision retaining the
schedule may apply directly without changing freeze metadata; a frozen schedule,
venue or campus-classification change requires review and explicit administrator
rescheduling authorization. Submission leaves effective arrangements/deadline
unchanged. The read flag is never permission to extend or clear a freeze deadline.
No capability boolean needed a behavioral correction during the focused review.

### `get_pending_club_event_revisions`

```sql
public.get_pending_club_event_revisions(
  p_club_id uuid DEFAULT NULL, p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
```

Administrator-only setof JSON. Uses current verified existing administrator helper.
Filters before pagination: required administrator review, published/nonterminal
Event, active club, active/frozen effective state, future effective and proposed
starts, exact base revision/current Event version, correct plan, no existing
review, and same currently verified Leader/leadership epoch as the submission.
Thus cancelled, approved/rejected, superseded, stale, elapsed and vacancy requests
do not consume queue pages. Optional club filtering is server-side. Order:
oldest request timestamp then request ID; normal 1–50 page limit.

Rows include request/Event/plan/club/revision/base IDs, current/expected Event
versions, club/title, reason/time, exact proposed arrangements minus account IDs,
effective state, venue name/capacity/enabled state, occupied count, booking-conflict
indicator, and separate external-verification/frozen-reschedule requirements.
An active reservation belonging to the same Event is not a replacement conflict.
The final focused review additionally excludes requests that cannot currently
pass approval: proposed capacity below occupied places; audience/mode/fee changes
after ANY invitation/registration activity; disabled/undersized target university
venues; and overlapping active bookings from another Event. These checks run
before LIMIT/OFFSET, matching approval rules rather than merely rejection rights.
Own existing bookings are excluded from conflict checks because approval replaces
them atomically. `has_booking_conflict` is retained in the read contract and is
false for returned rows at that snapshot. Blocked requests remain in the existing
revision-history RPC for inspection/rejection/new submission; history is unchanged.
These indicators do not assert external university availability or authorize a
freeze-deadline reset. The existing review RPC still
performs all locking, manual verification and explicit authorization checks.
No existing history read is changed; excluded requests remain in immutable history.

## Security and indexes

All four public functions are STABLE SECURITY DEFINER with `search_path=''`.
Only authenticated receives EXECUTE; PUBLIC/anon/authenticated/service_role are
first revoked explicitly, then authenticated granted. Internal helpers keep their
existing ACLs. Browser table privileges remain closed, and all existing RLS stays
unchanged. The runner fingerprints every preexisting function definition, owner,
ACL and policy across Stage 0. No role assignments or scheduling are added.

Two additive indexes support revision-date ordering and Event-scoped request
history. Existing primary/unique indexes, Event-club, capacity, inbox and confirmed
registration indexes are reused. No Student ID uniqueness constraint or profile
policy is changed; duplicates fail safely at lookup. Partial-title/name matching
can scan eligible rows; measure realistic data volumes before proposing optional
specialized search indexes. No additional extension is installed.

Index creation is transactional and nonconcurrent, with a five-second lock timeout.
Apply during a quiet deployment window; a lock failure rolls back rather than
partially installing RPCs. This migration contains no production-row backfill.

## Verification

```powershell
node supabase/tests/run_club_events.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs
node supabase/tests/run_club_events.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs public
```

The runner replays the full prior chain and existing pre-upgrade suites, checks
all Stage 0 preexisting definitions/permissions/policies unchanged, then runs
compatible image/Events/lifecycle/moderation suites and the new frontend-read suite.
Legacy Posts/Officer tests asserting superseded Phase 6 rules continue to run
before Phase 6, as previously documented. Existing queued capacity/version tests
also run after Stage 0.

New coverage: three audiences, current/expired/departed/dismissed roles, confirmed
membership expiry, verification/domain denial, private title search/pagination,
global/club filters, literal wildcard behavior, deterministic sort, started and
completed Events without maintenance, frozen/due-cancelled Events, unpublished
content exclusion, active/suspended/archived clubs, organizer/admin separation,
name/Student ID ambiguity, bounded lookup and conflicts, full-capacity own-offer
conversion, expiry without physical row reconciliation, issuer dismissal,
leadership vacancy/replacement, explicit flags, pending-only queue before LIMIT,
reviewed/stale/superseded/cancelled requests, frozen external revision requirements,
read immutability fingerprints and EXECUTE/search-path/volatility checks.

Historical owner-only INSERT fixtures model clock boundaries without sleeps or
disabled guards. They are rolled back; real browser clients cannot insert them.
PGlite is serialized, not native multi-session PostgreSQL. Hosted PostgREST,
independent-session races, deployment performance and browser integration remain
staging checks. Normal read snapshots can become stale immediately after return;
no frontend should treat a flag as a lasting authorization lease.

## Manual rollout and deferred work

Review the full migration, manually apply it after Phases 1–6, and verify all four
RPC names/signatures and their effective grants. The migration requests PostgREST
schema reload. Test verified student, basic Officer, Leader and administrator
accounts before frontend development depends on these reads. No live success is
claimed. No frontend routes/components, unread notification state, notification
delivery or later workflows are implemented. Stop after Stage 0 for review.
