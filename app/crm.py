"""CRM di ogni brand: contatti, stadio nella pipeline, valore, prossima azione. Tutto in brands/<slug>/crm.json.

Gli stadi dipendono dal mondo (prodotti digitali o e-commerce, vedi mondi.py). Neo (il cervello) può leggere e
scrivere lo stesso file: il formato è spiegato nel manuale del workspace.
"""
from __future__ import annotations

import csv
import io
import json
import re
import threading
import uuid
from datetime import date, datetime
from pathlib import Path
from typing import Any

from .mondi import is_hub, mondo
from .store import Store, _num, _parse_date

_lock = threading.RLock()
CAMPI = ("nome", "handle", "email", "telefono", "fonte", "stadio", "valore", "acquisti", "prodotti", "tag", "note",
         "prossima_azione", "data_azione")
FONTI = ("Instagram DM", "Commento keyword", "TikTok", "Email / newsletter", "Ads", "Sito", "Passaparola", "Altro")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def _path(store: Store, slug: str) -> Path:
    if is_hub(slug):
        raise ValueError("Il CRM appartiene a un brand: scegline uno.")
    return store.brand_dir(slug) / "crm.json"


def _read(store: Store, slug: str) -> list[dict]:
    try:
        data = json.loads(_path(store, slug).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    items = data.get("contatti") if isinstance(data, dict) else data
    return [c for c in (items or []) if isinstance(c, dict)]


def _write(store: Store, slug: str, items: list[dict]) -> None:
    path = _path(store, slug)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps({"contatti": items}, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(path)


def stadi(tipo: str) -> list[dict]:
    return mondo(tipo)["stadi_crm"]


def _clean(fields: dict, tipo: str, partial: bool = False) -> dict:
    out: dict[str, Any] = {}
    ids = [s["id"] for s in stadi(tipo)]
    for k in CAMPI:
        if k not in fields:
            continue
        v = fields[k]
        if k in ("valore",):
            n = v if isinstance(v, (int, float)) else _num(str(v or ""))
            if v not in (None, "") and (n is None or n < 0):
                raise ValueError("Il valore deve essere un numero positivo")
            out[k] = round(float(n or 0), 2)
        elif k == "acquisti":
            try:
                out[k] = max(0, int(float(str(v or 0).replace(",", "."))))
            except ValueError:
                raise ValueError("Gli acquisti devono essere un numero") from None
        elif k in ("prodotti", "tag"):
            if isinstance(v, str):
                v = [x.strip() for x in v.split(",")]
            out[k] = [str(x).strip()[:60] for x in (v or []) if str(x).strip()][:20]
        elif k == "stadio":
            if v not in ids:
                raise ValueError("Stadio non valido")
            out[k] = v
        elif k == "data_azione":
            if v in (None, ""):
                out[k] = ""
            else:
                d = _parse_date(str(v))
                if not d:
                    raise ValueError("Data della prossima azione non valida")
                out[k] = d.isoformat()
        elif k == "email":
            v = str(v or "").strip().lower()
            if v and not EMAIL_RE.match(v):
                raise ValueError("Email non valida")
            out[k] = v
        else:
            out[k] = str(v or "").strip()[:2000 if k == "note" else 200]
    if not partial:
        if not (out.get("nome") or out.get("handle") or out.get("email")):
            raise ValueError("Serve almeno un nome, un @handle o un'email")
        out.setdefault("stadio", ids[0])
    return out


def list_contacts(store: Store, slug: str) -> list[dict]:
    return _read(store, slug)


def add(store: Store, slug: str, fields: dict) -> dict:
    tipo = store.tipo_of(slug)
    clean = _clean(fields, tipo)
    now = datetime.now().isoformat(timespec="minutes")
    c = {"id": uuid.uuid4().hex[:8], "nome": "", "handle": "", "email": "", "telefono": "", "fonte": "", "valore": 0.0,
         "acquisti": 0, "prodotti": [], "tag": [], "note": "", "prossima_azione": "", "data_azione": "",
         **clean, "creato": now, "aggiornato": now, "storico": [{"data": now, "evento": "Contatto creato"}]}
    with _lock:
        items = _read(store, slug)
        items.append(c)
        _write(store, slug, items)
    return c


def update(store: Store, slug: str, cid: str, fields: dict) -> dict | None:
    tipo = store.tipo_of(slug)
    clean = _clean(fields, tipo, partial=True)
    names = {s["id"]: s["nome"] for s in stadi(tipo)}
    with _lock:
        items = _read(store, slug)
        for c in items:
            if c.get("id") == cid:
                now = datetime.now().isoformat(timespec="minutes")
                if "stadio" in clean and clean["stadio"] != c.get("stadio"):
                    c.setdefault("storico", []).append({"data": now, "evento": f"Spostato in {names.get(clean['stadio'], clean['stadio'])}"})
                c.update(clean)
                c["aggiornato"] = now
                c["storico"] = (c.get("storico") or [])[-50:]
                _write(store, slug, items)
                return c
    return None


def delete(store: Store, slug: str, cid: str) -> bool:
    with _lock:
        items = _read(store, slug)
        new = [c for c in items if c.get("id") != cid]
        if len(new) == len(items):
            return False
        _write(store, slug, new)
        return True


def record_purchase(store: Store, slug: str, nome: str, email: str, importo: float, prodotto: str = "", fonte: str = "") -> dict | None:
    """Un ordine (e-commerce) aggiorna da solo il cliente nel CRM: lo crea se non c'è, conta acquisti e valore."""
    nome, email = (nome or "").strip(), (email or "").strip().lower()
    if not (nome or email):
        return None
    tipo = store.tipo_of(slug)
    ids = [s["id"] for s in stadi(tipo)]
    with _lock:
        items = _read(store, slug)
        c = next((x for x in items if email and x.get("email") == email), None) or \
            next((x for x in items if not email and nome and x.get("nome", "").lower() == nome.lower()), None)
        now = datetime.now().isoformat(timespec="minutes")
        if not c:
            c = {"id": uuid.uuid4().hex[:8], "nome": nome, "handle": "", "email": email if EMAIL_RE.match(email or "") else "",
                 "telefono": "", "fonte": fonte or "Sito", "valore": 0.0, "acquisti": 0, "prodotti": [], "tag": [], "note": "",
                 "prossima_azione": "", "data_azione": "", "stadio": "cliente", "creato": now, "aggiornato": now,
                 "storico": [{"data": now, "evento": "Creato da un ordine"}]}
            items.append(c)
        c["acquisti"] = int(c.get("acquisti") or 0) + 1
        c["valore"] = round(float(c.get("valore") or 0) + float(importo or 0), 2)
        if prodotto and prodotto not in (c.get("prodotti") or []):
            c.setdefault("prodotti", []).append(prodotto[:60])
        if c.get("stadio") not in ("vip", "problema"):
            c["stadio"] = "ricorrente" if c["acquisti"] >= 2 and "ricorrente" in ids else "cliente"
        c.setdefault("storico", []).append({"data": now, "evento": f"Ordine da {importo:.2f} €" + (f" ({prodotto})" if prodotto else "")})
        c["storico"] = c["storico"][-50:]
        c["aggiornato"] = now
        _write(store, slug, items)
    return c


def flag_problem(store: Store, slug: str, nome: str, email: str, evento: str) -> dict | None:
    """Un ordine finito in problema/reso/rimborso porta il cliente nello stadio «problema» con un follow-up per oggi."""
    nome, email = (nome or "").strip(), (email or "").strip().lower()
    if not (nome or email) or "problema" not in {s["id"] for s in stadi(store.tipo_of(slug))}:
        return None
    with _lock:
        items = _read(store, slug)
        c = next((x for x in items if email and x.get("email") == email), None) or \
            next((x for x in items if nome and x.get("nome", "").lower() == nome.lower()), None)
        if not c:
            return None
        now = datetime.now().isoformat(timespec="minutes")
        if c.get("stadio") != "problema":
            c["stadio_prima"] = c.get("stadio")
            c["stadio"] = "problema"
        c["prossima_azione"] = c.get("prossima_azione") or f"Risolvere: {evento.lower()}"
        c["data_azione"] = c.get("data_azione") or date.today().isoformat()
        c.setdefault("storico", []).append({"data": now, "evento": evento})
        c["storico"] = c["storico"][-50:]
        c["aggiornato"] = now
        _write(store, slug, items)
    return c


# ------------------------------------------------------------------ riepilogo
CLIENTI = ("cliente", "ricorrente", "vip")


def summary(items: list[dict], tipo: str, today: date | None = None) -> dict:
    today = today or date.today()
    per = {s["id"]: 0 for s in stadi(tipo)}
    clienti = ricorrenti = scaduti = oggi = 0
    valore = 0.0
    for c in items:
        st = c.get("stadio")
        if st in per:
            per[st] += 1
        n = int(c.get("acquisti") or 0)
        if st in CLIENTI or n > 0:
            clienti += 1
            valore += float(c.get("valore") or 0)
            if n >= 2 or st in ("ricorrente", "vip"):
                ricorrenti += 1
        d = _parse_date(c.get("data_azione") or "")
        if d and st != "perso":
            if d < today:
                scaduti += 1
            elif d == today:
                oggi += 1
    return {"contatti": len(items), "per_stadio": per, "clienti": clienti, "ricorrenti": ricorrenti,
            "valore": round(valore, 2), "ltv": round(valore / clienti, 2) if clienti else None,
            "scaduti": scaduti, "oggi": oggi,
            "conversione": round(clienti / len(items) * 100, 1) if items else None}


def summary_many(store: Store, slugs: list[str], tipo: str, today: date | None = None) -> dict:
    items: list[dict] = []
    for s in slugs:
        try:
            items += _read(store, s)
        except ValueError:
            continue
    return summary(items, tipo, today)


def board(store: Store, slug: str, today: date | None = None) -> dict:
    """Dati per la sezione CRM: un brand oppure (hub) tutti i brand del mondo."""
    today = today or date.today()
    tipo = store.tipo_of(slug)
    if is_hub(slug):
        items = []
        for b in store.list_brands(tipo):
            for c in _read(store, b["slug"]):
                items.append({**c, "brand": b["slug"], "brand_nome": b["nome"]})
    else:
        items = [{**c, "brand": slug} for c in _read(store, slug)]
    azioni = sorted([c for c in items if c.get("data_azione") and c.get("stadio") != "perso"
                     and (_parse_date(c["data_azione"]) or today) <= today], key=lambda c: c["data_azione"])
    return {"slug": slug, "mondo": tipo, "hub": is_hub(slug), "stadi": stadi(tipo), "fonti": list(FONTI), "contatti": items,
            "riepilogo": summary(items, tipo, today), "azioni": azioni[:30], "oggi": today.isoformat()}


# ------------------------------------------------------------------ import / export
ALIAS = {
    "nome": ("nome", "name", "full name", "first name", "nome completo", "billing name", "cliente", "customer"),
    "email": ("email", "e-mail", "mail", "email address"),
    "handle": ("handle", "instagram", "username", "ig", "profilo"),
    "telefono": ("telefono", "phone", "cellulare", "tel"),
    "fonte": ("fonte", "source", "origine"),
    "valore": ("valore", "total spent", "spesa totale", "totale speso", "ltv"),
    "acquisti": ("acquisti", "orders", "total orders", "ordini"),
    "tag": ("tag", "tags", "etichette"),
    "note": ("note", "notes"),
}


def import_csv(store: Store, slug: str, text: str, stadio: str | None = None) -> dict:
    """Importa contatti da un CSV (export di ManyChat, Kit, Shopify, Google Sheets...). Salta i doppioni per email/handle."""
    tipo = store.tipo_of(slug)
    text = (text or "").lstrip("﻿")
    if not text.strip():
        raise ValueError("Il file è vuoto")
    try:
        dialect = csv.Sniffer().sniff(text.splitlines()[0], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    cols: dict[str, str] = {}
    for name in reader.fieldnames or []:
        low = (name or "").strip().lower()
        for key, aliases in ALIAS.items():
            if low in aliases and key not in cols:
                cols[key] = name
    if not cols:
        raise ValueError("Non trovo colonne riconoscibili (nome, email, handle...)")
    ids = [s["id"] for s in stadi(tipo)]
    stadio = stadio if stadio in ids else ids[0]
    added = skipped = 0
    with _lock:
        items = _read(store, slug)
        seen = {c.get("email") for c in items if c.get("email")} | {c.get("handle", "").lower() for c in items if c.get("handle")}
        now = datetime.now().isoformat(timespec="minutes")
        for row in reader:
            f = {k: (row.get(col) or "").strip() for k, col in cols.items()}
            if not (f.get("nome") or f.get("email") or f.get("handle")):
                continue
            key_email, key_handle = f.get("email", "").lower(), f.get("handle", "").lower()
            if (key_email and key_email in seen) or (key_handle and key_handle in seen):
                skipped += 1
                continue
            try:
                clean = _clean({**f, "stadio": stadio}, tipo)
            except ValueError:
                clean = _clean({k: v for k, v in {**f, "stadio": stadio}.items() if k != "email"}, tipo)
            if clean.get("acquisti") or clean.get("valore"):
                clean["stadio"] = "ricorrente" if (clean.get("acquisti") or 0) >= 2 and "ricorrente" in ids else "cliente"
            items.append({"id": uuid.uuid4().hex[:8], "nome": "", "handle": "", "email": "", "telefono": "", "fonte": "",
                          "valore": 0.0, "acquisti": 0, "prodotti": [], "tag": [], "note": "", "prossima_azione": "",
                          "data_azione": "", **clean, "creato": now, "aggiornato": now,
                          "storico": [{"data": now, "evento": "Importato da file"}]})
            seen |= {key_email, key_handle} - {""}
            added += 1
        _write(store, slug, items)
    return {"aggiunti": added, "doppioni": skipped}


def export_csv(store: Store, slug: str) -> str:
    tipo = store.tipo_of(slug)
    names = {s["id"]: s["nome"] for s in stadi(tipo)}
    out = io.StringIO()
    w = csv.writer(out)
    w.writerow(["nome", "handle", "email", "telefono", "fonte", "stadio", "valore", "acquisti", "prodotti", "tag",
                "prossima_azione", "data_azione", "note", "creato"])
    for c in _read(store, slug):
        w.writerow([c.get("nome", ""), c.get("handle", ""), c.get("email", ""), c.get("telefono", ""), c.get("fonte", ""),
                    names.get(c.get("stadio"), c.get("stadio", "")), c.get("valore", 0), c.get("acquisti", 0),
                    ", ".join(c.get("prodotti") or []), ", ".join(c.get("tag") or []), c.get("prossima_azione", ""),
                    c.get("data_azione", ""), c.get("note", ""), c.get("creato", "")])
    return out.getvalue()
