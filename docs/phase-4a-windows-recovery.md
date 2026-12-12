# Windows backup and restore drill

Run this procedure only with owner authorization, before hosted schema installation. Use an encrypted local volume with operator-only access. SQL exports exclude image bytes. [Supabase CLI backup and restore](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore)

## Recovery result

**PASS, 12 December 2026.** The protected `coordinated-capture.json` identifies the matched native database archive and Storage export. The restore reproduced row counts for 56 application and stable Auth tables, verified bytes and exact metadata for 11 objects across three buckets, and reproduced both original owner identities. The hosted and restored snapshots matched 390 application relation, routine and RLS entries after JSON normalization. Hosted database and Storage reads succeeded after the capture barrier was released. The isolated services were stopped. No project pause, password reset or hosted migration was performed.

## Approved temporary-login workflow

The operator approved the supported CLI temporary login for backup and recovery. The native PostgreSQL connection passed `verify-full`, confirmed SSL from `pg_stat_ssl`, and could assume the owner role with the required read access. The protected directory has an operator-only ACL. The owner confirmed BitLocker XTS-AES 128, 100% encryption and protection on. The nonadministrator process could inspect the folder ACL but could not independently inspect BitLocker.

1. Run the [coordinated capture](../tools/recovery/Invoke-CampusLinkRecoveryCapture.ps1) in the protected workspace. It keeps a bounded write barrier active through the native database export and authenticated Storage downloads, verifies the release, and leaves temporary credentials to expire. Database archive verification, repeat Storage inventory and object hash checks must all pass in the same capture.
2. Select archive entries using the [restore plan](../tools/recovery/New-CampusLinkRestorePlan.ps1) and check them against the isolated stack. Provision only the required available source extensions. Preserve platform-managed defaults, and reconcile the application's object ACLs with the archive after replay. The actual drill needed the archived Auth refresh-token sequence before original-owner local sign-in could work.
3. Restore Storage bytes under the original local owner sessions. A temporary local-only insert policy may authorize only the exact manifest keys and original owners ahead of the customer Storage policies. Remove that helper and apply the archived customer policies before the final checks. Compare the persisted owner fields and bucket settings with the source manifest and verify downloaded bytes against the source hashes.
4. Complete the [data acceptance checks](../tools/recovery/Verify-CampusLinkRestoredData.ps1) and compare the [authorization inventory](../tools/recovery/Read-CampusLinkAuthorizationInventory.sql) semantically. Keep credentials and detailed manifests within the protected workspace.

### Native archive reconciliation

The native custom archive and the older CLI text-dump approach are alternative inputs. The archive contains the source schema, including managed Auth and Storage definitions, and omits Storage table data. The role file is a protected reference without password hashes. Supabase provisions its managed schemas and roles on the disposable target.

1. Record the source major and platform build. Start a matching, unlinked local Supabase stack with network egress blocked, a loopback database, a local mail sink, and hosted webhooks, jobs and worker triggers inactive. Check the expected host before any replay.
2. Inspect `pg_restore --list` and compare the managed schema entries to the disposable stack. Build an explicit ordered TOC list for CampusLink schemas and objects. Load only the approved custom roles and their memberships. Exclude temporary CLI roles and platform-owned role definitions. Review any custom grants to pre-existing managed roles.
3. Preserve the target-managed Auth and Storage definitions. Replay compatible Auth data into the corresponding existing relations without re-creating them. Apply only individually identified CampusLink policies, functions, triggers or grants attached to managed objects, at their dependency-appropriate point. Treat unmatched Auth tables, type differences, Vault entries, and dependency mismatches as recovery blockers until reconciled. Replay under a single transaction where supported, stop on the first error, and verify record counts, identities, effective grants, policies and version metadata.
4. Use the Storage API to rebuild bucket configuration and bytes. Upload through a local authenticated session for each recorded original owner UUID, and use local privileged upload only for genuinely unowned objects. Exclude every archived Storage object-data entry. Compare the recreated inventory, owner fields and bytes with the protected source manifest. End all temporary sessions after use.

### Native capture barrier

The read-only hosted preflight found the project below the documented Free resume size limit, with no Vault entries, prepared transactions or visible scheduled jobs. The Storage inventory had 11 current objects and no version rows. Immediate availability of both platform downloads after a manual pause was not confirmed, so the pause route remains unused.

For a native capture, stop external clients and privileged writers and drain in-flight requests. A short, dedicated, verified-TLS transaction may hold PostgreSQL SHARE locks on application, Auth and standard Storage data tables after the paths outside the transaction are ruled out. Verify the locks before opening either export and keep the same transaction alive through both inventories and file checks. The temporary role can take these locks on the relevant relations except four platform-owned relations. Auth and Storage migration catalogs must be quiescent, and inaccessible Storage vector relations must be excluded only after confirming vectors are unused and the recovery boundary is limited to standard buckets. Stop if a needed relation cannot be locked, if an independent Storage writer or lifecycle path can still affect the snapshot, or if the lock session is lost. Release the barrier with a rollback or by closing the dedicated session, then verify service availability. A read-only database default is insufficient. [Supabase write-freeze guidance](https://supabase.com/kb/troubleshooting/putting-a-project-in-read-only-mode-or-freezing-writes-during-a-migration-b5a2c7)

## 1. Check and install only missing tools

```powershell
Get-Command supabase, psql, pg_dump, docker, aws -ErrorAction SilentlyContinue |
  Select-Object Name,Source
supabase --version
psql --version
pg_dump --version
docker version
aws --version
```

Use a current Supabase CLI with `--remote` support. With Scoop, run `scoop bucket add supabase https://github.com/supabase/scoop-bucket.git` and `scoop install supabase`. A current Node runtime can alternatively use `npx supabase`. Install PostgreSQL 17 or newer client tools and Docker Desktop for the disposable restore, and AWS CLI v2 for the S3 export path. [Supabase on Windows](https://supabase.com/docs/guides/local-development/cli/getting-started) · [PostgreSQL installers](https://www.postgresql.org/download/windows/) · [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/) · [AWS CLI](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html)

## 2. Protect the backup directory and connect

Use a new directory outside both repositories. Verify its ACL allows only the operator and any explicitly approved recovery operators.

```powershell
$backup = 'X:\CampusLink-Recovery\approved-window'
New-Item -ItemType Directory -Path $backup -ErrorAction Stop | Out-Null
$operator = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
icacls $backup /inheritance:r /grant:r "${operator}:(OI)(CI)F"
if ($LASTEXITCODE) { throw 'Could not restrict backup access' }
icacls $backup
Set-Location $backup
supabase login
supabase init
supabase link --project-ref '<verified-project-ref>'
```

Use the CLI login and trusted credential prompt locally. Keep transcription off during secret entry. No credential belongs in command arguments, Git, ChatGPT or shared reports. If a secure local credential prompt or approved credential-manager flow is unavailable, stop. Use the dashboard Connect panel to obtain direct TLS or Session pooler settings. Use the hidden password prompt or an operator-only PostgreSQL passfile.

```powershell
$pgHost = '<Connect panel hostname>'
$pgUser = '<Connect panel PostgreSQL username>'
$env:PGSSLMODE = 'verify-full'
$env:PGSSLROOTCERT = '<verified Supabase root certificate>'
$connection = @('-h',$pgHost,'-p','5432','-U',$pgUser,'-d','postgres','-W')
psql @connection -X -v ON_ERROR_STOP=1 -c 'select current_user,current_database(),current_setting(''server_version'');'
```

Confirm the project, role and database before exporting. Use port 5432 Session mode when IPv4 is required. Keep these credentials off the disposable restore target.

## 3. Export one consistent recovery point

Keep the owner-approved write freeze active across all database dumps and the Storage export. Restrict traffic at the deployment and at the backend, stop contributing jobs, and drain requests including uploads and deletions. Cover direct API clients, Auth writes and operator/service integrations in the plan. A maintenance page alone cannot guarantee consistency. Record the UTC window. If writes cannot be controlled, report FAIL and repeat during an approved consistent window.

```powershell
supabase db dump --remote --role-only -f roles.sql
if ($LASTEXITCODE) { throw 'Role export failed' }
supabase db dump --remote -f schema.sql
if ($LASTEXITCODE) { throw 'Schema export failed' }
supabase db dump --remote --data-only --use-copy -x 'storage.*' -x 'supabase_migrations.*' -f data.sql
if ($LASTEXITCODE) { throw 'Data export failed' }
pg_dump @connection --schema-only --schema=auth --schema=storage --file=managed-schema-reference.sql
if ($LASTEXITCODE) { throw 'Managed schema reference export failed' }
```

Inspect the data export locally for application and Auth records, including `auth.users` and `auth.identities`. Require zero Storage and migration-table COPY or INSERT statements in the replay file. If the CLI wildcard exclusions were ineffective, verify its dry-run and exclude each managed relation explicitly before regenerating the file. Keep managed schema definitions as a reference. Separate reviewed custom policies, triggers and grants from provisioned platform definitions. If migration tracking exists, export its schema and data separately following the CLI procedure. If absent, retain the manual ledger and keep historic timestamps unknown.

Record bucket settings, extensions, provider and template/hook settings, redirects, Data API exposure, and custom-role login requirements without copying secrets into the report. If Vault or database encryption is actually used, resolve independent key recovery before continuing. For Storage recovery, export the current-object inventory privately with the following command. Check source version state first. If noncurrent versions or delete markers exist, use a supported version-aware export and restore or report FAIL.

```powershell
$inventorySql = "select bucket_id,name,owner_id,owner,version,metadata->>'mimetype' as mime_type,metadata->>'size' as size from storage.objects where archived_at is null and not is_delete_marker order by bucket_id,name"
psql @connection -X -v ON_ERROR_STOP=1 --csv -o storage-source.csv -c $inventorySql
if ($LASTEXITCODE) { throw 'Storage inventory failed' }
```

## 4. Export Storage bytes and checksum

Configure a dedicated local AWS CLI profile using `aws configure --profile campuslink-storage-backup` and the dashboard Storage S3 settings. Keep its credentials file protected and dispose of the profile and dedicated key after the approved work. Compare `s3api list-buckets` and per-bucket `list-objects-v2` to the SQL inventory. Use numbered local files so Windows filename rules cannot change the object keys. Use the Storage API from the owner workstation if the S3 access path is unavailable. [Supabase S3 authentication](https://supabase.com/docs/guides/storage/s3/authentication)

```powershell
$s3 = @('--profile','campuslink-storage-backup','--endpoint-url','<official S3 endpoint>')
New-Item -ItemType Directory -Path objects -ErrorAction Stop | Out-Null
$counter = 0
$manifest = foreach ($obj in Import-Csv storage-source.csv) {
  $counter++
  $file = Join-Path 'objects' ('{0:d8}.bin' -f $counter)
  aws @s3 s3api get-object --bucket $obj.bucket_id --key $obj.name $file | Out-Null
  if ($LASTEXITCODE) { throw "Storage download failed at inventory row $counter" }
  $bytes = (Get-Item -LiteralPath $file).Length
  if ($obj.size -and $bytes -ne [long]$obj.size) { throw "Size mismatch at inventory row $counter" }
  [pscustomobject]@{
    Bucket=$obj.bucket_id; Key=$obj.name; OwnerId=$obj.owner_id; LegacyOwner=$obj.owner
    Version=$obj.version; Mime=$obj.mime_type; Bytes=$bytes; File=$file
    SHA256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
  }
}
$manifest | Export-Csv storage-manifest.csv -NoTypeInformation
Get-ChildItem -File | Where-Object { $_.Name -ne 'file-checksums.csv' } |
  Get-FileHash -Algorithm SHA256 | Select-Object Algorithm,Hash,Path |
  Export-Csv file-checksums.csv -NoTypeInformation
```

Recheck both inventories, object counts, and hashes before lifting the write freeze under owner control. Store the manifests with the backup.

## 5. Restore and verify in a disposable Supabase stack

Use a separate unlinked local directory outside both repositories. Configure the matching PostgreSQL major version and unique loopback ports. Disable external SMTP, hooks, webhooks, Edge workers and integrations. Block external egress during replay and Auth testing. Use a local mail sink with no forwarding. Verify the target before entering credentials.

```powershell
Set-Location '<protected disposable stack directory>'
supabase init
supabase start
$local = @('-h','127.0.0.1','-p','<local DB port>','-U','postgres','-d','postgres','-W')
$env:PGSSLMODE = 'disable' # this isolated loopback restore only
psql @local -X --single-transaction -v ON_ERROR_STOP=1 --file "$backup\roles.sql" --file "$backup\schema.sql" --command 'SET session_replication_role = replica' --file "$backup\data.sql"
if ($LASTEXITCODE) { throw 'Restore failed' }
```

Before replay, reconcile target default ACL differences on the disposable target. Restore the reviewed custom managed-schema definitions at dependency-appropriate points and use `ON_ERROR_STOP`. Restore migration history separately if present. Create the same private buckets and limits via the supported Storage API. Restore each object exactly once using its manifest key, MIME and bytes. SQL object metadata stays excluded so the Storage service creates the metadata itself.

Upload owned objects with an approved isolated session for the original restored user UUID. A privileged upload alone leaves ownership unset. Use privileged upload only for objects that originally had no recorded owner. Verify the effective ownership from `owner_id` or the legacy field and check the real access policies after restoration. If original-owner sessions are unavailable, mark recovery FAIL and request an owner-approved ownership-preserving method, such as re-upload with an authorized local session. Never patch managed Storage rows directly. [Supabase Storage ownership](https://supabase.com/docs/guides/storage/security/ownership)

Require matching application and Auth row counts, constraints, owners, grants and policies, identical object inventories and SHA-256, and successful isolated sign-in and permissions checks. Run the proposed Marketplace migrations in the disposable target and verify owner, buyer and administrator image access and expected denials. Record PASS or FAIL, UTC recovery point, restore duration, operator and omissions. Missing bytes, missing ownership, mismatched records or privileges, external side effects, or an unverified restore path are FAIL. An observed PASS is required for hosted migration approval.
