@echo off
cd /d "%~dp0"
set "TARGET=%~dp0avvia-silenzioso.vbs"
set "LINK=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\Neo.lnk"
if exist "%LINK%" (
  del "%LINK%"
  echo Avvio automatico DISATTIVATO.
) else (
  powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut('%LINK%'); $s.TargetPath='%TARGET%'; $s.WorkingDirectory='%~dp0'; $s.Save()"
  echo Avvio automatico ATTIVATO: l'assistente partira' da solo all'accensione del PC.
  echo Rilancia questo file per disattivarlo.
)
pause
