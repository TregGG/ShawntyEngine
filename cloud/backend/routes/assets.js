const express = require('express');
const router = express.Router();
const db = require('../db');
const { authenticateToken } = require('../middleware/auth');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const crypto = require('crypto');
const os = require('os');
const { uploadsDir } = require('../config');
const { ASSET_TYPES, isSafeName, isSafeLine } = require('../lib/validate');
const { requireProjectRole } = require('../lib/access');
const { AUDIO_EXTENSIONS, AUDIO_MIME, isValidAudioBuffer } = require('../lib/audio');
const serverManager = require('../services/serverManager');

function hashContent(text) {
    return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex').slice(0, 16);
}

const run = promisify(execFile);
const MAX_FRAMES = 4096;
const IMAGE_FORMATS = { '.png': 'png', '.tga': 'tga', '.jpg': 'jpeg', '.jpeg': 'jpeg', '.gif': 'gif', '.webp': 'webp', '.bmp': 'bmp' };
const LIMITS = ['-limit', 'memory', '256MiB', '-limit', 'map', '256MiB', '-limit', 'disk', '0',
    '-limit', 'width', '8192', '-limit', 'height', '8192', '-limit', 'time', '20'];

// Never through a shell. ImageMagick 7 is `magick`; version 6 is `convert`/`identify`.
async function imageMagick(tool, args) {
    const options = { timeout: 30000 };
    try {
        return await run('magick', tool === 'convert' ? args : [tool, ...args], options);
    } catch (err) {
        if (err.code !== 'ENOENT') throw err;
        return run(tool, args, options);
    }
}

// Explicit formats, so file contents cannot select another ImageMagick coder.
// [0] takes only the first frame of animated inputs.
const inputImage = (file) => `${IMAGE_FORMATS[path.extname(file).toLowerCase()]}:${file}[0]`;
const outputImage = (file) => `${IMAGE_FORMATS[path.extname(file).toLowerCase()]}:${file}`;

// Temporary files keep readers from seeing half-written images.
async function writeImage(inputs, dest, extra = []) {
    const ext = path.extname(dest);
    const temp = path.join(os.tmpdir(), `shawnty_${crypto.randomUUID()}${ext}`);
    try {
        await imageMagick('convert', [...LIMITS, ...inputs.map(inputImage), ...extra, outputImage(temp)]);
        await fs.promises.copyFile(temp, dest);
    } finally {
        await fs.promises.rm(temp, { force: true });
    }
}

const texturesDirFor = (projectId) => path.join(uploadsDir, projectId, 'textures');
const audioDirFor = (projectId) => path.join(uploadsDir, projectId, 'audio');

const audioUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const ok = AUDIO_EXTENSIONS.has(ext);
        cb(ok ? null : Object.assign(new Error('Unsupported audio type (use .wav, .mp3, or .flac)'), { status: 400 }), ok);
    }
});

const handleAudioUpload = (req, res, next) => {
    audioUpload.single('file')(req, res, (err) => {
        if (err) return res.status(err.status || 400).json({ error: err.message || 'Audio upload failed' });
        if (!req.file || !req.file.buffer) return res.status(400).json({ error: 'No audio file uploaded' });
        next();
    });
};

router.use(authenticateToken);

// Middleware to check project role (GET = viewer+, write = editor+)
const checkProjectOwnership = (req, res, next) => {
    const projectId = req.params.projectId;
    const minRole = req.method === 'GET' ? 'viewer' : 'editor';
    try {
        const access = requireProjectRole(projectId, req.user.id, minRole);
        if (!access) return res.status(404).json({ error: "Project not found or unauthorized" });
        req.projectAccess = access;
        next();
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
};

const upload = multer({
    storage: multer.diskStorage({
        destination: os.tmpdir(),
        filename: (req, file, cb) => cb(null, `shawnty_${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`)
    }),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (req, file, cb) => {
        const ok = path.extname(file.originalname).toLowerCase() in IMAGE_FORMATS;
        cb(ok ? null : Object.assign(new Error('Unsupported image type'), { status: 400 }), ok);
    }
});

router.param('type', (req, res, next, type) => {
    if (!ASSET_TYPES.includes(type)) return res.status(404).json({ error: "Unknown asset type" });
    next();
});
router.param('name', (req, res, next, name) => {
    if (!isSafeName(name)) return res.status(400).json({ error: "Invalid name" });
    next();
});

function isValidClips(clips) {
    return Array.isArray(clips) && clips.length <= 256 && clips.every(c =>
        c && isSafeLine(c.name) && Array.isArray(c.frames) && c.frames.length <= MAX_FRAMES &&
        c.frames.every(f => f && [f.frame, f.duration].every(v => v === undefined || Number.isFinite(v))));
}

// Returns the sheet text, or null if the grid is invalid.
function gridSheet(body, name) {
    const { texture = name, width = 32, height = 32, cols = 1, rows = 1 } = body;
    const ints = [width, height, cols, rows];
    if (!isSafeName(texture) || !ints.every(v => Number.isInteger(v) && v > 0 && v <= 8192) || cols * rows > MAX_FRAMES) return null;
    const lines = [`texture:${texture}`];
    for (let i = 0; i < cols * rows; i++) {
        lines.push(`${i}: x=${(i % cols) * width} y=${Math.floor(i / cols) * height} w=${width} h=${height}`);
    }
    return lines.join('\n') + '\n';
}

function parsePythonScriptMeta(content) {
    const classes = [];
    const lines = String(content || '').split(/\r?\n/);
    let current = null;
    let pendingHeader = null;

    const stripComment = (raw) => {
        let quote = null;
        for (let i = 0; i < raw.length; i++) {
            const ch = raw[i];
            if (quote) {
                if (ch === '\\') { i++; continue; }
                if (ch === quote) quote = null;
            } else if (ch === '"' || ch === "'") {
                quote = ch;
            } else if (ch === '#') {
                return raw.slice(0, i).trim();
            }
        }
        return raw.trim();
    };

    const parseDefault = (valRaw) => {
        if (/^-?\d+(?:\.\d+)?$/.test(valRaw)) return { type: 'number', value: Number(valRaw) };
        if (valRaw === 'True' || valRaw === 'False') return { type: 'boolean', value: valRaw === 'True' };
        if (/^(['"])(.*)\1$/.test(valRaw)) return { type: 'string', value: valRaw.slice(1, -1) };
        if (valRaw === 'None') return { type: 'string', value: '' };
        const vecMatch = valRaw.match(/^(?:(?:shawnty\.)?Vec2)?\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)$/);
        if (vecMatch) return { type: 'vec2', value: [Number(vecMatch[1]), Number(vecMatch[2])] };
        const arrMatch = valRaw.match(/^\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\]$/);
        if (arrMatch) return { type: 'vec2', value: [Number(arrMatch[1]), Number(arrMatch[2])] };
        return null;
    };

    const mapAnnotationType = (rawType) => {
        const unwrapped = String(rawType || '').trim().replace(/^Optional\[(.+)\]$/, '$1').trim();
        const t = unwrapped.replace(/^shawnty\./, '').trim();
        if (t === 'Prefab') return 'prefab';
        if (t === 'Sprite') return 'sprite';
        if (t === 'Scene') return 'scene';
        if (t === 'Entity') return 'entity';
        if (t === 'Raycast') return 'raycast';
        if (t === 'Vec2') return 'vec2';
        if (t === 'Color') return 'color';
        if (t === 'int' || t === 'float') return 'number';
        if (t === 'bool') return 'boolean';
        if (t === 'str') return 'string';
        return null;
    };

    const upsertProp = (cls, prop) => {
        const withHeader = pendingHeader ? { ...prop, header: pendingHeader } : prop;
        pendingHeader = null;
        const idx = cls.properties.findIndex(p => p.name === withHeader.name);
        if (idx === -1) cls.properties.push(withHeader);
        else cls.properties[idx] = { ...cls.properties[idx], ...withHeader };
    };

    for (const rawLine of lines) {
        const classMatch = rawLine.match(/^class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\([^)]*\))?\s*:/);
        if (classMatch) {
            current = { name: classMatch[1], properties: [] };
            pendingHeader = null;
            classes.push(current);
            continue;
        }
        if (!current) continue;
        if (rawLine.length > 0 && !/^\s/.test(rawLine) && !rawLine.startsWith('#')) {
            current = null;
            pendingHeader = null;
            continue;
        }

        // Section header decorator: # @header("Combat") or # @header(Combat)
        const headerMatch = rawLine.match(/^\s*#\s*@header\(\s*['"]?([^)'"]+)['"]?\s*\)/);
        if (headerMatch) {
            pendingHeader = headerMatch[1].trim();
            continue;
        }

        // Range slider decorator: # @export_range(0, 100[, 1]) var
        const rangeMatch = rawLine.match(/^\s*#\s*@export_range\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(\d+(?:\.\d+)?))?\s*\)\s+([A-Za-z_][A-Za-z0-9_]*)/);
        if (rangeMatch) {
            const min = Number(rangeMatch[1]);
            const max = Number(rangeMatch[2]);
            const step = rangeMatch[3] ? Number(rangeMatch[3]) : (Number.isInteger(min) && Number.isInteger(max) ? 1 : 0.1);
            upsertProp(current, { name: rangeMatch[4], type: 'range', min, max, step, default: min });
            continue;
        }

        // Color picker decorator: # @export_color var
        const colorMatch = rawLine.match(/^\s*#\s*@export_color\s+([A-Za-z_][A-Za-z0-9_]*)/);
        if (colorMatch) {
            upsertProp(current, { name: colorMatch[1], type: 'color', default: '#ffffff' });
            continue;
        }

        // Comment decorators: # @export_prefab var, # @export_sprite var, # @export_scene var, # @export_entity var, # @export_raycast var
        const exportKindMatch = rawLine.match(/^\s*#\s*@export_(prefab|sprite|scene|entity|raycast)\s+([A-Za-z_][A-Za-z0-9_]*)/);
        if (exportKindMatch) {
            upsertProp(current, { name: exportKindMatch[2], type: exportKindMatch[1], default: '' });
            continue;
        }

        // Comment enum decorator: # @export_enum(Red, Green, Blue) var  OR  # @export_enum(scenes|prefabs|sprites) var
        const enumMatch = rawLine.match(/^\s*#\s*@export_enum\(([^)]+)\)\s+([A-Za-z_][A-Za-z0-9_]*)/);
        if (enumMatch) {
            const options = enumMatch[1].split(',').map(s => s.trim()).filter(Boolean);
            const name = enumMatch[2];
            const special = options.length === 1 && ({ scenes: 'scene', prefabs: 'prefab', sprites: 'sprite' }[options[0]]);
            upsertProp(current, special
                ? { name, type: special, default: '' }
                : { name, type: 'enum', options, default: options[0] || '' });
            continue;
        }

        // Class-level annotated property: e.g. bullet_prefab: shawnty.Prefab = "bullet" or sight: Optional[shawnty.Raycast] = "sight"
        const typedMatch = rawLine.match(/^(?:    |\t)([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([A-Za-z_][A-Za-z0-9_.\[\]]*)\s*(?:=\s*(.+))?$/);
        if (typedMatch && !rawLine.trim().startsWith('def ')) {
            const name = typedMatch[1];
            const mapped = mapAnnotationType(typedMatch[2]);
            if (mapped) {
                const valRaw = typedMatch[3] ? stripComment(typedMatch[3]) : '';
                const parsed = valRaw ? parseDefault(valRaw) : null;
                const def = parsed ? parsed.value
                    : mapped === 'number' ? 0
                    : mapped === 'boolean' ? false
                    : mapped === 'vec2' ? [0, 0]
                    : mapped === 'color' ? '#ffffff'
                    : '';
                upsertProp(current, { name, type: mapped, default: def });
                continue;
            }
        }

        // Class-level plain property: indented by 4 spaces (or tab), not inside def
        const propMatch = rawLine.match(/^(?:    |\t)([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$/);
        if (propMatch && !rawLine.trim().startsWith('def ')) {
            const name = propMatch[1];
            const valRaw = stripComment(propMatch[2]);
            const parsed = parseDefault(valRaw);
            if (!parsed) continue;
            const existing = current.properties.find(p => p.name === name);
            if (existing) {
                existing.default = parsed.value;
                if (pendingHeader) {
                    existing.header = pendingHeader;
                    pendingHeader = null;
                }
            } else {
                const item = { name, type: parsed.type, default: parsed.value };
                if (pendingHeader) {
                    item.header = pendingHeader;
                    pendingHeader = null;
                }
                current.properties.push(item);
            }
        }
    }
    return classes;
}

// Pure AST Python syntax check (never executes user code)
router.post('/:projectId/scripts/check', checkProjectOwnership, (req, res) => {
    const content = (req.body || {}).content;
    if (typeof content !== 'string' || content.length > 512 * 1024) {
        return res.status(400).json({ error: "Invalid script content" });
    }
    const { execFile: execFileRaw } = require('child_process');
    const pyCheck = `import ast, json, sys
src = sys.stdin.read()
try:
    ast.parse(src)
    print(json.dumps({"ok": True}))
except SyntaxError as e:
    print(json.dumps({"ok": False, "line": e.lineno or 1, "col": e.offset or 1, "message": e.msg or "Syntax error"}))
`;
    const child = execFileRaw('python3', ['-I', '-c', pyCheck], { timeout: 3000, maxBuffer: 64 * 1024 }, (err, stdout) => {
        if (err) return res.json({ ok: true, skipped: true });
        try {
            return res.json(JSON.parse(stdout.trim()));
        } catch {
            return res.json({ ok: true, skipped: true });
        }
    });
    child.stdin.end(content);
});

// AUDIO (.wav, .mp3, .flac)
router.get('/:projectId/audio', checkProjectOwnership, (req, res) => {
    const dir = audioDirFor(req.params.projectId);
    if (!fs.existsSync(dir)) return res.json([]);
    const list = [];
    for (const entry of fs.readdirSync(dir)) {
        const ext = path.extname(entry).toLowerCase();
        if (AUDIO_EXTENSIONS.has(ext) && isSafeName(entry)) list.push(entry);
    }
    res.json(list.sort());
});

router.post('/:projectId/audio/upload', checkProjectOwnership, handleAudioUpload, (req, res) => {
    try {
        const ext = path.extname(req.file.originalname || '').toLowerCase();
        const stem = path.parse(req.file.originalname || 'sound').name
            .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^-+/, '').slice(0, 80) || 'sound';
        const filename = `${stem}${ext}`;
        if (!isSafeName(filename)) return res.status(400).json({ error: "Invalid audio filename" });
        if (!isValidAudioBuffer(filename, req.file.buffer)) {
            return res.status(400).json({ error: "Invalid or corrupted audio file header" });
        }

        const dir = audioDirFor(req.params.projectId);
        fs.mkdirSync(dir, { recursive: true });
        const dest = path.join(dir, filename);
        const tmp = `${dest}.${crypto.randomBytes(4).toString('hex')}.tmp`;
        fs.writeFileSync(tmp, req.file.buffer);
        fs.renameSync(tmp, dest);

        serverManager.reloadServer(req.params.projectId);
        res.json({ status: "ok", name: filename, clip: stem, size: req.file.buffer.length });
    } catch (err) {
        console.error('Audio upload failed:', err.message);
        res.status(500).json({ error: "Failed to save audio file" });
    }
});

router.get('/:projectId/audio/:name/file', checkProjectOwnership, (req, res) => {
    const dir = audioDirFor(req.params.projectId);
    const reqName = req.params.name;
    let filePath = path.join(dir, reqName);
    if (!fs.existsSync(filePath)) {
        // Also allow resolving clip stem without extension
        for (const ext of AUDIO_EXTENSIONS) {
            const candidate = path.join(dir, `${reqName}${ext}`);
            if (fs.existsSync(candidate)) { filePath = candidate; break; }
        }
    }
    if (!fs.existsSync(filePath)) return res.status(404).json({ error: "Audio clip not found" });
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', AUDIO_MIME[ext] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(path.resolve(filePath));
});

router.delete('/:projectId/audio/:name', checkProjectOwnership, (req, res) => {
    const dir = audioDirFor(req.params.projectId);
    const target = path.join(dir, req.params.name);
    if (!fs.existsSync(target)) return res.status(404).json({ error: "Audio clip not found" });
    fs.rmSync(target, { force: true });
    serverManager.reloadServer(req.params.projectId);
    res.json({ status: "ok" });
});

// TEXTURES
router.get('/:projectId/textures', checkProjectOwnership, (req, res) => {
    const dir = texturesDirFor(req.params.projectId);
    if (!fs.existsSync(dir)) return res.json([]);
    const seen = new Set();
    for (const entry of fs.readdirSync(dir)) {
        if (entry.toLowerCase().endsWith('.png')) seen.add(entry.slice(0, -4));
    }
    res.json([...seen].sort());
});

router.delete('/:projectId/textures/:name', checkProjectOwnership, (req, res) => {
    const dir = texturesDirFor(req.params.projectId);
    const png = path.join(dir, `${req.params.name}.png`);
    const tga = path.join(dir, `${req.params.name}.tga`);
    let removed = false;
    for (const f of [png, tga]) {
        if (fs.existsSync(f)) { fs.rmSync(f, { force: true }); removed = true; }
    }
    if (!removed) return res.status(404).json({ error: "Texture not found" });
    serverManager.reloadServer(req.params.projectId);
    res.json({ status: "ok" });
});

router.post('/:projectId/assets/upload', checkProjectOwnership, upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const tempPath = req.file.path;
    try {
        // Spaces and symbols in uploaded names become underscores
        const name = path.parse(req.file.originalname).name
            .replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^-+/, '').slice(0, 90);
        if (!isSafeName(name)) return res.status(400).json({ error: "Invalid file name" });

        const dir = texturesDirFor(req.params.projectId);
        fs.mkdirSync(dir, { recursive: true });
        // The engine reads only uncompressed, bottom-up 24/32-bit TGA
        await writeImage([tempPath], path.join(dir, `${name}.png`));
        await writeImage([tempPath], path.join(dir, `${name}.tga`), ['-compress', 'none', '-type', 'TrueColorAlpha']);
        serverManager.reloadServer(req.params.projectId);
        res.json({ status: "ok", name, filename: `${name}.tga` });
    } catch (err) {
        console.error('Image conversion failed:', err.message);
        res.status(422).json({ error: "Image conversion failed" });
    } finally {
        fs.rmSync(tempPath, { force: true });
    }
});

router.get('/:projectId/textures/:name/image', checkProjectOwnership, (req, res) => {
    const projectId = req.params.projectId;
    const name = req.params.name;
    const pngPath = path.join(texturesDirFor(projectId), `${name}.png`);
    
    if (fs.existsSync(pngPath)) {
        res.sendFile(pngPath);
    } else {
        res.status(404).json({ error: "Texture not found" });
    }
});

// TEXT ASSETS (spritesheets, animations, objects, scripts, prefabs)
router.get('/:projectId/:type', checkProjectOwnership, (req, res) => {
    const { projectId, type } = req.params;
    try {
        const stmt = db.prepare('SELECT name FROM assets_text WHERE project_id = ? AND type = ?');
        const rows = stmt.all(projectId, type);
        res.json(rows.map(r => r.name));
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.get('/:projectId/:type/:name', checkProjectOwnership, (req, res) => {
    const { projectId, type, name } = req.params;
    try {
        const stmt = db.prepare('SELECT content FROM assets_text WHERE project_id = ? AND type = ? AND name = ?');
        const row = stmt.get(projectId, type, name);
        if (!row) return res.status(404).json({ error: "Asset not found" });
        
        // Match the python backend's response format
        if (type === 'animations') {
            const clips = [];
            let currentClip = null;
            row.content.trim().split('\n').forEach(line => {
                line = line.trim();
                if (line.startsWith('clip:')) {
                    if (currentClip) clips.push(currentClip);
                    currentClip = { name: line.split(':')[1].trim(), frames: [] };
                } else if (currentClip && line.includes(':')) {
                    const parts = line.split(':')[1].trim().split(' ');
                    const frameData = {};
                    parts.forEach(p => {
                        if (p.includes('=')) {
                            const [k, v] = p.split('=');
                            frameData[k] = v.includes('.') ? parseFloat(v) : parseInt(v);
                        }
                    });
                    currentClip.frames.push(frameData);
                }
            });
            if (currentClip) clips.push(currentClip);
            return res.json({ name, clips });
        } else if (type === 'objects') {
            const data = {};
            row.content.trim().split('\n').forEach(line => {
                if (line.includes(':')) {
                    const [k, v] = line.split(':');
                    data[k.trim()] = v.trim();
                }
            });
            return res.json({ name, ...data });
        } else if (type === 'scripts') {
            return res.json({ name, content: row.content, contentHash: hashContent(row.content), classes: parsePythonScriptMeta(row.content) });
        }
        
        res.json({ name, content: row.content, contentHash: hashContent(row.content) });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.post('/:projectId/:type', checkProjectOwnership, (req, res) => {
    const { projectId, type } = req.params;
    const body = req.body || {};
    let name = body.name || 'new_asset';
    let content = body.content || '';
    if (!isSafeName(name)) return res.status(400).json({ error: "Invalid name" });
    if (typeof content !== 'string') return res.status(400).json({ error: "Invalid content" });

    if (type === 'spritesheets') {
        content = gridSheet(body, name);
        if (content === null) return res.status(400).json({ error: "Invalid spritesheet grid" });
    } else if (type === 'animations') {
        const clips = body.clips || [{ name: 'idle', frames: [{ frame: 0, duration: 1.0 }] }];
        if (!isValidClips(clips)) return res.status(400).json({ error: "Invalid clips" });
        const lines = [];
        clips.forEach(clip => {
            lines.push(`clip:${clip.name}`);
            clip.frames.forEach((frame, i) => {
                lines.push(`${i}: frame=${frame.frame !== undefined ? frame.frame : i} duration=${frame.duration !== undefined ? frame.duration : 0.1}`);
            });
        });
        content = lines.join('\n') + '\n';
    } else if (type === 'objects') {
        const spritesheet = body.spritesheet || name;
        const animations = body.animations || name;
        if (!isSafeName(spritesheet) || !isSafeName(animations)) return res.status(400).json({ error: "Invalid name" });
        content = `spritesheet:${spritesheet}\nanimations:${animations}\n`;
    } else if (type === 'scripts') {
        if (!name.endsWith('.py')) name += '.py';
        if (!content.trim()) {
            const classname = name.replace('.py', '').replace(/[^A-Za-z0-9_]/g, '_').replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()).replace(/ /g, '') || 'MyScript';
            content = `"""\n${name} — ShawntyEngine script\n"""\nimport shawnty\nfrom shawnty import Vec2\n\n\nclass ${classname}:\n    def OnStart(self, entity, input):\n        pass\n\n    def OnUpdate(self, entity, dt, input):\n        pass\n`;
        }
    } else if (type === 'prefabs') {
        if (!content.trim()) {
            const displayName = name.replace(/\.prefab$/i, '').replace(/[_-]+/g, ' ').replace(/\b\w/g, l => l.toUpperCase());
            content = JSON.stringify({
                version: 1,
                prefab: {
                    name: displayName,
                    category: 'Environment',
                    components: {
                        transform: { position: [0, 0], size: [1, 1], rotation: 0 },
                    },
                },
            }, null, 2);
        }
    }

    try {
        const stmt = db.prepare('INSERT INTO assets_text (project_id, type, name, content) VALUES (?, ?, ?, ?)');
        stmt.run(projectId, type, name, content);
        serverManager.reloadServer(req.params.projectId);
        res.json({ status: "ok", name });
    } catch (err) {
        if (db.isUniqueViolation(err)) {
            res.status(409).json({ error: "Asset already exists" });
        } else {
            res.status(500).json({ error: "Server error" });
        }
    }
});

router.put('/:projectId/:type/:name', checkProjectOwnership, (req, res) => {
    const { projectId, type, name } = req.params;
    const body = req.body || {};
    let content = body.content || '';

    if (typeof content !== 'string') return res.status(400).json({ error: "Invalid content" });
    if (type === 'spritesheets' && body.cols !== undefined) {
        content = gridSheet(body, name);
        if (content === null) return res.status(400).json({ error: "Invalid spritesheet grid" });
    } else if (type === 'animations' && body.clips) {
        if (!isValidClips(body.clips)) return res.status(400).json({ error: "Invalid clips" });
        const lines = [];
        body.clips.forEach(clip => {
            lines.push(`clip:${clip.name}`);
            clip.frames.forEach((frame, i) => {
                lines.push(`${i}: frame=${frame.frame !== undefined ? frame.frame : i} duration=${frame.duration !== undefined ? frame.duration : 0.1}`);
            });
        });
        content = lines.join('\n') + '\n';
    }

    try {
        const existing = db.prepare('SELECT content FROM assets_text WHERE project_id = ? AND type = ? AND name = ?').get(projectId, type, name);
        if (!existing) return res.status(404).json({ error: "Asset not found" });
        const currentHash = hashContent(existing.content);
        if (typeof body.baseHash === 'string' && body.baseHash && !body.force && body.baseHash !== currentHash) {
            return res.status(409).json({
                error: "This file was updated by another collaborator.",
                conflict: true,
                currentContent: existing.content,
                currentHash,
            });
        }
        const stmt = db.prepare('UPDATE assets_text SET content = ? WHERE project_id = ? AND type = ? AND name = ?');
        stmt.run(content, projectId, type, name);
        serverManager.reloadServer(req.params.projectId);
        res.json({ status: "ok", name, contentHash: hashContent(content) });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

router.delete('/:projectId/:type/:name', checkProjectOwnership, (req, res) => {
    const { projectId, type, name } = req.params;
    try {
        const info = db.prepare('DELETE FROM assets_text WHERE project_id = ? AND type = ? AND name = ?').run(projectId, type, name);
        if (info.changes === 0) return res.status(404).json({ error: "Asset not found" });
        serverManager.reloadServer(projectId);
        res.json({ status: "ok" });
    } catch (err) {
        res.status(500).json({ error: "Server error" });
    }
});

// Helper: walk entity objects (in scene or nested prefab tree)
function visitEntities(list, fn) {
    if (!Array.isArray(list)) return;
    for (const ent of list) {
        if (!ent || typeof ent !== 'object') continue;
        fn(ent);
        if (Array.isArray(ent.children)) visitEntities(ent.children, fn);
    }
}

function entityReferencesAsset(ent, type, name) {
    const comps = ent.components || {};
    if (type === 'objects') {
        if (comps.sprite?.objectId === name || comps.animator?.objectId === name) return true;
    } else if (type === 'scripts') {
        const target = `scripts/${name}`;
        const list = [];
        if (Array.isArray(comps.scripts)) list.push(...comps.scripts);
        if (comps.script && typeof comps.script === 'object') list.push(comps.script);
        if (list.some(s => s && (s.path === target || s.path === name))) return true;
    } else if (type === 'prefabs') {
        if (ent.prefabRef === name) return true;
        const list = [];
        if (Array.isArray(comps.scripts)) list.push(...comps.scripts);
        if (comps.script && typeof comps.script === 'object') list.push(comps.script);
        for (const s of list) {
            if (s?.properties && Object.values(s.properties).includes(name)) return true;
        }
    }
    return false;
}

function rewriteEntityAssetRef(ent, type, oldName, newName) {
    let changed = false;
    const comps = ent.components || {};
    if (type === 'objects') {
        if (comps.sprite?.objectId === oldName) { comps.sprite.objectId = newName; changed = true; }
        if (comps.animator?.objectId === oldName) { comps.animator.objectId = newName; changed = true; }
    } else if (type === 'scripts') {
        const oldPath = `scripts/${oldName}`;
        const newPath = `scripts/${newName}`;
        const rewrite = (s) => {
            if (s && (s.path === oldPath || s.path === oldName)) { s.path = newPath; changed = true; }
        };
        if (Array.isArray(comps.scripts)) comps.scripts.forEach(rewrite);
        if (comps.script && typeof comps.script === 'object') rewrite(comps.script);
    } else if (type === 'prefabs') {
        if (ent.prefabRef === oldName) { ent.prefabRef = newName; changed = true; }
        const list = [];
        if (Array.isArray(comps.scripts)) list.push(...comps.scripts);
        if (comps.script && typeof comps.script === 'object') list.push(comps.script);
        for (const s of list) {
            if (!s?.properties) continue;
            for (const [k, v] of Object.entries(s.properties)) {
                if (v === oldName) { s.properties[k] = newName; changed = true; }
            }
        }
    }
    return changed;
}

// Find all references to an asset across scenes, prefabs, and project settings
router.get('/:projectId/:type/:name/references', checkProjectOwnership, (req, res) => {
    const { projectId, type, name } = req.params;
    try {
        const references = [];
        const proj = db.prepare('SELECT scene_data, settings FROM projects WHERE id = ?').get(projectId);
        if (proj) {
            try {
                const settings = JSON.parse(proj.settings || '{}') || {};
                if (type === 'prefabs' && (settings.defaultPlayerPrefab || 'player') === name) {
                    references.push({ kind: 'setting', name: 'Project Settings', entityName: 'Default Player Prefab' });
                }
            } catch { /* ignore */ }
            try {
                const raw = JSON.parse(proj.scene_data || '{}');
                const mainScene = raw.scene || raw;
                if (type === 'prefabs' && mainScene.settings?.playerPrefab === name) {
                    references.push({ kind: 'scene', name: 'main', entityName: 'Scene Player Prefab' });
                }
                visitEntities(mainScene.entities, (ent) => {
                    if (entityReferencesAsset(ent, type, name)) {
                        references.push({ kind: 'scene', name: 'main', entityName: ent.name || 'Entity' });
                    }
                });
            } catch { /* ignore */ }
        }
        const extraScenes = db.prepare('SELECT name, scene_data FROM project_scenes WHERE project_id = ?').all(projectId);
        for (const row of extraScenes) {
            try {
                const raw = JSON.parse(row.scene_data || '{}');
                const sc = raw.scene || raw;
                if (type === 'prefabs' && sc.settings?.playerPrefab === name) {
                    references.push({ kind: 'scene', name: row.name, entityName: 'Scene Player Prefab' });
                }
                visitEntities(sc.entities, (ent) => {
                    if (entityReferencesAsset(ent, type, name)) {
                        references.push({ kind: 'scene', name: row.name, entityName: ent.name || 'Entity' });
                    }
                });
            } catch { /* ignore */ }
        }
        const prefabs = db.prepare("SELECT name, content FROM assets_text WHERE project_id = ? AND type = 'prefabs'").all(projectId);
        for (const pf of prefabs) {
            if (type === 'prefabs' && pf.name === name) continue;
            try {
                const raw = JSON.parse(pf.content || '{}');
                const root = raw.prefab || raw;
                visitEntities([root], (ent) => {
                    if (entityReferencesAsset(ent, type, name)) {
                        references.push({ kind: 'prefab', name: pf.name, entityName: ent.name || pf.name });
                    }
                });
            } catch { /* ignore */ }
        }
        res.json({ count: references.length, references });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Rename an asset and automatically update references in scenes, prefabs & settings
router.post('/:projectId/:type/:name/rename', checkProjectOwnership, (req, res) => {
    const { projectId, type, name } = req.params;
    let newName = String((req.body || {}).newName || '').trim();
    if (type === 'scripts' && newName && !newName.endsWith('.py')) newName += '.py';
    if (!isSafeName(newName)) return res.status(400).json({ error: "Invalid new name" });
    if (newName === name) return res.json({ status: "ok", name: newName, updatedRefs: 0 });

    try {
        const existing = db.prepare('SELECT content FROM assets_text WHERE project_id = ? AND type = ? AND name = ?').get(projectId, type, name);
        if (!existing) return res.status(404).json({ error: "Asset not found" });

        db.prepare('UPDATE assets_text SET name = ? WHERE project_id = ? AND type = ? AND name = ?').run(newName, projectId, type, name);

        let updatedRefs = 0;
        const proj = db.prepare('SELECT scene_data, settings FROM projects WHERE id = ?').get(projectId);
        if (proj) {
            try {
                const raw = JSON.parse(proj.scene_data || '{}');
                const sc = raw.scene || raw;
                let changed = false;
                if (type === 'prefabs' && sc.settings?.playerPrefab === name) {
                    sc.settings.playerPrefab = newName;
                    changed = true;
                    updatedRefs++;
                }
                visitEntities(sc.entities, (ent) => {
                    if (rewriteEntityAssetRef(ent, type, name, newName)) { changed = true; updatedRefs++; }
                });
                if (changed) {
                    db.prepare('UPDATE projects SET scene_data = ? WHERE id = ?').run(JSON.stringify(raw), projectId);
                }
            } catch { /* ignore */ }

            try {
                const settings = JSON.parse(proj.settings || '{}') || {};
                let sChanged = false;
                if (type === 'prefabs' && settings.defaultPlayerPrefab === name) {
                    settings.defaultPlayerPrefab = newName;
                    sChanged = true;
                    updatedRefs++;
                }
                const keyKind = type === 'prefabs' ? 'prefab' : type === 'scripts' ? 'script' : type === 'objects' ? 'sprite' : null;
                if (keyKind && settings.assetTree?.placements && `${keyKind}:${name}` in settings.assetTree.placements) {
                    settings.assetTree.placements[`${keyKind}:${newName}`] = settings.assetTree.placements[`${keyKind}:${name}`];
                    delete settings.assetTree.placements[`${keyKind}:${name}`];
                    sChanged = true;
                }
                if (sChanged) {
                    db.prepare('UPDATE projects SET settings = ? WHERE id = ?').run(JSON.stringify(settings), projectId);
                }
            } catch { /* ignore */ }
        }

        const extraScenes = db.prepare('SELECT name, scene_data FROM project_scenes WHERE project_id = ?').all(projectId);
        for (const row of extraScenes) {
            try {
                const raw = JSON.parse(row.scene_data || '{}');
                const sc = raw.scene || raw;
                let changed = false;
                if (type === 'prefabs' && sc.settings?.playerPrefab === name) {
                    sc.settings.playerPrefab = newName;
                    changed = true;
                    updatedRefs++;
                }
                visitEntities(sc.entities, (ent) => {
                    if (rewriteEntityAssetRef(ent, type, name, newName)) { changed = true; updatedRefs++; }
                });
                if (changed) {
                    db.prepare('UPDATE project_scenes SET scene_data = ? WHERE project_id = ? AND name = ?').run(JSON.stringify(raw), projectId, row.name);
                }
            } catch { /* ignore */ }
        }

        const prefabs = db.prepare("SELECT name, content FROM assets_text WHERE project_id = ? AND type = 'prefabs'").all(projectId);
        for (const pf of prefabs) {
            try {
                const raw = JSON.parse(pf.content || '{}');
                const root = raw.prefab || raw;
                let changed = false;
                visitEntities([root], (ent) => {
                    if (rewriteEntityAssetRef(ent, type, name, newName)) { changed = true; updatedRefs++; }
                });
                if (changed) {
                    db.prepare("UPDATE assets_text SET content = ? WHERE project_id = ? AND type = 'prefabs' AND name = ?").run(JSON.stringify(raw, null, 2), projectId, pf.name);
                }
            } catch { /* ignore */ }
        }

        serverManager.reloadServer(projectId);
        res.json({ status: "ok", name: newName, updatedRefs });
    } catch (err) {
        if (db.isUniqueViolation(err)) return res.status(409).json({ error: "An asset with that name already exists" });
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Duplicate an asset
router.post('/:projectId/:type/:name/duplicate', checkProjectOwnership, (req, res) => {
    const { projectId, type, name } = req.params;
    try {
        const existing = db.prepare('SELECT content FROM assets_text WHERE project_id = ? AND type = ? AND name = ?').get(projectId, type, name);
        if (!existing) return res.status(404).json({ error: "Asset not found" });

        const allNames = new Set(
            db.prepare('SELECT name FROM assets_text WHERE project_id = ? AND type = ?').all(projectId, type).map(r => r.name)
        );
        let target = String((req.body || {}).newName || '').trim();
        if (!target) {
            const isPy = type === 'scripts' && name.endsWith('.py');
            const stem = isPy ? name.slice(0, -3) : name;
            const ext = isPy ? '.py' : '';
            target = `${stem}_copy${ext}`;
            let n = 2;
            while (allNames.has(target)) target = `${stem}_copy_${n++}${ext}`;
        } else if (type === 'scripts' && !target.endsWith('.py')) {
            target += '.py';
        }
        if (!isSafeName(target)) return res.status(400).json({ error: "Invalid name" });
        if (allNames.has(target)) return res.status(409).json({ error: "Asset already exists" });

        db.prepare('INSERT INTO assets_text (project_id, type, name, content) VALUES (?, ?, ?, ?)').run(projectId, type, target, existing.content);
        serverManager.reloadServer(projectId);
        res.json({ status: "ok", name: target });
    } catch (err) {
        if (db.isUniqueViolation(err)) return res.status(409).json({ error: "Asset already exists" });
        console.error(err);
        res.status(500).json({ error: "Server error" });
    }
});

// Helper for appending spritesheet frames (like local editor)
router.post('/:projectId/spritesheets/:name/append', checkProjectOwnership, upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const { projectId, name } = req.params;
    const tempPath = req.file.path;

    try {
        const row = db.prepare("SELECT content FROM assets_text WHERE project_id = ? AND type = 'spritesheets' AND name = ?").get(projectId, name);
        if (!row) return res.status(404).json({ error: "Spritesheet not found" });
        const ssheetContent = row.content;

    const lines = ssheetContent.trim().split('\n');
    let textureName = name;
    const frames = [];

    lines.forEach(line => {
        line = line.trim();
        if (line.startsWith('texture:')) {
            textureName = line.split(':')[1].trim();
        } else if (line.includes(':') && line.includes('=')) {
            const parts = line.split(':');
            const idx = parseInt(parts[0].trim());
            const frameData = {};
            parts[1].trim().split(' ').forEach(p => {
                if (p.includes('=')) {
                    const [k, v] = p.split('=');
                    frameData[k] = parseInt(v);
                }
            });
            frames.push({ idx, ...frameData });
        }
    });

    frames.sort((a, b) => a.idx - b.idx);
    const nextIdx = frames.length;
    let nextX = 0;
    if (frames.length > 0) {
        const last = frames[frames.length - 1];
        nextX = (last.x || 0) + (last.w || 32);
    }

    if (!isSafeName(textureName)) return res.status(400).json({ error: "Invalid texture name" });

    const { stdout } = await imageMagick('identify', [...LIMITS, '-format', '%w %h', inputImage(tempPath)]);
    const [newW, newH] = stdout.trim().split(' ').map(Number);

    const dir = texturesDirFor(projectId);
    fs.mkdirSync(dir, { recursive: true });
    const tgaPath = path.join(dir, `${textureName}.tga`);
    const pngPath = path.join(dir, `${textureName}.png`);
    const tgaOptions = ['-compress', 'none', '-type', 'TrueColorAlpha'];

    const sources = fs.existsSync(tgaPath) ? [tgaPath, tempPath] : [tempPath];
    await writeImage(sources, tgaPath, sources.length > 1 ? ['+append', ...tgaOptions] : tgaOptions);
    await writeImage([tgaPath], pngPath);

    const newContent = `${ssheetContent.trim()}\n${nextIdx}: x=${nextX} y=0 w=${newW} h=${newH}\n`;
    db.prepare("UPDATE assets_text SET content = ? WHERE project_id = ? AND type = 'spritesheets' AND name = ?").run(newContent, projectId, name);

    serverManager.reloadServer(projectId);
    res.json({ status: "ok", frameIndex: nextIdx, x: nextX, y: 0, w: newW, h: newH });
    } catch (err) {
        console.error('Append frame failed:', err.message);
        res.status(500).json({ error: "Failed to append frame" });
    } finally {
        fs.rmSync(tempPath, { force: true });
    }
});

// Phase 6: Atomic save from the embedded Visual Sprite / Pixel Art Mini-Editor
// Accepts a horizontal PNG strip + frame metadata, writes both .png and uncompressed 32-bit .tga,
// and creates or updates spritesheet, animation, and object assets in one reload.
router.post('/:projectId/sprites/pixel-save', checkProjectOwnership, upload.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: "No image file uploaded" });

    const { projectId } = req.params;
    const tempPath = req.file.path;
    const body = req.body || {};

    try {
        const rawName = String(body.name || path.parse(req.file.originalname || 'sprite').name)
            .trim()
            .replace(/[^A-Za-z0-9_-]+/g, '_')
            .replace(/^-+/, '')
            .slice(0, 80);
        if (!rawName || !isSafeName(rawName)) {
            return res.status(400).json({ error: "Invalid sprite name (use letters, numbers, _ or -)" });
        }

        const overwrite = body.overwrite === 'true' || body.overwrite === true;
        const existingObj = db.prepare(
            "SELECT name FROM assets_text WHERE project_id = ? AND type = 'objects' AND name = ?"
        ).get(projectId, rawName);
        if (existingObj && !overwrite) {
            return res.status(409).json({ error: `Sprite '${rawName}' already exists` });
        }

        const { stdout } = await imageMagick('identify', [...LIMITS, '-format', '%w %h', inputImage(tempPath)]);
        const [imgW, imgH] = stdout.trim().split(' ').map(Number);
        if (!Number.isInteger(imgW) || !Number.isInteger(imgH) || imgW <= 0 || imgH <= 0) {
            return res.status(422).json({ error: "Invalid image dimensions" });
        }

        const frameCount = Math.max(1, Math.min(64, parseInt(body.frameCount, 10) || 1));
        const frameWidth = Math.max(1, Math.min(imgW, parseInt(body.frameWidth, 10) || Math.floor(imgW / frameCount)));
        const frameHeight = Math.max(1, Math.min(imgH, parseInt(body.frameHeight, 10) || imgH));
        if (frameWidth * frameCount > imgW || frameHeight > imgH) {
            return res.status(400).json({ error: "Frame dimensions exceed uploaded image bounds" });
        }

        const fpsNum = Number(body.fps);
        const fps = Number.isFinite(fpsNum) ? Math.max(1, Math.min(60, fpsNum)) : 8;
        const frameDuration = Number((1 / fps).toFixed(4));
        const clipNameRaw = String(body.clipName || 'idle').trim();
        const clipName = isSafeLine(clipNameRaw) && clipNameRaw ? clipNameRaw : 'idle';

        // 1. Write PNG (browser preview) + uncompressed bottom-up 32-bit TGA (C++ engine)
        const dir = texturesDirFor(projectId);
        fs.mkdirSync(dir, { recursive: true });
        await writeImage([tempPath], path.join(dir, `${rawName}.png`));
        await writeImage([tempPath], path.join(dir, `${rawName}.tga`), ['-compress', 'none', '-type', 'TrueColorAlpha']);

        // 2. Build horizontal strip spritesheet
        const sheetContent = gridSheet({
            texture: rawName,
            width: frameWidth,
            height: frameHeight,
            cols: frameCount,
            rows: 1,
        }, rawName);
        if (!sheetContent) {
            return res.status(400).json({ error: "Invalid spritesheet grid" });
        }

        // 3. Build animation clip (preserve extra custom clips if updating an existing animation)
        let extraClipsLines = [];
        const existingAnim = db.prepare(
            "SELECT content FROM assets_text WHERE project_id = ? AND type = 'animations' AND name = ?"
        ).get(projectId, rawName);
        if (existingAnim && overwrite) {
            let keep = false;
            for (const rawLine of existingAnim.content.split('\n')) {
                const line = rawLine.trim();
                if (!line) continue;
                if (line.startsWith('clip:')) {
                    const cName = line.slice(5).trim();
                    keep = cName !== clipName;
                }
                if (keep) extraClipsLines.push(line);
            }
        }
        const animLines = [`clip:${clipName}`];
        for (let i = 0; i < frameCount; i++) {
            animLines.push(`${i}: frame=${i} duration=${frameCount === 1 ? 1.0 : frameDuration}`);
        }
        if (extraClipsLines.length > 0) animLines.push(...extraClipsLines);
        const animContent = animLines.join('\n') + '\n';

        const objContent = `spritesheet:${rawName}\nanimations:${rawName}\n`;

        // 4. Upsert all three text assets atomically
        const upsert = db.prepare(`
            INSERT INTO assets_text (project_id, type, name, content)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(project_id, type, name) DO UPDATE SET content = excluded.content
        `);
        upsert.run(projectId, 'spritesheets', rawName, sheetContent);
        upsert.run(projectId, 'animations', rawName, animContent);
        upsert.run(projectId, 'objects', rawName, objContent);

        serverManager.reloadServer(projectId);
        res.json({
            status: "ok",
            name: rawName,
            width: imgW,
            height: imgH,
            frameWidth,
            frameHeight,
            frameCount,
            fps,
            clipName,
        });
    } catch (err) {
        console.error('Pixel sprite save failed:', err.message);
        res.status(500).json({ error: "Failed to save pixel sprite" });
    } finally {
        fs.rmSync(tempPath, { force: true });
    }
});

module.exports = router;
