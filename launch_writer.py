"""The listing of a piece in Spanish and English from what was measured: title, text, tags, print instructions, licence and a
price with its reasons. A language model may word it better; every figure it writes has to be one of the measured ones."""

from __future__ import annotations

import json
import re
from decimal import ROUND_HALF_UP, Decimal
from statistics import median
from typing import Any, Callable, Iterable

from launch_rights import plain

LICENCES = {
    "personal": ("Uso personal", "Personal use", "Puedes imprimirla para ti o para regalar. No se pueden vender ni compartir los archivos ni las piezas impresas.",
                 "You can print it for yourself or as a gift. Neither the files nor the printed pieces may be sold or shared."),
    "prints": ("Venta de piezas impresas", "Printed pieces may be sold", "Puedes vender las piezas que imprimas. No se pueden vender ni compartir los archivos, ni tal cual ni modificados.",
               "You may sell the pieces you print. The files may not be sold or shared, neither as they are nor modified."),
    "cc-by": ("CC BY 4.0", "CC BY 4.0", "Puedes usarla, cambiarla y venderla si dices quién la hizo.", "You may use, change and sell it as long as you credit the author."),
    "cc-by-nc": ("CC BY-NC 4.0", "CC BY-NC 4.0", "Puedes usarla y cambiarla sin ánimo de lucro si dices quién la hizo.", "You may use and change it for non-commercial purposes as long as you credit the author."),
    "cc0": ("CC0", "CC0", "Dominio público: puedes hacer con ella lo que quieras.", "Public domain: do whatever you like with it."),
}

# what each kind is for: Spanish and English sentence, English tags, base price of the file
USES: dict[str, tuple[str, str, str, float]] = {
    "headphone_stand": ("Deja los auriculares a mano y fuera de la mesa.", "It keeps your headphones at hand and off the desk.", "headphone stand,headphone holder,headset stand,desk setup,gaming desk,music,office", 4.0),
    "phone_stand": ("Sujeta el móvil de pie para ver la hora, una videollamada o una receta.", "It holds your phone upright for a call, a recipe or the clock.", "phone stand,phone holder,desk stand,smartphone,charging stand,office,desk accessory", 3.0),
    "planter": ("Para plantas de interior.", "For house plants.", "planter,plant pot,flower pot,succulent,house plant,garden,home decor", 3.5),
    "vase": ("Para flores secas o como pieza de adorno.", "For dried flowers or as a decorative piece.", "vase,flower vase,dried flowers,home decor,table decor,gift,modern", 3.5),
    "candle_holder": ("Para velas de té, mejor de led si vas a imprimirlo en plástico.", "For tealights, preferably LED ones when printed in plastic.", "candle holder,tealight holder,candle,home decor,table decor,cozy,gift", 3.0),
    "lampshade": ("Pantalla para una bombilla led de poca potencia.", "A shade for a low-power LED bulb.", "lampshade,lamp,lighting,home decor,led lamp,night light,modern", 4.5),
    "coaster": ("Protege la mesa de los cercos de tazas y vasos.", "It keeps cup and glass rings off the table.", "coaster,coasters,drink coaster,table,kitchen,home decor,gift", 2.0),
    "wall_hook": ("Para colgar llaves, bolsas o una chaqueta.", "To hang keys, bags or a jacket.", "wall hook,hook,hanger,key holder,coat hook,home organization,hallway", 2.0),
    "cable_clip": ("Ordena los cables y evita que se caigan detrás de la mesa.", "It tidies cables and keeps them from falling behind the desk.", "cable clip,cable organizer,cable management,desk,office,charger cable,wire holder", 1.5),
    "pen_holder": ("Ordena lápices, rotuladores, pinceles y herramientas pequeñas.", "It sorts pencils, markers, brushes and small tools.", "pen holder,pencil holder,desk organizer,desk organization,office,back to school,brush holder", 3.5),
    "bin": ("Para tener a mano tornillos, pinzas y piezas pequeñas.", "It keeps screws, clips and small parts at hand.", "storage bin,organizer,small parts,drawer organizer,workshop,tool storage,stackable", 2.0),
    "box": ("Para guardar cosas pequeñas en un cajón o a la vista.", "To store small things in a drawer or on show.", "box,storage box,box with lid,jewelry box,gift box,organizer,container", 3.0),
    "keychain": ("Para llaves, mochilas o como detalle.", "For keys, backpacks or as a small gift.", "keychain,keyring,key chain,gift,party favor,accessories,small print", 1.5),
    "bookend": ("Sujeta una fila de libros sin que se caigan.", "It keeps a row of books from falling over.", "bookend,bookends,book holder,shelf,library,home decor,reading", 3.5),
    "gear": ("Para mecanismos, maquetas y clases de tecnología.", "For mechanisms, models and classrooms.", "gear,spur gear,mechanical,gears,maker,education,spare part", 1.5),
    "bracket": ("Para fijar o sostener algo en su sitio.", "To fix or hold something in place.", "bracket,mount,holder,support,functional,maker,diy", 2.0),
    "adapter": ("Une dos piezas que no encajaban.", "It joins two parts that did not fit.", "adapter,coupler,connector,functional,maker,diy,spare part", 2.0),
    "tool_holder": ("Para tener las herramientas ordenadas y a la vista.", "It keeps tools tidy and in sight.", "tool holder,tool organizer,workshop,garage,tool storage,maker,functional", 3.0),
    "cutter": ("Para galletas, fondant o arcilla.", "For cookies, fondant or clay.", "cookie cutter,fondant cutter,clay cutter,baking,kitchen,party,polymer clay", 1.5),
    "game_piece": ("Para la mesa de juego.", "For the gaming table.", "board game,tabletop,game piece,dice,token,rpg,tabletop gaming", 2.0),
    "terrain": ("Para dioramas y mesas de juego.", "For dioramas and gaming tables.", "terrain,diorama,scenery,tabletop,wargame,miniature,rpg", 5.0),
    "figure": ("Figura para una estantería, un escritorio o para pintar.", "A figure for a shelf, a desk or to paint.", "figurine,sculpture,statue,home decor,shelf decor,collectible,gift", 4.0),
    "wall_art": ("Para colgar en la pared.", "To hang on the wall.", "wall art,wall decor,silhouette,2d art,home decor,room decor,line art", 2.5),
    "sign": ("Para una puerta, una mesa o una estantería.", "For a door, a table or a shelf.", "sign,plaque,door sign,decor,text,office,home decor", 2.0),
    "saucer": ("Recoge el agua de la maceta.", "It collects the water of the pot.", "plant saucer,planter,pot saucer,garden,house plant,drip tray,home", 1.5),
    "piece": ("", "", "3d print,maker,functional,design,home,gift,printable", 2.5),
}
WORDS = dict(x.split(":") for x in (
    "colmena:honeycomb duna:dune arco:arc nudo:knot faceta:faceted facetado:faceted facetada:faceted marea:tide onda:wave ola:wave vela:sail laberinto:maze liston:slat listones:slatted buho:owl lechuza:owl zorro:fox gato:cat perro:dog lobo:wolf "
    "oso:bear dragon:dragon pajaro:bird pez:fish ballena:whale mariposa:butterfly abeja:bee hoja:leaf hojas:leaves flor:flower rosa:rose arbol:tree bosque:forest montana:mountain luna:moon sol:sun estrella:star nube:cloud mar:sea roca:rock piedra:stone "
    "cristal:crystal espiral:spiral trenza:braid panal:honeycomb hexagono:hexagon hexagonal:hexagonal cuadrado:square cuadrada:square redondo:round redonda:round fino:fine fina:fine ancho:wide ancha:wide estrecho:narrow estrecha:narrow grande:large "
    "pequeno:small pequena:small mediano:medium mediana:medium mini:mini doble:double triple:triple simple:simple moderno:modern moderna:modern clasico:classic geometrico:geometric geometrica:geometric gotico:gothic antiguo:old mural:wall pared:wall mesa:desk "
    "escritorio:desk cocina:kitchen bano:bathroom jardin:garden cajon:drawer puerta:door casa:house castillo:castle torre:tower puente:bridge barco:ship coche:car tren:train avion:plane cohete:rocket corazon:heart calavera:skull craneo:skull mano:hand "
    "corona:crown espada:sword escudo:shield dado:dice dados:dice llave:key llaves:keys tornillo:screw cable:cable cables:cables movil:phone telefono:phone auriculares:headphone lapiz:pencil lapices:pencils libro:book libros:books reloj:clock taza:mug vaso:glass "
    "botella:bottle bandeja:bin caja:box tapa:lid base:base plato:saucer maceta:planter jarron:vase portavelas:tealight-holder lampara:lamp pantalla:shade gancho:hook clip:clip soporte:stand organizador:organiser posavasos:coaster engranaje:gear llavero:keychain "
    "figura:figure busto:bust juego:set papel:paper con:with y:and de: del: para:for sin:without la: el: los: las: un: una:").split() if ":" in x)
JOIN = {"de", "del", "la", "el", "los", "las", "con", "y", "para", "sin", "of", "the", "with", "and", "for", "a"}
ACCENTS = {"buho": "búho", "lampara": "lámpara", "movil": "móvil", "liston": "listón", "lapiz": "lápiz", "pequeno": "pequeño", "pequena": "pequeña", "montana": "montaña", "geometrico": "geométrico", "geometrica": "geométrica", "cajon": "cajón", "jarron": "jarrón",
           "gotico": "gótico", "clasico": "clásico", "arbol": "árbol", "pajaro": "pájaro", "corazon": "corazón", "craneo": "cráneo", "avion": "avión", "bano": "baño", "jardin": "jardín", "telefono": "teléfono", "dragon": "dragón", "hexagono": "hexágono"}


def comma(value: Any, digits: int = 1) -> str:
    text = f"{float(value):.{digits}f}"
    return (text.rstrip("0").rstrip(".") if "." in text else text).replace(".", ",")


def point(value: Any, digits: int = 1) -> str:
    return comma(value, digits).replace(",", ".")


def hours(seconds: float, lang: str = "es") -> str:
    minutes = int(round(seconds / 60 / 5) * 5) or 5
    h, m = divmod(minutes, 60)
    if lang == "es":
        return f"{h} h {m} min" if h and m else f"{h} h" if h else f"{m} min"
    return f"{h} h {m} min" if h and m else f"{h} h" if h else f"{m} min"


def size_text(size: Iterable[float], lang: str = "es") -> str:
    show = (lambda v: comma(round(v), 0) if v >= 20 else comma(v)) if lang == "es" else (lambda v: point(round(v), 0) if v >= 20 else point(v))
    return " × ".join(show(v) for v in size) + " mm"


# ---------------------------------------------------------------- title

def _words(name: str) -> list[str]:
    return re.findall(r"\d+(?:[.,x×]\d+)*(?:mm|cm)?|[^\W\d_]+", name)


FIRST = {"faceted", "tall", "wide", "narrow", "thin", "small", "large", "big", "round", "square", "mini", "low", "long", "short"}    # before the noun in English


def titles(facts: dict[str, Any]) -> tuple[str, str]:
    """The name with its accents and what it is, in both languages. A word nobody knows stays as the name of the design."""
    kind, found = facts["kind"], _words(facts["name"])
    flat = [plain(w).strip() for w in found]
    es = [ACCENTS.get(f, w.lower() if f in JOIN else w) for f, w in zip(flat, found)]
    es = [w if i and w.islower() is False and flat[i] not in WORDS else w.lower() if i and flat[i] in WORDS else w for i, w in enumerate(es)]
    spanish = " ".join(es).strip()
    spanish = spanish[:1].upper() + spanish[1:]
    core = {f for w in plain(kind["es"]).split() for f in (w, w.rstrip("s"))} - JOIN
    if kind["id"] not in ("piece", "figure") and not core & {f.rstrip("s") for f in flat} | (core & set(flat)):
        said = {plain(w).strip() for w in kind["en"].split()}                # «clip cable 6mm» is «sujetacables 6mm», not both
        own = [w for f, w in zip(flat, es) if f not in said and plain(WORDS.get(f) or "").strip() not in said]
        while own and plain(own[0]).strip() in JOIN:
            own.pop(0)
        spanish = " ".join([kind["es"][:1].upper() + kind["es"][1:], *own])
    if facts.get("assembled") and len(facts["files"]) == 2 and any("plato" in plain(f["name"]) or "saucer" in plain(f["name"]) for f in facts["files"]):
        spanish += " con plato"
    english_kind = [w.capitalize() for w in kind["en"].split()]
    drop = core | {plain(w).strip() for w in kind["en"].split()} | JOIN
    rest = []
    for f, w in zip(flat, found):
        if f in drop or f.rstrip("s") in drop:
            continue
        said = WORDS.get(f)
        if said == "" or (said and plain(said).strip() in " ".join(english_kind).lower()):
            continue
        rest.append((said or w).replace("-", " "))
    numbers = [r for r in rest if r[:1].isdigit()]
    names = sorted((r.capitalize() if r.islower() else r for r in rest if not r[:1].isdigit()), key=lambda r: r.lower() not in FIRST)
    if kind["id"] in ("piece", "figure"):
        english = " ".join([*names, *numbers]) or " ".join(english_kind)
    else:
        english = " ".join([*names, *english_kind, *numbers])
    if spanish.endswith("con plato"):
        english += " with Saucer"
    return spanish[:120], english[:120]


# ---------------------------------------------------------------- text

def _holds(facts: dict[str, Any]) -> tuple[str, str]:
    """What its hollows take, with their measure."""
    hollows, kind = facts.get("hollows") or [], facts["kind"]["id"]
    if not hollows:
        return "", ""
    wide = [2 * h["r"] for h in hollows]
    if kind == "planter":
        return f"El hueco tiene {comma(max(wide), 0)} mm de ancho y {comma(hollows[0]['top'] - hollows[0]['floor'], 0)} mm de fondo.", f"The opening is {point(max(wide), 0)} mm wide and {point(hollows[0]['top'] - hollows[0]['floor'], 0)} mm deep."
    if kind == "candle_holder":
        fits = max(wide) >= 38.2
        return f"El hueco mide {comma(max(wide))} mm" + (", para una vela de té normal (38 mm)." if fits else "."), f"The opening is {point(max(wide))} mm" + (", for a standard tealight (38 mm)." if fits else ".")
    if kind in ("pen_holder", "bin", "box", "tool_holder") and len(hollows) > 1:
        same = max(wide) - min(wide) < 2
        deep = [h["top"] - h["floor"] for h in hollows]
        return (f"Tiene {len(hollows)} huecos de {comma(min(wide), 0)}{'' if same else ' a ' + comma(max(wide), 0)} mm de ancho y hasta {comma(max(deep), 0)} mm de fondo.",
                f"It has {len(hollows)} compartments {point(min(wide), 0)}{'' if same else ' to ' + point(max(wide), 0)} mm wide and up to {point(max(deep), 0)} mm deep.")
    return f"Por dentro caben {comma(max(wide), 0)} mm de ancho y {comma(hollows[0]['top'] - hollows[0]['floor'], 0)} mm de alto.", f"Inside it is {point(max(wide), 0)} mm wide and {point(hollows[0]['top'] - hollows[0]['floor'], 0)} mm tall."


def _files(facts: dict[str, Any]) -> tuple[str, str]:
    files = facts["files"]
    formats = " y ".join(dict.fromkeys(f["format"].upper() for f in files))
    count = len(files)
    if count == 1:
        return f"Incluye el archivo {formats} y un 3MF con la pieza ya colocada para imprimir.", f"You get the {formats.replace(' y ', ' and ')} file and a 3MF with the piece already laid out to print."
    names = [re.sub(r"[_\-]+", " ", f["name"].rsplit(".", 1)[0]).strip() for f in files]
    listed = ", ".join(names[:-1]) + " y " + names[-1] if count <= 6 else ""
    return (f"Incluye {count} archivos {formats}" + (f" ({listed})" if listed else "") + " y un 3MF con todo colocado para imprimir.",
            f"You get {count} {formats.replace(' y ', ' and ')} files and a 3MF with everything laid out to print.")


def _print(facts: dict[str, Any]) -> tuple[str, str]:
    s, files = facts["settings"], facts["files"]
    turned = [f for f in files if f.get("turned")]
    es = "Se imprime sin soportes" if not facts["supports"] else "Necesita soportes"
    en = "It prints without supports" if not facts["supports"] else "It needs supports"
    if len(files) == 1:
        es += f", {files[0]['laid']['es']}." if turned else "." if facts["supports"] else ", tal como viene."
        en += f", {files[0]['laid']['en']}." if turned else "." if facts["supports"] else ", as it comes."
    else:
        es, en = es + ".", en + "."
    grams, time_es, time_en = max(1, round(facts["grams"])), hours(facts["seconds"], "es"), hours(facts["seconds"], "en")
    about_es, about_en = ("", "") if facts.get("source") == "slicer" else ("unos ", "about ")
    es += f" Con {s['material']}, capa de {comma(s['layer_mm'], 2)} mm y {s['infill_pct']} % de relleno son {about_es}{grams} g y {time_es}."
    en += f" In {s['material']} at {point(s['layer_mm'], 2)} mm layers and {s['infill_pct']}% infill it takes {about_en}{grams} g and {time_en}."
    return es, en


def describe(facts: dict[str, Any]) -> tuple[str, str]:
    kind = facts["kind"]
    use_es, use_en, _, _ = USES.get(kind["id"], USES["piece"])
    es_name, en_name = titles(facts)
    first_es = f"{es_name}. {use_es}".strip()
    first_en = f"{en_name}. {use_en}".strip()
    several = len(facts["files"]) > 1 and not facts.get("assembled")
    if several:
        sizes = [max(f["check"]["size_mm"]) for f in facts["files"]]
        size_es, size_en = f"Son {len(sizes)} piezas, la mayor de {size_text(max((f['check']['size_mm'] for f in facts['files']), key=max))}.", f"There are {len(sizes)} pieces, the largest {size_text(max((f['check']['size_mm'] for f in facts['files']), key=max), 'en')}."
    else:
        size_es, size_en = f"Mide {size_text(facts['size_mm'])}.", f"It measures {size_text(facts['size_mm'], 'en')}."
    holds, print_, files = _holds(facts), _print(facts), _files(facts)
    es = "\n\n".join(p for p in (first_es, " ".join(x for x in (size_es, holds[0]) if x), files[0], print_[0]) if p)
    en = "\n\n".join(p for p in (first_en, " ".join(x for x in (size_en, holds[1]) if x), files[1], print_[1]) if p)
    return es, en


def instructions(facts: dict[str, Any]) -> tuple[str, str]:
    """Step by step, for the text file that goes in the package."""
    s, files = facts["settings"], facts["files"]
    es = [f"Material: {s['material']}", f"Boquilla: {comma(s['nozzle_mm'], 2)} mm", f"Altura de capa: {comma(s['layer_mm'], 2)} mm", f"Paredes: {s['walls']}", f"Relleno: {s['infill_pct']} %"]
    en = [f"Material: {s['material']}", f"Nozzle: {point(s['nozzle_mm'], 2)} mm", f"Layer height: {point(s['layer_mm'], 2)} mm", f"Walls: {s['walls']}", f"Infill: {s['infill_pct']}%"]
    es, en = ["\n".join(es)], ["\n".join(en)]
    steps_es, steps_en = [], []
    for f in files:
        name = f["name"].rsplit(".", 1)[0]
        how_es, how_en = [f["laid"]["es"]], [f["laid"]["en"]]
        how_es.append("con soportes" if f["check"]["supports"] else "sin soportes")
        how_en.append("with supports" if f["check"]["supports"] else "no supports")
        if f["check"]["brim"]:
            how_es.append("con borde de 5 mm")
            how_en.append("with a 5 mm brim")
        steps_es.append(f"{name}: {', '.join(how_es)}. {max(1, round(f['print']['grams']))} g, {hours(f['print']['seconds'])}.")
        steps_en.append(f"{name}: {', '.join(how_en)}. {max(1, round(f['print']['grams']))} g, {hours(f['print']['seconds'], 'en')}.")
    es.append("\n".join(steps_es))
    en.append("\n".join(steps_en))
    es.append("El 3MF trae las piezas ya giradas y colocadas: ábrelo en tu laminador y elige tu impresora.")
    en.append("The 3MF has the pieces already turned and laid out: open it in your slicer and pick your printer.")
    notes = [x for f in files for x in f["check"]["findings"] if x["id"] in ("thin", "bodies") and x["level"] != "stop"]
    if notes:
        es.append("\n".join(dict.fromkeys(n["es"] + "." for n in notes)))
        en.append("\n".join(dict.fromkeys(n["en"] + "." for n in notes)))
    return "\n\n".join(es), "\n\n".join(en)


def tags(facts: dict[str, Any], limit: int = 20) -> list[str]:
    """Up to twenty in English, the ones people type: what it is first, then its design, then how it prints."""
    kind = facts["kind"]
    _, _, known, _ = USES.get(kind["id"], USES["piece"])
    _, english = titles(facts)
    own = [w.lower() for w in re.findall(r"[^\W\d_]{3,}", english) if w.lower() not in JOIN and plain(w).strip() not in plain(kind["en"]).split()]
    out = [*known.split(","), *own, *(f"{w} {kind['en']}" for w in own[:2] if kind["id"] != "piece")]
    out += ["no supports", "easy print"] if not facts["supports"] else []
    out += ["set"] if len(facts["files"]) > 2 else []
    out += ["small"] if max(facts["size_mm"]) < 45 else ["large"] if max(facts["size_mm"]) > 220 else []
    out += ["3d printable", "stl", "3mf", "3d model", "fdm", "pla", "home", "design", "maker", "printable", "gift idea", "decor", "functional print", "desk", "3d printing"]
    return list(dict.fromkeys(t.strip().lower()[:30] for t in out if t.strip()))[:limit]


# ---------------------------------------------------------------- price

def price(facts: dict[str, Any], sales: list[dict[str, Any]], policy: dict[str, Any] | None = None) -> dict[str, Any]:
    """A price for the file, with what it is based on: what similar pieces were sold for, or a starting point by kind; then
    the parts it brings. The same rule for a whole series, so two similar pieces cost the same."""
    policy = policy or {}
    currency = policy.get("currency") or "EUR"
    if policy.get("price"):
        value = Decimal(str(policy["price"]))
        return {"price": str(value.quantize(Decimal("0.01"))), "currency": currency, "es": "El precio que has puesto para toda la serie", "en": "The price you set for the whole series", "similar": 0}
    kind = facts["kind"]
    wanted = {w for w in plain(f"{kind['es']} {kind['en']}").split() if w not in JOIN and len(w) > 3} | {w for w in plain(" ".join(titles(facts))).split() if len(w) > 4}
    near = [Decimal(s["amount"]) for s in sales if s["currency"] == currency and wanted & set(plain(s["product"]).split()) and Decimal(s["amount"]) > 0]
    everything = [Decimal(s["amount"]) for s in sales if s["currency"] == currency and Decimal(s["amount"]) > 0]
    fee = Decimal(str(policy.get("fee_percent") or 0)) / 100
    base = Decimal(str(USES.get(kind["id"], USES["piece"])[3]))
    names = (kind["es"], kind["en"])
    if len(near) >= 3:
        middle = median(near) / (1 - fee)
        value, es, en = middle, f"Tus {len(near)} ventas parecidas dejaron {_money(min(near), max(near), currency, 'es')}", f"Your {len(near)} similar sales left {_money(min(near), max(near), currency, 'en')}"
    elif len(everything) >= 8:
        middle = median(everything) / (1 - fee)
        value, es, en = (middle + base) / 2, f"Entre lo que suele costar este tipo de pieza y lo que dejan tus ventas ({_money(median(everything), None, currency, 'es')} de media)", f"Between what this kind of piece usually costs and what your sales leave ({_money(median(everything), None, currency, 'en')} on average)"
    else:
        value, es, en = base, f"Punto de partida para {names[0]}: aún no hay ventas parecidas", f"Starting point for a {names[1]}: no similar sales yet"
    count = len(facts["files"])
    if count > 1:
        extra = min(Decimal(count - 1) * (Decimal("0.5") if facts.get("assembled") else Decimal("0.75")), Decimal(4))
        value += extra
        es, en = f"{es}; sube {_money(extra, None, currency, 'es')} por traer {count} archivos", f"{en}; {_money(extra, None, currency, 'en')} more for its {count} files"
    value *= Decimal(str(policy.get("factor") or 1))
    value = max((value * 2).quantize(Decimal(1), ROUND_HALF_UP) / 2, Decimal(str(policy.get("least") or 1)))
    return {"price": str(value.quantize(Decimal("0.01"))), "currency": currency, "es": es, "en": en, "similar": len(near)}


def _money(low: Decimal, high: Decimal | None, currency: str, lang: str) -> str:
    sign = {"EUR": "€", "USD": "$", "GBP": "£"}.get(currency, currency)
    show = (lambda v: f"{comma(v, 2)}") if lang == "es" else (lambda v: point(v, 2))
    if high is None or high == low:
        return f"{show(low)} {sign}"
    return f"entre {show(low)} y {show(high)} {sign}" if lang == "es" else f"between {show(low)} and {show(high)} {sign}"


# ---------------------------------------------------------------- all together

def write(facts: dict[str, Any], *, sales: list[dict[str, Any]] = (), policy: dict[str, Any] | None = None, licence: str = "personal") -> dict[str, Any]:
    if licence not in LICENCES:
        raise ValueError("licence: " + ", ".join(LICENCES))
    (es, en), (text_es, text_en), (how_es, how_en) = titles(facts), describe(facts), instructions(facts)
    cost = price(facts, list(sales), policy)
    return {"title": es, "title_en": en, "description": text_es, "description_en": text_en, "instructions": how_es, "instructions_en": how_en, "tags": tags(facts), "licence": licence,
            "price": cost["price"], "currency": cost["currency"], "price_why": {"es": cost["es"], "en": cost["en"]}}


# ---------------------------------------------------------------- with a model, checked

NUMBER = re.compile(r"\d+(?:[.,]\d+)?")
CLAIMS = re.compile(r"\b(best|perfect|unique|revolutionary|waterproof|food[- ]?safe|dishwasher|guaranteed|certified|mejor(?:es)? del|perfect[oa]s?|únic[oa]s?|revolucionari[oa]|impermeable|apt[oa] para alimentos|lavavajillas|garantizad[oa]|certificad[oa])\b", re.I)


def figures(facts: dict[str, Any], written: dict[str, Any]) -> set[float]:
    """Every number that is true of this piece: the measured ones and the ones of the plain text."""
    out: set[float] = set()

    def walk(value: Any) -> None:
        if isinstance(value, bool):
            return
        if isinstance(value, (int, float)):
            out.update({round(float(value), 2), float(round(float(value))), round(float(value), 1)})
        elif isinstance(value, dict):
            for v in value.values():
                walk(v)
        elif isinstance(value, (list, tuple)):
            for v in value:
                walk(v)
        elif isinstance(value, str) and len(value) < 6000:
            out.update(float(x.replace(",", ".")) for x in NUMBER.findall(value))
    walk({k: facts.get(k) for k in ("size_mm", "hollows", "grams", "seconds", "settings", "name")})
    walk([{k: f.get(k) for k in ("name",)} | {"size": f["check"]["size_mm"], "print": {k: f["print"].get(k) for k in ("grams", "layers")}} for f in facts["files"]])
    walk({k: written.get(k) for k in ("title", "title_en", "description", "description_en", "instructions", "instructions_en")})
    out |= {float(len(facts["files"])), 3.0, 1.0, 2.0}      # «3D», one, two
    return out


def problems(text: str, true: set[float]) -> list[str]:
    """What a text says that was not measured or cannot be promised."""
    said = [x for x in NUMBER.findall(re.sub(r"\b[23]D\b|3MF|4\.0", "", text)) if min((abs(float(x.replace(",", ".")) - t) for t in true), default=9) > 0.051]
    return [f"«{x}»" for x in dict.fromkeys(said)] + [f"«{m.group(0)}»" for m in CLAIMS.finditer(text)]


ASK = ("You write listings for 3D printable files. You get the facts measured on the piece and a plain draft. Rewrite title and description in Spanish from Spain and in English so that a buyer understands at a glance what it is, "
       "what it is for, what it includes and how it prints. Short sentences, concrete, no slogans, no exclamation marks, no emojis, no adjectives such as perfect, unique or amazing. Use only the figures given: never add a measure, a "
       "material property or a compatibility that is not in the facts. Three or four short paragraphs. Also twenty English search tags, lower case. If you are shown a photo, also list in seen any known character, franchise or brand it depicts, or an empty list. "
       'Answer only JSON: {"title": str, "title_en": str, "description": str, "description_en": str, "tags": [20 str], "seen": [str]}')


def better(facts: dict[str, Any], written: dict[str, Any], ask: Callable[[str, str, list[str]], str], photo: str = "") -> dict[str, Any]:
    """The same listing worded by a model. What does not hold with the facts is not taken, field by field, and ``left`` says why."""
    draft = {k: written[k] for k in ("title", "title_en", "description", "description_en", "tags")}
    lean = {k: facts.get(k) for k in ("name", "kind", "size_mm", "hollows", "assembled", "supports", "grams", "settings")} | {"print_time": hours(facts["seconds"], "en"), "files": [f["name"] for f in facts["files"]]}
    answer = ask(ASK, json.dumps({"facts": lean, "draft": draft}, ensure_ascii=False), [photo] if photo else [])
    found = re.search(r"\{.*\}", answer or "", re.S)
    try:
        data = json.loads(found.group(0)) if found else {}
    except ValueError:
        data = {}
    out, left, true = dict(written), [], figures(facts, written)
    for key, most in (("title", 120), ("title_en", 120), ("description", 4000), ("description_en", 4000)):
        text = str(data.get(key) or "").strip()
        if not text or len(text) > most:
            continue
        wrong = problems(text, true)
        if wrong:
            left.append({"field": key, "why": ", ".join(wrong[:4])})
        else:
            out[key] = text
    given = [str(t).strip().lower().lstrip("#")[:30] for t in data.get("tags") or [] if str(t).strip()]
    if len(given) >= 8:
        out["tags"] = list(dict.fromkeys([*given, *written["tags"]]))[:20]
    out["seen"] = [str(x)[:80] for x in data.get("seen") or []][:8]
    out["left"] = left
    out["worded"] = bool(data)
    return out
