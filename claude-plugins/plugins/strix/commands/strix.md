---
description: Lancia un test di sicurezza Strix su un sito, un repository o una cartella (solo target tuoi o autorizzati)
argument-hint: <url | cartella | repo GitHub> [quick|standard|deep]
---

Esegui un test di sicurezza con Strix su: $ARGUMENTS

1. Usa la skill `penetration-testing-with-strix` per scegliere tra CLI locale e cloud.
2. Prima di partire conferma con l'utente che il target è suo o che ha il permesso scritto di testarlo. Se non è così, fermati.
3. Controlla i requisiti: `strix --version`, Docker acceso (`docker info`), variabili `STRIX_LLM` e `LLM_API_KEY` (oppure `LLM_API_BASE` verso FreeLLMAPI `http://127.0.0.1:31415/v1` o OmniRoute `http://localhost:20128/v1` con `STRIX_API_TYPE=chat_completions`).
4. Se non è indicata una modalità usa `quick`. Lancia in modalità non interattiva: `strix -n --target <target> --scan-mode <modalità>`.
5. A fine scansione leggi `strix_runs/<run>/vulnerabilities.json` e riassumi in italiano: gravità, cosa significa, come si sistema. Se l'utente vuole, usa `fix-security-vulnerabilities-with-strix`.
