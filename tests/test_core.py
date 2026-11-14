import json
import threading
import time

import pytest

from app.brain import Brain, describe_tool, split_voice
from app.store import HUB, Store, slugify
from app.voice.tts import clean_for_speech
from app.voice.wakeword import contains_wake


def test_config_defaults(cfg):
    assert cfg.nome
    assert [f["id"] for f in cfg.fasi][:3] == ["nicchia", "ricerca", "prodotto"]
    assert cfg.parole_attivazione()[0] == cfg.nome


def test_workspace_and_brand(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    assert (store.ws / "CLAUDE.md").exists()
    assert (store.ws / ".claude" / "skills" / "nicchia" / "SKILL.md").exists()
    info = store.create_brand("Fitness in Ufficio!")
    assert info["slug"] == "fitness-in-ufficio"
    assert info["fase_corrente"] == "nicchia"
    assert len(info["fasi"]) == len(cfg.fasi)
    assert (store.ws / "brands" / "fitness-in-ufficio" / "01-nicchia").is_dir()
    # secondo brand con lo stesso nome -> slug diverso
    assert store.create_brand("Fitness in ufficio")["slug"] == "fitness-in-ufficio-2"
    assert [b["slug"] for b in store.list_brands()] == ["fitness-in-ufficio", "fitness-in-ufficio-2"]
    # il modello non compare tra i brand
    assert all(not b["slug"].startswith("_") for b in store.list_brands())


def test_ensure_workspace_does_not_overwrite(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    (store.ws / "CLAUDE.md").write_text("mio manuale", encoding="utf-8")
    store.ensure_workspace()
    assert (store.ws / "CLAUDE.md").read_text(encoding="utf-8") == "mio manuale"
    store.update_skills()
    assert "Manuale operativo" in (store.ws / "CLAUDE.md").read_text(encoding="utf-8")


def test_tasks(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    slug = store.create_brand("Test")["slug"]
    t = store.add_task(slug, "Creare account Instagram")
    store.add_task(HUB, "Scegliere il nome")
    assert store.update_task(slug, t["id"], fatto=True)["fatto"] is True
    all_tasks = store.all_tasks()
    assert {x["brand"] for x in all_tasks} == {HUB, slug}
    assert store.delete_task(slug, t["id"]) is True
    with pytest.raises(ValueError):
        store.add_task(slug, "  ")


def test_safe_paths(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    with pytest.raises(ValueError):
        store.safe_path("../config.yaml")
    with pytest.raises(ValueError):
        store.brand_dir("../../etc")
    with pytest.raises(ValueError):
        store.brand_dir("_modello")


def test_slugify():
    assert slugify("Città & Soldi") == "citta-soldi"
    assert slugify("!!!") == "brand"


def test_split_voice():
    shown, spoken = split_voice("Ecco il piano.\n\n[[VOCE: Ho preparato il piano di oggi.]]")
    assert shown == "Ecco il piano."
    assert spoken == "Ho preparato il piano di oggi."
    assert split_voice("solo testo") == ("solo testo", "")


def test_describe_tool():
    assert describe_tool("WebSearch", {"query": "x"}) == "Cerca sul web: x"
    assert describe_tool("Write", {"file_path": "C:/a/b/report.md"}).endswith("report.md")


def test_clean_for_speech():
    out = clean_for_speech("## Titolo\n- **uno** [link](https://x.y)\n```code```")
    assert "#" not in out and "*" not in out and "https" not in out and "code" not in out


def test_wake_word_matching():
    assert contains_wake("ehi mercurio crea un brand", ["Mercurio"]) == (True, "crea un brand")
    assert contains_wake("mercuri fammi il brief", ["Mercurio"])[0] is True   # piccolo errore di riconoscimento
    assert contains_wake("oggi piove", ["Mercurio"])[0] is False
    assert contains_wake("Atlante, ci sei?", ["Atlante"]) == (True, "ci sei")
    assert contains_wake("Neo, fammi il brief", ["Neo"]) == (True, "fammi il brief")
    assert contains_wake("e no non mi piace", ["Neo"])[0] is False   # nome corto: niente falsi positivi
    assert contains_wake("la luce al neon", ["Neo"])[0] is False


def test_brain_run_with_fake_claude(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    slug = store.create_brand("Prova")["slug"]
    events = []
    done = threading.Event()

    def publish(kind, **data):
        events.append((kind, data))
        if kind == "run_end":
            done.set()

    brain = Brain(cfg, store, publish)
    assert brain.ready
    brain.start(slug, "fammi una proposta", via="voce")
    assert done.wait(20), events
    kinds = [k for k, _ in events]
    assert kinds[0] == "run_start"
    assert "delta" in kinds and "tool" in kinds
    end = [d for k, d in events if k == "run_end"][0]
    assert end["error"] is None
    assert end["text"].startswith("Ciao! Ho ricevuto: fammi una proposta")
    assert end["voice"] == "Fatto, ho ricevuto il messaggio."
    assert store.get_session(slug) == "sess-test-123"
    hist = store.history(slug)
    assert [h["ruolo"] for h in hist] == ["utente", "assistente"]
    # seconda richiesta: riprende la sessione
    cmd = brain.build_command(slug, "testo", "guidato", store.get_session(slug))
    assert "--resume" in cmd and "sess-test-123" in cmd
    assert "Bash" not in cmd[cmd.index("--allowedTools") + 1]
    cmd_auto = brain.build_command(slug, "testo", "autonomo", None)
    assert "Bash" in cmd_auto[cmd_auto.index("--allowedTools") + 1]


def test_brain_reports_denials(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    done = threading.Event()
    events = []

    def publish(kind, **data):
        events.append((kind, data))
        if kind == "run_end":
            done.set()

    brain = Brain(cfg, store, publish)
    brain.start(HUB, "esegui il comando del carosello")
    assert done.wait(20)
    end = [d for k, d in events if k == "run_end"][0]
    assert end["denied"] and end["denied"][0]["tool"] == "Bash"


def test_one_run_per_brand(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    brain = Brain(cfg, store, lambda *a, **k: None)
    brain.start(HUB, "uno")
    with pytest.raises(RuntimeError):
        brain.start(HUB, "due")
    for _ in range(100):
        if not brain.busy_brands():
            break
        time.sleep(0.1)
    assert not brain.busy_brands()


def test_brain_friendly_login_error(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    done = threading.Event()
    events = []

    def publish(kind, **data):
        events.append((kind, data))
        if kind == "run_end":
            done.set()

    Brain(cfg, store, publish).start(HUB, "simula-login")
    assert done.wait(20)
    end = [d for k, d in events if k == "run_end"][0]
    assert "login" in end["error"] and end["text"] == ""


def test_metrics_and_overview(cfg, tmp_path):
    from datetime import date, timedelta
    from app.store import read_metrics
    today = date(2026, 11, 12)
    csv_path = tmp_path / "m.csv"
    lines = ["data;Reach;Vendite;Ricavi"]
    for i in range(14):
        d = today - timedelta(days=i)
        lines.append(f"{d.strftime('%d/%m/%Y')};1.000;{1 if i < 7 else 2};19,50")
    csv_path.write_text("\n".join(lines), encoding="utf-8")
    m = read_metrics(csv_path, today)
    assert m["disponibili"] and m["righe"] == 14
    assert m["ultimi7"]["vendite"] == 7 and m["precedenti7"]["vendite"] == 14
    assert m["ultimi7"]["reach"] == 7000 and abs(m["ultimi7"]["ricavi"] - 136.5) < 1e-6
    assert len(m["serie"]) == 28
    assert read_metrics(tmp_path / "manca.csv")["disponibili"] is False

    store = Store(cfg)
    store.ensure_workspace()
    slug = store.create_brand("Panoramica")["slug"]
    ov = store.overview(slug)
    assert ov["tipo"] == "brand" and ov["metriche"]["disponibili"] is False
    hub = store.overview(HUB)
    assert hub["tipo"] == "hub" and hub["brands"][0]["slug"] == slug


def test_network(cfg):
    from app.network import build_network, tool_node
    store = Store(cfg)
    store.ensure_workspace()
    slug = store.create_brand("Rete")["slug"]
    net = build_network(cfg, store, True)
    ids = {n["id"] for n in net["nodi"]}
    assert {"core", "dep:strategia", "skill:nicchia", "tool:web", "svc:manychat", f"brand:{slug}"} <= ids
    assert all(a in ids and b in ids for a, b in net["archi"])
    assert net["riepilogo"]["nodi"] == len(net["nodi"])
    assert tool_node("WebSearch", {"query": "x"}) == ["tool:web"]
    assert "brand:abc" in tool_node("Write", {"file_path": "C:/neo/workspace/brands/abc/01-nicchia/x.md"})
    assert "skill:nicchia" in tool_node("Skill", {"skill": "nicchia"})


def test_upsert_metrics_and_dashboard(cfg, tmp_path):
    from datetime import date, timedelta
    from app.dashboard import build_dashboard, read_contents, upsert_metrics
    from app.store import read_metrics
    today = date.today()
    store = Store(cfg)
    store.ensure_workspace()

    # nessun brand: il cruscotto esiste comunque, con tutti i riquadri in attesa
    empty = build_dashboard(store, HUB)
    assert len(empty["kpi"]) == 6 and all(not k["disponibile"] and k["valore7"] is None for k in empty["kpi"])
    assert empty["mancanti"][0]["id"] == "brand" and len(empty["calendario"]) >= 35

    slug = store.create_brand("Numeri")["slug"]
    d = build_dashboard(store, slug)
    assert d["ha_numeri"] is False and any(m["id"] == "numeri" for m in d["mancanti"])
    assert [f["valore7"] for f in d["funnel"]] == [None, None, None, None]

    path = store.brand_dir(slug) / "09-crescita" / "metriche.csv"
    upsert_metrics(path, today, {"vendite": 3, "ricavi": "57,00", "reach": "1.200"})
    upsert_metrics(path, today - timedelta(days=1), {"vendite": 1, "reach": 800, "iscritti": 10})
    upsert_metrics(path, today, {"vendite": 4})          # stesso giorno: aggiorna, non duplica
    m = read_metrics(path, today)
    assert m["righe"] == 2 and m["ultimi7"]["vendite"] == 5 and m["ultimi7"]["reach"] == 2000 and m["ultimi7"]["ricavi"] == 57
    with pytest.raises(ValueError):
        upsert_metrics(path, today, {"vendite": "abc"})
    with pytest.raises(ValueError):
        upsert_metrics(path, today, {})

    d = build_dashboard(store, slug)
    kpi = {k["id"]: k for k in d["kpi"]}
    assert kpi["vendite"]["valore7"] == 5 and kpi["vendite"]["disponibile"] and len(kpi["vendite"]["serie"]) == 28
    assert kpi["follow"]["disponibile"] is False and kpi["follow"]["valore7"] is None
    assert d["funnel"][0]["valore7"] == 2000 and d["funnel"][3]["valore7"] == 5
    assert d["calendario"][-1]["numeri"] is True
    assert build_dashboard(store, HUB)["confronto"][0]["vendite7"] == 5

    # un CSV scritto "a mano" con intestazioni diverse e più righe per giorno viene normalizzato
    legacy = tmp_path / "legacy.csv"
    legacy.write_text("Data;Formato;Reach;Vendite\n%s;reel;100;1\n%s;carosello;200;2\n" % (today.strftime("%d/%m/%Y"), today.strftime("%d/%m/%Y")), encoding="utf-8")
    upsert_metrics(legacy, today, {"vendite": 9})
    lm = read_metrics(legacy, today)
    assert lm["ultimi7"]["vendite"] == 9 and lm["ultimi7"]["reach"] == 300

    cont = store.brand_dir(slug) / "09-crescita" / "contenuti.csv"
    cont.write_text("data,formato,hook,reach,commenti_keyword,vendite\n2026-11-10,reel,Schiena a pezzi?,5000,40,3\n2026-11-11,carosello,5 esercizi,2000,10,0\n", encoding="utf-8")
    top = read_contents(cont)
    assert top[0]["titolo"] == "Schiena a pezzi?" and top[0]["vendite"] == 3

    assert store.set_goal(slug, "Vendite a settimana", "vendite", "30") == {"etichetta": "Vendite a settimana", "metrica": "vendite", "target": 30}
    assert store.brand_info(slug)["obiettivo"]["target"] == 30
    assert store.set_goal(slug, "", "vendite", "") is None


def test_routines_schedule(cfg):
    from datetime import datetime
    from app.routines import Routines, is_due, next_run
    r = {"attiva": True, "orario": "09:00", "giorni": [0, 1, 2, 3, 4], "ultima": None}
    mon = datetime(2026, 11, 9, 9, 5)       # lunedì
    assert is_due(r, mon) and not is_due(r, datetime(2026, 11, 9, 8, 59))
    assert not is_due({**r, "ultima": "2026-11-09"}, mon)
    assert not is_due(r, datetime(2026, 11, 14, 10, 0))                 # sabato
    assert not is_due({**r, "attiva": False}, mon)
    assert next_run({**r, "ultima": "2026-11-13"}, datetime(2026, 11, 13, 12, 0)) == datetime(2026, 11, 16, 9, 0)
    assert next_run(r, datetime(2026, 11, 9, 7, 0)) == datetime(2026, 11, 9, 9, 0)

    store = Store(cfg)
    store.ensure_workspace()
    events = []

    class FakeBrain:
        ready = True
        started = []
        def busy_brands(self): return []
        def start(self, brand, text, **kw):
            self.started.append((brand, text, kw.get("via")))
            kw["on_done"]({"error": None, "cancelled": False})

    brain = FakeBrain()
    rt = Routines(cfg, store, brain, lambda k, **d: events.append(k))
    assert {x["id"] for x in rt.list()} >= {"brief", "contenuti", "report", "numeri", "backup"}
    assert all(not x["attiva"] for x in rt.list())                      # tutte spente finché non le accendi tu
    slug = store.create_brand("Routine")["slug"]
    assert rt.targets("brand_operativi") == [] and rt.targets("tutti") == [slug] and rt.targets("hub") == [HUB]

    rt.update("brief", {"attiva": True, "orario": "00:00"})
    assert rt.get("brief")["ultima"] is not None                         # accesa dopo l'orario: parte da domani
    rt.get("brief")["ultima"] = None
    assert rt.check_due(datetime.now()) == ["brief"]
    assert rt.run_next() is True and brain.started[0][0] == HUB and brain.started[0][2] == "routine"
    assert rt.get("brief")["esito"].endswith("Fatto.")
    assert rt.check_due(datetime.now()) == []                            # una volta al giorno

    rt.enqueue({"tipo": "promemoria", "brand": slug, "testo": "Registra i numeri", "nome": "x"})
    rt.enqueue({"tipo": "promemoria", "brand": slug, "testo": "Registra i numeri", "nome": "x"})
    rt.run_next(); rt.run_next()
    assert len(store.list_tasks(slug)) == 1                               # niente doppioni

    custom = rt.create({"nome": "Idee", "prompt": "Dammi 3 idee", "orario": "7:5", "giorni": [5, 6], "bersaglio": "hub"})
    assert custom["orario"] == "07:05" and rt.delete(custom["id"])
    with pytest.raises(ValueError):
        rt.create({"nome": "Vuota", "prompt": " "})
    with pytest.raises(ValueError):
        rt.update("brief", {"orario": "25:00"})
    assert Routines(cfg, store, brain, lambda *a, **k: None).get("brief")["attiva"] is True   # stato salvato su file


def test_skill_sync_and_watcher(cfg):
    from app.watcher import Watcher
    store = Store(cfg)
    store.ensure_workspace()
    skill = store.ws / ".claude" / "skills" / "nicchia" / "SKILL.md"
    tpl = cfg.template_dir / ".claude" / "skills" / "nicchia" / "SKILL.md"
    # il modello cambia con un aggiornamento: il workspace segue da solo
    tpl.write_text(tpl.read_text(encoding="utf-8") + "\nNUOVA RIGA\n", encoding="utf-8")
    assert ".claude/skills/nicchia/SKILL.md" in store.sync_skills()
    assert "NUOVA RIGA" in skill.read_text(encoding="utf-8")
    # una tua modifica resta finché il modello non cambia di nuovo, e allora viene salvata una copia
    skill.write_text("versione mia", encoding="utf-8")
    assert store.sync_skills() == []
    tpl.write_text(tpl.read_text(encoding="utf-8") + "ALTRA\n", encoding="utf-8")
    assert store.sync_skills() and list((cfg.data_dir / "backup-skill").rglob("SKILL.md"))

    seen = []
    w = Watcher(store.ws, lambda kind, **d: seen.append(kind))
    assert w.check() is False
    (store.ws / "hub" / "nota.md").write_text("ciao", encoding="utf-8")
    assert w.check() is True and seen == ["data_changed"]


def test_activity(cfg):
    from app.activity import Activity
    act = Activity(cfg.data_dir)
    act.record(brand="hub", via="testo", testo="ciao", durata_s=30, file=["a.md"], errore="")
    act.record(brand="x", via="routine", testo="brief", durata_s=90, file=[], errore="boom")
    s = act.summary()
    assert s["esecuzioni_oggi"] == 2 and s["minuti_oggi"] == 2.0 and s["errori_oggi"] == 1
    assert [r["brand"] for r in act.recent(5)] == ["x", "hub"] and len(act.recent(5, "hub")) == 1


def test_update_skills_keeps_backup(cfg):
    store = Store(cfg)
    store.ensure_workspace()
    (store.ws / "CLAUDE.md").write_text("manuale personalizzato", encoding="utf-8")
    store.update_skills(backup_tag="0.4.0")
    saved = store.data / "skill-precedenti" / "0.4.0"
    assert (saved / "CLAUDE.md").read_text(encoding="utf-8") == "manuale personalizzato"
    assert (saved / ".claude" / "skills" / "nicchia" / "SKILL.md").exists()
    assert "Manuale operativo" in (store.ws / "CLAUDE.md").read_text(encoding="utf-8")


def test_memoria_vault(cfg):
    from app.brain import Brain
    from app.store import Store

    store = Store(cfg)
    store.ensure_workspace()
    vault = cfg.memoria_dir
    assert vault is not None and (vault / "Inizia qui.md").exists() and (vault / "Persone").is_dir()
    # una nota modificata da lui non viene sovrascritta al riavvio
    (vault / "Preferenze.md").write_text("mia nota", encoding="utf-8")
    store.ensure_workspace()
    assert (vault / "Preferenze.md").read_text(encoding="utf-8") == "mia nota"
    brain = Brain(cfg, store, lambda *a, **k: None)
    cmd = brain.build_command("hub", "testo", "guidato", None)
    assert str(vault) in cmd
    assert "vault Obsidian" in brain.system_prompt("hub", "testo")


def test_memoria_spenta(cfg):
    cfg.data["memoria"]["attiva"] = False
    assert cfg.memoria_dir is None
