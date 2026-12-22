"""Pieces to launches: a stand-in for Vulcan prepares them, and each one gets its launch with everything proposed."""
from __future__ import annotations

import copy
import json
import re
import time
import unittest
import urllib.error
import urllib.request
import zipfile
from pathlib import Path
from unittest import mock
from urllib.parse import quote

import launch_rights
import launch_series
import launch_writer
import launches
import mercator
import mercator_family
import mercator_proposals
from tests.support import running_server
from tests.test_launches import LaunchCase
from tests.test_materials import png

CHECK = {"verdict": "ready", "size_mm": [111.1, 111.1, 98.0], "bodies": 1, "supports": False, "brim": False, "findings": [], "lay": {"better": False}}
PLANTER = {"kind": {"id": "planter", "es": "maceta", "en": "planter"}, "size_mm": [111.1, 111.1, 106.0], "assembled": True, "mount": "table", "hollows": [{"x": 0, "y": 0, "r": 48.7, "floor": 3.2, "top": 97.5, "w": 97.4, "d": 97.4}],
           "verdict": "ready", "supports": False, "grams": 156.2, "seconds": 18360, "source": "slicer", "settings": {"material": "PLA", "layer_mm": 0.2, "infill_pct": 15, "walls": 3, "nozzle_mm": 0.4}, "look": {}}
SETUP = {"price": "", "currency": "EUR"}


class FakeVulcan:
    """What product_prepare and product_job answer, one more piece finished in each look."""

    def __init__(self, root: Path, names: list[str], broken: tuple[str, ...] = ()):
        self.root, self.names, self.broken, self.done, self.asked, self.off = root, names, broken, 0, [], 0

    def product(self, name: str, n: int) -> dict:
        out = self.root / f"p{n}"
        out.mkdir(exist_ok=True)
        files = [out / "pieza.stl", out / f"{name}.3mf"]
        for file in files:
            file.write_bytes(f"{file.name} {n}".encode())
        photos = []
        for k, word in enumerate(("Portada", "En uso", "De cerca")):
            (out / f"{k}.png").write_bytes(png(16, 12, shade=30 * n + 7 * k + 5))
            photos.append({"id": str(k), "path": str(out / f"{k}.png"), "es": word, "en": word})
        (out / "spin.mp4").write_bytes(b"\0\0\0\x18ftypmp42" + bytes([n]))
        file = {"path": str(files[0]), "name": "pieza.stl", "format": "stl", "bytes": 9, "check": copy.deepcopy(CHECK), "print": {"grams": 156.2, "seconds": 18360, "source": "slicer", "support_g": 0}, "laid": {"es": "tal como viene", "en": "as it comes"}, "turned": False}
        return {**copy.deepcopy(PLANTER), "name": name, "folder": str(out), "files": [file], "photos": photos, "video": str(out / "spin.mp4"), "ready_file": str(files[1]), "output": str(out)}

    def job(self) -> dict:
        items = [{"n": n, "name": name, "state": "waiting"} for n, name in enumerate(self.names, 1)]
        for item in items[: self.done]:
            item |= {"state": "failed", "error": "malla abierta"} if item["name"] in self.broken else {"state": "done", "product": self.product(item["name"], item["n"])}
        return {"id": "20261222-010101-001", "title": "piezas", "state": "done" if self.done >= len(items) else "running", "items": items, "left_s": 60}

    def __call__(self, app: str, tool: str, args: dict, timeout: float = 0) -> dict:
        self.asked.append((tool, args))
        if self.off:
            self.off -= 1
            return {"ok": False, "error": "hub not reachable"}
        if tool == "product_job":
            self.done += 1
        if tool == "product_resume":
            self.broken = ()
        answer = {"product_scan": {"products": [{"name": n, "files": []} for n in self.names]}, "product_looks": {"styles": []}}.get(tool, {"job": self.job()})
        return {"ok": True, "result": {"ok": True, **answer}}


class NameTests(unittest.TestCase):
    def test_a_name_written_together_or_apart_is_the_same_name(self):
        for text in ("clip cable playstation", "ClipPlayStation", "play station", "soporte mando ps5"):
            self.assertEqual([r["of"] for r in launch_rights.look([text])], ["PlayStation"], text)
        self.assertFalse(launch_rights.look(["Organizador colmena", "Zorro facetado", "Clip cable 6mm"]))


class SeriesTests(LaunchCase):
    def begin(self, names, broken=(), **args):
        vulcan = FakeVulcan(self.root, names, broken)
        for patch in (mock.patch.object(mercator_family, "call", vulcan), mock.patch.object(launch_series, "follow", lambda: None)):
            patch.start()
            self.addCleanup(patch.stop)
        return vulcan, launch_series.start({"folder": str(self.root), **args})

    def finish(self, ident):
        for _ in range(60):
            launch_series.tick()
            series = launch_series.get(ident)
            if series["state"] in ("done", "stopped"):
                return series
        raise AssertionError(series)

    def test_a_folder_becomes_launches_with_everything_proposed_and_nothing_written(self):
        vulcan, series = self.begin(["Maceta Duna", "Cuenco Olas"], look={"style": "oak"}, licence="prints")
        self.assertEqual(vulcan.asked[0][0], "product_prepare")
        self.assertEqual(vulcan.asked[0][1]["look"], {"style": "oak"})
        series = self.finish(series["id"])
        self.assertEqual(series["count"], {"waiting": 0, "running": 0, "done": 2, "failed": 0})
        first = series["items"][0]
        self.assertTrue(first["cover"].startswith("/api/family/proposals/blob/") and first["waiting"] >= 10 and first["price"])
        launch = self.call("launch_get", launch_id=first["launch_id"])["launch"]
        self.assertEqual((launch["description"], launch["files"], launch["price"]), ("", [], ""))
        self.assertEqual(launch["facts"]["photos_are"], "render")

        kept = launch_series.keep(series["id"], [1])
        self.assertEqual((kept["stale"], kept["series"]["items"][0]["waiting"]), (0, 0))
        self.assertGreater(kept["series"]["items"][1]["waiting"], 0)
        launch = self.call("launch_get", launch_id=first["launch_id"])["launch"]
        self.assertEqual([f["role"] for f in launch["files"]], ["photo", "photo", "photo", "clip", "file", "file"])
        self.assertIn("111 × 111 × 106 mm", launch["description"])
        self.assertIn("111 × 111 × 106 mm", launch["description_en"])
        self.assertEqual(launch["licence"], "prints")
        self.assertEqual([c["id"] for c in launch["checks"] if not c["ok"]], ["posts"])

        with zipfile.ZipFile(launch_series.package(series["id"])) as out:
            names = out.namelist()
        self.assertTrue(all(n.startswith("01-") for n in names), names)
        self.assertTrue(any(n.endswith(".mp4") for n in names) and any(n.endswith(".stl") for n in names))

    def test_a_kept_photo_is_undone_and_the_rest_can_be_discarded(self):
        _, series = self.begin(["Maceta Duna"])
        item = self.finish(series["id"])["items"][0]
        store = mercator_proposals.store()
        proposal = store.get(item["proposal"])
        photo = next(c for c in proposal["changes"] if c["path"].startswith("files/"))
        store.decide(proposal["id"], keep=[photo["id"]])
        self.assertEqual(len(self.call("launch_get", launch_id=item["launch_id"])["launch"]["files"]), 1)
        store.undo(proposal["id"])
        self.assertEqual(self.call("launch_get", launch_id=item["launch_id"])["launch"]["files"], [])
        rest = [c["id"] for c in store.get(proposal["id"])["changes"] if c["status"] == "pending"]
        store.decide(proposal["id"], discard=rest)
        self.assertEqual(launch_series.get(series["id"])["items"][0]["waiting"], 0)

    def test_the_same_piece_again_updates_its_launch(self):
        _, series = self.begin(["Maceta Duna"])
        item = self.finish(series["id"])["items"][0]
        product = FakeVulcan(self.root, []).product("Maceta Duna", 1)
        again = launch_series.take(product, {"licence": "personal"})
        self.assertEqual(again["launch_id"], item["launch_id"])
        waiting = mercator_proposals.store().list(uri=item["ref"], limit=10)["proposals"]
        self.assertEqual(len([p for p in waiting if p["status"] in ("ready", "open")]), 1, waiting)

    def test_a_piece_that_fails_does_not_stop_the_rest_and_is_tried_again(self):
        vulcan, series = self.begin(["Rota", "Maceta Duna"], broken=("Rota",))
        series = self.finish(series["id"])
        self.assertEqual((series["count"]["failed"], series["count"]["done"]), (1, 1))
        self.assertEqual(series["items"][0]["message"], "malla abierta")
        self.assertIn("failed", [s["id"] for s in series["stands_out"]])
        launch_series.go_on(series["id"])
        self.assertIn("product_resume", [a[0] for a in vulcan.asked])
        self.assertEqual(self.finish(series["id"])["count"]["done"], 2)

    def test_after_three_silences_it_stops_and_says_it_once(self):
        vulcan, series = self.begin(["Maceta Duna"])
        vulcan.off = 3
        with mock.patch.object(launch_series.time, "time", side_effect=[1000.0 * n for n in range(1, 40)]):
            for _ in range(4):
                launch_series.tick()
        stopped = launch_series.get(series["id"])
        self.assertEqual(stopped["state"], "stopped")
        self.assertIn("Vulcan no responde", stopped["message"])
        launch_series.go_on(series["id"])
        self.assertEqual(self.finish(series["id"])["count"]["done"], 1)

    def test_what_stands_out_across_the_series(self):
        _, series = self.begin(["Pikachu maceta", "Cuenco", "Cuenco"])
        found = {s["id"]: s["items"] for s in self.finish(series["id"])["stands_out"]}
        self.assertEqual((found["rights"], found["same-title"]), ([1], [2, 3]))
        first = launch_series.get(series["id"])["items"][0]
        self.assertIn("rights", first["missing"])
        self.call("launch_update", launch_id=first["launch_id"], rights_ok=True)
        self.assertNotIn("rights", [s["id"] for s in launch_series.get(series["id"])["stands_out"]])

    def test_the_shelf_tells_what_waits_to_be_decided(self):
        _, series = self.begin(["Maceta Duna"])
        self.finish(series["id"])
        shown = self.call("launch_list")["launches"][0]
        self.assertGreater(shown["waiting"], 5)
        self.assertTrue(shown["proposed"]["cover"].startswith("/api/family/proposals/blob/"))
        self.assertTrue(shown["proposed"]["price"] and not shown["price"])
        kept = launch_series.keep(series["id"])
        self.assertNotIn("waiting", self.call("launch_list")["launches"][0])
        self.assertEqual(sum(len(u["changes"]) for u in kept["undo"]), shown["waiting"])
        for u in kept["undo"]:
            mercator_proposals.store().undo(u["proposal"], u["changes"])
        again = self.call("launch_list")["launches"][0]
        self.assertEqual((again["waiting"], again["photos"], again["price"]), (shown["waiting"], 0, ""))

    def test_launches_that_already_have_their_file(self):
        launch = self.call("launch_create", path=str(self.model), title="Torre del faro")["launch"]
        vulcan = FakeVulcan(self.root, ["faro"])
        with mock.patch.object(mercator_family, "call", vulcan), mock.patch.object(launch_series, "follow", lambda: None):
            series = launch_series.start({"launch_ids": [launch["id"]]})
            self.assertTrue(Path(vulcan.asked[0][1]["paths"][0]).is_file())
            self.assertEqual((vulcan.asked[0][1]["names"], series["title"]), (["Torre del faro"], "Torre del faro"))
            item = self.finish(series["id"])["items"][0]
        self.assertEqual((item["launch_id"], item["title"]), (launch["id"], "Torre del faro"))
        with self.assertRaises(ValueError):
            launch_series.start({})

    def test_the_browser_sees_the_series_and_the_proposed_photos(self):
        vulcan = FakeVulcan(self.root, ["Maceta Duna"])
        with mock.patch.object(mercator_family, "call", vulcan), mock.patch.object(launch_series, "EVERY", 0.05), running_server() as port:
            self.addCleanup(launch_series.close)
            base = f"http://127.0.0.1:{port}"

            def ask(path, body=None):
                request = urllib.request.Request(base + path, None if body is None else json.dumps(body).encode(), {"Content-Type": "application/json", "Origin": base})
                with urllib.request.urlopen(request) as answer:
                    data = answer.read()
                    return json.loads(data) if "json" in answer.headers["Content-Type"] else (answer.headers["Content-Type"], data)
            folder = self.root / "piezas de venta"
            folder.mkdir()
            with self.assertRaises(urllib.error.HTTPError) as nothing:
                ask("/api/launches/scan?folder=" + quote(str(folder)))
            self.assertIn("ninguna pieza", json.loads(nothing.exception.read())["error"])
            (folder / "Maceta Duna.stl").write_bytes(b"solid x")
            self.assertEqual(ask("/api/launches/scan?folder=" + quote(f'"{folder}"'))["products"][0]["name"], "Maceta Duna")
            self.assertTrue(ask("/api/launches/looks")["licences"])
            ident = ask("/api/launches/prepare", {"folder": str(folder)})["id"]
            until = time.time() + 20
            while (series := ask(f"/api/launches/series/{ident}"))["state"] != "done" and time.time() < until:
                time.sleep(0.05)
            self.assertEqual(ask("/api/launches/series")["series"][0]["done"], 1)
            kind, data = ask(series["items"][0]["cover"])
            self.assertEqual((kind, data[:4]), ("image/png", b"\x89PNG"))
            self.assertGreater(ask("/api/launches/series/keep", {"series_id": ident})["kept"], 5)
            self.assertEqual(ask(f"/api/launches/series/{ident}/package")[0], "application/zip")
            launch_series.close()


class WriterTests(LaunchCase):
    def written(self, **change):
        product = {**FakeVulcan(self.root, []).product("Maceta Duna", 1), **change}
        return product, launch_writer.write(product, sales=[], policy={}, licence="personal")

    def test_both_languages_say_the_same_figures(self):
        _, got = self.written()
        numbers = [sorted(re.findall(r"\d+", got[k].replace(",", ".").split("3MF")[0])) for k in ("description", "description_en")]
        self.assertEqual(numbers[0], numbers[1])
        self.assertTrue(got["title_en"] and 5 <= len(got["tags"]) <= 20 and float(got["price"]) > 0)

    def test_a_model_cannot_change_a_figure(self):
        product, got = self.written()
        lie = {**{k: got[k] for k in ("title", "title_en", "description", "description_en")}, "tags": got["tags"], "description": got["description"].replace("111", "300")}
        better = launch_writer.better(product, dict(got), lambda *_: json.dumps(lie), "")
        self.assertNotIn("300", better["description"])

    def test_known_names_are_found_and_common_words_are_not(self):
        self.assertEqual(launch_rights.look(["pikachu_llavero"])[0]["name"], "Pikachu")
        for own in ("maceta duna", "persiana clip", "mario", "espada", "ditto mini", "caja"):
            self.assertEqual(launch_rights.look([own]), [], own)


if __name__ == "__main__":
    import unittest

    unittest.main()
