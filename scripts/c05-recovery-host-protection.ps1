$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$destination = Join-Path $root '.local\state\c05-recovery-runtime\host-protection.json'
$drive = [IO.Path]::GetPathRoot($root).TrimEnd('\')
$report = [ordered]@{
  checkedAt = [DateTime]::UtcNow.ToString('o')
  readOnly = $true
  drive = $drive
  protectionStatus = $null
  conversionStatus = $null
  encryptionPercentage = $null
  error = $null
}
try {
  if ($drive -notmatch '^[A-Z]:$') { throw 'UNSUPPORTED_WORKSPACE_DRIVE' }
  $volume = Get-CimInstance -Namespace 'root\CIMV2\Security\MicrosoftVolumeEncryption' -ClassName Win32_EncryptableVolume -Filter "DriveLetter='$drive'"
  if (-not $volume) { throw 'WORKSPACE_VOLUME_NOT_EXPOSED' }
  $protection = Invoke-CimMethod -InputObject $volume -MethodName GetProtectionStatus
  $conversion = Invoke-CimMethod -InputObject $volume -MethodName GetConversionStatus
  if ($protection.ReturnValue -ne 0 -or $conversion.ReturnValue -ne 0) { throw 'PROTECTION_QUERY_FAILED' }
  $report.protectionStatus = [int]$protection.ProtectionStatus
  $report.conversionStatus = [int]$conversion.ConversionStatus
  $report.encryptionPercentage = [int]$conversion.EncryptionPercentage
} catch {
  $report.error = $_.Exception.GetType().Name
}
[IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
$report | ConvertTo-Json | Set-Content -LiteralPath $destination -Encoding UTF8
