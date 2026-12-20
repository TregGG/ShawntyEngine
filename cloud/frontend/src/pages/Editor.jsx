import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getToken } from '../api';
import { useSocket } from '../hooks/useSocket';
import { editorApi } from '../editor/editorApi';
import { useHistory } from '../editor/useHistory';
import { useSpriteCache } from '../editor/useSpriteCache';
import {
  getSelectedIndices,
  makeEntitySelection,
  translateSubtree,
  topLevelIndices,
  deleteEntitySubtrees,
  duplicateEntitySubtrees,
  copyEntitiesToClipboard,
  pasteEntitiesFromClipboard,
  alignEntities,
  prefabToDoc,
  docToPrefab,
  recomputeLocalPosition,
  setUiAtPath,
  deleteUiAtPath,
  addUiChildAtPath,
} from '../editor/sceneUtils';
import EditorToolbar from '../editor/EditorToolbar';
import SceneViewport from '../editor/SceneViewport';
import SceneHierarchy from '../editor/SceneHierarchy';
import ComponentInspector from '../editor/ComponentInspector';
import AssetBrowser from '../editor/AssetBrowser';
import ScriptEditorDrawer from '../editor/ScriptEditorDrawer';
import SettingsModal from '../editor/SettingsModal';
import CreateAssetModal from '../editor/CreateAssetModal';
import ShortcutsModal from '../editor/ShortcutsModal';
import SpriteAnimModal from '../editor/SpriteAnimModal';
import PixelEditorModal from '../editor/PixelEditorModal';
import ConfirmModal from '../editor/ConfirmModal';
import CommandPalette from '../editor/CommandPalette';
import DocsDrawer from '../editor/DocsDrawer';
import { DOCS_ENTRIES } from '../editor/docsData';
import '../editor/editor.css';

const LAYOUT_KEY = 'shawnty_editor_layout_v1';
const DEFAULT_GIZMOS = { grid: true, colliders: true, camera: true, names: true, spawn: true, animate: false };
const DEFAULT_CATEGORIES = ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'];
const DEFAULT_PHYSICS_LAYERS = ['Default', 'Ground', 'Player', 'Enemy', 'Projectile', 'Trigger', 'FX', 'Water'];

function loadSavedLayout() {
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return {};
    return JSON.parse(raw) || {};
  } catch {
    return {};
  }
}

const EMPTY_SCENE = {
  camera: { position: [0, 0], scale: 1 },
  settings: { playerPrefab: '', spawnPosition: [0, 0] },
  entities: [],
  relationships: [],
  ui: [],
};

function normalizeScene(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    camera: s.camera || { position: [0, 0], scale: 1 },
    settings: { playerPrefab: '', spawnPosition: [0, 0], ...(s.settings || {}) },
    entities: Array.isArray(s.entities) ? s.entities : [],
    relationships: Array.isArray(s.relationships) ? s.relationships : [],
    ui: Array.isArray(s.ui) ? s.ui : [],
  };
}

export default function Editor() {
  const { projectId } = useParams();
  const navigate = useNavigate();
  const savedLayout = useRef(loadSavedLayout());

  const [projectName, setProjectName] = useState('');
  const [settings, setSettings] = useState({
    defaultPlayerPrefab: 'player',
    initialScene: 'main',
    categories: DEFAULT_CATEGORIES,
    physicsLayers: DEFAULT_PHYSICS_LAYERS,
    preventPlayerPushing: true,
    playersTransparent: false,
    assetTree: null,
  });
  const [assetFolder, setAssetFolder] = useState('');
  const [scenes, setScenes] = useState(['main']);
  const [currentScene, setCurrentScene] = useState('main');
  const [assets, setAssets] = useState({
    prefabs: [], scripts: [], objects: [], spritesheets: [], animations: [], textures: [],
  });

  // Active document (either current scene or currently open prefab)
  const history = useHistory(EMPTY_SCENE);
  const doc = history.state;
  const [dirty, setDirty] = useState(false);
  const [saveStatus, setSaveStatus] = useState(null);
  const [editingPrefab, setEditingPrefab] = useState(null); // prefab name or null

  // Selection:
  //   null
  //   { type: 'entity', index, indices: [...] }
  //   { type: 'camera' }
  //   { type: 'spawn' }
  //   { type: 'ui', path: [idx, ...] }
  const [selected, setSelected] = useState(null);
  const [uiMode, setUiMode] = useState(false);
  const [tool, setTool] = useState('move'); // 'hand' | 'move' | 'rotate' | 'scale' | 'brush'
  const [brushAsset, setBrushAsset] = useState(null); // { kind: 'sprite'|'prefab', name }
  const [editCollider, setEditCollider] = useState(false);
  const [tilemapPaint, setTilemapPaint] = useState({ active: false, tileId: 0 });
  const [renameTrigger, setRenameTrigger] = useState(0);

  // Persisted workspace preferences
  const [snapEnabled, setSnapEnabled] = useState(() => savedLayout.current.snapEnabled ?? true);
  const [gridStep, setGridStep] = useState(() => savedLayout.current.gridStep || 0.5);
  const [gizmos, setGizmos] = useState(() => ({ ...DEFAULT_GIZMOS, ...(savedLayout.current.gizmos || {}) }));
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 44 });

  // Drawers & modals
  const [scriptEditorOpen, setScriptEditorOpen] = useState(false);
  const [activeScript, setActiveScript] = useState(null);
  const [scriptJump, setScriptJump] = useState(null); // { name, line, ts }
  const [settingsModal, setSettingsModal] = useState(null); // null | { tab, pkgTab? }
  const openSettings = useCallback((tab = 'general', pkgTab = 'export') => {
    setSettingsModal({ tab, pkgTab });
  }, []);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [docsOpen, setDocsOpen] = useState(false);
  const [docsTarget, setDocsTarget] = useState(null); // { entryId, member, ts }
  const insertCodeRef = useRef(null);
  const [createModal, setCreateModal] = useState(null); // { mode, defaultName, entityIndex? }
  const [spriteModal, setSpriteModal] = useState(null); // { objectId, tab }
  const [pixelModal, setPixelModal] = useState(null); // { objectId?, textureName?, onSavedAssign? }
  const [confirmModal, setConfirmModal] = useState(null);
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);

  // Resizable panel layout (persisted)
  const [leftW, setLeftW] = useState(() => savedLayout.current.leftW || 256);
  const [rightW, setRightW] = useState(() => savedLayout.current.rightW || 320);
  const [bottomH, setBottomH] = useState(() => savedLayout.current.bottomH || 226);
  const [resizing, setResizing] = useState(null);

  // Server logs, live status, controls & Live Watch stream
  const [logs, setLogs] = useState([]);
  const [joinAddress, setJoinAddress] = useState(null);
  const [serverStatus, setServerStatus] = useState(null);
  const [serverBusy, setServerBusy] = useState(false);
  const [connectedClients, setConnectedClients] = useState([]);
  const [bannedClients, setBannedClients] = useState([]);
  const [playersBusy, setPlayersBusy] = useState(false);
  const [liveWatch, setLiveWatch] = useState(false);
  const [liveSnapshot, setLiveSnapshot] = useState(null);
  const lastAddressRef = useRef(null);

  // Live Collaboration state (Phase 4)
  const [projectRole, setProjectRole] = useState('owner');
  const [collabPeers, setCollabPeers] = useState([]);
  const [entityLocks, setEntityLocks] = useState({});
  const [collabCursors, setCollabCursors] = useState({});
  const [remoteScriptNotice, setRemoteScriptNotice] = useState(null);
  const isViewer = projectRole === 'viewer';
  const currentSceneRef = useRef(currentScene);
  currentSceneRef.current = currentScene;
  const editingPrefabRef = useRef(editingPrefab);
  editingPrefabRef.current = editingPrefab;
  const isViewerRef = useRef(isViewer);
  isViewerRef.current = isViewer;
  const docBroadcastRef = useRef(null); // 'sync' | 'live' | null
  const lastLiveEmitRef = useRef(0);
  const liveEmitTimerRef = useRef(null);

  const showToast = useCallback((text, kind = 'info') => {
    setToast({ text, kind });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2200);
  }, []);

  const addLog = useCallback((message, level = 'log') => {
    setLogs((prev) => [...prev.slice(-499), { timestamp: Date.now(), message, level }]);
  }, []);

  const openDocs = useCallback((entryId = null, member = null) => {
    if (entryId) setDocsTarget({ entryId, member, ts: Date.now() });
    setDocsOpen(true);
  }, []);

  const spriteCache = useSpriteCache(projectId, assets);

  // Persist workspace preferences
  useEffect(() => {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify({ leftW, rightW, bottomH, snapEnabled, gridStep, gizmos }));
    } catch { /* ignore */ }
  }, [leftW, rightW, bottomH, snapEnabled, gridStep, gizmos]);

  // Turn off editCollider when selection changes away from a single entity
  const selectedIndices = getSelectedIndices(selected);
  const primarySelectedIndex = selectedIndices.length === 1 ? selectedIndices[0] : -1;
  useEffect(() => {
    setEditCollider(false);
    setTilemapPaint((prev) => (prev.active ? { ...prev, active: false } : prev));
  }, [primarySelectedIndex, selected?.type]);

  // Default brush asset once assets load
  useEffect(() => {
    if (!brushAsset) {
      if ((assets.objects || []).length > 0) {
        setBrushAsset({ kind: 'sprite', name: assets.objects[0] });
      } else if ((assets.prefabs || []).length > 0) {
        setBrushAsset({ kind: 'prefab', name: assets.prefabs[0] });
      }
    }
  }, [assets.objects, assets.prefabs, brushAsset]);

  // Warn browser tab close/reload when dirty
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [dirty]);

  // Socket connection for live game server status + logs + Live Watch + Collaboration
  const {
    connected,
    selfSocketId,
    joinProject,
    setLiveWatch: emitLiveWatch,
    sendUpdate,
    sendCursor,
    sendPresence,
    lockEntity,
    unlockEntity,
    sendCollabOp,
  } = useSocket(null, {
    onAddress: (address) => {
      if (address === lastAddressRef.current) return;
      lastAddressRef.current = address;
      setJoinAddress(address);
      if (!address) setLiveSnapshot(null);
      addLog(
        address
          ? `Game server running. Join with: ${address}`
          : 'Game server stopped. Save or click Start to run it again.',
        'info'
      );
    },
    onStatus: (status) => {
      setServerStatus(status);
      if (!status?.running) {
        setLiveSnapshot(null);
        setConnectedClients([]);
      }
    },
    onClients: (clients) => {
      setConnectedClients(Array.isArray(clients) ? clients : []);
    },
    onJoinedMeta: (meta) => {
      if (meta?.role) setProjectRole(meta.role);
    },
    onCollabPeers: (peers) => {
      const list = Array.isArray(peers) ? peers : [];
      setCollabPeers(list);
      const activeIds = new Set(list.map((p) => p.socketId));
      setCollabCursors((prev) => {
        const next = {};
        let changed = false;
        for (const [sid, cur] of Object.entries(prev)) {
          if (activeIds.has(sid)) next[sid] = cur;
          else changed = true;
        }
        return changed ? next : prev;
      });
    },
    onCollabLocks: (locks) => {
      setEntityLocks(locks && typeof locks === 'object' ? locks : {});
    },
    onCollabCursor: (cur) => {
      if (!cur?.socketId) return;
      setCollabCursors((prev) => ({
        ...prev,
        [cur.socketId]: { ...cur, ts: Date.now() },
      }));
    },
    onCollabOp: (msg) => {
      const op = msg?.op;
      const from = msg?.from;
      const msgScene = msg?.sceneName;
      if (!op || typeof op !== 'object') return;
      if (op.type === 'script_saved' && op.scriptName) {
        setRemoteScriptNotice({ name: op.scriptName, byName: from?.name, ts: Date.now() });
        return;
      }
      if (editingPrefabRef.current) return;
      if (msgScene && msgScene !== currentSceneRef.current) return;

      if (op.type === 'scene_sync' && op.sceneData) {
        history.replace(() => normalizeScene(op.sceneData));
        setDirty(true);
      } else if (op.type === 'scene_saved') {
        if (op.sceneData) history.replace(() => normalizeScene(op.sceneData));
        setDirty(false);
        showToast(`${from?.name || 'Collaborator'} saved ${msgScene || 'scene'}.scene`);
      } else if (op.type === 'entity_transform' && Array.isArray(op.updates)) {
        const byId = new Map(op.updates.map((u) => [u.editorId, u.transform]));
        history.replace((prev) => {
          let touched = false;
          const nextEntities = (prev.entities || []).map((ent) => {
            const tr = ent?.editorId ? byId.get(ent.editorId) : null;
            if (!tr) return ent;
            touched = true;
            return {
              ...ent,
              components: { ...(ent.components || {}), transform: tr },
            };
          });
          return touched ? { ...prev, entities: nextEntities } : prev;
        });
        setDirty(true);
      }
    },
    onLiveSnapshot: (snap) => setLiveSnapshot(snap),
    onGameLog: ({ level, message }) => addLog(message, level),
    onError: (message) => addLog(message || 'Connection error', 'error'),
  });

  useEffect(() => {
    if (connected && projectId) {
      joinProject(projectId, getToken() || '');
    }
  }, [connected, projectId, joinProject]);

  // Periodically prune stale remote cursors (> 6s idle)
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setCollabCursors((prev) => {
        let changed = false;
        const next = {};
        for (const [sid, cur] of Object.entries(prev)) {
          if (cur && now - (cur.ts || 0) <= 6500) next[sid] = cur;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 2000);
    return () => clearInterval(id);
  }, []);

  // Broadcast collaborator presence whenever active scene, selection, or open script changes
  const selectedEntityIdsKey = useMemo(() => {
    if (editingPrefab) return '';
    return selectedIndices
      .map((i) => doc.entities[i]?.editorId)
      .filter(Boolean)
      .join(',');
  }, [editingPrefab, selectedIndices, doc.entities]);

  useEffect(() => {
    if (!connected || !projectId) return;
    const selectedIds = selectedEntityIdsKey ? selectedEntityIdsKey.split(',') : [];
    sendPresence(projectId, {
      sceneName: editingPrefab ? '' : currentScene,
      selectedIds,
      activeScript: scriptEditorOpen ? activeScript : null,
    });
  }, [connected, projectId, currentScene, editingPrefab, selectedEntityIdsKey, scriptEditorOpen, activeScript, sendPresence]);

  // Broadcast local scene edits to collaborators cleanly outside setState updaters
  useEffect(() => {
    const mode = docBroadcastRef.current;
    if (!mode) return;
    docBroadcastRef.current = null;
    if (!connected || !projectId || editingPrefab || isViewerRef.current) return;

    const emitSync = () => {
      sendCollabOp(projectId, currentScene, {
        type: 'scene_sync',
        sceneData: doc,
      });
    };

    if (mode === 'sync') {
      if (liveEmitTimerRef.current) {
        clearTimeout(liveEmitTimerRef.current);
        liveEmitTimerRef.current = null;
      }
      lastLiveEmitRef.current = performance.now();
      emitSync();
      return;
    }

    // 'live' (high-frequency viewport drag/resize/rotate): throttle to ~22 Hz with trailing flush
    const now = performance.now();
    const wait = 45 - (now - lastLiveEmitRef.current);
    if (wait <= 0) {
      lastLiveEmitRef.current = now;
      emitSync();
    } else {
      if (liveEmitTimerRef.current) clearTimeout(liveEmitTimerRef.current);
      liveEmitTimerRef.current = setTimeout(() => {
        liveEmitTimerRef.current = null;
        lastLiveEmitRef.current = performance.now();
        emitSync();
      }, wait);
    }
  }, [doc, connected, projectId, currentScene, editingPrefab, sendCollabOp]);

  useEffect(() => () => {
    if (liveEmitTimerRef.current) clearTimeout(liveEmitTimerRef.current);
  }, []);

  useEffect(() => {
    if (connected && projectId) {
      emitLiveWatch(projectId, liveWatch);
    }
    if (!liveWatch) setLiveSnapshot(null);
  }, [connected, projectId, liveWatch, emitLiveWatch]);

  // Bootstrap workspace
  const resetHistory = history.reset;
  const refreshWorkspace = useCallback(async (loadMainScene = false) => {
    try {
      const ws = await editorApi.getWorkspace(projectId);
      setProjectName(ws.name);
      if (ws.role) setProjectRole(ws.role);
      setSettings(ws.settings);
      setScenes(ws.scenes);
      setAssets(ws.assets);
      if (loadMainScene) {
        const scene = normalizeScene(ws.mainScene);
        resetHistory(scene);
        setDirty(false);
        setSelected(scene.entities.length > 0 ? makeEntitySelection([0]) : { type: 'camera' });
      }
    } catch (err) {
      if (err.status === 401 || err.status === 403) navigate('/login');
      else if (err.status === 404) navigate('/dashboard');
      else addLog(`Failed to load project: ${err.message}`, 'error');
    }
  }, [projectId, navigate, resetHistory, addLog]);

  useEffect(() => {
    refreshWorkspace(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  // Panel resize listeners
  useEffect(() => {
    if (!resizing) return;
    const onMove = (e) => {
      if (resizing === 'left') setLeftW(Math.max(180, Math.min(460, e.clientX)));
      else if (resizing === 'right') setRightW(Math.max(250, Math.min(540, window.innerWidth - e.clientX)));
      else if (resizing === 'bottom') setBottomH(Math.max(130, Math.min(480, window.innerHeight - e.clientY)));
    };
    const onUp = () => setResizing(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [resizing]);

  // Document mutation helpers
  const mutateDoc = useCallback((fn, coalesceKey = null) => {
    if (isViewerRef.current) {
      showToast('View-only access: ask the owner for Editor role', 'error');
      return;
    }
    docBroadcastRef.current = 'sync';
    history.commit((prev) => fn(structuredClone(prev)), coalesceKey);
    setDirty(true);
  }, [history, showToast]);

  const mutateDocLive = useCallback((fn) => {
    if (isViewerRef.current) return;
    docBroadcastRef.current = 'live';
    history.replace((prev) => fn(structuredClone(prev)));
    setDirty(true);
  }, [history]);

  // Save handler (returns boolean so unsaved-changes guard can await it)
  const handleSave = useCallback(async () => {
    if (isViewerRef.current) {
      showToast('View-only access: cannot save changes', 'error');
      return false;
    }
    setSaveStatus('saving');
    try {
      if (editingPrefab) {
        const prefabJson = docToPrefab(doc);
        await editorApi.updateAsset(projectId, 'prefabs', editingPrefab, {
          content: JSON.stringify(prefabJson, null, 2),
        });
        addLog(`Saved prefab '${editingPrefab}' and reloaded game server`, 'info');
        showToast(`Saved prefab '${editingPrefab}'`);
      } else {
        let ok = false;
        if (connected) {
          const res = await sendUpdate(projectId, { action: 'save_scene', sceneName: currentScene, scene: doc });
          ok = !!res?.ok;
          if (!ok) throw new Error(res?.error || 'Save rejected');
        } else {
          await editorApi.saveScene(projectId, currentScene, doc);
          ok = true;
        }
        if (ok) {
          if (connected) {
            sendCollabOp(projectId, currentScene, { type: 'scene_saved', sceneData: doc });
          }
          addLog(`Saved ${currentScene}.scene and reloaded game server`, 'info');
          showToast(`Saved ${currentScene}.scene`);
        }
      }
      setDirty(false);
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus(null), 1800);
      return true;
    } catch (err) {
      addLog(`Save failed: ${err.message}`, 'error');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus(null), 3000);
      return false;
    }
  }, [editingPrefab, doc, projectId, connected, sendUpdate, sendCollabOp, currentScene, addLog, showToast]);

  // Unsaved-changes guard helper
  const guardUnsaved = useCallback((actionLabel, proceed) => {
    if (!dirty) {
      proceed();
      return;
    }
    const targetName = editingPrefab ? `prefab "${editingPrefab}"` : `${currentScene}.scene`;
    setConfirmModal({
      title: 'Unsaved Changes',
      message: `You have unsaved edits in ${targetName}. Save before ${actionLabel}?`,
      confirmLabel: 'Save & Continue',
      secondaryLabel: 'Discard Changes',
      secondaryDanger: true,
      cancelLabel: 'Cancel',
      onConfirm: async () => {
        const ok = await handleSave();
        if (ok) proceed();
      },
      onSecondary: () => {
        setDirty(false);
        proceed();
      },
    });
  }, [dirty, editingPrefab, currentScene, handleSave]);

  // Scene & Prefab switching
  const loadSceneByNameRaw = useCallback(async (name) => {
    try {
      const data = await editorApi.getScene(projectId, name);
      const scene = normalizeScene(data.scene);
      setEditingPrefab(null);
      setCurrentScene(name);
      history.reset(scene);
      setDirty(false);
      setSelected(scene.entities.length > 0 ? makeEntitySelection([0]) : { type: 'camera' });
      setCamera({ x: scene.camera?.position?.[0] || 0, y: scene.camera?.position?.[1] || 0, zoom: 44 });
    } catch (err) {
      addLog(`Could not open scene '${name}': ${err.message}`, 'error');
    }
  }, [projectId, history, addLog]);

  const loadSceneByName = useCallback((name) => {
    if (!editingPrefab && name === currentScene) return;
    guardUnsaved(`opening ${name}.scene`, () => loadSceneByNameRaw(name));
  }, [editingPrefab, currentScene, guardUnsaved, loadSceneByNameRaw]);

  const openPrefabRaw = useCallback(async (prefabName) => {
    try {
      const data = await editorApi.getAsset(projectId, 'prefabs', prefabName);
      const parsed = JSON.parse(data.content);
      const pDoc = prefabToDoc(parsed);
      setEditingPrefab(prefabName);
      setUiMode(false);
      if (tool === 'brush') setTool('move');
      history.reset(pDoc);
      setDirty(false);
      setSelected(makeEntitySelection([0]));
      setCamera({ x: 0, y: 0, zoom: 64 });
      addLog(`Editing prefab '${prefabName}'`, 'info');
    } catch (err) {
      addLog(`Could not open prefab '${prefabName}': ${err.message}`, 'error');
    }
  }, [projectId, history, addLog, tool]);

  const openPrefab = useCallback((prefabName) => {
    if (editingPrefab === prefabName) return;
    guardUnsaved(`opening prefab "${prefabName}"`, () => openPrefabRaw(prefabName));
  }, [editingPrefab, guardUnsaved, openPrefabRaw]);

  const openPlayerPrefab = useCallback(() => {
    const target = settings.defaultPlayerPrefab || 'player';
    if ((assets.prefabs || []).includes(target)) {
      openPrefab(target);
      return;
    }
    guardUnsaved('editing the player prefab', async () => {
      try {
        const defaultSprite = (assets.objects || []).includes('player_box') ? 'player_box' : (assets.objects || [])[0] || '';
        const playerJson = {
          version: 1,
          prefab: {
            name: 'Player',
            category: 'Player',
            components: {
              transform: { position: [0, 0], size: [1, 1], rotation: 0 },
              ...(defaultSprite ? { sprite: { objectId: defaultSprite, frameIndex: 0, layer: 'Player' } } : {}),
              collider: { autoBounds: true, isTrigger: false },
              rigidbody: { bodyType: 'Dynamic', drag: 2, useGravity: true, gravityScale: 2 },
              controller: { type: 'platformer', speed: 5, jump: 18 },
            },
          },
        };
        await editorApi.createAsset(projectId, 'prefabs', { name: target, content: JSON.stringify(playerJson, null, 2) });
        await refreshWorkspace(false);
        openPrefabRaw(target);
      } catch (err) {
        addLog(`Could not create player prefab: ${err.message}`, 'error');
      }
    });
  }, [settings.defaultPlayerPrefab, assets, projectId, refreshWorkspace, openPrefab, openPrefabRaw, guardUnsaved, addLog]);

  // Helper to compute auto-aspect size for a sprite object
  const getSpriteAutoSize = useCallback((objectId) => {
    const resolved = spriteCache.resolveSprite(objectId, 0);
    const fw = resolved?.frame?.w || resolved?.image?.naturalWidth || 0;
    const fh = resolved?.frame?.h || resolved?.image?.naturalHeight || 0;
    if (fw > 0 && fh > 0 && fw !== fh) {
      const ratio = fw / fh;
      if (ratio > 1) return [Math.min(6, Math.round(ratio * 100) / 100), 1];
      return [1, Math.min(6, Math.round((1 / ratio) * 100) / 100)];
    }
    return [1, 1];
  }, [spriteCache]);

  // Entity & UI CRUD
  const makeQuickUiElement = (kind, count) => {
    const typeMap = { ui_panel: 'Panel', ui_text: 'Text', ui_button: 'Button', ui_input: 'Input' };
    const uiType = typeMap[kind] || 'Panel';
    return {
      editorId: `ui_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      name: `${uiType} ${count + 1}`,
      type: uiType,
      position: [40, 40],
      size: uiType === 'Panel' ? [320, 200] : [200, 44],
      active: true,
      backgroundColor: uiType === 'Text' ? [0, 0, 0, 0] : [0.16, 0.18, 0.28, 0.9],
      ...(uiType !== 'Panel' ? { text: uiType === 'Button' ? 'Play' : uiType, textColor: [1, 1, 1], scale: 1, horizontalAlign: 'Center', verticalAlign: 'Middle' } : {}),
      ...(uiType === 'Button' ? { action: '', actionTarget: '' } : {}),
    };
  };

  const addQuickEntity = useCallback((kind, position = [0, 0]) => {
    const firstObj = (assets.objects || [])[0] || '';
    const groundObj = (assets.objects || []).includes('ground_2') ? 'ground_2' : firstObj;

    if (kind.startsWith('ui_')) {
      const el = makeQuickUiElement(kind, (doc.ui || []).length);
      el.position = [120, 120];
      const nextIdx = (doc.ui || []).length;
      mutateDoc((d) => {
        d.ui.push(el);
        return d;
      });
      setSelected({ type: 'ui', path: [nextIdx] });
      return;
    }

    const baseId = `ent_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    let entity;
    if (kind === 'platform') {
      entity = {
        editorId: baseId,
        name: 'Platform',
        category: 'Ground',
        components: {
          transform: { position, size: [4, 0.75], rotation: 0 },
          ...(groundObj ? { sprite: { objectId: groundObj, frameIndex: 0, layer: 'Background' } } : {}),
          collider: { autoBounds: true, isTrigger: false },
          rigidbody: { bodyType: 'Static' },
        },
      };
    } else if (kind === 'dynamic') {
      entity = {
        editorId: baseId,
        name: 'Box',
        category: 'Environment',
        components: {
          transform: { position, size: [1, 1], rotation: 0 },
          ...(firstObj ? { sprite: { objectId: firstObj, frameIndex: 0, layer: 'Foreground' } } : {}),
          collider: { autoBounds: true, isTrigger: false },
          rigidbody: { bodyType: 'Dynamic', mass: 1, drag: 1, useGravity: true, gravityScale: 1, elasticity: 0.1 },
        },
      };
    } else if (kind === 'trigger') {
      entity = {
        editorId: baseId,
        name: 'Trigger Zone',
        category: 'Environment',
        components: {
          transform: { position, size: [2, 2], rotation: 0 },
          collider: { autoBounds: true, isTrigger: true },
        },
      };
    } else {
      entity = {
        editorId: baseId,
        name: `Entity ${doc.entities.length + 1}`,
        category: 'Environment',
        components: {
          transform: { position, size: [1, 1], rotation: 0 },
        },
      };
    }

    const nextIdx = doc.entities.length;
    mutateDoc((d) => {
      d.entities.push(entity);
      if (editingPrefab && d.entities.length > 1) {
        const rootId = d.entities[0].editorId;
        let rel = d.relationships.find((r) => r.parent === rootId);
        if (!rel) { rel = { parent: rootId, children: [] }; d.relationships.push(rel); }
        rel.children.push(entity.editorId);
        recomputeLocalPosition(d, d.entities.length - 1);
      }
      return d;
    });
    setSelected(makeEntitySelection([nextIdx]));
  }, [assets.objects, doc.entities.length, doc.ui, editingPrefab, mutateDoc]);

  const addUiChild = useCallback((parentPath, kind = 'ui_text') => {
    let createdPath = null;
    mutateDoc((d) => {
      const el = makeQuickUiElement(kind, 0);
      createdPath = addUiChildAtPath(d.ui, parentPath, el);
      return d;
    });
    if (createdPath) setSelected({ type: 'ui', path: createdPath });
  }, [mutateDoc]);

  const addChildEntity = useCallback((parentIndex) => {
    const nextIdx = doc.entities.length;
    mutateDoc((d) => {
      const parent = d.entities[parentIndex];
      if (!parent) return d;
      if (!parent.editorId) parent.editorId = `ent_${Date.now()}_p`;
      const pPos = parent.components?.transform?.position || [0, 0];
      const child = {
        editorId: `ent_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        name: `${parent.name} Child`,
        category: parent.category || 'Environment',
        components: {
          transform: { position: [pPos[0], pPos[1] + 1], localPosition: [0, 1], size: [1, 1], rotation: 0 },
        },
      };
      d.entities.push(child);
      let rel = d.relationships.find((r) => r.parent === parent.editorId);
      if (!rel) { rel = { parent: parent.editorId, children: [] }; d.relationships.push(rel); }
      rel.children.push(child.editorId);
      return d;
    });
    setSelected(makeEntitySelection([nextIdx]));
  }, [doc.entities.length, mutateDoc]);

  const duplicateEntities = useCallback((indices, offset = [1, 0]) => {
    let newIndices = [];
    mutateDoc((d) => {
      newIndices = duplicateEntitySubtrees(d, indices, editingPrefab, offset);
      return d;
    });
    if (newIndices.length > 0) {
      setSelected(makeEntitySelection(newIndices));
      showToast(`Duplicated ${newIndices.length} ${newIndices.length === 1 ? 'entity' : 'entities'}`);
    }
    return newIndices;
  }, [editingPrefab, mutateDoc, showToast]);

  const deleteEntities = useCallback((indices) => {
    if (!indices || indices.length === 0) return;
    mutateDoc((d) => deleteEntitySubtrees(d, indices, editingPrefab));
    setSelected(null);
  }, [editingPrefab, mutateDoc]);

  const reparentEntity = useCallback((childIndex, parentIndex) => {
    if (editingPrefab && childIndex === 0) return;
    mutateDoc((d) => {
      const child = d.entities[childIndex];
      if (!child) return d;
      d.relationships = (d.relationships || [])
        .map((rel) => ({ ...rel, children: (rel.children || []).filter((id) => id !== child.editorId) }))
        .filter((rel) => rel.children.length > 0);
      if (parentIndex !== null && parentIndex !== childIndex && d.entities[parentIndex]) {
        const parent = d.entities[parentIndex];
        let rel = d.relationships.find((r) => r.parent === parent.editorId);
        if (!rel) { rel = { parent: parent.editorId, children: [] }; d.relationships.push(rel); }
        rel.children.push(child.editorId);
      }
      recomputeLocalPosition(d, childIndex);
      return d;
    });
  }, [editingPrefab, mutateDoc]);

  const handleCopySelected = useCallback(() => {
    const idxs = getSelectedIndices(selected);
    if (idxs.length === 0) return;
    const count = copyEntitiesToClipboard(doc, idxs);
    if (count > 0) showToast(`Copied ${count} ${count === 1 ? 'entity' : 'entities'}`);
  }, [selected, doc, showToast]);

  const handlePaste = useCallback((atWorldPos = null) => {
    let pasted = [];
    mutateDoc((d) => {
      pasted = pasteEntitiesFromClipboard(d, editingPrefab, atWorldPos ? [0, 0] : [gridStep || 1, 0]);
      if (atWorldPos && pasted.length > 0) {
        const anchor = d.entities[pasted[0]]?.components?.transform?.position || [0, 0];
        const dx = atWorldPos[0] - anchor[0];
        const dy = atWorldPos[1] - anchor[1];
        for (const idx of pasted) translateSubtree(d, idx, dx, dy);
      }
      return d;
    });
    if (pasted.length > 0) {
      setSelected(makeEntitySelection(pasted));
      showToast(`Pasted ${pasted.length} ${pasted.length === 1 ? 'entity' : 'entities'}`);
    }
  }, [editingPrefab, gridStep, mutateDoc, showToast]);

  const handleAlign = useCallback((mode) => {
    const idxs = getSelectedIndices(selected);
    if (idxs.length < 2) return;
    mutateDoc((d) => {
      alignEntities(d, idxs, mode);
      return d;
    });
    showToast(`Aligned ${idxs.length} entities`);
  }, [selected, mutateDoc, showToast]);

  // Place a Prefab or Sprite into the current scene at worldPos (recursive for nested prefab children!)
  const placePrefabInScene = useCallback(async (prefabName, worldPos = [0, 1], selectAfter = true) => {
    if (editingPrefab) {
      addLog('Exit Prefab mode first to place a prefab into a scene.', 'info');
      return;
    }
    try {
      const data = await editorApi.getAsset(projectId, 'prefabs', prefabName);
      const parsed = JSON.parse(data.content);
      const p = parsed.prefab || {};
      const nextIdx = doc.entities.length;
      const stamp = Date.now();
      let seq = 0;

      mutateDoc((d) => {
        const insertNode = (node, parentId, parentWorldPos) => {
          const id = `${prefabName}_${stamp}_${seq++}`;
          const rawT = node.components?.transform || {};
          const localPos = parentId ? (rawT.localPosition || rawT.position || [0, 0]) : null;
          const pos = parentId
            ? [parentWorldPos[0] + localPos[0], parentWorldPos[1] + localPos[1]]
            : worldPos;
          const ent = {
            editorId: id,
            name: node.name || prefabName,
            category: node.category || 'Environment',
            ...(parentId ? {} : { prefabRef: prefabName }),
            components: {
              ...structuredClone(node.components || {}),
              transform: {
                size: [1, 1],
                rotation: 0,
                ...rawT,
                position: pos,
                ...(parentId ? { localPosition: localPos } : {}),
              },
            },
          };
          d.entities.push(ent);
          if (Array.isArray(node.children) && node.children.length > 0) {
            const childIds = node.children.map((ch) => insertNode(ch, id, pos));
            d.relationships.push({ parent: id, children: childIds });
          }
          return id;
        };
        insertNode(p, null, [0, 0]);
        return d;
      });
      if (selectAfter) setSelected(makeEntitySelection([nextIdx]));
    } catch (err) {
      addLog(`Could not place prefab '${prefabName}': ${err.message}`, 'error');
    }
  }, [editingPrefab, projectId, doc.entities.length, mutateDoc, addLog]);

  // Linked Prefab Instance operations (Revert / Apply / Unpack)
  const revertPrefabInstance = useCallback(async (entityIndex) => {
    const ent = doc.entities[entityIndex];
    if (!ent?.prefabRef) return;
    try {
      const data = await editorApi.getAsset(projectId, 'prefabs', ent.prefabRef);
      const src = JSON.parse(data.content)?.prefab || {};
      const keepPos = ent.components?.transform?.position || [0, 0];
      mutateDoc((d) => {
        const cur = d.entities[entityIndex];
        if (!cur) return d;
        const nextComps = structuredClone(src.components || {});
        nextComps.transform = { size: [1, 1], rotation: 0, ...(nextComps.transform || {}), position: keepPos };
        d.entities[entityIndex] = {
          ...cur,
          category: src.category || 'Environment',
          components: nextComps,
        };
        return d;
      });
      showToast(`Reverted '${ent.name}' to prefab '${ent.prefabRef}'`);
    } catch (err) {
      addLog(`Could not revert prefab: ${err.message}`, 'error');
    }
  }, [doc.entities, projectId, mutateDoc, showToast, addLog]);

  const applyPrefabInstance = useCallback(async (entityIndex) => {
    const ent = doc.entities[entityIndex];
    if (!ent?.prefabRef) return null;
    const prefabName = ent.prefabRef;
    try {
      const existingData = await editorApi.getAsset(projectId, 'prefabs', prefabName);
      const existingParsed = JSON.parse(existingData.content) || {};
      const existingPrefab = existingParsed.prefab || {};
      const nextComps = structuredClone(ent.components || {});
      if (nextComps.transform) nextComps.transform.position = [0, 0];
      const updatedPrefab = {
        ...existingPrefab,
        category: ent.category || 'Environment',
        components: nextComps,
      };
      await editorApi.updateAsset(projectId, 'prefabs', prefabName, {
        content: JSON.stringify({ version: 1, prefab: updatedPrefab }, null, 2),
      });
      // Sync sibling linked instances in the current scene (preserving each instance's position & name)
      let synced = 0;
      mutateDoc((d) => {
        d.entities.forEach((other, idx) => {
          if (idx === entityIndex || other.prefabRef !== prefabName) return;
          const keepPos = other.components?.transform?.position || [0, 0];
          const syncedComps = structuredClone(nextComps);
          if (syncedComps.transform) syncedComps.transform.position = keepPos;
          d.entities[idx] = { ...other, category: updatedPrefab.category, components: syncedComps };
          synced++;
        });
        return d;
      });
      addLog(`Applied changes to prefab '${prefabName}'${synced ? ` and synced ${synced} sibling instance(s)` : ''}`, 'info');
      showToast(`Applied to prefab '${prefabName}'`);
      return updatedPrefab;
    } catch (err) {
      addLog(`Could not apply to prefab '${prefabName}': ${err.message}`, 'error');
      return null;
    }
  }, [doc.entities, projectId, mutateDoc, addLog, showToast]);

  const unpackPrefabInstance = useCallback((entityIndex) => {
    mutateDoc((d) => {
      if (d.entities[entityIndex]) delete d.entities[entityIndex].prefabRef;
      return d;
    });
    showToast('Unpacked prefab instance');
  }, [mutateDoc, showToast]);

  // Game server controls & .spack backup
  const handleServerAction = useCallback(async (action) => {
    setServerBusy(true);
    try {
      const res = action === 'start'
        ? await editorApi.startServer(projectId)
        : action === 'stop'
          ? await editorApi.stopServer(projectId)
          : await editorApi.restartServer(projectId);
      if (res?.server) {
        setServerStatus(res.server);
        setJoinAddress(res.server.address ?? null);
        lastAddressRef.current = res.server.address ?? null;
      }
      if (action === 'stop') {
        setLiveWatch(false);
        setLiveSnapshot(null);
        setConnectedClients([]);
      }
      const verb = action === 'start' ? 'Started' : action === 'stop' ? 'Stopped' : 'Restarted';
      showToast(`${verb} game server`);
      addLog(`${verb} game server`, 'info');
    } catch (err) {
      addLog(`Server ${action} failed: ${err.message}`, 'error');
      showToast(`Server ${action} failed`, 'error');
    } finally {
      setServerBusy(false);
    }
  }, [projectId, showToast, addLog]);

  const refreshClientsAndBans = useCallback(async () => {
    setPlayersBusy(true);
    try {
      const data = await editorApi.getServerClients(projectId);
      if (Array.isArray(data?.clients)) setConnectedClients(data.clients);
      if (Array.isArray(data?.bans)) setBannedClients(data.bans);
    } catch (err) {
      addLog(`Failed to load clients: ${err.message}`, 'error');
    } finally {
      setPlayersBusy(false);
    }
  }, [projectId, addLog]);

  const handleKickClient = useCallback(async (client) => {
    setPlayersBusy(true);
    try {
      await editorApi.kickClient(projectId, client.peerId);
      setConnectedClients((prev) => prev.filter((c) => c.peerId !== client.peerId));
      showToast(`Kicked ${client.name || 'player'}`);
      addLog(`Kicked ${client.name || 'player'} (#${client.peerId})`, 'info');
    } catch (err) {
      addLog(`Kick failed: ${err.message}`, 'error');
    } finally {
      setPlayersBusy(false);
    }
  }, [projectId, showToast, addLog]);

  const handleBanClient = useCallback(async (client) => {
    setPlayersBusy(true);
    try {
      const res = await editorApi.banClient(projectId, {
        peerId: client.peerId,
        ip: client.ip,
        playerName: client.name,
        reason: 'Banned by host',
      });
      if (Array.isArray(res?.bans)) setBannedClients(res.bans);
      setConnectedClients((prev) => prev.filter((c) => c.ip !== client.ip && c.peerId !== client.peerId));
      showToast(`Banned ${client.name || client.ip}`);
      addLog(`Banned ${client.name || 'player'} (${client.ip})`, 'info');
    } catch (err) {
      addLog(`Ban failed: ${err.message}`, 'error');
    } finally {
      setPlayersBusy(false);
    }
  }, [projectId, showToast, addLog]);

  const handleUnbanClient = useCallback(async (ban) => {
    setPlayersBusy(true);
    try {
      const res = await editorApi.unbanClient(projectId, ban.id);
      if (Array.isArray(res?.bans)) setBannedClients(res.bans);
      showToast(`Unbanned ${ban.ip}`);
      addLog(`Unbanned ${ban.ip}`, 'info');
    } catch (err) {
      addLog(`Unban failed: ${err.message}`, 'error');
    } finally {
      setPlayersBusy(false);
    }
  }, [projectId, showToast, addLog]);

  const handleDownloadBackup = useCallback(async () => {
    try {
      await editorApi.downloadBackup(projectId, projectName || projectId);
      showToast('Downloaded .spack project backup');
    } catch (err) {
      addLog(`Backup failed: ${err.message}`, 'error');
      showToast('Backup download failed', 'error');
    }
  }, [projectId, projectName, showToast, addLog]);

  // Persist folder layout (assetTree) in project settings
  const updateAssetTree = useCallback(async (nextTree) => {
    setSettings((prev) => ({ ...prev, assetTree: nextTree }));
    try {
      await editorApi.saveSettings(projectId, { assetTree: nextTree });
    } catch (err) {
      addLog(`Could not save folder layout: ${err.message}`, 'error');
    }
  }, [projectId, addLog]);

  const placeAssetInCurrentFolder = useCallback((kind, name) => {
    if (!assetFolder) return;
    const prev = settings.assetTree || { folders: [], placements: {} };
    const nextTree = {
      folders: prev.folders || [],
      placements: { ...(prev.placements || {}), [`${kind}:${name}`]: assetFolder },
    };
    updateAssetTree(nextTree);
  }, [assetFolder, settings.assetTree, updateAssetTree]);

  // Asset & Scene Rename / Duplicate / Find References / Safe Delete
  const handleRenameAsset = useCallback(async (type, oldName, newName) => {
    try {
      const res = await editorApi.renameAsset(projectId, type, oldName, newName);
      if (type === 'prefabs' && editingPrefab === oldName) setEditingPrefab(res.name);
      if (type === 'scripts' && activeScript === oldName) setActiveScript(res.name);
      await refreshWorkspace(false);
      if (res.updatedRefs > 0 && !editingPrefab) {
        await loadSceneByNameRaw(currentScene);
      }
      showToast(`Renamed '${oldName}' → '${res.name}'${res.updatedRefs ? ` (${res.updatedRefs} refs updated)` : ''}`);
      addLog(`Renamed ${type}/${oldName} to ${res.name}${res.updatedRefs ? ` (updated ${res.updatedRefs} reference(s))` : ''}`, 'info');
    } catch (err) {
      addLog(`Rename failed: ${err.message}`, 'error');
      showToast(err.message, 'error');
    }
  }, [projectId, editingPrefab, activeScript, currentScene, refreshWorkspace, loadSceneByNameRaw, showToast, addLog]);

  const handleDuplicateAsset = useCallback(async (type, name) => {
    try {
      const res = await editorApi.duplicateAsset(projectId, type, name);
      placeAssetInCurrentFolder(type, res.name);
      await refreshWorkspace(false);
      showToast(`Duplicated '${name}' → '${res.name}'`);
    } catch (err) {
      addLog(`Duplicate failed: ${err.message}`, 'error');
      showToast(err.message, 'error');
    }
  }, [projectId, placeAssetInCurrentFolder, refreshWorkspace, showToast, addLog]);

  const handleFindReferences = useCallback(async (type, name) => {
    try {
      const data = await editorApi.getAssetReferences(projectId, type, name);
      if (!data.count) {
        showToast(`No references found for '${name}'`);
        addLog(`Find References: '${name}' is not referenced by any scene or prefab.`, 'info');
        return;
      }
      const lines = data.references.slice(0, 12).map((r) => `• ${r.kind} "${r.name}" → ${r.entityName}`);
      const more = data.count > 12 ? `\n...and ${data.count - 12} more.` : '';
      setConfirmModal({
        title: `References to "${name}" (${data.count})`,
        message: `${lines.join('\n')}${more}`,
        confirmLabel: 'Done',
        cancelLabel: null,
        onConfirm: () => {},
      });
    } catch (err) {
      addLog(`Find References failed: ${err.message}`, 'error');
    }
  }, [projectId, showToast, addLog]);

  const handleDeleteAssetSafe = useCallback(async (type, name) => {
    let refSummary = '';
    if (type === 'prefabs' || type === 'scripts' || type === 'objects') {
      try {
        const data = await editorApi.getAssetReferences(projectId, type, name);
        if (data.count > 0) {
          const sample = data.references.slice(0, 4).map((r) => `${r.name} (${r.entityName})`).join(', ');
          refSummary = `\n\nWarning: Used in ${data.count} place${data.count === 1 ? '' : 's'}: ${sample}${data.count > 4 ? '...' : ''}.`;
        }
      } catch { /* ignore */ }
    }
    setConfirmModal({
      title: `Delete ${type.slice(0, -1)}`,
      message: `Permanently delete "${name}"?${refSummary}`,
      confirmLabel: 'Delete',
      confirmDanger: true,
      onConfirm: async () => {
        try {
          await editorApi.deleteAsset(projectId, type, name);
          if (type === 'prefabs' && editingPrefab === name) loadSceneByNameRaw(currentScene);
          if (type === 'scripts' && activeScript === name) setActiveScript(null);
          await refreshWorkspace(false);
          addLog(`Deleted ${type}/${name}`, 'info');
        } catch (err) {
          addLog(`Delete failed: ${err.message}`, 'error');
        }
      },
    });
  }, [projectId, editingPrefab, activeScript, currentScene, loadSceneByNameRaw, refreshWorkspace, addLog]);

  const handleRenameScene = useCallback(async (sceneName, newName) => {
    try {
      const res = await editorApi.renameScene(projectId, sceneName, newName);
      if (currentScene === sceneName) setCurrentScene(res.name);
      await refreshWorkspace(false);
      showToast(`Renamed ${sceneName}.scene → ${res.name}.scene`);
    } catch (err) {
      addLog(`Scene rename failed: ${err.message}`, 'error');
      showToast(err.message, 'error');
    }
  }, [projectId, currentScene, refreshWorkspace, showToast, addLog]);

  const handleDuplicateScene = useCallback(async (sceneName) => {
    try {
      const res = await editorApi.duplicateScene(projectId, sceneName);
      await refreshWorkspace(false);
      showToast(`Duplicated ${sceneName}.scene → ${res.name}.scene`);
    } catch (err) {
      addLog(`Scene duplicate failed: ${err.message}`, 'error');
      showToast(err.message, 'error');
    }
  }, [projectId, refreshWorkspace, showToast, addLog]);

  const handleDeleteScenePrompt = useCallback((name) => {
    if (name === 'main') return;
    setConfirmModal({
      title: 'Delete Scene',
      message: `Permanently delete "${name}.scene"? This cannot be undone.`,
      confirmLabel: 'Delete Scene',
      confirmDanger: true,
      onConfirm: async () => {
        try {
          await editorApi.deleteScene(projectId, name);
          await refreshWorkspace(false);
          if (currentScene === name) loadSceneByNameRaw('main');
          addLog(`Deleted scene '${name}.scene'`, 'info');
        } catch (err) {
          addLog(`Could not delete scene: ${err.message}`, 'error');
        }
      },
    });
  }, [projectId, currentScene, refreshWorkspace, loadSceneByNameRaw, addLog]);

  const placeSpriteInScene = useCallback((objectId, worldPos = [0, 0], selectAfter = true) => {
    const nextIdx = doc.entities.length;
    const autoSize = getSpriteAutoSize(objectId);
    mutateDoc((d) => {
      d.entities.push({
        editorId: `sprite_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        name: objectId.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        category: 'Environment',
        components: {
          transform: { position: worldPos, size: autoSize, rotation: 0 },
          sprite: { objectId, frameIndex: 0, layer: 'Foreground' },
        },
      });
      return d;
    });
    if (selectAfter) setSelected(makeEntitySelection([nextIdx]));
  }, [doc.entities.length, getSpriteAutoSize, mutateDoc]);

  // Tile / Stamp Paint Brush handlers
  const handlePaintAt = useCallback((worldPos) => {
    if (!brushAsset || editingPrefab) return;
    // Prevent stacking identical entity at the exact same snapped cell
    const existsHere = doc.entities.some((e) => {
      const p = e.components?.transform?.position;
      if (!p) return false;
      const close = Math.abs(p[0] - worldPos[0]) < 0.05 && Math.abs(p[1] - worldPos[1]) < 0.05;
      if (!close) return false;
      if (brushAsset.kind === 'sprite') return e.components?.sprite?.objectId === brushAsset.name;
      return true;
    });
    if (existsHere) return;

    if (brushAsset.kind === 'prefab') {
      placePrefabInScene(brushAsset.name, worldPos, false);
    } else {
      const tileSize = Math.max(0.25, gridStep || 1);
      mutateDoc((d) => {
        d.entities.push({
          editorId: `tile_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          name: brushAsset.name.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          category: 'Ground',
          components: {
            transform: { position: worldPos, size: [tileSize, tileSize], rotation: 0 },
            sprite: { objectId: brushAsset.name, frameIndex: 0, layer: 'Background' },
            collider: { autoBounds: true, isTrigger: false },
            rigidbody: { bodyType: 'Static' },
          },
        });
        return d;
      });
    }
  }, [brushAsset, editingPrefab, doc.entities, gridStep, mutateDoc, placePrefabInScene]);

  const handleEraseAt = useCallback((worldPos) => {
    if (editingPrefab) return;
    const hitIdx = doc.entities.findIndex((e) => {
      if (e._locked || e._hidden) return false;
      const t = e.components?.transform;
      if (!t) return false;
      const p = t.position || [0, 0];
      const s = t.size || [1, 1];
      return (
        worldPos[0] >= p[0] - s[0] / 2 &&
        worldPos[0] <= p[0] + s[0] / 2 &&
        worldPos[1] >= p[1] - s[1] / 2 &&
        worldPos[1] <= p[1] + s[1] / 2
      );
    });
    if (hitIdx !== -1) {
      mutateDoc((d) => deleteEntitySubtrees(d, [hitIdx], editingPrefab));
    }
  }, [doc.entities, editingPrefab, mutateDoc]);

  const addProjectCategory = useCallback(async (name) => {
    const existing = settings.categories || DEFAULT_CATEGORIES;
    if (existing.includes(name)) return;
    const next = [...existing, name];
    setSettings((prev) => ({ ...prev, categories: next }));
    try {
      const saved = await editorApi.saveSettings(projectId, { categories: next });
      setSettings((prev) => ({ ...prev, categories: saved.categories || next }));
      addLog(`Added category '${name}'`, 'info');
    } catch (err) {
      addLog(`Could not save category: ${err.message}`, 'error');
    }
  }, [projectId, settings.categories, addLog]);

  // Upload one or more images and automatically wire up spritesheet + animation + object
  const uploadAndCreateSprite = useCallback(async (file, skipRefresh = false) => {
    try {
      const uploaded = await editorApi.uploadTexture(projectId, file);
      const name = uploaded.name;
      const imgUrl = await editorApi.fetchTextureBlobUrl(projectId, name);
      let w = 32;
      let h = 32;
      if (imgUrl) {
        await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => { w = img.naturalWidth || 32; h = img.naturalHeight || 32; resolve(); };
          img.onerror = resolve;
          img.src = imgUrl;
        });
        URL.revokeObjectURL(imgUrl);
      }
      const ensureAsset = async (type, body) => {
        try { await editorApi.createAsset(projectId, type, body); }
        catch (err) { if (err.status !== 409) throw err; }
      };
      await ensureAsset('spritesheets', { name, texture: name, width: w, height: h, cols: 1, rows: 1 });
      await ensureAsset('animations', { name, clips: [{ name: 'idle', frames: [{ frame: 0, duration: 1.0 }] }] });
      await ensureAsset('objects', { name, spritesheet: name, animations: name });
      placeAssetInCurrentFolder('objects', name);
      if (!skipRefresh) await refreshWorkspace(false);
      addLog(`Uploaded sprite '${name}' (${w}x${h})`, 'info');
      return name;
    } catch (err) {
      addLog(`Image upload failed: ${err.message}`, 'error');
      return null;
    }
  }, [projectId, placeAssetInCurrentFolder, refreshWorkspace, addLog]);

  const uploadBatchSprites = useCallback(async (files) => {
    const list = Array.from(files || []);
    if (list.length === 0) return;
    let okCount = 0;
    for (const file of list) {
      const res = await uploadAndCreateSprite(file, true);
      if (res) okCount++;
    }
    await refreshWorkspace(false);
    if (okCount > 0) showToast(`Imported ${okCount} ${okCount === 1 ? 'sprite' : 'sprites'}`);
  }, [uploadAndCreateSprite, refreshWorkspace, showToast]);

  const createSpriteFromTexture = useCallback(async (texName) => {
    try {
      const imgUrl = spriteCache.getTextureUrl(texName);
      let w = 32;
      let h = 32;
      if (imgUrl) {
        await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => { w = img.naturalWidth || 32; h = img.naturalHeight || 32; resolve(); };
          img.onerror = resolve;
          img.src = imgUrl;
        });
      }
      const ensure = async (type, body) => {
        try { await editorApi.createAsset(projectId, type, body); }
        catch (err) { if (err.status !== 409) throw err; }
      };
      await ensure('spritesheets', { name: texName, texture: texName, width: w, height: h, cols: 1, rows: 1 });
      await ensure('animations', { name: texName, clips: [{ name: 'idle', frames: [{ frame: 0, duration: 1.0 }] }] });
      await ensure('objects', { name: texName, spritesheet: texName, animations: texName });
      await refreshWorkspace(false);
      addLog(`Created sprite '${texName}' from texture`, 'info');
    } catch (err) {
      addLog(`Failed to create sprite: ${err.message}`, 'error');
    }
  }, [projectId, spriteCache, refreshWorkspace, addLog]);

  // Global keyboard shortcuts (Unity-familiar!)
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;

      if (e.key === 'F1') {
        e.preventDefault();
        setDocsOpen((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (!scriptEditorOpen && !pixelModal) {
          e.preventDefault();
          handleSave();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (pixelModal) return;
        if (paletteOpen) setPaletteOpen(false);
        else if (docsOpen) setDocsOpen(false);
        else if (confirmModal) setConfirmModal(null);
        else if (createModal) setCreateModal(null);
        else if (spriteModal) setSpriteModal(null);
        else if (shortcutsOpen) setShortcutsOpen(false);
        else if (settingsModal) setSettingsModal(null);
        else if (scriptEditorOpen) setScriptEditorOpen(false);
        else if (editCollider) setEditCollider(false);
        else if (tool === 'brush') setTool('move');
        return;
      }

      if (inInput || scriptEditorOpen || paletteOpen || confirmModal || createModal || spriteModal || pixelModal || settingsModal) return;

      const key = e.key.toLowerCase();

      if ((e.ctrlKey || e.metaKey) && key === 'z') {
        e.preventDefault();
        if (isViewerRef.current) return;
        docBroadcastRef.current = 'sync';
        if (e.shiftKey) history.redo();
        else history.undo();
        setDirty(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'y') {
        e.preventDefault();
        if (isViewerRef.current) return;
        docBroadcastRef.current = 'sync';
        history.redo();
        setDirty(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'd' && selectedIndices.length > 0) {
        e.preventDefault();
        duplicateEntities(selectedIndices);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'c' && selectedIndices.length > 0) {
        e.preventDefault();
        handleCopySelected();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'v' && !uiMode) {
        e.preventDefault();
        handlePaste();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && key === 'a' && !uiMode && doc.entities.length > 0) {
        e.preventDefault();
        const all = doc.entities.map((ent, idx) => (!ent._locked && !ent._hidden ? idx : -1)).filter((i) => i >= 0);
        if (all.length > 0) setSelected(makeEntitySelection(all));
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (e.key === 'F2' && selectedIndices.length === 1) {
        e.preventDefault();
        setRenameTrigger((n) => n + 1);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        if (selected.type === 'entity' && selectedIndices.length > 0) {
          e.preventDefault();
          deleteEntities(selectedIndices);
        } else if (selected.type === 'ui' && selected.path) {
          e.preventDefault();
          mutateDoc((d) => { deleteUiAtPath(d.ui, selected.path); return d; });
          setSelected(null);
        }
        return;
      }

      // Unity Q/W/E/R/B tool switching (when no Ctrl/Meta/Alt held)
      if (!e.ctrlKey && !e.metaKey && !e.altKey) {
        if (key === 'q') { setTool('hand'); return; }
        if (key === 'w') { setTool('move'); return; }
        if (key === 'e') { setTool('rotate'); return; }
        if (key === 'r') { setTool('scale'); return; }
        if (key === 'b' && !editingPrefab && !uiMode) { setTool('brush'); return; }

        if (key === 'f' && selectedIndices.length > 0) {
          const pts = selectedIndices
            .map((i) => doc.entities[i]?.components?.transform)
            .filter(Boolean);
          if (pts.length > 0) {
            const avgX = pts.reduce((a, t) => a + (t.position?.[0] || 0), 0) / pts.length;
            const avgY = pts.reduce((a, t) => a + (t.position?.[1] || 0), 0) / pts.length;
            const maxDim = Math.max(...pts.map((t) => Math.max(t.size?.[0] || 1, t.size?.[1] || 1)), 1);
            const zoom = Math.max(16, Math.min(120, 260 / maxDim));
            setCamera({ x: avgX, y: avgY, zoom });
          }
          return;
        }

        // Arrow-key nudging
        if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key) && selectedIndices.length > 0) {
          e.preventDefault();
          const step = e.shiftKey ? 0.1 : (snapEnabled ? gridStep : 0.25);
          const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
          const dy = key === 'arrowup' ? step : key === 'arrowdown' ? -step : 0;
          const roots = topLevelIndices(doc, selectedIndices);
          mutateDoc((d) => {
            for (const idx of roots) {
              if (!d.entities[idx]?._locked) translateSubtree(d, idx, dx, dy);
            }
            return d;
          }, `nudge:${selectedIndices.join(',')}`);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleSave, history, selected, selectedIndices, duplicateEntities, deleteEntities,
    handleCopySelected, handlePaste, mutateDoc, doc, scriptEditorOpen, paletteOpen, docsOpen, createModal,
    shortcutsOpen, settingsModal, confirmModal, spriteModal, pixelModal, editCollider, tool,
    editingPrefab, uiMode, snapEnabled, gridStep,
  ]);

  // Command Palette items (Ctrl+K)
  const paletteItems = useMemo(() => {
    const list = [
      { id: 'act:save', group: 'Action', label: editingPrefab ? `Save Prefab (${editingPrefab})` : `Save Scene (${currentScene}.scene)`, shortcut: 'Ctrl+S', run: handleSave },
      { id: 'act:watch', group: 'Action', label: liveWatch ? 'Disable Live Watch Mode' : 'Enable Live Watch Mode', detail: 'Stream live multiplayer entities', run: () => setLiveWatch((v) => !v) },
      { id: 'act:anim', group: 'Action', label: gizmos.animate ? 'Stop Viewport Animation Preview' : 'Preview Sprite Animations in Viewport', run: () => setGizmos((g) => ({ ...g, animate: !g.animate })) },
      { id: 'act:srv_restart', group: 'Action', label: 'Restart Game Server', run: () => handleServerAction('restart') },
      { id: 'act:srv_toggle', group: 'Action', label: serverStatus?.running ? 'Stop Game Server' : 'Start Game Server', run: () => handleServerAction(serverStatus?.running ? 'stop' : 'start') },
      { id: 'act:scripts', group: 'Action', label: 'Open Python Script Editor', run: () => setScriptEditorOpen(true) },
      { id: 'act:pixel', group: 'Action', label: 'Draw New Pixel Sprite (Pixel Studio)', detail: 'Create or animate pixel art sprites', run: () => setPixelModal({}) },
      { id: 'act:settings', group: 'Action', label: 'Open Project Settings & Physics Layers', run: () => openSettings('general') },
      { id: 'act:share', group: 'Action', label: 'Share Project, Join Link & Collaborators', run: () => openSettings('share') },
      { id: 'act:mcp', group: 'Action', label: 'Connect AI Agent (MCP & API Keys)', detail: 'Generate shw_ keys for Cursor, Claude Code, Antigravity', run: () => openSettings('mcp') },
      { id: 'act:pkg_export', group: 'Action', label: 'Export Shareable .spack Package...', run: () => openSettings('packages', 'export') },
      { id: 'act:pkg_import', group: 'Action', label: 'Import .spack Package into Project...', run: () => openSettings('packages', 'import') },
      { id: 'act:player', group: 'Action', label: 'Edit Player Prefab', run: openPlayerPrefab },
      { id: 'act:backup', group: 'Action', label: 'Download .spack Project Backup', run: handleDownloadBackup },
      { id: 'act:ui', group: 'Action', label: uiMode ? 'Switch to World Mode' : 'Switch to UI Canvas Mode', run: () => { setUiMode((u) => !u); setSelected(null); } },
      { id: 'act:brush', group: 'Action', label: tool === 'brush' ? 'Exit Tile Paint Brush' : 'Toggle Tile / Stamp Paint Brush', shortcut: 'B', run: () => setTool((t) => (t === 'brush' ? 'move' : 'brush')) },
      { id: 'act:shortcuts', group: 'Action', label: 'Show Keyboard Shortcuts', shortcut: '?', run: () => setShortcutsOpen(true) },
      { id: 'act:docs', group: 'Action', label: 'Open Live Help Documentation', shortcut: 'F1', run: () => setDocsOpen(true) },
    ];
    (doc.entities || []).forEach((ent, idx) => {
      list.push({
        id: `ent:${idx}`,
        group: 'Entity',
        label: ent.name || `Entity ${idx + 1}`,
        detail: ent.prefabRef ? `Prefab: ${ent.prefabRef}` : ent.category,
        run: () => {
          setUiMode(false);
          setSelected(makeEntitySelection([idx]));
          const p = ent.components?.transform?.position;
          if (p) setCamera((c) => ({ ...c, x: p[0], y: p[1] }));
        },
      });
    });
    (scenes || []).forEach((s) => {
      list.push({
        id: `scene:${s}`,
        group: 'Scene',
        label: `${s}.scene`,
        detail: s === currentScene && !editingPrefab ? 'Active' : 'Open scene',
        run: () => loadSceneByName(s),
      });
    });
    (assets.prefabs || []).forEach((p) => {
      list.push({
        id: `prefab:${p}`,
        group: 'Prefab',
        label: p,
        detail: 'Open in Prefab Mode',
        run: () => openPrefab(p),
      });
    });
    (assets.scripts || []).forEach((s) => {
      list.push({
        id: `script:${s}`,
        group: 'Script',
        label: s,
        detail: 'Edit Python script',
        run: () => { setActiveScript(s); setScriptEditorOpen(true); },
      });
    });
    DOCS_ENTRIES.forEach((d) => {
      list.push({
        id: `doc:${d.id}`,
        group: 'Docs',
        label: d.title,
        detail: d.subtitle,
        keywords: d.summary,
        run: () => openDocs(d.id, null),
      });
    });
    return list;
  }, [
    editingPrefab, currentScene, handleSave, liveWatch, gizmos.animate, handleServerAction,
    serverStatus?.running, openPlayerPrefab, handleDownloadBackup, uiMode, tool,
    doc.entities, scenes, assets.prefabs, assets.scripts, loadSceneByName, openPrefab, openDocs, openSettings,
  ]);

  const spawnPosition = doc.settings?.spawnPosition || [0, 0];

  return (
    <div
      className={`ed-shell ${resizing ? 'is-resizing' : ''}`}
      style={{
        '--ed-left-w': `${leftW}px`,
        '--ed-right-w': `${rightW}px`,
        '--ed-bottom-h': `${bottomH}px`,
      }}
    >
      <EditorToolbar
        projectName={projectName}
        onNavigateBack={() => guardUnsaved('returning to Projects', () => navigate('/dashboard'))}
        scenes={scenes}
        currentScene={currentScene}
        onSceneChange={loadSceneByName}
        onCreateScene={async (name) => {
          try {
            const res = await editorApi.createScene(projectId, name, EMPTY_SCENE);
            await refreshWorkspace(false);
            loadSceneByName(res.name);
            addLog(`Created scene '${res.name}.scene'`, 'info');
          } catch (err) {
            addLog(`Could not create scene: ${err.message}`, 'error');
          }
        }}
        onDeleteScene={handleDeleteScenePrompt}
        editingPrefab={editingPrefab}
        onClosePrefab={() => guardUnsaved('returning to the scene', () => loadSceneByNameRaw(currentScene))}
        dirty={dirty}
        saveStatus={saveStatus}
        onSave={handleSave}
        canUndo={!isViewer && history.canUndo}
        canRedo={!isViewer && history.canRedo}
        onUndo={() => {
          if (isViewer) return;
          docBroadcastRef.current = 'sync';
          history.undo();
          setDirty(true);
        }}
        onRedo={() => {
          if (isViewer) return;
          docBroadcastRef.current = 'sync';
          history.redo();
          setDirty(true);
        }}
        tool={tool}
        onToolChange={setTool}
        snapEnabled={snapEnabled}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        gridStep={gridStep}
        onGridStepChange={setGridStep}
        gizmos={gizmos}
        onToggleGizmo={(key) => setGizmos((g) => ({ ...g, [key]: !g[key] }))}
        brushAsset={brushAsset}
        onBrushAssetChange={setBrushAsset}
        assets={assets}
        uiMode={uiMode}
        onToggleUiMode={() => { setUiMode((u) => !u); setSelected(null); }}
        onQuickAdd={(kind) => addQuickEntity(kind, [Math.round(camera.x), Math.round(camera.y)])}
        onOpenSettings={() => openSettings('general')}
        onOpenPlayerPrefab={openPlayerPrefab}
        onToggleScriptEditor={() => setScriptEditorOpen((v) => !v)}
        scriptEditorOpen={scriptEditorOpen}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenDocs={() => setDocsOpen((v) => !v)}
        docsOpen={docsOpen}
        connected={connected}
        joinAddress={joinAddress}
        serverStatus={serverStatus}
        serverBusy={serverBusy}
        onServerAction={handleServerAction}
        liveWatch={liveWatch}
        onToggleLiveWatch={() => setLiveWatch((v) => !v)}
        connectedClients={connectedClients}
        bannedClients={bannedClients}
        playersBusy={playersBusy}
        onRefreshClients={refreshClientsAndBans}
        onKickClient={handleKickClient}
        onBanClient={handleBanClient}
        onUnbanClient={handleUnbanClient}
        role={projectRole}
        collabPeers={collabPeers}
        selfSocketId={selfSocketId}
      />

      <SceneHierarchy
        editingPrefab={editingPrefab}
        collabPeers={collabPeers}
        entityLocks={entityLocks}
        selfSocketId={selfSocketId}
        currentScene={currentScene}
        defaultPlayerPrefab={settings.defaultPlayerPrefab}
        sceneCamera={doc.camera}
        spawnPosition={spawnPosition}
        entities={doc.entities}
        relationships={doc.relationships}
        uiElements={doc.ui}
        uiMode={uiMode}
        selected={selected}
        renameTrigger={renameTrigger}
        onSelect={setSelected}
        onAddEntity={() => addQuickEntity('entity', [Math.round(camera.x), Math.round(camera.y)])}
        onAddChild={addChildEntity}
        onRenameEntity={(index, name) => {
          mutateDoc((d) => {
            if (d.entities[index]) d.entities[index].name = name;
            return d;
          });
        }}
        onToggleHidden={(index) => {
          mutateDoc((d) => {
            if (d.entities[index]) d.entities[index]._hidden = !d.entities[index]._hidden;
            return d;
          });
        }}
        onToggleLocked={(index) => {
          mutateDoc((d) => {
            if (d.entities[index]) d.entities[index]._locked = !d.entities[index]._locked;
            return d;
          });
        }}
        onDuplicate={(idxOrArr) => duplicateEntities(Array.isArray(idxOrArr) ? idxOrArr : [idxOrArr])}
        onDelete={(idxOrArr) => deleteEntities(Array.isArray(idxOrArr) ? idxOrArr : [idxOrArr])}
        onParent={reparentEntity}
        onSaveAsPrefab={(index) => {
          const ent = doc.entities[index];
          const suggested = (ent?.name || 'prefab').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          setCreateModal({ mode: 'save-prefab', defaultName: suggested || 'new_prefab', entityIndex: index });
        }}
        onEditPlayerPrefab={openPlayerPrefab}
        onAddUi={() => addQuickEntity('ui_panel')}
        onAddUiChild={addUiChild}
        onDeleteUi={(path) => {
          mutateDoc((d) => { deleteUiAtPath(d.ui, path); return d; });
          setSelected(null);
        }}
      />

      <div
        className="ed-resizer-v"
        style={{ gridArea: 'left', justifySelf: 'end' }}
        onMouseDown={() => setResizing('left')}
      />

      <main className="ed-viewport-wrap" aria-label="Scene Viewport">
        <SceneViewport
          entities={doc.entities}
          relationships={doc.relationships}
          uiElements={doc.ui}
          sceneCamera={doc.camera}
          sceneLighting={doc.lighting}
          spawnPosition={spawnPosition}
          selected={selected}
          onSelect={setSelected}
          onCaptureUndo={() => history.captureSnapshot()}
          onEntityTransform={(index, patch) => {
            mutateDocLive((d) => {
              const ent = d.entities[index];
              if (!ent) return d;
              ent.components = ent.components || {};
              const prevPos = ent.components.transform?.position || [0, 0];
              if (patch.position) {
                const dx = patch.position[0] - prevPos[0];
                const dy = patch.position[1] - prevPos[1];
                translateSubtree(d, index, dx, dy);
              }
              const { position: _ignoredPos, ...rest } = patch;
              if (Object.keys(rest).length > 0) {
                ent.components.transform = { ...(ent.components.transform || {}), ...rest };
              }
              return d;
            });
          }}
          onMoveEntities={(indices, origPositionsMap, dx, dy) => {
            mutateDocLive((d) => {
              const roots = topLevelIndices(d, indices);
              for (const idx of roots) {
                const ent = d.entities[idx];
                const orig = origPositionsMap.get(idx);
                if (!ent || !orig || ent._locked) continue;
                const cur = ent.components?.transform?.position || [0, 0];
                const targetX = orig[0] + dx;
                const targetY = orig[1] + dy;
                translateSubtree(d, idx, targetX - cur[0], targetY - cur[1]);
              }
              return d;
            });
          }}
          onDuplicateDrag={(indices) => {
            let created = [];
            history.captureSnapshot();
            mutateDocLive((d) => {
              created = duplicateEntitySubtrees(d, indices, editingPrefab, [0, 0]);
              return d;
            });
            if (created.length > 0) setSelected(makeEntitySelection(created));
            return created;
          }}
          onEntityColliderChange={(index, patch) => {
            mutateDocLive((d) => {
              const ent = d.entities[index];
              if (!ent) return d;
              ent.components = ent.components || {};
              ent.components.collider = { ...(ent.components.collider || {}), autoBounds: false, ...patch };
              return d;
            });
          }}
          onEntityRaycastChange={(index, rayIndex, patch) => {
            mutateDocLive((d) => {
              const ent = d.entities[index];
              if (!ent) return d;
              ent.components = ent.components || {};
              const list = [];
              if (Array.isArray(ent.components.raycasts)) list.push(...ent.components.raycasts);
              if (ent.components.raycast && typeof ent.components.raycast === 'object') {
                list.push(ent.components.raycast);
                delete ent.components.raycast;
              }
              if (list[rayIndex]) {
                list[rayIndex] = { ...list[rayIndex], ...patch };
                ent.components.raycasts = list;
              }
              return d;
            });
          }}
          onSceneCameraTransform={(patch) => {
            mutateDocLive((d) => {
              d.camera = { position: [0, 0], scale: 1, ...(d.camera || {}), ...patch };
              return d;
            });
          }}
          onSpawnTransform={(pos) => {
            mutateDocLive((d) => {
              d.settings = { ...(d.settings || {}), spawnPosition: pos };
              return d;
            });
          }}
          onUiTransform={(path, patch) => {
            mutateDocLive((d) => {
              const visit = (list, p) => {
                if (p.length === 1) {
                  if (list[p[0]]) list[p[0]] = { ...list[p[0]], ...patch };
                } else if (list[p[0]]?.children) {
                  visit(list[p[0]].children, p.slice(1));
                }
              };
              visit(d.ui, path);
              return d;
            });
          }}
          onDropAsset={(payload, worldPos) => {
            if (payload.kind === 'prefab') placePrefabInScene(payload.name, worldPos);
            else if (payload.kind === 'sprite') placeSpriteInScene(payload.name, worldPos);
          }}
          onPaintAt={handlePaintAt}
          onEraseAt={handleEraseAt}
          onContextAdd={(kind, worldPos) => addQuickEntity(kind, worldPos)}
          onPasteAt={(worldPos) => handlePaste(worldPos)}
          camera={camera}
          onCameraChange={setCamera}
          uiMode={uiMode}
          tool={tool}
          brushAsset={brushAsset}
          editCollider={editCollider}
          tilemapPaint={tilemapPaint}
          onTilemapPaintCell={(entityIndex, col, row, tileId) => {
            mutateDocLive((d) => {
              const ent = d.entities[entityIndex];
              const tm = ent?.components?.tilemap;
              if (!tm) return d;
              const width = Math.max(1, Math.min(256, Math.round(Number(tm.width) || 24)));
              const height = Math.max(1, Math.min(256, Math.round(Number(tm.height) || 12)));
              if (col < 0 || row < 0 || col >= width || row >= height) return d;
              if (!Array.isArray(tm.tiles) || tm.tiles.length !== width * height) {
                const next = new Array(width * height).fill(-1);
                if (Array.isArray(tm.tiles)) {
                  for (let i = 0; i < Math.min(tm.tiles.length, next.length); i++) next[i] = tm.tiles[i];
                }
                tm.tiles = next;
              }
              const idx = row * width + col;
              if (tm.tiles[idx] === tileId) return d;
              tm.tiles[idx] = tileId;
              return d;
            });
          }}
          snapEnabled={snapEnabled}
          gridStep={gridStep}
          gizmos={gizmos}
          liveWatch={liveWatch}
          liveSnapshot={liveSnapshot}
          spriteCache={spriteCache}
          editingPrefab={editingPrefab}
          readOnly={isViewer}
          currentScene={currentScene}
          collabPeers={collabPeers}
          collabCursors={collabCursors}
          entityLocks={entityLocks}
          selfSocketId={selfSocketId}
          onCursorMove={(x, y) => sendCursor(projectId, currentScene, x, y)}
          onLockEntity={(editorId) => lockEntity(projectId, currentScene, editorId)}
          onUnlockEntity={(editorId) => unlockEntity(projectId, editorId || '')}
          onLockDenied={(lock, entityName) => {
            showToast(`${lock?.name || 'A collaborator'} is currently editing ${entityName}`, 'error');
          }}
        />
      </main>

      <div
        className="ed-resizer-v"
        style={{ gridArea: 'right', justifySelf: 'start', marginLeft: '-5px' }}
        onMouseDown={() => setResizing('right')}
      />

      <ComponentInspector
        projectId={projectId}
        selected={selected}
        sceneData={doc}
        scenes={scenes}
        categories={settings.categories}
        physicsLayers={settings.physicsLayers || DEFAULT_PHYSICS_LAYERS}
        assets={assets}
        spriteCache={spriteCache}
        editingPrefab={editingPrefab}
        editCollider={editCollider}
        onToggleEditCollider={() => setEditCollider((v) => !v)}
        tilemapPaint={tilemapPaint}
        onTilemapPaintChange={setTilemapPaint}
        onUpdateSceneMeta={(patch, coalesceKey = null) => mutateDoc((d) => ({ ...d, ...patch }), coalesceKey)}
        onUpdateEntity={(index, nextEntity, coalesceKey = null) => {
          mutateDoc((d) => {
            const prevPos = d.entities[index]?.components?.transform?.position || [0, 0];
            const nextPos = nextEntity.components?.transform?.position || prevPos;
            const dx = nextPos[0] - prevPos[0];
            const dy = nextPos[1] - prevPos[1];
            d.entities[index] = nextEntity;
            if (dx !== 0 || dy !== 0) {
              // Keep children in sync when editing parent Position in Inspector
              const rootPos = d.entities[index].components.transform.position;
              d.entities[index].components.transform.position = [...prevPos];
              translateSubtree(d, index, dx, dy);
              d.entities[index].components.transform.position = rootPos;
            }
            return d;
          }, coalesceKey);
        }}
        onBulkCategory={(indices, category) => {
          mutateDoc((d) => {
            for (const i of indices) {
              if (d.entities[i]) d.entities[i].category = category;
            }
            return d;
          });
        }}
        onAlign={handleAlign}
        onDuplicateSelected={() => duplicateEntities(selectedIndices)}
        onDeleteSelected={() => deleteEntities(selectedIndices)}
        onUpdateUi={(path, nextUi, coalesceKey = null) => {
          mutateDoc((d) => { setUiAtPath(d.ui, path, nextUi); return d; }, coalesceKey);
        }}
        onAddUiChild={addUiChild}
        onAddCategory={addProjectCategory}
        onSaveAsPrefab={(index) => {
          const ent = doc.entities[index];
          const suggested = (ent?.name || 'prefab').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          setCreateModal({ mode: 'save-prefab', defaultName: suggested || 'new_prefab', entityIndex: index });
        }}
        onOpenScript={(name) => {
          setActiveScript(name);
          setScriptEditorOpen(true);
        }}
        onCreateScript={() => new Promise((resolve) => {
          setCreateModal({ mode: 'script', defaultName: '', onCreated: resolve });
        })}
        onOpenPrefab={openPrefab}
        onOpenPlayerPrefab={openPlayerPrefab}
        onOpenSettings={() => openSettings('physics')}
        onOpenDocs={(docId) => openDocs(docId, null)}
        onRevertPrefab={revertPrefabInstance}
        onApplyPrefab={applyPrefabInstance}
        onUnpackPrefab={unpackPrefabInstance}
        onEditSprite={(objectId, tab = 'sheet') => setSpriteModal({ objectId, tab })}
        onOpenPixelEditor={(opts) => setPixelModal(opts || {})}
        onUploadSprite={(file) => uploadAndCreateSprite(file)}
      />

      <div
        className="ed-resizer-h"
        style={{ gridArea: 'bottom', alignSelf: 'start', marginTop: '-5px' }}
        onMouseDown={() => setResizing('bottom')}
      />

      <AssetBrowser
        projectId={projectId}
        assets={assets}
        scenes={scenes}
        currentScene={currentScene}
        editingPrefab={editingPrefab}
        defaultPlayerPrefab={settings.defaultPlayerPrefab}
        assetTree={settings.assetTree}
        currentFolder={assetFolder}
        onFolderChange={setAssetFolder}
        onUpdateAssetTree={updateAssetTree}
        spriteCache={spriteCache}
        logs={logs}
        onClearLogs={() => setLogs([])}
        onJumpToScript={(name, line) => {
          setActiveScript(name);
          setScriptJump({ name, line, ts: Date.now() });
          setScriptEditorOpen(true);
        }}
        onOpenPrefab={openPrefab}
        onCreatePrefab={() => setCreateModal({ mode: 'prefab', defaultName: '' })}
        onDeleteAsset={handleDeleteAssetSafe}
        onRenameAsset={handleRenameAsset}
        onDuplicateAsset={handleDuplicateAsset}
        onFindReferences={handleFindReferences}
        onPlacePrefab={(name) => placePrefabInScene(name, [Math.round(camera.x), Math.round(camera.y)])}
        onOpenScript={(name) => {
          setActiveScript(name);
          setScriptEditorOpen(true);
        }}
        onCreateScript={() => setCreateModal({ mode: 'script', defaultName: '' })}
        onPlaceSprite={(name) => placeSpriteInScene(name, [Math.round(camera.x), Math.round(camera.y)])}
        onEditSprite={(name) => setSpriteModal({ objectId: name, tab: 'sheet' })}
        onOpenPixelEditor={(opts) => setPixelModal(opts || {})}
        onUploadImages={uploadBatchSprites}
        onUploadAudio={async (files) => {
          let okCount = 0;
          for (const f of files) {
            try {
              const res = await editorApi.uploadAudio(projectId, f);
              if (res?.name) placeAssetInCurrentFolder('audio', res.name);
              okCount++;
            } catch (err) {
              addLog(`Audio upload failed (${f.name}): ${err.message}`, 'error');
              showToast(`Failed to upload ${f.name}: ${err.message}`, 'error');
            }
          }
          if (okCount > 0) {
            await refreshWorkspace(false);
            addLog(`Uploaded ${okCount} audio clip${okCount === 1 ? '' : 's'}`, 'info');
            showToast(`Uploaded ${okCount} audio clip${okCount === 1 ? '' : 's'}`);
          }
        }}
        onCreateSpriteFromTexture={createSpriteFromTexture}
        onDeleteAudio={(name) => {
          setConfirmModal({
            title: 'Delete Audio Clip',
            message: `Permanently delete audio clip "${name}"?`,
            confirmLabel: 'Delete',
            confirmDanger: true,
            onConfirm: async () => {
              try {
                await editorApi.deleteAudio(projectId, name);
                await refreshWorkspace(false);
                addLog(`Deleted audio '${name}'`, 'info');
              } catch (err) {
                addLog(`Delete failed: ${err.message}`, 'error');
              }
            },
          });
        }}
        onDeleteTexture={(name) => {
          setConfirmModal({
            title: 'Delete Texture',
            message: `Permanently delete texture "${name}"?`,
            confirmLabel: 'Delete',
            confirmDanger: true,
            onConfirm: async () => {
              try {
                await editorApi.deleteTexture(projectId, name);
                await refreshWorkspace(false);
                addLog(`Deleted texture '${name}'`, 'info');
              } catch (err) {
                addLog(`Delete failed: ${err.message}`, 'error');
              }
            },
          });
        }}
        onSelectScene={loadSceneByName}
        onRenameScene={handleRenameScene}
        onDuplicateScene={handleDuplicateScene}
        onDeleteScene={handleDeleteScenePrompt}
      />

      {scriptEditorOpen && (
        <ScriptEditorDrawer
          projectId={projectId}
          scripts={assets.scripts || []}
          assets={assets}
          scenes={scenes}
          activeScript={activeScript}
          jumpTo={scriptJump}
          onSelectScript={setActiveScript}
          onClose={() => setScriptEditorOpen(false)}
          onRequestConfirm={setConfirmModal}
          onCreateScript={() => setCreateModal({ mode: 'script', defaultName: '' })}
          onSaved={(savedName) => {
            refreshWorkspace(false);
            if (connected && savedName) {
              sendCollabOp(projectId, currentScene, { type: 'script_saved', scriptName: savedName });
            }
          }}
          onOpenDocs={openDocs}
          insertCodeRef={insertCodeRef}
          readOnly={isViewer}
          collabPeers={collabPeers}
          selfSocketId={selfSocketId}
          remoteScriptNotice={remoteScriptNotice}
        />
      )}

      <SettingsModal
        open={Boolean(settingsModal)}
        initialTab={settingsModal?.tab || 'general'}
        initialPackageTab={settingsModal?.pkgTab || 'export'}
        onClose={() => setSettingsModal(null)}
        projectId={projectId}
        projectName={projectName}
        role={projectRole}
        settings={settings}
        prefabs={assets.prefabs || []}
        scenes={scenes}
        assets={assets}
        joinAddress={joinAddress}
        onSaveSettings={async (next) => {
          const saved = await editorApi.saveSettings(projectId, next);
          setSettings(saved);
          addLog('Saved project settings and reloaded server', 'info');
        }}
        onRegenerateJoinCode={async () => {
          const { joinCode } = await editorApi.regenerateJoinCode(projectId);
          if (joinAddress && joinAddress.includes('/')) {
            const base = joinAddress.split('/')[0];
            setJoinAddress(`${base}/${joinCode}`);
            lastAddressRef.current = `${base}/${joinCode}`;
          }
          addLog('Generated new join code', 'info');
        }}
        onDownloadBackup={handleDownloadBackup}
        onEditPrefab={openPrefab}
        onPackageImported={async (res) => {
          await refreshWorkspace(false);
          await spriteCache.refresh();
          const impScenes = res?.imported?.scenes || [];
          if (!editingPrefab && impScenes.includes(currentScene)) {
            await loadSceneByName(currentScene);
          }
          addLog('Imported .spack package and reloaded project assets', 'info');
          showToast('Package imported into project');
        }}
      />

      <CreateAssetModal
        mode={createModal?.mode || null}
        defaultName={createModal?.defaultName || ''}
        defaultSprite={(assets.objects || [])[0] || ''}
        onClose={() => {
          createModal?.onCreated?.(null);
          setCreateModal(null);
        }}
        onSubmit={async (payload) => {
          if (createModal.mode === 'prefab') {
            await editorApi.createAsset(projectId, 'prefabs', payload);
            placeAssetInCurrentFolder('prefabs', payload.name);
            await refreshWorkspace(false);
            openPrefab(payload.name);
            addLog(`Created prefab '${payload.name}'`, 'info');
          } else if (createModal.mode === 'script') {
            await editorApi.createAsset(projectId, 'scripts', { name: payload.name, content: payload.content });
            placeAssetInCurrentFolder('scripts', payload.name);
            await refreshWorkspace(false);
            setActiveScript(payload.name);
            setScriptEditorOpen(true);
            createModal.onCreated?.({ name: payload.name, className: payload.className });
            addLog(`Created script 'scripts/${payload.name}'`, 'info');
          } else if (createModal.mode === 'save-prefab') {
            const ent = doc.entities[createModal.entityIndex];
            if (!ent) return;
            // Recursively build nested prefab tree from the chosen entity
            const buildSub = (e) => {
              const childIds = (doc.relationships || []).find((r) => r.parent === e.editorId)?.children || [];
              const children = childIds
                .map((cid) => doc.entities.find((x) => x.editorId === cid))
                .filter(Boolean)
                .map(buildSub);
              return {
                name: e.name,
                category: e.category || 'Environment',
                components: e.components || {},
                ...(children.length > 0 ? { children } : {}),
              };
            };
            const prefabJson = { version: 1, prefab: buildSub(ent) };
            const content = JSON.stringify(prefabJson, null, 2);
            try {
              await editorApi.createAsset(projectId, 'prefabs', { name: payload.name, content });
            } catch (err) {
              if (err.status === 409) {
                await editorApi.updateAsset(projectId, 'prefabs', payload.name, { content });
              } else {
                throw err;
              }
            }
            await refreshWorkspace(false);
            mutateDoc((d) => {
              if (d.entities[createModal.entityIndex]) {
                d.entities[createModal.entityIndex].prefabRef = payload.name;
              }
              return d;
            });
            addLog(`Saved prefab '${payload.name}'`, 'info');
            showToast(`Saved & linked prefab '${payload.name}'`);
          }
        }}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} items={paletteItems} />

      <DocsDrawer
        open={docsOpen}
        target={docsTarget}
        onClose={() => setDocsOpen(false)}
        onInsertCode={scriptEditorOpen ? (code) => {
          if (insertCodeRef.current) {
            insertCodeRef.current(code);
            showToast('Inserted example into active script');
          }
        } : null}
      />

      <SpriteAnimModal
        open={Boolean(spriteModal)}
        objectId={spriteModal?.objectId || ''}
        initialTab={spriteModal?.tab || 'sheet'}
        projectId={projectId}
        onClose={() => setSpriteModal(null)}
        onEditPixels={(objId) => {
          setSpriteModal(null);
          setPixelModal({ objectId: objId });
        }}
        onSaved={async () => {
          await refreshWorkspace(false);
          await spriteCache.refresh();
        }}
      />

      <PixelEditorModal
        open={Boolean(pixelModal)}
        projectId={projectId}
        initialObjectId={pixelModal?.objectId || ''}
        initialTextureName={pixelModal?.textureName || ''}
        onClose={() => setPixelModal(null)}
        onSaved={async (savedName) => {
          placeAssetInCurrentFolder('objects', savedName);
          await refreshWorkspace(false);
          await spriteCache.refresh();
          pixelModal?.onSavedAssign?.(savedName);
          addLog(`Saved pixel sprite '${savedName}'`, 'info');
          showToast(`Saved sprite '${savedName}'`);
        }}
      />

      <ConfirmModal config={confirmModal} onClose={() => setConfirmModal(null)} />

      {toast && (
        <div className={`ed-toast is-${toast.kind}`} role="status" aria-live="polite">
          {toast.text}
        </div>
      )}
    </div>
  );
}
