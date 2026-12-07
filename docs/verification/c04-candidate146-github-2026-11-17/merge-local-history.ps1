param([switch]$Apply)

$ErrorActionPreference = 'Stop'
$root = 'C:\Users\Lallo\Desktop\codex\1'
$local = '69f658380854e2dad909d1345e044c22c5ed9fb8'
$remote = '491aab570097a429777923baa004a6a41f7a8b8a'
$base = '16b3ac9647921782bfdb331aa9ef17e228f2dd25'
$removal = 'b8801f04415a885371ccf7e46d09bfea1647074d'
$branch = 'refs/heads/codex/c04-history-20261117'
$bunPath = 'rork-2026-main/expo/bun.lock'
$mergeCommit = $null
$branchCreated = $false

function Read-Git([string[]]$Arguments) {
  $result = & git --no-optional-locks -C $root @Arguments
  if ($LASTEXITCODE -ne 0) { throw "Git read failed: $($Arguments[0])" }
  return ($result -join "`n").TrimEnd()
}

function Hash-Text([string]$Value) {
  $bytes = [Text.Encoding]::UTF8.GetBytes($Value)
  $sha = [Security.Cryptography.SHA256]::Create()
  try { return ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant() }
  finally { $sha.Dispose() }
}

function Read-Snapshot {
  $refs = Read-Git @('for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/remotes')
  $otherRefs = ($refs -split "`n" | Where-Object { -not $_.StartsWith("$branch ") }) -join "`n"
  $files = [ordered]@{}
  foreach ($file in @('lib/api/social.ts', 'metro.config.js', 'package.json', 'package-lock.json')) {
    $files[$file] = (Get-FileHash -LiteralPath (Join-Path $root "rork-2026-main/expo/$file") -Algorithm SHA256).Hash.ToLowerInvariant()
  }
  return [ordered]@{
    head = Read-Git @('rev-parse', 'HEAD')
    main = Read-Git @('rev-parse', 'refs/heads/main')
    activeBranch = Read-Git @('symbolic-ref', 'HEAD')
    indexSha256 = (Get-FileHash -LiteralPath (Join-Path $root '.git/index') -Algorithm SHA256).Hash.ToLowerInvariant()
    statusSha256 = Hash-Text (Read-Git @('status', '--porcelain=v1', '--untracked-files=normal'))
    otherRefsSha256 = Hash-Text $otherRefs
    planSha256 = (Get-FileHash -LiteralPath (Join-Path $root 'PLAN.md') -Algorithm SHA256).Hash.ToLowerInvariant()
    scopeLockSha256 = (Get-FileHash -LiteralPath (Join-Path $root 'docs/plan-lock.json') -Algorithm SHA256).Hash.ToLowerInvariant()
    selectedProductFiles = $files
  }
}

try {
  if ((Read-Git @('rev-parse', '--show-toplevel')) -ne $root.Replace('\', '/')) { throw 'Unexpected repository root' }
  if ((Read-Git @('rev-parse', 'HEAD')) -ne $local) { throw 'Local HEAD changed; stop' }
  if ((Read-Git @('symbolic-ref', 'HEAD')) -ne 'refs/heads/main') { throw 'Active branch changed; stop' }
  if ((Read-Git @('rev-parse', 'refs/remotes/origin/main')) -ne $remote) { throw 'Remote tracking ref changed; stop' }
  & git --no-optional-locks -C $root show-ref --verify --quiet $branch
  if ($LASTEXITCODE -ne 1) { throw 'Destination branch exists or cannot be checked' }
  $identity = Read-Git @('var', 'GIT_AUTHOR_IDENT')
  $committer = Read-Git @('var', 'GIT_COMMITTER_IDENT')
  if ([string]::IsNullOrWhiteSpace($identity) -or [string]::IsNullOrWhiteSpace($committer)) { throw 'Existing Git identity unavailable; stop' }
  $identity = $null
  $committer = $null

  # The reviewed resolution preserves the local tree, not an unreviewed general ours-merge.
  if ((Read-Git @('diff', '--name-only', $base, $remote)) -ne $bunPath) { throw 'Reviewed remote diff changed' }
  if ((Read-Git @('rev-parse', "${remote}:$bunPath")) -ne (Read-Git @('rev-parse', "${removal}^:$bunPath"))) { throw 'Reviewed removed blob mismatch' }
  $null = Read-Git @('merge-base', '--is-ancestor', $removal, $local)
  if ((Read-Git @('ls-tree', '-r', '--name-only', $local, '--', $bunPath)) -ne '') { throw 'Local committed Bun deletion not preserved' }
  if (Test-Path -LiteralPath (Join-Path $root $bunPath)) { throw 'Unexpected working-tree Bun lockfile' }
  $tree = Read-Git @('rev-parse', "${local}^{tree}")
  $before = Read-Snapshot
  if (-not $Apply) {
    [ordered]@{ result = 'READY_NO_WRITES'; local = $local; remote = $remote; tree = $tree; branch = $branch; before = $before } | ConvertTo-Json -Depth 8
    return
  }

  $message = @'
Merge reviewed remote history for C04 without changing local content

Preserve both recorded parent histories. Remote Metro changes cancel exactly.
The sole remote-only Bun lockfile is the exact blob deliberately removed in
b8801f04; keep that deletion and the local committed configuration.

History reconciliation only. No uncommitted Android 146, admin or backend
work is included. No checkout, index update, push or release is performed.
'@
  $output = $message | & git --no-optional-locks -C $root commit-tree $tree -p $local -p $remote
  if ($LASTEXITCODE -ne 0) { throw 'Merge commit creation failed' }
  $mergeCommit = ($output -join '').Trim()
  if ($mergeCommit -notmatch '^[a-f0-9]{40}$') { throw 'Unexpected commit result' }
  if ((Read-Git @('show', '-s', '--format=%P', $mergeCommit)) -ne "$local $remote") { throw 'Merge parent mismatch' }
  if ((Read-Git @('rev-parse', "${mergeCommit}^{tree}")) -ne $tree) { throw 'Merge tree mismatch' }
  $null = Read-Git @('diff', '--quiet', $local, $mergeCommit, '--')

  # Atomic create-only ref update also verifies the two existing refs have not moved.
  $transaction = "start`nverify refs/heads/main $local`nverify refs/remotes/origin/main $remote`ncreate $branch $mergeCommit`nprepare`ncommit"
  $null = $transaction | & git --no-optional-locks -C $root update-ref --stdin
  $transactionExitCode = $LASTEXITCODE
  $refOutput = & git --no-optional-locks -C $root show-ref --verify --hash $branch
  $branchCreated = $LASTEXITCODE -eq 0 -and ($refOutput -join '').Trim() -eq $mergeCommit
  if ($transactionExitCode -ne 0) { throw 'Git reported a transaction error; inspect branchCreated before any retry' }
  if (-not $branchCreated) { throw 'Branch creation not confirmed; do not retry automatically' }
  $after = Read-Snapshot
  $sameSnapshot = ($before | ConvertTo-Json -Depth 8 -Compress) -ceq ($after | ConvertTo-Json -Depth 8 -Compress)
  if (-not $sameSnapshot) { throw 'Preservation check changed; do not revert external changes automatically' }
  if ((Read-Git @('rev-parse', $branch)) -ne $mergeCommit) { throw 'New branch pointer mismatch' }
  $null = Read-Git @('merge-base', '--is-ancestor', $local, $branch)
  $null = Read-Git @('merge-base', '--is-ancestor', $remote, $branch)
  $ahead = (Read-Git @('rev-list', '--left-right', '--count', "$remote...$branch")) -split '\s+'
  [ordered]@{
    result = 'PASS_LOCAL_HISTORY_RECONCILIATION'
    branch = $branch
    mergeCommit = $mergeCommit
    parents = @($local, $remote)
    tree = $tree
    committedContentDiffFiles = 0
    before = $before
    after = $after
    preservationChecksPassed = $sameSnapshot
    bothParentsAreAncestors = $true
    remoteOnlyAfter = [int]$ahead[0]
    integrationOnlyAfter = [int]$ahead[1]
    uncommittedWorkIncluded = $false
    workingTreeContentWriteOperations = 0
    indexWriteOperations = 0
    networkRequests = 0
    push = $false
    ciStarted = $false
    newAppTests = 0
  } | ConvertTo-Json -Depth 8
} catch {
  [ordered]@{ result = 'STOPPED'; reason = $_.Exception.Message; mergeCommit = $mergeCommit; branchCreated = $branchCreated; destructiveRollbackAttempted = $false } | ConvertTo-Json -Depth 5
  exit 1
}
