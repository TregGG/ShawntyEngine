import { useState, useCallback, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { getToken } from '../api';
import { useSocket } from '../hooks/useSocket';
import { editorApi } from '../editor/editorApi';
import { useHistory } from '../editor/useHistory';
import { useSpriteCache } from '../editor/useSpriteCache';
import EditorToolbar from '../editor/EditorToolbar';
import SceneViewport from '../editor/SceneViewport';
import SceneHierarchy from '../editor/SceneHierarchy';
import ComponentInspector from '../editor/ComponentInspector';
import AssetBrowser from '../editor/AssetBrowser';
import ScriptEditorDrawer from '../editor/ScriptEditorDrawer';
import SettingsModal from '../editor/SettingsModal';
import CreateAssetModal from '../editor/CreateAssetModal';
import ShortcutsModal from '../editor/ShortcutsModal';
import '../editor/editor.css';

const EMPTY_SCENE = {
  camera: { position: [0, 0], scale: 1 },
  settings: { playerPrefab: '' },
  entities: [],
  relationships: [],
  ui: [],
};

function normalizeScene(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    camera: s.camera || { position: [0, 0], scale: 1 },
    settings: s.settings || { playerPrefab: '' },
    entities: Array.isArray(s.entities) ? s.entities : [],
    relationships: Array.isArray(s.relationships) ? s.relationships : [],
    ui: Array.isArray(s.ui) ? s.ui : [],
  };
}

// Convert prefab JSON { version: 1, prefab: { name, category, components, children } }
// into the same { entities, relationships } shape used by the Viewport/Hierarchy/Inspector.
function prefabToDoc(prefabJson) {
  const root = prefabJson?.prefab || {};
  const rootId = root.editorId || 'prefab_root';
  const rootEntity = {
    editorId: rootId,
    name: root.name || 'Prefab',
    category: root.category || 'Environment',
    components: {
      transform: { position: [0, 0], size: [1, 1], rotation: 0 },
      ...(root.components || {}),
    },
  };
  const entities = [rootEntity];
  const childIds = [];
  for (let i = 0; i < (root.children || []).length; i++) {
    const ch = root.children[i];
    const cid = ch.editorId || `prefab_child_${i}`;
    childIds.push(cid);
    entities.push({
      editorId: cid,
      name: ch.name || `Child ${i + 1}`,
      category: ch.category || 'Environment',
      components: {
        transform: { position: [0, 0], localPosition: [0, 0], size: [1, 1], rotation: 0 },
        ...(ch.components || {}),
      },
    });
  }
  return {
    camera: { position: [0, 0], scale: 1 },
    settings: {},
    entities,
    relationships: childIds.length > 0 ? [{ parent: rootId, children: childIds }] : [],
    ui: [],
  };
}

function docToPrefab(doc) {
  const root = doc.entities[0] || { name: 'Prefab', category: 'Environment', components: { transform: { position: [0, 0], size: [1, 1], rotation: 0 } } };
  const children = doc.entities.slice(1).map((c) => ({
    name: c.name,
    category: c.category || 'Environment',
    components: c.components || {},
  }));
  const prefab = {
    name: root.name,
    category: root.category || 'Environment',
    components: root.components || {},
  };
  if (children.length > 0) prefab.children = children;
  return { version: 1, prefab };
}

export default function Editor() {
  const { projectId } = useParams();
  const navigate = useNavigate();

  const [projectName, setProjectName] = useState('');
  const [settings, setSettings] = useState({
    defaultPlayerPrefab: 'player',
    initialScene: 'main',
    categories: ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'],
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

  const [selected, setSelected] = useState(null); // { type: 'scene'|'entity'|'ui', index? }
  const [uiMode, setUiMode] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 44 });

  // Drawers & modals
  const [scriptEditorOpen, setScriptEditorOpen] = useState(false);
  const [activeScript, setActiveScript] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [createModal, setCreateModal] = useState(null); // { mode, defaultName, entityIndex? }

  // Resizable panel layout
  const [leftW, setLeftW] = useState(250);
  const [rightW, setRightW] = useState(310);
  const [bottomH, setBottomH] = useState(220);
  const [resizing, setResizing] = useState(null);

  // Server logs & live join address
  const [logs, setLogs] = useState([]);
  const [joinAddress, setJoinAddress] = useState(null);
  const lastAddressRef = useRef(null);

  const addLog = useCallback((message, level = 'log') => {
    setLogs((prev) => [...prev.slice(-499), { timestamp: Date.now(), message, level }]);
  }, []);

  const spriteCache = useSpriteCache(projectId, assets);

  // Socket connection for live game server status + logs
  const { connected, joinProject, sendUpdate } = useSocket(null, {
    onAddress: (address) => {
      if (address === lastAddressRef.current) return;
      lastAddressRef.current = address;
      setJoinAddress(address);
      addLog(
        address
          ? `Game server running. Join with: ${address}`
          : 'Game server stopped. Save to start it again.',
        'info'
      );
    },
    onGameLog: ({ level, message }) => addLog(message, level),
    onError: (message) => addLog(message || 'Connection error', 'error'),
  });

  useEffect(() => {
    if (connected && projectId) {
      joinProject(projectId, getToken() || '');
    }
  }, [connected, projectId, joinProject]);

  // Bootstrap workspace
  const resetHistory = history.reset;
  const refreshWorkspace = useCallback(async (loadMainScene = false) => {
    try {
      const ws = await editorApi.getWorkspace(projectId);
      setProjectName(ws.name);
      setSettings(ws.settings);
      setScenes(ws.scenes);
      setAssets(ws.assets);
      if (loadMainScene) {
        const scene = normalizeScene(ws.mainScene);
        resetHistory(scene);
        setDirty(false);
        setSelected(scene.entities.length > 0 ? { type: 'entity', index: 0 } : { type: 'camera' });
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
      else if (resizing === 'right') setRightW(Math.max(240, Math.min(520, window.innerWidth - e.clientX)));
      else if (resizing === 'bottom') setBottomH(Math.max(120, Math.min(480, window.innerHeight - e.clientY)));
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
  const mutateDoc = useCallback((fn) => {
    history.commit((prev) => fn(structuredClone(prev)));
    setDirty(true);
  }, [history]);

  const mutateDocLive = useCallback((fn) => {
    history.replace((prev) => fn(structuredClone(prev)));
    setDirty(true);
  }, [history]);

  // Scene & Prefab switching
  const loadSceneByName = useCallback(async (name) => {
    try {
      const data = await editorApi.getScene(projectId, name);
      const scene = normalizeScene(data.scene);
      setEditingPrefab(null);
      setCurrentScene(name);
      history.reset(scene);
      setDirty(false);
      setSelected(scene.entities.length > 0 ? { type: 'entity', index: 0 } : { type: 'camera' });
      setCamera({ x: scene.camera?.position?.[0] || 0, y: scene.camera?.position?.[1] || 0, zoom: 44 });
    } catch (err) {
      addLog(`Could not open scene '${name}': ${err.message}`, 'error');
    }
  }, [projectId, history, addLog]);

  const openPrefab = useCallback(async (prefabName) => {
    try {
      const data = await editorApi.getAsset(projectId, 'prefabs', prefabName);
      const parsed = JSON.parse(data.content);
      const pDoc = prefabToDoc(parsed);
      setEditingPrefab(prefabName);
      setUiMode(false);
      history.reset(pDoc);
      setDirty(false);
      setSelected({ type: 'entity', index: 0 });
      setCamera({ x: 0, y: 0, zoom: 64 });
      addLog(`Editing prefab '${prefabName}'`, 'info');
    } catch (err) {
      addLog(`Could not open prefab '${prefabName}': ${err.message}`, 'error');
    }
  }, [projectId, history, addLog]);

  const openPlayerPrefab = useCallback(async () => {
    const target = settings.defaultPlayerPrefab || 'player';
    if ((assets.prefabs || []).includes(target)) {
      openPrefab(target);
      return;
    }
    // If project has no player prefab yet, create a starter one and open it!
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
      openPrefab(target);
    } catch (err) {
      addLog(`Could not create player prefab: ${err.message}`, 'error');
    }
  }, [settings.defaultPlayerPrefab, assets, projectId, refreshWorkspace, openPrefab, addLog]);

  // Save handler (works for both Scene Mode and Prefab Mode)
  const handleSave = useCallback(async () => {
    setSaveStatus('saving');
    try {
      if (editingPrefab) {
        const prefabJson = docToPrefab(doc);
        await editorApi.updateAsset(projectId, 'prefabs', editingPrefab, {
          content: JSON.stringify(prefabJson, null, 2),
        });
        addLog(`Saved prefab '${editingPrefab}' and reloaded game server`, 'info');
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
        if (ok) addLog(`Saved ${currentScene}.scene and reloaded game server`, 'info');
      }
      setDirty(false);
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus(null), 1800);
    } catch (err) {
      addLog(`Save failed: ${err.message}`, 'error');
      setSaveStatus('error');
      setTimeout(() => setSaveStatus(null), 3000);
    }
  }, [editingPrefab, doc, projectId, connected, sendUpdate, currentScene, addLog]);

  // Entity CRUD
  const addQuickEntity = useCallback((kind, position = [0, 0]) => {
    const firstObj = (assets.objects || [])[0] || '';
    const groundObj = (assets.objects || []).includes('ground_2') ? 'ground_2' : firstObj;

    if (kind.startsWith('ui_')) {
      const typeMap = { ui_panel: 'Panel', ui_text: 'Text', ui_button: 'Button', ui_input: 'Input' };
      const uiType = typeMap[kind] || 'Panel';
      const el = {
        editorId: `ui_${Date.now()}`,
        name: `${uiType} ${(doc.ui || []).length + 1}`,
        type: uiType,
        position: [120, 120],
        size: uiType === 'Panel' ? [320, 200] : [200, 44],
        active: true,
        backgroundColor: uiType === 'Text' ? [0, 0, 0, 0] : [0.16, 0.18, 0.28, 0.9],
        ...(uiType !== 'Panel' ? { text: uiType === 'Button' ? 'Play' : uiType, textColor: [1, 1, 1] } : {}),
        ...(uiType === 'Button' ? { action: '', actionTarget: '' } : {}),
      };
      mutateDoc((d) => {
        d.ui.push(el);
        return d;
      });
      setSelected({ type: 'ui', index: (doc.ui || []).length });
      return;
    }

    const baseId = `ent_${Date.now()}`;
    let entity;
    if (kind === 'platform') {
      entity = {
        editorId: baseId,
        name: 'Platform',
        category: 'Environment',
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
      }
      return d;
    });
    setSelected({ type: 'entity', index: nextIdx });
  }, [assets.objects, doc.entities.length, doc.ui, editingPrefab, mutateDoc]);

  const addChildEntity = useCallback((parentIndex) => {
    const nextIdx = doc.entities.length;
    mutateDoc((d) => {
      const parent = d.entities[parentIndex];
      if (!parent) return d;
      if (!parent.editorId) parent.editorId = `ent_${Date.now()}_p`;
      const pPos = parent.components?.transform?.position || [0, 0];
      const child = {
        editorId: `ent_${Date.now()}`,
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
    setSelected({ type: 'entity', index: nextIdx });
  }, [doc.entities.length, mutateDoc]);

  const duplicateEntity = useCallback((index) => {
    if (editingPrefab && index === 0) return;
    mutateDoc((d) => {
      const orig = d.entities[index];
      if (!orig) return d;
      const clone = structuredClone(orig);
      clone.editorId = `${orig.editorId || 'ent'}_copy_${Date.now()}`;
      clone.name = `${orig.name} (Copy)`;
      if (clone.components?.transform?.position) {
        clone.components.transform.position = [
          clone.components.transform.position[0] + 1,
          clone.components.transform.position[1],
        ];
      }
      d.entities.splice(index + 1, 0, clone);
      return d;
    });
    setSelected({ type: 'entity', index: index + 1 });
  }, [editingPrefab, mutateDoc]);

  const deleteEntity = useCallback((index) => {
    if (editingPrefab && index === 0) return;
    mutateDoc((d) => {
      const ent = d.entities[index];
      if (!ent) return d;
      d.entities.splice(index, 1);
      d.relationships = (d.relationships || [])
        .map((rel) => ({ ...rel, children: (rel.children || []).filter((id) => id !== ent.editorId) }))
        .filter((rel) => rel.parent !== ent.editorId && rel.children.length > 0);
      return d;
    });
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
      return d;
    });
  }, [editingPrefab, mutateDoc]);

  // Place a Prefab or Sprite into the current scene at worldPos
  const placePrefabInScene = useCallback(async (prefabName, worldPos = [0, 1]) => {
    if (editingPrefab) {
      addLog('Exit Prefab mode first to place a prefab into a scene.', 'info');
      return;
    }
    try {
      const data = await editorApi.getAsset(projectId, 'prefabs', prefabName);
      const parsed = JSON.parse(data.content);
      const p = parsed.prefab || {};
      const nextIdx = doc.entities.length;
      const rootId = `${prefabName}_${Date.now()}`;
      const newEntity = {
        editorId: rootId,
        name: p.name || prefabName,
        category: p.category || 'Environment',
        components: {
          ...structuredClone(p.components || {}),
          transform: {
            size: [1, 1],
            rotation: 0,
            ...(p.components?.transform || {}),
            position: worldPos,
          },
        },
      };
      mutateDoc((d) => {
        d.entities.push(newEntity);
        const childIds = [];
        for (let i = 0; i < (p.children || []).length; i++) {
          const ch = p.children[i];
          const cid = `${rootId}_c${i}`;
          childIds.push(cid);
          const lpos = ch.components?.transform?.localPosition || [0, 0];
          d.entities.push({
            editorId: cid,
            name: ch.name || `Child ${i + 1}`,
            category: ch.category || 'Environment',
            components: {
              ...structuredClone(ch.components || {}),
              transform: {
                size: [1, 1],
                rotation: 0,
                ...(ch.components?.transform || {}),
                localPosition: lpos,
                position: [worldPos[0] + lpos[0], worldPos[1] + lpos[1]],
              },
            },
          });
        }
        if (childIds.length > 0) d.relationships.push({ parent: rootId, children: childIds });
        return d;
      });
      setSelected({ type: 'entity', index: nextIdx });
    } catch (err) {
      addLog(`Could not place prefab '${prefabName}': ${err.message}`, 'error');
    }
  }, [editingPrefab, projectId, doc.entities.length, mutateDoc, addLog]);

  const placeSpriteInScene = useCallback((objectId, worldPos = [0, 0]) => {
    const nextIdx = doc.entities.length;
    mutateDoc((d) => {
      d.entities.push({
        editorId: `sprite_${Date.now()}`,
        name: objectId.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        category: 'Environment',
        components: {
          transform: { position: worldPos, size: [1, 1], rotation: 0 },
          sprite: { objectId, frameIndex: 0, layer: 'Foreground' },
        },
      });
      return d;
    });
    setSelected({ type: 'entity', index: nextIdx });
  }, [doc.entities.length, mutateDoc]);

  const addProjectCategory = useCallback(async (name) => {
    const existing = settings.categories || ['Environment', 'Ground', 'Player', 'Enemy', 'Projectile'];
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

  // Upload image and automatically wire up spritesheet + animation + object so it's immediately usable!
  const uploadAndCreateSprite = useCallback(async (file) => {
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
      await refreshWorkspace(false);
      addLog(`Uploaded sprite '${name}' (${w}x${h})`, 'info');
      return name;
    } catch (err) {
      addLog(`Image upload failed: ${err.message}`, 'error');
      return null;
    }
  }, [projectId, placeAssetInCurrentFolder, refreshWorkspace, addLog]);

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

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e) => {
      const tag = e.target.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target.isContentEditable;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        if (!scriptEditorOpen) {
          e.preventDefault();
          handleSave();
        }
        return;
      }

      if (e.key === 'Escape') {
        if (createModal) setCreateModal(null);
        else if (shortcutsOpen) setShortcutsOpen(false);
        else if (settingsOpen) setSettingsOpen(false);
        else if (scriptEditorOpen) setScriptEditorOpen(false);
        return;
      }

      if (inInput || scriptEditorOpen) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) history.redo();
        else history.undo();
        setDirty(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        history.redo();
        setDirty(true);
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd' && selected?.type === 'entity') {
        e.preventDefault();
        duplicateEntity(selected.index);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        if (selected.type === 'entity') {
          e.preventDefault();
          deleteEntity(selected.index);
        } else if (selected.type === 'ui') {
          e.preventDefault();
          mutateDoc((d) => { d.ui.splice(selected.index, 1); return d; });
          setSelected(null);
        }
        return;
      }
      if (e.key.toLowerCase() === 'f' && selected?.type === 'entity') {
        const ent = doc.entities[selected.index];
        const t = ent?.components?.transform;
        if (t?.position) {
          const zoom = Math.max(16, Math.min(120, 260 / Math.max(t.size?.[0] || 1, t.size?.[1] || 1, 1)));
          setCamera({ x: t.position[0], y: t.position[1], zoom });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, history, selected, duplicateEntity, deleteEntity, mutateDoc, doc.entities, scriptEditorOpen, createModal, shortcutsOpen, settingsOpen]);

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
        onDeleteScene={async (name) => {
          if (name === 'main') return;
          if (!window.confirm(`Delete scene "${name}.scene"?`)) return;
          try {
            await editorApi.deleteScene(projectId, name);
            await refreshWorkspace(false);
            loadSceneByName('main');
            addLog(`Deleted scene '${name}.scene'`, 'info');
          } catch (err) {
            addLog(`Could not delete scene: ${err.message}`, 'error');
          }
        }}
        editingPrefab={editingPrefab}
        onClosePrefab={() => loadSceneByName(currentScene)}
        dirty={dirty}
        saveStatus={saveStatus}
        onSave={handleSave}
        canUndo={history.canUndo}
        canRedo={history.canRedo}
        onUndo={() => { history.undo(); setDirty(true); }}
        onRedo={() => { history.redo(); setDirty(true); }}
        snapEnabled={snapEnabled}
        onToggleSnap={() => setSnapEnabled((s) => !s)}
        uiMode={uiMode}
        onToggleUiMode={() => { setUiMode((u) => !u); setSelected(null); }}
        onQuickAdd={(kind) => addQuickEntity(kind, [Math.round(camera.x), Math.round(camera.y)])}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenPlayerPrefab={openPlayerPrefab}
        onToggleScriptEditor={() => setScriptEditorOpen((v) => !v)}
        scriptEditorOpen={scriptEditorOpen}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        connected={connected}
        joinAddress={joinAddress}
      />

      <SceneHierarchy
        editingPrefab={editingPrefab}
        defaultPlayerPrefab={settings.defaultPlayerPrefab}
        sceneCamera={doc.camera}
        entities={doc.entities}
        relationships={doc.relationships}
        uiElements={doc.ui}
        uiMode={uiMode}
        selected={selected}
        onSelect={setSelected}
        onAddEntity={() => addQuickEntity('entity', [Math.round(camera.x), Math.round(camera.y)])}
        onAddChild={addChildEntity}
        onDuplicate={duplicateEntity}
        onDelete={deleteEntity}
        onParent={reparentEntity}
        onSaveAsPrefab={(index) => {
          const ent = doc.entities[index];
          const suggested = (ent?.name || 'prefab').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
          setCreateModal({ mode: 'save-prefab', defaultName: suggested || 'new_prefab', entityIndex: index });
        }}
        onEditPlayerPrefab={openPlayerPrefab}
        onAddUi={() => addQuickEntity('ui_panel')}
        onDeleteUi={(idx) => {
          mutateDoc((d) => { d.ui.splice(idx, 1); return d; });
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
          uiElements={doc.ui}
          sceneCamera={doc.camera}
          selected={selected}
          onSelect={setSelected}
          onDragStart={() => history.captureSnapshot()}
          onEntityTransform={(index, patch) => {
            mutateDocLive((d) => {
              const ent = d.entities[index];
              if (!ent) return d;
              ent.components = ent.components || {};
              ent.components.transform = { ...(ent.components.transform || {}), ...patch };
              return d;
            });
          }}
          onSceneCameraTransform={(patch) => {
            mutateDocLive((d) => {
              d.camera = { position: [0, 0], scale: 1, ...(d.camera || {}), ...patch };
              return d;
            });
          }}
          onUiTransform={(index, patch) => {
            mutateDocLive((d) => {
              if (d.ui[index]) d.ui[index] = { ...d.ui[index], ...patch };
              return d;
            });
          }}
          onDropAsset={(payload, worldPos) => {
            if (payload.kind === 'prefab') placePrefabInScene(payload.name, worldPos);
            else if (payload.kind === 'sprite') placeSpriteInScene(payload.name, worldPos);
          }}
          camera={camera}
          onCameraChange={setCamera}
          uiMode={uiMode}
          snapEnabled={snapEnabled}
          spriteCache={spriteCache}
          editingPrefab={editingPrefab}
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
        assets={assets}
        spriteCache={spriteCache}
        editingPrefab={editingPrefab}
        onUpdateSceneMeta={(patch) => mutateDoc((d) => ({ ...d, ...patch }))}
        onUpdateEntity={(index, nextEntity) => mutateDoc((d) => { d.entities[index] = nextEntity; return d; })}
        onUpdateUi={(index, nextUi) => mutateDoc((d) => { d.ui[index] = nextUi; return d; })}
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
        onUploadSprite={uploadAndCreateSprite}
      />

      <div
        className="ed-resizer-h"
        style={{ gridArea: 'bottom', alignSelf: 'start', marginTop: '-5px' }}
        onMouseDown={() => setResizing('bottom')}
      />

      <AssetBrowser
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
        onOpenPrefab={openPrefab}
        onCreatePrefab={() => setCreateModal({ mode: 'prefab', defaultName: '' })}
        onDeleteAsset={async (type, name) => {
          if (!window.confirm(`Delete ${type.slice(0, -1)} "${name}"?`)) return;
          try {
            await editorApi.deleteAsset(projectId, type, name);
            if (type === 'prefabs' && editingPrefab === name) loadSceneByName(currentScene);
            if (type === 'scripts' && activeScript === name) setActiveScript(null);
            await refreshWorkspace(false);
            addLog(`Deleted ${type}/${name}`, 'info');
          } catch (err) {
            addLog(`Delete failed: ${err.message}`, 'error');
          }
        }}
        onPlacePrefab={(name) => placePrefabInScene(name, [Math.round(camera.x), Math.round(camera.y)])}
        onOpenScript={(name) => {
          setActiveScript(name);
          setScriptEditorOpen(true);
        }}
        onCreateScript={() => setCreateModal({ mode: 'script', defaultName: '' })}
        onPlaceSprite={(name) => placeSpriteInScene(name, [Math.round(camera.x), Math.round(camera.y)])}
        onUploadImage={uploadAndCreateSprite}
        onCreateSpriteFromTexture={createSpriteFromTexture}
        onDeleteTexture={async (name) => {
          if (!window.confirm(`Delete texture "${name}"?`)) return;
          try {
            await editorApi.deleteTexture(projectId, name);
            await refreshWorkspace(false);
            addLog(`Deleted texture '${name}'`, 'info');
          } catch (err) {
            addLog(`Delete failed: ${err.message}`, 'error');
          }
        }}
        onSelectScene={loadSceneByName}
      />

      {scriptEditorOpen && (
        <ScriptEditorDrawer
          projectId={projectId}
          scripts={assets.scripts || []}
          activeScript={activeScript}
          onSelectScript={setActiveScript}
          onClose={() => setScriptEditorOpen(false)}
          onCreateScript={() => setCreateModal({ mode: 'script', defaultName: '' })}
          onSaved={() => refreshWorkspace(false)}
        />
      )}

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        prefabs={assets.prefabs || []}
        scenes={scenes}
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
        onEditPrefab={openPrefab}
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
            const childIds = (doc.relationships || []).find((r) => r.parent === ent.editorId)?.children || [];
            const children = childIds
              .map((cid) => doc.entities.find((e) => e.editorId === cid))
              .filter(Boolean)
              .map((c) => ({ name: c.name, category: c.category || 'Environment', components: c.components || {} }));
            const prefabJson = {
              version: 1,
              prefab: {
                name: ent.name,
                category: ent.category || 'Environment',
                components: ent.components || {},
                ...(children.length > 0 ? { children } : {}),
              },
            };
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
            addLog(`Saved prefab '${payload.name}'`, 'info');
          }
        }}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
    </div>
  );
}
