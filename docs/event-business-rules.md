# Finalized CampusLink Event rules

This reference governs the local, unapplied Event Execution upgrade. The [complete audit](event-system-complete-audit.md) describes the baseline that preceded it.

## Lifecycle and timing

| Transition | Authority and timing |
| --- | --- |
| Draft to published | A current Leader saves and submits exact immutable on-campus arrangements for university review, or publishes eligible off-campus arrangements. The effective revision and required reservation activate atomically. |
| Upcoming to awaiting commencement | At effective scheduled start, an uncommenced Event pauses new registrations, walk-ins, invitations and acceptance. Valid pending invitations reserve places and recipients can decline. |
| Actual commencement | Verified current Leader only. Earliest is scheduled start minus 30 minutes or the beginning of approved on-campus preparation, whichever is later. Latest is strictly before scheduled end. Latest effective arrangements and an active matching booking govern. No synthetic actual start. |
| Ongoing | Leader's registration and attendance settings apply. Student withdrawal is closed at the earlier of actual commencement and scheduled start. A subsequent freeze cannot reopen it. Organizer withdrawal/removal also requires pre-start, unfrozen operation. |
| Freeze and resumption | Before commencement, freeze cutoff is scheduled start, with the existing reclamation and approved replacement path. After commencement, freeze cutoff is scheduled end. Operational switches close and must be reopened by the Leader after authorized resumption. Booking remains allocated and historical attendance survives. No revision or venue reclamation after actual start. |
| Completion or cancellation | Scheduled end immediately closes operation. Leader may complete early after actual start; holds remain through scheduled occupancy and cleanup. Cancellation atomically preserves cohorts and history and releases the active booking. Effective deadline cancellation wins without waiting for maintenance. Terminal Events cannot be revived. |

Starting uses the current approved arrangement. A current pending revision is identified at start by exact base revision and Event version; the pending record remains in history as **Superseded by commencement**, without a fabricated university decision. Starting advances the Event version. Review and start share the Club → Event lock, so whichever commits first invalidates the other action's stale version.

## Admission and invitations

| Mode | Student self-registration | Walk-in | Invitation |
| --- | --- | --- | --- |
| Free open | Eligible students | Authorized organizer with consent | Authorized organizer may reserve a place |
| Paid open | Eligible students | Authorized organizer with consent | Authorized organizer may reserve a place |
| Free invitation-only | Via own valid invitation | Issue an eligible invitation for the student to accept | Account-bound acceptance |
| Paid invitation-only | Via own valid invitation | Issue an eligible invitation for the student to accept | Account-bound acceptance |

Fees are informational. Payment arrangements are handled by the Event organizers outside CampusLink. Registration does not confirm that payment has been received. Membership, audience, verified identity, consent, duplicates and capacity remain server checked. Valid invitations reserve capacity plus confirmed registrations count as occupied. Temporary closure preserves valid reservations and allows decline. The existing suspended-club exception remains limited to valid offers for unfrozen, uncommenced Events strictly before scheduled start. No new invitations or walk-ins in suspension.

The default expiry is 12 hours capped at approved scheduled end. Options are 12, 24 or 48 hours (capped at end), scheduled start, scheduled end and custom Malaysia-local time. Custom values must be strictly after issuance and no later than scheduled end. Scheduled start is available only while still in the future. No maximum smaller than approved end is imposed on custom selection. Issuance uses database time after acquiring locks. A private monotonic cap stores earlier approved end times for still-pending offers, so a later extension never restores a reduced expiry. Original issued timestamps and historical expiry snapshots are retained. Existing reduced offers are never extended. Legacy pre-upgrade pending offers extending beyond the current end get an effective cap at cutover.

## Roles and private attendance

| Authority | Access |
| --- | --- |
| Verified student | Authorized discovery and own registration, invitations, receipt history and personal attendance only. |
| Propose Events | Eligible Officer can create a concept if there is a Leader and can read/edit/cancel their own eligible proposal. No Leader arrangements or decisions. |
| Invite Event Participants | Eligible Officer can search eligible recipients, choose permitted expiry, issue pending offers and read the invitation queue. |
| Withdraw Issued Invitations | Eligible Officer can read and withdraw their own still-actionable invitations only. |
| Remove Event Participants | Eligible Officer gets the authorized confirmed roster/search and pre-start reasoned removal. |
| Register Walk-in Participants | Eligible Officer can use scoped search and register with consent where open; cannot check in unless also granted Manage Attendance. |
| Manage Attendance | Eligible Officer gets scoped participant search, check-in and attendance history. No corrections or session controls. |
| Current Leader | All eligible organizer operations plus proposals review, arrangements, commencement, operational settings, correction, early completion, cancellation and history. Inactive-club access to execution history is read-only. |
| Verified platform administrator | Official reviews, venue management and administrative lifecycle. Administrator eligibility does not confer participation or attendance authority. |

Appointment upgrade grants the four previously implicit permissions to existing verified, accepted Officers whose membership term remains eligible at installation. New appointments default to all six off. The attendance and walk-in columns initialize false when first introduced. The upgrade records each legacy assignment as a system audit entry. Subsequent saves retain all six explicit values and append the deciding Leader to the audit. Appointment, membership, verified identity, club state and leadership are rechecked at access or mutation. Officer grants do not expand audience membership or club membership-management powers.

Personal attendance returns only a status for the caller who has a registration for that Event. An unreversed check-in survives a later registration state change, club departure or Event cancellation. A correction appears as corrected if there is no valid check-in after considering registration history. Otherwise tracking yields either not tracked or not checked in, with incomplete-tracking context. Other students, organizer names and correction reasons are absent. The history uses existing access checks and private tables have no client grants.

## Event Updates and maintenance

New ordinary operational notices go to confirmed participants and eligible valid pending invitees at the effective time. Reclamation explicitly includes the current verified Leader. Cancellation uses existing recorded affected cohorts, keeping terminal notice history and returning a generic message where full Event access is unavailable. Previously delivered receipts remain recipient-bound. Details are reauthorized at read time. Former recipients without current access can read a generic historical notice; it cannot restore restricted arrangements or assert a current Event state. Duplicate recipients are eliminated by the per-status receipt key. Starting is an execution journal entry.

The local migration adds `public.run_club_event_maintenance(integer)`, executable by service role and the owner, with no ordinary client EXECUTE. Existing manual administrator reconciliation remains. Use a single supported scheduler and call batches of 20 (maximum 50), about once per minute initially. Each batch locks Club then Event, uses SKIP LOCKED and checks fresh server time. It handles scheduled completion, deadline cancellation, expired/invalid offers, hold release/cleanup and terminal cancellation-request settlement. Existing state/unique guards make successive runs safe. No scheduler declaration was found in local migrations. Hosted scheduling is unverified.

After authorized staging installation, confirm pg_cron availability and whether an existing reconciliation job already exists. If using Supabase Cron, schedule `select public.run_club_event_maintenance(20);` from an authorized project-owner context and keep credentials out of clients. Monitor last success, processed count, backlog age, and missed notices or held bookings against due records. Alert if several runs fail in succession or due backlog grows. Inspect errors and rerun bounded batches after recovery. Do not update terminal Event timestamps or manually release bookings as a workaround. No hosted configuration was created by this change.

## UI and rollout

The real application retains one Manage Event workspace with Overview, Arrangements, Participation and History. Server-derived flags gate invitation, roster, walk-in and attendance sections independently. Current schedule and venue are grouped in Overview; forms remain contextual. Administrators retain separate official review and venue-calendar workspaces. Student Event Details and My Events show personal attendance, with pending commencement explained in Detail and paid admission separated from mode. The standalone sandbox simulates key transitions and does not persist, run SQL or use Supabase.

1. Verify the installed dependencies, including the venue buffers, operating-hours and integrity execution context, `20261203000100`, `20261204000100` and `20261204000200`. Preserve the installed versions.
2. Review and install only the updated unapplied [20261204000300 migration](../supabase/migrations/20261204000300_club_event_execution.sql) in staging. This adds RLS-protected execution/audit/expiry state and performs appointment and legacy-offer cap initialization. Schedule installation away from peak activity due to schema locks and the pending row scan.
3. Run the consolidated [read-only verification script](../supabase/diagnostics/verify_club_event_execution.sql), then exercise the matching frontend with disposable fixtures. Check all six roles, issued and shortened invitations, effective freeze/booking history, notification cohorts and revoked access. Use independent PostgreSQL connections for capacity, approval vs start and freeze vs attendance.
4. Verify desktop and mobile browser layout and production maintenance prerequisites before release. Hosted correctness, recurring jobs and independent-session contention require separate verification.

### Final pre-installation consistency audit (8 December 2026)

- Recipient and organizer invitation reads classify pending rows against effective expiry. Reconciliation and cancellation use the same cutoff; a capped offer that expires first is recorded as expired. A cancellation that took effect first retains its historical precedence. The original issued expiry is retained, and the database checks decision timestamps against the cap.
- Lifecycle batches call the invitation reconciler, which invokes lifecycle maintenance before processing offers. The limit applies to Events processed after acquiring their locks. Locked candidates are skipped, and scheduling-only completion candidates must be unfrozen. This avoids repeatedly selecting locked or non-actionable rows ahead of other work.
- Legacy proposal edit and cancel use the same Propose Events check before and after acquiring locks. Reads share that permission gate. Frozen Event image access now requires an explicit Event management grant or another existing authorized path. Ordinary Officer-audience access to unfrozen Events is preserved.
- The consolidated script still returns eight checks. It now verifies the expiry decision guard, more private helper privileges and the consistency of effective invitation history. No client or personal data is returned.
