#!/usr/bin/env python3
"""
Write enemies/enemytags.json: the wiki page, subfactions and size class of each unit in
enemies/enemydata.json.

Source: the Helldivers wiki (https://helldivers.wiki.gg/), fetched through the MediaWiki API:
  - the pages in Category:Enemies and in its faction categories (Automatons, Terminids, Illuminate)
  - Category:Subfactions, the list of subfactions (Jet Brigade, Predator Strain, ...)

Unit -> wiki page:
  1. A page with the unit name (e.g. "Spore Burst Hunter").
  2. PAGE_ALIASES (also mission pages of objectives, e.g. "Spore Lung" -> "Destroy Spore Lung").
  3. Jump and jetpack variants (e.g. "Trooper (Jump)") -> "Jet Brigade <base name>", if that page exists.
  4. A page with the base name, the part before " (" (e.g. "Berserker (Iron Fleet)" -> "Berserker").
Subfactions: the infobox faction when it is a subfaction, the page categories that name a subfaction
(e.g. "Predator Strain Terminids"), and subfaction names in the unit name.
Size: the infobox size (0 Small, 1 Medium, 2 Large, 3 Massive), else the Small/Medium/Large/Massive
Enemies category.
Zones: the wiki part name and the {{Anatomy Row}} images (front, side, rear, ...) of each zone,
  keyed by the zone index in damageable_zones (zone names repeat: "[unknown]").
  The site shows the wiki part name for zones the game data does not name ("[unknown]").
  Every anatomy table of the page that fits the unit is used, the best fit first (pages with tabs
  have one table per tab, e.g. "Intact" and "Armor Broken"); a row of a better table wins a tie.
  A zone gets the pictures of the wiki row with the same health and AV (the Main zone: the "Main" row).
  Of several such rows, the row with the fewest differences in the other fields wins, then the row
  whose part name shares the most words with the zone name (e.g. "left_leg" -> "Legs (2)") and has
  the fewest other words ("front_armor" -> "Front Armor", not "Front Top Armor"), then the
  row of the better table, then the row that fewer zones of the unit got (two "[unknown]" legs ->
  "Left Leg" and "Right Leg").
  For the word match, left/right also count as "side" and back as "rear".
  Some tables list a part twice: as it is ("Head Body") and as it is after an armor breaks
  ("Head Body (Broken Head Armor)"), with the same values. The game has one zone for both, so the
  zone gets the plain row and the pictures of both rows.
  The file stores thumbnail paths (THUMB_WIDTH px, relative to _meta.image_base); the pictures are not copied.
Units with no wiki page are listed in the report and left out of the file.

Run:
  python tools/enemy_tags_from_wiki.py                  # fetch from the wiki, write the file
  python tools/enemy_tags_from_wiki.py --dry-run        # report only
  python tools/enemy_tags_from_wiki.py --save-pages p.json / --pages-json p.json   # save or reuse the fetch
"""

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import wiki_anatomy_check as anatomy  # noqa: E402  same folder: anatomy table parsing and zone matching

API_URL = "https://helldivers.wiki.gg/api.php"
USER_AGENT = "supercalc-enemy-tags/1.0"
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_ENEMYDATA = os.path.join(HERE, "..", "enemies", "enemydata.json")
DEFAULT_OUTPUT = os.path.join(HERE, "..", "enemies", "enemytags.json")

PAGE_CATEGORIES = ["Enemies", "Automatons", "Terminids", "Illuminate"]
SIZES = {"0": "Small", "1": "Medium", "2": "Large", "3": "Massive"}
SIZE_CATEGORIES = {f"{label} Enemies": label for label in SIZES.values()}
# Unit name -> wiki page title, where the names differ.
# Objectives that have no enemy page use their mission page.
PAGE_ALIASES = {
    "AA Emplacement": "Anti-Air Emplacement",
    "Automaton Mortar Emplacement": "Mortar Emplacement",
    "Command Bunker": "Destroy Command Bunkers",
    "Spore Lung": "Destroy Spore Lung",
}
THUMB_WIDTH = 320
IMAGE_BASE = "https://helldivers.wiki.gg/images/"  # picture paths in the file are relative to this
IMAGE_KEYS = ["front_image", "side_image", "rear_image", "left_image", "right_image", "bottom_image"]
JET_VARIANT = re.compile(r"\((?:[^)]*\b)?(?:jump|jumppack|jetpack)\b", re.I)


def api(**params: Any) -> dict:
    params.update(format="json", formatversion=2)
    req = urllib.request.Request(f"{API_URL}?{urllib.parse.urlencode(params)}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.load(res)


def fetch() -> dict:
    """Return {"pages": {title: {"text", "cats"}}, "subfactions": [titles]}."""
    pages: Dict[str, dict] = {}
    for category in PAGE_CATEGORIES:
        cont: Dict[str, Any] = {}
        while True:
            res = api(action="query", generator="categorymembers", gcmtitle=f"Category:{category}", gcmtype="page",
                      gcmlimit=50, prop="revisions|categories", rvprop="content", rvslots="main", cllimit=500, **cont)
            for p in res.get("query", {}).get("pages", []):
                entry = pages.setdefault(p["title"], {"text": "", "cats": []})
                if "revisions" in p:
                    entry["text"] = p["revisions"][0]["slots"]["main"]["content"]
                cats = {c["title"].split(":", 1)[1] for c in p.get("categories", [])}
                entry["cats"] = sorted(set(entry["cats"]) | cats)
            if "continue" not in res:
                break
            cont = res["continue"]
    # Alias pages outside the enemy categories (mission pages)
    extra = sorted(set(PAGE_ALIASES.values()) - set(pages))
    if extra:
        res = api(action="query", titles="|".join(extra), prop="revisions|categories", rvprop="content",
                  rvslots="main", cllimit=500)
        for p in res["query"]["pages"]:
            if "revisions" in p:
                pages[p["title"]] = {"text": p["revisions"][0]["slots"]["main"]["content"],
                                     "cats": sorted(c["title"].split(":", 1)[1] for c in p.get("categories", []))}
    members = api(action="query", list="categorymembers", cmtitle="Category:Subfactions", cmtype="page",
                  cmlimit=500)["query"]["categorymembers"]
    return {"pages": pages, "subfactions": sorted(m["title"] for m in members)}


def infobox_field(text: str, name: str) -> str:
    m = re.search(rf"^\s*\|\s*{name}\s*=(.*)$", text, re.M)
    return m.group(1).strip() if m else ""


def base_name(unit: str) -> str:
    return unit.split(" (")[0]


def find_page(unit: str, titles: Dict[str, str]) -> Optional[str]:
    base = base_name(unit)
    candidates = [unit, PAGE_ALIASES.get(unit, ""), PAGE_ALIASES.get(base, "")]
    if JET_VARIANT.search(unit):
        candidates.append(f"Jet Brigade {base}")
    candidates.append(base)
    for c in candidates:
        if c and c.lower() in titles:
            return titles[c.lower()]
    return None


WORD_SYNONYMS = {"left": "side", "right": "side", "back": "rear"}


def name_words(text: str) -> set:
    words = re.findall(r"[a-z]+", text.lower())
    words = {w[:-1] if w.endswith("s") and len(w) > 3 else w for w in words}
    return words | {WORD_SYNONYMS[w] for w in words if w in WORD_SYNONYMS}


BROKEN_NOTE = re.compile(r"\s*\(broken [^)]*\)\s*$", re.I)


def plain_part(part: str) -> str:
    """The part name without a "(Broken ... Armor)" note."""
    return BROKEN_NOTE.sub("", part).strip()


def zone_rows(unit_data: dict, page_text: str) -> Dict[str, dict]:
    """Return {zone index: {"part": wiki part name, "images": [file names]}} for one unit."""
    tables = [[(anatomy.wiki_row(p), p) for p in rows] for _, rows in anatomy.parse_tables(page_text)]
    if not tables:
        return {}
    scored = sorted(((anatomy.score([r for r, _ in t], unit_data), n, t) for n, t in enumerate(tables)),
                    key=lambda x: (-x[0], x[1]))
    fitting = [t for score, _, t in scored if score >= anatomy.MIN_SCORE]
    if not fitting:
        return {}
    rows = [row for t in fitting for row in t]
    table_rank = [rank for rank, t in enumerate(fitting) for _ in t]
    out = {}
    used: Dict[int, int] = {}  # wiki row -> zones that got it
    for index, zone in enumerate(unit_data.get("damageable_zones", [])):
        name = zone.get("zone_name", "")
        is_main = name == "Main"
        if is_main:
            candidates = [n for n, (r, _) in enumerate(rows) if anatomy.is_main_row(r)]
        else:
            candidates = [n for n, (r, _) in enumerate(rows) if not anatomy.is_main_row(r) and anatomy.core_match(r, zone)]
        if not candidates:
            continue
        # A part listed as it is and again with a "(Broken ...)" note (or twice by the same name):
        # keep the plain row; the others give their pictures to it
        twins: Dict[int, List[int]] = {}
        for n in sorted(candidates, key=lambda n: (rows[n][0]["part"] != plain_part(rows[n][0]["part"]), n)):
            same = [m for m in twins if plain_part(rows[m][0]["part"]) == plain_part(rows[n][0]["part"])
                    and anatomy.field_diffs(rows[m][0], zone, is_main) == anatomy.field_diffs(rows[n][0], zone, is_main)]
            if same:
                twins[same[0]].append(n)
            else:
                twins[n] = []
        candidates = list(twins)
        words = name_words(name)
        best = min(candidates, key=lambda n: (len(anatomy.field_diffs(rows[n][0], zone, is_main)),
                                              -len(words & name_words(rows[n][0]["part"])),
                                              len(name_words(plain_part(rows[n][0]["part"])) - words),
                                              min(table_rank[m] for m in [n, *twins[n]]),
                                              used.get(n, 0)))
        used[best] = used.get(best, 0) + 1
        row, params = rows[best]
        images = []
        for n in [best, *twins[best]]:
            for k in IMAGE_KEYS:
                image = anatomy.clean_text(rows[n][1].get(k, ""))
                if image and image not in images and "placeholder" not in image.lower():
                    images.append(image)
        out[str(index)] = {"part": row["part"], **({"images": images} if images else {})}
    return out


def image_urls(files: List[str]) -> Dict[str, str]:
    """Wiki file name -> thumbnail URL."""
    urls = {}
    for i in range(0, len(files), 50):
        chunk = files[i:i + 50]
        res = api(action="query", titles="|".join("File:" + f for f in chunk), prop="imageinfo",
                  iiprop="url", iiurlwidth=THUMB_WIDTH)
        norm = {n["to"]: n["from"] for n in res["query"].get("normalized", [])}
        for p in res["query"]["pages"]:
            info = (p.get("imageinfo") or [{}])[0]
            url = info.get("thumburl") or info.get("url")
            if url:
                urls[norm.get(p["title"], p["title"])[5:]] = url
    return urls


def unit_tags(unit: str, page: Optional[dict], subfactions: List[str]) -> dict:
    found: List[str] = []

    def add(name: str) -> None:
        if name in subfactions and name not in found:
            found.append(name)

    size = None
    if page:
        add(infobox_field(page["text"], "faction"))
        for cat in page["cats"]:
            add(re.sub(r" (Terminids|Automatons|Illuminate)$", "", cat))
        size = SIZES.get(infobox_field(page["text"], "size")[:1])
        if size is None:
            size = next((SIZE_CATEGORIES[c] for c in page["cats"] if c in SIZE_CATEGORIES), None)
    for name in subfactions:
        if name.lower() in unit.lower():
            add(name)
    return {"subfactions": found, "size": size}


def build(enemydata: dict, wiki: dict) -> tuple:
    pages = wiki["pages"]
    titles = {t.lower(): t for t in pages}
    out: Dict[str, Dict[str, dict]] = {}
    missing = []
    for faction, units in enemydata.items():
        if faction.startswith("_"):
            continue
        for unit in units:
            title = find_page(unit, titles)
            if title is None:
                missing.append(f"{faction}/{unit}")
                continue
            entry = {"page": title, **unit_tags(unit, pages[title], wiki["subfactions"]),
                     "zones": zone_rows(units[unit], pages[title]["text"])}
            out.setdefault(faction, {})[unit] = {k: v for k, v in entry.items() if v}
    return out, missing


def add_image_urls(tags: dict, wiki: dict) -> List[str]:
    """Replace image file names with thumbnail URLs. Return the files the wiki does not have."""
    files = sorted({f for units in tags.values() for t in units.values()
                    for z in t.get("zones", {}).values() for f in z.get("images", [])})
    urls = wiki.setdefault("image_urls", {})
    todo = [f for f in files if f not in urls]
    if todo:
        urls.update(image_urls(todo))
    for units in tags.values():
        for t in units.values():
            for z in t.get("zones", {}).values():
                if "images" in z:
                    z["images"] = [urls[f].removeprefix(IMAGE_BASE) for f in z["images"] if f in urls]
    return [f for f in files if f not in urls]


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--enemydata", default=DEFAULT_ENEMYDATA)
    ap.add_argument("-o", "--output", default=DEFAULT_OUTPUT)
    ap.add_argument("--pages-json", help="Use pages saved with --save-pages instead of fetching")
    ap.add_argument("--save-pages", help="Save the fetched pages (and picture URLs) to this file")
    ap.add_argument("--dry-run", action="store_true", help="Report only, write nothing")
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    with open(args.enemydata, encoding="utf-8") as f:
        enemydata = json.load(f)
    if args.pages_json:
        with open(args.pages_json, encoding="utf-8") as f:
            wiki = json.load(f)
    else:
        wiki = fetch()
    tags, missing = build(enemydata, wiki)
    no_file = add_image_urls(tags, wiki)
    if args.save_pages:
        with open(args.save_pages, "w", encoding="utf-8") as f:
            json.dump(wiki, f)
    total = sum(len(u) for u in tags.values())
    grouped = sum(1 for u in tags.values() for t in u.values() if t.get("subfactions"))
    sized = sum(1 for u in tags.values() for t in u.values() if t.get("size"))
    print(f"Wiki pages: {len(wiki['pages'])}, subfactions: {', '.join(wiki['subfactions'])}")
    print(f"Units with a wiki page: {total}; with a subfaction: {grouped}; with a size: {sized}")
    zones = sum(1 for u in tags.values() for t in u.values() for z in t.get("zones", {}).values() if z.get("images"))
    matched = sum(len(t.get("zones", {})) for u in tags.values() for t in u.values())
    unknown = [(f, n, i) for f, us in enemydata.items() if not f.startswith("_") for n, u in us.items()
               for i, z in enumerate(u.get("damageable_zones", [])) if z.get("zone_name") == "[unknown]"]
    named = sum(1 for f, n, i in unknown if str(i) in tags.get(f, {}).get(n, {}).get("zones", {}))
    all_zones = sum(len(u.get("damageable_zones", [])) for f, us in enemydata.items() if not f.startswith("_")
                    for u in us.values())
    print(f"Zones matched to a wiki part: {matched} of {all_zones}; with pictures: {zones}")
    print(f"[unknown] zones with a wiki part name: {named} of {len(unknown)}")
    if no_file:
        print(f"Picture files not on the wiki: {', '.join(no_file)}")
    if missing:
        print(f"Units with no wiki page ({len(missing)}):")
        for m in missing:
            print(f"  {m}")
    if args.dry_run:
        return 0
    doc = {"_meta": {"source": "helldivers.wiki.gg Category:Enemies, Category:Subfactions, {{Anatomy Row}} images",
                     "image_base": IMAGE_BASE}, **tags}
    with open(args.output, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False, sort_keys=True)
        f.write("\n")
    print(f"Wrote {args.output}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
