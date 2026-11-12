import time

import pytest

pytest.importorskip("httpx")
from starlette.testclient import TestClient  # noqa: E402

from app.server import create_app  # noqa: E402


@pytest.fixture()
def client(cfg):
    with TestClient(create_app(cfg)) as c:
        yield c


def test_state_and_pages(client):
    assert client.get("/").status_code == 200
    assert client.get("/static/app.js").status_code == 200
    st = client.get("/api/stato").json()
    assert st["nome"] and st["brand_attivo"] == "hub"
    assert st["cervello"]["pronto"] is True


def test_brand_task_flow(client):
    b = client.post("/api/brand", json={"nome": "Reselling Pro"}).json()
    assert b["slug"] == "reselling-pro"
    assert client.get("/api/stato").json()["brand_attivo"] == "reselling-pro"
    t = client.post("/api/task", json={"brand": b["slug"], "testo": "Aprire account"}).json()
    r = client.patch(f"/api/task/{b['slug']}/{t['id']}", json={"fatto": True})
    assert r.json()["ok"] is True
    assert client.post("/api/brand", json={"nome": ""}).status_code == 400
    assert client.get("/api/file/leggi", params={"percorso": "../config.yaml"}).status_code == 403
    files = client.get("/api/file", params={"brand": b["slug"]}).json()
    assert any(f["nome"] == "brand.md" for f in files)


def test_chat_roundtrip(client):
    r = client.post("/api/chat", json={"testo": "ciao", "brand": "hub"})
    assert r.status_code == 200
    for _ in range(100):
        hist = client.get("/api/cronologia", params={"brand": "hub"}).json()["messaggi"]
        if len(hist) >= 2:
            break
        time.sleep(0.1)
    assert hist[-1]["ruolo"] == "assistente"
    assert hist[-1]["voce"]
    assert client.post("/api/chat", json={"testo": ""}).status_code == 400


def test_overview_endpoint(client):
    assert client.get("/api/panoramica", params={"brand": "hub"}).json()["tipo"] == "hub"
    b = client.post("/api/brand", json={"nome": "Dash"}).json()
    ov = client.get("/api/panoramica", params={"brand": b["slug"]}).json()
    assert ov["tipo"] == "brand" and ov["brand"]["slug"] == b["slug"]
