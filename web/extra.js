/* Extra: suoni dell'interfaccia, routine, tutti i comandi (Ctrl+K), avvio, trascinamento dei file. */
"use strict";

// ------------------------------------------------------------------ suoni (brevi, sintetizzati, disattivabili)
const Sound = { on: true };
try { Sound.on = localStorage.getItem("suoni") !== "0"; } catch { /* */ }
const TONES = {
  ok:    [[660, 0, .07], [990, .07, .1]],
  start: [[440, 0, .06], [660, .05, .08]],
  done:  [[523, 0, .08], [784, .08, .08], [1047, .16, .14]],
  err:   [[220, 0, .16], [196, .1, .2]],
  wake:  [[880, 0, .05], [1320, .05, .09]],
  tick:  [[1400, 0, .025]],
};
function blip(kind = "tick") {
  if (!Sound.on || typeof audioCtx !== "function") return;
  const ctx = audioCtx(); if (!ctx) return;
  const now = ctx.currentTime;
  for (const [freq, at, dur] of TONES[kind] || TONES.tick) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "sine"; o.frequency.value = freq;
    g.gain.setValueAtTime(0, now + at);
    g.gain.linearRampToValueAtTime(0.05, now + at + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + at + dur);
    o.connect(g); g.connect(ctx.destination);
    o.start(now + at); o.stop(now + at + dur + 0.02);
  }
}

// ------------------------------------------------------------------ avvio: una sola sequenza, poi sparisce
function bootSequence(st) {
  const box = $("#boot"), list = $("#bootLines");
  if (!box) return;
  if (sessionStorage.getItem("avviato") || matchMedia("(prefers-reduced-motion: reduce)").matches) { box.remove(); return; }
  sessionStorage.setItem("avviato", "1");
  const v = st?.voce || {}, c = st?.cervello || {};
  const lines = [
    ["nucleo", c.pronto ? "online" : "non trovato", c.pronto],
    ["riconoscimento della voce", v.stt ? "pronto" : "da installare", v.stt],
    ["parola di attivazione", v.attivazione_accesa ? `«${(v.parole || [""])[0]}»` : "spenta", v.attivazione_accesa],
    ["mondo", st?.mondo === "ecommerce" ? "e-commerce" : "prodotti digitali", true],
    ["brand", String((st?.brands || []).length), true],
    ["routine attive", String(st?.routine_attive ?? 0), true],
  ];
  lines.forEach(([k, val, ok], i) => setTimeout(() => {
    list.insertAdjacentHTML("beforeend", `<li><span>${esc(k)}</span><b class="${ok ? "" : "ko"}">${esc(val)}</b></li>`);
  }, 140 * i));
  setTimeout(() => box.classList.add("out"), 140 * lines.length + 450);
  setTimeout(() => box.remove(), 140 * lines.length + 1100);
}

// ------------------------------------------------------------------ routine
const DAY_LETTERS = ["L", "M", "M", "G", "V", "S", "D"];
const TARGET_LABEL = { hub: "Tutti i brand insieme (Hub)", brand_operativi: "Ogni brand che sta già pubblicando", tutti: "Ogni brand",
  "hub-ecom": "Tutti gli store insieme (Hub e-com)", ecom_operativi: "Ogni store che sta già vendendo", ecom_tutti: "Ogni store" };
const Rout = { open: false, items: [] };

async function openRoutines() {
  closeDashboard();
  $("#routines").classList.remove("hidden");
  Rout.open = true;
  await loadRoutines();
}
function closeRoutines() { $("#routines").classList.add("hidden"); Rout.open = false; }

async function loadRoutines() {
  try { Rout.items = await api("/api/routine"); } catch (e) { toast(e.message, "warn"); return; }
  renderRoutines();
}

function renderRoutines() {
  const brands = S.st?.brands || [];
  const tLabel = t => TARGET_LABEL[t] || (brands.find(b => b.slug === t)?.nome ?? t);
  const on = Rout.items.filter(r => r.attiva).length;
  $("#routSub").textContent = on ? `${on} ${on === 1 ? "routine accesa" : "routine accese"}. Partono solo se Neo è acceso, una alla volta.`
    : "Tutte spente. Accendi quelle che vuoi: partono da sole all'orario scelto, se Neo è acceso.";
  const kind = { cervello: "lavoro di Neo", promemoria: "promemoria", backup: "backup" };
  $("#routGrid").innerHTML = Rout.items.map(r => `
    <article class="rout ${r.attiva ? "on" : ""}" data-id="${esc(r.id)}">
      <header><div><span class="rk">${kind[r.tipo] || r.tipo}</span><h3>${esc(r.nome)}</h3></div>
        <button class="switch ${r.attiva ? "on" : ""}" role="switch" aria-checked="${r.attiva ? "true" : "false"}" aria-label="Accendi ${esc(r.nome)}"><i></i></button></header>
      <p>${esc(r.descrizione || r.prompt || r.testo || "")}</p>
      <div class="rout-when"><input type="time" value="${esc(r.orario)}" aria-label="Orario">
        <div class="days">${DAY_LETTERS.map((l, i) => `<button class="${(r.giorni || []).includes(i) ? "on" : ""}" data-day="${i}" aria-label="Giorno ${i + 1}">${l}</button>`).join("")}</div></div>
      <div class="rout-meta"><span>${esc(tLabel(r.bersaglio))}</span>${r.tipo === "cervello" ? `<span>${r.modalita === "autonomo" ? "modalità autonoma" : "modalità guidata"}</span>` : ""}</div>
      <footer><span class="next">${r.attiva && r.prossima ? "Prossima: " + new Date(r.prossima).toLocaleString("it-IT", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "Spenta"}${r.esito ? `<small>${esc(r.esito)}</small>` : ""}</span>
        <span><button class="tiny" data-run>Esegui ora</button>${r.personale ? ` <button class="tiny" data-del>Elimina</button>` : ""}</span></footer>
    </article>`).join("");
  $$("#routGrid .rout").forEach(card => {
    const id = card.dataset.id, r = Rout.items.find(x => x.id === id);
    const patch = async body => { try { await api(`/api/routine/${id}`, { method: "PATCH", json: body }); await loadRoutines(); refreshSoon(); } catch (e) { toast(e.message, "warn"); loadRoutines(); } };
    $(".switch", card).onclick = () => {
      if (!r.attiva && r.tipo === "cervello" && !confirm(`Accendere "${r.nome}"? Ogni esecuzione usa un po' del tuo piano Claude, come un messaggio in chat.`)) return;
      blip(r.attiva ? "tick" : "ok"); patch({ attiva: !r.attiva });
    };
    $("input[type=time]", card).onchange = e => patch({ orario: e.target.value });
    $$("[data-day]", card).forEach(b => b.onclick = () => {
      const d = +b.dataset.day, days = new Set(r.giorni || []);
      days.has(d) ? days.delete(d) : days.add(d);
      if (!days.size) { toast("Serve almeno un giorno."); return; }
      patch({ giorni: [...days] });
    });
    $("[data-run]", card).onclick = async () => {
      try { const res = await api(`/api/routine/${id}/esegui`, { json: {} }); toast(res.in_coda ? "Messa in coda: parte appena Neo è libero." : "Niente da fare per ora: nessun brand a cui applicarla."); blip("start"); }
      catch (e) { toast(e.message, "warn"); }
    };
    const del = $("[data-del]", card);
    if (del) del.onclick = async () => { if (confirm(`Eliminare "${r.nome}"?`)) { await api(`/api/routine/${id}`, { method: "DELETE" }); loadRoutines(); } };
  });
}

function newRoutine() {
  const brands = worldBrands();
  const targets = isEcom() ? ["hub-ecom", "ecom_operativi", "ecom_tutti"] : ["hub", "brand_operativi", "tutti"];
  sheet("Nuova routine", `
    <label class="nf"><span>Nome</span><input id="nrName" placeholder="es. Idee Reel del lunedì"></label>
    <label class="nf" style="margin-top:10px;align-items:start"><span>Cosa deve fare Neo<small>scrivilo come glielo diresti</small></span>
      <textarea id="nrPrompt" rows="4" placeholder="es. Proponimi 5 idee di Reel per questa settimana partendo dai contenuti che hanno funzionato di più."></textarea></label>
    <div class="nf-top" style="margin-top:10px"><label>Su cosa<select id="nrTarget">
        ${targets.map(t => `<option value="${t}">${TARGET_LABEL[t]}</option>`).join("")}
        ${brands.map(b => `<option value="${esc(b.slug)}">Solo ${esc(b.nome)}</option>`).join("")}</select></label>
      <label>Orario<input type="time" id="nrTime" value="09:00"></label></div>
    <p class="muted">Parte tutti i giorni all'orario scelto (i giorni li cambi dopo, dalla scheda). Lavora in modalità guidata.</p>
    <div class="sys-actions"><button class="cmd-btn" id="nrSave">Crea e accendi</button></div>`);
  $("#nrSave").onclick = async () => {
    try {
      await api("/api/routine", { json: { nome: $("#nrName").value.trim(), prompt: $("#nrPrompt").value.trim(), bersaglio: $("#nrTarget").value, orario: $("#nrTime").value, attiva: true } });
      closeSheet(); blip("ok"); loadRoutines(); refreshSoon();
    } catch (e) { toast(e.message, "warn"); }
  };
}

// ------------------------------------------------------------------ tutti i comandi (Ctrl+K)
const Pal = { items: [], sel: 0 };

function paletteCommands() {
  const st = S.st || { brands: [], cervello: {} }, b = brandInfo();
  const cmds = [
    ["Plancia", "vista", () => { closeAllSpaces(); S.showStream = false; renderStreamVisibility(); }],
    ["Cruscotto", "vista", openDashboard],
    ["Rete", "vista", openNetwork],
    ["Archivio documenti", "vista", () => openArchive()],
    ["Routine", "vista", openRoutines],
    ["Strix: test di sicurezza", "vista", openStrix],
    ["KPI con range e valutazione", "vista", openKpi],
    ["CRM: contatti e clienti", "vista", openCrm],
    ...(isEcom() ? [["Spedizioni e ordini", "vista", openShipments], ["Sito: checklist dello store", "vista", openSite]] : []),
    [isEcom() ? "Passa a: Prodotti digitali" : "Passa a: E-commerce", "mondo", () => switchWorld(isEcom() ? "digitale" : "ecommerce")],
    ["Conversazione", "vista", () => { closeAllSpaces(); S.showStream = true; renderStreamVisibility(); }],
    ["Registra i numeri", "azione", openNumbers],
    ["Brief di oggi", "azione", brief],
    [isEcom() ? "Nuovo store" : "Nuovo brand", "azione", newBrand],
    ["Backup su GitHub adesso", "azione", async () => { toast("Backup in corso…"); try { const r = await api("/api/backup", { json: {} }); toast(r.messaggio, r.ok ? "" : "warn"); blip(r.ok ? "ok" : "err"); } catch (e) { toast(e.message, "warn"); } }],
    [st.cervello.modalita === "autonomo" ? "Passa a modalità Guidata" : "Passa a modalità Autonoma", "azione", () => $("#btnMode").click()],
    ["Sistema e colori", "azione", systemSheet],
    ["Nuova conversazione", "azione", () => $("#btnNewChat").click()],
  ];
  if (b) {
    cmds.push([isEcom() ? "Imposta l'obiettivo dello store" : "Imposta l'obiettivo del brand", "azione", openGoal]);
    b.fasi.forEach(f => cmds.push([`Lavora su: ${f.nome}`, "skill", () => { closeAllSpaces(); workOnPhase(f.id); }]));
  }
  cmds.push([world().hub_nome || "Hub", "brand", () => selectBrand(hubSlug())]);
  worldBrands().forEach(x => cmds.push([x.nome, "brand", () => selectBrand(x.slug)]));
  (typeof THEMES !== "undefined" ? THEMES : []).forEach(t => cmds.push([`Colori: ${t.nome}`, "tema", () => setTheme(t.id)]));
  return cmds.map(([label, kind, run]) => ({ label, kind, run }));
}

function openPalette() {
  $("#palette").classList.remove("hidden");
  $("#palInput").value = "";
  Pal.sel = 0;
  drawPalette();
  setTimeout(() => $("#palInput").focus(), 30);
}
function closePalette() { $("#palette").classList.add("hidden"); }

function drawPalette() {
  const q = $("#palInput").value.trim().toLowerCase();
  const all = paletteCommands();
  Pal.items = q ? all.filter(c => (c.label + " " + c.kind).toLowerCase().includes(q)) : all;
  if (q) Pal.items.push({ label: `Chiedi a Neo: "${$("#palInput").value.trim()}"`, kind: "messaggio", run: () => { closeAllSpaces(); send($("#palInput").value.trim()); } });
  Pal.sel = Math.min(Pal.sel, Math.max(0, Pal.items.length - 1));
  $("#palList").innerHTML = Pal.items.map((c, i) => `<li class="${i === Pal.sel ? "sel" : ""}" data-i="${i}"><span>${esc(c.label)}</span><em>${esc(c.kind)}</em></li>`).join("");
  $$("#palList li").forEach(li => { li.onclick = () => runPalette(+li.dataset.i); li.onmousemove = () => { if (Pal.sel !== +li.dataset.i) { Pal.sel = +li.dataset.i; $$("#palList li").forEach(x => x.classList.toggle("sel", x === li)); } }; });
  $("#palList .sel")?.scrollIntoView({ block: "nearest" });
}
function runPalette(i) { const c = Pal.items[i]; if (!c) return; closePalette(); blip("tick"); c.run(); }

function closeAllSpaces() {
  closeDashboard(); closeRoutines(); closeNetwork(); closeArchive(); closeSheet(); closePalette(); closeStrix();
  if (typeof closeKpi === "function") { closeKpi(); closeCrm(); closeShipments(); closeSite(); }
}

// ------------------------------------------------------------------ collegamenti
function bindExtra() {
  $("#btnDash").onclick = openDashboard;
  $("#btnStrix").onclick = openStrix;
  $("#strixClose").onclick = closeStrix;
  $("#dashClose").onclick = closeDashboard;
  $("#dashAdd").onclick = openNumbers;
  $("#btnRoutines").onclick = openRoutines;
  $("#routClose").onclick = closeRoutines;
  $("#routNew").onclick = newRoutine;
  $("#btnPalette").onclick = openPalette;
  $("#palette").onclick = e => { if (e.target.id === "palette") closePalette(); };
  $("#palInput").oninput = () => { Pal.sel = 0; drawPalette(); };
  $("#palInput").onkeydown = e => {
    if (e.key === "ArrowDown") { e.preventDefault(); Pal.sel = Math.min(Pal.items.length - 1, Pal.sel + 1); drawPalette(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); Pal.sel = Math.max(0, Pal.sel - 1); drawPalette(); }
    else if (e.key === "Enter") { e.preventDefault(); runPalette(Pal.sel); }
  };
  document.addEventListener("keydown", e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("#palette").classList.contains("hidden") ? openPalette() : closePalette(); return; }
    if (e.key === "Escape") { closePalette(); closeDashboard(); closeRoutines(); closeStrix(); if (typeof closeKpi === "function") { closeKpi(); closeCrm(); closeShipments(); closeSite(); } return; }
    if (e.altKey && !e.ctrlKey && e.key === "6") { e.preventDefault(); openStrix(); return; }
    if (e.altKey && !e.ctrlKey && e.key === "7") { e.preventDefault(); closeAllSpaces(); openKpi(); return; }
    if (e.altKey && !e.ctrlKey && e.key === "8") { e.preventDefault(); closeAllSpaces(); openCrm(); return; }
    if (e.altKey && !e.ctrlKey && e.key === "9" && isEcom()) { e.preventDefault(); closeAllSpaces(); openShipments(); return; }
    if (e.altKey && !e.ctrlKey && !e.shiftKey && (e.key.toLowerCase() === "e" || e.key.toLowerCase() === "d") && !/input|textarea|select/i.test(document.activeElement?.tagName || "")) {
      e.preventDefault(); switchWorld(e.key.toLowerCase() === "e" ? "ecommerce" : "digitale"); return;
    }
    if (e.altKey && !e.ctrlKey && /^[1-5]$/.test(e.key)) {
      e.preventDefault();
      const go = [() => { closeAllSpaces(); S.showStream = false; renderStreamVisibility(); }, () => { closeAllSpaces(); openDashboard(); }, () => { closeAllSpaces(); openNetwork(); },
                  () => { closeAllSpaces(); openArchive(); }, () => { closeAllSpaces(); openRoutines(); }][+e.key - 1];
      go();
    }
  });
  // trascina un file ovunque: finisce nei numeri del brand
  let depth = 0;
  const hasFiles = e => [...(e.dataTransfer?.types || [])].includes("Files");
  window.addEventListener("dragenter", e => { if (!hasFiles(e)) return; depth++; $("#dropVeil").classList.remove("hidden"); });
  window.addEventListener("dragleave", e => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) $("#dropVeil").classList.add("hidden"); });
  window.addEventListener("dragover", e => { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener("drop", e => {
    if (!hasFiles(e)) return;
    e.preventDefault(); depth = 0; $("#dropVeil").classList.add("hidden");
    uploadNumbers([...e.dataTransfer.files]);
  });
}
