# Venue creation investigation — 29 November 2026

## Confirmed local defect

The failure can be reproduced with the real App, WorkspaceLayout, Clubs and
AdminEventVenues components, a delayed administrator-status response and a
focus event from closing the native confirmation dialog:

1. `window.confirm()` returns focus to the window.
2. Workspace and Clubs focus handlers start administrator-status refreshes.
3. Their previous `useAsyncLoad` configuration immediately discarded verified
   access during the pending check and unmounted the administration page.
4. The write hook's unmount cleanup aborted its controller while the separate
   pre-write administrator check was pending.
5. `save_club_event_venue` was never called. The aborted hook could not show an
   error, and remounting reset the page to its empty state.

Before the fix, the integration regression observed **zero save RPC calls**
when one was required. After the fix, it observes one call, a created row in
the simulated transport and the refreshed venue list. A second regression
confirmed routine focus refresh erased entered form values; it now preserves
them. The scheduling save is covered across the same focus lifecycle.

This is a confirmed frontend defect reproducing the reported symptom. The
specific failed hosted request/session was not inspected. Installing Migration
004 is not evidence that its trigger caused this frontend cancellation.

Previous isolated component tests mocked confirmation without its focus event
and did not mount both real outer authorization guards. They missed this race.

## Fix and authorization boundary

Already-verified workspace/Clubs access is retained only while a same-scope
background recheck is pending. Initial access, account/route changes and the
workspace's authentication revision still invalidate it. Confirmed false/error
responses and explicit revocation close protected content. No result is retained
on an error.

The venue catalogue similarly preserves its forms/panels during background
refresh, with immediate clearing on confirmed errors. Other Event reads retain
their previous clear-on-refresh default. Every write still performs a fresh
administrator check, and the database RPC remains the authoritative permission
check. No RLS, grants, audit requirements or SQL functions were changed.

Venue save errors now show venue-specific guidance and a safe error-code
reference (for example 23514), never raw SQL, database details or credentials.
Only a successfully parsed RPC response produces the success notice. Errors
refresh the list and block automatic retries, including uncertain outcomes.

## Database verification

The actual applied migration definitions were replayed in disposable local
PGlite databases under both supported extension configurations. The additional
`venue_creation_with_buffers.sql` regression calls the real save RPC as
`authenticated`, with a verified platform administrator and no direct client
write permission on the buffer table. It verifies:

- Venue insertion and zero-minute initialization through the SECURITY DEFINER
  trigger, with the intended trusted owner and RLS enabled.
- One genuine management audit record with the supplied reason.
- Existing-venue edits without duplicate initialization.
- Forced initialization and audit failures propagate and roll back all rows.
- Ordinary students cannot create venues or directly write buffer settings.

Both configurations passed. No database correction is indicated by these local
results, so **no additive migration was created**. Hosted ownership differences
or another live-only error would still require its actual RPC error code before
proposing SQL changes. No hosted SQL was executed.

Final frontend checks: build PASS, lint PASS, 30/30 frontend tests PASS. The new
full-application test also covers retained draft inputs, one buffer save across
confirmation focus, visible server rejection codes and revocation before save.

Changed frontend files: `src/workspaces/WorkspaceLayout.tsx`,
`src/clubs/Clubs.tsx`, `src/clubs/events/AdminEventVenues.tsx`,
`src/clubs/events/useAdminEvent.ts`, `src/clubs/events/useEventRead.ts`, and new
`src/clubs/events/venueErrors.ts`. Related files: `package.json`,
`tests/workspace.test.mjs`, new `tests/venue-creation-integration.test.mjs`,
new `supabase/tests/venue_creation_with_buffers.sql`,
`supabase/tests/run_club_home.cjs`, and this document. Applied migration files
were not edited.

Run locally with `CAMPUSLINK_TEST_EVENT_ADMIN_REDESIGN=1` and
`CAMPUSLINK_TEST_VENUE_CREATION=1` using the existing `run_club_home.cjs` harness.
The tests are disposable; never run their fixtures against a hosted project.

## Retesting

1. Reload the updated frontend and sign in as the authorized administrator.
2. Create a venue using real venue details and the actual management reason.
3. Confirm the save. Network should show exactly one
   `save_club_event_venue` call followed by the refreshed venue read.
4. Confirm the venue appears and Scheduling & Turnaround shows its initialized
   zero-minute values. Test editing and returning focus without losing input.
5. If it still fails, record the RPC name, HTTP status and safe error code. Do
   not share Authorization headers or tokens. Distinguish an absent save request
   from a server-rejected request before considering a database correction.

Live browser/Supabase success is not claimed by the mocked integration tests.
