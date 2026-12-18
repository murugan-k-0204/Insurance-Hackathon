Write-Host "=== Launching ClauseCraft — Agentic Insurance Product Configurator ===" -ForegroundColor Cyan

$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Pick up tools installed after this terminal was opened (uv in ~\.local\bin, Node.js in %LOCALAPPDATA%\Programs\nodejs)
$env:Path = @($env:Path, [Environment]::GetEnvironmentVariable('Path', 'User'), [Environment]::GetEnvironmentVariable('Path', 'Machine')) -join ';'

Write-Host "[1/4] Ensuring PostgreSQL 16 cluster on 127.0.0.1:5432 ..." -ForegroundColor Yellow
Push-Location "$root\backend"
uv run python -c "from app.database import ensure_postgres_running; print('PostgreSQL ready:', ensure_postgres_running())"
Pop-Location

Write-Host "[2/4] Starting ClauseCraft API on http://127.0.0.1:8000 ..." -ForegroundColor Yellow
Start-Process pwsh -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload --reload-dir app"

Write-Host "[3/4] Starting Channel Gateway (deployed adapters) on http://127.0.0.1:8100 ..." -ForegroundColor Yellow
Start-Process pwsh -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; uv run uvicorn app.channel_adapter.gateway_app:app --host 127.0.0.1 --port 8100"

Write-Host "[4/4] Starting ClauseCraft Workbench on http://localhost:3000 ..." -ForegroundColor Yellow
Start-Process pwsh -ArgumentList "-NoExit", "-Command", "Set-Location '$root\frontend'; npm run dev"

Write-Host "All services launched. Open http://localhost:3000" -ForegroundColor Green
