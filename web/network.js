/* La Rete di Neo: grafo a forze su canvas. Reparti, skill, agenti, strumenti, API, MCP, voce, brand e documenti.
   Trascina per spostarti, rotella per lo zoom, clicca un nodo per i dettagli. Quando Neo usa uno strumento,
   il nodo si accende e un impulso viaggia dal nucleo fino a lui. */
"use strict";

const NET_STYLE = {
  core:      { r: 16, label: true },
  reparto:   { r: 9,  label: true },
  brand:     { r: 8,  label: true },
  skill:     { r: 5,  label: false },
  agente:    { r: 6,  label: false },
  strumento: { r: 5,  label: false },
  api:       { r: 5.5, label: false },
  mcp:       { r: 5.5, label: false },
  voce:      { r: 5,  label: false },
  memoria:   { r: 5.5, label: false },
  routine:   { r: 5,  label: false },
  documento: { r: 2.6, label: false },
};
const SPRING = { core: 150, reparto: 95, brand: 70, documento: 34 };

class NeoNetwork {
  constructor(canvas, { onSelect } = {}) {
    this.c = canvas; this.ctx = canvas.getContext("2d");
    this.onSelect = onSelect || (() => {});
    this.nodes = []; this.edges = []; this.byId = new Map();
    this.hidden = new Set();
    this.view = { x: 0, y: 0, k: 1 };
    this.pulses = [];   // impulsi che viaggiano sugli archi
    this.flash = new Map(); // nodo -> intensità
    this.hover = null; this.selected = null;
    this.running = false;
    this.rgb = [255, 106, 26];
    this.t = 0;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.bindInput();
    this.loop = this.loop.bind(this);
  }

  readColor() {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim().split(",").map(n => parseInt(n, 10));
    if (v.length === 3 && v.every(n => !isNaN(n))) this.rgb = v;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = this.c.clientWidth; this.h = this.c.clientHeight;
    this.c.width = Math.max(1, this.w * dpr); this.c.height = Math.max(1, this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dpr = dpr;
  }

  setData(data) {
    const old = this.byId;
    this.nodes = data.nodi.map(n => {
      const prev = old.get(n.id);
      const ang = Math.random() * Math.PI * 2, dist = n.tipo === "core" ? 0 : 80 + Math.random() * 260;
      return { ...n, x: prev ? prev.x : Math.cos(ang) * dist, y: prev ? prev.y : Math.sin(ang) * dist,
               vx: 0, vy: 0, fixed: n.tipo === "core", deg: 0 };
    });
    this.byId = new Map(this.nodes.map(n => [n.id, n]));
    this.edges = data.archi.map(([a, b]) => [this.byId.get(a), this.byId.get(b)]).filter(([a, b]) => a && b);
    this.edges.forEach(([a, b]) => { a.deg++; b.deg++; });
    // genitore principale di ogni nodo (per il percorso degli impulsi)
    this.parent = new Map();
    for (const [a, b] of this.edges) if (!this.parent.has(b.id)) this.parent.set(b.id, a.id);
    this.alpha = 1;
    clearTimeout(this._fit); this._fit = setTimeout(() => this.fit(), 1600);
  }

  fit() {
    const vis = this.nodes.filter(n => this.visible(n));
    if (!vis.length || this.touched) return;
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const n of vis) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x); y1 = Math.max(y1, n.y); }
    const k = Math.min((this.w - 160) / Math.max(1, x1 - x0), (this.h - 220) / Math.max(1, y1 - y0));
    this.view.k = Math.max(0.5, Math.min(1.8, k));
    this.view.x = -(x0 + x1) / 2; this.view.y = -(y0 + y1) / 2 + 20 / this.view.k;
  }

  start() { if (!this.running) { this.running = true; this.readColor(); requestAnimationFrame(this.loop); } }
  stop() { this.running = false; }

  visible(n) { return !this.hidden.has(n.tipo); }

  pulse(ids) {
    for (const id of ids || []) {
      const n = this.byId.get(id);
      if (!n) continue;
      this.flash.set(id, 1);
      // percorso dal nodo fino al nucleo, poi l'impulso lo percorre al contrario
      const path = [n];
      let cur = id, guard = 0;
      while (this.parent.has(cur) && guard++ < 8) { cur = this.parent.get(cur); const p = this.byId.get(cur); if (p) path.unshift(p); }
      for (let i = 0; i < path.length - 1; i++) this.pulses.push({ a: path[i], b: path[i + 1], t: -i * 0.35 });
      path.forEach(p => this.flash.set(p.id, Math.max(this.flash.get(p.id) || 0, 0.7)));
    }
    this.alpha = Math.max(this.alpha, 0.3);
  }

  step() {
    const N = this.nodes.filter(n => this.visible(n));
    const a = this.alpha;
    // repulsione
    for (let i = 0; i < N.length; i++) {
      const p = N[i];
      for (let j = i + 1; j < N.length; j++) {
        const q = N[j];
        let dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
        if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; d2 = 1; }
        if (d2 > 160000) continue;
        const big = (p.tipo === "documento" || q.tipo === "documento") ? 260 : 1500;
        const f = big / d2 * a;
        const d = Math.sqrt(d2);
        p.vx += dx / d * f; p.vy += dy / d * f;
        q.vx -= dx / d * f; q.vy -= dy / d * f;
      }
    }
    // molle sugli archi
    for (const [p, q] of this.edges) {
      if (!this.visible(p) || !this.visible(q)) continue;
      const L = q.tipo === "documento" ? SPRING.documento : p.tipo === "core" ? SPRING.core : p.tipo === "reparto" ? SPRING.reparto : SPRING.brand;
      const dx = q.x - p.x, dy = q.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - L) * 0.02 * a;
      const fx = dx / d * f, fy = dy / d * f;
      if (!p.fixed) { p.vx += fx; p.vy += fy; }
      if (!q.fixed) { q.vx -= fx; q.vy -= fy; }
    }
    // gravità verso il centro e smorzamento
    for (const n of N) {
      if (n.fixed || n === this.drag) { n.vx = n.vy = 0; continue; }
      n.vx -= n.x * 0.0018 * a; n.vy -= n.y * 0.0018 * a;
      n.vx *= 0.82; n.vy *= 0.82;
      n.x += n.vx; n.y += n.vy;
    }
    this.alpha = Math.max(0.035, this.alpha * 0.992); // non si ferma mai del tutto: la rete "respira"
  }

  toScreen(n) { return [this.w / 2 + (n.x + this.view.x) * this.view.k, this.h / 2 + (n.y + this.view.y) * this.view.k]; }
  toWorld(sx, sy) { return [(sx - this.w / 2) / this.view.k - this.view.x, (sy - this.h / 2) / this.view.k - this.view.y]; }

  loop(ts) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (ts - (this.last || ts)) / 1000); this.last = ts; this.t += dt;
    if (Math.floor(this.t) !== this._ct) { this._ct = Math.floor(this.t); this.readColor(); }
    this.step();
    this.draw(dt);
  }

  draw(dt) {
    const { ctx, w, h } = this, k = this.view.k;
    const [r, g, b] = this.rgb, A = `${r},${g},${b}`;
    ctx.clearRect(0, 0, w, h);
    const focus = this.selected || this.hover;
    const near = new Set();
    if (focus) { near.add(focus.id); for (const [p, q] of this.edges) { if (p === focus) near.add(q.id); if (q === focus) near.add(p.id); } }

    // archi
    ctx.lineWidth = 1;
    for (const [p, q] of this.edges) {
      if (!this.visible(p) || !this.visible(q)) continue;
      const [x1, y1] = this.toScreen(p), [x2, y2] = this.toScreen(q);
      const hot = focus && (p === focus || q === focus);
      const off = p.stato === "spento" || q.stato === "spento";
      ctx.strokeStyle = hot ? `rgba(${A},.75)` : off ? "rgba(255,255,255,.05)" : (focus ? "rgba(255,255,255,.05)" : "rgba(255,255,255,.11)");
      if (off) ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      if (off) ctx.setLineDash([]);
    }

    // impulsi
    ctx.globalCompositeOperation = "lighter";
    this.pulses = this.pulses.filter(pl => {
      pl.t += dt * 1.8;
      if (pl.t < 0) return true;
      if (pl.t > 1) return false;
      const [x1, y1] = this.toScreen(pl.a), [x2, y2] = this.toScreen(pl.b);
      const x = x1 + (x2 - x1) * pl.t, y = y1 + (y2 - y1) * pl.t;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, 14);
      grd.addColorStop(0, `rgba(${A},.95)`); grd.addColorStop(1, `rgba(${A},0)`);
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(${A},.6)`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x, y); ctx.stroke(); ctx.lineWidth = 1;
      return true;
    });

    // nodi
    for (const n of this.nodes) {
      if (!this.visible(n)) continue;
      const st = NET_STYLE[n.tipo] || NET_STYLE.skill;
      const [x, y] = this.toScreen(n);
      if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
      const rad = st.r * Math.max(0.6, Math.min(1.6, k));
      const fl = this.flash.get(n.id) || 0;
      if (fl > 0) this.flash.set(n.id, fl - dt * 0.6);
      const dim = focus && !near.has(n.id);
      if (n.stato === "spento") {
        ctx.strokeStyle = dim ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.35)";
        ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        continue;
      }
      const isAccent = n.tipo === "core" || n.tipo === "skill" || n.tipo === "agente" || n.tipo === "brand";
      const base = n.tipo === "documento" ? "200,205,215" : n.tipo === "reparto" ? "236,238,244" : isAccent ? A : "180,200,230";
      const glowR = rad * (n.tipo === "core" ? 5 : 3.2) * (1 + fl * 1.5);
      const breathe = n.tipo === "core" ? 0.75 + 0.25 * Math.sin(this.t * 2) : 1;
      const ga = (dim ? 0.04 : n.tipo === "documento" ? 0.12 : 0.28) * breathe + fl * 0.6;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, glowR);
      grd.addColorStop(0, `rgba(${base},${ga.toFixed(3)})`); grd.addColorStop(1, `rgba(${base},0)`);
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, glowR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(${base},${dim ? .25 : .95})`;
      ctx.beginPath(); ctx.arc(x, y, rad * (1 + fl * 0.4), 0, Math.PI * 2); ctx.fill();
      if (n.tipo === "core") { ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.arc(x, y, rad * 0.35, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalCompositeOperation = "source-over";

    // etichette
    ctx.textAlign = "center";
    for (const n of this.nodes) {
      if (!this.visible(n)) continue;
      const st = NET_STYLE[n.tipo] || NET_STYLE.skill;
      const show = st.label || near.has(n.id) || (k > 1.5 && n.tipo !== "documento") || k > 2.4 || (this.flash.get(n.id) || 0) > 0.2;
      if (!show) continue;
      const [x, y] = this.toScreen(n);
      const big = n.tipo === "core" || n.tipo === "reparto";
      ctx.font = `${big ? 600 : 500} ${n.tipo === "core" ? 14 : big ? 12.5 : 11.5}px "Instrument Sans", "Segoe UI", sans-serif`;
      ctx.fillStyle = focus && !near.has(n.id) ? "rgba(236,238,244,.25)" : n.stato === "spento" ? "rgba(236,238,244,.45)" : "rgba(236,238,244,.9)";
      ctx.fillText(n.label, x, y + st.r * Math.max(.6, Math.min(1.6, k)) + 15);
    }
  }

  nodeAt(sx, sy) {
    let best = null, bd = 1e9;
    for (const n of this.nodes) {
      if (!this.visible(n)) continue;
      const [x, y] = this.toScreen(n);
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      const rr = Math.max(9, (NET_STYLE[n.tipo] || NET_STYLE.skill).r * this.view.k + 6);
      if (d < rr * rr && d < bd) { bd = d; best = n; }
    }
    return best;
  }

  bindInput() {
    const c = this.c;
    let panning = null, moved = false;
    c.addEventListener("pointerdown", e => {
      this.touched = true;
      const n = this.nodeAt(e.offsetX, e.offsetY);
      moved = false;
      if (n && !n.fixed) { this.drag = n; this.alpha = Math.max(this.alpha, 0.3); }
      else panning = { x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y };
      this.downNode = n;
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", e => {
      if (this.drag) { const [wx, wy] = this.toWorld(e.offsetX, e.offsetY); this.drag.x = wx; this.drag.y = wy; moved = true; return; }
      if (panning) {
        this.view.x = panning.vx + (e.clientX - panning.x) / this.view.k;
        this.view.y = panning.vy + (e.clientY - panning.y) / this.view.k;
        moved = true; return;
      }
      const n = this.nodeAt(e.offsetX, e.offsetY);
      this.hover = n; c.style.cursor = n ? "pointer" : "grab";
    });
    c.addEventListener("pointerup", () => {
      if (!moved) { this.selected = this.downNode || null; this.onSelect(this.selected); }
      this.drag = null; panning = null;
    });
    c.addEventListener("wheel", e => {
      e.preventDefault(); this.touched = true;
      const [wx, wy] = this.toWorld(e.offsetX, e.offsetY);
      this.view.k = Math.max(0.35, Math.min(4, this.view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
      // zoom verso il puntatore
      const [nx, ny] = this.toWorld(e.offsetX, e.offsetY);
      this.view.x += nx - wx; this.view.y += ny - wy;
    }, { passive: false });
  }
}

window.NeoNetwork = NeoNetwork;
