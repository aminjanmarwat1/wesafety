<#
.SYNOPSIS
  Registers the TST Partner scheduled jobs in Windows Task Scheduler (XAMPP servers).

.DESCRIPTION
  Creates (or updates in place) one task per job under the "\TST Partner\" folder. Task names
  are fixed, so running this script again replaces the same tasks instead of adding duplicates.
  Do not also install api/deploy/crontab.txt for the same database.

  Run from an elevated PowerShell:

    powershell -ExecutionPolicy Bypass -File api\deploy\register-windows-tasks.ps1 -WhatIf   # preview
    powershell -ExecutionPolicy Bypass -File api\deploy\register-windows-tasks.ps1           # install
    powershell -ExecutionPolicy Bypass -File api\deploy\register-windows-tasks.ps1 -Remove   # uninstall

  Tasks run as SYSTEM (no stored password), never overlap themselves (IgnoreNew) and append
  their output to api\storage\logs\scheduler.log. Times are the server's local time.

.PARAMETER Php
  Path to php.exe. Default: C:\xampp\php\php.exe

.PARAMETER AppRoot
  The project folder (contains api\). Default: two levels above this script.
#>
[CmdletBinding(SupportsShouldProcess = $true)]
param(
  [string]$Php = 'C:\xampp\php\php.exe',
  [string]$AppRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path,
  [switch]$Remove
)

$ErrorActionPreference = 'Stop'
$folder = '\TST Partner\'
$log = Join-Path $AppRoot 'api\storage\logs\scheduler.log'

# name, script (+ args), schedule
$jobs = @(
  @{ Name = 'Send email'; Script = 'api\database\send-mail.php'; Every = 1 },
  # Stage 1.3.14: queues notification summaries / quiet-hours mail (default --limit=50); delivery stays with 'Send email'.
  @{ Name = 'Notification schedule'; Script = 'api\database\schedule-notifications.php'; Every = 5 },
  @{ Name = 'Follow-up reminders'; Script = 'api\database\notify-due.php'; Every = 15 },
  @{ Name = 'Release commissions'; Script = 'api\database\release-commissions.php'; Every = 60; Offset = 5 },
  @{ Name = 'LMS sync retry'; Script = 'api\database\lms-sync.php'; Every = 60; Offset = 20 },
  @{ Name = 'Expire loyalty'; Script = 'api\database\expire-loyalty.php'; Daily = '02:30' },
  @{ Name = 'Reconcile wallets'; Script = 'api\database\reconcile-wallets.php'; Daily = '03:00' },
  @{ Name = 'Reconcile loyalty'; Script = 'api\database\reconcile-loyalty.php'; Daily = '03:10' },
  # Stage 1.3.14: enquiry retention DELETES / ANONYMISES enquiries. Uncomment only after the owner approves the
  # retention periods with the privacy notice and a dry run (php api\database\purge-enquiries.php --dry-run):
  # @{ Name = 'Enquiry retention'; Script = 'api\database\purge-enquiries.php'; Daily = '04:00' },
  @{ Name = 'Database backup'; Command = (Join-Path $AppRoot 'api\deploy\backup-db.ps1'); Daily = '01:30' }
)

if ($Remove) {
  foreach ($job in $jobs) {
    $existing = Get-ScheduledTask -TaskPath $folder -TaskName $job.Name -ErrorAction SilentlyContinue
    if ($existing -and $PSCmdlet.ShouldProcess("$folder$($job.Name)", 'Unregister')) {
      Unregister-ScheduledTask -TaskPath $folder -TaskName $job.Name -Confirm:$false
      Write-Host "Removed $folder$($job.Name)"
    }
  }
  return
}

if (-not (Test-Path $Php)) { throw "php.exe not found at $Php (pass -Php)." }
if (-not (Test-Path (Join-Path $AppRoot 'api\bootstrap.php'))) { throw "No api\bootstrap.php under $AppRoot (pass -AppRoot)." }

$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount
$settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Hours 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

foreach ($job in $jobs) {
  if ($job.Command) {
    $exe = 'powershell.exe'
    $arguments = "-NoProfile -ExecutionPolicy Bypass -Command `"& '$($job.Command)' *>> '$log'`""
  } else {
    $script = Join-Path $AppRoot $job.Script
    if (-not (Test-Path $script)) { throw "Missing $script" }
    # cmd.exe appends stdout and stderr to the log; the task keeps php's exit code.
    $exe = 'cmd.exe'
    $arguments = "/c `"`"$Php`" `"$script`" >> `"$log`" 2>&1`""
  }
  $action = New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $AppRoot

  if ($job.Daily) {
    $trigger = New-ScheduledTaskTrigger -Daily -At $job.Daily
  } else {
    $start = (Get-Date).Date.AddMinutes([int]$job.Offset)
    $trigger = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Minutes $job.Every)
  }

  if ($PSCmdlet.ShouldProcess("$folder$($job.Name)", "Register ($exe $arguments)")) {
    # -Force replaces a task with the same path and name, so there is never a duplicate.
    Register-ScheduledTask -TaskPath $folder -TaskName $job.Name -Action $action -Trigger $trigger `
      -Principal $principal -Settings $settings -Description "TST Partner: $($job.Name)" -Force | Out-Null
    Write-Host "Registered $folder$($job.Name)"
  }
}
Write-Host "Done. Check: Get-ScheduledTask -TaskPath '$folder' | Get-ScheduledTaskInfo"
