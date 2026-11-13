"""Mondo e-commerce, CRM e KPI con range."""
from datetime import date, timedelta

from tests.test_server import client  # noqa: F401  (fixture)


def _store(cfg):
    from app.store import Store
    s = Store(cfg)
    s.ensure_workspace()
    return s


def test_mondi_e_brand_ecommerce(cfg):
    from app import mondi
    s = _store(cfg)
    assert (s.ws / "hub-ecom").is_dir()
    b = s.create_brand("Lampade Zen", tipo="ecommerce")
    d = s.create_brand("Corso Fit")
    assert b["tipo"] == "ecommerce" and d["tipo"] == "digitale"
    assert [f["id"] for f in b["fasi"]][0] == "prodotto"
    assert (s.brand_dir(b["slug"]) / "07-spedizioni").is_dir()
    assert [x["slug"] for x in s.list_brands("ecommerce")] == [b["slug"]]
    assert all(x["tipo"] == "digitale" for x in s.list_brands("digitale"))
    assert mondi.is_hub("hub-ecom") and mondi.hub_of("ecommerce") == "hub-ecom"
    assert "metriche" not in mondi.public()["ecommerce"]


def test_kpi_evaluate():
    from app.kpi import evaluate
    assert evaluate(5, "alto", (2, 4)) == "eccellente"
    assert evaluate(3, "alto", (2, 4)) == "buono"
    assert evaluate(1.7, "alto", (2, 4)) == "attenzione"
    assert evaluate(0.5, "alto", (2, 4)) == "critico"
    assert evaluate(3, "basso", (5, 15)) == "eccellente"
    assert evaluate(30, "basso", (5, 15)) == "critico"
    assert evaluate(None, "alto", (1, 2)) == "attesa"


def test_kpi_ecommerce_e_range(cfg):
    from app import dashboard, kpi
    s = _store(cfg)
    b = s.create_brand("Store Test", tipo="ecommerce")["slug"]
    today = date.today()
    for i in range(7):
        day = today - timedelta(days=i)
        dashboard.upsert_metrics(s.metrics_path(b), day, {
            "sessioni": 1000, "aggiunte_carrello": 70, "checkout": 40, "ordini": 25, "ricavi": 1000,
            "spesa_ads": 400, "impressioni": 40000, "click": 800, "cogs": 250, "costo_spedizioni": 100}, tipo="ecommerce")
    r = kpi.build_kpi(s, b, 7)
    by = {k["id"]: k for k in r["kpi"]}
    assert round(by["roas"]["valore"], 2) == 2.5 and by["roas"]["stato"] == "buono"
    assert round(by["conversion_rate"]["valore"], 2) == 2.5
    assert by["ctr"]["simbolo"] in ("●", "▲")
    v = r["valutazione"]
    assert 0 <= v["punteggio"] <= 100 and v["voto"] and v["testo"]
    kpi.save_range(s, b, "roas", 3, 5)
    by = {k["id"]: k for k in kpi.build_kpi(s, b, 7)["kpi"]}
    assert by["roas"]["range_personalizzato"] and by["roas"]["stato"] == "attenzione"


def test_kpi_digitale(cfg):
    from app import dashboard, kpi
    s = _store(cfg)
    b = s.create_brand("Digi")["slug"]
    dashboard.upsert_metrics(s.metrics_path(b), date.today(),
                             {"reach": 10000, "commenti_keyword": 100, "follow": 100, "iscritti": 50, "vendite": 3, "ricavi": 90})
    r = kpi.build_kpi(s, b, 7)
    assert r["mondo"] == "digitale" and any(k["id"] == "tasso_keyword" for k in r["kpi"])


def test_crm_e_ordini(cfg):
    from app import crm, ecommerce
    s = _store(cfg)
    b = s.create_brand("Shop", tipo="ecommerce")["slug"]
    c = crm.add(s, b, {"nome": "Anna", "email": "anna@example.com", "stadio": "carrello"})
    assert c["stadio"] == "carrello"
    o = ecommerce.add_order(s, b, {"numero": "#1001", "cliente": "Anna", "email": "anna@example.com",
                                   "prodotto": "Lampada", "importo": 39.9, "stato": "da_evadere"})
    board = crm.board(s, b)
    anna = next(x for x in board["contatti"] if x["email"] == "anna@example.com")
    assert anna["stadio"] == "cliente" and anna["acquisti"] == 1
    ecommerce.add_order(s, b, {"cliente": "Anna", "email": "anna@example.com", "importo": 20})
    anna = next(x for x in crm.board(s, b)["contatti"] if x["email"] == "anna@example.com")
    assert anna["stadio"] == "ricorrente"
    up = ecommerce.update_order(s, b, o["id"], {"stato": "spedito", "corriere": "BRT", "tracking": "ABC123"})
    assert up["data_spedizione"] and "17track" in ecommerce.tracking_url(up["tracking"])
    sb = ecommerce.shipments_board(s, b)
    assert sb["riepilogo"]["totale"] == 2
    csv_text = "nome,email,stadio\nLuca,luca@example.com,iscritto\nAnna,anna@example.com,iscritto\n"
    res = crm.import_csv(s, b, csv_text, "iscritto")
    assert res["aggiunti"] == 1 and res["doppioni"] == 1
    assert "luca@example.com" in crm.export_csv(s, b)


def test_sito_checklist(cfg):
    from app import ecommerce
    s = _store(cfg)
    b = s.create_brand("Shop2", tipo="ecommerce")["slug"]
    site = ecommerce.site(s, b)
    assert site["totale"] > 20 and site["percentuale"] == 0
    first = site["gruppi"][0]["voci"][0]["id"]
    ecommerce.save_site(s, b, {"url": "esempio.it", "voce": first, "fatto": True})
    site = ecommerce.site(s, b)
    assert site["url"] == "https://esempio.it" and site["fatti"] == 1


def test_api_mondo_crm_kpi_spedizioni(client):  # noqa: F811
    r = client.post("/api/mondo", json={"mondo": "ecommerce"})
    assert r.status_code == 200
    r = client.post("/api/brand", json={"nome": "Verde"})
    assert r.status_code == 200
    slug = r.json()["slug"]
    st = client.get("/api/stato").json()
    assert st["mondo"] == "ecommerce" and "ecommerce" in st["mondi"]
    assert client.get("/api/kpi", params={"brand": slug}).status_code == 200
    r = client.post("/api/crm", json={"brand": slug, "nome": "Marco", "stadio": "iscritto"})
    assert r.status_code == 200
    assert client.get("/api/crm", params={"brand": slug}).json()["riepilogo"]["contatti"] == 1
    r = client.post("/api/spedizioni", json={"brand": slug, "cliente": "Marco", "importo": 30})
    assert r.status_code == 200
    assert client.get("/api/spedizioni", params={"brand": slug}).json()["riepilogo"]["totale"] == 1
    assert client.get("/api/sito", params={"brand": slug}).status_code == 200
    assert client.get("/api/rete").status_code == 200
    assert client.get("/api/cruscotto", params={"brand": slug}).status_code == 200
    assert client.get("/api/kpi", params={"brand": "hub-ecom"}).status_code == 200
    client.post("/api/mondo", json={"mondo": "digitale"})
    assert client.get("/api/stato").json()["mondo"] == "digitale"


def test_api_hub_ecom_cruscotto_e_metriche(client):  # noqa: F811
    client.post("/api/mondo", json={"mondo": "ecommerce"})
    slug = client.post("/api/brand", json={"nome": "Verde2"}).json()["slug"]
    r = client.post("/api/metriche", json={"brand": slug, "data": date.today().isoformat(),
                                           "valori": {"sessioni": 500, "ordini": 10, "ricavi": 400, "spesa_ads": 150}})
    assert r.status_code == 200, r.content
    d = client.get("/api/cruscotto", params={"brand": "hub-ecom"}).json()
    assert d["mondo"] == "ecommerce"
    k = client.get("/api/kpi", params={"brand": slug, "giorni": 28}).json()
    assert k["giorni"] == 28 and k["valutazione"]["voto"]
    r = client.post("/api/kpi/range", json={"brand": slug, "id": "roas", "min": 2.5, "max": 5})
    assert r.status_code == 200
    rete = client.get("/api/rete").json()
    ids = {n["id"] for n in rete["nodi"]} if "nodi" in rete else {n["id"] for n in rete["nodes"]}
    assert "dep:operazioni" in ids and "data:ordini" in ids
    assert not any(i.startswith("skill:ecom-") is False and i == "skill:nicchia" for i in ids)


def test_ordine_problema_va_nel_crm(cfg):
    from app import crm, ecommerce
    s = _store(cfg)
    b = s.create_brand("Shop3", tipo="ecommerce")["slug"]
    o = ecommerce.add_order(s, b, {"numero": "#9", "cliente": "Bea", "email": "bea@example.com", "importo": 10})
    ecommerce.update_order(s, b, o["id"], {"stato": "problema"})
    c = crm.board(s, b)["contatti"][0]
    assert c["stadio"] == "problema" and c["prossima_azione"]
