# Pixel Sprite Studio (Visual Sprite & Pixel Art Mini-Editor)

ShawntyEngine Cloud Studio includes an embedded **Pixel Sprite Studio** so you can draw crisp pixel art, paint custom Tilemap tiles, and animate multi-frame character sprites directly in the browser — with zero external tools and instant live sync to your C++ game server and desktop clients.

---

## 1. Opening Pixel Sprite Studio

You can launch the editor from any of five places in Cloud Studio:

1. **Asset Browser toolbar:** Click **Draw Sprite** to create a brand-new sprite or animation.
2. **Asset Browser cards:** Click **Paint** on any Sprite card, or right-click any Sprite or Texture and choose **Edit Pixels**.
3. **Component Inspector (`Sprite`):** Click **Draw** (when empty, automatically assigns the saved sprite to the entity) or **Paint** (to edit the currently assigned sprite).
4. **Sprite & Animation Modal:** Click **Edit Pixels** in the header to jump directly from spritesheet slicing / clip timing into pixel painting.
5. **Command Palette (`Ctrl+K`):** Run **Draw New Pixel Sprite (Pixel Studio)**.

---

## 2. Tools & Keyboard Shortcuts

Single-letter shortcuts are active whenever focus is not inside a text input.

| Shortcut | Tool / Action |
|---|---|
| `B` | **Pencil** (left-click draws primary color; right-click erases) |
| `E` | **Eraser** (sets pixels to transparent RGBA `0,0,0,0`) |
| `G` | **Paint Bucket Fill** (4-connected flood fill) |
| `I` or `Alt+Click` | **Eyedropper** (samples color + opacity from the canvas) |
| `L` | **Line** (crisp Bresenham pixel line with live ghost preview) |
| `R` | **Rectangle** (outline or filled toggle) |
| `C` | **Circle / Ellipse** (outline or filled toggle) |
| `M` | Toggle **Mirror X** horizontal symmetry guide |
| `O` | Toggle **Onion Skin** translucent previous-frame overlay |
| `#` | Toggle **Pixel Grid** overlay |
| `[` / `]` | Step to previous / next animation frame |
| `Ctrl+Z` / `Ctrl+Y` | **Undo / Redo** (40-step history across strokes, transforms, and frames) |
| `Ctrl+S` | **Save to Project** (atomic PNG + TGA + spritesheet + animation upsert) |
| `Esc` | Close editor (prompts before discarding unsaved edits) |
| Mouse Wheel | Zoom canvas in/out (`4×` – `36×`) |

### Brush, Symmetry & Frame Transforms
- **Brush Size:** `1px`, `2px`, `3px`, `4px`.
- **Symmetry:** Independent **Mirror X** and **Mirror Y** toggles with live center guide lines.
- **Frame Transforms (all undoable):** Flip Horizontal, Flip Vertical, Rotate 90° CW, 1px directional Nudge (`↑ ↓ ← →` wrapping), and Clear Frame.
- **Canvas Size Presets:** `8×8`, `16×16`, `24×24`, `32×32`, `48×48`, `64×64` (resizing preserves existing art centered across every frame).

---

## 3. Colors, Palettes & Live Animation Preview

- **Color Picker & Opacity:** Native color picker, hex input, alpha/opacity slider (`6%–100%`), and an auto-updating **Recent Colors** row.
- **Built-in Curated Palettes:** *Shawnty Arcade*, *PICO-8*, *Neon Cyber*, *Game Boy*, and *Earth & Stone*.
- **Live Animation Preview:** Plays your frame strip at `1–24 FPS` with crisp nearest-neighbor scaling on your choice of **Dark**, **Grid**, or **Light** preview backdrop.
- **Multi-Frame Timeline:** Add blank frames, duplicate the active frame, reorder frames left/right, or delete frames (up to 32 frames per sprite).

---

## 4. Save Pipeline & Backend API

Clicking **Save to Project** (`Ctrl+S`) packs all frames into a crisp horizontal PNG strip and calls:

```text
POST /api/projects/:projectId/sprites/pixel-save
```

Form fields:
- `file` — Horizontal PNG strip (`width = frameWidth * frameCount`, `height = frameHeight`)
- `name` — Safe asset identifier (`[A-Za-z0-9_-]+`)
- `frameWidth`, `frameHeight`, `frameCount` — Frame geometry
- `fps` — Playback speed (`1–60`, default `8`)
- `clipName` — Primary clip to generate/update (default `idle`)
- `overwrite` — `'false'` returns `409 Conflict` if the sprite name already exists; `'true'` overwrites pixels and updates `clipName` while **preserving** any extra custom animation clips (e.g., `run`, `jump`, `attack`) already defined in the Sprite & Animation Editor.

The backend atomically:
1. Writes `<name>.png` (for browser preview) and uncompressed bottom-up 32-bit TrueColorAlpha `<name>.tga` (for C++ desktop clients) into `textures/`.
2. Creates or updates `spritesheets/<name>` with exact frame rects.
3. Creates or updates `animations/<name>` (preserving custom clips on overwrite).
4. Creates or updates `objects/<name>` linking the spritesheet and animations.
5. Reloads the running game server and refreshes the Studio sprite cache so the Scene Viewport, Tilemap Palette, and connected clients update immediately.

You can also click **Export PNG** at any time to download the raw horizontal PNG spritesheet strip locally.
