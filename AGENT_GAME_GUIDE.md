# ShawntyEngine — AI Agent Game Authoring Guide

> **Single-file complete reference for AI coding agents.** Read this file to design, build, script, package, import, and test complete 2D multiplayer games for **ShawntyEngine** with zero guesswork.

---

## 1. Mental Model (Read First)

ShawntyEngine is a **server-authoritative 2D multiplayer game engine** (C++ / OpenGL 3.3 / ENet / miniaudio / embedded Python 3) paired with **ShawntyEngine Cloud Studio** (browser editor + REST API).

- **Authoritative Server:** Runs physics, collisions, triggers, and **all Python gameplay scripts** (`scripts/*.py`). Clients never receive or execute Python code.
- **Native Desktop Client:** Downloads visual/audio/scene assets automatically over UDP, runs **0 ms client-side prediction** for the local player's movement + `effector` + `mover` components, and smoothly interpolates remote players.
- **Coordinate System:**
  - `+X` = right, `+Y` = up, angles in **radians** (CCW) inside JSON and Python.
  - `transform.position` is the **entity center** — **EXCEPT** for entities with a `tilemap` component, where `transform.position` is the **bottom-left corner** `(col=0, row=0)` of the grid.

---

## 2. How to Deliver a Complete Game Project

Choose the delivery workflow that matches your environment:

### Workflow 0 (Fastest & Direct): ShawntyEngine MCP Server (`POST /mcp`)
If you are connected to the **ShawntyEngine MCP Server** (`https://shawntyengine.centralindia.cloudapp.azure.com/mcp` or `http://localhost:3001/mcp` using a `shw_...` Personal API Key):
1. Call `create_project` (or `list_projects` + `get_workspace`).
2. Paint sprites directly with `create_pixel_sprite` (ASCII pixel frames + hex palette → auto-generates `.png`, 32-bit `.tga`, `.ssheet`, `.anim`, `.objasset`) and generate sound effects with `create_sfx`.
3. Author prefabs (`save_prefab`), scenes (`save_scene` / `upsert_entity`), and AST-verified Python scripts (`save_script`).
4. Call `control_server` (`action: "start"`) and inspect `get_server_logs` to verify zero Python tracebacks, then hand the user the live `joinAddress`!

### Workflow A (Offline / External Agents): Build a `.spack` Package
A `.spack` file is a **standard ZIP archive** that the user imports in one click via **Cloud Studio Dashboard → Import Package → New Project** (or into an existing project via **Settings → Packages → Import**).

#### Required `.spack` ZIP Directory Layout
All filenames must match `^[A-Za-z0-9_.-]+$` (no `..`, no nested subfolders inside asset dirs, max 500 entries, max 64 MB uncompressed):

```text
my_game.spack (ZIP)
├── package.json              # Package metadata
├── project.json              # Startup scene, default player prefab, physics & keybinds
├── scenes/
│   ├── main.scene            # Required default scene (JSON)
│   └── level2.scene          # Optional additional scenes
├── prefabs/
│   ├── player.prefab         # Required if defaultPlayerPrefab == "player"
│   └── bullet.prefab         # Any spawned prefabs
├── scripts/
│   ├── player.py             # Server-side Python scripts
│   └── enemy.py
├── objects/
│   └── hero.objasset         # Links spritesheet + animations for objectId "hero"
├── spritesheets/
│   └── hero.ssheet           # Frame rects in pixels
├── animations/
│   └── hero.anim             # Named clips (e.g. idle, run)
├── textures/
│   ├── hero.png              # PNG (browser Studio preview)
│   └── hero.tga              # REQUIRED for C++ client: uncompressed 32-bit BGRA TGA!
└── audio/
    ├── jump.wav              # Optional .wav, .mp3, or .flac clips
    └── theme.wav
```

> **CRITICAL TEXTURE RULE:** Every sprite `objectId` (e.g. `"hero"`) needs **all 5 pieces** in a `.spack`:
> `objects/hero.objasset`, `spritesheets/hero.ssheet`, `animations/hero.anim`, `textures/hero.png`, AND `textures/hero.tga` (**uncompressed, bottom-up 32-bit BGRA TGA**: header byte `2 = 2`, byte `16 = 32`, byte `17 = 0x08`).
> If you upload via the Cloud REST API instead (`POST /api/projects/:id/sprites/pixel-save` or `/assets/upload`), the backend auto-generates the `.tga` for you.

#### Minimal `package.json`
```json
{
  "format": "shawnty-package",
  "version": 1,
  "name": "my_game",
  "sourceProject": "My Game"
}
```

#### Minimal `project.json`
```json
{
  "defaultPlayerPrefab": "player",
  "initialScene": "main",
  "preventPlayerPushing": true,
  "playersTransparent": false,
  "keybinds": [
    { "key": "A / D", "action": "Move" },
    { "key": "Space", "action": "Jump" },
    { "key": "Left Click", "action": "Fire" }
  ]
}
```

### Workflow B: Cloud Studio REST API (Direct Creation)
Base URL: `http://localhost:3001` (local) or `https://shawntyengine.centralindia.cloudapp.azure.com` (production).

1. **Authenticate:** `POST /api/auth/login` `{ "email": "...", "password": "..." }` → returns `{ "token": "..." }`. Pass `Authorization: Bearer <token>` on all calls.
2. **Import `.spack` directly as a new project:**
   `POST /api/projects/import-package` (`multipart/form-data`: `package` = `.spack` file, `name` = project name).
3. **Or create and edit piece by piece:**
   - Create project: `POST /api/projects` `{ "name": "My Game", "template": "empty" | "platformer" | "car" | "topdown" | "space" }`
   - Save settings: `PUT /api/projects/:id/settings`
   - Save scene: `PUT /api/projects/:id/scenes/:sceneName` `{ "scene": { ... } }` (or `POST /api/projects/:id/scenes` for extra scenes)
   - Create/update text assets (`prefabs`, `scripts`, `objects`, `spritesheets`, `animations`):
     `POST /api/projects/:id/:type` `{ "name": "...", "content": "..." }` / `PUT /api/projects/:id/:type/:name`
   - Atomic sprite + animation upload (auto-generates `.png`, `.tga`, `.ssheet`, `.anim`, `.objasset`!):
     `POST /api/projects/:id/sprites/pixel-save` (`multipart/form-data`: `file` = horizontal PNG strip, `name`, `frameWidth`, `frameHeight`, `frameCount`, `fps`, `clipName`, `overwrite: "true"`)
   - Upload audio: `POST /api/projects/:id/audio/upload` (`multipart/form-data`: `file` = `.wav`/`.mp3`/`.flac`)
   - Control game server: `POST /api/projects/:id/server/start | restart | stop`

### Workflow C: Local Standalone Testing (If Inside This Repo)
Place the exact unzipped project folder in a directory `<dir>` (with `manifest.json` `{ "initialScene": "scenes/main.scene" }`), then run:
```bash
./bin/framework --server --project <dir> --port 7777
./bin/framework --connect 127.0.0.1:7777 --guest --name Tester1
```

---

## 3. Exact Asset File Formats

### 3.1 Text Assets (`objects/`, `spritesheets/`, `animations/`)
**`objects/hero.objasset`:**
```text
spritesheet:hero
animations:hero
```

**`spritesheets/hero.ssheet`** (horizontal strip of 4 frames, each 32×32 px):
```text
texture:hero
0: x=0 y=0 w=32 h=32
1: x=32 y=0 w=32 h=32
2: x=64 y=0 w=32 h=32
3: x=96 y=0 w=32 h=32
```

**`animations/hero.anim`:**
```text
clip:idle
0: frame=0 duration=0.25
1: frame=1 duration=0.25
clip:run
0: frame=0 duration=0.10
1: frame=1 duration=0.10
2: frame=2 duration=0.10
3: frame=3 duration=0.10
```

### 3.2 Procedural PNG + TGA + WAV Encoders (Zero External Dependencies)
When generating `.spack` files from Python, you can write pixel-crisp RGBA textures directly into both `.png` and uncompressed 32-bit bottom-up `.tga` using only Python stdlib (`struct`, `zlib`, `wave`):

```python
import struct, zlib

def encode_tga_rgba(width, height, rgba_bytes):
    """Uncompressed bottom-up 32-bit BGRA TGA required by ShawntyEngine C++ client."""
    header = struct.pack('<BBBHHBHHHHBB', 0, 0, 2, 0, 0, 0, 0, 0, width, height, 32, 0x08)
    out = bytearray(header)
    # Bottom-up row order, BGRA channel order
    for y in range(height - 1, -1, -1):
        row = y * width * 4
        for x in range(width):
            i = row + x * 4
            r, g, b, a = rgba_bytes[i], rgba_bytes[i+1], rgba_bytes[i+2], rgba_bytes[i+3]
            out.extend((b, g, r, a))
    return bytes(out)

def encode_png_rgba(width, height, rgba_bytes):
    """Standard RGBA PNG for Cloud Studio browser preview."""
    def chunk(tag, data):
        return struct.pack('>I', len(data)) + tag + data + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)
    raw = bytearray()
    for y in range(height):
        raw.append(0)
        raw.extend(rgba_bytes[y * width * 4 : (y + 1) * width * 4])
    ihdr = struct.pack('>IIBBBBB', width, height, 8, 6, 0, 0, 0)
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(bytes(raw), 6)) + chunk(b'IEND', b'')
```

---

## 4. Scene & Prefab JSON Schemas

### 4.1 Scene Schema (`scenes/main.scene`)
```json
{
  "version": 1,
  "scene": {
    "name": "main",
    "settings": {
      "spawnPosition": [-4.5, -1.0],
      "playerPrefab": "player",
      "gravity": [0, -25]
    },
    "camera": {
      "position": [0, 1.0],
      "scale": 1.15,
      "followPlayer": true,
      "smoothness": 8.0,
      "followOffset": [0, 0.8],
      "deadzone": [0.8, 0.5],
      "lookAhead": 0.3,
      "useBounds": true,
      "boundsMin": [-12, -3.5],
      "boundsMax": [12, 9.5]
    },
    "lighting": {
      "enabled": true,
      "ambientColor": [0.35, 0.42, 0.62],
      "ambientIntensity": 0.72
    },
    "entities": [
      {
        "editorId": "ent_floor",
        "name": "Floor",
        "category": "Ground",
        "components": { }
      }
    ],
    "relationships": [],
    "ui": []
  }
}
```
> **Note on `category`:** Built-in categories are `"Environment"`, `"Ground"`, `"Player"`, `"Enemy"`, `"Projectile"` (or custom names configured in project settings).

### 4.2 Prefab Schema (`prefabs/player.prefab`)
```json
{
  "version": 1,
  "prefab": {
    "name": "Player",
    "category": "Player",
    "components": {
      "transform": { "position": [0, 0], "size": [1.0, 1.0], "rotation": 0 },
      "sprite": { "objectId": "hero", "frameIndex": 0, "layer": "Player" },
      "animator": { "objectId": "hero", "defaultClip": "idle", "speed": 1.0, "loop": true },
      "collider": { "autoBounds": true, "localSize": [1.0, 1.0], "localOffset": [0, 0], "isTrigger": false, "layer": 2, "layerMask": 4294967295 },
      "rigidbody": { "bodyType": "Dynamic", "drag": 2.0, "useGravity": true, "gravityScale": 2.0 },
      "controller": { "type": "platformer", "speed": 6.0, "jump": 18.0, "groundCategories": ["Ground", "Environment"] },
      "script": { "path": "scripts/player.py", "class": "Player" }
    }
  }
}
```

---

## 5. Complete Component JSON Reference

Every component goes inside `entity.components` (exact field names verified against `serialization/sceneserializer.cpp`):

| Component Key | Exact JSON Fields | Notes |
|---|---|---|
| `transform` | `{ "position": [x, y], "localPosition": [x, y], "size": [w, h], "rotation": rad }` | Required on every entity. |
| `sprite` | `{ "objectId": "hero", "frameIndex": 0, "layer": "Background" \| "Foreground" \| "Player" \| "UI" }` | `objectId` matches `objects/<id>.objasset`. Default layer is `"Foreground"`. |
| `animator` | `{ "objectId": "hero", "defaultClip": "idle", "speed": 1.0, "loop": true }` | Plays `defaultClip` from `animations/<id>.anim`. |
| `collider` | `{ "enabled": true, "autoBounds": true, "localSize": [w, h], "localOffset": [ox, oy], "isTrigger": false, "layer": 0, "layerMask": 4294967295 }` | Default physics layers: `0=Default, 1=Ground, 2=Player, 3=Enemy, 4=Projectile, 5=Trigger, 6=FX, 7=Water`. |
| `rigidbody` | `{ "bodyType": "Static" \| "Kinematic" \| "Dynamic", "mass": 1.0, "drag": 2.0, "elasticity": 0.0, "useGravity": true, "gravityScale": 1.0 }` | Players & movable objects use `"Dynamic"`; bullets/platforms use `"Kinematic"`. |
| `controller` | **Platformer:** `{ "type": "platformer", "speed": 6.5, "jump": 18.0, "fallGravity": 1.6, "maxFallSpeed": 28.0, "coyoteTime": 0.08, "airControl": 0.85, "groundCheckDist": 0.12, "groundCategories": ["Ground", "Environment"] }`<br>**Top-Down:** `{ "type": "topdown", "speed": 7.5, "acceleration": 35.0, "damping": 10.0 }`<br>**Car:** `{ "type": "car", "speed": 12.0, "acceleration": 18.0, "damping": 5.0, "turnSpeed": 3.2, "grip": 6.0, "brakeForce": 20.0, "reverseFactor": 0.5, "minSteerSpeed": 0.5 }`<br>**Spaceship:** `{ "type": "spaceship", "speed": 12.0, "acceleration": 16.0, "damping": 0.6, "turnSpeed": 3.8 }` | Predicted at 0 ms on the client! (`"spaceship"`, not `"space"`). |
| `effector` | `{ "enabled": true, "mode": "bounce" \| "impulse" \| "force" \| "radial" \| "surface", "direction": [0, 1], "strength": 21.0, "preservePerpendicular": true, "layerMask": 4294967295 }` | Attach alongside `collider: { isTrigger: true }`. **0 ms predicted** on client + server! Use `"bounce"` for trampolines, `"impulse"` for nitro pads, `"force"` for wind tunnels, `"radial"` for shockwaves/gravity wells (negative strength pulls), `"surface"` for ice/mud drag. |
| `mover` | `{ "enabled": true, "mode": "pingpong" \| "linear" \| "orbit", "offset": [4.0, 0.0], "speed": 1.0, "phase": 0.0, "spinSpeed": 0.0, "carryBodies": true }` | `offset` is the half-travel vector (for `"pingpong"` / `"linear"`) or ellipse radii (for `"orbit"`) around initial `transform.position`. Attach to `Kinematic` rigidbody platforms for **0 ms predicted** carry physics! |
| `tilemap` | `{ "enabled": true, "objectId": "grass_tile", "layer": "Background", "tileSize": 1.0, "width": 24, "height": 1, "tiles": [0, 0, ...], "generateColliders": true, "physicsLayer": 1, "layerMask": 4294967295, "sortOrder": -5 }` | `tiles` length = `width * height`, row-major from bottom-left `(row=0)` up; `-1` = empty, `>= 0` = spritesheet frame index. Solid tiles **auto-merge** into minimal box colliders (supports `OnCollisionEnter`, `raycast`, `box_cast`, `circle_cast`, `overlap_box`). |
| `parallax` | `{ "enabled": true, "factor": [0.3, 0.15], "repeatX": true, "repeatY": false, "autoScroll": [-0.3, 0], "sortOrder": -50 }` | Attach alongside `sprite`. Use `factor: [1, 1]` + `repeatX: true, repeatY: true` for crisp tiled floors/decks; `factor < 1` for distant sky/starfields. |
| `light2d` | `{ "enabled": true, "color": [1.0, 0.85, 0.45], "intensity": 1.5, "radius": 6.0, "falloff": 1.5, "innerAngleDeg": 360, "outerAngleDeg": 360, "flicker": 0.05, "glow": 0.25, "localOffset": [0, 0] }` | Up to 32 simultaneous GPU lights. Use `outerAngleDeg < 360` for spotlights/headlights (aligned with entity rotation). |
| `particles` | `{ "enabled": true, "emitting": true, "emitRate": 14, "burstCount": 20, "burstOnStart": false, "lifetimeMin": 0.3, "lifetimeMax": 0.7, "speedMin": 0.8, "speedMax": 2.5, "angleDeg": 90, "spreadDeg": 45, "gravity": -3.0, "drag": 0.5, "sizeStart": 0.2, "sizeEnd": 0.02, "colorStart": [1,0.85,0.3,1], "colorEnd": [1,0.3,0.1,0], "shape": "circle" \| "square" \| "spark", "additive": true, "localOffset": [0, 0], "spawnRadius": 0.2 }` | GPU-batched client-side emitter. Trigger extra bursts from Python via `entity.burst_particles(count)`. |
| `audioSource` | `{ "enabled": true, "clip": "hum", "bus": "sfx" \| "music", "volume": 0.6, "pitch": 1.0, "loop": true, "playOnStart": true, "spatial": true, "maxDistance": 18.0 }` | Clip name matches `audio/<clip>.wav` (stem without extension). |
| `raycasts` | `[ { "name": "sight", "offset": [0, 0], "direction": [1, 0], "length": 8.0, "rotateWithEntity": true, "hitTriggers": false, "enabled": true, "layerMask": 4294967295 } ]` | Bind in Python via `sight: shawnty.Raycast = "sight"` or `entity.get_raycast("sight")`. |
| `script` / `scripts` | Single: `{ "path": "scripts/foo.py", "class": "Foo", "properties": { "speed": 5.0 } }`<br>Multiple: `[ { "path": "...", "class": "...", "properties": {} } ]` | Multiple scripts per entity are supported via `scripts: [...]`. |

---

## 6. Complete `import shawnty` Python Scripting API

### 6.1 Script Class Lifecycle Hooks
Every script file defines one or more plain Python classes (no base class needed):

```python
import shawnty
from shawnty import Vec2

class MyBehavior:
    # Inspector-editable exported fields (overridable per entity in scene JSON):
    # @header("Combat")
    # @export_range(1, 20, 1) speed
    speed = 6.0
    bullet_prefab: shawnty.Prefab = "bullet"
    sight: shawnty.Raycast = "sight"

    def OnStart(self, entity, input):
        pass

    def OnUpdate(self, entity, dt, input):
        pass

    def OnCollisionEnter(self, entity, other, input):
        pass

    def OnCollisionExit(self, entity, other, input):
        pass

    def OnTriggerEnter(self, entity, other, input):
        pass

    def OnTriggerExit(self, entity, other, input):
        pass

    def OnPlayerJoined(self, entity, player):
        pass

    def OnPlayerLeft(self, entity, player):
        pass

    def OnDestroy(self, entity):
        pass
```

### 6.2 `shawnty` Module Functions
```python
# Entities & Prefabs
shawnty.spawn(prefab_name: str, position: Vec2 = Vec2(0,0)) -> Entity
shawnty.create_entity(name: str, position=Vec2(0,0), size=Vec2(1,1), sprite="", category="Environment", layer="Foreground", collider="", body="", gravity=False, script="", script_class="", properties={}) -> Entity
# collider: "" | "solid" | "trigger"  ;  body: "" | "static" | "kinematic" | "dynamic"
shawnty.find(name: str) -> Entity | None
shawnty.find_all(name: str | None = None, category: str | None = None) -> list[Entity]
shawnty.get_players() -> list[Entity]
shawnty.is_server() -> bool

# Physics Queries (returns Hit {entity, point, normal, distance} or None)
shawnty.raycast(origin: Vec2, direction: Vec2, length: float, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF)
shawnty.box_cast(start: Vec2, end: Vec2, size: Vec2, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF)
shawnty.circle_cast(start: Vec2, end: Vec2, radius: float, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF)
shawnty.overlap_box(center: Vec2, size: Vec2) -> list[Entity]

# Timers & Scenes
shawnty.time() -> float
shawnty.after(seconds: float, callback) -> int       # One-shot timer
shawnty.every(seconds: float, callback) -> int       # Repeating timer
shawnty.cancel(timer_id: int) -> None                # Cancel an after()/every() timer
shawnty.change_scene(scene_path: str) -> None        # Project-relative path, e.g. "scenes/level2.scene"

# HUD Text (pass player=entity for one client, or player=None for everyone)
shawnty.set_hud(key: str, text: str, x=24.0, y=24.0, color=(1.0, 1.0, 1.0), player=None)
shawnty.clear_hud(key: str, player=None)

# Audio (clip = filename stem in audio/, e.g. "coin" for audio/coin.wav)
shawnty.play_sound(clip: str, volume=1.0, pitch=1.0, entity=None, position=None, max_distance=18.0, player=None)
shawnty.play_music(clip: str, volume=0.6, loop=True, player=None)
shawnty.stop_music(player=None)

# Particles (networked instant GPU burst)
shawnty.emit_particles(position: Vec2, count=16, color=(1,0.85,0.3,1), color_end=None, speed=4.0, spread=360.0, angle=90.0, gravity=-6.0, size=0.22, size_end=0.03, lifetime=0.45, shape="circle", additive=True, player=None)

# Camera Effects (ALWAYS pass player=... in multiplayer for per-player effects!)
shawnty.camera_shake(intensity=0.45, duration=0.25, frequency=28.0, player=None)
shawnty.set_camera_zoom(scale: float, smoothness=6.0, player=None)
shawnty.set_camera_position(position: Vec2, duration=0.0, player=None)
shawnty.set_camera_bounds(min_pos: Vec2, max_pos: Vec2, enabled=True, player=None)
shawnty.reset_camera(player=None)

# 2D Ambient Lighting
shawnty.set_ambient_light(color=(0.28, 0.32, 0.44), intensity=0.4, enabled=True, player=None)
```

### 6.3 Entity & Component Proxies
- **`Entity`**: `.get_name()`, `.get_id()`, `.is_alive()`, `.get_category()`, `.position` (Vec2), `.destroy()`, `.get_script(class_name="")`, `.get_scripts()`, `.get_input()`, `.burst_particles(count=0, player=None)`, plus getters/adders:
  - `.get_transform()` → `.position`, `.size`, `.rotation`, `.local_position`, `.get_world_position()`
  - `.get_rigidbody()` → `.velocity`, `.mass`, `.drag` / `.damping`, `.elasticity`, `.use_gravity`, `.gravity_scale`, `.add_force(v)`, `.apply_impulse(v)`
  - `.get_collider()` → `.is_trigger`, `.layer`, `.layer_mask`
  - `.get_sprite()` → `.object_id`, `.frame`, `.layer`
  - `.get_animator()` → `.play(clip_name, loop=True)`, `.stop()`, `.has_animation(clip_name)`, `.is_playing`, `.set_speed(speed)`
  - `.get_controller()` → `.type`, `.speed`, `.jump`, `.acceleration`, `.damping`, `.turn_speed`, `.grip`, `.brake_force`, `.min_steer_speed`, `.max_fall_speed`
  - `.get_effector()` / `.add_effector(mode="bounce", direction=Vec2(0,1), strength=21.0, preserve_perpendicular=True, layer_mask=0xFFFFFFFF, enabled=True)` / `.remove_effector()` (`mode`: `"bounce" | "impulse" | "force" | "radial" | "surface"`)
  - `.get_mover()` / `.add_mover(mode="pingpong", offset=Vec2(4,0), speed=1.0, phase=0.0, spin_speed=0.0, carry_bodies=True, enabled=True)` / `.remove_mover()` (`mode`: `"pingpong" | "linear" | "orbit"`)
  - `.get_raycast(name="")` / `.get_raycasts()` → `.cast()`, `.is_colliding()`, `.get_collider()`, `.get_point()`, `.get_normal()`, `.get_distance()`
  - `.get_audio_source()` / `.add_audio_source(...)` / `.remove_audio_source()`
  - `.get_particles()` / `.add_particles(...)` / `.remove_particles()`
  - `.get_parallax()` / `.add_parallax(...)` / `.remove_parallax()`
  - `.get_light()` / `.add_light(...)` / `.remove_light()`
  - `.get_tilemap()` / `.add_tilemap(...)` / `.remove_tilemap()` → `.width`, `.height`, `.tile_size`, `.merged_collider_count`, `.get_tile(col, row)`, `.set_tile(col, row, id)`, `.fill_rect(col, row, w, h, id)`, `.clear()`, `.world_to_cell(pos)`, `.cell_to_world(col, row)`
- **`Input`**: `.is_key_down(k)`, `.is_key_pressed(k)`, `.is_key_released(k)`, `.is_mouse_down(b)`, `.is_mouse_pressed(b)`, `.get_aim() -> Vec2`
- **Key & Mouse Constants:** `KEY_W`, `KEY_A`, `KEY_S`, `KEY_D`, `KEY_Q`, `KEY_E`, `KEY_R`, `KEY_F`, `KEY_SPACE`, `KEY_SHIFT`, `KEY_CTRL`, `KEY_UP`, `KEY_DOWN`, `KEY_LEFT`, `KEY_RIGHT`, `KEY_1`..`KEY_9`, `MOUSE_LEFT`, `MOUSE_RIGHT`.
- **`Vec2`**: `Vec2(x, y)`, `.x`, `.y`, `+`, `-`, `*`, `-v`, `.length()`, `.normalized()`, `Vec2.zero()`, `Vec2.up()`, `Vec2.right()`.

---

## 7. Critical Rules & Pitfalls (Avoid These Bugs!)

1. **`Vec2` properties return copies — NEVER mutate `.x` or `.y` in place:**
   - **Wrong:** `entity.position.x += 5` (silently does nothing!)
   - **Right:** `pos = entity.position; entity.position = Vec2(pos.x + 5, pos.y)`
2. **Always pass `player=...` for per-player effects in multiplayer:**
   - Calling `shawnty.camera_shake(0.3, 0.2)` or `shawnty.set_hud(...)` without `player=` broadcasts to **every** connected client.
   - For projectile hits, record spawned projectile IDs on the shooter (`self.active_orbs.add(orb.get_id())`), then look up the owner on impact and call `shawnty.camera_shake(0.25, 0.15, player=shooter)`!
3. **Never script trampolines, boost pads, or moving platforms by setting `rb.velocity` on trigger:**
   - That causes 1-RTT rubberbanding on clients. Always use `effector` and `mover` components so both client and server simulate at **0 ms**; attach Python scripts only for HUD, sound, particles, and scoring!
4. **Never stretch a single sprite across long floors/walls:**
   - Use a `tilemap` component (`tileSize: 1.0`, `generateColliders: true`) for crisp repeating tiles + greedy auto-merged colliders (zero seam snags!).
5. **Never call `player.destroy()`:**
   - Players cannot be destroyed (raises `RuntimeError`). Respawn by setting `player.position = Vec2(x, y)` and `rb.velocity = Vec2(0, 0)`.
6. **Never block or `time.sleep()` in Python scripts:**
   - A 10-second watchdog kills stalled game servers. Use `shawnty.after(delay, fn)` or `shawnty.every(interval, fn)` and always guard callbacks with `if entity.is_alive():`.
7. **Always guard `shawnty.after(...)` callbacks against destroyed entities:**
   - Before accessing `entity` or `orb` inside a delayed callback, check `if entity.is_alive():`.
8. **Physics layer masks & triggers:**
   - Projectiles should usually be `Kinematic` + `isTrigger: true` so they fly straight without bouncing off players and trigger `OnTriggerEnter` on enemies/targets.
   - Spawn projectiles slightly outside the player's collider (`entity.position + direction * 1.1`) so they don't immediately hit the shooter.

---

## 8. Pre-Delivery Verification Checklist for Agents

Before handing a generated `.spack` or API-built project to the user, verify:
- [ ] `project.json` has valid `initialScene` matching `scenes/<name>.scene` and `defaultPlayerPrefab` matching `prefabs/<name>.prefab`.
- [ ] Every `sprite.objectId`, `animator.objectId`, and `tilemap.objectId` has matching `objects/<id>.objasset`, `spritesheets/<id>.ssheet`, `animations/<id>.anim`, `textures/<id>.png`, AND uncompressed 32-bit `textures/<id>.tga`.
- [ ] Every `script.path` (`scripts/<file>.py`) exists, passes `python3 -m py_compile`, and defines the exact `class` name referenced in JSON.
- [ ] Every `audioSource.clip` and `shawnty.play_sound("clip")` has a corresponding valid `audio/<clip>.wav` (or `.mp3`/`.flac`).
- [ ] `scenes/main.scene` sets `settings.spawnPosition` on clear empty space above the floor (not embedded inside a collider!).
- [ ] All player-specific `camera_shake` and `set_hud` calls pass `player=...`.
- [ ] `project.json` includes `keybinds` so testers can press `ESC → Keybinds` in the desktop client to see controls immediately.
