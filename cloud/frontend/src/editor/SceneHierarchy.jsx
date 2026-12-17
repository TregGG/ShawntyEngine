import { useState, useMemo } from 'react';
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
} from 'lucide-react';

const CATEGORY_ICON = {
  Environment: Box,
  Player: User,
  Enemy: Skull,
  Projectile: Crosshair,
  UI: LayoutPanelTop,
};

export default function SceneHierarchy({
  editingPrefab,
  defaultPlayerPrefab,
  sceneCamera,
  entities,
  relationships,
  uiElements,
  uiMode,
  selected,
  onSelect,
  onAddEntity,
  onAddChild,
  onDuplicate,
  onDelete,
  onParent,
  onSaveAsPrefab,
  onEditPlayerPrefab,
  onAddUi,
  onDeleteUi,
}) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState({});
  const [dragIdx, setDragIdx] = useState(null);
  const [dropIdx, setDropIdx] = useState(null);
  const [ctxMenu, setCtxMenu] = useState(null);

  const { rootIndices, childrenMap } = useMemo(() => {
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
    return { rootIndices: roots, childrenMap: map };
  }, [entities, relationships]);

  const isDescendant = (childIdx, ancestorIdx) => {
    if (childIdx === ancestorIdx) return true;
    let cur = childIdx;
    while (cur != null && cur !== -1) {
      if (cur === ancestorIdx) return true;
      const ent = entities[cur];
      const rel = (relationships || []).find((r) => (r.children || []).includes(ent?.editorId));
      if (!rel) return false;
      cur = entities.findIndex((e) => e.editorId === rel.parent);
    }
    return false;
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
    const isSelected = selected?.type === 'entity' && selected.index === index;
    const isExpanded = !collapsed[entity.editorId];
    const comps = entity.components || {};

    return (
      <div key={entity.editorId || index}>
        <div
          className={`ed-tree-row ${isSelected ? 'is-selected' : ''} ${dropIdx === index ? 'is-drop-target' : ''}`}
          style={{ paddingLeft: `${10 + depth * 14}px` }}
          onClick={() => onSelect({ type: 'entity', index })}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSelect({ type: 'entity', index });
            setCtxMenu({ x: e.clientX, y: e.clientY, index });
          }}
          draggable={!editingPrefab || index > 0}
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

          <Icon size={14} className="ed-tree-icon" />
          <span className="ed-tree-label">{entity.name || 'Entity'}</span>

          <span className="ed-tree-badges">
            {comps.sprite?.objectId && <ImageIcon size={11} title="Sprite" />}
            {comps.controller && <Gamepad2 size={11} title="Controller" />}
            {(comps.script?.path || (comps.scripts && comps.scripts.length > 0)) && <Code2 size={11} title="Script" />}
          </span>
        </div>

        {childIndices.length > 0 && isExpanded && (
          <div>{childIndices.map((ci) => renderNode(ci, depth + 1))}</div>
        )}
      </div>
    );
  };

  return (
    <aside
      className="ed-panel ed-hierarchy"
      aria-label="Scene Hierarchy"
      onClick={() => ctxMenu && setCtxMenu(null)}
    >
      <div className="ed-panel-header">
        <span className="ed-panel-title">
          {editingPrefab ? `Prefab: ${editingPrefab}` : 'Hierarchy'}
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

      {/* Always-present pinned Player & Main Camera cards */}
      {!editingPrefab && (
        <div className="ed-pinned-cards">
          <div className="ed-player-card">
            <div className="ed-player-card-info">
              <User size={14} className="ed-accent-icon" />
              <div className="ed-player-card-text">
                <span className="ed-player-card-label">Player Spawn</span>
                <span className="ed-player-card-name">{defaultPlayerPrefab || 'player'}</span>
              </div>
            </div>
            <button
              type="button"
              className="ed-btn ed-btn-secondary ed-btn-xs"
              onClick={onEditPlayerPrefab}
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
              (uiElements || []).map((el, idx) => (
                <div
                  key={el.editorId || idx}
                  className={`ed-tree-row ${selected?.type === 'ui' && selected.index === idx ? 'is-selected' : ''}`}
                  onClick={() => onSelect({ type: 'ui', index: idx })}
                >
                  <LayoutPanelTop size={14} className="ed-tree-icon" />
                  <span className="ed-tree-label">{el.name || el.type}</span>
                  <span className="ed-pill-subtle">{el.type}</span>
                  <button
                    type="button"
                    className="ed-row-action"
                    onClick={(e) => { e.stopPropagation(); onDeleteUi(idx); }}
                    title="Delete UI element"
                    aria-label={`Delete ${el.name || el.type}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {ctxMenu && (
        <div className="ed-context-menu" style={{ top: ctxMenu.y, left: ctxMenu.x }} role="menu">
          <button
            type="button"
            className="ed-menu-item"
            role="menuitem"
            onClick={() => { onAddChild(ctxMenu.index); setCtxMenu(null); }}
          >
            <GitBranchPlus size={14} />
            <span>Add Child</span>
          </button>
          {(!editingPrefab || ctxMenu.index > 0) && (
            <button
              type="button"
              className="ed-menu-item"
              role="menuitem"
              onClick={() => { onDuplicate(ctxMenu.index); setCtxMenu(null); }}
            >
              <Copy size={14} />
              <span>Duplicate</span>
            </button>
          )}
          {!editingPrefab && (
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
          {(!editingPrefab || ctxMenu.index > 0) && (
            <>
              <div className="ed-menu-sep" />
              <button
                type="button"
                className="ed-menu-item is-danger"
                role="menuitem"
                onClick={() => { onDelete(ctxMenu.index); setCtxMenu(null); }}
              >
                <Trash2 size={14} />
                <span>Delete</span>
              </button>
            </>
          )}
        </div>
      )}
    </aside>
  );
}
