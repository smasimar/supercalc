#!/usr/bin/env python3
"""
Compare enemies/enemydata.json with the anatomy tables on the Helldivers wiki.

Source: every wiki page that uses {{Anatomy Row}} (enemy pages, some objectives and stratagems).
Each {{Anatomy Table}} is one wiki table. A page with a <tabber> has one table per tab
(e.g. Voteless: Light / Heavy). The pages are fetched through the MediaWiki API and are not stored.

Wiki table -> unit:
  1. Units whose base name (the part before " (") equals the page title.
  2. If none of them fits well, any unit in enemydata.json ("by stats"), but only for tables with
     at least MIN_ROWS_BY_STATS rows, all of them found. Stratagem pages (title with "/") never use this.
  The unit with the most wiki rows found by (health, AV) wins. The report shows the match score.

Wiki row -> zone: the zones of the unit with the same health and AV. Of these, the zone with the
fewest field differences wins. "health = Main" is health -1 (the zone uses main health).
Compared fields: durability (Dur%), percent_to_main (ToMain%), dmg_cap_main (MainCap),
bleed (Con), fatal (IsFatal), exdr (explosive damage reduction, see below).
exdr on the wiki is the reduction of explosive damage to the part itself: 1 - ExMult, or 100% when
explosions do not hit the part (ExTarget "Main") on a zone that is not Main.
The wiki is maintained by hand and has display names, so treat the report as a list of things to check.

Run:
  python tools/wiki_anatomy_check.py                       # fetch from the wiki, print the report
  python tools/wiki_anatomy_check.py --save-pages p.json   # also save the fetched pages
  python tools/wiki_anatomy_check.py --pages-json p.json   # use saved pages
  python tools/wiki_anatomy_check.py --json report.json    # also write the report as JSON
"""

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

API_URL = "https://helldivers.wiki.gg/api.php"
USER_AGENT = "supercalc-anatomy-check/1.0"
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_ENEMYDATA = os.path.join(HERE, "..", "enemies", "enemydata.json")

# A wiki table with fewer rows found than this is reported as "no matching unit".
MIN_SCORE = 0.5
MIN_ROWS_BY_STATS = 4
FLOAT_TOLERANCE = 0.005

# Wiki page title -> unit base name, where the names differ.
# A title that ends with a unit base name (e.g. "Jet Brigade Devastator") also matches that unit.
PAGE_ALIASES = {
    "Anti-Air Emplacement": "AA Emplacement",
    "Mortar Emplacement": "Automaton Mortar Emplacement",
}


# ---------- wiki ----------

def api(**params: Any) -> dict:
    params.update(format="json", formatversion=2)
    req = urllib.request.Request(f"{API_URL}?{urllib.parse.urlencode(params)}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as res:
        return json.load(res)


def fetch_pages() -> Dict[str, dict]:
    """Return {title: {"ts": timestamp, "text": wikitext}} for every article that uses {{Anatomy Row}}."""
    titles: List[str] = []
    cont: Dict[str, str] = {}
    while True:
        r = api(action="query", list="embeddedin", eititle="Template:Anatomy Row", eilimit=500, einamespace=0, **cont)
        titles += [p["title"] for p in r["query"]["embeddedin"]]
        if "continue" not in r:
            break
        cont = {"eicontinue": r["continue"]["eicontinue"]}
    pages: Dict[str, dict] = {}
    for i in range(0, len(titles), 50):
        r = api(action="query", prop="revisions", rvprop="content|timestamp", rvslots="main", titles="|".join(titles[i:i + 50]))
        for p in r["query"]["pages"]:
            rev = p["revisions"][0]
            pages[p["title"]] = {"ts": rev["timestamp"], "text": rev["slots"]["main"]["content"]}
    return pages


TAB_RE = re.compile(r"^\|-\|\s*(.*?)\s*=\s*$", re.M)
ROW_RE = re.compile(r"\{\{\s*Anatomy Row(.*?)\n\s*\}\}", re.S)
PARAM_RE = re.compile(r"^\s*\|\s*([a-z_0-9]+)\s*=(.*)$", re.M)


def clean_text(value: str) -> str:
    value = re.sub(r"<br\s*/?>", " ", value, flags=re.I)
    value = re.sub(r"<[^>]+>|\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", lambda m: m.group(1) or "", value)
    return re.sub(r"\s+", " ", value).strip()


def parse_tables(text: str) -> List[Tuple[Optional[str], List[Dict[str, str]]]]:
    """Return [(tab label or None, [row params])] for each {{Anatomy Table}} on a page."""
    tables = []
    starts = [m.start() for m in re.finditer(r"\{\{\s*Anatomy Table", text)]
    for n, start in enumerate(starts):
        end = starts[n + 1] if n + 1 < len(starts) else len(text)
        tabs = [m for m in TAB_RE.finditer(text, 0, start)]
        tab = clean_text(tabs[-1].group(1)) if tabs and "<tabber>" in text[:start] else None
        rows = [{k: v.strip() for k, v in PARAM_RE.findall(m.group(1))} for m in ROW_RE.finditer(text, start, end)]
        if rows:
            tables.append((tab, rows))
    return tables


def number(value: str) -> Optional[float]:
    m = re.match(r"\s*(-?[\d,]*\.?\d+)", value or "")
    return float(m.group(1).replace(",", "")) if m else None


def percent(value: str) -> Optional[float]:
    n = number(value)
    return None if n is None or "%" not in (value or "") else n / 100


def yes_no(value: str) -> Optional[bool]:
    v = clean_text(value or "").lower()
    if v.startswith("yes"):
        return True
    if v.startswith("no"):
        return False
    return None


def wiki_row(params: Dict[str, str]) -> dict:
    health_text = clean_text(params.get("health", ""))
    bleed = clean_text(params.get("bleed", ""))
    exdr = percent(params.get("exdr", ""))
    return {
        "part": clean_text(params.get("part_name", "")),
        "health": -1.0 if health_text.lower() == "main" else number(health_text),
        "AV": number(params.get("av", "")),
        "Dur%": percent(params.get("durability", "")),
        "ToMain%": percent(params.get("percent_to_main", "")),
        "MainCap": {True: 1, False: 0, None: None}[yes_no(params.get("dmg_cap_main", ""))],
        "Con": 0.0 if bleed.lower() == "none" else number(bleed),
        "IsFatal": yes_no(params.get("fatal", "")),
        "ExDR": exdr,
    }


# ---------- comparison ----------

COMPARED = ["Dur%", "ToMain%", "MainCap", "Con", "IsFatal", "ExDR"]


def our_value(zone: dict, field: str, is_main: bool) -> Any:
    if field == "IsFatal":
        return zone.get("IsFatal", False)
    if field == "ExDR":
        if "ExMult" not in zone:
            return None
        if not is_main and zone.get("ExTarget") == "Main":
            return 1.0
        return round(1 - zone["ExMult"], 4)
    return zone.get(field)


def same(a: Any, b: Any) -> bool:
    if isinstance(a, bool) or isinstance(b, bool):
        return bool(a) == bool(b)
    return abs(float(a) - float(b)) <= FLOAT_TOLERANCE


def field_diffs(row: dict, zone: dict, is_main: bool) -> Dict[str, Tuple[Any, Any]]:
    diffs = {}
    for f in COMPARED:
        if is_main and f in ("ToMain%", "MainCap", "IsFatal"):
            continue
        wiki = row[f]
        if wiki is None:
            continue
        ours = our_value(zone, f, is_main)
        if ours is None or not same(wiki, ours):
            diffs[f] = (wiki, ours)
    return diffs


def core_match(row: dict, zone: dict) -> bool:
    return (row["health"] is not None and row["AV"] is not None
            and same(row["health"], zone.get("health", 0)) and same(row["AV"], zone.get("AV", 0)))


def is_main_row(row: dict) -> bool:
    return row["part"].lower() == "main"


def score(rows: List[dict], unit: dict) -> float:
    usable = [r for r in rows if r["health"] is not None and r["AV"] is not None]
    if not usable:
        return 0.0
    zones = unit.get("damageable_zones", [])
    found = sum(1 for r in usable if any(core_match(r, z) for z in zones))
    return found / len(usable)


def compare_table(rows: List[dict], unit: dict) -> dict:
    zones = unit.get("damageable_zones", [])
    used = set()
    result = {"diffs": [], "not_found": []}
    for r in rows:
        if r["health"] is None or r["AV"] is None:
            result["not_found"].append({"part": r["part"], "reason": "health or AV is not a number"})
            continue
        candidates = [i for i, z in enumerate(zones) if core_match(r, z)]
        if not candidates:
            result["not_found"].append({"part": r["part"], "health": r["health"], "AV": r["AV"]})
            continue
        def diffs_for(i: int) -> Dict[str, Tuple[Any, Any]]:
            return field_diffs(r, zones[i], is_main_row(r) or zones[i].get("zone_name") == "Main")
        best = min(candidates, key=lambda i: (len(diffs_for(i)), i in used))
        used.update(candidates)
        diffs = diffs_for(best)
        if diffs:
            result["diffs"].append({"part": r["part"], "zone": zones[best].get("zone_name"),
                                    "fields": {f: {"wiki": w, "ours": o} for f, (w, o) in diffs.items()}})
    result["zones_without_row"] = sorted({z.get("zone_name", "?") for i, z in enumerate(zones) if i not in used})
    return result


def is_enemy_page(text: str) -> bool:
    return re.search(r"\{\{\s*Infobox Enemy", text) is not None


def base_name(name: str) -> str:
    return name.split(" (", 1)[0]


def run(pages: Dict[str, dict], enemydata: dict) -> dict:
    units = {n: u for f, us in enemydata.items() if f != "_meta" and isinstance(us, dict) for n, u in us.items()}
    report = {"tables": [], "no_match": [], "other_pages": 0, "units_without_table": []}
    matched_units = set()
    for title in sorted(pages):
        for tab, raw_rows in parse_tables(pages[title]["text"]):
            rows = [wiki_row(p) for p in raw_rows]
            label = f"{title} [{tab}]" if tab else title
            target = PAGE_ALIASES.get(title, title)
            by_name = [n for n in units if base_name(n) == target or target.endswith(" " + base_name(n))]
            best = max(by_name, key=lambda n: (score(rows, units[n]), -len(n))) if by_name else None
            best_score = score(rows, units[best]) if best else 0.0
            by_stats = False
            usable = sum(1 for r in rows if r["health"] is not None and r["AV"] is not None)
            if best_score < MIN_SCORE and "/" not in title and usable >= MIN_ROWS_BY_STATS:
                alt = max(units, key=lambda n: (score(rows, units[n]), -len(n)))
                if score(rows, units[alt]) == 1.0:
                    best, best_score, by_stats = alt, 1.0, True
            if best is None or best_score < MIN_SCORE:
                if not is_enemy_page(pages[title]["text"]):
                    report["other_pages"] += 1
                    continue
                report["no_match"].append({"table": label, "rows": len(rows), "best": best, "score": round(best_score, 2)})
                continue
            matched_units.add(best)
            entry = {"table": label, "unit": best, "score": round(best_score, 2), "by_stats": by_stats,
                     "edited": pages[title]["ts"]}
            entry.update(compare_table(rows, units[best]))
            report["tables"].append(entry)
    report["units_without_table"] = sorted(n for n in units if n not in matched_units)
    return report


# ---------- output ----------

def fmt(v: Any) -> str:
    if isinstance(v, bool) or v is None:
        return str(v)
    return f"{v:g}"


def print_report(report: dict, show_ok: bool) -> None:
    tables = report["tables"]
    clean = [t for t in tables if not t["diffs"] and not t["not_found"]]
    print(f"Wiki tables matched to a unit: {len(tables)} ({len(clean)} with no differences)")
    for t in tables:
        if not show_ok and t in clean:
            continue
        how = ", by stats" if t["by_stats"] else ""
        print(f"\n## {t['table']} -> {t['unit']}  (rows found {t['score']:.0%}, wiki edit {t['edited'][:10]}{how})")
        for d in t["diffs"]:
            fields = ", ".join(f"{f} wiki {fmt(v['wiki'])} / ours {fmt(v['ours'])}" for f, v in d["fields"].items())
            print(f"  ~ {d['part']} [{d['zone']}]: {fields}")
        for n in t["not_found"]:
            extra = n.get("reason") or f"health {fmt(n['health'])}, AV {fmt(n['AV'])}"
            print(f"  - {n['part']}: no zone with {extra}")
        if t["zones_without_row"]:
            print(f"  + zones not on the wiki: {', '.join(t['zones_without_row'])}")
    print(f"\n## Enemy tables with no matching unit ({len(report['no_match'])})")
    for n in report["no_match"]:
        best = f", best {n['best']} {n['score']:.0%}" if n["best"] else ""
        print(f"  {n['table']} ({n['rows']} rows{best})")
    print(f"  (tables on pages that are not enemy pages, skipped: {report['other_pages']})")
    print(f"\n## Units with no wiki table ({len(report['units_without_table'])})")
    for n in report["units_without_table"]:
        print(f"  {n}")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--enemydata", default=DEFAULT_ENEMYDATA)
    ap.add_argument("--pages-json", help="use saved pages instead of the wiki")
    ap.add_argument("--save-pages", help="save the fetched pages to this file")
    ap.add_argument("--json", help="also write the report as JSON to this file")
    ap.add_argument("--all", action="store_true", help="also list tables with no differences")
    args = ap.parse_args()

    if args.pages_json:
        with open(args.pages_json, encoding="utf-8") as f:
            pages = json.load(f)
    else:
        pages = fetch_pages()
        if args.save_pages:
            with open(args.save_pages, "w", encoding="utf-8") as f:
                json.dump(pages, f)
    with open(args.enemydata, encoding="utf-8") as f:
        enemydata = json.load(f)

    report = run(pages, enemydata)
    if args.json:
        with open(args.json, "w", encoding="utf-8") as f:
            json.dump(report, f, indent=1)
    sys.stdout.reconfigure(encoding="utf-8")
    print_report(report, args.all)
    return 0


if __name__ == "__main__":
    sys.exit(main())
