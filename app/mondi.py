"""I due mondi di Neo: prodotti digitali (il Neo arancione di sempre) ed e-commerce (la controparte verde).

Ogni mondo ha il suo hub, i suoi brand, le sue fasi, le sue colonne dei numeri, i suoi KPI e il suo tema.
Un brand appartiene a un solo mondo (campo `tipo` in stato.yaml; se manca è "digitale").
"""
from __future__ import annotations

DIGITALE = "digitale"
ECOMMERCE = "ecommerce"
HUB = "hub"
HUB_ECOM = "hub-ecom"
HUBS = (HUB, HUB_ECOM)

# Le 9 fasi di uno store e-commerce (stessa struttura di quelle digitali, cartelle numerate).
FASI_ECOMMERCE = [
    {"id": "prodotto", "nome": "Prodotto & nicchia", "cartella": "01-prodotto", "skill": "ecom-prodotto"},
    {"id": "fornitori", "nome": "Fornitori & campioni", "cartella": "02-fornitori", "skill": "ecom-fornitori"},
    {"id": "sito", "nome": "Sito & store", "cartella": "03-sito", "skill": "ecom-sito"},
    {"id": "offerta", "nome": "Offerta, prezzi & margini", "cartella": "04-offerta", "skill": "ecom-offerta"},
    {"id": "creativi", "nome": "Creativi & contenuti", "cartella": "05-creativi", "skill": "ecom-creativi"},
    {"id": "ads", "nome": "Ads & traffico", "cartella": "06-ads", "skill": "ecom-ads"},
    {"id": "spedizioni", "nome": "Ordini & spedizioni", "cartella": "07-spedizioni", "skill": "ecom-spedizioni"},
    {"id": "assistenza", "nome": "Assistenza & resi", "cartella": "08-assistenza", "skill": "ecom-assistenza"},
    {"id": "crescita", "nome": "Analisi & scala", "cartella": "09-crescita", "skill": "ecom-crescita"},
]
FASI_OPERATIVE_ECOM = ("ads", "spedizioni", "assistenza", "crescita")

# Colonne di 09-crescita/metriche.csv: chiave -> nomi riconosciuti (anche export di Shopify / Meta)
METRICHE_DIGITALE = {
    "reach": ("reach", "copertura", "account raggiunti"),
    "views": ("views", "visualizzazioni", "riproduzioni"),
    "commenti_keyword": ("commenti keyword", "commenti_keyword", "keyword"),
    "follow": ("follow", "nuovi follower", "follower"),
    "iscritti": ("iscritti", "lead", "email"),
    "vendite": ("vendite", "ordini"),
    "ricavi": ("ricavi", "fatturato", "incasso"),
}
METRICHE_ECOMMERCE = {
    "sessioni": ("sessioni", "sessions", "visite"),
    "aggiunte_carrello": ("aggiunte_carrello", "aggiunte al carrello", "add to cart", "carrelli"),
    "checkout": ("checkout", "checkout avviati", "checkout iniziati", "reached checkout"),
    "ordini": ("ordini", "orders", "vendite"),
    "ricavi": ("ricavi", "fatturato", "vendite totali", "total sales", "incasso"),
    "spesa_ads": ("spesa_ads", "spesa ads", "spesa pubblicitaria", "ad spend", "importo speso", "amount spent"),
    "impressioni": ("impressioni", "impressions"),
    "click": ("click", "clic", "link clicks", "clic sul link"),
    "cogs": ("cogs", "costo prodotti", "costo merce", "costo del venduto"),
    "costo_spedizioni": ("costo_spedizioni", "costo spedizioni", "spedizioni"),
    "rimborsi": ("rimborsi", "refunds", "resi €"),
    "resi": ("resi", "ordini resi", "returns"),
}

COLONNE_DIGITALE = [
    {"id": "reach", "nome": "Reach", "hint": "account raggiunti"},
    {"id": "views", "nome": "Views", "hint": "visualizzazioni"},
    {"id": "commenti_keyword", "nome": "Commenti keyword", "hint": "chi ha scritto la parola"},
    {"id": "follow", "nome": "Nuovi follower", "hint": "guadagnati nel giorno"},
    {"id": "iscritti", "nome": "Iscritti", "hint": "email raccolte"},
    {"id": "vendite", "nome": "Vendite", "hint": "ordini"},
    {"id": "ricavi", "nome": "Ricavi €", "hint": "incasso"},
]
COLONNE_ECOMMERCE = [
    {"id": "sessioni", "nome": "Sessioni", "hint": "visite allo store"},
    {"id": "aggiunte_carrello", "nome": "Aggiunte al carrello", "hint": "add to cart"},
    {"id": "checkout", "nome": "Checkout avviati", "hint": "reached checkout"},
    {"id": "ordini", "nome": "Ordini", "hint": "ordini pagati"},
    {"id": "ricavi", "nome": "Ricavi €", "hint": "fatturato lordo"},
    {"id": "spesa_ads", "nome": "Spesa ads €", "hint": "Meta + TikTok + Google"},
    {"id": "impressioni", "nome": "Impressioni", "hint": "delle ads"},
    {"id": "click", "nome": "Click", "hint": "click sul link delle ads"},
    {"id": "cogs", "nome": "Costo prodotti €", "hint": "quanto paghi al fornitore"},
    {"id": "costo_spedizioni", "nome": "Costo spedizioni €", "hint": "che paghi tu"},
    {"id": "rimborsi", "nome": "Rimborsi €", "hint": "soldi restituiti"},
    {"id": "resi", "nome": "Resi", "hint": "numero di ordini resi"},
]

MONDI: dict[str, dict] = {
    DIGITALE: {
        "id": DIGITALE, "nome": "Prodotti digitali", "breve": "Digitale", "hub": HUB, "hub_nome": "Hub",
        "sottotitolo": "centro di comando per prodotti digitali", "tema": None,
        "metriche": METRICHE_DIGITALE, "colonne": COLONNE_DIGITALE,
        "principale": "vendite", "vitali": ["vendite", "ricavi", "iscritti", "reach"],
        "obiettivi": ["vendite", "ricavi", "iscritti", "commenti_keyword", "reach", "follow"],
        "cartella_contenuti": "07-contenuti", "skill_brief": "oggi", "skill_analisi": "crescita",
        "stadi_crm": [
            {"id": "lead", "nome": "Lead", "sigla": "MQL", "en": "Marketing Qualified Lead", "desc": "ha commentato la keyword o scritto in DM"},
            {"id": "iscritto", "nome": "Iscritto", "sigla": "", "en": "Subscriber", "desc": "ha lasciato l'email"},
            {"id": "caldo", "nome": "Caldo", "sigla": "SQL", "en": "Sales Qualified Lead", "desc": "interessato, in trattativa o ha aperto il carrello"},
            {"id": "cliente", "nome": "Cliente", "sigla": "", "en": "First-Time Customer", "desc": "ha comprato una volta"},
            {"id": "ricorrente", "nome": "Ricorrente", "sigla": "", "en": "Repeat Customer", "desc": "ha comprato più volte"},
            {"id": "perso", "nome": "Perso", "sigla": "", "en": "Closed Lost / Churned", "desc": "non interessato o non risponde più"},
        ],
    },
    ECOMMERCE: {
        "id": ECOMMERCE, "nome": "E-commerce", "breve": "E-commerce", "hub": HUB_ECOM, "hub_nome": "Hub e-com",
        "sottotitolo": "centro di comando e-commerce", "tema": "smeraldo",
        "metriche": METRICHE_ECOMMERCE, "colonne": COLONNE_ECOMMERCE,
        "principale": "ordini", "vitali": ["ricavi", "ordini", "sessioni", "spesa_ads"],
        "obiettivi": ["ordini", "ricavi", "sessioni"],
        "cartella_contenuti": "05-creativi", "skill_brief": "ecom-oggi", "skill_analisi": "ecom-crescita",
        "stadi_crm": [
            {"id": "iscritto", "nome": "Iscritto", "sigla": "", "en": "Subscriber", "desc": "newsletter, popup o lead dalle ads"},
            {"id": "carrello", "nome": "Carrello abbandonato", "sigla": "", "en": "Abandoned Cart", "desc": "ha lasciato il checkout a metà"},
            {"id": "cliente", "nome": "Cliente", "sigla": "", "en": "First-Time Customer", "desc": "primo ordine"},
            {"id": "ricorrente", "nome": "Ricorrente", "sigla": "", "en": "Repeat Customer", "desc": "due o più ordini"},
            {"id": "vip", "nome": "VIP", "sigla": "VIP", "en": "High-Value Customer", "desc": "spende molto o compra spesso"},
            {"id": "problema", "nome": "Reso / problema", "sigla": "RMA", "en": "Return / Customer Issue", "desc": "reso, rimborso, reclamo aperto"},
            {"id": "perso", "nome": "Perso", "sigla": "", "en": "Churned Customer", "desc": "non compra più"},
        ],
    },
}


def mondo(mid: str | None) -> dict:
    return MONDI.get(mid or DIGITALE, MONDI[DIGITALE])


def is_hub(slug: str | None) -> bool:
    return slug in HUBS


def hub_of(mid: str | None) -> str:
    return mondo(mid)["hub"]


def mondo_of_hub(slug: str) -> str:
    return ECOMMERCE if slug == HUB_ECOM else DIGITALE


def public() -> dict:
    """La versione da mandare all'interfaccia (senza le tabelle degli alias)."""
    out = {}
    for mid, m in MONDI.items():
        out[mid] = {k: v for k, v in m.items() if k != "metriche"}
        out[mid]["fasi"] = FASI_ECOMMERCE if mid == ECOMMERCE else None
    return out
