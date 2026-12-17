import { useRef, useEffect, useCallback, useState } from 'react';
import { Crosshair, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

const CATEGORY_COLORS = {
  Environment: '#64748b',
  Player: '#3b82f6',
  Enemy: '#ef4444',
  Projectile: '#f59e0b',
  UI: '#a855f7',
};

const LAYER_ORDER = { Background: 0, Foreground: 1, Player: 2, UI: 3 };
const HANDLE_RADIUS = 5;
const UI_REF_W = 1280;
const UI_REF_H = 720;
const UI_PPU = 40;

export default function SceneViewport({
  entities,
  uiElements,
  sceneCamera,
  selected,
  onSelect,
  onDragStart,
  onEntityTransform,
  onSceneCameraTransform,
  onUiTransform,
  onDropAsset,
  camera,
  onCameraChange,
  uiMode,
  snapEnabled,
  spriteCache,
  editingPrefab,
}) {
  const canvasRef = useRef(null);
  const [cursorWorld, setCursorWorld] = useState({ x: 0, y: 0 });
  const [isDragOver, setIsDragOver] = useState(false);
  const interactionRef = useRef(null); // { kind: 'pan'|'move'|'resize', ... }
  const spaceDownRef = useRef(false);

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

  const snap = useCallback((v, step = 0.5) => {
    if (!snapEnabled) return Math.round(v * 100) / 100;
    return Math.round(v / step) * step;
  }, [snapEnabled]);

  const worldToScreen = useCallback((wx, wy, w, h) => ({
    x: w / 2 + (wx - camera.x) * camera.zoom,
    y: h / 2 - (wy - camera.y) * camera.zoom,
  }), [camera]);

  const screenToWorld = useCallback((sx, sy, w, h) => ({
    x: camera.x + (sx - w / 2) / camera.zoom,
    y: camera.y - (sy - h / 2) / camera.zoom,
  }), [camera]);

  // Convert UI pixel rect [0..1280, 0..720] into screen rect on canvas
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
    return { x: tl.x, y: tl.y, w: br.x - tl.x, h: br.y - tl.y, pos, size };
  }, [worldToScreen]);

  const cameraRectToScreen = useCallback((w, h) => {
    const camPos = sceneCamera?.position || [0, 0];
    const camScale = sceneCamera?.scale > 0 ? sceneCamera.scale : 1;
    const viewH = 10 * camScale;
    const viewW = viewH * (16 / 9);
    const tl = worldToScreen(camPos[0] - viewW / 2, camPos[1] + viewH / 2, w, h);
    const br = worldToScreen(camPos[0] + viewW / 2, camPos[1] - viewH / 2, w, h);
    return {
      x: tl.x,
      y: tl.y,
      w: br.x - tl.x,
      h: br.y - tl.y,
      pos: camPos,
      scale: camScale,
      viewW,
      viewH,
      pill: { x: tl.x, y: tl.y - 22, w: 158, h: 20 },
    };
  }, [sceneCamera, worldToScreen]);

  const getCornerHandles = (rect) => [
    { id: 'nw', x: rect.x, y: rect.y },
    { id: 'ne', x: rect.x + rect.w, y: rect.y },
    { id: 'sw', x: rect.x, y: rect.y + rect.h },
    { id: 'se', x: rect.x + rect.w, y: rect.y + rect.h },
  ];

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
    ctx.fillStyle = editingPrefab ? '#10121e' : '#0c0d14';
    ctx.fillRect(0, 0, w, h);

    const zoom = camera.zoom;

    // Grid
    const step = zoom < 18 ? 2 : 1;
    const startWorld = screenToWorld(0, h, w, h);
    const endWorld = screenToWorld(w, 0, w, h);

    if (step * zoom >= 10) {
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

    // Origin axes
    const origin = worldToScreen(0, 0, w, h);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, Math.round(origin.y) + 0.5);
    ctx.lineTo(w, Math.round(origin.y) + 0.5);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(34, 197, 94, 0.35)';
    ctx.beginPath();
    ctx.moveTo(Math.round(origin.x) + 0.5, 0);
    ctx.lineTo(Math.round(origin.x) + 0.5, h);
    ctx.stroke();

    // Game Camera bounds preview (world mode, not prefab mode)
    if (!uiMode && !editingPrefab) {
      const cr = cameraRectToScreen(w, h);
      const isCamSelected = selected?.type === 'camera';

      ctx.save();
      ctx.strokeStyle = isCamSelected ? '#a78bfa' : 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = isCamSelected ? 2 : 1.25;
      ctx.setLineDash(isCamSelected ? [] : [6, 5]);
      ctx.strokeRect(cr.x, cr.y, cr.w, cr.h);
      ctx.setLineDash([]);

      // Clickable top-left pill handle for Main Camera
      ctx.fillStyle = isCamSelected ? '#7c3aed' : 'rgba(27, 29, 44, 0.92)';
      ctx.strokeStyle = isCamSelected ? '#c4b5fd' : 'rgba(148, 163, 184, 0.45)';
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

      // Center camera crosshair
      const ccx = cr.x + cr.w / 2;
      const ccy = cr.y + cr.h / 2;
      ctx.strokeStyle = isCamSelected ? '#c4b5fd' : 'rgba(148, 163, 184, 0.4)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(ccx - 7, ccy); ctx.lineTo(ccx + 7, ccy);
      ctx.moveTo(ccx, ccy - 7); ctx.lineTo(ccx, ccy + 7);
      ctx.stroke();

      if (isCamSelected) {
        for (const handle of getCornerHandles(cr)) {
          ctx.fillStyle = '#0c0d14';
          ctx.strokeStyle = '#c4b5fd';
          ctx.lineWidth = 2;
          ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
        }
      }
      ctx.restore();
    }

    // World entities (sorted by sprite layer so Foreground/Player draw over Background)
    const indexed = entities.map((entity, index) => ({
      entity,
      index,
      z: LAYER_ORDER[entity.components?.sprite?.layer] ?? 1,
    }));
    indexed.sort((a, b) => a.z - b.z || a.index - b.index);

    for (const { entity, index } of indexed) {
      const t = entity.components?.transform;
      if (!t) continue;
      const rect = entityRectToScreen(entity, w, h);
      const isSelected = !uiMode && selected?.type === 'entity' && selected.index === index;
      const rot = -(t.rotation || 0); // Canvas Y is downward

      const spriteComp = entity.components?.sprite;
      const resolved = spriteComp?.objectId
        ? spriteCache.resolveSprite(spriteComp.objectId, spriteComp.frameIndex || 0)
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

      // Collider overlay
      if (!uiMode && entity.components?.collider) {
        const col = entity.components.collider;
        let cRect = rect;
        if (!col.autoBounds) {
          const off = col.localOffset || [0, 0];
          const cSize = col.localSize || [1, 1];
          const ctl = worldToScreen(rect.pos[0] + off[0] - cSize[0] / 2, rect.pos[1] + off[1] + cSize[1] / 2, w, h);
          const cbr = worldToScreen(rect.pos[0] + off[0] + cSize[0] / 2, rect.pos[1] + off[1] - cSize[1] / 2, w, h);
          cRect = { x: ctl.x, y: ctl.y, w: cbr.x - ctl.x, h: cbr.y - ctl.y };
        }
        ctx.strokeStyle = col.isTrigger ? '#f59e0b' : '#22c55e';
        ctx.lineWidth = isSelected ? 1.75 : 1;
        if (col.isTrigger) ctx.setLineDash([5, 4]);
        ctx.strokeRect(cRect.x, cRect.y, cRect.w, cRect.h);
        if (col.isTrigger) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
          ctx.fillRect(cRect.x, cRect.y, cRect.w, cRect.h);
          ctx.setLineDash([]);
        }
      }

      // Selection box + handles
      if (isSelected) {
        ctx.strokeStyle = '#a78bfa';
        ctx.lineWidth = 2;
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      }
      ctx.restore();

      if (isSelected) {
        for (const handle of getCornerHandles(rect)) {
          ctx.fillStyle = '#0c0d14';
          ctx.strokeStyle = '#c4b5fd';
          ctx.lineWidth = 2;
          ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
        }
      }

      // Entity name label
      if (!uiMode && (isSelected || zoom >= 24)) {
        ctx.fillStyle = isSelected ? '#f8fafc' : 'rgba(203, 213, 225, 0.72)';
        ctx.font = `${isSelected ? '600 ' : ''}11px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(entity.name || 'Entity', rect.x + rect.w / 2, rect.y - 5);
      }
    }

    // UI Canvas Mode
    if (uiMode && !editingPrefab) {
      const bounds = uiRectToScreen([0, 0], [UI_REF_W, UI_REF_H], w, h);
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([7, 5]);
      ctx.strokeRect(bounds.x, bounds.y, bounds.w, bounds.h);
      ctx.setLineDash([]);
      ctx.fillStyle = '#c4b5fd';
      ctx.font = '11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText(`UI Canvas (${UI_REF_W} x ${UI_REF_H})`, bounds.x, bounds.y - 6);

      (uiElements || []).forEach((el, idx) => {
        const rect = uiRectToScreen(el.position || [0, 0], el.size || [160, 48], w, h);
        const isSel = selected?.type === 'ui' && selected.index === idx;
        const bg = el.backgroundColor || [0.18, 0.2, 0.32, 0.85];
        ctx.fillStyle = `rgba(${Math.round(bg[0] * 255)}, ${Math.round(bg[1] * 255)}, ${Math.round(bg[2] * 255)}, ${bg[3] ?? 1})`;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

        ctx.strokeStyle = isSel ? '#c4b5fd' : 'rgba(255,255,255,0.28)';
        ctx.lineWidth = isSel ? 2 : 1;
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);

        if (el.text) {
          const tc = el.textColor || [1, 1, 1];
          ctx.fillStyle = `rgb(${Math.round(tc[0] * 255)}, ${Math.round(tc[1] * 255)}, ${Math.round(tc[2] * 255)})`;
          ctx.font = `${Math.max(10, Math.min(24, rect.h * 0.45))}px Inter, system-ui, sans-serif`;
          ctx.textAlign = el.type === 'Input' ? 'left' : 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(el.text, el.type === 'Input' ? rect.x + 8 : rect.x + rect.w / 2, rect.y + rect.h / 2);
        }

        if (isSel) {
          for (const handle of getCornerHandles(rect)) {
            ctx.fillStyle = '#0c0d14';
            ctx.strokeStyle = '#c4b5fd';
            ctx.lineWidth = 2;
            ctx.fillRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
            ctx.strokeRect(handle.x - HANDLE_RADIUS, handle.y - HANDLE_RADIUS, HANDLE_RADIUS * 2, HANDLE_RADIUS * 2);
          }
        }
      });
    }
  }, [entities, uiElements, sceneCamera, selected, camera, uiMode, editingPrefab, worldToScreen, screenToWorld, entityRectToScreen, cameraRectToScreen, uiRectToScreen, spriteCache]);

  useEffect(() => {
    render();
  }, [render]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => render());
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [render]);

  // --- Hit Testing ---
  const hitTestHandle = (sx, sy, rect) => {
    for (const h of getCornerHandles(rect)) {
      if (Math.abs(sx - h.x) <= HANDLE_RADIUS + 4 && Math.abs(sy - h.y) <= HANDLE_RADIUS + 4) {
        return h.id;
      }
    }
    return null;
  };

  const handleMouseDown = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const box = canvas.getBoundingClientRect();
    const sx = e.clientX - box.left;
    const sy = e.clientY - box.top;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;

    // Pan: Middle mouse, Right mouse, or Space + Left click
    if (e.button === 1 || e.button === 2 || (e.button === 0 && spaceDownRef.current)) {
      e.preventDefault();
      interactionRef.current = {
        kind: 'pan',
        startX: e.clientX,
        startY: e.clientY,
        camX: camera.x,
        camY: camera.y,
      };
      return;
    }

    if (e.button !== 0) return;

    if (uiMode && !editingPrefab) {
      // Check resize handle on selected UI element
      if (selected?.type === 'ui' && uiElements[selected.index]) {
        const el = uiElements[selected.index];
        const rect = uiRectToScreen(el.position || [0, 0], el.size || [160, 48], w, h);
        const handle = hitTestHandle(sx, sy, rect);
        if (handle) {
          onDragStart?.();
          interactionRef.current = {
            kind: 'resize-ui',
            index: selected.index,
            handle,
            startSx: sx,
            startSy: sy,
            origPos: [...(el.position || [0, 0])],
            origSize: [...(el.size || [160, 48])],
          };
          return;
        }
      }
      for (let i = uiElements.length - 1; i >= 0; i--) {
        const el = uiElements[i];
        const rect = uiRectToScreen(el.position || [0, 0], el.size || [160, 48], w, h);
        if (sx >= rect.x && sx <= rect.x + rect.w && sy >= rect.y && sy <= rect.y + rect.h) {
          onSelect({ type: 'ui', index: i });
          onDragStart?.();
          interactionRef.current = {
            kind: 'move-ui',
            index: i,
            startSx: sx,
            startSy: sy,
            origPos: [...(el.position || [0, 0])],
          };
          return;
        }
      }
      onSelect(null);
      return;
    }

    // World mode: check selected camera resize handles first
    if (!editingPrefab && selected?.type === 'camera') {
      const cr = cameraRectToScreen(w, h);
      const handle = hitTestHandle(sx, sy, cr);
      if (handle) {
        onDragStart?.();
        interactionRef.current = {
          kind: 'resize-camera',
          handle,
          origPos: [...cr.pos],
          origScale: cr.scale,
        };
        return;
      }
    }

    // World mode: check Main Camera pill badge (always easy to grab!)
    if (!editingPrefab) {
      const cr = cameraRectToScreen(w, h);
      const inPill = sx >= cr.pill.x && sx <= cr.pill.x + cr.pill.w && sy >= cr.pill.y && sy <= cr.pill.y + cr.pill.h;
      if (inPill) {
        onSelect({ type: 'camera' });
        onDragStart?.();
        interactionRef.current = {
          kind: 'move-camera',
          startWorld: screenToWorld(sx, sy, w, h),
          origPos: [...cr.pos],
        };
        return;
      }
    }

    // World mode: check selected entity's resize handles
    if (selected?.type === 'entity' && entities[selected.index]) {
      const entity = entities[selected.index];
      const rect = entityRectToScreen(entity, w, h);
      const handle = hitTestHandle(sx, sy, rect);
      if (handle) {
        onDragStart?.();
        interactionRef.current = {
          kind: 'resize-entity',
          index: selected.index,
          handle,
          startWorld: screenToWorld(sx, sy, w, h),
          origPos: [...rect.pos],
          origSize: [...rect.size],
        };
        return;
      }
    }

    // Hit test entities (front to back by layer)
    const indexed = entities.map((entity, index) => ({
      entity,
      index,
      z: LAYER_ORDER[entity.components?.sprite?.layer] ?? 1,
    }));
    indexed.sort((a, b) => b.z - a.z || b.index - a.index);

    for (const { entity, index } of indexed) {
      if (!entity.components?.transform) continue;
      const rect = entityRectToScreen(entity, w, h);
      if (sx >= rect.x && sx <= rect.x + rect.w && sy >= rect.y && sy <= rect.y + rect.h) {
        onSelect({ type: 'entity', index });
        onDragStart?.();
        interactionRef.current = {
          kind: 'move-entity',
          index,
          startWorld: screenToWorld(sx, sy, w, h),
          origPos: [...rect.pos],
        };
        return;
      }
    }

    // Hit test Main Camera border or center crosshair if no entity was clicked
    if (!editingPrefab) {
      const cr = cameraRectToScreen(w, h);
      const pad = 8;
      const onVert = (Math.abs(sx - cr.x) <= pad || Math.abs(sx - (cr.x + cr.w)) <= pad) && sy >= cr.y - pad && sy <= cr.y + cr.h + pad;
      const onHoriz = (Math.abs(sy - cr.y) <= pad || Math.abs(sy - (cr.y + cr.h)) <= pad) && sx >= cr.x - pad && sx <= cr.x + cr.w + pad;
      const onCenter = Math.abs(sx - (cr.x + cr.w / 2)) <= 10 && Math.abs(sy - (cr.y + cr.h / 2)) <= 10;
      if (onVert || onHoriz || onCenter) {
        onSelect({ type: 'camera' });
        onDragStart?.();
        interactionRef.current = {
          kind: 'move-camera',
          startWorld: screenToWorld(sx, sy, w, h),
          origPos: [...cr.pos],
        };
        return;
      }
    }

    onSelect(null);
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

    const act = interactionRef.current;
    if (!act) return;

    if (act.kind === 'pan') {
      const dx = e.clientX - act.startX;
      const dy = e.clientY - act.startY;
      onCameraChange((prev) => ({
        ...prev,
        x: act.camX - dx / prev.zoom,
        y: act.camY + dy / prev.zoom,
      }));
      return;
    }

    if (act.kind === 'move-camera') {
      const dx = world.x - act.startWorld.x;
      const dy = world.y - act.startWorld.y;
      onSceneCameraTransform?.({
        position: [snap(act.origPos[0] + dx), snap(act.origPos[1] + dy)],
      });
      return;
    }

    if (act.kind === 'resize-camera') {
      const halfH = Math.abs(world.y - act.origPos[1]);
      const halfW = Math.abs(world.x - act.origPos[0]);
      const derivedH = Math.max(halfH * 2, (halfW * 2) / (16 / 9));
      const nextScale = Math.max(0.2, Math.min(10, Math.round((derivedH / 10) * 10) / 10));
      onSceneCameraTransform?.({ scale: nextScale });
      return;
    }

    if (act.kind === 'move-entity') {
      const dx = world.x - act.startWorld.x;
      const dy = world.y - act.startWorld.y;
      onEntityTransform(act.index, {
        position: [snap(act.origPos[0] + dx), snap(act.origPos[1] + dy)],
      });
      return;
    }

    if (act.kind === 'resize-entity') {
      const dx = world.x - act.startWorld.x;
      const dy = world.y - act.startWorld.y;
      const signX = act.handle.includes('e') ? 1 : -1;
      const signY = act.handle.includes('n') ? 1 : -1;
      const newW = Math.max(0.2, snap(act.origSize[0] + signX * dx, 0.25));
      const newH = Math.max(0.2, snap(act.origSize[1] + signY * dy, 0.25));
      const actualDx = (newW - act.origSize[0]) * signX * 0.5;
      const actualDy = (newH - act.origSize[1]) * signY * 0.5;
      onEntityTransform(act.index, {
        position: [
          Math.round((act.origPos[0] + actualDx) * 100) / 100,
          Math.round((act.origPos[1] + actualDy) * 100) / 100,
        ],
        size: [newW, newH],
      });
      return;
    }

    if (act.kind === 'move-ui') {
      const dxPx = ((sx - act.startSx) / camera.zoom) * UI_PPU;
      const dyPx = ((sy - act.startSy) / camera.zoom) * UI_PPU;
      const step = snapEnabled ? 10 : 1;
      onUiTransform(act.index, {
        position: [
          Math.round((act.origPos[0] + dxPx) / step) * step,
          Math.round((act.origPos[1] + dyPx) / step) * step,
        ],
      });
      return;
    }

    if (act.kind === 'resize-ui') {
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
      onUiTransform(act.index, { position: [x, y], size: [rw, rh] });
    }
  };

  const handleMouseUp = () => {
    interactionRef.current = null;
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
    if (selected?.type === 'entity' && entities[selected.index]?.components?.transform) {
      const t = entities[selected.index].components.transform;
      const pos = t.position || [0, 0];
      const size = t.size || [1, 1];
      const zoom = Math.max(16, Math.min(120, 260 / Math.max(size[0], size[1], 1)));
      onCameraChange({ x: pos[0], y: pos[1], zoom });
    } else {
      onCameraChange({ x: 0, y: 0, zoom: 44 });
    }
  };

  return (
    <div
      className={`ed-viewport ${isDragOver ? 'is-dragover' : ''}`}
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
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {isDragOver && (
        <div className="ed-drop-hint">
          Drop here to place at ({snap(cursorWorld.x).toFixed(1)}, {snap(cursorWorld.y).toFixed(1)})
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
          title="Reset camera view"
          aria-label="Reset camera view"
        >
          <RotateCcw size={13} />
        </button>
      </div>
    </div>
  );
}
