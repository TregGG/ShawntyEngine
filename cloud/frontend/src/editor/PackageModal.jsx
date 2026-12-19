import { useState, useEffect, useRef, useMemo } from 'react';
import {
  X,
  Package,
  Download,
  Upload,
  Check,
  AlertCircle,
  Box,
  Code2,
  Image as ImageIcon,
  Layers,
  FileArchive,
  Volume2,
} from 'lucide-react';
import { editorApi } from './editorApi';

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${n} B`;
}

const GROUPS = [
  { key: 'scenes', label: 'Scenes', icon: Layers },
  { key: 'prefabs', label: 'Prefabs', icon: Box },
  { key: 'scripts', label: 'Python Scripts', icon: Code2 },
  { key: 'objects', label: 'Sprites & Animations', icon: ImageIcon },
  { key: 'audio', label: 'Audio Clips', icon: Volume2, hideWhenEmpty: true },
  { key: 'textures', label: 'Standalone Textures', icon: ImageIcon, hideWhenEmpty: true },
];

export function PackagePanel({
  active = true,
  initialTab = 'export',
  projectId,
  projectName,
  scenes = [],
  assets = {},
  onImported,
  onClose,
  embedded = false,
}) {
  const [tab, setTab] = useState(initialTab);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Export state
  const [pkgName, setPkgName] = useState('');
  const [includeDeps, setIncludeDeps] = useState(true);
  const [includeSettings, setIncludeSettings] = useState(true);
  const [sel, setSel] = useState({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });

  // Import state
  const [importFile, setImportFile] = useState(null);
  const [inspecting, setInspecting] = useState(false);
  const [preview, setPreview] = useState(null);
  const [impSel, setImpSel] = useState({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });
  const [overwrite, setOverwrite] = useState(true);
  const [importSettings, setImportSettings] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef(null);

  const exportLists = useMemo(() => {
    const objSet = new Set(Array.isArray(assets.objects) ? assets.objects : []);
    const rawTex = Array.isArray(assets.textures) ? assets.textures : [];
    const standaloneTextures = rawTex.filter((t) => !objSet.has(t));
    return {
      scenes: Array.isArray(scenes) ? scenes : [],
      prefabs: Array.isArray(assets.prefabs) ? assets.prefabs : [],
      scripts: Array.isArray(assets.scripts) ? assets.scripts : [],
      objects: Array.isArray(assets.objects) ? assets.objects : [],
      audio: Array.isArray(assets.audio) ? assets.audio : [],
      textures: standaloneTextures,
    };
  }, [scenes, assets]);

  useEffect(() => {
    if (!active) return;
    setTab(initialTab || 'export');
    setFeedback(null);
    setPkgName(`${(projectName || 'project').replace(/[^a-zA-Z0-9_-]/g, '_')}_pack`);
    setSel({
      scenes: [...exportLists.scenes],
      prefabs: [...exportLists.prefabs],
      scripts: [...exportLists.scripts],
      objects: [...exportLists.objects],
      audio: [...exportLists.audio],
      textures: [...exportLists.textures],
    });
    setIncludeDeps(true);
    setIncludeSettings(true);
    setImportFile(null);
    setPreview(null);
    setImpSel({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });
    setOverwrite(true);
    setImportSettings(false);
  }, [active, initialTab, projectName, exportLists]);

  const toggleItem = (setter, group, name) => {
    setter((prev) => {
      const cur = prev[group] || [];
      const has = cur.includes(name);
      return { ...prev, [group]: has ? cur.filter((x) => x !== name) : [...cur, name] };
    });
  };

  const setGroupAll = (setter, group, list, checked) => {
    setter((prev) => ({ ...prev, [group]: checked ? [...list] : [] }));
  };

  const exportCount = sel.scenes.length + sel.prefabs.length + sel.scripts.length + sel.objects.length + sel.audio.length + sel.textures.length;
  const totalAvailable = exportLists.scenes.length + exportLists.prefabs.length + exportLists.scripts.length + exportLists.objects.length + exportLists.audio.length + exportLists.textures.length;
  const isAllExportSelected = exportCount === totalAvailable && includeSettings && totalAvailable > 0;

  const handleExport = async () => {
    if (exportCount === 0 && !includeSettings) {
      setFeedback({ kind: 'error', text: 'Select at least one asset, scene, or project setting to export.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await editorApi.exportPackage(
        projectId,
        {
          name: pkgName.trim() || `${projectName || 'project'}_pack`,
          fullProject: isAllExportSelected,
          scenes: sel.scenes,
          prefabs: sel.prefabs,
          scripts: sel.scripts,
          objects: sel.objects,
          audio: sel.audio,
          textures: sel.textures,
          includeDependencies: includeDeps,
          includeSettings,
        },
        pkgName.trim() || 'package'
      );
      setFeedback({ kind: 'ok', text: `Downloaded ${pkgName.trim() || 'package'}.spack.` });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message || 'Export failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleFileChosen = async (file) => {
    if (!file) return;
    setImportFile(file);
    setPreview(null);
    setFeedback(null);
    setInspecting(true);
    try {
      const summary = await editorApi.inspectPackage(projectId, file);
      setPreview(summary);
      setImpSel({
        scenes: (summary.items?.scenes || []).map((i) => i.name),
        prefabs: (summary.items?.prefabs || []).map((i) => i.name),
        scripts: (summary.items?.scripts || []).map((i) => i.name),
        objects: (summary.items?.objects || []).map((i) => i.name),
        audio: (summary.items?.audio || []).map((i) => i.name),
        textures: (summary.items?.textures || []).map((i) => i.name),
      });
      setImportSettings(false);
    } catch (err) {
      setImportFile(null);
      setFeedback({ kind: 'error', text: err.message || 'Could not read .spack archive.' });
    } finally {
      setInspecting(false);
    }
  };

  const importCount = impSel.scenes.length + impSel.prefabs.length + impSel.scripts.length + impSel.objects.length + impSel.audio.length + impSel.textures.length;
  const totalInPackage = preview
    ? GROUPS.reduce((sum, g) => sum + (preview.items?.[g.key]?.length || 0), 0)
    : 0;
  const overwriteCount = preview
    ? GROUPS.reduce((sum, g) => {
        const chosen = new Set(impSel[g.key] || []);
        const items = preview.items?.[g.key] || [];
        return sum + items.filter((it) => chosen.has(it.name) && it.exists).length;
      }, 0)
    : 0;

  const handleImport = async () => {
    if (!importFile || !preview) return;
    if (importCount === 0 && !importSettings) {
      setFeedback({ kind: 'error', text: 'Select at least one item to import.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await editorApi.importPackage(projectId, importFile, {
        scenes: impSel.scenes,
        prefabs: impSel.prefabs,
        scripts: impSel.scripts,
        objects: impSel.objects,
        audio: impSel.audio,
        textures: impSel.textures,
        importSettings,
        overwrite,
      });
      const imp = res.imported || {};
      const totalImported =
        (imp.scenes?.length || 0) +
        (imp.prefabs?.length || 0) +
        (imp.scripts?.length || 0) +
        (imp.objects?.length || 0) +
        (imp.audio?.length || 0);
      await onImported?.(res);
      setFeedback({
        kind: 'ok',
        text: `Imported ${totalImported} item${totalImported === 1 ? '' : 's'}${imp.textures?.length ? ` and ${imp.textures.length} texture${imp.textures.length === 1 ? '' : 's'}` : ''}.`,
      });
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message || 'Import failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={embedded ? 'ed-pkg-embedded' : 'ed-pkg-standalone'}>
      <div className="ed-pkg-tabs" role="tablist" aria-label="Package mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'export'}
            className={`ed-pkg-tab ${tab === 'export' ? 'is-active' : ''}`}
            onClick={() => { setTab('export'); setFeedback(null); }}
          >
            <Download size={14} />
            <span>Export Package</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'import'}
            className={`ed-pkg-tab ${tab === 'import' ? 'is-active' : ''}`}
            onClick={() => { setTab('import'); setFeedback(null); }}
          >
            <Upload size={14} />
            <span>Import Package</span>
          </button>
        </div>

        <div className="ed-modal-body ed-pkg-body">
          {tab === 'export' ? (
            <>
              <div className="ed-pkg-top-row">
                <label className="ed-field ed-pkg-name-field">
                  <span className="ed-field-label">Package Name</span>
                  <input
                    className="ed-input"
                    value={pkgName}
                    onChange={(e) => setPkgName(e.target.value)}
                    placeholder="platformer_pack"
                    maxLength={64}
                  />
                </label>
                <div className="ed-pkg-bulk-btns">
                  <button
                    type="button"
                    className="ed-link-btn"
                    onClick={() => {
                      if (exportCount > 0 || includeSettings) {
                        setSel({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });
                        setIncludeSettings(false);
                      } else {
                        setSel({
                          scenes: [...exportLists.scenes],
                          prefabs: [...exportLists.prefabs],
                          scripts: [...exportLists.scripts],
                          objects: [...exportLists.objects],
                          audio: [...exportLists.audio],
                          textures: [...exportLists.textures],
                        });
                        setIncludeSettings(true);
                      }
                    }}
                  >
                    {exportCount > 0 || includeSettings ? 'Clear all' : `Select all (${totalAvailable})`}
                  </button>
                </div>
              </div>

              <div className="ed-pkg-options">
                <label className="ed-check-row">
                  <input type="checkbox" checked={includeDeps} onChange={(e) => setIncludeDeps(e.target.checked)} />
                  <span>Auto-include referenced dependencies (uncheck to export strictly selected files)</span>
                </label>
                <label className="ed-check-row">
                  <input type="checkbox" checked={includeSettings} onChange={(e) => setIncludeSettings(e.target.checked)} />
                  <span>Include project settings (keybinds, physics layers, default player)</span>
                </label>
              </div>

              <div className="ed-pkg-groups">
                {GROUPS.map(({ key, label, icon: Icon, hideWhenEmpty }) => {
                  const list = exportLists[key];
                  if (hideWhenEmpty && list.length === 0) return null;
                  const chosen = sel[key] || [];
                  const allOn = list.length > 0 && chosen.length === list.length;
                  return (
                    <div key={key} className="ed-pkg-group">
                      <div className="ed-pkg-group-head">
                        <div className="ed-pkg-group-title">
                          <Icon size={14} />
                          <span>{label}</span>
                          <span className="ed-pkg-count">{chosen.length}/{list.length}</span>
                        </div>
                        {list.length > 0 && (
                          <button
                            type="button"
                            className="ed-link-btn"
                            onClick={() => setGroupAll(setSel, key, list, !allOn)}
                          >
                            {allOn ? 'None' : 'All'}
                          </button>
                        )}
                      </div>
                      {list.length === 0 ? (
                        <div className="ed-pkg-empty">None in this project</div>
                      ) : (
                        <div className="ed-pkg-list">
                          {list.map((name) => {
                            const checked = chosen.includes(name);
                            return (
                              <label key={name} className={`ed-pkg-item ${checked ? 'is-checked' : ''}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleItem(setSel, key, name)}
                                />
                                <span className="ed-pkg-item-name">{key === 'scenes' ? `${name}.scene` : name}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".spack,.zip"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleFileChosen(f);
                }}
              />

              <div
                className={`ed-pkg-dropzone ${dragOver ? 'is-over' : ''} ${preview ? 'is-compact' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer?.files?.[0];
                  if (f) handleFileChosen(f);
                }}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click(); }}
              >
                <FileArchive size={preview ? 18 : 26} />
                <div className="ed-pkg-drop-copy">
                  <strong>
                    {inspecting
                      ? 'Reading package contents...'
                      : preview
                        ? `${preview.packageName} (${formatBytes(preview.totalBytes)})`
                        : 'Drop a .spack package here or click to browse'}
                  </strong>
                  <span>
                    {preview
                      ? `${preview.totalFiles} files${preview.sourceProject ? ` from ${preview.sourceProject}` : ''} · Click to choose another file`
                      : 'Supports shared ShawntyEngine asset packs and full project .spack backups (up to 25 MB)'}
                  </span>
                </div>
              </div>

              {preview && (
                <>
                  <div className="ed-pkg-options">
                    <div className="ed-pkg-options-head">
                      <label className="ed-check-row">
                        <input type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} />
                        <span>Overwrite existing assets with the same name</span>
                      </label>
                      <button
                        type="button"
                        className="ed-link-btn"
                        onClick={() => {
                          if (importCount > 0 || importSettings) {
                            setImpSel({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });
                            setImportSettings(false);
                          } else {
                            setImpSel({
                              scenes: (preview.items?.scenes || []).map((i) => i.name),
                              prefabs: (preview.items?.prefabs || []).map((i) => i.name),
                              scripts: (preview.items?.scripts || []).map((i) => i.name),
                              objects: (preview.items?.objects || []).map((i) => i.name),
                              audio: (preview.items?.audio || []).map((i) => i.name),
                              textures: (preview.items?.textures || []).map((i) => i.name),
                            });
                          }
                        }}
                      >
                        {importCount > 0 || importSettings ? 'Clear all' : `Select all (${totalInPackage})`}
                      </button>
                    </div>
                    {preview.hasSettings && (
                      <label className="ed-check-row">
                        <input
                          type="checkbox"
                          checked={importSettings}
                          onChange={(e) => setImportSettings(e.target.checked)}
                        />
                        <span>Import project settings (keybinds, physics layers, default player prefab)</span>
                      </label>
                    )}
                  </div>

                  <div className="ed-pkg-groups">
                    {GROUPS.map(({ key, label, icon: Icon }) => {
                      const items = preview.items?.[key] || [];
                      if (items.length === 0) return null;
                      const names = items.map((i) => i.name);
                      const chosen = impSel[key] || [];
                      const allOn = chosen.length === items.length;
                      return (
                        <div key={key} className="ed-pkg-group">
                          <div className="ed-pkg-group-head">
                            <div className="ed-pkg-group-title">
                              <Icon size={14} />
                              <span>{label}</span>
                              <span className="ed-pkg-count">{chosen.length}/{items.length}</span>
                            </div>
                            <button
                              type="button"
                              className="ed-link-btn"
                              onClick={() => setGroupAll(setImpSel, key, names, !allOn)}
                            >
                              {allOn ? 'None' : 'All'}
                            </button>
                          </div>
                          <div className="ed-pkg-list">
                            {items.map((it) => {
                              const checked = chosen.includes(it.name);
                              return (
                                <label key={it.name} className={`ed-pkg-item ${checked ? 'is-checked' : ''}`}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleItem(setImpSel, key, it.name)}
                                  />
                                  <span className="ed-pkg-item-name">
                                    {key === 'scenes' ? `${it.name}.scene` : it.name}
                                  </span>
                                  <span className="ed-pkg-item-meta">{formatBytes(it.bytes)}</span>
                                  <span className={`ed-pkg-badge ${it.exists ? (overwrite ? 'is-warn' : 'is-skip') : 'is-new'}`}>
                                    {it.exists ? (overwrite ? 'Overwrite' : 'Skip') : 'New'}
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}

          {feedback && (
            <div className={`ed-banner ${feedback.kind === 'error' ? 'is-error' : 'is-ok'}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
              {feedback.kind === 'error' ? <AlertCircle size={14} /> : <Check size={14} />}
              <span>{feedback.text}</span>
            </div>
          )}
        </div>

        <div className={embedded ? 'ed-pkg-embedded-footer' : 'ed-modal-footer'}>
          {!embedded && onClose && (
            <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onClose} disabled={busy}>
              Close
            </button>
          )}
          {tab === 'export' ? (
            <button
              type="button"
              className="ed-btn ed-btn-primary ed-btn-sm"
              disabled={busy || (exportCount === 0 && !includeSettings)}
              onClick={handleExport}
            >
              <Download size={14} />
              <span>
                {busy
                  ? 'Building .spack...'
                  : isAllExportSelected
                    ? 'Export Full Project (.spack)'
                    : `Export ${exportCount} Item${exportCount === 1 ? '' : 's'} (.spack)`}
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="ed-btn ed-btn-primary ed-btn-sm"
              disabled={busy || inspecting || !preview || (importCount === 0 && !importSettings)}
              onClick={handleImport}
            >
              <Upload size={14} />
              <span>
                {busy
                  ? 'Importing...'
                  : overwrite && overwriteCount > 0
                    ? `Import ${importCount} Item${importCount === 1 ? '' : 's'} (${overwriteCount} Overwrite${overwriteCount === 1 ? '' : 's'})`
                    : `Import ${importCount} Item${importCount === 1 ? '' : 's'}`}
              </span>
            </button>
          )}
        </div>
    </div>
  );
}

export default function PackageModal({ open, onClose, ...rest }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="ed-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="ed-modal ed-modal-lg ed-pkg-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ed-pkg-title"
      >
        <div className="ed-modal-head">
          <div className="ed-modal-title-row">
            <Package size={17} />
            <h2 id="ed-pkg-title">Packages (.spack)</h2>
          </div>
          <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close packages dialog">
            <X size={16} />
          </button>
        </div>
        <PackagePanel active={open} onClose={onClose} {...rest} />
      </div>
    </div>
  );
}
