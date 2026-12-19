import json
import tempfile
import unittest
from http.client import HTTPConnection
from pathlib import Path
from unittest.mock import patch

import agent_tools
import mercator
import mercator_family
from support import running_server


class LinkHealthTest(unittest.TestCase):
    def test_health_does_not_open_projects_or_emit_events(self):
        def forbidden(*args, **kwargs):
            raise AssertionError("Probe accessed data or emitted an event")

        with tempfile.TemporaryDirectory() as directory:
            profile = Path(directory)
            mercator_family.configure(profile)
            token = (profile / "mcp-token").read_text().strip()
            with running_server() as port, patch.object(mercator, "database", forbidden), patch.object(
                mercator_family, "record_call", forbidden
            ), patch.object(agent_tools, "_configure", forbidden):
                conn = HTTPConnection("127.0.0.1", port, timeout=4)
                try:
                    conn.request("GET", "/api/agent/tools")
                    response = conn.getresponse()
                    self.assertEqual(response.status, 200)
                    probe = next(row for row in json.load(response)["tools"] if row["name"] == "mercator_link_health")
                    self.assertIs(probe["annotations"]["readOnlyHint"], True)
                    self.assertFalse(probe["inputSchema"].get("required"))
                    body = json.dumps({"name": probe["name"], "arguments": {}})
                    headers = {"Content-Type": "application/json"}
                    conn.request("POST", "/api/agent/call", body, headers)
                    denied = conn.getresponse()
                    self.assertEqual(denied.status, 401)
                    denied.read()
                    conn.request("POST", "/api/agent/call", body, {**headers, "Authorization": f"Bearer {token}"})
                    response = conn.getresponse()
                    self.assertEqual(response.status, 200)
                    self.assertEqual(json.load(response), {"ok": True, "app": "mercator", "status": "ready"})
                finally:
                    conn.close()
            self.assertEqual([file.name for file in profile.iterdir()], ["mcp-token"])
