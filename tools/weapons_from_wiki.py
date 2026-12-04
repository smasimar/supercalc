#!/usr/bin/env python3
"""
Update weapons/weapondata.csv from the Helldivers wiki attack data.

Source: the JSON modules that feed the attack tables on the wiki weapon pages
  - Module:Decodedata-Attacks/weapons data.json     (primaries, secondaries, grenades, support weapons)
  - Module:Decodedata-Attacks/stratagems data.json  (stratagems and their weapons: sentries, exosuits, ...)
Fallback: some pages (e.g. the E/AT-12 and E/MG-101 emplacements) use the {{Attack Data}} template,
which reads older modules in another format:
  - Module:Decodedata-Attacks/new gear.json, stratagemdata.json, data.json
Their weapons are used only for rows that the two main modules do not cover ("L:" keys).
All modules are fetched through the MediaWiki API. They are not stored in the repo.

The CSV is the source of truth for the labels: Type, Sub, Code, Name and the choice of attack rows.
This script fills the numbers of each row from the wiki:
  RPM (only where the row already has one), DMG, DUR, AP, DF, ST, PF, Status.

Row -> wiki weapon:
  1. Name is a wiki stratagem (e.g. "EAGLE AIRSTRIKE")       -> that stratagem
  2. Name is in WEAPON_KEYS                                   -> that wiki weapon
  3. Code equals the id of exactly one wiki weapon            -> that weapon (weapons data wins over
                                                                 stratagem weapons with the same id)
Row -> wiki attack: "Atk Name" is the wiki attack name. A trailing " xN" is a hit count note
(pellets, sub-munitions) and is ignored for the lookup.

Special rows:
  - CHARGED rows use the weapon's highest charge damage multiplier on projectiles (Railgun unsafe,
    Epoch charged). Explosions are not scaled by charge.
  - MULTIPLY_BY_COUNT rows multiply DMG and DUR by the " xN" count (Variable volley and total).
  - KEEP_STATUS rows keep their Status text.
Rows that cannot be resolved are kept as they are and listed in the report.

Run:
  python tools/weapons_from_wiki.py                 # fetch from the wiki, update the CSV in place
  python tools/weapons_from_wiki.py --dry-run       # report only
  python tools/weapons_from_wiki.py --weapons-json w.json --stratagems-json s.json   # use saved API responses
"""

import argparse
import csv
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

API_URL = "https://helldivers.wiki.gg/api.php"
WEAPONS_MODULE = "Module:Decodedata-Attacks/weapons data.json"
STRATAGEMS_MODULE = "Module:Decodedata-Attacks/stratagems data.json"
LEGACY_MODULES = {
    "new_gear": "Module:Decodedata-Attacks/new gear.json",
    "stratagemdata": "Module:Decodedata-Attacks/stratagemdata.json",
    "data": "Module:Decodedata-Attacks/data.json",
}
USER_AGENT = "supercalc-weapon-data-sync/1.0"

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_CSV = os.path.join(HERE, "..", "weapons", "weapondata.csv")
DEFAULT_META = os.path.join(HERE, "..", "weapons", "weapondata.meta.json")

COLUMNS = ["Type", "Sub", "Code", "Name", "RPM", "Atk Type", "Atk Name", "DMG", "DUR", "AP", "DF", "ST", "PF", "Status"]

# CSV Name -> wiki weapon key ("W:" weapons data, "SW:" stratagem weapon, "ST:" stratagem),
# for rows whose Code does not identify the wiki weapon.
WEAPON_KEYS: Dict[str, str] = {
    "Patriot Exosuit (MG)": "SW:PATRIOT EXOSUIT HMG",
    "Patriot Exosuit (Missile)": "SW:PATRIOT EXOSUIT MISSILE LAUNCHER",
    "Emancipator Exosuit (AC)": "SW:EMANCIPATOR EXOSUIT LEFT AUTOCANNON",
    "Lumberer Exosuit (AT Cannon)": "SW:LUMBERER ANTI TANK CANNON",
    "Lumberer Exosuit (Flamethrower)": "SW:LUMBERER FLAMETHROWER",
    "Breakthrough (Scattergun)": "SW:BREAKTHROUGH SCATTERGUN",
    "Bastion MK XVI (Cannon)": "SW:SWP_BASTION MK XVI",
    "Bastion MK XVI (HMG)": "SW:SWP_BASTION MK XVIII",
    "Maelstrom (HMG)": "SW:SWP_MAELSTROM",
    "Maelstrom (Launcher)": "SW:SWP_MAELSTROMIII",
    "Gunner FRV": "SW:SWP_HEAVY MACHINE GUN",
    "Supply FRV": "SW:SWP_SUPPLY FRV",
    "Incinerator FRV": "SW:SWP_CREMATOR",
    "EAGLE STRAFING RUN": "SW:SWP_EAGLE STRAFING RUN",
    "One-Two (UBGL)": "W:Underbarrel_AR/GL-21 ONE-TWO 0",
    "Arbitrator (UBSG)": "W:Underbarrel_AR-11 ARBITRATOR 0",
    "Stoker (Flamer)": "W:Underbarrel_SMG/FLAM-34 STOKER 0",
    "Trident": "W:LAS-13 TRIDENT",
    "SOCOM Pistol": "W:M6C/SOCOM PISTOL",
}

# Wiki entries left out of the CSV on purpose (not listed as missing).
IGNORED_WIKI = {
    "ST:SEAF ARTILLERY",                         # mission objective, not a loadout stratagem
    "SW:EMANCIPATOR EXOSUIT RIGHT AUTOCANNON",   # same as the left arm
}

CHARGED = {"Railgun (Unsafe)", "Epoch (Charged)"}
MULTIPLY_BY_COUNT = {"Variable (Volley)", "Variable (Total)"}
KEEP_STATUS = {"Defoliation Tool"}

# Status effects left out of the Status column (fire panic and flamer slow come with every flamer).
IGNORED_STATUSES = {"Fire_Panic", "FlamerSlowed"}

COUNT_SUFFIX = re.compile(r"\s+x(\d+)$")


def fetch_module(title: str) -> Tuple[dict, str]:
    """Return (parsed module JSON, revision timestamp) for a wiki module page."""
    query = urllib.parse.urlencode({
        "action": "query", "format": "json", "formatversion": 2, "prop": "revisions",
        "rvprop": "content|timestamp", "rvslots": "main", "titles": title,
    })
    req = urllib.request.Request(f"{API_URL}?{query}", headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as res:
        return parse_api_response(json.load(res))


def parse_api_response(payload: dict) -> Tuple[dict, str]:
    revision = payload["query"]["pages"][0]["revisions"][0]
    return json.loads(revision["slots"]["main"]["content"]), revision.get("timestamp", "")


def load_module(path: Optional[str], title: str) -> Tuple[dict, str]:
    if path:
        with open(path, encoding="utf-8-sig") as f:
            return parse_api_response(json.load(f))
    return fetch_module(title)


def normalize_version(value: Any) -> Optional[str]:
    """'01.007.203' -> '1.007.203'."""
    m = re.match(r"^0*(\d+)\.(\d+)\.(\d+)$", str(value or "").strip())
    return f"{int(m.group(1))}.{m.group(2)}.{m.group(3)}" if m else None


def collect_attacks(src: dict, weapon: dict) -> Dict[str, dict]:
    """Attack name -> numbers, for one wiki weapon (child weapons included)."""
    out: Dict[str, dict] = {}
    for attack in weapon.get("attacks", []):
        kind, name = attack.get("type"), attack.get("name")
        if kind == "status":
            continue
        if kind == "weapons":
            child = src.get("weapons", {}).get(name)
            if isinstance(child, dict):
                out.update(collect_attacks(src, child))
            continue
        obj = {"damage_id": name} if kind == "damage" else src.get(kind, {}).get(name, {})
        dmg = src.get("damage", {}).get(obj.get("damage_id"), {})
        out[name] = {
            "type": None if kind == "damage" else kind,  # plain damage: keep the CSV type (melee, ...)
            "dmg": dmg.get("dmg"), "dur": dmg.get("dmg2"), "ap": dmg.get("ap1"),
            "df": dmg.get("demo"), "st": dmg.get("stun"), "pf": dmg.get("push"),
            "statuses": [s for s in dmg.get("statuses", []) if s not in IGNORED_STATUSES],
            "pellets": obj.get("pellets", 1),
        }
    return out


def build_index(weapons_src: dict, stratagems_src: dict) -> Dict[str, Tuple[dict, Dict[str, dict]]]:
    index: Dict[str, Tuple[dict, Dict[str, dict]]] = {}
    for key, w in weapons_src.get("weapons", {}).items():
        index["W:" + key] = (w, collect_attacks(weapons_src, w))
    for key, w in stratagems_src.get("weapons", {}).items():
        index["SW:" + key] = (w, collect_attacks(stratagems_src, w))
    for key, w in stratagems_src.get("stratagems", {}).items():
        attacks = collect_attacks(stratagems_src, w)
        if attacks:
            index["ST:" + key] = (w, attacks)
    return index


def collect_legacy_attacks(weapon: dict, tables: List[dict]) -> Dict[str, dict]:
    """Attacks of a weapon in the older module format (section entries point to a damage id)."""
    def find(section: str, key: str) -> dict:
        for t in tables:
            if key in t.get(section, {}):
                return t[section][key]
        return {}

    out: Dict[str, dict] = {}
    for attack in weapon.get("attacks", []) or []:
        kind, name = attack.get("type"), attack.get("name")
        if kind == "damage":
            dmg, obj = find("damage", name), {}
        else:
            obj = find(kind, name)
            dmg = find("damage", obj.get("damageid", ""))
        if not dmg:
            continue
        out[name] = {
            "type": None if kind == "damage" else kind,
            "dmg": dmg.get("dmg"), "dur": dmg.get("dmg2"), "ap": dmg.get("ap1"),
            "df": dmg.get("demo"), "st": dmg.get("stun"), "pf": dmg.get("push"),
            "statuses": [], "pellets": obj.get("pellets", 1),
        }
    return out


def add_legacy(index: dict, legacy: Dict[str, dict]) -> None:
    """Add "L:" entries for weapons of the older modules, with their code as id."""
    tables = [legacy[k] for k in ("new_gear", "data") if k in legacy]
    for name in ("new_gear", "stratagemdata", "data"):
        for key, w in (legacy.get(name, {}).get("weapon") or {}).items():
            if "L:" + key in index or not isinstance(w, dict):
                continue
            attacks = collect_legacy_attacks(w, tables)
            if attacks:
                code = w.get("prefix") or key.split(" ")[0]
                index["L:" + key] = (dict(w, id=code), attacks)


def resolve_weapon(row: dict, index: dict) -> Optional[str]:
    name = (row.get("Name") or "").strip()
    if "ST:" + name.upper() in index:
        return "ST:" + name.upper()
    if name in WEAPON_KEYS:
        return WEAPON_KEYS[name] if WEAPON_KEYS[name] in index else None
    code = (row.get("Code") or "").strip().upper()
    if not code or code == "-":
        return None
    matches = [k for k, (w, _) in index.items()
               if str(w.get("id") or "").upper() == code and not k.endswith("DR 0") and not k.startswith("ST:")]
    # Main modules first; the legacy modules only when the main ones have nothing.
    for prefix in (("W:",), ("W:", "SW:"), ("L:",)):
        found = [k for k in matches if k.startswith(prefix)]
        if len(found) == 1:
            return found[0]
        if found:
            return None
    return None


def fmt(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, float):
        value = round(value, 3)
        return str(int(value)) if value == int(value) else str(value)
    return str(value)


def max_damage_mod(weapon: dict) -> float:
    mods = (weapon.get("charge") or {}).get("proj_multipliers", {}).get("damage_mod") or [1]
    return max(mods)


def update_rows(rows: List[dict], index: dict) -> Tuple[List[str], set]:
    """Fill numbers in place. Returns (report lines, used wiki weapon keys)."""
    report: List[str] = []
    used = set()
    for row in rows:
        label = f"{row.get('Name')} / {row.get('Atk Name')}"
        key = resolve_weapon(row, index)
        if key is None:
            report.append(f"kept (no wiki weapon): {label}")
            continue
        used.add(key)
        weapon, attacks = index[key]
        atk_name = (row.get("Atk Name") or "").strip()
        count_match = COUNT_SUFFIX.search(atk_name)
        lookup = COUNT_SUFFIX.sub("", atk_name)
        attack = attacks.get(lookup)
        if attack is None:
            report.append(f"kept (no wiki attack '{lookup}' in {key}): {label}")
            continue

        mult = 1.0
        if row.get("Name") in CHARGED and attack["type"] == "projectile":
            mult = max_damage_mod(weapon)
        if row.get("Name") in MULTIPLY_BY_COUNT and count_match:
            mult *= int(count_match.group(1))

        new = {
            "Atk Type": attack["type"] or (row.get("Atk Type") or "").strip() or "melee",
            "DMG": fmt(None if attack["dmg"] is None else attack["dmg"] * mult),
            "DUR": fmt(None if attack["dur"] is None else attack["dur"] * mult),
            "AP": fmt(attack["ap"] if attack["ap"] is not None else 0),
            "DF": fmt(attack["df"]), "ST": fmt(attack["st"]), "PF": fmt(attack["pf"]),
        }
        if row.get("Name") not in KEEP_STATUS:
            new["Status"] = " • ".join(attack["statuses"])
        rpm = weapon.get("rpm")
        if rpm and str(row.get("RPM") or "").strip():
            new["RPM"] = fmt(rpm)

        changes = [f"{col} {row.get(col) or '-'}->{val or '-'}" for col, val in new.items()
                   if str(row.get(col) or "").strip() != val]
        if changes:
            report.append(f"updated {label}: " + ", ".join(changes))
        row.update(new)
    return report, used


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--csv", default=DEFAULT_CSV, help="Weapon CSV to update")
    ap.add_argument("--meta", default=DEFAULT_META, help="Meta JSON to write (patch version)")
    ap.add_argument("--weapons-json", help="Saved API response for the weapons module")
    ap.add_argument("--stratagems-json", help="Saved API response for the stratagems module")
    ap.add_argument("--legacy-dir", help="Folder with saved API responses for the legacy modules "
                                        "(new_gear.json, stratagemdata.json, data.json)")
    ap.add_argument("--dry-run", action="store_true", help="Report only, write nothing")
    args = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")

    weapons_src, weapons_ts = load_module(args.weapons_json, WEAPONS_MODULE)
    stratagems_src, stratagems_ts = load_module(args.stratagems_json, STRATAGEMS_MODULE)
    patch = normalize_version(weapons_src.get("wep_version"))
    print(f"Wiki weapons data {weapons_src.get('wep_version')} ({weapons_ts}), "
          f"stratagems data {stratagems_src.get('strat_version')} ({stratagems_ts})")

    with open(args.csv, encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f))

    legacy = {}
    for name, title in LEGACY_MODULES.items():
        path = os.path.join(args.legacy_dir, name + ".json") if args.legacy_dir else None
        legacy[name], _ = load_module(path, title)

    index = build_index(weapons_src, stratagems_src)
    add_legacy(index, legacy)
    report, used = update_rows(rows, index)
    for line in report:
        print(line)

    # A stratagem and the weapons it is made of cover each other.
    children = {"ST:" + k: {"SW:" + a["name"] for a in w.get("attacks", []) if a.get("type") == "weapons"}
                for k, w in stratagems_src.get("stratagems", {}).items()}
    covered = set(used)
    for parent, kids in children.items():
        if parent in used or kids & used:
            covered |= {parent} | kids
    unused = sorted(k for k, (_, attacks) in index.items()
                    if k not in covered and not k.startswith("L:") and k not in IGNORED_WIKI and not k.endswith("DR 0")
                    and not k.startswith("W:Underbarrel") and any(a["dmg"] for a in attacks.values()))
    if unused:
        print(f"Wiki weapons with damage that are not in the CSV ({len(unused)}):")
        for key in unused:
            print(f"  {key}")

    if args.dry_run:
        return 0

    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=COLUMNS, lineterminator="\n", extrasaction="ignore")
    writer.writeheader()
    writer.writerows(rows)
    with open(args.csv, "w", encoding="utf-8", newline="") as f:
        f.write(buf.getvalue())
    with open(args.meta, "w", encoding="utf-8", newline="\n") as f:
        json.dump({"patch": patch, "source": f"helldivers.wiki.gg {WEAPONS_MODULE}, {STRATAGEMS_MODULE}"},
                  f, indent=2)
        f.write("\n")
    print(f"Wrote {args.csv} ({len(rows)} rows) and {args.meta} (patch {patch}).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
