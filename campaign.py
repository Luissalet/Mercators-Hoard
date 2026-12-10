"""Creative revisions and durable family deliveries for publishing."""

import base64
import csv
import hashlib
import io
import json
from bisect import bisect_right
from datetime import datetime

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
DATASET_OPERATION = "dataset_from_revision"
DATASET_COLUMNS = [
    {"name": "reading_id", "type": "integer"},
    {"name": "observed_at", "type": "timestamp"},
    {"name": "source", "type": "text"},
    *({"name": name, "type": "integer", "unit": "count"} for name in publishing.METRIC_FIELDS),
    {"name": "revenue", "type": "text"},
    {"name": "currency", "type": "text"},
    {"name": "creative_uri", "type": "text"},
    {"name": "creative_revision", "type": "text"},
    {"name": "creative_locator", "type": "text"},
]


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
            "revisions": revisions_for(conn, post), "findings": findings_for(conn, post["id"]),
            "datasets": datasets_for(conn, post["id"])}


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
    start = int(datetime.fromisoformat(result["from_ts"]).timestamp())
    end = int(datetime.fromisoformat(result["to_ts"]).timestamp())
    return {**result, "comparison_uri": f"{result['ref']}#comparison:{start},{end}",
            "before_creative": revision_at(revisions, result["before_snapshot"]),
            "after_creative": revision_at(revisions, result["after_snapshot"])}


def datasets_for(conn, post_id):
    rows = conn.execute("""SELECT response FROM campaign_deliveries
        WHERE post_id=? AND operation=? ORDER BY rowid DESC""", (post_id, DATASET_OPERATION))
    return [json.loads(row["response"]) for row in rows]


def saved_dataset(conn, post_id, request_id):
    row = conn.execute("""SELECT fingerprint, context, response FROM campaign_deliveries
        WHERE post_id=? AND request_id=? AND operation=?""", (post_id, request_id, DATASET_OPERATION)).fetchone()
    if row is None:
        return None
    return {"id": post_id, "digest": row["fingerprint"], "envelope": json.loads(row["context"]),
            "previous": json.loads(row["response"])}


def project_choices(call):
    reply = call("atlas", "atlas_projects", {}, timeout=8)
    if not reply.get("ok"):
        return {"ok": False, "projects": []}
    projects = (reply.get("result") or {}).get("projects") or []
    return {"ok": True, "projects": [
        {"name": project["name"], "ref": {"uri": f"hoard://atlas/project/{project['id']}",
                                         "revision": str(project["updated"])},
         "scope": {"sphere": project["sphere"], "project": str(project["id"])}}
        for project in projects
    ]}


def prepare_dataset(conn, args):
    post = publishing.get_post(conn, args["post_id"])
    context = details(conn, post["id"])["source"] or {}
    project = args.get("project") or context.get("project") or {}
    address = fam_open.parse(project.get("uri"))
    if not address or (address["app"], address["kind"]) != ("atlas", "project"):
        return failure(args.get("request_id"), "missing_project")
    if not post["metrics"]:
        return failure(args.get("request_id"), "no_readings")

    readings = post["metrics"]
    selection = args.get("readings")
    if selection:
        positions = {row["id"]: index for index, row in enumerate(readings)}
        first = positions.get(selection["first_id"])
        last = positions.get(selection["last_id"])
        if first is None or last is None or first > last:
            return failure(args.get("request_id"), "missing_readings")
        readings = readings[first:last + 1]

    revisions = revisions_for(conn, post)
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow([column["name"] for column in DATASET_COLUMNS])
    for row in readings:
        creative = (revision_at(revisions, row) or {}).get("creative") or {}
        writer.writerow([row["id"], row["ts"], row["source"], *(row[name] for name in publishing.METRIC_FIELDS),
                         row["revenue"], row["currency"], creative.get("uri"),
                         creative.get("revision"), creative.get("locator")])
    content = output.getvalue().encode()
    origin = post_address(post, locator="metrics")
    scope = args.get("scope") or context.get("scope") or {"sphere": "work", "project": address["id"]}
    flow_id = args.get("flow_id") or context.get("flow_id") or f"mercator-post-{post['id']}"
    signature = {"origin": origin, "scope": scope, "project": project, "flow_id": flow_id,
                 "sha256": hashlib.sha256(content).hexdigest()}
    if selection:
        signature["readings"] = selection
    digest = fingerprint(signature)
    request_id = args.get("request_id") or "mercator-dataset-" + digest
    coverage = {"from": readings[0]["ts"], "to": readings[-1]["ts"], "row_count": len(readings),
                "selected": bool(selection)}
    return {"id": post["id"], "project_id": address["id"], "content": content, "digest": digest, "coverage": coverage,
            "envelope": {"v": 1, "request_id": request_id, "flow_id": flow_id, "origin": origin,
                         "scope": scope, "project": project},
            "previous": replay(conn, DATASET_OPERATION, request_id, digest)}


def upload_table(call, prepared):
    content = prepared["content"]
    sha256 = hashlib.sha256(content).hexdigest()
    stable_id = hashlib.sha256(prepared["envelope"]["request_id"].encode()).hexdigest()
    chunk_size = 192 * 1024
    for offset in range(0, len(content), chunk_size):
        response = call("atlas", "atlas_file_upload",
                        {"project_id": prepared["project_id"], "upload_id": "mercator-" + stable_id,
                         "name": f"campaign-{prepared['id']}-{sha256[:10]}.csv",
                         "size": len(content), "offset": offset,
                         "data": base64.b64encode(content[offset:offset + chunk_size]).decode("ascii")}, timeout=15)
        if not response.get("ok"):
            return None
        file = (response.get("result") or {}).get("file")
        if file:
            if file.get("revision") != "sha256:" + sha256 or file.get("size") != len(content):
                return None
            return {"file": {"uri": file["uri"], "revision": file["revision"]}, "mime": "text/csv",
                    "sha256": sha256, "size_bytes": len(content)}
    return None


def dataset_reply(reply):
    if not reply.get("ok"):
        return {}
    result = reply.get("result") or {}
    if result.get("status") == "done" and not (result.get("result") or {}).get("uri"):
        return {}
    return result


def deliver_dataset(call, envelope, table):
    reply = call("nightingale", DATASET_OPERATION,
                 {**envelope, "payload": {"table": table, "columns": DATASET_COLUMNS, "row_key": "reading_id"}},
                 timeout=25)
    result = dataset_reply(reply)
    if result.get("status") in {"done", "pending", "failed"}:
        return result
    return {"status": "pending", "code": "analysis_unavailable"}


def check_dataset(call, prepared):
    previous = prepared["previous"]
    request_id = previous["request_id"]
    answer = call("nightingale", "family_delivery_get", {"request_id": request_id}, timeout=12)
    result = dataset_reply(answer)
    if result.get("status") == "missing":
        result = deliver_dataset(call, prepared["envelope"], previous["table"])
    if result.get("status") not in {"done", "pending", "failed"}:
        return failure(request_id, "analysis_unavailable", True)
    return {**result, **{key: previous[key] for key in ("table", "coverage") if key in previous},
            "request_id": request_id}


def receive_dataset(call, prepared):
    if prepared["previous"]:
        return check_dataset(call, prepared)
    envelope = prepared["envelope"]
    table = upload_table(call, prepared)
    if table is None:
        return failure(envelope["request_id"], "file_unavailable", True)
    return {**deliver_dataset(call, envelope, table), "request_id": envelope["request_id"],
            "table": table, "coverage": prepared["coverage"]}


def save_dataset_receipt(conn, prepared, response):
    if response["status"] not in {"done", "pending"}:
        return response
    envelope, digest = prepared["envelope"], prepared["digest"]
    request_id = envelope["request_id"]
    existing = replay(conn, DATASET_OPERATION, request_id, digest)
    if existing is None:
        return remember(conn, DATASET_OPERATION, prepared["id"], digest, envelope, response)
    if existing["status"] == "pending" and response["status"] == "done":
        conn.execute("UPDATE campaign_deliveries SET response=? WHERE request_id=?", (json_text(response), request_id))
        return response
    return existing
