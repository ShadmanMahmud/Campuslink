# Phase 4A security review and recovery

## Hosted evidence and preflight

The hosted owner inspection confirmed PostgreSQL 17.11 as postgres. The Event execution marker, seven Batch 3 prerequisites, all 11 Profile/Marketplace constraints, eight Event execution checks and all 34 Attendance checks passed. The 13 pending primary markers and migration ledger table were absent. The Data API exposes public and graphql_public only, with automatic exposure disabled. Keep that configuration.

Aggregate review found zero identity or Marketplace reference inconsistencies and one incomplete profile. Existing onboarding handles that profile. All four image references have the expected Storage owner. No record repair is indicated. Actual object bytes and authenticated Storage requests remain unverified. The original seller RPC's confirmed suffix-based email check and unbounded scope are already addressed by the reviewed replacement. No new RPC change is needed.

The earlier 317-record catalog review found no other excessive non-DML grants on the inspected Club, membership and Event tables. Inspected application definer routines had empty search paths and no anonymous execution. Preserve the authorized Event maintenance service_role grant. This result does not prove internal authorization. Two additional read-only queries cover the new scope without requiring that catalog to be rerun.

1. Run [default ACL verification](../supabase/diagnostics/verify_public_relation_defaults.sql). The confirmed schema-local direct grants appear as REVIEW REQUIRED before correction. Global, PUBLIC, inherited and intrinsic sources appear as BLOCKER with role, grantee and grantor. Require PASS after installation. No default change is made to other creators, schemas, functions or sequences. The corrected default applies to all future postgres-created relations in public. The Profile and Marketplace migrations are still needed for existing relations. [PostgreSQL default privileges](https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html)
2. Run the [incremental application ACL and partial-install check](../supabase/diagnostics/preflight_application_acl_incremental.sql). It evaluates private tables, application-owned public tables without a name-prefix restriction, effective table and column rights, schema CREATE/USAGE and effective EXECUTE on new functions. Set show_detail to true for full ACL rows. The default reports exceptions and summaries. EXPECTED PRIVILEGE means an approved contract, not proof of internal checks. Before installation the known Profile and Marketplace privileges appear as exceptions until their documented corrective steps. Escalate other exceptions with the affected object, role and exact sources. Stop on partial installs, compare the complete definitions and grants, and reconcile ledger entries only after independent review. Do not drop objects to make the diagnostic pass.
3. Refresh earlier aggregate, storage or catalog checks only when data, settings, ownership, or definitions changed or when needed to resolve an exception. Before cutover confirm target, exposure, scope, and no partial installations. After changes confirm effective privileges and read-only catalog verification. Follow the [ordered installation checklist](prototype-deployment-checklist.md). Read back the ledger only if a tracking table exists.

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

Recovery readiness remains unverified. Complete the [Windows backup and restore drill](phase-4a-windows-recovery.md) before scheduling installation. It covers protected exports, object ownership, authenticated restore checks and the conditions for recording PASS.

Record each approved installation in the [ledger template](prototype-installation-ledger.csv). Run `Get-FileHash -Algorithm SHA256 -LiteralPath <file>` and enter the full source commit. Blank ledger fields denote unverified status. If history must be reconciled after manual execution, use the supported CLI migration repair only after owner approval and exact installed-object verification. It updates tracking without replaying SQL. Leave unknown historic timestamps and operators unknown. [Supabase migration tracking](https://supabase.com/docs/guides/deployment/database-migrations)
