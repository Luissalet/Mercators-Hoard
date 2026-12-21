// Catalogue: every product with its listing, and how its photos look on a shop cover.
import { T, api, arrows, btn, busy, copy, copyRef, day, empty, facts, fail, h, iconBtn, input, later, loading, menu, money, num, pick, plural, seg, select, thing, toast } from './ui.js';

const PAGE = 50, state = { q: '', mode: 'all', offset: 0, id: null, fit: 'cover', photo: 0 };
const BAD = { missing: T('Falta el archivo', 'File missing'), invalid: T('Imagen dañada', 'Damaged image'), unsupported: T('Formato no admitido', 'Unsupported format'), outside: T('Fuera de la carpeta', 'Outside the folder'), too_big: T('Pasa de 12 MB', 'Over 12 MB'), changed: T('La foto ha cambiado', 'The photo has changed') };
export const uriOf = (id) => `hoard://mercator/product/${encodeURIComponent(id)}`;
let body = null, data = null, card = null;

export async function render(ui, view) {
  if (view.args.id) state.id = view.args.id;
  const find = later(() => { state.offset = 0; void read(ui, view); }, 220);
  body = h('div', { style: 'display:contents' });
  ui.main.replaceChildren(h('div.h-herr', input('q', state.q, { type: 'search', placeholder: T('Filtrar productos', 'Filter products'), 'aria-label': T('Filtrar productos', 'Filter products'), style: 'width:220px', oninput: (e) => { state.q = e.target.value; find(); } }),
    select('mode', [['all', T('Todos', 'All')], ['untagged', T('Sin etiquetas', 'Without tags')], ['missing', T('Sin ficha', 'Without a listing')]], state.mode, { 'aria-label': T('Cuáles', 'Which'), onchange: (e) => { state.mode = e.target.value; state.offset = 0; void read(ui, view); } }),
    h('span.h-crece'), btn(T('Traer de Vulcan', 'Bring from Vulcan'), (e) => void busy(e.currentTarget, async () => { await fromVulcan(); await read(ui, view); }))), body);
  body.replaceChildren(loading()); await read(ui, view);
  if (state.id) await open(ui, view, state.id);
}
export const refresh = async (ui, view) => { if (body?.isConnected) { await read(ui, view); if (state.id) await open(ui, view, state.id, true); } };
export async function fromVulcan() {
  try { const r = await api('/api/catalog/from-vulcan', {}); toast(T(`${r.added} fichas nuevas, ${r.updated} al día`, `${r.added} new listings, ${r.updated} updated`)); } catch (error) { fail(error); }
}

async function read(ui, view) {
  const mark = (read.mark = {});
  try { data = await api(`/api/catalog?${new URLSearchParams({ query: state.q, untagged: state.mode === 'untagged', missing: state.mode === 'missing', offset: state.offset, limit: PAGE })}`); }
  catch (error) { if (mark === read.mark) body.replaceChildren(empty(error.message, btn(T('Reintentar', 'Retry'), () => void read(ui, view)))); return; }
  if (mark !== read.mark || !view.live()) return;
  view.status = () => ui.status(plural(data.total, 'producto', 'productos', 'product', 'products'), data.state === 'ok' ? null : T('No se llega a la carpeta de modelos', 'The models folder is out of reach'),
    data.total > PAGE ? h('span', btn(T('Anteriores', 'Previous'), () => { state.offset = Math.max(0, state.offset - PAGE); void read(ui, view); }, { class: 'h-btn-0 h-btn-s', disabled: !state.offset }), `${state.offset + 1}–${state.offset + data.items.length}`, btn(T('Siguientes', 'Next'), () => { state.offset += PAGE; void read(ui, view); }, { class: 'h-btn-0 h-btn-s', disabled: state.offset + data.items.length >= data.total })) : null);
  view.status();
  if (!data.items.length) { body.replaceChildren(empty(state.q || state.mode !== 'all' ? T('Nada coincide', 'Nothing matches') : T('El catálogo está vacío', 'The catalogue is empty'))); return; }
  body.replaceChildren(h('div.h-rueda', arrows(h('table.h-tabla.m-catalogo', h('thead', h('tr', h('th', T('Producto', 'Product')), h('th', T('Ficha', 'Listing')), h('th.h-num', T('Etiquetas', 'Tags')), h('th', T('Cambió', 'Changed')))), h('tbody', data.items.map((x) => h('tr', { tabindex: 0, 'data-fila': x.id, 'aria-selected': String(x.id === state.id), ...thing(uriOf(x.id), 'product', x.title), onclick: () => void open(ui, view, x.id), onkeydown: (e) => { if (e.key === 'Enter') void open(ui, view, x.id); } },
    h('td.m-con-mini', h('span.m-nom', h('hoard-preview.m-mini', { uri: uriOf(x.id), small: true }), h('b', x.title))), h(`td${x.has_listing && !x.invalid_listing ? '.flojo' : '.m-peligro'}`, x.invalid_listing ? T('Dañada', 'Damaged') : x.has_listing ? T('Completa', 'Present') : T('Falta', 'Missing')), h('td.h-num', x.tags ? num(x.tags) : ''), h('td.flojo', day(x.updated_at)))))))));
}

async function open(ui, view, id, quiet) {
  if (id !== state.id) state.photo = 0; state.id = id; pick(body, id); ui.mark(`catalogo/${encodeURIComponent(id)}`);
  try { card = await api(`/api/catalog/preview?${new URLSearchParams({ id })}`); }
  catch (error) { ui.inspect(ui.head(id), empty(error.message)); if (!quiet) ui.show(); return; }
  if (!view.live() || state.id !== id) return;
  const more = iconBtn('more', T('Más', 'More'), () => menu(more, [{ label: T('Copiar la ficha', 'Copy the listing'), run: () => copy([card.title, card.price && money(card.price, card.currency), card.description, card.tags.join(', ')].filter(Boolean).join('\n\n'), T('Ficha copiada', 'Listing copied')) }, copyRef(uriOf(id)), { label: T('Leer otra vez', 'Read again'), run: () => void open(ui, view, id, true) }]));
  const seen = h('div');
  ui.inspect(ui.head(card.title, more, iconBtn('x', T('Cerrar', 'Close'), () => { state.id = null; card = null; ui.inspect(null); pick(body, ''); ui.mark('catalogo'); }, { class: 'm-no-movil' })),
    h('div.h-rueda', seen, h('div.m-sec', facts([[T('Precio', 'Price'), card.price && money(card.price, card.currency)], [T('Etiquetas', 'Tags'), card.tags.join(', ')]]), h('p', { style: 'white-space:pre-line;margin:8px 0 0' }, card.description || h('span.h-sub', { missing_listing: T('La carpeta no tiene ficha', 'The folder has no listing'), invalid_listing: T('La ficha no se puede leer', 'The listing cannot be read') }[card.listing_state] || T('Sin descripción', 'No description'))),
      card.description_truncated || card.tags_truncated ? h('div.h-sub', T('Ficha recortada para verla aquí', 'Listing shortened to fit here')) : null)),
    h('div.m-pie', h('span.m-sep'), btn(T('Preparar su venta', 'Prepare it for sale'), (e) => void sell(ui, id, e.currentTarget), { class: 'h-btn-1' })));
  photos(seen); if (!quiet) ui.show();
}
function photos(box) {
  const all = card.photos, now = all[state.photo = Math.min(state.photo, Math.max(0, all.length - 1))];
  if (!now) { box.replaceChildren(card.listing_state === 'imported' ? h('div.m-sec', h('hoard-preview', { uri: uriOf(card.id) })) : h('div.m-sec', h('div.h-sub', T('Sin fotos en este equipo', 'No photos on this computer')))); return; }
  const frame = (key, label) => { const [w, hh] = card.frames[key], lost = state.fit === 'cover' ? now.crop_percent?.[key] : 0; const spot = h('div', { style: `aspect-ratio:${w}/${hh}` });
    if (now.state === 'ok') { const img = h('img', { src: now.url, alt: `${card.title}, ${now.number}`, style: `object-fit:${state.fit}` }); img.onerror = () => { now.state = 'invalid'; photos(box); }; img.onload = () => { if (img.naturalWidth !== now.width || img.naturalHeight !== now.height) { now.state = 'changed'; photos(box); } }; spot.append(img); }
    return h('figure', spot, h('figcaption', label, h('br'), now.state !== 'ok' ? '' : lost ? T(`pierde un ${num(lost)} %`, `loses ${num(lost)}%`) : T('se ve entera', 'shows whole'))); };
  box.replaceChildren(h('div.m-cortes', frame('desktop', T('Ordenador', 'Desktop')), frame('mobile', T('Móvil', 'Phone'))), h('div', { style: 'padding:0 12px 10px' }, h('div.m-bajo', { style: 'margin-top:0' }, h('span', now.state === 'ok' ? `${now.width} × ${now.height}` : BAD[now.state]), seg(T('Encaje', 'Fit'), [['cover', T('Llenar', 'Fill')], ['contain', T('Entera', 'Whole')]], state.fit, (v) => { state.fit = v; photos(box); })),
    h('div.m-tira', all.map((p, i) => h('button', { type: 'button', 'aria-pressed': String(i === state.photo), title: p.name || BAD[p.state], style: 'cursor:pointer', onclick: () => { state.photo = i; photos(box); } }, p.state === 'ok' ? h('img', { src: p.url, alt: '' }) : h('span', { style: 'padding:0 8px' }, BAD[p.state]), h('span.num', p.number))), card.remaining ? h('span.h-sub', T(`y ${card.remaining} más`, `and ${card.remaining} more`)) : null)));
}
async function sell(ui, id, button) { const got = await busy(button, () => api('/api/launches', { product_id: id })); if (got) { ui.go(`lanzamiento-${got.launch.id}`); ui.refreshCounts(); } }
export const actions = (ui, target) => [{ id: 'sell', title: { es: 'Preparar su venta', en: 'Prepare it for sale' }, icon: 'plus', run: () => void sell(ui, decodeURIComponent(target.id)) }];
export const context = async () => ({ active_objects: state.id && card ? [{ kind: 'product', object_id: state.id, title: card.title }] : [], view: { catalog: { query: state.q, mode: state.mode, offset: state.offset, total: data?.total, ids: data?.items.map((x) => x.id), preview: state.id ? { id: state.id, photo: card?.photos[state.photo]?.number ?? null, fit: state.fit } : null } } });
