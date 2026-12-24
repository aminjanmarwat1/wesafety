# Approved by the user on 10 October 2026: localhost tst_partner_platform_test only.
# No existing .env is overwritten. Test settings live only in this child process.
param([string]$Suites = 'apitest,apistudents,apicourses,apienrollments,apiorders,apiaffiliates,apicommissions,apiwallet,apipayouts,apiloyalty,apisales,apireports,apianalytics,apinotifications,apiactivity,apitransactions,apilearnerportal,apisettings,apilms,apireferrals,apihelp,apisecurity,apiplatform,apimail,stauth,stteam,stpassword,ststudents,stcourses-db,stenrollments,storders-db,staffiliates-db,stcommissions-db,stwallet-db,stpayouts-db,stloyalty-db,stsales-db,streports-db,stanalytics-db,stnotifications-db,stactivity-db,sttransactions-db,stlearnerportal-db,stsettings-db,stlms-db,streferrals-db,sthelp-db,stplatform-db,stempty-db,stmail-db,stportals,stregister', [switch]$NoVite)
$ErrorActionPreference = 'Stop'
if ($NoVite -and @($Suites.Split(',') | Where-Object { $_ -notmatch '^api' }).Count) { throw 'NoVite is restricted to API-only suites.' }
if ($NoVite -and (Get-NetTCPConnection -State Listen -LocalPort 8001 -ErrorAction SilentlyContinue)) { throw 'API-only port 8001 is occupied; refusing to reuse an unknown server.' }
$repo = Split-Path -Parent $PSScriptRoot
$drive = 'C:\Users\AMINJA~1\AppData\Local\Temp\claude\c--xampp-htdocs-nexus-tst-loyalty-main\d404e7c7-a4fe-49ce-835c-788e25169f83\scratchpad\drive'
$scratch = 'C:\Users\AMINJA~1\AppData\Local\Temp\claude\c--xampp-htdocs-nexus-tst-loyalty-main\92f822ad-d5ff-455b-8b8b-026107be21d0\scratchpad'
$db = 'tst_partner_platform_test'
$env:APP_ENV = 'testing'
# Separate disposable fixture key, inherited only by the isolated PHP children.
$env:MFA_ENCRYPTION_KEY = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes(('m' * 32)))
$env:DB_HOST = '127.0.0.1'
$env:DB_PORT = '3306'
# Explicit credentials belong only to the new isolated server. Root also makes migrate.php
# skip SQL-user/password/grant provisioning: only the approved test schema is reset.
$env:DB_USERNAME = 'root'
$env:DB_PASSWORD = $env:AUDIT_DB_PASSWORD
$env:DB_ROOT_USERNAME = 'root'
$env:DB_ROOT_PASSWORD = $env:AUDIT_DB_PASSWORD
$env:DB_DATABASE = $db
$env:MIGRATE_FRESH_CONFIRM = $db
# Explicit process value wins over Vite environment files; every browser API stays same-origin.
$env:VITE_API_URL = '/'
$env:PHP_INI_SCAN_DIR = Join-Path $PSScriptRoot 'test-php-ini'
$env:BASE = 'http://localhost:2027'
$env:API = 'http://127.0.0.1:8001'
$env:TEST_DB = $db
$env:AUDIT_PLAYWRIGHT = 'file:///' + ($drive.Replace('\', '/')) + '/node_modules/playwright-core/index.mjs'
$nonce = [Guid]::NewGuid().ToString('N')
$proof = & C:\xampp\php\php.exe "$scratch\gate-preflight.php" $nonce
if ($LASTEXITCODE -ne 0 -or "$proof" -cne "OK $nonce $db@127.0.0.1") { throw 'Test target/guard preflight refused; no reset or server start performed.' }
$proof | Set-Content -LiteralPath "$PSScriptRoot\test-target-proof.log" -Encoding utf8
foreach ($suite in $Suites.Split(',')) {
  if ($suite -notmatch '^[a-z][a-z0-9-]*$') { throw 'Invalid suite name.' }
  $file = Join-Path $drive "$suite.mjs"
  $override = Join-Path $PSScriptRoot "suites\$suite.mjs"
  if (Test-Path -LiteralPath $override) { $file = $override }
  if (-not (Test-Path -LiteralPath $file)) { throw "Missing suite $suite" }
  $source = Get-Content -LiteralPath $file -Raw
  if ($source -match 'https?://(?:localhost|127\.0\.0\.1):(?:8000|2026)(?:/|["''`])') { throw "Working-app target in $suite; refused." }
}
Write-Output "Preflight passed: $db@127.0.0.1; test schema alone will be reset."
# Initialize before warmup so no inherited test state/configuration is reused.
$init = & C:\xampp\php\php.exe "$repo\api\database\migrate.php" --fresh --seed 2>&1 | Out-String
$initCode = $LASTEXITCODE
$init | Set-Content -LiteralPath "$PSScriptRoot\test-initialization.log" -Encoding utf8
if ($initCode -ne 0 -or $init -notmatch "(?m)^Dropped database $db\r?$" -or $init -notmatch "(?m)^Database $db ready\r?$") { throw 'Guarded test initialization failed; no integration suite started.' }
Remove-Item Env:MIGRATE_FRESH_CONFIRM
$run = "& '$PSScriptRoot\guarded-batch.ps1' -Suites '$Suites'"
if ($NoVite) {
  # API-only follow-up owns exactly one PHP process; it never enumerates/stops browsers.
  $env:DB_DATABASE = $db
  $env:FRONTEND_ORIGINS = 'http://localhost:2027,http://127.0.0.1:2027'
  $env:SIGNUP_MAX_PER_IP_PER_HOUR = '100000'
  $env:MAIL_ENCRYPTION_KEY = 'dHN0LXRlc3Qtb25seS1tYWlsLWtleS0zMmJ5dGVzISE='
  $env:MAIL_CA_FILE = Join-Path $drive 'fake-smtp\certs\ca.pem'
  $env:APP_FRONTEND_URL = 'http://localhost:2027'
  $logs = Join-Path $PSScriptRoot 'server-logs'
  New-Item -ItemType Directory -Force $logs | Out-Null
  $apiProcess = $null
  $apiExit = 2
  try {
    $apiProcess = Start-Process -FilePath 'C:\xampp\php\php.exe' -ArgumentList '-S', '127.0.0.1:8001', '-t', 'api/public', 'api/public/index.php' -WorkingDirectory $repo -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs 'api-followup.out') -RedirectStandardError (Join-Path $logs 'api-followup.err')
    $deadline = [DateTime]::UtcNow.AddSeconds(20)
    do {
      $listener = @(Get-NetTCPConnection -State Listen -LocalPort 8001 -ErrorAction SilentlyContinue)
      if ($listener.Count) { break }
      if ($apiProcess.HasExited) { throw 'API-only server exited during startup.' }
      Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($listener.Count -ne 1 -or $listener[0].OwningProcess -ne $apiProcess.Id -or $listener[0].LocalAddress -ne '127.0.0.1') { throw 'API-only listener owner/address is unexpected; no suite started.' }
    Push-Location $drive
    try { & "$PSScriptRoot\guarded-batch.ps1" -Suites $Suites; $apiExit = $LASTEXITCODE }
    finally { Pop-Location }
  } finally {
    if ($apiProcess -and -not $apiProcess.HasExited) { Stop-Process -Id $apiProcess.Id }
  }
  exit $apiExit
}
& "$drive\with-servers.ps1" -Run $run -NoVite:$NoVite
exit $LASTEXITCODE
