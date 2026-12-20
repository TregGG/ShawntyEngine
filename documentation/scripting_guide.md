# ShawntyEngine — Python Scripting Guide

## Overview

ShawntyEngine supports Python scripting through an embedded Python interpreter powered by [pybind11](https://pybind11.readthedocs.io/). Scripts are attached to entities in scene JSON files and can:

- **Read and modify** entity component properties (position, velocity, size, etc.)
- **Respond to input** (keyboard and mouse)
- **Handle trigger events** (OnTriggerEnter / OnTriggerExit)
- **Run per-frame logic** (OnUpdate)

> **Key principle:** Scripts only modify *properties*. All physics simulation, rendering, and networking is handled by the C++ engine. A script sets `velocity = Vec2(5, 0)` — the engine does the rest.

---

## Writing game logic

In cloud projects **scripts run only on the server**. Players see the result, because the server
syncs every entity. Copy `documentation/shawnty.pyi` next to your scripts for autocompletion.

### Events

| Method | Called |
|---|---|
| `OnStart(self, entity, input)` | Once, when the entity appears |
| `OnUpdate(self, entity, dt, input)` | Every frame |
| `OnTriggerEnter` / `OnTriggerExit(self, entity, other, input)` | A trigger is entered or left |
| `OnCollisionEnter` / `OnCollisionExit(self, entity, other, input)` | Two solid colliders begin or stop touching |
| `OnPlayerJoined` / `OnPlayerLeft(self, entity, player)` | On every script, also after a hot reload |
| `OnDestroy(self, entity)` | The entity is removed |

### Player input

Attach a script to the **player prefab**. Its `input` is that player's; elsewhere use
`player.get_input()`. The mouse is given as a position in the world:

```python
class Player:
    def OnUpdate(self, entity, dt, input):
        if input.is_mouse_pressed(shawnty.MOUSE_LEFT):
            direction = (input.get_aim() - entity.position).normalized()
            bullet = shawnty.create_entity("Bullet", entity.position + direction * 1.2, shawnty.Vec2(0.3, 0.3),
                                           sprite="player_box", category="Projectile", collider="trigger", body="kinematic")
            bullet.get_rigidbody().velocity = direction * 15
            shawnty.after(2, bullet.destroy)
```

Sent to the server: W A S D Q E R F, Space, Shift, Ctrl, Alt, Enter, Tab, arrows, 1-5 and the three mouse buttons.

### Movement

Clients predict movement so it feels immediate. That needs settings instead of a script; put a
`controller` into the player prefab:

```json
"controller": { "type": "platformer", "speed": 5, "jump": 18 }
```

`platformer` uses A/D and Space, `topdown` uses W/A/S/D, `car` uses W/S throttle/brake + A/D steer, and `spaceship` uses W/S thrust + A/D rotate. Scripts can change `speed`, `jump` and
`type` at any time through `entity.get_controller()`. With `"none"` your script moves the player by
setting `velocity` or `position`; that works for anything, but isn't predicted, so players notice
their ping. Without a controller, players keep the engine's default platformer controls.

### Physics Effectors (0 ms Client-Predicted)

Python scripts run only on the server, so mutating `rb.velocity` inside `OnTriggerEnter` introduces one round-trip of ping before the player feels a trampoline or boost pad. For zero-lag trampolines, boost strips, wind tunnels, gravity wells, and slow/speed fields, attach a **Physics Effector** in the Inspector or spawn/tune one live from Python:

```python
# Tune an existing effector attached in the Editor (replicates live to all clients)
eff = entity.get_effector()
if eff:
    eff.strength = 24.0
    eff.enabled = True

# Or spawn a temporary 0ms predicted gravity well / shockwave dynamically
well = shawnty.create_entity("GravityWell", entity.position + Vec2(3, 0), Vec2(4, 4), collider="trigger")
well.add_effector(mode="radial", strength=-35.0)  # modes: bounce | impulse | force | radial | surface
shawnty.after(3.0, lambda: well.is_alive() and well.destroy())
```

Use `entity.remove_effector()` to remove an effector at runtime. You can still attach Python scripts to the same entity for HUD messages, scoring, cooldowns, or dynamic aiming while the C++ effector handles 0 ms prediction on both server and client.

### Moving Platforms & Path Movers (0 ms Tick-Deterministic)

Setting `entity.position` from Python on a moving platform relies on dead reckoning, which can lag slightly near platform edges. Instead, attach a **Path Mover** component (`pingpong`, `linear`, or `orbit`) in the Inspector — or add/tune one from Python via `entity.get_mover()` / `entity.add_mover()` / `entity.remove_mover()` — so server and client evaluate the exact same position at every tick and automatically carry players standing on top:

```python
mv = entity.get_mover()
if mv:
    mv.speed = 1.5
    mv.carry_bodies = True
```

### Creating and finding

```python
shawnty.spawn("crate", Vec2(0, 5))                       # prefabs/crate.prefab
shawnty.create_entity("Coin", Vec2(2, 1), sprite="coin", collider="trigger",
                      script="coin", script_class="Coin", properties={"value": 5})
shawnty.find("Boss"); shawnty.find_all(category="Enemy"); shawnty.get_players()
boss.get_script().hp -= 10                               # another entity's script
entity.destroy()                                         # with its children, at the end of the frame
```

### Physics and time

```python
hit = shawnty.raycast(entity.position, Vec2(0, -1), 1.0, ignore=entity)   # None or a RaycastHit
if hit and hit.entity.get_name() == "Floor": ...
shawnty.box_cast(start, end, size); shawnty.circle_cast(start, end, radius); shawnty.overlap_box(center, size)
shawnty.after(1.5, self.explode); timer = shawnty.every(0.5, self.tick); shawnty.cancel(timer)
```

Timers end with the entity whose script started them.

### Limits

5000 entities, 10000 timers. A call that runs longer than 2 seconds is stopped with a
`TimeoutError`. Errors and `print` output appear in the editor console.

---

## Quick Start

### 1. Create a Python script

```python
# test_compiled/scripts/my_script.py
import shawnty

class MyScript:
    speed = 5.0  # Can be overridden from scene JSON

    def OnStart(self, entity, input):
        print(f"Hello from {entity.get_name()}!")

    def OnUpdate(self, entity, dt, input):
        transform = entity.get_transform()
        if input.is_key_down(shawnty.KEY_D):
            pos = transform.position
            transform.position = shawnty.Vec2(pos.x + self.speed * dt, pos.y)
```

### 2. Attach it in your scene JSON

```json
{
    "editorId": "my_entity",
    "name": "MyEntity",
    "category": "Environment",
    "components": {
        "transform": {
            "position": [0.0, 0.0],
            "size": [1.0, 1.0]
        },
        "script": {
            "path": "test_compiled/scripts/my_script.py",
            "class": "MyScript",
            "properties": {
                "speed": 10.0
            }
        }
    }
}
```

### 3. Run the game

The engine automatically:
1. Loads the `.py` file
2. Creates an instance of `MyScript`
3. Sets `speed = 10.0` (from JSON properties)
4. Calls `OnStart()` once
5. Calls `OnUpdate()` every frame

---

## Script Lifecycle

| Method | Signature | When Called |
|--------|-----------|------------|
| `OnStart` | `(self, entity, input)` | Once, after the scene loads |
| `OnUpdate` | `(self, entity, dt, input)` | Every frame |
| `OnTriggerEnter` | `(self, entity, other, input)` | When a collision begins with a trigger |
| `OnTriggerExit` | `(self, entity, other, input)` | When a collision ends with a trigger |
| `OnDestroy` | `(self, entity)` | When the entity is destroyed or scene exits |

> All methods are **optional**. If your script doesn't define `OnUpdate`, nothing happens each frame. The engine checks with `hasattr()` before calling.

### Lifecycle Order Per Frame

```
1. Physics simulation (C++, 60Hz fixed timestep)
   └── Trigger callbacks fire here (OnTriggerEnter/Exit)
2. Script OnUpdate (Python, every frame)
3. Camera movement (C++)
4. Animator updates (C++)
5. Registry cleanup (C++)
```

---

## API Reference

### `shawnty.Vec2`

A 2D vector (wraps `glm::vec2`).

```python
import shawnty

v = shawnty.Vec2(3.0, 4.0)
v.x                    # 3.0
v.y                    # 4.0
v.length()             # 5.0
v.normalized()         # Vec2(0.6, 0.8)

# Arithmetic
a + b                  # Vec2 addition
a - b                  # Vec2 subtraction
a * 2.0                # Scalar multiply
2.0 * a                # Scalar multiply (reverse)
-a                     # Negate

# Static methods
shawnty.Vec2.zero()      # Vec2(0, 0)
shawnty.Vec2.one()       # Vec2(1, 1)
shawnty.Vec2.up()        # Vec2(0, 1)
shawnty.Vec2.right()     # Vec2(1, 0)
shawnty.Vec2.distance(a, b)
shawnty.Vec2.dot(a, b)
```

---

### `shawnty.Entity`

A handle to an engine entity. Passed as the first argument to all script methods.

```python
entity.get_name()       # "PlayerCharacter"
entity.get_id()         # 42 (runtime EntityID)
entity.is_alive()       # True/False

# Get component proxies (returns None if component doesn't exist)
transform = entity.get_transform()   # Transform or None
rb = entity.get_rigidbody()          # RigidBody or None
col = entity.get_collider()          # Collider or None
anim = entity.get_animator()         # Animator or None

entity.destroy()        # Destroys the entity
```

---

### `shawnty.Transform`

Read/write access to an entity's position, size, and rotation.

```python
transform = entity.get_transform()

# Position (world space)
transform.position                    # Vec2
transform.position = shawnty.Vec2(5, 3)

# Local position (relative to parent)
transform.local_position              # Vec2
transform.local_position = shawnty.Vec2(1, 0)

# Size
transform.size                        # Vec2
transform.size = shawnty.Vec2(2, 2)

# Rotation (radians)
transform.rotation                    # float
transform.rotation = 1.57

# World position (accounts for parent chain)
transform.get_world_position()        # Vec2
```

---

### `shawnty.RigidBody`

Controls physics properties. The C++ physics engine handles the actual simulation.

```python
rb = entity.get_rigidbody()

# Velocity (direct read/write)
rb.velocity                            # Vec2
rb.velocity = shawnty.Vec2(5, 0)       # Set directly

# Forces and impulses
rb.add_force(shawnty.Vec2(0, 100))     # Continuous force (per frame)
rb.apply_impulse(shawnty.Vec2(0, 10))  # Instant velocity change

# Properties
rb.mass = 2.0                # float
rb.drag = 0.5                # Linear damping
rb.gravity_scale = 2.0       # Multiplier for gravity
rb.use_gravity = True         # Enable/disable gravity
rb.elasticity = 0.8          # Bounciness (0 = none, 1 = perfect)
```

**Common patterns:**

```python
# Horizontal movement (preserve vertical velocity for gravity)
vel = rb.velocity
rb.velocity = shawnty.Vec2(move_speed, vel.y)

# Jump
if input.is_key_pressed(shawnty.KEY_SPACE):
    rb.apply_impulse(shawnty.Vec2(0, 18.0))

# Stop all movement
rb.velocity = shawnty.Vec2.zero()
```

---

### `shawnty.Collider`

Read/write access to collider settings.

```python
col = entity.get_collider()

col.is_trigger                # bool — is this a trigger zone?
col.is_trigger = True

col.layer_mask                # uint32 bitmask
col.layer_mask = 0xFFFFFFFF   # Collide with all layers
```

---

### `shawnty.Animator`

Controls sprite animation playback.

```python
anim = entity.get_animator()

anim.play("run")              # Play clip by name
anim.play("attack", loop=False)
anim.stop()
anim.has_animation("idle")    # True/False
anim.is_playing               # bool (read-only)
anim.set_speed(2.0)           # Playback speed multiplier
```

---

### Audio (`shawnty.play_sound`, `shawnty.play_music`, `shawnty.stop_music`, `AudioSource`)

Trigger networked SFX and looping background music clips stored in your project's `audio/` folder (`.wav`, `.ogg`, `.mp3`, `.flac`). See [`audio.md`](./audio.md) for full details.

```python
# Global or 2D spatial sound effect
shawnty.play_sound("coin.wav", volume=0.9, pitch=1.1)
shawnty.play_sound("boom.wav", volume=1.0, entity=entity, max_distance=28.0)
shawnty.play_sound("pickup.wav", player=other)  # Private to one player

# Background music
shawnty.play_music("theme.ogg", volume=0.6, loop=True)
shawnty.stop_music()

# Entity-attached AudioSource component
src = entity.get_audio_source() or entity.add_audio_source(
    clip="thruster.wav", bus="sfx", volume=0.6, loop=True, spatial=True
)
src.pitch = 1.25
src.play()
```

---

### 2D Particles (`shawnty.emit_particles`, `ParticleEmitter`)

Spawn networked GPU-batched 2D particle bursts or control continuous emitters attached to entities. See [`particles.md`](./particles.md) for full details.

```python
# One-shot world burst (colors are 0..1 RGB or RGBA tuples)
shawnty.emit_particles(
    entity.position,
    count=18,
    color=(1.0, 0.85, 0.25, 1.0),
    color_end=(1.0, 0.3, 0.08, 0.0),
    speed=4.5,
    spread=360.0,
    gravity=-6.0,
    size=0.22,
    size_end=0.03,
    lifetime=0.45,
    shape="spark",     # "circle", "square", or "spark"
    additive=True,
)

# Entity-attached ParticleEmitter component
pt = entity.get_particles() or entity.add_particles(
    emit_rate=28.0, burst_count=16, shape="spark", additive=True
)
pt.emitting = True
pt.angle = 270.0
pt.spread = 35.0
pt.burst(20)                # Or entity.burst_particles(20)
```

---

### Camera Effects (`shawnty.camera_shake`, `set_camera_zoom`, `set_camera_position`, `set_camera_bounds`, `reset_camera`)

Trigger screen shake, smooth zoom transitions, temporary focus pans, and runtime world-bounds clamping from Python scripts. See [`camera.md`](./camera.md) for scene JSON follow/deadzone/look-ahead settings.

```python
# Screen shake (all players, or pass player=other for one client)
shawnty.camera_shake(intensity=0.5, duration=0.3, frequency=28.0)

# Smoothly zoom out to 1.5x view scale
shawnty.set_camera_zoom(1.5, smoothness=5.0)

# Pan to a landmark for 1.5 seconds, then automatically resume player follow
shawnty.set_camera_position(shawnty.Vec2(16.0, 4.0), duration=1.5)

# Clamp camera inside a boss arena
shawnty.set_camera_bounds(shawnty.Vec2(4.0, -6.0), shawnty.Vec2(28.0, 12.0), enabled=True)

# Restore scene defaults
shawnty.reset_camera()
```

---

### Parallax Backgrounds & 2D Lighting (`Parallax`, `Light2D`, `shawnty.set_ambient_light`)

Scroll and infinitely tile background sprites or shade scenes dynamically with up to 32 simultaneous GPU 2D lights. See [`parallax_and_lighting.md`](./parallax_and_lighting.md) for full JSON & visual details.

```python
# Parallax scrolling backdrop
px = entity.add_parallax(
    factor=shawnty.Vec2(0.35, 0.25),
    repeat_x=True,
    auto_scroll=shawnty.Vec2(-0.4, 0.0),
    sort_order=-20,
)

# Enable twilight ambient lighting across all clients
shawnty.set_ambient_light((0.28, 0.32, 0.48), intensity=0.38, enabled=True)

# Attach a flickering point or spotlight
light = entity.add_light(
    color=(1.0, 0.72, 0.3),
    intensity=1.7,
    radius=6.5,
    flicker=0.14,
    glow=0.28,
)
```

---

### 2D Tilemaps (`Tilemap`)

Paint or break tiles dynamically at runtime with automatic greedy collider merging. See [`tilemaps.md`](./tilemaps.md) for full details.

```python
tm = entity.get_tilemap() or entity.add_tilemap(
    object_id="grass_tile", width=24, height=12, tile_size=1.0, generate_colliders=True
)
tm.fill_rect(0, 0, 8, 1, 0)          # Auto-merges into 1 solid collider!
col, row = tm.world_to_cell(hit_pos)
tm.set_tile(col, row, -1)            # Carve a tile; colliders re-merge automatically
```

---

### `shawnty.Input`

Read-only access to keyboard and mouse state. Passed as the `input` argument to script methods.

```python
# Keyboard
input.is_key_down(shawnty.KEY_W)      # True while key is held
input.is_key_pressed(shawnty.KEY_W)   # True only on the frame key was pressed
input.is_key_released(shawnty.KEY_W)  # True only on the frame key was released

# Mouse
input.is_mouse_down(shawnty.MOUSE_LEFT)
input.is_mouse_pressed(shawnty.MOUSE_LEFT)
input.get_mouse_position()             # Vec2(x, y) in screen coords
```

---

### Key Constants

| Constant | Key |
|----------|-----|
| `KEY_W`, `KEY_A`, `KEY_S`, `KEY_D` | WASD movement |
| `KEY_Q`, `KEY_E`, `KEY_R`, `KEY_F` | Common actions |
| `KEY_SPACE` | Space bar |
| `KEY_ESCAPE` | Escape |
| `KEY_ENTER` | Enter/Return |
| `KEY_TAB` | Tab |
| `KEY_SHIFT` | Left Shift |
| `KEY_CTRL` | Left Control |
| `KEY_ALT` | Left Alt |
| `KEY_UP`, `KEY_DOWN`, `KEY_LEFT`, `KEY_RIGHT` | Arrow keys |
| `KEY_1` through `KEY_5` | Number keys |
| `MOUSE_LEFT`, `MOUSE_RIGHT`, `MOUSE_MIDDLE` | Mouse buttons |

---

## Editor Integration (Metadata / Enums)

You can expose script properties as dropdown menus in the ShawntyEngine editor Inspector by adding a special `# @export_enum` comment directly above the variable assignment in your script.

### General Options Dropdown
To create a dropdown with specific string options, list them separated by commas inside the parentheses:

```python
class MyScript:
    def OnStart(self, entity, input):
        # @export_enum(Red, Green, Blue) my_color
        if not hasattr(self, "my_color"):
            self.my_color = "Red"
```
*In the editor Inspector, `my_color` will now be a dropdown containing "Red", "Green", and "Blue".*

### Scene Selection Dropdown
To create a dropdown that automatically populates with a list of all existing `.scene` files in your project, use the special keyword `scenes`:

```python
class SceneTrigger:
    def OnStart(self, entity, input):
        # @export_enum(scenes) next_scene
        if not hasattr(self, "next_scene"):
            self.next_scene = "test_compiled/scenes/testscene2.scene"
```
*In the editor Inspector, `next_scene` will now be a dropdown listing all available scenes in your workspace, allowing you to easily link scenes without typing full paths.*

> **Syntax Note:** The syntax strictly requires the format `# @export_enum(options) variable_name` on a single line. The backend parser extracts this metadata without executing the Python code.

---

## Scene JSON Script Format

```json
"script": {
    "path": "test_compiled/scripts/my_script.py",
    "class": "MyScript",
    "properties": {
        "speed": 5.0,
        "jump_force": 18.0,
        "label": "\"Player One\""
    }
}
```

| Field | Type | Description |
|-------|------|-------------|
| `path` | string | Path to the `.py` file (relative to working directory) |
| `class` | string | Name of the Python class to instantiate |
| `properties` | object | Key-value pairs set as attributes on the instance |

**Property values** are parsed as JSON. Numbers become `float`/`int`, booleans become `True`/`False`, strings need escaped quotes (`"\"hello\""`).

---

## Trigger Events

Trigger callbacks fire when entities with colliders overlap. The physics system calls `OnTriggerEnter` when overlap begins and `OnTriggerExit` when it ends.

**Both entities** receive the callback — if entity A (trigger) overlaps entity B (player), both A's script and B's script get `OnTriggerEnter`.

```python
class SceneTrigger:
    def OnTriggerEnter(self, entity, other, input):
        # 'entity' = this entity (the trigger)
        # 'other' = the entity that entered
        print(f"{other.get_name()} entered {entity.get_name()}")

    def OnTriggerExit(self, entity, other, input):
        print(f"{other.get_name()} left {entity.get_name()}")
```

```python
class PlayerController:
    def OnTriggerEnter(self, entity, other, input):
        # 'entity' = this entity (the player)
        # 'other' = the trigger zone
        print(f"I entered {other.get_name()}")
```

---

## Error Handling

If a Python script raises an exception, the engine:
1. **Catches** the error
2. **Logs** it with `[ERROR]` including the script name and method
3. **Continues running** — the game doesn't crash

Example error output:
```
[ERROR][ScriptEngine] [scripts/broken.py.MyScript] OnUpdate error: NameError: name 'undefined_var' is not defined
```

---

## Architecture

```
┌────────────────────────────────────────────────┐
│              ScriptEngine (C++)                │
│                                                │
│  ┌──────────┐  ┌──────────┐  ┌──────────┐     │
│  │ Script 1 │  │ Script 2 │  │ Script 3 │     │
│  │ py::obj  │  │ py::obj  │  │ py::obj  │     │
│  └────┬─────┘  └────┬─────┘  └────┬─────┘     │
│       │              │              │           │
│  EntityHandle   EntityHandle   EntityHandle     │
│       │              │              │           │
│  ┌────┴──────────────┴──────────────┴────┐     │
│  │       EntityRegistryService           │     │
│  │   TransformComponent pools            │     │
│  │   RigidBodyComponent pools            │     │
│  │   ColliderComponent pools             │     │
│  │   AnimatorComponent pools             │     │
│  │   ScriptComponent pools (data only)   │     │
│  └───────────────────────────────────────┘     │
└────────────────────────────────────────────────┘
```

### Proxy Pattern

Scripts never touch raw C++ pointers. Instead, they interact through **proxy objects** (`TransformProxy`, `RigidBodyProxy`, etc.) that hold a registry reference and entity ID. Every property access goes through the registry, which validates that the entity is alive before returning data.

```
Python script                C++ Proxy              C++ Registry
    │                            │                        │
    │  transform.position        │                        │
    │──────────────────────────>│                        │
    │                            │  HasComponent(entId)   │
    │                            │───────────────────────>│
    │                            │  GetComponent(entId)   │
    │                            │───────────────────────>│
    │                            │  return .position      │
    │  Vec2(3.0, 4.0)           │<───────────────────────│
    │<──────────────────────────│                        │
```

### File Structure

```
framework/
├── scripting/
│   ├── bindings.h           # Proxy struct definitions
│   ├── bindings.cpp          # PYBIND11_EMBEDDED_MODULE(shawnty)
│   ├── scriptengine.h        # ScriptEngine class (PIMPL, no pybind11 in header)
│   └── scriptengine.cpp      # ScriptEngine implementation
├── objects/components/
│   └── scriptcomponent.h     # Data-only struct (scriptPath, className, properties)
├── levels/
│   ├── datadrivenscene.h     # Owns ScriptEngine member
│   └── datadrivenscene.cpp   # Init/attach/update/trigger wiring
└── test_compiled/
    └── scripts/
        ├── scene_trigger.py      # Example: trigger zone callbacks
        └── player_controller.py  # Example: WASD movement + jumping
```

---

## Examples

### Example 1: Moving Platform

```python
import shawnty
import math

class MovingPlatform:
    amplitude = 3.0
    speed = 2.0

    def OnStart(self, entity, input):
        self.start_pos = entity.get_transform().position
        self.time = 0.0

    def OnUpdate(self, entity, dt, input):
        self.time += dt
        offset = math.sin(self.time * self.speed) * self.amplitude
        t = entity.get_transform()
        t.position = shawnty.Vec2(self.start_pos.x, self.start_pos.y + offset)
```

### Example 2: Collectible Item

```python
import shawnty

class Collectible:
    def OnTriggerEnter(self, entity, other, input):
        # Only react to players
        if "Player" in other.get_name():
            print(f"Collected by {other.get_name()}!")
            entity.destroy()
```

### Example 3: Boss Room Camera Trigger

```python
import shawnty
from shawnty import Vec2

class BossRoomTrigger:
    """Locks the camera into a boss arena with dramatic shake & zoom."""

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        shawnty.camera_shake(0.55, 0.35, player=other)
        shawnty.set_camera_zoom(1.45, smoothness=5.0, player=other)
        shawnty.set_camera_position(Vec2(18.0, 3.0), duration=1.2, player=other)
        shawnty.set_camera_bounds(Vec2(6.0, -6.0), Vec2(30.0, 12.0), enabled=True, player=other)
```
