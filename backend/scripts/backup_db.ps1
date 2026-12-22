$ErrorActionPreference = "Stop"
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupDir = Join-Path $PSScriptRoot "..\backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$outFile = Join-Path $backupDir "bizflow_$timestamp.sql"

docker exec bizflow-db pg_dump -U bizflow_app -d bizflow --no-owner --no-acl | Out-File -Encoding utf8 $outFile
if ((Get-Item $outFile).Length -lt 100) {
    throw "Backup file is unexpectedly small: $outFile"
}
Write-Output "Backup created and verified: $outFile"
