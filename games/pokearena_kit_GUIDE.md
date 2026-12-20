# PokeArena Modular Kit — Web Editor Guide

Import **`pokearena_kit.spack`** in **ShawntyEngine Cloud Studio → Dashboard → Import Package → New Project** (or run locally with `./bin/framework --server --project-dir games/pokearena_kit --port 7777`).

## What's Already Set Up
- **4 Elemental Fighters** (each with Base → Evolved → Limited-Time Mega forms + 4 abilities):
  - `prefabs/char_ember.prefab` — Emberfox (`Fire`) → Blazehound → MEGA INFERNO (12s)
  - `prefabs/char_tide.prefab` — Tidefin (`Water`) → Riptide → MEGA ABYSS (12s)
  - `prefabs/char_bloom.prefab` — Bloomling (`Grass`) → Thornback → MEGA FLORA (13s)
  - `prefabs/char_spark.prefab` — Sparkpup (`Electric`) → Voltwolf → MEGA STORM (11s)
- **Lobby & Room Hub (`scenes/main.scene`)**:
  - Top row: 4 Character Select pedestals (walk onto one or press `Q` to cycle).
  - Left side: `Room 1`, `Room 2`, `Room 3` pads.
  - Right side: `Emerald Meadow`, `Cinnabar Volcano`, `Seafoam Ice` arena selector pads.
  - Bottom center: `Toggle CPU Bot` pad + green `START MATCH` pad.
  - Practice XP Crystal & Mega Shard right in the lobby so you can test Evolution (`F`) and Mega Evolution (`R`) immediately!
- **3 Playable Arenas (`scenes/meadow.scene`, `scenes/volcano.scene`, `scenes/seafoam.scene`)**:
  - Each has auto-merged `tilemap` walls, `parallax` floors, cover crates, Heal/XP/Mega orbs, and a unique 0 ms predicted `effector` zone (`Tailwind`, `Lava Slow Pool`, `Frost Whirlpool`).

## Controls
- **Move / Aim:** `WASD` / Mouse
- **4 Abilities:** `1 / LMB`, `2 / RMB` (Beam — triggers **Beam Clash** when two collide!), `3`, `4 / E`
- **Dodge Dash / Beam Clash Mash:** `Space`
- **Evolve (permanent):** `F` (when XP bar is full)
- **Mega Evolve (limited time):** `R` (when Mega gauge is full)
- **Switch Fighter (in Lobby):** `Q` or walk onto a pedestal

## How to Add a New Ability (No Code Required)
1. Open any `prefabs/char_*.prefab` in the Web Editor.
2. Select one of its **4 `AbilitySlot` scripts** in the Inspector.
3. Adjust dropdowns & sliders:
   - `slot` (`1`–`4`), `ability_name`, `element` (`Fire`, `Water`, `Grass`, `Electric`, `Normal`)
   - `kind`: `projectile`, `beam`, `aoe_burst`, `shield`, `dash_strike`, or `volley`
   - `damage`, `cooldown`, `speed`, `lifetime`, `size`, `knockback`, `heal_on_cast`, `projectile_count`, `spread_deg`
   - `prefab` picker (duplicate `proj_fire.prefab` to make custom sprites/lights/sizes)
   - `can_clash` toggle (enables head-on **Beam Clashes**!)
4. Save & restart the server.

## How to Tune Evolution or Mega Evolution
1. Open any `prefabs/char_*.prefab` in the Web Editor.
2. Expand its **`Fighter` script** in the Inspector:
   - **Evolution (Permanent):** `evo_enabled`, `evo_name`, `evo_sprite`, `evo_xp_needed`, `evo_hp_bonus`, `evo_dmg_mult`, `evo_speed_mult`, `evo_size_scale`.
   - **Mega Evolution (Limited Time):** `mega_enabled`, `mega_name`, `mega_sprite`, `mega_charge_needed`, **`mega_duration`** (seconds!), `mega_dmg_mult`, `mega_speed_mult`, `mega_size_scale`, `mega_color`.

## How to Add a 5th Character
1. In the **Pixel Editor** (or Sprite Upload), create a 6-frame horizontal strip (`base0, base1, evo0, evo1, mega0, mega1`) with clips `base`, `evolved`, `mega`.
2. Duplicate `prefabs/char_ember.prefab` → rename to `char_shadow.prefab`.
3. Edit its `Fighter` properties + 4 `AbilitySlot` scripts in the Inspector.
4. Add `"char_shadow"` to `ROSTER` in `scripts/session_store.py` (for `Q` cycling and CPU Bot picks).
5. In `scenes/main.scene`, duplicate a Character Pedestal entity and set its `char_prefab` property to `char_shadow`.

## How to Add a New Arena or Room
- **New Room:** Duplicate a `RoomPad` entity in `scenes/main.scene` and update its `room_id`.
- **New Arena:** Duplicate `scenes/meadow.scene`, redesign the `tilemap` / `effector` / `light2d` / cover crates, add its key to `ARENAS` in `scripts/session_store.py`, and drop an `ArenaPad` pointing at it in `scenes/main.scene`.
