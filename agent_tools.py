"""The tools Mercator offers to the assistant and to the other apps. One catalogue feeds the stdio MCP bridge
(``mcp_server.py``) and the family agent contract (``GET /api/agent/tools``, ``POST /api/agent/call``)."""

from __future__ import annotations

import asyncio
import re
from typing import Any, Callable

import campaign
import cults_catalog
import calendar_export
import crm
import launch_writer
import launches
import mercator_family
import mercator_links
import publishing
from hoard_link.agentkit import cap_result
from hoard_link.fam_proposals import rehearsing
from website_forms import FORM_PROPERTIES, PublicationError

INSTRUCTIONS = (
    "Mercator's Hoard keeps the owner's publishing plan (reels, shorts, videos, Cults3D listings), the metrics of each post, "
    "the Cults3D catalogue and the sales imported from Cults. Use posts_list / post_get to look before changing anything. "
    "Never invent metrics: post_metrics_add only records numbers the owner or a platform export gave. A post is marked "
    "published only with post_publish (it takes the real URL). Revenue is shown per currency and is not profit. "
    "CRM: inspect crm_list / crm_get before editing; saves require expected_revision. Deal values and probabilities "
    "are owner estimates, won is not collected revenue. Link contacts with people_ref and documents with document_refs. "
    "Record real interactions with crm_activity_add; never send outreach or add invented activity. "
    "Use website_publish to deploy a package, website_form_check to verify its form and private inbox, "
    "and website_export to retrieve the pinned hosting ZIP."
)

STRING = {"type": "string"}
INTEGER = {"type": "integer"}
BOOLEAN = {"type": "boolean"}
NULLABLE_STRING = {"type": ["string", "null"]}
PLATFORM = {"type": "string", "enum": list(publishing.PLATFORMS)}
STATUS = {"type": "string", "enum": list(publishing.STATUSES)}


def _schema(properties: dict, required: list[str] | None = None) -> dict:
    out: dict[str, Any] = {"type": "object", "properties": properties, "additionalProperties": False}
    if required:
        out["required"] = required
    return out


def _ann(read_only: bool, idempotent: bool | None = None) -> dict:
    return {"readOnlyHint": read_only, "destructiveHint": False,
            "idempotentHint": read_only if idempotent is None else idempotent, "openWorldHint": False}


# ------------------------------------------------------------------ handlers

def _configure() -> None:
    import mercator
    mercator_family.configure(mercator.DATA)


def _after_write(post: dict, previous: dict | None) -> None:
    if rehearsing():
        return
    status_before = previous["status"] if previous else None
    data = {"post_id": post["id"], "ref": post["ref"], "platform": post["platform"], "title": post["title"][:120]}
    if post["status"] != status_before:
        if post["status"] == "scheduled":
            mercator_family.emit("mercator.post.scheduled", {**data, "scheduled_at": post["scheduled_at"]})
        elif post["status"] == "published":
            mercator_family.emit("mercator.post.published", {**data, "url": post["url"], "published_at": post["published_at"]})
    if post["media_ref"].startswith("hoard://") and (previous is None or previous["media_ref"] != post["media_ref"]):
        mercator_family.link_ref(post["ref"], post["media_ref"], "publishes", from_label=post["title"][:80])


def _store(fn: Callable[[Any], Any], *, write: bool = True) -> Any:
    """Run ``fn(conn)`` on the store: in one transaction (committed, or rolled back when it raises) or, for a read, under its lock."""
    import mercator
    with (mercator.session() if write else mercator.reading()) as conn:
        return fn(conn)


def posts_list(args: dict) -> dict:
    return _store(lambda c: publishing.list_posts(
        c, args.get("status") or "", args.get("platform") or "", args.get("from") or "", args.get("to") or "",
        args.get("q") or "", args.get("limit", 50), args.get("offset", 0)), write=False)


def posts_calendar_export(args: dict) -> dict:
    from urllib.parse import urlencode
    import mercator
    exported = _store(lambda c: calendar_export.export_calendar(
        c, date_from=args.get('from', ''), date_to=args.get('to', ''),
        platform=args.get('platform', ''), q=args.get('q', '')), write=False)
    return {'ok': True, 'count': exported['count'], 'filename': exported['filename'],
            'content_type': 'text/calendar; charset=utf-8', 'filters': exported['filters'],
            'download_url': mercator.base_url() + '/api/posts/calendar.ics?' + urlencode(exported['filters']),
            'note': 'Read-only download of the current schedule, recalculated when opened; no subscription or sync. '
                    'Explicit offsets become UTC; times without a zone stay floating in the receiving calendar.'}


def post_get(args: dict) -> dict:
    result = _store(lambda c: {"post": publishing.get_post(c, args.get("post_id"))}, write=False)
    mercator_links.observe_post(result["post"])
    return result


def post_share_card(args: dict) -> dict:
    post = _store(lambda c: publishing.get_post(c, args["post_id"], metrics=False), write=False)
    return mercator_links.publish_post_card(post)


def post_upsert(args: dict) -> dict:
    def run(conn):
        post, previous, created = publishing.upsert_post(conn, args)
        return post, previous, created
    post, previous, created = _store(run)
    _after_write(post, previous)
    return {"ok": True, "created": created, "post": post}


def post_schedule(args: dict) -> dict:
    if not args.get("scheduled_at"):
        raise ValueError("scheduled_at es obligatorio")
    post, previous, _ = _store(lambda c: publishing.upsert_post(
        c, {"post_id": args.get("post_id"), "scheduled_at": args["scheduled_at"], "status": "scheduled"}))
    _after_write(post, previous)
    return {"ok": True, "post": post}


def post_publish(args: dict) -> dict:
    fields: dict[str, Any] = {"post_id": args.get("post_id"), "status": "published"}
    if args.get("url"):
        fields["url"] = args["url"]
    if args.get("published_at"):
        fields["published_at"] = args["published_at"]
    post, previous, _ = _store(lambda c: publishing.upsert_post(c, fields))
    _after_write(post, previous)
    return {"ok": True, "post": post}


def post_metrics_add(args: dict) -> dict:
    metric = _store(lambda c: publishing.add_metrics(c, args))
    return {"ok": True, "metrics": metric}


def posts_stats(args: dict) -> dict:
    return {"ok": True, **_store(lambda c: publishing.stats(c, args.get("platform") or ""), write=False)}


def post_metrics_compare(args: dict) -> dict:
    return {"ok": True, **_store(lambda c: campaign.compare(c, args), write=False)}


def post_draft_from_media(args: dict) -> dict:
    post, created = _store(lambda c: publishing.draft_from_media(c, args.get("media_ref"), args.get("title"), args.get("platform")))
    if created:
        mercator_family.emit("mercator.post.drafted", {"post_id": post["id"], "ref": post["ref"], "media_ref": post["media_ref"],
                                                       "title": post["title"][:120]})
        _after_write(post, None)
    return {"ok": True, "created": created, "post_id": post["id"], "post": post}


def post_from_material(args: dict) -> dict:
    """A draft from what another app hands over; the same thing and platform give back the draft they already made."""
    import mercator_materials as materials
    fields = materials.post_fields(args)

    def run(conn):
        if fields["origin_ref"]:
            row = conn.execute("SELECT id FROM posts WHERE origin_ref=? AND platform=? AND media_ref=? AND caption=? AND status!='archived' "
                               "ORDER BY id LIMIT 1", (fields["origin_ref"], fields["platform"], fields.get("media_ref", ""), fields.get("caption", ""))).fetchone()
            if row:
                return publishing.get_post(conn, row["id"], metrics=False), False
        return publishing.upsert_post(conn, fields)[0], True

    post, created = _store(run)
    if created:
        mercator_family.emit("mercator.post.drafted", {"post_id": post["id"], "ref": post["ref"], "media_ref": post["origin_ref"], "title": post["title"][:120]})
        mercator_family.link_ref(post["ref"], post["origin_ref"], "publishes", from_label=post["title"][:80])
    return {"ok": True, "created": created, "post_id": post["id"], "ref": post["ref"], "post": post}


def post_attach_media(args: dict) -> dict:
    import mercator_materials as materials
    path, _ = materials.keep_file(args["path"])
    source = args.get("source") or ""

    def run(conn):
        before = publishing.get_post(conn, args["post_id"], metrics=False)
        fields = {"post_id": before["id"], "media_ref": str(path)}
        if source and not before["origin_ref"]:
            fields["origin_ref"] = source
        return publishing.upsert_post(conn, fields)[0], before

    post, before = _store(run)
    mercator_family.link_ref(post["ref"], source, "publishes", from_label=post["title"][:80])
    return {"ok": True, "post": post, "undo": {"tool": "post_upsert", "arguments": {
        "post_id": post["id"], "media_ref": before["media_ref"], "origin_ref": before["origin_ref"]}}}


# ------------------------------------------------------------------ launches

def ask_hub(path: str) -> tuple[int, dict, bytes]:
    """One GET to the Hub with this app's token: ``(status, headers, body)``, status 0 when it does not answer."""
    from hoard_link import fam_gestures
    status, headers, answer = fam_gestures.ask_hub("GET", path, timeout=60.0)
    if answer is None:
        return 0, {}, b""
    with answer:
        return status, headers, answer.read()


def _launch(fn: Callable[..., Any], *, write: bool = True) -> Any:
    import mercator
    return _store(lambda c: fn(c, mercator.DATA), write=write)


def _launch_done(launch: dict, **extra: Any) -> dict:
    return {"ok": True, **extra, "launch_id": launch["id"], "ref": launch["ref"], "launch": launch}


def _paths(conn: Any, data: Any, launch: dict) -> dict:
    return {f["id"]: found[0] for f in launch["files"] if (found := launches.path_of(data, conn, launch["id"], f["id"]))}


def launch_create(args: dict) -> dict:
    """Start a launch from a file, a text, a product of the catalogue or the thing of another app; the same source gives back its launch."""
    import mercator
    import mercator_materials as materials
    source = str(args.get("source") or "")
    if source:
        known = _store(lambda c: c.execute("SELECT id FROM launches WHERE source_ref=? AND status!='archived' ORDER BY id LIMIT 1", (source,)).fetchone(), write=False)
        if known:
            launch = launch_add({**{k: v for k, v in args.items() if k in ("path", "text", "title", "source")}, "launch_id": known["id"]})["launch"] if args.get("path") else \
                _launch(lambda c, d: launches.get(c, d, known["id"]), write=False)
            return _launch_done(launch, created=False)
    fields = {k: args[k] for k in ("title", "description", "tags", "price", "currency", "notes") if args.get(k) not in (None, "")}
    if source:
        fields["source_ref"] = source
    files: list[tuple[Any, str]] = [(args["path"], "")] if args.get("path") else []
    card = args.get("product")
    if args.get("product_id"):
        fields["product_id"] = str(args["product_id"])
        found = catalog_card({"product_id": args["product_id"]})
        folder = materials._folder(str(args["product_id"]))
        card = {**found, "name": found["title"]}
        files += [(path, "") for path, _ in (materials._product_files(folder) if folder else [])]
    if isinstance(card, dict):
        for key, name in (("title", "name"), ("description", "description"), ("tags", "tags"), ("price", "price"), ("currency", "currency")):
            if card.get(name) and key not in fields:
                fields[key] = card[name]
        files += [(p, "") for p in card.get("photos") or [] if isinstance(p, str)]
    if args.get("text"):
        text = materials.plain(str(args["text"]))
        fields.setdefault("description", text)
        fields.setdefault("title", next(iter(text.splitlines()), "")[:120])
    if not fields.get("title"):
        fields["title"] = mercator.Path(str(args["path"])).stem.replace("_", " ") if args.get("path") else "Sin título"

    def run(conn, data):
        launch = launches.create(conn, data, fields)
        for path, name in files:
            launches.add_file(conn, data, launch["id"], path, name=name, source=source if path == args.get("path") else "")
        return launches.get(conn, data, launch["id"])

    launch = _launch(run)
    if source and not args.get("path") and not args.get("text"):
        launch = launch_gather({"launch_id": launch["id"], "source": source})["launch"]
    mercator_family.emit("mercator.launch.created", {"launch_id": launch["id"], "ref": launch["ref"], "title": launch["title"][:120]})
    mercator_family.link_ref(launch["ref"], source, "sells", from_label=launch["title"][:80])
    return _launch_done(launch, created=True, undo={"tool": "launch_update", "arguments": {"launch_id": launch["id"], "status": "archived"}})


def launch_add(args: dict) -> dict:
    """Put a file, a text or another app's thing into a launch."""
    import mercator_materials as materials
    source = str(args.get("source") or "")
    if source and not args.get("path") and not args.get("text"):
        return launch_gather({"launch_id": args["launch_id"], "source": source})

    def run(conn, data):
        added = []
        if args.get("path"):
            file, new = launches.add_file(conn, data, args["launch_id"], args["path"], name=str(args.get("title") or "") if args.get("role") == "file" else "", source=source, role=args.get("role") or "")
            added = [file] if new else []
        if args.get("text"):
            launch = launches.get(conn, data, args["launch_id"], deep=False)
            text = materials.plain(str(args["text"]))
            if text not in launch["description"]:
                launches.update(conn, data, launch["id"], {"description": f"{launch['description']}\n\n{text}".strip()})
        if not args.get("path") and not args.get("text"):
            raise ValueError("Indica path, text o source")
        return launches.get(conn, data, args["launch_id"]), added

    launch, added = _launch(run)
    mercator_family.link_ref(launch["ref"], source, "uses", from_label=launch["title"][:80])
    return _launch_done(launch, added=[f["id"] for f in added], **({"undo": {"tool": "launch_remove_file", "arguments": {"launch_id": launch["id"], "file_id": added[0]["id"]}}} if added else {}))


def launch_gather(args: dict) -> dict:
    """Bring the files, pictures and text of another app's thing through the Hub."""
    import tempfile
    from pathlib import Path
    source = str(args.get("source") or "") or _launch(lambda c, d: launches.get(c, d, args["launch_id"], deep=False), write=False)["source_ref"]
    if not source.startswith("hoard://"):
        raise ValueError("Indica la cosa de la que sale (hoard://…)")
    with tempfile.TemporaryDirectory(prefix="mercator-launch-") as work:
        got = launches.pull(source, ask_hub, Path(work))
        if got["error"]:
            return {**_launch_done(_launch(lambda c, d: launches.get(c, d, args["launch_id"]), write=False)), "ok": False, "error": got["error"], "added": []}

        def run(conn, data):
            launch = launches.get(conn, data, args["launch_id"], deep=False)
            added = [file["id"] for path, name in got["files"] for file, new in [launches.add_file(conn, data, launch["id"], path, name=name, source=source)] if new]
            fields = {}
            if got["title"] and launch["title"] == "Sin título":
                fields["title"] = got["title"][:300]
            if got["text"] and not launch["description"]:
                fields["description"] = got["text"]
            if fields:
                launches.update(conn, data, launch["id"], fields)
            return launches.get(conn, data, launch["id"]), added

        launch, added = _launch(run)
    mercator_family.link_ref(launch["ref"], source, "uses", from_label=launch["title"][:80])
    return _launch_done(launch, added=added)


def launch_nearby(args: dict) -> dict:
    return launches.nearby(_launch(lambda c, d: launches.get(c, d, args["launch_id"], deep=False), write=False), ask_hub)


def launch_remove_file(args: dict) -> dict:
    def run(conn, data):
        gone = launches.remove_file(conn, data, args["launch_id"], args["file_id"])
        return launches.get(conn, data, args["launch_id"]), gone
    launch, gone = _launch(run)
    return _launch_done(launch, **({"undo": {"tool": "launch_add", "arguments": {"launch_id": launch["id"], "path": gone["path"]}}} if gone["path"] else {}))


def launch_page(args: dict) -> dict:
    """The page of a launch, served on this computer with its order form."""
    import tempfile
    from pathlib import Path
    launch, paths = _launch(lambda c, d: (lambda found: (found, _paths(c, d, found)))(launches.get(c, d, args["launch_id"])), write=False)
    slug = launch["website"] or f"{launches.slug_of(launch['title'])}-{launch['id']}"
    with tempfile.TemporaryDirectory(prefix="mercator-page-") as work:
        form = launches.page(Path(work), launch, paths)
        made = _website("publish", {"slug": slug, "source": work, "title": launch["title"][:120], "start_with_hub": False, "form": form})
    if launch["website"] != slug:
        launch = _launch(lambda c, d: launches.update(c, d, launch["id"], {"website": slug}))
    return _launch_done(launch, site=made["site"], undo=made["undo"])


def launch_package(args: dict) -> dict:
    """A ZIP with the photos in order, the files, the listing and the texts of the posts."""
    import mercator
    launch, paths = _launch(lambda c, d: (lambda found: (found, _paths(c, d, found)))(launches.get(c, d, args["launch_id"])), write=False)
    target = launches.package(mercator.DATA, launch, paths)
    return {"ok": True, "launch_id": launch["id"], "path": str(target.resolve()), "name": f"{launches.slug_of(launch['title'])}.zip", "bytes": target.stat().st_size,
            "missing": [c["text"]["es"] for c in launch["checks"] if not c["ok"]]}


def launch_plan_posts(args: dict) -> dict:
    result = _launch(lambda c, d: launches.plan_posts(c, d, args["launch_id"], platforms=args.get("platforms") or None, start=str(args.get("start") or ""),
                                                      every_days=args.get("every_days", 2), hour=str(args.get("hour") or "")))
    for post in result["created"]:
        _after_write(post, None)
    made = result["created"]
    return {**result, "launch_id": result["launch"]["id"], "ref": result["launch"]["ref"], "posts": [{"id": p["id"], "ref": p["ref"], "platform": p["platform"], "scheduled_at": p["scheduled_at"]} for p in made]}


def launch_list(args: dict) -> dict:
    import launch_series
    return launch_series.with_waiting(_launch(lambda c, d: launches.listing(c, d, status=args.get("status") or "", q=args.get("q") or "", limit=int(args.get("limit") or 200)), write=False))


def launch_series_package(args: dict) -> dict:
    import launch_series
    target = launch_series.package(args["series_id"])
    return {"ok": True, "path": str(target.resolve()), "name": target.name, "bytes": target.stat().st_size}


def _series(name: str) -> Callable[[dict], Any]:
    def run(args: dict) -> Any:
        import launch_series
        known = {"start": lambda: launch_series.start(args), "get": lambda: launch_series.get(args["series_id"]), "list": launch_series.listing, "stop": lambda: launch_series.stop(args["series_id"]),
                 "resume": lambda: launch_series.go_on(args["series_id"]), "keep": lambda: launch_series.keep(args["series_id"], args.get("items"), args.get("what") or "all")}
        return known[name]()
    return run


def sales_import_csv(args: dict) -> dict:
    import mercator
    import mercator_materials as materials
    text, columns = materials.read_table(args)
    result = mercator.import_sales_batch(text, columns)
    return {"ok": True, **result, "columns": columns, "ref": f"hoard://mercator/sale-batch/{result['batch']}",
            "undo": {"tool": "sales_batch_undo", "arguments": {"batch": result["batch"]}}}


def sales_batch_undo(args: dict) -> dict:
    import mercator
    return mercator.sales_batch_undo(args["batch"])


def website_from_material(args: dict) -> dict:
    """Serve a page, a folder or a ZIP on this computer; the address comes from the title and stays with the site."""
    import tempfile
    from pathlib import Path
    import mercator_materials as materials
    title = str(args.get("title") or "").strip() or Path(str(args["path"])).stem
    slug = args.get("slug") or materials.slug_of(title)
    with tempfile.TemporaryDirectory(prefix="mercator-page-") as work:
        return _website("publish", {"slug": slug, "source": str(materials.site_source(args["path"], Path(work))), "title": title[:120],
                                    "start_with_hub": False})


def crm_company_from_contact(args: dict) -> dict:
    """The company of a contact card; one that is already here is given back unchanged."""
    import mercator_materials as materials
    fields = materials.company_fields(args)

    def run(conn):
        wanted = fields["name"].casefold()
        for row in crm.company_choices(conn)["companies"]:
            if (row["name"] or "").casefold() == wanted:
                return crm.get(conn, "company", row["id"]), False
        return crm.save(conn, "company", fields), True

    company, created = _store(run)
    result = _crm_result("company", company) if created else {"ok": True, "company": company}
    return {**result, "created": created}


def crm_text_add(args: dict) -> dict:
    """A message or a note goes to the history of a deal, or opens a deal in a company."""
    import mercator_materials as materials
    kind, ident = materials.target_of(args["target"])
    text, source = str(args["text"]).strip(), args.get("source") or ""

    def run(conn):
        if kind == "deal":
            crm.activity_add(conn, {"deal_id": ident, "note": text[:8000], "source_ref": source})
            return crm.get(conn, "deal", ident), False
        title = str(args.get("title") or "").strip() or next(iter(text.splitlines()), "")
        if source:
            existing = conn.execute("SELECT id FROM crm_deals WHERE company_id=? AND json_extract(body, '$.source_ref')=? LIMIT 1", (ident, source)).fetchone()
            if existing:
                return crm.get(conn, "deal", existing["id"]), False
        return crm.save(conn, "deal", {"company_id": ident, "title": title.lstrip("# ")[:200], "notes": text[:8000], "source_ref": source}), True

    deal, created = _store(run)
    if source:
        mercator_family.link_ref(deal["ref"], source, "related", from_label=deal["title"])
    return {"ok": True, "created": created, "deal": deal}


def campaign_draft_from_asset(args: dict) -> dict:
    receipt, post = _store(lambda c: campaign.create_draft(c, args))
    if post:
        mercator_family.emit("mercator.post.drafted", {"post_id": post["id"], "ref": post["ref"],
                                                       "media_ref": post["media_ref"], "title": post["title"][:120]})
        _after_write(post, None)
        mercator_family.link_ref(post["ref"], args["payload"]["creative"]["uri"], "related")
    return receipt


def post_campaign_revision_save(args: dict) -> dict:
    result = _store(lambda c: campaign.save_revision(c, args))
    mercator_family.link_ref(result["post"]["uri"], args["creative"]["uri"], "related")
    return result


def attach_finding(args: dict) -> dict:
    result = _store(lambda c: campaign.attach_finding(c, args))
    if result["status"] == "done":
        mercator_family.link_ref(result["result"]["uri"], result["details"]["chart"]["uri"], "related")
    return result


def post_campaign_send(args: dict) -> dict:
    prepared = _store(lambda c: campaign.prepare_dataset(c, args), write=False)
    if "status" in prepared:
        return prepared
    previous = prepared["previous"]
    if previous and previous["status"] != "pending":
        return previous
    return _save_campaign_receipt(prepared, campaign.receive_dataset(mercator_family.call, prepared))


def post_campaign_check_delivery(args: dict) -> dict:
    prepared = _store(lambda c: campaign.saved_dataset(c, args["post_id"], args["request_id"]), write=False)
    if prepared is None:
        return {"status": "missing", "request_id": args["request_id"]}
    if prepared["previous"]["status"] == "done":
        return prepared["previous"]
    return _save_campaign_receipt(prepared, campaign.check_dataset(mercator_family.call, prepared))


def _save_campaign_receipt(prepared: dict, result: dict) -> dict:
    receipt = _store(lambda c: campaign.save_dataset_receipt(c, prepared, result))
    if receipt["status"] == "done":
        mercator_family.link_ref(prepared["envelope"]["origin"]["uri"], receipt["result"]["uri"], "related")
    return receipt


def sales_batch_get(args: dict) -> dict:
    import mercator
    return mercator.sales_batch(args.get("batch"))


def _vulcan_catalog(folder: str) -> tuple[dict | None, str]:
    """One answer of Vulcan's ``listings_export_catalog``: ``(payload, "")`` or ``(None, why)``."""
    answer = mercator_family.call("vulcan", "listings_export_catalog", {"folder": folder} if folder else {}, timeout=120.0)
    if not answer.get("ok"):
        return None, "Vulcan no respondió: " + str(answer.get("error") or "¿está Vulcan arrancado?")[:200]
    payload = answer.get("result")
    if isinstance(payload, dict) and payload.get("ok") is False:
        return None, "Vulcan: " + str(payload.get("error") or "error")[:200]
    if not isinstance(payload, dict) or not isinstance(payload.get("listings"), list):
        return None, "Vulcan devolvió un formato de catálogo desconocido"
    return payload, ""


def catalog_from_vulcan(args: dict) -> dict:
    import mercator
    folder = str(args.get("folder") or "")
    payload, why = _vulcan_catalog(folder)
    if payload is None:
        return {"ok": False, "error": why}
    listings, missing = payload["listings"], 0
    if payload.get("truncated"):
        # A long answer arrives cut: ask again for each product folder, and say how many are still not here.
        by_ref = {str(item.get("ref")): item for item in listings if isinstance(item, dict)}
        base = Path(folder) if folder and Path(folder).is_dir() else mercator.product_root()
        total = payload.get("count") if isinstance(payload.get("count"), int) else len(by_ref)
        for child in sorted(base.iterdir()) if base.is_dir() else []:
            if len(by_ref) >= total:
                break
            if child.is_dir():
                part, _ = _vulcan_catalog(str(child))
                by_ref.update({str(item.get("ref")): item for item in (part or {}).get("listings", []) if isinstance(item, dict)})
        listings, missing = list(by_ref.values()), max(0, total - len(by_ref))
    counts = _store(lambda c: cults_catalog.upsert(c, listings, "vulcan"))
    return {"ok": True, "received": len(listings), "missing": missing, **counts}


def catalog_search(args: dict) -> dict:
    import mercator
    return mercator.catalog_query(**args)


def catalog_card(args: dict) -> dict:
    import catalog_preview
    import mercator
    return catalog_preview.preview(mercator.product_root(), args["product_id"], cults_catalog.list_items(mercator.DB))


def sales_search(args: dict) -> dict:
    import mercator
    return mercator.sales_query(**args)


#: Replaced in tests; ``(system, user) -> text | None``.
llm: Callable[[str, str], str | None] | None = None


def _default_llm(system: str, user: str) -> str | None:
    try:
        from hoard_link import config as cfg_mod
        from hoard_link import link as link_mod
    except Exception:  # noqa: BLE001 - no httpx (the model backend needs it): no suggestions
        return None

    async def run() -> str | None:
        base = cfg_mod.LinkConfig.load(None, app="mercator")
        cfg = cfg_mod.LinkConfig(app="mercator", only_resident=True, faustus_urls=base.faustus_urls, faustus_token=base.faustus_token,
                                 comfy_url=base.comfy_url, capabilities=base.capabilities, gpu_lease=False)
        async with link_mod.Link(cfg) as link:
            res = await link.resolve("llm")
            if not res.resolved or res.details.get("resident") is False:
                return None
            out = await link.chat([{"role": "system", "content": system}, {"role": "user", "content": user}],
                                  max_tokens=500, temperature=0.7, effort="off")
            return out.text

    try:
        return asyncio.run(asyncio.wait_for(run(), timeout=60))
    except Exception:  # noqa: BLE001
        return None


def post_caption_suggest(args: dict) -> dict:
    """Up to three caption proposals from a language model that is already loaded; never loads one."""
    def read(conn):
        if args.get("post_id"):
            return publishing.get_post(conn, args["post_id"], metrics=False)
        return None
    post = _store(read, write=False)
    platform = args.get("platform") or (post["platform"] if post else publishing.DEFAULT_PLATFORM)
    if platform not in publishing.PLATFORMS:
        raise ValueError("platform no válida: " + ", ".join(publishing.PLATFORMS))
    title = args.get("title") or (post["title"] if post else "")
    notes = args.get("notes") or (post["notes"] if post else "")
    if not title and not notes:
        raise ValueError("Indica post_id, title o notes")
    meta = publishing.PLATFORMS[platform]
    limit = meta["caption_limit"] or 1000
    system = (f"Escribe 3 propuestas de texto para una publicación de {meta['label']} en el idioma del título, "
              f"de como máximo {limit} caracteres cada una. Usa SOLO los datos dados; no inventes características, cifras ni fechas. "
              "Devuelve una propuesta por línea, numeradas 1., 2., 3., sin comentarios.")
    user = f"Título: {title}\nNotas: {notes or '(sin notas)'}"
    text = (llm or _default_llm)(system, user)
    if not text:
        return {"ok": False, "error": "No hay un modelo de lenguaje residente al que llegar (Hoard Link); el texto se escribe a mano."}
    options = [re.sub(r"^\s*\d+[.)]\s*", "", ln).strip() for ln in text.splitlines() if re.match(r"^\s*\d+[.)]", ln)]
    options = [o[:limit] for o in options if o][:3] or [text.strip()[:limit]]
    return {"ok": True, "platform": platform, "suggestions": options, "note": "Propuestas sin verificar: revisa los datos antes de publicar."}


# ------------------------------------------------------------------ catalogue

def plausible_query(args):
    """Read external statistics, then store the exact source response and query."""
    import plausible_stats as stats
    body = stats.query_body(args)
    project = args.get('project') or 'website'
    if not isinstance(project, str) or not re.fullmatch(r'[a-zA-Z0-9_-]{1,100}', project):
        raise ValueError('Invalid project identifier')
    response, origin = stats.fetch(body)
    return _store(lambda conn: stats.capture(conn, project, body, response, origin))

def plausible_history(args):
    import plausible_stats as stats
    return _store(lambda conn: stats.list_snapshots(conn, args.get('project',''), args.get('limit',20)))


def plausible_compare(args):
    import plausible_stats as stats
    return _store(lambda conn: stats.compare_saved(conn, args["before_id"], args["after_id"]), write=False)
LINK_HEALTH = "mercator_link_health"


TOOLS: list[dict[str, Any]] = [
    {"name": LINK_HEALTH,
     "description": "Check the HTTP tool connection. Read-only.\nComprobar la conexión HTTP de herramientas.",
     "inputSchema": _schema({}),
     "annotations": {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False},
     "run": lambda args: {"ok": True, "app": "mercator", "status": "ready"}},
    {"name": "mercator_catalog",
     "description": "Search local Cults listings by name; find the ones without tags or listing. Read-only.\n"
                    "Buscar fichas locales de Cults por nombre y revisar cuáles carecen de etiquetas o ficha. Solo lectura; "
                    "sinónimos: catálogo, modelos, productos, tags.",
     "inputSchema": _schema({"query": STRING, "untagged": BOOLEAN, "missing": BOOLEAN, "offset": INTEGER, "limit": INTEGER}),
     "annotations": {"readOnlyHint": True, "openWorldHint": False}, "run": catalog_search},
    {"name": "mercator_catalog_preview",
     "description": "Compare local mobile and desktop covers by product ID from mercator_catalog. Read-only.\n"
                    "Revisar fotos en orden, ausencias y porcentaje de recorte en las portadas 16:9 y 4:5. Sin publicar.",
     "inputSchema": _schema({"product_id": STRING}, ["product_id"]),
     "annotations": {"readOnlyHint": True, "openWorldHint": False}, "run": catalog_card},
    {"name": "mercator_sales",
     "description": "Imported Cults sales by product, totals per currency. Read-only.\n"
                    "Consultar ventas de Cults importadas por producto, con totales separados por moneda. Solo lectura; "
                    "sinónimos: ventas, ingresos, qué vende.",
     "inputSchema": _schema({"product": STRING, "limit": INTEGER}),
     "annotations": {"readOnlyHint": True, "openWorldHint": False}, "run": sales_search},
    {"name": "posts_list",
     "description": "List publishing posts (reels, shorts, videos, Cults listings) by status, platform, date.\n"
                    "Lista las publicaciones del plan de publicación. Sinónimos: calendario de publicaciones, reels programados, "
                    "borradores, qué toca publicar, shorts, vídeos, Cults3D.",
     "inputSchema": _schema({"status": STATUS, "platform": PLATFORM, "from": STRING, "to": STRING, "q": STRING,
                             "limit": INTEGER, "offset": INTEGER}),
     "annotations": _ann(True), "run": posts_list},
    {"name": "post_get",
     "description": "One post with caption, hashtags, media and metric snapshots.\n"
                    "Una publicación con su texto, hashtags, media y lecturas de métricas. Sinónimos: ver publicación, detalle, métricas.",
     "inputSchema": _schema({"post_id": INTEGER}, ["post_id"]), "annotations": _ann(True), "run": post_get},
    {"name": "post_upsert",
     "description": "Create or edit a post: platform, title, caption, hashtags, media_ref, status, dates (write).\n"
                    "Crea o edita una publicación (idea, borrador, programada, publicada, archivada). Sinónimos: apunta un reel, "
                    "guarda el texto del post, añade hashtags, nueva publicación.",
     "inputSchema": _schema({"post_id": INTEGER, "platform": PLATFORM, "title": STRING, "caption": STRING,
                             "hashtags": {"type": "array", "items": STRING}, "media_ref": STRING, "status": STATUS,
                             "scheduled_at": NULLABLE_STRING, "published_at": NULLABLE_STRING, "url": STRING,
                             "notes": STRING, "external_id": STRING, "origin_ref": STRING}),
     "annotations": _ann(False, False), "run": post_upsert},
    {"name": "post_schedule",
     "description": "Schedule a post for a date and time (write); it appears in the family agenda.\n"
                    "Programa una publicación para una fecha y hora. Sinónimos: agendar reel, programar post, publicar el día.",
     "inputSchema": _schema({"post_id": INTEGER, "scheduled_at": STRING}, ["post_id", "scheduled_at"]),
     "annotations": _ann(False, True), "run": post_schedule},
    {"name": "post_publish",
     "description": "Mark a post as published with its real URL (write).\n"
                    "Marca una publicación como publicada con su enlace real. Sinónimos: ya está subido, publicado, poner la URL.",
     "inputSchema": _schema({"post_id": INTEGER, "url": STRING, "published_at": STRING}, ["post_id"]),
     "annotations": _ann(False, True), "run": post_publish},
    {"name": "post_metrics_add",
     "description": "Record a metrics snapshot for a post: views, likes, comments, shares, saves, sales, revenue (write).\n"
                    "Anota una lectura de métricas de una publicación. Sinónimos: visualizaciones, me gusta, guardados, ventas, ingresos.",
     "inputSchema": _schema({"post_id": INTEGER, "ts": STRING, "views": INTEGER, "likes": INTEGER, "comments": INTEGER,
                             "shares": INTEGER, "saves": INTEGER, "sales": INTEGER, "revenue": STRING, "currency": STRING},
                            ["post_id"]),
     "annotations": _ann(False, False), "run": post_metrics_add},
    {"name": "posts_stats",
     "description": "Publishing totals per platform, best weekdays and hours, top posts. Read-only.\n"
                    "Estadísticas de publicación: totales por plataforma, mejores horas y días, publicaciones que más funcionan. "
                    "Sinónimos: cuándo publicar, mejores horas, rendimiento de reels.",
     "inputSchema": _schema({"platform": PLATFORM}), "annotations": _ann(True), "run": posts_stats},
    {"name": "post_metrics_compare",
     "description": "Compare a post's saved metric snapshots between two instants: deltas and growth. Read-only.\n"
                    "Latest whole snapshot at or before each instant; omitted metrics stay unknown, no backfill. "
                    "ISO timestamps: offsets recommended; naive times use the machine's local timezone. "
                    "Returns actual endpoint snapshots, per-metric deltas and percent change. Read-only. "
                    "Missing values stay null; revenues are compared only in the same currency. "
                    "Observed changes, not sums of daily activity or profit. Negative changes are preserved.\n"
                    "Compara la evolución de una publicación entre dos fechas: visitas, interacciones, ventas e ingresos. "
                    "Sinónimos: crecimiento, diferencia de métricas, cuánto ha subido, variación de visitas.",
     "inputSchema": _schema({"post_id": INTEGER, "from_ts": STRING, "to_ts": STRING},
                            ["post_id", "from_ts", "to_ts"]),
     "annotations": _ann(True), "run": post_metrics_compare},
    {"name": "post_draft_from_media",
     "description": "Create a draft post from a media reference (render, production, model) (write).\n"
                    "Crea un borrador de publicación a partir de un vídeo o modelo de otra app. Sinónimos: preparar post del render, "
                    "borrador desde Lumiere, Prospero o Vulcan.",
     "inputSchema": _schema({"media_ref": STRING, "title": STRING, "platform": PLATFORM}, ["media_ref", "title"]),
     "annotations": _ann(False, True), "run": post_draft_from_media},
    {"name": "post_caption_suggest",
     "description": "Suggest up to three captions with a language model already loaded; fails clearly without one.\n"
                    "Propone textos para una publicación solo si hay un modelo ya cargado. Sinónimos: sugerir texto, redactar caption, pie de foto.",
     "inputSchema": _schema({"post_id": INTEGER, "title": STRING, "notes": STRING, "platform": PLATFORM}),
     "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": False, "openWorldHint": False},
     "run": post_caption_suggest},
    {"name": "sales_batch_get",
     "description": "The sales lines added by one Cults CSV import (a batch). Read-only.\n"
                    "Las ventas que añadió una importación de CSV de Cults (un lote). Sinónimos: lote de ventas, ingresos importados.",
     "inputSchema": _schema({"batch": STRING}, ["batch"]), "annotations": _ann(True), "run": sales_batch_get},
    {"name": "catalog_from_vulcan",
     "description": "Pull Vulcan's listings into the Cults catalogue (write; needs Vulcan running).\n"
                    "Trae las fichas de Vulcan al catálogo de Cults. Sinónimos: sincronizar catálogo, importar fichas de modelos.",
     "inputSchema": _schema({"folder": STRING}), "annotations": _ann(False, True), "run": catalog_from_vulcan},
]
TOOLS.extend([
    {"name":"plausible_query", "description":"Query Plausible v2 and store source-backed website statistics. Requires configured API key.\nConsultar analítica web, páginas, fuentes, conversiones y visitantes reales con procedencia.",
     "inputSchema":_schema({"project":STRING,"site_id":STRING,"date_range":{"oneOf":[STRING,{"type":"array","items":STRING,"minItems":2,"maxItems":2}]},"metrics":{"type":"array","items":STRING},"dimensions":{"type":"array","items":STRING},"filters":{"type":"array","maxItems":50},"order_by":{"type":"array","maxItems":8},"page_size":{"type":"integer","minimum":1,"maximum":1000},"offset":{"type":"integer","minimum":0,"maximum":1000000}},["site_id"]),
     "annotations":{"readOnlyHint":False,"destructiveHint":False,"idempotentHint":True,"openWorldHint":True},"run":plausible_query},
    {"name":"plausible_history", "description":"Read saved website-statistics snapshots without network access. Read-only.\nLeer históricos de analítica web con consulta, fecha, origen y valores exactos.",
     "inputSchema":_schema({"project":STRING,"limit":INTEGER}),"annotations":_ann(True),"run":plausible_history},
    {"name":"plausible_compare", "description":"Compare two compatible saved website-statistics snapshots without refreshing the source.\n"
                                               "Compara valores y cambios por dimensión de dos capturas guardadas.",
     "inputSchema":_schema({"before_id":STRING,"after_id":STRING}, ["before_id","after_id"]),
     "annotations":_ann(True),"run":plausible_compare},
])
CRM_FILTERS = {"project": STRING, "owner": STRING, "stage": {"type": "string", "enum": list(crm.STAGES)}, "company_id": STRING, "q": STRING}
CRM_COMMON = {"id": STRING, "expected_revision": {"type": "integer", "minimum": 1}, "project": STRING, "owner": STRING, "notes": STRING, "people_ref": STRING, "source_ref": STRING}


def _crm_result(kind, row):
    if rehearsing():
        return {"ok": True, kind: row}
    for ref in [row.get('people_ref', ''), row.get('source_ref', ''), *row.get('document_refs', [])]:
        if ref:
            mercator_family.link_ref(row['ref'], ref, 'related', from_label=row.get('name') or row.get('title', ''))
    return {"ok": True, kind: row}


def _crm_save(kind, args):
    return _crm_result(kind, _store(lambda c: crm.save(c, kind, args)))


def _crm_from_submission(args):
    inbox = _website("submissions", {"slug": args["slug"], "source": args["source"], "reference": args["reference"], "limit": 1})
    item = next((row for row in inbox["submissions"]
                 if row["source"] == args["source"] and row["reference"] == args["reference"]), None)
    if not item:
        raise PublicationError("unknown_submission", "The form submission is no longer available.")
    deal, created = _store(lambda c: crm.deal_from_submission(c, item, args["company_id"]))
    result = _crm_result("deal", deal) if created else {"ok": True, "deal": deal}
    return {**result, "created": created}


def _crm_share_followup(args):
    deal = _store(lambda c: crm.get(c, "deal", args["id"]), write=False)
    if not deal["next_action"]:
        raise ValueError("Save the follow-up action first.")
    fields = {"direction": "i_owe", "text": deal["next_action"], "source_kind": "manual", "source_ref": deal["ref"]}
    if deal["due_on"]:
        fields["due"] = deal["due_on"]
    contact = mercator_links.fam_open.parse(deal.get("people_ref"))
    if contact and contact["app"] == "people" and contact["kind"] == "person":
        fields["person"] = contact["id"]
    reply = mercator_family.call("people", "commitment_add", fields, timeout=8)
    result = reply.get("result") or {}
    commitment = result.get("commitment") or {}
    if not reply.get("ok") or not commitment.get("id"):
        return {"ok": False, "error": reply.get("error") or result.get("error") or "Commitment unavailable"}
    ref = f"hoard://people/commitment/{commitment['id']}"
    mercator_family.link_ref(deal["ref"], ref, "related", from_label=deal["title"], to_label=deal["next_action"])
    return {"ok": True, "ref": ref, "created": bool(result.get("created")), "due": commitment.get("due")}


def _crm_patch(args):
    return _crm_result(args['kind'], _store(lambda c: crm.patch(
        c, args['kind'], args['id'], args['fields'])))


TOOLS.extend([
    {"name": "crm_patch", "description": "Apply only changed fields to an existing company or opportunity atomically; retain other current fields.\nGuardar campos cambiados sin pisar otros cambios de Faustus.",
     "inputSchema": _schema({"kind": {"type": "string", "enum": ["company", "deal"]},
                              "id": STRING, "fields": {"type": "object"}}, ["kind", "id", "fields"]),
     "annotations": _ann(False, False), "run": _crm_patch},
    {"name": "crm_deal_from_submission", "description": "Open or create the deal for a form submission. Use its slug, source and reference.\n"
                                                       "Abre o crea una oportunidad a partir del envío de una web.",
     "inputSchema": _schema({"slug": STRING, "source": STRING, "reference": STRING, "company_id": STRING},
                            ["slug", "source", "reference", "company_id"]),
     "annotations": _ann(False, True), "run": _crm_from_submission},
    {"name": "crm_share_followup", "description": "Record an existing deal action as a commitment in the contacts app.\n"
                                                 "Anota el compromiso y devuelve la dirección del destino.",
     "inputSchema": _schema({"id": STRING}, ["id"]),
     "annotations": _ann(False, True), "run": _crm_share_followup},
    {"name": "crm_company_save", "description": "Crear o editar una empresa/cliente con proyecto, responsable y referencia People (write).\nPara editar: id y expected_revision.",
     "inputSchema": _schema({**CRM_COMMON, "name": STRING, "segment": STRING}), "annotations": _ann(False, False), "run": lambda a: _crm_save('company', a)},
    {"name": "crm_deal_save", "description": "Crear o editar una oportunidad comercial: IA, desarrollo o encargo 3D (write).\nEtapas, importe estimado, probabilidad del propietario y próxima acción. Editar requiere expected_revision; ganado no es cobrado.",
     "inputSchema": _schema({**CRM_COMMON, "company_id": STRING, "title": STRING, "stage": {"type": "string", "enum": list(crm.STAGES)}, "amount": STRING, "currency": STRING,
                             "probability": {"type": "integer", "minimum": 0, "maximum": 100}, "next_action": STRING, "due_on": STRING, "document_refs": {"type": "array", "items": STRING, "maxItems": 30}}),
     "annotations": _ann(False, False), "run": lambda a: _crm_save('deal', a)},
    {"name": "crm_list", "description": "Buscar empresas y oportunidades por proyecto, etapa, responsable o texto. Read-only.\nListas paginadas; lectura local.",
     "inputSchema": _schema({**CRM_FILTERS, "limit": {"type": "integer", "minimum": 1, "maximum": 500}, "offset": {"type": "integer", "minimum": 0}}), "annotations": _ann(True), "run": lambda a: _store(lambda c: crm.listing(c, a), write=False)},
    {"name": "crm_company_choices", "description": "List company names and IDs for creating or editing a deal. Read-only.\n"
                                                   "Devuelve las empresas disponibles para abrir una oportunidad.",
     "inputSchema": _schema({}), "annotations": _ann(True), "run": lambda _: _store(crm.company_choices, write=False)},
    {"name": "crm_get", "description": "Ficha de empresa u oportunidad con revisión, referencias e historial reciente. Read-only.\nHasta 200 actividades recientes registradas y fechas.",
     "inputSchema": _schema({"kind": {"type": "string", "enum": ["company", "deal"]}, "id": STRING}, ["kind", "id"]), "annotations": _ann(True), "run": lambda a: _store(lambda c: crm.get(c, a['kind'], a['id']), write=False)},
    {"name": "crm_activity_add", "description": "Anotar una interacción comercial real con fuente opcional y fecha (write).\nrequest_id evita duplicar reintentos; no envía mensajes.",
     "inputSchema": _schema({"deal_id": STRING, "note": STRING, "source_ref": STRING, "observed_at": STRING, "request_id": STRING}, ["deal_id", "note"]), "annotations": _ann(False, True), "run": lambda a: _store(lambda c: crm.activity_add(c, a))},
    {"name": "crm_summary", "description": "Resumen comercial por etapa, moneda y seguimientos abiertos. Read-only.\nIncluye seguimientos vencidos, de hoy, de los próximos siete días y sin fecha. Ganado separado de ingresos cobrados.",
     "inputSchema": _schema(CRM_FILTERS), "annotations": _ann(True), "run": lambda a: _store(lambda c: crm.summary(c, a), write=False)},
    {"name": "crm_export", "description": "Exportar CRM filtrado como JSON y CSV con referencias, actividades, fecha y resumen. Read-only.\nEl resultado MCP puede truncarse; para exportación completa usar la interfaz local.",
     "inputSchema": _schema(CRM_FILTERS), "annotations": _ann(True), "run": lambda a: _store(lambda c: crm.export(c, a), write=False)},
])
TOOLS.append({
    "name": "post_media_sources",
    "description": "Search the central work memory for family items that can serve as publication sources.\n"
                   "Busca material de otras aplicaciones para preparar una publicación.",
    "inputSchema": _schema({"q": STRING}, ["q"]),
    "annotations": _ann(True), "run": lambda args: mercator_links.find_media_sources(args["q"]),
})
TOOLS.append({
    "name": "post_share_card",
    "description": "Share a scheduled or published post card in central memory. Returns its original address.\n"
                   "Guarda título, estado, fechas y dirección de la publicación en la memoria central.",
    "inputSchema": _schema({"post_id": INTEGER}, ["post_id"]),
    "annotations": _ann(False, True), "run": post_share_card,
})
TOOLS.append({
    "name": "posts_queue",
    "description": "List overdue, upcoming (seven days) and unscheduled publications. Read-only.\n"
                   "Devuelve recuentos y enlaces para la cola de publicaciones.",
    "inputSchema": _schema({}),
    "annotations": _ann(True), "run": lambda _: _store(publishing.queue, write=False),
})
TOOLS.append({
    "name": "posts_calendar_export",
    "description": "Export scheduled publications as an iCalendar (.ics) download, without changing posts.\n"
                   "Optional from/to are inclusive stored calendar dates YYYY-MM-DD; platform and q narrow the schedule. "
                   "Returns a local download URL and count, never truncated calendar text. Open the URL while Mercator is running. "
                   "A fresh download reflects current data. It is not a subscription; importing does not publish anything. "
                   "Dates without an hour are all-day; offset times become UTC; naive times remain floating local times.",
    "inputSchema": _schema({"from": STRING, "to": STRING, "platform": PLATFORM, "q": STRING}),
    "annotations": _ann(True), "run": posts_calendar_export,
})
def _website(method, args):
    import mercator
    return getattr(mercator.website_publisher(mercator.DATA), method)(**args)


WEBSITE_SLUG = {"type": "string", "description": "Stable lowercase ID, with numbers and hyphens allowed."}
TOOLS.extend([
    {"name": "website_publish", "description": "Publish a local folder or ZIP at a fixed URL; returns an undo token.\nUse the same slug to update the package without changing the URL.",
     "inputSchema": _schema({
         "slug": WEBSITE_SLUG, "source": {"type": "string", "description": "Absolute local folder or ZIP path."},
         "title": STRING, "server": {"type": "string", "description": "Trusted relative Python entry file accepting --port and --db. Omit for static hosting."},
         "source_sha256": {**STRING, "description": "Expected SHA-256 of the ZIP or fingerprint of the folder package."},
         "provenance": {"type": "object", "description": "Pinned order and piece identities from the Hub handoff."},
         "start_with_hub": {"type": "boolean", "default": True, "description": "Enable Mercator in the local Hub keep-alive list."},
         "form": {**_schema(FORM_PROPERTIES, list(FORM_PROPERTIES)),
                  "description": "Declare a static website's POST route for the local inbox."},
     }, ["slug", "source"]), "annotations": _ann(False, True), "run": lambda a: _website("publish", a)},
    {"name": "website_export", "description": "Export a pinned local hosting ZIP. Exporta el ZIP de alojamiento.\nReturns path, SHA-256, provenance and undo.",
     "inputSchema": _schema({"slug": WEBSITE_SLUG, "revision": STRING,
                             "provenance": {"type": "object", "description": "Expected order and source piece identities from publication."}},
                            ["slug", "revision"]),
     "annotations": _ann(False, False), "run": lambda a: _website("export", a)},
    {"name": "website_export_undo", "description": "Remove the exported ZIP. Retira el ZIP exportado.\nUse the token returned by website_export.",
     "inputSchema": _schema({"undo_token": STRING}, ["undo_token"]),
     "annotations": _ann(False, True), "run": lambda a: _website("export_undo", a)},
    {"name": "website_unpublish", "description": "Stop serving a website and keep its files, address and inbox for undo.\nPass the returned token to website_undo to resume it.",
     "inputSchema": _schema({"slug": WEBSITE_SLUG}, ["slug"]),
     "annotations": _ann(False, True), "run": lambda a: _website("unpublish", a)},
    {"name": "website_undo", "description": "Reverse a website publish or unpublish using its current undo token.\nA token applies only until a later change to that website.",
     "inputSchema": _schema({"slug": WEBSITE_SLUG, "undo_token": STRING}, ["slug", "undo_token"]),
     "annotations": _ann(False), "run": lambda a: _website("undo", a)},
    {"name": "website_status", "description": "Read website URLs, serving state, revision and Hub startup state.\nOmit the slug to list all websites and available destination types.",
     "inputSchema": _schema({"slug": WEBSITE_SLUG}), "annotations": _ann(True), "run": lambda a: _website("status", a)},
    {"name": "website_submissions", "description": "Read private form submissions and their test flag. Lee los envíos del formulario.\n"
                                                "Returns references, timestamps and fields, newest first. Filter by pending or handled.",
     "inputSchema": _schema({"slug": WEBSITE_SLUG, "limit": INTEGER, "offset": INTEGER,
                             "state": {"type": "string", "enum": ["pending", "handled"]}, "source": STRING,
                             "reference": STRING}, ["slug"]),
     "annotations": _ann(True), "run": lambda a: _website("submissions", a)},
    {"name": "website_submission_review", "description": "Mark a web form submission handled or make it pending again.\n"
                                                        "Use the source and reference returned by website_submissions.",
     "inputSchema": _schema({"slug": WEBSITE_SLUG, "source": STRING, "reference": STRING, "handled": BOOLEAN},
                            ["slug", "source", "reference", "handled"]),
     "annotations": _ann(False, True), "run": lambda a: _website("submission_review", a)},
    {"name": "website_form_check",
     "description": "Test a live form and confirm its inbox entry. Prueba el formulario y comprueba el buzón.\n"
                    "Posts synthetic data declared in website.json and returns the verdict and an undo action.",
     "inputSchema": _schema({"url": {**STRING, "description": "URL of a live managed website."}}, ["url"]),
     "annotations": _ann(False, False), "run": lambda a: _website("form_check", a)},
    {"name": "website_form_check_undo",
     "description": "Remove the marked test submission. Retira el envío de prueba.\n"
                    "Use the undo token from website_form_check.",
     "inputSchema": _schema({"slug": WEBSITE_SLUG, "undo_token": STRING}, ["slug", "undo_token"]),
     "annotations": _ann(False, True), "run": lambda a: _website("form_check_undo", a)},
])

TOOLS.extend([
    {"name": "post_from_material", "description": "Draft a post from a local photo, clip, text or link (write).\n"
     "Prepara un borrador con la foto, el vídeo, el texto o el enlace de otra app; copia el archivo y guarda de dónde salió. No publica nada.",
     "inputSchema": _schema({"path": {**STRING, "description": "Absolute path of a picture or clip."}, "text": STRING, "url": STRING, "title": STRING,
                             "platform": PLATFORM, "source": {**STRING, "description": "hoard:// address of the original."}}),
     "annotations": _ann(False, True), "run": post_from_material},
    {"name": "launch_list", "description": "Launches in preparation or on sale, with what each one is missing. Read-only.\n"
     "Lista los lanzamientos: qué se va a poner a la venta y qué le falta a cada uno.",
     "inputSchema": _schema({"status": {"type": "string", "enum": list(launches.STATUSES)}, "q": STRING, "limit": INTEGER}),
     "annotations": _ann(True), "run": launch_list},
    {"name": "launch_get", "description": "One launch: listing, files, posts, price and checks. Read-only.\nUn lanzamiento entero, con sus cuentas y lo que falta.",
     "inputSchema": _schema({"launch_id": INTEGER}, ["launch_id"]),
     "annotations": _ann(True), "run": lambda a: _launch_done(_launch(lambda c, d: launches.get(c, d, a["launch_id"]), write=False))},
    {"name": "launch_create", "description": "Start a launch from a file, text, catalogue product or another app's thing (write).\n"
     "Prepara la venta de una pieza, un libro o una lámina: junta sus archivos, fotos, texto y precio. Con source trae todo lo que esa cosa pueda dar. No publica nada.",
     "inputSchema": _schema({"title": STRING, "source": {**STRING, "description": "hoard:// address of the thing to sell."}, "path": STRING, "text": STRING, "product_id": {**STRING, "description": "ID from mercator_catalog."},
                             "product": {"type": "object", "description": "A product card: name, description, tags, price, currency, photos."},
                             "description": STRING, "tags": {"type": "array", "items": STRING}, "price": STRING, "currency": STRING, "notes": STRING}),
     "annotations": _ann(False, True), "run": launch_create},
    {"name": "launch_update", "description": "Edit a launch: title, description, tags, price, costs, shop link, status (write).\n"
     "Cambia la ficha, el precio o los costes. status out con url cuando ya esté a la venta; archived para quitarlo de la lista.",
     "inputSchema": _schema({"launch_id": INTEGER, "title": STRING, "description": STRING, "tags": {"type": "array", "items": STRING}, "price": STRING, "currency": STRING,
                             "costs": {"type": "object", "properties": {k: {"type": ["string", "number", "null"]} for k in launches.COST_KEYS}, "additionalProperties": False},
                             "notes": STRING, "url": STRING, "status": {"type": "string", "enum": list(launches.STATUSES)}, "title_en": STRING, "description_en": STRING,
                             "instructions": STRING, "instructions_en": STRING, "licence": {"type": "string", "enum": ["", *launch_writer.LICENCES]},
                             "rights_ok": {"type": "boolean", "description": "Only when the person says so: they know the piece shows somebody else's character or brand."}}, ["launch_id"]),
     "annotations": _ann(False, True), "run": lambda a: _launch_done(_launch(lambda c, d: launches.update(c, d, a["launch_id"], {k: v for k, v in a.items() if k != "launch_id"})))},
    {"name": "launch_add", "description": "Add a photo, clip, file, text or another app's thing to a launch (write).\n"
     "Añade material a un lanzamiento; el archivo se copia y el mismo no entra dos veces.",
     "inputSchema": _schema({"launch_id": INTEGER, "path": STRING, "text": STRING, "source": STRING, "title": STRING, "role": {"type": "string", "enum": list(launches.ROLES)}}, ["launch_id"]),
     "annotations": _ann(False, True), "run": launch_add},
    {"name": "launch_remove_file", "description": "Take a file out of a launch; it is kept apart for undo (write).\nQuita un archivo de un lanzamiento.",
     "inputSchema": _schema({"launch_id": INTEGER, "file_id": STRING}, ["launch_id", "file_id"]), "annotations": _ann(False, True), "run": launch_remove_file},
    {"name": "launch_order_files", "description": "Order the photos of a launch; the first is the cover (write).\nOrdena las fotos: la primera es la portada.",
     "inputSchema": _schema({"launch_id": INTEGER, "file_ids": {"type": "array", "items": STRING}}, ["launch_id", "file_ids"]),
     "annotations": _ann(False, True), "run": lambda a: _launch_done(_launch(lambda c, d: launches.order_files(c, d, a["launch_id"], a["file_ids"])))},
    {"name": "launch_nearby", "description": "Things in other apps that belong to a launch: renders, models, texts. Read-only.\n"
     "Busca en las demás apps lo que ha salido de la misma pieza o se llama igual, para añadirlo con launch_add.",
     "inputSchema": _schema({"launch_id": INTEGER}, ["launch_id"]), "annotations": _ann(True), "run": launch_nearby},
    {"name": "launch_plan_posts", "description": "Draft one post per network for a launch, dated from start (write).\n"
     "Escribe una publicación por red con el texto cortado a su límite, su foto y su fecha. Sin start quedan en borrador. No publica nada.",
     "inputSchema": _schema({"launch_id": INTEGER, "platforms": {"type": "array", "items": PLATFORM}, "start": {**STRING, "description": "YYYY-MM-DD of the first post."},
                             "every_days": INTEGER, "hour": {**STRING, "description": "HH:MM; by default the hour that has worked best."}}, ["launch_id"]),
     "annotations": _ann(False, True), "run": launch_plan_posts},
    {"name": "launch_page", "description": "Build the launch's web page with an order form and serve it locally (write).\n"
     "Hace la página de la pieza con sus fotos, precio y formulario de encargo, en este equipo. Repetirlo la pone al día en la misma dirección.",
     "inputSchema": _schema({"launch_id": INTEGER}, ["launch_id"]), "annotations": _ann(False, True), "run": launch_page},
    {"name": "launch_package", "description": "ZIP ready to upload: numbered photos, files, listing and post texts.\n"
     "Prepara el ZIP para subir a la tienda y dice qué le falta.",
     "inputSchema": _schema({"launch_id": INTEGER}, ["launch_id"]), "annotations": _ann(False, True), "run": launch_package},
    {"name": "launch_prepare", "description": "Photos, video, listing, price and print files for a folder of pieces, as proposals (write, minutes).\n"
     "Prepara para vender una carpeta de piezas 3D, unas piezas de Vulcan o lanzamientos que ya tienen su archivo: comprueba que se imprimen, hace las fotos y el vídeo, escribe la ficha en español e inglés, "
     "las etiquetas, las instrucciones, la licencia y el precio, y lo deja todo propuesto en cada lanzamiento, con el mismo estilo en toda la serie. No publica nada. Sinónimos: preparar piezas, fotos de producto, fichas en serie.",
     "inputSchema": _schema({"folder": {**STRING, "description": "Absolute folder: each file is a product, each folder inside is one product with its parts."}, "paths": {"type": "array", "items": STRING},
                             "ids": {"type": "array", "items": INTEGER, "description": "Models of Vulcan's library."}, "launch_ids": {"type": "array", "items": INTEGER, "description": "Launches that already have a 3D file."},
                             "group": {"type": "string", "enum": ["auto", "files", "folders"]}, "title": STRING, "licence": {"type": "string", "enum": list(launch_writer.LICENCES)},
                             "look": {"type": "object", "description": "style (studio, oak, walnut, stone, night), colors, palette, finish (matte, satin, silk), backdrop. See product_looks of Vulcan."},
                             "photos": {"type": "array", "items": STRING}, "video_seconds": INTEGER, "price": {**STRING, "description": "One price for all; by default it is worked out from the sales."}, "currency": STRING,
                             "fee_percent": {"type": "number"}, "factor": {"type": "number", "description": "1.2 raises every price by 20%."}, "least": {"type": "number"}, "material": STRING, "layer_mm": {"type": "number"},
                             "infill_pct": INTEGER, "walls": INTEGER, "nozzle_mm": {"type": "number"}, "kind": STRING, "device": {"type": "string", "enum": ["cpu", "gpu"]},
                             "samples": INTEGER, "size": {"type": "array", "items": INTEGER, "description": "Width and height of the photos in pixels."}, "threads": INTEGER, "slice": {"type": "boolean"},
                             "model": {"type": "boolean", "description": "Let the language model word the listing; every figure is checked against the measured ones."}}),
     "annotations": _ann(False), "run": _series("start")},
    {"name": "launch_series_get", "description": "A series of launch_prepare: figures of each piece, what waits and what stands out. Read-only.\n"
     "Cómo va una serie de piezas y qué tiene cada una; stands_out dice lo que no cuadra entre ellas.",
     "inputSchema": _schema({"series_id": STRING}, ["series_id"]), "annotations": _ann(True), "run": _series("get")},
    {"name": "launch_series_list", "description": "The latest series of launch_prepare. Read-only.\nLas últimas series de piezas preparadas.", "inputSchema": _schema({}), "annotations": _ann(True), "run": _series("list")},
    {"name": "launch_series_keep", "description": "Keep what is proposed across a series: all, photos, texts, price or files (write). Only when the person asks.\n"
     "Conserva de una vez lo propuesto en todas las piezas o en algunas.",
     "inputSchema": _schema({"series_id": STRING, "items": {"type": "array", "items": INTEGER}, "what": {"type": "string", "enum": ["all", "photos", "texts", "price", "files"]}}, ["series_id"]),
     "annotations": _ann(False, True), "run": _series("keep")},
    {"name": "launch_series_stop", "description": "Stop a series; what is finished stays (write).\nPara una serie; lo que ya está hecho se queda.", "inputSchema": _schema({"series_id": STRING}, ["series_id"]),
     "annotations": _ann(False, True), "run": _series("stop")},
    {"name": "launch_series_resume", "description": "Go on with a series that stopped and try again what failed (write).\nSigue una serie parada y repite las piezas que fallaron.",
     "inputSchema": _schema({"series_id": STRING}, ["series_id"]), "annotations": _ann(False, True), "run": _series("resume")},
    {"name": "launch_series_package", "description": "One ZIP with a folder for each piece of a series, ready to upload (write).\nUn ZIP con una carpeta por pieza: fotos numeradas, vídeo, archivos, fichas, instrucciones y licencia.",
     "inputSchema": _schema({"series_id": STRING}, ["series_id"]), "annotations": _ann(False, True), "run": launch_series_package},
    {"name": "post_attach_media", "description": "Give a post another photo or clip, copied from a local file (write).\n"
     "Cambia la foto o el vídeo de una publicación; devuelve cómo deshacerlo.",
     "inputSchema": _schema({"post_id": INTEGER, "path": STRING, "source": STRING}, ["post_id", "path"]),
     "annotations": _ann(False, True), "run": post_attach_media},
    {"name": "sales_import_csv", "description": "Import a sales CSV by path or text; finds the columns by name (write).\n"
     "Importa ventas de una tabla y no repite las que ya estaban. Devuelve el lote y cómo deshacerlo.",
     "inputSchema": _schema({"path": STRING, "csv": STRING, "columns": {"type": "object", "additionalProperties": STRING,
                             "description": "date, product, amount, currency, id -> column name. Omit to detect them."}}),
     "annotations": _ann(False, True), "run": sales_import_csv},
    {"name": "sales_batch_undo", "description": "Take back a sales import: remove the lines it added (write).\nDeshace una importación de ventas.",
     "inputSchema": _schema({"batch": STRING}, ["batch"]), "annotations": _ann(False, True), "run": sales_batch_undo},
    {"name": "website_from_material", "description": "Serve an HTML page, folder or ZIP at a local address (write).\n"
     "Publica en este equipo una página hecha en otra app. Con el mismo título actualiza la que ya había; se puede deshacer.",
     "inputSchema": _schema({"path": STRING, "title": STRING, "slug": WEBSITE_SLUG}, ["path"]),
     "annotations": _ann(False, True), "run": website_from_material},
    {"name": "crm_company_from_contact", "description": "Create a client company from a contact card of another app (write).\n"
     "Crea la empresa con los datos del contacto; si ya existe, la devuelve.",
     "inputSchema": _schema({"contact": {"type": ["object", "string"]}, "title": STRING, "source": STRING}, ["contact"]),
     "annotations": _ann(False, True), "run": crm_company_from_contact},
    {"name": "crm_text_add", "description": "File a message or note in a deal, or open a deal in a company (write).\n"
     "Guarda un texto en el historial de una oportunidad; en una empresa, abre una oportunidad con él.",
     "inputSchema": _schema({"target": {**STRING, "description": "deal/<id>, company/<id> or its hoard:// address."}, "text": STRING, "title": STRING, "source": STRING},
                            ["target", "text"]),
     "annotations": _ann(False, True), "run": crm_text_add},
    {"name": "campaign_draft_from_asset", "description": "Receive a creative asset as a publication draft.\n"
     "Conserva la revisión creativa, su localizador y el texto preparado para el canal.",
     "inputSchema": _schema({**campaign.CONTEXT_SCHEMA, "payload": _schema(
         {"asset": campaign.ASSET_SCHEMA, "creative": campaign.REF_SCHEMA, "channel": STRING, "caption": STRING,
          "title": STRING}, ["asset", "creative", "channel", "caption"])}, [*campaign.CONTEXT_KEYS, "payload"]),
     "annotations": _ann(False, True), "run": campaign_draft_from_asset},
    {"name": "family_delivery_get", "description": "Read the confirmed receipt for a family delivery. Read-only.\n"
     "Recupera el resultado por identificador de entrega.",
     "inputSchema": _schema({"request_id": STRING}, ["request_id"]), "annotations": _ann(True),
     "run": lambda args: _store(lambda c: campaign.receipt(c, args["request_id"]), write=False)},
    {"name": "post_campaign_get", "description": "Read the source and creative revisions of a publication. Read-only.\n"
     "Consulta el origen y las revisiones creativas de la ficha.",
     "inputSchema": _schema({"post_id": INTEGER}, ["post_id"]), "annotations": _ann(True),
     "run": lambda args: _store(lambda c: campaign.details(c, args["post_id"]), write=False)},
    {"name": "post_campaign_revision_save", "description": "Link a creative revision to a publication from an effective time.\n"
     "Vincula la revisión a las lecturas tomadas desde esa fecha.",
     "inputSchema": _schema({"post_id": INTEGER, "creative": campaign.REF_SCHEMA, "asset": campaign.ASSET_SCHEMA,
                             "effective_at": STRING}, ["post_id", "creative", "effective_at"]),
     "annotations": _ann(False, True), "run": post_campaign_revision_save},
    {"name": "attach_finding", "description": "Attach a chart and the underlying data to a publication for a period.\n"
     "Conserva el gráfico, la figura, las filas y su corte temporal. Devuelve la ficha del hallazgo.",
     "inputSchema": _schema({**campaign.CONTEXT_SCHEMA, "payload": _schema(
         {"target": campaign.REF_SCHEMA, "chart": campaign.REF_SCHEMA, "figure": campaign.ASSET_SCHEMA,
          "rows": campaign.REF_SCHEMA, "period": _schema({"from": STRING, "until": STRING}, ["from", "until"])},
         ["target", "chart", "figure", "rows", "period"])}, [*campaign.CONTEXT_KEYS, "payload"]),
     "annotations": _ann(False, True), "run": attach_finding},
    {"name": "post_campaign_send", "description": "Send all saved campaign readings or a comparison range as a registered dataset.\n"
     "Envía todas las lecturas o el intervalo entre dos identificadores de lectura, ambos incluidos.",
     "inputSchema": _schema({"post_id": INTEGER, "project": campaign.REF_SCHEMA, "scope": {"type": "object"},
                             "flow_id": STRING, "request_id": STRING,
                             "readings": _schema({"first_id": INTEGER, "last_id": INTEGER}, ["first_id", "last_id"])},
                            ["post_id"]),
     "annotations": _ann(False, True), "run": post_campaign_send},
    {"name": "post_campaign_check_delivery", "description": "Check a saved analysis delivery and recover its confirmed result.\n"
     "Comprueba el recibo de una entrega y, si falta en destino, remite la tabla original.",
     "inputSchema": _schema({"post_id": INTEGER, "request_id": STRING}, ["post_id", "request_id"]),
     "annotations": _ann(False, True), "run": post_campaign_check_delivery},
    {"name": "post_campaign_projects", "description": "List project references available for campaign exports. Read-only.\n"
     "Devuelve los proyectos disponibles para enviar las métricas.",
     "inputSchema": _schema({}), "annotations": _ann(True),
     "run": lambda _: campaign.project_choices(mercator_family.call)},
])

TOOLS_BY_NAME = {t["name"]: t for t in TOOLS}


def tool_catalog() -> list[dict]:
    return [{k: v for k, v in tool.items() if k != "run"} for tool in TOOLS]


def call_tool(name: str, arguments: dict | None, *, cap: bool = True) -> Any:
    """Run a tool. The answer an assistant reads is capped at 20 000 bytes of JSON (the largest list is halved and ``truncated`` says
    what was left out); the web page calls with ``cap=False`` and gets everything."""
    tool = TOOLS_BY_NAME.get(name)
    if tool is None:
        raise KeyError(f"Unknown tool: {name}")
    args = arguments if arguments is not None else {}
    if not isinstance(args, dict):
        raise ValueError("Argumentos no válidos")
    allowed = set(tool["inputSchema"]["properties"])
    unknown = set(args) - allowed
    if unknown:
        raise ValueError("Argumentos desconocidos: " + ", ".join(sorted(unknown)))
    for field in tool["inputSchema"].get("required", []):
        if args.get(field) in (None, ""):
            raise ValueError(f"Falta el argumento {field}")
    if name != LINK_HEALTH:
        _configure()
    result = tool["run"](args)
    return cap_result(result) if cap else result
