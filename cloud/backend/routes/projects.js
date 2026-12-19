const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const crypto = require('crypto');

const { rateLimit } = require('express-rate-limit');
const { buildProjectBundle } = require('../services/bundler');
const { starterScene, addStarterAssets, normalizeTemplate } = require('../services/starter');
const serverManager = require('../services/serverManager');
const { isSafeName, unwrapScene } = require('../lib/validate');
const fs = require('fs');
const path = require('path');
const { uploadsDir, runtimeDir } = require('../config');

router.use('/by-token', rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: 'draft-8', legacyHeaders: false }));

// Public route to get project info by server_token
router.get('/by-token/:token/info', (req, res) => {
    try {
        const stmt = db.prepare('SELECT id, name, created_at FROM projects WHERE server_token = ?');
        const project = stmt.get(req.params.token);
        if (!project) return res.status(404).json({ error: "Project not found for given token" });
        res.setHeader('Cache-Control', 'no-store');
        res.json(project);
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

// Public route to download full project bundle by server_token
router.get('/by-token/:token/bundle', (req, res) => {
    try {
        const stmt = db.prepare('SELECT id, name FROM projects WHERE server_token = ?');
        const project = stmt.get(req.params.token);
        if (!project) return res.status(404).json({ error: "Project not found for given token" });

        const zipBuffer = buildProjectBundle(project.id);
        if (!zipBuffer) return res.status(500).json({ error: "Failed to generate project bundle" });

        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.spack"`);
        res.send(zipBuffer);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

router.use(authenticateToken);

// Get user's projects
router.get('/', (req, res) => {
    try {
        const stmt = db.prepare(`
            SELECT p.id, p.name, p.server_token, p.join_code, p.created_at,
                   (SELECT COUNT(*) FROM assets_text a WHERE a.project_id = p.id) AS asset_count
            FROM projects p
            WHERE p.owner_id = ?
            ORDER BY p.created_at DESC
        `);
        const projects = stmt.all(req.user.id).map((p) => {
            const st = serverManager.getStatus(p.id);
            return {
                ...p,
                running: st.running,
                address: st.address,
                player_count: st.playerCount || 0,
            };
        });
        res.json(projects);
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

// Create a new project
router.post('/', (req, res) => {
    try {
        const rawName = (req.body || {}).name;
        const name = (typeof rawName === 'string' && rawName.trim()) ? rawName.trim() : "New Project";
        if (name.length > 100) return res.status(400).json({ error: "Invalid project name" });
        const template = normalizeTemplate((req.body || {}).template);
        const projectId = 'proj_' + crypto.randomBytes(6).toString('hex');
        const serverToken = 'token_' + crypto.randomBytes(16).toString('hex');
        
        const stmt = db.prepare('INSERT INTO projects (id, name, owner_id, server_token, scene_data, join_code) VALUES (?, ?, ?, ?, ?, ?)');
        stmt.run(projectId, name, req.user.id, serverToken, starterScene(template), db.newJoinCode());
        addStarterAssets(projectId, template);
        
        res.json({ id: projectId, name, serverToken, template });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Rename a project
router.patch('/:id', (req, res) => {
    try {
        const rawName = (req.body || {}).name;
        const name = typeof rawName === 'string' ? rawName.trim() : '';
        if (!name || name.length > 100) return res.status(400).json({ error: "Project name must be 1 to 100 characters" });
        const info = db.prepare('UPDATE projects SET name = ? WHERE id = ? AND owner_id = ?').run(name, req.params.id, req.user.id);
        if (info.changes === 0) return res.status(404).json({ error: "Project not found" });
        res.json({ id: req.params.id, name });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Delete a project and clean up its server, assets, and files
router.delete('/:id', (req, res) => {
    try {
        const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });

        serverManager.stopServer(project.id);
        db.prepare('DELETE FROM assets_text WHERE project_id = ?').run(project.id);
        db.prepare('DELETE FROM project_scenes WHERE project_id = ?').run(project.id);
        db.prepare('DELETE FROM project_bans WHERE project_id = ?').run(project.id);
        db.prepare('DELETE FROM projects WHERE id = ? AND owner_id = ?').run(project.id, req.user.id);

        try { fs.rmSync(path.join(uploadsDir, project.id), { recursive: true, force: true }); } catch { /* ignore */ }
        try { fs.rmSync(path.join(runtimeDir, project.id), { recursive: true, force: true }); } catch { /* ignore */ }

        res.json({ status: 'ok', id: project.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Authenticated .spack backup download for project owner
router.get('/:id/backup', (req, res) => {
    try {
        const project = db.prepare('SELECT id, name FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        const zipBuffer = buildProjectBundle(project.id);
        if (!zipBuffer) return res.status(500).json({ error: "Failed to generate project backup" });
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${project.name.replace(/[^a-zA-Z0-9_-]/g, '_')}.spack"`);
        res.send(zipBuffer);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Game server controls (owner only)
router.get('/:id/server/status', (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    res.json(serverManager.getStatus(project.id));
});

router.post('/:id/server/start', (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    serverManager.startServer(project.id);
    res.json({ status: 'ok', server: serverManager.getStatus(project.id) });
});

router.post('/:id/server/stop', (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    serverManager.stopServer(project.id);
    res.json({ status: 'ok', server: serverManager.getStatus(project.id) });
});

// Connected clients roster & IP ban moderation (owner only)
router.get('/:id/server/clients', (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const bans = db.prepare('SELECT id, ip, player_name, reason, created_at FROM project_bans WHERE project_id = ? ORDER BY created_at DESC').all(project.id);
    res.json({ clients: serverManager.getClients(project.id), bans });
});

router.post('/:id/server/kick', (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const peerId = Number((req.body || {}).peerId);
    if (!Number.isInteger(peerId) || peerId <= 0) {
        return res.status(400).json({ error: "Valid peerId required" });
    }
    const sent = serverManager.sendControlCommand(project.id, { cmd: 'kick', peerId });
    if (!sent) return res.status(400).json({ error: "Game server is not running" });
    res.json({ status: 'ok', peerId });
});

router.post('/:id/server/ban', (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const body = req.body || {};
    const peerId = Number(body.peerId) || 0;
    const liveClients = serverManager.getClients(project.id);
    const match = peerId > 0 ? liveClients.find((c) => Number(c.peerId) === peerId) : null;

    const ip = String(match?.ip || body.ip || '').trim().slice(0, 64);
    const playerName = String(match?.name || body.playerName || '').trim().slice(0, 48);
    const reason = String(body.reason || 'Banned by host').trim().slice(0, 120);
    if (!ip) return res.status(400).json({ error: "Could not resolve client IP to ban" });

    db.prepare(`
        INSERT INTO project_bans (project_id, ip, player_name, reason)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(project_id, ip) DO UPDATE SET
            player_name = excluded.player_name,
            reason = excluded.reason,
            created_at = CURRENT_TIMESTAMP
    `).run(project.id, ip, playerName, reason);

    serverManager.syncServerJsonOnly(project.id);
    serverManager.sendControlCommand(project.id, { cmd: 'ban', peerId, ip });
    const bans = db.prepare('SELECT id, ip, player_name, reason, created_at FROM project_bans WHERE project_id = ? ORDER BY created_at DESC').all(project.id);
    res.json({ status: 'ok', bannedIp: ip, bans });
});

router.delete('/:id/server/bans/:banId', (req, res) => {
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
    if (!project) return res.status(404).json({ error: "Project not found" });
    const banId = Number(req.params.banId);
    if (!Number.isInteger(banId) || banId <= 0) return res.status(400).json({ error: "Invalid ban id" });
    const row = db.prepare('SELECT id, ip FROM project_bans WHERE id = ? AND project_id = ?').get(banId, project.id);
    if (!row) return res.status(404).json({ error: "Ban not found" });

    db.prepare('DELETE FROM project_bans WHERE id = ? AND project_id = ?').run(banId, project.id);
    serverManager.syncServerJsonOnly(project.id);
    serverManager.sendControlCommand(project.id, { cmd: 'unban', ip: row.ip });
    const bans = db.prepare('SELECT id, ip, player_name, reason, created_at FROM project_bans WHERE project_id = ? ORDER BY created_at DESC').all(project.id);
    res.json({ status: 'ok', unbannedIp: row.ip, bans });
});

router.post('/:id/server/restart', async (req, res) => {
    try {
        const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        await serverManager.restartServer(project.id);
        res.json({ status: 'ok', server: serverManager.getStatus(project.id) });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to restart server" });
    }
});

// Replace the join code; the old one stops working for new players
router.post('/:id/join-code', (req, res) => {
    try {
        const code = db.newJoinCode();
        const info = db.prepare('UPDATE projects SET join_code = ? WHERE id = ? AND owner_id = ?').run(code, req.params.id, req.user.id);
        if (info.changes === 0) return res.status(404).json({ error: "Project not found" });
        serverManager.reloadServer(req.params.id);
        res.json({ joinCode: code });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Get project scene (main)
router.get('/:id/scene', (req, res) => {
    try {
        const stmt = db.prepare('SELECT name, scene_data FROM projects WHERE id = ? AND owner_id = ?');
        const project = stmt.get(req.params.id, req.user.id);
        
        if (!project) return res.status(404).json({ error: "Project not found" });
        
        res.json({ name: project.name, scene: unwrapScene(JSON.parse(project.scene_data)) || { entities: [], relationships: [] } });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

const DEFAULT_CATEGORIES = ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'];
const DEFAULT_PHYSICS_LAYERS = ['Default', 'Ground', 'Player', 'Enemy', 'Projectile', 'Trigger', 'FX', 'Water'];

function sanitizePhysicsLayers(raw) {
    if (!Array.isArray(raw)) return null;
    const cleaned = [];
    const seen = new Set();
    for (const item of raw) {
        if (typeof item !== 'string') continue;
        const name = item.trim();
        if (!name || name.length > 32 || !/^[A-Za-z][A-Za-z0-9 _-]{0,31}$/.test(name)) continue;
        if (seen.has(name)) continue;
        seen.add(name);
        cleaned.push(name);
        if (cleaned.length >= 16) break;
    }
    return cleaned.length > 0 ? cleaned : DEFAULT_PHYSICS_LAYERS;
}

function sanitizeCategories(raw) {
    if (!Array.isArray(raw)) return null;
    const cleaned = [];
    const seen = new Set();
    for (const c of [...DEFAULT_CATEGORIES, ...raw]) {
        if (typeof c !== 'string') continue;
        const name = c.trim();
        if (!name || name.length > 40 || !/^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(name)) continue;
        if (name === 'UI' || seen.has(name)) continue;
        seen.add(name);
        cleaned.push(name);
        if (cleaned.length >= 64) break;
    }
    return cleaned;
}

function sanitizeAssetTree(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const validPath = (p) => {
        if (typeof p !== 'string' || !p || p.length > 160) return false;
        const parts = p.split('/');
        if (parts.length > 6) return false;
        return parts.every(seg => isSafeName(seg));
    };
    const folders = Array.isArray(raw.folders)
        ? [...new Set(raw.folders.filter(validPath))].slice(0, 200)
        : [];
    const placements = {};
    if (raw.placements && typeof raw.placements === 'object') {
        let count = 0;
        for (const [k, v] of Object.entries(raw.placements)) {
            if (count >= 1000) break;
            if (typeof k === 'string' && k.length <= 140 && (v === '' || validPath(v))) {
                placements[k] = v;
                count++;
            }
        }
    }
    return { folders, placements };
}

function sanitizeKeybinds(raw) {
    if (!Array.isArray(raw)) return null;
    const out = [];
    for (const item of raw) {
        if (out.length >= 32) break;
        if (!item || typeof item !== 'object') continue;
        const key = typeof item.key === 'string' ? item.key.trim().slice(0, 24) : '';
        const action = typeof item.action === 'string' ? item.action.trim().slice(0, 64) : '';
        if (!key || !action) continue;
        out.push({ key, action });
    }
    return out;
}

// Project settings (project.json: defaultPlayerPrefab, initialScene, keybinds, plus editor assetTree)
router.get('/:id/settings', (req, res) => {
    try {
        const project = db.prepare('SELECT settings FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        let parsed = {};
        try { parsed = JSON.parse(project.settings || '{}') || {}; } catch { parsed = {}; }
        res.json({
            defaultPlayerPrefab: parsed.defaultPlayerPrefab ?? 'player',
            initialScene: parsed.initialScene ?? 'main',
            categories: sanitizeCategories(parsed.categories) || DEFAULT_CATEGORIES,
            physicsLayers: sanitizePhysicsLayers(parsed.physicsLayers) || DEFAULT_PHYSICS_LAYERS,
            preventPlayerPushing: parsed.preventPlayerPushing !== false,
            playersTransparent: !!parsed.playersTransparent,
            keybinds: sanitizeKeybinds(parsed.keybinds) || [],
            assetTree: parsed.assetTree || null,
        });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.put('/:id/settings', (req, res) => {
    try {
        const project = db.prepare('SELECT settings FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        let current = {};
        try { current = JSON.parse(project.settings || '{}') || {}; } catch { current = {}; }
        const body = req.body || {};
        let reloadNeeded = false;
        if (body.defaultPlayerPrefab !== undefined) {
            if (body.defaultPlayerPrefab !== '' && !isSafeName(body.defaultPlayerPrefab)) {
                return res.status(400).json({ error: "Invalid player prefab name" });
            }
            current.defaultPlayerPrefab = body.defaultPlayerPrefab;
            reloadNeeded = true;
        }
        if (body.initialScene !== undefined) {
            if (!isSafeName(body.initialScene)) return res.status(400).json({ error: "Invalid scene name" });
            current.initialScene = body.initialScene;
            reloadNeeded = true;
        }
        if (body.assetTree !== undefined) {
            const clean = sanitizeAssetTree(body.assetTree);
            if (!clean) return res.status(400).json({ error: "Invalid assetTree" });
            current.assetTree = clean;
        }
        if (body.categories !== undefined) {
            const clean = sanitizeCategories(body.categories);
            if (!clean) return res.status(400).json({ error: "Invalid categories" });
            current.categories = clean;
        }
        if (body.physicsLayers !== undefined) {
            const clean = sanitizePhysicsLayers(body.physicsLayers);
            if (!clean) return res.status(400).json({ error: "Invalid physicsLayers" });
            current.physicsLayers = clean;
        }
        if (body.preventPlayerPushing !== undefined) {
            current.preventPlayerPushing = Boolean(body.preventPlayerPushing);
            reloadNeeded = true;
        }
        if (body.playersTransparent !== undefined) {
            current.playersTransparent = Boolean(body.playersTransparent);
            reloadNeeded = true;
        }
        if (body.keybinds !== undefined) {
            const clean = sanitizeKeybinds(body.keybinds);
            if (!clean) return res.status(400).json({ error: "Invalid keybinds" });
            current.keybinds = clean;
            reloadNeeded = true;
        }
        db.prepare('UPDATE projects SET settings = ? WHERE id = ? AND owner_id = ?').run(JSON.stringify(current), req.params.id, req.user.id);
        if (reloadNeeded) serverManager.reloadServer(req.params.id);
        res.json({
            defaultPlayerPrefab: current.defaultPlayerPrefab ?? 'player',
            initialScene: current.initialScene ?? 'main',
            categories: sanitizeCategories(current.categories) || DEFAULT_CATEGORIES,
            physicsLayers: sanitizePhysicsLayers(current.physicsLayers) || DEFAULT_PHYSICS_LAYERS,
            preventPlayerPushing: current.preventPlayerPushing !== false,
            playersTransparent: !!current.playersTransparent,
            keybinds: sanitizeKeybinds(current.keybinds) || [],
            assetTree: current.assetTree || null,
        });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

// Multi-scene CRUD ('main' maps to projects.scene_data; others live in project_scenes)
router.get('/:id/scenes', (req, res) => {
    try {
        const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        const extras = db.prepare('SELECT name FROM project_scenes WHERE project_id = ? ORDER BY name').all(req.params.id).map(r => r.name);
        res.json(['main', ...extras.filter(n => n !== 'main')]);
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.get('/:id/scenes/:sceneName', (req, res) => {
    try {
        const { id, sceneName } = req.params;
        if (!isSafeName(sceneName)) return res.status(400).json({ error: "Invalid scene name" });
        const project = db.prepare('SELECT name, scene_data FROM projects WHERE id = ? AND owner_id = ?').get(id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        if (sceneName === 'main') {
            return res.json({ name: 'main', scene: unwrapScene(JSON.parse(project.scene_data)) || { entities: [], relationships: [] } });
        }
        const row = db.prepare('SELECT scene_data FROM project_scenes WHERE project_id = ? AND name = ?').get(id, sceneName);
        if (!row) return res.status(404).json({ error: "Scene not found" });
        res.json({ name: sceneName, scene: unwrapScene(JSON.parse(row.scene_data)) || { entities: [], relationships: [] } });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.post('/:id/scenes', (req, res) => {
    try {
        const { id } = req.params;
        const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        const name = String((req.body || {}).name || '').trim().replace(/\.scene$/i, '');
        if (!isSafeName(name) || name === 'main') return res.status(400).json({ error: "Invalid or reserved scene name" });
        const scene = unwrapScene((req.body || {}).scene) || { camera: { position: [0, 0], scale: 1 }, entities: [], relationships: [] };
        db.prepare('INSERT INTO project_scenes (project_id, name, scene_data) VALUES (?, ?, ?)').run(id, name, JSON.stringify(scene));
        serverManager.reloadServer(id);
        res.json({ status: 'ok', name, scene });
    } catch (err) {
        if (db.isUniqueViolation(err)) return res.status(409).json({ error: "Scene already exists" });
        res.status(500).json({ error: "Server error" });
    }
});

router.put('/:id/scenes/:sceneName', (req, res) => {
    try {
        const { id, sceneName } = req.params;
        if (!isSafeName(sceneName)) return res.status(400).json({ error: "Invalid scene name" });
        const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        const scene = unwrapScene((req.body || {}).scene);
        if (!scene) return res.status(400).json({ error: "Invalid scene data" });
        if (sceneName === 'main') {
            db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(JSON.stringify(scene), id);
        } else {
            const info = db.prepare('UPDATE project_scenes SET scene_data = ? WHERE project_id = ? AND name = ?').run(JSON.stringify(scene), id, sceneName);
            if (info.changes === 0) return res.status(404).json({ error: "Scene not found" });
        }
        if (serverManager.getServer(id)) serverManager.reloadServer(id);
        else serverManager.startServer(id);
        res.json({ status: 'ok', name: sceneName });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.delete('/:id/scenes/:sceneName', (req, res) => {
    try {
        const { id, sceneName } = req.params;
        if (!isSafeName(sceneName) || sceneName === 'main') return res.status(400).json({ error: "Cannot delete main scene" });
        const project = db.prepare('SELECT id FROM projects WHERE id = ? AND owner_id = ?').get(id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        const info = db.prepare('DELETE FROM project_scenes WHERE project_id = ? AND name = ?').run(id, sceneName);
        if (info.changes === 0) return res.status(404).json({ error: "Scene not found" });
        serverManager.reloadServer(id);
        res.json({ status: 'ok' });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.post('/:id/scenes/:sceneName/rename', (req, res) => {
    try {
        const { id, sceneName } = req.params;
        if (!isSafeName(sceneName) || sceneName === 'main') return res.status(400).json({ error: "Cannot rename main scene" });
        const newName = String((req.body || {}).newName || '').trim().replace(/\.scene$/i, '');
        if (!isSafeName(newName) || newName === 'main') return res.status(400).json({ error: "Invalid new scene name" });
        const project = db.prepare('SELECT id, settings FROM projects WHERE id = ? AND owner_id = ?').get(id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        if (newName === sceneName) return res.json({ status: 'ok', name: newName });
        const info = db.prepare('UPDATE project_scenes SET name = ? WHERE project_id = ? AND name = ?').run(newName, id, sceneName);
        if (info.changes === 0) return res.status(404).json({ error: "Scene not found" });

        // Keep initialScene & assetTree placement in sync
        try {
            const parsed = JSON.parse(project.settings || '{}') || {};
            let changed = false;
            if (parsed.initialScene === sceneName) { parsed.initialScene = newName; changed = true; }
            if (parsed.assetTree?.placements && `scene:${sceneName}` in parsed.assetTree.placements) {
                parsed.assetTree.placements[`scene:${newName}`] = parsed.assetTree.placements[`scene:${sceneName}`];
                delete parsed.assetTree.placements[`scene:${sceneName}`];
                changed = true;
            }
            if (changed) db.prepare('UPDATE projects SET settings = ? WHERE id = ?').run(JSON.stringify(parsed), id);
        } catch { /* ignore */ }

        serverManager.reloadServer(id);
        res.json({ status: 'ok', name: newName });
    } catch (err) {
        if (db.isUniqueViolation(err)) return res.status(409).json({ error: "A scene with that name already exists" });
        res.status(500).json({ error: "Server error" });
    }
});

router.post('/:id/scenes/:sceneName/duplicate', (req, res) => {
    try {
        const { id, sceneName } = req.params;
        if (!isSafeName(sceneName)) return res.status(400).json({ error: "Invalid scene name" });
        const project = db.prepare('SELECT id, scene_data FROM projects WHERE id = ? AND owner_id = ?').get(id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        let rawData;
        if (sceneName === 'main') {
            rawData = project.scene_data;
        } else {
            const row = db.prepare('SELECT scene_data FROM project_scenes WHERE project_id = ? AND name = ?').get(id, sceneName);
            if (!row) return res.status(404).json({ error: "Scene not found" });
            rawData = row.scene_data;
        }
        const existing = new Set(['main', ...db.prepare('SELECT name FROM project_scenes WHERE project_id = ?').all(id).map(r => r.name)]);
        let target = String((req.body || {}).newName || '').trim().replace(/\.scene$/i, '');
        if (!target) {
            target = `${sceneName}_copy`;
            let n = 2;
            while (existing.has(target)) target = `${sceneName}_copy_${n++}`;
        }
        if (!isSafeName(target) || target === 'main') return res.status(400).json({ error: "Invalid scene name" });
        if (existing.has(target)) return res.status(409).json({ error: "Scene already exists" });
        db.prepare('INSERT INTO project_scenes (project_id, name, scene_data) VALUES (?, ?, ?)').run(id, target, rawData);
        serverManager.reloadServer(id);
        res.json({ status: 'ok', name: target });
    } catch (err) {
        if (db.isUniqueViolation(err)) return res.status(409).json({ error: "Scene already exists" });
        res.status(500).json({ error: "Server error" });
    }
});

// Single-request workspace bootstrap for the Editor
router.get('/:id/workspace', (req, res) => {
    try {
        const project = db.prepare('SELECT id, name, scene_data, settings FROM projects WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        let settings = {};
        try { settings = JSON.parse(project.settings || '{}') || {}; } catch { settings = {}; }
        const extras = db.prepare('SELECT name FROM project_scenes WHERE project_id = ? ORDER BY name').all(project.id).map(r => r.name);
        const rows = db.prepare('SELECT type, name FROM assets_text WHERE project_id = ? ORDER BY name').all(project.id);
        const assets = { spritesheets: [], animations: [], objects: [], scripts: [], prefabs: [], textures: [] };
        for (const r of rows) {
            if (assets[r.type]) assets[r.type].push(r.name);
        }
        const texDir = path.join(uploadsDir, project.id, 'textures');
        if (fs.existsSync(texDir)) {
            const seen = new Set();
            for (const entry of fs.readdirSync(texDir)) {
                if (entry.toLowerCase().endsWith('.png')) seen.add(entry.slice(0, -4));
            }
            assets.textures = [...seen].sort();
        }
        res.json({
            id: project.id,
            name: project.name,
            settings: {
                defaultPlayerPrefab: settings.defaultPlayerPrefab ?? 'player',
                initialScene: settings.initialScene ?? 'main',
                categories: sanitizeCategories(settings.categories) || DEFAULT_CATEGORIES,
                physicsLayers: sanitizePhysicsLayers(settings.physicsLayers) || DEFAULT_PHYSICS_LAYERS,
                preventPlayerPushing: settings.preventPlayerPushing !== false,
                playersTransparent: !!settings.playersTransparent,
                assetTree: settings.assetTree || null,
            },
            scenes: ['main', ...extras.filter(n => n !== 'main')],
            mainScene: unwrapScene(JSON.parse(project.scene_data)) || { entities: [], relationships: [] },
            assets,
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

module.exports = router;
