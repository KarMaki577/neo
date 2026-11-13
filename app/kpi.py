"""KPI con il range in cui dovrebbero stare, una valutazione con un simbolo per ognuno e un giudizio finale
contestualizzato. Due cataloghi: prodotti digitali ed e-commerce.

I numeri arrivano da file già esistenti (nessuna stima):
  09-crescita/metriche.csv   (totali per giorno)
  09-crescita/contenuti.csv  (risultati dei singoli post, solo digitale)
  crm.json                   (contatti e clienti)
  07-spedizioni/ordini.json  (ordini e consegne, solo e-commerce)
I range predefiniti sono riferimenti di mercato e si possono cambiare per ogni brand (kpi-range.json).
"""
from __future__ import annotations

import json
from dataclasses import dataclass, field
from datetime import date, timedelta
from pathlib import Path
from typing import Any, Callable

from .dashboard import read_contents  # noqa: F401  (stesso parser dei contenuti)
from .mondi import DIGITALE, ECOMMERCE, is_hub, mondo
from .store import Store, _num, _parse_date

# stato -> (simbolo, etichetta, punteggio)
STATI = {
    "eccellente": ("▲", "Sopra il range", 100),
    "buono": ("●", "Nel range", 80),
    "attenzione": ("◐", "Vicino al limite", 45),
    "critico": ("✕", "Fuori range", 10),
    "attesa": ("○", "In attesa di dati", None),
}


@dataclass
class Ctx:
    """Tutti i numeri del periodo per uno o più brand."""
    giorni: int
    cur: dict[str, float] = field(default_factory=dict)
    prev: dict[str, float] = field(default_factory=dict)
    cols: set[str] = field(default_factory=set)
    giorni_contenuti: int | None = None
    engagement: tuple[float, float] | None = None       # (salvataggi + condivisioni, reach) dei post del periodo
    crm: dict | None = None
    ordini: dict | None = None

    def v(self, key: str) -> float | None:
        return self.cur.get(key, 0.0) if key in self.cols else None

    def p(self, key: str) -> float | None:
        return self.prev.get(key) if key in self.cols else None


def _ratio(a: float | None, b: float | None, mul: float = 1.0) -> float | None:
    if a is None or b is None or b == 0:
        return None
    return a / b * mul


@dataclass
class Kpi:
    id: str
    nome: str
    gruppo: str
    unita: str                     # "%", "€", "x", "gg", "n", "/7"
    direzione: str                 # "alto" (più è meglio), "basso" (meno è meglio)
    range: tuple[float | None, float | None]
    calcolo: Callable[[Ctx], float | None]
    servono: str                   # cosa registrare per accenderlo
    descr: str
    se_basso: str                  # consiglio se è sotto il range
    se_alto: str = ""              # consiglio se è sopra il range (per i "basso" è il problema)
    funnel: int = 99               # posizione nell'imbuto, per trovare il collo di bottiglia


def _margin_lordo(c: Ctx) -> float | None:
    r, cogs = c.v("ricavi"), c.v("cogs")
    if not r or cogs is None:
        return None
    return (r - cogs - (c.v("costo_spedizioni") or 0)) / r * 100


def _profitto(c: Ctx) -> float | None:
    r, cogs, ads = c.v("ricavi"), c.v("cogs"), c.v("spesa_ads")
    if r is None or cogs is None or ads is None:
        return None
    return r - cogs - ads - (c.v("costo_spedizioni") or 0) - (c.v("rimborsi") or 0)


def _roas_vs_pareggio(c: Ctx) -> float | None:
    roas, ml = _ratio(c.v("ricavi"), c.v("spesa_ads")), _margin_lordo(c)
    if roas is None or not ml or ml <= 0:
        return None
    return roas / (100 / ml)


def _resi(c: Ctx) -> float | None:
    if c.v("resi") is not None and c.v("ordini"):
        return c.v("resi") / c.v("ordini") * 100
    return _ratio(c.v("rimborsi"), c.v("ricavi"), 100)


DIGITALE_KPI: list[Kpi] = [
    Kpi("tasso_keyword", "Commenti keyword su reach", "Attenzione", "%", "alto", (0.5, 2.0),
        lambda c: _ratio(c.v("commenti_keyword"), c.v("reach"), 100), "reach e commenti keyword",
        "Quante persone raggiunte scrivono la keyword: misura la forza della CTA e del lead magnet.",
        "Rendi la CTA impossibile da perdere: keyword detta a voce, scritta a schermo e in caption; lead magnet più specifico e desiderabile.",
        "La CTA funziona: ora serve più reach (più Reel, collaborazioni, trend) per moltiplicare i lead.", funnel=1),
    Kpi("crescita_follower", "Nuovi follower su reach", "Attenzione", "%", "alto", (0.5, 2.0),
        lambda c: _ratio(c.v("follow"), c.v("reach"), 100), "reach e nuovi follower",
        "Quanti di quelli che ti vedono decidono di seguirti.",
        "Bio, post fissati e griglia non convincono: chiarisci promessa e per chi è il profilo, fissa i 3 post migliori.",
        "Il profilo converte bene: spingi i contenuti che portano più follower.", funnel=2),
    Kpi("engagement", "Coinvolgimento (salvataggi + condivisioni)", "Attenzione", "%", "alto", (2.0, 6.0),
        lambda c: _ratio(c.engagement[0], c.engagement[1], 100) if c.engagement else None,
        "risultati dei post in contenuti.csv",
        "Quanto valore percepito hanno i contenuti (salvataggi e condivisioni su reach).",
        "Più contenuti da salvare: checklist, errori da evitare, mini-guide in carosello.",
        "Contenuti di grande valore: riciclali in Reel e usali come base per il prodotto.", funnel=3),
    Kpi("dm_iscritto", "Da DM a iscritto", "Conversione", "%", "alto", (40.0, 70.0),
        lambda c: _ratio(c.v("iscritti"), c.v("commenti_keyword"), 100), "commenti keyword e iscritti",
        "Quanti di quelli che scrivono la keyword lasciano davvero l'email.",
        "Il flusso ManyChat perde persone: meno passaggi, link subito, controlla che i DM arrivino e che la landing carichi veloce.",
        "Il flusso è ottimo: non toccarlo, concentrati su reach e offerta.", funnel=4),
    Kpi("iscritto_vendita", "Da iscritto a cliente", "Conversione", "%", "alto", (3.0, 10.0),
        lambda c: _ratio(c.v("vendite"), c.v("iscritti"), 100), "iscritti e vendite",
        "Quanti iscritti alla lista comprano: misura email, pagina di vendita e offerta.",
        "Rinforza la sequenza email (storia, prova sociale, obiezioni, scadenza vera) e semplifica la pagina di vendita.",
        "La lista compra bene: prova ad alzare il prezzo o ad aggiungere un upsell.", funnel=5),
    Kpi("reach_vendita", "Vendite ogni 100 persone raggiunte", "Conversione", "%", "alto", (0.02, 0.1),
        lambda c: _ratio(c.v("vendite"), c.v("reach"), 100), "reach e vendite",
        "Conversione complessiva dall'account all'acquisto.",
        "Guarda il collo di bottiglia qui sotto: è lì che si perde la maggior parte delle persone.",
        "Imbuto molto efficiente: scala la reach.", funnel=6),
    Kpi("aov", "Valore medio ordine", "Valore", "€", "alto", (15.0, 60.0),
        lambda c: _ratio(c.v("ricavi"), c.v("vendite")), "vendite e ricavi",
        "Quanto incassi in media per ogni vendita.",
        "Aggiungi un order bump da 5-9 € al checkout e un upsell subito dopo l'acquisto.",
        "Ottimo valore per ordine: mantieni lo stack di offerta.", funnel=7),
    Kpi("ricavo_iscritto", "Ricavo per iscritto", "Valore", "€", "alto", (1.0, 3.0),
        lambda c: _ratio(c.v("ricavi"), c.v("iscritti")), "iscritti e ricavi",
        "Quanto vale in media ogni email raccolta: ti dice quanto puoi spendere per un lead.",
        "Vendi di più alla lista: email di vendita regolari, offerte a tempo, prodotti complementari.",
        "Ogni lead vale molto: puoi permetterti ads per far crescere la lista.", funnel=8),
    Kpi("rpm", "Ricavi ogni 1.000 persone raggiunte", "Valore", "€", "alto", (2.0, 10.0),
        lambda c: _ratio(c.v("ricavi"), c.v("reach"), 1000), "reach e ricavi",
        "Quanto rende la tua attenzione: utile per confrontare brand diversi.",
        "Monetizzi poco l'attenzione: lavora su CTA, offerta e prezzo.",
        "Ottima resa: ogni contenuto in più vale soldi.", funnel=9),
    Kpi("crescita_ricavi", "Crescita ricavi vs periodo prima", "Valore", "%", "alto", (0.0, 20.0),
        lambda c: _ratio((c.v("ricavi") or 0) - (c.p("ricavi") or 0), c.p("ricavi"), 100), "ricavi di due periodi",
        "Se il business cresce, sta fermo o cala.",
        "I ricavi calano: confronta i contenuti e le offerte del periodo prima e ripeti ciò che funzionava.",
        "Crescita forte: assicurati che consegna e assistenza reggano.", funnel=20),
    Kpi("costanza", "Giorni con contenuti pronti (su 7)", "Costanza", "/7", "alto", (5.0, 7.0),
        lambda c: c.giorni_contenuti, "pacchetti di contenuti in 07-contenuti",
        "La costanza di pubblicazione: l'algoritmo premia chi c'è ogni giorno.",
        "Accendi la routine «Contenuti del giorno» e prepara i contenuti in blocco nel weekend.",
        "", funnel=30),
    Kpi("ricorrenti", "Clienti che ricomprano", "Clienti", "%", "alto", (10.0, 30.0),
        lambda c: _ratio(c.crm["ricorrenti"], c.crm["clienti"], 100) if c.crm and c.crm["clienti"] else None,
        "clienti nel CRM",
        "Quanti clienti hanno comprato più di una volta.",
        "Crea il secondo prodotto o un upsell per chi ha già comprato e scrivi loro una volta al mese.",
        "Clienti fedeli: è il momento di un prodotto premium.", funnel=40),
    Kpi("followup_scaduti", "Follow-up scaduti nel CRM", "Clienti", "n", "basso", (0.0, 3.0),
        lambda c: float(c.crm["scaduti"]) if c.crm and c.crm["contatti"] else None, "contatti con prossima azione nel CRM",
        "Contatti a cui dovevi scrivere e che stanno aspettando.",
        "", "Ci sono persone che aspettano una risposta: apri il CRM e smaltisci i follow-up di oggi.", funnel=41),
]

ECOMMERCE_KPI: list[Kpi] = [
    Kpi("ctr", "Click sulle ads", "Traffico & ads", "%", "alto", (1.0, 3.0),
        lambda c: _ratio(c.v("click"), c.v("impressioni"), 100), "impressioni e click",
        "Quante persone che vedono l'ad cliccano: misura la forza dei creativi.",
        "Creativi deboli: testa 3-5 hook nuovi nei primi 3 secondi, UGC, angoli diversi (problema, demo, prima/dopo).",
        "Creativi forti: duplica gli angoli vincenti e scala il budget del 20% al giorno.", funnel=1),
    Kpi("cpm", "Costo ogni 1.000 impressioni", "Traffico & ads", "€", "basso", (5.0, 15.0),
        lambda c: _ratio(c.v("spesa_ads"), c.v("impressioni"), 1000), "spesa ads e impressioni",
        "Quanto costa farsi vedere: dipende da pubblico, periodo e qualità degli ads.",
        "", "CPM alto: allarga il pubblico (broad), evita i periodi più cari e migliora la qualità dei creativi.", funnel=2),
    Kpi("cpc", "Costo per click", "Traffico & ads", "€", "basso", (0.3, 1.2),
        lambda c: _ratio(c.v("spesa_ads"), c.v("click")), "spesa ads e click",
        "Quanto paghi ogni visita portata dalle ads.",
        "", "Click cari: alza il CTR con creativi migliori prima di aumentare il budget.", funnel=3),
    Kpi("atc_rate", "Aggiunte al carrello", "Conversione store", "%", "alto", (5.0, 10.0),
        lambda c: _ratio(c.v("aggiunte_carrello"), c.v("sessioni"), 100), "sessioni e aggiunte al carrello",
        "Quanti visitatori mettono il prodotto nel carrello: misura pagina prodotto e offerta.",
        "Pagina prodotto da rifare: prima immagine/GIF che mostra il risultato, benefici sopra la piega, recensioni con foto, prezzo barrato credibile.",
        "Pagina prodotto molto forte: lavora sul checkout.", funnel=4),
    Kpi("checkout_completion", "Checkout completati", "Conversione store", "%", "alto", (45.0, 65.0),
        lambda c: _ratio(c.v("ordini"), c.v("checkout"), 100), "checkout avviati e ordini",
        "Quanti di quelli che iniziano il checkout pagano davvero.",
        "Checkout che perde soldi: niente costi a sorpresa sulla spedizione, più metodi di pagamento (PayPal, Apple Pay, Klarna), badge di fiducia.",
        "Checkout ottimo.", funnel=5),
    Kpi("abbandono_carrello", "Carrelli abbandonati", "Conversione store", "%", "basso", (55.0, 75.0),
        lambda c: (1 - c.v("ordini") / c.v("aggiunte_carrello")) * 100 if c.v("ordini") is not None and c.v("aggiunte_carrello") else None,
        "aggiunte al carrello e ordini",
        "Quanti carrelli non diventano ordini.",
        "", "Troppi carrelli abbandonati: attiva le email (e gli SMS) di recupero carrello a 1h, 24h e 48h con un incentivo all'ultima.", funnel=6),
    Kpi("conversion_rate", "Tasso di conversione", "Conversione store", "%", "alto", (1.5, 3.5),
        lambda c: _ratio(c.v("ordini"), c.v("sessioni"), 100), "sessioni e ordini",
        "Quante visite diventano ordini: il numero che riassume lo store.",
        "Guarda dove si perde: carrello (pagina prodotto) o checkout (costi, fiducia, pagamenti).",
        "Conversione da top store: il collo di bottiglia ora è il traffico.", funnel=7),
    Kpi("aov", "Valore medio ordine", "Valore & margini", "€", "alto", (30.0, 80.0),
        lambda c: _ratio(c.v("ricavi"), c.v("ordini")), "ordini e ricavi",
        "Quanto spende in media un cliente per ordine.",
        "Alza l'AOV: bundle (2x, 3x con sconto crescente), upsell nel carrello, soglia spedizione gratuita sopra l'AOV attuale.",
        "Ottimo AOV: proteggilo quando provi offerte nuove.", funnel=8),
    Kpi("roas", "Ritorno sulla spesa ads", "Valore & margini", "x", "alto", (2.0, 4.0),
        lambda c: _ratio(c.v("ricavi"), c.v("spesa_ads")), "ricavi e spesa ads",
        "Quanti euro di fatturato porta ogni euro speso in ads.",
        "Ads poco redditizie: spegni gli ad set sotto il ROAS di pareggio dopo 2-3 volte l'AOV di spesa senza vendite.",
        "ROAS alto: c'è spazio per scalare il budget.", funnel=9),
    Kpi("roas_vs_pareggio", "Ritorno ads rispetto al pareggio", "Valore & margini", "x", "alto", (1.2, 2.0),
        _roas_vs_pareggio, "ricavi, spesa ads e costo prodotti",
        "Sopra 1 ogni euro in ads ti lascia un guadagno; sotto 1 perdi soldi su ogni ordine pubblicizzato.",
        "Sei vicino o sotto il pareggio: alza prezzo o AOV, riduci il costo del prodotto, spegni le campagne peggiori.",
        "Margine di sicurezza ampio: scala.", funnel=10),
    Kpi("cpa_su_aov", "Costo per acquisto su valore medio ordine", "Valore & margini", "%", "basso", (20.0, 35.0),
        lambda c: _ratio(_ratio(c.v("spesa_ads"), c.v("ordini")), _ratio(c.v("ricavi"), c.v("ordini")), 100),
        "spesa ads, ordini e ricavi",
        "Quanta parte dell'ordine se ne va per acquisire il cliente.",
        "", "Acquisire un cliente costa troppo rispetto a quanto spende: lavora su creativi (CTR) e AOV.", funnel=11),
    Kpi("margine_lordo", "Margine lordo", "Valore & margini", "%", "alto", (30.0, 60.0),
        _margin_lordo, "ricavi, costo prodotti e spedizioni",
        "Quanto resta dopo prodotto e spedizione, prima delle ads.",
        "Margine troppo stretto per fare ads: prezzo almeno 3x il costo del prodotto, rinegozia col fornitore, bundle.",
        "Margine ottimo: ti permette di pagare di più per ogni cliente.", funnel=12),
    Kpi("margine_netto", "Margine netto", "Valore & margini", "%", "alto", (10.0, 25.0),
        lambda c: _ratio(_profitto(c), c.v("ricavi"), 100), "ricavi, costi, ads e rimborsi",
        "Quanto ti resta in tasca di ogni euro incassato.",
        "Guadagni troppo poco: controlla ROAS rispetto al pareggio e margine lordo.",
        "Business molto sano.", funnel=13),
    Kpi("profitto", "Profitto del periodo", "Valore & margini", "€", "alto", (0.0, None),
        _profitto, "ricavi, costo prodotti e spesa ads",
        "Ricavi meno prodotti, spedizioni, ads e rimborsi.",
        "Sei in perdita: ferma le campagne sotto il pareggio prima di qualsiasi altra cosa.", "", funnel=14),
    Kpi("tasso_resi", "Resi e rimborsi", "Operazioni & clienti", "%", "basso", (2.0, 8.0),
        _resi, "ordini e resi (o ricavi e rimborsi)",
        "Quanti ordini tornano indietro.",
        "", "Troppi resi: controlla qualità del fornitore, foto e descrizione realistiche, guida taglie, imballaggio.", funnel=20),
    Kpi("costo_spedizioni", "Spedizioni su ricavi", "Operazioni & clienti", "%", "basso", (5.0, 15.0),
        lambda c: _ratio(c.v("costo_spedizioni"), c.v("ricavi"), 100), "ricavi e costo spedizioni",
        "Quanto pesano le spedizioni sul fatturato.",
        "", "Spedizioni troppo care: confronta corrieri, includi parte della spedizione nel prezzo, soglia di spedizione gratuita.", funnel=21),
    Kpi("tempo_consegna", "Tempo medio di consegna", "Operazioni & clienti", "gg", "basso", (3.0, 8.0),
        lambda c: c.ordini["tempo_medio"] if c.ordini else None, "ordini con data di spedizione e consegna",
        "Giorni medi dall'ordine alla consegna.",
        "", "Consegne lente: scegli un fornitore con magazzino in Europa e comunica tempi realistici nella pagina prodotto.", funnel=22),
    Kpi("ordini_ritardo", "Spedizioni in ritardo", "Operazioni & clienti", "%", "basso", (0.0, 5.0),
        lambda c: c.ordini["ritardo_pct"] if c.ordini and c.ordini["spediti"] else None, "ordini spediti nella sezione Spedizioni",
        "Ordini spediti oltre la soglia di giorni senza consegna.",
        "", "Troppi ritardi: scrivi tu ai clienti prima che scrivano loro, apri le contestazioni col corriere, valuta un altro fornitore.", funnel=23),
    Kpi("da_evadere", "Ordini fermi da più di 2 giorni", "Operazioni & clienti", "n", "basso", (0.0, 2.0),
        lambda c: float(c.ordini["fermi"]) if c.ordini else None, "ordini nella sezione Spedizioni",
        "Ordini pagati non ancora spediti dopo 48 ore.",
        "", "Evadi subito gli ordini fermi: ogni giorno di ritardo aumenta rimborsi e chargeback.", funnel=24),
    Kpi("ricorrenti", "Clienti che ricomprano", "Operazioni & clienti", "%", "alto", (15.0, 30.0),
        lambda c: _ratio(c.crm["ricorrenti"], c.crm["clienti"], 100) if c.crm and c.crm["clienti"] else None,
        "clienti nel CRM",
        "Quanti clienti hanno fatto più di un ordine.",
        "Email post-acquisto (istruzioni, recensione, sconto per il secondo ordine) e prodotti complementari.",
        "Clienti fedeli: lancia un abbonamento o un bundle ricorrente.", funnel=30),
]

CATALOGO = {DIGITALE: DIGITALE_KPI, ECOMMERCE: ECOMMERCE_KPI}

# Sigla e nome inglese (come li trovi su Shopify, Meta, guide e corsi): id -> (sigla, nome in inglese).
# La sigla c'è solo quando è davvero in uso nel settore: niente sigle inventate.
INGLESE: dict[str, tuple[str, str]] = {
    "tasso_keyword": ("", "Keyword Comment Rate"),
    "crescita_follower": ("", "Follower Growth Rate"),
    "engagement": ("ER", "Engagement Rate"),
    "dm_iscritto": ("", "Opt-in Rate"),
    "iscritto_vendita": ("L2C", "Lead-to-Customer Rate"),
    "reach_vendita": ("", "Reach-to-Sale Rate"),
    "aov": ("AOV", "Average Order Value"),
    "ricavo_iscritto": ("RPS", "Revenue per Subscriber"),
    "rpm": ("RPM", "Revenue per Mille"),
    "crescita_ricavi": ("", "Revenue Growth Rate"),
    "costanza": ("", "Posting Consistency"),
    "ricorrenti": ("RPR", "Repeat Purchase Rate"),
    "followup_scaduti": ("", "Overdue Follow-ups"),
    "ctr": ("CTR", "Click-Through Rate"),
    "cpm": ("CPM", "Cost per Mille"),
    "cpc": ("CPC", "Cost per Click"),
    "atc_rate": ("ATC", "Add-to-Cart Rate"),
    "checkout_completion": ("", "Checkout Completion Rate"),
    "abbandono_carrello": ("CAR", "Cart Abandonment Rate"),
    "conversion_rate": ("CR", "Conversion Rate"),
    "roas": ("ROAS", "Return on Ad Spend"),
    "roas_vs_pareggio": ("BE-ROAS", "ROAS vs Break-even ROAS"),
    "cpa_su_aov": ("CPA/AOV", "Cost per Acquisition to Average Order Value"),
    "margine_lordo": ("GM", "Gross Margin"),
    "margine_netto": ("NPM", "Net Profit Margin"),
    "profitto": ("", "Net Profit"),
    "tasso_resi": ("", "Return & Refund Rate"),
    "costo_spedizioni": ("", "Shipping Cost Ratio"),
    "tempo_consegna": ("", "Average Delivery Time"),
    "ordini_ritardo": ("", "Late Shipment Rate"),
    "da_evadere": ("", "Unfulfilled Orders"),
}
IMBUTO = {
    DIGITALE: ["tasso_keyword", "dm_iscritto", "iscritto_vendita", "aov"],
    ECOMMERCE: ["ctr", "atc_rate", "checkout_completion", "aov", "roas_vs_pareggio"],
}


def evaluate(value: float | None, direzione: str, rng: tuple[float | None, float | None]) -> str:
    if value is None:
        return "attesa"
    lo, hi = rng
    if direzione == "alto":
        if hi is not None and value > hi:
            return "eccellente"
        if lo is None or value >= lo:
            return "buono"
        if lo > 0 and value >= lo * 0.8:
            return "attenzione"
        return "critico"
    # "basso": meno è meglio
    if lo is not None and value < lo and lo > 0:
        return "eccellente"
    if hi is None or value <= hi:
        return "buono"
    if value <= hi * 1.25 or (hi == 0 and value <= 1):
        return "attenzione"
    return "critico"


# ------------------------------------------------------------------ dati
def _period_totals(per_day: list[dict], start: date, end: date) -> dict[str, float]:
    out: dict[str, float] = {}
    for p in per_day:
        d = date.fromisoformat(p["data"])
        if start <= d <= end:
            for k, v in p.items():
                if k != "data":
                    out[k] = out.get(k, 0) + v
    return out


def _engagement(path: Path, start: date, end: date) -> tuple[float, float] | None:
    from .dashboard import _read_csv
    fields, rows = _read_csv(path)
    if not rows:
        return None
    low = {f: f.strip().lower() for f in fields}
    pick = lambda *n: next((f for f, l in low.items() if l in n), None)  # noqa: E731
    cd, cs, cc, cr = pick("data", "date", "giorno"), pick("salvataggi", "saves"), pick("condivisioni", "shares"), pick("reach", "copertura")
    if not (cr and (cs or cc)):
        return None
    inter = reach = 0.0
    for r in rows:
        d = _parse_date(r.get(cd, "")) if cd else None
        if cd and (not d or not (start <= d <= end)):
            continue
        rv = _num(r.get(cr, ""))
        if not rv:
            continue
        reach += rv
        inter += (_num(r.get(cs, "")) or 0) + (_num(r.get(cc, "")) or 0)
    return (inter, reach) if reach else None


def build_context(store: Store, slugs: list[str], tipo: str, giorni: int, today: date | None = None) -> Ctx:
    from . import crm as crm_mod
    from . import ecommerce as ecom
    today = today or date.today()
    start, end = today - timedelta(days=giorni - 1), today
    pstart, pend = start - timedelta(days=giorni), start - timedelta(days=1)
    ctx = Ctx(giorni=giorni)
    metriche = mondo(tipo)["metriche"]
    from .store import read_metrics
    eng_i = eng_r = 0.0
    content_days: set[str] = set()
    cartella = mondo(tipo)["cartella_contenuti"]
    for slug in slugs:
        d = store.brand_dir(slug)
        m = read_metrics(d / "09-crescita" / "metriche.csv", today, metriche)
        if not m["disponibili"]:
            continue
        ctx.cols |= {k for k in m.get("totali", {})}
        # serie giornaliera completa: rileggiamo per periodi più lunghi di 28 giorni
        per_day = _all_days(d / "09-crescita" / "metriche.csv", metriche)
        for k, v in _period_totals(per_day, start, end).items():
            ctx.cur[k] = ctx.cur.get(k, 0) + v
        for k, v in _period_totals(per_day, pstart, pend).items():
            ctx.prev[k] = ctx.prev.get(k, 0) + v
    for slug in slugs:
        d = store.brand_dir(slug)
        if tipo == DIGITALE:
            e = _engagement(d / "09-crescita" / "contenuti.csv", start, end)
            if e:
                eng_i, eng_r = eng_i + e[0], eng_r + e[1]
            folder = d / cartella
            if folder.is_dir():
                for sub in folder.iterdir():
                    if sub.is_dir() and any(sub.iterdir()):
                        dd = _parse_date(sub.name)
                        if dd and start <= dd <= end:
                            content_days.add(f"{slug}:{dd.isoformat()}")
    if eng_r:
        ctx.engagement = (eng_i, eng_r)
    if tipo == DIGITALE and slugs:
        per_brand_days = len(content_days) / len(slugs)
        ctx.giorni_contenuti = round(per_brand_days / giorni * 7, 1)
    crm_sum = crm_mod.summary_many(store, slugs, tipo, today)
    if crm_sum["contatti"]:
        ctx.crm = crm_sum
    if tipo == ECOMMERCE:
        osum = ecom.orders_summary_many(store, slugs, today, start, end)
        if osum["totale"]:
            ctx.ordini = osum
    return ctx


def _all_days(path: Path, metriche: dict) -> list[dict]:
    """Tutti i giorni di metriche.csv (non solo gli ultimi 28)."""
    from .dashboard import _canon, _read_csv
    fields, rows = _read_csv(path)
    mapping = {f: _canon(f, metriche) for f in fields}
    out: dict[str, dict] = {}
    for r in rows:
        day = None
        vals: dict[str, float] = {}
        for f, v in r.items():
            key = mapping.get(f)
            if key == "data":
                day = _parse_date(v or "")
            elif key in metriche:
                n = _num(v or "")
                if n is not None:
                    vals[key] = vals.get(key, 0) + n
        if day:
            bucket = out.setdefault(day.isoformat(), {"data": day.isoformat()})
            for k, n in vals.items():
                bucket[k] = bucket.get(k, 0) + n
    return list(out.values())


# ------------------------------------------------------------------ range personalizzati
def ranges_path(store: Store, slug: str) -> Path:
    return store.brand_dir(slug) / "kpi-range.json"


def load_ranges(store: Store, slug: str) -> dict[str, list]:
    try:
        data = json.loads(ranges_path(store, slug).read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def save_range(store: Store, slug: str, kid: str, lo: Any, hi: Any) -> dict:
    tipo = store.tipo_of(slug)
    if kid not in {k.id for k in CATALOGO[tipo]}:
        raise ValueError("KPI sconosciuto")
    data = load_ranges(store, slug)
    if lo in (None, "") and hi in (None, ""):
        data.pop(kid, None)                 # torna al range predefinito
    else:
        parse = lambda x: None if x in (None, "") else (float(x) if isinstance(x, (int, float)) else _num(str(x)))  # noqa: E731
        a, b = parse(lo), parse(hi)
        if (lo not in (None, "") and a is None) or (hi not in (None, "") and b is None):
            raise ValueError("Il range deve essere fatto di numeri")
        if a is not None and b is not None and a > b:
            raise ValueError("Il minimo non può superare il massimo")
        data[kid] = [a, b]
    path = ranges_path(store, slug)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2), encoding="utf-8")
    return data


# ------------------------------------------------------------------ valutazione
def _fmt(v: float | None, unita: str) -> str:
    if v is None:
        return "—"
    if unita == "€":
        return f"{v:,.2f} €".replace(",", "X").replace(".", ",").replace("X", ".")
    if unita in ("n",):
        return f"{v:.0f}"
    s = f"{v:.2f}" if unita in ("x",) or abs(v) < 1 else f"{v:.1f}"
    s = s.replace(".", ",")
    return {"%": f"{s}%", "x": f"{s}x", "gg": f"{s} gg", "/7": f"{s}/7"}.get(unita, s)


def _fmt_range(rng: tuple, unita: str) -> str:
    lo, hi = rng
    if lo is not None and hi is not None:
        return f"{_fmt(lo, unita)} – {_fmt(hi, unita)}"
    if lo is not None:
        return f"sopra {_fmt(lo, unita)}"
    if hi is not None:
        return f"sotto {_fmt(hi, unita)}"
    return "—"


def build_kpi(store: Store, slug: str, giorni: int = 7, today: date | None = None) -> dict:
    giorni = 28 if giorni == 28 else 7
    today = today or date.today()
    tipo = store.tipo_of(slug)
    if is_hub(slug):
        brands = store.list_brands(tipo)
        slugs = [b["slug"] for b in brands]
        fase = None
    else:
        info = store.brand_info(slug)
        slugs = [slug]
        cur = next((f for f in info["fasi"] if f["id"] == info["fase_corrente"]), None)
        fase = {"id": info["fase_corrente"], "nome": cur["nome"] if cur else "", "indice": (info["fasi"].index(cur) + 1) if cur else 0,
                "totale": len(info["fasi"])}
    ctx = build_context(store, slugs, tipo, giorni, today)
    custom = load_ranges(store, slug)
    items = []
    for k in CATALOGO[tipo]:
        rng = tuple(custom.get(k.id) or k.range)
        try:
            value = k.calcolo(ctx)
        except (TypeError, ZeroDivisionError, KeyError):
            value = None
        stato = evaluate(value, k.direzione, rng)
        sim, etichetta, punti = STATI[stato]
        consiglio = ""
        if stato in ("attenzione", "critico"):
            consiglio = k.se_basso if k.direzione == "alto" else k.se_alto
        elif stato == "eccellente":
            consiglio = k.se_alto if k.direzione == "alto" else ""
        items.append({
            "id": k.id, "nome": k.nome, "sigla": INGLESE.get(k.id, ("", ""))[0], "nome_en": INGLESE.get(k.id, ("", ""))[1], "gruppo": k.gruppo, "unita": k.unita, "direzione": k.direzione,
            "valore": None if value is None else round(value, 4), "valore_fmt": _fmt(value, k.unita),
            "range": list(rng), "range_fmt": _fmt_range(rng, k.unita), "range_personalizzato": k.id in custom,
            "range_predefinito": list(k.range), "stato": stato, "simbolo": sim, "etichetta": etichetta, "punti": punti,
            "descrizione": k.descr, "servono": k.servono, "consiglio": consiglio, "funnel": k.funnel,
        })
    giudizio = assess(items, ctx, tipo, fase, giorni, len(slugs), is_hub(slug))
    gruppi = list(dict.fromkeys(i["gruppo"] for i in items))
    return {"slug": slug, "mondo": tipo, "giorni": giorni, "oggi": today.isoformat(), "gruppi": gruppi, "kpi": items,
            "valutazione": giudizio, "legenda": [{"stato": s, "simbolo": v[0], "etichetta": v[1]} for s, v in STATI.items()]}


def assess(items: list[dict], ctx: Ctx, tipo: str, fase: dict | None, giorni: int, n_brand: int, hub: bool) -> dict:
    """Il giudizio finale: punteggio, collo di bottiglia, punti forti, priorità e un testo che li mette in contesto."""
    valutati = [i for i in items if i["stato"] != "attesa"]
    attesa = [i for i in items if i["stato"] == "attesa"]
    nome_b, nome_bb = ("store", "store") if tipo == ECOMMERCE else ("brand", "brand")
    if not valutati:
        servono = list(dict.fromkeys(i["servono"] for i in attesa))[:4]
        if hub and not n_brand:
            testo = f"Non c'è ancora nessuno {nome_b} in questo mondo: crealo e i KPI si accendono man mano che registri i numeri." if tipo == ECOMMERCE else "Non c'è ancora nessun brand in questo mondo: crealo e i KPI si accendono man mano che registri i numeri."
        elif fase and fase["indice"] and fase["indice"] < 5:
            testo = (f"{'Lo store' if tipo == ECOMMERCE else 'Il brand'} è alla fase {fase['indice']} di {fase['totale']} ({fase['nome']}): è normale non avere ancora numeri. "
                     "I KPI si accendono da soli appena registri i primi dati.")
        else:
            testo = "Nessun KPI calcolabile negli ultimi " + str(giorni) + " giorni. Per accenderli registra: " + "; ".join(servono) + "."
        return {"punteggio": None, "voto": "In attesa", "simbolo": "○", "testo": testo, "collo": None, "forti": [], "priorita": [],
                "avvisi": [], "copertura": f"0 di {len(items)}"}
    punteggio = round(sum(i["punti"] for i in valutati) / len(valutati))
    voto = "Ottimo" if punteggio >= 80 else "Buono" if punteggio >= 65 else "Da migliorare" if punteggio >= 45 else "Critico"
    simbolo = "▲" if punteggio >= 80 else "●" if punteggio >= 65 else "◐" if punteggio >= 45 else "✕"
    by = {i["id"]: i for i in items}
    collo = None
    for kid in IMBUTO[tipo]:
        i = by.get(kid)
        if i and i["stato"] == "critico":
            collo = i
            break
    if not collo:
        collo = next((by[k] for k in IMBUTO[tipo] if by.get(k) and by[k]["stato"] == "attenzione"), None)
    forti = [i for i in valutati if i["stato"] == "eccellente"]
    deboli = sorted([i for i in valutati if i["stato"] in ("critico", "attenzione")],
                    key=lambda i: (0 if i["stato"] == "critico" else 1, i["funnel"]))
    priorita = []
    for i in ([collo] if collo else []) + deboli:
        if i and i["consiglio"] and i["consiglio"] not in [p["azione"] for p in priorita]:
            priorita.append({"kpi": i["nome"], "simbolo": i["simbolo"], "azione": i["consiglio"]})
        if len(priorita) == 3:
            break
    avvisi = []
    if tipo == ECOMMERCE:
        prof = by.get("profitto")
        if prof and prof["valore"] is not None and prof["valore"] < 0:
            avvisi.append(f"Nel periodo sei in perdita di {prof['valore_fmt'].lstrip('-')}: prima di tutto ferma le campagne sotto il ROAS di pareggio.")
        rp = by.get("roas_vs_pareggio")
        if rp and rp["valore"] is not None and rp["valore"] < 1:
            avvisi.append("Il ROAS è sotto il pareggio: ogni ordine portato dalle ads ti costa più di quanto ti lascia.")
        small = (ctx.v("ordini") or 0) < 15 or (ctx.v("sessioni") or 0) < 500
        volume = f"{_fmt(ctx.v('ordini'), 'n')} ordini e {_fmt(ctx.v('sessioni'), 'n')} sessioni" if ctx.v("ordini") is not None else None
    else:
        small = (ctx.v("reach") or 0) < 2000 or (ctx.v("iscritti") or 0) < 30
        volume = f"{_fmt(ctx.v('reach'), 'n')} persone raggiunte e {_fmt(ctx.v('vendite'), 'n')} vendite" if ctx.v("reach") is not None else None
    trend = by.get("crescita_ricavi")
    parti = []
    scope = (f"tutti gli store ({n_brand})" if tipo == ECOMMERCE else f"tutti i brand ({n_brand})") if hub else f"questo {nome_b}"
    parti.append(f"{voto} ({punteggio}/100) per {scope} negli ultimi {giorni} giorni: "
                 f"{sum(1 for i in valutati if i['stato'] in ('buono', 'eccellente'))} KPI su {len(valutati)} sono nel range o sopra.")
    if fase and fase["nome"]:
        parti.append(f"Siamo alla fase {fase['indice']} di {fase['totale']} ({fase['nome'].lower()}), quindi i numeri vanno letti per quello che "
                     f"questa fase deve produrre.")
    if volume:
        parti.append(f"Base dei calcoli: {volume}." + (" Il campione è piccolo, i rapporti possono oscillare molto: "
                                                       "guarda la tendenza più del singolo valore." if small else ""))
    if collo:
        parti.append(f"Il collo di bottiglia è «{collo['nome']}» ({collo['valore_fmt']}, range {collo['range_fmt']}): "
                     f"è lì che si perde la maggior parte del potenziale, e migliorarlo alza tutto quello che viene dopo.")
    elif not deboli:
        parti.append("Nessun passaggio dell'imbuto è sotto il range: il prossimo passo è aumentare il volume (più reach o più traffico).")
    if forti:
        parti.append("Punti forti: " + ", ".join(f"{i['nome'].lower()} ({i['valore_fmt']})" for i in forti[:3]) + ".")
    if trend and trend["valore"] is not None:
        if trend["valore"] < 0:
            parti.append(f"I ricavi sono in calo del {abs(trend['valore']):.0f}% rispetto al periodo prima.")
        elif trend["valore"] > 0:
            parti.append(f"I ricavi crescono del {trend['valore']:.0f}% rispetto al periodo prima.")
    if attesa:
        parti.append(f"{len(attesa)} KPI sono ancora in attesa di dati: registrando anche "
                     + "; ".join(list(dict.fromkeys(i["servono"] for i in attesa))[:2]) + " il quadro diventa completo.")
    return {"punteggio": punteggio, "voto": voto, "simbolo": simbolo, "testo": " ".join(parti),
            "collo": collo["id"] if collo else None, "forti": [i["id"] for i in forti], "priorita": priorita, "avvisi": avvisi,
            "copertura": f"{len(valutati)} di {len(items)}"}
