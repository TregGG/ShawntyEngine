# ShawntyEngine Cloud Studio (Web Editor)

The ShawntyEngine Web Studio is a browser-based 2D multiplayer game studio built with **React + Vite** (`cloud/frontend`) and a **Node.js + Express + Socket.IO + SQLite** backend (`cloud/backend`) that launches sandboxed C++ dedicated game servers on demand.

---

## 1. Architecture

- **Frontend (`cloud/frontend`)**: Charcoal & Vermilion studio with a 2D Scene Viewport, Hierarchy, Component Inspector, Asset Browser, CodeMirror 6 Python editor with context-aware autocomplete & hover docs, Live Help drawer (`/docs`), and real-time multiplayer co-editing (drag locks & live cursors).
- **Backend (`cloud/backend`)**: Manages user auth, collaborator invites & RBAC, project assets (`scenes/`, `prefabs/`, `scripts/`, `objects/`, `textures/`, `audio/`), `.spack` selective package export/import, and sandboxed C++ game server processes.
- **Native Desktop Client (`bin/framework` / `production/framework`)**: Connects to any cloud or local server via room join link (`host:port/JOINCODE`), syncs project assets automatically, and includes an ESC Pause Menu with audio mixer & custom game keybinds.

---

## 2. Running Locally

```bash
# 1. Build the C++ engine/server binary
make -j"$(nproc)"

# 2. Build the frontend
cd cloud/frontend && npm install && npm run build

# 3. Start the cloud backend (serves both API and built frontend on http://localhost:3001)
cd ../backend && npm install && GAME_SERVERS_ENABLED=true node server.js
```

---

## 3. Studio Capabilities

- **Starter Templates**: Ready-to-play **Platformer**, **Car Racing**, **Top-Down Arena**, and **Space Shooter** projects showcasing Tilemaps, Parallax, 2D Lighting, Particles, Audio, Physics Effectors, Path Movers, and Camera Bounds/Shake.
- **Visual Scene & Tilemap Editing**: Multi-select, snap grid, drag-and-drop prefabs, interactive **Tilemap** painting (`Paint Tiles` with live emerald auto-merged collider outlines), draggable **Main Camera** viewport & world-bounds handles, and live **Particle Emitter** & **Light 2D** previews.
- **Audio, Pixel Art & Asset Management**: Paint and animate multi-frame pixel art directly inside the embedded **Pixel Sprite Studio** (`Draw Sprite` / `Paint` with onion skinning, symmetry, palettes, and atomic PNG+TGA sync), upload `.png`/`.tga` sprites, slice sprite sheets & animations, and upload/preview `.wav`/`.ogg`/`.mp3`/`.flac` clips in the **Audio** folder.
- **Project Settings, MCP & `.spack` Packages**: Configure default player prefab, physics layers, game keybinds, room moderation (kick/ban), collaborators, **Personal API Keys (`shw_...`) for the built-in MCP server (`POST /mcp`)**, and selective `.spack` asset pack export/import.
- **In-Editor Live Help**: Press `?` on any Inspector component or click **Docs** to read component properties, Python APIs, and copy-paste recipes while building.
