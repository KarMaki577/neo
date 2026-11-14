# Neo — assistente AI per il business dei prodotti digitali

Il tuo assistente personale che gira **sul tuo PC**: ci parli (a voce o scrivendo) e lui porta avanti ogni
brand dalla scelta della nicchia fino alla crescita dell'account. Il nome si cambia in `config.yaml`.

```
Tu (voce / testo)  →  Dashboard nel browser  →  Server locale  →  Claude Code (il cervello)
                                                      │                    │
                                       parola di attivazione        skill di ogni fase, Creative
                                       + Whisper + voce Edge         Strategist, Carousel Builder,
                                                                     ricerca web, file del brand
```

## Cosa fa
- **Chat scritta e vocale**: tieni premuto `Ctrl+Spazio` (o clicca il microfono) oppure dì il suo nome.
  Risponde a voce con un riassunto breve e mostra tutto il lavoro nella dashboard.
- **Un percorso per ogni brand** in 9 fasi: nicchia → ricerca di mercato → prodotto → offerta & prezzi →
  funnel → account social → contenuti giornalieri → lancio → analisi & miglioramento. Ogni fase ha la sua
  skill con il metodo (tratto dai materiali del corso e dai framework di marketing).
- **Tutto su file**: ogni brand ha la sua cartella in `workspace/brands/<nome>/` con ricerca, prodotto,
  offerta, funnel, contenuti del giorno, metriche, decisioni. Niente si perde.
- **Plancia HUD**: al centro la sfera di particelle di Neo (reagisce alla tua voce e alla sua, accelera quando
  lavora) con l'obiettivo principale in grande; a sinistra i parametri vitali (vendite, ricavi, iscritti, reach
  con andamento), le direttive e i documenti; a destra il command deck con tutte le skill a un clic.
- **Rete**: tutto il sistema come una rete neurale (reparti, skill, agenti, strumenti, API, MCP, voce, brand,
  documenti). I nodi da attivare sono tratteggiati; quando Neo usa uno strumento il nodo si accende in diretta.
- **Cruscotto** (Alt+2): tutte le dashboard in un posto, sempre visibili. KPI con andamento, grafico a 28 giorni,
  imbuto da chi ti vede a chi compra, calendario di contenuti e numeri, percorso e obiettivo, contenuti migliori,
  attività di Neo. Se un dato manca il riquadro resta "in attesa di dati" e si accende da solo quando arriva.
- **Numeri in automatico**: trascina uno screenshot degli insights (o un CSV) ovunque nella finestra: Neo lo legge
  e aggiorna `09-crescita/metriche.csv`. In alternativa inserimento rapido a mano. Ogni cambio ai file aggiorna
  subito plancia e cruscotto, senza ricaricare.
- **Routine** (Alt+5): quello che Neo fa da solo a orari fissi (brief del mattino, contenuti del giorno, report
  del lunedì, promemoria numeri, backup su GitHub) più quelle che crei tu. Partono in coda, una alla volta.
- **Tutti i comandi** (Ctrl+K): cerca viste, brand, skill, azioni, colori; se non trova niente lo chiede a Neo.
- **Brief del giorno**: priorità, task e contenuti da fare per tutti i brand.
- **Panoramica** (la dashboard): per ogni brand vedi dove sei nel percorso, i numeri degli ultimi 7 giorni
  (vendite, ricavi, iscritti, commenti keyword, reach, letti da `09-crescita/metriche.csv`), i contenuti di oggi,
  le decisioni e i documenti recenti. Nell'Hub vedi tutti i brand insieme.
- **Task** per ogni brand (anche quelli che deve fare lui, aggiunti in automatico).
- **Due modalità**: *Guidato* (lavora sui file e cerca sul web, ma non esegue comandi) e *Autonomo* (può
  anche lanciare programmi, es. il Carousel Builder). Se in Guidato gli serve un comando, ti chiede l'ok con un pulsante.
- **Usa gli agenti già installati**: Creative Strategist (copy, hook, landing, email) e Carousel Builder.
- **Un solo programma**: si avvia senza finestre e resta acceso anche se chiudi il terminale.
- **Strix** (pulsante nel dock, Alt+6): test di sicurezza AI del sito, del funnel o del codice del brand attivo.
  Mostra il registro in diretta, salva i risultati in `brands/<slug>/sicurezza/` e Neo scrive il report in italiano.
  Il modello di Strix può essere gratuito (FreeLLMAPI o OmniRoute) o una tua chiave.
- **Due mondi** (interruttore Digitale / E-com nel dock, Alt+D / Alt+E): accanto ai prodotti digitali c'è la
  **controparte verde per l'e-commerce**. Quando la scegli Neo diventa verde smeraldo e si occupa solo degli store:
  il suo Hub e-com, il cervello con 9 fasi dedicate (prodotto → fornitori → sito → offerta → creativi → ads →
  spedizioni → assistenza → analisi, ognuna con la sua skill `ecom-*`), la rete neurale con reparti e servizi
  e-commerce (Shopify, Meta/TikTok/Google Ads, 17TRACK, Klaviyo), routine proprie (brief e-com, controllo
  spedizioni, report del lunedì), numeri dello shop (sessioni, carrello, checkout, ordini, spesa ads, COGS…).
- **KPI** (Alt+7): ogni KPI con il suo range di riferimento e una valutazione a simbolo — ▲ sopra il range,
  ● nel range, ◐ vicino al limite, ✕ fuori range, ○ in attesa di dati. Range modificabili per brand
  (`kpi-range.json`). Per il digitale: tasso keyword, follower, engagement, DM→iscritto, iscritto→cliente, AOV,
  RPM, costanza… Per l'e-commerce: CTR, CPM, CPC, ATC, checkout, carrelli abbandonati, conversion rate, AOV, ROAS,
  ROAS vs pareggio, CPA/AOV, margini, profitto, resi, costo e tempi di spedizione, ritardi, clienti ricorrenti.
  In fondo la **valutazione contestualizzata**: punteggio, collo di bottiglia, punti forti, priorità con azioni.
- **CRM** (Alt+8): kanban trascinabile per stadi (lead → iscritto → caldo → cliente → ricorrente, o per lo shop
  iscritto → carrello → cliente → ricorrente → VIP → problema), follow-up con data, ricerca, import/export CSV.
  Gli ordini dello store aggiornano il CRM da soli.
- **Spedizioni** (Alt+9, e-commerce): ordini con stato, corriere, tracking (link 17TRACK), ritardi e fermi
  evidenziati con soglie regolabili, import dall'export ordini di Shopify, Neo sblocca gli ordini e scrive ai clienti.
- **Sito** (e-commerce): checklist dello store in 8 aree (fondamenta, pagina prodotto, legale, checkout, pixel,
  email, AOV, velocità e sicurezza), audit con Neo e test Strix.
- **Estensioni** (⚙ Sistema → Estensioni di Claude Code): Agent Reach, kit landing (GSAP, Lenis, React Bits),
  memoria claude-mem, Superpowers, modelli gratuiti. Sono installate in Claude Code per tutti; qui scegli quali usa Neo.

## Avvio rapido
1. `installa.bat` (una volta sola) — vedi [INSTALLA.md](INSTALLA.md)
2. `avvia-silenzioso.vbs` (oppure `avvia.bat` per vedere i messaggi) → si apre la dashboard su http://127.0.0.1:8765
3. `ferma.bat` per spegnerlo, `avvio-automatico.bat` per farlo partire con Windows
4. Aggiornamenti: ⚙ Sistema → "Cerca aggiornamenti" scarica da GitHub le novità e riavvia Neo da solo
   (oppure doppio clic su `aggiorna.bat`).
5. Plugin di Claude Code: `installa-plugin-claude.bat` installa e verifica claude-mem, Superpowers, Claude Code Setup,
   GSAP, Lenis, React Bits, Strix, Agent Reach, FreeLLMAPI e OmniRoute (si può rilanciare quando vuoi;
   `installa-plugin-claude.bat -SoloVerifica` controlla soltanto). I plugin fatti per Neo stanno in `claude-plugins/`.

## Struttura
```
app/                 server, cervello (Claude Code), voce, Strix, estensioni
claude-plugins/      marketplace locale "neo-kit" (Strix, Agent Reach, Lenis, React Bits, FreeLLMAPI, OmniRoute)
web/                 dashboard
workspace_template/  manuale (CLAUDE.md), skill delle fasi, modello di brand
memoria_template/    modello del vault Obsidian della memoria
workspace/           i TUOI dati (creato al primo avvio) — brand, prodotti, contenuti
data/                cronologia chat, sessioni, log
config.yaml          impostazioni (nome, voce, modalità, percorsi)
.env                 chiavi segrete (mai su GitHub)
```

## Memoria (Obsidian)
Neo ricorda preferenze, persone, progetti, decisioni e lezioni in un vault Obsidian: di base
`Documenti\Neo-Memoria`, creato da solo al primo avvio. Installa Obsidian (obsidian.md), poi
"Apri cartella come vault" e scegli quella cartella: vedi e correggi tutto quello che Neo ricorda.
Percorso o spegnimento in `config.yaml` → `memoria`.

## Personalizzare
- **Nome e voce**: `config.yaml` → `assistente.nome`, `voce.voce_tts`.
- **Metodo delle fasi**: modifica le skill in `workspace/.claude/skills/<fase>/SKILL.md`.
- **Regole generali**: `workspace/CLAUDE.md`.
- Dopo un aggiornamento del programma: Sistema → "Aggiorna skill dal modello".

## Limiti onesti
- Il cervello usa il tuo abbonamento Claude: lavori molto lunghi su tanti brand consumano i limiti del piano.
- La pubblicazione su Instagram e la configurazione di ManyChat/pagamenti restano a te finché non attiviamo le
  integrazioni (servono account Business, piani a pagamento e token): lui ti prepara tutto pronto da incollare.
- La voce di risposta (Edge TTS) richiede internet; senza, usa la voce di Windows.
