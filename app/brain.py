"""Il cervello: esegue Claude Code in modalità non interattiva e trasforma il suo output in eventi per la dashboard.

Usa `claude -p --output-format stream-json`, quindi lavora con l'abbonamento già collegato a Claude Code
(nessuna chiave API) e vede skill, agenti e CLAUDE.md del workspace.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from .config import Config
from .network import tool_node
from .mondi import ECOMMERCE, HUB_ECOM
from .store import HUB, Store

VOICE_RE = re.compile(r"\[\[\s*VOCE\s*:\s*(.+?)\s*\]\]", re.S | re.I)


def find_claude(cfg_path: str = "auto") -> str | None:
    if cfg_path and cfg_path != "auto":
        p = Path(os.path.expandvars(os.path.expanduser(cfg_path)))
        return str(p) if p.exists() else None
    found = shutil.which("claude")
    if found:
        return found
    home = Path.home()
    for cand in (home / ".local" / "bin" / "claude.exe", home / ".local" / "bin" / "claude",
                 home / "AppData" / "Roaming" / "npm" / "claude.cmd", home / ".claude" / "local" / "claude"):
        if cand.exists():
            return str(cand)
    return None


def split_voice(text: str) -> tuple[str, str]:
    """Separa il testo da mostrare dalla frase da leggere ad alta voce ([[VOCE: ...]])."""
    match = None
    for match in VOICE_RE.finditer(text or ""):
        pass
    if not match:
        return (text or "").strip(), ""
    spoken = match.group(1).strip()
    shown = VOICE_RE.sub("", text).strip()
    return shown, spoken


def friendly_error(raw: str) -> str:
    low = raw.lower()
    if "authentication" in low or "login" in low or "unauthorized" in low:
        return ("Claude Code non risulta collegato al tuo account: apri PowerShell, scrivi `claude`, rifai il login "
                "e riprova. (Dettaglio: " + raw[:200] + ")")
    if "usage limit" in low or "rate limit" in low or "limit reached" in low:
        return "Hai raggiunto il limite di utilizzo del piano Claude per ora: riprova più tardi. (" + raw[:200] + ")"
    if "overloaded" in low:
        return "I server di Claude sono sovraccarichi in questo momento: riprova tra poco."
    return raw[:800]


def describe_tool(name: str, inp: dict | None) -> str:
    """Una riga leggibile su cosa sta facendo il cervello."""
    inp = inp or {}
    if name in ("Read", "Write", "Edit", "NotebookEdit"):
        path = str(inp.get("file_path") or inp.get("path") or "")
        verb = {"Read": "Legge", "Write": "Scrive", "Edit": "Modifica"}.get(name, name)
        return f"{verb} {Path(path).name or path}"
    if name == "WebSearch":
        return f"Cerca sul web: {inp.get('query', '')}"
    if name == "WebFetch":
        return f"Apre la pagina: {inp.get('url', '')}"
    if name in ("Bash", "PowerShell"):
        cmd = str(inp.get("command", ""))
        return f"Esegue: {cmd[:140]}"
    if name in ("Glob", "Grep"):
        return f"Cerca nei file: {inp.get('pattern', '')}"
    if name == "Skill":
        return f"Usa la skill: {inp.get('skill') or inp.get('name') or ''}"
    if name in ("Task", "Agent"):
        return f"Delega a un agente: {inp.get('description') or inp.get('subagent_type') or ''}"
    if name == "TodoWrite":
        return "Aggiorna la lista dei passi"
    return name


@dataclass
class Run:
    id: str
    brand: str
    mode: str
    proc: subprocess.Popen | None = None
    started: float = field(default_factory=time.time)
    cancelled: bool = False
    via: str = "testo"
    label: str = ""
    tools: int = 0
    files: list = field(default_factory=list)
    on_done: Callable[[dict], None] | None = None


class Brain:
    def __init__(self, cfg: Config, store: Store, publish: Callable[..., None], activity=None):
        self.activity = activity
        self.cfg = cfg
        self.store = store
        self.publish = publish
        self.claude = find_claude(cfg.cervello.get("claude_path", "auto"))
        self.mode = "autonomo" if cfg.cervello.get("modalita_iniziale") == "autonomo" else "guidato"
        self._runs: dict[str, Run] = {}
        self._lock = threading.Lock()
        # impostazioni delle estensioni (quali plugin di Claude Code usa Neo) e strumenti in più che consentono
        self.settings_file: Path | None = None
        self.extra_tools: list[str] = []

    # ------------------------------------------------------------- stato
    @property
    def ready(self) -> bool:
        return bool(self.claude)

    def busy_brands(self) -> list[str]:
        with self._lock:
            return [r.brand for r in self._runs.values()]

    # ------------------------------------------------------------ comando
    def system_prompt(self, brand: str, via: str) -> str:
        now = datetime.now()
        giorni = ["lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato", "domenica"]
        mesi = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto",
                "settembre", "ottobre", "novembre", "dicembre"]
        oggi = f"{giorni[now.weekday()]} {now.day} {mesi[now.month - 1]} {now.year}, ore {now:%H:%M}"
        nome, utente = self.cfg.nome, self.cfg.utente or "il tuo titolare"
        tipo = self.store.tipo_of(brand)
        if brand == HUB:
            contesto = ("Sei nella conversazione GENERALE dei PRODOTTI DIGITALI (hub): visione d'insieme su tutti i brand digitali, "
                        "nuove idee, priorità, brief del giorno. File generali in hub/.")
        elif brand == HUB_ECOM:
            contesto = ("Sei nella conversazione GENERALE dell'E-COMMERCE (hub-ecom): visione d'insieme su tutti gli store e-commerce, "
                        "prodotti vincenti, ads, ordini e spedizioni, KPI, priorità. File generali in hub-ecom/. "
                        "Usa le skill ecom-* e la sezione E-commerce del manuale.")
        else:
            info = self.store.brand_info(brand)
            cur = next((f for f in info["fasi"] if f["id"] == info["fase_corrente"]), None)
            if tipo == ECOMMERCE:
                contesto = (f"Store E-COMMERCE ATTIVO: '{info['nome']}' (cartella brands/{brand}/"
                            + (f", sito {info['sito']}" if info.get("sito") else "") + "). "
                            f"Fase corrente: {cur['nome'] if cur else info['fase_corrente']} (skill {cur['skill'] if cur else ''}). "
                            f"Lavora e salva SOLO dentro brands/{brand}/ salvo diversa richiesta. Ordini e spedizioni in "
                            "07-spedizioni/ordini.json, clienti in crm.json, numeri in 09-crescita/metriche.csv (colonne e-commerce).")
            else:
                contesto = (f"Brand ATTIVO: '{info['nome']}' (cartella brands/{brand}/). "
                            f"Fase corrente: {info['fase_corrente']}. Lavora e salva SOLO dentro brands/{brand}/ "
                            "salvo diversa richiesta. Contatti e clienti in crm.json.")
        voce = ("L'utente ti ha parlato A VOCE: rispondi in modo ancora più breve e parlato." if via == "voce" else
                "Questo è un lavoro AUTOMATICO (routine): l'utente non è davanti allo schermo. Non fare domande, prendi la "
                "lettura più ragionevole, salva tutto su file e chiudi con un riassunto breve." if via in ("routine", "inbox") else "")
        ruolo = ("per il suo business e-commerce (store online, dropshipping e poi private label): prodotti, fornitori, sito, "
                 "ads, ordini, spedizioni, assistenza e margini" if tipo == ECOMMERCE else
                 "per il suo business di prodotti digitali venduti tramite account social")
        vault = self.cfg.memoria_dir
        memoria = (f"La tua memoria a lungo termine è il vault Obsidian in {vault}: quando ti serve contesto su di lui, "
                   "sui brand o su decisioni passate leggi prima 'Inizia qui.md' e cerca nel vault; quando emerge qualcosa "
                   "da ricordare salvalo lì come dice la sezione Memoria del manuale. " if vault and vault.exists() else "")
        return (
            f"Ti chiami {nome}. Sei l'assistente operativo di {utente} {ruolo}. Oggi è {oggi}. {contesto} {voce} "
            f"{memoria}Segui il manuale CLAUDE.md del workspace. "
            "Chiudi SEMPRE la risposta con una riga [[VOCE: ...]] che contiene una o due frasi brevi, senza markdown, "
            "da leggere ad alta voce come riassunto."
        )

    def build_command(self, brand: str, via: str, mode: str, resume: str | None) -> list[str]:
        c = self.cfg.cervello
        cmd = [self.claude or "claude", "-p", "--output-format", "stream-json", "--verbose",
               "--include-partial-messages", "--permission-mode", "acceptEdits"]
        tools = list(c.get("strumenti_guidato") or [])
        if mode == "autonomo":
            tools += list(c.get("strumenti_autonomo_extra") or [])
        tools += [t for t in self.extra_tools if t not in tools]
        if tools:
            cmd += ["--allowedTools", ",".join(tools)]
        if c.get("strumenti_vietati"):
            cmd += ["--disallowedTools", ",".join(c["strumenti_vietati"])]
        extra_dirs = list(self.cfg.cartelle_extra())
        if self.cfg.memoria_dir:
            extra_dirs.append(self.cfg.memoria_dir)
        for d in extra_dirs:
            if d.exists():
                cmd += ["--add-dir", str(d)]
        if c.get("modello"):
            cmd += ["--model", str(c["modello"])]
        if self.settings_file and self.settings_file.exists():
            cmd += ["--settings", str(self.settings_file)]
        if resume:
            cmd += ["--resume", resume]
        cmd += ["--append-system-prompt", self.system_prompt(brand, via)]
        cmd += [str(a) for a in (c.get("argomenti_extra") or [])]
        if cmd[0].lower().endswith((".cmd", ".bat")):
            cmd = ["cmd", "/c"] + cmd
        return cmd

    # ------------------------------------------------------------ esecuzione
    def start(self, brand: str, text: str, via: str = "testo", mode: str | None = None,
              on_done: Callable[[dict], None] | None = None, label: str = "") -> str:
        if not self.ready:
            raise RuntimeError("Claude Code non trovato. Installalo e fai il login (vedi INSTALLA.md).")
        with self._lock:
            if any(r.brand == brand for r in self._runs.values()):
                raise RuntimeError("Sto già lavorando su questo brand: aspetta o premi Stop.")
            run = Run(id=uuid.uuid4().hex[:10], brand=brand, mode=mode or self.mode, via=via, label=label, on_done=on_done)
            self._runs[run.id] = run
        self.store.append_chat(brand, "utente", text, via=via)
        self.publish("run_start", run_id=run.id, brand=brand, text=text, via=via, mode=run.mode, label=label)
        threading.Thread(target=self._worker, args=(run, text, via), daemon=True).start()
        return run.id

    def stop(self, run_id: str | None = None, brand: str | None = None) -> bool:
        with self._lock:
            targets = [r for r in self._runs.values() if (run_id and r.id == run_id) or (brand and r.brand == brand)]
        for r in targets:
            r.cancelled = True
            if r.proc and r.proc.poll() is None:
                try:
                    if os.name == "nt":
                        subprocess.run(["taskkill", "/F", "/T", "/PID", str(r.proc.pid)], capture_output=True)
                    else:
                        r.proc.terminate()
                except OSError:
                    pass
        return bool(targets)

    def _worker(self, run: Run, text: str, via: str) -> None:
        brand = run.brand
        resume = self.store.get_session(brand)
        cmd = self.build_command(brand, via, run.mode, resume)
        env = dict(os.environ)
        env.setdefault("PYTHONIOENCODING", "utf-8")
        log_path = self.cfg.data_dir / "logs" / f"{datetime.now():%Y%m%d}-cervello.log"
        log_path.parent.mkdir(parents=True, exist_ok=True)
        final_text, session_id, denials, error = "", None, [], None
        pieces: list[str] = []
        try:
            flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
            run.proc = subprocess.Popen(cmd, cwd=str(self.store.ws), stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=subprocess.PIPE, env=env, creationflags=flags)
            assert run.proc.stdin and run.proc.stdout and run.proc.stderr
            run.proc.stdin.write(text.encode("utf-8"))
            run.proc.stdin.close()
            stderr_chunks: list[bytes] = []
            threading.Thread(target=lambda: stderr_chunks.append(run.proc.stderr.read()), daemon=True).start()
            timeout = float(self.cfg.cervello.get("timeout_minuti", 45)) * 60
            timer = threading.Timer(timeout, lambda: self.stop(run_id=run.id))
            timer.start()
            with open(log_path, "a", encoding="utf-8") as log:
                log.write(f"\n=== {datetime.now():%H:%M:%S} run {run.id} brand={brand} mode={run.mode}\n")
                for raw in run.proc.stdout:
                    line = raw.decode("utf-8", errors="replace").strip()
                    if not line:
                        continue
                    log.write(line[:4000] + "\n")
                    try:
                        ev = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    res = self.handle_event(run, ev, pieces)
                    if res:
                        session_id = res.get("session_id") or session_id
                        if "result" in res:
                            final_text = res["result"] or final_text
                            denials = res.get("denials") or []
                            if res.get("is_error"):
                                error = res.get("error") or "Claude Code ha restituito un errore"
            run.proc.wait()
            timer.cancel()
            if run.proc.returncode not in (0, None) and not final_text and not run.cancelled:
                err = b"".join(stderr_chunks).decode("utf-8", errors="replace").strip()
                error = error or (err[-800:] if err else f"Claude Code è terminato con codice {run.proc.returncode}")
        except FileNotFoundError:
            error = "Non trovo Claude Code. Controlla l'installazione (INSTALLA.md)."
        except Exception as exc:  # noqa: BLE001 - qualsiasi errore va mostrato in dashboard, non deve uccidere il server
            error = f"{type(exc).__name__}: {exc}"
        finally:
            with self._lock:
                self._runs.pop(run.id, None)

        if session_id:
            self.store.set_session(brand, session_id)
        if not final_text:
            final_text = "\n\n".join(p for p in pieces if p.strip())
        if run.cancelled and not final_text:
            final_text = "Interrotto."
        shown, spoken = split_voice(final_text)
        denied = [{"tool": d.get("tool_name"), "dettaglio": describe_tool(d.get("tool_name", ""), d.get("tool_input"))}
                  for d in denials if isinstance(d, dict)]
        if shown or error:
            self.store.append_chat(brand, "assistente", shown or "", voce=spoken, errore=error, bloccati=denied)
        duration = round(time.time() - run.started, 1)
        if self.activity:
            try:
                self.activity.record(brand=brand, via=run.via, etichetta=run.label, testo=text[:180], durata_s=duration,
                                     strumenti=run.tools, file=run.files[:12], errore=error or "", annullato=run.cancelled)
            except OSError:
                pass
        self.publish("run_end", run_id=run.id, brand=brand, text=shown, voice=spoken, error=error,
                     denied=denied, cancelled=run.cancelled, via=run.via, label=run.label, duration=duration)
        self.publish("state_changed", brand=brand)
        if run.on_done:
            try:
                run.on_done({"error": error, "cancelled": run.cancelled, "text": shown, "brand": brand})
            except Exception as exc:  # noqa: BLE001
                self.publish("notice", level="warn", text=f"Dopo il lavoro: {exc}")

    def handle_event(self, run: Run, ev: dict, pieces: list[str]) -> dict | None:
        """Interpreta un evento stream-json. Restituisce info utili (session_id, risultato)."""
        kind = ev.get("type")
        out: dict[str, Any] = {}
        if ev.get("session_id"):
            out["session_id"] = ev["session_id"]
        if kind == "stream_event":
            inner = ev.get("event") or {}
            if inner.get("type") == "content_block_delta" and not ev.get("parent_tool_use_id"):
                delta = inner.get("delta") or {}
                if delta.get("type") == "text_delta" and delta.get("text"):
                    self.publish("delta", run_id=run.id, brand=run.brand, text=delta["text"])
            elif inner.get("type") == "message_start" and not ev.get("parent_tool_use_id"):
                self.publish("block_break", run_id=run.id, brand=run.brand)
        elif kind == "assistant":
            msg = ev.get("message") or {}
            sub = bool(ev.get("parent_tool_use_id"))
            for block in msg.get("content") or []:
                if block.get("type") == "text" and not sub:
                    pieces.append(block.get("text") or "")
                elif block.get("type") == "tool_use":
                    run.tools += 1
                    if block.get("name") in ("Write", "Edit"):
                        path = str((block.get("input") or {}).get("file_path") or "").replace("\\", "/")
                        rel = path.split("/workspace/", 1)[-1] if "/workspace/" in path else path
                        if rel and rel not in run.files:
                            run.files.append(rel)
                    self.publish("tool", run_id=run.id, brand=run.brand, name=block.get("name"),
                                 detail=describe_tool(block.get("name", ""), block.get("input")), sub=sub,
                                 nodes=tool_node(block.get("name", ""), block.get("input")))
        elif kind == "result":
            out["is_error"] = bool(ev.get("is_error"))
            out["denials"] = ev.get("permission_denials") or []
            if ev.get("is_error"):
                out["result"] = ""
                out["error"] = friendly_error(str(ev.get("result") or ev.get("subtype") or "errore"))
                pieces.clear()  # il testo sintetico dell'errore non è una risposta
            else:
                out["result"] = ev.get("result") or ""
            usage = {k: ev.get(k) for k in ("duration_ms", "num_turns", "total_cost_usd") if k in ev}
            self.publish("usage", run_id=run.id, brand=run.brand, **usage)
        elif kind == "system" and ev.get("subtype") == "init":
            self.publish("brain_init", run_id=run.id, brand=run.brand, model=ev.get("model"))
        return out or None
