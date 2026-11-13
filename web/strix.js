/* Neo — pulsante Strix: test di sicurezza del brand attivo + estensioni di Claude Code nelle impostazioni. */
"use strict";

const Strix = { open: false, data: null, brand: null };
const SEV_LABEL = { critical: "critiche", high: "alte", medium: "medie", low: "basse", info: "info" };
const MODE_LABEL = { quick: "Veloce (10-30 min)", standard: "Standard", deep: "Profondo (ore)" };

async function openStrix() {
  closeAllSpaces();
  $("#strix").classList.remove("hidden");
  Strix.open = true;
  await loadStrix();
}
function closeStrix() { $("#strix").classList.add("hidden"); Strix.open = false; }

async function loadStrix() {
  Strix.brand = S.brand;
  $("#strixSub").textContent = "Controllo Strix, Docker e il modello…";
  try { Strix.data = await api(`/api/strix?brand=${encodeURIComponent(S.brand)}`); }
  catch (e) { toast(e.message, "warn"); return; }
  renderStrix();
}

function sevChips(c) {
  const keys = Object.keys(c || {});
  if (!keys.length) return `<span class="sx-chip ok">nessuna vulnerabilità</span>`;
  return ["critical", "high", "medium", "low", "info"].filter(k => c[k])
    .map(k => `<span class="sx-chip ${k}">${c[k]} ${SEV_LABEL[k]}</span>`).join("");
}

function renderStrix() {
  const d = Strix.data, run = d.in_corso, imp = d.impostazioni;
  const bname = S.brand === "hub" ? "Generale" : brandName(S.brand);
  const pronto = d.requisiti.every(r => r.ok);
  $("#strixSub").textContent = run ? `Test in corso su ${run.target} (${MODE_LABEL[run.modalita] || run.modalita})`
    : `Brand: ${bname}. Hacker AI che attaccano il sito o il codice e riportano solo problemi dimostrati.`;
  $("#strixBody").innerHTML = `
  <div class="sx-grid">
    <section class="sx-card">
      <h3>Nuovo test</h3>
      <label class="nf"><span>Cosa testare<small>sito (https://…), dominio, repository GitHub o cartella del PC</small></span>
        <input id="sxTarget" value="${esc(run ? run.target : d.target)}" placeholder="https://il-tuo-funnel.com" ${run ? "disabled" : ""}></label>
      <div class="nf-top" style="margin-top:10px">
        <label>Profondità<select id="sxMode" ${run ? "disabled" : ""}>${Object.entries(MODE_LABEL).map(([k, v]) => `<option value="${k}" ${imp.modalita === k ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <label>Report in italiano<select id="sxSum"><option value="1" ${imp.riassunto ? "selected" : ""}>Sì, lo scrive Neo</option><option value="0" ${imp.riassunto ? "" : "selected"}>No</option></select></label>
      </div>
      <label class="nf" style="margin-top:10px"><span>Istruzioni (facoltative)</span>
        <textarea id="sxInstr" rows="2" placeholder="es. Concentrati sul checkout e sui form di iscrizione" ${run ? "disabled" : ""}></textarea></label>
      <label class="sx-auth"><input type="checkbox" id="sxAuth" ${run ? "checked disabled" : ""}> Il sito o il codice è mio, oppure ho il permesso scritto di testarlo</label>
      <div class="sys-actions">
        ${run ? `<button class="cmd-btn ghost" id="sxStop">Ferma il test</button>`
              : `<button class="cmd-btn" id="sxGo" ${pronto ? "" : "disabled"}>Avvia Strix</button>`}
      </div>
      ${pronto || run ? "" : `<p class="muted">Sistema i punti in rosso qui a destra per poter partire.</p>`}
    </section>
    <section class="sx-card">
      <h3>Requisiti</h3>
      ${d.requisiti.map(r => `<div class="sys-row"><span>${esc(r.nome)}</span><span class="${r.ok ? "ok" : "ko"}">${esc(r.nota)}</span></div>`).join("")}
      <h3 style="margin-top:18px">Modello che usa Strix</h3>
      <div class="nf-top">
        <label>Fonte<select id="sxSrc">${Object.entries(d.fonti).map(([k, f]) => `<option value="${k}" ${imp.fonte === k ? "selected" : ""}>${esc(f.nome)}</option>`).join("")}</select></label>
        <label>Modello<input id="sxModel" value="${esc(imp.modello)}" placeholder="${esc(d.fonti[imp.fonte]?.modello || "anthropic/claude-sonnet-4-5")}"></label>
      </div>
      <div class="nf-top" style="margin-top:10px">
        <label>Indirizzo API<input id="sxBase" value="${esc(imp.base)}" placeholder="${esc(d.fonti[imp.fonte]?.base || "vuoto = quello del provider")}"></label>
        <label>Chiave<input id="sxKey" type="password" placeholder="${esc(d.fonti[imp.fonte]?.chiave || "")} (resta nel file .env)" autocomplete="off"></label>
      </div>
      <div class="sys-actions"><button class="cmd-btn small ghost" id="sxSave">Salva il modello</button></div>
      <p class="muted">Con FreeLLMAPI o OmniRoute Strix usa modelli gratuiti: comodo per provare, ma i modelli migliori trovano più problemi.</p>
    </section>
  </div>
  <section class="sx-card sx-log-card ${run || d.registro.length ? "" : "hidden"}">
    <h3>${run ? "In diretta" : "Ultimo registro"}</h3>
    <pre class="sx-log" id="sxLog">${esc(d.registro.join("\n"))}</pre>
  </section>
  <section class="sx-card">
    <h3>Test precedenti di ${esc(bname)}</h3>
    ${d.storico.length ? d.storico.map(h => `<div class="sx-hist"><div><b>${esc(h.data)}</b><small>${esc(h.nome)}</small></div>
      <div class="sx-chips">${sevChips(h.conteggi)}</div><button class="tiny" data-open="${esc(h.percorso)}">Apri</button></div>`).join("")
      : `<p class="muted">Ancora nessun test per questo brand. I risultati finiscono in sicurezza/ dentro la cartella del brand.</p>`}
  </section>`;
  const log = $("#sxLog"); if (log) log.scrollTop = log.scrollHeight;
  const go = $("#sxGo");
  if (go) go.onclick = async () => {
    if (!$("#sxAuth").checked) { toast("Conferma prima che il sito o il codice è tuo (o che hai il permesso).", "warn"); return; }
    try {
      await api("/api/strix/impostazioni", { json: { brand: S.brand, riassunto: $("#sxSum").value === "1", modalita: $("#sxMode").value } });
      await api("/api/strix/avvia", { json: { brand: S.brand, target: $("#sxTarget").value.trim(), modalita: $("#sxMode").value,
                                              istruzioni: $("#sxInstr").value.trim(), autorizzato: true } });
      blip("start"); await loadStrix();
    } catch (e) { toast(e.message, "warn"); }
  };
  const stop = $("#sxStop");
  if (stop) stop.onclick = async () => { if (confirm("Fermare il test Strix in corso?")) { await api("/api/strix/ferma", { json: {} }); } };
  $("#sxSum").onchange = () => api("/api/strix/impostazioni", { json: { brand: S.brand, riassunto: $("#sxSum").value === "1" } }).catch(e => toast(e.message, "warn"));
  $("#sxSrc").onchange = async () => {
    try { Strix.data = await api("/api/strix/impostazioni", { json: { brand: S.brand, fonte: $("#sxSrc").value, modello: "", base: "" } }); renderStrix(); }
    catch (e) { toast(e.message, "warn"); }
  };
  $("#sxSave").onclick = async () => {
    try {
      Strix.data = await api("/api/strix/impostazioni", { json: { brand: S.brand, fonte: $("#sxSrc").value, modello: $("#sxModel").value.trim(),
                                                                  base: $("#sxBase").value.trim(), chiave: $("#sxKey").value.trim() } });
      toast("Modello di Strix salvato."); renderStrix();
    } catch (e) { toast(e.message, "warn"); }
  };
  $$("[data-open]", $("#strixBody")).forEach(b => b.onclick = async () => {
    const r = await api("/api/apri-percorso", { json: { percorso: b.dataset.open } }); if (!r.ok) toast(r.cartella);
  });
}

function strixEvent(e) {
  if (e.type === "strix_start") { renderStrixDock(true); if (Strix.open) loadStrix(); return; }
  if (e.type === "strix_log") {
    if (Strix.data) { Strix.data.registro.push(e.riga); if (Strix.data.registro.length > 400) Strix.data.registro.shift(); }
    const log = $("#sxLog");
    if (Strix.open && log) { const end = log.scrollTop + log.clientHeight >= log.scrollHeight - 30; log.textContent += (log.textContent ? "\n" : "") + e.riga; if (end) log.scrollTop = log.scrollHeight; }
    return;
  }
  if (e.type === "strix_end") {
    renderStrixDock(false);
    const msg = { pulito: "Strix ha finito: nessuna vulnerabilità trovata.", vulnerabilita: "Strix ha finito: ha trovato vulnerabilità, guarda il report.",
                  fermato: "Test Strix fermato.", errore: "Strix si è fermato con un errore: guarda il registro." }[e.esito] || "Strix ha finito.";
    toast(msg, e.esito === "errore" || e.esito === "vulnerabilita" ? "warn" : ""); blip(e.esito === "errore" ? "err" : "done");
    if (Strix.open) loadStrix();
  }
}

function renderStrixDock(running) {
  const b = $("#btnStrix"); if (!b) return;
  const on = running ?? !!S.st?.strix?.in_corso;
  b.classList.toggle("busy", on);
  b.title = on ? "Strix sta testando: clicca per vedere" : "Strix: test di sicurezza del brand attivo";
}

// ------------------------------------------------------------------ estensioni (dentro Sistema)
async function extensionsSection(host) {
  host.innerHTML = `<p class="muted">Controllo i plugin di Claude Code…</p>`;
  let d;
  try { d = await api("/api/estensioni"); } catch (e) { host.innerHTML = `<p class="muted">${esc(e.message)}</p>`; return; }
  const missing = d.plugin.filter(p => !p.installato);
  const ver = d.ultima_verifica;
  host.innerHTML = `
    <p class="muted" style="margin:0 0 8px">Sono tutte attive in Claude Code. Qui puoi spegnerne qualcuna solo dentro Neo (Claude Code resta com'è).</p>
    ${d.opzioni.map(o => `
      <div class="ext-row">
        <div><b>${esc(o.nome)}</b><small>${esc(o.desc)}</small>
          ${o.installata ? "" : `<small class="ko">Non installata: ${esc(o.mancanti.join(", "))}</small>`}
          ${o.cli === false ? `<small class="ko">Programma agent-reach non trovato: lo installa installa-plugin-claude.bat</small>` : ""}</div>
        <button class="switch ${o.attiva ? "on" : ""}" role="switch" aria-checked="${o.attiva}" data-ext="${esc(o.id)}" aria-label="${esc(o.nome)}"><i></i></button>
      </div>`).join("")}
    <div class="sys-row"><span>Plugin installati in Claude Code</span><span class="${missing.length ? "ko" : "ok"}">${d.plugin.length - missing.length} su ${d.plugin.length}</span></div>
    ${ver ? `<div class="sys-row"><span>Ultima verifica dell'installazione</span><span class="${ver.tutto_ok ? "ok" : "ko"}">${esc(ver.data || "")} · ${ver.tutto_ok ? "tutto ok" : (ver.problemi || []).length + " da sistemare"}</span></div>` : ""}
    ${ver && !ver.tutto_ok ? `<p class="muted">${(ver.problemi || []).map(esc).join("<br>")}</p>` : ""}
    <div class="sys-actions"><button class="cmd-btn small ghost" id="extInstall">${missing.length ? "Installa i plugin mancanti" : "Reinstalla e verifica i plugin"}</button></div>
    <p class="muted" id="extMsg"></p>`;
  $$("[data-ext]", host).forEach(b => b.onclick = async () => {
    const on = !b.classList.contains("on");
    try { await api("/api/estensioni", { json: { id: b.dataset.ext, attiva: on } }); blip(on ? "ok" : "tick"); extensionsSection(host); }
    catch (e) { toast(e.message, "warn"); }
  });
  $("#extInstall", host).onclick = async () => {
    try { const r = await api("/api/estensioni/installa", { json: {} }); $("#extMsg", host).textContent = r.messaggio; }
    catch (e) { $("#extMsg", host).textContent = e.message; }
  };
}
