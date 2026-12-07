$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$collection = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'collection.json') -Raw | ConvertFrom-Json
$out = Join-Path $PSScriptRoot 'inspection.json'
if (Test-Path -LiteralPath $out) { throw 'Existing inspection must not be overwritten' }
$textDir = Join-Path $PSScriptRoot 'texts'
[void][IO.Directory]::CreateDirectory($textDir)
$sha = [Security.Cryptography.SHA256]::Create()
$utf8 = New-Object Text.UTF8Encoding($false)
function Get-Hash([byte[]]$bytes) { return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant() }
$rows = @()
foreach ($archive in $collection.archives) {
  $duplicateCache = $archive.httpStatus -eq 200 -and $archive.error.message -like 'EEXIST:*'
  if ($archive.result -ne 'DOWNLOADED_NOT_EXECUTED' -and -not $duplicateCache) { continue }
  $file = Join-Path $root $archive.file
  if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant() -ne $archive.sha256) { throw 'Archive hash mismatch' }
  $zip = [IO.Compression.ZipFile]::OpenRead($file)
  try {
    $candidates = @()
    $markers = 0
    $total = 0L
    foreach ($entry in $zip.Entries) {
      if ($entry.Length -gt 2097152) { continue }
      $isNotice = $entry.Name -match '^(LICENSE|LICENCE|COPYING|NOTICE|PATENTS|COPYRIGHT)([. _-].*)?$'
      $isSource = $entry.Name -match '\.(java|kt|cpp|c|h|hpp)$'
      if (-not ($isNotice -or $isSource)) { continue }
      $total += $entry.Length
      if ($total -gt 134217728) { throw 'Expanded archive read limit exceeded' }
      $stream = $entry.Open()
      $reader = New-Object IO.StreamReader($stream, [Text.Encoding]::UTF8, $true)
      try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
      if ($text -match 'license|copyright') { $markers++ }
      $body = $null
      $kind = 'FULL_NOTICE_FILE'
      if ($isNotice) { $body = $text }
      elseif ($text.Length -gt 0) {
        # Keep an original leading comment only when it contains a complete-looking grant and disclaimer.
        $leading = [regex]::Match($text, '\A\s*(/\*[\s\S]*?\*/|(?:(?://[^\r\n]*)(?:\r?\n|$))+)')
        if ($leading.Success -and $leading.Value -match '(?i)(Permission is hereby granted|Redistribution and use in source and binary)' -and $leading.Value -match '(?i)(IN NO EVENT|CONSEQUENTIAL DAMAGES)') {
          $body = $leading.Value
          $kind = 'LEADING_LICENSE_COMMENT_REQUIRES_REVIEW'
        }
      }
      if ($null -eq $body) { continue }
      $bytes = $utf8.GetBytes($body)
      $digest = Get-Hash $bytes
      $target = Join-Path $textDir ($digest + '.txt')
      if (-not (Test-Path -LiteralPath $target)) { [IO.File]::WriteAllBytes($target, $bytes) }
      $candidates += [ordered]@{ entry = $entry.FullName; entryDecodedUtf8Sha256 = (Get-Hash $utf8.GetBytes($text)); textSha256 = $digest; bytes = $bytes.Length; kind = $kind; file = ('docs/verification/c04-source-license-archives-2026-11-18/texts/' + $digest + '.txt') }
    }
    $rows += [ordered]@{ coordinate = $archive.coordinate; archiveSha256 = $archive.sha256; collectionResult = $archive.result; identicalCacheFileVerified = $duplicateCache; entryCount = $zip.Entries.Count; expandedBytesRead = $total; licenseMarkerFiles = $markers; candidates = $candidates; legalAcceptance = $false }
    Write-Output ($archive.coordinate + ': ' + $candidates.Count + ' candidate notices')
  } finally { $zip.Dispose() }
}
$receipt = [ordered]@{ format = 'kurdlove-source-archive-notice-inspection-v1'; taskIds = @('B06','C04'); recordedAt = [DateTime]::UtcNow.ToString('o'); archiveExtractionToFilesystem = $false; downloadedCodeExecuted = $false; limitations = @('Candidates require content review; file names and markers alone do not prove a complete license', 'No redistribution decision or product notice payload update'); archives = $rows }
[IO.File]::WriteAllText($out, ($receipt | ConvertTo-Json -Depth 12), $utf8)
$sha.Dispose()
