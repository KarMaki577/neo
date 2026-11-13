"""Pulsante Strix ed estensioni di Claude Code: con una finta CLI di Strix e un finto registro dei plugin."""
import json
import os
import sys
import time

import pytest

from tests.test_server import client  # noqa: F401  (fixture)

FAKE_STRIX = r'''
import json, os, pathlib, sys
args = sys.argv[1:]
if args[:1] == ["--version"]:
    print("strix 9.9.9"); sys.exit(0)
print("\x1b[32mStrix avviato\x1b[0m", flush=True)
print("modello=" + os.environ.get("STRIX_LLM", ""), flush=True)
print("target=" + args[args.index("--target") + 1], flush=True)
print("modalita=" + args[args.index("--scan-mode") + 1], flush=True)
run = pathlib.Path("strix_runs") / "test-run"
run.mkdir(parents=True, exist_ok=True)
(run / "vulnerabilities.json").write_text(json.dumps([{"severity": "high", "title": "XSS"}, {"severity": "low", "title": "Header"}]))
sys.exit(2)
'''


@pytest.fixture(autouse=True)
def fake_env(tmp_path, monkeypatch):
    bindir = tmp_path / "bin"
    bindir.mkdir()
    script = tmp_path / "fake_strix.py"
    script.write_text(FAKE_STRIX, encoding="utf-8")
    if sys.platform == "win32":
        (bindir / "strix.bat").write_text(f'@"{sys.executable}" "{script}" %*\r\n', encoding="utf-8")
    else:
        launcher = bindir / "strix"
        launcher.write_text(f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n', encoding="utf-8")
        launcher.chmod(0o755)
    monkeypatch.setenv("PATH", str(bindir) + os.pathsep + os.environ["PATH"])
    cdir = tmp_path / "claude-config"
    (cdir / "plugins").mkdir(parents=True)
    (cdir / "plugins" / "installed_plugins.json").write_text(json.dumps({"version": 2, "plugins": {
        "strix@neo-kit": [{"scope": "user", "version": "1.0.0"}],
        "agent-reach@neo-kit": [{"scope": "user", "version": "1.0.0"}],
        "claude-mem@thedotmack": [{"scope": "user", "version": "15.0.0"}],
    }}), encoding="utf-8")
    monkeypatch.setenv("CLAUDE_CONFIG_DIR", str(cdir))


def test_estensioni_toggle_and_settings(cfg):
    from app import estensioni
    st = estensioni.states({})
    assert st["agent_reach"] is True and st["memoria"] is False
    payload = estensioni.settings_payload(st)["enabledPlugins"]
    assert payload["claude-mem@thedotmack"] is False
    assert payload["strix@neo-kit"] is True
    assert payload["claude-code-setup@claude-plugins-official"] is False
    assert "Bash(agent-reach *)" in estensioni.extra_tools(st)
    status = estensioni.status(cfg, {})
    reach = next(o for o in status["opzioni"] if o["id"] == "agent_reach")
    assert reach["installata"] is True
    kit = next(o for o in status["opzioni"] if o["id"] == "kit_landing")
    assert kit["installata"] is False and "lenis@neo-kit" in kit["mancanti"]


def test_brain_uses_settings(cfg):
    from app import estensioni
    from app.brain import Brain
    from app.store import Store
    brain = Brain(cfg, Store(cfg), lambda *a, **k: None)
    brain.settings_file = estensioni.write_settings(cfg, estensioni.states({"estensioni": {"memoria": True}}))
    brain.extra_tools = ["Bash(agent-reach *)"]
    cmd = brain.build_command("hub", "testo", "guidato", None)
    assert cmd[cmd.index("--settings") + 1] == str(brain.settings_file)
    assert "Bash(agent-reach *)" in cmd[cmd.index("--allowedTools") + 1]
    data = json.loads(brain.settings_file.read_text(encoding="utf-8"))
    assert data["enabledPlugins"]["claude-mem@thedotmack"] is True


def test_env_write(tmp_path):
    from app.estensioni import env_read, env_write
    f = tmp_path / ".env"
    f.write_text("# commento\nVERCEL_TOKEN=abc\n", encoding="utf-8")
    env_write(f, "STRIX_LLM_API_KEY", "sk-1\n")
    env_write(f, "VERCEL_TOKEN", "xyz")
    assert env_read(f) == {"VERCEL_TOKEN": "xyz", "STRIX_LLM_API_KEY": "sk-1"}
    with pytest.raises(ValueError):
        env_write(f, "bad key", "1")


def test_extensions_api(client):  # noqa: F811
    d = client.get("/api/estensioni").json()
    assert {o["id"] for o in d["opzioni"]} >= {"agent_reach", "kit_landing", "memoria", "superpowers", "gateway"}
    d = client.post("/api/estensioni", json={"id": "memoria", "attiva": True}).json()
    assert next(o for o in d["opzioni"] if o["id"] == "memoria")["attiva"] is True
    assert client.post("/api/estensioni", json={"id": "boh", "attiva": True}).status_code == 400
    net = client.get("/api/rete").json()
    ids = {n["id"]: n for n in net["nodi"]}
    assert ids["plugin:strix"]["stato"] == "attivo"
    assert ids["plugin:lenis"]["stato"] == "spento"


def test_strix_flow(client):  # noqa: F811
    b = client.post("/api/brand", json={"nome": "Shop Sicuro"}).json()["slug"]
    snap = client.get("/api/strix", params={"brand": b}).json()
    assert next(r for r in snap["requisiti"] if r["id"] == "strix")["ok"] is True
    # senza modello/chiave non parte
    client.post("/api/strix/impostazioni", json={"brand": b, "fonte": "chiave", "modello": "", "base": ""})
    r = client.post("/api/strix/avvia", json={"brand": b, "target": "https://example.com", "autorizzato": True})
    assert r.status_code == 409
    snap = client.post("/api/strix/impostazioni", json={"brand": b, "fonte": "chiave", "modello": "openai/gpt-test",
                                                        "chiave": "sk-test", "modalita": "quick"}).json()
    assert next(r for r in snap["requisiti"] if r["id"] == "llm")["ok"] is True
    assert client.post("/api/strix/avvia", json={"brand": b, "target": "https://example.com"}).status_code == 400
    assert client.post("/api/strix/avvia", json={"brand": b, "target": "x; rm -rf /", "autorizzato": True}).status_code == 400
    r = client.post("/api/strix/avvia", json={"brand": b, "target": "https://example.com", "modalita": "quick", "autorizzato": True})
    assert r.status_code == 200, r.content
    for _ in range(100):
        snap = client.get("/api/strix", params={"brand": b}).json()
        if not snap["in_corso"] and snap["storico"]:
            break
        time.sleep(0.1)
    assert snap["in_corso"] is None
    assert snap["target"] == "https://example.com"
    assert snap["storico"][0]["conteggi"] == {"high": 1, "low": 1}
    log = "\n".join(snap["registro"])
    assert "modello=openai/gpt-test" in log and "modalita=quick" in log and "\x1b" not in log
    files = client.get("/api/file", params={"brand": b}).json()
    assert any(f["nome"] == "ultimo-test.json" for f in files)
