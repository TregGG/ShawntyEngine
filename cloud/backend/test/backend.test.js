const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shawnty-test-'));
const base = 20000 + (process.pid % 20000);
Object.assign(process.env, {
  DATA_DIR: dataDir, JWT_SECRET: 'test-secret-test-secret-test-secret!', NODE_ENV: 'test',
  GAME_SERVERS_ENABLED: 'true', GAME_PORT_BASE: String(base), RELOAD_PORT_BASE: String(base + 100)
});

const config = require('../config');
const { server, io } = require('../server');
const db = require('../db');
const serverManager = require('../services/serverManager');
const AdmZip = require('adm-zip');
const { io: connect } = require('socket.io-client');

const canHost = fs.existsSync(config.engineBin) &&
  spawnSync('bwrap', ['--ro-bind', '/', '/', '--unshare-pid', 'true']).status === 0;
const magickBin = !spawnSync('magick', ['-version']).error
  ? 'magick'
  : (!spawnSync('convert', ['-version']).error ? 'convert' : null);
const hasMagick = Boolean(magickBin);

let url, alice, bob, project;
const sockets = [];

async function api(method, route, { token, body } = {}) {
  const isForm = body instanceof FormData;
  const res = await fetch(url + '/api' + route, {
    method,
    headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(body && !isForm && { 'Content-Type': 'application/json' }) },
    body: isForm ? body : body && JSON.stringify(body)
  });
  const buf = Buffer.from(await res.arrayBuffer());
  let json = null;
  try { json = JSON.parse(buf); } catch { /* binary */ }
  return { status: res.status, json, buf };
}

async function account(email) {
  const creds = { email, password: 'correct horse battery' };
  assert.equal((await api('POST', '/auth/register', { body: creds })).status, 200);
  return (await api('POST', '/auth/login', { body: creds })).json.token;
}

function join(token) {
  const socket = connect(url, { forceNew: true });
  sockets.push(socket);
  return new Promise(resolve => {
    socket.on('joined', info => resolve({ socket, info }));
    socket.on('error', error => resolve({ socket, error }));
    socket.on('connect', () => socket.emit('join_project', project.id, token));
  });
}
const update = (socket, u) => socket.timeout(3000).emitWithAck('editor_update', { projectId: project.id, update: u });
const scene = name => ({ entities: [{ editorId: 'e', name, components: { transform: { position: [0, 0], size: [1, 1], rotation: 0 } } }], relationships: [] });
const savedScene = async () => (await api('GET', `/projects/${project.id}/scene`, { token: alice })).json.scene;

// Captures stdout lines from the sandboxed game server
let gameLog = '';
serverManager.events.on('log', (id, e) => { gameLog += `${e.level}: ${e.message}\n`; });
const realWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (chunk, ...rest) => {
  if (String(chunk).startsWith('[game:')) { gameLog += chunk; return true; }
  return realWrite(chunk, ...rest);
};
async function waitForLog(text) {
  for (let i = 0; i < 100; i++) {
    if (gameLog.includes(text)) return;
    await new Promise(r => setTimeout(r, 100));
  }
  assert.fail(`"${text}" not logged:\n${gameLog}`);
}

before(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}`;
  alice = await account('alice@example.com');
  bob = await account('bob@example.com');
  project = (await api('POST', '/projects', { token: alice, body: { name: 'Demo' } })).json;
});

after(async () => {
  sockets.forEach(s => s.close());
  serverManager.stopAll();
  await new Promise(r => setTimeout(r, 300));
  io.disconnectSockets(true);
  server.closeAllConnections?.();
  await io.close();
  db.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('registration rejects weak and malformed input', async () => {
  for (const body of [{}, { email: 'a@b.co', password: 'short' }, { email: 'nope', password: 'long enough password' }, { email: {}, password: [] }]) {
    assert.equal((await api('POST', '/auth/register', { body })).status, 400);
  }
});

test('projects are private to their owner', async () => {
  assert.equal((await api('GET', '/projects')).status, 401);
  assert.equal((await api('GET', `/projects/${project.id}/scene`, { token: bob })).status, 404);
  assert.equal((await api('GET', `/projects/${project.id}/objects`, { token: bob })).status, 404);
});

test('asset names, types and contents are validated; duplicates conflict', async () => {
  const post = (type, body) => api('POST', `/projects/${project.id}/${type}`, { token: alice, body });
  assert.equal((await post('scripts', { name: '../../evil' })).status, 400);
  assert.equal((await post('weird', { name: 'x' })).status, 404);
  assert.equal((await post('spritesheets', { name: 'big', cols: 1e9, rows: 1e9 })).status, 400);
  assert.equal((await post('objects', { name: 'x', spritesheet: 'a\nb:c' })).status, 400);
  assert.equal((await post('spritesheets', { name: 'sheet' })).status, 200);
  assert.equal((await post('spritesheets', { name: 'sheet' })).status, 409);
  const put = await api('PUT', `/projects/${project.id}/spritesheets/sheet`, { token: alice, body: { cols: 2, rows: 1 } });
  assert.equal(put.status, 200);
});

test('upload file names never reach a shell', { skip: !hasMagick }, async () => {
  const src = path.join(dataDir, 'src.png');
  spawnSync(magickBin, ['-size', '8x8', 'xc:red', src]);
  const marker = path.join(dataDir, 'pwned');
  const form = new FormData();
  form.append('file', new Blob([fs.readFileSync(src)]), '$(touch pwned)`id`.png');
  const up = await api('POST', `/projects/${project.id}/assets/upload`, { token: alice, body: form });
  assert.equal(up.status, 200);
  assert.ok(!fs.existsSync(marker) && !fs.existsSync('pwned'));
  assert.match(up.json.name, /^[A-Za-z0-9_-]+$/);
  const image = await api('GET', `/projects/${project.id}/textures/${up.json.name}/image`, { token: alice });
  assert.equal(image.status, 200);
  const tga = fs.readFileSync(path.join(dataDir, 'uploads', project.id, 'textures', up.json.filename));
  assert.equal(tga[2], 2); // uncompressed
  assert.equal(tga[16], 32);

  const bad = new FormData();
  bad.append('file', new Blob(['push graphic-context']), 'x.mvg');
  assert.equal((await api('POST', `/projects/${project.id}/assets/upload`, { token: alice, body: bad })).status, 400);

  const frame = new FormData();
  frame.append('file', new Blob([fs.readFileSync(src)]), 'f.png');
  const append = await api('POST', `/projects/${project.id}/spritesheets/sheet/append`, { token: alice, body: frame });
  assert.deepEqual([append.status, append.json.w, append.json.frameIndex], [200, 8, 2]);
});

test('only the owner can save, and scenes are not re-wrapped', async () => {
  const stranger = connect(url, { forceNew: true });
  sockets.push(stranger);
  await new Promise(r => stranger.on('connect', r));
  assert.equal((await update(stranger, { action: 'save_scene', scene: scene('hacked') })).ok, false);

  assert.ok((await join(bob)).error);
  const game = await join(project.serverToken);
  assert.ok(game.info);
  assert.equal((await update(game.socket, { action: 'save_scene', scene: scene('hacked') })).ok, false);

  const owner = await join(alice);
  assert.equal((await update(owner.socket, { action: 'save_scene', scene: { scene: { scene: scene('mine') } } })).ok, true);
  assert.equal((await savedScene()).entities[0].name, 'mine');
  assert.equal((await update(owner.socket, { action: 'save_scene', scene: { nope: 1 } })).ok, false);
});

test('bundle contains the project but not its token', async () => {
  const info = await api('GET', `/projects/by-token/${project.serverToken}/info`);
  assert.equal(info.json.server_token, undefined);
  const { buf } = await api('GET', `/projects/by-token/${project.serverToken}/bundle`);
  const zip = new AdmZip(buf);
  assert.ok(zip.getEntry('scenes/main.scene'));
  assert.ok(zip.getEntry('spritesheets/sheet.ssheet'));
  for (const e of zip.getEntries()) assert.ok(!e.getData().includes(project.serverToken), e.entryName);
  assert.equal((await api('GET', '/projects/by-token/wrong/bundle')).status, 404);
});

test('game server runs the project sandboxed, hot-reloads and stops', { skip: !canHost }, async () => {
  serverManager.stopServer(project.id);
  await new Promise(r => setTimeout(r, 500));
  gameLog = '';

  const secret = path.join(dataDir, 'database.sqlite');
  db.prepare('INSERT INTO assets_text (project_id, type, name, content) VALUES (?,?,?,?)').run(project.id, 'scripts', 'probe.py',
    `import os\nclass Probe:\n    def OnStart(self, entity, input):\n        print("SEES_DB", os.path.exists(${JSON.stringify(secret)}), "HOME", os.path.exists(${JSON.stringify(os.homedir())}), "ENV", "JWT_SECRET" in os.environ, flush=True)\n        try:\n            open("/project/x", "w"); print("WROTE", flush=True)\n        except OSError:\n            print("READONLY", flush=True)\n    def OnUpdate(self, entity, dt, input):\n        pass\n`);
  const s = scene('probe');
  s.entities[0].components.script = { path: 'test_compiled/scripts/probe.py', class: 'Probe' };
  db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(JSON.stringify(s), project.id);

  const owner = await join(alice);
  assert.equal(owner.info.server.port, base);
  await waitForLog('SEES_DB False HOME False ENV False');
  await waitForLog('READONLY');
  await waitForLog('info: Game server ready');

  s.entities.push({ ...scene('second').entities[0], editorId: 'e2' });
  assert.equal((await update(owner.socket, { action: 'save_scene', scene: s })).ok, true);
  await waitForLog('info: Change applied');

  serverManager.stopServer(project.id);
  for (let i = 0; i < 50 && serverManager.getServer(project.id); i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(serverManager.getServer(project.id), null);
});

test('a new project is playable and scripts are visible to players', { skip: !canHost }, async () => {
  const fresh = (await api('POST', '/projects', { token: alice, body: { name: 'Fresh' } })).json;
  const socket = connect(url, { forceNew: true });
  sockets.push(socket);
  const info = await new Promise(resolve => {
    socket.on('joined', resolve);
    socket.on('connect', () => socket.emit('join_project', fresh.id, alice));
  });
  await new Promise(r => setTimeout(r, 1500));
  const address = info.address.replace(/^[^:]+/, '127.0.0.1');
  const run = seconds => new Promise(resolve => {
    const child = spawn(config.engineBin, ['--probe', address, '--seconds', String(seconds)], { env: { ...process.env, XDG_CACHE_HOME: path.join(dataDir, 'c' + Math.random()) } });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.on('exit', () => resolve(out));
  });
  const first = run(9);
  await new Promise(r => setTimeout(r, 2000));
  const [a, b] = await Promise.all([first, run(4)]);

  // The platform (second entity in the scene) moves back and forth for both players
  for (const out of [a, b]) {
    const xs = [...out.matchAll(/entity: id=2 x=(-?[\d.]+)/g)].map(m => Number(m[1]));
    assert.ok(xs.length > 2 && Math.max(...xs) - Math.min(...xs) > 1, out.slice(-1500));
    assert.ok(xs.every(x => Math.abs(x) < 4.5), `platform out of range: ${xs}`);
    assert.ok(!/entity: id=1 /.test(out), 'the floor never moves, so it is never sent');
  }
  // The first player is told about the second, joining and leaving. The second already knows the first.
  assert.match(a, /spawn: id=\d+ kind=player/);
  assert.match(b, /spawn: id=\d+ kind=player/);
  assert.match(a, /destroy: id=\d+/);
  serverManager.stopServer(fresh.id);
});

test('the Python API works on a real server', { skip: !canHost }, async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'Api' } })).json;
  const put = (type, name, content) => db.prepare('INSERT INTO assets_text (project_id, type, name, content) VALUES (?,?,?,?) ON CONFLICT(project_id, type, name) DO UPDATE SET content = excluded.content').run(p.id, type, name, content);
  put('scripts', 'apitest.py', fs.readFileSync(path.join(__dirname, 'apitest.py'), 'utf8'));
  put('scripts', 'player.py', fs.readFileSync(path.join(__dirname, 'playertest.py'), 'utf8'));
  put('prefabs', 'crate', JSON.stringify({ prefab: { name: 'Crate', category: 'Enemy', components: {
    transform: { size: [1, 1] }, sprite: { objectId: 'ground_2' }, collider: { autoBounds: true }, rigidbody: { bodyType: 'Dynamic', useGravity: true },
    script: { path: 'scripts/apitest.py', class: 'Crate', properties: { hp: 7 } } },
    children: [{ name: 'Lid', components: { transform: { localPosition: [0, 1] }, sprite: { objectId: 'ground_2' } } }] } }));
  const player = JSON.parse(db.prepare("SELECT content FROM assets_text WHERE project_id = ? AND name = 'player'").get(p.id).content);
  player.prefab.components.script = { path: 'scripts/player.py', class: 'Player' };
  player.prefab.components.controller = { type: 'platformer', speed: 6 };
  put('prefabs', 'player', JSON.stringify(player));
  const s = JSON.parse(db.prepare('SELECT scene_data FROM projects WHERE id = ?').get(p.id).scene_data);
  s.entities.push({ editorId: 't', name: 'Tester', components: { transform: { position: [0, 20] }, script: { path: 'scripts/apitest.py', class: 'Tester' } } });
  db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(JSON.stringify(s), p.id);

  gameLog = '';
  const info = serverManager.startServer(p.id);
  await waitForLog('info: Game server ready');
  const address = `127.0.0.1:${info.port}/${serverManager.getJoinAddress(p.id).split('/')[1]}`;
  let out = '';
  // E and the left mouse button, pressed and released over and over
  const child = spawn(config.engineBin, ['--probe', address, '--seconds', '9', '--keys', String(0x80 | 0x800000)], { env: { ...process.env, XDG_CACHE_HOME: path.join(dataDir, 'capi') } });
  child.stdout.on('data', d => { out += d; });
  await new Promise(r => child.on('exit', r));
  await waitForLog('log: LEFT ok');

  const lines = gameLog.split('\n').filter(l => /^(log|error): /.test(l));
  assert.ok(!lines.some(l => /FAIL|Traceback/.test(l)), lines.join('\n'));
  for (const want of ['BASICS ok', 'TIMERS ok', 'COLLISION ok', 'TRIGGER ok', 'DESTROYED ok', 'JOINED ok', 'INPUT ok', 'AIM ok', 'LOOP ok']) {
    assert.ok(lines.includes(`log: ${want}`), `${want} missing:\n${lines.join('\n')}`);
  }
  // An endless loop was interrupted and reported
  assert.ok(lines.some(l => /TimeoutError/.test(l)) || gameLog.includes('TimeoutError'), lines.join('\n'));
  // Players see what scripts create, change and destroy
  assert.match(out, /spawn: id=\d+ kind=entity name=Crate sprite=ground_2/);
  assert.match(out, /spawn: id=\d+ kind=entity name=Lid/);
  assert.match(out, /spawn: id=\d+ kind=entity name=Bullet/);
  assert.match(out, /destroy: id=\d+/);
  serverManager.stopServer(p.id);
});

test('a script that swallows the interruption stops its own server only', { skip: !canHost }, async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'Stuck' } })).json;
  db.prepare("UPDATE assets_text SET content = ? WHERE project_id = ? AND name = 'mover.py'").run(
    'class Mover:\n    def OnUpdate(self, entity, dt, input):\n        while True:\n            try:\n                x = 0\n                while True:\n                    x += 1\n            except BaseException:\n                pass\n', p.id);
  gameLog = '';
  serverManager.startServer(p.id);
  for (let i = 0; i < 150 && serverManager.getServer(p.id); i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(serverManager.getServer(p.id), null);
  assert.match(gameLog, /blocked the game for 10 seconds/);
});

test('players download the project, see changes live, and never get scripts', { skip: !canHost }, async () => {
  const cache = path.join(dataDir, 'cache');
  const setScript = src => db.prepare("UPDATE assets_text SET content = ? WHERE project_id = ? AND name = 'probe.py'").run(src, project.id);
  const good = 'class Probe:\n    def OnUpdate(self, entity, dt, input):\n        pass\n';
  setScript(good);
  const s = scene('v1');
  s.entities[0].components.script = { path: 'scripts/probe.py', class: 'Probe' };
  s.entities.push({ editorId: 'floor', name: 'Floor', components: {
    transform: { position: [0, -3], size: [500, 1], rotation: 0 }, collider: { autoBounds: true },
    rigidbody: { bodyType: 'Static' } } });
  db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(JSON.stringify(s), project.id);
  // Larger than one packet, one send window and one chunk; plus a list too long for one packet
  const big = require('crypto').randomBytes(3_000_000);
  fs.mkdirSync(path.join(dataDir, 'uploads', project.id, 'textures'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'uploads', project.id, 'textures', 'big.tga'), big);
  for (let i = 0; i < 150; i++) {
    db.prepare('INSERT INTO assets_text (project_id, type, name, content) VALUES (?,?,?,?)').run(project.id, 'objects', `object_${i}`, `spritesheet:s${i}\nanimations:s${i}\n`);
  }
  gameLog = '';

  const owner = await join(alice);
  const received = [];
  owner.socket.on('game_log', e => received.push(e));
  const game = await join(project.serverToken);
  assert.equal(game.info.address, undefined); // the code is for the owner
  await waitForLog('info: Game server ready');
  const address = owner.info.address.replace(/^[^:]+/, '127.0.0.1');
  assert.match(address, /^127\.0\.0\.1:\d+\/[A-Z2-9]{8}$/);

  const probe = (addr, seconds, dir) => {
    const child = spawn(config.engineBin, ['--probe', addr, '--seconds', String(seconds)], { env: { ...process.env, XDG_CACHE_HOME: dir } });
    const p = { out: '', done: new Promise(r => child.on('exit', r)) };
    child.stdout.on('data', d => { p.out += String(d).split('\n').filter(l => !l.includes('][')).join('\n'); });
    p.until = async (text, n = 1) => {
      for (let i = 0; i < 80; i++) {
        if (p.out.split(text).length > n) return;
        await new Promise(r => setTimeout(r, 100));
      }
      assert.fail(`"${text}" x${n} not in:\n${p.out}\n--- game\n${gameLog.slice(-1500)}`);
    };
    return p;
  };

  const wrong = probe(address.replace(/\/.*/, '/WRONG222'), 4, cache);
  await wrong.done;
  assert.match(wrong.out, /Wrong join code/);
  assert.doesNotMatch(wrong.out, /content:/);

  const player = probe(address, 20, cache);
  await player.until('welcome: scene=scenes/main.scene');
  const root = /root=(\S+)/.exec(player.out)[1];
  assert.ok(fs.existsSync(path.join(root, 'scenes/main.scene')));
  assert.ok(fs.readFileSync(path.join(root, 'textures/big.tga')).equals(big));
  assert.ok(!fs.existsSync(path.join(root, 'scripts')) && !fs.existsSync(path.join(root, 'server.json')) && !fs.existsSync(path.join(root, 'manifest.json')));
  await player.until('position: x=', 3); // moving right

  // A saved change reaches the connected player, who keeps playing
  s.entities[0].name = 'v2';
  assert.equal((await update(owner.socket, { action: 'save_scene', scene: s })).ok, true);
  await player.until('content:', 2);
  await player.until('welcome:', 2);
  const second = player.out.split('content:')[2];
  assert.match(second, /downloaded=1 /); // only the changed file
  assert.match(fs.readFileSync(path.join(/root=(\S+)/.exec(second)[1], 'scenes/main.scene'), 'utf8'), /v2/);
  const xs = [...player.out.matchAll(/x=(-?[\d.]+)/g)].map(m => Number(m[1]));
  for (let i = 1; i < xs.length; i++) assert.ok(xs[i] > xs[i - 1] - 1, `player was moved back: ${xs}`);

  // Saves in quick succession: the last one always arrives
  for (let i = 0; i < 10; i++) {
    s.entities[0].name = `burst${i}`;
    update(owner.socket, { action: 'save_scene', scene: s });
  }
  const latest = () => {
    const roots = [...player.out.matchAll(/root=(\S+)/g)];
    try { return fs.readFileSync(path.join(roots.at(-1)[1], 'scenes/main.scene'), 'utf8'); } catch { return ''; }
  };
  for (let i = 0; i < 50 && !latest().includes('burst9'); i++) await new Promise(r => setTimeout(r, 100));
  assert.match(latest(), /burst9/);
  const versions = player.out.split('content:').length;

  // A broken script is reported and the running version stays
  await api('PUT', `/projects/${project.id}/scripts/probe.py`, { token: alice, body: { content: 'class Probe(:\n' } });
  await waitForLog('error: Change not applied');
  await new Promise(r => setTimeout(r, 300)); // reaches the editor's socket
  assert.ok(received.some(e => e.level === 'error' && /probe\.py/.test(e.message) && /SyntaxError/.test(e.message)), JSON.stringify(received));
  await new Promise(r => setTimeout(r, 500));
  assert.equal(player.out.split('content:').length, versions);

  // Runtime errors are reported once, not every frame
  await api('PUT', `/projects/${project.id}/scripts/probe.py`, { token: alice, body: { content: good.replace('pass', 'boom()') } });
  await waitForLog("NameError: name 'boom' is not defined");
  await new Promise(r => setTimeout(r, 500));
  const nameErrors = received.filter(e => /NameError/.test(e.message));
  assert.equal(nameErrors.length, 1, JSON.stringify(nameErrors));

  const rotated = await api('POST', `/projects/${project.id}/join-code`, { token: alice });
  await new Promise(r => setTimeout(r, 500));
  const stale = probe(address, 4, cache);
  await stale.done;
  assert.match(stale.out, /Wrong join code/);
  const fresh = probe(address.replace(/\/.*/, '/' + rotated.json.joinCode), 3, cache);
  await fresh.until('welcome:');
  assert.match(fresh.out, /downloaded=0 /); // everything cached
  await player.done;
  assert.ok(!fs.existsSync(root)); // temporary copies are cleaned up
});

test('resetting a password revokes sessions; rotating a token revokes the old one', async () => {
  const admin = (...args) => spawnSync(process.execPath, [path.join(__dirname, '..', 'admin.js'), ...args], { env: process.env, encoding: 'utf8' });
  const reset = admin('reset-password', 'bob@example.com');
  assert.equal(reset.status, 0, reset.stderr);
  assert.equal((await api('GET', '/projects', { token: bob })).status, 403);
  const password = reset.stdout.trim().split('\t')[1];
  const login = await api('POST', '/auth/login', { body: { email: 'bob@example.com', password } });
  assert.equal((await api('GET', '/projects', { token: login.json.token })).status, 200);
  bob = login.json.token;

  assert.equal(admin('rotate-token', project.id).status, 0);
  assert.equal((await api('GET', `/projects/by-token/${project.serverToken}/info`)).status, 404);
  assert.notEqual(admin('reset-password', 'nobody@example.com').status, 0);
});

test('production refuses to start without a strong JWT_SECRET', () => {
  const run = spawnSync(process.execPath, ['-e', 'require("./config")'], {
    cwd: path.join(__dirname, '..'), env: { PATH: process.env.PATH, NODE_ENV: 'production', JWT_SECRET: 'short' }
  });
  assert.notEqual(run.status, 0);
  assert.match(String(run.stderr), /JWT_SECRET/);
});

test('workspace, multi-scene CRUD, settings, script metadata and asset deletion work', async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'EditorApi' } })).json;
  const ws = await api('GET', `/projects/${p.id}/workspace`, { token: alice });
  assert.equal(ws.status, 200);
  assert.deepEqual(ws.json.scenes, ['main']);
  assert.ok(ws.json.assets.prefabs.includes('player'));
  assert.ok(ws.json.assets.scripts.includes('player.py'));
  assert.ok(ws.json.assets.textures.includes('player_box'));

  // Script metadata parses class name, typed Prefab export, and properties
  const scr = await api('GET', `/projects/${p.id}/scripts/player.py`, { token: alice });
  assert.equal(scr.status, 200);
  assert.equal(scr.json.classes[0].name, 'Player');
  const prefabProp = scr.json.classes[0].properties.find(pr => pr.name === 'bullet_prefab');
  const speedProp = scr.json.classes[0].properties.find(pr => pr.name === 'bullet_speed');
  assert.equal(prefabProp?.type, 'prefab');
  assert.equal(prefabProp?.default, 'bullet');
  assert.equal(speedProp?.type, 'number');

  // Multi-scene CRUD
  const created = await api('POST', `/projects/${p.id}/scenes`, { token: alice, body: { name: 'level_2' } });
  assert.equal(created.status, 200);
  const scenes = await api('GET', `/projects/${p.id}/scenes`, { token: alice });
  assert.deepEqual(scenes.json, ['main', 'level_2']);

  // Project settings persist into bundle project.json and manifest.json
  const saved = await api('PUT', `/projects/${p.id}/settings`, { token: alice, body: { defaultPlayerPrefab: 'player', initialScene: 'level_2' } });
  assert.equal(saved.status, 200);
  const bundle = await api('GET', `/projects/by-token/${p.serverToken}/bundle`);
  const zip = new AdmZip(bundle.buf);
  assert.equal(JSON.parse(zip.readAsText('manifest.json')).initialScene, 'scenes/level_2.scene');
  assert.equal(JSON.parse(zip.readAsText('project.json')).defaultPlayerPrefab, 'player');
  assert.ok(zip.getEntry('scenes/level_2.scene'));

  // Delete extra scene & asset
  assert.equal((await api('DELETE', `/projects/${p.id}/scenes/main`, { token: alice })).status, 400);
  assert.equal((await api('DELETE', `/projects/${p.id}/scenes/level_2`, { token: alice })).status, 200);
  assert.equal((await api('DELETE', `/projects/${p.id}/scripts/mover.py`, { token: alice })).status, 200);
  assert.equal((await api('GET', `/projects/${p.id}/scripts/mover.py`, { token: alice })).status, 404);
});

test('multiple scripts per entity and modular car controller run on a real server', { skip: !canHost }, async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'MultiScriptCar' } })).json;
  const put = (type, name, content) => db.prepare('INSERT INTO assets_text (project_id, type, name, content) VALUES (?,?,?,?) ON CONFLICT(project_id, type, name) DO UPDATE SET content = excluded.content').run(p.id, type, name, content);
  put('scripts', 'alpha.py', 'class Alpha:\n    tag = "A"\n    def OnStart(self, entity, input):\n        print("ALPHA", self.tag, flush=True)\n');
  put('scripts', 'beta.py', 'class Beta:\n    def OnStart(self, entity, input):\n        a = entity.get_script("Alpha")\n        c = entity.get_controller()\n        ok = (a is not None and a.tag == "custom" and len(entity.get_scripts()) == 2 and c is not None and c.type == "car" and abs(c.acceleration - 20.0) < 0.01 and abs(c.grip - 4.5) < 0.01 and abs(c.damping - 6.0) < 0.01 and abs(c.brake_force - 1.8) < 0.01 and abs(c.reverse_factor - 0.6) < 0.01 and abs(c.min_steer_speed - 0.8) < 0.01)\n        print("MULTI_CAR_OK" if ok else "MULTI_CAR_FAIL", flush=True)\n');
  const player = JSON.parse(db.prepare("SELECT content FROM assets_text WHERE project_id = ? AND name = 'player'").get(p.id).content);
  delete player.prefab.components.script;
  player.prefab.components.scripts = [
    { path: 'scripts/alpha.py', class: 'Alpha', properties: { tag: 'custom' } },
    { path: 'scripts/beta.py', class: 'Beta', properties: {} },
  ];
  player.prefab.components.controller = { type: 'car', speed: 12, acceleration: 20, damping: 6, turnSpeed: 3.5, grip: 4.5, brakeForce: 1.8, reverseFactor: 0.6, minSteerSpeed: 0.8 };
  put('prefabs', 'player', JSON.stringify(player));

  gameLog = '';
  const info = serverManager.startServer(p.id);
  await waitForLog('info: Game server ready');
  const address = `127.0.0.1:${info.port}/${serverManager.getJoinAddress(p.id).split('/')[1]}`;
  const child = spawn(config.engineBin, ['--probe', address, '--seconds', '2'], { env: { ...process.env, XDG_CACHE_HOME: path.join(dataDir, 'cmulti') } });
  await new Promise(r => child.on('exit', r));
  serverManager.stopServer(p.id);
  assert.match(gameLog, /log: ALPHA custom/);
  assert.match(gameLog, /log: MULTI_CAR_OK/);
});

test('genre starter templates, project rename, and project delete work cleanly', async () => {
  // Platformer template
  const platRes = await api('POST', '/projects', { token: alice, body: { name: 'Skybound', template: 'platformer' } });
  assert.equal(platRes.status, 200);
  const platWs = await api('GET', `/projects/${platRes.json.id}/workspace`, { token: alice });
  assert.ok(platWs.json.assets.textures.includes('hero_runner'));
  assert.ok(platWs.json.assets.textures.includes('gold_coin'));
  assert.ok(platWs.json.assets.scripts.includes('coin.py'));
  assert.ok(platWs.json.settings.keybinds.length >= 3);

  // Car template
  const carRes = await api('POST', '/projects', { token: alice, body: { name: 'Racer', template: 'car' } });
  assert.equal(carRes.status, 200);
  const carWs = await api('GET', `/projects/${carRes.json.id}/workspace`, { token: alice });
  assert.equal(carWs.status, 200);
  assert.ok(carWs.json.assets.scripts.includes('nitro.py'));
  assert.ok(carWs.json.assets.scripts.includes('lap_counter.py'));
  assert.ok(carWs.json.assets.textures.includes('race_car'));
  const carPlayer = JSON.parse((await api('GET', `/projects/${carRes.json.id}/prefabs/player`, { token: alice })).json.content);
  assert.equal(carPlayer.prefab.components.controller.type, 'car');

  // Top-down template
  const tdRes = await api('POST', '/projects', { token: alice, body: { name: 'Arena', template: 'topdown' } });
  assert.equal(tdRes.status, 200);
  const tdWs = await api('GET', `/projects/${tdRes.json.id}/workspace`, { token: alice });
  assert.ok(tdWs.json.assets.scripts.includes('drone_patrol.py'));
  assert.ok(tdWs.json.assets.textures.includes('cyber_trooper'));
  const tdPlayer = JSON.parse((await api('GET', `/projects/${tdRes.json.id}/prefabs/player`, { token: alice })).json.content);
  assert.equal(tdPlayer.prefab.components.controller.type, 'topdown');

  // Space dogfight template
  const spaceRes = await api('POST', '/projects', { token: alice, body: { name: 'Dogfight', template: 'space' } });
  assert.equal(spaceRes.status, 200);
  const spaceWs = await api('GET', `/projects/${spaceRes.json.id}/workspace`, { token: alice });
  assert.ok(spaceWs.json.assets.scripts.includes('starfighter.py'));
  assert.ok(spaceWs.json.assets.scripts.includes('asteroid_drift.py'));
  assert.ok(spaceWs.json.assets.textures.includes('starfighter'));
  const spacePlayer = JSON.parse((await api('GET', `/projects/${spaceRes.json.id}/prefabs/player`, { token: alice })).json.content);
  assert.equal(spacePlayer.prefab.components.controller.type, 'spaceship');

  // Verify every rich genre template boots cleanly on a real sandboxed game server with zero script errors
  if (canHost) {
    for (const projId of [platRes.json.id, carRes.json.id, tdRes.json.id, spaceRes.json.id]) {
      gameLog = '';
      const st = await api('POST', `/projects/${projId}/server/start`, { token: alice });
      assert.equal(st.status, 200);
      await waitForLog('info: Game server ready');
      assert.ok(!gameLog.includes('Traceback'), `Python error booting ${projId}:\n${gameLog}`);
      assert.ok(!gameLog.includes('Failed to load TGA'), `TGA load error booting ${projId}:\n${gameLog}`);
      await api('POST', `/projects/${projId}/server/stop`, { token: alice });
    }
  }

  // Blank template
  const blankRes = await api('POST', '/projects', { token: alice, body: { name: 'Blank', template: 'blank' } });
  assert.equal(blankRes.status, 200);
  const blankWs = await api('GET', `/projects/${blankRes.json.id}/workspace`, { token: alice });
  assert.equal(blankWs.json.mainScene.entities.length, 0);

  // Rename (owner only, non-empty)
  assert.equal((await api('PATCH', `/projects/${blankRes.json.id}`, { token: bob, body: { name: 'Stolen' } })).status, 404);
  assert.equal((await api('PATCH', `/projects/${blankRes.json.id}`, { token: alice, body: { name: '   ' } })).status, 400);
  const renamed = await api('PATCH', `/projects/${blankRes.json.id}`, { token: alice, body: { name: 'Renamed Game' } });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.json.name, 'Renamed Game');

  // Delete (owner only, cleans up project)
  assert.equal((await api('DELETE', `/projects/${blankRes.json.id}`, { token: bob })).status, 404);
  assert.equal((await api('DELETE', `/projects/${blankRes.json.id}`, { token: alice })).status, 200);
  assert.equal((await api('GET', `/projects/${blankRes.json.id}/workspace`, { token: alice })).status, 404);
});

test('rich Python metadata exports, AST syntax check, and physics project settings work', async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'MetaCheck' } })).json;

  // Save rich script using Vec2, @export_range, @export_color, @header
  const src = [
    'import shawnty',
    'from shawnty import Vec2',
    'class Boss:',
    '    # @header("Combat")',
    '    # @export_range(10, 500, 5) health',
    '    health = 100',
    '    # @export_color tint',
    '    tint = "#ff4422"',
    '    offset: shawnty.Vec2 = Vec2(1.5, -2.0)',
  ].join('\n');
  assert.equal((await api('POST', `/projects/${p.id}/scripts`, { token: alice, body: { name: 'boss.py', content: src } })).status, 200);
  const meta = (await api('GET', `/projects/${p.id}/scripts/boss.py`, { token: alice })).json;
  const props = meta.classes[0].properties;
  const hp = props.find(x => x.name === 'health');
  const tint = props.find(x => x.name === 'tint');
  const off = props.find(x => x.name === 'offset');
  assert.equal(hp.type, 'range');
  assert.equal(hp.header, 'Combat');
  assert.equal(hp.min, 10);
  assert.equal(hp.max, 500);
  assert.equal(hp.default, 100);
  assert.equal(tint.type, 'color');
  assert.equal(tint.default, '#ff4422');
  assert.equal(off.type, 'vec2');
  assert.deepEqual(off.default, [1.5, -2.0]);

  // AST syntax check catches typos and accepts valid code
  const okCheck = await api('POST', `/projects/${p.id}/scripts/check`, { token: alice, body: { content: src } });
  assert.equal(okCheck.status, 200);
  assert.equal(okCheck.json.ok, true);
  const badCheck = await api('POST', `/projects/${p.id}/scripts/check`, { token: alice, body: { content: 'class Broken:\n    def f(self)\n        pass\n' } });
  assert.equal(badCheck.status, 200);
  assert.equal(badCheck.json.ok, false);
  assert.equal(badCheck.json.line, 2);

  // Physics layers + player collision rules persist into project.json
  const saved = await api('PUT', `/projects/${p.id}/settings`, {
    token: alice,
    body: { physicsLayers: ['Default', 'Ground', 'Hazards'], preventPlayerPushing: false, playersTransparent: true },
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.physicsLayers, ['Default', 'Ground', 'Hazards']);
  assert.equal(saved.json.preventPlayerPushing, false);
  assert.equal(saved.json.playersTransparent, true);
  const bundle = await api('GET', `/projects/by-token/${p.serverToken}/bundle`);
  const pj = JSON.parse(new AdmZip(bundle.buf).readAsText('project.json'));
  assert.equal(pj.preventPlayerPushing, false);
  assert.equal(pj.playersTransparent, true);
});

test('Raycast component, Python shawnty.Raycast references, and Physics Layer filtering work end-to-end', async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'RaycastCheck' } })).json;

  const scriptSrc = [
    'import shawnty',
    '',
    'class SensorBot:',
    '    down_ray: shawnty.Raycast = "down_ray"',
    '    # @export_raycast missed_ray',
    '    missed_ray = "blocked_ray"',
    '    reported = False',
    '',
    '    def OnUpdate(self, entity, dt, input):',
    '        if self.reported:',
    '            return',
    '        self.reported = True',
    '        hit_ok = bool(self.down_ray and self.down_ray.is_colliding())',
    '        col_name = self.down_ray.get_collider().get_name() if hit_ok else "NONE"',
    '        by_name = entity.get_raycast("down_ray")',
    '        dist_ok = bool(by_name and by_name.get_distance() > 0.5)',
    '        missed = entity.get_raycast(self.missed_ray)',
    '        layer_filtered_ok = bool(missed and not missed.is_colliding())',
    '        print(f"RAYTEST hit={hit_ok} col={col_name} dist={dist_ok} filtered={layer_filtered_ok}")',
  ].join('\n');

  assert.equal((await api('POST', `/projects/${p.id}/scripts`, { token: alice, body: { name: 'sensor.py', content: scriptSrc } })).status, 200);
  const meta = (await api('GET', `/projects/${p.id}/scripts/sensor.py`, { token: alice })).json;
  const props = meta.classes[0].properties;
  assert.equal(props.find(x => x.name === 'down_ray')?.type, 'raycast');
  assert.equal(props.find(x => x.name === 'down_ray')?.default, 'down_ray');
  assert.equal(props.find(x => x.name === 'missed_ray')?.type, 'raycast');

  if (!canHost) return;

  const s = {
    name: 'raycast_scene',
    camera: { position: [0, 0], scale: 1 },
    entities: [
      {
        editorId: 'floor_1',
        name: 'GroundFloor',
        category: 'Ground',
        components: {
          transform: { position: [0, -2], size: [10, 1], rotation: 0 },
          collider: { autoBounds: true, isTrigger: false, layer: 1, layerMask: 0xFFFFFFFF },
          rigidbody: { bodyType: 'Static' },
        },
      },
      {
        editorId: 'bot_1',
        name: 'Bot',
        category: 'Enemy',
        components: {
          transform: { position: [0, 0], size: [1, 1], rotation: 0 },
          raycasts: [
            { name: 'down_ray', enabled: true, offset: [0, 0], direction: [0, -1], length: 5, rotateWithEntity: true, hitTriggers: false, layerMask: 1 << 1 },
            { name: 'blocked_ray', enabled: true, offset: [0, 0], direction: [0, -1], length: 5, rotateWithEntity: true, hitTriggers: false, layerMask: 1 << 3 },
          ],
          scripts: [
            { path: 'scripts/sensor.py', class: 'SensorBot', enabled: true, properties: { down_ray: 'down_ray', missed_ray: 'blocked_ray' } },
          ],
        },
      },
    ],
    relationships: [],
    ui: [],
  };
  assert.equal((await api('PUT', `/projects/${p.id}/scenes/main`, { token: alice, body: { scene: s } })).status, 200);

  gameLog = '';
  serverManager.startServer(p.id);
  try {
    await waitForLog('RAYTEST hit=True col=GroundFloor dist=True filtered=True');
  } finally {
    serverManager.stopServer(p.id);
  }
});

test('Phase C: asset/scene rename & duplicate, reference scanning, .spack backup, and server controls', async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'PhaseC' } })).json;

  // Create prefab & script, place linked prefab instance in main scene
  const pf = { version: 1, prefab: { name: 'Turret', category: 'Enemy', components: { transform: { position: [0, 0], size: [1, 1], rotation: 0 } } } };
  assert.equal((await api('POST', `/projects/${p.id}/prefabs`, { token: alice, body: { name: 'turret', content: JSON.stringify(pf) } })).status, 200);
  assert.equal((await api('POST', `/projects/${p.id}/scripts`, { token: alice, body: { name: 'ai.py', content: 'class AI:\n    pass\n' } })).status, 200);

  const mainScene = {
    name: 'main',
    camera: { position: [0, 0], scale: 1 },
    entities: [
      {
        editorId: 't1',
        name: 'Turret 1',
        category: 'Enemy',
        prefabRef: 'turret',
        components: {
          transform: { position: [2, 1], size: [1, 1], rotation: 0 },
          scripts: [{ path: 'scripts/ai.py', class: 'AI', properties: { spawn_pf: 'turret' } }],
        },
      },
    ],
    relationships: [],
    ui: [],
  };
  assert.equal((await api('PUT', `/projects/${p.id}/scenes/main`, { token: alice, body: { scene: mainScene } })).status, 200);

  // Find References finds the linked prefab & script usage
  const pfRefs = await api('GET', `/projects/${p.id}/prefabs/turret/references`, { token: alice });
  assert.equal(pfRefs.status, 200);
  assert.equal(pfRefs.json.count, 1);
  assert.equal(pfRefs.json.references[0].entityName, 'Turret 1');

  const scRefs = await api('GET', `/projects/${p.id}/scripts/ai.py/references`, { token: alice });
  assert.equal(scRefs.status, 200);
  assert.equal(scRefs.json.count, 1);

  // Rename prefab & script automatically rewrites scene references!
  const pfRen = await api('POST', `/projects/${p.id}/prefabs/turret/rename`, { token: alice, body: { newName: 'cannon' } });
  assert.equal(pfRen.status, 200);
  assert.equal(pfRen.json.name, 'cannon');
  assert.ok(pfRen.json.updatedRefs >= 1);

  const scRen = await api('POST', `/projects/${p.id}/scripts/ai.py/rename`, { token: alice, body: { newName: 'turret_ai' } });
  assert.equal(scRen.status, 200);
  assert.equal(scRen.json.name, 'turret_ai.py');
  assert.equal(scRen.json.updatedRefs, 1);

  const reloadedMain = (await api('GET', `/projects/${p.id}/scenes/main`, { token: alice })).json.scene;
  assert.equal(reloadedMain.entities[0].prefabRef, 'cannon');
  assert.equal(reloadedMain.entities[0].components.scripts[0].path, 'scripts/turret_ai.py');
  assert.equal(reloadedMain.entities[0].components.scripts[0].properties.spawn_pf, 'cannon');

  // Duplicate prefab & duplicate + rename scene
  const pfDup = await api('POST', `/projects/${p.id}/prefabs/cannon/duplicate`, { token: alice, body: {} });
  assert.equal(pfDup.status, 200);
  assert.equal(pfDup.json.name, 'cannon_copy');

  const scDup = await api('POST', `/projects/${p.id}/scenes/main/duplicate`, { token: alice, body: {} });
  assert.equal(scDup.status, 200);
  assert.equal(scDup.json.name, 'main_copy');

  const scRename = await api('POST', `/projects/${p.id}/scenes/main_copy/rename`, { token: alice, body: { newName: 'level_2' } });
  assert.equal(scRename.status, 200);
  assert.equal(scRename.json.name, 'level_2');

  // Authenticated .spack backup download (owner only)
  assert.equal((await api('GET', `/projects/${p.id}/backup`, { token: bob })).status, 404);
  const backup = await api('GET', `/projects/${p.id}/backup`, { token: alice });
  assert.equal(backup.status, 200);
  const zipEntries = new AdmZip(backup.buf).getEntries().map(e => e.entryName);
  assert.ok(zipEntries.includes('scenes/main.scene'));
  assert.ok(zipEntries.includes('scenes/level_2.scene'));
  assert.ok(zipEntries.includes('prefabs/cannon.prefab'));
  assert.ok(zipEntries.includes('scripts/turret_ai.py'));

  // Server status & start/stop/restart controls
  if (canHost) {
    const stStart = await api('POST', `/projects/${p.id}/server/start`, { token: alice });
    assert.equal(stStart.status, 200);
    assert.equal(stStart.json.server.running, true);
    const stRestart = await api('POST', `/projects/${p.id}/server/restart`, { token: alice });
    assert.equal(stRestart.status, 200);
    assert.equal(stRestart.json.server.running, true);
    const stStop = await api('POST', `/projects/${p.id}/server/stop`, { token: alice });
    assert.equal(stStop.status, 200);
  }
});

test('Phase 3: game keybinds sync into project.json and client kick/ban/unban moderation works', async () => {
  const p = (await api('POST', '/projects', { token: alice, body: { name: 'ModerationRoom' } })).json;

  // Custom keybinds persist and bundle into project.json
  const kbRes = await api('PUT', `/projects/${p.id}/settings`, {
    token: alice,
    body: {
      keybinds: [
        { key: 'Shift', action: 'Nitro Boost' },
        { key: 'Left Click', action: 'Fire Laser' },
      ],
    },
  });
  assert.equal(kbRes.status, 200);
  assert.equal(kbRes.json.keybinds.length, 2);
  const bundle = await api('GET', `/projects/by-token/${p.serverToken}/bundle`);
  const pj = JSON.parse(new AdmZip(bundle.buf).readAsText('project.json'));
  assert.deepEqual(pj.keybinds, [
    { key: 'Shift', action: 'Nitro Boost' },
    { key: 'Left Click', action: 'Fire Laser' },
  ]);

  // Owner-only access for roster & bans
  assert.equal((await api('GET', `/projects/${p.id}/server/clients`, { token: bob })).status, 404);
  const initRoster = await api('GET', `/projects/${p.id}/server/clients`, { token: alice });
  assert.equal(initRoster.status, 200);
  assert.deepEqual(initRoster.json.clients, []);
  assert.deepEqual(initRoster.json.bans, []);

  // Ban an IP, verify persistence, then unban
  const banRes = await api('POST', `/projects/${p.id}/server/ban`, {
    token: alice,
    body: { ip: '198.51.100.42', playerName: 'Griefer', reason: 'Spamming' },
  });
  assert.equal(banRes.status, 200);
  assert.equal(banRes.json.bans.length, 1);
  assert.equal(banRes.json.bans[0].ip, '198.51.100.42');
  assert.equal(banRes.json.bans[0].player_name, 'Griefer');

  const banId = banRes.json.bans[0].id;
  assert.equal((await api('DELETE', `/projects/${p.id}/server/bans/${banId}`, { token: bob })).status, 404);
  const unbanRes = await api('DELETE', `/projects/${p.id}/server/bans/${banId}`, { token: alice });
  assert.equal(unbanRes.status, 200);
  assert.deepEqual(unbanRes.json.bans, []);

  if (canHost) {
    const st = await api('POST', `/projects/${p.id}/server/start`, { token: alice });
    assert.equal(st.status, 200);
    // Kick command reaches running server cleanly
    const kickRes = await api('POST', `/projects/${p.id}/server/kick`, { token: alice, body: { peerId: 999 } });
    assert.equal(kickRes.status, 200);
    await api('POST', `/projects/${p.id}/server/stop`, { token: alice });
  }
});

test('Phase 4: collaborators, invite approval, ordered project list, RBAC, script baseHash conflict, and drag locks', async () => {
  const carol = await account('carol@example.com');
  const carolOwn = (await api('POST', '/projects', { token: carol, body: { name: 'CarolOwn' } })).json;
  const collabProj = (await api('POST', '/projects', { token: alice, body: { name: 'TeamArena' } })).json;

  // 1. Shareable invite link with requireApproval = true -> pending does NOT grant access or show in list
  const invRes = await api('POST', `/projects/${collabProj.id}/invites`, {
    token: alice,
    body: { role: 'viewer', requireApproval: true },
  });
  assert.equal(invRes.status, 200);
  const invToken = invRes.json.invite.token;

  const inspectRes = await api('GET', `/projects/invites/${invToken}`, { token: carol });
  assert.equal(inspectRes.status, 200);
  assert.equal(inspectRes.json.projectName, 'TeamArena');

  const reqRes = await api('POST', `/projects/invites/${invToken}/accept`, { token: carol });
  assert.equal(reqRes.status, 200);
  assert.equal(reqRes.json.status, 'pending');

  // Pending collaborator is hidden from GET /api/projects and blocked from /workspace
  const carolListPending = (await api('GET', '/projects', { token: carol })).json;
  assert.equal(carolListPending.length, 1);
  assert.equal(carolListPending[0].id, carolOwn.id);
  assert.equal((await api('GET', `/projects/${collabProj.id}/workspace`, { token: carol })).status, 404);

  // 2. Owner approves Carol as viewer -> Carol sees her own project FIRST, then TeamArena
  const listCollab = (await api('GET', `/projects/${collabProj.id}/collaborators`, { token: alice })).json;
  const pendingRow = listCollab.collaborators.find((c) => c.email === 'carol@example.com');
  assert.ok(pendingRow && pendingRow.status === 'pending');

  const approveRes = await api('PATCH', `/projects/${collabProj.id}/collaborators/${pendingRow.id}`, {
    token: alice,
    body: { status: 'active' },
  });
  assert.equal(approveRes.status, 200);

  const carolListActive = (await api('GET', '/projects', { token: carol })).json;
  assert.equal(carolListActive.length, 2);
  assert.equal(carolListActive[0].id, carolOwn.id);
  assert.equal(carolListActive[0].is_owner, true);
  assert.equal(carolListActive[1].id, collabProj.id);
  assert.equal(carolListActive[1].is_owner, false);
  assert.equal(carolListActive[1].role, 'viewer');

  // 3. Viewer RBAC: can read workspace & assets, cannot mutate scenes/assets/settings/delete
  const carolWs = await api('GET', `/projects/${collabProj.id}/workspace`, { token: carol });
  assert.equal(carolWs.status, 200);
  assert.equal(carolWs.json.role, 'viewer');
  assert.equal((await api('PUT', `/projects/${collabProj.id}/scenes/main`, {
    token: carol,
    body: { scene: scene('Blocked') },
  })).status, 404);
  assert.equal((await api('PUT', `/projects/${collabProj.id}/settings`, {
    token: carol,
    body: { defaultPlayerPrefab: 'player' },
  })).status, 404);
  assert.equal((await api('DELETE', `/projects/${collabProj.id}`, { token: carol })).status, 404);

  // 4. Direct invite by email makes Bob an active editor immediately; editor can save but cannot delete project
  const bobInv = await api('POST', `/projects/${collabProj.id}/collaborators`, {
    token: alice,
    body: { email: 'bob@example.com', role: 'editor' },
  });
  assert.equal(bobInv.status, 200);
  assert.equal(bobInv.json.collaborator.status, 'active');

  const bobSave = await api('PUT', `/projects/${collabProj.id}/scenes/main`, {
    token: bob,
    body: { scene: scene('BobEdited') },
  });
  assert.equal(bobSave.status, 200);
  assert.equal((await api('DELETE', `/projects/${collabProj.id}`, { token: bob })).status, 404);

  // 5. Optimistic concurrency (baseHash) on scripts: 409 Conflict unless force: true
  const sRead = await api('GET', `/projects/${collabProj.id}/scripts/mover.py`, { token: bob });
  assert.equal(sRead.status, 200);
  assert.ok(sRead.json.contentHash);

  const aliceEdit = await api('PUT', `/projects/${collabProj.id}/scripts/mover.py`, {
    token: alice,
    body: { content: `${sRead.json.content}\n# alice edit\n`, baseHash: sRead.json.contentHash },
  });
  assert.equal(aliceEdit.status, 200);
  assert.notEqual(aliceEdit.json.contentHash, sRead.json.contentHash);

  const bobStale = await api('PUT', `/projects/${collabProj.id}/scripts/mover.py`, {
    token: bob,
    body: { content: `${sRead.json.content}\n# bob stale edit\n`, baseHash: sRead.json.contentHash },
  });
  assert.equal(bobStale.status, 409);
  assert.equal(bobStale.json.conflict, true);
  assert.equal(bobStale.json.currentHash, aliceEdit.json.contentHash);

  const bobForce = await api('PUT', `/projects/${collabProj.id}/scripts/mover.py`, {
    token: bob,
    body: { content: `${sRead.json.content}\n# bob forced edit\n`, force: true },
  });
  assert.equal(bobForce.status, 200);

  // 6. Socket.IO active drag-lock ("first grab wins") & live collab_op broadcast
  const joinProj = (tok) => {
    const s = connect(url, { forceNew: true });
    sockets.push(s);
    return new Promise((resolve) => {
      s.on('joined', (info) => resolve({ socket: s, info }));
      s.on('error', (error) => resolve({ socket: s, error }));
      s.on('connect', () => s.emit('join_project', collabProj.id, tok));
    });
  };
  const sAlice = await joinProj(alice);
  const sBob = await joinProj(bob);
  const sCarol = await joinProj(carol);
  assert.equal(sAlice.info.role, 'owner');
  assert.equal(sBob.info.role, 'editor');
  assert.equal(sCarol.info.role, 'viewer');

  const lockA = await sAlice.socket.timeout(3000).emitWithAck('lock_entity', {
    projectId: collabProj.id,
    sceneName: 'main',
    editorId: 'ent_box_1',
  });
  assert.equal(lockA.ok, true);

  const lockB = await sBob.socket.timeout(3000).emitWithAck('lock_entity', {
    projectId: collabProj.id,
    sceneName: 'main',
    editorId: 'ent_box_1',
  });
  assert.equal(lockB.ok, false);
  assert.equal(lockB.lockedBy.name, 'alice');

  // Viewer cannot lock entities
  const lockC = await sCarol.socket.timeout(3000).emitWithAck('lock_entity', {
    projectId: collabProj.id,
    sceneName: 'main',
    editorId: 'ent_box_2',
  });
  assert.equal(lockC.ok, false);

  // Release lock -> Bob can now grab it and broadcast a live collab_op to Alice
  sAlice.socket.emit('unlock_entity', { projectId: collabProj.id, editorId: 'ent_box_1' });
  await new Promise((r) => setTimeout(r, 80));
  const lockB2 = await sBob.socket.timeout(3000).emitWithAck('lock_entity', {
    projectId: collabProj.id,
    sceneName: 'main',
    editorId: 'ent_box_1',
  });
  assert.equal(lockB2.ok, true);

  const opReceived = new Promise((resolve) => sAlice.socket.once('collab_op', resolve));
  sBob.socket.emit('collab_op', {
    projectId: collabProj.id,
    sceneName: 'main',
    op: { type: 'scene_sync', sceneData: scene('LiveDragged') },
  });
  const msg = await opReceived;
  assert.equal(msg.op.type, 'scene_sync');
  assert.equal(msg.from.name, 'bob');

  sAlice.socket.close();
  sBob.socket.close();
  sCarol.socket.close();
  if (canHost) {
    await api('POST', `/projects/${collabProj.id}/server/stop`, { token: alice });
  }
});

test('Physics Effector templates and Python get_effector / add_effector API work end-to-end', async () => {
  // 1. Starter templates attach pure 0ms predicted effectors (no Python physics script needed!)
  const platRes = await api('POST', '/projects', {
    token: alice,
    body: { name: 'EffectorPlatformer', template: 'platformer' },
  });
  assert.equal(platRes.status, 200);
  const platProj = platRes.json;
  const platScene = (await api('GET', `/projects/${platProj.id}/scenes/main`, { token: alice })).json.scene;
  const bouncePad = platScene.entities.find((e) => e.name === 'Bounce Pad');
  assert.ok(bouncePad?.components?.effector, 'platformer Bounce Pad should have an effector component');
  assert.equal(bouncePad.components.effector.mode, 'bounce');
  assert.equal(bouncePad.components.effector.enabled, true);
  assert.equal(bouncePad.components.script, undefined, 'Bounce Pad should use pure Physics Effector, not Python script');

  const carRes = await api('POST', '/projects', {
    token: alice,
    body: { name: 'EffectorCar', template: 'car' },
  });
  assert.equal(carRes.status, 200);
  const carScene = (await api('GET', `/projects/${carRes.json.id}/scenes/main`, { token: alice })).json.scene;
  const boostStrip = carScene.entities.find((e) => e.name === 'Nitro Strip');
  assert.ok(boostStrip?.components?.effector, 'car Nitro Strip should have an effector component');
  assert.equal(boostStrip.components.effector.mode, 'impulse');
  assert.equal(boostStrip.components.script, undefined, 'Nitro Strip should use pure Physics Effector, not Python script');

  const spaceRes = await api('POST', '/projects', {
    token: alice,
    body: { name: 'EffectorSpace', template: 'space' },
  });
  assert.equal(spaceRes.status, 200);
  const spaceScene = (await api('GET', `/projects/${spaceRes.json.id}/scenes/main`, { token: alice })).json.scene;
  const gravWell = spaceScene.entities.find((e) => e.name === 'Gravity Well');
  assert.equal(gravWell?.components?.effector?.mode, 'radial');

  const tdRes = await api('POST', '/projects', {
    token: alice,
    body: { name: 'EffectorTopdown', template: 'topdown' },
  });
  assert.equal(tdRes.status, 200);
  const tdScene = (await api('GET', `/projects/${tdRes.json.id}/scenes/main`, { token: alice })).json.scene;
  const speedZone = tdScene.entities.find((e) => e.name === 'Speed Zone West');
  assert.equal(speedZone?.components?.effector?.mode, 'surface');

  // 2. Python runtime API: get_effector(), add_effector(), live mutation, and remove_effector()
  if (!canHost) return;
  const testScript = `import shawnty
from shawnty import Vec2

class EffectorTester:
    def OnStart(self, entity, input):
        pad = shawnty.find("Bounce Pad")
        assert pad is not None, "Bounce Pad missing"
        eff = pad.get_effector()
        assert eff is not None, "get_effector returned None"
        assert eff.mode == "bounce", f"unexpected mode {eff.mode}"
        assert eff.enabled is True
        eff.strength = 26.5
        eff.direction = Vec2(0.5, 1.0)
        eff.mode = "impulse"
        eff.enabled = False
        assert abs(eff.strength - 26.5) < 0.01
        assert eff.mode == "impulse"
        assert eff.enabled is False

        well = shawnty.create_entity("GravityWell", position=Vec2(2.0, 2.0), size=Vec2(3.0, 3.0), collider="trigger")
        we = well.add_effector(mode="radial", strength=-32.0, preserve_perpendicular=False)
        assert we.mode == "radial"
        assert abs(we.strength - (-32.0)) < 0.01
        assert we.preserve_perpendicular is False
        well.remove_effector()
        assert well.get_effector() is None
        print("EFFECTOR_API ok")
`;
  const saveSc = await api('POST', `/projects/${platProj.id}/scripts`, {
    token: alice,
    body: { name: 'eff_test.py', content: testScript },
  });
  assert.equal(saveSc.status, 200);

  platScene.entities.push({
    editorId: 'eff_tester',
    name: 'EffectorTester',
    category: 'Environment',
    components: {
      transform: { position: [0, 0], size: [1, 1], rotation: 0 },
      scripts: [{ path: 'scripts/eff_test.py', class: 'EffectorTester', enabled: true, properties: {} }],
    },
  });
  const saveScene = await api('PUT', `/projects/${platProj.id}/scenes/main`, {
    token: alice,
    body: { scene: platScene },
  });
  assert.equal(saveScene.status, 200);

  gameLog = '';
  serverManager.startServer(platProj.id);
  try {
    await waitForLog('EFFECTOR_API ok');
  } finally {
    serverManager.stopServer(platProj.id);
  }
});

test('Shareable .spack packages: selective export, inspect, cross-project import, new-project import, and security checks', async () => {
  const srcProj = (await api('POST', '/projects', { token: alice, body: { name: 'PkgSource', template: 'platformer' } })).json;
  const dstProj = (await api('POST', '/projects', { token: bob, body: { name: 'PkgTarget', template: 'blank' } })).json;

  // 1. Selective export of "player" prefab with auto-dependencies -> pulls in hero_runner object, sheet, anim, texture, and player.py!
  const expRes = await api('POST', `/projects/${srcProj.id}/packages/export`, {
    token: alice,
    body: { name: 'hero_kit', prefabs: ['player'], includeDependencies: true, includeSettings: false },
  });
  assert.equal(expRes.status, 200);
  const expEntries = new AdmZip(expRes.buf).getEntries().map((e) => e.entryName);
  assert.ok(expEntries.includes('package.json'));
  assert.ok(expEntries.includes('prefabs/player.prefab'));
  assert.ok(expEntries.includes('scripts/player.py'));
  assert.ok(expEntries.includes('objects/hero_runner.objasset'));
  assert.ok(expEntries.includes('spritesheets/hero_runner.ssheet'));
  assert.ok(expEntries.includes('animations/hero_runner.anim'));
  assert.ok(expEntries.includes('textures/hero_runner.tga'));
  assert.ok(!expEntries.includes('scenes/main.scene'), 'selective export should omit unselected scenes');

  // Helper to upload multipart .spack package
  const uploadPack = async (urlPath, token, buf, extraFields = {}) => {
    const fd = new FormData();
    fd.append('package', new Blob([buf], { type: 'application/zip' }), 'hero_kit.spack');
    for (const [k, v] of Object.entries(extraFields)) fd.append(k, v);
    const res = await fetch(`${url}/api${urlPath}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };

  // 2. Inspect against Bob's blank project (which already has a 'player' prefab, but not 'hero_runner' or 'player.py')
  const insp = await uploadPack(`/projects/${dstProj.id}/packages/inspect`, bob, expRes.buf);
  assert.equal(insp.status, 200);
  assert.equal(insp.json.packageName, 'hero_kit');
  assert.equal(insp.json.items.prefabs.find((p) => p.name === 'player')?.exists, true);
  assert.equal(insp.json.items.objects.find((o) => o.name === 'hero_runner')?.exists, false);
  assert.equal(insp.json.items.scripts.find((s) => s.name === 'player.py')?.exists, false);

  // 3. Import with overwrite=false -> skips existing 'player' prefab, imports hero_runner + player.py
  const impSkip = await uploadPack(`/projects/${dstProj.id}/packages/import`, bob, expRes.buf, {
    selection: JSON.stringify({
      scenes: [],
      prefabs: ['player'],
      scripts: ['player.py'],
      objects: ['hero_runner'],
      overwrite: false,
    }),
  });
  assert.equal(impSkip.status, 200);
  assert.deepEqual(impSkip.json.skipped.prefabs, ['player']);
  assert.deepEqual(impSkip.json.imported.objects, ['hero_runner']);
  assert.deepEqual(impSkip.json.imported.scripts, ['player.py']);
  assert.ok(impSkip.json.imported.textures.some((t) => t.startsWith('hero_runner.')));

  // 4. Import with overwrite=true -> overwrites 'player' prefab cleanly
  const impOver = await uploadPack(`/projects/${dstProj.id}/packages/import`, bob, expRes.buf, {
    selection: JSON.stringify({
      scenes: [],
      prefabs: ['player'],
      scripts: [],
      objects: [],
      overwrite: true,
    }),
  });
  assert.equal(impOver.status, 200);
  assert.deepEqual(impOver.json.imported.prefabs, ['player']);

  // 1b. Strict selective export with includeDependencies=false -> exports ONLY the exact file picked
  const strictExp = await api('POST', `/projects/${srcProj.id}/packages/export`, {
    token: alice,
    body: { name: 'script_only', scripts: ['player.py'], includeDependencies: false, includeSettings: false },
  });
  assert.equal(strictExp.status, 200);
  const strictEntries = new AdmZip(strictExp.buf).getEntries().map((e) => e.entryName);
  assert.deepEqual(strictEntries.sort(), ['package.json', 'scripts/player.py']);

  // 5. Full project backup -> standalone inspect + selective import as a brand-new project for Bob
  const fullExp = await api('GET', `/projects/${srcProj.id}/backup`, { token: alice });
  assert.equal(fullExp.status, 200);
  const standaloneInsp = await uploadPack('/projects/inspect-package', bob, fullExp.buf);
  assert.equal(standaloneInsp.status, 200);
  assert.ok(standaloneInsp.json.items.scenes.some((s) => s.name === 'main'));
  assert.ok(standaloneInsp.json.items.objects.some((o) => o.name === 'hero_runner'));

  const newProjRes = await uploadPack('/projects/import-package', bob, fullExp.buf, {
    name: 'Selective Platformer',
    selection: JSON.stringify({
      scenes: ['main'],
      prefabs: ['player'],
      scripts: ['player.py'],
      objects: ['hero_runner'],
      textures: [],
      importSettings: true,
    }),
  });
  assert.equal(newProjRes.status, 200);
  assert.equal(newProjRes.json.name, 'Selective Platformer');
  assert.deepEqual(newProjRes.json.imported.scenes, ['main']);
  assert.deepEqual(newProjRes.json.imported.prefabs, ['player']);
  assert.deepEqual(newProjRes.json.imported.scripts, ['player.py']);
  assert.deepEqual(newProjRes.json.imported.objects, ['hero_runner']);
  assert.equal(newProjRes.json.imported.settings, true);

  // 6. Security: reject path traversal (real zip-slip bytes) & spoofed PNG texture payloads
  const badPathZip = new AdmZip();
  badPathZip.addFile('aa/evil.txt', Buffer.from('pwned'));
  const badPathBuf = Buffer.from(badPathZip.toBuffer());
  for (let off = badPathBuf.indexOf('aa/evil.txt'); off !== -1; off = badPathBuf.indexOf('aa/evil.txt', off + 1)) {
    badPathBuf.write('../evil.txt', off, 'ascii');
  }
  assert.equal((await uploadPack(`/projects/${dstProj.id}/packages/inspect`, bob, badPathBuf)).status, 400);

  const badPngZip = new AdmZip();
  badPngZip.addFile('textures/fake.png', Buffer.from('not a real png binary header!!!'));
  assert.equal((await uploadPack(`/projects/${dstProj.id}/packages/inspect`, bob, badPngZip.toBuffer())).status, 400);
});

test('Phase 1 Audio System: starter SFX, upload validation, streaming, .spack sync, and Python play_sound API', async () => {
  const { getRetroSfxBuffers } = require('../lib/audio');
  const proj = (await api('POST', '/projects', { token: alice, body: { name: 'AudioGame', template: 'platformer' } })).json;

  // 1. Starter template seeds retro WAV SFX and lists them in workspace.assets.audio
  const ws = (await api('GET', `/projects/${proj.id}/workspace`, { token: alice })).json;
  assert.ok(Array.isArray(ws.assets.audio));
  assert.ok(ws.assets.audio.includes('coin.wav'));
  assert.ok(ws.assets.audio.includes('win.wav'));

  // 2. Streaming an audio clip returns audio/wav bytes
  const streamRes = await fetch(`${url}/api/projects/${proj.id}/audio/coin.wav/file`, {
    headers: { Authorization: `Bearer ${alice}` },
  });
  assert.equal(streamRes.status, 200);
  assert.equal(streamRes.headers.get('content-type'), 'audio/wav');
  const wavBuf = Buffer.from(await streamRes.arrayBuffer());
  assert.equal(wavBuf.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wavBuf.toString('ascii', 8, 12), 'WAVE');

  // 3. Upload valid custom WAV succeeds; spoofed WAV header is rejected with 400
  const uploadAudio = async (filename, buf) => {
    const fd = new FormData();
    fd.append('file', new Blob([buf], { type: 'audio/wav' }), filename);
    const res = await fetch(`${url}/api/projects/${proj.id}/audio/upload`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${alice}` },
      body: fd,
    });
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  const customWav = getRetroSfxBuffers()['pickup.wav'];
  const upOk = await uploadAudio('power_chime.wav', customWav);
  assert.equal(upOk.status, 200);
  assert.equal(upOk.json.name, 'power_chime.wav');

  const upBad = await uploadAudio('fake_sound.wav', Buffer.from('not a real wav file at all, sorry!!'));
  assert.equal(upBad.status, 400);

  // 4. Selective .spack export & import carries audio clips cleanly
  const pkgExp = await api('POST', `/projects/${proj.id}/packages/export`, {
    token: alice,
    body: { name: 'sfx_pack', audio: ['power_chime.wav'], includeDependencies: false, includeSettings: false },
  });
  assert.equal(pkgExp.status, 200);
  const pkgEntries = new AdmZip(pkgExp.buf).getEntries().map((e) => e.entryName);
  assert.deepEqual(pkgEntries.sort(), ['audio/power_chime.wav', 'package.json']);

  const dst = (await api('POST', '/projects', { token: bob, body: { name: 'AudioTarget', template: 'blank' } })).json;
  const impFd = new FormData();
  impFd.append('package', new Blob([pkgExp.buf], { type: 'application/zip' }), 'sfx_pack.spack');
  impFd.append('selection', JSON.stringify({ scenes: [], prefabs: [], scripts: [], objects: [], audio: ['power_chime.wav'], overwrite: true }));
  const impRes = await fetch(`${url}/api/projects/${dst.id}/packages/import`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bob}` },
    body: impFd,
  });
  assert.equal(impRes.status, 200);
  const impJson = await impRes.json();
  assert.deepEqual(impJson.imported.audio, ['power_chime.wav']);

  // 5. Real C++ server loads AudioSource component and executes shawnty.play_sound / play_music / stop_music
  if (!canHost) return;
  const audioScript = `import shawnty

class AudioTester:
    def OnStart(self, entity, input):
        src = entity.get_audio_source()
        assert src is not None and src.clip == "coin.wav", f"bad audioSource: {src}"
        src.volume = 0.6
        src.play()
        shawnty.play_sound("power_chime", volume=0.75, pitch=1.1, entity=entity)
        shawnty.play_music("coin", volume=0.5, loop=True)
        shawnty.stop_music()
        print("AUDIO_API ok", flush=True)
`;
  await api('POST', `/projects/${proj.id}/scripts`, { token: alice, body: { name: 'audio_test.py', content: audioScript } });
  const sc = (await api('GET', `/projects/${proj.id}/scenes/main`, { token: alice })).json.scene;
  sc.entities.push({
    editorId: 'ent_audio_test',
    name: 'AudioTester',
    category: 'Environment',
    components: {
      transform: { position: [0, 0], size: [1, 1], rotation: 0 },
      audioSource: { clip: 'coin.wav', bus: 'sfx', volume: 0.8, pitch: 1.0, loop: false, playOnStart: false, spatial: true, maxDistance: 20 },
      script: { path: 'scripts/audio_test.py', class: 'AudioTester' },
    },
  });
  const logs = [];
  const sock = connect(url, { forceNew: true });
  sockets.push(sock);
  try {
    await new Promise((resolve) => {
      sock.once('joined', resolve);
      sock.on('connect', () => sock.emit('join_project', proj.id, alice));
    });
    sock.on('console_output', (msg) => logs.push(msg.data || ''));
    await api('PUT', `/projects/${proj.id}/scenes/main`, { token: alice, body: { scene: sc } });
    await waitForLog(logs, 'AUDIO_API ok', 8000);
  } finally {
    sock.close();
    await api('POST', `/projects/${proj.id}/server/stop`, { token: alice });
  }
});

test('Phase 2 2D Particle Effects: starter emitter, scene serialization, and Python ParticleEmitter / emit_particles API', async () => {
  const proj = (await api('POST', '/projects', { token: alice, body: { name: 'ParticleGame', template: 'platformer' } })).json;
  const sc = (await api('GET', `/projects/${proj.id}/scenes/main`, { token: alice })).json.scene;
  const flag = sc.entities.find((e) => e.name === 'Summit Flag');
  assert.ok(flag?.components?.particles, 'platformer Summit Flag should have a Particle Emitter component');
  assert.equal(flag.components.particles.shape, 'spark');

  if (!canHost) return;
  const partScript = `import shawnty
from shawnty import Vec2

class ParticleTester:
    def OnStart(self, entity, input):
        pt = entity.get_particles()
        assert pt is not None and pt.shape == "spark", f"unexpected particles: {pt}"
        pt.emit_rate = 40.0
        pt.burst(12)
        entity.burst_particles(16)
        shawnty.emit_particles(Vec2(1.0, 2.0), count=20, color=(1.0, 0.8, 0.2, 1.0), shape="square", additive=False)
        entity.remove_particles()
        assert entity.get_particles() is None
        added = entity.add_particles(emit_rate=15.0, burst_count=10, shape="circle")
        assert added is not None and added.emit_rate == 15.0
        print("PARTICLES_API ok", flush=True)
`;
  await api('POST', `/projects/${proj.id}/scripts`, { token: alice, body: { name: 'particle_test.py', content: partScript } });
  sc.entities.push({
    editorId: 'ent_particle_test',
    name: 'ParticleTester',
    category: 'Environment',
    components: {
      transform: { position: [0, 0], size: [1, 1], rotation: 0 },
      particles: {
        enabled: true, emitting: true, emitRate: 20, burstCount: 16,
        shape: 'spark', additive: true, colorStart: [1, 0.9, 0.3, 1], colorEnd: [1, 0.3, 0.1, 0],
      },
      script: { path: 'scripts/particle_test.py', class: 'ParticleTester' },
    },
  });
  const logs = [];
  const sock = connect(url, { forceNew: true });
  sockets.push(sock);
  try {
    await new Promise((resolve) => {
      sock.once('joined', resolve);
      sock.on('connect', () => sock.emit('join_project', proj.id, alice));
    });
    sock.on('console_output', (msg) => logs.push(msg.data || ''));
    await api('PUT', `/projects/${proj.id}/scenes/main`, { token: alice, body: { scene: sc } });
    await waitForLog(logs, 'PARTICLES_API ok', 8000);
  } finally {
    sock.close();
    await api('POST', `/projects/${proj.id}/server/stop`, { token: alice });
  }
});

test('Phase 3 Camera Follow, Bounds & Screen Shake: scene serialization and Python camera API', async () => {
  const proj = (await api('POST', '/projects', { token: alice, body: { name: 'CameraGame', template: 'platformer' } })).json;
  const sc = (await api('GET', `/projects/${proj.id}/scenes/main`, { token: alice })).json.scene;
  assert.equal(sc.camera.followPlayer, true);
  assert.equal(sc.camera.useBounds, true);
  assert.deepEqual(sc.camera.followOffset, [0, 0.8]);
  assert.deepEqual(sc.camera.deadzone, [1.0, 0.6]);
  assert.equal(sc.camera.lookAhead, 0.18);
  assert.deepEqual(sc.camera.boundsMin, [-14, -5.5]);
  assert.deepEqual(sc.camera.boundsMax, [14, 11]);

  if (!canHost) return;
  const camScript = `import shawnty
from shawnty import Vec2

class CameraTester:
    def OnStart(self, entity, input):
        shawnty.camera_shake(0.5, 0.25, 30.0)
        shawnty.set_camera_zoom(1.35, smoothness=6.0)
        shawnty.set_camera_position(Vec2(4.0, 2.0), duration=1.2)
        shawnty.set_camera_bounds(Vec2(-20.0, -8.0), Vec2(20.0, 14.0), enabled=True)
        shawnty.reset_camera()
        print("CAMERA_API ok", flush=True)
`;
  await api('POST', `/projects/${proj.id}/scripts`, { token: alice, body: { name: 'camera_test.py', content: camScript } });
  sc.camera = {
    ...sc.camera,
    followOffset: [0.5, 1.0],
    deadzone: [1.2, 0.8],
    lookAhead: 0.25,
    useBounds: true,
    boundsMin: [-18, -6],
    boundsMax: [18, 12],
  };
  sc.entities.push({
    editorId: 'ent_camera_test',
    name: 'CameraTester',
    category: 'Environment',
    components: {
      transform: { position: [0, 0], size: [1, 1], rotation: 0 },
      script: { path: 'scripts/camera_test.py', class: 'CameraTester' },
    },
  });
  const logs = [];
  const sock = connect(url, { forceNew: true });
  sockets.push(sock);
  try {
    await new Promise((resolve) => {
      sock.once('joined', resolve);
      sock.on('connect', () => sock.emit('join_project', proj.id, alice));
    });
    sock.on('console_output', (msg) => logs.push(msg.data || ''));
    await api('PUT', `/projects/${proj.id}/scenes/main`, { token: alice, body: { scene: sc } });
    await waitForLog(logs, 'CAMERA_API ok', 8000);
  } finally {
    sock.close();
    await api('POST', `/projects/${proj.id}/server/stop`, { token: alice });
  }
});

test('Phase 4 Parallax Backgrounds & 2D Lighting: starter parallax/lights, serialization, and Python API', async () => {
  const proj = (await api('POST', '/projects', { token: alice, body: { name: 'LightSpaceGame', template: 'space' } })).json;
  const sc = (await api('GET', `/projects/${proj.id}/scenes/main`, { token: alice })).json.scene;
  assert.equal(sc.lighting?.enabled, true);
  const starfield = sc.entities.find((e) => e.name === 'Starfield');
  assert.ok(starfield?.components?.parallax, 'Space Starfield should have a Parallax Background component');
  assert.equal(starfield.components.parallax.repeatX, true);
  const crystal = sc.entities.find((e) => e.name === 'Warp Crystal');
  assert.ok(crystal?.components?.light2d, 'Space Warp Crystal should have a Light2D component');

  if (!canHost) return;
  const lightScript = `import shawnty
from shawnty import Vec2

class LightParallaxTester:
    def OnStart(self, entity, input):
        px = entity.get_parallax()
        assert px is not None and px.repeat_x is True, f"bad parallax: {px}"
        px.auto_scroll = Vec2(-1.5, 0.25)
        px.sort_order = -25
        l = entity.get_light()
        assert l is not None and l.radius == 7.5, f"bad light2d: {l}"
        l.intensity = 2.1
        l.color = (0.4, 0.9, 1.0)
        l.outer_angle = 65.0
        l.inner_angle = 30.0
        shawnty.set_ambient_light((0.2, 0.25, 0.4), intensity=0.35, enabled=True)
        entity.remove_parallax()
        assert entity.get_parallax() is None
        entity.remove_light()
        assert entity.get_light() is None
        added_px = entity.add_parallax(factor=Vec2(0.4, 0.2), repeat_x=True)
        assert added_px is not None and added_px.repeat_x is True
        added_l = entity.add_light(color=(1.0, 0.7, 0.25), intensity=1.8, radius=8.0, flicker=0.12)
        assert added_l is not None and added_l.radius == 8.0
        print("LIGHT_PARALLAX_API ok", flush=True)
`;
  await api('POST', `/projects/${proj.id}/scripts`, { token: alice, body: { name: 'light_test.py', content: lightScript } });
  sc.entities.push({
    editorId: 'ent_light_test',
    name: 'LightParallaxTester',
    category: 'Environment',
    components: {
      transform: { position: [0, 0], size: [4, 4], rotation: 0 },
      parallax: { enabled: true, factor: [0.3, 0.3], repeatX: true, repeatY: false, autoScroll: [0, 0], sortOrder: -15 },
      light2d: { enabled: true, color: [1, 0.85, 0.5], intensity: 1.5, radius: 7.5, falloff: 1.5, innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.1, glow: 0.25 },
      script: { path: 'scripts/light_test.py', class: 'LightParallaxTester' },
    },
  });
  const logs = [];
  const sock = connect(url, { forceNew: true });
  sockets.push(sock);
  try {
    await new Promise((resolve) => {
      sock.once('joined', resolve);
      sock.on('connect', () => sock.emit('join_project', proj.id, alice));
    });
    sock.on('console_output', (msg) => logs.push(msg.data || ''));
    await api('PUT', `/projects/${proj.id}/scenes/main`, { token: alice, body: { scene: sc } });
    await waitForLog(logs, 'LIGHT_PARALLAX_API ok', 8000);
  } finally {
    sock.close();
    await api('POST', `/projects/${proj.id}/server/stop`, { token: alice });
  }
});

test('Phase 5 Tilemap Component + Auto-Merged Colliders: starter tilemap, greedy merge, raycast, and Python API', async () => {
  const proj = (await api('POST', '/projects', { token: alice, body: { name: 'TilemapGame', template: 'platformer' } })).json;
  const sc = (await api('GET', `/projects/${proj.id}/scenes/main`, { token: alice })).json.scene;
  const bridge = sc.entities.find((e) => e.name === 'Tiled Sky Bridge');
  assert.ok(bridge?.components?.tilemap, 'Platformer should include Tiled Sky Bridge tilemap');
  assert.equal(bridge.components.tilemap.generateColliders, true);

  if (!canHost) return;
  const tmScript = `import shawnty
from shawnty import Vec2

class TilemapTester:
    def OnStart(self, entity, input):
        tm = entity.get_tilemap()
        assert tm is not None and tm.width == 6 and tm.height == 2, f"bad tilemap: {tm}"
        # 6x1 solid row must greedy-merge into 1 single AABB collider
        assert tm.merged_collider_count == 1, f"expected 1 merged collider, got {tm.merged_collider_count}"
        # Raycast down onto row 0 (origin at (10, 5), tileSize 1 -> solid Y in [5, 6], X in [10, 16])
        hit = shawnty.raycast(Vec2(12.5, 8.0), Vec2(0.0, -1.0), 5.0)
        assert hit is not None and hit.entity.get_name() == "TilemapTester", f"raycast missed tilemap: {hit}"
        # Carve out cell (2, 0) -> must split into 2 merged colliders, and raycast through (12.5, 8.0) must miss!
        tm.set_tile(2, 0, -1)
        assert tm.get_tile(2, 0) == -1
        assert tm.merged_collider_count == 2, f"expected 2 split colliders, got {tm.merged_collider_count}"
        miss = shawnty.raycast(Vec2(12.5, 8.0), Vec2(0.0, -1.0), 5.0)
        assert miss is None or miss.entity.get_name() != "TilemapTester", f"raycast hit carved hole: {miss}"
        # Refill a 6x2 block -> merges back into 1 single AABB!
        tm.fill_rect(0, 0, 6, 2, 0)
        assert tm.merged_collider_count == 1
        col, row = tm.world_to_cell(Vec2(12.5, 5.5))
        assert col == 2 and row == 0, f"bad world_to_cell: {(col, row)}"
        tm.clear()
        assert tm.merged_collider_count == 0
        print("TILEMAP_API ok", flush=True)
`;
  await api('POST', `/projects/${proj.id}/scripts`, { token: alice, body: { name: 'tilemap_test.py', content: tmScript } });
  sc.entities.push({
    editorId: 'ent_tilemap_test',
    name: 'TilemapTester',
    category: 'Ground',
    components: {
      transform: { position: [10, 5], size: [1, 1], rotation: 0 },
      tilemap: {
        enabled: true,
        objectId: 'grass_tile',
        layer: 'Background',
        tileSize: 1.0,
        width: 6,
        height: 2,
        tiles: [0, 0, 0, 0, 0, 0, -1, -1, -1, -1, -1, -1],
        generateColliders: true,
        physicsLayer: 1,
        layerMask: 0xFFFFFFFF,
        sortOrder: -5,
      },
      script: { path: 'scripts/tilemap_test.py', class: 'TilemapTester' },
    },
  });
  const logs = [];
  const sock = connect(url, { forceNew: true });
  sockets.push(sock);
  try {
    await new Promise((resolve) => {
      sock.once('joined', resolve);
      sock.on('connect', () => sock.emit('join_project', proj.id, alice));
    });
    sock.on('console_output', (msg) => logs.push(msg.data || ''));
    await api('PUT', `/projects/${proj.id}/scenes/main`, { token: alice, body: { scene: sc } });
    await waitForLog(logs, 'TILEMAP_API ok', 8000);
  } finally {
    sock.close();
    await api('POST', `/projects/${proj.id}/server/stop`, { token: alice });
  }
});

test('Phase 6 Pixel Art Mini-Editor: atomic pixel-save PNG/TGA/spritesheet/animation, clip preservation, and server load', { skip: !hasMagick }, async () => {
  const proj = (await api('POST', '/projects', { token: alice, body: { name: 'PixelArtGame', template: 'platformer' } })).json;
  const stripPath = path.join(dataDir, 'pixel_strip_32x16.png');
  spawnSync(magickBin, ['-size', '32x16', 'xc:#FF5451', stripPath]);
  const stripBytes = fs.readFileSync(stripPath);

  const makeForm = (opts = {}) => {
    const fd = new FormData();
    fd.append('file', new Blob([stripBytes], { type: 'image/png' }), `${opts.name || 'hero_pixel'}.png`);
    fd.append('name', opts.name || 'hero_pixel');
    fd.append('frameWidth', String(opts.frameWidth ?? 16));
    fd.append('frameHeight', String(opts.frameHeight ?? 16));
    fd.append('frameCount', String(opts.frameCount ?? 2));
    fd.append('fps', String(opts.fps ?? 10));
    fd.append('clipName', opts.clipName || 'idle');
    fd.append('overwrite', opts.overwrite ? 'true' : 'false');
    return fd;
  };

  // 1. Create new 2-frame pixel sprite atomically
  const created = await api('POST', `/projects/${proj.id}/sprites/pixel-save`, { token: alice, body: makeForm() });
  assert.equal(created.status, 200);
  assert.equal(created.json.name, 'hero_pixel');
  assert.equal(created.json.frameWidth, 16);
  assert.equal(created.json.frameHeight, 16);
  assert.equal(created.json.frameCount, 2);

  // Verify PNG + uncompressed 32-bit TGA written
  const texImg = await api('GET', `/projects/${proj.id}/textures/hero_pixel/image`, { token: alice });
  assert.equal(texImg.status, 200);
  const tga = fs.readFileSync(path.join(dataDir, 'uploads', proj.id, 'textures', 'hero_pixel.tga'));
  assert.equal(tga[2], 2);  // uncompressed TrueColor
  assert.equal(tga[16], 32); // 32-bit RGBA

  // Verify spritesheet, animations, and object assets
  const sheet = (await api('GET', `/projects/${proj.id}/spritesheets/hero_pixel`, { token: alice })).json;
  assert.match(sheet.content, /texture:hero_pixel/);
  assert.match(sheet.content, /0: x=0 y=0 w=16 h=16/);
  assert.match(sheet.content, /1: x=16 y=0 w=16 h=16/);

  const anim = (await api('GET', `/projects/${proj.id}/animations/hero_pixel`, { token: alice })).json;
  assert.equal(anim.clips.length, 1);
  assert.equal(anim.clips[0].name, 'idle');
  assert.equal(anim.clips[0].frames.length, 2);
  assert.equal(anim.clips[0].frames[0].duration, 0.1);

  const obj = (await api('GET', `/projects/${proj.id}/objects/hero_pixel`, { token: alice })).json;
  assert.equal(obj.spritesheet, 'hero_pixel');
  assert.equal(obj.animations, 'hero_pixel');

  // 2. Duplicate guard when overwrite=false
  const conflict = await api('POST', `/projects/${proj.id}/sprites/pixel-save`, { token: alice, body: makeForm({ overwrite: false }) });
  assert.equal(conflict.status, 409);

  // 3. Preserve custom animation clips when overwriting pixels
  await api('PUT', `/projects/${proj.id}/animations/hero_pixel`, {
    token: alice,
    body: {
      clips: [
        { name: 'idle', frames: [{ frame: 0, duration: 0.2 }] },
        { name: 'run', frames: [{ frame: 0, duration: 0.08 }, { frame: 1, duration: 0.08 }] },
      ],
    },
  });
  const updated = await api('POST', `/projects/${proj.id}/sprites/pixel-save`, { token: alice, body: makeForm({ fps: 8, overwrite: true }) });
  assert.equal(updated.status, 200);
  const animAfter = (await api('GET', `/projects/${proj.id}/animations/hero_pixel`, { token: alice })).json;
  assert.ok(animAfter.clips.some((c) => c.name === 'idle' && c.frames.length === 2), 'idle clip updated');
  assert.ok(animAfter.clips.some((c) => c.name === 'run' && c.frames.length === 2), 'custom run clip preserved');

  // 4. Verify real C++ game server loads the painted sprite & animator cleanly
  if (!canHost) return;
  const sc = (await api('GET', `/projects/${proj.id}/scenes/main`, { token: alice })).json.scene;
  const checkScript = `import shawnty

class PixelCheck:
    def OnStart(self, entity, input):
        print("PIXEL_SPRITE_OK", flush=True)
`;
  await api('POST', `/projects/${proj.id}/scripts`, { token: alice, body: { name: 'pixel_check.py', content: checkScript } });
  sc.entities.push({
    editorId: 'ent_pixel_hero',
    name: 'PixelHero',
    category: 'Environment',
    components: {
      transform: { position: [0, 3], size: [1, 1], rotation: 0 },
      sprite: { objectId: 'hero_pixel', frameIndex: 0, layer: 'Objects' },
      animator: { objectId: 'hero_pixel', clip: 'run', speed: 1.0, loop: true },
      script: { path: 'scripts/pixel_check.py', class: 'PixelCheck' },
    },
  });
  const logs = [];
  const sock = connect(url, { forceNew: true });
  sockets.push(sock);
  try {
    await new Promise((resolve) => {
      sock.once('joined', resolve);
      sock.on('connect', () => sock.emit('join_project', proj.id, alice));
    });
    sock.on('console_output', (msg) => logs.push(msg.data || ''));
    await api('PUT', `/projects/${proj.id}/scenes/main`, { token: alice, body: { scene: sc } });
    await waitForLog(logs, 'PIXEL_SPRITE_OK', 8000);
  } finally {
    sock.close();
    await api('POST', `/projects/${proj.id}/server/stop`, { token: alice });
  }
});

test('MCP Server & Personal API Keys: key lifecycle, Streamable HTTP JSON-RPC, pixel sprite/SFX/script tools, live logs & revocation', async () => {
  const mcpCall = async (body, key = null) => {
    const headers = { 'Content-Type': 'application/json' };
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(`${url}/mcp`, { method: 'POST', headers, body: JSON.stringify(body) });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
    return { status: res.status, json };
  };

  // 1. Unauthenticated /mcp rejected cleanly with JSON-RPC error
  const noAuth = await mcpCall({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  assert.equal(noAuth.status, 401);
  assert.equal(noAuth.json.error.code, -32001);

  // 2. Create personal API key via session JWT
  const createdKey = await api('POST', '/keys', { token: alice, body: { name: 'CI Agent' } });
  assert.equal(createdKey.status, 201);
  assert.match(createdKey.json.key, /^shw_[0-9a-f]{48}$/);
  const apiKey = createdKey.json.key;

  // Listing keys never returns plaintext secret
  const listed = await api('GET', '/keys', { token: alice });
  assert.equal(listed.status, 200);
  const mine = listed.json.find((k) => k.id === createdKey.json.id);
  assert.ok(mine && mine.name === 'CI Agent' && !mine.key && mine.keyPrefix === apiKey.slice(0, 12));

  // API keys cannot mint/manage other API keys
  const nestedMint = await api('POST', '/keys', { token: apiKey, body: { name: 'Escalated' } });
  assert.equal(nestedMint.status, 403);

  // 3. MCP initialize, resources, prompts, tools/list
  const init = await mcpCall({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, apiKey);
  assert.equal(init.status, 200);
  assert.equal(init.json.result.serverInfo.name, 'shawnty-engine');

  const notif = await mcpCall({ jsonrpc: '2.0', method: 'notifications/initialized' }, apiKey);
  assert.equal(notif.status, 202);

  const guideRes = await mcpCall({ jsonrpc: '2.0', id: 2, method: 'resources/read', params: { uri: 'shawnty://guide' } }, apiKey);
  assert.equal(guideRes.status, 200);
  assert.match(guideRes.json.result.contents[0].text, /ShawntyEngine/);

  const toolsList = await mcpCall({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, apiKey);
  assert.equal(toolsList.status, 200);
  assert.ok(toolsList.json.result.tools.length >= 18);

  const callTool = async (id, name, args) => {
    const r = await mcpCall({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }, apiKey);
    assert.equal(r.status, 200);
    return r.json.result;
  };

  // 4. Create project, pixel sprite, SFX, script (reject bad syntax, accept valid), upsert entity
  const projRes = await callTool(4, 'create_project', { name: 'MCP Created Game', template: 'blank' });
  assert.equal(projRes.isError, false);
  const projId = JSON.parse(projRes.content[0].text).id;

  const spRes = await callTool(5, 'create_pixel_sprite', {
    projectId: projId,
    name: 'mcp_bot',
    frames: [
      ['..RR..', '.RRRR.', 'RRRRRR', '.R..R.'],
      ['..BB..', '.BBBB.', 'BBBBBB', '.B..B.'],
    ],
    palette: { R: '#FF5451', B: '#3FA9F5' },
    scale: 2,
    fps: 6,
  });
  assert.equal(spRes.isError, false);
  const spData = JSON.parse(spRes.content[0].text);
  assert.deepEqual([spData.frameWidth, spData.frameHeight, spData.frameCount], [12, 8, 2]);
  const tgaBuf = fs.readFileSync(path.join(dataDir, 'uploads', projId, 'textures', 'mcp_bot.tga'));
  assert.equal(tgaBuf[2], 2);
  assert.equal(tgaBuf[16], 32);

  const sfxRes = await callTool(6, 'create_sfx', { projectId: projId, name: 'pickup_mcp', preset: 'coin' });
  assert.equal(sfxRes.isError, false);

  const badPy = await callTool(7, 'save_script', { projectId: projId, name: 'broken.py', content: 'def oops(:\n  pass\n' });
  assert.equal(badPy.isError, true);
  assert.match(badPy.content[0].text, /syntax/i);

  const goodPy = await callTool(8, 'save_script', {
    projectId: projId,
    name: 'mcp_boot.py',
    content: 'import shawnty\nclass McpBoot:\n    def OnStart(self, entity, input):\n        print("MCP_GAME_OK", flush=True)\n',
  });
  assert.equal(goodPy.isError, false);

  const entRes = await callTool(9, 'upsert_entity', {
    projectId: projId,
    sceneName: 'main',
    entity: {
      editorId: 'ent_mcp_bot',
      name: 'McpBot',
      category: 'Environment',
      components: {
        transform: { position: [0, 2], size: [1, 1], rotation: 0 },
        sprite: { objectId: 'mcp_bot', frameIndex: 0, layer: 'Objects' },
        animator: { objectId: 'mcp_bot', clip: 'idle', speed: 1.0, loop: true },
        script: { path: 'scripts/mcp_boot.py', class: 'McpBoot' },
      },
    },
  });
  assert.equal(entRes.isError, false);

  // 5. Boot real game server and verify get_server_logs captures Python stdout!
  if (canHost) {
    try {
      const startRes = await callTool(10, 'control_server', { projectId: projId, action: 'start' });
      assert.equal(startRes.isError, false);
      assert.equal(JSON.parse(startRes.content[0].text).running, true);

      let foundBootLog = false;
      for (let i = 0; i < 40; i++) {
        const logRes = await callTool(11 + i, 'get_server_logs', { projectId: projId, limit: 50 });
        const parsed = JSON.parse(logRes.content[0].text);
        if (parsed.logs.some((l) => l.message.includes('MCP_GAME_OK'))) {
          foundBootLog = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      assert.ok(foundBootLog, 'MCP get_server_logs should capture MCP_GAME_OK from real C++ game server');
    } finally {
      await callTool(99, 'control_server', { projectId: projId, action: 'stop' });
    }
  }

  // 6. Revoke API key -> immediately rejected on /mcp
  const revoked = await api('DELETE', `/keys/${createdKey.json.id}`, { token: alice });
  assert.equal(revoked.status, 200);
  const afterRevoke = await mcpCall({ jsonrpc: '2.0', id: 100, method: 'ping' }, apiKey);
  assert.equal(afterRevoke.status, 403);
});
