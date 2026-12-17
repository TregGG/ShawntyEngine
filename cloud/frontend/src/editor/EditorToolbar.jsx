import { useState, useRef, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Save,
  Undo2,
  Redo2,
  Plus,
  Trash2,
  Settings,
  Magnet,
  Layers,
  Monitor,
  Code2,
  Copy,
  Check,
  HelpCircle,
  Box,
  User,
  Square,
  Zap,
  LayoutPanelTop,
  ChevronDown,
  Wifi,
  WifiOff,
  FilePlus2,
  X,
} from 'lucide-react';

export default function EditorToolbar({
  projectName,
  scenes,
  currentScene,
  onSceneChange,
  onCreateScene,
  onDeleteScene,
  editingPrefab,
  onClosePrefab,
  dirty,
  saveStatus,
  onSave,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  snapEnabled,
  onToggleSnap,
  uiMode,
  onToggleUiMode,
  onQuickAdd,
  onOpenSettings,
  onOpenPlayerPrefab,
  onToggleScriptEditor,
  scriptEditorOpen,
  onOpenShortcuts,
  connected,
  joinAddress,
}) {
  const [showNewScene, setShowNewScene] = useState(false);
  const [newSceneName, setNewSceneName] = useState('');
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const addMenuRef = useRef(null);

  useEffect(() => {
    if (!addMenuOpen) return;
    const onDown = (e) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target)) {
        setAddMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [addMenuOpen]);

  const handleCreateScene = (e) => {
    e.preventDefault();
    const cleaned = newSceneName.trim();
    if (!cleaned) return;
    onCreateScene(cleaned);
    setNewSceneName('');
    setShowNewScene(false);
  };

  const handleCopyJoin = () => {
    if (!joinAddress) return;
    navigator.clipboard?.writeText(joinAddress);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <header className="ed-toolbar" role="banner">
      {/* Left: Navigation, Project & Scene */}
      <div className="ed-toolbar-group">
        <Link to="/dashboard" className="ed-btn ed-btn-ghost ed-btn-sm" title="Back to Dashboard">
          <ArrowLeft size={15} />
          <span>Projects</span>
        </Link>

        <div className="ed-divider" />

        <span className="ed-project-title" title={projectName}>
          {projectName || 'Untitled Project'}
        </span>

        {editingPrefab ? (
          <div className="ed-prefab-pill">
            <Box size={14} />
            <span>Prefab: <strong>{editingPrefab}</strong></span>
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-xs"
              onClick={onClosePrefab}
              title="Return to scene editing"
            >
              Back to Scene
            </button>
          </div>
        ) : (
          <div className="ed-scene-picker">
            <label htmlFor="ed-scene-select" className="sr-only">Active scene</label>
            <select
              id="ed-scene-select"
              className="ed-select ed-select-sm"
              value={currentScene}
              onChange={(e) => onSceneChange(e.target.value)}
            >
              {scenes.map((s) => (
                <option key={s} value={s}>{s}.scene</option>
              ))}
            </select>

            {showNewScene ? (
              <form onSubmit={handleCreateScene} className="ed-inline-form">
                <input
                  type="text"
                  className="ed-input ed-input-sm"
                  placeholder="level_2"
                  value={newSceneName}
                  onChange={(e) => setNewSceneName(e.target.value)}
                  autoFocus
                  aria-label="New scene name"
                />
                <button type="submit" className="ed-btn ed-btn-primary ed-btn-xs">Add</button>
                <button
                  type="button"
                  className="ed-btn ed-btn-ghost ed-btn-icon"
                  onClick={() => { setShowNewScene(false); setNewSceneName(''); }}
                  aria-label="Cancel new scene"
                >
                  <X size={14} />
                </button>
              </form>
            ) : (
              <>
                <button
                  type="button"
                  className="ed-btn ed-btn-ghost ed-btn-icon"
                  onClick={() => setShowNewScene(true)}
                  title="Create new scene"
                  aria-label="Create new scene"
                >
                  <FilePlus2 size={15} />
                </button>
                {currentScene !== 'main' && (
                  <button
                    type="button"
                    className="ed-btn ed-btn-ghost ed-btn-icon ed-btn-danger-hover"
                    onClick={() => onDeleteScene(currentScene)}
                    title={`Delete ${currentScene}.scene`}
                    aria-label={`Delete ${currentScene} scene`}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Center: Authoring tools */}
      <div className="ed-toolbar-group">
        <div className="ed-btn-segmented">
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
            aria-keyshortcuts="Control+Z"
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            onClick={onRedo}
            disabled={!canRedo}
            title="Redo (Ctrl+Y)"
            aria-label="Redo"
            aria-keyshortcuts="Control+Y"
          >
            <Redo2 size={15} />
          </button>
        </div>

        <button
          type="button"
          className={`ed-btn ed-btn-sm ${snapEnabled ? 'ed-btn-active' : 'ed-btn-ghost'}`}
          onClick={onToggleSnap}
          title="Toggle grid snapping (0.5 units)"
          aria-pressed={snapEnabled}
        >
          <Magnet size={14} />
          <span>Snap</span>
        </button>

        {!editingPrefab && (
          <div className="ed-btn-segmented" role="group" aria-label="Canvas mode">
            <button
              type="button"
              className={`ed-btn ed-btn-sm ${!uiMode ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => uiMode && onToggleUiMode()}
              title="Edit world entities"
            >
              <Layers size={14} />
              <span>World</span>
            </button>
            <button
              type="button"
              className={`ed-btn ed-btn-sm ${uiMode ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => !uiMode && onToggleUiMode()}
              title="Edit HUD / Menu UI overlay (1280x720)"
            >
              <Monitor size={14} />
              <span>UI</span>
            </button>
          </div>
        )}

        <div className="ed-dropdown" ref={addMenuRef}>
          <button
            type="button"
            className="ed-btn ed-btn-secondary ed-btn-sm"
            onClick={() => setAddMenuOpen((v) => !v)}
            aria-expanded={addMenuOpen}
            aria-haspopup="menu"
          >
            <Plus size={14} />
            <span>Add</span>
            <ChevronDown size={13} />
          </button>
          {addMenuOpen && (
            <div className="ed-menu" role="menu">
              {!uiMode ? (
                <>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('entity'); setAddMenuOpen(false); }}>
                    <Box size={14} />
                    <span>Empty Entity</span>
                  </button>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('platform'); setAddMenuOpen(false); }}>
                    <Square size={14} />
                    <span>Solid Platform</span>
                  </button>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('dynamic'); setAddMenuOpen(false); }}>
                    <Box size={14} />
                    <span>Physics Box</span>
                  </button>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('trigger'); setAddMenuOpen(false); }}>
                    <Zap size={14} />
                    <span>Trigger Zone</span>
                  </button>
                  <div className="ed-menu-sep" />
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onOpenPlayerPrefab(); setAddMenuOpen(false); }}>
                    <User size={14} />
                    <span>Edit Player Prefab</span>
                  </button>
                </>
              ) : (
                <>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('ui_panel'); setAddMenuOpen(false); }}>
                    <LayoutPanelTop size={14} />
                    <span>UI Panel</span>
                  </button>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('ui_text'); setAddMenuOpen(false); }}>
                    <LayoutPanelTop size={14} />
                    <span>UI Text</span>
                  </button>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('ui_button'); setAddMenuOpen(false); }}>
                    <LayoutPanelTop size={14} />
                    <span>UI Button</span>
                  </button>
                  <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onQuickAdd('ui_input'); setAddMenuOpen(false); }}>
                    <LayoutPanelTop size={14} />
                    <span>UI Input Field</span>
                  </button>
                </>
              )}
            </div>
          )}
        </div>

        <button
          type="button"
          className={`ed-btn ed-btn-sm ${scriptEditorOpen ? 'ed-btn-active' : 'ed-btn-ghost'}`}
          onClick={onToggleScriptEditor}
          title="Open Python Script Editor"
        >
          <Code2 size={14} />
          <span>Scripts</span>
        </button>

        <button
          type="button"
          className="ed-btn ed-btn-ghost ed-btn-icon"
          onClick={onOpenSettings}
          title="Project Settings"
          aria-label="Project Settings"
        >
          <Settings size={15} />
        </button>
      </div>

      {/* Right: Save, Play/Join address, Status, Help */}
      <div className="ed-toolbar-group">
        {joinAddress && (
          <button
            type="button"
            className="ed-join-chip"
            onClick={handleCopyJoin}
            title="Click to copy join address for the game client"
          >
            {copied ? <Check size={13} className="ed-text-success" /> : <Copy size={13} />}
            <span className="ed-mono">{copied ? 'Copied!' : joinAddress}</span>
          </button>
        )}

        <button
          type="button"
          className={`ed-btn ed-btn-sm ${saveStatus === 'error' ? 'ed-btn-danger' : 'ed-btn-primary'}`}
          onClick={onSave}
          disabled={saveStatus === 'saving'}
          title="Save & hot-reload game server (Ctrl+S)"
          aria-keyshortcuts="Control+S"
        >
          <Save size={14} />
          <span>
            {saveStatus === 'saving'
              ? 'Saving...'
              : saveStatus === 'saved'
                ? 'Saved'
                : saveStatus === 'error'
                  ? 'Save Failed'
                  : dirty
                    ? 'Save *'
                    : 'Save'}
          </span>
        </button>

        <span
          className={`ed-conn-pill ${connected ? 'is-live' : 'is-off'}`}
          title={connected ? 'Connected to cloud sync & game server' : 'Disconnected from server'}
        >
          {connected ? <Wifi size={13} /> : <WifiOff size={13} />}
          <span>{connected ? 'Live' : 'Offline'}</span>
        </span>

        <button
          type="button"
          className="ed-btn ed-btn-ghost ed-btn-icon"
          onClick={onOpenShortcuts}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
        >
          <HelpCircle size={15} />
        </button>
      </div>
    </header>
  );
}
