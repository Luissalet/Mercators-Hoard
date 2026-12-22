// The frame: sections on the left, the section in the middle, what is chosen on the right. Addresses made by the old
// pages (/publicacion, /websites, ?crm=, ?batch=, ?catalog_preview=) land in the same places.
import { T, api, btn, h, icon, iconBtn, lang, menu, num, plural, toast, when } from './ui.js';
import * as launches from './launches.js';
import * as series from './series.js';
import * as posts from './posts.js';
import * as catalog from './catalog.js';
import * as sales from './sales.js';
import * as crm from './crm.js';
import * as sites from './sites.js';
import * as visits from './visits.js';
import * as projects from './projects.js';

const SECTIONS = [
  { title: '', items: [['lanzamientos', T('Lanzamientos', 'Launches'), launches], ['publicaciones', T('Publicaciones', 'Posts'), posts], ['catalogo', T('Catálogo', 'Catalogue'), catalog], ['ventas', T('Ventas', 'Sales'), sales]] },
  { title: T('Clientes', 'Clients'), items: [['crm', T('Oportunidades', 'Deals'), crm], ['empresas', T('Empresas', 'Companies'), crm], ['formularios', T('Formularios', 'Form inbox'), sites]] },
  { title: T('Web', 'Web'), items: [['webs', T('Páginas', 'Sites'), sites], ['analitica', T('Visitas', 'Visits'), visits], ['proyectos', T('Proyectos', 'Projects'), projects]] },
];
const VIEWS = new Map(SECTIONS.flatMap((s) => s.items).map(([id, title, module]) => [id, { id, title, module }]));
const app = document.getElementById('app');
const side = h('aside.h-lateral.h-panel', { 'aria-label': T('Secciones', 'Sections') });
const main = h('main.h-centro', { id: 'centro' });
const panel = h('aside.h-inspector.h-panel', { 'aria-label': T('Detalle', 'Details') });
const foot = h('footer.h-estado.h-barra.h-abajo');
const bottom = h('nav.m-abajo', { 'aria-label': T('Secciones', 'Sections') });
let current = null, counts = {};

/** What a view uses to draw itself. `inspect(null)` closes the panel. */
export const ui = {
  main, panel,
  inspect(...content) {
    const on = content.length && content[0] !== null;
    app.dataset.sin = on ? '' : 'inspector';
    if (!on) { delete app.dataset.ve; panel.replaceChildren(); } else panel.replaceChildren(...content.flat().filter(Boolean));
  },
  /** On a phone the panel covers the section; choosing something shows it. */
  show() { if (matchMedia('(max-width:760px)').matches) app.dataset.ve = 'inspector'; },
  back() { delete app.dataset.ve; },
  title(text) { document.title = text ? `${text} – Mercator` : 'Mercator'; },
  head: (title, ...extra) => h('div.h-panel-cab', iconBtn('left', T('Volver', 'Back'), () => ui.back(), { class: 'm-solo-movil' }), h('b', { title }, title), extra),
  status(...parts) { foot.replaceChildren(...parts.filter(Boolean).map((p) => h('span', p)), h('span.h-crece'), ...shared()); },
  go(hash, replace) { const url = `/${lang === 'en' && new URLSearchParams(location.search).get('lang') ? '?lang=en' : ''}#${hash}`; history[replace ? 'replaceState' : 'pushState'](null, '', url); void route(); },
  /** The address follows what is chosen without drawing the section again. */
  mark(hash) { const url = `/${location.search.includes('lang=en') ? '?lang=en' : ''}#${hash}`; if (location.pathname + location.search + location.hash !== url) history.replaceState(null, '', url); },
  refreshCounts: () => void count(),
};

function shared() {
  const late = counts.late ? h('button.h-btn.h-btn-0.h-btn-s', { type: 'button', onclick: () => ui.go('publicaciones/lista') }, plural(counts.late, 'publicación atrasada', 'publicaciones atrasadas', 'overdue post', 'overdue posts')) : null;
  const due = counts.due ? h('button.h-btn.h-btn-0.h-btn-s', { type: 'button', onclick: () => ui.go('crm') }, plural(counts.due, 'seguimiento vencido', 'seguimientos vencidos', 'follow-up overdue', 'follow-ups overdue')) : null;
  return [late, due].filter(Boolean);
}

function drawSide() {
  side.replaceChildren(...SECTIONS.map((section) => h('section', section.title && h('h2', section.title), section.items.map(([id, title]) =>
    h('button.h-fila', { type: 'button', 'aria-current': String(current?.id === id), onclick: () => ui.go(id) }, h('span.h-crece', title), counts[id] ? h('small', num(counts[id])) : null)))));
  const first = ['lanzamientos', 'publicaciones', 'crm'];
  bottom.replaceChildren(...first.map((id) => h('button', { type: 'button', 'aria-current': String(current?.id === id), onclick: () => ui.go(id) }, VIEWS.get(id).title)),
    h('button', { type: 'button', 'aria-current': String(!first.includes(current?.id)), onclick: () => { app.dataset.ve = app.dataset.ve === 'lateral' ? '' : 'lateral'; } }, T('Más', 'More')));
}

async function count() {
  const [all, queue, deals, inbox] = await Promise.all([api('/api/launches').catch(() => null), api('/api/posts/queue').catch(() => null), api('/api/crm/summary').catch(() => null), sites.waiting().catch(() => 0)]);
  counts = { lanzamientos: all?.launches.filter((l) => l.status === 'preparing').length, publicaciones: queue && queue.overdue.count + queue.upcoming.count, late: queue?.overdue.count, crm: deals && Object.entries(deals.stages).reduce((n, [stage, value]) => n + (['won', 'lost', 'archived'].includes(stage) ? 0 : value), 0), due: deals?.followups.overdue.count, formularios: inbox };
  drawSide();
  current?.status?.();
}

function header() {
  const theme = () => { const light = document.documentElement.dataset.theme === 'light'; if (light) delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = 'light'; localStorage.setItem('hoard-theme', light ? 'dark' : 'light'); };
  const search = h('button.h-btn.m-buscar', { type: 'button', onclick: () => window.hoardGestures?.palette?.() ?? toast(T('La paleta aún se está cargando', 'The palette is still loading')) }, icon('search'), T('Buscar o hacer', 'Search or do'), h('kbd.h-tecl', 'Ctrl K'));
  const more = iconBtn('more', T('Más', 'More'), () => menu(more, [
    { label: lang === 'en' ? 'Español' : 'English', run: () => { localStorage.setItem('mercator-lang', lang === 'en' ? 'es' : 'en'); const url = new URL(location.href); url.searchParams.delete('lang'); location.href = url; location.reload(); } },
    { label: T('Traer fichas de Vulcan', 'Bring listings from Vulcan'), run: () => void catalog.fromVulcan().then(() => current?.module.render(ui, current)) },
  ]));
  return h('header.h-barra.h-arriba', h('button.m-marca', { type: 'button', onclick: () => ui.go('lanzamientos') }, h('i.h-canal'), 'Mercator'), search, iconBtn('light', T('Claro u oscuro', 'Light or dark'), theme), more);
}

// ---- addresses
function where() {
  const query = new URLSearchParams(location.search), hash = decodeURIComponent(location.hash.slice(1));
  const post = hash.match(/^post-(\d+)$/), launch = hash.match(/^lanzamiento-(\d+)$/), several = hash.match(/^serie-([a-f0-9]{12})$/);
  if (several) return ['lanzamientos', { series: several[1] }];
  if (launch) return ['lanzamientos', { id: Number(launch[1]) }];
  if (post) return ['publicaciones', { id: Number(post[1]), metrics: query.get('view') === 'metrics', from: query.get('compare_from'), to: query.get('compare_to'), finding: query.get('finding') }];
  if (query.get('batch')) return ['ventas', { batch: query.get('batch') }];
  if (query.get('catalog_preview')) return ['catalogo', { id: query.get('catalog_preview') }];
  const row = query.get('crm')?.match(/^(company|deal)-([a-f0-9]{32})$/);
  if (row) return [row[1] === 'deal' ? 'crm' : 'empresas', { id: row[2] }];
  if (query.get('receipt')) return ['formularios', { site: query.get('site'), source: query.get('source'), reference: query.get('receipt') }];
  if (query.get('site')) return ['webs', { id: query.get('site') }];
  const [name, sub, id] = hash.split('/');
  if (VIEWS.has(name)) return [name, { sub, id: id ?? (['lista', 'tablero', 'resultados', 'calendario'].includes(sub) ? undefined : sub) }];
  if (location.pathname.startsWith('/publicacion')) return ['publicaciones', {}];
  if (location.pathname.startsWith('/websites')) return ['webs', {}];
  return [hash === 'productos' ? 'catalogo' : 'lanzamientos', {}];
}

let turn = 0;
async function route() {
  const mine = ++turn, [id, args] = where();
  const view = VIEWS.get(id);
  delete app.dataset.ve;
  current = { ...view, args, status: null, live: () => mine === turn };
  drawSide(); ui.title(view.title); ui.inspect(null); ui.status();
  try { await view.module.render(ui, current); }
  catch (error) { if (mine === turn) main.replaceChildren(h('div.h-vacio', h('b', error.message), btn(T('Reintentar', 'Retry'), () => void route()))); }
}
addEventListener('popstate', () => void route());

// ---- the rest of the family
window.hoardGestures = Object.assign(window.hoardGestures || {}, {
  ctrlK: true,
  open(target) {
    const go = { launch: `lanzamiento-${target.id}`, series: `serie-${target.id}`, post: `post-${target.id}`, product: `catalogo/${encodeURIComponent(target.id)}`, website: `webs/${target.id}`, 'sale-batch': `ventas/${target.id}` }[target.kind];
    if (target.app !== 'mercator') return false;
    if (go) { ui.go(go); return true; }
    if (target.kind === 'crm') { const [kind, id] = decodeURIComponent(target.id).split('/'); ui.go(`${kind === 'deal' ? 'crm' : 'empresas'}/${id}`); return true; }
    return false;
  },
  actions: (things) => [
    ...(things.length ? [] : [
      { id: 'launch', title: { es: 'Preparar un lanzamiento', en: 'Prepare a launch' }, icon: 'plus', keywords: 'vender publicar nuevo sell new', run: () => void launches.create(ui) },
      { id: 'folder', title: { es: 'Preparar una carpeta de piezas', en: 'Prepare a folder of pieces' }, icon: 'plus', keywords: 'vender fotos ficha serie stl 3mf sell photos', run: () => void series.prepare(ui) },
      { id: 'post', title: { es: 'Nueva publicación', en: 'New post' }, icon: 'plus', keywords: 'escribir reel', run: () => ui.go('publicaciones/nueva') },
      { id: 'deal', title: { es: 'Nueva oportunidad', en: 'New deal' }, icon: 'plus', keywords: 'cliente venta client', run: () => ui.go('crm/nueva') },
      ...[...VIEWS.values()].map((v) => ({ id: `go-${v.id}`, title: v.title, group: { es: 'Ir a', en: 'Go to' }, icon: 'go', run: () => ui.go(v.id) })),
    ]),
    ...(things.length === 1 && things[0].app === 'mercator' ? { launch: launches, post: posts, product: catalog }[things[0].kind]?.actions?.(ui, things[0]) ?? [] : []),
    ...(things.length && things.every((x) => x.app !== 'mercator') ? [{ id: 'sell', title: { es: 'Preparar su venta', en: 'Prepare it for sale' }, icon: 'plus', run: () => void launches.from(ui, things) }] : []),
    ...(things.length && things.every((x) => /^hoard:\/\/vulcan\/model\/\d+$/.test(x.uri)) ? [{ id: 'sell-photos', title: { es: 'Hacer sus fotos y su ficha de venta', en: 'Make its photos and its listing' }, icon: 'plus', run: () => void series.prepare(ui, { ids: things.map((x) => Number(x.uri.split('/').at(-1))), names: things.map((x) => x.title) }) }] : []),
  ],
});
window.hoardCopilot = {
  async context(base) {
    const now = await current?.module.context?.(current) ?? {};
    return { active_objects: [], ...now, view: { ...(base.view || {}), page: location.pathname + location.hash, section: current?.id, ...(now.view || {}) } };
  },
  onTurnEnd() { void count(); if (!document.querySelector('[role=dialog]')) current?.module.refresh?.(ui, current); },
};
document.addEventListener('hoard-proposal-applied', () => { void count(); current?.module.refresh?.(ui, current); });
document.addEventListener('hoard-converted', () => { void count(); current?.module.refresh?.(ui, current); });
addEventListener('pointermove', (event) => { const b = event.target.closest?.('.h-btn'); if (b) b.style.setProperty('--x', `${event.clientX - b.getBoundingClientRect().x}px`); }, { passive: true });
addEventListener('keydown', (event) => { if (event.key === 'Escape' && app.dataset.ve) ui.back(); });

app.dataset.sin = 'inspector';
app.append(header(), side, main, panel, foot, bottom);
void route(); void count();
