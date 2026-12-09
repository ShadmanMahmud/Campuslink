# Event execution and attendance

The predeployment finalization supersedes the earlier paid open, delayed commencement, legacy Officer and invitation statements below. See [Finalized CampusLink Event rules](event-business-rules.md) for current behavior, maintenance and rollout.

## State and timing

The existing published, frozen, cancelled and completed states retain their booking and deadline meaning. A private one-per-Event execution row records actual commencement, actor, exact effective revision, current registration and attendance settings, and optional actual early completion. The append-only journal contains original settings, later changes, walk-in source and consent attestation, check-ins and corrections. Existing Events receive no synthetic commencement, completion, attendance or permission rows.

The server computes earliest initiation as the later of the effective scheduled start minus 30 minutes and an on-campus booking's start minus its authorized preparation buffer. An active matching university booking is mandatory. Clocks use the database and mutations sample time after taking the existing Club → Event locks (and venue lock for commencement). The window includes its exact lower endpoint and excludes scheduled end. An uncommenced Event inside the scheduled interval reads Awaiting commencement, with actual commencement required for Ongoing. It can reach scheduled completion without commencement or attendance.

## Registration, attendance and permissions

Eligible student registration remains available before and during operation until scheduled end, early completion or administrative interruption. A Leader can reopen registration after commencement, subject to the same audience, club, eligibility, mode and capacity rules. Frozen and closed Events block invitation acceptance but retain valid reserved offers until expiry, disqualification or terminal closure. Declining an offer remains available. The existing suspended-club exception permits acceptance of an already-valid offer before scheduled start and actual commencement, provided the Event is unfrozen and its deadline has not passed. No new offers or walk-ins are allowed in suspension. New invitation issuance retains the existing eligible organizer authorization. Invitation-only walk-ins must use an authorized invitation which the student personally accepts. Paid open Events use organizer-assisted admission. Paid open self-service registration remains blocked. All fees remain informational and external.

Open Events, including those with an informational fee, allow a verified eligible walk-in with the organizer's affirmative consent attestation. The server records who made the attestation and when. CampusLink cannot independently verify what the parties said in person. Existing reserved invitations remain recipient-bound. Combined registration and check-in acquires the same Event lock as self-service registration and checks both permissions. If attendance fails, the entire transaction rolls back. Self-service registration writes no attendance.

Manage Officers provides separately assignable Manage Attendance and Register Walk-in Participants flags on accepted appointments. Both default false. Changes lock the Club, preserve an immutable permission audit and require the verified current Leader. Mutations recheck current accepted appointment and membership, so removal or succession applies to later actions. Existing invitation-management and posting permissions do not imply the new permissions.

Attendance stays disabled until expressly enabled for an actually commenced Event. Only the Leader controls the session. An authorized check-in refers to an existing confirmed registration. Active check-ins are unique under the Event lock, and corrections append a reasoned reversal which preserves the original entry. The Leader may correct an erroneous check-in during the operational interval, including during a pause. Officers cannot reverse check-ins, and terminal history is read-only. A corrected record allows a later genuine recheck.

Search requires three name characters or an exact Student ID. Attendance searches confirmed Event registrations only. Walk-in search returns eligible unregistered students, suppresses ambiguous IDs and requires exact ID when names are duplicated. It returns names and internal selection references without returning student numbers or email addresses. Unrelated students and Officers without the relevant permission cannot search. Attendance details remain organizer-only.

Current check-in and walk-in counts describe confirmed registrations. Historical attendance counts distinct students with an unreversed check-in across all registrations, regardless of later withdrawal, removal or Event cancellation. A re-registration does not erase an earlier valid check-in or count the student twice. Occupied places include valid pending offers. The missing-check-in count measures registrations without a current check-in, not absence. The UI does not present a rate because sessions may be partial. The journal preserves earlier check-ins even if they are reversed. Events with no enabled session display Attendance Not Tracked.

## Lifecycle and booking agreement

An actual start never changes the scheduled dates in an approved revision. Both direct revision and administrator activation reject arrangement changes after commencement. Starting bumps the existing Event version, which also makes pending revisions based on an older version stale.

Freeze, inactivity and cancellation close commenced operational settings and preserve records. Authorized resumption requires the Leader to reopen each setting separately. Before commencement there are no Leader-controlled settings to restore. Existing freeze deadlines still govern. Before commencement a freeze uses the original scheduled start. After commencement it uses the approved scheduled end. Venue reclamation and arrangement changes are prohibited after actual commencement.

Early completion persists the terminal status and completion time, closes invitations, fulfills existing end-of-event behavior for cancellation requests, and sends a completion notice through the existing outbox. On-campus early completion retains the active booking and buffer allocation. Existing maintenance releases that reservation at scheduled end and preserves the existing cleanup buffer enforcement. If maintenance is delayed, the allocation remains conservatively held. No scheduler is installed.

## Scheduled-start use inspected

The original participation migration uses scheduled start in the state function, invitation validity, organizer actions, self-registration, self-withdrawal and My Events withdrawal flags. The lifecycle migration also checks scheduled start in revision submission/approval, freeze tickets, and club inactivity deadlines. The Stage 0 migration uses state and scheduled start in capabilities, candidate search, discovery and pending review eligibility. Dashboard and official/venue review reads apply scheduled start to approval eligibility. Publication and venue requests, capacity overlap, photo editing and reclamation/resumption also depend on the approved schedule.

Execution changes state, invitation validity, registration admission, issuance, candidate search, discovery and the corresponding controls. Scheduled-time withdrawal and organizer removal rules, approved bookings, freeze/inactivity deadlines, venue operating hours and future-revision review requirements retain their original boundaries. Physical operation and approved allocation remain separate.

## Installation and validation

Apply proposed migration 20261204000300_club_event_execution.sql after the installed cancellation lifecycle, venue buffers, integrity context and venue reclamation migrations. Apply it before releasing the matching frontend. Run supabase/diagnostics/verify_club_event_execution.sql once as project owner after installation. Its output contains only catalog and integrity checks.

The local SQL fixture covers time endpoints, actual state, role grants and revocation, pre-start registration, check-in denial before start, duplicate check-in and correction, closed registration, combined rollback, attendance/registration settings and early completion. The venue fixture tests buffer-limited initiation predicates with injected timestamps and tests early completion booking retention and scheduled maintenance release with an isolated simulated commencement row. PGlite serializes SQL, so it cannot prove independent-session race behavior. Before rollout, stage concurrent duplicate check-in and last-place registrations, lifecycle and permissions changes versus competing writes, and browser role checks with disposable Events.

Files: the new migration, SQL fixture, existing SQL runner and read-only verification script under supabase. Frontend adds EventExecution, EventOfficerPermissions and eventExecutionApi, and updates Manage Officers, the unified workspace, student detail/discovery/invitation presentation and their API contracts. Regression coverage extends the Event lifecycle fixture and SQL source inventory.


## Predeployment corrections and policy review

Paid open admission required changes to the plan, arrangement draft and immutable revision fee/mode constraints and the shared concept validator. The migration drops only the three matching fee/mode checks and preserves nonnegative fee validation. Proposal editing, published arrangements, organizer search, capability flags and walk-in admission now support paid open Events. Paid self-service remains excluded, and an existing valid reserved offer stays bound to its recipient. The UI displays the informational fee and leaves physical payment entirely outside CampusLink.

The Event organizer role already includes every verified eligible accepted Officer independently of membership invitation-management flags. Execution reads also explicitly accept either new execution permission. Existing invitation capabilities remain independently derived. Attendance-only Officers can search, check in, and read check-in/correction history. Walk-in-only Officers can search and register eligible open Event walk-ins, with no attendance history or immediate check-in. Private revisions and lifecycle controls retain Leader authorization. Corrections remain append-only and historical totals exclude reversed check-ins.

Existing lifecycle maintenance now prunes released booking buffer holds once the cleanup interval ends. Early completion retains the active reservation until scheduled end; history retains booking times and original buffer values. Ordinary scheduled completion gives an uncommenced Event terminal status without fabricating actual timestamps or attendance. The resume RPC returns the authoritative state, including Ongoing when a commenced Event resumes successfully.

### Operational freeze policy

After actual commencement, the freeze RPC and its authorization trigger derive the same fixed cutoff from the approved effective scheduled end. Registration and attendance close immediately. Existing registrations and attendance remain intact. The Event is effectively cancelled at the cutoff if still frozen. The administrator can resume before the cutoff, after which the Leader explicitly reopens registration and attendance. The immediate administrator cancellation action is still available. Server checks reject venue reclamation and rescheduling after commencement, and reject changes to an operational freeze deadline while frozen. Pre-commencement freezes still use the original scheduled start and permit the existing authorized venue reclamation and replacement process.

### Compatibility and local checks

Discovery and Leader/Admin inspection use actual commencement for Ongoing. Scheduled start still governs withdrawal, venue timing, initial publication, revision review and pre-commencement freeze. Early commencement advances the Event version and blocks revision activation. Cancellation requests still resolve through existing Event transitions, and terminal completion uses the recorded actual timestamp when early. The suspended-club invitation exception retains its pre-start, unfrozen scope. Independent-session concurrency and hosted browser behavior remain staging checks.


## Interactive development sandbox

Stop any process using port 5173, then run `npm run dev:event-sandbox` and open `http://localhost:5173/dev/event-sandbox`. For a second local server, use `npm run dev:event-sandbox -- --port 5187` and substitute that port. The server binds to localhost. The dedicated Vite config requires serve mode and the explicit event-sandbox mode. The app entry is separate from the production entry and uses fixture state, shared styling, Malaysia date formatting and CampusLink's confirmation dialog. A refresh resets the in-memory scenario. There is no authentication or RPC adapter to hosted services.

Start with Free open registration, go through My Club Events → Manage Event, and advance from 3:29:59 PM to 3:30 PM with 30 minutes of approved preparation. In Leader Overview, start the Event with registration and attendance enabled. Switch to an Officer with both permissions to check in Avery and register and check in Riley. Switch to Ordinary Student to register Casey. The same Event carries across roles. As administrator, advance to 4:30 PM, freeze and resume. The Leader can reopen settings, complete early and inspect History. For automatic deadline cancellation, freeze and advance to 7 PM instead. In Venue reclamation, freeze before commencement, reclaim Studio A, have the Leader submit Studio B, then approve and resume as administrator. Other scenarios cover paid open, invitation-only, full capacity, attendance disabled, active and paused, and immediate cancellation.

The sandbox models the featured workflows and does not simulate the full Supabase API, database concurrency or every production screen. Its UI uses a dedicated simulation shell with shared CampusLink primitives. Production build tests check that the sandbox entry and its fictional data are absent.

Local preview route and Vite transforms were verified on an alternate localhost port. Port 5173 was occupied during testing. Real browser rendering and mobile layout remain unverified.
