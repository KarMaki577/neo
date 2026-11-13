@echo off
rem Installa (o aggiorna) i plugin di Claude Code usati con Neo e verifica che tutto funzioni.
rem  installa-plugin-claude.bat              fa le domande
rem  installa-plugin-claude.bat -Automatico  risponde Si a tutto (le chiavi si mettono in Neo)
rem  installa-plugin-claude.bat -SoloVerifica controlla soltanto
cd /d "%~dp0"
title Plugin di Claude Code per Neo
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0installa-plugin-claude.ps1" %*
echo.
if /i "%1"=="-Automatico" ( timeout /t 60 ) else ( pause )
