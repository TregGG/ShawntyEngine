import { useState, useEffect, useRef } from 'react';
import {
  ChevronDown,
  ChevronRight,
  X,
  Plus,
  Move,
  Image as ImageIcon,
  Box,
  Gauge,
  Film,
  Gamepad2,
  Code2,
  Camera,
  LayoutPanelTop,
  BookmarkPlus,
  Upload,
  ExternalLink,
  Trash2,
  Pencil,
  Palette,
  Layers,
  Check,
  MoreVertical,
  Copy,
  ClipboardPaste,
  RotateCcw,
  Search,
  MapPin,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Crop,
  Crosshair,
  Settings2,
  Unlink,
  HelpCircle,
  Zap,
  ArrowLeftRight,
  Volume2,
  Play,
  Sparkles,
  Sun,
  Grid3X3,
  Paintbrush,
} from 'lucide-react';
import { editorApi } from './editorApi';
import { getSelectedIndices, getUiAtPath, radToDeg, degToRad, computeMergedTilemapRects, resizeTilemapGrid } from './sceneUtils';
import { INSPECTOR_TOOLTIPS } from './docsData';

const LAYERS = ['Background', 'Foreground', 'Player', 'UI'];
const BODY_TYPES = ['Static', 'Dynamic', 'Kinematic'];
const DEFAULT_CATEGORIES = ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'];
const DEFAULT_PHYSICS_LAYERS = ['Default', 'Ground', 'Player', 'Enemy', 'Projectile', 'Trigger', 'FX', 'Water'];
const CONTROLLER_TYPES = [
  { value: 'platformer', label: 'Platformer (A/D + Space)' },
  { value: 'topdown', label: 'Top-Down (WASD)' },
  { value: 'car', label: 'Car / 2D Vehicle (W/S + A/D)' },
  { value: 'spaceship', label: 'Spaceship (Thrust + Rotate)' },
  { value: 'none', label: 'None (Moved by Python Script)' },
];
const EFFECTOR_MODES = [
  { value: 'bounce', label: 'Bounce / Trampoline' },
  { value: 'impulse', label: 'Boost Pad (Impulse)' },
  { value: 'force', label: 'Wind / Conveyor (Force)' },
  { value: 'radial', label: 'Radial Well / Repulsor' },
  { value: 'surface', label: 'Surface (Slow / Speed)' },
];
const MOVER_MODES = [
  { value: 'pingpong', label: 'Ping-Pong (Smooth Sine)' },
  { value: 'linear', label: 'Linear (Constant Speed)' },
  { value: 'orbit', label: 'Orbit / Ellipse' },
];
const PARTICLE_SHAPES = [
  { value: 'circle', label: 'Soft Circle' },
  { value: 'square', label: 'Pixel Square' },
  { value: 'spark', label: 'Spark Diamond' },
];
const PARTICLE_PRESETS = [
  {
    id: 'sparks',
    label: 'Sparks',
    data: { emitting: true, emitRate: 26, burstCount: 18, lifetimeMin: 0.2, lifetimeMax: 0.55, speedMin: 2.2, speedMax: 5.5, angleDeg: 90, spreadDeg: 85, gravity: -10, drag: 1.4, sizeStart: 0.2, sizeEnd: 0.03, colorStart: [1, 0.88, 0.35, 1], colorEnd: [1, 0.32, 0.15, 0], shape: 'spark', additive: true, spawnRadius: 0.1 },
  },
  {
    id: 'fire',
    label: 'Fire',
    data: { emitting: true, emitRate: 36, burstCount: 20, lifetimeMin: 0.35, lifetimeMax: 0.8, speedMin: 1.0, speedMax: 2.6, angleDeg: 90, spreadDeg: 35, gravity: 2.2, drag: 0.8, sizeStart: 0.38, sizeEnd: 0.08, colorStart: [1, 0.65, 0.15, 0.95], colorEnd: [0.9, 0.15, 0.05, 0], shape: 'circle', additive: true, spawnRadius: 0.22 },
  },
  {
    id: 'smoke',
    label: 'Smoke',
    data: { emitting: true, emitRate: 14, burstCount: 12, lifetimeMin: 0.8, lifetimeMax: 1.5, speedMin: 0.5, speedMax: 1.3, angleDeg: 90, spreadDeg: 45, gravity: 0.8, drag: 1.1, sizeStart: 0.25, sizeEnd: 0.72, colorStart: [0.65, 0.65, 0.7, 0.55], colorEnd: [0.45, 0.45, 0.5, 0], shape: 'circle', additive: false, spawnRadius: 0.2 },
  },
  {
    id: 'glow',
    label: 'Coin Glow',
    data: { emitting: true, emitRate: 10, burstCount: 14, lifetimeMin: 0.4, lifetimeMax: 0.9, speedMin: 0.3, speedMax: 1.0, angleDeg: 90, spreadDeg: 360, gravity: 0.4, drag: 1.6, sizeStart: 0.2, sizeEnd: 0.02, colorStart: [1, 0.92, 0.4, 0.95], colorEnd: [1, 0.75, 0.15, 0], shape: 'spark', additive: true, spawnRadius: 0.35 },
  },
  {
    id: 'nitro',
    label: 'Nitro',
    data: { emitting: true, emitRate: 40, burstCount: 16, lifetimeMin: 0.15, lifetimeMax: 0.35, speedMin: 2.0, speedMax: 4.0, angleDeg: 270, spreadDeg: 28, gravity: 0, drag: 2.5, sizeStart: 0.28, sizeEnd: 0.05, colorStart: [0.35, 0.85, 1, 1], colorEnd: [0.15, 0.35, 1, 0], shape: 'circle', additive: true, spawnRadius: 0.12 },
  },
  {
    id: 'snow',
    label: 'Snow',
    data: { emitting: true, emitRate: 18, burstCount: 20, lifetimeMin: 1.6, lifetimeMax: 2.8, speedMin: 0.6, speedMax: 1.4, angleDeg: 260, spreadDeg: 40, gravity: -0.6, drag: 0.4, sizeStart: 0.14, sizeEnd: 0.1, colorStart: [0.92, 0.96, 1, 0.85], colorEnd: [0.85, 0.92, 1, 0], shape: 'square', additive: false, spawnRadius: 3.5 },
  },
];
const UI_TYPES = ['Panel', 'Text', 'Button', 'Input'];
const UI_ACTIONS = ['', 'Join', 'Host', 'Quit', 'ToggleActive', 'Script'];
const H_ALIGNS = ['Left', 'Center', 'Right'];
const V_ALIGNS = ['Top', 'Middle', 'Bottom'];

// Module-level component clipboard for Unity-style Copy/Paste Component Values
let componentClipboard = null; // { type: string, data: object }

function rgbaToHex(rgba) {
  if (!Array.isArray(rgba)) return '#2d314d';
  const hex = (n) => Math.max(0, Math.min(255, Math.round((n ?? 0) * 255))).toString(16).padStart(2, '0');
  return `#${hex(rgba[0])}${hex(rgba[1])}${hex(rgba[2])}`;
}

function hexToRgba(hex, alpha = 1) {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [Math.round(r * 100) / 100, Math.round(g * 100) / 100, Math.round(b * 100) / 100, alpha];
}

function getEntityScripts(comps) {
  const list = [];
  if (Array.isArray(comps?.scripts)) {
    for (const s of comps.scripts) if (s && typeof s === 'object') list.push(s);
  }
  if (comps?.script && typeof comps.script === 'object') {
    list.push(comps.script);
  }
  return list;
}

function getEntityRaycasts(comps) {
  const list = [];
  if (Array.isArray(comps?.raycasts)) {
    for (const r of comps.raycasts) if (r && typeof r === 'object') list.push(r);
  }
  if (comps?.raycast && typeof comps.raycast === 'object') {
    list.push(comps.raycast);
  }
  return list;
}

const RAY_DIR_PRESETS = [
  { label: 'Right', dir: [1, 0] },
  { label: 'Left', dir: [-1, 0] },
  { label: 'Up', dir: [0, 1] },
  { label: 'Down', dir: [0, -1] },
];

function RaycastCard({
  ray,
  index,
  entityIdx,
  layerNames,
  onChange,
  onRemove,
  onOpenSettings,
  onOpenDocs,
}) {
  const mask = ray.layerMask !== undefined ? (ray.layerMask >>> 0) : 0xFFFFFFFF;
  const dir = Array.isArray(ray.direction) && ray.direction.length >= 2 ? ray.direction : [1, 0];
  const title = ray.name ? `Raycast: ${ray.name}` : `Raycast #${index + 1}`;

  return (
    <Section
      title={title}
      icon={Crosshair}
      enabled={ray.enabled !== false}
      onToggleEnabled={(enabled) => onChange({ ...ray, enabled })}
      onHelp={onOpenDocs ? () => onOpenDocs('comp-raycast') : undefined}
      onCopy={() => { componentClipboard = { type: 'raycast', data: structuredClone(ray) }; }}
      onPaste={() => {
        if (componentClipboard?.type === 'raycast') onChange(structuredClone(componentClipboard.data));
      }}
      canPaste={componentClipboard?.type === 'raycast'}
      onReset={() => onChange({
        name: ray.name || `ray_${index + 1}`,
        enabled: true,
        offset: [0, 0],
        direction: [1, 0],
        length: 3,
        rotateWithEntity: true,
        hitTriggers: false,
        layerMask: 0xFFFFFFFF,
      })}
      onRemove={onRemove}
    >
      <label className="ed-field">
        <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['raycast.name']}>Name</span>
        <input
          className="ed-input ed-mono"
          placeholder="sight"
          value={ray.name || ''}
          onChange={(e) => onChange({ ...ray, name: e.target.value }, `rc_nm_${entityIdx}_${index}`)}
        />
      </label>

      <Vec2Field
        label="Offset"
        value={ray.offset || [0, 0]}
        step={0.1}
        onChange={(offset) => onChange({ ...ray, offset }, `rc_off_${entityIdx}_${index}`)}
      />

      <Vec2Field
        label="Direction"
        value={dir}
        step={0.1}
        onChange={(direction) => onChange({ ...ray, direction }, `rc_dir_${entityIdx}_${index}`)}
      />

      <div className="ed-dir-presets" role="group" aria-label="Quick direction presets">
        {RAY_DIR_PRESETS.map((p) => {
          const active = Math.abs(dir[0] - p.dir[0]) < 0.01 && Math.abs(dir[1] - p.dir[1]) < 0.01;
          return (
            <button
              key={p.label}
              type="button"
              className={`ed-cat-chip ${active ? 'is-on' : ''}`}
              onClick={() => onChange({ ...ray, direction: [...p.dir] })}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      <NumField
        label="Length"
        value={ray.length ?? 3}
        step={0.25}
        min={0.1}
        onChange={(length) => onChange({ ...ray, length: Math.max(0.1, length) }, `rc_len_${entityIdx}_${index}`)}
      />

      <CheckField
        label="Rotate w/ Entity"
        tooltip={INSPECTOR_TOOLTIPS['raycast.rotateWithEntity']}
        checked={ray.rotateWithEntity !== false}
        onChange={(rotateWithEntity) => onChange({ ...ray, rotateWithEntity })}
      />

      <CheckField
        label="Hit Triggers"
        tooltip={INSPECTOR_TOOLTIPS['raycast.hitTriggers']}
        checked={!!ray.hitTriggers}
        onChange={(hitTriggers) => onChange({ ...ray, hitTriggers })}
      />

      <div className="ed-ground-section">
        <div className="ed-ground-head">
          <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['raycast.layerMask']}>Target Layers</span>
          <div className="ed-head-links">
            {mask !== 0xFFFFFFFF ? (
              <button
                type="button"
                className="ed-link-btn"
                onClick={() => onChange({ ...ray, layerMask: 0xFFFFFFFF })}
              >
                Reset (All)
              </button>
            ) : (
              <span className="ed-ground-any">All layers</span>
            )}
            {onOpenSettings && (
              <button
                type="button"
                className="ed-link-btn"
                onClick={onOpenSettings}
                title="Define physics layer names in Project Settings"
              >
                Edit Layers
              </button>
            )}
          </div>
        </div>
        <div className="ed-cat-chips" role="group" aria-label="Raycast target layers">
          {layerNames.map((lname, bit) => {
            const bitMask = (1 << bit) >>> 0;
            const isOn = (mask & bitMask) !== 0;
            return (
              <button
                key={`${bit}_${lname}`}
                type="button"
                aria-pressed={isOn}
                className={`ed-cat-chip ${isOn ? 'is-on' : ''}`}
                onClick={() => {
                  const base = mask === 0xFFFFFFFF ? ((1 << layerNames.length) - 1) >>> 0 : mask;
                  const next = (isOn ? (base & ~bitMask) : (base | bitMask)) >>> 0;
                  onChange({ ...ray, layerMask: next });
                }}
              >
                {isOn && <Check size={11} />}
                <span>{lname}</span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="ed-help-text">
        Python ref: <code className="ed-inline-code">{`${(ray.name || 'ray').replace(/[^A-Za-z0-9_]/g, '_')}: shawnty.Raycast = "${ray.name || 'ray_1'}"`}</code> — drag the cyan tip in the viewport to aim.
      </p>
    </Section>
  );
}

// Smooth Unity-style drag-to-scrub on number field labels
function startLabelScrub(e, startVal, step, min, max, onChange) {
  if (e.button !== 0) return;
  e.preventDefault();
  const startX = e.clientX;
  const baseVal = Number.isFinite(startVal) ? startVal : 0;
  document.body.style.cursor = 'ew-resize';

  const onMove = (ev) => {
    const dx = ev.clientX - startX;
    const fine = ev.shiftKey ? 0.1 : 1;
    const delta = Math.round(dx / 5) * step * fine;
    let next = Math.round((baseVal + delta) * 1000) / 1000;
    if (min !== undefined) next = Math.max(min, next);
    if (max !== undefined) next = Math.min(max, next);
    onChange(next);
  };
  const onUp = () => {
    document.body.style.cursor = '';
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('mouseup', onUp);
  };
  window.addEventListener('mousemove', onMove);
  window.addEventListener('mouseup', onUp);
}

function Section({
  title,
  icon: Icon,
  compKey,
  enabled,
  onToggleEnabled,
  onHelp,
  onReset,
  onCopy,
  onPaste,
  canPaste,
  onRemove,
  defaultOpen = true,
  children,
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [menuOpen]);

  const hasMenu = Boolean(onReset || onCopy || onPaste);

  return (
    <section className={`ed-comp ${enabled === false ? 'is-disabled-comp' : ''}`}>
      <div className="ed-comp-header">
        <button
          type="button"
          className="ed-comp-toggle"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
        >
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {Icon && <Icon size={14} className="ed-comp-icon" />}
          <span>{title}</span>
        </button>

        <div className="ed-comp-head-actions">
          {onHelp && (
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon ed-comp-help-btn"
              onClick={onHelp}
              title={`Open Live Help for ${title}`}
              aria-label={`Help for ${title}`}
            >
              <HelpCircle size={12} />
            </button>
          )}
          {onToggleEnabled && (
            <input
              type="checkbox"
              className="ed-comp-enable"
              checked={enabled !== false}
              onChange={(e) => onToggleEnabled(e.target.checked)}
              title={enabled === false ? `Enable ${title}` : `Disable ${title}`}
              aria-label={`Enable ${title}`}
            />
          )}
          {hasMenu && (
            <div className="ed-dropdown" ref={menuRef}>
              <button
                type="button"
                className="ed-btn ed-btn-ghost ed-btn-icon"
                onClick={() => setMenuOpen((v) => !v)}
                title={`${title} options`}
                aria-label={`${title} options`}
              >
                <MoreVertical size={13} />
              </button>
              {menuOpen && (
                <div className="ed-menu ed-menu-right" role="menu">
                  {onCopy && (
                    <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onCopy(); setMenuOpen(false); }}>
                      <Copy size={13} />
                      <span>Copy Component</span>
                    </button>
                  )}
                  {onPaste && (
                    <button
                      type="button"
                      className="ed-menu-item"
                      role="menuitem"
                      disabled={!canPaste}
                      onClick={() => { onPaste(); setMenuOpen(false); }}
                    >
                      <ClipboardPaste size={13} />
                      <span>Paste Values{compKey && !canPaste ? '' : ''}</span>
                    </button>
                  )}
                  {onReset && (
                    <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onReset(); setMenuOpen(false); }}>
                      <RotateCcw size={13} />
                      <span>Reset to Default</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
          {onRemove && (
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon ed-btn-danger-hover"
              onClick={onRemove}
              title={`Remove ${title}`}
              aria-label={`Remove ${title} component`}
            >
              <X size={13} />
            </button>
          )}
        </div>
      </div>
      {open && <div className="ed-comp-body">{children}</div>}
    </section>
  );
}

function NumField({ label, value, onChange, step = 0.5, min, max, tooltip }) {
  const hint = tooltip ? `${tooltip} — Drag label to scrub (Shift = fine)` : 'Drag horizontally to scrub (hold Shift for fine step)';
  return (
    <label className="ed-field">
      <span
        className="ed-field-label ed-scrub-label"
        title={hint}
        onMouseDown={(e) => startLabelScrub(e, value, step, min, max, onChange)}
      >
        {label}
      </span>
      <input
        type="number"
        className="ed-input ed-mono"
        step={step}
        min={min}
        max={max}
        value={Number.isFinite(value) ? value : 0}
        onChange={(e) => {
          const parsed = parseFloat(e.target.value);
          onChange(Number.isFinite(parsed) ? parsed : 0);
        }}
      />
    </label>
  );
}

function Vec2Field({ label, value, onChange, step = 0.5 }) {
  const [x, y] = value || [0, 0];
  return (
    <div className="ed-field">
      <span className="ed-field-label">{label}</span>
      <div className="ed-vec2">
        <label className="ed-vec2-axis">
          <span
            className="ed-scrub-axis"
            title="Drag horizontally to scrub X"
            onMouseDown={(e) => startLabelScrub(e, x, step, undefined, undefined, (nx) => onChange([nx, y]))}
          >
            X
          </span>
          <input
            type="number"
            className="ed-input ed-mono"
            step={step}
            value={Number.isFinite(x) ? x : 0}
            onChange={(e) => onChange([parseFloat(e.target.value) || 0, y])}
          />
        </label>
        <label className="ed-vec2-axis">
          <span
            className="ed-scrub-axis"
            title="Drag horizontally to scrub Y"
            onMouseDown={(e) => startLabelScrub(e, y, step, undefined, undefined, (ny) => onChange([x, ny]))}
          >
            Y
          </span>
          <input
            type="number"
            className="ed-input ed-mono"
            step={step}
            value={Number.isFinite(y) ? y : 0}
            onChange={(e) => onChange([x, parseFloat(e.target.value) || 0])}
          />
        </label>
      </div>
    </div>
  );
}

function CheckField({ label, checked, onChange, tooltip }) {
  return (
    <label className="ed-field ed-field-check">
      <span className="ed-field-label" title={tooltip}>{label}</span>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function AssetRefField({
  label,
  kind,
  value,
  options,
  spriteCache,
  onChange,
  onEditPrefab,
}) {
  const [dragOver, setDragOver] = useState(false);

  const acceptsDrop = kind === 'prefab' || kind === 'sprite' || kind === 'scene';
  const handleDragOver = (e) => {
    if (!acceptsDrop || !e.dataTransfer.types.includes('application/x-shawnty-asset')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'link';
    if (!dragOver) setDragOver(true);
  };

  const handleDrop = (e) => {
    setDragOver(false);
    const raw = e.dataTransfer.getData('application/x-shawnty-asset');
    if (!raw) return;
    try {
      const payload = JSON.parse(raw);
      if (payload.kind !== kind) return;
      e.preventDefault();
      e.stopPropagation();
      const nextVal = kind === 'scene' ? `scenes/${payload.name}.scene` : payload.name;
      onChange(nextVal);
    } catch { /* ignore */ }
  };

  const spriteThumb = kind === 'sprite' && value ? spriteCache?.resolveSprite(value, 0)?.url : null;
  const Icon = kind === 'prefab' ? Box
    : kind === 'sprite' ? ImageIcon
    : kind === 'scene' ? Layers
    : kind === 'raycast' ? Crosshair
    : Move;

  return (
    <div className="ed-field">
      <span className="ed-field-label" title={`${label} (${kind})`}>{label}</span>
      <div
        className={`ed-ref-slot ${dragOver ? 'is-drop' : ''}`}
        onDragOver={handleDragOver}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        title={acceptsDrop ? `Select or drag a ${kind} from Assets here` : `Select an entity`}
      >
        {spriteThumb ? (
          <img src={spriteThumb} alt={value} className="ed-ref-thumb" />
        ) : (
          <Icon size={13} className="ed-ref-icon" />
        )}
        <select
          className="ed-ref-select"
          value={value || ''}
          aria-label={label}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{`(Drop or select ${kind})`}</option>
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>{opt.label}</option>
          ))}
        </select>
        {kind === 'prefab' && value && onEditPrefab && options.some((o) => o.value === value) && (
          <button
            type="button"
            className="ed-ref-action"
            onClick={() => onEditPrefab(value)}
            title={`Edit prefab '${value}'`}
            aria-label={`Edit prefab ${value}`}
          >
            <Pencil size={11} />
          </button>
        )}
      </div>
    </div>
  );
}

function ScriptCard({
  projectId,
  script,
  index,
  assets,
  scenes,
  sceneEntities,
  entityRaycasts,
  spriteCache,
  onChange,
  onRemove,
  onAddRaycast,
  onOpenScript,
  onCreateScript,
  onEditPrefab,
  onOpenDocs,
}) {
  const [meta, setMeta] = useState(null);
  const [newPropKey, setNewPropKey] = useState('');
  const [newPropVal, setNewPropVal] = useState('');

  const fileName = (script.path || '').replace(/^scripts\//, '');
  const availableScripts = assets.scripts;
  const hasScriptFile = Boolean(fileName && (availableScripts || []).includes(fileName));

  useEffect(() => {
    let active = true;
    if (!projectId || !hasScriptFile) {
      setMeta(null);
      return;
    }
    editorApi.getAsset(projectId, 'scripts', fileName)
      .then((data) => { if (active) setMeta(data); })
      .catch(() => { if (active) setMeta(null); });
    return () => { active = false; };
  }, [projectId, fileName, hasScriptFile]);

  const parsedClasses = meta?.classes || [];
  const activeClassMeta = parsedClasses.find((c) => c.name === script.class) || parsedClasses[0] || null;
  const savedProps = script.properties || {};
  const metaProps = activeClassMeta?.properties || [];
  const metaNames = new Set(metaProps.map((p) => p.name));
  const extraKeys = Object.keys(savedProps).filter((k) => !metaNames.has(k));

  const setProp = (key, val, coalesce = null) => onChange({ ...script, properties: { ...savedProps, [key]: val } }, coalesce);
  const removeProp = (key) => {
    const next = { ...savedProps };
    delete next[key];
    onChange({ ...script, properties: next });
  };
  const addCustomProp = (e) => {
    e.preventDefault();
    const k = newPropKey.trim();
    if (!k) return;
    let parsedVal = newPropVal;
    if (newPropVal === 'true') parsedVal = true;
    else if (newPropVal === 'false') parsedVal = false;
    else if (newPropVal !== '' && !Number.isNaN(Number(newPropVal))) parsedVal = Number(newPropVal);
    setProp(k, parsedVal);
    setNewPropKey('');
    setNewPropVal('');
  };

  const title = fileName
    ? `Script: ${script.class || fileName}`
    : `Script #${index + 1}`;

  return (
    <Section
      title={title}
      icon={Code2}
      enabled={script.enabled !== false}
      onToggleEnabled={(enabled) => onChange({ ...script, enabled })}
      onHelp={onOpenDocs ? () => onOpenDocs('comp-script') : undefined}
      onCopy={() => { componentClipboard = { type: 'script', data: structuredClone(script) }; }}
      onPaste={() => {
        if (componentClipboard?.type === 'script') onChange(structuredClone(componentClipboard.data));
      }}
      canPaste={componentClipboard?.type === 'script'}
      onReset={() => onChange({ ...script, properties: {} })}
      onRemove={onRemove}
    >
      <label className="ed-field">
        <span className="ed-field-label">Script File</span>
        <select
          className="ed-select"
          value={fileName}
          onChange={(e) => {
            const name = e.target.value;
            if (!name) {
              onChange({ ...script, path: '', class: '' });
            } else {
              editorApi.getAsset(projectId, 'scripts', name).then((m) => {
                const firstClass = m.classes?.[0]?.name || '';
                onChange({ ...script, path: `scripts/${name}`, class: firstClass });
              }).catch(() => {
                onChange({ ...script, path: `scripts/${name}` });
              });
            }
          }}
        >
          <option value="">(Select script...)</option>
          {(availableScripts || []).map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
      </label>

      <div className="ed-script-actions">
        {fileName && (
          <button
            type="button"
            className="ed-btn ed-btn-secondary ed-btn-xs"
            onClick={() => onOpenScript(fileName)}
          >
            <ExternalLink size={12} />
            <span>Edit Code</span>
          </button>
        )}
        <button
          type="button"
          className="ed-btn ed-btn-ghost ed-btn-xs"
          onClick={async () => {
            const created = await onCreateScript();
            if (created) {
              onChange({ ...script, path: `scripts/${created.name}`, class: created.className });
            }
          }}
        >
          <Plus size={12} />
          <span>New Script</span>
        </button>
      </div>

      <label className="ed-field">
        <span className="ed-field-label">Class</span>
        {parsedClasses.length > 0 ? (
          <select
            className="ed-select"
            value={script.class || ''}
            onChange={(e) => onChange({ ...script, class: e.target.value })}
          >
            {parsedClasses.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
          </select>
        ) : (
          <input
            className="ed-input"
            placeholder="ClassName"
            value={script.class || ''}
            onChange={(e) => onChange({ ...script, class: e.target.value }, `sc_cls_${index}`)}
          />
        )}
      </label>

      <div className="ed-subhead">Properties</div>
      {metaProps.map((mp) => {
        const currentVal = savedProps[mp.name] !== undefined ? savedProps[mp.name] : mp.default;
        const ck = `sc_${index}_${mp.name}`;
        let fieldEl;
        if (mp.type === 'boolean') {
          fieldEl = <CheckField label={mp.name} checked={!!currentVal} onChange={(v) => setProp(mp.name, v)} />;
        } else if (mp.type === 'range') {
          const numVal = Number(currentVal ?? mp.min ?? 0);
          fieldEl = (
            <div className="ed-field">
              <span className="ed-field-label">{mp.name}</span>
              <div className="ed-range-row">
                <input
                  type="range"
                  min={mp.min ?? 0}
                  max={mp.max ?? 100}
                  step={mp.step ?? 1}
                  value={Number.isFinite(numVal) ? numVal : 0}
                  onChange={(e) => setProp(mp.name, Number(e.target.value), ck)}
                />
                <input
                  type="number"
                  className="ed-input ed-mono ed-range-num"
                  step={mp.step ?? 1}
                  value={Number.isFinite(numVal) ? numVal : 0}
                  onChange={(e) => setProp(mp.name, parseFloat(e.target.value) || 0, ck)}
                />
              </div>
            </div>
          );
        } else if (mp.type === 'vec2') {
          const arr = Array.isArray(currentVal) ? currentVal : [0, 0];
          fieldEl = <Vec2Field label={mp.name} value={arr} step={0.25} onChange={(v) => setProp(mp.name, v, ck)} />;
        } else if (mp.type === 'color') {
          const hex = typeof currentVal === 'string' && /^#[0-9a-fA-F]{6}$/.test(currentVal) ? currentVal : '#ffffff';
          fieldEl = (
            <label className="ed-field">
              <span className="ed-field-label">{mp.name}</span>
              <div className="ed-color-row">
                <input type="color" value={hex} onChange={(e) => setProp(mp.name, e.target.value, ck)} />
                <span className="ed-mono ed-color-hex">{hex}</span>
              </div>
            </label>
          );
        } else if (mp.type === 'number') {
          fieldEl = <NumField label={mp.name} value={Number(currentVal)} step={0.5} onChange={(v) => setProp(mp.name, v, ck)} />;
        } else if (mp.type === 'prefab') {
          fieldEl = (
            <AssetRefField
              label={mp.name}
              kind="prefab"
              value={String(currentVal ?? '')}
              options={(assets.prefabs || []).map((p) => ({ value: p, label: p }))}
              onChange={(v) => setProp(mp.name, v)}
              onEditPrefab={onEditPrefab}
            />
          );
        } else if (mp.type === 'sprite') {
          fieldEl = (
            <AssetRefField
              label={mp.name}
              kind="sprite"
              value={String(currentVal ?? '')}
              options={(assets.objects || []).map((o) => ({ value: o, label: o }))}
              spriteCache={spriteCache}
              onChange={(v) => setProp(mp.name, v)}
            />
          );
        } else if (mp.type === 'entity') {
          const names = [...new Set((sceneEntities || []).map((e) => e.name).filter(Boolean))];
          fieldEl = (
            <AssetRefField
              label={mp.name}
              kind="entity"
              value={String(currentVal ?? '')}
              options={names.map((n) => ({ value: n, label: n }))}
              onChange={(v) => setProp(mp.name, v)}
            />
          );
        } else if (mp.type === 'raycast') {
          const rayOpts = (entityRaycasts || [])
            .map((r, ri) => r?.name || `ray_${ri + 1}`)
            .filter(Boolean)
            .map((n) => ({ value: n, label: n }));
          const curStr = String(currentVal ?? '');
          const hasMatch = curStr && rayOpts.some((o) => o.value === curStr);
          fieldEl = (
            <div className="ed-field">
              <span className="ed-field-label" title={`${mp.name} (shawnty.Raycast reference)`}>{mp.name}</span>
              <div className="ed-inline-field">
                <div className="ed-ref-slot" style={{ flex: 1 }}>
                  <Crosshair size={13} className="ed-ref-icon" style={{ color: '#38bdf8' }} />
                  <select
                    className="ed-ref-select"
                    value={curStr}
                    aria-label={mp.name}
                    onChange={(e) => setProp(mp.name, e.target.value)}
                  >
                    <option value="">{rayOpts.length ? '(Select raycast...)' : '(No raycasts on entity)'}</option>
                    {curStr && !hasMatch && (
                      <option value={curStr}>{curStr} (missing)</option>
                    )}
                    {rayOpts.map((opt) => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                {onAddRaycast && (
                  <button
                    type="button"
                    className="ed-btn ed-btn-secondary ed-btn-icon"
                    title={`Add Raycast '${curStr || mp.name}' to this entity`}
                    aria-label={`Add Raycast for ${mp.name}`}
                    onClick={() => onAddRaycast(curStr || mp.name, mp.name)}
                  >
                    <Plus size={12} />
                  </button>
                )}
              </div>
            </div>
          );
        } else if (mp.type === 'scene') {
          fieldEl = (
            <AssetRefField
              label={mp.name}
              kind="scene"
              value={String(currentVal ?? '')}
              options={(scenes || []).map((s) => ({ value: `scenes/${s}.scene`, label: `${s}.scene` }))}
              onChange={(v) => setProp(mp.name, v)}
            />
          );
        } else if (mp.type === 'enum') {
          fieldEl = (
            <label className="ed-field">
              <span className="ed-field-label">{mp.name}</span>
              <select className="ed-select" value={String(currentVal ?? '')} onChange={(e) => setProp(mp.name, e.target.value)}>
                {(mp.options || []).map((opt) => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            </label>
          );
        } else {
          fieldEl = (
            <label className="ed-field">
              <span className="ed-field-label">{mp.name}</span>
              <input className="ed-input" value={String(currentVal ?? '')} onChange={(e) => setProp(mp.name, e.target.value, ck)} />
            </label>
          );
        }
        return (
          <div key={mp.name}>
            {mp.header && <div className="ed-subhead">{mp.header}</div>}
            {fieldEl}
          </div>
        );
      })}

      {extraKeys.map((k) => (
        <div key={k} className="ed-prop-extra">
          <span className="ed-field-label">{k}</span>
          <input
            className="ed-input"
            value={String(savedProps[k] ?? '')}
            onChange={(e) => {
              const raw = e.target.value;
              const num = Number(raw);
              setProp(k, raw !== '' && !Number.isNaN(num) ? num : raw, `sc_${index}_x_${k}`);
            }}
          />
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon ed-btn-danger-hover"
            onClick={() => removeProp(k)}
            aria-label={`Delete property ${k}`}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}

      <form className="ed-prop-add" onSubmit={addCustomProp}>
        <input className="ed-input ed-input-sm" placeholder="key" value={newPropKey} onChange={(e) => setNewPropKey(e.target.value)} />
        <input className="ed-input ed-input-sm" placeholder="value" value={newPropVal} onChange={(e) => setNewPropVal(e.target.value)} />
        <button type="submit" className="ed-btn ed-btn-secondary ed-btn-xs" title="Add custom property">
          <Plus size={12} />
        </button>
      </form>
    </Section>
  );
}

// Unity-style searchable Add Component popover (includes built-in components + 1-click project scripts!)
function AddComponentMenu({ singularComponents, scripts, onAddBuiltin, onAttachScript }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const lower = q.trim().toLowerCase();
  const builtins = [
    { key: 'script', label: 'Python Script (Blank)', icon: Code2 },
    { key: 'raycast', label: 'Raycast Sensor', icon: Crosshair },
    ...singularComponents.map((k) => ({
      key: k,
      label: k === 'rigidbody' ? 'RigidBody' : k === 'effector' ? 'Physics Effector' : k === 'mover' ? 'Path Mover' : k === 'audioSource' ? 'Audio Source' : k === 'particles' ? 'Particle Emitter' : k === 'parallax' ? 'Parallax Background' : k === 'light2d' ? 'Light 2D' : k === 'tilemap' ? 'Tilemap' : k.charAt(0).toUpperCase() + k.slice(1),
      icon: k === 'sprite' ? ImageIcon : k === 'collider' ? Box : k === 'rigidbody' ? Gauge : k === 'controller' ? Gamepad2 : k === 'effector' ? Zap : k === 'mover' ? ArrowLeftRight : k === 'audioSource' ? Volume2 : k === 'particles' ? Sparkles : k === 'parallax' ? Layers : k === 'light2d' ? Sun : k === 'tilemap' ? Grid3X3 : Film,
    })),
  ].filter((b) => !lower || b.label.toLowerCase().includes(lower));

  const matchedScripts = (scripts || []).filter((s) => !lower || s.toLowerCase().includes(lower));

  return (
    <div className="ed-add-comp-wrap" ref={wrapRef}>
      <button
        type="button"
        className="ed-btn ed-btn-secondary ed-add-comp-btn"
        onClick={() => { setOpen((v) => !v); setQ(''); }}
        aria-expanded={open}
      >
        <Plus size={14} />
        <span>Add Component</span>
      </button>

      {open && (
        <div className="ed-add-comp-pop" role="dialog" aria-label="Add Component">
          <div className="ed-search-wrap">
            <Search size={12} className="ed-search-icon" />
            <input
              type="search"
              className="ed-search-input"
              placeholder="Search components or scripts..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
          </div>
          <div className="ed-add-comp-list">
            {builtins.length > 0 && (
              <>
                <div className="ed-add-comp-group">Components</div>
                {builtins.map((b) => {
                  const Icon = b.icon;
                  return (
                    <button
                      key={b.key}
                      type="button"
                      className="ed-menu-item"
                      onClick={() => { onAddBuiltin(b.key); setOpen(false); }}
                    >
                      <Icon size={13} />
                      <span>{b.label}</span>
                    </button>
                  );
                })}
              </>
            )}
            {matchedScripts.length > 0 && (
              <>
                <div className="ed-add-comp-group">Project Scripts</div>
                {matchedScripts.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className="ed-menu-item"
                    onClick={() => { onAttachScript(name); setOpen(false); }}
                  >
                    <Code2 size={13} className="ed-icon-script" />
                    <span>{name}</span>
                  </button>
                ))}
              </>
            )}
            {builtins.length === 0 && matchedScripts.length === 0 && (
              <div className="ed-empty-hint">No matches for &ldquo;{q.trim()}&rdquo;.</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function ComponentInspector({
  projectId,
  selected,
  sceneData,
  scenes,
  categories,
  physicsLayers,
  assets,
  spriteCache,
  editingPrefab,
  editCollider,
  onToggleEditCollider,
  onUpdateSceneMeta,
  onUpdateEntity,
  onBulkCategory,
  onAlign,
  onDuplicateSelected,
  onDeleteSelected,
  onUpdateUi,
  onAddUiChild,
  onAddCategory,
  onSaveAsPrefab,
  onOpenScript,
  onCreateScript,
  onOpenPrefab,
  onOpenPlayerPrefab,
  onOpenSettings,
  onOpenDocs,
  onRevertPrefab,
  onApplyPrefab,
  onUnpackPrefab,
  onEditSprite,
  onOpenPixelEditor,
  onUploadSprite,
  tilemapPaint,
  onTilemapPaintChange,
}) {
  const [animClips, setAnimClips] = useState([]);
  const [uploadingSprite, setUploadingSprite] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [prefabSource, setPrefabSource] = useState(null);
  const [prefabBusy, setPrefabBusy] = useState(false);
  const spriteFileRef = useRef(null);

  const selIndices = getSelectedIndices(selected);
  const entity = selIndices.length === 1 ? (sceneData.entities || [])[selIndices[0]] : null;
  const uiEl = selected?.type === 'ui' && selected.path ? getUiAtPath(sceneData.ui, selected.path) : null;
  const layerNames = Array.isArray(physicsLayers) && physicsLayers.length > 0 ? physicsLayers : DEFAULT_PHYSICS_LAYERS;

  const prefabRefName = !editingPrefab ? (entity?.prefabRef || '') : '';
  useEffect(() => {
    let active = true;
    if (!projectId || !prefabRefName) {
      setPrefabSource(null);
      return;
    }
    editorApi.getAsset(projectId, 'prefabs', prefabRefName)
      .then((data) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(data.content);
          setPrefabSource({ name: prefabRefName, prefab: parsed.prefab || {} });
        } catch {
          setPrefabSource(null);
        }
      })
      .catch(() => { if (active) setPrefabSource(null); });
    return () => { active = false; };
  }, [projectId, prefabRefName]);

  const animObjectId = entity?.components?.animator?.objectId || '';
  useEffect(() => {
    let active = true;
    if (!projectId || !animObjectId) {
      setAnimClips([]);
      return;
    }
    const obj = spriteCache.getObject(animObjectId);
    const animName = obj?.animations || animObjectId;
    editorApi.getAsset(projectId, 'animations', animName)
      .then((data) => { if (active) setAnimClips(data.clips || []); })
      .catch(() => { if (active) setAnimClips([]); });
    return () => { active = false; };
  }, [projectId, animObjectId, spriteCache]);

  // --- Player Spawn Inspector ---
  if (selected?.type === 'spawn' && !editingPrefab) {
    const sp = sceneData.settings?.spawnPosition || [0, 0];
    const sceneSettings = sceneData.settings || {};
    return (
      <aside className="ed-panel ed-inspector" aria-label="Player Spawn Inspector">
        <div className="ed-panel-header">
          <span className="ed-panel-title">Player Spawn</span>
        </div>
        <div className="ed-inspector-scroll">
          <Section title="Spawn Point" icon={MapPin} onHelp={onOpenDocs ? () => onOpenDocs('comp-camera-spawn') : undefined}>
            <Vec2Field
              label="Position"
              value={sp}
              onChange={(spawnPosition) => onUpdateSceneMeta({ settings: { ...sceneSettings, spawnPosition } }, 'spawn_pos')}
            />
            <div className="ed-script-actions">
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                onClick={() => onUpdateSceneMeta({ settings: { ...sceneSettings, spawnPosition: [0, 0] } })}
              >
                <RotateCcw size={12} />
                <span>Reset to (0, 0)</span>
              </button>
              <button
                type="button"
                className="ed-btn ed-btn-primary ed-btn-xs"
                onClick={onOpenPlayerPrefab}
              >
                <Pencil size={12} />
                <span>Edit Player Prefab</span>
              </button>
            </div>
            <p className="ed-help-text">
              Drag the blue Player Spawn marker in the viewport to choose where players appear when joining this scene.
            </p>
          </Section>
        </div>
      </aside>
    );
  }

  // --- Main Camera Inspector ---
  if (selected?.type === 'camera' && !editingPrefab) {
    const cam = sceneData.camera || { position: [0, 0], scale: 1, followPlayer: false, smoothness: 8 };
    const settings = sceneData.settings || {};
    const scale = cam.scale > 0 ? cam.scale : 1;
    const viewH = 10 * scale;
    const viewW = viewH * (16 / 9);
    const boundsMin = Array.isArray(cam.boundsMin) ? cam.boundsMin : [-30, -15];
    const boundsMax = Array.isArray(cam.boundsMax) ? cam.boundsMax : [30, 20];

    const fitBoundsToScene = () => {
      const ents = sceneData.entities || [];
      if (ents.length === 0) {
        onUpdateSceneMeta({
          camera: {
            ...cam,
            useBounds: true,
            boundsMin: [Math.round((cam.position?.[0] || 0) - viewW), Math.round((cam.position?.[1] || 0) - viewH)],
            boundsMax: [Math.round((cam.position?.[0] || 0) + viewW), Math.round((cam.position?.[1] || 0) + viewH)],
          },
        });
        return;
      }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const e of ents) {
        const pos = e.components?.transform?.position || [0, 0];
        const sz = e.components?.transform?.size || [1, 1];
        minX = Math.min(minX, pos[0] - sz[0] * 0.5);
        maxX = Math.max(maxX, pos[0] + sz[0] * 0.5);
        minY = Math.min(minY, pos[1] - sz[1] * 0.5);
        maxY = Math.max(maxY, pos[1] + sz[1] * 0.5);
      }
      const pad = 2;
      onUpdateSceneMeta({
        camera: {
          ...cam,
          useBounds: true,
          boundsMin: [Math.round((minX - pad) * 10) / 10, Math.round((minY - pad) * 10) / 10],
          boundsMax: [Math.round((maxX + pad) * 10) / 10, Math.round((maxY + pad) * 10) / 10],
        },
      });
    };

    return (
      <aside className="ed-panel ed-inspector" aria-label="Main Camera Inspector">
        <div className="ed-panel-header">
          <span className="ed-panel-title">Main Camera</span>
        </div>
        <div className="ed-inspector-scroll">
          <Section title="Camera" icon={Camera} onHelp={onOpenDocs ? () => onOpenDocs('comp-camera-spawn') : undefined}>
            <Vec2Field
              label="Position"
              value={cam.position || [0, 0]}
              tooltip={INSPECTOR_TOOLTIPS['camera.position']}
              onChange={(position) => onUpdateSceneMeta({ camera: { ...cam, position } }, 'cam_pos')}
            />
            <NumField
              label="Zoom Scale"
              value={scale}
              step={0.1}
              min={0.2}
              max={10}
              tooltip={INSPECTOR_TOOLTIPS['camera.scale']}
              onChange={(nextScale) => onUpdateSceneMeta({ camera: { ...cam, scale: Math.max(0.2, nextScale) } }, 'cam_scale')}
            />
            <CheckField
              label="Follow Player"
              checked={!!cam.followPlayer}
              tooltip={INSPECTOR_TOOLTIPS['camera.followPlayer']}
              onChange={(followPlayer) => onUpdateSceneMeta({ camera: { ...cam, followPlayer } })}
            />
            {cam.followPlayer && (
              <>
                <NumField
                  label="Smoothness"
                  value={cam.smoothness ?? 8}
                  step={1}
                  min={0}
                  max={30}
                  tooltip={INSPECTOR_TOOLTIPS['camera.smoothness']}
                  onChange={(smoothness) => onUpdateSceneMeta({ camera: { ...cam, smoothness: Math.max(0, smoothness) } }, 'cam_smooth')}
                />
                <Vec2Field
                  label="Follow Offset"
                  value={cam.followOffset || [0, 0]}
                  tooltip={INSPECTOR_TOOLTIPS['camera.followOffset']}
                  onChange={(followOffset) => onUpdateSceneMeta({ camera: { ...cam, followOffset } }, 'cam_offset')}
                />
                <Vec2Field
                  label="Deadzone"
                  value={cam.deadzone || [0, 0]}
                  tooltip={INSPECTOR_TOOLTIPS['camera.deadzone']}
                  onChange={([dx, dy]) => onUpdateSceneMeta({
                    camera: { ...cam, deadzone: [Math.max(0, dx), Math.max(0, dy)] },
                  }, 'cam_deadzone')}
                />
                <NumField
                  label="Look-Ahead"
                  value={cam.lookAhead ?? 0}
                  step={0.05}
                  min={0}
                  max={1.5}
                  tooltip={INSPECTOR_TOOLTIPS['camera.lookAhead']}
                  onChange={(lookAhead) => onUpdateSceneMeta({
                    camera: { ...cam, lookAhead: Math.max(0, Math.min(1.5, lookAhead)) },
                  }, 'cam_lookahead')}
                />
              </>
            )}
            <p className="ed-help-text">
              View area: {viewW.toFixed(1)} × {viewH.toFixed(1)} units (16:9).
            </p>
          </Section>

          <Section title="World Bounds" icon={Crop} defaultOpen={!!cam.useBounds} onHelp={onOpenDocs ? () => onOpenDocs('comp-camera-spawn') : undefined}>
            <CheckField
              label="Clamp to Bounds"
              checked={!!cam.useBounds}
              tooltip={INSPECTOR_TOOLTIPS['camera.useBounds']}
              onChange={(useBounds) => onUpdateSceneMeta({
                camera: { ...cam, useBounds, boundsMin, boundsMax },
              })}
            />
            {cam.useBounds && (
              <>
                <Vec2Field
                  label="Min Corner"
                  value={boundsMin}
                  tooltip={INSPECTOR_TOOLTIPS['camera.boundsMin']}
                  onChange={(nextMin) => onUpdateSceneMeta({ camera: { ...cam, boundsMin: nextMin } }, 'cam_bmin')}
                />
                <Vec2Field
                  label="Max Corner"
                  value={boundsMax}
                  tooltip={INSPECTOR_TOOLTIPS['camera.boundsMax']}
                  onChange={(nextMax) => onUpdateSceneMeta({ camera: { ...cam, boundsMax: nextMax } }, 'cam_bmax')}
                />
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-xs"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={fitBoundsToScene}
                >
                  Fit Bounds to Scene
                </button>
              </>
            )}
          </Section>

          <Section
            title="2D Lighting (Ambient)"
            icon={Sun}
            defaultOpen={!!sceneData.lighting?.enabled}
            onHelp={onOpenDocs ? () => onOpenDocs('comp-light2d') : undefined}
          >
            {(() => {
              const lg = sceneData.lighting || { enabled: false, ambientColor: [0.28, 0.32, 0.44], ambientIntensity: 0.4 };
              return (
                <>
                  <CheckField
                    label="Enable 2D Lighting"
                    checked={!!lg.enabled}
                    tooltip={INSPECTOR_TOOLTIPS['lighting.enabled']}
                    onChange={(enabled) => onUpdateSceneMeta({ lighting: { ...lg, enabled } })}
                  />
                  {lg.enabled && (
                    <>
                      <label className="ed-field">
                        <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['lighting.ambientColor']}>Ambient Color</span>
                        <input
                          type="color"
                          className="ed-color-input"
                          value={rgbaToHex([...(lg.ambientColor || [0.28, 0.32, 0.44]), 1])}
                          onChange={(e) => onUpdateSceneMeta({
                            lighting: { ...lg, ambientColor: hexToRgba(e.target.value, 1).slice(0, 3) },
                          }, 'lg_amb_c')}
                        />
                      </label>
                      <NumField
                        label="Ambient Brightness"
                        value={lg.ambientIntensity ?? 0.4}
                        step={0.05}
                        min={0}
                        max={1}
                        tooltip={INSPECTOR_TOOLTIPS['lighting.ambientIntensity']}
                        onChange={(ambientIntensity) => onUpdateSceneMeta({
                          lighting: { ...lg, ambientIntensity: Math.max(0, Math.min(1, ambientIntensity)) },
                        }, 'lg_amb_i')}
                      />
                    </>
                  )}
                </>
              );
            })()}
          </Section>

          <Section title="Scene Player Override" icon={Gamepad2} defaultOpen={false}>
            <label className="ed-field">
              <span className="ed-field-label">Player Prefab</span>
              <select
                className="ed-select"
                value={settings.playerPrefab || ''}
                onChange={(e) => onUpdateSceneMeta({ settings: { ...settings, playerPrefab: e.target.value } })}
              >
                <option value="">Use Project Default</option>
                {(assets.prefabs || []).map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </label>
            <p className="ed-help-text">
              Optional: spawn a different player prefab specifically in this scene.
            </p>
          </Section>
        </div>
      </aside>
    );
  }

  // --- Multi-Select Inspector ---
  if (selIndices.length > 1) {
    const categoryList = Array.isArray(categories) && categories.length > 0 ? categories : DEFAULT_CATEGORIES;
    return (
      <aside className="ed-panel ed-inspector" aria-label="Multi-Entity Inspector">
        <div className="ed-panel-header">
          <span className="ed-panel-title">{selIndices.length} Entities Selected</span>
        </div>
        <div className="ed-inspector-scroll">
          <Section title="Align & Distribute" icon={Move}>
            <div className="ed-align-grid">
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('left')} title="Align Left Edges">
                <AlignStartVertical size={13} /><span>Left</span>
              </button>
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('centerX')} title="Align Horizontal Centers">
                <AlignCenterVertical size={13} /><span>Center H</span>
              </button>
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('right')} title="Align Right Edges">
                <AlignEndVertical size={13} /><span>Right</span>
              </button>
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('top')} title="Align Top Edges">
                <AlignStartHorizontal size={13} /><span>Top</span>
              </button>
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('centerY')} title="Align Vertical Centers">
                <AlignCenterHorizontal size={13} /><span>Center V</span>
              </button>
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('bottom')} title="Align Bottom Edges">
                <AlignEndHorizontal size={13} /><span>Bottom</span>
              </button>
              {selIndices.length >= 3 && (
                <>
                  <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('distributeX')} title="Distribute Evenly Horizontally">
                    <AlignHorizontalSpaceAround size={13} /><span>Dist H</span>
                  </button>
                  <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAlign?.('distributeY')} title="Distribute Evenly Vertically">
                    <AlignVerticalSpaceAround size={13} /><span>Dist V</span>
                  </button>
                </>
              )}
            </div>
          </Section>

          <Section title="Bulk Edit" icon={Layers}>
            <label className="ed-field">
              <span className="ed-field-label">Set Category</span>
              <select
                className="ed-select"
                defaultValue=""
                onChange={(e) => { if (e.target.value) onBulkCategory?.(selIndices, e.target.value); e.target.value = ''; }}
              >
                <option value="" disabled>(Choose category...)</option>
                {categoryList.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <div className="ed-script-actions">
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={onDuplicateSelected}>
                <Copy size={12} /><span>Duplicate All</span>
              </button>
              <button type="button" className="ed-btn ed-btn-danger ed-btn-xs" onClick={onDeleteSelected}>
                <Trash2 size={12} /><span>Delete All</span>
              </button>
            </div>
          </Section>
        </div>
      </aside>
    );
  }

  // --- UI Element Inspector ---
  if (uiEl && selected?.path) {
    const update = (patch, ck = null) => onUpdateUi(selected.path, { ...uiEl, ...patch }, ck);
    const bg = uiEl.backgroundColor || [0.18, 0.2, 0.32, 0.85];
    const tc = uiEl.textColor || [1, 1, 1];
    return (
      <aside className="ed-panel ed-inspector" aria-label="UI Inspector">
        <div className="ed-panel-header">
          <span className="ed-panel-title">UI Inspector</span>
        </div>
        <div className="ed-inspector-scroll">
          <div className="ed-entity-head">
            <label className="ed-field">
              <span className="ed-field-label">Name</span>
              <input className="ed-input" value={uiEl.name || ''} onChange={(e) => update({ name: e.target.value }, 'ui_name')} />
            </label>
            <label className="ed-field">
              <span className="ed-field-label">Type</span>
              <select className="ed-select" value={uiEl.type || 'Panel'} onChange={(e) => update({ type: e.target.value })}>
                {UI_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          </div>

          <Section title="Layout (1280x720)" icon={LayoutPanelTop}>
            <Vec2Field label="Position" value={uiEl.position || [0, 0]} step={10} onChange={(position) => update({ position }, 'ui_pos')} />
            <Vec2Field label="Size" value={uiEl.size || [160, 48]} step={10} onChange={(size) => update({ size }, 'ui_size')} />
            <CheckField label="Active" checked={uiEl.active !== false} onChange={(active) => update({ active })} />
          </Section>

          <Section title="Appearance" icon={ImageIcon}>
            <label className="ed-field">
              <span className="ed-field-label">Background</span>
              <div className="ed-color-row">
                <input
                  type="color"
                  value={rgbaToHex(bg)}
                  onChange={(e) => update({ backgroundColor: hexToRgba(e.target.value, bg[3] ?? 1) }, 'ui_bg')}
                />
                <input
                  type="number"
                  className="ed-input ed-mono"
                  step={0.1}
                  min={0}
                  max={1}
                  value={bg[3] ?? 1}
                  aria-label="Background opacity"
                  onChange={(e) => update({ backgroundColor: [bg[0], bg[1], bg[2], Math.max(0, Math.min(1, parseFloat(e.target.value) || 0))] }, 'ui_bga')}
                />
              </div>
            </label>

            {uiEl.type !== 'Panel' && (
              <>
                <label className="ed-field">
                  <span className="ed-field-label">Text</span>
                  <input className="ed-input" value={uiEl.text || ''} onChange={(e) => update({ text: e.target.value }, 'ui_text')} />
                </label>
                <label className="ed-field">
                  <span className="ed-field-label">Text Color</span>
                  <input
                    type="color"
                    value={rgbaToHex([...tc, 1])}
                    onChange={(e) => update({ textColor: hexToRgba(e.target.value, 1).slice(0, 3) }, 'ui_tc')}
                  />
                </label>
                <NumField
                  label="Text Scale"
                  value={uiEl.scale ?? 1}
                  step={0.1}
                  min={0.25}
                  max={6}
                  onChange={(scale) => update({ scale }, 'ui_scale')}
                />
                <label className="ed-field">
                  <span className="ed-field-label">H. Align</span>
                  <select className="ed-select" value={uiEl.horizontalAlign || 'Center'} onChange={(e) => update({ horizontalAlign: e.target.value })}>
                    {H_ALIGNS.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </label>
                <label className="ed-field">
                  <span className="ed-field-label">V. Align</span>
                  <select className="ed-select" value={uiEl.verticalAlign || 'Middle'} onChange={(e) => update({ verticalAlign: e.target.value })}>
                    {V_ALIGNS.map((a) => <option key={a} value={a}>{a}</option>)}
                  </select>
                </label>
              </>
            )}

            {uiEl.type === 'Button' && (
              <>
                <label className="ed-field">
                  <span className="ed-field-label">Action</span>
                  <select className="ed-select" value={uiEl.action || ''} onChange={(e) => update({ action: e.target.value })}>
                    {UI_ACTIONS.map((a) => <option key={a} value={a}>{a || '(None)'}</option>)}
                  </select>
                </label>
                <label className="ed-field">
                  <span className="ed-field-label">Target ID</span>
                  <input
                    className="ed-input"
                    placeholder="editorId (e.g. ip_input)"
                    value={uiEl.actionTarget || ''}
                    onChange={(e) => update({ actionTarget: e.target.value }, 'ui_target')}
                  />
                </label>
              </>
            )}
          </Section>

          {uiEl.type === 'Panel' && onAddUiChild && (
            <Section title="Nested Children" icon={Plus}>
              <div className="ed-script-actions">
                <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAddUiChild(selected.path, 'ui_text')}>+ Text</button>
                <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAddUiChild(selected.path, 'ui_button')}>+ Button</button>
                <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAddUiChild(selected.path, 'ui_input')}>+ Input</button>
                <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => onAddUiChild(selected.path, 'ui_panel')}>+ Panel</button>
              </div>
            </Section>
          )}
        </div>
      </aside>
    );
  }

  // --- Empty selection ---
  if (!entity) {
    return (
      <aside className="ed-panel ed-inspector" aria-label="Inspector">
        <div className="ed-panel-header">
          <span className="ed-panel-title">Inspector</span>
        </div>
        <div className="ed-empty-panel">
          <p>Select an entity in the Viewport or Hierarchy to edit its components.</p>
          {!editingPrefab && (
            <p className="ed-help-text">
              Tip: Drag a box in empty space to multi-select, press <strong>W/E/R</strong> for transform tools, or <strong>B</strong> for Tile Paint mode.
            </p>
          )}
        </div>
      </aside>
    );
  }

  // --- Single Entity / Prefab Component Inspector ---
  const entityIdx = selIndices[0];
  const comps = entity.components || {};
  const scriptList = getEntityScripts(comps);
  const raycastList = getEntityRaycasts(comps);

  const defaultObj = (assets.objects || [])[0] || '';
  const compDefaults = {
    transform: { position: [0, 0], size: [1, 1], rotation: 0 },
    sprite: { objectId: defaultObj, frameIndex: 0, layer: entity.category === 'Player' ? 'Player' : 'Foreground' },
    collider: { enabled: true, autoBounds: true, isTrigger: false, localOffset: [0, 0], localSize: [1, 1], layer: 0, layerMask: 0xFFFFFFFF },
    rigidbody: { bodyType: 'Dynamic', mass: 1, drag: 1, gravityScale: 1, useGravity: true, elasticity: 0 },
    controller: {
      type: 'platformer', speed: 5, acceleration: 0, damping: 0, jump: 18,
      fallGravity: 1, maxFallSpeed: 0, airControl: 1, coyoteTime: 0.07, groundCheckDist: 0.15,
      turnSpeed: 3.2, grip: 6, brakeForce: 1.4, reverseFactor: 0.5, minSteerSpeed: 1.2, freeze: false,
    },
    animator: { objectId: comps.sprite?.objectId || defaultObj, defaultClip: 'idle', speed: 1.0, loop: true },
    effector: { enabled: true, mode: 'bounce', direction: [0, 1], strength: 21, preservePerpendicular: true, layerMask: 0xFFFFFFFF },
    mover: { enabled: true, mode: 'pingpong', offset: [4, 0], speed: 1, phase: 0, spinSpeed: 0, carryBodies: true },
    audioSource: { clip: (assets.audio || [])[0] || '', bus: 'sfx', volume: 0.8, pitch: 1.0, loop: false, playOnStart: true, spatial: false, maxDistance: 24 },
    particles: {
      enabled: true, emitting: true, emitRate: 22, burstCount: 16, burstOnStart: false,
      lifetimeMin: 0.25, lifetimeMax: 0.65, speedMin: 1.5, speedMax: 4.5,
      angleDeg: 90, spreadDeg: 60, gravity: -6, drag: 1.2,
      sizeStart: 0.24, sizeEnd: 0.04,
      colorStart: [1, 0.85, 0.3, 1], colorEnd: [1, 0.32, 0.2, 0],
      shape: 'circle', additive: true, localOffset: [0, 0], spawnRadius: 0.12,
    },
    parallax: {
      enabled: true, factor: [0.5, 0.25], repeatX: true, repeatY: false, autoScroll: [0, 0], sortOrder: -10,
    },
    light2d: {
      enabled: true, color: [1.0, 0.85, 0.55], intensity: 1.4, radius: 6.0, falloff: 1.6,
      innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.0, glow: 0.22, localOffset: [0, 0],
    },
    tilemap: {
      enabled: true, objectId: assets.objects?.[0] || '', layer: 'Background',
      tileSize: 1.0, width: 16, height: 8, tiles: new Array(16 * 8).fill(-1),
      generateColliders: true, physicsLayer: 1, layerMask: 0xFFFFFFFF, sortOrder: -5,
    },
  };

  const updateEntity = (patch, ck = null) => onUpdateEntity(entityIdx, { ...entity, ...patch }, ck);
  const updateComp = (key, patch, ck = null) =>
    updateEntity({ components: { ...comps, [key]: { ...comps[key], ...patch } } }, ck);
  const replaceComp = (key, value) =>
    updateEntity({ components: { ...comps, [key]: value } });
  const removeComp = (key) => {
    const next = { ...comps };
    delete next[key];
    updateEntity({ components: next });
  };
  const setScripts = (nextList, ck = null) => {
    const nextComps = { ...comps };
    delete nextComps.script;
    if (nextList.length > 0) nextComps.scripts = nextList;
    else delete nextComps.scripts;
    updateEntity({ components: nextComps }, ck);
  };
  const setRaycasts = (nextList, ck = null) => {
    const nextComps = { ...comps };
    delete nextComps.raycast;
    if (nextList.length > 0) nextComps.raycasts = nextList;
    else delete nextComps.raycasts;
    updateEntity({ components: nextComps }, ck);
  };
  const addRaycastSensor = (preferredName = '') => {
    const existing = new Set(raycastList.map((r) => r.name));
    let base = (preferredName || '').trim() || `ray_${raycastList.length + 1}`;
    let name = base;
    let n = 2;
    while (existing.has(name)) {
      name = `${base}_${n++}`;
    }
    const nextRay = {
      name,
      enabled: true,
      offset: [0, 0],
      direction: [1, 0],
      length: 3,
      rotateWithEntity: true,
      hitTriggers: false,
      layerMask: 0xFFFFFFFF,
    };
    setRaycasts([...raycastList, nextRay]);
    return name;
  };

  const addComp = (key) => {
    if (!key) return;
    if (key === 'script') {
      setScripts([...scriptList, { path: '', class: '', properties: {}, enabled: true }]);
      return;
    }
    if (key === 'raycast') {
      addRaycastSensor();
      return;
    }
    updateEntity({ components: { ...comps, [key]: structuredClone(compDefaults[key] || {}) } });
  };

  const attachScriptByName = async (fileName) => {
    try {
      const m = await editorApi.getAsset(projectId, 'scripts', fileName);
      const firstClass = m.classes?.[0]?.name || '';
      setScripts([...scriptList, { path: `scripts/${fileName}`, class: firstClass, properties: {}, enabled: true }]);
    } catch {
      setScripts([...scriptList, { path: `scripts/${fileName}`, class: '', properties: {}, enabled: true }]);
    }
  };

  const handleQuickSpriteUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onUploadSprite) return;
    setUploadingSprite(true);
    try {
      const objectId = await onUploadSprite(file);
      if (objectId) updateComp('sprite', { objectId, frameIndex: 0 });
    } finally {
      setUploadingSprite(false);
    }
  };

  const singularComponents = ['sprite', 'collider', 'rigidbody', 'controller', 'effector', 'mover', 'audioSource', 'particles', 'parallax', 'light2d', 'tilemap', 'animator'].filter((k) => !comps[k]);
  const spritePreview = comps.sprite?.objectId
    ? spriteCache.resolveSprite(comps.sprite.objectId, comps.sprite.frameIndex || 0)
    : null;

  const ctrlType = comps.controller?.type || 'platformer';
  const isTopDownStyle = ctrlType === 'topdown' || ctrlType === 'car' || ctrlType === 'spaceship';
  const categoryList = (() => {
    const base = Array.isArray(categories) && categories.length > 0 ? categories : DEFAULT_CATEGORIES;
    return entity.category && !base.includes(entity.category) ? [...base, entity.category] : base;
  })();

  const handleCreateCategory = async (e) => {
    e.preventDefault();
    const clean = newCategoryName.trim();
    if (!clean || !/^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(clean) || clean === 'UI') return;
    await onAddCategory?.(clean);
    updateEntity({ category: clean });
    setNewCategoryName('');
    setAddingCategory(false);
  };

  const makeCompMenuProps = (key) => ({
    compKey: key,
    onCopy: () => { componentClipboard = { type: key, data: structuredClone(comps[key]) }; },
    onPaste: () => { if (componentClipboard?.type === key) replaceComp(key, structuredClone(componentClipboard.data)); },
    canPaste: componentClipboard?.type === key,
    onReset: () => replaceComp(key, structuredClone(compDefaults[key])),
  });

  const colMask = comps.collider?.layerMask !== undefined ? (comps.collider.layerMask >>> 0) : 0xFFFFFFFF;

  // Detect component/category overrides against linked source prefab (ignoring instance world position)
  const prefabOverrideCount = (() => {
    if (!prefabRefName || !prefabSource || prefabSource.name !== prefabRefName) return 0;
    const src = prefabSource.prefab || {};
    let diffs = 0;
    if ((entity.category || 'Environment') !== (src.category || 'Environment')) diffs++;
    const normComp = (cMap) => {
      const copy = structuredClone(cMap || {});
      if (copy.transform) delete copy.transform.position;
      return copy;
    };
    const a = normComp(entity.components);
    const b = normComp(src.components);
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      if (JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null)) diffs++;
    }
    return diffs;
  })();

  return (
    <aside className="ed-panel ed-inspector" aria-label="Inspector">
      <div className="ed-panel-header">
        <span className="ed-panel-title">Inspector</span>
        {!editingPrefab && (
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-xs"
            onClick={() => onSaveAsPrefab(entityIdx)}
            title="Save this entity as a reusable prefab"
          >
            <BookmarkPlus size={13} />
            <span>Save Prefab</span>
          </button>
        )}
      </div>

      <div className="ed-inspector-scroll">
        {prefabRefName && (
          <div className="ed-prefab-inst-bar">
            <div className="ed-prefab-inst-top">
              <div className="ed-prefab-inst-name">
                <Box size={13} className="ed-icon-prefab-inst" />
                <span>Prefab: <strong>{prefabRefName}</strong></span>
              </div>
              {prefabSource ? (
                <span className={`ed-prefab-inst-badge ${prefabOverrideCount > 0 ? 'is-dirty' : ''}`}>
                  {prefabOverrideCount > 0 ? `${prefabOverrideCount} ${prefabOverrideCount === 1 ? 'override' : 'overrides'}` : 'In sync'}
                </span>
              ) : (
                <span className="ed-prefab-inst-badge is-missing">Missing</span>
              )}
            </div>
            <div className="ed-prefab-inst-actions">
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                onClick={() => onOpenPrefab?.(prefabRefName)}
                disabled={!prefabSource}
                title="Open source prefab in Prefab Mode"
              >
                <Pencil size={11} />
                <span>Open</span>
              </button>
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                disabled={!prefabSource || prefabOverrideCount === 0 || prefabBusy}
                onClick={async () => {
                  setPrefabBusy(true);
                  try { await onRevertPrefab?.(entityIdx); } finally { setPrefabBusy(false); }
                }}
                title="Reset components back to prefab defaults (keeps position)"
              >
                <RotateCcw size={11} />
                <span>Revert</span>
              </button>
              <button
                type="button"
                className="ed-btn ed-btn-primary ed-btn-xs"
                disabled={!prefabSource || prefabOverrideCount === 0 || prefabBusy}
                onClick={async () => {
                  setPrefabBusy(true);
                  try {
                    const updated = await onApplyPrefab?.(entityIdx);
                    if (updated) setPrefabSource({ name: prefabRefName, prefab: updated });
                  } finally {
                    setPrefabBusy(false);
                  }
                }}
                title="Write this instance's overrides to the prefab and sync all linked instances"
              >
                <Check size={11} />
                <span>Apply</span>
              </button>
              <button
                type="button"
                className="ed-btn ed-btn-ghost ed-btn-xs"
                onClick={() => onUnpackPrefab?.(entityIdx)}
                title="Unlink from prefab so this entity is standalone"
              >
                <Unlink size={11} />
                <span>Unpack</span>
              </button>
            </div>
          </div>
        )}

        <div className="ed-entity-head">
          <label className="ed-field">
            <span className="ed-field-label">Name</span>
            <input
              className="ed-input"
              value={entity.name || ''}
              onChange={(e) => updateEntity({ name: e.target.value }, `ent_name_${entityIdx}`)}
            />
          </label>
          <div className="ed-field">
            <span className="ed-field-label">Category</span>
            <div className="ed-inline-field">
              <select
                className="ed-select"
                aria-label="Entity category"
                value={entity.category || 'Environment'}
                onChange={(e) => updateEntity({ category: e.target.value })}
              >
                {categoryList.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-icon"
                onClick={() => setAddingCategory((v) => !v)}
                title="Add new category"
                aria-label="Add new category"
              >
                <Plus size={13} />
              </button>
            </div>
          </div>
          {addingCategory && (
            <form className="ed-cat-add-form" onSubmit={handleCreateCategory}>
              <input
                className="ed-input ed-input-sm"
                placeholder="e.g. Ground, Wall, Hazard"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                autoFocus
                aria-label="New category name"
              />
              <button type="submit" className="ed-btn ed-btn-primary ed-btn-xs">Add</button>
              <button
                type="button"
                className="ed-btn ed-btn-ghost ed-btn-icon"
                onClick={() => { setAddingCategory(false); setNewCategoryName(''); }}
                aria-label="Cancel new category"
              >
                <X size={13} />
              </button>
            </form>
          )}
        </div>

        {/* Transform */}
        {comps.transform && (
          <Section title="Transform" icon={Move} onHelp={onOpenDocs ? () => onOpenDocs('comp-transform') : undefined} {...makeCompMenuProps('transform')}>
            <Vec2Field
              label="Position"
              value={comps.transform.position || [0, 0]}
              onChange={(position) => updateComp('transform', { position }, `tr_pos_${entityIdx}`)}
            />
            <Vec2Field
              label="Size"
              value={comps.transform.size || [1, 1]}
              step={0.25}
              onChange={(size) => updateComp('transform', { size: [Math.max(0.1, size[0]), Math.max(0.1, size[1])] }, `tr_size_${entityIdx}`)}
            />
            <NumField
              label="Rotation (°)"
              value={radToDeg(comps.transform.rotation || 0)}
              step={5}
              onChange={(deg) => updateComp('transform', { rotation: degToRad(deg) }, `tr_rot_${entityIdx}`)}
            />
            {comps.transform.localPosition && (
              <Vec2Field
                label="Local Offset"
                value={comps.transform.localPosition}
                onChange={(localPosition) => updateComp('transform', { localPosition }, `tr_lpos_${entityIdx}`)}
              />
            )}
          </Section>
        )}

        {/* Sprite */}
        {comps.sprite && (
          <Section title="Sprite" icon={ImageIcon} onHelp={onOpenDocs ? () => onOpenDocs('comp-sprite') : undefined} {...makeCompMenuProps('sprite')} onRemove={() => removeComp('sprite')}>
            <div className="ed-sprite-row">
              <div className="ed-sprite-thumb">
                {spritePreview?.url ? (
                  <img src={spritePreview.url} alt={comps.sprite.objectId} />
                ) : (
                  <ImageIcon size={18} className="ed-muted-icon" />
                )}
              </div>
              <div className="ed-sprite-controls">
                <select
                  className="ed-select"
                  value={comps.sprite.objectId || ''}
                  aria-label="Sprite asset"
                  onChange={(e) => updateComp('sprite', { objectId: e.target.value, frameIndex: 0 })}
                >
                  <option value="">(None)</option>
                  {(assets.objects || []).map((o) => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                </select>
                <input
                  ref={spriteFileRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.gif,.tga,.bmp"
                  style={{ display: 'none' }}
                  onChange={handleQuickSpriteUpload}
                />
                <div className="ed-inline-field">
                  <button
                    type="button"
                    className="ed-btn ed-btn-secondary ed-btn-xs"
                    disabled={uploadingSprite}
                    onClick={() => spriteFileRef.current?.click()}
                  >
                    <Upload size={12} />
                    <span>{uploadingSprite ? 'Uploading...' : 'Upload'}</span>
                  </button>
                  {comps.sprite.objectId && onEditSprite && (
                    <button
                      type="button"
                      className="ed-btn ed-btn-ghost ed-btn-xs"
                      onClick={() => onEditSprite(comps.sprite.objectId, 'sheet')}
                      title="Slice spritesheet frames or edit animation clips"
                    >
                      <Pencil size={12} />
                      <span>Edit Sheet</span>
                    </button>
                  )}
                  {onOpenPixelEditor && (
                    <button
                      type="button"
                      className="ed-btn ed-btn-ghost ed-btn-xs"
                      onClick={() => onOpenPixelEditor({
                        objectId: comps.sprite.objectId || '',
                        onSavedAssign: (savedName) => updateComp('sprite', { objectId: savedName, frameIndex: 0 }),
                      })}
                      title={comps.sprite.objectId ? `Paint pixels of '${comps.sprite.objectId}'` : 'Draw a new pixel sprite and assign it'}
                    >
                      <Palette size={12} />
                      <span>{comps.sprite.objectId ? 'Paint' : 'Draw'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <NumField
              label="Frame"
              value={comps.sprite.frameIndex || 0}
              step={1}
              min={0}
              max={Math.max(0, (spritePreview?.totalFrames || 1) - 1)}
              onChange={(frameIndex) => updateComp('sprite', { frameIndex: Math.max(0, Math.round(frameIndex)) }, `sp_fr_${entityIdx}`)}
            />

            <label className="ed-field">
              <span className="ed-field-label">Layer</span>
              <select
                className="ed-select"
                value={typeof comps.sprite.layer === 'string' ? comps.sprite.layer : 'Foreground'}
                onChange={(e) => updateComp('sprite', { layer: e.target.value })}
              >
                {LAYERS.map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
            </label>
          </Section>
        )}

        {/* Collider */}
        {comps.collider && (
          <Section
            title="Collider"
            icon={Box}
            enabled={comps.collider.enabled !== false}
            onToggleEnabled={(enabled) => updateComp('collider', { enabled })}
            onHelp={onOpenDocs ? () => onOpenDocs('comp-collider') : undefined}
            {...makeCompMenuProps('collider')}
            onRemove={() => removeComp('collider')}
          >
            <div className="ed-script-actions">
              <button
                type="button"
                className={`ed-btn ed-btn-xs ${editCollider ? 'ed-btn-primary' : 'ed-btn-secondary'}`}
                onClick={onToggleEditCollider}
                title="Drag collider bounds visually in the Viewport"
              >
                <Crop size={12} />
                <span>{editCollider ? 'Done Editing Bounds' : 'Edit Collider Bounds'}</span>
              </button>
            </div>
            <CheckField
              label="Is Trigger"
              tooltip={INSPECTOR_TOOLTIPS['collider.isTrigger']}
              checked={comps.collider.isTrigger}
              onChange={(isTrigger) => updateComp('collider', { isTrigger })}
            />
            <CheckField
              label="Match Size"
              tooltip={INSPECTOR_TOOLTIPS['collider.autoBounds']}
              checked={comps.collider.autoBounds !== false}
              onChange={(autoBounds) => updateComp('collider', { autoBounds })}
            />
            {comps.collider.autoBounds === false && (
              <>
                <Vec2Field
                  label="Offset"
                  value={comps.collider.localOffset || [0, 0]}
                  step={0.1}
                  onChange={(localOffset) => updateComp('collider', { localOffset }, `col_off_${entityIdx}`)}
                />
                <Vec2Field
                  label="Bounds Size"
                  value={comps.collider.localSize || [1, 1]}
                  step={0.25}
                  onChange={(localSize) => updateComp('collider', { localSize: [Math.max(0.05, localSize[0]), Math.max(0.05, localSize[1])] }, `col_sz_${entityIdx}`)}
                />
              </>
            )}

            {/* Physics Layer & Collision Mask */}
            <div className="ed-field">
              <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['collider.layer']}>Physics Layer</span>
              <div className="ed-inline-field">
                <select
                  className="ed-select"
                  aria-label="Collider physics layer"
                  value={comps.collider.layer ?? 0}
                  onChange={(e) => updateComp('collider', { layer: Number(e.target.value) })}
                >
                  {layerNames.map((lname, idx) => (
                    <option key={`${idx}_${lname}`} value={idx}>{idx}: {lname}</option>
                  ))}
                </select>
                {onOpenSettings && (
                  <button
                    type="button"
                    className="ed-btn ed-btn-secondary ed-btn-icon"
                    onClick={onOpenSettings}
                    title="Edit Physics Layer names in Project Settings"
                    aria-label="Edit Physics Layers in Project Settings"
                  >
                    <Settings2 size={13} />
                  </button>
                )}
              </div>
            </div>

            <div className="ed-ground-section">
              <div className="ed-ground-head">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['collider.layerMask']}>Collides With</span>
                <div className="ed-head-links">
                  {colMask !== 0xFFFFFFFF ? (
                    <button
                      type="button"
                      className="ed-link-btn"
                      onClick={() => updateComp('collider', { layerMask: 0xFFFFFFFF })}
                    >
                      Reset (All)
                    </button>
                  ) : (
                    <span className="ed-ground-any">All layers</span>
                  )}
                  {onOpenSettings && (
                    <button
                      type="button"
                      className="ed-link-btn"
                      onClick={onOpenSettings}
                      title="Define physics layer names in Project Settings"
                    >
                      Edit Layers
                    </button>
                  )}
                </div>
              </div>
              <div className="ed-cat-chips" role="group" aria-label="Collides with layers">
                {layerNames.map((lname, bit) => {
                  const bitMask = (1 << bit) >>> 0;
                  const isOn = (colMask & bitMask) !== 0;
                  return (
                    <button
                      key={`${bit}_${lname}`}
                      type="button"
                      aria-pressed={isOn}
                      className={`ed-cat-chip ${isOn ? 'is-on' : ''}`}
                      onClick={() => {
                        const base = colMask === 0xFFFFFFFF
                          ? ((1 << layerNames.length) - 1) >>> 0
                          : colMask;
                        const next = (isOn ? (base & ~bitMask) : (base | bitMask)) >>> 0;
                        updateComp('collider', { layerMask: next });
                      }}
                    >
                      {isOn && <Check size={11} />}
                      <span>{lname}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </Section>
        )}

        {/* RigidBody */}
        {comps.rigidbody && (
          <Section title="RigidBody" icon={Gauge} onHelp={onOpenDocs ? () => onOpenDocs('comp-rigidbody') : undefined} {...makeCompMenuProps('rigidbody')} onRemove={() => removeComp('rigidbody')}>
            <label className="ed-field">
              <span className="ed-field-label">Body Type</span>
              <select
                className="ed-select"
                value={comps.rigidbody.bodyType || 'Static'}
                onChange={(e) => updateComp('rigidbody', { bodyType: e.target.value })}
              >
                {BODY_TYPES.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            {comps.rigidbody.bodyType !== 'Static' && (
              <>
                <CheckField
                  label="Use Gravity"
                  checked={!!comps.rigidbody.useGravity}
                  onChange={(useGravity) => updateComp('rigidbody', { useGravity })}
                />
                <NumField
                  label="Gravity Scale"
                  value={comps.rigidbody.gravityScale ?? 1}
                  step={0.1}
                  onChange={(gravityScale) => updateComp('rigidbody', { gravityScale }, `rb_gs_${entityIdx}`)}
                />
                <NumField
                  label="Mass"
                  value={comps.rigidbody.mass ?? 1}
                  step={0.1}
                  min={0.01}
                  onChange={(mass) => updateComp('rigidbody', { mass }, `rb_m_${entityIdx}`)}
                />
                <NumField
                  label="Linear Damping"
                  value={comps.rigidbody.drag ?? 0}
                  step={0.1}
                  min={0}
                  onChange={(drag) => updateComp('rigidbody', { drag }, `rb_d_${entityIdx}`)}
                />
                <NumField
                  label="Bounce"
                  value={comps.rigidbody.elasticity ?? 0}
                  step={0.1}
                  min={0}
                  max={1}
                  onChange={(elasticity) => updateComp('rigidbody', { elasticity }, `rb_e_${entityIdx}`)}
                />
              </>
            )}
          </Section>
        )}

        {/* Modular Controller */}
        {comps.controller && (
          <Section title="Controller" icon={Gamepad2} onHelp={onOpenDocs ? () => onOpenDocs('comp-controller') : undefined} {...makeCompMenuProps('controller')} onRemove={() => removeComp('controller')}>
            <label className="ed-field">
              <span className="ed-field-label">Mode</span>
              <select
                className="ed-select"
                value={ctrlType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const patch = { type: nextType };
                  if (nextType === 'car') {
                    if ((comps.controller.speed ?? 5) === 5) patch.speed = 12;
                    if (!comps.controller.acceleration) patch.acceleration = 18;
                    if (!comps.controller.damping) patch.damping = 5;
                    patch.turnSpeed = comps.controller.turnSpeed ?? 3.4;
                    patch.grip = comps.controller.grip ?? 5.5;
                    patch.brakeForce = comps.controller.brakeForce ?? 1.4;
                    patch.reverseFactor = comps.controller.reverseFactor ?? 0.5;
                    patch.minSteerSpeed = comps.controller.minSteerSpeed ?? 1.2;
                  } else if (nextType === 'spaceship') {
                    if ((comps.controller.speed ?? 5) === 5) patch.speed = 12;
                    if (!comps.controller.acceleration) patch.acceleration = 14;
                    patch.turnSpeed = comps.controller.turnSpeed ?? 3.8;
                    patch.reverseFactor = comps.controller.reverseFactor ?? 0.5;
                  }
                  updateComp('controller', patch);
                }}
              >
                {CONTROLLER_TYPES.map((ct) => (
                  <option key={ct.value} value={ct.value}>{ct.label}</option>
                ))}
              </select>
            </label>

            {ctrlType !== 'none' && (
              <>
                <NumField
                  label={ctrlType === 'car' || ctrlType === 'spaceship' ? 'Top Speed' : 'Move Speed'}
                  value={comps.controller.speed ?? 5}
                  step={0.5}
                  min={0}
                  onChange={(speed) => updateComp('controller', { speed }, `c_sp_${entityIdx}`)}
                />
                <NumField
                  label={ctrlType === 'spaceship' ? 'Thrust' : 'Acceleration'}
                  value={comps.controller.acceleration ?? (ctrlType === 'car' || ctrlType === 'spaceship' ? 14 : 0)}
                  step={0.5}
                  min={0}
                  onChange={(acceleration) => updateComp('controller', { acceleration }, `c_ac_${entityIdx}`)}
                />
                <NumField
                  label={ctrlType === 'car' ? 'Coast Damping' : ctrlType === 'spaceship' ? 'Space Damping' : 'Move Damping'}
                  value={comps.controller.damping ?? (ctrlType === 'car' ? 5 : 0)}
                  step={0.5}
                  min={0}
                  onChange={(damping) => updateComp('controller', { damping }, `c_dm_${entityIdx}`)}
                />
              </>
            )}

            {ctrlType === 'platformer' && (
              <>
                <div className="ed-subhead">Jump &amp; Air</div>
                <NumField
                  label="Jump Impulse"
                  value={comps.controller.jump ?? 18}
                  step={0.5}
                  min={0}
                  onChange={(jump) => updateComp('controller', { jump }, `c_jp_${entityIdx}`)}
                />
                <NumField
                  label="Fall Gravity ×"
                  value={comps.controller.fallGravity ?? 1}
                  step={0.1}
                  min={0}
                  onChange={(fallGravity) => updateComp('controller', { fallGravity }, `c_fg_${entityIdx}`)}
                />
                <NumField
                  label="Max Fall Speed"
                  value={comps.controller.maxFallSpeed ?? 0}
                  step={1}
                  min={0}
                  onChange={(maxFallSpeed) => updateComp('controller', { maxFallSpeed }, `c_mf_${entityIdx}`)}
                />
                <NumField
                  label="Air Control"
                  value={comps.controller.airControl ?? 1}
                  step={0.1}
                  min={0}
                  onChange={(airControl) => updateComp('controller', { airControl }, `c_air_${entityIdx}`)}
                />
                <NumField
                  label="Coyote Time (s)"
                  tooltip={INSPECTOR_TOOLTIPS['controller.coyoteTime']}
                  value={comps.controller.coyoteTime ?? 0.07}
                  step={0.01}
                  min={0}
                  max={1}
                  onChange={(coyoteTime) => updateComp('controller', { coyoteTime }, `c_coy_${entityIdx}`)}
                />
                <NumField
                  label="Ground Check"
                  tooltip={INSPECTOR_TOOLTIPS['controller.groundCheckDist']}
                  value={comps.controller.groundCheckDist ?? 0.15}
                  step={0.02}
                  min={0.02}
                  max={2}
                  onChange={(groundCheckDist) => updateComp('controller', { groundCheckDist }, `c_gc_${entityIdx}`)}
                />
                <div className="ed-ground-section">
                  <div className="ed-ground-head">
                    <span className="ed-field-label">What is Ground</span>
                    {(comps.controller.groundCategories || []).length > 0 ? (
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() => updateComp('controller', { groundCategories: [] })}
                      >
                        Reset (Any)
                      </button>
                    ) : (
                      <span className="ed-ground-any">Any solid</span>
                    )}
                  </div>
                  <div className="ed-cat-chips" role="group" aria-label="Ground categories">
                    {categoryList.map((cat) => {
                      const selectedGround = comps.controller.groundCategories || [];
                      const isOn = selectedGround.includes(cat);
                      const toggle = () => {
                        const next = isOn
                          ? selectedGround.filter((c) => c !== cat)
                          : [...selectedGround, cat];
                        updateComp('controller', { groundCategories: next });
                      };
                      return (
                        <button
                          key={cat}
                          type="button"
                          aria-pressed={isOn}
                          className={`ed-cat-chip ${isOn ? 'is-on' : ''}`}
                          onClick={toggle}
                        >
                          {isOn && <Check size={11} />}
                          <span>{cat}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {(ctrlType === 'car' || ctrlType === 'spaceship') && (
              <>
                <div className="ed-subhead">{ctrlType === 'car' ? 'Steering & Braking' : 'Rotation & Reverse'}</div>
                <NumField
                  label="Turn Speed"
                  value={comps.controller.turnSpeed ?? 3.2}
                  step={0.2}
                  min={0}
                  onChange={(turnSpeed) => updateComp('controller', { turnSpeed }, `c_ts_${entityIdx}`)}
                />
                <NumField
                  label="Reverse Ratio"
                  value={comps.controller.reverseFactor ?? 0.5}
                  step={0.05}
                  min={0}
                  max={2}
                  onChange={(reverseFactor) => updateComp('controller', { reverseFactor }, `c_rv_${entityIdx}`)}
                />
              </>
            )}

            {ctrlType === 'car' && (
              <>
                <NumField
                  label="Tire Grip"
                  tooltip={INSPECTOR_TOOLTIPS['controller.grip']}
                  value={comps.controller.grip ?? 6}
                  step={0.5}
                  min={0}
                  onChange={(grip) => updateComp('controller', { grip }, `c_gp_${entityIdx}`)}
                />
                <NumField
                  label="Brake Force ×"
                  value={comps.controller.brakeForce ?? 1.4}
                  step={0.1}
                  min={0}
                  onChange={(brakeForce) => updateComp('controller', { brakeForce }, `c_bf_${entityIdx}`)}
                />
                <NumField
                  label="Min Steer Speed"
                  value={comps.controller.minSteerSpeed ?? 1.2}
                  step={0.1}
                  min={0}
                  onChange={(minSteerSpeed) => updateComp('controller', { minSteerSpeed }, `c_ms_${entityIdx}`)}
                />
              </>
            )}

            {comps.rigidbody && comps.rigidbody.bodyType !== 'Static' && (
              <>
                <div className="ed-subhead">Body Gravity &amp; Damping</div>
                <CheckField
                  label="Use Gravity"
                  checked={!!comps.rigidbody.useGravity}
                  onChange={(useGravity) => updateComp('rigidbody', { useGravity })}
                />
                {comps.rigidbody.useGravity && (
                  <NumField
                    label={`Gravity (${((comps.rigidbody.gravityScale ?? 1) * -9.81).toFixed(1)})`}
                    value={comps.rigidbody.gravityScale ?? 1}
                    step={0.1}
                    onChange={(gravityScale) => updateComp('rigidbody', { gravityScale }, `c_gs_${entityIdx}`)}
                  />
                )}
                <NumField
                  label="Body Damping"
                  value={comps.rigidbody.drag ?? 0}
                  step={0.1}
                  min={0}
                  onChange={(drag) => updateComp('rigidbody', { drag }, `c_bd_${entityIdx}`)}
                />
              </>
            )}

            <div className="ed-subhead">Abilities</div>
            <CheckField
              label="Freeze Key (F)"
              checked={!!comps.controller.freeze}
              onChange={(freeze) => updateComp('controller', { freeze })}
            />

            {isTopDownStyle && comps.rigidbody?.useGravity && (
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                onClick={() => updateComp('rigidbody', { useGravity: false })}
              >
                Disable gravity for {ctrlType}
              </button>
            )}

            <p className="ed-help-text">
              {ctrlType === 'car'
                ? 'W/S throttle & brake, A/D steer. Lower Tire Grip for drifting; set Min Steer Speed to 0 for tank turning.'
                : ctrlType === 'spaceship'
                  ? 'W/S thrust & reverse, A/D rotate. Set Space Damping to 0 for zero-G inertia or > 0 for stabilized flight.'
                  : ctrlType === 'none'
                    ? 'Client prediction is off. Drive movement in Python via entity.get_rigidbody().velocity.'
                    : 'Set Acceleration and Move Damping to 0 for instant arcade movement, or > 0 for smooth momentum.'}
            </p>
          </Section>
        )}

        {/* Animator */}
        {comps.animator && (
          <Section title="Animator" icon={Film} onHelp={onOpenDocs ? () => onOpenDocs('comp-animator') : undefined} {...makeCompMenuProps('animator')} onRemove={() => removeComp('animator')}>
            <label className="ed-field">
              <span className="ed-field-label">Sprite Object</span>
              <select
                className="ed-select"
                value={comps.animator.objectId || ''}
                onChange={(e) => updateComp('animator', { objectId: e.target.value })}
              >
                <option value="">(None)</option>
                {(assets.objects || []).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </label>
            <label className="ed-field">
              <span className="ed-field-label">Default Clip</span>
              {animClips.length > 0 ? (
                <select
                  className="ed-select"
                  value={comps.animator.defaultClip || ''}
                  onChange={(e) => updateComp('animator', { defaultClip: e.target.value })}
                >
                  <option value="">(None)</option>
                  {animClips.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
                </select>
              ) : (
                <input
                  className="ed-input"
                  value={comps.animator.defaultClip || ''}
                  placeholder="idle"
                  onChange={(e) => updateComp('animator', { defaultClip: e.target.value }, `an_cl_${entityIdx}`)}
                />
              )}
            </label>
            <NumField
              label="Speed"
              value={comps.animator.speed ?? 1}
              step={0.1}
              min={0}
              onChange={(speed) => updateComp('animator', { speed }, `an_sp_${entityIdx}`)}
            />
            <CheckField
              label="Loop"
              checked={comps.animator.loop !== false}
              onChange={(loop) => updateComp('animator', { loop })}
            />
            {comps.animator.objectId && onEditSprite && (
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                onClick={() => onEditSprite(comps.animator.objectId, 'anim')}
              >
                <Film size={12} />
                <span>Edit Animation Clips</span>
              </button>
            )}
          </Section>
        )}

        {/* Physics Effector (0ms client-predicted bounce / boost / wind / radial / surface) */}
        {comps.effector && (() => {
          const eff = comps.effector;
          const mode = eff.mode || 'bounce';
          const isDirectional = mode === 'bounce' || mode === 'impulse' || mode === 'force';
          const dir = Array.isArray(eff.direction) && eff.direction.length >= 2 ? eff.direction : [0, 1];
          const effMask = eff.layerMask !== undefined ? (eff.layerMask >>> 0) : 0xFFFFFFFF;
          const strengthLabel = mode === 'bounce'
            ? 'Launch Velocity'
            : mode === 'impulse'
              ? 'Boost Speed'
              : mode === 'force'
                ? 'Acceleration'
                : mode === 'radial'
                  ? 'Radial Force (+push/-pull)'
                  : 'Speed Multiplier';
          return (
            <Section
              title="Physics Effector"
              icon={Zap}
              enabled={eff.enabled !== false}
              onToggleEnabled={(enabled) => updateComp('effector', { enabled })}
              onHelp={onOpenDocs ? () => onOpenDocs('comp-effector') : undefined}
              {...makeCompMenuProps('effector')}
              onRemove={() => removeComp('effector')}
            >
              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['effector.mode']}>Mode</span>
                <select
                  className="ed-select"
                  value={mode}
                  onChange={(e) => {
                    const nextMode = e.target.value;
                    const defaultStrength = nextMode === 'surface' ? 0.5 : nextMode === 'force' ? 28 : nextMode === 'radial' ? 24 : 21;
                    updateComp('effector', { mode: nextMode, strength: eff.mode === nextMode ? eff.strength : defaultStrength });
                  }}
                >
                  {EFFECTOR_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </label>

              {isDirectional && (
                <>
                  <Vec2Field
                    label="Direction"
                    value={dir}
                    step={0.1}
                    onChange={(direction) => updateComp('effector', { direction }, `eff_dir_${entityIdx}`)}
                  />
                  <div className="ed-dir-presets" role="group" aria-label="Effector direction presets">
                    {RAY_DIR_PRESETS.map((p) => {
                      const active = Math.abs(dir[0] - p.dir[0]) < 0.01 && Math.abs(dir[1] - p.dir[1]) < 0.01;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          className={`ed-cat-chip ${active ? 'is-on' : ''}`}
                          onClick={() => updateComp('effector', { direction: [...p.dir] })}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              <NumField
                label={strengthLabel}
                tooltip={INSPECTOR_TOOLTIPS['effector.strength']}
                value={eff.strength ?? 21}
                step={mode === 'surface' ? 0.05 : 1}
                min={mode === 'surface' ? 0 : undefined}
                onChange={(strength) => updateComp('effector', { strength: mode === 'surface' ? Math.max(0, strength) : strength }, `eff_str_${entityIdx}`)}
              />

              {mode === 'bounce' && (
                <CheckField
                  label="Preserve Side Velocity"
                  tooltip={INSPECTOR_TOOLTIPS['effector.preservePerpendicular']}
                  checked={eff.preservePerpendicular !== false}
                  onChange={(preservePerpendicular) => updateComp('effector', { preservePerpendicular })}
                />
              )}

              <div className="ed-ground-section">
                <div className="ed-ground-head">
                  <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['effector.layerMask']}>Affects Layers</span>
                  <div className="ed-head-links">
                    {effMask !== 0xFFFFFFFF ? (
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() => updateComp('effector', { layerMask: 0xFFFFFFFF })}
                      >
                        Reset (All)
                      </button>
                    ) : (
                      <span className="ed-ground-any">All layers</span>
                    )}
                    {onOpenSettings && (
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={onOpenSettings}
                        title="Define physics layer names in Project Settings"
                      >
                        Edit Layers
                      </button>
                    )}
                  </div>
                </div>
                <div className="ed-cat-chips" role="group" aria-label="Effector target layers">
                  {layerNames.map((lname, bit) => {
                    const bitMask = (1 << bit) >>> 0;
                    const isOn = (effMask & bitMask) !== 0;
                    return (
                      <button
                        key={`${bit}_${lname}`}
                        type="button"
                        aria-pressed={isOn}
                        className={`ed-cat-chip ${isOn ? 'is-on' : ''}`}
                        onClick={() => {
                          const base = effMask === 0xFFFFFFFF ? ((1 << layerNames.length) - 1) >>> 0 : effMask;
                          const next = (isOn ? (base & ~bitMask) : (base | bitMask)) >>> 0;
                          updateComp('effector', { layerMask: next });
                        }}
                      >
                        {isOn && <Check size={11} />}
                        <span>{lname}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {!comps.collider && (
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-xs"
                  onClick={() => updateEntity({
                    components: {
                      ...comps,
                      collider: { ...compDefaults.collider, isTrigger: true },
                    },
                  })}
                >
                  <Plus size={12} />
                  <span>Add Trigger Collider (required)</span>
                </button>
              )}

              <p className="ed-help-text">
                Runs identically on client and server for 0ms predicted trampolines, boost pads, wind tunnels, and gravity wells. Tune dynamically from Python via <code>entity.get_effector()</code>.
              </p>
            </Section>
          );
        })()}

        {/* Path Mover (0ms tick-deterministic moving platforms & orbiting obstacles) */}
        {comps.mover && (() => {
          const mv = comps.mover;
          const mode = mv.mode || 'pingpong';
          const off = Array.isArray(mv.offset) && mv.offset.length >= 2 ? mv.offset : [4, 0];
          return (
            <Section
              title="Path Mover"
              icon={ArrowLeftRight}
              enabled={mv.enabled !== false}
              onToggleEnabled={(enabled) => updateComp('mover', { enabled })}
              onHelp={onOpenDocs ? () => onOpenDocs('comp-mover') : undefined}
              {...makeCompMenuProps('mover')}
              onRemove={() => removeComp('mover')}
            >
              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['mover.mode']}>Mode</span>
                <select
                  className="ed-select"
                  value={mode}
                  onChange={(e) => updateComp('mover', { mode: e.target.value })}
                >
                  {MOVER_MODES.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </label>

              <Vec2Field
                label={mode === 'orbit' ? 'Orbit Radius' : 'Travel Offset'}
                value={off}
                step={0.5}
                onChange={(offset) => updateComp('mover', { offset }, `mv_off_${entityIdx}`)}
              />

              <NumField
                label="Speed"
                tooltip={INSPECTOR_TOOLTIPS['mover.speed']}
                value={mv.speed ?? 1}
                step={0.1}
                onChange={(speed) => updateComp('mover', { speed }, `mv_spd_${entityIdx}`)}
              />

              <NumField
                label="Phase (rad)"
                tooltip={INSPECTOR_TOOLTIPS['mover.phase']}
                value={mv.phase ?? 0}
                step={0.25}
                onChange={(phase) => updateComp('mover', { phase }, `mv_ph_${entityIdx}`)}
              />

              <NumField
                label="Spin Speed"
                tooltip={INSPECTOR_TOOLTIPS['mover.spinSpeed']}
                value={mv.spinSpeed ?? 0}
                step={0.25}
                onChange={(spinSpeed) => updateComp('mover', { spinSpeed }, `mv_spn_${entityIdx}`)}
              />

              <CheckField
                label="Carry Players on Top"
                tooltip={INSPECTOR_TOOLTIPS['mover.carryBodies']}
                checked={mv.carryBodies !== false}
                onChange={(carryBodies) => updateComp('mover', { carryBodies })}
              />

              <p className="ed-help-text">
                Moves deterministically from the server tick on both client and server with automatic player carrying — zero edge-fall desync or lag. Tune live in Python via <code>entity.get_mover()</code>.
              </p>
            </Section>
          );
        })()}

        {/* Audio Source (BGM / Ambient / Entity SFX) */}
        {comps.audioSource && (() => {
          const src = comps.audioSource;
          const audioList = assets.audio || [];
          const previewClip = async () => {
            if (!projectId || !src.clip) return;
            try {
              const url = await editorApi.fetchAudioBlobUrl(projectId, src.clip);
              if (!url) return;
              const el = new Audio(url);
              el.volume = Math.max(0, Math.min(1, Number(src.volume ?? 0.8)));
              el.playbackRate = Math.max(0.25, Math.min(4, Number(src.pitch ?? 1.0)));
              el.onended = () => URL.revokeObjectURL(url);
              el.onerror = () => URL.revokeObjectURL(url);
              await el.play();
            } catch { /* ignore */ }
          };
          return (
            <Section
              title="Audio Source"
              icon={Volume2}
              onHelp={onOpenDocs ? () => onOpenDocs('comp-audio') : undefined}
              {...makeCompMenuProps('audioSource')}
              onRemove={() => removeComp('audioSource')}
            >
              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['audioSource.clip']}>Clip</span>
                <div className="ed-inline-field">
                  <select
                    className="ed-select"
                    value={src.clip || ''}
                    onChange={(e) => updateComp('audioSource', { clip: e.target.value })}
                  >
                    <option value="">(None)</option>
                    {audioList.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                    {src.clip && !audioList.includes(src.clip) && (
                      <option value={src.clip}>{src.clip}</option>
                    )}
                  </select>
                  {src.clip && (
                    <button
                      type="button"
                      className="ed-btn ed-btn-secondary ed-btn-xs"
                      onClick={previewClip}
                      title="Preview sound in browser"
                    >
                      <Play size={11} />
                    </button>
                  )}
                </div>
              </label>

              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['audioSource.bus']}>Bus</span>
                <select
                  className="ed-select"
                  value={src.bus === 'music' ? 'music' : 'sfx'}
                  onChange={(e) => {
                    const nextBus = e.target.value;
                    updateComp('audioSource', { bus: nextBus, loop: nextBus === 'music' ? true : Boolean(src.loop) });
                  }}
                >
                  <option value="sfx">SFX (Sound Effects)</option>
                  <option value="music">Music (BGM)</option>
                </select>
              </label>

              <NumField
                label="Volume"
                tooltip={INSPECTOR_TOOLTIPS['audioSource.volume']}
                value={src.volume ?? 0.8}
                step={0.05}
                min={0}
                max={2}
                onChange={(volume) => updateComp('audioSource', { volume: Math.max(0, Math.min(2, volume)) }, `aud_vol_${entityIdx}`)}
              />

              {src.bus !== 'music' && (
                <NumField
                  label="Pitch"
                  tooltip={INSPECTOR_TOOLTIPS['audioSource.pitch']}
                  value={src.pitch ?? 1.0}
                  step={0.05}
                  min={0.25}
                  max={4}
                  onChange={(pitch) => updateComp('audioSource', { pitch: Math.max(0.25, Math.min(4, pitch)) }, `aud_pitch_${entityIdx}`)}
                />
              )}

              <CheckField
                label="Play On Start"
                tooltip={INSPECTOR_TOOLTIPS['audioSource.playOnStart']}
                checked={src.playOnStart !== false}
                onChange={(playOnStart) => updateComp('audioSource', { playOnStart })}
              />

              <CheckField
                label="Loop"
                tooltip={INSPECTOR_TOOLTIPS['audioSource.loop']}
                checked={!!src.loop}
                onChange={(loop) => updateComp('audioSource', { loop })}
              />

              {src.bus !== 'music' && (
                <>
                  <CheckField
                    label="Spatial (Distance)"
                    tooltip={INSPECTOR_TOOLTIPS['audioSource.spatial']}
                    checked={!!src.spatial}
                    onChange={(spatial) => updateComp('audioSource', { spatial })}
                  />
                  {src.spatial && (
                    <NumField
                      label="Max Distance"
                      tooltip={INSPECTOR_TOOLTIPS['audioSource.maxDistance']}
                      value={src.maxDistance ?? 24}
                      step={1}
                      min={1}
                      max={200}
                      onChange={(maxDistance) => updateComp('audioSource', { maxDistance: Math.max(1, maxDistance) }, `aud_dist_${entityIdx}`)}
                    />
                  )}
                </>
              )}

              <p className="ed-help-text">
                Call <code>shawnty.play_sound(&quot;coin&quot;)</code> or <code>src.play()</code> from Python.
              </p>
            </Section>
          );
        })()}

        {/* 2D Particle Emitter */}
        {comps.particles && (() => {
          const pc = comps.particles;
          return (
            <Section
              title="Particle Emitter"
              icon={Sparkles}
              enabled={pc.enabled !== false}
              onToggleEnabled={(enabled) => updateComp('particles', { enabled })}
              onHelp={onOpenDocs ? () => onOpenDocs('comp-particles') : undefined}
              {...makeCompMenuProps('particles')}
              onRemove={() => removeComp('particles')}
            >
              <label className="ed-field">
                <span className="ed-field-label">Preset</span>
                <select
                  className="ed-select"
                  value=""
                  onChange={(e) => {
                    const pr = PARTICLE_PRESETS.find((p) => p.id === e.target.value);
                    if (pr) updateComp('particles', pr.data);
                  }}
                >
                  <option value="">Apply preset...</option>
                  {PARTICLE_PRESETS.map((pr) => (
                    <option key={pr.id} value={pr.id}>{pr.label}</option>
                  ))}
                </select>
              </label>

              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['particles.shape']}>Shape</span>
                <select
                  className="ed-select"
                  value={pc.shape || 'circle'}
                  onChange={(e) => updateComp('particles', { shape: e.target.value })}
                >
                  {PARTICLE_SHAPES.map((s) => (
                    <option key={s.value} value={s.value}>{s.label}</option>
                  ))}
                </select>
              </label>

              <CheckField
                label="Emitting"
                tooltip={INSPECTOR_TOOLTIPS['particles.emitting']}
                checked={pc.emitting !== false}
                onChange={(emitting) => updateComp('particles', { emitting })}
              />
              <CheckField
                label="Additive Glow"
                tooltip={INSPECTOR_TOOLTIPS['particles.additive']}
                checked={pc.additive !== false}
                onChange={(additive) => updateComp('particles', { additive })}
              />
              <CheckField
                label="Burst On Start"
                tooltip={INSPECTOR_TOOLTIPS['particles.burstOnStart']}
                checked={!!pc.burstOnStart}
                onChange={(burstOnStart) => updateComp('particles', { burstOnStart })}
              />

              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['particles.colorStart']}>Start Color</span>
                <div className="ed-inline-field">
                  <input
                    type="color"
                    className="ed-color-input"
                    value={rgbaToHex(pc.colorStart || [1, 0.85, 0.3, 1])}
                    onChange={(e) => updateComp('particles', { colorStart: hexToRgba(e.target.value, pc.colorStart?.[3] ?? 1) }, `pt_c0_${entityIdx}`)}
                  />
                  <input
                    type="number"
                    className="ed-input ed-input-sm"
                    style={{ width: 64 }}
                    step={0.05}
                    min={0}
                    max={1}
                    title="Start Alpha (0..1)"
                    value={pc.colorStart?.[3] ?? 1}
                    onChange={(e) => {
                      const c = Array.isArray(pc.colorStart) ? [...pc.colorStart] : [1, 0.85, 0.3, 1];
                      c[3] = Math.max(0, Math.min(1, Number(e.target.value) || 0));
                      updateComp('particles', { colorStart: c }, `pt_a0_${entityIdx}`);
                    }}
                  />
                </div>
              </label>

              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['particles.colorEnd']}>End Color</span>
                <div className="ed-inline-field">
                  <input
                    type="color"
                    className="ed-color-input"
                    value={rgbaToHex(pc.colorEnd || [1, 0.32, 0.2, 0])}
                    onChange={(e) => updateComp('particles', { colorEnd: hexToRgba(e.target.value, pc.colorEnd?.[3] ?? 0) }, `pt_c1_${entityIdx}`)}
                  />
                  <input
                    type="number"
                    className="ed-input ed-input-sm"
                    style={{ width: 64 }}
                    step={0.05}
                    min={0}
                    max={1}
                    title="End Alpha (0..1)"
                    value={pc.colorEnd?.[3] ?? 0}
                    onChange={(e) => {
                      const c = Array.isArray(pc.colorEnd) ? [...pc.colorEnd] : [1, 0.32, 0.2, 0];
                      c[3] = Math.max(0, Math.min(1, Number(e.target.value) || 0));
                      updateComp('particles', { colorEnd: c }, `pt_a1_${entityIdx}`);
                    }}
                  />
                </div>
              </label>

              <NumField
                label="Emit Rate (/s)"
                tooltip={INSPECTOR_TOOLTIPS['particles.emitRate']}
                value={pc.emitRate ?? 22}
                step={2}
                min={0}
                max={240}
                onChange={(emitRate) => updateComp('particles', { emitRate: Math.max(0, Math.min(240, emitRate)) }, `pt_rate_${entityIdx}`)}
              />
              <NumField
                label="Burst Count"
                tooltip={INSPECTOR_TOOLTIPS['particles.burstCount']}
                value={pc.burstCount ?? 16}
                step={2}
                min={1}
                max={256}
                onChange={(burstCount) => updateComp('particles', { burstCount: Math.max(1, Math.min(256, Math.round(burstCount))) }, `pt_burst_${entityIdx}`)}
              />
              <NumField
                label="Angle (°)"
                tooltip={INSPECTOR_TOOLTIPS['particles.angleDeg']}
                value={pc.angleDeg ?? 90}
                step={5}
                onChange={(angleDeg) => updateComp('particles', { angleDeg }, `pt_ang_${entityIdx}`)}
              />
              <NumField
                label="Spread (°)"
                tooltip={INSPECTOR_TOOLTIPS['particles.spreadDeg']}
                value={pc.spreadDeg ?? 60}
                step={5}
                min={0}
                max={360}
                onChange={(spreadDeg) => updateComp('particles', { spreadDeg: Math.max(0, Math.min(360, spreadDeg)) }, `pt_spr_${entityIdx}`)}
              />
              <NumField
                label="Speed Min"
                tooltip={INSPECTOR_TOOLTIPS['particles.speed']}
                value={pc.speedMin ?? 1.5}
                step={0.25}
                min={0}
                onChange={(speedMin) => updateComp('particles', { speedMin: Math.max(0, speedMin) }, `pt_smin_${entityIdx}`)}
              />
              <NumField
                label="Speed Max"
                tooltip={INSPECTOR_TOOLTIPS['particles.speed']}
                value={pc.speedMax ?? 4.5}
                step={0.25}
                min={0}
                onChange={(speedMax) => updateComp('particles', { speedMax: Math.max(0, speedMax) }, `pt_smax_${entityIdx}`)}
              />
              <NumField
                label="Life Min (s)"
                tooltip={INSPECTOR_TOOLTIPS['particles.lifetime']}
                value={pc.lifetimeMin ?? 0.25}
                step={0.05}
                min={0.05}
                onChange={(lifetimeMin) => updateComp('particles', { lifetimeMin: Math.max(0.05, lifetimeMin) }, `pt_lmin_${entityIdx}`)}
              />
              <NumField
                label="Life Max (s)"
                tooltip={INSPECTOR_TOOLTIPS['particles.lifetime']}
                value={pc.lifetimeMax ?? 0.65}
                step={0.05}
                min={0.05}
                onChange={(lifetimeMax) => updateComp('particles', { lifetimeMax: Math.max(0.05, lifetimeMax) }, `pt_lmax_${entityIdx}`)}
              />
              <NumField
                label="Size Start"
                tooltip={INSPECTOR_TOOLTIPS['particles.size']}
                value={pc.sizeStart ?? 0.24}
                step={0.02}
                min={0.01}
                onChange={(sizeStart) => updateComp('particles', { sizeStart: Math.max(0.01, sizeStart) }, `pt_sz0_${entityIdx}`)}
              />
              <NumField
                label="Size End"
                tooltip={INSPECTOR_TOOLTIPS['particles.size']}
                value={pc.sizeEnd ?? 0.04}
                step={0.02}
                min={0}
                onChange={(sizeEnd) => updateComp('particles', { sizeEnd: Math.max(0, sizeEnd) }, `pt_sz1_${entityIdx}`)}
              />
              <NumField
                label="Gravity"
                tooltip={INSPECTOR_TOOLTIPS['particles.gravity']}
                value={pc.gravity ?? -6}
                step={0.5}
                onChange={(gravity) => updateComp('particles', { gravity }, `pt_grav_${entityIdx}`)}
              />
              <NumField
                label="Drag"
                tooltip={INSPECTOR_TOOLTIPS['particles.drag']}
                value={pc.drag ?? 1.2}
                step={0.1}
                min={0}
                onChange={(drag) => updateComp('particles', { drag: Math.max(0, drag) }, `pt_drag_${entityIdx}`)}
              />
              <Vec2Field
                label="Local Offset"
                tooltip={INSPECTOR_TOOLTIPS['particles.localOffset']}
                value={pc.localOffset || [0, 0]}
                step={0.1}
                onChange={(localOffset) => updateComp('particles', { localOffset }, `pt_off_${entityIdx}`)}
              />
              <NumField
                label="Spawn Radius"
                tooltip={INSPECTOR_TOOLTIPS['particles.spawnRadius']}
                value={pc.spawnRadius ?? 0.12}
                step={0.05}
                min={0}
                onChange={(spawnRadius) => updateComp('particles', { spawnRadius: Math.max(0, spawnRadius) }, `pt_rad_${entityIdx}`)}
              />

              <p className="ed-help-text">
                Call <code>entity.burst_particles()</code> or <code>shawnty.emit_particles(pos)</code> from Python.
              </p>
            </Section>
          );
        })()}

        {/* Parallax Background */}
        {comps.parallax && (() => {
          const px = comps.parallax;
          return (
            <Section
              title="Parallax Background"
              icon={Layers}
              enabled={px.enabled !== false}
              onToggleEnabled={(enabled) => updateComp('parallax', { enabled })}
              onHelp={onOpenDocs ? () => onOpenDocs('comp-parallax') : undefined}
              {...makeCompMenuProps('parallax')}
            >
              <Vec2Field
                label="Scroll Factor"
                tooltip={INSPECTOR_TOOLTIPS['parallax.factor']}
                value={px.factor || [0.5, 0.25]}
                step={0.05}
                onChange={(factor) => updateComp('parallax', { factor }, `px_fac_${entityIdx}`)}
              />
              <Vec2Field
                label="Auto Scroll"
                tooltip={INSPECTOR_TOOLTIPS['parallax.autoScroll']}
                value={px.autoScroll || [0, 0]}
                step={0.1}
                onChange={(autoScroll) => updateComp('parallax', { autoScroll }, `px_scr_${entityIdx}`)}
              />
              <CheckField
                label="Repeat Horizontally"
                tooltip={INSPECTOR_TOOLTIPS['parallax.repeatX']}
                checked={!!px.repeatX}
                onChange={(repeatX) => updateComp('parallax', { repeatX })}
              />
              <CheckField
                label="Repeat Vertically"
                tooltip={INSPECTOR_TOOLTIPS['parallax.repeatY']}
                checked={!!px.repeatY}
                onChange={(repeatY) => updateComp('parallax', { repeatY })}
              />
              <NumField
                label="Sort Order"
                tooltip={INSPECTOR_TOOLTIPS['parallax.sortOrder']}
                value={px.sortOrder ?? -10}
                step={1}
                min={-1000}
                max={1000}
                onChange={(sortOrder) => updateComp('parallax', { sortOrder: Math.round(sortOrder) }, `px_ord_${entityIdx}`)}
              />
              <p className="ed-help-text">
                Factor 0 pins to screen; 0.3–0.6 feels distant; 1.0 matches world speed.
              </p>
            </Section>
          );
        })()}

        {/* Light 2D */}
        {comps.light2d && (() => {
          const l = comps.light2d;
          const lightPresets = {
            torch: { color: [1.0, 0.68, 0.28], intensity: 1.7, radius: 6.5, falloff: 1.5, innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.14, glow: 0.28 },
            neon: { color: [0.25, 0.88, 1.0], intensity: 1.5, radius: 5.5, falloff: 1.4, innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.04, glow: 0.32 },
            spot: { color: [1.0, 0.96, 0.82], intensity: 2.1, radius: 10.0, falloff: 1.2, innerAngleDeg: 28, outerAngleDeg: 58, flicker: 0.0, glow: 0.18 },
            crystal: { color: [0.72, 0.45, 1.0], intensity: 1.6, radius: 5.0, falloff: 1.6, innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.08, glow: 0.35 },
            moon: { color: [0.68, 0.8, 1.0], intensity: 1.2, radius: 16.0, falloff: 1.1, innerAngleDeg: 360, outerAngleDeg: 360, flicker: 0.0, glow: 0.12 },
          };
          return (
            <Section
              title="Light 2D"
              icon={Sun}
              enabled={l.enabled !== false}
              onToggleEnabled={(enabled) => updateComp('light2d', { enabled })}
              onHelp={onOpenDocs ? () => onOpenDocs('comp-light2d') : undefined}
              {...makeCompMenuProps('light2d')}
            >
              <label className="ed-field">
                <span className="ed-field-label">Preset</span>
                <select
                  className="ed-select"
                  value=""
                  onChange={(e) => {
                    const p = lightPresets[e.target.value];
                    if (p) updateComp('light2d', p);
                  }}
                >
                  <option value="">Apply preset...</option>
                  <option value="torch">Warm Torch</option>
                  <option value="neon">Cool Neon</option>
                  <option value="spot">Headlight Spotlight</option>
                  <option value="crystal">Crystal Glow</option>
                  <option value="moon">Soft Moonlight</option>
                </select>
              </label>
              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['light2d.color']}>Color</span>
                <input
                  type="color"
                  className="ed-color-input"
                  value={rgbaToHex([...(l.color || [1, 0.85, 0.55]), 1])}
                  onChange={(e) => updateComp('light2d', { color: hexToRgba(e.target.value, 1).slice(0, 3) }, `l2d_c_${entityIdx}`)}
                />
              </label>
              <NumField
                label="Intensity"
                tooltip={INSPECTOR_TOOLTIPS['light2d.intensity']}
                value={l.intensity ?? 1.4}
                step={0.1}
                min={0}
                max={5}
                onChange={(intensity) => updateComp('light2d', { intensity: Math.max(0, Math.min(5, intensity)) }, `l2d_int_${entityIdx}`)}
              />
              <NumField
                label="Radius"
                tooltip={INSPECTOR_TOOLTIPS['light2d.radius']}
                value={l.radius ?? 6.0}
                step={0.5}
                min={0.5}
                max={50}
                onChange={(radius) => updateComp('light2d', { radius: Math.max(0.5, Math.min(50, radius)) }, `l2d_rad_${entityIdx}`)}
              />
              <NumField
                label="Falloff"
                tooltip={INSPECTOR_TOOLTIPS['light2d.falloff']}
                value={l.falloff ?? 1.6}
                step={0.1}
                min={0.25}
                max={6}
                onChange={(falloff) => updateComp('light2d', { falloff: Math.max(0.25, Math.min(6, falloff)) }, `l2d_fall_${entityIdx}`)}
              />
              <NumField
                label="Inner Cone (°)"
                tooltip={INSPECTOR_TOOLTIPS['light2d.angles']}
                value={l.innerAngleDeg ?? 360}
                step={5}
                min={1}
                max={360}
                onChange={(innerAngleDeg) => updateComp('light2d', {
                  innerAngleDeg: Math.max(1, Math.min(l.outerAngleDeg ?? 360, innerAngleDeg)),
                }, `l2d_ina_${entityIdx}`)}
              />
              <NumField
                label="Outer Cone (°)"
                tooltip={INSPECTOR_TOOLTIPS['light2d.angles']}
                value={l.outerAngleDeg ?? 360}
                step={5}
                min={1}
                max={360}
                onChange={(outerAngleDeg) => {
                  const clamped = Math.max(1, Math.min(360, outerAngleDeg));
                  updateComp('light2d', {
                    outerAngleDeg: clamped,
                    innerAngleDeg: Math.min(l.innerAngleDeg ?? 360, clamped),
                  }, `l2d_outa_${entityIdx}`);
                }}
              />
              <NumField
                label="Flicker"
                tooltip={INSPECTOR_TOOLTIPS['light2d.flicker']}
                value={l.flicker ?? 0}
                step={0.02}
                min={0}
                max={0.6}
                onChange={(flicker) => updateComp('light2d', { flicker: Math.max(0, Math.min(0.6, flicker)) }, `l2d_flk_${entityIdx}`)}
              />
              <NumField
                label="Glow Halo"
                tooltip={INSPECTOR_TOOLTIPS['light2d.glow']}
                value={l.glow ?? 0.22}
                step={0.05}
                min={0}
                max={1}
                onChange={(glow) => updateComp('light2d', { glow: Math.max(0, Math.min(1, glow)) }, `l2d_glw_${entityIdx}`)}
              />
              <Vec2Field
                label="Local Offset"
                tooltip={INSPECTOR_TOOLTIPS['light2d.localOffset']}
                value={l.localOffset || [0, 0]}
                step={0.1}
                onChange={(localOffset) => updateComp('light2d', { localOffset }, `l2d_off_${entityIdx}`)}
              />
              <p className="ed-help-text">
                Enable 2D Lighting under Main Camera to shade sprites with ambient light.
              </p>
            </Section>
          );
        })()}

        {/* 2D Tilemap with Auto-Merged Colliders */}
        {comps.tilemap && (() => {
          const tm = comps.tilemap;
          const stats = computeMergedTilemapRects(tm);
          const isPainting = !!tilemapPaint?.active;
          const activeTileId = tilemapPaint?.tileId ?? 0;
          return (
            <Section
              title="Tilemap"
              icon={Grid3X3}
              enabled={tm.enabled !== false}
              onToggleEnabled={(enabled) => updateComp('tilemap', { enabled })}
              onHelp={onOpenDocs ? () => onOpenDocs('comp-tilemap') : undefined}
              {...makeCompMenuProps('tilemap')}
            >
              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['tilemap.objectId']}>Tileset Sprite</span>
                <select
                  className="ed-select"
                  value={tm.objectId || ''}
                  onChange={(e) => updateComp('tilemap', { objectId: e.target.value })}
                >
                  <option value="">None</option>
                  {(assets.objects || []).map((obj) => (
                    <option key={obj} value={obj}>{obj}</option>
                  ))}
                </select>
              </label>
              <div className="ed-script-actions">
                <button
                  type="button"
                  className={`ed-btn ed-btn-xs ${isPainting ? 'ed-btn-primary' : 'ed-btn-secondary'}`}
                  style={{ flex: 1, justifyContent: 'center' }}
                  onClick={() => onTilemapPaintChange?.({ active: !isPainting, tileId: activeTileId })}
                >
                  <Paintbrush size={12} />
                  <span>{isPainting ? 'Done Painting' : 'Paint Tiles'}</span>
                </button>
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-xs"
                  onClick={() => {
                    const w = Math.max(1, Math.min(256, Math.round(Number(tm.width) || 16)));
                    const h = Math.max(1, Math.min(256, Math.round(Number(tm.height) || 8)));
                    updateComp('tilemap', { tiles: new Array(w * h).fill(-1) });
                  }}
                >
                  Clear Grid
                </button>
              </div>
              {isPainting && (
                <NumField
                  label="Brush Frame"
                  tooltip={INSPECTOR_TOOLTIPS['tilemap.brushFrame']}
                  value={activeTileId}
                  step={1}
                  min={0}
                  max={255}
                  onChange={(v) => onTilemapPaintChange?.({ active: true, tileId: Math.max(0, Math.round(v)) })}
                />
              )}
              <NumField
                label="Tile Size"
                tooltip={INSPECTOR_TOOLTIPS['tilemap.tileSize']}
                value={tm.tileSize ?? 1.0}
                step={0.25}
                min={0.25}
                max={8}
                onChange={(tileSize) => updateComp('tilemap', { tileSize: Math.max(0.25, Math.min(8, tileSize)) }, `tm_sz_${entityIdx}`)}
              />
              <NumField
                label="Columns"
                tooltip={INSPECTOR_TOOLTIPS['tilemap.dimensions']}
                value={tm.width ?? 16}
                step={1}
                min={1}
                max={256}
                onChange={(w) => replaceComp('tilemap', resizeTilemapGrid(tm, w, tm.height ?? 8))}
              />
              <NumField
                label="Rows"
                tooltip={INSPECTOR_TOOLTIPS['tilemap.dimensions']}
                value={tm.height ?? 8}
                step={1}
                min={1}
                max={256}
                onChange={(h) => replaceComp('tilemap', resizeTilemapGrid(tm, tm.width ?? 16, h))}
              />
              <label className="ed-field">
                <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['tilemap.layer']}>Render Layer</span>
                <select
                  className="ed-select"
                  value={tm.layer || 'Background'}
                  onChange={(e) => updateComp('tilemap', { layer: e.target.value })}
                >
                  {LAYERS.map((l) => <option key={l} value={l}>{l}</option>)}
                </select>
              </label>
              <NumField
                label="Sort Order"
                tooltip={INSPECTOR_TOOLTIPS['tilemap.sortOrder']}
                value={tm.sortOrder ?? -5}
                step={1}
                min={-1000}
                max={1000}
                onChange={(sortOrder) => updateComp('tilemap', { sortOrder: Math.round(sortOrder) }, `tm_ord_${entityIdx}`)}
              />
              <CheckField
                label="Auto-Merged Colliders"
                tooltip={INSPECTOR_TOOLTIPS['tilemap.generateColliders']}
                checked={tm.generateColliders !== false}
                onChange={(generateColliders) => updateComp('tilemap', { generateColliders })}
              />
              {tm.generateColliders !== false && (
                <label className="ed-field">
                  <span className="ed-field-label" title={INSPECTOR_TOOLTIPS['tilemap.physicsLayer']}>Physics Layer</span>
                  <select
                    className="ed-select"
                    value={tm.physicsLayer ?? 1}
                    onChange={(e) => updateComp('tilemap', { physicsLayer: Number(e.target.value) })}
                  >
                    {layerNames.map((name, idx) => (
                      <option key={idx} value={idx}>{idx}: {name}</option>
                    ))}
                  </select>
                </label>
              )}
              <p className="ed-help-text">
                {stats.tileCount} painted tiles → {stats.rects.length} auto-merged colliders. Left-drag paints; right-drag erases.
              </p>
            </Section>
          );
        })()}

        {/* Composable Raycast Sensors */}
        {raycastList.map((rc, i) => (
          <RaycastCard
            key={`ray_${i}`}
            ray={rc}
            index={i}
            entityIdx={entityIdx}
            layerNames={layerNames}
            onChange={(updated, ck) => {
              const next = raycastList.map((item, idx) => (idx === i ? updated : item));
              setRaycasts(next, ck);
            }}
            onRemove={() => {
              const next = raycastList.filter((_, idx) => idx !== i);
              setRaycasts(next);
            }}
            onOpenSettings={onOpenSettings}
            onOpenDocs={onOpenDocs}
          />
        ))}

        {/* Composable Python Scripts */}
        {scriptList.map((sc, i) => (
          <ScriptCard
            key={`script_${i}_${sc.path || 'empty'}`}
            projectId={projectId}
            script={sc}
            index={i}
            assets={assets}
            scenes={scenes}
            sceneEntities={sceneData.entities}
            entityRaycasts={raycastList}
            spriteCache={spriteCache}
            onChange={(updated, ck) => {
              const next = scriptList.map((item, idx) => (idx === i ? updated : item));
              setScripts(next, ck);
            }}
            onRemove={() => {
              const next = scriptList.filter((_, idx) => idx !== i);
              setScripts(next);
            }}
            onAddRaycast={(preferredName, propKey) => {
              const existing = new Set(raycastList.map((r) => r.name));
              const base = (preferredName || '').trim() || `ray_${raycastList.length + 1}`;
              let name = base;
              let n = 2;
              while (existing.has(name)) name = `${base}_${n++}`;
              const nextRay = {
                name,
                enabled: true,
                offset: [0, 0],
                direction: [1, 0],
                length: 3,
                rotateWithEntity: true,
                hitTriggers: false,
                layerMask: 0xFFFFFFFF,
              };
              const nextScripts = scriptList.map((item, idx) => (
                idx === i ? { ...item, properties: { ...(item.properties || {}), [propKey]: name } } : item
              ));
              const nextComps = { ...comps, raycasts: [...raycastList, nextRay], scripts: nextScripts };
              delete nextComps.raycast;
              delete nextComps.script;
              updateEntity({ components: nextComps });
            }}
            onOpenScript={onOpenScript}
            onCreateScript={onCreateScript}
            onEditPrefab={onOpenPrefab}
            onOpenDocs={onOpenDocs}
          />
        ))}

        {/* Unity-style Searchable Add Component Popover */}
        <AddComponentMenu
          singularComponents={singularComponents}
          scripts={assets.scripts || []}
          onAddBuiltin={addComp}
          onAttachScript={attachScriptByName}
        />
      </div>
    </aside>
  );
}
