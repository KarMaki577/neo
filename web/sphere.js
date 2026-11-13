/* La presenza di Neo: una nuvola 3D di particelle che cambia forma a seconda di cosa sta facendo.
     riposo     → sfera che respira
     lavoro     → vortice (toro che ruota veloce)
     ascolto    → disco con onde che seguono la tua voce
     parola     → sfera che pulsa con la sua voce
     avvio      → le particelle arrivano da lontano e si compongono
   Nessuna libreria: canvas 2D con proiezione prospettica. */
"use strict";

class NeoSphere {
  constructor(canvas, count = 820) {
    this.c = canvas;
    this.ctx = canvas.getContext("2d");
    this.state = "";
    this.level = 0; this.smooth = 0;
    this.energy = 0.15;
    this.rotY = 0; this.rotX = -0.35; this.t = 0;
    this.rgb = [255, 106, 26];
    this.P = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      const y = 1 - (i / (count - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
      const depth = Math.random() < 0.22 ? 0.35 + Math.random() * 0.55 : 0.92 + Math.random() * 0.12;
      const u = Math.random(), v = Math.random();
      const far = 3 + Math.random() * 4, fa = Math.random() * Math.PI * 2, fb = Math.acos(2 * Math.random() - 1);
      this.P.push({
        sx: Math.cos(th) * r * depth, sy: y * depth, sz: Math.sin(th) * r * depth,   // posizione sulla sfera
        u, v, ph: Math.random() * Math.PI * 2, size: Math.random() < 0.08 ? 2.2 : 1 + Math.random() * 0.6,
        x: Math.sin(fb) * Math.cos(fa) * far, y: Math.cos(fb) * far, z: Math.sin(fb) * Math.sin(fa) * far, // parte da lontano
      });
    }
    this.links = [];
    const P = this.P;
    for (let i = 0; i < P.length; i++) {
      const best = [];
      for (let j = 0; j < P.length; j++) {
        if (i === j) continue;
        const dx = P[i].sx - P[j].sx, dy = P[i].sy - P[j].sy, dz = P[i].sz - P[j].sz, d = dx * dx + dy * dy + dz * dz;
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
    const parts = getComputedStyle(document.documentElement).getPropertyValue("--accent-rgb").trim().split(",").map(n => parseInt(n, 10));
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

  shape() {
    if (this.state === "working") return "vortex";
    if (this.state === "listening" || this.state === "recording") return "wave";
    return "sphere";
  }

  // posizione-obiettivo della particella p per la forma corrente
  target(p, shape, out) {
    const t = this.t, lv = this.smooth;
    if (shape === "vortex") {
      const a = p.u * Math.PI * 2 + t * (0.9 + p.v * 0.6), b = p.v * Math.PI * 2 + t * 2.2;
      const R = 0.92, r = 0.2 + 0.16 * Math.sin(p.ph + t);
      out[0] = (R + r * Math.cos(b)) * Math.cos(a); out[1] = r * Math.sin(b) * 0.9; out[2] = (R + r * Math.cos(b)) * Math.sin(a);
    } else if (shape === "wave") {
      const rad = Math.sqrt(p.u) * 1.15, a = p.v * Math.PI * 2;
      const amp = 0.035 + lv * 0.42;
      out[0] = rad * Math.cos(a); out[2] = rad * Math.sin(a);
      out[1] = Math.sin(rad * 9 - t * 5) * amp * (1.15 - rad * 0.6) + Math.sin(a * 3 + t * 2) * amp * 0.25;
    } else {
      const speak = this.state === "speaking";
      const wob = 1 + Math.sin(t * (1.2 + this.energy * 4) + p.ph) * (0.012 + this.energy * 0.06)
                    + (speak ? lv * 0.38 * (0.5 + 0.5 * Math.sin(p.ph * 5 + t * 9)) : 0);
      out[0] = p.sx * wob; out[1] = p.sy * wob; out[2] = p.sz * wob;
    }
  }

  targetEnergy() {
    switch (this.state) {
      case "working": return 0.8;
      case "listening": return 0.5;
      case "recording": return 0.4 + this.smooth * 1.2;
      case "speaking": return 0.4 + this.smooth * 1.4;
      case "off": return 0.02;
      default: return 0.16;
    }
  }

  loop(ts) {
    requestAnimationFrame(this.loop);
    if (document.hidden || !this.w) return;
    const dt = Math.min(0.05, (ts - (this.last || ts)) / 1000);
    this.last = ts; this.t += dt;
    if (Math.floor(this.t * 2) !== this._ct) { this._ct = Math.floor(this.t * 2); this.readColor(); }
    this.smooth += (this.level - this.smooth) * Math.min(1, dt * 14);
    this.energy += (this.targetEnergy() - this.energy) * Math.min(1, dt * 5);
    const e = this.energy, shape = this.shape();
    this.rotY += dt * (shape === "vortex" ? 0.5 : shape === "wave" ? 0.18 : 0.12 + e * 0.8);
    const tilt = shape === "wave" ? -1.02 : shape === "vortex" ? -0.55 + Math.sin(this.t * 0.7) * 0.12 : -0.35 + Math.sin(this.t * 0.2) * 0.08;
    this.rotX += (tilt - this.rotX) * Math.min(1, dt * 3);

    const { ctx, w, h, P, proj } = this;
    const R = Math.min(w, h) * 0.36, cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    const off = this.state === "off";
    const col = off ? "140,140,150" : this.rgb.join(",");

    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.55);
    glow.addColorStop(0, `rgba(${col},${(0.10 + e * 0.13).toFixed(3)})`);
    glow.addColorStop(0.45, `rgba(${col},${(0.04 + e * 0.04).toFixed(3)})`);
    glow.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);

    const cosY = Math.cos(this.rotY), sinY = Math.sin(this.rotY), cosX = Math.cos(this.rotX), sinX = Math.sin(this.rotX);
    const k = Math.min(1, dt * 4.2), tg = [0, 0, 0];
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      this.target(p, shape, tg);
      p.x += (tg[0] - p.x) * k; p.y += (tg[1] - p.y) * k; p.z += (tg[2] - p.z) * k;
      const x1 = p.x * cosY - p.z * sinY, z1 = p.x * sinY + p.z * cosY;
      const y2 = p.y * cosX - z1 * sinX, z2 = p.y * sinX + z1 * cosX;
      const persp = 2.6 / (2.6 + z2);
      proj[i] = [cx + x1 * R * persp, cy + y2 * R * persp, z2, persp];
    }

    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 0.6;
    for (const [i, j] of this.links) {
      const a = P[i], b = P[j];
      const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z;
      if (dx * dx + dy * dy + dz * dz > 0.09) continue;         // durante le trasformazioni i fili lunghi spariscono
      const pa = proj[i], pb = proj[j];
      const depth = (2 - (pa[2] + pb[2]) / 2) / 3;
      const alpha = (0.05 + e * 0.12) * depth;
      if (alpha < 0.012) continue;
      ctx.strokeStyle = `rgba(${col},${alpha.toFixed(3)})`;
      ctx.beginPath(); ctx.moveTo(pa[0], pa[1]); ctx.lineTo(pb[0], pb[1]); ctx.stroke();
    }
    for (let i = 0; i < P.length; i++) {
      const [x, y, z, persp] = proj[i];
      if (persp <= 0 || persp > 6) continue;
      const depth = Math.max(0, Math.min(1, (1.3 - z) / 2.4));
      const twinkle = 0.6 + 0.4 * Math.sin(this.t * 3 + P[i].ph * 3);
      const alpha = Math.min(1, (0.25 + depth * 0.75) * (0.55 + e * 0.6) * twinkle);
      const size = P[i].size * persp * (1 + e * 0.5);
      ctx.fillStyle = `rgba(${col},${alpha.toFixed(3)})`;
      ctx.beginPath(); ctx.arc(x, y, size, 0, Math.PI * 2); ctx.fill();
      if (P[i].size > 2 && depth > 0.5) {
        ctx.fillStyle = `rgba(255,255,255,${(alpha * 0.55).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(x, y, size * 0.45, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.globalCompositeOperation = "source-over";
  }
}

window.NeoSphere = NeoSphere;
