$ErrorActionPreference = "Stop"

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$mobileRoot = Join-Path $repoRoot "apps/mobile"

Push-Location $mobileRoot
try {
  $process = Start-Process `
    -FilePath "node" `
    -ArgumentList @("--max-old-space-size=8192", "./node_modules/typescript/bin/tsc", "--noEmit") `
    -WorkingDirectory $mobileRoot `
    -Wait `
    -PassThru `
    -WindowStyle Hidden

  exit $process.ExitCode
}
finally {
  Pop-Location
}
