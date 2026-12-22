// Launches: the shelf of what is being prepared, and the bench where one is finished.
import * as series from './series.js';
import { T, api, ask, btn, busy, copy, copyRef, day, empty, fail, far, h, hour, icon, iconBtn, input, later, loading, menu, money, num, plural, ref, seg, select, size, thing, toast, upload } from './ui.js';

let shown = 'preparing', open = null;

export async function render(ui, view) {
  if (view.args.id) return bench(ui, view, view.args.id);
  open = null;
  if (view.args.series) return series.render(ui, view);
  ui.main.replaceChildren(loading());
  const [{ launches }, folders] = await Promise.all([shown === 'series' ? { launches: [] } : api(`/api/launches?status=${shown === 'all' ? '' : shown}`), series.all()]);
  if (!view.live()) return;
  const tools = h('div.h-herr.m-dobla', seg(T('Cuáles', 'Which'), [['preparing', T('En preparación', 'In preparation')], ['out', T('A la venta', 'On sale')], ['archived', T('Archivados', 'Archived')], ['series', T('Series', 'Series')]], shown, (id) => { shown = id; void render(ui, view); }),
    h('span.h-crece'), btn(T('Preparar una carpeta', 'Prepare a folder'), () => void series.prepare(ui)), btn(T('Preparar lanzamiento', 'Prepare a launch'), () => void create(ui), { class: 'h-btn-1', icon: 'plus' }));
  const shelf = launches.length ? h('div.h-cosas.m-balda', launches.map((l) => h('button.h-cosa', { type: 'button', 'aria-selected': 'false', ...thing(l.ref, 'product', l.title), onclick: () => ui.go(`lanzamiento-${l.id}`) },
    l.cover || l.proposed?.cover ? h('img', { src: l.cover || l.proposed.cover, alt: '', loading: 'lazy' }) : h('span.nada', T('Sin fotos', 'No photos')),
    h('b', l.title), h('small', h('span', l.price || l.proposed?.price ? money(l.price || l.proposed.price, l.currency) : T('Sin precio', 'No price')), h('span', state(l))))))
    : empty({ preparing: T('No hay nada en preparación', 'Nothing in preparation'), out: T('Nada a la venta todavía', 'Nothing on sale yet'), archived: T('No hay archivados', 'Nothing archived') }[shown], shown === 'preparing' && btn(T('Preparar lanzamiento', 'Prepare a launch'), () => void create(ui)));
  const wheel = h('div.h-rueda', shown === 'series' ? series.shelf(ui, folders) : shelf);
  dropZone(wheel, async (files) => { for (const file of files) await fromFile(ui, file); });
  ui.main.replaceChildren(tools, h('div.m-notas', shown === 'series' ? null : series.running(ui, folders)), wheel);
  view.status = () => shown === 'series' ? ui.status(plural(folders.length, 'serie', 'series', 'series', 'series')) : ui.status(plural(launches.length, 'lanzamiento', 'lanzamientos', 'launch', 'launches'), launches.length ? T(`${launches.filter((l) => !l.missing.length).length} listos para subir`, `${launches.filter((l) => !l.missing.length).length} ready to upload`) : null);
  view.status();
}
const state = (l) => (l.status === 'out' ? (l.next_post ? T(`publica ${far(l.next_post)}`, `posts ${far(l.next_post)}`) : T('a la venta', 'on sale')) : l.waiting ? T(`${l.waiting} por decidir`, `${l.waiting} to decide`) : l.missing.length ? T(`faltan ${l.missing.length}`, `${l.missing.length} missing`) : T('listo', 'ready'));
export const refresh = (ui, view) => (view.args.series || open?.dirty?.() ? undefined : render(ui, view));

// ---- starting one
async function fromFile(ui, file) {
  try {
    const { launch } = await api('/api/launches', { title: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') });
    await upload(`/api/launches/${launch.id}/upload`, file); ui.go(`lanzamiento-${launch.id}`); ui.refreshCounts();
  } catch (error) { fail(error); }
}
export async function from(ui, things) {
  try {
    const { launch, error } = await api('/api/launches', { source: things[0].uri, title: things[0].title });
    for (const other of things.slice(1)) await api('/api/launches/add', { launch_id: launch.id, source: other.uri }).catch(fail);
    if (error) toast(error); ui.go(`lanzamiento-${launch.id}`); ui.refreshCounts();
  } catch (error) { fail(error); }
}
export async function create(ui) {
  const list = h('div.m-elige'), name = input('q', '', { type: 'search', placeholder: T('Título, producto o cosa de otra app', 'Title, product or thing from another app'), 'aria-label': T('Qué vas a vender', 'What you are selling') });
  const file = h('input', { type: 'file', hidden: true, onchange: () => { if (file.files[0]) { finish(); void fromFile(ui, file.files[0]); } } });
  let finish = () => {};
  const row = (label, detail, run, uri) => h('button.h-fila', { type: 'button', onclick: async (event) => { const got = await busy(event.currentTarget, run); if (got) { finish(); ui.go(`lanzamiento-${got.launch.id}`); ui.refreshCounts(); } } },
    uri ? h('hoard-preview', { uri, small: true, style: 'width:40px;height:28px' }) : icon('file'), h('span.h-crece', label), h('small', detail));
  const search = later(async () => {
    const q = name.value.trim(), mark = {}; search.mark = mark;
    const [mine, others] = await Promise.all([api(`/api/catalog?limit=12&query=${encodeURIComponent(q)}`).catch(() => ({ items: [] })), api(`/api/family/hub/things?limit=24&q=${encodeURIComponent(q)}`).catch(() => ({ things: [] }))]);
    if (search.mark !== mark) return;
    const sellable = (others.things || []).filter((x) => x.app !== 'mercator' && ['mesh', 'print', 'document', 'image', 'audio', 'deck', 'video'].includes((x.type || '').split('/')[0]));
    list.replaceChildren(...[q && row(T(`Empezar «${q}» desde cero`, `Start “${q}” from scratch`), '', () => api('/api/launches', { title: q })),
      ...sellable.slice(0, 10).map((x) => row(x.title, x.app_name, () => api('/api/launches', { source: x.uri, title: x.title }), x.uri)),
      ...mine.items.map((x) => row(x.title, T('Catálogo', 'Catalogue'), () => api('/api/launches', { product_id: x.id }), `hoard://mercator/product/${encodeURIComponent(x.id)}`))].filter(Boolean));
  }, 220);
  name.addEventListener('input', search); void search.now();
  const shown = ask({ title: T('Qué vas a vender', 'What are you selling'), wide: true, body: [name, list, h('div.m-fila-acc', btn(T('Elegir un archivo', 'Choose a file'), () => file.click(), { icon: 'file' }), file)] });
  finish = () => document.querySelector('.h-velo')?.click();
  await shown;
}

function dropZone(node, take) {
  let veil = null, depth = 0;
  const has = (event) => [...(event.dataTransfer?.types || [])].includes('Files');
  const off = () => { depth = 0; veil?.remove(); veil = null; };
  node.addEventListener('dragenter', (event) => { if (!has(event)) return; event.preventDefault(); depth += 1; veil ||= node.closest('.h-centro').appendChild(h('div.m-soltar', T('Suelta para añadir', 'Drop to add'))); });
  node.addEventListener('dragover', (event) => { if (has(event)) event.preventDefault(); });
  node.addEventListener('dragleave', (event) => { if (has(event) && (depth -= 1) <= 0) off(); });
  node.addEventListener('drop', (event) => { if (!has(event)) return; event.preventDefault(); event.stopPropagation(); off(); void take([...event.dataTransfer.files]); });
}

// ---- the bench
async function bench(ui, view, id) {
  if (open?.id !== id) ui.main.replaceChildren(loading());
  const [{ launch }, { licences }] = await Promise.all([api(`/api/launches/${id}`), api('/api/launches/licences')]);
  if (!view.live()) return;
  open = new Bench(ui, view, launch, licences);
}

class Bench {
  constructor(ui, view, launch, licences) {
    Object.assign(this, { ui, view, id: launch.id, launch, licences, at: 0, frame: '', waiting: {}, tongue: '' });
    this.save = later(() => this.flush(), 700);
    ui.title(launch.title);
    this.photos = h('div.m-fotos'); this.sheet = h('div.m-ficha');
    this.name = h('b', launch.title);
    this.tools = h('div.h-herr');
    ui.main.replaceChildren(this.tools, h('div.m-mesa', { ...thing(launch.ref, 'product', launch.title) }, this.photos, this.sheet));
    dropZone(this.photos.parentElement, (files) => this.put(files));
    this.offered = []; this.peek = '';
    this.draw(); this.drawSheet(); void this.near(); void this.proposed();
  }
  dirty() { return Object.keys(this.waiting).length > 0; }
  change(fields) { Object.assign(this.waiting, fields); this.save(); }
  async flush() {
    if (!this.dirty()) return; const sent = this.waiting; this.waiting = {};
    try { this.set((await api('/api/launches/update', { launch_id: this.id, ...sent })).launch); }
    catch (error) { this.waiting = { ...sent, ...this.waiting }; this.note?.replaceChildren(h('span.m-peligro', error.message)); }
  }
  set(launch) { this.launch = launch; if (this.view.live()) this.draw(); this.ui.refreshCounts(); }
  call(path, body, button) { return busy(button, async () => { await this.save.now(); const got = await api(path, { launch_id: this.id, ...body }); if (got.launch) this.set(got.launch); return got; }); }
  async put(files) {
    for (const file of files) { try { const got = await upload(`/api/launches/${this.id}/upload`, file); this.set(got.launch); } catch (error) { fail(error); } }
  }
  get mesh() { return this.launch.files.find((f) => f.role === 'file' && f.type.startsWith('mesh/')); }
  photograph() { return series.prepare(this.ui, { launch_ids: [this.id], names: [this.launch.title] }); }
  get media() { return this.launch.files.filter((f) => f.role !== 'file'); }

  draw() {
    const l = this.launch, missing = l.checks.filter((c) => !c.ok).length;
    this.name.textContent = l.title;
    const zip = h(`a.h-btn${missing ? '' : '.h-btn-1'}`, { href: `/api/launches/${this.id}/package`, download: '', onclick: () => void this.save.now() }, T('Preparar ZIP', 'Prepare ZIP'));
    const more = iconBtn('more', T('Más', 'More'), () => menu(more, [
      { label: T('Copiar la ficha', 'Copy the listing'), run: () => copy(listing(this.launch), T('Ficha copiada', 'Listing copied')) }, copyRef(l.ref), this.mesh && { label: T('Hacer fotos y ficha', 'Make photos and listing'), run: () => void this.photograph() }, '-',
      l.status === 'archived' ? { label: T('Sacar del archivo', 'Take out of the archive'), run: () => void this.call('/api/launches/update', { status: 'preparing' }) }
        : { label: T('Archivar', 'Archive'), run: async () => { await this.call('/api/launches/update', { status: 'archived' }); this.ui.go('lanzamientos'); toast(T('Archivado', 'Archived'), { label: T('Deshacer', 'Undo'), run: async () => { await api('/api/launches/update', { launch_id: this.id, status: l.status }); this.ui.go(`lanzamiento-${this.id}`); } }); } }]));
    this.tools.replaceChildren(...[iconBtn('left', T('Volver a los lanzamientos', 'Back to launches'), () => this.ui.go('lanzamientos')), this.name, l.status === 'out' ? h('span.h-ins.h-ins-ok', T('A la venta', 'On sale')) : null, h('span.h-crece'),
      l.status === 'out' ? null : btn(T('Marcar a la venta', 'Mark as on sale'), () => void this.sell()), zip, more].filter(Boolean));
    this.drawPhotos(); this.drawSide();
    this.view.status = () => this.ui.status(plural(this.media.length, 'foto o vídeo', 'fotos y vídeos', 'photo or clip', 'photos and clips'), size(l.files.reduce((n, f) => n + f.bytes, 0)), missing ? T(missing === 1 ? 'Falta una cosa' : `Faltan ${missing} cosas`, missing === 1 ? 'One thing missing' : `${missing} things missing`) : T('Listo para subir', 'Ready to upload'));
    this.view.status();
  }

  drawPhotos() {
    const all = this.media; this.at = Math.min(this.at, Math.max(0, all.length - 1));
    const peek = this.offered.find((o) => o.id === this.peek) || (all.length ? null : this.offered[0]) || null;
    const now = peek ? null : all[this.at], file = h('input', { type: 'file', multiple: true, hidden: true, onchange: () => void this.put([...file.files]) });
    const cover = h('div.m-portada');
    if (peek) cover.append(peek.role === 'photo' ? h('img', { src: peek.url, alt: peek.name }) : h('video', { src: peek.url, controls: true, loop: true, muted: true, autoplay: true }));
    else if (now) {
      const shot = now.role === 'photo' ? h('img', { src: now.url, alt: now.name }) : h('video', { src: now.url, controls: true, preload: 'metadata' });
      cover.append(shot);
      if (this.frame && now.role === 'photo') { const cut = h('div.corte'); cover.append(cut); const place = () => this.cut(shot, cut); if (shot.complete) requestAnimationFrame(place); shot.addEventListener('load', place); }
    } else cover.append(h('div.h-vacio', h('b', T('Suelta aquí las fotos', 'Drop the photos here')), h('div.m-fila-acc', btn(T('Elegir fotos', 'Choose photos'), () => file.click()), this.mesh ? btn(T('Hacerlas con la pieza', 'Make them from the piece'), () => void this.photograph()) : null)));
    const under = peek ? h('div.m-bajo', h('span.h-crece', peek.name), btn(T('Descartar', 'Discard'), (event) => void this.decide([peek], 'discard', event.currentTarget), { class: 'h-btn-0' }), btn(T('Conservar', 'Keep'), (event) => void this.decide([peek], 'keep', event.currentTarget))) : now && h('div.m-bajo', h('span', this.at === 0 && now.role === 'photo' ? T('Portada', 'Cover') : now.name), this.lost = h('span'), now.role === 'photo' ? seg(T('Recorte', 'Crop'), [['', T('Entera', 'Whole')], ['desktop', '16:9'], ['mobile', '4:5']], this.frame, (id) => { this.frame = id; this.drawPhotos(); }) : null,
      iconBtn('x', T('Quitar', 'Remove'), () => void this.drop(now), { style: now.role === 'photo' ? '' : 'margin-left:auto' }));
    const strip = h('div.m-tira', { 'aria-label': T('Fotos en orden', 'Photos in order') }, all.map((f, i) => h('button', { type: 'button', draggable: true, 'aria-pressed': String(f === now), title: f.name, 'data-hoard-drag': 'off', onclick: () => { this.at = i; this.peek = ''; this.drawPhotos(); },
      onkeydown: (event) => { const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (!step) return; event.preventDefault(); if (event.altKey) void this.move(i, i + step); else this.photos.querySelectorAll('.m-tira button')[i + step]?.click(); },
      ondragstart: (event) => { event.dataTransfer.setData('text/x-mercator-photo', String(i)); event.dataTransfer.effectAllowed = 'move'; },
      ondragover: (event) => { if (event.dataTransfer.types.includes('text/x-mercator-photo')) { event.preventDefault(); event.currentTarget.classList.add('llega'); } },
      ondragleave: (event) => event.currentTarget.classList.remove('llega'), ondrop: (event) => { const at = event.dataTransfer.getData('text/x-mercator-photo'); if (at !== '') { event.preventDefault(); event.stopPropagation(); void this.move(Number(at), i); } } },
      f.role === 'photo' ? h('img', { src: f.url, alt: '' }) : h('video', { src: f.url, preload: 'metadata', muted: true }), h('span.num', f.role === 'photo' ? i + 1 : T('vídeo', 'clip')))),
      h('button.pon', { type: 'button', title: T('Añadir fotos o vídeos', 'Add photos or clips'), 'aria-label': T('Añadir fotos o vídeos', 'Add photos or clips'), onclick: () => file.click() }, icon('plus')), file);
    const offered = this.offered.length ? h('div.m-archivos', h('h3', T('Fotos por decidir', 'Photos to decide'), btn(T('Conservar todas', 'Keep them all'), (event) => void this.decide(this.offered, 'keep', event.currentTarget), { class: 'h-btn-s' })),
      h('div.m-tira', this.offered.map((o) => h('button', { type: 'button', title: o.name, 'aria-pressed': String(o === peek), 'data-hoard-drag': 'off', onclick: () => { this.peek = o.id; this.drawPhotos(); } }, o.role === 'photo' ? h('img', { src: o.url, alt: o.name }) : h('video', { src: o.url, preload: 'metadata', muted: true }))))) : null;
    const sold = this.launch.files.filter((f) => f.role === 'file');
    const files = h('div.m-archivos', h('h3', T('Lo que se vende', 'What is sold'), btn(T('Añadir archivo', 'Add file'), () => file.click(), { class: 'h-btn-0 h-btn-s' })),
      sold.length ? sold.map((f) => h('div.h-fila', icon('file'), h('span.h-crece', { title: f.name }, f.name), h('small', size(f.bytes)), h('a.h-btn.h-btn-0.h-btn-s', { href: f.url, download: f.name }, T('Guardar', 'Save')), iconBtn('x', T(`Quitar ${f.name}`, `Remove ${f.name}`), () => void this.drop(f)))) : h('div.h-sub', T('Ningún archivo', 'No files')),
      this.launch.source_ref ? h('div.m-bajo', T('Sale de', 'Comes from'), ref(this.launch.source_ref)) : null);
    this.nearby ||= h('div');
    this.photos.replaceChildren(...[cover, under, strip, offered, files, this.nearby].filter(Boolean));
  }
  cut(shot, box) {
    const [w, hh] = this.frame === 'desktop' ? [16, 9] : [4, 5]; const W = shot.clientWidth, H = shot.clientHeight, want = w / hh; if (!W || !H) return;
    const cw = Math.min(W, H * want), ch = Math.min(H, W / want), left = shot.offsetLeft + (W - cw) / 2, top = shot.offsetTop + (H - ch) / 2, all = shot.parentElement;
    box.style.inset = `${top}px ${all.clientWidth - left - cw}px ${all.clientHeight - top - ch}px ${left}px`;
    const lost = 100 * (1 - (cw * ch) / (W * H)); this.lost.textContent = lost < 0.5 ? T('No pierde nada', 'Nothing is lost') : T(`Pierde un ${num(lost)} %`, `Loses ${num(lost)}%`);
  }
  async move(a, b) {
    const ids = this.media.map((f) => f.id); if (b < 0 || b >= ids.length || a === b) return;
    ids.splice(b, 0, ids.splice(a, 1)[0]); this.at = b; await this.call('/api/launches/order', { file_ids: ids });
  }
  async drop(file) {
    const got = await this.call('/api/launches/remove-file', { file_id: file.id });
    if (got?.undo) toast(T('Quitado', 'Removed'), { label: T('Deshacer', 'Undo'), run: async () => { this.set((await api('/api/launches/add', got.undo.arguments)).launch); } });
  }

  drawSheet() {
    const l = this.launch, end = this.tongue, [names, texts, how] = [`title${end}`, `description${end}`, `instructions${end}`];
    const grow = (el) => { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; };
    const title = h('textarea.tit', { rows: 1, maxlength: 300, placeholder: T('Título', 'Title'), 'aria-label': T('Título', 'Title'), 'data-proposal-path': names, oninput: () => { grow(title); if (title.value.trim() || end) this.change({ [names]: title.value }); }, onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); text.focus(); } } });
    const text = h('textarea', { rows: 6, placeholder: T('Qué es, qué trae y cómo se imprime o se usa', 'What it is, what is included and how to print or use it'), 'aria-label': T('Descripción', 'Description'), 'data-proposal-path': texts, oninput: () => { grow(text); count(); this.change({ [texts]: text.value }); } });
    title.value = l[names] === 'Sin título' ? '' : l[names]; text.value = l[texts];
    const steps = h('textarea.h-campo.m-pasos-texto', { rows: 4, 'aria-label': T('Instrucciones de impresión', 'Print instructions'), 'data-proposal-path': how, oninput: () => { grow(steps); this.change({ [how]: steps.value }); } }); steps.value = l[how];
    const tongue = h('div.m-lengua', seg(T('Idioma de la ficha', 'Language of the listing'), [['', 'Español'], ['_en', 'English']], end, async (id) => { await this.save.now(); this.tongue = id; this.drawSheet(); }));
    const counter = h('span'), count = () => { const n = text.value.trim().split(/\s+/).filter(Boolean).length; counter.textContent = plural(n, 'palabra', 'palabras', 'word', 'words'); }; count();
    this.note = h('span', { role: 'status' });
    const tags = [...l.tags], box = h('div.m-etiq', { 'data-proposal-path': 'tags', onclick: () => entry.focus() });
    const entry = h('input', { 'aria-label': T('Añadir etiqueta', 'Add a tag'), placeholder: tags.length ? '' : T('dados, faro, rol', 'dice, lighthouse, rpg'), onkeydown: (event) => {
      if (['Enter', ','].includes(event.key) && entry.value.trim()) { event.preventDefault(); add(entry.value); } if (event.key === 'Backspace' && !entry.value && tags.length) { tags.pop(); store(); } }, onblur: () => entry.value.trim() && add(entry.value), onpaste: (event) => { const got = event.clipboardData.getData('text'); if (/[,;\n]/.test(got)) { event.preventDefault(); got.split(/[,;\n]+/).forEach((t) => add(t, true)); store(); } } });
    const add = (value, quiet) => { const t = value.trim().replace(/^#/, ''); entry.value = ''; if (t && !tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t); if (!quiet) store(); };
    const store = () => { this.change({ tags: [...tags] }); drawTags(); entry.focus(); };
    const total = h('span.h-sub');
    const drawTags = () => { box.replaceChildren(...tags.map((t, i) => h('span', t, h('button', { type: 'button', 'aria-label': T(`Quitar ${t}`, `Remove ${t}`), onclick: () => { tags.splice(i, 1); store(); } }, icon('x')))), entry); total.textContent = String(tags.length); };
    drawTags();
    this.sheet.replaceChildren(...[h('hoard-proposal', { uri: l.ref }), tongue, h('article.m-hoja', title, text), h('div.m-cuenta', counter, this.note), h('h3', T('Etiquetas', 'Tags'), total), box, this.mesh || l.instructions || l.instructions_en || l.facts.files ? [h('h3.m-otro', T('Instrucciones de impresión', 'Print instructions')), steps] : null].flat().filter(Boolean));
    requestAnimationFrame(() => { grow(title); grow(text); if (steps.isConnected) grow(steps); });
    const watch = () => window.hoardProposals?.watch?.(this.sheet, { uri: l.ref }); customElements.whenDefined('hoard-proposal').then(watch);
  }

  drawSide() {
    const l = this.launch, p = l.pricing, unit = l.currency;
    const fix = { file: null, photos: null, cover: () => { this.at = 0; this.frame = 'mobile'; this.drawPhotos(); }, description: () => this.sheet.querySelector('textarea:not(.tit)').focus(), tags: () => this.sheet.querySelector('.m-etiq input').focus(), price: () => this.ui.panel.querySelector('[name=price]').focus(), posts: () => void this.plan() };
    Object.assign(fix, { english: () => { this.tongue = '_en'; this.drawSheet(); this.sheet.querySelector('textarea:not(.tit)').focus(); }, licence: () => this.ui.panel.querySelector('[name=licence]').focus(), rights: () => void this.call('/api/launches/update', { rights_ok: true }) });
    const checks = h('div.m-pasos', l.checks.map((c) => h(`div${c.ok ? '' : '.falta'}`, icon(c.ok ? 'check' : 'dash'), h('span', T(c.text.es, c.text.en)), !c.ok && fix[c.id] ? btn({ posts: T('Planear', 'Plan'), cover: T('Ver', 'See'), licence: T('Elegir', 'Choose'), rights: T('Lo sé, seguir', 'I know, go on') }[c.id] || T('Escribir', 'Write'), fix[c.id], { class: 'h-btn-0 h-btn-s' }) : null)));
    const active = document.activeElement, keep = this.ui.panel.contains(active) && active.name, spot = keep && active.selectionStart;
    const typed = keep ? active.value : null;
    const cost = (name, label, mark) => [h('label', { for: `c-${name}` }, label), input(name, comma(l.costs[name]), { id: `c-${name}`, inputmode: 'decimal', oninput: (event) => this.change({ costs: { ...(this.waiting.costs || {}), [name]: event.target.value } }) }), h('span.uni', mark)];
    const money2 = h('div.m-cuentas', { 'data-proposal-path': 'costs' }, h('label', { for: 'c-price' }, T('Precio', 'Price')), input('price', comma(l.price), { id: 'c-price', inputmode: 'decimal', 'data-proposal-path': 'price', oninput: (event) => this.change({ price: event.target.value }) }), select('currency', [['EUR', '€'], ['USD', '$'], ['GBP', '£']], unit, { 'aria-label': T('Moneda', 'Currency'), onchange: (event) => this.change({ currency: event.target.value }) }),
      cost('fee_percent', T('Comisión de la tienda', 'Shop fee'), '%'), cost('grams', T('Material', 'Material'), 'g'), cost('price_kg', T('Precio del material', 'Material price'), `${sign(unit)}/kg`), cost('hours', T('Trabajo', 'Work'), 'h'), cost('price_hour', T('Precio de la hora', 'Hourly price'), `${sign(unit)}/h`), cost('other', T('Otros gastos', 'Other costs'), sign(unit)));
    const sum = h('div.m-suma', h('span', p.floor ? T(`Cubre gastos desde ${money(p.floor, unit)}`, `Breaks even at ${money(p.floor, unit)}`) : T('Te queda por venta', 'You keep per sale')), h(`b${Number(p.left) < 0 ? '.m-peligro' : ''}`, p.left == null ? '' : money(p.left, unit)));
    const posts = l.posts.map((post) => h('button.m-post', { type: 'button', ...thing(post.ref, 'text', post.title), onclick: () => this.ui.go(`post-${post.id}`) }, mini(post), h('span', post.platform_label, h('small', post.caption || post.title)), h('small', post.scheduled_at ? [day(post.scheduled_at), hour(post.scheduled_at)].join(', ') : post.status === 'published' ? T('publicada', 'published') : T('sin fecha', 'no date'))));
    const site = l.website && h('a.h-btn.h-btn-0', { href: '#', onclick: async (event) => { event.preventDefault(); try { const { sites } = await api(`/api/websites?slug=${l.website}`); window.open(sites[0].url, '_blank', 'noopener'); } catch (error) { fail(error); } } }, T('Abrir', 'Open'));
    this.ui.inspect(this.ui.head(T('Para salir', 'To go out')), h('div.h-rueda', h('div.m-sec', checks), h('div.m-sec', h('h3', T('Precio', 'Price')), money2, sum),
      h('div.m-sec', h('h3', T('Publicaciones', 'Posts'), btn(l.posts.length ? T('Añadir', 'Add') : T('Planear', 'Plan'), () => void this.plan(), { class: 'h-btn-s' })), posts),
      h('div.m-sec', h('h3', T('Página con encargos', 'Page with orders'), site, h('button.h-btn.h-btn-s', { type: 'button', onclick: (event) => void this.page(event.currentTarget) }, l.website ? T('Poner al día', 'Update') : T('Hacer página', 'Build page')))),
      h('div.m-sec', h('h3', T('Licencia', 'Licence')), select('licence', [['', T('Sin elegir', 'Not chosen')], ...this.licences.map((x) => [x.id, T(x.es, x.en)])], l.licence, { 'aria-label': T('Licencia', 'Licence'), 'data-proposal-path': 'licence', onchange: (event) => this.change({ licence: event.target.value }) }), l.licence ? h('p.h-sub.m-dice', T(...['es', 'en'].map((k) => this.licences.find((x) => x.id === l.licence)?.says[k]))) : null),
      h('div.m-sec', h('h3', T('En la tienda', 'In the shop')), input('url', l.url, { type: 'url', placeholder: 'https://', 'aria-label': T('Enlace de venta', 'Shop link'), 'data-proposal-path': 'url', oninput: (event) => this.change({ url: event.target.value }) }))));
    if (keep) { const el = this.ui.panel.querySelector(`[name="${keep}"]`); if (el) { el.value = typed; el.focus({ preventScroll: true }); try { el.setSelectionRange(spot, spot); } catch { /* selects have no caret */ } } }
  }

  /** What a proposal would add to the photos: seen here as pictures, and kept or discarded one by one or all together. */
  async proposed() {
    await customElements.whenDefined('hoard-proposal');
    const store = this.store = window.hoardProposals.store(this.launch.ref);
    const look = () => {
      if (!this.view.live() || !this.photos.isConnected) return void off?.();
      const found = store.pending.filter((c) => c.op === 'insert' && ['photo', 'clip'].includes(c.after?.role)).map((c) => ({ id: c.id, role: c.after.role, url: `/api/family/proposals/blob/${c.after.$blob}`, name: c.label || c.after.name || '' }));
      if (found.map((o) => o.id).join() !== this.offered.map((o) => o.id).join()) { this.offered = found; this.drawPhotos(); }
    };
    const off = store.subscribe(look); look();
  }
  async decide(some, how, button) {
    const done = await busy(button, async () => { await this.save.now(); return this.store.decide({ [how]: some.map((o) => o.id) }); });
    if (!done) return;
    if (this.store.error) return void toast(this.store.error === 'offline' ? T('Mercator no responde. Reintenta.', 'Mercator is not answering. Retry.') : this.store.error);
    toast(how === 'keep' ? plural(some.length, 'conservada', 'conservadas', 'kept', 'kept') : T('Descartada', 'Discarded'), { label: T('Deshacer', 'Undo'), run: () => void this.store.undo() });
  }
  async near() {
    const { things = [] } = await api(`/api/launches/${this.id}/nearby`).catch(() => ({}));
    if (!things.length || !this.view.live()) return;
    this.nearby.replaceChildren(h('div.m-archivos', h('h3', T('En otras apps', 'In other apps')), h('div.m-cerca', things.slice(0, 8).map((x) => h('div.h-fila', { ...thing(x.uri, x.type, x.title) }, h('hoard-preview', { uri: x.uri, small: true, style: 'width:40px;height:28px;flex:none' }), h('span.h-crece', x.title), h('small', x.app_name || x.app),
      btn(T('Añadir', 'Add'), async (event) => { const row = event.currentTarget.parentElement; const got = await this.call('/api/launches/add', { source: x.uri }, event.currentTarget); if (got) row.remove(); }, { class: 'h-btn-s' }))))));
  }
  async page(button) {
    const got = await this.call('/api/launches/page', {}, button);
    if (got) toast(T('Página lista', 'Page ready'), { label: T('Abrir', 'Open'), run: () => window.open(got.site.url, '_blank', 'noopener') });
  }
  async sell() {
    const link = input('url', this.launch.url, { type: 'url', placeholder: 'https://', 'aria-label': T('Enlace de venta', 'Shop link') });
    const got = await ask({ title: T('Dónde se vende', 'Where it is sold'), body: link, action: T('Marcar a la venta', 'Mark as on sale'), submit: (data) => api('/api/launches/update', { launch_id: this.id, status: 'out', url: data.get('url') }) });
    if (got) this.set(got.launch);
  }
  async plan() {
    await this.save.now();
    const { platforms } = await api('/api/publishing/meta'), taken = new Set(this.launch.posts.map((p) => p.platform)), clip = this.launch.files.some((f) => f.role === 'clip');
    const start = new Date(Date.now() + 864e5), usable = platforms.filter((p) => p.id !== 'other');
    const boxes = usable.map((p) => { const off = taken.has(p.id), needs = p.media === 'video' && !clip; return h('label.h-fila', h('input.h-cas', { type: 'checkbox', name: 'platforms', value: p.id, checked: !off && !needs && p.id !== 'youtube', disabled: off }), h('span.h-crece', p.label), h('small', off ? T('ya tiene', 'already has one') : needs ? T('sin vídeo', 'no clip') : '')); });
    const got = await ask({ title: T('Publicaciones del lanzamiento', 'Posts for the launch'), body: [h('div', boxes), h('div.m-form', { style: 'padding:10px 0 0' }, h('label.h-dato', h('span', T('La primera', 'The first')), input('start', `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`, { type: 'date' })), h('label.h-dato', h('span', T('Hora', 'Time')), input('hour', '', { type: 'time' })), h('label.h-dato', h('span', T('Una cada', 'One every')), select('every_days', [['1', T('día', 'day')], ['2', T('2 días', '2 days')], ['3', T('3 días', '3 days')], ['7', T('semana', 'week')], ['0', T('todas a la vez', 'all at once')]], '2')))],
      action: T('Escribirlas', 'Write them'), submit: async (data) => { const chosen = data.getAll('platforms'); if (!chosen.length) throw new Error(T('Elige alguna red', 'Choose a network')); return api('/api/launches/posts', { launch_id: this.id, platforms: chosen, start: data.get('start'), hour: data.get('hour'), every_days: Number(data.get('every_days')) }); } });
    if (got) { this.set(got.launch); toast(plural(got.created.length, 'publicación en el calendario', 'publicaciones en el calendario', 'post in the calendar', 'posts in the calendar')); }
  }
}
customElements.whenDefined('hoard-proposal').then(() => { window.hoardProposals.describe = (value) => (value?.$blob && value.role === 'photo' ? h('img', { src: `/api/family/proposals/blob/${value.$blob}`, alt: value.name || '', loading: 'lazy', style: 'display:block;height:84px;border-radius:2px' }) : null); });
const sign = (currency) => ({ EUR: '€', USD: '$', GBP: '£' }[currency] || currency);
export const comma = (value) => (Number(value) ? String(value).replace(/[.]0+$/, '').replace('.', T(',', '.')) : '');
export const mini = (post) => (post.media_ref && !post.media_ref.includes('://') ? (/\.(mp4|webm|mov|m4v)$/i.test(post.media_ref) ? h('video.m-mini', { src: `/api/posts/${post.id}/media`, preload: 'metadata', muted: true }) : h('img.m-mini', { src: `/api/posts/${post.id}/media?v=${encodeURIComponent(post.updated_at)}`, alt: '', loading: 'lazy' })) : post.media_ref?.startsWith('hoard://') ? h('hoard-preview.m-mini', { uri: post.media_ref, small: true }) : h('span.m-mini.vacia'));
const listing = (l) => [l.title, l.price && money(l.price, l.currency), l.description, l.tags.join(', ')].filter(Boolean).join('\n\n');

export const actions = (ui, target) => [
  { id: 'zip', title: { es: 'Preparar ZIP para subir', en: 'Prepare the ZIP to upload' }, icon: 'save', run: () => { location.href = `/api/launches/${target.id}/package`; } },
  { id: 'page', title: { es: 'Hacer su página', en: 'Build its page' }, icon: 'page', run: async () => { try { const got = await api('/api/launches/page', { launch_id: Number(target.id) }); toast(T('Página lista', 'Page ready'), { label: T('Abrir', 'Open'), run: () => window.open(got.site.url, '_blank', 'noopener') }); } catch (error) { fail(error); } } },
  { id: 'plan', title: { es: 'Planear sus publicaciones', en: 'Plan its posts' }, icon: 'deadline', run: async () => { if (open?.id !== Number(target.id)) { ui.go(`lanzamiento-${target.id}`); await new Promise((r) => setTimeout(r, 600)); } void open?.plan(); } },
];
export async function context(view) {
  if (!open || !view.args.id) return {};
  return { active_objects: [{ kind: 'launch', object_id: String(open.id), title: open.launch.title }], view: { editor: { kind: 'launch', object_id: open.id, dirty: open.dirty(), fields: open.waiting }, missing: open.launch.checks.filter((c) => !c.ok).map((c) => c.id) } };
}
