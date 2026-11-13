---
name: ecom-assistenza
description: Fase 8 e-commerce — assistenza clienti, resi, rimborsi, recensioni e chargeback; risposte pronte e politiche. Usala quando arriva un messaggio di un cliente, un reso, una lamentela o per scrivere le macro di risposta.
---

# Fase 8 — Assistenza e resi

## Principi
Risposta entro 24 h, tono caldo e diretto, sempre numero d'ordine e link di tracking, una soluzione concreta in ogni messaggio. Il recesso UE è di 14 giorni dalla consegna: rispettalo sempre.

## Macro (in `08-assistenza/macro.md`)
Dov'è il mio ordine · ritardo proattivo · prodotto difettoso (chiedi foto → sostituzione o rimborso) · reso (istruzioni + indirizzo) · rimborso effettuato · richiesta recensione (7 gg dopo la consegna) · cliente arrabbiato (scuse + soluzione + piccolo bonus).

## Flusso
1. Trova l'ordine in `07-spedizioni/ordini.json` e il contatto in `crm.json`.
2. Rispondi con la macro adatta, personalizzata. 3. Aggiorna lo stato dell'ordine (`problema`, `reso`, `rimborsato`) e porta il contatto a `problema` con `prossima_azione`. 4. Se il difetto è ricorrente, annotalo per il fornitore.

## Chargeback
Raccogli prova di consegna (tracking), comunicazioni, politica accettata; prepara la risposta per Stripe/PayPal/Shopify Payments.

## Output
`08-assistenza/registro.md` con problemi ricorrenti e cause; nuove FAQ per la pagina prodotto quando una domanda torna spesso.
