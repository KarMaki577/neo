"""Estensioni di Claude Code dentro Neo.

I plugin sono installati in Claude Code per tutti (installa-plugin-claude.bat). Qui si decide quali usa
anche il cervello di Neo: le scelte diventano un file di impostazioni passato a `claude -p --settings`,
quindi non cambiano Claude Code quando lo usi da solo.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import socket
from pathlib import Path
from typing import Any

from .config import Config

# id -> come appare nelle impostazioni di Neo
OPZIONI: list[dict[str, Any]] = [
    {
        "id": "agent_reach", "nome": "Agent Reach: ricerca sui social",
        "desc": "Neo legge e cerca su Instagram, TikTok, Reddit, YouTube, X e GitHub per la ricerca di mercato e i competitor.",
        "plugin": ["agent-reach@neo-kit"], "cli": "agent-reach", "default": True,
        "strumenti": ["Bash(agent-reach *)", "PowerShell(agent-reach *)"],
    },
    {
        "id": "kit_landing", "nome": "Kit landing animate: GSAP, Lenis, React Bits",
        "desc": "Quando Neo costruisce landing e pagine di vendita usa animazioni fatte bene (scroll morbido, testi e sfondi animati).",
        "plugin": ["gsap-skills@gsap-skills", "lenis@neo-kit", "react-bits@neo-kit"], "default": True,
    },
    {
        "id": "memoria", "nome": "Memoria tra le sessioni (claude-mem)",
        "desc": "Ogni nuova conversazione riparte da quello che è successo nelle precedenti. Usa un po' del piano per riassumere.",
        "plugin": ["claude-mem@thedotmack"], "default": True,
    },
    {
        "id": "superpowers", "nome": "Metodo Superpowers",
        "desc": "Piani, verifiche e debug rigorosi: utile quando Neo lavora su siti, funnel o automazioni tecniche.",
        "plugin": ["superpowers@claude-plugins-official"], "default": True,
    },
    {
        "id": "gateway", "nome": "Modelli gratuiti: FreeLLMAPI e OmniRoute",
        "desc": "Neo può affidare compiti secondari (traduzioni, bozze, riassunti) a modelli gratuiti tramite i loro server MCP.",
        "plugin": ["freellmapi@neo-kit", "omniroute@neo-kit"], "default": True,
    },
]
# nessun plugin è escluso da Neo: tutto ciò che è attivo in Claude Code è attivo anche qui
SEMPRE_SPENTI_IN_NEO: list[str] = []
# usati da Neo sempre (il pulsante Strix e la lettura dei report; consigli di automazione)
SEMPRE_ACCESI_IN_NEO = ["strix@neo-kit", "claude-code-setup@claude-plugins-official"]

TUTTI_I_PLUGIN = sorted({p for o in OPZIONI for p in o["plugin"]} | set(SEMPRE_SPENTI_IN_NEO) | set(SEMPRE_ACCESI_IN_NEO))


def claude_dir() -> Path:
    return Path(os.environ.get("CLAUDE_CONFIG_DIR") or (Path.home() / ".claude"))


def installed_plugins() -> dict[str, str]:
    """Plugin installati in Claude Code (id -> versione), letti dal suo registro."""
    try:
        data = json.loads((claude_dir() / "plugins" / "installed_plugins.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}
    out: dict[str, str] = {}
    for pid, entries in (data.get("plugins") or {}).items():
        if isinstance(entries, list) and entries:
            out[pid] = str(entries[0].get("version") or "")
        elif isinstance(entries, dict):
            out[pid] = str(entries.get("version") or "")
    return out


def find_cli(name: str) -> str | None:
    found = shutil.which(name)
    if found:
        return found
    home = Path.home()
    for cand in (home / ".local" / "bin" / f"{name}.exe", home / ".local" / "bin" / name,
                 home / "AppData" / "Roaming" / "npm" / f"{name}.cmd", home / "pipx" / "venvs" / name / "Scripts" / f"{name}.exe",
                 Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Docker" / "Docker" / "resources" / "bin" / f"{name}.exe"):
        if cand.exists():
            return str(cand)
    return None


def port_open(port: int, host: str = "127.0.0.1") -> bool:
    try:
        with socket.create_connection((host, port), timeout=0.4):
            return True
    except OSError:
        return False


def states(prefs: dict) -> dict[str, bool]:
    saved = prefs.get("estensioni") or {}
    return {o["id"]: bool(saved.get(o["id"], o["default"])) for o in OPZIONI}


def settings_payload(st: dict[str, bool]) -> dict:
    enabled: dict[str, bool] = {p: False for p in SEMPRE_SPENTI_IN_NEO}
    enabled.update({p: True for p in SEMPRE_ACCESI_IN_NEO})
    for o in OPZIONI:
        for p in o["plugin"]:
            enabled[p] = bool(st.get(o["id"]))
    return {"enabledPlugins": enabled}


def extra_tools(st: dict[str, bool]) -> list[str]:
    out: list[str] = []
    for o in OPZIONI:
        if st.get(o["id"]):
            out += o.get("strumenti", [])
    return out


def write_settings(cfg: Config, st: dict[str, bool]) -> Path:
    path = cfg.data_dir / "claude-settings-neo.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(settings_payload(st), indent=2), encoding="utf-8")
    return path


def status(cfg: Config, prefs: dict) -> dict:
    inst = installed_plugins()
    st = states(prefs)
    opzioni = []
    for o in OPZIONI:
        mancanti = [p for p in o["plugin"] if p not in inst]
        voce = {k: o[k] for k in ("id", "nome", "desc")}
        voce.update(attiva=st[o["id"]], installata=not mancanti, mancanti=mancanti)
        if o.get("cli"):
            voce["cli"] = bool(find_cli(o["cli"]))
        opzioni.append(voce)
    report = None
    try:
        report = json.loads((cfg.data_dir / "verifica-plugin.json").read_text(encoding="utf-8-sig"))
    except (OSError, json.JSONDecodeError):
        pass
    return {
        "opzioni": opzioni,
        "plugin": [{"id": p, "installato": p in inst, "versione": inst.get(p, "")} for p in TUTTI_I_PLUGIN],
        "installer": (cfg.root / "installa-plugin-claude.bat").exists(),
        "ultima_verifica": report,
    }


# ------------------------------------------------------------------ file .env (segreti, solo sul PC)
_KEY_RE = re.compile(r"^[A-Z][A-Z0-9_]{1,60}$")


def env_read(path: Path) -> dict[str, str]:
    out: dict[str, str] = {}
    try:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                out[k.strip()] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return out


def env_write(path: Path, key: str, value: str) -> None:
    """Imposta KEY=valore nel file .env senza toccare il resto."""
    if not _KEY_RE.match(key):
        raise ValueError("Nome variabile non valido")
    value = value.replace("\r", "").replace("\n", "").strip()
    lines = []
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except OSError:
        pass
    done = False
    for i, line in enumerate(lines):
        if line.split("=", 1)[0].strip() == key and not line.strip().startswith("#"):
            lines[i] = f"{key}={value}"
            done = True
    if not done:
        lines.append(f"{key}={value}")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def set_user_env(key: str, value: str) -> bool:
    """Imposta una variabile d'ambiente dell'utente Windows (la vedono i nuovi programmi, Claude Code compreso)."""
    if not _KEY_RE.match(key):
        raise ValueError("Nome variabile non valido")
    os.environ[key] = value
    if os.name != "nt":
        return False
    import subprocess
    try:
        r = subprocess.run(["setx", key, value], capture_output=True, timeout=20,
                           creationflags=subprocess.CREATE_NO_WINDOW)  # type: ignore[attr-defined]
        return r.returncode == 0
    except (OSError, subprocess.SubprocessError):
        return False
