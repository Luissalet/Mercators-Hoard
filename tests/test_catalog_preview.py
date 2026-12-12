import json
import struct
import tempfile
import unittest
import zlib
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import catalog_preview as preview


def png(w, h):
    def chunk(name, data):
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress((b"\0" + b"\x11\x66\xaa" * w) * h)) + chunk(b"IEND", b""))


class PreviewTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.item = self.root / "Vela & mar"
        self.item.mkdir()
        self.file = self.item / "cults3d.json"

    def read(self):
        return preview.preview(self.root, self.item.name, [])

    def test_explicit_order_and_stable_links(self):
        self.file.write_text(json.dumps({"title": "Barca", "images": ["z.png", "a.png"], "price": 0}), encoding="utf-8")
        (self.item / "a.png").write_bytes(png(160, 90))
        first = self.item / "z.png"
        first.write_bytes(png(90, 160))
        result = self.read()
        self.assertEqual(result["price"], "0")
        a, b = result["photos"]
        self.assertEqual(a["crop_percent"], {"desktop": 68.36, "mobile": 29.69})
        self.assertEqual(b["crop_percent"]["desktop"], 0)
        key = parse_qs(urlsplit(a["url"]).query)["key"][0]
        self.assertEqual(preview.photo(self.root, self.item.name, key), (first.read_bytes(), "image/png"))
        first.unlink()
        fresh = self.read()
        self.assertEqual(fresh["photos"], [{"number": 1, "state": "missing"}, b])
        self.assertEqual(fresh["link"], result["link"])
        with self.assertRaises(ValueError):
            preview.photo(self.root, self.item.name, key)

    def test_skip_external_paths_and_continue_past_bad_files(self):
        outside = self.root / "external.png"
        outside.write_bytes(png(10, 10))
        (self.item / "bad.jpg").write_bytes(b"not an image")
        (self.item / "last.png").write_bytes(png(4, 5))
        names = ["../external.png", str(outside), "http://example.test/a.jpg", "bad.jpg", "last.png"]
        self.file.write_text(json.dumps({"photos": names}), encoding="utf-8")
        self.assertEqual([x["state"] for x in self.read()["photos"]], ["outside"] * 3 + ["invalid", "ok"])
        self.assertNotIn(str(outside), str(self.read()))
        with patch.object(Path, "is_symlink", return_value=True), self.assertRaises(ValueError):
            preview.photo(self.root, self.item.name, preview._key("last.png"))

    def test_imported_listing_does_not_read_an_external_folder(self):
        imported = {"ref": "model/boat", "folder": "", "title": "Boat", "tags": ["sea"], "price": "12"}
        answer = preview.preview(self.root, imported["ref"], [imported])
        self.assertEqual(answer["listing_state"], "imported")
        self.assertEqual(answer["photos"], [])
        self.assertEqual(answer["tags"], ["sea"])

    def test_skip_links_and_hidden_products(self):
        image = self.item / "photo.png"
        image.write_bytes(png(12, 12))
        with patch.object(Path, "is_symlink", lambda path: path == image):
            self.assertEqual(self.read()["photos"][0]["state"], "outside")
            with self.assertRaises(ValueError):
                preview.photo(self.root, self.item.name, preview._key("photo.png"))
        (self.root / ".other").mkdir()
        with self.assertRaises(ValueError):
            preview.preview(self.root, ".other", [])

    def test_bound_gallery_and_report_shortened_attributes(self):
        content = {"images": ["missing.png"] * 27, "tags": ["test"] * 61, "description": "d" * 4001}
        self.file.write_text(json.dumps(content), encoding="utf-8")
        result = self.read()
        self.assertEqual(len(result["photos"]), 24)
        self.assertEqual(result["remaining"], 3)
        self.assertTrue(result["description_truncated"] and result["tags_truncated"])

    def test_fallback_folder_order_and_bad_listing(self):
        self.file.write_text("{", encoding="utf-8")
        for name in ("b.png", "A.png", ".hidden.png"):
            (self.item / name).write_bytes(png(4, 5))
        result = self.read()
        self.assertEqual(result["listing_state"], "invalid_listing")
        self.assertEqual([x["name"] for x in result["photos"]], ["A.png", "b.png"])

    def test_rotated_jpeg_header(self):
        exif = (b"Exif\0\0II" + struct.pack("<HIH", 42, 8, 1) + struct.pack("<HHII", 274, 3, 1, 6))
        header = b"\xff\xd8\xff\xe1" + struct.pack(">H", len(exif) + 2) + exif
        header += b"\xff\xc0\0\x07\x08" + struct.pack(">HH", 9, 16) + b"\xff\xd9"
        self.assertEqual(preview._dimensions(header, "image/jpeg"), (9, 16))
