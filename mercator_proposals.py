"""Proposals: what an agent changes in a launch, a post or the CRM waits apart until each change is kept or discarded.

``load`` reads the thing as a document and ``apply`` puts one value back through the functions the page uses. The store,
the common tools and the element come from ``hoard_link.fam_proposals``; :func:`get` and :func:`post` answer its routes
on the standard-library server."""

from __future__ import annotations

import re
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import crm
import launches
import publishing
from hoard_link import fam_proposals as fp
from hoard_link.agentkit import AppError

REHEARSE = {"post_upsert", "post_schedule", "post_get", "launch_update", "launch_get", "crm_patch", "crm_get"}
POST = {"title": ("Título", "Title"), "caption": ("Texto", "Text"), "hashtags": ("Etiquetas", "Hashtags"), "scheduled_at": ("Fecha", "Date"),
        "status": ("Estado", "Status"), "notes": ("Notas", "Notes"), "url": ("Dirección", "Address"), "platform": ("Plataforma", "Network"), "media_ref": ("Foto o vídeo", "Picture or clip")}
LAUNCH = {"title": ("Título", "Title"), "description": ("Descripción", "Description"), "tags": ("Etiquetas", "Tags"), "price": ("Precio", "Price"),
          "currency": ("Moneda", "Currency"), "costs": ("Costes", "Costs"), "notes": ("Notas", "Notes"), "url": ("Enlace de venta", "Shop link"), "status": ("Estado", "Status"),
          "title_en": ("Título en inglés", "English title"), "description_en": ("Descripción en inglés", "English description"), "instructions": ("Instrucciones de impresión", "Print instructions"),
          "instructions_en": ("Instrucciones en inglés", "Instructions in English"), "licence": ("Licencia", "Licence"), "files": ("Archivos", "Files")}
CRM = {"name": "Nombre", "segment": "Sector", "title": "Título", "stage": "Etapa", "amount": "Importe", "currency": "Moneda", "probability": "Probabilidad", "next_action": "Próxima acción",
       "due_on": "Fecha", "notes": "Notas", "project": "Proyecto", "owner": "Responsable", "people_ref": "Contacto", "source_ref": "Origen", "company_id": "Empresa", "document_refs": "Documentos"}
_stores: dict[str, fp.Proposals] = {}


def _m():
    import mercator
    return mercator


def _load(kind: str, fields: Any, read: Any) -> Any:
    def load(_ctx: Any, ident: str) -> Any:
        try:
            with _m().reading() as conn:
                row = read(conn, ident)
        except ValueError:
            return None
        return {key: row[key] for key in fields if key in row}
    return load


def _crm_target(ident: str) -> tuple[str, str]:
    kind, _, row = ident.partition("/")
    return kind, row


def _set_post(_ctx: Any, ref: fp.Ref, value: Any) -> None:
    fields = {"post_id": ref.id, ref.parts[0]: value}
    with _m().session() as conn:
        if ref.parts[0] == "status" and value == "scheduled" and not publishing.get_post(conn, ref.id, metrics=False)["scheduled_at"]:
            raise AppError("conflict", "Conserva antes la fecha.")
        publishing.upsert_post(conn, fields)


def _load_launch(_ctx: Any, ident: str) -> Any:
    try:
        with _m().reading() as conn:
            row = launches.get(conn, _m().DATA, ident, deep=False)
    except ValueError:
        return None
    return {**{key: row[key] for key in LAUNCH if key in row}, "files": [{k: f[k] for k in ("id", "role", "name")} for f in row["files"]]}


def _set_launch(_ctx: Any, ref: fp.Ref, value: Any) -> str | None:
    if ref.parts[0] == "files":
        return _set_file(ref, value)
    with _m().session() as conn:
        launches.touch(conn, launches._id(ref.id), **launches.fields_of({ref.parts[0]: value}))
    return None


def _set_file(ref: fp.Ref, value: Any) -> str | None:
    """A photo, a clip or a file that is sold: kept, it is copied into the launch; undone, it goes to its removed files."""
    data = _m().DATA
    with _m().session() as conn:
        if value is fp.MISSING:
            launches.remove_file(conn, data, ref.id, ref.parts[1])
            return None
        if back := launches.put_back(conn, data, ref.id, ref.parts[1]):     # taking it out is undone
            return f"files/{back['id']}"
        name = str(value.get("name") or "")
        file, _ = launches.add_file(conn, data, ref.id, str(store().blob_path(value).resolve()), name=name, role=str(value.get("role") or ""), suffix=Path(name).suffix, file_id=str(value.get("id") or ref.parts[1]))
        return f"files/{file['id']}"


def _set_crm(_ctx: Any, ref: fp.Ref, value: Any) -> None:
    kind, ident = _crm_target(ref.id)
    with _m().session() as conn:
        crm.patch(conn, kind, ident, {ref.parts[0]: value})


def _waits_for(change: Any, waiting: Any) -> list[str]:
    """A post cannot be scheduled before it has its date."""
    if change.get("path") == "status" and change.get("after") == "scheduled":
        return [c["id"] for c in waiting if c.get("path") == "scheduled_at"]
    return []


def _things(name: str, arguments: dict[str, Any], _result: Any) -> list[str]:
    if name.startswith("post") and arguments.get("post_id"):
        return [publishing.post_ref(arguments["post_id"])]
    if name.startswith("launch") and arguments.get("launch_id"):
        return [launches.ref_of(launches._id(arguments["launch_id"]))]
    if name in ("crm_patch", "crm_get") and arguments.get("id"):
        return [f"hoard://mercator/crm/{arguments.get('kind')}/{arguments['id']}"]
    return []


def recorded(tool: dict[str, Any], arguments: Any, headers: Any, body: dict[str, Any], run: Any) -> Any:
    """Run an agent's call and write down what it changed, so that the person can take it back from the Hub."""
    return store().changes.around(tool["name"], arguments if isinstance(arguments, dict) else {}, run, read_only=bool(tool["annotations"].get("readOnlyHint")),
                                  agent=str(headers.get("X-Agent-Id") or body.get("caller") or "")[:80], session=str(headers.get("X-Agent-Session") or "")[:120],
                                  reason=str(body.get("reason") or "")[:300])


def store() -> fp.Proposals:
    """The proposals of the store in use (tests point the app at other folders)."""
    import agent_tools
    mercator = _m()
    key = str(mercator.DATA)
    if key in _stores:
        return _stores[key]
    made = fp.Proposals(mercator.DATA, app="mercator", ctx=mercator.database, sandbox=lambda db: db.tx())
    made.kind("post", load=_load("post", POST, lambda conn, i: publishing.get_post(conn, i, metrics=False)), apply=_set_post, needs=_waits_for,
              title=lambda _c, i: _title("post", i), label=lambda _d, path: POST.get(path, (path,))[0], url=lambda i, _p: f"/publicacion#post-{i}")
    made.kind("launch", load=_load_launch, apply=_set_launch,
              title=lambda _c, i: _title("launch", i), label=lambda _d, path: LAUNCH.get(path.split("/")[0], (path,))[0], url=lambda i, _p: f"/#lanzamiento-{i}")
    made.kind("crm", load=_load("crm", CRM, lambda conn, i: crm.get(conn, *_crm_target(i))), apply=_set_crm, title=lambda _c, i: _title("crm", i),
              label=lambda _d, path: CRM.get(path, path), url=lambda i, _p: f"/?crm={i.replace('/', '-')}#crm")
    made.tools({t["name"]: SimpleNamespace(name=t["name"], description=t["description"], undo=None) for t in agent_tools.TOOLS},
               call=lambda _ctx, name, args: agent_tools.call_tool(name, args, cap=False), rehearse=REHEARSE,
               covers=("posts", "launches", "launch_files", "crm_deals", "crm_companies", "crm_activities"), things=_things)
    _stores[key] = made
    return made


def _title(kind: str, ident: str) -> str:
    with _m().reading() as conn:
        if kind == "post":
            row = publishing.get_post(conn, ident, metrics=False)
            return row["title"] or row["caption"][:80]
        if kind == "launch":
            return launches.get(conn, _m().DATA, ident, deep=False)["title"]
        row = crm.get(conn, *_crm_target(ident))
        return row.get("name") or row.get("title") or ""


def blob(sha: str) -> tuple[Path, str]:
    """A proposed photo, clip or file: where it is and its type, read from its first bytes."""
    path = store().blob_path(sha)
    with path.open("rb") as stream:
        head = stream.read(16)
    kind = "image/jpeg" if head[:3] == b"\xff\xd8\xff" else "image/png" if head[:4] == b"\x89PNG" else "image/webp" if head[8:12] == b"WEBP" else "video/mp4" if head[4:8] == b"ftyp" else "application/octet-stream"
    return path, kind


def close() -> None:
    for made in _stores.values():
        made.close()
    _stores.clear()


def _answer(work: Any) -> tuple[int, dict]:
    try:
        return 200, work()
    except AppError as error:
        return error.status, {"ok": False, **error.to_dict()}


_ONE = re.compile(re.escape(fp.PATH) + r"/([0-9A-Za-z-]{8,40})(?:/(\w+))?$")


def get(path: str, query: dict[str, str]) -> tuple[int, Any, str] | None:
    """``(status, body, content type)`` of a GET route of the contract, or None when the path is not one."""
    if path == fp.SCRIPT_PATH:
        from hoard_link.proposals_element import PROPOSALS_JS
        return 200, PROPOSALS_JS, "text/javascript; charset=utf-8"
    if path == fp.PATH:
        limit = query.get("limit") or "50"
        return *_answer(lambda: store().list(uri=query.get("uri") or "", status=query.get("status") or "", limit=int(limit) if limit.isdigit() else 50, check=bool(query.get("uri")))), ""
    found = _ONE.match(path)
    return (*_answer(lambda: store().get(found[1])), "") if found and not found[2] else None


def post(path: str, body: dict[str, Any]) -> tuple[int, dict] | None:
    if path == fp.PATH:
        return _answer(lambda: store().open(str(body.get("uri") or ""), str(body.get("request") or ""), title=str(body.get("title") or ""),
                                            agent=str(body.get("agent") or ""), session=str(body.get("session") or ""), changes=body.get("changes")))
    found = _ONE.match(path)
    if not found or not found[2]:
        return None
    pid, verb = found[1], found[2]
    work = {"changes": lambda: store().add(pid, body.get("changes") or []), "ready": lambda: store().ready(pid, str(body.get("summary") or "")),
            "decide": lambda: store().decide(pid, keep=body.get("keep"), discard=body.get("discard")), "undo": lambda: store().undo(pid, body.get("changes")),
            "withdraw": lambda: store().withdraw(pid)}.get(verb)
    return _answer(work) if work else None


def call(name: str, arguments: Any, headers: dict[str, str], body: dict[str, Any], write: bool) -> Any:
    """The answer of a common ``proposal_*`` tool or of a call that belongs to a proposal; None to run it as always."""
    arguments = arguments if isinstance(arguments, dict) else {}
    agent = str(headers.get("x-agent-name") or body.get("agent") or body.get("caller") or "")[:80]
    session = str(headers.get("x-agent-session") or body.get("session") or "")[:120]
    made = store()
    if made.has_tool(name):
        return made.call_tool(name, arguments, agent=agent, session=session)
    planned = made.plan(name, arguments, write=write, agent=agent, session=session, mode=str(body.get("mode") or headers.get("x-hoard-mode") or ""),
                        proposal=str(body.get("proposal") or headers.get("x-hoard-proposal") or ""), reason=str(body.get("reason") or "")[:400])
    return planned() if planned else None
