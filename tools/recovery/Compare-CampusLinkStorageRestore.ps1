<#
Checks hosted and disposable-local manifests created by Export-CampusLinkStorage.ps1.
Reads and hashes local files. It never connects to a database or Storage service.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$SourceManifest,
    [Parameter(Mandatory)][string]$RestoredManifest
)

$ErrorActionPreference = 'Stop'

function Read-VerifiedManifest([string]$Path) {
    $file = Get-Item -LiteralPath $Path
    $manifest = Get-Content -LiteralPath $file.FullName -Raw | ConvertFrom-Json
    $objects = [Collections.Generic.Dictionary[string,object]]::new([StringComparer]::Ordinal)
    foreach ($item in $manifest.Objects) {
        if ($item.File -notmatch '^\d{8}\.bin$' -or $item.SHA256 -notmatch '^[a-fA-F0-9]{64}$') {
            throw 'Invalid recovery manifest entry.'
        }
        $bytes = Get-Item -LiteralPath (Join-Path $file.DirectoryName "objects/$($item.File)")
        if ($bytes.Length -ne [long]$item.Source.byte_size -or
            (Get-FileHash -LiteralPath $bytes.FullName -Algorithm SHA256).Hash -ne $item.SHA256) {
            throw 'A recovery artifact does not match its manifest.'
        }
        $objects.Add("$($item.Source.bucket_id)/$($item.Source.name)", $item)
    }
    return @{ Buckets=@($manifest.Buckets); Objects=$objects }
}

$before = Read-VerifiedManifest $SourceManifest
$after = Read-VerifiedManifest $RestoredManifest
if ($before.Objects.Count -ne $after.Objects.Count -or $before.Buckets.Count -ne $after.Buckets.Count) {
    throw 'Restored Storage counts differ from the source.'
}
foreach ($bucket in $before.Buckets) {
    $found = @($after.Buckets | Where-Object id -CEQ $bucket.id)
    if ($found.Count -ne 1) { throw 'A source bucket is missing or is duplicated.' }
    foreach ($field in @('name','public','file_size_limit','allowed_mime_types','owner','owner_id','type','versioning_status','lifecycle_configuration')) {
        if ((ConvertTo-Json -InputObject $bucket.$field -Depth 12 -Compress) -cne
            (ConvertTo-Json -InputObject $found[0].$field -Depth 12 -Compress)) { throw 'Restored bucket metadata differs.' }
    }
}
foreach ($entry in $before.Objects.GetEnumerator()) {
    if (-not $after.Objects.ContainsKey($entry.Key)) { throw 'A source Storage key is missing.' }
    $restored = $after.Objects[$entry.Key]
    $original = $entry.Value
    if ($restored.SHA256 -ne $original.SHA256) { throw 'Restored object bytes differ.' }
    foreach ($field in @('owner_id','owner','mime_type','cache_control','byte_size')) {
        if ($restored.Source.$field -cne $original.Source.$field) { throw 'Restored object metadata or ownership differs.' }
    }
}
Write-Output "PASS exact Storage inventory, bytes and ownership for $($before.Objects.Count) objects."
