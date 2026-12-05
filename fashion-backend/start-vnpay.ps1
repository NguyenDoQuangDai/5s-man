$ErrorActionPreference = 'Stop'

# Spring also reads the ignored backend .env file. Never print or copy its secret here.
if ([string]::IsNullOrWhiteSpace($env:VNPAY_HASH_SECRET)) {
    $env:VNPAY_HASH_SECRET = [Environment]::GetEnvironmentVariable('VNPAY_HASH_SECRET', 'User')
}
$localVnpaySecretPresent = $false
$localBackendEnvPath = Join-Path $PSScriptRoot '.env'
if (Test-Path -LiteralPath $localBackendEnvPath) {
    foreach ($configLine in [System.IO.File]::ReadAllLines($localBackendEnvPath)) {
        if ($configLine -match '^\s*VNPAY_HASH_SECRET\s*=(.*)$') {
            $localVnpaySecretPresent = -not [string]::IsNullOrWhiteSpace($Matches[1])
        }
    }
}
if ([string]::IsNullOrWhiteSpace($env:VNPAY_HASH_SECRET) -and -not $localVnpaySecretPresent) {
    throw 'Set VNPAY_HASH_SECRET in backend .env or the backend environment first. See README.md.'
}
$env:VNPAY_ENABLED = 'true'
Push-Location $PSScriptRoot
try {
    & .\mvnw.cmd spring-boot:run
    if ($LASTEXITCODE -ne 0) { throw 'Backend startup failed.' }
} finally {
    Pop-Location
}
