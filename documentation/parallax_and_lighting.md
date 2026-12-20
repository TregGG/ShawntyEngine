# Parallax Backgrounds & 2D Lighting (`Light2D`)

ShawntyEngine provides native OpenGL 3.3 **Parallax Backgrounds** with infinite seamless viewport tiling and real-time GPU **2D Point & Spotlight Shading** (up to 32 simultaneous dynamic lights + additive volumetric glow halos).

---

## 1. Parallax Backgrounds (`ParallaxComponent`)

Attach `ParallaxComponent` to any sprite entity (typically on the `Background` layer) to give your scenes layered depth and infinite scrolling backdrops.

### Scene JSON Format
```json
"parallax": {
  "enabled": true,
  "factor": [0.35, 0.35],
  "repeatX": true,
  "repeatY": true,
  "autoScroll": [-0.25, 0.0],
  "sortOrder": -20
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `enabled` | bool | `true` | Master toggle for parallax positioning and tiling. |
| `factor` | `[x, y]` | `[0.5, 0.25]` | Camera-relative scroll multiplier (`0` = pinned to screen/skybox, `0.2–0.6` = distant mountains/stars, `1.0` = normal world speed). |
| `repeatX` / `repeatY` | bool | `false` | Seamlessly tiles the sprite across the entire visible camera viewport horizontally and/or vertically. |
| `autoScroll` | `[vx, vy]` | `[0, 0]` | Continuous world-units/sec drift (ideal for clouds, starfields, or scrolling water). |
| `sortOrder` | int | `-10` | Depth tie-breaker within the same sprite layer (`-20` renders behind `-10` renders behind `0`). |

### Python API (`Parallax`)
```python
from shawnty import Vec2

px = entity.get_parallax() or entity.add_parallax(
    factor=Vec2(0.35, 0.25),
    repeat_x=True,
    repeat_y=False,
    auto_scroll=Vec2(-0.5, 0.0),
    sort_order=-15,
)
px.auto_scroll = Vec2(-1.2, 0.0)
entity.remove_parallax()
```

---

## 2. 2D Lighting (`Light2DComponent` + Scene Ambient Lighting)

### Scene Ambient Configuration (`.scene` JSON)
```json
"lighting": {
  "enabled": true,
  "ambientColor": [0.42, 0.48, 0.68],
  "ambientIntensity": 0.56
}
```
When `lighting.enabled` is `false` (default), sprites render at 100% classic unlit brightness. When `true`, the OpenGL 3.3 sprite fragment shader shades every sprite against `ambientColor * ambientIntensity` plus up to **32 closest active `Light2D` sources** per frame.

### `Light2DComponent` JSON Format
```json
"light2d": {
  "enabled": true,
  "color": [1.0, 0.72, 0.32],
  "intensity": 1.6,
  "radius": 6.5,
  "falloff": 1.5,
  "innerAngleDeg": 360.0,
  "outerAngleDeg": 360.0,
  "flicker": 0.12,
  "glow": 0.28,
  "localOffset": [0.0, 0.2]
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `color` | `[r, g, b]` | `[1.0, 0.85, 0.55]` | Light color in `0.0` – `1.0`. |
| `intensity` | float | `1.4` | Brightness multiplier (`0.0` – `5.0`). |
| `radius` | float | `6.0` | World-unit reach (`0.5` – `50.0`). |
| `falloff` | float | `1.6` | Attenuation curve exponent (`0.25` – `6.0`). |
| `innerAngleDeg` / `outerAngleDeg` | float | `360` / `360` | `360°` = omnidirectional point light; smaller angles form a directional spotlight aligned with `Transform.rotation`. |
| `flicker` | float | `0.0` | Organic intensity wave (`0.0` – `0.6`) for torches, fires, and neon lights. |
| `glow` | float | `0.22` | Volumetric additive bloom halo strength (`0.0` – `1.0`). |
| `localOffset` | `[x, y]` | `[0, 0]` | World-unit offset from the entity center. |

### Python API (`Light2D` & `shawnty.set_ambient_light`)
```python
import shawnty

# Update ambient lighting across all clients (or pass player=other for one player)
shawnty.set_ambient_light((0.25, 0.3, 0.48), intensity=0.35, enabled=True)

# Attach or animate a 2D point / spotlight on an entity
light = entity.get_light() or entity.add_light(
    color=(1.0, 0.7, 0.28),
    intensity=1.7,
    radius=6.5,
    falloff=1.5,
    outer_angle=60.0,
    inner_angle=30.0,
    flicker=0.12,
    glow=0.28,
)
light.intensity = 2.2
entity.remove_light()
```
