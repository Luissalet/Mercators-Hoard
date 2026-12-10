import base64
import csv
import hashlib
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import agent_tools
import mercator


class CampaignTests(unittest.TestCase):
    def setUp(self):
        staging = tempfile.TemporaryDirectory()
        self.addCleanup(staging.cleanup)
        data = Path(staging.name)
        settings = patch.multiple(mercator, DATA=data, DB=data / "campaign.sqlite3")
        settings.start()
        self.addCleanup(settings.stop)
        self.addCleanup(mercator.close_databases)
        for action in ("emit", "link_ref"):
            mock = patch.object(agent_tools.mercator_family, action)
            mock.start()
            self.addCleanup(mock.stop)

    @staticmethod
    def request():
        creative = {"uri": "hoard://creative/deck/demo", "revision": "r3", "locator": "slide:4"}
        file = {"uri": "hoard://atlas/file/sample", "revision": "sha256:" + "a" * 64}
        return {
            "v": 1, "request_id": "draft-example", "flow_id": "campaign-example",
            "origin": creative, "scope": {"sphere": "work"},
            "project": {"uri": "hoard://atlas/project/example", "revision": "r1"},
            "payload": {"creative": creative, "channel": "youtube", "caption": "Synthetic caption",
                        "asset": {"file": file, "mime": "video/mp4", "sha256": "a" * 64, "size_bytes": 64}},
        }

    def test_asset_receipt_reuses_the_committed_draft_with_its_source(self):
        args = self.request()
        call = agent_tools.call_tool
        response = call("campaign_draft_from_asset", args)
        mercator.close_databases()
        self.assertEqual(response, call("campaign_draft_from_asset", args))
        self.assertEqual(response, call("family_delivery_get", {"request_id": args["request_id"]}))
        post_id = int(response["result"]["uri"].rsplit("/", 1)[-1])
        post = call("post_get", {"post_id": post_id})["post"]
        details = call("post_campaign_get", {"post_id": post_id})
        self.assertEqual((post["status"], post["caption"]), ("draft", "Synthetic caption"))
        self.assertEqual(details["revisions"][0]["creative"], args["payload"]["creative"])
        self.assertEqual(details["revisions"][0]["asset"], args["payload"]["asset"])
        self.assertEqual(call("posts_list", {})["total"], 1)

    def test_comparison_resolves_the_revision_at_each_observed_time(self):
        call = agent_tools.call_tool
        post = call("post_upsert", {"platform": "youtube", "title": "Synthetic campaign"})["post"]
        asset = self.request()["payload"]["creative"]
        for day, revision, views in (("2026-01-03", "r1", 3), ("2026-01-07", "r2", 9)):
            start = day + "T10:00:00+00:00"
            call("post_campaign_revision_save", {"post_id": post["id"], "effective_at": start,
                                                 "creative": {**asset, "revision": revision}})
            call("post_metrics_add", {"post_id": post["id"], "ts": day + "T11:00:00+00:00", "views": views})
        compared = call("post_metrics_compare", {"post_id": post["id"], "from_ts": "2026-01-04T10:00:00+00:00",
                                                "to_ts": "2026-01-08T10:00:00+00:00"})
        self.assertEqual((compared["before_creative"]["creative"]["revision"], compared["after_creative"]["creative"]["revision"]),
                         ("r1", "r2"))
        self.assertEqual(compared["metrics"]["views"]["delta"], 6)

    def test_findings_keep_the_return_address_period_and_row_revision(self):
        call = agent_tools.call_tool
        args = self.request()
        post = call("campaign_draft_from_asset", args)["result"]
        rows = {"uri": "hoard://analysis/dataset/demo", "revision": "r17", "locator": "rows:1-4"}
        figure = args["payload"]["asset"]
        args.update(request_id="finding-example", payload={
            "target": post, "chart": {"uri": "hoard://analysis/chart/demo", "revision": "r2"},
            "figure": figure, "rows": rows, "period": {"from": "2026-01-03T00:00:00+00:00", "until": "2026-01-08T00:00:00+00:00"},
        })
        result = call("attach_finding", args)
        self.assertEqual(call("attach_finding", args), result)
        self.assertEqual(result["details"]["rows"], rows)
        self.assertEqual(result["result"]["locator"], "finding:" + result["details"]["id"])
        details = call("post_campaign_get", {"post_id": int(post["uri"].rsplit("/", 1)[-1])})
        self.assertEqual(details["findings"], [result["details"]])

    def test_dataset_keeps_the_table_revision_and_recovers_the_confirmed_result(self):
        call = agent_tools.call_tool
        args = self.request()
        post = call("campaign_draft_from_asset", args)["result"]
        post_id = int(post["uri"].rsplit("/", 1)[-1])
        call("post_metrics_add", {"post_id": post_id, "ts": "2030-01-03T11:00:00+00:00", "views": 9})
        uri = "hoard://nightingale/dataset/example"
        exchanges = []

        def service(app, tool, payload, **_):
            exchanges.append((app, tool, payload))
            if tool == "atlas_file_upload":
                content = base64.b64decode(payload["data"])
                rows = list(csv.DictReader(io.StringIO(content.decode())))
                self.assertEqual((rows[0]["views"], rows[0]["creative_revision"], rows[0]["creative_locator"]), ("9", "r3", "slide:4"))
                return {"ok": True, "result": {"file": {"uri": "hoard://atlas/file/readings",
                    "revision": "sha256:" + hashlib.sha256(content).hexdigest(), "size": len(content)}}}
            if tool == "dataset_from_revision":
                self.assertEqual(payload["payload"]["row_key"], "reading_id")
                self.assertEqual(payload["origin"]["locator"], "metrics")
                return {"ok": True, "result": {"status": "pending", "request_id": payload["request_id"], "job_id": "job-example"}}
            return {"ok": True, "result": {"status": "done", "request_id": payload["request_id"],
                                            "result": {"uri": uri, "revision": "r1"}, "outputs": [], "details": {}}}

        with patch.object(agent_tools.mercator_family, "call", side_effect=service):
            first = call("post_campaign_send", {"post_id": post_id})
            mercator.close_databases()
            sent = call("post_campaign_send", {"post_id": post_id})
            self.assertEqual(sent, call("post_campaign_send", {"post_id": post_id}))
        self.assertEqual([tool for _, tool, _ in exchanges], ["atlas_file_upload", "dataset_from_revision", "family_delivery_get"])
        self.assertEqual(first["request_id"], sent["request_id"])
        self.assertEqual(sent["result"]["uri"], uri)

    def test_dataset_exports_the_compared_readings_including_both_boundaries(self):
        call = agent_tools.call_tool
        post = call("campaign_draft_from_asset", self.request())["result"]
        post_id = int(post["uri"].rsplit("/", 1)[-1])
        for day in range(1, 6):
            call("post_metrics_add", {"post_id": post_id, "ts": f"2030-01-0{day}T11:00:00Z", "views": day})
        comparison = call("post_metrics_compare", {"post_id": post_id, "from_ts": "2030-01-02T18:00:00Z",
                                                   "to_ts": "2030-01-04T18:00:00Z"})
        selection = {"first_id": comparison["before_snapshot"]["id"], "last_id": comparison["after_snapshot"]["id"]}
        uploaded = []

        def service(app, tool, payload, **_):
            if app == "atlas":
                content = base64.b64decode(payload["data"])
                uploaded.extend(csv.DictReader(io.StringIO(content.decode())))
                return {"ok": True, "result": {"file": {"uri": "hoard://atlas/file/range",
                    "revision": "sha256:" + hashlib.sha256(content).hexdigest(), "size": len(content)}}}
            return {"ok": True, "result": {"status": "done",
                    "result": {"uri": "hoard://nightingale/dataset/range", "revision": "r1"}}}

        with patch.object(agent_tools.mercator_family, "call", side_effect=service):
            sent = call("post_campaign_send", {"post_id": post_id, "readings": selection})
        self.assertEqual([row["views"] for row in uploaded], ["2", "3", "4"])
        self.assertEqual({row["creative_revision"] for row in uploaded}, {"r3"})
        self.assertEqual(sent["coverage"], {"from": "2030-01-02T11:00:00+00:00",
                                            "to": "2030-01-04T11:00:00+00:00", "row_count": 3, "selected": True})

    def test_delivery_recovers_the_original_table_after_more_readings_are_added(self):
        call = agent_tools.call_tool
        post = call("campaign_draft_from_asset", self.request())["result"]
        post_id = int(post["uri"].rsplit("/", 1)[-1])
        call("post_metrics_add", {"post_id": post_id, "ts": "2030-02-01T11:00:00Z", "views": 4})
        exchanges = []
        original = None

        def service(app, tool, payload, **_):
            nonlocal original
            exchanges.append(tool)
            if app == "atlas":
                content = base64.b64decode(payload["data"])
                return {"ok": True, "result": {"file": {"uri": "hoard://atlas/file/original",
                    "revision": "sha256:" + hashlib.sha256(content).hexdigest(), "size": len(content)}}}
            if tool == "family_delivery_get":
                return {"ok": True, "result": {"status": "missing", "request_id": payload["request_id"]}}
            if original is None:
                original = payload
                return {"ok": False}
            self.assertEqual(payload, original)
            return {"ok": True, "result": {"status": "done",
                    "result": {"uri": "hoard://nightingale/dataset/original", "revision": "r1"}}}

        with patch.object(agent_tools.mercator_family, "call", side_effect=service):
            pending = call("post_campaign_send", {"post_id": post_id})
            call("post_metrics_add", {"post_id": post_id, "ts": "2030-02-03T11:00:00Z", "views": 8})
            mercator.close_databases()
            check = {"post_id": post_id, "request_id": pending["request_id"]}
            done = call("post_campaign_check_delivery", check)
            self.assertEqual(done, call("post_campaign_check_delivery", check))
        self.assertEqual(exchanges, ["atlas_file_upload", "dataset_from_revision",
                                     "family_delivery_get", "dataset_from_revision"])
        self.assertEqual((pending["status"], done["status"], done["coverage"]["row_count"]), ("pending", "done", 1))
        self.assertEqual(done["table"], pending["table"])
