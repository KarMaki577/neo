"""La rete di Neo: reparti, skill, agenti, strumenti, MCP, API, voce, brand e documenti come un grafo.

Serve al reparto "Rete" della dashboard. Ogni nodo ha uno stato:
  attivo   = installato/collegato e pronto
  spento   = previsto ma non ancora attivato (es. ManyChat senza chiave)
  info     = nodo di struttura (reparti, cartelle)
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

from .config import Config
from .mondi import DIGITALE, ECOMMERCE, HUB_ECOM, is_hub
from .store import Store
from .voice import stt, tts
from .voice import wakeword as ww

# reparto -> skill del workspace che gli appartengono
DEPARTMENTS: list[tuple[str, str, str, list[str]]] = [
    ("strategia", "Strategia", "Nicchia, posizionamento e ricerca di mercato", ["nicchia", "ricerca"]),
    ("prodotto", "Prodotto", "Creazione del prodotto, offerta e prezzi", ["prodotto", "offerta"]),
    ("vendite", "Vendite", "Funnel, pagine di vendita, email e lancio", ["funnel", "lancio"]),
    ("contenuti", "Contenuti", "Account social e contenuti di ogni giorno", ["account", "contenuti"]),
    ("analisi", "Analisi & KPI", "Numeri, KPI con range, esperimenti, brief del giorno", ["crescita", "oggi"]),
    ("clienti", "Clienti & CRM", "Lead, iscritti, clienti e follow-up", ["crm"]),
    ("integrazioni", "Integrazioni", "Collegamenti con servizi esterni", ["integrazioni"]),
    ("memoria", "Memoria", "Brand, documenti, decisioni e conoscenze", []),
    ("sensi", "Voce", "Ascolto e parola", []),
    ("automazioni", "Routine", "Quello che Neo fa da solo a orari fissi", []),
    ("strumenti", "Strumenti", "Come Neo agisce: web, file, comandi", []),
]

# la controparte verde: i reparti dell'e-commerce
DEPARTMENTS_ECOM: list[tuple[str, str, str, list[str]]] = [
    ("prodotto", "Prodotto & fornitori", "Ricerca prodotti vincenti, fornitori, campioni", ["ecom-prodotto", "ecom-fornitori"]),
    ("store", "Store", "Sito, pagina prodotto, offerta, prezzi e margini", ["ecom-sito", "ecom-offerta"]),
    ("marketing", "Marketing & ads", "Creativi, UGC, Meta / TikTok / Google Ads", ["ecom-creativi", "ecom-ads"]),
    ("operazioni", "Ordini & spedizioni", "Evasione, corrieri, tracking, ritardi", ["ecom-spedizioni"]),
    ("clienti", "Clienti & CRM", "Assistenza, resi, recensioni, clienti ricorrenti", ["ecom-assistenza", "crm"]),
    ("analisi", "Analisi & KPI", "KPI con range, profitto, scala, brief del giorno", ["ecom-crescita", "ecom-oggi"]),
    ("integrazioni", "Integrazioni", "Shopify, piattaforme ads, corrieri", ["integrazioni"]),
    ("memoria", "Memoria", "Store, documenti, decisioni e conoscenze", []),
    ("sensi", "Voce", "Ascolto e parola", []),
    ("automazioni", "Routine", "Quello che Neo fa da solo a orari fissi", []),
    ("strumenti", "Strumenti", "Come Neo agisce: web, file, comandi", []),
]
SERVICES_ECOM = [
    ("shopify", "Shopify", "integrazioni", "SHOPIFY_ACCESS_TOKEN", "Ordini, prodotti e clienti dello store"),
    ("meta_ads", "Meta Ads", "marketing", "META_ADS_TOKEN", "Campagne Facebook e Instagram"),
    ("tiktok_ads", "TikTok Ads", "marketing", "TIKTOK_ADS_TOKEN", "Campagne TikTok"),
    ("google_ads", "Google Ads", "marketing", "GOOGLE_ADS_TOKEN", "Search, Shopping e Performance Max"),
    ("track17", "17TRACK", "operazioni", "TRACK17_API_KEY", "Tracking automatico delle spedizioni"),
    ("klaviyo", "Klaviyo", "clienti", "KLAVIYO_API_KEY", "Email e SMS: carrello abbandonato, post-acquisto"),
]

# servizi esterni: (id, nome, reparto, variabile .env, descrizione)
SERVICES = [
    ("manychat", "ManyChat", "integrazioni", "MANYCHAT_API_KEY", "DM automatici da Instagram (API col piano Pro)"),
    ("kit", "Kit", "integrazioni", "KIT_API_SECRET", "Email, lead magnet e landing"),
    ("vercel", "Vercel", "integrazioni", "VERCEL_TOKEN", "Pubblicazione di landing e siti"),
    ("instagram", "Instagram API", "integrazioni", "INSTAGRAM_ACCESS_TOKEN", "Insights e pubblicazione automatica"),
]

TOOLS = [
    ("web", "Ricerca web", "WebSearch e WebFetch: cerca e legge pagine"),
    ("file", "File", "Legge e scrive i documenti del workspace"),
    ("cmd", "Comandi", "Esegue programmi sul PC (solo in modalità Autonoma)"),
    ("agenti", "Sub-agenti", "Delega ricerche in parallelo"),
]


def tool_node(name: str, inp: dict | None, ws: Path | None = None) -> list[str]:
    """Quali nodi della rete si accendono quando Neo usa uno strumento."""
    inp = inp or {}
    nodes: list[str] = []
    if name in ("WebSearch", "WebFetch"):
        nodes.append("tool:web")
    elif name in ("Read", "Write", "Edit", "Glob", "Grep", "NotebookEdit"):
        nodes.append("tool:file")
        path = str(inp.get("file_path") or inp.get("path") or "").replace("\\", "/")
        m = re.search(r"brands/([a-z0-9-]+)/", path)
        if m:
            nodes.append(f"brand:{m.group(1)}")
        if "CreativeStrategist" in path:
            nodes.append("agent:creative-strategist")
        if "carousel-builder" in path:
            nodes.append("gskill:carousel-builder")
    elif name in ("Bash", "PowerShell"):
        nodes.append("tool:cmd")
        cmd = str(inp.get("command", ""))
        if "carousel" in cmd.lower():
            nodes.append("gskill:carousel-builder")
        if cmd.strip().startswith("git"):
            nodes.append("svc:github")
        if "agent-reach" in cmd:
            nodes.append("plugin:agent-reach")
        if re.search(r"\bstrix\b", cmd):
            nodes.append("plugin:strix")
    elif name == "Skill":
        skill = str(inp.get("skill") or inp.get("name") or "")
        nodes.append(f"skill:{skill}")
        nodes.append(f"gskill:{skill}")
        if ":" in skill:  # skill di un plugin, es. "strix:penetration-testing-with-strix"
            nodes.append(f"plugin:{skill.split(':', 1)[0]}")
    elif name in ("Task", "Agent"):
        nodes.append("tool:agenti")
        sub = str(inp.get("subagent_type") or "")
        if sub:
            nodes.append(f"agent:{sub}")
    elif name.startswith("mcp__"):
        parts = name.split("__")
        if len(parts) >= 2:
            nodes.append(f"mcp:{parts[1]}")
            if parts[1].startswith("plugin_"):  # mcp__plugin_<plugin>_<server>__tool
                nodes.append(f"plugin:{parts[1][7:].rsplit('_', 1)[0]}")
    return nodes


def _frontmatter_description(skill_md: Path) -> str:
    try:
        text = skill_md.read_text(encoding="utf-8", errors="replace")[:3000]
    except OSError:
        return ""
    m = re.search(r"^description:\s*(.+)$", text, re.M)
    return (m.group(1).strip() if m else "")[:220]


def _env_keys(path: Path) -> dict[str, bool]:
    """Quali variabili sono valorizzate in un file .env (non restituisce MAI i valori)."""
    out: dict[str, bool] = {}
    try:
        for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.split("=", 1)
                out[k.strip()] = bool(v.strip().strip('"').strip("'"))
    except OSError:
        pass
    return out


def _mcp_servers(ws: Path) -> list[str]:
    """Nomi dei server MCP configurati per Claude Code (globali, del progetto o del workspace)."""
    names: set[str] = set()
    candidates = [Path.home() / ".claude.json", ws / ".mcp.json"]
    for path in candidates:
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        names.update((data.get("mcpServers") or {}).keys())
        for proj_path, proj in (data.get("projects") or {}).items():
            try:
                if Path(proj_path).resolve() == ws.resolve():
                    names.update((proj.get("mcpServers") or {}).keys())
            except OSError:
                continue
    return sorted(names)


def build_network(cfg: Config, store: Store, brain_ready: bool, routines: list[dict] | None = None,
                  files_per_brand: int = 24, prefs: dict | None = None, mondo: str = DIGITALE) -> dict[str, Any]:
    ecom = mondo == ECOMMERCE
    departments = DEPARTMENTS_ECOM if ecom else DEPARTMENTS
    services = SERVICES_ECOM if ecom else SERVICES
    nodes: list[dict] = []
    edges: list[list[str]] = []
    ids: set[str] = set()

    def add(nid: str, label: str, kind: str, stato: str = "info", desc: str = "", parent: str | None = None, **extra):
        if nid in ids:
            return
        ids.add(nid)
        nodes.append({"id": nid, "label": label, "tipo": kind, "stato": stato, "desc": desc, **extra})
        if parent:
            edges.append([parent, nid])

    ws = store.ws
    add("core", cfg.nome + (" e-com" if ecom else ""), "core", "attivo" if brain_ready else "spento",
        ("Il cervello in modalità e-commerce: Claude Code con il tuo abbonamento" if ecom else "Il cervello: Claude Code con il tuo abbonamento")
        if brain_ready else "Claude Code non trovato: vedi INSTALLA.md")
    for dep_id, name, desc, _skills in departments:
        add(f"dep:{dep_id}", name, "reparto", "info", desc, "core")

    # skill del workspace (ogni mondo vede le sue: le ecom-* solo nell'e-commerce)
    skills_dir = ws / ".claude" / "skills"
    dep_of = {s: d for d, _n, _ds, ss in departments for s in ss}
    if skills_dir.is_dir():
        for d in sorted(skills_dir.iterdir()):
            if (d / "SKILL.md").exists():
                if d.name.startswith("ecom-") != ecom and d.name not in ("crm", "integrazioni"):
                    continue
                dep = dep_of.get(d.name, "analisi")
                add(f"skill:{d.name}", d.name, "skill", "attivo", _frontmatter_description(d / "SKILL.md"), f"dep:{dep}")

    # skill e agenti globali di Claude Code
    gskills = Path.home() / ".claude" / "skills"
    if gskills.is_dir():
        for d in sorted(gskills.iterdir()):
            if (d / "SKILL.md").exists():
                dep = ("marketing" if ecom else "contenuti") if "carousel" in d.name else "strumenti"
                add(f"gskill:{d.name}", d.name, "skill", "attivo", _frontmatter_description(d / "SKILL.md"), f"dep:{dep}")
    if "gskill:carousel-builder" not in ids and not ecom:
        add("gskill:carousel-builder", "carousel-builder", "skill", "spento", "Caroselli Instagram: non trovato in ~/.claude/skills", "dep:contenuti")
    agents_dir = Path.home() / ".claude" / "agents"
    if agents_dir.is_dir():
        for f in sorted(agents_dir.glob("*.md")):
            dep = ("marketing" if ecom else "contenuti") if "creative" in f.stem else "strumenti"
            add(f"agent:{f.stem}", f.stem, "agente", "attivo", _frontmatter_description(f), f"dep:{dep}")
    if "agent:creative-strategist" not in ids and not ecom:
        add("agent:creative-strategist", "creative-strategist", "agente", "spento", "Copywriter: non trovato in ~/.claude/agents", "dep:contenuti")

    # conoscenze (framework di marketing)
    for extra in cfg.cartelle_extra():
        kn = extra / "_brand_" / "knowledge"
        if kn.is_dir():
            add("mem:knowledge", "Framework", "memoria", "attivo", "Schwartz, Hormozi, Printing Ecom System e riassunti", "dep:memoria")
            for f in sorted(kn.glob("*.md"))[:8]:
                add(f"kn:{f.stem}", f.stem.replace("_", " "), "documento", "attivo", "Framework di marketing", "mem:knowledge")
            edges.append(["mem:knowledge", "agent:creative-strategist"])
            break
    add("mem:manuale", "CLAUDE.md", "memoria", "attivo" if (ws / "CLAUDE.md").exists() else "spento", "Il manuale operativo di Neo", "dep:memoria")

    # strumenti
    for tid, name, desc in TOOLS:
        add(f"tool:{tid}", name, "strumento", "attivo", desc, "dep:strumenti")

    # voce
    add("voice:whisper", "Whisper", "voce", "attivo" if stt.available() else "spento", "Capisce quello che dici (offline)", "dep:sensi")
    add("voice:vosk", "Parola di attivazione", "voce", "attivo" if ww.available() else "spento", f"Si attiva quando dici «{cfg.nome}»", "dep:sensi")
    add("voice:tts", "Voce neurale", "voce", "attivo" if tts.available() else "spento", "La voce con cui ti risponde", "dep:sensi")

    # routine
    ecom_targets = ("ecom_tutti", "ecom_operativi", HUB_ECOM)
    for r in routines or []:
        if r.get("tipo") != "backup" and (r.get("bersaglio") in ecom_targets) != ecom:
            continue
        when = f"alle {r.get('orario', '')}" + ("" if len(r.get("giorni") or []) == 7 else ", solo alcuni giorni")
        add(f"routine:{r['id']}", r["nome"], "routine", "attivo" if r.get("attiva") else "spento",
            f"{r.get('descrizione') or ''} ({when})".strip(), "dep:automazioni")

    # servizi esterni / API
    env = _env_keys(cfg.root / ".env")
    for sid, name, dep, key, desc in services:
        add(f"svc:{sid}", name, "api", "attivo" if env.get(key) else "spento",
            desc + ("" if env.get(key) else f" (da attivare: {key} nel file .env)"), f"dep:{dep}")
    git_ok = (cfg.root / ".git").exists()
    add("svc:github", "GitHub", "api", "attivo" if git_ok else "spento",
        "Backup e aggiornamenti" + ("" if git_ok else " (cartella non collegata a un repository)"), "dep:integrazioni")
    fal_ok = any(_env_keys(p / ".env").get("FAL_KEY") for p in cfg.cartelle_extra() if p.exists())
    add("svc:fal", "fal.ai", "api", "attivo" if fal_ok else "spento", "Immagini di copertina dei caroselli", "gskill:carousel-builder")

    # server MCP collegati a Claude Code
    for name in _mcp_servers(ws):
        add(f"mcp:{name}", name, "mcp", "attivo", "Server MCP collegato a Claude Code", "dep:integrazioni")

    # plugin di Claude Code installati con installa-plugin-claude.bat (quelli attivi in Neo si scelgono in Sistema)
    from . import estensioni
    inst = estensioni.installed_plugins()
    in_neo = estensioni.settings_payload(estensioni.states(prefs or {}))["enabledPlugins"]
    for pid in estensioni.TUTTI_I_PLUGIN:
        nome = pid.split("@")[0]
        if pid not in inst:
            stato, desc = "spento", "Plugin di Claude Code non installato: esegui installa-plugin-claude.bat"
        elif not in_neo.get(pid):
            stato, desc = "spento", "Installato in Claude Code, spento dentro Neo (Sistema → Estensioni)"
        else:
            stato, desc = "attivo", "Plugin di Claude Code attivo anche in Neo"
        add(f"plugin:{nome}", nome, "strumento", stato, desc, "dep:strumenti")

    # dati di lavoro: CRM, KPI, ordini
    brands_m = store.list_brands(ECOMMERCE if ecom else DIGITALE)
    has_crm = any((store.brand_dir(b["slug"]) / "crm.json").exists() for b in brands_m)
    add("data:crm", "CRM", "memoria", "attivo" if has_crm else "spento",
        "Contatti e clienti di ogni brand (crm.json)" + ("" if has_crm else ": ancora vuoto"), "dep:clienti")
    has_num = any(store.metrics_path(b["slug"]).exists() for b in brands_m)
    add("data:kpi", "KPI", "memoria", "attivo" if has_num else "spento",
        "KPI con range e valutazione" + ("" if has_num else ": in attesa dei primi numeri"), "dep:analisi")
    if ecom:
        has_orders = any((store.brand_dir(b["slug"]) / "07-spedizioni" / "ordini.json").exists() for b in brands_m)
        add("data:ordini", "Spedizioni", "memoria", "attivo" if has_orders else "spento",
            "Ordini, corrieri e tracking (07-spedizioni/ordini.json)" + ("" if has_orders else ": nessun ordine ancora"), "dep:operazioni")

    # brand e documenti
    for b in brands_m:
        bid = f"brand:{b['slug']}"
        add(bid, b["nome"], "brand", "attivo", b.get("nicchia") or "Nicchia da scegliere", "dep:memoria", progresso=b["progresso"])
        files = sorted(store.list_files(b["slug"]), key=lambda f: f["modificato"], reverse=True)
        for f in files[:files_per_brand]:
            if f["nome"] in ("stato.yaml", "task.json"):
                continue
            add(f"doc:{f['percorso']}", f["nome"], "documento", "attivo", f["cartella"], bid, percorso=f["percorso"])
        # il brand usa le skill delle fasi su cui ha lavorato
        for fase in b["fasi"]:
            if fase["stato"] != "da_fare" and f"skill:{fase['id']}" in ids:
                edges.append([bid, f"skill:{fase['id']}"])

    attivi = sum(1 for n in nodes if n["stato"] == "attivo")
    spenti = sum(1 for n in nodes if n["stato"] == "spento")
    return {"nodi": nodes, "archi": edges, "riepilogo": {"nodi": len(nodes), "attivi": attivi, "da_attivare": spenti,
                                                         "collegamenti": len(edges)}}

