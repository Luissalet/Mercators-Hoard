"""From a folder of pieces to launches ready to look at: Vulcan checks, photographs and lays them out; here each one gets its
launch, its listing in two languages, its price and its licence, all as a proposal that is kept or discarded.

A series is a row with its settings and the job of Vulcan it follows; a background thread takes each piece as it is finished,
so it goes on after a restart. Nothing is published."""

from __future__ import annotations

import hashlib
import json
import logging
import mimetypes
import threading
import time
import uuid
import zipfile
from pathlib import Path
from typing import Any, Callable

import launch_rights as rights
import launch_writer as writer
import launches
import publishing

log = logging.getLogger("mercator.series")

SCHEMA = """
CREATE TABLE launch_series (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL, job TEXT NOT NULL DEFAULT '', settings TEXT NOT NULL DEFAULT '{}', message TEXT NOT NULL DEFAULT '',
    tries INTEGER NOT NULL DEFAULT 0, left_s INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE launch_series_items (
    series_id TEXT NOT NULL REFERENCES launch_series(id) ON DELETE CASCADE, n INTEGER NOT NULL, name TEXT NOT NULL, state TEXT NOT NULL, step TEXT NOT NULL DEFAULT '',
    launch_id INTEGER REFERENCES launches(id) ON DELETE SET NULL, proposal TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '', PRIMARY KEY (series_id, n)
);
"""
ACTIVE = ("running", "waiting")
LANGUAGE = {"es": ("title", "description", "instructions"), "en": ("title_en", "description_en", "instructions_en")}
SETTINGS = {"licence", "price", "currency", "fee_percent", "factor", "least", "model", "source"}
EVERY, PATIENCE = 4.0, 3
MESHES = (".stl", ".3mf", ".obj", ".glb", ".gltf")


def add_columns(conn: Any) -> None:
    """What a piece needs besides the first listing: English, print instructions, licence, and what was measured."""
    known = {row[1] for row in conn.execute("PRAGMA table_info(launches)")}
    for name, kind in (("title_en", "TEXT NOT NULL DEFAULT ''"), ("description_en", "TEXT NOT NULL DEFAULT ''"), ("instructions", "TEXT NOT NULL DEFAULT ''"),
                       ("instructions_en", "TEXT NOT NULL DEFAULT ''"), ("licence", "TEXT NOT NULL DEFAULT ''"), ("facts", "TEXT NOT NULL DEFAULT '{}'"), ("origin_key", "TEXT NOT NULL DEFAULT ''")):
        if name not in known:
            conn.execute(f"ALTER TABLE launches ADD COLUMN {name} {kind}")
    for statement in SCHEMA.split(";"):
        if statement.strip():
            conn.execute(statement)


def _m() -> Any:
    import mercator
    return mercator


def _vulcan(tool: str, args: dict[str, Any], timeout: float = 60.0) -> dict[str, Any]:
    """A tool of Vulcan: its answer, or ``{"ok": False, "error"}`` in words for a person."""
    import mercator_family
    got = mercator_family.call("vulcan", tool, args, timeout=timeout)
    if not got.get("ok"):
        if got.get("status", 0) is None:
            return {"ok": False, "error": "El Hub no responde. Enciéndelo para seguir"}
        return {"ok": False, "error": "Vulcan no responde: " + str(got.get("error") or "¿está encendido?")[:240]}
    result = got.get("result")
    if isinstance(result, str):
        try:
            result = json.loads(result)
        except ValueError:
            result = {}
    result = result if isinstance(result, dict) else {}
    return result if result.get("ok") else {"ok": False, "error": str(result.get("error") or "Vulcan no lo ha podido hacer")[:300]}


def looks(vulcan: Callable[..., dict[str, Any]] = _vulcan) -> dict[str, Any]:
    """The sets, filaments and photos to choose from, with the licences of this app."""
    return vulcan("product_looks", {}, 40.0) | {"licences": licences()}


def licences() -> list[dict[str, Any]]:
    return [{"id": k, "es": v[0], "en": v[1], "says": {"es": v[2], "en": v[3]}} for k, v in writer.LICENCES.items()]


def scan(folder: str, group: str = "auto", vulcan: Callable[..., dict[str, Any]] = _vulcan) -> dict[str, Any]:
    """What a folder would give: the name of each product and its files."""
    folder = clean_folder(folder)
    return vulcan("product_scan", {"folder": folder, "group": group}, 60.0) if folder else {"ok": True, "products": []}


def clean_folder(folder: str) -> str:
    """The folder as it was pasted, without quotes. ValueError, in words for a person, when there is nothing to prepare in it."""
    folder = str(folder or "").strip().strip('"').strip()
    if not folder:
        return ""
    path = Path(folder)
    if not path.is_absolute() or not path.is_dir():
        raise ValueError(f"No existe la carpeta {folder[:300]}")
    if not any(p.suffix.lower() in MESHES for depth in ("*", "*/*", "*/*/*", "*/*/*/*") for p in path.glob(depth)):
        raise ValueError("Ahí no hay ninguna pieza STL, 3MF, OBJ o GLB")
    return folder


# ---------------------------------------------------------------- start and look

def start(args: dict[str, Any], vulcan: Callable[..., dict[str, Any]] = _vulcan) -> dict[str, Any]:
    """Queue the pieces in Vulcan and follow them. ``launch_ids`` prepares launches that already have their files."""
    settings = {k: args[k] for k in SETTINGS if args.get(k) not in (None, "")}
    settings.setdefault("licence", "personal")
    if settings["licence"] not in writer.LICENCES:
        raise ValueError("licence: " + ", ".join(writer.LICENCES))
    if settings.get("price"):
        settings["price"] = launches.fields_of({"price": settings["price"]})["price"]
    if args.get("folder"):
        args = {**args, "folder": clean_folder(args["folder"])}
    ask = {k: args[k] for k in ("folder", "paths", "ids", "group", "look", "photos", "video_seconds", "material", "layer_mm", "infill_pct", "walls", "nozzle_mm", "kind", "device", "samples", "size", "threads", "slice") if args.get(k) not in (None, "")}
    ids = [launches._id(i) for i in args.get("launch_ids") or []]
    if ids:
        settings["launch_ids"], ask["paths"], ask["names"] = ids, [], []
        with _m().reading() as conn:
            for ident in ids:
                launch = launches.get(conn, _m().DATA, ident, deep=False)
                mesh = next((f for f in launch["files"] if f["type"].startswith(("mesh/stl", "mesh/3mf", "mesh/obj", "mesh/glb"))), None)
                found = launches.path_of(_m().DATA, conn, ident, mesh["id"]) if mesh else None
                if not found:
                    raise ValueError(f"«{launch['title']}» no tiene ninguna pieza 3D")
                ask["paths"].append(str(found[0].resolve()))
                ask["names"].append(launch["title"])
    if not (ask.get("folder") or ask.get("paths") or ask.get("ids")):
        raise ValueError("Indica una carpeta, unos archivos o unas piezas de Vulcan")
    got = vulcan("product_prepare", {**ask, "title": str(args.get("title") or "")[:160]}, 120.0)
    if not got.get("ok"):
        raise ValueError(got["error"])
    job, now, ident = got["job"], publishing.now_utc(), uuid.uuid4().hex[:12]
    names = ask.get("names") or []
    title = str(args.get("title") or "").strip() or (names[0] if len(names) == 1 else f"{names[0]} y {len(names) - 1} más" if names else job["title"])
    with _m().session() as conn:
        conn.execute("INSERT INTO launch_series(id, title, state, job, settings, created_at, updated_at) VALUES (?,?,?,?,?,?,?)", (ident, title[:160], "running", job["id"], json.dumps(settings), now, now))
        for item in job["items"]:
            launch_id = ids[item["n"] - 1] if ids else None
            name = launches.get(conn, _m().DATA, launch_id, deep=False)["title"] if launch_id else item["name"]
            conn.execute("INSERT INTO launch_series_items(series_id, n, name, state, launch_id) VALUES (?,?,?,?,?)", (ident, item["n"], name, "waiting", launch_id))
    follow()
    return get(ident)


def _series(conn: Any, ident: str) -> Any:
    row = conn.execute("SELECT * FROM launch_series WHERE id=?", (str(ident).removeprefix("hoard://mercator/series/"),)).fetchone()
    if row is None:
        raise ValueError("Esa serie ya no está")
    return row


def get(ident: str) -> dict[str, Any]:
    """A series with its pieces: cover, title, figures, price, what is waiting to be decided and what stands out."""
    import mercator_proposals
    m = _m()
    with m.reading() as conn:
        row = _series(conn, ident)
        rows = conn.execute("SELECT * FROM launch_series_items WHERE series_id=? ORDER BY n", (row["id"],)).fetchall()
        found = {}
        for item in rows:
            if item["launch_id"]:
                found[item["n"]] = launches.get(conn, m.DATA, item["launch_id"])
    items = []
    for item in rows:
        launch = found.get(item["n"])
        out = {k: item[k] for k in ("n", "name", "state", "step", "message", "launch_id", "proposal")}
        if launch:
            facts, waiting = launch["facts"], _waiting(mercator_proposals.store(), launch["ref"])
            out |= {"title": launch["title"], "cover": launch["cover"] or waiting["cover"], "price": waiting["price"] or launch["price"], "currency": launch["currency"], "waiting": waiting["count"],
                    "proposed": waiting["title"], "ref": launch["ref"], "status": launch["status"], "verdict": facts.get("verdict"), "grams": facts.get("grams"), "seconds": facts.get("seconds"),
                    "size_mm": facts.get("size_mm"), "source": facts.get("source"), "supports": facts.get("supports"), "price_why": facts.get("price_why"), "clip": waiting["clip"] or next((f["url"] for f in launch["files"] if f["role"] == "clip"), None), "photos": waiting["photos"] or [f["url"] for f in launch["files"] if f["role"] == "photo"][:9],
                    "findings": [x for f in facts.get("files") or [] for x in f["check"]["findings"] if x["level"] != "note"], "rights": facts.get("rights") or [], "rights_ok": bool(facts.get("rights_ok")),
                    "missing": [c["id"] for c in launch["checks"] if not c["ok"]]}
        items.append(out)
    count = {s: sum(i["state"] == s for i in items) for s in ("waiting", "running", "done", "failed")}
    return {"ok": True, "id": row["id"], "ref": f"hoard://mercator/series/{row['id']}", "title": row["title"], "state": row["state"], "message": row["message"], "left_s": row["left_s"],
            "settings": json.loads(row["settings"]), "created_at": row["created_at"], "updated_at": row["updated_at"], "total": len(items), "count": count, "items": items, "stands_out": stands_out(items)}


def listing() -> dict[str, Any]:
    with _m().reading() as conn:
        rows = conn.execute("SELECT s.*, COUNT(i.n) total, SUM(i.state='done') done, SUM(i.state='failed') failed FROM launch_series s LEFT JOIN launch_series_items i ON i.series_id=s.id "
                            "GROUP BY s.id ORDER BY s.created_at DESC LIMIT 60").fetchall()
    return {"ok": True, "series": [{k: r[k] for k in ("id", "title", "state", "message", "left_s", "created_at", "total", "done", "failed")} for r in rows]}


def _waiting(store: Any, uri: str) -> dict[str, Any]:
    """What is proposed for a launch and nobody has decided yet."""
    out: dict[str, Any] = {"count": 0, "cover": None, "clip": None, "price": "", "title": "", "photos": []}
    for proposal in store.list(uri=uri, limit=5).get("proposals") or []:
        for change in store.get(proposal["id"], check=False)["changes"]:
            if change["status"] != "pending":
                continue
            out["count"] += 1
            value = change["after"]
            if change["path"] == "price":
                out["price"] = value
            elif change["path"] == "title":
                out["title"] = value
            elif change["op"] == "insert" and isinstance(value, dict) and value.get("role") == "photo":
                out["photos"].append(f"/api/family/proposals/blob/{value['$blob']}")
            elif change["op"] == "insert" and isinstance(value, dict) and value.get("role") == "clip":
                out["clip"] = f"/api/family/proposals/blob/{value['$blob']}"
    out["cover"] = out["photos"][0] if out["photos"] else None
    return out


def with_waiting(found: dict[str, Any]) -> dict[str, Any]:
    """The shelf also tells what is proposed for each launch and not decided yet: how much, its cover and its price."""
    import mercator_proposals
    store = mercator_proposals.store()
    undecided = {p["uri"] for p in store.list(limit=500)["proposals"] if p["counts"]["pending"]}
    for launch in found["launches"]:
        if launch["ref"] in undecided:
            waiting = _waiting(store, launch["ref"])
            launch |= {"waiting": waiting["count"], "proposed": {k: waiting[k] for k in ("title", "cover", "price") if waiting[k]}}
    return found


def stands_out(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """What a person would notice looking at the whole series at once: two titles alike, a price out of line, pieces with a problem."""
    ready = [i for i in items if i.get("launch_id") and i.get("title")]
    out: list[dict[str, Any]] = []

    def say(key: str, who: list[dict[str, Any]], es: str, en: str) -> None:
        out.append({"id": key, "items": [i["n"] for i in who], "es": es, "en": en})
    titles: dict[str, list[dict[str, Any]]] = {}
    for item in ready:
        titles.setdefault(rights.plain(item.get("proposed") or item["title"]).strip(), []).append(item)
    for same in (v for v in titles.values() if len(v) > 1):
        name = same[0].get("proposed") or same[0]["title"]
        say("same-title", same, f"{len(same)} piezas se llaman «{name}»", f"{len(same)} pieces are called “{name}”")
    priced = sorted(float(i["price"]) for i in ready if i.get("price"))
    if len(priced) >= 5:
        middle = priced[len(priced) // 2]
        odd = [i for i in ready if i.get("price") and not middle / 2.5 <= float(i["price"]) <= middle * 2.5]
        if odd:
            say("price", odd, f"{len(odd)} se salen del precio de la serie" if len(odd) > 1 else f"«{odd[0]['title']}» se sale del precio de la serie", f"{len(odd)} prices are out of line with the series")
    bad = [i for i in ready if i.get("verdict") == "no"]
    if bad:
        say("no-print", bad, f"{len(bad)} no se imprimen tal como están" if len(bad) > 1 else f"«{bad[0]['title']}» no se imprime tal como está", f"{len(bad)} do not print as they are" if len(bad) > 1 else f"“{bad[0]['title']}” does not print as it is")
    owned = [i for i in ready if i.get("rights") and not i.get("rights_ok")]
    if owned:
        say("rights", owned, f"{len(owned)} parecen personajes o marcas ajenas" if len(owned) > 1 else rights.said(owned[0]["rights"])["es"], f"{len(owned)} look like somebody else's characters or brands" if len(owned) > 1 else rights.said(owned[0]["rights"])["en"])
    failed = [i for i in items if i["state"] == "failed"]
    if failed:
        say("failed", failed, f"{len(failed)} no se han podido preparar" if len(failed) > 1 else f"«{failed[0]['name']}» no se ha podido preparar", f"{len(failed)} could not be prepared" if len(failed) > 1 else f"“{failed[0]['name']}” could not be prepared")
    return out


# ---------------------------------------------------------------- one finished piece

def _sales(conn: Any) -> list[dict[str, Any]]:
    return [dict(r) for r in conn.execute("SELECT product, amount, currency FROM sales ORDER BY sold_at DESC LIMIT 5000")]


def _key(product: dict[str, Any]) -> str:
    return hashlib.sha256("|".join(sorted(str(f["path"]).casefold() for f in product["files"])).encode()).hexdigest()[:24]


def _model(system: str, user: str, photos: list[str]) -> str:
    """The family's language model, with the cover when it can look at pictures. Empty when there is none."""
    import agent_tools
    if agent_tools.llm:
        return agent_tools.llm(system, user) or ""
    from hoard_link import family
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]
    got: dict[str, Any] = {}
    if photos and Path(photos[0]).is_file():
        got = family.chat(messages, capability="vision", images=[Path(photos[0]).read_bytes()], json=True, max_tokens=6000, timeout=240)
    if not got.get("ok"):                       # a model without eyes writes from the figures
        got = family.chat(messages, json=True, max_tokens=6000, timeout=240)
    if not got.get("ok"):
        log.info("listing without a model: %s", got.get("error"))
    return str(got.get("text") or "") if got.get("ok") else ""


def take(product: dict[str, Any], settings: dict[str, Any], *, series: str = "", launch_id: int | None = None, model_id: int | None = None,
         ask: Callable[[str, str, list[str]], str] | None = None) -> dict[str, Any]:
    """The launch of a finished piece with everything proposed on it. The same files give the same launch back."""
    import mercator_family
    import mercator_proposals
    m, key = _m(), _key(product)
    with m.reading() as conn:
        sales = _sales(conn)
        called = {r["sha256"]: r["name"] for r in conn.execute("SELECT sha256, name FROM launch_files WHERE launch_id=?", (launch_id,))} if launch_id else {}
        known = conn.execute("SELECT id FROM launches WHERE origin_key=? AND status!='archived' ORDER BY id LIMIT 1", (key,)).fetchone() if not launch_id else None
    if called:                                  # its files have a name of their own here, not the one they are kept under
        product = {**product, "files": [{**f, "name": called.get(hashlib.sha256(Path(f["path"]).read_bytes()).hexdigest(), f["name"])} for f in product["files"]]}
    written = writer.write(product, sales=sales, policy=settings, licence=settings.get("licence") or "personal")
    if settings.get("model"):
        written = writer.better(product, written, ask or _model, product["photos"][0]["path"] if product["photos"] else "")
    seen = written.get("seen") or []
    owned = rights.look([product["name"], Path(product["folder"]).name, *(f["name"] for f in product["files"]), *written["tags"]], seen)
    facts = {k: product.get(k) for k in ("kind", "size_mm", "assembled", "hollows", "files", "verdict", "supports", "grams", "seconds", "source", "settings", "look", "output")} | {
        "rights": owned, "price_why": written["price_why"], "left": written.get("left") or [], "photos_are": "render"}
    source = f"hoard://vulcan/model/{model_id}" if model_id else ""
    with m.session() as conn:
        ident = launch_id or (known["id"] if known else None)
        if ident:
            before = launches.get(conn, m.DATA, ident, deep=False)
            facts["rights_ok"] = bool(before["facts"].get("rights_ok") and before["facts"].get("rights") == owned)
            launches.touch(conn, ident, facts=json.dumps(facts, ensure_ascii=False), origin_key=key)
        else:
            ident = launches.create(conn, m.DATA, {"title": product["name"], "currency": written["currency"], **({"source_ref": source} if source else {})})["id"]
            launches.touch(conn, ident, facts=json.dumps(facts, ensure_ascii=False), origin_key=key)
            before = launches.get(conn, m.DATA, ident, deep=False)
    store = mercator_proposals.store()
    for old in store.list(uri=before["ref"], limit=20).get("proposals") or []:           # a second run replaces what was waiting from the first
        if str(old.get("session") or "").startswith("series-"):
            store.withdraw(old["id"])
    reason = {"title": "Dice qué es", "title_en": "El título en inglés", "description": "Con las medidas y la impresión calculadas de la pieza", "description_en": "La misma ficha en inglés", "tags": "Lo que buscaría quien la quiere",
              "price": written["price_why"]["es"], "instructions": "Cómo se coloca y con qué ajustes", "instructions_en": "Las instrucciones en inglés", "licence": writer.LICENCES[written["licence"]][2]}
    changes = [{"path": k, "after": written[k], "reason": reason[k], "split": False} for k in reason if written[k] != before.get(k)]
    with m.reading() as conn:
        have = {r["sha256"] for r in conn.execute("SELECT sha256 FROM launch_files WHERE launch_id=?", (ident,))}
    places = [(p["path"], "photo", p["es"], p["es"]) for p in product["photos"]] + ([(product["video"], "clip", "Vuelta completa", "La pieza girando")] if product.get("video") else [])
    places += [(f["path"], "file", Path(f["path"]).stem, "Lo que se vende") for f in product["files"]] + [(product["ready_file"], "file", Path(product["ready_file"]).stem, "Las piezas colocadas para imprimir")]
    last: dict[str, str | None] = {}
    for path, role, name, why in places:
        file = Path(path)
        data = file.read_bytes()
        digest = hashlib.sha256(data).hexdigest()
        if digest in have:
            continue
        have.add(digest)
        blob = store.add_blob(data, name=f"{name}{file.suffix.lower()}", mime=mimetypes.guess_type(file.name)[0] or "application/octet-stream")
        new = uuid.uuid4().hex[:16]
        changes.append({"path": f"files/{new}", "op": "insert", "after": {**blob, "id": new, "role": role}, "position": {"after": last.get(role)}, "reason": why, "label": name})
        last[role] = new
    if not changes:
        return {"launch_id": ident, "proposal": ""}
    opened = store.open(before["ref"], "Preparar la pieza para venderla", title=written["title"], agent="Mercator", session=f"series-{series or key}", changes=changes)
    proposal = opened["id"]
    what = [f"{len(product['photos'])} fotos"] + (["vídeo"] if product.get("video") else []) + ["ficha en dos idiomas", "precio", "archivos"]
    store.ready(proposal, ", ".join(what[:-1]) + " y " + what[-1])
    if source:
        mercator_family.link_ref(before["ref"], source, "sells", from_label=written["title"][:80])
    return {"launch_id": ident, "proposal": proposal}


# ---------------------------------------------------------------- the thread that follows

_lock, _wake, _stop = threading.Lock(), threading.Event(), threading.Event()
_thread: threading.Thread | None = None


def follow() -> None:
    """Keep following the series that are not finished."""
    global _thread
    with _lock:
        _stop.clear()
        _wake.set()
        if _thread is None or not _thread.is_alive():
            _thread = threading.Thread(target=_run, name="mercator-series", daemon=True)
            _thread.start()


def close() -> None:
    _stop.set()
    _wake.set()
    if _thread is not None and _thread.is_alive() and _thread is not threading.current_thread():
        _thread.join(timeout=15)


def _run() -> None:
    while not _stop.is_set():
        try:
            busy = tick()
        except Exception:  # noqa: BLE001 - the store may be closing; the next start goes on
            log.exception("series")
            busy = False
        if not busy:
            return
        _wake.clear()
        _wake.wait(EVERY)


def tick(vulcan: Callable[..., dict[str, Any]] = _vulcan) -> bool:
    """One look at Vulcan for each series that is running. True while there is something to follow."""
    m = _m()
    with m.reading() as conn:
        rows = conn.execute("SELECT * FROM launch_series WHERE state IN ('running', 'waiting') ORDER BY created_at").fetchall()
    for row in rows:
        if row["state"] == "waiting" and time.time() < json.loads(row["settings"]).get("again", 0):
            continue
        got = vulcan("product_job", {"id": row["job"]}, 60.0)
        if not got.get("ok"):
            _patience(row, got["error"])
            continue
        _advance(row, got["job"], vulcan)
    return bool(rows)


def _patience(row: Any, error: str) -> None:
    """Three times the same failure: it stops, says it once and waits for the person."""
    tries = row["tries"] + 1
    settings = json.loads(row["settings"]) | {"again": time.time() + 20 * tries}
    _set(row["id"], state="stopped" if tries >= PATIENCE else "waiting", tries=tries, message=error, settings=json.dumps(settings))


def _set(ident: str, **fields: Any) -> None:
    fields["updated_at"] = publishing.now_utc()
    with _m().session() as conn:
        conn.execute(f"UPDATE launch_series SET {', '.join(f'{k}=?' for k in fields)} WHERE id=?", (*fields.values(), ident))


def _item(series: str, n: int, **fields: Any) -> None:
    with _m().session() as conn:
        conn.execute(f"UPDATE launch_series_items SET {', '.join(f'{k}=?' for k in fields)} WHERE series_id=? AND n=?", (*fields.values(), series, n))


def _advance(row: Any, job: dict[str, Any], vulcan: Any) -> None:
    import mercator_family
    settings = json.loads(row["settings"])
    with _m().reading() as conn:
        mine = {r["n"]: r for r in conn.execute("SELECT * FROM launch_series_items WHERE series_id=?", (row["id"],))}
    for item in job["items"]:
        own = mine.get(item["n"])
        if own is None or own["state"] in ("done", "failed"):
            continue
        if item["state"] == "done" and item.get("product"):
            _item(row["id"], item["n"], state="running", step="listing")
            try:
                made = take(item["product"], settings, series=row["id"], launch_id=own["launch_id"], model_id=item.get("model_id"))
                _item(row["id"], item["n"], state="done", step="", launch_id=made["launch_id"], proposal=made["proposal"], message="")
            except Exception as error:  # noqa: BLE001 - one piece does not stop the series
                log.exception("series item %s", item["name"])
                _item(row["id"], item["n"], state="failed", step="", message=str(error)[:300])
        elif item["state"] in ("failed", "cancelled"):
            _item(row["id"], item["n"], state="failed", step="", message=str(item.get("error") or "Parado")[:300])
        elif item["state"] == "running":
            step = item.get("step") or ""
            _item(row["id"], item["n"], state="running", step=f"{step} {item['done']}/{item['total']}" if item.get("total") else step)
    over = job["state"] in ("done", "failed", "cancelled")
    _set(row["id"], state="done" if over else "running", tries=0, message="", left_s=job.get("left_s"))
    if over:
        with _m().reading() as conn:
            done = conn.execute("SELECT COUNT(*) FROM launch_series_items WHERE series_id=? AND state='done'", (row["id"],)).fetchone()[0]
        mercator_family.emit("mercator.series.ready", {"series": row["id"], "ref": f"hoard://mercator/series/{row['id']}", "title": row["title"][:120], "ready": done, "of": len(mine)})


# ---------------------------------------------------------------- what is done with a whole series

def go_on(ident: str, vulcan: Callable[..., dict[str, Any]] = _vulcan) -> dict[str, Any]:
    """Go on with a series that stopped, and try again the pieces that failed."""
    with _m().session() as conn:
        row = _series(conn, ident)
        failed = [r["n"] for r in conn.execute("SELECT n FROM launch_series_items WHERE series_id=? AND state='failed'", (row["id"],))]
        conn.execute("UPDATE launch_series_items SET state='waiting', message='' WHERE series_id=? AND state='failed'", (row["id"],))
    if failed:
        got = vulcan("product_resume", {"id": row["job"]}, 60.0)
        if not got.get("ok"):
            raise ValueError(got["error"])
    _set(row["id"], state="running", tries=0, message="")
    follow()
    return get(row["id"])


def stop(ident: str, vulcan: Callable[..., dict[str, Any]] = _vulcan) -> dict[str, Any]:
    with _m().reading() as conn:
        row = _series(conn, ident)
    if row["state"] in ACTIVE:
        vulcan("product_cancel", {"id": row["job"]}, 30.0)
        _set(row["id"], state="stopped", message="")
    return get(row["id"])


def keep(ident: str, only: list[int] | None = None, what: str = "all") -> dict[str, Any]:
    """Keep what is proposed in every piece of a series, or in some. ``what``: all, photos, texts, price or files."""
    import mercator_proposals
    store, kept, stale, undo = mercator_proposals.store(), 0, 0, []
    for item in get(ident)["items"]:
        if not item.get("ref") or (only and item["n"] not in only):
            continue
        for proposal in store.list(uri=item["ref"], limit=5).get("proposals") or []:
            full = store.get(proposal["id"])
            wanted = [c["id"] for c in full["changes"] if c["status"] == "pending" and _is(c, what)]
            if wanted:
                got = store.decide(proposal["id"], keep=wanted)
                kept, stale = kept + len(got.get("kept") or []), stale + len(got.get("stale") or [])
                if got.get("kept"):
                    undo.append({"proposal": proposal["id"], "changes": got["kept"]})
    return {"ok": True, "kept": kept, "stale": stale, "undo": undo, "series": get(ident)}


def _is(change: dict[str, Any], what: str) -> bool:
    if what == "all":
        return True
    value = change.get("after")
    role = value.get("role") if change["op"] == "insert" and isinstance(value, dict) else ""
    return {"photos": role in ("photo", "clip"), "files": role == "file", "price": change["path"] == "price", "texts": not role and change["path"] != "price"}.get(what, False)


def package(ident: str) -> Path:
    """One ZIP with a folder for each piece of the series that already has files, in order."""
    m, data = _m(), get(ident)
    target = Path(m.DATA) / "exports" / f"serie-{launches.slug_of(data['title'])}-{data['id'][:6]}.zip"
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(".part")
    used: set[str] = set()
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_STORED) as out:
        for item in data["items"]:
            if not item.get("launch_id"):
                continue
            with m.reading() as conn:
                launch = launches.get(conn, m.DATA, item["launch_id"])
                paths = {f["id"]: found[0] for f in launch["files"] if (found := launches.path_of(m.DATA, conn, launch["id"], f["id"]))}
            if not paths:
                continue
            name = f"{item['n']:02d}-{launches.slug_of(launch['title'], 'pieza')}"
            while name in used:
                name += "-2"
            used.add(name)
            with zipfile.ZipFile(launches.package(m.DATA, launch, paths)) as one:
                for entry in one.namelist():
                    out.writestr(f"{name}/{entry}", one.read(entry))
    if not used:
        tmp.unlink()
        raise ValueError("Todavía no hay nada conservado en esta serie")
    tmp.replace(target)
    return target
