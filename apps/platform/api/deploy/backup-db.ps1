<#
.SYNOPSIS
  Backs up the TST Partner database and uploaded files on a Windows / XAMPP server.

.DESCRIPTION
  Writes <db>-<stamp>.sql (zipped) and uploads-<stamp>.zip to -BackupDir (default
  api\storage\backups, which the web server never serves). A consistent snapshot is taken
  with --single-transaction (no table locks). Old backups are only removed when -KeepDays is
  greater than 0, and only files this script wrote. Copy backups off the server too - see
  api\deploy\README.md. The password goes through a temporary option file, never the command line.

    powershell -ExecutionPolicy Bypass -File api\deploy\backup-db.ps1
    powershell -ExecutionPolicy Bypass -File api\deploy\backup-db.ps1 -BackupDir D:\backups -KeepDays 30
#>
param(
  [string]$BackupDir = '',
  [int]$KeepDays = 0,
  [string]$MysqlBin = 'C:\xampp\mysql\bin'
)

$ErrorActionPreference = 'Stop'
$app = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not $BackupDir) { $BackupDir = Join-Path $app 'api\storage\backups' }

$envFile = Join-Path $app 'api\.env'
$cfg = @{}
foreach ($line in Get-Content $envFile) {
  if ($line -match '^\s*([A-Z0-9_]+)=(.*)$') { $cfg[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'") }
}
$db = $cfg['DB_DATABASE']
if (-not $db) { throw "DB_DATABASE is not set in $envFile" }
$user = if ($env:BACKUP_DB_USER) { $env:BACKUP_DB_USER } else { $cfg['DB_USERNAME'] }
$pass = if ($env:BACKUP_DB_PASSWORD) { $env:BACKUP_DB_PASSWORD } else { $cfg['DB_PASSWORD'] }
$dbHost = if ($cfg['DB_HOST']) { $cfg['DB_HOST'] } else { '127.0.0.1' }
$port = if ($cfg['DB_PORT']) { $cfg['DB_PORT'] } else { '3306' }

New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$cnf = Join-Path $env:TEMP "tst-backup-$stamp.cnf"
$sql = Join-Path $BackupDir "$db-$stamp.sql"
try {
  $escaped = $pass -replace '"', '\"'
  [IO.File]::WriteAllText($cnf, "[client]`nhost=$dbHost`nport=$port`nuser=$user`npassword=`"$escaped`"`n")
  # --result-file: mysqldump writes the file itself (PowerShell redirection would re-encode it).
  & (Join-Path $MysqlBin 'mysqldump.exe') "--defaults-extra-file=$cnf" --single-transaction --quick `
    --routines --triggers --hex-blob --default-character-set=utf8mb4 --no-tablespaces "--result-file=$sql" $db
  if ($LASTEXITCODE -ne 0) { throw "mysqldump failed with exit code $LASTEXITCODE" }
} finally {
  Remove-Item -LiteralPath $cnf -Force -ErrorAction SilentlyContinue
}
Compress-Archive -LiteralPath $sql -DestinationPath "$sql.zip" -CompressionLevel Optimal
Remove-Item -LiteralPath $sql -Force
$uploads = Join-Path $BackupDir "uploads-$stamp.zip"
Compress-Archive -Path (Join-Path $app 'api\storage\uploads') -DestinationPath $uploads -CompressionLevel Optimal

if ($KeepDays -gt 0) {
  $cutoff = (Get-Date).AddDays(-$KeepDays)
  Get-ChildItem -LiteralPath $BackupDir -File |
    Where-Object { ($_.Name -like "$db-*.sql.zip" -or $_.Name -like 'uploads-*.zip') -and $_.LastWriteTime -lt $cutoff } |
    Remove-Item -Force
}
Write-Host "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') backup written: $sql.zip, $uploads"
