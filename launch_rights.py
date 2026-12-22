"""Whether a piece looks like somebody else's character or brand. It only says so: the person decides.

``known_names.json`` groups names by the work or the company they belong to. A name that is also a common word only counts
next to another sign (the work itself, or a second name of the same group)."""

from __future__ import annotations

import json
import re
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Any, Iterable

FILE = Path(__file__).parent / "known_names.json"


def plain(text: str) -> str:
    text = re.sub(r"(?<=[a-záéíóúñ])(?=[A-Z])", " ", text or "")
    flat = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    return " " + " ".join(re.findall(r"[a-z0-9]+", flat)) + " "


@lru_cache(maxsize=1)
def groups() -> list[dict[str, Any]]:
    data = json.loads(FILE.read_text(encoding="utf-8"))
    return [{"of": g["of"], "names": {flat: n for n in (g["of"], *g.get("names", []), *g.get("also", []), *g.get("common", [])) for flat in (plain(n.lower()), plain(n))},
             "common": {plain(n) for n in g.get("common", [])}, "kind": g.get("kind", "work")} for g in data["groups"]]


def look(texts: Iterable[str], seen: Iterable[str] = ()) -> list[dict[str, str]]:
    """The names found in the title, the files, the folder and the tags, and in what a model said it sees in the photo (``seen``)."""
    where = {"name": " ".join(plain(t) for t in texts), "photo": " ".join(plain(t) for t in seen)}
    found: list[dict[str, str]] = []
    for group in groups():
        hits = [(name, place) for place, text in where.items() for flat, name in group["names"].items() if flat in text]
        strong = [h for h in hits if plain(h[0]) not in group["common"]]
        if not strong and len({h[0] for h in hits}) < 2:
            continue
        own = [h for h in strong or hits if h[0] != group["of"]]
        name, place = max(own or strong or hits, key=lambda h: len(h[0]))
        found.append({"name": name, "of": group["of"], "kind": group["kind"], "where": place})
    return found


def said(found: list[dict[str, str]]) -> dict[str, str] | None:
    """One line for the checks of the launch."""
    if not found:
        return None
    first = found[0]
    if first["kind"] == "brand":
        return {"es": f"«{first['name']}» es una marca ajena", "en": f"“{first['name']}” is somebody else's brand"}
    if first["name"] == first["of"]:
        return {"es": f"«{first['name']}» es una obra ajena", "en": f"“{first['name']}” is somebody else's work"}
    return {"es": f"«{first['name']}» parece un personaje de {first['of']}", "en": f"“{first['name']}” looks like a character from {first['of']}"}
