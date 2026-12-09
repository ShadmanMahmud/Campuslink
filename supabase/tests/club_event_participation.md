# Events Phase 4: backend participation

Migration: `20261126000300_club_event_participation.sql`. Review before manually
applying after Phases 1–3 as the project owner. No live SQL, frontend or applied
migration changes are performed by the local runner.

## Public APIs (all SQL parameter names use p_ prefixes)

- `issue_club_event_invitation(event_id, recipient_id)` -> invitation UUID.
- `respond_to_club_event_invitation(invitation_id, response)` -> JSON outcome;
  response is accept or decline. Already accepted returns existing registration
  identity/status and never creates another period or restores ended attendance.
- `cancel_club_event_invitation(invitation_id, reason)` -> JSON outcome.
- `register_for_club_event(event_id)` -> JSON outcome/registration UUID.
- `cancel_club_event_registration(registration_id)` -> JSON outcome.
- `remove_club_event_participant(registration_id, reason)` -> JSON outcome.
- `get_club_event_participation_details(event_id)` -> authorized Event JSON.
- `get_my_club_event_invitations(limit=20, offset=0)` -> own inbox/history JSON.
- `get_my_club_events(limit=20, offset=0)` -> own registration/history JSON.
- `get_club_event_participants(event_id, limit=20, offset=0)` -> confirmed names,
  record IDs, confirmation times and server-calculated removal flags.
- `get_club_event_invitations(event_id, limit=20, offset=0)` -> organizer-scoped
  invitation names/history and server-calculated cancellation flags.

Lists are bounded to 1–50 rows, offset 0–1,000,000, with stable timestamp/ID
ordering. No emails, Student IDs, raw profile records or student Auth UUIDs are
returned in reads. Issuance deliberately takes an internal recipient Auth UUID;
an Event-scoped candidate search can be added before frontend integration.
Existing membership candidate search cannot substitute because it has different
club/permission/audience restrictions. No guessed RPC is assumed to exist.

## Authorization and capacity

Only current verified Taylor's accounts may use APIs. All public functions are
SECURITY DEFINER with fixed empty search paths and authenticated-only EXECUTE;
private helper/trigger execution is revoked from API roles. Event tables remain
RLS-enabled without direct browser access. Administrator role alone grants no
organizer privileges. Every eligible accepted Officer has Event organizer rights
regardless of membership-management checkboxes. Leaders have organizer rights.

Mutations lock club -> Event -> relevant invitation rows -> registration rows.
Every capacity-changing public path holds the same exclusive Event row lock;
membership/leadership hooks use the same club-first order. Clock time is obtained
AFTER the locks. Occupied = confirmed registrations (including later-ineligible
students) + pending unexpired CURRENTLY VALID invitations. Reads also derive this
from PostgreSQL time. No counters, browser clocks or scheduled jobs enforce slots.

Invitation expiry equals issue time + 12 hours exactly. New offers are refused
for confirmed participants or existing valid pending offers. Acceptance converts
the reservation without demanding a second slot. Open registration converts the
student's existing valid reservation rather than double-counting it. Paid and
invitation-only events cannot use direct registration. No payments, proofs,
verification flags, refunds or transaction processing are implemented.

### Targeted compatibility review

`officer_membership_current(club, student, term, at)` is a membership-continuity
predicate, despite its name. It starts from valid membership terms, follows
uninterrupted `renewed` predecessors and excludes active rejoining restrictions.
It does NOT query officer appointments or require Officer status. The Club-audience
invitation branch is therefore correct for ordinary members; only the separate
Officer-audience branch checks an accepted appointment. Tests explicitly accept
ordinary members with NO appointment, eligible Officers and a Leader with NO
ordinary term. A dismissed Officer remains eligible for Club-audience offers when
their ordinary membership remains valid, but loses Officer-only eligibility.

Lifecycle reconciliation now accepts an OPTIONAL recipient UUID. Membership,
appointment and restriction callbacks reconcile only that recipient's offers;
club-wide changes and admission APIs still reconcile the whole Event. A partial
pending-recipient/Event index supports this lookup. No-op club, term and
appointment updates skip callbacks through trigger predicates; membership insert
and relevant UPDATE triggers are separate. Public API signatures are unchanged.

The trigger graph has no feedback edge: club/term/appointment/restriction changes
may update Event invitations; those invitation changes append Event audit rows,
but do not mutate the source club/membership/appointment/restriction tables.
Existing term-ending -> Officer dismissal -> recipient reconciliation nesting is
legitimate, so there is NO pg_trigger_depth bypass that could skip required work.
Regression instrumentation observes bounded nesting and exactly one invitation
close/audit for voluntary Officer departure, plus untouched offers to a dismissed
issuer's eligible recipients.

Existing mutation RPCs already lock the club BEFORE membership/appointment rows.
Within their callbacks the additional order is club (already held) -> source
term/appointment -> Events ordered by UUID -> invitations ordered by UUID ->
append-only audit. Event admission also starts with the same exclusive club lock,
then Event/invitation/registration locks. Thus a different supported request cannot
hold that club's Event while waiting for its source membership row. Foreign-key
references do not require source identity rewrites, and application source updates
do not change their primary keys. No inverse lock path or recursive mutation was
found in the inspected existing RPCs.

This is NOT a claim of zero deadlock/timeout risk. Trusted direct SQL and future
system writers MUST acquire club locks before modifying child rows; the existing
Officer migration already documents that requirement. After-row triggers cannot
repair a parent/child order that a raw writer has already inverted. Multi-club
maintenance must order club UUID locks consistently. Batch archival must still
close all affected offers atomically and can hold a busy club lock longer. Native
two-session testing remains required; PGlite proves neither wait ordering nor
absence of production contention. Recipient scoping reduces unnecessary work
without weakening permanent invalidation or bypassing locks.

Issuers are auth.uid()-derived and recipients are verified against the current
audience: public = verified student; club = current membership or Leader;
officers = eligible Officer or Leader. Audience membership is evaluated without
requiring an active CLUB so suspension can permit existing invitation acceptance.
Business operations separately enforce club status. Event-specific removal does
not alter club membership or create a club rejoining restriction. New admission
after removal requires a new operation. Self-invitations are not specially banned:
eligible organizers consume an ordinary seat when attending, like other students.

## Eligibility continuity and lifecycle

Offers capture membership/appointment/leadership witnesses at issue. Membership
renewals may continue an uninterrupted term chain; a later rejoin cannot revive
an old offer. Recipient dismissal/removal/restriction changes reconcile pending
offers in their club, but do NOT modify confirmed registrations. BEFORE and AFTER
leadership hooks reconcile old/new eligibility: legitimate continuous promotion
to Leader preserves an offer; an already expired offer cannot revive on promotion.
The BEFORE hook explicitly returns NEW so it cannot suppress leadership updates.

Issuing Officer dismissal does NOT invalidate somebody else's invitation.
Losing invite-management checkbox permissions also does not matter. A former
issuer cannot use organizer cancellation; current Leader can cancel any pending
offer, and currently eligible Officers can cancel only their own.

Leadership vacancies preserve published Event operation and existing eligible
recipient offers. Suspension blocks new issue/open registration and organizer
mutations, but allows valid invitation acceptance and own withdrawal. Archival
permanently invalidates pending offers; restoring a club cannot revive them.
Naturally expired offers are classified expired, not falsely cancelled.
Account verification is rechecked live; no Auth-table hooks/settings are changed.

Frozen Events block issue/open registration and organizer cancellation/removal.
Existing eligible offers may be accepted/declined before expiry and Event start.
Students may withdraw while frozen/suspended/archived, before start, provided
the Event is not effectively cancelled/completed. All organizer mutations stop
at start. Organizer directories may remain read-only while frozen/after start
when the club is active and the viewer remains an eligible organizer.

The stored parent cancellation or a reached freeze deadline makes the Event
effectively cancelled immediately. Admissions and withdrawals cannot change
historical participation then. The parent row, full cancellation cohorts and
booking release are materialized by the LATER moderation/reconciliation phase;
this migration exposes NO freeze/unfreeze/cancel/edit/reschedule RPC. Invitation
reconciliation stores actual decision timestamps and immutable before/after
audit so later as-of cancellation reconstruction must use effective cutoff time,
not reconciliation time. It must distinguish confirmed people from still-valid
pending invitees. Parent status/booking/cohort materialization is NOT claimed here.

All new invitation/registration INSERTs and transitions are automatically audited
with immutable history, actor/time/reason where applicable. No deleting, restoring
ended rows or changing identities is permitted. System expiry/invalidations use
explicit system attribution. Reconciliation on reads is virtual; successful writes
materialize stale invitation states. A failing transaction rolls its cleanup back,
but effective-time predicates still prevent stale access/capacity consumption.
Legacy pending rows from before any issuer API existed lack trustworthy witnesses
and are expired/invalidated at migration time with system audit, never guessed.

## Privacy

Audience-authorized ordinary reads require active clubs and non-frozen content.
Current eligible organizers have scoped workspace reads, including read-only
frozen/history data, without administrator-only moderation notes. Others need
an owned invitation/registration and receive essential data only (no description,
audience metadata, roster or capacity counts). Confirmed students retain current
attendance details despite later role/membership loss. Historical ended/invalid
recipients without audience access get their immutable offered/registered revision
instead of updated private arrangements. Legacy history without a revision gets
a generic label rather than private current content. Registered revision ownership
is checked against its Event. Offered fees are returned from immutable revisions.

## Tests and remaining work

```powershell
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs public
```

The runner replays migrations through Phase 4, fingerprints existing function
definitions/owners/grants/policies and runs eight SQL suites. Participation cases
cover wrong recipients, unverified users, role/audience matrices, exact 12-hour
expiry, last-slot reservation/conversion, duplicate calls, fresh rejoin records,
student withdrawal, reasoned removal, issuer vs recipient dismissal, natural
membership expiry, restrictions and fresh club rejoin, Leader vacancy/succession,
suspension, archival, freeze acceptance/withdrawal, effective deadline cancellation,
actual parent cancellation, after-start limits, historical privacy, private table
access and late audit failure rollback. Owner-only time-travel/revision fixtures
are tests, not a published editing/moderation pathway.
Targeted tests also show a still-STORED-pending offer stops consuming capacity
at membership expiry using an as-of count, and actual account-verification loss
releases capacity immediately before any invitation reconciliation write.

Queued request pairs test invitation vs registration for a one-seat Event and
accept vs cancel, but PGlite serializes statements. Native independent-session
tests remain REQUIRED for production concurrency sign-off: hold club/Event locks
and race issuance, acceptance, registration, expiry boundary, withdrawal/removal,
archive/status change, membership ending, Leader changes and late audit errors.
There is no live Supabase, hosted Auth/Storage or browser validation here.

Before frontend rollout, apply/review this migration manually, add a narrowly
scoped Event candidate search if needed, and complete future moderation rules
before exposing those actions. No notification delivery, external integration,
frontend or payment features are part of Phase 4.
