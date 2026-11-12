/* La sfera di Neo: una nuvola 3D di particelle collegate che respira, ascolta, lavora e parla.
   Reagisce al livello audio (la tua voce mentre registri, la sua mentre parla). */
"use strict";

class NeoSphere {
  constructor(canvas, count = 760) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.state = "";          // "", listening, recording, working, speaking, off
    this.level = 0;           // 0..1 livello audio in ingresso
    this.energy = 0.15;       // energia attuale (si avvicina a quella dello stato)
    this.rotY = 0; this.rotX = -0.35;
    this.t = 0;
    this.rgb = [255, 106, 26];
    this.points = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
      // un po' di disordine: alcune particelle vivono dentro la sfera, come una nebulosa
      const depth = Math.random() < 0.22 ? 0.35 + Math.random() * 0.55 : 0.92 + Math.random() * 0.12;
      this.points.push({ x: Math.cos(th) * r * depth, y: y * depth, z: Math.sin(th) * r * depth,
                         ph: Math.random() * Math.PI * 2, sz: Math.random() < 0.08 ? 2.2 : 1 + Math.random() * 0.6 });
    }
    // collegamenti: ogni punto con i 2 vicini più prossimi (calcolato una volta)
    this.links = [];
    const P = this.points;
    for (let i = 0; i < P.length; i++) {
      const best = [];
      for (let j = 0; j < P.length; j++) {
        if (i === j) continue;
        const dx = P[i].x - P[j].x, dy = P[i].y - P[j].y, dz = P[i].z - P[j].z, d = dx * dx + dy * dy + dz * dz;
        if (best.length < 2) { best.push([d, j]); best.sort((a, b) => a[0] - b[0]); }
        else if (d < best[1][0]) { best[1] = [d, j]; best.sort((a, b) => a[0] - b[0]); }
      }
      best.forEach(([d, j]) => { if (i < j && d < 0.06) this.links.push([i, j]); });
    }
    this.proj = new Array(P.length);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
    this.readColor();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  readColor() {
    const v = getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim();
    const parts = v.split(",").map(n => parseInt(n, 10));
    if (parts.length === 3 && parts.every(n => !isNaN(n))) this.rgb = parts;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.c.clientWidth, h = this.c.clientHeight;
    this.c.width = Math.max(1, w * dpr); this.c.height = Math.max(1, h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w; this.h = h;
  }

  setState(s) { this.state = s || ""; }
  setLevel(l) { this.level = Math.max(0, Math.min(1, l || 0)); }

  targetEnergy() {
    switch (this.state) {
      case "working": return 0.75;
      case "listening": return 0.5;
      case "recording": return 0.35 + this.level * 1.4;
      case "speaking": return 0.35 + this.level * 1.6;
      case "off": return 0.02;
      default: return 0.16;
    }
  }

  loop(ts) {
    requestAnimationFrame(this.loop);
    if (document.hidden || !this.w) return;
    const dt = Math.min(0.05, (ts - (this.last || ts)) / 1000);
    this.last = ts;
    this.t += dt;
    if (Math.floor(this.t * 2) !== this._colorTick) { this._colorTick = Math.floor(this.t * 2); this.readColor(); }
    this.energy += (this.targetEnergy() - this.energy) * Math.min(1, dt * 6);
    const e = this.energy;
    this.rotY += dt * (0.12 + e * 0.9);
    this.rotX = -0.35 + Math.sin(this.t * 0.2) * 0.08;

    const { ctx, w, h } = this;
    const R = Math.min(w, h) * 0.36 * (1 + (this.state === "speaking" || this.state === "recording" ? this.level * 0.08 : 0));
    const cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    const [r, g, b] = this.rgb;
    const off = this.state === "off";
    const col = off ? "140,140,150" : `${r},${g},${b}`;

    // alone centrale
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.5);
    glow.addColorStop(0, `rgba(${col},${0.10 + e * 0.12})`);
    glow.addColorStop(0.45, `rgba(${col},${0.04 + e * 0.04})`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);

    const cosY = Math.cos(this.rotY), sinY = Math.sin(this.rotY), cosX = Math.cos(this.rotX), sinX = Math.sin(this.rotX);
    const P = this.points, proj = this.proj;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      // respiro + turbolenza in base all'energia
      const wob = 1 + Math.sin(this.t * (1.2 + e * 4) + p.ph) * (0.012 + e * 0.07);
      let x = p.x * wob, y = p.y * wob, z = p.z * wob;
      const x1 = x * cosY - z * sinY, z1 = x * sinY + z * cosY;
      const y2 = y * cosX - z1 * sinX, z2 = y * sinX + z1 * cosX;
      const persp = 2.4 / (2.4 + z2);
      proj[i] = [cx + x1 * R * persp, cy + y2 * R * persp, z2, persp];
    }

    ctx.globalCompositeOperation = "lighter";
    // collegamenti
    ctx.lineWidth = 0.6;
    for (const [i, j] of this.links) {
      const a = proj[i], c = proj[j];
      const depth = (2 - (a[2] + c[2]) / 2) / 3; // più vicino = più visibile
      const alpha = (0.05 + e * 0.12) * depth;
      if (alpha < 0.012) continue;
      ctx.strokeStyle = `rgba(${col},${alpha.toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); ctx.stroke();
    }
    // particelle
    for (let i = 0; i < P.length; i++) {
      const [x, y, z, persp] = proj[i];
      const depth = (1.2 - z) / 2.2;
      const twinkle = 0.6 + 0.4 * Math.sin(this.t * 3 + P[i].ph * 3);
      const alpha = Math.min(1, (0.25 + depth * 0.75) * (0.55 + e * 0.6) * twinkle);
      const size = P[i].sz * persp * (1 + e * 0.5);
      ctx.fillStyle = `rgba(${col},${alpha.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
      if (P[i].sz > 2 && depth > 0.5) { // poche stelle più brillanti, quasi bianche
        ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.55).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x, y, size * 0.45, 0, Math.PI * 2); ctx.fill();
      }
    }
    // mentre lavora: un anello che scorre attorno alla sfera
    if (this.state === "working") {
      ctx.strokeStyle = `rgba(${col},0.55)`;
      ctx.lineWidth = 2;
      const a0 = this.t * 2.4;
      ctx.beginPath(); ctx.ellipse(cx, cy, R * 1.18, R * 0.34, -0.25, a0, a0 + 1.4); ctx.stroke();
    }
    ctx.globalCompositeOperation = "source-over";
  }
}

window.NeoSphere = NeoSphere;
