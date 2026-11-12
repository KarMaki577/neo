/* Dashboard dell'assistente: chat, voce, brand, fasi, task, file. Nessuna libreria esterna: funziona offline. */
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const S = {
  state: null,          // ultimo /api/stato
  brand: "hub",         // brand visualizzato
  live: {},             // run in corso per brand: { runId, el, text, tools }
  speakAll: false,      // leggere ad alta voce anche le risposte scritte
  lastVia: {},          // brand -> "voce" | "testo" dell'ultimo messaggio inviato
  speaking: false,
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
  toast._h = setTimeout(() => t.classList.add("hidden"), 4200);
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Markdown essenziale e sicuro (prima si fa l'escape, poi si applica la formattazione)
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
  while (i < lines.length) {
    let l = lines[i];
    if (/^```/.test(l)) {
      const buf = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
      i++; out.push(`<pre><code>${buf.join("\n")}</code></pre>`); continue;
    }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|[\s:\-|]+\|\s*$/.test(lines[i + 1])) {
      const row = r => r.trim().replace(/^\||\|$/g, "").split("|").map(c => inline(c.trim()));
      const head = row(l); i += 2; const body = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) body.push(row(lines[i++]));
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
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*([-*+]|\d+[.)])\s+|&gt;)/.test(lines[i]) &&
           !/^\s*\|.*\|\s*$/.test(lines[i])) buf.push(inline(lines[i++]));
    out.push(`<p>${buf.join("<br>")}</p>`);
  }
  return out.join("");
}

function stripVoice(t) { return (t || "").replace(/\[\[\s*VOCE\s*:[\s\S]*?\]\]/gi, "").trim(); }

// ------------------------------------------------------------------ stato
async function refresh() {
  try {
    S.state = await api("/api/stato");
  } catch (e) { toast("Server non raggiungibile", "err"); return; }
  const st = S.state;
  document.title = st.nome;
  $("#appName").textContent = st.nome;
  $("#appSub").textContent = st.utente ? `al servizio di ${st.utente}` : "centrale operativa";
  if (!S._init) { S.brand = st.brand_attivo || "hub"; S._init = true; }
  renderMode(); renderBrands(); renderPhases(); renderTasks(); renderSys(); renderWake(); renderHead();
  setOrb();
}

function brandInfo(slug = S.brand) {
  return (S.state?.brands || []).find(b => b.slug === slug);
}

function renderMode() {
  $$("#modeSeg button").forEach(b => b.classList.toggle("active", b.dataset.mode === S.state.cervello.modalita));
}

function renderBrands() {
  const busy = S.state.cervello.occupato || [];
  const items = [{ slug: "hub", nome: "Hub", meta: "Visione d'insieme" }]
    .concat(S.state.brands.map(b => ({ slug: b.slug, nome: b.nome, meta: b.nicchia || `${b.progresso}% completato` })));
  $("#brandList").innerHTML = items.map(b => `
    <li data-slug="${esc(b.slug)}" class="${b.slug === S.brand ? "active" : ""}">
      <span class="b-ico">${b.slug === "hub" ? "◎" : esc(b.nome.slice(0, 2).toUpperCase())}</span>
      <span><div class="b-name ${busy.includes(b.slug) ? "busy" : ""}">${esc(b.nome)}</div><div class="b-meta">${esc(b.meta)}</div></span>
    </li>`).join("");
  $$("#brandList li").forEach(li => li.onclick = () => selectBrand(li.dataset.slug));
}

function renderPhases() {
  const b = brandInfo();
  $("#phasesBox").classList.toggle("hidden", !b);
  if (!b) return;
  $("#progressLabel").textContent = `${b.progresso}%`;
  $("#progressBar").style.width = `${b.progresso}%`;
  $("#phaseList").innerHTML = b.fasi.map(f => `
    <li class="${f.stato} ${f.id === b.fase_corrente ? "current" : ""}" data-id="${f.id}" title="Clicca per lavorare su questa fase">
      <span><div class="ph-name">${esc(f.nome)}</div>${f.nota ? `<div class="ph-note">${esc(f.nota)}</div>` : ""}</span>
    </li>`).join("");
  $$("#phaseList li").forEach(li => li.onclick = () => {
    const f = b.fasi.find(x => x.id === li.dataset.id);
    send(`Lavoriamo sulla fase "${f.nome}". Usa la skill "${f.id}", controlla cosa è già stato fatto nella cartella del brand e dimmi da dove ripartiamo.`);
  });
}

function renderHead() {
  const b = brandInfo();
  $("#chatTitle").textContent = b ? b.nome : "Hub";
  $("#chatSub").textContent = b ? [b.nicchia || "nicchia da definire", b.handle].filter(Boolean).join(" · ") : "Visione d'insieme, idee, priorità e brief del giorno";
  $("#taskInput").placeholder = b ? `Nuovo task per ${b.nome}…` : "Nuovo task generale…";
}

function renderTasks() {
  const tasks = S.state.task || [];
  const mine = tasks.filter(t => t.brand === S.brand);
  const others = tasks.filter(t => t.brand !== S.brand && !t.fatto);
  const nameOf = slug => slug === "hub" ? "Hub" : (brandInfo(slug)?.nome || slug);
  const item = t => `
    <li class="${t.fatto ? "done" : ""}" data-brand="${esc(t.brand)}" data-id="${esc(t.id)}">
      <input type="checkbox" ${t.fatto ? "checked" : ""}>
      <span class="t-text">${esc(t.testo)}${t.scadenza ? `<div class="t-meta">entro ${esc(t.scadenza)}</div>` : ""}</span>
      <button class="t-del" title="Elimina">✕</button>
    </li>`;
  const sorted = [...mine].sort((a, b) => a.fatto - b.fatto);
  let html = sorted.length ? sorted.map(item).join("") : `<li class="muted small" style="background:none;border:0">Nessun task qui.</li>`;
  if (others.length) {
    html += `<div class="task-group">Altri brand</div>` + others.map(t => item({ ...t, testo: `${nameOf(t.brand)} — ${t.testo}` })).join("");
  }
  $("#taskList").innerHTML = html;
  $$("#taskList li[data-id]").forEach(li => {
    $("input", li).onchange = e => api(`/api/task/${li.dataset.brand}/${li.dataset.id}`, { method: "PATCH", json: { fatto: e.target.checked } }).then(refresh);
    $(".t-del", li).onclick = () => api(`/api/task/${li.dataset.brand}/${li.dataset.id}`, { method: "DELETE" }).then(refresh);
  });
}

function renderSys() {
  const st = S.state, v = st.voce, c = st.cervello;
  const row = (k, val, ok) => `<div class="row"><span>${k}</span><span class="${ok === undefined ? "" : ok ? "dot-ok" : "dot-ko"}">${esc(val)}</span></div>`;
  $("#sysInfo").innerHTML = [
    row("Cervello (Claude Code)", c.pronto ? "collegato" : "non trovato", c.pronto),
    row("Percorso", c.percorso || "—"),
    row("Modalità", c.modalita),
    row("Riconoscimento voce", v.stt ? "installato" : "manca", v.stt),
    row("Voce di risposta", v.tts ? "Edge TTS" : "voce di Windows", v.tts),
    row("Parola di attivazione", v.attivazione_disponibile ? (v.attivazione_accesa ? `in ascolto: "${v.parole[0]}"` : "spenta") : "manca", v.attivazione_disponibile),
    row("Stato voce", v.stato?.messaggio || v.stato?.stato || "—"),
    row("Workspace", st.workspace),
    row("Versione", st.versione),
    `<label class="row" style="cursor:pointer"><span>Leggi ad alta voce anche le risposte scritte</span><input type="checkbox" id="speakAll" ${S.speakAll ? "checked" : ""}></label>`,
    `<button class="btn" id="btnSkills">Aggiorna skill dal modello</button>`,
  ].join("");
  $("#speakAll").onchange = e => { S.speakAll = e.target.checked; localStorage.setItem("speakAll", S.speakAll ? "1" : ""); };
  $("#btnSkills").onclick = async () => {
    if (!confirm("Sovrascrive le skill e CLAUDE.md del workspace con la versione del programma. I tuoi brand non vengono toccati. Procedo?")) return;
    const r = await api("/api/aggiorna-skill", { json: {} }); toast(`Aggiornati ${r.aggiornati.length} file`);
  };
}

function renderWake() {
  const v = S.state.voce;
  const btn = $("#btnWake");
  btn.classList.toggle("on", !!v.attivazione_accesa);
  btn.textContent = v.attivazione_accesa ? `🎙 Ascolto: "${v.parole[0]}"` : "🎙 Ascolto: spento";
}

function setOrb() {
  const orb = $("#orb");
  const busy = (S.state?.cervello?.occupato || []).length > 0;
  const vs = S.state?.voce?.stato?.stato;
  orb.className = "orb" + (S.speaking ? " speaking" : busy ? " working" : (vs === "comando" || vs === "trascrivo") ? " listening" : "") +
    (S.state && !S.state.cervello.pronto ? " off" : "");
}

// ------------------------------------------------------------------ chat
async function selectBrand(slug) {
  S.brand = slug;
  await api("/api/brand-attivo", { json: { brand: slug } }).catch(() => {});
  await refresh();
  await loadHistory();
}

async function loadHistory() {
  const box = $("#messages");
  const data = await api(`/api/cronologia?brand=${encodeURIComponent(S.brand)}`);
  box.innerHTML = "";
  if (!data.messaggi.length) welcome();
  data.messaggi.forEach(m => addMessage(m.ruolo, m.testo, m));
  const live = S.live[S.brand];
  if (live) { live.el = addMessage("assistente", "", { live: true }); paintLive(live); }
  updateComposer();
  box.scrollTop = box.scrollHeight;
}

function welcome() {
  const st = S.state, b = brandInfo();
  const ideas = b ? [
    "Dove siamo arrivati con questo brand?",
    "Valutiamo 5 nicchie per questo brand",
    "Prepara i contenuti di oggi",
    "Cosa manca per lanciare?",
  ] : [
    "Crea un nuovo brand e partiamo dalla nicchia",
    "Proponimi 10 nicchie per prodotti digitali in Italia",
    "Fammi il brief del giorno",
    "Cosa sai fare e come lavoriamo insieme?",
  ];
  const w = document.createElement("div");
  w.className = "welcome";
  w.innerHTML = `<h2>${esc(b ? b.nome : `Ciao${st.utente ? " " + st.utente : ""}, sono ${st.nome}`)}</h2>
    <div>${b ? "Scrivi, parla o clicca una fase a sinistra." : `Scrivi qui, tieni premuto Ctrl+Spazio per parlare${st.voce.attivazione_accesa ? `, oppure dì "${esc(st.nome)}"` : ""}.`}</div>
    <div class="chips">${ideas.map(t => `<button class="chip">${esc(t)}</button>`).join("")}</div>`;
  $("#messages").appendChild(w);
  $$(".chip", w).forEach(c => c.onclick = () => c.textContent.startsWith("Crea un nuovo brand") ? newBrand() : send(c.textContent));
}

function addMessage(role, text, meta = {}) {
  $(".welcome")?.remove();
  const el = document.createElement("div");
  el.className = `msg ${role}` + (meta.errore ? " error" : "");
  if (role === "utente") {
    el.innerHTML = (meta.via === "voce" ? `<div class="via">🎙 detto a voce</div>` : "") + `<div class="md">${md(text)}</div>`;
  } else if (role === "sistema") {
    el.textContent = text;
  } else {
    el.innerHTML = `<div class="tools"></div><div class="md body">${meta.live ? '<span class="typing"><span></span><span></span><span></span></span>' : md(stripVoice(text))}</div>`;
    if (meta.errore) el.insertAdjacentHTML("beforeend", `<div class="err">⚠ ${esc(meta.errore)}</div>`);
    if (meta.bloccati?.length) appendDenied(el, meta.bloccati, false);
    if (meta.voce) appendSpoken(el, meta.voce);
  }
  $("#messages").appendChild(el);
  $("#messages").scrollTop = $("#messages").scrollHeight;
  return el;
}

function appendSpoken(el, voice) {
  const s = document.createElement("div");
  s.className = "spoken";
  s.title = "Clicca per riascoltare";
  s.textContent = "🔊 " + voice;
  s.onclick = () => speak(voice);
  el.appendChild(s);
}

function appendDenied(el, denied, actionable = true) {
  const d = document.createElement("div");
  d.className = "denied";
  d.innerHTML = `<strong>Serve il tuo ok</strong> — in modalità Guidata ho bloccato:<ul>${denied.map(x => `<li>${esc(x.dettaglio || x.tool)}</li>`).join("")}</ul>` +
    (actionable ? `<button class="btn small">Consenti e prosegui (Autonomo per questa richiesta)</button>` : "");
  const btn = $("button", d);
  if (btn) btn.onclick = () => { btn.disabled = true; send("Ti do il permesso: procedi con le operazioni che erano state bloccate.", { modalita: "autonomo" }); };
  el.appendChild(d);
}

function paintLive(live) {
  if (!live.el) return;
  $(".tools", live.el).innerHTML = live.tools.slice(-8).map(t => `<div class="tool ${t.sub ? "sub" : ""}">${esc(t.detail)}</div>`).join("");
  const body = $(".body", live.el);
  const text = stripVoice(live.text);
  body.innerHTML = text ? md(text) : '<span class="typing"><span></span><span></span><span></span></span>';
  const box = $("#messages");
  if (box.scrollHeight - box.scrollTop - box.clientHeight < 200) box.scrollTop = box.scrollHeight;
}

async function send(text, extra = {}) {
  text = (text || "").trim();
  if (!text) return;
  const via = extra.via || "testo";
  S.lastVia[S.brand] = via;
  try {
    await api("/api/chat", { json: { testo: text, brand: S.brand, via, ...extra } });
    $("#input").value = ""; autosize();
  } catch (e) { toast(e.message, "warn"); }
}

function updateComposer() {
  const running = !!S.live[S.brand];
  $("#btnStop").classList.toggle("hidden", !running);
  $("#btnSend").disabled = running;
}

// ------------------------------------------------------------------ eventi live
function connectEvents() {
  const es = new EventSource("/api/eventi");
  es.onmessage = ev => {
    let e; try { e = JSON.parse(ev.data); } catch { return; }
    handleEvent(e);
  };
  es.onerror = () => { setTimeout(() => { if (es.readyState === 2) connectEvents(); }, 3000); };
}

function handleEvent(e) {
  switch (e.type) {
    case "run_start": {
      S.live[e.brand] = { runId: e.run_id, text: "", tools: [], el: null };
      if (e.brand === S.brand) {
        addMessage("utente", e.text, { via: e.via });
        S.live[e.brand].el = addMessage("assistente", "", { live: true });
      }
      if (e.via === "voce") S.lastVia[e.brand] = "voce";
      updateComposer(); refresh();
      break;
    }
    case "delta": {
      const live = S.live[e.brand]; if (!live) break;
      live.text += e.text;
      if (e.brand === S.brand) paintLive(live);
      break;
    }
    case "block_break": {
      const live = S.live[e.brand]; if (live && live.text && !live.text.endsWith("\n\n")) live.text += "\n\n";
      break;
    }
    case "tool": {
      const live = S.live[e.brand]; if (!live) break;
      live.tools.push({ detail: e.detail, sub: e.sub });
      if (e.brand === S.brand) paintLive(live);
      break;
    }
    case "run_end": {
      const live = S.live[e.brand];
      delete S.live[e.brand];
      if (e.brand === S.brand) {
        const el = live?.el || addMessage("assistente", "", {});
        $(".tools", el).innerHTML = (live?.tools || []).slice(-8).map(t => `<div class="tool ${t.sub ? "sub" : ""}">${esc(t.detail)}</div>`).join("");
        $(".body", el).innerHTML = md(e.text || (e.cancelled ? "_Interrotto._" : ""));
        if (e.error) { el.classList.add("error"); el.insertAdjacentHTML("beforeend", `<div class="err">⚠ ${esc(e.error)}</div>`); }
        if (e.denied?.length) appendDenied(el, e.denied, true);
        if (e.voice) appendSpoken(el, e.voice);
      } else if (!e.cancelled) {
        toast(`${brandInfo(e.brand)?.nome || "Hub"}: risposta pronta`);
      }
      const viaVoice = S.lastVia[e.brand] === "voce";
      if (!e.cancelled && !e.error && S.state?.voce?.leggi_risposte && (viaVoice || S.speakAll)) speak(e.voice || e.text);
      S.lastVia[e.brand] = "testo";
      updateComposer(); refresh();
      break;
    }
    case "voice_status": {
      if (S.state) S.state.voce.stato = { stato: e.stato, messaggio: e.messaggio };
      const banner = $("#voiceBanner");
      if (["comando", "trascrivo"].includes(e.stato)) { banner.textContent = "🎙 " + e.messaggio; banner.classList.remove("hidden"); }
      else banner.classList.add("hidden");
      if (e.stato === "comando") stopSpeaking();
      if (e.stato === "errore") toast(e.messaggio, "warn");
      if (e.stato === "in_ascolto" || e.stato === "spento") refreshSoon();
      setOrb();
      break;
    }
    case "voice_heard":
      if (e.note) toast(e.note);
      break;
    case "notice":
      toast(e.text, e.level || "");
      break;
    case "state_changed":
      refreshSoon();
      break;
  }
}

function refreshSoon() { clearTimeout(refreshSoon._h); refreshSoon._h = setTimeout(refresh, 250); }

// ------------------------------------------------------------------ voce in uscita
async function speak(text) {
  text = stripVoice(text);
  if (!text) return;
  stopSpeaking();
  S.speaking = true; setOrb();
  api("/api/voce", { json: { azione: "parlo" } }).catch(() => {});
  const done = () => {
    S.speaking = false; setOrb();
    api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {});
  };
  try {
    const res = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ testo: text }) });
    if (res.status === 200) {
      const blob = await res.blob();
      const p = $("#player");
      p.src = URL.createObjectURL(blob);
      p.onended = done; p.onerror = done;
      await p.play();
      return;
    }
  } catch { /* si passa alla voce del browser */ }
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
  if (S.speaking) { S.speaking = false; setOrb(); api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {}); }
}

// ------------------------------------------------------------------ voce in entrata (microfono del browser)
const Rec = { mr: null, chunks: [], stream: null };

async function startRec() {
  if (Rec.mr) return;
  stopSpeaking();
  try {
    Rec.stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, noiseSuppression: true, echoCancellation: true } });
  } catch { toast("Microfono non disponibile: controlla i permessi del browser", "warn"); return; }
  Rec.chunks = [];
  const type = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : "";
  Rec.mr = new MediaRecorder(Rec.stream, type ? { mimeType: type } : undefined);
  Rec.mr.ondataavailable = e => e.data.size && Rec.chunks.push(e.data);
  Rec.mr.onstop = onRecStop;
  Rec.mr.start();
  api("/api/voce", { json: { azione: "parlo" } }).catch(() => {}); // evita che la parola di attivazione scatti insieme
  $("#btnMic").classList.add("rec");
}

function stopRec() {
  if (!Rec.mr) return;
  Rec.mr.stop();
  Rec.stream.getTracks().forEach(t => t.stop());
  $("#btnMic").classList.remove("rec");
}

async function onRecStop() {
  const blob = new Blob(Rec.chunks, { type: Rec.mr.mimeType || "audio/webm" });
  Rec.mr = null;
  api("/api/voce", { json: { azione: "ho_finito" } }).catch(() => {});
  if (blob.size < 2000) return;
  $("#btnMic").classList.add("busy");
  try {
    const r = await api("/api/stt", { method: "POST", body: blob, headers: { "Content-Type": blob.type } });
    const text = (r.testo || "").trim();
    if (text) await send(text, { via: "voce" }); else toast("Non ho sentito niente, riprova");
  } catch (e) { toast(e.message, "warn"); }
  finally { $("#btnMic").classList.remove("busy"); }
}

// ------------------------------------------------------------------ azioni
async function newBrand() {
  openModal("Nuovo brand", `
    <div>Dagli un nome, anche provvisorio: lo cambiamo dopo la scelta della nicchia.</div>
    <input id="newBrandName" placeholder="es. Reselling Pro" autofocus>
    <button class="btn primary" id="newBrandOk">Crea e parti dalla nicchia</button>`);
  const go = async () => {
    const nome = $("#newBrandName").value.trim();
    if (!nome) return;
    try {
      const b = await api("/api/brand", { json: { nome } });
      closeModal();
      await selectBrand(b.slug);
      send(`Nuovo brand creato: "${nome}". Usa la skill "nicchia": fammi le domande che ti servono e partiamo con la scelta della nicchia.`);
    } catch (e) { toast(e.message, "warn"); }
  };
  $("#newBrandOk").onclick = go;
  $("#newBrandName").onkeydown = e => { if (e.key === "Enter") go(); };
  setTimeout(() => $("#newBrandName").focus(), 50);
}

async function loadFiles() {
  const files = await api(`/api/file?brand=${encodeURIComponent(S.brand)}`);
  if (!files.length) { $("#fileTree").innerHTML = `<div class="muted small" style="margin-top:10px">Ancora nessun documento.</div>`; return; }
  const groups = {};
  files.forEach(f => (groups[f.cartella] = groups[f.cartella] || []).push(f));
  $("#fileTree").innerHTML = Object.keys(groups).sort().map(g => `
    <div class="file-folder">📂 ${esc(g === "." ? "/" : g)}</div>
    ${groups[g].map(f => `<button class="file-item" data-p="${esc(f.percorso)}" title="${esc(f.percorso)}">${esc(f.nome)}</button>`).join("")}`).join("");
  $$(".file-item").forEach(b => b.onclick = () => previewFile(b.dataset.p));
}

async function previewFile(p) {
  const url = `/api/file/leggi?percorso=${encodeURIComponent(p)}`;
  if (/\.(png|jpe?g|webp|gif)$/i.test(p)) return openModal(p, `<img src="${url}">`);
  if (/\.pdf$/i.test(p)) return window.open(url, "_blank");
  try {
    const text = await api(url);
    openModal(p, /\.(md|txt)$/i.test(p) ? `<div class="md">${md(text)}</div>` : `<div class="md"><pre><code>${esc(text)}</code></pre></div>`);
  } catch (e) { toast(e.message, "warn"); }
}

function openModal(title, html) { $("#modalTitle").textContent = title; $("#modalBody").innerHTML = html; $("#modal").classList.remove("hidden"); }
function closeModal() { $("#modal").classList.add("hidden"); }

function autosize() { const t = $("#input"); t.style.height = "auto"; t.style.height = Math.min(t.scrollHeight, 200) + "px"; }

// ------------------------------------------------------------------ collegamenti UI
function bind() {
  $("#composer").onsubmit = e => { e.preventDefault(); send($("#input").value); };
  $("#input").addEventListener("input", autosize);
  $("#input").addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); if (!S.live[S.brand]) send($("#input").value); }
  });
  $("#btnStop").onclick = () => api("/api/stop", { json: { brand: S.brand } });
  $("#btnMic").onclick = () => (Rec.mr ? stopRec() : startRec());
  // Ctrl+Spazio tenuto premuto = parla
  document.addEventListener("keydown", e => { if (e.code === "Space" && e.ctrlKey && !e.repeat) { e.preventDefault(); startRec(); } });
  document.addEventListener("keyup", e => { if ((e.code === "Space" || e.key === "Control") && Rec.mr) stopRec(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") { closeModal(); stopSpeaking(); } });

  $$("#modeSeg button").forEach(b => b.onclick = async () => {
    if (b.dataset.mode === "autonomo" && !confirm("In modalità Autonoma può anche eseguire comandi sul PC (es. avviare il Carousel Builder). Attivo?")) return;
    await api("/api/modalita", { json: { modalita: b.dataset.mode } }); refresh();
  });
  $("#btnBrief").onclick = async () => {
    try { await selectBrand("hub"); await api("/api/brief", { json: {} }); } catch (e) { toast(e.message, "warn"); }
  };
  $("#btnNewChat").onclick = async () => {
    if (!confirm("Ricominciare la conversazione di questo brand? I documenti salvati restano, si perde solo il filo della chat.")) return;
    await api("/api/nuova-conversazione", { json: { brand: S.brand } }); loadHistory();
  };
  $("#btnWake").onclick = async () => {
    const on = S.state.voce.attivazione_accesa;
    try { await api("/api/voce", { json: { azione: on ? "spegni" : "accendi" } }); } catch (e) { toast(e.message, "warn"); }
    setTimeout(refresh, 600);
  };
  $("#btnNewBrand").onclick = newBrand;
  $("#btnOpenFolder").onclick = async () => {
    const r = await api("/api/apri-cartella", { json: { brand: S.brand } });
    if (!r.ok) toast(r.cartella);
  };
  $("#taskForm").onsubmit = async e => {
    e.preventDefault();
    const testo = $("#taskInput").value.trim(); if (!testo) return;
    await api("/api/task", { json: { brand: S.brand, testo } }); $("#taskInput").value = ""; refresh();
  };
  $$(".tab").forEach(t => t.onclick = () => {
    $$(".tab").forEach(x => x.classList.toggle("active", x === t));
    $$(".tab-body").forEach(b => b.classList.toggle("hidden", b.id !== `tab-${t.dataset.tab}`));
    if (t.dataset.tab === "file") loadFiles();
  });
  $("#modalClose").onclick = closeModal;
  $("#modal").onclick = e => { if (e.target.id === "modal") closeModal(); };
}

(async function init() {
  S.speakAll = !!localStorage.getItem("speakAll");
  bind();
  await refresh();
  await loadHistory();
  connectEvents();
  if ("speechSynthesis" in window) speechSynthesis.getVoices();
})();
