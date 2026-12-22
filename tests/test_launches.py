"""Launches from their first file to the ZIP, the page and the posts; and an agent's changes kept or discarded one by one."""
from __future__ import annotations

import json
import tempfile
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from unittest import mock

import agent_tools
import launches
import mercator
import mercator_family
from tests.support import running_server
from tests.test_materials import png

TEXT = "Una torre de dados con forma de faro. Los dados caen por la escalera y salen por la puerta.\n\nTres piezas que encajan sin pegamento. Se imprime sin soportes en dos horas y media, con capa de 0,2 mm y tres perímetros."


class LaunchCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.data = self.root / "data"
        self.data.mkdir()
        for patch in (mock.patch.object(mercator, "DATA", self.data), mock.patch.object(mercator, "DB", self.data / "mercator.sqlite3"),
                      mock.patch.dict("os.environ", {"MERCATOR_PRODUCTS_DIR": str(self.root / "none"), "HOARD_EVENTS": "0"})):
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(lambda: mercator.website_publisher(mercator.DATA).close())
        self.addCleanup(mercator.close_databases)
        self.model = self.root / "faro.stl"
        self.model.write_bytes(b"solid faro\nendsolid faro\n")
        self.photos = []
        for n in range(3):
            photo = self.root / f"{n}.png"
            photo.write_bytes(png(16, 9, shade=40 * n + 20))
            self.photos.append(photo)

    def call(self, name, /, **arguments):
        return agent_tools.call_tool(name, arguments, cap=False)

    def full(self):
        launch = self.call("launch_create", path=str(self.model), title="Torre del faro", source="hoard://vulcan/model/12")["launch"]
        for photo in self.photos:
            launch = self.call("launch_add", launch_id=launch["id"], path=str(photo))["launch"]
        return self.call("launch_update", launch_id=launch["id"], description=TEXT, tags=["dados", "faro", "torre de dados", "rol", "Mesa"], price="6",
                         costs={"grams": "120", "price_kg": "20", "hours": "0,1", "price_hour": "10", "fee_percent": "20"})["launch"]


class LaunchTests(LaunchCase):
    def test_the_price_leaves_out_the_cost_and_the_fee(self):
        self.assertEqual(launches.pricing("6.00", {"grams": "120", "price_kg": "20", "hours": "0.1", "price_hour": "10", "fee_percent": "20"}),
                         {"cost": "3.40", "parts": {"material": "2.40", "work": "1.00", "other": None}, "net": "4.80", "left": "1.40", "floor": "4.25"})
        self.assertEqual(launches.pricing("", {"grams": "120"}), {"cost": None, "parts": {"material": None, "work": None, "other": None}, "net": None, "left": None, "floor": None})

    def test_checks_name_what_is_missing_with_its_figure(self):
        made = self.call("launch_create", path=str(self.model), source="hoard://vulcan/model/12")
        self.assertEqual((made["launch"]["title"], [c["id"] for c in made["launch"]["checks"] if not c["ok"]]), ("faro", ["photos", "description", "tags", "price", "posts"]))
        self.assertFalse(self.call("launch_create", source="hoard://vulcan/model/12")["created"])
        launch = self.full()
        self.assertEqual([c["id"] for c in launch["checks"] if not c["ok"]], ["cover", "posts"])
        self.assertIn("6,00 EUR, te quedan 1,40", [c["text"]["es"] for c in launch["checks"]])
        cheap = self.call("launch_update", launch_id=launch["id"], price="3")["launch"]
        self.assertIn("Pierdes 1,00 EUR por unidad", [c["text"]["es"] for c in cheap["checks"]])

    def test_posts_take_their_own_text_photo_and_day(self):
        launch = self.full()
        result = self.call("launch_plan_posts", launch_id=launch["id"], start="2027-01-10", every_days=3, hour="18:30")
        plan = {p["platform"]: p for p in result["created"]}
        self.assertEqual(list(plan), ["cults3d", "instagram_post", "x"])     # nothing to film yet: no video network
        self.assertEqual([p["scheduled_at"] for p in plan.values()], ["2027-01-10T18:30:00", "2027-01-13T18:30:00", "2027-01-16T18:30:00"])
        self.assertEqual(len({p["media_ref"] for p in plan.values()}), 3)
        self.assertLessEqual(len(plan["x"]["text"]), 280)
        self.assertEqual(plan["x"]["hashtags"], ["dados", "faro"])
        self.assertEqual(self.call("launch_plan_posts", launch_id=launch["id"])["skipped"], ["cults3d", "instagram_post", "x"])
        self.assertTrue(next(c for c in result["launch"]["checks"] if c["id"] == "posts")["ok"])

    def test_a_long_text_is_cut_at_a_sentence(self):
        text, _ = launches.caption_for({"description": "Primera frase corta. " + "Otra frase algo más larga que la primera. " * 12, "tags": [], "url": ""}, "x")
        self.assertTrue(len(text) <= 280 and text.endswith("primera."))

    def test_the_package_is_ready_to_upload(self):
        launch = self.full()
        second = launch["files"][1]["id"]
        self.call("launch_order_files", launch_id=launch["id"], file_ids=[second])
        self.call("launch_plan_posts", launch_id=launch["id"], platforms=["x"])
        made = self.call("launch_package", launch_id=launch["id"])
        with zipfile.ZipFile(made["path"]) as archive:
            names = archive.namelist()
            card = json.loads(archive.read("cults3d.json"))
            self.assertIn("torre de dados", archive.read("publicaciones.txt").decode())
        self.assertIn("archivos/faro.stl", names)
        self.assertEqual((card["price"], len(card["images"]), card["images"][0].startswith("fotos/01-")), ("6.00", 3, True))
        self.assertEqual(self.call("launch_package", launch_id=launch["id"])["path"], made["path"])

    def test_the_page_takes_orders_into_the_inbox(self):
        launch = self.full()
        made = self.call("launch_page", launch_id=launch["id"])
        with urllib.request.urlopen(made["site"]["url"], timeout=10) as reply:
            page = reply.read().decode()
        self.assertIn("6,00 €", page)
        self.assertIn('src="01.png"', page)
        checked = self.call("website_form_check", url=made["site"]["url"])
        self.assertEqual(checked["verdict"], "pass")
        again = self.call("launch_page", launch_id=launch["id"])
        self.assertEqual(again["site"]["url"], made["site"]["url"])

    def test_a_removed_file_can_come_back(self):
        launch = self.full()
        gone = self.call("launch_remove_file", launch_id=launch["id"], file_id=launch["files"][0]["id"])
        self.assertEqual(sum(f["role"] == "photo" for f in gone["launch"]["files"]), 2)
        back = agent_tools.call_tool(gone["undo"]["tool"], gone["undo"]["arguments"], cap=False)
        self.assertEqual(back["launch"]["files"], launch["files"])     # the cover is the cover again, with its name
        import mercator_proposals
        store, last = mercator_proposals.store(), launch["files"][-1]
        for ident in (launch["files"][0]["id"], last["id"]):
            made = store.open(launch["ref"], "Quitar", changes=[{"path": f"files/{ident}", "op": "delete"}])
            store.ready(made["id"], "uno")
            got = store.decide(made["id"], keep=[made["changes"][0]["id"]])
            self.assertEqual(len(got["kept"]), 1)
            self.assertEqual(len(self.call("launch_get", launch_id=launch["id"])["launch"]["files"]), len(launch["files"]) - 1)
            store.undo(made["id"])
            self.assertEqual(self.call("launch_get", launch_id=launch["id"])["launch"]["files"], launch["files"])

    def test_a_thing_of_another_app_brings_its_pictures_text_and_model(self):
        photo = png(shade=77)
        answers = {"/api/things/preview": {"ok": True, "title": "Faro", "blocks": [{"as": "gallery", "images": [{"src": "/api/things/asset?n=0"}]}, {"as": "text", "text": "Tres piezas."}]}}

        def hub(path):
            if path.startswith("/api/things/asset"):
                return 200, {"content-type": "image/png"}, photo
            if path.startswith("/api/things/material"):
                return (200, {}, json.dumps({"ok": True, "path": str(self.model), "name": "Faro.stl"}).encode()) if "mesh" in path else (406, {}, b"{}")
            if path.startswith("/api/things/one"):
                return 200, {}, json.dumps({"ok": True, "thing": {"made": [{"uri": "hoard://lumiere/render/7", "type": "video", "title": "Giro"}, {"uri": "hoard://ledger/entry/1", "type": "expense", "title": "PLA"}]}}).encode()
            if path.startswith("/api/things?"):
                return 200, {}, json.dumps({"things": [{"uri": "hoard://vulcan/model/12", "type": "mesh", "title": "Faro"}, {"uri": "hoard://daguerre/photo/3", "type": "image", "title": "Faro en la mesa"}]}).encode()
            return 200, {}, json.dumps(answers[path.split("?")[0]]).encode()

        with mock.patch.object(agent_tools, "ask_hub", hub):
            launch = self.call("launch_create", source="hoard://vulcan/model/12")["launch"]
            near = self.call("launch_nearby", launch_id=launch["id"])
        self.assertEqual((launch["title"], launch["description"], [(f["role"], f["name"]) for f in launch["files"]]), ("Faro", "Tres piezas.", [("photo", "Faro 1.png"), ("file", "Faro.stl")]))
        self.assertEqual([t["uri"] for t in near["things"]], ["hoard://lumiere/render/7", "hoard://daguerre/photo/3"])
        with mock.patch.object(agent_tools, "ask_hub", lambda path: (0, {}, b"")):
            self.assertEqual(self.call("launch_add", launch_id=launch["id"], source="hoard://vulcan/model/13")["error"], "El Hub no responde")


class ProposalTests(LaunchCase):
    """The same store, over HTTP, as an agent and as the page."""

    def request(self, port, path, body=None, agent=True, **headers):
        if agent:
            headers = {"Authorization": "Bearer " + (self.data / "mcp-token").read_text().strip(), **headers}
        request = urllib.request.Request(f"http://127.0.0.1:{port}{path}", None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json", **headers})
        try:
            with urllib.request.urlopen(request, timeout=10) as reply:
                return json.loads(reply.read())
        except urllib.error.HTTPError as error:
            return json.loads(error.read())

    def test_an_agent_changes_a_launch_and_each_change_is_decided(self):
        launch = self.full()
        mercator_family.configure(self.data)
        with running_server() as port:
            ask = lambda name, **a: self.request(port, "/api/agent/call", {"name": name, "arguments": a}, **{"X-Agent-Session": "s1", "X-Agent-Name": "faustus"})  # noqa: E731
            opened = ask("proposal_open", uri=launch["ref"], request="Mejora la ficha")
            answer = ask("launch_update", launch_id=launch["id"], title="Torre de dados del faro", price="7.50", description=TEXT.replace("tres perímetros", "cuatro perímetros"))
            self.assertEqual((answer["proposal"]["applied"], answer["proposal"]["pending"]), (False, 3))
            self.assertEqual(ask("launch_get", launch_id=launch["id"])["launch"]["price"], "7.50")       # the agent sees its branch
            self.assertEqual(self.call("launch_get", launch_id=launch["id"])["launch"]["price"], "6.00")   # and nothing has changed
            ask("proposal_ready", proposal=opened["id"], summary="Título y precio")
            from urllib.parse import quote
            shown = self.request(port, "/api/family/proposals?uri=" + quote(launch["ref"], safe=""), agent=False)["proposals"][0]
            full = self.request(port, "/api/family/proposals/" + shown["id"], agent=False)
            by = {c["path"]: c["id"] for c in full["changes"]}
            decided = self.request(port, f"/api/family/proposals/{shown['id']}/decide", {"keep": [by["title"], by["description"]], "discard": [by["price"]]}, agent=False)
            self.assertEqual((len(decided["kept"]), len(decided["discarded"])), (2, 1))
            now = self.call("launch_get", launch_id=launch["id"])["launch"]
            self.assertEqual((now["title"], now["price"], "cuatro perímetros" in now["description"]), ("Torre de dados del faro", "6.00", True))
            self.request(port, f"/api/family/proposals/{shown['id']}/undo", {"changes": [by["title"]]}, agent=False)
            self.assertEqual(self.call("launch_get", launch_id=launch["id"])["launch"]["title"], "Torre del faro")

    def test_what_an_agent_writes_at_once_is_taken_back_and_what_came_later_stays(self):
        launch = self.full()
        mercator_family.configure(self.data)
        with running_server() as port:
            head = {"X-Agent-Id": "cursor", "X-Agent-Session": "s3"}
            ask = lambda name, **a: self.request(port, "/api/agent/call", {"name": name, "arguments": a, "reason": "Baja el precio"}, **head)  # noqa: E731
            ask("launch_update", launch_id=launch["id"], title="Torre de dados del faro", price="7.50")
            ask("launch_get", launch_id=launch["id"])
            [line] = self.request(port, "/api/agent/changes")["changes"]
            self.assertEqual((line["agent"], line["session"], line["reason"], {s["path"]: s["after"] for s in line["steps"]}),
                             ("cursor", "s3", "Baja el precio", {"title": "Torre de dados del faro", "price": "7.50"}))
            self.call("launch_update", launch_id=launch["id"], price="8.00")                             # the person, afterwards
            select = {"ids": [line["id"]]}
            plan = self.request(port, "/api/agent/changes/plan", {"select": select})
            self.assertEqual((plan["counts"]["back"], plan["counts"]["conflicts"]), (1, 1))
            self.request(port, "/api/agent/changes/apply", {"op": "x", "select": select, "digest": plan["digest"]})
            now = self.call("launch_get", launch_id=launch["id"])["launch"]
            self.assertEqual((now["title"], now["price"]), ("Torre del faro", "8.00"))
            self.assertEqual(self.request(port, "/api/agent/changes", agent=False)["code"], "unauthorized")

    def test_a_post_and_a_deal_can_be_proposed(self):
        post = self.call("post_upsert", platform="x", title="Moneda", caption="Uno. Dos. Tres.")["post"]
        company = self.call("crm_company_save", name="Ludoteca")["company"]
        deal = self.call("crm_deal_save", company_id=company["id"], title="Doce torres", amount="540.00")["deal"]
        mercator_family.configure(self.data)
        with running_server() as port:
            head = {"X-Hoard-Mode": "propose", "X-Agent-Session": "s2"}
            first = self.request(port, "/api/agent/call", {"name": "post_schedule", "arguments": {"post_id": post["id"], "scheduled_at": "2027-02-01T10:00"}, "reason": "Es lunes"}, **head)
            self.assertEqual(self.call("post_get", post_id=post["id"])["post"]["status"], "idea")
            status = next(c for c in self.request(port, "/api/family/proposals/" + first["proposal"]["id"], agent=False)["changes"] if c["path"] == "status")
            kept = self.request(port, f"/api/family/proposals/{first['proposal']['id']}/decide", {"keep": [status["id"]]}, agent=False)
            self.assertEqual(len(kept["also_kept"]), 1)          # the date goes with it
            self.assertEqual(self.call("post_get", post_id=post["id"])["post"]["status"], "scheduled")
            second = self.request(port, "/api/agent/call", {"name": "crm_patch", "arguments": {"kind": "deal", "id": deal["id"], "fields": {"stage": "proposal", "amount": "600.00"}}, "mode": "propose"})
            self.request(port, f"/api/family/proposals/{second['proposal']['id']}/decide", {"keep": "all"}, agent=False)
            self.assertEqual(self.call("crm_get", kind="deal", id=deal["id"])["amount"], "600.00")

    def test_a_dropped_file_enters_the_launch(self):
        launch = self.full()
        with running_server() as port:
            request = urllib.request.Request(f"http://127.0.0.1:{port}/api/launches/{launch['id']}/upload?name=otra%20foto.png", png(shade=9), {"Content-Type": "application/octet-stream"})
            with urllib.request.urlopen(request, timeout=10) as reply:
                made = json.loads(reply.read())["launch"]
            photo = [f for f in made["files"] if f["role"] == "photo"][-1]
            self.assertEqual(photo["name"], "otra foto.png")
            with urllib.request.urlopen(f"http://127.0.0.1:{port}{photo['url']}", timeout=10) as reply:
                self.assertEqual((reply.headers["Content-Type"], reply.read()), ("image/png", png(shade=9)))


if __name__ == "__main__":
    unittest.main()
