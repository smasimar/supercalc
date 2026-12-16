# Super Calc

A Helldivers 2 damage calculator. It is a static site with plain ES modules and no build step.

The site has three tabs:

- **Weapon Data**: the attack table for every weapon, with filters and search. You can pin weapons.
- **Enemy Data**: the damageable zones of every enemy, with armor, durability, explosion modifiers and transfer to main health.
- **Damage Calculator**: add weapons and pick an enemy zone to see the shots needed to destroy the zone or kill the enemy. It takes any number of weapons: add them with the search box and remove them with × on their card. Pinned weapons are added (and removed when unpinned), and the unit opened last on the Enemy Data tab becomes the selected enemy. With more than one weapon, the weapons get letters (A, B, C, ...), the zone table has a Shots column for each, and the fewest shots on a zone are highlighted. The Overview (in the enemy dropdown) shows the results for the full enemy roster and, for each weapon, the zones where it needs fewer shots than every other weapon. Its weapon and zone tables show the same cards and columns as the Weapon Data and Enemy Data tabs.

The search boxes of the Weapon Data and Enemy Data tabs and the two search boxes of the calculator use the same search. Words separated by spaces must all match (`pri sniper`), `|` separates alternatives (`charger | titan`), and `&` is AND with higher precedence than `|`. Weapon search matches the weapon's names, type, subtype, traits and attack values; `apX` matches weapons with an attack of armor penetration X (`pri ap4` finds the Sightliner, among others). Enemy search matches the unit name, faction, subfactions, size, and zone names and values (`jet brigade large`).

## Run locally

The site loads its data with `fetch`, so a page opened from `file://` does not work. Serve the folder with any static server, for example Python 3's:

```sh
python -m http.server 8000
```

Then open <http://localhost:8000>. Add `?test` to the URL to use a small set of mock weapons instead of `weapons/weapondata.csv`.

## Tests

The tests need Node 20 or later and have no dependencies:

```sh
npm test
```

## Data sources

### Weapons

Weapon data is in `weapons/weapondata.csv`. `weapons/weapondata.meta.json` holds the game patch that the data matches. The numbers come from the [Helldivers wiki](https://helldivers.wiki.gg/) modules that feed the attack tables on the weapon pages (`Module:Decodedata-Attacks/weapons data.json` and `stratagems data.json`). Rows these modules do not cover, such as the emplacements, come from the older modules that the `{{Attack Data}}` template reads (`new gear.json`, `stratagemdata.json`, `data.json`). To update the CSV (needs Python 3 and network access):

```sh
python tools/weapons_from_wiki.py
```

The script fetches the modules through the wiki API, fills the number columns for each CSV row, and writes the patch. `Atk Name` is the wiki attack name, and a trailing ` xN` is a hit count note for sub-munitions and shrapnel (Eruptor, Frag, Hive). Shotgun pellet counts go to the `Pellets` column instead. Type and Subtype come from the wiki navboxes (`Template:Nav Weapon` and `Template:Nav Stratagem`), and Traits come from the [Equipment Traits](https://helldivers.wiki.gg/wiki/Equipment_Traits) page. Support weapons have Type Stratagem and Subtype Support Weapons. The CSV keeps Code, Name and the choice of rows, so a new weapon needs new rows by hand; the script lists wiki weapons that are not in the CSV. Use `--dry-run` to see the changes without writing.

CSV columns:

| Column | Meaning |
|--------|---------|
| Type, Subtype | Primary, Secondary, Throwable or Stratagem, and the wiki group (Assault Rifle, Orbital, ...) |
| Code, Name | In-game code and display name |
| Traits | Wiki equipment traits, separated by ` • `, without the armor penetration traits (see AP) |
| RPM | Rounds per minute (the script updates it only on rows that have a value) |
| Atk Type, Atk Name | Attack type (projectile, explosion, beam, ...) and the wiki attack name |
| Pellets | Pellets per shot (shotguns), from the wiki projectile data; empty for one projectile. DMG and DUR are per pellet. The Weapon Data tab shows it as "×N" next to the attack type; the calculator starts these attacks at the full volley ("Pellets hit 9/9") and does not go above it |
| DMG, DUR | Standard damage and durable damage |
| AP | Armor penetration |
| DF, ST, PF | Demolition, stun and push values from the wiki |
| Status | Status effect of the attack |

### Enemies

Enemy data is in `enemies/enemydata.json`. It is made from a datamined health dump (`Filtered_Health.json` format). The dump stays out of the repo; only the parser output is committed:

```sh
python tools/parser_faction_units.py -i Filtered_Health.json -o enemies/enemydata.json --patch 1.007.200
```

`--patch` is the game patch of the dump. It writes `"_meta": {"patch": ...}` into the JSON, and the Enemy Data tab shows that value as the patch link. The parser lists units that are new or missing compared with the existing file before it writes. The docstring at the top of the parser lists the field renames and filters. The rules that affect the site:

- Units come from `content/fac_*` entities. Structures outside these folders (fabricators, warp gateways, ...) are read only when they are listed in the parser's `STRUCTURES` map, by asset slug or entity hash. Add a structure there only after the wiki confirms it is in the game.
- `IsFatal` is set when any of the death or downed flags of a zone is set. A fatal zone with `parallel_zone_death` gets `FatalPair` instead: it downs or kills the unit only when its paired zone is also destroyed (Hulk legs). The site shows it as "Pair", and the calculator treats it as a limb.
- The parser's `FATAL_ZONE_OVERRIDES` map marks zones that kill the unit through game behaviour and not through the flags (Gunship thrusters).
- Mounted items with no name of their own (jetpacks, jump packs, backpacks, shields, Scout Strider rocket pods) become zones of the unit that carries them, named by the item's asset slug (`lieutenant_jetpack`). Their health is the item health. Damage to them does not reach the unit's main health, and their own fatal flags are dropped (they destroy the item, not the unit). The parser's `FATAL_MOUNTED_ITEMS` set marks items that kill the carrier in the game, though the data has no flag for it: the Hulk jetpack, the Trooper jump pack, the MG Raider backpack and the Reinforced Scout Strider rocket pods.

To check the enemy data against the hand-maintained anatomy tables on the wiki:

```sh
python tools/wiki_anatomy_check.py
```

It fetches every page that uses `{{Anatomy Row}}`, matches each table to a unit (by name, or by stats when a table has 4 or more rows and all of them match one unit), and lists fields that differ, wiki parts with no zone and zones not on the wiki. The wiki uses display names and has errors, so treat the report as a list of things to check. `--save-pages FILE` saves the fetched pages, `--pages-json FILE` reads them back instead of fetching, and `--json FILE` also writes the report as JSON.

The subfaction chips and the Size filter on the Enemy Data tab and the wiki link of each unit come from `enemies/enemytags.json`. To make it again from the wiki:

```sh
python tools/enemy_tags_from_wiki.py
```

It reads the pages in the wiki enemy categories and finds the page of each unit by name (jump and jetpack variants use the "Jet Brigade" page, other variants the page of the base name, and objectives such as the Spore Lung their mission page). The subfactions are those in the wiki Category:Subfactions that the page infobox or categories name. The size is the infobox `size` (Small, Medium, Large, Massive). It lists the units that have no wiki page; these have no tags.

It also matches each zone to a row of the wiki anatomy table (same health and AV, as in the anatomy check) and stores the thumbnail paths of that row's pictures. The Enemy Data tab and the calculator show them when you hover over a zone name with a dotted underline. The pictures load from the wiki and are not stored in the repo. Zones show the wiki part name first (without its count) and the game zone name below it, muted, on the Enemy Data tab and in the calculator. Zones with no wiki part keep the game name. The Enemy Data tab (not the calculator, which needs one row per zone) merges zones with the same values into one row ("Legs ×2"): zones with the same wiki part when that part has a count ("Legs (2)"), and zones whose game names differ only by left/right. A merged Pair row (Hulk legs) downs or kills only when both zones are destroyed. It uses every anatomy table of the page that fits the unit (pages with tabs such as "Intact" and "Armor Broken" have one table per tab). When several wiki rows fit, the tool takes the row with the fewest other differences (Dur%, To Main, cap, Con, Fatal, explosion), then the row whose name shares the most words with the zone name (left/right also count as "side", back as "rear") and has the fewest other words, then the row of the better-fitting table, then the row that fewer zones of the unit got. A part listed both as it is and with a "(Broken ... Armor)" note, with the same values, is one zone in the game: the zone gets the plain name and the pictures of both rows. `--dry-run` writes nothing, and `--save-pages FILE` / `--pages-json FILE` save or reuse the fetched pages.

The faction and subfaction icons in `assets/icons/` come from the wiki Factions page; the size icons (`size-*.svg`) are made for this project. The tag colors in `enemies/tags.js` are the colors of the faction icons; a subfaction tag uses the color of its faction.

Enemy zone fields:

| Field | Meaning |
|-------|---------|
| health | Zone health; -1 means the zone uses main health |
| Con | Constitution ("bleed" on the wiki): a health pool that drains over time once health reaches 0 |
| AV | Armor value |
| Dur% | Share of a hit that uses the attack's durable damage (DUR) instead of its standard damage (DMG) |
| ToMain% | Share of part damage that also goes to main health |
| MainCap | 1 if the damage passed to main is capped by the part's remaining health |
| ExTarget | `Part` if explosions damage the zone itself, `Main` if they go through the Main zone |
| ExMult | Explosion damage multiplier |
| IsFatal, FatalPair | See above |

## Damage model

The model follows the [OTL research](https://helldiversotl.com/research/) where it covers a rule, and the DiversDex spreadsheet otherwise. For each hit of a selected attack against a zone:

```
part damage = floor((DMG × (1 − Dur%) + DUR × Dur%) × armor factor × explosion factor)
main damage = ceil(part damage × ToMain%)
```

- Armor factor: 0 if AP < AV, 0.65 if AP = AV, 1.0 if AP > AV.
- Explosion factor: the zone's `ExMult` for explosive attacks; `-`, 0 or a missing value means the zone takes no explosion damage. It is 1.0 for other attacks.
- Part damage is rounded down after all factors. Damage passed to main is rounded up.
- `MainCap`: a hit can pass at most the part's remaining HP to main. Hits before the breaking hit pass their full transfer, the breaking hit passes only the HP that was left, and later hits pass nothing.
- Explosions do not damage parts with `ExTarget: Main`; the game handles them through the Main zone. The calculator works out the explosion against the Main zone's AV, Dur% and ExMult and applies it to main health, so the part takes no damage from it.
- The calculator assumes a point-blank hit: no projectile speed falloff, no explosion distance falloff, and one AP value per attack (the game can pick a different AP by hit angle).

Shots are counted per firing cycle, where a cycle is every selected attack × its hit count. In the Damage Calculator tab, the shot count shown for a zone depends on its outcome badge:

| Badge | Meaning | Shots shown |
|-------|---------|-------------|
| Kill | Destroying the zone kills the enemy (`IsFatal`; a `FatalPair` zone is not a kill on its own) | the lower of zone shots and main-health shots |
| Main | The zone can deplete main health before it breaks | main-health shots |
| Limb | The zone breaks before main health would deplete | zone shots |
| Part | The zone can be destroyed, but that does not kill the enemy | zone shots |
