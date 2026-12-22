"""Launches: everything a piece needs to be put on sale, in one place.

A launch gathers the files that are sold, the photos and clips that show them, the listing (title, text, tags, price),
the posts that announce it and a page of its own. Its material can come from any app of the family. Nothing here is
published outside this computer: the result is a folder ready to upload and posts waiting in the calendar.

Pure functions over a SQLite connection plus the files under ``<data>/launches/<id>``."""

from __future__ import annotations

import hashlib
import html
import json
import re
import shutil
import tempfile
import unicodedata
import uuid
import zipfile
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation
from pathlib import Path
from typing import Any
from urllib.parse import quote

import catalog_preview
import launch_rights
import launch_writer
import publishing
from hoard_link import fam_materials as fm

SCHEMA = """
CREATE TABLE launches (
    id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]',
    price TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'EUR', costs TEXT NOT NULL DEFAULT '{}', notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'preparing', url TEXT NOT NULL DEFAULT '', source_ref TEXT NOT NULL DEFAULT '', product_id TEXT NOT NULL DEFAULT '',
    website TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE launch_files (
    id TEXT PRIMARY KEY, launch_id INTEGER NOT NULL REFERENCES launches(id) ON DELETE CASCADE, role TEXT NOT NULL, name TEXT NOT NULL,
    type TEXT NOT NULL, bytes INTEGER NOT NULL, sha256 TEXT NOT NULL, source_ref TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX launch_files_launch ON launch_files(launch_id, role, position);
CREATE TABLE launch_posts (
    post_id INTEGER PRIMARY KEY REFERENCES posts(id) ON DELETE CASCADE, launch_id INTEGER NOT NULL REFERENCES launches(id) ON DELETE CASCADE
);
CREATE INDEX launch_posts_launch ON launch_posts(launch_id);
"""
STATUSES = ("preparing", "out", "archived")
ROLES = ("photo", "clip", "file")
COST_KEYS = ("grams", "price_kg", "hours", "price_hour", "other", "fee_percent")
TEXTS = {"title": 300, "description": 20000, "notes": 20000, "url": 2000, "title_en": 300, "description_en": 20000, "instructions": 20000, "instructions_en": 20000}
MAX_FILE = 2 * 1024 * 1024 * 1024
PLAN = ("cults3d", "instagram_post", "instagram_reel", "tiktok", "youtube_short", "x")
CENT = Decimal("0.01")


def ref_of(launch_id: int) -> str:
    return f"hoard://mercator/launch/{launch_id}"


def slug_of(title: str, fallback: str = "lanzamiento") -> str:
    base = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", base).strip("-")[:50].strip("-") or fallback


def _number(value: Any, field: str) -> Decimal | None:
    if value is None or str(value).strip() == "":
        return None
    try:
        number = publishing.parse_amount(value)
    except (ValueError, InvalidOperation):
        raise ValueError(f"{field}: escribe un número, por ejemplo 4,50") from None
    if number < 0 or number > 1_000_000:
        raise ValueError(f"{field}: fuera de rango")
    return number


def pricing(price: str, costs: dict[str, str]) -> dict[str, Any]:
    """What each unit costs, what is left after the fee and the price at which nothing is lost. None where a figure is missing."""
    value = {k: Decimal(v) for k, v in costs.items() if v not in ("", None)}
    parts = {"material": value["grams"] * value["price_kg"] / 1000 if {"grams", "price_kg"} <= value.keys() else None,
             "work": value["hours"] * value["price_hour"] if {"hours", "price_hour"} <= value.keys() else None, "other": value.get("other")}
    known = [p for p in parts.values() if p is not None]
    cost = sum(known, Decimal(0)) if known else None
    fee = value.get("fee_percent", Decimal(0)) / 100
    money = lambda amount: None if amount is None else str(amount.quantize(CENT, ROUND_HALF_UP))  # noqa: E731
    net = left = floor = None
    if price:
        net = Decimal(price) * (1 - fee)
        left = net - (cost or 0)
    if cost and fee < 1:
        floor = cost / (1 - fee)
    return {"cost": money(cost), "parts": {k: money(v) for k, v in parts.items()}, "net": money(net), "left": money(left), "floor": money(floor)}


# ---------------------------------------------------------------- rows

REMOVED = "retirados"


def folder(data: Path, launch_id: int) -> Path:
    return Path(data) / "launches" / str(launch_id)


def _file(row: Any) -> dict[str, Any]:
    return {k: row[k] for k in ("id", "role", "name", "type", "bytes", "source_ref", "created_at")} | {
        "url": f"/api/launches/{row['launch_id']}/files/{row['id']}"}


def path_of(data: Path, conn: Any, launch_id: int, file_id: str) -> tuple[Path, str] | None:
    row = conn.execute("SELECT * FROM launch_files WHERE launch_id=? AND id=?", (launch_id, str(file_id))).fetchone()
    if row is None:
        return None
    path = folder(data, launch_id) / (row["id"] + Path(row["name"]).suffix.lower())
    return (path, row["type"]) if path.is_file() else None


def _id(value: Any) -> int:
    text = str(value or "").strip().removeprefix("hoard://mercator/launch/")
    if not text.isdigit() or len(text) > 12:
        raise ValueError("Indica el lanzamiento")
    return int(text)


def _row(row: Any) -> dict[str, Any]:
    return {"id": row["id"], "ref": ref_of(row["id"]), "title": row["title"], "description": row["description"], "tags": json.loads(row["tags"]),
            "price": row["price"], "currency": row["currency"], "costs": json.loads(row["costs"]), "notes": row["notes"], "status": row["status"],
            "url": row["url"], "source_ref": row["source_ref"], "product_id": row["product_id"], "website": row["website"],
            "title_en": row["title_en"], "description_en": row["description_en"], "instructions": row["instructions"], "instructions_en": row["instructions_en"],
            "licence": row["licence"], "facts": json.loads(row["facts"] or "{}"),
            "revision": row["revision"], "created_at": row["created_at"], "updated_at": row["updated_at"]}


def get(conn: Any, data: Path, launch_id: Any, *, deep: bool = True) -> dict[str, Any]:
    row = conn.execute("SELECT * FROM launches WHERE id=?", (_id(launch_id),)).fetchone()
    if row is None:
        raise ValueError("Ese lanzamiento ya no está")
    launch = _row(row)
    launch["files"] = [_file(r) for r in conn.execute(
        "SELECT * FROM launch_files WHERE launch_id=? ORDER BY CASE role WHEN 'photo' THEN 0 WHEN 'clip' THEN 1 ELSE 2 END, position", (launch["id"],))]
    launch["cover"] = next((f["url"] for f in launch["files"] if f["role"] == "photo"), None)
    launch["posts"] = [publishing._row_post(r) for r in conn.execute(
        "SELECT posts.* FROM posts JOIN launch_posts ON launch_posts.post_id=posts.id WHERE launch_id=? "
        "ORDER BY COALESCE(scheduled_at, published_at, '9999'), posts.id", (launch["id"],))]
    if deep:
        launch["pricing"] = pricing(launch["price"], launch["costs"])
        launch["checks"] = checks(launch, data)
    return launch


def listing(conn: Any, data: Path, *, status: str = "", q: str = "", limit: int = 200) -> dict[str, Any]:
    if status and status not in STATUSES:
        raise ValueError("status: " + ", ".join(STATUSES))
    rows = conn.execute("SELECT id FROM launches" + (" WHERE status=?" if status else " WHERE status!='archived'") + " ORDER BY updated_at DESC, id DESC",
                        (status,) if status else ()).fetchall()
    found = []
    needle = q.casefold().strip()
    for row in rows:
        launch = get(conn, data, row["id"])
        if needle and needle not in f"{launch['title']} {launch['description']} {' '.join(launch['tags'])}".casefold():
            continue
        found.append({k: launch[k] for k in ("id", "ref", "title", "price", "currency", "status", "url", "cover", "tags", "source_ref", "updated_at", "revision")}
                     | {"photos": sum(f["role"] == "photo" for f in launch["files"]), "files": sum(f["role"] == "file" for f in launch["files"]),
                        "clips": sum(f["role"] == "clip" for f in launch["files"]), "posts": len(launch["posts"]),
                        "next_post": next((p["scheduled_at"] for p in launch["posts"] if p["status"] == "scheduled"), None),
                        "missing": [c["id"] for c in launch["checks"] if not c["ok"]]})
    return {"ok": True, "total": len(found), "launches": found[:limit]}


# ---------------------------------------------------------------- what is still missing

def checks(launch: dict[str, Any], data: Path) -> list[dict[str, Any]]:
    """Each thing a listing needs, with its figure. ``ok`` is a fact about the launch, never an opinion about its text."""
    photos = [f for f in launch["files"] if f["role"] == "photo"]
    sold = [f for f in launch["files"] if f["role"] == "file"]
    words = len(launch["description"].split())
    out = []

    def add(key: str, ok: bool, es: str, en: str) -> None:
        out.append({"id": key, "ok": ok, "text": {"es": es, "en": en}})

    add("file", bool(sold), f"{len(sold)} archivos para vender" if len(sold) != 1 else "1 archivo para vender", f"{len(sold)} files to sell" if len(sold) != 1 else "1 file to sell")
    add("photos", len(photos) >= 3, f"{len(photos)} fotos" + ("" if len(photos) >= 3 else ", faltan " + str(3 - len(photos))),
        f"{len(photos)} photos" + ("" if len(photos) >= 3 else f", {3 - len(photos)} missing"))
    if photos:
        loss = _cover_loss(folder(data, launch["id"]) / (photos[0]["id"] + Path(photos[0]["name"]).suffix.lower()))
        if loss is not None:
            worst = max(loss, key=lambda k: loss[k])
            where = {"desktop": ("escritorio", "desktop"), "mobile": ("móvil", "mobile")}[worst]
            amount = f"{loss[worst]:.0f}"
            add("cover", loss[worst] <= 40, f"La portada pierde un {amount} % en {where[0]}", f"The cover loses {amount}% on {where[1]}")
    add("description", words >= 30, f"{words} palabras de descripción" if words else "Sin descripción", f"{words} words of description" if words else "No description")
    facts = launch["facts"]
    if facts or launch["description_en"]:
        there = len(launch["description_en"].split())
        add("english", there >= 30, f"{there} palabras en inglés" if there else "Sin texto en inglés", f"{there} words in English" if there else "No text in English")
        add("licence", bool(launch["licence"]), launch_writer.LICENCES[launch["licence"]][0] if launch["licence"] else "Sin licencia", launch_writer.LICENCES[launch["licence"]][1] if launch["licence"] else "No licence")
    add("tags", len(launch["tags"]) >= 5, f"{len(launch['tags'])} etiquetas", f"{len(launch['tags'])} tags")
    bad = [f for f in facts.get("files") or [] if f["check"]["verdict"] == "no"]
    if bad:
        worst = next(x for x in bad[0]["check"]["findings"] if x["level"] == "stop")
        add("print", False, f"{bad[0]['name']}: {worst['es']}", f"{bad[0]['name']}: {worst['en']}")
    owned = launch_rights.said(facts.get("rights") or [])
    if owned:
        add("rights", bool(facts.get("rights_ok")), owned["es"], owned["en"])
    price = launch.get("pricing") or pricing(launch["price"], launch["costs"])
    if not launch["price"]:
        add("price", False, "Sin precio", "No price")
    elif price["left"] is not None and Decimal(price["left"]) < 0:
        add("price", False, f"Pierdes {_comma(price['left'][1:])} {launch['currency']} por unidad", f"You lose {price['left'][1:]} {launch['currency']} per unit")
    else:
        add("price", True, f"{_comma(launch['price'])} {launch['currency']}, te quedan {_comma(price['left'])}", f"{launch['price']} {launch['currency']}, you keep {price['left']}")
    planned = [p for p in launch["posts"] if p["status"] in ("scheduled", "published")]
    add("posts", bool(planned), f"{len(planned)} publicaciones con fecha" if len(planned) != 1 else "1 publicación con fecha", f"{len(planned)} posts with a date" if len(planned) != 1 else "1 post with a date")
    return out


def _comma(amount: str | None) -> str:
    return (amount or "").replace(".", ",")


def _cover_loss(path: Path) -> dict[str, float] | None:
    mime = catalog_preview.FORMATS.get(path.suffix.lower())
    try:
        width, height = catalog_preview._dimensions(path.read_bytes(), mime) if mime else (0, 0)
    except (OSError, ValueError, IndexError):
        return None
    if not width or not height:
        return None
    out = {}
    for view, (w, h) in catalog_preview.FRAMES.items():
        relative = width * h / (height * w)
        out[view] = round(100 * (1 - min(relative, 1 / relative)), 2)
    return out


# ---------------------------------------------------------------- writes

def fields_of(args: dict[str, Any]) -> dict[str, Any]:
    known = {*TEXTS, "tags", "price", "currency", "costs", "status", "source_ref", "product_id", "website", "licence"}
    unknown = set(args) - known
    if unknown:
        raise ValueError("Campos desconocidos: " + ", ".join(sorted(unknown)))
    out: dict[str, Any] = {}
    for name, limit in TEXTS.items():
        if name in args:
            out[name] = publishing._text(args[name], name, limit)
    if "title" in out and not out["title"]:
        raise ValueError("Ponle un título")
    if "tags" in args:
        raw = args["tags"] or []
        raw = re.split(r"[,;\n]+", raw) if isinstance(raw, str) else raw
        tags: list[str] = []
        for tag in raw:
            text = " ".join(str(tag).strip().lstrip("#").split())[:60]
            if text and text.casefold() not in {t.casefold() for t in tags}:
                tags.append(text)
        out["tags"] = json.dumps(tags[:60], ensure_ascii=False)
    if "price" in args:
        amount = _number(args["price"], "Precio")
        out["price"] = "" if amount is None else str(amount.quantize(CENT, ROUND_HALF_UP))
    if "currency" in args:
        out["currency"] = str(args["currency"] or "EUR").strip().upper()
        if not re.fullmatch("[A-Z]{3}", out["currency"]):
            raise ValueError("Moneda: tres letras, por ejemplo EUR")
    if "costs" in args:
        costs = args["costs"] or {}
        if not isinstance(costs, dict) or set(costs) - set(COST_KEYS):
            raise ValueError("costs: " + ", ".join(COST_KEYS))
        names = {"grams": "Gramos", "price_kg": "Precio por kilo", "hours": "Horas", "price_hour": "Precio por hora", "other": "Otros gastos", "fee_percent": "Comisión"}
        clean = {k: _number(v, names[k]) for k, v in costs.items()}
        if (clean.get("fee_percent") or 0) >= 100:
            raise ValueError("Comisión: menos de 100 %")
        out["costs"] = json.dumps({k: str(v) for k, v in clean.items() if v is not None})
    if "status" in args:
        if args["status"] not in STATUSES:
            raise ValueError("status: " + ", ".join(STATUSES))
        out["status"] = args["status"]
    if "licence" in args:
        out["licence"] = str(args["licence"] or "")
        if out["licence"] and out["licence"] not in launch_writer.LICENCES:
            raise ValueError("licence: " + ", ".join(launch_writer.LICENCES))
    for name in ("source_ref", "product_id", "website"):
        if name in args:
            out[name] = str(args[name] or "")[:600]
    return out


def create(conn: Any, data: Path, args: dict[str, Any]) -> dict[str, Any]:
    now = publishing.now_utc()
    row = {"title": "Sin título", **fields_of(args), "created_at": now, "updated_at": now}
    cursor = conn.execute(f"INSERT INTO launches({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})", tuple(row.values()))
    return get(conn, data, cursor.lastrowid)


def update(conn: Any, data: Path, launch_id: Any, args: dict[str, Any]) -> dict[str, Any]:
    before = get(conn, data, launch_id, deep=False)
    if isinstance(args.get("costs"), dict):
        args = {**args, "costs": {**before["costs"], **args["costs"]}}
    settled = args.pop("rights_ok", None) if "rights_ok" in (args := dict(args)) else None
    fields = fields_of(args)
    if settled is not None:                     # the person has seen whose character it is and goes on
        fields["facts"] = json.dumps(before["facts"] | {"rights_ok": bool(settled)}, ensure_ascii=False)
    if fields:
        touch(conn, before["id"], **fields)
    return get(conn, data, before["id"])


def touch(conn: Any, launch_id: int, **fields: Any) -> None:
    fields["updated_at"] = publishing.now_utc()
    conn.execute(f"UPDATE launches SET revision=revision+1, {', '.join(f'{k}=?' for k in fields)} WHERE id=?", (*fields.values(), launch_id))


def role_of(type_: str) -> str:
    main = type_.split("/")[0]
    return "photo" if main == "image" else "clip" if main == "video" else "file"


def add_file(conn: Any, data: Path, launch_id: Any, raw: Any, *, name: str = "", source: str = "", role: str = "", suffix: str = "", file_id: str = "") -> tuple[dict[str, Any], bool]:
    """Copy a file into the launch; the same content is kept once. ``(file, added)``. ``suffix`` for one kept without it."""
    launch = get(conn, data, launch_id, deep=False)
    source_path = Path(str(raw or ""))
    if source_path.parent == folder(data, launch["id"]) / REMOVED and not (name or role) and (back := put_back(conn, data, launch["id"], source_path.stem)):
        return back, True
    if not source_path.is_absolute() or not source_path.is_file():
        raise ValueError("No se encuentra el archivo: " + str(raw)[:200])
    if source_path.stat().st_size > MAX_FILE:
        raise ValueError("El archivo pasa de 2 GB")
    suffix = (suffix or source_path.suffix).lower()
    type_ = fm.type_of_file(Path("x" + suffix)) or "data/zip"
    if role and role not in ROLES:
        raise ValueError("role: " + ", ".join(ROLES))
    role = role or role_of(type_)
    with source_path.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    known = conn.execute("SELECT * FROM launch_files WHERE launch_id=? AND sha256=? AND role=?", (launch["id"], digest, role)).fetchone()
    if known:
        return _file(known), False
    file_id = file_id if re.fullmatch(r"[a-f0-9]{16}", file_id) else uuid.uuid4().hex[:16]
    label = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', " ", name or source_path.name).strip(" .")[:160] or "archivo"
    if not label.lower().endswith(suffix):
        label += suffix
    target = folder(data, launch["id"]) / (file_id + suffix)
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source_path, target)
    position = conn.execute("SELECT COALESCE(MAX(position), 0) + 1 FROM launch_files WHERE launch_id=? AND role=?", (launch["id"], role)).fetchone()[0]
    conn.execute("INSERT INTO launch_files VALUES (?,?,?,?,?,?,?,?,?,?)", (file_id, launch["id"], role, label, type_, target.stat().st_size, digest, source,
                                                                          position, publishing.now_utc()))
    touch(conn, launch["id"], **({"source_ref": source} if source and not launch["source_ref"] else {}))
    return _file(conn.execute("SELECT * FROM launch_files WHERE id=?", (file_id,)).fetchone()), True


def remove_file(conn: Any, data: Path, launch_id: Any, file_id: str) -> dict[str, Any]:
    launch = get(conn, data, launch_id, deep=False)
    found = path_of(data, conn, launch["id"], file_id)
    row = conn.execute("SELECT * FROM launch_files WHERE launch_id=? AND id=?", (launch["id"], str(file_id))).fetchone()
    conn.execute("DELETE FROM launch_files WHERE launch_id=? AND id=?", (launch["id"], str(file_id)))
    touch(conn, launch["id"])
    if found:       # kept apart, not deleted: putting it back is adding this path again
        trash = folder(data, launch["id"]) / REMOVED
        trash.mkdir(exist_ok=True)
        (trash / f"{row['id']}.row").write_text(json.dumps(dict(row), ensure_ascii=False), encoding="utf-8")
        found[0].replace(trash / found[0].name)
        return {"path": str(trash / found[0].name)}
    return {"path": None}


def put_back(conn: Any, data: Path, launch_id: Any, file_id: str) -> dict[str, Any] | None:
    """A removed file again as it was: its name, its role and its place among the others."""
    launch = get(conn, data, launch_id, deep=False)
    trash = folder(data, launch["id"]) / REMOVED
    if not re.fullmatch(r"[a-f0-9]{16}", str(file_id)):
        return None
    try:
        row = json.loads((trash / f"{file_id}.row").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    if known := conn.execute("SELECT * FROM launch_files WHERE launch_id=? AND ((sha256=? AND role=?) OR id=?)", (launch["id"], row["sha256"], row["role"], row["id"])).fetchone():
        return _file(known)
    kept = trash / (row["id"] + Path(row["name"]).suffix.lower())
    if not kept.is_file():
        return None
    shutil.copyfile(kept, folder(data, launch["id"]) / kept.name)
    conn.execute(f"INSERT INTO launch_files({', '.join(row)}) VALUES ({', '.join('?' for _ in row)})", tuple(row.values()))
    touch(conn, launch["id"])
    return _file(conn.execute("SELECT * FROM launch_files WHERE id=?", (row["id"],)).fetchone())


def order_files(conn: Any, data: Path, launch_id: Any, ids: list[str]) -> dict[str, Any]:
    launch = get(conn, data, launch_id, deep=False)
    known = {f["id"] for f in launch["files"]}
    if not isinstance(ids, list) or set(ids) - known:
        raise ValueError("Esos archivos no son de este lanzamiento")
    for position, file_id in enumerate(ids, start=1):
        conn.execute("UPDATE launch_files SET position=? WHERE id=?", (position, file_id))
    touch(conn, launch["id"])
    return get(conn, data, launch["id"])


# ---------------------------------------------------------------- posts

def caption_for(launch: dict[str, Any], platform: str) -> tuple[str, list[str]]:
    """The listing cut to what a network takes: whole sentences up to its limit, and its tags as hashtags."""
    meta = publishing.PLATFORMS[platform]
    tags = [re.sub(r"[^0-9a-záéíóúüñç]", "", t.lower()) for t in launch["tags"]]
    tags = [t for t in dict.fromkeys(tags) if t]
    if platform == "cults3d":
        return launch["description"], tags
    most = {"x": 2, "tiktok": 5, "youtube_short": 5}.get(platform, 12)
    tags = tags[:min(most, meta["hashtag_limit"] or most)]
    text = launch["description"].strip()
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    short = platform in ("instagram_reel", "tiktok", "youtube_short", "x")
    text = paragraphs[0] if short and paragraphs else text
    room = (meta["caption_limit"] or 2200) - (sum(len(t) + 2 for t in tags) + 2)
    if platform == "x" and launch["url"]:
        room -= 26
    if len(text) > room:
        kept = ""
        for sentence in re.findall(r"[^.!?…]+[.!?…]+[\"»)]*\s*|[^.!?…]+$", text):
            if len(kept) + len(sentence.rstrip()) > room:
                break
            kept += sentence
        text = kept.strip() or text[:room - 1].rsplit(" ", 1)[0].rstrip(" ,;:") + "…"
    if platform == "x" and launch["url"]:
        text = f"{text}\n{launch['url']}".strip()
    return text, tags


def plan_posts(conn: Any, data: Path, launch_id: Any, *, platforms: list[str] | None = None, start: str = "", every_days: int = 2, hour: str = "") -> dict[str, Any]:
    """One post per network that has something to show, with its own text, photo and date. A network that already has one is left alone."""
    launch = get(conn, data, launch_id)
    photos = [f for f in launch["files"] if f["role"] == "photo"]
    clips = [f for f in launch["files"] if f["role"] == "clip"]
    wanted = platforms or [p for p in PLAN if publishing.PLATFORMS[p]["media"] != "video" or clips]
    unknown = [p for p in wanted if p not in publishing.PLATFORMS]
    if unknown:
        raise ValueError("platform no válida: " + ", ".join(unknown))
    if not isinstance(every_days, int) or not 0 <= every_days <= 60:
        raise ValueError("every_days: de 0 a 60")
    if hour and not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", hour):
        raise ValueError("hour: HH:MM")
    if not hour:
        slots = publishing.stats(conn)["best_hours"]["top_slots"]
        hour = f"{slots[0]['hour']:02d}:00" if slots else "19:00"
    taken = {p["platform"] for p in launch["posts"] if p["status"] != "archived"}
    first = publishing.when_parts(publishing.norm_when(start, "start")) if start else None
    created, skipped = [], []
    for platform in wanted:
        if platform in taken:
            skipped.append(platform)
            continue
        video = publishing.PLATFORMS[platform]["media"] == "video"
        pool = (clips if video else photos) or photos or clips
        media = pool[len(created) % len(pool)] if pool and not video else pool[0] if pool else None
        found = path_of(data, conn, launch["id"], media["id"]) if media else None
        text, tags = caption_for(launch, platform)
        fields = {"platform": platform, "title": launch["title"], "caption": text, "hashtags": tags, "origin_ref": launch["ref"],
                  "media_ref": str(found[0].resolve()) if found else "", "status": "draft"}
        if first:
            fields |= {"status": "scheduled", "scheduled_at": (first + timedelta(days=every_days * len(created))).strftime("%Y-%m-%dT") + hour}
        post, _, _ = publishing.upsert_post(conn, fields)
        conn.execute("INSERT INTO launch_posts VALUES (?, ?)", (post["id"], launch["id"]))
        created.append(post)
    if created:
        touch(conn, launch["id"])
    return {"ok": True, "created": created, "skipped": skipped, "launch": get(conn, data, launch["id"])}


# ---------------------------------------------------------------- what comes out

def listing_text(launch: dict[str, Any]) -> str:
    price = f"{_comma(launch['price'])} {launch['currency']}\n\n" if launch["price"] else ""
    tags = ("\n\n" + ", ".join(launch["tags"])) if launch["tags"] else ""
    return f"{launch['title']}\n\n{price}{launch['description']}{tags}\n"


def papers(launch: dict[str, Any]) -> dict[str, str]:
    """The texts that go in the package besides the listing, each in its file."""
    out = {}
    if launch["description_en"]:
        out["listing-en.txt"] = listing_text({**launch, "title": launch["title_en"] or launch["title"], "description": launch["description_en"]})
    if launch["instructions"]:
        out["archivos/instrucciones-de-impresion.txt"] = f"{launch['title']}\n\n{launch['instructions']}\n"
    if launch["instructions_en"]:
        out["archivos/print-instructions.txt"] = f"{launch['title_en'] or launch['title']}\n\n{launch['instructions_en']}\n"
    if launch["licence"]:
        name, name_en, text, text_en = launch_writer.LICENCES[launch["licence"]]
        out["archivos/licencia.txt"] = f"{launch['title']}\n{name}\n\n{text}\n\n{launch['title_en'] or launch['title']}\n{name_en}\n\n{text_en}\n"
    return out


def package(data: Path, launch: dict[str, Any], paths: dict[str, Path]) -> Path:
    """A ZIP in upload order: the photos numbered, the files that are sold, the listing and the text of each post."""
    state = json.dumps([launch["revision"], [(p["id"], p["updated_at"]) for p in launch["posts"]]])
    target = Path(data) / "exports" / f"{slug_of(launch['title'])}-{hashlib.sha256(state.encode()).hexdigest()[:8]}.zip"
    if target.is_file():
        return target
    target.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=target.parent, suffix=".part", delete=False) as part:
        with zipfile.ZipFile(part, "w", zipfile.ZIP_STORED) as archive:
            names: set[str] = set()
            count = {role: 0 for role in ROLES}
            order = []
            for file in launch["files"]:
                if file["id"] not in paths:
                    continue
                count[file["role"]] += 1
                stem = Path(file["name"])
                name = {"photo": f"fotos/{count['photo']:02d}-{slug_of(stem.stem, 'foto')}{stem.suffix.lower()}", "clip": f"videos/{count['clip']:02d}-{slug_of(stem.stem, 'video')}{stem.suffix.lower()}",
                        "file": f"archivos/{stem.name}"}[file["role"]]
                while name in names:
                    name = f"{name.rsplit('.', 1)[0]}-2.{name.rsplit('.', 1)[1]}"
                names.add(name)
                archive.write(paths[file["id"]], name)
                if file["role"] == "photo":
                    order.append(name)
            card = {"title": launch["title_en"] or launch["title"], "description": launch["description_en"] or launch["description"], "tags": launch["tags"], "images": order,
                    **({"price": launch["price"], "currency": launch["currency"]} if launch["price"] else {})}
            archive.writestr("cults3d.json", json.dumps(card, ensure_ascii=False, indent=2))
            archive.writestr("ficha.txt", listing_text(launch))
            for name, text in papers(launch).items():
                archive.writestr(name, text)
            if launch["posts"]:
                archive.writestr("publicaciones.txt", "\n\n".join(
                    f"{p['platform_label']}" + (f", {p['scheduled_at'].replace('T', ' ')}" if p["scheduled_at"] else "") + f"\n{'-' * 40}\n{p['text']}" for p in launch["posts"]) + "\n")
    Path(part.name).replace(target)
    return target


PAGE_STYLE = """*{box-sizing:border-box}body{margin:0;background:#f3f1ec;color:#22211e;font:17px/1.6 system-ui,"Segoe UI",sans-serif}
main{max-width:1080px;margin:0 auto;padding:40px 28px 72px;display:grid;grid-template-columns:minmax(0,1.35fr) minmax(280px,1fr);gap:28px 44px;align-items:start}
h1{font:600 34px/1.15 Georgia,"Times New Roman",serif;margin:0 0 8px;text-wrap:balance}.fotos{display:grid;gap:10px;grid-template-columns:1fr 1fr}.fotos img,.fotos video{width:100%;height:auto;display:block;background:#ddd9d0}
.fotos>:first-child{grid-column:1/-1}.ficha{position:sticky;top:28px}.precio{font-size:22px;font-weight:600;margin:0 0 18px}.texto{white-space:pre-line;margin:0 0 24px}
a.comprar,button{display:inline-block;background:#22211e;color:#f7f5f0;border:0;padding:12px 22px;font:600 16px/1.2 inherit;text-decoration:none;cursor:pointer;border-radius:3px}
label{display:block;margin:12px 0 4px;font-size:15px}input,textarea{width:100%;font:inherit;padding:9px 11px;border:1px solid #aaa498;background:#fff;border-radius:3px}form{border-top:1px solid #cdc8bc;margin-top:30px;padding-top:14px}button{margin-top:16px}
:focus-visible{outline:3px solid #9a6a1c;outline-offset:2px}@media(max-width:760px){main{grid-template-columns:1fr;padding:22px 16px 56px}.ficha{position:static}h1{font-size:28px}}"""


def page(target: Path, launch: dict[str, Any], paths: dict[str, Path]) -> dict[str, Any]:
    """Write the page of a launch in ``target``: photos, text, price, and the shop's link or a form that lands in the inbox."""
    shown = [f for f in launch["files"] if f["role"] in ("photo", "clip") and f["id"] in paths][:9]
    media = []
    for number, file in enumerate(shown, start=1):
        name = f"{number:02d}{Path(file['name']).suffix.lower()}"
        shutil.copyfile(paths[file["id"]], target / name)
        alt = html.escape(f"{launch['title']}, {'foto' if file['role'] == 'photo' else 'vídeo'} {number}")
        media.append(f'<img src="{name}" alt="{alt}"{"" if number == 1 else " loading=lazy"}>' if file["role"] == "photo" else f'<video src="{name}" controls muted playsinline aria-label="{alt}"></video>')
    price = f'<p class="precio">{html.escape(_comma(launch["price"]))} {html.escape({"EUR": "€", "USD": "$"}.get(launch["currency"], launch["currency"]))}</p>' if launch["price"] else ""
    safe = re.match(r"https?://", launch["url"])
    action = f'<a class="comprar" href="{html.escape(launch["url"], quote=True)}">Comprar el archivo</a>' if safe else ""
    form = ('<form method="post" action="/api/forms"><label for="n">Nombre</label><input id="n" name="name" required autocomplete="name">'
            '<label for="c">Correo</label><input id="c" name="email" type="email" required autocomplete="email">'
            '<label for="d">Qué necesitas</label><textarea id="d" name="details" rows="4" required></textarea><button>Pedir una impresa</button></form>')
    (target / "index.html").write_text(
        f'<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{html.escape(launch["title"])}</title>'
        f'<meta name="description" content="{html.escape(" ".join(launch["description"].split())[:155], quote=True)}"><style>{PAGE_STYLE}</style></head><body><main>'
        f'<div class="fotos">{"".join(media)}</div><div class="ficha"><h1>{html.escape(launch["title"])}</h1>{price}<p class="texto">{html.escape(launch["description"])}</p>{action}{form}</div></main></body></html>', encoding="utf-8")
    return {"path": "/api/forms", "fields": {"name": "Prueba", "email": "prueba@example.com", "details": "Comprobación del formulario"}, "marker_field": "details"}


# ---------------------------------------------------------------- the rest of the family

WANTED = ("mesh/3mf,mesh/stl,print/3mf,print/gcode,mesh/step,mesh/obj,mesh/glb", "document/pdf,document/epub", "video/mp4,video/webm,video/mov", "image/png,image/jpeg,image/webp")


def pull(uri: str, ask: Any, work: Path) -> dict[str, Any]:
    """What another app's thing can give to a launch: ``{title, text, files: [(path, name)], error}``. ``ask(path)`` answers
    ``(status, headers, body bytes)`` of the Hub."""
    where = quote(uri, safe="")
    status, _, body = ask(f"/api/things/preview?uri={where}")
    if status == 0:
        return {"error": "El Hub no responde"}
    view = _json(body)
    if status != 200 or not view.get("ok"):
        return {"error": "Esa cosa ya no está en su app" if status == 404 else "Su app no la ha podido enseñar"}
    out: dict[str, Any] = {"title": view.get("title") or "", "text": "", "files": [], "error": ""}
    for block in view.get("blocks") or []:
        if block.get("as") == "text" and not out["text"] and not block.get("truncated"):
            out["text"] = block.get("text") or ""
        images = block.get("images") or ([block] if block.get("as") == "image" else [])
        for number, image in enumerate(images[:12], start=1):
            if str(image.get("src") or "").startswith("/"):
                code, headers, data = ask(image["src"])
                kind = (headers.get("content-type") or "").split(";")[0]
                suffix = {"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp"}.get(kind)
                if code == 200 and data and suffix:
                    path = work / f"{uuid.uuid4().hex}{suffix}"
                    path.write_bytes(data)
                    out["files"].append((path, f"{out['title'] or 'foto'} {number}{suffix}"))
    pictures = bool(out["files"])
    for types in WANTED:
        if pictures and types.startswith("image"):
            continue
        code, _, data = ask(f"/api/things/material?uri={where}&type={quote(types, safe='')}")
        made = _json(data) if code == 200 else {}
        if made.get("ok") and made.get("path") and Path(made["path"]).is_file():
            out["files"].append((Path(made["path"]), made.get("name") or Path(made["path"]).name))
        elif made.get("ok") and made.get("src"):
            code, _, raw = ask(made["src"])
            if code == 200 and raw:
                path = work / (uuid.uuid4().hex + (Path(made.get("name") or "x").suffix.lower() or ".bin"))
                path.write_bytes(raw)
                out["files"].append((path, made.get("name") or path.name))
    return out


def nearby(launch: dict[str, Any], ask: Any) -> dict[str, Any]:
    """Things of the other apps that look like they belong to this launch: made from its source, or called the same."""
    seen = {launch["source_ref"], launch["ref"], *(f["source_ref"] for f in launch["files"])}
    found: list[dict[str, Any]] = []

    def take(rows: Any, why: str) -> None:
        for row in rows or []:
            uri = row.get("uri") or ""
            if uri and uri not in seen and not uri.startswith("hoard://mercator/") and (row.get("type") or "").split("/")[0] in ("mesh", "print", "image", "video", "document", "text", "audio"):
                seen.add(uri)
                found.append({k: row.get(k) for k in ("uri", "title", "type", "app_name", "app", "summary", "updated")} | {"why": why})

    answered = False
    if launch["source_ref"]:
        status, _, body = ask(f"/api/things/one?uri={quote(launch['source_ref'], safe='')}")
        answered = status != 0
        one = _json(body)
        one = one.get("thing") if isinstance(one.get("thing"), dict) else one
        for key in ("made", "made_from"):
            rows = one.get(key)
            take([rows] if isinstance(rows, dict) else rows, "source")
    words = [w for w in re.findall(r"\w{4,}", launch["title"])][:3]
    if words:
        status, _, body = ask("/api/things?limit=30&q=" + quote(" ".join(words)))
        answered = answered or status != 0
        rows = _json(body).get("things") or []
        if not rows and len(words) > 1:
            rows = _json(ask("/api/things?limit=30&q=" + quote(max(words, key=len)))[2]).get("things") or []
        take(rows, "title")
    return {"ok": answered, "things": found[:24]}


def _json(body: Any) -> dict[str, Any]:
    try:
        value = json.loads(body or b"{}")
        return value if isinstance(value, dict) else {}
    except ValueError:
        return {}


def stamp() -> str:
    return datetime.now().strftime("%Y%m%d%H%M%S")
