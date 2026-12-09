# Approved cancellation request lifecycle — local implementation

Updated 2026-12-04 (Asia/Kuala_Lumpur). This supersedes the former persistent-pending policy documented below. No hosted SQL or real Event changes were performed.

## Follow-up workflow

The user confirmed the Published-view and cancellation-request lifecycle migrations were installed. The separate [venue reclamation migration](university-venue-reclamation.md) reuses the existing withdrawal, reschedule resolution and cancellation outcome rules. Reclamation alone leaves a request pending. Direct administrator cancellation fulfills an open request through the existing cancellation trigger.

## New additive migration

`supabase/migrations/20261204000100_club_event_cancellation_request_lifecycle.sql` must follow the already-installed `20261203000100_club_leader_event_dashboard_published_view.sql`. It preserves that migration's Published/Needs Attention overlap, authorization, server filtering and pagination.

Original request rows remain immutable. A separate append-only outcome stores withdrawn, resolved_by_reschedule, fulfilled_by_cancellation or closed_after_completion, with actor snapshot, reason, timestamp, Event version and relevant revision/evidence. A private one-row-per-Event pending projection replaces permanent UNIQUE(event_id), allowing subsequent requests but never concurrent pending requests. Both new tables have RLS enabled with no client policies or direct table grants. Outcome updates/deletes are rejected. Effective database-time cancellation/completion is authoritative even before maintenance stores an outcome.

### Automatic resolution

An AFTER Event update trigger closes a pending request in the same transaction as effective revision activation. The new immutable revision must belong to that Event's plan, become effective after request issuance, and change start/end relative to BOTH the request's original revision and the actual previously effective revision. Mere submission, rejection, title/body/photo/venue-only changes, identical times and freeze/resume do not qualify. Existing write RPCs, approval checks, frozen deadlines and booking replacement are unchanged. If later approval/audit/notification work fails, the outcome also rolls back.

### Withdrawal

`withdraw_club_event_cancellation_request(p_request_id uuid, p_expected_event_version bigint, p_reason text)` requires a verified platform administrator who originally issued the request, the current Event version and a pending request. Other administrators, Leaders and Officers cannot withdraw. Club → Event → request locks serialize activation, cancellation and withdrawal; completed or effectively cancelled Events reject withdrawal. Reasons are required (1–2000 trimmed characters). Repeated attempts return PT409. Withdrawal writes no Event, reservation, freeze state or public cancellation notice.

`get_club_event_cancellation_requests` retains its existing arguments and adds explicit status, can_withdraw, current_event_version and optional resolution metadata. Only authorized administrators/current Leader can read notices. Pending rows sort first before pagination. React accepts legacy terminal statuses during rollout; it never infers resolution from versions, chronology or a display name. Missing new flags hide withdrawal safely. Dashboard selection uses one authoritative request per plan, preserving stable sorting and all unrelated revision attention.

### Existing records and reconciliation

Separate post-cutover backfill requires exact immutable revision_activated audit evidence, same-plan original/base/new revision relationships, the exact change request and (where required) its approved university review. It compares schedules, proves activation after request issuance and rejects evidence after cancellation. The evidence audit ID is retained. There are no hardcoded Event IDs or nearest-time guesses. Unproven nonterminal cases remain pending; the original issuer may withdraw with a genuine reason.

`reconcile_club_event_cancellation_requests(p_limit integer default 50, p_event_id uuid default null)` is verified-admin-only, bounded 1–100 and idempotent. It uses the same evidence checks and can materialize terminal outcomes without changing Events. The schema migration initializes only the unique unclosed-work projection. Historical evidence reconciliation is deliberately deferred to later bounded transactions, using `supabase/maintenance/reconcile_club_event_cancellation_requests.sql`. The later bounded RPC starts at stable club/Event ordering; if more than 100 unchanged pending requests exist, use the explicit Event target for later records rather than assuming repeated unfiltered batches advance. No scheduler is installed.

### Notifications and presentation

No false cancellation notice is generated for withdrawal/resolution. Existing genuine arrangements_changed/outbox behavior remains untouched. No new private-notice delivery channel is invented. Administrator management offers a compact required-reason editor and explicit confirmation, shown only for server can_withdraw. Closed requests display outcome/reason/date/actor; the current effective resolution revision links to its authorized arrangements section. Leader management retains original reasons and history and offers Cancel Event only for pending notices. Successful writes refresh authoritative reads; errors block retry until explicit refresh; account/authorization loss dismisses private forms/dialogs.

## Local validation

- Full local PGlite SQL runner passed in both btree_gist placements: default extensions and preinstalled public.
- New actual-SQL fixtures cover historical activation proof and incomplete evidence, immutable originals/outcomes, own-versus-other-admin/Leader denial, reasons, stale/repeated writes, one pending request, reissue, venue-only/identical/pending/rejected revisions, successful approval, approval rollback, freeze/resume, cancellation, both ordered withdrawal/activation outcomes, terminal denial, table grants and dashboard Published overlap/attention cleanup.
- Existing Phase 1–6, Stage 0, Club Posts/images, venue/calendar/operating-hours, dashboard and cancellation regression suites also passed through the configured runner. Queued existing capacity/duplicate-notice suites pass in the serialized engine.
- Build and lint passed; full frontend command passed all 38 Node tests across 28 files. Mounted mocked-RPC withdrawal coverage includes validation, explicit confirmation, Escape, success/history, hidden ownership actions, version conflict, account changes and existing notice regression behavior.
- PGlite is serialized: native independent-session deadlocks/races have NOT been proven. No native PostgreSQL binaries were available on PATH. Browser rendering, hosted authorization/Storage, the real reported Event and deployed behavior remain unverified.

## Controlled rollout / outstanding verification

1. Independently review the entire new migration. Preserve all installed migrations. Check installed dependencies, take the normal staging backup, and choose a quiet maintenance window: the schema cutover briefly takes club/Event/request table locks, creates constraints/indexes and initializes the unclosed-work projection; it no longer scans historical activation evidence under those locks. lock_timeout is 5 seconds. Index creation and initial projection copying still scale with the number of existing requests.
2. Run the pre-install read-only preview/catalog snapshot described below, then manually apply ONLY the new migration to approved staging; no application-side auto-install. Confirm schema cache refresh and new RPC ACLs, RLS, immutable triggers and one-pending constraints.
3. After the schema COMMIT, separately review and run the bounded maintenance script (50 rows per committed batch), retaining its club/Event cursor between batches. Do not release the new frontend until historical reconciliation and checks are complete. Until then, historical reschedules conservatively remain pending, while newly activated reschedules use the atomic trigger immediately. Inspect the reported request through authorized reads. It should resolve only if immutable activation evidence proves the approved later schedule change; otherwise retain pending and investigate missing evidence. Do not manufacture history.
4. Browser-test issuer/other administrator/current Leader/Officer/student; request history, withdrawal reason/confirmation/cancel, Published and Needs Attention, refresh/account change and revocation. Check compact desktop/mobile layout and keyboard focus.
5. With disposable staging Events, test both native multi-session withdrawal-versus-approval and withdrawal-versus-cancellation orders, duplicate issuance, rollback and unchanged booking/freeze history. Actual approval still needs genuine university verification.
6. Verify no false public cancellation notification and no change to existing registrations, approvals, media, booking or deadline rules. Deploy frontend only after reviewed migration and staging acceptance. No deployment/commit has been performed here.

## Pre-installation audit — 2026-12-04

### Findings and corrections

1. **Broad lock duration:** the former inline full historical evidence scan retained EXCLUSIVE locks on all clubs and Events, and ACCESS EXCLUSIVE on original requests. It has been removed from the migration. The independently reviewed maintenance script runs only after schema COMMIT, at most 50 unclosed requests per transaction, with 5-second lock_timeout and 30-second statement_timeout. It acquires club → Event → request row locks; every invocation commits separately. On timeout, retry from that batch's prior cursor because its work rolled back. No automatic backfill transaction is started by the migration.
2. **Completion timestamp:** outcome effective_at formerly used maintenance clock time for completion. A new private invoker helper now uses the effective revision's ends_at for completion, cancelled_at or the authoritative freeze/inactivity deadline for cancellation, clamped so outcomes cannot predate requests. Trigger closure, reconciliation and authorized reads agree. Before materialization, public reads expose the terminal business state and boundary time without inventing an audit row.
3. **Clock after contention:** historical reconciliation now samples clock_timestamp AFTER its club/Event/request locks. It no longer uses a timestamp taken before a potentially blocking wait. Withdrawal already samples after locks; issuance and effective-activation paths retain their existing current-time checks.
4. **Effective cancellation evidence bound:** historical activation evidence must predate persisted cancellation OR an already-effective freeze/inactivity deadline. A missing persisted cancelled_at no longer removes that deadline bound.
5. **Audit formats verified:** Phase 5 `revise_published_club_event` calls lifecycle_audit with `before_data=to_jsonb(old_revision)`, `after_data=to_jsonb(new_revision)`. Administrator `review_club_event_revision` uses the same old revision but wraps the new revision at `after_data.revision` alongside authorization_id. The shared lifecycle_audit inserts these values unmodified; the media RPC delegates to the same revision writer. Historical reconciliation checks both exact ID paths, same Event/plan/base revision, immutable change request, actual schedule values and university approval where required. Tests execute BOTH real generators before the migration and confirm their evidence IDs afterwards. No approximate/nearest-timestamp or display-name match is used.

### Locks and deployment tradeoffs

| Scope | Mode / lifetime | Effect |
|---|---|---|
| public.clubs | EXCLUSIVE through schema COMMIT | Drains/blocks writers and SELECT FOR UPDATE/SHARE across clubs; plain SELECT remains compatible. Taken first to match existing Club-first mutations. |
| public.club_events | EXCLUSIVE through schema COMMIT | Drains/blocks Event writers and row-locking reads; plain SELECT remains compatible. |
| original cancellation requests | ACCESS EXCLUSIVE through schema COMMIT | Blocks even ordinary request reads briefly while uniqueness/indexes/triggers change. |
| new tables / FK and index DDL | Normal transactional DDL locks through COMMIT | No client grants; indexes and initial projection copy still scan existing original requests. No guarantee of an instantaneous cutover on a large hosted table. |
| separate backfill | Ordinary table access + Club/Event/request row locks per 50-row transaction | No explicit broad EXCLUSIVE locks; same Club's workflow can wait on that Club row until the small batch commits. No venue/reservation locks or Event/bookings writes. |

Keep the broad schema locks for the short atomic constraint/trigger cutover: weakening their mode without native concurrency proof can admit lock upgrades against in-flight Club-first writers. The expensive evidence scan is what was safely separated. A 5-second lock timeout fails and rolls back if the cutover cannot obtain its locks; it does not cap total transaction execution time. Run during a controlled staging maintenance window, inspect row counts/long-running transactions, and retain normal backup/recovery procedures. There is no new scheduler.

### Read-only diagnostics

- **Before installation:** `supabase/diagnostics/preview_club_event_cancellation_request_lifecycle.sql`. This complete BEGIN READ ONLY / COMMIT script requires the pre-existing Phase 5 and cancellation schema only. It saves original RPC ownership/ACL metadata and predicts every original request's outcome, evidence audit/revision, boundary timestamp and old/current schedule. Requests without exact proof stay pending. It writes nothing and takes no explicit row/table locks (ordinary SELECT AccessShare locks still apply). Results are private project-owner administrative data. It enforces PRE-INSTALL usage with a read-only catalog guard and rejects execution after the outcomes table exists; it is not a post-install outcome reader; do not use it later to reinterpret withdrawn/resolved rows. A preview is a snapshot, never a binding promise against later concurrent changes.
- **After installation/backfill:** `supabase/diagnostics/verify_club_event_cancellation_request_lifecycle.sql`. Read-only owner/definer/search_path/ACL/RLS checks, original-function comparison, uniqueness definitions, zero outcome/index conflicts, and unclosed-work counts grouped by authoritative state. A terminal row in the work index is an explicitly supported maintenance backlog, not an active cancellation demand. It cannot appear in public pending reads or permit withdrawal. Time passing by itself cannot fire a PostgreSQL trigger; cleanup requires the existing maintenance flow or explicit new reconciliation, not an installed scheduler.

### Exact execution order

1. Keep all installed Phases 1–6, venue/media/review/cancellation dependencies and `20261203000100_club_leader_event_dashboard_published_view.sql` unchanged.
2. As project owner, manually run only the pre-install READ ONLY preview/catalog snapshot and review predictions, especially the reported Event. No live diagnostics were executed by this agent.
3. Manually apply reviewed `20261204000100_club_event_cancellation_request_lifecycle.sql` alone; wait for COMMIT/schema reload. If it fails, investigate/rollback instead of partially applying statements.
4. In **separate** transactions, manually run reviewed `supabase/maintenance/reconcile_club_event_cancellation_requests.sql`. Start both cursor fields NULL. Each successful batch prints its last_club/last_event; copy both into the next invocation until examined=0. The script is owner-only by existing private-schema/function privileges. Do not fake an administrator JWT in SQL Editor. The public alternative is the verified issuer/admin API `reconcile_club_event_cancellation_requests(limit,event_id)` in an already-authorized session, targeted by Event to avoid unfiltered batch starvation.
5. Run the post-install read-only verification. Confirm original functions keep their exact owners/ACLs and SECURITY DEFINER settings, new public writers and trigger wrappers are postgres-owned fixed-search_path definers, and no client table privileges/policies were added. Check that outcomes and unclosed pointers never coexist for the same request.
6. Validate historical predictions through authorized reads, then stage the matching frontend. Browser-test issuer versus other administrator, Leader, Officer and student, Published/Needs Attention/History, withdrawal/conflict/privacy and original reasons. Repeat preview if an uncertain historical case changed meanwhile; do not manufacture missing audit history.
7. On disposable staging Events, exercise independent-session duplicate issuance, withdrawal/approval/cancellation races and lock timeouts. Recheck booking/registration/freeze/outbox history remains unchanged by withdrawal. Verify natural end, exact freeze deadline and inactivity deadline before and after materialization. A genuine administrator approval still requires real external availability verification.

### Validation for this audit

Actual local SQL ran in both supported btree_gist configurations (`extensions`, preinstalled `public`). The runner executes the READ ONLY preview against original-schema fixtures, checks direct and wrapped administrator audit formats, proves schema installation creates zero outcomes, runs the separate backfill twice for idempotence, compares every preview outcome with actual reconciled state, and compares original RPC owner/ACL/SECURITY DEFINER/search_path metadata exactly before/after. New boundary tests cover natural timestamp-derived completion, direct maintenance completion, exact freeze/inactivity cancellation boundaries, pending-read exclusion, withdrawal denial, correct effective_at, immutable single outcomes, client grants and RLS. Existing broad local SQL regressions remain enabled.

No frontend implementation changes were needed for this audit. Build, lint and the full 38-test frontend suite passed. Hosted SQL, native independent-session concurrency and browser rendering were not executed; PGlite is serialized and does not prove native race freedom. The proposed migration and separate maintenance procedure are ready for independent review and controlled staging, not an assertion of live success.

---

## Files changed by the pre-deployment audit

- `supabase/migrations/20261204000100_club_event_cancellation_request_lifecycle.sql` — proposed migration only.
- `supabase/diagnostics/preview_club_event_cancellation_request_lifecycle.sql` — new, READ ONLY pre-install preview and catalog snapshot.
- `supabase/diagnostics/verify_club_event_cancellation_request_lifecycle.sql` — new, READ ONLY post-install checks.
- `supabase/maintenance/reconcile_club_event_cancellation_requests.sql` — new, optional independently reviewed owner-only bounded data backfill; NEVER run by this agent against hosted Supabase.
- `supabase/tests/club_event_cancellation_lifecycle_backfill.sql` — real administrator-approval audit fixture added.
- `supabase/tests/club_event_cancellation_lifecycle_boundaries.sql` — new lifecycle/ACL/RLS/boundary tests.
- `supabase/tests/run_club_home.cjs` — preview, schema/backfill separation, metadata comparison and extra tests.
- `docs/event-cancellation-request-investigation.md` and `docs/ui-redesign-progress.md` — synchronized findings, results and manual rollout order.

No frontend files or previously installed migrations were changed in this audit.

## Historical investigation (former policy; retained for provenance)

# Cancellation request after approved arrangements — investigation

Date: 2026-12-03. Local source/tests only; no hosted SQL, Event or student records accessed or mutated.

## Finding

The reported visibility follows the current backend rules, rather than stale client classification. It is a **persistent original request with insufficient presentation context**. A later approval is not an implemented resolution event.

- `20261129000700_club_event_cancellation_requests.sql` stores an immutable request with `UNIQUE(event_id)`, original effective revision ID, expected Event version, administrator identity/name snapshot, reason and timestamp. UPDATE/DELETE are rejected. One request is allowed per Event permanently.
- `request_club_event_cancellation()` checks the supplied expected version under club → Event locks **when issuing** the request. The stored version/revision describes its original basis; it is not an expiry condition.
- `get_club_event_cancellation_requests()` derives pending/event_cancelled/event_completed from the Event's database-time lifecycle state. It does not compare captured/current revision or version, and does not resolve a request on arrangement approval.
- `get_club_leader_event_dashboard()` deliberately classifies active/started/frozen Events with a recorded request into Needs Attention before normal Published classification. Terminal Events remain History. Filtering/pagination happen on the server; no client regrouping was introduced.
- Phase 5 `revise_published_club_event()` / `review_club_event_revision()` do not update or resolve cancellation requests. Approval can atomically activate new arrangements/bookings while the request remains pending. A pending/rejected revision does not change effective arrangements at all.
- No withdrawal, resolution, acknowledgement, Leader decline or reissue RPC exists. A Leader may inspect the notice without cancelling, or use the existing authorized cancellation flow. No record of acknowledgement is invented.

Consequently the four facts can all hold: Event published; original cancellation request pending; a newer approved effective revision; Event not cancelled. The request reason is free text, so interpreting “need venue” as automatically resolved would invent a business rule. A mere version mismatch would also hide requests after unrelated freeze/resume operations and is not a valid correction.

## Safe frontend correction

- Pending notices now say **University cancellation request pending** and retain the original reason, administrator and request date.
- Authorized context is loaded through existing lifecycle and review-display RPCs. Only an approval for the **exact currently effective revision** can add: “This request was submitted before approval of the currently effective Event arrangements.” The text identifies it as the original request, not a new demand against revised arrangements. This is chronology, never inferred resolution.
- Pending/rejected proposals are never used as effective approval context. No conclusion is drawn from latest row ordering, Event updated_at, Event version growth alone, or a newer submitted revision.
- Current Event version and, where appropriate, current status/effective schedule are displayed. Dashboard already shows its effective schedule/status, so the notice adds compact version/approval context rather than duplicating the full arrangements.
- Cancellation rows no longer receive an unconditional Action Required label. Cancel Event remains a single permission-checked action. If the server says cancellation is unavailable, the page explains that the Leader may review without cancelling.
- Administrator Management preserves request history and duplicate prevention while showing the subsequent effective approval context. No new cancellation, withdrawal, resolution or acknowledgement action exists.
- Missing/non-authorization context failures preserve the independently authorized original notice without claiming it is resolved. Authorization failures clear protected reads. Missing approval metadata simply omits chronology. No private profiles, account identifiers or internal university verification references are exposed.

No installed migration or RPC signature was changed. No backend change is necessary to show this honest context.

## Policy / migration proposal requiring review

If university administrators should be able to retire arrangement-specific cancellation requests, add an **explicit administrator decision**, not automatic resolution by timestamp or any approval:

1. Keep the original request immutable. Add a private, append-only request-resolution record bound to request ID, Event ID, current expected Event version and exact effective revision. Record verified deciding administrator, reason, decision and timestamp. Enable RLS with no client write grants and fixed-search-path SECURITY DEFINER RPCs with role rechecks.
2. A resolution/withdrawal RPC must lock club → Event → request/related record, recheck administrator eligibility and version, reject stale decisions and duplicate resolution, and never change Event status, freeze metadata, reservations, registrations or invitations.
3. Default revision approval continues leaving requests outstanding. If resolution is ever offered alongside approval, require a distinct deliberate administrator choice and reason bound atomically to the approved revision; never infer it from an issue's free-text reason.
4. Extend authorized request reads/dashboard classification to expose the explicit resolution and remove only **resolved** outstanding indicators. Keep original reason/date, resolution history and terminal Event history. Current Leaders inherit read access on succession; outgoing Leaders/Officers/ordinary students remain excluded.
5. Keep the permanent one-request-per-Event rule initially. Permitting a new request after resolution is a separate policy/index/workflow decision. Do not quietly drop UNIQUE(event_id).
6. Review the response compatibility strategy and frontend rollout together: new status enums can make old validators reject responses. No client should interpret a resolved original request as a reissued pending demand or as an actually cancelled Event.
7. Test authorization/revocation, mixed role accounts, stale versions, concurrent resolution/approval/cancellation, rollback, unchanged bookings, immutable original rows and history, terminal states, succession and old clients in both supported configurations.

This is a migration **design proposal only**. No resolution table, statuses, RPCs, grants, triggers or migration SQL was implemented. Review the intended policy before authoring/installing a new additive migration.

## Validation and live limits

The local SQL regression recreates: original on-campus approval → cancellation request → pending revision → rejected revision → approved corrected schedule → freeze → resume → explicit Leader cancellation. The request row remains byte-for-byte JSON-equivalent throughout; original snapshot revision/version differ from the new effective revision/version; Needs Attention remains authoritative; duplicates remain rejected; superseded/released booking history is preserved. Only explicit cancellation produces event_cancelled in the read projection.

Frontend fixtures cover both administrator and Leader notices, exact effective approval versus pending/rejected/unchanged contexts, frozen/resumed states, terminal history, permission-hidden cancellation, no Action Required demand when no response is available, privacy/account switching and no automatic request mutations.

Build/lint/full-suite results are recorded in docs/ui-redesign-progress.md. Actual rendered browser checks and the specific hosted Event's records were not independently inspected. The user-reported sequence is consistent with verified source behavior and isolated SQL execution; no hosted fix is claimed.
