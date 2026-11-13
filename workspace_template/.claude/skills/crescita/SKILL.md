---
name: crescita
description: Fase 9 — analisi dei risultati e miglioramento continuo (metriche dell'account e delle vendite, contenuti vincenti/perdenti, esperimenti, ottimizzazione del funnel e dell'offerta, manutenzione dell'account). Usala ogni settimana, dopo un lancio, o quando lui incolla numeri/screenshot di Instagram o vendite.
---

# Fase 9 — Analisi & miglioramento

## 1. Raccogli i numeri
I numeri arrivano in tre modi: lui li inserisce nel Cruscotto, trascina uno screenshot (finisce in
`09-crescita/inbox/` e ti viene chiesto di leggerlo), oppure te li detta o incolla in chat. Due file, sempre CSV
con la virgola e date nel formato `AAAA-MM-GG`:

- `09-crescita/metriche.csv` — **una riga per giorno** con i totali del giorno. Intestazione esatta:
  `data,reach,views,commenti_keyword,follow,iscritti,vendite,ricavi,nota`
  Se il giorno esiste già aggiorna quella riga: mai due righe per lo stesso giorno. È il file che alimenta
  il Cruscotto (parametri vitali, imbuto, grafici), che si aggiorna da solo appena lo salvi.
- `09-crescita/contenuti.csv` — **una riga per contenuto pubblicato**:
  `data,formato,hook,pilastro,reach,views,salvataggi,condivisioni,commenti_keyword,vendite`
  Alimenta la classifica dei contenuti.

Non stimare numeri mancanti: lasciali vuoti. Un totale di periodo (es. "ultimi 7 giorni") va sull'ultimo giorno
del periodo con `nota` = "totale N giorni", solo se per quei giorni non ci sono già righe giornaliere.

## 2. Analizza (settimanale)
- Funnel a imbuto: reach → interazioni → commenti keyword → DM → iscritti → visite pagina → vendite.
  Trova **il collo di bottiglia** (il passaggio con il calo peggiore): si lavora lì, non ovunque.
- Contenuti top e flop: quali hook/formati/pilastri/angle portano commenti keyword e vendite, non solo views.
- Conversione della pagina di vendita e delle email; obiezioni ricorrenti nei DM.

## 3. Decidi gli esperimenti
2–3 esperimenti per la settimana, **una variabile alla volta** (hook diverso sullo stesso angle, nuovo angle con
stesso formato, prezzo, bonus, lead magnet, orario). Ipotesi → cosa misuriamo → quando valutiamo.

## 4. Aggiorna la memoria
- `09-crescita/vincenti.md` e `09-crescita/perdenti.md` con il **perché**.
- Allinea `memory/winners.md`, `losers.md`, `hypotheses.md` nel vault del Creative Strategist.
- Aggiorna la linea editoriale e il calendario se i dati lo chiedono.

## 5. Manutenzione dell'account
Bio e link aggiornati con l'offerta attiva, highlight aggiornati, post fissati, flussi ManyChat funzionanti
(controlla che non sia scollegato), risposte a commenti/DM, idee di nuovi prodotti/upsell dalle domande
ricorrenti.

## Output
`09-crescita/AAAA-MM-GG-analisi.md` con: numeri chiave, collo di bottiglia, cosa ha funzionato, esperimenti
della settimana, azioni per lui (anche in `task.json`).
