' Avvia l'assistente senza finestre: resta acceso anche se chiudi il terminale.
' Per spegnerlo usa ferma.bat
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
base = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = base
py = base & "\.venv\Scripts\pythonw.exe"
If Not fso.FileExists(py) Then
  MsgBox "Prima esegui installa.bat", 48, "Neo"
  WScript.Quit 1
End If
sh.Run """" & py & """ -m app.main", 0, False
