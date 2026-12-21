"""Materials: what Mercator lists, shows and hands over, and what each declared tool does with a real material."""
from __future__ import annotations

import json
import struct
import tempfile
import unittest
import urllib.error
import urllib.request
import zlib
from pathlib import Path
from unittest import mock
from urllib.parse import quote

import agent_tools
import mercator
import mercator_materials
from tests.support import running_server


def png(width: int = 8, height: int = 6, shade: int = 120) -> bytes:
    def chunk(kind: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))
    rows = b"".join(b"\0" + bytes([shade, 90, 60]) * width for _ in range(height))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


class MaterialsTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.products = self.root / "products"
        piece = self.products / "Faro"
        piece.mkdir(parents=True)
        (piece / "cults3d.json").write_text(json.dumps({"title": "Torre del faro", "description": "Tres piezas.", "tags": ["dice"], "images": ["b.png", "a.png"]}), "utf-8")
        (piece / "a.png").write_bytes(png())
        (piece / "b.png").write_bytes(png(shade=30))
        self.data = self.root / "data"
        self.data.mkdir()
        for patch in (mock.patch.object(mercator, "DATA", self.data), mock.patch.object(mercator, "DB", self.data / "mercator.sqlite3"),
                      mock.patch.dict("os.environ", {"MERCATOR_PRODUCTS_DIR": str(self.products), "HOARD_EVENTS": "0"})):
            patch.start()
            self.addCleanup(patch.stop)
        self.addCleanup(mercator.close_databases)
        self.photo = self.root / "render.png"
        self.photo.write_bytes(png(shade=200))

    def get(self, port, path, raw=False):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}{path}", timeout=10) as reply:
                body = reply.read()
                return reply.status, body if raw else json.loads(body), reply.headers
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read()), error.headers

    def test_a_photo_becomes_a_draft_that_keeps_its_picture_and_travels_on(self):
        call = agent_tools.call_tool
        args = {"path": str(self.photo), "title": "Faro de noche", "source": "hoard://lumiere/render/7"}
        first = call("post_from_material", args)
        again = call("post_from_material", args)
        self.assertEqual((first["created"], again["created"], again["post_id"]), (True, False, first["post_id"]))
        self.assertEqual((first["post"]["platform"], first["post"]["status"], first["post"]["origin_ref"]), ("instagram_post", "draft", "hoard://lumiere/render/7"))
        self.photo.unlink()
        with running_server() as port:
            uri = quote(first["ref"], safe="")
            status, view, _ = self.get(port, f"/api/family/things/preview?uri={uri}")
            self.assertEqual((status, view["blocks"][0]["as"]), (200, "image"))
            status, body, headers = self.get(port, view["blocks"][0]["src"], raw=True)
            self.assertEqual((status, headers["Content-Type"], body), (200, "image/png", png(shade=200)))
            status, made, _ = self.get(port, f"/api/family/material?uri={uri}&type=image/jpeg,image/png")
            self.assertEqual((status, made["type"]), (200, "image/png"))
            self.assertEqual(self.get(port, f"/api/family/material?uri={uri}&type=audio/wav")[0], 406)
            self.assertEqual(self.get(port, "/api/family/material?uri=hoard%3A%2F%2Fmercator%2Fpost%2F999")[0], 404)

    def test_markdown_becomes_plain_text_for_a_network(self):
        post = agent_tools.call_tool("post_from_material", {"text": "# Lo que aprendí\n\nUn **dato** y [la guía](https://example.com/g).\n\n- uno\n- dos"})["post"]
        self.assertEqual((post["title"], post["caption"]), ("Lo que aprendí", "Un dato y la guía (https://example.com/g).\n\n· uno\n· dos"))

    def test_attach_media_can_be_undone(self):
        call = agent_tools.call_tool
        post = call("post_upsert", {"platform": "x", "title": "Moneda", "media_ref": "/before.png"})["post"]
        done = call("post_attach_media", {"post_id": post["id"], "path": str(self.photo)})
        self.assertTrue(Path(done["post"]["media_ref"]).is_file())
        call(done["undo"]["tool"], done["undo"]["arguments"])
        self.assertEqual(call("post_get", {"post_id": post["id"]})["post"]["media_ref"], "/before.png")

    def test_products_list_show_and_deliver_in_listing_order(self):
        with running_server() as port:
            _, listed, _ = self.get(port, "/api/family/things?kind=product&q=torre")
            self.assertEqual([t["title"] for t in listed["things"]], ["Torre del faro"])
            uri = quote(listed["things"][0]["uri"], safe="")
            _, view, _ = self.get(port, f"/api/family/things/preview?uri={uri}")
            self.assertEqual((view["blocks"][0]["as"], view["blocks"][0]["total"]), ("gallery", 2))
            _, card, _ = self.get(port, f"/api/family/material?uri={uri}")
            self.assertEqual([Path(p).name for p in card["json"]["photos"]], ["b.png", "a.png"])

    def test_a_sales_table_is_recognised_and_can_be_taken_back(self):
        call = agent_tools.call_tool
        table = self.root / "ventas.csv"
        table.write_text("Fecha;Producto;Ingresos;Moneda\n2026-12-01;Faro;4,80;EUR\n2026-12-02;Faro;4,80;EUR\n", "utf-8")
        made = call("sales_import_csv", {"path": str(table)})
        self.assertEqual((made["added"], made["columns"]["amount"]), (2, "Ingresos"))
        self.assertEqual(call("sales_import_csv", {"path": str(table)})["added"], 0)
        with running_server() as port:
            _, out, _ = self.get(port, f"/api/family/material?uri={quote(made['ref'], safe='')}&type=table/csv")
            self.assertIn("2026-12-01,Faro,4.80,EUR", out["text"])
        self.assertEqual(call(made["undo"]["tool"], made["undo"]["arguments"])["removed"], 2)
        with self.assertRaisesRegex(ValueError, "ingreso"):
            call("sales_import_csv", {"csv": "fecha,producto\n2026-12-01,Faro\n"})

    def test_a_page_a_contact_and_a_message_enter(self):
        call = agent_tools.call_tool
        page = self.root / "salida.html"
        page.write_text("<!doctype html><title>x</title><h1>Encargos</h1><script>no()</script><p>Hola</p>", "utf-8")
        self.addCleanup(lambda: mercator.website_publisher(mercator.DATA).close())
        site = call("website_from_material", {"path": str(page), "title": "Encargos de Año Nuevo"})
        self.assertEqual(site["site"]["slug"], "encargos-de-ano-nuevo")
        with urllib.request.urlopen(site["site"]["url"], timeout=10) as reply:
            self.assertIn(b"Encargos", reply.read())
        contact = {"name": "Irene Soto", "organization": "Ermita Alta", "email": "irene@example.com"}
        made = call("crm_company_from_contact", {"contact": contact, "source": "hoard://people/person/4"})
        self.assertEqual((made["company"]["name"], made["company"]["people_ref"], made["created"]), ("Ermita Alta", "hoard://people/person/4", True))
        self.assertFalse(call("crm_company_from_contact", {"contact": contact})["created"])
        target = made["company"]["ref"]
        opened = call("crm_text_add", {"target": target, "text": "Treinta llaveros para mayo\nEn dos colores.", "source": "hoard://hermes/message/9"})
        self.assertEqual((opened["created"], opened["deal"]["title"]), (True, "Treinta llaveros para mayo"))
        self.assertFalse(call("crm_text_add", {"target": target, "text": "otra vez", "source": "hoard://hermes/message/9"})["created"])
        noted = call("crm_text_add", {"target": "deal/" + opened["deal"]["id"], "text": "Confirman el color."})
        self.assertIn("Confirman el color.", [a["note"] for a in noted["deal"]["activities"]])
        with running_server() as port:
            _, listed, _ = self.get(port, "/api/family/things")
            self.assertEqual({t["kind"] for t in listed["things"]}, {"product", "website", "crm"})
            _, view, _ = self.get(port, "/api/family/things/preview?uri=" + quote("hoard://mercator/website/encargos-de-ano-nuevo", safe=""))
            self.assertEqual(view["blocks"][1]["text"], "Encargos\nHola")

    def test_the_manifest_matches_the_tools(self):
        fm = mercator_materials.fm
        declared = fm.read_declaration(json.loads(Path(mercator.ROOT / "faustus-plugin.json").read_text("utf-8")))
        self.assertEqual(declared["errors"], [])
        self.assertEqual(fm.check_tools(declared, agent_tools.tool_catalog()), [])


if __name__ == "__main__":
    unittest.main()
