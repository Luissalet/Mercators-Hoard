"use strict";

(() => {
  const panel = document.querySelector("#campaign");
  const family = window.mercatorFamilyView;
  const output = document.querySelector("#campaign-origin");
  const status = document.querySelector("#campaign-status");
  const revisionForm = document.querySelector("#campaign-revision-form");
  const revisionStatus = document.querySelector("#campaign-revision-status");
  const findings = document.querySelector("#campaign-findings");
  const analysis = document.querySelector("#campaign-analysis");
  const analysisHome = analysis.parentElement;
  const dataset = document.querySelector("#campaign-dataset");
  const datasetForm = document.querySelector("#campaign-dataset-form");
  const datasetRange = document.querySelector("#campaign-dataset-range");
  const datasetAll = document.querySelector("#campaign-dataset-all");
  const datasetStatus = document.querySelector("#campaign-dataset-status");
  const datasetHistory = document.querySelector("#campaign-dataset-history");
  const datasetLinks = document.querySelector("#campaign-dataset-links");
  const projectStatus = document.querySelector("#campaign-project-status");
  const english = family.language === "en";
  const local = (spanish, englishText) => english ? englishText : spanish;
  let generation = 0;
  let current = null;
  let projectOptions = new Map();
  let datasetReceipts = [];
  let readingRange = null;
  panel.lang = family.language;
  document.querySelector("#campaign-title").textContent = local("Origen y revisiones", "Source and revisions");
  if (english) {
    for (const element of panel.querySelectorAll("[data-campaign-en]")) element.textContent = element.dataset.campaignEn;
  }

  function node(tag, label) {
    const element = document.createElement(tag);
    if (label !== undefined) element.textContent = label;
    return element;
  }

  function link(ref, label) {
    const anchor = node("a", label);
    anchor.href = ref.uri + (ref.locator ? "#" + encodeURIComponent(ref.locator) : "");
    anchor.dataset.hoardUri = ref.uri;
    if (ref.locator) anchor.dataset.hoardLocator = ref.locator;
    return anchor;
  }

  function render(data) {
    output.replaceChildren();
    if (data.source) {
      const source = node("p");
      source.append(link(data.source.origin, local("Abrir el origen de la entrega", "Open delivery source")));
      output.append(source);
    }
    if (!data.revisions.length) {
      output.append(node("p", local("Todavía no hay una revisión creativa vinculada.", "No creative revision is linked yet.")));
    }
    for (const revision of data.revisions) {
      const row = node("p");
      row.append(link(revision.creative, local("Abrir pieza · revisión ", "Open creative · revision ") + revision.creative.revision));
      if (revision.asset) row.append(" · ", link(revision.asset.file, local("Abrir archivo", "Open asset")));
      row.append(" · ", new Date(revision.effective_at).toLocaleString(family.language));
      output.append(row);
    }
    family.enhance(output, {describe: false});
    renderFindings(data.findings);
    datasetReceipts = data.datasets;
    renderDatasets();
    if (data.source?.project && !projectOptions.size) {
      const {project, scope} = data.source;
      projectOptions.set(project.uri, {ref: project, scope});
      datasetForm.elements.project.append(new Option(project.uri.split("/").at(-1), project.uri));
    }
  }

  function renderFindings(items) {
    findings.replaceChildren();
    findings.hidden = !items.length;
    if (!items.length) return;
    const title = local("Hallazgos de campaña", "Campaign findings");
    findings.setAttribute("aria-label", title);
    findings.append(node("h4", title));
    for (const item of items) {
      const finding = node("article"), links = node("div");
      finding.className = "campaign-finding";
      finding.dataset.finding = item.id;
      const from = new Date(item.period.from).toLocaleString(family.language);
      const until = new Date(item.period.until).toLocaleString(family.language);
      links.className = "campaign-finding-links";
      links.append(link(item.chart, local("Abrir gráfica", "Open chart")),
        link(item.figure.file, local("Abrir figura", "Open figure")),
        link(item.rows, local("Abrir filas · revisión ", "Open rows · revision ") + item.rows.revision));
      finding.append(node("h4", from + " – " + until), links);
      findings.append(finding);
    }
    family.enhance(findings, {describe: false});
  }

  function renderDatasets() {
    datasetLinks.replaceChildren();
    datasetHistory.hidden = !datasetReceipts.length;
    for (const receipt of datasetReceipts) {
      const row = node("article");
      row.className = "campaign-finding";
      renderDataset(row, receipt);
      datasetLinks.append(row);
    }
  }

  function renderDataset(row, receipt) {
    const summary = node("p"), links = node("div"), message = node("p");
    links.className = "campaign-finding-links";
    message.setAttribute("role", "status");
    if (receipt.status === "done") {
      links.append(link(receipt.result, local("Abrir conjunto de datos", "Open dataset")));
    } else {
      summary.append(local("Entrega pendiente. ", "Delivery pending. "));
      const check = node("button", local("Comprobar entrega", "Check delivery"));
      check.type = "button";
      check.className = "ghost";
      check.onclick = () => void checkDelivery(row, receipt, check, message);
      links.append(check);
    }
    if (receipt.coverage) {
      const {from, to, row_count: count} = receipt.coverage;
      const label = count === 1 ? local("1 lectura", "1 reading") : local(count + " lecturas", count + " readings");
      summary.append(label + " · " + formatRange(from, to));
    }
    if (receipt.table) links.append(link(receipt.table.file, local("Abrir tabla de lecturas", "Open readings table")));
    row.replaceChildren(summary, links, message);
    family.enhance(row, {describe: false});
  }

  async function checkDelivery(row, receipt, button, message) {
    const ticket = generation;
    button.disabled = true;
    message.textContent = local("Comprobando entrega…", "Checking delivery…");
    try {
      const response = await fetch("/api/posts/campaign/check-delivery", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({post_id: current, request_id: receipt.request_id}),
      });
      if (!response.ok) throw new Error("Could not check delivery");
      const saved = await response.json();
      if (ticket !== generation) return;
      if (saved.status === "done") {
        datasetReceipts = datasetReceipts.map(item => item.request_id === saved.request_id ? saved : item);
        const focus = document.activeElement === button;
        if (row.isConnected) renderDataset(row, saved);
        else renderDatasets();
        if (focus) row.querySelector("a")?.focus({preventScroll: true});
      } else {
        message.textContent = saved.status === "pending"
          ? local("El destino aún no ha confirmado la entrega.", "The destination has not confirmed the delivery yet.")
          : local("No se ha podido comprobar. Reintenta.", "Could not check the delivery. Retry.");
      }
    } catch {
      if (ticket === generation) message.textContent = local("No se ha podido comprobar. Reintenta.", "Could not check the delivery. Retry.");
    } finally {
      button.disabled = false;
    }
  }

  function formatRange(from, to) {
    const format = value => new Date(value).toLocaleString(family.language, {dateStyle: "medium", timeStyle: "medium"});
    return from === to ? format(from) : format(from) + " – " + format(to);
  }

  function selectReadings(range) {
    readingRange = range;
    datasetRange.textContent = range ? formatRange(range.from, range.to) : local("Todas las lecturas guardadas.", "All saved readings.");
    datasetAll.hidden = !range;
  }

  function openDataset(range, container) {
    container.append(analysis);
    selectReadings(range);
    datasetStatus.replaceChildren();
    dataset.open = true;
    const summary = dataset.querySelector("summary");
    summary.scrollIntoView({block: "nearest"});
    summary.focus({preventScroll: true});
  }

  function returnDataset() {
    if (analysis.parentElement === analysisHome) return;
    analysisHome.append(analysis);
    dataset.open = false;
    selectReadings(null);
  }

  async function loadProjects() {
    const ticket = generation, select = datasetForm.elements.project;
    projectStatus.textContent = local("Cargando proyectos…", "Loading projects…");
    try {
      const response = await fetch("/api/posts/campaign/projects");
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error("Projects unavailable");
      if (ticket !== generation) return;
      const wanted = select.value;
      for (const project of data.projects) projectOptions.set(project.ref.uri, project);
      select.replaceChildren(...[...projectOptions].map(([uri, project]) =>
        new Option(project.name || uri.split("/").at(-1), uri)));
      if (projectOptions.has(wanted)) select.value = wanted;
      projectStatus.textContent = projectOptions.size ? "" : local("No hay proyectos disponibles.", "No projects are available.");
    } catch {
      if (ticket !== generation) return;
      const retry = node("button", local("Reintentar", "Retry"));
      retry.type = "button";
      retry.className = "ghost";
      retry.onclick = () => void loadProjects();
      projectStatus.replaceChildren(local("No se han podido cargar los proyectos. ", "Could not load projects. "), retry);
    }
  }

  function clear() {
    generation += 1;
    returnDataset();
    current = null;
    panel.hidden = true;
    output.replaceChildren();
    status.replaceChildren();
    revisionForm.reset();
    revisionForm.querySelector("button").disabled = false;
    revisionStatus.textContent = "";
    findings.replaceChildren();
    findings.hidden = true;
    dataset.open = false;
    selectReadings(null);
    datasetForm.elements.project.replaceChildren();
    datasetForm.querySelector("button").disabled = false;
    projectStatus.replaceChildren();
    datasetStatus.replaceChildren();
    datasetLinks.replaceChildren();
    datasetHistory.hidden = true;
    projectOptions = new Map();
    datasetReceipts = [];
    document.querySelector("#campaign-revision").open = false;
  }

  async function show(postId) {
    clear();
    const ticket = generation;
    current = postId;
    panel.hidden = false;
    status.textContent = local("Cargando…", "Loading…");
    try {
      const response = await fetch("/api/posts/campaign?id=" + encodeURIComponent(postId));
      if (!response.ok) throw new Error("Campaign unavailable");
      const data = await response.json();
      if (ticket !== generation) return;
      status.textContent = "";
      render(data);
      const id = new URLSearchParams(location.search).get("finding");
      if (id) {
        const target = [...findings.querySelectorAll("[data-finding]")].find(row => row.dataset.finding === id);
        if (target) family.arrive(target, local("Hallazgo de campaña", "Campaign finding"));
        else status.textContent = local("Este hallazgo ya no está.", "This finding is no longer available.");
      }
    } catch {
      if (ticket !== generation) return;
      const retry = node("button", local("Reintentar", "Retry"));
      retry.type = "button";
      retry.className = "ghost";
      retry.onclick = () => void show(current);
      status.replaceChildren(local("No se ha podido cargar el origen. ", "Could not load the source. "), retry);
    }
  }

  function showReadingRevision(element, reading, revision) {
    element.replaceChildren();
    element.lang = family.language;
    if (!reading) return;
    if (revision) {
      element.append(link(revision.creative, local("Abrir revisión ", "Open revision ") + revision.creative.revision));
      family.enhance(element, {describe: false});
    } else element.textContent = local("Sin revisión vinculada para esta lectura.", "No revision linked to this reading.");
  }

  revisionForm.addEventListener("submit", async event => {
    event.preventDefault();
    const ticket = generation, fields = Object.fromEntries(new FormData(revisionForm));
    const effectiveAt = new Date(fields.effective_at).toISOString();
    const creative = {uri: fields.uri.trim(), revision: fields.revision.trim()};
    if (fields.locator.trim()) creative.locator = fields.locator.trim();
    const button = revisionForm.querySelector("button");
    button.disabled = true;
    revisionStatus.textContent = local("Guardando revisión…", "Saving revision…");
    try {
      const response = await fetch("/api/posts/campaign/revision", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({post_id: current, effective_at: effectiveAt, creative}),
      });
      if (!response.ok) throw new Error("Could not save revision");
      const data = await response.json();
      if (ticket !== generation) return;
      render(data);
      revisionForm.reset();
      revisionStatus.textContent = local("Revisión guardada.", "Revision saved.");
    } catch {
      if (ticket === generation) revisionStatus.textContent = local("No se ha podido guardar. Reintenta.", "Could not save it. Retry.");
    } finally {
      if (ticket === generation) button.disabled = false;
    }
  });

  dataset.addEventListener("toggle", () => { if (dataset.open) void loadProjects(); });
  datasetAll.addEventListener("click", () => selectReadings(null));
  datasetForm.addEventListener("submit", async event => {
    event.preventDefault();
    const ticket = generation, choice = projectOptions.get(datasetForm.elements.project.value);
    const button = datasetForm.querySelector("button");
    button.disabled = true;
    datasetStatus.textContent = local("Enviando lecturas…", "Sending readings…");
    try {
      const response = await fetch("/api/posts/campaign/send", {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({post_id: current, project: choice?.ref, scope: choice?.scope,
          readings: readingRange?.readings}),
      });
      if (!response.ok) throw new Error("Could not send readings");
      const receipt = await response.json();
      if (ticket !== generation) return;
      if (receipt.status === "done" || receipt.status === "pending") {
        datasetReceipts = [receipt, ...datasetReceipts.filter(row => row.request_id !== receipt.request_id)];
        renderDatasets();
      }
      const messages = {
        done: local("Conjunto de datos creado.", "Dataset created."),
        pending: local("Entrega guardada. Puedes comprobarla en el historial.", "Delivery saved. You can check it in the history."),
        missing_project: local("Elige el proyecto de destino.", "Choose the destination project."),
        no_readings: local("Añade alguna lectura antes de enviarla.", "Add a reading before sending it."),
        missing_readings: local("Alguna lectura seleccionada ya no está disponible. Abre otra vez la comparación.", "A selected reading is no longer available. Open the comparison again."),
        analysis_unavailable: local("El destino de análisis no ha confirmado la recepción. Reintenta.", "The analysis app has not confirmed receipt. Retry."),
      };
      datasetStatus.textContent = messages[receipt.status] || messages[receipt.code] ||
        local("No se ha podido enviar. Reintenta.", "Could not send readings. Retry.");
      if (receipt.status === "failed" && receipt.table) {
        datasetStatus.append(" ", link(receipt.table.file, local("Abrir tabla guardada", "Open saved table")));
        family.enhance(datasetStatus, {describe: false});
      }
    } catch {
      if (ticket === generation) datasetStatus.textContent = local("No se ha podido enviar. Reintenta.", "Could not send readings. Retry.");
    } finally {
      if (ticket === generation) button.disabled = false;
    }
  });

  window.mercatorCampaign = {show, clear, showReadingRevision, openDataset, returnDataset};
})();
