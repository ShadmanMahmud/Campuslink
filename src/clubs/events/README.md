# Club Events frontend — Stages 1–2

Stage 2 adds student discovery, Event details, participation, My Events,
Event Invitations and Event Updates. Organizer/Leader/administrator routes remain
static shells. No page runs maintenance or delivers notifications.
The existing announcement feed remains functional at `/events/announcements`;
legacy `/clubs/:clubId/posts` routes remain unchanged.

## Navigation and access

`ActivityHub` is lazy-loaded under App's existing verified-student guard.
`eventRoutes.ts` defines student/club shells. Administrator routes are explicitly
prefixed in `Clubs.tsx` so `admin/events` cannot be mistaken for `:clubId/events`.
Their subtree requires the existing boolean administrator-status RPC, refreshed
on focus and periodically. No administrator status is used as club authority.

Remaining shells contain static content and navigation, not private titles, profiles,
participant lists or forms. Future role-sensitive pages must use authorized reads
and server action flags; route availability alone grants no permission.

## API modules

- `eventTypes.ts` and `contracts.ts`: distinct branded internal IDs, plan/Event/
  revision/venue/invitation/registration/approval types and response validators.
- `eventRpc.ts`: stateless Supabase transport, abort handling, pagination and no
  automatic mutation retries. Empty SETOF responses are arrays; SQL nullable
  outcomes remain NULL. No `.single()` is applied to JSONB scalar RPC responses.
- `eventProposalsApi.ts`: seven Phase 2 proposal operations.
- `eventArrangementsApi.ts`: twelve Phase 3 arrangement/venue/review operations.
- `eventParticipationApi.ts`: eleven Phase 4 operations and three Stage 0 reads.
- `eventLifecycleApi.ts`: eleven Phase 5 operations and Stage 0 pending queue.
- `moderationApi.ts`: nine Phase 6 administrator operations.

The 54 wrappers use exact migration-defined argument names. Important response
structures are parsed before reaching callers; unknown fields are discarded.
Boolean permissions are strict (the string `"true"` is rejected). Database numeric
strings are accepted only when finite/nonnegative and safe for the expected type.
Bigint versions beyond JavaScript's safe integer range fail rather than silently
rounding. Original profile/account IDs are not copied into display DTOs except
internal candidate selection IDs explicitly required by the backend.

`get_club_event_submissions` returns the same envelope as single-submission reads.
Rejected/changes-requested initial reviews return a nullable Event UUID, not JSON.
Historical essential Event reads may omit schedule/body fields entirely; they are
validated separately without recovering private fields from older responses.

## State and permissions

`useEventRead` uses account-scoped callback identities, AbortSignals and
`keepPrevious=false`; refresh/error/account changes remove old private data.
`eventActions.ts` checks the response Event ID and explicit boolean flag. These
are UI hints, never authoritative security. General invitation cancellation also
requires the existing per-row `can_cancel`, and the mutation rechecks ownership.
Administrator inspection does not imply membership/Officer/Leader privileges.

`eventErrors.ts` preserves machine-readable error codes at the transport boundary
but shows safe contextual messages. Authorization loss clears data; conflicts
require authoritative reload. Missing RPC/schema-cache errors are not incorrectly
reported as proof that a migration is missing. Do not automatically retry writes.

## Tests and scope

```powershell
npm run build
npm run lint
npm run test:frontend
```

New API tests exercise every wrapper against actual migration signatures, nullable
outcomes, nonempty/empty responses, strict flags, essential-history privacy,
pagination, conflicts, aborts and safe error handling. Mounted route tests use the
actual App/Clubs/Posts/Event routing, with Supabase mocks and unrelated legacy
screens stubbed. They cover every new shell, administrator denial/revocation,
verified-student guards, existing route destinations, announcement tab navigation,
account changes and stale/private response clearing. Existing post/image/SDK
authentication regression tests remain in the frontend test command.

These are local mocked tests, not live Supabase or full browser validation. No
database/migration files were changed. Proposal forms, organizer panels, review
workflows and moderation screens remain for later stages.

## Stage 2 student pages and safety

- `/events`, `/clubs/events`, `/clubs/:clubId/events`: the same server-filtered
  discovery page. Upcoming is default; started/completed browsing, literal title
  search, start-date sorting and pagination use the RPC before pagination.
- `/clubs/:clubId/events/:eventId`: validated details and matching capabilities;
  only student registration, response and withdrawal controls are implemented.
- `/clubs/my-events`: confirmed and historical registrations, distinct from the
  Event's own lifecycle status. `/clubs/invitations` contains an independently
  paginated Event Invitations section alongside unchanged membership/leadership/
  Officer invitation sections.
- `/clubs/event-updates`: backend-generated in-app notices with no unread count
  or promise of email/push delivery.

`StudentEventComponents` displays Malaysia time via the existing KL formatter.
Descriptions use safe linked-text rendering; essential-only payloads never render
private descriptions, audience or capacity. Fully unavailable historical payloads
have a dedicated safe fallback. A discovery response containing frozen/cancelled
states or the wrong requested period/club is rejected instead of displayed.

Every action re-reads matching Event details/capabilities before confirmation.
Invitation and registration IDs must match the current account's server state.
No browser clock enables actions or determines expiry: server flags are refreshed
on focus/periodically, and again immediately before submission. The rendered
expiry uses the server's timestamp. Busy refs prevent duplicate clicks. No write
is automatically retried; failed/uncertain operations block subsequent actions in
that pane until a manual successful Reload current state. A lost response may
still mean the server committed, so the refreshed record is authoritative.

Scoped invalidation refreshes mounted student lists/details after operations.
Components key personal state by account and abort pending preflight reads on
unmount; no later write is submitted from an aborted preflight. Once a write is
sent, navigating away cannot promise to cancel the server transaction.

No backend mismatch requiring SQL was found. The detail RPC exposes capacity and
occupied counts but not an exact `available_places` field: the detail page shows
those raw server values plus server-derived action availability, without computing
a client-side capacity decision. Discovery uses its explicit server availability.
Registration/response APIs do not accept an expected arrangement revision, so
preflight improves fresh consent but is not an atomic version-bound consent lock.
Later changes are governed by the existing backend rules and notification outbox.

`student-events.test.mjs` adds mounted tests for filters, pagination, race-safe
search, server errors, privacy, confirmations, duplicate clicks, preflight expiry,
accept/decline/withdrawal, uncertain committed responses, shared refresh, account
changes and aborts. Remaining rollout work is live multi-account browser testing,
mobile visual QA, hosted RPC verification and server concurrency tests. No live
success or deployment is claimed.
