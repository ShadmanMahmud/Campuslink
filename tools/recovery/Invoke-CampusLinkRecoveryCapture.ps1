# Run only in the approved maintenance window with external writers quiesced.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$BackupDirectory,
    [Parameter(Mandatory)][ValidatePattern('^[a-z0-9]{20}$')][string]$ExpectedProject,
    [Parameter(Mandatory)][string]$PostgresBin,
    [Parameter(Mandatory)][switch]$VerifiedMaintenanceWindow,
    [Parameter(Mandatory)][switch]$VerifiedEncryptedDestination
)

$ErrorActionPreference = 'Stop'
if (-not $VerifiedMaintenanceWindow -or -not $VerifiedEncryptedDestination -or (Test-Path Env:SUPABASE_YES)) {
    throw 'The approved capture conditions were not verified.'
}
$root = Get-Item -LiteralPath $BackupDirectory
if (-not $root.PSIsContainer -or ($root.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
    $root.FullName -notmatch '^[A-Z]:\\CampusLink-Recovery\\[^\\]+$') { throw 'Use the protected recovery workspace.' }
$acl = Get-Acl -LiteralPath $root.FullName
$operator = [Security.Principal.WindowsIdentity]::GetCurrent().Name
if (-not $acl.AreAccessRulesProtected -or $acl.Owner -ne $operator -or
    ($acl.Access | Where-Object { $_.AccessControlType -eq 'Allow' -and $_.IdentityReference.Value -ne $operator })) {
    throw 'Recovery workspace permissions are not restricted to the operator.'
}
if ((Get-Content -LiteralPath (Join-Path $root.FullName 'supabase/.temp/project-ref') -Raw).Trim() -cne $ExpectedProject) {
    throw 'The CLI link does not match the expected recovery project.'
}
$ca = (Get-Item -LiteralPath (Join-Path $root.FullName 'prod-ca-2021.crt')).FullName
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
    $connection.PGUSER -cnotmatch '^cli_login_postgres(\.[a-z0-9]{20})?$' -or
    ($connection.PGHOST -cne "db.$ExpectedProject.supabase.co" -and
     ($connection.PGHOST -cnotmatch '^[a-z0-9.-]+\.pooler\.supabase\.com$' -or
      $connection.PGUSER -cne "cli_login_postgres.$ExpectedProject"))) { throw 'The temporary login could not be pinned.' }

$start = [Diagnostics.ProcessStartInfo]::new()
$start.FileName = Join-Path $PostgresBin 'psql.exe'
$start.Arguments = '-X -w -qAt -v ON_ERROR_STOP=1 -f -'
$start.UseShellExecute = $false
$start.CreateNoWindow = $true
$start.RedirectStandardInput = $true
$start.RedirectStandardOutput = $true
$start.RedirectStandardError = $true
foreach ($key in @('PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGHOSTADDR')) { $start.EnvironmentVariables.Remove($key) }
foreach ($key in $connection.Keys) { $start.EnvironmentVariables[$key] = $connection[$key] }
$start.EnvironmentVariables['PGSSLMODE'] = 'verify-full'
$start.EnvironmentVariables['PGSSLROOTCERT'] = $ca
$start.EnvironmentVariables['PGCONNECT_TIMEOUT'] = '10'
Remove-Variable raw,connection,match,line -ErrorAction SilentlyContinue

$probe = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'Verify-CampusLinkRecoveryLocks.sql') -Raw
if ($probe -notmatch '(?m)^rollback;\s*$') { throw 'Invalid recovery lock template.' }
$barrier = $probe -replace '(?m)^rollback;\s*$', @'
set local idle_in_transaction_session_timeout='4min';
select 'CAMPUSLINK_BARRIER_READY' where exists(select from pg_stat_ssl where pid=pg_backend_pid() and ssl);
'@
$process = [Diagnostics.Process]::Start($start)
$start.EnvironmentVariables.Remove('PGPASSWORD')
try {
    $stderr = $process.StandardError.ReadToEndAsync()
    $process.StandardInput.WriteLine($barrier)
    $process.StandardInput.Flush()
    $ready = $process.StandardOutput.ReadLineAsync()
    if (-not $ready.Wait(15000) -or $ready.Result -cne 'CAMPUSLINK_BARRIER_READY' -or $process.HasExited) {
        throw 'Could not establish the verified SQL write barrier.'
    }
    Write-Output 'Verified TLS write barrier is active.'
    & (Join-Path $PSScriptRoot 'Export-CampusLinkDatabase.ps1') -BackupDirectory $root.FullName -ExpectedProject $ExpectedProject -PostgresBin $PostgresBin -VerifiedWriteFreeze -VerifiedEncryptedDestination
    if ($process.HasExited) { throw 'The write barrier ended during export. The resulting files are not a coordinated backup.' }
    & (Join-Path $PSScriptRoot 'Export-CampusLinkStorage.ps1') -BackupDirectory $root.FullName -ExpectedProject $ExpectedProject -VerifiedWriteFreeze -VerifiedEncryptedDestination
    if ($process.HasExited) { throw 'The write barrier ended during export. The resulting files are not a coordinated backup.' }
    $process.StandardInput.WriteLine("rollback; select 'CAMPUSLINK_BARRIER_RELEASED';")
    $process.StandardInput.Flush()
    $released = $process.StandardOutput.ReadLineAsync()
    if (-not $released.Wait(10000) -or $released.Result -cne 'CAMPUSLINK_BARRIER_RELEASED') {
        throw 'The barrier release was not confirmed. Check service availability before accepting the snapshot.'
    }
    Write-Output 'Coordinated exports completed. Disposable Supabase recovery acceptance is still required.'
} finally {
    if (-not $process.HasExited) {
        try { $process.StandardInput.Close() } catch { }
        if (-not $process.WaitForExit(3000)) { $process.Kill() }
    }
    $process.Dispose()
}
