---
name: ecom-sito
description: Fase 3 e-commerce — costruzione e ottimizzazione dello store (Shopify o altro): tema, pagina prodotto, fiducia, checkout, pixel, velocità, legale. Usala per creare/rivedere il sito, la pagina prodotto o quando la conversione è bassa.
---

# Fase 3 — Store

La checklist del sito vive in `03-sito/sito.json` (Neo la mostra nel pannello **Sito**: url, piattaforma, voci spuntate).
Quando lavori sul sito segna le voci fatte (`"checklist": {"<id>": true}`) solo se le hai verificate.

## 1. Struttura minima
Home con hero del prodotto · pagina prodotto · traccia ordine · contatti/FAQ · pagine legali (privacy, cookie, termini, spedizioni, resi e recesso 14 gg). Menu corto.

## 2. Pagina prodotto che converte
1. Titolo = beneficio. 2. Prima immagine: GIF/video d'uso; foto reali del campione. 3. Prezzo barrato onesto + risparmio. 4. 3–5 bullet di beneficio. 5. Bottone grande, sticky su mobile. 6. Bundle/quantità ("2 pezzi -15%"). 7. Badge: pagamenti, reso 30 gg, spedizione tracciata. 8. Recensioni con foto. 9. FAQ che smontano le obiezioni. 10. Consegna chiara ("arriva tra X e Y").

## 3. Checkout & pagamenti
Shop Pay/PayPal/Apple Pay/Google Pay, Klarna/Scalapay sopra i 50 €, nessun costo a sorpresa.

## 4. Tracciamento
Meta Pixel + Conversion API, TikTok Pixel + Events API, Google Analytics 4. Eventi: ViewContent, AddToCart, InitiateCheckout, Purchase. Verifica con gli strumenti di test delle piattaforme.

## 5. Velocità & sicurezza
Immagini WebP compresse, poche app, PageSpeed mobile > 50. Sicurezza: pulsante **Strix** del brand (solo su domini suoi).

## 6. Audit
Apri il sito (WebFetch / browser), valuta ogni voce della checklist, voto per sezione e le 5 correzioni con più impatto sulla conversione.

## Output
`03-sito/AAAA-MM-GG-audit.md` + aggiornamento di `03-sito/sito.json` e `stato.yaml` › `sito`.
