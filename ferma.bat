@echo off
cd /d "%~dp0"
if not exist "data\server.pid" (
  echo L'assistente non risulta acceso.
  timeout /t 3 >nul & exit /b 0
)
set /p PID=<"data\server.pid"
taskkill /PID %PID% /T /F >nul 2>nul && echo Assistente spento. || echo Processo non trovato ^(forse era gia' spento^).
del "data\server.pid" >nul 2>nul
timeout /t 3 >nul
