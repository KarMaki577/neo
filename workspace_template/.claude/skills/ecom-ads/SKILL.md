---
name: ecom-ads
description: Fase 6 e-commerce — campagne Meta, TikTok e Google Ads: struttura, budget, test, lettura dei numeri, quando scalare o spegnere. Usala per lanciare o ottimizzare le ads o quando lui incolla numeri delle campagne.
---

# Fase 6 — Ads

## 1. Prima di spendere
Pixel e CAPI verificati (vedi `ecom-sito`), ROAS di pareggio e CPA massimo noti (`04-offerta/offerta.md`), almeno 5 creativi pronti.

## 2. Struttura di test (Meta)
1 campagna Vendite (ABO o Advantage+), 3–5 ad set con un angolo ciascuno, pubblico ampio, 15–30 €/giorno per ad set, 3 giorni prima di giudicare.

## 3. Regole di decisione
- Spesa ≥ 1× CPA massimo e 0 acquisti → spegni.
- CTR link < 0,8% → problema di creativo. CTR buono ma CR basso → problema di pagina/offerta.
- ROAS ≥ pareggio × 1,3 per 3 giorni → **scala** +20–30% al giorno o duplica in CBO.
- ROAS sotto pareggio per 3 giorni → riduci o spegni.

## 4. TikTok e Google
TikTok: Spark Ads con UGC, 20–50 €/ad group. Google: Shopping/Performance Max con feed pulito quando c'è domanda di ricerca.

## 5. Numeri
Registra ogni giorno in `09-crescita/metriche.csv` (spesa_ads, impressioni, click, ordini, ricavi…). Il pannello **KPI** calcola CTR, CPM, CPC, ROAS e li valuta coi range.

## Output
`06-ads/AAAA-MM-GG-report.md`: spesa, ROAS, CPA per campagna/creativo, decisioni (scala/spegni/testa) e motivo. Le decisioni grosse in `decisioni.md`.
