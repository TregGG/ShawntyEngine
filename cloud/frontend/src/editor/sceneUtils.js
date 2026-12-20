const CLIPBOARD_KEY = 'shawnty_editor_clipboard_v1';

export function radToDeg(rad) {
  return Math.round(((rad || 0) * 180) / Math.PI * 10) / 10;
}

export function degToRad(deg) {
  return Math.round(((deg || 0) * Math.PI) / 180 * 10000) / 10000;
}

export function getSelectedIndices(selected) {
  if (!selected || selected.type !== 'entity') return [];
  if (Array.isArray(selected.indices) && selected.indices.length > 0) {
    return [...new Set(selected.indices)].sort((a, b) => a - b);
  }
  return typeof selected.index === 'number' ? [selected.index] : [];
}

export function makeEntitySelection(indices) {
  const uniq = [...new Set(indices)].filter((i) => Number.isInteger(i) && i >= 0).sort((a, b) => a - b);
  if (uniq.length === 0) return null;
  return { type: 'entity', index: uniq[0], indices: uniq };
}

export function findParentId(relationships, childId) {
  if (!childId) return null;
  for (const rel of relationships || []) {
    if ((rel.children || []).includes(childId)) return rel.parent;
  }
  return null;
}

export function collectSubtreeIds(relationships, rootId) {
  const visited = new Set();
  if (!rootId) return visited;
  const stack = [rootId];
  while (stack.length > 0) {
    const id = stack.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    const rel = (relationships || []).find((r) => r.parent === id);
    if (rel && Array.isArray(rel.children)) {
      for (const cid of rel.children) {
        if (!visited.has(cid)) stack.push(cid);
      }
    }
  }
  return visited;
}

export function recomputeLocalPosition(doc, entityIndex) {
  const ent = doc.entities[entityIndex];
  if (!ent?.components?.transform) return;
  const parentId = findParentId(doc.relationships, ent.editorId);
  if (!parentId) {
    delete ent.components.transform.localPosition;
    return;
  }
  const parent = doc.entities.find((e) => e.editorId === parentId);
  const pPos = parent?.components?.transform?.position || [0, 0];
  const pos = ent.components.transform.position || [0, 0];
  ent.components.transform.localPosition = [
    Math.round((pos[0] - pPos[0]) * 1000) / 1000,
    Math.round((pos[1] - pPos[1]) * 1000) / 1000,
  ];
}

export function translateSubtree(doc, index, dx, dy) {
  const root = doc.entities[index];
  if (!root) return;
  const ids = collectSubtreeIds(doc.relationships, root.editorId);
  if (ids.size === 0) {
    // Entity had no editorId: just translate itself
    const t = root.components?.transform;
    if (t) {
      const p = t.position || [0, 0];
      t.position = [Math.round((p[0] + dx) * 1000) / 1000, Math.round((p[1] + dy) * 1000) / 1000];
    }
    return;
  }
  for (let i = 0; i < doc.entities.length; i++) {
    const ent = doc.entities[i];
    if (!ids.has(ent.editorId) || !ent.components?.transform) continue;
    const p = ent.components.transform.position || [0, 0];
    ent.components.transform.position = [
      Math.round((p[0] + dx) * 1000) / 1000,
      Math.round((p[1] + dy) * 1000) / 1000,
    ];
  }
  // Only the moved root's localPosition relative to its parent changes
  recomputeLocalPosition(doc, index);
}

// Given a set of selected indices, filter out any index whose ancestor is also selected
export function topLevelIndices(doc, indices) {
  const idSet = new Set(indices.map((i) => doc.entities[i]?.editorId).filter(Boolean));
  return indices.filter((idx) => {
    let cur = findParentId(doc.relationships, doc.entities[idx]?.editorId);
    const seen = new Set();
    while (cur && !seen.has(cur)) {
      seen.add(cur);
      if (idSet.has(cur)) return false;
      cur = findParentId(doc.relationships, cur);
    }
    return true;
  });
}

export function deleteEntitySubtrees(doc, indices, editingPrefab) {
  const filtered = editingPrefab ? indices.filter((i) => i !== 0) : indices;
  if (filtered.length === 0) return doc;
  const removeIds = new Set();
  const removeIndices = new Set();
  for (const idx of filtered) {
    const ent = doc.entities[idx];
    if (!ent) continue;
    removeIndices.add(idx);
    if (ent.editorId) {
      for (const cid of collectSubtreeIds(doc.relationships, ent.editorId)) {
        removeIds.add(cid);
      }
    }
  }
  doc.entities = doc.entities.filter((ent, idx) => !removeIndices.has(idx) && !removeIds.has(ent.editorId));
  doc.relationships = (doc.relationships || [])
    .filter((rel) => !removeIds.has(rel.parent))
    .map((rel) => ({ ...rel, children: (rel.children || []).filter((id) => !removeIds.has(id)) }))
    .filter((rel) => rel.children.length > 0);
  return doc;
}

export function duplicateEntitySubtrees(doc, indices, editingPrefab, offset = [1, 0]) {
  const roots = topLevelIndices(doc, editingPrefab ? indices.filter((i) => i !== 0) : indices);
  if (roots.length === 0) return [];
  const newRootIndices = [];
  const stamp = Date.now();
  let seq = 0;

  for (const rootIdx of roots) {
    const rootEnt = doc.entities[rootIdx];
    if (!rootEnt) continue;
    const subIds = rootEnt.editorId ? collectSubtreeIds(doc.relationships, rootEnt.editorId) : null;
    const oldToNew = new Map();
    const clones = [];

    for (let i = 0; i < doc.entities.length; i++) {
      const ent = doc.entities[i];
      const inSub = subIds ? subIds.has(ent.editorId) : i === rootIdx;
      if (!inSub) continue;
      const clone = structuredClone(ent);
      const newId = `${(ent.editorId || 'ent').slice(0, 28)}_c${stamp}_${seq++}`;
      if (ent.editorId) oldToNew.set(ent.editorId, newId);
      clone.editorId = newId;
      if (i === rootIdx) clone.name = `${ent.name || 'Entity'} (Copy)`;
      if (clone.components?.transform?.position) {
        clone.components.transform.position = [
          Math.round((clone.components.transform.position[0] + offset[0]) * 1000) / 1000,
          Math.round((clone.components.transform.position[1] + offset[1]) * 1000) / 1000,
        ];
      }
      clones.push({ clone, isRoot: i === rootIdx });
    }

    // Clone internal relationships
    for (const rel of [...(doc.relationships || [])]) {
      if (oldToNew.has(rel.parent)) {
        const mappedChildren = (rel.children || []).map((cid) => oldToNew.get(cid)).filter(Boolean);
        if (mappedChildren.length > 0) {
          doc.relationships.push({ parent: oldToNew.get(rel.parent), children: mappedChildren });
        }
      }
    }

    // If root had a parent outside the duplicated subtree, attach the cloned root to the same parent
    const outerParent = findParentId(doc.relationships, rootEnt.editorId);
    const clonedRootId = oldToNew.get(rootEnt.editorId);
    if (outerParent && !oldToNew.has(outerParent) && clonedRootId) {
      const pRel = doc.relationships.find((r) => r.parent === outerParent);
      if (pRel) pRel.children.push(clonedRootId);
    }

    for (const { clone, isRoot } of clones) {
      const idx = doc.entities.length;
      doc.entities.push(clone);
      if (isRoot) {
        newRootIndices.push(idx);
        recomputeLocalPosition(doc, idx);
      }
    }
  }
  return newRootIndices;
}

export function copyEntitiesToClipboard(doc, indices) {
  const roots = topLevelIndices(doc, indices);
  if (roots.length === 0) return 0;
  const keepIds = new Set();
  const rootIdSet = new Set();
  const entities = [];

  for (const rIdx of roots) {
    const r = doc.entities[rIdx];
    if (!r) continue;
    if (r.editorId) {
      rootIdSet.add(r.editorId);
      for (const id of collectSubtreeIds(doc.relationships, r.editorId)) keepIds.add(id);
    }
  }

  for (let i = 0; i < doc.entities.length; i++) {
    const ent = doc.entities[i];
    if (keepIds.has(ent.editorId) || roots.includes(i)) {
      entities.push(structuredClone(ent));
    }
  }
  const relationships = (doc.relationships || [])
    .filter((rel) => keepIds.has(rel.parent))
    .map((rel) => ({ parent: rel.parent, children: (rel.children || []).filter((c) => keepIds.has(c)) }))
    .filter((rel) => rel.children.length > 0);

  const payload = { version: 1, entities, relationships, rootIds: [...rootIdSet] };
  try {
    localStorage.setItem(CLIPBOARD_KEY, JSON.stringify(payload));
  } catch { /* quota */ }
  return roots.length;
}

export function pasteEntitiesFromClipboard(doc, editingPrefab, offset = [1, 0]) {
  let raw;
  try {
    raw = localStorage.getItem(CLIPBOARD_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];
  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(payload?.entities) || payload.entities.length === 0) return [];

  const stamp = Date.now();
  const oldToNew = new Map();
  let seq = 0;
  const pastedRootIndices = [];
  const rootIdSet = new Set(payload.rootIds || []);

  for (const ent of payload.entities) {
    const clone = structuredClone(ent);
    const oldId = ent.editorId || `p_${seq}`;
    const newId = `${oldId.slice(0, 26)}_p${stamp}_${seq++}`;
    oldToNew.set(oldId, newId);
    clone.editorId = newId;
    if (clone.components?.transform?.position) {
      clone.components.transform.position = [
        Math.round((clone.components.transform.position[0] + offset[0]) * 1000) / 1000,
        Math.round((clone.components.transform.position[1] + offset[1]) * 1000) / 1000,
      ];
    }
    const isRoot = rootIdSet.size > 0 ? rootIdSet.has(oldId) : true;
    if (isRoot) delete clone.components?.transform?.localPosition;
    const nextIdx = doc.entities.length;
    doc.entities.push(clone);
    if (isRoot) pastedRootIndices.push(nextIdx);
  }

  for (const rel of payload.relationships || []) {
    const newParent = oldToNew.get(rel.parent);
    const newChildren = (rel.children || []).map((c) => oldToNew.get(c)).filter(Boolean);
    if (newParent && newChildren.length > 0) {
      doc.relationships.push({ parent: newParent, children: newChildren });
    }
  }

  if (editingPrefab && doc.entities[0]?.editorId) {
    const prefabRoot = doc.entities[0].editorId;
    let rel = doc.relationships.find((r) => r.parent === prefabRoot);
    if (!rel) {
      rel = { parent: prefabRoot, children: [] };
      doc.relationships.push(rel);
    }
    for (const idx of pastedRootIndices) {
      rel.children.push(doc.entities[idx].editorId);
      recomputeLocalPosition(doc, idx);
    }
  }

  return pastedRootIndices;
}

export function alignEntities(doc, indices, mode) {
  const roots = topLevelIndices(doc, indices).filter((i) => doc.entities[i]?.components?.transform);
  if (roots.length < 2) return;
  const boxes = roots.map((idx) => {
    const t = doc.entities[idx].components.transform;
    const p = t.position || [0, 0];
    const s = t.size || [1, 1];
    return { idx, x: p[0], y: p[1], w: s[0], h: s[1], left: p[0] - s[0] / 2, right: p[0] + s[0] / 2, top: p[1] + s[1] / 2, bottom: p[1] - s[1] / 2 };
  });

  if (mode === 'left') {
    const minL = Math.min(...boxes.map((b) => b.left));
    for (const b of boxes) translateSubtree(doc, b.idx, minL + b.w / 2 - b.x, 0);
  } else if (mode === 'right') {
    const maxR = Math.max(...boxes.map((b) => b.right));
    for (const b of boxes) translateSubtree(doc, b.idx, maxR - b.w / 2 - b.x, 0);
  } else if (mode === 'centerX') {
    const avg = boxes.reduce((acc, b) => acc + b.x, 0) / boxes.length;
    for (const b of boxes) translateSubtree(doc, b.idx, avg - b.x, 0);
  } else if (mode === 'top') {
    const maxT = Math.max(...boxes.map((b) => b.top));
    for (const b of boxes) translateSubtree(doc, b.idx, 0, maxT - b.h / 2 - b.y);
  } else if (mode === 'bottom') {
    const minB = Math.min(...boxes.map((b) => b.bottom));
    for (const b of boxes) translateSubtree(doc, b.idx, 0, minB + b.h / 2 - b.y);
  } else if (mode === 'centerY') {
    const avg = boxes.reduce((acc, b) => acc + b.y, 0) / boxes.length;
    for (const b of boxes) translateSubtree(doc, b.idx, 0, avg - b.y);
  } else if (mode === 'distributeX' && boxes.length >= 3) {
    boxes.sort((a, b) => a.x - b.x);
    const first = boxes[0].x;
    const last = boxes[boxes.length - 1].x;
    const step = (last - first) / (boxes.length - 1);
    boxes.forEach((b, i) => translateSubtree(doc, b.idx, first + step * i - b.x, 0));
  } else if (mode === 'distributeY' && boxes.length >= 3) {
    boxes.sort((a, b) => a.y - b.y);
    const first = boxes[0].y;
    const last = boxes[boxes.length - 1].y;
    const step = (last - first) / (boxes.length - 1);
    boxes.forEach((b, i) => translateSubtree(doc, b.idx, 0, first + step * i - b.y));
  }
}

// Recursive Prefab <-> Scene Doc conversion (supports arbitrarily nested children)
export function prefabToDoc(prefabJson) {
  const root = prefabJson?.prefab || {};
  const entities = [];
  const relationships = [];
  let seq = 0;

  const visit = (node, parentId, parentWorldPos) => {
    const id = node.editorId || (parentId ? `prefab_child_${seq++}` : 'prefab_root');
    const rawT = node.components?.transform || {};
    const localPos = parentId ? (rawT.localPosition || rawT.position || [0, 0]) : null;
    const worldPos = parentId
      ? [parentWorldPos[0] + localPos[0], parentWorldPos[1] + localPos[1]]
      : (rawT.position || [0, 0]);

    const transform = {
      size: [1, 1],
      rotation: 0,
      ...rawT,
      position: worldPos,
      ...(parentId ? { localPosition: localPos } : {}),
    };

    entities.push({
      editorId: id,
      name: node.name || (parentId ? `Child ${seq}` : 'Prefab'),
      category: node.category || 'Environment',
      components: {
        ...(node.components || {}),
        transform,
      },
    });

    if (Array.isArray(node.children) && node.children.length > 0) {
      const childIds = [];
      for (const ch of node.children) {
        const cid = visit(ch, id, worldPos);
        childIds.push(cid);
      }
      relationships.push({ parent: id, children: childIds });
    }
    return id;
  };

  visit(root, null, [0, 0]);
  return {
    camera: { position: [0, 0], scale: 1 },
    settings: {},
    entities,
    relationships,
    ui: [],
  };
}

export function docToPrefab(doc) {
  const root = doc.entities[0] || {
    editorId: 'prefab_root',
    name: 'Prefab',
    category: 'Environment',
    components: { transform: { position: [0, 0], size: [1, 1], rotation: 0 } },
  };
  const byId = new Map(doc.entities.map((e) => [e.editorId, e]));
  const relMap = new Map((doc.relationships || []).map((r) => [r.parent, r.children || []]));
  const visited = new Set();

  const buildNode = (ent) => {
    visited.add(ent.editorId);
    const node = {
      name: ent.name,
      category: ent.category || 'Environment',
      components: ent.components || {},
    };
    const childIds = relMap.get(ent.editorId) || [];
    const children = [];
    for (const cid of childIds) {
      if (visited.has(cid)) continue;
      const ch = byId.get(cid);
      if (ch) children.push(buildNode(ch));
    }
    if (children.length > 0) node.children = children;
    return node;
  };

  const prefab = buildNode(root);
  // Any stray entities not yet linked in relationships become direct children of root
  for (let i = 1; i < doc.entities.length; i++) {
    const ent = doc.entities[i];
    if (!visited.has(ent.editorId)) {
      if (!prefab.children) prefab.children = [];
      prefab.children.push(buildNode(ent));
    }
  }
  return { version: 1, prefab };
}

// Nested UI tree helpers (path is an array of numeric indices, e.g. [0] or [0, 2])
export function getUiAtPath(uiList, path) {
  if (!Array.isArray(path) || path.length === 0) return null;
  let list = uiList || [];
  let node = null;
  for (const idx of path) {
    node = list[idx];
    if (!node) return null;
    list = node.children || [];
  }
  return node;
}

export function getUiAbsOffset(uiList, path) {
  let ox = 0;
  let oy = 0;
  let list = uiList || [];
  for (let i = 0; i < path.length - 1; i++) {
    const node = list[path[i]];
    if (!node) break;
    ox += node.position?.[0] || 0;
    oy += node.position?.[1] || 0;
    list = node.children || [];
  }
  return [ox, oy];
}

export function setUiAtPath(uiList, path, nextEl) {
  if (!Array.isArray(path) || path.length === 0) return uiList;
  const [head, ...rest] = path;
  if (rest.length === 0) {
    uiList[head] = nextEl;
    return uiList;
  }
  if (uiList[head]) {
    uiList[head].children = uiList[head].children || [];
    setUiAtPath(uiList[head].children, rest, nextEl);
  }
  return uiList;
}

export function deleteUiAtPath(uiList, path) {
  if (!Array.isArray(path) || path.length === 0) return uiList;
  const [head, ...rest] = path;
  if (rest.length === 0) {
    uiList.splice(head, 1);
    return uiList;
  }
  if (uiList[head]?.children) {
    deleteUiAtPath(uiList[head].children, rest);
  }
  return uiList;
}

export function addUiChildAtPath(uiList, path, childEl) {
  const parent = getUiAtPath(uiList, path);
  if (!parent) return null;
  parent.children = parent.children || [];
  const nextIdx = parent.children.length;
  parent.children.push(childEl);
  return [...path, nextIdx];
}

export function flattenUiTree(uiList, parentPath = [], offsetX = 0, offsetY = 0, out = []) {
  (uiList || []).forEach((el, idx) => {
    const path = [...parentPath, idx];
    const absX = offsetX + (el.position?.[0] || 0);
    const absY = offsetY + (el.position?.[1] || 0);
    out.push({ el, path, absPos: [absX, absY], depth: parentPath.length });
    if (Array.isArray(el.children) && el.children.length > 0) {
      flattenUiTree(el.children, path, absX, absY, out);
    }
  });
  return out;
}

export function pathsEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((v, i) => v === b[i]);
}

// Greedy 2D rectangle merge matching C++ TilemapComponent::RebuildMergedColliders()
export function computeMergedTilemapRects(tm) {
  if (!tm || tm.enabled === false) return { tileCount: 0, rects: [] };
  const width = Math.max(1, Math.min(256, Math.round(Number(tm.width) || 24)));
  const height = Math.max(1, Math.min(256, Math.round(Number(tm.height) || 12)));
  const tileSize = Math.max(0.25, Math.min(8, Number(tm.tileSize) || 1));
  const tiles = Array.isArray(tm.tiles) ? tm.tiles : [];
  let tileCount = 0;
  for (let i = 0; i < width * height && i < tiles.length; i++) {
    if (tiles[i] >= 0) tileCount++;
  }
  if (tm.generateColliders === false || tileCount === 0) return { tileCount, rects: [] };

  const visited = new Uint8Array(width * height);
  const isSolid = (c, r) => {
    const idx = r * width + c;
    return idx < tiles.length && tiles[idx] >= 0 && !visited[idx];
  };
  const rects = [];
  for (let r = 0; r < height; r++) {
    for (let c = 0; c < width; c++) {
      if (!isSolid(c, r)) continue;
      let rw = 1;
      while (c + rw < width && isSolid(c + rw, r)) rw++;
      let rh = 1;
      while (r + rh < height) {
        let ok = true;
        for (let dc = 0; dc < rw; dc++) {
          if (!isSolid(c + dc, r + rh)) { ok = false; break; }
        }
        if (!ok) break;
        rh++;
      }
      for (let dr = 0; dr < rh; dr++) {
        for (let dc = 0; dc < rw; dc++) {
          visited[(r + dr) * width + (c + dc)] = 1;
        }
      }
      rects.push({
        col: c,
        row: r,
        cols: rw,
        rows: rh,
        center: [(c + rw * 0.5) * tileSize, (r + rh * 0.5) * tileSize],
        size: [rw * tileSize, rh * tileSize],
      });
    }
  }
  return { tileCount, rects };
}

export function resizeTilemapGrid(tm, nextW, nextH) {
  const oldW = Math.max(1, Math.min(256, Math.round(Number(tm?.width) || 24)));
  const oldH = Math.max(1, Math.min(256, Math.round(Number(tm?.height) || 12)));
  const width = Math.max(1, Math.min(256, Math.round(Number(nextW) || oldW)));
  const height = Math.max(1, Math.min(256, Math.round(Number(nextH) || oldH)));
  const src = Array.isArray(tm?.tiles) ? tm.tiles : [];
  const tiles = new Array(width * height).fill(-1);
  const copyW = Math.min(oldW, width);
  const copyH = Math.min(oldH, height);
  for (let r = 0; r < copyH; r++) {
    for (let c = 0; c < copyW; c++) {
      const si = r * oldW + c;
      if (si < src.length) tiles[r * width + c] = src[si];
    }
  }
  return { ...tm, width, height, tiles };
}
