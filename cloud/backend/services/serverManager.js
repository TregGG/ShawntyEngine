const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const dgram = require('dgram');
const config = require('../config');
const { EventEmitter } = require('events');
const db = require('../db');
const { syncProjectToDisk } = require('./bundler');

// 'log' (projectId, { level, message }) and 'status' (projectId)
const events = new EventEmitter();
const EVENT_PREFIX = '@@shawnty ';
const MAX_LINES_PER_SECOND = 20;

// projectId -> { child, slot, port, reloadPort }
const active = new Map();
// projectId -> recent console log entries (preserved briefly across crashes/restarts for AI/editor inspection)
const MAX_LOG_BUFFER = 200;
const logBuffers = new Map();

function recordLog(projectId, entry) {
  let buf = logBuffers.get(projectId);
  if (!buf) {
    buf = [];
    logBuffers.set(projectId, buf);
  }
  buf.push({
    level: entry.level || 'log',
    message: String(entry.message || ''),
    timestamp: new Date().toISOString(),
  });
  if (buf.length > MAX_LOG_BUFFER) buf.splice(0, buf.length - MAX_LOG_BUFFER);
}

function getRecentLogs(projectId, limit = 80) {
  const buf = logBuffers.get(projectId) || [];
  const n = Math.max(1, Math.min(MAX_LOG_BUFFER, Number(limit) || 80));
  return buf.slice(-n);
}

function clearRecentLogs(projectId) {
  logBuffers.delete(projectId);
}
let available = null;
const useSystemd = config.gameLauncher === 'systemd';
const HELPER = ['-n', '/usr/local/sbin/shawnty-game'];

function isAvailable() {
  if (!config.gameServersEnabled) return false;
  if (available === null) {
    const hasEngine = fs.existsSync(config.engineBin);
    const probe = useSystemd
      ? spawnSync('sudo', ['-n', '-l', HELPER[1]], { stdio: 'ignore' })
      : spawnSync('bwrap', ['--ro-bind', '/', '/', '--unshare-pid', 'true'], { stdio: 'ignore' });
    const hasSandbox = !probe.error && probe.status === 0;
    if (!hasEngine) console.error(`Game servers disabled: engine not found at ${config.engineBin}`);
    if (!hasSandbox) console.error('Game servers disabled: the sandbox launcher is missing or not permitted');
    available = hasEngine && hasSandbox;
  }
  return available;
}

// Scripts are untrusted. They see the system libraries, the engine and their own
// project, all read-only, with no environment and bounded memory and file sizes.
// The network namespace is shared because the server has to accept players.
function sandboxCommand(projectDir, port, reloadPort) {
  const args = [
    '--as=2147483648', '--nofile=256', '--fsize=16777216', '--core=0', '--',
    'bwrap', '--die-with-parent', '--new-session', '--clearenv',
    '--unshare-user', '--unshare-pid', '--unshare-ipc', '--unshare-uts', '--unshare-cgroup-try',
    '--cap-drop', 'ALL',
    '--ro-bind', '/usr', '/usr'
  ];
  for (const dir of ['/bin', '/sbin', '/lib', '/lib64']) {
    if (!fs.existsSync(dir)) continue;
    if (fs.lstatSync(dir).isSymbolicLink()) args.push('--symlink', fs.readlinkSync(dir), dir);
    else args.push('--ro-bind', dir, dir);
  }
  args.push(
    '--ro-bind-try', '/etc/ld.so.cache', '/etc/ld.so.cache',
    '--proc', '/proc', '--dev', '/dev',
    '--size', '16777216', '--tmpfs', '/tmp',
    '--ro-bind', config.engineBin, '/engine/framework',
    '--ro-bind', projectDir, '/project',
    '--remount-ro', '/',
    '--chdir', '/tmp',
    '--setenv', 'PATH', '/usr/bin',
    '--setenv', 'HOME', '/tmp',
    '--setenv', 'PYTHONDONTWRITEBYTECODE', '1',
    '--setenv', 'PYTHONUNBUFFERED', '1',
    '/engine/framework', '--server', '--dev-events', '--project-dir', '/project',
    '--port', String(port), '--reload-port', String(reloadPort)
  );
  return ['prlimit', args];
}

function runtimeDirFor(projectId) {
  return path.join(config.runtimeDir, path.basename(projectId));
}

function freeSlot() {
  const used = new Set([...active.values()].map(s => s.slot));
  for (let i = 0; i < config.maxGameServers; i++) if (!used.has(i)) return i;
  return -1;
}

function getServer(projectId) {
  const entry = active.get(projectId);
  return entry ? { host: config.publicGameHost, port: entry.port } : null;
}

function getStatus(projectId) {
  const entry = active.get(projectId);
  if (!entry) {
    return {
      running: false,
      available: isAvailable(),
      host: config.publicGameHost,
      port: null,
      address: null,
      playerCount: 0,
    };
  }
  return {
    running: true,
    available: true,
    host: config.publicGameHost,
    port: entry.port,
    address: getJoinAddress(projectId),
    playerCount: entry.playerCount || 0,
  };
}

function getLastSnapshot(projectId) {
  return active.get(projectId)?.lastSnapshot || null;
}

function getClients(projectId) {
  return active.get(projectId)?.clients || [];
}

function sendControlCommand(projectId, cmdObj) {
  const entry = active.get(projectId);
  if (!entry) return false;
  const payload = JSON.stringify(cmdObj);
  const socket = dgram.createSocket('udp4');
  socket.on('error', err => { console.error('Control packet failed:', err.message); socket.close(); });
  socket.send(payload, entry.reloadPort, '127.0.0.1', () => socket.close());
  return true;
}

function syncServerJsonOnly(projectId) {
  const entry = active.get(projectId);
  if (!entry) return;
  try {
    const row = db.prepare('SELECT join_code FROM projects WHERE id = ?').get(projectId);
    if (!row) return;
    const bannedIps = db.prepare('SELECT ip FROM project_bans WHERE project_id = ?').all(projectId).map((r) => r.ip);
    const target = path.join(runtimeDirFor(projectId), 'server.json');
    const temp = `${target}.tmp`;
    fs.writeFileSync(temp, JSON.stringify({ joinCode: row.join_code, bannedIps }), 'utf8');
    fs.renameSync(temp, target);
  } catch (err) {
    console.error('Failed to sync server.json:', err.message);
  }
}

// What a player types. Contains the join code, so only for the project's owner.
function getJoinAddress(projectId) {
  const entry = active.get(projectId);
  if (!entry) return null;
  const row = db.prepare('SELECT join_code FROM projects WHERE id = ?').get(projectId);
  if (!row) return null;
  return `${config.publicGameHost}:${entry.port}/${row.join_code}`;
}

// Forwards script output and engine events to the project's editors. Output is written by
// untrusted scripts, so lines are capped in length and rate.
function watchOutput(projectId, stream, defaultLevel) {
  let pending = '', windowStart = 0, counts = {};
  // Separate budgets, so engine logs or a chatty script can't crowd out error reports
  const allow = (kind, limit) => (counts[kind] = (counts[kind] || 0) + 1) <= limit;
  stream.setEncoding('utf8');
  stream.on('data', chunk => {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop().slice(-65536);
    for (const raw of lines) {
      // Engine log lines start with a colored [HH:MM:SS]; they go to the server log only
      // eslint-disable-next-line no-control-regex
      const isEvent = raw.startsWith(EVENT_PREFIX);
      const maxLen = isEvent ? 65536 : 8192;
      const line = raw.replace(/\x1b\[[0-9;]*m/g, '').replace(/[\x00-\x08\x0b-\x1f]/g, '').slice(0, maxLen);
      if (!line.trim()) continue;
      const now = Date.now();
      if (now - windowStart > 1000) { windowStart = now; counts = {}; }
      if (/^\[\d\d:\d\d:\d\d\]\[/.test(line)) {
        if (allow('engine', 200)) process.stdout.write(`[game:${projectId}] ${line}\n`);
        continue;
      }
      if (line.startsWith(EVENT_PREFIX)) {
        let parsed;
        try { parsed = JSON.parse(line.slice(EVENT_PREFIX.length)); } catch { continue; }
        if (parsed && parsed.type === 'clients' && Array.isArray(parsed.clients)) {
          if (!allow('clients', 10)) continue;
          const entry = active.get(projectId);
          if (entry) {
            entry.clients = parsed.clients;
            const nextPlayers = parsed.clients.length;
            const prevPlayers = entry.playerCount || 0;
            entry.playerCount = nextPlayers;
            if (nextPlayers !== prevPlayers) events.emit('status', projectId);
          }
          events.emit('clients', projectId, parsed.clients);
          continue;
        }
        if (parsed && parsed.type === 'snapshot') {
          if (!allow('snapshot', 15)) continue;
          const entry = active.get(projectId);
          if (entry) {
            const nextPlayers = Number(parsed.players) || 0;
            const prevPlayers = entry.playerCount || 0;
            entry.playerCount = nextPlayers;
            entry.lastSnapshot = parsed;
            if (nextPlayers !== prevPlayers) events.emit('status', projectId);
          }
          events.emit('snapshot', projectId, parsed);
          continue;
        }
        if (!allow('event', MAX_LINES_PER_SECOND)) continue;
        const { level, message } = parsed || {};
        const logEntry = { level: ['info', 'error'].includes(level) ? level : 'log', message: String(message || '') };
        recordLog(projectId, logEntry);
        events.emit('log', projectId, logEntry);
        continue;
      }
      if (!allow('print', MAX_LINES_PER_SECOND)) continue;
      const logEntry = { level: defaultLevel, message: line };
      recordLog(projectId, logEntry);
      events.emit('log', projectId, logEntry);
    }
  });
}

function startServer(projectId) {
  if (!isAvailable()) return null;
  if (active.has(projectId)) return getServer(projectId);

  const slot = freeSlot();
  if (slot < 0) {
    console.warn(`No free game server slot for project ${projectId}`);
    return null;
  }

  const projectDir = runtimeDirFor(projectId);
  if (!syncProjectToDisk(projectId, projectDir)) return null;

  const entry = { slot, port: config.gamePortBase + slot, reloadPort: config.reloadPortBase + slot, playerCount: 0, clients: [], lastSnapshot: null };
  const [command, args] = useSystemd
    ? ['sudo', [...HELPER, 'start', String(slot), projectId]]
    : sandboxCommand(projectDir, entry.port, entry.reloadPort);
  const child = spawn(command, args, {
    cwd: '/',
    env: { PATH: process.env.PATH },
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: !useSystemd,
  });
  entry.child = child;
  active.set(projectId, entry);

  watchOutput(projectId, child.stdout, 'log');
  watchOutput(projectId, child.stderr, 'error');
  const forget = () => {
    if (active.get(projectId) !== entry) return;
    active.delete(projectId);
    events.emit('clients', projectId, []);
    events.emit('status', projectId);
  };
  child.on('error', err => { console.error(`Game server for ${projectId} failed to start:`, err.message); forget(); });
  child.on('exit', (code, signal) => { console.log(`Game server for ${projectId} exited (${signal || code})`); forget(); });

  events.emit('status', projectId);
  console.log(`Game server for ${projectId} started on port ${entry.port}`);
  return getServer(projectId);
}

function reloadServer(projectId) {
  const entry = active.get(projectId);
  if (!entry) return; // the next start syncs from the database anyway
  if (!syncProjectToDisk(projectId, runtimeDirFor(projectId))) return;

  const socket = dgram.createSocket('udp4');
  socket.on('error', err => { console.error('Reload packet failed:', err.message); socket.close(); });
  socket.send('reload', entry.reloadPort, '127.0.0.1', () => socket.close());
}

// The slot (and its ports) is released when the process has actually exited.
function stopServer(projectId) {
  const entry = active.get(projectId);
  if (!entry) return;
  // The systemd launcher runs as root, so it has to stop the unit for us
  if (useSystemd) {
    spawn('sudo', [...HELPER, 'stop', String(entry.slot)], { stdio: 'ignore' }).on('error', () => {});
  } else {
    try {
      // Kill the entire sandbox process group (prlimit + bwrap + framework) so no child can survive an instant stop/restart
      process.kill(-entry.child.pid, 'SIGKILL');
    } catch {
      try { entry.child.kill('SIGKILL'); } catch { /* already exited */ }
    }
  }
}

function restartServer(projectId) {
  if (!isAvailable()) return Promise.resolve(null);
  const existing = active.get(projectId);
  if (!existing) return Promise.resolve(startServer(projectId));
  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      resolve(startServer(projectId));
    };
    existing.child.once('exit', finish);
    stopServer(projectId);
    setTimeout(finish, 1500).unref();
  });
}

function stopAll() {
  for (const projectId of active.keys()) stopServer(projectId);
}

module.exports = {
  startServer,
  reloadServer,
  stopServer,
  restartServer,
  stopAll,
  getServer,
  getStatus,
  getClients,
  getLastSnapshot,
  getRecentLogs,
  clearRecentLogs,
  getJoinAddress,
  sendControlCommand,
  syncServerJsonOnly,
  events,
};
