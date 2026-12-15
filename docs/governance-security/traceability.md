# Requirements traceability

Stable IDs refer to the numbered [master specification](specification.md). “Partial” means a reusable path exists and acceptance remains open. Entries with “Missing”, “Conflicts” or “At risk” are not implementation claims. Each surface code expands to routes/components, database objects and relevant authorization/Storage controls below. Numeric dependencies refer to the corresponding GOV IDs. Cross-cutting gates apply to all rows.

## Phase 2 evidence

| Requirements | Local evidence | Remaining acceptance |
| --- | --- | --- |
| GOV-03.01, GOV-03.02, GOV-03.03, GOV-03.04, GOV-07.02 | Private classifications and profiles, current authority, exact student eligibility, single Super Administrator, denial before activation and after suspension. Native replay exercises these boundaries. | Real provisioning, MFA, lifecycle management and recovery are later phases. |
| GOV-04.01 | Shared login and recovery transports, account-context parsing, workspace routes and reduced navigation for administrative accounts. | Genuine email delivery and hosted account routing await separate authorization. |
| GOV-05.01, GOV-05.02, GOV-08.01 | Disposable replay preserves representative profile, Club, Marketplace and message records. Existing snapshots are retained and new authority-backed actor names are available for administrative projections. | Reconcile all hosted dependencies and pending work on a fresh restore. Existing historic records without snapshots retain their existing limitations. |
| MSG and AUDIT surfaces | Official send and read use current separated authority, with recipient history and original authorship retained. Student-only photo metadata and private cross-account access checks are covered in native tests. | Owner decision on successor access and pending-official-conversation continuity. |

### Independent Phase 2 migration review

| Area | Local disposition | Follow-up |
| --- | --- | --- |
| AUTH, ADMIN and STUDENT | Both eligibility overloads and profile-completion checks use current Auth eligibility. Profile UUID reassignment is blocked in the database and protected profile columns remain unwritable through the API. Strict separation requires an effective Super Administrator. | Phase 3 must establish Super Administrator recovery before provisioning. |
| CLUB, EVENT, FORUM and MSG writes | Mutations use the existing resource order and shared principal locks for current authority. Existing read helpers remain read-only. The Event submission RPCs require official revision evidence for administrators, preserve Leader access, and project explicit fields. | Verify the complete managed Auth and Storage boundary in a fresh restore before hosted cutover. |
| EVENT cancellation requests | `withdraw_club_event_cancellation_request` still requires the original requester. | Phase 4 must reconcile this rule with equal administrator authority and protected decisions. |
| CLUB pending leadership nominations | Acceptance still requires the originating administrator to hold current authority. Strict cutover can invalidate acceptance of invitations they issued. | Identify and reconcile outstanding nominations before approved cutover. Preserve the original actor and decision history. |
| AUDIT actor snapshots | Actor IDs and existing name snapshots are retained. Existing projections can resolve a separate administrator name. | Phase 4 adds consistent names and authority snapshots at action time. |
| MSG evidence | Marketplace message versions and report snapshots are retained. Case-level evidence reads are authorized and logged. Existing recipient history stays scoped. | Wider evidence access and production disposal require separate approval. |

### Phase 3

| Requirements | Implementation | Hosted acceptance |
| --- | --- | --- |
| GOV-03.02–03.04, GOV-04.01 | Exact student-domain hook, exclusive administrative UUID binding, owner-only first Super, shared login and role-specific routing. | Verify the first-Super ceremony and realm configuration after a fresh recovery rehearsal. |
| GOV-04.02–04.04 | Server-owned invitation generations, private hashed proofs, trusted Auth mail, and activation after email, password and TOTP. Resend rotates the proof; revoke and expiration deny activation. | Approve sender configuration, callback allowlist and hosted mail behavior separately. |
| GOV-07.01–07.03 | Super-only directory, search, status filters, lifecycle actions and account history. Independent administrators require a current AAL2 session backed by the account's pinned TOTP factor. Suspension and reactivation invalidate existing app sessions. | Rehearse backup-authenticator recovery under the independent project owner. |
| GOV-08.01 | Private append-only account audit, including provisioning, issuance, delivery result, activation, lifecycle decisions and owner TOTP recovery. | Central cross-module audit and protected-action enforcement remain Phase 4. |

### Phase 4

| Requirement | Implementation and validation |
| --- | --- |
| Equal authority and valid reversals | Cancellation withdrawal uses current administrator authority and locked Event version. Native tests exercise two ordinary administrators, protected withdrawal and freeze, equal Club status control, and stale concurrent operations. |
| Protected decisions | The Event, Club, leadership and moderation migrations bind protection to existing entity and state transitions. The approved boundaries are in [decisions.md](decisions.md). New policy for Marketplace restrictions, investigations and student appeals remains in the assigned later phases. |
| Central audit and histories | The Super-only feed and entity timeline use the append-only ledger, database filters, focused paging and imported legacy snapshots. Announcement-specific history retains ordinary administrator access. Synthetic Headless Edge validates the selected state and retained filters in both themes and widths. |
| Historical attribution | New records capture the actor and effective authority in the write transaction. Legacy imports use source-recorded names and timestamps and flag records with missing attribution. |
| Hosted recovery gate | A proven independent recovery route for total authenticator loss remains required before cutover. |
| Phase 4 review corrections | Additive `20261214001400` binds Event protections to request/revision identity, preserves ordinary reversal links, rejects stale Club status revisions and adds role-scoped entity timelines. Authorized history combines cancellation requests with Events, Club applications with Clubs, and invitations with administrator accounts. Private unpublished Event plans and administrator account histories are excluded from ordinary scoped reads. |
| Phase 4 final Event and leadership corrections | Additive `20261214001500` shares the authoritative material comparison between Event protection and audit, retains protections across cosmetic revisions, and exposes direct Leader activations in authorized published Event histories. Native coverage exercises Club publishing, nomination acceptance and loss of outgoing Leader privileges. |
| Phase 5 Marketplace | Selling generations and shared locks enforce listing and conversation availability. Owner archives and evidence snapshots preserve historic data. Meetup catalog versions and acknowledgement evidence remain independent of Sale status. Proposed locations, legacy rollout and retention require owner approval. |
| Phase 5 independent review | Listing and seller decision revisions reject stale writes after state round trips. The student inspection RPC covers eligible students without listings. Evidence access and the Storage RLS guard enforce the conversation’s pinned snapshot. Listing lifecycle history links actual restriction decisions to affected inventory. Catalog locks and versioned declarations cover restoration and custom locations. Reporting at the listing level, message evidence snapshots and investigations remain Phase 6. |
| Phase 5 final review | Listing mutation locks remain exclusive against competing writers and compatible with inventory-hold foreign-key checks. A moderated listing with an invalid meetup permits owner meetup remediation only. The listing stays unavailable until authorized moderation clearance and any independent seller hold or archive is resolved. |
| Phase 6 | Canonical case grouping, versioned outcomes, audited report evidence, independent Forum state, restrictions and warning records are implemented locally. Student notifications, appeals and account-level discipline remain Phase 7. |
| Phase 6 independent review | Closed case evidence advances the revision and has a separately audited review marker. Marketplace captures identify the authorized listing source and participant roles. Protected listing, conversation and message outcomes govern related listing and seller actions. |
| Phase 7A | Unified student history, explicit findings, current suspension, durable notices, self-scoped My Reports and versioned appeals are implemented locally. Phase 7B owns the interfaces. Hosted transport and continuity need separate rehearsal. |
| Phase 7A targeted review | Account-wide sanctions check protected outcomes and current protected findings for the affected student regardless of supplied case reference. Only the Super Administrator can terminally adjudicate a protected appeal. The account context distinguishes suspension, and self-scoped notices identify the recipient’s own affected listing, thread or reply. Covers GOV-16.02, GOV-17.01–17.03 and GOV-18.01. |
| Phase 7B | Student Inspection and investigations surface account decisions, permissions, report counts, findings and reversals. Campus Activity presents notices, self-scoped reports and appeals. Administrator appeal review and the restricted account route use the approved revision and account contracts. Covers GOV-16.01–16.02 and GOV-17.01–17.03. Hosted and comprehensive cross-platform validation remain pending. |

Phase 8 consolidates the evidence and cutover gates in [Phase 8 verification](phase8-verification.md). The independent review checkpoint remains open.

The Phase 3 correction migration adds the exact enabled-domain set and uses it in both hooks, student inspection and frontend forms. It adds a session-bound onboarding claim for reload, owner-only retirement and fresh re-invitation for revoked setups, administrator totals independent of pagination, and session/factor locks on privileged writes. Complete authenticator loss remains a hosted-cutover blocker until an independently approved managed recovery procedure is demonstrated.

## Surface and control key

| Code | Routes/components | Database and authorization boundary |
| --- | --- | --- |
| AUTH | /login, /signup, /forgot-password, /reset-password, /complete-profile; App, StudentAuth, AuthRecovery | auth.users, profiles, student_profile_complete, profile guards, Auth hook; new account-context RPC and role lookup grants |
| INV | proposed /admin/accept and administrator onboarding, Auth and Administrator Management | new private administrator invitations/profile; Auth Admin API, hook, outbox and activation RPC; no client table grants |
| ADMIN | /clubs/admin, AdminNavigation, WorkspaceLayout, AccountMenu; new /clubs/admin/administrators | platform_administrators, new classification, authority/profile and role RPCs; audited writes, admin RLS and execute ACLs |
| CLUB | /clubs and /clubs/:id/manage; Clubs, management and application/leadership views | clubs, applications, membership, officer appointments, nominations; existing permission helpers, listing/photo policies |
| EVENT | /events, Club Event workspaces and Admin Events/Venues | proposals/plans/revisions/events, venue and execution audits, review/freeze/cancel RPCs and Event RLS/Storage |
| AUDIT | AdminInspection and new central audit/lifecycle views | campuslink_admin_audit, native histories, new private audit/action-projection RPCs with distinct central/entity grants |
| MARKET | /marketplace browsing, details, create/edit, My Listings and admin inspection | marketplace_listings, seller RPCs, writer guard, direct DML grants/RLS, marketplace-images read/write guards; new revisions/holds |
| MEET | listing forms/cards/details, My Listings, Messaging and Admin Marketplace | new location catalog, listing/revision location and acknowledgement fields; public selection/administration RPCs, backend validation |
| MSG | /messages and official /clubs/admin/messages, Messaging | message_threads/messages/reads/reports; open/history/mutation/message_access, RPC grants and listing-lock coordination |
| FORUM | /academic-forums and admin Forum routes, AcademicForums | academic_questions/replies/archives, write/read RPCs, private grants; new revision and restriction checks |
| CASE | proposed /clubs/admin/moderation and case detail | new private reports/cases/restrictions/evidence, same-transaction actions; scoped evidence grants and private Storage policies |
| STUDENT | AdminInspection, Activities, proposed My Reports and suspension/appeal routes | profiles, inspection RPC, private restriction/notices/appeal records and self-only projections; scoped evidence read |
| PHOTO | Profile, Club Home/directory, account menus | identity photo slots, get_identity_photo, validator and restrictive authenticated bucket policies; peer rollout hold |
| OPS | Git, deployment, local QA and documentation | migration records, hosted catalog, Auth configuration, grants/RLS, backup and Storage inventory |
| UI | shared tokens, CompactControls, InteractionControls, ContextMenu, ManagementRecord and workspace shells | uses authorized module results; no frontend-only security grants |

## Testable requirements

| ID | Baseline | Roles | Surfaces and controls | Phase | Depends on | Positive acceptance | Negative acceptance | Approval/risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| GOV-01.01 | Working | All | OPS | 1 | Checkpoint verified | Regression proves Student, Club, Admin and module continuity | changed permissions cannot broaden unaffected flows | None |
| GOV-01.02 | In preparation | Owner | OPS | 1 | Phase 0 | Persist the complete spec and linked progress | no gaps after handoff | Document review |
| GOV-02.01 | Working | Owner | OPS | 1 | Checkpoint | Create dedicated branch and preserve original refs | no merge, force or hosted changes | None |
| GOV-02.02 | Planned | All | OPS,UI | 1–9 | Phase approvals | Per-phase browser, authorization, tests and docs evidence | no unfinished feature opened or deployed | Each phase and hosted activation |
| GOV-03.01 | Conflicts | All | AUTH,ADMIN | 2 | 01.01 | Exclusive UUID category and separate admin profile | student cannot hold both or edit authority | Cutover |
| GOV-03.02 | Working, adapt | Student | AUTH,CLUB | 2 | 03.01 | Exact-domain confirmed student retains ID, profile, automatic Student Mode and authorized Club access | no admin route or self-promotion | None |
| GOV-03.03 | Missing | Admin,Super | INV,ADMIN | 2–3 | 03.01 | Invite-only distinct emails and admin profile | admin has no student enrollment, listing, posts or participation | Invited account handling |
| GOV-03.04 | Missing | Owner,Super | ADMIN | 3 | 03.01,07.05 | Bootstrap one verified Super and recovery runbook | last active Super cannot be suspended or removed, no transfer API | Recovery ceremony |
| GOV-04.01 | Conflicts | All | AUTH,ADMIN | 2 | 03.01 | Common login and trusted destination by category | no student or Club switch for administrator | None |
| GOV-04.02 | Missing | Super,Invitee | INV | 3 | 03.03 | Create, deliver, accept and complete identity/password | reject existing student, wrong email, invalid and duplicate requests | Mail and hook |
| GOV-04.03 | Missing | Super,Invitee | INV | 3 | 04.02 | Expiry and resend supersede prior generation, revocation works | activation cannot replay or leak access after interruption | 48 hours capped by provider |
| GOV-04.04 | Partial | Owner,Super | INV,OPS | 1,3 | 04.02 | Verify actual hook/provider, trusted server delivery and secure credentials | no raw keys, hosted config or real email without approval | SMTP selection |
| GOV-05.01 | At risk | Student,Owner | AUTH,CLUB,EVENT,MARKET,MSG,FORUM,PHOTO | 2–3,8 | 03.04,05.03 | Original UUID, photos, memberships, leadership, listings, participation, replies and notices remain | no account recreation or overwritten authorship | Cutover |
| GOV-05.02 | Partial | Admin,Owner | AUDIT,MSG,CLUB,EVENT | 2–4 | 05.01 | Preserve original decisions/actors and explicitly reconcile pending work | no fabricated dates, actor transfer or blanket revocation | Continuity |
| GOV-05.03 | Historical only | Owner | OPS | 1,8 | 01.01 | Fresh matched DB and Storage restore, FK and identity checks | fail deployment on evidence mismatch | Fresh capture permissions |
| GOV-06.01 | Partial | Admin A/B,Super | ADMIN,CASE,AUDIT | 4 | 03.01,09.01 | Equal ordinary roles can review, continue and reverse eligible work | no permanent case ownership or scope expansion | None |
| GOV-06.02 | Missing | Admin A/B,Super | AUDIT,CASE,MARKET,FORUM,CLUB,EVENT | 4–7 | 06.01 | Auto-protect significant Super actions, allow own protected reversal | deny indirect bypass, preserve Club permissions and exempt cosmetic edits | Matrix details |
| GOV-07.01 | Missing | Super | ADMIN | 3–4 | 04.02 | Search active, pending, expired, revoked and suspended records | ordinary admin cannot access account management | None |
| GOV-07.02 | Missing | Super | ADMIN,INV,AUDIT | 3–4 | 07.01 | Invite, resend, revoke, suspend, reactivate and inspect activity | stale sessions denied, history remains | None |
| GOV-07.03 | Missing | Admin,Super | AUTH,ADMIN | 3 | 03.01 | Enroll and require production TOTP AAL2 | stale or low-assurance privileged calls fail | Recovery ceremony |
| GOV-08.01 | Partial | Admin,Super | AUDIT | 3–4 | 06.02 | Write stable actor, snapshot, authority, server time, entity/action and reason | failed state write creates no success audit | Legacy gap labeling |
| GOV-08.02 | Missing | Admin,Super | AUDIT,CASE | 4 | 08.01 | Record field diffs, protection, report/case and reversal refs | no sensitive secrets or editable audit history | Field allowlists |
| GOV-08.03 | Conflicts | Admin,Super | AUDIT | 4 | 08.01 | Combined actor/authority/module/action/entity/date/protection/reversal/search and server paging | ordinary role cannot read central audit | None |
| GOV-09.01 | Partial | All authorized | AUDIT,CLUB,EVENT | 4 | 08.01 | Audit link highlights action in complete timeline across all actor types | origin filter does not hide lifecycle events | None |
| GOV-09.02 | Partial | Admin,Super | AUDIT,MARKET,FORUM,CASE,STUDENT,ADMIN | 4–7 | 09.01 | Document Club, application, Event, Marketplace, restriction, Forum, case, administrator and announcement lifecycle | legacy gaps do not imply invented events | Field and scope approval |
| GOV-09.03 | Partial | Admin,Super | AUDIT,UI | 4 | 09.01 | Actor/time, grouped dates, expandable reasons, before/after, preserved reversal rows | confidential fields stay scoped | None |
| GOV-10.01 | Missing | Student,Admin | MARKET,CASE | 5 | 06.02 | Finite/indefinite reasoned selling bans with DB time | no create, publish, reopen or direct override | Restriction criteria |
| GOV-10.02 | Missing | Student,Admin | MARKET,MSG | 5 | 10.01 | Hold Available and Reserved inventory and block selling messages | preserve buying, history and unrelated use | None |
| GOV-10.03 | Missing | Student,Admin,Super | MARKET,CASE | 5 | 10.02 | Expiry/lift restores eligibility, explicit eligible release only | no automatic republication, protected lift or sold reopen | None |
| GOV-11.01 | Conflicts | Seller,Admin | MARKET | 5 | 06.02 | Archive replaces Delete and preserves record for moderation | prohibit direct hard delete and restore of admin block | None |
| GOV-11.02 | Missing | Seller,Admin | MARKET,CASE | 5–6 | 11.01 | Separate owner/archive/sale/moderation and preserve title, description, price, category, statuses, reports and decisions | unrelated state cannot bypass block | None |
| GOV-11.03 | Partial | Seller,Admin | MARKET,CASE | 5–6 | 11.02 | Retain old photos/revisions privately after replace/remove | unauthenticated users and no-case staff denied, no product hard-delete | Retention policy |
| GOV-12.01 | Conflicts | Seller,Admin | MARKET | 5 | 11.02 | Available ↔ Reserved, either to Sold, archive preserves sale status | no role can reopen Sold | None |
| GOV-12.02 | Missing | Seller | MARKET,UI | 5 | 12.01 | Explicit irreversible Sold confirmation explains closure, history and declaration | cancel does not mutate | None |
| GOV-12.03 | Partial | Buyer,Seller | MSG,MARKET | 5 | 12.01,10.02 | Available can open, Reserved existing only, blocked/archived/sold read-only | no new general chat or post-closure writes | None |
| GOV-12.04 | Partial | Buyer,Seller | MSG,CASE | 5–6 | 12.03 | Concurrent send serializes with Sold, documented history/report access | reject send after committed closure without duplicate writes | None |
| GOV-13.01 | Implemented locally | Student,Admin | CASE,MARKET,MSG,FORUM | 6 | 11.03 | Report listing/conversation/message/thread/reply using specified reason lists and evidence | reject wrong target, excess and unauthorized reports | Evidence limits |
| GOV-13.02 | Implemented locally | Student,Admin | CASE | 6 | 13.01 | Dedup/rate limit and group related reports retaining each | no punishment based solely on volume | Rate policy |
| GOV-13.03 | Implemented locally | Admin | CASE | 6 | 13.02 | Submit/review/resolve/dismiss/reopen and combined module/reason/status/date/target/student/reviewer filters and paging | reject invalid status and unauthorized reopening | Status rules |
| GOV-14.01 | Implemented locally | Admin | CASE,AUDIT | 6 | 13.01,09.01 | Investigation compares reported and current content, explanation, related reports, subject history and actions | no fabricated legacy snapshot | Access scope |
| GOV-14.02 | Implemented locally | Admin,Student | CASE,MSG | 6 | 14.01 | Audited scoped evidence reads only | deny unrelated conversations, unauthorized bytes, reporter or confidential notes disclosure | Evidence policy |
| GOV-15.01 | Implemented locally | Admin,Super | FORUM,CASE,AUDIT | 6 | 06.02,13.03 | Warnings, reply hide, thread archive/lock, eligible restore and case reopen | no direct or protected bypass | Discipline policy |
| GOV-15.02 | Implemented locally | Student,Admin | FORUM,CASE | 6 | 15.01 | Restriction preserves authorized reads and other modules | blocks create/reply, retains evidence on edit or self-removal | Retention |
| GOV-16.01 | Backend implemented | Admin | STUDENT,CASE,AUDIT | 7 | 13.03,15.01 | Student detail shows account state, both permissions, warnings and history | allegations distinct from confirmed findings | Projection fields |
| GOV-16.02 | Backend implemented | Admin,Super | STUDENT,CASE | 7 | 16.01 | Reasoned warning, scope restriction and suspension | reject invalid, unapproved or protected reinstatement | Suspension criteria |
| GOV-17.01 | Backend implemented | Student | STUDENT,CASE | 7 | 08.01,13.03 | Official action/scope/reason/duration/next steps and My Reports | no reporter names or confidential notes | Notice content |
| GOV-17.02 | Backend implemented | Student,Admin,Super | STUDENT,CASE | 7 | 17.01,06.02 | Appeal ties to decision with evidence and another reviewer where practical | deny ineligible or protected reversal by ordinary admin | Appeal policy |
| GOV-17.03 | Backend implemented | Suspended student | AUTH,STUDENT | 7 | 16.02,17.02 | Self-only notice and eligible appeal remain | no normal app or unrestricted direct messages | None |
| GOV-18.01 | Partial | Admin A/B | CASE,AUDIT | 4–7 | 06.01,08.01 | Versioned writes and helpful refresh conflict, optional reviewer indicator | competing decisions cannot overwrite or suppress audit | None |
| GOV-19.01 | Partial | All | UI | 2–8 | 01.01 | Shared neutral Light/Dark, chosen references, icons, semantic colors and preserve branding | no literal copy or global redesign | Token scope |
| GOV-19.02 | Partial | Admin,Super | UI,ADMIN,AUDIT,CASE | 3–7 | 08.03,09.01 | Compact desktop filters and stacked mobile, filters/scroll restore, lifecycle highlighting, lock/explanation | no ordinary Super tools | None |
| GOV-19.03 | Partial | Student | UI,MARKET,MSG,FORUM | 5–7 | 12.02,15.01 | Photo-first, distinct states, compact composer and report actions | insufficient access never reveals data | None |
| GOV-19.04 | Partial | All | UI | 2–8 | 19.01 | 100–200 ms targeted transitions, reduced motion, skeletons, honest states, keyboard/AA/touch | no content fade or delay impairs action | None |
| GOV-20.01 | Local evidence | Student,restricted,suspended,Leader,Officer | AUTH,CLUB,MARKET,FORUM,STUDENT | 2–8 | 03.01 | Verify each permitted workflow and narrow suspension access | deny university authority and prohibited participation | Fixture identity approval |
| GOV-20.02 | Local evidence | Admin A/B,Super,suspended admin,anonymous | ADMIN,AUDIT,CASE | 3–8 | 07.02 | Verify equal ordinary, exclusive Super and targeted access | deny stale suspended and anonymous API, DB and Storage | Fixture identity approval |
| GOV-21.01 | Local evidence | All | OPS,UI,PHOTO | 1,8 | 01.01 | Run full regression, SQL, true browser, both themes and viewports | do not claim live success from mocks | Live test authorization |
| GOV-21.02 | Local evidence | All | AUTH,INV,ADMIN | 2–3,8 | 04.03 | Verify direct routes, existing-student invite denial, expired/revoked activation and clean retry | deny admin student-only or stale suspended access | Mail and fixture approval |
| GOV-21.03 | Local evidence | Buyer,Seller,Admin | MARKET,MSG,CASE | 5–8 | 12.04 | Exercise direct delete, terminal Sold, concurrent send, Reserved, closed report and media edits | deny evidence exposure and suspended seller bypass | None |
| GOV-21.04 | Local evidence | Student,Admin,Super | FORUM,CASE,AUDIT,STUDENT | 4–8 | 09.01,15.02 | Exercise bad actors, conflicting decisions, original history, at-time actors, indirect protection, expiry and Forum evidence | deny unauthorized attempts | None |
| GOV-21.05 | Partial | Owner,All | OPS,PHOTO,CLUB,EVENT,MSG | 1,8 | 05.03 | Loaded UI/network/console and preserve modules, photos, real sign-out/in with return path | clean only disposable fixtures | Re-entry verification |
| GOV-22.01 | Planned | Owner | OPS | 1–9 | 02.02 | Sequential phases, native audit/concurrency foundations before feature writes | no activation before dependencies and approval | Phase approval |
| GOV-23.01 | Review pending | All | OPS,UI | Every phase | 02.02 | Review rules, authorization, perspectives, transactional history, notices, accessibility, regressions and docs | no acceptance with undisclosed gaps | Owner acceptance |
| GOV-24.01 | Complete | Owner | OPS | 0 | 01.01 | Architecture and recommendations delivered, baseline unchanged | no preapproval edits or hosted writes | None |
| GOV-25.01 | Implemented locally | Seller,Admin | MEET,MARKET | 5 | 11.02 | On-campus selector, custom public location, optional instructions, server-validated ID and acknowledgement | reject missing/invalid/deactivated locations and off-campus options | Approved meeting points |
| GOV-25.02 | Implemented locally | Buyer,Seller | MEET,MSG,MARKET | 5 | 12.03 | Exact safety copy, physical meetup, no payment service, declaration-only Sold | no delivery, banking storage or advances workflow | None |
| GOV-25.03 | Implemented locally | Buyer,Seller,Admin | MEET,MARKET,MSG | 5 | 25.01 | Location in cards, details/closed history, My Listings, admin and conversation; location filter/reminder | no unauthorized historical access | None |
| GOV-25.04 | Implemented locally | Admin,Super | MEET,AUDIT,CASE | 5–6 | 25.01 | Manage approved catalog without code, audit historical changes, Unsafe Meetup Arrangement and Suspicious Payment Request | do not rewrite old labels or bypass protected decisions | Catalog authority |
| GOV-25.05 | Implemented locally | Seller,Admin | MEET,MARKET | 5–8 | 25.01,10.03 | Legacy transition preserves ownership, photos, messages and history; explicit new acknowledgement before publication/reactivation | no invented metadata or restriction bypass | Cutoff and version policy |
| GOV-25.06 | Partial | All | MEET,UI | 5–8 | 25.03 | Compact location/wallet/shield section, both themes/viewports and keyboard feedback | no oversized warnings or hidden errors | None |
| GOV-26.01 | In preparation | Owner | OPS | 1–9 | 01.02 | Use stable traceability IDs through all phases and document the existing photo real-account re-login gap | no silently omitted clauses | Review matrix |
