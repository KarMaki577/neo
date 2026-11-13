---
name: ecom-spedizioni
description: Fase 7 e-commerce — ordini e spedizioni: evasione, tracking, corrieri, ritardi, giacenze, smarrimenti. Usala ogni giorno per controllare gli ordini, quando lui chiede come vanno le spedizioni o importa ordini da Shopify.
---

# Fase 7 — Ordini & spedizioni

## Il file
`07-spedizioni/ordini.json` = lista di ordini. Campi: `id, numero, data, cliente, email, prodotto, quantita, importo, costo, stato, corriere, tracking, data_spedizione, data_consegna, indirizzo, note, storico`.
Stati: `da_evadere`, `spedito`, `consegnato`, `problema`, `reso`, `rimborsato`, `annullato`. Neo lo mostra nel pannello **Spedizioni** (aggiungi, importa CSV Shopify, filtra, cambia stato) e ogni ordine aggiorna il CRM.
Se modifichi il file a mano mantieni gli id e aggiungi una voce in `storico`.

## Controllo giornaliero
1. `da_evadere` da più di 2 giorni → sollecita il fornitore (messaggio pronto).
2. Spediti da più giorni della soglia (default 10) → controlla il tracking (link 17TRACK) e decidi: attesa, sollecito, problema.
3. `problema` → piano per ciascuno: giacenza (ricontatta il cliente), smarrito (reclamo + rispedizione o rimborso), indirizzo errato.
4. Email proattiva ai clienti in ritardo prima che scrivano loro (testi in `ecom-assistenza`).

## Range di riferimento
Consegna 3–8 gg, ordini in ritardo < 5%, fermi da evadere 0–2, costo spedizioni 5–15% dei ricavi.

## Output
`07-spedizioni/AAAA-MM-GG.md`: riepilogo, ordini da sbloccare con azione, messaggi pronti per fornitore e clienti. Task urgenti in `task.json`.
