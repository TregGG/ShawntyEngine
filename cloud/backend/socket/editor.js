const crypto = require('crypto');
const db = require('../db');
const { verifyToken, getSessionTokenFromHeader } = require('../middleware/auth');
const { isSafeName, unwrapScene } = require('../lib/validate');
const serverManager = require('../services/serverManager');

function sameToken(a, b) {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

// Game output and the join address go to editors only, not to game clients
const editorsOf = (projectId) => `editors:${projectId}`;
const watchersOf = (projectId) => `watch:${projectId}`;

module.exports = function(io) {
    serverManager.events.on('log', (projectId, event) => io.to(editorsOf(projectId)).emit('game_log', event));
    serverManager.events.on('status', (projectId) =>
        io.to(editorsOf(projectId)).emit('game_status', serverManager.getStatus(projectId)));
    serverManager.events.on('clients', (projectId, clients) =>
        io.to(editorsOf(projectId)).emit('game_clients', clients));
    serverManager.events.on('snapshot', (projectId, snapshot) =>
        io.to(watchersOf(projectId)).emit('live_snapshot', snapshot));

    io.on('connection', (socket) => {
        // projectId -> { editor: boolean, expires: seconds | null }
        const access = new Map();

        socket.on('join_project', (projectId, token) => {
            const resolvedToken = (typeof token === 'string' && token)
                ? token
                : getSessionTokenFromHeader(socket.handshake?.headers?.cookie);
            if (typeof projectId !== 'string' || typeof resolvedToken !== 'string' || !resolvedToken) {
                return socket.emit('error', { message: 'Unauthorized' });
            }
            try {
                const project = db.prepare('SELECT owner_id, server_token FROM projects WHERE id = ?').get(projectId);
                if (!project) return socket.emit('error', { message: 'Unauthorized' });

                let grant = null;
                if (sameToken(resolvedToken, project.server_token)) {
                    grant = { editor: false, expires: null }; // Game client: may listen, not edit
                } else {
                    try {
                        const user = verifyToken(resolvedToken);
                        if (user.id === project.owner_id) grant = { editor: true, expires: user.exp };
                    } catch { /* invalid JWT */ }
                }
                if (!grant) return socket.emit('error', { message: 'Unauthorized' });

                access.set(projectId, grant);
                socket.join(projectId);
                if (grant.editor) socket.join(editorsOf(projectId));
                const server = serverManager.startServer(projectId);
                const status = grant.editor ? serverManager.getStatus(projectId) : undefined;
                const clients = grant.editor ? serverManager.getClients(projectId) : undefined;
                socket.emit('joined', {
                    projectId,
                    server,
                    address: status ? status.address : undefined,
                    status,
                    clients,
                    message: `Successfully joined project ${projectId}`
                });
            } catch (err) {
                console.error('join_project failed:', err);
                socket.emit('error', { message: 'Server error' });
            }
        });

        socket.on('set_live_watch', ({ projectId, enabled } = {}) => {
            const grant = access.get(projectId);
            if (!grant || !grant.editor) return;
            if (enabled) {
                socket.join(watchersOf(projectId));
                const snap = serverManager.getLastSnapshot(projectId);
                if (snap) socket.emit('live_snapshot', snap);
            } else {
                socket.leave(watchersOf(projectId));
            }
        });

        socket.on('editor_update', (data, ack) => {
            const reply = typeof ack === 'function' ? ack : () => {};
            const { projectId, update } = data || {};
            const grant = access.get(projectId);
            if (!grant || !grant.editor || grant.expires * 1000 < Date.now()) {
                return reply({ ok: false, error: 'Unauthorized' });
            }
            if (!update || typeof update !== 'object' || typeof update.action !== 'string') {
                return reply({ ok: false, error: 'Invalid update' });
            }

            if (update.action === 'save_scene') {
                const scene = unwrapScene(update.scene);
                if (!scene) return reply({ ok: false, error: 'Invalid scene' });
                const sceneName = typeof update.sceneName === 'string' && update.sceneName ? update.sceneName : 'main';
                if (!isSafeName(sceneName)) return reply({ ok: false, error: 'Invalid scene name' });
                try {
                    if (sceneName === 'main') {
                        db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(JSON.stringify(scene), projectId);
                    } else {
                        db.prepare('INSERT INTO project_scenes (project_id, name, scene_data) VALUES (?, ?, ?) ON CONFLICT(project_id, name) DO UPDATE SET scene_data = excluded.scene_data')
                            .run(projectId, sceneName, JSON.stringify(scene));
                    }
                } catch (err) {
                    console.error('Failed to save scene:', err);
                    return reply({ ok: false, error: 'Failed to save scene' });
                }
                try {
                    // Servers stop when nobody plays for a while; a save brings them back
                    if (serverManager.getServer(projectId)) serverManager.reloadServer(projectId);
                    else serverManager.startServer(projectId);
                } catch (err) {
                    console.error('Game server reload failed:', err);
                }
            }

            socket.to(projectId).emit('scene_update', update);
            reply({ ok: true });
        });
    });
};
