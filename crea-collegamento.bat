@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" ( echo Prima esegui installa.bat & pause & exit /b 1 )
".venv\Scripts\python.exe" -c "from app.desktop import create_shortcuts; r=create_shortcuts(); print('Fatto: trovi Neo sul desktop e nel menu Start.' if r else 'Icona non creata.')"
pause
