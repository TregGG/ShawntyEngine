import { useState, useRef, useEffect } from 'react';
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
  Hand,
  Move,
  RotateCw,
  Maximize2,
  Paintbrush,
  Eye,
  Play,
  Square as StopIcon,
  RotateCcw,
  Radio,
  Users,
  UserPlus,
  UserX,
  Ban,
  ShieldOff,
  RefreshCw,
  Search,
  Terminal,
  BookOpen,
  Download,
  Package,
} from 'lucide-react';

const RELEASES_URL = 'https://github.com/TregGG/ShawntyEngine/releases';

const GRID_STEPS = [0.1, 0.25, 0.5, 1, 2];
const GIZMO_ITEMS = [
  ['grid', 'Grid'],
  ['colliders', 'Colliders & Raycasts'],
  ['camera', 'Camera Bounds'],
  ['names', 'Entity Names'],
  ['spawn', 'Player Spawn'],
  ['animate', 'Preview Animations'],
];

export default function EditorToolbar({
  projectName,
  onNavigateBack,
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
  tool,
  onToolChange,
  snapEnabled,
  onToggleSnap,
  gridStep,
  onGridStepChange,
  gizmos,
  onToggleGizmo,
  brushAsset,
  onBrushAssetChange,
  assets,
  uiMode,
  onToggleUiMode,
  onQuickAdd,
  onOpenSettings,
  onOpenPlayerPrefab,
  onToggleScriptEditor,
  scriptEditorOpen,
  onOpenShortcuts,
  onOpenPalette,
  onOpenDocs,
  docsOpen,
  connected,
  joinAddress,
  serverStatus,
  serverBusy,
  onServerAction,
  liveWatch,
  onToggleLiveWatch,
  connectedClients = [],
  bannedClients = [],
  playersBusy = false,
  onRefreshClients,
  onKickClient,
  onBanClient,
  onUnbanClient,
  role = 'owner',
  collabPeers = [],
  selfSocketId = null,
  onOpenShare,
  onOpenPackages,
}) {
  const isViewer = role === 'viewer';
  const remotePeers = collabPeers.filter((p) => p.socketId !== selfSocketId);
  const [showNewScene, setShowNewScene] = useState(false);
  const [newSceneName, setNewSceneName] = useState('');
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [gizmoMenuOpen, setGizmoMenuOpen] = useState(false);
  const [serverMenuOpen, setServerMenuOpen] = useState(false);
  const [playersMenuOpen, setPlayersMenuOpen] = useState(false);
  const [playersTab, setPlayersTab] = useState('online');
  const [confirmBanPeerId, setConfirmBanPeerId] = useState(null);
  const [copied, setCopied] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const addMenuRef = useRef(null);
  const gizmoMenuRef = useRef(null);
  const serverMenuRef = useRef(null);
  const playersMenuRef = useRef(null);

  useEffect(() => {
    if (!addMenuOpen && !gizmoMenuOpen && !serverMenuOpen && !playersMenuOpen) return;
    const onDown = (e) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target)) setAddMenuOpen(false);
      if (gizmoMenuRef.current && !gizmoMenuRef.current.contains(e.target)) setGizmoMenuOpen(false);
      if (serverMenuRef.current && !serverMenuRef.current.contains(e.target)) setServerMenuOpen(false);
      if (playersMenuRef.current && !playersMenuRef.current.contains(e.target)) {
        setPlayersMenuOpen(false);
        setConfirmBanPeerId(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [addMenuOpen, gizmoMenuOpen, serverMenuOpen, playersMenuOpen]);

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

  const handleCopyCli = () => {
    if (!joinAddress) return;
    navigator.clipboard?.writeText(`./bin/framework --connect ${joinAddress}`);
    setCopiedCmd(true);
    setTimeout(() => setCopiedCmd(false), 1800);
  };

  const isRunning = Boolean(serverStatus?.running ?? joinAddress);
  const playerCount = Math.max(Number(serverStatus?.playerCount || 0), connectedClients.length);

  const brushOptions = [
    ...(assets?.objects || []).map((n) => ({ value: `sprite:${n}`, kind: 'sprite', name: n, label: `Sprite: ${n}` })),
    ...(assets?.prefabs || []).map((n) => ({ value: `prefab:${n}`, kind: 'prefab', name: n, label: `Prefab: ${n}` })),
  ];
  const brushValue = brushAsset ? `${brushAsset.kind}:${brushAsset.name}` : '';

  return (
    <header className="ed-toolbar" role="banner">
      {/* Left: Navigation, Project & Scene */}
      <div className="ed-toolbar-group">
        <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onNavigateBack} title="Back to Dashboard">
          <ArrowLeft size={15} />
          <span>Projects</span>
        </button>

        <div className="ed-divider" />

        <span className="ed-project-title" title={projectName}>
          {projectName || 'Untitled Project'}
        </span>

        {isViewer && (
          <span className="ed-readonly-pill" title="You have Viewer access (read-only)">
            View Only
          </span>
        )}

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
                {!isViewer && (
                  <button
                    type="button"
                    className="ed-btn ed-btn-ghost ed-btn-icon"
                    onClick={() => setShowNewScene(true)}
                    title="Create new scene"
                    aria-label="Create new scene"
                  >
                    <FilePlus2 size={15} />
                  </button>
                )}
                {!isViewer && currentScene !== 'main' && (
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

      {/* Center: Unity Transform Tools, Snap/Gizmos, Mode & Authoring */}
      <div className="ed-toolbar-group">
        <div className="ed-btn-segmented">
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            onClick={onUndo}
            disabled={!canUndo}
            title="Undo (Ctrl+Z)"
            aria-label="Undo"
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
          >
            <Redo2 size={15} />
          </button>
        </div>

        {/* Unity Q / W / E / R / B Tool Strip */}
        {!uiMode && (
          <div className="ed-btn-segmented" role="group" aria-label="Transform tools">
            <button
              type="button"
              className={`ed-btn ed-btn-icon ${tool === 'hand' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => onToolChange('hand')}
              title="Hand / Pan Tool (Q)"
              aria-label="Hand Tool"
              aria-pressed={tool === 'hand'}
            >
              <Hand size={14} />
            </button>
            <button
              type="button"
              className={`ed-btn ed-btn-icon ${tool === 'move' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => onToolChange('move')}
              title="Move Tool (W) — Alt+Drag duplicates, Shift locks axis"
              aria-label="Move Tool"
              aria-pressed={tool === 'move'}
            >
              <Move size={14} />
            </button>
            <button
              type="button"
              className={`ed-btn ed-btn-icon ${tool === 'rotate' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => onToolChange('rotate')}
              title="Rotate Tool (E)"
              aria-label="Rotate Tool"
              aria-pressed={tool === 'rotate'}
            >
              <RotateCw size={14} />
            </button>
            <button
              type="button"
              className={`ed-btn ed-btn-icon ${tool === 'scale' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => onToolChange('scale')}
              title="Scale / Resize Tool (R)"
              aria-label="Scale Tool"
              aria-pressed={tool === 'scale'}
            >
              <Maximize2 size={14} />
            </button>
            {!editingPrefab && (
              <button
                type="button"
                className={`ed-btn ed-btn-icon ${tool === 'brush' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
                onClick={() => onToolChange(tool === 'brush' ? 'move' : 'brush')}
                title="Tile / Stamp Paint Brush (B)"
                aria-label="Tile Paint Brush"
                aria-pressed={tool === 'brush'}
              >
                <Paintbrush size={14} />
              </button>
            )}
          </div>
        )}

        {tool === 'brush' && !editingPrefab && !uiMode && (
          <select
            className="ed-select ed-select-sm ed-brush-select"
            aria-label="Brush stamp asset"
            value={brushValue}
            onChange={(e) => {
              const opt = brushOptions.find((o) => o.value === e.target.value);
              if (opt) onBrushAssetChange({ kind: opt.kind, name: opt.name });
            }}
          >
            {brushOptions.length === 0 ? (
              <option value="">(No sprites/prefabs)</option>
            ) : (
              brushOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)
            )}
          </select>
        )}

        {/* Snap + Grid Step */}
        <div className="ed-snap-group">
          <button
            type="button"
            className={`ed-btn ed-btn-sm ${snapEnabled ? 'ed-btn-active' : 'ed-btn-ghost'}`}
            onClick={onToggleSnap}
            title={`Toggle grid snapping (${gridStep} units)`}
            aria-pressed={snapEnabled}
          >
            <Magnet size={14} />
          </button>
          <select
            className="ed-select ed-select-xs ed-mono"
            aria-label="Grid snap step"
            value={gridStep}
            onChange={(e) => onGridStepChange(Number(e.target.value))}
            title="Grid snap step (world units)"
          >
            {GRID_STEPS.map((s) => (
              <option key={s} value={s}>{s}u</option>
            ))}
          </select>
        </div>

        {/* Gizmos Visibility Menu */}
        <div className="ed-dropdown" ref={gizmoMenuRef}>
          <button
            type="button"
            className={`ed-btn ed-btn-sm ${gizmoMenuOpen ? 'ed-btn-active' : 'ed-btn-ghost'}`}
            onClick={() => setGizmoMenuOpen((v) => !v)}
            title="Toggle Viewport Gizmos"
            aria-expanded={gizmoMenuOpen}
          >
            <Eye size={14} />
            <span>Gizmos</span>
          </button>
          {gizmoMenuOpen && (
            <div className="ed-menu ed-gizmo-menu" role="menu">
              {GIZMO_ITEMS.map(([key, label]) => (
                <label key={key} className="ed-gizmo-row">
                  <input
                    type="checkbox"
                    checked={!!gizmos[key]}
                    onChange={() => onToggleGizmo(key)}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          )}
        </div>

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

      {/* Right: Command Palette, Live Watch, Save, Server Controls, Help */}
      <div className="ed-toolbar-group">
        {onOpenPalette && (
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-xs ed-palette-trigger"
            onClick={onOpenPalette}
            title="Command Palette (Ctrl+K)"
            aria-label="Open Command Palette"
          >
            <Search size={13} />
            <kbd className="ed-kbd">Ctrl+K</kbd>
          </button>
        )}

        {!editingPrefab && !uiMode && (
          <button
            type="button"
            className={`ed-btn ed-btn-sm ${liveWatch ? 'ed-btn-live-watch' : 'ed-btn-ghost'}`}
            onClick={onToggleLiveWatch}
            disabled={!isRunning}
            title={isRunning ? 'Stream live multiplayer entities from the running game server into the Viewport' : 'Start the game server to use Live Watch'}
            aria-pressed={!!liveWatch}
          >
            <Radio size={14} />
            <span>Watch</span>
          </button>
        )}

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

        {remotePeers.length > 0 && (
          <div className="ed-collab-avatars" title={`${remotePeers.length + 1} collaborators online`}>
            {remotePeers.slice(0, 4).map((peer) => {
              const initials = (peer.name || peer.email || '?').slice(0, 2).toUpperCase();
              const where = peer.activeScript
                ? `editing ${peer.activeScript}`
                : peer.sceneName
                  ? `in ${peer.sceneName}.scene`
                  : 'online';
              return (
                <span
                  key={peer.socketId}
                  className="ed-collab-avatar"
                  style={{ '--peer-color': peer.color || '#FF5757' }}
                  title={`${peer.name || peer.email} (${peer.role}) — ${where}`}
                >
                  {initials}
                </span>
              );
            })}
            {remotePeers.length > 4 && (
              <span className="ed-collab-avatar is-more">+{remotePeers.length - 4}</span>
            )}
          </div>
        )}

        {!isViewer && onOpenPackages && (
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-sm"
            onClick={() => onOpenPackages('export')}
            title="Export or import shareable .spack packages"
          >
            <Package size={14} />
            <span>Packages</span>
          </button>
        )}

        {onOpenShare && (
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-sm"
            onClick={onOpenShare}
            title="Share project & manage collaborators"
          >
            <UserPlus size={14} />
            <span>Share</span>
          </button>
        )}

        {!isViewer && (
          <button
            type="button"
            className={`ed-btn ed-btn-sm ${saveStatus === 'error' ? 'ed-btn-danger' : 'ed-btn-primary'}`}
            onClick={onSave}
            disabled={saveStatus === 'saving'}
            title="Save & hot-reload game server (Ctrl+S)"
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
        )}

        {/* Connected Clients & Moderation Popover */}
        <div className="ed-dropdown" ref={playersMenuRef}>
          <button
            type="button"
            className={`ed-btn ed-btn-sm ${playersMenuOpen ? 'ed-btn-active' : 'ed-btn-ghost'}`}
            onClick={() => {
              const next = !playersMenuOpen;
              setPlayersMenuOpen(next);
              setConfirmBanPeerId(null);
              if (next) onRefreshClients?.();
            }}
            title="View connected clients, kick, or manage IP bans"
            aria-expanded={playersMenuOpen}
          >
            <Users size={14} />
            <span className="ed-mono">{playerCount}</span>
          </button>

          {playersMenuOpen && (
            <div className="ed-menu ed-menu-right ed-players-menu" role="dialog" aria-label="Connected players and moderation">
              <div className="ed-players-head">
                <div className="ed-players-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={playersTab === 'online'}
                    className={`ed-players-tab ${playersTab === 'online' ? 'is-active' : ''}`}
                    onClick={() => { setPlayersTab('online'); setConfirmBanPeerId(null); }}
                  >
                    Online ({connectedClients.length})
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={playersTab === 'banned'}
                    className={`ed-players-tab ${playersTab === 'banned' ? 'is-active' : ''}`}
                    onClick={() => { setPlayersTab('banned'); setConfirmBanPeerId(null); }}
                  >
                    Banned ({bannedClients.length})
                  </button>
                </div>
                <button
                  type="button"
                  className="ed-btn ed-btn-ghost ed-btn-icon"
                  disabled={playersBusy}
                  onClick={() => onRefreshClients?.()}
                  title="Refresh roster & bans"
                  aria-label="Refresh players"
                >
                  <RefreshCw size={13} className={playersBusy ? 'se-spin' : ''} />
                </button>
              </div>

              {playersTab === 'online' ? (
                <div className="ed-players-list">
                  {connectedClients.length === 0 ? (
                    <div className="ed-players-empty">
                      {isRunning
                        ? 'No clients connected yet. Copy the join link to invite players or testers.'
                        : 'Server is stopped. Start the server to accept players.'}
                    </div>
                  ) : (
                    connectedClients.map((client) => {
                      const confirming = confirmBanPeerId === client.peerId;
                      return (
                        <div key={client.peerId} className="ed-player-row">
                          <div className="ed-player-meta">
                            <div className="ed-player-name-row">
                              <span className="ed-player-name">{client.name || 'Player'}</span>
                              <span className={`ed-player-pill ${client.isGuest ? 'is-guest' : 'is-account'}`}>
                                {client.isGuest ? 'Guest' : 'Account'}
                              </span>
                            </div>
                            <div className="ed-player-sub ed-mono">
                              <span>{client.ip || 'local'}</span>
                              <span>•</span>
                              <span>{typeof client.pingMs === 'number' ? `${client.pingMs} ms` : '--'}</span>
                            </div>
                          </div>

                          <div className="ed-player-actions">
                            {confirming ? (
                              <>
                                <button
                                  type="button"
                                  className="ed-btn ed-btn-danger ed-btn-xs"
                                  disabled={playersBusy}
                                  onClick={() => {
                                    setConfirmBanPeerId(null);
                                    onBanClient?.(client);
                                  }}
                                >
                                  Confirm Ban
                                </button>
                                <button
                                  type="button"
                                  className="ed-btn ed-btn-ghost ed-btn-xs"
                                  onClick={() => setConfirmBanPeerId(null)}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                  <button
                                    type="button"
                                    className="ed-btn ed-btn-secondary ed-btn-xs"
                                    disabled={playersBusy || isViewer}
                                    onClick={() => onKickClient?.(client)}
                                    title={isViewer ? 'Viewers cannot kick players' : `Kick ${client.name || 'player'} from room`}
                                  >
                                    <UserX size={12} />
                                    <span>Kick</span>
                                  </button>
                                  <button
                                    type="button"
                                    className="ed-btn ed-btn-ghost ed-btn-xs ed-btn-danger-hover"
                                    disabled={playersBusy || isViewer}
                                    onClick={() => setConfirmBanPeerId(client.peerId)}
                                    title={isViewer ? 'Viewers cannot ban players' : `Ban ${client.ip || 'client'} from this project`}
                                  >
                                  <Ban size={12} />
                                  <span>Ban</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="ed-players-list">
                  {bannedClients.length === 0 ? (
                    <div className="ed-players-empty">No banned clients for this project.</div>
                  ) : (
                    bannedClients.map((ban) => (
                      <div key={ban.id} className="ed-player-row">
                        <div className="ed-player-meta">
                          <div className="ed-player-name-row">
                            <span className="ed-player-name">{ban.player_name || 'Banned Client'}</span>
                          </div>
                          <div className="ed-player-sub ed-mono">
                            <span>{ban.ip}</span>
                            {ban.reason && (
                              <>
                                <span>•</span>
                                <span>{ban.reason}</span>
                              </>
                            )}
                          </div>
                        </div>
                        <div className="ed-player-actions">
                          <button
                            type="button"
                            className="ed-btn ed-btn-secondary ed-btn-xs"
                            disabled={playersBusy || isViewer}
                            onClick={() => onUnbanClient?.(ban)}
                            title={isViewer ? 'Viewers cannot unban players' : `Unban ${ban.ip}`}
                          >
                            <ShieldOff size={12} />
                            <span>Unban</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Game Server Controls Dropdown */}
        <div className="ed-dropdown" ref={serverMenuRef}>
          <button
            type="button"
            className={`ed-conn-pill ${connected && isRunning ? 'is-live' : 'is-off'}`}
            onClick={() => setServerMenuOpen((v) => !v)}
            title="Game server controls & player count"
            aria-expanded={serverMenuOpen}
          >
            {connected && isRunning ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span>{!connected ? 'Offline' : isRunning ? 'Running' : 'Stopped'}</span>
            {isRunning && (
              <span className="ed-player-count" title={`${playerCount} connected ${playerCount === 1 ? 'player' : 'players'}`}>
                <Users size={11} />
                <span>{playerCount}</span>
              </span>
            )}
            <ChevronDown size={11} />
          </button>

          {serverMenuOpen && (
            <div className="ed-menu ed-menu-right ed-server-menu" role="menu">
              <div className="ed-server-menu-head">
                <span className={`ed-status-dot ${isRunning ? 'is-on' : ''}`} />
                <span>{isRunning ? `Running (${playerCount} ${playerCount === 1 ? 'player' : 'players'})` : 'Server Stopped'}</span>
              </div>
              {!isViewer && (!isRunning ? (
                <button
                  type="button"
                  className="ed-menu-item"
                  disabled={serverBusy}
                  onClick={() => { onServerAction?.('start'); setServerMenuOpen(false); }}
                >
                  <Play size={13} />
                  <span>Start Game Server</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="ed-menu-item"
                    disabled={serverBusy}
                    onClick={() => { onServerAction?.('restart'); setServerMenuOpen(false); }}
                  >
                    <RotateCcw size={13} />
                    <span>Restart Server</span>
                  </button>
                  <button
                    type="button"
                    className="ed-menu-item is-danger"
                    disabled={serverBusy}
                    onClick={() => { onServerAction?.('stop'); setServerMenuOpen(false); }}
                  >
                    <StopIcon size={13} />
                    <span>Stop Server</span>
                  </button>
                </>
              ))}
              {joinAddress && (
                <>
                  <div className="ed-menu-sep" />
                  <button type="button" className="ed-menu-item" onClick={handleCopyJoin}>
                    {copied ? <Check size={13} className="ed-text-success" /> : <Copy size={13} />}
                    <span>{copied ? 'Copied Address!' : 'Copy Join Address'}</span>
                  </button>
                  <button type="button" className="ed-menu-item" onClick={handleCopyCli}>
                    {copiedCmd ? <Check size={13} className="ed-text-success" /> : <Terminal size={13} />}
                    <span>{copiedCmd ? 'Copied CLI Command!' : 'Copy Launch Command'}</span>
                  </button>
                </>
              )}
              <div className="ed-menu-sep" />
              <a
                href={RELEASES_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="ed-menu-item"
                onClick={() => setServerMenuOpen(false)}
              >
                <Download size={13} />
                <span>Download Game Client</span>
              </a>
            </div>
          )}
        </div>

        {onOpenDocs && (
          <button
            type="button"
            className={`ed-btn ed-btn-sm ${docsOpen ? 'ed-btn-active' : 'ed-btn-ghost'}`}
            onClick={onOpenDocs}
            title="Live Engine Documentation (F1)"
            aria-pressed={!!docsOpen}
          >
            <BookOpen size={14} />
            <span>Docs</span>
          </button>
        )}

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
