@echo off
REM SafeSite AI: start the laptop services (AI service, gateway, frontend dev server).
REM Ollama must be running too (it normally starts with Windows; otherwise run "ollama serve").
setlocal
set "ROOT=%~dp0"

if not exist "%ROOT%ai-service\venv\Scripts\python.exe" (
  echo [!] Not set up yet: double-click setup.bat first.
  pause
  exit /b 1
)
if not exist "%ROOT%gateway\node_modules" (
  echo Installing gateway packages...
  pushd "%ROOT%gateway" && call npm install && popd
)
if not exist "%ROOT%frontend\node_modules" (
  echo Installing frontend packages...
  pushd "%ROOT%frontend" && call npm install && popd
)
if not exist "%ROOT%gateway\.env" echo [!] gateway\.env is missing: run setup.bat.
if not exist "%ROOT%frontend\.env" echo [!] frontend\.env is missing: run setup.bat.

REM Start Ollama in the background if it is not already running
powershell -NoProfile -Command "try { Invoke-RestMethod http://127.0.0.1:11434/api/tags -TimeoutSec 2 | Out-Null } catch { $o = (Get-Command ollama -ErrorAction SilentlyContinue).Source; if (-not $o) { $o = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe' }; if (Test-Path $o) { Start-Process $o serve -WindowStyle Hidden } else { Write-Host '[!] Ollama not installed: reports and chat will be offline.' } }"

start "SafeSite AI service :8000" cmd /k "cd /d "%ROOT%ai-service" && venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
start "SafeSite gateway :3001" cmd /k "cd /d "%ROOT%gateway" && npm start"
start "SafeSite frontend :5173" cmd /k "cd /d "%ROOT%frontend" && npm run dev"

echo.
echo Started 3 windows. Open http://localhost:5173 (local mode) or your Vercel URL.
echo The AI service takes ~10-20 s to load the models.
endlocal
