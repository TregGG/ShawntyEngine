const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const crypto = require('crypto');

const { rateLimit } = require('express-rate-limit');
const multer = require('multer');
const { buildProjectBundle } = require('../services/bundler');
const { buildSelectivePackage, inspectPackage, importPackageIntoProject } = require('../services/packages');
const { starterScene, starterSettings, addStarterAssets, normalizeTemplate } = require('../services/starter');
const serverManager = require('../services/serverManager');
const { isSafeName, unwrapScene } = require('../lib/validate');
const { requireProjectRole, normalizeRole } = require('../lib/access');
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

const packageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 25 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        const lower = String(file.originalname || '').toLowerCase();
        const ok = lower.endsWith('.spack') || lower.endsWith('.zip');
        cb(ok ? null : Object.assign(new Error('Only .spack or .zip package archives are supported'), { status: 400 }), ok);
    },
});

const handlePackageUpload = (req, res, next) => {
    packageUpload.single('package')(req, res, (err) => {
        if (err) return res.status(err.status || 400).json({ error: err.message || 'Package upload failed' });
        if (!req.file || !req.file.buffer) return res.status(400).json({ error: 'Attach a .spack file in field "package"' });
        next();
    });
};

// Inspect a standalone .spack archive before creating a new project from selected files
router.post('/inspect-package', handlePackageUpload, (req, res) => {
    try {
        const summary = inspectPackage(req.file.buffer, null);
        res.json(summary);
    } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: 'Failed to inspect package' });
    }
});

// Create a brand-new project directly from an uploaded .spack archive (full or selectively filtered)
router.post('/import-package', handlePackageUpload, (req, res) => {
    try {
        const preview = inspectPackage(req.file.buffer, null);
        let selection = null;
        if (req.body?.selection) {
            try {
                const parsedSel = typeof req.body.selection === 'string'
                    ? JSON.parse(req.body.selection)
                    : req.body.selection;
                if (parsedSel && typeof parsedSel === 'object') {
                    selection = { ...parsedSel, overwrite: true };
                }
            } catch {
                return res.status(400).json({ error: 'Invalid selection JSON' });
            }
        }
        const requestedName = String(req.body?.name || '').trim();
        const name = (requestedName || preview.packageName || 'Imported Project').slice(0, 60);
        const id = 'proj_' + crypto.randomBytes(6).toString('hex');
        const serverToken = 'srv_' + crypto.randomBytes(24).toString('hex');
        const joinCode = crypto.randomBytes(4).toString('hex').toUpperCase();

        const initScene = starterScene('blank');
        const initSettings = JSON.stringify(starterSettings('blank'));
        db.prepare('INSERT INTO projects (id, owner_id, name, server_token, join_code, scene_data, settings) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .run(id, req.user.id, name, serverToken, joinCode, initScene, initSettings);

        // Seed minimal fallback assets only if the imported selection won't provide a player prefab
        const willImportPlayer = selection && Array.isArray(selection.prefabs)
            ? selection.prefabs.includes('player') && preview.items.prefabs.some((p) => p.name === 'player')
            : preview.items.prefabs.some((p) => p.name === 'player');
        if (!willImportPlayer) {
            addStarterAssets(id, 'blank');
        }

        const result = importPackageIntoProject(id, req.file.buffer, selection);
        res.json({
            id,
            name,
            server_token: serverToken,
            join_code: joinCode,
            imported: result.imported,
        });
    } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: 'Failed to import package as new project' });
    }
});

// Get user's owned projects first, then approved collaborations
router.get('/', (req, res) => {
    try {
        const stmt = db.prepare(`
            SELECT p.id, p.name, p.owner_id, p.server_token, p.join_code, p.created_at,
                   u.email AS owner_email,
                   CASE WHEN p.owner_id = ? THEN 'owner' ELSE pc.role END AS role,
                   CASE WHEN p.owner_id = ? THEN 1 ELSE 0 END AS is_owner,
                   (SELECT COUNT(*) FROM assets_text a WHERE a.project_id = p.id) AS asset_count
            FROM projects p
            JOIN users u ON u.id = p.owner_id
            LEFT JOIN project_collaborators pc
              ON pc.project_id = p.id AND pc.user_id = ? AND pc.status = 'active'
            WHERE p.owner_id = ? OR pc.id IS NOT NULL
            ORDER BY is_owner DESC, p.created_at DESC
        `);
        const projects = stmt.all(req.user.id, req.user.id, req.user.id, req.user.id).map((p) => {
            const st = serverManager.getStatus(p.id);
            const isOwner = Boolean(p.is_owner);
            const role = p.role || (isOwner ? 'owner' : 'viewer');
            return {
                id: p.id,
                name: p.name,
                server_token: role === 'viewer' ? null : p.server_token,
                join_code: p.join_code,
                created_at: p.created_at,
                asset_count: p.asset_count,
                role,
                is_owner: isOwner,
                owner_email: p.owner_email,
                running: st.running,
                address: st.address,
                player_count: st.playerCount || 0,
            };
        });
        res.json(projects);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Inspect a shareable invite link (any authenticated user)
router.get('/invites/:token', (req, res) => {
    try {
        const inv = db.prepare(`
            SELECT i.id, i.project_id, i.role, i.require_approval, i.created_at,
                   p.name AS project_name, p.owner_id, u.email AS owner_email
            FROM project_invites i
            JOIN projects p ON p.id = i.project_id
            JOIN users u ON u.id = p.owner_id
            WHERE i.token = ?
        `).get(req.params.token);
        if (!inv) return res.status(404).json({ error: "Invite link is invalid or has been revoked" });
        let membership = null;
        if (inv.owner_id === req.user.id) {
            membership = { role: 'owner', status: 'active' };
        } else {
            const existing = db.prepare('SELECT role, status FROM project_collaborators WHERE project_id = ? AND user_id = ?').get(inv.project_id, req.user.id);
            if (existing) membership = existing;
        }
        res.json({
            projectId: inv.project_id,
            projectName: inv.project_name,
            ownerEmail: inv.owner_email,
            role: normalizeRole(inv.role, 'editor'),
            requireApproval: Boolean(inv.require_approval),
            membership,
        });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

// Accept or request access via a shareable invite link
router.post('/invites/:token/accept', (req, res) => {
    try {
        const inv = db.prepare('SELECT * FROM project_invites WHERE token = ?').get(req.params.token);
        if (!inv) return res.status(404).json({ error: "Invite link is invalid or has been revoked" });
        const project = db.prepare('SELECT id, owner_id FROM projects WHERE id = ?').get(inv.project_id);
        if (!project) return res.status(404).json({ error: "Project not found" });
        if (project.owner_id === req.user.id) {
            return res.json({ status: 'active', role: 'owner', projectId: project.id });
        }
        const existing = db.prepare('SELECT id, role, status FROM project_collaborators WHERE project_id = ? AND user_id = ?').get(project.id, req.user.id);
        if (existing) {
            return res.json({ status: existing.status, role: existing.role, projectId: project.id });
        }
        const status = inv.require_approval ? 'pending' : 'active';
        const role = normalizeRole(inv.role, 'editor');
        db.prepare('INSERT INTO project_collaborators (project_id, user_id, role, status, invited_by) VALUES (?, ?, ?, ?, ?)')
            .run(project.id, req.user.id, role, status, inv.created_by);
        res.json({ status, role, projectId: project.id });
    } catch (err) {
        console.error(err);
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
        
        const stmt = db.prepare('INSERT INTO projects (id, name, owner_id, server_token, scene_data, join_code, settings) VALUES (?, ?, ?, ?, ?, ?, ?)');
        stmt.run(projectId, name, req.user.id, serverToken, starterScene(template), db.newJoinCode(), JSON.stringify(starterSettings(template)));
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
        db.prepare('DELETE FROM project_collaborators WHERE project_id = ?').run(project.id);
        db.prepare('DELETE FROM project_invites WHERE project_id = ?').run(project.id);
        db.prepare('DELETE FROM projects WHERE id = ? AND owner_id = ?').run(project.id, req.user.id);

        try { fs.rmSync(path.join(uploadsDir, project.id), { recursive: true, force: true }); } catch { /* ignore */ }
        try { fs.rmSync(path.join(runtimeDir, project.id), { recursive: true, force: true }); } catch { /* ignore */ }

        res.json({ status: 'ok', id: project.id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Authenticated .spack backup download (editor+)
router.get('/:id/backup', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const project = access.project;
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

// Selective or full shareable .spack package export (editor+)
router.post('/:id/packages/export', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const pkg = buildSelectivePackage(access.project.id, req.body || {});
        if (!pkg) return res.status(500).json({ error: "Failed to build package" });
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', `attachment; filename="${pkg.filename}"`);
        res.send(pkg.buffer);
    } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Inspect a .spack package against this project before importing (editor+)
router.post('/:id/packages/inspect', handlePackageUpload, (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const summary = inspectPackage(req.file.buffer, access.project.id);
        res.json(summary);
    } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: "Failed to inspect package" });
    }
});

// Import selected (or all) assets/scenes from a .spack package into this project (editor+)
router.post('/:id/packages/import', handlePackageUpload, (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        let selection = null;
        if (req.body?.selection) {
            try {
                selection = typeof req.body.selection === 'string'
                    ? JSON.parse(req.body.selection)
                    : req.body.selection;
            } catch {
                return res.status(400).json({ error: "Invalid selection JSON" });
            }
        }
        const result = importPackageIntoProject(access.project.id, req.file.buffer, selection);
        serverManager.reloadServer(access.project.id);
        res.json({ status: 'ok', ...result });
    } catch (err) {
        if (err.status) return res.status(err.status).json({ error: err.message });
        console.error(err);
        res.status(500).json({ error: "Failed to import package" });
    }
});

// Game server controls (status: viewer+; start/stop/restart: editor+)
router.get('/:id/server/status', (req, res) => {
    const access = requireProjectRole(req.params.id, req.user.id, 'viewer');
    if (!access) return res.status(404).json({ error: "Project not found" });
    res.json(serverManager.getStatus(access.project.id));
});

router.post('/:id/server/start', (req, res) => {
    const access = requireProjectRole(req.params.id, req.user.id, 'editor');
    if (!access) return res.status(404).json({ error: "Project not found" });
    serverManager.startServer(access.project.id);
    res.json({ status: 'ok', server: serverManager.getStatus(access.project.id) });
});

router.post('/:id/server/stop', (req, res) => {
    const access = requireProjectRole(req.params.id, req.user.id, 'editor');
    if (!access) return res.status(404).json({ error: "Project not found" });
    serverManager.stopServer(access.project.id);
    res.json({ status: 'ok', server: serverManager.getStatus(access.project.id) });
});

// Connected clients roster & IP ban moderation
router.get('/:id/server/clients', (req, res) => {
    const access = requireProjectRole(req.params.id, req.user.id, 'editor');
    if (!access) return res.status(404).json({ error: "Project not found" });
    const bans = access.role === 'owner'
        ? db.prepare('SELECT id, ip, player_name, reason, created_at FROM project_bans WHERE project_id = ? ORDER BY created_at DESC').all(access.project.id)
        : [];
    res.json({ clients: serverManager.getClients(access.project.id), bans });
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
        const access = requireProjectRole(req.params.id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        await serverManager.restartServer(access.project.id);
        res.json({ status: 'ok', server: serverManager.getStatus(access.project.id) });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Failed to restart server" });
    }
});

// Collaborators & Invite Links management
router.get('/:id/collaborators', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'viewer');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const owner = db.prepare('SELECT id, email FROM users WHERE id = ?').get(access.project.owner_id);
        const rows = db.prepare(`
            SELECT pc.id, pc.user_id, pc.role, pc.status, pc.created_at, u.email
            FROM project_collaborators pc
            JOIN users u ON u.id = pc.user_id
            WHERE pc.project_id = ?
            ORDER BY pc.status ASC, pc.created_at DESC
        `).all(access.project.id);
        const isOwner = access.role === 'owner';
        const collaborators = isOwner ? rows : rows.filter((r) => r.status === 'active');
        const invites = isOwner
            ? db.prepare('SELECT id, token, role, require_approval, created_at FROM project_invites WHERE project_id = ? ORDER BY created_at DESC').all(access.project.id)
            : [];
        res.json({ owner, role: access.role, collaborators, invites });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.post('/:id/collaborators', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'owner');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const email = String((req.body || {}).email || '').trim().toLowerCase();
        const role = normalizeRole((req.body || {}).role, 'editor');
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ error: "Enter a valid email address" });
        }
        const targetUser = db.prepare('SELECT id, email FROM users WHERE lower(email) = ?').get(email);
        if (!targetUser) {
            return res.status(404).json({ error: "No ShawntyEngine account found for that email" });
        }
        if (targetUser.id === access.project.owner_id) {
            return res.status(400).json({ error: "Project owner already has full access" });
        }
        db.prepare(`
            INSERT INTO project_collaborators (project_id, user_id, role, status, invited_by)
            VALUES (?, ?, ?, 'active', ?)
            ON CONFLICT(project_id, user_id) DO UPDATE SET role = excluded.role, status = 'active'
        `).run(access.project.id, targetUser.id, role, req.user.id);
        const collab = db.prepare(`
            SELECT pc.id, pc.user_id, pc.role, pc.status, pc.created_at, u.email
            FROM project_collaborators pc JOIN users u ON u.id = pc.user_id
            WHERE pc.project_id = ? AND pc.user_id = ?
        `).get(access.project.id, targetUser.id);
        res.json({ status: 'ok', collaborator: collab });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.patch('/:id/collaborators/:collabId', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'owner');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const collabId = Number(req.params.collabId);
        if (!Number.isInteger(collabId) || collabId <= 0) return res.status(400).json({ error: "Invalid collaborator id" });
        const row = db.prepare('SELECT * FROM project_collaborators WHERE id = ? AND project_id = ?').get(collabId, access.project.id);
        if (!row) return res.status(404).json({ error: "Collaborator not found" });
        const nextRole = (req.body && req.body.role !== undefined) ? normalizeRole(req.body.role, row.role) : row.role;
        const nextStatus = (req.body && req.body.status === 'active') ? 'active' : row.status;
        db.prepare('UPDATE project_collaborators SET role = ?, status = ? WHERE id = ?').run(nextRole, nextStatus, collabId);
        const updated = db.prepare(`
            SELECT pc.id, pc.user_id, pc.role, pc.status, pc.created_at, u.email
            FROM project_collaborators pc JOIN users u ON u.id = pc.user_id
            WHERE pc.id = ?
        `).get(collabId);
        res.json({ status: 'ok', collaborator: updated });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.delete('/:id/collaborators/:collabId', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'viewer');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const collabId = Number(req.params.collabId);
        if (!Number.isInteger(collabId) || collabId <= 0) return res.status(400).json({ error: "Invalid collaborator id" });
        const row = db.prepare('SELECT id, user_id FROM project_collaborators WHERE id = ? AND project_id = ?').get(collabId, access.project.id);
        if (!row) return res.status(404).json({ error: "Collaborator not found" });
        if (access.role !== 'owner' && row.user_id !== req.user.id) {
            return res.status(403).json({ error: "Only the project owner can remove other collaborators" });
        }
        db.prepare('DELETE FROM project_collaborators WHERE id = ?').run(collabId);
        res.json({ status: 'ok' });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.post('/:id/invites', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'owner');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const role = normalizeRole((req.body || {}).role, 'editor');
        const requireApproval = (req.body || {}).requireApproval !== false ? 1 : 0;
        const token = crypto.randomBytes(16).toString('base64url');
        const info = db.prepare('INSERT INTO project_invites (project_id, token, role, require_approval, created_by) VALUES (?, ?, ?, ?, ?)')
            .run(access.project.id, token, role, requireApproval, req.user.id);
        const invite = db.prepare('SELECT id, token, role, require_approval, created_at FROM project_invites WHERE id = ?').get(info.lastInsertRowid);
        res.json({ status: 'ok', invite });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.delete('/:id/invites/:inviteId', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'owner');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const inviteId = Number(req.params.inviteId);
        if (!Number.isInteger(inviteId) || inviteId <= 0) return res.status(400).json({ error: "Invalid invite id" });
        const info = db.prepare('DELETE FROM project_invites WHERE id = ? AND project_id = ?').run(inviteId, access.project.id);
        if (info.changes === 0) return res.status(404).json({ error: "Invite not found" });
        res.json({ status: 'ok' });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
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

// Get project scene (main) (viewer+)
router.get('/:id/scene', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'viewer');
        if (!access) return res.status(404).json({ error: "Project not found" });
        res.json({
            name: access.project.name,
            role: access.role,
            scene: unwrapScene(JSON.parse(access.project.scene_data)) || { entities: [], relationships: [] },
        });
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
        const access = requireProjectRole(req.params.id, req.user.id, 'viewer');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const project = access.project;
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
        const access = requireProjectRole(req.params.id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const project = access.project;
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
        db.prepare('UPDATE projects SET settings = ? WHERE id = ?').run(JSON.stringify(current), project.id);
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
        const access = requireProjectRole(req.params.id, req.user.id, 'viewer');
        if (!access) return res.status(404).json({ error: "Project not found" });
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
        const access = requireProjectRole(id, req.user.id, 'viewer');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const project = access.project;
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
        const access = requireProjectRole(id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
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
        const access = requireProjectRole(id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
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
        const access = requireProjectRole(id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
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
        const access = requireProjectRole(id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const project = access.project;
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
        const access = requireProjectRole(id, req.user.id, 'editor');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const project = access.project;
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

// Single-request workspace bootstrap for the Editor (viewer+)
router.get('/:id/workspace', (req, res) => {
    try {
        const access = requireProjectRole(req.params.id, req.user.id, 'viewer');
        if (!access) return res.status(404).json({ error: "Project not found" });
        const project = access.project;
        let settings = {};
        try { settings = JSON.parse(project.settings || '{}') || {}; } catch { settings = {}; }
        const extras = db.prepare('SELECT name FROM project_scenes WHERE project_id = ? ORDER BY name').all(project.id).map(r => r.name);
        const rows = db.prepare('SELECT type, name FROM assets_text WHERE project_id = ? ORDER BY name').all(project.id);
        const assets = { spritesheets: [], animations: [], objects: [], scripts: [], prefabs: [], textures: [], audio: [] };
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
        const audioDir = path.join(uploadsDir, project.id, 'audio');
        if (fs.existsSync(audioDir)) {
            assets.audio = fs.readdirSync(audioDir)
                .filter((entry) => /\.(wav|mp3|flac)$/i.test(entry) && isSafeName(entry))
                .sort();
        }
        res.json({
            id: project.id,
            name: project.name,
            role: access.role,
            isOwner: access.role === 'owner',
            settings: {
                defaultPlayerPrefab: settings.defaultPlayerPrefab ?? 'player',
                initialScene: settings.initialScene ?? 'main',
                categories: sanitizeCategories(settings.categories) || DEFAULT_CATEGORIES,
                physicsLayers: sanitizePhysicsLayers(settings.physicsLayers) || DEFAULT_PHYSICS_LAYERS,
                preventPlayerPushing: settings.preventPlayerPushing !== false,
                playersTransparent: !!settings.playersTransparent,
                keybinds: sanitizeKeybinds(settings.keybinds) || [],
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
