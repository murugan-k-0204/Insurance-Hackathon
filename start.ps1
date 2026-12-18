<#
.SYNOPSIS
  Starts ClauseCraft: PostgreSQL, the FastAPI backend (:8000) and the Next.js frontend (:3000).

.EXAMPLE
  .\start.ps1                 # start backend + frontend, open the browser
  .\start.ps1 -NoBrowser      # do not open the browser
  .\start.ps1 -Stop           # stop everything started on 3000 / 8000 / 8100

  If scripts are blocked:  powershell -ExecutionPolicy Bypass -File .\start.ps1
#>
param(
    [switch]$NoBrowser,
    [switch]$Stop
)

$ErrorActionPreference = "Stop"
$root     = Split-Path -Parent $MyInvocation.MyCommand.Path
$backend  = Join-Path $root "backend"
$frontend = Join-Path $root "frontend"
$ports    = @{ Backend = 8000; Frontend = 3000; Gateway = 8100 }

# Pick up uv / Node.js even if they were installed after this terminal opened
$env:Path = @(
    "$env:USERPROFILE\.local\bin",
    "$env:LOCALAPPDATA\Programs\nodejs",
    $env:Path,
    [Environment]::GetEnvironmentVariable("Path", "User"),
    [Environment]::GetEnvironmentVariable("Path", "Machine")
) -join ";"

function Get-PortOwner([int]$port) {
    Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1 -ExpandProperty OwningProcess
}

function Wait-Http([string]$url, [int]$timeoutSec) {
    $deadline = (Get-Date).AddSeconds($timeoutSec)
    while ((Get-Date) -lt $deadline) {
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 3 | Out-Null
            return $true
        } catch { Start-Sleep -Milliseconds 800 }
    }
    return $false
}

# ---------------------------------------------------------------- stop mode
if ($Stop) {
    Write-Host "Stopping ClauseCraft services..." -ForegroundColor Yellow
    foreach ($name in $ports.Keys) {
        $procId = Get-PortOwner $ports[$name]
        if ($procId) {
            # /T kills the whole tree (uvicorn reloader + worker, npm + next)
            taskkill /PID $procId /T /F | Out-Null
            Write-Host ("  {0,-9} :{1} stopped (PID {2})" -f $name, $ports[$name], $procId) -ForegroundColor Green
        } else {
            Write-Host ("  {0,-9} :{1} not running" -f $name, $ports[$name]) -ForegroundColor DarkGray
        }
    }
    exit 0
}

Write-Host ""
Write-Host "=== ClauseCraft - Agentic Insurance Product Configurator ===" -ForegroundColor Cyan

# ---------------------------------------------------------------- prerequisites
foreach ($tool in @("uv", "node", "npm")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        Write-Host "Missing '$tool'. Install it first (see README.md)." -ForegroundColor Red
        exit 1
    }
}
$shell = if (Get-Command pwsh -ErrorAction SilentlyContinue) { "pwsh" } else { "powershell" }

# ---------------------------------------------------------------- dependencies
if (-not (Test-Path (Join-Path $backend ".venv"))) {
    Write-Host "[setup] Installing backend dependencies (uv sync)..." -ForegroundColor Yellow
    Push-Location $backend; uv sync; Pop-Location
}
if (-not (Test-Path (Join-Path $frontend "node_modules"))) {
    Write-Host "[setup] Installing frontend dependencies (npm install)..." -ForegroundColor Yellow
    Push-Location $frontend; npm install; Pop-Location
}

# ---------------------------------------------------------------- backend
Write-Host "[1/2] Backend  -> http://127.0.0.1:$($ports.Backend)" -ForegroundColor Yellow
if (Get-PortOwner $ports.Backend) {
    Write-Host "      already running, skipping" -ForegroundColor DarkGray
} else {
    # PostgreSQL 16 is started automatically by the API's startup hook
    $cmd = "`$host.UI.RawUI.WindowTitle='ClauseCraft Backend :$($ports.Backend)'; " +
           "Set-Location '$backend'; " +
           "uv run uvicorn app.main:app --host 127.0.0.1 --port $($ports.Backend) --reload --reload-dir app"
    Start-Process $shell -ArgumentList "-NoExit", "-Command", $cmd | Out-Null
}

# ---------------------------------------------------------------- frontend
Write-Host "[2/2] Frontend -> http://localhost:$($ports.Frontend)" -ForegroundColor Yellow
if (Get-PortOwner $ports.Frontend) {
    Write-Host "      already running, skipping" -ForegroundColor DarkGray
} else {
    $cmd = "`$host.UI.RawUI.WindowTitle='ClauseCraft Frontend :$($ports.Frontend)'; " +
           "Set-Location '$frontend'; npm run dev"
    Start-Process $shell -ArgumentList "-NoExit", "-Command", $cmd | Out-Null
}

# ---------------------------------------------------------------- health check
Write-Host ""
Write-Host "Waiting for services..." -ForegroundColor DarkGray
$apiOk = Wait-Http "http://127.0.0.1:$($ports.Backend)/api/adapter/config" 120
$webOk = Wait-Http "http://localhost:$($ports.Frontend)" 120

$okColor = @{ $true = "Green"; $false = "Red" }
Write-Host ("  Backend   {0}" -f $(if ($apiOk) { "UP   http://127.0.0.1:$($ports.Backend)/docs" } else { "NOT READY - check the backend window" })) -ForegroundColor $okColor[$apiOk]
Write-Host ("  Frontend  {0}" -f $(if ($webOk) { "UP   http://localhost:$($ports.Frontend)" } else { "NOT READY - check the frontend window" })) -ForegroundColor $okColor[$webOk]
Write-Host "  Channel Gateway :$($ports.Gateway) starts automatically when the Deployment Agent deploys an adapter." -ForegroundColor DarkGray
Write-Host "  Stop everything with: .\start.ps1 -Stop" -ForegroundColor DarkGray

if ($webOk -and -not $NoBrowser) { Start-Process "http://localhost:$($ports.Frontend)" }
