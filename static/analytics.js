/* Uses the same handlers as the family API. Credentials remain in the service. */
(() => {
  const form = document.querySelector('#analytics-form'), status = document.querySelector('#analytics-status'), output = document.querySelector('#analytics-results');
  const comparisonLang = /(?:^|[?&])lang=en(?:&|$)/.test(location.search || '') ? 'en' : 'es';
  const local = (spanish, english) => comparisonLang === 'en' ? english : spanish;
  if (comparisonLang === 'en') {
    const section = document.querySelector('#analitica');
    section.lang = 'en';
    for (const element of section.querySelectorAll('[data-analytics-en]')) element.textContent = element.dataset.analyticsEn;
  }
  let revision = 0, requestId = 0, applied = null, repeatDraft = null;
  const fields = () => ({...Object.fromEntries(new FormData(form)), date_from: form.elements.date_from.value, date_to: form.elements.date_to.value});
  const query = () => {
    const values = fields();
    return {project: values.project, site_id: values.site_id,
      date_range: values.date_range === 'custom' ? [values.date_from, values.date_to] : values.date_range,
      metrics: ['visitors', 'pageviews'], dimensions: values.dimension ? [values.dimension] : []};
  };
  function syncDates() {
    const custom = form.elements.date_range.value === 'custom';
    document.querySelector('#analytics-custom-dates').hidden = !custom;
    document.querySelector('#analytics-date-note').hidden = !custom;
    for (const input of [form.elements.date_from, form.elements.date_to]) { input.disabled = !custom; input.required = custom; }
  }
  function invalidate() {
    revision++; applied = null; repeatDraft = null; output.replaceChildren(); syncDates();
    status.textContent = local('Consulta modificada. Pulsa Consultar y guardar, o abre las consultas guardadas.',
      'Query changed. Run and save it or view the saved queries.');
  }
  form.addEventListener('input', invalidate);
  form.addEventListener('change', invalidate);
  syncDates();
  window.mercatorCopilot?.register('analytics', {
    context() {
      if (location.hash !== '#analitica') return null;
      return {active_objects: [], view: {editor: {kind: 'analytics-query', object_id: null,
        fields: fields(), query: query()}, analytics: {applied, repeating: repeatDraft ? {id: repeatDraft.id, project: repeatDraft.project, origin: repeatDraft.origin, query: repeatDraft.query} : null}}};
    },
    refresh() {
      if (location.hash === '#analitica') void history();
    },
  });
  const node = (tag, text) => { const el = document.createElement(tag); if (text !== undefined) el.textContent = text; return el; };
  const comparisonLabels = {
    es: { title: 'Comparar capturas guardadas', earlier: 'Anterior', later: 'Posterior', delta: 'Cambio', metric: 'Métrica',
      scope: 'Los valores corresponden a las filas guardadas.',
      compare: 'Comparar capturas', comparing: 'Comparando capturas…',
      failed: 'No se han podido comparar. Elige dos capturas del mismo proyecto, sitio, origen y consulta.',
      empty: 'Aún no hay dos capturas comparables del mismo proyecto, sitio, origen y consulta.',
      noRows: 'Las dos capturas están vacías.', missing: 'Sin dato' },
    en: { title: 'Compare saved snapshots', earlier: 'Earlier', later: 'Later', delta: 'Change', metric: 'Metric',
      scope: 'Values come from the saved rows.', compare: 'Compare snapshots', comparing: 'Comparing snapshots…',
      failed: 'Could not compare. Choose two snapshots for the same project, site, source and query.',
      empty: 'There are no two comparable snapshots for the same project, site, source and query yet.',
      noRows: 'Both snapshots are empty.', missing: 'No data' },
  }[comparisonLang];
  const comparisonNumber = new Intl.NumberFormat(comparisonLang, {maximumFractionDigits: 8});

  function displayValue(value, signed = false) {
    if (value == null) return comparisonLabels.missing;
    if (typeof value === 'number') return (signed && value > 0 ? '+' : '') + comparisonNumber.format(value);
    if (typeof value === 'object') return JSON.stringify(value);
    return String(value);
  }

  function displayPeriod(period) {
    return Array.isArray(period) ? period.join(' – ') : period;
  }

  function showComparison(comparison, snapshots) {
    const labels = comparisonLabels;
    const panel = node('details');
    panel.lang = comparisonLang;
    panel.open = true;
    panel.append(node('summary', labels.title));
    if (snapshots.length > 1) {
      const chooser = node('form'), message = node('p'), button = node('button', labels.compare);
      chooser.className = 'analytics-compare-picker';
      message.setAttribute('role', 'status');
      const buildSelect = (label, selected) => {
        const wrapper = node('label', label), input = node('select');
        for (const snapshot of snapshots) {
          const option = node('option', [snapshot.query.site_id, displayPeriod(snapshot.query.date_range),
            new Date(snapshot.observed_at).toLocaleString(comparisonLang)].join(' · '));
          option.value = snapshot.id;
          input.append(option);
        }
        input.value = selected;
        wrapper.append(input);
        chooser.append(wrapper);
        return input;
      };
      const before = buildSelect(labels.earlier, comparison?.before_id || snapshots[1].id);
      const after = buildSelect(labels.later, comparison?.after_id || snapshots[0].id);
      button.type = 'submit';
      chooser.append(button, message);
      chooser.onsubmit = async event => {
        event.preventDefault();
        const generation = requestId, version = revision;
        const selection = new URLSearchParams({before_id: before.value, after_id: after.value});
        button.disabled = true;
        before.disabled = after.disabled = true;
        message.textContent = labels.comparing;
        try {
          const result = await request('/api/analytics/compare?' + selection);
          if (generation !== requestId || version !== revision) return;
          show(snapshots, result);
          if (applied) applied.comparison = {before_id: result.before_id, after_id: result.after_id};
          output.querySelector('summary')?.focus();
        } catch {
          if (generation === requestId && version === revision) message.textContent = labels.failed;
        } finally {
          button.disabled = false;
          before.disabled = after.disabled = false;
        }
      };
      panel.append(chooser);
    }
    if (!comparison) {
      panel.append(node('p', labels.empty));
      output.append(panel);
      return;
    }

    const earlier = snapshots.find(snapshot => snapshot.id === comparison.before_id);
    const later = snapshots.find(snapshot => snapshot.id === comparison.after_id);
    if (!earlier || !later) return;
    panel.append(node('p', labels.scope));
    const sources = node('dl');
    for (const [label, snapshot] of [[labels.earlier, earlier], [labels.later, later]]) {
      const observed = new Date(snapshot.observed_at).toLocaleString(comparisonLang);
      sources.append(node('dt', label), node('dd',
        `${snapshot.project} · ${snapshot.query.site_id} · ${displayPeriod(snapshot.query.date_range)} · ${observed} · ${snapshot.origin}`));
    }
    panel.append(sources);
    if (!comparison.rows.length) {
      panel.append(node('p', labels.noRows));
      output.append(panel);
      return;
    }

    const table = node('table'), wrap = node('div');
    wrap.className = 'table-wrap';
    table.setAttribute('aria-label', labels.title);
    const thead = node('thead'), head = node('tr');
    for (const label of [...later.query.dimensions, labels.metric, labels.earlier, labels.later, labels.delta]) {
      const title = node('th', label);
      title.scope = 'col';
      head.append(title);
    }
    thead.append(head);
    const tbody = node('tbody');
    for (const item of comparison.rows) {
      item.values.forEach((value, index) => {
        const row = node('tr');
        row.append(...item.dimensions.map(dimension => node('td', displayValue(dimension))));
        const metric = node('th', later.query.metrics[index]);
        metric.scope = 'row';
        row.append(metric, node('td', displayValue(value.before)), node('td', displayValue(value.after)),
          node('td', displayValue(value.change, true)));
        tbody.append(row);
      });
    }
    table.append(thead, tbody);
    wrap.append(table);
    panel.append(wrap);
    output.append(panel);
  }

  async function request(path, body) {
    const response = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await response.json(); if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`); return data;
  }
  function savedArgs(snapshot) {
    const {pagination = {}, ...body} = snapshot.query;
    return {...body, project: snapshot.project, page_size: pagination.limit ?? 1000, offset: pagination.offset ?? 0};
  }
  function repeatInfo(snapshot) {
    const info = node('p', `${local('Captura de partida', 'Source snapshot')}: ${snapshot.id} · ${snapshot.project} · ${local('Origen guardado', 'Saved source')}: ${snapshot.origin}`);
    info.className = 'table-note'; info.style.overflowWrap = 'anywhere'; return info;
  }
  function repeat(snapshot) {
    repeatDraft = snapshot;
    return work('repeat', async args => [await request('/api/analytics/query', args)], savedArgs(snapshot), snapshot);
  }
  function show(rows, comparison) {
    output.replaceChildren();
    if (!rows.length) { output.append(node('p', local('No hay consultas guardadas.', 'There are no saved queries.'))); return; }
    if (comparison !== undefined) showComparison(comparison, rows);
    for (const snapshot of rows) {
      const details = node('details'); details.open = rows.length === 1;
      details.append(node('summary',`${snapshot.project} · ${snapshot.query.site_id} · ${snapshot.observed_at}`));
      const identity = node('p', `${local('Consulta guardada', 'Saved query')}: ${snapshot.id}`); identity.style.overflowWrap = 'anywhere'; details.append(identity);
      details.append(node('p', `${local('Origen de la captura', 'Snapshot source')}: ${snapshot.origin} · ${local('Periodo', 'Period')}: ${displayPeriod(snapshot.query.date_range)}`));
      const wrap = node('div'); wrap.className = 'table-wrap'; const table = node('table');
      table.style.minWidth = `${(snapshot.query.dimensions.length + snapshot.query.metrics.length) * 120}px`;
      table.append(node('caption', local('Valores devueltos por Plausible', 'Values returned by Plausible')));
      const head = node('tr'); for (const name of [...snapshot.query.dimensions,...snapshot.query.metrics]) head.append(node('th',name));
      const thead = node('thead'); thead.append(head); table.append(thead); const tbody = node('tbody');
      for (const row of snapshot.response.results) { const tr = node('tr'); for (const value of [...row.dimensions,...row.metrics]) tr.append(node('td',displayValue(value))); tbody.append(tr); }
      table.append(tbody); wrap.append(table); details.append(wrap);
      const raw = node('details'); raw.append(node('summary', local('Consulta y respuesta completas', 'Full query and response'))); const pre = node('pre',JSON.stringify(snapshot,null,2)); pre.style.whiteSpace='pre-wrap'; pre.style.overflowWrap='anywhere'; raw.append(pre); details.append(raw);
      const download = node('button', local('Exportar JSON', 'Export JSON')); download.type='button'; download.onclick=()=>{ const url=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json'})); const a=node('a'); a.href=url; a.download=`plausible-${snapshot.id}.json`; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000); }; details.append(download);
      const again = node('button', local('Volver a consultar y guardar', 'Run and save again')); again.type = 'button'; again.className = 'batch-button'; again.onclick = () => void repeat(snapshot); details.append(again);
      const hint = node('p', local('Repetir consulta la fuente configurada actualmente. Los periodos relativos se evalúan de nuevo y las fechas fijas se conservan.',
        'Rerunning queries the current source. Relative periods are evaluated again and fixed dates are kept.'));
      hint.className = 'table-note'; details.append(hint); output.append(details);
    }
  }
  async function work(mode, read, submitted = query(), source = null) {
    const id = ++requestId, version = revision;
    if (mode !== 'repeat') repeatDraft = null;
    applied = null; output.replaceChildren();
    for (const button of form.querySelectorAll('button')) button.disabled = true;
    status.textContent = local('Consultando…', 'Loading…');
    try {
      const result = await read(submitted);
      if (id !== requestId || version !== revision) return;
      const rows = mode === 'history' ? result.snapshots : result;
      const comparison = mode === 'history' ? result.comparison : undefined;
      show(rows, comparison);
      if (source) output.append(repeatInfo(source));
      applied = {mode, project: submitted.project, ...(source ? {source_snapshot_id: source.id} : {}), snapshots: rows.map(row => ({id: row.id, query: row.query, observed_at: row.observed_at, origin: row.origin}))};
      if (comparison) applied.comparison = {before_id: comparison.before_id, after_id: comparison.after_id};
      status.textContent = mode === 'history'
        ? local('Últimas 20 consultas guardadas del proyecto.', 'Latest 20 saved queries for the project.')
        : mode === 'repeat' && !rows[0].added
          ? local('Consulta repetida. Coincide con una captura existente: se conservan su ID y fecha originales, sin crear otro registro.',
            'The query matched a saved snapshot. Its original ID and date were kept.')
          : local('Consulta completada y registrada.', 'Query run and saved.');
    } catch (error) {
      if (id === requestId && version === revision) {
        status.textContent = error.message;
        if (source) {
          output.append(repeatInfo(source));
          const retry = node('button', local('Reintentar consulta guardada', 'Retry saved query')); retry.type = 'button'; retry.className = 'batch-button'; retry.onclick = () => void repeat(source); output.append(retry);
        }
      }
    }
    finally { if (id === requestId) for (const button of form.querySelectorAll('button')) button.disabled = false; }
  }
  const history = () => work('history', submitted => request('/api/analytics/history?project=' + encodeURIComponent(submitted.project)));
  form.onsubmit = event => { event.preventDefault(); void work('query', async submitted => [await request('/api/analytics/query', submitted)]); };
  document.querySelector('#analytics-history').onclick = history;
  window.addEventListener('hashchange', () => {
    if (location.hash === '#analitica') void history();
    else invalidate();
  });
  if (location.hash === '#analitica') void history();
})();
