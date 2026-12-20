import { useState, useEffect } from 'react';
import {
  X,
  Settings,
  Sliders,
  Layers,
  Keyboard,
  UserPlus,
  Package,
  RefreshCw,
  Pencil,
  Check,
  AlertCircle,
  Plus,
  Trash2,
  Copy,
  Terminal,
  Download,
  Bot,
} from 'lucide-react';
import { SharePanel } from './ShareModal';
import { PackagePanel } from './PackageModal';
import { McpPanel } from './McpModal';

const BUILTIN_CATEGORIES = ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'];
const DEFAULT_PHYSICS_LAYERS = ['Default', 'Ground', 'Player', 'Enemy', 'Projectile', 'Trigger', 'FX', 'Water'];

export default function SettingsModal({
  open,
  initialTab = 'general',
  initialPackageTab = 'export',
  onClose,
  projectId,
  projectName,
  role = 'owner',
  settings,
  prefabs = [],
  scenes = [],
  assets = {},
  joinAddress,
  onSaveSettings,
  onRegenerateJoinCode,
  onDownloadBackup,
  onEditPrefab,
  onPackageImported,
}) {
  const isViewer = role === 'viewer';
  const [activeTab, setActiveTab] = useState(initialTab || 'general');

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
  const [copiedJoin, setCopiedJoin] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    if (open) {
      const target = initialTab || 'general';
      setActiveTab(isViewer && target === 'packages' ? 'general' : target);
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
      setCopiedJoin(false);
      setCopiedCli(false);
      setFeedback(null);
    }
  }, [open, initialTab, isViewer, settings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const tabs = [
    { id: 'general', label: 'General', icon: Sliders },
    { id: 'physics', label: 'Physics & Layers', icon: Layers },
    { id: 'keybinds', label: 'Keybinds', icon: Keyboard, count: keybinds.length || null },
    { id: 'share', label: 'Share & Join', icon: UserPlus },
    ...(!isViewer ? [{ id: 'packages', label: 'Packages (.spack)', icon: Package }] : []),
    { id: 'mcp', label: 'AI Agents (MCP)', icon: Bot },
  ];

  const isFormTab = activeTab === 'general' || activeTab === 'physics' || activeTab === 'keybinds';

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
    if (isViewer) return;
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
      setFeedback({ kind: 'ok', text: 'Join code rotated. The old code no longer accepts new players.' });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setRegenerating(false);
    }
  };

  const handleCopyJoin = () => {
    if (!joinAddress) return;
    navigator.clipboard?.writeText(joinAddress).catch(() => {});
    setCopiedJoin(true);
    setTimeout(() => setCopiedJoin(false), 1800);
  };

  const handleCopyCli = () => {
    if (!joinAddress) return;
    navigator.clipboard?.writeText(`./bin/framework --connect ${joinAddress}`).catch(() => {});
    setCopiedCli(true);
    setTimeout(() => setCopiedCli(false), 1800);
  };

  return (
    <div className="ed-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="ed-modal ed-settings-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ed-settings-title"
      >
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            <Settings size={16} className="ed-accent-icon" />
            <h2 id="ed-settings-title">Project Settings</h2>
            {projectName && <span className="ed-settings-proj-badge">{projectName}</span>}
          </div>
          <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close settings">
            <X size={16} />
          </button>
        </div>

        <div className="ed-settings-shell">
          {/* Left Tab Rail */}
          <nav className="ed-settings-nav" role="tablist" aria-label="Project settings sections" aria-orientation="vertical">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={`ed-settings-nav-item ${selected ? 'is-active' : ''}`}
                  onClick={() => { setActiveTab(tab.id); setFeedback(null); }}
                >
                  <Icon size={15} />
                  <span className="ed-settings-nav-label">{tab.label}</span>
                  {tab.count != null && <span className="ed-settings-nav-count">{tab.count}</span>}
                </button>
              );
            })}
          </nav>

          {/* Right Active Content Pane */}
          <div className="ed-settings-content">
            {isFormTab ? (
              <form onSubmit={handleSubmit} className="ed-settings-form">
                <div className="ed-settings-pane">
                  {activeTab === 'general' && (
                    <>
                      <div className="ed-modal-section">
                        <h3>Player Spawning</h3>
                        <label className="ed-field ed-settings-field">
                          <span className="ed-field-label">Default Player Prefab</span>
                          <div className="ed-inline-field">
                            <select
                              className="ed-select"
                              value={defaultPlayerPrefab}
                              disabled={isViewer}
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
                        <label className="ed-field ed-settings-field">
                          <span className="ed-field-label">Initial Scene</span>
                          <select
                            className="ed-select"
                            value={initialScene}
                            disabled={isViewer}
                            onChange={(e) => setInitialScene(e.target.value)}
                          >
                            {scenes.map((s) => (
                              <option key={s} value={s}>{s}.scene</option>
                            ))}
                          </select>
                        </label>
                      </div>

                      <div className="ed-modal-section">
                        <h3>Entity Categories</h3>
                        <div className="ed-cat-chips">
                          {categories.map((cat) => {
                            const isBuiltIn = BUILTIN_CATEGORIES.includes(cat);
                            return (
                              <span key={cat} className="ed-cat-tag">
                                <span>{cat}</span>
                                {!isBuiltIn && !isViewer && (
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
                        {!isViewer && (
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
                        )}
                      </div>
                    </>
                  )}

                  {activeTab === 'physics' && (
                    <>
                      <div className="ed-modal-section">
                        <h3>Multiplayer Physics</h3>
                        <label className="ed-field ed-field-check">
                          <span className="ed-field-label">Prevent Player Pushing</span>
                          <input
                            type="checkbox"
                            disabled={isViewer}
                            checked={preventPlayerPushing}
                            onChange={(e) => setPreventPlayerPushing(e.target.checked)}
                          />
                        </label>
                        <label className="ed-field ed-field-check">
                          <span className="ed-field-label">Transparent Players</span>
                          <input
                            type="checkbox"
                            disabled={isViewer}
                            checked={playersTransparent}
                            onChange={(e) => setPlayersTransparent(e.target.checked)}
                          />
                        </label>
                        <p className="ed-help-text">
                          Turn on Transparent Players for ghost-style co-op/racing, or turn off Prevent Pushing for bumper-car physics.
                        </p>
                      </div>

                      <div className="ed-modal-section">
                        <h3>Physics Collision Layers ({physicsLayers.length}/16)</h3>
                        <p className="ed-help-text">
                          Assign layers on any entity&apos;s Collider or Raycast component to control what collides with what.
                        </p>
                        <div className="ed-cat-chips">
                          {physicsLayers.map((layer, idx) => (
                            <span key={layer} className="ed-cat-tag">
                              <span className="ed-mono" style={{ opacity: 0.55 }}>{idx}:</span>
                              <span>{layer}</span>
                              {layer !== 'Default' && !isViewer && (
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
                        {!isViewer && (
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
                        )}
                      </div>
                    </>
                  )}

                  {activeTab === 'keybinds' && (
                    <div className="ed-modal-section">
                      <h3>Game Keybinds ({keybinds.length}/32)</h3>
                      <p className="ed-help-text">
                        Shown to players and testers in the client Pause Menu (ESC → Keybinds) alongside default engine controls.
                      </p>
                      {keybinds.length === 0 ? (
                        <div className="ed-settings-empty">
                          No custom game controls added yet. Add controls below so testers see them in the client Pause Menu.
                        </div>
                      ) : (
                        <div className="ed-keybind-list">
                          {keybinds.map((kb, idx) => (
                            <div key={`${kb.key}_${kb.action}_${idx}`} className="ed-keybind-row">
                              <kbd className="ed-kbd ed-keybind-key">{kb.key}</kbd>
                              <span className="ed-keybind-action">{kb.action}</span>
                              {!isViewer && (
                                <button
                                  type="button"
                                  className="ed-cat-tag-del"
                                  onClick={() => handleRemoveKeybind(idx)}
                                  aria-label={`Remove keybind ${kb.key}`}
                                >
                                  <Trash2 size={11} />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {!isViewer && (
                        <div className="ed-inline-field">
                          <input
                            className="ed-input"
                            style={{ maxWidth: 150 }}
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
                      )}
                    </div>
                  )}

                  {feedback && (
                    <div className={`ed-banner ${feedback.kind === 'error' ? 'is-error' : 'is-ok'}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
                      {feedback.kind === 'error' ? <AlertCircle size={14} /> : <Check size={14} />}
                      <span>{feedback.text}</span>
                    </div>
                  )}
                </div>

                <div className="ed-settings-footer">
                  <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onClose}>
                    Close
                  </button>
                  {!isViewer && (
                    <button type="submit" className="ed-btn ed-btn-primary ed-btn-sm" disabled={saving}>
                      {saving ? 'Saving...' : 'Save Settings'}
                    </button>
                  )}
                </div>
              </form>
            ) : activeTab === 'share' ? (
              <div className="ed-settings-form">
                <div className="ed-settings-pane">
                  <div className="ed-modal-section">
                    <h3>Game Room Join Link</h3>
                    <div className="ed-join-card">
                      <code className="ed-code-box">{joinAddress || 'Server not running — start the server to get a join link'}</code>
                      <div className="ed-join-actions">
                        <button
                          type="button"
                          className="ed-btn ed-btn-primary ed-btn-xs"
                          disabled={!joinAddress}
                          onClick={handleCopyJoin}
                        >
                          {copiedJoin ? <Check size={12} /> : <Copy size={12} />}
                          <span>{copiedJoin ? 'Copied Link' : 'Copy Join Link'}</span>
                        </button>
                        <button
                          type="button"
                          className="ed-btn ed-btn-secondary ed-btn-xs"
                          disabled={!joinAddress}
                          onClick={handleCopyCli}
                        >
                          {copiedCli ? <Check size={12} className="ed-text-success" /> : <Terminal size={12} />}
                          <span>{copiedCli ? 'Copied CLI' : 'Copy CLI'}</span>
                        </button>
                        {!isViewer && (
                          <button
                            type="button"
                            className="ed-btn ed-btn-ghost ed-btn-xs"
                            disabled={regenerating}
                            onClick={handleRegen}
                            title="Rotate join code — invalidates the old code for new players"
                          >
                            <RefreshCw size={12} className={regenerating ? 'se-spin' : ''} />
                            <span>{regenerating ? 'Rotating...' : 'New Code'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {feedback && (
                    <div className={`ed-banner ${feedback.kind === 'error' ? 'is-error' : 'is-ok'}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
                      {feedback.kind === 'error' ? <AlertCircle size={14} /> : <Check size={14} />}
                      <span>{feedback.text}</span>
                    </div>
                  )}

                  <div className="ed-settings-divider" />

                  <SharePanel projectId={projectId} active={open && activeTab === 'share'} />
                </div>

                <div className="ed-settings-footer">
                  <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onClose}>
                    Close
                  </button>
                </div>
              </div>
            ) : activeTab === 'mcp' ? (
              <div className="ed-settings-form">
                <div className="ed-settings-body">
                  <McpPanel active={open && activeTab === 'mcp'} />
                </div>
                <div className="ed-settings-footer">
                  <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onClose}>
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <div className="ed-settings-form ed-settings-pkg-wrap">
                {onDownloadBackup && (
                  <div className="ed-settings-backup-bar">
                    <span>Need a quick full backup of the entire project?</span>
                    <button
                      type="button"
                      className="ed-btn ed-btn-secondary ed-btn-xs"
                      onClick={onDownloadBackup}
                    >
                      <Download size={12} />
                      <span>Download Full Backup</span>
                    </button>
                  </div>
                )}
                <PackagePanel
                  embedded
                  active={open && activeTab === 'packages'}
                  initialTab={initialPackageTab}
                  projectId={projectId}
                  projectName={projectName}
                  scenes={scenes}
                  assets={assets}
                  onImported={onPackageImported}
                  onClose={onClose}
                />
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
