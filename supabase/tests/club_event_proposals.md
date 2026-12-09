# Events Phase 2: local backend validation and rollout

Migration: `20261126000100_club_event_proposals.sql`. Apply manually only after
independent review, as project owner, after the already-applied Phase 1 migration.
No existing SQL definitions, table grants, RLS policies or frontend are changed.

## APIs

- `submit_club_event_proposal(club_id, title, description, audience, campus_kind,
  registration_mode, fee_myr)` — eligible accepted officers only, active club,
  current Leader required. Current Leaders' direct Event initiation is deferred.
- `edit_club_event_proposal(proposal_id, expected_version, title, description,
  audience, campus_kind, registration_mode, fee_myr)` — current Leader or
  eligible original officer, pending concepts only. Officers can edit while
  leaderless. Leader editing preserves the original proposer attribution.
- `review_club_event_proposal(proposal_id, expected_version, decision, reason)`
  — current verified Leader only; `accept` -> arrangements, `reject` -> rejected.
  Rejection requires a reason. Optional acceptance reasons are retained in audit
  history. No publication, booking or university approval happens here.
- `cancel_club_event_proposal(proposal_id, expected_version, reason)` — pending
  concepts only, current Leader or eligible original officer. A reason is
  required and retained in audit. Officers may cancel while leaderless.
- `get_club_event_proposals(club_id, status='pending_concept', limit=20, offset=0)`
  — current Leader sees all; officers see only their own. NULL status includes
  historical states. Pagination limit 1–50, offset 0–1,000,000.
- `get_club_event_proposal(proposal_id)` — scoped single read with action flags.
- `get_club_event_proposal_history(proposal_id, limit=20, offset=0)` — sanitized
  concept-action history only; not later university/moderation audit reasons.

All SQL parameter names use the `p_` prefix shown in the migration, for PostgREST
named arguments. Reads return names and proposal/club IDs, not user UUIDs,
emails, Student IDs or direct profile records. Stored name snapshots support
historical attribution. Missing names fall back to `Name unavailable`.

## Security and concurrency

All public APIs are SECURITY DEFINER with `search_path = ''`, qualified object
references and authenticated-only EXECUTE. Private helpers are inaccessible to
browser roles. Tables remain RLS-enabled with no browser grants/read policies.
Platform-admin status alone grants no proposal access or leader-review rights.

Mutations use club -> plan FOR UPDATE order and recheck current actor eligibility
after acquiring the locks. Existing officer dismissal, leadership nomination and
membership mutations share the club lock. All edits and terminal decisions
compare the expected version under lock, increment it once, and append the audit
record in the same transaction. Audit failure rolls the plan update back.

Vacancy prevents new submissions and Leader decisions; eligible officers retain
own pending edit/cancel rights. Former Leaders and dismissed/expired/restricted
officers lose access unless they independently hold a qualifying current role.
The incoming Leader can review preserved proposals. Suspended/archived clubs
deny proposal reads and mutations. No change to announcement or membership
authorization helpers is made.

## Validation

Use the disposable runner, never these fixtures against live Supabase:

```powershell
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs
node supabase/tests/run_club_events.cjs path/to/pglite/dist/index.cjs public
```

The runner replays migrations through Phase 2, compares preexisting function
definitions/owners/grants and policies, runs officer/posts/images/Storage/
Events-foundation regressions and the proposal tests. Auth/Storage are local
stubs. Proposal tests cover verified basic officers, other officers, members,
unverified/outside-domain users, cross-club Leaders, administrators, expiry,
dismissal, restrictions, real leadership nomination/acceptance RPCs, vacancies,
pagination, safe history projection, stale versions and forced audit rollback.
Queued edit and accept/cancel requests check one winning transition/no duplicate
audit, but the WASM engine serializes requests. This does NOT demonstrate native
independent-session row-lock races.

Before relying on production concurrency, run native PostgreSQL two-session
tests: hold a club lock in session A, queue a proposal edit/review in B, change
leadership/officer eligibility in A and commit; B must recheck and deny. Also
queue same-version edit/review/cancel pairs and verify one commit, one PT409,
and exactly one corresponding audit action. Test nomination versus submission
in both serialization orders and audit-error rollback. No native PostgreSQL
server is assumed or automatically provisioned by this runner.

## Boundaries

No administrator event approval, arrangements editing, publication, venue
operations, invitations, registrations, moderation or frontend is implemented.
No post-acceptance concept editing/cancellation is exposed. Rejected/cancelled
concepts remain history; new submissions create new plans. APIs are versioned
by their expected-version argument; clients must reload after PT409. Creation
has no idempotency key: clients must avoid resubmitting a successful creation
after a lost response without first checking their list.

Existing browser sessions cannot use these APIs until this NEW migration is
manually applied. Do not claim live success from local regression results.
