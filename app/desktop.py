"""Neo come un'app: finestra senza barre del browser e icona sul desktop (solo Windows)."""
from __future__ import annotations

import os
import shutil
import subprocess
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICON = "neo-drago-v2.ico"  # cambiando nome all'icona, i collegamenti esistenti si aggiornano da soli
NO_WINDOW = 0x08000000  # CREATE_NO_WINDOW


def _browsers() -> list[str]:
    """Edge e Chrome nei percorsi standard di Windows (Edge c'è su tutti i PC Windows)."""
    cands = []
    for env in ("PROGRAMFILES(X86)", "PROGRAMFILES", "LOCALAPPDATA"):
        base = os.environ.get(env)
        if not base:
            continue
        cands.append(Path(base) / "Microsoft/Edge/Application/msedge.exe")
        cands.append(Path(base) / "Google/Chrome/Application/chrome.exe")
    found = [str(p) for p in cands if p.exists()]
    for name in ("msedge", "chrome"):
        w = shutil.which(name)
        if w:
            found.append(w)
    return found


def open_window(url: str) -> None:
    """Apre Neo in una finestra sua, come un'app. Se non trova Edge/Chrome usa il browser normale."""
    if os.name == "nt":
        for exe in _browsers():
            try:
                subprocess.Popen([exe, f"--app={url}", "--window-size=1500,920"], creationflags=NO_WINDOW)
                return
            except OSError:
                continue
    webbrowser.open(url)


def _ps_quote(s: str) -> str:
    return "'" + s.replace("'", "''") + "'"


def create_shortcuts(root: Path = ROOT, only_existing: bool = False) -> list[str]:
    """Crea 'Neo' sul desktop e nel menu Start (o aggiorna solo quelli che ci sono già). Torna i percorsi."""
    if os.name != "nt":
        return []
    target = os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32", "wscript.exe")
    vbs = root / "avvia-silenzioso.vbs"
    icon = root / "web" / ICON
    script = f"""
$sh = New-Object -ComObject WScript.Shell
$only = {'$true' if only_existing else '$false'}
$out = @()
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs'))) {{
  if (-not (Test-Path $dir)) {{ continue }}
  $p = Join-Path $dir 'Neo.lnk'
  if ($only -and -not (Test-Path $p)) {{ continue }}
  $s = $sh.CreateShortcut($p)
  $s.TargetPath = {_ps_quote(target)}
  $s.Arguments = '"' + {_ps_quote(str(vbs))} + '"'
  $s.WorkingDirectory = {_ps_quote(str(root))}
  $s.IconLocation = {_ps_quote(str(icon))} + ',0'
  $s.Description = 'Neo, il tuo assistente'
  $s.Save()
  $out += $p
}}
$out -join '|'
"""
    r = subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", script],
                       capture_output=True, text=True, timeout=30, creationflags=NO_WINDOW)
    return [p for p in (r.stdout or "").strip().split("|") if p]


def ensure_shortcuts_once(data_dir: Path, root: Path = ROOT) -> None:
    """Prima accensione: crea l'icona (una volta sola: se la cancelli non torna).
    Se l'icona del programma cambia, aggiorna i collegamenti che esistono già."""
    flag = data_dir / "collegamento.ok"
    if os.name != "nt":
        return
    try:
        if not flag.exists():
            done = create_shortcuts(root)
        elif flag.read_text(encoding="utf-8").strip() != ICON:
            create_shortcuts(root, only_existing=True)
            done = True
        else:
            return
        if done:
            flag.parent.mkdir(parents=True, exist_ok=True)
            flag.write_text(ICON, encoding="utf-8")
            # chiede a Windows di ridisegnare le icone
            subprocess.run(["ie4uinit.exe", "-show"], capture_output=True, timeout=15, creationflags=NO_WINDOW)
    except Exception as exc:  # noqa: BLE001 - l'icona è una comodità, Neo parte comunque
        print(f"Icona sul desktop non creata: {exc}")
