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
