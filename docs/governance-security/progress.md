# Governance and security progress

This index tracks the work from the approved `44ddaadfca18c3c925a7294d59c178dbed1ea9f2` checkpoint on local branch `feature/governance-security`. The archived specification retains its original Phase 0 wording. The later Phase 1 authorization permits preparation and the decisions summarized here while requiring separate approval for Phase 2.

| Record | Contents |
| --- | --- |
| [Master specification](specification.md) | Complete 26-section source, copied verbatim. |
| [Traceability](traceability.md) | 70 stable requirement IDs, baseline status, role/surface/control references and positive and negative checks. |
| [Architecture](architecture.md) | Existing boundaries, target roles, shared audit and decisions, evidence and Official Message continuity. |
| [Decisions](decisions.md) | Approved direction, protected-action matrix, mail and Meetup policies and decisions for approval. |
| [Migration and recovery](migration-recovery.md) | Hosted catalog and provenance reconciliation, fresh capture and restore plan, compatibility and rollback. |
| [UI and acceptance](ui-acceptance.md) | Screen-by-screen state, layout, interaction and browser criteria, roles and security tests. |

## Phase 1 baseline evidence

| Check | Result |
| --- | --- |
| Git checkpoint and branches | Created the approved local feature branch from `44ddaad`. Original `design/editorial-bento` and `codex/local-branding-checkpoint` preserved. Documentation is for review before commit or push. |
| TypeScript, Oxlint, production build | PASS at the checkpoint. Build output isolated under ignored local temporary output. |
| All existing frontend `tests/*.test.mjs` | **73 passed**, including the Forum, Messaging, onboarding, admin and event sandbox preview files outside the default command. Most mounted UI tests use mocks. |
| Native PostgreSQL suites | PASS for `run_batch_3_native.mjs` and `run_marketplace_security_native.mjs` on distinct disposable databases. Included 14-step ordered core replay, partial install and ACL checks, relevant marketplace/profile concurrency, administrator revocation during Official Message sending, membership revocation during group send, stale announcement and Forum edit conflicts, and proof and scoped photo rules. |
| Identity photo worker | PASS for real WASM decode, metadata stripping, dimensions, deny and immutable retry with mocked transport. No hosted uploads. |
| Disposable Auth v2.199.0 with local mail sink | PASS for the tested path. The exact-domain hook rejected public non-student signup, direct non-student invite to a new identity, and generated invite to a new identity. It permitted student signup. Auth Admin creation of the synthetic pending identity and invitation to that already provisioned identity both returned success. Exactly two fixture Auth rows existed. No hosted call, delivery or production equivalence claimed. |
| Hosted sample | Read-only catalog check and authorized Edge inspection of Marketplace, Forums, Messaging and University Administration route readiness. Existing session retained. No forms, sends, approvals or user records changed. A true real-account sign-out and sign-in for identity photos remains open. |
| Recovery | PASS for fresh synthetic PostgreSQL archive/restore and separately verified media digest. Historical 12 December full drill remains evidence. No fresh hosted recovery capture, original-owner Storage restore from a fresh export, or production write barrier was attempted under Phase 1. |

## Remaining work and activation sequence

| Phase | Dependency and stop condition |
| --- | --- |
| 0 | Audit accepted. |
| 1 | This documentation, current-state evidence and isolated checks. Review mail, authority rules, pending work, evidence, meetup and recovery decisions. Stop for owner approval. |
| 2 | After explicit approval, add local-only account and authority foundations, protected class/profile/RPCs, safe fallback projections and staged frontend compatibility. Keep all new roles and gates closed in hosted CampusLink. Preserve current UUID, data and all unaffected eligibility. |
| 3 | Verify approved invitation/MFA/provider and first Super provision in isolation. Include minimal immutable administrator-action logging and locking now. Only after separate approved hosted cutover and fresh recovery PASS, verify new Super and remove the old student admin grant. |
| 4 | Shared audit and entity lifecycle, automatic protected-effect checks and eligible reversals. Add live version/conflict contracts here before exposed case actions. |
| 5 | Marketplace sale/archive/block/restriction state, meetup requirements, immutable listing/media revisions, private evidence guard and coordinated Messaging/Storage enforcement. Remove obsolete direct writes in same release. |
| 6 | Central reporting and private investigation views, evidence snapshots retained on concurrent edits, Forum restrictions and protected moderation. |
| 7 | Student history, official notices, My Reports, appeals and suspended narrow access. Exercise cross-admin conflicts and expired restrictions. |
| 8 | Full native/browser security and migration rehearsal, recoverability, permissions and visual refinements. Preserve all modules including identity photos and peer-avatar restrictions. |
| 9 | Separate approved visual redesign. |

## Phase 2 local implementation

Phase 1 documentation was accepted and checkpointed at `9757604bc241fd8da36bdcdbe9dffa6458196b26` on `feature/governance-security`.

- Trusted classification is keyed by the existing Auth UUID. Student and administrative profile records are separate. Scope and active authority come from current database state. The only compatibility path for dual access is the pre-existing verified-student administrator registry while the strict switch is off.
- The common sign-in and password-recovery forms accept administrative addresses when `VITE_GOVERNANCE_ACCOUNTS=true`. Student registration remains exact-domain. The current account RPC controls routing, identity presentation and the workspace switch. The flag defaults off.
- Existing Club leadership nominations and Event administration, Club post image moderation, announcements, student inspections, audit name presentation and Official Messages have role-specific paths. Student-only eligibility still governs student profiles, Marketplace writes, Forum participation, Club roles, Event participation and identity photos.
- Official Messages preserve the original author and recipient. At cutover the old account loses administrator access to its threads. The original student recipient can still read the conversation and can no longer send new messages to an initiator who has lost authority. No successor access or transfer is implemented.
- Both native PostgreSQL 17 suites passed locally. Governance assertions cover the migration order, legacy access before cutover, role exclusivity, pending and suspended denial, Super Administrator protection, unauthorized RPC and direct access, student and Club photo metadata, original representative records, and Official Message authorship after cutover.
- TypeScript, Oxlint and production build passed. All 74 test cases passed, including the 73 existing cases, the extended shared auth checks and the new classification-response test. The frontend suite uses fixtures for auth transport.
- Headless Edge rendered 36 synthetic cases across 1440px and 390px in Light and Dark. Checked the common login, signup, recovery, incomplete student profile redirect, ordinary student administrator denial, administrator and Super Administrator routing, account menu, pending and suspended screens. No uncaught exceptions, external requests, failed resource responses or overflow in the final isolated run. Six representative PNGs remain local in ignored `temp/governance-browser` for this no-push checkpoint.

Hosted installation requires a fresh protected recovery drill, approval of the invitation, mail and MFA policies, a first verified Super Administrator and separate cutover authorization. This phase uses local synthetic identities. It does not validate hosted Auth delivery or managed Storage transfer.

### Targeted independent migration review

- Confirmed `is_verified_student()` delegates to the UUID overload and `student_profile_complete(uuid)` depends on that same eligibility check. Verified existing protected profile column grants and self-only RLS. Added a database trigger to block profile UUID reassignment even from a future write RPC.
- Closed the gap between authority lookup and privileged writes in Venue, Club application and status changes, Club post and Forum moderation, lifecycle maintenance and privileged media cleanup paths. The private write helper holds Auth, classification, administrator profile, legacy assignment and rollout locks in that order. Existing University Announcement and Official Message write paths already use the shared authority lock. `require_university_moderator()` remains the stable read guard.
- On-campus Event submission and history RPCs now require the same official revision evidence already used by the administrative review display. Explicit field allowlists retain the existing client fields. The current verified Leader can still read their own active Club's submissions.
- Strict separation now requires an effective Super Administrator. The rollout sequence and operational recovery dependency are recorded in the [migration runbook](migration-recovery.md). The [traceability matrix](traceability.md) records the deferred cancellation withdrawal, pending nomination, actor snapshot and message evidence requirements.
- PostgreSQL 17 replay passed all 12 targeted authority races, including suspension, administrator profile removal, both write and revocation orderings, and legacy Official Message revocation. The catalogue checks preserved existing routine ownership, effective EXECUTE, table grants and RLS. Direct RPC, profile upsert and private revision denials passed alongside allowed administrator and Leader actions. The existing native Marketplace/profile suite, nine targeted frontend and source-contract tests, and Oxlint also passed.

## Phase 3 local administrator lifecycle

- Added protected first-Super setup, Super-only administrator lifecycle and invitation history, and a private append-only audit log. The managed Auth creation trigger binds invited UUIDs without adopting existing accounts. The Edge Function uses the existing Auth mail transport and rechecks the active invitation generation before delivery.
- Independent administrators require a fresh session backed by their approved Supabase TOTP factor. The sole effective Super is protected by the Auth, administrator profile and credential guards. The owner recovery procedure requires a separately enrolled and verified backup factor on the same account.
- Added the shared-interface setup, MFA, Administrator Management and authenticator settings screens. Both public signup hook names use the private exact-domain policy. Personal email addresses are supported for invited accounts without relaxing student registration.
- Hosted Supabase, SMTP settings, the existing administrator assignment and production rollout controls are outside this local implementation. See the [first-Super ceremony and recovery procedure](migration-recovery.md#phase-3-first-super-ceremony-and-emergency-recovery).
- PostgreSQL 17 replay passed the first-Super, invitation expiry and replay, suspension and revocation races, stale-token, exact-domain and ACL assertions. The [local Auth and mail integration](../../supabase/tests/run_phase3_auth_mail_local.mjs) passed with GoTrue 2.199.0 and Mailpit. It exercised invitation mail and confirmed-account resend, password setting, real TOTP, backup-factor recovery, activation and suspension.
- All 77 automated test cases, lint and production build passed. Headless Edge passed 16 synthetic role and flow checks across Light and Dark at 1440px and 390px. Four representative PNGs are available locally in ignored `temp/governance-phase3-review`.

### Independent review corrections

- Added `20261214000700_student_domains_and_administrator_review.sql` after the accepted Phase 3 migrations. The database owns the exact enabled student domains. The root is `taylors.edu.my`, and `sd.taylors.edu.my` is the only enabled domain. Registration, student eligibility, inspection and frontend validation use this policy. Administrator counts come from the full authorized dataset and exclude expired and revoked invitations from pending.
- Administrative mutations hold the actor's live Auth session and verified TOTP factor. An invitation is bound to the Auth session after proof exchange, allowing interrupted setup to resume after the callback URL is cleaned. Owner-only retirement of a revoked, never-activated account preserves the historical UUID and allows a fresh invitation with fresh credentials. The recovery runbook documents the required owner authorization.
- PostgreSQL 17 replay passed the privilege checks, both orderings of administrative writes and Auth-session changes, exact-domain boundaries, pagination-independent counts and old invitation denial. Real local GoTrue 2.199.0 and Mailpit passed a fresh password login using a previously enrolled backup, owner replacement, stale token denial, password recovery with a verified factor, and revoked-identity retirement with provider session/factor cleanup. All 78 automated cases, lint, TypeScript and production build passed.
- Headless Edge passed 16 synthetic checks at 1440px and 390px in Light and Dark, including global totals, ordinary administrator denial, invitations and authenticator prompts. Representative local screenshots use synthetic records only.
- Headless Edge passed against real disposable GoTrue, Mailpit and PostgreSQL using synthetic accounts. The browser followed the invitation, removed the URL proof, resumed after reload, verified TOTP and confirmed activation after another reload. It also completed the password reset with an enrolled authenticator, returned to sign-in and verified that the fresh password login still required MFA. The combined fixture is available as `node supabase/tests/run_phase3_auth_mail_local.mjs --browser`.
- Total authenticator loss remains a hosted-cutover blocker. GoTrue refuses enrollment from the password-only recovery session while a verified factor exists, and the last Super Administrator's pinned credential stays protected. A managed owner-controlled recovery route must be established and rehearsed before cutover.

## Phase 4 administrative decisions and lifecycle history

- `20261214000800_cancellation_decision_foundation.sql` starts the private append-only decision ledger and changes eligible cancellation-request withdrawal from author-only to shared administrator authority. New Super Administrator requests are protected. The outcome write enforces protection for withdrawal and rescheduling, including calls through alternate lifecycle paths. Cancellation and completion remain terminal outcomes under the existing rules.
- The comprehensive legacy audit RPC and the new filtered feed require effective Super Administrator authority. The old Announcement-specific query still returns only the requested announcement to an authorized administrator. Other original entity-level readers retain their existing authorization.
- Club status, Event freeze, Club post moderation and eligible leadership actions use existing resource and authority locks. Reversals link to the original decision. Current terminal paths, including Event cancellation, Forum archive and university announcement archive, remain terminal. Club application correction and protected Event re-review use the boundaries in [decisions.md](decisions.md).
- New audit entries record actors and relevant state in the same transaction as the mutation. The migration imports available historical events with a legacy marker and retains unknown attribution as unknown. Marketplace lifecycle rows record existing operations only, with no selling restrictions or evidence retention changes.
- The Audit Logs page applies combined filters and pagination on the server. The entity timeline reads across actors with independently scoped filters, opens the selected entry and keeps the original feed filters when returning. The local browser fixture uses synthetic data.
- The total-authenticator-loss recovery rehearsal remains mandatory before hosted cutover. This phase uses disposable PostgreSQL and Headless Edge previews. Hosted migration execution and provider validation remain separate.

### Phase 4 independent review corrections

- The additive correction migration makes resumed Events and substantive replacement approvals protected, resolves request-only rejection records to their submitted revisions, records commencement, and captures allowlisted arrangement changes. Terminal system operations keep their existing lifecycle rules.
- Club status uses a server-generated revision. Ordinary Club status and post reversals link to the immediately preceding decision. Scoped ordinary reads keep the comprehensive audit and administrator account history Super-only. Canonical entity links connect Events with their cancellation requests, Clubs with applications and leadership, and administrator accounts with invitations. The original nominee acceptance path still verifies the issuing administrator's current authority.
- The audit filters use server-provided actor and taxonomy choices and display names where available. Copy checks include the prior stored body of a draft submitted for editing or publication after a protected archive. The [decision notes](decisions.md#phase-4-independent-review-corrections) record the manual-copy and legacy nomination policy gaps.

### Phase 4 final targeted corrections

- `20261214001500_event_revision_protection.sql` compares the immutable arrangement fields of the old and new Event revisions. Title and description updates do not consume protection. The same material fields drive enforcement and audit snapshots. Both directly activated Leader revisions and administrator-approved revisions retain their actor, revision identifiers, and before-and-after fields. Ordinary administrators can read this history for a published Event through the existing scoped timeline.
- Protected initial approval and protected replacement arrangements guard substantive changes and venue reclamation. Initial approval does not itself block ordinary freeze, resume or cancellation under the existing lifecycle rules. Existing protections on a Super Administrator resume or replacement, terminal operations and scheduled lifecycle checks retain their separate effects.
- Targeted native cases cover normal publishing as a protected Club Leader and authorized succession, including the outgoing Leader losing publish access after the successor accepts. Pending legacy nomination continuity, manually altered announcement copies without recorded lineage and total-authenticator-loss recovery retain their documented requirements.

## Phase 5 Marketplace governance and transaction safety

- Selling restrictions use an exclusive seller lock and an inventory generation. Listing writes and Marketplace message mutations take a shared seller lock. Lifting or expiring a restriction leaves held inventory unavailable until explicit restoration. Buyers and sellers retain authorized historical conversations and reporting.
- Sale status is independent of owner archive, moderation and inventory hold. The seller confirms the irreversible Sold declaration. Archiving and replacing photographs retain listing snapshots and photo references. Storage reads distinguish live listing photos from historical evidence.
- The Meetup & Payment section records a current location snapshot and transaction-safety acknowledgement. The catalog starts with no named locations enabled. Existing listings keep their previous data and show that a location is missing until the seller supplies it. Owners must complete the location and acknowledgement before restoring a listing.
- The administrative inspection page exposes selling and listing decisions, retained evidence, and audited location management. Marketplace conversation reporting includes Unsafe Meetup Arrangement and Suspicious Payment Request. Centralized report investigations remain Phase 6 work.
- Disposable PostgreSQL verified a restriction racing a send, expiry without republishing, protected moderation, direct write denial, explicit restoration, Sold and archive transitions, meetup validation, and historical image access and reuse denial. The 78 frontend cases, lint, TypeScript and production build passed. Headless Edge verified seller meetup and restriction UI and administrator controls at desktop and mobile sizes in both themes with synthetic transport.

### Phase 5 independent review corrections

- `20261214001900_marketplace_review_corrections.sql` replaces status-only writes with a listing revision and checks the current selling-decision revision during restoration. The original listing/seller lock order is preserved. Restoration also holds a shared lock on any selected catalog row, so deactivation and restoration have a defined order.
- Administrator Student Inspection can restrict an eligible student with no listings. Current restrictions and decision history include expiry and protection. Listing histories link actual seller decisions to inventory affected at the time, with no inferred events for older restrictions. Merchandise details and photos are immutable once Sold or administratively moderated. Owners can correct meetup details on archived or restriction-held listings before an eligible restoration.
- New Marketplace conversations pin the listing evidence at opening. Closed-conversation participants receive only that snapshot and its protected Storage images. Older conversations keep access to authorized messages and their recorded title without an inferred listing snapshot. Active listings retain normal Marketplace visibility.
- New or restored listings use acknowledgement policy version 2. Custom locations require an explicit public on-campus declaration. Named locations retain the recorded name and version. The migration enables no named locations.
- Disposable PostgreSQL 17 verified ordered replay, revision conflicts, both Sold/send orderings, concurrent Sold declarations, meetup deactivation and restoration in both orders, protected administrative decisions, and actual `storage.objects` RLS under synthetic authenticated roles. All 78 frontend and source regressions passed. Headless Edge used synthetic transport at 1440 × 960 and 390 × 900 in Light and Dark. No hosted behavior was exercised.

### Phase 5 final targeted corrections

- `20261214002000_marketplace_hold_lock_and_meetup_remediation.sql` uses `FOR NO KEY UPDATE` for listing edits, moderation and owner actions. Those row locks still serialize listing writes and conflict with Messaging's `FOR SHARE`, while allowing the inventory-hold foreign key's `KEY SHARE` check to finish under the seller lock.
- Sellers can correct an invalid meetup on a moderated listing and submit the current safety acknowledgement. The correction retains prior evidence and leaves moderation, listing availability, and selling holds intact. Only an eligible administrator may explicitly clear moderation, and a remaining selling hold or owner archive requires its own restoration.
- Disposable PostgreSQL tests force the foreign-key lock interleaving, check both execution orders for restrictions racing edit, moderation, archive, restoration, and Sold, and verify remediation for legacy records, outdated policy acknowledgements and deactivated locations. Headless Edge verified the seller and administrator remediation controls with synthetic data at 1440 × 960 and 390 × 900 in both themes.

## Phase 6 reports, moderation and investigation

- Marketplace listings, conversations and messages and Forum threads and replies use a shared student report flow. The server checks target visibility, reason, explanation, request version, duplicates and report limits. Authorized messages can be selected as supporting evidence with their exact versions. Existing Marketplace message reports are imported without fabricating a historical body.
- University Administration has a combined report queue with global counts and server filters and pagination. Cases are keyed to an exact target and reported participant. Each reporter’s submission stays separate. Revision checks, equal administrator authority and protected Super Administrator outcomes apply to review, resolution, dismissal and reopening.
- Investigators compare the current content with captured reports in a case workspace. Confidential evidence opens through a separately authorized and audited operation. The legacy message report reader excludes Marketplace material. Reporter IDs are omitted from investigation responses and captured conversation snapshots exclude raw message author IDs. Case decisions and reasons stay private to the authorized workspace and audit.
- Forum moderation distinguishes hiding a reply, archiving a thread and locking replies. Authorized restoration and student self-removal preserve version history. Warnings and expiring or indefinite participation restrictions create case-linked audit entries while leaving authorized reading and unrelated modules available.
- Disposable PostgreSQL 17 replay passed authorization, evidence retention after editing and removal, report limits, concurrent cases and participation, protected reversals, and suspension racing confidential evidence access. All 78 frontend and source regressions, lint, TypeScript and production build passed. Headless Edge verified the reporting dialogs, case queue and investigation at 1440 × 960 and 390 × 900 in Light and Dark using synthetic transport. Production data, provider settings and hosted migrations require the separate cutover checkpoint.

### Phase 6 independent review corrections

- New evidence advances the case revision even after closure. The queue can filter cases awaiting evidence review and the investigation shows new reports first. An authorized administrator can record evidence review after each outstanding report has been opened. This audit entry preserves the original outcome and its protection.
- Marketplace evidence distinguishes the listing visible at reporting time, the permitted conversation-opening snapshot, and an unavailable snapshot. Message evidence identifies the reported and reporting participant roles without recording raw participant IDs in the captured report output.
- Protected listing, conversation and message outcomes all guard related listing actions and applicable seller sanctions. Authorized case-linked actions retain an investigation ID. An unrelated listing and administrative review with no effect on a protected outcome remain independently actionable.
- Disposable PostgreSQL replay passed the late-report race, closed-outcome preservation, scoped evidence and action authorization checks. Ten targeted frontend regressions, lint, TypeScript and production build passed. A single synthetic mobile Dark check verified the changed evidence interface in Headless Edge.

## Phase 7A student governance backend

- Administrator history reuses account, seller, Forum, case and audit records. It distinguishes allegations, dismissed cases and separately confirmed violations. The existing Student Inspection badge recognizes suspended accounts. Phase 7B owns the new student and administrator screens.
- The Data API request guard and authenticated RLS deny suspended participation without deleting profiles, Club terms, appointments, leadership or authored content. Marketplace availability and conversation writes also check the seller's suspension. Suspended students retain only the narrow governance routes while ordinary application data remains gated.
- Administrative decisions and appeal outcomes write private notices transactionally. Existing eligible decisions receive materialized notices with the recorded decision date and a separate availability timestamp. My Reports exposes the reporter's own submission status with no case identifier, reporter list or investigation notes.
- Appeals use current decision IDs and appeal revisions. Accepted appeals route through the existing account, Marketplace and Forum reversals or append a linked withdrawal for a warning or finding. Affected module restrictions, protected decisions, independent review and stale responses remain enforced.
- Disposable PostgreSQL 17 replay passed both suspension/write orderings, existing-session authorization, Storage RLS, Club permission denial, preserved records, concurrent appeals, protected and stale reversals, and reinstatement across scopes. The Data API guard was invoked with synthetic request context. Hosted HTTP and service verification remain deployment prerequisites. Lint, TypeScript and production build passed.

### Targeted independent review corrections

- Migration `20261214002800` serializes account suspension checks with case outcomes and confirmed findings. A missing or alternative case ID cannot bypass protection. Protected appeals support preliminary review by authorized ordinary administrators and reserve every terminal decision for the Super Administrator.
- The account RPC distinguishes active, suspended and unavailable students. The notice RPC returns the recipient’s own listing or thread title or reply excerpt when ownership can be verified. Phase 7B owns the restricted frontend route. The hosted Data API, Storage, Realtime and previously issued bearer links still require verification at cutover.
- Disposable PostgreSQL 17 replay through migration 028 and lint passed. The new fixtures exercised both case-protection and suspension orderings, preliminary review racing terminal adjudication, direct RPC denial, withdrawal of a protected finding, and self-scoped notice references.

## Phase 7B student governance frontend

- Student Inspection shows current permissions, restrictions, linked investigations, findings, and administrative decisions and reversals. Authorized administrators can record warnings, suspensions and reinstatements and manage Marketplace and Forum restrictions. The investigation workspace records explicit confirmed findings after evidence review. Supported decisions require separate confidential and student-facing explanations.
- Campus Activity provides Official Notices, My Reports and My Appeals. Appeals accept an explanation and optional evidence note. File attachments, related-report selection and email delivery are outside the current interface. My Reports and notices render only the student-facing fields of the approved RPCs.
- Reports & Moderation opens a paged appeal review with status and student filters, original decision context and case links. An ordinary administrator can conduct preliminary review of a protected appeal. Terminal protected decisions require the Super Administrator. Changed decisions require a refreshed revision.
- The restricted route blocks ordinary workspaces when suspension is confirmed. A confirmed PostgREST suspension response triggers an immediate account recheck. Signed-in sessions also recheck on focus and the standard timer. Restricted notices schedule a check at a known near-term expiry, and the student can recheck manually or sign out. Existing Auth password recovery remains available. These interfaces use the Phase 7A RPCs and existing governance rollout flag.
- Preview evidence uses isolated synthetic transport. Start it in PowerShell with `$env:CAMPUSLINK_COMPONENT_PREVIEW_GOVERNANCE='true'` followed by `npm run dev:components`. Use `/?view=student-governance&surface=student-record`, `case`, `review`, `notices`, `my-reports` or `restricted`. Append `&role=super` to the review URL for the Super Administrator fixture. See the separate private UI review inventory for screenshot viewports and actions.
- The targeted Student Governance, Workspace and Administrator Moderation frontend suites passed. The focused Edge check used production components and synthetic transport in Light and Dark at 1440, 390 and 360 pixels. It checked suspension routing, reinstatement, both administrator appeal perspectives, the finding form and submitted appeals. TypeScript, lint and the production build passed. The build excluded the governance preview fixtures. Hosted service checks and the full browser matrix remain deferred.

## Phase 8 consolidated verification

- Resumed hosted verification from the validated Phase 9 interface checkpoint. All 29 operator-ledger hashes match the migration files. A read-only hosted check confirmed strict separation is off, the legacy assignment remains, and both independent administrator roles have a verified pinned primary factor. The ordinary administrator has a recorded primary-factor AAL2 session. The [hosted operational checkpoint](phase8-verification.md#hosted-operational-checkpoint) records the remaining signed-in checks, continuity items and recovery prerequisites.

- Corrected in-session administrator setup and MFA continuity, per-report review status on closed cases, and the original decision context for appeal review. Migration `20261214002900` changes two read projections with no existing record rewrite.
- Completed the 79-case frontend regression, worker WASM fixture, TypeScript, lint and production build. The isolated PostgreSQL fixture and real service lanes exercised the ordered migrations, GoTrue and PostgREST boundaries, private Storage and the high-risk browser flows. See the [verification and cutover checklist](phase8-verification.md) for the test boundaries and pending approvals.

## Phase 9 interface audit and planning

- On 17 December 2026 (Kuala Lumpur), the owner postponed the remaining hosted Phase 8 verification and strict account separation. The [hosted checklist](phase8-verification.md#hosted-operational-checkpoint) retains the unfinished checks and activation gates.
- The [interface audit and proposed delivery sequence](phase9-interface-audit.md) record four role perspectives, selected rendered viewport and theme checks, and scope safeguards. The work is documentation only. GOV-19.01–19.04 and the Phase 9 review gate remain open until implementation and acceptance.

## Phase 9 implementation checkpoint

- Completed the approved shared-shell, Student, Club Management and University Administration batches. The individual Officer editor has reachable mobile actions and the membership approval and invitation keys are distinct. The production Audit view has a Super-only Protected Decisions shortcut with the existing filter and history navigation.
- The final local checkpoint passed 80 automated checks, ESLint, TypeScript, production build and the 50-state synthetic Edge matrix. See the [Phase 9 implementation evidence](phase9-interface-audit.md#implementation-and-validation) for stage results. The separate private screenshot inventory contains representative synthetic states. GOV-19 acceptance remains pending independent review. The Phase 8 hosted hold remains in effect.
