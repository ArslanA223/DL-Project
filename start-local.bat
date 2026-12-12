@echo off
REM SafeSite AI: start the laptop services (AI service, gateway, frontend dev server).
REM Ollama must be running too (it normally starts with Windows; otherwise run "ollama serve").
setlocal
set "ROOT=%~dp0"

if not exist "%ROOT%ai-service\venv\Scripts\python.exe" (
  echo [!] ai-service\venv not found. See docs\DEPLOYMENT.md step 3 to create it.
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
if not exist "%ROOT%gateway\.env" echo [!] gateway\.env is missing: copy gateway\.env.example and fill it in.
if not exist "%ROOT%frontend\.env" echo [!] frontend\.env is missing: copy frontend\.env.example and fill it in.

start "SafeSite AI service :8000" cmd /k "cd /d "%ROOT%ai-service" && venv\Scripts\python -m uvicorn app.main:app --host 127.0.0.1 --port 8000"
start "SafeSite gateway :3001" cmd /k "cd /d "%ROOT%gateway" && npm start"
start "SafeSite frontend :5173" cmd /k "cd /d "%ROOT%frontend" && npm run dev"

echo.
echo Started 3 windows. Open http://localhost:5173 (local mode) or your Vercel URL.
echo The AI service takes ~10-20 s to load the models.
endlocal
