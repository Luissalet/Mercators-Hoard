"use strict";

(() => {
  const panel = document.querySelector("#campaign");
  const family = window.mercatorFamilyView;
  const output = document.querySelector("#campaign-origin");
  const status = document.querySelector("#campaign-status");
  const revisionForm = document.querySelector("#campaign-revision-form");
  const revisionStatus = document.querySelector("#campaign-revision-status");
  const findings = document.querySelector("#campaign-findings");
  const english = family.language === "en";
  const local = (spanish, englishText) => english ? englishText : spanish;
  let generation = 0;
  let current = null;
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

  function clear() {
    generation += 1;
    current = null;
    panel.hidden = true;
    output.replaceChildren();
    status.replaceChildren();
    revisionForm.reset();
    revisionForm.querySelector("button").disabled = false;
    revisionStatus.textContent = "";
    findings.replaceChildren();
    findings.hidden = true;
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

  window.mercatorCampaign = {show, clear, showReadingRevision};
})();
