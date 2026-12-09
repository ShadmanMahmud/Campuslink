# Event Updates — current evidence and remaining work

## Hosted evidence supplied by the project owner (2026-12-03)

This supersedes the earlier local-only “all live behavior unknown” checkpoint below. No new hosted access was performed by Codex.

- The inspected Event had active and frozen history. Its freeze transition was recorded at **2 December 2026, 16:03:43 UTC** (**3 December, 00:03:43 Malaysia time**).
- The freeze notice had **two outbox records for two unique recipients**. Both delivered_at values were NULL. The personal-feed RPC does not filter on delivered_at; NULL does not establish an in-app delivery failure and no delivery service was invented.
- The user subsequently saw Frozen, Resumed and Cancelled notices in Event Updates. These have meaningful positive hosted visibility evidence. Do not report that all Event Updates fail.
- Effective time-only, venue-only and combined arrangement changes remain **unverified in hosted Supabase**. Local SQL integration passes these activation paths, including approved revisions; pending/rejected revisions generate no effective-change notice.

| Notice type | Hosted evidence | Local verification |
| --- | --- | --- |
| Freeze | History, two recipient rows, user-visible notice | Real disposable SQL + frontend fixtures PASS |
| Resume | User-visible notice | Real disposable SQL + frontend fixtures PASS |
| Cancellation | User-visible notice | Real disposable SQL + frontend fixtures PASS |
| Time-only effective change | Not yet verified | Direct activation + recipient read PASS |
| Venue-only effective change | Not yet verified | University approval + recipient read PASS |
| Combined time/venue change | Not yet verified | Approved transition + recipient read PASS |
| Pending/rejected arrangements | No hosted verification requested/claimed | No effective-change notification PASS |

## Current UI and capability boundary

Event Updates now uses compact typed notification cards with one Event link, recorded effective time in Malaysia time, original notice text and a separately labeled **Current Event status**. A historical Frozen notice can coexist with a current Cancelled status without suggesting the Event is still frozen. Search or arbitrary notice-type inference was not introduced; backend ordering/pagination and recipient-only reads remain intact. No email/push or unread claims.

The current RPC does not provide authoritative previous/new schedule and venue fields. The frontend cannot derive them safely from current details or timestamps. See **docs/event-update-change-payload-proposal.md** for an additive, private, transaction-bound snapshot proposal. No migration created or applied. Existing generic arrangement notices remain readable; exact time/venue comparison awaits backend review.

The existing read-only diagnostic is still the appropriate controlled check for time/venue activation → status history → recipient outbox → the recipient's real Network response. Do not repeat broad investigation of already observed lifecycle notices or expand recipients to all viewers.

## Historical investigation notes (superseded where noted above)

# Batch 5.3 — Event Updates investigation (2026-12-03)

Local source/contract investigation only. No hosted requests, SQL execution, real roles or Event records were used. The reported live absence is **not confirmed fixed**.

## Authoritative trace

- `supabase/migrations/20261126000400_club_event_lifecycle.sql` defines `campuslink_private.lifecycle_notice()`. It inserts immutable `club_event_status_history`, then `club_event_notification_outbox` rows in the same transaction. Recipients are the UNION of confirmed registrations, pending invitation rows with `expires_at > p_at`, and cancellation-cohort students. Organizer status, club membership alone and being an audience-eligible viewer do not subscribe anyone. There is no retroactive subscription when someone registers after a notice.
- `freeze_club_event()` calls the helper with `frozen`; `unfreeze_club_event()` with `resumed`; `cancel_event_locked()` with `cancelled`. Directly activated off-campus revisions and administrator-approved revisions call it with `arrangements_changed`. A submitted but unapproved revision is not an effective change and must not produce that notice. Reconciliation can produce completion/club lifecycle notices; effective cancellation is already database-time authoritative without waiting for reconciliation.
- No later local migration replaces these notice-generation or personal notification-read functions. Existing Event photo and venue wrappers delegate into the established lifecycle paths; they do not add a second delivery system.
- `get_my_club_event_notifications()` requires a verified student, filters `recipient_id = auth.uid()`, joins the immutable status history, obtains the authorized Event projection from `event_participation_details()` and orders by outbox creation/ID before limit/offset. A backend projection failure could fail the whole RPC; no evidence of such a live error was supplied.
- `eventLifecycleApi.ts` calls that exact RPC with backend pagination. `eventTypes.ts` accepts frozen, resumed, cancelled, arrangements_changed, completed, active, club_paused and club_resumed. `StudentEventLists.tsx` does not filter notice types away; it renders the server notice, effective timestamp, notice status and current authorized Event link/status. Current Event status is distinct from the historical notice type.
- Reads refresh on focus, explicit reload and the existing 60-second refresh; account-specific local change events refresh the same account. There is no email/push delivery service or realtime delivery claim. A different logged-in user's administrator action is not an immediate cross-account browser event.

## Findings and implemented changes

The local chain supports all reported notice types. There is no demonstrated missing frontend filter, unsupported status or absent generation call to correct. The confirmed policy can explain an organizer/general viewer seeing no updates, or a newly registered student not seeing an earlier notice. It does not prove that this was the user's case.

The existing contextual help now accurately describes affected participants/invitees, rather than implying all viewers subscribe. Regression fixtures render each supported notice type. A source-contract test verifies generation calls, recipient selection and recipient-only paginated reads. These tests are not live generation/delivery validation.

The current read contract returns no original/new schedule pair. Do not reconstruct historical times from the current Event or invent old values. Existing notices link to authorized current details. An explicit authorized projection from immutable base/effective revisions would require a separately reviewed backend change if old/new time display is desired.

## Remaining controlled investigation

Using an approved test Event and disposable accounts, establish whether the student had a confirmed registration or unexpired pending invitation **at the notice time**. Confirm the change actually became effective and its transaction committed. Distinguish pending approval from activated arrangements. Then independently check: status-history row exists; recipient outbox row exists; personal read RPC succeeds/returns the row at its page; UI renders it after focus/reload. Check frozen essential-only views, cancelled/history views, authorization loss and pagination. Do not expose private reasons, tokens or account IDs in reports.

If a generation/outbox gap is confirmed for an intended recipient, propose an additive correction to the exact failing lifecycle path with transactional insertion, original recipient policy, deduplication and immutable history. If projection is the failure, propose a safe essential-only projection for the already-authorized recipient rather than granting private Event access. Do not broaden recipients or manually fabricate/backfill notices without a separate approved policy. **No database migration is justified by the available evidence and none was created.**

## Critical follow-up — real database integration evidence (2026-12-03)

The reported **hosted Event Updates failure remains unresolved**. Passing mocks were never proof of hosted generation/retrieval. This follow-up added genuine disposable PostgreSQL/WASM integration assertions to `supabase/tests/club_event_lifecycle.sql`; no hosted database was accessed.

| Change | Local lifecycle record | Local recipient outbox | Local recipient RPC | Local frontend fixture | Hosted chain |
| --- | --- | --- | --- | --- | --- |
| Freeze | PASS | PASS | PASS | PASS | Unknown |
| Resume | PASS | PASS | PASS | PASS | Unknown |
| Cancellation | PASS | PASS | PASS | PASS | Unknown |
| Direct effective time change | PASS | PASS | PASS | PASS | Unknown |
| Approved effective venue change | PASS | PASS | PASS | PASS | Unknown |
| Pending university revision | Separate immutable request; effective arrangements unchanged | No effective-change notice, as required | Previous notices only | Existing effective/pending separation retained | Unknown |

The integration fixture executes real public RPCs under authenticated roles: verified users, Leader plan/publication, a confirmed participant, an unexpired pending invitee, administrator freeze/resume, direct off-campus time revision, a move to a registered university venue with explicit local approval verification, and cancellation. The five changes produce five notices per affected recipient. Tests verify stable newest-first ordering, backend offsets/limits/empty pages, no private moderation reasons, denied direct outbox reads, and the unique `(status_history_id,recipient_id)` boundary. Unrelated viewer, nonparticipating Leader and nonparticipating administrator have empty personal feeds. Initial publication has an `active` history row but is not one of these five recipient updates: history and outbox are distinct.

Local Event suites pass with btree_gist in both supported schemas; full Club Home/media suites also pass in both configurations. PGlite executes actual SQL and RLS/function grants, but serializes sessions and stubs auth/Storage. This is not a hosted PostgREST/JWT, Storage backend, independent-session concurrency or browser-delivery verification.

### Exact missing live evidence

A safe manual script is now available at `supabase/diagnostics/club_event_updates_readonly.sql`. It was **not executed** against Supabase. The project owner must select only an approved Event and consenting test recipient. It returns notice types/times, relationship booleans and outbox existence/counts; no names, descriptions, reasons, account IDs, paths or tokens. NULL defaults expose no Event rows. It also reports function signatures/security settings/fingerprints to detect a hosted/local definition mismatch; fingerprints alone do not identify a faulty function.

1. Use authorized Event inspection to confirm the change actually became effective. A pending revision is not a time change; a rejected/failed revision cannot produce an effective-change update.
2. Match each committed freeze/resume/cancel/effective change to its status-history row using the script. No row means the failure is before/within lifecycle history, or the deployed function differs; obtain the safe mutation RPC error code and do not retry automatically.
3. If the row exists, inspect `recipient_update_exists`. Compare recipient relationships at that time, not only their current membership/registration. As-of booleans are diagnostic evidence, not a replacement implementation of historical policy. Expired, declined or cancelled invitations and later registrations need careful timestamp interpretation.
4. If the recipient outbox row exists, open Event Updates in **that recipient's own existing session**, Reload current state, and inspect the `get_my_club_event_notifications` Network response. Record RPC name, limit/offset, status/error code and notice types/count only. Never paste Authorization headers or tokens. Do not impersonate JWT claims in SQL Editor.
5. Rows in the response but absent in UI identify a frontend/response-contract failure; an empty successful response despite a known matching outbox row requires checking the session identity/project and deployed RPC. An RPC error may involve the authorized Event projection; do not resolve it by granting broad table access. The local UI has no notice-type filter and renders all supported statuses.

No backend generation, recipient, RPC or RLS defect has been confirmed. No notification migration was created or applied. A safe additive correction can be specified only after locating the failing boundary; it must retain transactional generation, recipient privacy, deduplication, effective-only changes and immutable history. If historical old/new time display is requested, that needs an independently reviewed authorized projection; current payloads do not provide old values.

### Separate confirmed frontend issue affecting revisions

The attached PHOTO_REVALIDATING report was independently reproduced locally. A focus refresh while dismissing native revision confirmation changed the photo preparation handle to a revalidating closure before the submit flow read it. That error is thrown before the Event revision RPC; such an attempt creates no effective change and therefore no arrangement-change notification. This can explain a failed time-change attempt, but **does not explain missing freeze notices or prove the cause of any successful hosted change's missing update**. The local fix and no-retry behavior are recorded in the progress ledger. Hosted before/after verification remains pending.
