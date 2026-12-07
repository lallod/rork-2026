$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = (Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
$inventoryPath = Join-Path $root 'docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json'
$inventory = Get-Content -LiteralPath $inventoryPath -Raw | ConvertFrom-Json
$names = @{}
foreach ($library in $inventory.archiveRead.signed.nativeLibraries) {
  $names[$library.entry -replace '^lib/', 'jni/'] = $true
}
$rows = @()
foreach ($library in $inventory.libraries | Where-Object { $_.kind -eq 'MAVEN_LIBRARY' }) {
  foreach ($file in $library.cachedArtifacts | Where-Object { $_ -like '*.aar' }) {
    $absolute = Join-Path $root $file
    if (-not (Test-Path -LiteralPath $absolute)) { throw "Missing retained archive: $file" }
    $archive = [IO.Compression.ZipFile]::OpenRead($absolute)
    try {
      $entries = @($archive.Entries | Where-Object { $names.ContainsKey($_.FullName) } | ForEach-Object {
        [ordered]@{ entry = $_.FullName; bytes = $_.Length }
      })
      if ($entries.Count -gt 0) {
        $rows += [ordered]@{ coordinate = $library.coordinate; archive = $file; archiveSha256 = (Get-FileHash -LiteralPath $absolute -Algorithm SHA256).Hash.ToLowerInvariant(); entries = $entries }
      }
    } finally { $archive.Dispose() }
  }
}
$result = [ordered]@{
  taskIds = @('B06', 'C04')
  inventory = 'docs/verification/c04-candidate146-github-2026-11-17/native-license-inventory.json'
  inventorySha256 = (Get-FileHash -LiteralPath $inventoryPath -Algorithm SHA256).Hash.ToLowerInvariant()
  method = 'Read retained AAR directory entries for the 58 existing APK paths; no archive code execution, extraction, APK rerun or binary identity inference.'
  rows = $rows
}
$output = Join-Path $PSScriptRoot 'archive-owners.json'
[IO.File]::WriteAllText($output, ($result | ConvertTo-Json -Depth 8) + "`n", [Text.UTF8Encoding]::new($false))
Write-Output "Mapped $($rows.Count) retained Maven archives to native library names."
