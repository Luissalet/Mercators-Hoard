"use strict";

(() => {
  const panel = document.querySelector("#campaign");
  const family = window.mercatorFamilyView;
  const output = document.querySelector("#campaign-origin");
  const status = document.querySelector("#campaign-status");
  const english = family.language === "en";
  const local = (spanish, englishText) => english ? englishText : spanish;
  let generation = 0;
  let current = null;
  panel.lang = family.language;
  document.querySelector("#campaign-title").textContent = local("Origen y revisiones", "Source and revisions");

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
      output.append(row);
    }
    family.enhance(output, {describe: false});
  }

  function clear() {
    generation += 1;
    current = null;
    panel.hidden = true;
    output.replaceChildren();
    status.replaceChildren();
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
    } catch {
      if (ticket !== generation) return;
      const retry = node("button", local("Reintentar", "Retry"));
      retry.type = "button";
      retry.className = "ghost";
      retry.onclick = () => void show(current);
      status.replaceChildren(local("No se ha podido cargar el origen. ", "Could not load the source. "), retry);
    }
  }

  window.mercatorCampaign = {show, clear};
})();
