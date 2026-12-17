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
  Layers,
  Check,
} from 'lucide-react';
import { editorApi } from './editorApi';

const LAYERS = ['Background', 'Foreground', 'Player', 'UI'];
const BODY_TYPES = ['Static', 'Dynamic', 'Kinematic'];
const DEFAULT_CATEGORIES = ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'];
const CONTROLLER_TYPES = [
  { value: 'platformer', label: 'Platformer (A/D + Space)' },
  { value: 'topdown', label: 'Top-Down (WASD)' },
  { value: 'car', label: 'Car / 2D Vehicle (W/S + A/D)' },
  { value: 'spaceship', label: 'Spaceship (Thrust + Rotate)' },
  { value: 'none', label: 'None (Moved by Python Script)' },
];
const UI_TYPES = ['Panel', 'Text', 'Button', 'Input'];
const UI_ACTIONS = ['', 'Join', 'Host', 'Quit', 'ToggleActive'];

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

function Section({ title, icon: Icon, onRemove, defaultOpen = true, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="ed-comp">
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
      {open && <div className="ed-comp-body">{children}</div>}
    </section>
  );
}

function NumField({ label, value, onChange, step = 0.5, min, max }) {
  return (
    <label className="ed-field">
      <span className="ed-field-label">{label}</span>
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
          <span>X</span>
          <input
            type="number"
            className="ed-input ed-mono"
            step={step}
            value={Number.isFinite(x) ? x : 0}
            onChange={(e) => onChange([parseFloat(e.target.value) || 0, y])}
          />
        </label>
        <label className="ed-vec2-axis">
          <span>Y</span>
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

function CheckField({ label, checked, onChange }) {
  return (
    <label className="ed-field ed-field-check">
      <span className="ed-field-label">{label}</span>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function AssetRefField({
  label,
  kind, // 'prefab' | 'sprite' | 'scene' | 'entity'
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
  const Icon = kind === 'prefab' ? Box : kind === 'sprite' ? ImageIcon : kind === 'scene' ? Layers : Move;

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
  spriteCache,
  onChange,
  onRemove,
  onOpenScript,
  onCreateScript,
  onEditPrefab,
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

  const setProp = (key, val) => onChange({ ...script, properties: { ...savedProps, [key]: val } });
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
    <Section title={title} icon={Code2} onRemove={onRemove}>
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
            onChange={(e) => onChange({ ...script, class: e.target.value })}
          />
        )}
      </label>

      <div className="ed-subhead">Properties</div>
      {metaProps.map((mp) => {
        const currentVal = savedProps[mp.name] !== undefined ? savedProps[mp.name] : mp.default;
        if (mp.type === 'boolean') {
          return <CheckField key={mp.name} label={mp.name} checked={!!currentVal} onChange={(v) => setProp(mp.name, v)} />;
        }
        if (mp.type === 'number') {
          return <NumField key={mp.name} label={mp.name} value={Number(currentVal)} step={0.5} onChange={(v) => setProp(mp.name, v)} />;
        }
        if (mp.type === 'prefab') {
          return (
            <AssetRefField
              key={mp.name}
              label={mp.name}
              kind="prefab"
              value={String(currentVal ?? '')}
              options={(assets.prefabs || []).map((p) => ({ value: p, label: p }))}
              onChange={(v) => setProp(mp.name, v)}
              onEditPrefab={onEditPrefab}
            />
          );
        }
        if (mp.type === 'sprite') {
          return (
            <AssetRefField
              key={mp.name}
              label={mp.name}
              kind="sprite"
              value={String(currentVal ?? '')}
              options={(assets.objects || []).map((o) => ({ value: o, label: o }))}
              spriteCache={spriteCache}
              onChange={(v) => setProp(mp.name, v)}
            />
          );
        }
        if (mp.type === 'entity') {
          const names = [...new Set((sceneEntities || []).map((e) => e.name).filter(Boolean))];
          return (
            <AssetRefField
              key={mp.name}
              label={mp.name}
              kind="entity"
              value={String(currentVal ?? '')}
              options={names.map((n) => ({ value: n, label: n }))}
              onChange={(v) => setProp(mp.name, v)}
            />
          );
        }
        if (mp.type === 'scene') {
          return (
            <AssetRefField
              key={mp.name}
              label={mp.name}
              kind="scene"
              value={String(currentVal ?? '')}
              options={(scenes || []).map((s) => ({ value: `scenes/${s}.scene`, label: `${s}.scene` }))}
              onChange={(v) => setProp(mp.name, v)}
            />
          );
        }
        if (mp.type === 'enum') {
          return (
            <label key={mp.name} className="ed-field">
              <span className="ed-field-label">{mp.name}</span>
              <select className="ed-select" value={currentVal || ''} onChange={(e) => setProp(mp.name, e.target.value)}>
                {mp.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
              </select>
            </label>
          );
        }
        return (
          <label key={mp.name} className="ed-field">
            <span className="ed-field-label">{mp.name}</span>
            <input className="ed-input" value={String(currentVal ?? '')} onChange={(e) => setProp(mp.name, e.target.value)} />
          </label>
        );
      })}

      {extraKeys.map((k) => (
        <div key={k} className="ed-prop-custom">
          <span className="ed-field-label">{k}</span>
          <input
            className="ed-input ed-mono"
            value={String(savedProps[k] ?? '')}
            onChange={(e) => {
              const raw = e.target.value;
              const val = raw === 'true' ? true : raw === 'false' ? false : (raw !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : raw);
              setProp(k, val);
            }}
          />
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            onClick={() => removeProp(k)}
            aria-label={`Remove property ${k}`}
          >
            <Trash2 size={12} />
          </button>
        </div>
      ))}

      <form className="ed-prop-add" onSubmit={addCustomProp}>
        <input
          className="ed-input ed-input-sm"
          placeholder="key"
          value={newPropKey}
          onChange={(e) => setNewPropKey(e.target.value)}
          aria-label="New property name"
        />
        <input
          className="ed-input ed-input-sm ed-mono"
          placeholder="value"
          value={newPropVal}
          onChange={(e) => setNewPropVal(e.target.value)}
          aria-label="New property value"
        />
        <button type="submit" className="ed-btn ed-btn-secondary ed-btn-xs" title="Add property">
          <Plus size={12} />
        </button>
      </form>
    </Section>
  );
}

export default function ComponentInspector({
  projectId,
  selected,
  sceneData,
  scenes,
  categories,
  assets,
  spriteCache,
  editingPrefab,
  onUpdateSceneMeta,
  onUpdateEntity,
  onUpdateUi,
  onAddCategory,
  onSaveAsPrefab,
  onOpenScript,
  onCreateScript,
  onOpenPrefab,
  onUploadSprite,
}) {
  const [animClips, setAnimClips] = useState([]);
  const [uploadingSprite, setUploadingSprite] = useState(false);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const spriteFileRef = useRef(null);

  const entity = selected?.type === 'entity' ? (sceneData.entities || [])[selected.index] : null;
  const uiEl = selected?.type === 'ui' ? (sceneData.ui || [])[selected.index] : null;

  // Load animation clips when animator objectId changes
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

  // --- Main Camera Inspector ---
  if (selected?.type === 'camera' && !editingPrefab) {
    const cam = sceneData.camera || { position: [0, 0], scale: 1, followPlayer: false, smoothness: 8 };
    const settings = sceneData.settings || {};
    const scale = cam.scale > 0 ? cam.scale : 1;
    const viewH = 10 * scale;
    const viewW = viewH * (16 / 9);
    return (
      <aside className="ed-panel ed-inspector" aria-label="Main Camera Inspector">
        <div className="ed-panel-header">
          <span className="ed-panel-title">Main Camera</span>
        </div>
        <div className="ed-inspector-scroll">
          <Section title="Camera" icon={Camera}>
            <Vec2Field
              label="Position"
              value={cam.position || [0, 0]}
              onChange={(position) => onUpdateSceneMeta({ camera: { ...cam, position } })}
            />
            <NumField
              label="Zoom Scale"
              value={scale}
              step={0.1}
              min={0.2}
              max={10}
              onChange={(nextScale) => onUpdateSceneMeta({ camera: { ...cam, scale: Math.max(0.2, nextScale) } })}
            />
            <CheckField
              label="Follow Player"
              checked={!!cam.followPlayer}
              onChange={(followPlayer) => onUpdateSceneMeta({ camera: { ...cam, followPlayer } })}
            />
            {cam.followPlayer && (
              <NumField
                label="Smoothness"
                value={cam.smoothness ?? 8}
                step={1}
                min={0}
                max={30}
                onChange={(smoothness) => onUpdateSceneMeta({ camera: { ...cam, smoothness: Math.max(0, smoothness) } })}
              />
            )}
            <p className="ed-help-text">
              View area: {viewW.toFixed(1)} x {viewH.toFixed(1)} world units (16:9). Drag the camera box or its corners in the viewport to adjust visually.
            </p>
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

  // --- UI Element Inspector ---
  if (uiEl) {
    const update = (patch) => onUpdateUi(selected.index, { ...uiEl, ...patch });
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
              <input className="ed-input" value={uiEl.name || ''} onChange={(e) => update({ name: e.target.value })} />
            </label>
            <label className="ed-field">
              <span className="ed-field-label">Type</span>
              <select className="ed-select" value={uiEl.type || 'Panel'} onChange={(e) => update({ type: e.target.value })}>
                {UI_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </label>
          </div>

          <Section title="Layout (1280x720)" icon={LayoutPanelTop}>
            <Vec2Field label="Position" value={uiEl.position || [0, 0]} step={10} onChange={(position) => update({ position })} />
            <Vec2Field label="Size" value={uiEl.size || [160, 48]} step={10} onChange={(size) => update({ size })} />
            <CheckField label="Active" checked={uiEl.active !== false} onChange={(active) => update({ active })} />
          </Section>

          <Section title="Appearance" icon={ImageIcon}>
            <label className="ed-field">
              <span className="ed-field-label">Background</span>
              <div className="ed-color-row">
                <input
                  type="color"
                  value={rgbaToHex(bg)}
                  onChange={(e) => update({ backgroundColor: hexToRgba(e.target.value, bg[3] ?? 1) })}
                />
                <input
                  type="number"
                  className="ed-input ed-mono"
                  step={0.1}
                  min={0}
                  max={1}
                  value={bg[3] ?? 1}
                  aria-label="Background opacity"
                  onChange={(e) => update({ backgroundColor: [bg[0], bg[1], bg[2], Math.max(0, Math.min(1, parseFloat(e.target.value) || 0))] })}
                />
              </div>
            </label>

            {uiEl.type !== 'Panel' && (
              <>
                <label className="ed-field">
                  <span className="ed-field-label">Text</span>
                  <input className="ed-input" value={uiEl.text || ''} onChange={(e) => update({ text: e.target.value })} />
                </label>
                <label className="ed-field">
                  <span className="ed-field-label">Text Color</span>
                  <input
                    type="color"
                    value={rgbaToHex([...tc, 1])}
                    onChange={(e) => update({ textColor: hexToRgba(e.target.value, 1).slice(0, 3) })}
                  />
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
                    onChange={(e) => update({ actionTarget: e.target.value })}
                  />
                </label>
              </>
            )}
          </Section>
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
              Tip: Click <strong>Main Camera</strong> to adjust camera position, zoom, or follow mode, or click <strong>Edit</strong> on Player Spawn.
            </p>
          )}
        </div>
      </aside>
    );
  }

  // --- Entity / Prefab Component Inspector ---
  const comps = entity.components || {};
  const scriptList = getEntityScripts(comps);

  const updateEntity = (patch) => onUpdateEntity(selected.index, { ...entity, ...patch });
  const updateComp = (key, patch) =>
    updateEntity({ components: { ...comps, [key]: { ...comps[key], ...patch } } });
  const removeComp = (key) => {
    const next = { ...comps };
    delete next[key];
    updateEntity({ components: next });
  };
  const setScripts = (nextList) => {
    const nextComps = { ...comps };
    delete nextComps.script;
    if (nextList.length > 0) nextComps.scripts = nextList;
    else delete nextComps.scripts;
    updateEntity({ components: nextComps });
  };

  const addComp = (key) => {
    if (!key) return;
    if (key === 'script') {
      setScripts([...scriptList, { path: '', class: '', properties: {} }]);
      return;
    }
    const defaultObj = (assets.objects || [])[0] || '';
    const defaults = {
      sprite: { objectId: defaultObj, frameIndex: 0, layer: entity.category === 'Player' ? 'Player' : 'Foreground' },
      collider: { autoBounds: true, isTrigger: false, localOffset: [0, 0], localSize: [1, 1] },
      rigidbody: { bodyType: 'Dynamic', mass: 1, drag: 1, gravityScale: 1, useGravity: true, elasticity: 0 },
      controller: { type: 'platformer', speed: 5, jump: 18, acceleration: 14, turnSpeed: 3.2, grip: 6, freeze: false },
      animator: { objectId: comps.sprite?.objectId || defaultObj, defaultClip: 'idle', speed: 1.0, loop: true },
    };
    updateEntity({ components: { ...comps, [key]: defaults[key] || {} } });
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

  const singularComponents = ['sprite', 'collider', 'rigidbody', 'controller', 'animator'].filter((k) => !comps[k]);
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

  return (
    <aside className="ed-panel ed-inspector" aria-label="Inspector">
      <div className="ed-panel-header">
        <span className="ed-panel-title">Inspector</span>
        {!editingPrefab && (
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-xs"
            onClick={() => onSaveAsPrefab(selected.index)}
            title="Save this entity as a reusable prefab"
          >
            <BookmarkPlus size={13} />
            <span>Save Prefab</span>
          </button>
        )}
      </div>

      <div className="ed-inspector-scroll">
        <div className="ed-entity-head">
          <label className="ed-field">
            <span className="ed-field-label">Name</span>
            <input
              className="ed-input"
              value={entity.name || ''}
              onChange={(e) => updateEntity({ name: e.target.value })}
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
          <Section title="Transform" icon={Move}>
            <Vec2Field
              label="Position"
              value={comps.transform.position || [0, 0]}
              onChange={(position) => updateComp('transform', { position })}
            />
            <Vec2Field
              label="Size"
              value={comps.transform.size || [1, 1]}
              step={0.25}
              onChange={(size) => updateComp('transform', { size: [Math.max(0.1, size[0]), Math.max(0.1, size[1])] })}
            />
            <NumField
              label="Rotation (rad)"
              value={comps.transform.rotation || 0}
              step={0.1}
              onChange={(rotation) => updateComp('transform', { rotation })}
            />
            {comps.transform.localPosition && (
              <Vec2Field
                label="Local Offset"
                value={comps.transform.localPosition}
                onChange={(localPosition) => updateComp('transform', { localPosition })}
              />
            )}
          </Section>
        )}

        {/* Sprite */}
        {comps.sprite && (
          <Section title="Sprite" icon={ImageIcon} onRemove={() => removeComp('sprite')}>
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
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-xs"
                  disabled={uploadingSprite}
                  onClick={() => spriteFileRef.current?.click()}
                >
                  <Upload size={12} />
                  <span>{uploadingSprite ? 'Uploading...' : 'Upload Image'}</span>
                </button>
              </div>
            </div>

            <NumField
              label="Frame"
              value={comps.sprite.frameIndex || 0}
              step={1}
              min={0}
              max={Math.max(0, (spritePreview?.totalFrames || 1) - 1)}
              onChange={(frameIndex) => updateComp('sprite', { frameIndex: Math.max(0, Math.round(frameIndex)) })}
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
          <Section title="Collider" icon={Box} onRemove={() => removeComp('collider')}>
            <CheckField
              label="Is Trigger"
              checked={comps.collider.isTrigger}
              onChange={(isTrigger) => updateComp('collider', { isTrigger })}
            />
            <CheckField
              label="Match Size"
              checked={comps.collider.autoBounds !== false}
              onChange={(autoBounds) => updateComp('collider', { autoBounds })}
            />
            {comps.collider.autoBounds === false && (
              <>
                <Vec2Field
                  label="Offset"
                  value={comps.collider.localOffset || [0, 0]}
                  onChange={(localOffset) => updateComp('collider', { localOffset })}
                />
                <Vec2Field
                  label="Bounds Size"
                  value={comps.collider.localSize || [1, 1]}
                  step={0.25}
                  onChange={(localSize) => updateComp('collider', { localSize })}
                />
              </>
            )}
          </Section>
        )}

        {/* RigidBody */}
        {comps.rigidbody && (
          <Section title="RigidBody" icon={Gauge} onRemove={() => removeComp('rigidbody')}>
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
                  onChange={(gravityScale) => updateComp('rigidbody', { gravityScale })}
                />
                <NumField
                  label="Mass"
                  value={comps.rigidbody.mass ?? 1}
                  step={0.1}
                  min={0.01}
                  onChange={(mass) => updateComp('rigidbody', { mass })}
                />
                <NumField
                  label="Drag"
                  value={comps.rigidbody.drag ?? 0}
                  step={0.1}
                  min={0}
                  onChange={(drag) => updateComp('rigidbody', { drag })}
                />
                <NumField
                  label="Bounce"
                  value={comps.rigidbody.elasticity ?? 0}
                  step={0.1}
                  min={0}
                  max={1}
                  onChange={(elasticity) => updateComp('rigidbody', { elasticity })}
                />
              </>
            )}
          </Section>
        )}

        {/* Modular Controller (Platformer / Top-Down / Car / Spaceship / None) */}
        {comps.controller && (
          <Section title="Controller" icon={Gamepad2} onRemove={() => removeComp('controller')}>
            <label className="ed-field">
              <span className="ed-field-label">Mode</span>
              <select
                className="ed-select"
                value={ctrlType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const patch = { type: nextType };
                  if (nextType === 'car' && comps.controller.speed === 5) {
                    patch.speed = 10;
                    patch.acceleration = comps.controller.acceleration ?? 18;
                    patch.turnSpeed = comps.controller.turnSpeed ?? 3.4;
                    patch.grip = comps.controller.grip ?? 5.5;
                  } else if (nextType === 'spaceship' && comps.controller.speed === 5) {
                    patch.speed = 12;
                    patch.acceleration = comps.controller.acceleration ?? 14;
                    patch.turnSpeed = comps.controller.turnSpeed ?? 3.8;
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
              <NumField
                label={ctrlType === 'car' || ctrlType === 'spaceship' ? 'Top Speed' : 'Move Speed'}
                value={comps.controller.speed ?? 5}
                step={0.5}
                min={0}
                onChange={(speed) => updateComp('controller', { speed })}
              />
            )}

            {ctrlType === 'platformer' && (
              <>
                <NumField
                  label="Jump Impulse"
                  value={comps.controller.jump ?? 18}
                  step={0.5}
                  min={0}
                  onChange={(jump) => updateComp('controller', { jump })}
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
                <NumField
                  label="Acceleration"
                  value={comps.controller.acceleration ?? 14}
                  step={0.5}
                  min={0}
                  onChange={(acceleration) => updateComp('controller', { acceleration })}
                />
                <NumField
                  label="Turn Speed"
                  value={comps.controller.turnSpeed ?? 3.2}
                  step={0.2}
                  min={0}
                  onChange={(turnSpeed) => updateComp('controller', { turnSpeed })}
                />
              </>
            )}

            {ctrlType === 'car' && (
              <NumField
                label="Tire Grip"
                value={comps.controller.grip ?? 6}
                step={0.5}
                min={0}
                onChange={(grip) => updateComp('controller', { grip })}
              />
            )}

            {isTopDownStyle && comps.rigidbody?.useGravity && (
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                onClick={() => updateComp('rigidbody', { useGravity: false })}
              >
                Disable RigidBody gravity for {ctrlType}
              </button>
            )}

            <p className="ed-help-text">
              {ctrlType === 'car'
                ? 'W/S throttle & brake, A/D steer. Lower Tire Grip for drifting. Scripts can tweak speed, acceleration, and grip live (e.g. nitro or mud).'
                : ctrlType === 'spaceship'
                  ? 'W/S thrust & brake, A/D rotate. Adjust RigidBody Drag for space inertia vs damped flight.'
                  : ctrlType === 'none'
                    ? 'Client prediction is off. Drive movement in Python via entity.get_rigidbody().velocity.'
                    : 'Client-predicted for zero-lag multiplayer controls. Scripts can modify controller settings at runtime.'}
            </p>
          </Section>
        )}

        {/* Animator */}
        {comps.animator && (
          <Section title="Animator" icon={Film} onRemove={() => removeComp('animator')}>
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
                  onChange={(e) => updateComp('animator', { defaultClip: e.target.value })}
                />
              )}
            </label>
            <NumField
              label="Speed"
              value={comps.animator.speed ?? 1}
              step={0.1}
              min={0}
              onChange={(speed) => updateComp('animator', { speed })}
            />
            <CheckField
              label="Loop"
              checked={comps.animator.loop !== false}
              onChange={(loop) => updateComp('animator', { loop })}
            />
          </Section>
        )}

        {/* Composable Python Scripts (supports 1 or many!) */}
        {scriptList.map((sc, i) => (
          <ScriptCard
            key={`script_${i}_${sc.path || 'empty'}`}
            projectId={projectId}
            script={sc}
            index={i}
            assets={assets}
            scenes={scenes}
            sceneEntities={sceneData.entities}
            spriteCache={spriteCache}
            onChange={(updated) => {
              const next = scriptList.map((item, idx) => (idx === i ? updated : item));
              setScripts(next);
            }}
            onRemove={() => {
              const next = scriptList.filter((_, idx) => idx !== i);
              setScripts(next);
            }}
            onOpenScript={onOpenScript}
            onCreateScript={onCreateScript}
            onEditPrefab={onOpenPrefab}
          />
        ))}

        {/* Add Component / Add Another Script */}
        <div className="ed-add-comp-wrap">
          <select
            className="ed-select"
            value=""
            aria-label="Add component"
            onChange={(e) => { addComp(e.target.value); e.target.value = ''; }}
          >
            <option value="" disabled>+ Add Component...</option>
            <option value="script">Script (Python)</option>
            {singularComponents.map((k) => (
              <option key={k} value={k}>
                {k === 'rigidbody' ? 'RigidBody' : k.charAt(0).toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>
    </aside>
  );
}
