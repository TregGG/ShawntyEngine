import { useRef, useEffect, useCallback, useState, useMemo } from 'react';
import { Crosshair, RotateCcw, ZoomIn, ZoomOut, Box, Square, Zap, ClipboardPaste, MapPin } from 'lucide-react';
import { getSelectedIndices, makeEntitySelection, flattenUiTree, pathsEqual, getUiAbsOffset, computeMergedTilemapRects } from './sceneUtils';

const CATEGORY_COLORS = {
  Environment: '#64748b',
  Ground: '#22c55e',
  Player: '#3b82f6',
  Enemy: '#ef4444',
  Projectile: '#f59e0b',
  UI: '#a855f7',
};

const LAYER_ORDER = { Background: 0, Foreground: 1, Player: 2, UI: 3 };
const HANDLE_RADIUS = 5;
const AXIS_LEN = 54;
const UI_REF_W = 1280;
const UI_REF_H = 720;
const UI_PPU = 40;

function rotatePoint(x, y, cx, cy, canvasAngle) {
  const dx = x - cx;
  const dy = y - cy;
  const c = Math.cos(canvasAngle);
  const s = Math.sin(canvasAngle);
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
}

function getRotatedCorners(rect, rotation = 0) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const ang = -rotation;
  const pts = [
    { id: 'nw', x: rect.x, y: rect.y },
    { id: 'ne', x: rect.x + rect.w, y: rect.y },
    { id: 'sw', x: rect.x, y: rect.y + rect.h },
    { id: 'se', x: rect.x + rect.w, y: rect.y + rect.h },
  ];
  return pts.map((p) => {
    const r = rotatePoint(p.x, p.y, cx, cy, ang);
    return { id: p.id, x: r.x, y: r.y };
  });
}

function pointInRotatedRect(sx, sy, rect, rotation = 0) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const local = rotatePoint(sx, sy, cx, cy, rotation); // inverse of -rotation
  return (
    local.x >= rect.x &&
    local.x <= rect.x + rect.w &&
    local.y >= rect.y &&
    local.y <= rect.y + rect.h
  );
}

function getRotateHandle(rect, rotation = 0) {
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  const edgeDist = rect.h / 2;
  const knobDist = edgeDist + 26;
  const sinR = Math.sin(rotation);
  const cosR = Math.cos(rotation);
  return {
    cx,
    cy,
    topX: cx - edgeDist * sinR,
    topY: cy - edgeDist * cosR,
    x: cx - knobDist * sinR,
    y: cy - knobDist * cosR,
  };
}

function getEntityRaycasts(entity) {
  const comps = entity?.components;
  if (!comps) return [];
  const out = [];
  if (Array.isArray(comps.raycasts)) {
    for (const r of comps.raycasts) if (r && typeof r === 'object') out.push(r);
  }
  if (comps.raycast && typeof comps.raycast === 'object') {
    out.push(comps.raycast);
  }
  return out;
}

function rotate2D(x, y, rad) {
  if (!rad) return [x, y];
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [x * c - y * s, x * s + y * c];
}

export default function SceneViewport({
  entities,
  uiElements,
  sceneCamera,
  sceneLighting,
  spawnPosition,
  selected,
  onSelect,
  onCaptureUndo,
  onEntityTransform,
  onMoveEntities,
  onDuplicateDrag,
  onEntityColliderChange,
  onEntityRaycastChange,
  onSceneCameraTransform,
  onSpawnTransform,
  onUiTransform,
  onDropAsset,
  onPaintAt,
  onEraseAt,
  onContextAdd,
  onPasteAt,
  camera,
  onCameraChange,
  uiMode,
  tool = 'move',
  brushAsset,
  editCollider,
  tilemapPaint,
  onTilemapPaintCell,
  snapEnabled,
  gridStep = 0.5,
  gizmos = { grid: true, colliders: true, camera: true, names: true, spawn: true, animate: false },
  liveWatch = false,
  liveSnapshot = null,
  spriteCache,
  editingPrefab,
  readOnly = false,
  currentScene = 'main',
  collabPeers = [],
  collabCursors = {},
  entityLocks = {},
  selfSocketId = null,
  onCursorMove,
  onLockEntity,
  onUnlockEntity,
  onLockDenied,
}) {
  const canvasRef = useRef(null);
  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [isDragOver, setIsDragOver] = useState(false);
  const [rotatingDeg, setRotatingDeg] = useState(null);
  const [marquee, setMarquee] = useState(null); // { x0, y0, x1, y1 }
  const [guides, setGuides] = useState([]); // [{ axis: 'x'|'y', val }]
  const [ctxMenu, setCtxMenu] = useState(null); // { x, y, world: [wx, wy] }
  const [animTime, setAnimTime] = useState(0);
  const interactionRef = useRef(null);
  const spaceDownRef = useRef(false);
  const lastCursorEmitRef = useRef(0);
  const lockRefreshRef = useRef(null);

  const releaseActiveLocks = useCallback(() => {
    if (lockRefreshRef.current) {
      clearInterval(lockRefreshRef.current);
      lockRefreshRef.current = null;
    }
    const act = interactionRef.current;
    if (act?.lockedIds?.length) {
      act.lockedIds = [];
      onUnlockEntity?.();
    }
  }, [onUnlockEntity]);

  useEffect(() => () => {
    if (lockRefreshRef.current) clearInterval(lockRefreshRef.current);
  }, []);

  const tryAcquireLocks = (targetEntities) => {
    if (editingPrefab) return [];
    const list = (targetEntities || []).filter((ent) => ent?.editorId);
    for (const ent of list) {
      const existing = entityLocks?.[ent.editorId];
      if (existing && existing.socketId !== selfSocketId) {
        onLockDenied?.(existing, ent.name || 'Entity');
        return null;
      }
    }
    const ids = list.map((ent) => ent.editorId);
    if (ids.length === 0 || !onLockEntity) return ids;

    for (const ent of list) {
      Promise.resolve(onLockEntity(ent.editorId)).then((res) => {
        if (res && res.ok === false && res.lockedBy) {
          // Another collaborator won the race on the server: abort active drag cleanly
          if (interactionRef.current?.lockedIds?.includes(ent.editorId)) {
            if (lockRefreshRef.current) {
              clearInterval(lockRefreshRef.current);
              lockRefreshRef.current = null;
            }
            interactionRef.current = null;
            setRotatingDeg(null);
            setGuides([]);
            onUnlockEntity?.();
          }
          onLockDenied?.(res.lockedBy, ent.name || 'Entity');
        }
      });
    }

    if (lockRefreshRef.current) clearInterval(lockRefreshRef.current);
    lockRefreshRef.current = setInterval(() => {
      const cur = interactionRef.current;
      if (!cur?.lockedIds?.length) {
        clearInterval(lockRefreshRef.current);
        lockRefreshRef.current = null;
        return;
      }
      for (const id of cur.lockedIds) onLockEntity(id);
    }, 2500);

    return ids;
  };

  const hasActiveParticles = useMemo(
    () => !uiMode && (entities || []).some((e) => e?.components?.particles && e.components.particles.enabled !== false && e.components.particles.emitting !== false),
    [entities, uiMode]
  );

  // Lightweight Viewport Animation & Particle Preview loop
  useEffect(() => {
    if ((!gizmos?.animate && !hasActiveParticles) || uiMode) return;
    let rafId = 0;
    const t0 = performance.now();
    let lastDraw = t0;
    const tick = (now) => {
      if (now - lastDraw >= 40) { // ~25fps preview is crisp & super light on CPU
        lastDraw = now;
        setAnimTime((now - t0) / 1000);
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [gizmos?.animate, hasActiveParticles, uiMode]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) {
        spaceDownRef.current = true;
      }
    };
    const onKeyUp = (e) => {
      if (e.code === 'Space') spaceDownRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const snap = useCallback((v, step = gridStep) => {
    if (!snapEnabled) return Math.round(v * 100) / 100;
    const s = step > 0 ? step : 0.5;
    return Math.round(Math.round(v / s) * s * 1000) / 1000;
  }, [snapEnabled, gridStep]);

  const worldToScreen = useCallback((wx, wy, w, h) => ({
    x: w / 2 + (wx - camera.x) * camera.zoom,
    y: h / 2 - (wy - camera.y) * camera.zoom,
  }), [camera]);

  const screenToWorld = useCallback((sx, sy, w, h) => ({
    x: camera.x + (sx - w / 2) / camera.zoom,
    y: camera.y - (sy - h / 2) / camera.zoom,
  }), [camera]);

  const uiRectToScreen = useCallback((pos, size, w, h) => {
    const wx = -(UI_REF_W / 2) / UI_PPU + (pos[0] || 0) / UI_PPU;
    const wy = (UI_REF_H / 2) / UI_PPU - (pos[1] || 0) / UI_PPU;
    const tl = worldToScreen(wx, wy, w, h);
    const br = worldToScreen(wx + (size[0] || 100) / UI_PPU, wy - (size[1] || 40) / UI_PPU, w, h);
    return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y };
  }, [worldToScreen]);

  const entityRectToScreen = useCallback((entity, w, h) => {
    const t = entity.components?.transform || {};
    const pos = t.position || [0, 0];
    const size = t.size || [1, 1];
    const tl = worldToScreen(pos[0] - size[0] / 2, pos[1] + size[1] / 2, w, h);
    const br = worldToScreen(pos[0] + size[0] / 2, pos[1] - size[1] / 2, w, h);
    return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y, pos, size, rot: t.rotation || 0 };
  }, [worldToScreen]);

  const colliderRectToScreen = useCallback((entity, rect, w, h) => {
    const col = entity.components?.collider;
    if (!col || col.autoBounds !== false) return rect;
    const off = col.localOffset || [0, 0];
    const cSize = col.localSize || [1, 1];
    const ctl = worldToScreen(rect.pos[0] + off[0] - cSize[0] / 2, rect.pos[1] + off[1] + cSize[1] / 2, w, h);
    const cbr = worldToScreen(rect.pos[0] + off[0] + cSize[0] / 2, rect.pos[1] + off[1] - cSize[1] / 2, w, h);
    return { x: ctl.x, y: ctl.y, w: cbr.x - ctl.x, h: cbr.y - ctl.y, off, cSize };
  }, [worldToScreen]);

  const cameraRectToScreen = useCallback((w, h) => {
    const camPos = sceneCamera?.position || [0, 0];
    const camScale = sceneCamera?.scale > 0 ? sceneCamera.scale : 1;
    const viewH = 10 * camScale;
    const viewW = viewH * (16 / 9);
    const tl = worldToScreen(camPos[0] - viewW / 2, camPos[1] + viewH / 2, w, h);
    const br = worldToScreen(camPos[0] + viewW / 2, camPos[1] - viewH / 2, w, h);
    return {
      x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y,
      pos: camPos, scale: camScale, viewW, viewH,
      pill: { x: tl.x, y: tl.y - 22, w: 162, h: 20 },
    };
  }, [sceneCamera, worldToScreen]);

  const cameraBoundsRectToScreen = useCallback((w, h) => {
    if (!sceneCamera?.useBounds) return null;
    const rawMin = Array.isArray(sceneCamera.boundsMin) ? sceneCamera.boundsMin : [-30, -15];
    const rawMax = Array.isArray(sceneCamera.boundsMax) ? sceneCamera.boundsMax : [30, 20];
    const minX = Math.min(rawMin[0], rawMax[0]);
    const maxX = Math.max(rawMin[0], rawMax[0]);
    const minY = Math.min(rawMin[1], rawMax[1]);
    const maxY = Math.max(rawMin[1], rawMax[1]);
    const tl = worldToScreen(minX, maxY, w, h);
    const br = worldToScreen(maxX, minY, w, h);
    return {
      x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y,
      boundsMin: [minX, minY],
      boundsMax: [maxX, maxY],
    };
  }, [sceneCamera, worldToScreen]);

  // Selection centroid in screen space (for Move X/Y axis arrows)
  const getSelectionCentroid = useCallback((selIndices, w, h) => {
    const pts = selIndices
      .map((i) => entities[i]?.components?.transform?.position)
      .filter(Boolean);
    if (pts.length === 0) return null;
    const wx = pts.reduce((a, p) => a + p[0], 0) / pts.length;
    const wy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
    return { ...worldToScreen(wx, wy, w, h), wx, wy };
  }, [entities, worldToScreen]);

  const computeAlignmentGuides = useCallback((movingSet, anchorEnt) => {
    if (!anchorEnt?.components?.transform) return [];
    const t = anchorEnt.components.transform;
    const p = t.position || [0, 0];
    const s = t.size || [1, 1];
    const out = [];
    const tol = 0.08;
    const xChecks = [p[0], p[0] - s[0] / 2, p[0] + s[0] / 2];
    const yChecks = [p[1], p[1] - s[1] / 2, p[1] + s[1] / 2];
    for (let i = 0; i < entities.length && out.length < 4; i++) {
      if (movingSet.has(i) || entities[i]?._hidden) continue;
      const ot = entities[i]?.components?.transform;
      if (!ot) continue;
      const op = ot.position || [0, 0];
      const os = ot.size || [1, 1];
      const oxs = [op[0], op[0] - os[0] / 2, op[0] + os[0] / 2];
      const oys = [op[1], op[1] - os[1] / 2, op[1] + os[1] / 2];
      for (const x of xChecks) {
        for (const ox of oxs) {
          if (Math.abs(x - ox) < tol && !out.some((g) => g.axis === 'x' && Math.abs(g.val - ox) < 0.01)) {
            out.push({ axis: 'x', val: ox });
          }
        }
      }
      for (const y of yChecks) {
        for (const oy of oys) {
          if (Math.abs(y - oy) < tol && !out.some((g) => g.axis === 'y' && Math.abs(g.val - oy) < 0.01)) {
            out.push({ axis: 'y', val: oy });
          }
        }
      }
    }
    return out;
  }, [entities]);

  // --- Main canvas render ---
  const render = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (w === 0 || h === 0) return;

    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = editingPrefab ? '#151314' : '#100E0F';
    ctx.fillRect(0, 0, w, h);

    const zoom = camera.zoom;
    const startWorld = screenToWorld(0, h, w, h);
    const endWorld = screenToWorld(w, 0, w, h);

    // Grid
    if (gizmos.grid) {
      const step = zoom < 18 ? Math.max(2, gridStep * 4) : (gridStep * zoom >= 12 ? gridStep : 1);
      if (step * zoom >= 8) {
        ctx.strokeStyle = '#181a2a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        const sx0 = Math.floor(startWorld.x / step) * step;
        for (let gx = sx0; gx <= endWorld.x; gx += step) {
          const sx = Math.round(worldToScreen(gx, 0, w, h).x) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
        }
        const sy0 = Math.floor(startWorld.y / step) * step;
        for (let gy = sy0; gy <= endWorld.y; gy += step) {
          const sy = Math.round(worldToScreen(0, gy, w, h).y) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(w, sy);
        }
        ctx.stroke();

        // Major 5-unit grid
        ctx.strokeStyle = '#202338';
        ctx.beginPath();
        const mx0 = Math.floor(startWorld.x / 5) * 5;
        for (let gx = mx0; gx <= endWorld.x; gx += 5) {
          const sx = Math.round(worldToScreen(gx, 0, w, h).x) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
        }
        const my0 = Math.floor(startWorld.y / 5) * 5;
        for (let gy = my0; gy <= endWorld.y; gy += 5) {
          const sy = Math.round(worldToScreen(0, gy, w, h).y) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(w, sy);
        }
        ctx.stroke();
      }
    }

    // Origin axes
    const origin = worldToScreen(0, 0, w, h);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.32)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(origin.y) + 0.5);
    ctx.lineTo(w, Math.round(origin.y) + 0.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(34, 197, 94, 0.32)';
    ctx.beginPath();
    ctx.moveTo(Math.round(origin.x) + 0.5, 0);
    ctx.lineTo(Math.round(origin.x) + 0.5, h);
    ctx.stroke();

    // Draggable Player Spawn marker in World mode
    if (!uiMode && !editingPrefab && gizmos.spawn) {
      const sp = spawnPosition || [0, 0];
      const spScreen = worldToScreen(sp[0], sp[1], w, h);
      const isSpawnSel = selected?.type === 'spawn';
      ctx.save();
      ctx.strokeStyle = isSpawnSel ? '#60a5fa' : 'rgba(59, 130, 246, 0.65)';
      ctx.fillStyle = isSpawnSel ? 'rgba(59, 130, 246, 0.25)' : 'rgba(59, 130, 246, 0.14)';
      ctx.lineWidth = isSpawnSel ? 2 : 1.25;
      ctx.setLineDash(isSpawnSel ? [] : [4, 3]);
      ctx.beginPath();
      ctx.arc(spScreen.x, spScreen.y, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = isSpawnSel ? '#ffffff' : 'rgba(147, 197, 253, 0.9)';
      ctx.beginPath();
      ctx.moveTo(spScreen.x, spScreen.y - 5);
      ctx.lineTo(spScreen.x + 5, spScreen.y);
      ctx.lineTo(spScreen.x, spScreen.y + 5);
      ctx.lineTo(spScreen.x - 5, spScreen.y);
      ctx.closePath();
      ctx.fill();

      if (zoom >= 18 || isSpawnSel) {
        ctx.fillStyle = isSpawnSel ? '#93c5fd' : 'rgba(147, 197, 253, 0.78)';
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(`Player Spawn (${sp[0].toFixed(1)}, ${sp[1].toFixed(1)})`, spScreen.x, spScreen.y + 17);
      }
      ctx.restore();
    }

    // Game Camera bounds preview
    if (!uiMode && !editingPrefab && gizmos.camera) {
      const cr = cameraRectToScreen(w, h);
      const cbr = cameraBoundsRectToScreen(w, h);
      const isCamSelected = selected?.type === 'camera';

      // World Bounds clamp rectangle (amber dashed box + draggable handles when camera is selected)
      if (cbr) {
        ctx.save();
        ctx.strokeStyle = isCamSelected ? '#FFB454' : 'rgba(255, 180, 84, 0.45)';
        ctx.lineWidth = isCamSelected ? 2 : 1.25;
        ctx.setLineDash([8, 6]);
        ctx.strokeRect(cbr.x, cbr.y, cbr.w, cbr.h);
        ctx.setLineDash([]);

        ctx.fillStyle = isCamSelected ? 'rgba(66, 40, 12, 0.92)' : 'rgba(33, 31, 32, 0.85)';
        ctx.strokeStyle = isCamSelected ? '#FFB454' : 'rgba(255, 180, 84, 0.45)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(cbr.x, cbr.y - 20, 108, 18, 4);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = isCamSelected ? '#FFE2B8' : 'rgba(255, 210, 150, 0.85)';
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('Camera Bounds', cbr.x + 7, cbr.y - 11);

        if (isCamSelected) {
          for (const handle of getRotatedCorners(cbr, 0)) {
            ctx.fillStyle = '#2B1F12';
            ctx.strokeStyle = '#FFB454';
            ctx.lineWidth = 2;
            ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
            ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          }
        }
        ctx.restore();
      }

      ctx.save();
      ctx.strokeStyle = isCamSelected ? '#7BD0FF' : 'rgba(143, 111, 109, 0.55)';
      ctx.lineWidth = isCamSelected ? 2 : 1.25;
      ctx.setLineDash(isCamSelected ? [] : [6, 5]);
      ctx.strokeRect(cr.x, cr.y, cr.w, cr.h);
      ctx.setLineDash([]);

      // Inner follow deadzone box when Main Camera is selected
      if (isCamSelected && sceneCamera?.followPlayer && Array.isArray(sceneCamera.deadzone)) {
        const dzX = Math.max(0, Number(sceneCamera.deadzone[0]) || 0);
        const dzY = Math.max(0, Number(sceneCamera.deadzone[1]) || 0);
        if (dzX > 0.01 || dzY > 0.01) {
          const dzW = dzX * 2 * camera.zoom;
          const dzH = dzY * 2 * camera.zoom;
          const dcx = cr.x + cr.w / 2;
          const dcy = cr.y + cr.h / 2;
          ctx.strokeStyle = 'rgba(123, 208, 255, 0.65)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(dcx - dzW / 2, dcy - dzH / 2, dzW, dzH);
          ctx.setLineDash([]);
        }
      }

      ctx.fillStyle = isCamSelected ? '#004C69' : 'rgba(33, 31, 32, 0.94)';
      ctx.strokeStyle = isCamSelected ? '#7BD0FF' : 'rgba(143, 111, 109, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cr.pill.x, cr.pill.y, cr.pill.w, cr.pill.h, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isCamSelected ? '#ffffff' : '#cbd5e1';
      ctx.font = '600 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(
        `Main Camera · ${cr.scale.toFixed(1)}x${sceneCamera?.followPlayer ? ' · Follow' : ''}`,
        cr.pill.x + 8,
        cr.pill.y + cr.pill.h / 2
      );

      const ccx = cr.x + cr.w / 2;
      const ccy = cr.y + cr.h / 2;
      ctx.strokeStyle = isCamSelected ? '#7BD0FF' : 'rgba(143, 111, 109, 0.5)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(ccx - 7, ccy); ctx.lineTo(ccx + 7, ccy);
      ctx.moveTo(ccx, ccy - 7); ctx.lineTo(ccx, ccy + 7);
      ctx.stroke();

      if (isCamSelected) {
        for (const handle of getRotatedCorners(cr, 0)) {
          ctx.fillStyle = '#E7E1E2';
          ctx.strokeStyle = '#7BD0FF';
          ctx.lineWidth = 2;
          ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
        }
      }
      ctx.restore();
    }

    // World entities (sorted by layer)
    const selIndices = getSelectedIndices(selected);
    const selSet = new Set(selIndices);

    const indexed = entities.map((entity, index) => ({
      entity,
      index,
      z: LAYER_ORDER[entity.components?.sprite?.layer] ?? 1,
    }));
    indexed.sort((a, b) => a.z - b.z || a.index - b.index);

    for (const { entity, index } of indexed) {
      if (entity._hidden) continue;
      const t = entity.components?.transform;
      if (!t) continue;
      const rect = entityRectToScreen(entity, w, h);
      const isSelected = !uiMode && selSet.has(index);
      const rot = -(t.rotation || 0);

      const spriteComp = entity.components?.sprite;
      const animComp = entity.components?.animator;
      let frameIdx = spriteComp?.frameIndex || 0;
      if (gizmos?.animate && animComp && spriteComp?.objectId && spriteCache.resolveAnimatedFrame) {
        const animFrame = spriteCache.resolveAnimatedFrame(
          animComp.objectId || spriteComp.objectId,
          animComp.defaultClip,
          animTime,
          animComp.speed ?? 1,
          animComp.loop !== false
        );
        if (animFrame !== null) frameIdx = animFrame;
      }
      const resolved = spriteComp?.objectId
        ? spriteCache.resolveSprite(spriteComp.objectId, frameIdx)
        : null;

      ctx.save();
      if (uiMode) ctx.globalAlpha = 0.14;

      const cx = rect.x + rect.w / 2;
      const cy = rect.y + rect.h / 2;
      if (rot !== 0) {
        ctx.translate(cx, cy);
        ctx.rotate(rot);
        ctx.translate(-cx, -cy);
      }

      if (resolved) {
        const { image, frame } = resolved;
        ctx.imageSmoothingEnabled = false;
        const sx = Math.max(0, Math.min(frame.x || 0, image.naturalWidth - 1));
        const sy = Math.max(0, Math.min(frame.y || 0, image.naturalHeight - 1));
        const sw = Math.max(1, Math.min(frame.w || image.naturalWidth, image.naturalWidth - sx));
        const sh = Math.max(1, Math.min(frame.h || image.naturalHeight, image.naturalHeight - sy));
        ctx.drawImage(image, sx, sy, sw, sh, rect.x, rect.y, rect.w, rect.h);
      } else {
        const color = CATEGORY_COLORS[entity.category] || '#64748b';
        ctx.fillStyle = color;
        ctx.globalAlpha = uiMode ? 0.08 : 0.25;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.globalAlpha = uiMode ? 0.14 : 0.9;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      }

      // 2D Tilemap cells, grid outline & auto-merged colliders preview
      if (!uiMode && entity.components?.tilemap && entity.components.tilemap.enabled !== false) {
        const tm = entity.components.tilemap;
        const origin = t.position || [0, 0];
        const ts = Math.max(0.25, Math.min(8, Number(tm.tileSize) || 1));
        const tmW = Math.max(1, Math.min(256, Math.round(Number(tm.width) || 16)));
        const tmH = Math.max(1, Math.min(256, Math.round(Number(tm.height) || 8)));
        const tiles = Array.isArray(tm.tiles) ? tm.tiles : [];
        const cellPx = ts * zoom;

        ctx.save();
        ctx.imageSmoothingEnabled = false;
        for (let r = 0; r < tmH; r++) {
          for (let c = 0; c < tmW; c++) {
            const tid = tiles[r * tmW + c];
            if (tid === undefined || tid < 0) continue;
            const tl = worldToScreen(origin[0] + c * ts, origin[1] + (r + 1) * ts, w, h);
            if (tl.x + cellPx < 0 || tl.x > w || tl.y + cellPx < 0 || tl.y > h) continue;
            const res = tm.objectId ? spriteCache.resolveSprite(tm.objectId, tid) : null;
            if (res) {
              const { image, frame } = res;
              const fsx = Math.max(0, Math.min(frame.x || 0, image.naturalWidth - 1));
              const fsy = Math.max(0, Math.min(frame.y || 0, image.naturalHeight - 1));
              const fsw = Math.max(1, Math.min(frame.w || image.naturalWidth, image.naturalWidth - fsx));
              const fsh = Math.max(1, Math.min(frame.h || image.naturalHeight, image.naturalHeight - fsy));
              ctx.drawImage(image, fsx, fsy, fsw, fsh, tl.x, tl.y, cellPx, cellPx);
            } else {
              ctx.fillStyle = 'rgba(52, 211, 153, 0.35)';
              ctx.fillRect(tl.x, tl.y, cellPx, cellPx);
            }
          }
        }

        // Auto-merged collider wireframe outlines
        if (gizmos.colliders && tm.generateColliders !== false) {
          const { rects } = computeMergedTilemapRects(tm);
          ctx.strokeStyle = isSelected ? '#34d399' : 'rgba(52, 211, 153, 0.55)';
          ctx.lineWidth = isSelected ? 2 : 1;
          for (const mr of rects) {
            const tl = worldToScreen(origin[0] + mr.center[0] - mr.size[0] * 0.5, origin[1] + mr.center[1] + mr.size[1] * 0.5, w, h);
            ctx.strokeRect(tl.x, tl.y, mr.size[0] * zoom, mr.size[1] * zoom);
          }
        }

        // Grid frame & paint hover preview when selected
        if (isSelected) {
          const gtl = worldToScreen(origin[0], origin[1] + tmH * ts, w, h);
          const gw = tmW * ts * zoom;
          const gh = tmH * ts * zoom;
          ctx.strokeStyle = tilemapPaint?.active ? 'rgba(123, 208, 255, 0.85)' : 'rgba(148, 163, 184, 0.45)';
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 4]);
          ctx.strokeRect(gtl.x, gtl.y, gw, gh);
          ctx.setLineDash([]);

          if (tilemapPaint?.active && cursorWorld) {
            const hc = Math.floor((cursorWorld.x - origin[0]) / ts);
            const hr = Math.floor((cursorWorld.y - origin[1]) / ts);
            if (hc >= 0 && hc < tmW && hr >= 0 && hr < tmH) {
              const htl = worldToScreen(origin[0] + hc * ts, origin[1] + (hr + 1) * ts, w, h);
              ctx.fillStyle = 'rgba(123, 208, 255, 0.25)';
              ctx.fillRect(htl.x, htl.y, cellPx, cellPx);
              ctx.strokeStyle = '#7BD0FF';
              ctx.lineWidth = 2;
              ctx.strokeRect(htl.x, htl.y, cellPx, cellPx);
            }
          }
        }
        ctx.restore();
      }

      // Collider overlay
      if (!uiMode && gizmos.colliders && entity.components?.collider && entity.components.collider.enabled !== false) {
        const col = entity.components.collider;
        const cRect = colliderRectToScreen(entity, rect, w, h);
        const editingThisCol = isSelected && editCollider && selIndices.length === 1;
        ctx.strokeStyle = col.isTrigger ? '#f59e0b' : '#22c55e';
        ctx.lineWidth = editingThisCol ? 2.25 : isSelected ? 1.75 : 1;
        if (col.isTrigger) ctx.setLineDash([5, 4]);
        ctx.strokeRect(cRect.x, cRect.y, cRect.w, cRect.h);
        if (col.isTrigger) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
          ctx.fillRect(cRect.x, cRect.y, cRect.w, cRect.h);
          ctx.setLineDash([]);
        }
      }

      // Physics Effector gizmo (directional arrow / radial rings / surface stripes)
      if (!uiMode && gizmos.colliders && entity.components?.effector && entity.components.effector.enabled !== false) {
        const eff = entity.components.effector;
        const mode = eff.mode || 'bounce';
        const cRect = entity.components?.collider ? colliderRectToScreen(entity, rect, w, h) : rect;
        const ecx = cRect.x + cRect.w / 2;
        const ecy = cRect.y + cRect.h / 2;
        const strength = Number(eff.strength ?? 21);
        const effColor = mode === 'radial' && strength < 0
          ? '#c084fc'
          : mode === 'surface'
            ? '#38bdf8'
            : '#2dd4bf';

        ctx.save();
        ctx.strokeStyle = isSelected ? effColor : `${effColor}cc`;
        ctx.fillStyle = isSelected ? effColor : `${effColor}cc`;
        ctx.lineWidth = isSelected ? 2 : 1.5;

        if (mode === 'bounce' || mode === 'impulse' || mode === 'force') {
          const dir = Array.isArray(eff.direction) && eff.direction.length >= 2 ? eff.direction : [0, 1];
          let dx = Number(dir[0]) || 0;
          let dy = -(Number(dir[1]) || 0); // screen Y is inverted from world Y
          const len = Math.hypot(dx, dy);
          if (len < 1e-5) { dx = 0; dy = -1; } else { dx /= len; dy /= len; }
          const arrowLen = Math.max(18, Math.min(48, Math.min(cRect.w, cRect.h) * 0.7 + 12));
          const sx = ecx - dx * (arrowLen * 0.35);
          const sy = ecy - dy * (arrowLen * 0.35);
          const ex = ecx + dx * (arrowLen * 0.65);
          const ey = ecy + dy * (arrowLen * 0.65);

          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(ex, ey);
          ctx.stroke();

          const ang = Math.atan2(ey - sy, ex - sx);
          const head = 7;
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - head * Math.cos(ang - 0.55), ey - head * Math.sin(ang - 0.55));
          ctx.lineTo(ex - head * Math.cos(ang + 0.55), ey - head * Math.sin(ang + 0.55));
          ctx.closePath();
          ctx.fill();

          if (mode === 'impulse' || mode === 'force') {
            const mx = (sx + ex) * 0.5;
            const my = (sy + ey) * 0.5;
            ctx.beginPath();
            ctx.moveTo(mx - 5 * Math.cos(ang - 0.65), my - 5 * Math.sin(ang - 0.65));
            ctx.lineTo(mx, my);
            ctx.lineTo(mx - 5 * Math.cos(ang + 0.65), my - 5 * Math.sin(ang + 0.65));
            ctx.stroke();
          }
        } else if (mode === 'radial') {
          const rMax = Math.max(10, Math.min(cRect.w, cRect.h) * 0.42);
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.arc(ecx, ecy, rMax, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(ecx, ecy, rMax * 0.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(ecx, ecy, 2.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (mode === 'surface') {
          ctx.globalAlpha = 0.28;
          ctx.fillRect(cRect.x, cRect.y, cRect.w, cRect.h);
          ctx.globalAlpha = 0.85;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(cRect.x + 2, cRect.y + 2, Math.max(0, cRect.w - 4), Math.max(0, cRect.h - 4));
          ctx.setLineDash([]);
        }
        ctx.restore();
      }

      // Selection outline (rotated in local space!)
      if (isSelected) {
        ctx.strokeStyle = entity._locked ? '#8F6F6D' : '#7BD0FF';
        ctx.lineWidth = 2;
        if (entity._locked) ctx.setLineDash([4, 3]);
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
        ctx.setLineDash([]);
      }
      ctx.restore();

      // Single-entity visual collider edit handles
      if (isSelected && editCollider && selIndices.length === 1 && entity.components?.collider && !entity._locked) {
        const cRect = colliderRectToScreen(entity, rect, w, h);
        const colColor = entity.components.collider.isTrigger ? '#f59e0b' : '#22c55e';
        for (const handle of getRotatedCorners(cRect, 0)) {
          ctx.fillStyle = '#090b10';
          ctx.strokeStyle = colColor;
          ctx.lineWidth = 2;
          ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
        }
      } else if (isSelected && selIndices.length === 1 && !entity._locked && tool !== 'hand' && tool !== 'brush') {
        // Rotated corner resize handles (in move & scale tools)
        if (tool === 'move' || tool === 'scale') {
          for (const handle of getRotatedCorners(rect, t.rotation || 0)) {
            ctx.fillStyle = '#E7E1E2';
            ctx.strokeStyle = '#7BD0FF';
            ctx.lineWidth = 2;
            ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
            ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          }
        }

        // Rotate ring (in rotate tool) + rotate knob (in move & rotate tools)
        const rotHandle = getRotateHandle(rect, t.rotation || 0);
        if (tool === 'rotate') {
          ctx.save();
          const radius = Math.max(rect.w, rect.h) * 0.5 + 18;
          ctx.strokeStyle = 'rgba(123, 208, 255, 0.65)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.arc(rotHandle.cx, rotHandle.cy, radius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
        if (tool === 'move' || tool === 'rotate') {
          ctx.save();
          ctx.strokeStyle = '#7BD0FF';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(rotHandle.topX, rotHandle.topY);
          ctx.lineTo(rotHandle.x, rotHandle.y);
          ctx.stroke();

          ctx.fillStyle = rotatingDeg !== null ? '#FF5451' : '#100E0F';
          ctx.strokeStyle = '#7BD0FF';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(rotHandle.x, rotHandle.y, 5.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          if (rotatingDeg !== null) {
            const label = `${rotatingDeg}°`;
            ctx.font = '600 11px JetBrains Mono, monospace';
            const tw = ctx.measureText(label).width + 10;
            const bx = rotHandle.x + 12;
            const by = rotHandle.y - 10;
            ctx.fillStyle = 'rgba(29, 27, 28, 0.96)';
            ctx.strokeStyle = '#7BD0FF';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx, by, tw, 20, 4);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = '#f8fafc';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, bx + 5, by + 10);
          }
          ctx.restore();
        }
      }

      // Raycast sensor gizmos (always drawn in world space matching C++ physics!)
      if (!uiMode && gizmos.colliders && entity.components?.mover && entity.components.mover.enabled !== false) {
        const mv = entity.components.mover;
        const ePos = t.position || [0, 0];
        const off = Array.isArray(mv.offset) && mv.offset.length >= 2 ? mv.offset : [4, 0];
        const ox = Number(off[0]) || 0;
        const oy = Number(off[1]) || 0;
        const mode = mv.mode || 'pingpong';

        ctx.save();
        ctx.strokeStyle = isSelected ? '#a78bfa' : 'rgba(167, 139, 250, 0.58)';
        ctx.fillStyle = isSelected ? '#a78bfa' : 'rgba(167, 139, 250, 0.58)';
        ctx.lineWidth = isSelected ? 2 : 1.25;
        ctx.setLineDash([5, 4]);

        if (mode === 'orbit') {
          const c = worldToScreen(ePos[0], ePos[1], w, h);
          const rx = Math.abs(ox) * zoom;
          const ry = Math.abs(oy) * zoom;
          if (rx > 1 || ry > 1) {
            ctx.beginPath();
            ctx.ellipse(c.x, c.y, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
            ctx.stroke();
          }
        } else {
          const pA = worldToScreen(ePos[0] - ox, ePos[1] - oy, w, h);
          const pB = worldToScreen(ePos[0] + ox, ePos[1] + oy, w, h);
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.stroke();
          ctx.setLineDash([]);
          for (const pt of [pA, pB]) {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, isSelected ? 4 : 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        ctx.setLineDash([]);
        ctx.restore();
      }

      // Live 2D Particle Emitter preview & emission cone gizmo
      if (!uiMode && entity.components?.particles && entity.components.particles.enabled !== false) {
        const pc = entity.components.particles;
        const ePos = t.position || [0, 0];
        const eRot = t.rotation || 0;
        const [ox, oy] = rotate2D(pc.localOffset?.[0] || 0, pc.localOffset?.[1] || 0, eRot);
        const origW = [ePos[0] + ox, ePos[1] + oy];
        const rate = Math.max(0, Math.min(80, Number(pc.emitRate ?? 22)));
        const ltMin = Math.max(0.08, Number(pc.lifetimeMin ?? 0.25));
        const ltMax = Math.max(ltMin, Number(pc.lifetimeMax ?? 0.65));
        const spMin = Math.max(0, Number(pc.speedMin ?? 1.5));
        const spMax = Math.max(spMin, Number(pc.speedMax ?? 4.5));
        const ang0 = Number(pc.angleDeg ?? 90);
        const spr = Math.max(0, Math.min(360, Number(pc.spreadDeg ?? 60)));
        const grav = Number(pc.gravity ?? -6);
        const drag = Math.max(0, Number(pc.drag ?? 1.2));
        const sz0 = Math.max(0.02, Number(pc.sizeStart ?? 0.24));
        const sz1 = Math.max(0, Number(pc.sizeEnd ?? 0.04));
        const c0 = Array.isArray(pc.colorStart) ? pc.colorStart : [1, 0.85, 0.3, 1];
        const c1 = Array.isArray(pc.colorEnd) ? pc.colorEnd : [1, 0.32, 0.2, 0];
        const shape = pc.shape || 'circle';
        const rad = Math.max(0, Number(pc.spawnRadius ?? 0.12));

        if (pc.emitting !== false && rate > 0) {
          const sampleCount = Math.max(6, Math.min(36, Math.round(rate * ((ltMin + ltMax) * 0.5))));
          const hash01 = (n) => {
            const x = Math.sin(n * 127.1 + index * 311.7) * 43758.5453;
            return x - Math.floor(x);
          };
          ctx.save();
          if (pc.additive !== false) ctx.globalCompositeOperation = 'lighter';
          for (let k = 0; k < sampleCount; k++) {
            const life = ltMin + (ltMax - ltMin) * hash01(k * 3 + 1);
            const age = ((animTime + hash01(k * 7 + 2) * life) % life);
            const u = age / life;
            const deg = ang0 + (hash01(k * 5 + 3) - 0.5) * spr;
            const rRad = (deg * Math.PI) / 180;
            const spd = spMin + (spMax - spMin) * hash01(k * 11 + 4);
            const jAng = hash01(k * 13 + 5) * Math.PI * 2;
            const jRad = Math.sqrt(hash01(k * 17 + 6)) * rad;
            const damp = drag > 0.01 ? (1 - Math.exp(-drag * age)) / drag : age;
            const px = origW[0] + Math.cos(jAng) * jRad + Math.cos(rRad) * spd * damp;
            const py = origW[1] + Math.sin(jAng) * jRad + Math.sin(rRad) * spd * damp + 0.5 * grav * age * age;
            const scr = worldToScreen(px, py, w, h);
            const pxSize = Math.max(1.5, (sz0 + (sz1 - sz0) * u) * zoom);
            const rr = Math.round(((c0[0] ?? 1) + ((c1[0] ?? 1) - (c0[0] ?? 1)) * u) * 255);
            const gg = Math.round(((c0[1] ?? 0.85) + ((c1[1] ?? 0.32) - (c0[1] ?? 0.85)) * u) * 255);
            const bb = Math.round(((c0[2] ?? 0.3) + ((c1[2] ?? 0.2) - (c0[2] ?? 0.3)) * u) * 255);
            const aa = Math.max(0, Math.min(1, (c0[3] ?? 1) + ((c1[3] ?? 0) - (c0[3] ?? 1)) * u));
            if (aa <= 0.01) continue;
            ctx.fillStyle = `rgba(${rr},${gg},${bb},${aa.toFixed(3)})`;
            const half = pxSize * 0.5;
            if (shape === 'square') {
              ctx.fillRect(scr.x - half, scr.y - half, pxSize, pxSize);
            } else if (shape === 'spark') {
              ctx.beginPath();
              ctx.moveTo(scr.x, scr.y - half);
              ctx.lineTo(scr.x + half, scr.y);
              ctx.lineTo(scr.x, scr.y + half);
              ctx.lineTo(scr.x - half, scr.y);
              ctx.closePath();
              ctx.fill();
            } else {
              ctx.beginPath();
              ctx.arc(scr.x, scr.y, half, 0, Math.PI * 2);
              ctx.fill();
            }
          }
          ctx.restore();
        }

        if (isSelected && gizmos.colliders) {
          const oScr = worldToScreen(origW[0], origW[1], w, h);
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.7)';
          ctx.lineWidth = 1.25;
          ctx.setLineDash([4, 3]);
          if (rad > 0.02) {
            ctx.beginPath();
            ctx.arc(oScr.x, oScr.y, rad * zoom, 0, Math.PI * 2);
            ctx.stroke();
          }
          const coneLen = Math.min(80, Math.max(24, ((spMin + spMax) * 0.3) * zoom));
          const a1 = -((ang0 - spr * 0.5) * Math.PI) / 180;
          const a2 = -((ang0 + spr * 0.5) * Math.PI) / 180;
          ctx.beginPath();
          ctx.moveTo(oScr.x, oScr.y);
          ctx.lineTo(oScr.x + Math.cos(a1) * coneLen, oScr.y + Math.sin(a1) * coneLen);
          ctx.moveTo(oScr.x, oScr.y);
          ctx.lineTo(oScr.x + Math.cos(a2) * coneLen, oScr.y + Math.sin(a2) * coneLen);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (!uiMode && gizmos.colliders) {
        const rays = getEntityRaycasts(entity);
        if (rays.length > 0) {
          const ePos = t.position || [0, 0];
          const eRot = t.rotation || 0;
          const showHandles = isSelected && selIndices.length === 1 && !entity._locked && !editCollider;
          for (let ri = 0; ri < rays.length; ri++) {
            const ray = rays[ri];
            if (ray.enabled === false) continue;
            const useRot = ray.rotateWithEntity !== false ? eRot : 0;
            const [ox, oy] = rotate2D(ray.offset?.[0] || 0, ray.offset?.[1] || 0, useRot);
            let [dx, dy] = rotate2D(ray.direction?.[0] ?? 1, ray.direction?.[1] ?? 0, useRot);
            const dLen = Math.hypot(dx, dy);
            if (dLen < 1e-6) { dx = 1; dy = 0; } else { dx /= dLen; dy /= dLen; }
            const rLen = Math.max(0.05, Number(ray.length) || 3);
            const startW = [ePos[0] + ox, ePos[1] + oy];
            const endW = [startW[0] + dx * rLen, startW[1] + dy * rLen];
            const p0 = worldToScreen(startW[0], startW[1], w, h);
            const p1 = worldToScreen(endW[0], endW[1], w, h);

            ctx.save();
            ctx.strokeStyle = isSelected ? '#38bdf8' : 'rgba(56, 189, 248, 0.65)';
            ctx.fillStyle = isSelected ? '#38bdf8' : 'rgba(56, 189, 248, 0.65)';
            ctx.lineWidth = isSelected ? 2 : 1.25;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();

            // Origin dot
            ctx.beginPath();
            ctx.arc(p0.x, p0.y, isSelected ? 3 : 2, 0, Math.PI * 2);
            ctx.fill();

            // Arrowhead at tip
            const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
            const headLen = isSelected ? 9 : 7;
            ctx.beginPath();
            ctx.moveTo(p1.x, p1.y);
            ctx.lineTo(p1.x - headLen * Math.cos(ang - 0.45), p1.y - headLen * Math.sin(ang - 0.45));
            ctx.lineTo(p1.x - headLen * Math.cos(ang + 0.45), p1.y - headLen * Math.sin(ang + 0.45));
            ctx.closePath();
            ctx.fill();

            // Draggable tip handle when single entity selected
            if (showHandles) {
              ctx.fillStyle = '#090b10';
              ctx.strokeStyle = '#38bdf8';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(p1.x, p1.y, 5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }

            // Ray name label
            if (isSelected || zoom >= 32) {
              const label = ray.name || `ray_${ri + 1}`;
              ctx.font = '600 10px JetBrains Mono, monospace';
              ctx.fillStyle = isSelected ? '#bae6fd' : 'rgba(186, 230, 253, 0.72)';
              ctx.textAlign = 'left';
              ctx.textBaseline = 'middle';
              ctx.fillText(label, p1.x + 8, p1.y);
            }
            ctx.restore();
          }
        }
      }

      // Entity name label
      if (!uiMode && gizmos.names && (isSelected || zoom >= 24)) {
        ctx.fillStyle = isSelected ? '#f8fafc' : 'rgba(203, 213, 225, 0.72)';
        ctx.font = `${isSelected ? '600 ' : ''}11px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(entity.name || 'Entity', rect.x + rect.w / 2, rect.y - 5);
      }

      // Light 2D radius & spotlight cone gizmo + subtle additive bloom preview
      if (!uiMode && entity.components?.light2d && entity.components.light2d.enabled !== false) {
        const l = entity.components.light2d;
        const ePos = t.position || [0, 0];
        const eRot = t.rotation || 0;
        const lx = ePos[0] + (l.localOffset?.[0] || 0);
        const ly = ePos[1] + (l.localOffset?.[1] || 0);
        const lp = worldToScreen(lx, ly, w, h);
        const radPx = Math.max(8, (Number(l.radius) || 6) * zoom);
        const lc = Array.isArray(l.color) && l.color.length >= 3 ? l.color : [1, 0.85, 0.55];
        const r255 = Math.round(Math.max(0, Math.min(1, lc[0])) * 255);
        const g255 = Math.round(Math.max(0, Math.min(1, lc[1])) * 255);
        const b255 = Math.round(Math.max(0, Math.min(1, lc[2])) * 255);
        const glowAlpha = Math.max(0.06, Math.min(0.45, (Number(l.glow ?? 0.22) + (sceneLighting?.enabled ? 0.14 : 0)) * (Number(l.intensity ?? 1.4) / 1.5)));

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const grad = ctx.createRadialGradient(lp.x, lp.y, 0, lp.x, lp.y, radPx);
        grad.addColorStop(0, `rgba(${r255}, ${g255}, ${b255}, ${glowAlpha.toFixed(3)})`);
        grad.addColorStop(1, `rgba(${r255}, ${g255}, ${b255}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        const outerDeg = Math.max(1, Math.min(360, Number(l.outerAngleDeg ?? 360)));
        if (outerDeg < 359) {
          const halfRad = (outerDeg * 0.5 * Math.PI) / 180;
          ctx.moveTo(lp.x, lp.y);
          ctx.arc(lp.x, lp.y, radPx, -eRot - halfRad, -eRot + halfRad);
          ctx.closePath();
        } else {
          ctx.arc(lp.x, lp.y, radPx, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.restore();

        if (isSelected) {
          ctx.save();
          ctx.strokeStyle = `rgba(${r255}, ${g255}, ${b255}, 0.85)`;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          if (outerDeg < 359) {
            const halfRad = (outerDeg * 0.5 * Math.PI) / 180;
            ctx.moveTo(lp.x, lp.y);
            ctx.arc(lp.x, lp.y, radPx, -eRot - halfRad, -eRot + halfRad);
            ctx.closePath();
          } else {
            ctx.arc(lp.x, lp.y, radPx, 0, Math.PI * 2);
          }
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      // Remote collaborator lock or selection indicator
      if (!uiMode && !editingPrefab && entity.editorId) {
        const lock = entityLocks?.[entity.editorId];
        const isRemoteLock = lock && lock.socketId !== selfSocketId;
        const selectingPeer = !isRemoteLock
          ? (collabPeers || []).find(
              (p) =>
                p.socketId !== selfSocketId
                && p.sceneName === currentScene
                && Array.isArray(p.selectedIds)
                && p.selectedIds.includes(entity.editorId)
            )
          : null;
        const badgeOwner = isRemoteLock ? lock : selectingPeer;
        if (badgeOwner) {
          const peerColor = badgeOwner.color || '#FF5757';
          ctx.save();
          ctx.translate(cx, cy);
          if (rot) ctx.rotate(-rot);
          ctx.strokeStyle = peerColor;
          ctx.lineWidth = isRemoteLock ? 2.5 : 1.5;
          if (!isRemoteLock) ctx.setLineDash([5, 4]);
          ctx.strokeRect(-rect.w / 2 - 3, -rect.h / 2 - 3, rect.w + 6, rect.h + 6);
          ctx.restore();

          const pillText = isRemoteLock
            ? `${badgeOwner.name || 'Peer'} (editing)`
            : (badgeOwner.name || 'Peer');
          ctx.save();
          ctx.font = '600 10px Inter, system-ui, sans-serif';
          const tw = ctx.measureText(pillText).width;
          const pw = tw + 12;
          const ph = 18;
          const px = rect.x + rect.w / 2 - pw / 2;
          const py = rect.y - ph - (gizmos.names ? 18 : 6);
          ctx.fillStyle = peerColor;
          ctx.beginPath();
          ctx.roundRect(px, py, pw, ph, 9);
          ctx.fill();
          ctx.fillStyle = '#100E0F';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pillText, px + pw / 2, py + ph / 2 + 0.5);
          ctx.restore();
        }
      }
    }

    // Unity-style Move Gizmo X (Red) and Y (Green) arrows at selection centroid
    if (!uiMode && tool === 'move' && !editCollider && selIndices.length > 0) {
      const anyUnlocked = selIndices.some((i) => entities[i] && !entities[i]._locked);
      const c = anyUnlocked ? getSelectionCentroid(selIndices, w, h) : null;
      if (c) {
        ctx.save();
        // X axis arrow (right, red)
        ctx.strokeStyle = '#ef4444';
        ctx.fillStyle = '#ef4444';
        ctx.lineWidth = 2.25;
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x + AXIS_LEN, c.y);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(c.x + AXIS_LEN + 8, c.y);
        ctx.lineTo(c.x + AXIS_LEN - 2, c.y - 5);
        ctx.lineTo(c.x + AXIS_LEN - 2, c.y + 5);
        ctx.closePath();
        ctx.fill();

        // Y axis arrow (up, green)
        ctx.strokeStyle = '#22c55e';
        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.moveTo(c.x, c.y);
        ctx.lineTo(c.x, c.y - AXIS_LEN);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(c.x, c.y - AXIS_LEN - 8);
        ctx.lineTo(c.x - 5, c.y - AXIS_LEN + 2);
        ctx.lineTo(c.x + 5, c.y - AXIS_LEN + 2);
        ctx.closePath();
        ctx.fill();

        // Center square
        ctx.fillStyle = '#7BD0FF';
        ctx.strokeStyle = '#100E0F';
        ctx.lineWidth = 1.5;
        ctx.fillRect(c.x - 4, c.y - 4, 8, 8);
        ctx.strokeRect(c.x - 4, c.y - 4, 8, 8);
        ctx.restore();
      }
    }

    // Scene 2D Ambient Lighting tint preview (subtle multiply shade when enabled)
    if (!uiMode && !editingPrefab && sceneLighting?.enabled) {
      const amb = Array.isArray(sceneLighting.ambientColor) && sceneLighting.ambientColor.length >= 3
        ? sceneLighting.ambientColor : [0.28, 0.32, 0.44];
      const ambInt = Math.max(0, Math.min(1, Number(sceneLighting.ambientIntensity ?? 0.4)));
      const shadeAlpha = Math.max(0, Math.min(0.68, (1 - ambInt) * 0.72));
      if (shadeAlpha > 0.01) {
        ctx.save();
        ctx.fillStyle = `rgba(${Math.round(amb[0] * 45)}, ${Math.round(amb[1] * 45)}, ${Math.round(amb[2] * 55)}, ${shadeAlpha.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
    }

    // Smart alignment guides while dragging
    if (guides.length > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 121, 249, 0.78)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      for (const g of guides) {
        ctx.beginPath();
        if (g.axis === 'x') {
          const sx = Math.round(worldToScreen(g.val, 0, w, h).x) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
        } else {
          const sy = Math.round(worldToScreen(0, g.val, w, h).y) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(w, sy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Tile / Stamp Brush ghost preview
    if (!uiMode && !editingPrefab && tool === 'brush' && brushAsset) {
      const gx = snap(cursorWorld.x);
      const gy = snap(cursorWorld.y);
      const ts = Math.max(0.25, gridStep || 1);
      const tl = worldToScreen(gx - ts / 2, gy + ts / 2, w, h);
      const br = worldToScreen(gx + ts / 2, gy - ts / 2, w, h);
      ctx.save();
      ctx.fillStyle = 'rgba(123, 208, 255, 0.2)';
      ctx.strokeStyle = '#7BD0FF';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.strokeRect(tl.x, tl.y, br.x - tl.x, br.y - tl.y);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Live Watch Multiplayer Overlay (real entities & players streamed from running game server)
    if (liveWatch && liveSnapshot && Array.isArray(liveSnapshot.entities) && !uiMode && !editingPrefab) {
      for (const le of liveSnapshot.entities) {
        const lw = Math.max(0.2, Number(le.w) || 1);
        const lh = Math.max(0.2, Number(le.h) || 1);
        const lx = Number(le.x) || 0;
        const ly = Number(le.y) || 0;
        const lrot = -(Number(le.r) || 0);
        const tl = worldToScreen(lx - lw / 2, ly + lh / 2, w, h);
        const br = worldToScreen(lx + lw / 2, ly - lh / 2, w, h);
        const rw = br.x - tl.x;
        const rh = br.y - tl.y;
        const cx = tl.x + rw / 2;
        const cy = tl.y + rh / 2;
        const isPlayer = le.c === 'Player';

        ctx.save();
        if (lrot !== 0) {
          ctx.translate(cx, cy);
          ctx.rotate(lrot);
          ctx.translate(-cx, -cy);
        }
        const liveResolved = le.s ? spriteCache.resolveSprite(le.s, le.f || 0) : null;
        if (liveResolved) {
          ctx.globalAlpha = isPlayer ? 0.95 : 0.45;
          ctx.imageSmoothingEnabled = false;
          const { image, frame } = liveResolved;
          const sx = Math.max(0, Math.min(frame.x || 0, image.naturalWidth - 1));
          const sy = Math.max(0, Math.min(frame.y || 0, image.naturalHeight - 1));
          const sw = Math.max(1, Math.min(frame.w || image.naturalWidth, image.naturalWidth - sx));
          const sh = Math.max(1, Math.min(frame.h || image.naturalHeight, image.naturalHeight - sy));
          ctx.drawImage(image, sx, sy, sw, sh, tl.x, tl.y, rw, rh);
        } else {
          ctx.fillStyle = isPlayer ? 'rgba(16, 185, 129, 0.35)' : 'rgba(56, 189, 248, 0.16)';
          ctx.fillRect(tl.x, tl.y, rw, rh);
        }
        ctx.globalAlpha = 1;
        ctx.strokeStyle = isPlayer ? '#10b981' : 'rgba(56, 189, 248, 0.72)';
        ctx.lineWidth = isPlayer ? 2.25 : 1.25;
        if (!isPlayer) ctx.setLineDash([4, 3]);
        ctx.strokeRect(tl.x, tl.y, rw, rh);
        ctx.setLineDash([]);
        ctx.restore();

        if (isPlayer) {
          ctx.save();
          const tag = `LIVE · ${le.n || 'Player'}`;
          ctx.font = '600 10.5px JetBrains Mono, monospace';
          const tw = ctx.measureText(tag).width + 10;
          const bx = cx - tw / 2;
          const by = tl.y - 22;
          ctx.fillStyle = 'rgba(6, 78, 59, 0.92)';
          ctx.strokeStyle = '#10b981';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.roundRect(bx, by, tw, 18, 9);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = '#d1fae5';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, cx, by + 9);
          ctx.restore();
        }
      }
    }

    // Marquee selection box
    if (marquee) {
      const mx = Math.min(marquee.x0, marquee.x1);
      const my = Math.min(marquee.y0, marquee.y1);
      const mw = Math.abs(marquee.x1 - marquee.x0);
      const mh = Math.abs(marquee.y1 - marquee.y0);
      ctx.save();
      ctx.fillStyle = 'rgba(123, 208, 255, 0.16)';
      ctx.strokeStyle = '#7BD0FF';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.fillRect(mx, my, mw, mh);
      ctx.strokeRect(mx, my, mw, mh);
      ctx.setLineDash([]);
      ctx.restore();
    }

    // UI Canvas Mode (nested UI tree!)
    if (uiMode && !editingPrefab) {
      const bounds = uiRectToScreen([0, 0], [UI_REF_W, UI_REF_H], w, h);
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
      ctx.setLineDash([]);
      ctx.fillStyle = '#7BD0FF';
      ctx.font = '11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`UI Canvas (${UI_REF_W} x ${UI_REF_H})`, bounds.x, bounds.y - 6);

      const flat = flattenUiTree(uiElements || []);
      for (const { el, path, absPos } of flat) {
        if (el.active === false) continue;
        const rect = uiRectToScreen(absPos, el.size || [160, 48], w, h);
        const isSel = selected?.type === 'ui' && pathsEqual(selected.path, path);
        const bg = el.backgroundColor || [0.18, 0.2, 0.32, 0.85];
        ctx.fillStyle = `rgba(${Math.round(bg[0] * 255)}, ${Math.round(bg[1] * 255)}, ${Math.round(bg[2] * 255)}, ${bg[3] ?? 1})`;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

        ctx.strokeStyle = isSel ? '#7BD0FF' : 'rgba(231, 225, 226, 0.28)';
        ctx.lineWidth = isSel ? 2 : 1;
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);

        if (el.text) {
          const tc = el.textColor || [1, 1, 1];
          const textScale = el.scale || 1;
          ctx.fillStyle = `rgb(${Math.round(tc[0] * 255)}, ${Math.round(tc[1] * 255)}, ${Math.round(tc[2] * 255)})`;
          ctx.font = `${Math.max(10, Math.min(36, 14 * textScale * (camera.zoom / 44)))}px Inter, system-ui, sans-serif`;
          const hAlign = el.horizontalAlign || (el.type === 'Input' ? 'Left' : 'Center');
          const vAlign = el.verticalAlign || 'Middle';
          ctx.textAlign = hAlign === 'Left' ? 'left' : hAlign === 'Right' ? 'right' : 'center';
          ctx.textBaseline = vAlign === 'Top' ? 'top' : vAlign === 'Bottom' ? 'bottom' : 'middle';
          const tx = hAlign === 'Left' ? rect.x + 8 : hAlign === 'Right' ? rect.x + rect.w - 8 : rect.x + rect.w / 2;
          const ty = vAlign === 'Top' ? rect.y + 6 : vAlign === 'Bottom' ? rect.y + rect.h - 6 : rect.y + rect.h / 2;
          ctx.fillText(el.text, tx, ty);
        }

        if (isSel) {
          for (const handle of getRotatedCorners(rect, 0)) {
            ctx.fillStyle = '#E7E1E2';
            ctx.strokeStyle = '#7BD0FF';
            ctx.lineWidth = 2;
            ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
            ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          }
        }
      }
    }

    // Remote collaborators' live 2D world cursors
    if (!editingPrefab && collabCursors) {
      const now = Date.now();
      for (const [sid, cur] of Object.entries(collabCursors)) {
        if (!cur || sid === selfSocketId) continue;
        if (cur.sceneName && cur.sceneName !== currentScene) continue;
        if (cur.x == null || cur.y == null) continue;
        if (cur.ts && now - cur.ts > 6000) continue;
        const pt = worldToScreen(cur.x, cur.y, w, h);
        if (pt.x < -40 || pt.y < -40 || pt.x > w + 40 || pt.y > h + 40) continue;
        const peerColor = cur.color || '#FF5757';
        const alpha = cur.ts && now - cur.ts > 4000 ? Math.max(0.2, 1 - (now - cur.ts - 4000) / 2000) : 1;

        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.translate(pt.x, pt.y);
        // Pointer arrow
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, 15);
        ctx.lineTo(4.5, 11.5);
        ctx.lineTo(10.5, 11.5);
        ctx.closePath();
        ctx.fillStyle = peerColor;
        ctx.fill();
        ctx.strokeStyle = '#100E0F';
        ctx.lineWidth = 1.5;
        ctx.stroke();

        // Name pill
        const label = cur.name || 'Peer';
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const lw = ctx.measureText(label).width;
        const bx = 11;
        const by = 11;
        ctx.fillStyle = peerColor;
        ctx.beginPath();
        ctx.roundRect(bx, by, lw + 10, 17, 6);
        ctx.fill();
        ctx.fillStyle = '#100E0F';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, bx + 5, by + 9);
        ctx.restore();
      }
    }
  }, [
    entities, uiElements, sceneCamera, sceneLighting, spawnPosition, selected, camera, uiMode,
    tool, brushAsset, editCollider, tilemapPaint, gridStep, gizmos, liveWatch, liveSnapshot,
    animTime, editingPrefab, rotatingDeg,
    marquee, guides, cursorWorld, worldToScreen, screenToWorld, entityRectToScreen,
    colliderRectToScreen, cameraRectToScreen, cameraBoundsRectToScreen, uiRectToScreen, getSelectionCentroid,
    snap, spriteCache, collabPeers, collabCursors, entityLocks, selfSocketId, currentScene,
  ]);

  useEffect(() => { render(); }, [render]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => render());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [render]);

  const hitTestHandles = (sx, sy, handles) => {
    for (const h of handles) {
      if (Math.abs(sx - h.x) <= HANDLE_RADIUS + 4 && Math.abs(sy - h.y) <= HANDLE_RADIUS + 4) {
        return h.id;
      }
    }
    return null;
  };

  const ensureUndoCaptured = (act) => {
    if (!act.undoCaptured) {
      act.undoCaptured = true;
      onCaptureUndo?.();
    }
  };

  const handleMouseDown = (e) => {
    setCtxMenu(null);
    const canvas = canvasRef.current;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const sx = e.clientX - box.left;
    const sy = e.clientY - box.top;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const world = screenToWorld(sx, sy, w, h);

    // Interactive Tilemap Paint / Erase mode when active on single selected Tilemap entity
    if (!readOnly && !uiMode && tilemapPaint?.active && !spaceDownRef.current && selIndices.length === 1) {
      const idx = selIndices[0];
      const ent = entities[idx];
      const tm = ent?.components?.tilemap;
      if (tm && !ent._locked) {
        const origin = ent.components?.transform?.position || [0, 0];
        const ts = Math.max(0.25, Math.min(8, Number(tm.tileSize) || 1));
        const col = Math.floor((world.x - origin[0]) / ts);
        const row = Math.floor((world.y - origin[1]) / ts);
        if (e.button === 0 || e.button === 2) {
          if (e.button === 2) e.preventDefault();
          const paintId = (e.button === 2 || e.altKey) ? -1 : (tilemapPaint.tileId ?? 0);
          onCaptureUndo?.();
          onTilemapPaintCell?.(idx, col, row, paintId);
          interactionRef.current = { kind: 'tilemap-paint', index: idx, tileId: paintId };
          return;
        }
      }
    }

    // Tile Paint Brush mode
    if (!readOnly && !uiMode && !editingPrefab && tool === 'brush' && !spaceDownRef.current) {
      if (e.button === 0) {
        onPaintAt?.([snap(world.x), snap(world.y)]);
        interactionRef.current = { kind: 'brush-paint' };
        return;
      }
      if (e.button === 2) {
        e.preventDefault();
        onEraseAt?.([world.x, world.y]);
        interactionRef.current = { kind: 'brush-erase' };
        return;
      }
    }

    // Pan: Middle mouse, Right mouse (tracks moved distance for context menu!), Space+Click, or Hand tool
    if (e.button === 1 || e.button === 2 || (e.button === 0 && (spaceDownRef.current || tool === 'hand'))) {
      e.preventDefault();
      interactionRef.current = {
        kind: 'pan',
        button: e.button,
        startX: e.clientX,
        startY: e.clientY,
        sx,
        sy,
        moved: false,
        camX: camera.x,
        camY: camera.y,
      };
      return;
    }

    if (e.button !== 0) return;

    // UI Canvas Mode
    if (uiMode && !editingPrefab) {
      const flat = flattenUiTree(uiElements || []);
      if (!readOnly && selected?.type === 'ui' && selected.path) {
        const hit = flat.find((f) => pathsEqual(f.path, selected.path));
        if (hit) {
          const rect = uiRectToScreen(hit.absPos, hit.el.size || [160, 48], w, h);
          const handle = hitTestHandles(sx, sy, getRotatedCorners(rect, 0));
          if (handle) {
            interactionRef.current = {
              kind: 'resize-ui',
              path: hit.path,
              handle,
              startSx: sx,
              startSy: sy,
              origPos: [...(hit.el.position || [0, 0])],
              origSize: [...(hit.el.size || [160, 48])],
              undoCaptured: false,
            };
            return;
          }
        }
      }
      for (let i = flat.length - 1; i >= 0; i--) {
        const item = flat[i];
        if (item.el.active === false) continue;
        const rect = uiRectToScreen(item.absPos, item.el.size || [160, 48], w, h);
        if (sx >= rect.x && sx <= rect.x + rect.w && sy >= rect.y && sy <= rect.y + rect.h) {
          onSelect({ type: 'ui', path: item.path });
          if (readOnly) return;
          interactionRef.current = {
            kind: 'move-ui',
            path: item.path,
            startSx: sx,
            startSy: sy,
            origPos: [...(item.el.position || [0, 0])],
            parentOff: getUiAbsOffset(uiElements, item.path),
            undoCaptured: false,
          };
          return;
        }
      }
      onSelect(null);
      return;
    }

    const selIndices = getSelectedIndices(selected);

    // 1. Visual Collider Edit handles
    if (!readOnly && editCollider && selIndices.length === 1 && entities[selIndices[0]]?.components?.collider && !entities[selIndices[0]]._locked) {
      const ent = entities[selIndices[0]];
      const rect = entityRectToScreen(ent, w, h);
      const cRect = colliderRectToScreen(ent, rect, w, h);
      const handle = hitTestHandles(sx, sy, getRotatedCorners(cRect, 0));
      if (handle) {
        const lockedIds = tryAcquireLocks([ent]);
        if (!lockedIds) return;
        const col = ent.components.collider;
        const origSize = col.autoBounds === false ? [...(col.localSize || rect.size)] : [...rect.size];
        const origOff = col.autoBounds === false ? [...(col.localOffset || [0, 0])] : [0, 0];
        interactionRef.current = {
          kind: 'resize-collider',
          index: selIndices[0],
          handle,
          startWorld: world,
          origOff,
          origSize,
          lockedIds,
          undoCaptured: false,
        };
        return;
      }
    }

    // 2. Move Gizmo X / Y axis arrows
    if (!readOnly && tool === 'move' && !editCollider && selIndices.length > 0) {
      const unlocked = selIndices.filter((i) => entities[i] && !entities[i]._locked);
      const c = unlocked.length > 0 ? getSelectionCentroid(unlocked, w, h) : null;
      if (c) {
        const onXAxis = sx >= c.x + 8 && sx <= c.x + AXIS_LEN + 12 && Math.abs(sy - c.y) <= 9;
        const onYAxis = sy <= c.y - 8 && sy >= c.y - AXIS_LEN - 12 && Math.abs(sx - c.x) <= 9;
        if (onXAxis || onYAxis) {
          const lockedIds = tryAcquireLocks(unlocked.map((i) => entities[i]));
          if (!lockedIds) return;
          const origPositions = new Map(unlocked.map((i) => [i, [...(entities[i].components?.transform?.position || [0, 0])]]));
          interactionRef.current = {
            kind: 'move-entities',
            indices: unlocked,
            axisLock: onXAxis ? 'x' : 'y',
            altClone: e.altKey,
            cloned: false,
            startWorld: world,
            origPositions,
            lockedIds,
            undoCaptured: false,
          };
          return;
        }
      }
    }

    // 3. Selected camera resize handles & world-bounds corner handles
    if (!readOnly && !editingPrefab && gizmos.camera && selected?.type === 'camera') {
      const cbr = cameraBoundsRectToScreen(w, h);
      if (cbr) {
        const bHandle = hitTestHandles(sx, sy, getRotatedCorners(cbr, 0));
        if (bHandle) {
          interactionRef.current = {
            kind: 'resize-camera-bounds',
            handle: bHandle,
            origMin: [...cbr.boundsMin],
            origMax: [...cbr.boundsMax],
            undoCaptured: false,
          };
          return;
        }
      }
      const cr = cameraRectToScreen(w, h);
      const handle = hitTestHandles(sx, sy, getRotatedCorners(cr, 0));
      if (handle) {
        interactionRef.current = {
          kind: 'resize-camera',
          handle,
          origPos: [...cr.pos],
          origScale: cr.scale,
          undoCaptured: false,
        };
        return;
      }
    }

    // 4. Main Camera pill badge
    if (!editingPrefab && gizmos.camera) {
      const cr = cameraRectToScreen(w, h);
      if (sx >= cr.pill.x && sx <= cr.pill.x + cr.pill.w && sy >= cr.pill.y && sy <= cr.pill.y + cr.pill.h) {
        onSelect({ type: 'camera' });
        if (readOnly) return;
        interactionRef.current = {
          kind: 'move-camera',
          startWorld: world,
          origPos: [...cr.pos],
          undoCaptured: false,
        };
        return;
      }
    }

    // 5. Single selected entity's raycast tip, rotation & rotated resize handles
    if (!readOnly && selIndices.length === 1 && entities[selIndices[0]] && !entities[selIndices[0]]._locked && !editCollider) {
      const idx = selIndices[0];
      const entity = entities[idx];
      const rect = entityRectToScreen(entity, w, h);
      const rot = entity.components?.transform?.rotation || 0;

      // 5a. Raycast tip drag handles
      if (gizmos.colliders && onEntityRaycastChange) {
        const rays = getEntityRaycasts(entity);
        const ePos = entity.components?.transform?.position || [0, 0];
        for (let ri = 0; ri < rays.length; ri++) {
          const ray = rays[ri];
          if (ray.enabled === false) continue;
          const useRot = ray.rotateWithEntity !== false ? rot : 0;
          const [ox, oy] = rotate2D(ray.offset?.[0] || 0, ray.offset?.[1] || 0, useRot);
          let [dx, dy] = rotate2D(ray.direction?.[0] ?? 1, ray.direction?.[1] ?? 0, useRot);
          const dLen = Math.hypot(dx, dy);
          if (dLen < 1e-6) { dx = 1; dy = 0; } else { dx /= dLen; dy /= dLen; }
          const rLen = Math.max(0.05, Number(ray.length) || 3);
          const startW = [ePos[0] + ox, ePos[1] + oy];
          const p1 = worldToScreen(startW[0] + dx * rLen, startW[1] + dy * rLen, w, h);
          if (Math.hypot(sx - p1.x, sy - p1.y) <= 10) {
            const lockedIds = tryAcquireLocks([entity]);
            if (!lockedIds) return;
            interactionRef.current = {
              kind: 'drag-raycast',
              index: idx,
              rayIndex: ri,
              originWorld: startW,
              rot: useRot,
              lockedIds,
              undoCaptured: false,
            };
            return;
          }
        }
      }

      if (tool === 'move' || tool === 'rotate') {
        const rotHandle = getRotateHandle(rect, rot);
        const onKnob = Math.hypot(sx - rotHandle.x, sy - rotHandle.y) <= 10;
        const radius = Math.max(rect.w, rect.h) * 0.5 + 18;
        const onRing = tool === 'rotate' && Math.abs(Math.hypot(sx - rotHandle.cx, sy - rotHandle.cy) - radius) <= 10;
        if (onKnob || onRing) {
          const lockedIds = tryAcquireLocks([entity]);
          if (!lockedIds) return;
          setRotatingDeg(Math.round((rot * 180) / Math.PI));
          interactionRef.current = {
            kind: 'rotate-entity',
            index: idx,
            centerWorld: { x: rect.pos[0], y: rect.pos[1] },
            lockedIds,
            undoCaptured: false,
          };
          return;
        }
      }

      if (tool === 'move' || tool === 'scale') {
        const handle = hitTestHandles(sx, sy, getRotatedCorners(rect, rot));
        if (handle) {
          const lockedIds = tryAcquireLocks([entity]);
          if (!lockedIds) return;
          interactionRef.current = {
            kind: 'resize-entity',
            index: idx,
            handle,
            rot,
            startWorld: world,
            origPos: [...rect.pos],
            origSize: [...rect.size],
            lockedIds,
            undoCaptured: false,
          };
          return;
        }
      }
    }

    // 6. Player Spawn handle
    if (!editingPrefab && gizmos.spawn) {
      const sp = spawnPosition || [0, 0];
      const spScreen = worldToScreen(sp[0], sp[1], w, h);
      if (Math.hypot(sx - spScreen.x, sy - spScreen.y) <= 15) {
        onSelect({ type: 'spawn' });
        if (readOnly) return;
        interactionRef.current = {
          kind: 'move-spawn',
          startWorld: world,
          origPos: [...sp],
          undoCaptured: false,
        };
        return;
      }
    }

    // 7. Hit test visible, unlocked entities (front to back, rotated local hit test!)
    const indexed = entities.map((entity, index) => ({
      entity,
      index,
      z: LAYER_ORDER[entity.components?.sprite?.layer] ?? 1,
    }));
    indexed.sort((a, b) => b.z - a.z || b.index - a.index);

    for (const { entity, index } of indexed) {
      if (entity._hidden || entity._locked || !entity.components?.transform) continue;
      const rect = entityRectToScreen(entity, w, h);
      if (pointInRotatedRect(sx, sy, rect, rect.rot)) {
        let nextSel = selIndices;
        if (e.shiftKey) {
          nextSel = selIndices.includes(index)
            ? selIndices.filter((i) => i !== index)
            : [...selIndices, index];
          onSelect(makeEntitySelection(nextSel));
          return;
        }
        if (!selIndices.includes(index)) {
          nextSel = [index];
          onSelect(makeEntitySelection(nextSel));
        }
        if (readOnly) return;
        const unlocked = nextSel.filter((i) => entities[i] && !entities[i]._locked);
        const lockedIds = tryAcquireLocks(unlocked.map((i) => entities[i]));
        if (!lockedIds) return;
        const origPositions = new Map(unlocked.map((i) => [i, [...(entities[i].components?.transform?.position || [0, 0])]]));
        interactionRef.current = {
          kind: 'move-entities',
          indices: unlocked,
          axisLock: null,
          altClone: e.altKey,
          cloned: false,
          startWorld: world,
          origPositions,
          lockedIds,
          undoCaptured: false,
        };
        return;
      }
    }

    // 8. Hit test Main Camera border/crosshair if no entity clicked
    if (!editingPrefab && gizmos.camera) {
      const cr = cameraRectToScreen(w, h);
      const pad = 8;
      const onVert = (Math.abs(sx - cr.x) <= pad || Math.abs(sx - (cr.x + cr.w)) <= pad) && sy >= cr.y - pad && sy <= cr.y + cr.h + pad;
      const onHoriz = (Math.abs(sy - cr.y) <= pad || Math.abs(sy - (cr.y + cr.h)) <= pad) && sx >= cr.x - pad && sx <= cr.x + cr.w + pad;
      const onCenter = Math.abs(sx - (cr.x + cr.w / 2)) <= 10 && Math.abs(sy - (cr.y + cr.h / 2)) <= 10;
      if (onVert || onHoriz || onCenter) {
        onSelect({ type: 'camera' });
        if (readOnly) return;
        interactionRef.current = {
          kind: 'move-camera',
          startWorld: world,
          origPos: [...cr.pos],
          undoCaptured: false,
        };
        return;
      }
    }

    // 9. Empty space -> Marquee Box Select!
    interactionRef.current = {
      kind: 'marquee',
      x0: sx,
      y0: sy,
      additive: e.shiftKey,
      moved: false,
    };
  };

  const handleMouseMove = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const sx = e.clientX - box.left;
    const sy = e.clientY - box.top;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const world = screenToWorld(sx, sy, w, h);
    setCursorWorld(world);

    if (!editingPrefab && onCursorMove) {
      const now = performance.now();
      if (now - lastCursorEmitRef.current >= 50) {
        lastCursorEmitRef.current = now;
        onCursorMove(world.x, world.y);
      }
    }

    const act = interactionRef.current;
    if (!act) return;

    if (act.kind === 'tilemap-paint') {
      const ent = entities[act.index];
      const tm = ent?.components?.tilemap;
      if (tm) {
        const origin = ent.components?.transform?.position || [0, 0];
        const ts = Math.max(0.25, Math.min(8, Number(tm.tileSize) || 1));
        const col = Math.floor((world.x - origin[0]) / ts);
        const row = Math.floor((world.y - origin[1]) / ts);
        onTilemapPaintCell?.(act.index, col, row, act.tileId);
      }
      return;
    }

    if (act.kind === 'brush-paint') {
      onPaintAt?.([snap(world.x), snap(world.y)]);
      return;
    }
    if (act.kind === 'brush-erase') {
      onEraseAt?.([world.x, world.y]);
      return;
    }

    if (act.kind === 'pan') {
      const dx = e.clientX - act.startX;
      const dy = e.clientY - act.startY;
      if (Math.hypot(dx, dy) > 4) act.moved = true;
      onCameraChange((prev) => ({
        ...prev,
        x: act.camX - dx / prev.zoom,
        y: act.camY + dy / prev.zoom,
      }));
      return;
    }

    if (act.kind === 'marquee') {
      if (Math.hypot(sx - act.x0, sy - act.y0) > 4) {
        act.moved = true;
        setMarquee({ x0: act.x0, y0: act.y0, x1: sx, y1: sy });
      }
      return;
    }

    if (act.kind === 'move-spawn') {
      ensureUndoCaptured(act);
      const dx = world.x - act.startWorld.x;
      const dy = world.y - act.startWorld.y;
      onSpawnTransform?.([snap(act.origPos[0] + dx), snap(act.origPos[1] + dy)]);
      return;
    }

    if (act.kind === 'move-camera') {
      ensureUndoCaptured(act);
      const dx = world.x - act.startWorld.x;
      const dy = world.y - act.startWorld.y;
      onSceneCameraTransform?.({
        position: [snap(act.origPos[0] + dx), snap(act.origPos[1] + dy)],
      });
      return;
    }

    if (act.kind === 'resize-camera') {
      ensureUndoCaptured(act);
      const halfH = Math.abs(world.y - act.origPos[1]);
      const halfW = Math.abs(world.x - act.origPos[0]);
      const derivedH = Math.max(halfH * 2, (halfW * 2) / (16 / 9));
      const nextScale = Math.max(0.2, Math.min(10, Math.round((derivedH / 10) * 10) / 10));
      onSceneCameraTransform?.({ scale: nextScale });
      return;
    }

    if (act.kind === 'resize-camera-bounds') {
      ensureUndoCaptured(act);
      let [minX, minY] = act.origMin;
      let [maxX, maxY] = act.origMax;
      const wx = snap(world.x);
      const wy = snap(world.y);
      if (act.handle.includes('w')) minX = Math.min(maxX - 2, wx);
      if (act.handle.includes('e')) maxX = Math.max(minX + 2, wx);
      if (act.handle.includes('s')) minY = Math.min(maxY - 2, wy);
      if (act.handle.includes('n')) maxY = Math.max(minY + 2, wy);
      onSceneCameraTransform?.({
        useBounds: true,
        boundsMin: [Math.round(minX * 10) / 10, Math.round(minY * 10) / 10],
        boundsMax: [Math.round(maxX * 10) / 10, Math.round(maxY * 10) / 10],
      });
      return;
    }

    if (act.kind === 'rotate-entity') {
      ensureUndoCaptured(act);
      const dx = world.x - act.centerWorld.x;
      const dy = world.y - act.centerWorld.y;
      let angle = Math.atan2(dy, dx) - Math.PI / 2;
      while (angle > Math.PI) angle -= Math.PI * 2;
      while (angle < -Math.PI) angle += Math.PI * 2;
      if (snapEnabled) {
        const stepRad = Math.PI / 12; // 15 degrees
        angle = Math.round(angle / stepRad) * stepRad;
      }
      const rounded = Math.round(angle * 1000) / 1000;
      setRotatingDeg(Math.round((rounded * 180) / Math.PI));
      onEntityTransform(act.index, { rotation: rounded });
      return;
    }

    if (act.kind === 'move-entities') {
      let dx = world.x - act.startWorld.x;
      let dy = world.y - act.startWorld.y;
      if (Math.hypot(dx, dy) < 0.005 && !act.undoCaptured) return;

      // Alt-drag instant clone on first move!
      if (act.altClone && !act.cloned && onDuplicateDrag) {
        act.cloned = true;
        act.undoCaptured = true;
        const created = onDuplicateDrag(act.indices);
        if (created && created.length > 0) {
          const origList = [...act.origPositions.values()];
          act.indices = created;
          act.origPositions = new Map(created.map((ni, k) => [ni, origList[k] || origList[0] || [0, 0]]));
        }
      } else {
        ensureUndoCaptured(act);
      }

      const lock = act.axisLock || (e.shiftKey ? (Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y') : null);
      if (lock === 'x') dy = 0;
      if (lock === 'y') dx = 0;

      // Snap relative to first entity's origin
      const firstOrig = act.origPositions.get(act.indices[0]) || [0, 0];
      const snappedDx = snap(firstOrig[0] + dx) - firstOrig[0];
      const snappedDy = snap(firstOrig[1] + dy) - firstOrig[1];
      onMoveEntities(act.indices, act.origPositions, snappedDx, snappedDy);

      // Update alignment guides using primary moved entity
      const anchor = entities[act.indices[0]];
      if (anchor) setGuides(computeAlignmentGuides(new Set(act.indices), anchor));
      return;
    }

    if (act.kind === 'resize-entity') {
      ensureUndoCaptured(act);
      const wdx = world.x - act.startWorld.x;
      const wdy = world.y - act.startWorld.y;
      // Project world drag delta into the entity's local rotated frame!
      const cos = Math.cos(-act.rot);
      const sin = Math.sin(-act.rot);
      const ldx = wdx * cos - wdy * sin;
      const ldy = wdx * sin + wdy * cos;

      const signX = act.handle.includes('e') ? 1 : -1;
      const signY = act.handle.includes('n') ? 1 : -1;
      const newW = Math.max(0.2, snap(act.origSize[0] + signX * ldx, Math.min(gridStep, 0.25)));
      const newH = Math.max(0.2, snap(act.origSize[1] + signY * ldy, Math.min(gridStep, 0.25)));
      const shiftLocalX = (newW - act.origSize[0]) * signX * 0.5;
      const shiftLocalY = (newH - act.origSize[1]) * signY * 0.5;
      // Rotate local center shift back to world space
      const cosW = Math.cos(act.rot);
      const sinW = Math.sin(act.rot);
      const shiftWorldX = shiftLocalX * cosW - shiftLocalY * sinW;
      const shiftWorldY = shiftLocalX * sinW + shiftLocalY * cosW;

      onEntityTransform(act.index, {
        position: [
          Math.round((act.origPos[0] + shiftWorldX) * 1000) / 1000,
          Math.round((act.origPos[1] + shiftWorldY) * 1000) / 1000,
        ],
        size: [newW, newH],
      });
      return;
    }

    if (act.kind === 'drag-raycast') {
      ensureUndoCaptured(act);
      const vx = world.x - act.originWorld[0];
      const vy = world.y - act.originWorld[1];
      const rawLen = Math.hypot(vx, vy);
      const nextLen = Math.max(0.1, snap(rawLen, 0.1));
      if (rawLen > 1e-4) {
        const [lx, ly] = rotate2D(vx / rawLen, vy / rawLen, -act.rot);
        let nx = Math.round(lx * 1000) / 1000;
        let ny = Math.round(ly * 1000) / 1000;
        if (e.shiftKey) {
          // Shift snaps direction to 45-degree increments
          const ang = Math.round(Math.atan2(ny, nx) / (Math.PI / 4)) * (Math.PI / 4);
          nx = Math.round(Math.cos(ang) * 1000) / 1000;
          ny = Math.round(Math.sin(ang) * 1000) / 1000;
        }
        onEntityRaycastChange?.(act.index, act.rayIndex, {
          direction: [nx, ny],
          length: nextLen,
        });
      }
      return;
    }

    if (act.kind === 'resize-collider') {
      ensureUndoCaptured(act);
      const dx = world.x - act.startWorld.x;
      const dy = world.y - act.startWorld.y;
      const signX = act.handle.includes('e') ? 1 : -1;
      const signY = act.handle.includes('n') ? 1 : -1;
      const newW = Math.max(0.1, snap(act.origSize[0] + signX * dx, 0.1));
      const newH = Math.max(0.1, snap(act.origSize[1] + signY * dy, 0.1));
      const shiftX = (newW - act.origSize[0]) * signX * 0.5;
      const shiftY = (newH - act.origSize[1]) * signY * 0.5;
      onEntityColliderChange?.(act.index, {
        localOffset: [
          Math.round((act.origOff[0] + shiftX) * 1000) / 1000,
          Math.round((act.origOff[1] + shiftY) * 1000) / 1000,
        ],
        localSize: [newW, newH],
      });
      return;
    }

    if (act.kind === 'move-ui') {
      ensureUndoCaptured(act);
      const dxPx = ((sx - act.startSx) / camera.zoom) * UI_PPU;
      const dyPx = ((sy - act.startSy) / camera.zoom) * UI_PPU;
      const step = snapEnabled ? 10 : 1;
      onUiTransform(act.path, {
        position: [
          Math.round((act.origPos[0] + dxPx) / step) * step,
          Math.round((act.origPos[1] + dyPx) / step) * step,
        ],
      });
      return;
    }

    if (act.kind === 'resize-ui') {
      ensureUndoCaptured(act);
      const dxPx = ((sx - act.startSx) / camera.zoom) * UI_PPU;
      const dyPx = ((sy - act.startSy) / camera.zoom) * UI_PPU;
      const step = snapEnabled ? 10 : 1;
      let [x, y] = act.origPos;
      let [rw, rh] = act.origSize;
      if (act.handle.includes('e')) rw = Math.max(20, Math.round((rw + dxPx) / step) * step);
      if (act.handle.includes('s')) rh = Math.max(16, Math.round((rh + dyPx) / step) * step);
      if (act.handle.includes('w')) {
        const nextW = Math.max(20, Math.round((rw - dxPx) / step) * step);
        x += rw - nextW;
        rw = nextW;
      }
      if (act.handle.includes('n')) {
        const nextH = Math.max(16, Math.round((rh - dyPx) / step) * step);
        y += rh - nextH;
        rh = nextH;
      }
      onUiTransform(act.path, { position: [x, y], size: [rw, rh] });
    }
  };

  const handleMouseUp = (e) => {
    const act = interactionRef.current;
    const canvas = canvasRef.current;

    if (act?.kind === 'marquee' && canvas) {
      if (act.moved && marquee) {
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        const minX = Math.min(marquee.x0, marquee.x1);
        const maxX = Math.max(marquee.x0, marquee.x1);
        const minY = Math.min(marquee.y0, marquee.y1);
        const maxY = Math.max(marquee.y0, marquee.y1);
        const found = [];
        entities.forEach((ent, idx) => {
          if (ent._hidden || ent._locked || !ent.components?.transform) return;
          const rect = entityRectToScreen(ent, w, h);
          const overlaps = rect.x + rect.w >= minX && rect.x <= maxX && rect.y + rect.h >= minY && rect.y <= maxY;
          if (overlaps) found.push(idx);
        });
        const merged = act.additive ? [...getSelectedIndices(selected), ...found] : found;
        onSelect(makeEntitySelection(merged));
      } else if (!act.additive) {
        onSelect(null);
      }
    }

    // Quick right-click (without panning) opens Viewport Context Menu
    if (!readOnly && act?.kind === 'pan' && act.button === 2 && !act.moved && !uiMode && !editingPrefab && canvas && e) {
      const box = canvas.getBoundingClientRect();
      const world = screenToWorld(act.sx, act.sy, canvas.clientWidth, canvas.clientHeight);
      setCtxMenu({
        x: Math.min(box.width - 190, Math.max(8, act.sx)),
        y: Math.min(box.height - 190, Math.max(8, act.sy)),
        world: [snap(world.x), snap(world.y)],
      });
    }

    releaseActiveLocks();
    interactionRef.current = null;
    setRotatingDeg(null);
    setMarquee(null);
    setGuides([]);
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const sx = e.clientX - box.left;
    const sy = e.clientY - box.top;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    const before = screenToWorld(sx, sy, w, h);
    const factor = e.deltaY > 0 ? 0.9 : 1.11;
    onCameraChange((prev) => {
      const nextZoom = Math.max(8, Math.min(220, prev.zoom * factor));
      const nextX = before.x - (sx - w / 2) / nextZoom;
      const nextY = before.y + (sy - h / 2) / nextZoom;
      return { x: nextX, y: nextY, zoom: nextZoom };
    });
  };

  const handleDragOver = (e) => {
    if (e.dataTransfer.types.includes('application/x-shawnty-asset')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragOver(false);
    if (readOnly) return;
    const raw = e.dataTransfer.getData('application/x-shawnty-asset');
    if (!raw || !onDropAsset) return;
    try {
      const payload = JSON.parse(raw);
      const canvas = canvasRef.current;
      const box = canvas.getBoundingClientRect();
      const world = screenToWorld(e.clientX - box.left, e.clientY - box.top, canvas.clientWidth, canvas.clientHeight);
      onDropAsset(payload, [snap(world.x), snap(world.y)]);
    } catch { /* ignore */ }
  };

  const frameSelected = () => {
    const selIndices = getSelectedIndices(selected);
    if (selIndices.length > 0) {
      const pts = selIndices.map((i) => entities[i]?.components?.transform).filter(Boolean);
      if (pts.length > 0) {
        const avgX = pts.reduce((a, t) => a + (t.position?.[0] || 0), 0) / pts.length;
        const avgY = pts.reduce((a, t) => a + (t.position?.[1] || 0), 0) / pts.length;
        const maxDim = Math.max(...pts.map((t) => Math.max(t.size?.[0] || 1, t.size?.[1] || 1)), 1);
        onCameraChange({ x: avgX, y: avgY, zoom: Math.max(16, Math.min(120, 260 / maxDim)) });
        return;
      }
    }
    onCameraChange({ x: 0, y: 0, zoom: 44 });
  };

  const cursorClass = tool === 'hand' ? 'is-hand' : tool === 'brush' ? 'is-brush' : '';

  return (
    <div
      className={`ed-viewport ${isDragOver ? 'is-dragover' : ''} ${cursorClass}`}
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <canvas
        ref={canvasRef}
        className="ed-viewport-canvas"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={() => handleMouseUp(null)}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {liveWatch && !uiMode && !editingPrefab && (
        <div className="ed-viewport-banner is-live">
          LIVE WATCH · {liveSnapshot?.players ?? 0} {(liveSnapshot?.players ?? 0) === 1 ? 'player' : 'players'} · {liveSnapshot?.entities?.length ?? 0} server entities
        </div>
      )}

      {tool === 'brush' && !uiMode && !editingPrefab && (
        <div className="ed-viewport-banner">
          Paint Mode: Left-drag to stamp <strong>{brushAsset?.name || 'nothing selected'}</strong> · Right-drag to erase · Esc to exit
        </div>
      )}

      {editCollider && (
        <div className="ed-viewport-banner is-col">
          Collider Edit Mode: Drag green/amber corners to reshape bounds · Esc to finish
        </div>
      )}

      {isDragOver && (
        <div className="ed-drop-hint">
          Drop here to place at ({snap(cursorWorld.x).toFixed(1)}, {snap(cursorWorld.y).toFixed(1)})
        </div>
      )}

      {ctxMenu && (
        <div
          className="ed-context-menu"
          style={{ position: 'absolute', left: ctxMenu.x, top: ctxMenu.y }}
          role="menu"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onContextAdd?.('platform', ctxMenu.world); setCtxMenu(null); }}>
            <Square size={14} />
            <span>Add Solid Platform Here</span>
          </button>
          <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onContextAdd?.('dynamic', ctxMenu.world); setCtxMenu(null); }}>
            <Box size={14} />
            <span>Add Physics Box Here</span>
          </button>
          <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onContextAdd?.('trigger', ctxMenu.world); setCtxMenu(null); }}>
            <Zap size={14} />
            <span>Add Trigger Zone Here</span>
          </button>
          <div className="ed-menu-sep" />
          <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onPasteAt?.(ctxMenu.world); setCtxMenu(null); }}>
            <ClipboardPaste size={14} />
            <span>Paste Here</span>
          </button>
          <button type="button" className="ed-menu-item" role="menuitem" onClick={() => { onCaptureUndo?.(); onSpawnTransform?.(ctxMenu.world); setCtxMenu(null); }}>
            <MapPin size={14} />
            <span>Move Player Spawn Here</span>
          </button>
        </div>
      )}

      <div className="ed-viewport-hud">
        <span className="ed-mono">
          {cursorWorld.x.toFixed(1)}, {cursorWorld.y.toFixed(1)}
        </span>
        <span className="ed-hud-sep" />
        <span className="ed-mono">{Math.round((camera.zoom / 44) * 100)}%</span>
        <span className="ed-hud-sep" />
        <button
          type="button"
          className="ed-hud-btn"
          onClick={() => onCameraChange((c) => ({ ...c, zoom: Math.min(220, c.zoom * 1.2) }))}
          title="Zoom in"
          aria-label="Zoom in"
        >
          <ZoomIn size={13} />
        </button>
        <button
          type="button"
          className="ed-hud-btn"
          onClick={() => onCameraChange((c) => ({ ...c, zoom: Math.max(8, c.zoom / 1.2) }))}
          title="Zoom out"
          aria-label="Zoom out"
        >
          <ZoomOut size={13} />
        </button>
        <button
          type="button"
          className="ed-hud-btn"
          onClick={frameSelected}
          title="Frame selected (F)"
          aria-label="Frame selected"
        >
          <Crosshair size={13} />
        </button>
        <button
          type="button"
          className="ed-hud-btn"
          onClick={() => onCameraChange({ x: 0, y: 0, zoom: 44 })}
          title="Reset viewport view"
          aria-label="Reset viewport view"
        >
          <RotateCcw size={13} />
        </button>
      </div>
    </div>
  );
}
