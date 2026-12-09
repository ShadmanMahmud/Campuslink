# Phase 5: published Event lifecycle backend

Migration: `../migrations/20261126000400_club_event_lifecycle.sql`.
Unapplied local deliverable. Apply manually as the project owner after Phases
1–4. No frontend, delivery worker, cron extension, or background job is installed.

## Data and authorization

Two new immutable, RLS-enabled tables have no browser or service-role table
privileges: `club_event_change_requests` and
`club_event_lifecycle_authorizations`. Existing Event status/audit check
constraints gain the explicit lifecycle actions. Existing audience RLS is unchanged.
No Auth user foreign keys are added to historical actor snapshots, preserving
history if an account is deleted. Existing revisions, reviews, bookings,
registrations, invitations, status notices, cohorts and outbox records are reused.

Every public write locks club -> Event before checking the current verified
Leader/administrator and expected Event version. Invitation/registration locks
follow the Event lock. Venue approval additionally locks the target venue; the
existing exclusion constraint remains the final booking conflict arbiter.
Browser clients never supply the acting account ID. Public RPCs are executable
only by authenticated users, with database-side role checks and empty search
paths. Private helpers have no API-role EXECUTE grants.

The old freeze guard is replaced explicitly, not disabled. Changing or clearing
freeze metadata requires a new immutable authorization ticket matching the actor,
Event, old version, old freeze episode, target revision and precise transition.
The actor must still be an administrator. No session variable bypass is provided.
Due or terminal Events cannot be revived. Rescheduling a frozen Event requires
an explicit `p_authorize_frozen_reschedule = true` on its exact revision review,
before the existing deadline. A new freeze episode uses the then-effective
scheduled start. Leaders cannot alter a deadline or clear a freeze.

## RPCs

- `freeze_club_event(event_id, expected_version, reason, student_notice)`:
  administrator only; captures the effective start as fixed cancellation deadline.
  Freezing an already-started Event cancels it immediately, not retrospectively.
- `unfreeze_club_event(event_id, expected_version, reason, student_notice)`:
  administrator only and before the cancellation deadline.
- `cancel_published_club_event(event_id, expected_version, reason, student_notice)`:
  current verified Leader of active club only; frozen cancellation is allowed.
- `revise_published_club_event(...)`: current Leader, before current start;
  immutable revision with exact leadership epoch and base Event version.
- `review_club_event_revision(request_id, expected_version, decision, reason,
  availability_reference, availability_confirmed, authorize_frozen_reschedule)`:
  administrator only; decisions approved/rejected/changes_requested.
- `reconcile_club_event_lifecycles(limit)`: administrator-only bounded maintenance.
- `get_club_event_lifecycle(event_id)`: administrator/current Leader; inactive
  club Leaders receive status metadata, not private arrangement content.
- `get_club_event_revision_requests(event_id, limit, offset)`:
  administrator history/queue across clubs, or current active-club Leader scoped
  to one Event. Includes current/applied flags; superseded requests stay historical.
- `get_club_event_cancellation_snapshot(event_id, limit, offset)`:
  administrator/current active-club Leader only; names and distinct cohort labels.
- `get_club_event_status_history(event_id, limit, offset)`:
  administrator or existing participation-read authorization; sanitized notices.
- `get_my_club_event_notifications(limit, offset)`: verified student's own outbox
  notices, with existing historical/current essential-details privacy projection.

Exact SQL argument names, defaults, limits and return shapes are in the migration.
No existing public RPC signature or grant changes.

Every administrator-approved revision also has an immutable
`club_event_reviews` approval row, including on-campus -> off-campus transitions
and explicitly authorized frozen off-campus rescheduling. Review insertion is in
the same transaction as activation and notices; rejection remains immutable too.
Phase 1's blanket availability timestamp CHECK is replaced in this unapplied
migration by a destination-aware INSERT guard reading the immutable revision.
On-campus approvals require a verification timestamp and meaningful external
availability reference. Off-campus approvals have both fields NULL: no fictitious
university venue verification is recorded. The migration fails closed if the
expected single original availability CHECK cannot be identified. Existing
historical rows are untouched; all other review constraints, RLS, immutable
triggers and grants remain intact. The new private trigger function has an empty
search path and no API-role EXECUTE; it is not a write RPC.

Targeted review regressions cover on-campus -> off-campus rejection, approval,
readable immutable review history, review/booking/ticket/version/deadline rollback
on late outbox failure, missing on-campus verification, frozen relocation without
explicit authorization, text-only frozen edits retaining the deadline and freeze
episode, and raw attempts to revive cancelled or completed Events.

## Arrangement and participation decisions

All on-campus revisions require explicit administrator review, including text or
capacity changes. This conservative policy preserves Phase 1's exact approved
revision invariant rather than copying/fabricating an approval. Any transition
to/from on-campus also requires review. Off-campus revisions apply directly if
they remain off-campus, except frozen schedule changes require administrator
authorization. Original approval and active booking remain effective during review.
Approval closes the old booking as superseded and activates the new booking in
the same transaction as the revision, audit and notification inserts. A conflict
or late failure rolls the entire transaction back.

Audience, fee and registration mode are fixed once any participation activity
exists. This is rechecked on approval, not just at submission. Capacity cannot
drop below confirmed plus effectively valid pending reserved places. Confirmed
registrations remain unchanged on rescheduling. Pending invitations retain their
original offer snapshots; attendance details use the effective arrangements.

Suspension/archiving is separate from an administrator freeze. Future Events
capture their start as an inactive-club cutoff. Previously issued eligible offers
may still be accepted before start during suspension, per Phase 4; new organizer
actions remain blocked. A continuing suspension cancels the Event at start.
Suspending an already-running Event cancels immediately. Reactivation before the
cutoff resumes activity; later reactivation cannot revive cancellation. Archival
also preserves Phase 4's immediate pending-invitation invalidation. Existing
inactive Events receive cutoff backfill using recorded club status history, or
migration time if that historical evidence is unavailable.

Cancellation preserves confirmed registration rows, releases active bookings,
closes pending offers and creates immutable distinct confirmed/pending cohorts.
The as-of cohort uses immutable issue/decision/confirmation/ending timestamps;
it excludes offers already expired at cancellation. Historical pending records
are not a claim of confirmed attendance or retrospectively verified eligibility:
past Auth/profile verification states cannot be reconstructed from current data.
Private cancellation reasons remain audit-only; student notices are separate.

## Maintenance and rollout dependency

`campuslink_private.reconcile_event_lifecycle_batch(integer)` is an owner-only
SECURITY DEFINER scheduler entry point with no API-role EXECUTE. A trusted database
scheduler can invoke it with a batch size 1–50. Schedule frequent calls externally
after manual review; no scheduler or notification delivery is installed here.
The administrator public wrapper supports manual reconciliation. Club/Event locks
use SKIP LOCKED in the batch; batches are idempotent and bounded. Effective state
checks already deny due cancellation even before a batch runs. Existing mutation
entry points also reconcile under locks. A rejected transaction can roll back its
opportunistic materialization, but cannot bypass effective-state authorization.

Completion releases the effective booking, retains its historical row and writes
one completion audit/notice. Delayed maintenance may temporarily leave an old
booking active and block venue reuse; configure maintenance before production use.
Outbox entries are durable notification intent only, not delivered messages.

## Replaced private functions

Only these five existing definitions change; owners, ACLs, security mode and
search-path settings are verified unchanged by the runner:

- `guard_club_event_freeze_deadline`: explicit exact lifecycle ticket checks.
- `event_participation_state`: adds inactive-club effective cancellation.
- `lock_participation_event`: opportunistic lifecycle maintenance under locks.
- `reconcile_event_invitations`: lifecycle reconciliation before offer reconciliation.
- `event_participation_details`: extends effective cancellation timestamps only;
  preserves the Phase 4 historical-content privacy projection.

New club-status hooks execute before Phase 4's AFTER reconciliation, and before
reactivation clears the old pause. No applied migration file is modified.

## Local verification

Run from the project directory (disposable PGlite only, no URLs/credentials):

```powershell
node supabase/tests/run_club_events.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs
node supabase/tests/run_club_events.cjs node_modules/.campuslink-sql-runtime/node_modules/@electric-sql/pglite/dist/index.cjs public
```

Both extension layouts replay the complete prior migration chain, run the eight
existing suites before the upgrade, then run six compatible prior suites plus
the Phase 5 suite after upgrade. Older foundation/participation fixtures directly
write freeze metadata; they intentionally run before upgrade, because the new
guard correctly rejects those raw writes. Authorized freeze/participation behavior
is covered by the new post-upgrade suite instead.

Coverage: role denial, stale versions, direct off-campus updates, frozen controls,
preserved invitation acceptance, voluntary withdrawal, explicit frozen reschedule
authorization, ticket replay denial, on-campus reapproval, off-to-on-campus move,
booking conflict, outbox-failure atomic rollback, cancellation cohorts, registration
preservation, deadline predicates, no revival, idempotent completion/reconciliation,
suspension/reactivation, actual leadership nomination/vacancy/acceptance, private
reads, notification isolation and public/private EXECUTE boundaries. Clock-boundary
tests use owner-only internal as-of calls with future timestamps in rolled-back
fixtures; browser callers cannot choose the maintenance clock.

The runner also retains queued last-seat, version-conflict and accept/cancel tests.
PGlite is serialized: these are not independent-session PostgreSQL race tests.
Native multi-session blocking/deadlock tests and hosted Supabase integration must
be performed in staging before production. No live functionality is claimed.
