(function () {
"use strict";
const D = window.ARCH_DATA, C = window.ARCH_CONTENT;
const FWS = ["API", "WEB", "MOBILE", "TER_EMU"];
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = n => Number(n).toLocaleString("es-PE");

const LC = { feature: "#f5a623", hooks: "#a970ff", steps: "#4aa3ff", pages: "#34d399", objects: "#2dd4bf", library: "#f472b6", resources: "#94a3b8", config: "#cbd5e1", docs: "#e5e7eb", otros: "#64748b" };
const LN = { feature: "Features", hooks: "Hooks", steps: "Steps", pages: "Pages", objects: "Objects", library: "Library", resources: "Recursos", config: "Config", docs: "Docs", otros: "Otros" };
const FWC = { API: "#4aa3ff", WEB: "#34d399", MOBILE: "#f5a623", TER_EMU: "#c084fc" };

const byId = {}; D.archivos.forEach(a => byId[a.id] = a);
const outE = {}, inE = {};
D.aristas.forEach(e => { (outE[e.de] = outE[e.de] || []).push({ id: e.a, tipo: e.tipo }); (inE[e.a] = inE[e.a] || []).push({ id: e.de, tipo: e.tipo }); });

const state = { tab: "resumen", archFw: "MOBILE", archCapa: null, graphFw: "WEB", explFw: "WEB", explSel: null, cicloFw: "WEB", cicloIdx: 0, datosFw: "WEB", pipeSel: "excel", guiaModo: "nueva", riesgoSev: "Todas", riesgoFw: "Todos" };

/* ---------- utilidades de UI ---------- */
function seg(valores, actual, onPick, extra) {
  const d = document.createElement("div"); d.className = "seg";
  valores.forEach(v => {
    const b = document.createElement("button"); b.textContent = v; b.dataset.v = v;
    if (v === actual) b.classList.add("on");
    b.onclick = () => { $$("button", d).forEach(x => x.classList.toggle("on", x === b)); onPick(v); };
    d.appendChild(b);
  });
  return d;
}
function copiar(texto, btn) {
  const ok = () => { btn.textContent = "¡Copiado!"; setTimeout(() => btn.textContent = "Copiar", 1200); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(texto).then(ok, () => fallback());
  else fallback();
  function fallback() { const t = document.createElement("textarea"); t.value = texto; document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e) {} t.remove(); ok(); }
}
function codigo(texto) {
  const pre = document.createElement("pre"); pre.className = "codigo";
  const b = document.createElement("button"); b.className = "cp"; b.textContent = "Copiar"; b.onclick = () => copiar(texto, b);
  const c = document.createElement("code"); c.textContent = texto;
  pre.append(b, c); return pre;
}
const capaBadge = c => `<span class="badge l-${c}">${LN[c] || c}</span>`;
const fwChip = f => `<span class="chip fw-${f}">${f}</span>`;
const nombreCorto = id => id.split("/").slice(-1)[0];

/* ---------- detalle de archivo (compartido) ---------- */
function renderDetalle(cont, id, nav) {
  const a = byId[id];
  if (!a) { cont.innerHTML = '<div class="vacio">Selecciona un archivo.</div>'; return; }
  let h = `<h3>${esc(a.nombre)}</h3><div class="mini mono">${esc(a.id)}</div><div style="margin:8px 0">${fwChip(a.fw)} ${capaBadge(a.capa)}</div>`;
  h += `<div class="kv"><span>Tamaño</span><span>${fmt(a.bytes)} bytes</span>`;
  if (a.lineas) h += `<span>Líneas</span><span>${fmt(a.lineas)}</span>`;
  h += `</div>`;
  if (a.ext === ".py") {
    if (a.clases && a.clases.length) {
      h += `<h4>Clases (${a.clases.length})</h4>`;
      a.clases.forEach(c => h += `<details class="dd"><summary>${esc(c.nombre)} <span class="muted small">· ${c.metodos.length} métodos · línea ${c.linea}</span></summary><div class="in">${c.metodos.map(m => `<span class="pill">${esc(m)}</span>`).join("")}</div></details>`);
    }
    if (a.funciones && a.funciones.length) {
      h += `<h4>Funciones (${a.funciones.length})</h4><div>${a.funciones.map(f => `<span class="pill" title="línea ${f.linea}">${esc(f.nombre)}</span>`).join("")}</div>`;
    }
    if (a.steps && a.steps.length) {
      h += `<details class="dd" open><summary>Pasos definidos (${a.steps.length})</summary><div class="in">${a.steps.map(s => `<div class="small"><b style="color:var(--steps)">@${s.tipo}</b> ${esc(s.texto)}</div>`).join("")}</div></details>`;
    }
  }
  if (a.ext === ".feature") {
    h += `<h4>Tags</h4><div>${(a.tags || []).slice(0, 40).map(t => `<span class="pill">${esc(t)}</span>`).join("")}</div>`;
    h += `<details class="dd" open><summary>Escenarios (${a.escenarios.length})</summary><div class="in">${a.escenarios.map(e => `<div class="small">• ${esc(e.nombre)}</div>`).join("")}</div></details>`;
    h += `<div class="mini">${a.pasos.length} pasos Gherkin</div>`;
  }
  if (a.ext === ".xlsx") {
    h += `<h4>Hojas (${(a.hojas || []).length})</h4>` + (a.hojas || []).map(s => `<details class="dd"><summary>${esc(s.hoja)} <span class="muted small">· ${s.columnas.length} columnas</span></summary><div class="in">${s.columnas.map(c => `<span class="pill">${esc(c)}</span>`).join("")}</div></details>`).join("");
    h += `<div class="mini">Solo se muestran los encabezados, nunca los valores.</div>`;
  }
  if (a.claves) h += `<h4>Claves de configuración</h4><div>${a.claves.map(c => `<span class="pill">${esc(c)}</span>`).join("")}</div><div class="mini">Los valores no se muestran.</div>`;
  const o = (outE[id] || []), i = (inE[id] || []);
  if (o.length) h += `<h4 style="margin-top:12px">${a.ext === ".feature" ? "Usa steps" : "Importa"} (${o.length})</h4>` + o.map(x => `<span class="lnk" data-go="${esc(x.id)}">→ ${esc(nombreCorto(x.id))} <span class="mini">${LN[byId[x.id].capa] || ""}</span></span>`).join("");
  if (i.length) h += `<h4 style="margin-top:12px">Usado por (${i.length})</h4>` + i.slice(0, 60).map(x => `<span class="lnk" data-go="${esc(x.id)}">← ${esc(nombreCorto(x.id))} <span class="mini">${LN[byId[x.id].capa] || ""}</span></span>`).join("") + (i.length > 60 ? `<div class="mini">… y ${i.length - 60} más</div>` : "");
  cont.innerHTML = h;
  $$("[data-go]", cont).forEach(n => n.onclick = () => nav(n.dataset.go));
}

/* ---------- pestañas ---------- */
const TABS = [["resumen", "Resumen"], ["ciclo", "Cómo funciona"], ["datos", "Resultados y evidencias"], ["guia", "Ampliar pruebas"], ["riesgos", "Riesgos"], ["arquitectura", "Arquitectura técnica"], ["grafo", "Relaciones técnicas"], ["explorador", "Archivos técnicos"]];
const renderers = {}, rendered = {};
function mostrar(id) {
  if (!renderers[id]) id = "resumen";
  state.tab = id; history.replaceState(null, "", "#" + id);
  $$("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.t === id));
  $$("section.vista").forEach(s => s.classList.toggle("on", s.id === "v-" + id));
  if (!rendered[id]) { renderers[id]($("#v-" + id)); rendered[id] = true; }
  window.scrollTo({ top: 0 });
}
function initTabs() {
  const nav = $("#tabs");
  TABS.forEach(([id, t]) => { const b = document.createElement("button"); b.textContent = t; b.dataset.t = id; b.onclick = () => mostrar(id); nav.appendChild(b); });
  $("#generado").textContent = "Información del proyecto actualizada el " + D.generado + " · no son resultados de pruebas";
}

/* ======================= RESUMEN ======================= */
renderers.resumen = function (root) {
  const S = D.stats;
  let h = `<div class="intro"><div><h2>Cuatro formas de comprobar una solución</h2><p>Las pruebas automatizadas ayudan a revisar servicios, sitios web, aplicaciones móviles y aplicaciones de pantalla negra (terminal AS400) de forma repetible. Cada ejecución puede generar un reporte y evidencias para el equipo de calidad.</p><p>Las cifras de esta página son una instantánea del proyecto: <b>no indican pruebas ejecutadas ni resultados aprobados</b>.</p></div></div>`;
  h += `<div class="grid g3">`;
  FWS.forEach(f => {
    const s = S[f], c = C.frameworks[f];
    const total = Object.values(s.por_capa).reduce((x, y) => x + y, 0);
    const orden = ["feature", "hooks", "steps", "pages", "objects", "library", "resources", "config", "docs"].filter(k => s.por_capa[k]);
    h += `<div class="card fwcard ${f}"><h3 style="color:${FWC[f]}">${f}</h3><div class="muted">${esc(c.resumen)}</div>
      <div style="margin-top:8px"><span class="chip">${esc(c.motor)}</span><span class="chip">${esc(c.evidencia)}</span></div>
      <div class="stats">
        <div class="stat"><b>${s.archivos}</b><span>Archivos analizados</span></div>
        <div class="stat"><b>${s.escenarios}</b><span>Escenarios definidos</span></div>
      </div>
      <details class="dd"><summary>Distribución técnica de archivos</summary><div class="in">
      <div class="barra">${orden.map(k => `<i title="${LN[k]}: ${s.por_capa[k]}" style="width:${s.por_capa[k] / total * 100}%;background:${LC[k]}"></i>`).join("")}</div>
      <div class="leyenda">${orden.map(k => `<span style="--c:${LC[k]}">${LN[k]} ${s.por_capa[k]}</span>`).join("")}</div></div></details>
      <div style="margin-top:12px"><button class="btn" data-go-arq="${f}">Ver estructura técnica</button> <button class="btn" data-go-graf="${f}">Ver relaciones</button></div></div>`;
  });
  h += `</div>`;
  h += `<div class="grid g2" style="margin-top:16px">
    <div class="card"><h3>Comparación</h3><table class="t"><thead><tr><th></th>${FWS.map(f => `<th style="color:${FWC[f]}">${f}</th>`).join("")}</tr></thead><tbody>
      ${[["Qué se prueba", "plataforma"], ["Datos", "datos"], ["Evidencia disponible", "evidencia"], ["Registro adicional", "log"], ["Ejecución automática", "ci"]].map(([n, k]) => `<tr><td class="muted">${n}</td>${FWS.map(f => `<td>${esc(C.frameworks[f][k])}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div>
    <div class="card"><h3>Cómo revisar una ejecución</h3>
    <ol class="pasos"><li>Seleccione la plataforma y la carpeta de reporte con la fecha de la ejecución.</li>
    <li>Abra <b>overview-features.html</b> para revisar los resultados.</li>
    <li>Consulte <b>Evidencias_Word</b> y <b>Evidencias_PDF</b>; WEB también puede incluir <b>Evidencia_Video</b>. En TER_EMU las capturas son imágenes de la pantalla del terminal.</li>
    <li>Compruebe que los archivos estén completos y compártalos solo con personas autorizadas.</li></ol>
    <p class="muted small">Las evidencias pueden contener datos sensibles. Un caso omitido no demuestra que la funcionalidad funcione.</p></div></div>`;
  root.innerHTML = h;
  $$("[data-go-arq]", root).forEach(b => b.onclick = () => { state.archFw = b.dataset.goArq; rendered.arquitectura = false; mostrar("arquitectura"); });
  $$("[data-go-graf]", root).forEach(b => b.onclick = () => { state.graphFw = b.dataset.goGraf; rendered.grafo = false; mostrar("grafo"); });
};

/* ======================= ARQUITECTURA POR CAPAS ======================= */
renderers.arquitectura = function (root) {
  root.innerHTML = `<div class="intro"><div><h2>Organización técnica</h2><p>Vista de apoyo para el equipo técnico. Selecciona una plataforma y una sección para consultar sus archivos y responsabilidades.</p></div><div id="arq-seg"></div></div>
    <div class="capas"><div><div class="stack" id="arq-stack"></div></div><div class="card" id="arq-panel"></div></div>`;
  $("#arq-seg").appendChild(seg(FWS, state.archFw, v => { state.archFw = v; state.archCapa = null; pintar(); }));
  pintar();
  function pintar() {
    const f = state.archFw, files = D.archivos.filter(a => a.fw === f);
    const cuenta = id => files.filter(a => a.capa === id).length;
    const capas = C.capas.filter(c => c.id !== "config" && (cuenta(c.id) > 0 || c.id === "pages"));
    const st = $("#arq-stack"); st.innerHTML = "";
    capas.forEach((c, i) => {
      const n = cuenta(c.id);
      const d = document.createElement("div"); d.className = "capa" + (state.archCapa === c.id ? " on" : ""); d.style.setProperty("--c", LC[c.id]);
      d.innerHTML = `<div class="n">${i + 1}</div><div><div class="tt">${c.titulo}</div><div class="ds">${c.desc}</div></div><div class="ct"><b>${n}</b>archivos</div>`;
      d.onclick = () => { state.archCapa = c.id; pintar(); };
      st.appendChild(d);
      const fl = document.createElement("div"); fl.className = "flecha"; fl.textContent = "▼"; st.appendChild(fl);
    });
    const p = document.createElement("div"); p.className = "capa"; p.style.setProperty("--c", FWC[f]); p.style.cursor = "default";
    p.innerHTML = `<div class="n">⚙</div><div><div class="tt">Plataforma bajo prueba</div><div class="ds">${esc(C.frameworks[f].plataforma)}</div></div><div class="ct"><b style="color:${FWC[f]}">${f}</b>${esc(C.frameworks[f].motor)}</div>`;
    st.appendChild(p);
    const cfg = D.archivos.filter(a => a.fw === f && a.capa === "config");
    const cf = document.createElement("div"); cf.className = "capa"; cf.style.setProperty("--c", LC.config); cf.style.marginTop = "10px";
    cf.innerHTML = `<div class="n">⚙</div><div><div class="tt">Configuración (raíz)</div><div class="ds">${cfg.map(a => a.nombre).join(" · ")}</div></div><div class="ct"><b>${cfg.length}</b>archivos</div>`;
    cf.onclick = () => { state.archCapa = "config"; pintar(); };
    st.appendChild(cf);
    panel();
  }
  function panel() {
    const p = $("#arq-panel"), f = state.archFw, cid = state.archCapa;
    if (!cid) { p.innerHTML = `<div class="vacio muted" style="text-align:center;padding:50px 10px">👈 Haz clic en una capa.<br><br>${f === "API" ? "En <b>API</b> no hay Page Objects: la lógica de interacción vive en los <b>steps</b>." : ""}</div>`; return; }
    const c = C.capas.find(x => x.id === cid), files = D.archivos.filter(a => a.fw === f && a.capa === cid);
    let h = `<h3 style="color:${LC[cid]}">${c.titulo}</h3><p class="muted">${c.desc}</p>
      <div class="regla"><b>Debe:</b> ${c.debe}</div><div class="regla" style="border-color:var(--warn)"><b>No debe:</b> ${c.nodebe}</div>`;
    if (cid === "pages" && !files.length) h += `<p class="muted">API no usa Page Objects: los steps contienen la lógica (requests, validaciones, Word).</p>`;
    h += `<h4>Archivos (${files.length})</h4><ul class="listaarch">${files.map(a => `<li data-id="${esc(a.id)}"><span class="sw" style="--c:${LC[a.capa]}"></span>${esc(a.nombre)}<span class="sub">${a.lineas ? a.lineas + " líneas" : fmt(a.bytes) + " B"}</span></li>`).join("")}</ul><div id="arq-det" style="margin-top:10px"></div>`;
    p.innerHTML = h;
    $$("#arq-panel li").forEach(li => li.onclick = () => { const ir = id => renderDetalle($("#arq-det"), id, ir); ir(li.dataset.id); $("#arq-det").scrollIntoView({ behavior: "smooth", block: "nearest" }); });
  }
};

/* ======================= DIAGRAMA BPM (carriles) ======================= */
const LANES = [["feature", "Feature"], ["hooks", "Hooks"], ["steps", "Steps"], ["pages", "Pages"], ["objects", "Objects"], ["library", "Library"]];
const NW = 196, NH = 40, COLW = 262, ROWH = 54, LPAD = 16, LABW = 46, X0 = LABW + 34;
const trunc = (t, n) => t.length > n ? t.slice(0, n - 1) + "…" : t;

renderers.grafo = function (root) {
  state.grModo = state.grModo || "flujo"; state.grDir = state.grDir || "down"; state.grZoom = state.grZoom || 1; state.grRoot = state.grRoot || null;
  root.innerHTML = `<div class="intro"><div><h2>Diagrama de dependencias (estilo BPM)</h2><p>Cada <b>carril</b> es una capa de la arquitectura y el flujo se lee de <b>izquierda a derecha</b>: el <b>Feature</b> (evento de inicio) invoca <b>Steps</b>, estos llaman a <b>Page Objects</b> y ambos usan la <b>Library</b>. Los conectores son los <span class="mono">import</span> reales del código y el enlace feature → steps detectado por coincidencia de texto.</p></div><div id="gr-seg"></div></div>
    <div class="tools"><div id="gr-modo"></div><div id="gr-dir"></div>
      <select id="gr-root" class="selbox" title="Elemento de partida del flujo"></select>
      <input type="search" id="gr-q" placeholder="Resaltar archivo…">
      <label class="chk-inline"><input type="checkbox" id="gr-hk"> Hooks (environment.py)</label>
      <label class="chk-inline" title="Muestra los conectores hacia utilidades compartidas; si están ocultos aparecen al pasar el mouse sobre un archivo"><input type="checkbox" id="gr-ut"> Conexiones a Library/Objects</label>
      <span class="grupo"><button class="btn" id="gr-zm">−</button><button class="btn" id="gr-z0">100 %</button><button class="btn" id="gr-zp">+</button><button class="btn" id="gr-svg">⬇ SVG</button></span></div>
    <div class="leyenda-bpm"><span><svg width="22" height="16"><circle cx="9" cy="8" r="7" fill="#1f1a0c" stroke="#f5a623" stroke-width="2"/></svg> Evento de inicio = Feature</span><span><svg width="26" height="16"><rect x="1" y="2" width="24" height="12" rx="4" fill="#1e222a" stroke="#4aa3ff" stroke-width="1.5"/></svg> Tarea = archivo Python</span><span><svg width="30" height="12"><path d="M1 6H26" stroke="#8a93a3" stroke-width="2"/><path d="M22 2L28 6L22 10z" fill="#8a93a3"/></svg> import / usa</span><span><svg width="30" height="12"><path d="M1 6H26" stroke="#f5a623" stroke-width="2"/><path d="M22 2L28 6L22 10z" fill="#f5a623"/></svg> feature → steps</span><span><svg width="30" height="12"><path d="M1 6H26" stroke="#a970ff" stroke-width="2" stroke-dasharray="4 3"/><path d="M22 2L28 6L22 10z" fill="#a970ff"/></svg> ciclo de vida (hooks)</span><span class="muted">Pasa el mouse para resaltar · clic = detalle · doble clic = centrar el flujo en ese archivo</span></div>
    <div class="bpm-wrap"><div class="bpm" id="gr-svgwrap"></div><div class="detalle" id="gr-d"><div class="vacio">Haz clic en una tarea para ver clases, funciones, imports y quién la usa.</div></div></div>`;
  $("#gr-seg").appendChild(seg(FWS, state.graphFw, v => { state.graphFw = v; state.grRoot = null; state.grSel = null; pintar(); }));
  $("#gr-modo").appendChild(seg(["Flujo", "Mapa completo"], state.grModo === "flujo" ? "Flujo" : "Mapa completo", v => { state.grModo = v === "Flujo" ? "flujo" : "mapa"; pintar(); }));
  $("#gr-dir").appendChild(seg(["Qué usa →", "← Quién lo usa"], state.grDir === "down" ? "Qué usa →" : "← Quién lo usa", v => { state.grDir = v.startsWith("Qué") ? "down" : "up"; pintar(); }));
  $("#gr-root").onchange = e => { state.grRoot = e.target.value; state.grSel = null; pintar(); };
  $("#gr-hk").onchange = pintar;
  $("#gr-ut").onchange = () => { state.grUtil = $("#gr-ut").checked; pintar(); };
  $("#gr-q").oninput = pintar;
  $("#gr-zm").onclick = () => { state.grZoom = Math.max(.4, state.grZoom - .15); aplicarZoom(); };
  $("#gr-zp").onclick = () => { state.grZoom = Math.min(2.2, state.grZoom + .15); aplicarZoom(); };
  $("#gr-z0").onclick = () => { state.grZoom = 1; aplicarZoom(); };
  $("#gr-svg").onclick = descargarSvg;
  window.__bpmIr = id => { const a = byId[id]; if (!a) return; if (a.fw !== state.graphFw) { state.graphFw = a.fw; $$("#gr-seg button").forEach(b => b.classList.toggle("on", b.dataset.v === a.fw)); } state.grRoot = id; state.grModo = "flujo"; $$("#gr-modo button").forEach(b => b.classList.toggle("on", b.dataset.v === "Flujo")); pintar(); };
  pintar();

  function raizPorDefecto(fw) {
    const fe = D.archivos.filter(a => a.fw === fw && a.capa === "feature").sort((a, b) => a.nombre.localeCompare(b.nombre));
    return (fe.find(a => /Login\.feature$|demoWeb|api_test/.test(a.nombre)) || fe[0] || {}).id;
  }
  function llenarSelect(fw) {
    const sel = $("#gr-root"); sel.innerHTML = "";
    [["feature", "Features"], ["steps", "Steps"], ["pages", "Page Objects"], ["library", "Library"], ["objects", "Objects"]].forEach(([capa, t]) => {
      const l = D.archivos.filter(a => a.fw === fw && a.capa === capa && (a.ext === ".py" || a.ext === ".feature")).sort((a, b) => a.nombre.localeCompare(b.nombre));
      if (!l.length) return; const g = document.createElement("optgroup"); g.label = t;
      l.forEach(a => { const o = document.createElement("option"); o.value = a.id; o.textContent = a.nombre; g.appendChild(o); }); sel.appendChild(g);
    });
    sel.value = state.grRoot;
  }

  function pintar() {
    const fw = state.graphFw;
    if (!state.grRoot || !byId[state.grRoot] || byId[state.grRoot].fw !== fw) state.grRoot = raizPorDefecto(fw);
    llenarSelect(fw);
    const flujo = state.grModo === "flujo";
    $("#gr-root").style.display = $("#gr-dir").style.display = flujo ? "" : "none";
    const q = $("#gr-q").value.trim().toLowerCase();
    const modelo = flujo ? layoutFlujo(fw, state.grRoot, state.grDir, $("#gr-hk").checked) : layoutMapa(fw, $("#gr-svgwrap").clientWidth || 1000, $("#gr-hk").checked);
    $("#gr-ut").checked = state.grUtil === undefined ? modelo.E.length <= 45 : state.grUtil;
    $("#gr-ut").parentElement.style.display = flujo ? "" : "none";
    dibujarBpm(modelo, flujo, q);
    if (state.grSel && modelo.pos[state.grSel]) seleccionar(state.grSel, modelo, flujo, q, true);
  }
  function aplicarZoom() { const s = $("#gr-svgwrap svg"); if (!s) return; s.setAttribute("width", Math.round(s.viewBox.baseVal.width * state.grZoom)); s.setAttribute("height", Math.round(s.viewBox.baseVal.height * state.grZoom)); $("#gr-z0").textContent = Math.round(state.grZoom * 100) + " %"; }
  function descargarSvg() {
    const s = $("#gr-svgwrap svg"); if (!s) return; const c = s.cloneNode(true); c.setAttribute("xmlns", "http://www.w3.org/2000/svg");
    const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(c)], { type: "image/svg+xml" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "dependencias_" + state.graphFw + ".svg"; document.body.appendChild(a); a.click(); a.remove();
  }

  /* ---- Layout: flujo (capas por profundidad, carriles por capa) ---- */
  function layoutFlujo(fw, rootId, dir, conHooks) {
    const ids = new Set(D.archivos.filter(a => a.fw === fw && LANES.some(l => l[0] === a.capa) && (a.ext === ".py" || a.ext === ".feature")).map(a => a.id));
    const hook = D.archivos.find(a => a.fw === fw && a.capa === "hooks");
    const S = new Set([rootId]), cola = [rootId];
    while (cola.length) { const v = cola.shift(); ((dir === "down" ? outE[v] : inE[v]) || []).forEach(x => { if (ids.has(x.id) && !S.has(x.id) && byId[x.id].capa !== "hooks") { S.add(x.id); cola.push(x.id); } }); }
    const E = D.aristas.filter(e => S.has(e.de) && S.has(e.a));
    // quitar aristas de retroceso (ciclos) para poder calcular profundidad
    const adj = {}; S.forEach(i => adj[i] = []); E.forEach(e => adj[e.de].push(e));
    const indeg = {}; S.forEach(i => indeg[i] = 0); E.forEach(e => indeg[e.a]++);
    const estado = {}, back = new Set();
    const dfs = v => { estado[v] = 1; adj[v].forEach(e => { if (estado[e.a] === 1) back.add(e); else if (!estado[e.a]) dfs(e.a); }); estado[v] = 2; };
    [...S].filter(i => indeg[i] === 0).forEach(v => { if (!estado[v]) dfs(v); }); [...S].forEach(v => { if (!estado[v]) dfs(v); });
    const dag = E.filter(e => !back.has(e)), prof = {}, ind2 = {}; S.forEach(i => { prof[i] = 0; ind2[i] = 0; }); dag.forEach(e => ind2[e.a]++);
    const q = [...S].filter(i => ind2[i] === 0); const sal = {}; dag.forEach(e => (sal[e.de] = sal[e.de] || []).push(e.a));
    while (q.length) { const v = q.shift(); (sal[v] || []).forEach(t => { prof[t] = Math.max(prof[t], prof[v] + 1); if (--ind2[t] === 0) q.push(t); }); }
    const nodos = [...S]; let extra = [];
    if (conHooks && hook) { nodos.push(hook.id); prof[hook.id] = 0; (outE[hook.id] || []).forEach(x => { if (S.has(x.id)) extra.push({ de: hook.id, a: x.id, tipo: "hook" }); }); }
    return construirModelo(nodos, prof, E.concat(extra), back);
  }
  /* ---- Layout: mapa completo (cuadrícula por carril) ---- */
  function layoutMapa(fw, ancho, conHooks) {
    const lista = D.archivos.filter(a => a.fw === fw && LANES.some(l => l[0] === a.capa) && (a.ext === ".py" || a.ext === ".feature") && (conHooks || a.capa !== "hooks"));
    const ids = new Set(lista.map(a => a.id)), cols = Math.max(3, Math.floor((Math.max(ancho, 900) - X0 - 30) / (NW + 16)));
    const lanes = LANES.filter(l => lista.some(a => a.capa === l[0])); let y = 8; const pos = {}, laneInfo = [];
    lanes.forEach(([id, nombre], li) => {
      const nn = lista.filter(a => a.capa === id).sort((a, b) => a.nombre.localeCompare(b.nombre)), filas = Math.ceil(nn.length / cols), h = filas * ROWH + LPAD * 2 - (ROWH - NH);
      nn.forEach((a, i) => { pos[a.id] = { id: a.id, a, lane: id, x: X0 + (i % cols) * (NW + 16), y: y + LPAD + Math.floor(i / cols) * ROWH }; });
      laneInfo.push({ id, nombre, y, h }); y += h;
    });
    const E = D.aristas.filter(e => ids.has(e.de) && ids.has(e.a));
    return { pos, laneInfo, E, ancho: X0 + cols * (NW + 16) + 20, alto: y + 12, back: new Set() };
  }
  function construirModelo(nodos, prof, E, back) {
    const lanes = LANES.filter(l => nodos.some(id => byId[id].capa === l[0])), maxD = Math.max(0, ...nodos.map(i => prof[i]));
    const stacks = {}; lanes.forEach(l => stacks[l[0]] = {});
    nodos.forEach(id => { const c = byId[id].capa, d = prof[id]; (stacks[c][d] = stacks[c][d] || []).push(id); });
    let y = 8; const laneInfo = [], pos = {};
    lanes.forEach(([id, nombre]) => {
      const mx = Math.max(1, ...Object.values(stacks[id]).map(s => s.length)), h = mx * ROWH + LPAD * 2 - (ROWH - NH);
      laneInfo.push({ id, nombre, y, h, mx }); y += h;
    });
    const li = {}; laneInfo.forEach(l => li[l.id] = l);
    const colocar = (id, k) => { const c = byId[id].capa; pos[id] = { id, a: byId[id], lane: c, x: X0 + prof[id] * COLW, y: li[c].y + LPAD + k * ROWH }; };
    lanes.forEach(([id]) => Object.keys(stacks[id]).forEach(d => stacks[id][d].sort((a, b) => byId[a].nombre.localeCompare(byId[b].nombre)).forEach((n, k) => colocar(n, k))));
    const preds = {}; E.filter(e => !back.has(e) && e.tipo !== "hook").forEach(e => (preds[e.a] = preds[e.a] || []).push(e.de));
    for (let pasada = 0; pasada < 3; pasada++) for (let d = 0; d <= maxD; d++) lanes.forEach(([id]) => {
      const s = stacks[id][d]; if (!s || s.length < 2) return;
      const clave = n => { const p = (preds[n] || []).filter(x => pos[x]); return p.length ? p.reduce((t, x) => t + pos[x].y, 0) / p.length : pos[n].y; };
      s.sort((a, b) => clave(a) - clave(b)).forEach((n, k) => colocar(n, k));
    });
    return { pos, laneInfo, E, ancho: X0 + (maxD + 1) * COLW + 20, alto: y + 12, back };
  }

  /* ---- Ruteo ortogonal ---- */
  function rutaH(a, b, k, retro) {
    const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2;
    if (retro || x2 - x1 < 24) { const yb = Math.min(a.y, b.y) - 14 - (k % 3) * 4; return `M${x1},${y1} C${x1 + 46},${y1} ${x1 + 46},${yb} ${(x1 + x2) / 2},${yb} S${x2 - 46},${y2} ${x2},${y2}`; }
    const dy = y2 - y1; if (Math.abs(dy) < 1) return `M${x1},${y1} H${x2}`;
    const r = Math.min(9, Math.abs(dy) / 2), s = dy > 0 ? 1 : -1, xm = x2 - 30 - (k % 5) * 6;
    return `M${x1},${y1} H${xm - r} Q${xm},${y1} ${xm},${y1 + s * r} V${y2 - s * r} Q${xm},${y2} ${xm + r},${y2} H${x2}`;
  }
  function rutaV(a, b, k) {
    if (a.lane === b.lane) { const xa = a.x + NW / 2, xb = b.x + NW / 2, yt = Math.min(a.y, b.y) - 9 - (k % 4) * 4; return `M${xa},${a.y} V${yt} H${xb} V${b.y}`; }
    const down = b.y > a.y, y1 = down ? a.y + NH : a.y, y2 = down ? b.y : b.y + NH, off = ((k % 5) - 2) * 6;
    const x1 = a.x + NW / 2 + off, x2 = b.x + NW / 2 + off, ym = (y1 + y2) / 2 + ((k % 7) - 3) * 4;
    return `M${x1},${y1} V${ym} H${x2} V${y2}`;
  }
  function subtexto(a) { return a.ext === ".feature" ? `${a.escenarios.length} esc. · ${a.pasos.length} pasos` : a.capa === "steps" ? `${(a.steps || []).length} pasos definidos` : a.capa === "hooks" ? "ciclo de vida de Behave" : (a.clases && a.clases.length ? `${a.clases.reduce((s, c) => s + c.metodos.length, 0)} métodos` : `${(a.funciones || []).length} funciones`) + ` · ${a.lineas} l`; }

  /* ---- Dibujo SVG ---- */
  function dibujarBpm(m, flujo, q) {
    const W = Math.max(m.ancho, 700), H = m.alto, partes = [];
    partes.push(`<svg xmlns="http://www.w3.org/2000/svg" class="${flujo && !$("#gr-ut").checked ? "ocultar-util" : ""}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Segoe UI, Arial, sans-serif"><defs>
      <marker id="fl" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>
      <style>.lane-t{fill:#cbd0da;font-size:12px;font-weight:700}.n-t{fill:#e9eaee;font-size:12.5px;font-weight:700}.n-s{fill:#8b93a3;font-size:10.5px}.ed{fill:none;stroke-width:1.7;opacity:.55;transition:opacity .12s}.ed.hl{opacity:1;stroke-width:2.6}.ed.dim{opacity:.06}.ocultar-util .ed.util:not(.hl){display:none}.nd{cursor:pointer}.nd.dim{opacity:.22}.nd:hover .box{stroke-width:2.6}.nd.sel .box{stroke:#fff;stroke-width:3}.nd.q .box{stroke:#e10600;stroke-width:3}</style>
      <rect width="${W}" height="${H}" fill="#0a0b0e"/>`);
    m.laneInfo.forEach((l, i) => {
      partes.push(`<g><rect x="0" y="${l.y}" width="${W}" height="${l.h}" fill="${i % 2 ? "#0e1015" : "#11141a"}" stroke="#262a33"/><rect x="0" y="${l.y}" width="${LABW}" height="${l.h}" fill="${LC[l.id]}" opacity=".16"/><rect x="0" y="${l.y}" width="5" height="${l.h}" fill="${LC[l.id]}"/><text class="lane-t" transform="translate(${LABW / 2 + 5},${l.y + l.h / 2}) rotate(-90)" text-anchor="middle">${esc(l.nombre)}</text></g>`);
    });
    const ar = [...m.E];
    let k = 0;
    if (flujo) ar.forEach(e => {
      const a = m.pos[e.de], b = m.pos[e.a]; if (!a || !b) return; const retro = m.back.has(e), col = e.tipo === "feature" ? "#f5a623" : e.tipo === "hook" ? "#a970ff" : "#8a93a3";
      partes.push(`<path class="ed${e.tipo === "import" && (byId[e.a].capa === "library" || byId[e.a].capa === "objects") ? " util" : ""}" data-s="${esc(e.de)}" data-t="${esc(e.a)}" d="${rutaH(a, b, k++, retro)}" stroke="${col}" ${e.tipo === "hook" ? 'stroke-dasharray="5 4"' : ""} ${retro ? 'stroke-dasharray="2 4"' : ""} marker-end="url(#fl)"/>`);
    });
    else partes.push('<g id="aristas"></g>');
    Object.values(m.pos).forEach(p => {
      const a = p.a, c = LC[a.capa], nombre = trunc(a.nombre.replace(/\.(py|feature)$/, ""), 27);
      if (a.ext === ".feature") {
        partes.push(`<g class="nd" data-id="${esc(a.id)}"><title>${esc(a.id)}</title><rect class="box" x="${p.x}" y="${p.y}" width="${NW}" height="${NH}" rx="20" fill="#241b08" stroke="${c}" stroke-width="2"/><circle cx="${p.x + 20}" cy="${p.y + NH / 2}" r="11" fill="none" stroke="${c}" stroke-width="2"/><path d="M${p.x + 17} ${p.y + NH / 2 - 5}L${p.x + 25} ${p.y + NH / 2}L${p.x + 17} ${p.y + NH / 2 + 5}z" fill="${c}"/><text class="n-t" x="${p.x + 38}" y="${p.y + 17}">${esc(trunc(a.nombre.replace(".feature", ""), 22))}</text><text class="n-s" x="${p.x + 38}" y="${p.y + 31}">${esc(subtexto(a))}</text></g>`);
      } else {
        partes.push(`<g class="nd" data-id="${esc(a.id)}"><title>${esc(a.id)}</title><rect class="box" x="${p.x}" y="${p.y}" width="${NW}" height="${NH}" rx="8" fill="#1b1f27" stroke="${c}" stroke-width="1.6" ${a.capa === "hooks" ? 'stroke-dasharray="6 3"' : ""}/><rect x="${p.x}" y="${p.y}" width="7" height="${NH}" rx="3" fill="${c}"/><text class="n-t" x="${p.x + 16}" y="${p.y + 17}">${esc(nombre)}</text><text class="n-s" x="${p.x + 16}" y="${p.y + 31}">${esc(subtexto(a))}</text></g>`);
      }
    });
    partes.push("</svg>");
    const cont = $("#gr-svgwrap"); cont.innerHTML = partes.join(""); aplicarZoom();
    const svg = $("svg", cont);
    $$(".nd", svg).forEach(g => {
      const id = g.dataset.id;
      if (q && byId[id].id.toLowerCase().includes(q)) g.classList.add("q");
      g.onmouseenter = () => resaltar(id, m, flujo, true); g.onmouseleave = () => resaltar(state.grSel, m, flujo, !!state.grSel);
      g.onclick = () => seleccionar(id, m, flujo, q);
      g.ondblclick = () => { state.grRoot = id; state.grModo = "flujo"; $$("#gr-modo button").forEach(b => b.classList.toggle("on", b.dataset.v === "Flujo")); pintar(); };
    });
    if (q) $$(".nd", svg).forEach(g => { if (!g.classList.contains("q")) g.classList.add("dim"); });
    if (state.grSel && m.pos[state.grSel]) resaltar(state.grSel, m, flujo, true);
  }
  function resaltar(id, m, flujo, activo) {
    const svg = $("#gr-svgwrap svg"); if (!svg) return;
    $$(".nd", svg).forEach(g => { g.classList.remove("dim"); });
    const q = $("#gr-q").value.trim().toLowerCase();
    if (q) $$(".nd", svg).forEach(g => { if (!g.classList.contains("q")) g.classList.add("dim"); });
    if (!id || !activo || !m.pos[id]) { if (flujo) $$(".ed", svg).forEach(e => e.classList.remove("hl", "dim")); else { const g = $("#aristas", svg); if (g) g.innerHTML = ""; } return; }
    const vecinos = new Set([id]);
    m.E.forEach(e => { if (e.de === id) vecinos.add(e.a); if (e.a === id) vecinos.add(e.de); });
    if (flujo) $$(".ed", svg).forEach(e => { const on = e.dataset.s === id || e.dataset.t === id; e.classList.toggle("hl", on); e.classList.toggle("dim", !on); });
    else {
      const g = $("#aristas", svg); let k = 0, h = "";
      m.E.forEach(e => { if (e.de !== id && e.a !== id) return; const a = m.pos[e.de], b = m.pos[e.a]; if (!a || !b) return; h += `<path class="ed hl" d="${rutaV(a, b, k++)}" stroke="${e.de === id ? "#4aa3ff" : "#34d399"}" marker-end="url(#fl)"/>`; });
      g.innerHTML = h;
    }
    $$(".nd", svg).forEach(n => { if (!vecinos.has(n.dataset.id)) n.classList.add("dim"); });
  }
  function seleccionar(id, m, flujo, q, silencioso) {
    state.grSel = id; const svg = $("#gr-svgwrap svg");
    $$(".nd", svg).forEach(g => g.classList.toggle("sel", g.dataset.id === id));
    resaltar(id, m, flujo, true);
    const det = $("#gr-d"); renderDetalle(det, id, nav);
    const acc = document.createElement("div"); acc.className = "acciones";
    acc.innerHTML = `<button class="btn p" data-a="down">Flujo: qué usa →</button><button class="btn" data-a="up">← Quién lo usa</button><button class="btn" data-a="ex">Ver en explorador</button>`;
    det.insertBefore(acc, det.children[3] || null);
    $$("[data-a]", acc).forEach(b => b.onclick = () => {
      if (b.dataset.a === "ex") { mostrar("explorador"); window.__exploradorIr(id); return; }
      state.grDir = b.dataset.a; state.grRoot = id; state.grModo = "flujo";
      $$("#gr-dir button").forEach(x => x.classList.toggle("on", (x.dataset.v.startsWith("Qué")) === (b.dataset.a === "down"))); $$("#gr-modo button").forEach(x => x.classList.toggle("on", x.dataset.v === "Flujo")); pintar();
    });
    if (!silencioso) { const g = $(`.nd[data-id="${CSS.escape(id)}"]`, svg), w = $("#gr-svgwrap"); if (g) { const bb = g.getBoundingClientRect(), wr = w.getBoundingClientRect(); if (bb.left < wr.left || bb.right > wr.right || bb.top < wr.top || bb.bottom > wr.bottom) g.scrollIntoView({ block: "center", inline: "center", behavior: "smooth" }); } }
    function nav(otro) { if (m.pos[otro]) seleccionar(otro, m, flujo, q); else { state.grRoot = otro; state.grSel = otro; state.grModo = "flujo"; $$("#gr-modo button").forEach(x => x.classList.toggle("on", x.dataset.v === "Flujo")); pintar(); } }
  }
};

/* ======================= EXPLORADOR ======================= */
renderers.explorador = function (root) {
  root.innerHTML = `<div class="intro"><div><h2>Explorador de archivos</h2><p>Árbol real del repositorio con capa, tamaño, clases, funciones, pasos Gherkin, hojas Excel y relaciones. Haz clic en cualquier archivo.</p></div><div id="ex-seg"></div></div>
    <div class="tools"><input type="search" id="ex-q" placeholder="Buscar por nombre o ruta…" style="min-width:320px"><button class="btn" id="ex-open">Expandir todo</button><button class="btn" id="ex-close">Colapsar</button></div>
    <div class="expl"><div class="arbol" id="ex-tree"></div><div class="detalle" id="ex-det" style="max-height:760px"><div class="vacio">Selecciona un archivo del árbol.</div></div></div>`;
  $("#ex-seg").appendChild(seg(FWS, state.explFw, v => { state.explFw = v; state.explSel = null; pintar(); }));
  $("#ex-q").oninput = pintar;
  $("#ex-open").onclick = () => { abrirTodo = true; pintar(); };
  $("#ex-close").onclick = () => { abrirTodo = false; pintar(); };
  let abrirTodo = null;
  pintar();
  window.__exploradorIr = id => { const a = byId[id]; if (!a) return; state.explFw = a.fw; state.explSel = id; $$("#ex-seg button").forEach(b => b.classList.toggle("on", b.dataset.v === a.fw)); pintar(); };
  function icono(a) { return ({ ".py": "🐍", ".feature": "🥒", ".xlsx": "📊", ".docx": "📝", ".html": "🌐", ".png": "🖼", ".jpg": "🖼", ".ico": "🖼", ".ini": "⚙", ".properties": "⚙", ".yml": "⚙", ".md": "📄", ".css": "🎨", ".js": "📜", ".txt": "📄", ".json": "📄" })[a.ext] || "📄"; }
  function pintar() {
    const q = $("#ex-q").value.trim().toLowerCase(), f = state.explFw;
    const files = D.archivos.filter(a => a.fw === f && (!q || a.id.toLowerCase().includes(q)));
    const raiz = {};
    files.forEach(a => { const partes = a.id.split("/").slice(1); let n = raiz; partes.forEach((p, i) => { if (i === partes.length - 1) (n.__f = n.__f || []).push(a); else n = (n[p] = n[p] || {}); }); });
    const cont = $("#ex-tree"); cont.innerHTML = "";
    const cuenta = n => (n.__f ? n.__f.length : 0) + Object.keys(n).filter(k => k !== "__f").reduce((s, k) => s + cuenta(n[k]), 0);
    function ul(n, prof) {
      const u = document.createElement("ul");
      Object.keys(n).filter(k => k !== "__f").sort().forEach(k => {
        const li = document.createElement("li"); li.className = "carpeta";
        const abierto = abrirTodo === null ? (q ? true : prof < 3) : abrirTodo;
        const h = document.createElement("div"); h.className = "nodo"; h.innerHTML = `<span class="ic">${abierto ? "📂" : "📁"}</span>${esc(k)}<span class="cn">${cuenta(n[k])}</span>`;
        const sub = ul(n[k], prof + 1); sub.style.display = abierto ? "" : "none";
        h.onclick = () => { const v = sub.style.display === "none"; sub.style.display = v ? "" : "none"; h.firstChild.textContent = v ? "📂" : "📁"; };
        li.append(h, sub); u.appendChild(li);
      });
      (n.__f || []).sort((a, b) => a.nombre.localeCompare(b.nombre)).forEach(a => {
        const li = document.createElement("li"); const d = document.createElement("div"); d.className = "nodo" + (state.explSel === a.id ? " sel" : "");
        d.innerHTML = `<span class="sw" style="--c:${LC[a.capa]}"></span><span class="ic">${icono(a)}</span>${esc(a.nombre)}<span class="cn">${a.lineas ? a.lineas + " l" : (a.bytes > 1048576 ? (a.bytes / 1048576).toFixed(1) + " MB" : Math.max(1, Math.round(a.bytes / 1024)) + " KB")}</span>`;
        d.onclick = () => { state.explSel = a.id; $$(".nodo.sel", cont).forEach(x => x.classList.remove("sel")); d.classList.add("sel"); renderDetalle($("#ex-det"), a.id, window.__exploradorIr); };
        li.appendChild(d); u.appendChild(li);
      });
      return u;
    }
    cont.appendChild(ul(raiz, 0));
    if (state.explSel && byId[state.explSel] && byId[state.explSel].fw === f) renderDetalle($("#ex-det"), state.explSel, window.__exploradorIr);
    else $("#ex-det").innerHTML = '<div class="vacio">Selecciona un archivo del árbol.</div>';
    abrirTodo = null;
  }
};

/* ======================= CICLO DE EJECUCIÓN ======================= */
renderers.ciclo = function (root) {
  root.innerHTML = `<div class="intro"><div><h2>Cómo funciona una ejecución</h2><p>Seleccione una plataforma y recorra las etapas para entender cómo se preparan las pruebas y sus evidencias.</p></div><div id="ci-seg"></div></div>
    <div class="tools"><button class="btn p" id="ci-play">▶ Reproducir</button><button class="btn" id="ci-prev">◀ Anterior</button><button class="btn" id="ci-next">Siguiente ▶</button></div>
    <div id="ci-tl"></div><div class="card" id="ci-det" style="margin-top:14px"></div>`;
  $("#ci-seg").appendChild(seg(FWS, state.cicloFw, v => { state.cicloFw = v; state.cicloIdx = 0; pintar(); }));
  let timer = null;
  $("#ci-play").onclick = () => { if (timer) { clearInterval(timer); timer = null; $("#ci-play").textContent = "▶ Reproducir"; return; } state.cicloIdx = 0; pintar(); $("#ci-play").textContent = "⏸ Pausar"; timer = setInterval(() => { if (state.cicloIdx >= C.ciclo.comun.length - 1) { clearInterval(timer); timer = null; $("#ci-play").textContent = "▶ Reproducir"; return; } state.cicloIdx++; pintar(); }, 2400); };
  $("#ci-prev").onclick = () => { state.cicloIdx = Math.max(0, state.cicloIdx - 1); pintar(); };
  $("#ci-next").onclick = () => { state.cicloIdx = Math.min(C.ciclo.comun.length - 1, state.cicloIdx + 1); pintar(); };
  pintar();
  function pintar() {
    const F = C.ciclo.comun, det = C.ciclo.detalle[state.cicloFw], art = C.ciclo.artefactos;
    const fase = (i) => { const f = F[i]; return `<div class="fase ${i === state.cicloIdx ? "on" : ""} ${i < state.cicloIdx ? "hecha" : ""}" data-i="${i}"><div class="nn">${i + 1} · ${f.ambito}</div><div class="hh">${f.titulo}</div></div>`; };
    $("#ci-tl").innerHTML = `<div class="timeline" style="grid-template-columns:1fr">${fase(0)}</div>
      <div class="bloque-loop"><span class="lbl">⟳ POR CADA CASO</span>
        <div class="timeline" style="grid-template-columns:1fr">${fase(1)}</div>
        <div class="bloque-loop" style="border-color:var(--steps)"><span class="lbl" style="color:var(--steps)">⟳ POR CADA PASO</span><div class="timeline">${fase(2)}${fase(3)}${fase(4)}</div></div>
        <div class="timeline" style="grid-template-columns:1fr">${fase(5)}</div></div>
      <div class="timeline" style="grid-template-columns:1fr">${fase(6)}</div>`;
    $$(".fase", $("#ci-tl")).forEach(e => e.onclick = () => { state.cicloIdx = +e.dataset.i; pintar(); });
    const f = F[state.cicloIdx];
    $("#ci-det").innerHTML = `<h3>${f.titulo} <span class="chip fw-${state.cicloFw}">${state.cicloFw}</span></h3>
      <ol class="pasos">${(det[f.hook] || []).map(x => `<li>${esc(x)}</li>`).join("")}</ol>
      <h4 style="margin-top:12px">Información relacionada</h4><div class="art">${(art[f.hook] || []).map(x => `<span>${esc(x)}</span>`).join("")}</div>`;
  }
};

/* ======================= DATOS Y REPORTES ======================= */
renderers.datos = function (root) {
  root.innerHTML = `<div class="intro"><div><h2>Resultados y evidencias</h2><p>De los datos de prueba al reporte: seleccione cada etapa para conocer su propósito. Las evidencias pueden contener información sensible.</p></div><div id="da-seg"></div></div>
    <div class="pipe" id="da-pipe"></div><div class="grid g2"><div class="card" id="da-det"></div><div class="card" id="da-word"></div></div>
    <details class="card dd" style="margin-top:16px"><summary>Referencia técnica: hojas y encabezados de Excel</summary><div class="in" id="da-xl"></div></details>`;
  $("#da-seg").appendChild(seg(FWS, state.datosFw, v => { state.datosFw = v; pintar(); }));
  const pipe = $("#da-pipe");
  C.pipeline.forEach((p, i) => {
    const d = document.createElement("div"); d.className = "pn"; d.dataset.id = p.id; d.style.setProperty("--c", p.c);
    d.innerHTML = `<div class="i">${p.i}</div><div class="tt">${p.t}</div><div class="ss mono">${esc(p.s)}</div>`;
    d.onclick = () => { state.pipeSel = p.id; pintar(); };
    pipe.appendChild(d); if (i < C.pipeline.length - 1) { const a = document.createElement("div"); a.className = "pa"; a.textContent = "➜"; pipe.appendChild(a); }
  });
  pintar();
  function pintar() {
    const f = state.datosFw, p = C.pipeline.find(x => x.id === state.pipeSel);
    $$(".pn", pipe).forEach(n => n.classList.toggle("on", n.dataset.id === p.id));
    const rel = D.archivos.filter(a => a.fw === f && p.arch.some(k => a.nombre === k || a.nombre.toLowerCase().includes(k.toLowerCase()) || a.capa === k || a.ext === k)).slice(0, 14);
    $("#da-det").innerHTML = `<h3 style="color:${p.c}">${p.i} ${p.t}</h3><ul class="pasos">${p.d.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      <details class="dd"><summary>Archivos técnicos relacionados en ${f}</summary><div class="in">${rel.length ? rel.map(a => `<span class="lnk" data-id="${esc(a.id)}">${esc(a.id.split("/").slice(1).join("/"))}</span>`).join("") : '<div class="muted small">—</div>'}</div></details>`;
    $$("#da-det .lnk").forEach(l => l.onclick = () => { mostrar("explorador"); window.__exploradorIr(l.dataset.id); });
    const wv = C.wordVars;
    $("#da-word").innerHTML = `<h3>Cómo interpretar la evidencia</h3><p>Los documentos Word se copian al reporte y se convierten a PDF. En WEB, si está activa, la grabación incluye páginas del navegador, no el escritorio.</p><p class="muted small">Si una etapa falla, el reporte puede estar incompleto. Proteja los archivos: pueden incluir datos sensibles.</p><details class="dd"><summary>Referencia técnica: variables de Word (${f})</summary><div class="in">
      <h4>Comunes</h4>${wv.comunes.map(v => `<span class="pill">{{${v}}}</span>`).join("")}<h4 style="margin-top:10px">Propias de ${f}</h4>${wv[f].map(v => `<span class="pill" style="border-color:${FWC[f]}">{{${v}}}</span>`).join("")}
      </div></details>`;
    const xl = D.archivos.filter(a => a.fw === f && a.ext === ".xlsx" && a.hojas && a.hojas.length);
    $("#da-xl").innerHTML = xl.length ? xl.map(a => `<details class="dd"><summary>${esc(a.nombre)} <span class="muted small">· ${a.hojas.length} hojas</span></summary><div class="in"><table class="t"><thead><tr><th>Hoja</th><th>Columnas</th></tr></thead><tbody>${a.hojas.map(s => `<tr><td class="mono">${esc(s.hoja)}</td><td>${s.columnas.map(c => `<span class="pill">${esc(c)}</span>`).join("") || '<span class="muted">—</span>'}</td></tr>`).join("")}</tbody></table></div></details>`).join("") : '<div class="muted">Sin archivos Excel.</div>';
  }
};

/* ======================= GUÍA: ¿QUÉ AUTOMATIZAR? (visual) ======================= */
function gvBox(titulo, lead) { const d = document.createElement("div"); d.className = "card gv"; d.innerHTML = `<h3>${titulo}</h3><p class="lead">${lead}</p>`; return d; }
function gvEx(el, t, txt) { el.innerHTML = `<b class="t">${esc(t)}</b>${esc(txt)}`; }

function gvEstrategia(b) {
  /* Pirámide */
  const niveles = [
    { n: "Pantalla (WEB / MOBILE / TER_EMU)", p: "≈ 10 %", w: "42%", c: "#e11d48", ex: "Un cliente inicia sesión, cotiza y emite una póliza de principio a fin.", tip: "Pocas pruebas y solo de los flujos críticos del negocio. Son más lentas y se rompen con más facilidad." },
    { n: "Servicios (API)", p: "≈ 30 %", w: "70%", c: "#f59e0b", ex: "El servicio de cotización devuelve la prima correcta para un asegurado de ejemplo.", tip: "Buen equilibrio: rápidas, estables y comprueban las reglas de negocio sin depender de la pantalla." },
    { n: "Componentes / unidades", p: "≈ 60 %", w: "100%", c: "#10b981", ex: "El cálculo de la prima se prueba solo, con cientos de datos, en segundos.", tip: "Las construye normalmente Desarrollo. Son las más rápidas y baratas; aquí conviene detectar la mayoría de los errores." }
  ];
  const p = gvBox("1. ¿En qué nivel conviene probar? (pirámide de pruebas)", "Toque cada nivel para ver un ejemplo. Entre más abajo, más rápida, barata y estable es la prueba.");
  const pir = document.createElement("div"); pir.className = "gv-pir"; const ex = document.createElement("div"); ex.className = "gv-ex";
  niveles.forEach((n, i) => { const bt = document.createElement("button"); bt.style.cssText = `width:${n.w};background:${n.c}`; bt.innerHTML = `${esc(n.n)}<br><span style="font-weight:400;font-size:12px">cantidad recomendada ${n.p}</span>`; bt.onclick = () => { $$("button", pir).forEach(x => x.classList.remove("on")); bt.classList.add("on"); gvEx(ex, "Ejemplo: " + n.n, n.ex + " — " + n.tip); }; pir.appendChild(bt); if (i === 1) setTimeout(() => bt.click()); });
  p.appendChild(pir); p.appendChild(ex); b.appendChild(p);

  /* Decisión */
  const preguntas = ["Se repite en cada versión", "El resultado esperado está claro", "La funcionalidad es estable (no cambia cada semana)", "Los datos y el ambiente se pueden controlar", "Un fallo tendría un impacto alto en el negocio", "Depende del criterio humano (diseño, usabilidad)"];
  const casos = [
    ["Login y consulta de póliza", [1, 1, 1, 1, 1, 0]],
    ["Cálculo de prima con 200 combinaciones", [1, 1, 1, 1, 1, 0]],
    ["Pantalla que está en rediseño", [0, 1, 0, 1, 0, 0]],
    ["Revisar que el diseño sea atractivo", [0, 0, 1, 1, 0, 1]],
    ["Prueba que se hará una sola vez", [0, 1, 1, 1, 0, 0]]
  ];
  const d = gvBox("2. ¿Lo automatizo? Pruébelo con un ejemplo", "Elija un ejemplo o marque sus propias respuestas. El resultado se actualiza solo.");
  const chips = document.createElement("div"); chips.className = "gv-chips"; const qs = document.createElement("div"); const ver = document.createElement("div");
  const cks = preguntas.map(t => { const r = document.createElement("label"); r.className = "gv-q"; r.innerHTML = `<input type="checkbox"><span>${esc(t)}</span>`; qs.appendChild(r); return $("input", r); });
  function calc() {
    const pos = cks.slice(0, 5).filter(c => c.checked).length, humano = cks[5].checked;
    let cls, t, s;
    if (humano || pos <= 2) { cls = "no"; t = "Mantener manual por ahora"; s = "Hay poco retorno o se requiere criterio humano. Revise más adelante cuando la funcionalidad sea estable." }
    else if (pos === 5 || (pos === 4 && cks[1].checked && cks[2].checked)) { cls = "ok"; t = "Automatizar: buen candidato"; s = "Se repite, es estable y el beneficio justifica el esfuerzo. Inclúyalo en el piloto o en la regresión." }
    else { cls = "mid"; t = "Automatizar más adelante / como piloto"; s = "Cumple parte de los criterios. Resuelva primero lo que falta (datos, estabilidad o resultado esperado)." }
    ver.className = "gv-verd " + cls; ver.innerHTML = `${t}<small>${s} (${pos} de 5 criterios a favor${humano ? ", requiere criterio humano" : ""})</small>`;
  }
  casos.forEach(([n, v]) => { const c = document.createElement("span"); c.className = "gv-chip"; c.textContent = n; c.onclick = () => { $$(".gv-chip", chips).forEach(x => x.classList.remove("on")); c.classList.add("on"); cks.forEach((k, i) => k.checked = !!v[i]); calc(); }; chips.appendChild(c); });
  cks.forEach(k => k.onchange = () => { $$(".gv-chip", chips).forEach(x => x.classList.remove("on")); calc(); });
  d.appendChild(chips); d.appendChild(qs); d.appendChild(ver); b.appendChild(d); chips.firstChild.click();

  /* Sí / No */
  const sn = document.createElement("div"); sn.className = "gv-two";
  sn.innerHTML = `<div class="card gv-yes"><h3>Sí conviene automatizar</h3><ul class="pasos"><li>Regresión que se repite en cada versión</li><li>Verificación rápida de humo (¿la versión sirve para seguir probando?)</li><li>Muchas combinaciones de datos o navegadores</li><li>Procesos críticos: pagos, emisión, login</li></ul></div><div class="card gv-no"><h3>Todavía no / nunca</h3><ul class="pasos"><li>Funcionalidad que cambia a diario</li><li>Pruebas de una sola vez</li><li>Usabilidad, apariencia y pruebas exploratorias</li><li>Casos que dependen de servicios de terceros inestables</li></ul></div>`;
  b.appendChild(sn);

  /* ROI */
  const r = gvBox("3. ¿Vale la pena? Calculadora de retorno", "Mueva los controles con sus propios números. Horas acumuladas en 12 meses: prueba manual contra automatizada.");
  const par = [["Minutos por ejecución manual", "min", 5, 240, 30], ["Ejecuciones por mes", "run", 1, 60, 20], ["Horas para construir la prueba", "build", 4, 200, 40], ["Horas de mantenimiento por mes", "mant", 0, 40, 6]];
  const val = {}; const out = document.createElement("div");
  par.forEach(([t, k, mn, mx, df]) => { val[k] = df; const row = document.createElement("div"); row.className = "gv-sl"; row.innerHTML = `<span>${t}</span><input type="range" min="${mn}" max="${mx}" value="${df}"><b>${df}</b>`; $("input", row).oninput = e => { val[k] = +e.target.value; $("b", row).textContent = val[k]; dib(); }; r.appendChild(row); });
  r.appendChild(out);
  function dib() {
    const m = val.min * val.run / 60, W = 560, H = 190, X = 36, Y = 12, mx = Math.max(val.build + val.mant * 12, m * 12, 1);
    const px = i => X + (W - X - 10) * i / 12, py = v => H - 24 - (H - 24 - Y) * v / mx;
    const pm = [], pa = []; for (let i = 0; i <= 12; i++) { pm.push(`${px(i)},${py(m * i)}`); pa.push(`${px(i)},${py(val.build + val.mant * i)}`); }
    const be = m > val.mant ? val.build / (m - val.mant) : null, hay = be !== null && be <= 12;
    const ahorro = Math.round(m * 12 - (val.build + val.mant * 12));
    out.innerHTML = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:640px;background:var(--bg2);border-radius:10px"><line x1="${X}" y1="${H - 24}" x2="${W - 10}" y2="${H - 24}" stroke="#444"/><line x1="${X}" y1="${Y}" x2="${X}" y2="${H - 24}" stroke="#444"/><polyline fill="none" stroke="#ff4d3d" stroke-width="3" points="${pm.join(" ")}"/><polyline fill="none" stroke="#34d399" stroke-width="3" points="${pa.join(" ")}"/>${hay ? `<circle cx="${px(be)}" cy="${py(m * be)}" r="6" fill="#f5a623"/>` : ""}<text x="${X + 6}" y="${Y + 12}" fill="#ff4d3d" font-size="12">Manual</text><text x="${X + 70}" y="${Y + 12}" fill="#34d399" font-size="12">Automatizado (construcción + mantenimiento)</text><text x="${W - 40}" y="${H - 8}" fill="#9aa1ad" font-size="11">mes 12</text><text x="${X}" y="${H - 8}" fill="#9aa1ad" font-size="11">mes 0</text></svg>
    <div class="gv-verd ${hay ? (ahorro > 0 ? "ok" : "mid") : "no"}">${hay ? `Se recupera la inversión en ≈ ${be.toFixed(1)} meses` : "No se recupera en 12 meses con estos números"}<small>${hay ? `En 12 meses el ahorro estimado es de ${ahorro} horas.` : "Pruebe con más ejecuciones, menos mantenimiento o pruebas más largas de ejecutar a mano."}</small></div>`;
  }
  dib(); b.appendChild(r);
}

function gvGobierno(b) {
  const roles = [
    ["Líder de calidad", "Dirige la estrategia, fija prioridades y responde ante el negocio."],
    ["Ing. de automatización", "Diseña, construye y mantiene las pruebas (Test Automation Engineer)."],
    ["Analista QA", "Define los casos, los datos y el resultado esperado."],
    ["Negocio / producto", "Aprueba la cobertura y acepta los resultados."],
    ["Desarrollo y operaciones", "Facilitan ambientes, accesos y que la aplicación sea fácil de probar."]
  ];
  const act = [
    ["Definir qué automatizar", ["A", "C", "R", "C", "I"]],
    ["Construir y mantener las pruebas", ["A", "R", "C", "I", "C"]],
    ["Preparar ambientes y datos", ["I", "C", "C", "I", "R"]],
    ["Revisar resultados y fallos", ["A", "R", "R", "I", "C"]],
    ["Aprobar cobertura y aceptar resultados", ["R", "C", "C", "A", "I"]],
    ["Decidir si la versión se libera", ["R", "I", "C", "A", "C"]]
  ];
  const col = { R: "#4aa3ff", A: "#f5a623", C: "#a970ff", I: "#94a3b8" };
  const g = gvBox("1. ¿Quién hace qué? Matriz de responsabilidades", "Toque el nombre de un rol para resaltarlo y ver su función. R = Hace · A = Responde por el resultado · C = Se le consulta · I = Se le informa.");
  const tb = document.createElement("table"); tb.className = "gv-raci"; const ex = document.createElement("div"); ex.className = "gv-ex";
  tb.innerHTML = `<thead><tr><th>Actividad</th>${roles.map((r, i) => `<th data-i="${i}">${esc(r[0])}</th>`).join("")}</tr></thead><tbody>${act.map(a => `<tr><td>${esc(a[0])}</td>${a[1].map((l, i) => `<td data-i="${i}"><span class="gv-l" style="background:${col[l]}">${l}</span></td>`).join("")}</tr>`).join("")}</tbody>`;
  $$("th[data-i]", tb).forEach(h => h.onclick = () => { const i = h.dataset.i; $$("[data-i]", tb).forEach(c => c.classList.toggle("on", c.dataset.i === i)); gvEx(ex, roles[i][0], roles[i][1]); });
  g.appendChild(tb); g.appendChild(ex); b.appendChild(g); $("th[data-i]", tb).click();

  const k = gvBox("2. ¿Cómo sabemos que aporta valor? Indicadores", "Ejemplo ilustrativo con datos de muestra. Toque un indicador para ver qué significa y qué hacer si empeora.");
  const ind = [
    ["Cobertura", "62 %", 62, "#4aa3ff", "Qué parte de lo prioritario ya está automatizado.", "Si es baja: priorice los procesos críticos que aún se prueban a mano."],
    ["Casos aprobados", "94 %", 94, "#34d399", "Porcentaje de casos que pasan en la ejecución.", "Si baja de golpe: puede ser un defecto real o un cambio en la aplicación. Revise el reporte."],
    ["Casos inestables", "4 %", 4, "#f5a623", "Casos que fallan sin que exista un defecto real (falsos positivos).", "Aíslelos y corríjalos pronto: restan confianza en todos los resultados."],
    ["Horas ahorradas", "120 h/mes", 75, "#a970ff", "Tiempo manual que se evita al ejecutar en automático.", "Compárelo con el costo de mantenimiento para conocer el retorno real."],
    ["Mantenimiento", "15 %", 15, "#f472b6", "Parte del esfuerzo del equipo dedicada a corregir pruebas.", "Si supera ~30 %: mejore el diseño y reutilice componentes."]
  ];
  const kp = document.createElement("div"); kp.className = "gv-kpi"; const ex2 = document.createElement("div"); ex2.className = "gv-ex";
  ind.forEach(i => { const bt = document.createElement("button"); bt.innerHTML = `<div class="muted small">${i[0]}</div><div class="v" style="color:${i[3]}">${i[1]}</div><div class="bar"><i style="width:${i[2]}%;background:${i[3]}"></i></div>`; bt.onclick = () => { $$("button", kp).forEach(x => x.classList.remove("on")); bt.classList.add("on"); gvEx(ex2, i[0], i[4] + " " + i[5]); }; kp.appendChild(bt); });
  k.appendChild(kp); k.appendChild(ex2); b.appendChild(k); $("button", kp).click();

  const rg = gvBox("3. Reglas de juego", "Acuerdos que el equipo debe cumplir siempre.");
  rg.innerHTML += `<div class="gv-two"><div class="card"><h3>🔐 Datos y accesos</h3><ul class="pasos"><li>Solo datos de prueba autorizados</li><li>Credenciales en un gestor seguro, no en archivos</li><li>Evidencias con acceso limitado</li></ul></div><div class="card"><h3>✅ Calidad de las pruebas</h3><ul class="pasos"><li>Revisión por pares antes de incorporar un caso</li><li>Casos pequeños e independientes</li><li>Un caso nuevo debe ser estable en varias ejecuciones</li></ul></div><div class="card"><h3>📌 Entrada y salida</h3><ul class="pasos"><li>Automatizar: flujo estable y resultado definido</li><li>Ejecutar: versión desplegada y datos listos</li><li>Entregar: resultados revisados y decisión registrada</li></ul></div></div>`;
  b.appendChild(rg);
}

function gvOperacion(b) {
  const ciclo = [
    ["🎯", "Seleccionar", "Se elige el caso con los criterios de la sección Estrategia.", "Ejemplo: «Emitir póliza» se repite cada versión y es crítico."],
    ["✏️", "Diseñar", "Se define el paso a paso, los datos y el resultado esperado.", "Ejemplo: dato de prueba autorizado y resultado «póliza emitida con número»."],
    ["🔧", "Construir", "El ingeniero de automatización lo programa en el proyecto.", "Ejemplo: se agrega el caso y los datos en el Excel del proyecto."],
    ["👀", "Revisar", "Otra persona revisa el caso antes de incorporarlo.", "Ejemplo: revisión por pares y confirmación del analista QA."],
    ["🧪", "Estabilizar", "Se ejecuta varias veces para confirmar que es confiable.", "Ejemplo: 5 ejecuciones seguidas sin fallos falsos."],
    ["▶️", "Ejecutar", "Entra a la ejecución regular (cada versión o cada noche).", "Ejemplo: humo con cada versión, regresión completa nocturna."],
    ["♻️", "Mantener / retirar", "Se actualiza ante cambios o se retira si ya no aporta.", "Ejemplo: cambió una pantalla y se ajusta el caso."]
  ];
  const c = gvBox("1. Ciclo de vida de una prueba automatizada", "Toque cada etapa para ver qué ocurre y un ejemplo.");
  const fl = document.createElement("div"); fl.className = "gv-flow"; const ex = document.createElement("div"); ex.className = "gv-ex";
  ciclo.forEach((e, i) => { const bt = document.createElement("button"); bt.innerHTML = `<span class="ic">${e[0]}</span>${i + 1}. ${e[1]}`; bt.onclick = () => { $$("button", fl).forEach(x => x.classList.remove("on")); bt.classList.add("on"); gvEx(ex, e[1], e[2] + " " + e[3]); }; fl.appendChild(bt); });
  c.appendChild(fl); c.appendChild(ex); b.appendChild(c); $("button", fl).click();

  const t = gvBox("2. Un día típico de ejecución", "Cómo se integran las pruebas al trabajo diario del equipo.");
  const tl = document.createElement("div"); tl.className = "gv-tl";
  [["Desarrollo entrega una versión", "Se despliega en el ambiente de pruebas."], ["Verificación de humo (≈ 10 min)", "Pocas pruebas críticas: ¿la versión sirve para seguir probando?"], ["Regresión completa (de noche)", "Todas las pruebas automáticas, sin intervención de nadie."], ["Reporte y evidencias", "HTML con aprobados, fallidos y omitidos; Word, PDF y, en WEB, video."], ["Revisión matutina", "El equipo revisa fallos y los clasifica (ver siguiente punto)."], ["Decisión y comunicación", "Se informa estado y riesgos al negocio, que decide si se libera."]].forEach(([a, s]) => { const d = document.createElement("div"); d.innerHTML = `<b>${esc(a)}</b><small>${esc(s)}</small>`; tl.appendChild(d); });
  t.appendChild(tl); b.appendChild(t);

  const arbol = {
    s: ["¿El fallo se repite al ejecutar de nuevo?", "Sí", "p2", "No", "r1"],
    p2: ["¿La aplicación realmente se comporta mal?", "Sí", "r2", "No", "p3"],
    p3: ["¿La aplicación cambió a propósito (nueva versión de pantalla o regla)?", "Sí", "r3", "No", "r4"]
  };
  const res = { r1: ["Caso inestable", "Aíslelo de la ejecución regular y corríjalo. No lo reporte como defecto.", "no"], r2: ["Defecto real", "Regístrelo con la evidencia (documento, captura o video) y dele seguimiento hasta cerrarlo.", "ok"], r3: ["Actualizar el caso", "El caso quedó desactualizado: el equipo técnico lo ajusta (mantenimiento).", "mid"], r4: ["Revisar datos o ambiente", "Verifique datos, accesos y disponibilidad del ambiente antes de culpar al caso o a la aplicación.", "mid"] };
  const a = gvBox("3. Un caso falló: ¿qué hago? (árbol de decisión)", "Responda las preguntas para saber cómo clasificar el fallo.");
  const cuerpo = document.createElement("div"); a.appendChild(cuerpo);
  function nodo(k) {
    if (res[k]) { const r = res[k]; cuerpo.innerHTML = `<div class="gv-verd ${r[2]}">${r[0]}<small>${r[1]}</small></div><button class="btn" style="margin-top:10px">Volver a empezar</button>`; $("button", cuerpo).onclick = () => nodo("s"); return; }
    const n = arbol[k]; cuerpo.innerHTML = `<div class="gv-ex"><b class="t">${esc(n[0])}</b></div><div class="gv-q2"><button class="btn p">${n[1]}</button><button class="btn">${n[3]}</button></div>`;
    const bs = $$("button", cuerpo); bs[0].onclick = () => nodo(n[2]); bs[1].onclick = () => nodo(n[4]);
  }
  nodo("s"); b.appendChild(a);
}

function gvDetalle(b) {
  const intro = document.createElement("div"); intro.className = "card";
  intro.innerHTML = `<p class="muted" style="margin:0">${esc(C.guia.nota)}</p>`;
  b.appendChild(intro);
  C.guia.estrategia.forEach(gr => {
    const h = document.createElement("div"); h.style.margin = "18px 0 8px";
    h.innerHTML = `<h3 style="color:${gr.c};margin:0">${esc(gr.g)}</h3><div class="muted small">${esc(gr.sub)}</div>`;
    b.appendChild(h);
    gr.items.forEach(p => {
      const d = document.createElement("div"); d.className = "paso";
      d.innerHTML = `<div class="hd"><div class="num" style="background:${gr.c};color:#fff">${esc(p.t.split(".")[0])}</div><div><div class="ttl">${esc(p.t.replace(/^\d+\.\s*/, ""))}</div><div class="sub">${esc(p.s)}</div></div></div><div class="bd"><ul class="pasos">${p.d.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>`;
      $(".hd", d).onclick = () => d.classList.toggle("open");
      b.appendChild(d);
    });
  });
}

/* ======================= GUÍA NUEVA PLATAFORMA ======================= */
renderers.guia = function (root) {
  root.innerHTML = `<div class="intro"><div><h2>Ampliar las pruebas</h2><p>Estrategia, gobierno y operación de la automatización funcional según buenas prácticas de ISTQB (Test Automation Engineer). También incluye cómo agregar casos al proyecto.</p></div><div id="gu-seg"></div></div><div id="gu-body"></div>`;
  $("#gu-seg").appendChild(seg(["¿Qué automatizar?", "Agregar casos"], state.guiaModo === "nueva" ? "¿Qué automatizar?" : "Agregar casos", v => { state.guiaModo = v === "¿Qué automatizar?" ? "nueva" : "casos"; pintar(); }));
  pintar();
  function pintar() {
    const b = $("#gu-body"); b.innerHTML = "";
    if (state.guiaModo === "casos") {
      const g = document.createElement("div"); g.className = "grid g3";
      FWS.forEach(f => {
        const c = document.createElement("div"); c.className = "card fwcard " + f;
        c.innerHTML = `<h3 style="color:${FWC[f]}">${f}: nuevo caso / flujo</h3><ol class="pasos">${C.guia.casos[f].map(x => `<li>${esc(x)}</li>`).join("")}</ol>`;
        g.appendChild(c);
      });
      b.appendChild(g);
      const r = document.createElement("div"); r.className = "card"; r.style.marginTop = "16px";
      r.innerHTML = `<h3>Antes de comenzar</h3><ul class="pasos"><li>Defina el resultado esperado y los responsables.</li><li>Use datos y accesos autorizados.</li><li>Acuerde qué evidencias se necesitan y quién puede consultarlas.</li><li>Revise aprobados, fallidos y omitidos; una omisión no equivale a una prueba aprobada.</li></ul>`;
      b.appendChild(r); return;
    }
    const sec = state.guiaSec || "Estrategia";
    const sg = document.createElement("div"); sg.style.margin = "0 0 14px";
    sg.appendChild(seg(["Estrategia", "Gobierno", "Operación", "Detalle ISTQB"], sec, v => { state.guiaSec = v; pintar(); }));
    b.appendChild(sg);
    ({ "Estrategia": gvEstrategia, "Gobierno": gvGobierno, "Operación": gvOperacion, "Detalle ISTQB": gvDetalle })[sec](b);
  }
};

/* ======================= RIESGOS ======================= */
renderers.riesgos = function (root) {
  root.innerHTML = `<div class="intro"><div><h2>Riesgos y decisiones</h2><p>Aspectos que conviene gestionar para proteger la información e interpretar correctamente los resultados.</p></div><div style="display:flex;gap:10px;flex-wrap:wrap"><div id="ri-s"></div><div id="ri-f"></div></div></div><div class="grid g2" id="ri-l"></div>`;
  $("#ri-s").appendChild(seg(["Todas", "Alta", "Media", "Baja"], state.riesgoSev, v => { state.riesgoSev = v; pintar(); }));
  $("#ri-f").appendChild(seg(["Todos", ...FWS], state.riesgoFw, v => { state.riesgoFw = v; pintar(); }));
  pintar();
  function pintar() {
    const l = C.riesgos.filter(r => (state.riesgoSev === "Todas" || r.s === state.riesgoSev) && (state.riesgoFw === "Todos" || r.fw.includes(state.riesgoFw)));
    $("#ri-l").innerHTML = l.map(r => `<div class="card"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="sev ${r.s}">${r.s}</span>${r.fw.split(" ").map(fwChip).join("")}</div><h3 style="margin-top:8px">${esc(r.t)}</h3><p class="muted">${esc(r.d)}</p><div class="regla"><b>Recomendación:</b> ${esc(r.r)}</div></div>`).join("") || '<div class="muted">Sin resultados.</div>';
  }
};

/* ---------- arranque ---------- */
initTabs();
mostrar((location.hash || "#resumen").slice(1));
window.addEventListener("hashchange", () => mostrar(location.hash.slice(1)));
})();
