"""Pulsante Strix: test di sicurezza (pentest AI) sul sito, sul repository o sulla cartella di un brand.

Esegue la CLI open source di Strix (usestrix/strix) in modalità non interattiva, mostra il registro in diretta
e salva i risultati nella cartella del brand: brands/<brand>/sicurezza/strix_runs/<run>/.
"""
from __future__ import annotations

import collections
import json
import os
import re
import subprocess
import threading
import time
from datetime import date, datetime
from pathlib import Path
from typing import Any, Callable

from .config import Config
from .estensioni import env_read, find_cli, port_open
from .store import HUB, Store

ANSI_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07")
MODALITA = ("quick", "standard", "deep")
SEVERITA = ("critical", "high", "medium", "low", "info")

FONTI: dict[str, dict[str, str]] = {
    "freellmapi": {"nome": "FreeLLMAPI (gratis)", "base": "http://127.0.0.1:31415/v1", "modello": "openai/auto",
                   "chiave": "FREELLMAPI_API_KEY", "porta": "31415"},
    "omniroute": {"nome": "OmniRoute (gratis)", "base": "http://localhost:20128/v1", "modello": "openai/auto",
                  "chiave": "OMNIROUTE_API_KEY", "porta": "20128"},
    "chiave": {"nome": "Chiave di un provider", "base": "", "modello": "", "chiave": "STRIX_LLM_API_KEY", "porta": ""},
}
PREDEFINITI = {"fonte": "freellmapi", "modello": "", "base": "", "modalita": "quick", "riassunto": True, "target": {}}


def _target_ok(target: str) -> bool:
    t = target.strip()
    if not t or len(t) > 500 or any(c in t for c in "\r\n\"'`;|&<>"):
        return False
    if re.match(r"^https?://[^\s]+$", t):
        return True
    if re.match(r"^[A-Za-z0-9.-]+\.[A-Za-z]{2,}(:\d+)?(/\S*)?$", t):  # dominio
        return True
    if re.match(r"^\d{1,3}(\.\d{1,3}){3}$", t):  # IP
        return True
    return Path(os.path.expandvars(os.path.expanduser(t))).exists()  # cartella locale


class StrixRunner:
    def __init__(self, cfg: Config, store: Store, publish: Callable[..., None], prefs_get: Callable[[], dict],
                 prefs_save: Callable[..., None], enqueue: Callable[[dict], Any] | None = None):
        self.cfg, self.store, self.publish = cfg, store, publish
        self._prefs_get, self._prefs_save = prefs_get, prefs_save
        self.enqueue = enqueue
        self.proc: subprocess.Popen | None = None
        self.run: dict | None = None
        self.log: collections.deque[str] = collections.deque(maxlen=600)
        self._lock = threading.Lock()

    # ------------------------------------------------------------- impostazioni
    def settings(self) -> dict:
        s = dict(PREDEFINITI)
        s.update(self._prefs_get().get("strix") or {})
        return s

    def save_settings(self, changes: dict) -> dict:
        s = self.settings()
        if changes.get("fonte") in FONTI:
            s["fonte"] = changes["fonte"]
        if changes.get("modalita") in MODALITA:
            s["modalita"] = changes["modalita"]
        for k in ("modello", "base"):
            if k in changes:
                v = str(changes[k] or "").strip()
                if v and not re.match(r"^[\w./:@+-]{1,200}$", v):
                    raise ValueError(f"Valore non valido per {k}")
                s[k] = v
        if "riassunto" in changes:
            s["riassunto"] = bool(changes["riassunto"])
        self._prefs_save(strix=s)
        return s

    def llm_env(self) -> tuple[dict[str, str], list[str]]:
        """Variabili d'ambiente per il modello di Strix e gli eventuali problemi."""
        s, env = self.settings(), env_read(self.cfg.root / ".env")
        f = FONTI.get(s["fonte"], FONTI["freellmapi"])
        out: dict[str, str] = {}
        problemi: list[str] = []
        modello = s.get("modello") or f["modello"]
        base = s.get("base") or f["base"]
        chiave = env.get(f["chiave"]) or os.environ.get(f["chiave"], "")
        if not modello:
            problemi.append("Scegli il modello (es. anthropic/claude-sonnet-4-5 o openai/gpt-5).")
        if not chiave:
            problemi.append(f"Manca la chiave ({f['chiave']}): inseriscila qui sotto.")
        if f["porta"] and not port_open(int(f["porta"])):
            problemi.append(f"{f['nome']} non risponde su localhost:{f['porta']}: avvialo.")
        out["STRIX_LLM"] = modello
        if chiave:
            out["LLM_API_KEY"] = chiave
        if base:
            out["LLM_API_BASE"] = base
        if s["fonte"] in ("freellmapi", "omniroute"):
            out["STRIX_API_TYPE"] = "chat_completions"
        return out, problemi

    def requisiti(self) -> list[dict]:
        strix = find_cli("strix")
        docker = find_cli("docker")
        docker_ok = False
        if docker:
            try:
                flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
                docker_ok = subprocess.run([docker, "info"], capture_output=True, timeout=10, creationflags=flags).returncode == 0
            except (OSError, subprocess.SubprocessError):
                docker_ok = False
        _env, problemi = self.llm_env()
        return [
            {"id": "strix", "nome": "Strix", "ok": bool(strix),
             "nota": "installato" if strix else "non installato: esegui installa-plugin-claude.bat"},
            {"id": "docker", "nome": "Docker", "ok": docker_ok,
             "nota": "acceso" if docker_ok else ("installato ma spento: apri Docker Desktop" if docker else "non installato")},
            {"id": "llm", "nome": "Modello per Strix", "ok": not problemi, "nota": " ".join(problemi) or "pronto"},
        ]

    # ------------------------------------------------------------- stato e storico
    def folder(self, brand: str) -> Path:
        return self.store.brand_dir(brand) / "sicurezza"

    def history(self, brand: str, limit: int = 8) -> list[dict]:
        base = self.folder(brand) / "strix_runs"
        if not base.is_dir():
            return []
        out = []
        for d in sorted((p for p in base.iterdir() if p.is_dir()), key=lambda p: p.stat().st_mtime, reverse=True)[:limit]:
            out.append({"nome": d.name, "data": datetime.fromtimestamp(d.stat().st_mtime).strftime("%d/%m/%Y %H:%M"),
                        "conteggi": self.counts(d), "percorso": self._rel(d)})
        return out

    def _rel(self, p: Path) -> str:
        try:
            return p.relative_to(self.store.ws).as_posix()
        except ValueError:
            return str(p)

    @staticmethod
    def counts(run_dir: Path) -> dict[str, int]:
        try:
            data = json.loads((run_dir / "vulnerabilities.json").read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        out: dict[str, int] = {}
        for v in data if isinstance(data, list) else []:
            sev = str(v.get("severity") or "info").lower()
            out[sev] = out.get(sev, 0) + 1
        return out

    def snapshot(self, brand: str) -> dict:
        s = self.settings()
        return {
            "in_corso": self.run, "registro": list(self.log)[-200:],
            "impostazioni": {k: s[k] for k in ("fonte", "modello", "base", "modalita", "riassunto")},
            "target": (s.get("target") or {}).get(brand, ""),
            "fonti": {k: {"nome": v["nome"], "modello": v["modello"], "base": v["base"], "chiave": v["chiave"]} for k, v in FONTI.items()},
            "requisiti": self.requisiti(),
            "storico": self.history(brand),
        }

    # ------------------------------------------------------------- esecuzione
    def start(self, brand: str, target: str, modalita: str = "", istruzioni: str = "") -> dict:
        target = target.strip()
        if not _target_ok(target):
            raise ValueError("Target non valido: usa un indirizzo (https://...), un dominio, un repository GitHub o una cartella del PC.")
        modalita = modalita if modalita in MODALITA else self.settings()["modalita"]
        istruzioni = (istruzioni or "").replace("\r", " ").strip()[:2000]
        strix = find_cli("strix")
        if not strix:
            raise RuntimeError("Strix non è installato: esegui installa-plugin-claude.bat nella cartella di Neo.")
        llm, problemi = self.llm_env()
        if problemi:
            raise RuntimeError(" ".join(problemi))
        with self._lock:
            if self.proc and self.proc.poll() is None:
                raise RuntimeError("C'è già un test Strix in corso: aspetta o fermalo.")
            cwd = self.folder(brand)
            cwd.mkdir(parents=True, exist_ok=True)
            s = self.settings()
            s.setdefault("target", {})[brand] = target
            self._prefs_save(strix=s)
            cmd = [strix, "-n", "--target", target, "--scan-mode", modalita]
            if istruzioni:
                cmd += ["--instruction", istruzioni]
            env = {**os.environ, **llm, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", "NO_COLOR": "1",
                   "TERM": "dumb", "STRIX_TELEMETRY": "0"}
            if cmd[0].lower().endswith((".cmd", ".bat")):
                cmd = ["cmd", "/c"] + cmd
            flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
            self.log.clear()
            self.proc = subprocess.Popen(cmd, cwd=str(cwd), env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                         stdin=subprocess.DEVNULL, text=True, encoding="utf-8", errors="replace",
                                         creationflags=flags)
            self.run = {"brand": brand, "target": target, "modalita": modalita, "inizio": time.time(),
                        "modello": llm.get("STRIX_LLM", "")}
        self.publish("strix_start", **self.run)
        threading.Thread(target=self._pump, args=(self.proc, brand, target, cwd), daemon=True).start()
        return self.run

    def _pump(self, proc: subprocess.Popen, brand: str, target: str, cwd: Path) -> None:
        assert proc.stdout is not None
        for raw in proc.stdout:
            line = ANSI_RE.sub("", raw).rstrip()
            if not line.strip():
                continue
            self.log.append(line)
            self.publish("strix_log", brand=brand, riga=line[:500])
        code = proc.wait()
        runs = cwd / "strix_runs"
        last = max((p for p in runs.iterdir() if p.is_dir()), key=lambda p: p.stat().st_mtime, default=None) if runs.is_dir() else None
        conteggi = self.counts(last) if last else {}
        stopped = bool(self.run and self.run.get("fermato"))
        esito = ("fermato" if stopped else "pulito" if code == 0 else "vulnerabilita" if code == 2 else "errore")
        info = {"brand": brand, "target": target, "esito": esito, "codice": code, "conteggi": conteggi,
                "cartella": self._rel(last) if last else "", "data": datetime.now().isoformat(timespec="seconds")}
        try:
            (cwd / "ultimo-test.json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError:
            pass
        with self._lock:
            self.run = None
            self.proc = None
        self.publish("strix_end", **info)
        self.publish("data_changed")
        if esito in ("pulito", "vulnerabilita") and last and self.settings().get("riassunto") and self.enqueue:
            self._queue_summary(brand, target, last)

    def _queue_summary(self, brand: str, target: str, run_dir: Path) -> None:
        rel = self._rel(run_dir)
        sic = self._rel(run_dir.parent.parent)
        prompt = (
            f"Strix ha appena finito un test di sicurezza su {target}. I risultati sono in {rel}/ "
            "(vulnerabilities.json, vulnerabilities.csv e un file .md per ogni problema). Leggili e scrivi "
            f"{sic}/report-{date.today().isoformat()}.md in italiano semplice: in alto un giudizio di una riga, poi per ogni "
            "problema in ordine di gravità: cosa significa per il business, quanto è grave, come si sistema (passi concreti) "
            "e chi deve farlo. Se non ci sono vulnerabilità dillo chiaramente e indica cosa è stato controllato. "
            "Aggiungi ai task del brand le correzioni urgenti. Non inventare nulla che non sia nei file."
        )
        self.enqueue({"tipo": "cervello", "brand": brand, "chiave": f"strix:{brand}", "nome": "Report di sicurezza (Strix)",
                      "via": "routine", "modalita": "guidato", "prompt": prompt})

    def stop(self) -> bool:
        with self._lock:
            proc = self.proc
            if not proc or proc.poll() is not None:
                return False
            if self.run:
                self.run["fermato"] = True
        try:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True,
                               creationflags=subprocess.CREATE_NO_WINDOW)  # type: ignore[attr-defined]
            else:
                proc.terminate()
        except OSError:
            return False
        return True
