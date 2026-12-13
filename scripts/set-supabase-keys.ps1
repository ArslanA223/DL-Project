# Writes your Supabase keys into frontend/.env and gateway/.env (both gitignored).
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File "<repo>\scripts\set-supabase-keys.ps1"
$root = Split-Path -Parent $PSScriptRoot

function Set-EnvValue($file, $name, $value) {
    $path = Join-Path $root $file
    if (-not (Test-Path $path)) { Copy-Item "$path.example" $path }
    $lines = Get-Content $path
    if ($lines -match "^$name=") { $lines = $lines -replace "^$name=.*", "$name=$value" }
    else { $lines += "$name=$value" }
    [IO.File]::WriteAllLines($path, $lines)
}

function Read-Key($prompt, $prefix) {
    while ($true) {
        $v = (Read-Host $prompt).Trim().Trim('"', "'")
        if ($v.StartsWith($prefix) -or $v.StartsWith('eyJ')) { return $v }
        Write-Host "  That doesn't look right (should start with $prefix). Try again." -ForegroundColor Yellow
    }
}

Write-Host "Supabase > Project Settings > API Keys: use the copy icon next to each key, then right-click here to paste."
$pub = Read-Key "Paste the PUBLISHABLE key (sb_publishable_...)" 'sb_publishable_'
$sec = Read-Key "Paste the SECRET key (sb_secret_...)" 'sb_secret_'

Set-EnvValue 'frontend\.env' 'VITE_SUPABASE_PUBLISHABLE_KEY' $pub
Set-EnvValue 'gateway\.env' 'SUPABASE_SECRET_KEY' $sec
Write-Host "Saved: frontend\.env (publishable) and gateway\.env (secret). You can close this window." -ForegroundColor Green
