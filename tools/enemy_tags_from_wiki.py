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
            entry = {"page": title, **unit_tags(unit, pages[title], wiki["subfactions"])}
            out.setdefault(faction, {})[unit] = {k: v for k, v in entry.items() if v}
    return out, missing


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--enemydata", default=DEFAULT_ENEMYDATA)
    ap.add_argument("-o", "--output", default=DEFAULT_OUTPUT)
    ap.add_argument("--pages-json", help="Use pages saved with --save-pages instead of fetching")
    ap.add_argument("--save-pages", help="Save the fetched pages to this file")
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
    if args.save_pages:
        with open(args.save_pages, "w", encoding="utf-8") as f:
            json.dump(wiki, f)

    tags, missing = build(enemydata, wiki)
    total = sum(len(u) for u in tags.values())
    grouped = sum(1 for u in tags.values() for t in u.values() if t.get("subfactions"))
    sized = sum(1 for u in tags.values() for t in u.values() if t.get("size"))
    print(f"Wiki pages: {len(wiki['pages'])}, subfactions: {', '.join(wiki['subfactions'])}")
    print(f"Units with a wiki page: {total}; with a subfaction: {grouped}; with a size: {sized}")
    if missing:
        print(f"Units with no wiki page ({len(missing)}):")
        for m in missing:
            print(f"  {m}")
    if args.dry_run:
        return 0
    doc = {"_meta": {"source": "helldivers.wiki.gg Category:Enemies, Category:Subfactions"}, **tags}
    with open(args.output, "w", encoding="utf-8", newline="\n") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False, sort_keys=True)
        f.write("\n")
    print(f"Wrote {args.output}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
