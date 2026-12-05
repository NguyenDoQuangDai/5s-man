param([int]$Port=8092,[string]$IndexDirectory='', [switch]$WithCir)
$ErrorActionPreference='Stop'
$ai=$PSScriptRoot
$logs=Join-Path $ai 'artifacts/logs'

if ($WithCir) {
    if ($IndexDirectory) { throw 'Use the configured serving selection when starting both AI services.' }
    $selectionFile = Join-Path $ai 'configs/admin-serving.json'
    if (!(Test-Path -LiteralPath $selectionFile)) {
        $selectionFile = Join-Path $ai 'configs/serving.json'
    }
    $selected = Get-Content -LiteralPath $selectionFile -Raw | ConvertFrom-Json
    $cirVersion = $selected.cirVersion
    if (!$cirVersion) {
        $baseline = Join-Path $ai 'artifacts/outfit-cir/catalog-1682/manifest.json'
        $cirVersion = (Get-FileHash -LiteralPath $baseline -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    $services = @(
        @{ Name = 'MODA'; Port = $Port; Version = $selected.indexVersion
           ErrorLog = Join-Path $logs "moda-$Port-error.log" },
        @{ Name = 'CIR'; Port = 8093; Version = $cirVersion
           ErrorLog = Join-Path $ai 'artifacts/outfit-cir/cir-8093-error.log' }
    )

    function Get-ReadyService($Service) {
        $address = "http://127.0.0.1:$($Service.Port)/health/ready"
        try { $health = Invoke-RestMethod -Uri $address -TimeoutSec 2 }
        catch { return $false }
        if ($health.ready -ne $true) { return $false }
        if (!$Service.Version -or $health.indexVersion -ne $Service.Version) {
            throw "$($Service.Name) on port $($Service.Port) is serving a different index. Check $($Service.ErrorLog)"
        }
        return $true
    }

    $waiting = @()
    foreach ($service in $services) {
        if (Get-ReadyService $service) {
            Write-Output "Reusing $($service.Name) on port $($service.Port)"
            continue
        }
        $client = [Net.Sockets.TcpClient]::new()
        try { $client.Connect('127.0.0.1', [int]$service.Port) }
        catch [Net.Sockets.SocketException] { }
        finally {
            $occupied = $client.Connected
            $client.Dispose()
        }
        if (!$occupied) {
            if ($service.Name -eq 'MODA') {
                & $PSCommandPath -Port $Port
            } else {
                $cir = Join-Path $ai 'start-outfit-cir.ps1'
                if ($env:CIR_CALIBRATION_FILE) { & $cir -CalibrationFile $env:CIR_CALIBRATION_FILE }
                else { & $cir -UncalibratedLocalPreview }
            }
        }
        $waiting += $service
    }
    $deadline = [DateTime]::UtcNow.AddMinutes(2)
    foreach ($service in $waiting) {
        while (!(Get-ReadyService $service)) {
            if ([DateTime]::UtcNow -ge $deadline) {
                throw "$($service.Name) on port $($service.Port) did not become ready. Check $($service.ErrorLog)"
            }
            Start-Sleep -Seconds 1
        }
        Write-Output "$($service.Name) is ready on port $($service.Port)"
    }
    return
}

New-Item -ItemType Directory -Force $logs | Out-Null
$selection=Join-Path $ai 'configs/serving.json'
if($IndexDirectory){$index=(Resolve-Path -LiteralPath $IndexDirectory).Path}
else{
 $selected=Get-Content -LiteralPath $selection -Raw | ConvertFrom-Json
 $index=Join-Path $ai $selected.indexDirectory
 $hash=(Get-FileHash -LiteralPath (Join-Path $index 'manifest.json') -Algorithm SHA256).Hash.ToLowerInvariant()
 if($hash -ne $selected.indexVersion){throw 'Selected index checksum mismatch'}
}
if(!(Test-Path (Join-Path $index 'manifest.json'))){throw 'Candidate index is not complete'}
if(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue){throw "Port $Port already in use"}
$oldIndex=$env:MODA_INDEX_DIR;$oldDevice=$env:MODA_DEVICE
try {
 $env:MODA_INDEX_DIR=$index;$env:MODA_DEVICE='cuda'
 $process=Start-Process (Join-Path $ai '.venv/Scripts/python.exe') -ArgumentList @('-m','uvicorn','fashion_ai.api:app','--app-dir',('"'+(Join-Path $ai 'src')+'"'),'--host','127.0.0.1','--port',"$Port",'--limit-concurrency','8') -WorkingDirectory $ai -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logs "moda-$Port.log") -RedirectStandardError (Join-Path $logs "moda-$Port-error.log")
 Write-Output "MODA PID=$($process.Id), port=$Port, index=$index"
} finally {$env:MODA_INDEX_DIR=$oldIndex;$env:MODA_DEVICE=$oldDevice}
