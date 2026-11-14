"""Caricamento della configurazione (config.yaml) con valori predefiniti sicuri."""
from __future__ import annotations

import copy
import os
from pathlib import Path
from typing import Any

import yaml

ROOT = Path(__file__).resolve().parent.parent

DEFAULTS: dict[str, Any] = {
    "assistente": {"nome": "Neo", "utente": ""},
    "server": {"host": "127.0.0.1", "porta": 8765, "apri_browser_all_avvio": True},
    "cervello": {
        "claude_path": "auto",
        "modello": "",
        "modalita_iniziale": "guidato",
        "strumenti_guidato": ["Read", "Write", "Edit", "Glob", "Grep", "WebSearch", "WebFetch", "Skill", "Task", "TodoWrite"],
        "strumenti_autonomo_extra": ["Bash", "PowerShell"],
        "strumenti_vietati": [],
        "cartelle_extra": [],
        "argomenti_extra": [],
        "timeout_minuti": 45,
    },
    "voce": {
        "modello_whisper": "small",
        "lingua": "it",
        "voce_tts": "it-IT-DiegoNeural",
        "velocita_tts": "+0%",
        "leggi_risposte_ad_alta_voce": True,
        "parola_attivazione_attiva": True,
        "varianti_nome": [],
        "modello_vosk": "models/vosk-model-small-it-0.22",
        "silenzio_fine_comando": 1.4,
        "durata_massima_comando": 25,
    },
    "workspace": {"cartella": "workspace", "brief_automatico_mattino": False},
    "memoria": {"attiva": True, "vault": "%USERPROFILE%/Documents/Neo-Memoria"},
    "fasi": [],
}


def _merge(base: dict, extra: dict) -> dict:
    out = copy.deepcopy(base)
    for key, value in (extra or {}).items():
        if isinstance(value, dict) and isinstance(out.get(key), dict):
            out[key] = _merge(out[key], value)
        else:
            out[key] = value
    return out


def expand_path(value: str, root: Path = ROOT) -> Path:
    """Espande %USERPROFILE%, ~ e variabili d'ambiente; i percorsi relativi partono dalla cartella del programma."""
    home = str(Path.home())
    value = value.replace("%USERPROFILE%", home).replace("$HOME", home)
    value = os.path.expandvars(os.path.expanduser(value))
    path = Path(value)
    if not path.is_absolute():
        path = root / path
    return path


class Config:
    def __init__(self, data: dict, root: Path = ROOT):
        self.data = data
        self.root = root

    # --- scorciatoie usate nel codice ---
    @property
    def nome(self) -> str:
        return str(self.data["assistente"]["nome"]).strip() or "Assistente"

    @property
    def utente(self) -> str:
        return str(self.data["assistente"].get("utente") or "").strip()

    @property
    def cervello(self) -> dict:
        return self.data["cervello"]

    @property
    def voce(self) -> dict:
        return self.data["voce"]

    @property
    def server(self) -> dict:
        return self.data["server"]

    @property
    def fasi(self) -> list[dict]:
        return list(self.data.get("fasi") or [])

    @property
    def workspace_dir(self) -> Path:
        return expand_path(self.data["workspace"]["cartella"], self.root)

    @property
    def data_dir(self) -> Path:
        return self.root / "data"

    @property
    def template_dir(self) -> Path:
        return self.root / "workspace_template"

    @property
    def memoria_dir(self) -> Path | None:
        """Cartella del vault Obsidian con la memoria a lungo termine (None se la memoria è spenta)."""
        mem = self.data.get("memoria") or {}
        if not mem.get("attiva") or not str(mem.get("vault") or "").strip():
            return None
        return expand_path(str(mem["vault"]), self.root)

    @property
    def memoria_template_dir(self) -> Path:
        return self.root / "memoria_template"

    def cartelle_extra(self) -> list[Path]:
        return [expand_path(p, self.root) for p in self.cervello.get("cartelle_extra") or []]

    def parole_attivazione(self) -> list[str]:
        varianti = [str(v) for v in (self.voce.get("varianti_nome") or []) if str(v).strip()]
        return [self.nome] + varianti


def load_config(path: Path | None = None) -> Config:
    path = path or (ROOT / "config.yaml")
    data: dict = {}
    if path.exists():
        with open(path, "r", encoding="utf-8") as fh:
            data = yaml.safe_load(fh) or {}
    return Config(_merge(DEFAULTS, data), root=path.parent)
