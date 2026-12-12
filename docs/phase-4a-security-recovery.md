# Phase 4A security review and recovery

## Hosted evidence and preflight

The supplied owner inspection identified PostgreSQL 17.11, an Event execution marker, no Supabase migration-history table, and no markers for the ten prototype migrations. All seven general prerequisites passed. Data API exposes public and graphql_public only and does not automatically expose new tables. Profile and Marketplace RLS were enabled with broad direct API-role grants. Preserve the existing API and Auth settings. A missing marker does not exclude a partial installation.

1. In the target SQL Editor use a fresh tab per diagnostic and keep the read-only transaction. Run [security catalog preflight](../supabase/diagnostics/preflight_marketplace_security.sql) and [aggregate identity and image checks](../supabase/diagnostics/marketplace_identity_aggregate.sql). Each file returns one result set. If a catalog result approaches the dashboard limit, rerun the final SELECT filtered to one section at a time. Compare the returned markers, trigger/policy names, ACLs and fingerprints to the exact reviewed files. For a marker missing alongside any related object, stop and compare the installed contract before executing its migration.
2. Confirm the original seller function with [seller function metadata](../supabase/diagnostics/marketplace_seller_profile_dependencies.sql). If the literal definition is needed for owner review, run the following block separately. This reads source metadata only. Review it on-device before sharing. The new migration does not replace the original body.

   ```sql
   begin read only;
   select pg_get_functiondef(to_regprocedure('public.get_marketplace_sellers()')) as reviewed_definition;
   rollback;
   ```

3. Run the existing Event execution, Attendance, Batch 2 and Batch 3 diagnostics as indicated in the [installation order](prototype-deployment-checklist.md). Prior owner evidence is the baseline. Refresh changed ACLs and policies after installation, the effective grants and exposed schema before enabling traffic, and the storage bucket limits at both points. When a tracking table later exists use a fresh read-only query for `select version from supabase_migrations.schema_migrations order by version`. Preserve unknown historic timestamps.
4. Review aggregate counts before installation. Identity drift can make exact Student ID searches ambiguous in attendance, leadership, membership and administrator lookup. A valid Auth email change may strand existing profile edits because the legacy UPDATE policy compares the stored email with the current JWT. Accounts that lose verified Taylor eligibility lose profile and Marketplace access. Leave Auth email-change settings and historical identities as configured. Escalate discrepancies for owner-authorized remediation using authoritative Auth identity and an audit trail. Never infer corrected identity fields or rewrite existing values in this migration.

### Findings and release decisions

| Finding | Correction or disposition |
| --- | --- |
| Direct excessive Profile and Marketplace grants | Reuse the reviewed Profile migration verbatim. New database migration strips Marketplace table and column grants then restores narrow DML. It asserts that inherited rights do not reintroduce dangerous privileges. Unknown role grants abort installation. |
| Confirmed broad Marketplace listing and media access | Restrictive policies add verified-plus-complete student eligibility and owner-only writes. Scoped signed-in download and metadata operations accept referenced images or the current seller's genuine post-cutover unpublished uploads. Current verified administrators may read referenced listing images through existing read-only oversight. |
| Confirmed legacy seller RPC returns an unbounded listing-seller projection | Leave its body intact and revoke API EXECUTE. New RPC accepts at most 24 listing IDs, requires ordinary Marketplace eligibility and returns three identity fields. Frontend requests only the page or detail IDs. Existing Messaging and administrator projections stay scoped to their prior contracts. |
| Client check-then-delete can lose photos on concurrent saves | Deny normal client replacement and deletion at the server. Validate newly inserted or changed references against current same-seller Storage objects. Retain a private publication registry so a previously published path never becomes pending after deletion. Existing rows are not rewritten. Listing deletion and failed saves retain the bytes. Physical cleanup is deferred pending an approved worker, write coordination, and real Storage validation. |
| Audit of broader grants and SECURITY DEFINER routines | Catalog SQL enumerates suspicious non-DML grants, direct ACLs, column ACLs, effective EXECUTE and relevant defaults. No blanket revocation. Owner must classify new results by object, grantee, dependency and impact before approval. Any unexpected direct private access or anon access to sensitive definer calls blocks release pending review. |
| Existing media and external boundaries | MIME and 5 MiB checks are bucket limits. They are not trusted decoding. Rejected, abandoned and retired bytes consume quota until authorized cleanup. Previously issued signed URLs, privileged Storage operations, and external object integrity require real-environment review. The current frontend uses authenticated downloads, no signed URLs, and local preview object URLs. |

The image-reference table records valid paths at cutover and from successful later transactions. Unpublished pre-cutover paths are denied by default. Existing nested safe filenames can still be displayed. Newly uploaded paths use the current UUID filename format. Same-owner listings can share a valid object. No authenticated byte removal is permitted even for an unreferenced or failed upload. A future cleanup process must permanently prevent new references before deleting bytes, use supported Storage APIs, and reconcile partial failures. Never delete rows directly from Storage-managed tables.

## Verification and recovery

Run [security verification](../supabase/diagnostics/verify_marketplace_security.sql) after each security migration. Inspect that migration's section, then require Overall PASS after all three security changes and Student Entry. Review the complete effective privilege and object report alongside it. In a staging Supabase instance or later with individually approved disposable hosted accounts, run the following through the actual SDK and Data API:

- Check verified incomplete onboarding, normal profile updates and duplicate creation recovery. Try invalid authoritative identity, protected updates, cross-account reads and all ineligible Marketplace actors. Confirm owner CRUD, default Available, a status transition, and rejection of explicit ID, seller changes, client timestamps and non-Available initial status.
- Authenticate a complete seller and upload a small JPEG at a fresh UUID path without upsert. Verify upload progress, own pending download/metadata, another student's denial before reference, successful download and metadata after reference, and unauthorized list, signed URL, replacement and deletion attempts. Try cross-user path, traversal, unsupported MIME, oversized media and nonexistent references. Do not trust metadata as proof of content. Test both normal SDK and browser image access.
- Reference one object from two same-owner listings, delete one and verify both bytes and the surviving listing. Delete the second and verify ordinary read denial. Trigger failed upload and listing insert cases, and simulate losing the listing success response. Confirm bytes remain and an existing listing can still load. Confirm legitimate Club Post and Event image read/upload/cleanup are unchanged. Check administrator referenced image reads and pending object denial.
- Follow the existing [real-account smoke coverage](prototype-deployment-checklist.md#4-real-account-smoke-tests) after approval. Auth and Storage metadata checks do not establish these HTTP results.

Before cutover, suspend Marketplace traffic and let outstanding photo deletion requests finish. Take a final Storage metadata and object check after the policy installation. If a transaction fails, stop before the next file and retain the error and verified last completed version. Unsuccessful transactions roll back automatically. For an incident after commit, restore the last known frontend build under a Marketplace access freeze. Keep hardening in place by default. The earlier frontend uses a revoked seller RPC and sends an explicit initial status, so keep Marketplace closed during rollback unless a compatible release is available.

Use the following only as an approved emergency forward migration. It closes ordinary Marketplace table and media access while preserving existing records, security checks and audit history. Stop Marketplace-related RPC traffic at the application or separately approved RPC boundary if the incident requires a broader freeze. Authorized administrator inspection is a separate read.

```sql
begin;
set local lock_timeout = '5s';
create policy marketplace_incident_hold on public.marketplace_listings
  as restrictive for all to authenticated using (false) with check (false);
create policy marketplace_media_incident_hold on storage.objects
  as restrictive for all to authenticated
  using (bucket_id is distinct from 'marketplace-images')
  with check (bucket_id is distinct from 'marketplace-images');
revoke execute on function public.get_marketplace_sellers_for_listings(uuid[]) from authenticated;
commit;
```

To reopen after a reviewed fix, drop only the incident policies and restore authenticated EXECUTE on the reviewed bounded seller signature. Keep the legacy seller RPC closed. Profile recovery should restore the last compatible frontend and use a trusted, reviewed identity remediation where needed. Do not restore broad Profile or Marketplace ACLs. The photo reference trigger and restrictive Storage guards stay installed while listing writes are possible. Replacing a helper requires a forward migration and revalidation of dependent policies. Keep the publication registry and its cutoff to preserve retired-path privacy across recovery. No original Marketplace constraints were replaced. Restore the verified backup in an isolated environment if data integrity requires full recovery.

## Recovery gate on Windows

Recovery is **not demonstrated**. Free plan and the lack of a verified export mean the owner must approve and complete a backup and restore drill before applying hosted SQL.

1. Install the supported Supabase CLI and Docker Desktop for the isolated restore, plus PostgreSQL 17-or-newer client tools. Confirm `supabase --version`, `docker version` and `psql --version` in PowerShell. Use the dashboard Connect dialog for direct TLS or the Session pooler (port 5432) for IPv4. Use the CLI credential flow on the owner machine. For psql, use its hidden prompt or a locally ACL-protected `%APPDATA%\postgresql\pgpass.conf`, with SSL configured per the project. Avoid putting passwords into shell history, documentation or Git. [Supported CLI backup procedure](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)
2. Create a directory on an encrypted drive outside both repositories, limited to the operator. Use the official CLI role-only, schema, and data-only export steps with the verified remote target. Save migration history as a separate export if it exists, plus the owner ledger. Capture custom Auth triggers/policies and Storage policies separately because the managed schema is provisioned on the restore target. Record Auth providers, redirects, template/hook settings, bucket limits, Data API exposure, and extension inventory separately. Keep credentials and secret values in the owner’s credential manager.
3. Use supported Storage SDK/S3 tools from the secure owner workstation to inventory and download bytes from marketplace-images, club-event-images and club-post-images. Do not use a browser credential or an unapproved third-party environment for backup. Record bucket, key, bytes, and SHA-256 for each local object and verify counts against storage metadata. Use `Get-FileHash -Algorithm SHA256` for files. Keep the inventory private. Record the export interval and reconcile writes during the snapshot, preferably in an agreed maintenance window. [Supabase Storage backup coverage](https://supabase.com/docs/guides/platform/backups)
4. Restore roles, schema, data, reviewed managed-schema extensions and objects in a disposable localhost Supabase stack with email and external integrations isolated. Use the supported restore recipe with `ON_ERROR_STOP` and inspect expected platform objects before restoring custom additions. Use the Storage API to restore bytes, resolving the target's managed metadata strategy before importing to avoid duplication. Check row counts, constraints, policies, privileges, role behavior, Auth login and image downloads. Compare hashes and record the measured recovery time. Repeat against the final export if the source changed materially.

Record each approved installation in the [ledger template](prototype-installation-ledger.csv). SHA-256 the exact file using PowerShell `Get-FileHash -Algorithm SHA256 -LiteralPath <file>` and enter the full source commit. A blank entry denotes unverified status. Only use the Supabase CLI migration-history repair operation after owner approval and exact installed-object verification. It records a timestamped version without executing that SQL. Leave missing historical operator and execution timestamps unknown. [Supabase migration tracking](https://supabase.com/docs/guides/deployment/database-migrations)
