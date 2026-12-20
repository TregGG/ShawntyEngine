# ShawntyEngine MCP Server (Connect AI Agents)

ShawntyEngine Cloud Studio ships with a built-in **Model Context Protocol (MCP)** Streamable HTTP server at **`POST /mcp`** plus a lightweight local `stdio` bridge ([cloud/mcp/stdio-bridge.js](../cloud/mcp/stdio-bridge.js)).

Anyone can plug **Claude Code, Cursor, VS Code, Windsurf, or Antigravity** directly into their ShawntyEngine account to design, build, paint, script, debug, and launch 2D multiplayer games end-to-end.

---

## 1. Quick Setup (30 Seconds)

1. Sign in to ShawntyEngine Cloud Studio (`https://shawntyengine.centralindia.cloudapp.azure.com` or `http://localhost:3001`).
2. Click **AI Agents (MCP)** in the Dashboard header (or **Settings → AI Agents (MCP)** inside the Editor).
3. Create a **Personal API Key** (`shw_...`). Copy it immediately — it is stored only as a SHA-256 hash and shown once.
4. Paste the config snippet for your agent client:

### Streamable HTTP MCP (Cursor, Antigravity, VS Code, Windsurf)
```json
{
  "mcpServers": {
    "shawnty": {
      "url": "https://shawntyengine.centralindia.cloudapp.azure.com/mcp",
      "headers": {
        "Authorization": "Bearer shw_YOUR_API_KEY_HERE"
      }
    }
  }
}
```

### Claude Code CLI
```bash
claude mcp add --transport http shawnty \
  "https://shawntyengine.centralindia.cloudapp.azure.com/mcp" \
  --header "Authorization: Bearer shw_YOUR_API_KEY_HERE"
```

### Local `stdio`-Only Clients (Optional Bridge)
For hosts that only support local `stdio` commands:
```json
{
  "mcpServers": {
    "shawnty": {
      "command": "node",
      "args": ["/path/to/ShawntyEngine/cloud/mcp/stdio-bridge.js"],
      "env": {
        "SHAWNTY_MCP_URL": "https://shawntyengine.centralindia.cloudapp.azure.com/mcp",
        "SHAWNTY_API_KEY": "shw_YOUR_API_KEY_HERE"
      }
    }
  }
}
```

---

## 2. Exposed MCP Resources, Prompts & Tools

### Resources & Prompts
- **Resource `shawnty://guide`** — Automatically serves [AGENT_GAME_GUIDE.md](../AGENT_GAME_GUIDE.md) with all scene/prefab JSON schemas, components, Python API, and multiplayer rules.
- **Prompt `build_game`** — Structured end-to-end prompt guiding an agent through authoring, testing, and starting a multiplayer game.

### 18 Tools
| Category | Tools |
|---|---|
| **Guide & Projects** | `get_engine_guide`, `list_projects`, `create_project`, `get_workspace`, `update_project_settings` |
| **Scenes & Entities** | `get_scene`, `save_scene`, `upsert_entity`, `delete_entity` |
| **Prefabs** | `get_prefab`, `save_prefab` |
| **Python Scripting** | `get_script`, `save_script` (AST syntax checked before save), `check_script_syntax` |
| **Pixel Art & Audio** | `create_pixel_sprite` (ASCII grid + palette → PNG + uncompressed 32-bit TGA + spritesheet + animations + object), `create_sfx` (retro WAV synthesizer presets or base64 WAV) |
| **Live Server & Logs** | `control_server` (`status`/`start`/`restart`/`stop` + returns `joinAddress`), `get_server_logs` (returns live console output & Python tracebacks) |

---

## 3. Security & Limits
- Keys are prefixed `shw_`, stored only as SHA-256 hashes in SQLite (`api_keys`), capped at **10 active keys per account**, and revocable instantaneously.
- Every MCP call enforces the exact same project RBAC (`viewer` vs `editor`/`owner`) as Cloud Studio.
- API keys **cannot** create or revoke other API keys (`/api/keys` requires a browser/JWT session).
- `/mcp` is rate-limited to **240 requests/minute** per account.
