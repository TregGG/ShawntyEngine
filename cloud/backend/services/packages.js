const AdmZip = require('adm-zip');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db');
const { uploadsDir } = require('../config');
const { isSafeName, unwrapScene } = require('../lib/validate');
const { isValidAudioBuffer } = require('../lib/audio');
const { collectProjectFiles, EXTENSIONS } = require('./bundler');

const MAX_ZIP_ENTRIES = 500;
const MAX_TOTAL_UNCOMPRESSED = 64 * 1024 * 1024; // 64 MB zip-bomb ceiling
const MAX_SINGLE_FILE = 12 * 1024 * 1024;        // 12 MB per entry

const ALLOWED_DIRS = new Set(['scenes', 'prefabs', 'scripts', 'objects', 'spritesheets', 'animations', 'textures', 'audio']);
const ALLOWED_ROOT_FILES = new Set(['manifest.json', 'project.json', 'package.json']);

function stripExt(filename, ext) {
  return filename.endsWith(ext) ? filename.slice(0, -ext.length) : filename;
}

function isValidTextureBuffer(filename, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 18) return false;
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47
      && buf[4] === 0x0D && buf[5] === 0x0A && buf[6] === 0x1A && buf[7] === 0x0A;
  }
  if (lower.endsWith('.tga')) {
    // Uncompressed/RLE TGA header: imageType in {1,2,3,9,10,11} and non-zero width/height
    const imgType = buf[2];
    const width = buf.readUInt16LE(12);
    const height = buf.readUInt16LE(14);
    const bpp = buf[16];
    const validType = [1, 2, 3, 9, 10, 11].includes(imgType);
    const validBpp = [8, 16, 24, 32].includes(bpp);
    return validType && validBpp && width > 0 && width <= 8192 && height > 0 && height <= 8192;
  }
  return false;
}

// Parse .objasset / .ssheet / .anim key=value lines to locate linked spritesheet/animation/texture files
function parseKeyValueAsset(text) {
  const map = {};
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq > 0) {
      map[line.slice(0, eq).trim().toLowerCase()] = line.slice(eq + 1).trim();
    }
  }
  return map;
}

function extractEntityDeps(entity, deps) {
  if (!entity || typeof entity !== 'object') return;
  const comps = entity.components || {};
  if (comps.sprite?.objectId) deps.objects.add(String(comps.sprite.objectId));
  if (comps.animator?.objectId) deps.objects.add(String(comps.animator.objectId));
  if (comps.audioSource?.clip) deps.audio.add(String(comps.audioSource.clip));
  if (entity.prefabRef) deps.prefabs.add(String(entity.prefabRef));

  const scripts = [];
  if (comps.script && typeof comps.script === 'object') scripts.push(comps.script);
  if (Array.isArray(comps.scripts)) scripts.push(...comps.scripts);
  for (const sc of scripts) {
    if (typeof sc?.path === 'string' && sc.path) {
      const base = sc.path.replace(/^scripts\//, '');
      if (base) deps.scripts.add(base.endsWith('.py') ? base : `${base}.py`);
    }
    if (sc?.properties && typeof sc.properties === 'object') {
      for (const [k, v] of Object.entries(sc.properties)) {
        if (typeof v !== 'string' || !v) continue;
        if (k.includes('prefab')) deps.prefabs.add(v);
      }
    }
  }
}

/**
 * Build a selective (or full) `.spack` package Buffer for a project.
 * Automatically bundles companion spritesheets, animations, and textures for every included object,
 * and (when includeDependencies !== false) pulls in prefabs/objects/scripts referenced by selected scenes & prefabs.
 */
function buildSelectivePackage(projectId, options = {}) {
  const allFiles = collectProjectFiles(projectId);
  if (!allFiles) return null;

  const project = db.prepare('SELECT id, name FROM projects WHERE id = ?').get(projectId);
  const fullProject = Boolean(options.fullProject);
  const includeSettings = fullProject || Boolean(options.includeSettings);
  const includeDependencies = options.includeDependencies !== false;

  const selected = {
    scenes: new Set(Array.isArray(options.scenes) ? options.scenes.filter((s) => typeof s === 'string' && isSafeName(s)) : []),
    prefabs: new Set(Array.isArray(options.prefabs) ? options.prefabs.filter((s) => typeof s === 'string' && isSafeName(s)) : []),
    scripts: new Set(Array.isArray(options.scripts) ? options.scripts.filter((s) => typeof s === 'string' && isSafeName(s)) : []),
    objects: new Set(Array.isArray(options.objects) ? options.objects.filter((s) => typeof s === 'string' && isSafeName(s)) : []),
    textures: new Set(Array.isArray(options.textures) ? options.textures.filter((s) => typeof s === 'string' && isSafeName(s)) : []),
    audio: new Set(Array.isArray(options.audio) ? options.audio.filter((s) => typeof s === 'string' && isSafeName(s)) : []),
  };

  if (fullProject) {
    for (const rel of allFiles.keys()) {
      if (rel.startsWith('scenes/') && rel.endsWith('.scene')) selected.scenes.add(stripExt(rel.slice(7), '.scene'));
      else if (rel.startsWith('prefabs/') && rel.endsWith('.prefab')) selected.prefabs.add(stripExt(rel.slice(8), '.prefab'));
      else if (rel.startsWith('scripts/') && rel.endsWith('.py')) selected.scripts.add(rel.slice(8));
      else if (rel.startsWith('objects/') && rel.endsWith('.objasset')) selected.objects.add(stripExt(rel.slice(8), '.objasset'));
      else if (rel.startsWith('audio/')) selected.audio.add(rel.slice(6));
    }
  }

  // Normalize script names (always .py)
  const normScripts = new Set();
  for (const s of selected.scripts) normScripts.add(s.endsWith('.py') ? s : `${s}.py`);
  selected.scripts = normScripts;

  // Resolve dependencies transitively (scene -> prefabs/objects/scripts, prefab -> objects/scripts)
  if (includeDependencies && !fullProject) {
    for (const scName of selected.scenes) {
      const buf = allFiles.get(`scenes/${scName}.scene`);
      if (!buf) continue;
      try {
        const sc = unwrapScene(JSON.parse(buf.toString('utf8')));
        if (sc?.settings?.playerPrefab) selected.prefabs.add(String(sc.settings.playerPrefab));
        for (const ent of sc?.entities || []) extractEntityDeps(ent, selected);
      } catch { /* ignore malformed scene */ }
    }
    // Expand prefabs (two passes in case a prefab script property references another prefab)
    for (let pass = 0; pass < 2; pass++) {
      for (const pfName of [...selected.prefabs]) {
        const buf = allFiles.get(`prefabs/${pfName}.prefab`);
        if (!buf) continue;
        try {
          const parsed = JSON.parse(buf.toString('utf8'));
          const root = parsed?.prefab || parsed;
          extractEntityDeps(root, selected);
          for (const ch of root?.children || []) extractEntityDeps(ch, selected);
        } catch { /* ignore malformed prefab */ }
      }
    }
  }

  const outFiles = new Map();
  const includedItems = { scenes: [], prefabs: [], scripts: [], objects: [], textures: [], audio: [] };

  for (const scName of selected.scenes) {
    const key = `scenes/${scName}.scene`;
    if (allFiles.has(key)) {
      outFiles.set(key, allFiles.get(key));
      includedItems.scenes.push(scName);
    }
  }
  for (const pfName of selected.prefabs) {
    const key = `prefabs/${pfName}.prefab`;
    if (allFiles.has(key)) {
      outFiles.set(key, allFiles.get(key));
      includedItems.prefabs.push(pfName);
    }
  }
  for (const scFile of selected.scripts) {
    const key = `scripts/${scFile}`;
    if (allFiles.has(key)) {
      outFiles.set(key, allFiles.get(key));
      includedItems.scripts.push(scFile);
    }
  }

  // For each selected object, include its .objasset + linked spritesheet, animation, and texture (.tga + .png)
  const addTextureByRef = (ref) => {
    if (!ref) return;
    const base = path.basename(ref);
    const stem = base.replace(/\.(tga|png)$/i, '');
    for (const candidate of [base, `${stem}.tga`, `${stem}.png`]) {
      const tk = `textures/${candidate}`;
      if (allFiles.has(tk)) outFiles.set(tk, allFiles.get(tk));
    }
  };

  for (const objName of selected.objects) {
    const objKey = `objects/${objName}.objasset`;
    if (!allFiles.has(objKey)) continue;
    const objBuf = allFiles.get(objKey);
    outFiles.set(objKey, objBuf);
    includedItems.objects.push(objName);

    const objMeta = parseKeyValueAsset(objBuf.toString('utf8'));
    const sheetName = objMeta.spritesheet || objName;
    const animName = objMeta.animations || objName;

    const sheetKey = `spritesheets/${stripExt(sheetName, '.ssheet')}.ssheet`;
    if (allFiles.has(sheetKey)) {
      const sheetBuf = allFiles.get(sheetKey);
      outFiles.set(sheetKey, sheetBuf);
      const sheetMeta = parseKeyValueAsset(sheetBuf.toString('utf8'));
      addTextureByRef(sheetMeta.texture || sheetName);
    } else {
      addTextureByRef(objName);
    }

    const animKey = `animations/${stripExt(animName, '.anim')}.anim`;
    if (allFiles.has(animKey)) {
      outFiles.set(animKey, allFiles.get(animKey));
    }
  }

  // Explicitly selected standalone textures (stem or filename)
  for (const texRef of selected.textures) {
    const base = path.basename(texRef);
    const stem = base.replace(/\.(tga|png)$/i, '');
    let matched = false;
    for (const candidate of [base, `${stem}.tga`, `${stem}.png`]) {
      const tk = `textures/${candidate}`;
      if (allFiles.has(tk)) {
        outFiles.set(tk, allFiles.get(tk));
        matched = true;
      }
    }
    if (matched) includedItems.textures.push(stem);
  }

  // Selected audio clips (filename or stem)
  for (const audioRef of selected.audio) {
    const base = path.basename(audioRef);
    const stem = base.replace(/\.(wav|mp3|flac)$/i, '');
    for (const candidate of new Set([base, `${stem}.wav`, `${stem}.mp3`, `${stem}.flac`])) {
      const ak = `audio/${candidate}`;
      if (allFiles.has(ak) && !outFiles.has(ak)) {
        outFiles.set(ak, allFiles.get(ak));
        includedItems.audio.push(candidate);
      }
    }
  }

  // On full project export, include any remaining orphan textures/sheets/anims too
  if (fullProject) {
    for (const [k, v] of allFiles) {
      if (!outFiles.has(k) && (k.startsWith('textures/') || k.startsWith('spritesheets/') || k.startsWith('animations/'))) {
        outFiles.set(k, v);
      }
    }
  }

  if (includeSettings && allFiles.has('project.json')) {
    outFiles.set('project.json', allFiles.get('project.json'));
  }
  if (fullProject && allFiles.has('manifest.json')) {
    outFiles.set('manifest.json', allFiles.get('manifest.json'));
  }

  const pkgName = String(options.name || `${project?.name || 'project'}_package`).trim().slice(0, 64) || 'package';
  const pkgMeta = {
    format: 'shawnty-package',
    version: 1,
    name: pkgName,
    sourceProject: project?.name || 'Unknown',
    exportedAt: new Date().toISOString(),
    items: {
      ...includedItems,
      includeSettings,
    },
  };
  outFiles.set('package.json', Buffer.from(JSON.stringify(pkgMeta, null, 2), 'utf8'));

  const zip = new AdmZip();
  for (const [rel, data] of outFiles) zip.addFile(rel, data);
  return {
    buffer: zip.toBuffer(),
    filename: `${pkgName.replace(/[^a-zA-Z0-9_-]/g, '_') || 'package'}.spack`,
    meta: pkgMeta,
  };
}

/**
 * Safely parse and validate an uploaded `.spack` ZIP buffer.
 * Throws an Error with `.status = 400` on invalid/unsafe archives.
 */
function parsePackageBuffer(zipBuffer) {
  if (!Buffer.isBuffer(zipBuffer) || zipBuffer.length < 4) {
    throw Object.assign(new Error('Invalid or empty .spack file'), { status: 400 });
  }
  let zip;
  try {
    zip = new AdmZip(zipBuffer);
  } catch {
    throw Object.assign(new Error('File is not a valid .spack archive'), { status: 400 });
  }

  const entries = zip.getEntries();
  if (entries.length === 0) {
    throw Object.assign(new Error('The .spack archive is empty'), { status: 400 });
  }
  if (entries.length > MAX_ZIP_ENTRIES) {
    throw Object.assign(new Error(`Package exceeds maximum of ${MAX_ZIP_ENTRIES} files`), { status: 400 });
  }

  const parsed = {
    packageName: '',
    sourceProject: '',
    settings: null,
    scenes: new Map(),       // name -> parsed scene object
    prefabs: new Map(),      // name -> content string
    scripts: new Map(),      // name.py -> content string
    objects: new Map(),      // name -> content string
    spritesheets: new Map(), // name -> content string
    animations: new Map(),   // name -> content string
    textures: new Map(),     // filename.(png|tga) -> Buffer
    audio: new Map(),        // filename.(wav|mp3|flac) -> Buffer
    totalBytes: 0,
    totalFiles: 0,
  };

  for (const entry of entries) {
    if (entry.isDirectory) continue;
    const rawName = String(entry.entryName || '').replace(/^\.\//, '');
    if (!rawName || rawName.includes('..') || rawName.startsWith('/') || rawName.includes('\\')) {
      throw Object.assign(new Error(`Unsafe path in package: ${rawName}`), { status: 400 });
    }
    const headerSize = Number(entry.header?.size || 0);
    if (headerSize > MAX_SINGLE_FILE || parsed.totalBytes + headerSize > MAX_TOTAL_UNCOMPRESSED) {
      throw Object.assign(new Error('Package exceeds maximum uncompressed size limit (64 MB)'), { status: 400 });
    }

    const buf = entry.getData();
    if (buf.length > MAX_SINGLE_FILE || parsed.totalBytes + buf.length > MAX_TOTAL_UNCOMPRESSED) {
      throw Object.assign(new Error('Package exceeds maximum uncompressed size limit (64 MB)'), { status: 400 });
    }

    const parts = rawName.split('/');
    if (parts.length === 1) {
      if (!ALLOWED_ROOT_FILES.has(rawName)) {
        // Ignore server.json or unknown root files safely (never import tokens/secrets)
        continue;
      }
      if (rawName === 'package.json') {
        try {
          const m = JSON.parse(buf.toString('utf8'));
          if (typeof m?.name === 'string') parsed.packageName = m.name.trim().slice(0, 64);
          if (typeof m?.sourceProject === 'string') parsed.sourceProject = m.sourceProject.trim().slice(0, 64);
        } catch { /* ignore */ }
      } else if (rawName === 'manifest.json') {
        try {
          const m = JSON.parse(buf.toString('utf8'));
          if (!parsed.packageName && typeof m?.name === 'string') parsed.packageName = m.name.trim().slice(0, 64);
          if (!parsed.sourceProject && typeof m?.name === 'string') parsed.sourceProject = m.name.trim().slice(0, 64);
        } catch { /* ignore */ }
      } else if (rawName === 'project.json') {
        try {
          const s = JSON.parse(buf.toString('utf8'));
          if (s && typeof s === 'object' && !Array.isArray(s)) parsed.settings = s;
        } catch {
          throw Object.assign(new Error('Invalid project.json in package'), { status: 400 });
        }
      }
      continue;
    }

    if (parts.length !== 2 || !ALLOWED_DIRS.has(parts[0])) continue;
    const [dir, file] = parts;
    if (!isSafeName(file)) {
      throw Object.assign(new Error(`Unsafe asset filename in package: ${rawName}`), { status: 400 });
    }

    parsed.totalBytes += buf.length;
    parsed.totalFiles += 1;

    if (dir === 'scenes') {
      if (!file.endsWith('.scene')) continue;
      const scName = stripExt(file, '.scene');
      if (!isSafeName(scName)) continue;
      try {
        const scObj = unwrapScene(JSON.parse(buf.toString('utf8')));
        if (!scObj || typeof scObj !== 'object') throw new Error('bad scene');
        parsed.scenes.set(scName, scObj);
      } catch {
        throw Object.assign(new Error(`Invalid JSON in ${rawName}`), { status: 400 });
      }
    } else if (dir === 'prefabs') {
      if (!file.endsWith('.prefab')) continue;
      const name = stripExt(file, '.prefab');
      const text = buf.toString('utf8');
      try {
        JSON.parse(text);
      } catch {
        throw Object.assign(new Error(`Invalid JSON in ${rawName}`), { status: 400 });
      }
      parsed.prefabs.set(name, text);
    } else if (dir === 'scripts') {
      if (!file.endsWith('.py')) continue;
      parsed.scripts.set(file, buf.toString('utf8'));
    } else if (dir === 'objects') {
      if (!file.endsWith('.objasset')) continue;
      parsed.objects.set(stripExt(file, '.objasset'), buf.toString('utf8'));
    } else if (dir === 'spritesheets') {
      if (!file.endsWith('.ssheet')) continue;
      parsed.spritesheets.set(stripExt(file, '.ssheet'), buf.toString('utf8'));
    } else if (dir === 'animations') {
      if (!file.endsWith('.anim')) continue;
      parsed.animations.set(stripExt(file, '.anim'), buf.toString('utf8'));
    } else if (dir === 'textures') {
      if (!/\.(png|tga)$/i.test(file)) continue;
      if (!isValidTextureBuffer(file, buf)) {
        throw Object.assign(new Error(`Invalid image file in package: ${rawName}`), { status: 400 });
      }
      parsed.textures.set(file, buf);
    } else if (dir === 'audio') {
      if (!/\.(wav|mp3|flac)$/i.test(file)) continue;
      if (!isValidAudioBuffer(file, buf)) {
        throw Object.assign(new Error(`Invalid audio file in package: ${rawName}`), { status: 400 });
      }
      parsed.audio.set(file, buf);
    }
  }

  return parsed;
}

/**
 * Inspect an uploaded `.spack` buffer against an optional target projectId (for conflict flags).
 */
function inspectPackage(zipBuffer, targetProjectId = null) {
  const pkg = parsePackageBuffer(zipBuffer);

  const existingScenes = new Set();
  const existingAssets = { prefabs: new Set(), scripts: new Set(), objects: new Set(), textures: new Set(), audio: new Set() };
  if (targetProjectId) {
    existingScenes.add('main');
    for (const r of db.prepare('SELECT name FROM project_scenes WHERE project_id = ?').all(targetProjectId)) {
      existingScenes.add(r.name);
    }
    for (const r of db.prepare('SELECT type, name FROM assets_text WHERE project_id = ?').all(targetProjectId)) {
      if (existingAssets[r.type]) existingAssets[r.type].add(r.name);
    }
    const texDir = path.join(uploadsDir, targetProjectId, 'textures');
    if (fs.existsSync(texDir)) {
      for (const entry of fs.readdirSync(texDir)) {
        if (/\.(png|tga)$/i.test(entry)) {
          existingAssets.textures.add(entry.replace(/\.(png|tga)$/i, ''));
        }
      }
    }
    const audioDir = path.join(uploadsDir, targetProjectId, 'audio');
    if (fs.existsSync(audioDir)) {
      for (const entry of fs.readdirSync(audioDir)) {
        if (/\.(wav|mp3|flac)$/i.test(entry)) existingAssets.audio.add(entry);
      }
    }
  }

  const objectsList = [];
  const linkedTexFiles = new Set();
  for (const [name, content] of pkg.objects) {
    const meta = parseKeyValueAsset(content);
    const sheetName = stripExt(meta.spritesheet || name, '.ssheet');
    const sheetText = pkg.spritesheets.get(sheetName) || '';
    const sheetMeta = parseKeyValueAsset(sheetText);
    const texBase = path.basename(sheetMeta.texture || sheetName);
    const stem = texBase.replace(/\.(tga|png)$/i, '');
    let bytes = Buffer.byteLength(content, 'utf8') + Buffer.byteLength(sheetText, 'utf8');
    const animName = stripExt(meta.animations || name, '.anim');
    if (pkg.animations.has(animName)) bytes += Buffer.byteLength(pkg.animations.get(animName), 'utf8');
    let hasTexture = false;
    for (const tk of new Set([`${stem}.tga`, `${stem}.png`, texBase])) {
      if (pkg.textures.has(tk)) {
        bytes += pkg.textures.get(tk).length;
        hasTexture = true;
        linkedTexFiles.add(tk);
      }
    }
    objectsList.push({ name, exists: existingAssets.objects.has(name), bytes, hasTexture });
  }

  // Standalone textures (present in archive but not already owned by an object entry)
  const standaloneTexByStem = new Map();
  for (const [file, buf] of pkg.textures) {
    if (linkedTexFiles.has(file)) continue;
    const stem = file.replace(/\.(png|tga)$/i, '');
    standaloneTexByStem.set(stem, (standaloneTexByStem.get(stem) || 0) + buf.length);
  }
  const texturesList = [...standaloneTexByStem.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([name, bytes]) => ({ name, exists: existingAssets.textures.has(name), bytes }));

  return {
    packageName: pkg.packageName || 'Shared Package',
    sourceProject: pkg.sourceProject || '',
    hasSettings: Boolean(pkg.settings),
    totalFiles: pkg.totalFiles,
    totalBytes: pkg.totalBytes,
    items: {
      scenes: [...pkg.scenes.entries()].map(([name, sc]) => ({
        name,
        exists: existingScenes.has(name),
        bytes: Buffer.byteLength(JSON.stringify(sc), 'utf8'),
        entityCount: Array.isArray(sc.entities) ? sc.entities.length : 0,
      })),
      prefabs: [...pkg.prefabs.entries()].map(([name, content]) => ({
        name,
        exists: existingAssets.prefabs.has(name),
        bytes: Buffer.byteLength(content, 'utf8'),
      })),
      scripts: [...pkg.scripts.entries()].map(([name, content]) => ({
        name,
        exists: existingAssets.scripts.has(name),
        bytes: Buffer.byteLength(content, 'utf8'),
      })),
      objects: objectsList,
      textures: texturesList,
      audio: [...pkg.audio.entries()]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([name, buf]) => ({
          name,
          exists: existingAssets.audio.has(name),
          bytes: buf.length,
        })),
    },
  };
}

/**
 * Import selected (or all) items from a `.spack` archive into an existing project.
 */
function importPackageIntoProject(projectId, zipBuffer, selection = null) {
  const pkg = parsePackageBuffer(zipBuffer);
  const overwrite = selection?.overwrite !== false;

  const pickSet = (arr, map) => {
    if (!selection || !Array.isArray(arr)) return new Set(map.keys());
    return new Set(arr.filter((k) => map.has(k)));
  };

  const wantScenes = pickSet(selection?.scenes, pkg.scenes);
  const wantPrefabs = pickSet(selection?.prefabs, pkg.prefabs);
  const wantScripts = pickSet(selection?.scripts, pkg.scripts);
  const wantObjects = pickSet(selection?.objects, pkg.objects);
  const wantTextures = Array.isArray(selection?.textures)
    ? new Set(selection.textures.filter((s) => typeof s === 'string' && isSafeName(s)))
    : null;
  const wantAudio = pickSet(selection?.audio, pkg.audio);
  const wantSettings = selection ? Boolean(selection.importSettings) : Boolean(pkg.settings);

  const imported = { scenes: [], prefabs: [], scripts: [], objects: [], textures: [], audio: [], settings: false };
  const skipped = { scenes: [], prefabs: [], scripts: [], objects: [], audio: [] };

  const upsertAsset = db.prepare('INSERT OR REPLACE INTO assets_text (project_id, type, name, content) VALUES (?, ?, ?, ?)');
  const hasAsset = db.prepare('SELECT 1 FROM assets_text WHERE project_id = ? AND type = ? AND name = ?');
  const upsertScene = db.prepare('INSERT OR REPLACE INTO project_scenes (project_id, name, scene_data) VALUES (?, ?, ?)');
  const hasScene = db.prepare('SELECT 1 FROM project_scenes WHERE project_id = ? AND name = ?');

  const texturesToWrite = new Map();
  const audioToWrite = new Map();

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const scName of wantScenes) {
      const scObj = pkg.scenes.get(scName);
      const serialized = JSON.stringify(scObj, null, 2);
      if (scName === 'main') {
        if (!overwrite) {
          skipped.scenes.push('main');
          continue;
        }
        db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(serialized, projectId);
        imported.scenes.push('main');
      } else {
        if (!overwrite && hasScene.get(projectId, scName)) {
          skipped.scenes.push(scName);
          continue;
        }
        upsertScene.run(projectId, scName, serialized);
        imported.scenes.push(scName);
      }
    }

    for (const pfName of wantPrefabs) {
      if (!overwrite && hasAsset.get(projectId, 'prefabs', pfName)) {
        skipped.prefabs.push(pfName);
        continue;
      }
      upsertAsset.run(projectId, 'prefabs', pfName, pkg.prefabs.get(pfName));
      imported.prefabs.push(pfName);
    }

    for (const scFile of wantScripts) {
      if (!overwrite && hasAsset.get(projectId, 'scripts', scFile)) {
        skipped.scripts.push(scFile);
        continue;
      }
      upsertAsset.run(projectId, 'scripts', scFile, pkg.scripts.get(scFile));
      imported.scripts.push(scFile);
    }

    for (const objName of wantObjects) {
      if (!overwrite && hasAsset.get(projectId, 'objects', objName)) {
        skipped.objects.push(objName);
        continue;
      }
      const objContent = pkg.objects.get(objName);
      upsertAsset.run(projectId, 'objects', objName, objContent);
      imported.objects.push(objName);

      const objMeta = parseKeyValueAsset(objContent);
      const sheetName = stripExt(objMeta.spritesheet || objName, '.ssheet');
      const animName = stripExt(objMeta.animations || objName, '.anim');

      if (pkg.spritesheets.has(sheetName)) {
        const sContent = pkg.spritesheets.get(sheetName);
        upsertAsset.run(projectId, 'spritesheets', sheetName, sContent);
        const sheetMeta = parseKeyValueAsset(sContent);
        const texBase = path.basename(sheetMeta.texture || sheetName);
        const stem = texBase.replace(/\.(tga|png)$/i, '');
        for (const tk of [texBase, `${stem}.tga`, `${stem}.png`]) {
          if (pkg.textures.has(tk)) texturesToWrite.set(tk, pkg.textures.get(tk));
        }
      } else {
        for (const tk of [`${objName}.tga`, `${objName}.png`]) {
          if (pkg.textures.has(tk)) texturesToWrite.set(tk, pkg.textures.get(tk));
        }
      }
      if (pkg.animations.has(animName)) {
        upsertAsset.run(projectId, 'animations', animName, pkg.animations.get(animName));
      }
    }

    // Explicitly selected standalone textures
    if (wantTextures && wantTextures.size > 0) {
      const texDirCheck = path.join(uploadsDir, projectId, 'textures');
      for (const texRef of wantTextures) {
        const stem = path.basename(texRef).replace(/\.(png|tga)$/i, '');
        for (const tk of new Set([texRef, `${stem}.png`, `${stem}.tga`])) {
          if (!pkg.textures.has(tk)) continue;
          if (!overwrite && fs.existsSync(path.join(texDirCheck, tk))) continue;
          texturesToWrite.set(tk, pkg.textures.get(tk));
        }
      }
    }

    // If importing a full archive without selective filtering, also bring in any unreferenced textures/sheets/anims
    if (!selection) {
      for (const [sn, sc] of pkg.spritesheets) {
        if (overwrite || !hasAsset.get(projectId, 'spritesheets', sn)) upsertAsset.run(projectId, 'spritesheets', sn, sc);
      }
      for (const [an, ac] of pkg.animations) {
        if (overwrite || !hasAsset.get(projectId, 'animations', an)) upsertAsset.run(projectId, 'animations', an, ac);
      }
      for (const [tk, tb] of pkg.textures) texturesToWrite.set(tk, tb);
    }

    if (wantSettings && pkg.settings) {
      const row = db.prepare('SELECT settings FROM projects WHERE id = ?').get(projectId);
      let cur = {};
      try { cur = JSON.parse(row?.settings || '{}') || {}; } catch { cur = {}; }
      const next = { ...cur };
      if (typeof pkg.settings.defaultPlayerPrefab === 'string' && isSafeName(pkg.settings.defaultPlayerPrefab)) {
        next.defaultPlayerPrefab = pkg.settings.defaultPlayerPrefab;
      }
      if (typeof pkg.settings.initialScene === 'string' && isSafeName(pkg.settings.initialScene)) {
        next.initialScene = pkg.settings.initialScene;
      }
      if (typeof pkg.settings.preventPlayerPushing === 'boolean') {
        next.preventPlayerPushing = pkg.settings.preventPlayerPushing;
      }
      if (typeof pkg.settings.playersTransparent === 'boolean') {
        next.playersTransparent = pkg.settings.playersTransparent;
      }
      if (Array.isArray(pkg.settings.physicsLayers)) {
        const layers = pkg.settings.physicsLayers
          .filter((s) => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9 _-]{0,31}$/.test(s.trim()))
          .map((s) => s.trim())
          .slice(0, 16);
        if (layers.length > 0) next.physicsLayers = [...new Set(layers)];
      }
      if (Array.isArray(pkg.settings.categories)) {
        const cats = pkg.settings.categories
          .filter((s) => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(s.trim()))
          .map((s) => s.trim())
          .slice(0, 64);
        if (cats.length > 0) next.categories = [...new Set(cats)];
      }
      if (Array.isArray(pkg.settings.keybinds)) {
        next.keybinds = pkg.settings.keybinds
          .filter((k) => k && typeof k.key === 'string' && typeof k.action === 'string' && k.key.trim() && k.action.trim())
          .slice(0, 32)
          .map((k) => ({ key: k.key.trim().slice(0, 24), action: k.action.trim().slice(0, 64) }));
      }
      db.prepare('UPDATE projects SET settings = ? WHERE id = ?').run(JSON.stringify(next), projectId);
      imported.settings = true;
    }
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }

  // Write validated texture files atomically to uploadsDir/<projectId>/textures/
  if (texturesToWrite.size > 0) {
    const texDir = path.join(uploadsDir, projectId, 'textures');
    fs.mkdirSync(texDir, { recursive: true });
    for (const [file, buf] of texturesToWrite) {
      const dest = path.join(texDir, file);
      const tmp = `${dest}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      imported.textures.push(file);
    }
  }

  // Write validated audio files atomically to uploadsDir/<projectId>/audio/
  if (wantAudio.size > 0) {
    const audioDir = path.join(uploadsDir, projectId, 'audio');
    fs.mkdirSync(audioDir, { recursive: true });
    for (const file of wantAudio) {
      const dest = path.join(audioDir, file);
      if (!overwrite && fs.existsSync(dest)) {
        skipped.audio.push(file);
        continue;
      }
      audioToWrite.set(file, pkg.audio.get(file));
    }
    for (const [file, buf] of audioToWrite) {
      const dest = path.join(audioDir, file);
      const tmp = `${dest}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      fs.writeFileSync(tmp, buf);
      fs.renameSync(tmp, dest);
      imported.audio.push(file);
    }
  }

  return { imported, skipped };
}

module.exports = {
  buildSelectivePackage,
  parsePackageBuffer,
  inspectPackage,
  importPackageIntoProject,
  EXTENSIONS,
};
