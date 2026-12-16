#!/usr/bin/env python3
"""
Enemy unit extractor for Helldivers 2 data dumps
- Input : dump.json (master object keyed by content paths)
- Output: enemydata.json
    {
      "_meta": { "patch": "1.006.203" },     (only with --patch)
      "Terminid": {
        "Charger": {
          "health": 2400,
          "damageable_zones": [ { ... all zone fields ... } ]
        },
        ...
      },
      "Automaton": { ... },
      "Illuminate": { ... }
    }

Normalization rules:
  - Terminid  : fac_bugs
  - Automaton : fac_cyborgs
  - Illuminate: fac_illuminate
  - Ignore    : fac_super_earth, fac_helldivers, anything unmapped

Structures:
  - Keys outside content/fac_ (env_*, objectives, bare "0x..." keys) are read only when their
    asset slug (or bare key) is in STRUCTURES, which gives the faction and the wiki name.
    Add an entry only after the structure is confirmed on https://helldivers.wiki.gg/.
  - Structure entries with the same name and the same data are written once.

Unit naming (duplicate loc_name):
  - Each top-level JSON key becomes its own output entry (no merging).
  - Name is loc_name when the asset slug equals the parent folder slug
    (e.g. .../cha_berserker/cha_berserker).
  - Otherwise append (Variant) where Variant is the asset tail after parent_,
    title-cased from snake_case (e.g. .../cha_berserker/cha_berserker_iron_fleet
    with loc_name "Berserker" -> "Berserker (Iron Fleet)").
  - Spore Burst units ("cha_*_gloom" assets) whose loc_name already says "Spore Burst"
    get no "(Gloom)" suffix.
  - NAME_OVERRIDES maps an asset slug to a fixed name, for units whose loc_name is
    generic (e.g. cha_strider_gloom -> "Spore Burst Bile Titan").
  - If two keys still collide on that display string, the later one gets the part of its
    asset slug that differs from the first one's (e.g. cyborg_siege_engine_turret next to
    cyborg_siege_engine -> "Vox Engine (Turret)"). A numeric suffix (2), (3), ... is the
    fallback (no hex signatures).
  - Units missing from or new to the existing output file are listed before it is
    overwritten, so renames in a new dump are visible.

Mounted items with no name (jetpacks, jump packs, backpacks, shields, armor plates):
  - The dump lists them in a unit's mounted_items; their own entry has loc_name "N/A", so they
    are not units. Their damageable zones are added to the unit that carries them.
  - Zone name: the item's asset slug (lieutenant_jetpack), or slug_zone when the item has
    several zones. Health -1 (the item's main health) becomes the item health.
  - Damage to an item does not reach the unit's main health: ToMain% 0, MainCap 0. The item's
    fatal flags (they destroy the item, not the unit) are dropped. Items in FATAL_MOUNTED_ITEMS
    kill the carrier (no flag in the data says so) and get IsFatal.
  - Named mounted items (Fusion Autocannon, ...) stay units of their own.

Zone field filtering/renames:
  - ignore: affected_by_collision_impact, armor_angle_check, bleedout_enabled, child_zones,
            damage_multiplier, damage_multiplier_dps, explosion_verification_mode,
            hit_effect_receiver_type, ignore_armor_on_self, immortal,
            kill_children_on_death, max_armor, regeneration_enabled
  - rename: affected_by_explosions → ExTarget (0 → "Main", non‑zero → "Part"),
            affects_main_health → ToMain%,
            main_health_affect_capped_by_zone_health → MainCap,
            projectile_durable_resistance → Dur%,
            armor → AV,
            constitution → Con
  - transform: explosion_damage_multiplier → ExMult (if -1.0 then "-"; otherwise keep the value, 0 included;
               null omits it). The calculator treats "-", 0 and a missing ExMult as immune to explosions.
  - aggregate: if any of [causes_death_on_death, causes_death_on_downed,
                          causes_downed_on_death, causes_downed_on_downed] == 1,
               set IsFatal: true (and drop the individual flags).
               A zone with parallel_zone_death set gets FatalPair: true instead: it downs or kills
               the unit only when its paired zone is also destroyed (e.g. Hulk legs).
  - FATAL_ZONE_OVERRIDES sets IsFatal on zones that kill the unit through game logic, not through
    the flags (e.g. a Gunship crashes when it loses one thruster; the thrusters have no flags).
  - keep as‑is (plus redaction for strings): zone_name, health

Main zone:
  - Built from default_damageable_zone_info and named "Main".
  - health and Con come from the unit (the health component's top-level "health" and
    "constitution"), not from the zone info, which has constitution 0 for every unit.
    Units with main constitution include the Charger (750) and Behemoth (1000).

Run:
  python parser_faction_units.py -i dump.json -o enemydata.json --patch 1.006.203
"""

import json
import os
import re
import argparse
from collections import defaultdict
from typing import Any, Dict, Union

# --- Mapping helpers -------------------------------------------------------

def normalize_faction(raw: str):
    """Map fac_* folder segment to target faction label or None to ignore."""
    r = raw.strip().lower().replace("_", "")
    mapping = {
        # desired three buckets
        "bugs": "Terminid",
        "cyborgs": "Automaton",
        "cyborg": "Automaton",
        "illuminate": "Illuminate",
        "illuminates": "Illuminate",
        # explicitly ignored
        "superearth": None,
        "helldivers": None,
        "helldiver": None,
        "human": None,
        "humans": None,
    }
    return mapping.get(r, None)

# --- Core parsing ----------------------------------------------------------

def round_float(value: Any) -> Union[int, float]:
    """Round float values to 2 decimal places. Returns int if value is whole number, float otherwise."""
    if isinstance(value, float):
        rounded = round(value, 2)
        # Return as int if it's a whole number (e.g., 1.0 -> 1, but 0.4 -> 0.4)
        return int(rounded) if rounded == int(rounded) else rounded
    elif isinstance(value, (int, bool)):
        return value
    else:
        # Try to convert to float and round
        try:
            fval = float(value)
            rounded = round(fval, 2)
            return int(rounded) if rounded == int(rounded) else rounded
        except (ValueError, TypeError):
            return value

def sanitize_string(s: str) -> str:
    if "^_^" in s:
        s = s.split("^_^", 1)[0]
    s = s.strip()
    
    # If zone name is purely numerical, replace with [unknown]
    if s.isdigit():
        s = "[unknown]"
    
    return s

def sanitize(obj: Union[dict, list, str, int, float, None]):
    """Recursively sanitize any string values by removing '^_^' marker and trailing data."""
    if isinstance(obj, str):
        return sanitize_string(obj)
    if isinstance(obj, list):
        return [sanitize(v) for v in obj]
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            out[k] = sanitize(v)
        return out
    return obj

IGNORED_ZONE_KEYS = {
    "affected_by_collision_impact",
    "armor_angle_check",
    "bleedout_enabled",
    "child_zones",
    "damage_multiplier",
    "damage_multiplier_dps",
    "explosion_verification_mode",
    "hit_effect_receiver_type",
    "ignore_armor_on_self",
    "immortal",
    "kill_children_on_death",
    "max_armor",
    "regeneration_enabled",
}

FATAL_KEYS = [
    "causes_death_on_death",
    "causes_death_on_downed",
    "causes_downed_on_death",
    "causes_downed_on_downed",
]

# Asset slug -> zone names that are fatal by game behaviour, not by the zone flags.
FATAL_ZONE_OVERRIDES = {
    "cyborg_gunship": {"front_left_thruster", "front_right_thruster", "back_left_thruster", "back_right_thruster"},
}

# Unnamed mounted items whose destruction kills the carrier in the game (wiki anatomy tables and
# play), though no flag in the health data says so. Their zones get IsFatal.
FATAL_MOUNTED_ITEMS = {
    "lieutenant_jetpack",      # jumppack Hulk Bruiser and Hulk Scorcher
    "conscript_jumppack",      # jump Trooper, MG Raider, Assault Raider, Commissar, Berserker
    "conscript_backpack_lmg",  # MG Raider backpack
    "wep_scoutwalker_rocket_left",   # Reinforced Scout Strider rocket pods
    "wep_scoutwalker_rocket_right",
}

def is_flag_set(v: Any) -> bool:
    """True when a dump flag equals 1; non-numeric values count as unset."""
    try:
        return int(float(v)) == 1
    except (TypeError, ValueError):
        return False


def normalize_ex_target(v: Any):
    try:
        return "Main" if int(v) == 0 else "Part"
    except Exception:
        return "Part"

def transform_zone(zone: Dict[str, Any]) -> Dict[str, Any]:
    """Filter/rename a single zone dict according to spec; strings are sanitized.
    Accepts either a zone dict or a wrapper with an 'info' dict.
    Returns an empty dict if nothing relevant remains (caller may drop it)."""
    if not isinstance(zone, dict):
        return {}

    # Some inputs wrap the actual fields under 'info'
    src = zone.get("info") if isinstance(zone.get("info"), dict) else zone

    out: Dict[str, Any] = {}

    # Keep selected fields (sanitized if string)
    if "zone_name" in src and src["zone_name"] is not None:
        out["zone_name"] = sanitize_string(str(src["zone_name"]))
    
    # Keep health as-is, rename constitution to Con
    if "health" in src and src["health"] is not None:
        out["health"] = src["health"]
    
    if "constitution" in src and src["constitution"] is not None:
        out["Con"] = src["constitution"]
    
    # Rename armor to AV (Armor Value)
    if "armor" in src and src["armor"] is not None:
        out["AV"] = src["armor"]

    # Renames / transforms
    if "affected_by_explosions" in src:
        out["ExTarget"] = normalize_ex_target(src["affected_by_explosions"])

    # Percentage values: round to 2 decimal places
    if "affects_main_health" in src:
        out["ToMain%"] = round_float(src["affects_main_health"])

    if "main_health_affect_capped_by_zone_health" in src:
        out["MainCap"] = src["main_health_affect_capped_by_zone_health"]

    if "projectile_durable_resistance" in src:
        out["Dur%"] = round_float(src["projectile_durable_resistance"])

    if src.get("explosion_damage_multiplier") is not None:
        edm = src["explosion_damage_multiplier"]
        try:
            edm_val = float(edm)
            if edm_val == -1.0:
                out["ExMult"] = "-"
            else:
                out["ExMult"] = round_float(edm_val)
        except (TypeError, ValueError):
            s = sanitize_string(str(edm))
            if s:
                out["ExMult"] = s

    # Aggregate fatal flags
    if any(is_flag_set(src.get(k)) for k in FATAL_KEYS):
        if is_flag_set(src.get("parallel_zone_death")):
            out["FatalPair"] = True
        else:
            out["IsFatal"] = True

    return out


def humanize_variant_slug(variant_slug: str) -> str:
    """Turn snake_case tail into 'Title Case Words'."""
    parts = [p for p in str(variant_slug).split("_") if p]
    if not parts:
        return ""
    return " ".join(p.title() for p in parts)


# Asset slug -> display name, for units whose loc_name does not match the wiki name.
NAME_OVERRIDES: Dict[str, str] = {
    "cha_strider_gloom": "Spore Burst Bile Titan",
    # Since 1.008.001 the turrets carry the strider's own loc_name.
    "cyborg_top_turret_mg": "Factory Strider Gatling Gun",
    "cyborg_spawner_turret_back_left": "Factory Strider Gatling Gun (Back Left)",
    "cyborg_spawner_turret_back_right": "Factory Strider Gatling Gun (Back Right)",
    "cyborg_spawner_turret_front_left": "Factory Strider Gatling Gun (Front Left)",
    "cyborg_spawner_turret_front_right": "Factory Strider Gatling Gun (Front Right)",
    # loc_name is an unresolved id; wiki: Cyborg Hound, 420 health.
    "cha_cyborg_dog": "Cyborg Hound",
}


# Asset slug (or bare "0x..." key) -> (faction, wiki name), for structures outside content/fac_.
# Each entry is confirmed on helldivers.wiki.gg; health matched the wiki on patch 1.007.200.
STRUCTURES: Dict[str, tuple] = {
    # Terminid
    "bug_fog_generator": ("Terminid", "Spore Spewer"),
    "bug_fog_generator_large": ("Terminid", "Spore Spewer"),
    "bug_fog_generator_tcs": ("Terminid", "Spore Spewer"),
    "bug_spawner_shrieker": ("Terminid", "Shrieker Nest"),
    "bug_spawner_city_mega_shrieker": ("Terminid", "Infested Tower"),
    "spore_lung": ("Terminid", "Spore Lung"),
    # Automaton
    "cyborg_spawner_factory_conscript_base": ("Automaton", "Automaton Fabricator"),
    "cyborg_spawner_factory_conscript_airborne": ("Automaton", "Automaton Fabricator"),
    "cyborg_spawner_factory_conscript_assault": ("Automaton", "Automaton Fabricator"),
    "cyborg_spawner_factory_conscript_phalanx": ("Automaton", "Automaton Fabricator"),
    "cyborg_spawner_factory_conscript_standard": ("Automaton", "Automaton Fabricator"),
    "0x4232ee48e2cfd24e": ("Automaton", "Bulk Fabricator"),
    "cyborg_command_bunker": ("Automaton", "Command Bunker"),
    "cyborg_landed_dropship": ("Automaton", "Parked Dropship"),
    # Illuminate
    "0x7df314c744f0d935": ("Illuminate", "Warp Gateway"),
    "illuminate_invasionship": ("Illuminate", "Grounded Warp Ship"),
    "0xb3c9cdb79dc17937": ("Illuminate", "Grounded Warp Ship"),
    "il_turret_01": ("Illuminate", "Gazer"),
    "il_turret_tactical_obj": ("Illuminate", "Gazer Spire"),
    "0x262351741c53ff0c": ("Illuminate", "Gazer Spire"),
    "0x34dfd23365472e9e": ("Illuminate", "Obtruder"),
    "il_mothership": ("Illuminate", "Illuminate Overship"),
}


def asset_slug_from_key(content_key: str) -> str:
    """Last path segment of the content key, without the hash suffix."""
    return content_key.split("^_^", 1)[0].strip().rstrip("/").split("/")[-1]


def entity_hash_from_key(content_key: str) -> str:
    """Entity hash after the '^_^' marker, or an empty string."""
    return content_key.split("^_^", 1)[1].strip() if "^_^" in content_key else ""


def display_name_from_key(loc_name: str, content_key: str) -> str:
    """Build a unique-friendly display name from loc_name and the JSON object key path."""
    sanitized_loc = sanitize_string(str(loc_name))
    base = content_key.split("^_^", 1)[0].strip().rstrip("/")
    parts = base.split("/")
    if parts[-1] in NAME_OVERRIDES:
        return NAME_OVERRIDES[parts[-1]]
    if len(parts) < 2:
        return sanitized_loc
    parent_slug = parts[-2]
    asset_slug = parts[-1]
    if asset_slug == parent_slug:
        return sanitized_loc
    prefix = parent_slug + "_"
    if asset_slug.startswith(prefix):
        variant_slug = asset_slug[len(prefix) :]
        if variant_slug.lower() == "gloom" and sanitized_loc.lower().startswith("spore burst"):
            return sanitized_loc
        if variant_slug:
            label = humanize_variant_slug(variant_slug)
            if label:
                return f"{sanitized_loc} ({label})"
    return sanitized_loc


def collision_label(asset_slug: str, other_slug: str) -> str:
    """Words of asset_slug after the leading tokens it shares with other_slug."""
    tokens = [t for t in asset_slug.lower().split("_") if t]
    other = [t for t in other_slug.lower().split("_") if t]
    i = 0
    while i < min(len(tokens), len(other)) and tokens[i] == other[i]:
        i += 1
    return humanize_variant_slug("_".join(tokens[i:]))


def unique_display_name(desired: str, fac_dict: Dict[str, Dict[str, Any]],
                        asset_slug: str = "", slugs: Dict[str, str] = None) -> str:
    """Ensure desired is unique within fac_dict.

    On a collision, label the new unit with the part of its asset slug that differs from the
    slug of the unit that already has the name; fall back to a numeric suffix.
    """
    if desired not in fac_dict:
        return desired
    other_slug = (slugs or {}).get(desired, "")
    if asset_slug and other_slug:
        label = collision_label(asset_slug, other_slug)
        candidate = f"{desired} ({label})" if label else ""
        if candidate and candidate not in fac_dict:
            return candidate
    n = 2
    while True:
        candidate = f"{desired} ({n})"
        if candidate not in fac_dict:
            return candidate
        n += 1


# Counters from the last parse_enemy_units call, for the CLI summary.
stats: Dict[str, int] = {}


def is_unnamed(payload: dict) -> bool:
    loc_name = payload.get("loc_name")
    return not loc_name or str(loc_name).strip().upper() == "N/A"


def mounted_item_zones(src: dict, payload: dict) -> list:
    """Zones of the unnamed mounted items of a unit (see the docstring)."""
    out = []
    for item in payload.get("mounted_items") or []:
        path = item.get("path") if isinstance(item, dict) else None
        entry = src.get(path) if path else None
        if not isinstance(entry, dict) or not is_unnamed(entry):
            continue
        item_health = entry.get("health")
        slug = asset_slug_from_key(path)
        raw = [transform_zone(z) for z in entry.get("damageable_zones") or [] if isinstance(z, dict)]
        raw = [z for z in raw if z]
        for z in raw:
            if z.get("health") in (None, -1):
                if item_health in (None, -1):
                    continue
                z["health"] = item_health
            z["zone_name"] = slug if len(raw) == 1 else f"{slug}_{z.get('zone_name', 'zone')}"
            z["ToMain%"] = 0
            z["MainCap"] = 0
            z.pop("IsFatal", None)
            z.pop("FatalPair", None)
            if slug in FATAL_MOUNTED_ITEMS:
                z["IsFatal"] = True
            out.append(z)
    if out:
        stats["mounted_item_zones"] = stats.get("mounted_item_zones", 0) + len(out)
    return out


def parse_enemy_units(src: dict) -> dict:
    """Return {Faction: {UnitName: {health, damageable_zones}}}."""
    per_faction: Dict[str, Dict[str, Dict[str, Any]]] = defaultdict(dict)
    slugs_per_faction: Dict[str, Dict[str, str]] = defaultdict(dict)
    stats["units_with_constitution"] = 0
    stats["structures"] = 0
    stats["mounted_item_zones"] = 0

    for key, payload in src.items():
        if not isinstance(key, str) or not isinstance(payload, dict):
            continue
        asset_slug = asset_slug_from_key(key)
        is_structure = not key.startswith("content/fac_")
        if is_structure:
            # Match by asset slug; a structure listed by hash also matches once its path is known.
            structure = STRUCTURES.get(asset_slug) or STRUCTURES.get(entity_hash_from_key(key))
            if structure is None:
                continue
            faction, display_name = structure
        else:
            m = re.search(r"content/fac_([^/]+)/", key)
            if not m:
                continue
            faction = normalize_faction(m.group(1))
            if faction is None:
                continue

            loc_name = payload.get("loc_name")
            if is_unnamed(payload):
                continue
            display_name = display_name_from_key(str(loc_name), key)

        fac_dict = per_faction[faction]

        # Build zones: transform and drop empties/non-dicts
        raw_zones = payload.get("damageable_zones") or []
        zones: list = []
        if isinstance(raw_zones, list):
            for z in raw_zones:
                if isinstance(z, dict):
                    tz = transform_zone(z)
                    if tz:  # drop empty dicts
                        zones.append(tz)

        # Process default_damageable_zone_info into a zone named "Main"
        default_zone_info = payload.get("default_damageable_zone_info")
        if isinstance(default_zone_info, dict):
            main_zone = transform_zone(default_zone_info)
            if main_zone:
                main_zone["zone_name"] = "Main"
                # Override health with unit's main health
                unit_health = payload.get("health")
                if unit_health is not None:
                    main_zone["health"] = unit_health
                # Main constitution is stored next to the unit health, not in the zone info
                unit_con = payload.get("constitution")
                if unit_con is not None:
                    main_zone["Con"] = unit_con
                    if unit_con:
                        stats["units_with_constitution"] += 1
                zones.insert(0, main_zone)

        zones.extend(mounted_item_zones(src, payload))

        fatal_overrides = FATAL_ZONE_OVERRIDES.get(asset_slug, set())
        for z in zones:
            if z.get("zone_name") in fatal_overrides:
                z.pop("FatalPair", None)
                z["IsFatal"] = True

        # Build a trimmed view of the payload we care about
        current = {
            "health": payload.get("health"),
            "damageable_zones": zones,
        }

        if is_structure and fac_dict.get(display_name) == current:
            continue  # same structure under another asset path
        display_name = unique_display_name(display_name, fac_dict, asset_slug, slugs_per_faction[faction])
        slugs_per_faction[faction][display_name] = asset_slug
        if is_structure:
            stats["structures"] += 1
        fac_dict[display_name] = current

    # Stable alphabetical unit order by key when serialized (sort_keys=True on dump)
    return per_faction

# --- CLI ------------------------------------------------------------------


def report_unit_changes(output_path: str, result_out: Dict[str, Any]) -> None:
    """Print units removed from or added to the existing output file (e.g. renamed in-game)."""
    if not os.path.isfile(output_path):
        return
    try:
        with open(output_path, "r", encoding="utf-8-sig") as f:
            previous = json.load(f)
    except (OSError, ValueError):
        return

    def unit_names(data: Dict[str, Any]) -> set:
        return {f"{fac}/{unit}" for fac, units in data.items()
                if not fac.startswith("_") and isinstance(units, dict) for unit in units}

    old, new = unit_names(previous), unit_names(result_out)
    for label, names in (("Removed", old - new), ("Added", new - old)):
        if names:
            print(f"{label} units ({len(names)}):")
            for name in sorted(names):
                print(f"  {name}")


def main():
    ap = argparse.ArgumentParser(description="Extract enemy units grouped by faction with health and damageable_zones.")
    ap.add_argument("-i", "--input", default="Filtered_Health.json", help="Path to master JSON")
    ap.add_argument("-o", "--output", default="enemydata.json", help="Path to write grouped JSON")
    ap.add_argument("--patch", help="Game patch of the dump (e.g. 1.006.203); shown as the enemy data patch on the site")
    args = ap.parse_args()

    # Validate input file path
    if not args.input or not args.input.strip():
        ap.error("Input file path cannot be empty")
    
    input_path = args.input.strip()
    if not os.path.exists(input_path):
        ap.error(f"Input file not found: {input_path}")
    
    if not os.path.isfile(input_path):
        ap.error(f"Input path is not a file: {input_path}")

    # Validate output file path
    if not args.output or not args.output.strip():
        ap.error("Output file path cannot be empty")
    
    output_path = args.output.strip()
    output_dir = os.path.dirname(output_path)
    
    # Check if output directory exists or can be created
    if output_dir and not os.path.exists(output_dir):
        try:
            os.makedirs(output_dir, exist_ok=True)
        except OSError as e:
            ap.error(f"Cannot create output directory '{output_dir}': {e}")

    with open(input_path, "r", encoding="utf-8-sig") as f:
        data = json.load(f)

    result = parse_enemy_units(data)

    # Convert defaultdicts to plain dicts for serialization
    result_out: Dict[str, Any] = {fac: dict(units) for fac, units in result.items()}
    if args.patch and args.patch.strip():
        result_out["_meta"] = {"patch": args.patch.strip()}
    else:
        print("Warning: no --patch given; the site will not show an enemy data patch.")

    report_unit_changes(output_path, result_out)

    with open(output_path, "w", encoding="utf-8") as f:
        json.dump(result_out, f, ensure_ascii=False, indent=2, sort_keys=True)

    if stats.get("units_with_constitution", 0) == 0:
        print("Warning: no unit has a nonzero top-level \"constitution\"; every Main zone has Con 0. "
              "Check that the dump keeps the health component's top-level fields.")
    else:
        print(f"Main constitution above 0 for {stats['units_with_constitution']} units.")

    print(f"Structures read: {stats['structures']}.")
    print(f"Zones from unnamed mounted items: {stats.get('mounted_item_zones', 0)}.")
    factions = {fac: units for fac, units in result_out.items() if not fac.startswith("_")}
    total_units = sum(len(units) for units in factions.values())
    print(f"Wrote {output_path} with {total_units} units across {len(factions)} factions.")
    for fac in sorted(factions.keys()):
        print(f"- {fac}: {len(factions[fac])}")

if __name__ == "__main__":
    main()
