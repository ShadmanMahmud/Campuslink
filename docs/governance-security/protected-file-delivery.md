# Protected file delivery

Hosted verification found a warmed authenticated Club cover URL still serving bytes during account suspension. The same JWT was denied against a fresh Storage request. Supabase documents that a purge can take up to 60 seconds, does not clear browser caches, and is distinct from signed URL expiry. A purge can help drain the old route during cutover. It cannot enforce each new permission decision. [Managed Storage caching](https://supabase.com/docs/guides/storage/cdn/smart-cdn#authenticated-urls-and-cdn-caching)

## Authorization and compatibility

The frontend's shared file reader uses one POST endpoint for Marketplace, Club post and Event photos, membership proof images, and student and Club branding. The worker verifies the bearer through Auth, checks that its session still exists, and calls the existing resource-specific decisions on the caller's behalf. It checks authorization again after obtaining the image with server credentials and before returning bytes. The browser receives image bytes with private, no-store headers and never receives a server credential or a signed link. The migration closes direct client download and signing at the Storage origin. Existing upload rules, Event and Club post cleanup, worker access, peer-avatar flags, and object bytes and ownership are preserved.

## Local rehearsal

Run `node --test supabase/tests/protected_file_handler.test.mjs` for handler behavior and `node supabase/tests/run_phase8_services_local.mjs --realtime` for disposable PostgreSQL, GoTrue, PostgREST and Storage. The latter verifies the delivery handler against actual local services, opens and closes the legacy boundary in the documented order, and compares the same student JWT across suspension and reinstatement. It also exercises authorized direct upload and explicitly checks that a previously issued bearer URL is independent of the new boundary. The local provider services do not reproduce the managed CDN.

The disposable rehearsal passed protected delivery, old authenticated-path denial, download and upload signing denial, and standard upload with real local GoTrue, PostgREST and Storage. The same JWT stopped receiving bytes from the new endpoint during suspension and worked again after reinstatement. A synthetic bearer URL issued before closure still returned bytes, so closure is not evidence of expiry or purge. Handler and frontend transport regression tests, lint and the enabled production build also passed.

## Hosted rollout checklist

### Current hosted checkpoint

Migration `20261214003000` and the `protected-file` worker from `6d6af62ac985813978282dfd3650a83cba17a355` are installed. The upload and direct-download policies in `20261214003100` are still pending. Strict administrator separation is off and the local frontend rollout flag is still off.

The fresh matched capture has seven private buckets and 15 objects. The internal Docker drill restored stable Auth and application data, verified row counts across 104 tables, and checked the exact object bytes, bucket metadata and original ownership. The restored catalog matched the hosted Storage policy fingerprint and Marketplace seller RPC grants. Both hosted cleanup schedules were restored. Recovery artifacts and the rollout ledger remain in operator-only storage.

Authenticated hosted reads returned decodable, no-store images from `club-avatars`, `club-covers`, `marketplace-images`, `club-post-images` and `club-event-images`. An unauthenticated repeat was denied. The same dedicated student token returned HTTP 200 before suspension, 404 without bytes during suspension, and 200 after reinstatement through the worker. The warmed legacy Club cover URL still returned 200 during the suspension. The dedicated account was reinstated.

Before applying migration 031, verify the student-avatar owner and unrelated perspectives, use a dedicated paid membership fixture for the empty proof bucket, and finish the enabled-frontend display and standard upload checks. Verify legacy authenticated cache drain and any prior bearer URLs separately. No hosted signing key was revoked and no existing object was deleted.

### Execution order

1. Verify the current recovery point and establish the approved release window. Apply only `20261214003000_protected_file_authorization.sql`. Confirm authenticated-only EXECUTE and positive and negative authorization through actual test sessions.
2. Deploy the `protected-file` Edge Function using the project's supported Edge Function deployment mechanism. The function performs its own Auth and database checks. Verify gateway authentication and CORS with the actual hosted auth signing configuration and loopback frontend. Verify private, no-store responses on success and denial, no CDN hit for a repeated request, and confirm no tokens, paths, or image bodies are printed to shared logs.
3. Serve the frontend with `VITE_PROTECTED_FILE_DELIVERY=true`. Verify each affected asset type, standard upload, and authorized Event and post cleanup before closing the old path. The flag is off by default for release ordering. Once on, the frontend never retries through direct Storage. Refresh old app builds during the window.
4. Apply `20261214003100_protected_file_storage_boundary.sql` after those checks pass. With the existing valid sessions, confirm direct download, listing, signing and signed-upload creation are denied at origin. Verify an ordinary upload and authorized asset cleanup still work. Recheck active, suspended, reinstated and unauthorized accounts on the new endpoint.
5. Treat old authenticated responses and existing signed bearer URLs as separate inventories. For authenticated reads, confirm the supported purge scope and completion with Supabase, then test the warmed old path after propagation and account for remaining JWT and browser cache lifetimes. For bearer URLs, stop new issuance, establish the latest issued expiry and the independent CDN and browser cache bounds, and verify negative reads after the drain window. Cached bytes already delivered to a user cannot be withdrawn. If past issuance or lifetime cannot be bounded, seek separate approval for a rehearsed signing-key revocation and scoped purge. Preserve existing objects.
6. Keep strict administrator separation disabled until the new endpoint and the original paths meet the hosted acceptance checks. If the new worker fails after closure, stop the rollout and keep the direct-path policy in place while restoring the worker. Reopening legacy client downloads would restore the known stale-access exposure and requires an explicit rollback decision.
