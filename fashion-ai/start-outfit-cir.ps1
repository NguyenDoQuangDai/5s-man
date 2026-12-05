param(
    [int]$Port = 8093,
    [string]$IndexDirectory = '',
    [string]$CalibrationFile = '',
    [switch]$UncalibratedLocalPreview,
    [switch]$Foreground
)

$ErrorActionPreference = 'Stop'
$ai = $PSScriptRoot
if (!$IndexDirectory) { $IndexDirectory = Join-Path $ai 'artifacts/outfit-cir/catalog-1682' }
$index = (Resolve-Path -LiteralPath $IndexDirectory).Path
if (!(Test-Path -LiteralPath (Join-Path $index 'manifest.json'))) { throw 'CIR index is incomplete' }
if (!$CalibrationFile -and !$UncalibratedLocalPreview) {
    throw 'Specify -CalibrationFile or opt in to -UncalibratedLocalPreview for the local demo'
}
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    throw "Port $Port already in use"
}

$previous = @{}
$settings = @{
    CIR_INDEX_DIR = $index
    CIR_DEVICE = 'cpu'
    CIR_CALIBRATION_FILE = $(if ($CalibrationFile) { (Resolve-Path -LiteralPath $CalibrationFile).Path })
    CIR_UNCALIBRATED_LOCAL_PREVIEW = $(if ($UncalibratedLocalPreview) { '1' } else { '0' })
}
try {
    foreach ($entry in $settings.GetEnumerator()) {
        $previous[$entry.Key] = [Environment]::GetEnvironmentVariable($entry.Key, 'Process')
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
    }
    if ($Foreground) {
        Push-Location $ai
        try {
            & .\.venv\Scripts\python.exe -B -m uvicorn fashion_ai.outfit_cir:app --app-dir src --host 127.0.0.1 --port $Port --limit-concurrency 8
            if ($LASTEXITCODE) { throw "CIR exited with code $LASTEXITCODE" }
        } finally {
            Pop-Location
        }
        return
    }
    $process = Start-Process (Join-Path $ai '.venv/Scripts/python.exe') -ArgumentList @(
        '-B', '-m', 'uvicorn', 'fashion_ai.outfit_cir:app', '--app-dir', ('"' + (Join-Path $ai 'src') + '"'),
        '--host', '127.0.0.1', '--port', "$Port", '--limit-concurrency', '8'
    ) -WorkingDirectory $ai -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path (Split-Path $index -Parent) "cir-$Port.log") `
        -RedirectStandardError (Join-Path (Split-Path $index -Parent) "cir-$Port-error.log")
    Write-Output "CIR PID=$($process.Id), port=$Port"
} finally {
    foreach ($entry in $previous.GetEnumerator()) {
        [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
    }
}
