# ShawntyEngine Documentation Index

Welcome to the ShawntyEngine developer documentation. The exact same component references, Python API docs, and recipes are also searchable live inside the Web Studio via the **Docs** drawer and `/docs`.

> **Building games with an AI agent?** Point any coding agent to the single-file **[AI Agent Game Authoring Guide](../AGENT_GAME_GUIDE.md)** — it contains the complete `.spack` package format, REST API, component JSON schemas, Python `shawnty` API, and multiplayer rules in one file.

## Core Engine & Gameplay Systems
- **[Entities & Components (ECS)](./components.md)** — `GameObject`, `EntityRegistryService`, and all built-in components
- **[Physics, Effectors, Movers & Tilemaps](./physics.md)** — RigidBody, 32-bit layers, casts, 0 ms predicted Effectors & Path Movers
- **[2D Tilemaps & Auto-Merged Colliders](./tilemaps.md)** — Grid painting, greedy rectangle collider merging, and `Tilemap` Python API
- **[Rendering Pipeline](./rendering.md)** — OpenGL 3.3 sprite batching, 2D lighting, volumetric glows, and GPU batched particles
- **[Parallax Backgrounds & 2D Lighting (`Light2D`)](./parallax_and_lighting.md)** — Camera-relative scrolling, infinite tiling, point/spotlights, and ambient darkness
- **[2D Particle Effects (`ParticleEmitter`)](./particles.md)** — Continuous emitters, GPU shapes (`circle`/`square`/`spark`), and networked bursts
- **[Camera System (Follow, Bounds & Screen Shake)](./camera.md)** — Exponential follow, deadzone, look-ahead, world bounds, zoom, focus pans, and trauma shake
- **[Audio System (SFX & Music)](./audio.md)** — Miniaudio playback, 2D spatial SFX, Pause Menu mixer, and Python audio API

## Scripting & Tooling
- **[Python Scripting Guide](./scripting_guide.md)** — Lifecycle hooks, Inspector exports, triggers, timers, HUD, audio, particles, camera, lighting, and tilemaps
- **[VS Code / Pylance Type Stubs (`shawnty.pyi`)](./shawnty.pyi)** — Complete Python autocomplete & type annotations for `import shawnty`
- **[ShawntyEngine Cloud Studio (Web Editor)](./editor.md)** — Studio architecture, local setup, starter templates, collaboration, and `.spack` packages
- **[ShawntyEngine MCP Server (AI Agent Plugin)](./mcp.md)** — Connect Claude Code, Cursor, Antigravity, or VS Code via Personal API Keys and 18 live game-authoring tools
- **[Pixel Sprite Studio (Pixel Art Mini-Editor)](./pixel_editor.md)** — In-browser pixel art drawing tools, symmetry, onion skinning, palettes, multi-frame timeline, and PNG/TGA sync pipeline
- **[Scenes](./scene.md)** | **[Asset Manager](./assetmanager.md)** | **[Registry](./registry.md)** | **[Logging](./logging.md)** | **[Multiplayer](./multiplayer/)**
