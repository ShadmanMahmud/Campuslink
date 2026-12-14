This message contains the complete consolidated CampusLink development specification, including all 25 sections and the latest stable Git checkpoint.

Read the entire specification before proceeding. You are authorized to begin Phase 0, the read-only architecture audit, after reviewing all requirements.

Do not begin implementation until I have reviewed and approved your architecture audit and proposed implementation plan.

# CampusLink — Administration Restructure, Security, Moderation and User Experience Enhancement

## 1. Project context

CampusLink is a university engagement platform designed for Taylor's University, developed using React, TypeScript, Vite, React Router, Supabase and PostgreSQL.

The application currently contains three workspaces:

- Student Mode
- Club Management
- University Administration

Following our capstone supervisor's feedback and subsequent requirement discussions, we are introducing a substantial architectural improvement focused on account separation, administrative governance, Marketplace security, Academic Forum moderation, accountability and user experience.

This is an enhancement of the existing application, not a complete rebuild.

Preserve all existing functionality unless a requirement below explicitly changes its behavior.

Read AGENTS.md, existing documentation, database migrations, tests and current implementation before making architectural decisions.

Maintain a project-level implementation specification and progress document so that the complete requirements survive conversation interruptions and usage limits.

## 2. Development methodology

Do not implement the entire specification in one uncontrolled operation.

Begin with a comprehensive read-only architecture audit. Identify existing implementations, reusable components, conflicting assumptions, database dependencies, security risks and migration requirements.

Create a phased implementation plan covering every requirement in this specification.

After receiving approval, implement one phase at a time.

For each phase:

1. Inspect the existing application in the browser.
2. Identify every affected user perspective, route, component, database operation and permission.
3. Implement the database, backend and frontend requirements together where appropriate.
4. Test authorized and unauthorized behavior.
5. Inspect the actual rendered interface.
6. Refine visual and interaction problems.
7. Run applicable automated tests.
8. Update documentation and the implementation progress checklist.
9. Present results and stop for approval.

Do not leave partially implemented features exposed to ordinary users.

Use a dedicated development branch after confirming the current Git state. Preserve existing branches and branding checkpoints.

Do not merge, force-push, change repository visibility or apply hosted database migrations without explicit approval.

## 3. Account architecture

CampusLink must support two mutually exclusive account categories:

- Student accounts.
- Administrative accounts.

Administrative accounts can have either University Administrator or Super Administrator authority.

A student account must never simultaneously hold university administrative privileges.

A club leader, secretary or officer remains a student and receives Club Management access according to existing club-level permissions.

### Student accounts

- Retain the existing verified Taylor's University student email registration process.
- Preserve the existing student profile and student ID mechanism.
- Automatically direct students to Student Mode after login.
- Allow Club Management access only when existing club permissions authorize it.
- Never allow students to access University Administration.
- Never allow student accounts to promote themselves into administrative accounts.

### University Administrator accounts

- No public administrator registration.
- Administrators receive an invitation from a Super Administrator.
- Any valid, accessible email address may be used during prototype development.
- Do not require a Taylor's University staff email domain.
- An invitation must not convert an existing student account into an administrator account.
- Administrator accounts must never receive automatic student profiles or student permissions.
- Administrators must not participate in Marketplace, Academic Forums, club memberships or events as students.
- Administrators may access relevant student-generated information for authorized administrative purposes.

### Super Administrator accounts

- Securely provision the first Super Administrator through an authorized Supabase backend process.
- Support at least one Super Administrator.
- Do not implement additional Super Administrator appointment or transfer mechanisms without approval.
- The Super Administrator has all ordinary administrative permissions and exclusive administrator management and oversight capabilities.
- Prevent accidental removal or suspension of the last active Super Administrator.
- Establish a documented emergency recovery procedure.

Use protected database authorization records or trusted server-controlled authorization metadata.

Never rely on editable user metadata, local storage, frontend navigation visibility or email addresses alone to grant administrative authority.

## 4. Authentication and invitation workflow

Retain one common CampusLink login page.

After successful authentication, determine the user's account category and authority through trusted backend authorization.

Automatically redirect:

- Students to Student Mode.
- Administrators to University Administration.
- Super Administrators to University Administration with additional management tools.

Remove Student Mode and Club Management switching options from administrative accounts.

Implement administrator invitation onboarding using Supabase Auth and secure server-side operations.

The intended flow is:

1. Super Administrator enters the recipient's name and email.
2. Backend verifies the Super Administrator's authority.
3. Backend checks for existing accounts and pending invitations.
4. Create the invitation and protected pending administrator record.
5. Send an invitation email.
6. Recipient accepts the invitation.
7. Recipient completes their administrator profile and establishes their own password.
8. Backend verifies invitation validity and activates the account.
9. Administrator subsequently logs in normally.

Handle expired, revoked, duplicate, already-used and invalid invitations.

Prevent invitation replay and unauthorized role assignment.

Ensure a failed invitation or interrupted activation cannot leave an account with unintended administrative or student privileges.

Provide appropriate invitation resend and revocation functionality.

Inspect the current Supabase email and SMTP configuration. Do not purchase services or change email settings without approval.

Privileged Supabase keys must remain exclusively in secure server-side environments.

## 5. Existing account migration and data preservation

My existing student account currently possesses university administrator privileges.

Preserve its original authentication user ID and all associated student data.

The migration must preserve:

- Student profile and profile photo.
- Marketplace listings, photos and conversations.
- Club memberships and leadership positions.
- Club branding and uploaded images.
- Events and participation records.
- Academic Forum threads and replies.
- Messages, notifications and invitations.
- Existing club approvals and rejections.
- Existing administrative decisions and restrictions.
- Historical administrative action attribution.

Do not delete and recreate my existing student account.

Create and verify the separate Super Administrator identity before removing administrative privileges from the existing student account.

Inspect foreign keys, cascade behavior and dependencies before removing or restructuring administrator role records.

Preserve historical administrative attribution accurately. Do not falsely assign previous actions to the new Super Administrator.

Historical decisions should remain effective unless subsequently reversed through authorized operations.

Treat legacy administrative decisions as ordinary administrative decisions unless existing evidence establishes otherwise.

Create a verified backup and migration recovery plan before applying database changes.

Test migrations against a safe development or staging environment before requesting approval for hosted execution.

Compare relevant data and relationships before and after migration.

Do not fabricate historical records that were never captured by the original system.

## 6. Administrative authority

All ordinary University Administrators have equal operational authority.

Do not create individual administrator permission configurations or administrator ownership restrictions.

Ordinary administrators must be able to:

- Perform all existing ordinary administrative operations.
- Review decisions made by other ordinary administrators.
- Correct eligible administrative decisions.
- Reverse eligible restrictions imposed by another ordinary administrator.
- Continue investigations started by another administrator.

The Super Administrator has the same operational authority plus exclusive account management and protected decision authority.

Protected Super Administrator decisions cannot be reversed or bypassed by ordinary administrators.

The Super Administrator may reverse their own protected decisions.

Protection must apply to significant moderation, approval, restriction and authorization decisions rather than routine cosmetic edits.

During the audit, propose an explicit protected-action matrix for approval.

Prevent indirect bypasses, including modifying related records, restoring archived content, replacing restrictions or using alternative API operations.

All protections must be enforced by the backend and database, not only disabled buttons.

Preserve existing Club Management hierarchy and officer permission rules.

## 7. Administrator Management

Add a Super Administrator-exclusive Administrator Management section within University Administration.

Do not create a fourth workspace.

The page should provide:

- Active administrator accounts.
- Pending invitations.
- Expired and revoked invitations.
- Suspended administrators.
- Search and status filters.
- Invite administrator action.
- Resend or revoke invitation.
- Suspend and reactivate administrator.
- Individual administrator details and activity history.

Suspension must prevent administrative operations immediately, including operations attempted through existing authenticated sessions.

Suspension must not erase historical administrative actions.

Ordinary administrators cannot manage administrator accounts.

Administrator account management actions must be audited.

Recommend an appropriate multifactor authentication strategy and implement it according to the approved security requirements before production use.

## 8. Centralized administrative audit log

Implement or extend a centralized administrative audit system covering significant operations across CampusLink.

The comprehensive cross-platform audit interface is exclusive to the Super Administrator.

Ordinary administrators may access relevant entity-level decision histories required for their operational responsibilities.

Audit filtering must support simultaneous selection of:

- Administrator.
- Administrator authority at the time of action.
- Module.
- Action type.
- Entity type.
- Entity identifier.
- Date range.
- Protected decision status.
- Reversal status.
- Search terms.

For example, the Super Administrator must be able to select a particular administrator, filter by Clubs and Rejected, and inspect all relevant club application rejections.

Similarly, filtering by Events and Frozen should show event freezes performed by the selected administrator.

Every significant audit record should contain:

- Stable action identifier.
- Actor identifier.
- Historical actor name or appropriate attribution.
- Actor authority at the time of action.
- Entity type and identifier.
- Action performed.
- Server-generated timestamp.
- Reason where applicable.
- Relevant previous and new values.
- Protected decision status.
- Related report or investigation identifier.
- Reference to any original decision being reversed.

Generate audit records through trusted backend operations.

For successful database mutations, ensure the mutation and its audit record are committed consistently within the same transaction where possible.

Protect audit records against modification or deletion through the application, including by the Super Administrator.

Do not store passwords, credentials, access tokens or unnecessarily sensitive information.

Implement server-side filtering and pagination rather than downloading the entire audit history to the browser.

## 9. Entity lifecycle history

The audit log and entity lifecycle history must be connected.

The audit log explains what an administrator has done.

The lifecycle history explains everything relevant that has happened to an entity since its creation, within the available recorded history.

Clicking an audit record must open the corresponding entity's lifecycle history and highlight the selected action.

The lifecycle must include relevant actions from all authorized actors, regardless of the administrator filter applied in the original audit log.

For an event, the history should include applicable:

- Creation.
- Submission.
- Initial approval or rejection.
- Resubmission.
- Edits to event details.
- Changes to venue, capacity, schedule or registration settings.
- Freezing and unfreezing.
- Cancellation.
- Completion.
- Administrative intervention.
- Reversal of decisions.

Apply equivalent histories to:

- Club applications.
- Clubs and leadership changes.
- Events.
- Marketplace listings.
- Student restrictions.
- Academic Forum content.
- Moderation cases and reports.
- Administrator accounts.
- University announcements.

Use a reusable lifecycle history architecture and UI component.

Show who performed each action, when it occurred, why it occurred and what changed.

For edits, present relevant field-level before-and-after values instead of long descriptive paragraphs.

Use chronological ordering, date grouping and expandable records.

Never remove the original action when a decision is reversed.

If an entity has incomplete historical data from before this feature was introduced, explicitly indicate that limitation.

## 10. Marketplace selling restrictions

Introduce Marketplace-specific selling restrictions.

Administrators must be able to prevent a student from creating or publishing further Marketplace listings without necessarily suspending their entire CampusLink account.

Support temporary restrictions and indefinite restrictions until lifted.

Require an administrative reason and record the responsible administrator, start time and expiration where applicable.

A selling-restricted student must not be able to:

- Create or publish new listings.
- Reactivate archived listings.
- Bypass restrictions through direct API requests.
- Continue selling through existing active listings.

Existing available or reserved listings must be removed from public selling availability while the restriction is active.

Preserve previous listings, conversations and historical records.

Do not automatically republish restricted listings without an approved restoration policy.

The student should retain browsing and eligible buying functionality, access to previous history, and unrelated CampusLink functionality.

Provide an appropriate explanation of the restriction in Marketplace and disable prohibited actions.

Temporary restrictions must expire according to trusted server-side time, not the browser clock.

Ordinary administrators can lift eligible ordinary administrator restrictions.

Protected Super Administrator restrictions cannot be lifted or bypassed by ordinary administrators.

## 11. Marketplace archiving and evidence retention

Remove permanent listing deletion from student functionality.

Replace Delete with Archive listing.

Students may archive their own listings, removing them from public browsing while retaining their records.

Administrators must retain authorized access to archived listings for legitimate moderation purposes.

Separate sale status, owner archiving and administrative moderation state so that one cannot accidentally override another.

Preserve relevant listing information and revisions, including:

- Title.
- Description.
- Price.
- Category.
- Listing photographs.
- Sale status.
- Archive status.
- Reports.
- Administrative decisions.

Replacing or removing a photo from a public listing must not destroy preserved moderation evidence.

Ensure retained photographs remain private and accessible only according to appropriate authorization.

Students must not be able to restore administrator-archived listings.

Eligible student-archived listings may be restored only when the seller is unrestricted and the listing has not been sold or administratively blocked.

Do not provide permanent evidence deletion through the student or ordinary administrator interface.

Define a controlled retention policy for historical content, photographs and evidence before production deployment. Do not interpret archiving as permission to retain personal information indefinitely.

## 12. Marketplace sale state and messaging

Implement strict backend-enforced listing status transitions.

Available:
- May become Reserved.
- May become Sold.
- May be archived.

Reserved:
- May become Available if the arrangement falls through.
- May become Sold.
- May be archived.

Sold:
- Terminal sale status.
- Cannot return to Available or Reserved.
- May be archived without changing the permanent Sold status.

Neither students nor administrators may bypass the terminal Sold status through ordinary application operations.

A seller wishing to sell a returned or different item must create a new eligible listing rather than reopen the original sold listing.

Before marking an item as sold, display a prominent confirmation dialog explaining:

- This action cannot be undone.
- The listing cannot become available again.
- All conversations associated with the listing will close immediately.
- Existing listing and conversation history will remain accessible as authorized.
- Marking an item as sold is a seller declaration, not a verified financial transaction.

Require explicit confirmation.

Messaging rules:

Available:
- Eligible buyers may start new listing-specific conversations.
- Existing authorized participants may communicate.

Reserved:
- No new buyer conversations.
- Existing eligible conversations may continue, allowing collection arrangements and transaction coordination.

Sold:
- No new conversations.
- All associated existing conversations become read-only immediately.
- Previous messages remain accessible to authorized participants.

Archived or administratively blocked:
- No new conversations or messages while blocked.
- Preserve authorized history.

Do not introduce general student-to-student messaging.

Enforce messaging restrictions at the backend, including simultaneous requests attempting to send a message while a listing is being marked sold.

Marking a listing sold and enforcing its conversation closure must be consistent and atomic from the user's perspective.

Retain appropriate reporting functionality for sold and archived listings and closed conversations.

## 13. Reports and Moderation

Create a centralized Reports & Moderation module in University Administration, covering Marketplace and Academic Forums.

Students must be able to report relevant content.

Marketplace report targets:

- Listings.
- Relevant Marketplace conversations or messages.

Marketplace report reasons include:

- Suspected counterfeit products.
- Scam or fraud.
- Misleading information.
- Prohibited items.
- Harassment.
- Spam.
- Other.

Academic Forum report targets:

- Threads.
- Individual replies.

Forum report reasons include:

- Harassment or bullying.
- Suspected academic misconduct.
- Inappropriate content.
- Unauthorized disclosure of personal information.
- Spam.
- Deliberately misleading content.
- Other.

Allow appropriate explanations and supporting evidence.

Prevent abuse through duplicate-report controls, input validation and appropriate rate limits.

Do not automatically establish guilt or impose punishment solely because a student receives multiple reports.

Group related reports into moderation cases where appropriate while retaining every individual report.

Report and case statuses should support:

- Submitted or pending.
- Under review.
- Resolved.
- Dismissed.
- Reopened where authorized.

The moderation dashboard must support combined filtering by module, report reason, status, date, target, reported student and reviewing administrator where applicable.

Provide clear counts, searchable records and server-side pagination.

## 14. Moderation investigation interface

A moderation case should provide organized access to:

- Reported content.
- The version of the content that was reported.
- Current content state.
- Submitted explanations and evidence.
- Related reports.
- Relevant student moderation history.
- Entity lifecycle history.
- Previous administrative decisions.
- Available moderation actions.

Do not overwhelm administrators by displaying all information simultaneously.

Use overview information, tabs or expandable sections and clearly structured action controls.

Private conversation evidence must be accessible only through appropriately authorized and logged investigation operations.

Do not give administrators unrestricted access to every private student conversation.

Reporter identities and confidential investigation information must not be disclosed to the reported student.

## 15. Academic Forum moderation and restrictions

Implement or extend appropriate administrative controls:

- Issue warnings.
- Hide individual replies.
- Archive threads.
- Lock threads against further replies.
- Restore eligible moderated content.
- Restrict student forum participation.
- Resolve and reopen moderation cases.

A forum-restricted student should retain unrelated CampusLink functionality and may continue reading forum content where authorized, but cannot create threads or replies.

Preserve relevant historical versions of edited or removed forum content for legitimate moderation purposes.

Student removal of their own content should remove it from ordinary public visibility without destroying required moderation evidence.

Enforce restrictions and restoration permissions at the backend.

Apply Super Administrator protection and audit logging consistently.

## 16. Student moderation history

Add an authorized administrative student overview containing relevant:

- Account information.
- Current selling permissions.
- Current forum participation permissions.
- Account restrictions.
- Official warnings.
- Relevant reports and moderation cases.
- Listing and forum moderation history.
- Previous restrictions and reinstatements.
- Related lifecycle histories.

Separate confirmed policy violations from unverified allegations.

Do not treat unresolved reports as established disciplinary history.

Support warnings, module-specific restrictions and account-level suspensions according to approved policies.

Require reasons for significant moderation decisions.

## 17. Notifications and student appeals

Students must receive official system notifications when significant administrative decisions affect them.

Notifications should explain:

- Action taken.
- Appropriate reason.
- Affected content or functionality.
- Restriction duration where applicable.
- Available next steps.

Do not expose confidential administrative notes or reporter identities.

Add a My Reports view or integrate it appropriately with the existing Activity experience.

Allow students to track the status of their submitted reports without accessing confidential information.

Provide an appeal workflow for eligible restrictions and moderation decisions.

An appeal must reference the original decision and allow an explanation and relevant evidence.

Where practical, another ordinary administrator should review an appeal against an ordinary administrator's decision.

Protected Super Administrator decisions may only be reversed by the authorized Super Administrator.

Account-level suspension must not make it impossible for a student to view their suspension notice or submit an eligible appeal. Design narrowly authorized access for these purposes without restoring normal application access.

Do not introduce unrestricted direct messaging between students and administrators.

## 18. Concurrent administrative operations

All ordinary administrators have equal authority, so multiple administrators may investigate the same case.

Do not create permanent case ownership restrictions.

Prevent simultaneous conflicting actions from silently overwriting each other.

Use appropriate transactional checks, record versioning or equivalent concurrency controls.

When another administrator has changed a case, show a clear message requiring the current administrator to refresh and review the latest state.

Where useful, show an informational under-review indicator identifying the responsible reviewer.

Every reversal or subsequent decision must create a new audit record.

## 19. UI and visual design direction

The new interfaces must look like parts of one professionally designed application, not unrelated AI-generated dashboards.

Use GitHub Mobile as a primary visual reference, particularly for dark mode, colored feature icons, grouped lists, readable typography and responsive interactions.

Use Linear and Stripe Dashboard as secondary references for dense administrative information and operational interfaces.

Do not copy these applications literally.

### Appearance

- Neutral near-black dark mode.
- Crisp white primary text.
- Neutral gray secondary text.
- No unnecessary pink or purple-tinted interface surfaces.
- Clean white or near-white light mode.
- Controlled blue or existing approved brand accent.
- Meaningful semantic colors for approvals, warnings, restrictions and destructive actions.
- Selectively colored feature icons.
- Consistent Lucide iconography.
- Avoid decorative gradients, glow effects and unnecessary glassmorphism.
- Avoid unnecessary borders, separators and nested containers.
- Use whitespace, typography and alignment to establish hierarchy.
- Preserve relevant student and club branding, photos and identity imagery.
- Use shared design tokens and reusable components.

Do not introduce a separate competing design system for the new administrative features.

Do not perform the complete global redesign yet. Make the new interfaces consistent and professionally styled while preserving unrelated pages.

### Administration workspace

Keep University Administration as one shared workspace.

Super Administrator-exclusive navigation should include:

- Administrators.
- Audit log.
- Protected decisions, preferably reusing the audit interface with an appropriate filter.

Reports & Moderation should be available to all authorized administrators.

### Audit log interface

Desktop:
- Compact filter toolbar.
- Searchable table or structured list.
- Clearly visible actor, action, entity, module and timestamp.
- Selected record opens an entity detail panel or dedicated view.
- Preserve filters and scroll position when navigating.

Mobile:
- Compact filters accessible without excessive screen usage.
- Readable stacked records.
- Dedicated lifecycle detail view.
- Back navigation preserves previous filters and position.

### Lifecycle interface

- Current entity status and summary at the top.
- Vertical timeline grouped by date.
- Compact action headings.
- Actor and timestamp visible without expanding.
- Expandable reasons and details.
- Clear before-and-after field comparisons.
- Text labels accompanying semantic colors.
- Protected decisions identified by a lock icon and explanation.
- Long content wrapped appropriately.
- No unnecessary walls of text or repeated cards.

### Marketplace interface

- Preserve the photo-first listing experience.
- Add clear restriction notices where needed.
- Replace Delete with Archive.
- Separate active, sold and archived listings appropriately.
- Show administrative restrictions distinctly from seller archiving.
- Provide a clear irreversible Sold confirmation dialog.
- Replace closed conversation composers with a concise read-only explanation.
- Keep reporting accessible where authorized.

### Academic Forums

- Compact thread and reply layouts.
- Avoid excessive nested containers.
- Use a smaller reply composer that expands naturally while typing.
- Clear notices for locked threads, hidden content and participation restrictions.
- Consistent reporting and moderation controls.

### Interaction and motion

Make CampusLink feel responsive and alive.

Include appropriate:

- Button press feedback.
- Hover and focus transitions.
- Smooth dialog opening and closing.
- Animated active tab indicators.
- Smooth expansion of lifecycle records.
- Natural transitions when updating status.
- Skeleton loading states.
- Specific error and empty states.
- Clear success feedback.
- Scroll-aware sticky headers where useful.
- Subtle content edge fading beneath appropriate fixed headers.
- Scroll-position preservation.
- Mobile-safe navigation and touch controls.

Keep most transitions around 100–200 milliseconds where appropriate.

Do not delay ordinary actions with unnecessary animations.

Do not fade readable content indiscriminately.

Respect prefers-reduced-motion.

Meet WCAG AA contrast expectations, keyboard accessibility, visible focus indicators and appropriate mobile touch-target sizes.

## 20. User-perspective verification

For every new feature, explicitly verify behavior from all affected perspectives.

### Normal student

Verify registration, login, Marketplace, Clubs, Events, Forums, reporting, notifications and unauthorized administration access.

### Restricted student

Verify prohibited actions are blocked, explanations appear correctly and unrelated functionality remains usable.

### Suspended student

Verify ordinary access is denied while approved notice and appeal functionality remains accessible.

### Student club leader and officer

Verify existing Club Management permissions and workflows remain unchanged.

Verify they cannot acquire university administrator authority.

### Ordinary Administrator A

Verify moderation, investigation, restrictions, approvals and relevant lifecycle history.

### Ordinary Administrator B

Verify eligible decisions made by Administrator A can be reviewed and reversed.

### Super Administrator

Verify all ordinary administrator capabilities plus invitations, administrator management, comprehensive audit filtering and protected decisions.

### Suspended administrator

Verify existing sessions cannot continue administrative operations.

### Unauthorized and unauthenticated users

Verify protected routes, APIs, database operations and Storage objects cannot be accessed through unauthorized requests.

## 21. Mandatory testing requirements

Do not rely only on successful compilation.

Use actual browser testing with the running CampusLink application, preferably the existing authorized Edge browser integration.

Use separate authorized browser sessions or disposable test identities for multi-account workflows.

Do not request my passwords or modify legitimate existing student data without approval.

Create controlled fixtures for testing where necessary.

Required scenarios include:

- Student attempts to open administrator routes directly.
- Administrator attempts to open Student Mode and Club Management.
- Administrator attempts student-only database operations.
- Existing student receives an invalid administrator invitation attempt.
- Invitation expires or is revoked before activation.
- Invitation activation is interrupted and retried.
- Admin A imposes a restriction and Admin B reverses it.
- Ordinary administrator attempts to reverse a protected Super Administrator decision.
- Ordinary administrator attempts an indirect bypass of protection.
- Suspended administrator attempts an operation using an existing session.
- Restricted seller attempts to create, publish or restore a listing.
- Seller attempts to permanently delete a listing through a direct request.
- Sold listing attempts to return to Available or Reserved.
- Message is sent concurrently with a listing being marked sold.
- Reserved listing rejects new conversations while allowing eligible existing communication.
- Closed conversation retains history and reporting access.
- Reported listing is edited, archived or has photographs replaced after reporting.
- Reported forum content is edited or removed after reporting.
- Multiple administrators submit conflicting decisions simultaneously.
- Audit records correctly identify the responsible historical actor.
- Clicking a filtered audit record opens the complete entity lifecycle.
- Reversing a decision preserves the original history.
- Unauthorized users attempt to read retained evidence.
- Expired temporary restrictions behave according to server-side time.
- Existing student photos and club photos remain correctly rendered.
- Existing student, club, event and messaging functionality remains operational.

Inspect browser console errors, failed network requests and rendered states.

Test desktop and mobile viewports in both light and dark modes.

Capture before-and-after screenshots and inspect them for actual visual quality.

Perform visual refinement rather than accepting the first implementation.

Run TypeScript checks, repository lint, production build, existing regression tests, new authorization tests and relevant database integration tests.

Distinguish mocked tests, local integration tests and actual hosted verification.

Clean up disposable test data without affecting legitimate records.

Never claim a scenario was verified if browser, account or backend access prevented testing.

## 22. Proposed implementation phases

Phase 0:
Read-only architecture audit, requirements mapping and migration planning.

Phase 1:
Stable Git checkpoint, database backup planning and safe migration preparation.

Phase 2:
Student and administrative account separation, historical data preservation and authorization foundations.

Phase 3:
First Super Administrator provisioning, administrator invitations, account activation and Administrator Management.

Phase 4:
Equal administrator authority, protected decisions, centralized audit foundations and entity lifecycle histories.

Phase 5:
Marketplace restrictions, archiving, historical evidence retention, terminal Sold status and messaging closure.

Phase 6:
Marketplace and Academic Forum reporting, centralized moderation, forum restrictions and investigation interfaces.

Phase 7:
Student moderation history, notifications, appeals and concurrency safeguards.

Phase 8:
Cross-workspace security validation, migration verification, browser-driven usability refinement and regression testing.

Phase 9:
Complete CampusLink visual redesign using the separately approved design workflow.

You may recommend dependency-related changes to the phase order during the audit. Do not silently change requirements.

## 23. Definition of completion

A feature is complete only when:

- Its approved business rules are implemented.
- Backend authorization is enforced.
- Every affected user perspective has been considered.
- Relevant database operations are safe.
- Audit and lifecycle records are generated correctly.
- Notifications and error states are implemented.
- Visual presentation has been inspected in the browser.
- Desktop and mobile experiences are verified.
- Light and dark appearances are verified.
- Existing functionality remains operational.
- Automated tests pass.
- Documentation is updated.
- Known limitations are disclosed.
- I have reviewed and approved the phase.

## 24. Initial task

Do not begin implementation yet.

Perform Phase 0 exclusively.

Return:

1. Current architecture assessment.
2. Existing functionality that can be reused.
3. Missing capabilities.
4. Conflicts with these requirements.
5. Affected files, database tables, RLS policies, functions and Storage policies.
6. Recommended target architecture and database model.
7. Safe migration and data preservation strategy.
8. Proposed protected-decision matrix.
9. Detailed implementation phases and dependencies.
10. UI implementation strategy for each affected workspace.
11. Comprehensive role-based testing strategy.
12. Estimated complexity and major risks.
13. Decisions that require my approval.
14. Any limitations of the audit.

Do not install plugins, modify application code, create accounts, send invitations, execute migrations, modify hosted configuration, commit or push changes during Phase 0.

Keep the repository private.

Stop after presenting the architecture audit and wait for my approval.

## 25. Marketplace on-campus meetup and payment requirements

Following additional feedback from our capstone supervisor, CampusLink Marketplace must emphasize safe, in-person transactions within Taylor's University Lakeside Campus.

### Listing creation

Add a dedicated Meetup & Payment section to the listing creation and editing interfaces.

Include:

- On-campus meetup collection method.
- Mandatory preferred campus meetup location.
- Predefined campus location selector.
- Optional additional meetup instructions.
- Other public campus location option with mandatory location description.
- Marketplace transaction safety notice.
- Mandatory acknowledgement of transaction guidelines before publishing.

Initial proposed locations include:

- Library entrance.
- Student Life Centre.
- Syopz Mall public common area.
- Block A lobby.
- Block B lobby.
- Block C lobby.
- Block D lobby.
- Block E lobby.
- Other public on-campus location.

Verify the final location list before implementation.

For the initial prototype, propose on-campus collection only. Do not introduce delivery, shipping or off-campus transactions without approval.

### Payment guidelines

Display the following warning:

"CampusLink does not process payments. Buyers and sellers must meet on campus, inspect the item and arrange payment directly during the meetup. Do not send advance payments or share sensitive banking information."

Payments may be arranged directly between students during the physical meetup.

Do not introduce integrated payments, escrow, payment gateways, bank account storage or financial transaction verification.

Marking a listing as Sold remains a seller declaration, not proof of a completed financial transaction.

### Buyer experience

Display the meetup location on:

- Marketplace listing cards.
- Listing details.
- Relevant Marketplace conversations.
- My Listings.
- Sold and archived listing details where authorized.

Provide meetup location filtering in Marketplace where appropriate.

Display a concise transaction safety reminder before or during buyer-seller communication.

Preserve the agreed Marketplace messaging restrictions for Available, Reserved, Sold, Archived and administratively restricted listings.

### Administrator experience

Administrators must be able to view the specified meetup location and relevant historical location changes during authorized moderation.

Add Unsafe Meetup Arrangement and Suspicious Payment Request to the Marketplace report categories.

Integrate relevant location changes and administrative decisions into entity lifecycle history and administrative audit logs.

Propose a simple method for administrators to manage the approved campus location list without requiring application code changes.

### Database and migration

Use validated, stable location identifiers and appropriate database constraints.

Do not rely exclusively on frontend dropdown validation.

Preserve existing Marketplace listings during migration.

Do not assign fabricated meetup locations or historical guideline acknowledgements to existing listings.

Propose a safe transition strategy for legacy listings missing meetup information, including requiring sellers to provide a location and acknowledge guidelines before relevant future publication or reactivation.

Preserve existing listing ownership, photographs, messages, historical records and moderation decisions.

Record relevant changes to meetup locations in listing revision history.

### UI/UX

Use a compact and clearly organized Meetup & Payment section.

Use Lucide location, wallet and shield icons.

Keep the safety notice readable without making it unnecessarily large.

Avoid excessive cards, borders and nested containers.

Support light and dark modes, desktop and mobile layouts, keyboard navigation and accessible validation.

Use subtle interaction feedback and clear error messages.

### Testing

Verify:

- Listing creation with a valid campus location.
- Missing location validation.
- Custom location validation.
- Missing guideline acknowledgement.
- Unauthorized or invalid location identifiers submitted directly to the backend.
- Listing editing and location history.
- Existing listing migration without data loss.
- Meetup information displayed consistently across listing cards, details, messages and administrative views.
- Marketplace location filtering.
- Reporting unsafe meetup arrangements.
- Restricted sellers cannot bypass existing restrictions through meetup updates.
- Sold and archived listings retain appropriate historical information.
- Existing Marketplace messaging and listing functionality remains operational.

Include these requirements in the architecture audit, phased implementation plan, database design and comprehensive regression testing strategy.

Do not implement this section independently before the relevant Marketplace development phase is approved.

Both specifications provided above form a single consolidated set of requirements for the upcoming CampusLink Governance, Security and Moderation Update.

Our latest stable checkpoint is:

- Branch: design/editorial-bento
- Commit: 44ddaadfca18c3c925a7294d59c178dbed1ea9f2
- Working tree: clean
- All 49 frontend tests passed
- Separate branding checkpoint: codex/local-branding-checkpoint at 6ab4390

Treat this checkpoint as the baseline for your architecture audit.

Read both specifications in full before proceeding. Section 25 supplements the original specification and must not be overlooked.

Consider all affected user perspectives, existing functionality, database relationships, authorization boundaries, UI/UX requirements, migration risks and testing requirements.

Identify dependencies between the proposed features so that we do not implement overlapping systems independently or repeatedly restructure the same database tables.

Prioritize reusable architecture for audit logging, lifecycle histories, moderation, restrictions, notifications and protected administrative decisions.

Where existing functionality conflicts with the new requirements, document the conflict and recommend a migration strategy.

For this initial task, perform Phase 0 only.

Do not modify files, create branches, execute migrations, create accounts, send emails, install plugins or begin implementation.

Return a comprehensive architecture audit and implementation plan for my approval.

## 26. Requirements traceability

During Phase 0, prepare a requirements traceability matrix covering all 25 preceding sections of this specification.

For each requirement, identify:

- Current implementation status.
- Affected user roles.
- Affected pages and components.
- Affected database tables, functions, RLS and Storage policies.
- Dependencies on other requirements.
- Proposed implementation phase.
- Required acceptance tests.
- Outstanding decisions or risks.

After Phase 0 is approved, save the complete specification and requirements traceability matrix inside the repository as persistent project documentation.

Use these documents throughout development to prevent requirements from being forgotten during context compaction, model changes or conversation interruptions.

Identify any remaining verification gaps from previous development, including the fresh real-account sign-out and sign-in test.

Do not silently omit, simplify or defer requirements. Explicitly explain any proposed changes to scope.

This is the complete specification. You may now begin Phase 0 exclusively. Stop after presenting the architecture audit and wait for my approval.