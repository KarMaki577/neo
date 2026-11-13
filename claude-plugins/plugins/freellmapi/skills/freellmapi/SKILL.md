---
name: freellmapi
description: FreeLLMAPI (tashfeenahmed/freellmapi) — gateway locale che unisce i livelli gratuiti di molti provider LLM dietro un solo endpoint compatibile OpenAI (http://localhost:3001/v1) e un server MCP. Usala quando serve un modello gratuito per un compito secondario (riassunti, traduzioni, bozze, classificazioni), per dare un LLM economico a un altro strumento (es. Strix), o quando l'utente chiede di FreeLLMAPI, delle sue chiavi o del suo stato.
license: MIT
metadata:
  homepage: https://github.com/tashfeenahmed/freellmapi
---

# FreeLLMAPI

Gira sul PC (app desktop per Windows con icona nella tray). Dashboard: http://localhost:3001

## Cosa offre

- **Endpoint OpenAI-compatibile**: `http://localhost:3001/v1` con la *unified key* (`freellmapi-...`) presa dalla tray o dalla dashboard. Modello `auto` = sceglie lui il migliore disponibile con fallback.
- **Endpoint Anthropic**: `/v1/messages`.
- **Server MCP** su `http://localhost:3001/mcp` (registrato da questo plugin): permette di chiedere un compito a un modello gratuito e di vedere modelli disponibili, salute dei provider, uso e cache. La chiave arriva dalla variabile d'ambiente `FREELLMAPI_API_KEY`.

## Prima di usarlo

1. L'app deve essere accesa (tray) o il server avviato.
2. Nella dashboard, pagina **Keys**: aggiungere almeno una chiave di un provider gratuito (Groq, Gemini, OpenRouter, Cerebras, ecc.).
3. Sempre nella pagina Keys, **Agent compatibility → MCP** acceso: nelle installazioni nuove è spento e `/mcp` risponde 403.

## Regole importanti

- **Non** reindirizzare Claude Code su FreeLLMAPI (`npx freellmapi setup-claude` / `launch`) senza che l'utente lo chieda esplicitamente: sostituirebbe Claude con modelli gratuiti più deboli.
- Usalo per lavori secondari o per dare un LLM a strumenti esterni. Esempio Strix:
  `STRIX_LLM=openai/auto`, `LLM_API_BASE=http://localhost:3001/v1`, `LLM_API_KEY=<unified key>`, `STRIX_API_TYPE=chat_completions`.
- I limiti reali sono quelli di ogni provider gratuito: se un modello è esaurito il gateway passa al successivo.
- Mai scrivere la chiave in file che finiscono su GitHub.

## Diagnosi rapida

- `curl http://localhost:3001/v1/models -H "Authorization: Bearer <key>"` → elenco modelli.
- 401: chiave sbagliata. 403 su `/mcp`: MCP spento nella pagina Keys. Connessione rifiutata: app spenta.
