# Event approval deferred-trigger execution context

## Finding and correction to the previous investigation

The earlier local result did not rule out a deferred-trigger permissions defect on hosted PostgreSQL. The available PGlite 0.6.0 runtime reports PostgreSQL 19 (server_version_num 190000). PostgreSQL 18 changed AFTER-trigger role handling. The PostgreSQL 17 source does not store the queued role; PostgreSQL 18 stores ats_rolid and switches to that role at firing time.

On PostgreSQL 17 and earlier, an initially deferred SECURITY INVOKER constraint trigger can run as authenticated after a SECURITY DEFINER approval RPC returns. Owner postgres alone does not elevate an invoker function. The two Phase 1 validators then read private Event tables that authenticated intentionally cannot SELECT, causing 42501 and rolling back publication. On PostgreSQL 18+, the queued privileged role is retained, explaining the local baseline success.

The user confirmed the hosted RPC is owned by postgres, SECURITY DEFINER and can SELECT/INSERT club_events; both deferred validators are owned by postgres but SECURITY INVOKER. This matches the pre-18 failure mechanism. Hosted server_version_num or the original failed request's PostgreSQL CONTEXT is still required to conclusively attribute the live error. Do not retry the real approval for diagnostics. The catalog-only diagnostic script now includes server version.

Primary sources:
- https://www.postgresql.org/docs/18/release-18.html (migration incompatibility: AFTER-trigger role changes)
- https://www.postgresql.org/message-id/E1tb0y4-0037sb-1e%40gemulon.postgresql.org (January 2025 implementation, not backpatched)
- https://raw.githubusercontent.com/postgres/postgres/REL_17_STABLE/src/backend/commands/trigger.c
- https://raw.githubusercontent.com/postgres/postgres/REL_18_STABLE/src/backend/commands/trigger.c

## Internal dependency review

review_club_event_arrangements is SECURITY DEFINER and enforces verified administrator authorization, active club/current verified leadership, exact submitted immutable revision, expected plan version and mandatory genuine external availability verification. Its SECURITY INVOKER lock_initial_event_plan/publish_initial_club_event helpers inherit that privileged context. Publication inserts club_events and the approved reservation atomically.

check_club_event_arrangements reads public.club_events, club_event_revisions, club_event_reviews and club_event_reservations. It enforces an approved effective on-campus revision, matching active booking for publication and matching closed booking for terminal Events.

check_club_event_cancellation_history reads public.club_event_cancellation_cohort and club_events. It requires cohort timestamps and cancellation status to match. Both validators use fully qualified relations, accept no caller arguments, return only trigger NULL, perform no writes, use no dynamic SQL and do not derive an audit actor from current_user. They serve four deferred constraint triggers across Events, bookings and cancellation cohorts. Their internal reads must see complete integrity state independently of the browser's RLS view.

## Proposed migration

20261129000600_club_event_integrity_execution_context.sql changes only these two trigger functions to SECURITY DEFINER and explicitly fixes search_path to empty. ALTER FUNCTION preserves OIDs, bodies, owners and existing trigger bindings. Browser EXECUTE remains revoked for PUBLIC/anon/authenticated/service_role. A preflight refuses browser-owned functions and owners unable to SELECT/see the necessary integrity tables. No table grants, RLS changes, owner transfers, public RPC signature changes, trigger-timing changes or approval-rule changes are introduced.

This is safe and useful on both old and new PostgreSQL role-handling implementations. It does not grant student, Officer, Leader or administrator capabilities. Public RPC authorization and immutable-record protections remain authoritative. Do not grant authenticated SELECT on club_events.

## Automated verification

Both btree_gist configurations (extensions and public) passed:
- Complete existing run_club_home SQL suites before the fix.
- Actual validator functions attached to a disposable test table: authenticated deferred firing produces 42501 before the migration and succeeds afterward. This reproduces the failing role/SELECT boundary without granting any production table privileges. It is not a native PostgreSQL 17 SECURITY DEFINER-to-COMMIT reproduction.
- Real administrator approval and transaction-end COMMIT after the fix.
- Unauthorized student approval and private planning reads denied.
- Authenticated direct Event table SELECT denied.
- Validator source bodies, owners, production table ACLs and all RLS policies unchanged.
- Fixed empty search paths and no browser EXECUTE on validators.
- Booking inconsistency still raises 23514, transaction rollback and migration idempotency.
- Separate complete existing-suite replay with the fix installed, covering external verification, venue capacity/conflicts, stale versions, cancellation/cohorts, completion, freeze rules, publication rollback and existing Clubs/Posts/Events functionality.

The test branches on server_version_num: on pre-18 it expects actual approval to fail when deferred constraints fire after RPC return; on >=18 it explicitly records that baseline success is expected. Native PostgreSQL 17 and independent multi-session execution are unavailable locally. PGlite serializes execution; hosted PostgREST behavior is not claimed as tested.

Reproduction commands use CAMPUSLINK_TEST_EVENT_ADMIN_REDESIGN=1, CAMPUSLINK_TEST_VENUE_CALENDAR=1 and CAMPUSLINK_TEST_DEFERRED_PERMISSIONS=1 with run_club_home.cjs and the local PGlite module path; repeat with final argument public. For full existing-suite replay with the fix installed, replace the last environment flag with CAMPUSLINK_TEST_INTEGRITY_FIXED_REPLAY=1.

No frontend files changed; build/lint/frontend tests were not rerun. No hosted SQL, real approval, deployment or commit was performed. Review the additive migration and confirm hosted server_version_num before controlled application. If hosted PostgreSQL is >=18, obtain the original error CONTEXT because this older-version mechanism alone would not explain the live failure.
