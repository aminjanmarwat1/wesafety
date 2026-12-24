# User-approved disposable test database only. Never opens C:\xampp\mysql\data.
param([string]$Suites = '', [switch]$ExtraChecks, [switch]$NoVite)
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$runId = [Guid]::NewGuid().ToString('N')
$auditDataRoot = Join-Path ([IO.Path]::GetTempPath()) "tst-audit-mariadb-$runId"
$auditData = Join-Path $auditDataRoot 'data'
$auditMySql = $null
$runExit = 2
# Disposable fixture credential, never a deployment secret. MYSQL_PWD supplies the same
# explicit value to the existing test suites' local mysql clients without command arguments.
$env:AUDIT_DB_PASSWORD = 'TstDisposableFixture2026!'
if (Get-NetTCPConnection -State Listen -LocalPort 3306 -ErrorAction SilentlyContinue) {
  throw 'Port 3306 is occupied: refusing to start or reuse an unknown database server.'
}
New-Item -ItemType Directory -Path $auditDataRoot | Out-Null
try {
  $initOutput = & C:\xampp\mysql\bin\mysql_install_db.exe "--datadir=$auditData" "--password=$env:AUDIT_DB_PASSWORD" --port=3306 2>&1 | Out-String
  $initCode = $LASTEXITCODE
  $initOutput | Set-Content -LiteralPath (Join-Path $auditDataRoot 'initialization.log') -Encoding utf8
  if ($initCode -ne 0) { throw "Disposable MariaDB initialization failed (exit $initCode). See initialization.log." }
  $mysqlArgs = @('--no-defaults', '--basedir=C:/xampp/mysql', ('"--datadir=' + $auditData + '"'), '--port=3306', '--bind-address=127.0.0.1', '--standalone')
  $auditMySql = Start-Process -FilePath C:\xampp\mysql\bin\mysqld.exe -ArgumentList $mysqlArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $auditDataRoot 'mysqld.out') -RedirectStandardError (Join-Path $auditDataRoot 'mysqld.err')
  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  do {
    if ($auditMySql.HasExited) { throw 'Disposable MariaDB exited before listening.' }
    $listener = @(Get-NetTCPConnection -State Listen -LocalPort 3306 -ErrorAction SilentlyContinue)
    if ($listener.Count) { break }
    Start-Sleep -Milliseconds 300
  } while ([DateTime]::UtcNow -lt $deadline)
  if ($listener.Count -ne 1 -or $listener[0].OwningProcess -ne $auditMySql.Id -or $listener[0].LocalAddress -ne '127.0.0.1') {
    throw 'Port 3306 owner/address does not match the disposable process; refusing any database connection.'
  }
  $env:MYSQL_PWD = $env:AUDIT_DB_PASSWORD
  $identity = & C:\xampp\mysql\bin\mysql.exe --protocol=TCP --host=127.0.0.1 --port=3306 --user=root --batch --skip-column-names -e 'SELECT @@datadir, @@port;'
  if ($LASTEXITCODE -ne 0) { throw 'Disposable server identity query failed.' }
  $parts = "$identity".Split("`t")
  if ($parts.Count -ne 2 -or [IO.Path]::GetFullPath($parts[0]).TrimEnd('\', '/') -cne [IO.Path]::GetFullPath($auditData).TrimEnd('\', '/') -or $parts[1] -ne '3306') {
    throw 'Resolved server data directory/port differs from the new disposable target.'
  }
  [pscustomobject]@{ RunId=$runId; Database='tst_partner_platform_test'; Host='127.0.0.1'; Port=3306; DataDirectory=$auditData; ProcessId=$auditMySql.Id; Approval='User response in this conversation on 10 October 2026'; VerifiedIdentity=$identity } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $PSScriptRoot 'isolated-mariadb-proof.json') -Encoding utf8
  Write-Output "Verified isolated server: tst_partner_platform_test@127.0.0.1:3306; data directory $auditData"
  Push-Location $repo
  try {
    if ($Suites) { & "$PSScriptRoot\approved-test-run.ps1" -Suites $Suites -NoVite:$NoVite }
    else { & "$PSScriptRoot\approved-test-run.ps1" -NoVite:$NoVite }
    $runExit = $LASTEXITCODE
    if ($ExtraChecks -and $runExit -eq 0) {
      $env:APP_ENV = 'testing'
      $env:DB_DATABASE = 'tst_partner_platform_test'
      $env:DB_HOST = '127.0.0.1'
      $env:DB_PORT = '3306'
      $env:DB_USERNAME = 'root'
      $env:DB_PASSWORD = $env:AUDIT_DB_PASSWORD
      $env:DB_ROOT_PASSWORD = $env:AUDIT_DB_PASSWORD
      & C:\xampp\php\php.exe "$repo\tests\order-concurrency-db.test.php"
      $runExit = $LASTEXITCODE
    }
  } finally { Pop-Location }
} catch {
  Write-Output "ISOLATED AUDIT STOPPED: $($_.Exception.Message)"
  $runExit = 2
} finally {
  if ($auditMySql -and -not $auditMySql.HasExited) {
    $owners = @(Get-NetTCPConnection -State Listen -LocalPort 3306 -ErrorAction SilentlyContinue)
    if ($owners.Count -eq 1 -and $owners[0].OwningProcess -eq $auditMySql.Id) {
      & C:\xampp\mysql\bin\mysqladmin.exe --protocol=TCP --host=127.0.0.1 --port=3306 --user=root shutdown 2>$null
      $auditMySql.WaitForExit(10000) | Out-Null
    }
    if (-not $auditMySql.HasExited) { Stop-Process -Id $auditMySql.Id }
  }
  Write-Output "Disposable MariaDB stopped; its data/logs retained at $auditDataRoot. Working data directory untouched."
}
exit $runExit
