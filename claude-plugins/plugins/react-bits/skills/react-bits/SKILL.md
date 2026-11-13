---
name: react-bits
description: Componenti React animati di React Bits (reactbits.dev, DavidHDev/react-bits) — testi animati, sfondi, cursori, gallerie, card, effetti. Usala quando si costruisce una landing, un sito o un'interfaccia React/Next.js e servono animazioni d'impatto pronte, quando l'utente nomina React Bits o un suo componente (SplitText, BlurText, Aurora, Particles, Magnet, ecc.), o chiede "effetti wow" per una pagina React.
license: MIT
metadata:
  homepage: https://reactbits.dev
---

# React Bits

Libreria di oltre cento componenti React animati, personalizzabili, gratuiti anche per uso commerciale (MIT + Commons Clause: non si possono rivendere i componenti come tali).

## Come si aggiunge un componente

Il nome finale sceglie la variante: `JS` o `TS`, poi `CSS` o `TW` (Tailwind).

```bash
# shadcn (consigliato se il progetto ha components.json)
npx shadcn@latest add @react-bits/SplitText-TS-TW

# jsrepo
npx jsrepo@latest add https://reactbits.dev/r/SplitText-TS-TW
```

Per usare `@react-bits/...` con shadcn il progetto deve avere nel `components.json`:

```json
{ "registries": { "@react-bits": "https://reactbits.dev/r/{name}.json" } }
```

Se manca, aggiungilo (o usa l'URL completo `https://reactbits.dev/r/<Nome>-TS-TW.json`).

## Server MCP shadcn

Questo plugin registra il server MCP `shadcn` (`npx shadcn@latest mcp`): serve a cercare e aggiungere componenti dai registry del progetto, React Bits compreso. Funziona dentro un progetto con `components.json` che ha il registry `@react-bits`.

## Scegliere la variante

- Progetto TypeScript + Tailwind: `-TS-TW` (default consigliato).
- Progetto senza Tailwind: `-TS-CSS` o `-JS-CSS`.
- Controlla le dipendenze che il componente porta con sé (spesso `gsap`, `motion`, `three`/`@react-three/fiber`, `ogl`) e installale.

## Regole

- Un effetto forte per sezione, non dieci: le landing che convertono restano leggibili.
- Rispetta `prefers-reduced-motion` e verifica le prestazioni su mobile (gli sfondi WebGL pesano).
- Componenti con `three`/`ogl` solo lato client: in Next.js usare `'use client'` o import dinamico con `ssr: false`.
- Con Lenis e GSAP: un solo loop di animazione (vedi le skill `lenis` e `gsap-scrolltrigger`).
- Per trovare il nome esatto di un componente consulta https://reactbits.dev o il registry `https://reactbits.dev/r/`.
