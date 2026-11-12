---
name: funnel
description: Fase 5 — funnel di vendita completo per prodotti digitali venduti da Instagram/TikTok (keyword → ManyChat → lead magnet → email → vendita), piattaforma di pagamento, landing page, sequenze email, flussi ManyChat. Usala per costruire o sistemare il percorso che trasforma follower in clienti.
---

# Fase 5 — Funnel & vendita

Leggi `_neutral-summaries/06-dtc-funnel-and-landing.md` e `04-copywriting-fundamentals.md`.
Per i testi persuasivi delega al **Creative Strategist** (deliverable: landing-section, email-sequence, hook).

## Il funnel di base (budget basso)
```
Post/Reel con CTA "Commenta PAROLA"
  → ManyChat invia in DM il link (entro la finestra di 24 h di Meta)
  → Landing con lead magnet gratuito (raccoglie email) — oppure link diretto alla pagina di vendita
  → Sequenza email (benvenuto + valore + offerta)
  → Pagina di vendita / checkout → prodotto consegnato in automatico
```

## 1. Scelte tecniche (proponi, spiega costi, lui decide)
- **Vendita e consegna**: piattaforme con checkout e consegna automatica del PDF/corso (es. Payhip, Gumroad,
  Lemon Squeezy, Stan Store, Shopify con app digitale, Kit Commerce). Verifica con WebSearch commissioni e
  costi aggiornati, gestione IVA UE, pagamenti in Italia. Niente costi fissi alti all'inizio.
- **Email e lead magnet**: Kit (ex ConvertKit) gratis fino a 10.000 iscritti, landing page incluse.
- **DM automatici**: ManyChat (gratis fino a 1.000 contatti; il Pro serve per più keyword e API).
- **Landing personalizzata**: più avanti su Vercel (vedi skill `integrazioni`).
- **Fiscalità**: segnala sempre che vendere prodotti digitali in Italia richiede un inquadramento fiscale
  (partita IVA, regime forfettario…) → `[DA VERIFICARE con commercialista]`. Non dare consulenza fiscale.

## 2. Lead magnet
Risolve un problema stretto e immediato e **rivela** il prossimo problema che risolve il prodotto a pagamento
(checklist, mini-guida 5 pagine, template, quiz). Scrivilo davvero in `05-funnel/lead-magnet.md`.

## 3. Flussi ManyChat
Per ogni keyword: trigger (commento con keyword su post/Reel, risposta storia, DM), messaggio 1 (risposta
calda + link), follow-up entro 24 h, tag/segmenti. Scrivi i messaggi pronti da incollare in
`05-funnel/manychat-flussi.md`. Ricorda: i DM partono solo verso chi ha interagito, profili pubblici, non
testare con l'account proprietario, l'account IG deve essere Business/Creator collegato alla Pagina FB.

## 4. Pagina di vendita
Struttura: hero (promessa = angle #1, message match con il contenuto), problema, soluzione e meccanismo,
prova (solo prove reali), cosa contiene, bonus, prezzo, garanzia, FAQ/obiezioni, CTA ripetuta. Testo completo in
`05-funnel/pagina-vendita.md`.

## 5. Email
Benvenuto + consegna lead magnet, 3–5 email di valore/storia/obiezioni, email di offerta con eventuale
scadenza reale. In `05-funnel/email-sequenza.md`.

## 6. Checklist di configurazione
Elenco passo-passo di cosa deve configurare **lui** (account da creare, pagamenti, collegamenti) →
aggiungilo anche a `task.json`. Prima del lancio: test completo del funnel con un acquisto di prova.

## Output
`05-funnel/` con i file sopra + `05-funnel/schema-funnel.md`. Aggiorna `stato.yaml`, `decisioni.md`.
