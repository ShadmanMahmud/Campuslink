# CampusLink messaging requirements

## Confirmed scope

CampusLink messaging is role-based. The four conversation types are official University Administration, club personal messages including membership enquiries, official club groups, and private Marketplace conversations tied to a listing and its buyer and seller. Students use Chats, Clubs and Marketplace. The inbox provides search, last-message previews, timestamps and recipient-local unread indicators. Desktop uses a split pane and mobile opens the inbox and conversation separately.

| Context | Initiation and continued access |
| --- | --- |
| Official university | Current administrators can search registered students by name or Student ID and initiate a conversation. Students can reply to conversations initiated by the administrator. Derive the official shield and label from current authenticated authority. |
| Club personal | An active ordinary member can contact that club’s current leaders and officers. Current leaders and officers can contact active members of their club. Exclude the current actor. Eligibility is evaluated independently for each club. |
| Membership enquiry | Prospective members can contact an authorized invitation representative where the effective joining policy uses invitations. The club page displays eligible representatives or an unavailable state. Existing invitations and joining rules remain authoritative. |
| Official club group | Every approved club has a single official group. Current active membership grants access. Joining permits reading from the start of eligibility. Removal, expiry and leaving revoke access. Renewal or rejoining restores access subject to membership periods. Manual invitations are unavailable. |
| Marketplace | A buyer starts a listing-specific conversation with its seller. The conversation displays the listing image, title, RM price and status. |

Existing personal conversations preserve participant-only history when a club relationship changes. Reevaluate each send, reply, retry, edit or delete against current eligibility and message ownership. Participants may still report a private message they can read. Access to group history ends when eligibility ends. Current role labels identify leaders and officers alongside their messages.

## Messages and references

Support text and image attachments, a removable image preview, pending send, confirmed send and failed send with retry. Unread state is visible only to the inbox owner. The composer can reply to a particular visible message, show the author and an excerpt, cancel the reply and preserve the reference when sent.

The author can edit or delete an eligible message. Mark edited messages and confirm deletion. Keep a deleted message in position with “This message was deleted.” A group moderation action uses “Message removed by a moderator.” Both states redact text and images from conversation rendering, last-message previews, search and quoted replies. If the original is unavailable to the reader, show “Original message unavailable.” Document evidence retention separately from user-visible deletion.

## Moderation and reporting

Club leaders and officers with an explicit proposed Moderate Group Chat permission can hide group messages after confirmation and a recorded reason. Record the moderator, club, target and timestamp. Moderation preserves the original author and never rewrites their text.

Administrator group access is scoped to an official club group and a documented moderation purpose. Record administrator, club, reason and timestamp. Administrator private-message report review is confined to the reported message, reporter-supplied explanation and the minimum identifying context. Do not grant general private-thread access. Students report an incoming private message with a reason and optional explanation and receive confirmation.

## Preview decisions and open policies

- The preview is localhost-only and uses synthetic identities, Student IDs and content. Sample images use local illustrations and Marketplace fixture imagery. State resets on reload. The production Messages route is a verified-student Coming soon page.
- The group preview shows messages at or after the opening instant of the current active term. A lapsed renewal or rejoin uses the new term and omits the previous term and the gap. A future uninterrupted renewal can extend an existing term. Confirm whether earlier eligible terms should ever reappear and exactly when renewed eligibility begins.
- Available, Reserved and Sold fixtures display the same listing-bound messaging action when otherwise eligible. This demonstrates the interface. Confirm whether starting or continuing a conversation after sale or listing deletion is allowed, how long history survives, and which listing snapshot remains visible.
- The preview retains an administrator’s audited group access for the local session and allows read-only inspection. Confirm production access expiry, minimum scope, reasons, permitted auditing roles and any additional moderation permissions.
- A report references the exact message and uses the currently visible redacted form when that message changes. Confirm legal and operational retention of protected evidence, access review, appeal and reporting-abuse controls. No evidence-retention service ships in Stage 9.

## Backend requirements

Enforce all actor and role checks server-side on opening a conversation, creating it, reading messages and attachments, searching, sending, editing, deleting, moderating and reporting. Bind official identity to trusted authority. Apply identical membership-period filters to search, unread counts, deep links, media and quoted references. Recheck current membership, office, delegated permission and listing parties when committing each operation, including concurrent departure, expiry, officer dismissal, leadership transfer or role revocation. Deduplicate conversations by scope and participant pair and make retries idempotent.

Use private image Storage with authorization at each retrieval, trusted format and size validation, scoped cleanup and no persistent public links. Confirm unread-state lifecycle, report rate limits, moderation access logging, audit retention and deletion or evidence separation. Stage 9 changes no backend, Storage, schema, realtime subscription or authority configuration.

## Preview instructions

Run npm run dev:components. Open [Messages](http://localhost:5188/?view=messages) or [University messages](http://localhost:5188/?view=messages&surface=admin). The avatar menu changes the synthetic workspace. Use the surfaces in the screenshot inventory for direct review. Use fixture=send-error to fail the first send in a conversation, fixture=revoked for the revoked officer personal conversation, and fixture=joined, rejoined, renewed, removed or expired with surface=group for membership scenarios. Use fixture=audit with surface=admin-audit for an audited group review. Run node --test tests/messaging-preview.test.mjs for state regressions.
