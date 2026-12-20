# 2D Tilemaps & Auto-Merged Colliders (`TilemapComponent`)

ShawntyEngine’s `TilemapComponent` lets you paint grid-based terrain directly in the Web Editor viewport with frustum-culled OpenGL 3.3 rendering, full GPU 2D lighting support, and **automatic greedy 2D rectangle collider merging**.

---

## 1. Why Auto-Merged Colliders?

Instead of generating one physics collider per painted tile (which causes floor-seam snagging and slows down collision queries), `TilemapComponent::RebuildMergedColliders()` runs a fast O(W×H) greedy 2D rectangle-merging pass:
- Adjacent solid tiles (`tileId >= 0`) are merged horizontally and vertically into the minimal set of seam-free AABB rectangles.
- Example: a `24×2` floor plus 3 ledges merges 60+ tiles down to **4 solid colliders**.
- Merged colliders participate automatically in:
  - Server & client `PhysicsSystem::Update` and `StepBody` (**0ms client-side prediction parity!**)
  - Platformer ground-checks, `RaycastComponent`, `shawnty.raycast`, and `shawnty.box_cast`
  - Debug mode green/teal wireframe visualization (`make BUILD=debug`)

---

## 2. Scene JSON Format

`Transform.position` acts as the **bottom-left origin** of the tilemap grid; cell `(col, row)` is centered at `origin + ((col + 0.5) * tileSize, (row + 0.5) * tileSize)`.

```json
"tilemap": {
  "enabled": true,
  "objectId": "grass_tile",
  "layer": "Background",
  "tileSize": 1.0,
  "width": 8,
  "height": 4,
  "tiles": [0, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1, -1, -1],
  "generateColliders": true,
  "physicsLayer": 1,
  "layerMask": 4294967295,
  "sortOrder": -5
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `objectId` | string | `""` | Sprite sheet asset ID used to draw tiles (`tileId` indexes into its frames). |
| `layer` | string | `"Background"` | Sprite render layer (`Background`, `Foreground`, `Player`, `UI`). |
| `tileSize` | float | `1.0` | World-unit width & height of every square cell (`0.25` – `8.0`). |
| `width` / `height` | int | `24` / `12` | Grid columns & rows (`1` – `256`). |
| `tiles` | `int[]` | `-1` (empty) | Flat row-major array (`row * width + col`); `-1` = empty, `>= 0` = frame index. |
| `generateColliders` | bool | `true` | Automatically merges adjacent solid tiles into minimal AABB colliders. |
| `physicsLayer` | int | `1` | Physics collision layer (`0` – `31`; default `1` = `Ground`). |
| `sortOrder` | int | `-5` | Depth tie-breaker within the sprite layer. |

---

## 3. Python Scripting API (`Tilemap`)

```python
from shawnty import Vec2

tm = entity.get_tilemap() or entity.add_tilemap(
    object_id="grass_tile",
    width=24,
    height=12,
    tile_size=1.0,
    generate_colliders=True,
    layer="Background",
    physics_layer=1,
)

# Paint a 6x1 bridge (auto-merges into 1 single collider!)
tm.fill_rect(0, 0, 6, 1, 0)
print("Merged boxes:", tm.merged_collider_count)  # -> 1

# Break a tile at a world coordinate
col, row = tm.world_to_cell(Vec2(2.5, 0.5))
tm.set_tile(col, row, -1)  # Automatically re-merges remaining tiles!

# Read center of a cell
center = tm.cell_to_world(col, row)
```

---

## 4. Web Editor Painting Workflow

1. Select any entity (or create an empty entity at your level origin) and click **+ Add Component → Tilemap**.
2. Pick your **Tileset Sprite**, set **Tile Size**, **Columns**, and **Rows**, and keep **Auto-Merged Colliders** checked.
3. Click **Paint Tiles**:
   - **Left-click / drag** paints the selected **Brush Frame** into hovered grid cells.
   - **Right-click / drag** (or **Alt + drag**) erases cells back to empty (`-1`).
   - Watch the bright green **auto-merged collider outlines** update live in the viewport as you paint!
