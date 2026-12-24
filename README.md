# Mercator's Hoard

Prepares, publishes and sells what you make: launches with their photos, listing, price and files, a calendar of posts with their results, catalogue, sales, pages with an order form, clients and visits.

[Leer en español](README.es.md)

## What it is

Mercator keeps everything on this computer (`data/mercator.sqlite3` by default) and only goes online to read figures from the services you configure. It does not post to any network or shop: it prepares what you will upload and keeps track of what happens next. The interface is in Spanish, with several sections also in English, has a dark theme and fits a phone.

## What it does

**Launches** (`/lanzamientos`, also `/#lanzamientos`)
- Gathers on one page everything needed to put something on sale: photos and clips in order, the files being sold, title, description, tags, price and posts. Start from a catalogue product, a thing from another app, a file or a title.
- Says what is missing (file, photos, cover, description, tags, price, dated posts) and takes you to where it is fixed.
- Shows the cover cropped to 16:9 and 4:5 and how much it loses. Photos are ordered with the arrow buttons, and a removal can be undone.
- Works out what you keep per sale after the fee, material, hours and other costs, and the price that breaks even.
- **Plan** writes one post per network with its own text, photo and date. **Build page** makes a local page with the photos, the price and an order form. **Prepare ZIP** leaves numbered photos, files and the listing in one package ready to upload.
- **Prepare a folder** turns each 3D piece into a whole listing, with Vulcan: it checks that it prints, slices it for grams and hours, makes its photos and a turning video with the same set and colour across the series, and writes title, description, instructions and tags in Spanish and English, the licence, and a price with its reason. In a folder each file is a piece and each folder inside is one piece with its parts. It also works for a launch that already has its file and for pieces of Vulcan's library.
- The series (`/#serie-…`) shows the pieces together with their figures and says what does not fit: two with the same title, a price out of line, one that does not print, somebody else's character or brand. Everything arrives as a proposal: keep it whole, only the photos, texts, prices or files, or piece by piece. At the end, one ZIP with a folder for each piece.
- The listing is written in Spanish and English and carries a licence and print instructions; all three go in the ZIP.
- Brings in related photos, renders and texts found in the other apps.
- A change proposed by another app or by the model waits under **To decide** inside the launch, where it is kept or discarded.
- Files dropped on an open launch are added to it; a photo is moved by dragging it (or with Alt and the arrows) and Ctrl+S saves the listing. In the post and client editors Ctrl+S saves too, and a photo or clip can be dropped on a post.

**Posts** (`/publicacion`)
- Calendar (month or week), board, list and metrics, filtered by network and text. A post is dragged to another day or column, with undo.
- **Publication queue** groups overdue posts, the next seven days and those without a date.
- **From a medium** finds or creates the draft of a thing from another app, by searching the central memory or giving its `hoard://` reference.
- Each post keeps its network (Instagram Reel or post, TikTok, YouTube Short or video, X, Cults3D, other), status, date, title, text, hashtags, file, link and notes, with the character limit of its network. **Mark published** records the link and time: the content is uploaded separately. **Upload a photo or video** attaches the file from the editor.
- **Suggest text** asks the local model for up to three. **Use as a base** copies the content without dates, link or results. **Save to central memory** shares its card with the central memory.
- **Results**: readings by hand or from CSV (YouTube Studio, Instagram and TikTok formats recognised, editable columns), trend, comparison of two moments with the version of the piece in force, totals per network and best days and hours. Missing data stays empty and currencies are not mixed.
- **Source**: the piece it comes from, its versions, findings that arrive from other apps and the readings sent for analysis, with a delivery check.
- **Download scheduled (.ics)** takes what is on screen to your calendar. See [docs/calendar-export.md](docs/calendar-export.md).

**Catalogue** (`/#catalogo`)
- Reads product folders (`MERCATOR_PRODUCTS_DIR`) and their `cults3d.json` without changing them. Filters by text, without tags and without a listing.
- Compares each photo as a desktop (16:9) and phone (4:5) cover, filled or whole. Takes up to 24 PNG, JPEG or WebP files of 12 MiB and 50 megapixels, and marks those it cannot show.
- **Bring from Vulcan** adds its catalogue of listings; a cut answer is asked again product folder by product folder, and it says how many are missing. **Prepare it for sale** opens a launch with the product.

**Sales** (`/#ventas`)
- Imports the shop CSV by mapping date, product and amount; currency and order are optional (EUR when there is no currency). Understands comma, semicolon and tab, `1.234,56`, `1,234.56`, `28/09/2026`, `Sep 14, 2026`… Importing the same file again does not duplicate sales.
- Income per month and product, per currency and never added together. The last import opens with **View last batch** (**Ver último lote**), and any batch from its own link; an open batch can be taken back.

**Sites and forms** (`/websites`)
- Publishes a folder or ZIP at a fixed address on this computer, with its own Python server if it has one. The same short name updates it; it can be taken down and the last change undone without losing its form entries. Mercator brings active sites back when it starts.
- Each site has its inbox: pending, handled or all. **Todos los formularios** gathers those of every site. **Create or open deal** creates the deal with the message, or opens the one it already had.
- Agents can test a form with a synthetic entry, undo the test and export the site as a ZIP with its checksum.
- [Package, form and public destination formats](docs/website-publishing.md).

**Projects** (`/#proyectos`)
- Accounts and 30-day sign-ups from Supabase, and seven-day requests and errors from Cloudflare, for WatchHoard and BookHoard. Read on start, every six hours and with **Actualizar datos**. Each source says whether it is connected and when it was read; if one fails, its figure stays empty.

**Visits** (`/#analitica`)
- Queries the Plausible Stats v2 API and keeps the exact query, response, source and time: total, by day, page, source or country, over relative periods or between two dates. Compares two saved queries, runs them again and saves them as JSON. Agents can also use nested filters, ordering and up to 1000 rows per page.
- Set `PLAUSIBLE_API_KEY` in the server environment and `PLAUSIBLE_URL` if needed (default `https://plausible.io`; custom origins use HTTPS or loopback HTTP). Mercator does not install tracking scripts.

**Clients** (`/#crm`)
- Deals grouped by their next step: overdue, today, next seven days, later, no date and closed. Filter by text, stage, project, owner and company; a summary carries open, weighted and won amounts per currency (estimates; won does not mean paid).
- Each deal keeps its company, stage, amount, probability, next step, documents and notes, and its history of conversations and changes. The date of a conversation is kept apart from the date it was recorded.
- **Record the step as a commitment** creates it in People with its date and contact. Exports to CSV and JSON. A dated follow-up appears in the family agenda.
- Only changed fields are saved, so whatever an agent edits in others at the same time is kept.

## How to run it

```sh
git clone https://github.com/Luissalet/Mercators-Hoard.git
cd Mercators-Hoard
python mercator.py   # http://127.0.0.1:5195
```

On Linux and macOS, use `python3` instead of `python`.

It only needs Python 3.11 or later: the dashboard uses the standard library. Hoard Hub can start it too. The server binds to `127.0.0.1` and validates `Host` and checks `Origin` when present. Add allowed host names with `MERCATOR_ALLOWED_HOSTS`.

For project metrics, copy `.env.example` to `.env`. Mercator reads the Supabase URLs from the sibling projects' configuration. The server keys can come from that configuration or from `WATCHHOARD_SUPABASE_SERVICE_ROLE_KEY` and `BOOKHOARD_SUPABASE_SERVICE_ROLE_KEY`. For Worker metrics, set `CLOUDFLARE_ACCOUNT_ID` and an Analytics read token in `CLOUDFLARE_API_TOKEN`. Prefix these two names with `WATCHHOARD_` or `BOOKHOARD_` for project-specific settings.

Set `MERCATOR_PORT` and `MERCATOR_DATA_DIR` in the server environment to override the port and data directory. `MERCATOR_FAUSTUS_URL` overrides the configured copilot URL.

## Connection with Faustus and the Hub

The read-only `mercator_link_health` tool takes no arguments. Its authenticated HTTP call returns the app ID and status without reading website projects or contacting publishing services.

Production handoffs cover local website publishing, form verification, hosting ZIP export, and publication records with calendar entries.

The plugin manifest is `faustus-plugin.json` (family contract, `x-family`). `GET /api/health` identifies the service and `GET /api/agent/tools` lists native tools. `POST /api/agent/call` accepts `{name, arguments}` and requires the app's bearer token, created at startup in `data/mcp-token` by default.

The manifest's `x-knowledge` block tells the family's central memory what this app knows: the kinds it writes (`post`); the events it emits (`mercator.post.published`, `mercator.post.scheduled`, `mercator.post.drafted`, `mercator.sales.imported`); and the tables its catalog may read (`catalog_items`, `metrics`, `post_metrics`, `posts` without their hidden columns). See the Hub's docs/KNOWLEDGE.md.

The stdio bridge `python mcp_server.py` needs `pip install -r requirements.txt`. It forwards Mercator tool calls to the local HTTP server and starts `python -m mercator` if the server is down, unless `MERCATOR_BRIDGE_AUTOSTART=0`. `MERCATOR_URL` overrides the bridge address derived from `MERCATOR_PORT`. The bridge uses `MERCATOR_TOKEN` if supplied, then the file selected by `MERCATOR_TOKEN_FILE` or the token file in `MERCATOR_DATA_DIR`.

Tools by group:
- Launches: `launch_list`, `launch_get`, `launch_create`, `launch_update`, `launch_add`, `launch_remove_file`, `launch_order_files`, `launch_nearby`, `launch_plan_posts`, `launch_page`, `launch_package`, `launch_prepare`, `launch_series_get`, `launch_series_list`, `launch_series_keep`, `launch_series_stop`, `launch_series_resume`, `launch_series_package`.
- Catalogue and sales: `mercator_catalog`, `mercator_catalog_preview`, `mercator_sales`, `sales_batch_get`, `catalog_from_vulcan`.
- Publication: `posts_list`, `post_get`, `post_upsert`, `post_schedule`, `post_publish`, `post_draft_from_media`, `post_caption_suggest`, `post_metrics_add`, `post_metrics_compare`, `posts_stats`, `posts_calendar_export`.
- Websites: `website_publish`, `website_status`, `website_form_check`, `website_form_check_undo`, `website_submissions`, `website_export`, `website_export_undo`, `website_unpublish`, `website_undo`.
- Analytics: `plausible_query`, `plausible_history`.
- CRM: `crm_list`, `crm_get`, `crm_company_save`, `crm_deal_save`, `crm_patch`, `crm_activity_add`, `crm_summary`, `crm_export`.

Large agent results can be shortened to around 20 000 bytes. Look for `truncated` in the result. The browser APIs skip this cap. Tool dispatch errors have `ok: false` and an `error`, sometimes with a `code`.

Events include `mercator.post.scheduled`, `mercator.post.published`, `mercator.post.drafted` and `mercator.sales.imported` (includes `batch` when new sales are added). `GET /api/family/agenda` uses the same bearer token and includes scheduled posts (`publish`) and dated follow-ups for open opportunities (`followup`).

**Materials.** Launches, posts, products, websites, form submissions, clients, deals and sales batches are listed, previewed and exported to the rest of the family (`GET /api/family/things`, `/api/family/things/preview`, `/api/family/material`). A photo, a clip, a text or a link from any app becomes a draft post with its own copy of the file (`post_from_material`, `post_attach_media`); a sales table becomes a batch that can be taken back (`sales_import_csv`, `sales_batch_undo`); a page is served at a local address (`website_from_material`); a contact becomes a company and a message goes to a deal (`crm_company_from_contact`, `crm_text_add`). Nothing is sent outside this computer.

**Proposals.** Posts, launches and client records take changes proposed by other apps or by the model (`post_upsert`, `post_schedule`, `launch_update`, `crm_patch`, rehearsed): they are shown in place and nothing is written until they are accepted (`/api/family/proposals`). What an agent writes at once in them is noted field by field, and the Hub's Changes page takes it back without touching what you edited later (`/api/agent/changes`).

**Open by URI.** The manifest declares addresses for launches, products, posts, companies, deals, websites and sales batches. Each link opens and focuses the item, with an action to copy its address. Family agenda follow-ups open their deal.

**Related across the family.** The panel of a scheduled or published post shows related items. The server searches all spheres using the saved title and lists the project or sphere of each result. Mercator's own items are excluded. With `MERCATOR_KNOWLEDGE_BACKEND=shadow`, post reads check for a matching central-memory card in the background. Mercator remains the source and `/api/health` reports the last check.

**Family links.** A `hoard://` reference shown as text becomes a link that opens the item in the app that owns it: the media reference of a publication and the source reference of a CRM activity. The label asks the central memory for the title of that one URI (`GET /api/family/open/describe`); opening goes through the Hub. Routes: `GET /api/family/related`, `GET /api/family/related/open`, `GET` and `POST /api/family/open`, `GET /api/family/open/describe` and the two scripts (`/api/family/related.js`, `/api/family/uri-links.js`), all behind the same request guard as the rest of the API (`mercator_links.py`).

**Ask Faustus.** The Faustus icon opens the shared copilot in any section. It receives the current view and, where available, record identifiers and unsaved editor fields. A completed turn refreshes saved lists and metrics without discarding open edits. Faustus keeps the chats, drafts, model calls and tools. Mercator persists a stable copilot identity in `data/copilot-space-id` by default. See [docs/copilot.md](docs/copilot.md).

**Skills.** The manifest requests `catalogue-and-sales-metrics`, `measured-improvement` and `deployment-patterns` from the family library. When the local shelf has entries, the stdio bridge adds `skills_list`, `skill_read`, `skills_library` and `skills_assign`. Set `HOARD_SKILLS=0` to disable these bridge tools.

## Project layout

| Path | Contents |
|---|---|
| `mercator.py`, `mercator_family.py`, `mercator_links.py` | server, family integration, and the related, link and open routes |
| `agent_tools.py`, `mcp_server.py` | tools and stdio bridge |
| `crm.py`, `publishing.py`, `post_csv.py`, `calendar_export.py`, `cults_catalog.py`, `plausible_stats.py` | CRM, publication, CSV import, calendar export, catalogue, Plausible |
| `website_publishing.py`, `website_forms.py` | local website hosting and form inbox |
| `launches.py` | launches: listing, price, plan, page and package |
| `launch_series.py`, `launch_writer.py`, `launch_rights.py` | folders of pieces: following and proposals, listing and price written from the measured figures, characters and brands of others |
| `mercator_materials.py`, `mercator_proposals.py` | family materials and proposals |
| `hoard_link/` | vendored shared family library and its [licence](hoard_link/LICENSE) |
| `static/` | interface: plain HTML, CSS and JavaScript (`index.html`, `lanzamientos.html`, `publicacion.html`, `websites.html`) |
| `docs/` | calendar export, website publishing and copilot references |
| `tests/` | Python tests |
| `data/` | SQLite database, token, copilot space (not tracked) |

Data is opened with `hoard_link.sqlkit.Database`: one shared connection, WAL, 15 s busy timeout, versioned migrations.

## Tests

```sh
python -m unittest discover -s tests
```

The Python suite also runs with `python -m pytest tests` if pytest is installed. The stdio bridge tests need the `mcp` package and are skipped without it.
