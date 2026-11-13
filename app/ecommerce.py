"""E-commerce: ordini e spedizioni, sito/store. Tutto su file nella cartella del brand.

  07-spedizioni/ordini.json          ordini con corriere, tracking, stato, date
  07-spedizioni/impostazioni.json    soglie (giorni per considerare un ordine in ritardo o fermo)
  03-sito/sito.json                  indirizzo, piattaforma, checklist dello store
"""
from __future__ import annotations

import csv
import io
import json
import re
import threading
import uuid
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import quote

import yaml

from . import crm
from .mondi import ECOMMERCE, is_hub
from .store import Store, _num, _parse_date

_lock = threading.RLock()

STATI_ORDINE = [
    {"id": "da_evadere", "nome": "Da evadere", "desc": "pagato, non ancora spedito"},
    {"id": "spedito", "nome": "Spedito", "desc": "in viaggio verso il cliente"},
    {"id": "consegnato", "nome": "Consegnato", "desc": "arrivato"},
    {"id": "problema", "nome": "Problema", "desc": "giacenza, smarrito, indirizzo sbagliato, reclamo"},
    {"id": "reso", "nome": "Reso", "desc": "il cliente lo sta rimandando indietro"},
    {"id": "rimborsato", "nome": "Rimborsato", "desc": "soldi restituiti"},
    {"id": "annullato", "nome": "Annullato", "desc": "ordine cancellato"},
]
STATI_ID = [s["id"] for s in STATI_ORDINE]
CORRIERI = ["BRT", "GLS", "SDA", "Poste Italiane", "DHL", "UPS", "InPost", "FedEx / TNT", "YunExpress", "4PX", "Cainiao", "Altro"]
PREDEFINITE = {"soglia_ritardo": 10, "soglia_evasione": 2}


def tracking_url(numero: str) -> str:
    """Link universale (17TRACK riconosce da solo quasi tutti i corrieri)."""
    return f"https://t.17track.net/it#nums={quote(numero.strip())}" if numero and numero.strip() else ""


def _dir(store: Store, slug: str) -> Path:
    if is_hub(slug):
        raise ValueError("Gli ordini appartengono a uno store: scegline uno.")
    if store.tipo_of(slug) != ECOMMERCE:
        raise ValueError("Questa sezione è per gli store e-commerce.")
    return store.brand_dir(slug) / "07-spedizioni"


def _read(store: Store, slug: str) -> list[dict]:
    try:
        data = json.loads((_dir(store, slug) / "ordini.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    items = data.get("ordini") if isinstance(data, dict) else data
    return [o for o in (items or []) if isinstance(o, dict)]


def _write(store: Store, slug: str, items: list[dict]) -> None:
    d = _dir(store, slug)
    d.mkdir(parents=True, exist_ok=True)
    tmp = d / "ordini.json.tmp"
    tmp.write_text(json.dumps({"ordini": items}, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(d / "ordini.json")


def settings(store: Store, slug: str) -> dict:
    try:
        data = json.loads((_dir(store, slug) / "impostazioni.json").read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        data = {}
    return {**PREDEFINITE, **{k: v for k, v in data.items() if k in PREDEFINITE}}


def save_settings(store: Store, slug: str, changes: dict) -> dict:
    s = settings(store, slug)
    for k in PREDEFINITE:
        if k in changes:
            try:
                v = int(changes[k])
            except (TypeError, ValueError):
                raise ValueError("Le soglie sono numeri di giorni") from None
            if not 1 <= v <= 90:
                raise ValueError("Le soglie vanno da 1 a 90 giorni")
            s[k] = v
    d = _dir(store, slug)
    d.mkdir(parents=True, exist_ok=True)
    (d / "impostazioni.json").write_text(json.dumps(s, indent=2), encoding="utf-8")
    return s


def _clean(fields: dict, partial: bool = False) -> dict:
    out: dict[str, Any] = {}
    for k in ("numero", "cliente", "email", "prodotto", "corriere", "tracking", "note", "indirizzo"):
        if k in fields:
            out[k] = str(fields[k] or "").strip()[:500 if k in ("note", "indirizzo") else 120]
    if "email" in out and out["email"] and not crm.EMAIL_RE.match(out["email"]):
        raise ValueError("Email non valida")
    for k in ("importo", "costo"):
        if k in fields:
            n = fields[k] if isinstance(fields[k], (int, float)) else _num(str(fields[k] or ""))
            if fields[k] not in (None, "") and (n is None or n < 0):
                raise ValueError(f"{k.capitalize()} non valido")
            out[k] = round(float(n or 0), 2)
    if "quantita" in fields:
        try:
            out["quantita"] = max(1, int(float(str(fields["quantita"] or 1))))
        except ValueError:
            raise ValueError("Quantità non valida") from None
    for k in ("data", "data_spedizione", "data_consegna"):
        if k in fields:
            if fields[k] in (None, ""):
                out[k] = ""
            else:
                d = _parse_date(str(fields[k]))
                if not d:
                    raise ValueError("Data non valida")
                out[k] = d.isoformat()
    if "stato" in fields:
        if fields["stato"] not in STATI_ID:
            raise ValueError("Stato non valido")
        out["stato"] = fields["stato"]
    if not partial:
        if not (out.get("cliente") or out.get("numero") or out.get("prodotto")):
            raise ValueError("Serve almeno il numero d'ordine, il cliente o il prodotto")
        out.setdefault("data", date.today().isoformat())
        out.setdefault("stato", "da_evadere")
    return out


def _auto_dates(o: dict) -> None:
    today = date.today().isoformat()
    if o.get("stato") in ("spedito", "consegnato") and not o.get("data_spedizione"):
        o["data_spedizione"] = today
    if o.get("stato") == "consegnato" and not o.get("data_consegna"):
        o["data_consegna"] = today


def add_order(store: Store, slug: str, fields: dict, to_crm: bool = True) -> dict:
    clean = _clean(fields)
    now = datetime.now().isoformat(timespec="minutes")
    o = {"id": uuid.uuid4().hex[:8], "numero": "", "cliente": "", "email": "", "prodotto": "", "quantita": 1, "importo": 0.0,
         "costo": 0.0, "corriere": "", "tracking": "", "data_spedizione": "", "data_consegna": "", "note": "", "indirizzo": "",
         **clean, "creato": now, "storico": [{"data": now, "evento": "Ordine registrato"}]}
    _auto_dates(o)
    with _lock:
        items = _read(store, slug)
        items.append(o)
        _write(store, slug, items)
    if to_crm and o["stato"] != "annullato":
        crm.record_purchase(store, slug, o["cliente"], o["email"], o["importo"], o["prodotto"])
    return o


def update_order(store: Store, slug: str, oid: str, fields: dict) -> dict | None:
    clean = _clean(fields, partial=True)
    names = {s["id"]: s["nome"] for s in STATI_ORDINE}
    with _lock:
        items = _read(store, slug)
        for o in items:
            if o.get("id") == oid:
                now = datetime.now().isoformat(timespec="minutes")
                if "stato" in clean and clean["stato"] != o.get("stato"):
                    o.setdefault("storico", []).append({"data": now, "evento": names.get(clean["stato"], clean["stato"])})
                if clean.get("tracking") and clean["tracking"] != o.get("tracking"):
                    o.setdefault("storico", []).append({"data": now, "evento": f"Tracking {clean['tracking']}"})
                cambiato = "stato" in clean and clean["stato"] != o.get("stato")
                o.update(clean)
                _auto_dates(o)
                o["storico"] = (o.get("storico") or [])[-30:]
                _write(store, slug, items)
                if cambiato and o["stato"] in ("problema", "reso", "rimborsato"):
                    try:
                        crm.flag_problem(store, slug, o.get("cliente", ""), o.get("email", ""),
                                         f"Ordine {o.get('numero') or o['id']}: {names.get(o['stato'], o['stato']).lower()}")
                    except ValueError:
                        pass
                return o
    return None


def delete_order(store: Store, slug: str, oid: str) -> bool:
    with _lock:
        items = _read(store, slug)
        new = [o for o in items if o.get("id") != oid]
        if len(new) == len(items):
            return False
        _write(store, slug, new)
        return True


def enrich(o: dict, cfg: dict, today: date) -> dict:
    """Aggiunge i campi calcolati: giorni in viaggio, in ritardo, fermo, link di tracking."""
    d0 = _parse_date(o.get("data") or "")
    ds = _parse_date(o.get("data_spedizione") or "")
    dc = _parse_date(o.get("data_consegna") or "")
    viaggio = (today - ds).days if ds and o.get("stato") == "spedito" else None
    attesa = (today - d0).days if d0 and o.get("stato") == "da_evadere" else None
    return {**o, "tracking_url": tracking_url(o.get("tracking", "")),
            "giorni_viaggio": viaggio, "giorni_attesa": attesa,
            "giorni_consegna": (dc - d0).days if dc and d0 else None,
            "in_ritardo": bool(viaggio is not None and viaggio > cfg["soglia_ritardo"]),
            "fermo": bool(attesa is not None and attesa > cfg["soglia_evasione"])}


def orders_summary(items: list[dict], cfg: dict, today: date, start: date | None = None, end: date | None = None) -> dict:
    rich = [enrich(o, cfg, today) for o in items]
    in_periodo = lambda o, f="data": (lambda d: d is not None and (start is None or start <= d) and (end is None or d <= end))(_parse_date(o.get(f) or ""))  # noqa: E731
    consegnati = [o for o in rich if o.get("stato") == "consegnato" and in_periodo(o, "data_consegna")]
    tempi = [o["giorni_consegna"] for o in consegnati if o["giorni_consegna"] is not None]
    spediti = [o for o in rich if o.get("stato") == "spedito"]
    ritardo = [o for o in spediti if o["in_ritardo"]]
    base = len(spediti) + len(consegnati)
    periodo = [o for o in rich if in_periodo(o) and o.get("stato") != "annullato"]
    return {
        "totale": len(rich),
        "da_evadere": sum(1 for o in rich if o.get("stato") == "da_evadere"),
        "fermi": sum(1 for o in rich if o["fermo"]),
        "spediti": len(spediti),
        "in_ritardo": len(ritardo),
        "consegnati": len(consegnati),
        "problemi": sum(1 for o in rich if o.get("stato") in ("problema", "reso")),
        "tempo_medio": round(sum(tempi) / len(tempi), 1) if tempi else None,
        "ritardo_pct": round(len(ritardo) / base * 100, 1) if base else None,
        "ordini_periodo": len(periodo),
        "valore_periodo": round(sum(float(o.get("importo") or 0) for o in periodo), 2),
    }


def orders_summary_many(store: Store, slugs: list[str], today: date, start: date | None = None, end: date | None = None) -> dict:
    total: dict[str, Any] = {}
    tempi_w = []
    for s in slugs:
        try:
            if store.tipo_of(s) != ECOMMERCE:
                continue
            sm = orders_summary(_read(store, s), settings(store, s), today, start, end)
        except ValueError:
            continue
        for k, v in sm.items():
            if k in ("tempo_medio", "ritardo_pct"):
                continue
            total[k] = total.get(k, 0) + (v or 0)
        if sm["tempo_medio"] is not None:
            tempi_w.append((sm["tempo_medio"], sm["consegnati"]))
    base = total.get("spediti", 0) + total.get("consegnati", 0)
    total.setdefault("totale", 0)
    total["tempo_medio"] = round(sum(t * n for t, n in tempi_w) / sum(n for _, n in tempi_w), 1) if tempi_w and sum(n for _, n in tempi_w) else None
    total["ritardo_pct"] = round(total.get("in_ritardo", 0) / base * 100, 1) if base else None
    return total


def shipments_board(store: Store, slug: str, today: date | None = None) -> dict:
    today = today or date.today()
    if is_hub(slug):
        brands = store.list_brands(ECOMMERCE)
        items = []
        for b in brands:
            cfg = settings(store, b["slug"])
            items += [{**enrich(o, cfg, today), "brand": b["slug"], "brand_nome": b["nome"]} for o in _read(store, b["slug"])]
        cfg = PREDEFINITE
        summ = orders_summary_many(store, [b["slug"] for b in brands], today, today - timedelta(days=29), today)
    else:
        cfg = settings(store, slug)
        raw = _read(store, slug)
        items = [{**enrich(o, cfg, today), "brand": slug} for o in raw]
        summ = orders_summary(raw, cfg, today, today - timedelta(days=29), today)
    items.sort(key=lambda o: (o.get("data") or "", o.get("creato") or ""), reverse=True)
    return {"slug": slug, "hub": is_hub(slug), "ordini": items, "riepilogo": summ, "stati": STATI_ORDINE, "corrieri": CORRIERI,
            "impostazioni": cfg, "oggi": today.isoformat()}


# ------------------------------------------------------------------ import ordini (Shopify e simili)
ALIAS_ORDINI = {
    "numero": ("name", "numero", "order", "order number", "ordine", "id ordine"),
    "data": ("created at", "data", "date", "data ordine"),
    "cliente": ("billing name", "shipping name", "cliente", "customer", "nome"),
    "email": ("email", "e-mail"),
    "prodotto": ("lineitem name", "prodotto", "product", "articolo"),
    "quantita": ("lineitem quantity", "quantita", "quantità", "quantity", "qty"),
    "importo": ("total", "totale", "importo", "amount"),
    "corriere": ("shipping method", "corriere", "carrier"),
    "tracking": ("tracking", "tracking number", "numero tracking", "tracking code"),
    "evasione": ("fulfillment status", "stato evasione", "evasione"),
    "pagamento": ("financial status", "stato pagamento"),
    "annullato": ("cancelled at", "annullato il"),
}


def import_orders(store: Store, slug: str, text: str) -> dict:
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
        for key, aliases in ALIAS_ORDINI.items():
            if low in aliases and key not in cols:
                cols[key] = name
    if "numero" not in cols and "cliente" not in cols:
        raise ValueError("Non trovo le colonne dell'ordine (es. Name, Email, Total dell'export di Shopify)")
    grouped: dict[str, dict] = {}
    order_keys: list[str] = []
    for i, row in enumerate(reader):
        f = {k: (row.get(c) or "").strip() for k, c in cols.items()}
        key = f.get("numero") or f"riga-{i}"
        g = grouped.get(key)
        if g is None:
            g = grouped[key] = {**f, "prodotti": []}
            order_keys.append(key)
        else:
            for k, v in f.items():
                if v and not g.get(k):
                    g[k] = v
        if f.get("prodotto"):
            g["prodotti"].append(f["prodotto"] + (f" x{f['quantita']}" if f.get("quantita") not in ("", "1") else ""))
    added = skipped = 0
    with _lock:
        existing = {o.get("numero") for o in _read(store, slug) if o.get("numero")}
    for key in order_keys:
        g = grouped[key]
        if g.get("numero") and g["numero"] in existing:
            skipped += 1
            continue
        ev, pay = (g.get("evasione") or "").lower(), (g.get("pagamento") or "").lower()
        stato = "annullato" if g.get("annullato") else "rimborsato" if "refund" in pay or "rimbors" in pay else \
            "spedito" if ev in ("fulfilled", "evaso", "spedito", "shipped") else "da_evadere"
        d = _parse_date((g.get("data") or "")[:10])
        fields = {"numero": g.get("numero", ""), "cliente": g.get("cliente", ""), "email": g.get("email", "") if crm.EMAIL_RE.match(g.get("email", "")) else "",
                  "prodotto": ", ".join(g["prodotti"])[:120], "importo": _num(g.get("importo", "")) or 0, "corriere": g.get("corriere", "")[:120],
                  "tracking": g.get("tracking", ""), "stato": stato, "data": d.isoformat() if d else ""}
        try:
            add_order(store, slug, fields, to_crm=stato not in ("annullato",))
            added += 1
        except ValueError:
            skipped += 1
    return {"aggiunti": added, "saltati": skipped}


# ------------------------------------------------------------------ sito / store
CHECKLIST = [
    ("Fondamenta", [
        ("dominio", "Dominio personalizzato (.it o .com)"),
        ("mobile", "Tema veloce e pensato per il telefono"),
        ("menu", "Menu semplice: home, prodotto, traccia ordine, contatti"),
        ("logo", "Logo e favicon"),
    ]),
    ("Pagina prodotto", [
        ("media", "Foto e GIF/video che mostrano il risultato"),
        ("benefici", "Benefici sopra la piega, descrizione scansionabile"),
        ("recensioni", "Recensioni con foto"),
        ("faq", "FAQ con le obiezioni principali"),
        ("tempi", "Tempi di spedizione scritti chiaramente"),
        ("garanzia", "Garanzia soddisfatti o rimborsati"),
    ]),
    ("Fiducia & legale", [
        ("privacy", "Privacy policy"),
        ("termini", "Termini e condizioni"),
        ("resi_policy", "Politica di resi e rimborsi (recesso di 14 giorni)"),
        ("spedizioni_policy", "Politica di spedizione"),
        ("contatti", "Pagina contatti con email"),
        ("cookie", "Banner cookie conforme al GDPR"),
        ("piva", "Ragione sociale e P.IVA nel footer"),
    ]),
    ("Checkout & pagamenti", [
        ("paypal", "PayPal"),
        ("wallet", "Apple Pay / Google Pay"),
        ("rate", "Pagamento a rate (Klarna / Scalapay)"),
        ("no_sorprese", "Nessun costo a sorpresa al checkout"),
        ("soglia", "Spedizione gratuita sopra una soglia"),
    ]),
    ("Tracciamento", [
        ("pixel_meta", "Pixel Meta + API conversioni"),
        ("pixel_tiktok", "Pixel TikTok"),
        ("ga4", "Google Analytics 4"),
        ("search_console", "Google Search Console"),
    ]),
    ("Email & fidelizzazione", [
        ("carrello", "Recupero carrello abbandonato (1h, 24h, 48h)"),
        ("benvenuto", "Email di benvenuto con incentivo"),
        ("post_acquisto", "Email post-acquisto: spedito, consegnato, recensione"),
        ("traccia", "Pagina «traccia il tuo ordine»"),
    ]),
    ("Aumentare il valore", [
        ("bundle", "Bundle e sconti quantità"),
        ("upsell_carrello", "Upsell nel carrello"),
        ("upsell_post", "Upsell dopo l'acquisto"),
    ]),
    ("Velocità & sicurezza", [
        ("velocita", "PageSpeed mobile sopra 50"),
        ("app", "App inutili rimosse"),
        ("strix", "Test di sicurezza con Strix"),
    ]),
]
PIATTAFORME = ["Shopify", "WooCommerce", "PrestaShop", "Wix", "Altro"]


def _site_path(store: Store, slug: str) -> Path:
    if is_hub(slug) or store.tipo_of(slug) != ECOMMERCE:
        raise ValueError("Il sito appartiene a uno store e-commerce.")
    return store.brand_dir(slug) / "03-sito" / "sito.json"


def site(store: Store, slug: str) -> dict:
    try:
        data = json.loads(_site_path(store, slug).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        data = {}
    fatti = data.get("checklist") if isinstance(data.get("checklist"), dict) else {}
    runs = store.brand_dir(slug) / "sicurezza" / "strix_runs"
    auto_strix = runs.is_dir() and any(p.is_dir() for p in runs.iterdir())
    gruppi, done, total = [], 0, 0
    for nome, voci in CHECKLIST:
        items = []
        for vid, label in voci:
            ok = bool(fatti.get(vid)) or (vid == "strix" and auto_strix)
            items.append({"id": vid, "nome": label, "fatto": ok, "auto": vid == "strix" and auto_strix})
            done += ok
            total += 1
        gruppi.append({"nome": nome, "voci": items, "fatti": sum(i["fatto"] for i in items)})
    stato = store.read_stato(slug)
    return {"slug": slug, "url": data.get("url") or stato.get("sito") or "", "piattaforma": data.get("piattaforma") or "",
            "note": data.get("note") or "", "gruppi": gruppi, "fatti": done, "totale": total,
            "percentuale": round(done / total * 100) if total else 0, "piattaforme": PIATTAFORME}


def save_site(store: Store, slug: str, changes: dict) -> dict:
    path = _site_path(store, slug)
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        data = {}
    data.setdefault("checklist", {})
    valid = {vid for _, voci in CHECKLIST for vid, _ in voci}
    if "url" in changes:
        url = str(changes["url"] or "").strip()
        if url and not re.match(r"^https?://[^\s\"'<>]+$", url):
            url = "https://" + url.lstrip("/") if re.match(r"^[A-Za-z0-9.-]+\.[A-Za-z]{2,}(/\S*)?$", url) else None
            if url is None:
                raise ValueError("Indirizzo del sito non valido")
        data["url"] = url
        stato_path = store.brand_dir(slug) / "stato.yaml"
        stato = store.read_stato(slug)
        stato["sito"] = url
        with open(stato_path, "w", encoding="utf-8") as fh:
            yaml.safe_dump(stato, fh, allow_unicode=True, sort_keys=False)
    if "piattaforma" in changes:
        if changes["piattaforma"] and changes["piattaforma"] not in PIATTAFORME:
            raise ValueError("Piattaforma non valida")
        data["piattaforma"] = changes["piattaforma"] or ""
    if "note" in changes:
        data["note"] = str(changes["note"] or "")[:2000]
    if "voce" in changes:
        if changes["voce"] not in valid:
            raise ValueError("Voce della checklist sconosciuta")
        data["checklist"][changes["voce"]] = bool(changes.get("fatto"))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    return site(store, slug)
