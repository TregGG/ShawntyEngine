const AdmZip = require('adm-zip');
const fs = require('fs');
const path = require('path');
const db = require('../db');
const { uploadsDir } = require('../config');
const { ASSET_TYPES, isSafeName, unwrapScene } = require('../lib/validate');

const EXTENSIONS = {
  objects: '.objasset',
  spritesheets: '.ssheet',
  animations: '.anim',
  scripts: '.py',
  prefabs: '.prefab'
};

// Returns Map<relative path, Buffer>, or null if the project doesn't exist.
function collectProjectFiles(projectId) {
  const project = db.prepare('SELECT id, name, scene_data, settings FROM projects WHERE id = ?').get(projectId);
  if (!project) return null;

  let settings = {};
  try {
    settings = JSON.parse(project.settings || '{}') || {};
  } catch { settings = {}; }
  const initialSceneName = (typeof settings.initialScene === 'string' && isSafeName(settings.initialScene))
    ? settings.initialScene : 'main';
  const defaultPlayerPrefab = (typeof settings.defaultPlayerPrefab === 'string' && isSafeName(settings.defaultPlayerPrefab))
    ? settings.defaultPlayerPrefab : 'player';

  const files = new Map();
  const addJson = (name, value, indent) => files.set(name, Buffer.from(JSON.stringify(value, null, indent), 'utf8'));

  const keybinds = Array.isArray(settings.keybinds)
    ? settings.keybinds
        .filter((k) => k && typeof k.key === 'string' && typeof k.action === 'string' && k.key.trim() && k.action.trim())
        .slice(0, 32)
        .map((k) => ({ key: k.key.trim().slice(0, 24), action: k.action.trim().slice(0, 64) }))
    : [];

  // server_token is deliberately left out: scripts and players can read these files.
  addJson('manifest.json', { id: project.id, name: project.name, initialScene: `scenes/${initialSceneName}.scene` }, 2);
  addJson('project.json', {
    defaultPlayerPrefab,
    initialScene: initialSceneName,
    preventPlayerPushing: settings.preventPlayerPushing !== false,
    playersTransparent: !!settings.playersTransparent,
    keybinds,
  }, 2);

  let scene = null;
  try {
    scene = unwrapScene(JSON.parse(project.scene_data));
  } catch { /* handled below */ }
  addJson('scenes/main.scene', { version: 1, scene: scene || { entities: [], relationships: [] } }, 4);

  const extraScenes = db.prepare('SELECT name, scene_data FROM project_scenes WHERE project_id = ?').all(projectId);
  for (const { name, scene_data } of extraScenes) {
    if (!isSafeName(name) || name === 'main') continue;
    let extra = null;
    try { extra = unwrapScene(JSON.parse(scene_data)); } catch { /* fallback */ }
    addJson(`scenes/${name}.scene`, { version: 1, scene: extra || { entities: [], relationships: [] } }, 4);
  }

  const assets = db.prepare('SELECT type, name, content FROM assets_text WHERE project_id = ?').all(projectId);
  for (const { type, name, content } of assets) {
    if (!ASSET_TYPES.includes(type) || !isSafeName(name)) {
      console.warn(`Skipping asset with unsafe type or name in project ${projectId}`);
      continue;
    }
    const ext = EXTENSIONS[type];
    files.set(`${type}/${name.endsWith(ext) ? name : name + ext}`, Buffer.from(content, 'utf8'));
  }

  const texturesDir = path.join(uploadsDir, projectId, 'textures');
  if (fs.existsSync(texturesDir)) {
    for (const entry of fs.readdirSync(texturesDir, { withFileTypes: true })) {
      if (entry.isFile() && isSafeName(entry.name) && /\.(png|tga)$/i.test(entry.name)) {
        files.set(`textures/${entry.name}`, fs.readFileSync(path.join(texturesDir, entry.name)));
      }
    }
  }

  const audioDir = path.join(uploadsDir, projectId, 'audio');
  if (fs.existsSync(audioDir)) {
    for (const entry of fs.readdirSync(audioDir, { withFileTypes: true })) {
      if (entry.isFile() && isSafeName(entry.name) && /\.(wav|mp3|flac)$/i.test(entry.name)) {
        files.set(`audio/${entry.name}`, fs.readFileSync(path.join(audioDir, entry.name)));
      }
    }
  }
  return files;
}

function buildProjectBundle(projectId) {
  const files = collectProjectFiles(projectId);
  if (!files) return null;
  const zip = new AdmZip();
  for (const [name, data] of files) zip.addFile(name, data);
  return zip.toBuffer();
}

// Updates in place: a running sandbox has this directory bind-mounted.
function syncProjectToDisk(projectId, targetDir) {
  const files = collectProjectFiles(projectId);
  if (!files) return false;

  for (const dir of ['scenes', 'textures', 'audio', ...ASSET_TYPES]) {
    const full = path.join(targetDir, dir);
    fs.mkdirSync(full, { recursive: true });
    for (const name of fs.readdirSync(full)) {
      if (!files.has(`${dir}/${name}`)) fs.rmSync(path.join(full, name), { recursive: true, force: true });
    }
  }
  // Read by the game server only; not part of the bundle or of what players download
  const { join_code: joinCode } = db.prepare('SELECT join_code FROM projects WHERE id = ?').get(projectId);
  const bannedIps = db.prepare('SELECT ip FROM project_bans WHERE project_id = ?').all(projectId).map((r) => r.ip);
  files.set('server.json', Buffer.from(JSON.stringify({ joinCode, bannedIps }), 'utf8'));
  for (const [name, data] of files) {
    const target = path.join(targetDir, name);
    // Untouched files stay as they are: the running server may be reading them
    if (fs.existsSync(target) && fs.readFileSync(target).equals(data)) continue;
    const temp = `${target}.tmp`;
    fs.writeFileSync(temp, data);
    fs.renameSync(temp, target);
  }
  return true;
}

module.exports = { buildProjectBundle, syncProjectToDisk, collectProjectFiles, EXTENSIONS };
