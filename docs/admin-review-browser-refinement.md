# Administration browser-review corrections — 29 November 2026

Migration 003 is already deployed. Migration 004 remains unapplied. Neither was
modified. No SQL was executed, locally or hosted, for this task.

## Review categories

Migration 003's `get_admin_club_event_review_cases` deliberately puts only a
first-time actionable initial request in `new_requests`. Resubmissions and
published-revision requests go to `responses`, including actionable ones.
Consequently changing those labels alone would produce an incomplete Pending
Approvals tab. Earlier nonactionable submissions legitimately remain history;
the specific live records named by the user were not queried.

New **unapplied** migration:
`supabase/migrations/20261129000100_admin_event_review_categories.sql`.
It adds `get_admin_club_event_review_queue` with the same row contract and
administrator authorization, pagination, official-revision deduplication and
actionability guards as Migration 003. Its two partitions are:

- `pending_approvals`: every case with authoritative `actionable = true`,
  including first submissions, corrected initial submissions and published
  revision requests.
- `review_history`: every case with `actionable = false`, including decisions,
  superseded/stale submissions and official cancellations.

Filtering happens in SQL before LIMIT/OFFSET. The legacy RPC is unchanged.
React does not merge or regroup paginated history. New tabs keep old query
links usable (`review-responses` maps to history). Until the new RPC is manually
reviewed, installed and schema-visible, the tabs display an unavailable state.
Existing direct review links and secure write RPCs remain usable.

This new SQL was source-checked but NOT executed, as requested. PostgreSQL
validation and independent review remain required before deployment.
Final local checks: `npm run build` PASS; `npm run lint` PASS with no warnings;
`npm run test:frontend` 29/29 PASS. The new SQL coverage is source-contract
validation, not PostgreSQL execution. Frontend API tests use mocked responses.

## Interface

The actual initial review screen uses a title/status header, exact submitted
revision cover/gallery, labeled details grid and separate responsibility cards.
On desktop the decision form is a distinct right-hand panel; on mobile it stacks
below the Event content. Description and venue paragraphs are no longer
repeated; technical workflow/payment context is a collapsed disclosure.

Decision cards use native radios. Only relevant controls are shown. Typed venue
requests require an actual registered venue selection; existing registered
venues display read-only in the approval panel. Mandatory reason, explicit
university verification and the real external reference remain required.
Switching decision/venue clears prior verification. No reference is fabricated
and no checkbox is automatically asserted. Existing version/permission checks
and approval write RPCs are unchanged.

University Venues has an actionable empty state. Opening creation replaces that
state with a focused form; an empty first page has no redundant pagination.
Name, optional capacity and request enablement remain primary, with the required
management reason and collapsed optional metadata. Scheduling & Turnaround is
still unavailable until Migration 004's RPCs exist; no saved defaults are faked.

## Rendered checks

Used a temporary isolated Vite preview of the real components, mocked RPCs and
synthetic image Blob, without loading Supabase credentials or real sessions.
The default sandbox preview could not be reached; an approved localhost-only
preview process outside the network sandbox enabled the checks. It was stopped
and its temporary files removed afterward.

Verified in Edge at 1366×900 and 390×844:

- Two-column desktop and stacked mobile layout, cover, detail grid and spacing.
- No horizontal overflow at the mobile breakpoint.
- Native keyboard arrow selection changes decision and relevant controls.
- Venue verification checkbox/reference form one coherent group.
- Required registered-venue validation blocks submission and focuses the field.
- Empty venue directory, focused creation form and unavailable scheduling state.
- Missing new queue RPC shows an unavailable state instead of invented results.

Still required against the actual application: administrator and nonadministrator
accounts, the named LT20/LT21 records after the new read migration, hosted image
authorization, actual approve/reject/change requests, stale-version races and
real server pagination. Local browser checks do not prove live integration.

## Files

- `src/clubs/events/AdminEventReviews.tsx`
- `src/clubs/events/AdminEventReviewForm.tsx`
- `src/clubs/events/EventPhotos.tsx`
- `src/clubs/events/OfficialAdminQueues.tsx`
- `src/clubs/events/officialAdminApi.ts`
- `src/clubs/events/AdminEventVenues.tsx`
- `src/clubs/events/events.css`
- `tests/admin-events.test.mjs`
- `tests/sql-contract-source.test.mjs`
- New migration and this document.
