// Sales: months, products and each file that was imported.
import { T, api, ask, btn, copyRef, day, empty, facts, h, iconBtn, input, loading, menu, money, month, num, plural, select, sure, toast, when, fail } from './ui.js';

let shown = null, sums = null;
export async function render(ui, view) {
  ui.main.replaceChildren(loading()); const s = await api('/api/summary'); if (!view.live()) return; sums = s;
  const last = s.last_sales_import, coins = [...new Set(s.monthly_sales.map((r) => r.currency))];
  const tools = h('div.h-herr', h('b', T('Ventas', 'Sales')), h('span.h-crece'), last?.batch ? btn(T('Última importación', 'Last import'), () => void batch(ui, view, last.batch)) : null, btn(T('Importar CSV', 'Import CSV'), () => void bring(ui, view), { class: 'h-btn-1' }));
  const totals = new Map(); for (const r of s.product_sales) totals.set(r.currency, (totals.get(r.currency) || 0) + Number(r.income));
  view.status = () => ui.status(plural(s.sales_count, 'venta', 'ventas', 'sale', 'sales'), ...[...totals].map(([c, n]) => money(n, c)), last ? T(`Importadas ${day(last.imported_at)}`, `Imported ${day(last.imported_at)}`) : null); view.status();
  if (!s.sales_count) { ui.main.replaceChildren(tools, empty(T('Todavía no hay ventas', 'No sales yet'), btn(T('Importar el CSV de la tienda', 'Import the CSV from the shop'), () => void bring(ui, view)))); }
  else ui.main.replaceChildren(tools, h('div.h-rueda', coins.map((c) => { const rows = s.monthly_sales.filter((r) => r.currency === c).slice(-12), top = Math.max(...rows.map((r) => Number(r.income)), 1);
    return h('div.m-meses', { role: 'img', 'aria-label': T(`Ingresos por mes en ${c}`, `Monthly income in ${c}`) }, rows.map((r) => h('div', { title: plural(r.sales, 'venta', 'ventas', 'sale', 'sales') }, h('i', { style: `height:${Math.max(2, Number(r.income) / top * 86)}%`, 'data-v': num(r.income) }), h('span', month(r.month))))); }),
    h('table.h-tabla.m-ventas', h('thead', h('tr', h('th', T('Producto', 'Product')), h('th.h-num', T('Ventas', 'Sales')), h('th.h-num', T('Ingresos', 'Income')), h('th.h-num', T('Por venta', 'Per sale')))), h('tbody', s.product_sales.map((r) => h('tr', h('td', r.product), h('td.h-num', num(r.sales)), h('td.h-num', money(r.income, r.currency)), h('td.h-num.flojo', money(Number(r.income) / r.sales, r.currency))))))));
  if (view.args.batch || view.args.id) await batch(ui, view, view.args.batch || view.args.id);
}
export const refresh = render;

async function batch(ui, view, id) {
  let d; try { d = await api(`/api/sales/batch?${new URLSearchParams({ batch: id })}`); } catch (error) { ui.inspect(ui.head(T('Importación', 'Import')), empty(error.message)); ui.show(); return; }
  if (!view.live()) return; shown = d; ui.mark(`ventas/${id}`);
  let at = 0; const rows = h('tbody'), foot = h('span.h-crece'), back = btn(T('Anteriores', 'Previous'), () => { at -= 50; page(); }, { class: 'h-btn-s' }), next = btn(T('Siguientes', 'Next'), () => { at += 50; page(); }, { class: 'h-btn-s' });
  const page = () => { const lines = d.lines.slice(at, at + 50); rows.replaceChildren(...lines.map((l) => h('tr', h('td.flojo', day(l.sold_at)), h('td', l.product), h('td.h-num', money(l.amount, l.currency))))); foot.textContent = lines.length ? T(`${at + 1}–${at + lines.length} de ${num(d.count)}`, `${at + 1}–${at + lines.length} of ${num(d.count)}`) : ''; back.disabled = !at; next.disabled = at + 50 >= d.count; }; page();
  const more = iconBtn('more', T('Más', 'More'), () => menu(more, [copyRef(d.ref || `hoard://mercator/sale-batch/${id}`), '-', { label: T('Quitar esta importación', 'Undo this import'), danger: true, run: async () => {
    if (!(await sure(T('Quitar la importación', 'Undo the import'), T(`Se quitan sus ${d.count} ventas. El CSV original se puede volver a importar.`, `Its ${d.count} sales are removed. The original CSV can be imported again.`), T('Quitar', 'Remove')))) return;
    try { const r = await api('/api/sales/undo', { batch: id }); toast(plural(r.removed, 'venta quitada', 'ventas quitadas', 'sale removed', 'sales removed')); ui.mark('ventas'); view.args = {}; ui.inspect(null); await render(ui, view); } catch (error) { fail(error); } } }]));
  ui.inspect(ui.head(T('Importación', 'Import'), more, iconBtn('x', T('Cerrar', 'Close'), () => { shown = null; ui.inspect(null); ui.mark('ventas'); }, { class: 'm-no-movil' })), h('div.h-rueda', h('div.m-sec', facts([[T('Cuándo', 'When'), when(d.imported_at)], [T('Origen', 'Source'), d.source], [T('Filas leídas', 'Rows read'), num(d.rows)], [T('Ventas nuevas', 'New sales'), num(d.count)], [T('Importe', 'Amount'), d.by_currency.map((c) => money(c.income, c.currency)).join(', ')]])), d.count ? h('table.h-tabla', h('thead', h('tr', h('th', T('Fecha', 'Date')), h('th', T('Producto', 'Product')), h('th.h-num', T('Importe', 'Amount')))), rows) : h('div.m-sec', h('div.h-sub', T('Todas estaban ya registradas', 'All of them were already there')))), d.count > 50 ? h('div.m-pie', back, foot, next) : null);
  ui.show();
}

export function header(text) {
  const line = text.replace(/^\uFEFF/, '').split(/\r?\n/)[0] || '', by = (line.match(/;/g) || []).length > (line.match(/,/g) || []).length ? ';' : ','; const cells = []; let value = '', quoted = false;
  for (let i = 0; i < line.length; i += 1) { const c = line[i]; if (c === '"' && quoted && line[i + 1] === '"') { value += '"'; i += 1; } else if (c === '"') quoted = !quoted; else if (c === by && !quoted) { cells.push(value.trim()); value = ''; } else value += c; }
  return [...cells, value.trim()];
}
const GUESS = { date: /fecha|date|sold|venta/i, product: /producto|product|design|diseño|model|modelo|nombre|name/i, amount: /ingreso|revenue|earning|net|amount|importe|precio|price/i, currency: /moneda|currency|divisa/i, id: /^id$|order|pedido|transaction|transacci/i };
async function bring(ui, view) {
  let csv = ''; const map = h('div.m-form', { style: 'padding:8px 0 0' }), names = { date: T('Fecha', 'Date'), product: T('Producto', 'Product'), amount: T('Importe', 'Amount'), currency: T('Moneda', 'Currency'), id: T('Pedido', 'Order') };
  const file = input('file', '', { type: 'file', accept: '.csv,text/csv', onchange: async () => { const f = file.files[0]; if (!f) return; if (f.size > 5e6) { map.replaceChildren(h('div.h-error', T('El archivo pasa de 5 MB', 'The file is over 5 MB'))); return; } csv = await f.text(); const cols = header(csv);
    map.replaceChildren(...Object.entries(names).map(([k, label]) => h('label.h-dato', h('span', label), select(k, [['', k === 'currency' ? T('No está, son euros', 'Not there, use euros') : k === 'id' ? T('No está', 'Not there') : T('Elige una columna', 'Choose a column')], ...cols.map((c) => [c, c])], cols.find((c) => GUESS[k].test(c)) || '')))); } });
  const got = await ask({ title: T('Importar ventas', 'Import sales'), action: T('Importar', 'Import'), body: [file, map], submit: (d) => { if (!csv) throw new Error(T('Elige un archivo CSV', 'Choose a CSV file')); const columns = Object.fromEntries(Object.keys(names).map((k) => [k, d.get(k) || ''])); if (!columns.date || !columns.product || !columns.amount) throw new Error(T('Faltan la fecha, el producto o el importe', 'Date, product or amount is missing')); return api('/api/sales/import', { csv, columns }); } });
  if (got) { toast([plural(got.added, 'venta nueva', 'ventas nuevas', 'new sale', 'new sales'), got.duplicates && T(`${got.duplicates} ya estaban`, `${got.duplicates} already there`)].filter(Boolean).join(', ')); view.args = {}; await render(ui, view); if (got.batch) await batch(ui, view, got.batch); }
}
export const context = async () => ({ view: { sales: { count: sums?.sales_count, last_batch: sums?.last_sales_import?.batch }, sales_batch: shown ? { batch: shown.batch, count: shown.count } : null } });
