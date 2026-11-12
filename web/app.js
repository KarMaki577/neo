/* Neo — dashboard: conversazione, panoramica, documenti, voce. Nessuna libreria esterna. */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const S = {
  st: null,             // ultimo /api/stato
  brand: "hub",
  view: "chat",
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

// L'iride di Neo (usata nel pulsante voce, nell'accoglienza e come avatar)
function iris(cls = "") {
  return `<svg viewBox="0 0 60 60" class="presence ${cls}" aria-hidden="true">
    <circle cx="30" cy="30" r="27" class="v-halo"/><circle cx="30" cy="30" r="20" class="v-ring"/>
    <circle cx="30" cy="30" r="20" class="v-arc"/><circle cx="30" cy="30" r="8" class="v-core"/></svg>`;
}

// Colore stabile per le iniziali di ogni brand
function initials(name) { const w = name.trim().split(/\s+/); return (w.length > 1 ? w[0][0] + w[1][0] : name.slice(0, 2)).toUpperCase(); }

// ------------------------------------------------------------------ stato e intestazione
const brandInfo = (slug = S.brand) => (S.st?.brands || []).find(b => b.slug === slug);
const brandName = slug => slug === "hub" ? "Hub" : (brandInfo(slug)?.nome || slug);

async function refresh() {
  try { S.st = await api("/api/stato"); }
  catch { toast("Neo non risponde: è acceso?", "err"); return; }
  if (!S._init) { S.brand = S.st.brand_attivo || "hub"; S._init = true; }
  document.title = S.st.nome;
  renderRail(); renderHead(); renderJourney(); renderTasks(); renderMode(); renderPresence(); renderListenLine();
  if (S.view === "overview") renderOverview();
}

function renderRail() {
  const busy = S.st.cervello.occupato || [];
  const items = S.st.brands.map(b => {
    return `<button class="rail-item ${b.slug === S.brand ? "active" : ""} ${busy.includes(b.slug) ? "busy" : ""}" data-slug="${esc(b.slug)}"
      title="${esc(b.nome)}">${esc(initials(b.nome))}</button>`;
  }).join("");
  $("#railList").innerHTML = items;
  $("#railMark").classList.toggle("active", S.brand === "hub");
  $("#railMark").classList.toggle("busy", busy.includes("hub"));
  $$("#railList .rail-item").forEach(b => b.onclick = () => selectBrand(b.dataset.slug));
}

function renderHead() {
  const b = brandInfo();
  $("#title").textContent = b ? b.nome : S.st.nome;
  const n = S.st.brands.length;
  const parts = b ? [b.nicchia || "Nicchia ancora da scegliere", b.handle].filter(Boolean)
                  : [n ? `Visione d'insieme su ${n} brand, idee e priorità` : "Da qui parte tutto: crea il primo brand o chiedimi idee"];
  $("#subtitle").textContent = parts.join(", ");
  $("#taskInput").placeholder = b ? `Aggiungi un'attività per ${b.nome}` : "Aggiungi un'attività generale";
}

function renderMode() {
  $$("#modeSeg button").forEach(b => b.classList.toggle("active", b.dataset.mode === S.st.cervello.modalita));
}

function renderJourney() {
  const b = brandInfo();
  const block = $("#journeyBlock");
  if (!b) {
    // nell'hub il percorso mostra lo stato di ogni brand
    block.querySelector("h2").textContent = "Brand";
    $("#journey").innerHTML = S.st.brands.length ? S.st.brands.map(x => {
      const cur = x.fasi.find(f => f.id === x.fase_corrente);
      return `<li class="${x.progresso === 100 ? "fatto" : "in_corso"}" data-slug="${esc(x.slug)}"><span class="step">${x.progresso}</span>
        <span class="name">${esc(x.nome)}<span class="note">${esc(cur ? cur.nome : "")}</span></span></li>`;
    }).join("") : `<li class="da_fare" id="jNew"><span class="step">+</span><span class="name">Crea il primo brand<span class="note">Si parte dalla scelta della nicchia</span></span></li>`;
    $$("#journey li[data-slug]").forEach(li => li.onclick = () => selectBrand(li.dataset.slug));
    const jn = $("#jNew"); if (jn) jn.onclick = newBrand;
    return;
  }
  block.querySelector("h2").textContent = "Percorso";
  $("#journey").innerHTML = b.fasi.map((f, i) => `
    <li class="${f.stato} ${f.id === b.fase_corrente ? "current" : ""}" data-id="${f.id}" title="Lavora su questa fase">
      <span class="step">${f.stato === "fatto" ? "✓" : i + 1}</span>
      <span class="name">${esc(f.nome)}${f.nota ? `<span class="note">${esc(f.nota)}</span>` : ""}</span>
    </li>`).join("");
  $$("#journey li").forEach(li => li.onclick = () => workOnPhase(li.dataset.id));
}

function workOnPhase(id) {
  const b = brandInfo(); if (!b) return;
  const f = b.fasi.find(x => x.id === id);
  setView("chat");
  send(`Lavoriamo sulla fase "${f.nome}". Usa la skill "${f.id}", guarda cosa è già stato fatto nella cartella del brand e dimmi da dove ripartiamo.`);
}

function renderTasks() {
  const all = S.st.task || [];
  const mine = all.filter(t => t.brand === S.brand).sort((a, b) => a.fatto - b.fatto);
  const others = S.brand === "hub" ? all.filter(t => t.brand !== "hub" && !t.fatto) : [];
  const li = t => `<li class="${t.fatto ? "done" : ""}" data-brand="${esc(t.brand)}" data-id="${esc(t.id)}">
      <input type="checkbox" ${t.fatto ? "checked" : ""} aria-label="Fatto">
      <span class="t">${esc(t.testo)}${t.brand !== S.brand ? `<span class="who">${esc(brandName(t.brand))}</span>` : ""}${t.scadenza ? `<span class="who">entro ${esc(t.scadenza)}</span>` : ""}</span>
      <button class="x" title="Elimina" aria-label="Elimina">✕</button></li>`;
  const list = mine.concat(others);
  $("#tasks").innerHTML = list.length ? list.map(li).join("") : `<li class="empty">Niente in sospeso. Le attività che Neo ti assegna compaiono qui.</li>`;
  $$("#tasks li[data-id]").forEach(el => {
    $("input", el).onchange = e => api(`/api/task/${el.dataset.brand}/${el.dataset.id}`, { method: "PATCH", json: { fatto: e.target.checked } }).then(refresh);
    $(".x", el).onclick = () => api(`/api/task/${el.dataset.brand}/${el.dataset.id}`, { method: "DELETE" }).then(refresh);
  });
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
  $$(".presence").forEach(svg => svg.setAttribute("class", "presence " + st));
  const mic = $("#btnMic svg");
  if (mic) mic.setAttribute("class", "presence " + st);
}

function renderListenLine() {
  const v = S.st?.voce; if (!v) return;
  const vs = v.stato?.stato;
  let txt = "";
  if (Rec.mr) txt = "Ti ascolto. Clicca di nuovo o rilascia Ctrl+Spazio quando hai finito.";
  else if (vs === "comando" || vs === "trascrivo") txt = v.stato.messaggio;
  else if (S.live[S.brand]) txt = "Neo sta lavorando…";
  else if (v.attivazione_accesa) txt = `In ascolto: dì «${v.parole[0]}» per parlargli.`;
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
  $("#listenLine").textContent = "Trascrivo…";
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
  await refresh();
  if (S.view === "chat") await loadThread();
  if (S.view === "docs") await loadDocs();
}

async function loadThread() {
  const data = await api(`/api/cronologia?brand=${encodeURIComponent(S.brand)}`);
  const box = $("#thread");
  box.innerHTML = "";
  if (!data.messaggi.length && !S.live[S.brand]) hello();
  data.messaggi.forEach(m => addTurn(m.ruolo, m.testo, m));
  const live = S.live[S.brand];
  if (live) { live.el = addTurn("assistente", "", { live: true }); paintLive(live); }
  updateComposer();
  box.scrollTop = box.scrollHeight;
}

function hello() {
  const b = brandInfo(), st = S.st;
  const ideas = b ? [
    ["Riprendi da dove eravamo", "Dove siamo arrivati con questo brand? Riassumi e dimmi il prossimo passo."],
    ["Prepara i contenuti di oggi", "Usa la skill contenuti e prepara il pacchetto di oggi."],
    ["Cosa manca per vendere?", "Cosa manca a questo brand per iniziare a vendere? Elenca in ordine di priorità."],
  ] : [
    ["Crea il primo brand", null],
    ["Proponimi 10 nicchie", "Proponimi 10 nicchie per prodotti digitali in Italia con il mio profilo, poi valutiamo le migliori."],
    ["Brief di oggi", "Usa la skill oggi e preparami il brief del giorno."],
    ["Come lavoriamo insieme?", "Spiegami in breve cosa sai fare e come lavoriamo insieme, passo per passo."],
  ];
  const w = document.createElement("div");
  w.className = "hello";
  const voiceTip = st.voce.attivazione_accesa ? `, oppure dì «${esc(st.nome)}»` : "";
  w.innerHTML = `<div class="presence-big">${iris()}</div>
    <h2>${b ? esc(b.nome) : `Ciao${st.utente ? " " + esc(st.utente) : ""}.`}</h2>
    <p>${b ? "Scrivimi o parlami: riprendiamo dalla fase in corso, oppure scegline una dal percorso a destra."
           : `Sono ${esc(st.nome)}. Costruiamo insieme brand che vendono, dalla nicchia ai contenuti di ogni giorno. Scrivi qui, tieni premuto Ctrl+Spazio${voiceTip}.`}</p>
    <div class="starters">${ideas.map(([l, p]) => `<button class="starter" data-p="${esc(p || "")}">${esc(l)}</button>`).join("")}</div>`;
  $("#thread").appendChild(w);
  $$(".starter", w).forEach(c => c.onclick = () => c.dataset.p ? send(c.dataset.p) : newBrand());
  renderPresence();
}

function addTurn(role, text, meta = {}) {
  $(".hello")?.remove();
  const el = document.createElement("div");
  if (role === "utente") {
    el.className = "turn me";
    el.innerHTML = (meta.via === "voce" ? `<div class="via">Detto a voce</div>` : "") + `<div class="md">${md(text)}</div>`;
  } else if (role === "sistema") {
    el.className = "turn sys"; el.textContent = text;
  } else {
    el.className = "turn neo";
    el.innerHTML = `<div class="avatar">${iris()}</div><div class="content">
      <div class="slot-work"></div><div class="md body">${meta.live ? '<span class="dots"><span></span><span></span><span></span></span>' : md(stripVoice(text))}</div></div>`;
    const c = $(".content", el);
    if (meta.errore) c.insertAdjacentHTML("beforeend", `<div class="err">${esc(meta.errore)}</div>`);
    if (meta.bloccati?.length) appendAsk(c, meta.bloccati, false);
    if (meta.voce) appendSaid(c, meta.voce);
  }
  $("#thread").appendChild(el);
  $("#thread").scrollTop = $("#thread").scrollHeight;
  return el;
}

function workHTML(tools, running) {
  if (!tools.length) return "";
  if (running) return `<div class="now">${esc(tools[tools.length - 1].detail)}</div>`;
  return `<details class="work"><summary>Cosa ho fatto (${tools.length} ${tools.length === 1 ? "passo" : "passi"})</summary>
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
    (actionable ? `<button class="btn small primary">Consenti e continua</button>` : "");
  const btn = $("button", d);
  if (btn) btn.onclick = () => { btn.disabled = true; send("Ti do il permesso: procedi con le operazioni che erano state bloccate.", { modalita: "autonomo" }); };
  c.appendChild(d);
}

function paintLive(live) {
  if (!live.el) return;
  $(".slot-work", live.el).innerHTML = workHTML(live.tools, true);
  const text = stripVoice(live.text);
  $(".body", live.el).innerHTML = text ? md(text) : '<span class="dots"><span></span><span></span><span></span></span>';
  const box = $("#thread");
  if (box.scrollHeight - box.scrollTop - box.clientHeight < 220) box.scrollTop = box.scrollHeight;
}

async function send(text, extra = {}) {
  text = (text || "").trim();
  if (!text) return;
  S.lastVia[S.brand] = extra.via || "testo";
  if (S.view !== "chat") setView("chat");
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
}

// ------------------------------------------------------------------ panoramica
async function renderOverview() {
  const box = $("#overview");
  let d;
  try { d = await api(`/api/panoramica?brand=${encodeURIComponent(S.brand)}`); }
  catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  box.innerHTML = d.tipo === "hub" ? overviewHub(d) : overviewBrand(d);
  bindOverview(box, d);
}

function overviewHub(d) {
  const st = S.st;
  if (!d.brands.length) {
    return `<div class="hello"><div class="presence-big">${iris()}</div><h2>Ancora nessun brand.</h2>
      <p>Quando ne crei uno, qui vedi a colpo d'occhio a che punto è ogni brand, cosa c'è da fare oggi e i numeri della settimana.</p>
      <div class="starters"><button class="btn primary" data-act="new">Crea il primo brand</button></div></div>`;
  }
  const ringOf = p => {
    const c = 2 * Math.PI * 26, off = c * (1 - p / 100);
    return `<svg class="ring" viewBox="0 0 64 64"><circle class="bg" cx="32" cy="32" r="26"/><circle class="fg" cx="32" cy="32" r="26" stroke-dasharray="${c}" stroke-dashoffset="${off}"/>
      <text x="32" y="37" text-anchor="middle">${p}%</text></svg>`;
  };
  const cards = d.brands.map(b => {
    const cur = b.fasi.find(f => f.id === b.fase_corrente);
    return `<button class="bcard" data-slug="${esc(b.slug)}"><h4>${esc(b.nome)}</h4>
      <span class="niche">${esc(b.nicchia || "Nicchia da scegliere")}</span>${ringOf(b.progresso)}
      <span class="facts"><span>Fase: <b>${esc(cur ? cur.nome : "—")}</b></span><span><b>${b.task_aperti}</b> da fare</span>
      <span>${b.contenuti_oggi ? "<b>Contenuti di oggi pronti</b>" : "Contenuti di oggi da preparare"}</span></span></button>`;
  }).join("");
  const brief = d.brief_oggi
    ? `<div class="md">${md(stripVoice(d.brief_oggi))}</div>`
    : `<div class="empty-act">Il piano di oggi non è ancora pronto.<br><button class="btn primary" data-act="brief">Prepara il brief di oggi</button></div>`;
  return `<div class="ov-hero"><div><p class="lead">${greet()}${st.utente ? ", " + esc(st.utente) : ""}. Ecco come stanno i tuoi brand.</p>
      <p class="where">${d.brands.length} ${d.brands.length === 1 ? "brand attivo" : "brand attivi"}</p></div>
      <button class="btn" data-act="new">Nuovo brand</button></div>
    <div class="brand-cards">${cards}</div>
    <div class="grid"><section class="card span4"><h3>Piano di oggi</h3>${brief}</section>
      <section class="card span2"><h3>Da fare su tutti i brand</h3>${taskList(d.task)}</section></div>`;
}

function greet() { const h = new Date().getHours(); return h < 13 ? "Buongiorno" : h < 18 ? "Buon pomeriggio" : "Buonasera"; }

function taskList(tasks) {
  if (!tasks.length) return `<p class="muted">Nessuna attività aperta.</p>`;
  return `<ul class="list-plain">${tasks.slice(0, 8).map(t => `<li>${esc(t.testo)}<span class="meta">${esc(brandName(t.brand))}${t.scadenza ? ", entro " + esc(t.scadenza) : ""}</span></li>`).join("")}</ul>`;
}

function overviewBrand(d) {
  const b = d.brand;
  const cur = b.fasi.find(f => f.id === b.fase_corrente) || b.fasi[0];
  const track = `<div class="track">${b.fasi.map(f => `<button class="${f.stato}" data-phase="${f.id}" title="${esc(f.nome)}"><span class="bar"></span><span class="lbl">${esc(f.nome)}</span></button>`).join("")}</div>`;
  // numeri
  const m = d.metriche;
  let numbers;
  if (!m.disponibili) {
    numbers = `<div class="empty-act">Ancora nessun numero registrato. Quando l'account è attivo, incolla in chat gli insights di Instagram o le vendite: Neo li salva e qui compaiono reach, iscritti e vendite della settimana.
      <br><button class="btn" data-act="metrics">Registra i numeri di questa settimana</button></div>`;
  } else {
    const keys = [["vendite", "Vendite"], ["ricavi", "Ricavi (€)"], ["iscritti", "Iscritti"], ["commenti_keyword", "Commenti keyword"], ["reach", "Reach"]];
    numbers = `<div class="kpis">${keys.map(([k, label]) => {
      const now = m.ultimi7[k], prev = m.precedenti7[k];
      let delta = "", cls = "flat";
      if (now != null && prev) { const p = Math.round((now - prev) / prev * 100); delta = `${p > 0 ? "+" : ""}${p}% sulla settimana prima`; cls = p > 0 ? "up" : p < 0 ? "down" : "flat"; }
      else if (now != null) delta = "prima settimana registrata";
      return `<div class="kpi"><div class="v">${fmtNum(now)}</div><div class="k">${label}</div><div class="d ${cls}">${delta}</div></div>`;
    }).join("")}</div>${spark(m.serie, m.colonne.includes("vendite") ? "vendite" : m.colonne[0])}`;
  }
  const today = d.contenuti_oggi.length
    ? `<ul class="list-plain">${d.contenuti_oggi.map(f => `<li><button data-doc="brands/${esc(b.slug)}/07-contenuti/${esc(d.oggi)}/${esc(f)}">${esc(f)}</button></li>`).join("")}</ul>`
    : `<div class="empty-act">${["contenuti", "lancio", "crescita"].includes(b.fase_corrente) ? "Il pacchetto di oggi non c'è ancora." : "I contenuti giornalieri partono dalla fase 7. Intanto si costruiscono le basi."}
        <br><button class="btn" data-act="today">Prepara i contenuti di oggi</button></div>`;
  const decisions = d.decisioni.length
    ? `<ul class="list-plain">${d.decisioni.map(x => `<li>${esc(x.decisione)}<span class="meta">${esc(x.data)}${x.perche ? ", " + esc(x.perche) : ""}</span></li>`).join("")}</ul>`
    : `<p class="muted">Le scelte importanti che prendete insieme finiscono qui, con il perché.</p>`;
  const recent = d.recenti.length
    ? `<ul class="list-plain">${d.recenti.map(f => `<li><button data-doc="${esc(f.percorso)}">${esc(f.nome)}</button><span class="meta">${esc(f.cartella === "." ? "cartella principale" : f.cartella)}</span></li>`).join("")}</ul>`
    : `<p class="muted">Ancora nessun documento.</p>`;
  return `<div class="ov-hero"><div><p class="lead">Sei qui</p><p class="where">${esc(cur.nome)}</p></div>
      <button class="btn primary" data-phase="${cur.id}">Riprendi da qui</button></div>
    ${track}
    <div class="grid">
      <section class="card span6"><h3>Numeri degli ultimi 7 giorni</h3>${numbers}</section>
      <section class="card span2"><h3>Oggi</h3>${today}</section>
      <section class="card span2"><h3>Decisioni recenti</h3>${decisions}</section>
      <section class="card span2"><h3>Documenti recenti</h3>${recent}</section>
    </div>`;
}

function spark(serie, key) {
  const vals = serie.map(p => p[key] || 0);
  const max = Math.max(...vals, 1);
  const w = 600, h = 70;
  const pts = vals.map((v, i) => [i * (w / (vals.length - 1)), h - 4 - (v / max) * (h - 10)]);
  const line = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" role="img" aria-label="Andamento ${esc(key)} ultimi 28 giorni">
    <defs><linearGradient id="sparkFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".35"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>
    <path class="area" d="${line} L ${w} ${h} L 0 ${h} Z"/><path class="line" d="${line}"/></svg>
    <div class="muted" style="font-size:12.5px;margin-top:4px">Andamento ${esc(key.replace("_", " "))} negli ultimi 28 giorni</div>`;
}

function bindOverview(box) {
  $$("[data-slug]", box).forEach(b => b.onclick = () => selectBrand(b.dataset.slug));
  $$("[data-phase]", box).forEach(b => b.onclick = () => workOnPhase(b.dataset.phase));
  $$("[data-doc]", box).forEach(b => b.onclick = async () => { setView("docs"); await openDoc(b.dataset.doc); });
  $$("[data-act]", box).forEach(b => b.onclick = () => {
    const a = b.dataset.act;
    if (a === "new") newBrand();
    else if (a === "brief") brief();
    else if (a === "today") send("Usa la skill contenuti e prepara il pacchetto di contenuti di oggi.");
    else if (a === "metrics") send("Voglio registrare i numeri di questa settimana. Dimmi esattamente quali dati prendere da Instagram e dagli altri strumenti, poi li salvi in 09-crescita/metriche.csv.");
  });
}

// ------------------------------------------------------------------ documenti
async function loadDocs() {
  try { S.docs = await api(`/api/file?brand=${encodeURIComponent(S.brand)}`); } catch { S.docs = []; }
  drawDocTree();
  if (S.docActive && S.docs.some(f => f.percorso === S.docActive)) openDoc(S.docActive);
  else $("#docPreview").innerHTML = S.docs.length
    ? `<p class="muted">Scegli un documento dalla lista.</p>`
    : `<p class="muted">Qui finiscono ricerche, prodotti, offerte e contenuti di ${esc(brandName(S.brand))}. Ancora vuoto: inizia una fase dal percorso e Neo salverà qui il lavoro.</p>`;
}

function drawDocTree() {
  const q = ($("#docFilter").value || "").toLowerCase();
  const files = S.docs.filter(f => !q || f.percorso.toLowerCase().includes(q));
  const groups = {};
  files.forEach(f => (groups[f.cartella] = groups[f.cartella] || []).push(f));
  $("#docTree").innerHTML = Object.keys(groups).sort().map(g => `<div class="doc-folder">${esc(g === "." ? "Cartella principale" : g)}</div>` +
    groups[g].map(f => `<button class="doc-item ${f.percorso === S.docActive ? "active" : ""}" data-p="${esc(f.percorso)}" title="${esc(f.percorso)}">${esc(f.nome)}</button>`).join("")).join("") ||
    `<p class="muted" style="font-size:14px">Nessun documento${q ? " con questo nome" : ""}.</p>`;
  $$(".doc-item").forEach(b => b.onclick = () => openDoc(b.dataset.p));
}

async function openDoc(p) {
  S.docActive = p;
  if (!S.docs.length) { try { S.docs = await api(`/api/file?brand=${encodeURIComponent(S.brand)}`); } catch { /* */ } }
  drawDocTree();
  const url = `/api/file/leggi?percorso=${encodeURIComponent(p)}`;
  const head = `<div class="path">${esc(p)}</div>`;
  if (/\.(png|jpe?g|webp|gif)$/i.test(p)) { $("#docPreview").innerHTML = head + `<img src="${url}" alt="">`; return; }
  if (/\.pdf$/i.test(p)) { $("#docPreview").innerHTML = head + `<a class="btn" href="${url}" target="_blank">Apri il PDF</a>`; return; }
  try {
    const text = await api(url);
    $("#docPreview").innerHTML = head + (/\.(md|txt)$/i.test(p) ? `<div class="md">${md(text)}</div>` : `<div class="md"><pre><code>${esc(text)}</code></pre></div>`);
  } catch (e) { $("#docPreview").innerHTML = head + `<p class="muted">${esc(e.message)}</p>`; }
}

// ------------------------------------------------------------------ viste, sheet, azioni
function setView(v) {
  S.view = v;
  $$(".view-tab").forEach(t => t.classList.toggle("active", t.dataset.view === v));
  $$(".view").forEach(x => x.classList.toggle("hidden", x.id !== `view-${v}`));
  if (v === "overview") renderOverview();
  if (v === "docs") loadDocs();
  if (v === "chat") loadThread();
}

function sheet(title, html) { $("#sheetTitle").textContent = title; $("#sheetBody").innerHTML = html; $("#sheet").classList.remove("hidden"); }
function closeSheet() { $("#sheet").classList.add("hidden"); }

function newBrand() {
  sheet("Nuovo brand", `<p class="muted" style="margin:0">Un nome anche provvisorio: lo cambiamo dopo aver scelto la nicchia.</p>
    <input type="text" id="nbName" placeholder="Per esempio: Reselling Pro">
    <button class="btn primary" id="nbOk">Crea e scegliamo la nicchia</button>`);
  const go = async () => {
    const nome = $("#nbName").value.trim(); if (!nome) return;
    try {
      const b = await api("/api/brand", { json: { nome } });
      closeSheet();
      S.brand = b.slug; await refresh(); setView("chat");
      send(`Nuovo brand creato: "${nome}". Usa la skill "nicchia": fammi le domande che ti servono e partiamo dalla scelta della nicchia.`);
    } catch (e) { toast(e.message, "warn"); }
  };
  $("#nbOk").onclick = go;
  $("#nbName").onkeydown = e => { if (e.key === "Enter") go(); };
  setTimeout(() => $("#nbName").focus(), 50);
}

async function brief() {
  try { S.brand = "hub"; await api("/api/brand-attivo", { json: { brand: "hub" } }); await refresh(); setView("chat"); await api("/api/brief", { json: {} }); }
  catch (e) { toast(e.message, "warn"); }
}

// Temi 60/30/10: nero, colore secondario, accento luminoso
const THEMES = [
  { id: "brace", nome: "Brace", desc: "Nero, grafite, arancio neon", c: ["#0a0a0c", "#2a2d35", "#ff6a1a"] },
  { id: "volt", nome: "Volt", desc: "Nero, verde oliva scuro, giallo elettrico", c: ["#080a08", "#2b3327", "#ffd60a"] },
  { id: "impulso", nome: "Impulso", desc: "Nero, blu acciaio, rosso neon", c: ["#08090d", "#263347", "#ff2d55"] },
  { id: "neo", nome: "Neo", desc: "Nero, blu petrolio, ciano luminoso", c: ["#05070a", "#1f3340", "#00e5ff"] },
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
       <button class="btn" id="sysWake">${v.attivazione_accesa ? "Spegni l'ascolto" : "Accendi l'ascolto"}</button>
       <button class="btn" id="sysUpd">Cerca aggiornamenti</button>
       <button class="btn quiet" id="sysSkills">Aggiorna le skill dal modello</button>
     </div><p class="muted" id="sysMsg" style="font-size:14px"></p>`,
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
      $("#sysMsg").innerHTML = `${esc(r.messaggio)}:<br>${r.novita.map(esc).join("<br>")}<br><button class="btn primary small" id="sysApply" style="margin-top:10px">Aggiorna e riavvia Neo</button>`;
      $("#sysApply").onclick = async () => { await api("/api/aggiorna", { json: {} }); $("#sysMsg").textContent = "Aggiornamento in corso: la pagina si ricarica da sola."; };
    } catch (e) { $("#sysMsg").textContent = e.message; }
  };
  $("#sysSkills").onclick = async () => {
    if (!confirm("Sostituisce le skill e il manuale di Neo con la versione del programma. I tuoi brand e documenti non vengono toccati. Continuare?")) return;
    const r = await api("/api/aggiorna-skill", { json: {} }); $("#sysMsg").textContent = `Aggiornati ${r.aggiornati.length} file.`;
  };
}

function autosize() { const t = $("#input"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 220) + "px"; }

// ------------------------------------------------------------------ eventi dal server
function connectEvents() {
  const es = new EventSource("/api/eventi");
  es.onmessage = ev => { let e; try { e = JSON.parse(ev.data); } catch { return; } handle(e); };
  es.onerror = () => { if (es.readyState === 2) setTimeout(connectEvents, 3000); };
}

function handle(e) {
  switch (e.type) {
    case "hello":
      if (S.version && e.versione && e.versione !== S.version) location.reload(); // Neo è stato aggiornato
      S.version = e.versione || S.version;
      break;
    case "run_start":
      S.live[e.brand] = { runId: e.run_id, text: "", tools: [], el: null };
      if (e.via === "voce") S.lastVia[e.brand] = "voce";
      if (e.brand === S.brand && S.view === "chat") { addTurn("utente", e.text, { via: e.via }); S.live[e.brand].el = addTurn("assistente", "", { live: true }); }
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
      if (e.brand === S.brand && S.view === "chat") {
        const el = l?.el || addTurn("assistente", "", {});
        $(".slot-work", el).innerHTML = workHTML(l?.tools || [], false);
        $(".body", el).innerHTML = md(e.text || (e.cancelled ? "_Fermato._" : ""));
        const c = $(".content", el);
        if (e.error) c.insertAdjacentHTML("beforeend", `<div class="err">${esc(e.error)}</div>`);
        if (e.denied?.length) appendAsk(c, e.denied, true);
        if (e.voice) appendSaid(c, e.voice);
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

function refreshSoon() { clearTimeout(refreshSoon._h); refreshSoon._h = setTimeout(refresh, 250); }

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
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeSheet(); stopSpeaking(); } });
  $$("#modeSeg button").forEach(b => b.onclick = async () => {
    if (b.dataset.mode === "autonomo" && S.st.cervello.modalita !== "autonomo" &&
        !confirm("In modalità Autonoma Neo può anche eseguire programmi sul PC, per esempio il Carousel Builder. Attivarla?")) return;
    await api("/api/modalita", { json: { modalita: b.dataset.mode } }); refresh();
  });
  $("#btnBrief").onclick = brief;
  $("#btnNewChat").onclick = async () => {
    if (!confirm("Ricominciare la conversazione? I documenti restano: si azzera solo il filo del discorso.")) return;
    await api("/api/nuova-conversazione", { json: { brand: S.brand } }); loadThread();
  };
  $("#btnNewBrand").onclick = newBrand;
  $("#railMark").onclick = () => selectBrand("hub");
  $("#btnSystem").onclick = systemSheet;
  $("#btnOpenFolder").onclick = async () => { const r = await api("/api/apri-cartella", { json: { brand: S.brand } }); if (!r.ok) toast(r.cartella); };
  $("#docFilter").oninput = drawDocTree;
  $("#taskForm").onsubmit = async e => {
    e.preventDefault();
    const testo = $("#taskInput").value.trim(); if (!testo) return;
    await api("/api/task", { json: { brand: S.brand, testo } }); $("#taskInput").value = ""; refresh();
  };
  $$(".view-tab").forEach(t => t.onclick = () => setView(t.dataset.view));
  $("#sheetClose").onclick = closeSheet;
  $("#sheet").onclick = e => { if (e.target.id === "sheet") closeSheet(); };
}

(async function init() {
  S.speakAll = !!localStorage.getItem("speakAll");
  bind();
  await refresh();
  setView("chat");
  connectEvents();
  if ("speechSynthesis" in window) speechSynthesis.getVoices();
})();
