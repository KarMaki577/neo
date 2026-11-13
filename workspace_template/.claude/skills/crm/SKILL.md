---
name: crm
description: CRM di Neo — lead, iscritti, clienti e follow-up in crm.json (digitale ed e-commerce): aggiungere contatti, cambiare stadio, programmare la prossima azione, segmentare, riattivare. Usala quando lui parla di clienti, lead, follow-up, DM da ricontattare o liste.
---

# CRM

## Il file
`brands/<slug>/crm.json` = `{"contatti": [...]}`. Ogni contatto: `id, nome, handle, email, telefono, fonte, stadio, valore, acquisti, prodotti, tag, note, prossima_azione, data_azione (AAAA-MM-GG), creato, aggiornato, storico`.
Stadi digitale: `lead, iscritto, caldo, cliente, ricorrente, perso`. Stadi e-commerce: `iscritto, carrello, cliente, ricorrente, vip, problema, perso`.
Neo lo mostra nel pannello **CRM** (kanban trascinabile, ricerca, import/export CSV). Gli ordini registrati in Spedizioni aggiornano da soli il CRM (cliente → ricorrente al secondo acquisto).

## Regole
- Mai duplicati: cerca per email, poi handle, poi nome prima di aggiungere.
- Ogni contatto caldo ha una `prossima_azione` con `data_azione`.
- Se modifichi il file a mano mantieni gli id, aggiorna `aggiornato` e aggiungi una voce in `storico` quando cambi stadio.
- Mai inventare dati personali.

## Richieste tipiche
- "Chi devo ricontattare?" → contatti con `data_azione` ≤ oggi, ordinati per valore, ognuno con un messaggio pronto nella voce del brand.
- "Riattiva i clienti" → clienti senza acquisti da 60+ giorni: offerta dedicata.
- Segmenti per fonte, tag, prodotti, valore (VIP = top 10%).

## Output
Aggiorna `crm.json`; per campagne di messaggi crea `09-crescita/AAAA-MM-GG-crm.md` con lista e testi.
