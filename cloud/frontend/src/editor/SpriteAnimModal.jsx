import { useState, useEffect, useRef, useCallback } from 'react';
import {
  X,
  Grid3x3,
  Film,
  Play,
  Pause,
  Plus,
  Trash2,
  Upload,
  Save,
  Check,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Palette,
} from 'lucide-react';
import { editorApi, parseSpritesheet } from './editorApi';

function FrameCanvas({ image, frame, size = 56 }) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || !image || !image.complete || image.naturalWidth === 0 || !frame) return;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = false;
    const sx = Math.max(0, Math.min(frame.x || 0, image.naturalWidth - 1));
    const sy = Math.max(0, Math.min(frame.y || 0, image.naturalHeight - 1));
    const sw = Math.max(1, Math.min(frame.w || image.naturalWidth, image.naturalWidth - sx));
    const sh = Math.max(1, Math.min(frame.h || image.naturalHeight, image.naturalHeight - sy));
    const scale = Math.min((size - 6) / sw, (size - 6) / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    ctx.drawImage(image, sx, sy, sw, sh, (size - dw) / 2, (size - dh) / 2, dw, dh);
  }, [image, frame, size]);
  return <canvas ref={ref} width={size} height={size} className="ed-frame-canvas" />;
}

export default function SpriteAnimModal({
  open,
  objectId,
  initialTab = 'sheet',
  projectId,
  onClose,
  onSaved,
  onEditPixels,
}) {
  const [tab, setTab] = useState(initialTab);
  const [loading, setLoading] = useState(false);
  const [sheetName, setSheetName] = useState('');
  const [animName, setAnimName] = useState('');
  const [textureName, setTextureName] = useState('');
  const [image, setImage] = useState(null);
  const [frames, setFrames] = useState([]);
  const [cols, setCols] = useState(1);
  const [rows, setRows] = useState(1);
  const [frameW, setFrameW] = useState(32);
  const [frameH, setFrameH] = useState(32);

  const [clips, setClips] = useState([]);
  const [selectedClipIdx, setSelectedClipIdx] = useState(0);
  const [newClipName, setNewClipName] = useState('');
  const [playing, setPlaying] = useState(true);
  const [previewStep, setPreviewStep] = useState(0);

  const [saving, setSaving] = useState(false);
  const [appending, setAppending] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const sheetCanvasRef = useRef(null);
  const appendFileRef = useRef(null);
  const blobUrlRef = useRef(null);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  const loadAll = useCallback(async () => {
    if (!open || !projectId || !objectId) return;
    setLoading(true);
    setFeedback(null);
    try {
      let sName = objectId;
      let aName = objectId;
      try {
        const obj = await editorApi.getAsset(projectId, 'objects', objectId);
        if (obj.spritesheet) sName = obj.spritesheet;
        if (obj.animations) aName = obj.animations;
      } catch { /* fallback to objectId */ }
      setSheetName(sName);
      setAnimName(aName);

      // Load spritesheet
      let parsed = { texture: sName, frames: [] };
      try {
        const sData = await editorApi.getAsset(projectId, 'spritesheets', sName);
        parsed = parseSpritesheet(sData.content, sName);
      } catch { /* empty sheet */ }
      setTextureName(parsed.texture || sName);
      setFrames(parsed.frames);

      // Load texture image
      const url = await editorApi.fetchTextureBlobUrl(projectId, parsed.texture || sName);
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = url;
      if (url) {
        const img = new Image();
        await new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
          img.src = url;
        });
        setImage(img);
        const first = parsed.frames[0];
        const fw = first?.w || img.naturalWidth || 32;
        const fh = first?.h || img.naturalHeight || 32;
        setFrameW(fw);
        setFrameH(fh);
        setCols(Math.max(1, Math.round((img.naturalWidth || fw) / fw)));
        setRows(Math.max(1, Math.round((img.naturalHeight || fh) / fh)));
      } else {
        setImage(null);
      }

      // Load animation clips
      try {
        const aData = await editorApi.getAsset(projectId, 'animations', aName);
        setClips(Array.isArray(aData.clips) && aData.clips.length > 0
          ? aData.clips
          : [{ name: 'idle', frames: [{ frame: 0, duration: 0.2 }] }]);
      } catch {
        setClips([{ name: 'idle', frames: [{ frame: 0, duration: 0.2 }] }]);
      }
      setSelectedClipIdx(0);
      setPreviewStep(0);
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [open, projectId, objectId]);

  useEffect(() => {
    loadAll();
    return () => {
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
    };
  }, [loadAll]);

  // Draw spritesheet overview canvas with numbered frame grid
  useEffect(() => {
    const canvas = sheetCanvasRef.current;
    if (!canvas || !image || !image.complete || image.naturalWidth === 0 || tab !== 'sheet') return;
    const maxW = 540;
    const maxH = 260;
    const scale = Math.min(maxW / image.naturalWidth, maxH / image.naturalHeight, 4);
    const dw = Math.max(1, Math.round(image.naturalWidth * scale));
    const dh = Math.max(1, Math.round(image.naturalHeight * scale));
    canvas.width = dw;
    canvas.height = dh;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, dw, dh);
    ctx.drawImage(image, 0, 0, dw, dh);

    frames.forEach((f, idx) => {
      const rx = (f.x || 0) * scale;
      const ry = (f.y || 0) * scale;
      const rw = (f.w || 32) * scale;
      const rh = (f.h || 32) * scale;
      ctx.strokeStyle = 'rgba(196, 181, 253, 0.9)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(rx + 0.5, ry + 0.5, rw - 1, rh - 1);
      ctx.fillStyle = 'rgba(19, 20, 31, 0.85)';
      ctx.fillRect(rx + 2, ry + 2, 20, 14);
      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 10px Inter, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(String(idx), rx + 5, ry + 4);
    });
  }, [image, frames, tab]);

  // Playback loop for the selected animation clip
  const activeClip = clips[selectedClipIdx] || null;
  useEffect(() => {
    if (!open || tab !== 'anim' || !playing || !activeClip || activeClip.frames.length <= 1) return;
    const currentFrame = activeClip.frames[previewStep % activeClip.frames.length];
    const ms = Math.max(30, Math.round((currentFrame?.duration ?? 0.15) * 1000));
    const timer = setTimeout(() => {
      setPreviewStep((s) => (s + 1) % activeClip.frames.length);
    }, ms);
    return () => clearTimeout(timer);
  }, [open, tab, playing, activeClip, previewStep]);

  if (!open) return null;

  const handleApplyGrid = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const c = Math.max(1, Math.round(cols));
      const r = Math.max(1, Math.round(rows));
      const w = Math.max(1, Math.round(frameW));
      const h = Math.max(1, Math.round(frameH));
      await editorApi.updateAsset(projectId, 'spritesheets', sheetName, {
        texture: textureName,
        cols: c,
        rows: r,
        width: w,
        height: h,
      });
      await loadAll();
      await onSaved?.();
      setFeedback({ kind: 'ok', text: `Sliced spritesheet into ${c * r} frame(s).` });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleAppendFrame = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAppending(true);
    setFeedback(null);
    try {
      const res = await editorApi.appendSpriteFrame(projectId, sheetName, file);
      await loadAll();
      await onSaved?.();
      setFeedback({ kind: 'ok', text: `Appended frame #${res.frameIndex} (${res.w}x${res.h}).` });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setAppending(false);
    }
  };

  const handleAddClip = (e) => {
    e.preventDefault();
    const clean = newClipName.trim();
    if (!clean || clips.some((c) => c.name === clean)) return;
    const next = [...clips, { name: clean, frames: [{ frame: 0, duration: 0.15 }] }];
    setClips(next);
    setSelectedClipIdx(next.length - 1);
    setPreviewStep(0);
    setNewClipName('');
  };

  const updateActiveClip = (updater) => {
    setClips((prev) => prev.map((c, idx) => (idx === selectedClipIdx ? updater(c) : c)));
  };

  const handleSaveClips = async () => {
    setSaving(true);
    setFeedback(null);
    try {
      try {
        await editorApi.updateAsset(projectId, 'animations', animName, { clips });
      } catch (err) {
        if (err.status === 404) {
          await editorApi.createAsset(projectId, 'animations', { name: animName, clips });
        } else {
          throw err;
        }
      }
      await onSaved?.();
      setFeedback({ kind: 'ok', text: `Saved ${clips.length} animation clip(s) and reloaded server.` });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  };

  const previewFrameIdx = activeClip?.frames?.length
    ? activeClip.frames[previewStep % activeClip.frames.length]?.frame ?? 0
    : 0;

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div className="ed-modal ed-modal-lg" role="dialog" aria-modal="true" aria-label={`Sprite & Animation Editor: ${objectId}`} onClick={(e) => e.stopPropagation()}>
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            <Film size={16} className="ed-accent-icon" />
            <h2>Sprite &amp; Animation: {objectId}</h2>
          </div>
          <div className="ed-inline-field">
            <div className="ed-btn-segmented" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'sheet'}
                className={`ed-btn ed-btn-xs ${tab === 'sheet' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
                onClick={() => setTab('sheet')}
              >
                <Grid3x3 size={12} />
                <span>Spritesheet ({frames.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'anim'}
                className={`ed-btn ed-btn-xs ${tab === 'anim' ? 'ed-btn-active' : 'ed-btn-ghost'}`}
                onClick={() => setTab('anim')}
              >
                <Film size={12} />
                <span>Clips ({clips.length})</span>
              </button>
            </div>
            {onEditPixels && (
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-xs"
                onClick={() => onEditPixels(objectId)}
                title="Open this sprite in Pixel Sprite Studio to paint pixels or frames"
              >
                <Palette size={12} />
                <span>Edit Pixels</span>
              </button>
            )}
            <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close">
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="ed-modal-body">
          {loading ? (
            <div className="ed-empty-panel">Loading sprite assets...</div>
          ) : tab === 'sheet' ? (
            <>
              <div className="ed-sheet-stage">
                {image ? (
                  <canvas ref={sheetCanvasRef} className="ed-sheet-canvas" />
                ) : (
                  <div className="ed-empty-hint">No texture image found for &ldquo;{textureName}&rdquo;.</div>
                )}
              </div>

              <form className="ed-sheet-controls" onSubmit={handleApplyGrid}>
                <label className="ed-mini-field">
                  <span>Cols</span>
                  <input
                    type="number"
                    className="ed-input ed-mono"
                    min={1}
                    max={64}
                    value={cols}
                    onChange={(e) => {
                      const nextC = Math.max(1, parseInt(e.target.value, 10) || 1);
                      setCols(nextC);
                      if (image?.naturalWidth) setFrameW(Math.max(1, Math.floor(image.naturalWidth / nextC)));
                    }}
                  />
                </label>
                <label className="ed-mini-field">
                  <span>Rows</span>
                  <input
                    type="number"
                    className="ed-input ed-mono"
                    min={1}
                    max={64}
                    value={rows}
                    onChange={(e) => {
                      const nextR = Math.max(1, parseInt(e.target.value, 10) || 1);
                      setRows(nextR);
                      if (image?.naturalHeight) setFrameH(Math.max(1, Math.floor(image.naturalHeight / nextR)));
                    }}
                  />
                </label>
                <label className="ed-mini-field">
                  <span>Frame W</span>
                  <input type="number" className="ed-input ed-mono" min={1} value={frameW} onChange={(e) => setFrameW(parseInt(e.target.value, 10) || 1)} />
                </label>
                <label className="ed-mini-field">
                  <span>Frame H</span>
                  <input type="number" className="ed-input ed-mono" min={1} value={frameH} onChange={(e) => setFrameH(parseInt(e.target.value, 10) || 1)} />
                </label>
                <button type="submit" className="ed-btn ed-btn-primary ed-btn-sm" disabled={saving}>
                  <Grid3x3 size={13} />
                  <span>{saving ? 'Slicing...' : 'Slice Grid'}</span>
                </button>
                <input
                  ref={appendFileRef}
                  type="file"
                  accept=".png,.jpg,.jpeg,.webp,.gif,.tga,.bmp"
                  style={{ display: 'none' }}
                  onChange={handleAppendFrame}
                />
                <button
                  type="button"
                  className="ed-btn ed-btn-secondary ed-btn-sm"
                  disabled={appending}
                  onClick={() => appendFileRef.current?.click()}
                  title="Append another image file as the next frame in this spritesheet"
                >
                  <Upload size={13} />
                  <span>{appending ? 'Adding...' : '+ Append Frame'}</span>
                </button>
              </form>

              <div className="ed-frame-strip">
                {frames.map((f, idx) => (
                  <div key={idx} className="ed-frame-tile">
                    <FrameCanvas image={image} frame={f} size={48} />
                    <span className="ed-mono">#{idx}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="ed-anim-layout">
              {/* Clips list */}
              <div className="ed-anim-clips">
                <div className="ed-subhead" style={{ borderTop: 'none', paddingTop: 0 }}>Clips</div>
                <div className="ed-anim-clip-list">
                  {clips.map((c, idx) => (
                    <div
                      key={c.name}
                      className={`ed-anim-clip-row ${idx === selectedClipIdx ? 'is-active' : ''}`}
                      onClick={() => { setSelectedClipIdx(idx); setPreviewStep(0); }}
                    >
                      <span>{c.name}</span>
                      <span className="ed-folder-count ed-mono">{c.frames.length}f</span>
                      {clips.length > 1 && (
                        <button
                          type="button"
                          className="ed-row-action"
                          onClick={(e) => {
                            e.stopPropagation();
                            setClips((prev) => prev.filter((_, i) => i !== idx));
                            setSelectedClipIdx(0);
                          }}
                          aria-label={`Delete clip ${c.name}`}
                        >
                          <Trash2 size={11} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <form className="ed-inline-form" onSubmit={handleAddClip}>
                  <input
                    className="ed-input ed-input-sm"
                    placeholder="run, jump..."
                    value={newClipName}
                    onChange={(e) => setNewClipName(e.target.value)}
                    aria-label="New clip name"
                  />
                  <button type="submit" className="ed-btn ed-btn-secondary ed-btn-xs" title="Add clip">
                    <Plus size={12} />
                  </button>
                </form>
              </div>

              {/* Active Clip Preview & Timeline */}
              <div className="ed-anim-editor">
                {activeClip && (
                  <>
                    <div className="ed-anim-preview-row">
                      <div className="ed-anim-preview-box">
                        <FrameCanvas image={image} frame={frames[previewFrameIdx] || frames[0]} size={88} />
                      </div>
                      <div className="ed-anim-preview-meta">
                        <strong>{activeClip.name}</strong>
                        <span className="ed-help-text">
                          Step {(previewStep % Math.max(1, activeClip.frames.length)) + 1} / {activeClip.frames.length} (Frame #{previewFrameIdx})
                        </span>
                        <div className="ed-inline-field">
                          <button
                            type="button"
                            className="ed-btn ed-btn-secondary ed-btn-xs"
                            onClick={() => setPlaying((p) => !p)}
                          >
                            {playing ? <Pause size={12} /> : <Play size={12} />}
                            <span>{playing ? 'Pause' : 'Play'}</span>
                          </button>
                          <button
                            type="button"
                            className="ed-btn ed-btn-primary ed-btn-xs"
                            disabled={saving}
                            onClick={handleSaveClips}
                          >
                            <Save size={12} />
                            <span>{saving ? 'Saving...' : 'Save Clips'}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="ed-subhead">Clip Timeline (click frames below to append)</div>
                    <div className="ed-timeline-list">
                      {activeClip.frames.map((cf, i) => (
                        <div key={i} className={`ed-timeline-card ${i === (previewStep % activeClip.frames.length) ? 'is-playing' : ''}`}>
                          <FrameCanvas image={image} frame={frames[cf.frame] || frames[0]} size={44} />
                          <span className="ed-mono" style={{ fontSize: '10px' }}>Frame #{cf.frame}</span>
                          <input
                            type="number"
                            className="ed-input ed-mono"
                            style={{ height: '22px', width: '58px', fontSize: '11px', padding: '0 4px' }}
                            step={0.05}
                            min={0.02}
                            value={cf.duration ?? 0.15}
                            aria-label={`Duration for step ${i + 1}`}
                            onChange={(e) => {
                              const d = Math.max(0.02, parseFloat(e.target.value) || 0.1);
                              updateActiveClip((c) => ({
                                ...c,
                                frames: c.frames.map((item, idx) => (idx === i ? { ...item, duration: d } : item)),
                              }));
                            }}
                          />
                          <div className="ed-timeline-btns">
                            <button
                              type="button"
                              className="ed-hud-btn"
                              disabled={i === 0}
                              onClick={() => updateActiveClip((c) => {
                                const arr = [...c.frames];
                                [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
                                return { ...c, frames: arr };
                              })}
                              aria-label="Move frame left"
                            >
                              <ChevronLeft size={11} />
                            </button>
                            <button
                              type="button"
                              className="ed-hud-btn"
                              disabled={i === activeClip.frames.length - 1}
                              onClick={() => updateActiveClip((c) => {
                                const arr = [...c.frames];
                                [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
                                return { ...c, frames: arr };
                              })}
                              aria-label="Move frame right"
                            >
                              <ChevronRight size={11} />
                            </button>
                            <button
                              type="button"
                              className="ed-hud-btn"
                              disabled={activeClip.frames.length <= 1}
                              onClick={() => updateActiveClip((c) => ({
                                ...c,
                                frames: c.frames.filter((_, idx) => idx !== i),
                              }))}
                              aria-label="Remove frame"
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="ed-subhead">Add Frame from Spritesheet</div>
                    <div className="ed-frame-strip">
                      {frames.map((f, idx) => (
                        <button
                          key={idx}
                          type="button"
                          className="ed-frame-tile ed-frame-pick"
                          onClick={() => updateActiveClip((c) => ({
                            ...c,
                            frames: [...c.frames, { frame: idx, duration: 0.15 }],
                          }))}
                          title={`Append Frame #${idx} to '${activeClip.name}'`}
                        >
                          <FrameCanvas image={image} frame={f} size={42} />
                          <span className="ed-mono">+ #{idx}</span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}

          {feedback && (
            <div className={`ed-banner ${feedback.kind === 'error' ? 'is-error' : 'is-ok'}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
              {feedback.kind === 'error' ? <AlertCircle size={14} /> : <Check size={14} />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
