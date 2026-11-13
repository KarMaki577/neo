"""Test del server: lo avviano davvero su una porta libera e lo interrogano via HTTP (nessuna libreria extra)."""
import json
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

import pytest
import uvicorn

from app.server import create_app


class Response:
    def __init__(self, status, body):
        self.status_code, self.content = status, body

    def json(self):
        return json.loads(self.content.decode("utf-8"))


class Client:
    def __init__(self, base):
        self.base = base

    def request(self, method, path, params=None, json_body=None, content=None, headers=None):
        url = self.base + path + ("?" + urllib.parse.urlencode(params) if params else "")
        data, hdrs = content, dict(headers or {})
        if json_body is not None:
            data, hdrs["Content-Type"] = json.dumps(json_body).encode("utf-8"), "application/json"
        req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
        try:
            with urllib.request.urlopen(req, timeout=20) as res:
                return Response(res.status, res.read())
        except urllib.error.HTTPError as err:
            return Response(err.code, err.read())

    def get(self, path, params=None):
        return self.request("GET", path, params=params)

    def post(self, path, json=None, params=None, content=None, headers=None):
        return self.request("POST", path, params=params, json_body=json, content=content, headers=headers)

    def patch(self, path, json=None):
        return self.request("PATCH", path, json_body=json)

    def delete(self, path):
        return self.request("DELETE", path)


@pytest.fixture()
def client(cfg):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(create_app(cfg), host="127.0.0.1", port=port, log_level="error"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(0.05)
    yield Client(f"http://127.0.0.1:{port}")
    server.should_exit = True
    thread.join(timeout=5)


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


def test_dashboard_metrics_routines_endpoints(client):
    d = client.get("/api/cruscotto", params={"brand": "hub"}).json()
    assert d["tipo"] == "hub" and len(d["kpi"]) == 6 and d["routine"]
    b = client.post("/api/brand", json={"nome": "Cruscotto"}).json()
    assert client.post("/api/metriche", json={"brand": "hub", "valori": {"vendite": 1}}).status_code == 400
    assert client.post("/api/metriche", json={"brand": b["slug"], "valori": {"vendite": 2, "ricavi": 38}}).status_code == 200
    d = client.get("/api/cruscotto", params={"brand": b["slug"]}).json()
    assert d["ha_numeri"] and {k["id"]: k["valore7"] for k in d["kpi"]}["vendite"] == 2
    assert client.post("/api/obiettivo", json={"brand": b["slug"], "etichetta": "Vendite", "metrica": "vendite", "target": 10}).json()["obiettivo"]["target"] == 10
    rs = client.get("/api/routine").json()
    assert client.patch(f"/api/routine/{rs[0]['id']}", json={"attiva": True}).json()["attiva"] is True
    assert client.patch(f"/api/routine/{rs[0]['id']}", json={"orario": "99:99"}).status_code == 400
    assert client.post("/api/inbox", params={"brand": "hub"}, content=b"x" * 10, headers={"x-nome-file": "a.png"}).status_code == 400
    assert client.post("/api/inbox", params={"brand": b["slug"]}, content=b"x" * 10, headers={"x-nome-file": "virus.exe"}).status_code == 400
    r = client.post("/api/inbox", params={"brand": b["slug"]}, content=b"\x89PNG" + b"0" * 50, headers={"x-nome-file": "insights%20oggi.png"})
    assert r.status_code == 200 and r.json()["salvato"].endswith("insights-oggi.png")
    assert "voci" in client.get("/api/attivita").json()
    assert any(n["tipo"] == "routine" for n in client.get("/api/rete").json()["nodi"])
