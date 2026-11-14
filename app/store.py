"""Workspace, brand, task, cronologia chat e sessioni: tutto su file di testo, niente database."""
from __future__ import annotations

import csv
import hashlib
import json
import re
import shutil
import threading
import time
import unicodedata
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any

import yaml

from .config import Config
from .mondi import DIGITALE, ECOMMERCE, FASI_ECOMMERCE, HUB, HUB_ECOM, METRICHE_DIGITALE, is_hub, mondo

# HUB = conversazione generale dei prodotti digitali; HUB_ECOM = quella dell'e-commerce
_lock = threading.RLock()

STATI_VALIDI = ("da_fare", "in_corso", "fatto")


def slugify(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    text = re.sub(r"[^a-zA-Z0-9]+", "-", text).strip("-").lower()
    return text[:40] or "brand"


def _read_json(path: Path, default: Any) -> Any:
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
    tmp.replace(path)


class Store:
    def __init__(self, cfg: Config):
        self.cfg = cfg
        self.ws = cfg.workspace_dir
        self.data = cfg.data_dir

    # ------------------------------------------------------------------ setup
    def ensure_workspace(self) -> None:
        """Crea il workspace dal modello al primo avvio. Non sovrascrive mai i tuoi file."""
        with _lock:
            self.data.mkdir(parents=True, exist_ok=True)
            (self.data / "chat").mkdir(exist_ok=True)
            (self.data / "logs").mkdir(exist_ok=True)
            tpl = self.cfg.template_dir
            if not self.ws.exists():
                shutil.copytree(tpl, self.ws)
            else:
                # aggiunge eventuali file nuovi del modello senza toccare quelli esistenti
                for src in tpl.rglob("*"):
                    rel = src.relative_to(tpl)
                    dst = self.ws / rel
                    if src.is_dir():
                        dst.mkdir(parents=True, exist_ok=True)
                    elif not dst.exists():
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(src, dst)
            self.sync_skills()
            self.ensure_memoria()
            (self.ws / "brands").mkdir(exist_ok=True)
            for hub in (HUB, HUB_ECOM):
                hub_tasks = self.ws / hub / "task.json"
                if not hub_tasks.exists():
                    _write_json(hub_tasks, [])

    def ensure_memoria(self) -> Path | None:
        """Crea il vault Obsidian della memoria dal modello. Aggiunge solo ciò che manca: le tue note non vengono mai toccate."""
        vault = self.cfg.memoria_dir
        if vault is None:
            return None
        try:
            vault.mkdir(parents=True, exist_ok=True)
            tpl = self.cfg.memoria_template_dir
            if tpl.exists():
                for src in tpl.rglob("*"):
                    dst = vault / src.relative_to(tpl)
                    if src.is_dir():
                        dst.mkdir(parents=True, exist_ok=True)
                    elif not dst.exists():
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(src, dst)
        except OSError:
            return None
        return vault

    def _skill_files(self) -> list[Path]:
        tpl = self.cfg.template_dir
        return [Path("CLAUDE.md")] + sorted(p.relative_to(tpl) for p in (tpl / ".claude").rglob("*") if p.is_file())

    def sync_skills(self) -> list[str]:
        """Dopo un aggiornamento del programma porta nel workspace le skill e il manuale nuovi, da solo.
        Un file che hai modificato tu non viene perso: prima di sostituirlo ne salva una copia in data/backup-skill/."""
        tpl = self.cfg.template_dir
        manifest_path = self.data / "skill-manifest.json"
        manifest = _read_json(manifest_path, {})
        digest = lambda p: hashlib.sha256(p.read_bytes()).hexdigest()  # noqa: E731
        updated, new_manifest = [], {}
        stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
        for rel in self._skill_files():
            src, dst, key = tpl / rel, self.ws / rel, rel.as_posix()
            src_hash = digest(src)
            new_manifest[key] = src_hash
            if not dst.exists():
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
                continue
            dst_hash = digest(dst)
            if dst_hash == src_hash:
                continue
            if manifest.get(key) == src_hash:
                continue  # il modello non è cambiato: la differenza è una tua modifica, resta com'è
            if manifest.get(key) != dst_hash:
                backup = self.data / "backup-skill" / stamp / rel   # modificato da te (o stato sconosciuto): copia di sicurezza
                backup.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(dst, backup)
            shutil.copy2(src, dst)
            updated.append(key)
        _write_json(manifest_path, new_manifest)
        return updated

    def update_skills(self, backup_tag: str | None = None) -> list[str]:
        """Aggiorna le skill e il manuale dal modello (sovrascrive SOLO .claude/skills e CLAUDE.md).
        Con backup_tag salva prima le versioni attuali in data/skill-precedenti/<tag>/, così niente va perso."""
        updated = []
        with _lock:
            tpl = self.cfg.template_dir
            if backup_tag:
                dest = self.data / "skill-precedenti" / re.sub(r"[^A-Za-z0-9._-]+", "-", backup_tag)
                for rel in [Path("CLAUDE.md"), Path(".claude")]:
                    src = self.ws / rel
                    try:
                        if src.is_dir():
                            shutil.copytree(src, dest / rel, dirs_exist_ok=True)
                        elif src.is_file():
                            (dest / rel).parent.mkdir(parents=True, exist_ok=True)
                            shutil.copy2(src, dest / rel)
                    except OSError:
                        pass
            for rel in [Path("CLAUDE.md")] + [p.relative_to(tpl) for p in (tpl / ".claude").rglob("*") if p.is_file()]:
                src, dst = tpl / rel, self.ws / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
                updated.append(str(rel))
        return updated

    # ----------------------------------------------------------------- brand
    def brand_dir(self, slug: str) -> Path:
        if is_hub(slug):
            return self.ws / slug
        if not re.fullmatch(r"[a-z0-9-]{1,40}", slug or "") or slug.startswith("_"):
            raise ValueError("Nome brand non valido")
        return self.ws / "brands" / slug

    def fasi_for(self, tipo: str) -> list[dict]:
        return FASI_ECOMMERCE if tipo == ECOMMERCE else [{**f, "skill": f.get("skill", f["id"])} for f in self.cfg.fasi]

    def tipo_of(self, slug: str) -> str:
        """Il mondo di un brand (o di un hub)."""
        if slug == HUB_ECOM:
            return ECOMMERCE
        if slug == HUB:
            return DIGITALE
        return ECOMMERCE if self.read_stato(slug).get("tipo") == ECOMMERCE else DIGITALE

    def metrics_path(self, slug: str) -> Path:
        return self.brand_dir(slug) / "09-crescita" / "metriche.csv"

    def read_brand_metrics(self, slug: str, today: date | None = None) -> dict:
        return read_metrics(self.metrics_path(slug), today, mondo(self.tipo_of(slug))["metriche"])

    def list_brands(self, tipo: str | None = None) -> list[dict]:
        out = []
        base = self.ws / "brands"
        if not base.exists():
            return out
        for d in sorted(base.iterdir()):
            if d.is_dir() and not d.name.startswith("_") and (d / "stato.yaml").exists():
                info = self.brand_info(d.name)
                if tipo is None or info["tipo"] == tipo:
                    out.append(info)
        return out

    def brand_info(self, slug: str) -> dict:
        d = self.brand_dir(slug)
        stato = self.read_stato(slug)
        tipo = ECOMMERCE if stato.get("tipo") == ECOMMERCE else DIGITALE
        fasi_cfg = self.fasi_for(tipo)
        fasi = []
        for f in fasi_cfg:
            s = (stato.get("fasi") or {}).get(f["id"]) or {}
            st = s.get("stato") if s.get("stato") in STATI_VALIDI else "da_fare"
            fasi.append({"id": f["id"], "nome": f["nome"], "stato": st, "nota": s.get("nota", ""), "skill": f.get("skill", f["id"])})
        fatte = sum(1 for f in fasi if f["stato"] == "fatto")
        return {
            "slug": slug,
            "nome": stato.get("nome") or slug,
            "tipo": tipo,
            "nicchia": stato.get("nicchia") or "",
            "handle": stato.get("handle") or "",
            "sito": stato.get("sito") or "",
            "fase_corrente": stato.get("fase_corrente") or (fasi[0]["id"] if fasi else ""),
            "fasi": fasi,
            "progresso": round(100 * fatte / len(fasi)) if fasi else 0,
            "obiettivo": stato.get("obiettivo") if isinstance(stato.get("obiettivo"), dict) else None,
            "cartella": str(d),
        }

    def read_stato(self, slug: str) -> dict:
        path = self.brand_dir(slug) / "stato.yaml"
        try:
            with open(path, "r", encoding="utf-8") as fh:
                return yaml.safe_load(fh) or {}
        except (FileNotFoundError, yaml.YAMLError):
            return {}

    def set_goal(self, slug: str, etichetta: str, metrica: str, target: Any) -> dict | None:
        """Imposta (o toglie, con target vuoto) l'obiettivo principale del brand in stato.yaml."""
        if is_hub(slug):
            raise ValueError("L'obiettivo si imposta su un brand")
        path = self.brand_dir(slug) / "stato.yaml"
        with _lock:
            stato = self.read_stato(slug)
            if not stato:
                raise ValueError("Brand non trovato")
            if target in (None, "", 0, "0"):
                stato.pop("obiettivo", None)
                goal = None
            else:
                if metrica not in mondo(self.tipo_of(slug))["metriche"]:
                    raise ValueError("Metrica non valida")
                value = float(target) if isinstance(target, (int, float)) else _num(str(target))
                if value is None:
                    raise ValueError("Il traguardo deve essere un numero")
                if value <= 0:
                    raise ValueError("Il traguardo deve essere maggiore di zero")
                goal = {"etichetta": etichetta.strip() or metrica, "metrica": metrica, "target": int(value) if value.is_integer() else value}
                stato["obiettivo"] = goal
            with open(path, "w", encoding="utf-8") as fh:
                yaml.safe_dump(stato, fh, allow_unicode=True, sort_keys=False)
        return goal

    def create_brand(self, nome: str, tipo: str = DIGITALE) -> dict:
        nome = (nome or "").strip()
        if not nome:
            raise ValueError("Dai un nome al brand (anche provvisorio)")
        tipo = ECOMMERCE if tipo == ECOMMERCE else DIGITALE
        fasi = self.fasi_for(tipo)
        with _lock:
            slug = base = slugify(nome)
            n = 2
            while (self.ws / "brands" / slug).exists() or is_hub(slug):
                slug, n = f"{base}-{n}", n + 1
            d = self.ws / "brands" / slug
            modello = "_modello-ecom" if tipo == ECOMMERCE else "_modello"
            tpl = self.ws / "brands" / modello
            if not tpl.exists():
                tpl = self.cfg.template_dir / "brands" / modello
            shutil.copytree(tpl, d)
            for f in fasi:
                (d / f["cartella"]).mkdir(exist_ok=True)
            stato = {
                "nome": nome,
                "slug": slug,
                "tipo": tipo,
                "creato": date.today().isoformat(),
                "nicchia": "",
                "handle": "",
                "fase_corrente": fasi[0]["id"] if fasi else "",
                "fasi": {f["id"]: {"stato": "da_fare", "nota": ""} for f in fasi},
            }
            if tipo == ECOMMERCE:
                stato["sito"] = ""
            with open(d / "stato.yaml", "w", encoding="utf-8") as fh:
                yaml.safe_dump(stato, fh, allow_unicode=True, sort_keys=False)
            _write_json(d / "task.json", [])
            if tipo == DIGITALE:
                self._setup_creative_vault(slug)
        return self.brand_info(slug)

    def _setup_creative_vault(self, slug: str) -> None:
        """Se il Creative Strategist è installato, crea il vault del brand copiando il modello _brand_."""
        for extra in self.cfg.cartelle_extra():
            src = extra / "_brand_"
            if src.is_dir():
                dst = extra / slug
                if not dst.exists():
                    try:
                        shutil.copytree(src, dst)
                    except OSError:
                        pass
                return

    # ----------------------------------------------------------------- task
    def _tasks_path(self, slug: str) -> Path:
        return self.brand_dir(slug) / "task.json"

    def list_tasks(self, slug: str) -> list[dict]:
        tasks = _read_json(self._tasks_path(slug), [])
        return [t for t in tasks if isinstance(t, dict)]

    def all_tasks(self) -> list[dict]:
        out = []
        for slug in [HUB, HUB_ECOM] + [b["slug"] for b in self.list_brands()]:
            for t in self.list_tasks(slug):
                out.append({**t, "brand": slug})
        return out

    def add_task(self, slug: str, testo: str, scadenza: str = "") -> dict:
        testo = (testo or "").strip()
        if not testo:
            raise ValueError("Task vuoto")
        with _lock:
            tasks = self.list_tasks(slug)
            task = {"id": uuid.uuid4().hex[:8], "testo": testo, "fatto": False,
                    "scadenza": scadenza, "creato": datetime.now().isoformat(timespec="minutes")}
            tasks.append(task)
            _write_json(self._tasks_path(slug), tasks)
        return task

    def update_task(self, slug: str, task_id: str, **changes: Any) -> dict | None:
        with _lock:
            tasks = self.list_tasks(slug)
            for t in tasks:
                if t.get("id") == task_id:
                    for k in ("testo", "fatto", "scadenza"):
                        if k in changes:
                            t[k] = changes[k]
                    _write_json(self._tasks_path(slug), tasks)
                    return t
        return None

    def delete_task(self, slug: str, task_id: str) -> bool:
        with _lock:
            tasks = self.list_tasks(slug)
            new = [t for t in tasks if t.get("id") != task_id]
            if len(new) == len(tasks):
                return False
            _write_json(self._tasks_path(slug), new)
            return True

    # ------------------------------------------------------- chat e sessioni
    def append_chat(self, slug: str, ruolo: str, testo: str, **extra: Any) -> None:
        path = self.data / "chat" / f"{slug}.jsonl"
        path.parent.mkdir(parents=True, exist_ok=True)
        rec = {"ts": time.time(), "ruolo": ruolo, "testo": testo, **extra}
        with _lock, open(path, "a", encoding="utf-8") as fh:
            fh.write(json.dumps(rec, ensure_ascii=False) + "\n")

    def history(self, slug: str, limit: int = 200) -> list[dict]:
        path = self.data / "chat" / f"{slug}.jsonl"
        if not path.exists():
            return []
        lines = path.read_text(encoding="utf-8").splitlines()[-limit:]
        out = []
        for line in lines:
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                continue
        return out

    def get_session(self, slug: str) -> str | None:
        return _read_json(self.data / "sessioni.json", {}).get(slug)

    def set_session(self, slug: str, session_id: str | None) -> None:
        with _lock:
            sessions = _read_json(self.data / "sessioni.json", {})
            if session_id:
                sessions[slug] = session_id
            else:
                sessions.pop(slug, None)
            _write_json(self.data / "sessioni.json", sessions)

    def overview(self, slug: str) -> dict:
        """Dati per la plancia: un brand oppure (slug = hub del mondo) tutti i brand di quel mondo."""
        today = date.today().isoformat()
        tipo = self.tipo_of(slug)
        m_def = mondo(tipo)
        if is_hub(slug):
            brands = self.list_brands(tipo)
            for b in brands:
                tasks = self.list_tasks(b["slug"])
                b["task_aperti"] = sum(1 for t in tasks if not t.get("fatto"))
                b["contenuti_oggi"] = (self.brand_dir(b["slug"]) / m_def["cartella_contenuti"] / today).is_dir()
            totali: dict[str, float] = {}
            precedenti: dict[str, float] = {}
            serie: list[dict] = []
            for b in brands:
                m = self.read_brand_metrics(b["slug"])
                b["metriche7"] = m["ultimi7"]
                for k, v in m["ultimi7"].items():
                    totali[k] = totali.get(k, 0) + v
                for k, v in m["precedenti7"].items():
                    precedenti[k] = precedenti.get(k, 0) + v
                if m["disponibili"]:
                    if not serie:
                        serie = [{"data": p["data"]} for p in m["serie"]]
                    for i, p in enumerate(m["serie"]):
                        for k, v in p.items():
                            if k != "data":
                                serie[i][k] = serie[i].get(k, 0) + v
            brief = self.ws / slug / "brief" / f"{today}.md"
            hub_tasks = [t for t in self.all_tasks() if not t.get("fatto") and (t["brand"] == slug or t["brand"] in {b["slug"] for b in brands})]
            return {
                "tipo": "hub",
                "mondo": tipo,
                "brands": brands,
                "task": hub_tasks[:12],
                "brief_oggi": brief.read_text(encoding="utf-8", errors="replace") if brief.exists() else "",
                "metriche": {"disponibili": bool(serie), "ultimi7": totali, "precedenti7": precedenti, "serie": serie,
                             "colonne": sorted({k for p in serie for k in p if k != "data"})},
            }
        d = self.brand_dir(slug)
        info = self.brand_info(slug)
        files = sorted(self.list_files(slug), key=lambda f: f["modificato"], reverse=True)
        today_dir = d / m_def["cartella_contenuti"] / today
        contenuti = sorted(p.name for p in today_dir.iterdir() if p.is_file()) if today_dir.is_dir() else []
        return {
            "tipo": "brand",
            "mondo": tipo,
            "brand": info,
            "task": self.list_tasks(slug),
            "metriche": self.read_brand_metrics(slug),
            "decisioni": read_decisions(d / "decisioni.md"),
            "recenti": [f for f in files if f["nome"] not in ("stato.yaml", "task.json")][:6],
            "contenuti_oggi": contenuti,
            "cartella_contenuti": m_def["cartella_contenuti"],
            "oggi": today,
        }

    # ------------------------------------------------------------------ file
    def safe_path(self, rel: str) -> Path:
        """Risolve un percorso relativo al workspace impedendo di uscirne."""
        target = (self.ws / rel).resolve()
        ws = self.ws.resolve()
        if target != ws and ws not in target.parents:
            raise ValueError("Percorso fuori dal workspace")
        return target

    def list_files(self, slug: str, max_files: int = 400) -> list[dict]:
        d = self.brand_dir(slug)
        out = []
        if not d.exists():
            return out
        ws = self.ws.resolve()
        for p in sorted(d.rglob("*")):
            if len(out) >= max_files:
                break
            if p.is_file() and not p.name.startswith(".") and p.suffix != ".tmp":
                out.append({
                    "percorso": str(p.resolve().relative_to(ws)).replace("\\", "/"),
                    "nome": p.name,
                    "cartella": str(p.parent.resolve().relative_to(d.resolve())).replace("\\", "/"),
                    "dimensione": p.stat().st_size,
                    "modificato": p.stat().st_mtime,
                })
        return out


# ------------------------------------------------------------------ panoramica
METRICHE = METRICHE_DIGITALE   # compatibilità: le metriche dei prodotti digitali


def _num(value: str) -> float | None:
    value = (value or "").strip().replace("€", "").replace(" ", "")
    if not value:
        return None
    if "," in value and "." in value:
        value = value.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d{1,3}(\.\d{3})+", value):   # 1.000 = mille (formato italiano)
        value = value.replace(".", "")
    else:
        value = value.replace(",", ".")
    try:
        return float(value)
    except ValueError:
        return None


def _parse_date(value: str) -> date | None:
    value = (value or "").strip()
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y"):
        try:
            return datetime.strptime(value, fmt).date()
        except ValueError:
            continue
    return None


def read_metrics(path: Path, today: date | None = None, metriche: dict | None = None) -> dict:
    """Legge 09-crescita/metriche.csv (separatore , o ;) e restituisce totali ultimi 7 giorni, settimana prima e
    serie giornaliera degli ultimi 28 giorni. Colonne riconosciute anche con nomi diversi (vedi METRICHE)."""
    today = today or date.today()
    empty = {"disponibili": False, "ultimi7": {}, "precedenti7": {}, "ultimi28": {}, "precedenti28": {},
             "serie": [], "righe": 0, "giorni": [], "colonne": [], "totali": {}}
    if not path.exists():
        return empty
    text = path.read_text(encoding="utf-8-sig", errors="replace")
    if not text.strip():
        return empty
    dialect = csv.excel
    try:
        dialect = csv.Sniffer().sniff(text.splitlines()[0], delimiters=",;\t")
    except csv.Error:
        pass
    reader = csv.DictReader(text.splitlines(), dialect=dialect)
    cols: dict[str, str] = {}
    date_col = None
    for name in reader.fieldnames or []:
        low = (name or "").strip().lower()
        if low in ("data", "date", "giorno"):
            date_col = name
        for key, aliases in (metriche or METRICHE).items():
            if (low in aliases or low == key) and key not in cols:
                cols[key] = name
    if not date_col or not cols:
        return empty
    per_day: dict[date, dict[str, float]] = {}
    rows = 0
    for row in reader:
        d = _parse_date(row.get(date_col, ""))
        if not d:
            continue
        rows += 1
        bucket = per_day.setdefault(d, {})
        for key, col in cols.items():
            n = _num(row.get(col, ""))
            if n is not None:
                bucket[key] = bucket.get(key, 0) + n

    def total(start: date, end: date) -> dict:
        out: dict[str, float] = {}
        for d, vals in per_day.items():
            if start <= d <= end:
                for k, v in vals.items():
                    out[k] = out.get(k, 0) + v
        return out

    serie = []
    for i in range(27, -1, -1):
        d = today - timedelta(days=i)
        serie.append({"data": d.isoformat(), **per_day.get(d, {})})
    return {
        "disponibili": True,
        "colonne": list(cols.keys()),
        "ultimi7": total(today - timedelta(days=6), today),
        "precedenti7": total(today - timedelta(days=13), today - timedelta(days=7)),
        "ultimi28": total(today - timedelta(days=27), today),
        "precedenti28": total(today - timedelta(days=55), today - timedelta(days=28)),
        "serie": serie,
        "righe": rows,
        "giorni": [d.isoformat() for d in sorted(per_day)],
        "totali": total(date.min, date.max),
    }


def read_decisions(path: Path, limit: int = 5) -> list[dict]:
    if not path.exists():
        return []
    out = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) >= 2 and cells[0] and not cells[0].startswith("-") and cells[0].lower() != "data":
            out.append({"data": cells[0], "decisione": cells[1], "perche": cells[2] if len(cells) > 2 else ""})
    return out[-limit:][::-1]


