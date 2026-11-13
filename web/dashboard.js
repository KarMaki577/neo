/* Cruscotto: tutte le dashboard di un brand (o di tutti). Ogni riquadro esiste sempre: se il dato manca
   mostra "in attesa di dati" e si accende da solo quando arriva (il server avvisa a ogni cambio di file). */
"use strict";

const Dash = { open: false, data: null, period: 7, metric: "vendite", shown: {}, loading: false };
const DAY_NAMES = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

async function openDashboard() {
  $("#dash").classList.remove("hidden");
  Dash.open = true;
  await loadDashboard();
}
function closeDashboard() { $("#dash").classList.add("hidden"); Dash.open = false; }

async function loadDashboard() {
  if (Dash.loading) { Dash.again = true; return; }
  Dash.loading = true;
  try { Dash.data = await api(`/api/cruscotto?brand=${encodeURIComponent(S.brand)}`); renderDashboard(); }
  catch (e) { toast(e.message, "warn"); }
  Dash.loading = false;
  if (Dash.again) { Dash.again = false; loadDashboard(); }
}

const dv = (k, field) => k[field + Dash.period];
const fmtDay = iso => { const [, m, d] = iso.split("-"); return `${d}/${m}`; };
const fmtClock = ts => new Date(ts * 1000).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });
function fmtWhen(ts) {
  const d = new Date(ts * 1000), now = new Date();
  return d.toDateString() === now.toDateString() ? fmtClock(ts) : d.toLocaleDateString("it-IT", { day: "numeric", month: "short" }) + " " + fmtClock(ts);
}

// ------------------------------------------------------------------ grafici
function miniSpark(serie, w = 200, h = 34) {
  if (!serie) return `<svg class="mini ghost" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="M0 ${h - 8} L ${w} ${h - 8}"/></svg>`;
  const max = Math.max(...serie, 1);
  const pts = serie.map((v, i) => [i * (w / (serie.length - 1)), h - 3 - (v / max) * (h - 7)]);
  const l = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
  return `<svg class="mini" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path class="a" d="${l} L ${w} ${h} L 0 ${h} Z"/><path class="l" d="${l}"/></svg>`;
}

function bigChart(k, dates) {
  const W = 760, H = 250, L = 44, R = 12, T = 14, B = 28, iw = W - L - R, ih = H - T - B;
  const grid = [0, 1, 2, 3].map(i => `<line class="g" x1="${L}" x2="${W - R}" y1="${T + ih * i / 3}" y2="${T + ih * i / 3}"/>`).join("");
  const xl = dates.map((d, i) => (i % 7 === 6 || i === 0) ? `<text class="ax" x="${L + iw * i / (dates.length - 1)}" y="${H - 8}" text-anchor="middle">${fmtDay(d)}</text>` : "").join("");
  if (!k.serie) {
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento in attesa di dati">${grid}${xl}
      <path class="ghostline" d="M ${L} ${T + ih * 0.72} C ${L + iw * 0.25} ${T + ih * 0.7}, ${L + iw * 0.45} ${T + ih * 0.5}, ${L + iw * 0.62} ${T + ih * 0.46} S ${L + iw * 0.9} ${T + ih * 0.2}, ${W - R} ${T + ih * 0.22}"/>
      <text class="wait" x="${L + iw / 2}" y="${T + ih / 2 - 6}" text-anchor="middle">in attesa di dati</text>
      <text class="wait2" x="${L + iw / 2}" y="${T + ih / 2 + 16}" text-anchor="middle">appena registri ${esc(k.nome.toLowerCase())} l'andamento compare qui, da solo</text></svg>`;
  }
  const s = k.serie, max = Math.max(...s, 1), nice = niceMax(max);
  const X = i => L + iw * i / (s.length - 1), Y = v => T + ih - (v / nice) * ih;
  const line = s.map((v, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(v).toFixed(1)).join(" ");
  const yl = [0, 1, 2, 3].map(i => `<text class="ax" x="${L - 8}" y="${T + ih * i / 3 + 4}" text-anchor="end">${fmtNum(nice * (3 - i) / 3)}</text>`).join("");
  const band = Dash.period === 7 ? `<rect class="band" x="${X(21)}" y="${T}" width="${X(27) - X(21)}" height="${ih}"/>` : "";
  const dots = s.map((v, i) => v ? `<circle class="pt" cx="${X(i).toFixed(1)}" cy="${Y(v).toFixed(1)}" r="2.6"/>` : "").join("");
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Andamento ${esc(k.nome)} negli ultimi 28 giorni" data-l="${L}" data-iw="${iw}" data-w="${W}">
    ${grid}${band}${yl}${xl}<path class="area" d="${line} L ${W - R} ${T + ih} L ${L} ${T + ih} Z"/><path class="line" d="${line}"/>${dots}
    <line class="cross hidden" y1="${T}" y2="${T + ih}"/></svg><div class="chart-tip hidden"></div>`;
}
function niceMax(v) {
  if (v <= 3) return 3;
  const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
  return (n <= 1.5 ? 1.5 : n <= 3 ? 3 : n <= 6 ? 6 : 9) * p >= v ? (n <= 1.5 ? 1.5 : n <= 3 ? 3 : n <= 6 ? 6 : 9) * p : 12 * p;
}

function ring(pct, label, sub) {
  const c = 2 * Math.PI * 52, off = c * (1 - Math.min(100, Math.max(0, pct)) / 100);
  return `<svg class="goal-ring" viewBox="0 0 130 130" role="img" aria-label="${esc(label)}"><circle class="bg" cx="65" cy="65" r="52"/>
    <circle class="fg" cx="65" cy="65" r="52" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"/>
    <text class="rv" x="65" y="66" text-anchor="middle">${esc(label)}</text><text class="rs" x="65" y="86" text-anchor="middle">${esc(sub)}</text></svg>`;
}

// ------------------------------------------------------------------ riquadri
function kpiTiles(d) {
  return d.kpi.map(k => {
    const v = k.disponibile ? dv(k, "valore") : null, delta = dv(k, "delta");
    const dl = delta == null ? "" : `<span class="kt-delta ${delta > 0 ? "up" : delta < 0 ? "down" : ""}">${delta > 0 ? "▲" : delta < 0 ? "▼" : "■"} ${Math.abs(delta)}%</span>`;
    return `<button class="kpi-tile ${k.disponibile ? "" : "ghost"} ${k.id === Dash.metric ? "sel" : ""}" data-metric="${k.id}" title="Mostra l'andamento di ${esc(k.nome.toLowerCase())}">
      <div class="kt-top"><span class="kt-name">${esc(k.nome.toLowerCase())}</span>${dl}</div>
      <div class="kt-val">${v == null ? "—" : `<span class="count" data-key="${d.slug}-${k.id}-${Dash.period}" data-v="${v}">${fmtNum(v)}</span>`}${k.unita && v != null ? `<small>${k.unita}</small>` : ""}</div>
      ${miniSpark(k.serie)}
      <div class="kt-foot">${k.disponibile ? `ultimi ${Dash.period} giorni` : "in attesa di dati"}</div></button>`;
  }).join("");
}

function funnelBlock(d) {
  const first = d.funnel[0], base = first && dv(first, "valore");
  const ghostW = [100, 68, 44, 26];
  return d.funnel.map((f, i) => {
    const v = dv(f, "valore"), conv = dv(f, "conversione");
    const w = v != null && base ? Math.max(5, Math.min(100, (v / base) * 100)) : ghostW[i];
    return `<div class="fn-row ${v == null ? "ghost" : ""}">
      <div class="fn-top"><span>${esc(f.nome)}</span><b>${v == null ? "—" : fmtNum(v)}</b></div>
      <div class="fn-bar"><span style="width:${w}%"></span></div>
      ${i ? `<div class="fn-conv">${conv == null ? "passaggio in attesa di dati" : `${String(conv).replace(".", ",")}% dal passaggio prima`}</div>` : ""}</div>`;
  }).join("");
}

function calendarBlock(d) {
  const cells = d.calendario.map(c => {
    const cls = c.contenuti && c.numeri ? "both" : c.contenuti ? "cont" : c.numeri ? "num" : "";
    const tip = `${fmtDay(c.data)}: ${c.contenuti ? "contenuti preparati" : "nessun contenuto"}, ${c.numeri ? "numeri registrati" : "numeri mancanti"}`;
    return `<i class="cal ${cls} ${c.data === d.oggi ? "today" : ""}" title="${tip}"></i>`;
  }).join("");
  return `<div class="cal-head">${DAY_NAMES.map(n => `<span>${n}</span>`).join("")}</div><div class="cal-grid">${cells}</div>
    <div class="cal-legend"><span><i class="cal both"></i>contenuti e numeri</span><span><i class="cal cont"></i>solo contenuti</span><span><i class="cal num"></i>solo numeri</span></div>`;
}

function journeyBlock(d) {
  const b = d.brand, g = d.obiettivo;
  const track = `<div class="d-track">${d.fasi.map(f => `<button class="${f.stato}" data-phase="${f.id}" title="${esc(f.nome)}"><span></span><em>${esc(f.nome.split(" ")[0])}</em></button>`).join("")}</div>`;
  let goal;
  if (g) {
    const k = d.kpi.find(x => x.id === g.metrica), val = k && k.disponibile ? (k.valore7 || 0) : null;
    const pct = val == null ? 0 : Math.round(val / g.target * 100);
    goal = `<div class="goal">${ring(pct, val == null ? "—" : pct + "%", val == null ? "in attesa" : `${fmtNum(val)} di ${fmtNum(g.target)}`)}
      <div><div class="goal-name">${esc(g.etichetta)}</div><div class="muted">Traguardo: ${fmtNum(g.target)} ${esc((METRIC_LABEL[g.metrica] || g.metrica).toLowerCase())} in 7 giorni.</div>
      <button class="tiny" data-act="obiettivo">Cambia obiettivo</button></div></div>`;
  } else {
    goal = `<div class="goal">${ring(0, "—", "nessun traguardo")}
      <div><div class="goal-name">Obiettivo non impostato</div><div class="muted">Scegli un traguardo settimanale: diventa il numero grande al centro della plancia.</div>
      <button class="cmd-btn small" data-act="obiettivo">Imposta l'obiettivo</button></div></div>`;
  }
  return `<div class="d-prog"><b>${b.progresso}%</b> del percorso, fase <b>${esc((d.fasi.find(f => f.id === b.fase_corrente) || {}).nome || "")}</b></div>${track}${goal}`;
}

function compareBlock(d) {
  if (!d.confronto.length) {
    return `<div class="ghost-rows">${[1, 2, 3].map(() => `<div><span></span><span></span><span></span></div>`).join("")}</div>
      <p class="muted">Qui confronti i tuoi brand: percorso, vendite, ricavi e iscritti della settimana.</p>
      <button class="cmd-btn small" data-act="nuovo_brand">Crea il primo brand</button>`;
  }
  const cell = v => v == null ? `<td class="na">—</td>` : `<td>${fmtNum(v)}</td>`;
  return `<table class="d-table"><thead><tr><th>Brand</th><th>Percorso</th><th>Vendite</th><th>Ricavi €</th><th>Iscritti</th><th>Reach</th></tr></thead><tbody>
    ${d.confronto.map(r => `<tr data-slug="${esc(r.slug)}"><td><b>${esc(r.nome)}</b><small>${esc(r.fase)}</small></td>
      <td><span class="pbar"><span style="width:${Math.max(r.progresso, 2)}%"></span></span>${r.progresso}%</td>${cell(r.vendite7)}${cell(r.ricavi7)}${cell(r.iscritti7)}${cell(r.reach7)}</tr>`).join("")}
    </tbody></table><p class="muted" style="margin-top:8px">Numeri degli ultimi 7 giorni. Clicca un brand per aprire il suo cruscotto.</p>`;
}

function kpiDashBlock() {
  const k = S.ov?.kpi;
  if (!k) return `<p class="muted">Apri i KPI per la valutazione completa.</p><button class="tiny" data-act="kpi">Apri i KPI</button>`;
  return `<div class="kpi-dash"><span class="sym big">${esc(k.simbolo || "○")}</span><div><b>${k.punteggio == null ? "—" : k.punteggio}/100 · ${esc(k.voto || "")}</b>
    <p class="muted">${esc(k.testo || "")}</p></div></div><button class="tiny" data-act="kpi">Apri tutti i KPI con i range</button>`;
}

function missingBlock(d) {
  if (!d.mancanti.length) return `<p class="ok-line">Tutto collegato: i riquadri hanno dati aggiornati.</p>`;
  const act = { numeri: ["Registra i numeri", "numeri"], contenuti_csv: ["Chiedi a Neo", "contenuti_csv"], obiettivo: ["Imposta", "obiettivo"], nuovo_brand: ["Crea brand", "nuovo_brand"], apri_brand: ["", ""] };
  return `<ul class="miss">${d.mancanti.map(m => { const [l, a] = act[m.azione] || ["", ""]; return `<li><span>${esc(m.testo)}</span>${l ? `<button class="tiny" data-act="${a}">${l}</button>` : ""}</li>`; }).join("")}</ul>`;
}

function contentBlock(d) {
  if (!d.contenuti_top.length) {
    return `<div class="ghost-rows">${[1, 2, 3, 4].map(() => `<div><span></span><span></span><span></span></div>`).join("")}</div>
      <p class="muted">La classifica si riempie quando registri i risultati dei singoli post (reach, commenti con keyword, vendite).</p>`;
  }
  const n = v => v == null ? `<td class="na">—</td>` : `<td>${fmtNum(v)}</td>`;
  return `<table class="d-table"><thead><tr><th>Contenuto</th><th>Reach</th><th>Commenti</th><th>Vendite</th></tr></thead><tbody>
    ${d.contenuti_top.map(c => `<tr><td><b>${esc(c.titolo || c.formato)}</b><small>${esc([c.formato, c.data].filter(Boolean).join(", "))}</small></td>${n(c.reach ?? c.views)}${n(c.commenti_keyword)}${n(c.vendite)}</tr>`).join("")}</tbody></table>`;
}

function activityBlock(d) {
  if (!d.attivita.length) return `<p class="muted">Ancora nessun lavoro registrato. Ogni cosa che Neo fa (in chat, a voce o in automatico) compare qui.</p>`;
  const via = { voce: "voce", routine: "routine", inbox: "numeri", testo: "chat" };
  return `<ul class="act">${d.attivita.map(a => `<li class="${a.errore ? "err" : ""}"><span class="when">${fmtWhen(a.ts)}</span>
    <span class="what">${esc(a.etichetta || a.testo || "")}<small>${esc([via[a.via] || a.via, d.tipo === "hub" ? brandName(a.brand) : "", a.durata_s ? Math.max(1, Math.round(a.durata_s)) + " s" : "", (a.file || []).length ? a.file.length + " file" : "", a.errore ? "errore" : ""].filter(Boolean).join(", "))}</small></span></li>`).join("")}</ul>`;
}

function engineBlock(d) {
  const m = d.motore || { esecuzioni_oggi: 0, minuti_oggi: 0, file_oggi: 0, errori_oggi: 0, settimana: {} };
  const days = [...Array(7)].map((_, i) => { const x = new Date(); x.setDate(x.getDate() - (6 - i)); return x.toLocaleDateString("sv-SE"); });
  const vals = days.map(k => m.settimana[k] || 0), max = Math.max(...vals, 1);
  const next = d.routine.filter(r => r.attiva && r.prossima).sort((a, b) => a.prossima.localeCompare(b.prossima)).slice(0, 3);
  return `<div class="eng"><div><b class="count" data-key="eng-run" data-v="${m.esecuzioni_oggi}">${m.esecuzioni_oggi}</b><span>lavori oggi</span></div>
      <div><b>${String(m.minuti_oggi).replace(".", ",")}</b><span>minuti</span></div><div><b>${m.file_oggi}</b><span>file scritti</span></div><div><b class="${m.errori_oggi ? "bad" : ""}">${m.errori_oggi}</b><span>errori</span></div></div>
    <div class="eng-bars" title="Lavori negli ultimi 7 giorni">${vals.map((v, i) => `<i style="height:${Math.max(4, v / max * 100)}%" class="${v ? "" : "zero"}" title="${fmtDay(days[i])}: ${v}"></i>`).join("")}</div>
    <div class="eng-next">${d.coda.length ? `<div class="q">In coda: ${d.coda.map(c => esc(c.nome || c.tipo)).join(", ")}</div>` : ""}
      ${next.length ? next.map(r => `<div><span>${esc(r.nome)}</span><b>${new Date(r.prossima).toLocaleString("it-IT", { weekday: "short", hour: "2-digit", minute: "2-digit" })}</b></div>`).join("") : `<div class="muted">Nessuna routine accesa.</div>`}
      <button class="tiny" data-act="routine">Apri le routine</button></div>`;
}

// ------------------------------------------------------------------ disegno
function renderDashboard() {
  const d = Dash.data; if (!d) return;
  if (!d.kpi.find(k => k.id === Dash.metric)) Dash.metric = (d.kpi.find(k => k.id === (world().principale || "vendite")) || d.kpi[0]).id;
  const k = d.kpi.find(x => x.id === Dash.metric), dates = [...Array(28)].map((_, i) => { const x = new Date(d.oggi); x.setDate(x.getDate() - (27 - i)); return x.toISOString().slice(0, 10); });
  const isHub = d.tipo === "hub";
  $("#dashTitle").textContent = "Cruscotto";
  $("#dashSub").innerHTML = `<i class="live"></i>in diretta, aggiornato alle ${new Date().toLocaleTimeString("it-IT")}${d.ultimo_dato ? `, ultimi numeri del ${fmtDay(d.ultimo_dato)}` : ", nessun numero registrato"}`;
  $("#dashScope").innerHTML = [[hubSlug(), isEcom() ? "Tutti gli store" : "Tutti i brand"]].concat(worldBrands().map(b => [b.slug, b.nome]))
    .map(([s, n]) => `<button class="${s === d.slug ? "on" : ""}" data-scope="${esc(s)}">${esc(n)}</button>`).join("");
  $("#dashPeriod").innerHTML = [7, 28].map(p => `<button class="${p === Dash.period ? "on" : ""}" data-period="${p}">${p} giorni</button>`).join("");
  $("#dashBody").innerHTML = `
    <div class="d-kpis">${kpiTiles(d)}</div>
    <div class="d-grid">
      <section class="d-card c8"><h3>andamento <span>${esc(k.nome.toLowerCase())}, ultimi 28 giorni</span></h3><div class="chart-wrap">${bigChart(k, dates)}</div></section>
      <section class="d-card c4"><h3>imbuto <span>da chi ti vede a chi compra</span></h3>${funnelBlock(d)}</section>
      <section class="d-card c4"><h3>calendario <span>ultime 5 settimane</span></h3>${calendarBlock(d)}</section>
      <section class="d-card c4"><h3>${isHub ? (isEcom() ? "confronto store" : "confronto brand") : "percorso e obiettivo"}</h3>${isHub ? compareBlock(d) : journeyBlock(d)}</section>
      <section class="d-card c4"><h3>cosa manca <span>${d.mancanti.length || "niente"}</span></h3>${missingBlock(d)}
        <div class="dropzone" id="dashDrop"><b>Trascina qui uno screenshot degli insights</b><span>o un file con le vendite: Neo lo legge e aggiorna i numeri da solo.</span>
          <label class="tiny">Scegli un file<input type="file" id="dashFile" accept=".png,.jpg,.jpeg,.webp,.gif,.csv,.txt,.pdf" multiple hidden></label></div></section>
      ${isHub ? "" : isEcom() ? `<section class="d-card c6"><h3>valutazione kpi <span>7 giorni</span></h3>${kpiDashBlock()}</section>` : `<section class="d-card c6"><h3>contenuti migliori <span>per vendite e commenti</span></h3>${contentBlock(d)}</section>`}
      <section class="d-card ${isHub ? "c6" : "c3"}"><h3>attività <span>ultimi lavori</span></h3>${activityBlock(d)}</section>
      <section class="d-card ${isHub ? "c6" : "c3"}"><h3>motore <span>oggi</span></h3>${engineBlock(d)}</section>
    </div>`;
  bindDashboard(d, k, dates);
  countUp($("#dashBody"));
}

// i numeri scorrono dal valore precedente a quello nuovo
function countUp(root) {
  $$(".count", root).forEach(el => {
    const key = el.dataset.key, to = parseFloat(el.dataset.v), from = Dash.shown[key];
    Dash.shown[key] = to;
    if (from == null || from === to || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t0 = performance.now(), dur = 700;
    el.classList.add("bump");
    const step = now => {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      el.textContent = fmtNum(from + (to - from) * e);
      if (p < 1) requestAnimationFrame(step); else { el.textContent = fmtNum(to); setTimeout(() => el.classList.remove("bump"), 400); }
    };
    requestAnimationFrame(step);
  });
}

function bindDashboard(d, k, dates) {
  const body = $("#dashBody");
  $$("#dashScope [data-scope]").forEach(b => b.onclick = async () => { await selectBrand(b.dataset.scope); S.showStream = false; loadDashboard(); });
  $$("#dashPeriod [data-period]").forEach(b => b.onclick = () => { Dash.period = +b.dataset.period; renderDashboard(); });
  $$(".kpi-tile", body).forEach(b => b.onclick = () => { Dash.metric = b.dataset.metric; renderDashboard(); });
  $$("[data-phase]", body).forEach(b => b.onclick = () => { closeDashboard(); workOnPhase(b.dataset.phase); });
  $$("tr[data-slug]", body).forEach(r => r.onclick = async () => { await selectBrand(r.dataset.slug); loadDashboard(); });
  $$("[data-act]", body).forEach(b => b.onclick = () => dashAction(b.dataset.act));
  const file = $("#dashFile", body);
  if (file) file.onchange = () => { uploadNumbers([...file.files]); file.value = ""; };
  // mirino sul grafico
  const svg = $(".chart[data-l]", body), tip = $(".chart-tip", body);
  if (svg && k.serie) {
    const L = +svg.dataset.l, iw = +svg.dataset.iw, W = +svg.dataset.w, cross = $(".cross", svg);
    svg.onmousemove = e => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
      const i = Math.max(0, Math.min(27, Math.round((x - L) / iw * 27)));
      const cx = L + iw * i / 27;
      cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.classList.remove("hidden");
      tip.textContent = `${fmtDay(dates[i])}: ${fmtNum(k.serie[i])}${k.unita ? " " + k.unita : ""}`;
      tip.style.left = Math.min(r.width - 120, Math.max(0, cx / W * r.width - 50)) + "px";
      tip.classList.remove("hidden");
    };
    svg.onmouseleave = () => { cross.classList.add("hidden"); tip.classList.add("hidden"); };
  }
}

function dashAction(a) {
  if (a === "numeri") openNumbers();
  else if (a === "obiettivo") openGoal();
  else if (a === "nuovo_brand") { closeDashboard(); newBrand(); }
  else if (a === "routine") openRoutines();
  else if (a === "kpi") { closeDashboard(); openKpi(); }
  else if (a === "contenuti_csv") { closeDashboard(); send("Voglio registrare i risultati dei singoli contenuti pubblicati. Dimmi quali dati prendere da Instagram per ogni post e salvali in 09-crescita/contenuti.csv."); }
}

// ------------------------------------------------------------------ numeri: inserimento rapido e file
function openNumbers() {
  const brands = worldBrands();
  if (!brands.length) { toast(isEcom() ? "Crea prima uno store: i numeri appartengono a uno store." : "Crea prima un brand: i numeri appartengono a un brand."); return; }
  const cur = !isHub(S.brand) && brands.some(b => b.slug === S.brand) ? S.brand : brands[0].slug;
  const today = new Date().toLocaleDateString("sv-SE");
  const f = (id, label, hint) => `<label class="nf"><span>${label}<small>${hint}</small></span><input inputmode="decimal" data-k="${id}" placeholder="—"></label>`;
  sheet("Registra i numeri", `
    <div class="nf-top"><label>${isEcom() ? "Store" : "Brand"}<select id="numBrand">${brands.map(b => `<option value="${esc(b.slug)}" ${b.slug === cur ? "selected" : ""}>${esc(b.nome)}</option>`).join("")}</select></label>
      <label>Giorno<input type="date" id="numDate" value="${today}" max="${today}"></label></div>
    <div class="nf-grid">
      ${(world().colonne || []).length ? world().colonne.map(c => f(c.id, c.nome, c.hint)).join("") : `
      ${f("reach", "Reach", "account raggiunti")}${f("views", "Views", "visualizzazioni")}
      ${f("commenti_keyword", "Commenti keyword", "chi ha scritto la parola")}${f("follow", "Nuovi follower", "guadagnati nel giorno")}
      ${f("iscritti", "Iscritti", "email raccolte")}${f("vendite", "Vendite", "ordini")}${f("ricavi", "Ricavi €", "incasso")}`}
    </div>
    <p class="muted">Compila solo quello che hai: il resto resta in attesa. Se il giorno esiste già, viene aggiornato.</p>
    <div class="sys-actions"><button class="cmd-btn" id="numSave">Salva i numeri</button>
      <label class="cmd-btn ghost small" style="cursor:pointer">Oppure carica uno screenshot<input type="file" id="numFile" accept=".png,.jpg,.jpeg,.webp,.gif,.csv,.txt,.pdf" multiple hidden></label></div>`);
  $("#numSave").onclick = async () => {
    const valori = {};
    $$("#sheetBody [data-k]").forEach(i => { if (i.value.trim()) valori[i.dataset.k] = i.value.trim(); });
    try {
      await api("/api/metriche", { json: { brand: $("#numBrand").value, data: $("#numDate").value, valori } });
      closeSheet(); toast("Numeri salvati: il cruscotto si è aggiornato."); blip("ok");
    } catch (e) { toast(e.message, "warn"); }
  };
  $("#numFile").onchange = e => { uploadNumbers([...e.target.files], $("#numBrand").value); closeSheet(); };
}

async function uploadNumbers(files, brand) {
  brand = brand || S.brand;
  if (!files.length) return;
  if (isHub(brand)) {
    const brands = worldBrands();
    if (brands.length === 1) brand = brands[0].slug;
    else { toast(brands.length ? "Apri prima il brand a cui appartengono questi numeri." : "Crea prima un brand.", "warn"); return; }
  }
  let ok = 0;
  for (const f of files) {
    try {
      await api(`/api/inbox?brand=${encodeURIComponent(brand)}`, { method: "POST", body: f, headers: { "X-Nome-File": encodeURIComponent(f.name), "Content-Type": "application/octet-stream" } });
      ok++;
    } catch (e) { toast(`${f.name}: ${e.message}`, "warn"); }
  }
  if (ok) toast(`${ok} file ricevut${ok === 1 ? "o" : "i"}: Neo ${ok === 1 ? "lo" : "li"} legge appena è libero e aggiorna i numeri.`);
}

function openGoal() {
  if (isHub(S.brand)) { toast(isEcom() ? "L'obiettivo si imposta dentro uno store." : "L'obiettivo si imposta dentro un brand."); return; }
  const g = brandInfo()?.obiettivo || {};
  sheet("Obiettivo principale", `<p class="muted" style="margin:0 0 10px">Il traguardo settimanale di ${esc(brandName(S.brand))}: è il numero grande al centro della plancia.</p>
    <div class="nf-top"><label>Cosa misuri<select id="goalMetric">${(world().obiettivi || ["vendite", "ricavi", "iscritti", "commenti_keyword", "reach", "follow"]).map(m => `<option value="${m}" ${g.metrica === m ? "selected" : ""}>${METRIC_LABEL[m]}</option>`).join("")}</select></label>
      <label>Traguardo in 7 giorni<input id="goalTarget" inputmode="decimal" value="${g.target ?? ""}" placeholder="es. 30"></label></div>
    <label class="nf" style="margin-top:10px"><span>Nome<small>come lo vuoi leggere</small></span><input id="goalName" value="${esc(g.etichetta || "")}" placeholder="es. Vendite a settimana"></label>
    <div class="sys-actions"><button class="cmd-btn" id="goalSave">Salva</button>${g.target ? `<button class="cmd-btn ghost small" id="goalDel">Togli l'obiettivo</button>` : ""}</div>`);
  const save = async target => {
    const metrica = $("#goalMetric").value;
    try {
      await api("/api/obiettivo", { json: { brand: S.brand, metrica, target, etichetta: $("#goalName").value.trim() || `${METRIC_LABEL[metrica]} a settimana` } });
      closeSheet(); refresh();
    } catch (e) { toast(e.message, "warn"); }
  };
  $("#goalSave").onclick = () => save($("#goalTarget").value.trim());
  if ($("#goalDel")) $("#goalDel").onclick = () => save("");
}
