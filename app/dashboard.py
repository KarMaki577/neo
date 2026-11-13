"""Il Cruscotto: tutti i numeri di un brand (o di tutti i brand) in un'unica struttura.

Regola: ogni riquadro esiste SEMPRE. Se il dato manca il valore è None e `mancanti` spiega cosa serve per
riempirlo: la dashboard mostra il riquadro "in attesa di dati" e si aggiorna da sola quando il dato arriva.
Nessun numero viene mai stimato o inventato.
"""
from __future__ import annotations

import csv
import io
from datetime import date, timedelta
from pathlib import Path
from typing import Any

from .mondi import DIGITALE, ECOMMERCE, is_hub, mondo
from .store import METRICHE, Store, _num, _parse_date, read_decisions, read_metrics

KPI = [
    ("vendite", "Vendite", ""),
    ("ricavi", "Ricavi", "€"),
    ("iscritti", "Iscritti", ""),
    ("commenti_keyword", "Commenti keyword", ""),
    ("reach", "Reach", ""),
    ("follow", "Nuovi follower", ""),
]
KPI_ECOM = [
    ("ricavi", "Ricavi", "€"),
    ("ordini", "Ordini", ""),
    ("sessioni", "Sessioni", ""),
    ("aggiunte_carrello", "Aggiunte al carrello", ""),
    ("spesa_ads", "Spesa ads", "€"),
    ("rimborsi", "Rimborsi", "€"),
]
FUNNEL = [("reach", "Persone raggiunte"), ("commenti_keyword", "Commenti con keyword"), ("iscritti", "Iscritti"), ("vendite", "Vendite")]
FUNNEL_ECOM = [("sessioni", "Visite allo store"), ("aggiunte_carrello", "Aggiunte al carrello"), ("checkout", "Checkout avviati"), ("ordini", "Ordini")]
COLONNE = ["data", "reach", "views", "commenti_keyword", "follow", "iscritti", "vendite", "ricavi"]
COLONNE_ECOM = ["data"] + [c["id"] for c in mondo(ECOMMERCE)["colonne"]]
FASI_CON_NUMERI = ("account", "contenuti", "lancio", "crescita", "ads", "spedizioni", "assistenza")


def _canon(name: str, metriche: dict | None = None) -> str | None:
    low = (name or "").strip().lower()
    if low in ("data", "date", "giorno"):
        return "data"
    for key, aliases in (metriche or METRICHE).items():
        if low in aliases or low == key:
            return key
    return None


def _read_csv(path: Path) -> tuple[list[str], list[dict]]:
    try:
        text = path.read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        return [], []
    if not text.strip():
        return [], []
    dialect: Any = csv.excel
    try:
        dialect = csv.Sniffer().sniff(text.splitlines()[0], delimiters=",;\t")
    except csv.Error:
        pass
    reader = csv.DictReader(io.StringIO(text), dialect=dialect)
    return list(reader.fieldnames or []), [dict(r) for r in reader]


def _fmt(n: float) -> str:
    return str(int(n)) if float(n).is_integer() else f"{n:.2f}"


def upsert_metrics(path: Path, day: date, values: dict[str, Any], tipo: str = DIGITALE) -> dict:
    """Scrive i totali di un giorno in metriche.csv (una riga per giorno). Aggiorna la riga se esiste già.
    Le intestazioni vengono normalizzate; le colonne extra (note ecc.) restano."""
    metriche = mondo(tipo)["metriche"]
    base_cols = COLONNE_ECOM if tipo == ECOMMERCE else COLONNE
    clean: dict[str, float] = {}
    for key, raw in (values or {}).items():
        if key in metriche and raw not in (None, ""):
            n = raw if isinstance(raw, (int, float)) else _num(str(raw))
            if n is None or n < 0:
                raise ValueError(f"Valore non valido per {key}: {raw}")
            clean[key] = float(n)
    if not clean:
        raise ValueError("Inserisci almeno un numero")
    fields, rows = _read_csv(path)
    mapping = {f: (_canon(f, metriche) or f) for f in fields}
    rows = [{mapping[k]: (v or "") for k, v in r.items() if k in mapping} for r in rows]
    extra = [mapping[f] for f in fields if mapping[f] not in base_cols]
    header = base_cols + [e for e in dict.fromkeys(extra)]
    same = [r for r in rows if _parse_date(r.get("data", "")) == day]
    if same:
        for key, n in clean.items():
            same[0][key] = _fmt(n)
            for other in same[1:]:
                other[key] = ""      # evita di contare due volte lo stesso giorno
    else:
        rows.append({"data": day.isoformat(), **{k: _fmt(n) for k, n in clean.items()}})
    rows.sort(key=lambda r: (_parse_date(r.get("data", "")) or date.min))
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".csv.tmp")
    with open(tmp, "w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(fh, fieldnames=header, extrasaction="ignore")
        writer.writeheader()
        for r in rows:
            writer.writerow({h: r.get(h, "") for h in header})
    tmp.replace(path)
    return {"data": day.isoformat(), "valori": clean}


def read_contents(path: Path, limit: int = 6) -> list[dict]:
    """I contenuti migliori da 09-crescita/contenuti.csv (una riga per contenuto pubblicato)."""
    fields, rows = _read_csv(path)
    if not rows:
        return []
    low = {f: f.strip().lower() for f in fields}
    pick = lambda *names: next((f for f, l in low.items() if l in names), None)  # noqa: E731
    c_date, c_form = pick("data", "date", "giorno"), pick("formato", "tipo")
    c_title = pick("hook", "titolo", "contenuto", "descrizione")
    num_cols = {k: pick(*METRICHE[k], k) for k in METRICHE}
    for extra in ("salvataggi", "condivisioni"):
        num_cols[extra] = pick(extra)
    out = []
    for r in rows:
        item = {"data": (r.get(c_date) or "") if c_date else "", "formato": (r.get(c_form) or "") if c_form else "",
                "titolo": (r.get(c_title) or "") if c_title else ""}
        for k, col in num_cols.items():
            item[k] = _num(r.get(col, "")) if col else None
        if item["titolo"] or item["formato"]:
            out.append(item)
    out.sort(key=lambda x: ((x.get("vendite") or 0), (x.get("commenti_keyword") or 0), (x.get("reach") or x.get("views") or 0)), reverse=True)
    return out[:limit]


def _kpis(metrics: list[dict], tipo: str = DIGITALE) -> list[dict]:
    """Somma i numeri di uno o più brand. Un KPI è disponibile se almeno un brand ha quella colonna con dati."""
    out = []
    for key, name, unit in (KPI_ECOM if tipo == ECOMMERCE else KPI):
        has = any(key in m.get("totali", {}) for m in metrics)
        def tot(field: str) -> float | None:
            vals = [m[field][key] for m in metrics if key in m.get(field, {})]
            return sum(vals) if vals else None
        serie = None
        if has:
            serie = [0.0] * 28
            for m in metrics:
                for i, p in enumerate(m.get("serie") or []):
                    serie[i] += p.get(key, 0) or 0
        v7, p7, v28, p28 = tot("ultimi7"), tot("precedenti7"), tot("ultimi28"), tot("precedenti28")
        if has and v7 is None:
            v7 = 0.0
        if has and v28 is None:
            v28 = 0.0
        delta = lambda a, b: round((a - b) / b * 100) if (a is not None and b) else None  # noqa: E731
        out.append({"id": key, "nome": name, "unita": unit, "disponibile": bool(has),
                    "valore7": v7, "precedente7": p7, "delta7": delta(v7, p7),
                    "valore28": v28, "precedente28": p28, "delta28": delta(v28, p28), "serie": serie})
    return out


def _funnel(kpis: list[dict], metrics: list[dict] | None = None, tipo: str = DIGITALE) -> list[dict]:
    by = {k["id"]: k for k in kpis}
    out, prev = [], None
    for key, name in (FUNNEL_ECOM if tipo == ECOMMERCE else FUNNEL):
        k = by.get(key)
        if k is None:     # passaggio dell'imbuto che non è tra i riquadri: lo calcola dai numeri
            tot = lambda f: (sum(m[f][key] for m in metrics or [] if key in m.get(f, {})) if any(key in m.get(f, {}) for m in metrics or []) else None)  # noqa: E731
            has = any(key in m.get("totali", {}) for m in metrics or [])
            k = {"disponibile": has, "valore7": (tot("ultimi7") or 0) if has else None, "valore28": (tot("ultimi28") or 0) if has else None}
        v7, v28 = (k["valore7"], k["valore28"]) if k["disponibile"] else (None, None)
        conv = lambda a, b: round(a / b * 100, 2) if (a is not None and b) else None  # noqa: E731
        out.append({"id": key, "nome": name, "valore7": v7, "valore28": v28,
                    "conversione7": conv(v7, prev["valore7"]) if prev else None,
                    "conversione28": conv(v28, prev["valore28"]) if prev else None})
        prev = out[-1]
    return out


def _calendar(brand_dirs: list[Path], days_with_numbers: set[str], today: date, days: int = 35,
              cartella: str = "07-contenuti") -> list[dict]:
    start = today - timedelta(days=days - 1)
    start -= timedelta(days=start.weekday())            # parte dal lunedì
    out = []
    d = start
    while d <= today:
        iso = d.isoformat()
        prepared = any((bd / cartella / iso).is_dir() and any((bd / cartella / iso).iterdir()) for bd in brand_dirs)
        out.append({"data": iso, "contenuti": prepared, "numeri": iso in days_with_numbers})
        d += timedelta(days=1)
    return out


def build_dashboard(store: Store, slug: str, activity=None, today: date | None = None) -> dict:
    today = today or date.today()
    tipo = store.tipo_of(slug)
    m_def = mondo(tipo)
    brands = store.list_brands(tipo)
    hub = is_hub(slug)
    if hub:
        targets = brands
    else:
        store.brand_dir(slug)
        targets = [b for b in brands if b["slug"] == slug]
        if not targets:
            raise ValueError("Brand non trovato")
    dirs = [store.brand_dir(b["slug"]) for b in targets]
    metrics = [store.read_brand_metrics(b["slug"], today) for b in targets]
    kpis = _kpis(metrics, tipo)
    days = {g for m in metrics for g in m.get("giorni", [])}
    has_numbers = any(m["disponibili"] for m in metrics)
    missing: list[dict] = []

    data: dict[str, Any] = {
        "tipo": "hub" if hub else "brand",
        "mondo": tipo,
        "slug": slug,
        "oggi": today.isoformat(),
        "kpi": kpis,
        "funnel": _funnel(kpis, metrics, tipo),
        "calendario": _calendar(dirs, days, today, cartella=m_def["cartella_contenuti"]),
        "ha_numeri": has_numbers,
        "ultimo_dato": max(days) if days else None,
        "attivita": activity.recent(10, None if hub else slug) if activity else [],
        "motore": activity.summary(today) if activity else None,
    }

    principale = m_def["principale"]
    if hub:
        rows = []
        for b, m in zip(brands, metrics):
            cur = next((f for f in b["fasi"] if f["id"] == b["fase_corrente"]), None)
            rows.append({"slug": b["slug"], "nome": b["nome"], "progresso": b["progresso"], "fase": cur["nome"] if cur else "",
                         "vendite7": m["ultimi7"].get(principale), "ricavi7": m["ultimi7"].get("ricavi"),
                         "iscritti7": m["ultimi7"].get("iscritti" if tipo == DIGITALE else "spesa_ads"),
                         "reach7": m["ultimi7"].get("reach" if tipo == DIGITALE else "sessioni"),
                         "ha_numeri": m["disponibili"]})
        data["confronto"] = rows
        data["titolo"] = "Tutti gli store" if tipo == ECOMMERCE else "Tutti i brand"
        data["contenuti_top"] = []
        data["fasi"] = []
        data["obiettivo"] = None
        if not brands:
            missing.append({"id": "brand", "testo": ("Nessuno store: crea il primo per accendere il cruscotto." if tipo == ECOMMERCE
                                                      else "Nessun brand: crea il primo per accendere il cruscotto."), "azione": "nuovo_brand"})
        elif not has_numbers:
            missing.append({"id": "numeri", "testo": ("Nessuno store ha ancora numeri registrati." if tipo == ECOMMERCE
                                                       else "Nessun brand ha ancora numeri registrati."), "azione": "apri_brand"})
    else:
        b, d = targets[0], dirs[0]
        data["titolo"] = b["nome"]
        data["brand"] = b
        data["fasi"] = b["fasi"]
        data["obiettivo"] = b.get("obiettivo")
        data["contenuti_top"] = read_contents(d / "09-crescita" / "contenuti.csv") if tipo == DIGITALE else []
        data["decisioni"] = read_decisions(d / "decisioni.md", 4)
        data["task_aperti"] = sum(1 for t in store.list_tasks(slug) if not t.get("fatto"))
        inbox = d / "09-crescita" / "inbox"
        data["inbox"] = sorted(p.name for p in inbox.iterdir() if p.is_file()) if inbox.is_dir() else []
        early = b["fase_corrente"] not in FASI_CON_NUMERI
        if not has_numbers:
            missing.append({"id": "numeri", "azione": "numeri",
                            "testo": (("Lo store non vende ancora: i numeri arrivano dalla fase Ads in poi. " if tipo == ECOMMERCE else
                                       "L'account non è ancora attivo: i numeri arrivano dalla fase Account in poi. ") +
                                      "I riquadri restano pronti e si accendono da soli.") if early else
                                     ("Nessun numero registrato: trascina qui uno screenshot di Shopify o di Gestione inserzioni, "
                                      "oppure inseriscili a mano." if tipo == ECOMMERCE else
                                      "Nessun numero registrato: trascina qui uno screenshot degli insights o inseriscili a mano.")})
        else:
            for k in kpis:
                if not k["disponibile"]:
                    missing.append({"id": k["id"], "azione": "numeri", "testo": f"{k['nome']}: nessun dato ancora registrato."})
            last = date.fromisoformat(data["ultimo_dato"])
            if (today - last).days >= 3:
                missing.append({"id": "vecchi", "azione": "numeri", "testo": f"Ultimi numeri del {last.strftime('%d/%m')}: sono passati {(today - last).days} giorni."})
        if not data["contenuti_top"] and tipo == DIGITALE:
            missing.append({"id": "contenuti", "azione": "contenuti_csv",
                            "testo": "Classifica dei contenuti vuota: si riempie quando registri i risultati dei singoli post."})
        if not b.get("obiettivo"):
            missing.append({"id": "obiettivo", "azione": "obiettivo", "testo": "Nessun obiettivo impostato per questo " + ("store." if tipo == ECOMMERCE else "brand.")})
    data["mancanti"] = missing
    return data
