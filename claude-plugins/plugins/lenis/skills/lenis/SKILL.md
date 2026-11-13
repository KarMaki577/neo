---
name: lenis
description: Smooth scroll con Lenis (darkroomengineering/lenis) fatto bene. Usala quando si aggiunge o si sistema lo scorrimento morbido di un sito o una landing, quando si integra Lenis con GSAP ScrollTrigger, con React/Next.js (lenis/react) o Vue, o quando lo scroll "scatta", non funziona nei modali, negli iframe o con gli anchor link.
license: MIT
metadata:
  homepage: https://github.com/darkroomengineering/lenis
---

# Lenis — smooth scroll

Lenis è la libreria di smooth scroll più usata nei siti "premium". Leggera, non nasconde la scrollbar nativa e funziona con GSAP.

## Installazione

```bash
npm i lenis
```

Import: `import Lenis from 'lenis'` e il CSS consigliato `import 'lenis/dist/lenis.css'`. Senza CSS compaiono bug (modali, iframe, `scroll-behavior`).

## Setup base

```js
import Lenis from 'lenis'
import 'lenis/dist/lenis.css'

const lenis = new Lenis({ autoRaf: true })
```

Con un loop già esistente non usare `autoRaf`, chiama `lenis.raf(time)` a ogni frame.

## Con GSAP ScrollTrigger (il caso più comune)

```js
import gsap from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import Lenis from 'lenis'

gsap.registerPlugin(ScrollTrigger)

const lenis = new Lenis()
lenis.on('scroll', ScrollTrigger.update)
gsap.ticker.add((time) => lenis.raf(time * 1000)) // GSAP dà i secondi, Lenis vuole i ms
gsap.ticker.lagSmoothing(0)
```

Un solo loop: non usare insieme `autoRaf: true` e il ticker di GSAP.

## React / Next.js

```jsx
'use client'
import { ReactLenis, useLenis } from 'lenis/react'

export default function Layout({ children }) {
  useLenis(() => { /* chiamato a ogni scroll */ })
  return (<><ReactLenis root />{children}</>)
}
```

`root` usa lo scroll di `<html>` e rende l'istanza raggiungibile ovunque con `useLenis`. Con GSAP in React: `<ReactLenis root options={{ autoRaf: false }} />` e collega `lenis.raf` al ticker di GSAP in un `useEffect`, rimuovendolo al cleanup.

## Senza build (HTML puro, landing veloci)

```html
<link rel="stylesheet" href="https://unpkg.com/lenis/dist/lenis.css">
<script src="https://unpkg.com/lenis/dist/lenis.min.js"></script>
<script>new Lenis({ autoRaf: true, autoToggle: true, anchors: true, allowNestedScroll: true, stopInertiaOnNavigate: true })</script>
```

## Comandi utili

- `lenis.scrollTo('#sezione', { offset: -80 })`, `lenis.scrollTo(0)`, `lenis.scrollTo('bottom')`
- `lenis.stop()` quando si apre un modale, `lenis.start()` alla chiusura
- `data-lenis-prevent` su un contenitore che deve scorrere da solo (menu, chat, modale)
- `anchors: true` per gli anchor link morbidi

## Regole

- Includere sempre il CSS.
- Rispettare `prefers-reduced-motion`: in quel caso non creare Lenis.
- Non combinarlo con `scroll-behavior: smooth` né con altre librerie di smooth scroll.
- Limiti noti: niente CSS scroll-snap (usare `lenis/snap`), negli iframe lo scroll morbido si ferma, Safari è limitato a 60fps.
- Se qualcosa non va: prima verificare che la pagina scorra senza Lenis, poi che il loop `raf` giri una sola volta.
