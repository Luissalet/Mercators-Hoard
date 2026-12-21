// Posts: calendar, board, list and results, with the editor beside them.
import { STATUS, T, api, area, arrows, ask, btn, busy, chart, copy, copyRef, day, dayKey, download, empty, facts, fail, h, hour, iconBtn, input, lang, later, loading, menu, moment, money, num, pad, pick, plural, ref, seg, select, sure, tabs, thing, toast, upload, when } from './ui.js';
import { mini } from './launches.js';

const DAYS = lang === 'en' ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const READ = { views: T('Vistas', 'Views'), likes: T('Me gusta', 'Likes'), comments: T('Comentarios', 'Comments'), shares: T('Compartidos', 'Shares'), saves: T('Guardados', 'Saves'), sales: T('Ventas', 'Sales') };
const MOVES = 'text/x-mercator-post';
const state = { view: 'calendario', span: 'month', cursor: new Date(), platform: '', q: '', posts: [], meta: null, id: null, tab: 'texto' };
let editor = null, box = null, range = {};

export const at = (p) => p.scheduled_at || p.published_at || '';
export const meta = async () => (state.meta ||= await api('/api/publishing/meta'));
const net = (id) => state.meta?.platforms.find((p) => p.id === id) || { label: id };
const name = (p) => p.title || p.caption.slice(0, 60) || T(`Publicación ${p.id}`, `Post ${p.id}`);
const late = (p) => p.status === 'scheduled' && p.scheduled_at && moment(p.scheduled_at) < new Date();
const shown = () => { const q = state.q.trim().toLocaleLowerCase(); return state.posts.filter((p) => (!state.platform || p.platform === state.platform) && (!q || [p.title, p.caption, p.hashtags.join(' '), p.notes].join(' ').toLocaleLowerCase().includes(q))); };

export async function render(ui, view) {
  const a = view.args;
  if (a.sub && a.sub !== 'nueva' && !a.id) state.view = a.sub;
  ui.main.replaceChildren(loading());
  const [, list] = await Promise.all([meta(), api('/api/posts?limit=1000')]);
  if (!view.live()) return;
  state.posts = list.posts;
  box = h('div', { style: 'display:contents' });
  ui.main.replaceChildren(tools(ui, view), box);
  view.status = () => { const rows = shown(); ui.status(plural(rows.length, 'publicación', 'publicaciones', 'post', 'posts'), T(`${rows.filter((p) => p.status === 'scheduled').length} programadas`, `${rows.filter((p) => p.status === 'scheduled').length} scheduled`)); };
  view.status(); draw(ui, view);
  if (a.sub === 'nueva') openNew(ui, view);
  else if (a.id) await openPost(ui, view, Number(a.id), a);
}
export async function refresh(ui, view) {
  if (!box?.isConnected) return;
  state.posts = (await api('/api/posts?limit=1000')).posts; if (!view.live()) return;
  draw(ui, view); view.status();
  if (editor?.post && !editor.dirty()) await openPost(ui, view, editor.post.id, {}, true);
}

function tools(ui, view) {
  const bar = h('div.h-herr');
  const build = () => {
    const cal = state.view === 'calendario', label = h('b.m-fijo');
    const move = (n) => { const c = state.cursor; state.cursor = !n ? new Date() : state.span === 'week' ? new Date(c.getFullYear(), c.getMonth(), c.getDate() + 7 * n) : new Date(c.getFullYear(), c.getMonth() + n, 1); label.textContent = title(); draw(ui, view); };
    label.textContent = title();
    const more = iconBtn('more', T('Más', 'More'), () => menu(more, [
      { label: T('Importar resultados (CSV)', 'Import results (CSV)'), run: () => void importer(ui, view) },
      { label: T('Desde un material de otra app', 'From another app’s material'), run: () => void fromMedia(ui, view) },
      cal && { label: T('Descargar programadas (.ics)', 'Download scheduled (.ics)'), run: () => void ics() }]));
    bar.replaceChildren(...[seg(T('Vista', 'View'), [['month', T('Mes', 'Month')], ['week', T('Semana', 'Week')], ['tablero', T('Tablero', 'Board')], ['lista', T('Lista', 'List')], ['resultados', T('Resultados', 'Results')]], cal ? state.span : state.view, (id) => { if (id === 'month' || id === 'week') { state.span = id; state.view = 'calendario'; } else state.view = id; build(); ui.mark(`publicaciones/${state.view}`); draw(ui, view); }),
      cal && iconBtn('left', T('Anterior', 'Previous'), () => move(-1)), cal && label, cal && iconBtn('right', T('Siguiente', 'Next'), () => move(1)), cal && btn(T('Hoy', 'Today'), () => move(0), { class: 'h-btn-0' }),
      h('span.h-crece'), select('platform', [['', T('Todas las redes', 'All networks')], ...state.meta.platforms.map((p) => [p.id, p.label])], state.platform, { 'aria-label': T('Red', 'Network'), onchange: (e) => { state.platform = e.target.value; draw(ui, view); view.status(); } }),
      state.view === 'resultados' ? null : input('q', state.q, { type: 'search', placeholder: T('Filtrar', 'Filter'), 'aria-label': T('Filtrar publicaciones', 'Filter posts'), style: 'width:140px', oninput: (e) => { state.q = e.target.value; draw(ui, view); view.status(); } }),
      btn(T('Nueva', 'New'), () => openNew(ui, view), { class: 'h-btn-1', icon: 'plus' }), more].filter(Boolean));
  };
  build(); return bar;
}

const monday = (d) => { const c = new Date(d.getFullYear(), d.getMonth(), d.getDate()); c.setDate(c.getDate() - ((c.getDay() + 6) % 7)); return c; };
function title() {
  const c = state.cursor, f = (o, d) => new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'es-ES', o).format(d);
  if (state.span === 'week') { const a = monday(c), b = new Date(a); b.setDate(b.getDate() + 6); return `${f({ day: 'numeric', month: a.getMonth() === b.getMonth() ? undefined : 'short' }, a)} – ${f({ day: 'numeric', month: 'short' }, b)}`; }
  const text = f({ month: 'long', year: 'numeric' }, c); return text[0].toUpperCase() + text.slice(1);
}

function draw(ui, view) {
  ({ calendario: calendar, tablero: board, lista: list, resultados: results })[state.view](ui, view);
  if (state.id) pick(box, state.id);
}
const chosen = (p, ui, view) => ({ 'data-fila': p.id, 'aria-selected': String(p.id === state.id), ...thing(p.ref, 'text', name(p)), onclick: () => void openPost(ui, view, p.id), draggable: true, ondragstart: (e) => { e.dataTransfer.setData(MOVES, String(p.id)); } });
/** A day or a column takes posts, and things of other apps, which become a post there. */
function landing(node, take, bring) {
  node.setAttribute('data-hoard-own-drop', '');
  const ours = (e) => [MOVES, 'application/x-hoard-thing'].some((type) => e.dataTransfer.types.includes(type));
  node.addEventListener('dragover', (e) => { if (ours(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; node.classList.add('suelta'); } });
  node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('suelta'); });
  node.addEventListener('drop', (e) => {
    const id = Number(e.dataTransfer.getData(MOVES)); node.classList.remove('suelta'); if (!ours(e)) return; e.preventDefault(); e.stopPropagation();
    const p = state.posts.find((x) => x.id === id); if (p) { void take(p); return; }
    for (const x of window.hoardGestures?.dragData?.(e) || []) if (x.uri && !x.uri.startsWith('hoard://mercator/')) void bring(x);
  });
  return node;
}
async function dropped(ui, view, x, fields) {
  try {
    const got = await api('/api/posts/from-media', { media_ref: x.uri, platform: state.platform || 'instagram', ...(x.title ? { title: x.title.slice(0, 300) } : {}) });
    if (got.created) await api('/api/posts', { post_id: got.post.id, ...fields });
    await refresh(ui, view); ui.refreshCounts(); await openPost(ui, view, got.post.id);
  } catch (error) { fail(error); }
}
async function patch(ui, view, p, fields, back) {
  try { await api('/api/posts', { post_id: p.id, ...fields }); await refresh(ui, view); ui.refreshCounts(); if (back) toast(back.text, { label: T('Deshacer', 'Undo'), run: () => void patch(ui, view, p, back.fields) }); }
  catch (error) { fail(error); }
}

function calendar(ui, view) {
  const c = state.cursor, week = state.span === 'week', start = week ? monday(c) : monday(new Date(c.getFullYear(), c.getMonth(), 1));
  const last = new Date(c.getFullYear(), c.getMonth() + 1, 0), count = week ? 7 : Math.ceil(((last - start) / 864e5 + 1) / 7) * 7;
  const by = Map.groupBy(shown().filter(at), (p) => at(p).slice(0, 10)), today = dayKey(new Date());
  const cells = Array.from({ length: count }, (_, i) => {
    const d = new Date(start); d.setDate(start.getDate() + i); const key = dayKey(d); if (!i) range.from = key; range.to = key;
    return landing(h('div', { class: `m-dia${key === today ? ' hoy' : ''}${!week && d.getMonth() !== c.getMonth() ? ' fuera' : ''}` }, h('header', h('b', d.getDate()), iconBtn('plus', T(`Nueva el ${day(key)}`, `New on ${day(key)}`), () => openNew(ui, view, { scheduled_at: `${key}T18:00`, status: 'scheduled' }))),
      (by.get(key) || []).sort((a, b) => at(a).localeCompare(at(b))).map((p) => h(`button.m-cita${p.status === 'published' ? '.publicada' : late(p) ? '.tarde' : ''}`, { type: 'button', title: `${net(p.platform).label}, ${STATUS[p.status]}`, ...chosen(p, ui, view) }, mini(p), h('span', name(p), h('small', [hour(at(p)), net(p.platform).label].filter(Boolean).join(' ')))))),
    (p) => { if (at(p).slice(0, 10) === key || p.status === 'published') return; const then = p.scheduled_at; return patch(ui, view, p, { scheduled_at: `${key}T${(then || '').slice(11, 16) || '18:00'}`, status: 'scheduled' }, { text: T(`Pasa al ${day(key)}`, `Moved to ${day(key)}`), fields: { scheduled_at: then, status: p.status } }); },
    (x) => dropped(ui, view, x, { scheduled_at: `${key}T18:00`, status: 'scheduled' }));
  });
  box.replaceChildren(arrows(h('div.m-mes', DAYS.map((d) => h('i', d)), cells)));
}

function board(ui, view) {
  const rows = shown();
  box.replaceChildren(arrows(h('div.m-tablero', state.meta.statuses.map((status) => { const mine = rows.filter((p) => p.status === status); return landing(h('section.m-col', h('h3', STATUS[status], h('span', mine.length)), mine.map((p) => {
    const file = p.media_ref && !p.media_ref.includes('://') && /\.(png|jpe?g|webp|gif)$/i.test(p.media_ref);
    return h('button.m-pieza', { type: 'button', ...chosen(p, ui, view) }, file ? h('img', { src: `/api/posts/${p.id}/media?v=${encodeURIComponent(p.updated_at)}`, alt: '', loading: 'lazy' }) : null, h('span', name(p), h('small', [net(p.platform).label, at(p) && when(at(p)), p.metrics_latest?.views != null && T(`${num(p.metrics_latest.views)} vistas`, `${num(p.metrics_latest.views)} views`)].filter(Boolean).join(', '))));
  })), (p) => move(ui, view, p, status), (x) => dropped(ui, view, x, { status: ['idea', 'draft'].includes(status) ? status : 'draft' })); }))));
}
async function move(ui, view, p, status) {
  if (p.status === status) return;
  if ((status === 'scheduled' && !p.scheduled_at) || (status === 'published' && !p.url)) { await openPost(ui, view, p.id); editor?.set({ status }); editor?.focus(status === 'scheduled' ? 'scheduled_at' : 'url'); return; }
  await patch(ui, view, p, { status }, { text: T(`Pasa a ${STATUS[status].toLowerCase()}`, `Moved to ${STATUS[status].toLowerCase()}`), fields: { status: p.status } });
}

function list(ui, view) {
  const week = Date.now() + 7 * 864e5, groups = [[T('Atrasadas', 'Overdue'), late], [T('Próximos siete días', 'Next seven days'), (p) => p.status === 'scheduled' && p.scheduled_at && moment(p.scheduled_at) <= week], [T('Más adelante', 'Later'), (p) => p.status === 'scheduled' && p.scheduled_at],
    [T('Sin fecha', 'No date'), (p) => ['idea', 'draft', 'scheduled'].includes(p.status)], [T('Publicadas', 'Published'), (p) => p.status === 'published'], [T('Archivadas', 'Archived'), () => true]];
  let left = shown().sort((a, b) => (at(a) || '9').localeCompare(at(b) || '9')); const rows = [];
  for (const [label, test] of groups) {
    const mine = left.filter(test); left = left.filter((p) => !mine.includes(p)); if (!mine.length) continue;
    if (label === T('Publicadas', 'Published')) mine.reverse();
    rows.push(h('tr', h('th', { colspan: 5, scope: 'rowgroup' }, `${label} (${mine.length})`)), ...mine.map((p) => h('tr', { tabindex: 0, ...chosen(p, ui, view), onkeydown: (e) => { if (e.key === 'Enter') void openPost(ui, view, p.id); } },
      h('td.m-con-mini', h('span.m-nom', mini(p), h('b', name(p)))), h('td.flojo', net(p.platform).label), h('td.flojo', STATUS[p.status]), h(`td${late(p) ? '.m-peligro' : ''}`, when(at(p))), h('td.h-num', p.metrics_latest?.views == null ? '' : num(p.metrics_latest.views)))));
  }
  box.replaceChildren(rows.length ? h('div.h-rueda', arrows(h('table.h-tabla.m-lista', h('thead', h('tr', h('th', T('Publicación', 'Post')), h('th', T('Red', 'Network')), h('th', T('Estado', 'Status')), h('th', T('Cuándo', 'When')), h('th.h-num', T('Vistas', 'Views')))), h('tbody', rows))))
    : empty(state.q || state.platform ? T('Nada coincide', 'Nothing matches') : T('No hay publicaciones', 'No posts yet'), btn(T('Escribir una', 'Write one'), () => openNew(ui, view))));
}

async function results(ui, view) {
  box.replaceChildren(loading());
  let s; try { s = await api(`/api/posts/stats${state.platform ? `?platform=${state.platform}` : ''}`); } catch (error) { box.replaceChildren(empty(error.message, btn(T('Reintentar', 'Retry'), () => void results(ui, view)))); return; }
  if (!view.live() || state.view !== 'resultados') return;
  const best = s.best_hours, bars = (rows, label) => { const top = Math.max(1, ...rows.map((r) => r.avg_views)); return h('div.m-barras', rows.map((r) => h('div', h('span', label(r)), h('i', { style: `width:${Math.max(1, r.avg_views / top * 100)}%`, title: plural(r.posts, 'publicación', 'publicaciones', 'post', 'posts') }), h('span', num(r.avg_views))))); };
  if (!s.by_platform.length) { box.replaceChildren(empty(T('No hay resultados todavía', 'No results yet'), btn(T('Importar un CSV', 'Import a CSV'), () => void importer(ui, view)))); return; }
  box.replaceChildren(h('div.h-rueda', h('table.h-tabla', h('thead', h('tr', h('th', T('Red', 'Network')), h('th.h-num', T('Publicadas', 'Published')), Object.values(READ).map((x) => h('th.h-num', x)), h('th.h-num', T('Ingresos', 'Revenue')))),
    h('tbody', s.by_platform.map((p) => h('tr', h('td', p.label), h('td.h-num', T(`${p.published} de ${p.posts}`, `${p.published} of ${p.posts}`)), Object.keys(READ).map((k) => h('td.h-num', num(p[k]))), h('td.h-num', p.revenue.map((r) => money(r.amount, r.currency)).join(', ')))))),
    h('div.m-dos', best.sample ? [h('section', h('h3', T('Vistas por día', 'Views by weekday')), bars(best.by_weekday, (r) => DAYS[r.weekday])), h('section', h('h3', T('Vistas por hora', 'Views by hour')), bars(best.by_hour, (r) => `${pad(r.hour)}:00`))] : null,
      best.top_slots.length ? h('section', h('h3', T('Mejores franjas', 'Best slots')), best.top_slots.map((r) => h('div.h-fila', { style: 'cursor:default' }, h('span.h-crece', `${DAYS[r.weekday]} ${pad(r.hour)}:00`), h('small', T(`${num(r.avg_views)} vistas en ${r.posts}`, `${num(r.avg_views)} views over ${r.posts}`)))), best.note === 'few_posts' ? h('div.h-sub', T('Hay pocas publicaciones: úsalo solo como pista', 'Few posts so far: use it only as a hint')) : null) : null,
      s.top_posts.length ? h('section', h('h3', T('Las más vistas', 'Most viewed')), s.top_posts.map((p) => h('button.h-fila', { type: 'button', 'data-fila': p.id, onclick: () => { state.tab = 'resultados'; void openPost(ui, view, p.id); } }, h('span.h-crece', p.title || T(`Publicación ${p.id}`, `Post ${p.id}`)), h('small', num(p.views))))) : null)));
}

// ---- the editor
export async function openPost(ui, view, id, args = {}, quiet) {
  if (editor?.dirty() && editor.post?.id !== id && !(await leave())) return;
  let post;
  try { post = (await api(`/api/posts/${id}`)).post; }
  catch (error) { ui.inspect(ui.head(T('No está', 'Not here')), empty(error.code === 'not_found' ? T('Esta publicación ya no existe', 'This post no longer exists') : error.message)); ui.show(); return; }
  if (!view.live()) return;
  if (args.metrics) state.tab = 'resultados'; if (args.finding) state.tab = 'origen';
  state.id = id; if (!args.metrics) ui.mark(`post-${id}`); ui.title(name(post)); pick(box, id);
  editor = new Editor(ui, view, post, args); if (!quiet) ui.show();
}
const leave = () => sure(T('Hay cambios sin guardar', 'Unsaved changes'), T('Si sigues, se pierden.', 'They will be lost if you go on.'), T('Descartar', 'Discard'));
export async function openNew(ui, view, preset = {}) {
  if (editor?.dirty() && !(await leave())) return;
  state.id = null; state.tab = 'texto'; pick(box, ''); ui.mark('publicaciones/nueva');
  editor = new Editor(ui, view, null, {}, { platform: state.platform || 'instagram_reel', status: preset.scheduled_at ? 'scheduled' : 'draft', ...preset }); ui.show(); editor.focus('title');
}

/** What a second post keeps of the first: its content, not its dates, address or results. */
export const copyOf = ({ platform, title, caption, hashtags, media_ref, notes }) => ({ platform, title, caption, hashtags, media_ref, notes });
const EMPTY = { platform: 'instagram_reel', status: 'draft', title: '', caption: '', hashtags: [], media_ref: '', scheduled_at: '', published_at: '', url: '', notes: '' };
class Editor {
  constructor(ui, view, post, args = {}, preset = {}) {
    Object.assign(this, { ui, view, post, args });
    const p = { ...EMPTY, ...(post || preset) }; this.f = {};
    const make = (key, el) => (this.f[key] = el), local = (v) => (v ? (v.length > 10 ? v.slice(0, 16) : `${v}T00:00`) : '');
    make('platform', select('platform', state.meta.platforms.map((x) => [x.id, x.label]), p.platform)); make('status', select('status', state.meta.statuses.map((x) => [x, STATUS[x]]), p.status));
    make('title', input('title', p.title, { maxlength: 300 })); make('caption', area('caption', p.caption, { rows: 7 })); make('hashtags', input('hashtags', Array.isArray(p.hashtags) ? p.hashtags.map((t) => `#${t}`).join(' ') : p.hashtags));
    make('media_ref', input('media_ref', p.media_ref || '')); make('scheduled_at', input('scheduled_at', local(p.scheduled_at), { type: 'datetime-local' })); make('published_at', input('published_at', local(p.published_at), { type: 'datetime-local' }));
    make('url', input('url', p.url || '', { type: 'url', placeholder: 'https://' })); make('notes', area('notes', p.notes, { rows: 2 }));
    for (const key of ['title', 'caption', 'hashtags', 'scheduled_at', 'notes', 'url', 'platform', 'status']) this.f[key].dataset.proposalPath = key;
    this.base = post ? this.values() : JSON.parse(JSON.stringify({ ...this.values(), title: '', caption: '' }));
    this.body = h('div.h-rueda'); this.foot = h('div.m-pie');
    this.form = h('form', { style: 'display:contents', onsubmit: (e) => { e.preventDefault(); void this.save(); }, oninput: () => this.touch(), onkeydown: (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); void this.save(); } } });
    const more = iconBtn('more', T('Más', 'More'), () => menu(more, [
      { label: T('Escribir otra a partir de esta', 'Write another from this one'), run: () => void openNew(ui, view, copyOf(this.values())) },
      ['scheduled', 'published'].includes(post?.status) && { label: T('Guardar en la memoria', 'Save to the memory'), run: () => void this.share() }, copyRef(post?.ref), '-',
      { label: T('Archivar', 'Archive'), run: () => void this.save({ status: 'archived' }) },
      { label: T('Borrar', 'Delete'), danger: true, run: () => void this.remove() }]));
    ui.inspect(ui.head(post ? name(post) : T('Nueva publicación', 'New post'), post && more, iconBtn('x', T('Cerrar', 'Close'), () => void this.close(), { class: 'm-no-movil' })),
      post && tabs([['texto', T('Contenido', 'Content')], ['resultados', T('Resultados', 'Results')], ['origen', T('Origen', 'Source')]], state.tab, (id) => { state.tab = id; this.draw(); }), this.form);
    this.form.append(this.body, this.foot); this.draw();
  }
  values() { const v = Object.fromEntries(Object.entries(this.f).map(([k, el]) => [k, el.value])); v.scheduled_at ||= null; v.published_at ||= null; return v; }
  changed() { const now = this.values(); return Object.fromEntries(Object.entries(now).filter(([k, v]) => v !== this.base[k])); }
  dirty() { return this.form.isConnected && Object.keys(this.changed()).length > 0; }
  set(fields) { for (const [k, v] of Object.entries(fields)) this.f[k].value = v; this.touch(); }
  focus(key) { this.f[key].focus(); }
  touch() { this.count?.(); const on = this.dirty(); this.saver && (this.saver.disabled = !on); }
  draw() { this.saver = null; ({ texto: () => this.text(), resultados: () => this.numbers(), origen: () => this.origin() })[this.post ? state.tab : 'texto'](); }

  text() {
    const { f, post } = this, row = (label, el) => h('label.h-dato', h('span', label), el), tall = (label, el, extra) => h('label.m-alto', h('span', label), el, extra);
    const media = h('div'), showMedia = () => {
      const uri = f.media_ref.value.trim(); media.replaceChildren(); if (!uri) return;
      if (uri.startsWith('hoard://')) { media.append(h('div.m-red', h('hoard-preview', { uri })), h('div.m-bajo', ref(uri))); return; }
      if (post?.media_ref === uri) { const src = `/api/posts/${post.id}/media?v=${encodeURIComponent(post.updated_at)}`; const shot = /\.(mp4|webm|mov|m4v)$/i.test(uri) ? h('video', { src, controls: true, preload: 'metadata' }) : h('img', { src, alt: T('Medio de la publicación', 'Post media') }); shot.onerror = () => media.replaceChildren(h('div.h-sub', T('El archivo no está en este equipo', 'The file is not on this computer'))); media.append(h('div.m-red', shot)); }
    }; showMedia(); f.media_ref.onchange = showMedia;
    const file = h('input', { type: 'file', accept: 'image/*,video/*', hidden: true, onchange: async () => { const one = file.files[0]; if (!one) return; if (!post && !(await this.save())) return; try { await upload(`/api/posts/${(post || editor.post).id}/upload`, one); await refresh(this.ui, this.view); await openPost(this.ui, this.view, (post || editor.post).id, {}, true); } catch (error) { fail(error); } } });
    const c1 = h('span'), c2 = h('span'), c3 = h('span');
    this.count = () => {
      const m = net(f.platform.value), tags = f.hashtags.value.split(/[\s,;]+/).map((t) => t.replace(/^#+/, '')).filter(Boolean), length = f.caption.value.length + (tags.length ? 2 + tags.map((t) => `#${t}`).join(' ').length : 0);
      for (const [el, n, max, text] of [[c1, f.title.value.length, m.title_limit, ''], [c2, length, m.caption_limit, T('con etiquetas', 'with hashtags')], [c3, tags.length, m.hashtag_limit, '']]) { el.textContent = max ? T(`${num(n)} de ${num(max)} ${text}`, `${num(n)} of ${num(max)} ${text}`) : ''; el.className = max && n > max ? 'pasa' : ''; }
    }; this.count();
    const ideas = h('div');
    const suggest = btn(T('Proponer textos', 'Suggest texts'), async (e) => { const v = this.values(); const got = await busy(e.currentTarget, () => api('/api/posts/caption', post ? { post_id: post.id, platform: v.platform, title: v.title, notes: v.notes } : { title: v.title, platform: v.platform })); if (!got) return;
      ideas.replaceChildren(...got.suggestions.map((text) => h('button.m-post', { type: 'button', style: 'display:block;white-space:normal', onclick: () => { this.set({ caption: text }); ideas.replaceChildren(); } }, text)), got.note ? h('div.h-sub', got.note) : ''); }, { class: 'h-btn-s h-btn-0' });
    const related = post?.title && ['scheduled', 'published'].includes(post.status) ? h('div.m-sec', h('hoard-related', { uri: post.ref })) : null;
    this.body.replaceChildren(...[post ? h('hoard-proposal', { uri: post.ref }) : null, h('div.m-form', media, h('div.m-fila-acc', { style: 'margin:0' }, btn(f.media_ref.value ? T('Cambiar archivo', 'Change file') : T('Poner foto o vídeo', 'Add photo or video'), () => file.click(), { class: 'h-btn-s' }), post && /\.(png|jpe?g|webp)$/i.test(post.media_ref || '') ? null : null, file),
      row(T('Red', 'Network'), f.platform), row(T('Estado', 'Status'), f.status), row(T('Sale', 'Goes out'), f.scheduled_at), tall(T('Título', 'Title'), f.title), h('div.m-cont', c1), tall(T('Texto', 'Text'), f.caption), h('div.m-cont', c2, suggest), ideas, tall(T('Etiquetas', 'Hashtags'), f.hashtags), h('div.m-cont', c3),
      row(T('Enlace', 'Link'), f.url), row(T('Publicada', 'Published'), f.published_at), row(T('Medio', 'Media'), f.media_ref), tall(T('Notas', 'Notes'), f.notes)), related].filter(Boolean));
    this.saver = h('button.h-btn.h-btn-1', { type: 'submit' }, post ? T('Guardar', 'Save') : T('Crear', 'Create'));
    this.foot.replaceChildren(...[post && btn(T('Copiar texto', 'Copy text'), () => { const v = this.values(); void copy([v.caption, v.hashtags].filter(Boolean).join('\n\n'), T('Texto copiado', 'Text copied')); }), post && post.status !== 'published' ? btn(T('Ya está publicada', 'Mark as published'), () => void this.publish()) : null, h('span.m-sep'), this.saver].filter(Boolean));
    this.touch(); if (post) customElements.whenDefined('hoard-proposal').then(() => window.hoardProposals?.watch?.(this.body, { uri: post.ref }));
  }
  async save(extra = {}) {
    const fields = this.post ? { post_id: this.post.id, ...this.changed(), ...extra } : { ...this.values(), ...extra };
    const got = await busy(this.saver, () => api('/api/posts', fields)); if (!got) return false;
    this.base = this.values(); this.post = got.post; state.id = got.post.id;
    await refresh(this.ui, this.view); await openPost(this.ui, this.view, got.post.id, {}, true); this.ui.refreshCounts(); return true;
  }
  async publish() {
    const now = new Date(), link = input('url', this.f.url.value, { type: 'url', placeholder: 'https://', 'aria-label': T('Enlace de la publicación', 'Post link') });
    const got = await ask({ title: T('Enlace de lo publicado', 'Link to what went out'), body: link, action: T('Marcar como publicada', 'Mark as published'), submit: (d) => ({ url: d.get('url') }) });
    if (got) await this.save({ status: 'published', url: got.url, published_at: this.f.published_at.value || `${dayKey(now)}T${pad(now.getHours())}:${pad(now.getMinutes())}` });
  }
  async remove() {
    if (!(await sure(T('Borrar la publicación', 'Delete the post'), T('Se borra con sus resultados y no se puede deshacer.', 'It goes with its results and cannot be undone.'), T('Borrar', 'Delete')))) return;
    try { await api('/api/posts/delete', { post_id: this.post.id }); this.base = this.values(); await this.close(); await refresh(this.ui, this.view); this.ui.refreshCounts(); } catch (error) { fail(error); }
  }
  async close() { if (this.dirty() && !(await leave())) return; this.ui.inspect(null); state.id = null; editor = null; pick(box, ''); this.ui.mark(`publicaciones/${state.view}`); }
  async share() {
    try { await api('/api/posts/share-card', { post_id: this.post.id }); toast(T('Guardada en la memoria', 'Saved to the memory')); }
    catch (error) { toast(error.data?.queued ? T('La memoria está parada: se guarda en cuanto vuelva', 'The memory is stopped: it is saved when it is back') : error.message); }
  }

  // ---- results of one post
  numbers() {
    const rows = this.post.metrics, last = rows.at(-1), line = h('div');
    const which = select('metric', Object.entries(READ), 'views', { 'aria-label': T('Dato', 'Figure'), onchange: () => graph() });
    const graph = () => { const pts = rows.filter((r) => r[which.value] != null).map((r) => ({ t: new Date(r.ts).getTime(), v: r[which.value], label: day(r.ts) })); line.replaceChildren(pts.length > 1 ? chart(pts, { label: READ[which.value] }) : h('div.h-sub', T('Hacen falta dos lecturas para dibujar la línea', 'Two readings are needed to draw the line'))); };
    const fields = [...Object.entries(READ), ['revenue', T('Ingresos', 'Revenue')], ['currency', T('Moneda', 'Currency')]].map(([k, label]) => h('label.h-dato', h('span', label), input(k, k === 'currency' ? last?.currency || 'EUR' : '', { inputmode: k === 'currency' ? 'text' : 'decimal' })));
    const add = h('div.m-form', { style: 'padding:0' }, fields, btn(T('Añadir lectura', 'Add reading'), async (e) => {
      const body = { post_id: this.post.id }; for (const el of add.querySelectorAll('input')) if (el.value.trim()) body[el.name] = el.value.trim(); if (!body.revenue) delete body.currency;
      const got = await busy(e.currentTarget, () => api('/api/posts/metrics', body)); if (got) { await openPost(this.ui, this.view, this.post.id, {}, true); await refresh(this.ui, this.view); } }));
    this.compare ||= h('div'); if (rows.length) graph();
    this.body.replaceChildren(rows.length ? h('div.m-sec', h('h3', T('Evolución', 'Trend'), h('span', which)), line) : h('div.m-sec', h('div.h-sub', T('Sin lecturas todavía', 'No readings yet'))), rows.length ? h('div.m-sec', h('h3', T('Comparar dos momentos', 'Compare two moments')), this.compare) : null, h('div.m-sec', h('h3', T('Nueva lectura', 'New reading')), add),
      rows.length ? h('div.h-rueda-x', { style: 'overflow-x:auto' }, h('table.h-tabla', h('thead', h('tr', h('th', T('Lectura', 'Reading')), Object.values(READ).map((x) => h('th.h-num', x)), h('th.h-num', T('Ingresos', 'Revenue')))), h('tbody', rows.slice().reverse().map((r) => h('tr', h('td', when(r.ts)), Object.keys(READ).map((k) => h('td.h-num', r[k] == null ? '' : num(r[k]))), h('td.h-num', r.revenue == null ? '' : money(r.revenue, r.currency || 'EUR'))))))) : null);
    this.foot.replaceChildren(btn(T('Importar CSV', 'Import CSV'), () => void importer(this.ui, this.view)));
    if (rows.length && !this.compare.childElementCount) this.drawCompare(this.args.from && this.args.to ? { from: new Date(this.args.from * 1000), to: new Date(this.args.to * 1000) } : { from: new Date(rows[0].ts), to: new Date(last.ts) });
  }
  drawCompare(span) {
    const local = (d) => `${dayKey(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`, out = h('div');
    const from = input('from', local(span.from), { type: 'datetime-local', step: 1 }), to = input('to', local(span.to), { type: 'datetime-local', step: 1 });
    const run = async (exact) => {
      const a = exact ? span.from : new Date(from.value), b = exact ? span.to : new Date(to.value); if (!(a <= b)) { out.replaceChildren(h('div.h-error', T('La segunda fecha va después de la primera', 'The second date comes after the first'))); return; }
      out.replaceChildren(h('span.h-carga', T('Comparando', 'Comparing')));
      let d; try { d = await api('/api/posts/metrics/compare', { post_id: this.post.id, from_ts: a.toISOString(), to_ts: b.toISOString() }); } catch (error) { out.replaceChildren(h('div.h-error', error.message)); return; }
      const rows = [...Object.entries(READ), ['revenue', T('Ingresos', 'Revenue')]].map(([k, label]) => { const v = k === 'revenue' ? d.revenue : d.metrics[k], f = (n, c) => (n == null ? '' : k === 'revenue' ? money(n, c) : num(n)); if (v.before == null && v.after == null) return null;
        return h('tr', h('td', label), h('td.h-num', f(v.before, v.before_currency)), h('td.h-num', f(v.after, v.after_currency)), h('td.h-num', v.delta == null ? (v.reason === 'currency_mismatch' ? T('otra moneda', 'other currency') : '') : `${v.delta > 0 ? '+' : ''}${f(v.delta, v.currency)}`), h('td.h-num.flojo', v.percent_change == null ? '' : `${v.percent_change > 0 ? '+' : ''}${num(v.percent_change, 1)} %`)); });
      const piece = (r, c) => (r ? h('span', when(r.ts), c ? [' ', ref(c.creative.uri, T('versión ', 'version ') + c.creative.revision, c.creative.locator)] : '') : T('Sin lectura anterior', 'No earlier reading'));
      const both = d.before_snapshot && d.after_snapshot;
      out.replaceChildren(facts([[T('Primera', 'First'), piece(d.before_snapshot, d.before_creative)], [T('Segunda', 'Second'), piece(d.after_snapshot, d.after_creative)]]), h('table.h-tabla', h('tbody', rows)), both && d.before_snapshot.id === d.after_snapshot.id ? h('div.h-sub', T('Las dos fechas caen en la misma lectura', 'Both dates fall on the same reading')) : '',
        h('div.m-fila-acc', btn(T('Copiar dirección', 'Copy address'), () => copy(d.comparison_uri, T('Dirección copiada', 'Address copied')), { class: 'h-btn-s' }), both ? btn(T('Mandar a analizar', 'Send for analysis'), () => void this.send({ readings: { first_id: d.before_snapshot.id, last_id: d.after_snapshot.id }, text: `${when(d.before_snapshot.ts)} – ${when(d.after_snapshot.ts)}` }), { class: 'h-btn-s' }) : null));
    };
    this.compare.replaceChildren(h('div.m-form', { style: 'padding:0 0 8px' }, h('label.h-dato', h('span', T('Desde', 'From')), from), h('label.h-dato', h('span', T('Hasta', 'To')), to), btn(T('Comparar', 'Compare'), () => void run(), {})), out); void run(true);
  }

  // ---- where it comes from: the piece, its versions, findings and what was sent for analysis
  async origin() {
    this.foot.replaceChildren(btn(T('Vincular versión', 'Link a version'), () => void this.revision()), btn(T('Mandar a analizar', 'Send for analysis'), () => void this.send({})));
    this.body.replaceChildren(loading());
    let c; try { c = await api(`/api/posts/campaign?id=${this.post.id}`); } catch (error) { this.body.replaceChildren(empty(error.message, btn(T('Reintentar', 'Retry'), () => void this.origin()))); return; }
    if (state.tab !== 'origen') return; this.campaign = c;
    const link = (r, text) => r && ref(r.uri, text, r.locator), sec = (title, rows) => rows.length ? h('div.m-sec', h('h3', title), h('ul.m-hist', rows)) : null, first = [this.post.origin_ref && ref(this.post.origin_ref), c.source && link(c.source.origin, T('Entrega de la campaña', 'Campaign delivery')), this.post.media_ref?.startsWith('hoard://') && ref(this.post.media_ref)].filter(Boolean);
    const seen = [first.length ? h('div.m-sec', h('h3', T('Sale de', 'Comes from')), h('div.m-origen', first.map((x) => h('div', x)))) : null,
      sec(T('Versiones de la pieza', 'Versions of the piece'), c.revisions.map((r) => h('li', h('time', when(r.effective_at)), h('span', link(r.creative, T(`Versión ${r.creative.revision}`, `Version ${r.creative.revision}`)), r.asset ? [', ', link(r.asset.file, T('archivo', 'file'))] : '')))),
      sec(T('Hallazgos', 'Findings'), c.findings.map((r) => h('li', { 'data-finding': r.id, class: r.id === this.args.finding ? 'h-elegido' : '' }, h('time', `${day(r.period.from)} – ${day(r.period.until)}`), h('span', link(r.chart, T('Gráfica', 'Chart')), ', ', link(r.figure.file, T('figura', 'figure')), ', ', link(r.rows, T(`filas de la versión ${r.rows.revision}`, `rows of version ${r.rows.revision}`)))))),
      sec(T('Mandado a analizar', 'Sent for analysis'), c.datasets.map((r) => h('li', r.coverage ? h('time', `${plural(r.coverage.row_count, 'lectura', 'lecturas', 'reading', 'readings')}, ${day(r.coverage.from)} – ${day(r.coverage.to)}`) : null, h('span', r.status === 'done' ? link(r.result, T('Conjunto de datos', 'Dataset')) : btn(T('Comprobar entrega', 'Check delivery'), async (e) => { const got = await busy(e.currentTarget, () => api('/api/posts/campaign/check-delivery', { post_id: this.post.id, request_id: r.request_id })); if (got?.status === 'done') void this.origin(); else if (got) toast(T('Todavía no lo confirma', 'Not confirmed yet')); }, { class: 'h-btn-s' }), r.table ? [' ', link(r.table.file, T('tabla', 'table'))] : ''))))].filter(Boolean);
    this.body.replaceChildren(...(seen.length ? seen : [empty(T('Escrita aquí, sin pieza vinculada', 'Written here, with no linked piece'))]));
    this.body.querySelector('.h-elegido')?.scrollIntoView({ block: 'center' });
  }
  async revision() {
    const row = (label, el) => h('label.h-dato', h('span', label), el);
    const got = await ask({ title: T('Vincular la versión de la pieza', 'Link the version of the piece'), action: T('Vincular', 'Link'), body: h('div.m-form', { style: 'padding:0' }, row(T('Dirección', 'Address'), input('uri', '', { required: true, placeholder: 'hoard://' })), row(T('Versión', 'Version'), input('revision', '', { required: true })), row(T('Parte', 'Part'), input('locator', '')), row(T('Desde', 'From'), input('effective_at', '', { type: 'datetime-local', required: true }))),
      submit: (d) => api('/api/posts/campaign/revision', { post_id: this.post.id, effective_at: new Date(d.get('effective_at')).toISOString(), creative: { uri: d.get('uri').trim(), revision: d.get('revision').trim(), ...(d.get('locator').trim() ? { locator: d.get('locator').trim() } : {}) } }) });
    if (got) void this.origin();
  }
  async send(part) {
    let options; try { options = (await api('/api/posts/campaign/projects')).projects; } catch (error) { fail(error); return; }
    if (!options.length) { toast(T('No hay ningún proyecto donde mandarlo', 'There is no project to send it to')); return; }
    const got = await ask({ title: T('Mandar las lecturas a analizar', 'Send the readings for analysis'), action: T('Mandar', 'Send'), body: [h('label.h-dato', h('span', T('Proyecto', 'Project')), select('project', options.map((o, i) => [String(i), o.name || o.ref.uri.split('/').at(-1)]), '0')), h('label.h-dato', h('span', T('Lecturas', 'Readings')), h('span', part.text || T('Todas', 'All')))],
      submit: async (d) => { const o = options[Number(d.get('project'))], r = await api('/api/posts/campaign/send', { post_id: this.post.id, project: o.ref, scope: o.scope, ...(part.readings ? { readings: part.readings } : {}) });
        if (!['done', 'pending'].includes(r.status)) throw new Error({ missing_project: T('Elige un proyecto', 'Choose a project'), no_readings: T('Añade antes alguna lectura', 'Add a reading first'), missing_readings: T('Alguna lectura ya no está', 'A reading is no longer there'), analysis_unavailable: T('La app de análisis no contesta. Reintenta.', 'The analysis app is not answering. Retry.') }[r.code || r.status] || T('No se ha podido mandar. Reintenta.', 'It could not be sent. Retry.')); return r; } });
    if (got) { toast(got.status === 'done' ? T('Conjunto de datos creado', 'Dataset created') : T('Entrega guardada, falta que la confirmen', 'Delivery saved, waiting for confirmation')); state.tab = 'origen'; await openPost(this.ui, this.view, this.post.id, {}, true); }
  }
}

// ---- bringing and taking
async function ics() {
  try { const r = await fetch(`/api/posts/calendar.ics?${new URLSearchParams({ ...range, platform: state.platform, q: state.q })}`); if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || T('No se ha podido descargar', 'It could not be downloaded'));
    download('mercator-programadas.ics', await r.blob()); toast(plural(Number(r.headers.get('X-Mercator-Events')), 'publicación en el archivo', 'publicaciones en el archivo', 'post in the file', 'posts in the file')); } catch (error) { fail(error); }
}
async function importer(ui, view) {
  const COLS = { external_id: T('Identificador', 'Identifier'), title: T('Título', 'Title'), caption: T('Texto', 'Text'), published_at: T('Publicada', 'Published'), url: T('Enlace', 'Link'), ...READ, revenue: T('Ingresos', 'Revenue'), currency: T('Moneda', 'Currency') };
  let csv = '', p = null; const map = h('div.m-form', { style: 'padding:8px 0 0' }), note = h('div.h-sub');
  const platform = select('platform', state.meta.platforms.map((x) => [x.id, x.label]), state.platform || 'youtube');
  const read = async (first) => { try { p = await api('/api/posts/import/preview', { csv, platform: platform.value }); if (first && p.preset !== 'generic' && p.platform) platform.value = p.platform; note.textContent = plural(p.rows, 'fila', 'filas', 'row', 'rows'); map.replaceChildren(...Object.entries(COLS).map(([k, label]) => h('label.h-dato', h('span', label), select(k, [['', T('No usar', 'Do not use')], ...p.header.map((c) => [c, c])], p.mapping[k] || '')))); } catch (error) { p = null; map.replaceChildren(h('div.h-error', error.message)); } };
  const file = input('file', '', { type: 'file', accept: '.csv,text/csv', onchange: async () => { const f = file.files[0]; if (!f) return; if (f.size > 4e6) { note.textContent = T('El archivo pasa de 4 MB', 'The file is over 4 MB'); return; } csv = await f.text(); await read(true); } });
  platform.onchange = () => csv && void read();
  const got = await ask({ title: T('Importar resultados', 'Import results'), wide: true, action: T('Importar', 'Import'), body: [file, h('label.h-dato', h('span', T('Red', 'Network')), platform), note, map], submit: (d) => { if (!p) throw new Error(T('Elige un archivo CSV', 'Choose a CSV file')); const mapping = Object.fromEntries(Object.keys(COLS).filter((k) => d.get(k)).map((k) => [k, d.get(k)])); if (p.mapping.currency_default && !mapping.currency) mapping.currency_default = p.mapping.currency_default; return api('/api/posts/import', { csv, platform: platform.value, mapping }); } });
  if (got) { toast([T(`${got.created} nuevas`, `${got.created} new`), T(`${got.updated} al día`, `${got.updated} updated`), T(`${got.snapshots} lecturas`, `${got.snapshots} readings`), got.skipped.length && T(`${got.skipped.length} filas sin usar`, `${got.skipped.length} rows skipped`)].filter(Boolean).join(', ')); await refresh(ui, view); }
}
async function fromMedia(ui, view) {
  const list = h('div.m-elige'), q = input('q', '', { type: 'search', placeholder: T('Buscar una imagen, un vídeo o un texto', 'Search an image, a video or a text'), 'aria-label': T('Buscar material', 'Search material') }), uri = input('media_ref', '', { placeholder: 'hoard://', 'aria-label': T('Dirección', 'Address') }), platform = select('platform', state.meta.platforms.map((x) => [x.id, x.label]), 'instagram_reel');
  const search = later(async () => { const text = q.value.trim(); if (!text) { list.replaceChildren(); return; } try { const { items } = await api(`/api/posts/media-sources?${new URLSearchParams({ q: text })}`); if (q.value.trim() !== text) return; list.replaceChildren(...(items.length ? items.map((x) => h('button.h-fila', { type: 'button', 'aria-pressed': 'false', onclick: (e) => { uri.value = x.uri; uri.dataset.title = (x.title || '').slice(0, 300); for (const b of list.children) b.setAttribute('aria-pressed', String(b === e.currentTarget)); } }, h('hoard-preview', { uri: x.uri, small: true, style: 'width:40px;height:28px' }), h('span.h-crece', x.title || x.uri))) : [h('div.h-sub', T('Nada coincide', 'Nothing matches'))])); } catch (error) { list.replaceChildren(h('div.h-error', error.message)); } }, 300);
  q.addEventListener('input', search);
  const got = await ask({ title: T('Publicar un material', 'Post a material'), wide: true, action: T('Crear publicación', 'Create post'), body: [q, list, h('label.h-dato', h('span', T('Dirección', 'Address')), uri), h('label.h-dato', h('span', T('Red', 'Network')), platform)], submit: () => { if (!uri.value.trim()) throw new Error(T('Elige un material', 'Choose a material')); return api('/api/posts/from-media', { media_ref: uri.value.trim(), platform: platform.value, ...(uri.dataset.title ? { title: uri.dataset.title } : {}) }); } });
  if (got) { await refresh(ui, view); await openPost(ui, view, got.post.id); if (!got.created) toast(T('Ya había una publicación con ese material', 'There was already a post with that material')); }
}

export const actions = (ui, target) => [
  { id: 'published', title: { es: 'Marcar como publicada', en: 'Mark as published' }, icon: 'check', run: async () => { ui.go(`post-${target.id}`); await new Promise((r) => setTimeout(r, 500)); void editor?.publish(); } },
  { id: 'copy-text', title: { es: 'Copiar el texto', en: 'Copy the text' }, icon: 'copy', run: async () => { try { const { post } = await api(`/api/posts/${target.id}`); await copy([post.caption, post.hashtags.map((t) => `#${t}`).join(' ')].filter(Boolean).join('\n\n'), T('Texto copiado', 'Text copied')); } catch (error) { fail(error); } } },
];
export async function context() {
  const e = editor?.form.isConnected ? editor : null;
  return { active_objects: e?.post ? [{ kind: 'post', object_id: String(e.post.id), title: e.post.title }] : [], view: { section: state.view, platform: state.platform, query: state.q, editor: e ? { kind: 'publication', object_id: e.post?.id ?? null, dirty: e.dirty(), fields: e.post ? e.changed() : e.values() } : null } };
}
