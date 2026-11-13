/* Neo — plancia HUD: sfera di particelle, parametri vitali, command deck, conversazione e Rete. Nessuna libreria esterna. */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const S = {
  st: null,             // ultimo /api/stato
  brand: "hub",
  ov: null,             // ultima /api/panoramica
  hasMsgs: false,
  showStream: false,    // conversazione aperta sopra la plancia
  sphere: null, net: null, netData: null, netHidden: new Set(["documento"]),
  audio: null,          // analizzatori audio per far reagire la sfera
  live: {},             // brand -> { runId, text, tools, el }
  lastVia: {},
  speaking: false,
  speakAll: false,
  version: null,
  docs: [], docActive: null,
};

// ------------------------------------------------------------------ utilità
async function api(path, opts = {}) {
  const init = { headers: {}, ...opts };
  if (opts.json !== undefined) {
    init.method = init.method || "POST";
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.json);
  }
  const res = await fetch(path, init);
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("application/json") ? await res.json() : await res.text();
  if (!res.ok) throw new Error((data && data.errore) || `Errore ${res.status}`);
  return data;
}

function toast(text, level = "") {
  const t = $("#toast");
  t.textContent = text;
  t.className = "toast " + level;
  clearTimeout(toast._h);
  toast._h = setTimeout(() => t.classList.add("hidden"), 4500);
}

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const stripVoice = t => (t || "").replace(/\[\[\s*VOCE\s*:[\s\S]*?\]\]/gi, "").trim();
const fmtNum = n => n == null ? "—" : (Math.abs(n) >= 10000 ? (n / 1000).toFixed(n >= 100000 ? 0 : 1).replace(".", ",") + "k" : Math.round(n).toLocaleString("it-IT"));

function md(src) {
  const lines = esc(src || "").replace(/\r/g, "").split("\n");
  const out = [];
  let i = 0;
  const inline = s => s
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
    .replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  const isTableRow = l => /^\s*\|.*\|\s*$/.test(l);
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) {
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++; out.push(`<pre><code>${buf.join("\n")}</code></pre>`); continue;
    }
    if (isTableRow(l) && i + 1 < lines.length && /^\s*\|[\s:\-|]+\|\s*$/.test(lines[i + 1])) {
      const row = r => r.trim().replace(/^\||\|$/g, "").split("|").map(c => inline(c.trim()));
      const head = row(l); i += 2; const body = [];
      while (i < lines.length && isTableRow(lines[i])) body.push(row(lines[i++]));
      out.push("<table><thead><tr>" + head.map(h => `<th>${h}</th>`).join("") + "</tr></thead><tbody>" +
        body.map(r => "<tr>" + r.map(c => `<td>${c}</td>`).join("") + "</tr>").join("") + "</tbody></table>");
      continue;
    }
    let m;
    if ((m = l.match(/^(#{1,6})\s+(.*)$/))) { const n = Math.min(m[1].length, 3); out.push(`<h${n}>${inline(m[2])}</h${n}>`); i++; continue; }
    if (/^\s*([-*_])\1{2,}\s*$/.test(l)) { out.push("<hr>"); i++; continue; }
    if (/^&gt;\s?/.test(l)) {
      const buf = [];
      while (i < lines.length && /^&gt;\s?/.test(lines[i])) buf.push(inline(lines[i++].replace(/^&gt;\s?/, "")));
      out.push(`<blockquote>${buf.join("<br>")}</blockquote>`); continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d+[.)]/.test(l); const buf = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) {
        buf.push(`<li>${inline(lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, "").replace(/^\[ \]\s*/, "☐ ").replace(/^\[x\]\s*/i, "☑ "))}</li>`); i++;
      }
      out.push(ordered ? `<ol>${buf.join("")}</ol>` : `<ul>${buf.join("")}</ul>`); continue;
    }
    if (!l.trim()) { i++; continue; }
    const buf = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*([-*+]|\d+[.)])\s+|&gt;)/.test(lines[i]) && !isTableRow(lines[i])) buf.push(inline(lines[i++]));
    out.push(`<p>${buf.join("<br>")}</p>`);
  }
  return out.join("");
}


// ------------------------------------------------------------------ stato
const brandInfo = (slug = S.brand) => (S.st?.brands || []).find(b => b.slug === slug);
const HUBS = { hub: "digitale", "hub-ecom": "ecommerce" };
const isHub = slug => slug in HUBS;
const isEcom = () => (S.st?.mondo || "digitale") === "ecommerce";
const world = () => S.st?.mondi?.[S.st?.mondo || "digitale"] || { hub: "hub", hub_nome: "Hub", vitali: ["vendite", "ricavi", "iscritti", "reach"], colonne: [], obiettivi: [] };
const hubSlug = () => world().hub || "hub";
const worldBrands = () => (S.st?.brands || []).filter(b => (b.tipo || "digitale") === (S.st?.mondo || "digitale"));
const brandName = slug => slug === "hub" ? "Hub" : slug === "hub-ecom" ? "Hub e-com" : (brandInfo(slug)?.nome || slug);
function initials(name) { const w = name.trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase(); }
function greet() { const h = new Date().getHours(); return h < 13 ? "Buongiorno" : h < 18 ? "Buon pomeriggio" : "Buonasera"; }
const METRIC_LABEL = { vendite: "Vendite", ricavi: "Ricavi", iscritti: "Iscritti", reach: "Reach", commenti_keyword: "Commenti keyword", views: "Views", follow: "Nuovi follower",
  sessioni: "Sessioni", aggiunte_carrello: "Aggiunte al carrello", checkout: "Checkout", ordini: "Ordini", spesa_ads: "Spesa ads", impressioni: "Impressioni",
  click: "Click", cogs: "Costo prodotti", costo_spedizioni: "Costo spedizioni", rimborsi: "Rimborsi", resi: "Resi" };
const EURO_KEYS = new Set(["ricavi", "spesa_ads", "cogs", "costo_spedizioni", "rimborsi"]);

// Il mondo e-commerce ha il suo colore: verde smeraldo. Il digitale usa il tema scelto nel Sistema.
function applyWorldTheme() {
  let saved = "brace"; try { saved = localStorage.getItem("tema") || "brace"; } catch { /* */ }
  const t = isEcom() ? "smeraldo" : saved;
  if (document.documentElement.dataset.theme !== t) document.documentElement.dataset.theme = t;
  document.documentElement.dataset.mondo = S.st?.mondo || "digitale";
  try { localStorage.setItem("mondo", S.st?.mondo || "digitale"); } catch { /* */ }
  // logo: drago arancione nel digitale, verde smeraldo nell'e-commerce (header, avvio e icona della scheda)
  const ec = isEcom(), v = S.st?.versione ? `?v=${S.st.versione}` : "";
  const svgLogo = `/static/${ec ? "neo-ecom" : "neo"}.svg${v}`, png = `/static/${ec ? "neo-icon-ecom" : "neo-icon"}.png${v}`;
  [["#wmLogo", "src", svgLogo], ["#bootLogo", "src", svgLogo], ["#favSvg", "href", svgLogo], ["#favPng", "href", png], ["#favApple", "href", png]]
    .forEach(([sel, attr, val]) => { const el = $(sel); if (el && el.getAttribute(attr) !== val) el.setAttribute(attr, val); });
}

async function refresh() {
  try { S.st = await api("/api/stato"); }
  catch { toast("Neo non risponde: è acceso?", "err"); return; }
  if (!S._init) { S.brand = S.st.brand_attivo || "hub"; S._init = true; }
  if (S.st.brand_attivo && S.st.brand_attivo !== S.brand && !S.live[S.brand]) S.brand = S.st.brand_attivo;
  applyWorldTheme();
  document.title = S.st.nome + (isEcom() ? " · e-com" : "");
  $("#wmName").textContent = S.st.nome.toUpperCase().split("").join(".") + "." + (isEcom() ? " E-COM" : "");
  const bi = brandInfo();
  $("#wmSub").textContent = isHub(S.brand) ? (world().sottotitolo || "centro di comando") : `${brandName(S.brand)}${bi?.handle ? ", " + bi.handle : bi?.sito ? ", " + bi.sito.replace(/^https?:\/\//, "") : ""}`;
  renderWorldDock();
  renderSignals(); renderDock(); renderMode(); renderPresence(); renderListenLine(); renderStreamVisibility();
  await loadOverview();
}

function renderSignals() {
  const c = S.st.cervello, v = S.st.voce, busy = (c.occupato || []).length;
  const sig = (cls, text) => `<span class="signal ${cls}"><i></i>${esc(text)}</span>`;
  $("#signals").innerHTML = [
    sig(c.pronto ? "on" : "off", c.pronto ? "cervello online" : "cervello assente"),
    sig(busy ? "hot" : "on", busy ? `al lavoro su ${busy}` : "pronto"),
    sig(v.attivazione_accesa ? "on" : "", v.attivazione_accesa ? `ascolto «${v.parole[0].toLowerCase()}»` : "ascolto spento"),
    sig(c.modalita === "autonomo" ? "hot" : "on", c.modalita),
    (S.st.coda || []).length ? sig("hot", `${S.st.coda.length} in coda`) : (S.st.routine_attive ? sig("on", `${S.st.routine_attive} routine`) : ""),
  ].join("");
}

function tickClock() {
  const d = new Date();
  $("#clockTime").textContent = d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  $("#clockSec").textContent = String(d.getSeconds()).padStart(2, "0");
  $("#clockDate").textContent = d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
}

function renderDock() {
  const busy = S.st.cervello.occupato || [];
  const chip = (slug, label, ini) => `<button class="dock-btn brand-chip ${slug === S.brand ? "active" : ""} ${busy.includes(slug) ? "busy" : ""}" data-slug="${esc(slug)}" title="${esc(label)}">
      <span class="ini">${ini}</span>${esc(label)}</button>`;
  const w = world();
  $("#dockBrands").innerHTML = `<div class="world-switch" role="group" aria-label="Mondo">
      <button class="${isEcom() ? "" : "on"}" data-world="digitale" title="Prodotti digitali (Alt+D)">Digitale</button>
      <button class="${isEcom() ? "on" : ""}" data-world="ecommerce" title="E-commerce: store, ordini, spedizioni (Alt+E)">E-com</button></div>` +
    chip(w.hub, w.hub_nome || "Hub", "◎") + worldBrands().map(b => chip(b.slug, b.nome, esc(initials(b.nome)))).join("") +
    `<button class="dock-btn brand-chip add" id="btnNewBrand" title="${isEcom() ? "Nuovo store" : "Nuovo brand"}">+ ${isEcom() ? "Store" : "Brand"}</button>`;
  $$("#dockBrands [data-world]").forEach(b => b.onclick = () => switchWorld(b.dataset.world));
  $$("#dockBrands [data-slug]").forEach(b => b.onclick = () => selectBrand(b.dataset.slug));
  $("#btnNewBrand").onclick = newBrand;
}

function renderWorldDock() {
  const ecom = isEcom();
  $$(".ecom-only").forEach(el => el.classList.toggle("hidden", !ecom));
}

async function switchWorld(mid) {
  if ((S.st?.mondo || "digitale") === mid) return;
  try {
    const r = await api("/api/mondo", { json: { mondo: mid } });
    S.brand = r.brand_attivo || (mid === "ecommerce" ? "hub-ecom" : "hub");
    S.docActive = null; S.showStream = false;
    if (typeof closeAllSpaces === "function") closeAllSpaces();
    await loadThread(); await refresh();
    if (typeof blip === "function") blip("ok");
    toast(mid === "ecommerce" ? "Modalità e-commerce: store, ordini, spedizioni e KPI dello shop" : "Modalità prodotti digitali");
  } catch (e) { toast(e.message, "warn"); }
}

function renderMode() {
  const auto = S.st.cervello.modalita === "autonomo";
  $("#btnMode").textContent = auto ? "Autonomo" : "Guidato";
  $("#btnMode").classList.toggle("auto", auto);
  $("#btnMode").title = auto ? "Autonomo: può anche eseguire programmi sul PC. Clicca per tornare a Guidato."
                             : "Guidato: lavora sui file e cerca sul web, per i programmi chiede il tuo ok. Clicca per Autonomo.";
}

// ------------------------------------------------------------------ obiettivo principale (il numero grande)
function directiveData() {
  const d = S.ov; if (!d) return null;
  const m = d.metriche || { disponibili: false, ultimi7: {} };
  if (d.tipo === "brand") {
    const b = d.brand, goal = b.obiettivo;
    if (goal && goal.metrica) {
      const val = m.ultimi7?.[goal.metrica] ?? 0;
      return { lbl: goal.etichetta || METRIC_LABEL[goal.metrica] || goal.metrica, num: val, unit: EURO_KEYS.has(goal.metrica) ? "€" : "", target: goal.target,
               foot: [["obiettivo", fmtNum(goal.target)], ["ultimi", "7 giorni"], ["percorso", b.progresso + "%"]] };
    }
    if (m.disponibili) {
      const main = world().principale || "vendite";
      const k = m.ultimi7[main] != null ? main : Object.keys(m.ultimi7)[0];
      return { lbl: `${METRIC_LABEL[k] || k}, ultimi 7 giorni`, num: m.ultimi7[k], unit: EURO_KEYS.has(k) ? "€" : "", foot: [["percorso", b.progresso + "%"], ["fase", (b.fasi.findIndex(f => f.id === b.fase_corrente) + 1) + " di " + b.fasi.length]] };
    }
    const cur = b.fasi.find(f => f.id === b.fase_corrente);
    return { lbl: `Percorso, ${cur ? cur.nome.toLowerCase() : ""}`, num: b.progresso, unit: "%", target: 100,
             foot: [["fase", (b.fasi.indexOf(cur) + 1) + " di " + b.fasi.length], ["da fare", (d.task || []).filter(t => !t.fatto).length], ["documenti", d.recenti.length ? "in archivio" : "nessuno"]] };
  }
  if (isEcom()) {
    if (m.disponibili && m.ultimi7.ordini != null) {
      const roas = m.ultimi7.spesa_ads ? (m.ultimi7.ricavi || 0) / m.ultimi7.spesa_ads : null;
      return { lbl: "Ordini di tutti gli store, ultimi 7 giorni", num: m.ultimi7.ordini, unit: "",
               foot: [["store", d.brands.length], ["ricavi", fmtNum(m.ultimi7.ricavi) + " €"], ["roas", roas ? roas.toFixed(2).replace(".", ",") + "×" : "—"]] };
    }
    return { lbl: "Store in costruzione", num: d.brands.length, unit: "",
             foot: [["da spedire", d.spedizioni?.da_evadere ?? 0], ["oggi", new Date().toLocaleDateString("it-IT", { day: "numeric", month: "long" })]] };
  }
  if (m.disponibili && m.ultimi7.vendite != null) {
    return { lbl: "Vendite di tutti i brand, ultimi 7 giorni", num: m.ultimi7.vendite, unit: "",
             foot: [["brand", d.brands.length], ["ricavi", fmtNum(m.ultimi7.ricavi) + " €"], ["iscritti", fmtNum(m.ultimi7.iscritti)]] };
  }
  return { lbl: "Brand in costruzione", num: d.brands.length, unit: "", foot: [["da fare", (S.st.task || []).filter(t => !t.fatto).length], ["oggi", new Date().toLocaleDateString("it-IT", { day: "numeric", month: "long" })]] };
}

function renderDirective() {
  const el = $("#directive"), x = directiveData();
  if (!x) { el.innerHTML = ""; return; }
  const pct = x.target ? Math.min(100, Math.round((x.num || 0) / x.target * 100)) : null;
  const b = brandInfo(), st = S.st;
  const ideas = b ? (isEcom() ? [
    ["Riprendi da dove eravamo", "Dove siamo arrivati con questo store? Riassumi e dimmi il prossimo passo."],
    ["Cosa blocca le vendite?", "Guarda KPI, sito, ads e spedizioni di questo store e dimmi cosa blocca le vendite, in ordine di priorità."],
  ] : [
    ["Riprendi da dove eravamo", "Dove siamo arrivati con questo brand? Riassumi e dimmi il prossimo passo."],
    ["Cosa manca per vendere?", "Cosa manca a questo brand per iniziare a vendere? Elenca in ordine di priorità."],
  ]) : isEcom() ? [
    [worldBrands().length ? "Crea un nuovo store" : "Crea il primo store", null],
    ["Trovami 10 prodotti", "Usa la skill ecom-prodotto e trovami 10 prodotti vincenti da vendere in Italia adesso, con conti e punteggio."],
    ["Come lavoriamo sull'e-commerce?", "Spiegami in breve come mi aiuti con l'e-commerce: prodotto, fornitori, sito, ads, spedizioni, KPI."],
  ] : [
    [worldBrands().length ? "Crea un nuovo brand" : "Crea il primo brand", null],
    ["Proponimi 10 nicchie", "Proponimi 10 nicchie per prodotti digitali in Italia adatte a me, poi valutiamo le migliori."],
    ["Come lavoriamo insieme?", "Spiegami in breve cosa sai fare e come lavoriamo insieme, passo per passo."],
  ];
  el.innerHTML = `<div class="lbl"><b>obiettivo principale</b>  ${esc(x.lbl.toLowerCase())}</div>
    <div class="num">${x.num == null ? "—" : `<span class="count" data-key="dir-${S.brand}" data-v="${x.num}">${esc(fmtNum(x.num))}</span>`}${x.unit ? `<small>${esc(x.unit)}</small>` : ""}</div>
    ${pct != null ? `<div class="bar"><span style="width:${Math.max(pct, 1)}%"></span></div>` : `<div class="bar"><span style="width:100%;opacity:.25"></span></div>`}
    <div class="foot">${x.foot.map(([k, v]) => `<span>${esc(k)} <b>${esc(v)}</b></span>`).join("")}</div>
    ${b && !b.obiettivo ? `<button class="tiny goal-set" data-act="obiettivo">Imposta l'obiettivo ${isEcom() ? "dello store" : "del brand"}</button>` : ""}
    ${S.hasMsgs ? "" : `<div class="starters">${ideas.map(([l, p]) => `<button class="starter" data-p="${esc(p || "")}">${esc(l)}</button>`).join("")}</div>`}`;
  $$(".starter", el).forEach(c => c.onclick = () => c.dataset.p ? send(c.dataset.p) : newBrand());
  const gs = $(".goal-set", el); if (gs) gs.onclick = openGoal;
  if (typeof countUp === "function") countUp(el);
}

// ------------------------------------------------------------------ pannelli
async function loadOverview() {
  try { S.ov = await api(`/api/panoramica?brand=${encodeURIComponent(S.brand)}`); } catch { S.ov = null; }
  renderLeft(); renderRight(); renderDirective();
}

function sparkPath(vals, w = 260, h = 26) {
  const max = Math.max(...vals, 1);
  const pts = vals.map((v, i) => [i * (w / Math.max(1, vals.length - 1)), h - 2 - (v / max) * (h - 5)]);
  const l = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="${l} L ${w} ${h} L 0 ${h} Z"/><path class="l" d="${l}"/></svg>`;
}

function ghostSpark(w = 260, h = 26) {
  return `<svg class="ghost" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="l" d="M0 ${h - 6} C ${w * .3} ${h - 7}, ${w * .5} ${h * .5}, ${w * .7} ${h * .45} S ${w * .95} ${h * .2}, ${w} ${h * .22}"/></svg>`;
}

function vitalsBlock() {
  const d = S.ov, m = d?.metriche || { disponibili: false, ultimi7: {}, precedenti7: {}, serie: [], colonne: [] };
  const rows = (world().vitali || ["vendite", "ricavi", "iscritti", "reach"]).map(k => {
    const has = m.disponibili && (m.ultimi7[k] != null || (m.colonne || []).includes(k));
    if (!has) {
      return `<div class="vital ghost"><div class="top"><span class="k">${esc((METRIC_LABEL[k] || k).toLowerCase())}</span><span class="d">in attesa di dati</span></div>
        <div class="v">—</div>${ghostSpark()}</div>`;
    }
    const now = m.ultimi7[k] ?? 0, prev = m.precedenti7[k];
    let delta = "", cls = "";
    if (prev) { const p = Math.round((now - prev) / prev * 100); const good = k === "spesa_ads" ? -p : p; delta = `${p > 0 ? "▲" : p < 0 ? "▼" : "■"} ${Math.abs(p)}% / sett`; cls = good > 0 ? "up" : good < 0 ? "down" : ""; }
    return `<div class="vital"><div class="top"><span class="k">${esc((METRIC_LABEL[k] || k).toLowerCase())}</span><span class="d ${cls}">${delta}</span></div>
      <div class="v"><span class="count" data-key="v-${S.brand}-${k}" data-v="${now}">${fmtNum(now)}</span>${EURO_KEYS.has(k) ? "<small>€</small>" : ""}</div>${sparkPath(m.serie.map(p => p[k] || 0))}</div>`;
  }).join("");
  const none = !m.disponibili;
  return `<section><h2>parametri vitali <span>${none ? "in attesa" : "7 giorni"}</span></h2>${rows}
    <div class="vital-acts"><button class="tiny" data-act="numeri">Registra i numeri</button><button class="tiny" data-act="cruscotto">Apri il cruscotto</button></div></section>`;
}

function tasksBlock() {
  const all = S.st.task || [];
  const mine = all.filter(t => t.brand === S.brand).sort((a, b) => a.fatto - b.fatto);
  const own = new Set(worldBrands().map(b => b.slug));
  const others = isHub(S.brand) ? all.filter(t => t.brand !== S.brand && own.has(t.brand) && !t.fatto) : [];
  const list = mine.concat(others).slice(0, 8);
  return `<section><h2>direttive <span>${list.filter(t => !t.fatto).length} aperte</span></h2>
    <form class="task-add" id="taskForm"><input id="taskInput" placeholder="Aggiungi una direttiva" aria-label="Nuova attività"></form>
    <ul class="tasks">${list.length ? list.map(t => `<li class="${t.fatto ? "done" : ""}" data-brand="${esc(t.brand)}" data-id="${esc(t.id)}">
      <input type="checkbox" ${t.fatto ? "checked" : ""} aria-label="Fatto"><span class="t">${esc(t.testo)}${t.brand !== S.brand ? `<span class="who">${esc(brandName(t.brand))}</span>` : ""}</span>
      <button class="x" aria-label="Elimina">✕</button></li>`).join("") : `<li class="empty">Niente in sospeso.</li>`}</ul></section>`;
}

function docsBlock() {
  const d = S.ov;
  if (!d || d.tipo !== "brand") return "";
  return `<section><h2>documenti <span>recenti</span></h2>${d.recenti.length
    ? `<ul class="list-plain docs-mini">${d.recenti.slice(0, 5).map(f => `<li><button data-doc="${esc(f.percorso)}">${esc(f.nome)}</button><span class="meta">${esc(f.cartella === "." ? "" : f.cartella.split("/")[0])}</span></li>`).join("")}</ul>`
    : `<p class="muted">L'archivio è vuoto: si riempie lavorando sulle fasi.</p>`}</section>`;
}

function bindTasks(root) {
  const f = $("#taskForm", root); if (!f) return;
  f.onsubmit = async e => {
    e.preventDefault();
    const testo = $("#taskInput", root).value.trim(); if (!testo) return;
    await api("/api/task", { json: { brand: S.brand, testo } }); refresh();
  };
  $$(".tasks li[data-id]", root).forEach(el => {
    $("input", el).onchange = e => api(`/api/task/${el.dataset.brand}/${el.dataset.id}`, { method: "PATCH", json: { fatto: e.target.checked } }).then(refresh);
    $(".x", el).onclick = () => api(`/api/task/${el.dataset.brand}/${el.dataset.id}`, { method: "DELETE" }).then(refresh);
  });
}

function scoreBlock() {
  const d = S.ov; if (!d) return "";
  const k = d.kpi, c = d.crm;
  const cnt = k?.conteggio || {};
  const pills = [["▲", "eccellente"], ["●", "buono"], ["◐", "attenzione"], ["✕", "critico"]]
    .map(([sym, id]) => `<span class="kp ${id}" title="${id}">${sym} ${cnt[id] || 0}</span>`).join("");
  const crmLine = c ? `<div class="mini-row"><span>CRM</span><b>${fmtNum(c.contatti)}</b><small>contatti · ${fmtNum(c.clienti)} clienti${c.scaduti ? ` · <em>${c.scaduti} follow-up scaduti</em>` : ""}</small></div>` : "";
  return `<section class="score-block"><h2>salute <span>kpi 7 giorni</span></h2>
    <button class="score-card ${k?.punteggio == null ? "wait" : ""}" data-act="kpi" title="Apri i KPI">
      <span class="sym">${esc(k?.simbolo || "○")}</span>
      <span class="sc"><b>${k?.punteggio == null ? "—" : k.punteggio}</b><small>/100</small></span>
      <span class="vt">${esc(k?.voto || "In attesa di dati")}${k?.collo ? `<small>collo: ${esc(k.collo)}</small>` : ""}</span>
    </button><div class="kpills">${pills}</div>${crmLine}
    <div class="vital-acts"><button class="tiny" data-act="kpi">KPI</button><button class="tiny" data-act="crm">CRM</button>${isEcom() ? `<button class="tiny" data-act="spedizioni">Spedizioni</button>` : ""}</div></section>`;
}

function renderLeft() {
  const el = $("#hudLeft");
  el.innerHTML = vitalsBlock() + scoreBlock() + tasksBlock() + docsBlock();
  bindTasks(el); bindActions(el);
  if (typeof countUp === "function") countUp(el);
}

// Command deck: le skill a portata di clic
const DECK_BRAND = [
  ["Nicchia", "nicchia"], ["Ricerca", "ricerca"], ["Prodotto", "prodotto"], ["Offerta", "offerta"], ["Funnel", "funnel"],
  ["Account", "account"], ["Contenuti", "contenuti"], ["Lancio", "lancio"], ["Analisi", "crescita"],
];
const DECK_EXTRA = [
  ["Contenuti di oggi", "Usa la skill contenuti e prepara il pacchetto di contenuti di oggi."],
  ["Registra numeri", "Voglio registrare i numeri di questa settimana. Dimmi esattamente quali dati prendere da Instagram e dagli altri strumenti, poi li salvi in 09-crescita/metriche.csv."],
  ["Report settimana", "Usa la skill crescita e fammi il report della settimana: numeri, collo di bottiglia, cosa ha funzionato, esperimenti."],
  ["Backup GitHub", "Usa la skill integrazioni e fai il backup su GitHub di tutto il lavoro (commit e push), controllando prima che non ci siano segreti."],
];
const DECK_EXTRA_ECOM = [
  ["Ordini di oggi", "Usa la skill ecom-spedizioni: controlla gli ordini di questo store, quelli fermi o in ritardo, e prepara i messaggi per fornitore e clienti."],
  ["Report ads", "Usa la skill ecom-ads: analizza le campagne con i numeri che hai e dimmi cosa scalare, cosa spegnere e cosa testare."],
  ["Audit del sito", "Usa la skill ecom-sito e fai l'audit dello store: checklist, voto per sezione e le 5 correzioni con più impatto sulla conversione."],
  ["Report settimana", "Usa la skill ecom-crescita e fammi il report della settimana: profitto, KPI fuori range, collo di bottiglia, decisioni."],
];
const DECK_HUB_ECOM = [
  ["Brief di oggi", "__brief"], ["Nuovo store", "__new"],
  ["10 prodotti", "Usa la skill ecom-prodotto e trovami 10 prodotti vincenti da vendere in Italia adesso, con conti e punteggio."],
  ["Report di tutti", "Fammi un report di tutti gli store: ordini, profitto, ROAS, spedizioni in ritardo, priorità della settimana."],
  ["Spedizioni", "Usa la skill ecom-spedizioni su tutti gli store: ordini fermi, in ritardo e problemi, con le azioni da fare oggi."],
  ["Backup GitHub", "Usa la skill integrazioni e fai il backup su GitHub di tutto il lavoro (commit e push), controllando prima che non ci siano segreti."],
];
const DECK_HUB = [
  ["Brief di oggi", "__brief"], ["Nuovo brand", "__new"], ["10 nicchie", "Proponimi 10 nicchie per prodotti digitali in Italia adatte a me, poi valutiamo le migliori."],
  ["Report di tutti", "Fammi un report di tutti i brand: a che punto è ciascuno, numeri, priorità della settimana."],
  ["Idee prodotto", "Proponimi 5 idee di prodotti digitali o upsell per i brand che ho, basandoti su ricerche e domande dei clienti."],
  ["Backup GitHub", "Usa la skill integrazioni e fai il backup su GitHub di tutto il lavoro (commit e push), controllando prima che non ci siano segreti."],
];

function renderRight() {
  const el = $("#hudRight"), d = S.ov, b = brandInfo();
  let deck;
  if (b) {
    const short = { crescita: "Analisi", spedizioni: "Spedizioni", assistenza: "Assistenza", fornitori: "Fornitori" };
    deck = b.fasi.map(f => {
      const l = short[f.id] || (DECK_BRAND.find(x => x[1] === f.id) || [f.nome.split(/[ &]/)[0]])[0];
      return `<button class="deck-btn ${f.stato === "fatto" ? "done" : f.stato === "in_corso" ? "" : "todo"}" data-phase="${esc(f.id)}" title="${esc(f.nome)}">${esc(l)}</button>`;
    }).join("") + (b.tipo === "ecommerce" ? DECK_EXTRA_ECOM : DECK_EXTRA).map(([l, p]) => `<button class="deck-btn" data-prompt="${esc(p)}">${esc(l)}</button>`).join("");
  } else {
    deck = (isEcom() ? DECK_HUB_ECOM : DECK_HUB).map(([l, p]) => `<button class="deck-btn" data-prompt="${esc(p)}">${esc(l)}</button>`).join("");
  }
  let today = "";
  if (d?.tipo === "brand" && d.mondo === "ecommerce") {
    const sp = d.spedizioni || {};
    const row = (k, v, cls = "") => `<div class="mini-row ${cls}"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;
    today = `<section><h2>spedizioni <span>${esc(d.oggi.split("-").reverse().slice(0, 2).join("/"))}</span></h2>
      ${sp.totale ? row("Da evadere", sp.da_evadere || 0, sp.fermi ? "warn" : "") + row("In viaggio", sp.spediti || 0) + row("In ritardo", sp.in_ritardo || 0, sp.in_ritardo ? "warn" : "")
        + row("Problemi", sp.problemi || 0, sp.problemi ? "warn" : "") + row("Consegna media", sp.tempo_medio != null ? sp.tempo_medio + " gg" : "—")
        : `<p class="muted">Nessun ordine registrato: aggiungili o importa il CSV di Shopify.</p>`}
      <div class="vital-acts"><button class="tiny" data-act="spedizioni">Apri le spedizioni</button><button class="tiny" data-act="sito">Sito</button></div></section>`;
    const dec = d.decisioni.length ? `<ul class="list-plain">${d.decisioni.slice(0, 3).map(x => `<li>${esc(x.decisione)}<span class="meta">${esc(x.data)}</span></li>`).join("")}</ul>` : `<p class="muted">Ancora nessuna decisione registrata.</p>`;
    today += `<section><h2>decisioni</h2>${dec}</section>`;
  } else if (d?.tipo === "brand") {
    today = d.contenuti_oggi.length
      ? `<ul class="list-plain">${d.contenuti_oggi.map(f => `<li><button data-doc="brands/${esc(d.brand.slug)}/07-contenuti/${esc(d.oggi)}/${esc(f)}">${esc(f)}</button></li>`).join("")}</ul>`
      : `<p class="muted">${["contenuti", "lancio", "crescita"].includes(d.brand.fase_corrente) ? "Il pacchetto di oggi non c'è ancora." : "I contenuti giornalieri partono dalla fase 7."}</p>`;
    const dec = d.decisioni.length ? `<ul class="list-plain">${d.decisioni.slice(0, 3).map(x => `<li>${esc(x.decisione)}<span class="meta">${esc(x.data)}</span></li>`).join("")}</ul>` : `<p class="muted">Ancora nessuna decisione registrata.</p>`;
    today = `<section><h2>oggi <span>${esc(d.oggi.split("-").reverse().slice(0, 2).join("/"))}</span></h2>${today}</section><section><h2>decisioni</h2>${dec}</section>`;
  } else if (d) {
    today = `<section><h2>piano di oggi</h2>${d.brief_oggi ? `<div class="md brief-md">${md(stripVoice(d.brief_oggi))}</div>` : `<p class="muted">Non ancora pronto: premi Brief di oggi.</p>`}</section>
      ${isEcom() && d.spedizioni?.totale ? `<section><h2>spedizioni <span>tutti gli store</span></h2><div class="mini-row ${d.spedizioni.fermi ? "warn" : ""}"><span>Da evadere</span><b>${d.spedizioni.da_evadere}</b></div><div class="mini-row ${d.spedizioni.in_ritardo ? "warn" : ""}"><span>In ritardo</span><b>${d.spedizioni.in_ritardo}</b></div></section>` : ""}
      <section><h2>${isEcom() ? "store" : "brand"} <span>${d.brands.length}</span></h2>${d.brands.length ? `<div class="modules">${d.brands.map(x => {
        const cur = x.fasi.find(f => f.id === x.fase_corrente);
        return `<button class="module" data-slug="${esc(x.slug)}"><b>${esc(x.nome)}</b><span class="pct">${x.progresso}%</span>
          <span class="meter"><span style="width:${Math.max(x.progresso, 2)}%"></span></span><small>${esc(cur ? cur.nome : "")}</small></button>`;
      }).join("")}</div>` : `<p class="muted">Nessun ${isEcom() ? "store" : "brand"}: crealo dal dock o dal command deck.</p>`}</section>`;
  }
  el.innerHTML = `<section><h2>command deck <span>${b ? (b.tipo === "ecommerce" ? "skill dello store" : "skill del brand") : esc((world().hub_nome || "hub").toLowerCase())}</span></h2><div class="deck-grid">${deck}</div>
    ${b ? `<div class="deck-note">Pallino pieno: fase in corso. Verde: fatta. Vuoto: da fare.</div>` : ""}</section>${today}`;
  bindActions(el);
}

function bindActions(root) {
  $$("[data-slug]", root).forEach(b => b.onclick = () => selectBrand(b.dataset.slug));
  $$("[data-phase]", root).forEach(b => b.onclick = () => workOnPhase(b.dataset.phase));
  $$("[data-doc]", root).forEach(b => b.onclick = () => openArchive(b.dataset.doc));
  $$("[data-act]", root).forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === "numeri") openNumbers(); else if (a === "cruscotto") openDashboard(); else if (a === "obiettivo") openGoal();
    else if (a === "kpi") openKpi(); else if (a === "crm") openCrm(); else if (a === "spedizioni") openShipments(); else if (a === "sito") openSite();
  });
  $$("[data-prompt]", root).forEach(b => b.onclick = () => {
    const p = b.dataset.prompt;
    if (p === "__brief") brief(); else if (p === "__new") newBrand(); else send(p);
  });
}

function workOnPhase(id) {
  const b = brandInfo(); if (!b) return;
  const f = b.fasi.find(x => x.id === id);
  send(`Lavoriamo sulla fase "${f.nome}". Usa la skill "${f.skill || f.id}", guarda cosa è già stato fatto nella cartella ${b.tipo === "ecommerce" ? "dello store" : "del brand"} e dimmi da dove ripartiamo.`);
}

// ------------------------------------------------------------------ sfera, voce, audio
function presenceState() {
  if (S.st && !S.st.cervello.pronto) return "off";
  if (Rec.mr) return "recording";
  if (S.speaking) return "speaking";
  const vs = S.st?.voce?.stato?.stato;
  if (vs === "comando" || vs === "trascrivo") return "listening";
  if (S.live[S.brand]) return "working";
  return "";
}
function renderPresence() {
  const st = presenceState();
  if (S.sphere) S.sphere.setState(st);
  $("#btnMic").classList.toggle("rec", st === "recording");
}

function renderListenLine() {
  const v = S.st?.voce; if (!v) return;
  const vs = v.stato?.stato;
  let txt;
  if (Rec.mr) txt = "Ti ascolto. Clicca di nuovo o rilascia Ctrl+Spazio quando hai finito.";
  else if (vs === "comando" || vs === "trascrivo") txt = v.stato.messaggio;
  else if (S.live[S.brand]) txt = S.live[S.brand].tools.length ? S.live[S.brand].tools[S.live[S.brand].tools.length - 1].detail : "Neo sta lavorando";
  else if (v.attivazione_accesa) txt = `Dì «${v.parole[0]}», tocca la sfera o tieni premuto Ctrl+Spazio`;
  else txt = "Tocca la sfera o tieni premuto Ctrl+Spazio per parlare";
  $("#listenLine").textContent = txt;
}

// livello audio in tempo reale (tua voce o sua voce) per far pulsare la sfera
function audioCtx() {
  if (!S.audio) {
    try { S.audio = { ctx: new (window.AudioContext || window.webkitAudioContext)() }; } catch { S.audio = { ctx: null }; }
  }
  if (S.audio.ctx?.state === "suspended") S.audio.ctx.resume();
  return S.audio.ctx;
}
function meter(analyser) {
  const buf = new Uint8Array(analyser.fftSize);
  const tick = () => {
    if (!analyser._on) { S.sphere?.setLevel(0); return; }
    analyser.getByteTimeDomainData(buf);
    let sum = 0; for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
    S.sphere?.setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
    requestAnimationFrame(tick);
  };
  analyser._on = true; tick();
}
function playerAnalyser() {
  const ctx = audioCtx(); if (!ctx) return null;
  if (!S.audio.player) {
    try {
      const src = ctx.createMediaElementSource($("#player"));
      const an = ctx.createAnalyser(); an.fftSize = 512;
      src.connect(an); an.connect(ctx.destination);
      S.audio.player = an;
    } catch { return null; }
  }
  return S.audio.player;
}

async function speak(text) {
  text = stripVoice(text);
  if (!text) return;
  stopSpeaking();
  S.speaking = true; renderPresence();
  api("/api/voce", { json: { azione: "parlo" } }).catch(() => {});
  let fake = null;
  const done = () => {
    S.speaking = false; if (S.audio?.player) S.audio.player._on = false; clearInterval(fake); S.sphere?.setLevel(0);
    renderPresence(); api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {});
  };
  try {
    const res = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ testo: text }) });
    if (res.status === 200) {
      const p = $("#player");
      p.src = URL.createObjectURL(await res.blob());
      p.onended = done; p.onerror = done;
      const an = playerAnalyser();
      await p.play();
      if (an) meter(an); else fake = setInterval(() => S.sphere?.setLevel(0.3 + Math.random() * 0.5), 120);
      return;
    }
  } catch { /* voce del browser come riserva */ }
  if ("speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance(text.slice(0, 900));
    u.lang = "it-IT";
    const it = speechSynthesis.getVoices().find(v => v.lang?.startsWith("it"));
    if (it) u.voice = it;
    u.onend = done; u.onerror = done;
    fake = setInterval(() => S.sphere?.setLevel(0.25 + Math.random() * 0.5), 120);
    speechSynthesis.speak(u);
  } else done();
}

function stopSpeaking() {
  const p = $("#player");
  if (!p.paused) { p.pause(); p.currentTime = 0; }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (S.speaking) { S.speaking = false; renderPresence(); api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {}); }
}

const Rec = { mr: null, chunks: [], stream: null, an: null };

async function startRec() {
  if (Rec.mr) return;
  stopSpeaking();
  try { Rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } }); }
  catch { toast("Il browser non ha accesso al microfono: consentilo dall'icona nella barra degli indirizzi.", "warn"); return; }
  Rec.chunks = [];
  const type = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
  Rec.mr = new MediaRecorder(Rec.stream, type ? { mimeType: type } : undefined);
  Rec.mr.ondataavailable = e => e.data.size && Rec.chunks.push(e.data);
  Rec.mr.onstop = onRecStop;
  Rec.mr.start();
  const ctx = audioCtx();
  if (ctx) { try { Rec.an = ctx.createAnalyser(); Rec.an.fftSize = 512; ctx.createMediaStreamSource(Rec.stream).connect(Rec.an); meter(Rec.an); } catch { Rec.an = null; } }
  api("/api/voce", { json: { azione: "parlo" } }).catch(() => {});
  renderPresence(); renderListenLine();
}

function stopRec() {
  if (!Rec.mr) return;
  Rec.mr.stop();
  Rec.stream.getTracks().forEach(t => t.stop());
  if (Rec.an) Rec.an._on = false;
}

async function onRecStop() {
  const blob = new Blob(Rec.chunks, { type: Rec.mr.mimeType || "audio/webm" });
  Rec.mr = null;
  api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {});
  renderPresence();
  if (blob.size < 2000) { renderListenLine(); return; }
  $("#listenLine").textContent = "Trascrivo";
  try {
    const r = await api("/api/stt", { method: "POST", body: blob, headers: { "Content-Type": blob.type } });
    const text = (r.testo || "").trim();
    if (text) await send(text, { via: "voce" }); else toast("Non ho sentito niente. Riprova parlando più vicino al microfono.");
  } catch (e) { toast(e.message, "warn"); }
  renderListenLine();
}

// ------------------------------------------------------------------ conversazione
async function selectBrand(slug) {
  S.brand = slug;
  S.docActive = null;
  S.showStream = false;
  await api("/api/brand-attivo", { json: { brand: slug } }).catch(() => {});
  await loadThread();
  await refresh();
}

function renderStreamVisibility() {
  const show = S.showStream || !!S.live[S.brand];
  $("#core").classList.toggle("talking", show);
  $("#stream").classList.toggle("hidden", !show);
  $("#streamHead").classList.toggle("hidden", !show);
  $("#streamTitle").textContent = `conversazione, ${brandName(S.brand).toLowerCase()}`;
  $("#btnStream").textContent = show ? "Plancia" : "Conversazione";
  if (show) { const box = $("#stream"); box.scrollTop = box.scrollHeight; }
}

async function loadThread() {
  const data = await api(`/api/cronologia?brand=${encodeURIComponent(S.brand)}`);
  const box = $("#stream");
  box.innerHTML = "";
  S.hasMsgs = data.messaggi.length > 0;
  data.messaggi.forEach(m => addMsg(m.ruolo, m.testo, m));
  if (!data.messaggi.length) box.innerHTML = `<div class="msg sys">Nessun messaggio con ${esc(brandName(S.brand))}. Parla o scrivi qui sotto.</div>`;
  const live = S.live[S.brand];
  if (live) { live.el = addMsg("assistente", "", { live: true }); paintLive(live); }
  updateComposer();
}

function addMsg(role, text, meta = {}) {
  S.hasMsgs = true;
  $("#stream .msg.sys:only-child")?.remove();
  const el = document.createElement("div");
  if (role === "utente") {
    el.className = "msg me";
    el.innerHTML = (meta.via === "voce" ? `<div class="via">detto a voce</div>` : "") + `<div class="bubble md">${md(text)}</div>`;
  } else if (role === "sistema") {
    el.className = "msg sys"; el.textContent = text;
  } else {
    el.className = "msg neo";
    el.innerHTML = `<div class="slot-work"></div><div class="md body">${meta.live ? '<span class="dots"><span></span><span></span><span></span></span>' : md(stripVoice(text))}</div>`;
    if (meta.errore) el.insertAdjacentHTML("beforeend", `<div class="err">${esc(meta.errore)}</div>`);
    if (meta.bloccati?.length) appendAsk(el, meta.bloccati, false);
    if (meta.voce) appendSaid(el, meta.voce);
  }
  $("#stream").appendChild(el);
  $("#stream").scrollTop = $("#stream").scrollHeight;
  return el;
}

function workHTML(tools, running) {
  if (!tools.length) return "";
  if (running) return `<div class="now">${esc(tools[tools.length - 1].detail)}</div>`;
  return `<details class="work"><summary>Cosa ho fatto, ${tools.length} ${tools.length === 1 ? "passo" : "passi"}</summary>
    <ol>${tools.map(t => `<li>${esc(t.detail)}</li>`).join("")}</ol></details>`;
}

function appendSaid(c, voice) {
  const b = document.createElement("button");
  b.className = "said"; b.title = "Riascolta";
  b.textContent = "Riascolta: " + voice;
  b.onclick = () => speak(voice);
  c.appendChild(b);
}

function appendAsk(c, denied, actionable) {
  const d = document.createElement("div");
  d.className = "ask";
  d.innerHTML = `<strong>Mi serve il tuo ok.</strong> In modalità Guidata non eseguo programmi, quindi mi sono fermato prima di:
    <ul>${denied.map(x => `<li>${esc(x.dettaglio || x.tool)}</li>`).join("")}</ul>` +
    (actionable ? `<button class="cmd-btn small">Consenti e continua</button>` : "");
  const btn = $("button", d);
  if (btn) btn.onclick = () => { btn.disabled = true; send("Ti do il permesso: procedi con le operazioni che erano state bloccate.", { modalita: "autonomo" }); };
  c.appendChild(d);
}

function paintLive(live) {
  if (!live.el) return;
  $(".slot-work", live.el).innerHTML = workHTML(live.tools, true);
  const text = stripVoice(live.text);
  $(".body", live.el).innerHTML = text ? md(text) : '<span class="dots"><span></span><span></span><span></span></span>';
  const box = $("#stream");
  if (box.scrollHeight - box.scrollTop - box.clientHeight < 220) box.scrollTop = box.scrollHeight;
}

async function send(text, extra = {}) {
  text = (text || "").trim();
  if (!text) return;
  S.lastVia[S.brand] = extra.via || "testo";
  S.showStream = true; renderStreamVisibility();
  try {
    await api("/api/chat", { json: { testo: text, brand: S.brand, via: extra.via || "testo", ...extra } });
    $("#input").value = ""; autosize();
  } catch (e) { toast(e.message, "warn"); }
}

function updateComposer() {
  const running = !!S.live[S.brand];
  $("#btnStop").classList.toggle("hidden", !running);
  $("#btnSend").disabled = running;
  renderPresence(); renderListenLine(); renderStreamVisibility();
}

// ------------------------------------------------------------------ reparto Rete
const NET_TYPES = [
  ["reparto", "Reparti"], ["skill", "Skill"], ["agente", "Agenti"], ["strumento", "Strumenti"], ["api", "API"], ["mcp", "MCP"],
  ["voce", "Voce"], ["memoria", "Memoria"], ["routine", "Routine"], ["brand", "Brand"], ["documento", "Documenti"],
];
const NET_KIND = { core: "nucleo", reparto: "reparto", skill: "skill", agente: "agente", strumento: "strumento", api: "API esterna", mcp: "server MCP", voce: "voce", memoria: "memoria", routine: "routine", brand: "brand", documento: "documento" };

async function openNetwork() {
  $("#network").classList.remove("hidden");
  if (!S.net) {
    S.net = new NeoNetwork($("#netCanvas"), { onSelect: showNodeInfo });
    S.net.hidden = S.netHidden;
  }
  try { S.netData = await api("/api/rete"); } catch (e) { toast(e.message, "warn"); return; }
  S.net.setData(S.netData);
  S.net.start();
  const r = S.netData.riepilogo;
  $("#netSummary").textContent = `${r.nodi} nodi, ${r.attivi} attivi, ${r.da_attivare} da attivare, ${r.collegamenti} collegamenti`;
  const present = new Set(S.netData.nodi.map(n => n.tipo));
  $("#netFilters").innerHTML = NET_TYPES.filter(([t]) => present.has(t)).map(([t, l]) =>
    `<button data-t="${t}" class="${S.netHidden.has(t) ? "off" : ""}">${l} ${S.netData.nodi.filter(n => n.tipo === t).length}</button>`).join("");
  $$("#netFilters button").forEach(b => b.onclick = () => {
    const t = b.dataset.t;
    S.netHidden.has(t) ? S.netHidden.delete(t) : S.netHidden.add(t);
    b.classList.toggle("off", S.netHidden.has(t)); S.net.alpha = 0.8;
  });
  $("#netLegend").innerHTML = `<span><i style="background:var(--accent);box-shadow:var(--glow)"></i>nucleo, skill, agenti, brand</span>
    <span><i style="background:#b4c8e6"></i>strumenti, API, MCP, voce</span><span><i style="background:#eceef4"></i>reparti</span>
    <span><i style="border:1px dashed #9095a1"></i>da attivare</span><span>trascina per ruotare, rotella per lo zoom, clicca un nodo</span>`;
}

function closeNetwork() { $("#network").classList.add("hidden"); S.net?.stop(); $("#netInfo").classList.add("hidden"); if (S.net) S.net.selected = null; }

function showNodeInfo(n) {
  const box = $("#netInfo");
  if (!n) { box.classList.add("hidden"); return; }
  const links = S.netData.archi.filter(([a, b]) => a === n.id || b === n.id).map(([a, b]) => a === n.id ? b : a)
    .map(id => S.netData.nodi.find(x => x.id === id)).filter(Boolean);
  const acts = [];
  if (n.tipo === "documento" && n.percorso) acts.push(`<button class="cmd-btn small" data-open="${esc(n.percorso)}">Apri il documento</button>`);
  if (n.tipo === "skill" && n.id.startsWith("skill:")) acts.push(`<button class="cmd-btn small" data-ask="Usa la skill ${esc(n.label)} sul brand attivo e dimmi da dove partiamo.">Usa questa skill</button>`);
  if (n.tipo === "brand") acts.push(`<button class="cmd-btn small" data-brand="${esc(n.id.slice(6))}">Vai al brand</button>`);
  if (n.stato === "spento") acts.push(`<button class="cmd-btn small" data-ask="Aiutami ad attivare ${esc(n.label)}: cosa serve, quanto costa e i passi da fare.">Come si attiva</button>`);
  box.innerHTML = `<div class="kind">${esc(NET_KIND[n.tipo] || n.tipo)}</div><h3>${esc(n.label)}</h3>
    <div class="state ${n.stato}"><i></i>${n.stato === "attivo" ? "attivo" : n.stato === "spento" ? "da attivare" : "struttura"}</div>
    <p>${esc(n.desc || "")}</p>
    ${n.progresso != null ? `<p>Percorso: <b>${n.progresso}%</b></p>` : ""}
    <div class="links">Collegato a: ${links.slice(0, 14).map(l => `<b>${esc(l.label)}</b>`).join(", ") || "—"}${links.length > 14 ? ` e altri ${links.length - 14}` : ""}</div>
    <div class="acts">${acts.join("")}</div>`;
  box.classList.remove("hidden");
  $$("[data-open]", box).forEach(b => b.onclick = () => { closeNetwork(); openArchive(b.dataset.open); });
  $$("[data-ask]", box).forEach(b => b.onclick = () => { closeNetwork(); send(b.dataset.ask); });
  $$("[data-brand]", box).forEach(b => b.onclick = () => { closeNetwork(); selectBrand(b.dataset.brand); });
}

function netFeed(text) {
  const feed = $("#netFeed");
  const d = document.createElement("div"); d.textContent = text;
  feed.appendChild(d);
  while (feed.children.length > 6) feed.firstChild.remove();
}

// ------------------------------------------------------------------ archivio documenti
async function openArchive(doc) {
  $("#archive").classList.remove("hidden");
  $("#archiveTitle").textContent = `Archivio, ${brandName(S.brand)}`;
  try { S.docs = await api(`/api/file?brand=${encodeURIComponent(S.brand)}`); } catch { S.docs = []; }
  drawDocTree();
  if (doc) openDoc(doc);
  else if (S.docActive && S.docs.some(f => f.percorso === S.docActive)) openDoc(S.docActive);
  else $("#docPreview").innerHTML = S.docs.length ? `<p class="muted">Scegli un documento dalla lista.</p>`
    : `<p class="muted">Qui finiscono ricerche, prodotti, offerte e contenuti. Ancora vuoto: avvia una fase e Neo salverà qui il lavoro.</p>`;
}

function closeArchive() { $("#archive").classList.add("hidden"); }

function drawDocTree() {
  const q = ($("#docFilter").value || "").toLowerCase();
  const files = S.docs.filter(f => !q || f.percorso.toLowerCase().includes(q));
  const groups = {};
  files.forEach(f => (groups[f.cartella] = groups[f.cartella] || []).push(f));
  $("#docTree").innerHTML = Object.keys(groups).sort().map(g => `<div class="doc-folder">${esc(g === "." ? "Cartella principale" : g)}</div>` +
    groups[g].map(f => `<button class="doc-item ${f.percorso === S.docActive ? "active" : ""}" data-p="${esc(f.percorso)}" title="${esc(f.percorso)}">${esc(f.nome)}</button>`).join("")).join("") ||
    `<p class="muted">Nessun documento${q ? " con questo nome" : ""}.</p>`;
  $$(".doc-item").forEach(b => b.onclick = () => openDoc(b.dataset.p));
}

async function openDoc(p) {
  S.docActive = p;
  drawDocTree();
  const url = `/api/file/leggi?percorso=${encodeURIComponent(p)}`;
  const head = `<div class="path">${esc(p)}</div>`;
  if (/\.(png|jpe?g|webp|gif)$/i.test(p)) { $("#docPreview").innerHTML = head + `<img src="${url}" alt="">`; return; }
  if (/\.pdf$/i.test(p)) { $("#docPreview").innerHTML = head + `<a class="cmd-btn" href="${url}" target="_blank">Apri il PDF</a>`; return; }
  try {
    const text = await api(url);
    $("#docPreview").innerHTML = head + (/\.(md|txt)$/i.test(p) ? `<div class="md">${md(text)}</div>` : `<div class="md"><pre><code>${esc(text)}</code></pre></div>`);
  } catch (e) { $("#docPreview").innerHTML = head + `<p class="muted">${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------------ sheet: nuovo brand, sistema
function sheet(title, html) { $("#sheetTitle").textContent = title; $("#sheetBody").innerHTML = html; $("#sheet").classList.remove("hidden"); }
function closeSheet() { $("#sheet").classList.add("hidden"); }

function newBrand() {
  const ecom = isEcom();
  sheet(ecom ? "Nuovo store e-commerce" : "Nuovo brand", ecom
    ? `<p class="muted" style="margin:0">Un nome anche provvisorio: lo cambiamo dopo aver scelto il prodotto.</p>
    <input type="text" id="nbName" placeholder="Per esempio: Casa Zen">
    <button class="cmd-btn" id="nbOk">Crea e cerchiamo il prodotto</button>`
    : `<p class="muted" style="margin:0">Un nome anche provvisorio: lo cambiamo dopo aver scelto la nicchia.</p>
    <input type="text" id="nbName" placeholder="Per esempio: Reselling Pro">
    <button class="cmd-btn" id="nbOk">Crea e scegliamo la nicchia</button>`);
  const go = async () => {
    const nome = $("#nbName").value.trim(); if (!nome) return;
    try {
      const b = await api("/api/brand", { json: { nome, tipo: ecom ? "ecommerce" : "digitale" } });
      closeSheet();
      await selectBrand(b.slug);
      send(ecom
        ? `Nuovo store e-commerce creato: "${nome}". Usa la skill "ecom-prodotto": fammi le domande che ti servono e partiamo dalla scelta del prodotto vincente.`
        : `Nuovo brand creato: "${nome}". Usa la skill "nicchia": fammi le domande che ti servono e partiamo dalla scelta della nicchia.`);
    } catch (e) { toast(e.message, "warn"); }
  };
  $("#nbOk").onclick = go;
  $("#nbName").onkeydown = e => { if (e.key === "Enter") go(); };
  setTimeout(() => $("#nbName").focus(), 50);
}

async function brief() {
  try { await selectBrand(hubSlug()); await api("/api/brief", { json: {} }); }
  catch (e) { toast(e.message, "warn"); }
}

// Temi 60/30/10: nero, colore secondario, accento luminoso
const THEMES = [
  { id: "brace", nome: "Brace", desc: "Nero, grafite, arancio neon", c: ["#050506", "#2a2d35", "#ff6a1a"] },
  { id: "volt", nome: "Volt", desc: "Nero, verde oliva scuro, giallo elettrico", c: ["#040504", "#2b3327", "#ffd60a"] },
  { id: "impulso", nome: "Impulso", desc: "Nero, blu acciaio, rosso neon", c: ["#04050a", "#263347", "#ff2d55"] },
  { id: "neo", nome: "Neo", desc: "Nero, blu petrolio, ciano luminoso", c: ["#020407", "#1f3340", "#00e5ff"] },
];
function setTheme(id) {
  try { localStorage.setItem("tema", id); } catch { /* */ }
  if (isEcom()) { toast("Salvato per il mondo digitale: l'e-commerce resta verde."); return; }
  document.documentElement.dataset.theme = id;
}

function systemSheet() {
  const st = S.st, v = st.voce, c = st.cervello;
  const row = (k, val, ok) => `<div class="sys-row"><span>${k}</span><span class="${ok === undefined ? "" : ok ? "ok" : "ko"}">${esc(val)}</span></div>`;
  sheet("Sistema", [
    row("Cervello (Claude Code)", c.pronto ? "collegato" : "non trovato", c.pronto),
    row("Riconoscimento della voce", v.stt ? "installato" : "da installare", v.stt),
    row("Voce di risposta", v.tts ? "voce neurale" : "voce di Windows", v.tts),
    row("Parola di attivazione", v.attivazione_disponibile ? (v.attivazione_accesa ? `accesa, dì «${v.parole[0]}»` : "spenta") : "da installare", v.attivazione_disponibile && v.attivazione_accesa),
    `<div style="margin:16px 0 4px;font-weight:600">Colori <small class="muted" style="font-weight:400">(mondo digitale; l'e-commerce è sempre verde smeraldo)</small></div><div class="themes">${THEMES.map(t => `
      <button class="theme ${((() => { try { return localStorage.getItem("tema"); } catch { return null; } })() || "brace") === t.id ? "active" : ""}" data-theme-id="${t.id}">
        <span class="name">${t.nome}<small>${t.desc}</small></span>
        <span class="bars"><span style="background:${t.c[0]};border:1px solid #2a2a2a"></span><span style="background:${t.c[1]}"></span><span style="background:${t.c[2]};box-shadow:0 0 12px ${t.c[2]}"></span></span>
      </button>`).join("")}</div>`,
    row("Cartella di lavoro", st.workspace),
    row("Versione", st.versione),
    `<label class="sys-row" style="cursor:pointer"><span>Leggi ad alta voce anche le risposte scritte</span><input type="checkbox" id="speakAll" ${S.speakAll ? "checked" : ""}></label>`,
    `<label class="sys-row" style="cursor:pointer"><span>Suoni dell'interfaccia</span><input type="checkbox" id="sndOn" ${Sound.on ? "checked" : ""}></label>`,
    `<div style="margin:18px 0 4px;font-weight:600">Estensioni di Claude Code</div><div id="sysExt"></div>`,
    `<div class="sys-actions">
       <button class="cmd-btn small ghost" id="sysWake">${v.attivazione_accesa ? "Spegni l'ascolto" : "Accendi l'ascolto"}</button>
       <button class="cmd-btn small ghost" id="sysUpd">Cerca aggiornamenti</button>
       <button class="cmd-btn small ghost" id="sysSkills">Aggiorna le skill dal modello</button>
       <button class="cmd-btn small ghost" id="sysIcon">Metti Neo sul desktop</button>
     </div><p class="muted" id="sysMsg"></p>`,
  ].join(""));
  extensionsSection($("#sysExt"));
  $$(".theme").forEach(b => b.onclick = () => { setTheme(b.dataset.themeId); $$(".theme").forEach(x => x.classList.toggle("active", x === b)); });
  $("#sndOn").onchange = e => { Sound.on = e.target.checked; localStorage.setItem("suoni", Sound.on ? "1" : "0"); if (Sound.on) blip("ok"); };
  $("#speakAll").onchange = e => { S.speakAll = e.target.checked; localStorage.setItem("speakAll", S.speakAll ? "1" : ""); };
  $("#sysWake").onclick = async () => {
    try { await api("/api/voce", { json: { azione: v.attivazione_accesa ? "spegni" : "accendi" } }); } catch (e) { toast(e.message, "warn"); }
    setTimeout(async () => { await refresh(); systemSheet(); }, 700);
  };
  $("#sysUpd").onclick = async () => {
    $("#sysMsg").textContent = "Controllo GitHub…";
    try {
      const r = await api("/api/aggiornamenti");
      if (!r.disponibile) { $("#sysMsg").textContent = r.messaggio; return; }
      $("#sysMsg").innerHTML = `${esc(r.messaggio)}:<br>${r.novita.map(esc).join("<br>")}<br><button class="cmd-btn small" id="sysApply" style="margin-top:10px">Aggiorna e riavvia Neo</button>`;
      $("#sysApply").onclick = async () => { await api("/api/aggiorna", { json: {} }); $("#sysMsg").textContent = "Aggiornamento in corso: la pagina si ricarica da sola."; };
    } catch (e) { $("#sysMsg").textContent = e.message; }
  };
  $("#sysIcon").onclick = async () => {
    $("#sysMsg").textContent = "Creo l'icona…";
    try { const r = await api("/api/collegamento", { json: {} }); $("#sysMsg").textContent = r.messaggio; } catch (e) { $("#sysMsg").textContent = e.message; }
  };
  $("#sysSkills").onclick = async () => {
    if (!confirm("Sostituisce le skill e il manuale di Neo con la versione del programma. I tuoi brand e documenti non vengono toccati. Continuare?")) return;
    const r = await api("/api/aggiorna-skill", { json: {} }); $("#sysMsg").textContent = `Aggiornati ${r.aggiornati.length} file.`;
  };
}

function autosize() { const t = $("#input"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 200) + "px"; }

// ------------------------------------------------------------------ eventi dal server
function connectEvents() {
  const es = new EventSource("/api/eventi");
  es.onmessage = ev => { let e; try { e = JSON.parse(ev.data); } catch { return; } handle(e); };
  es.onerror = () => { if (es.readyState === 2) setTimeout(connectEvents, 3000); };
}

function handle(e) {
  switch (e.type) {
    case "hello":
      if (S.version && e.versione && e.versione !== S.version) location.reload();
      S.version = e.versione || S.version;
      break;
    case "run_start":
      S.live[e.brand] = { runId: e.run_id, text: "", tools: [], el: null };
      if (e.via === "voce") S.lastVia[e.brand] = "voce";
      if (e.brand === S.brand) { S.showStream = true; addMsg("utente", e.text, { via: e.via }); S.live[e.brand].el = addMsg("assistente", "", { live: true }); }
      S.net?.pulse(["core"]);
      if (e.brand === S.brand) blip("start");
      updateComposer(); refreshSoon();
      break;
    case "delta": {
      const l = S.live[e.brand]; if (!l) break;
      l.text += e.text; if (e.brand === S.brand) paintLive(l);
      break;
    }
    case "block_break": {
      const l = S.live[e.brand]; if (l && l.text && !l.text.endsWith("\n\n")) l.text += "\n\n";
      break;
    }
    case "tool": {
      const l = S.live[e.brand]; if (!l) break;
      l.tools.push({ detail: e.detail, sub: e.sub }); if (e.brand === S.brand) { paintLive(l); renderListenLine(); }
      if (S.net && e.nodes?.length) { S.net.pulse(e.nodes); netFeed(e.detail); }
      break;
    }
    case "run_end": {
      const l = S.live[e.brand];
      delete S.live[e.brand];
      if (e.brand === S.brand) {
        const el = l?.el || addMsg("assistente", "", {});
        $(".slot-work", el).innerHTML = workHTML(l?.tools || [], false);
        $(".body", el).innerHTML = md(e.text || (e.cancelled ? "_Fermato._" : ""));
        if (e.error) el.insertAdjacentHTML("beforeend", `<div class="err">${esc(e.error)}</div>`);
        if (e.denied?.length) appendAsk(el, e.denied, true);
        if (e.voice) appendSaid(el, e.voice);
      } else if (!e.cancelled) toast(`${brandName(e.brand)}: risposta pronta`);
      const viaVoice = S.lastVia[e.brand] === "voce";
      if (!e.cancelled && !e.error && S.st?.voce?.leggi_risposte && (viaVoice || S.speakAll)) speak(e.voice || e.text);
      S.lastVia[e.brand] = "testo";
      blip(e.error ? "err" : "done");
      updateComposer(); refreshSoon();
      if (!$("#network").classList.contains("hidden")) setTimeout(openNetwork, 600); // nuovi documenti nella rete
      break;
    }
    case "voice_status":
      if (S.st) S.st.voce.stato = { stato: e.stato, messaggio: e.messaggio };
      if (e.stato === "comando") { stopSpeaking(); blip("wake"); }
      if (e.stato === "errore") toast(e.messaggio, "warn");
      if (e.stato === "in_ascolto" || e.stato === "spento") refreshSoon();
      renderPresence(); renderListenLine();
      break;
    case "voice_heard": if (e.note) toast(e.note); break;
    case "notice": toast(e.text, e.level || ""); break;
    case "strix_start": case "strix_log": case "strix_end": strixEvent(e); break;
    case "queue": if (S.st) { S.st.coda = new Array(e.in_coda || 0).fill({}); renderSignals(); } refreshSoon(); break;
    case "data_changed":
    case "state_changed": refreshSoon(); break;
    case "crm_changed": refreshSoon(); if (typeof Crm !== "undefined" && Crm.open) loadCrm(); break;
    case "orders_changed": refreshSoon(); if (typeof Ship !== "undefined" && Ship.open) loadShipments(); break;
  }
}

function refreshSoon() {
  clearTimeout(refreshSoon._h);
  refreshSoon._h = setTimeout(async () => {
    await refresh();
    if (typeof Dash !== "undefined" && Dash.open) loadDashboard();
    if (typeof Rout !== "undefined" && Rout.open) loadRoutines();
    if (typeof Kpi !== "undefined" && Kpi.open) loadKpi();
    if (typeof Strix !== "undefined") { renderStrixDock(); if (Strix.open && Strix.brand !== S.brand) loadStrix(); }
  }, 300);
}

// ------------------------------------------------------------------ collegamenti
function bind() {
  $("#composer").onsubmit = e => { e.preventDefault(); if (!S.live[S.brand]) send($("#input").value); };
  $("#input").addEventListener("input", autosize);
  $("#input").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!S.live[S.brand]) send($("#input").value); } });
  $("#btnStop").onclick = () => api("/api/stop", { json: { brand: S.brand } });
  const micToggle = () => (Rec.mr ? stopRec() : startRec());
  $("#btnMic").onclick = micToggle;
  $("#sphere").onclick = micToggle;
  $("#sphereHint").onclick = micToggle;
  document.addEventListener("keydown", e => { if (e.code === "Space" && e.ctrlKey && !e.repeat) { e.preventDefault(); startRec(); } });
  document.addEventListener("keyup", e => { if ((e.code === "Space" || e.key === "Control") && Rec.mr) stopRec(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeSheet(); closeArchive(); closeNetwork(); stopSpeaking(); } });
  $("#btnMode").onclick = async () => {
    const toAuto = S.st.cervello.modalita !== "autonomo";
    if (toAuto && !confirm("In modalità Autonoma Neo può anche eseguire programmi sul PC, per esempio il Carousel Builder. Attivarla?")) return;
    await api("/api/modalita", { json: { modalita: toAuto ? "autonomo" : "guidato" } }); refresh();
  };
  $("#btnStream").onclick = () => { S.showStream = !(S.showStream || S.live[S.brand]); renderStreamVisibility(); };
  $("#btnHideStream").onclick = () => { S.showStream = false; renderStreamVisibility(); };
  $("#btnNetwork").onclick = openNetwork;
  $("#btnNewChat").onclick = async () => {
    if (!confirm("Ricominciare la conversazione? I documenti restano: si azzera solo il filo del discorso.")) return;
    await api("/api/nuova-conversazione", { json: { brand: S.brand } }); await loadThread(); refresh();
  };
  $("#netClose").onclick = closeNetwork;
  $("#btnArchive").onclick = () => openArchive();
  $("#archiveClose").onclick = closeArchive;
  $("#docFilter").oninput = drawDocTree;
  $("#btnOpenFolder").onclick = async () => { const r = await api("/api/apri-cartella", { json: { brand: S.brand } }); if (!r.ok) toast(r.cartella); };
  $("#btnSystem").onclick = systemSheet;
  $("#sheetClose").onclick = closeSheet;
  $("#sheet").onclick = e => { if (e.target.id === "sheet") closeSheet(); };
}

(async function init() {
  S.speakAll = !!localStorage.getItem("speakAll");
  S.sphere = new NeoSphere($("#sphere"));
  bind(); bindExtra();
  tickClock(); setInterval(tickClock, 1000);
  await refresh();
  bootSequence(S.st);
  setInterval(() => { if (!document.hidden) refreshSoon(); }, 60000); // rete di sicurezza: riallinea ogni minuto
  await loadThread();
  connectEvents();
  if ("speechSynthesis" in window) speechSynthesis.getVoices();
})();
