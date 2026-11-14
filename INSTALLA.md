# Installazione su Windows

Tempo: 10–20 minuti (quasi tutto è download).

## Cosa serve
| Cosa | Come verificarlo | Dove prenderlo |
|------|------------------|----------------|
| Python 3.11 o 3.12 (consigliato) | `python --version` in PowerShell | python.org → spunta "Add python.exe to PATH" |
| Claude Code con login fatto | `claude --version` | PowerShell: `irm https://claude.ai/install.ps1 \| iex` poi `claude` e login |
| Microfono | Impostazioni → Sistema → Audio | — |
| Git (per GitHub) | `git --version` | git-scm.com |
| Creative Strategist e Carousel Builder (opzionali) | già installati nei passi precedenti | — |

## Passi
1. Copia la cartella del programma dove vuoi (consigliato: `Documenti\neo`).
2. Doppio clic su **`installa.bat`**: crea l'ambiente, installa le librerie, scarica i modelli vocali
   (~500 MB, una volta sola) e fa i test.
3. Apri **`config.yaml`** con il Blocco note e controlla:
   - `assistente.nome` (il nome con cui lo chiami) e `assistente.utente`
   - `cervello.cartelle_extra`: i percorsi del Creative Strategist e del Carousel Builder
4. Doppio clic su **`avvia-silenzioso.vbs`** → si apre la dashboard.
5. Al primo uso il browser chiede il permesso del microfono: consenti.
6. (Opzionale) **`avvio-automatico.bat`** per farlo partire all'accensione del PC.
7. (Consigliato) Installa **Obsidian** da obsidian.md, poi "Apri cartella come vault" →
   `Documenti\Neo-Memoria`: è la memoria di Neo, la vedi e la correggi da lì.

## Problemi comuni
| Sintomo | Soluzione |
|---------|-----------|
| "Cervello: non trovato" nella scheda Sistema | Claude Code non è installato o non è nel PATH: installalo, oppure metti il percorso completo in `cervello.claude_path` (di solito `C:\Users\TUONOME\.local\bin\claude.exe`). |
| Risponde con errore di login | Apri PowerShell, scrivi `claude`, rifai il login, chiudi. |
| "Parola di attivazione: manca" | Rilancia `installa.bat`; controlla che esista la cartella `models\vosk-model-small-it-0.22`. |
| La parola di attivazione non scatta | Parla più vicino al microfono; aggiungi varianti in `voce.varianti_nome` (es. come lo trascrive). |
| Si attiva da solo | Usa un nome più lungo/insolito, oppure spegni l'ascolto dal pulsante 🎙 e usa Ctrl+Spazio. |
| Non legge le risposte | Scheda Sistema: se "voce di Windows", Edge TTS non è raggiungibile (serve internet). |
| Pagina non si apre | È già acceso? Vai su http://127.0.0.1:8765. Altrimenti guarda `data\logs\server.log`. |
| Errore installando le librerie | Usa Python 3.11 o 3.12; copia l'errore e incollalo a Claude. |

I log sono in `data\logs\` (server e cervello): utili da incollare a Claude in caso di problemi.
