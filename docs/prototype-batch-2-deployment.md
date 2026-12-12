# Prototype Completion Batch 2 deployment review

Hosted deployment requires explicit owner approval. The source and isolated tests use the repository definitions. Confirm hosted fingerprints and effective privileges before scheduling production.

## SQL Editor sequence

1. Verify the already applied Events, Club posts, Club membership/leadership and officer prerequisites. Keep `campuslink_private` outside the Data API exposed schemas. Confirm the Marketplace table column types, lifecycle values `Available`, `Reserved`, `Sold` and seller ownership against hosted metadata. Confirm existing membership issuance and that there is no separate approval policy deployed. Keep the existing email confirmation settings. [Supabase API exposure guidance](https://supabase.com/docs/guides/api/securing-your-api)
2. Attendance is independent. After Events execution version `20261204000300`, run its [preflight and execution runbook](event-attendance-roster-proposal.md), then apply `20261211000100_club_event_attendance_roster.sql`.
3. Apply `20261212000100_student_entry_requirements.sql`. Keep the optional Auth hook and OTP rollout under the separate [Auth approval and verification flow](authentication-onboarding-requirements.md).
4. Apply `20261212000200_academic_forums.sql` and run [Forum verification](../supabase/diagnostics/verify_academic_forums.sql).
5. Run [Batch 2 read-only preflight](../supabase/diagnostics/preflight_prototype_batch_2.sql). Require every row to pass.
6. Open separate fresh SQL Editor tabs and execute each entire migration in order. Record each version through the project’s migration tracking process after success.
   1. `20261212000300_campuslink_messaging.sql` — messaging tables, read tracking, reports, RPCs and one official group per existing or newly approved Club. The backfill and trigger are installed together.
   2. `20261212000400_club_communication_reads.sql` — aggregate summaries and scoped contact projections.
   3. `20261212000500_university_announcements.sql` — university announcement publication and audit history.
7. Run [Batch 2 read-only verification](../supabase/diagnostics/verify_prototype_batch_2.sql). Require every row to pass. Confirm the Data API cache sees the signatures. Smoke-test with dedicated accounts before release. Compare student, representative, Leader and administrator access. Include a second unrelated administrator, an unrelated student, an incomplete account, an expired member, and a newly accepted member. Test revoked access directly in the RPC and browser. Test available, reserved, sold and deleted listings, send retry, opening an inbox without reading a thread, archive redaction and quiet Home.
8. Identity photo validation, worker deployment, attachment Storage and recipient-scoped thumbnail access are independent and deferred. The current interface uses initials and trusted workspace icons. Existing approved Marketplace and Event media use their existing permission checks.

## Native PostgreSQL concurrency checks

Use an isolated, migrated native PostgreSQL database and supported fixture actors. Open two connections in Read Committed. In each connection set the test claim with `select set_config('request.jwt.claim.sub', '<synthetic UUID>', true);` after `begin;`. Use the corresponding user or administrator JWT via API smoke tests separately.

- Hold a club row lock through an existing membership removal or leadership change transaction. Start a group send or Leader moderation from the old actor in the second connection. Commit the first transaction and verify the pending operation observes the changed authority. Reverse order and verify the later read denies history. Repeat with officer invitation permission revocation for the club context.
- Hold a row lock while changing a listing to Sold or deleting it. Start a send in the second connection. Commit the listing change and verify the send fails. Repeat for an administrator role removal.
- Submit the same UUID twice concurrently to the same conversation. Expect one stored message and the same returned ID. For different messages submitted concurrently use a common existing thread and inspect stable history order.
- Mark one identified message visible while a different incoming message commits. Verify the second message remains unread. Open a group from both routes and confirm one private read state. Confirm cross-group parents are rejected.
- Race publishing and editing the same expected announcement version. Expect one accepted mutation and one stale-version error, with one matching audit record. [PostgreSQL row locks](https://www.postgresql.org/docs/17/explicit-locking.html)

The disposable PGlite runner executes the same SQL but serializes transactions. Run it with `CAMPUSLINK_TEST_MESSAGING=1` and `node supabase/tests/run_club_home.cjs <local PGlite module path>`. Native concurrency and hosted Storage remain separate verification tasks.

## Recovery

If deployment fails, stop before the next migration and inspect which transaction committed. Preserve the protected data and audit history. Roll back the frontend to the previously verified release. As an emergency write freeze, use a reviewed migration to revoke authenticated execution of `campuslink_message_mutation`, `open_campuslink_message` and `save_university_announcement` using their exact installed signatures. For a privacy incident, revoke the related read RPC grants as well, including directory projections. Keep the private schema closed. Restore prior grants only after independent review. Attendance, student entry and Forums each retain their own recovery instructions. No Storage changes are needed for this batch.

## Known boundaries

Open membership and Restricted invitation acceptance are the authoritative current joining models. Restricted includes the Leader and Officers with actual issuance authority. The source has no independent request/approval queue or distinct Leader-only or Officer-to-Leader policy selector. Keep payment external and review any extra states and migrations separately. A group message never creates membership. Report inspection is limited to submitted evidence and currently visible message text. There is no report resolution write, global moderation inbox for conversations, group mute, recipient read receipt, attachment upload or background push notification.
