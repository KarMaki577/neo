"""Routine: quello che Neo fa da solo a orari fissi, e la coda dei lavori automatici.

Tipi di routine:
  cervello   → manda un prompt a Neo (brief, contenuti del giorno, report…)
  promemoria → aggiunge un'attività nelle direttive del brand (non consuma utilizzo)
  backup     → salva tutto su GitHub con git (non consuma utilizzo)

I lavori automatici passano da una coda e partono uno alla volta, solo quando Neo è libero.
Stato su file: data/routine.json.
"""
from __future__ import annotations

import json
import subprocess
import threading
import uuid
from collections import deque
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Callable

from .mondi import DIGITALE, ECOMMERCE, FASI_OPERATIVE_ECOM, HUB_ECOM, is_hub
from .store import HUB, Store

FASI_OPERATIVE = ("contenuti", "lancio", "crescita")
TUTTI_I_GIORNI = [0, 1, 2, 3, 4, 5, 6]   # 0 = lunedì

DEFAULTS: list[dict] = [
    {"id": "brief", "nome": "Brief del mattino", "tipo": "cervello", "bersaglio": "hub", "orario": "08:30", "giorni": TUTTI_I_GIORNI,
     "descrizione": "Legge tutti i brand e ti dice da cosa partire oggi.",
     "prompt": "Usa la skill 'oggi' e preparami il brief del giorno per tutti i brand. Non fare domande: salva il brief e riassumi."},
    {"id": "contenuti", "nome": "Contenuti del giorno", "tipo": "cervello", "bersaglio": "brand_operativi", "orario": "09:00", "giorni": TUTTI_I_GIORNI,
     "descrizione": "Prepara il pacchetto di contenuti di oggi per ogni brand che sta già pubblicando.",
     "prompt": "Usa la skill contenuti e prepara il pacchetto di contenuti di oggi. Non fare domande: salva tutto nella cartella di oggi "
               "e alla fine dimmi in breve cosa devo registrare o pubblicare io."},
    {"id": "report", "nome": "Report della settimana", "tipo": "cervello", "bersaglio": "brand_operativi", "orario": "09:30", "giorni": [0],
     "descrizione": "Ogni lunedì: numeri, collo di bottiglia, cosa ha funzionato, esperimenti.",
     "prompt": "Usa la skill crescita e prepara il report della settimana appena finita con i numeri registrati: collo di bottiglia, "
               "cosa ha funzionato, 2-3 esperimenti. Non fare domande: se mancano numeri dillo nel report."},
    {"id": "numeri", "nome": "Promemoria numeri", "tipo": "promemoria", "bersaglio": "brand_operativi", "orario": "21:00", "giorni": TUTTI_I_GIORNI,
     "descrizione": "Ti ricorda di registrare i numeri della giornata nel Cruscotto.",
     "testo": "Registra i numeri di oggi nel Cruscotto (o trascina lo screenshot degli insights)"},
    {"id": "backup", "nome": "Backup su GitHub", "tipo": "backup", "bersaglio": "hub", "orario": "23:00", "giorni": TUTTI_I_GIORNI,
     "descrizione": "Salva brand, documenti e conversazioni sul tuo repository privato."},
    # ---- e-commerce
    {"id": "ecom_brief", "nome": "Brief e-commerce del mattino", "tipo": "cervello", "bersaglio": HUB_ECOM, "orario": "08:40",
     "giorni": TUTTI_I_GIORNI, "descrizione": "Ordini da evadere, spedizioni in ritardo, ads e priorità di tutti gli store.",
     "prompt": "Usa la skill 'ecom-oggi' e preparami il brief e-commerce del giorno per tutti gli store. Non fare domande: salva il brief e riassumi."},
    {"id": "ecom_spedizioni", "nome": "Controllo spedizioni", "tipo": "cervello", "bersaglio": "ecom_operativi", "orario": "10:00",
     "giorni": [0, 1, 2, 3, 4, 5], "descrizione": "Trova ordini fermi e spedizioni in ritardo e prepara i messaggi per i clienti.",
     "prompt": "Usa la skill ecom-spedizioni: controlla 07-spedizioni/ordini.json, elenca ordini fermi e spedizioni in ritardo, "
               "prepara i messaggi da mandare ai clienti e i task da fare. Non fare domande."},
    {"id": "ecom_report", "nome": "Report KPI e-commerce", "tipo": "cervello", "bersaglio": "ecom_operativi", "orario": "09:45", "giorni": [0],
     "descrizione": "Ogni lunedì: KPI con range, profitto, collo di bottiglia e cosa scalare o spegnere.",
     "prompt": "Usa la skill ecom-crescita e prepara il report della settimana: KPI rispetto ai range, profitto, collo di bottiglia, "
               "ads da scalare o spegnere, 2-3 esperimenti. Non fare domande: se mancano numeri dillo nel report."},
    {"id": "ecom_numeri", "nome": "Promemoria numeri store", "tipo": "promemoria", "bersaglio": "ecom_operativi", "orario": "21:30",
     "giorni": TUTTI_I_GIORNI, "descrizione": "Ti ricorda di registrare sessioni, ordini, ricavi e spesa ads della giornata.",
     "testo": "Registra i numeri dello store di oggi (Shopify + spesa ads) nel Cruscotto"},
]
CAMPI = ("nome", "descrizione", "prompt", "testo", "bersaglio", "orario", "giorni", "modalita", "attiva")


def parse_time(value: str) -> tuple[int, int]:
    h, m = str(value).strip().split(":")
    h, m = int(h), int(m)
    if not (0 <= h < 24 and 0 <= m < 60):
        raise ValueError("Orario non valido")
    return h, m


def is_due(routine: dict, now: datetime) -> bool:
    """Vero se la routine deve partire adesso: attiva, giorno giusto, orario passato e non ancora eseguita oggi."""
    if not routine.get("attiva"):
        return False
    if now.weekday() not in (routine.get("giorni") or TUTTI_I_GIORNI):
        return False
    if routine.get("ultima") == now.date().isoformat():
        return False
    h, m = parse_time(routine.get("orario", "09:00"))
    return (now.hour, now.minute) >= (h, m)


def next_run(routine: dict, now: datetime) -> datetime | None:
    if not routine.get("attiva"):
        return None
    h, m = parse_time(routine.get("orario", "09:00"))
    days = routine.get("giorni") or TUTTI_I_GIORNI
    for offset in range(0, 8):
        d = now.date() + timedelta(days=offset)
        if d.weekday() not in days:
            continue
        when = datetime(d.year, d.month, d.day, h, m)
        if offset == 0:
            if routine.get("ultima") == d.isoformat():
                continue
            if when <= now:
                return now          # in ritardo: parte al prossimo controllo
        return when
    return None


def git_backup(root: Path, message: str | None = None) -> tuple[bool, str]:
    """Commit + push di tutta la cartella di Neo. I segreti (.env) sono esclusi dal .gitignore."""
    if not (root / ".git").exists():
        return False, "La cartella di Neo non è collegata a GitHub."
    flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0

    def git(*args: str, timeout: int = 120) -> tuple[int, str]:
        try:
            p = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, timeout=timeout,
                               creationflags=flags, encoding="utf-8", errors="replace")
            return p.returncode, (p.stdout + p.stderr).strip()
        except (OSError, subprocess.SubprocessError) as exc:
            return 1, str(exc)

    code, out = git("check-ignore", "-q", ".env")
    if (root / ".env").exists() and code != 0:
        return False, "Backup fermato: il file .env non è escluso dal .gitignore."
    code, out = git("add", "-A")
    if code != 0:
        return False, "git add non riuscito: " + out[-300:]
    code, _ = git("diff", "--cached", "--quiet")
    if code == 0:
        return True, "Niente di nuovo da salvare."
    code, out = git("commit", "-m", message or f"Backup automatico {datetime.now():%Y-%m-%d %H:%M}")
    if code != 0:
        return False, "Commit non riuscito: " + out[-300:]
    code, out = git("push")
    if code != 0:
        return False, "Salvato sul PC ma non inviato a GitHub: " + out[-300:]
    return True, "Backup inviato a GitHub."


class Routines:
    def __init__(self, cfg, store: Store, brain, publish: Callable[..., None]):
        self.cfg, self.store, self.brain, self.publish = cfg, store, brain, publish
        self.path = cfg.data_dir / "routine.json"
        self._lock = threading.RLock()
        self._queue: deque[dict] = deque()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None
        self.items: list[dict] = self._load()

    # ------------------------------------------------------------- stato
    def _load(self) -> list[dict]:
        fresh = lambda d: {**d, "attiva": False, "modalita": "guidato", "ultima": None, "esito": ""}  # noqa: E731
        try:
            data = json.loads(self.path.read_text(encoding="utf-8"))
            saved, removed = list(data["routine"]), set(data.get("rimosse") or [])
        except (OSError, json.JSONDecodeError, KeyError, TypeError):
            return [fresh(d) for d in DEFAULTS]
        known = {r.get("id") for r in saved}
        for d in DEFAULTS:                      # routine nuove arrivate con un aggiornamento del programma
            if d["id"] not in known and d["id"] not in removed:
                saved.append(fresh(d))
        return saved

    def _save(self, removed: str | None = None) -> None:
        with self._lock:
            try:
                old = json.loads(self.path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                old = {}
            rimosse = list(old.get("rimosse") or [])
            if removed and removed not in rimosse:
                rimosse.append(removed)
            self.path.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.path.with_suffix(".json.tmp")
            tmp.write_text(json.dumps({"routine": self.items, "rimosse": rimosse}, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(self.path)

    def list(self) -> list[dict]:
        now = datetime.now()
        with self._lock:
            out = []
            for r in self.items:
                nxt = next_run(r, now)
                out.append({**r, "prossima": nxt.isoformat(timespec="minutes") if nxt else None})
            return out

    def get(self, rid: str) -> dict | None:
        return next((r for r in self.items if r.get("id") == rid), None)

    @staticmethod
    def _validate(fields: dict) -> dict:
        clean: dict[str, Any] = {}
        for k in CAMPI:
            if k in fields:
                clean[k] = fields[k]
        if "orario" in clean:
            h, m = parse_time(clean["orario"])
            clean["orario"] = f"{h:02d}:{m:02d}"
        if "giorni" in clean:
            days = sorted({int(d) for d in clean["giorni"] if 0 <= int(d) <= 6})
            if not days:
                raise ValueError("Scegli almeno un giorno")
            clean["giorni"] = days
        if "modalita" in clean and clean["modalita"] not in ("guidato", "autonomo"):
            raise ValueError("Modalità non valida")
        if "nome" in clean and not str(clean["nome"]).strip():
            raise ValueError("Dai un nome alla routine")
        if "attiva" in clean:
            clean["attiva"] = bool(clean["attiva"])
        return clean

    def create(self, fields: dict) -> dict:
        clean = self._validate(fields)
        if not str(clean.get("prompt") or "").strip():
            raise ValueError("Scrivi cosa deve fare Neo")
        r = {"id": uuid.uuid4().hex[:8], "nome": clean.get("nome") or "Nuova routine", "tipo": "cervello",
             "descrizione": clean.get("descrizione", ""), "prompt": clean["prompt"], "bersaglio": clean.get("bersaglio", HUB),
             "orario": clean.get("orario", "09:00"), "giorni": clean.get("giorni", TUTTI_I_GIORNI),
             "modalita": clean.get("modalita", "guidato"), "attiva": bool(clean.get("attiva", True)), "ultima": None, "esito": "",
             "personale": True}
        self._skip_today_if_passed(r)
        with self._lock:
            self.items.append(r)
            self._save()
        return r

    def _skip_today_if_passed(self, r: dict) -> None:
        """Accendere una routine dopo il suo orario non la fa partire subito: comincia dal prossimo giorno utile."""
        now = datetime.now()
        if r.get("attiva") and (now.hour, now.minute) >= parse_time(r.get("orario", "09:00")):
            r["ultima"] = now.date().isoformat()

    def update(self, rid: str, fields: dict) -> dict:
        clean = self._validate(fields)
        with self._lock:
            r = self.get(rid)
            if not r:
                raise ValueError("Routine non trovata")
            was_on, old_time = r.get("attiva"), r.get("orario")
            r.update(clean)
            if (r.get("attiva") and not was_on) or (r.get("orario") != old_time and r.get("ultima") != date.today().isoformat()):
                self._skip_today_if_passed(r)
            self._save()
            return r

    def delete(self, rid: str) -> bool:
        with self._lock:
            n = len(self.items)
            self.items = [r for r in self.items if r.get("id") != rid]
            if len(self.items) != n:
                self._save(removed=rid)
                return True
        return False

    # ------------------------------------------------------------- coda
    def targets(self, bersaglio: str) -> list[str]:
        brands = self.store.list_brands()
        digitali = [b for b in brands if b.get("tipo", DIGITALE) == DIGITALE]
        store_ecom = [b for b in brands if b.get("tipo") == ECOMMERCE]
        if is_hub(bersaglio):
            return [bersaglio]
        if bersaglio == "tutti":
            return [b["slug"] for b in digitali]
        if bersaglio == "brand_operativi":
            return [b["slug"] for b in digitali if b["fase_corrente"] in FASI_OPERATIVE]
        if bersaglio == "ecom_tutti":
            return [b["slug"] for b in store_ecom]
        if bersaglio == "ecom_operativi":
            return [b["slug"] for b in store_ecom if b["fase_corrente"] in FASI_OPERATIVE_ECOM]
        return [bersaglio] if any(b["slug"] == bersaglio for b in brands) else []

    def enqueue_routine(self, r: dict, manual: bool = False) -> int:
        targets = self.targets(r.get("bersaglio", HUB))
        if not targets:
            self._set_result(r["id"], "Nessun brand a cui applicarla per ora.")
            return 0
        for slug in targets:
            self.enqueue({"tipo": r.get("tipo", "cervello"), "brand": slug, "prompt": r.get("prompt", ""), "testo": r.get("testo", ""),
                          "modalita": r.get("modalita", "guidato"), "routine": r["id"], "nome": r["nome"]})
        return len(targets)

    def enqueue(self, job: dict) -> None:
        with self._lock:
            if job.get("chiave") and any(j.get("chiave") == job["chiave"] for j in self._queue):
                return
            self._queue.append(job)
        self.publish("queue", in_coda=len(self._queue))

    def pending(self) -> list[dict]:
        with self._lock:
            return [{"nome": j.get("nome", ""), "brand": j.get("brand"), "tipo": j.get("tipo")} for j in self._queue]

    def _set_result(self, rid: str | None, text: str) -> None:
        if not rid:
            return
        with self._lock:
            r = self.get(rid)
            if r:
                r["esito"] = f"{datetime.now():%d/%m %H:%M} · {text}"[:200]
                self._save()
        self.publish("state_changed", reason="routine")

    # ------------------------------------------------------------- ciclo
    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, daemon=True, name="routine")
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _loop(self) -> None:
        tick = 0
        while not self._stop.wait(3):
            try:
                if tick % 7 == 0:
                    self.check_due(datetime.now())
                self.run_next()
            except Exception as exc:  # noqa: BLE001 - il ciclo non deve mai morire
                self.publish("notice", level="warn", text=f"Routine: {exc}")
            tick += 1

    def check_due(self, now: datetime) -> list[str]:
        started = []
        with self._lock:
            due = [r for r in self.items if is_due(r, now)]
            for r in due:
                r["ultima"] = now.date().isoformat()
            if due:
                self._save()
        for r in due:
            self.enqueue_routine(r)
            started.append(r["id"])
        return started

    def run_next(self) -> bool:
        with self._lock:
            if not self._queue:
                return False
            job = self._queue[0]
            if job["tipo"] in ("cervello", "inbox") and self.brain.busy_brands():
                return False                     # Neo è occupato: aspetta
            self._queue.popleft()
        self.publish("queue", in_coda=len(self._queue))
        kind = job["tipo"]
        if kind == "promemoria":
            text = job.get("testo") or job.get("nome", "")
            if not any(t.get("testo") == text and not t.get("fatto") for t in self.store.list_tasks(job["brand"])):
                self.store.add_task(job["brand"], text)
            self.publish("notice", level="", text=f"Promemoria: {text}")
            self._set_result(job.get("routine"), "Promemoria aggiunto alle direttive.")
        elif kind == "backup":
            ok, msg = git_backup(self.cfg.root)
            self.publish("notice", level="" if ok else "warn", text=msg)
            self._set_result(job.get("routine"), msg)
        else:
            if not self.brain.ready:
                self._set_result(job.get("routine"), "Claude Code non trovato: routine saltata.")
                return True
            prompt = job["prompt"]() if callable(job.get("prompt")) else job.get("prompt", "")
            if not prompt:
                return True
            rid = job.get("routine")

            def done(result: dict, _job=job, _rid=rid) -> None:
                self._set_result(_rid, "Errore: " + str(result["error"])[:120] if result.get("error") else "Fatto.")
                if callable(_job.get("on_done")):
                    _job["on_done"](result)

            try:
                self.brain.start(job["brand"], prompt, via=job.get("via", "routine"), mode=job.get("modalita"),
                                 on_done=done, label=job.get("nome", ""))
            except RuntimeError as exc:
                self._set_result(rid, str(exc))
        return True
