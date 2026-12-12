"""Read local catalogue artwork without following file links or changing a listing."""

from __future__ import annotations

import hashlib
import json
import ntpath
import struct
import zlib
from pathlib import Path, PureWindowsPath
from urllib.parse import urlencode

MAX_BYTES = 12 * 1024 * 1024
MAX_PHOTOS = 24
FORMATS = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}
FRAMES = {"desktop": (16, 9), "mobile": (4, 5)}
_reserved = getattr(ntpath, "isreserved", lambda part: PureWindowsPath(part).is_reserved())


def _local(folder: Path, name: str) -> Path:
    # Only ordinary files and directories below this exact product. Reject UNC, devices and ADS too.
    relative = PureWindowsPath(name)
    if relative.anchor or not relative.parts or any(
        p.startswith(".") or ":" in p or p.endswith((" ", ".")) or _reserved(p)
        for p in relative.parts
    ):
        raise ValueError("outside")
    target = folder
    for part in relative.parts:
        target = target / part
        if target.is_symlink() or getattr(target, "is_junction", lambda: False)():
            raise ValueError("outside")
    if not target.resolve().is_relative_to(folder.resolve()):
        raise ValueError("outside")
    return target


def _bytes(path: Path, limit: int) -> bytes:
    if not path.is_file():
        raise FileNotFoundError
    with path.open("rb") as stream:
        data = stream.read(limit + 1)
    if len(data) > limit:
        raise OverflowError
    return data


def _rotated(exif: bytes) -> bool:
    if not exif.startswith(b"Exif\0\0"):
        return False
    tiff = exif[6:]
    order = "<" if tiff[:2] == b"II" else ">"
    offset = struct.unpack_from(order + "I", tiff, 4)[0]
    count = struct.unpack_from(order + "H", tiff, offset)[0]
    for i in range(count):
        tag, kind, size, value = struct.unpack_from(order + "HHIH", tiff, offset + 2 + i * 12)
        if (tag, kind, size) == (274, 3, 1):
            return value in (5, 6, 7, 8)
    return False


def _dimensions(data: bytes, mime: str) -> tuple[int, int]:
    """Read image headers only. The browser handles full decoding and reports failures."""
    if mime == "image/png" and data.startswith(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"):
        if (data.endswith(b"IEND\xaeB\x60\x82") and b"IDAT" in data
                and zlib.crc32(data[12:29]) == int.from_bytes(data[29:33], "big")):
            return struct.unpack_from(">II", data, 16)
    if mime == "image/jpeg" and data.startswith(b"\xff\xd8") and data.endswith(b"\xff\xd9"):
        offset, rotated = 2, False
        while offset + 4 <= len(data) and data[offset] == 255:
            marker, length = data[offset + 1], int.from_bytes(data[offset + 2:offset + 4], "big")
            if marker == 255:
                offset += 1
                continue
            if length < 2 or offset + length + 2 > len(data):
                break
            if marker == 225:
                rotated |= _rotated(data[offset + 4:offset + length + 2])
            if marker in (192, 193, 194, 195):
                h, w = struct.unpack_from(">HH", data, offset + 5)
                return (h, w) if rotated else (w, h)
            offset += length + 2
    if (mime == "image/webp" and data.startswith(b"RIFF") and data[8:12] == b"WEBP"
            and len(data) >= 30 and int.from_bytes(data[4:8], "little") == len(data) - 8):
        if data[12:16] == b"VP8X":
            return int.from_bytes(data[24:27], "little") + 1, int.from_bytes(data[27:30], "little") + 1
        if data[12:16] == b"VP8L" and data[20] == 47:
            bits = int.from_bytes(data[21:25], "little")
            return (bits & 16383) + 1, ((bits >> 14) & 16383) + 1
        if data[12:16] == b"VP8 " and data[23:26] == b"\x9d\x01\x2a":
            return tuple(value & 16383 for value in struct.unpack_from("<HH", data, 26))
    raise ValueError("invalid")


def _photo(folder, name):
    path = _local(folder, name)
    mime = FORMATS.get(path.suffix.lower())
    if not mime:
        raise ValueError("unsupported")
    data = _bytes(path, MAX_BYTES)
    w, h = _dimensions(data, mime)
    if not w or not h or w * h > 50_000_000:
        raise ValueError("invalid")
    return data, mime, w, h


def _key(name):
    return hashlib.sha256(name.encode("utf-8")).hexdigest()[:24]


def _photos(folder, listing):
    declared = listing.get("images", listing.get("photos"))
    if isinstance(declared, list):
        names = []
        for image in declared:
            if isinstance(image, dict):
                image = image.get("path") or image.get("file") or image.get("name")
            names.append(image if isinstance(image, str) else "")
        return names
    return sorted((p.name for p in folder.iterdir() if p.suffix.lower() in FORMATS and not p.name.startswith(".")),
                  key=str.casefold)

def _product(root: Path, product_id: str):
    if not isinstance(product_id, str) or not product_id or len(product_id) > 500:
        raise ValueError("ID de producto no válido.")
    if not root.is_dir() or product_id.startswith("."):
        return None, {}, [], None
    if not any(p.name == product_id for p in root.iterdir()):
        return None, {}, [], None
    try:
        folder = _local(root, product_id)
    except (ValueError, OSError, RuntimeError):
        raise ValueError("Carpeta de producto no disponible.") from None
    if not folder.is_dir():
        return None, {}, [], None
    try:
        listing = json.loads(_bytes(_local(folder, "cults3d.json"), 2_000_000).decode("utf-8-sig"))
        if not isinstance(listing, dict):
            raise ValueError
        issue = None
    except FileNotFoundError:
        listing, issue = {}, "missing_listing"
    except (OSError, ValueError, RuntimeError, OverflowError):
        listing, issue = {}, "invalid_listing"
    return folder, listing, _photos(folder, listing), issue


def photo(root: Path, product_id: str, key: str):
    folder, _, names, _ = _product(root, product_id)
    for name in names[:MAX_PHOTOS]:
        if _key(name) == key:
            try:
                data, mime, _, _ = _photo(folder, name)
                return data, mime
            except (ValueError, OSError, RuntimeError, OverflowError, struct.error):
                break
    raise ValueError("Foto no disponible. Actualiza la ficha.")


def _entry(folder, product_id, name, number):
    entry = {"number": number}
    try:
        _, _, width, height = _photo(folder, name)
    except FileNotFoundError:
        return {**entry, "state": "missing"}
    except OverflowError:
        return {**entry, "state": "too_big"}
    except ValueError as exc:
        return {**entry, "state": str(exc) if str(exc) in ("outside", "unsupported") else "invalid"}
    except (OSError, RuntimeError, struct.error):
        return {**entry, "state": "invalid"}
    loss = {}
    for view, (w, h) in FRAMES.items():
        relative = width * h / (height * w)
        loss[view] = round(100 * (1 - min(relative, 1 / relative)), 2)
    return {**entry, "state": "ok", "name": PureWindowsPath(name).name, "width": width, "height": height,
            "url": "/api/catalog/photo?" + urlencode({"id": product_id, "key": _key(name)}),
            "crop_percent": loss}


def preview(root: Path, product_id: str, imported: list[dict]) -> dict:
    folder, listing, names, issue = _product(root, product_id)
    for record in imported:
        key = record["folder"].replace("\\", "/").rstrip("/").rsplit("/", 1)[-1]
        if (key or record["ref"]) == product_id or (folder and (key or record["title"]).casefold() == product_id.casefold()):
            if folder is None:
                issue = "imported"
            listing = {**record, **listing}
            break
    if folder is None and not listing:
        raise ValueError("No se encuentra el producto.")
    tags = listing.get("tags")
    photos = [_entry(folder, product_id, name, i + 1) for i, name in enumerate(names[:MAX_PHOTOS])]
    description = str(listing.get("description") or "")
    return {"id": product_id, "link": "/?" + urlencode({"catalog_preview": product_id}) + "#catalogo",
            "listing_state": issue or "local", "title": str(listing.get("title") or product_id)[:500],
            "description": description[:4000], "description_truncated": len(description) > 4000,
            "tags_truncated": isinstance(tags, list) and (len(tags) > 60 or any(len(str(t)) > 100 for t in tags[:60])),
            "tags": [str(tag)[:100] for tag in tags[:60]] if isinstance(tags, list) else [],
            "price": str(listing["price"])[:40] if listing.get("price") is not None else "",
            "currency": str(listing.get("currency") or "")[:8], "photos": photos,
            "remaining": max(0, len(names) - MAX_PHOTOS), "frames": FRAMES}
