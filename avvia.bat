@echo off
cd /d "%~dp0"
title Neo (non chiudere questa finestra)
if not exist ".venv\Scripts\python.exe" (
  echo Prima esegui installa.bat
  pause & exit /b 1
)
".venv\Scripts\python.exe" -m app.main
pause
