# Generates a candidate list without replaying SQL or querying a database.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$DatabaseBackup,
    [Parameter(Mandatory)][string]$RestoreWorkspace,
    [Parameter(Mandatory)][string]$PostgresBin
)

$ErrorActionPreference = 'Stop'
$source = Get-Item -LiteralPath $DatabaseBackup
$destination = Get-Item -LiteralPath $RestoreWorkspace
foreach ($path in @($source,$destination)) {
    if (-not $path.PSIsContainer -or ($path.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        $path.FullName -notmatch '^[A-Z]:\\CampusLink-Recovery\\') { throw 'Keep recovery artifacts in the protected workspace.' }
}
if (Test-Path -LiteralPath (Join-Path $destination.FullName 'supabase/.temp/project-ref')) {
    throw 'The target is linked to a hosted project.'
}
foreach ($file in Import-Csv -LiteralPath (Join-Path $source.FullName 'checksums.csv')) {
    if ($file.File -notin @('database.dump','roles-reference.sql') -or
        (Get-FileHash -LiteralPath (Join-Path $source.FullName $file.File) -Algorithm SHA256).Hash -ne $file.Hash) {
        throw 'A source recovery artifact failed checksum verification.'
    }
}
$archive = Join-Path $source.FullName 'database.dump'
$entries = @(& (Join-Path $PostgresBin 'pg_restore.exe') --list $archive 2>$null)
if ($LASTEXITCODE -ne 0 -or -not $entries) { throw 'Could not read the native archive table of contents.' }
$application = @()
$auth = @()
$managedCustomerPolicies = @()
$review = @()
foreach ($line in $entries) {
    if ($line -notmatch '^\d+; \d+ \d+ (.+)$') { continue }
    $entry = $Matches[1]
    if ($entry -match '^(TABLE DATA auth (?!schema_migrations )|SEQUENCE SET auth )') { $auth += $line }
    elseif ($entry -match '^POLICY storage objects (Students can (view|upload|update|delete) .*marketplace images|club_(post|event)_images_\S+) ') {
        $managedCustomerPolicies += $line
    } elseif ($entry -match '^DEFAULT ACL (public|campuslink_private) .* supabase_\S+$') {
        $review += $line
    } elseif ($entry -match '^SCHEMA - campuslink_private ' -or
         $entry -match '^(ACL|COMMENT) - SCHEMA campuslink_private ' -or
         $entry -match '^(TABLE|TABLE DATA|FUNCTION|PROCEDURE|VIEW|MATERIALIZED VIEW|MATERIALIZED VIEW DATA|SEQUENCE|SEQUENCE OWNED BY|SEQUENCE SET|TABLE ATTACH|VIEW|TYPE|DOMAIN|DEFAULT|CONSTRAINT|CHECK CONSTRAINT|FK CONSTRAINT|INDEX|INDEX ATTACH|TRIGGER|POLICY|ROW SECURITY|RULE|STATISTICS|ACL|COMMENT|DEFAULT ACL) (public|campuslink_private) ') {
        $application += $line
    } elseif ($entry -match '^((POLICY|TRIGGER|FUNCTION|ACL|DEFAULT ACL) (auth|storage) |TABLE DATA |EXTENSION |ACL - SCHEMA)') {
        $review += $line
    }
}
if (-not ($auth -match '\bTABLE DATA auth users\b') -or -not ($application -match '\bTABLE DATA public profiles\b')) {
    throw 'The expected application or Auth entries are missing.'
}
$selections = [ordered]@{
    'candidate-application.list' = $application
    'candidate-auth-data.list' = $auth
    'candidate-managed-policies.list' = $managedCustomerPolicies
    'review-managed-and-other.list' = $review
}
foreach ($name in $selections.Keys) {
    Set-Content -LiteralPath (Join-Path $destination.FullName $name) -Value $selections[$name] -Encoding utf8
}
[pscustomobject]@{ ApplicationEntries=$application.Count; AuthEntries=$auth.Count;
    CustomerStoragePolicies=$managedCustomerPolicies.Count; ManagedReviewEntries=$review.Count }
