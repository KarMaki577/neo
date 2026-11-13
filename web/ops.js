/* Neo — sezioni operative: KPI con range e valutazione, CRM (kanban), Spedizioni e Sito dell'e-commerce. */
"use strict";

const Kpi = { open: false, data: null, giorni: 7 };
const Crm = { open: false, data: null, q: "", drag: null };
const Ship = { open: false, data: null, filtro: "tutti", q: "" };
const Site = { open: false, data: null };

const opsScope = () => S.brand;
const fmtEur = n => n == null ? "—" : Number(n).toLocaleString("it-IT", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
const fmtDate = d => d ? new Date(d.length === 10 ? d + "T12:00" : d).toLocaleDateString("it-IT", { day: "numeric", month: "short" }) : "";
const todayIso = () => new Date().toLocaleDateString("sv-SE");
// nome italiano + sigla inglese accanto + nome inglese sotto, in piccolo
const sigla = x => x ? ` <abbr class="sig">${esc(x)}</abbr>` : "";
const enName = x => x ? `<small class="en">${esc(x)}</small>` : "";
const labelEn = (nome, sig, en) => `<span class="lab">${esc(nome)}${sigla(sig)}</span>${enName(en)}`;

function scopeSeg(el, onPick, { withHub = true } = {}) {
  const items = (withHub ? [[hubSlug(), isEcom() ? "Tutti gli store" : "Tutti i brand"]] : []).concat(worldBrands().map(b => [b.slug, b.nome]));
  el.innerHTML = items.map(([s, n]) => `<button class="${s === S.brand ? "on" : ""}" data-scope="${esc(s)}">${esc(n)}</button>`).join("");
  $$("[data-scope]", el).forEach(b => b.onclick = async () => { await selectBrand(b.dataset.scope); onPick(); });
}

function openSpace(id) {
  closeDashboard(); closeRoutines(); closeStrix(); closeNetwork(); closeArchive(); closePalette();
  ["#kpiSpace", "#crmSpace", "#shipSpace", "#siteSpace"].forEach(s => { if (s !== id) $(s)?.classList.add("hidden"); });
  Kpi.open = id === "#kpiSpace"; Crm.open = id === "#crmSpace"; Ship.open = id === "#shipSpace"; Site.open = id === "#siteSpace";
  $(id).classList.remove("hidden");
}

// ================================================================== KPI
async function openKpi() { openSpace("#kpiSpace"); await loadKpi(); }
function closeKpi() { $("#kpiSpace")?.classList.add("hidden"); Kpi.open = false; }

async function loadKpi() {
  try { Kpi.data = await api(`/api/kpi?brand=${encodeURIComponent(opsScope())}&giorni=${Kpi.giorni}`); }
  catch (e) { $("#kpiBody").innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  renderKpi();
}

function rangeBar(k) {
  const [lo, hi] = k.range || [null, null];
  const v = k.valore;
  const pts = [lo, hi, v].filter(x => x != null);
  if (!pts.length) return "";
  let a = Math.min(...pts), b = Math.max(...pts);
  if (lo != null && hi != null) { const span = (hi - lo) || Math.abs(hi) || 1; a = Math.min(a, lo - span * 0.6); b = Math.max(b, hi + span * 0.6); }
  else if (lo != null) { const span = Math.abs(lo) || 1; a = Math.min(a, lo - span); b = Math.max(b, lo + span * 2); }
  else if (hi != null) { const span = Math.abs(hi) || 1; a = Math.min(a, 0); b = Math.max(b, hi + span); }
  if (k.unita === "%" || k.unita === "€" || k.unita === "gg" || k.unita === "×") a = Math.max(a, Math.min(0, ...pts));
  const pos = x => Math.max(0, Math.min(100, (x - a) / ((b - a) || 1) * 100));
  const z0 = lo == null ? 0 : pos(lo), z1 = hi == null ? 100 : pos(hi);
  return `<div class="rbar ${k.direzione}" aria-hidden="true"><span class="zone" style="left:${z0}%;width:${Math.max(1, z1 - z0)}%"></span>
    ${v != null ? `<span class="mark" style="left:${pos(v)}%"></span>` : ""}</div>`;
}

function kpiCard(k, hub) {
  return `<article class="kcard ${k.stato}" data-kid="${esc(k.id)}">
    <header><span class="ksym" title="${esc(k.etichetta)}">${esc(k.simbolo)}</span><h4>${labelEn(k.nome, k.sigla, k.nome_en)}</h4>
      ${k.range_personalizzato ? `<span class="kcustom" title="Range personalizzato">tuo</span>` : ""}</header>
    <div class="kval">${esc(k.valore_fmt)}</div>
    <div class="krange"><span>range ${esc(k.range_fmt)}</span><span>${k.direzione === "basso" ? "meno è meglio" : "più è meglio"}</span></div>
    ${rangeBar(k)}
    <p class="kdesc">${esc(k.descrizione)}</p>
    ${k.stato === "attesa" ? `<p class="khint">Servono: ${esc(k.servono)}</p>` : k.consiglio ? `<p class="kadv">${esc(k.consiglio)}</p>` : ""}
    ${hub ? "" : `<button class="tiny kedit" data-kedit="${esc(k.id)}">Modifica range</button>`}
  </article>`;
}

function renderKpi() {
  const d = Kpi.data; if (!d) return;
  const hub = isHub(d.slug), v = d.valutazione || {};
  $("#kpiSub").innerHTML = `<i class="live"></i>${esc(brandName(d.slug))}, ultimi ${d.giorni} giorni · ${isEcom() ? "e-commerce" : "prodotti digitali"}`;
  scopeSeg($("#kpiScope"), loadKpi);
  $("#kpiPeriod").innerHTML = [7, 28].map(p => `<button class="${p === Kpi.giorni ? "on" : ""}" data-p="${p}">${p} giorni</button>`).join("");
  $$("#kpiPeriod [data-p]").forEach(b => b.onclick = () => { Kpi.giorni = +b.dataset.p; loadKpi(); });
  const counts = {}; d.kpi.forEach(k => counts[k.stato] = (counts[k.stato] || 0) + 1);
  const legend = `<div class="klegend">${d.legenda.map(l => `<span class="${l.stato}"><b>${esc(l.simbolo)}</b> ${esc(l.etichetta)} <em>${counts[l.stato] || 0}</em></span>`).join("")}</div>`;
  const groups = d.gruppi.map(g => {
    const ks = d.kpi.filter(k => k.gruppo === g); if (!ks.length) return "";
    return `<section class="kgroup"><h3>${esc(g)} <span>${ks.length} kpi</span></h3><div class="kgrid">${ks.map(k => kpiCard(k, hub)).join("")}</div></section>`;
  }).join("");
  const byId = Object.fromEntries(d.kpi.map(k => [k.id, k]));
  const byName = Object.fromEntries(d.kpi.map(k => [k.nome, k]));
  const collo = v.collo ? byId[v.collo] : null;
  const verdict = `<section class="kverdict ${v.punteggio == null ? "wait" : ""}">
    <div class="kv-head"><span class="kv-sym">${esc(v.simbolo || "○")}</span>
      <div class="kv-score"><b>${v.punteggio == null ? "—" : v.punteggio}</b><small>/100</small></div>
      <div class="kv-title"><span>valutazione contestualizzata</span><h3>${esc(v.voto || "In attesa")}</h3><small>KPI valutati: ${esc(v.copertura || "")}</small></div></div>
    <p class="kv-text">${esc(v.testo || "")}</p>
    <div class="kv-cols">
      <div><h4>Collo di bottiglia</h4>${collo ? `<p><b><i class="sy">${esc(collo.simbolo)}</i> ${esc(collo.nome)}${sigla(collo.sigla)}</b>: ${esc(collo.valore_fmt)} (range ${esc(collo.range_fmt)})${enName(collo.nome_en)}</p>` : `<p class="muted">Nessun blocco evidente.</p>`}
        <h4>Punti forti</h4>${(v.forti || []).length ? `<ul>${v.forti.map(id => byId[id] ? `<li><i class="sy">${esc(byId[id].simbolo)}</i> ${esc(byId[id].nome)}${sigla(byId[id].sigla)} <em>${esc(byId[id].valore_fmt)}</em>${enName(byId[id].nome_en)}</li>` : "").join("")}</ul>` : `<p class="muted">Ancora nessun KPI sopra il range.</p>`}</div>
      <div><h4>Priorità</h4>${(v.priorita || []).length ? `<ol>${v.priorita.map(p => `<li><b><i class="sy">${esc(p.simbolo)}</i> ${esc(p.kpi)}${sigla(byName[p.kpi]?.sigla)}</b>${enName(byName[p.kpi]?.nome_en)}<span>${esc(p.azione)}</span></li>`).join("")}</ol>` : `<p class="muted">Nessuna priorità urgente.</p>`}
        ${(v.avvisi || []).length ? `<h4>Avvisi</h4><ul class="kwarn">${v.avvisi.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : ""}</div>
    </div>
    <div class="sys-actions"><button class="cmd-btn small" id="kpiAsk">Chiedi a Neo un'analisi approfondita</button>
      <button class="cmd-btn small ghost" id="kpiNums">Registra i numeri</button></div>
  </section>`;
  $("#kpiBody").innerHTML = legend + groups + verdict;
  $$("[data-kedit]", $("#kpiBody")).forEach(b => b.onclick = () => editRange(byId[b.dataset.kedit]));
  $("#kpiNums").onclick = openNumbers;
  $("#kpiAsk").onclick = () => {
    const crit = d.kpi.filter(k => ["critico", "attenzione"].includes(k.stato)).map(k => `${k.nome} ${k.valore_fmt} (range ${k.range_fmt})`).join("; ");
    closeKpi();
    send(`Analizza i KPI ${hub ? (isEcom() ? "di tutti gli store" : "di tutti i brand") : "di questo " + (isEcom() ? "store" : "brand")} degli ultimi ${d.giorni} giorni. Valutazione di Neo: ${v.voto} (${v.punteggio ?? "—"}/100). `
      + `${crit ? "Fuori range: " + crit + ". " : ""}Usa la skill ${isEcom() ? "ecom-crescita" : "crescita"}: dimmi il perché dei numeri, il collo di bottiglia e un piano d'azione concreto per questa settimana.`);
  };
}

function editRange(k) {
  if (!k) return;
  const [lo, hi] = k.range || [null, null];
  sheet(`Range: ${k.nome}${k.sigla ? " (" + k.sigla + ")" : ""}`, `${k.nome_en ? `<p class="en-line">${esc(k.nome_en)}</p>` : ""}<p class="muted" style="margin:0 0 10px">${esc(k.descrizione)} Unità: ${esc(k.unita || "numero")}, ${k.direzione === "basso" ? "meno è meglio" : "più è meglio"}.</p>
    <div class="nf-top"><label>Minimo<input id="rgLo" inputmode="decimal" value="${lo ?? ""}" placeholder="vuoto = nessuno"></label>
      <label>Massimo<input id="rgHi" inputmode="decimal" value="${hi ?? ""}" placeholder="vuoto = nessuno"></label></div>
    <p class="muted">Predefinito: ${esc((k.range_predefinito || []).map(x => x ?? "—").join(" – "))}. Nel range = ●, oltre nella direzione buona = ▲, appena fuori = ◐, molto fuori = ✕.</p>
    <div class="sys-actions"><button class="cmd-btn" id="rgSave">Salva il range</button>${k.range_personalizzato ? `<button class="cmd-btn ghost small" id="rgReset">Torna al predefinito</button>` : ""}</div>`);
  const save = async (min, max) => {
    try { Kpi.data = await api("/api/kpi/range", { json: { brand: Kpi.data.slug, id: k.id, min, max, giorni: Kpi.giorni } }); closeSheet(); renderKpi(); blip("ok"); refreshSoon(); }
    catch (e) { toast(e.message, "warn"); }
  };
  $("#rgSave").onclick = () => save($("#rgLo").value.trim().replace(",", "."), $("#rgHi").value.trim().replace(",", "."));
  if ($("#rgReset")) $("#rgReset").onclick = () => save("", "");
}

// ================================================================== CRM
async function openCrm() { openSpace("#crmSpace"); await loadCrm(); }
function closeCrm() { $("#crmSpace")?.classList.add("hidden"); Crm.open = false; }

async function loadCrm() {
  try { Crm.data = await api(`/api/crm?brand=${encodeURIComponent(opsScope())}`); }
  catch (e) { $("#crmBody").innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  renderCrm();
}

function crmMatch(c) {
  const q = Crm.q.trim().toLowerCase(); if (!q) return true;
  return [c.nome, c.email, c.handle, c.telefono, c.note, c.fonte, (c.tag || []).join(" "), (c.prodotti || []).join(" "), c.brand_nome].join(" ").toLowerCase().includes(q);
}

function crmCard(c, today) {
  const late = c.data_azione && c.data_azione <= today && c.stadio !== "perso";
  return `<article class="ccard" draggable="true" data-cid="${esc(c.id)}" data-brand="${esc(c.brand)}">
    <div class="cc-top"><b>${esc(c.nome || c.email || c.handle || "Senza nome")}</b>${c.valore ? `<span class="cc-val">${fmtEur(c.valore)}</span>` : ""}</div>
    <div class="cc-sub">${esc([c.handle, c.email].filter(Boolean).join(" · ") || c.telefono || "")}</div>
    ${c.prossima_azione || c.data_azione ? `<div class="cc-next ${late ? "late" : ""}">${late ? "⏰ " : "→ "}${esc(c.prossima_azione || "Ricontattare")}${c.data_azione ? ` <em>${esc(fmtDate(c.data_azione))}</em>` : ""}</div>` : ""}
    <div class="cc-tags">${c.brand_nome ? `<span class="cc-brand">${esc(c.brand_nome)}</span>` : ""}${c.fonte ? `<span>${esc(c.fonte)}</span>` : ""}${(c.tag || []).slice(0, 3).map(t => `<span>${esc(t)}</span>`).join("")}${c.acquisti ? `<span>${c.acquisti} ordin${c.acquisti === 1 ? "e" : "i"}</span>` : ""}</div>
  </article>`;
}

function renderCrm() {
  const d = Crm.data; if (!d) return;
  const hub = d.hub, r = d.riepilogo;
  $("#crmSub").innerHTML = `${esc(brandName(d.slug))} · ${r.contatti} ${r.contatti === 1 ? "contatto" : "contatti"}${r.scaduti ? ` · <b class="warn-t">${r.scaduti} follow-up scaduti</b>` : ""}`;
  scopeSeg($("#crmScope"), loadCrm);
  const list = d.contatti.filter(crmMatch);
  const tile = (k, v, sub = "", sig = "", en = "") => `<div class="otile"><span>${esc(k)}${sig ? ` <abbr class="sig">${esc(sig)}</abbr>` : ""}</span>${en ? `<em class="en">${esc(en)}</em>` : ""}<b>${v}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const stats = `<div class="otiles">${tile("Contatti", fmtNum(r.contatti), "", "", "Contacts")}
    ${tile("Clienti", fmtNum(r.clienti), r.conversione != null ? `conversione ${String(r.conversione).replace(".", ",")}%` : "", "CR", "Customers · Conversion Rate")}
    ${tile("Ricorrenti", fmtNum(r.ricorrenti), "", "RPR", "Repeat Customers")}${tile("Valore totale", fmtEur(r.valore), "", "", "Total Customer Revenue")}
    ${tile("Valore cliente", r.ltv ? fmtEur(r.ltv) : "—", "", "LTV", "Customer Lifetime Value")}
    ${tile("Da fare oggi", fmtNum(r.oggi || 0), r.scaduti ? `${r.scaduti} scaduti` : "", "", "Today's Follow-ups")}</div>`;
  const todo = d.azioni.length ? `<section class="crm-todo"><h3>da ricontattare <span>${d.azioni.length}</span></h3><ul>${d.azioni.slice(0, 8).map(c =>
      `<li data-cid="${esc(c.id)}" data-brand="${esc(c.brand)}"><b>${esc(c.nome || c.email || c.handle)}</b><span>${esc(c.prossima_azione || "Ricontattare")}</span><em>${esc(fmtDate(c.data_azione))}</em></li>`).join("")}</ul>
      <button class="tiny" id="crmMsgs">Prepara i messaggi con Neo</button></section>` : "";
  const cols = d.stadi.map(s => {
    const items = list.filter(c => c.stadio === s.id);
    const val = items.reduce((a, c) => a + (+c.valore || 0), 0);
    return `<div class="kcol" data-stadio="${esc(s.id)}"><header><b>${esc(s.nome)}${s.sigla ? ` <abbr class="sig">${esc(s.sigla)}</abbr>` : ""}</b><span>${items.length}${val ? " · " + fmtEur(val) : ""}</span>${s.en ? `<em class="en">${esc(s.en)}</em>` : ""}<small>${esc(s.desc)}</small></header>
      <div class="kcol-body">${items.map(c => crmCard(c, d.oggi)).join("") || `<p class="kempty">Trascina qui</p>`}</div></div>`;
  }).join("");
  $("#crmBody").innerHTML = stats + todo + `<div class="kanban">${cols}</div>`
    + (d.contatti.length ? "" : `<p class="muted crm-empty">Il CRM è vuoto. Aggiungi un contatto, importa un CSV (Shopify, Kit, ManyChat…) oppure chiedi a Neo di registrare i contatti dei DM. ${isEcom() ? "Gli ordini registrati in Spedizioni arrivano qui da soli." : ""}</p>`);
  bindCrm();
}

function bindCrm() {
  const body = $("#crmBody"), d = Crm.data;
  const find = (cid, brand) => d.contatti.find(c => c.id === cid && c.brand === brand);
  $$(".ccard", body).forEach(el => {
    el.onclick = () => editContact(find(el.dataset.cid, el.dataset.brand));
    el.ondragstart = e => { Crm.drag = { cid: el.dataset.cid, brand: el.dataset.brand }; el.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", el.dataset.cid); };
    el.ondragend = () => { el.classList.remove("dragging"); $$(".kcol", body).forEach(c => c.classList.remove("over")); };
  });
  $$(".kcol", body).forEach(col => {
    col.ondragover = e => { if (Crm.drag) { e.preventDefault(); col.classList.add("over"); } };
    col.ondragleave = () => col.classList.remove("over");
    col.ondrop = async e => {
      e.preventDefault(); col.classList.remove("over");
      const dr = Crm.drag; Crm.drag = null; if (!dr) return;
      const c = find(dr.cid, dr.brand); if (!c || c.stadio === col.dataset.stadio) return;
      c.stadio = col.dataset.stadio; renderCrm();
      try { await api(`/api/crm/${encodeURIComponent(dr.brand)}/${encodeURIComponent(dr.cid)}`, { method: "PATCH", json: { stadio: col.dataset.stadio } }); blip("tick"); }
      catch (err) { toast(err.message, "warn"); loadCrm(); }
    };
  });
  $$(".crm-todo li", body).forEach(li => li.onclick = () => editContact(find(li.dataset.cid, li.dataset.brand)));
  const m = $("#crmMsgs", body);
  if (m) m.onclick = () => { closeCrm(); send(`Usa la skill crm: prepara un messaggio personalizzato per ognuno dei contatti da ricontattare oggi ${d.hub ? (isEcom() ? "in tutti gli store" : "in tutti i brand") : "di questo " + (isEcom() ? "store" : "brand")}, nella voce del brand, e aggiorna la prossima azione nel CRM.`); };
}

function editContact(c) {
  const d = Crm.data; if (!d) return;
  const isNew = !c;
  c = c || { stadio: d.stadi[0].id, brand: d.hub ? (worldBrands()[0]?.slug || "") : d.slug };
  if (!c.brand) { toast(isEcom() ? "Crea prima uno store." : "Crea prima un brand."); return; }
  const opt = (arr, cur) => arr.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("");
  sheet(isNew ? "Nuovo contatto" : (c.nome || "Contatto"), `
    ${isNew && d.hub ? `<label class="nf"><span>${isEcom() ? "Store" : "Brand"}</span><select id="ctBrand">${opt(worldBrands().map(b => [b.slug, b.nome]), c.brand)}</select></label>` : ""}
    <div class="nf-top"><label>Nome<input id="ctNome" value="${esc(c.nome || "")}" placeholder="Nome e cognome"></label><label>Stadio<select id="ctStadio">${opt(d.stadi.map(s => [s.id, `${s.nome}${s.sigla ? " (" + s.sigla + ")" : ""}${s.en ? " · " + s.en : ""}`]), c.stadio)}</select></label></div>
    <div class="nf-top"><label>Instagram / handle<input id="ctHandle" value="${esc(c.handle || "")}" placeholder="@utente"></label><label>Email<input id="ctEmail" type="email" value="${esc(c.email || "")}"></label></div>
    <div class="nf-top"><label>Telefono<input id="ctTel" value="${esc(c.telefono || "")}"></label><label>Fonte<select id="ctFonte"><option value="">—</option>${opt(d.fonti.map(f => [f, f]), c.fonte)}</select></label></div>
    <div class="nf-top"><label>Valore €<input id="ctVal" inputmode="decimal" value="${c.valore || ""}" placeholder="0"></label><label>Tag<input id="ctTag" value="${esc((c.tag || []).join(", "))}" placeholder="vip, sconto"></label></div>
    <div class="nf-top"><label>Prossima azione<input id="ctNext" value="${esc(c.prossima_azione || "")}" placeholder="es. mandare il link dell'offerta"></label><label>Quando<input id="ctWhen" type="date" value="${esc(c.data_azione || "")}"></label></div>
    <label class="nf" style="margin-top:10px;align-items:start"><span>Note</span><textarea id="ctNote" rows="3">${esc(c.note || "")}</textarea></label>
    ${!isNew && (c.storico || []).length ? `<details class="ct-hist"><summary>Storico (${c.storico.length})</summary><ul>${c.storico.slice().reverse().map(h => `<li><em>${esc(fmtDate(h.data))}</em> ${esc(h.evento)}</li>`).join("")}</ul></details>` : ""}
    <div class="sys-actions"><button class="cmd-btn" id="ctSave">${isNew ? "Aggiungi" : "Salva"}</button>
      ${isNew ? "" : `<button class="cmd-btn ghost small" id="ctAsk">Scrivigli con Neo</button><button class="cmd-btn ghost small danger" id="ctDel">Elimina</button>`}</div>`);
  $("#ctSave").onclick = async () => {
    const f = { nome: $("#ctNome").value.trim(), stadio: $("#ctStadio").value, handle: $("#ctHandle").value.trim(), email: $("#ctEmail").value.trim(),
      telefono: $("#ctTel").value.trim(), fonte: $("#ctFonte").value, valore: $("#ctVal").value.trim().replace(",", ".") || 0,
      tag: $("#ctTag").value.split(",").map(t => t.trim()).filter(Boolean), prossima_azione: $("#ctNext").value.trim(), data_azione: $("#ctWhen").value, note: $("#ctNote").value };
    try {
      if (isNew) await api("/api/crm", { json: { brand: $("#ctBrand")?.value || c.brand, ...f } });
      else await api(`/api/crm/${encodeURIComponent(c.brand)}/${encodeURIComponent(c.id)}`, { method: "PATCH", json: f });
      closeSheet(); blip("ok"); loadCrm();
    } catch (e) { toast(e.message, "warn"); }
  };
  if (!isNew) {
    $("#ctDel").onclick = async () => { if (!confirm(`Eliminare ${c.nome || "questo contatto"} dal CRM?`)) return; await api(`/api/crm/${encodeURIComponent(c.brand)}/${encodeURIComponent(c.id)}`, { method: "DELETE" }); closeSheet(); loadCrm(); };
    $("#ctAsk").onclick = () => { closeSheet(); closeCrm(); send(`Usa la skill crm: scrivi un messaggio per ${c.nome || c.handle || c.email} (stadio: ${c.stadio}${c.prossima_azione ? ", prossima azione: " + c.prossima_azione : ""}${c.note ? ", note: " + c.note : ""}) nella voce del brand. Poi aggiorna la prossima azione nel CRM.`); };
  }
}

function crmImport() {
  const d = Crm.data; if (!d) return;
  const brand = d.hub ? (worldBrands()[0]?.slug || "") : d.slug;
  if (!brand) { toast("Crea prima un brand."); return; }
  sheet("Importa contatti da CSV", `<p class="muted" style="margin:0 0 10px">Va bene l'export di Shopify, Kit, ManyChat, Mailchimp o un foglio tuo: Neo riconosce le colonne (nome, email, telefono, instagram, tag…) e salta i doppioni.</p>
    ${d.hub ? `<label class="nf"><span>${isEcom() ? "Store" : "Brand"}</span><select id="ciBrand">${worldBrands().map(b => `<option value="${esc(b.slug)}">${esc(b.nome)}</option>`).join("")}</select></label>` : ""}
    <label class="nf"><span>Stadio per i nuovi</span><select id="ciStadio">${d.stadi.map(s => `<option value="${esc(s.id)}">${esc(s.nome)}${s.sigla ? " (" + esc(s.sigla) + ")" : ""}${s.en ? " · " + esc(s.en) : ""}</option>`).join("")}</select></label>
    <div class="sys-actions"><label class="cmd-btn" style="cursor:pointer">Scegli il file CSV<input type="file" id="ciFile" accept=".csv,.txt" hidden></label></div>`);
  $("#ciFile").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const r = await api(`/api/crm/importa?brand=${encodeURIComponent($("#ciBrand")?.value || brand)}&stadio=${encodeURIComponent($("#ciStadio").value)}`, { method: "POST", body: await f.text(), headers: { "Content-Type": "text/csv" } });
      closeSheet(); toast(`${r.aggiunti} contatti importati${r.doppioni ? `, ${r.doppioni} già presenti` : ""}.`); blip("ok"); loadCrm();
    } catch (err) { toast(err.message, "warn"); }
  };
}

function crmExport() {
  const d = Crm.data; if (!d) return;
  if (d.hub) { toast("Apri uno " + (isEcom() ? "store" : "brand") + " per esportare il suo CRM."); return; }
  const a = document.createElement("a"); a.href = `/api/crm/esporta?brand=${encodeURIComponent(d.slug)}`; a.download = `crm-${d.slug}.csv`; a.click();
}

// ================================================================== SPEDIZIONI
async function openShipments() {
  if (!isEcom()) { toast("Le spedizioni sono nel mondo e-commerce."); return; }
  openSpace("#shipSpace"); await loadShipments();
}
function closeShipments() { $("#shipSpace")?.classList.add("hidden"); Ship.open = false; }

async function loadShipments() {
  try { Ship.data = await api(`/api/spedizioni?brand=${encodeURIComponent(opsScope())}`); }
  catch (e) { $("#shipBody").innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  renderShipments();
}

const SHIP_FILTERS = [["tutti", "Tutti"], ["da_evadere", "Da evadere"], ["spedito", "In viaggio"], ["ritardo", "In ritardo"], ["problema", "Problemi"], ["consegnato", "Consegnati"], ["chiusi", "Resi e rimborsi"]];
function shipFilter(o) {
  const f = Ship.filtro;
  const ok = f === "tutti" || (f === "ritardo" ? (o.in_ritardo || o.fermo) : f === "chiusi" ? ["reso", "rimborsato", "annullato"].includes(o.stato) : o.stato === f);
  if (!ok) return false;
  const q = Ship.q.trim().toLowerCase(); if (!q) return true;
  return [o.numero, o.cliente, o.email, o.prodotto, o.tracking, o.corriere, o.brand_nome, o.note].join(" ").toLowerCase().includes(q);
}

function renderShipments() {
  const d = Ship.data; if (!d) return;
  const r = d.riepilogo, statoNome = Object.fromEntries(d.stati.map(s => [s.id, s.nome]));
  $("#shipSub").innerHTML = `${esc(brandName(d.slug))} · ${r.totale} ${r.totale === 1 ? "ordine" : "ordini"} · ritardo dopo ${d.impostazioni.soglia_ritardo} gg in viaggio, fermo dopo ${d.impostazioni.soglia_evasione} gg senza spedizione`;
  scopeSeg($("#shipScope"), loadShipments);
  $("#shipFilter").innerHTML = SHIP_FILTERS.map(([id, n]) => `<button class="${id === Ship.filtro ? "on" : ""}" data-f="${id}">${n}</button>`).join("");
  $$("#shipFilter [data-f]").forEach(b => b.onclick = () => { Ship.filtro = b.dataset.f; renderShipments(); });
  const tile = (k, v, cls = "", sub = "") => `<div class="otile ${cls}"><span>${esc(k)}</span><b>${v}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const stats = `<div class="otiles">
    ${tile("Da evadere", r.da_evadere, r.fermi ? "warn" : "", r.fermi ? `${r.fermi} fermi` : "pronti da spedire")}
    ${tile("In viaggio", r.spediti, "", r.ritardo_pct != null ? `${String(r.ritardo_pct).replace(".", ",")}% in ritardo` : "")}
    ${tile("In ritardo", r.in_ritardo, r.in_ritardo ? "bad" : "")}${tile("Problemi", r.problemi, r.problemi ? "bad" : "")}
    ${tile("Consegna media", r.tempo_medio != null ? String(r.tempo_medio).replace(".", ",") + " gg" : "—", "", "range 3–8 gg")}
    ${tile("Ordini 30 gg", r.ordini_periodo, "", fmtEur(r.valore_periodo))}</div>`;
  const list = d.ordini.filter(shipFilter);
  const rows = list.map(o => `<tr data-oid="${esc(o.id)}" data-brand="${esc(o.brand)}" class="${o.in_ritardo || o.fermo ? "late" : ""} ${o.stato === "problema" ? "prob" : ""}">
    <td>${esc(fmtDate(o.data))}</td><td><b>${esc(o.numero || "—")}</b>${o.brand_nome ? `<small>${esc(o.brand_nome)}</small>` : ""}</td>
    <td>${esc(o.cliente || "—")}<small>${esc(o.email || "")}</small></td><td>${esc(o.prodotto || "—")}${o.quantita > 1 ? ` <small>×${o.quantita}</small>` : ""}</td>
    <td class="num">${fmtEur(o.importo)}</td>
    <td><select class="ostato s-${esc(o.stato)}" data-stato aria-label="Stato">${d.stati.map(s => `<option value="${s.id}" ${s.id === o.stato ? "selected" : ""}>${esc(s.nome)}</option>`).join("")}</select></td>
    <td>${esc(o.corriere || "")}${o.tracking ? `<small>${o.tracking_url ? `<a href="${esc(o.tracking_url)}" target="_blank" rel="noopener" data-stop>${esc(o.tracking)} ↗</a>` : esc(o.tracking)}</small>` : ""}</td>
    <td class="num">${o.giorni_viaggio != null ? `${o.giorni_viaggio} gg in viaggio` : o.giorni_attesa != null ? `${o.giorni_attesa} gg in attesa` : o.giorni_consegna != null ? `consegnato in ${o.giorni_consegna} gg` : ""}
      ${o.in_ritardo ? `<em class="flag">ritardo</em>` : o.fermo ? `<em class="flag">fermo</em>` : ""}</td></tr>`).join("");
  $("#shipBody").innerHTML = stats + `<div class="otable-wrap">${list.length ? `<table class="otable"><thead><tr><th>Data</th><th>Ordine</th><th>Cliente</th><th>Prodotto</th><th class="num">Importo</th><th>Stato</th><th>Corriere / tracking</th><th class="num">Tempi</th></tr></thead><tbody>${rows}</tbody></table>`
    : `<p class="muted" style="padding:20px">${d.ordini.length ? "Nessun ordine con questo filtro." : "Nessun ordine ancora. Aggiungine uno, importa l'export ordini di Shopify (Ordini → Esporta → CSV) oppure chiedi a Neo di registrarli."}</p>`}</div>
    <div class="sys-actions"><button class="cmd-btn small" id="shipAsk">Chiedi a Neo di sbloccare gli ordini</button></div>`;
  const body = $("#shipBody");
  const find = (oid, brand) => d.ordini.find(o => o.id === oid && o.brand === brand);
  $$("tr[data-oid]", body).forEach(tr => {
    tr.onclick = e => { if (e.target.closest("select,[data-stop]")) return; editOrder(find(tr.dataset.oid, tr.dataset.brand)); };
    $("[data-stato]", tr).onchange = async e => {
      try { await api(`/api/spedizioni/${encodeURIComponent(tr.dataset.brand)}/${encodeURIComponent(tr.dataset.oid)}`, { method: "PATCH", json: { stato: e.target.value } }); blip("tick"); loadShipments(); }
      catch (err) { toast(err.message, "warn"); }
    };
  });
  $("#shipAsk").onclick = () => { closeShipments(); send(`Usa la skill ecom-spedizioni ${d.hub ? "su tutti gli store" : "su questo store"}: ordini fermi (${r.fermi}), in ritardo (${r.in_ritardo}) e con problemi (${r.problemi}). Dimmi cosa fare oggi e prepara i messaggi per fornitore e clienti.`); };
  void statoNome;
}

function editOrder(o) {
  const d = Ship.data; if (!d) return;
  const isNew = !o;
  o = o || { stato: "da_evadere", quantita: 1, data: todayIso(), brand: d.hub ? (worldBrands()[0]?.slug || "") : d.slug };
  if (!o.brand) { toast("Crea prima uno store."); return; }
  const opt = (arr, cur) => arr.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("");
  sheet(isNew ? "Nuovo ordine" : `Ordine ${o.numero || ""}`, `
    ${isNew && d.hub ? `<label class="nf"><span>Store</span><select id="odBrand">${opt(worldBrands().map(b => [b.slug, b.nome]), o.brand)}</select></label>` : ""}
    <div class="nf-top"><label>Numero<input id="odNum" value="${esc(o.numero || "")}" placeholder="#1001"></label><label>Data<input id="odData" type="date" value="${esc(o.data || "")}"></label></div>
    <div class="nf-top"><label>Cliente<input id="odCli" value="${esc(o.cliente || "")}"></label><label>Email<input id="odEmail" type="email" value="${esc(o.email || "")}"></label></div>
    <div class="nf-top"><label>Prodotto<input id="odProd" value="${esc(o.prodotto || "")}"></label><label>Quantità<input id="odQty" inputmode="numeric" value="${o.quantita || 1}"></label></div>
    <div class="nf-top"><label>Importo €<input id="odImp" inputmode="decimal" value="${o.importo || ""}"></label><label>Costo tuo €<input id="odCost" inputmode="decimal" value="${o.costo || ""}" placeholder="prodotto + spedizione"></label></div>
    <div class="nf-top"><label>Stato<select id="odStato">${opt(d.stati.map(s => [s.id, s.nome]), o.stato)}</select></label><label>Corriere<select id="odCorr"><option value="">—</option>${opt(d.corrieri.map(c => [c, c]), o.corriere)}</select></label></div>
    <div class="nf-top"><label>Tracking<input id="odTrack" value="${esc(o.tracking || "")}"></label><label>Spedito il<input id="odSped" type="date" value="${esc(o.data_spedizione || "")}"></label></div>
    <div class="nf-top"><label>Consegnato il<input id="odCons" type="date" value="${esc(o.data_consegna || "")}"></label><label>Indirizzo<input id="odAddr" value="${esc(o.indirizzo || "")}" placeholder="città, CAP"></label></div>
    <label class="nf" style="margin-top:10px;align-items:start"><span>Note</span><textarea id="odNote" rows="2">${esc(o.note || "")}</textarea></label>
    ${!isNew && (o.storico || []).length ? `<details class="ct-hist"><summary>Storico (${o.storico.length})</summary><ul>${o.storico.slice().reverse().map(h => `<li><em>${esc(fmtDate(h.data))}</em> ${esc(h.evento)}</li>`).join("")}</ul></details>` : ""}
    ${isNew ? `<p class="muted">Il cliente finisce anche nel CRM (cliente, poi ricorrente al secondo ordine).</p>` : ""}
    <div class="sys-actions"><button class="cmd-btn" id="odSave">${isNew ? "Registra l'ordine" : "Salva"}</button>
      ${!isNew && o.tracking_url ? `<a class="cmd-btn ghost small" href="${esc(o.tracking_url)}" target="_blank" rel="noopener">Traccia ↗</a>` : ""}
      ${isNew ? "" : `<button class="cmd-btn ghost small danger" id="odDel">Elimina</button>`}</div>`);
  $("#odSave").onclick = async () => {
    const f = { numero: $("#odNum").value.trim(), data: $("#odData").value, cliente: $("#odCli").value.trim(), email: $("#odEmail").value.trim(),
      prodotto: $("#odProd").value.trim(), quantita: $("#odQty").value.trim() || 1, importo: $("#odImp").value.trim().replace(",", ".") || 0,
      costo: $("#odCost").value.trim().replace(",", ".") || 0, stato: $("#odStato").value, corriere: $("#odCorr").value, tracking: $("#odTrack").value.trim(),
      data_spedizione: $("#odSped").value, data_consegna: $("#odCons").value, indirizzo: $("#odAddr").value.trim(), note: $("#odNote").value };
    try {
      if (isNew) await api("/api/spedizioni", { json: { brand: $("#odBrand")?.value || o.brand, ...f } });
      else await api(`/api/spedizioni/${encodeURIComponent(o.brand)}/${encodeURIComponent(o.id)}`, { method: "PATCH", json: f });
      closeSheet(); blip("ok"); loadShipments();
    } catch (e) { toast(e.message, "warn"); }
  };
  if (!isNew) $("#odDel").onclick = async () => { if (!confirm("Eliminare questo ordine?")) return; await api(`/api/spedizioni/${encodeURIComponent(o.brand)}/${encodeURIComponent(o.id)}`, { method: "DELETE" }); closeSheet(); loadShipments(); };
}

function shipImport() {
  const d = Ship.data; if (!d) return;
  const brand = d.hub ? (worldBrands()[0]?.slug || "") : d.slug;
  if (!brand) { toast("Crea prima uno store."); return; }
  sheet("Importa ordini", `<p class="muted" style="margin:0 0 10px">Su Shopify: Ordini → Esporta → CSV per Excel. Neo legge numero, data, cliente, prodotti, importo, evasione e tracking; gli ordini già presenti vengono saltati e i clienti finiscono nel CRM.</p>
    ${d.hub ? `<label class="nf"><span>Store</span><select id="oiBrand">${worldBrands().map(b => `<option value="${esc(b.slug)}">${esc(b.nome)}</option>`).join("")}</select></label>` : ""}
    <div class="sys-actions"><label class="cmd-btn" style="cursor:pointer">Scegli il file CSV<input type="file" id="oiFile" accept=".csv,.txt" hidden></label></div>`);
  $("#oiFile").onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const r = await api(`/api/spedizioni/importa?brand=${encodeURIComponent($("#oiBrand")?.value || brand)}`, { method: "POST", body: await f.text(), headers: { "Content-Type": "text/csv" } });
      closeSheet(); toast(`${r.aggiunti} ordini importati${r.saltati ? `, ${r.saltati} già presenti` : ""}.`); blip("ok"); loadShipments();
    } catch (err) { toast(err.message, "warn"); }
  };
}

function shipSettings() {
  const d = Ship.data; if (!d) return;
  if (d.hub) { toast("Le soglie si impostano dentro uno store."); return; }
  sheet("Soglie delle spedizioni", `<div class="nf-top"><label>Ritardo dopo (giorni in viaggio)<input id="ssR" inputmode="numeric" value="${d.impostazioni.soglia_ritardo}"></label>
    <label>Fermo dopo (giorni senza spedizione)<input id="ssE" inputmode="numeric" value="${d.impostazioni.soglia_evasione}"></label></div>
    <p class="muted">Con un fornitore in Cina 12–15 giorni di viaggio sono normali; con magazzino in Italia 3–5.</p>
    <div class="sys-actions"><button class="cmd-btn" id="ssSave">Salva</button></div>`);
  $("#ssSave").onclick = async () => {
    try { Ship.data = await api("/api/spedizioni/impostazioni", { json: { brand: d.slug, soglia_ritardo: $("#ssR").value, soglia_evasione: $("#ssE").value } }); closeSheet(); renderShipments(); }
    catch (e) { toast(e.message, "warn"); }
  };
}

// ================================================================== SITO
async function openSite() {
  if (!isEcom()) { toast("Il sito è nel mondo e-commerce."); return; }
  if (isHub(S.brand)) {
    const b = worldBrands()[0];
    if (!b) { toast("Crea prima uno store."); return; }
    await selectBrand(b.slug);
  }
  openSpace("#siteSpace"); await loadSite();
}
function closeSite() { $("#siteSpace")?.classList.add("hidden"); Site.open = false; }

async function loadSite() {
  if (isHub(S.brand)) { closeSite(); return; }
  try { Site.data = await api(`/api/sito?brand=${encodeURIComponent(S.brand)}`); }
  catch (e) { $("#siteBody").innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  renderSite();
}

function renderSite() {
  const d = Site.data; if (!d) return;
  $("#siteSub").textContent = `${brandName(d.slug)} · ${d.fatti} di ${d.totale} punti fatti`;
  scopeSeg($("#siteScope"), loadSite, { withHub: false });
  const pct = d.percentuale, C = 2 * Math.PI * 52;
  const ring = `<svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle cx="60" cy="60" r="52" class="bg"/><circle cx="60" cy="60" r="52" class="fg" style="stroke-dasharray:${C};stroke-dashoffset:${C * (1 - pct / 100)}"/>
    <text x="60" y="66" text-anchor="middle">${pct}%</text></svg>`;
  $("#siteBody").innerHTML = `<div class="site-top">${ring}
      <div class="site-form"><div class="nf-top"><label>Indirizzo dello store<input id="siUrl" value="${esc(d.url)}" placeholder="https://tuostore.it"></label>
        <label>Piattaforma<select id="siPlat"><option value="">—</option>${d.piattaforme.map(p => `<option ${p === d.piattaforma ? "selected" : ""}>${esc(p)}</option>`).join("")}</select></label></div>
        <div class="sys-actions"><button class="cmd-btn small" id="siSave">Salva</button>${d.url ? `<a class="cmd-btn ghost small" href="${esc(d.url)}" target="_blank" rel="noopener">Apri il sito ↗</a>` : ""}
          <button class="cmd-btn ghost small" id="siAudit">Audit completo con Neo</button><button class="cmd-btn ghost small" id="siStrix">Test di sicurezza (Strix)</button></div></div></div>
    <div class="site-groups">${d.gruppi.map(g => `<section class="sgroup"><h3>${esc(g.nome)} <span>${g.fatti}/${g.voci.length}</span></h3>
      <ul>${g.voci.map(v => `<li class="${v.fatto ? "done" : ""}"><label><input type="checkbox" data-voce="${esc(v.id)}" ${v.fatto ? "checked" : ""} ${v.auto ? "disabled" : ""}><span>${esc(v.nome)}${v.auto ? " <em>(da Strix)</em>" : ""}</span></label></li>`).join("")}</ul></section>`).join("")}</div>
    <label class="nf site-notes" style="align-items:start"><span>Note sul sito<small>tema, app installate, cose da sistemare</small></span><textarea id="siNote" rows="3">${esc(d.note)}</textarea></label>`;
  const post = async body => { try { Site.data = await api("/api/sito", { json: { brand: d.slug, ...body } }); renderSite(); } catch (e) { toast(e.message, "warn"); } };
  $("#siSave").onclick = () => post({ url: $("#siUrl").value.trim(), piattaforma: $("#siPlat").value, note: $("#siNote").value }).then(() => blip("ok"));
  $("#siNote").onchange = () => post({ note: $("#siNote").value });
  $$("[data-voce]", $("#siteBody")).forEach(cb => cb.onchange = () => { blip("tick"); post({ voce: cb.dataset.voce, fatto: cb.checked }); });
  $("#siAudit").onclick = () => { closeSite(); send(`Usa la skill ecom-sito e fai l'audit completo dello store ${d.url || "(chiedimi l'indirizzo)"}: controlla ogni voce della checklist, aggiorna 03-sito/sito.json con quelle verificate, dammi un voto per sezione e le 5 correzioni con più impatto sulla conversione.`); };
  $("#siStrix").onclick = () => { closeSite(); openStrix(); };
}

// ================================================================== collegamenti
function bindOps() {
  $("#btnKpi").onclick = openKpi; $("#btnCrm").onclick = openCrm; $("#btnShip").onclick = openShipments; $("#btnSite").onclick = openSite;
  $("#kpiClose").onclick = closeKpi; $("#crmClose").onclick = closeCrm; $("#shipClose").onclick = closeShipments; $("#siteClose").onclick = closeSite;
  $("#crmNew").onclick = () => editContact(null); $("#crmImp").onclick = crmImport; $("#crmExp").onclick = crmExport;
  $("#crmSearch").oninput = e => { Crm.q = e.target.value; renderCrm(); };
  $("#shipNew").onclick = () => editOrder(null); $("#shipImp").onclick = shipImport; $("#shipSet").onclick = shipSettings;
  $("#shipSearch").oninput = e => { Ship.q = e.target.value; renderShipments(); };
}
document.addEventListener("DOMContentLoaded", bindOps);
