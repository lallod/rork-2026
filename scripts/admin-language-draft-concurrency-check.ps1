param(
  [string]$PostgresBin = 'C:\Program Files\PostgreSQL\16\bin',
  [string]$Output = 'docs/verification/c02-language-draft-concurrency-2026-10-05/results.json',
  [ValidateSet('draft', 'source-catalog', 'delivery-upgrade', 'upgrade-executor', 'email-deduplication', 'integration-assurance', 'moderation-transactions', 'moderation-replay', 'moderation-schema', 'member-translation', 'payment-webhook', 'payment-webhook-concurrency', 'operation-alert', 'data-edit', 'question-answer-retry', 'service-create-retry')][string]$Suite = 'draft'
)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$tmpRoot = [IO.Path]::GetFullPath((Join-Path $root 'tmp\c02-language-draft-postgres'))
$runId = [Guid]::NewGuid().ToString()
$run = Join-Path $tmpRoot $runId
$data = Join-Path $run 'cluster'
$outputPath = [IO.Path]::GetFullPath((Join-Path $root $Output))
if (-not $outputPath.StartsWith($root + [IO.Path]::DirectorySeparatorChar) -or (Test-Path -LiteralPath $outputPath)) {
  throw 'Use a new output file inside this workspace.'
}
foreach ($name in @('initdb.exe', 'pg_ctl.exe', 'postgres.exe')) {
  if (-not (Test-Path -LiteralPath (Join-Path $PostgresBin $name))) { throw "Missing PostgreSQL binary: $name" }
}
New-Item -ItemType Directory -Path $run -Force | Out-Null
if ([IO.Path]::GetFullPath((Resolve-Path -LiteralPath $run).Path) -ne [IO.Path]::GetFullPath($run)) { throw 'Unexpected run directory.' }
foreach ($directory in @($root, (Join-Path $root 'tmp'), $tmpRoot, $run)) {
  if ((Get-Item -LiteralPath $directory).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Linked run directories are not allowed.' }
}
$passwordFile = Join-Path $run 'bootstrap-password'
$bytes = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
$rng.GetBytes($bytes)
$rng.Dispose()
$password = [Convert]::ToBase64String($bytes)
[IO.File]::WriteAllText($passwordFile, $password, [Text.UTF8Encoding]::new($false))
$listener = [Net.Sockets.TcpListener]::new([Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()
$savedPassword = $env:C02_LOCAL_POSTGRES_PASSWORD
$exitCode = 1
$cleanup = @{ runId = $runId; suite = $Suite; host = '127.0.0.1'; port = $port; stopped = $false; removed = $false }
$owner = if ($Suite -eq 'draft') { 'c02_test_owner' } else { 'postgres' }
$runner = switch ($Suite) {
  'source-catalog' { 'database-source-catalog-native-check.cjs' }
  'delivery-upgrade' { 'admin-language-delivery-native-check.cjs' }
  'upgrade-executor' { 'admin-language-upgrade-native-check.cjs' }
  'email-deduplication' { 'provider-email-deduplication-check.cjs' }
  'integration-assurance' { 'integration-assurance-check.cjs' }
  'moderation-transactions' { 'admin-moderation-transaction-check.cjs' }
  'moderation-replay' { 'admin-moderation-replay-check.cjs' }
  'moderation-schema' { 'admin-moderation-schema-check.cjs' }
  'member-translation' { 'member-translation-concurrency-check.cjs' }
  'payment-webhook' { 'payment-webhook-database-check.cjs' }
  'payment-webhook-concurrency' { 'payment-webhook-database-check.cjs' }
  'operation-alert' { 'c05-operational-alert-concurrency-check.cjs' }
  'data-edit' { 'admin-data-edit-check.cjs' }
  'question-answer-retry' { 'question-answer-idempotency-database-check.cjs' }
  'service-create-retry' { 'service-creation-idempotency-database-check.cjs' }
  default { 'admin-language-draft-concurrency-check.cjs' }
}
Push-Location $root
try {
  & (Join-Path $PostgresBin 'initdb.exe') -D $data -U $owner --auth=scram-sha-256 --encoding=UTF8 --locale=C --pwfile=$passwordFile *> (Join-Path $run 'init.log')
  if ($LASTEXITCODE -ne 0) { throw "Isolated initdb failed; see $run\init.log" }
  Remove-Item -LiteralPath $passwordFile
  $options = "-h 127.0.0.1 -p $port -c cluster_name=c02_$runId -c max_connections=12 -c log_min_error_statement=panic -c log_parameter_max_length_on_error=0"
  # Wait for pg_ctl only; PowerShell's native pipeline can retain the server's output handles.
  $startArgs = '-D "{0}" -l "{1}" -o "{2}" -w -t 30 start' -f $data, (Join-Path $run 'server.log'), $options
  $starter = Start-Process -FilePath (Join-Path $PostgresBin 'pg_ctl.exe') -ArgumentList $startArgs -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $run 'start.log') -RedirectStandardError (Join-Path $run 'start.err.log')
  $starterHandle = $starter.Handle
  if (-not $starter.WaitForExit(35000) -or $starter.ExitCode -ne 0) { throw "Isolated server failed; see $run\start.log" }
  $env:C02_LOCAL_POSTGRES_PASSWORD = $password
  $runnerArgs = @('--port', $port, '--data', $data, '--run', $runId, '--out', $outputPath)
  if ($Suite -eq 'payment-webhook-concurrency') { $runnerArgs += @('--mode', 'concurrency') }
  & node (Join-Path $PSScriptRoot $runner) @runnerArgs
  $exitCode = $LASTEXITCODE
} finally {
  $env:C02_LOCAL_POSTGRES_PASSWORD = $savedPassword
  if (Test-Path -LiteralPath $passwordFile) { Remove-Item -LiteralPath $passwordFile }
  $resolvedData = [IO.Path]::GetFullPath($data)
  if (-not $resolvedData.StartsWith($tmpRoot + [IO.Path]::DirectorySeparatorChar) -or
      $resolvedData -ne (Join-Path (Join-Path $tmpRoot $runId) 'cluster')) { throw 'Refusing cleanup outside the exact isolated cluster.' }
  if (Test-Path -LiteralPath (Join-Path $data 'postmaster.pid')) {
    $pidInfo = Get-Content -LiteralPath (Join-Path $data 'postmaster.pid')
    if ([IO.Path]::GetFullPath($pidInfo[1]) -ne $resolvedData) { throw 'Cluster identity changed; refusing shutdown.' }
    & (Join-Path $PostgresBin 'pg_ctl.exe') -D $data -m fast -w -t 30 stop *> (Join-Path $run 'stop.log')
    if ($LASTEXITCODE -ne 0) { throw 'Isolated server did not stop; data retained.' }
  }
  if (Test-Path -LiteralPath (Join-Path $data 'postmaster.pid')) { throw 'Server still owns cluster; data retained.' }
  $cleanup.stopped = $true
  if (Test-Path -LiteralPath $data) {
    foreach ($directory in @($root, (Join-Path $root 'tmp'), $tmpRoot, $run)) {
      if ((Get-Item -LiteralPath $directory).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Run directory changed; data retained.' }
    }
    if ((Get-Item -LiteralPath $data).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Refusing to remove a linked cluster.' }
    Remove-Item -LiteralPath $resolvedData -Recurse -Force
  }
  $cleanup.removed = -not (Test-Path -LiteralPath $data)
  New-Item -ItemType Directory -Path ([IO.Path]::GetDirectoryName($outputPath)) -Force | Out-Null
  [IO.File]::WriteAllText($outputPath + '.cleanup.json', ($cleanup | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
  Pop-Location
}
exit $exitCode
