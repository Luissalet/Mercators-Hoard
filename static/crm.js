// Deals and companies: a table, its follow-ups, and each record with its history.
import { STAGE, T, api, area, arrows, ask, btn, busy, copyRef, day, dayKey, download, empty, far, h, iconBtn, input, later, loading, menu, money, num, pick, plural, ref, select, sure, thing, toast, when } from './ui.js';

const PAGE = 50, state = { q: '', stage: '', project: '', owner: '', company: null, offset: 0, id: null, kind: 'deal' };
let body = null, rows = null, record = null, companies = [];
const query = () => new URLSearchParams(Object.entries({ q: state.q, stage: state.stage, project: state.project, owner: state.owner, company_id: state.company?.id || '' }).filter(([, v]) => v));
const uriOf = (kind, id) => `hoard://mercator/crm/${kind}/${id}`;

export async function render(ui, view) {
  const people = view.id === 'empresas'; state.kind = people ? 'company' : 'deal'; state.offset = 0;
  const find = later(() => { state.offset = 0; void read(ui, view); }, 220), more = iconBtn('more', T('Más', 'More'), () => menu(more, [{ label: T('Exportar a CSV', 'Export to CSV'), run: () => void save('csv') }, { label: T('Exportar todo a JSON', 'Export everything to JSON'), run: () => void save('json') }]));
  const text = (key, label) => input(key, state[key], { placeholder: label, 'aria-label': label, style: 'width:120px', oninput: (e) => { state[key] = e.target.value; find(); } });
  body = h('div', { style: 'display:contents' });
  ui.main.replaceChildren(h('div.h-herr', input('q', state.q, { type: 'search', placeholder: people ? T('Filtrar empresas', 'Filter companies') : T('Filtrar oportunidades', 'Filter deals'), 'aria-label': T('Filtrar', 'Filter'), oninput: (e) => { state.q = e.target.value; find(); } }),
    people ? null : select('stage', [['', T('Todas las etapas', 'All stages')], ...Object.entries(STAGE)], state.stage, { 'aria-label': T('Etapa', 'Stage'), onchange: (e) => { state.stage = e.target.value; state.offset = 0; void read(ui, view); } }), text('project', T('Proyecto', 'Project')), text('owner', T('Responsable', 'Owner')),
    state.company && !people ? btn(state.company.name, () => { state.company = null; void render(ui, view); }, { icon: 'x', title: T('Ver todas las empresas', 'Show every company') }) : null, h('span.h-crece'), btn(people ? T('Nueva empresa', 'New company') : T('Nueva oportunidad', 'New deal'), () => void create(ui, view), { class: 'h-btn-1', icon: 'plus' }), more), body);
  body.replaceChildren(loading()); await read(ui, view);
  if (view.args.id === 'nueva') await create(ui, view); else if (view.args.id) await open(ui, view, view.args.id);
}
export const refresh = async (ui, view) => { if (!body?.isConnected) return; await read(ui, view); if (record && !record.dirty()) await open(ui, view, record.row.id, true); };

async function read(ui, view) {
  const mark = (read.mark = {}), args = query(), people = state.kind === 'company'; let sum;
  try { const page = new URLSearchParams(args); page.set('offset', state.offset); page.set('limit', PAGE); [rows, sum] = await Promise.all([api(`/api/crm?${page}`), api(`/api/crm/summary?${args}`)]); }
  catch (error) { if (mark === read.mark) body.replaceChildren(empty(error.message, btn(T('Reintentar', 'Retry'), () => void read(ui, view)))); return; }
  if (mark !== read.mark || !view.live()) return;
  const total = people ? rows.company_total : rows.deal_total, list = people ? rows.companies : rows.deals, today = dayKey(new Date());
  view.status = () => ui.status(people ? plural(total, 'empresa', 'empresas', 'company', 'companies') : plural(total, 'oportunidad', 'oportunidades', 'deal', 'deals'), ...(people ? [] : Object.entries(sum.currencies).flatMap(([c, v]) => [T(`Abierto ${money(v.open, c)}`, `Open ${money(v.open, c)}`), T(`Ponderado ${money(v.weighted, c)}`, `Weighted ${money(v.weighted, c)}`), T(`Ganado ${money(v.won, c)}`, `Won ${money(v.won, c)}`)])),
    total > PAGE ? h('span', btn(T('Anteriores', 'Previous'), () => { state.offset -= PAGE; void read(ui, view); }, { class: 'h-btn-0 h-btn-s', disabled: !state.offset }), `${state.offset + 1}–${state.offset + list.length}`, btn(T('Siguientes', 'Next'), () => { state.offset += PAGE; void read(ui, view); }, { class: 'h-btn-0 h-btn-s', disabled: state.offset + list.length >= total })) : null); view.status();
  if (!list.length) { body.replaceChildren(empty(args.size ? T('Nada coincide', 'Nothing matches') : people ? T('No hay empresas', 'No companies yet') : T('No hay oportunidades', 'No deals yet'), args.size ? null : btn(people ? T('Añadir una', 'Add one') : T('Añadir la primera', 'Add the first'), () => void create(ui, view)))); return; }
  const line = (x, cells) => h('tr', { tabindex: 0, 'data-fila': x.id, 'aria-selected': String(x.id === state.id), ...thing(x.ref, 'text', x.name || x.title), onclick: () => void open(ui, view, x.id), onkeydown: (e) => { if (e.key === 'Enter') void open(ui, view, x.id); } }, cells);
  if (people) { body.replaceChildren(h('div.h-rueda', arrows(h('table.h-tabla', h('thead', h('tr', [T('Empresa', 'Company'), T('Sector', 'Segment'), T('Proyecto', 'Project'), T('Responsable', 'Owner')].map((x) => h('th', x)))), h('tbody', list.map((x) => line(x, [h('td', x.name), h('td.flojo', x.segment), h('td.flojo', x.project), h('td.flojo', x.owner)]))))))); return; }
  const deal = (x) => line(x, [h('td', x.title), h('td.flojo', x.company_name), h('td.flojo', STAGE[x.stage]), h('td.h-num', money(x.amount, x.currency)), h('td', x.next_action), h(`td${x.due_on && x.due_on < today && !closed(x) ? '.m-peligro' : '.flojo'}`, x.due_on ? (Math.abs(new Date(x.due_on) - Date.now()) < 8 * 864e5 ? far(x.due_on) : day(x.due_on)) : '')]);
  const closed = (x) => ['won', 'lost', 'archived'].includes(x.stage), soon = dayKey(new Date(Date.now() + 7 * 864e5)); let left = [...list].sort((a, b) => (a.due_on || '9').localeCompare(b.due_on || '9'));
  const groups = [[T('Seguimiento vencido', 'Follow-up overdue'), (x) => !closed(x) && x.due_on && x.due_on < today], [T('Hoy', 'Today'), (x) => !closed(x) && x.due_on === today], [T('Próximos siete días', 'Next seven days'), (x) => !closed(x) && x.due_on && x.due_on <= soon], [T('Más adelante', 'Later'), (x) => !closed(x) && x.due_on], [T('Sin fecha', 'No date'), (x) => !closed(x)], [T('Cerradas', 'Closed'), () => true]];
  const out = []; for (const [label, test] of groups) { const mine = left.filter(test); left = left.filter((x) => !mine.includes(x)); if (mine.length) out.push(h('tr', h('th', { colspan: 6, scope: 'rowgroup' }, `${label} (${mine.length})`)), ...mine.map(deal)); }
  body.replaceChildren(h('div.h-rueda', arrows(h('table.h-tabla.m-tratos', h('thead', h('tr', h('th', T('Oportunidad', 'Deal')), h('th', T('Empresa', 'Company')), h('th', T('Etapa', 'Stage')), h('th.h-num', T('Importe', 'Amount')), h('th', T('Siguiente paso', 'Next step')), h('th', T('Para', 'Due')))), h('tbody', out)))));
}

async function save(kind) { try { const d = await api(`/api/crm/export?${query()}`); download(`mercator-crm.${kind}`, new Blob([kind === 'csv' ? `\ufeff${d.csv}` : JSON.stringify(d, null, 2)], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' })); } catch (error) { toast(error.message); } }
async function create(ui, view) {
  if (state.kind === 'deal') { ({ companies } = await api('/api/crm/companies')); if (!companies.length) { const got = await newCompany(); if (!got) return; companies = [got]; } }
  if (record?.dirty() && !(await leave())) return; state.id = null; pick(body, ''); record = new Record(ui, view, state.kind, { stage: 'lead', currency: 'EUR', amount: '', probability: 0, project: state.project, company_id: state.company?.id }); ui.show(); record.form.querySelector(state.kind === 'deal' ? '[name=title]' : '[name=name]').focus();
}
export async function newCompany() { const got = await ask({ title: T('Nueva empresa', 'New company'), action: T('Añadir', 'Add'), body: h('label.h-dato', h('span', T('Nombre', 'Name')), input('name', '', { required: true, maxlength: 200 })), submit: (d) => api('/api/crm/company', { name: d.get('name') }) }); return got?.company; }
const leave = () => sure(T('Hay cambios sin guardar', 'Unsaved changes'), T('Si sigues, se pierden.', 'They will be lost if you go on.'), T('Descartar', 'Discard'));
async function open(ui, view, id, quiet) {
  if (record?.dirty() && record.row.id !== id && !(await leave())) return;
  let row; const kind = state.kind;
  try { [row, companies] = await Promise.all([api(`/api/crm/get?${new URLSearchParams({ kind, id })}`), kind === 'deal' ? api('/api/crm/companies').then((x) => x.companies) : []]); }
  catch (error) { ui.inspect(ui.head(T('No está', 'Not here')), empty(T('Este registro ya no existe', 'This record no longer exists'))); if (!quiet) ui.show(); return; }
  if (!view.live()) return; state.id = id; pick(body, id); ui.mark(`${kind === 'deal' ? 'crm' : 'empresas'}/${id}`); record = new Record(ui, view, kind, row); if (!quiet) ui.show();
}

class Record {
  constructor(ui, view, kind, row) {
    Object.assign(this, { ui, view, kind, row });
    const line = (key, label, props = {}) => h('label.h-dato', h('span', label), input(key, row[key], { maxlength: 1000, 'data-proposal-path': key, ...props })), pickOne = (key, label, options, value) => h('label.h-dato', h('span', label), select(key, options, value, { 'data-proposal-path': key })), tall = (key, label, value, props) => h('label.m-alto', h('span', label), area(key, value, { 'data-proposal-path': key, ...props }));
    this.form = h('form.m-form', { oninput: () => this.touch(), onsubmit: (e) => { e.preventDefault(); void this.save(); }, onkeydown: (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); void this.save(); } } },
      kind === 'company' ? [line('name', T('Empresa', 'Company'), { required: true }), line('segment', T('Sector', 'Segment'))] : [line('title', T('Oportunidad', 'Deal'), { required: true }), pickOne('company_id', T('Empresa', 'Company'), companies.map((c) => [c.id, c.name]), row.company_id || companies[0]?.id), pickOne('stage', T('Etapa', 'Stage'), Object.entries(STAGE), row.stage),
        h('label.h-dato', h('span', T('Importe', 'Amount')), h('span', { style: 'display:grid;grid-template-columns:1fr 64px;gap:6px' }, input('amount', String(row.amount || '').replace('.', T(',', '.')), { inputmode: 'decimal', 'data-proposal-path': 'amount' }), input('currency', row.currency || 'EUR', { pattern: '[A-Z]{3}', maxlength: 3, required: true, 'aria-label': T('Moneda', 'Currency') }))), line('probability', T('Probabilidad %', 'Probability %'), { type: 'number', min: 0, max: 100, required: true }),
        line('next_action', T('Siguiente paso', 'Next step')), line('due_on', T('Para', 'Due'), { type: 'date' })],
      line('project', T('Proyecto', 'Project')), line('owner', T('Responsable', 'Owner')), line('people_ref', T('Persona', 'Person'), { placeholder: 'hoard://people/' }), line('source_ref', T('Origen', 'Source'), { placeholder: 'hoard://' }),
      kind === 'deal' ? tall('document_refs', T('Documentos, uno por línea', 'Documents, one per line'), (row.document_refs || []).join('\n'), { rows: 2, placeholder: 'hoard://' }) : null, tall('notes', T('Notas', 'Notes'), row.notes, { rows: 4, maxlength: 8000 }));
    this.base = this.values(); this.saver = btn(row.id ? T('Guardar', 'Save') : T('Añadir', 'Add'), () => void this.save(), { class: 'h-btn-1' });
    const more = iconBtn('more', T('Más', 'More'), () => menu(more, [kind === 'company' ? { label: T('Ver sus oportunidades', 'See its deals'), run: () => { state.company = { id: row.id, name: row.name }; state.q = ''; ui.go('crm'); } } : { label: T('Ver la empresa', 'See the company'), run: () => ui.go(`empresas/${row.company_id}`) }, kind === 'deal' && row.next_action ? { label: T('Apuntar el paso como compromiso', 'Record the step as a commitment'), run: () => void this.commit() } : null, copyRef(row.ref || uriOf(kind, row.id))]));
    const links = [row.people_ref, row.source_ref, ...(row.document_refs || [])].filter((x) => x?.startsWith('hoard://'));
    ui.inspect(ui.head(row.name || row.title || (kind === 'deal' ? T('Nueva oportunidad', 'New deal') : T('Nueva empresa', 'New company')), row.id && more, iconBtn('x', T('Cerrar', 'Close'), () => void this.close(), { class: 'm-no-movil' })),
      h('div.h-rueda', row.id ? h('hoard-proposal', { uri: row.ref }) : null, this.form, links.length ? h('div.m-sec', { style: 'border-top:1px solid var(--hoard-linea)' }, h('h3', T('Vinculado', 'Linked')), h('div.m-origen', links.map((x) => h('div', ref(x))))) : null, kind === 'deal' && row.id ? this.history() : null), h('div.m-pie', h('span.m-sep'), this.saver));
    this.touch(); customElements.whenDefined('hoard-proposal').then(() => window.hoardProposals?.watch?.(this.form, { uri: row.ref }));
  }
  values() { const v = Object.fromEntries(new FormData(this.form)); if (this.kind === 'deal') { v.probability = Number(v.probability); v.amount = v.amount.trim().replace(',', '.') || '0'; v.document_refs = v.document_refs.split('\n').map((x) => x.trim()).filter(Boolean); } return v; }
  changed() { return Object.fromEntries(Object.entries(this.values()).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(this.base[k]))); }
  dirty() { return this.form.isConnected && Object.keys(this.changed()).length > 0; }
  touch() { this.saver.disabled = !this.dirty() && Boolean(this.row.id); }
  async close() { if (this.dirty() && !(await leave())) return; record = null; state.id = null; pick(body, ''); this.ui.inspect(null); this.ui.mark(this.kind === 'deal' ? 'crm' : 'empresas'); }
  async save() {
    if (!this.form.reportValidity()) return;
    const got = await busy(this.saver, () => (this.row.id ? api('/api/crm/patch', { kind: this.kind, id: this.row.id, fields: this.changed() }) : api(`/api/crm/${this.kind}`, this.values()))); if (!got) return;
    this.base = this.values(); await read(this.ui, this.view); await open(this.ui, this.view, got[this.kind].id, true); this.ui.refreshCounts();
  }
  async commit() { try { const r = await api('/api/crm/share-followup', { id: this.row.id }); toast(T('Compromiso apuntado', 'Commitment recorded'), { label: T('Abrir', 'Open'), run: () => { const a = ref(r.ref); document.body.append(a); a.click(); a.remove(); } }); } catch (error) { toast(error.message); } }
  history() {
    const note = area('note', '', { rows: 2, placeholder: T('Qué se ha hablado', 'What was discussed'), 'aria-label': T('Anotar una conversación', 'Record a conversation') }), source = input('source_ref', '', { placeholder: 'hoard://' }), at = input('at', '', { type: 'datetime-local' }); let attempt = null;
    const add = btn(T('Anotar', 'Record'), async (e) => { if (!note.value.trim()) { note.focus(); return; } const f = { deal_id: this.row.id, note: note.value, source_ref: source.value.trim() }; if (at.value) { const d = new Date(at.value), z = -d.getTimezoneOffset(), p = (n) => String(Math.trunc(Math.abs(n))).padStart(2, '0'); f.observed_at = `${at.value}:00${z < 0 ? '-' : '+'}${p(z / 60)}:${p(z % 60)}`; }
      const print = JSON.stringify(f); if (attempt?.print !== print) attempt = { print, id: crypto.randomUUID() }; const got = await busy(e.currentTarget, () => api('/api/crm/activity', { ...f, request_id: attempt.id })); if (got) await open(this.ui, this.view, this.row.id, true); }, { class: 'h-btn-s' });
    const change = (text) => { let d; try { d = JSON.parse(text); } catch { return text; } const names = { stage: T('etapa', 'stage'), amount: T('importe', 'amount'), next_action: T('siguiente paso', 'next step'), due_on: T('fecha', 'date'), title: T('título', 'title'), probability: T('probabilidad', 'probability'), notes: T('notas', 'notes'), owner: T('responsable', 'owner'), project: T('proyecto', 'project') }; const say = (k, v) => (k === 'stage' ? STAGE[v] || v : v === '' || v == null ? T('vacío', 'empty') : Array.isArray(v) ? v.join(', ') : String(v));
      const pairs = Object.entries(d.changes || d).map(([k, v]) => [k, Array.isArray(v) && v.length === 2 ? v : v && typeof v === 'object' && !Array.isArray(v) ? [v.before ?? v.from ?? v.old, v.after ?? v.to ?? v.new] : [undefined, v]]);
      if (pairs.every(([, [before]]) => before === undefined || before === null)) return T('Creada', 'Created');
      return pairs.map(([k, two]) => (k === 'company_id' ? `${T('empresa', 'company')}: ${companies.find((c) => c.id === two[1])?.name || T('otra', 'another')}` : `${names[k] || k}: ${say(k, two[0])} → ${say(k, two[1])}`)).join('\n'); };
    return h('div.m-sec', h('h3', T('Conversaciones', 'Conversations')), h('div.m-form', { style: 'padding:0 0 12px' }, note, h('label.h-dato', h('span', T('Cuándo', 'When')), at), h('label.h-dato', h('span', T('De', 'From')), source), h('div', add)), h('ul.m-hist', (this.row.activities || []).map((a) => h('li', h('time', { datetime: a.observed_at, title: T(`Registrado ${when(a.recorded_at)}`, `Recorded ${when(a.recorded_at)}`) }, when(a.observed_at)), h(`p${a.kind === 'change' ? '.h-sub' : ''}`, a.kind === 'change' ? change(a.note) : a.note), a.source_ref ? ref(a.source_ref) : null))));
  }
}
export const context = async () => ({ active_objects: record?.row.id && record.form.isConnected ? [{ kind: `crm-${record.kind}`, object_id: record.row.id, title: record.row.name || record.row.title }] : [], view: { filters: Object.fromEntries(query()), editor: record?.form.isConnected ? { kind: `crm-${record.kind}`, object_id: record.row.id || null, dirty: record.dirty(), fields: record.changed() } : null } });
