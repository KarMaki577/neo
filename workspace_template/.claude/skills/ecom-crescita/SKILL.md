---
name: ecom-crescita
description: Fase 9 e-commerce — analisi dei numeri dello store (funnel sessioni→carrello→checkout→ordini, ROAS, margini, profitto, resi, spedizioni), esperimenti e scala. Usala ogni settimana o quando lui incolla numeri di Shopify o delle ads.
---

# Fase 9 — Analisi, KPI e scala

## 1. I numeri
`09-crescita/metriche.csv`, una riga per giorno, intestazione esatta:
`data,sessioni,aggiunte_carrello,checkout,ordini,ricavi,spesa_ads,impressioni,click,cogs,costo_spedizioni,rimborsi,resi,nota`
Stesso giorno → aggiorna la riga. Non stimare i numeri mancanti. Lui può inserirli dal Cruscotto o mandarti screenshot (finiscono in `09-crescita/inbox/`).

## 2. KPI e range
Il pannello **KPI** calcola ogni indicatore e lo confronta con un range (▲ sopra, ● nel range, ◐ attenzione, ✕ critico). I range personalizzati del brand stanno in `kpi-range.json` (`{"<id>": [min, max]}`): cambiali solo se lui lo chiede o se il modello di business lo giustifica (spiega perché).
Principali: CTR 1–3%, CPM 5–15 €, ATC rate 5–10%, checkout completati 45–65%, conversion rate 1,5–3,5%, AOV 30–80 €, ROAS 2–4×, margine netto 10–25%, resi 2–8%, consegna 3–8 gg.

## 3. Analisi settimanale
1. Profitto = ricavi − spesa ads − COGS − spedizioni − rimborsi. 2. Collo di bottiglia nell'imbuto. 3. Creativi vincenti/perdenti (`05-creativi/creativi.csv`). 4. Spedizioni e resi. 5. Decisione: **scala / ottimizza / taglia**, con i numeri.

## 4. Esperimenti
2–3 a settimana, una variabile alla volta (creativo, pagina, prezzo/bundle, upsell), con ipotesi e data di verifica.

## Output
`09-crescita/AAAA-MM-GG-analisi.md` + task in `task.json` + decisioni in `decisioni.md`.
