// Shared pieces of the interface: words in two languages, elements, requests, dates and money, menus and notices.
const params = new URLSearchParams(location.search);
export const lang = params.get('lang') || localStorage.getItem('mercator-lang') || ((navigator.language || 'es').startsWith('es') ? 'es' : 'en');
export const T = (es, en) => (lang === 'en' ? en : es);
document.documentElement.lang = lang;
const locale = lang === 'en' ? 'en-GB' : 'es-ES';

export function h(spec, props, ...children) {
  if (props === null || typeof props !== 'object' || Array.isArray(props) || props instanceof Node) { children.unshift(props); props = {}; }
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style' || key === 'class') el.setAttribute(key, key === 'class' ? `${el.className} ${value}`.trim() : value);
    else if (key in el && !['list', 'form', 'type', 'width', 'height'].includes(key) && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(3).filter((c) => c !== undefined && c !== null && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}

const PATHS = {
  plus: 'M8 3v10M3 8h10', x: 'm4 4 8 8M12 4l-8 8', left: 'm10 3-5 5 5 5', right: 'm6 3 5 5-5 5', more: 'M3.5 8h.01M8 8h.01M12.5 8h.01', check: 'm3.5 8.5 3 3 6-7',
  dash: 'M4.5 8h7', light: 'M8 2.5a5.5 5.5 0 1 0 0 11zM8 2.5a5.5 5.5 0 0 1 0 11', grid: 'M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h4v4h-4z', list: 'M2.5 4h11M2.5 8h11M2.5 12h11',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.3 10.3l3.2 3.2', menu: 'M2.5 4.5h11M2.5 8h11M2.5 11.5h11', file: 'M4 2h5l3 3v9H4zM9 2v3h3', film: 'M2.5 3.5h11v9h-11zM6.5 6l3.5 2-3.5 2z',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', 'h-ic'); svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path'); path.setAttribute('d', PATHS[name]); svg.append(path);
  return svg;
}
export const btn = (label, onclick, props = {}) => h('button.h-btn', { type: 'button', onclick, ...props }, props.icon ? icon(props.icon) : null, label);
export const iconBtn = (name, label, onclick, props = {}) => h('button.h-btn.h-btn-0.h-btn-i', { type: 'button', title: label, 'aria-label': label, onclick, ...props }, icon(name));

export async function api(path, body) {
  let response;
  try {
    response = await fetch(path, body === undefined ? { cache: 'no-store' } : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new Error(T('Mercator no responde. Reintenta.', 'Mercator is not answering. Retry.')); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.ok === false) throw Object.assign(new Error(data.error || T('No se ha podido completar. Reintenta.', 'It could not be completed. Retry.')), { code: data.code, data });
  return data;
}
export async function upload(path, file) {
  const response = await fetch(`${path}?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || T('El archivo no ha entrado. Reintenta.', 'The file did not go in. Retry.'));
  return data;
}

// ---- figures, dates
export const num = (value, digits = 0) => (value == null ? '' : new Intl.NumberFormat(locale, { maximumFractionDigits: digits, useGrouping: 'always' }).format(Number(value)));
export function money(value, currency = 'EUR') {
  if (value === '' || value == null) return '';
  try { return new Intl.NumberFormat(locale, { style: 'currency', currency, useGrouping: 'always' }).format(Number(value)); } catch { return `${value} ${currency}`; }
}
export const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
// A stored moment with no zone is the hour the person wrote; one with a zone is an instant.
export const moment = (text) => (!text ? null : new Date(text.length <= 10 ? `${text}T00:00` : text));
export function day(text, { year } = {}) {
  const at = moment(text);
  if (!at || Number.isNaN(at.getTime())) return '';
  const far = year ?? at.getFullYear() !== new Date().getFullYear();
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', ...(far ? { year: 'numeric' } : {}) }).format(at).replace(/[,.]/g, '');
}
export const hour = (text) => (text && text.length > 10 ? new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(moment(text)) : '');
export const when = (text) => [day(text), hour(text)].filter(Boolean).join(', ');
export const month = (key) => { const text = new Intl.DateTimeFormat(locale, { month: 'short', year: '2-digit' }).format(new Date(`${key}-01T00:00`)); return text.replace('.', ''); };
export function far(text) {
  const at = moment(text); if (!at) return '';
  const days = Math.round((new Date(dayKey(at)) - new Date(dayKey(new Date()))) / 864e5);
  if (days === 0) return T('hoy', 'today'); if (days === 1) return T('mañana', 'tomorrow'); if (days === -1) return T('ayer', 'yesterday');
  return days < 0 ? T(`hace ${-days} días`, `${-days} days ago`) : T(`${days} días`, `${days} days`);
}
export const plural = (n, es, ess, en, ens) => `${num(n)} ${T(n === 1 ? es : ess, n === 1 ? en : ens)}`;
export const size = (bytes) => (bytes < 1e6 ? `${num(bytes / 1e3)} kB` : bytes < 1e9 ? `${num(bytes / 1e6, 1)} MB` : `${num(bytes / 1e9, 1)} GB`);

export const STATUS = { idea: T('Idea', 'Idea'), draft: T('Borrador', 'Draft'), scheduled: T('Programada', 'Scheduled'), published: T('Publicada', 'Published'), archived: T('Archivada', 'Archived') };
export const STAGE = { lead: T('Contacto', 'Lead'), qualified: T('Cualificada', 'Qualified'), proposal: T('Propuesta', 'Proposal'), negotiation: T('Negociación', 'Negotiation'), won: T('Ganada', 'Won'), lost: T('Perdida', 'Lost'), archived: T('Archivada', 'Archived') };

// ---- notices, menus, questions
export function toast(text, action) {
  const gestures = window.hoardGestures;
  if (gestures?.toast) return void gestures.toast(text, { actions: action ? [{ title: action.label, run: action.run }] : [] });
  document.querySelector('.m-toast')?.remove();
  const box = h('div.h-toast.h-suelto.m-toast', { role: 'status' }, text, action && btn(action.label, () => { box.remove(); action.run(); }, { class: 'h-btn-0 h-btn-s' }));
  document.body.append(box); setTimeout(() => box.remove(), 6000);
}
export const fail = (error) => toast(error.message || String(error));
export async function busy(button, work) {
  const label = button?.lastChild; const before = label?.textContent;
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  try { return await work(); } catch (error) { fail(error); return undefined; }
  finally { if (button?.isConnected) { button.disabled = false; button.removeAttribute('aria-busy'); if (label) label.textContent = before; } }
}
export function menu(anchor, rows) {
  document.querySelector('.m-menu')?.remove();
  const box = h('div.h-menu.h-suelto.m-menu', { role: 'menu' }, rows.filter(Boolean).map((row) => (row === '-' ? h('hr') :
    h('button.h-fila', { type: 'button', role: 'menuitem', disabled: row.off, onclick: () => { close(); row.run(); } }, h('span.h-crece', { class: row.danger ? 'm-peligro' : '' }, row.label), row.detail && h('small', row.detail)))));
  const close = () => { box.remove(); removeEventListener('pointerdown', outside, true); removeEventListener('keydown', keys, true); anchor.focus?.({ preventScroll: true }); };
  const outside = (event) => { if (!box.contains(event.target)) close(); };
  const keys = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step) { event.preventDefault(); const all = [...box.querySelectorAll('button:not(:disabled)')]; all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus(); }
  };
  document.body.append(box);
  const at = anchor.getBoundingClientRect(), mine = box.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(at.left, innerWidth - mine.width - 8))}px`;
  box.style.top = `${at.bottom + 4 + mine.height > innerHeight ? Math.max(8, at.top - mine.height - 4) : at.bottom + 4}px`;
  addEventListener('pointerdown', outside, true); addEventListener('keydown', keys, true);
  box.querySelector('button:not(:disabled)')?.focus();
}
/** A dialog with its own content. Resolves to what `submit` returns, or undefined when it is closed. */
export function ask({ title, body, action, submit, danger, wide }) {
  return new Promise((resolve) => {
    const back = document.activeElement;
    const error = h('div.h-error', { role: 'alert' });
    const go = h(`button.h-btn.${danger ? 'h-btn-x.h-lleno' : 'h-btn-1'}`, { type: 'submit' }, action);
    const form = h(`form.h-dialogo.h-suelto${wide ? '.m-ancho' : ''}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, onsubmit: async (event) => {
      event.preventDefault(); go.disabled = true; error.textContent = '';
      try { const value = await (submit ? submit(new FormData(form), form) : true); if (value !== false) done(value); }
      catch (problem) { error.textContent = problem.message; } finally { go.disabled = false; }
    } }, h('h2', title), body, error, h('div.h-pie', btn(T('Cancelar', 'Cancel'), () => done()), action && go));
    const veil = h('div.h-velo', { onclick: () => done() });
    const keys = (event) => {
      if (event.key === 'Escape') { event.stopPropagation(); done(); }
      if (event.key === 'Tab') { const all = [...form.querySelectorAll('a[href],button:not(:disabled),input,select,textarea')]; const edge = event.shiftKey ? all[0] : all.at(-1); if (document.activeElement === edge) { event.preventDefault(); (event.shiftKey ? all.at(-1) : all[0]).focus(); } }
    };
    function done(value) { form.remove(); veil.remove(); removeEventListener('keydown', keys, true); back?.focus?.({ preventScroll: true }); resolve(value); }
    addEventListener('keydown', keys, true);
    document.body.append(veil, form);
    (form.querySelector('[autofocus],input,select,textarea') || go).focus();
  });
}
export const sure = (title, text, action) => ask({ title, body: text, action, danger: true, submit: () => true });

// ---- fields
let fields = 0;
export function field(label, control, { error } = {}) {
  control.id ||= `m-${++fields}`;
  return [h('label.h-dato', { for: control.id }, h('span', label), control), error && h('div.h-error', error)];
}
export const input = (name, value, props = {}) => h('input.h-campo', { name, value: value ?? '', autocomplete: 'off', ...props });
export const area = (name, value, props = {}) => { const el = h('textarea.h-campo', { name, rows: 4, ...props }); el.value = value ?? ''; return el; };
export function select(name, options, value, props = {}) {
  const el = h('select.h-sel', { name, ...props }, options.map(([id, text]) => h('option', { value: id }, text)));
  el.value = value ?? options[0]?.[0] ?? ''; return el;
}
export const seg = (label, options, value, onchange) => {
  const box = h('div.h-seg', { role: 'group', 'aria-label': label }, options.map(([id, text]) => h('button', { type: 'button', 'aria-pressed': String(id === value), 'data-id': id, onclick: () => {
    for (const b of box.children) b.setAttribute('aria-pressed', String(b.dataset.id === id)); onchange(id); } }, text)));
  return box;
};
export const tabs = (options, value, onchange) => {
  const box = h('div.h-tabs', { role: 'tablist' }, options.map(([id, text]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === value), 'data-id': id, onclick: () => {
    for (const b of box.children) b.setAttribute('aria-selected', String(b.dataset.id === id)); onchange(id); } }, text)));
  return box;
};
export const empty = (text, ...actions) => h('div.h-vacio', h('b', text), actions);
export const loading = (text = T('Leyendo', 'Reading')) => h('div.h-vacio', h('span.h-carga', text));
export const facts = (rows) => h('dl.m-datos', rows.filter(([, value]) => value !== '' && value != null && value !== false).map(([name, value]) => h('div', h('dt', name), h('dd', value))));

/** Attributes that make a row a thing of the family: Space, Ctrl K, drag and tray. */
export const thing = (uri, type, title) => ({ 'data-hoard-thing': uri, 'data-hoard-type': type, 'data-hoard-title': title });
export async function copy(text, done = T('Copiado', 'Copied')) {
  try { await navigator.clipboard.writeText(text); }
  catch { const box = h('textarea', { style: 'position:fixed;opacity:0' }); box.value = text; document.body.append(box); box.select(); document.execCommand('copy'); box.remove(); }
  toast(done);
}
export const copyRef = (uri) => ({ label: T('Copiar dirección', 'Copy address'), run: () => copy(uri, T('Dirección copiada', 'Address copied')) });
/** An address of another app as a link that opens it there and takes its title. */
export function ref(uri, text, locator) {
  const link = h('a.m-ref', { href: uri + (locator ? `#${encodeURIComponent(locator)}` : ''), 'data-hoard-uri': uri, 'data-hoard-locator': locator }, text || uri.replace('hoard://', ''));
  customElements.whenDefined('hoard-links').then(() => { if (link.isConnected) window.hoardLinks.enhance(link.parentElement, { lang, describe: !text }); });
  return link;
}
export function download(name, blob) {
  const url = URL.createObjectURL(blob); h('a', { href: url, download: name }).click(); setTimeout(() => URL.revokeObjectURL(url), 2000);
}
/** Arrow keys move the selection of a table or list whose rows have tabindex 0. */
export function arrows(root) {
  root.addEventListener('keydown', (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -1e6, End: 1e6 }[event.key];
    const row = event.target.closest('[data-fila]');
    if (!step || !row || event.target !== row) return;
    const all = [...root.querySelectorAll('[data-fila]')]; const next = all[Math.max(0, Math.min(all.length - 1, all.indexOf(row) + step))];
    event.preventDefault(); next?.focus(); next?.click();
  });
  return root;
}
export function pick(root, uri) { for (const row of root.querySelectorAll('[data-fila]')) row.setAttribute('aria-selected', String(row.dataset.fila === String(uri))); }
export const later = (work, ms = 500) => { let timer; const run = (...args) => { clearTimeout(timer); timer = setTimeout(() => work(...args), ms); }; run.now = (...args) => { clearTimeout(timer); return work(...args); }; run.cancel = () => clearTimeout(timer); return run; };
export function chart(points, { height = 120, format = num, label = '' } = {}) {
  const ns = 'http://www.w3.org/2000/svg', W = 320, B = 18, top = Math.max(...points.map((p) => p.v), 1);
  const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', `0 0 ${W} ${height}`); svg.setAttribute('class', 'm-linea'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label);
  const t0 = points[0].t, t1 = points.at(-1).t; const x = (t) => 3 + (t - t0) / Math.max(1, t1 - t0) * (W - 6), y = (v) => height - B - v / top * (height - B - 14);
  const add = (tag, attrs, text) => { const el = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); if (text) el.textContent = text; svg.append(el); return el; };
  add('path', { d: `M${x(t0)} ${height - B}H${W - 3}`, class: 'eje' });
  add('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join(''), class: 'trazo' });
  for (const p of points) { const dot = add('circle', { cx: x(p.t), cy: y(p.v), r: 2.4 }); const title = document.createElementNS(ns, 'title'); title.textContent = `${format(p.v)}, ${p.label}`; dot.append(title); }
  add('text', { x: 3, y: 10 }, format(top)); add('text', { x: 3, y: height - 4 }, points[0].label); add('text', { x: W - 3, y: height - 4, 'text-anchor': 'end' }, points.at(-1).label);
  return svg;
}
