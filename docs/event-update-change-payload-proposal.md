# Proposal — authoritative arrangement-change details in Event Updates

Status: design proposal only. No migration created or executed. Requires review before backend implementation.

## Existing capability and gap

`get_my_club_event_notifications()` currently returns notification ID, Event ID, notice type/text, effective timestamp and an authorized **current/historical-essential Event projection**. It does not return an exact old/new revision pair. Immutable revisions and change requests preserve arrangements, but status-history/outbox rows have no explicit revision-pair association. Joining by nearest timestamps, revision ordering or current Event details would be unreliable and could disclose an unrelated private revision.

The frontend therefore displays the genuine `arrangements_changed` notice without inventing time/venue subtypes or old values. Hosted time/venue-change delivery remains unverified. No generation or recipient-policy correction is justified by current evidence.

## Recommended additive design for review

1. Add a private immutable association between a status-history notice and its exact previous/effective revision pair, scoped to the same Event/plan. Use existing composite keys after validating their definitions. Enable RLS immediately with no client-facing policies and revoke client table access. Store only arrangement-related data; no student identity, body, fee or arbitrary audit JSON.
2. Record exact venue display snapshots at activation if names must represent the original historical venue label. A venue name queried years later is not necessarily its name at activation. Keep registered venue IDs/campus classification internally; do not treat a typed request as a confirmed assignment.
3. Add one private common insertion helper that allocates the status-history ID, optional exact revision association, and existing recipient outbox rows atomically. Preserve the existing four-argument `lifecycle_notice()` signature and void return as a compatible wrapper; do not change its return type with CREATE OR REPLACE. Reuse the existing recipient selection/deduplication for all notice types.
4. Update only the two effective activation paths in `revise_published_club_event()` and `review_club_event_revision()` to pass their actual locked old revision and newly effective revision to the helper. Bind the new revision to the Event's effective foreign key. Rejected/pending/no-op changes must not produce an effective delta. Photo wrappers continue delegating through these existing paths. Freeze/resume/cancel callers retain the existing wrapper.
5. Extend the existing personal-read JSON additively with a nullable, explicitly allowlisted arrangement delta: schedule/venue changed booleans plus recorded previous/updated timestamps and location labels. Keep existing fields and pagination stable. Exclude revision/account IDs and private content from the student payload.
6. Require the verified caller's existing recipient outbox row and existing Event access projection. Independently verify audience access to both associated revisions before including deltas. If access is essential-only or either snapshot cannot safely be disclosed, return the existing generic notice with a null delta. Never grant broad table reads or expand recipient eligibility. Disabled historical venue names may be used only through this authorized snapshot.
7. No inference-based historical backfill. Existing notices without an exact association remain generic. No automatic email/push delivery, unread count or delivered_at changes.

## Required regression tests before installation

- Direct time-only activation, approved venue-only activation, approved combined time/venue activation and both campus transition directions.
- One notice per recipient; correct previous/effective IDs and immutable snapshots; no notice for pending/rejected/superseded/stale/rolled-back changes.
- Frozen rescheduling/version authorization, atomic booking replacement and fixed cancellation-deadline protections unchanged.
- Confirmed participants and existing pending invitees only, with current privacy/eligibility semantics preserved; organizers/viewers not implicitly subscribed.
- Recipient account mismatch, ordinary-user direct-table denial, essential-only downgrade, membership/Officer revocation, account switching and unrelated revision IDs.
- Legacy callers/old notices retain the original response shape, ordering and backend pagination; frontend handles null delta without fake old values.

This is an additional presentation capability, not a claim that hosted notice generation is broken. Confirm time/venue delivery independently with the existing approved read-only diagnostic before proposing any generation fix.
