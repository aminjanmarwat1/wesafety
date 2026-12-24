# Runs the given suites against the isolated test stack (Vite :2027 -> PHP :8001 -> tst_partner_platform_test),
# resetting the TEST database before each suite. Full output per suite goes to scratchpad\out\<suite>.out,
# the reset log to out\<suite>.reset.log.
# Called inside with-servers.ps1 (cwd = the harness drive folder).
#
# - A reset that fails, is refused by the --fresh guard, or doesn't prove it rebuilt exactly the test
#   database STOPS the batch: no suite ever runs against an unknown database state.
# - Each suite's real exit code (and any failed-check line) decides PASS / FAIL. A final summary is
#   printed and the script exits 0 only when every requested suite ran and passed.
param(
  [Parameter(Mandatory = $true)][string]$Suites,
  # Dry runs of this script only (no database): a substitute for "php migrate.php --fresh --seed".
  [scriptblock]$ResetCommand = $null
)
$root = 'C:\xampp\htdocs\nexus-tst-loyalty-main'
$testDb = 'tst_partner_platform_test'
$outDir = Join-Path $PSScriptRoot 'out'
New-Item -ItemType Directory -Force $outDir | Out-Null
$env:BASE = 'http://localhost:2027'
$env:API = 'http://127.0.0.1:8001'
$env:TEST_DB = $testDb
$names = @($Suites.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$results = [System.Collections.Generic.List[object]]::new()
$stopped = $null

foreach ($s in $names) {
  $override = Join-Path $PSScriptRoot "suites\$s.mjs"
  if (-not (Test-Path -LiteralPath "$s.mjs") -and -not (Test-Path -LiteralPath $override)) { $stopped = "suite file $s.mjs not found in $(Get-Location) or reviewed local suites"; break }

  # Reset. The guard in migrate.php independently refuses anything but the explicit, confirmed, local test DB.
  $env:DB_DATABASE = $testDb; $env:MIGRATE_FRESH_CONFIRM = $testDb
  try {
    if ($ResetCommand) { $seed = & $ResetCommand 2>&1 | Out-String }
    else { $seed = & C:\xampp\php\php.exe "$root\api\database\migrate.php" --fresh --seed 2>&1 | Out-String }
    $seedExit = $LASTEXITCODE
  } finally {
    Remove-Item Env:DB_DATABASE, Env:MIGRATE_FRESH_CONFIRM -ErrorAction SilentlyContinue
  }
  $seed | Set-Content (Join-Path $outDir "$s.reset.log") -Encoding utf8
  # Positive evidence that exactly the test database was dropped and rebuilt.
  $proved = ($seed -match "(?m)^Dropped database $testDb\r?$") -and ($seed -match "(?m)^Database $testDb ready\r?$")
  if ($seedExit -ne 0 -or -not $proved) {
    $first = ($seed -split "`r?`n" | Where-Object { $_ } | Select-Object -First 3) -join ' | '
    $stopped = "reset before $s failed (exit $seedExit, rebuild of $testDb proven: $proved): $first"
    break
  }

  $sw = [Diagnostics.Stopwatch]::StartNew()
  # Capture native stderr independently: expected invalid-SQL fixtures must not become
  # PowerShell NativeCommandError under the caller's ErrorActionPreference=Stop.
  $suiteInfo = New-Object System.Diagnostics.ProcessStartInfo
  $suiteInfo.FileName = (Get-Command node).Source
  $override = Join-Path $PSScriptRoot "suites\$s.mjs"
  $suiteInfo.Arguments = if (Test-Path -LiteralPath $override) { '"' + $override + '"' } else { "$s.mjs" }
  $suiteInfo.WorkingDirectory = (Get-Location).Path
  $suiteInfo.UseShellExecute = $false
  $suiteInfo.CreateNoWindow = $true
  $suiteInfo.RedirectStandardOutput = $true
  $suiteInfo.RedirectStandardError = $true
  $suiteProcess = New-Object System.Diagnostics.Process
  $suiteProcess.StartInfo = $suiteInfo
  if (-not $suiteProcess.Start()) { throw "Could not start suite $s" }
  $stdoutTask = $suiteProcess.StandardOutput.ReadToEndAsync()
  $stderrTask = $suiteProcess.StandardError.ReadToEndAsync()
  $suiteProcess.WaitForExit()
  $code = $suiteProcess.ExitCode
  $out = @((($stdoutTask.Result + "`n" + $stderrTask.Result) -split "`r?`n") | Where-Object { $_ })
  $suiteProcess.Dispose()
  $out | Set-Content (Join-Path $outDir "$s.out") -Encoding utf8
  $summary = @($out | Where-Object { $_ -match '\d+ passed, \d+ failed|pages OK|^FAILED' })
  $fails = @($out | Where-Object { $_ -match ([char]0x2717) -or $_ -match 'FAILED\s*\[|^FAILED$|AssertionError|(?:TypeError|ReferenceError):' })
  $status = if ($code -eq 0 -and $fails.Count -eq 0) { 'PASS' } else { 'FAIL' }
  $results.Add([pscustomobject]@{ Suite = $s; Status = $status; Exit = $code; Seconds = [int]$sw.Elapsed.TotalSeconds; Summary = (@($summary | Select-Object -Last 1) -join '') })
  "===== $s  $status (exit $code, $([int]$sw.Elapsed.TotalSeconds)s, reset proven)"
  $summary
  $fails
}

"`n===== SUMMARY"
$results | Format-Table Suite, Status, Exit, Seconds, Summary -AutoSize | Out-String -Width 200
$notRun = @($names | Where-Object { $_ -notin @($results | ForEach-Object Suite) })
if ($stopped) { "BATCH STOPPED: $stopped" }
if ($notRun.Count) { "Not run: $($notRun -join ', ')" }
$failed = @($results | Where-Object { $_.Status -ne 'PASS' })
$passed = @($results | Where-Object { $_.Status -eq 'PASS' })
$ok = (-not $stopped) -and $failed.Count -eq 0 -and $notRun.Count -eq 0
"BATCH $(if ($ok) { 'PASS' } else { 'FAIL' }): $($passed.Count) passed, $($failed.Count) failed, $($notRun.Count) not run"
if ($ok) { exit 0 } else { exit 1 }
