@echo off
setlocal
cd /d "%~dp0"
title Installazione Neo
echo ============================================================
echo   INSTALLAZIONE NEO
echo ============================================================
echo.

rem --- 1. Python ---------------------------------------------------
set "PY="
where py >nul 2>nul && set "PY=py -3"
if not defined PY ( where python >nul 2>nul && set "PY=python" )
if not defined PY (
  echo [!!] Python non trovato. Installalo da https://www.python.org/downloads/
  echo      ^(spunta "Add python.exe to PATH" durante l'installazione^) e rilancia questo file.
  pause & exit /b 1
)
%PY% -c "import sys; sys.exit(0 if sys.version_info >= (3,10) else 1)"
if errorlevel 1 (
  echo [!!] Serve Python 3.10 o piu' recente. Versione attuale:
  %PY% --version
  pause & exit /b 1
)
echo [ok] Python trovato:
%PY% --version

rem --- 2. Ambiente virtuale e librerie ----------------------------
if not exist ".venv\Scripts\python.exe" (
  echo [..] Creo l'ambiente Python...
  %PY% -m venv .venv || ( echo [!!] Impossibile creare .venv & pause & exit /b 1 )
)
echo [..] Installo le librerie ^(qualche minuto la prima volta^)...
".venv\Scripts\python.exe" -m pip install --upgrade pip >nul
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
  echo [!!] Installazione librerie non riuscita. Copia l'errore qui sopra e incollalo a Claude.
  pause & exit /b 1
)
echo [ok] Librerie installate

rem --- 3. Modelli vocali -------------------------------------------
echo [..] Scarico i modelli vocali offline ^(una volta sola^)...
".venv\Scripts\python.exe" scripts\scarica_modelli.py

rem --- 4. File .env -------------------------------------------------
if not exist ".env" copy ".env.example" ".env" >nul && echo [ok] Creato il file .env

rem --- 5. Claude Code -----------------------------------------------
where claude >nul 2>nul
if errorlevel 1 (
  if exist "%USERPROFILE%\.local\bin\claude.exe" (
    echo [ok] Claude Code trovato in %USERPROFILE%\.local\bin
  ) else (
    echo [!!] Claude Code non trovato. Installalo in PowerShell con:
    echo      irm https://claude.ai/install.ps1 ^| iex
    echo      poi apri PowerShell, scrivi claude e fai il login una volta.
  )
) else (
  echo [ok] Claude Code trovato
)

rem --- 6. Icona sul desktop ------------------------------------------
".venv\Scripts\python.exe" -c "from app.desktop import create_shortcuts; create_shortcuts()" && echo [ok] Icona Neo sul desktop

rem --- 7. Test rapidi ------------------------------------------------
".venv\Scripts\python.exe" -m pytest -q tests
echo.
echo ============================================================
echo   FATTO. Apri Neo dall'icona sul desktop, oppure con avvia.bat ^(con finestra^) o
echo   avvia-silenzioso.vbs ^(senza finestra, resta acceso^).
echo   Per farlo partire all'accensione del PC: avvio-automatico.bat
echo ============================================================
pause
