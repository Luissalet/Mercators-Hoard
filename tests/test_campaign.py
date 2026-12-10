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
