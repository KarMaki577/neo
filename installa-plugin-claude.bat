@echo off
rem Installa (o aggiorna) i plugin di Claude Code usati con Neo e verifica che tutto funzioni.
cd /d "%~dp0"
title Plugin di Claude Code per Neo
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installa-plugin-claude.ps1" %*
echo.
pause
