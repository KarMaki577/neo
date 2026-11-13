/* La Rete di Neo in 3D: reparti, skill, agenti, strumenti, API, MCP, voce, routine, brand e documenti.
   La rete ruota piano da sola. Trascina per ruotarla, rotella per lo zoom, clicca un nodo per i dettagli.
   Quando Neo usa uno strumento il nodo si accende e un impulso viaggia dal nucleo fino a lui. */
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
const SPRING = { core: 170, reparto: 95, brand: 70, documento: 36 };
const FOCAL = 900;

class NeoNetwork {
  constructor(canvas, { onSelect } = {}) {
    this.c = canvas; this.ctx = canvas.getContext("2d");
    this.onSelect = onSelect || (() => {});
    this.nodes = []; this.edges = []; this.byId = new Map(); this.parent = new Map();
    this.hidden = new Set();
    this.view = { k: 1, y: 0 };
    this.rot = 0;            // rotazione attorno all'asse verticale
    this.pulses = []; this.flash = new Map();
    this.hover = null; this.selected = null; this.drag = null;
    this.running = false; this.touched = false;
    this.rgb = [255, 106, 26];
    this.t = 0;
    this.dust = Array.from({ length: 220 }, () => { // pulviscolo sullo sfondo, dà profondità
      const a = Math.random() * Math.PI * 2, r = 250 + Math.random() * 650;
      return { x: Math.cos(a) * r, y: (Math.random() - .5) * 900, z: Math.sin(a) * r, s: Math.random() * 1.2 + .3 };
    });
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
  }

  setData(data) {
    const old = this.byId;
    this.nodes = data.nodi.map(n => {
      const prev = old.get(n.id);
      const a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1), d = n.tipo === "core" ? 0 : 90 + Math.random() * 240;
      return { ...n, x: prev ? prev.x : Math.sin(b) * Math.cos(a) * d, y: prev ? prev.y : Math.cos(b) * d * .8, z: prev ? prev.z : Math.sin(b) * Math.sin(a) * d,
               vx: 0, vy: 0, vz: 0, fixed: n.tipo === "core", sx: 0, sy: 0, p: 1, depth: 0 };
    });
    this.byId = new Map(this.nodes.map(n => [n.id, n]));
    this.edges = data.archi.map(([a, b]) => [this.byId.get(a), this.byId.get(b)]).filter(([a, b]) => a && b);
    this.parent = new Map();
    for (const [a, b] of this.edges) if (!this.parent.has(b.id)) this.parent.set(b.id, a.id);
    this.alpha = 1;
    clearTimeout(this._fit); this._fit = setTimeout(() => this.fit(), 1500);
  }

  fit() {
    if (this.touched) return;
    let maxR = 1;
    for (const n of this.nodes) if (this.visible(n)) maxR = Math.max(maxR, Math.hypot(n.x, n.y, n.z));
    this.view.k = Math.max(0.5, Math.min(1.9, (Math.min(this.w, this.h) / 2 - 90) / maxR));
  }

  start() { if (!this.running) { this.running = true; this.readColor(); requestAnimationFrame(this.loop); } }
  stop() { this.running = false; }
  visible(n) { return !this.hidden.has(n.tipo); }

  pulse(ids) {
    for (const id of ids || []) {
      const n = this.byId.get(id);
      if (!n) continue;
      const path = [n];
      let cur = id, guard = 0;
      while (this.parent.has(cur) && guard++ < 8) { cur = this.parent.get(cur); const p = this.byId.get(cur); if (p) path.unshift(p); }
      for (let i = 0; i < path.length - 1; i++) this.pulses.push({ a: path[i], b: path[i + 1], t: -i * 0.35 });
      path.forEach(p => this.flash.set(p.id, Math.max(this.flash.get(p.id) || 0, p === n ? 1 : 0.7)));
    }
    this.alpha = Math.max(this.alpha, 0.3);
  }

  step() {
    const N = this.nodes.filter(n => this.visible(n)), a = this.alpha;
    for (let i = 0; i < N.length; i++) {
      const p = N[i];
      for (let j = i + 1; j < N.length; j++) {
        const q = N[j];
        let dx = p.x - q.x, dy = p.y - q.y, dz = p.z - q.z, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < 1) { dx = Math.random() - .5; dy = Math.random() - .5; dz = Math.random() - .5; d2 = 1; }
        if (d2 > 200000) continue;
        const f = ((p.tipo === "documento" || q.tipo === "documento") ? 320 : 2200) / d2 * a, d = Math.sqrt(d2);
        const fx = dx / d * f, fy = dy / d * f, fz = dz / d * f;
        p.vx += fx; p.vy += fy; p.vz += fz; q.vx -= fx; q.vy -= fy; q.vz -= fz;
      }
    }
    for (const [p, q] of this.edges) {
      if (!this.visible(p) || !this.visible(q)) continue;
      const L = q.tipo === "documento" ? SPRING.documento : p.tipo === "core" ? SPRING.core : p.tipo === "reparto" ? SPRING.reparto : SPRING.brand;
      const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      const f = (d - L) * 0.02 * a, fx = dx / d * f, fy = dy / d * f, fz = dz / d * f;
      if (!p.fixed) { p.vx += fx; p.vy += fy; p.vz += fz; }
      if (!q.fixed) { q.vx -= fx; q.vy -= fy; q.vz -= fz; }
    }
    for (const n of N) {
      if (n.fixed || n === this.drag) { n.vx = n.vy = n.vz = 0; continue; }
      n.vx -= n.x * 0.0016 * a; n.vy -= n.y * 0.0024 * a; n.vz -= n.z * 0.0016 * a;
      n.vx *= 0.82; n.vy *= 0.82; n.vz *= 0.82;
      n.x += n.vx; n.y += n.vy; n.z += n.vz;
    }
    this.alpha = Math.max(0.03, this.alpha * 0.992);
  }

  // proiezione prospettica con rotazione attorno all'asse verticale
  project(x, y, z) {
    const c = Math.cos(this.rot), s = Math.sin(this.rot);
    const x1 = x * c + z * s, z1 = -x * s + z * c;
    const p = FOCAL / Math.max(120, FOCAL + z1 * this.view.k);
    return [this.w / 2 + x1 * this.view.k * p, this.h / 2 + (y + this.view.y) * this.view.k * p, p, z1];
  }

  loop(ts) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, (ts - (this.last || ts)) / 1000); this.last = ts; this.t += dt;
    if (Math.floor(this.t) !== this._ct) { this._ct = Math.floor(this.t); this.readColor(); }
    if (!this.drag && !this.rotating && !this.hover && !this.selected) this.rot += dt * 0.07;
    this.step();
    for (const n of this.nodes) { const [sx, sy, p, d] = this.project(n.x, n.y, n.z); n.sx = sx; n.sy = sy; n.p = p; n.depth = d; }
    this.draw(dt);
  }

  draw(dt) {
    const { ctx, w, h } = this;
    const [r, g, b] = this.rgb, A = `${r},${g},${b}`;
    ctx.clearRect(0, 0, w, h);
    const focus = this.selected || this.hover;
    const near = new Set();
    if (focus) { near.add(focus.id); for (const [p, q] of this.edges) { if (p === focus) near.add(q.id); if (q === focus) near.add(p.id); } }

    // pulviscolo
    for (const d of this.dust) {
      const [x, y, p] = this.project(d.x, d.y, d.z);
      if (x < 0 || y < 0 || x > w || y > h) continue;
      ctx.fillStyle = `rgba(255,255,255,${Math.min(.22, .1 * p).toFixed(3)})`;
      ctx.fillRect(x, y, d.s * p, d.s * p);
    }

    // archi (più vicini = più visibili)
    ctx.lineWidth = 1;
    for (const [p, q] of this.edges) {
      if (!this.visible(p) || !this.visible(q)) continue;
      const hot = focus && (p === focus || q === focus), off = p.stato === "spento" || q.stato === "spento";
      const dep = Math.max(.25, Math.min(1.3, (p.p + q.p) / 2));
      ctx.strokeStyle = hot ? `rgba(${A},.8)` : `rgba(255,255,255,${((off ? .05 : focus ? .05 : .13) * dep).toFixed(3)})`;
      if (off) ctx.setLineDash([3, 4]);
      ctx.beginPath(); ctx.moveTo(p.sx, p.sy); ctx.lineTo(q.sx, q.sy); ctx.stroke();
      if (off) ctx.setLineDash([]);
    }

    // impulsi
    ctx.globalCompositeOperation = "lighter";
    this.pulses = this.pulses.filter(pl => {
      pl.t += dt * 1.8;
      if (pl.t < 0) return true;
      if (pl.t > 1) return false;
      const x = pl.a.sx + (pl.b.sx - pl.a.sx) * pl.t, y = pl.a.sy + (pl.b.sy - pl.a.sy) * pl.t;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, 14);
      grd.addColorStop(0, `rgba(${A},.95)`); grd.addColorStop(1, `rgba(${A},0)`);
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = `rgba(${A},.6)`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pl.a.sx, pl.a.sy); ctx.lineTo(x, y); ctx.stroke(); ctx.lineWidth = 1;
      return true;
    });

    // nodi, dal più lontano al più vicino
    const order = this.nodes.filter(n => this.visible(n)).sort((m, n) => n.depth - m.depth);
    for (const n of order) {
      const st = NET_STYLE[n.tipo] || NET_STYLE.skill, x = n.sx, y = n.sy;
      if (x < -40 || y < -40 || x > w + 40 || y > h + 40) continue;
      const rad = st.r * Math.max(0.45, Math.min(2.2, this.view.k * n.p));
      const fog = Math.max(.3, Math.min(1, n.p * .95));
      const fl = this.flash.get(n.id) || 0;
      if (fl > 0) this.flash.set(n.id, fl - dt * 0.6);
      const dim = focus && !near.has(n.id);
      if (n.stato === "spento") {
        ctx.globalCompositeOperation = "source-over";
        ctx.strokeStyle = `rgba(255,255,255,${((dim ? .1 : .38) * fog).toFixed(3)})`;
        ctx.setLineDash([2, 2]); ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.globalCompositeOperation = "lighter";
        continue;
      }
      const isAccent = n.tipo === "core" || n.tipo === "skill" || n.tipo === "agente" || n.tipo === "brand" || n.tipo === "routine";
      const base = n.tipo === "documento" ? "200,205,215" : n.tipo === "reparto" ? "236,238,244" : isAccent ? A : "180,200,230";
      const glowR = rad * (n.tipo === "core" ? 5 : 3.2) * (1 + fl * 1.5);
      const breathe = n.tipo === "core" ? 0.75 + 0.25 * Math.sin(this.t * 2) : 1;
      const ga = ((dim ? 0.04 : n.tipo === "documento" ? 0.12 : 0.28) * breathe + fl * 0.6) * fog;
      const grd = ctx.createRadialGradient(x, y, 0, x, y, glowR);
      grd.addColorStop(0, `rgba(${base},${ga.toFixed(3)})`); grd.addColorStop(1, `rgba(${base},0)`);
      ctx.fillStyle = grd; ctx.beginPath(); ctx.arc(x, y, glowR, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(${base},${((dim ? .25 : .95) * fog).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, rad * (1 + fl * 0.4), 0, Math.PI * 2); ctx.fill();
      if (n.tipo === "core") { ctx.fillStyle = "rgba(255,255,255,.85)"; ctx.beginPath(); ctx.arc(x, y, rad * 0.35, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.globalCompositeOperation = "source-over";

    // etichette
    ctx.textAlign = "center";
    const zoom = this.view.k;
    for (const n of order) {
      const st = NET_STYLE[n.tipo] || NET_STYLE.skill;
      const show = st.label || near.has(n.id) || (zoom * n.p > 1.5 && n.tipo !== "documento") || zoom * n.p > 2.4 || (this.flash.get(n.id) || 0) > 0.2;
      if (!show) continue;
      const big = n.tipo === "core" || n.tipo === "reparto";
      const fog = Math.max(.35, Math.min(1, n.p));
      ctx.font = `${big ? 600 : 500} ${n.tipo === "core" ? 14 : big ? 12.5 : 11.5}px "Instrument Sans", "Segoe UI", sans-serif`;
      ctx.fillStyle = `rgba(236,238,244,${(((focus && !near.has(n.id)) ? .22 : n.stato === "spento" ? .45 : .92) * fog).toFixed(3)})`;
      ctx.fillText(n.label, n.sx, n.sy + st.r * Math.max(.45, Math.min(2.2, zoom * n.p)) + 15);
    }
  }

  nodeAt(sx, sy) {
    let best = null, bd = 1e9;
    for (const n of this.nodes) {
      if (!this.visible(n)) continue;
      const d = (n.sx - sx) ** 2 + (n.sy - sy) ** 2;
      const rr = Math.max(9, (NET_STYLE[n.tipo] || NET_STYLE.skill).r * this.view.k * n.p + 6);
      if (d < rr * rr && d < bd) { bd = d; best = n; }
    }
    return best;
  }

  bindInput() {
    const c = this.c;
    let last = null, moved = false, down = null;
    c.addEventListener("pointerdown", e => {
      this.touched = true; moved = false;
      down = this.nodeAt(e.offsetX, e.offsetY);
      if (down && !down.fixed) { this.drag = down; this.alpha = Math.max(this.alpha, 0.3); } else this.rotating = true;
      last = { x: e.clientX, y: e.clientY };
      c.setPointerCapture(e.pointerId);
    });
    c.addEventListener("pointermove", e => {
      if (last && (this.drag || this.rotating)) {
        const dx = e.clientX - last.x, dy = e.clientY - last.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
        last = { x: e.clientX, y: e.clientY };
        if (this.drag) { // sposta il nodo sul piano dello schermo
          const s = 1 / (this.view.k * this.drag.p), co = Math.cos(this.rot), si = Math.sin(this.rot);
          this.drag.x += dx * s * co; this.drag.z += dx * s * si; this.drag.y += dy * s;
        } else { this.rot += dx * 0.006; this.view.y += dy / this.view.k; }
        return;
      }
      const n = this.nodeAt(e.offsetX, e.offsetY);
      this.hover = n; c.style.cursor = n ? "pointer" : "grab";
    });
    const up = () => {
      if (last && !moved) { this.selected = down || null; this.onSelect(this.selected); }
      this.drag = null; this.rotating = false; last = null;
    };
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", () => { this.hover = null; });
    c.addEventListener("wheel", e => {
      e.preventDefault(); this.touched = true;
      this.view.k = Math.max(0.35, Math.min(4, this.view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    }, { passive: false });
  }
}

window.NeoNetwork = NeoNetwork;
