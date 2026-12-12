# Verify stable table counts and Storage metadata in the isolated restore.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$BackupDirectory,
    [Parameter(Mandatory)][string]$StorageManifest,
    [Parameter(Mandatory)][string]$RestoreWorkspace,
    [Parameter(Mandatory)][ValidatePattern('^drill-\d{8}-\d{2}$')][string]$Stack,
    [Parameter(Mandatory)][string]$PostgresBin
)
$ErrorActionPreference = 'Stop'
$target = (Get-Item -LiteralPath $RestoreWorkspace).FullName
$db = 'supabase_db_' + $Stack
$connection = (docker inspect --format '{{json .NetworkSettings.Networks}}' $db | ConvertFrom-Json).PSObject.Properties.Name
if (@($connection).Count -ne 1 -or $connection -ne 'campuslink-recovery-drill-20261212' -or
    (docker network inspect $connection --format '{{.Internal}}') -ne 'true' -or
    (Test-Path -LiteralPath (Join-Path $target 'supabase/.temp/project-ref'))) { throw 'Invalid disposable restore target.' }
foreach ($path in @($BackupDirectory,$StorageManifest,$RestoreWorkspace)) {
    if ((Get-Item -LiteralPath $path).FullName -notmatch '^[A-Z]:\\CampusLink-Recovery\\') {
        throw 'Recovery inputs and working files must remain protected.'
    }
}

$appReview = Join-Path $target 'application-copy-review.sql'
$archive = Join-Path $BackupDirectory 'database.dump'
& (Join-Path $PostgresBin 'pg_restore.exe') --data-only "--use-list=$target/reviewed-application.list" "--file=$appReview" $archive 2>$null
if ($LASTEXITCODE) { throw 'Could not verify the native archive COPY inventory.' }

$counts = [ordered]@{}
foreach ($dumpPath in @($appReview,(Join-Path $target 'auth-data-review.sql'))) {
    $table = $null
    foreach ($line in [IO.File]::ReadLines($dumpPath)) {
        if ($null -ne $table) {
            if ($line -eq '\.') { $table = $null }
            else { $counts[$table]++ }
        } elseif ($line -match '^COPY ((?:public|campuslink_private)\.[a-z_0-9]+|auth\.(?:users|identities|mfa_factors)) \(') {
            $table = $Matches[1]
            $counts[$table] = 0
        }
    }
}
if ($counts.Count -lt 3 -or -not $counts.Contains('public.profiles') -or -not $counts.Contains('auth.users') -or
    -not $counts.Contains('auth.identities')) { throw 'Expected source tables are missing from the COPY inventory.' }
$queries = foreach ($name in $counts.Keys) { "select '$name' as table_name,count(*) as row_count from $name" }
$sql = 'select jsonb_object_agg(table_name,row_count) from (' + ($queries -join ' union all ') + ') t;'
$raw = @($sql | docker exec -i $db psql -X -qAt -U postgres -d postgres -v ON_ERROR_STOP=1 -f - 2>$null)
if ($LASTEXITCODE) { throw 'Could not verify restored row counts.' }
$restoredCounts = ($raw -join '') | ConvertFrom-Json -AsHashtable
foreach ($name in $counts.Keys) {
    if (-not $restoredCounts.ContainsKey($name) -or $restoredCounts[$name] -ne $counts[$name]) {
        throw 'A restored application or stable Auth table row count differs.'
    }
}
Write-Output "Verified source and restored row counts for $($counts.Count) application and stable Auth tables."

$inventory = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Read-CampusLinkStorageInventory.sql') -Raw
$raw = @($inventory | docker exec -i $db psql -X -qAt -F '|' -U postgres -d postgres -v ON_ERROR_STOP=1 -f - 2>$null)
if ($LASTEXITCODE -or $raw.Count -ne 1) { throw 'Could not verify restored Storage metadata.' }
$columns = $raw[0].Split('|',6)
if ($columns.Count -ne 6 -or $columns[0] -ne 'postgres' -or $columns[1] -ne '0') { throw 'Unexpected restored Storage scope.' }
$buckets = @($columns[4] | ConvertFrom-Json)
# A Storage name may not contain the separator under the source key allowlist.
$objects = @($columns[5] | ConvertFrom-Json)
$expected = Get-Content -LiteralPath $StorageManifest -Raw | ConvertFrom-Json
if ([int]$columns[2] -ne $expected.Buckets.Count -or [int]$columns[3] -ne $expected.Objects.Count) {
    throw 'Restored Storage counts do not match.'
}
foreach ($bucket in $expected.Buckets) {
    $found = @($buckets | Where-Object id -CEQ $bucket.id)
    if ($found.Count -ne 1) { throw 'A restored bucket is missing.' }
    foreach ($field in @('name','public','file_size_limit','allowed_mime_types','type','versioning_status','lifecycle_configuration','owner','owner_id')) {
        if ((ConvertTo-Json -InputObject $found[0].$field -Depth 8 -Compress) -cne (ConvertTo-Json -InputObject $bucket.$field -Depth 8 -Compress)) {
            throw 'Restored bucket settings differ.'
        }
    }
}
foreach ($item in $expected.Objects) {
    $found = @($objects | Where-Object { $_.bucket_id -ceq $item.Source.bucket_id -and $_.name -ceq $item.Source.name })
    if ($found.Count -ne 1) { throw 'A restored object key is missing.' }
    foreach ($field in @('owner','owner_id','byte_size','mime_type','cache_control')) {
        if ($found[0].$field -cne $item.Source.$field) { throw 'Restored original ownership or exact object metadata differs.' }
    }
}
$checks = @"
select (select count(*)=22 from pg_policies where schemaname='storage' and tablename='objects'),
  not exists(select from pg_policies where policyname='campuslink_disposable_restore_owner_upload'),
  to_regnamespace('campuslink_recovery') is null,
  (select relrowsecurity from pg_class where oid='public.profiles'::regclass),
  has_function_privilege('authenticated','public.get_marketplace_sellers()','execute')
   and not has_function_privilege('anon','public.get_marketplace_sellers()','execute');
"@
$checked = @($checks | docker exec -i $db psql -X -qAt -U postgres -d postgres -v ON_ERROR_STOP=1 -f - 2>$null)
if ($LASTEXITCODE -or ($checked -join '') -cne 't|t|t|t|t') { throw 'The recovered policy or grant checks did not match.' }
Write-Output "Verified bucket settings, exact metadata and original owners for $($objects.Count) restored objects. Application ACL and Storage policy checks passed."
