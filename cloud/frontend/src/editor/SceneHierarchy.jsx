import { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Search,
  ChevronRight,
  ChevronDown,
  Box,
  User,
  Skull,
  Crosshair,
  LayoutPanelTop,
  Camera,
  Code2,
  Image as ImageIcon,
  Gamepad2,
  Copy,
  Trash2,
  BookmarkPlus,
  GitBranchPlus,
  Pencil,
  Eye,
  EyeOff,
  Lock,
  Unlock,
} from 'lucide-react';
import { getSelectedIndices, makeEntitySelection, pathsEqual } from './sceneUtils';

const CATEGORY_ICON = {
  Environment: Box,
  Ground: Box,
  Player: User,
  Enemy: Skull,
  Projectile: Crosshair,
  UI: LayoutPanelTop,
};

export default function SceneHierarchy({
  editingPrefab,
  defaultPlayerPrefab,
  sceneCamera,
  spawnPosition,
  entities,
  relationships,
  uiElements,
  uiMode,
  selected,
  renameTrigger,
  onSelect,
  onAddEntity,
  onAddChild,
  onRenameEntity,
  onToggleHidden,
  onToggleLocked,
  onDuplicate,
  onDelete,
  onParent,
  onSaveAsPrefab,
  onEditPlayerPrefab,
  onAddUi,
  onAddUiChild,
  onDeleteUi,
  collabPeers = [],
  entityLocks = {},
  selfSocketId = null,
  currentScene = 'main',
}) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState({});
  const [dragIdx, setDragIdx] = useState(null);
  const [dropIdx, setDropIdx] = useState(null);
  const [ctxMenu, setCtxMenu] = useState(null);
  const [renamingIdx, setRenamingIdx] = useState(null);
  const [renameText, setRenameText] = useState('');
  const [lastClickedIdx, setLastClickedIdx] = useState(null);

  const selIndices = getSelectedIndices(selected);
  const selSet = useMemo(() => new Set(selIndices), [selIndices]);

  // Trigger inline rename on F2
  useEffect(() => {
    if (!renameTrigger || selIndices.length !== 1) return;
    const idx = selIndices[0];
    if (entities[idx]) {
      setRenamingIdx(idx);
      setRenameText(entities[idx].name || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renameTrigger]);

  const { rootIndices, childrenMap, flatVisibleOrder } = useMemo(() => {
    const map = {};
    for (const rel of relationships || []) {
      map[rel.parent] = [];
      for (const cid of rel.children || []) {
        const idx = entities.findIndex((e) => e.editorId === cid);
        if (idx !== -1) map[rel.parent].push(idx);
      }
    }
    const allChildren = new Set(Object.values(map).flat());
    const roots = [];
    entities.forEach((_, idx) => {
      if (!allChildren.has(idx)) roots.push(idx);
    });
    const order = [];
    const walk = (idx) => {
      order.push(idx);
      const ent = entities[idx];
      if (!ent || collapsed[ent.editorId]) return;
      for (const ci of map[ent.editorId] || []) walk(ci);
    };
    roots.forEach(walk);
    return { rootIndices: roots, childrenMap: map, flatVisibleOrder: order };
  }, [entities, relationships, collapsed]);

  const isDescendant = (childIdx, ancestorIdx) => {
    if (childIdx === ancestorIdx) return true;
    let cur = childIdx;
    const seen = new Set();
    while (cur != null && cur !== -1 && !seen.has(cur)) {
      seen.add(cur);
      if (cur === ancestorIdx) return true;
      const ent = entities[cur];
      const rel = (relationships || []).find((r) => (r.children || []).includes(ent?.editorId));
      if (!rel) return false;
      cur = entities.findIndex((e) => e.editorId === rel.parent);
    }
    return false;
  };

  const commitRename = () => {
    if (renamingIdx !== null) {
      const cleaned = renameText.trim();
      if (cleaned && entities[renamingIdx] && cleaned !== entities[renamingIdx].name) {
        onRenameEntity?.(renamingIdx, cleaned);
      }
    }
    setRenamingIdx(null);
  };

  const handleRowClick = (e, index) => {
    if (e.shiftKey && lastClickedIdx !== null) {
      const a = flatVisibleOrder.indexOf(lastClickedIdx);
      const b = flatVisibleOrder.indexOf(index);
      if (a !== -1 && b !== -1) {
        const range = flatVisibleOrder.slice(Math.min(a, b), Math.max(a, b) + 1);
        onSelect(makeEntitySelection([...selIndices, ...range]));
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      const next = selSet.has(index)
        ? selIndices.filter((i) => i !== index)
        : [...selIndices, index];
      onSelect(makeEntitySelection(next));
      setLastClickedIdx(index);
      return;
    }
    onSelect(makeEntitySelection([index]));
    setLastClickedIdx(index);
  };

  const lowerQ = query.trim().toLowerCase();

  const renderNode = (index, depth = 0) => {
    const entity = entities[index];
    if (!entity) return null;
    const childIndices = childrenMap[entity.editorId] || [];
    const matchesSelf = !lowerQ || (entity.name || '').toLowerCase().includes(lowerQ);
    const matchingChildren = childIndices.filter((ci) => {
      const c = entities[ci];
      return !lowerQ || (c?.name || '').toLowerCase().includes(lowerQ);
    });
    if (lowerQ && !matchesSelf && matchingChildren.length === 0) return null;

    const Icon = CATEGORY_ICON[entity.category] || Box;
    const isSelected = selSet.has(index);
    const isExpanded = !collapsed[entity.editorId];
    const comps = entity.components || {};
    const isHidden = !!entity._hidden;
    const isLocked = !!entity._locked;
    const isRenaming = renamingIdx === index;
    const remoteLock = !editingPrefab && entity.editorId && entityLocks?.[entity.editorId]?.socketId !== selfSocketId
      ? entityLocks?.[entity.editorId]
      : null;
    const remoteSelector = !editingPrefab && !remoteLock && entity.editorId
      ? (collabPeers || []).find(
          (p) =>
            p.socketId !== selfSocketId
            && p.sceneName === currentScene
            && Array.isArray(p.selectedIds)
            && p.selectedIds.includes(entity.editorId)
        )
      : null;

    return (
      <div key={entity.editorId || index}>
        <div
          className={`ed-tree-row ${isSelected ? 'is-selected' : ''} ${dropIdx === index ? 'is-drop-target' : ''} ${isHidden ? 'is-hidden-row' : ''}`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={(e) => handleRowClick(e, index)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            setRenamingIdx(index);
            setRenameText(entity.name || '');
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!selSet.has(index)) onSelect(makeEntitySelection([index]));
            setCtxMenu({ x: e.clientX, y: e.clientY, index });
          }}
          draggable={!isRenaming && (!editingPrefab || index > 0)}
          onDragStart={(e) => {
            setDragIdx(index);
            e.dataTransfer.setData('text/plain', String(index));
          }}
          onDragOver={(e) => {
            if (dragIdx === null || dragIdx === index) return;
            if (!isDescendant(index, dragIdx)) {
              e.preventDefault();
              setDropIdx(index);
            }
          }}
          onDragLeave={() => setDropIdx(null)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setDropIdx(null);
            if (dragIdx !== null && dragIdx !== index && !isDescendant(index, dragIdx)) {
              onParent(dragIdx, index);
            }
            setDragIdx(null);
          }}
        >
          {childIndices.length > 0 ? (
            <button
              type="button"
              className="ed-tree-caret"
              onClick={(e) => {
                e.stopPropagation();
                setCollapsed((prev) => ({ ...prev, [entity.editorId]: !prev[entity.editorId] }));
              }}
              aria-label={isExpanded ? 'Collapse children' : 'Expand children'}
            >
              {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </button>
          ) : (
            <span className="ed-tree-caret-spacer" />
          )}

          <Icon
            size={13}
            className={`ed-tree-icon ${entity.prefabRef ? 'ed-icon-prefab-inst' : ''}`}
            title={entity.prefabRef ? `Prefab instance: ${entity.prefabRef}` : entity.category}
          />
          {isRenaming ? (
            <input
              className="ed-tree-rename"
              value={renameText}
              onChange={(e) => setRenameText(e.target.value)}
              onBlur={commitRename}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitRename();
                else if (e.key === 'Escape') setRenamingIdx(null);
                e.stopPropagation();
              }}
              onClick={(e) => e.stopPropagation()}
              autoFocus
            />
          ) : (
            <span className="ed-tree-label">{entity.name || 'Entity'}</span>
          )}

          <span className="ed-tree-badges">
            {remoteLock && (
              <span
                className="ed-tree-collab-pill is-locked"
                style={{ '--peer-color': remoteLock.color || '#FF5757' }}
                title={`${remoteLock.name || 'Collaborator'} is actively editing this entity`}
              >
                <Lock size={9} />
                <span>{(remoteLock.name || '?').slice(0, 1).toUpperCase()}</span>
              </span>
            )}
            {remoteSelector && (
              <span
                className="ed-tree-collab-dot"
                style={{ '--peer-color': remoteSelector.color || '#FF5757' }}
                title={`${remoteSelector.name || 'Collaborator'} has this selected`}
              />
            )}
            {comps.sprite?.objectId && <ImageIcon size={11} title="Sprite" />}
            {comps.controller && <Gamepad2 size={11} title="Controller" />}
            {(comps.script?.path || (comps.scripts && comps.scripts.length > 0)) && <Code2 size={11} title="Script" />}
          </span>

          <span className={`ed-tree-toggles ${isHidden || isLocked ? 'is-pinned' : ''}`}>
            <button
              type="button"
              className={`ed-tree-toggle ${isHidden ? 'is-on' : ''}`}
              onClick={(e) => { e.stopPropagation(); onToggleHidden?.(index); }}
              title={isHidden ? 'Show in viewport' : 'Hide in viewport'}
              aria-label={isHidden ? `Show ${entity.name}` : `Hide ${entity.name}`}
            >
              {isHidden ? <EyeOff size={11} /> : <Eye size={11} />}
            </button>
            <button
              type="button"
              className={`ed-tree-toggle ${isLocked ? 'is-on' : ''}`}
              onClick={(e) => { e.stopPropagation(); onToggleLocked?.(index); }}
              title={isLocked ? 'Unlock in viewport' : 'Lock (prevent accidental drag)'}
              aria-label={isLocked ? `Unlock ${entity.name}` : `Lock ${entity.name}`}
            >
              {isLocked ? <Lock size={11} /> : <Unlock size={11} />}
            </button>
          </span>
        </div>

        {childIndices.length > 0 && isExpanded && (
          <div>{childIndices.map((ci) => renderNode(ci, depth + 1))}</div>
        )}
      </div>
    );
  };

  const renderUiNode = (el, path, depth = 0) => {
    const isSel = selected?.type === 'ui' && pathsEqual(selected.path, path);
    const key = el.editorId || path.join('_');
    const children = el.children || [];
    return (
      <div key={key}>
        <div
          className={`ed-tree-row ${isSel ? 'is-selected' : ''}`}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          onClick={() => onSelect({ type: 'ui', path })}
        >
          <LayoutPanelTop size={13} className="ed-tree-icon" />
          <span className="ed-tree-label">{el.name || el.type}</span>
          <span className="ed-pill-subtle">{el.type}</span>
          {el.type === 'Panel' && (
            <button
              type="button"
              className="ed-row-action"
              onClick={(e) => { e.stopPropagation(); onAddUiChild?.(path, 'ui_text'); }}
              title="Add child UI element"
              aria-label={`Add child to ${el.name || 'Panel'}`}
            >
              <Plus size={12} />
            </button>
          )}
          <button
            type="button"
            className="ed-row-action"
            onClick={(e) => { e.stopPropagation(); onDeleteUi(path); }}
            title="Delete UI element"
            aria-label={`Delete ${el.name || el.type}`}
          >
            <Trash2 size={12} />
          </button>
        </div>
        {children.length > 0 && children.map((ch, ci) => renderUiNode(ch, [...path, ci], depth + 1))}
      </div>
    );
  };

  const ctxTargets = ctxMenu && selSet.has(ctxMenu.index) && selIndices.length > 1 ? selIndices : (ctxMenu ? [ctxMenu.index] : []);

  return (
    <aside
      className="ed-panel ed-hierarchy"
      aria-label="Scene Hierarchy"
      onClick={() => ctxMenu && setCtxMenu(null)}
    >
      <div className="ed-panel-header">
        <span className="ed-panel-title">
          {editingPrefab ? `Prefab: ${editingPrefab}` : 'Hierarchy'}
          {selIndices.length > 1 && <span className="ed-sel-badge">{selIndices.length}</span>}
        </span>
        <button
          type="button"
          className="ed-btn ed-btn-ghost ed-btn-icon"
          onClick={uiMode && !editingPrefab ? onAddUi : onAddEntity}
          title={uiMode && !editingPrefab ? 'Add UI Element' : 'Add Entity'}
          aria-label={uiMode && !editingPrefab ? 'Add UI Element' : 'Add Entity'}
        >
          <Plus size={15} />
        </button>
      </div>

      {/* Always-present pinned Player Spawn & Main Camera cards */}
      {!editingPrefab && (
        <div className="ed-pinned-cards">
          <div
            className={`ed-player-card ed-spawn-card ${selected?.type === 'spawn' ? 'is-selected' : ''}`}
            onClick={() => onSelect({ type: 'spawn' })}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === 'Enter') onSelect({ type: 'spawn' }); }}
            title="Select Player Spawn point to reposition it, or click Edit to edit the player prefab"
          >
            <div className="ed-player-card-info">
              <User size={14} className="ed-accent-icon" />
              <div className="ed-player-card-text">
                <span className="ed-player-card-label">Player Spawn</span>
                <span className="ed-player-card-name ed-mono">
                  {defaultPlayerPrefab || 'player'} · ({(spawnPosition?.[0] ?? 0).toFixed(1)}, {(spawnPosition?.[1] ?? 0).toFixed(1)})
                </span>
              </div>
            </div>
            <button
              type="button"
              className="ed-btn ed-btn-secondary ed-btn-xs"
              onClick={(e) => { e.stopPropagation(); onEditPlayerPrefab(); }}
              title="Edit player sprite, physics, movement controller, and script"
            >
              <Pencil size={12} />
              <span>Edit</span>
            </button>
          </div>

          <button
            type="button"
            className={`ed-player-card ed-camera-card ${selected?.type === 'camera' ? 'is-selected' : ''}`}
            onClick={() => onSelect({ type: 'camera' })}
            title="Select Main Camera to adjust position, zoom, or follow player"
          >
            <div className="ed-player-card-info">
              <Camera size={14} className="ed-accent-icon" />
              <div className="ed-player-card-text">
                <span className="ed-player-card-label">Main Camera</span>
                <span className="ed-player-card-name ed-mono">
                  {sceneCamera?.followPlayer
                    ? `Follows Player · ${(sceneCamera?.scale ?? 1).toFixed(1)}x`
                    : `(${(sceneCamera?.position?.[0] ?? 0).toFixed(1)}, ${(sceneCamera?.position?.[1] ?? 0).toFixed(1)}) · ${(sceneCamera?.scale ?? 1).toFixed(1)}x`}
                </span>
              </div>
            </div>
            <span className="ed-pill-subtle">{selected?.type === 'camera' ? 'Selected' : 'Select'}</span>
          </button>
        </div>
      )}

      <div className="ed-search-wrap">
        <Search size={13} className="ed-search-icon" />
        <input
          type="search"
          className="ed-search-input"
          placeholder="Filter hierarchy..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Filter hierarchy"
        />
      </div>

      <div
        className="ed-tree-scroll"
        onDragOver={(e) => {
          if (dragIdx !== null && !editingPrefab) e.preventDefault();
        }}
        onDrop={(e) => {
          e.preventDefault();
          if (dragIdx !== null && !editingPrefab) {
            onParent(dragIdx, null);
          }
          setDragIdx(null);
          setDropIdx(null);
        }}
      >
        {!uiMode || editingPrefab ? (
          entities.length === 0 ? (
            <div className="ed-empty-hint">
              No entities yet. Click <strong>+</strong> or drag a prefab or sprite into the viewport.
            </div>
          ) : (
            rootIndices.map((idx) => renderNode(idx, 0))
          )
        ) : (
          <div className="ed-ui-list">
            {(uiElements || []).length === 0 ? (
              <div className="ed-empty-hint">
                No UI elements yet. Click <strong>+</strong> to add a Panel, Text, or Button.
              </div>
            ) : (
              (uiElements || []).map((el, idx) => renderUiNode(el, [idx], 0))
            )}
          </div>
        )}
      </div>

      {ctxMenu && (
        <div className="ed-context-menu" style={{ top: ctxMenu.y, left: ctxMenu.x }} role="menu">
          {ctxTargets.length === 1 && (
            <>
              <button
                type="button"
                className="ed-menu-item"
                role="menuitem"
                onClick={() => {
                  setRenamingIdx(ctxMenu.index);
                  setRenameText(entities[ctxMenu.index]?.name || '');
                  setCtxMenu(null);
                }}
              >
                <Pencil size={14} />
                <span>Rename (F2)</span>
              </button>
              <button
                type="button"
                className="ed-menu-item"
                role="menuitem"
                onClick={() => { onAddChild(ctxMenu.index); setCtxMenu(null); }}
              >
                <GitBranchPlus size={14} />
                <span>Add Child</span>
              </button>
            </>
          )}
          {(!editingPrefab || !ctxTargets.includes(0)) && (
            <button
              type="button"
              className="ed-menu-item"
              role="menuitem"
              onClick={() => { onDuplicate(ctxTargets); setCtxMenu(null); }}
            >
              <Copy size={14} />
              <span>Duplicate{ctxTargets.length > 1 ? ` (${ctxTargets.length})` : ''}</span>
            </button>
          )}
          {!editingPrefab && ctxTargets.length === 1 && (
            <button
              type="button"
              className="ed-menu-item"
              role="menuitem"
              onClick={() => { onSaveAsPrefab(ctxMenu.index); setCtxMenu(null); }}
            >
              <BookmarkPlus size={14} />
              <span>Save as Prefab...</span>
            </button>
          )}
          {(!editingPrefab || !ctxTargets.includes(0)) && (
            <>
              <div className="ed-menu-sep" />
              <button
                type="button"
                className="ed-menu-item is-danger"
                role="menuitem"
                onClick={() => { onDelete(ctxTargets); setCtxMenu(null); }}
              >
                <Trash2 size={14} />
                <span>Delete{ctxTargets.length > 1 ? ` (${ctxTargets.length})` : ''}</span>
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
