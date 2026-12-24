"use strict";

const dictionary = {
  es: {
    nav: "Secciones", dashboard: "Panel", launches: "Lanzamientos", posts: "Publicación", websites: "Webs", language: "Idioma",
    intro: "Publica una carpeta o un ZIP en este PC y consulta los envíos de su formulario.",
    published: "Publicaciones", refresh: "Actualizar", loading: "Cargando webs…",
    destinations: "Destinos públicos", https: "Dominio con proxy HTTPS. Aloja la web y el formulario desde un origen público de tu elección.",
    staticHost: "Alojamiento estático. Sube los archivos web y conecta el formulario a un servidor si lo necesita.",
    setup: "Publicar una web", source: "Carpeta o ZIP", sourceHelp: "Copia la ruta completa del archivo o carpeta.",
    slug: "Identificador", title: "Título", slugHelp: "Para actualizar una web, usa el mismo identificador.",
    runtime: "Servidor del paquete", entry: "Archivo Python",
    entryHelp: "Si el servidor viene declarado en website.json, Mercator lo detecta. Si no, puedes indicar la ruta relativa del archivo Python de confianza.",
    autostart: "Arrancar Mercator con el Hub", publish: "Publicar en este PC",
    live: "Publicada", unpublished: "Despublicada", unavailable: "No disponible",
    enabled: "Mercator arranca con el Hub.", disabled: "Mercator arranca bajo demanda.",
    paused: "El arranque de Mercator con el Hub está en pausa.",
    hubUnavailable: "El Hub no ha confirmado el arranque de Mercator.",
    empty: "Las webs que publiques aparecerán aquí.", stop: "Despublicar", undo: "Deshacer",
    inbox: "Formularios", more: "Ver más", noSubmissions: "Todavía no hay envíos.", testSubmission: "Envío de prueba",
    submissionState: "Estado del envío", allSubmissions: "Todos", pendingSubmission: "Pendientes", handledSubmission: "Tratados",
    markHandled: "Marcar como tratado", markPending: "Volver a pendiente", filteredInboxEmpty: "No hay envíos con este estado.",
    allInboxes: "Todos los formularios", updateSite: "Poner al día", updateReady: "Revisa los datos y pulsa Publicar en este PC.",
    newCompany: "Nueva empresa", companyName: "Nombre de la empresa",
    openDeal: "Crear o abrir oportunidad", company: "Empresa",
    allReceipts: "Volver a todos los envíos",
    unknown_submission: "Este envío ya no está.",
    busy: "Guardando…", publishedNotice: "Web publicada.", unpublishedNotice: "Web despublicada. Puedes deshacer el cambio.",
    restoredNotice: "Cambio deshecho.", readFailed: "No se han podido leer los datos. Pulsa Actualizar para reintentar.",
    internal: "No se ha podido completar la operación. Comprueba el estado y vuelve a intentarlo.",
    invalid_slug: "Usa letras minúsculas, números y guiones simples en el identificador.",
    invalid_source: "Elige la ruta completa de una carpeta o ZIP local accesible, fuera del almacén de publicaciones.",
    invalid_package: "Revisa el contenido del paquete. Puede contener enlaces, rutas duplicadas o inválidas, o superar el tamaño admitido.",
    missing_index: "Incluye index.html en la raíz del paquete o en public/.",
    invalid_server: "Incluye el archivo Python indicado y public/index.html.",
    invalid_contract: "Revisa la versión, el servidor y el formulario en website.json.",
    invalid_options: "Revisa el título y la opción de arranque.",
    invalid_registry: "No se puede leer el registro de webs. Se ha conservado el archivo original.",
    start_failed: "La web no ha respondido en su dirección local. Comprueba que el puerto esté libre y que el servidor pueda arrancar.",
    stale_undo: "Hay un cambio posterior en esta web. Actualiza la lista para ver qué puedes deshacer.",
    unknown_site: "La web no está en el registro.",
    name: "Nombre", email: "Correo", category: "Categoría", details: "Detalles",
  },
  en: {
    nav: "Sections", dashboard: "Dashboard", launches: "Launches", posts: "Publishing", websites: "Websites", language: "Language",
    intro: "Publish a folder or ZIP on this PC and read its form submissions.",
    published: "Publications", refresh: "Refresh", loading: "Loading websites…",
    destinations: "Public destinations", https: "Domain with HTTPS reverse proxy. Serve the website and form at a public origin you choose.",
    staticHost: "Static hosting. Upload the web files and connect the form to a server if needed.",
    setup: "Publish a website", source: "Folder or ZIP", sourceHelp: "Copy the full path to the file or folder.",
    slug: "Identifier", title: "Title", slugHelp: "Use the same identifier to update a website.",
    runtime: "Bundled server", entry: "Python entry file",
    entryHelp: "Mercator detects the server declared in website.json. You can also enter the relative path to a trusted Python entry file.",
    autostart: "Start Mercator with the Hub", publish: "Publish on this PC",
    live: "Published", unpublished: "Unpublished", unavailable: "Unavailable",
    enabled: "Mercator starts with the Hub.", disabled: "Mercator starts on demand.",
    paused: "Mercator startup with the Hub is paused.",
    hubUnavailable: "The Hub has not confirmed Mercator startup.",
    empty: "Your published websites appear here.", stop: "Unpublish", undo: "Undo",
    inbox: "Form submissions", more: "Show more", noSubmissions: "There are no submissions yet.", testSubmission: "Test submission",
    submissionState: "Submission status", allSubmissions: "All", pendingSubmission: "Pending", handledSubmission: "Handled",
    markHandled: "Mark as handled", markPending: "Make pending again", filteredInboxEmpty: "No submissions in this state.",
    allInboxes: "Every form", updateSite: "Update", updateReady: "Check the details and select Publish on this PC.",
    newCompany: "New company", companyName: "Company name",
    openDeal: "Create or open deal", company: "Company",
    allReceipts: "Back to all submissions",
    unknown_submission: "This submission is no longer available.",
    busy: "Saving…", publishedNotice: "Website published.", unpublishedNotice: "Website unpublished. You can undo this change.",
    restoredNotice: "Change undone.", readFailed: "Could not load the data. Select Refresh to retry.",
    internal: "Could not complete the operation. Check the state and try again.",
    invalid_slug: "Use lowercase letters, numbers and single hyphens for the identifier.",
    invalid_source: "Choose the full path to an accessible local folder or ZIP outside the publication store.",
    invalid_package: "Check the package. It may contain links, duplicate or invalid paths, or exceed the size limit.",
    missing_index: "Include index.html at the package root or in public/.",
    invalid_server: "Include the specified Python entry file and public/index.html.",
    invalid_contract: "Check the version, server and form in website.json.",
    invalid_options: "Check the title and startup option.",
    invalid_registry: "Could not read the website registry. The original file is preserved.",
    start_failed: "The website did not respond at its local address. Check the port is free and the server can start.",
    stale_undo: "A newer change was made to the website. Refresh the list to see which change can be undone.",
    unknown_site: "This website is not in the registry.",
    name: "Name", email: "Email", category: "Category", details: "Details",
  },
};

const $ = id => document.getElementById(id);
const language = $("language");
const params = new URLSearchParams(location.search);
const requestedLanguage = params.get("lang") || localStorage.getItem("mercator-websites-language");
language.value = requestedLanguage === "en" ? "en" : "es";
const family = window.mercatorFamilyView;
let linkedSite = params.get("site");
const words = key => dictionary[language.value][key] ?? key;
const list = $("sites");
const actionMessage = $("action-message");
let snapshot;
let selection;
let receiptOffset = 0;
let receiptItems = [];
let receiptRequest = 0;
let receiptTarget = null;
let listRequest = 0;
let busy = false;

function element(tag, text = "", className = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function action(text, callback) {
  const button = element("button", words(text));
  button.type = "button";
  button.addEventListener("click", callback);
  return button;
}

async function api(path, body) {
  const response = await fetch("/api/websites" + path, body ? {
    method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(body),
  } : {cache: "no-store"});
  const data = await response.json();
  if (!response.ok || !data.ok) throw new Error(data.code || "internal");
  return data;
}

function renderList() {
  if (!snapshot) return;
  const hubState = snapshot.hub_startup.state;
  $("hub-state").textContent = words(hubState === "unavailable" ? "hubUnavailable" : hubState);
  $("list-message").textContent = snapshot.sites.length ? "" : words("empty");
  list.replaceChildren(...snapshot.sites.map(site => {
    const row = element("li", "", "site-row");
    const name = element("h3", site.title, "site-name");
    row.dataset.site = site.slug;
    row.dataset.hoardThing = "hoard://mercator/website/" + site.slug; row.dataset.hoardType = "page"; row.dataset.hoardTitle = site.title;
    const state = element("span", words(site.state), "site-state");
    state.dataset.state = site.state;
    const heading = element("div", "", "site-heading");
    heading.append(name, state);
    const address = element("p");
    if (site.state === "live") {
      const link = element("a", site.url, "site-url");
      link.href = site.url;
      link.target = "_blank";
      link.rel = "noopener";
      address.append(link);
    } else {
      address.textContent = site.url;
    }
    const controls = element("div", "", "site-actions");
    const copy = family.copyButton("hoard://mercator/website/" + site.slug, language.value);
    controls.append(action("inbox", () => openInbox(site)), action("updateSite", () => prepareUpdate(site)), copy);
    if (site.active) controls.append(action("stop", () => change("/unpublish", {slug: site.slug}, "unpublishedNotice")));
    if (site.undo_token) {
      controls.append(action("undo", () => change("/undo", {slug: site.slug, undo_token: site.undo_token}, "restoredNotice")));
    }
    row.append(heading, address, controls);
    return row;
  }));
}

// The form with what this site was published from, to publish it again.
function prepareUpdate(site) {
  const form = $("publish");
  for (const [key, value] of Object.entries({source: site.source, slug: site.slug, title: site.title, server: site.server})) form.elements[key].value = value || "";
  if (site.server) form.querySelector("details").open = true;
  message("updateReady");
  form.scrollIntoView({block: "nearest"});
  form.elements.source.focus();
}

async function refresh() {
  const request = ++listRequest;
  list.setAttribute("aria-busy", "true");
  try {
    const current = await api("");
    if (request !== listRequest) return;
    snapshot = current;
    $("all-inbox").hidden = current.sites.length < 2;
    renderList();
    $("list-message").classList.remove("website-error");
    if (linkedSite !== null) {
      const site = current.sites.find(candidate => candidate.slug === linkedSite);
      if (site) {
        const row = list.querySelector('[data-site="' + CSS.escape(site.slug) + '"]');
        if (params.get("receipt")) openInbox(site, {source: params.get("source") || "", reference: params.get("receipt")});
        else family.arrive(row.querySelector(".site-name"), site.title, language.value);
      } else {
        const listMessage = $("list-message"), back = element("button", family.words("list", language.value));
        listMessage.textContent = family.words("missing", language.value) + " ";
        back.type = "button";
        back.onclick = () => {
          params.delete("site");
          history.replaceState(null, "", location.pathname + (params.size ? "?" + params : ""));
          renderList();
          $("reload").focus();
        };
        listMessage.append(back);
        back.focus();
      }
      linkedSite = null;
    }
  } catch (error) {
    if (request !== listRequest) return;
    $("list-message").textContent = words(error.message === "invalid_registry" ? "invalid_registry" : "readFailed");
    $("list-message").classList.add("website-error");
  } finally {
    if (request === listRequest) list.setAttribute("aria-busy", "false");
  }
}

function message(key, isError = false) {
  actionMessage.dataset.messageKey = key;
  actionMessage.textContent = words(key);
  actionMessage.classList.toggle("website-error", isError);
}

async function change(route, body, notice) {
  if (busy) return;
  busy = true;
  const buttons = [...$("publish").querySelectorAll("button"), ...list.querySelectorAll("button")];
  buttons.forEach(button => { button.disabled = true; });
  message("busy");
  try {
    const result = await api(route, body);
    message(notice);
    if (result.hub_startup?.state === "unavailable" || result.hub_startup?.state === "paused") {
      message(result.hub_startup.state === "paused" ? "paused" : "hubUnavailable", true);
    }
    await refresh();
  } catch (error) {
    message(Object.hasOwn(dictionary.en, error.message) ? error.message : "internal", true);
  } finally {
    busy = false;
    buttons.forEach(button => { button.disabled = false; });
  }
}

function renderInbox() {
  if (!selection) return;
  $("inbox-title").textContent = selection.slug ? words("inbox") + " · " + selection.title : words("allInboxes");
  $("submissions").replaceChildren(...receiptItems.map(record => {
    const row = element("li", "", "submission-row");
    const heading = element("div", "", "site-heading");
    row.dataset.reference = record.reference;
    const site = record.site || selection;
    if (record.site) heading.append(element("span", record.site.title, "site-state"));
    heading.append(element("strong", record.reference), element("span", record.created_at + " UTC", "website-muted"));
    if (record.test) heading.append(element("span", words("testSubmission"), "site-state"));
    if (record.handled) heading.append(element("span", words("handledSubmission"), "site-state"));
    const fields = element("dl");
    Object.entries(record.fields).forEach(([key, value]) => {
      const shown = record.test && typeof value === "string" ? value.replace(/ \[mercator-test:[a-f0-9]{32}\]$/, "") : value;
      fields.append(element("dt", Object.hasOwn(dictionary.en, key) ? words(key) : key), element("dd", shown));
    });
    const review = action(record.handled ? "markPending" : "markHandled", async () => {
      const current = selection;
      const buttons = [...actions.querySelectorAll("button")].filter(button => !button.disabled);
      for (const button of buttons) button.disabled = true;
      try {
        await api("/submissions/review", {slug: site.slug, source: record.source,
          reference: record.reference, handled: !record.handled});
        if (selection === current) await loadInbox();
      } catch (error) {
        if (selection === current) $("inbox-message").textContent = words(error.message === "unknown_submission" ? error.message : "internal");
      } finally {
        for (const button of buttons) button.disabled = false;
      }
    });
    const actions = element("div", "", "site-actions");
    const deal = action("openDeal", () => void chooseCompany(record, actions, deal));
    actions.append(review, deal, family.copyButton(record.ref, language.value));
    row.append(heading, fields, actions);
    return row;
  }));
}

async function chooseCompany(record, actions, trigger) {
  const current = selection, message = $("inbox-message");
  trigger.disabled = true;
  message.textContent = words("loading");
  try {
    const response = await fetch("/api/crm/companies");
    if (!response.ok) throw new Error("internal");
    const {companies} = await response.json();
    if (selection !== current || !actions.isConnected) return;
    message.textContent = "";
    const label = element("label", words("company") + " "), select = element("select"), name = element("input");
    for (const company of companies) select.append(new Option(company.name, company.id));
    select.append(new Option(words("newCompany"), ""));
    name.placeholder = words("companyName"); name.maxLength = 200;
    name.setAttribute("aria-label", words("companyName"));
    if (!companies.length && typeof record.fields.name === "string") name.value = record.fields.name;
    name.hidden = Boolean(select.value);
    select.onchange = () => { name.hidden = Boolean(select.value); if (!name.hidden) name.focus(); };
    label.append(select);
    const create = action("openDeal", async () => {
      if (!select.value && !name.value.trim()) { name.focus(); return; }
      create.disabled = true;
      message.textContent = words("busy");
      try {
        if (!select.value) {
          const added = await fetch("/api/crm/company", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({name: name.value.trim()})});
          if (!added.ok) throw new Error("internal");
          const {company} = await added.json();
          select.add(new Option(company.name, company.id), 0);
          select.value = company.id; name.hidden = true;
        }
        const result = await api("/submissions/deal", {slug: (record.site || current).slug, source: record.source,
          reference: record.reference, company_id: select.value});
        if (selection === current) {
          location.href = "/?" + new URLSearchParams({crm: "deal-" + result.deal.id, lang: language.value}) + "#crm";
        }
      } catch {
        if (selection === current) message.textContent = words("internal");
        create.disabled = false;
      }
    });
    trigger.replaceWith(label, name, create);
    (select.value ? select : name).focus();
  } catch {
    if (selection === current) message.textContent = words("internal");
  } finally {
    trigger.disabled = false;
  }
}

async function loadInbox(more = false) {
  if (!selection) return;
  const request = ++receiptRequest;
  const message = $("inbox-message");
  const extra = $("more-submissions");
  message.textContent = words("loading");
  extra.disabled = true;
  try {
    const state = $("inbox-filter").value, target = receiptTarget;
    const query = new URLSearchParams({slug: selection.slug || "", offset: more ? receiptOffset : 0,
      ...(target || {state})});
    const result = selection.slug ? await api("/submissions?" + query) : await everyInbox(state);
    if (request !== receiptRequest) return;
    receiptOffset = result.next_offset;
    receiptItems = more ? receiptItems.concat(result.submissions) : result.submissions;
    renderInbox();
    message.textContent = receiptItems.length ? "" : words(state ? "filteredInboxEmpty" : "noSubmissions");
    if (target) {
      const first = $("submissions").firstElementChild;
      if (first) family.arrive(first, target.reference, language.value);
      else message.textContent = words("unknown_submission");
    }
    extra.hidden = receiptOffset === null;
  } catch {
    if (request === receiptRequest) message.textContent = words("readFailed");
  } finally {
    if (request === receiptRequest) extra.disabled = false;
  }
}

// What has arrived at every site, the newest first.
async function everyInbox(state) {
  const each = await Promise.all(snapshot.sites.map(async site => {
    const rows = [];
    for (let offset = 0; offset !== null && rows.length < 1000;) {
      const page = await api("/submissions?" + new URLSearchParams({slug: site.slug, offset, state}));
      rows.push(...page.submissions.map(record => ({...record, site})));
      offset = page.next_offset;
    }
    return rows;
  }));
  return {submissions: each.flat().sort((a, b) => b.created_at.localeCompare(a.created_at)), next_offset: null};
}

function openInbox(site, target = null) {
  selection = site;
  receiptTarget = target;
  receiptItems = [];
  $("inbox-filter").value = "";
  $("inbox-back").hidden = !target;
  $("more-submissions").hidden = true;
  renderInbox();
  $("inbox").hidden = false;
  $("inbox-title").focus();
  loadInbox();
}

function translate() {
  document.documentElement.lang = language.value;
  document.title = words("websites") + " · Mercator's Hoard";
  document.querySelectorAll("[data-text]").forEach(node => { node.textContent = words(node.dataset.text); });
  document.querySelectorAll("[data-label]").forEach(node => { node.setAttribute("aria-label", words(node.dataset.label)); });
  if (actionMessage.dataset.messageKey) actionMessage.textContent = words(actionMessage.dataset.messageKey);
  renderList();
  renderInbox();
}

language.addEventListener("change", () => {
  localStorage.setItem("mercator-websites-language", language.value);
  translate();
  if (selection && !receiptItems.length) loadInbox();
});
$("reload").addEventListener("click", refresh);
$("all-inbox").addEventListener("click", () => {
  openInbox({slug: null, title: ""});
  $("inbox-filter").value = "pending";
  void loadInbox();
});
$("inbox-back").addEventListener("click", () => {
  params.delete("source"); params.delete("receipt");
  history.replaceState(null, "", location.pathname + (params.size ? "?" + params : ""));
  openInbox(selection);
});
$("inbox-filter").addEventListener("change", () => {
  receiptTarget = null;
  $("inbox-back").hidden = true;
  params.delete("source"); params.delete("receipt");
  history.replaceState(null, "", location.pathname + (params.size ? "?" + params : ""));
  void loadInbox();
});
$("reload-inbox").addEventListener("click", () => loadInbox());
$("more-submissions").addEventListener("click", () => loadInbox(true));
$("publish").addEventListener("submit", event => {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const body = {source: data.get("source").trim().replace(/^"([^"]+)"$/, "$1"), slug: data.get("slug").trim(),
    server: data.get("server").trim(), start_with_hub: data.has("start_with_hub")};
  if (data.get("title").trim()) body.title = data.get("title").trim();
  change("/publish", body, "publishedNotice");
});

translate();
refresh();
