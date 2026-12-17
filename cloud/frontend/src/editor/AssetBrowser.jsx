import { useState, useRef, useMemo } from 'react';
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
} from 'lucide-react';

const DEFAULT_FOLDERS = ['Prefabs', 'Scripts', 'Sprites', 'Textures', 'Scenes'];

const DEFAULT_FOLDER_FOR_KIND = {
  prefabs: 'Prefabs',
  scripts: 'Scripts',
  objects: 'Sprites',
  textures: 'Textures',
  scenes: 'Scenes',
};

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

export default function AssetBrowser({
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
  onOpenPrefab,
  onCreatePrefab,
  onDeleteAsset,
  onPlacePrefab,
  onOpenScript,
  onCreateScript,
  onPlaceSprite,
  onUploadImage,
  onCreateSpriteFromTexture,
  onDeleteTexture,
  onSelectScene,
}) {
  const [tab, setTab] = useState('assets');
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderError, setFolderError] = useState('');
  const [expanded, setExpanded] = useState({ '': true, Prefabs: true, Scripts: true, Sprites: true });
  const [dropTargetFolder, setDropTargetFolder] = useState(null);
  const fileRef = useRef(null);

  const tree = useMemo(() => normalizeTree(assetTree), [assetTree]);
  const errorCount = useMemo(() => logs.filter((l) => l.level === 'error').length, [logs]);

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
    addGroup('scenes', scenes);
    return list;
  }, [assets, scenes, tree]);

  // Direct subfolders of a given folder path ('' = Project root)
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

  // Recursive count of assets inside a folder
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

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      await onUploadImage(file);
    } finally {
      setUploading(false);
    }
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
    <section className="ed-panel ed-bottom" aria-label="Assets and Console">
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
            <input
              ref={fileRef}
              type="file"
              accept=".png,.jpg,.jpeg,.webp,.gif,.tga,.bmp"
              style={{ display: 'none' }}
              onChange={handleUpload}
            />
            <button
              type="button"
              className="ed-btn ed-btn-secondary ed-btn-xs"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              <Upload size={12} />
              <span>{uploading ? 'Uploading...' : 'Upload'}</span>
            </button>
          </div>
        ) : (
          <div className="ed-bottom-actions">
            <button type="button" className="ed-btn ed-btn-ghost ed-btn-xs" onClick={onClearLogs}>
              <Eraser size={12} />
              <span>Clear</span>
            </button>
          </div>
        )}
      </div>

      {tab === 'assets' ? (
        <div className="ed-assets-split">
          {/* Left Folder Tree */}
          <nav className="ed-folder-tree" aria-label="Asset folders">
            {renderFolderTreeNode('', 0)}
          </nav>

          {/* Right Breadcrumbs + Folder/Asset Grid */}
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
              <span className="ed-crumb-tip">Drag items onto folders to organize, or onto the Viewport to place</span>
            </div>

            <div className="ed-asset-grid">
              {visibleFolders.map((folderPath) => {
                const isDefault = DEFAULT_FOLDERS.includes(folderPath);
                const count = countInFolder[folderPath] || 0;
                const isDropTarget = dropTargetFolder === folderPath;
                return (
                  <div
                    key={`folder:${folderPath}`}
                    className={`ed-asset-card ed-folder-card ${isDropTarget ? 'is-drop' : ''}`}
                    onClick={() => onFolderChange(folderPath)}
                    onDragOver={(e) => handleFolderDragOver(e, folderPath)}
                    onDragLeave={() => setDropTargetFolder((cur) => (cur === folderPath ? null : cur))}
                    onDrop={(e) => handleFolderDrop(e, folderPath)}
                  >
                    <div className="ed-asset-preview">
                      <Folder size={26} className="ed-folder-card-icon" />
                    </div>
                    <div className="ed-asset-meta">
                      <span className="ed-asset-name" title={baseName(folderPath)}>{baseName(folderPath)}</span>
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
                        <button
                          type="button"
                          className="ed-mini-btn ed-mini-danger"
                          onClick={(e) => { e.stopPropagation(); handleDeleteFolder(folderPath); }}
                          title="Delete folder (items move to parent folder)"
                          aria-label={`Delete folder ${baseName(folderPath)}`}
                        >
                          <Trash2 size={11} />
                        </button>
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

                return (
                  <div
                    key={item.id}
                    className={`ed-asset-card ${isActivePrefab || isActiveScene ? 'is-active' : ''}`}
                    draggable
                    onDragStart={(e) => handleCardDragStart(e, item)}
                    onDoubleClick={() => {
                      if (item.kind === 'prefabs') onOpenPrefab(item.name);
                      else if (item.kind === 'scripts') onOpenScript(item.name);
                      else if (item.kind === 'scenes') onSelectScene(item.name);
                      else if (item.kind === 'objects') onPlaceSprite(item.name);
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
                      ) : (
                        <ImageIcon size={22} className="ed-muted-icon" />
                      )}
                      {isPlayerPrefab && <span className="ed-asset-tag">Player</span>}
                    </div>

                    <div className="ed-asset-meta">
                      <span className="ed-asset-name" title={item.name}>{item.name}</span>
                      <span className="ed-asset-type">
                        {trimmedQ && item.folder ? `${item.folder} · ` : ''}
                        {item.kind === 'objects' ? 'Sprite' : item.kind.slice(0, -1)}
                      </span>
                    </div>

                    <div className="ed-asset-actions">
                      {item.kind === 'prefabs' && (
                        <>
                          <button
                            type="button"
                            className="ed-mini-btn"
                            onClick={() => onOpenPrefab(item.name)}
                            title="Edit prefab"
                          >
                            <Pencil size={11} />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="ed-mini-btn"
                            onClick={() => onPlacePrefab(item.name)}
                            title="Place instance in current scene"
                          >
                            <Plus size={11} />
                            <span>Place</span>
                          </button>
                        </>
                      )}
                      {item.kind === 'scripts' && (
                        <button
                          type="button"
                          className="ed-mini-btn"
                          onClick={() => onOpenScript(item.name)}
                          title="Open in Python editor"
                        >
                          <Pencil size={11} />
                          <span>Code</span>
                        </button>
                      )}
                      {item.kind === 'objects' && (
                        <button
                          type="button"
                          className="ed-mini-btn"
                          onClick={() => onPlaceSprite(item.name)}
                          title="Place sprite in scene"
                        >
                          <Plus size={11} />
                          <span>Place</span>
                        </button>
                      )}
                      {item.kind === 'textures' && !hasSpriteObj && (
                        <button
                          type="button"
                          className="ed-mini-btn"
                          onClick={() => onCreateSpriteFromTexture(item.name)}
                          title="Create usable Sprite asset from this texture"
                        >
                          <Sparkles size={11} />
                          <span>Use as Sprite</span>
                        </button>
                      )}
                      {item.kind === 'scenes' && (
                        <button
                          type="button"
                          className="ed-mini-btn"
                          onClick={() => onSelectScene(item.name)}
                        >
                          <span>Open</span>
                        </button>
                      )}
                      {item.kind !== 'scenes' && (
                        <button
                          type="button"
                          className="ed-mini-btn ed-mini-danger"
                          onClick={() => {
                            if (item.kind === 'textures') onDeleteTexture(item.name);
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
                  This folder is empty. Create a subfolder, add an asset, or drag assets here from another folder.
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="ed-console" role="log" aria-live="polite">
          {logs.length === 0 ? (
            <div className="ed-empty-hint">
              Server output, Python print statements, and script errors appear here when your game runs.
            </div>
          ) : (
            logs.map((entry, idx) => (
              <div key={idx} className={`ed-log-row is-${entry.level || 'log'}`}>
                <span className="ed-log-time ed-mono">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
                {entry.level === 'error' ? (
                  <AlertCircle size={13} className="ed-log-icon" />
                ) : entry.level === 'info' ? (
                  <Info size={13} className="ed-log-icon" />
                ) : null}
                <span className="ed-log-msg ed-mono">{entry.message}</span>
              </div>
            ))
          )}
        </div>
      )}
    </section>
  );
}
