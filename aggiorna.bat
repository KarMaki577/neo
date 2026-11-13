@echo off
rem Aggiorna Neo da GitHub e lo riavvia. Usato anche dal pulsante "Aggiorna" della dashboard.
cd /d "%~dp0"
title Aggiornamento Neo
echo [..] Spengo Neo...
if exist "data\server.pid" (
  set /p PID=<"data\server.pid"
  call taskkill /PID %%PID%% /T /F >nul 2>nul
  del "data\server.pid" >nul 2>nul
)
timeout /t 2 >nul
echo [..] Scarico gli aggiornamenti da GitHub...
git pull --no-rebase --no-edit --autostash
if errorlevel 1 (
  echo [!!] Aggiornamento non riuscito: copia questo messaggio e incollalo a Claude.
  if /i not "%1"=="silenzioso" pause
  start "" wscript "%~dp0avvia-silenzioso.vbs" nobrowser
  exit /b 1
)
echo [..] Aggiorno le librerie...
".venv\Scripts\python.exe" -m pip install -q -r requirements.txt
echo [ok] Riavvio Neo...
start "" wscript "%~dp0avvia-silenzioso.vbs" nobrowser
if /i not "%1"=="silenzioso" timeout /t 3 >nul
