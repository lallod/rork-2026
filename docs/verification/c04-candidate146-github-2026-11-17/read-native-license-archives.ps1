param([Parameter(Mandatory=$true)][string]$InputFile)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$inputData = Get-Content -Raw -LiteralPath $InputFile | ConvertFrom-Json
$root = [IO.Path]::GetFullPath($inputData.root).TrimEnd('\') + '\'

function Read-Archive([string]$File, [bool]$IncludeNative) {
    $resolved = [IO.Path]::GetFullPath($File)
    if (-not $resolved.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { throw 'Archive outside workspace' }
    $zip = [IO.Compression.ZipFile]::OpenRead($resolved)
    $notices = @()
    $native = @()
    try {
        foreach ($entry in $zip.Entries) {
            $baseName = ($entry.FullName -split '/')[-1]
            $isNotice = $baseName -match '^(?i:licen[sc]e|notice|copying|copyright)([._-].*)?$'
            if ($isNotice) {
                if ($entry.Length -gt 2097152) { throw 'Notice exceeds bounded text read' }
                $reader = [IO.StreamReader]::new($entry.Open(), [Text.Encoding]::UTF8, $true)
                try { $text = $reader.ReadToEnd() } finally { $reader.Dispose() }
                $notices += [ordered]@{ entry=$entry.FullName; bytes=$entry.Length; text=$text }
            }
            if ($IncludeNative -and $entry.FullName -match '^lib/[^/]+/[^/]+\.so$') {
                $stream = $entry.Open()
                $sha = [Security.Cryptography.SHA256]::Create()
                try { $digest = [BitConverter]::ToString($sha.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
                finally { $stream.Dispose(); $sha.Dispose() }
                $native += [ordered]@{ entry=$entry.FullName; bytes=$entry.Length; sha256=$digest }
            }
        }
    } finally { $zip.Dispose() }
    $fileStream = [IO.File]::OpenRead($resolved)
    $fileSha = [Security.Cryptography.SHA256]::Create()
    try { $fileDigest = [BitConverter]::ToString($fileSha.ComputeHash($fileStream)).Replace('-', '').ToLowerInvariant() }
    finally { $fileStream.Dispose(); $fileSha.Dispose() }
    [ordered]@{ file=$resolved.Substring($root.Length).Replace('\','/'); sha256=$fileDigest; notices=$notices; nativeLibraries=$native }
}
$archives = @($inputData.archives | ForEach-Object { Read-Archive $_ $false })
$signed = Read-Archive $inputData.signedApk $true
$unsigned = Read-Archive $inputData.unsignedApk $false
[ordered]@{ archives=$archives; signed=$signed; unsigned=$unsigned } | ConvertTo-Json -Depth 12 -Compress
