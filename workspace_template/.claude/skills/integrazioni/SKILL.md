---
name: integrazioni
description: Collegamenti con servizi esterni — ManyChat, Kit (ConvertKit), Vercel (landing e siti), GitHub (backup del workspace), Instagram, piattaforme di vendita. Usala quando lui vuole collegare, automatizzare o pubblicare qualcosa su un servizio esterno, o salvare/fare backup su GitHub.
---

# Integrazioni

Principio: **prima a mano, poi automatizzato**. Si automatizza solo un processo che già funziona.
Le chiavi API stanno SOLO nel file `.env` del programma (mai nei file del workspace, mai su GitHub).
Prima di qualsiasi azione esterna che pubblica, invia o spende soldi: chiedi conferma esplicita.

## GitHub (backup di tutto)
- Il programma e il workspace stanno in un repository **privato**. Backup: `git add -A`, commit con messaggio
  descrittivo in italiano, `git push`. Proponilo a fine giornata o dopo un lavoro importante.
- Controlla sempre che `.env`, chiavi e file pesanti siano esclusi (`.gitignore`) prima del push.
- Il repo deve restare privato (contiene materiali protetti da copyright nel vault del Creative Strategist, se
  incluso).

## ManyChat
- Gratis fino a 1.000 contatti; le API e più keyword richiedono il piano Pro.
- Fino a quando non c'è il Pro: prepari i flussi scritti (`05-funnel/manychat-flussi.md`) e lui li configura a mano.
- Con il Pro e `MANYCHAT_API_KEY` nel `.env`: puoi leggere iscritti/tag e aggiornare campi via API
  (verifica la documentazione aggiornata con WebFetch prima di scrivere codice).
- Problemi di collegamento: checklist = account IG Business/Creator, collegato alla Pagina FB dalla Pagina
  (non dall'app), admin della Pagina, tutti i permessi concessi, "accesso ai messaggi" attivo, test da un
  altro account, flusso in stato Active.

## Kit (ConvertKit)
Landing e lead magnet senza codice; più avanti CRM opzionale (Kit → Make → Lovable/Supabase) solo se servono
venditori/chiamate. Per prodotti low-ticket non serve.

## Vercel (più avanti)
Per pubblicare landing page o siti propri: si crea un progetto (HTML o framework) nel workspace, si collega a
GitHub e si fa il deploy (CLI `vercel` o import da GitHub). Dominio personalizzato opzionale. Serve
`VERCEL_TOKEN` per farlo da qui. Proponilo quando le landing di Kit/piattaforma non bastano più.

## Instagram / pubblicazione
La pubblicazione automatica richiede account Business + app Meta e token (o un tool come Postiz/Meta Business
Suite per programmare). Finché non c'è: prepari i contenuti, lui pubblica o programma da Meta Business Suite.
Mai automatizzare like, follow o DM non richiesti.
