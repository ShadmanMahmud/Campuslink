# CampusLink messaging requirements

Messaging serves a defined campus purpose. Marketplace conversations are tied to one listing and its buyer and seller. Club messaging covers official enquiries, membership enquiries and a single group per active Club. University Administration conversations belong to the authorized administrator who initiated them and their intended student. Students can reply to those conversations. There is no general-purpose recipient search in Student Mode.

| Context | Current production rule |
| --- | --- |
| Marketplace | Start from an Available listing. Existing participants can send while Reserved. Sold and deleted listing threads are read-only. Deletion retains the title and authorized conversation history, while the listing link and image disappear. |
| Club enquiry | Current active members may contact current Leaders and eligible Officers. A representative may contact active members. Two ordinary members cannot initiate a private thread through membership alone. Club Management requires current representative permission in the selected Club. |
| Membership enquiry | A prospective student can contact a currently eligible issuer under the existing Restricted policy. The conversation can open the existing invitation form with the student preselected. Eligibility, duration, renewal, external payment and acceptance remain governed by the membership system. |
| Official Club group | Active members automatically get the same group from the Club page and inbox. Reads start at the current eligible membership period. An uninterrupted renewal can retain the period. A lapse, departure or removal cuts off previous group content. Only the current Leader can moderate another author's message and must give an audited reason. |
| Official university | Initiation and recipient lookup require current platform administrator authorization. Another administrator cannot access the thread. Revocation closes administrative reads and writes, and leaves the intended student's participant history read-only. |

The private schema owns conversations, messages, read markers, reports and reasoned removals. The client polls the authorized workspace inbox. Read markers apply only to individual incoming messages presented in the active history. No recipient read receipts, seen-by displays, muting or fabricated presence are provided. Text sends use server-confirmed request IDs for retry. Quote references are constrained to the same thread and current eligibility.

Reports accept incoming private messages. Administrators see the report and current representation of that one message. Deleted or moderated plaintext is redacted, including in quotes and previews. Report resolution, attachments, authorized cross-account photos and network-level notification delivery remain deferred. Local initial and icon fallbacks require no private photo dependency.

Run `npm run dev:components` and open `/?view=prototype-batch-2&surface=inbox` on its local port. The screenshot inventory lists the other synthetic production-component routes and capture viewports. See the [deployment and recovery runbook](prototype-batch-2-deployment.md).

## Batch 3 corrections

Club contact and directory affordances share the same private predicate as conversation creation. Current membership, verified profile completion, permission and rejoin restriction are evaluated on the server. Membership contacts exclude actions rejected by the current policy. New send retries bind the idempotency identifier to the original content and reply target. Legacy successful sends remain retryable after upgrade. Existing scope, private read tracking and group moderation rules are preserved.
