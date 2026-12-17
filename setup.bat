@echo off
REM SafeSite AI: one-time setup. Double-click this file.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
echo.
pause
