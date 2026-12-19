import { useState, useEffect } from 'react';
import { X, Settings, RefreshCw, Pencil, Check, AlertCircle, Plus, Trash2, Download } from 'lucide-react';

const BUILTIN_CATEGORIES = ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'];
const DEFAULT_PHYSICS_LAYERS = ['Default', 'Ground', 'Player', 'Enemy', 'Projectile', 'Trigger', 'FX', 'Water'];

export default function SettingsModal({
  open,
  onClose,
  settings,
  prefabs,
  scenes,
  joinAddress,
  onSaveSettings,
  onRegenerateJoinCode,
  onDownloadBackup,
  onEditPrefab,
}) {
  const [defaultPlayerPrefab, setDefaultPlayerPrefab] = useState(settings.defaultPlayerPrefab || 'player');
  const [initialScene, setInitialScene] = useState(settings.initialScene || 'main');
  const [categories, setCategories] = useState(settings.categories || BUILTIN_CATEGORIES);
  const [physicsLayers, setPhysicsLayers] = useState(settings.physicsLayers || DEFAULT_PHYSICS_LAYERS);
  const [preventPlayerPushing, setPreventPlayerPushing] = useState(settings.preventPlayerPushing !== false);
  const [playersTransparent, setPlayersTransparent] = useState(!!settings.playersTransparent);
  const [keybinds, setKeybinds] = useState(Array.isArray(settings.keybinds) ? settings.keybinds : []);
  const [newKey, setNewKey] = useState('');
  const [newAction, setNewAction] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newLayer, setNewLayer] = useState('');
  const [saving, setSaving] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (open) {
      setDefaultPlayerPrefab(settings.defaultPlayerPrefab || 'player');
      setInitialScene(settings.initialScene || 'main');
      setCategories(settings.categories || BUILTIN_CATEGORIES);
      setPhysicsLayers(settings.physicsLayers || DEFAULT_PHYSICS_LAYERS);
      setPreventPlayerPushing(settings.preventPlayerPushing !== false);
      setPlayersTransparent(!!settings.playersTransparent);
      setKeybinds(Array.isArray(settings.keybinds) ? settings.keybinds : []);
      setNewKey('');
      setNewAction('');
      setNewCategory('');
      setNewLayer('');
      setFeedback(null);
    }
  }, [open, settings]);

  if (!open) return null;

  const handleAddCat = () => {
    const clean = newCategory.trim();
    if (!clean || !/^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(clean) || clean === 'UI') {
      setFeedback({ kind: 'error', text: 'Category names must start with a letter and use letters, numbers, spaces, _ or -.' });
      return;
    }
    if (categories.includes(clean)) {
      setNewCategory('');
      return;
    }
    setCategories([...categories, clean]);
    setNewCategory('');
    setFeedback(null);
  };

  const handleRemoveCat = (name) => {
    if (BUILTIN_CATEGORIES.includes(name)) return;
    setCategories(categories.filter((c) => c !== name));
  };

  const handleAddLayer = () => {
    const clean = newLayer.trim();
    if (physicsLayers.length >= 16) {
      setFeedback({ kind: 'error', text: 'Up to 16 physics layers are supported.' });
      return;
    }
    if (!clean || !/^[A-Za-z][A-Za-z0-9 _-]{0,31}$/.test(clean)) {
      setFeedback({ kind: 'error', text: 'Layer names must start with a letter (max 32 characters).' });
      return;
    }
    if (physicsLayers.includes(clean)) {
      setNewLayer('');
      return;
    }
    setPhysicsLayers([...physicsLayers, clean]);
    setNewLayer('');
    setFeedback(null);
  };

  const handleRemoveLayer = (name) => {
    if (name === 'Default' || physicsLayers.length <= 1) return;
    setPhysicsLayers(physicsLayers.filter((l) => l !== name));
  };

  const handleAddKeybind = () => {
    const key = newKey.trim().slice(0, 24);
    const action = newAction.trim().slice(0, 64);
    if (!key || !action) {
      setFeedback({ kind: 'error', text: 'Enter both a key (e.g. Shift) and an action (e.g. Nitro Boost).' });
      return;
    }
    if (keybinds.length >= 32) {
      setFeedback({ kind: 'error', text: 'Up to 32 custom keybinds are supported.' });
      return;
    }
    setKeybinds([...keybinds, { key, action }]);
    setNewKey('');
    setNewAction('');
    setFeedback(null);
  };

  const handleRemoveKeybind = (idx) => {
    setKeybinds(keybinds.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveSettings({
        defaultPlayerPrefab,
        initialScene,
        categories,
        physicsLayers,
        preventPlayerPushing,
        playersTransparent,
        keybinds,
      });
      setFeedback({ kind: 'ok', text: 'Settings saved and synced to server.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleRegen = async () => {
    setRegenerating(true);
    setFeedback(null);
    try {
      await onRegenerateJoinCode();
      setFeedback({ kind: 'ok', text: 'Join code regenerated. Old code is no longer valid for new players.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setRegenerating(false);
    }
  };

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div className="ed-modal" role="dialog" aria-modal="true" aria-labelledby="ed-settings-title" onClick={(e) => e.stopPropagation()}>
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            <Settings size={16} className="ed-accent-icon" />
            <h2 id="ed-settings-title">Project Settings</h2>
          </div>
          <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="ed-modal-body ed-modal-scroll">
          <div className="ed-modal-section">
            <h3>Player Spawning</h3>
            <label className="ed-field">
              <span className="ed-field-label">Default Player Prefab</span>
              <div className="ed-inline-field">
                <select
                  className="ed-select"
                  value={defaultPlayerPrefab}
                  onChange={(e) => setDefaultPlayerPrefab(e.target.value)}
                >
                  <option value="">(Engine fallback)</option>
                  {prefabs.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                {defaultPlayerPrefab && prefabs.includes(defaultPlayerPrefab) && (
                  <button
                    type="button"
                    className="ed-btn ed-btn-secondary ed-btn-xs"
                    onClick={() => { onClose(); onEditPrefab(defaultPlayerPrefab); }}
                  >
                    <Pencil size={12} />
                    <span>Edit</span>
                  </button>
                )}
              </div>
            </label>
            <p className="ed-help-text">
              Spawned automatically whenever a player connects to your game server (unless overridden per scene).
            </p>
          </div>

          <div className="ed-modal-section">
            <h3>Startup Scene</h3>
            <label className="ed-field">
              <span className="ed-field-label">Initial Scene</span>
              <select
                className="ed-select"
                value={initialScene}
                onChange={(e) => setInitialScene(e.target.value)}
              >
                {scenes.map((s) => (
                  <option key={s} value={s}>{s}.scene</option>
                ))}
              </select>
            </label>
          </div>

          <div className="ed-modal-section">
            <h3>Multiplayer Physics</h3>
            <label className="ed-field ed-field-check">
              <span className="ed-field-label">Prevent Player Pushing</span>
              <input
                type="checkbox"
                checked={preventPlayerPushing}
                onChange={(e) => setPreventPlayerPushing(e.target.checked)}
              />
            </label>
            <label className="ed-field ed-field-check">
              <span className="ed-field-label">Transparent Players</span>
              <input
                type="checkbox"
                checked={playersTransparent}
                onChange={(e) => setPlayersTransparent(e.target.checked)}
              />
            </label>
            <p className="ed-help-text">
              Turn on Transparent Players for ghost-style co-op/racing, or turn off Prevent Pushing for bumper-car physics.
            </p>
          </div>

          <div className="ed-modal-section">
            <h3>Entity Categories</h3>
            <div className="ed-cat-chips">
              {categories.map((cat) => {
                const isBuiltIn = BUILTIN_CATEGORIES.includes(cat);
                return (
                  <span key={cat} className="ed-cat-tag">
                    <span>{cat}</span>
                    {!isBuiltIn && (
                      <button
                        type="button"
                        className="ed-cat-tag-del"
                        onClick={() => handleRemoveCat(cat)}
                        aria-label={`Remove category ${cat}`}
                      >
                        <Trash2 size={10} />
                      </button>
                    )}
                  </span>
                );
              })}
            </div>
            <div className="ed-inline-field">
              <input
                className="ed-input"
                placeholder="Add category (e.g. Wall, Hazard, Ice)"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddCat(); } }}
              />
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={handleAddCat}>
                <Plus size={12} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="ed-modal-section">
            <h3>Physics Collision Layers ({physicsLayers.length}/16)</h3>
            <div className="ed-cat-chips">
              {physicsLayers.map((layer, idx) => (
                <span key={layer} className="ed-cat-tag">
                  <span className="ed-mono" style={{ opacity: 0.55 }}>{idx}:</span>
                  <span>{layer}</span>
                  {layer !== 'Default' && (
                    <button
                      type="button"
                      className="ed-cat-tag-del"
                      onClick={() => handleRemoveLayer(layer)}
                      aria-label={`Remove physics layer ${layer}`}
                    >
                      <Trash2 size={10} />
                    </button>
                  )}
                </span>
              ))}
            </div>
            <div className="ed-inline-field">
              <input
                className="ed-input"
                placeholder="Add physics layer (e.g. OneWay, Water)"
                value={newLayer}
                onChange={(e) => setNewLayer(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddLayer(); } }}
              />
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={handleAddLayer}>
                <Plus size={12} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="ed-modal-section">
            <h3>Game Keybinds ({keybinds.length}/32)</h3>
            <p className="ed-help-text">
              Shown to players and testers in the client Pause Menu (ESC → Keybinds) alongside default engine controls.
            </p>
            {keybinds.length > 0 && (
              <div className="ed-keybind-list">
                {keybinds.map((kb, idx) => (
                  <div key={`${kb.key}_${kb.action}_${idx}`} className="ed-keybind-row">
                    <kbd className="ed-kbd ed-keybind-key">{kb.key}</kbd>
                    <span className="ed-keybind-action">{kb.action}</span>
                    <button
                      type="button"
                      className="ed-cat-tag-del"
                      onClick={() => handleRemoveKeybind(idx)}
                      aria-label={`Remove keybind ${kb.key}`}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="ed-inline-field">
              <input
                className="ed-input"
                style={{ maxWidth: 130 }}
                placeholder="Key (e.g. Shift)"
                value={newKey}
                onChange={(e) => setNewKey(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddKeybind(); } }}
              />
              <input
                className="ed-input"
                placeholder="Action (e.g. Nitro Boost, Shoot)"
                value={newAction}
                onChange={(e) => setNewAction(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddKeybind(); } }}
              />
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={handleAddKeybind}>
                <Plus size={12} />
                <span>Add</span>
              </button>
            </div>
          </div>

          <div className="ed-modal-section">
            <h3>Server Access</h3>
            <div className="ed-field">
              <span className="ed-field-label">Join Address</span>
              <div className="ed-inline-field">
                <code className="ed-code-box">{joinAddress || 'Server not running'}</code>
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-xs"
                  disabled={regenerating}
                  onClick={handleRegen}
                >
                  <RefreshCw size={12} />
                  <span>{regenerating ? 'Rotating...' : 'New Code'}</span>
                </button>
              </div>
            </div>
            {onDownloadBackup && (
              <div className="ed-field">
                <span className="ed-field-label">Project Backup</span>
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-xs"
                  onClick={onDownloadBackup}
                >
                  <Download size={12} />
                  <span>Download .spack Archive</span>
                </button>
              </div>
            )}
          </div>

          {feedback && (
            <div className={`ed-banner ${feedback.kind === 'error' ? 'is-error' : 'is-ok'}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
              {feedback.kind === 'error' ? <AlertCircle size={14} /> : <Check size={14} />}
              <span>{feedback.text}</span>
            </div>
          )}

          <div className="ed-modal-footer">
            <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onClose}>Close</button>
            <button type="submit" className="ed-btn ed-btn-primary ed-btn-sm" disabled={saving}>
              {saving ? 'Saving...' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
