// Use of the published apps: accounts and requests, read from their services.
import { T, api, btn, busy, empty, h, loading, num, plural, when } from './ui.js';

const READ = [['supabase', 'users_total', T('Cuentas', 'Accounts')], ['supabase', 'signups_30d', T('Altas en 30 días', 'Sign-ups in 30 days')], ['cloudflare', 'requests_7d', T('Peticiones en 7 días', 'Requests in 7 days')], ['cloudflare', 'errors_7d', T('Errores en 7 días', 'Errors in 7 days')]];
const SOURCE = { supabase: 'Supabase', cloudflare: 'Cloudflare' };
export async function render(ui, view) {
  ui.main.replaceChildren(loading()); const s = await api('/api/summary'); if (!view.live()) return;
  const state = (p, src) => s.statuses.find((x) => x.project === p && x.source === src), good = s.statuses.filter((x) => x.state === 'ok').length;
  const read = btn(T('Leer ahora', 'Read now'), async () => { if (await busy(read, () => api('/api/refresh', {}))) await render(ui, view); }, { class: 'h-btn-1' });
  const cell = (p, [src, metric]) => { const past = s.history.filter((r) => r.project === p && r.source === src && r.metric === metric), now = s.metrics.find((r) => r.project === p && r.source === src && r.metric === metric), prev = past.at(-2); if (!now || state(p, src)?.state !== 'ok') return h('td.h-num.flojo'); const d = prev ? now.value - prev.value : 0;
    return h('td.h-num', { title: prev ? T(`Antes ${num(prev.value)}, ${when(prev.observed_at)}`, `Before ${num(prev.value)}, ${when(prev.observed_at)}`) : '' }, num(now.value), d ? h('span.h-sub', ` ${d > 0 ? '+' : ''}${num(d)}`) : ''); };
  ui.main.replaceChildren(h('div.h-herr', h('b', T('Proyectos', 'Projects')), h('span.h-crece'), read), s.projects.length ? h('div.h-rueda', h('table.h-tabla', h('thead', h('tr', h('th', T('Proyecto', 'Project')), READ.map(([, , label]) => h('th.h-num', label)))), h('tbody', s.projects.map((p) => h('tr', h('td', { title: p.worker }, p.name), READ.map((r) => cell(p.id, r)))))),
    h('table.h-tabla', h('caption', T('De dónde se lee', 'Where it is read from')), h('thead', h('tr', h('th', T('Servicio', 'Service')), h('th', T('Proyecto', 'Project')), h('th', T('Estado', 'Status')), h('th', T('Leído', 'Read')))), h('tbody', s.projects.flatMap((p) => Object.keys(SOURCE).map((src) => { const x = state(p.id, src); return h('tr', h('td', SOURCE[src]), h('td', p.name), h(`td${x?.state === 'error' ? '.m-peligro' : '.flojo'}`, { title: x?.detail || '' }, x?.state === 'ok' ? T('Conectado', 'Connected') : x?.detail || T('Sin leer todavía', 'Not read yet')), h('td.flojo', x?.checked_at ? when(x.checked_at) : '')); }))))) : empty(T('No hay proyectos', 'No projects')));
  view.status = () => ui.status(plural(s.projects.length, 'proyecto', 'proyectos', 'project', 'projects'), T(`${good} de ${s.projects.length * 2} fuentes conectadas`, `${good} of ${s.projects.length * 2} sources connected`)); view.status();
}
export const refresh = render;
export const context = async () => ({ view: { projects: true } });
