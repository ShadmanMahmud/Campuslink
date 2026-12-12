<#
Exports a private, current-version Storage recovery inventory and its bytes.
Run from a protected, encrypted CLI work directory during a verified write freeze.
The SQL is read-only. The CLI authenticates downloads using the existing operator login.
#>
[CmdletBinding(DefaultParameterSetName='Hosted')]
param(
    [Parameter(Mandatory)][string]$BackupDirectory,
    [Parameter(Mandatory,ParameterSetName='Hosted')][ValidatePattern('^[a-z0-9]{20}$')][string]$ExpectedProject,
    [Parameter(Mandatory,ParameterSetName='Hosted')][switch]$VerifiedWriteFreeze,
    [Parameter(Mandatory,ParameterSetName='Local')][switch]$LocalRestore,
    [Parameter(Mandatory)][switch]$VerifiedEncryptedDestination
)

$ErrorActionPreference = 'Stop'
if (-not $LocalRestore -and -not $VerifiedWriteFreeze) { throw 'A verified write-free window is required.' }
if (-not $VerifiedEncryptedDestination) { throw 'An independently verified encrypted destination is required.' }
if (Test-Path Env:SUPABASE_YES) { throw 'Remove unattended confirmation before running the recovery export.' }
$root = Get-Item -LiteralPath $BackupDirectory
if (-not $root.PSIsContainer -or ($root.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    $root.FullName -notmatch '^[A-Z]:\\CampusLink-Recovery\\[^\\]+$') {
    throw 'Use the protected recovery workspace outside both repositories.'
}
$acl = Get-Acl -LiteralPath $root.FullName
$operator = [Security.Principal.WindowsIdentity]::GetCurrent().Name
if (-not $acl.AreAccessRulesProtected -or $acl.Owner -ne $operator -or
    ($acl.Access | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -ne $operator })) {
    throw 'Recovery directory permissions are not restricted to the operator.'
}
$link = Join-Path $root.FullName 'supabase/.temp/project-ref'
$target = @()
if ($LocalRestore) {
    if ((Test-Path -LiteralPath $link) -or (Test-Path Env:SUPABASE_STACK)) {
        throw 'Restoration verification must use an unlinked disposable local stack.'
    }
} else {
    if ((Get-Content -LiteralPath $link -Raw).Trim() -cne $ExpectedProject) {
        throw 'The CLI link does not match the expected recovery project.'
    }
    $target = @('--remote')
}

function Invoke-RecoveryCli {
    param([string[]]$CliArguments, [string]$Step)
    # CLI errors can echo filenames or connection details. Keep output in memory.
    $result = @(& npx.cmd --no-install supabase @CliArguments --workdir $root.FullName --agent=no 2>$null)
    if ($LASTEXITCODE -ne 0) { throw "Supabase CLI failed during $Step." }
    return ($result -join [Environment]::NewLine)
}

$inventoryQuery = @'
select current_database() as database_name,
  (select count(*) from storage.objects where archived_at is not null or is_delete_marker) as unsupported_versions,
  (select count(*) from storage.buckets) as bucket_count,
  (select count(*) from storage.objects where archived_at is null and not is_delete_marker) as object_count,
  (select coalesce(jsonb_agg(to_jsonb(b) order by b.id), '[]'::jsonb)
   from (select id, name, public, file_size_limit, allowed_mime_types, owner, owner_id,
                versioning_status, lifecycle_configuration, type from storage.buckets) b) as buckets,
  (select coalesce(jsonb_agg(to_jsonb(o) order by o.bucket_id, o.name), '[]'::jsonb)
   from (select bucket_id, name, owner, owner_id, version,
                metadata->>'size' as byte_size, metadata->>'mimetype' as mime_type,
                metadata->>'eTag' as etag, metadata->>'cacheControl' as cache_control
         from storage.objects where archived_at is null and not is_delete_marker) o) as objects;
'@

function Read-Inventory {
    $json = Invoke-RecoveryCli -CliArguments (@('db','query','--read-only','-o','json',$inventoryQuery) + $target) -Step 'the inventory read'
    $rows = ConvertFrom-Json -InputObject $json
    if (@($rows).Count -ne 1 -or $rows.database_name -ne 'postgres' -or $rows.unsupported_versions -ne 0 -or
        @($rows.buckets).Count -ne $rows.bucket_count -or @($rows.objects).Count -ne $rows.object_count) {
        throw 'The inventory could not verify a supported, current-version export.'
    }
    return $rows
}

# Verify the CLI can round-trip each key literally before copying anything.
$source = Read-Inventory
foreach ($item in $source.objects) {
    if ($item.bucket_id -notmatch '^[a-zA-Z0-9_-]+$' -or
        $item.name -notmatch '^[a-zA-Z0-9_.-]+(/[a-zA-Z0-9_.-]+)*$' -or
        $item.name -match '(^|/)\.{1,2}(/|$)' -or $item.byte_size -notmatch '^\d+$') {
        throw 'An object needs a supported exact-key export with independently verifiable size.'
    }
    if ($item.bucket_id -notin $source.buckets.id) { throw 'An object references an unknown bucket.' }
}
if ($source.buckets | Where-Object { $_.type -ne 'STANDARD' -or $_.versioning_status -ne 'DISABLED' }) {
    throw 'A bucket uses unsupported type or versioning. Confirm the hosted enum and use a version-aware backup when required.'
}

$export = New-Item -ItemType Directory -Path (Join-Path $root.FullName ('storage-' + [guid]::NewGuid().ToString('N')))
$staging = New-Item -ItemType Directory -Path (Join-Path $export.FullName 'objects')
$ordinal = 0
$manifest = foreach ($item in $source.objects) {
    $ordinal++
    $name = '{0:d8}.bin' -f $ordinal
    $file = Join-Path $staging.FullName $name
    $remoteKey = 'ss:///' + $item.bucket_id + '/' + $item.name
    $null = Invoke-RecoveryCli -CliArguments (@('storage','cp','--experimental',$remoteKey,$file) + $target) -Step "object $ordinal"
    if ((Get-Item -LiteralPath $file).Length -ne [long]$item.byte_size) { throw "Byte count mismatch at object $ordinal." }
    $hash = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash
    $etag = ([string]$item.etag).Trim('"')
    if ($etag -match '^[a-fA-F0-9]{32}$') {
        if ((Get-FileHash -LiteralPath $file -Algorithm MD5).Hash -ne $etag) { throw "Origin ETag mismatch at object $ordinal." }
    } else {
        $verification = Join-Path $export.FullName 'verification.bin'
        $null = Invoke-RecoveryCli -CliArguments (@('storage','cp','--experimental',$remoteKey,$verification) + $target) -Step "independent download of object $ordinal"
        if ((Get-FileHash -LiteralPath $verification -Algorithm SHA256).Hash -ne $hash) { throw "Repeat download mismatch at object $ordinal." }
        Remove-Item -LiteralPath $verification
    }
    [pscustomobject]@{ Source=$item; File=$name; SHA256=$hash }
}
$after = Read-Inventory
if ((ConvertTo-Json -InputObject $after -Depth 12 -Compress) -cne (ConvertTo-Json -InputObject $source -Depth 12 -Compress)) {
    throw 'Hosted Storage inventory changed. The partial workspace is not a verified export.'
}
[pscustomobject]@{
    Buckets=@($source.buckets); Objects=@($manifest | Where-Object { $null -ne $_ })
    CompletedAtUtc=[DateTime]::UtcNow.ToString('o')
} | ConvertTo-Json -Depth 12 | Set-Content -LiteralPath (Join-Path $export.FullName 'manifest.json') -Encoding utf8
Write-Output "Verified downloads and stable inventory for $ordinal Storage objects."
