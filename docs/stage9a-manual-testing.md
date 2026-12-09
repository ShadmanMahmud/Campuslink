# CampusLink — manual authenticated integration checklist

Prepared locally on 2026-11-27. **No checklist item below has been performed against real Supabase in this task.** Use PASS/FAIL/BLOCKED per item when it is actually run; record timestamp, role, disposable record label, sanitized error code and expected/actual outcome. Do not include passwords, access tokens, service-role keys, private email addresses or Student IDs in evidence.

## Prerequisites

- Identify an approved staging/disposable test project and approve creation/modification of its test records. A production login alone is not permission to run mutation/destructive tests.
- Use existing confirmed Taylor's student accounts: **S1** regular member, **S2** verified nonmember, **S3** second ordinary student/recipient; **O1** and **O2** accepted basic Officers (no membership-management permissions required); **L** current Club Leader; **A** verified platform administrator who is not a Leader/Officer/member of the test Club. Roles may share a person only in separate approved fixtures; distinct accounts give stronger isolation evidence.
- Have anonymous/unverified/wrong-domain account fixtures only where already approved; never bypass verification or create self-assigned administrator roles.
- Use separate browser profiles/devices for different accounts. Separate tabs of one origin may share the same Supabase session and do not prove two-account concurrency.
- Prepare approved active Open/Restricted test Clubs; disposable Public/Club-only/Officer-only Events and announcements; one free open Event, paid invitation-only Event, two venue-overlap candidates and an Event with one remaining place. Use clearly labeled test records and a documented cleanup owner.
- For time tests, use safe near-future fixtures or an isolated local backend/time harness authorized separately. Do not change a production clock or backdate production timestamps. The 12-hour invitation duration must not be weakened for testing; use an already issued authorized fixture and wait for its actual expiry when necessary.
- Record the applied migration/RPC versions and obtain the missing sanitized `get_marketplace_sellers()` definition before claiming the legacy Marketplace contract is audited. Do not execute schema changes as part of this checklist without separate approval.

## Verified students

| Item | Expected result | Accounts / simultaneous sessions |
|---|---|---|
| Login and direct `/clubs/events`, `/events`, `/clubs/my-events`, `/clubs/event-updates` access | Confirmed Taylor's student succeeds; anonymous redirects; unverified/wrong-domain fixtures are denied | One account per case |
| Global/Club discovery; partial/case-insensitive title, periods, sorting and multiple pages | Filters apply server-side across all pages; frozen/cancelled/unpublished/inactive-Club Events excluded | S1 and S2 for audience comparison |
| Public, Club-only, Officer-only direct Event links and changed eligibility | Only authorized full data or explicitly permitted essential history; no private body/metadata leak | S1, S2, O1; multiple roles |
| Free open registration and repeated click/replay | Exactly one confirmed active registration; capacity updates; no payment claim | S1; S2 observes capacity |
| Account-bound acceptance and decline | Only intended recipient can respond; declined/used invites cannot grant another term/registration | S1 recipient + S2 unintended recipient |
| Expiry at 12 hours, just before/at/after backend timestamp | Acceptance stops at expiry, reserved capacity releases without relying on a client clock | S1 recipient + L/O1 observer |
| Withdrawal before start; historical rows and rejoin | Capacity releases; original history preserved; rejoin needs a new registration/invitation | S1 + organizer observer |
| My Events and Event Updates | Only current-account records; cancelled Event is not described as ongoing; notices do not claim email/push delivery | S1 then S2 account switch |

## Club Officers

| Item | Expected result | Accounts / simultaneous sessions |
|---|---|---|
| Basic Officer creates/edits/cancels own proposal | Works without Club member-management permissions; version/history preserved | O1 |
| O2 or regular member opens O1 private proposal | Denied; no title/body/history leak | O1, O2, S1 |
| Dismiss O1 / expire membership while a proposal is open | Editing authority disappears after authoritative refresh; stale write rejected | L + O1 |
| Existing proposal during a vacancy | Eligible Officer may edit/cancel existing pending proposal; cannot submit new one or accept/reject | A/L authorized vacancy workflow + O1 |
| Event candidate name, duplicate name and exact Student ID search | Only Event-eligible candidates; ambiguous IDs give no selection; no emails/IDs in results | O1 plus approved candidate fixtures |
| Issue invitation, try cancelling O2 invitation | O1 can issue; can cancel own only; current Leader can cancel any permitted pending invite | O1, O2, L |
| Remove confirmed participant with required reason | History recorded, Event capacity released; Club membership/rejoin restriction unchanged | O1 + S1 participant |
| Leader-only plan/revision/cancellation and admin deep links | Officer denied by backend, including during vacancy | O1; A/L compare separately |
| Published-Event management during vacancy | Eligible Officers retain participation-management access; no Leader lifecycle rights | O1 + administrator managing vacancy |

## Club Leaders

| Item | Expected result | Accounts / simultaneous sessions |
|---|---|---|
| Accept/reject O1 proposal; rejected reason; same-path arrangements filter navigation | Status/history correct; acceptance does not publish/book/register; URL query selects intended list | L + O1 |
| Direct Leader plan and uncertain creation response | Origin remains Leader-created; inspect existing plans before another deliberate attempt | L |
| Save/reopen draft; title-only edit with nonzero seconds/fractions | Original schedule preserved exactly; expected attendance distinct from capacity | L |
| On-campus submit, then save/re-submit after changes request | Immutable revisions preserved; old review cannot approve a new revision | L + A |
| Off-campus publication | Explicit confirmation, backend-confirmed Event, no new Announcement | L + S1 observer |
| Published off-campus revision versus on-campus/frozen proposal | Direct activation only where permitted; pending revision does not replace effective arrangements/booking | L + A + S1 observer |
| Change audience/fee/mode after invitations or even ended registrations | Backend rejects protected changes; frontend shows safe error without implying success | L + S1/O1 fixtures |
| Before-start and ongoing cancellation | Current Leader permitted according to Phase 5; participant history retained; refunds external | L + S1 invited/confirmed accounts |
| Replace Leader while old Leader form is open | Former Leader immediately loses lifecycle authority; new Leader follows accepted-nomination workflow | A + old/new Leader |

## University administrators

| Item | Expected result | Accounts / simultaneous sessions |
|---|---|---|
| Admin with no Club role inspects private concepts/posts/Event plans | Inspection succeeds; no Club membership/Officer publishing rights gained | A + S2 comparison |
| Initial review approve/reject/request-changes | Exact revision/version; reason required; on-campus approval records external availability acknowledgement/reference and atomically publishes/books | A + L |
| Published revision review | Old effective arrangements/booking retained until approval; rejected revisions leave them unchanged | A + L + S1 observer |
| Frozen reschedule | Extra explicit authorization; proposed schedule and current deadline shown; ordinary approval cannot silently change deadline | A + L |
| Venue create/edit, disabled state, capacity and date-range booking pages | Correct versions; approved cross-Club bookings visible only to admins; no university-wide availability claim | A + second Club fixture |
| Private post images, deleted comments and moderation history | Authenticated downloads only; missing cleaned-up files show fallback; no ordinary read API bypass | A + S2 |
| Archive/unarchive each audience and inactive-Club announcement | Archive hides from ordinary authors/Leaders; unarchive retains audience and inactive-Club restriction; deleted post cannot restore | A + author/L + S1/S2 |
| Revoke A while inspection/write is open | Protected content/images cleared; write denied; no automatic retries | Authorized administrator managing test role + A |

## Privacy and account switching

- **Requires at least two accounts (A/L/O1 and S2):** open restricted content, switch/login/logout, then navigate/back/refresh. No previous account's details, selected candidates, images, reactions, comments or audit reason remains. Aborted preflight must not issue a write under the replacement session.
- **Two same-origin tabs:** archive an announcement in one and observe invalidation/URL revocation in the other. Also verify focus/periodic fallback. This is separate from two-account testing because session storage can be shared.
- **Different profiles/devices:** remove membership/Officer/admin access, suspend/archive the Club or hide a post while a reader is open. Confirm secure Storage/RPC denial on the next read and mutation; document the focus/poll delay rather than claiming instantaneous remote removal. Existing downloaded files/screenshots cannot be revoked.
- **S1/S2 forwarded links:** copying an invitation link/ID never permits the wrong account to accept. Private titles/counts/author options must not be discoverable through search/filter combinations.
- **All roles:** use keyboard-only navigation, visible focus, ARIA suggestions and confirmation/error flows. Inspect actual layouts at narrow mobile widths and desktop; local Happy DOM tests do not establish rendering quality.

## Event capacity and concurrency

- **At least O1 + O2 + S1/S2 in independent sessions:** race two invitations for the final place; then race direct registration against invitation issuance. Occupied = confirmed + currently eligible unexpired pending offers must never exceed capacity.
- **Recipient + organizer:** accept an invitation at capacity. The reserved place becomes confirmed without double-counting. Duplicate acceptance cannot add another registration.
- **L/O1 + recipient:** race removal/withdrawal/eligibility loss against acceptance. History and final capacity remain consistent; old accepted invites cannot resurrect removed participation.
- **Two sessions of L or A:** race saves/reviews/moderation with the same version. One succeeds; stale writes reject and refresh without replacing newer state.
- **Two Clubs + A:** approve overlapping reservations for the same venue concurrently. One must reject/roll back fully. Adjacent half-open bookings may meet at the same boundary. External facility availability still requires manual verification.
- **Any mutating role:** simulate a lost response in approved staging after a request may have committed. The UI blocks automatic repetition and reloads the current state before another deliberate action.

## Event freezing and cancellation

- **A + L + O1 + recipient:** freeze before start. No new invitations, organizer cancellation/removal; valid existing invite acceptance and student withdrawal remain governed by the backend.
- **A + L:** propose a frozen schedule change. Current deadline must remain fixed until exact, separately authorized administrator approval activates a revision. Leader cannot extend it.
- **A + recipient/observer:** cross the exact freeze deadline while the unfreeze form is open. Read status becomes effectively cancelled and unfreeze fails even if persisted maintenance has not run. Cancelled/completed terminal Events never revive.
- **L + O1 + S1:** suspend/archive/re-activate approved Club fixtures. Organizer actions remain blocked while inactive; previously confirmed history stays; archived pending offers do not revive. Check suspended-club acceptance rights against Phase 4.
- **L/A + two affected students:** cancellation cohort distinguishes confirmed participants from pending invitees, never attendance/payment. Reservations close atomically and history remains. In approved backend tests, verify outbox/status snapshot generation separately from delivery.
- **Time-controlled backend harness, not production:** test exact invitation/start/end/freeze boundaries, scheduled reconciliation lag, rollback and outbox uniqueness/idempotency. An authorized future maintenance test must not be confused with installing a scheduler or starting Stage 9B.

## Existing-feature regressions

- **S1 + S2:** Marketplace browse/search/details/images, create/edit/status/delete only on approved disposable listings; seller name privacy; no authentication regression. Verify the manually-created seller RPC definition separately.
- **S1:** Profile creation/read/save with immutable authenticated email/Student ID/university rules.
- **L + O1 + S1 + A:** Club directory/My Clubs, application approval/withdrawal/dismissal, membership joins/leaves/removal/restrictions, restricted renewal invitations, accepted Officer permissions, leadership nomination and vacancy behavior.
- **Author/O1 + L + S1/S2 + A:** announcement create/edit/image previews, title/author/sort filters, author deletion after losing role, audience-restricted comments/likes, archived/inactive hiding and original audience restoration.
- **All roles:** global navigation, direct links, not-found handling, loading/empty/error states and logout. No Event action should unexpectedly create a Club Post or process a payment.

## Acceptance gate

Local static/offline success alone is not live integration approval. Before accepting full Stage 9A, run the authorized multi-account and concurrency scenarios, record blockers and verify the actual applied schema/RLS/Storage configuration. Stage 9B schedulers/delivery and Stage 9C deployment remain separately authorized work; this checklist does not approve or start them.
