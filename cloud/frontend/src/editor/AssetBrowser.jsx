import { useState, useRef, useMemo, useEffect } from 'react';
import {
  Folder,
  FolderOpen,
  FolderPlus,
  Terminal,
  Box,
  Code2,
  Image as ImageIcon,
  Layers,
  Plus,
  Upload,
  Trash2,
  Pencil,
  Search,
  Sparkles,
  AlertCircle,
  Info,
  Eraser,
  ChevronRight,
  ChevronDown,
  ArrowUp,
  X,
  ArrowDownToLine,
  Combine,
  ExternalLink,
  Copy,
  Link2,
  Volume2,
  Play,
  Square as StopIcon,
  Palette,
} from 'lucide-react';
import { editorApi } from './editorApi';

const DEFAULT_FOLDERS = ['Prefabs', 'Scripts', 'Sprites', 'Textures', 'Audio', 'Scenes'];

const DEFAULT_FOLDER_FOR_KIND = {
  prefabs: 'Prefabs',
  scripts: 'Scripts',
  objects: 'Sprites',
  textures: 'Textures',
  audio: 'Audio',
  scenes: 'Scenes',
};

const IMAGE_EXT_RE = /\.(png|jpg|jpeg|webp|gif|tga|bmp)$/i;
const AUDIO_EXT_RE = /\.(wav|mp3|flac)$/i;

function normalizeTree(raw) {
  const customFolders = Array.isArray(raw?.folders) ? raw.folders : [];
  const allFolders = [...new Set([...DEFAULT_FOLDERS, ...customFolders])];
  const placements = raw?.placements && typeof raw.placements === 'object' ? { ...raw.placements } : {};
  return { folders: allFolders, placements };
}

function parentOf(folderPath) {
  const idx = folderPath.lastIndexOf('/');
  return idx === -1 ? '' : folderPath.slice(0, idx);
}

function baseName(folderPath) {
  const idx = folderPath.lastIndexOf('/');
  return idx === -1 ? folderPath : folderPath.slice(idx + 1);
}

// Parse Python traceback or script error references like:
//   File "/project/scripts/player.py", line 14
//   scripts/mover.py:12
function extractScriptReference(message, knownScripts) {
  const text = String(message || '');
  const m1 = text.match(/([A-Za-z0-9_-]+\.py)["']?,\s*line\s+(\d+)/i);
  if (m1) {
    const file = m1[1];
    if (!knownScripts.length || knownScripts.includes(file)) {
      return { name: file, line: parseInt(m1[2], 10) };
    }
  }
  const m2 = text.match(/(?:scripts\/)?([A-Za-z0-9_-]+\.py):(\d+)/i);
  if (m2) {
    const file = m2[1];
    if (!knownScripts.length || knownScripts.includes(file)) {
      return { name: file, line: parseInt(m2[2], 10) };
    }
  }
  return null;
}

export default function AssetBrowser({
  projectId,
  assets,
  scenes,
  currentScene,
  editingPrefab,
  defaultPlayerPrefab,
  assetTree,
  currentFolder,
  onFolderChange,
  onUpdateAssetTree,
  spriteCache,
  logs,
  onClearLogs,
  onJumpToScript,
  onOpenPrefab,
  onCreatePrefab,
  onDeleteAsset,
  onRenameAsset,
  onDuplicateAsset,
  onFindReferences,
  onPlacePrefab,
  onOpenScript,
  onCreateScript,
  onPlaceSprite,
  onEditSprite,
  onOpenPixelEditor,
  onUploadImages,
  onUploadAudio,
  onCreateSpriteFromTexture,
  onDeleteTexture,
  onDeleteAudio,
  onSelectScene,
  onRenameScene,
  onDuplicateScene,
  onDeleteScene,
}) {
  const [tab, setTab] = useState('assets');
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [playingAudio, setPlayingAudio] = useState(null);
  const audioElRef = useRef(null);
  const audioUrlRef = useRef(null);
  const [osDropActive, setOsDropActive] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderError, setFolderError] = useState('');
  const [expanded, setExpanded] = useState({ '': true, Prefabs: true, Scripts: true, Sprites: true });
  const [dropTargetFolder, setDropTargetFolder] = useState(null);
  const [renamingKey, setRenamingKey] = useState(null); // e.g. 'folder:Foo' or 'prefabs:enemy'
  const [renameVal, setRenameVal] = useState('');
  const [assetMenu, setAssetMenu] = useState(null); // { x, y, kind, name, folderPath }

  // Pro Console state
  const [logFilter, setLogFilter] = useState('all'); // 'all' | 'error' | 'info' | 'log'
  const [logQuery, setLogQuery] = useState('');
  const [collapseLogs, setCollapseLogs] = useState(false);
  const [autoScroll, setAutoScroll] = useState(true);
  const consoleRef = useRef(null);
  const fileRef = useRef(null);

  const tree = useMemo(() => normalizeTree(assetTree), [assetTree]);
  const errorCount = useMemo(() => logs.filter((l) => l.level === 'error').length, [logs]);

  // Filtered + optionally collapsed Console entries
  const visibleLogs = useMemo(() => {
    const q = logQuery.trim().toLowerCase();
    const filtered = logs.filter((l) => {
      const lvl = l.level || 'log';
      if (logFilter !== 'all' && lvl !== logFilter) return false;
      if (q && !String(l.message || '').toLowerCase().includes(q)) return false;
      return true;
    });
    if (!collapseLogs) return filtered.map((l) => ({ ...l, count: 1 }));
    const map = new Map();
    for (const l of filtered) {
      const key = `${l.level || 'log'}::${l.message}`;
      if (map.has(key)) {
        const cur = map.get(key);
        cur.count += 1;
        cur.timestamp = l.timestamp;
      } else {
        map.set(key, { ...l, count: 1 });
      }
    }
    return [...map.values()];
  }, [logs, logFilter, logQuery, collapseLogs]);

  // Auto-scroll console when new logs arrive
  useEffect(() => {
    if (tab === 'console' && autoScroll && consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [tab, autoScroll, visibleLogs.length]);

  useEffect(() => {
    return () => {
      if (audioElRef.current) { audioElRef.current.pause(); audioElRef.current = null; }
      if (audioUrlRef.current) { URL.revokeObjectURL(audioUrlRef.current); audioUrlRef.current = null; }
    };
  }, []);

  const togglePlayAudio = async (name) => {
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (playingAudio === name) {
      setPlayingAudio(null);
      return;
    }
    if (!projectId) return;
    setPlayingAudio(name);
    try {
      const url = await editorApi.fetchAudioBlobUrl(projectId, name);
      if (!url) { setPlayingAudio(null); return; }
      audioUrlRef.current = url;
      const el = new Audio(url);
      audioElRef.current = el;
      el.onended = () => setPlayingAudio((cur) => (cur === name ? null : cur));
      el.onerror = () => setPlayingAudio((cur) => (cur === name ? null : cur));
      await el.play();
    } catch {
      setPlayingAudio(null);
    }
  };

  // Dismiss asset context menu on click outside or Escape
  useEffect(() => {
    if (!assetMenu) return;
    const onDown = () => setAssetMenu(null);
    const onKey = (e) => { if (e.key === 'Escape') setAssetMenu(null); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [assetMenu]);

  const handleRenameFolder = (oldPath, newSeg) => {
    const clean = newSeg.trim();
    if (!clean || !/^[A-Za-z0-9 _-]{1,40}$/.test(clean)) return;
    const parent = parentOf(oldPath);
    const nextPath = parent ? `${parent}/${clean}` : clean;
    if (nextPath === oldPath || tree.folders.includes(nextPath)) return;
    const nextFolders = tree.folders.map((f) => {
      if (f === oldPath) return nextPath;
      if (f.startsWith(`${oldPath}/`)) return `${nextPath}${f.slice(oldPath.length)}`;
      return f;
    });
    const nextPlacements = { ...tree.placements };
    for (const [k, v] of Object.entries(nextPlacements)) {
      if (v === oldPath) nextPlacements[k] = nextPath;
      else if (typeof v === 'string' && v.startsWith(`${oldPath}/`)) {
        nextPlacements[k] = `${nextPath}${v.slice(oldPath.length)}`;
      }
    }
    onUpdateAssetTree({ folders: nextFolders, placements: nextPlacements });
    if (currentFolder === oldPath) onFolderChange(nextPath);
    else if (currentFolder.startsWith(`${oldPath}/`)) {
      onFolderChange(`${nextPath}${currentFolder.slice(oldPath.length)}`);
    }
  };

  const commitInlineRename = async (kind, name, folderPath = null) => {
    const clean = renameVal.trim();
    setRenamingKey(null);
    if (!clean) return;
    if (kind === 'folder' && folderPath) {
      handleRenameFolder(folderPath, clean);
    } else if (kind === 'scenes' && clean !== name) {
      await onRenameScene?.(name, clean);
    } else if (kind !== 'textures' && clean !== name) {
      await onRenameAsset?.(kind, name, clean);
    }
  };

  // Flatten all project assets with their resolved folder path
  const allItems = useMemo(() => {
    const folderSet = new Set(tree.folders);
    const list = [];
    const addGroup = (kind, names) => {
      for (const name of names || []) {
        const id = `${kind}:${name}`;
        const assigned = tree.placements[id];
        const folder =
          assigned !== undefined && (assigned === '' || folderSet.has(assigned))
            ? assigned
            : DEFAULT_FOLDER_FOR_KIND[kind];
        list.push({ id, kind, name, folder });
      }
    };
    addGroup('prefabs', assets.prefabs);
    addGroup('scripts', assets.scripts);
    addGroup('objects', assets.objects);
    addGroup('textures', assets.textures);
    addGroup('audio', assets.audio);
    addGroup('scenes', scenes);
    return list;
  }, [assets, scenes, tree]);

  const subfoldersOf = useMemo(() => {
    const map = { '': [] };
    for (const f of tree.folders) {
      const p = parentOf(f);
      if (!map[p]) map[p] = [];
      map[p].push(f);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => {
        const ai = DEFAULT_FOLDERS.indexOf(a);
        const bi = DEFAULT_FOLDERS.indexOf(b);
        if (ai !== -1 && bi !== -1) return ai - bi;
        if (ai !== -1) return -1;
        if (bi !== -1) return 1;
        return a.localeCompare(b);
      });
    }
    return map;
  }, [tree.folders]);

  const countInFolder = useMemo(() => {
    const counts = {};
    for (const f of ['', ...tree.folders]) counts[f] = 0;
    for (const item of allItems) {
      counts[''] = (counts[''] || 0) + 1;
      let cur = item.folder;
      while (cur) {
        counts[cur] = (counts[cur] || 0) + 1;
        cur = parentOf(cur);
      }
    }
    return counts;
  }, [allItems, tree.folders]);

  const trimmedQ = query.trim().toLowerCase();
  const visibleFolders = trimmedQ ? [] : (subfoldersOf[currentFolder] || []);
  const visibleItems = useMemo(() => {
    if (trimmedQ) {
      return allItems.filter((it) => it.name.toLowerCase().includes(trimmedQ) || it.folder.toLowerCase().includes(trimmedQ));
    }
    return allItems.filter((it) => it.folder === currentFolder);
  }, [allItems, currentFolder, trimmedQ]);

  const uploadFiles = async (fileList) => {
    const all = Array.from(fileList || []);
    const imgs = all.filter((f) => IMAGE_EXT_RE.test(f.name));
    const auds = all.filter((f) => AUDIO_EXT_RE.test(f.name));
    if (imgs.length === 0 && auds.length === 0) return;
    setUploading(true);
    try {
      if (imgs.length > 0) await onUploadImages?.(imgs);
      if (auds.length > 0) await onUploadAudio?.(auds);
    } finally {
      setUploading(false);
    }
  };

  const handleUpload = async (e) => {
    const files = e.target.files;
    e.target.value = '';
    await uploadFiles(files);
  };

  const handleOsDragOver = (e) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!osDropActive) setOsDropActive(true);
    }
  };

  const handleOsDrop = async (e) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    setOsDropActive(false);
    await uploadFiles(e.dataTransfer.files);
  };

  const handleCreateFolder = (e) => {
    e.preventDefault();
    const raw = newFolderName.trim();
    if (!raw || !/^[A-Za-z0-9_][A-Za-z0-9_ -]{0,50}$/.test(raw)) {
      setFolderError('Use letters, numbers, spaces, _ or -');
      return;
    }
    const fullPath = currentFolder ? `${currentFolder}/${raw}` : raw;
    if (fullPath.split('/').length > 6) {
      setFolderError('Max folder depth is 6');
      return;
    }
    if (tree.folders.includes(fullPath)) {
      setFolderError('Folder already exists');
      return;
    }
    const nextTree = {
      folders: [...tree.folders, fullPath],
      placements: { ...tree.placements },
    };
    onUpdateAssetTree(nextTree);
    setExpanded((prev) => ({ ...prev, [currentFolder]: true, [fullPath]: true }));
    onFolderChange(fullPath);
    setNewFolderName('');
    setFolderError('');
    setCreatingFolder(false);
  };

  const handleDeleteFolder = (folderPath) => {
    if (DEFAULT_FOLDERS.includes(folderPath)) return;
    const parent = parentOf(folderPath);
    const nextFolders = tree.folders.filter((f) => f !== folderPath && !f.startsWith(`${folderPath}/`));
    const nextPlacements = { ...tree.placements };
    for (const [id, loc] of Object.entries(nextPlacements)) {
      if (loc === folderPath || loc.startsWith(`${folderPath}/`)) {
        if (parent) nextPlacements[id] = parent;
        else delete nextPlacements[id];
      }
    }
    onUpdateAssetTree({ folders: nextFolders, placements: nextPlacements });
    if (currentFolder === folderPath || currentFolder.startsWith(`${folderPath}/`)) {
      onFolderChange(parent);
    }
  };

  const moveAssetToFolder = (assetId, targetFolder) => {
    const nextPlacements = { ...tree.placements, [assetId]: targetFolder };
    onUpdateAssetTree({ folders: tree.folders, placements: nextPlacements });
  };

  const handleCardDragStart = (e, item) => {
    e.dataTransfer.setData('application/x-shawnty-organize', JSON.stringify({ id: item.id }));
    if (item.kind === 'prefabs' || item.kind === 'objects' || item.kind === 'scenes') {
      e.dataTransfer.setData('application/x-shawnty-asset', JSON.stringify({
        kind: item.kind === 'prefabs' ? 'prefab' : item.kind === 'objects' ? 'sprite' : 'scene',
        name: item.name,
      }));
    }
    e.dataTransfer.effectAllowed = 'copyMove';
  };

  const handleFolderDragOver = (e, folderPath) => {
    if (e.dataTransfer.types.includes('application/x-shawnty-organize')) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      if (dropTargetFolder !== folderPath) setDropTargetFolder(folderPath);
    }
  };

  const handleFolderDrop = (e, folderPath) => {
    const raw = e.dataTransfer.getData('application/x-shawnty-organize');
    setDropTargetFolder(null);
    if (!raw) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      const { id } = JSON.parse(raw);
      if (id) moveAssetToFolder(id, folderPath);
    } catch { /* ignore */ }
  };

  const renderFolderTreeNode = (folderPath, depth = 0) => {
    const children = subfoldersOf[folderPath] || [];
    const isExpanded = !!expanded[folderPath];
    const isActive = currentFolder === folderPath && !trimmedQ;
    const isDropTarget = dropTargetFolder === folderPath;
    const label = folderPath === '' ? 'Project' : baseName(folderPath);
    const count = countInFolder[folderPath] || 0;

    return (
      <div key={folderPath || '__root'}>
        <div
          className={`ed-folder-row ${isActive ? 'is-active' : ''} ${isDropTarget ? 'is-drop' : ''}`}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
          onClick={() => { setQuery(''); onFolderChange(folderPath); }}
          onDragOver={(e) => handleFolderDragOver(e, folderPath)}
          onDragLeave={() => setDropTargetFolder((cur) => (cur === folderPath ? null : cur))}
          onDrop={(e) => handleFolderDrop(e, folderPath)}
        >
          {children.length > 0 ? (
            <button
              type="button"
              className="ed-tree-caret"
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((prev) => ({ ...prev, [folderPath]: !prev[folderPath] }));
              }}
              aria-label={isExpanded ? `Collapse ${label}` : `Expand ${label}`}
            >
              {isExpanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            </button>
          ) : (
            <span className="ed-tree-caret-spacer" />
          )}
          {isActive || isExpanded ? <FolderOpen size={13} className="ed-folder-icon" /> : <Folder size={13} className="ed-folder-icon" />}
          <span className="ed-folder-label">{label}</span>
          <span className="ed-folder-count ed-mono">{count}</span>
        </div>
        {children.length > 0 && isExpanded && (
          <div>{children.map((ch) => renderFolderTreeNode(ch, depth + 1))}</div>
        )}
      </div>
    );
  };

  const crumbs = currentFolder ? currentFolder.split('/') : [];

  return (
    <section
      className={`ed-panel ed-bottom ${osDropActive ? 'is-os-drop' : ''}`}
      aria-label="Assets and Console"
      onDragOver={handleOsDragOver}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOsDropActive(false);
      }}
      onDrop={handleOsDrop}
    >
      <div className="ed-bottom-bar">
        <div className="ed-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'assets'}
            className={`ed-tab ${tab === 'assets' ? 'is-active' : ''}`}
            onClick={() => setTab('assets')}
          >
            <FolderOpen size={14} />
            <span>Assets</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'console'}
            className={`ed-tab ${tab === 'console' ? 'is-active' : ''}`}
            onClick={() => setTab('console')}
          >
            <Terminal size={14} />
            <span>Console</span>
            {errorCount > 0 && <span className="ed-badge-error">{errorCount}</span>}
          </button>
        </div>

        {tab === 'assets' ? (
          <div className="ed-bottom-actions">
            <div className="ed-search-inline">
              <Search size={12} className="ed-search-icon" />
              <input
                type="search"
                className="ed-search-input ed-search-sm"
                placeholder="Search all folders..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search assets"
              />
            </div>

            {creatingFolder ? (
              <form onSubmit={handleCreateFolder} className="ed-inline-form">
                <input
                  type="text"
                  className="ed-input ed-input-sm"
                  placeholder="Folder name"
                  value={newFolderName}
                  onChange={(e) => { setNewFolderName(e.target.value); setFolderError(''); }}
                  autoFocus
                  aria-label="New folder name"
                />
                <button type="submit" className="ed-btn ed-btn-primary ed-btn-xs">Create</button>
                <button
                  type="button"
                  className="ed-btn ed-btn-ghost ed-btn-icon"
                  onClick={() => { setCreatingFolder(false); setNewFolderName(''); setFolderError(''); }}
                  aria-label="Cancel new folder"
                >
                  <X size={13} />
                </button>
                {folderError && <span className="ed-inline-err">{folderError}</span>}
              </form>
            ) : (
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                onClick={() => setCreatingFolder(true)}
                title={`Create new folder inside ${currentFolder || 'Project'}`}
              >
                <FolderPlus size={12} />
                <span>Folder</span>
              </button>
            )}

            <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={onCreatePrefab}>
              <Plus size={12} />
              <span>Prefab</span>
            </button>
            <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={onCreateScript}>
              <Plus size={12} />
              <span>Script</span>
            </button>
            <button
              type="button"
              className="ed-btn ed-btn-secondary ed-btn-xs"
              onClick={() => onOpenPixelEditor?.({})}
              title="Open Pixel Sprite Studio to draw a new sprite or animation"
            >
              <Palette size={12} />
              <span>Draw Sprite</span>
            </button>
            <input
              ref={fileRef}
              type="file"
              multiple
              accept=".png,.jpg,.jpeg,.webp,.gif,.tga,.bmp,.wav,.mp3,.flac"
              style={{ display: 'none' }}
              onChange={handleUpload}
            />
            <button
              type="button"
              className="ed-btn ed-btn-secondary ed-btn-xs"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              title="Upload images or audio clips (.wav, .mp3, .flac) or drag files from desktop"
            >
              <Upload size={12} />
              <span>{uploading ? 'Uploading...' : 'Upload'}</span>
            </button>
          </div>
        ) : (
          <div className="ed-bottom-actions">
            <div className="ed-search-inline">
              <Search size={12} className="ed-search-icon" />
              <input
                type="search"
                className="ed-search-input ed-search-sm"
                placeholder="Filter logs..."
                value={logQuery}
                onChange={(e) => setLogQuery(e.target.value)}
                aria-label="Filter console logs"
              />
            </div>

            <div className="ed-btn-segmented" role="group" aria-label="Log level filter">
              {[
                ['all', 'All'],
                ['error', `Errors${errorCount ? ` (${errorCount})` : ''}`],
                ['info', 'Info'],
                ['log', 'Print'],
              ].map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={`ed-btn ed-btn-xs ${logFilter === id ? 'ed-btn-active' : 'ed-btn-ghost'}`}
                  onClick={() => setLogFilter(id)}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`ed-btn ed-btn-xs ${collapseLogs ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => setCollapseLogs((v) => !v)}
              title="Collapse duplicate log messages"
              aria-pressed={collapseLogs}
            >
              <Combine size={12} />
              <span>Collapse</span>
            </button>
            <button
              type="button"
              className={`ed-btn ed-btn-xs ${autoScroll ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => setAutoScroll((v) => !v)}
              title="Auto-scroll to latest log"
              aria-pressed={autoScroll}
            >
              <ArrowDownToLine size={12} />
            </button>
            <button type="button" className="ed-btn ed-btn-ghost ed-btn-xs" onClick={onClearLogs}>
              <Eraser size={12} />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>

      {osDropActive && (
        <div className="ed-os-drop-overlay">
          Drop images here to batch-import sprites into <strong>{currentFolder || 'Sprites'}</strong>
        </div>
      )}

      {tab === 'assets' ? (
        <div className="ed-assets-split">
          <nav className="ed-folder-tree" aria-label="Asset folders">
            {renderFolderTreeNode('', 0)}
          </nav>

          <div className="ed-assets-main">
            <div className="ed-breadcrumbs">
              {currentFolder && !trimmedQ && (
                <button
                  type="button"
                  className="ed-crumb-up"
                  onClick={() => onFolderChange(parentOf(currentFolder))}
                  title="Go to parent folder"
                  aria-label="Go to parent folder"
                >
                  <ArrowUp size={12} />
                </button>
              )}
              {trimmedQ ? (
                <span className="ed-crumb-search">
                  Search results for &ldquo;{query.trim()}&rdquo; ({visibleItems.length})
                </span>
              ) : (
                <>
                  <button
                    type="button"
                    className={`ed-crumb ${currentFolder === '' ? 'is-current' : ''}`}
                    onClick={() => onFolderChange('')}
                  >
                    Project
                  </button>
                  {crumbs.map((seg, i) => {
                    const path = crumbs.slice(0, i + 1).join('/');
                    const isLast = i === crumbs.length - 1;
                    return (
                      <span key={path} className="ed-crumb-wrap">
                        <ChevronRight size={11} className="ed-muted-icon" />
                        <button
                          type="button"
                          className={`ed-crumb ${isLast ? 'is-current' : ''}`}
                          onClick={() => onFolderChange(path)}
                        >
                          {seg}
                        </button>
                      </span>
                    );
                  })}
                </>
              )}
              <span className="ed-crumb-tip">Drop images from your computer to import · Drag assets onto folders or Viewport</span>
            </div>

            <div className="ed-asset-grid">
              {visibleFolders.map((folderPath) => {
                const isDefault = DEFAULT_FOLDERS.includes(folderPath);
                const count = countInFolder[folderPath] || 0;
                const isDropTarget = dropTargetFolder === folderPath;
                const fKey = `folder:${folderPath}`;
                const isRenaming = renamingKey === fKey;
                return (
                  <div
                    key={fKey}
                    className={`ed-asset-card ed-folder-card ${isDropTarget ? 'is-drop' : ''}`}
                    onClick={() => { if (!isRenaming) onFolderChange(folderPath); }}
                    onContextMenu={(e) => {
                      if (isDefault) return;
                      e.preventDefault();
                      setAssetMenu({ x: e.clientX, y: e.clientY, kind: 'folder', name: baseName(folderPath), folderPath });
                    }}
                    onDragOver={(e) => handleFolderDragOver(e, folderPath)}
                    onDragLeave={() => setDropTargetFolder((cur) => (cur === folderPath ? null : cur))}
                    onDrop={(e) => handleFolderDrop(e, folderPath)}
                  >
                    <div className="ed-asset-preview">
                      <Folder size={26} className="ed-folder-card-icon" />
                    </div>
                    <div className="ed-asset-meta">
                      {isRenaming ? (
                        <input
                          className="ed-input ed-input-sm"
                          value={renameVal}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameVal(e.target.value)}
                          onBlur={() => commitInlineRename('folder', baseName(folderPath), folderPath)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineRename('folder', baseName(folderPath), folderPath);
                            if (e.key === 'Escape') setRenamingKey(null);
                          }}
                        />
                      ) : (
                        <span className="ed-asset-name" title={baseName(folderPath)}>{baseName(folderPath)}</span>
                      )}
                      <span className="ed-asset-type">{count} {count === 1 ? 'item' : 'items'}</span>
                    </div>
                    <div className="ed-asset-actions">
                      <button
                        type="button"
                        className="ed-mini-btn"
                        onClick={(e) => { e.stopPropagation(); onFolderChange(folderPath); }}
                      >
                        <span>Open</span>
                      </button>
                      {!isDefault && (
                        <>
                          <button
                            type="button"
                            className="ed-mini-btn"
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenamingKey(fKey);
                              setRenameVal(baseName(folderPath));
                            }}
                            title="Rename folder"
                            aria-label={`Rename folder ${baseName(folderPath)}`}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            className="ed-mini-btn ed-mini-danger"
                            onClick={(e) => { e.stopPropagation(); handleDeleteFolder(folderPath); }}
                            title="Delete folder (items move to parent folder)"
                            aria-label={`Delete folder ${baseName(folderPath)}`}
                          >
                            <Trash2 size={11} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleItems.map((item) => {
                const isPlayerPrefab = item.kind === 'prefabs' && item.name === defaultPlayerPrefab;
                const isActivePrefab = item.kind === 'prefabs' && item.name === editingPrefab;
                const isActiveScene = item.kind === 'scenes' && item.name === currentScene && !editingPrefab;

                let thumbUrl = null;
                if (item.kind === 'objects') thumbUrl = spriteCache.resolveSprite(item.name, 0)?.url;
                if (item.kind === 'textures') thumbUrl = spriteCache.getTextureUrl(item.name);

                const hasSpriteObj = item.kind === 'textures' && (assets.objects || []).includes(item.name);
                const itemKey = `${item.kind}:${item.name}`;
                const isRenaming = renamingKey === itemKey;
                const canRename = item.kind === 'prefabs' || item.kind === 'scripts' || item.kind === 'objects' || (item.kind === 'scenes' && item.name !== 'main');
                const canDuplicate = item.kind === 'prefabs' || item.kind === 'scripts' || item.kind === 'objects' || item.kind === 'scenes';

                return (
                  <div
                    key={item.id}
                    className={`ed-asset-card ${isActivePrefab || isActiveScene ? 'is-active' : ''}`}
                    draggable={!isRenaming}
                    onDragStart={(e) => handleCardDragStart(e, item)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      setAssetMenu({ x: e.clientX, y: e.clientY, kind: item.kind, name: item.name, canRename, canDuplicate });
                    }}
                    onDoubleClick={() => {
                      if (isRenaming) return;
                      if (item.kind === 'prefabs') onOpenPrefab(item.name);
                      else if (item.kind === 'scripts') onOpenScript(item.name);
                      else if (item.kind === 'scenes') onSelectScene(item.name);
                      else if (item.kind === 'objects') onPlaceSprite(item.name);
                      else if (item.kind === 'audio') togglePlayAudio(item.name);
                    }}
                  >
                    <div className="ed-asset-preview">
                      {thumbUrl ? (
                        <img src={thumbUrl} alt={item.name} />
                      ) : item.kind === 'prefabs' ? (
                        <Box size={22} className="ed-icon-prefab" />
                      ) : item.kind === 'scripts' ? (
                        <Code2 size={22} className="ed-icon-script" />
                      ) : item.kind === 'scenes' ? (
                        <Layers size={22} className="ed-icon-scene" />
                      ) : item.kind === 'audio' ? (
                        <Volume2 size={22} className="ed-icon-audio" />
                      ) : (
                        <ImageIcon size={22} className="ed-muted-icon" />
                      )}
                      {isPlayerPrefab && <span className="ed-asset-tag">Player</span>}
                    </div>

                    <div className="ed-asset-meta">
                      {isRenaming ? (
                        <input
                          className="ed-input ed-input-sm"
                          value={renameVal}
                          autoFocus
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => setRenameVal(e.target.value)}
                          onBlur={() => commitInlineRename(item.kind, item.name)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitInlineRename(item.kind, item.name);
                            if (e.key === 'Escape') setRenamingKey(null);
                          }}
                        />
                      ) : (
                        <span className="ed-asset-name" title={`${item.name} (Right-click for Rename / Duplicate / Find References)`}>{item.name}</span>
                      )}
                      <span className="ed-asset-type">
                        {trimmedQ && item.folder ? `${item.folder} · ` : ''}
                        {item.kind === 'objects' ? 'Sprite' : item.kind === 'audio' ? 'Audio' : item.kind.slice(0, -1)}
                      </span>
                    </div>

                    <div className="ed-asset-actions">
                      {item.kind === 'prefabs' && (
                        <>
                          <button type="button" className="ed-mini-btn" onClick={() => onOpenPrefab(item.name)} title="Edit prefab">
                            <Pencil size={11} /><span>Edit</span>
                          </button>
                          <button type="button" className="ed-mini-btn" onClick={() => onPlacePrefab(item.name)} title="Place instance in current scene">
                            <Plus size={11} /><span>Place</span>
                          </button>
                        </>
                      )}
                      {item.kind === 'scripts' && (
                        <button type="button" className="ed-mini-btn" onClick={() => onOpenScript(item.name)} title="Open in Python editor">
                          <Pencil size={11} /><span>Code</span>
                        </button>
                      )}
                      {item.kind === 'objects' && (
                        <>
                          <button type="button" className="ed-mini-btn" onClick={() => onOpenPixelEditor?.({ objectId: item.name })} title="Paint or animate pixels in Pixel Sprite Studio">
                            <Palette size={11} /><span>Paint</span>
                          </button>
                          <button type="button" className="ed-mini-btn" onClick={() => onEditSprite?.(item.name)} title="Edit spritesheet frames & animation clips">
                            <Pencil size={11} /><span>Edit</span>
                          </button>
                          <button type="button" className="ed-mini-btn" onClick={() => onPlaceSprite(item.name)} title="Place sprite in scene">
                            <Plus size={11} /><span>Place</span>
                          </button>
                        </>
                      )}
                      {item.kind === 'textures' && !hasSpriteObj && (
                        <button type="button" className="ed-mini-btn" onClick={() => onCreateSpriteFromTexture(item.name)} title="Create usable Sprite asset from this texture">
                          <Sparkles size={11} /><span>Use as Sprite</span>
                        </button>
                      )}
                      {item.kind === 'audio' && (
                        <button
                          type="button"
                          className={`ed-mini-btn ${playingAudio === item.name ? 'is-active' : ''}`}
                          onClick={() => togglePlayAudio(item.name)}
                          title={playingAudio === item.name ? `Stop ${item.name}` : `Preview ${item.name}`}
                        >
                          {playingAudio === item.name ? <StopIcon size={11} /> : <Play size={11} />}
                          <span>{playingAudio === item.name ? 'Stop' : 'Play'}</span>
                        </button>
                      )}
                      {item.kind === 'scenes' && (
                        <>
                          <button type="button" className="ed-mini-btn" onClick={() => onSelectScene(item.name)}>
                            <span>Open</span>
                          </button>
                          <button
                            type="button"
                            className="ed-mini-btn"
                            onClick={() => onDuplicateScene?.(item.name)}
                            title={`Duplicate ${item.name}.scene`}
                            aria-label={`Duplicate scene ${item.name}`}
                          >
                            <Copy size={11} />
                          </button>
                        </>
                      )}
                      {item.kind !== 'scenes' && canDuplicate && (
                        <button
                          type="button"
                          className="ed-mini-btn"
                          onClick={() => onDuplicateAsset?.(item.kind, item.name)}
                          title={`Duplicate ${item.name}`}
                          aria-label={`Duplicate ${item.name}`}
                        >
                          <Copy size={11} />
                        </button>
                      )}
                      {item.kind !== 'scenes' && (
                        <button
                          type="button"
                          className="ed-mini-btn ed-mini-danger"
                          onClick={() => {
                            if (item.kind === 'textures') onDeleteTexture(item.name);
                            else if (item.kind === 'audio') onDeleteAudio?.(item.name);
                            else onDeleteAsset(item.kind, item.name);
                          }}
                          title={`Delete ${item.name}`}
                          aria-label={`Delete ${item.name}`}
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {visibleFolders.length === 0 && visibleItems.length === 0 && (
                <div className="ed-empty-hint">
                  This folder is empty. Drag images from your computer, create a subfolder, or move assets here.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="ed-console" ref={consoleRef} role="log" aria-live="polite">
          {visibleLogs.length === 0 ? (
            <div className="ed-empty-hint">
              {logs.length === 0
                ? 'Server output, Python print statements, and script errors appear here when your game runs.'
                : 'No logs match the current filter.'}
            </div>
          ) : (
            visibleLogs.map((entry, idx) => {
              const ref = extractScriptReference(entry.message, assets.scripts || []);
              return (
                <div key={idx} className={`ed-log-row is-${entry.level || 'log'}`}>
                  <span className="ed-log-time ed-mono">
                    {new Date(entry.timestamp).toLocaleTimeString()}
                  </span>
                  {entry.level === 'error' ? (
                    <AlertCircle size={13} className="ed-log-icon" />
                  ) : entry.level === 'info' ? (
                    <Info size={13} className="ed-log-icon" />
                  ) : null}
                  {entry.count > 1 && <span className="ed-log-count ed-mono">×{entry.count}</span>}
                  <span className="ed-log-msg ed-mono">{entry.message}</span>
                  {ref && onJumpToScript && (
                    <button
                      type="button"
                      className="ed-log-jump ed-mono"
                      onClick={() => onJumpToScript(ref.name, ref.line)}
                      title={`Open ${ref.name} at line ${ref.line}`}
                    >
                      <ExternalLink size={11} />
                      <span>{ref.name}:{ref.line}</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {assetMenu && (
        <div
          className="ed-ctx-menu"
          style={{ left: Math.min(assetMenu.x, window.innerWidth - 200), top: Math.min(assetMenu.y, window.innerHeight - 190) }}
          role="menu"
          onMouseDown={(e) => e.stopPropagation()}
        >
          {(assetMenu.kind === 'objects' || assetMenu.kind === 'textures') && onOpenPixelEditor && (
            <button
              type="button"
              className="ed-menu-item"
              role="menuitem"
              onClick={() => {
                onOpenPixelEditor(
                  assetMenu.kind === 'objects'
                    ? { objectId: assetMenu.name }
                    : { textureName: assetMenu.name }
                );
                setAssetMenu(null);
              }}
            >
              <Palette size={13} />
              <span>Edit Pixels</span>
            </button>
          )}
          {(assetMenu.kind === 'folder' || assetMenu.canRename) && (
            <button
              type="button"
              className="ed-menu-item"
              role="menuitem"
              onClick={() => {
                const key = assetMenu.kind === 'folder' ? `folder:${assetMenu.folderPath}` : `${assetMenu.kind}:${assetMenu.name}`;
                setRenamingKey(key);
                setRenameVal(assetMenu.name);
                setAssetMenu(null);
              }}
            >
              <Pencil size={13} />
              <span>Rename</span>
            </button>
          )}
          {assetMenu.canDuplicate && (
            <button
              type="button"
              className="ed-menu-item"
              role="menuitem"
              onClick={() => {
                if (assetMenu.kind === 'scenes') onDuplicateScene?.(assetMenu.name);
                else onDuplicateAsset?.(assetMenu.kind, assetMenu.name);
                setAssetMenu(null);
              }}
            >
              <Copy size={13} />
              <span>Duplicate</span>
            </button>
          )}
          {(assetMenu.kind === 'prefabs' || assetMenu.kind === 'scripts' || assetMenu.kind === 'objects') && onFindReferences && (
            <button
              type="button"
              className="ed-menu-item"
              role="menuitem"
              onClick={() => {
                onFindReferences(assetMenu.kind, assetMenu.name);
                setAssetMenu(null);
              }}
            >
              <Link2 size={13} />
              <span>Find References</span>
            </button>
          )}
          {assetMenu.kind === 'folder' && (
            <button
              type="button"
              className="ed-menu-item is-danger"
              role="menuitem"
              onClick={() => {
                handleDeleteFolder(assetMenu.folderPath);
                setAssetMenu(null);
              }}
            >
              <Trash2 size={13} />
              <span>Delete Folder</span>
            </button>
          )}
          {assetMenu.kind === 'scenes' && assetMenu.name !== 'main' && onDeleteScene && (
            <button
              type="button"
              className="ed-menu-item is-danger"
              role="menuitem"
              onClick={() => {
                onDeleteScene(assetMenu.name);
                setAssetMenu(null);
              }}
            >
              <Trash2 size={13} />
              <span>Delete Scene</span>
            </button>
          )}
          {assetMenu.kind !== 'folder' && assetMenu.kind !== 'scenes' && (
            <button
              type="button"
              className="ed-menu-item is-danger"
              role="menuitem"
              onClick={() => {
                if (assetMenu.kind === 'textures') onDeleteTexture?.(assetMenu.name);
                else if (assetMenu.kind === 'audio') onDeleteAudio?.(assetMenu.name);
                else onDeleteAsset?.(assetMenu.kind, assetMenu.name);
                setAssetMenu(null);
              }}
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
