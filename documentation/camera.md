# Camera System (Follow, Bounds & Screen Shake)

ShawntyEngine’s 2D camera system combines per-scene visual framing in the Web Editor with frame-rate-independent client follow, deadzone, velocity look-ahead, world-bounds clamping, dynamic zoom/focus pans, and trauma-damped screen shake.

---

## 1. Scene Camera Configuration (`.scene` JSON)

Every scene stores a `camera` block loaded by `SceneSerializer::LoadScene` into `Scene::GetCamera()` and `Scene::GetCameraConfig()`:

```json
"camera": {
  "position": [0.0, 1.0],
  "scale": 1.15,
  "followPlayer": true,
  "smoothness": 8.0,
  "followOffset": [0.0, 0.8],
  "deadzone": [1.0, 0.6],
  "lookAhead": 0.18,
  "useBounds": true,
  "boundsMin": [-14.0, -5.5],
  "boundsMax": [14.0, 11.0]
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `position` | `[x, y]` | `[0, 0]` | Initial world-space center of the camera when the scene loads. |
| `scale` | float | `1.0` | Zoom factor (`0.2` – `10.0`). `1.0` displays `17.8 × 10.0` world units (16:9); larger numbers zoom out. |
| `followPlayer` | bool | `false` | Smoothly tracks each connected client’s own local player entity. |
| `smoothness` | float | `8.0` | Exponential smoothing rate (`1 - exp(-smoothness * dt)`). `0` snaps instantaneously. |
| `followOffset` | `[x, y]` | `[0, 0]` | Constant offset added to the followed player’s position (e.g. `[0, 0.8]` to frame more sky above a platformer player). |
| `deadzone` | `[hx, hy]` | `[0, 0]` | Half-extents around the camera center where the player can move before the camera begins scrolling. |
| `lookAhead` | float | `0.0` | Velocity-based look-ahead lead in seconds (`0` – `1.5`), smoothly damped and clamped to 25% of the current view size. |
| `useBounds` | bool | `false` | Clamps the camera viewport edges inside `[boundsMin, boundsMax]` so players never see past level walls. |
| `boundsMin` / `boundsMax` | `[x, y]` | `[-30,-15]` / `[30,20]` | World-space bottom-left and top-right corners of the camera bounds rectangle. If an axis is narrower than the viewport, the camera centers on that axis without jitter. |

---

## 2. Screen Shake & Render Isolation

`Camera` separates **logical camera position** (`GetCameraPosition()`) from **render-only shake offset & subtle roll** (`SetShakeOffset(offset, rot)`):
- Screen shake decays smoothly as `(remaining / duration)^2` using multi-octave harmonic motion (`x`, `y`, and subtle Z-roll ≤ `0.035 rad`).
- Because shake only modifies the view matrix in `Camera::RecalculateMatrix()`, it **never** corrupts follow smoothing, world-bounds clamping, spatial audio listener position, or mouse-aim world projection.

---

## 3. Python Scripting API (`PacketType::CameraEffect`)

All camera effects can target **all connected clients** (`player=None`) or a **single player** (`player=other`).

```python
import shawnty
from shawnty import Vec2

# Trauma-damped screen shake (intensity in world units, duration in seconds)
shawnty.camera_shake(intensity=0.5, duration=0.3, frequency=28.0)
shawnty.camera_shake(0.35, 0.2, player=other)  # One player only

# Smoothly zoom out/in (scale > 1 zooms out; smoothness=0 snaps immediately)
shawnty.set_camera_zoom(1.5, smoothness=5.0, player=other)

# Pan camera to a point of interest for 1.5s, then smoothly return to player follow
# (Pass duration=0.0 to hold until shawnty.reset_camera())
shawnty.set_camera_position(Vec2(18.0, 4.0), duration=1.5, player=other)

# Dynamically lock or update camera bounds (e.g., entering a boss room)
shawnty.set_camera_bounds(Vec2(6.0, -6.0), Vec2(30.0, 12.0), enabled=True, player=other)

# Restore scene default camera zoom, clear focus override & shake
shawnty.reset_camera(player=other)
```

> **Multiplayer Tip (Projectiles & Per-Player Shake):** Leaving `player=None` broadcasts the camera effect to **every** connected client (great for earthquakes or arena-wide boss slams). For weapon recoil, pickups, or projectile hits, always pass `player=entity` (inside a player script) or track the projectile's owner (`self.active_orbs.add(orb.get_id())`) and pass `player=shooter` so only the player who fired feels the shake.

---

## 4. Web Editor Workflow

1. Click **Main Camera** in the Scene Hierarchy (or click its viewport pill) to open the **Main Camera Inspector**.
2. Drag the **blue 16:9 viewport frame** corners to adjust zoom scale visually.
3. Enable **Follow Player** to reveal **Smoothness**, **Follow Offset**, **Deadzone** (visualized as an inner cyan dashed box), and **Look-Ahead**.
4. Enable **World Bounds → Clamp to Bounds**, click **Fit Bounds to Scene**, or drag the **amber corner handles** right in the viewport to lock your level’s playable edges.
