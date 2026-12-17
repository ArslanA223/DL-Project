# SafeSite AI: one-time setup on a fresh Windows machine (fresh clone or GitHub ZIP).
# Run by double-clicking setup.bat, or:
#   powershell -ExecutionPolicy Bypass -File setup.ps1
# Safe to run again: finished steps are skipped.
# Options: -Cpu (force CPU-only PyTorch), -SkipOllama, -SkipKeys

param([switch]$Cpu, [switch]$SkipOllama, [switch]$SkipKeys)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$ai = Join-Path $root 'ai-service'
$venvPy = Join-Path $ai 'venv\Scripts\python.exe'
$DefaultSupabaseUrl = 'https://nlavweupmoumejzlwmgb.supabase.co'
$DefaultVercelUrl = 'https://dl-project-puce.vercel.app'

function Step($msg) { Write-Host ""; Write-Host "==> $msg" -ForegroundColor Cyan }
function Ok($msg) { Write-Host "    $msg" -ForegroundColor Green }
function Warn($msg) { Write-Host "    $msg" -ForegroundColor Yellow }
function Fail($msg) { Write-Host ""; Write-Host "SETUP STOPPED: $msg" -ForegroundColor Red; exit 1 }
function Has($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Ask-YesNo($q) { (Read-Host "$q [Y/n]").Trim() -notmatch '^(n|no)$' }
function Refresh-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Run($exe, [string[]]$argv) {
    & $exe @argv
    if ($LASTEXITCODE -ne 0) { Fail "'$exe $($argv -join ' ')' failed (exit code $LASTEXITCODE)." }
}
function Winget-Install($id, $what) {
    if (-not (Has 'winget')) { Fail "$what is missing and winget is not available. Install $what manually, then run setup again." }
    if (-not (Ask-YesNo "    $what is missing. Install it now with winget?")) { Fail "$what is required." }
    & winget install --id $id -e --accept-source-agreements --accept-package-agreements
    Refresh-Path
}

# ---------------------------------------------------------------- 1. Python 3.10
Step 'Checking Python 3.10'
function Find-Python310 {
    if (Has 'py') {
        & py -3.10 -c "import sys" 2>$null
        if ($LASTEXITCODE -eq 0) { return @('py', '-3.10') }
    }
    foreach ($p in @("$env:LOCALAPPDATA\Programs\Python\Python310\python.exe", "$env:ProgramFiles\Python310\python.exe")) {
        if (Test-Path $p) { return @($p) }
    }
    return $null
}
$py = Find-Python310
if (-not $py) {
    Winget-Install 'Python.Python.3.10' 'Python 3.10'
    $py = Find-Python310
    if (-not $py) { Fail 'Python 3.10 still not found. Close this window, open a new one and run setup again.' }
}
Ok "Found: $($py -join ' ')"

# ---------------------------------------------------------------- 2. Node.js
Step 'Checking Node.js (20 or newer)'
$nodeOk = $false
if (Has 'node') { $nodeOk = ([int]((& node --version).TrimStart('v').Split('.')[0]) -ge 20) }
if (-not $nodeOk) {
    Winget-Install 'OpenJS.NodeJS.LTS' 'Node.js LTS'
    if (-not (Has 'node')) { Fail 'Node.js still not found. Close this window, open a new one and run setup again.' }
}
Ok "Found: node $(& node --version)"

# ---------------------------------------------------------------- 3. Python environment
Step 'Creating the AI service Python environment (first time: several GB of downloads)'
if (-not (Test-Path $venvPy)) {
    $pyExe = $py[0]; $pyArgs = @($py | Select-Object -Skip 1) + @('-m', 'venv', (Join-Path $ai 'venv'))
    Run $pyExe $pyArgs
}
$marker = Join-Path $ai 'venv\.safesite-installed'
if (Test-Path $marker) {
    Ok "Already installed ($((Get-Content $marker) -join ' ')). Delete ai-service\venv to reinstall."
} else {
    $gpu = $false
    if (-not $Cpu -and (Has 'nvidia-smi')) {
        & nvidia-smi -L 2>$null | Out-Null
        $gpu = ($LASTEXITCODE -eq 0)
    }
    Run $venvPy @('-m', 'pip', 'install', '--upgrade', 'pip')
    if ($gpu) {
        Ok 'NVIDIA GPU found: installing CUDA 12.1 PyTorch'
        Run $venvPy @('-m', 'pip', 'install', 'torch==2.5.1', 'torchvision==0.20.1', '--index-url', 'https://download.pytorch.org/whl/cu121')
        Run $venvPy @('-m', 'pip', 'install', '-r', (Join-Path $root 'requirements.txt'))
    } else {
        Warn 'No NVIDIA GPU found: installing CPU-only PyTorch (detection will be slower)'
        Run $venvPy @('-m', 'pip', 'install', 'torch==2.5.1', 'torchvision==0.20.1', '--index-url', 'https://download.pytorch.org/whl/cpu')
        $cpuReq = Join-Path $env:TEMP 'safesite-requirements-cpu.txt'
        (Get-Content (Join-Path $root 'requirements.txt')) -replace '^onnxruntime-gpu==', 'onnxruntime==' | Set-Content -Encoding ascii $cpuReq
        Run $venvPy @('-m', 'pip', 'install', '-r', $cpuReq)
    }
    Run $venvPy @('-c', 'import torch, cv2, ultralytics, insightface, onnxruntime, fastapi; print(''python packages OK'')')
    Set-Content -Encoding ascii $marker $(if ($gpu) { 'gpu' } else { 'cpu' })
}

# ---------------------------------------------------------------- 4. Node packages
foreach ($dir in @('gateway', 'frontend')) {
    Step "Installing $dir packages"
    $full = Join-Path $root $dir
    if (Test-Path (Join-Path $full 'node_modules')) { Ok 'Already installed.'; continue }
    Push-Location $full
    try { Run 'npm.cmd' @('ci', '--no-audit', '--no-fund') } finally { Pop-Location }
}

# ---------------------------------------------------------------- 5. .env files
Step 'Creating .env files'
function Read-EnvFile($path) {
    $map = @{}
    foreach ($l in Get-Content $path) { if ($l -match '^([A-Z_]+)=(.*)$') { $map[$matches[1]] = $matches[2] } }
    return $map
}
function Set-EnvValue($path, $name, $value) {
    $lines = @(Get-Content $path)
    if ($lines -match "^$name=") { $lines = $lines -replace "^$name=.*", "$name=$value" } else { $lines += "$name=$value" }
    [IO.File]::WriteAllLines($path, $lines)
}
foreach ($f in @('ai-service\.env', 'gateway\.env', 'frontend\.env')) {
    $p = Join-Path $root $f
    if (-not (Test-Path $p)) { Copy-Item "$p.example" $p; Ok "Created $f from $f.example" } else { Ok "$f already exists (kept)" }
}
$gwEnv = Join-Path $root 'gateway\.env'
$feEnv = Join-Path $root 'frontend\.env'
$gw = Read-EnvFile $gwEnv
$fe = Read-EnvFile $feEnv
$needUrl = ($gw['SUPABASE_URL'] -match 'your-project-ref') -or ($fe['VITE_SUPABASE_URL'] -match 'your-project-ref')
$needPub = ($fe['VITE_SUPABASE_PUBLISHABLE_KEY'] -match '^(your-|$)')
$needSec = ($gw['SUPABASE_SECRET_KEY'] -match '^(your-|$)')
if ($gw['ALLOWED_ORIGINS'] -match 'your-app') { Set-EnvValue $gwEnv 'ALLOWED_ORIGINS' $DefaultVercelUrl }

if ($SkipKeys) {
    if ($needUrl -or $needPub -or $needSec) { Warn 'Supabase values still missing: run scripts\set-supabase-keys.ps1 later.' }
} else {
    if ($needUrl) {
        $u = (Read-Host "    Supabase Project URL [press Enter for $DefaultSupabaseUrl]").Trim()
        if (-not $u) { $u = $DefaultSupabaseUrl }
        Set-EnvValue $gwEnv 'SUPABASE_URL' $u.TrimEnd('/')
        Set-EnvValue $feEnv 'VITE_SUPABASE_URL' $u.TrimEnd('/')
    }
    if ($needPub -or $needSec) {
        Write-Host '    Supabase > Project Settings > API Keys: copy each key, then right-click here to paste.'
        function Read-Key($prompt, $prefix) {
            while ($true) {
                $v = (Read-Host "    $prompt").Trim().Trim('"', "'")
                if ($v.StartsWith($prefix) -or $v.StartsWith('eyJ')) { return $v }
                Warn "That doesn't look right (should start with $prefix). Try again."
            }
        }
        if ($needPub) { Set-EnvValue $feEnv 'VITE_SUPABASE_PUBLISHABLE_KEY' (Read-Key 'PUBLISHABLE key (sb_publishable_...)' 'sb_publishable_') }
        if ($needSec) { Set-EnvValue $gwEnv 'SUPABASE_SECRET_KEY' (Read-Key 'SECRET key (sb_secret_...)' 'sb_secret_') }
    }
    Ok 'Supabase values saved in gateway\.env and frontend\.env (never committed).'
}

# ---------------------------------------------------------------- 6. Ollama + model
if ($SkipOllama) {
    Step 'Skipping Ollama (reports and chat will show as offline)'
} else {
    Step 'Checking Ollama and the llama3.2:3b model'
    $ollama = (Get-Command ollama -ErrorAction SilentlyContinue).Source
    if (-not $ollama -and (Test-Path "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe")) { $ollama = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe" }
    if (-not $ollama) {
        Winget-Install 'Ollama.Ollama' 'Ollama'
        $ollama = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
        if (-not (Test-Path $ollama)) { Fail 'Ollama still not found. Install it from ollama.com, then run setup again.' }
    }
    $up = $false
    try { Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 3 | Out-Null; $up = $true } catch {}
    if (-not $up) {
        Start-Process -FilePath $ollama -ArgumentList 'serve' -WindowStyle Hidden
        for ($i = 0; $i -lt 20 -and -not $up; $i++) {
            Start-Sleep 1
            try { Invoke-RestMethod 'http://127.0.0.1:11434/api/tags' -TimeoutSec 2 | Out-Null; $up = $true } catch {}
        }
    }
    if (-not $up) { Fail 'Ollama did not start. Open the Ollama app once, then run setup again.' }
    Run $ollama @('pull', 'llama3.2:3b')
    Ok 'llama3.2:3b ready.'
}

# ---------------------------------------------------------------- 7. Face model download (buffalo_l, ~280 MB, once)
Step 'Downloading the face recognition model (first time only)'
Push-Location $ai
try {
    Run $venvPy @('-c', 'from app.faces import FaceEngine; FaceEngine(use_gpu=False); print(''face model OK'')')
} finally { Pop-Location }

Write-Host ""
Write-Host 'Setup finished. Next: double-click start-local.bat, then open http://localhost:5173' -ForegroundColor Green
Write-Host '(Database tables: run supabase\schema.sql once per Supabase project; see docs\DEPLOYMENT.md.)'
