"""Three family pieces on Mercator's standard-library server: «related across the family» for one publication,
«family links» and the routes both need.

The vendored package (``hoard_link.fam_related``, ``hoard_link.fam_open``) installs these routes on FastAPI apps.
Mercator serves with ``http.server``, so :func:`get` and :func:`post_open` answer them for ``mercator.Handler``,
behind its request guard.

Rules of «related» here:

* **Only a scheduled or published item can be asked about**, by its URI (``hoard://mercator/post/<id>``). The question is
  built on the server from the record: its title, cut to :data:`TITLE_CHARS`. The caption, the hashtags, the notes,
  the media reference, the address and every figure stay in the app. Whatever ``title`` or ``text`` the page sends is
  ignored. A publication without a title asks nothing.
* **The CRM is never asked about**: companies, opportunities and their activity are refused
  (``reason: "declined"``), and so is every URI that is not a publication of this app.
* **Related items are read across all scopes** when supported by the shared client. Older clients use the
  ``work`` sphere. The server selects the scope and leaves out Mercator's own items.
"""

from __future__ import annotations

from collections import OrderedDict
from hashlib import sha256
import json
import os
from threading import Lock, Thread
from time import monotonic
from typing import Any, Callable, Optional
from urllib.parse import unquote

from hoard_link import fam_know, fam_open, fam_related
from hoard_link.related_element import RELATED_JS
from hoard_link.uri_links_element import URI_LINKS_JS

APP = "mercator"
SCOPE = {"sphere": "work"}
POST_PREFIX = "hoard://mercator/post/"
CRM_PREFIX = "hoard://mercator/crm/"
TITLE_CHARS = 120
RELATED_TIMEOUT_S = 3.5
RELATED_STATUSES = frozenset({"scheduled", "published"})
SHADOW_LIMIT = 128
_shadow_lock = Lock()
_shadow_seen: OrderedDict[tuple[str, str], float] = OrderedDict()
_shadow_busy = False
_shadow_status = {"checked": 0, "matched": 0, "missing": 0, "errors": 0, "last": "idle"}

RELATED_PATH = fam_related.RELATED_PATH
RELATED_OPEN_PATH = fam_related.RELATED_PATH + fam_related.OPEN_SUFFIX
RELATED_SCRIPT_PATH = fam_related.SCRIPT_PATH
OPEN_PATH = fam_open.OPEN_PATH
DESCRIBE_PATH = fam_open.OPEN_PATH + fam_open.DESCRIBE_SUFFIX
LINKS_SCRIPT_PATH = fam_open.SCRIPT_PATH
GET_PATHS = frozenset({RELATED_PATH, RELATED_OPEN_PATH, RELATED_SCRIPT_PATH, OPEN_PATH, DESCRIBE_PATH, LINKS_SCRIPT_PATH})

JSON_TYPE = "application/json; charset=utf-8"
SCRIPT_TYPE = "text/javascript; charset=utf-8"

ReadPost = Callable[[int], Optional[dict]]


def post_uri(post_id: Any) -> str:
    return f"{POST_PREFIX}{post_id}"


def post_id_of(uri: Any) -> Optional[int]:
    """The publication a URI names, or None (another app, another kind, a malformed id)."""
    text = str(uri or "").strip().split("#", 1)[0]
    if not text.startswith(POST_PREFIX):
        return None
    ident = unquote(text[len(POST_PREFIX):])
    return int(ident) if ident.isascii() and ident.isdigit() and len(ident) <= 12 else None


def question_for(read_post: ReadPost, uri: Any) -> Optional[dict[str, Any]]:
    """``{"uri", "title"}`` for a stored publication (only its title, cut), or None when there is nothing this app
    lets anyone ask about."""
    post_id = post_id_of(uri)
    post = read_post(post_id) if post_id is not None else None
    if not post or post.get("status") not in RELATED_STATUSES:
        return None
    title = " ".join(str(post.get("title") or "").split())[:TITLE_CHARS].rstrip()
    return {"uri": post_uri(post["id"]), "title": title} if title else None


def related_answer(read_post: ReadPost, query: dict[str, str]) -> dict[str, Any]:
    uri = query.get("uri") or ""
    if str(uri).strip().startswith(CRM_PREFIX):
        return fam_related.declined("crm")
    asked = question_for(read_post, uri)
    if asked is None:
        return fam_related.declined("not_a_publication")
    try:
        limit = int(query.get("limit") or fam_related.DEFAULT_LIMIT)
    except ValueError:
        limit = fam_related.DEFAULT_LIMIT
    return fam_related.related(
        uri=asked["uri"], title=asked["title"], text=None, scope=getattr(fam_related, "ALL_SCOPE", SCOPE),
        exclude_app=APP, limit=limit, timeout_s=RELATED_TIMEOUT_S,
    )


def shadow_health() -> dict:
    mode = "shadow" if os.environ.get("MERCATOR_KNOWLEDGE_BACKEND") == "shadow" else "local"
    with _shadow_lock:
        return {"backend": mode, **_shadow_status}


def publish_post_card(post: dict) -> dict:
    if post["status"] not in RELATED_STATUSES:
        raise ValueError("Schedule or publish the post before sharing its card.")
    uri = post_uri(post["id"])
    card = {
        "uri": uri, "kind": "post", "scope": SCOPE,
        "title": post["title"].strip() or f"Publicación · {post['platform_label']}",
        "meta": {key: post[key] for key in ("status", "platform", "scheduled_at", "published_at") if post.get(key)},
    }
    digest = sha256(json.dumps(card, sort_keys=True).encode()).hexdigest()
    answer = fam_know.remember(card, idempotency_key=f"mercator-post-{digest}", timeout_s=8)
    if answer.get("ok"):
        return {"ok": True, "ref": uri}
    return {"ok": False, "queued": bool(answer.get("queued")), "ref": uri, "error": answer.get("error")}


def find_media_sources(query: str) -> dict:
    if not query.strip():
        return {"ok": True, "items": []}
    answer = fam_know.recall(query, scope=SCOPE, limit=24, timeout_s=6)
    if not answer.get("ok"):
        return {"ok": False, "items": [], "error": answer.get("error")}
    hits = (answer.get("result") or {}).get("hits") or []
    return {"ok": True, "items": fam_related.select(hits, exclude=(APP,), scope=fam_related.normalize_scope(SCOPE), limit=8)}


def observe_post(post: dict) -> None:
    """Compare the local read with a central card by URI, without delaying the caller."""
    global _shadow_busy
    if os.environ.get("MERCATOR_KNOWLEDGE_BACKEND") != "shadow" or post.get("status") not in RELATED_STATUSES:
        return
    uri = post_uri(post["id"])
    key = (uri, post["updated_at"])
    with _shadow_lock:
        if _shadow_busy or _shadow_seen.get(key, 0) > monotonic():
            return
        _shadow_busy = True
    thread = Thread(target=_check_post, args=(key,), name="mercator-memory-shadow", daemon=True)
    try:
        thread.start()
    except RuntimeError:
        with _shadow_lock:
            _shadow_busy = False
            _shadow_status["errors"] += 1
            _shadow_status["last"] = "error"


def _check_post(key: tuple[str, str]) -> None:
    global _shadow_busy
    uri = key[0]
    state = "error"
    try:
        answer = fam_know.get(uri, scope=SCOPE, timeout_s=RELATED_TIMEOUT_S)
        result = answer.get("result")
        if answer.get("ok") and isinstance(result, dict):
            if any(isinstance(item, dict) and item.get("uri") == uri for item in result.get("items") or []):
                state = "matched"
            elif uri in (result.get("missing") or []):
                state = "missing"
    except (AttributeError, TypeError, ValueError, OSError):
        pass
    finally:
        with _shadow_lock:
            _shadow_seen[key] = monotonic() + (5 if state == "error" else 600)
            _shadow_seen.move_to_end(key)
            if len(_shadow_seen) > SHADOW_LIMIT:
                _shadow_seen.popitem(last=False)
            _shadow_status["last"] = state
            _shadow_status["checked"] += 1
            _shadow_status["errors" if state == "error" else state] += 1
            _shadow_busy = False


def get(path: str, query: dict[str, str], read_post: ReadPost) -> tuple[int, Any, str]:
    """``(status, body, content type)`` for one of :data:`GET_PATHS`; ``body`` is a dict (JSON) or the script's text."""
    if path == RELATED_SCRIPT_PATH:
        return 200, RELATED_JS, SCRIPT_TYPE
    if path == LINKS_SCRIPT_PATH:
        return 200, URI_LINKS_JS, SCRIPT_TYPE
    if path == RELATED_PATH:
        return 200, related_answer(read_post, query), JSON_TYPE
    if path == RELATED_OPEN_PATH:
        return 200, fam_related.open_target(query.get("uri") or None, query.get("locator") or None), JSON_TYPE
    uri = query.get("uri") or ""
    if fam_open.parse(uri) is None:
        return 400, {"ok": False, "reason": "bad_uri"}, JSON_TYPE
    if path == DESCRIBE_PATH:
        return 200, fam_open.describe(uri), JSON_TYPE
    body = fam_open.open_target(uri, query.get("locator") or None, full=True)
    return (400 if body.get("reason") == "bad_uri" else 200), body, JSON_TYPE


def post_open(payload: Any) -> tuple[int, dict[str, Any]]:
    """``POST /api/family/open {uri, locator?, start?, mode?}``: the hub opens the item in its app's window. Only a
    JSON ``true`` in ``start`` starts a stopped app."""
    if not isinstance(payload, dict):
        return 400, {"ok": False, "reason": "bad_request"}
    start = payload.get("start") is True
    body = fam_open.open_in_app(payload.get("uri"), payload.get("locator"), start=start,
                                mode="browser" if payload.get("mode") == "browser" else "window",
                                timeout_s=fam_open.START_TIMEOUT_S if start else 3.0)
    return int(body.get("status") or 200), body
