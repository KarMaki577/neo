"""Workspace, brand, task, cronologia chat e sessioni: tutto su file di testo, niente database."""
from __future__ import annotations

import json
import re
import shutil
import threading
import time
import unicodedata
import uuid
from datetime import date, datetime
from pathlib import Path
from typing import Any

import yaml

from .config import Config

HUB = "hub"  # conversazione generale, non legata a un brand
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
                # aggiunge eventuali file nuovi del modello (es. skill aggiornate) senza toccare quelli esistenti
                for src in tpl.rglob("*"):
                    rel = src.relative_to(tpl)
                    dst = self.ws / rel
                    if src.is_dir():
                        dst.mkdir(parents=True, exist_ok=True)
                    elif not dst.exists():
                        dst.parent.mkdir(parents=True, exist_ok=True)
                        shutil.copy2(src, dst)
            (self.ws / "brands").mkdir(exist_ok=True)
            hub_tasks = self.ws / "hub" / "task.json"
            if not hub_tasks.exists():
                _write_json(hub_tasks, [])

    def update_skills(self) -> list[str]:
        """Aggiorna le skill e il manuale dal modello (sovrascrive SOLO .claude/skills e CLAUDE.md)."""
        updated = []
        with _lock:
            tpl = self.cfg.template_dir
            for rel in [Path("CLAUDE.md")] + [p.relative_to(tpl) for p in (tpl / ".claude").rglob("*") if p.is_file()]:
                src, dst = tpl / rel, self.ws / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(src, dst)
                updated.append(str(rel))
        return updated

    # ----------------------------------------------------------------- brand
    def brand_dir(self, slug: str) -> Path:
        if slug == HUB:
            return self.ws / "hub"
        if not re.fullmatch(r"[a-z0-9-]{1,40}", slug or "") or slug.startswith("_"):
            raise ValueError("Nome brand non valido")
        return self.ws / "brands" / slug

    def list_brands(self) -> list[dict]:
        out = []
        base = self.ws / "brands"
        if not base.exists():
            return out
        for d in sorted(base.iterdir()):
            if d.is_dir() and not d.name.startswith("_") and (d / "stato.yaml").exists():
                out.append(self.brand_info(d.name))
        return out

    def brand_info(self, slug: str) -> dict:
        d = self.brand_dir(slug)
        stato = self.read_stato(slug)
        fasi_cfg = self.cfg.fasi
        fasi = []
        for f in fasi_cfg:
            s = (stato.get("fasi") or {}).get(f["id"]) or {}
            st = s.get("stato") if s.get("stato") in STATI_VALIDI else "da_fare"
            fasi.append({"id": f["id"], "nome": f["nome"], "stato": st, "nota": s.get("nota", "")})
        fatte = sum(1 for f in fasi if f["stato"] == "fatto")
        return {
            "slug": slug,
            "nome": stato.get("nome") or slug,
            "nicchia": stato.get("nicchia") or "",
            "handle": stato.get("handle") or "",
            "fase_corrente": stato.get("fase_corrente") or (fasi[0]["id"] if fasi else ""),
            "fasi": fasi,
            "progresso": round(100 * fatte / len(fasi)) if fasi else 0,
            "cartella": str(d),
        }

    def read_stato(self, slug: str) -> dict:
        path = self.brand_dir(slug) / "stato.yaml"
        try:
            with open(path, "r", encoding="utf-8") as fh:
                return yaml.safe_load(fh) or {}
        except (FileNotFoundError, yaml.YAMLError):
            return {}

    def create_brand(self, nome: str) -> dict:
        nome = (nome or "").strip()
        if not nome:
            raise ValueError("Dai un nome al brand (anche provvisorio)")
        with _lock:
            slug = base = slugify(nome)
            n = 2
            while (self.ws / "brands" / slug).exists():
                slug, n = f"{base}-{n}", n + 1
            d = self.ws / "brands" / slug
            tpl = self.ws / "brands" / "_modello"
            if not tpl.exists():
                tpl = self.cfg.template_dir / "brands" / "_modello"
            shutil.copytree(tpl, d)
            for f in self.cfg.fasi:
                (d / f["cartella"]).mkdir(exist_ok=True)
            stato = {
                "nome": nome,
                "slug": slug,
                "creato": date.today().isoformat(),
                "nicchia": "",
                "handle": "",
                "fase_corrente": self.cfg.fasi[0]["id"] if self.cfg.fasi else "",
                "fasi": {f["id"]: {"stato": "da_fare", "nota": ""} for f in self.cfg.fasi},
            }
            with open(d / "stato.yaml", "w", encoding="utf-8") as fh:
                yaml.safe_dump(stato, fh, allow_unicode=True, sort_keys=False)
            _write_json(d / "task.json", [])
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
        for slug in [HUB] + [b["slug"] for b in self.list_brands()]:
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
