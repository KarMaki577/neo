---
name: account
description: Fase 6 — impostazione dell'account social (Instagram/TikTok): nome, handle, bio, foto, link in bio, highlight, pilastri, linea editoriale, identità grafica e configurazione del Carousel Builder. Usala quando si crea o si rifà il profilo di un brand.
---

# Fase 6 — Account social

L'account è una **vetrina che vende**: chi arriva sul profilo deve capire in 3 secondi per chi è, cosa ottiene
e cosa fare (commentare/cliccare).

## 1. Profilo
- Nome visualizzato con parola chiave cercabile (es. "Marco | Fitness in ufficio").
- 5 opzioni di handle (lui verifica la disponibilità).
- Bio: per chi è + risultato + prova/credibilità reale + CTA verso il funnel. 3 varianti.
- Foto profilo: indicazioni (faccia o logo semplice, leggibile in piccolo).
- Link in bio: cosa linkare in questa fase (lead magnet o pagina prodotto).
- Highlight: 4–6 (Inizia qui, Risultati — solo reali, Prodotto, FAQ, Chi sono…), testo delle storie in evidenza.
- Post fissati: i 3 post da fissare (chi siamo/promessa, contenuto di valore top, offerta).

## 2. Linea editoriale
- 3–4 pilastri di contenuto legati a desideri/problemi della ricerca.
- Mix indicativo: maggioranza valore/educazione, poi storie/prove, una quota di contenuti diretti all'offerta
  (adatta in base ai dati della fase crescita).
- Formati: carosello, Reel (faceless o con faccia), storie quotidiane, eventuali live.
- Frequenza sostenibile per lui (meglio costante che tanto e poi niente).
- Keyword ManyChat per ogni tipo di CTA.

## 3. Identità grafica
Colore accento (hex), sfondo, font titoli e testo (Google Fonts), stile immagini, esempi di riferimento.
Scrivi `06-account/carousel-config.json` nel formato del Carousel Builder:
```json
{ "brand": { "name": "", "handle": "@", "accent": "#", "bg": "#", "font_display": "", "font_body": "", "logo": "" } }
```

## 4. Checklist di apertura (task per lui)
Creare l'account, passare a Business/Creator, collegare alla Pagina Facebook (serve per ManyChat), attivare
"accesso ai messaggi", 2FA, pubblicare i primi 6–9 contenuti prima di spingere. Aggiungili a `task.json`.

## Output
`06-account/profilo.md`, `06-account/linea-editoriale.md`, `06-account/carousel-config.json`. Aggiorna
`stato.yaml` (anche `handle` quando deciso), `decisioni.md`.
