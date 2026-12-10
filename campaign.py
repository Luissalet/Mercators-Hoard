"""Creative revisions and durable family deliveries for publishing."""

import hashlib
import json
from bisect import bisect_right

import publishing
from hoard_link import fam_open

SCHEMA = """
CREATE TABLE campaign_revisions (
    id INTEGER PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    effective_at TEXT,
    creative TEXT NOT NULL,
    asset TEXT
);
CREATE INDEX campaign_revisions_post ON campaign_revisions(post_id, effective_at, id);

CREATE TABLE campaign_deliveries (
    request_id TEXT PRIMARY KEY,
    post_id INTEGER NOT NULL,
    operation TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    context TEXT NOT NULL,
    response TEXT NOT NULL
);
CREATE INDEX campaign_deliveries_post ON campaign_deliveries(post_id, operation);
"""

REF_SCHEMA = {
    "type": "object",
    "properties": {"uri": {"type": "string"}, "locator": {"type": "string"}, "revision": {"type": "string"}},
    "required": ["uri", "revision"],
}
ASSET_SCHEMA = {
    "type": "object",
    "properties": {"file": REF_SCHEMA, "mime": {"type": "string"}, "sha256": {"type": "string"},
                   "size_bytes": {"type": "integer"}},
    "required": ["file", "mime", "sha256", "size_bytes"],
}
CONTEXT_KEYS = ("v", "request_id", "flow_id", "origin", "scope", "project")
CONTEXT_SCHEMA = {
    "v": {"type": "integer", "const": 1},
    "request_id": {"type": "string"}, "flow_id": {"type": "string"},
    "origin": REF_SCHEMA, "scope": {"type": "object"}, "project": REF_SCHEMA,
}


def json_text(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def fingerprint(value):
    return hashlib.sha256(json_text(value).encode()).hexdigest()


def failure(request_id, code, retryable=False):
    return {"status": "failed", "request_id": request_id, "code": code, "retryable": retryable}


def receipt(conn, request_id):
    row = conn.execute("SELECT response FROM campaign_deliveries WHERE request_id=?", (request_id,)).fetchone()
    return json.loads(row["response"]) if row else {"status": "missing", "request_id": request_id}


def replay(conn, operation, request_id, digest):
    row = conn.execute("SELECT operation, fingerprint, response FROM campaign_deliveries WHERE request_id=?",
                       (request_id,)).fetchone()
    if row is None:
        return None
    if (row["operation"], row["fingerprint"]) != (operation, digest):
        return failure(request_id, "request_mismatch")
    return json.loads(row["response"])


def remember(conn, operation, post_id, digest, context, response):
    conn.execute("INSERT INTO campaign_deliveries VALUES (?, ?, ?, ?, ?, ?)",
                 (response["request_id"], post_id, operation, digest, json_text(context), json_text(response)))
    return response


def post_address(post, **extra):
    return {"uri": post["ref"], "revision": post["updated_at"], **extra}


def add_revision(conn, post_id, creative, effective_at=None, asset=None):
    encoded = json_text(creative)
    if not conn.execute("""SELECT 1 FROM campaign_revisions
        WHERE post_id=? AND effective_at IS ? AND creative=? AND asset IS ?""",
        (post_id, effective_at, encoded, json_text(asset) if asset else None)).fetchone():
        conn.execute("INSERT INTO campaign_revisions(post_id, effective_at, creative, asset) VALUES (?, ?, ?, ?)",
                     (post_id, effective_at, encoded, json_text(asset) if asset else None))


def create_draft(conn, args):
    operation = "campaign_draft_from_asset"
    request_id = args["request_id"]
    digest = fingerprint(args)
    previous = replay(conn, operation, request_id, digest)
    if previous is not None:
        return previous, None

    payload = args["payload"]
    asset, creative = payload["asset"], payload["creative"]
    if not fam_open.parse(creative["uri"]) or not fam_open.parse(asset["file"]["uri"]):
        return failure(request_id, "missing_source_address"), None
    channel = payload["channel"]
    platform = channel if channel in publishing.PLATFORMS else "other"
    caption = payload["caption"]
    title = payload.get("title") or next(iter(caption.strip().splitlines()), "")[:120]
    post, _, _ = publishing.upsert_post(conn, {"platform": platform, "status": "draft", "title": title,
                                               "caption": caption, "media_ref": asset["file"]["uri"]})
    add_revision(conn, post["id"], creative, asset=asset)
    ref = post_address(post)
    context = {key: args[key] for key in CONTEXT_KEYS}
    response = {"status": "done", "request_id": request_id, "result": ref, "outputs": [ref],
                "details": {"creative": creative, "channel": channel}}
    return remember(conn, operation, post["id"], digest, context, response), post


def details(conn, post_id):
    post = publishing.get_post(conn, post_id, metrics=False)
    source = conn.execute("""SELECT context FROM campaign_deliveries
        WHERE post_id=? AND operation='campaign_draft_from_asset' ORDER BY rowid LIMIT 1""", (post["id"],)).fetchone()
    return {"post": post_address(post), "source": json.loads(source["context"]) if source else None,
            "revisions": revisions_for(conn, post), "findings": findings_for(conn, post["id"])}


def findings_for(conn, post_id):
    rows = conn.execute("""SELECT response FROM campaign_deliveries
        WHERE post_id=? AND operation='attach_finding' ORDER BY rowid DESC""", (post_id,))
    return [json.loads(row["response"])["details"] for row in rows]


def attach_finding(conn, args):
    operation = "attach_finding"
    request_id = args["request_id"]
    digest = fingerprint(args)
    previous = replay(conn, operation, request_id, digest)
    if previous is not None:
        return previous

    payload = args["payload"]
    target = fam_open.parse(payload["target"]["uri"])
    if target is None or (target["app"], target["kind"]) != ("mercator", "post"):
        return failure(request_id, "missing_publication")
    try:
        post = publishing.get_post(conn, target["id"], metrics=False)
    except ValueError:
        return failure(request_id, "missing_publication")
    attach_id = fingerprint(request_id)[:24]
    ref = post_address(post, locator="finding:" + attach_id)
    details = {**payload, "id": attach_id, "origin": args["origin"]}
    context = {key: args[key] for key in CONTEXT_KEYS}
    response = {"status": "done", "request_id": request_id, "result": ref, "outputs": [ref], "details": details}
    return remember(conn, operation, post["id"], digest, context, response)


def revisions_for(conn, post):
    rows = conn.execute("SELECT * FROM campaign_revisions WHERE post_id=? ORDER BY id", (post["id"],))
    initial = publishing.norm_ts(post["published_at"] or post["created_at"])
    revisions = [{"effective_at": row["effective_at"] or initial, "creative": json.loads(row["creative"]),
                  "asset": json.loads(row["asset"]) if row["asset"] else None} for row in rows]
    return sorted(revisions, key=lambda row: row["effective_at"])


def revision_at(revisions, snapshot):
    if not snapshot:
        return None
    index = bisect_right(revisions, snapshot["ts"], key=lambda row: row["effective_at"])
    return revisions[index - 1] if index else None


def save_revision(conn, args):
    post = publishing.get_post(conn, args["post_id"], metrics=False)
    creative = args["creative"]
    if not fam_open.parse(creative["uri"]) or not creative["revision"].strip() or not args["effective_at"]:
        raise ValueError("Indica la dirección, la revisión y su fecha de inicio.")
    add_revision(conn, post["id"], creative, publishing.norm_ts(args["effective_at"]), args.get("asset"))
    return {"ok": True, **details(conn, post["id"])}


def compare(conn, args):
    result = publishing.compare_metrics(conn, args["post_id"], args["from_ts"], args["to_ts"])
    post = conn.execute("SELECT id, created_at, published_at FROM posts WHERE id=?", (result["post_id"],)).fetchone()
    revisions = revisions_for(conn, post)
    return {**result, "before_creative": revision_at(revisions, result["before_snapshot"]),
            "after_creative": revision_at(revisions, result["after_snapshot"])}
