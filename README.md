# Mercator's Hoard

A local dashboard that follows WatchHoard and BookHoard usage, Cults product listings and sales, publications and their metrics, local website hosting, web analytics, and a small CRM of companies and opportunities.

[Leer en español](README.es.md)

## What it is

Mercator brings project figures together in a local dashboard. It stores records and history in `data/mercator.sqlite3` by default and contacts the configured services to retrieve metrics. The dashboard and publication page are in Spanish. Website management is available in Spanish and English.

## What it does

**Active projects**
- On launch and every six hours, reads the Auth user total and sign-ups over the last 30 days from Supabase, and Worker requests and errors over the last seven days from Cloudflare, for WatchHoard and BookHoard. **Actualizar datos** runs an early refresh. Each source shows its status and reading date when available. Figures show a dash while the source is unavailable.

**Cults sales**
- Import a sales CSV exported from Cults and map the date, product and revenue columns. Currency and sale ID are optional. Mercator uses EUR when the currency column is unmapped or the cell is empty. A cell containing only whitespace causes the import to fail. Comma, semicolon and tab separators work. Re-importing the same file does not count sales twice.
- Amounts and dates follow the family's rules (`1.234,56`, `1,234.56`, `(12.00)`, `28/09/2026`, `2026-09-28`, `Sep 14, 2026`...). The decimal mark is inferred from the column, with a per-cell fallback. Dates require a year.
- Revenue is shown per currency. Currencies are never summed and revenue is not presented as profit.
- **Ver lote importado** / **Ver último lote** show the sales added by one import: source, time, processed rows, added sales and amounts per currency, 50 lines per page. Viewing never imports again.

**Product catalogue**
- Reads product folders and their `cults3d.json` files without modifying them. Set `MERCATOR_PRODUCTS_DIR` in the environment or `.env` to select your catalogue folder.
- Search by title or local ID and filter by all, listings without tags, or missing listing / damaged format, in native pages of 50. These are local file indicators, not proof of publication.
- **Comparar portada** compares a local desktop cover (16:9) with a mobile cover (4:5). Review the area lost to centred cropping and switch to the full photo. The preview follows the order of local filenames in `images` or `photos` in `cults3d.json`. Without a list it uses alphabetical order in the product folder. It checks up to 24 PNG, JPEG or WebP files (12 MiB and 50 megapixels each), marks unavailable photos and keeps the product link. It never publishes or rewrites the listing.
- `catalog_from_vulcan` asks Vulcan for its listings catalogue and upserts it (needs Vulcan running).

**Publication** (`/publicacion`)
- Drafts received from other applications keep their asset and creative revision. **Source and revisions** links to both, and the draft text stays editable in Mercator.
- Link creative revisions with an effective date. **Open metrics** jumps to the chart, and the comparison links to the revision in effect for each reading.
- **Copy comparison address** keeps the two selected dates in a family link that opens the comparison directly.
- Findings received from other applications keep their period, chart, figure and exact row revision. Each finding has a direct address within the publication.
- **Send readings to analysis** registers a project table with the metrics and creative revisions and sends it to Nightingale. Send both displayed readings and the readings in between from the comparison while keeping the publication editor open. The publication links to the confirmed dataset and shows the covered dates and row count.
- **Analysis deliveries** shows the saved tables and links to the confirmed datasets. Use **Check delivery** to recover a pending result from its original table, even after adding readings.
- The **Publishing queue** shows overdue scheduled posts, upcoming posts for the next seven days, and ideas and drafts pending scheduling. It shows counts and opens each post directly.
- **Save to central memory** shares a scheduled or published post card with its title, status, platform, dates and original address. The result indicates whether the card was saved or is awaiting delivery.
- In **From source material**, search central memory for items in other apps, open their origins and use a result to create or recover its publication.
- Record the platform (Instagram Reel/post, TikTok, YouTube Short/video, X, Cults3D, other), title, caption, hashtags, media reference, status (idea, draft, scheduled, published, archived), dates, URL and notes. References such as `hoard://lumiere/render/<id>`, `hoard://prospero/production/<id>` and `hoard://vulcan/model/<id>` are shown as text. For a preview, save the post with an absolute path to a supported local image or video.
- Week or month calendar and a board by status, with a per-platform character counter and a copy-caption button. Scheduling and **Marcar publicada** update the local record. Publish the content on the platform separately.
- **Desde un medio** creates or finds a draft for a media reference (an existing non-archived match is returned unchanged). **Usar como base** opens a new editable draft from a saved publication without carrying over dates, URL or metrics.
- **Descargar programadas (.ics)** exports the scheduled posts of the visible calendar and filters for your agenda; it does not synchronise or publish. See [docs/calendar-export.md](docs/calendar-export.md).
- Metrics: add snapshots by hand (views, likes, comments, shares, saves, sales, revenue) or import a CSV per platform with an editable column mapping (presets for YouTube Studio, Instagram and TikTok exports are heuristic: review the mapping). Charts per post, totals per platform, and best days and hours to post.
- **Comparar crecimiento**: compares the latest whole snapshot at or before two dates (or first to last), with actual readings, signed changes and percentages. Missing values stay empty, zero baselines have no percentage, different currencies are explained. These are changes between saved observations, not live platform analytics or profit.
- **Sugerir texto** requests up to three suggestions. It needs the optional HTTP client used by the shared library and a language model that is already reachable.

**Websites** (`/websites`)
- In **Form submissions**, filter pending or handled submissions, mark a submission as handled and make it pending again. The original form fields remain available.
- **Create or open deal** sends a submission to Customers. Select the company to open the deal with the submission content and address. An existing deal for the same submission is reused.
- Publishes a local folder or ZIP at a fixed loopback address, with an optional bundled Python server. When publishing, **Start Mercator with the Hub** asks the Hub to enable startup for Mercator. Websites shows whether Mercator starts with the Hub or on demand, or whether startup with the Hub is paused or unconfirmed. Mercator restores active sites on startup.
- Use the same site identifier to update the package at its existing address. You can unpublish or undo the last change while retaining the site's form inbox.
- Agents can declare a POST route for a static site's form, verify a synthetic submission against the inbox, and undo the test. They can also export the current publication revision as a ZIP and verify the ZIP against the returned SHA-256.
- [Package formats, forms and public destinations](docs/website-publishing.md).

**Web analytics**
- Opening **Analítica web** loads the project history with its latest comparison. You can choose a different pair for the same project, site, source and query. The comparison shows both periods and the change for each dimension. Missing values appear as “No data” in the English comparison. The API and `plausible_history` and `plausible_compare` use the same snapshots.
- Queries the Plausible Stats API v2 and saves the exact query, response, origin and time. The API supports relative periods or an explicit date range (**Personalizado**), metrics, dimensions, nested filters, ordering and up to 1000 rows per page. Saved snapshots can be exported as JSON or rerun with the full stored query against the currently configured origin. Relative periods are evaluated again and fixed dates are kept. Set `PLAUSIBLE_API_KEY` in the server environment and optionally `PLAUSIBLE_URL` (defaults to `https://plausible.io`; custom origins use HTTPS or loopback HTTP). Mercator does not install a tracking script.

**Customers (CRM)**
- **Follow-ups** groups open deals by overdue, today, next seven days and no date. It uses the current CRM filters. Selecting a deal opens it at its follow-up date.
- **Record saved action as a commitment** creates the commitment in People with the due date and contact from the deal, when available. The result links to the commitment.
- Companies and opportunities (stages: lead, qualified, proposal, negotiation, won, lost, archived) for AI, development and 3D commissions, with project, owner and references; filter by project, owner, stage and text. **Ver sus oportunidades** scopes the list, summary and exports to one company.
- Interaction history per opportunity: an optional ISO date/time with explicit zone is stored as `observed_at`, separately from the entry time. It logs an interaction that happened; it sends nothing.
- Summary by stage and currency (owner estimates; won is not collected cash) and JSON/CSV export. An open opportunity with a follow-up date appears in the family agenda under its next action or title.
- Forms save only the changed fields, so concurrent changes by an agent to other fields survive.

## How to run it

Run `python mercator.py` from the project directory and open [http://127.0.0.1:5195](http://127.0.0.1:5195), or start Mercator from Hoard Hub. The dashboard uses the Python standard library. The server binds to `127.0.0.1` and validates `Host` and checks `Origin` when present. Add allowed host names with `MERCATOR_ALLOWED_HOSTS`.

For project metrics, copy `.env.example` to `.env`. Mercator reads the Supabase URLs from the sibling projects' configuration. The server keys can come from that configuration or from `WATCHHOARD_SUPABASE_SERVICE_ROLE_KEY` and `BOOKHOARD_SUPABASE_SERVICE_ROLE_KEY`. For Worker metrics, set `CLOUDFLARE_ACCOUNT_ID` and an Analytics read token in `CLOUDFLARE_API_TOKEN`. Prefix these two names with `WATCHHOARD_` or `BOOKHOARD_` for project-specific settings.

Set `MERCATOR_PORT` and `MERCATOR_DATA_DIR` in the server environment to override the port and data directory. `MERCATOR_FAUSTUS_URL` overrides the configured copilot URL.

## Connection with Faustus and the Hub

The read-only `mercator_link_health` tool takes no arguments. Its authenticated HTTP call returns the app ID and status without reading website projects or contacting publishing services.

Production handoffs cover local website publishing, form verification, hosting ZIP export, and publication records with calendar entries.

The plugin manifest is `faustus-plugin.json` (family contract, `x-family`). `GET /api/health` identifies the service and `GET /api/agent/tools` lists native tools. `POST /api/agent/call` accepts `{name, arguments}` and requires the app's bearer token, created at startup in `data/mcp-token` by default.

The manifest's `x-knowledge` block tells the family's central memory what this app knows: the kinds it writes (`post`); the events it emits (`mercator.post.published`, `mercator.post.scheduled`, `mercator.post.drafted`, `mercator.sales.imported`); and the tables its catalog may read (`catalog_items`, `metrics`, `post_metrics`, `posts` without their hidden columns). See the Hub's docs/KNOWLEDGE.md.

The stdio bridge `python mcp_server.py` needs `pip install -r requirements.txt`. It forwards Mercator tool calls to the local HTTP server and starts `python -m mercator` if the server is down, unless `MERCATOR_BRIDGE_AUTOSTART=0`. `MERCATOR_URL` overrides the bridge address derived from `MERCATOR_PORT`. The bridge uses `MERCATOR_TOKEN` if supplied, then the file selected by `MERCATOR_TOKEN_FILE` or the token file in `MERCATOR_DATA_DIR`.

Tools by group:
- Catalogue and sales: `mercator_catalog`, `mercator_catalog_preview`, `mercator_sales`, `sales_batch_get`, `catalog_from_vulcan`.
- Publication: `posts_list`, `post_get`, `post_upsert`, `post_schedule`, `post_publish`, `post_draft_from_media`, `post_caption_suggest`, `post_metrics_add`, `post_metrics_compare`, `posts_stats`, `posts_calendar_export`.
- Websites: `website_publish`, `website_status`, `website_form_check`, `website_form_check_undo`, `website_submissions`, `website_export`, `website_export_undo`, `website_unpublish`, `website_undo`.
- Analytics: `plausible_query`, `plausible_history`.
- CRM: `crm_list`, `crm_get`, `crm_company_save`, `crm_deal_save`, `crm_patch`, `crm_activity_add`, `crm_summary`, `crm_export`.

Large agent results can be shortened to around 20 000 bytes. Look for `truncated` in the result. The browser APIs skip this cap. Tool dispatch errors have `ok: false` and an `error`, sometimes with a `code`.

Events include `mercator.post.scheduled`, `mercator.post.published`, `mercator.post.drafted` and `mercator.sales.imported` (includes `batch` when new sales are added). `GET /api/family/agenda` uses the same bearer token and includes scheduled posts (`publish`) and dated follow-ups for open opportunities (`followup`).

**Materials.** Posts, products, websites, form submissions, clients, deals and sales batches are listed, previewed and exported to the rest of the family (`GET /api/family/things`, `/api/family/things/preview`, `/api/family/material`). A photo, a clip, a text or a link from any app becomes a draft post with its own copy of the file (`post_from_material`, `post_attach_media`); a sales table becomes a batch that can be taken back (`sales_import_csv`, `sales_batch_undo`); a page is served at a local address (`website_from_material`); a contact becomes a company and a message goes to a deal (`crm_company_from_contact`, `crm_text_add`). Nothing is sent outside this computer.

**Open by URI.** The manifest declares addresses for posts, companies, deals, websites and sales batches. Each link opens and focuses the item, with an action to copy its address. Family agenda follow-ups open their deal.

**Related across the family.** The reading view for a scheduled or published post shows related items. The server searches all spheres using the saved title and lists the project or sphere of each result. Mercator's own items are excluded. With `MERCATOR_KNOWLEDGE_BACKEND=shadow`, post reads check for a matching central-memory card in the background. Mercator remains the source and `/api/health` reports the last check.

**Family links.** A `hoard://` reference shown as text becomes a link that opens the item in the app that owns it: the media reference of a publication and the source reference of a CRM activity. The label asks the central memory for the title of that one URI (`GET /api/family/open/describe`); opening goes through the Hub. Routes: `GET /api/family/related`, `GET /api/family/related/open`, `GET` and `POST /api/family/open`, `GET /api/family/open/describe` and the two scripts (`/api/family/related.js`, `/api/family/uri-links.js`), all behind the same request guard as the rest of the API (`mercator_links.py`).

**Ask Faustus.** The Faustus icon opens the shared copilot on the dashboard, the publication page and Websites. On the dashboard and publication page, the panel receives the current view and, where available, record identifiers and unsaved editor fields. A completed turn refreshes saved lists and metrics without discarding open edits. Faustus keeps the chats, drafts, model calls and tools. Mercator persists a stable copilot identity in `data/copilot-space-id` by default. See [docs/copilot.md](docs/copilot.md).

**Skills.** The manifest requests `catalogue-and-sales-metrics`, `measured-improvement` and `deployment-patterns` from the family library. When the local shelf has entries, the stdio bridge adds `skills_list`, `skill_read`, `skills_library` and `skills_assign`. Set `HOARD_SKILLS=0` to disable these bridge tools.

## Project layout

| Path | Contents |
|---|---|
| `mercator.py`, `mercator_family.py`, `mercator_links.py` | server, family integration, and the related, link and open routes |
| `agent_tools.py`, `mcp_server.py` | tools and stdio bridge |
| `crm.py`, `publishing.py`, `post_csv.py`, `calendar_export.py`, `cults_catalog.py`, `plausible_stats.py` | CRM, publication, CSV import, calendar export, catalogue, Plausible |
| `website_publishing.py`, `website_forms.py` | local website hosting and form inbox |
| `hoard_link/` | vendored shared family library and its [licence](hoard_link/LICENSE) |
| `static/` | web interface |
| `docs/` | calendar export, website publishing and copilot references |
| `tests/` | Python and JS tests |
| `data/` | SQLite database, token, copilot space (not tracked) |

Data is opened with `hoard_link.sqlkit.Database`: one shared connection, WAL, 15 s busy timeout, versioned migrations.

## Tests

```sh
python -m unittest discover -s tests
node --test "tests/*.test.mjs"
```

The Python suite also runs with `python -m pytest tests` if pytest is installed. The stdio bridge tests need the `mcp` package and are skipped without it.
