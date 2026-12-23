"use strict";

// Launches and series: what is being prepared for sale, one thing at a time, on the pieces of the app.
const EN = new URLSearchParams(location.search).get("lang") === "en"
  || (!new URLSearchParams(location.search).get("lang") && localStorage.getItem("mercator-websites-language") === "en");
const T = (es, en) => (EN ? en : es);
const locale = EN ? "en-GB" : "es-ES";
const view = document.getElementById("launch-view");
const dialog = document.getElementById("launch-dialog");
const statusLine = document.getElementById("launch-status");
let tab = "preparing", search = "", current = null, seriesNow = null, seriesTimer = 0, version = 0, dirty = false;

function el(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key in node && typeof value !== "string") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter(child => child !== undefined && child !== null && child !== false));
  return node;
}
const button = (label, onclick, extra = {}) => el("button", {type: "button", class: "ghost", onclick, ...extra}, label);
const field = (label, control) => el("label", null, label, control);
const select = (name, options, value, extra = {}) => {
  const node = el("select", {name, ...extra}, options.map(([id, label]) => el("option", {value: id}, label)));
  if (value !== undefined && value !== null) node.value = value;
  return node;
};
const input = (name, value, extra = {}) => { const node = el("input", {name, ...extra}); node.value = value ?? ""; return node; };
const textarea = (name, value, rows, extra = {}) => { const node = el("textarea", {name, rows, ...extra}); node.value = value ?? ""; return node; };
const number = value => new Intl.NumberFormat(locale).format(value);
const money = (value, currency) => {
  if (value === "" || value === null || value === undefined) return "";
  try { return new Intl.NumberFormat(locale, {style: "currency", currency: currency || "EUR"}).format(Number(value)); }
  catch { return `${value} ${currency}`; }
};
const when = value => {
  const date = new Date(value);
  return !value || Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat(locale, {day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"}).format(date);
};
const size = bytes => (bytes >= 1e6 ? `${number(Math.round(bytes / 1e5) / 10)} MB` : `${number(Math.max(1, Math.round(bytes / 1000)))} kB`);
const lasts = seconds => { const m = Math.max(1, Math.round(seconds / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`; };
const comma = value => (Number(value) ? String(value).replace(/\.0+$/, "").replace(".", EN ? "." : ",") : "");

async function api(path, body) {
  const response = await fetch(path, body === undefined ? {cache: "no-store"}
    : {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body)});
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || T("Mercator no ha podido hacerlo.", "Mercator could not do that."));
  return data;
}
async function upload(launchId, file) {
  const response = await fetch(`/api/launches/${launchId}/upload?` + new URLSearchParams({name: file.name}), {method: "POST", body: file});
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw new Error(data.error || T("No se ha podido subir el archivo.", "The file could not be uploaded."));
  return data;
}
function say(text, undo) {
  statusLine.replaceChildren(text || "");
  if (undo) statusLine.append(" ", button(T("Deshacer", "Undo"), () => { say(""); undo(); }));
}
const fail = error => say(error.message);
async function busy(control, work) {
  if (control) control.disabled = true;
  try { return await work(); }
  catch (error) { fail(error); return null; }
  finally { if (control?.isConnected) control.disabled = false; }
}
function ask(title, body) {
  document.getElementById("launch-dialog-title").textContent = title;
  document.getElementById("launch-dialog-body").replaceChildren(...body);
  if (!dialog.open) dialog.showModal();
}
document.getElementById("launch-dialog-close").onclick = () => dialog.close();
const go = hash => { if (location.hash === "#" + hash) void route(); else location.hash = hash; };
const picker = (accept, multiple, take) => {
  const node = el("input", {type: "file", accept, multiple, hidden: true, onchange: () => { const files = [...node.files]; node.value = ""; if (files.length) take(files); }});
  return node;
};

// ---------------------------------------------------------------- the list

const STATE = {running: T("En marcha", "Under way"), waiting: T("Esperando a Vulcan", "Waiting for Vulcan"), stopped: T("Parada", "Stopped"), done: T("Terminada", "Finished")};
const launchState = l => (l.status === "out" ? (l.next_post ? T(`Publica el ${when(l.next_post)}`, `Posts on ${when(l.next_post)}`) : T("A la venta", "On sale"))
  : l.status === "archived" ? T("Archivado", "Archived") : l.waiting ? T(`${l.waiting} por decidir`, `${l.waiting} to decide`)
    : l.missing.length ? T(l.missing.length === 1 ? "Falta una cosa" : `Faltan ${l.missing.length} cosas`, l.missing.length === 1 ? "One thing missing" : `${l.missing.length} things missing`) : T("Listo para subir", "Ready to upload"));
const table = (caption, heads, rows) => el("div", {class: "table-wrap"}, el("table", {class: "launch-table"},
  el("caption", null, caption), el("thead", null, el("tr", null, heads.map(h => el("th", null, h)))), el("tbody", null, rows)));

async function showList() {
  const run = ++version;
  current = null; seriesNow = null; dirty = false;
  const tabs = el("div", {class: "seg", role: "tablist", "aria-label": T("Cuáles", "Which")},
    [["preparing", T("En preparación", "In preparation")], ["out", T("A la venta", "On sale")], ["archived", T("Archivados", "Archived")], ["series", T("Series", "Series")]]
      .map(([id, label]) => el("button", {type: "button", role: "tab", "aria-selected": String(tab === id), onclick: () => { tab = id; void showList(); }}, label)));
  const box = el("div", null, el("p", {class: "loading"}, T("Cargando…", "Loading…")));
  const query = input("q", search, {type: "search", placeholder: T("Título, texto, etiqueta…", "Title, text, tag…")});
  let pause = 0;
  query.addEventListener("input", () => { search = query.value; clearTimeout(pause); pause = setTimeout(() => void fill(), 250); });
  view.replaceChildren(el("div", {class: "pub-toolbar"}, tabs,
    tab === "series" ? null : el("label", {class: "inline search"}, T("Buscar", "Search"), query),
    button(T("Preparar una carpeta", "Prepare a folder"), () => void prepare(), {id: "prepare-folder"})), box);

  async function fill() {
    try {
      if (tab === "series") {
        const {series} = await api("/api/launches/series");
        if (run !== version) return;
        box.replaceChildren(series.length ? table(T("Carpetas preparadas", "Prepared folders"), [T("Serie", "Series"), T("Piezas", "Pieces"), T("Estado", "State"), T("Empezada", "Started")],
          series.map(s => el("tr", null, el("td", null, el("a", {href: `#serie-${s.id}`}, s.title)),
            el("td", null, s.done === s.total ? number(s.total) : T(`${s.done || 0} de ${s.total}`, `${s.done || 0} of ${s.total}`)),
            el("td", null, STATE[s.state] || s.state), el("td", null, when(s.created_at)))))
          : el("p", {class: "empty"}, T("Ninguna carpeta preparada.", "No folder prepared.")));
        return;
      }
      const {launches} = await api("/api/launches?" + new URLSearchParams({status: tab, q: search}));
      if (run !== version) return;
      box.replaceChildren(launches.length ? table(T("Lanzamientos", "Launches"), [T("Lanzamiento", "Launch"), T("Precio", "Price"), T("Estado", "State")],
        launches.map(l => {
          const cover = l.cover || l.proposed?.cover;
          return el("tr", {"data-hoard-thing": l.ref, "data-hoard-type": "product", "data-hoard-title": l.title},
            el("td", null, el("a", {href: `#lanzamiento-${l.id}`, class: "launch-name"},
              cover ? el("img", {src: cover, alt: "", loading: "lazy"}) : el("span", {class: "launch-nophoto"}), el("span", null, l.title))),
            el("td", null, money(l.price || l.proposed?.price, l.currency) || "—"),
            el("td", {class: l.missing.length || l.waiting ? "pending" : "ok"}, launchState(l)));
        }))
        : el("p", {class: "empty"}, search ? T("Nada coincide.", "Nothing matches.")
          : {preparing: T("No hay nada en preparación.", "Nothing in preparation."), out: T("Nada a la venta todavía.", "Nothing on sale yet."), archived: T("No hay archivados.", "Nothing archived.")}[tab]));
    } catch (error) {
      if (run === version) box.replaceChildren(el("p", {class: "error"}, error.message), button(T("Reintentar", "Retry"), () => void fill()));
    }
  }
  await fill();
}

// ---------------------------------------------------------------- starting a launch

async function fromFile(file) {
  const {launch} = await api("/api/launches", {title: file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ")});
  await upload(launch.id, file);
  dialog.close();
  go(`lanzamiento-${launch.id}`);
}

function createDialog() {
  const name = input("q", "", {type: "search", autocomplete: "off", placeholder: T("Título, producto o cosa de otra app", "Title, product or thing from another app")});
  const results = el("ul", {class: "media-source-results"});
  const message = el("p", {class: "form-message", role: "status"});
  const start = async (control, body) => {
    control.disabled = true;
    try {
      const got = await api("/api/launches", body);
      dialog.close();
      go(`lanzamiento-${got.launch.id}`);
    } catch (error) { message.textContent = error.message; control.disabled = false; }
  };
  const row = (label, detail, body) => el("li", null, button(label, event => void start(event.currentTarget, body)), el("small", null, detail));
  let pause = 0, asked = 0;
  async function look() {
    const q = name.value.trim(), mine = ++asked;
    const [catalog, hub] = await Promise.all([
      api("/api/catalog?" + new URLSearchParams({limit: 10, query: q})).catch(() => ({items: []})),
      api("/api/family/hub/api/things?" + new URLSearchParams({limit: 24, q})).catch(() => ({things: []}))]);
    if (mine !== asked) return;
    const others = (hub.things || []).filter(x => x.app !== "mercator" && ["mesh", "print", "document", "image", "audio", "deck", "video"].includes((x.type || "").split("/")[0]));
    results.replaceChildren(...[
      q ? row(T(`Empezar «${q}» desde cero`, `Start “${q}” from scratch`), "", {title: q}) : null,
      ...others.slice(0, 10).map(x => row(x.title, x.app_name || x.app, {source: x.uri, title: x.title})),
      ...(catalog.items || []).map(x => row(x.title, T("Catálogo", "Catalogue"), {product_id: x.id}))].filter(Boolean));
  }
  name.addEventListener("input", () => { clearTimeout(pause); pause = setTimeout(look, 220); });
  const file = picker("", false, files => void fromFile(files[0]).catch(error => { message.textContent = error.message; }));
  ask(T("Qué vas a vender", "What are you selling"), [name, results, el("div", {class: "dlg-actions"}, button(T("Elegir un archivo", "Choose a file"), () => file.click()), file), message]);
  name.focus();
  void look();
}
document.getElementById("new-launch").onclick = createDialog;

// ---------------------------------------------------------------- one launch

async function showLaunch(id) {
  const run = ++version;
  seriesNow = null; dirty = false;
  if (current?.launch.id !== id) view.replaceChildren(el("p", {class: "loading"}, T("Cargando…", "Loading…")));
  try {
    const [{launch}, {licences}, meta] = await Promise.all([api(`/api/launches/${id}`), api("/api/launches/licences"), api("/api/publishing/meta")]);
    if (run !== version) return;
    const same = current?.launch.id === id;
    current = {launch, licences, platforms: meta.platforms, lang: same ? current.lang : "", photo: same ? current.photo : 0, crop: same ? current.crop : ""};
    build();
  } catch (error) {
    if (run !== version) return;
    current = null;
    view.replaceChildren(el("p", {class: "empty"}, error.message), button(T("Volver a la lista", "Back to the list"), () => go("lanzamientos")));
  }
}

const box = (title, ...children) => el("section", {class: "launch-box"}, el("h3", null, title), ...children);

/** Redraw what a change in the store moved, without touching the forms being written. */
function set(launch) {
  if (!current || current.launch.id !== launch.id) return;
  current.launch = launch;
  drawHead(); drawMedia(); drawChecks(); drawPosts(); drawPage(); drawSums();
}
async function change(path, body, control) {
  const got = await busy(control, () => api(path, {launch_id: current.launch.id, ...body}));
  if (got?.launch) set(got.launch);
  return got;
}

function build() {
  view.replaceChildren(el("section", {class: "post-detail"},
    el("div", {id: "launch-head", class: "post-detail-head"}),
    el("div", {class: "launch-grid"},
      el("div", null, el("div", {id: "launch-media"}), el("div", {id: "launch-pending"}), el("div", {id: "launch-near"})),
      el("div", null, el("div", {id: "launch-checks"}), el("div", {id: "launch-listing"}), el("div", {id: "launch-price"}), el("div", {id: "launch-posts"}), el("div", {id: "launch-page"})))));
  drawHead(); drawMedia(); drawListing(); drawPrice(); drawChecks(); drawPosts(); drawPage();
  void drawPending(); void drawNear();
}

function listingText(l) {
  return [l.title, money(l.price, l.currency), l.description, l.tags.join(", ")].filter(Boolean).join("\n\n");
}

function drawHead() {
  const l = current.launch, missing = l.checks.filter(c => !c.ok).length;
  const family = window.mercatorFamilyView;
  const copy = family.copyButton(l.ref, EN ? "en" : "es");
  copy.className = "ghost";
  document.getElementById("launch-head").replaceChildren(
    el("h2", {tabindex: "-1", "data-hoard-thing": l.ref, "data-hoard-type": "product", "data-hoard-title": l.title, "data-hoard-drag": "off"}, l.title),
    el("div", {class: "post-detail-actions"},
      button(T("Volver a la lista", "Back to the list"), () => go("lanzamientos")),
      l.status === "out" ? el("span", {class: "badge ok"}, T("A la venta", "On sale")) : button(T("Marcar a la venta", "Mark as on sale"), () => sellDialog()),
      el("a", {class: "ghost launch-link", id: "launch-zip", href: `/api/launches/${l.id}/package`, download: ""}, T("Preparar ZIP", "Prepare ZIP")),
      button(T("Copiar la ficha", "Copy the listing"), async () => {
        try { await navigator.clipboard.writeText(listingText(current.launch)); say(T("Ficha copiada.", "Listing copied.")); }
        catch { say(T("No se ha podido copiar.", "Could not copy.")); }
      }),
      copy,
      l.status === "archived"
        ? button(T("Sacar del archivo", "Take out of the archive"), event => void change("/api/launches/update", {status: "preparing"}, event.currentTarget))
        : button(T("Archivar", "Archive"), async event => {
          const before = current.launch.status, ident = current.launch.id;
          if (await change("/api/launches/update", {status: "archived"}, event.currentTarget)) {
            say(T("Archivado.", "Archived."), () => void api("/api/launches/update", {launch_id: ident, status: before}).then(got => set(got.launch), fail));
          }
        })),
    el("p", {class: "table-note launch-summary"}, missing ? T(missing === 1 ? "Falta una cosa" : `Faltan ${missing} cosas`, missing === 1 ? "One thing missing" : `${missing} things missing`) : T("Listo para subir", "Ready to upload")));
}

function sellDialog() {
  const link = input("url", current.launch.url, {type: "url", placeholder: "https://"});
  ask(T("Dónde se vende", "Where it is sold"), [field(T("Enlace de venta", "Shop link"), link),
    el("div", {class: "dlg-actions"}, el("button", {type: "button", class: "primary", onclick: async event => {
      if (await change("/api/launches/update", {status: "out", url: link.value}, event.currentTarget)) { dialog.close(); say(T("A la venta.", "On sale.")); document.querySelector('#launch-price [name="url"]').value = current.launch.url; }
      else dialog.close();
    }}, T("Marcar a la venta", "Mark as on sale")))]);
}

async function addFiles(files) {
  const id = current.launch.id;
  for (const file of files) {
    say(T(`Subiendo ${file.name}…`, `Uploading ${file.name}…`));
    try { const got = await upload(id, file); set(got.launch); say(T("Añadido.", "Added.")); }
    catch (error) { fail(error); return; }
  }
}
// Files dropped anywhere on an open launch are added to it, like with its two "add" buttons.
function dropFiles() {
  let depth = 0, notice = null;
  const carries = event => Array.from(event.dataTransfer?.types || []).includes("Files");
  const open = () => current && document.getElementById("launch-media") && !document.getElementById("launch-dialog").open;
  const hide = () => { depth = 0; notice?.remove(); notice = null; };
  window.addEventListener("dragenter", event => {
    if (!carries(event) || !open()) return;
    event.preventDefault(); depth += 1;
    if (notice) return;
    notice = el("div", {role: "status", style: "position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:40;pointer-events:none;white-space:nowrap;padding:.7rem 1.1rem;background:var(--hoard-sunken);border:1px dashed var(--hoard-accent);border-radius:var(--hoard-radius-sm)"}, T("Suelta para añadirlo", "Drop to add it"));
    document.body.append(notice);
  });
  window.addEventListener("dragover", event => { if (carries(event) && open()) event.preventDefault(); });
  window.addEventListener("dragleave", event => { if (carries(event) && notice && --depth <= 0) hide(); });
  window.addEventListener("drop", event => {
    hide();
    if (!carries(event) || !open() || event.defaultPrevented) return;
    event.preventDefault();
    void addFiles([...event.dataTransfer.files]);
  });
}
dropFiles();
// Ctrl+S saves the form being written in (the listing one if the focus is elsewhere).
document.addEventListener("keydown", event => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return;
  const form = event.target.closest?.("form.launch-form") || document.querySelector("#launch-listing form.launch-form");
  if (!form) return;
  event.preventDefault();
  form.requestSubmit();
});
async function removeFile(file, control) {
  const got = await change("/api/launches/remove-file", {file_id: file.id}, control);
  if (got) say(T(`Quitado: ${file.name}`, `Removed: ${file.name}`), got.undo ? () => void api("/api/launches/add", got.undo.arguments).then(back => set(back.launch), fail) : null);
}
async function move(media, from, to) {
  const ids = media.map(f => f.id);
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  current.photo = to;
  await change("/api/launches/order", {file_ids: ids});
}

function drawMedia() {
  const l = current.launch, media = l.files.filter(f => f.role !== "file"), sold = l.files.filter(f => f.role === "file");
  current.photo = Math.max(0, Math.min(current.photo, media.length - 1));
  const now = media[current.photo];
  const photos = picker("image/*,video/*", true, files => void addFiles(files));
  const files = picker("", true, chosen => void addFiles(chosen));
  const stage = el("div", {class: "launch-stage" + (now?.role === "photo" && current.crop ? " crop-" + current.crop : "")},
    now ? (now.role === "photo" ? el("img", {src: now.url, alt: now.name}) : el("video", {src: now.url, controls: true, preload: "metadata"}))
      : el("p", {class: "empty"}, T("Todavía no hay fotos.", "No photos yet.")));
  const tools = now ? el("div", {class: "launch-row"},
    el("span", {class: "table-note"}, current.photo === 0 && now.role === "photo" ? T("Portada", "Cover") : now.name),
    now.role === "photo" ? el("div", {class: "seg small", role: "tablist", "aria-label": T("Recorte", "Crop")},
      [["", T("Entera", "Whole")], ["desktop", "16:9"], ["mobile", "4:5"]].map(([id, label]) => el("button", {type: "button", role: "tab", "aria-selected": String(current.crop === id), onclick: () => { current.crop = id; drawMedia(); }}, label))) : null,
    button("‹", () => void move(media, current.photo, current.photo - 1), {disabled: current.photo === 0, "aria-label": T("Mover antes", "Move earlier")}),
    button("›", () => void move(media, current.photo, current.photo + 1), {disabled: current.photo === media.length - 1, "aria-label": T("Mover después", "Move later")}),
    button(T("Quitar", "Remove"), event => void removeFile(now, event.currentTarget), {class: "ghost danger"})) : null;
  const strip = el("div", {class: "launch-strip"}, media.map((f, i) => el("button", {type: "button", "aria-pressed": String(i === current.photo), title: f.name, draggable: "true", onclick: () => { current.photo = i; drawMedia(); },
      // Arrows choose the photo and Alt+arrows move it; dragging it onto another takes that place.
      onkeydown: event => {
        const step = {ArrowLeft: -1, ArrowRight: 1}[event.key], to = i + (step || 0);
        if (!step || to < 0 || to >= media.length) return;
        event.preventDefault();
        const focus = () => document.querySelectorAll(".launch-strip button")[to]?.focus();
        if (event.altKey) void move(media, i, to).then(focus); else { current.photo = to; drawMedia(); focus(); }
      },
      ondragstart: event => { event.dataTransfer.setData("application/x-mercator-photo", String(i)); event.dataTransfer.effectAllowed = "move"; },
      ondragover: event => { if (event.dataTransfer.types.includes("application/x-mercator-photo")) event.preventDefault(); },
      ondrop: event => { const from = event.dataTransfer.getData("application/x-mercator-photo"); if (from === "") return; event.preventDefault(); if (Number(from) !== i) void move(media, Number(from), i); }},
    f.role === "photo" ? el("img", {src: f.url, alt: f.name}) : el("span", null, T("vídeo", "clip")))));
  document.getElementById("launch-media").replaceChildren(
    box(T("Fotos y vídeos", "Photos and clips"), stage, tools, strip,
      el("div", {class: "launch-row"}, button(T("Añadir fotos o vídeos", "Add photos or clips"), () => photos.click(), {id: "add-photos"}), photos,
        l.files.some(f => f.role === "file" && f.type.startsWith("mesh/")) ? button(T("Hacerlas con la pieza", "Make them from the piece"), () => void prepare({launch_ids: [l.id], names: [l.title]})) : null)),
    box(T("Lo que se vende", "What is sold"),
      sold.length ? el("ul", {class: "launch-files"}, sold.map(f => el("li", null, el("span", null, f.name), el("small", null, size(f.bytes)),
        el("a", {class: "ghost launch-link", href: f.url, download: f.name}, T("Guardar", "Download")),
        button(T("Quitar", "Remove"), event => void removeFile(f, event.currentTarget), {class: "ghost danger", "aria-label": T(`Quitar ${f.name}`, `Remove ${f.name}`)}))))
        : el("p", {class: "empty"}, T("Ningún archivo.", "No files.")),
      el("div", {class: "launch-row"}, button(T("Añadir archivo", "Add file"), () => files.click(), {id: "add-file"}), files),
      l.source_ref ? el("p", {class: "table-note launch-source"}, T("Sale de ", "Comes from "), el("a", {href: l.source_ref, "data-hoard-uri": l.source_ref}, l.source_ref)) : null));
  const source = document.querySelector(".launch-source");
  if (source) window.mercatorFamilyView.enhance(source, {describe: false});
}

async function drawNear() {
  const id = current.launch.id;
  const got = await api(`/api/launches/${id}/nearby`).catch(() => null);
  const target = document.getElementById("launch-near");
  if (!target || current?.launch.id !== id || !got?.things?.length) return;
  target.replaceChildren(box(T("En otras apps", "In other apps"), el("ul", {class: "launch-files"}, got.things.slice(0, 8).map(x => {
    const row = el("li", null, el("span", null, x.title), el("small", null, x.app_name || x.app),
      button(T("Añadir", "Add"), async event => { if (await change("/api/launches/add", {source: x.uri}, event.currentTarget)) row.remove(); }));
    return row;
  }))));
}

// ---- what a preparation proposed and nobody has decided yet

async function proposals(uri) {
  const {proposals: found} = await api("/api/family/proposals?" + new URLSearchParams({uri}));
  return Promise.all(found.filter(p => p.counts.pending).map(p => api(`/api/family/proposals/${p.id}`)));
}
function shownValue(path, value) {
  if (value && typeof value === "object" && value.$blob) {
    const src = `/api/family/proposals/blob/${value.$blob}`;
    return value.role === "photo" ? el("img", {src, alt: value.name || ""}) : value.role === "clip" ? el("video", {src, controls: true, preload: "metadata"}) : el("span", null, value.name || "");
  }
  if (value && typeof value === "object" && value.role) return el("span", null, value.name || value.id);
  if (Array.isArray(value)) return el("span", null, value.join(", "));
  if (value && typeof value === "object") return el("span", null, Object.entries(value).map(([k, v]) => `${COSTS[k] || k}: ${v}`).join(", "));
  if (path === "price") return el("span", null, money(value, current.launch.currency));
  if (path === "licence") return el("span", null, current.licences.find(x => x.id === value)?.[EN ? "en" : "es"] || value || "");
  return el("span", null, String(value ?? ""));
}

async function drawPending() {
  const launch = current.launch;
  let open;
  try { open = await proposals(launch.ref); } catch { return; }
  const target = document.getElementById("launch-pending");
  if (!target || current?.launch.id !== launch.id) return;
  const rows = open.flatMap(p => p.changes.filter(c => c.status === "pending").map(c => ({proposal: p.id, change: c})));
  if (!rows.length) { target.replaceChildren(); return; }
  const decide = async (some, how, control) => {
    const done = [];
    const ok = await busy(control, async () => {
      for (const id of new Set(some.map(r => r.proposal))) {
        const got = await api(`/api/family/proposals/${id}/decide`, {[how]: some.filter(r => r.proposal === id).map(r => r.change.id)});
        done.push({id, changes: [...(got.kept || []), ...(got.also_kept || []), ...(got.discarded || []), ...(got.also_discarded || [])], stale: (got.stale || []).length});
      }
      return true;
    });
    if (!ok) return;
    await showLaunch(launch.id);
    const stale = done.reduce((n, d) => n + d.stale, 0);
    say(stale ? T("Algunos no se han podido aplicar porque la ficha ha cambiado.", "Some could not be applied because the listing changed.")
      : how === "keep" ? T("Conservado.", "Kept.") : T("Descartado.", "Discarded."), () => void (async () => {
      for (const d of done) if (d.changes.length) await api(`/api/family/proposals/${d.id}/undo`, {changes: d.changes});
      await showLaunch(launch.id);
    })().catch(fail));
  };
  target.replaceChildren(box(T("Por decidir", "To decide"),
    el("div", {class: "launch-row"}, el("button", {type: "button", class: "primary", id: "keep-all", onclick: event => void decide(rows, "keep", event.currentTarget)}, T("Conservar todo", "Keep all")),
      button(T("Descartar todo", "Discard all"), event => void decide(rows, "discard", event.currentTarget), {class: "ghost danger"})),
    el("ul", {class: "launch-pending"}, rows.map(row => el("li", null,
      el("strong", null, typeof row.change.label === "string" ? row.change.label : row.change.label?.[EN ? "en" : "es"] || row.change.path),
      shownValue(row.change.path, row.change.after),
      el("div", {class: "launch-row"}, button(T("Conservar", "Keep"), event => void decide([row], "keep", event.currentTarget)),
        button(T("Descartar", "Discard"), event => void decide([row], "discard", event.currentTarget))))))));
}

// ---- the listing

function drawListing() {
  const l = current.launch, end = current.lang;
  const tabs = el("div", {class: "seg small", role: "tablist", "aria-label": T("Idioma de la ficha", "Language of the listing")},
    [["", "Español"], ["_en", "English"]].map(([id, label]) => el("button", {type: "button", role: "tab", "aria-selected": String(end === id), onclick: () => {
      if (dirty && !confirm(T("Hay cambios sin guardar. ¿Cambiar de idioma y perderlos?", "There are unsaved changes. Switch language and lose them?"))) return;
      dirty = false; current.lang = id; drawListing();
    }}, label)));
  const title = input("title" + end, l["title" + end] === "Sin título" ? "" : l["title" + end], {maxlength: "300", id: "launch-title"});
  const words = el("span", {class: "counter"});
  const text = textarea("description" + end, l["description" + end], "7", {id: "launch-description"});
  const count = () => { const n = text.value.trim().split(/\s+/).filter(Boolean).length; words.textContent = T(n === 1 ? "1 palabra" : `${n} palabras`, n === 1 ? "1 word" : `${n} words`); };
  text.addEventListener("input", count); count();
  const tags = input("tags", l.tags.join(", "), {id: "launch-tags", placeholder: T("Separadas por comas", "Comma separated")});
  const steps = textarea("instructions" + end, l["instructions" + end], "3");
  const form = el("form", {class: "launch-form", oninput: () => { dirty = true; }, onsubmit: async event => {
    event.preventDefault();
    const body = {tags: tags.value.split(/[,;\n]+/).map(t => t.trim()).filter(Boolean), ["description" + end]: text.value, ["instructions" + end]: steps.value};
    if (title.value.trim() || end) body["title" + end] = title.value;
    if (await change("/api/launches/update", body, form.querySelector("[type=submit]"))) { dirty = false; say(T("Ficha guardada.", "Listing saved.")); tags.value = current.launch.tags.join(", "); }
  }},
    field(T("Título", "Title"), title), field(T("Descripción", "Description"), text), words, field(T("Etiquetas", "Tags"), tags),
    field(T("Instrucciones de impresión o de uso", "Print or use instructions"), steps),
    el("div", {class: "launch-row"}, el("button", {type: "submit", class: "primary"}, T("Guardar ficha", "Save listing"))));
  document.getElementById("launch-listing").replaceChildren(box(T("Ficha", "Listing"), tabs, form));
}

// ---- price, licence and shop

const COSTS = {fee_percent: T("Comisión de la tienda (%)", "Shop fee (%)"), grams: T("Material (g)", "Material (g)"), price_kg: T("Precio del material por kilo", "Material price per kilo"),
  hours: T("Trabajo (h)", "Work (h)"), price_hour: T("Precio de la hora", "Hourly price"), other: T("Otros gastos", "Other costs")};

function drawPrice() {
  const l = current.launch;
  const price = input("price", comma(l.price), {inputmode: "decimal", id: "launch-price-input"});
  const currency = select("currency", [["EUR", "€ EUR"], ["USD", "$ USD"], ["GBP", "£ GBP"]], l.currency);
  const costs = Object.entries(COSTS).map(([name, label]) => [name, input(name, comma(l.costs[name]), {inputmode: "decimal"}), label]);
  const about = el("p", {class: "table-note"});
  const licence = select("licence", [["", T("Sin elegir", "Not chosen")], ...current.licences.map(x => [x.id, EN ? x.en : x.es])], l.licence, {id: "launch-licence"});
  const says = () => { const x = current.licences.find(item => item.id === licence.value); about.textContent = x ? x.says[EN ? "en" : "es"] : ""; };
  licence.addEventListener("change", says); says();
  const url = input("url", l.url, {type: "url", placeholder: "https://"});
  const form = el("form", {class: "launch-form", onsubmit: async event => {
    event.preventDefault();
    const body = {price: price.value, currency: currency.value, licence: licence.value, url: url.value,
      costs: Object.fromEntries(costs.map(([name, control]) => [name, control.value]))};
    if (await change("/api/launches/update", body, form.querySelector("[type=submit]"))) say(T("Precio guardado.", "Price saved."));
  }},
    el("div", {class: "launch-fields"}, field(T("Precio", "Price"), price), field(T("Moneda", "Currency"), currency), costs.map(([, control, label]) => field(label, control))),
    el("p", {id: "launch-sums", class: "launch-sums"}),
    field(T("Licencia", "Licence"), licence), about, field(T("Enlace de venta", "Shop link"), url),
    el("div", {class: "launch-row"}, el("button", {type: "submit", class: "primary"}, T("Guardar precio", "Save price"))));
  document.getElementById("launch-price").replaceChildren(box(T("Precio y licencia", "Price and licence"), form));
  drawSums();
}
function drawSums() {
  const target = document.getElementById("launch-sums");
  if (!target) return;
  const l = current.launch, p = l.pricing;
  target.replaceChildren(...[p.floor ? T(`Cubre gastos desde ${money(p.floor, l.currency)}. `, `Breaks even at ${money(p.floor, l.currency)}. `) : "",
    p.left === null ? "" : el("strong", {class: Number(p.left) < 0 ? "error" : "ok"}, T(`Te queda por venta: ${money(p.left, l.currency)}`, `You keep per sale: ${money(p.left, l.currency)}`))].filter(Boolean));
}

// ---- what is missing, posts and the page with orders

function drawChecks() {
  const l = current.launch;
  const focus = (selector, lang) => () => {
    if (lang !== undefined && current.lang !== lang) { current.lang = lang; dirty = false; drawListing(); }
    const node = document.querySelector(selector);
    node.scrollIntoView({block: "center"}); node.focus();
  };
  const fix = {file: ["#add-file", T("Añadir", "Add")], photos: ["#add-photos", T("Añadir", "Add")], description: ["#launch-description", T("Escribir", "Write"), ""],
    english: ["#launch-description", T("Escribir", "Write"), "_en"], tags: ["#launch-tags", T("Escribir", "Write")], price: ["#launch-price-input", T("Escribir", "Write")],
    licence: ["#launch-licence", T("Elegir", "Choose")], posts: ["#plan-start", T("Planear", "Plan")]};
  document.getElementById("launch-checks").replaceChildren(box(T("Qué falta", "What is missing"), el("ul", {class: "launch-checks"}, l.checks.map(c => el("li", {class: c.ok ? "ok" : "pending"},
    el("span", {"aria-hidden": "true"}, c.ok ? "✓" : "–"), el("span", null, c.text[EN ? "en" : "es"]),
    !c.ok && fix[c.id] ? button(fix[c.id][1], focus(fix[c.id][0], fix[c.id][2])) : null,
    !c.ok && c.id === "rights" ? button(T("Lo sé, seguir", "I know, go on"), event => void change("/api/launches/update", {rights_ok: true}, event.currentTarget)) : null)))));
}

function drawPosts() {
  const l = current.launch, label = id => current.platforms.find(p => p.id === id)?.label || id;
  const taken = new Set(l.posts.map(p => p.platform)), clip = l.files.some(f => f.role === "clip");
  const boxes = current.platforms.filter(p => p.id !== "other").map(p => {
    const has = taken.has(p.id), needs = p.media === "video" && !clip;
    return el("label", {class: "launch-check"}, el("input", {type: "checkbox", name: "platforms", value: p.id, checked: !has && !needs && p.id !== "youtube", disabled: has}),
      p.label, has ? el("small", null, T("ya tiene", "already has one")) : needs ? el("small", null, T("sin vídeo", "no clip")) : null);
  });
  const tomorrow = new Date(Date.now() + 864e5);
  const start = input("start", `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`, {type: "date", id: "plan-start"});
  const hour = input("hour", "", {type: "time"});
  const every = select("every_days", [["1", T("Cada día", "Every day")], ["2", T("Cada 2 días", "Every 2 days")], ["3", T("Cada 3 días", "Every 3 days")], ["7", T("Cada semana", "Every week")], ["0", T("Todas a la vez", "All at once")]], "2");
  const form = el("form", {class: "launch-form", onsubmit: async event => {
    event.preventDefault();
    const platforms = [...form.querySelectorAll("[name=platforms]:checked")].map(node => node.value);
    if (!platforms.length) { say(T("Elige alguna red.", "Choose a network.")); return; }
    const got = await change("/api/launches/posts", {platforms, start: start.value, hour: hour.value, every_days: Number(every.value)}, form.querySelector("[type=submit]"));
    if (got) say(T(`${got.created.length} publicaciones en el calendario.`, `${got.created.length} posts in the calendar.`));
  }},
    el("div", {class: "launch-checkboxes"}, boxes),
    el("div", {class: "launch-fields"}, field(T("La primera", "The first"), start), field(T("Hora", "Time"), hour), field(T("Ritmo", "Pace"), every)),
    el("div", {class: "launch-row"}, el("button", {type: "submit", class: "ghost"}, T("Planear publicaciones", "Plan posts"))));
  document.getElementById("launch-posts").replaceChildren(box(T("Publicaciones", "Posts"),
    l.posts.length ? el("ul", {class: "launch-files"}, l.posts.map(post => el("li", {"data-hoard-thing": `hoard://mercator/post/${post.id}`, "data-hoard-type": "text", "data-hoard-title": post.title || null}, el("a", {href: `/publicacion#post-${post.id}`}, `${label(post.platform)} · ${post.title || post.id}`),
      el("small", null, post.scheduled_at ? when(post.scheduled_at) : post.status === "published" ? T("publicada", "published") : T("sin fecha", "no date"))))) : el("p", {class: "empty"}, T("Sin publicaciones.", "No posts.")),
    el("details", null, el("summary", null, l.posts.length ? T("Añadir publicaciones", "Add posts") : T("Planear publicaciones", "Plan posts")), form)));
  if (!l.posts.length) document.querySelector("#launch-posts details").open = true;
}

function drawPage() {
  const l = current.launch;
  document.getElementById("launch-page").replaceChildren(box(T("Página con encargos", "Page with orders"),
    el("div", {class: "launch-row"},
      button(l.website ? T("Poner al día", "Update") : T("Hacer página", "Build page"), async event => {
        const got = await change("/api/launches/page", {}, event.currentTarget);
        if (got) say(T("Página lista.", "Page ready."));
      }),
      l.website ? el("a", {class: "ghost launch-link", href: "/websites?site=" + encodeURIComponent(l.website)}, T("Ver en Webs", "See in Websites")) : null)));
}

// ---------------------------------------------------------------- preparing a folder

const PRINTS = {ready: T("Se imprime bien", "Prints well"), care: T("Con cuidado", "With care"), no: T("No se imprime", "Does not print")};
const STEP = {check: T("Comprobando", "Checking"), photos: T("Fotos", "Photos"), video: T("Vídeo", "Video"), files: T("Archivos", "Files"), listing: T("Ficha", "Listing")};
const step = text => { const [, name, at, of] = String(text || "").match(/^(\w+)(?: (\d+)\/(\d+))?$/) || []; return name ? `${STEP[name] || name}${of ? ` ${at}/${of}` : ""}` : T("Empezando", "Starting"); };
const saved = () => { try { return JSON.parse(localStorage.getItem("mercator-serie")) || {}; } catch { return {}; } };

/** `given` = {launch_ids, names} to photograph launches that have their 3D file; nothing to prepare a folder. */
async function prepare(given = {}) {
  const title = given.names ? T("Fotos y ficha", "Photos and listing") : T("Preparar una carpeta", "Prepare a folder");
  ask(title, [el("p", {class: "loading"}, T("Cargando…", "Loading…"))]);
  let looks;
  try { looks = await api("/api/launches/looks"); }
  catch (error) { ask(title, [el("p", {class: "error"}, error.message), el("div", {class: "dlg-actions"}, button(T("Reintentar", "Retry"), () => void prepare(given)))]); return; }
  const last = saved();
  const named = rows => (rows || []).map(r => [r.id, (EN ? r.en : r.es) || r.id]);
  const of = (rows, id) => ((rows || []).some(r => r.id === id) ? id : rows?.[0]?.id);
  const folder = input("folder", last.folder, {placeholder: "C:\\Piezas", spellcheck: "false"});
  const group = select("group", [["auto", T("Una pieza por archivo y por carpeta", "One piece per file and per folder")], ["files", T("Una pieza por archivo", "One piece per file")]], last.group || "auto");
  const found = el("ul", {class: "launch-files", "aria-live": "polite"});
  let pause = 0, asked = 0;
  async function scan() {
    const where = folder.value.trim(), mine = ++asked;
    if (!where) { found.replaceChildren(); return; }
    try {
      const {products} = await api("/api/launches/scan?" + new URLSearchParams({folder: where, group: group.value}));
      if (mine === asked) found.replaceChildren(el("li", null, el("strong", null, T(`${products.length} piezas`, `${products.length} pieces`))), ...products.map(p => el("li", null, el("span", null, p.name))));
    } catch (error) { if (mine === asked) found.replaceChildren(el("li", {class: "error"}, error.message)); }
  }
  folder.addEventListener("input", () => { clearTimeout(pause); pause = setTimeout(scan, 350); });
  group.addEventListener("change", () => void scan());
  const style = select("style", named(looks.styles), of(looks.styles, last.style));
  const color = select("color", named(looks.colors), of(looks.colors, last.color));
  const video = select("video", [["5", "5 s"], ["10", "10 s"], ["0", T("Sin vídeo", "No video")]], last.video || "5");
  const device = select("device", [["gpu", T("La tarjeta gráfica", "The graphics card")], ["cpu", T("El procesador", "The processor")]], last.device || "gpu");
  const about = el("p", {class: "table-note"});
  const licence = select("licence", named(looks.licences), of(looks.licences, last.licence || "personal"));
  const says = () => { about.textContent = looks.licences.find(x => x.id === licence.value)?.says[EN ? "en" : "es"] || ""; };
  licence.addEventListener("change", says); says();
  const price = input("price", "", {inputmode: "decimal", placeholder: T("El que salga de cada pieza", "Worked out for each piece")});
  const model = el("input", {type: "checkbox", checked: last.model !== false});
  const message = el("p", {class: "form-message error", role: "status"});
  const start = el("button", {type: "button", class: "primary", onclick: async () => {
    const chosen = {folder: given.names ? last.folder || "" : folder.value, group: group.value, style: style.value, color: color.value, video: video.value, device: device.value, licence: licence.value};
    if (!given.names && !chosen.folder.trim()) { message.textContent = T("Escribe la carpeta de las piezas.", "Write the folder of the pieces."); return; }
    localStorage.setItem("mercator-serie", JSON.stringify({...chosen, model: model.checked}));
    const amount = price.value.trim().replace(",", ".");
    start.disabled = true; message.textContent = "";
    try {
      const got = await api("/api/launches/prepare", {...(given.names ? {launch_ids: given.launch_ids} : {folder: chosen.folder, group: chosen.group}),
        ...(chosen.style ? {look: {style: chosen.style, colors: chosen.color ? [chosen.color] : []}} : {}), video_seconds: Number(chosen.video), device: chosen.device,
        licence: chosen.licence, model: model.checked, ...(amount ? {price: amount} : {})});
      dialog.close();
      go(`serie-${got.id}`);
    } catch (error) { message.textContent = error.message; start.disabled = false; }
  }}, T("Preparar", "Prepare"));
  ask(title, [
    ...(given.names ? [el("ul", {class: "launch-files"}, given.names.map(name => el("li", null, name)))] : [field(T("Carpeta", "Folder"), folder), field(T("Se reparte en", "Split into"), group), found]),
    el("div", {class: "cols"}, field(T("Fondo", "Set"), style), field(T("Color", "Colour"), color)),
    el("div", {class: "cols"}, field(T("Vídeo girando", "Turning video"), video), field(T("Hace las fotos", "Photos made by"), device)),
    field(T("Licencia", "Licence"), licence), about, field(T("Precio", "Price"), price),
    el("label", {class: "launch-check"}, model, T("Redactar los textos con el modelo local", "Word the texts with the local model")),
    el("div", {class: "dlg-actions"}, start), message]);
  if (!given.names) void scan();
}

// ---------------------------------------------------------------- one series

async function showSeries(id) {
  const run = ++version;
  current = null; dirty = false; tab = "series";
  if (seriesNow?.id !== id) view.replaceChildren(el("p", {class: "loading"}, T("Cargando…", "Loading…")));
  try {
    const data = await api(`/api/launches/series/${id}`);
    if (run === version) drawSeries(data);
  } catch (error) {
    if (run !== version) return;
    view.replaceChildren(el("p", {class: "empty"}, error.message), button(T("Volver a la lista", "Back to the list"), () => go("lanzamientos")));
  }
}

function drawSeries(data) {
  seriesNow = data;
  clearTimeout(seriesTimer);
  const going = ["running", "waiting"].includes(data.state), c = data.count;
  const pending = data.items.reduce((n, i) => n + (i.waiting || 0), 0), kept = data.items.some(i => i.state === "done" && !i.waiting);
  const again = async () => { const fresh = await api(`/api/launches/series/${data.id}`); if (seriesNow?.id === data.id) drawSeries(fresh); };
  const back = async undo => { for (const u of undo) await api(`/api/family/proposals/${u.proposal}/undo`, {changes: u.changes}); await again(); };
  const keep = async (control, what = "all", items) => {
    const got = await busy(control, () => api("/api/launches/series/keep", {series_id: data.id, what, ...(items ? {items} : {})}));
    if (!got) return;
    if (seriesNow?.id === data.id) drawSeries(got.series);
    say(got.stale ? T(`${got.kept} conservados, ${got.stale} no se han podido aplicar porque la ficha ha cambiado.`, `${got.kept} kept, ${got.stale} could not be applied because the listing changed.`)
      : T(`${got.kept} cambios conservados.`, `${got.kept} changes kept.`), got.undo.length ? () => void back(got.undo).catch(fail) : null);
  };
  const tell = async (what, control) => { const got = await busy(control, () => api(`/api/launches/series/${what}`, {series_id: data.id})); if (got && seriesNow?.id === data.id) drawSeries(got); };
  const grams = data.items.reduce((n, i) => n + (i.grams || 0), 0), seconds = data.items.reduce((n, i) => n + (i.seconds || 0), 0);
  const actions = el("div", {class: "post-detail-actions"},
    button(T("Volver a la lista", "Back to the list"), () => go("lanzamientos")),
    going ? button(T("Parar", "Stop"), event => void tell("stop", event.currentTarget))
      : c.failed || c.waiting || c.running ? button(c.failed && !c.waiting && !c.running ? T("Repetir las que fallaron", "Try the failed ones again") : T("Seguir", "Go on"), event => void tell("resume", event.currentTarget)) : null,
    pending ? el("button", {type: "button", class: "primary", onclick: event => void keep(event.currentTarget)}, T("Conservar todo", "Keep all")) : null,
    pending ? [["photos", T("Solo las fotos", "Photos only")], ["texts", T("Solo los textos", "Texts only")], ["price", T("Solo los precios", "Prices only")], ["files", T("Solo los archivos", "Files only")]]
      .map(([what, label]) => button(label, event => void keep(event.currentTarget, what))) : null,
    kept ? el("a", {class: "ghost launch-link", href: `/api/launches/series/${data.id}/package`, download: ""}, T("Preparar ZIP", "Prepare ZIP")) : null);
  const rows = data.items.map(i => {
    const name = i.proposed || i.title || i.name;
    const state = i.state === "failed" ? i.message || T("No ha salido", "Failed") : i.state === "running" ? step(i.step) : i.state === "waiting" ? T("En espera", "Waiting")
      : i.waiting ? T(`${i.waiting} por decidir`, `${i.waiting} to decide`) : T("Conservada", "Kept");
    return el("tr", {"data-item": String(i.n), "data-hoard-thing": i.ref, "data-hoard-type": "product", "data-hoard-title": name},
      el("td", null, el(i.launch_id ? "a" : "span", {class: "launch-name", href: i.launch_id ? `#lanzamiento-${i.launch_id}` : null},
        i.cover ? el("img", {src: i.cover, alt: "", loading: "lazy"}) : el("span", {class: "launch-nophoto"}), el("span", null, name)),
        i.findings?.length ? el("ul", {class: "launch-notes"}, i.findings.map(f => el("li", null, f[EN ? "en" : "es"]))) : null,
        i.rights?.length && !i.rights_ok ? el("div", {class: "launch-row"}, el("small", {class: "pending"}, T("Obra o marca ajena: ", "Somebody else's work or brand: ") + i.rights.map(r => r.name).join(", ")),
          button(T("Lo sé, seguir", "I know, go on"), async event => { if (await busy(event.currentTarget, () => api("/api/launches/update", {launch_id: i.launch_id, rights_ok: true}))) await again().catch(fail); })) : null),
      el("td", null, [PRINTS[i.verdict] || "", i.grams ? `${number(i.grams)} g` : "", i.seconds ? lasts(i.seconds) : ""].filter(Boolean).join(" · ")),
      el("td", {title: i.price_why ? i.price_why[EN ? "en" : "es"] : null}, money(i.price, i.currency)),
      el("td", {class: i.state === "failed" ? "error" : i.state === "done" && !i.waiting ? "ok" : "pending"}, state),
      el("td", null, i.waiting ? button(T("Conservar", "Keep"), event => void keep(event.currentTarget, "all", [i.n])) : null));
  });
  view.replaceChildren(el("section", {class: "post-detail"},
    el("div", {class: "post-detail-head"}, el("h2", null, data.title), actions),
    el("p", {class: "table-note"}, [STATE[data.state] || data.state, T(`${c.done} de ${data.total} piezas`, `${c.done} of ${data.total} pieces`),
      data.left_s && going ? T(`quedan ${lasts(data.left_s)}`, `${lasts(data.left_s)} left`) : "", grams ? T(`${number(grams)} g y ${lasts(seconds)} de impresión`, `${number(grams)} g and ${lasts(seconds)} of printing`) : ""].filter(Boolean).join(" · ")),
    going ? el("progress", {max: String(data.total), value: String(c.done)}) : null,
    data.message ? el("p", {class: "error"}, data.message) : null,
    data.stands_out.length ? el("ul", {class: "launch-notes"}, data.stands_out.map(x => el("li", {class: "pending"}, x[EN ? "en" : "es"]))) : null,
    table(T("Piezas de la serie", "Pieces of the series"), [T("Pieza", "Piece"), T("Impresión", "Print"), T("Precio", "Price"), T("Estado", "State"), ""], rows)));
  if (going) seriesTimer = setTimeout(() => { if (seriesNow?.id === data.id) void again().catch(() => { seriesTimer = setTimeout(() => void again().catch(fail), 3000); }); }, 3000);
}

// ---------------------------------------------------------------- addresses

async function route() {
  clearTimeout(seriesTimer);
  const launch = location.hash.match(/^#lanzamiento-(\d{1,12})$/), series = location.hash.match(/^#serie-([a-f0-9]{12})$/);
  say("");
  if (launch) await showLaunch(Number(launch[1]));
  else if (series) await showSeries(series[1]);
  else await showList();
}
let address = location.hash;
addEventListener("hashchange", () => {
  if (dirty && !confirm(T("Hay cambios sin guardar en la ficha. ¿Salir y perderlos?", "There are unsaved changes in the listing. Leave and lose them?"))) {
    history.replaceState(null, "", location.pathname + location.search + address);
    return;
  }
  dirty = false; address = location.hash;
  void route();
});
addEventListener("beforeunload", event => { if (dirty) event.preventDefault(); });

if (EN) {
  document.documentElement.lang = "en";
  document.title = "Mercator's Hoard — launches";
  document.querySelectorAll("[data-en]").forEach(node => { node.textContent = node.dataset.en; });
  document.getElementById("launch-dialog-close").setAttribute("aria-label", "Close");
}
window.mercatorCopilot?.register("launches", {
  context() {
    if (current) {
      const l = current.launch;
      return {active_objects: [{kind: "launch", object_id: String(l.id), title: l.title}], view: {editor: {kind: "launch", object_id: l.id, dirty}, missing: l.checks.filter(c => !c.ok).map(c => c.id)}};
    }
    return seriesNow ? {active_objects: [{kind: "series", object_id: seriesNow.id, title: seriesNow.title}], view: {}} : null;
  },
  refresh() { if (!dirty) void route(); },
});
void route();
