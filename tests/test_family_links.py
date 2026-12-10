"""Open by URI, «related across the family» and «family links» in Mercator: the manifest against the Hub's own
resolver, the routes on the standard-library server, the question built from the stored publication (its title and
nothing else), the imposed scope, the refusals and the pages that mount the pieces. The memory is a fake (no hub)."""
import json
import os
import subprocess
import tempfile
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

os.environ["HOARD_EVENTS"] = "0"

import agent_tools
import mercator
import mercator_family
import mercator_links
from hoard_link import fam_open, fam_related
from support import running_server

ROOT = Path(mercator.__file__).resolve().parent
HUB = Path(os.environ.get("HOARD_HUB_DIR") or ROOT.parent / "Hoard Hub")
CRM_ID = "0123456789abcdef0123456789abcdef"
SECRETS = ("zenobia", "quarteroni", "caption-only", "notes-only", "hashtagonly", "example.invalid", "render-77", "ignored")

# (uri, locator, path expected under the app's address)
CASES = [
    ("hoard://mercator/post/41", None, "/publicacion#post-41"),
    ("hoard://mercator/post/41", "metrics", "/publicacion?view=metrics#post-41"),
    ("hoard://mercator/post/41#comparison:1893582000,1893754800", None,
     "/publicacion?view=metrics&compare_from=1893582000&compare_to=1893754800#post-41"),
    ("hoard://mercator/post/41", "finding:sample", "/publicacion?finding=sample#post-41"),
    ("hoard://mercator/sale-batch/imp-20261209091801123456-abcdef", None, "/?batch=imp-20261209091801123456-abcdef#ventas"),
    ("hoard://mercator/website/example-site", None, "/websites?site=example-site"),
    ("hoard://mercator/submission/example-site/submissions/demo-001", None,
     "/websites?site=example-site&source=submissions&receipt=demo-001"),
    ("hoard://mercator/crm/company/" + CRM_ID, None, "/?crm=company-" + CRM_ID + "#crm"),
    ("hoard://mercator/crm/deal/" + CRM_ID, None, "/?crm=deal-" + CRM_ID + "#crm"),
]
NOT_LINKED = ["hoard://mercator/product/abc", "hoard://mercator/crm/activity/7", "hoard://mercator/sale/9"]

RESOLVER = r"""
import json, sys
sys.path.insert(0, sys.argv[1])
from hoard_link.hub.open_uri import declared_patterns, resolve
data = json.loads(sys.stdin.read())
family = data["manifest"].get("x-family") or {}
patterns, errors = declared_patterns(family)
apps = [{"id": data["manifest"]["id"], "name": data["manifest"]["name"], "url": "http://app.test", "state": "running",
         "launchable": True, "family": family}]
print(json.dumps({"patterns": len(patterns), "errors": errors,
                  "results": [resolve(c[0], c[1], apps) for c in data["cases"]]}))
"""


def manifest() -> dict:
    return json.loads((ROOT / "faustus-plugin.json").read_text(encoding="utf-8"))


def hub_resolve(folder: str, cases: list) -> dict:
    python = next((HUB / rel for rel in (".venv/Scripts/python.exe", ".venv/bin/python", "venv/Scripts/python.exe",
                                         "venv/bin/python") if (HUB / rel).is_file()), None)
    if python is None or not (HUB / "hoard_link" / "hub" / "open_uri.py").is_file():
        raise unittest.SkipTest("the Hub repository (with its venv) is not next to this one; set HOARD_HUB_DIR")
    script = Path(folder) / "resolve_with_hub.py"
    script.write_text(RESOLVER, encoding="utf-8")
    out = subprocess.run([str(python), str(script), str(HUB)], input=json.dumps({"manifest": manifest(), "cases": cases}),
                         capture_output=True, text=True, timeout=120, cwd=folder)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def hit(uri, title, scope=None):
    return {"uri": uri, "title": title, "kind": uri.split("/")[3], "by_app": uri.split("/")[2], "snippet": "An invented passage",
            "scope": scope or {"sphere": "work", "project": None, "world": None}, "score": 0.5, "source": {}}


class OpenByUriTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)

    def test_patterns_are_valid_for_the_hub(self):
        declared = manifest()["x-family"]["open"]
        answer = hub_resolve(self.temp.name, [])
        self.assertEqual((answer["errors"], answer["patterns"], len(declared)), ([], len(CASES), len(CASES)))

    def test_each_uri_opens_the_exact_page(self):
        answer = hub_resolve(self.temp.name, [[u, loc] for u, loc, _ in CASES] + [[u, None] for u in NOT_LINKED])
        results = answer["results"]
        for (uri, _, path), res in zip(CASES, results):
            self.assertTrue(res["ok"] and res["exact"], (uri, res))
            self.assertEqual(res["url"], "http://app.test" + path)
        for uri, res in zip(NOT_LINKED, results[len(CASES):]):
            self.assertIs(res["exact"], False, uri)
            self.assertEqual(res["url"], "http://app.test/")

    def test_the_pages_read_those_addresses(self):
        publication = (ROOT / "static" / "publicacion.js").read_text(encoding="utf-8")
        self.assertIn(r"location.hash.match(/^#post-(\d{1,12})$/)", publication)
        crm = (ROOT / "static" / "crm.js").read_text(encoding="utf-8")
        self.assertIn(r".get('crm')?.match(/^(company|deal)-([a-f0-9]{32})$/)", crm)
        self.assertIn("edit(linked[1], linked[2], null, true)", crm)
        self.assertIn('<section id="crm"', (ROOT / "static" / "index.html").read_text(encoding="utf-8"))


class Base(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.data = Path(self.temp.name)
        for target, name, value in ((mercator, "DATA", self.data), (mercator, "DB", self.data / "mercator.sqlite3"),
                                    (mercator_family, "emit", lambda *a, **k: True),
                                    (mercator_family, "link_ref", lambda *a, **k: None)):
            patcher = patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        patcher = patch.dict(os.environ, {"HOARD_HUB_URL": "http://127.0.0.1:9"})      # no hub in tests
        patcher.start()
        self.addCleanup(patcher.stop)
        mercator_family.configure(self.data)
        mercator.database()
        self.addCleanup(mercator.close_databases)
        self.calls = []
        hits = [hit("hoard://vulcan/model/m1", "Invented dragon model"),
                hit("hoard://mercator/post/999", "Another publication of this app"),
                hit("hoard://links/link/l1", "Personal reading", scope={"sphere": "personal"}),
                hit("hoard://atlas/project/p1", "A project of its own", scope={"sphere": "work", "project": "atlas:p1"})]

        def recall(query, scope=None, **kw):
            self.calls.append({"query": query, "scope": scope, **kw})
            return {"ok": True, "result": {"hits": hits}}

        for target, name, value in ((fam_related._know, "recall", recall),
                                    (fam_related, "_apps", lambda timeout: {"vulcan": {"name": "Vulcan's Hoard", "url": "http://127.0.0.1:9"}})):
            patcher = patch.object(target, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        fam_related.forget()
        fam_open.forget()
        self.addCleanup(fam_related.forget)
        self.addCleanup(fam_open.forget)

    def new_post(self, **fields) -> dict:
        base = {"platform": "cults3d", "status": "published", "title": "Articulated dragon launch", "caption": "caption-only Zenobia Quarteroni",
                "hashtags": ["hashtagonly"], "notes": "notes-only", "url": "https://example.invalid/item",
                "media_ref": "hoard://lumiere/render/render-77"}
        base.update(fields)
        return agent_tools.call_tool("post_upsert", base, cap=False)["post"]

    def http(self, method, path, body=None, headers=None):
        with running_server() as port:
            conn = HTTPConnection("127.0.0.1", port, timeout=20)
            raw = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode("utf-8"))
            conn.request(method, path, body=raw, headers={"Content-Type": "application/json", **(headers or {})})
            response = conn.getresponse()
            data = response.read()
            conn.close()
            return response.status, data, dict(response.getheaders())

    def get_json(self, path):
        status, raw, headers = self.http("GET", path)
        return status, json.loads(raw), headers


class RelatedTests(Base):
    def test_the_question_is_the_stored_title_and_nothing_else(self):
        post = self.new_post()
        status, body, headers = self.get_json(
            f"/api/family/related?uri=hoard://mercator/post/{post['id']}&title=Page+title+ignored&text=Zenobia+Quarteroni+ignored&scope=personal")
        self.assertEqual((status, body["ok"], headers["Cache-Control"]), (200, True, "no-store"))
        [call] = self.calls
        self.assertEqual(call["query"], "Articulated dragon launch")
        for secret in SECRETS:
            self.assertNotIn(secret, json.dumps(call, ensure_ascii=False).lower())
        self.assertLessEqual(len(call["query"]), fam_related.MAX_QUERY_CHARS)

    def test_the_server_selects_the_scope_and_leaves_out_its_own_items(self):
        post = self.new_post()
        _, body, _ = self.get_json(f"/api/family/related?uri=hoard://mercator/post/{post['id']}&scope=personal")
        [call] = self.calls
        expected = ["hoard://vulcan/model/m1"]
        if hasattr(fam_related, "ALL_SCOPE"):
            self.assertEqual(call["options"]["scope_mode"], "all")
            self.assertIsNone(call["scope"])
            expected += ["hoard://links/link/l1", "hoard://atlas/project/p1"]
            self.assertEqual(body["items"][-1]["scope"]["project"], "atlas:p1")
        else:
            self.assertEqual(call["scope"], {"sphere": "work"})
        self.assertEqual([item["uri"] for item in body["items"]], expected)
        self.assertEqual(body["apps"][0]["name"], "Vulcan's Hoard")
        self.assertFalse(body["apps"][0].get("icon"))

    def test_media_sources_returns_openable_items_from_other_apps(self):
        examples = {"hits": [hit("hoard://asset-app/file/sample", "Example asset"),
                            hit("hoard://mercator/post/30", "Own post")]}
        with patch.object(mercator_links.fam_know, "recall", return_value={"ok": True, "result": examples}) as recall:
            answer = agent_tools.call_tool("post_media_sources", {"q": "Example asset"})
        self.assertEqual([item["uri"] for item in answer["items"]], ["hoard://asset-app/file/sample"])
        self.assertEqual(recall.call_args.kwargs["scope"], {"sphere": "work"})

    def test_a_long_title_is_cut(self):
        post = self.new_post(platform="other", title="T" * 290)
        self.get_json(f"/api/family/related?uri=hoard://mercator/post/{post['id']}")
        self.assertEqual(self.calls[0]["query"], "T" * mercator_links.TITLE_CHARS)

    def test_a_publication_without_a_title_asks_nothing(self):
        post = self.new_post(title="")
        _, body, _ = self.get_json(f"/api/family/related?uri=hoard://mercator/post/{post['id']}&title=Typed+in+the+page&text=caption-only")
        self.assertEqual((body["reason"], body["items"], self.calls), ("declined", [], []))

    def test_the_crm_and_everything_that_is_not_a_stored_publication_is_refused(self):
        self.new_post()
        for uri, detail in (("hoard://mercator/crm/deal/" + CRM_ID, "crm"), ("hoard://mercator/crm/company/" + CRM_ID, "crm"),
                            ("hoard://mercator/post/987654", "not_a_publication"), ("hoard://mercator/post/1%20OR%201", "not_a_publication"),
                            ("hoard://kafka/document/d1", "not_a_publication"), ("", "not_a_publication")):
            status, body, _ = self.get_json(f"/api/family/related?uri={uri}&title=Invented+client+name&text=Zenobia")
            self.assertEqual((status, body["ok"], body["reason"], body["detail"], body["items"]), (200, False, "declined", detail, []), uri)
        self.assertEqual(self.calls, [])

    def test_drafts_and_archived_posts_do_not_query_memory(self):
        for state in ("idea", "draft", "archived"):
            post = self.new_post(status=state)
            _, body, _ = self.get_json(f"/api/family/related?uri={post['ref']}&title=Forged+Title")
            self.assertEqual(body["reason"], "declined")
        self.assertEqual(self.calls, [])

    def test_reading_fetches_the_exact_post_and_distinguishes_missing(self):
        post = self.new_post()
        status, body, _ = self.get_json(f"/api/posts/{post['id']}?view=reading")
        self.assertEqual(status, 200)
        self.assertEqual(body["post"]["ref"], post["ref"])
        self.assertNotIn("metrics", body["post"])
        status, body, _ = self.get_json("/api/posts/999999?view=reading")
        self.assertEqual((status, body["code"]), (404, "not_found"))

    def test_a_memory_that_is_down_is_a_quiet_answer(self):
        post = self.new_post()
        with patch.object(fam_related._know, "recall", lambda *a, **k: {"ok": False, "kind": "hub_down"}):
            fam_related.forget()
            status, body, _ = self.get_json(f"/api/family/related?uri=hoard://mercator/post/{post['id']}")
        self.assertEqual((status, body["ok"], body["reason"], body["items"]), (200, False, "memory_unavailable", []))


class RouteTests(Base):
    def test_the_scripts_are_served(self):
        for path, marker in (("/api/family/related.js", b"customElements.define"), ("/api/family/uri-links.js", b"hoard-links")):
            status, raw, headers = self.http("GET", path)
            self.assertEqual(status, 200)
            self.assertIn("javascript", headers["Content-Type"])
            self.assertIn(marker, raw)

    def test_a_malformed_uri_is_refused_before_asking_anyone(self):
        for path in ("/api/family/open?uri=not+a+uri", "/api/family/open/describe?uri=nope", "/api/family/open"):
            status, body, headers = self.get_json(path)
            self.assertEqual((status, body, headers["Cache-Control"]), (400, {"ok": False, "reason": "bad_uri"}, "no-store"))

    def test_describe_answers_without_the_memory(self):
        with patch.object(fam_open, "_ask_memory", lambda uri, timeout_s: ("memory_unavailable", None)):
            status, body, _ = self.get_json("/api/family/open/describe?uri=hoard://lumiere/render/r1")
        self.assertEqual((status, body["app"], body["kind"], body["known"]), (200, "lumiere", "render", False))

    def test_resolving_and_opening_relay_to_the_hub(self):
        seen = []

        def target(uri, locator=None, **kw):
            seen.append(("target", uri, locator, kw.get("full", False)))
            return {"ok": True, "url": "http://127.0.0.1:9/x", "app": "lumiere", "state": "running", "exact": True, "via": "hub"}

        def opened(uri, locator=None, **kw):
            seen.append(("open", uri, locator, kw["start"], kw["mode"]))
            return {"ok": False, "status": 409, "code": "not_running"}

        with patch.object(fam_open, "open_target", target), patch.object(fam_open, "open_in_app", opened):
            status, body, _ = self.get_json("/api/family/open?uri=hoard://lumiere/render/r1&locator=t:3")
            self.assertEqual((status, body["url"]), (200, "http://127.0.0.1:9/x"))
            status, raw, _ = self.http("POST", "/api/family/open", {"uri": "hoard://lumiere/render/r1", "start": "true"})
            self.assertEqual((status, json.loads(raw)["code"]), (409, "not_running"))
            self.http("POST", "/api/family/open", {"uri": "hoard://lumiere/render/r1", "start": True, "mode": "browser"})
            status, raw, _ = self.http("POST", "/api/family/open", b"[1]")
            self.assertEqual((status, json.loads(raw)), (400, {"ok": False, "reason": "bad_request"}))
        self.assertEqual(seen[0], ("target", "hoard://lumiere/render/r1", "t:3", True))
        self.assertEqual(seen[-2:], [("open", "hoard://lumiere/render/r1", None, False, "window"),
                                     ("open", "hoard://lumiere/render/r1", None, True, "browser")])

    def test_another_host_or_site_is_refused(self):
        for path in ("/api/family/related?uri=hoard://mercator/post/1", "/api/family/open?uri=hoard://lumiere/render/r1"):
            self.assertEqual(self.http("GET", path, headers={"Host": "evil.example"})[0], 403)
        # This response is decided from the headers, before reading a body.
        self.assertEqual(self.http("POST", "/api/family/open", headers={"Sec-Fetch-Site": "cross-site"})[0], 403)
        self.assertEqual(self.calls, [])


class PageTests(unittest.TestCase):
    def test_the_publication_page_mounts_related_and_links(self):
        page = (ROOT / "static" / "publicacion.html").read_text(encoding="utf-8")
        script = (ROOT / "static" / "publicacion.js").read_text(encoding="utf-8")
        for needle in ('src="/api/family/related.js"', 'src="/api/family/uri-links.js"', '<hoard-related id="post-related"'):
            self.assertIn(needle, page)
        self.assertIn("hoard://mercator/post/", script)
        self.assertIn("family.enhance(text)", script)
        for text in (page, script):                     # the page never hands the form's text or a title to the element
            self.assertNotIn("text-from", text)
            self.assertNotIn("item-title", text)

    def test_the_crm_links_its_references_and_mounts_no_related(self):
        page = (ROOT / "static" / "index.html").read_text(encoding="utf-8")
        script = (ROOT / "static" / "crm.js").read_text(encoding="utf-8")
        self.assertIn('src="/api/family/uri-links.js"', page)
        self.assertIn("family?.enhance(history", script)
        for text in (page, script):
            self.assertNotIn("hoard-related", text)
            self.assertNotIn("related.js", text)


if __name__ == "__main__":
    unittest.main()
