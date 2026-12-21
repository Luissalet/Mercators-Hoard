"""What Mercator has, takes and gives to the rest of the family (``x-family.materials`` of the manifest).

``things``, ``preview`` and ``material`` feed the shared provider (``hoard_link.fam_materials``); :func:`get` answers its
four routes on the standard-library server. The second half holds the tools other materials enter through: a photo, a
clip, a text or a link becomes a draft post, a page becomes a local website, a sales table becomes a batch and a contact
becomes a company. Files that come from outside are copied to ``<data>/media`` so a post never loses its picture.
"""

from __future__ import annotations

import asyncio
import csv
import hashlib
import io
import json
import os
import re
import shutil
import tempfile
import unicodedata
from datetime import datetime, timezone
from functools import lru_cache
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import quote, unquote

import calendar_export
import catalog_preview
import crm
import launches
import publishing
from hoard_link import fam_materials as fm
from website_forms import PublicationError

APP = "mercator"
PATHS = frozenset({fm.THINGS_PATH, fm.PREVIEW_PATH, fm.ASSET_PATH, fm.MATERIAL_PATH})
MESHES = {".stl": "mesh/stl", ".3mf": "mesh/3mf", ".glb": "mesh/glb", ".obj": "mesh/obj"}
STATUS_ES = {"idea": "idea", "draft": "borrador", "scheduled": "programada", "published": "publicada", "archived": "archivada"}
STAGE_ES = {"lead": "contacto", "qualified": "cualificada", "proposal": "propuesta", "negotiation": "negociación", "won": "ganada",
            "lost": "perdida", "archived": "archivada"}


def _m():
    import mercator
    return mercator


def _day(value: Any) -> str:
    moment = publishing.when_parts(value)
    if moment is None:
        return ""
    return moment.strftime("%d-%m-%Y") + ("" if len(str(value)) <= 10 else moment.strftime(" %H:%M"))


# ---------------------------------------------------------------- things

def _media(post: dict) -> tuple[Path, str] | None:
    """The local file of a post and its material, when it has one."""
    ref = post["media_ref"]
    if not ref or "://" in ref:
        return None
    path = Path(ref)
    type_ = fm.type_of_file(path)
    if type_.split("/")[0] not in ("image", "video") or not path.is_absolute() or not path.is_file():
        return None
    return path, type_


def _post_row(post: dict, metric: dict | None) -> dict:
    when = post["scheduled_at"] if post["status"] == "scheduled" else post["published_at"]
    parts = [post["platform_label"], STATUS_ES[post["status"]] + (f" {_day(when)}" if when else "")]
    if metric and metric.get("views") is not None:
        parts.append(f"{metric['views']} visualizaciones")
    formats = ["text/plain", "text/markdown"]
    media = _media(post)
    if media:
        formats.append(media[1])
    if post["status"] == "scheduled":
        formats.append("deadline/ics")
    return fm.thing("post", post["id"], post["title"] or post["caption"][:80] or f"Publicación {post['id']}", updated=post["updated_at"],
                    created=post["created_at"], revision=post["updated_at"], summary=" · ".join(parts), uri=post["ref"], formats=formats)


def _posts(q: fm.Query) -> list[dict]:
    sql, args = "SELECT * FROM posts", []
    if q.id:
        sql, args = sql + " WHERE id=?", [q.id]
    elif q.since:
        sql, args = sql + " WHERE updated_at>=?", [q.since.isoformat()]
    with _m().reading() as conn:
        posts = [publishing._row_post(r) for r in conn.execute(sql + " ORDER BY updated_at DESC LIMIT ?", (*args, 500 if q.text else q.limit))]
        latest = publishing.latest_metrics(conn, [p["id"] for p in posts])
    needle = q.text.casefold()
    rows = []
    for post in posts:
        row = _post_row(post, latest.get(post["id"]))
        if needle and needle in f"{post['caption']} {' '.join(post['hashtags'])} {post['notes']}".casefold():
            row["matched"] = True
        rows.append(row)
    return rows


def _folder(product_id: str) -> Path | None:
    root = _m().product_root()
    if not product_id or "/" in product_id or "\\" in product_id or product_id.startswith("."):
        return None
    folder = root / product_id
    return folder if folder.is_dir() else None


def _products(q: fm.Query) -> list[dict]:
    root = _m().product_root()
    rows = []
    for item in _m().products()["items"]:
        if q.id and item["id"] != q.id:
            continue
        catalog = item.get("catalog") or {}
        parts = [f"{item['tags']} etiquetas" if item["has_listing"] and item["tags"] else "sin etiquetas" if item["has_listing"] else "sin ficha"]
        if catalog.get("price"):
            parts.insert(0, f"{catalog['price']} {catalog.get('currency') or ''}".strip())
        updated = item["updated_at"]
        if not updated:
            try:
                updated = datetime.fromtimestamp((root / item["id"]).stat().st_mtime, timezone.utc).isoformat()
            except OSError:
                updated = None
        try:
            formats = _formats_in(str(root / item["id"]), os.stat(root / item["id"]).st_mtime_ns)
        except OSError:
            formats = ()
        rows.append(fm.thing("product", item["id"], item["title"], updated=updated, summary=" · ".join(parts),
                             formats=["product/json", "text/markdown", *formats]))
    rows.sort(key=lambda r: r["updated"] or "", reverse=True)
    return rows


@lru_cache(maxsize=4000)
def _formats_in(folder: str, mtime_ns: int) -> tuple[str, ...]:
    """The photos and models a product folder can give, read once per change of the folder."""
    found = {fm.type_of_file(name) for name in os.listdir(folder) if not name.startswith(".")}
    return tuple(t for t in ("image/jpeg", "image/png", "image/webp", *MESHES.values()) if t in found)


def _product_files(folder: Path) -> list[tuple[Path, str]]:
    """The photos of a product in the order of its listing, then its models."""
    listing = _listing(folder)
    found = []
    for name in catalog_preview._photos(folder, listing):
        try:
            path = catalog_preview._local(folder, name)
        except (ValueError, OSError):
            continue
        if path.is_file():
            found.append((path, fm.type_of_file(path)))
    found += sorted(((p, MESHES[p.suffix.lower()]) for p in folder.iterdir() if p.suffix.lower() in MESHES and p.is_file()),
                    key=lambda row: row[0].name.casefold())
    return found


def _listing(folder: Path) -> dict:
    try:
        content = json.loads((folder / "cults3d.json").read_text(encoding="utf-8-sig"))
        return content if isinstance(content, dict) else {}
    except (OSError, ValueError):
        return {}


def _site_views(slug: str | None = None) -> list[dict]:
    mercator = _m()
    publisher = mercator.website_publisher(mercator.DATA)
    try:
        with publisher._lock:
            return [{**publisher._view(key, site, publisher._running(key)), "public": site["public"]}
                    for key, site in sorted(publisher._sites.items()) if slug is None or key == slug]
    except PublicationError:
        return []


def _site_folder(view: dict) -> Path:
    mercator = _m()
    publisher = mercator.website_publisher(mercator.DATA)
    return publisher._site_dir(view["slug"]) / "versions" / view["revision"]


def _websites(q: fm.Query) -> list[dict]:
    rows = []
    for view in _site_views(q.id):
        folder = _site_folder(view)
        try:
            updated = datetime.fromtimestamp(folder.stat().st_mtime, timezone.utc).isoformat()
        except OSError:
            updated = None
        state = {"live": "en marcha", "unavailable": "parada", "unpublished": "sin publicar"}[view["state"]]
        rows.append(fm.thing("website", view["slug"], view["title"], updated=updated, revision=view["revision"][:16],
                             summary=f"{state} · {view['url']}"))
    return rows


def _submission_rows(slug: str, **filters: Any) -> list[dict]:
    mercator = _m()
    try:
        return mercator.website_publisher(mercator.DATA).submissions(slug, limit=100, **filters)["submissions"]
    except PublicationError:
        return []


def _submission_title(item: dict) -> str:
    fields = item.get("fields") or {}
    who = fields.get("name") or fields.get("nombre") or fields.get("email") or item["reference"]
    return f"Envío de {who}"


def _submission_text(item: dict) -> str:
    return "\n".join(f"{key}: {value}" for key, value in (item.get("fields") or {}).items())


def _submissions(q: fm.Query) -> list[dict]:
    if q.id:
        parts = q.id.split("/", 2)
        found = [(parts[0], r) for r in _submission_rows(parts[0], source=parts[1], reference=parts[2])] if len(parts) == 3 else []
    else:
        found = [(view["slug"], r) for view in _site_views() for r in _submission_rows(view["slug"])]
    rows = []
    for slug, item in found:
        text = " ".join(str(v) for v in (item.get("fields") or {}).values())
        rows.append(fm.thing("submission", f"{slug}/{item['source']}/{item['reference']}", _submission_title(item),
                             updated=item.get("created_at"), revision=f"r-{item['reference']}-{int(item['handled'])}", uri=item["ref"],
                             summary=("atendido · " if item["handled"] else "") + text, matched=q.text.casefold() in text.casefold()))
    return rows


def _crm(q: fm.Query) -> list[dict]:
    with _m().reading() as conn:
        companies, deals = crm.records(conn, {})
    rows = []
    for c in companies:
        if q.id in (None, "company/" + c["id"]):
            count = sum(1 for d in deals if d["company_id"] == c["id"])
            rows.append(fm.thing("crm", "company/" + c["id"], c["name"], type="contact", updated=c["updated_at"], created=c["created_at"],
                                 revision=str(c["revision"]), uri=c["ref"], formats=["contact/json", "text/markdown"],
                                 summary=" · ".join(p for p in (c["segment"], f"{count} oportunidades" if count != 1 else "1 oportunidad") if p),
                                 matched=q.text.casefold() in c["notes"].casefold()))
    for d in deals:
        if q.id in (None, "deal/" + d["id"]):
            rows.append(fm.thing("crm", "deal/" + d["id"], d["title"], type="task", updated=d["updated_at"], created=d["created_at"],
                                 revision=str(d["revision"]), uri=d["ref"],
                                 formats=["task/json", "text/markdown", *(["deadline/json"] if d["due_on"] else [])],
                                 summary=" · ".join(p for p in (d["company_name"], STAGE_ES[d["stage"]], f"{d['amount']} {d['currency']}" if float(d["amount"]) else "",
                                                                d["next_action"]) if p), matched=q.text.casefold() in d["notes"].casefold()))
    return rows


def _batches(q: fm.Query) -> list[dict]:
    sql = "SELECT batch, imported_at, added FROM sales_imports WHERE batch IS NOT NULL AND added>0"
    with _m().reading() as conn:
        found = [dict(r) for r in conn.execute(sql + (" AND batch=?" if q.id else "") + " ORDER BY imported_at DESC LIMIT 200", (q.id,) if q.id else ())]
        totals: dict[str, dict[str, Any]] = {}
        for r in conn.execute("SELECT batch, currency, amount FROM sales WHERE batch IS NOT NULL" + (" AND batch=?" if q.id else ""), (q.id,) if q.id else ()):
            bucket = totals.setdefault(r["batch"], {})
            bucket[r["currency"]] = bucket.get(r["currency"], 0) + publishing.Decimal(r["amount"])
    return [fm.thing("sale-batch", r["batch"], f"Ventas del {_day(r['imported_at'][:10])}", updated=r["imported_at"], revision=r["batch"],
                     summary=" · ".join([f"{r['added']} ventas", *(f"{v} {k}" for k, v in sorted(totals.get(r["batch"], {}).items()))])) for r in found]


def _launches(q: fm.Query) -> list[dict]:
    mercator = _m()
    with mercator.reading() as conn:
        if q.id:
            try:
                found = [launches.get(conn, mercator.DATA, q.id)]
            except ValueError:
                return []
        else:
            sql, args = "SELECT id FROM launches WHERE status!='archived'", []
            if q.since:
                sql, args = sql + " AND updated_at>=?", [q.since.isoformat()]
            found = [launches.get(conn, mercator.DATA, r["id"]) for r in conn.execute(sql + " ORDER BY updated_at DESC LIMIT ?", (*args, 500 if q.text else q.limit)).fetchall()]
    rows = []
    for launch in found:
        waiting = sum(1 for c in launch["checks"] if not c["ok"])
        state = "a la venta" if launch["status"] == "out" else "listo para subir" if not waiting else f"faltan {waiting} cosas" if waiting != 1 else "falta una cosa"
        price = f"{launch['price'].replace('.', ',')} {launch['currency']}" if launch["price"] else ""
        types = dict.fromkeys(f["type"] for f in launch["files"])
        rows.append(fm.thing("launch", launch["id"], launch["title"], updated=launch["updated_at"], created=launch["created_at"], revision=f"{launch['id']}-{launch['revision']}",
                             summary=" · ".join(p for p in (price, state) if p), formats=["product/json", "text/markdown", *types, "data/zip"],
                             matched=q.text.casefold() in f"{launch['description']} {' '.join(launch['tags'])}".casefold()))
    return rows


SOURCES = {"launch": _launches, "post": _posts, "product": _products, "website": _websites, "submission": _submissions, "crm": _crm, "sale-batch": _batches}


def things(q: fm.Query) -> list[dict]:
    return [row for kind, read in SOURCES.items() if q.wants(kind) for row in read(q)]


# ---------------------------------------------------------------- one thing

def _get_post(id_: str) -> dict | None:
    with _m().reading() as conn:
        try:
            return publishing.get_post(conn, id_)
        except ValueError:
            return None


def _get_crm(id_: str) -> tuple[str, dict] | None:
    kind, _, ident = id_.partition("/")
    if kind not in ("company", "deal") or not ident:
        return None
    with _m().reading() as conn:
        try:
            row = crm.get(conn, kind, ident)
            if kind == "deal":
                row["company"] = crm.get(conn, "company", row["company_id"])
            return kind, row
        except ValueError:
            return None


def _product_card(product_id: str) -> dict | None:
    import cults_catalog
    try:
        return catalog_preview.preview(_m().product_root(), product_id, cults_catalog.list_items(_m().DB))
    except ValueError:
        return None


class _Words(HTMLParser):
    UNSEEN = frozenset({"script", "style", "template", "noscript", "title"})

    def __init__(self) -> None:
        super().__init__()
        self.out: list[str] = []
        self.skip = 0

    def handle_starttag(self, tag, attrs):
        if tag in self.UNSEEN:
            self.skip += 1
        elif tag in ("p", "div", "li", "h1", "h2", "h3", "h4", "br", "tr", "section", "article", "label", "button"):
            self.out.append("\n")

    def handle_endtag(self, tag):
        if tag in self.UNSEEN and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if not self.skip:
            self.out.append(data)


def page_words(html: str) -> str:
    parser = _Words()
    parser.feed(html)
    lines = (" ".join(line.split()) for line in "".join(parser.out).splitlines())
    return "\n".join(line for line in lines if line)


def _post_markdown(post: dict) -> str:
    head = f"# {post['title']}\n\n" if post["title"] else ""
    return head + post["text"] + (f"\n\n{post['url']}" if post["url"] else "") + "\n"


def _get_launch(ident: str) -> tuple[dict, dict[str, Path]] | None:
    mercator = _m()
    with mercator.reading() as conn:
        try:
            launch = launches.get(conn, mercator.DATA, ident)
        except ValueError:
            return None
        return launch, {f["id"]: found[0] for f in launch["files"] if (found := launches.path_of(mercator.DATA, conn, launch["id"], f["id"]))}


def _launch_blocks(launch: dict, paths: dict[str, Path]) -> list[dict]:
    photos = [paths[f["id"]] for f in launch["files"] if f["role"] == "photo" and f["id"] in paths]
    clips = [paths[f["id"]] for f in launch["files"] if f["role"] == "clip" and f["id"] in paths]
    models = [paths[f["id"]] for f in launch["files"] if f["type"] in ("mesh/stl", "mesh/glb") and f["id"] in paths]
    blocks = [fm.gallery([fm.image(p, alt=launch["title"]) for p in photos[:fm.MAX_IMAGES]], total=len(photos))] if photos else []
    blocks += [fm.mesh(models[0], image=photos[0] if photos else None)] if models else []
    blocks += [fm.video(clips[0], poster=photos[0] if photos else None)] if clips else []
    if launch["description"]:
        blocks.append(fm.text(launch["description"]))
    price = launch["pricing"]
    unit = launch["currency"]
    blocks.append(fm.facts([(("Precio", "Price"), f"{launch['price'].replace('.', ',')} {unit}" if launch["price"] else None),
                            (("Te queda", "You keep"), f"{price['left'].replace('.', ',')} {unit}" if price["left"] else None),
                            (("Falta", "Missing"), ", ".join(c["text"]["es"] for c in launch["checks"] if not c["ok"])),
                            (("Publicaciones", "Posts"), len(launch["posts"]) or None), (("Etiquetas", "Tags"), ", ".join(launch["tags"])), (("En la tienda", "In the shop"), launch["url"])]))
    return blocks


def _launch_material(launch: dict, paths: dict[str, Path], type_: str) -> dict | None:
    if type_ == "product/json":
        return fm.data({"name": launch["title"], "description": launch["description"], "tags": launch["tags"], "price": launch["price"] or None, "currency": launch["currency"],
                        "url": launch["url"] or None, "ref": launch["ref"], "photos": [str(paths[f["id"]].resolve()) for f in launch["files"] if f["role"] == "photo" and f["id"] in paths]})
    if type_ == "text/markdown":
        price = f"\n\n**{launch['price']} {launch['currency']}**" if launch["price"] else ""
        return fm.content(f"# {launch['title']}\n\n{launch['description']}{price}\n" + (f"\n{', '.join(launch['tags'])}\n" if launch["tags"] else ""))
    if type_ == "data/zip":
        return fm.file(launches.package(_m().DATA, launch, paths), type_, name=f"{launches.slug_of(launch['title'])}.zip")
    files = [f for f in launch["files"] if f["id"] in paths]
    found = next((f for f in files if f["type"] == type_), None) or next((f for f in files if f["type"].startswith(type_.split("/")[0] + "/") and f["role"] in ("photo", "clip")), None)
    return fm.file(paths[found["id"]], found["type"], name=found["name"]) if found else None


def preview(ref: fm.Ref) -> list[dict] | None:
    if ref.kind == "launch":
        found = _get_launch(ref.id)
        return _launch_blocks(*found) if found else None
    if ref.kind == "post":
        post = _get_post(ref.id)
        if post is None:
            return None
        blocks = []
        media = _media(post)
        if media:
            blocks.append(fm.video(media[0]) if media[1].startswith("video/") else fm.image(media[0], alt=post["title"]))
        if post["text"]:
            blocks.append(fm.text(post["text"]))
        latest = post["metrics_latest"] or {}
        blocks.append(fm.facts([(("Plataforma", "Platform"), post["platform_label"]), (("Estado", "Status"), STATUS_ES[post["status"]]),
                                (("Programada", "Scheduled"), _day(post["scheduled_at"])), (("Publicada", "Published"), _day(post["published_at"])),
                                (("Visualizaciones", "Views"), latest.get("views")), (("Ventas", "Sales"), latest.get("sales")),
                                (("Notas", "Notes"), post["notes"])]))
        return blocks
    if ref.kind == "product":
        card = _product_card(ref.id)
        if card is None:
            return None
        folder = _folder(ref.id)
        files = _product_files(folder) if folder else []
        photos = [p for p, t in files if t.startswith("image/")]
        blocks = [fm.gallery([fm.image(p, alt=card["title"]) for p in photos[:fm.MAX_IMAGES]], total=len(photos))] if photos else []
        meshes = [p for p, t in files if t in ("mesh/stl", "mesh/glb")]
        if meshes:
            blocks.append(fm.mesh(meshes[0], image=photos[0] if photos else None))
        if card["description"]:
            blocks.append(fm.text(card["description"]))
        sold = _m().sales_query(card["title"], 1)
        blocks.append(fm.facts([(("Precio", "Price"), f"{card['price']} {card['currency']}".strip()), (("Etiquetas", "Tags"), ", ".join(card["tags"])),
                                (("Fotos", "Photos"), len(photos) or None), (("Ventas", "Sales"), sold["total"] or None),
                                (("Ingresos", "Income"), " · ".join(f"{r['income']} {r['currency']}" for r in sold["by_currency"]))]))
        return blocks
    if ref.kind == "website":
        view = next(iter(_site_views(ref.id)), None)
        if view is None:
            return None
        index = _site_folder(view) / view["public"] / "index.html"
        words = page_words(index.read_text(encoding="utf-8", errors="replace")) if index.is_file() else ""
        waiting = sum(1 for r in _submission_rows(ref.id, state="pending"))
        return [fm.link(view["url"], view["title"]), fm.text(words),
                fm.facts([(("Estado", "Status"), {"live": "en marcha", "unavailable": "parada", "unpublished": "sin publicar"}[view["state"]]),
                          (("Envíos por atender", "Submissions to handle"), waiting or None), (("Origen", "Source"), view["source"])])]
    if ref.kind == "submission":
        item = _submission(ref.id)
        if item is None:
            return None
        return [fm.text(_submission_text(item)), fm.facts([(("Web", "Website"), ref.id.split("/")[0]), (("Recibido", "Received"), item.get("created_at")),
                                                          (("Estado", "Status"), "atendido" if item["handled"] else "por atender")])]
    if ref.kind == "crm":
        found = _get_crm(ref.id)
        if found is None:
            return None
        kind, row = found
        if kind == "company":
            with _m().reading() as conn:
                _, deals = crm.records(conn, {"company_id": row["id"]})
            blocks = [fm.table(["Oportunidad", "Etapa", "Importe", "Próxima acción"],
                               [[d["title"], STAGE_ES[d["stage"]], f"{d['amount']} {d['currency']}", d["next_action"]] for d in deals], total=len(deals))] if deals else []
            return [*blocks, fm.facts([(("Sector", "Segment"), row["segment"]), (("Proyecto", "Project"), row["project"]),
                                       (("Responsable", "Owner"), row["owner"]), (("Notas", "Notes"), row["notes"])])]
        notes = [a["note"] for a in row.get("activities", []) if a["kind"] == "note"]
        return [fm.facts([(("Empresa", "Company"), row["company"]["name"]), (("Etapa", "Stage"), STAGE_ES[row["stage"]]),
                          (("Importe estimado", "Estimated amount"), f"{row['amount']} {row['currency']}"), (("Probabilidad", "Probability"), f"{row['probability']} %"),
                          (("Próxima acción", "Next action"), row["next_action"]), (("Fecha", "Due"), _day(row["due_on"]))]),
                *([fm.text("\n\n".join([row["notes"], *notes]).strip())] if row["notes"] or notes else [])]
    if ref.kind == "sale-batch":
        batch = _batch(ref.id)
        if batch is None:
            return None
        return [fm.table(["Fecha", "Producto", "Importe", "Moneda"], [[r["sold_at"], r["product"], r["amount"], r["currency"]] for r in batch["lines"]], total=batch["count"]),
                fm.facts([(("Ventas", "Sales"), batch["count"]), *((("Ingresos", "Income"), f"{t['income']} {t['currency']}") for t in batch["by_currency"])])]
    return None


def _submission(id_: str) -> dict | None:
    parts = id_.split("/", 2)
    return next(iter(_submission_rows(parts[0], source=parts[1], reference=parts[2])), None) if len(parts) == 3 else None


def _batch(id_: str) -> dict | None:
    try:
        return _m().sales_batch(id_)
    except ValueError:
        return None


def _csv(columns: list[str], rows: list[list[Any]]) -> str:
    out = io.StringIO(newline="")
    writer = csv.writer(out)
    writer.writerow(columns)
    writer.writerows(rows)
    return out.getvalue()


def material(ref: fm.Ref, type_: str) -> dict | None:
    if ref.kind == "launch":
        found = _get_launch(ref.id)
        return _launch_material(*found, type_) if found else None
    if ref.kind == "post":
        post = _get_post(ref.id)
        if post is None:
            return None
        if type_ == "text/plain":
            return fm.content(post["text"] or post["title"])
        if type_ == "text/markdown":
            return fm.content(_post_markdown(post))
        if type_ == "deadline/ics":
            if post["status"] != "scheduled":
                return None
            with _m().reading() as conn:
                return fm.content(calendar_export.export_calendar(conn, base_url=_m().base_url(), post_id=post["id"])["content"])
        media = _media(post)
        # a picture asked as JPEG that is a PNG goes as it is, and the answer says so
        return fm.file(*media) if media and media[1].split("/")[0] == type_.split("/")[0] else None
    if ref.kind == "product":
        card = _product_card(ref.id)
        if card is None:
            return None
        if type_ == "product/json":
            return fm.data({"name": card["title"], "description": card["description"], "tags": card["tags"], "price": card["price"] or None,
                            "currency": card["currency"] or None, "ref": fm.uri_of(APP, "product", ref.id),
                            "photos": [str(p) for p, t in (_product_files(_folder(ref.id)) if _folder(ref.id) else []) if t.startswith("image/")]})
        if type_ == "text/markdown":
            price = f"\n\n**{card['price']} {card['currency']}**".rstrip() if card["price"] else ""
            return fm.content(f"# {card['title']}\n\n{card['description']}{price}\n" + (f"\n{', '.join(card['tags'])}\n" if card["tags"] else ""))
        folder = _folder(ref.id)
        files = _product_files(folder) if folder else []
        found = next((f for f in files if f[1] == type_), None) or next((f for f in files if f[1].startswith("image/") and type_.startswith("image/")), None)
        return fm.file(*found) if found else None
    if ref.kind == "website":
        view = next(iter(_site_views(ref.id)), None)
        if view is None:
            return None
        if type_ == "link/url":
            return fm.url(view["url"])
        if type_ == "page/html":
            index = _site_folder(view) / view["public"] / "index.html"
            return fm.file(index, name=f"{view['slug']}.html") if index.is_file() else None
        mercator = _m()
        made = _exports.get((view["slug"], view["revision"]))
        if not made or not Path(made).is_file():
            made = mercator.website_publisher(mercator.DATA).export(view["slug"], view["revision"])["path"]
            _exports[(view["slug"], view["revision"])] = made
        return fm.file(made, type_, name=f"{view['slug']}.zip")
    if ref.kind == "submission":
        item = _submission(ref.id)
        if item is None:
            return None
        fields = item.get("fields") or {}
        if type_ == "contact/json":
            return fm.data({"name": fields.get("name") or fields.get("nombre") or "", "email": fields.get("email") or fields.get("correo") or "",
                            "phone": fields.get("phone") or fields.get("telefono") or "", "notes": _submission_text(item), "ref": item["ref"]})
        return fm.content(_submission_text(item))
    if ref.kind == "crm":
        found = _get_crm(ref.id)
        if found is None:
            return None
        kind, row = found
        if type_ == "contact/json" and kind == "company":
            return fm.data({"name": row["name"], "kind": "organization", "segment": row["segment"], "notes": row["notes"], "people_ref": row["people_ref"], "ref": row["ref"]})
        if type_ in ("task/json", "deadline/json") and kind == "deal":
            return fm.data({"title": row["next_action"] or row["title"], "due": row["due_on"] or None, "notes": f"{row['title']} · {row['company']['name']}",
                            "person": row["people_ref"] or None, "ref": row["ref"]})
        if type_ == "text/markdown":
            lines = [f"# {row['name'] if kind == 'company' else row['title']}", ""]
            if kind == "deal":
                lines += [f"{row['company']['name']} · {STAGE_ES[row['stage']]} · {row['amount']} {row['currency']}", ""]
                if row["next_action"]:
                    lines += [f"Próxima acción: {row['next_action']}" + (f" ({_day(row['due_on'])})" if row["due_on"] else ""), ""]
            if row["notes"]:
                lines += [row["notes"], ""]
            lines += [f"- {a['observed_at'][:10]}: {a['note']}" for a in row.get("activities", []) if a["kind"] == "note"]
            return fm.content("\n".join(lines).rstrip() + "\n")
        return None
    if ref.kind == "sale-batch":
        batch = _batch(ref.id)
        if batch is None:
            return None
        rows = batch["lines"]
        if type_ == "expense/json":
            return fm.data({"kind": "income", "source": batch["source"], "ref": batch["ref"], "totals": batch["by_currency"], "lines": rows})
        return fm.content(_csv(["date", "product", "amount", "currency", "id"], [[r["sold_at"], r["product"], r["amount"], r["currency"], r["id"]] for r in rows]))
    return None


_exports: dict[tuple[str, str], str] = {}
provider = fm.Provider(APP, things, preview, material, str(Path(__file__).with_name("faustus-plugin.json")))


def get(path: str, query: dict[str, str]) -> tuple[int, dict]:
    """``(status, body)`` of one of :data:`PATHS`; a body with ``file`` is a file to send."""
    try:
        if path == fm.THINGS_PATH:
            return asyncio.run(provider.things(query))
        if path == fm.PREVIEW_PATH:
            return asyncio.run(provider.preview(query.get("uri") or ""))
        if path == fm.ASSET_PATH:
            return asyncio.run(provider.asset(query.get("uri") or "", query.get("n") or "0"))
        return asyncio.run(provider.material(query.get("uri") or "", query.get("type") or ""))
    except Exception as exc:  # noqa: BLE001 - the contract's answer to any failure of ours
        return 500, {"ok": False, "reason": "error", "error": f"{type(exc).__name__}: {exc}"[:300]}


# ---------------------------------------------------------------- what comes in

def keep_file(raw: Any, allowed: tuple[str, ...] = ("image", "video")) -> tuple[Path, str]:
    """A copy of a picture or clip in ``<data>/media``, named after its content: the same file is kept once."""
    source = Path(str(raw or ""))
    if not source.is_absolute() or not source.is_file():
        raise ValueError("No se encuentra el archivo: " + str(raw)[:200])
    type_ = fm.type_of_file(source)
    if type_.split("/")[0] not in allowed or source.suffix.lower() not in publishing.MEDIA_EXTENSIONS:
        raise ValueError("Formato no admitido: " + source.suffix)
    folder = Path(_m().DATA) / "media"
    if folder.resolve() in source.resolve().parents:
        return source, type_
    folder.mkdir(parents=True, exist_ok=True)
    with source.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()[:20]
    target = folder / (digest + source.suffix.lower())
    if not target.exists():
        with tempfile.NamedTemporaryFile(dir=folder, delete=False) as part:
            with source.open("rb") as stream:
                shutil.copyfileobj(stream, part, 1 << 20)
        Path(part.name).replace(target)
    return target.resolve(), type_


def default_platform(type_: str, path: Path | None) -> str:
    if type_.startswith("video/"):
        return "instagram_reel"
    return "instagram_post" if type_.startswith("image/") else "other"


def post_fields(args: dict) -> dict:
    """The draft a photo, a clip, a text or a link makes."""
    text = str(args.get("text") or "").strip()
    title = str(args.get("title") or "").strip()
    fields: dict[str, Any] = {"status": "draft", "origin_ref": str(args.get("source") or "")}
    type_ = "text/plain"
    if args.get("path"):
        path, type_ = keep_file(args["path"])
        fields["media_ref"] = str(path)
    if text:
        heading = re.match(r"#{1,3}\s+(.+)\n+", text)
        if heading:
            title, text = title or heading.group(1).strip(), text[heading.end():].strip()
        fields["caption"] = plain(text)[:20000]
    if args.get("url"):
        fields["url"] = "" if fields["origin_ref"] else str(args["url"])
        fields["notes"] = str(args["url"])
    if not (text or args.get("path") or args.get("url")):
        raise ValueError("Indica path, text o url")
    fields["title"] = (title or next(iter(fields.get("caption", "").splitlines()), "") or "Sin título")[:300]
    fields["platform"] = args.get("platform") or default_platform(type_, None)
    return fields


def plain(text: str) -> str:
    """Markdown as a network shows it: no heading marks, no emphasis, links as text and address."""
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)\n?", "", text)
    text = re.sub(r"\[([^\]]+)\]\((https?://[^)]+)\)", r"\1 (\2)", text)
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"^#{1,6}\s+", "", text, flags=re.M)
    text = re.sub(r"(\*\*|__)(.+?)\1", r"\2", text)
    text = re.sub(r"^[ \t]*[-*][ \t]+", "· ", text, flags=re.M)
    return re.sub(r"\n{3,}", "\n\n", text).strip()


def slug_of(title: str) -> str:
    base = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", base).strip("-")[:60].strip("-") or "pagina"


def site_source(raw: Any, folder: Path) -> Path:
    """A folder or ZIP as it is; one HTML page as the ``index.html`` of a folder."""
    source = Path(str(raw or ""))
    if source.is_dir() or source.suffix.lower() == ".zip":
        return source
    if source.suffix.lower() not in (".html", ".htm") or not source.is_file():
        raise ValueError("Indica una carpeta, un ZIP o una página HTML")
    shutil.copyfile(source, folder / "index.html")
    return folder


COLUMNS = {
    "date": ("date", "fecha", "sold at", "order date", "fecha de venta", "day", "dia", "created"),
    "product": ("product", "producto", "creation", "design", "title", "titulo", "item", "articulo", "name", "nombre", "modelo", "model"),
    "amount": ("income", "ingreso", "ingresos", "amount", "importe", "revenue", "net", "neto", "total", "price", "precio", "earnings"),
    "currency": ("currency", "moneda", "divisa"),
    "id": ("id", "order", "pedido", "order id", "sale id", "id de venta", "reference", "referencia"),
}


def guess_columns(header: list[str]) -> dict[str, str]:
    """Which column is which, by its name in Spanish or English; the date, the product and the amount must be there."""
    names = {" ".join(re.sub(r"[_\-()/.]+", " ", unicodedata.normalize("NFKD", h or "").encode("ascii", "ignore").decode().lower()).split()): h for h in header}
    found: dict[str, str] = {}
    for key, wanted in COLUMNS.items():
        hit = next((names[w] for w in wanted if w in names and names[w] not in found.values()), None) or next(
            (h for w in wanted if len(w) > 3 for n, h in names.items() if w in n.split() and h not in found.values()), None)
        if hit:
            found[key] = hit
    missing = [k for k in ("date", "product", "amount") if k not in found]
    if missing:
        raise ValueError("No reconozco las columnas de " + ", ".join({"date": "fecha", "product": "producto", "amount": "ingreso"}[k] for k in missing)
                         + ". Columnas del archivo: " + ", ".join(str(h) for h in header)[:400])
    return found


def read_table(args: dict) -> tuple[str, dict[str, str]]:
    text = args.get("csv")
    if args.get("path"):
        path = Path(str(args["path"]))
        if not path.is_absolute() or not path.is_file() or path.stat().st_size > 5_000_000:
            raise ValueError("Indica la ruta de un CSV de hasta 5 MB")
        data = path.read_bytes()
        try:
            text = data.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = data.decode("cp1252", "replace")
    if not isinstance(text, str) or not text.strip():
        raise ValueError("Indica path o csv")
    text = text.lstrip("\ufeff")
    if args.get("columns"):
        return text, args["columns"]
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    return text, guess_columns(next(csv.reader(io.StringIO(text), dialect), []))


def company_fields(args: dict) -> dict:
    """A company from a contact card of any app."""
    card = args.get("contact")
    if isinstance(card, str):
        card = json.loads(card)
    card = card if isinstance(card, dict) else {}
    for key in ("contact", "person", "data"):
        if isinstance(card.get(key), dict):
            card = card[key]
    name = str(card.get("organization") or card.get("org") or card.get("company") or card.get("name") or card.get("display_name") or card.get("title")
               or args.get("title") or "").strip()
    if not name:
        raise ValueError("El contacto no tiene nombre")
    source = str(args.get("source") or card.get("ref") or "")
    lines = []
    if card.get("name") and str(card["name"]) != name:
        lines.append(str(card["name"]))
    for key in ("email", "emails", "phone", "phones", "address", "website", "notes"):
        value = card.get(key)
        if isinstance(value, list):
            value = ", ".join(str(v.get("value") if isinstance(v, dict) else v) for v in value)
        if value:
            lines.append(str(value))
    return {"name": name[:200], "segment": str(card.get("segment") or card.get("sector") or "")[:200], "notes": "\n".join(lines)[:8000],
            "people_ref": source if source.startswith("hoard://people/") else "", "source_ref": source if source.startswith("hoard://") else ""}


def target_of(value: Any) -> tuple[str, str]:
    """``(company|deal, id)`` of an address, ``deal/<id>`` or a bare deal id."""
    text = unquote(str(value or "")).strip().removeprefix("hoard://mercator/crm/")
    kind, _, ident = text.partition("/")
    return (kind, ident) if ident and kind in ("company", "deal") else ("deal", text)


def note_request(target: str, text: str, source: str) -> str:
    return "note-" + hashlib.sha256(json.dumps([target, text, source]).encode()).hexdigest()[:40]
