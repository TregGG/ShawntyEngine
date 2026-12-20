const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');
const { rateLimit } = require('express-rate-limit');
const db = require('../db');
const { uploadsDir } = require('../config');
const { authenticateToken } = require('../middleware/auth');
const { requireProjectRole } = require('../lib/access');
const { isSafeName, isSafeLine, unwrapScene } = require('../lib/validate');
const { getRetroSfxBuffers, isValidAudioBuffer } = require('../lib/audio');
const { starterScene, starterSettings, addStarterAssets, normalizeTemplate } = require('../services/starter');
const serverManager = require('../services/serverManager');

const router = express.Router();

const PROTOCOL_VERSION = '2025-03-26';
const SERVER_INFO = { name: 'shawnty-engine', version: '0.2.1' };
const GUIDE_PATH = path.resolve(__dirname, '..', '..', '..', 'AGENT_GAME_GUIDE.md');

const mcpRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 240,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => `mcp_user_${req.user.id}`,
  handler: (_req, res) => {
    res.status(429).json({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32005, message: 'Rate limit exceeded (max 240 MCP calls/minute per account).' },
    });
  },
});

// ============================================================
// Pure-JS PNG + Uncompressed Bottom-Up 32-bit BGRA TGA Encoders
// ============================================================

const CRC_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    tbl[n] = c >>> 0;
  }
  return tbl;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const tag = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([tag, data])), 0);
  return Buffer.concat([len, tag, data, crc]);
}

function encodePngRgba(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter type None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeTgaRgba(width, height, rgba) {
  const header = Buffer.alloc(18, 0);
  header[2] = 2; // uncompressed true-color
  header.writeUInt16LE(width, 12);
  header.writeUInt16LE(height, 14);
  header[16] = 32; // 32-bit BGRA
  header[17] = 0x08; // 8-bit alpha, bottom-up origin
  const body = Buffer.alloc(width * height * 4);
  let dst = 0;
  for (let y = height - 1; y >= 0; y--) {
    const rowStart = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowStart + x * 4;
      body[dst++] = rgba[i + 2]; // B
      body[dst++] = rgba[i + 1]; // G
      body[dst++] = rgba[i];     // R
      body[dst++] = rgba[i + 3]; // A
    }
  }
  return Buffer.concat([header, body]);
}

function parseColor(val) {
  if (!val || val === 'transparent' || val === 'none') return [0, 0, 0, 0];
  if (Array.isArray(val) && val.length >= 3) {
    const scale = val[0] <= 1 && val[1] <= 1 && val[2] <= 1 && (!val[3] || val[3] <= 1) && val.some((n) => n > 0 && n < 1) ? 255 : 1;
    return [
      Math.max(0, Math.min(255, Math.round(val[0] * scale))),
      Math.max(0, Math.min(255, Math.round(val[1] * scale))),
      Math.max(0, Math.min(255, Math.round(val[2] * scale))),
      val.length >= 4 ? Math.max(0, Math.min(255, Math.round(val[3] * scale))) : 255,
    ];
  }
  const s = String(val).trim().replace(/^#/, '');
  if (s.length === 3) {
    return [
      parseInt(s[0] + s[0], 16) || 0,
      parseInt(s[1] + s[1], 16) || 0,
      parseInt(s[2] + s[2], 16) || 0,
      255,
    ];
  }
  if (s.length === 6 || s.length === 8) {
    return [
      parseInt(s.slice(0, 2), 16) || 0,
      parseInt(s.slice(2, 4), 16) || 0,
      parseInt(s.slice(4, 6), 16) || 0,
      s.length === 8 ? (parseInt(s.slice(6, 8), 16) || 0) : 255,
    ];
  }
  return [255, 255, 255, 255];
}

function checkPythonSyntax(content) {
  try {
    execFileSync('python3', ['-c', 'import ast, sys; ast.parse(sys.stdin.read())'], {
      input: String(content || ''),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: 5000,
    });
    return { valid: true };
  } catch (err) {
    if (err.code === 'ENOENT') return { valid: true, warning: 'python3 unavailable on host; skipped syntax check' };
    const stderr = String(err.stderr || err.message || 'Syntax error').trim();
    const lineMatch = stderr.match(/line (\d+)/);
    return {
      valid: false,
      error: stderr.split('\n').slice(-3).join(' | '),
      line: lineMatch ? Number(lineMatch[1]) : null,
    };
  }
}

function readGuideText() {
  try {
    if (fs.existsSync(GUIDE_PATH)) return fs.readFileSync(GUIDE_PATH, 'utf8');
  } catch { /* fallback below */ }
  return 'ShawntyEngine MCP Server connected. Use list_projects, create_project, get_workspace, save_scene, save_prefab, save_script, create_pixel_sprite, create_sfx, control_server, and get_server_logs.';
}

function requireAccess(projectId, userId, minRole = 'viewer') {
  if (!projectId || typeof projectId !== 'string') {
    throw new Error('projectId is required');
  }
  const access = requireProjectRole(projectId, userId, minRole);
  if (!access) {
    throw new Error(`Project '${projectId}' not found or insufficient permissions (requires ${minRole})`);
  }
  return access;
}

function listDirNames(dir, filterFn) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(filterFn).sort();
}

// ============================================================
// MCP Tool Definitions
// ============================================================

const TOOLS = [
  {
    name: 'get_engine_guide',
    description: 'Read the complete ShawntyEngine Agent Game Authoring Guide (exact component JSON schemas, Python shawnty API, multiplayer rules, and verification checklist). Call this first before creating or editing games.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_projects',
    description: 'List all ShawntyEngine projects the authenticated user owns or collaborates on, including IDs, roles, join addresses, and live server status.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'create_project',
    description: 'Create a new ShawntyEngine multiplayer game project from a starter template ("platformer", "car", "topdown", "space", or "blank").',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Project name (1-80 characters)' },
        template: { type: 'string', enum: ['platformer', 'car', 'topdown', 'space', 'blank'], default: 'blank' },
      },
      required: ['name'],
    },
  },
  {
    name: 'get_workspace',
    description: 'Get a complete inventory of a project: settings, scenes, prefabs, Python scripts, sprite objects, textures, audio clips, join address, and live game server status.',
    inputSchema: {
      type: 'object',
      properties: { projectId: { type: 'string' } },
      required: ['projectId'],
    },
  },
  {
    name: 'update_project_settings',
    description: 'Update project settings such as defaultPlayerPrefab, initialScene, preventPlayerPushing, playersTransparent, categories, physicsLayers, and keybinds.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        settings: { type: 'object', description: 'Partial or full settings object to merge into project settings' },
      },
      required: ['projectId', 'settings'],
    },
  },
  {
    name: 'get_scene',
    description: 'Fetch the full JSON of a scene (e.g. "main").',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        sceneName: { type: 'string', default: 'main' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'save_scene',
    description: 'Create or overwrite a scene JSON ("main" or an additional scene name) and hot-reload the running game server.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        sceneName: { type: 'string', default: 'main' },
        scene: { type: 'object', description: 'Scene JSON object containing camera, lighting, settings, entities, relationships, ui' },
      },
      required: ['projectId', 'scene'],
    },
  },
  {
    name: 'upsert_entity',
    description: 'Add a new entity or update an existing entity (matched by editorId or name) inside a scene without rewriting every other entity.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        sceneName: { type: 'string', default: 'main' },
        entity: { type: 'object', description: 'Entity object with editorId, name, category, and components' },
      },
      required: ['projectId', 'entity'],
    },
  },
  {
    name: 'delete_entity',
    description: 'Remove an entity by editorId or name from a scene.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        sceneName: { type: 'string', default: 'main' },
        editorId: { type: 'string' },
        name: { type: 'string' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'get_prefab',
    description: 'Read a prefab JSON definition by name (e.g. "player", "bullet").',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string' },
      },
      required: ['projectId', 'name'],
    },
  },
  {
    name: 'save_prefab',
    description: 'Create or update a prefab JSON (e.g. "player", "enemy", "bullet") and hot-reload the game server.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string' },
        prefab: { type: 'object', description: 'Prefab object { name, category, components } or { version: 1, prefab: { ... } }' },
      },
      required: ['projectId', 'name', 'prefab'],
    },
  },
  {
    name: 'get_script',
    description: 'Read a server-side Python script from scripts/ (e.g. "player.py").',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string' },
      },
      required: ['projectId', 'name'],
    },
  },
  {
    name: 'save_script',
    description: 'Validate Python syntax via AST and create or update a server-side Python script (e.g. "player.py"), then hot-reload the game server.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string', description: 'Script filename, e.g. "player.py"' },
        content: { type: 'string', description: 'Full Python source code' },
      },
      required: ['projectId', 'name', 'content'],
    },
  },
  {
    name: 'check_script_syntax',
    description: 'Check Python script syntax via ast.parse without saving.',
    inputSchema: {
      type: 'object',
      properties: {
        content: { type: 'string' },
      },
      required: ['content'],
    },
  },
  {
    name: 'create_pixel_sprite',
    description: 'Create or update a crisp pixel-art sprite (single frame or multi-frame animation) from ASCII pixel grids + a hex color palette. Atomically generates textures/<name>.png, uncompressed 32-bit textures/<name>.tga, spritesheets/<name>, animations/<name>, and objects/<name>, and hot-reloads the server.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string', description: 'Sprite objectId (letters, numbers, _ or -)' },
        frames: {
          type: 'array',
          description: 'Array of frames (1..32). Each frame is an array of equal-length row strings, e.g. [["..RR..", ".RRRR.", "RRRRRR"]].',
          items: { type: 'array', items: { type: 'string' } },
        },
        palette: {
          type: 'object',
          description: 'Map of single-character keys to hex colors like "#FF5451" or "transparent" (defaults: "." and " " are transparent).',
        },
        scale: { type: 'integer', minimum: 1, maximum: 4, default: 2, description: 'Integer pixel upscale factor (1-4)' },
        fps: { type: 'number', minimum: 1, maximum: 30, default: 8 },
        clipName: { type: 'string', default: 'idle' },
      },
      required: ['projectId', 'name', 'frames', 'palette'],
    },
  },
  {
    name: 'create_sfx',
    description: 'Create a game sound effect in audio/<name>.wav using a built-in retro synthesizer preset ("coin", "jump", "laser", "hit", "boost", "pickup", "win") or custom base64 WAV data.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        name: { type: 'string', description: 'Clip stem name without extension, e.g. "jump"' },
        preset: { type: 'string', enum: ['coin', 'jump', 'laser', 'hit', 'boost', 'pickup', 'win'] },
        base64Wav: { type: 'string', description: 'Optional raw base64-encoded .wav file (used instead of preset)' },
      },
      required: ['projectId', 'name'],
    },
  },
  {
    name: 'control_server',
    description: 'Start, restart, stop, or inspect the status of a project’s dedicated C++ multiplayer game server (returns live joinAddress for the desktop client).',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        action: { type: 'string', enum: ['status', 'start', 'restart', 'stop'], default: 'status' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'get_server_logs',
    description: 'Read recent live console logs (stdout, Python print() output, and Python tracebacks/errors) from a project’s running or recently exited game server.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 200, default: 60 },
      },
      required: ['projectId'],
    },
  },
];

// ============================================================
// Tool Execution
// ============================================================

async function executeTool(toolName, args, user) {
  const a = args && typeof args === 'object' ? args : {};

  if (toolName === 'get_engine_guide') {
    return { text: readGuideText() };
  }

  if (toolName === 'list_projects') {
    const owned = db.prepare('SELECT id, name, join_code, created_at FROM projects WHERE owner_id = ? ORDER BY created_at DESC').all(user.id)
      .map((p) => ({
        id: p.id,
        name: p.name,
        role: 'owner',
        joinCode: p.join_code,
        joinAddress: serverManager.getJoinAddress(p.id),
        serverRunning: serverManager.getStatus(p.id).running,
        createdAt: p.created_at,
      }));
    const shared = db.prepare(`
      SELECT p.id, p.name, p.join_code, p.created_at, c.role
      FROM project_collaborators c
      JOIN projects p ON p.id = c.project_id
      WHERE c.user_id = ? AND c.status = 'active' AND p.owner_id != ?
      ORDER BY p.created_at DESC
    `).all(user.id, user.id)
      .map((p) => ({
        id: p.id,
        name: p.name,
        role: p.role,
        joinCode: p.join_code,
        joinAddress: serverManager.getJoinAddress(p.id),
        serverRunning: serverManager.getStatus(p.id).running,
        createdAt: p.created_at,
      }));
    return { projects: [...owned, ...shared] };
  }

  if (toolName === 'create_project') {
    const name = String(a.name || '').trim().slice(0, 80);
    if (!name) throw new Error('Project name is required');
    const tpl = normalizeTemplate(a.template || 'blank');
    const id = 'proj_' + crypto.randomBytes(6).toString('hex');
    const serverToken = crypto.randomBytes(16).toString('hex');
    const joinCode = db.newJoinCode();
    const initialScene = starterScene(tpl);
    const initialSettings = JSON.stringify(starterSettings(tpl));
    db.prepare('INSERT INTO projects (id, name, owner_id, server_token, join_code, scene_data, settings) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, name, user.id, serverToken, joinCode, initialScene, initialSettings);
    addStarterAssets(id, tpl);
    return {
      id,
      name,
      template: tpl,
      joinCode,
      serverStatus: serverManager.getStatus(id),
    };
  }

  if (toolName === 'get_workspace') {
    const access = requireAccess(a.projectId, user.id, 'viewer');
    const proj = db.prepare('SELECT id, name, join_code, settings, created_at FROM projects WHERE id = ?').get(a.projectId);
    let settings = {};
    try { settings = JSON.parse(proj.settings || '{}') || {}; } catch { /* ignore */ }
    const extraScenes = db.prepare('SELECT name FROM project_scenes WHERE project_id = ? ORDER BY name').all(a.projectId).map((r) => r.name);
    const scenes = ['main', ...extraScenes.filter((n) => n !== 'main')];
    const rows = db.prepare('SELECT type, name FROM assets_text WHERE project_id = ? ORDER BY name').all(a.projectId);
    const assets = { prefabs: [], scripts: [], objects: [], spritesheets: [], animations: [] };
    for (const r of rows) {
      if (assets[r.type]) assets[r.type].push(r.name);
    }
    const texDir = path.join(uploadsDir, a.projectId, 'textures');
    const audDir = path.join(uploadsDir, a.projectId, 'audio');
    const textures = [...new Set(listDirNames(texDir, (f) => /\.(png|tga)$/i.test(f)).map((f) => f.replace(/\.(png|tga)$/i, '')))];
    const audio = listDirNames(audDir, (f) => /\.(wav|mp3|flac)$/i.test(f));
    return {
      project: { id: proj.id, name: proj.name, role: access.role, joinCode: proj.join_code, createdAt: proj.created_at },
      settings,
      scenes,
      assets: { ...assets, textures, audio },
      serverStatus: serverManager.getStatus(a.projectId),
    };
  }

  if (toolName === 'update_project_settings') {
    requireAccess(a.projectId, user.id, 'editor');
    if (!a.settings || typeof a.settings !== 'object' || Array.isArray(a.settings)) {
      throw new Error('settings must be an object');
    }
    const proj = db.prepare('SELECT settings FROM projects WHERE id = ?').get(a.projectId);
    let cur = {};
    try { cur = JSON.parse(proj.settings || '{}') || {}; } catch { /* ignore */ }
    const merged = { ...cur, ...a.settings };
    db.prepare('UPDATE projects SET settings = ? WHERE id = ?').run(JSON.stringify(merged), a.projectId);
    serverManager.reloadServer(a.projectId);
    return { status: 'ok', settings: merged };
  }

  if (toolName === 'get_scene') {
    requireAccess(a.projectId, user.id, 'viewer');
    const sceneName = String(a.sceneName || 'main').trim() || 'main';
    if (!isSafeName(sceneName)) throw new Error('Invalid sceneName');
    if (sceneName === 'main') {
      const row = db.prepare('SELECT scene_data FROM projects WHERE id = ?').get(a.projectId);
      return { name: 'main', scene: unwrapScene(JSON.parse(row.scene_data || '{}')) };
    }
    const row = db.prepare('SELECT scene_data FROM project_scenes WHERE project_id = ? AND name = ?').get(a.projectId, sceneName);
    if (!row) throw new Error(`Scene '${sceneName}' not found`);
    return { name: sceneName, scene: unwrapScene(JSON.parse(row.scene_data || '{}')) };
  }

  if (toolName === 'save_scene') {
    requireAccess(a.projectId, user.id, 'editor');
    const sceneName = String(a.sceneName || 'main').trim() || 'main';
    if (!isSafeName(sceneName)) throw new Error('Invalid sceneName');
    const unwrapped = unwrapScene(a.scene);
    if (!unwrapped || typeof unwrapped !== 'object') throw new Error('scene must be a valid scene object');
    const json = JSON.stringify(unwrapped);
    if (sceneName === 'main') {
      db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(json, a.projectId);
    } else {
      db.prepare(`
        INSERT INTO project_scenes (project_id, name, scene_data)
        VALUES (?, ?, ?)
        ON CONFLICT(project_id, name) DO UPDATE SET scene_data = excluded.scene_data
      `).run(a.projectId, sceneName, json);
    }
    serverManager.reloadServer(a.projectId);
    return { status: 'ok', name: sceneName, entityCount: Array.isArray(unwrapped.entities) ? unwrapped.entities.length : 0 };
  }

  if (toolName === 'upsert_entity') {
    requireAccess(a.projectId, user.id, 'editor');
    const sceneName = String(a.sceneName || 'main').trim() || 'main';
    if (!isSafeName(sceneName)) throw new Error('Invalid sceneName');
    if (!a.entity || typeof a.entity !== 'object') throw new Error('entity object is required');

    const { scene } = await executeTool('get_scene', { projectId: a.projectId, sceneName }, user);
    const entities = Array.isArray(scene.entities) ? [...scene.entities] : [];
    const ent = { ...a.entity };
    if (!ent.editorId) ent.editorId = `ent_${crypto.randomBytes(4).toString('hex')}`;
    const idx = entities.findIndex((e) => (ent.editorId && e.editorId === ent.editorId) || (ent.name && e.name === ent.name));
    let action = 'created';
    if (idx >= 0) {
      entities[idx] = { ...entities[idx], ...ent, components: { ...(entities[idx].components || {}), ...(ent.components || {}) } };
      action = 'updated';
    } else {
      entities.push(ent);
    }
    scene.entities = entities;
    await executeTool('save_scene', { projectId: a.projectId, sceneName, scene }, user);
    return { status: 'ok', action, editorId: ent.editorId, name: ent.name, entityCount: entities.length };
  }

  if (toolName === 'delete_entity') {
    requireAccess(a.projectId, user.id, 'editor');
    const sceneName = String(a.sceneName || 'main').trim() || 'main';
    const { scene } = await executeTool('get_scene', { projectId: a.projectId, sceneName }, user);
    const before = (scene.entities || []).length;
    scene.entities = (scene.entities || []).filter((e) => {
      if (a.editorId && e.editorId === a.editorId) return false;
      if (a.name && e.name === a.name) return false;
      return true;
    });
    const removed = before - scene.entities.length;
    if (removed === 0) throw new Error('No matching entity found');
    await executeTool('save_scene', { projectId: a.projectId, sceneName, scene }, user);
    return { status: 'ok', removed, entityCount: scene.entities.length };
  }

  if (toolName === 'get_prefab') {
    requireAccess(a.projectId, user.id, 'viewer');
    const name = String(a.name || '').trim().replace(/\.prefab$/i, '');
    if (!isSafeName(name)) throw new Error('Invalid prefab name');
    const row = db.prepare("SELECT content FROM assets_text WHERE project_id = ? AND type = 'prefabs' AND name = ?").get(a.projectId, name);
    if (!row) throw new Error(`Prefab '${name}' not found`);
    return { name, prefab: JSON.parse(row.content) };
  }

  if (toolName === 'save_prefab') {
    requireAccess(a.projectId, user.id, 'editor');
    const name = String(a.name || '').trim().replace(/\.prefab$/i, '');
    if (!isSafeName(name)) throw new Error('Invalid prefab name');
    if (!a.prefab || typeof a.prefab !== 'object') throw new Error('prefab object is required');
    const wrapped = a.prefab.prefab ? { version: 1, prefab: a.prefab.prefab } : { version: 1, prefab: a.prefab };
    const content = JSON.stringify(wrapped, null, 2);
    db.prepare(`
      INSERT INTO assets_text (project_id, type, name, content)
      VALUES (?, 'prefabs', ?, ?)
      ON CONFLICT(project_id, type, name) DO UPDATE SET content = excluded.content
    `).run(a.projectId, name, content);
    serverManager.reloadServer(a.projectId);
    return { status: 'ok', name };
  }

  if (toolName === 'get_script') {
    requireAccess(a.projectId, user.id, 'viewer');
    let name = String(a.name || '').trim().replace(/^scripts\//, '');
    if (name && !name.endsWith('.py')) name += '.py';
    if (!isSafeName(name)) throw new Error('Invalid script name');
    const row = db.prepare("SELECT content FROM assets_text WHERE project_id = ? AND type = 'scripts' AND name = ?").get(a.projectId, name);
    if (!row) throw new Error(`Script '${name}' not found`);
    return { name, content: row.content };
  }

  if (toolName === 'check_script_syntax') {
    return checkPythonSyntax(a.content);
  }

  if (toolName === 'save_script') {
    requireAccess(a.projectId, user.id, 'editor');
    let name = String(a.name || '').trim().replace(/^scripts\//, '');
    if (name && !name.endsWith('.py')) name += '.py';
    if (!isSafeName(name)) throw new Error('Invalid script name');
    if (typeof a.content !== 'string') throw new Error('content string is required');
    const check = checkPythonSyntax(a.content);
    if (!check.valid) {
      throw new Error(`Python syntax error in ${name}${check.line ? ` (line ${check.line})` : ''}: ${check.error}`);
    }
    db.prepare(`
      INSERT INTO assets_text (project_id, type, name, content)
      VALUES (?, 'scripts', ?, ?)
      ON CONFLICT(project_id, type, name) DO UPDATE SET content = excluded.content
    `).run(a.projectId, name, a.content);
    serverManager.reloadServer(a.projectId);
    return { status: 'ok', name, syntax: check };
  }

  if (toolName === 'create_pixel_sprite') {
    requireAccess(a.projectId, user.id, 'editor');
    const name = String(a.name || '').trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^-+/, '').slice(0, 80);
    if (!name || !isSafeName(name)) throw new Error('Invalid sprite name');
    const frames = a.frames;
    if (!Array.isArray(frames) || frames.length === 0 || frames.length > 32) {
      throw new Error('frames must be a non-empty array of 1..32 frames');
    }
    const rawH = Array.isArray(frames[0]) ? frames[0].length : 0;
    const rawW = rawH > 0 && typeof frames[0][0] === 'string' ? frames[0][0].length : 0;
    if (rawW <= 0 || rawH <= 0 || rawW > 128 || rawH > 128) {
      throw new Error('Each frame must be a 1..128 x 1..128 grid of equal-length strings');
    }
    for (let f = 0; f < frames.length; f++) {
      if (!Array.isArray(frames[f]) || frames[f].length !== rawH) {
        throw new Error(`Frame ${f} height does not match frame 0 (${rawH})`);
      }
      for (let r = 0; r < rawH; r++) {
        if (typeof frames[f][r] !== 'string' || frames[f][r].length !== rawW) {
          throw new Error(`Frame ${f} row ${r} length does not match width (${rawW})`);
        }
      }
    }

    const scale = Math.max(1, Math.min(4, parseInt(a.scale, 10) || 2));
    const fw = rawW * scale;
    const fh = rawH * scale;
    const stripW = fw * frames.length;
    const stripH = fh;
    const rgba = Buffer.alloc(stripW * stripH * 4, 0);

    const palette = a.palette && typeof a.palette === 'object' ? a.palette : {};
    const parsedPalette = new Map([['.', [0, 0, 0, 0]], [' ', [0, 0, 0, 0]]]);
    for (const [k, v] of Object.entries(palette)) {
      parsedPalette.set(k, parseColor(v));
    }

    for (let f = 0; f < frames.length; f++) {
      for (let ry = 0; ry < rawH; ry++) {
        const rowStr = frames[f][ry];
        for (let rx = 0; rx < rawW; rx++) {
          const ch = rowStr[rx];
          const c = parsedPalette.get(ch) || [0, 0, 0, 0];
          for (let sy = 0; sy < scale; sy++) {
            for (let sx = 0; sx < scale; sx++) {
              const px = f * fw + rx * scale + sx;
              const py = ry * scale + sy;
              const idx = (py * stripW + px) * 4;
              rgba[idx] = c[0];
              rgba[idx + 1] = c[1];
              rgba[idx + 2] = c[2];
              rgba[idx + 3] = c[3];
            }
          }
        }
      }
    }

    const texDir = path.join(uploadsDir, a.projectId, 'textures');
    fs.mkdirSync(texDir, { recursive: true });
    fs.writeFileSync(path.join(texDir, `${name}.png`), encodePngRgba(stripW, stripH, rgba));
    fs.writeFileSync(path.join(texDir, `${name}.tga`), encodeTgaRgba(stripW, stripH, rgba));

    const sheetLines = [`texture:${name}`];
    for (let i = 0; i < frames.length; i++) {
      sheetLines.push(`${i}: x=${i * fw} y=0 w=${fw} h=${fh}`);
    }
    const sheetContent = `${sheetLines.join('\n')}\n`;

    const fpsNum = Number(a.fps);
    const fps = Number.isFinite(fpsNum) ? Math.max(1, Math.min(30, fpsNum)) : 8;
    const duration = frames.length === 1 ? 1.0 : Number((1 / fps).toFixed(4));
    const clipName = isSafeLine(String(a.clipName || 'idle').trim()) && String(a.clipName || '').trim()
      ? String(a.clipName).trim()
      : 'idle';

    const animLines = [`clip:${clipName}`];
    for (let i = 0; i < frames.length; i++) {
      animLines.push(`${i}: frame=${i} duration=${duration}`);
    }
    const animContent = `${animLines.join('\n')}\n`;
    const objContent = `spritesheet:${name}\nanimations:${name}\n`;

    const upsert = db.prepare(`
      INSERT INTO assets_text (project_id, type, name, content)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, type, name) DO UPDATE SET content = excluded.content
    `);
    upsert.run(a.projectId, 'spritesheets', name, sheetContent);
    upsert.run(a.projectId, 'animations', name, animContent);
    upsert.run(a.projectId, 'objects', name, objContent);

    serverManager.reloadServer(a.projectId);
    return { status: 'ok', name, frameWidth: fw, frameHeight: fh, frameCount: frames.length, fps, clipName };
  }

  if (toolName === 'create_sfx') {
    requireAccess(a.projectId, user.id, 'editor');
    const stem = String(a.name || '').trim().replace(/\.wav$/i, '').replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^-+/, '').slice(0, 80);
    if (!stem || !isSafeName(`${stem}.wav`)) throw new Error('Invalid SFX clip name');
    let buf = null;
    if (a.base64Wav) {
      buf = Buffer.from(String(a.base64Wav), 'base64');
      if (buf.length > 4 * 1024 * 1024 || !isValidAudioBuffer(`${stem}.wav`, buf)) {
        throw new Error('Invalid or oversized WAV data (must be valid RIFF/WAVE under 4 MB)');
      }
    } else {
      const preset = String(a.preset || 'coin').toLowerCase();
      const bank = getRetroSfxBuffers();
      buf = bank[`${preset}.wav`];
      if (!buf) throw new Error(`Unknown preset '${preset}'. Valid: coin, jump, laser, hit, boost, pickup, win.`);
    }
    const audioDir = path.join(uploadsDir, a.projectId, 'audio');
    fs.mkdirSync(audioDir, { recursive: true });
    fs.writeFileSync(path.join(audioDir, `${stem}.wav`), buf);
    serverManager.reloadServer(a.projectId);
    return { status: 'ok', clip: stem, filename: `${stem}.wav`, bytes: buf.length };
  }

  if (toolName === 'control_server') {
    const action = String(a.action || 'status').toLowerCase();
    requireAccess(a.projectId, user.id, action === 'status' ? 'viewer' : 'editor');
    if (action === 'start') {
      serverManager.startServer(a.projectId);
    } else if (action === 'restart') {
      await serverManager.restartServer(a.projectId);
    } else if (action === 'stop') {
      serverManager.stopServer(a.projectId);
    } else if (action !== 'status') {
      throw new Error(`Unknown action '${action}'`);
    }
    return serverManager.getStatus(a.projectId);
  }

  if (toolName === 'get_server_logs') {
    requireAccess(a.projectId, user.id, 'viewer');
    const limit = Math.max(1, Math.min(200, parseInt(a.limit, 10) || 60));
    return {
      status: serverManager.getStatus(a.projectId),
      logs: serverManager.getRecentLogs(a.projectId, limit),
    };
  }

  throw new Error(`Unknown tool: ${toolName}`);
}

// ============================================================
// JSON-RPC 2.0 MCP Dispatcher
// ============================================================

async function handleRpc(msg, user) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return { jsonrpc: '2.0', id: msg?.id ?? null, error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request' } };
  }
  const hasId = Object.prototype.hasOwnProperty.call(msg, 'id') && msg.id !== undefined;
  const { id, method, params } = msg;

  // Notifications carry no id and expect no JSON-RPC response
  if (!hasId || method.startsWith('notifications/')) {
    return null;
  }

  try {
    if (method === 'initialize') {
      const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: requested,
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
          instructions: 'Call get_engine_guide (or read shawnty://guide) before authoring scenes, prefabs, or Python scripts for ShawntyEngine. Always pass player=... on per-player camera_shake/set_hud calls and check get_server_logs after starting the server.',
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'resources/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: 'shawnty://guide',
              name: 'ShawntyEngine Agent Game Authoring Guide',
              description: 'Complete schemas, component reference, Python shawnty API, and multiplayer rules for building games.',
              mimeType: 'text/markdown',
            },
          ],
        },
      };
    }

    if (method === 'resources/read') {
      const uri = String(params?.uri || '');
      if (uri !== 'shawnty://guide') {
        return { jsonrpc: '2.0', id, error: { code: -32002, message: `Unknown resource URI: ${uri}` } };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [{ uri, mimeType: 'text/markdown', text: readGuideText() }],
        },
      };
    }

    if (method === 'prompts/list') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          prompts: [
            {
              name: 'build_game',
              description: 'Guide an AI agent through creating, scripting, testing, and launching a complete ShawntyEngine 2D multiplayer game.',
              arguments: [
                { name: 'idea', description: 'Short description of the game to build (e.g. "2-player lava platformer")', required: true },
              ],
            },
          ],
        },
      };
    }

    if (method === 'prompts/get') {
      if (params?.name !== 'build_game') {
        return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown prompt: ${params?.name}` } };
      }
      const idea = String(params?.arguments?.idea || 'a fun 2D multiplayer game');
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: 'Build a complete ShawntyEngine multiplayer game',
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Build "${idea}" in ShawntyEngine.\n\nWorkflow:\n1. Call get_engine_guide first to read exact schemas and Python API.\n2. Create a new project with create_project.\n3. Create crisp pixel art sprites with create_pixel_sprite and SFX with create_sfx.\n4. Save player & gameplay prefabs (save_prefab), build scenes/main.scene using Tilemaps for floors/walls and Effectors/Movers for 0ms predicted mechanics (save_scene), and write syntax-checked Python scripts (save_script).\n5. Start the server (control_server action="start"), inspect get_server_logs to verify zero Python errors, and give the user the live joinAddress!`,
              },
            },
          ],
        },
      };
    }

    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }

    if (method === 'tools/call') {
      const toolName = String(params?.name || '');
      try {
        const output = await executeTool(toolName, params?.arguments || {}, user);
        const text = typeof output?.text === 'string' && Object.keys(output).length === 1
          ? output.text
          : JSON.stringify(output, null, 2);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text }],
            isError: false,
          },
        };
      } catch (toolErr) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: `Error: ${toolErr.message}` }],
            isError: true,
          },
        };
      }
    }

    return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } };
  } catch (err) {
    console.error('MCP RPC error:', err);
    return { jsonrpc: '2.0', id, error: { code: -32603, message: 'Internal server error' } };
  }
}

// Custom auth handler returning clean JSON-RPC errors on 401/403
function authenticateMcp(req, res, next) {
  authenticateToken(req, {
    sendStatus: (code) => {
      res.status(code).json({
        jsonrpc: '2.0',
        id: req.body?.id ?? null,
        error: {
          code: -32001,
          message: code === 401
            ? 'Missing Authorization: Bearer shw_... API key. Generate one in ShawntyEngine Cloud Studio -> AI Agents (MCP).'
            : 'Invalid or revoked ShawntyEngine API key.',
        },
      });
    },
  }, next);
}

router.get('/', (_req, res) => {
  res.setHeader('Allow', 'POST, DELETE, OPTIONS');
  res.status(405).json({ error: 'Use POST /mcp with JSON-RPC 2.0 and Authorization: Bearer shw_...' });
});

router.delete('/', (_req, res) => {
  res.sendStatus(204);
});

router.post('/', authenticateMcp, mcpRateLimit, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const payload = req.body;
  if (Array.isArray(payload)) {
    if (payload.length === 0) {
      return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Empty batch' } });
    }
    const results = [];
    for (const item of payload.slice(0, 32)) {
      const out = await handleRpc(item, req.user);
      if (out !== null) results.push(out);
    }
    if (results.length === 0) return res.sendStatus(202);
    return res.json(results);
  }
  const out = await handleRpc(payload, req.user);
  if (out === null) return res.sendStatus(202);
  return res.json(out);
});

module.exports = router;
