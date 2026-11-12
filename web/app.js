/* Neo — console: reattore centrale, pannelli flottanti, barra comandi e dock. Nessuna libreria esterna. */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const S = {
  st: null,             // ultimo /api/stato
  brand: "hub",
  ov: null,             // ultima /api/panoramica
  hasMsgs: false,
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


// ------------------------------------------------------------------ reattore
const SEG_GAP = 7;
function arcPath(cx, cy, r, a0, a1) {
  const rad = a => (a - 90) * Math.PI / 180;
  const p = a => [cx + r * Math.cos(rad(a)), cy + r * Math.sin(rad(a))];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

function iris(state = "") {
  return `<svg viewBox="0 0 60 60" aria-hidden="true"><g class="presence ${state}">
    <circle cx="30" cy="30" r="27" class="v-halo"/><circle cx="30" cy="30" r="19" class="v-ring"/>
    <circle cx="30" cy="30" r="19" class="v-arc"/><circle cx="30" cy="30" r="7.5" class="v-core"/></g></svg>`;
}

function drawReactor() {
  const b = brandInfo();
  const ticks = Array.from({ length: 72 }, (_, i) => {
    const a = i * 5, long = i % 6 === 0;
    const r1 = 126, r2 = long ? 117 : 121, rad = (a - 90) * Math.PI / 180;
    return `<line class="r-tick" x1="${130 + r1 * Math.cos(rad)}" y1="${130 + r1 * Math.sin(rad)}" x2="${130 + r2 * Math.cos(rad)}" y2="${130 + r2 * Math.sin(rad)}"/>`;
  }).join("");
  let segs;
  if (b) {
    const n = b.fasi.length, step = 360 / n;
    segs = b.fasi.map((f, i) => `<path class="r-seg ${f.stato}" data-phase="${f.id}" d="${arcPath(130, 130, 102, i * step + SEG_GAP / 2, (i + 1) * step - SEG_GAP / 2)}"><title>${esc(f.nome)}</title></path>`).join("");
  } else {
    const list = S.st.brands, n = Math.max(list.length, 1), step = 360 / n;
    segs = list.length ? list.map((x, i) => {
      const a0 = i * step + SEG_GAP / 2, a1 = (i + 1) * step - SEG_GAP / 2, done = a0 + (a1 - a0) * (x.progresso / 100);
      return `<path class="r-seg" data-slug="${esc(x.slug)}" d="${arcPath(130, 130, 102, a0, a1)}"><title>${esc(x.nome)}: ${x.progresso}%</title></path>` +
        (x.progresso > 0 ? `<path class="r-seg fatto" data-slug="${esc(x.slug)}" d="${arcPath(130, 130, 102, a0, Math.max(done, a0 + 1))}"/>` : "");
    }).join("") : `<circle cx="130" cy="130" r="102" class="r-seg"/>`;
  }
  $("#reactor").innerHTML = `<g class="r-ticks">${ticks}</g><circle class="r-orbit" cx="130" cy="130" r="112"/>${segs}
    <g transform="translate(70 70) scale(2)"><g class="presence">
      <circle cx="30" cy="30" r="27" class="v-halo"/><circle cx="30" cy="30" r="19" class="v-ring"/>
      <circle cx="30" cy="30" r="19" class="v-arc"/><circle cx="30" cy="30" r="7.5" class="v-core"/></g></g>`;
  $$("#reactor [data-phase]").forEach(p => p.onclick = () => workOnPhase(p.dataset.phase));
  $$("#reactor [data-slug]").forEach(p => p.onclick = () => selectBrand(p.dataset.slug));
}

// ------------------------------------------------------------------ stato
const brandInfo = (slug = S.brand) => (S.st?.brands || []).find(b => b.slug === slug);
const brandName = slug => slug === "hub" ? "Hub" : (brandInfo(slug)?.nome || slug);
function initials(name) { const w = name.trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase(); }
function greet() { const h = new Date().getHours(); return h < 13 ? "Buongiorno" : h < 18 ? "Buon pomeriggio" : "Buonasera"; }

async function refresh() {
  try { S.st = await api("/api/stato"); }
  catch { toast("Neo non risponde: è acceso?", "err"); return; }
  if (!S._init) { S.brand = S.st.brand_attivo || "hub"; S._init = true; }
  document.title = S.st.nome;
  $("#wmName").textContent = S.st.nome.toUpperCase();
  renderSignals(); renderDock(); renderCoreLabel(); drawReactor(); renderPresence(); renderListenLine(); renderMode();
  await loadOverview();
}

function renderSignals() {
  const c = S.st.cervello, v = S.st.voce, busy = (c.occupato || []).length;
  const sig = (cls, text) => `<span class="signal ${cls}"><i></i>${esc(text)}</span>`;
  $("#signals").innerHTML = [
    sig(c.pronto ? "on" : "off", c.pronto ? "Cervello online" : "Cervello non trovato"),
    sig(busy ? "hot" : "on", busy ? `Al lavoro su ${busy}` : "In attesa"),
    sig(v.attivazione_accesa ? "on" : "", v.attivazione_accesa ? `Ascolto «${v.parole[0]}»` : "Ascolto spento"),
  ].join("");
  $("#ctx").textContent = S.brand === "hub" ? "Hub" : brandName(S.brand);
}

function tickClock() {
  const d = new Date();
  $("#clockTime").textContent = d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
  $("#clockDate").textContent = d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short" });
}

function renderDock() {
  const busy = S.st.cervello.occupato || [];
  const chip = (slug, label, ini) => `<button class="dock-btn brand-chip ${slug === S.brand ? "active" : ""} ${busy.includes(slug) ? "busy" : ""}" data-slug="${esc(slug)}" title="${esc(label)}">
      <span class="ini">${ini}</span>${esc(label)}</button>`;
  $("#dockBrands").innerHTML = chip("hub", "Hub", "◎") + S.st.brands.map(b => chip(b.slug, b.nome, esc(initials(b.nome)))).join("") +
    `<button class="dock-btn brand-chip add" id="btnNewBrand" title="Nuovo brand">+ Brand</button>`;
  $$("#dockBrands [data-slug]").forEach(b => b.onclick = () => selectBrand(b.dataset.slug));
  $("#btnNewBrand").onclick = newBrand;
}

function renderMode() {
  const auto = S.st.cervello.modalita === "autonomo";
  const m = $("#btnMode");
  m.textContent = auto ? "Autonomo" : "Guidato";
  m.classList.toggle("auto", auto);
}

function renderCoreLabel() {
  const b = brandInfo(), st = S.st;
  const core = $("#core");
  core.classList.toggle("talking", S.hasMsgs || !!S.live[S.brand]);
  if (b) {
    const cur = b.fasi.find(f => f.id === b.fase_corrente);
    $("#coreTitle").textContent = b.nome;
    $("#coreSub").textContent = S.hasMsgs ? `${cur ? cur.nome : ""}, ${b.progresso}%` : (b.nicchia || "Nicchia ancora da scegliere") + (b.handle ? `, ${b.handle}` : "");
  } else {
    $("#coreTitle").textContent = S.hasMsgs ? st.nome : `${greet()}${st.utente ? ", " + st.utente : ""}.`;
    $("#coreSub").textContent = S.hasMsgs ? "Hub" : (st.brands.length
      ? `${st.brands.length} brand in corsa. Toccane uno sull'anello o nel dock, oppure dimmi cosa facciamo.`
      : `Sono ${st.nome}. Costruiamo brand che vendono, dalla nicchia ai contenuti di ogni giorno. Parlami o scrivimi qui sotto.`);
  }
  let starters = $("#starters");
  if (!S.hasMsgs && !S.live[S.brand]) {
    const ideas = b ? [
      ["Riprendi da dove eravamo", "Dove siamo arrivati con questo brand? Riassumi e dimmi il prossimo passo."],
      ["Contenuti di oggi", "Usa la skill contenuti e prepara il pacchetto di oggi."],
      ["Cosa manca per vendere?", "Cosa manca a questo brand per iniziare a vendere? Elenca in ordine di priorità."],
    ] : [
      [st.brands.length ? "Crea un nuovo brand" : "Crea il primo brand", null],
      ["Proponimi 10 nicchie", "Proponimi 10 nicchie per prodotti digitali in Italia adatte a me, poi valutiamo le migliori."],
      ["Brief di oggi", "Usa la skill oggi e preparami il brief del giorno."],
      ["Come lavoriamo insieme?", "Spiegami in breve cosa sai fare e come lavoriamo insieme, passo per passo."],
    ];
    if (!starters) { starters = document.createElement("div"); starters.id = "starters"; starters.className = "starters"; $(".core-label").appendChild(starters); }
    starters.innerHTML = ideas.map(([l, p]) => `<button class="starter" data-p="${esc(p || "")}">${esc(l)}</button>`).join("");
    $$(".starter", starters).forEach(c => c.onclick = () => c.dataset.p ? send(c.dataset.p) : newBrand());
  } else if (starters) starters.remove();
}

// ------------------------------------------------------------------ pannelli (HUD)
async function loadOverview() {
  try { S.ov = await api(`/api/panoramica?brand=${encodeURIComponent(S.brand)}`); } catch { S.ov = null; }
  renderLeft(); renderRight();
}

function tasksBlock() {
  const all = S.st.task || [];
  const mine = all.filter(t => t.brand === S.brand).sort((a, b) => a.fatto - b.fatto);
  const others = S.brand === "hub" ? all.filter(t => t.brand !== "hub" && !t.fatto) : [];
  const list = mine.concat(others);
  return `<section><h2>Da fare</h2>
    <form class="task-add" id="taskForm"><input id="taskInput" placeholder="${S.brand === "hub" ? "Aggiungi un'attività" : "Aggiungi un'attività per " + esc(brandName(S.brand))}" aria-label="Nuova attività"></form>
    <ul class="tasks">${list.length ? list.map(t => `<li class="${t.fatto ? "done" : ""}" data-brand="${esc(t.brand)}" data-id="${esc(t.id)}">
      <input type="checkbox" ${t.fatto ? "checked" : ""} aria-label="Fatto"><span class="t">${esc(t.testo)}${t.brand !== S.brand ? `<span class="who">${esc(brandName(t.brand))}</span>` : ""}${t.scadenza ? `<span class="who">entro ${esc(t.scadenza)}</span>` : ""}</span>
      <button class="x" aria-label="Elimina">✕</button></li>`).join("") : `<li class="empty">Niente in sospeso. Le attività che Neo ti assegna compaiono qui.</li>`}</ul></section>`;
}

function bindTasks(root) {
  $("#taskForm", root).onsubmit = async e => {
    e.preventDefault();
    const testo = $("#taskInput", root).value.trim(); if (!testo) return;
    await api("/api/task", { json: { brand: S.brand, testo } }); refresh();
  };
  $$(".tasks li[data-id]", root).forEach(el => {
    $("input", el).onchange = e => api(`/api/task/${el.dataset.brand}/${el.dataset.id}`, { method: "PATCH", json: { fatto: e.target.checked } }).then(refresh);
    $(".x", el).onclick = () => api(`/api/task/${el.dataset.brand}/${el.dataset.id}`, { method: "DELETE" }).then(refresh);
  });
}

function renderLeft() {
  const el = $("#hudLeft"), b = brandInfo();
  if (b) {
    const cur = b.fasi.find(f => f.id === b.fase_corrente) || b.fasi[0];
    el.innerHTML = `<section><h2>Missione</h2><p class="big">${esc(cur.nome)}</p>
        <p class="note">${esc(cur.nota || "Fase " + (b.fasi.indexOf(cur) + 1) + " di " + b.fasi.length)}</p>
        <button class="cmd-btn small" data-phase="${cur.id}">Riprendi da qui</button></section>
      <section><h2>Percorso, ${b.progresso}%</h2><ul class="phases">${b.fasi.map(f => `<li class="${f.stato} ${f.id === b.fase_corrente ? "current" : ""}" data-phase="${f.id}">
        <span class="dot"></span><span>${esc(f.nome)}${f.nota && f.id !== b.fase_corrente ? `<small>${esc(f.nota)}</small>` : ""}</span></li>`).join("")}</ul></section>` + tasksBlock();
  } else {
    const list = S.st.brands;
    el.innerHTML = `<section><h2>Brand</h2>${list.length ? `<div class="modules">${list.map(x => {
        const cur = x.fasi.find(f => f.id === x.fase_corrente);
        return `<button class="module" data-slug="${esc(x.slug)}"><b>${esc(x.nome)}</b><span class="pct">${x.progresso}%</span>
          <span class="meter"><span style="width:${Math.max(x.progresso, 2)}%"></span></span><small>${esc(cur ? cur.nome : "")}</small></button>`;
      }).join("")}</div>` : `<p class="muted">Ancora nessun brand.</p><button class="cmd-btn small" data-act="new">Crea il primo brand</button>`}</section>` + tasksBlock();
  }
  bindTasks(el);
  bindActions(el);
}

function renderRight() {
  const el = $("#hudRight"), d = S.ov;
  if (!d) { el.innerHTML = ""; return; }
  if (d.tipo === "hub") {
    el.innerHTML = `<section><h2>Piano di oggi</h2>${d.brief_oggi
      ? `<div class="md brief-md">${md(stripVoice(d.brief_oggi))}</div>`
      : `<p class="muted">Non è ancora pronto. Neo legge tutti i brand e ti dice da cosa partire.</p><button class="cmd-btn small" data-act="brief">Prepara il brief</button>`}</section>
      <section><h2>Oggi sui brand</h2>${d.brands.length ? `<ul class="list-plain">${d.brands.map(x => `<li><button data-slug="${esc(x.slug)}">${esc(x.nome)}</button>
        <span class="meta">${x.contenuti_oggi ? "Contenuti di oggi pronti" : "Contenuti di oggi da preparare"}, ${x.task_aperti} da fare</span></li>`).join("")}</ul>` : `<p class="muted">Quando crei un brand, qui vedi lo stato di ognuno.</p>`}</section>`;
  } else {
    const m = d.metriche;
    let nums;
    if (!m.disponibili) {
      nums = `<p class="muted">Nessun numero registrato. Quando l'account è attivo incolla in chat gli insights di Instagram o le vendite: Neo li salva e qui vedi vendite, iscritti e reach.</p>
        <button class="cmd-btn small ghost" data-act="metrics">Registra i numeri</button>`;
    } else {
      const keys = [["vendite", "Vendite"], ["ricavi", "Ricavi €"], ["iscritti", "Iscritti"], ["commenti_keyword", "Commenti keyword"], ["reach", "Reach"]];
      nums = `<div class="kpis">${keys.map(([k, label], i) => {
        const now = m.ultimi7[k], prev = m.precedenti7[k];
        let delta = "", cls = "flat";
        if (now != null && prev) { const p = Math.round((now - prev) / prev * 100); delta = `${p > 0 ? "+" : ""}${p}% sett. prima`; cls = p > 0 ? "up" : p < 0 ? "down" : "flat"; }
        return `<div class="kpi ${i === 4 ? "wide" : ""}"><div class="v">${fmtNum(now)}</div><div class="k">${label}</div><div class="d ${cls}">${delta}</div></div>`;
      }).join("")}</div>${spark(m.serie, m.colonne.includes("vendite") ? "vendite" : m.colonne[0])}`;
    }
    const b = d.brand;
    const today = d.contenuti_oggi.length
      ? `<ul class="list-plain">${d.contenuti_oggi.map(f => `<li><button data-doc="brands/${esc(b.slug)}/07-contenuti/${esc(d.oggi)}/${esc(f)}">${esc(f)}</button></li>`).join("")}</ul>`
      : `<p class="muted">${["contenuti", "lancio", "crescita"].includes(b.fase_corrente) ? "Il pacchetto di oggi non c'è ancora." : "I contenuti giornalieri partono dalla fase 7."}</p>
         <button class="cmd-btn small ghost" data-act="today">Prepara i contenuti</button>`;
    const dec = d.decisioni.length
      ? `<ul class="list-plain">${d.decisioni.slice(0, 3).map(x => `<li>${esc(x.decisione)}<span class="meta">${esc(x.data)}</span></li>`).join("")}</ul>`
      : `<p class="muted">Le scelte importanti finiscono qui, con il perché.</p>`;
    el.innerHTML = `<section><h2>Ultimi 7 giorni</h2>${nums}</section><section><h2>Oggi</h2>${today}</section><section><h2>Decisioni</h2>${dec}</section>`;
  }
  bindActions(el);
}

function spark(serie, key) {
  const vals = serie.map(p => p[key] || 0), max = Math.max(...vals, 1), w = 300, h = 56;
  const pts = vals.map((v, i) => [i * (w / (vals.length - 1)), h - 3 - (v / max) * (h - 8)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Andamento ${esc(key)} negli ultimi 28 giorni">
    <defs><linearGradient id="sparkFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path class="area" d="${line} L ${w} ${h} L 0 ${h} Z"/><path class="line" d="${line}"/></svg>
    <div class="muted" style="font-size:12px">${esc(key.replace("_", " "))}, ultimi 28 giorni</div>`;
}

function bindActions(root) {
  $$("[data-slug]", root).forEach(b => { if (!b.onclick) b.onclick = () => selectBrand(b.dataset.slug); });
  $$("[data-phase]", root).forEach(b => b.onclick = () => workOnPhase(b.dataset.phase));
  $$("[data-doc]", root).forEach(b => b.onclick = () => openArchive(b.dataset.doc));
  $$("[data-act]", root).forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === "new") newBrand();
    else if (a === "brief") brief();
    else if (a === "today") send("Usa la skill contenuti e prepara il pacchetto di contenuti di oggi.");
    else if (a === "metrics") send("Voglio registrare i numeri di questa settimana. Dimmi esattamente quali dati prendere da Instagram e dagli altri strumenti, poi li salvi in 09-crescita/metriche.csv.");
  });
}

function workOnPhase(id) {
  const b = brandInfo(); if (!b) return;
  const f = b.fasi.find(x => x.id === id);
  send(`Lavoriamo sulla fase "${f.nome}". Usa la skill "${f.id}", guarda cosa è già stato fatto nella cartella del brand e dimmi da dove ripartiamo.`);
}

// ------------------------------------------------------------------ presenza e voce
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
  $$(".presence").forEach(g => g.setAttribute("class", "presence " + st));
}

function renderListenLine() {
  const v = S.st?.voce; if (!v) return;
  const vs = v.stato?.stato;
  let txt = "";
  if (Rec.mr) txt = "Ti ascolto. Clicca di nuovo o rilascia Ctrl+Spazio quando hai finito.";
  else if (vs === "comando" || vs === "trascrivo") txt = v.stato.messaggio;
  else if (S.live[S.brand]) txt = "Neo sta lavorando";
  else if (v.attivazione_accesa) txt = `Dì «${v.parole[0]}» oppure tieni premuto Ctrl+Spazio`;
  else txt = "Tieni premuto Ctrl+Spazio per parlare";
  $("#listenLine").textContent = txt;
}

async function speak(text) {
  text = stripVoice(text);
  if (!text) return;
  stopSpeaking();
  S.speaking = true; renderPresence();
  api("/api/voce", { json: { azione: "parlo" } }).catch(() => {});
  const done = () => { S.speaking = false; renderPresence(); api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {}); };
  try {
    const res = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ testo: text }) });
    if (res.status === 200) {
      const p = $("#player");
      p.src = URL.createObjectURL(await res.blob());
      p.onended = done; p.onerror = done;
      await p.play(); return;
    }
  } catch { /* voce del browser come riserva */ }
  if ("speechSynthesis" in window) {
    const u = new SpeechSynthesisUtterance(text.slice(0, 900));
    u.lang = "it-IT";
    const it = speechSynthesis.getVoices().find(v => v.lang?.startsWith("it"));
    if (it) u.voice = it;
    u.onend = done; u.onerror = done;
    speechSynthesis.speak(u);
  } else done();
}

function stopSpeaking() {
  const p = $("#player");
  if (!p.paused) { p.pause(); p.currentTime = 0; }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  if (S.speaking) { S.speaking = false; renderPresence(); api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {}); }
}

const Rec = { mr: null, chunks: [], stream: null };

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
  api("/api/voce", { json: { azione: "parlo" } }).catch(() => {});
  renderPresence(); renderListenLine();
}

function stopRec() {
  if (!Rec.mr) return;
  Rec.mr.stop();
  Rec.stream.getTracks().forEach(t => t.stop());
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
  await api("/api/brand-attivo", { json: { brand: slug } }).catch(() => {});
  await loadThread();
  await refresh();
}

async function loadThread() {
  const data = await api(`/api/cronologia?brand=${encodeURIComponent(S.brand)}`);
  const box = $("#stream");
  box.innerHTML = "";
  S.hasMsgs = data.messaggi.length > 0;
  data.messaggi.forEach(m => addMsg(m.ruolo, m.testo, m));
  const live = S.live[S.brand];
  if (live) { live.el = addMsg("assistente", "", { live: true }); paintLive(live); }
  updateComposer();
  box.scrollTop = box.scrollHeight;
}

function addMsg(role, text, meta = {}) {
  if (!S.hasMsgs) { S.hasMsgs = true; if (S.st) renderCoreLabel(); }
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
  try {
    await api("/api/chat", { json: { testo: text, brand: S.brand, via: extra.via || "testo", ...extra } });
    $("#input").value = ""; autosize();
  } catch (e) { toast(e.message, "warn"); }
}

function updateComposer() {
  const running = !!S.live[S.brand];
  $("#btnStop").classList.toggle("hidden", !running);
  $("#btnSend").disabled = running;
  renderPresence(); renderListenLine();
  if (S.st) renderCoreLabel();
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
  sheet("Nuovo brand", `<p class="muted" style="margin:0">Un nome anche provvisorio: lo cambiamo dopo aver scelto la nicchia.</p>
    <input type="text" id="nbName" placeholder="Per esempio: Reselling Pro">
    <button class="cmd-btn" id="nbOk">Crea e scegliamo la nicchia</button>`);
  const go = async () => {
    const nome = $("#nbName").value.trim(); if (!nome) return;
    try {
      const b = await api("/api/brand", { json: { nome } });
      closeSheet();
      await selectBrand(b.slug);
      send(`Nuovo brand creato: "${nome}". Usa la skill "nicchia": fammi le domande che ti servono e partiamo dalla scelta della nicchia.`);
    } catch (e) { toast(e.message, "warn"); }
  };
  $("#nbOk").onclick = go;
  $("#nbName").onkeydown = e => { if (e.key === "Enter") go(); };
  setTimeout(() => $("#nbName").focus(), 50);
}

async function brief() {
  try { await selectBrand("hub"); await api("/api/brief", { json: {} }); }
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
  document.documentElement.dataset.theme = id;
  try { localStorage.setItem("tema", id); } catch { /* */ }
}

function systemSheet() {
  const st = S.st, v = st.voce, c = st.cervello;
  const row = (k, val, ok) => `<div class="sys-row"><span>${k}</span><span class="${ok === undefined ? "" : ok ? "ok" : "ko"}">${esc(val)}</span></div>`;
  sheet("Sistema", [
    row("Cervello (Claude Code)", c.pronto ? "collegato" : "non trovato", c.pronto),
    row("Riconoscimento della voce", v.stt ? "installato" : "da installare", v.stt),
    row("Voce di risposta", v.tts ? "voce neurale" : "voce di Windows", v.tts),
    row("Parola di attivazione", v.attivazione_disponibile ? (v.attivazione_accesa ? `accesa, dì «${v.parole[0]}»` : "spenta") : "da installare", v.attivazione_disponibile && v.attivazione_accesa),
    `<div style="margin:16px 0 4px;font-weight:600">Colori</div><div class="themes">${THEMES.map(t => `
      <button class="theme ${(document.documentElement.dataset.theme || "brace") === t.id ? "active" : ""}" data-theme-id="${t.id}">
        <span class="name">${t.nome}<small>${t.desc}</small></span>
        <span class="bars"><span style="background:${t.c[0]};border:1px solid #2a2a2a"></span><span style="background:${t.c[1]}"></span><span style="background:${t.c[2]};box-shadow:0 0 12px ${t.c[2]}"></span></span>
      </button>`).join("")}</div>`,
    row("Cartella di lavoro", st.workspace),
    row("Versione", st.versione),
    `<label class="sys-row" style="cursor:pointer"><span>Leggi ad alta voce anche le risposte scritte</span><input type="checkbox" id="speakAll" ${S.speakAll ? "checked" : ""}></label>`,
    `<div class="sys-actions">
       <button class="cmd-btn small ghost" id="sysWake">${v.attivazione_accesa ? "Spegni l'ascolto" : "Accendi l'ascolto"}</button>
       <button class="cmd-btn small ghost" id="sysUpd">Cerca aggiornamenti</button>
       <button class="cmd-btn small ghost" id="sysSkills">Aggiorna le skill dal modello</button>
     </div><p class="muted" id="sysMsg"></p>`,
  ].join(""));
  $$(".theme").forEach(b => b.onclick = () => { setTheme(b.dataset.themeId); $$(".theme").forEach(x => x.classList.toggle("active", x === b)); });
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
      if (e.brand === S.brand) { addMsg("utente", e.text, { via: e.via }); S.live[e.brand].el = addMsg("assistente", "", { live: true }); }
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
      l.tools.push({ detail: e.detail, sub: e.sub }); if (e.brand === S.brand) paintLive(l);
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
      updateComposer(); refreshSoon();
      break;
    }
    case "voice_status":
      if (S.st) S.st.voce.stato = { stato: e.stato, messaggio: e.messaggio };
      if (e.stato === "comando") stopSpeaking();
      if (e.stato === "errore") toast(e.messaggio, "warn");
      if (e.stato === "in_ascolto" || e.stato === "spento") refreshSoon();
      renderPresence(); renderListenLine();
      break;
    case "voice_heard": if (e.note) toast(e.note); break;
    case "notice": toast(e.text, e.level || ""); break;
    case "state_changed": refreshSoon(); break;
  }
}

function refreshSoon() { clearTimeout(refreshSoon._h); refreshSoon._h = setTimeout(refresh, 300); }

// ------------------------------------------------------------------ collegamenti
function bind() {
  $("#composer").onsubmit = e => { e.preventDefault(); if (!S.live[S.brand]) send($("#input").value); };
  $("#input").addEventListener("input", autosize);
  $("#input").addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!S.live[S.brand]) send($("#input").value); } });
  $("#btnStop").onclick = () => api("/api/stop", { json: { brand: S.brand } });
  $("#btnMic").innerHTML = iris();
  $("#btnMic").onclick = () => (Rec.mr ? stopRec() : startRec());
  document.addEventListener("keydown", e => { if (e.code === "Space" && e.ctrlKey && !e.repeat) { e.preventDefault(); startRec(); } });
  document.addEventListener("keyup", e => { if ((e.code === "Space" || e.key === "Control") && Rec.mr) stopRec(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeSheet(); closeArchive(); stopSpeaking(); } });
  $("#btnMode").onclick = async () => {
    const toAuto = S.st.cervello.modalita !== "autonomo";
    if (toAuto && !confirm("In modalità Autonoma Neo può anche eseguire programmi sul PC, per esempio il Carousel Builder. Attivarla?")) return;
    await api("/api/modalita", { json: { modalita: toAuto ? "autonomo" : "guidato" } }); refresh();
  };
  $("#btnBrief").onclick = brief;
  $("#btnArchive").onclick = () => openArchive();
  $("#archiveClose").onclick = closeArchive;
  $("#docFilter").oninput = drawDocTree;
  $("#btnOpenFolder").onclick = async () => { const r = await api("/api/apri-cartella", { json: { brand: S.brand } }); if (!r.ok) toast(r.cartella); };
  $("#btnNewChat").onclick = async () => {
    if (!confirm("Ricominciare la conversazione? I documenti restano: si azzera solo il filo del discorso.")) return;
    await api("/api/nuova-conversazione", { json: { brand: S.brand } }); await loadThread(); refresh();
  };
  $("#btnSystem").onclick = systemSheet;
  $("#sheetClose").onclick = closeSheet;
  $("#sheet").onclick = e => { if (e.target.id === "sheet") closeSheet(); };
}

(async function init() {
  S.speakAll = !!localStorage.getItem("speakAll");
  bind();
  tickClock(); setInterval(tickClock, 15000);
  await refresh();
  await loadThread();
  connectEvents();
  if ("speechSynthesis" in window) speechSynthesis.getVoices();
})();
