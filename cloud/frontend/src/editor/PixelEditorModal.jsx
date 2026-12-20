import { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Pencil,
  Eraser,
  PaintBucket,
  Pipette,
  Minus,
  Square,
  Circle,
  Undo2,
  Redo2,
  Grid3x3,
  Layers,
  FlipHorizontal2,
  FlipVertical2,
  RotateCw,
  Trash2,
  Plus,
  Copy,
  Play,
  Pause,
  Save,
  Check,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Palette,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Download,
} from 'lucide-react';
import { editorApi, parseSpritesheet } from './editorApi';

const CANVAS_PRESETS = [
  { label: '8×8', w: 8, h: 8 },
  { label: '16×16', w: 16, h: 16 },
  { label: '24×24', w: 24, h: 24 },
  { label: '32×32', w: 32, h: 32 },
  { label: '48×48', w: 48, h: 48 },
  { label: '64×64', w: 64, h: 64 },
];

const PALETTES = {
  'Shawnty Arcade': [
    '#100E0F', '#252126', '#4A434A', '#8D838C', '#D8D1D6', '#FFFFFF',
    '#FF5451', '#C82829', '#FF9F43', '#FFD166', '#4AD991', '#1D9A6C',
    '#4ECDC4', '#3FA9F5', '#275DAD', '#9B6BFF', '#F472B6', '#8B5A2B',
  ],
  'PICO-8': [
    '#000000', '#1D2B53', '#7E2553', '#008751', '#AB5236', '#5F574F',
    '#C2C3C7', '#FFF1E8', '#FF004D', '#FFA300', '#FFEC27', '#00E436',
    '#29ADFF', '#83769C', '#FF77A8', '#FFCCAA',
  ],
  'Neon Cyber': [
    '#0B0C14', '#161B2E', '#2A3352', '#4D5C88', '#8FA1C9', '#E6F0FF',
    '#FF2A6D', '#FF6B97', '#FF9E00', '#FFE66D', '#05FFA1', '#01CDFE',
    '#0096C7', '#7B2CBF', '#B967FF', '#F72585',
  ],
  'Game Boy': [
    '#0F380F', '#306230', '#8BAC0F', '#9BBC0F',
    '#1B2632', '#495B69', '#8EA2A8', '#D8E3E7',
  ],
  'Earth & Stone': [
    '#1A1412', '#3B2C26', '#694F41', '#9C7B63', '#C9AD93', '#EFE3D3',
    '#2D4A22', '#4E7A34', '#7CB342', '#B5D96B', '#3E4C59', '#616E7C',
    '#9AA5B1', '#3B82A6', '#67B7D1', '#D97736',
  ],
};

const MAX_HISTORY = 40;

function hexToRgba(hex, alpha = 255) {
  const clean = String(hex || '#FFFFFF').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return [r, g, b, alpha];
  }
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return [r, g, b, alpha];
}

function rgbaToHex(r, g, b) {
  const toHex = (v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

function makeBlankFrame(w, h) {
  return new Uint8ClampedArray(w * h * 4);
}

function cloneFrames(frames) {
  return frames.map((buf) => new Uint8ClampedArray(buf));
}

function setPixel(buf, w, h, x, y, rgba) {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  const idx = (y * w + x) * 4;
  buf[idx] = rgba[0];
  buf[idx + 1] = rgba[1];
  buf[idx + 2] = rgba[2];
  buf[idx + 3] = rgba[3];
}

function stampBrush(buf, w, h, cx, cy, size, rgba, mirrorX, mirrorY) {
  const half = Math.floor((size - 1) / 2);
  const stampAt = (px, py) => {
    for (let dy = 0; dy < size; dy++) {
      for (let dx = 0; dx < size; dx++) {
        setPixel(buf, w, h, px - half + dx, py - half + dy, rgba);
      }
    }
  };
  stampAt(cx, cy);
  if (mirrorX) stampAt(w - 1 - cx, cy);
  if (mirrorY) stampAt(cx, h - 1 - cy);
  if (mirrorX && mirrorY) stampAt(w - 1 - cx, h - 1 - cy);
}

function drawLinePixels(buf, w, h, x0, y0, x1, y1, size, rgba, mirrorX, mirrorY) {
  let cx = x0;
  let cy = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    stampBrush(buf, w, h, cx, cy, size, rgba, mirrorX, mirrorY);
    if (cx === x1 && cy === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; cx += sx; }
    if (e2 < dx) { err += dx; cy += sy; }
  }
}

function drawRectPixels(buf, w, h, x0, y0, x1, y1, filled, size, rgba, mirrorX, mirrorY) {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  if (filled) {
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        stampBrush(buf, w, h, x, y, 1, rgba, mirrorX, mirrorY);
      }
    }
  } else {
    for (let x = minX; x <= maxX; x++) {
      stampBrush(buf, w, h, x, minY, size, rgba, mirrorX, mirrorY);
      stampBrush(buf, w, h, x, maxY, size, rgba, mirrorX, mirrorY);
    }
    for (let y = minY; y <= maxY; y++) {
      stampBrush(buf, w, h, minX, y, size, rgba, mirrorX, mirrorY);
      stampBrush(buf, w, h, maxX, y, size, rgba, mirrorX, mirrorY);
    }
  }
}

function drawEllipsePixels(buf, w, h, x0, y0, x1, y1, filled, size, rgba, mirrorX, mirrorY) {
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const minY = Math.min(y0, y1);
  const maxY = Math.max(y0, y1);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const rx = Math.max(0.5, (maxX - minX) / 2);
  const ry = Math.max(0.5, (maxY - minY) / 2);
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const nx = (x - cx) / (rx + 0.35);
      const ny = (y - cy) / (ry + 0.35);
      const d = nx * nx + ny * ny;
      if (filled) {
        if (d <= 1.0) stampBrush(buf, w, h, x, y, 1, rgba, mirrorX, mirrorY);
      } else {
        const inx = (x - cx) / Math.max(0.1, rx - 0.65);
        const iny = (y - cy) / Math.max(0.1, ry - 0.65);
        const inner = (rx < 1.2 || ry < 1.2) ? 2.0 : (inx * inx + iny * iny);
        if (d <= 1.0 && inner >= 1.0) {
          stampBrush(buf, w, h, x, y, size, rgba, mirrorX, mirrorY);
        }
      }
    }
  }
}

function floodFillPixels(buf, w, h, sx, sy, rgba) {
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return false;
  const startIdx = (sy * w + sx) * 4;
  const tr = buf[startIdx];
  const tg = buf[startIdx + 1];
  const tb = buf[startIdx + 2];
  const ta = buf[startIdx + 3];
  if (tr === rgba[0] && tg === rgba[1] && tb === rgba[2] && ta === rgba[3]) return false;

  const stack = [[sx, sy]];
  const visited = new Uint8Array(w * h);
  while (stack.length > 0) {
    const [x, y] = stack.pop();
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const pos = y * w + x;
    if (visited[pos]) continue;
    const idx = pos * 4;
    if (buf[idx] !== tr || buf[idx + 1] !== tg || buf[idx + 2] !== tb || buf[idx + 3] !== ta) continue;
    visited[pos] = 1;
    buf[idx] = rgba[0];
    buf[idx + 1] = rgba[1];
    buf[idx + 2] = rgba[2];
    buf[idx + 3] = rgba[3];
    stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
  }
  return true;
}

function FrameThumb({ buf, width, height, size = 44 }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !buf || width <= 0 || height <= 0) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const octx = off.getContext('2d');
    octx.putImageData(new ImageData(new Uint8ClampedArray(buf), width, height), 0, 0);
    const scale = Math.min((size - 4) / width, (size - 4) / height);
    const dw = width * scale;
    const dh = height * scale;
    ctx.drawImage(off, (size - dw) / 2, (size - dh) / 2, dw, dh);
  }, [buf, width, height, size]);
  return <canvas ref={ref} width={size} height={size} className="ed-px-thumb-canvas" />;
}

export default function PixelEditorModal({
  open,
  projectId,
  initialObjectId = '',
  initialTextureName = '',
  onClose,
  onSaved,
}) {
  const [spriteName, setSpriteName] = useState('new_sprite');
  const [editingExisting, setEditingExisting] = useState(false);
  const [width, setWidth] = useState(16);
  const [height, setHeight] = useState(16);
  const [frames, setFrames] = useState(() => [makeBlankFrame(16, 16)]);
  const [activeFrameIdx, setActiveFrameIdx] = useState(0);
  const [frameTick, setFrameTick] = useState(0);

  // Drawing state
  const [tool, setTool] = useState('pencil'); // pencil | eraser | fill | eyedropper | line | rect | ellipse
  const [color, setColor] = useState('#FF5451');
  const [alpha, setAlpha] = useState(255);
  const [brushSize, setBrushSize] = useState(1);
  const [shapeFilled, setShapeFilled] = useState(false);
  const [mirrorX, setMirrorX] = useState(false);
  const [mirrorY, setMirrorY] = useState(false);
  const [showGrid, setShowGrid] = useState(true);
  const [onionSkin, setOnionSkin] = useState(false);
  const [zoom, setZoom] = useState(20);
  const [paletteName, setPaletteName] = useState('Shawnty Arcade');
  const [recentColors, setRecentColors] = useState(['#FF5451', '#FFD166', '#4AD991', '#3FA9F5', '#FFFFFF', '#100E0F']);

  // Animation preview
  const [fps, setFps] = useState(8);
  const [playing, setPlaying] = useState(true);
  const [previewFrameIdx, setPreviewFrameIdx] = useState(0);
  const [previewBg, setPreviewBg] = useState('dark'); // dark | check | light

  // History & persistence
  const [history, setHistory] = useState([]);
  const [redoStack, setRedoStack] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [openPopover, setOpenPopover] = useState(null); // null | 'canvas' | 'color' | 'palette'
  const [cursorPos, setCursorPos] = useState(null);

  const canvasRef = useRef(null);
  const previewCanvasRef = useRef(null);
  const drawingRef = useRef(null); // { button, startX, startY, lastX, lastY, snapshot, previewBuf }

  const computeFitZoom = useCallback((w, h) => {
    const maxDim = Math.max(w, h, 1);
    return Math.max(4, Math.min(32, Math.floor(384 / maxDim)));
  }, []);

  const pushRecentColor = useCallback((hex) => {
    const up = String(hex || '').toUpperCase();
    if (!/^#[0-9A-F]{6}$/.test(up)) return;
    setRecentColors((prev) => [up, ...prev.filter((c) => c !== up)].slice(0, 12));
  }, []);

  const pushUndo = useCallback((framesSnapshot, frameIdxSnapshot) => {
    setHistory((prev) => [...prev.slice(-(MAX_HISTORY - 1)), {
      frames: cloneFrames(framesSnapshot),
      activeFrameIdx: frameIdxSnapshot,
    }]);
    setRedoStack([]);
  }, []);

  // Load existing sprite/texture or reset to fresh canvas on open
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFeedback(null);
    setConfirmDiscard(false);
    setHistory([]);
    setRedoStack([]);
    setDirty(false);

    const targetName = initialObjectId || initialTextureName;
    if (!targetName || !projectId) {
      setSpriteName('new_sprite');
      setEditingExisting(false);
      setWidth(16);
      setHeight(16);
      setFrames([makeBlankFrame(16, 16)]);
      setActiveFrameIdx(0);
      setFps(8);
      setZoom(computeFitZoom(16, 16));
      setFrameTick((t) => t + 1);
      return;
    }

    (async () => {
      setLoading(true);
      try {
        let texName = initialTextureName || targetName;
        let sheetName = targetName;
        let animName = targetName;
        if (initialObjectId) {
          try {
            const obj = await editorApi.getAsset(projectId, 'objects', initialObjectId);
            if (obj.spritesheet) sheetName = obj.spritesheet;
            if (obj.animations) animName = obj.animations;
          } catch { /* fallback */ }
        }

        let parsed = { texture: texName, frames: [] };
        try {
          const sData = await editorApi.getAsset(projectId, 'spritesheets', sheetName);
          parsed = parseSpritesheet(sData.content, texName);
          if (parsed.texture) texName = parsed.texture;
        } catch { /* single-frame texture */ }

        let loadedFps = 8;
        try {
          const aData = await editorApi.getAsset(projectId, 'animations', animName);
          const firstClip = Array.isArray(aData.clips) ? aData.clips[0] : null;
          const dur = firstClip?.frames?.[0]?.duration;
          if (dur && dur > 0 && dur < 1.0) {
            loadedFps = Math.max(1, Math.min(24, Math.round(1 / dur)));
          }
        } catch { /* default fps */ }

        const blobUrl = await editorApi.fetchTextureBlobUrl(projectId, texName);
        if (!blobUrl) throw new Error(`Texture '${texName}' could not be loaded`);

        const img = new Image();
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = () => reject(new Error('Failed to decode texture'));
          img.src = blobUrl;
        });
        URL.revokeObjectURL(blobUrl);
        if (cancelled) return;

        const sheetFrames = parsed.frames.length > 0
          ? parsed.frames
          : [{ x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight }];

        // Cap editable pixel dimensions safely to 128x128 (pixel art mini-editor)
        const fw = Math.max(1, Math.min(128, sheetFrames[0].w || img.naturalWidth));
        const fh = Math.max(1, Math.min(128, sheetFrames[0].h || img.naturalHeight));

        const extracted = sheetFrames.slice(0, 32).map((fr) => {
          const off = document.createElement('canvas');
          off.width = fw;
          off.height = fh;
          const octx = off.getContext('2d');
          octx.imageSmoothingEnabled = false;
          octx.clearRect(0, 0, fw, fh);
          octx.drawImage(
            img,
            fr.x || 0, fr.y || 0, fr.w || fw, fr.h || fh,
            0, 0, fw, fh
          );
          return new Uint8ClampedArray(octx.getImageData(0, 0, fw, fh).data);
        });

        setSpriteName(targetName);
        setEditingExisting(true);
        setWidth(fw);
        setHeight(fh);
        setFrames(extracted.length > 0 ? extracted : [makeBlankFrame(fw, fh)]);
        setActiveFrameIdx(0);
        setFps(loadedFps);
        setZoom(computeFitZoom(fw, fh));
        setFrameTick((t) => t + 1);
      } catch (err) {
        if (!cancelled) {
          setFeedback({ kind: 'error', text: err.message });
          setSpriteName(targetName || 'new_sprite');
          setEditingExisting(false);
          setWidth(16);
          setHeight(16);
          setFrames([makeBlankFrame(16, 16)]);
          setActiveFrameIdx(0);
          setZoom(computeFitZoom(16, 16));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [open, projectId, initialObjectId, initialTextureName, computeFitZoom]);

  // Animation preview loop
  useEffect(() => {
    if (!open || !playing || frames.length <= 1) return undefined;
    const ms = Math.max(40, Math.round(1000 / Math.max(1, fps)));
    const id = setInterval(() => {
      setPreviewFrameIdx((idx) => (idx + 1) % frames.length);
    }, ms);
    return () => clearInterval(id);
  }, [open, playing, frames.length, fps]);

  // Keep previewFrameIdx in bounds
  useEffect(() => {
    if (previewFrameIdx >= frames.length) setPreviewFrameIdx(0);
    if (activeFrameIdx >= frames.length) setActiveFrameIdx(Math.max(0, frames.length - 1));
  }, [frames.length, previewFrameIdx, activeFrameIdx]);

  // Render main editing canvas
  const renderMainCanvas = useCallback((overrideBuf = null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const cw = width * zoom;
    const ch = height * zoom;
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    // Subtle dark studio checkerboard
    const cell = Math.max(4, Math.floor(zoom / 2));
    for (let y = 0; y < ch; y += cell) {
      for (let x = 0; x < cw; x += cell) {
        const even = ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0;
        ctx.fillStyle = even ? '#1B191A' : '#252223';
        ctx.fillRect(x, y, cell, cell);
      }
    }

    // Onion skin of previous frame (translucent cyan tint)
    if (onionSkin && frames.length > 1) {
      const prevIdx = (activeFrameIdx - 1 + frames.length) % frames.length;
      const prevBuf = frames[prevIdx];
      if (prevBuf) {
        const offPrev = document.createElement('canvas');
        offPrev.width = width;
        offPrev.height = height;
        const pctx = offPrev.getContext('2d');
        pctx.putImageData(new ImageData(new Uint8ClampedArray(prevBuf), width, height), 0, 0);
        ctx.save();
        ctx.globalAlpha = 0.28;
        ctx.drawImage(offPrev, 0, 0, cw, ch);
        ctx.restore();
      }
    }

    // Active frame buffer
    const buf = overrideBuf || frames[activeFrameIdx];
    if (buf) {
      const off = document.createElement('canvas');
      off.width = width;
      off.height = height;
      const octx = off.getContext('2d');
      octx.putImageData(new ImageData(new Uint8ClampedArray(buf), width, height), 0, 0);
      ctx.drawImage(off, 0, 0, cw, ch);
    }

    // Pixel grid
    if (showGrid && zoom >= 6) {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = 1; x < width; x++) {
        const gx = x * zoom + 0.5;
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, ch);
      }
      for (let y = 1; y < height; y++) {
        const gy = y * zoom + 0.5;
        ctx.moveTo(0, gy);
        ctx.lineTo(cw, gy);
      }
      ctx.stroke();
    }

    // Mirror symmetry guides
    if (mirrorX) {
      ctx.strokeStyle = 'rgba(255, 84, 81, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(cw / 2 + 0.5, 0);
      ctx.lineTo(cw / 2 + 0.5, ch);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (mirrorY) {
      ctx.strokeStyle = 'rgba(123, 208, 255, 0.55)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(0, ch / 2 + 0.5);
      ctx.lineTo(cw, ch / 2 + 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Hover pixel outline
    if (cursorPos && cursorPos.x >= 0 && cursorPos.y >= 0 && cursorPos.x < width && cursorPos.y < height) {
      const half = Math.floor((brushSize - 1) / 2);
      const bx = (cursorPos.x - half) * zoom;
      const by = (cursorPos.y - half) * zoom;
      const bs = brushSize * zoom;
      ctx.strokeStyle = tool === 'eraser' ? 'rgba(255, 179, 173, 0.9)' : 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, bs - 1, bs - 1);
    }
  }, [width, height, zoom, frames, activeFrameIdx, showGrid, onionSkin, mirrorX, mirrorY, cursorPos, brushSize, tool]);

  useEffect(() => {
    if (!open) return;
    renderMainCanvas();
  }, [open, renderMainCanvas, frameTick]);

  // Render live animated preview canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !open) return;
    const size = 96;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, size, size);

    if (previewBg === 'dark') {
      ctx.fillStyle = '#100E0F';
      ctx.fillRect(0, 0, size, size);
    } else if (previewBg === 'light') {
      ctx.fillStyle = '#E7E1E2';
      ctx.fillRect(0, 0, size, size);
    } else {
      for (let y = 0; y < size; y += 8) {
        for (let x = 0; x < size; x += 8) {
          ctx.fillStyle = ((x / 8 + y / 8) & 1) === 0 ? '#1E1C1D' : '#2C292A';
          ctx.fillRect(x, y, 8, 8);
        }
      }
    }

    const idx = playing && frames.length > 1 ? (previewFrameIdx % frames.length) : activeFrameIdx;
    const buf = frames[idx] || frames[0];
    if (!buf) return;
    const off = document.createElement('canvas');
    off.width = width;
    off.height = height;
    const octx = off.getContext('2d');
    octx.putImageData(new ImageData(new Uint8ClampedArray(buf), width, height), 0, 0);
    const scale = Math.min((size - 12) / width, (size - 12) / height);
    const dw = Math.max(1, Math.round(width * scale));
    const dh = Math.max(1, Math.round(height * scale));
    ctx.drawImage(off, Math.round((size - dw) / 2), Math.round((size - dh) / 2), dw, dh);
  }, [open, frames, activeFrameIdx, previewFrameIdx, playing, width, height, previewBg, frameTick]);

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, { frames: cloneFrames(frames), activeFrameIdx }]);
      setFrames(cloneFrames(last.frames));
      setActiveFrameIdx(Math.min(last.activeFrameIdx, last.frames.length - 1));
      setFrameTick((t) => t + 1);
      setDirty(true);
      return prev.slice(0, -1);
    });
  }, [frames, activeFrameIdx]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setHistory((h) => [...h, { frames: cloneFrames(frames), activeFrameIdx }]);
      setFrames(cloneFrames(next.frames));
      setActiveFrameIdx(Math.min(next.activeFrameIdx, next.frames.length - 1));
      setFrameTick((t) => t + 1);
      setDirty(true);
      return prev.slice(0, -1);
    });
  }, [frames, activeFrameIdx]);

  const getPixelCoords = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * width);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * height);
    if (x < 0 || y < 0 || x >= width || y >= height) return null;
    return { x, y };
  };

  const sampleColorAt = (x, y) => {
    const buf = frames[activeFrameIdx];
    if (!buf) return;
    const idx = (y * width + x) * 4;
    const a = buf[idx + 3];
    if (a === 0) return;
    const hex = rgbaToHex(buf[idx], buf[idx + 1], buf[idx + 2]);
    setColor(hex);
    setAlpha(a);
    pushRecentColor(hex);
  };

  const handlePointerDown = (e) => {
    if (loading) return;
    e.preventDefault();
    const pt = getPixelCoords(e);
    if (!pt) return;

    // Alt+Click or Eyedropper picks color
    if (e.altKey || tool === 'eyedropper') {
      sampleColorAt(pt.x, pt.y);
      if (tool === 'eyedropper') setTool('pencil');
      return;
    }

    const isRight = e.button === 2;
    const activeTool = isRight ? 'eraser' : tool;
    const rgba = activeTool === 'eraser' ? [0, 0, 0, 0] : hexToRgba(color, alpha);
    if (activeTool !== 'eraser') pushRecentColor(color);

    const currentBuf = frames[activeFrameIdx];
    if (!currentBuf) return;

    if (activeTool === 'fill') {
      const next = new Uint8ClampedArray(currentBuf);
      if (floodFillPixels(next, width, height, pt.x, pt.y, rgba)) {
        pushUndo(frames, activeFrameIdx);
        setFrames((prev) => prev.map((b, i) => (i === activeFrameIdx ? next : b)));
        setFrameTick((t) => t + 1);
        setDirty(true);
      }
      return;
    }

    const workBuf = new Uint8ClampedArray(currentBuf);
    drawingRef.current = {
      activeTool,
      rgba,
      startX: pt.x,
      startY: pt.y,
      lastX: pt.x,
      lastY: pt.y,
      baseBuf: new Uint8ClampedArray(currentBuf),
      workBuf,
      snapshotFrames: cloneFrames(frames),
      snapshotIdx: activeFrameIdx,
    };

    if (activeTool === 'pencil' || activeTool === 'eraser') {
      stampBrush(workBuf, width, height, pt.x, pt.y, brushSize, rgba, mirrorX, mirrorY);
      renderMainCanvas(workBuf);
    } else {
      renderMainCanvas(workBuf);
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e) => {
    const pt = getPixelCoords(e);
    setCursorPos(pt);
    const st = drawingRef.current;
    if (!st || !pt) return;

    if (st.activeTool === 'pencil' || st.activeTool === 'eraser') {
      drawLinePixels(st.workBuf, width, height, st.lastX, st.lastY, pt.x, pt.y, brushSize, st.rgba, mirrorX, mirrorY);
      st.lastX = pt.x;
      st.lastY = pt.y;
      renderMainCanvas(st.workBuf);
    } else {
      const preview = new Uint8ClampedArray(st.baseBuf);
      if (st.activeTool === 'line') {
        drawLinePixels(preview, width, height, st.startX, st.startY, pt.x, pt.y, brushSize, st.rgba, mirrorX, mirrorY);
      } else if (st.activeTool === 'rect') {
        drawRectPixels(preview, width, height, st.startX, st.startY, pt.x, pt.y, shapeFilled, brushSize, st.rgba, mirrorX, mirrorY);
      } else if (st.activeTool === 'ellipse') {
        drawEllipsePixels(preview, width, height, st.startX, st.startY, pt.x, pt.y, shapeFilled, brushSize, st.rgba, mirrorX, mirrorY);
      }
      st.workBuf = preview;
      renderMainCanvas(preview);
    }
  };

  const finishStroke = () => {
    const st = drawingRef.current;
    if (!st) return;
    drawingRef.current = null;
    pushUndo(st.snapshotFrames, st.snapshotIdx);
    const committed = new Uint8ClampedArray(st.workBuf);
    setFrames((prev) => prev.map((b, i) => (i === st.snapshotIdx ? committed : b)));
    setFrameTick((t) => t + 1);
    setDirty(true);
  };

  // Frame transforms (all undoable)
  const mutateActiveFrame = (fn) => {
    const cur = frames[activeFrameIdx];
    if (!cur) return;
    pushUndo(frames, activeFrameIdx);
    const next = fn(new Uint8ClampedArray(cur), width, height);
    setFrames((prev) => prev.map((b, i) => (i === activeFrameIdx ? next : b)));
    setFrameTick((t) => t + 1);
    setDirty(true);
  };

  const flipHorizontal = () => mutateActiveFrame((src, w, h) => {
    const dst = makeBlankFrame(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        const d = (y * w + (w - 1 - x)) * 4;
        dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3];
      }
    }
    return dst;
  });

  const flipVertical = () => mutateActiveFrame((src, w, h) => {
    const dst = makeBlankFrame(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        const d = ((h - 1 - y) * w + x) * 4;
        dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3];
      }
    }
    return dst;
  });

  const rotate90CW = () => mutateActiveFrame((src, w, h) => {
    const dst = makeBlankFrame(w, h);
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = Math.round(cx - (y - cy));
        const ny = Math.round(cy + (x - cx));
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
          const s = (y * w + x) * 4;
          const d = (ny * w + nx) * 4;
          dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3];
        }
      }
    }
    return dst;
  });

  const nudgeFrame = (dx, dy) => mutateActiveFrame((src, w, h) => {
    const dst = makeBlankFrame(w, h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const nx = (x + dx + w) % w;
        const ny = (y + dy + h) % h;
        const s = (y * w + x) * 4;
        const d = (ny * w + nx) * 4;
        dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3];
      }
    }
    return dst;
  });

  const clearActiveFrame = () => mutateActiveFrame((_, w, h) => makeBlankFrame(w, h));

  const resizeCanvas = (newW, newH) => {
    if (newW === width && newH === height) return;
    pushUndo(frames, activeFrameIdx);
    const resized = frames.map((src) => {
      const dst = makeBlankFrame(newW, newH);
      const minW = Math.min(width, newW);
      const minH = Math.min(height, newH);
      const offX = Math.floor((newW - minW) / 2);
      const offY = Math.floor((newH - minH) / 2);
      const srcX = Math.floor((width - minW) / 2);
      const srcY = Math.floor((height - minH) / 2);
      for (let y = 0; y < minH; y++) {
        for (let x = 0; x < minW; x++) {
          const s = ((y + srcY) * width + (x + srcX)) * 4;
          const d = ((y + offY) * newW + (x + offX)) * 4;
          dst[d] = src[s]; dst[d + 1] = src[s + 1]; dst[d + 2] = src[s + 2]; dst[d + 3] = src[s + 3];
        }
      }
      return dst;
    });
    setWidth(newW);
    setHeight(newH);
    setFrames(resized);
    setZoom(computeFitZoom(newW, newH));
    setFrameTick((t) => t + 1);
    setDirty(true);
  };

  // Frame timeline actions
  const addBlankFrame = () => {
    if (frames.length >= 32) return;
    pushUndo(frames, activeFrameIdx);
    const next = [...frames];
    next.splice(activeFrameIdx + 1, 0, makeBlankFrame(width, height));
    setFrames(next);
    setActiveFrameIdx(activeFrameIdx + 1);
    setFrameTick((t) => t + 1);
    setDirty(true);
  };

  const duplicateFrame = () => {
    if (frames.length >= 32) return;
    pushUndo(frames, activeFrameIdx);
    const next = [...frames];
    next.splice(activeFrameIdx + 1, 0, new Uint8ClampedArray(frames[activeFrameIdx]));
    setFrames(next);
    setActiveFrameIdx(activeFrameIdx + 1);
    setFrameTick((t) => t + 1);
    setDirty(true);
  };

  const moveFrame = (dir) => {
    const target = activeFrameIdx + dir;
    if (target < 0 || target >= frames.length) return;
    pushUndo(frames, activeFrameIdx);
    const next = [...frames];
    const [item] = next.splice(activeFrameIdx, 1);
    next.splice(target, 0, item);
    setFrames(next);
    setActiveFrameIdx(target);
    setFrameTick((t) => t + 1);
    setDirty(true);
  };

  const deleteFrame = () => {
    if (frames.length <= 1) return;
    pushUndo(frames, activeFrameIdx);
    const next = frames.filter((_, i) => i !== activeFrameIdx);
    setFrames(next);
    setActiveFrameIdx(Math.max(0, Math.min(activeFrameIdx, next.length - 1)));
    setFrameTick((t) => t + 1);
    setDirty(true);
  };

  // Export horizontal PNG strip blob
  const renderStripBlob = useCallback(async () => {
    const strip = document.createElement('canvas');
    strip.width = width * frames.length;
    strip.height = height;
    const ctx = strip.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    frames.forEach((buf, idx) => {
      const off = document.createElement('canvas');
      off.width = width;
      off.height = height;
      off.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(buf), width, height), 0, 0);
      ctx.drawImage(off, idx * width, 0);
    });
    return new Promise((resolve, reject) => {
      strip.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to encode PNG strip'));
      }, 'image/png');
    });
  }, [frames, width, height]);

  const handleSave = useCallback(async (forceOverwrite = false) => {
    const clean = spriteName.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^-+/, '');
    if (!clean) {
      setFeedback({ kind: 'error', text: 'Enter a valid sprite name (letters, numbers, _ or -).' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const blob = await renderStripBlob();
      const shouldOverwrite = forceOverwrite || (editingExisting && clean === (initialObjectId || initialTextureName));
      const res = await editorApi.savePixelSprite(projectId, {
        file: blob,
        name: clean,
        frameWidth: width,
        frameHeight: height,
        frameCount: frames.length,
        fps,
        clipName: 'idle',
        overwrite: shouldOverwrite,
      });
      setSpriteName(res.name);
      setEditingExisting(true);
      setDirty(false);
      setFeedback({
        kind: 'ok',
        text: `Saved '${res.name}' (${res.frameWidth}×${res.frameHeight}, ${res.frameCount} frame${res.frameCount === 1 ? '' : 's'}).`,
      });
      await onSaved?.(res.name);
    } catch (err) {
      if (err.status === 409) {
        setFeedback({ kind: 'conflict', text: `Sprite '${clean}' already exists. Overwrite it or pick a new name.` });
      } else {
        setFeedback({ kind: 'error', text: err.message });
      }
    } finally {
      setSaving(false);
    }
  }, [spriteName, renderStripBlob, editingExisting, initialObjectId, initialTextureName, projectId, width, height, frames.length, fps, onSaved]);

  const handleDownloadPng = async () => {
    try {
      const blob = await renderStripBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${spriteName.trim() || 'sprite'}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    }
  };

  const requestClose = useCallback(() => {
    if (dirty && !confirmDiscard) {
      setConfirmDiscard(true);
      return;
    }
    setConfirmDiscard(false);
    onClose?.();
  }, [dirty, confirmDiscard, onClose]);

  // Scoped keyboard shortcuts while Pixel Editor is open
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      const tag = e.target.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        requestClose();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        e.stopPropagation();
        handleSave(false);
        return;
      }
      if (inInput) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        handleRedo();
        return;
      }

      const k = e.key.toLowerCase();
      if (k === 'b') setTool('pencil');
      else if (k === 'e') setTool('eraser');
      else if (k === 'g') setTool('fill');
      else if (k === 'i') setTool('eyedropper');
      else if (k === 'l') setTool('line');
      else if (k === 'r') setTool('rect');
      else if (k === 'c') setTool('ellipse');
      else if (k === 'm') setMirrorX((v) => !v);
      else if (k === 'o') setOnionSkin((v) => !v);
      else if (e.key === '#') setShowGrid((v) => !v);
      else if (e.key === '[' && frames.length > 1) setActiveFrameIdx((i) => (i - 1 + frames.length) % frames.length);
      else if (e.key === ']' && frames.length > 1) setActiveFrameIdx((i) => (i + 1) % frames.length);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, requestClose, handleSave, handleUndo, handleRedo, frames.length]);

  if (!open) return null;

  const paletteColors = PALETTES[paletteName] || PALETTES['Shawnty Arcade'];
  const TOOLS = [
    { id: 'pencil', label: 'Pencil', key: 'B', icon: Pencil },
    { id: 'eraser', label: 'Eraser', key: 'E', icon: Eraser },
    { id: 'fill', label: 'Fill', key: 'G', icon: PaintBucket },
    { id: 'eyedropper', label: 'Pick', key: 'I', icon: Pipette },
    { id: 'line', label: 'Line', key: 'L', icon: Minus },
    { id: 'rect', label: 'Rect', key: 'R', icon: Square },
    { id: 'ellipse', label: 'Circle', key: 'C', icon: Circle },
  ];

  return (
    <div className="ed-modal-backdrop" onClick={requestClose}>
      <div
        className="ed-modal ed-px-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Pixel Art Sprite Editor"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Studio Bar */}
        <div className="ed-modal-header ed-px-header">
          <div className="ed-px-header-left">
            <Palette size={16} className="ed-accent-icon" />
            <h2>Pixel Sprite Studio</h2>
            <input
              type="text"
              className="ed-input ed-input-sm ed-px-name-input"
              value={spriteName}
              onChange={(e) => { setSpriteName(e.target.value); setDirty(true); }}
              placeholder="sprite_name"
              aria-label="Sprite asset name"
              spellCheck={false}
            />
            {dirty && <span className="ed-px-dirty-pill" title="Unsaved pixel edits">Unsaved</span>}
          </div>

          <div className="ed-px-header-right">
            <div className="ed-px-pop-wrap">
              <button
                type="button"
                className={`ed-btn ed-btn-secondary ed-btn-xs ${openPopover === 'canvas' ? 'ed-btn-active' : ''}`}
                onClick={() => setOpenPopover((p) => (p === 'canvas' ? null : 'canvas'))}
                aria-expanded={openPopover === 'canvas'}
                aria-haspopup="menu"
                title="Change canvas pixel size"
              >
                <span>{width}×{height} px</span>
              </button>
              {openPopover === 'canvas' && (
                <div className="ed-px-pop" role="menu" aria-label="Canvas size presets">
                  {CANVAS_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      role="menuitem"
                      className={`ed-px-pop-item ${width === p.w && height === p.h ? 'is-active' : ''}`}
                      onClick={() => { resizeCanvas(p.w, p.h); setOpenPopover(null); }}
                    >
                      {p.label} px
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-xs"
              onClick={handleDownloadPng}
              title="Export spritesheet PNG strip to your computer"
            >
              <Download size={13} />
              <span>Export PNG</span>
            </button>

            <button
              type="button"
              className="ed-btn ed-btn-primary ed-btn-xs"
              disabled={saving || loading}
              onClick={() => handleSave(false)}
              title="Save PNG, TGA, spritesheet & animation to project (Ctrl+S)"
              aria-keyshortcuts="Control+S"
            >
              <Save size={13} />
              <span>{saving ? 'Saving...' : 'Save to Project'}</span>
            </button>

            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon"
              onClick={requestClose}
              aria-label="Close Pixel Sprite Studio"
              title="Close (Esc)"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Unsaved discard bar or save feedback */}
        {confirmDiscard && (
          <div className="ed-px-banner is-warn" role="alert">
            <AlertCircle size={14} />
            <span>You have unsaved pixel edits. Close and discard your changes?</span>
            <div className="ed-px-banner-actions">
              <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={() => setConfirmDiscard(false)}>
                Keep Editing
              </button>
              <button type="button" className="ed-btn ed-btn-danger ed-btn-xs" onClick={() => { setConfirmDiscard(false); onClose?.(); }}>
                Discard &amp; Close
              </button>
            </div>
          </div>
        )}

        {feedback && !confirmDiscard && (
          <div className={`ed-px-banner is-${feedback.kind === 'ok' ? 'ok' : 'error'}`} role="status">
            {feedback.kind === 'ok' ? <Check size={14} /> : <AlertCircle size={14} />}
            <span>{feedback.text}</span>
            {feedback.kind === 'conflict' && (
              <div className="ed-px-banner-actions">
                <button type="button" className="ed-btn ed-btn-primary ed-btn-xs" disabled={saving} onClick={() => handleSave(true)}>
                  Overwrite Existing
                </button>
              </div>
            )}
          </div>
        )}

        {/* Main 3-column Studio Body */}
        <div className="ed-px-workspace">
          {/* Left Rail: Drawing Tools, Symmetry & Transforms */}
          <aside className="ed-px-tools" aria-label="Drawing tools">
            <div className="ed-px-section">
              <div className="ed-px-section-label">Tools</div>
              <div className="ed-px-tool-grid">
                {TOOLS.map((t) => {
                  const Icon = t.icon;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className={`ed-px-tool-btn ${tool === t.id ? 'is-active' : ''}`}
                      onClick={() => setTool(t.id)}
                      title={`${t.label} (${t.key})`}
                      aria-label={`${t.label} (${t.key})`}
                      aria-pressed={tool === t.id}
                      aria-keyshortcuts={t.key}
                    >
                      <Icon size={14} />
                      <span>{t.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="ed-px-section">
              <div className="ed-px-section-label">Brush &amp; Symmetry</div>
              <div className="ed-px-chip-row">
                {[1, 2, 3, 4].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    className={`ed-px-chip ${brushSize === sz ? 'is-active' : ''}`}
                    onClick={() => setBrushSize(sz)}
                    title={`Brush size ${sz}px`}
                    aria-pressed={brushSize === sz}
                  >
                    {sz}px
                  </button>
                ))}
              </div>
              {(tool === 'rect' || tool === 'ellipse') && (
                <div className="ed-px-chip-row">
                  <button
                    type="button"
                    className={`ed-px-chip ${!shapeFilled ? 'is-active' : ''}`}
                    onClick={() => setShapeFilled(false)}
                  >
                    Outline
                  </button>
                  <button
                    type="button"
                    className={`ed-px-chip ${shapeFilled ? 'is-active' : ''}`}
                    onClick={() => setShapeFilled(true)}
                  >
                    Filled
                  </button>
                </div>
              )}
              <div className="ed-px-chip-row">
                <button
                  type="button"
                  className={`ed-px-chip ${mirrorX ? 'is-active' : ''}`}
                  onClick={() => setMirrorX((v) => !v)}
                  title="Mirror horizontally while drawing (M)"
                  aria-pressed={mirrorX}
                  aria-keyshortcuts="M"
                >
                  Mirror X
                </button>
                <button
                  type="button"
                  className={`ed-px-chip ${mirrorY ? 'is-active' : ''}`}
                  onClick={() => setMirrorY((v) => !v)}
                  title="Mirror vertically while drawing"
                  aria-pressed={mirrorY}
                >
                  Mirror Y
                </button>
              </div>
            </div>

            <div className="ed-px-section">
              <div className="ed-px-section-label">Transform Frame</div>
              <div className="ed-px-icon-row">
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={flipHorizontal} title="Flip Frame Horizontally" aria-label="Flip Frame Horizontally">
                  <FlipHorizontal2 size={14} />
                </button>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={flipVertical} title="Flip Frame Vertically" aria-label="Flip Frame Vertically">
                  <FlipVertical2 size={14} />
                </button>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={rotate90CW} title="Rotate Frame 90° Clockwise" aria-label="Rotate Frame 90 Degrees">
                  <RotateCw size={14} />
                </button>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={clearActiveFrame} title="Clear Active Frame (Undoable)" aria-label="Clear Active Frame">
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="ed-px-icon-row">
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={() => nudgeFrame(-1, 0)} title="Nudge Pixels Left" aria-label="Nudge Left">
                  <ArrowLeft size={13} />
                </button>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={() => nudgeFrame(0, -1)} title="Nudge Pixels Up" aria-label="Nudge Up">
                  <ArrowUp size={13} />
                </button>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={() => nudgeFrame(0, 1)} title="Nudge Pixels Down" aria-label="Nudge Down">
                  <ArrowDown size={13} />
                </button>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={() => nudgeFrame(1, 0)} title="Nudge Pixels Right" aria-label="Nudge Right">
                  <ArrowRight size={13} />
                </button>
              </div>
            </div>

            <div className="ed-px-section">
              <div className="ed-px-section-label">History &amp; View</div>
              <div className="ed-px-icon-row">
                <button
                  type="button"
                  className="ed-btn ed-btn-ghost ed-btn-icon"
                  disabled={history.length === 0}
                  onClick={handleUndo}
                  title={history.length === 0 ? 'Nothing to undo' : 'Undo (Ctrl+Z)'}
                  aria-label="Undo"
                  aria-keyshortcuts="Control+Z"
                >
                  <Undo2 size={14} />
                </button>
                <button
                  type="button"
                  className="ed-btn ed-btn-ghost ed-btn-icon"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  title={redoStack.length === 0 ? 'Nothing to redo' : 'Redo (Ctrl+Y)'}
                  aria-label="Redo"
                  aria-keyshortcuts="Control+Y"
                >
                  <Redo2 size={14} />
                </button>
                <button
                  type="button"
                  className={`ed-btn ed-btn-icon ${showGrid ? 'ed-btn-active' : 'ed-btn-ghost'}`}
                  onClick={() => setShowGrid((v) => !v)}
                  title="Toggle Pixel Grid (#)"
                  aria-label="Toggle Pixel Grid"
                  aria-pressed={showGrid}
                >
                  <Grid3x3 size={14} />
                </button>
                <button
                  type="button"
                  className={`ed-btn ed-btn-icon ${onionSkin ? 'ed-btn-active' : 'ed-btn-ghost'}`}
                  onClick={() => setOnionSkin((v) => !v)}
                  disabled={frames.length <= 1}
                  title={frames.length <= 1 ? 'Add a second frame to enable Onion Skin' : 'Toggle Onion Skin previous frame overlay (O)'}
                  aria-label="Toggle Onion Skin"
                  aria-pressed={onionSkin}
                >
                  <Layers size={14} />
                </button>
              </div>
            </div>
          </aside>

          {/* Center Pixel Canvas Stage */}
          <main className="ed-px-stage">
            <div
              className="ed-px-canvas-scroll"
              onWheel={(e) => {
                if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                e.preventDefault();
                setZoom((z) => Math.max(4, Math.min(36, z + (e.deltaY < 0 ? 2 : -2))));
              }}
            >
              {loading ? (
                <div className="ed-empty-note">Loading sprite frames...</div>
              ) : (
                <canvas
                  ref={canvasRef}
                  className={`ed-px-canvas tool-${tool}`}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={finishStroke}
                  onPointerCancel={finishStroke}
                  onPointerLeave={() => { setCursorPos(null); }}
                  onContextMenu={(e) => e.preventDefault()}
                />
              )}
            </div>

            <div className="ed-px-status-bar">
              <span className="ed-px-status-readout">
                {cursorPos ? `X: ${cursorPos.x}  Y: ${cursorPos.y}` : `${width}×${height} px`}
              </span>
              <span className="ed-px-status-hint">
                Left-click: draw · Right-click: erase · Alt+Click: pick color · Scroll: zoom
              </span>
              <div className="ed-px-zoom-controls">
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={() => setZoom((z) => Math.max(4, z - 2))} title="Zoom Out" aria-label="Zoom Out">
                  <ZoomOut size={13} />
                </button>
                <span className="ed-px-zoom-label">{zoom}×</span>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={() => setZoom((z) => Math.min(36, z + 2))} title="Zoom In" aria-label="Zoom In">
                  <ZoomIn size={13} />
                </button>
                <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={() => setZoom(computeFitZoom(width, height))} title="Fit Canvas to Stage" aria-label="Fit Canvas">
                  <Maximize2 size={13} />
                </button>
              </div>
            </div>
          </main>

          {/* Right Panel: Animation Preview + Color Palette */}
          <aside className="ed-px-side" aria-label="Animation preview and color palette">
            <div className="ed-px-card">
              <div className="ed-px-card-head">
                <span>Live Preview</span>
                <div className="ed-px-bg-pills">
                  {[['dark', 'Dark'], ['check', 'Grid'], ['light', 'Light']].map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`ed-px-mini-pill ${previewBg === id ? 'is-active' : ''}`}
                      onClick={() => setPreviewBg(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="ed-px-preview-wrap">
                <canvas ref={previewCanvasRef} width={96} height={96} className="ed-px-preview-canvas" />
              </div>
              <div className="ed-px-preview-controls">
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-xs"
                  disabled={frames.length <= 1}
                  onClick={() => setPlaying((p) => !p)}
                  title={frames.length <= 1 ? 'Add more frames to animate' : (playing ? 'Pause animation preview' : 'Play animation preview')}
                >
                  {playing && frames.length > 1 ? <Pause size={12} /> : <Play size={12} />}
                  <span>{playing && frames.length > 1 ? 'Pause' : 'Play'}</span>
                </button>
                <div className="ed-px-fps-stepper" role="group" aria-label="Animation playback speed">
                  <button
                    type="button"
                    className="ed-btn ed-btn-ghost ed-btn-icon"
                    disabled={fps <= 1}
                    onClick={() => { setFps((v) => Math.max(1, v - 1)); setDirty(true); }}
                    title="Slower playback"
                    aria-label="Decrease FPS"
                  >
                    <ChevronLeft size={13} />
                  </button>
                  <span className="ed-px-fps-readout">{fps} FPS</span>
                  <button
                    type="button"
                    className="ed-btn ed-btn-ghost ed-btn-icon"
                    disabled={fps >= 24}
                    onClick={() => { setFps((v) => Math.min(24, v + 1)); setDirty(true); }}
                    title="Faster playback"
                    aria-label="Increase FPS"
                  >
                    <ChevronRight size={13} />
                  </button>
                </div>
              </div>
            </div>

            <div className="ed-px-card">
              <div className="ed-px-card-head">
                <span>Color</span>
                <div className="ed-px-pop-wrap">
                  <button
                    type="button"
                    className={`ed-px-mini-pill ${openPopover === 'color' ? 'is-active' : ''}`}
                    onClick={() => setOpenPopover((p) => (p === 'color' ? null : 'color'))}
                    aria-expanded={openPopover === 'color'}
                    title="Fine-tune custom color, hex code & opacity"
                  >
                    {color} · {Math.round((alpha / 255) * 100)}%
                  </button>
                  {openPopover === 'color' && (
                    <div className="ed-px-pop ed-px-pop-wide" role="dialog" aria-label="Custom color controls">
                      <div className="ed-px-color-row">
                        <input
                          type="color"
                          className="ed-px-color-picker"
                          value={color}
                          onChange={(e) => { setColor(e.target.value.toUpperCase()); if (tool === 'eraser') setTool('pencil'); }}
                          aria-label="Active brush color"
                        />
                        <input
                          type="text"
                          className="ed-input ed-input-sm ed-px-hex-input"
                          value={color}
                          onChange={(e) => {
                            const v = e.target.value.toUpperCase();
                            if (/^#?[0-9A-F]{0,6}$/.test(v)) {
                              setColor(v.startsWith('#') ? v : `#${v}`);
                            }
                          }}
                          aria-label="Hex color code"
                          spellCheck={false}
                        />
                      </div>
                      <label className="ed-px-opacity-row">
                        <span>Opacity</span>
                        <input
                          type="range"
                          min={16}
                          max={255}
                          value={alpha}
                          onChange={(e) => setAlpha(Number(e.target.value))}
                          aria-label="Brush opacity"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>

              <button
                type="button"
                className="ed-px-active-color-bar"
                onClick={() => setOpenPopover((p) => (p === 'color' ? null : 'color'))}
                title="Click to customize hex color & opacity"
              >
                <span className="ed-px-active-swatch" style={{ backgroundColor: color, opacity: alpha / 255 }} />
                <span className="ed-px-active-hex">{color}</span>
                <span className="ed-px-active-edit">Custom</span>
              </button>

              {recentColors.length > 0 && (
                <div className="ed-px-swatch-block">
                  <span className="ed-px-sub-label">Recent</span>
                  <div className="ed-px-swatches">
                    {recentColors.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        className={`ed-px-swatch ${color.toUpperCase() === hex ? 'is-active' : ''}`}
                        style={{ backgroundColor: hex }}
                        onClick={() => { setColor(hex); if (tool === 'eraser') setTool('pencil'); }}
                        title={hex}
                        aria-label={`Select recent color ${hex}`}
                      />
                    ))}
                  </div>
                </div>
              )}

              <div className="ed-px-swatch-block">
                <div className="ed-px-card-head">
                  <span className="ed-px-sub-label">Palette</span>
                  <div className="ed-px-pop-wrap">
                    <button
                      type="button"
                      className={`ed-px-mini-pill ${openPopover === 'palette' ? 'is-active' : ''}`}
                      onClick={() => setOpenPopover((p) => (p === 'palette' ? null : 'palette'))}
                      aria-expanded={openPopover === 'palette'}
                      aria-haspopup="menu"
                    >
                      {paletteName} ▾
                    </button>
                    {openPopover === 'palette' && (
                      <div className="ed-px-pop" role="menu" aria-label="Color palette presets">
                        {Object.keys(PALETTES).map((p) => (
                          <button
                            key={p}
                            type="button"
                            role="menuitem"
                            className={`ed-px-pop-item ${paletteName === p ? 'is-active' : ''}`}
                            onClick={() => { setPaletteName(p); setOpenPopover(null); }}
                          >
                            {p}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
                <div className="ed-px-swatches">
                  {paletteColors.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      className={`ed-px-swatch ${color.toUpperCase() === hex ? 'is-active' : ''}`}
                      style={{ backgroundColor: hex }}
                      onClick={() => { setColor(hex); pushRecentColor(hex); if (tool === 'eraser') setTool('pencil'); }}
                      title={hex}
                      aria-label={`Select palette color ${hex}`}
                    />
                  ))}
                </div>
              </div>
            </div>
          </aside>
        </div>

        {/* Bottom Frame Timeline Strip */}
        <footer className="ed-px-timeline" aria-label="Animation frame timeline">
          <div className="ed-px-timeline-actions">
            <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" onClick={addBlankFrame} disabled={frames.length >= 32} title="Add blank frame">
              <Plus size={12} />
              <span>Frame</span>
            </button>
            <button type="button" className="ed-btn ed-btn-ghost ed-btn-xs" onClick={duplicateFrame} disabled={frames.length >= 32} title="Duplicate active frame">
              <Copy size={12} />
              <span>Duplicate</span>
            </button>
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon"
              disabled={activeFrameIdx <= 0}
              onClick={() => moveFrame(-1)}
              title="Move frame left"
              aria-label="Move frame left"
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon"
              disabled={activeFrameIdx >= frames.length - 1}
              onClick={() => moveFrame(1)}
              title="Move frame right"
              aria-label="Move frame right"
            >
              <ChevronRight size={14} />
            </button>
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon"
              disabled={frames.length <= 1}
              onClick={deleteFrame}
              title={frames.length <= 1 ? 'Sprite must have at least 1 frame' : 'Delete active frame'}
              aria-label="Delete active frame"
            >
              <Trash2 size={13} />
            </button>
          </div>

          <div className="ed-px-frames-strip" role="listbox" aria-label="Sprite frames">
            {frames.map((buf, idx) => (
              <button
                key={`${idx}-${frameTick}`}
                type="button"
                role="option"
                aria-selected={idx === activeFrameIdx}
                className={`ed-px-frame-card ${idx === activeFrameIdx ? 'is-active' : ''}`}
                onClick={() => setActiveFrameIdx(idx)}
              >
                <FrameThumb buf={buf} width={width} height={height} size={42} />
                <span className="ed-px-frame-num">#{idx + 1}</span>
              </button>
            ))}
          </div>

          <div className="ed-px-sheet-meta">
            <span>Sheet: {width * frames.length}×{height}</span>
            <span>{frames.length} {frames.length === 1 ? 'frame' : 'frames'}</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
