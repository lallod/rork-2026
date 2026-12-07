$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$webRoot = Join-Path $repoRoot "apps\web"
$nextCache = Join-Path $webRoot ".next"
$adminBuildLockDir = Join-Path $repoRoot ".admin-next-build.lock"

if (-not (Test-Path $webRoot)) {
  throw "Web app folder not found: $webRoot"
}

$listeners = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique

foreach ($processId in $listeners) {
  if ($processId -and $processId -ne 0) {
    Stop-Process -Id $processId -Force -ErrorAction SilentlyContinue
  }
}

function Enter-AdminBuildLock {
  $startedAt = Get-Date
  while ($true) {
    try {
      New-Item -ItemType Directory -Path $adminBuildLockDir -ErrorAction Stop | Out-Null
      Set-Content -LiteralPath (Join-Path $adminBuildLockDir "owner.txt") -Value "admin-dev:${PID}:$((Get-Date).ToString('o'))"
      return
    } catch {
      if (Test-Path $adminBuildLockDir) {
        $lockAge = (Get-Date) - (Get-Item $adminBuildLockDir).LastWriteTime
        if ($lockAge.TotalMinutes -gt 10) {
          Remove-Item -LiteralPath $adminBuildLockDir -Recurse -Force -ErrorAction SilentlyContinue
          continue
        }
      }

      if (((Get-Date) - $startedAt).TotalMinutes -gt 2) {
        throw "Timed out waiting for admin Next build lock."
      }

      Start-Sleep -Seconds 1
    }
  }
}

function Exit-AdminBuildLock {
  Remove-Item -LiteralPath $adminBuildLockDir -Recurse -Force -ErrorAction SilentlyContinue
}

Set-Location $webRoot
Enter-AdminBuildLock
try {
  if (Test-Path $nextCache) {
    Remove-Item -LiteralPath $nextCache -Recurse -Force
  }

  pnpm exec next build
} finally {
  Exit-AdminBuildLock
}

pnpm exec next start --hostname 127.0.0.1 --port 3000
