# Super Calc

A Helldivers 2 damage calculator. Static site, plain ES modules, no build step.

Tabs:

- **Weapon Data**: attack table of every weapon, with filters and search. Pinned weapons go to the calculator.
- **Enemy Data**: damageable zones of every enemy: armor, durability, explosion modifiers, transfer to main health.
- **Damage Calculator**: shots to destroy an enemy zone or kill the enemy, for any number of weapons.

In the calculator:

- Add weapons with the weapon search box; remove one with × on its card. Weapons pinned on the Weapon Data tab are added; unpinning removes them.
- Pick the enemy with the enemy search box. The unit whose zones were opened last on the Enemy Data tab is picked too.
- Faction / Subfaction and Size chips above the enemy search box (collapsible rows) filter the enemy list and the Overview.
- With two or more weapons, each weapon gets a letter (A, B, C, ...) and its own Shots column. On each zone, the fewest shots are highlighted.
- Overview (first item of the enemy list): every enemy the chips keep, each unit with its zones. Units collapse as on the Enemy Data tab; a closed unit shows its Main zone (main health). The Overview also lists, for each weapon, the zones where it needs fewer shots than every other weapon.

The search boxes of both data tabs and the two of the calculator use the same syntax:

- Words separated by spaces must all match: `pri sniper`.
- `|` separates alternatives: `charger | titan`.
- `&` is AND, with higher precedence than `|`.
- Weapons match on names, type, subtype, traits and attack values. `apX` matches a weapon with an attack of armor penetration X: `pri ap4` finds the Sightliner, among others.
- Enemies match on unit name, faction, subfactions, size, and zone names and values: `jet brigade large`.

## Run locally

The site loads its data with `fetch`, so `file://` does not work. Serve the folder with any static server:

```sh
python -m http.server 8000
```

Open <http://localhost:8000>. Add `?test` to the URL to use mock weapons instead of `weapons/weapondata.csv`.

## Tests

Node 20 or later, no dependencies:

```sh
npm test
```

## Data sources

### Weapons

`weapons/weapondata.csv` holds the weapon data; `weapons/weapondata.meta.json` holds the game patch it matches. The numbers come from the [Helldivers wiki](https://helldivers.wiki.gg/) modules behind the attack tables on the weapon pages (`Module:Decodedata-Attacks/weapons data.json` and `stratagems data.json`). Rows these modules lack, such as emplacements, come from the modules that the `{{Attack Data}}` template reads (`new gear.json`, `stratagemdata.json`, `data.json`).

To update the CSV (Python 3, network access):

```sh
python tools/weapons_from_wiki.py
```

The script fills the number columns of each CSV row and writes the patch. `--dry-run` shows the changes without writing.

- The script does not change Code, Name or the set of rows. A new weapon needs new rows by hand; the script lists wiki weapons missing from the CSV.
- `Atk Name` is the wiki attack name. A trailing ` xN` is a hit count for sub-munitions and shrapnel (Eruptor, Frag, Hive). Shotgun pellet counts go to `Pellets`.
- Type and Subtype come from the wiki navboxes (`Template:Nav Weapon`, `Template:Nav Stratagem`). Support weapons are Type Stratagem, Subtype Support Weapons.
- Traits come from the [Equipment Traits](https://helldivers.wiki.gg/wiki/Equipment_Traits) page.

CSV columns:

| Column | Meaning |
|--------|---------|
| Type, Subtype | Primary, Secondary, Throwable or Stratagem; wiki group (Assault Rifle, Orbital, ...) |
| Code, Name | In-game code and display name |
| Traits | Wiki equipment traits, separated by ` • `, without the armor penetration traits (see AP) |
| RPM | Rounds per minute; the script updates it only on rows that have a value |
| Atk Type, Atk Name | Attack type (projectile, explosion, beam, ...) and wiki attack name |
| Pellets | Pellets per shot (shotguns), from the wiki projectile data; empty for one projectile |
| DMG, DUR | Standard and durable damage (per pellet for shotguns) |
| AP | Armor penetration |
| DF, ST, PF | Demolition, stun and push values from the wiki |
| Status | Status effect of the attack |

The Weapon Data tab shows Pellets as "×N" next to the attack type. In the calculator, the hit counter of a pellet attack starts at the full volley ("Pellets hit 9/9") and does not go above it.

### Enemies

`enemies/enemydata.json` is made from a datamined health dump (`Filtered_Health.json` format). The dump stays out of the repo; only the parser output is committed:

```sh
python tools/parser_faction_units.py -i Filtered_Health.json -o enemies/enemydata.json --patch 1.007.200
```

`--patch` is the game patch of the dump; it goes to `"_meta": {"patch": ...}` and the Enemy Data tab shows it as the patch link. Before writing, the parser lists units that are new or missing compared with the existing file. Its docstring lists the field renames and filters. Rules that affect the site:

- Units come from `content/fac_*` entities. Other structures (fabricators, warp gateways, ...) are read only when listed in the parser's `STRUCTURES` map, by asset slug or entity hash. Add one only after the wiki confirms it is in the game.
- `IsFatal` is set when any death or downed flag of a zone is set. A fatal zone with `parallel_zone_death` gets `FatalPair` instead: it downs or kills the unit only when its paired zone is also destroyed (Hulk legs). The site shows it as "Pair"; the calculator treats it as a limb.
- `FATAL_ZONE_OVERRIDES` marks zones that kill through game behavior, not flags (Gunship thrusters).
- Mounted items with no name of their own (jetpacks, jump packs, backpacks, shields, Scout Strider rocket pods) become zones of their carrier, named by asset slug (`lieutenant_jetpack`). Their health is the item health, damage to them does not reach main health, and their own fatal flags are dropped, because they destroy the item, not the unit. `FATAL_MOUNTED_ITEMS` marks items that kill the carrier in the game although the data has no flag for it: Hulk jetpack, Trooper jump pack, MG Raider backpack, Reinforced Scout Strider rocket pods.

To check the enemy data against the wiki anatomy tables:

```sh
python tools/wiki_anatomy_check.py
```

It fetches every page that uses `{{Anatomy Row}}` and matches each table to a unit: by name, or by stats when a table has 4 or more rows that all match one unit. It lists differing fields, wiki parts with no zone and zones not on the wiki. The wiki uses display names and has errors, so the report is a list of things to check. `--save-pages FILE` saves the fetched pages, `--pages-json FILE` reads them back, `--json FILE` also writes the report as JSON.

`enemies/enemytags.json` holds the subfaction and size tags, the wiki link of each unit, and the wiki names and pictures of zones. To make it again:

```sh
python tools/enemy_tags_from_wiki.py
```

`--dry-run` writes nothing; `--save-pages FILE` / `--pages-json FILE` save or reuse the fetched pages.

- **Unit pages.** Found by name in the wiki enemy categories. Jump and jetpack variants use the "Jet Brigade" page, other variants the page of the base name, objectives such as the Spore Lung their mission page. The tool lists units with no wiki page; they get no tags.
- **Tags.** Subfactions are those of the wiki Category:Subfactions that the page infobox or categories name. Size is the infobox `size` (Small, Medium, Large, Massive).
- **Zones.** Each zone is matched to a wiki anatomy row with the same health and AV, as in the anatomy check. Every anatomy table of the page that fits the unit is used (pages with tabs such as "Intact" and "Armor Broken" have one table per tab). Ties go, in order, to the row with the fewest other differences (Dur%, To Main, cap, Con, Fatal, explosion); the row whose name shares the most words with the zone name (left/right count as "side", back as "rear") and has the fewest other words; the row of the better-fitting table; the row fewer zones of the unit got. A part listed both plain and with a "(Broken ... Armor)" note, with the same values, is one game zone: it gets the plain name and the pictures of both rows.
- **Display.** A matched zone shows the wiki part name (without its count) with the game zone name muted below it; other zones keep the game name. Hovering a zone name with a dotted underline shows the wiki pictures, loaded from the wiki and not stored in the repo.
- **Merged rows.** The Enemy Data tab, but not the calculator, which needs one row per zone, merges zones with the same values into one row ("Legs ×2"): zones of one wiki part with a count ("Legs (2)"), and zones whose game names differ only by left/right. A merged Pair row (Hulk legs) downs or kills only when both zones are destroyed.

Faction and subfaction icons in `assets/icons/` come from the wiki Factions page; the size icons (`size-*.svg`) are made for this project. Tag colors in `enemies/tags.js` are the faction icon colors; a subfaction tag uses its faction's color.

Enemy zone fields:

| Field | Meaning |
|-------|---------|
| health | Zone health; -1 means the zone uses main health |
| Con | Constitution ("bleed" on the wiki): a health pool that drains over time once health reaches 0 |
| AV | Armor value |
| Dur% | Share of a hit that uses durable damage (DUR) instead of standard damage (DMG) |
| ToMain% | Share of part damage that also goes to main health |
| MainCap | 1 if damage passed to main is capped by the part's remaining health |
| ExTarget | `Part`: explosions damage the zone; `Main`: they go through the Main zone |
| ExMult | Explosion damage multiplier |
| IsFatal, FatalPair | See above |

## Damage model

The model follows the [OTL research](https://helldiversotl.com/research/) where it covers a rule, and the DiversDex spreadsheet otherwise. For each hit of a selected attack against a zone:

```
part damage = floor((DMG × (1 − Dur%) + DUR × Dur%) × armor factor × explosion factor)
main damage = ceil(part damage × ToMain%)
```

- Armor factor: 0 if AP < AV, 0.65 if AP = AV, 1.0 if AP > AV.
- Explosion factor: the zone's `ExMult` for explosive attacks (`-`, 0 or missing means no explosion damage); 1.0 for other attacks.
- Part damage is rounded down after all factors; damage passed to main is rounded up.
- `MainCap`: a hit passes at most the part's remaining HP to main. Hits before the breaking hit pass their full transfer, the breaking hit passes only the HP left, later hits pass nothing.
- Explosions do not damage `ExTarget: Main` parts; the game handles them through the Main zone. The calculator works out the explosion against the Main zone's AV, Dur% and ExMult and applies it to main health.
- Point-blank hits: no projectile speed falloff, no explosion distance falloff, one AP value per attack (the game can pick a different AP by hit angle).

Shots are counted per firing cycle: every selected attack × its hit count. Each zone row in the calculator has an outcome badge, and the shot count shown depends on it:

| Badge | Meaning | Shots shown |
|-------|---------|-------------|
| Kill | Destroying the zone kills the enemy (`IsFatal`; a `FatalPair` zone is not a kill on its own) | lower of zone shots and main-health shots |
| Main | The zone can deplete main health before it breaks | main-health shots |
| Limb | The zone breaks before main health would deplete | zone shots |
| Part | The zone can be destroyed, but that does not kill the enemy | zone shots |
