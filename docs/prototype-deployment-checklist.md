# Prototype deployment checklist through Phase 4A

No hosted migrations or Auth changes have been applied for this review. The SQL below is for the owner to run only after independent approval. Update migration tracking after each successful transaction. If a migration version is already installed, verify its result and continue without replaying it.

## 1. Hosted prerequisites and private schema

First follow the [Phase 4A security review and recovery gate](phase-4a-security-recovery.md) and use its [installation ledger](prototype-installation-ledger.csv). Then open a fresh SQL Editor tab as the project database owner and run [Batch 3 catalog preflight](../supabase/diagnostics/preflight_prototype_batch_3.sql). Require every prerequisite and Overall to pass. This diagnostic returns table and column metadata and effective grants. It reads no student, message or audit rows. Verify the Marketplace column types and status values against the existing contract. Review direct API grants for the listed private relations. If the SQL session returns no API schema setting, verify the exposed schema list in the Supabase dashboard. Keep `campuslink_private` outside that list. [Supabase Data API guidance](https://supabase.com/docs/guides/api/securing-your-api)

Use dedicated test accounts for the hosted smoke checks. Verify existing approved Event/club/venue functions including Event execution version `20261204000300`, the membership and Officer role checks, and the existing Marketplace Storage policy. Restore validation and a workable backup are still owner-side prerequisites. Consult the existing Auth runbook for confirmation settings and the optional signup hook. Applying database migrations leaves Auth settings unchanged. [Authentication runbook](authentication-onboarding-requirements.md)

## 2. Ordered SQL Editor execution

Use a separate fresh SQL Editor tab for each entire file. Keep its transaction boundaries intact. Stop after the first unexpected result. The manual order is deliberate. Keep Marketplace unavailable to normal traffic during the review and the coordinated frontend cutover. The previous frontend still calls the legacy seller RPC and sends initial status explicitly. Run Attendance during a quiet period, apply Profile and Marketplace ACL changes in the approved window, and allow extra time for the backfill in the Storage migration. Do not use unrestricted CLI push or include deferred identity-photo migrations.

| Order | File under `supabase/migrations/` | Before and after |
| --- | --- | --- |
| 1 | `20261205000000_profile_identity_hardening.sql` | Check actual absence with the profile ACL diagnostic and named policy/helper fingerprints. Reuse the reviewed file unchanged. Verify Profile and effective grants with the [security verification](../supabase/diagnostics/verify_marketplace_security.sql). Keep protected fields closed during recovery. |
| 2 | `20261211000100_club_event_attendance_roster.sql` | Run the Attendance preflight and Event execution verification first. Run roster verification afterward. Schedule the approved maintenance window for index creation. Attendance remains independent. [Attendance runbook](event-attendance-roster-proposal.md) |
| 3 | `20261212000100_student_entry_requirements.sql` | Verify profile completion fields and helper privileges. Leave optional hosted Auth changes pending separate approval. |
| 4 | `20261212001000_marketplace_database_security.sql` | Requires Profile and Student Entry. Verify exact hosted seller/ACL baseline. Adds listing eligibility and scoped seller reads. Verify Database and privilege sections. Retain hardening during recovery. |
| 5 | `20261212001100_marketplace_storage_security.sql` | Requires Marketplace database security. Confirm private bucket, approved existing operation helpers and object columns. Adds reference tracking, validation and restrictive guards. Verify Storage section and Overall. Retain the registry and private guards during recovery. |
| 6 | `20261212000200_academic_forums.sql` | Requires Student Entry. Run [Forums verification](../supabase/diagnostics/verify_academic_forums.sql). |
| 7 | `20261212000300_campuslink_messaging.sql` | Requires Student Entry and existing Club and Marketplace dependencies. Run [Batch 2 preflight](../supabase/diagnostics/preflight_prototype_batch_2.sql) before this file if Batch 2 is absent. |
| 8 | `20261212000400_club_communication_reads.sql` | Requires Messaging. |
| 9 | `20261212000500_university_announcements.sql` | Run [Batch 2 verification](../supabase/diagnostics/verify_prototype_batch_2.sql) after this file. |
| 10 | `20261212000600_messaging_capabilities.sql` | Requires Batch 2 Messaging and Club Communication. The shared authorization check and retry integrity column are installed together. |
| 11 | `20261212000700_home_club_activity.sql` | Requires existing Club membership and the moderated post reader. |
| 12 | `20261212000800_administrator_inspection.sql` | Requires existing Auth, Profiles, Marketplace and administrator authority. |
| 13 | `20261212000900_administrator_audit_reads.sql` | Requires archived Forum, university announcement, venue buffer and existing Club/Event audit sources. |

Run [Batch 3 verification](../supabase/diagnostics/verify_prototype_batch_3.sql). Require Overall to pass, then check the API schema cache and use the live roles to verify member-only actions, ordinary-student denial of every new administrator RPC, student directory list/detail data scope, deduplication of official conversations, revocation, protected Marketplace images, and announcement history. GitHub screenshots use synthetic data.

## 3. Local verification and rollback

The isolated native PostgreSQL 17 runner uses two concurrent sessions and a third session that confirms each contender is waiting on an actual database lock. Run `node supabase/tests/run_batch_3_native.mjs <local embedded-postgres entry> [loopback port]` from the repository. It creates a disposable UTF-8 cluster under ignored `temp/` and exercises synthetic membership, leadership, Officer and administrator revocation, Marketplace status transition, retry deduplication, unread state, announcement publication, and the Forum archive/edit race. The PGlite regression runner checks projections and ACLs as a separate suite.

If setup fails, stop before the next file and identify the committed version. For a frontend rollback, restore the last verified build. To close new reads during an incident, revoke authenticated execute from the new public RPCs listed in the Batch 3 verification file using its exact signatures. Keep the old migration definitions and protected data. Restoring replaced Batch 2 Messaging functions requires an explicit rollback migration using their original definitions from version `20261212000300` and the original contacts definition from `20261212000400`. Keep the new digest column if writes have already occurred. Use the Attendance, Forums and Batch 2 rollback sections for earlier stages. No change to Storage policy is required by Batch 3.

## Coverage and policy limits

- Students projection covers exact-domain Auth accounts, including unconfirmed email and verified profiles missing required fields. Only a requested record contains the email. Reuses owned official Messaging connections for eligible recipients.
- Marketplace inspection has current records and creation time. The existing source supplies no administrator listing-transition history. It preserves authenticated Storage reads and exposes no private threads.
- Audit logs include reviewed Club applications, Club status and leadership changes, nominations, selected Event review/revision/lifecycle entries, venue settings and buffers, Club post moderation, Forum archives and official university announcement audit records. There is no universal audit coverage. Personal membership, attendance records, group removals and private message content are excluded.
- Any future Marketplace moderation needs explicit approval. Proposed boundary for review only: authorized administrators could temporarily hide a listing, with a required reason, author notice, previous visibility/state snapshot and immutable actor/time audit. Restoration should require a reason and recheck the current seller and listing state. Permanent deletion, seller penalties and automatic account restrictions would be separate policy decisions. No moderation write or control ships here.
- Home uses a seven-day window for routine notices. Override through the frontend build setting `VITE_HOME_EVENT_NOTICE_DAYS`. Current cancellations, freezes and paused-club notices remain eligible outside the window. Event Updates retains the full history. Club activity ranks three recent authorized posts across all current clubs.
- Identity photo activation, attachments and unsupported Club joining approval states remain under separate policy. No hosted integration or genuine mobile keyboard hardware was used in local verification.

## 4. Real-account smoke tests

After separate hosted write approval, use dedicated incomplete and verified accounts, two unrelated students, a non-member, an active member, a Leader, a limited Officer, a former or expired member, two administrators and a dual-role account. Check profile completion, Forum question/reply and archive, Marketplace scoped seller/photo reads, listing conversations and persistent unread, eligible membership enquiries, invitation acceptance and group access, removal/expiry denial, Leader-only group moderation, official individual Messaging and workspace isolation, announcement publication and Home, Attendance roster and correction, and administrator inspection and audit links. Verify an ordinary student is denied every administrator read and inspect authenticated Storage interactions using both allowed and denied actors. Keep synthetic records in disposable staging where possible. Follow the existing per-feature rollback and approved forward-freeze procedures.
