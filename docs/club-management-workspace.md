# Club management workspace audit

Stage 10 integrates the existing Leader and Officer tools into a club-scoped workspace. The desktop rail collapses into icons, the tablet rail starts compact, and phones use a dialog drawer. The application header retains the account menu and the existing student and administrator workspace switch. Opening the club workspace from About & Management or following an existing management deep link keeps those destinations available beside the content.

## Existing functionality and boundaries

| Destination | Existing operational capabilities | Access boundary |
| --- | --- | --- |
| Members | Grouped directory, search and join-date sorting, dedicated member details, removal and rejoin restrictions. Individual renewal invitations remain in Invitations. | Active club membership for authorized reads. Mutations use current Manage Members and per-record eligibility. |
| Invitations | Student name and exact ID search, new and renewal offers, authorized terms, external fees and payment instructions, pending offers and cancellation. Recipient invitation status/history remains in My Invitations. | Active eligible club and current invitation permissions. No club-wide invitation history contract. |
| Officers | Current and pending appointments, candidate search, appointment offers, delegated membership and Event permission editors, dismissal. Student acceptance and rejection remain in My Invitations. | Current Club Leader for appointment and permission management. Officer access is club-specific. |
| Events | Leader dashboard categories, Officer proposals, proposal review and arrangement submission, schedules, venue and photo workflows, Event lifecycle and cancellation, confirmed participants, invitations, walk-ins and attendance. | Existing proposal and per-Event capability RPCs decide access. University approvals and administrator-only freezing and venue reclamation remain in the administrator workspace. |
| Posts | Published feed, create and edit, images, audience visibility, per-post comments, author actions, deletion and available moderation actions. The existing student feed retains discussions and audience handling. | Existing posting, author and per-post action checks decide visibility and mutations. Authorized cleanup of an author’s own post remains available on its original route. |
| Club Settings | General identity reads and Leader membership settings for joining mode, term duration and external fee. | The current Leader of an active club can change membership settings. No general club profile editing contract is exposed in this workspace. |

The selector enumerates the existing led-club and officer appointment reads. Officer choices are filtered against current club state and effective permissions. Direct access to existing management pages remains governed by their own checks, including Event-specific or inactive historical access. These checks preserve workflows even if a secondary sidebar read is unavailable. The scope clears on club or account change. Existing editor draft confirmations also apply when switching clubs from the selector.

The overview shows counts only when an authorized read covers its complete result within the first page. A truncated, failed or unauthorized read omits its count. Active members counts the role-directory records, and upcoming Events counts the active published dashboard rows. Attention links use actual pending invitations, officer appointments, university approvals and Events requiring attention.

## Preview-only and future backend dependencies

- Messaging uses the Stage 9 isolated examples for eligible contacts, official groups and moderation. Production messaging and the proposed group moderator permission require their own backend work.
- The local post approval example shows the distinction between an audience setting and an approval decision. The existing backend publishes authorized posts directly and exposes no club approval queue or club-wide approval policy.
- Club appearance uses initials and an isolated settings example. Live logo and cover management depends on the deferred photo infrastructure.
- The leadership transfer demonstration is isolated. The operational nomination, cancellation, audit history, and recipient acceptance or rejection stay in the university and student workflows. Current Leaders have no self-service transfer contract.
- Expiry across the whole club, historical management ledgers for general membership invitations and officer appointments, and club-wide post policies require purpose-specific approved reads or writes. The Events destination is reachable by accepted Officers independently of proposal authority. It shows only discoverable Events with management capability, with separate proposal links when the proposal read is authorized. Existing direct Event links still cover authorized Events that discovery omits.

The [authorization inventory](club-management-permissions.md) maps student, membership, posting and Event actions to the repository-defined SQL checks. The private role review covers individual Event flags, membership and appointment states, and a five-club account. Live Supabase authorization remains unverified.

## Local review

Run npm run dev:components and open the [Leader workspace preview](http://localhost:5188/?view=management). The account menu identifies the design preview. Use surface=officer with fixture=officer for delegated access or fixture=limited for posting-only access. The default actor manages multiple clubs. Use fixture=administrator to test the existing workspace switch. The screenshot inventory supplies the paths for the other surfaces and interaction states. All records and actions in this preview are synthetic.
