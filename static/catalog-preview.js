// Local cover comparison. Keep the catalogue query and page in place behind the dialog.
(() => {
  const issues = {
    missing: "Archivo ausente", invalid: "Imagen dañada", unsupported: "Formato no admitido",
    outside: "Ruta no permitida", too_big: "Supera 12 MB", changed: "La foto ha cambiado. Actualiza la ficha.",
  };
  const labels = {
    missing_listing: "Carpeta sin ficha", invalid_listing: "No se ha podido leer la ficha",
    imported: "Ficha importada sin fotos locales",
  };
  const percent = new Intl.NumberFormat("es-ES", { maximumFractionDigits: 2 });
  const button = (text, fn) => {
    const node = el("button", "", text);
    node.type = "button";
    node.addEventListener("click", fn);
    return node;
  };
  let context = null;
  window.catalogPreview = () => context;

  function open(id, linked = false) {
    const dialog = el("dialog", "cover-dialog");
    dialog.setAttribute("aria-label", "Comparación de portadas");
    const content = el("div", "cover-content");
    const close = button("Cerrar", () => dialog.close());
    const top = el("div", "cover-header");
    top.append(el("h2", "", "Vista local del catálogo"), close);
    dialog.append(top, content);
    dialog.addEventListener("close", () => {
      context = null;
      dialog.remove();
      if (linked) {
        const url = new URL(location.href);
        url.searchParams.delete("catalog_preview");
        history.replaceState(null, "", url);
      }
    });
    document.body.append(dialog);
    dialog.showModal();
    let index = 0, fit = "cover";

    async function read() {
      context = null;
      content.textContent = "Leyendo ficha y fotos…";
      try {
        const response = await fetch("/api/catalog/preview?" + new URLSearchParams({id}));
        const card = await response.json();
        if (!response.ok) throw Error(card.error || "Ficha no disponible");
        if (dialog.open) draw(card);
      } catch (error) {
        content.replaceChildren(el("p", "cover-warning", error.message), button("Reintentar", read));
      }
    }

    function draw(card) {
      const photos = card.photos;
      const chooser = el("div", "cover-photos");
      const views = el("div", "cover-views");
      const mode = el("div", "cover-tools");
      const fill = button("Llenar portada", () => { fit = "cover"; render(); });
      const full = button("Ver foto completa", () => { fit = "contain"; render(); });
      const link = el("a", "", "Enlace a la ficha");
      link.href = card.link;
      mode.append(fill, full, link, button("Actualizar", read));
      index = Math.min(index, Math.max(0, photos.length - 1));
      const note = el("p", "cover-note");
      note.setAttribute("role", "status");
      content.replaceChildren(mode, chooser, note, views);
      if (card.remaining) content.append(el("p", "cover-warning", "Fotos adicionales sin analizar · " + card.remaining));
      if (card.description_truncated) content.append(el("p", "cover-warning", "Descripción limitada a 4000 caracteres."));
      if (card.tags_truncated) content.append(el("p", "cover-warning", "Se muestran hasta 60 etiquetas de 100 caracteres."));
      content.append(el("p", "cover-note", "La pérdida mide el área de imagen fuera del encuadre centrado. Esta vista no publica ni modifica la ficha."));

      function render() {
        const chosen = photos[index];
        const ready = chosen?.state === "ok";
        context = { id, photo: chosen?.number || null, fit, state: chosen?.state || "none" };
        fill.setAttribute("aria-pressed", String(fit === "cover"));
        full.setAttribute("aria-pressed", String(fit === "contain"));
        full.disabled = fill.disabled = !ready;
        chooser.replaceChildren(...photos.map((item, i) => {
          const choice = button(item.number + " · " + (item.name || issues[item.state]), () => {
            index = i; render(); chooser.children[i].focus();
          });
          choice.setAttribute("aria-pressed", String(i === index));
          if (item.state !== "ok") choice.className = "cover-warning";
          return choice;
        }));
        const summary = ready ? chosen.width + " × " + chosen.height + " px" : issues[chosen?.state] || "Sin fotos locales";
        note.textContent = [labels[card.listing_state], summary].filter(Boolean).join(" · ");
        views.replaceChildren();
        for (const [view, title] of [["desktop", "Escritorio"], ["mobile", "Móvil"]]) {
          const frame = card.frames[view];
          const panel = el("article", "cover-view");
          const stage = el("div", "cover-stage");
          stage.style.aspectRatio = frame.join(" / ");
          const heading = el("h3", "", title + " · " + frame.join(":"));
          panel.append(heading, stage);
          if (ready) {
            const img = el("img");
            img.alt = card.title + " · foto " + chosen.number;
            img.style.objectFit = fit;
            function unavailable(state) {
              if (!img.isConnected) return;
              chosen.state = state;
              delete chosen.name;
              render();
            }
            img.onerror = () => unavailable("invalid");
            img.onload = () => {
              if (img.naturalWidth !== chosen.width || img.naturalHeight !== chosen.height) unavailable("changed");
            };
            img.src = chosen.url;
            stage.append(img);
            const loss = fit === "cover" ? chosen.crop_percent[view] : 0;
            panel.append(el("strong", loss ? "cover-warning" : "cover-ok",
              loss ? percent.format(loss) + " % fuera de cuadro" : "Foto completa · 0 % de recorte"));
          } else {
            stage.append(el("span", "", summary));
          }
          panel.append(el("h4", "", card.title));
          if (card.price) panel.append(el("b", "", [card.price, card.currency].join(" ")));
          panel.append(el("p", "", card.description || "Sin descripción"),
            el("small", "", card.tags.length ? card.tags.join(" · ") : "Sin etiquetas"));
          views.append(panel);
        }
      }
      render();
    }
    void read();
  }

  document.addEventListener("click", event => {
    const target = event.target.closest("a.catalog-card-link");
    if (!target || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(target.dataset.product);
  });
  const linked = new URLSearchParams(location.search).get("catalog_preview");
  if (linked) open(linked, true);
})();
