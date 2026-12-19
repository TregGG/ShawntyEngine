const crypto = require('crypto');
const db = require('../db');
const { verifyToken, getSessionTokenFromHeader } = require('../middleware/auth');
const { getProjectAccess, hasMinRole } = require('../lib/access');
const { isSafeName, unwrapScene } = require('../lib/validate');
const serverManager = require('../services/serverManager');

function sameToken(a, b) {
    const ha = crypto.createHash('sha256').update(String(a)).digest();
    const hb = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(ha, hb);
}

const COLLAB_COLORS = ['#7BD0FF', '#69D8D4', '#FFB3AD', '#FDE047', '#C4B5FD', '#FB923C'];
const LOCK_TTL_MS = 6000;

function colorForUser(userId) {
    return COLLAB_COLORS[Math.abs(Number(userId) || 0) % COLLAB_COLORS.length];
}

function handleFromEmail(email) {
    const s = String(email || '');
    const at = s.indexOf('@');
    return at > 0 ? s.slice(0, at) : (s || 'Editor');
}

// Game output and collaboration events go to authenticated workspace members only
const editorsOf = (projectId) => `editors:${projectId}`;
const watchersOf = (projectId) => `watch:${projectId}`;

module.exports = function(io) {
    // projectId -> { peers: Map<socketId, Peer>, locks: Map<editorId, Lock> }
    const rooms = new Map();

    const getRoom = (projectId) => {
        let r = rooms.get(projectId);
        if (!r) {
            r = { peers: new Map(), locks: new Map() };
            rooms.set(projectId, r);
        }
        return r;
    };

    const serializePeers = (room) => [...room.peers.values()].map((p) => ({
        socketId: p.socketId,
        userId: p.userId,
        email: p.email,
        name: p.name,
        color: p.color,
        role: p.role,
        sceneName: p.sceneName,
        selectedIds: p.selectedIds,
        activeScript: p.activeScript,
    }));

    const serializeLocks = (room) => {
        const now = Date.now();
        const out = {};
        for (const [eid, lock] of room.locks.entries()) {
            if (lock.expiresAt <= now) {
                room.locks.delete(eid);
            } else {
                out[eid] = {
                    editorId: eid,
                    socketId: lock.socketId,
                    userId: lock.userId,
                    name: lock.name,
                    color: lock.color,
                    sceneName: lock.sceneName,
                };
            }
        }
        return out;
    };

    const broadcastPeers = (projectId) => {
        const room = rooms.get(projectId);
        if (!room) return;
        io.to(editorsOf(projectId)).emit('collab_peers', serializePeers(room));
    };

    const broadcastLocks = (projectId) => {
        const room = rooms.get(projectId);
        if (!room) return;
        io.to(editorsOf(projectId)).emit('collab_locks', serializeLocks(room));
    };

    // Sweep expired drag locks every 2 seconds (unref so test processes exit cleanly)
    const sweepTimer = setInterval(() => {
        const now = Date.now();
        for (const [projectId, room] of rooms.entries()) {
            let expired = false;
            for (const [eid, lock] of room.locks.entries()) {
                if (lock.expiresAt <= now) {
                    room.locks.delete(eid);
                    expired = true;
                }
            }
            if (expired) broadcastLocks(projectId);
        }
    }, 2000);
    if (typeof sweepTimer.unref === 'function') sweepTimer.unref();

    serverManager.events.on('log', (projectId, event) => io.to(editorsOf(projectId)).emit('game_log', event));
    serverManager.events.on('status', (projectId) =>
        io.to(editorsOf(projectId)).emit('game_status', serverManager.getStatus(projectId)));
    serverManager.events.on('clients', (projectId, clients) =>
        io.to(editorsOf(projectId)).emit('game_clients', clients));
    serverManager.events.on('snapshot', (projectId, snapshot) =>
        io.to(watchersOf(projectId)).emit('live_snapshot', snapshot));

    io.on('connection', (socket) => {
        // projectId -> { member: boolean, canEdit: boolean, role: string, userId: number|null, email: string, expires: seconds | null }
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
                    grant = { member: false, canEdit: false, role: 'client', userId: null, email: '', expires: null };
                } else {
                    try {
                        const user = verifyToken(resolvedToken);
                        const projAccess = getProjectAccess(projectId, user.id);
                        if (projAccess) {
                            grant = {
                                member: true,
                                canEdit: hasMinRole(projAccess.role, 'editor'),
                                role: projAccess.role,
                                userId: user.id,
                                email: user.email || '',
                                expires: user.exp,
                            };
                        }
                    } catch { /* invalid JWT */ }
                }
                if (!grant) return socket.emit('error', { message: 'Unauthorized' });

                access.set(projectId, grant);
                socket.join(projectId);

                let peersPayload;
                let locksPayload;
                if (grant.member) {
                    socket.join(editorsOf(projectId));
                    const room = getRoom(projectId);
                    room.peers.set(socket.id, {
                        socketId: socket.id,
                        userId: grant.userId,
                        email: grant.email,
                        name: handleFromEmail(grant.email),
                        color: colorForUser(grant.userId),
                        role: grant.role,
                        sceneName: 'main',
                        selectedIds: [],
                        activeScript: null,
                    });
                    peersPayload = serializePeers(room);
                    locksPayload = serializeLocks(room);
                    broadcastPeers(projectId);
                }

                // Only editors/owners auto-start the game server on open; viewers inspect current state
                const server = grant.canEdit ? serverManager.startServer(projectId) : serverManager.getServer(projectId);
                const status = grant.member ? serverManager.getStatus(projectId) : undefined;
                const clients = grant.member ? serverManager.getClients(projectId) : undefined;
                socket.emit('joined', {
                    projectId,
                    role: grant.role,
                    selfSocketId: socket.id,
                    server,
                    address: status ? status.address : undefined,
                    status,
                    clients,
                    peers: peersPayload,
                    locks: locksPayload,
                    message: `Successfully joined project ${projectId}`
                });
            } catch (err) {
                console.error('join_project failed:', err);
                socket.emit('error', { message: 'Server error' });
            }
        });

        socket.on('set_live_watch', ({ projectId, enabled } = {}) => {
            const grant = access.get(projectId);
            if (!grant || !grant.member) return;
            if (enabled) {
                socket.join(watchersOf(projectId));
                const snap = serverManager.getLastSnapshot(projectId);
                if (snap) socket.emit('live_snapshot', snap);
            } else {
                socket.leave(watchersOf(projectId));
            }
        });

        // High-frequency world cursor updates (ephemeral, no room-wide peer re-serialization)
        socket.on('collab_cursor', ({ projectId, sceneName, x, y } = {}) => {
            const grant = access.get(projectId);
            if (!grant || !grant.member) return;
            const room = rooms.get(projectId);
            const peer = room?.peers.get(socket.id);
            if (!peer) return;
            if (typeof sceneName === 'string') peer.sceneName = sceneName.slice(0, 64);
            socket.to(editorsOf(projectId)).emit('collab_cursor', {
                socketId: socket.id,
                name: peer.name,
                color: peer.color,
                sceneName: peer.sceneName,
                x: Number.isFinite(x) ? x : null,
                y: Number.isFinite(y) ? y : null,
            });
        });

        // Selection, active scene, or active script presence updates
        socket.on('collab_presence', ({ projectId, sceneName, selectedIds, activeScript } = {}) => {
            const grant = access.get(projectId);
            if (!grant || !grant.member) return;
            const room = rooms.get(projectId);
            const peer = room?.peers.get(socket.id);
            if (!peer) return;
            if (typeof sceneName === 'string' && sceneName) peer.sceneName = sceneName.slice(0, 64);
            if (Array.isArray(selectedIds)) {
                peer.selectedIds = selectedIds.filter((id) => typeof id === 'string').slice(0, 32);
            }
            if (activeScript === null || typeof activeScript === 'string') {
                peer.activeScript = activeScript ? activeScript.slice(0, 80) : null;
            }
            broadcastPeers(projectId);
        });

        // Active Drag Lock ("First Grab Wins")
        socket.on('lock_entity', ({ projectId, sceneName, editorId } = {}, ack) => {
            const reply = typeof ack === 'function' ? ack : () => {};
            const grant = access.get(projectId);
            if (!grant || !grant.canEdit || (grant.expires && grant.expires * 1000 < Date.now())) {
                return reply({ ok: false, error: 'Read-only access' });
            }
            if (typeof editorId !== 'string' || !editorId || editorId.length > 80) {
                return reply({ ok: false, error: 'Invalid entity' });
            }
            const room = getRoom(projectId);
            const peer = room.peers.get(socket.id);
            const now = Date.now();
            const existing = room.locks.get(editorId);
            if (existing && existing.expiresAt > now && existing.socketId !== socket.id) {
                return reply({
                    ok: false,
                    lockedBy: {
                        socketId: existing.socketId,
                        name: existing.name,
                        color: existing.color,
                    },
                });
            }
            room.locks.set(editorId, {
                editorId,
                socketId: socket.id,
                userId: grant.userId,
                name: peer?.name || handleFromEmail(grant.email),
                color: peer?.color || colorForUser(grant.userId),
                sceneName: typeof sceneName === 'string' ? sceneName.slice(0, 64) : 'main',
                expiresAt: now + LOCK_TTL_MS,
            });
            broadcastLocks(projectId);
            reply({ ok: true });
        });

        socket.on('unlock_entity', ({ projectId, editorId } = {}) => {
            const grant = access.get(projectId);
            if (!grant || !grant.member) return;
            const room = rooms.get(projectId);
            if (!room) return;
            let changed = false;
            if (typeof editorId === 'string' && editorId) {
                const lock = room.locks.get(editorId);
                if (lock && lock.socketId === socket.id) {
                    room.locks.delete(editorId);
                    changed = true;
                }
            } else {
                for (const [eid, lock] of room.locks.entries()) {
                    if (lock.socketId === socket.id) {
                        room.locks.delete(eid);
                        changed = true;
                    }
                }
            }
            if (changed) broadcastLocks(projectId);
        });

        // Granular real-time collaboration operations (transform preview, field patch, create, delete, script save)
        socket.on('collab_op', ({ projectId, sceneName, op } = {}, ack) => {
            const reply = typeof ack === 'function' ? ack : () => {};
            const grant = access.get(projectId);
            if (!grant || !grant.canEdit || (grant.expires && grant.expires * 1000 < Date.now())) {
                return reply({ ok: false, error: 'Unauthorized' });
            }
            if (!op || typeof op !== 'object' || typeof op.type !== 'string') {
                return reply({ ok: false, error: 'Invalid op' });
            }
            const room = getRoom(projectId);
            const peer = room.peers.get(socket.id);
            const now = Date.now();
            const targetId = typeof op.editorId === 'string'
                ? op.editorId
                : (typeof op.entity?.editorId === 'string' ? op.entity.editorId : null);

            if (targetId) {
                const lock = room.locks.get(targetId);
                if (lock && lock.expiresAt > now) {
                    if (lock.socketId !== socket.id && op.type === 'entity_transform') {
                        return reply({ ok: false, lockedBy: { name: lock.name, color: lock.color } });
                    }
                    if (lock.socketId === socket.id) {
                        lock.expiresAt = now + LOCK_TTL_MS;
                    }
                }
            }

            socket.to(editorsOf(projectId)).emit('collab_op', {
                sceneName: typeof sceneName === 'string' ? sceneName : 'main',
                op,
                from: {
                    socketId: socket.id,
                    name: peer?.name || handleFromEmail(grant.email),
                    color: peer?.color || colorForUser(grant.userId),
                },
            });
            reply({ ok: true });
        });

        socket.on('editor_update', (data, ack) => {
            const reply = typeof ack === 'function' ? ack : () => {};
            const { projectId, update } = data || {};
            const grant = access.get(projectId);
            if (!grant || !grant.canEdit || (grant.expires && grant.expires * 1000 < Date.now())) {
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

        socket.on('disconnect', () => {
            for (const projectId of access.keys()) {
                const room = rooms.get(projectId);
                if (!room) continue;
                const hadPeer = room.peers.delete(socket.id);
                let releasedLock = false;
                for (const [eid, lock] of room.locks.entries()) {
                    if (lock.socketId === socket.id) {
                        room.locks.delete(eid);
                        releasedLock = true;
                    }
                }
                if (hadPeer) broadcastPeers(projectId);
                if (releasedLock) broadcastLocks(projectId);
                if (room.peers.size === 0 && room.locks.size === 0) {
                    rooms.delete(projectId);
                }
            }
            access.clear();
        });
    });
};
