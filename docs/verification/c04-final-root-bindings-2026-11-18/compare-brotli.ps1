$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$archiveRelative = 'tmp/c04-source-license-archives-20261118/064ac1e41f475c1fd0479b6505f44b6e3bb044b948bddc75d56a496ebb85fbc3.jar'
$archive = Join-Path $root $archiveRelative
$expected = '064ac1e41f475c1fd0479b6505f44b6e3bb044b948bddc75d56a496ebb85fbc3'
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expected) { throw 'Archive changed' }
$requests = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'requests.json') -Raw | ConvertFrom-Json
$treeRequest = $requests.requests | Where-Object { $_.url -eq 'https://api.github.com/repos/google/brotli/git/trees/4363f2d74b8af198f78b08e10cd0b3ead48af590?recursive=1' }
$treePath = Join-Path $root $treeRequest.file
if ((Get-FileHash -LiteralPath $treePath -Algorithm SHA256).Hash.ToLowerInvariant() -ne $treeRequest.sha256) { throw 'Tree response changed' }
$tree = Get-Content -LiteralPath $treePath -Raw | ConvertFrom-Json
if ($tree.truncated -or $treeRequest.status -ne 200) { throw 'Incomplete tree' }
$z = [IO.Compression.ZipFile]::OpenRead($archive)
$rows = @()
try {
    foreach ($entry in $z.Entries | Where-Object { $_.FullName.EndsWith('.java') }) {
        if ($entry.Length -gt 500000 -or $rows.Count -ge 100) { throw 'Source bound' }
        $stream = $entry.Open()
        $memory = [IO.MemoryStream]::new()
        try { $stream.CopyTo($memory); $bytes = $memory.ToArray() } finally { $stream.Dispose(); $memory.Dispose() }
        $header = [Text.Encoding]::ASCII.GetBytes("blob $($bytes.Length)`0")
        $sha1 = [Security.Cryptography.SHA1]::Create()
        $sha256 = [Security.Cryptography.SHA256]::Create()
        try {
            $blob = [BitConverter]::ToString($sha1.ComputeHash([byte[]]($header + $bytes))).Replace('-', '').ToLowerInvariant()
            $digest = [BitConverter]::ToString($sha256.ComputeHash($bytes)).Replace('-', '').ToLowerInvariant()
        } finally { $sha1.Dispose(); $sha256.Dispose() }
        $sourcePath = 'java/' + $entry.FullName
        $upstream = $tree.tree | Where-Object { $_.path -eq $sourcePath }
        $rows += [ordered]@{ archiveEntry = $entry.FullName; repositoryPath = $sourcePath; bytes = $bytes.Length; sha256 = $digest; gitBlobSha1 = $blob; upstreamGitBlobSha1 = $upstream.sha; byteIdentical = ($blob -eq $upstream.sha -and $entry.Length -eq $upstream.size) }
    }
} finally { $z.Dispose() }
$ok = $rows.Count -eq 15 -and @($rows | Where-Object { -not $_.byteIdentical }).Count -eq 0
$result = [ordered]@{ taskIds = @('B06', 'C04'); coordinate = 'org.brotli:dec:0.1.2'; archive = $archiveRelative; archiveSha256 = $expected; repository = 'google/brotli'; commit = '4363f2d74b8af198f78b08e10cd0b3ead48af590'; sourceFiles = $rows; all15JavaSourcesByteIdentical = $ok; normalizationApplied = $false; downloadedCodeExecuted = $false; binaryBuildReproduced = $false }
$output = $result | ConvertTo-Json -Depth 7
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'brotli-source-binding.json'), $output + "`n", [Text.UTF8Encoding]::new($false))
Write-Output "Brotli source comparison: $($rows.Count) Java files; all byte-identical: $ok"
if (-not $ok) { throw 'Exact source binding not proven' }
