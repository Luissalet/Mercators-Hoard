(() => {
  const language = new URLSearchParams(location.search).get("lang") === "en" ? "en" : document.documentElement.lang;
  const labels = {
    es: { missing: "Este elemento ya no está.", arrived: "Abierto desde la familia", list: "Volver a la lista",
      failed: "No se ha podido abrir este elemento. Reintenta.", retry: "Reintentar", loading: "Cargando…",
      reading: "Publicación", edit: "Editar publicación", related: "Relacionado", slow: "Sigue buscando…",
      stopped: "La memoria central no está en marcha.", memoryError: "La memoria central no ha podido contestar.",
      caption: "Texto", notes: "Notas", media: "Medio", copy: "Copiar dirección", copied: "Dirección copiada.",
      copyFailed: "No se ha podido copiar la dirección.", batch: "Ventas añadidas por la importación",
      shareCard: "Guardar en la memoria central", sharing: "Guardando en la memoria central…",
      shared: "Ficha guardada en la memoria central.", shareQueued: "Ficha pendiente de envío. Puedes reintentar.",
      shareFailed: "No se ha podido guardar la ficha. Reintenta.",
      idea: "Idea", draft: "Borrador", scheduled: "Programada", published: "Publicada", archived: "Archivada" },
    en: { missing: "This item is no longer available.", arrived: "Opened from the family", list: "Back to the list",
      failed: "This item could not be opened. Try again.", retry: "Retry", loading: "Loading…",
      reading: "Publication", edit: "Edit publication", related: "Related", slow: "Still looking…",
      stopped: "The central memory is not running.", memoryError: "The central memory could not answer.",
      caption: "Caption", notes: "Notes", media: "Media", copy: "Copy address", copied: "Address copied.",
      copyFailed: "The address could not be copied.", batch: "Sales added by the import",
      shareCard: "Save to central memory", sharing: "Saving to central memory…",
      shared: "Card saved to central memory.", shareQueued: "Card waiting to be sent. You can retry.",
      shareFailed: "The card could not be saved. Try again.",
      idea: "Idea", draft: "Draft", scheduled: "Scheduled", published: "Published", archived: "Archived" },
  };
  const words = (key, lang = language) => labels[lang === "en" ? "en" : "es"][key];
  const arrivalTimers = new WeakMap();

  function arrive(target, title, lang = language) {
    target.tabIndex = -1;
    target.setAttribute("data-hoard-arrived", "");
    target.focus({preventScroll: true});
    target.scrollIntoView({block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
    const status = document.getElementById("family-arrival");
    status.lang = lang;
    status.textContent = words("arrived", lang) + ": " + title;
    clearTimeout(arrivalTimers.get(target));
    arrivalTimers.set(target, setTimeout(() => target.removeAttribute("data-hoard-arrived"), 4000));
  }

  function enhance(root, options = {}) {
    customElements.whenDefined("hoard-links").then(() => {
      if (root.isConnected) window.hoardLinks.enhance(root, {lang: language, ...options});
    });
  }

  function openRelated(event) {
    if (event.type === "auxclick" ? event.button !== 1 : event.button !== 0) return;
    const related = event.currentTarget;
    const link = event.composedPath().find(node => node.matches?.("a[data-uri]"));
    const item = link && related.data?.items?.find(candidate => candidate.uri === link.dataset.uri);
    if (!item || !window.hoardLinks) return;
    event.preventDefault();
    event.stopPropagation();
    link.setAttribute("data-hoard-uri", item.uri);
    if (item.locator) link.setAttribute("data-hoard-locator", item.locator);
    window.hoardLinks.enhance(related.shadowRoot, {lang: related.lang, describe: false, observe: false})
      .open(link, {tab: event.button === 1 || event.ctrlKey || event.metaKey});
  }

  function copyButton(uri, lang = language) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = words("copy", lang);
    button.lang = lang;
    button.addEventListener("click", async () => {
      const status = document.getElementById("family-arrival");
      status.lang = lang;
      try {
        await navigator.clipboard.writeText(uri);
        status.textContent = words("copied", lang);
      } catch {
        status.textContent = words("copyFailed", lang);
      }
    });
    return button;
  }

  window.mercatorFamilyView = {language, words, arrive, enhance, openRelated, copyButton};
})();
