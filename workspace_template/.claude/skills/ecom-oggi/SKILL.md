---
name: ecom-oggi
description: Brief del giorno per gli store e-commerce — ordini da evadere, spedizioni in ritardo, ads da controllare, KPI fuori range, task. Usala quando lui chiede il piano di oggi in modalità e-commerce o all'inizio della giornata.
---

# Brief e-commerce del giorno

1. Per ogni brand con `tipo: ecommerce` in `stato.yaml` (salta i `_modello*`) leggi: `task.json`, `07-spedizioni/ordini.json`, le ultime righe di `09-crescita/metriche.csv`, l'ultimo report in `06-ads/`, `crm.json` (follow-up scaduti). Leggi anche `hub-ecom/task.json`.
2. Per ogni store la **cosa più importante di oggi**, in quest'ordine: ordini bloccati/in ritardo → ads che bruciano soldi (spesa senza ordini, ROAS sotto pareggio) → KPI critici → creativi da preparare → task.
3. Numeri di ieri in una riga: ordini, ricavi, spesa, ROAS, profitto stimato.

## Output
`hub-ecom/brief/AAAA-MM-GG.md` con priorità per store, ordini da sbloccare, decisioni sulle ads, numeri da inserire, task in scadenza. In chat: massimo 6–8 righe + "Da cosa partiamo?".
