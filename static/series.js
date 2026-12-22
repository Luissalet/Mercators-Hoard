// A series: the pieces of a folder prepared in one go with the same look. Each has its launch, with everything proposed on it.
import { T, api, arrows, ask, btn, busy, day, empty, facts, fail, field, h, icon, iconBtn, input, later, loading, menu, money, num, pick, plural, select, thing, toast } from './ui.js';

const STEP = { check: T('Comprobando', 'Checking'), photos: T('Fotos', 'Photos'), video: T('Vídeo', 'Video'), files: T('Archivos', 'Files'), listing: T('Ficha', 'Listing') };
const PRINTS = { ready: T('Se imprime bien', 'Prints well'), care: T('Con cuidado', 'With care'), no: T('No se imprime', 'Does not print') };
const STATE = { running: T('en marcha', 'under way'), waiting: T('esperando a Vulcan', 'waiting for Vulcan'), stopped: T('parada', 'stopped'), done: T('terminada', 'finished') };
export const lasts = (seconds) => { const m = Math.max(1, Math.round(seconds / 60)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
export const step = (text) => { const [, name, at, of] = String(text || '').match(/^(\w+)(?: (\d+)\/(\d+))?$/) || []; return name ? `${STEP[name] || name}${of ? T(`, ${at} de ${of}`, `, ${at} of ${of}`) : ''}` : T('Empezando', 'Starting'); };
const saved = () => { try { return JSON.parse(localStorage.getItem('mercator-serie')) || {}; } catch { return {}; } };

// ---- what to prepare and how it has to look
/** `given` = {ids, names} for models of Vulcan, {launch_ids, names} for launches with their file; nothing for a folder. */
export async function prepare(ui, given = {}) {
  let looks;
  try { looks = await api('/api/launches/looks'); } catch (error) { return void fail(error); }
  const last = saved(), named = (rows) => rows.map((r) => [r.id, T(r.es, r.en)]), of = (rows, id) => (rows.some((r) => r.id === id) ? id : rows[0].id);
  const folder = input('folder', last.folder, { placeholder: 'C:\\Piezas', spellcheck: 'false', oninput: () => scan() });
  const group = select('group', [['auto', T('Una pieza por archivo y por carpeta', 'One piece per file and per folder')], ['files', T('Una pieza por archivo', 'One piece per file')]], last.group || 'auto', { onchange: () => void scan.now() });
  const found = h('div.m-hay', { 'aria-live': 'polite' });
  const scan = later(async () => {
    const where = folder.value.trim(), mark = scan.mark = {};
    if (!where) return void found.replaceChildren();
    try {
      const { products } = await api(`/api/launches/scan?folder=${encodeURIComponent(where)}&group=${group.value}`);
      if (scan.mark === mark) found.replaceChildren(h('b', plural(products.length, 'pieza', 'piezas', 'piece', 'pieces')), ...products.map((p) => h('div', h('span', p.name), p.files.length > 1 ? h('small', plural(p.files.length, 'parte', 'partes', 'part', 'parts')) : null)));
    } catch (error) { if (scan.mark === mark) found.replaceChildren(h('span.m-peligro', error.message)); }
  }, 350);
  const swatch = h('i.m-mues'), paint = () => { swatch.style.background = looks.colors.find((c) => c.id === color.value)?.hex; };
  const color = select('color', named(looks.colors), of(looks.colors, last.color), { onchange: () => paint() }); paint();
  const licence = select('licence', named(looks.licences), of(looks.licences, last.licence || 'personal'), { onchange: () => says() });
  const about = h('div.h-sub'), says = () => { const l = looks.licences.find((x) => x.id === licence.value); about.textContent = T(l.says.es, l.says.en); }; says();
  if (given.names) found.replaceChildren(...given.names.map((name) => h('div', h('span', name)))); else void scan.now();
  const got = await ask({ title: given.names ? T('Fotos y ficha', 'Photos and listing') : T('Preparar una carpeta', 'Prepare a folder'), wide: true, body: h('div.m-form.m-prepara',
    given.names ? found : [field(T('Carpeta', 'Folder'), folder), field(T('Se reparte en', 'Split into'), group), found],
    field(T('Fondo', 'Set'), select('style', named(looks.styles), of(looks.styles, last.style))), h('div.m-color', field(T('Color', 'Colour'), color), swatch),
    field(T('Vídeo girando', 'Turning video'), select('video', [['5', '5 s'], ['10', '10 s'], ['0', T('Sin vídeo', 'No video')]], last.video || '5')),
    field(T('Hace las fotos', 'Photos made by'), select('device', [['gpu', T('La tarjeta gráfica', 'The graphics card')], ['cpu', T('El procesador', 'The processor')]], last.device || 'gpu')),
    field(T('Licencia', 'Licence'), licence), about,
    field(T('Precio', 'Price'), input('price', '', { inputmode: 'decimal', placeholder: T('El que salga de cada pieza', 'Worked out for each piece') })),
    h('label.m-si', h('input.h-cas', { type: 'checkbox', name: 'model', checked: last.model !== false }), T('Redactar los textos con el modelo local', 'Word the texts with the local model'))),
    action: T('Preparar', 'Prepare'), submit: (data) => {
      const chosen = Object.fromEntries(['folder', 'group', 'style', 'color', 'video', 'device', 'licence'].map((k) => [k, data.get(k) ?? last[k]])), price = data.get('price').trim().replace(',', '.');
      if (!given.names && !chosen.folder.trim()) throw new Error(T('Escribe la carpeta de las piezas', 'Write the folder of the pieces'));
      localStorage.setItem('mercator-serie', JSON.stringify({ ...chosen, model: data.has('model') }));
      const { names, ...what } = given;
      return api('/api/launches/prepare', { ...(names ? what : { folder: chosen.folder, group: chosen.group }), look: { style: chosen.style, colors: [chosen.color] }, video_seconds: Number(chosen.video), device: chosen.device, licence: chosen.licence, model: data.has('model'), ...(price ? { price } : {}) });
    } });
  if (got) { ui.go(`serie-${got.id}`); ui.refreshCounts(); }
}

// ---- the series there are
const going = (s) => ['running', 'waiting'].includes(s.state);
export const all = () => api('/api/launches/series').then((got) => got.series).catch(() => []);
export function running(ui, series) {
  return series.filter(going).map((s) => h('div.h-aviso', h('span.h-crece', T(`Preparando «${s.title}», ${s.done || 0} de ${s.total}`, `Preparing “${s.title}”, ${s.done || 0} of ${s.total}`) + (s.left_s ? T(`, quedan ${lasts(s.left_s)}`, `, ${lasts(s.left_s)} left`) : '')), btn(T('Ver', 'See'), () => ui.go(`serie-${s.id}`), { class: 'h-btn-0 h-btn-s' })));
}
export function shelf(ui, series) {
  if (!series.length) return empty(T('Ninguna carpeta preparada', 'No folder prepared'), btn(T('Preparar una carpeta', 'Prepare a folder'), () => void prepare(ui)));
  return arrows(h('table.h-tabla', h('thead', h('tr', h('th', T('Serie', 'Series')), h('th.h-num', T('Piezas', 'Pieces')), h('th', T('Estado', 'State')), h('th.m-ancha', T('Empezada', 'Started')))), h('tbody', series.map((s) => h('tr', { tabindex: 0, onclick: () => ui.go(`serie-${s.id}`), onkeydown: (event) => { if (event.key === 'Enter') ui.go(`serie-${s.id}`); } },
    h('td', h('b', s.title)), h('td.h-num', s.done === s.total ? num(s.total) : T(`${s.done || 0} de ${s.total}`, `${s.done || 0} of ${s.total}`)), h('td.flojo', s.failed && !going(s) ? plural(s.failed, 'ha fallado', 'han fallado', 'failed', 'failed') : STATE[s.state] || s.state), h('td.flojo.m-ancha', day(s.created_at)))))));
}

// ---- one series
export async function render(ui, view) {
  ui.main.replaceChildren(loading());
  const data = await api(`/api/launches/series/${view.args.series}`);
  if (view.live()) view.series = new Series(ui, view, data);
}

class Series {
  constructor(ui, view, data) {
    Object.assign(this, { ui, view, id: data.id, rows: new Map(), at: null, shot: 0, seen: '' });
    ui.title(data.title);
    this.tools = h('div.h-herr.m-dobla'); this.notes = h('div.m-notas'); this.body = h('tbody');
    ui.main.replaceChildren(this.tools, this.notes, h('div.h-rueda', arrows(h('table.h-tabla.m-serie', h('thead', h('tr', h('th', T('Pieza', 'Piece')), h('th.m-ancha', T('Impresión', 'Print')), h('th.h-num.m-ancha', T('Material', 'Material')), h('th.h-num.m-ancha', T('Tiempo', 'Time')), h('th.h-num', T('Precio', 'Price')), h('th', T('Estado', 'State')))), this.body))));
    view.status = () => this.status();
    this.draw(data); this.follow();
  }
  follow() {
    clearTimeout(this.timer);
    if (going(this.data)) this.timer = setTimeout(async () => { if (!this.view.live()) return; try { this.draw(await api(`/api/launches/series/${this.id}`)); } catch { /* the next look says it */ } this.follow(); }, 3000);
  }
  status() {
    const d = this.data, grams = d.items.reduce((n, i) => n + (i.grams || 0), 0), seconds = d.items.reduce((n, i) => n + (i.seconds || 0), 0);
    this.ui.status(plural(d.total, 'pieza', 'piezas', 'piece', 'pieces'), grams ? T(`${num(grams)} g y ${lasts(seconds)} de impresión en total`, `${num(grams)} g and ${lasts(seconds)} of printing in all`) : null, STATE[d.state]);
  }
  draw(data) {
    if (!this.view.live()) return;
    this.data = data;
    const c = data.count, on = going(data), pending = data.items.reduce((n, i) => n + (i.waiting || 0), 0), kept = data.items.some((i) => i.state === 'done' && !i.waiting);
    const keep = pending ? btn(T('Conservar todo', 'Keep all'), (event) => void this.keep(event.currentTarget), { class: 'h-btn-1' }) : null;
    const zip = kept ? h(`a.h-btn${pending || on ? '' : '.h-btn-1'}`, { href: `/api/launches/series/${this.id}/package`, download: '' }, T('Preparar ZIP', 'Prepare ZIP')) : null;
    const more = pending ? iconBtn('more', T('Más', 'More'), () => menu(more, [['photos', T('Conservar solo las fotos', 'Keep the photos only')], ['texts', T('Conservar solo los textos', 'Keep the texts only')], ['price', T('Conservar solo los precios', 'Keep the prices only')], ['files', T('Conservar solo los archivos', 'Keep the files only')]].map(([what, label]) => ({ label, run: () => void this.keep(null, what) })))) : null;
    this.tools.replaceChildren(...[iconBtn('left', T('Volver a los lanzamientos', 'Back to launches'), () => this.ui.go('lanzamientos')), h('b', data.title),
      on ? [h('div.h-prog.m-avance', { style: `--v:${c.done / Math.max(1, data.total)}`, role: 'progressbar', 'aria-valuenow': String(c.done), 'aria-valuemax': String(data.total), 'aria-label': T('Piezas preparadas', 'Pieces prepared') }), h('span.h-sub.m-ancha', T(`${c.done} de ${data.total}`, `${c.done} of ${data.total}`) + (data.left_s ? T(`, quedan ${lasts(data.left_s)}`, `, ${lasts(data.left_s)} left`) : ''))] : null, h('span.h-crece'),
      on ? btn(T('Parar', 'Stop'), (event) => void this.tell('stop', event.currentTarget)) : c.failed || c.waiting || c.running ? btn(c.failed && !c.waiting && !c.running ? T('Repetir las que fallaron', 'Try the failed ones again') : T('Seguir', 'Go on'), (event) => void this.tell('resume', event.currentTarget)) : null, zip, keep, more].flat().filter(Boolean));
    this.notes.replaceChildren(...[data.message ? { es: data.message, en: data.message, items: [] } : null, ...data.stands_out].filter(Boolean).map((x) => h('div.h-aviso', h('span.h-crece', T(x.es, x.en)), x.items.length ? btn(T('Ver', 'See'), () => { this.choose(x.items[0], true); this.rows.get(x.items[0])?.el.scrollIntoView({ block: 'nearest' }); }, { class: 'h-btn-0 h-btn-s' }) : null)));
    for (const item of data.items) {
      const now = JSON.stringify(item), old = this.rows.get(item.n);
      if (old?.now === now) continue;
      const el = this.row(item), held = old && document.activeElement === old.el;
      if (old) old.el.replaceWith(el); else this.body.append(el);
      if (held) el.focus({ preventScroll: true });
      this.rows.set(item.n, { now, el });
    }
    this.status();
    this.at ??= data.items.find((i) => i.launch_id)?.n ?? null;
    if (this.item) { pick(this.body, this.at); this.panel(); }
  }
  get item() { return this.data.items.find((i) => i.n === this.at); }
  row(i) {
    const state = i.state === 'failed' ? h('span.h-ins.h-ins-x', { title: i.message }, T('No ha salido', 'Failed')) : i.state === 'running' ? step(i.step) : i.state === 'waiting' ? T('En espera', 'Waiting')
      : i.waiting ? h('span.h-ins.h-ins-on', T(`${i.waiting} por decidir`, `${i.waiting} to decide`)) : h('span.h-ins.h-ins-ok', T('Conservada', 'Kept'));
    const name = i.proposed || i.title || i.name;
    return h('tr', { 'data-fila': String(i.n), tabindex: 0, 'aria-selected': 'false', ...(i.ref ? thing(i.ref, 'product', name) : {}), onclick: () => this.choose(i.n, true), ondblclick: () => this.open(i), onkeydown: (event) => { if (event.key === 'Enter') this.open(i); } },
      h('td.m-con-mini', h('span.m-nom', i.cover ? h('img.m-mini', { src: i.cover, alt: '', loading: 'lazy' }) : h('span.m-mini.vacia'), h('b', { title: name }, name))),
      h('td.m-ancha', i.verdict === 'no' ? h('span.h-ins.h-ins-x', PRINTS.no) : PRINTS[i.verdict] || ''), h('td.h-num.m-ancha', i.grams ? `${num(i.grams)} g` : ''), h('td.h-num.m-ancha', i.seconds ? lasts(i.seconds) : ''), h('td.h-num', money(i.price, i.currency)), h('td.flojo', state));
  }
  open(i) { if (i.launch_id) this.ui.go(`lanzamiento-${i.launch_id}`); }
  choose(n, show) { if (n !== this.at) this.shot = 0; this.at = n; pick(this.body, n); this.panel(); if (show) this.ui.show(); }
  panel() {
    const i = this.item, now = JSON.stringify([i, this.shot]);
    if (this.seen === now) return;
    this.seen = now;
    const shots = [...(i.photos || []).map((src) => ({ src })), ...(i.clip ? [{ src: i.clip, clip: true }] : [])], shot = shots[Math.min(this.shot, shots.length - 1)];
    const name = i.proposed || i.title || i.name, side = (i.size_mm || []).map((v) => num(v)).join(' × ');
    this.ui.inspect(this.ui.head(name), h('div.h-rueda',
      shot ? h('div.m-sec', h('div.m-portada', shot.clip ? h('video', { src: shot.src, controls: true, loop: true, muted: true, autoplay: true }) : h('img', { src: shot.src, alt: name })),
        h('div.m-tira.m-tira-s', shots.map((s, k) => h('button', { type: 'button', 'aria-pressed': String(s === shot), 'aria-label': s.clip ? T('Vídeo', 'Video') : T(`Foto ${k + 1}`, `Photo ${k + 1}`), onclick: () => { this.shot = k; this.panel(); } }, s.clip ? icon('film') : h('img', { src: s.src, alt: '' }))))) : null,
      i.state === 'failed' ? h('div.m-sec', h('span.m-peligro', i.message)) : i.launch_id ? null : h('div.m-sec', h('span.h-sub', i.state === 'running' ? step(i.step) : T('En espera', 'Waiting'))),
      i.launch_id ? h('div.m-sec', facts([[T('Impresión', 'Print'), PRINTS[i.verdict]], [T('Medidas', 'Size'), side && `${side} mm`], [T('Material', 'Material'), i.grams && `${num(i.grams, 1)} g`],
        [T('Tiempo', 'Time'), i.seconds && lasts(i.seconds) + (i.source === 'slicer' ? T(', laminado', ', sliced') : T(', calculado sin laminar', ', worked out without slicing'))], [T('Soportes', 'Supports'), i.supports == null ? '' : i.supports ? T('Hacen falta', 'Needed') : T('No hacen falta', 'Not needed')],
        [T('Precio', 'Price'), i.price && h('span', money(i.price, i.currency), i.price_why ? h('div.h-sub', T(i.price_why.es, i.price_why.en)) : null)]])) : null,
      i.findings?.length ? h('div.m-sec', h('h3', T('Al imprimirla', 'When printing it')), h('div.m-pasos', i.findings.map((f) => h('div.falta', icon('dash'), h('span', T(f.es, f.en)))))) : null,
      i.rights?.length && !i.rights_ok ? h('div.m-sec', h('h3', T('Obra o marca ajena', "Somebody else's work or brand")), h('div.m-pasos', i.rights.map((r) => h('div.falta', icon('dash'), h('span', r.name === r.of ? r.name : T(`${r.name}, de ${r.of}`, `${r.name}, from ${r.of}`))))), h('div.m-fila-acc', btn(T('Lo sé, seguir', 'I know, go on'), (event) => void this.known(i, event.currentTarget)))) : null),
      i.launch_id ? h('div.m-pie', btn(T('Abrir', 'Open'), () => this.open(i)), h('span.m-sep'), i.waiting ? btn(T('Conservar', 'Keep'), (event) => void this.keep(event.currentTarget, 'all', [i.n])) : null) : null);
  }
  async known(i, button) {
    if (await busy(button, () => api('/api/launches/update', { launch_id: i.launch_id, rights_ok: true }))) this.draw(await api(`/api/launches/series/${this.id}`));
  }
  async keep(button, what = 'all', items) {
    const got = await busy(button, () => api('/api/launches/series/keep', { series_id: this.id, what, ...(items ? { items } : {}) }));
    if (!got) return;
    this.draw(got.series); this.ui.refreshCounts();
    toast(got.stale ? T(`${got.kept} conservados, ${got.stale} no se han podido aplicar porque la ficha ha cambiado`, `${got.kept} kept, ${got.stale} could not be applied because the listing changed`) : plural(got.kept, 'cambio conservado', 'cambios conservados', 'change kept', 'changes kept'), got.undo.length ? { label: T('Deshacer', 'Undo'), run: () => void this.back(got.undo) } : undefined);
  }
  async back(undo) {
    try { for (const { proposal, changes } of undo) await api(`/api/family/proposals/${proposal}/undo`, { changes }); } catch (error) { fail(error); }
    this.draw(await api(`/api/launches/series/${this.id}`)); this.ui.refreshCounts();
  }
  async tell(what, button) {
    const got = await busy(button, () => api(`/api/launches/series/${what}`, { series_id: this.id }));
    if (got) { this.draw(got); this.follow(); }
  }
}
