# Harness-only regressions: no SQL, PHP, database connection, API or browser.
$ErrorActionPreference = 'Stop'
$fixtureDir = Join-Path $PSScriptRoot 'runner-fixtures'
New-Item -ItemType Directory -Force -Path $fixtureDir | Out-Null
function Write-Fixture([string]$Name, [string[]]$Lines) {
  [IO.File]::WriteAllText((Join-Path $fixtureDir $Name), (($Lines -join "`n") + "`n"), (New-Object Text.UTF8Encoding($false)))
}
Write-Fixture 'runner-pass.mjs' @('console.error("Expected fixture stderr");', 'console.log("1 passed, 0 failed");')
Write-Fixture 'runner-fail.mjs' @('console.log("0 passed, 1 failed");', 'process.exit(1);')
Write-Fixture 'runner-silent.mjs' @('console.log("- FAILED [fixture assertion]: deliberate harness failure");')
$passed = 0
Push-Location $fixtureDir
try {
  foreach ($case in @(@('runner-pass',0), @('runner-fail',1), @('runner-silent',1))) {
    $output = & "$PSScriptRoot\guarded-batch.ps1" -Suites $case[0] -ResetCommand {
      Write-Output 'Dropped database tst_partner_platform_test'
      Write-Output 'Database tst_partner_platform_test ready'
      $global:LASTEXITCODE = 0
    }
    $code = $LASTEXITCODE
    if ($code -ne $case[1]) { throw "Unexpected exit for $($case[0]): $code" }
    $passed++
  }
  $output = & "$PSScriptRoot\guarded-batch.ps1" -Suites 'runner-pass' -ResetCommand {
    Write-Output 'Guard refused reset; no database operation'
    $global:LASTEXITCODE = 0
  }
  if ($LASTEXITCODE -ne 1 -or ($output -join "`n") -notmatch 'Not run: runner-pass') { throw 'Refused reset did not prevent suite execution.' }
  $passed++
  $output = & "$PSScriptRoot\guarded-batch.ps1" -Suites 'runner-localonly' -ResetCommand {
    Write-Output 'Dropped database tst_partner_platform_test'
    Write-Output 'Database tst_partner_platform_test ready'
    $global:LASTEXITCODE = 0
  }
  if ($LASTEXITCODE -ne 0 -or ($output -join "`n") -notmatch 'runner-localonly\s+PASS') { throw 'Reviewed local-only suite was not executed.' }
  $passed++
} finally { Pop-Location }
Write-Output "$passed harness regressions passed: stderr, exit failure, silent failed check, refused reset, local-only suite. No database touched."
exit 0
