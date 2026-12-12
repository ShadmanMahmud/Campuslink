<#
Exports a native PostgreSQL recovery archive and role definitions with certificate verification.
Run from the operator's recovery workflow during a verified write freeze.
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$BackupDirectory,
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]{20}$')][string]$ExpectedProject,
    [Parameter(Mandatory)][string]$PostgresBin,
    [Parameter(Mandatory)][switch]$VerifiedWriteFreeze,
    [Parameter(Mandatory)][switch]$VerifiedEncryptedDestination
)

$ErrorActionPreference = 'Stop'
if (-not $VerifiedWriteFreeze) { throw 'A verified write-free window is required.' }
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
if ((Get-Content -LiteralPath (Join-Path $root.FullName 'supabase/.temp/project-ref') -Raw).Trim() -cne $ExpectedProject) {
    throw 'The CLI link does not match the expected recovery project.'
}
$ca = (Get-Item -LiteralPath (Join-Path $root.FullName 'prod-ca-2021.crt')).FullName
$psql = Join-Path $PostgresBin 'psql.exe'
$pgDump = Join-Path $PostgresBin 'pg_dump.exe'
$pgDumpAll = Join-Path $PostgresBin 'pg_dumpall.exe'
$pgRestore = Join-Path $PostgresBin 'pg_restore.exe'
foreach ($client in @($psql,$pgDump,$pgDumpAll,$pgRestore)) {
    if (-not (Test-Path -LiteralPath $client -PathType Leaf)) { throw 'Required PostgreSQL client is unavailable.' }
}

# Never invoke or log the generated shell script. Accept only a validated set of five environment assignments.
$connectionVariables = @('PGHOST','PGPORT','PGUSER','PGPASSWORD','PGDATABASE')
$override = $connectionVariables + @('PGSSLMODE','PGSSLROOTCERT','PGOPTIONS','PGCONNECT_TIMEOUT','PGSERVICE','PGSERVICEFILE','PGHOSTADDR')
$previous = @{}
foreach ($key in $override) { $previous[$key] = [Environment]::GetEnvironmentVariable($key,'Process') }
try {
    $env:PGSSLMODE = 'verify-full'
    $env:PGSSLROOTCERT = $ca
    $raw = @(& npx.cmd --no-install supabase db dump --remote --dry-run --workdir $root.FullName --agent=no 2>$null)
    if ($LASTEXITCODE -ne 0) { throw 'The Supabase temporary CLI login could not be prepared.' }
    $connection = @{}
    foreach ($line in $raw) {
        $match = [regex]::Match($line, '^\s*export (PGHOST|PGPORT|PGUSER|PGPASSWORD|PGDATABASE)="([^"\\]+)"\s*$')
        if ($match.Success) {
            $key = $match.Groups[1].Value
            if ($connection.ContainsKey($key)) { throw 'Duplicate connection setting.' }
            $connection[$key] = $match.Groups[2].Value
        }
    }
    if ($connection.Count -ne 5 -or $connection.PGDATABASE -cne 'postgres' -or $connection.PGPORT -ne '5432' -or
        $connection.PGUSER -cnotmatch '^cli_login_postgres(\.[a-z0-9]{20})?$') {
        throw 'This workflow requires the temporary CLI role on a direct or session connection.'
    }
    if ($connection.PGHOST -cne "db.$ExpectedProject.supabase.co" -and
        ($connection.PGHOST -cnotmatch '^[a-z0-9.-]+\.pooler\.supabase\.com$' -or
        $connection.PGUSER -cne "cli_login_postgres.$ExpectedProject")) { throw 'The temporary connection could not be pinned to this project.' }
    foreach ($key in $override) { Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue }
    foreach ($key in $connection.Keys) { [Environment]::SetEnvironmentVariable($key,$connection[$key],'Process') }
    Remove-Variable raw,connection,line,match -ErrorAction SilentlyContinue
    $env:PGSSLMODE = 'verify-full'
    $env:PGSSLROOTCERT = $ca
    $env:PGCONNECT_TIMEOUT = '10'

    $check = @'
set role postgres;
select current_user='postgres' and current_database()='postgres',
  (select ssl from pg_stat_ssl where pid=pg_backend_pid()),
  has_table_privilege('auth.users','SELECT') and has_table_privilege('auth.identities','SELECT')
    and has_table_privilege('storage.objects','SELECT') and has_table_privilege('public.profiles','SELECT'),
  current_setting('server_version_num')::int between 170000 and 179999;
'@
    $result = @(& $psql -X -w -q -At -v ON_ERROR_STOP=1 -c $check 2>&1)
    $probeExit = $LASTEXITCODE
    $checks = ($result | Where-Object { $_ -cmatch '^[tf]\|[tf]\|[tf]\|[tf]$' } | Select-Object -Last 1)
    if ($probeExit -ne 0 -or $checks -cne 't|t|t|t') {
        $kind = if ($result -match 'password authentication failed') { 'authentication' }
            elseif ($result -match 'certificate|SSL') { 'TLS' }
            elseif ($result -match 'service.*not found') { 'service lookup' }
            elseif ($result -match 'timeout|timed out') { 'timeout' }
            elseif ($result -match 'connect|connection') { 'connection' }
            elseif ($result -match 'permission denied') { 'permissions' }
            elseif ($checks) { "checks=$checks" }
            else { "client exit=$probeExit" }
        throw "Project, TLS, database version, or source permissions could not be verified ($kind)."
    }

    $export = New-Item -ItemType Directory -Path (Join-Path $root.FullName ('database-' + [guid]::NewGuid().ToString('N')))
    $archive = Join-Path $export.FullName 'database.dump'
    $roles = Join-Path $export.FullName 'roles-reference.sql'
    & $pgDump --no-password --role=postgres --format=custom '--exclude-table-data=storage.*' --file=$archive 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Native database export failed. Discard the incomplete recovery point.' }
    & $pgDumpAll --no-password --role=postgres --roles-only --no-role-passwords --file=$roles 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Role export failed. The recovery point is incomplete.' }
    $contents = @(& $pgRestore --list $archive 2>$null)
    if ($LASTEXITCODE -ne 0 -or -not ($contents -match '\bTABLE DATA auth users\b') -or
        -not ($contents -match '\bTABLE DATA auth identities\b') -or
        -not ($contents -match '\bTABLE DATA public profiles\b') -or
        ($contents -match '\bTABLE DATA storage\b')) { throw 'Database archive scope failed verification.' }
    # Read all compressed data sections, beyond the table-of-contents check. No SQL is executed.
    & $pgRestore --file=NUL $archive 2>$null
    if ($LASTEXITCODE -ne 0) { throw 'Archive stream integrity verification failed.' }

    @($archive,$roles) | ForEach-Object {
        Get-FileHash -Algorithm SHA256 -LiteralPath $_ | Select-Object @{Name='File';Expression={Split-Path -Leaf $_.Path}},Hash
    } | Export-Csv -LiteralPath (Join-Path $export.FullName 'checksums.csv') -NoTypeInformation
    Write-Output 'Native database archive and protected role reference written. Disposable restoration is still required.'
} finally {
    foreach ($key in $override) {
        if ($null -eq $previous[$key]) { Remove-Item -LiteralPath "Env:$key" -ErrorAction SilentlyContinue }
        else { [Environment]::SetEnvironmentVariable($key,$previous[$key],'Process') }
    }
    Remove-Variable raw,connection,line,match,previous -ErrorAction SilentlyContinue
}
