param([Parameter(Mandatory=$true)][string]$Apk)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..')).TrimEnd('\') + '\'
$file = [IO.Path]::GetFullPath($Apk)
if (-not $file.StartsWith(($root + 'tmp\'), [StringComparison]::OrdinalIgnoreCase)) { throw 'Expected local candidate APK' }
$zip = [IO.Compression.ZipFile]::OpenRead($file)
try {
    $entries = @(foreach ($entry in $zip.Entries) {
        $stream = $entry.Open()
        $sha = [Security.Cryptography.SHA256]::Create()
        try { $digest = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
        finally { $stream.Dispose(); $sha.Dispose() }
        [ordered]@{entry=$entry.FullName; bytes=$entry.Length; sha256=$digest}
    })
} finally { $zip.Dispose() }
[ordered]@{entries=$entries} | ConvertTo-Json -Depth 4 -Compress
