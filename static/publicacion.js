const $ = (selector, root = document) => root.querySelector(selector);
const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const STATUS_LABELS = {idea: "Idea", draft: "Borrador", scheduled: "Programada", published: "Publicada", archived: "Archivada"};
const METRIC_LABELS = {views: "Visualizaciones", likes: "Me gusta", comments: "Comentarios", shares: "Compartidos", saves: "Guardados", sales: "Ventas"};
const comparisonEnglish = window.mercatorFamilyView?.language === "en";
const comparisonLocale = comparisonEnglish ? "en-GB" : "es-ES";
const comparisonText = (es, en) => comparisonEnglish ? en : es;
const comparisonLabels = comparisonEnglish
  ? {views: "Views", likes: "Likes", comments: "Comments", shares: "Shares", saves: "Saves", sales: "Sales", revenue: "Revenue"}
  : {...METRIC_LABELS, revenue: "Ingresos"};

const state = {meta: null, posts: [], view: "calendar", cal: "month", cursor: new Date(), platform: "", q: "", editing: null, basedOn: null, csv: "", preview: null};
let detailVersion = 0;
let selectedDetail = null;
let returnFromMetrics = false;
let comparisonSelection = null;
let metadataRequest = null;
let relatedTimer = 0;
let queueVersion = 0;
let mediaSearchVersion = 0;
let formBaseline = {};
let editorVersion = 0;
let comparisonPost = null;
let comparisonRows = [];
let comparisonRequest = 0;
let calendarRange = {};
let mediaPostRequest = 0;
window.mercatorCopilot?.register('publishing', {
  async context() {
    const open = $("#editor")?.open;
    const id = state.editing?.id;
    const section = state.view, platform = state.platform, query = state.q;
    const fields = open ? window.mercatorCopilot.changed(formBody(), formBaseline) : {};
    delete fields.post_id;
    const metrics = Object.fromEntries(new FormData($("#metric-form")));
    const importer = $("#importer").open;
    const mediaFields = Object.fromEntries(new FormData($("#media-post-form")));
    const importFields = {platform: $("#import-platform").value,
      filename: $("#import-file").files[0]?.name || null,
      mapping: Object.fromEntries([...$("#import-mapping").querySelectorAll("select")]
        .filter(select => select.value).map(select => [select.name, select.value]))};
    let post = null;
    if (open && id) {
      try { post = (await api('/api/posts/' + id)).post; }
      catch { /* Preserve the draft if the publication was removed elsewhere. */ }
    }
    return { active_objects: post ? [{kind: "post",
      object_id: String(post.id), title: post.title}] : [],
      view: {section, platform, query,
        editor: importer ? {kind: "metrics-import", object_id: null,
          dirty: Boolean(state.csv), fields: importFields} :
          open ? {kind: "publication", object_id: post?.id || null,
            missing: Boolean(id && !post),
            dirty: Object.keys(fields).length > 0, fields,
            based_on: state.basedOn,
            metrics: post ? metrics : {}, comparison: post ? {from: $("#compare-from").value, to: $("#compare-to").value,
              timezone: Intl.DateTimeFormat().resolvedOptions().timeZone} : null} :
            $("#media-post").open ? {kind: "publication-from-media", object_id: null,
              dirty: Object.values(mediaFields).some(Boolean), fields: mediaFields} : null} };
  },
  refresh() {
    invalidateMediaPost();
    void load();
    if ($("#editor").open && state.editing?.id) void loadMetrics(state.editing.id).catch(error => say(error.message));
  },
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
function number(value, locale = "es-ES") { return new Intl.NumberFormat(locale).format(value); }
function money(value, currency, locale = "es-ES") {
  try { return new Intl.NumberFormat(locale, {style: "currency", currency}).format(Number(value)); }
  catch { return `${value} ${currency}`; }
}
function pad(n) { return String(n).padStart(2, "0"); }
function dayKey(date) { return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`; }
function platformLabel(id) { return (state.meta?.platforms.find(p => p.id === id) || {}).label || id; }
function platformMeta(id) { return state.meta.platforms.find(p => p.id === id) || {}; }
function postWhen(post) { return post.scheduled_at || post.published_at || ""; }
function postTime(post) { const w = postWhen(post); return w.length > 10 ? w.slice(11, 16) : ""; }
function toLocalInput(value) { return value ? (value.length > 10 ? value.slice(0, 16) : value + "T00:00") : ""; }
function say(text) { $("#pub-status").textContent = text; }

async function api(path, body, method) {
  const options = {method: method || (body === undefined ? "GET" : "POST"), headers: {}};
  if (body !== undefined) { options.headers["Content-Type"] = "application/json"; options.body = JSON.stringify(body); }
  const response = await fetch(path, options);
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result.ok === false) throw new Error(result.error || "No se pudo completar la acción");
  return result;
}

function filtered() {
  const term = state.q.trim().toLocaleLowerCase("es");
  return state.posts.filter(post => (!state.platform || post.platform === state.platform)
    && (!term || [post.title, post.caption, post.hashtags.join(" "), post.notes].join(" ").toLocaleLowerCase("es").includes(term)));
}

async function loadMetadata() {
  if (!state.meta && !metadataRequest) {
    metadataRequest = api("/api/publishing/meta").then(meta => {
      state.meta = meta;
      for (const select of [$("#filter-platform"), $("[name=platform]", $("#editor-form")), $("#import-platform"), $("#media-post-form [name=platform]")]) {
        for (const platform of state.meta.platforms) select.append(new Option(platform.label, platform.id));
      }
      for (const status of state.meta.statuses) $("[name=status]", $("#editor-form")).append(new Option(STATUS_LABELS[status], status));
    }).finally(() => { metadataRequest = null; });
  }
  await metadataRequest;
}

async function load() {
  try {
    await loadMetadata();
    state.posts = (await api("/api/posts?limit=1000")).posts;
    if (selectedDetail) {
      $("#post-detail-status").textContent = [platformLabel(selectedDetail.platform),
        window.mercatorFamilyView.words(selectedDetail.status)].join(" · ");
    }
    say(`${number(state.posts.length)} publicaciones`);
    render();
  } catch (error) { say(error.message); }
  if ($("#post-queue").open) void loadQueue();
}

async function loadQueue() {
  const generation = ++queueVersion, output = $("#post-queue-items"), status = $("#post-queue-status");
  const english = window.mercatorFamilyView.language === "en";
  const words = english
    ? {overdue: "Overdue", upcoming: "Next seven days", unscheduled: "Unscheduled", empty: "No publications in the queue.",
      loading: "Loading publications…", failed: "The queue could not be loaded.", retry: "Retry", noTitle: "Untitled publication"}
    : {overdue: "Atrasadas", upcoming: "Próximos siete días", unscheduled: "Sin programar", empty: "No hay publicaciones en la cola.",
      loading: "Cargando publicaciones…", failed: "No se ha podido cargar la cola.", retry: "Reintentar", noTitle: "Publicación sin título"};
  status.textContent = words.loading;
  output.replaceChildren();
  try {
    const groups = await api("/api/posts/queue");
    if (generation !== queueVersion) return;
    for (const [key, {count, items}] of Object.entries(groups)) {
      if (!count) continue;
      const section = el("section"), list = el("ul");
      section.append(el("h3", "", words[key] + " (" + count + ")"), list);
      for (const item of items) {
        const row = el("li"), button = el("button", "ghost", item.title || words.noTitle);
        row.dataset.hoardThing = "hoard://mercator/post/" + item.id; row.dataset.hoardType = "text"; row.dataset.hoardTitle = item.title || words.noTitle;
        button.type = "button";
        button.onclick = () => openPostDetail(item.id);
        row.append(button, el("small", "", [platformLabel(item.platform), item.scheduled_at].filter(Boolean).join(" · ")));
        list.append(row);
      }
      output.append(section);
    }
    status.textContent = output.childElementCount ? "" : words.empty;
  } catch {
    if (generation !== queueVersion) return;
    status.textContent = words.failed;
    const retry = el("button", "ghost", words.retry);
    retry.type = "button";
    retry.onclick = () => void loadQueue();
    output.append(retry);
  }
}

function render() {
  for (const name of ["calendar", "board", "list", "metrics"]) $("#view-" + name).hidden = state.view !== name;
  for (const button of document.querySelectorAll("[data-view]")) button.setAttribute("aria-selected", String(button.dataset.view === state.view));
  for (const button of document.querySelectorAll("[data-cal]")) button.setAttribute("aria-selected", String(button.dataset.cal === state.cal));
  if (state.view === "calendar") renderCalendar();
  else if (state.view === "board") renderBoard();
  else if (state.view === "list") renderPostList();
  else renderMetrics();
}

function chip(post) {
  const button = el("button", "chip st-" + post.status);
  button.type = "button";
  button.title = `${platformLabel(post.platform)} · ${STATUS_LABELS[post.status]}`;
  const time = postTime(post);
  if (time) button.append(el("small", "", time));
  button.append(document.createTextNode(post.title || post.caption.slice(0, 40) || post.media_ref || `#${post.id}`));
  button.addEventListener("click", () => openPostDetail(post.id));
  // The mark sits on a box inside the button, so that Space on the focused button still presses it.
  const face = el("span");
  Object.assign(face.dataset, { hoardThing: post.ref || "hoard://mercator/post/" + post.id, hoardType: "text", hoardTitle: post.title || post.caption.slice(0, 40) });
  face.append(...button.childNodes);
  button.append(face);
  drags(button, post);
  return button;
}

function monday(date) {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
  return copy;
}

function renderCalendar() {
  const grid = $("#cal-grid");
  grid.replaceChildren();
  grid.classList.toggle("week", state.cal === "week");
  const cursor = new Date(state.cursor.getFullYear(), state.cursor.getMonth(), state.cursor.getDate());
  let start, count;
  if (state.cal === "week") {
    start = monday(cursor); count = 7;
    const end = new Date(start); end.setDate(end.getDate() + 6);
    $("#cal-title").textContent = `${start.getDate()} ${start.toLocaleDateString("es-ES", {month: "short"})} – ${end.getDate()} ${end.toLocaleDateString("es-ES", {month: "short", year: "numeric"})}`;
  } else {
    start = monday(new Date(cursor.getFullYear(), cursor.getMonth(), 1)); count = 42;
    const title = cursor.toLocaleDateString("es-ES", {month: "long", year: "numeric"});
    $("#cal-title").textContent = title.charAt(0).toUpperCase() + title.slice(1);
  }
  for (const name of WEEKDAYS) grid.append(el("div", "cal-dow", name));
  const lastDay = new Date(start); lastDay.setDate(start.getDate() + count - 1);
  calendarRange = {from: dayKey(start), to: dayKey(lastDay)};
  const byDay = new Map();
  for (const post of filtered()) {
    const key = postWhen(post).slice(0, 10);
    if (key) (byDay.get(key) || byDay.set(key, []).get(key)).push(post);
  }
  const todayKey = dayKey(new Date());
  for (let i = 0; i < count; i++) {
    const day = new Date(start); day.setDate(start.getDate() + i);
    const key = dayKey(day);
    const cell = el("div", "cal-day" + (key === todayKey ? " today" : "") + (state.cal === "month" && day.getMonth() !== cursor.getMonth() ? " out" : ""));
    const top = el("div", "cal-top");
    top.append(el("span", "cal-num", String(day.getDate())));
    const add = el("button", "cal-add", "+");
    add.type = "button"; add.title = "Nueva publicación este día"; add.setAttribute("aria-label", `Nueva publicación el ${key}`);
    add.addEventListener("click", () => openEditor(null, {scheduled_at: key + "T10:00", status: "scheduled"}));
    top.append(add);
    cell.append(top);
    for (const post of (byDay.get(key) || []).sort((a, b) => postWhen(a).localeCompare(postWhen(b)))) cell.append(chip(post));
    takes(cell, post => {
      if (post.status === "published" || postWhen(post).slice(0, 10) === key) return;
      void place(post, {scheduled_at: `${key}T${(post.scheduled_at || "").slice(11, 16) || "10:00"}`, status: "scheduled"},
        comparisonText(`Pasa al ${new Date(key + "T12:00").toLocaleDateString("es-ES", {day: "numeric", month: "long"})}.`, `Moved to ${new Date(key + "T12:00").toLocaleDateString("en-GB", {day: "numeric", month: "long"})}.`));
    }, {scheduled_at: `${key}T10:00`, status: "scheduled"});
    grid.append(cell);
  }
}

// A post is dragged to another day of the calendar or another column of the board. Something of another app, too: it
// becomes a post there.
const POST_DRAG = "text/x-mercator-post";
function drags(node, post) {
  node.draggable = true;
  node.addEventListener("dragstart", event => { event.dataTransfer.setData(POST_DRAG, String(post.id)); });
}
function takes(node, take, fields) {
  node.dataset.hoardOwnDrop = "";
  const ours = event => [POST_DRAG, "application/x-hoard-thing"].some(type => event.dataTransfer.types.includes(type));
  node.addEventListener("dragover", event => {
    if (ours(event)) { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; node.classList.add("drop-here"); }
  });
  node.addEventListener("dragleave", event => { if (!node.contains(event.relatedTarget)) node.classList.remove("drop-here"); });
  node.addEventListener("drop", event => {
    node.classList.remove("drop-here");
    if (!ours(event)) return;
    event.preventDefault(); event.stopPropagation();
    const post = state.posts.find(row => row.id === Number(event.dataTransfer.getData(POST_DRAG)));
    if (post) { take(post); return; }
    for (const thing of window.hoardGestures?.dragData?.(event) || []) {
      if (thing.uri && !thing.uri.startsWith("hoard://mercator/")) void bring(thing, fields);
    }
  });
}
async function bring(thing, fields) {
  try {
    const got = await api("/api/posts/from-media", {media_ref: thing.uri, platform: state.platform || "instagram_reel", ...(thing.title ? {title: thing.title.slice(0, 300)} : {})});
    if (got.created) await api("/api/posts", {post_id: got.post.id, ...fields});
    await load();
    openPostDetail(got.post.id);
  } catch (error) { say(error.message); }
}
async function place(post, fields, text) {
  const before = Object.fromEntries(Object.keys(fields).map(key => [key, post[key] ?? null]));
  try {
    await api("/api/posts", {post_id: post.id, ...fields});
    await load();
    const undo = el("button", "ghost", comparisonText("Deshacer", "Undo"));
    undo.type = "button";
    undo.onclick = async () => {
      try { await api("/api/posts", {post_id: post.id, ...before}); await load(); } catch (error) { say(error.message); }
    };
    say(text + " ");
    $("#pub-status").append(undo);
  } catch (error) { say(error.message); }
}

function renderPostList() {
  const now = new Date(), soon = new Date(Date.now() + 7 * 864e5), when = post => new Date(postWhen(post));
  const waiting = post => post.status === "scheduled" && post.scheduled_at;
  let left = filtered().sort((a, b) => (postWhen(a) || "9").localeCompare(postWhen(b) || "9"));
  const groups = [["Atrasadas", post => waiting(post) && when(post) < now], ["Próximos siete días", post => waiting(post) && when(post) <= soon],
    ["Más adelante", waiting], ["Sin programar", post => ["idea", "draft", "scheduled"].includes(post.status)],
    ["Publicadas", post => post.status === "published"], ["Archivadas", () => true]];
  const body = $("#post-list");
  body.replaceChildren();
  for (const [label, belongs] of groups) {
    const mine = left.filter(belongs);
    left = left.filter(post => !mine.includes(post));
    if (!mine.length) continue;
    if (label === "Publicadas") mine.reverse();
    const head = el("tr"), title = el("th", "", `${label} (${mine.length})`);
    title.colSpan = 5; title.scope = "rowgroup"; head.append(title); body.append(head);
    for (const post of mine) {
      const row = el("tr"), name = el("td"), open = el("button", "post-card-title", post.title || post.caption.slice(0, 60) || `#${post.id}`);
      open.type = "button"; open.onclick = () => openPostDetail(post.id); name.append(open);
      row.append(name, el("td", "", platformLabel(post.platform)), el("td", "", STATUS_LABELS[post.status]),
        el("td", label === "Atrasadas" ? "error" : "", postWhen(post).replace("T", " ").slice(0, 16)),
        el("td", "", post.metrics_latest?.views == null ? "" : number(post.metrics_latest.views)));
      body.append(row);
    }
  }
  if (!body.childElementCount) { const row = el("tr"), cell = el("td", "empty", "Nada coincide."); cell.colSpan = 5; row.append(cell); body.append(row); }
}

function renderBoard() {
  const board = $("#board");
  board.replaceChildren();
  const order = state.meta.statuses;
  for (const status of order) {
    const column = el("div", "col");
    const posts = filtered().filter(post => post.status === status);
    const head = el("h3", "", STATUS_LABELS[status]);
    head.append(el("span", "", String(posts.length)));
    column.append(head);
    for (const post of posts) {
      const card = el("div", "card st-" + post.status);
      card.dataset.hoardThing = post.ref || "hoard://mercator/post/" + post.id; card.dataset.hoardType = "text"; card.dataset.hoardTitle = post.title || post.caption.slice(0, 60);
      const title = el("h4"), open = el("button", "post-card-title", post.title || post.caption.slice(0, 60) || `#${post.id}`);
      open.type = "button";
      open.addEventListener("click", () => openPostDetail(post.id));
      title.append(open);
      const meta = el("div", "meta");
      meta.append(el("span", "badge-plat", platformLabel(post.platform)));
      const when = postWhen(post);
      if (when) meta.append(document.createTextNode(" " + when.replace("T", " ").slice(0, 16)));
      if (post.metrics_latest && post.metrics_latest.views != null) meta.append(document.createTextNode(` · ${number(post.metrics_latest.views)} visual.`));
      const move = el("div", "move");
      const index = order.indexOf(status);
      for (const [delta, label] of [[-1, "←"], [1, "→"]]) {
        const target = order[index + delta];
        const button = el("button", "ghost", label);
        button.type = "button"; button.disabled = !target;
        button.title = target ? `Mover a ${STATUS_LABELS[target]}` : "";
        button.addEventListener("click", () => moveTo(post, target));
        move.append(button);
      }
      card.append(title, meta, move);
      drags(card, post);
      column.append(card);
    }
    takes(column, post => {
      if (post.status === status) return;
      if ((status === "scheduled" && !post.scheduled_at) || (status === "published" && !post.url)) openEditor(post, {status});
      else void place(post, {status}, comparisonText(`Pasa a ${STATUS_LABELS[status].toLowerCase()}.`, "Moved."));
    }, {status: ["idea", "draft"].includes(status) ? status : "draft"});
    board.append(column);
  }
}

async function moveTo(post, status) {
  if (status === "scheduled" && !post.scheduled_at) { openEditor(post, {status}); return; }
  try {
    const body = {post_id: post.id, status};
    if (status === "published" && !post.url) { openEditor(post, {status}); return; }
    await api("/api/posts", body);
    await load();
  } catch (error) { say(error.message); }
}

function bars(container, rows, labelOf) {
  container.replaceChildren();
  const max = Math.max(1, ...rows.map(row => row.avg_views));
  for (const row of rows) {
    const line = el("div", "bar-row");
    const track = el("div", "bar-track"), fill = el("div", "bar-fill");
    fill.style.width = `${row.avg_views / max * 100}%`;
    track.append(fill);
    line.append(el("span", "", labelOf(row)), track, el("span", "", `${number(row.avg_views)} · n=${row.posts}`));
    container.append(line);
  }
  if (!rows.length) container.append(el("p", "empty", "Aún no hay publicaciones publicadas con visualizaciones."));
}

function table(headers, rows, className) {
  const wrap = el("div", "table-wrap"), tableEl = el("table", className || "pub-table");
  const head = el("tr");
  for (const h of headers) head.append(el("th", "", h));
  const thead = el("thead"); thead.append(head); tableEl.append(thead);
  const body = el("tbody");
  for (const row of rows) { const tr = el("tr"); for (const cell of row) tr.append(el("td", "", cell)); body.append(tr); }
  tableEl.append(body); wrap.append(tableEl); return wrap;
}

async function renderMetrics() {
  try {
    const stats = await api("/api/posts/stats" + (state.platform ? `?platform=${state.platform}` : ""));
    const totals = $("#metrics-totals"); totals.replaceChildren();
    if (!stats.by_platform.length) totals.append(el("p", "empty", "Todavía no hay publicaciones. Crea una con «Nueva publicación» o importa un CSV."));
    else totals.append(table(["Plataforma", "Publicaciones", "Visualizaciones", "Me gusta", "Comentarios", "Compartidos", "Guardados", "Ventas", "Ingresos"],
      stats.by_platform.map(p => [p.label, `${p.published} / ${p.posts}`, number(p.views), number(p.likes), number(p.comments), number(p.shares), number(p.saves), number(p.sales),
        p.revenue.length ? p.revenue.map(r => money(r.amount, r.currency)).join(" · ") : "—"])));
    const hours = stats.best_hours;
    bars($("#best-weekday"), hours.by_weekday, row => WEEKDAYS[row.weekday]);
    bars($("#best-hour"), hours.by_hour, row => `${pad(row.hour)}:00`);
    $("#best-note").textContent = hours.sample
      ? `Media de visualizaciones de ${hours.sample} publicaciones publicadas, por día y hora de publicación.${hours.note === "few_posts" ? " Son pocas: tómalo como orientación, no como regla." : ""}`
      : "Hace falta publicar con visualizaciones registradas para calcular las mejores horas.";
    const slots = $("#best-slots"); slots.replaceChildren();
    if (hours.top_slots.length) slots.append(table(["Franja", "Visualizaciones (media)", "Publicaciones"],
      hours.top_slots.map(s => [`${WEEKDAYS[s.weekday]} ${pad(s.hour)}:00`, number(s.avg_views), String(s.posts)])));
    const top = $("#top-posts"); top.replaceChildren();
    top.append(stats.top_posts.length ? table(["Publicación", "Visualizaciones", "Plataforma"], stats.top_posts.map(p => [p.title || `#${p.id}`, number(p.views), platformLabel(p.platform)]))
      : el("p", "empty", "Sin visualizaciones registradas."));
  } catch (error) { say(error.message); }
}

// ---------------------------------------------------------------- editor

function editorForm() { return $("#editor-form"); }
function field(name) { return editorForm().elements[name]; }

function updateCounters() {
  const meta = platformMeta(field("platform").value);
  const tags = field("hashtags").value.split(/[\s,;]+/).map(t => t.replace(/^#+/, "")).filter(Boolean);
  const text = field("caption").value + (tags.length ? "\n\n" + tags.map(t => "#" + t).join(" ") : "");
  const set = (name, used, limit, unit) => {
    const node = $(`.counter[data-for=${name}]`);
    node.textContent = limit ? `${number(used)} / ${number(limit)} ${unit}` : `${number(used)} ${unit}`;
    node.classList.toggle("over", Boolean(limit) && used > limit);
  };
  set("caption", text.length, meta.caption_limit, "caracteres (texto + hashtags)");
  set("title", field("title").value.length, meta.title_limit, "caracteres");
  set("hashtags", tags.length, meta.hashtag_limit, "hashtags");
}

function showMedia(post) {
  const box = $("#media-preview"); box.replaceChildren(); box.hidden = true;
  const ref = field("media_ref").value.trim();
  if (!ref) return;
  box.hidden = false;
  const ext = ref.split(".").pop().toLowerCase();
  if (post && !ref.startsWith("hoard://")) {
    const url = `/api/posts/${post.id}/media?v=${encodeURIComponent(post.updated_at)}`;
    if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) { const img = el("img"); img.src = url; img.alt = "Vista previa"; img.addEventListener("error", () => img.replaceWith(el("p", "ref", "No se puede mostrar el archivo (ruta no accesible desde este equipo).")), {once: true}); box.append(img); }
    else if (["mp4", "webm", "mov", "m4v"].includes(ext)) { const video = el("video"); video.src = url; video.controls = true; video.preload = "metadata"; box.append(video); }
    else box.append(el("p", "ref", ref));
  } else box.append(el("p", "ref", ref.startsWith("hoard://") ? `Referencia de otra app: ${ref}` : "La vista previa aparece al guardar."));
  // «Family links»: a reference to another app's item becomes a link that opens it there.
  if (ref.startsWith("hoard://")) window.mercatorFamilyView?.enhance(box, {describe: false});
}

function showPostDetail(post, arrived = false, focus = true) {
  detailVersion += 1;
  selectedDetail = post;
  const family = window.mercatorFamilyView, words = family.words;
  const detail = $("#post-detail"), heading = $("#post-detail-title"), text = $("#post-detail-text");
  const title = post.title || [words("reading"), post.created_at?.slice(0, 10)].filter(Boolean).join(" · ");
  detail.lang = family.language;
  detail.hidden = false;
  heading.textContent = title;
  heading.dataset.hoardThing = post.ref || "hoard://mercator/post/" + post.id; heading.dataset.hoardType = "text"; heading.dataset.hoardTitle = title; heading.dataset.hoardDrag = "off";
  $("#post-detail-close").textContent = words("list");
  $("#post-detail-edit").textContent = words("edit");
  $("#post-detail-edit").hidden = false;
  $("#post-detail-metrics").hidden = false;
  $("#post-detail-metrics").textContent = family.language === "en" ? "Open metrics" : "Abrir métricas";
  detail.querySelector(".post-copy-address")?.remove();
  const copy = family.copyButton(post.ref || "hoard://mercator/post/" + post.id);
  copy.classList.add("ghost", "post-copy-address");
  $("#post-detail-edit").after(copy);
  $("#post-detail-status").textContent = [platformLabel(post.platform), words(post.status)].filter(Boolean).join(" · ");
  text.replaceChildren();
  for (const [label, value] of [["caption", post.caption], ["notes", post.notes],
    ["media", post.media_ref?.startsWith("hoard://") ? post.media_ref : ""]]) {
    if (!value) continue;
    const section = el("section", "post-detail-field");
    section.append(el("h3", "", words(label)), el("p", "", value));
    text.append(section);
  }
  family.enhance(text);
  void window.mercatorCampaign.show(post.id);
  const related = $("#post-related");
  related.lang = detail.lang;
  const canAsk = Boolean(post.title?.trim()) && ["scheduled", "published"].includes(post.status);
  const share = $("#post-share-card");
  share.hidden = !["scheduled", "published"].includes(post.status);
  share.disabled = false;
  share.textContent = words("shareCard");
  $("#post-share-status").hidden = true;
  related.hidden = !canAsk;
  if (canAsk) related.setAttribute("uri", post.ref || "hoard://mercator/post/" + post.id);
  else related.removeAttribute("uri");
  if (!canAsk) $("#post-related-status").hidden = true;
  if (arrived) family.arrive(heading, title);
  else if (focus) {
    history.replaceState(null, "", "#post-" + post.id);
    heading.focus();
  }
}

function closePostDetail() {
  detailVersion += 1;
  selectedDetail = null;
  window.mercatorCampaign.clear();
  $("#post-detail").hidden = true;
  $("#post-related").removeAttribute("uri");
  $("#post-related-status").hidden = true;
  if (location.hash.startsWith("#post-")) {
    const url = new URL(location.href);
    url.searchParams.delete("finding");
    clearMetricsAddress(url);
    url.hash = "";
    history.replaceState(null, "", url);
  }
  $('[data-view][aria-selected="true"]').focus();
}

function clearMetricsAddress(url) {
  if (url.searchParams.get("view") !== "metrics") return;
  for (const key of ["view", "compare_from", "compare_to"]) url.searchParams.delete(key);
}

function linkedComparison(params) {
  const start = params.get("compare_from"), end = params.get("compare_to");
  if (!/^-?\d{1,13}$/.test(start) || !/^-?\d{1,13}$/.test(end)) return null;
  const from = new Date(Number(start) * 1000), to = new Date(Number(end) * 1000);
  return Number.isFinite(from.getTime()) && Number.isFinite(to.getTime()) && from <= to ? {from, to} : null;
}

async function openDetailEditor(metrics = false, range = null) {
  const post = selectedDetail;
  if (!post) return;
  try {
    await loadMetadata();
    if (selectedDetail?.id !== post.id) return;
    returnFromMetrics = metrics;
    openEditor({...post}, null, null, range);
    if (metrics) $("#editor-metrics").click();
  } catch {
    if (selectedDetail?.id === post.id) $("#post-detail-status").textContent = window.mercatorFamilyView.words("failed");
  }
}

async function sharePostCard() {
  const post = selectedDetail, generation = detailVersion, button = $("#post-share-card"), message = $("#post-share-status");
  if (!post) return;
  const words = window.mercatorFamilyView.words;
  button.disabled = true;
  message.textContent = words("sharing");
  message.hidden = false;
  let state = "shareFailed";
  try {
    const response = await fetch("/api/posts/share-card", {
      method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({post_id: post.id}),
    });
    const answer = await response.json();
    if (response.ok && answer.ok) state = "shared";
    else if (answer.queued) state = "shareQueued";
  } catch {
    // Keep the action available after an interrupted request.
  }
  if (generation === detailVersion) {
    message.textContent = words(state);
    button.disabled = false;
  }
}

function openEditor(post, preset, origin, range = null) {
  editorVersion += 1;
  window.mercatorCampaign.returnDataset();
  state.editing = post || null;
  state.basedOn = origin || null;
  const form = editorForm();
  form.reset();
  const values = post || {platform: state.platform || "instagram_reel", status: "idea", hashtags: [], ...(preset || {})};
  if (post && preset) Object.assign(values, preset);
  field("platform").value = values.platform;
  field("status").value = values.status;
  field("title").value = values.title || "";
  field("caption").value = values.caption || "";
  field("hashtags").value = Array.isArray(values.hashtags) ? values.hashtags.map(t => "#" + t).join(" ") : values.hashtags || "";
  field("media_ref").value = values.media_ref || "";
  field("scheduled_at").value = toLocalInput(values.scheduled_at);
  field("published_at").value = toLocalInput(values.published_at);
  field("url").value = values.url || "";
  field("notes").value = values.notes || "";
  $("#editor-title").textContent = post ? `Publicación #${post.id}` : "Nueva publicación";
  $("#editor-message").textContent = "";
  $("#draft-origin").hidden = !origin;
  $("#draft-origin").textContent = origin ? `Borrador basado en la publicación #${origin.id}${origin.title ? ` · ${origin.title}` : ''}. Revisa el contenido y la plataforma antes de guardar. Todavía no se ha creado; la publicación original no se modifica.` : '';
  $("#suggestions").hidden = true;
  for (const id of ["delete-post", "publish-post", "editor-metrics", "base-post"]) $("#" + id).hidden = !post;
  $("#metrics-box").hidden = !post;
  comparisonRequest += 1;
  comparisonSelection = null;
  $("#compare-result").hidden = true;
  $(".metric-comparison").removeAttribute("aria-busy");
  $("#compare-message").textContent = comparisonText("Cargando lecturas…", "Loading readings…");
  updateCounters(); showMedia(post);
  const version = editorVersion;
  if (post) void loadMetrics(post.id, range).catch(() => {
    if (version === editorVersion) $("#compare-message").textContent = comparisonText(
      "No se han podido cargar las lecturas. Reabre las métricas para reintentar.",
      "Could not load the readings. Reopen metrics to retry.");
  });
  if (!$("#editor").open) $("#editor").showModal();
  if (post) history.replaceState(null, "", "#post-" + post.id);
  else history.replaceState(null, "", location.pathname);
  formBaseline = origin ? {} : formBody();
}

function invalidateMediaPost() {
  mediaPostRequest += 1;
  $("#media-post-result").replaceChildren(); $("#media-post-result").hidden = true;
  $("#media-post-message").textContent = "";
  $("#media-post-form").removeAttribute("aria-busy");
  $("#media-post-form button").disabled = false;
}

function wireMediaSearch() {
  const form = $("#media-search"), button = $("#media-search-button"), output = $("#media-search-results");
  const message = $("#media-search-status"), family = window.mercatorFamilyView;
  const words = family.language === "en"
    ? {label: "Search central memory for source material", search: "Search", loading: "Looking in the other apps…",
      failed: "The central memory could not answer. Try again.", empty: "No matching items.", use: "Use for publication"}
    : {label: "Buscar material en la memoria central", search: "Buscar", loading: "Buscando en las otras aplicaciones…",
      failed: "La memoria central no ha podido contestar. Reintenta.", empty: "No hay resultados.", use: "Usar para publicación"};
  form.lang = message.lang = output.lang = family.language;
  $("#media-search-label").textContent = words.label;
  button.textContent = words.search;
  form.addEventListener("input", () => {
    ++mediaSearchVersion;
    output.replaceChildren();
    message.textContent = "";
    button.disabled = false;
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const ticket = ++mediaSearchVersion;
    const query = form.elements.q.value.trim();
    output.replaceChildren();
    message.textContent = words.loading;
    button.disabled = true;
    try {
      const answer = await api("/api/posts/media-sources?" + new URLSearchParams({q: query}));
      if (ticket !== mediaSearchVersion) return;
      for (const item of answer.items) {
        const row = el("li"), link = el("a", "", item.title || item.uri), use = el("button", "ghost", words.use);
        link.href = item.uri;
        link.dataset.hoardUri = item.uri;
        if (item.locator) link.dataset.hoardLocator = item.locator;
        use.type = "button";
        use.onclick = () => {
          const draft = $("#media-post-form");
          draft.elements.media_ref.value = item.uri;
          draft.elements.title.value = (item.title || item.uri).slice(0, 300);
          draft.requestSubmit();
        };
        row.append(link, use);
        output.append(row);
      }
      family.enhance(output, {describe: false});
      message.textContent = answer.items.length ? "" : words.empty;
    } catch {
      if (ticket === mediaSearchVersion) message.textContent = words.failed;
    } finally {
      if (ticket === mediaSearchVersion) button.disabled = false;
    }
  });
}

async function prepareMediaPost(event) {
  event.preventDefault();
  invalidateMediaPost();
  const ticket = mediaPostRequest;
  const fields = Object.fromEntries(new FormData($("#media-post-form")));
  if (!fields.platform) delete fields.platform;
  $("#media-post-form").setAttribute("aria-busy", "true");
  $("#media-post-form button").disabled = true;
  $("#media-post-message").textContent = "Creando o localizando publicación…";
  try {
    const result = await api("/api/posts/from-media", fields);
    void load();
    if (ticket !== mediaPostRequest) return;
    const post = result.post, box = $("#media-post-result"), data = el("dl", "media-post-data");
    for (const [label, value] of [["Resultado", result.created ? "Borrador creado" : "Publicación localizada sin modificar"],
      ["Publicación", `#${post.id} · ${post.title || "Sin título"}`], ["Plataforma", platformLabel(post.platform)],
      ["Estado", STATUS_LABELS[post.status] || post.status], ["Referencia del medio", post.media_ref]]) {
      const group = el("div"); group.append(el("dt", "", label), el("dd", "", value)); data.append(group);
    }
    const open = el("button", "ghost", "Abrir publicación"); open.type = "button";
    open.addEventListener("click", async () => {
      if (ticket !== mediaPostRequest) return;
      if ($("#editor").open) { $("#media-post-message").textContent = "Hay un editor abierto. Ciérralo cuando termines para abrir esta publicación."; return; }
      open.disabled = true;
      try {
        const fresh = await api("/api/posts/" + post.id);
        if (ticket === mediaPostRequest && !$("#editor").open) openEditor(fresh.post);
      } catch (error) { if (ticket === mediaPostRequest) $("#media-post-message").textContent = error.message; }
      finally { open.disabled = false; }
    });
    box.append(data, open); box.hidden = false;
    $("#media-post-message").textContent = result.created ? "Borrador guardado. Puedes abrirlo para preparar el contenido." : "Se conserva la publicación existente, con su título, plataforma y estado.";
  } catch (error) { if (ticket === mediaPostRequest) $("#media-post-message").textContent = error.message; }
  finally { if (ticket === mediaPostRequest) { $("#media-post-form").removeAttribute("aria-busy"); $("#media-post-form button").disabled = false; } }
}

function formBody() {
  const body = {platform: field("platform").value, status: field("status").value, title: field("title").value, caption: field("caption").value,
    hashtags: field("hashtags").value, media_ref: field("media_ref").value, scheduled_at: field("scheduled_at").value || null,
    published_at: field("published_at").value || null, url: field("url").value, notes: field("notes").value};
  if (state.editing) body.post_id = state.editing.id;
  return body;
}

async function savePost(extra) {
  const message = $("#editor-message");
  const version = editorVersion;
  try {
    const body = formBody();
    const fields = state.editing ? {...window.mercatorCopilot.changed(body, formBaseline),
      post_id: state.editing.id} : body;
    const result = await api("/api/posts", {...fields, ...(extra || {})});
    await load();
    if(version !== editorVersion || !$("#editor").open) return;
    const pending = window.mercatorCopilot.changed(formBody(),body);
    delete pending.post_id;
    const active = document.activeElement;
    const selection = editorForm().contains(active)
      ? {input:active,start:active.selectionStart,end:active.selectionEnd} : null;
    if (selectedDetail?.id === result.post.id) showPostDetail(result.post, false, false);
    openEditor(result.post);
    for(const [key,value] of Object.entries(pending)) field(key).value=value ?? '';
    updateCounters();
    if(selection && typeof selection.start==='number') selection.input.setSelectionRange(selection.start,selection.end);
    $("#editor-message").textContent = "Guardado.";
  } catch (error) { message.textContent = error.message; }
}

async function loadMetrics(postId, range = null) {
  const version = editorVersion;
  const data = await api(`/api/posts/${postId}`);
  if (version !== editorVersion || state.editing?.id !== postId) return;
  const rows = data.post.metrics;
  const body = $("#metric-rows"); body.replaceChildren();
  for (const m of rows.slice().reverse()) {
    const tr = el("tr");
    const cells = [new Date(m.ts).toLocaleString("es-ES", {day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"}),
      ...["views", "likes", "comments", "shares", "saves", "sales"].map(k => m[k] == null ? "—" : number(m[k])),
      m.revenue == null ? "—" : money(m.revenue, m.currency || "EUR")];
    for (const c of cells) tr.append(el("td", "", c));
    body.append(tr);
  }
  if (!rows.length) { const tr = el("tr"), td = el("td", "empty", "Sin lecturas todavía."); td.colSpan = 8; tr.append(td); body.append(tr); }
  const pick = $("#metric-pick");
  if (!pick.options.length) for (const [key, label] of Object.entries(METRIC_LABELS)) pick.append(new Option(label, key));
  drawChart(rows, pick.value || "views");
  comparisonRows = rows;
  const changedPost = comparisonPost !== postId;
  comparisonPost = postId;
  $("#compare-form").hidden = !rows.length;
  if (!rows.length) {
    comparisonRequest += 1;
    comparisonSelection = null;
    $(".metric-comparison").removeAttribute("aria-busy");
    $("#compare-result").hidden = true;
    $("#compare-message").textContent = comparisonText("Añade o importa lecturas para comparar su evolución.", "Add or import readings to compare growth.");
  } else {
    if (range || changedPost || !$("#compare-from").value || !$("#compare-to").value) setComparisonRange(range);
    await compareMetrics(range);
  }
}

function setComparisonRange(range = null) {
  function localDateTime(ts) {
    const date = new Date(ts);
    return `${dayKey(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
  }
  if (!comparisonRows.length) return;
  $("#compare-from").value = localDateTime(range?.from || comparisonRows[0].ts);
  $("#compare-to").value = localDateTime(range?.to || comparisonRows[comparisonRows.length - 1].ts);
}

async function compareMetrics(range = null) {
  const request = ++comparisonRequest, postId = state.editing?.id, version = editorVersion;
  const result = $("#compare-result"), message = $("#compare-message"), section = $(".metric-comparison");
  const family = window.mercatorFamilyView;
  comparisonSelection = null;
  window.mercatorCampaign.returnDataset();
  result.hidden = true;
  section.removeAttribute("aria-busy");
  const from = range?.from || new Date($("#compare-from").value);
  const to = range?.to || new Date($("#compare-to").value);
  if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || from > to) {
    message.textContent = comparisonText("Elige dos fechas válidas. La fecha final debe ser igual o posterior a la inicial.", "Choose two valid dates. The end must be on or after the start.");
    return;
  }
  message.textContent = comparisonText("Comparando lecturas…", "Comparing readings…");
  section.setAttribute("aria-busy", "true");
  try {
    const data = await api("/api/posts/metrics/compare", {post_id: postId, from_ts: from.toISOString(), to_ts: to.toISOString()});
    if (request !== comparisonRequest || version !== editorVersion || state.editing?.id !== postId) return;
    function reading(snapshot) {
      return snapshot ? `${new Date(snapshot.ts).toLocaleString(comparisonLocale, {dateStyle: "medium", timeStyle: "long"})} · #${snapshot.id}`
        : comparisonText("Sin lectura anterior a esta fecha", "No reading on or before this date");
    }
    $("#compare-before").textContent = reading(data.before_snapshot);
    $("#compare-after").textContent = reading(data.after_snapshot);
    window.mercatorCampaign.showReadingRevision($("#compare-before-creative"), data.before_snapshot, data.before_creative);
    window.mercatorCampaign.showReadingRevision($("#compare-after-creative"), data.after_snapshot, data.after_creative);
    if (data.before_snapshot && data.after_snapshot) {
      comparisonSelection = {
        from: data.before_snapshot.ts, to: data.after_snapshot.ts,
        readings: {first_id: data.before_snapshot.id, last_id: data.after_snapshot.id},
      };
    }
    $("#compare-send").hidden = !comparisonSelection;
    const copyStatus = $("#compare-copy-status");
    copyStatus.textContent = "";
    const copy = family.copyButton(data.comparison_uri, family.language, copyStatus);
    copy.className = "ghost";
    copy.textContent = comparisonText("Copiar dirección de la comparación", "Copy comparison address");
    $("#compare-copy").replaceChildren(copy);
    const body = $("#compare-rows"); body.replaceChildren();
    const missing = comparisonText("Sin dato", "No data");
    const percentFormat = new Intl.NumberFormat(comparisonLocale, {style: "percent", maximumFractionDigits: 2, signDisplay: "exceptZero"});
    for (const [key, label] of Object.entries(comparisonLabels)) {
      const value = key === "revenue" ? data.revenue : data.metrics[key];
      const format = (amount, currency) => amount == null ? missing : key === "revenue" ? money(amount, currency, comparisonLocale) : number(amount, comparisonLocale);
      const signed = (amount, currency) => `${Number(amount) > 0 ? "+" : ""}${format(amount, currency)}`;
      const delta = value.delta == null
        ? value.reason === "currency_mismatch" ? comparisonText("Distinta moneda", "Different currencies") : missing
        : signed(value.delta, value.currency);
      const percent = value.percent_change == null
        ? value.reason === "zero_baseline" ? comparisonText("Base cero", "Zero baseline") : "—"
        : percentFormat.format(value.percent_change / 100);
      const row = el("tr"), heading = el("th", "", label); heading.scope = "row"; row.append(heading);
      const trend = value.delta == null || Number(value.delta) === 0 ? "" : Number(value.delta) > 0 ? "increase" : "decrease";
      for (const [text, className] of [[format(value.before, value.before_currency), ""], [format(value.after, value.after_currency), ""], [delta, trend], [percent, trend]]) row.append(el("td", className, text));
      body.append(row);
    }
    message.textContent = "";
    if (!data.before_snapshot || !data.after_snapshot) {
      message.textContent = comparisonText("Falta una lectura para alguna de las fechas. Elige otra fecha o añade una lectura.",
        "A reading is missing for one of the dates. Choose a different date or add a reading.");
    } else if (data.before_snapshot.id === data.after_snapshot.id) {
      message.textContent = comparisonText("Ambas fechas usan la misma lectura. Amplía el intervalo para ver la evolución.",
        "Both dates use the same reading. Choose a wider range to see changes.");
    }
    result.hidden = false;
    if (range) family.arrive(section, comparisonText("Comparación de métricas", "Metric comparison"));
  } catch {
    if (request === comparisonRequest && version === editorVersion) message.textContent = comparisonText(
      "No se han podido comparar las lecturas. Reintenta.", "Could not compare the readings. Retry.");
  } finally {
    if (request === comparisonRequest) section.removeAttribute("aria-busy");
  }
}

function drawChart(rows, key) {
  const box = $("#metric-chart"); box.replaceChildren();
  const points = rows.filter(r => r[key] != null).map(r => ({t: new Date(r.ts).getTime(), v: r[key]}));
  if (points.length < 2) { box.append(el("p", "empty", points.length ? "Con una sola lectura no hay evolución que dibujar." : "Sin lecturas de esta métrica.")); return; }
  const ns = "http://www.w3.org/2000/svg", W = 600, H = 150, M = 24;
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", `Evolución de ${METRIC_LABELS[key]}`);
  const t0 = points[0].t, t1 = points[points.length - 1].t || t0 + 1, vmax = Math.max(...points.map(p => p.v), 1);
  const x = t => M + (t - t0) / Math.max(1, t1 - t0) * (W - 2 * M), y = v => H - M - v / vmax * (H - 2 * M);
  const line = document.createElementNS(ns, "polyline");
  line.setAttribute("points", points.map(p => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(" "));
  line.setAttribute("fill", "none"); line.setAttribute("stroke", "currentColor"); line.setAttribute("stroke-width", "2");
  svg.append(line);
  for (const p of points) {
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", x(p.t)); dot.setAttribute("cy", y(p.v)); dot.setAttribute("r", "3"); dot.setAttribute("fill", "currentColor");
    const title = document.createElementNS(ns, "title"); title.textContent = `${number(p.v)} · ${new Date(p.t).toLocaleString("es-ES")}`;
    dot.append(title); svg.append(dot);
  }
  for (const [value, ypos] of [[vmax, M - 6], [0, H - M + 14]]) {
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", 4); label.setAttribute("y", ypos); label.setAttribute("font-size", "10"); label.setAttribute("fill", "currentColor"); label.textContent = number(value);
    svg.append(label);
  }
  svg.style.color = "var(--mint)";
  box.append(svg);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    const area = el("textarea"); area.value = text; document.body.append(area); area.select();
    const ok = document.execCommand && document.execCommand("copy"); area.remove(); return Boolean(ok);
  }
}

// ---------------------------------------------------------------- import

function setupImport() {
  $("#open-import").addEventListener("click", () => {
    state.csv = ""; state.preview = null;
    $("#import-file").value = ""; $("#import-file-label").textContent = "Elegir archivo CSV";
    $("#import-mapping").hidden = true; $("#import-preset").textContent = ""; $("#import-message").textContent = ""; $("#import-go").disabled = true;
    $("#importer").showModal();
  });
  $("#import-close").addEventListener("click", () => $("#importer").close());
  $("#import-file").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    $("#import-message").textContent = "";
    if (file.size > 4_000_000) { $("#import-message").textContent = "El CSV supera el límite de 4 MB."; return; }
    state.csv = await file.text();
    $("#import-file-label").textContent = file.name;
    await previewImport();
  });
  $("#import-platform").addEventListener("change", () => { if (state.csv) previewImport(); });
  $("#import-form").addEventListener("submit", async event => {
    event.preventDefault();
    const mapping = {};
    for (const select of $("#import-mapping").querySelectorAll("select")) if (select.value) mapping[select.name] = select.value;
    if (state.preview && state.preview.mapping.currency_default && !mapping.currency) mapping.currency_default = state.preview.mapping.currency_default;
    const message = $("#import-message"); message.textContent = "Importando…"; $("#import-go").disabled = true;
    try {
      const r = await api("/api/posts/import", {csv: state.csv, platform: $("#import-platform").value, mapping});
      message.textContent = `${r.created} nuevas, ${r.updated} actualizadas, ${r.snapshots} lecturas guardadas, ${r.unchanged} sin cambios`
        + (r.skipped.length ? `, ${r.skipped.length} filas omitidas` : "") + (r.warnings.length ? `. Avisos: ${r.warnings.slice(0, 3).join("; ")}` : ".");
      await load();
    } catch (error) { message.textContent = error.message; }
    finally { $("#import-go").disabled = false; }
  });
}

async function previewImport() {
  try {
    const p = await api("/api/posts/import/preview", {csv: state.csv, platform: $("#import-platform").value});
    state.preview = p;
    const names = {youtube_studio: "YouTube Studio", instagram: "Instagram", tiktok: "TikTok", generic: "genérico"};
    $("#import-preset").textContent = `Formato reconocido: ${names[p.preset] || p.preset}. ${number(p.rows)} filas. Revisa la asignación de columnas.`;
    if (p.preset !== "generic" && !$("#import-platform").dataset.touched && p.platform) $("#import-platform").value = p.platform;
    const labels = {external_id: "Identificador", title: "Título", caption: "Texto", published_at: "Fecha de publicación", url: "URL", views: "Visualizaciones",
      likes: "Me gusta", comments: "Comentarios", shares: "Compartidos", saves: "Guardados", sales: "Ventas", revenue: "Ingresos", currency: "Moneda"};
    const box = $("#import-mapping"); box.replaceChildren();
    for (const [name, text] of Object.entries(labels)) {
      const label = el("label", "", text), select = el("select"); select.name = name;
      select.append(new Option("— no usar —", ""));
      for (const column of p.header) select.append(new Option(column, column));
      select.value = p.mapping[name] || "";
      label.append(select); box.append(label);
    }
    box.hidden = false; $("#import-go").disabled = false;
  } catch (error) { $("#import-message").textContent = error.message; $("#import-go").disabled = true; }
}

// ---------------------------------------------------------------- wiring

async function exportCalendar() {
  const button = $("#cal-export");
  const params = new URLSearchParams({...calendarRange, platform: state.platform, q: state.q});
  button.disabled = true;
  button.textContent = 'Descargando…';
  try {
    const response = await fetch('/api/posts/calendar.ics?' + params);
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || 'No se pudo descargar el calendario. Reintenta.');
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob), link = el('a');
    link.href = url; link.download = 'mercator-programadas.ics';
    document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say(`Exportadas: ${number(Number(response.headers.get('X-Mercator-Events')))}. Copia descargada para tu agenda, sin sincronización.`);
  } catch (error) { say(error.message); }
  finally { button.disabled = false; button.textContent = 'Descargar programadas (.ics)'; }
}

function wire() {
  wireMediaSearch();
  const queue = $("#post-queue"), english = window.mercatorFamilyView?.language === "en";
  queue.lang = english ? "en" : "es";
  if (english) $("#post-queue-title").textContent = "Publishing queue";
  queue.addEventListener("toggle", () => { if (queue.open) void loadQueue(); });
  $("#media-post-form").addEventListener("submit", prepareMediaPost);
  $("#media-post-form").addEventListener("input", invalidateMediaPost);
  $("#media-post-form").addEventListener("change", invalidateMediaPost);
  $("#media-post").addEventListener("toggle", () => { if (!$("#media-post").open) invalidateMediaPost(); });
  $("#cal-export").addEventListener("click", exportCalendar);
  for (const button of document.querySelectorAll("[data-view]")) button.addEventListener("click", () => { state.view = button.dataset.view; render(); });
  for (const button of document.querySelectorAll("[data-cal]")) button.addEventListener("click", () => { state.cal = button.dataset.cal; render(); });
  const shift = delta => {
    const c = state.cursor;
    state.cursor = state.cal === "week" ? new Date(c.getFullYear(), c.getMonth(), c.getDate() + 7 * delta) : new Date(c.getFullYear(), c.getMonth() + delta, 1);
    render();
  };
  $("#cal-prev").addEventListener("click", () => shift(-1));
  $("#cal-next").addEventListener("click", () => shift(1));
  $("#cal-today").addEventListener("click", () => { state.cursor = new Date(); render(); });
  $("#filter-platform").addEventListener("change", event => { state.platform = event.target.value; render(); });
  $("#filter-q").addEventListener("input", event => { state.q = event.target.value; render(); });
  $("#new-post").addEventListener("click", () => openEditor(null));
  $("#editor-close").addEventListener("click", () => $("#editor").close());
  $("#editor-metrics").addEventListener("click", () => {
    $("#metrics-box").scrollIntoView({block: "start"});
    $("#metrics-title").focus({preventScroll: true});
  });
  $("#editor").addEventListener("close", () => {
    window.mercatorCampaign.returnDataset();
    if (selectedDetail) {
      const url = new URL(location.href);
      clearMetricsAddress(url);
      url.hash = "post-" + selectedDetail.id;
      history.replaceState(null, "", url);
      $(returnFromMetrics ? "#post-detail-metrics" : "#post-detail-edit").focus();
    } else if (location.hash.startsWith("#post-")) history.replaceState(null, "", location.pathname + location.search);
    returnFromMetrics = false;
  });
  $("#post-detail-close").addEventListener("click", closePostDetail);
  $("#post-share-card").addEventListener("click", () => void sharePostCard());
  $("#post-detail-edit").addEventListener("click", () => {
    if (selectedDetail) void openDetailEditor();
    else void openFromHash();
  });
  $("#post-detail-metrics").addEventListener("click", () => void openDetailEditor(true));
  const related = $("#post-related"), relatedStatus = $("#post-related-status");
  for (const event of ["click", "auxclick"]) related.addEventListener(event, window.mercatorFamilyView.openRelated, true);
  related.addEventListener("hoard-related-state", event => {
    clearTimeout(relatedTimer);
    relatedStatus.hidden = true;
    const show = key => {
      relatedStatus.textContent = window.mercatorFamilyView.words(key);
      relatedStatus.hidden = false;
    };
    if (event.detail.state === "loading") relatedTimer = setTimeout(() => { if (!related.hidden) show("slow"); }, 1500);
    if (event.detail.state === "unavailable") show(related.data?.reason === "memory_unavailable" ? "stopped" : "memoryError");
  });
  $("#import-platform").addEventListener("change", () => { $("#import-platform").dataset.touched = "1"; });
  for (const name of ["platform", "title", "caption", "hashtags"]) field(name).addEventListener("input", updateCounters);
  field("media_ref").addEventListener("change", () => showMedia(state.editing));
  editorForm().addEventListener("submit", event => { event.preventDefault(); savePost(); });
  $("#copy-post").addEventListener("click", async () => {
    const tags = field("hashtags").value.split(/[\s,;]+/).map(t => t.replace(/^#+/, "")).filter(Boolean).map(t => "#" + t).join(" ");
    const text = [field("caption").value.trim(), tags].filter(Boolean).join("\n\n");
    $("#editor-message").textContent = (await copyText(text)) ? "Texto copiado." : "No se pudo copiar; selecciónalo a mano.";
  });
  $("#base-post").addEventListener("click", () => {
    if (!state.editing) return;
    const origin = {id: state.editing.id, title: field("title").value};
    openEditor(null, window.mercatorDraft.fromContent(formBody()), origin);
    field("title").focus();
  });
  $("#publish-post").addEventListener("click", () => {
    if (!field("url").value.trim() && !confirm("No has puesto la URL de la publicación. ¿Marcarla como publicada igualmente?")) return;
    savePost({status: "published", published_at: field("published_at").value || dayKey(new Date()) + "T" + pad(new Date().getHours()) + ":" + pad(new Date().getMinutes())});
  });
  $("#upload-post").addEventListener("click", () => $("#upload-post-file").click());
  const attach = async file => {
    if (!file) return;
    if (!state.editing) await savePost();
    const post = state.editing, version = editorVersion;
    if (!post) return;
    const message = $("#editor-message");
    message.textContent = `Subiendo ${file.name}…`;
    try {
      const response = await fetch(`/api/posts/${post.id}/upload?` + new URLSearchParams({name: file.name}), {method: "POST", body: file});
      const result = await response.json();
      if (!response.ok || result.ok === false) throw new Error(result.error || "No se ha podido subir el archivo.");
      await load();
      if (version !== editorVersion || !$("#editor").open) return;
      state.editing = result.post;
      field("media_ref").value = result.post.media_ref;
      formBaseline = {...formBaseline, media_ref: result.post.media_ref};
      showMedia(result.post);
      if (selectedDetail?.id === result.post.id) showPostDetail(result.post, false, false);
      message.textContent = "Archivo añadido.";
    } catch (error) { message.textContent = error.message; }
  };
  $("#upload-post-file").addEventListener("change", event => { const file = event.target.files[0]; event.target.value = ""; void attach(file); });
  // In the open editor, a photo or clip dropped on it is attached and Ctrl+S saves.
  const carries = event => Array.from(event.dataTransfer?.types || []).includes("Files");
  $("#editor").addEventListener("dragover", event => { if (!carries(event)) return; event.preventDefault(); $("#upload-post").style.outline = "2px dashed currentColor"; });
  $("#editor").addEventListener("dragleave", event => { if (!$("#editor").contains(event.relatedTarget)) $("#upload-post").style.outline = ""; });
  $("#editor").addEventListener("drop", event => {
    if (!carries(event)) return;
    event.preventDefault(); $("#upload-post").style.outline = "";
    void attach([...event.dataTransfer.files].find(file => /^(image|video)\//.test(file.type)));
  });
  $("#editor").addEventListener("keydown", event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "s") return;
    event.preventDefault();
    editorForm().requestSubmit();
  });
  $("#delete-post").addEventListener("click", async () => {
    if (!state.editing || !confirm("¿Borrar esta publicación y sus métricas? No se puede deshacer (puedes archivarla en su lugar).")) return;
    try {
      await api("/api/posts/delete", {post_id: state.editing.id});
      if (selectedDetail?.id === state.editing.id) closePostDetail();
      $("#editor").close();
      await load();
    }
    catch (error) { $("#editor-message").textContent = error.message; }
  });
  $("#suggest-post").addEventListener("click", async () => {
    const message = $("#editor-message"), list = $("#suggestions");
    message.textContent = "Consultando un modelo local…";
    try {
      const body = state.editing ? {post_id: state.editing.id, platform: field("platform").value} : {title: field("title").value, platform: field("platform").value};
      if (state.editing && !field("title").value && !field("notes").value) throw new Error("Escribe un título o notas para dar contexto.");
      if (state.editing) { body.title = field("title").value; body.notes = field("notes").value; }
      const r = await api("/api/posts/caption", body);
      list.replaceChildren();
      for (const text of r.suggestions) {
        const item = el("li"), use = el("button", "ghost", "Usar este texto");
        use.type = "button";
        use.addEventListener("click", () => { field("caption").value = text; updateCounters(); });
        item.append(el("span", "", text), use); list.append(item);
      }
      list.hidden = false; message.textContent = r.note;
      window.mercatorFamilyView.enhance(list, {describe: false});
    } catch (error) { message.textContent = error.message; list.hidden = true; }
  });
  $("#metric-pick").addEventListener("change", () => { if (state.editing) loadMetrics(state.editing.id); });
  $("#compare-form").addEventListener("submit", event => { event.preventDefault(); void compareMetrics(); });
  $("#compare-all").addEventListener("click", () => { setComparisonRange(); void compareMetrics(); });
  if (comparisonEnglish) {
    $(".metric-comparison").lang = "en";
    for (const element of document.querySelectorAll("[data-compare-en]")) element.textContent = element.dataset.compareEn;
  }
  $("#compare-send").addEventListener("click", () => {
    if (!comparisonSelection || !state.editing) return;
    if (selectedDetail?.id !== state.editing.id) showPostDetail(state.editing, false, false);
    window.mercatorCampaign.openDataset(comparisonSelection, $("#compare-analysis"));
  });
  $("#metric-form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget, body = {post_id: state.editing.id}, message = $("#metric-message");
    for (const input of form.querySelectorAll("input")) if (input.value.trim()) body[input.name] = input.value.trim();
    if (!body.revenue) delete body.currency;
    try {
      await api("/api/posts/metrics", body);
      for (const input of form.querySelectorAll("input")) if (input.name !== "currency") input.value = "";
      message.textContent = "Lectura añadida.";
      await loadMetrics(state.editing.id); await load();
    } catch (error) { message.textContent = error.message; }
  });
  setupImport();
  window.addEventListener("hashchange", () => void openFromHash());
}

function openPostDetail(id) {
  const url = new URL(location.href);
  url.searchParams.delete("finding");
  url.hash = "post-" + id;
  history.replaceState(null, "", url);
  void openFromHash(false);
}

async function openFromHash(arrived = true) {
  const match = location.hash.match(/^#post-(\d{1,12})$/);
  if (!match) {
    if (!$("#post-detail").hidden) closePostDetail();
    return;
  }
  if ($("#editor").open) return;
  const version = ++detailVersion, family = window.mercatorFamilyView, words = family.words;
  selectedDetail = null;
  window.mercatorCampaign.clear();
  const detail = $("#post-detail"), heading = $("#post-detail-title"), edit = $("#post-detail-edit");
  detail.lang = family.language;
  detail.hidden = false;
  heading.textContent = words("reading");
  $("#post-detail-close").textContent = words("list");
  $("#post-detail-status").textContent = words("loading");
  $("#post-detail-text").replaceChildren();
  detail.querySelector(".post-copy-address")?.remove();
  $("#post-related").hidden = true;
  $("#post-related").removeAttribute("uri");
  $("#post-share-card").hidden = true;
  $("#post-share-status").hidden = true;
  $("#post-detail-metrics").hidden = true;
  edit.hidden = true;
  try {
    const response = await fetch("/api/posts/" + match[1] + "?view=reading");
    const data = await response.json();
    if (version !== detailVersion) return;
    if (response.status === 404 && data.code === "not_found") {
      heading.textContent = words("missing");
      $("#post-detail-status").textContent = "";
      heading.focus();
    } else if (response.ok && data.post) {
      showPostDetail(data.post, arrived);
      const params = new URLSearchParams(location.search);
      if (arrived && params.get("view") === "metrics") void openDetailEditor(true, linkedComparison(params));
    }
    else throw new Error("Publication could not be read");
  } catch {
    if (version !== detailVersion) return;
    $("#post-detail-status").textContent = words("failed");
    edit.textContent = words("retry");
    edit.hidden = false;
    edit.focus();
  }
}

wire();
void openFromHash();
void load();
