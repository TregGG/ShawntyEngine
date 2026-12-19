# 2D Particle Effects (`ParticleEmitter`)

ShawntyEngine includes a client-simulated, OpenGL 3.3 GPU-batched 2D particle system designed for zero-overhead sparks, fire, smoke, thruster trails, nitro exhaust, coin sparkles, and explosions.

---

## 1. Architecture Overview

- **Zero Server Simulation Cost**: Continuous emitters (`ParticleComponent`) are simulated purely on clients inside `ParticleSystem::Update(Scene*, dt)` (up to **4,096** live particles per scene).
- **Networked One-Shot Bursts**: Server Python scripts can fire instant particle bursts anywhere in the world via `shawnty.emit_particles(...)` or `entity.burst_particles(...)`, replicated as compact `PacketType::ParticleBurst` packets to all clients (or a specific player).
- **GPU Batched Rendering**: `SpriteRendererClass::DrawParticles` renders all active particles in **at most 2 draw calls** (one standard alpha-blended pass + one additive glow pass `GL_SRC_ALPHA, GL_ONE`) between scene sprites and UI overlays.
- **Procedural Shapes**: Three GPU-evaluated shapes with no texture required:
  - `"circle"` — soft radial glow falloff
  - `"square"` — crisp pixel-art square
  - `"spark"` — sharp diamond spark

---

## 2. `ParticleComponent`

Attach `ParticleComponent` in the Web Editor Inspector (`+ Add Component → Particle Emitter`, with one-click presets for **Sparks**, **Fire**, **Smoke**, **Coin Glow**, **Nitro**, and **Snow**) or from Python (`entity.add_particles(...)`).

### Scene JSON Format
```json
"particles": {
  "enabled": true,
  "emitting": true,
  "emitRate": 24.0,
  "burstCount": 16,
  "burstOnStart": false,
  "lifetimeMin": 0.35,
  "lifetimeMax": 0.75,
  "speedMin": 1.5,
  "speedMax": 4.2,
  "angleDeg": 90.0,
  "spreadDeg": 45.0,
  "gravity": -6.0,
  "drag": 0.6,
  "sizeStart": 0.24,
  "sizeEnd": 0.03,
  "colorStart": [1.0, 0.78, 0.25, 1.0],
  "colorEnd": [1.0, 0.28, 0.12, 0.0],
  "shape": "spark",
  "additive": true,
  "localOffset": [0.0, 0.0],
  "spawnRadius": 0.15
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `enabled` | bool | `true` | Master toggle for simulation and rendering. |
| `emitting` | bool | `true` | Continuously emits particles at `emitRate` particles/sec. |
| `emitRate` | float | `22.0` | Continuous emission rate (`0` – `240` particles/sec). |
| `burstCount` | int | `16` | Default particle count for `burstOnStart` or `burst()`. |
| `burstOnStart` | bool | `false` | Fires a single burst when the entity first enters the scene. |
| `lifetimeMin` / `lifetimeMax` | float | `0.35` / `0.75` | Randomized lifetime range per particle in seconds. |
| `speedMin` / `speedMax` | float | `1.5` / `4.2` | Initial velocity magnitude range in world units/sec. |
| `angleDeg` | float | `90.0` | Emission cone center direction in degrees (`0` = right, `90` = up, `270` = down). |
| `spreadDeg` | float | `60.0` | Total emission cone angle in degrees (`360` = full radial burst). |
| `gravity` | float | `-6.0` | Vertical acceleration in world units/sec² (negative = falls down, positive = rises like fire/smoke). |
| `drag` | float | `0.6` | Linear velocity damping per second. |
| `sizeStart` / `sizeEnd` | float | `0.24` / `0.03` | Particle diameter interpolated from birth to death (world units). |
| `colorStart` / `colorEnd` | `[r,g,b,a]` | amber → red fade | RGBA color curve in `0.0` – `1.0` interpolated over lifetime. |
| `shape` | string | `"circle"` | `"circle"`, `"square"`, or `"spark"`. |
| `additive` | bool | `true` | `true` for luminous glow (`GL_SRC_ALPHA, GL_ONE`); `false` for opaque/alpha smoke & dust. |
| `localOffset` | `[x, y]` | `[0.0, 0.0]` | World-unit emitter offset relative to entity center. |
| `spawnRadius` | float | `0.15` | Random circular spawn area radius around the emitter origin. |

---

## 3. Python Scripting API

### One-Shot World Burst (`shawnty.emit_particles`)
Spawn a networked particle burst anywhere without needing an emitter component:
```python
import shawnty

# Gold coin pickup sparkle
shawnty.emit_particles(
    entity.position,
    count=18,
    color=(1.0, 0.9, 0.25, 1.0),
    color_end=(1.0, 0.45, 0.05, 0.0),
    speed=4.8,
    spread=360.0,
    gravity=-6.0,
    size=0.22,
    size_end=0.03,
    lifetime=0.45,
    shape="spark",
    additive=True,
)
```

### Entity Emitter Component (`ParticleEmitter`)
```python
pt = entity.get_particles()
if not pt:
    pt = entity.add_particles(
        emit_rate=30.0,
        burst_count=20,
        shape="spark",
        additive=True,
        emitting=True,
    )

pt.emit_rate = 48.0
pt.angle = 270.0
pt.spread = 35.0
pt.gravity = -4.0
pt.burst(24)                    # Burst for all clients
pt.burst(12, player=other)      # Burst for one player only

# Shortcut directly on Entity
entity.burst_particles(24)
entity.remove_particles()
```

---

## 4. Web Editor Preview

- Any enabled `Particle Emitter` animates live inside the 2D Scene Viewport (including additive blending and shape rendering).
- Selecting an entity with a `Particle Emitter` draws its **emission cone** and **spawn radius** gizmo so you can visually dial in direction and spread before playtesting.
