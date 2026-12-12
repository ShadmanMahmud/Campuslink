# Final prototype readiness

The reviewed migration baseline is `5b788af754ebadf5a2f6f4eb43cb2665bb58bdce`. The [installation ledger](prototype-installation-ledger.csv) still contains exactly the 14 approved files. Regenerate the ordered SHA-256 list with `node supabase/maintenance/prototype_migration_manifest.mjs`. The photo follow-up is a separate release decision.

## Hosted access and recovery

- Supabase CLI 3.6.0 reached the linked CampusLink production project `zxitymkevxqdzsjaanis` using `db query --remote --read-only`. The session was `supabase_read_only_user` on PostgreSQL 17.11, without public schema CREATE. Migration tracking was still absent. The inventory columns `archived_at`, `is_delete_marker`, `metadata`, `owner`, `owner_id`, and `version` are present.
- The installed CLI supports role, schema and data exports. Without an explicit database password, these commands can create or refresh a temporary login role. Obtain owner approval before taking that route. Verify the dump connection's TLS certificate and hostname through a supported configuration before exporting confidential data. A linked read-only query does not prove dump or migration privileges. The supported direct installation method remains a verified PostgreSQL owner connection with `psql --file`, after approval. [Supabase CLI query and dump reference](https://supabase.com/docs/reference/cli/supabase-db-remote) · [Temporary role behavior](https://supabase.com/kb/troubleshooting/permission-denied-when-deleting-the-cli_login_postgres-role-808bae)
- The installed CLI's `storage ls --experimental --remote` verified linked Storage read access. For the eventual protected snapshot, `npx.cmd supabase storage cp --experimental --remote 'ss:///bucket/exact-key' '<protected-local-file>'` is the supported download direction, so an AWS profile may be unnecessary. Drive downloads from the protected ownership manifest. Check the count, keys, sizes and hashes before accepting the export. Read-only listing alone says nothing about the completeness of a backup. [Storage CLI commands](https://supabase.com/docs/reference/cli/supabase-storage-cp)
- The Windows recovery directory and CA certificate exist. Docker Engine 29.10.1 and the PostgreSQL 17.12 client responded. No database or Storage backup or restore has been verified. Keep the [Windows recovery gate](phase-4a-windows-recovery.md) in place. Pause writes across the database and Storage snapshot and restore to a separate unlinked local stack without outbound mail or integrations.

## Release inventory

| Area | Status |
| --- | --- |
| Student identity | Client uses verified exact-domain Auth and mandatory onboarding. Hosted protection of identity fields depends on the reviewed migrations and real Auth smoke. Signup hook activation requires separate approval. |
| Marketplace | Existing browse and owner tools plus the reviewed eligibility, scoped seller and retained-image contracts. Hosted migration and authenticated Storage verification are pending. |
| Clubs | Existing application/approval, leadership, appointments, Open enrollment, Restricted invitation acceptance and renewal. An optional local migration adds the three explicit joining policies below. Receipt submission and review still require a separate workflow. |
| Events and Attendance | Existing approved operations remain. The roster RPC is part of the 14-file install. |
| Forums, Messaging, Home and Administration | Production routes and permission-scoped SQL are implemented. Verify them with the dedicated real-account checklist after the 14-file install. |
| Identity photos | A separate client and validator candidate handles the student's own avatar and active Club logos and covers. The optional Marketplace peer-avatar read is implemented locally. Hosted activation and real Storage and Edge runtime validation are pending. |

## Optional Club membership and Marketplace avatar follow-up

The 14-file prototype migration baseline is independent of these follow-up migrations. Both new frontend switches are off by default.

- [Marketplace peer avatars](../supabase/migrations/20261212001400_marketplace_peer_avatars.sql) follows Marketplace security and the identity-photo migrations. A verified student with a complete profile can see an opted-in seller's validated photo on a Marketplace listing detail page. Authenticated Storage download and metadata reads recheck opt-in and current Marketplace access. The generic profile photo endpoint remains self-only. Turn on `VITE_MARKETPLACE_PEER_AVATARS` only after hosted access tests and approval of the existing identity-photo rollout.
- [Club joining approvals](../supabase/migrations/20261212001500_club_joining_approval_flows.sql) follows the existing membership, Officer permission and leadership-revision contracts. Clubs can choose student requests reviewed by the current Leader, Officer proposals requiring Leader approval, or Leader-only invitations. An approval issues an ordinary invitation that the student must accept. Existing Open and Restricted settings, outstanding offers, renewal permissions and membership dates retain their existing behavior. New requests are throttled per actor and Club. Policy and leadership changes invalidate pending approvals. Turn on `VITE_CLUB_JOIN_POLICIES` only after separate deployment approval and hosted verification. If disabling it later, account for Clubs already using explicit policies and for their outstanding approvals.
- The optional follow-up adds private payment proof for paid join and renewal invitations, and separate opt-in photos in Club directories, Club posts and message history. No changes to the 14-entry ledger are required. The receipt bucket, future activation cutoff, cleanup processor, Storage role tests and rollout sequence are listed separately. [Optional installation manifest](prototype-follow-up-installation-manifest.md)

## Vercel and cutover

The repository uses the Vite SPA rewrite so direct entry and refresh serve the client router. Build with only the project's publishable browser key and public URL. Use `VITE_IDENTITY_PHOTOS=false` until the separate photo rollout passes. Preserve the existing email confirmation and password recovery flow. Confirm the exact protected-preview and production redirect URLs with the owner before any hosted Auth change. Preview fixtures stay in the separate development entry point. Follow the [coordinated cutover](prototype-deployment-checklist.md#3-coordinated-release-and-rollback) and use the state-appropriate Marketplace hold. [Vite SPA routing on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

Stop before hosted migrations and deployment until the incrementally verified database state, backup and restore PASS, and consolidated owner approval are recorded. Permission testing with accounts in the hosted project requires separate authorization.
