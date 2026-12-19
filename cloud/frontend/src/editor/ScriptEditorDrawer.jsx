import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { keymap, hoverTooltip } from '@codemirror/view';
import { python } from '@codemirror/lang-python';
import { autocompletion } from '@codemirror/autocomplete';
import { oneDark } from '@codemirror/theme-one-dark';
import { Code2, Save, X, Plus, BookOpen, Check, AlertCircle, Search, ChevronDown, ChevronRight, PanelRight, Maximize2, HelpCircle } from 'lucide-react';
import { editorApi } from './editorApi';
import { SNIPPET_CATEGORIES } from './scriptSnippets';
import { createShawntyCompletionSource } from './shawntyCompletions';
import { lookupSymbolDoc } from './docsData';

function extractSymbolAtPos(doc, pos) {
  const line = doc.lineAt(pos);
  const col = pos - line.from;
  const text = line.text;
  let start = col;
  let end = col;
  while (start > 0 && /[A-Za-z0-9_]/.test(text[start - 1])) start--;
  while (end < text.length && /[A-Za-z0-9_]/.test(text[end])) end++;
  const word = text.slice(start, end);
  if (!word) return null;
  let objPrefix = '';
  if (start >= 2 && text[start - 1] === '.') {
    let pStart = start - 1;
    while (pStart > 0 && /[A-Za-z0-9_]/.test(text[pStart - 1])) pStart--;
    objPrefix = text.slice(pStart, start - 1);
  }
  return { word, objPrefix, from: line.from + start, to: line.from + end };
}

export default function ScriptEditorDrawer({
  projectId,
  scripts,
  assets,
  scenes,
  activeScript,
  jumpTo,
  onSelectScript,
  onClose,
  onRequestConfirm,
  onCreateScript,
  onSaved,
  onOpenDocs,
  insertCodeRef,
  readOnly = false,
  collabPeers = [],
  selfSocketId = null,
  remoteScriptNotice = null,
}) {
  const [contentMap, setContentMap] = useState({});   // name -> string
  const [hashMap, setHashMap] = useState({});         // name -> contentHash
  const [dirtyMap, setDirtyMap] = useState({});       // name -> bool
  const [conflict, setConflict] = useState(null);     // { name, currentContent, currentHash, message }
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);         // { kind: 'ok'|'error', text }
  const [showSnippets, setShowSnippets] = useState(true);
  const [dockedSplit, setDockedSplit] = useState(false);
  const [snippetQuery, setSnippetQuery] = useState('');
  const [collapsedCats, setCollapsedCats] = useState({});

  const filteredCategories = useMemo(() => {
    const q = snippetQuery.trim().toLowerCase();
    if (!q) return SNIPPET_CATEGORIES;
    return SNIPPET_CATEGORIES
      .map((cat) => ({
        ...cat,
        snippets: cat.snippets.filter((s) =>
          cat.label.toLowerCase().includes(q)
          || s.label.toLowerCase().includes(q)
          || s.desc.toLowerCase().includes(q)
          || (s.tags || '').toLowerCase().includes(q)
          || s.code.toLowerCase().includes(q)
        ),
      }))
      .filter((cat) => cat.snippets.length > 0);
  }, [snippetQuery]);

  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const activeRef = useRef(activeScript);
  activeRef.current = activeScript;
  const contentRef = useRef(contentMap);
  contentRef.current = contentMap;
  const hashRef = useRef(hashMap);
  hashRef.current = hashMap;
  const dirtyRef = useRef(dirtyMap);
  dirtyRef.current = dirtyMap;
  const openDocsRef = useRef(onOpenDocs);
  openDocsRef.current = onOpenDocs;
  const reloadVersionRef = useRef(0);
  const [reloadTick, setReloadTick] = useState(0);

  const coEditors = useMemo(() => {
    if (!activeScript || !collabPeers) return [];
    return collabPeers.filter(
      (p) => p.socketId !== selfSocketId && p.activeScript === activeScript
    );
  }, [collabPeers, selfSocketId, activeScript]);

  const insertSnippet = useCallback((code) => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: code },
      selection: { anchor: from + code.length },
    });
    view.focus();
  }, []);

  useEffect(() => {
    if (!insertCodeRef) return;
    insertCodeRef.current = insertSnippet;
    return () => {
      if (insertCodeRef.current === insertSnippet) insertCodeRef.current = null;
    };
  }, [insertCodeRef, insertSnippet]);

  const dirtyScripts = useMemo(
    () => Object.entries(dirtyMap).filter(([, isDirty]) => isDirty).map(([k]) => k),
    [dirtyMap]
  );

  // Ensure an active script is selected if scripts exist
  useEffect(() => {
    if (!activeScript && scripts.length > 0) {
      onSelectScript(scripts[0]);
    }
  }, [activeScript, scripts, onSelectScript]);

  // Load script content when switching tabs
  useEffect(() => {
    if (!projectId || !activeScript) return;
    if (contentMap[activeScript] !== undefined) return;
    let alive = true;
    setLoading(true);
    editorApi.getAsset(projectId, 'scripts', activeScript)
      .then((data) => {
        if (!alive) return;
        setContentMap((prev) => ({ ...prev, [activeScript]: data.content || '' }));
        if (data.contentHash) {
          setHashMap((prev) => ({ ...prev, [activeScript]: data.contentHash }));
        }
      })
      .catch((err) => {
        if (alive) setStatus({ kind: 'error', text: err.message });
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [projectId, activeScript, contentMap]);

  // Handle live script update broadcast from another collaborator
  useEffect(() => {
    if (!remoteScriptNotice || !projectId || !remoteScriptNotice.name) return;
    const { name, byName } = remoteScriptNotice;
    if (contentRef.current[name] === undefined) return; // Not loaded yet; will fetch fresh when opened
    if (!dirtyRef.current[name]) {
      editorApi.getAsset(projectId, 'scripts', name)
        .then((data) => {
          setContentMap((prev) => ({ ...prev, [name]: data.content || '' }));
          if (data.contentHash) setHashMap((prev) => ({ ...prev, [name]: data.contentHash }));
          if (name === activeRef.current) {
            reloadVersionRef.current += 1;
            setReloadTick((t) => t + 1);
            setStatus({ kind: 'ok', text: `${byName || 'Collaborator'} updated ${name}` });
            setTimeout(() => setStatus(null), 2500);
          }
        })
        .catch(() => {});
    } else if (name === activeRef.current) {
      setStatus({
        kind: 'error',
        text: `${byName || 'Collaborator'} saved ${name} while you have unsaved edits`,
      });
    }
  }, [remoteScriptNotice, projectId]);

  const jumpToLine = useCallback((lineNumber) => {
    const view = viewRef.current;
    if (!view || !lineNumber) return;
    const clamped = Math.max(1, Math.min(view.state.doc.lines, lineNumber));
    const line = view.state.doc.line(clamped);
    view.dispatch({
      selection: { anchor: line.from, head: line.to },
      effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
    });
    view.focus();
  }, []);

  const saveOneScript = useCallback(async (name, text, { force = false } = {}) => {
    if (readOnly) return false;
    // Pure AST pre-save Python syntax check (catches syntax typos before touching the live server!)
    try {
      const check = await editorApi.checkScript(projectId, text);
      if (check && check.ok === false) {
        setStatus({ kind: 'error', text: `${name} line ${check.line}: ${check.message}` });
        if (name === activeRef.current) jumpToLine(check.line);
        return false;
      }
    } catch {
      // If check endpoint fails, fall through to normal save
    }
    try {
      const payload = { content: text };
      if (force) payload.force = true;
      else if (hashRef.current[name]) payload.baseHash = hashRef.current[name];
      const res = await editorApi.updateAsset(projectId, 'scripts', name, payload);
      setContentMap((prev) => ({ ...prev, [name]: text }));
      if (res?.contentHash) {
        setHashMap((prev) => ({ ...prev, [name]: res.contentHash }));
      }
      setDirtyMap((prev) => ({ ...prev, [name]: false }));
      setConflict((prev) => (prev?.name === name ? null : prev));
      return true;
    } catch (err) {
      if (err.status === 409 && err.data?.conflict) {
        setConflict({
          name,
          currentContent: err.data.currentContent || '',
          currentHash: err.data.currentHash || '',
          message: err.message,
        });
        setStatus({ kind: 'error', text: `${name} changed on server — choose Reload or Overwrite` });
        return false;
      }
      throw err;
    }
  }, [projectId, jumpToLine, readOnly]);

  const handleSave = useCallback(async ({ force = false } = {}) => {
    const name = activeRef.current;
    if (!projectId || !name || readOnly) return false;
    const text = viewRef.current ? viewRef.current.state.doc.toString() : (contentRef.current[name] || '');
    setSaving(true);
    setStatus(null);
    try {
      const ok = await saveOneScript(name, text, { force });
      if (ok) {
        setStatus({ kind: 'ok', text: `Saved ${name} and reloaded server` });
        onSaved?.(name);
        setTimeout(() => setStatus(null), 2500);
      }
      return ok;
    } catch (err) {
      setStatus({ kind: 'error', text: err.message });
      return false;
    } finally {
      setSaving(false);
    }
  }, [projectId, saveOneScript, onSaved, readOnly]);

  const handleReloadConflict = useCallback(() => {
    if (!conflict) return;
    const { name, currentContent, currentHash } = conflict;
    setContentMap((prev) => ({ ...prev, [name]: currentContent }));
    if (currentHash) setHashMap((prev) => ({ ...prev, [name]: currentHash }));
    setDirtyMap((prev) => ({ ...prev, [name]: false }));
    setConflict(null);
    reloadVersionRef.current += 1;
    setReloadTick((t) => t + 1);
    setStatus({ kind: 'ok', text: `Reloaded latest ${name}` });
    setTimeout(() => setStatus(null), 2200);
  }, [conflict]);

  const handleSaveAll = useCallback(async () => {
    if (!projectId || dirtyScripts.length === 0) return true;
    setSaving(true);
    setStatus(null);
    try {
      for (const name of dirtyScripts) {
        const text = name === activeRef.current && viewRef.current
          ? viewRef.current.state.doc.toString()
          : (contentRef.current[name] || '');
        const ok = await saveOneScript(name, text);
        if (!ok) return false;
      }
      setStatus({ kind: 'ok', text: `Saved ${dirtyScripts.length} scripts and reloaded server` });
      onSaved?.();
      setTimeout(() => setStatus(null), 2500);
      return true;
    } catch (err) {
      setStatus({ kind: 'error', text: err.message });
      return false;
    } finally {
      setSaving(false);
    }
  }, [projectId, dirtyScripts, saveOneScript, onSaved]);

  const handleCloseAttempt = useCallback(() => {
    if (dirtyScripts.length === 0 || !onRequestConfirm) {
      onClose();
      return;
    }
    onRequestConfirm({
      title: 'Unsaved Script Changes',
      message: `You have unsaved changes in ${dirtyScripts.join(', ')}. Save before closing the script editor?`,
      confirmLabel: 'Save All & Close',
      secondaryLabel: 'Discard & Close',
      secondaryDanger: true,
      cancelLabel: 'Keep Editing',
      onConfirm: async () => {
        const ok = await handleSaveAll();
        if (ok) onClose();
      },
      onSecondary: () => onClose(),
    });
  }, [dirtyScripts, onRequestConfirm, onClose, handleSaveAll]);

  const completionSource = useMemo(
    () => createShawntyCompletionSource({
      prefabs: assets?.prefabs || [],
      scenes: scenes || [],
      sprites: assets?.objects || [],
    }),
    [assets?.prefabs, assets?.objects, scenes]
  );

  // Mount / rebuild CodeMirror when activeScript or its initial content loads
  const loadedText = activeScript ? contentMap[activeScript] : undefined;
  useEffect(() => {
    if (!hostRef.current || !activeScript || loadedText === undefined) return;

    const saveKeymap = keymap.of([
      {
        key: 'Mod-s',
        run: () => {
          handleSave();
          return true;
        },
      },
      {
        key: 'Mod-Shift-s',
        run: () => {
          handleSaveAll();
          return true;
        },
      },
      {
        key: 'F1',
        run: (view) => {
          const sym = extractSymbolAtPos(view.state.doc, view.state.selection.main.head);
          const hit = sym ? lookupSymbolDoc(sym.word, sym.objPrefix) : null;
          openDocsRef.current?.(hit?.entryId || null, hit?.member || null);
          return true;
        },
      },
    ]);

    const docsHover = hoverTooltip((view, pos) => {
      const sym = extractSymbolAtPos(view.state.doc, pos);
      if (!sym) return null;
      const hit = lookupSymbolDoc(sym.word, sym.objPrefix);
      if (!hit) return null;
      return {
        pos: sym.from,
        end: sym.to,
        above: true,
        create() {
          const dom = document.createElement('div');
          dom.className = 'cm-shawnty-hover';
          const sigEl = document.createElement('div');
          sigEl.className = 'cm-shawnty-hover-sig';
          sigEl.textContent = hit.sig || hit.title;
          const descEl = document.createElement('div');
          descEl.className = 'cm-shawnty-hover-desc';
          descEl.textContent = hit.desc;
          const hintEl = document.createElement('div');
          hintEl.className = 'cm-shawnty-hover-hint';
          hintEl.textContent = 'Press F1 or Ctrl+Click for full docs';
          dom.append(sigEl, descEl, hintEl);
          return { dom };
        },
      };
    });

    const ctrlClickDocs = EditorView.domEventHandlers({
      mousedown(e, view) {
        if (!(e.ctrlKey || e.metaKey) || e.button !== 0) return false;
        const pos = view.posAtCoords({ x: e.clientX, y: e.clientY });
        if (pos == null) return false;
        const sym = extractSymbolAtPos(view.state.doc, pos);
        const hit = sym ? lookupSymbolDoc(sym.word, sym.objPrefix) : null;
        if (!hit) return false;
        e.preventDefault();
        openDocsRef.current?.(hit.entryId, hit.member);
        return true;
      },
    });

    const state = EditorState.create({
      doc: loadedText,
      extensions: [
        basicSetup,
        python(),
        autocompletion({ override: [completionSource] }),
        docsHover,
        ctrlClickDocs,
        oneDark,
        EditorState.readOnly.of(readOnly),
        saveKeymap,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const val = update.state.doc.toString();
            setContentMap((prev) => ({ ...prev, [activeScript]: val }));
            setDirtyMap((prev) => ({ ...prev, [activeScript]: true }));
          }
        }),
        EditorView.theme({
          '&': { height: '100%', fontSize: '13px', backgroundColor: '#0e101a' },
          '.cm-scroller': { fontFamily: 'var(--font-mono)', overflow: 'auto' },
          '.cm-gutters': { backgroundColor: '#121422', borderRight: '1px solid #23263a' },
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    if (jumpTo && jumpTo.name === activeScript && jumpTo.line) {
      requestAnimationFrame(() => jumpToLine(jumpTo.line));
    }

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Only re-init when switching scripts, content finishes loading, readOnly toggles, or remote reload happens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScript, loadedText === undefined, completionSource, readOnly, reloadTick]);

  // Jump to line when clicking a Console traceback for an already-open script
  useEffect(() => {
    if (jumpTo && jumpTo.name === activeScript && jumpTo.line && viewRef.current) {
      jumpToLine(jumpTo.line);
    }
  }, [jumpTo, activeScript, jumpToLine]);

  return (
    <div className={`ed-script-overlay ${dockedSplit ? 'is-docked' : ''}`} role="dialog" aria-label="Python Script Editor">
      <div className={`ed-script-shell ${dockedSplit ? 'is-docked' : ''}`}>
        <div className="ed-script-header">
          <div className="ed-script-title">
            <Code2 size={16} className="ed-accent-icon" />
            <span>Python Script Editor</span>
            {readOnly && <span className="ed-readonly-pill">View Only</span>}
            {coEditors.length > 0 && (
              <span
                className="ed-script-coeditor-pill"
                style={{ '--peer-color': coEditors[0].color || '#FF5757' }}
                title={coEditors.map((p) => `${p.name || p.email} (${p.role})`).join(', ')}
              >
                <span className="ed-script-coeditor-dot" />
                <span>
                  {coEditors.length === 1
                    ? `${coEditors[0].name || 'Collaborator'} is here`
                    : `${coEditors.length} collaborators here`}
                </span>
              </span>
            )}
            {!dockedSplit && coEditors.length === 0 && (
              <span className="ed-script-hint">Hover symbols for docs · F1 or Ctrl+Click to open reference</span>
            )}
          </div>

          <div className="ed-script-header-actions">
            {status && (
              <span
                className={`ed-status-pill ${status.kind === 'error' ? 'is-error' : 'is-ok'}`}
                role={status.kind === 'error' ? 'alert' : 'status'}
              >
                {status.kind === 'error' ? <AlertCircle size={13} /> : <Check size={13} />}
                <span>{status.text}</span>
              </span>
            )}
            {onOpenDocs && (
              <button
                type="button"
                className="ed-btn ed-btn-ghost ed-btn-sm"
                onClick={() => onOpenDocs('api-shawnty', null)}
                title="Open Live Help Reference (F1)"
              >
                <HelpCircle size={14} />
                <span>Docs</span>
              </button>
            )}
            <button
              type="button"
              className={`ed-btn ed-btn-sm ${dockedSplit ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => {
                setDockedSplit((v) => {
                  const next = !v;
                  if (next) setShowSnippets(false);
                  return next;
                });
              }}
              title={dockedSplit ? 'Switch to full overlay' : 'Dock to right side (keep Viewport & Console visible)'}
            >
              {dockedSplit ? <Maximize2 size={13} /> : <PanelRight size={14} />}
              <span>{dockedSplit ? 'Expand' : 'Split'}</span>
            </button>
            <button
              type="button"
              className={`ed-btn ed-btn-sm ${showSnippets ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => setShowSnippets((v) => !v)}
            >
              <BookOpen size={14} />
              <span>Snippets</span>
            </button>
            {!readOnly && dirtyScripts.length > 1 && (
              <button
                type="button"
                className="ed-btn ed-btn-secondary ed-btn-sm"
                disabled={saving}
                onClick={handleSaveAll}
                title="Save all modified scripts (Ctrl+Shift+S)"
              >
                <Save size={14} />
                <span>Save All ({dirtyScripts.length})</span>
              </button>
            )}
            {!readOnly && (
              <button
                type="button"
                className="ed-btn ed-btn-primary ed-btn-sm"
                disabled={!activeScript || saving}
                onClick={() => handleSave()}
                title="Check syntax, save & reload server (Ctrl+S)"
              >
                <Save size={14} />
                <span>{saving ? 'Saving...' : dirtyMap[activeScript] ? 'Save *' : 'Save'}</span>
              </button>
            )}
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon"
              onClick={handleCloseAttempt}
              aria-label="Close script editor"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="ed-script-body">
          {/* File Sidebar */}
          <div className="ed-script-files">
            <div className="ed-script-files-head">
              <span>scripts/</span>
              {!readOnly && (
                <button
                  type="button"
                  className="ed-btn ed-btn-ghost ed-btn-icon"
                  onClick={onCreateScript}
                  title="Create new script"
                  aria-label="Create new script"
                >
                  <Plus size={14} />
                </button>
              )}
            </div>
            <div className="ed-script-file-list">
              {scripts.length === 0 ? (
                <div className="ed-empty-hint">No scripts yet.</div>
              ) : (
                scripts.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={`ed-script-file ${activeScript === name ? 'is-active' : ''}`}
                    onClick={() => onSelectScript(name)}
                  >
                    <Code2 size={13} />
                    <span>{name}</span>
                    {dirtyMap[name] && <span className="ed-dirty-dot" title="Unsaved changes" />}
                  </button>
                ))
              )}
            </div>
          </div>

          {/* CodeMirror canvas */}
          <div className="ed-script-editor-area">
            {conflict && conflict.name === activeScript && (
              <div className="ed-script-conflict" role="alert">
                <AlertCircle size={15} />
                <span>
                  <strong>{conflict.name}</strong> was saved by a collaborator since you opened it.
                </span>
                <div className="ed-script-conflict-actions">
                  <button
                    type="button"
                    className="ed-btn ed-btn-secondary ed-btn-xs"
                    onClick={handleReloadConflict}
                  >
                    Reload Their Version
                  </button>
                  <button
                    type="button"
                    className="ed-btn ed-btn-danger ed-btn-xs"
                    disabled={saving}
                    onClick={() => handleSave({ force: true })}
                  >
                    Overwrite Anyway
                  </button>
                </div>
              </div>
            )}
            {!activeScript ? (
              <div className="ed-empty-panel">
                <p>Select a script on the left or create a new one.</p>
                <button type="button" className="ed-btn ed-btn-primary ed-btn-sm" onClick={onCreateScript}>
                  <Plus size={14} />
                  <span>New Python Script</span>
                </button>
              </div>
            ) : loading ? (
              <div className="ed-empty-panel">Loading {activeScript}...</div>
            ) : (
              <div ref={hostRef} className="ed-cm-host" />
            )}
          </div>

          {/* Organized & Searchable Snippets Sidebar */}
          {showSnippets && (
            <aside className="ed-script-snippets" aria-label="Shawnty API Snippets">
              <div className="ed-script-files-head">
                <span>Quick Snippets</span>
                <span className="ed-folder-count ed-mono">
                  {filteredCategories.reduce((sum, c) => sum + c.snippets.length, 0)}
                </span>
              </div>
              <div className="ed-snippet-search">
                <Search size={12} className="ed-search-icon" />
                <input
                  type="search"
                  className="ed-search-input"
                  placeholder="Search colliders, anim, car..."
                  value={snippetQuery}
                  onChange={(e) => setSnippetQuery(e.target.value)}
                  aria-label="Search snippets"
                />
              </div>
              <div className="ed-snippet-list">
                {filteredCategories.length === 0 ? (
                  <div className="ed-empty-hint">No snippets match &ldquo;{snippetQuery.trim()}&rdquo;.</div>
                ) : (
                  filteredCategories.map((cat) => {
                    const isOpen = snippetQuery.trim() ? true : !collapsedCats[cat.id];
                    return (
                      <div key={cat.id} className="ed-snippet-group">
                        <button
                          type="button"
                          className="ed-snippet-cat"
                          aria-expanded={isOpen}
                          onClick={() => setCollapsedCats((prev) => ({ ...prev, [cat.id]: !prev[cat.id] }))}
                        >
                          {isOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          <span>{cat.label}</span>
                          <span className="ed-folder-count ed-mono">{cat.snippets.length}</span>
                        </button>
                        {isOpen && (
                          <div className="ed-snippet-items">
                            {cat.snippets.map((s) => (
                              <button
                                key={s.label}
                                type="button"
                                className="ed-snippet-card"
                                onClick={() => insertSnippet(s.code)}
                                title="Click to insert at cursor"
                              >
                                <span className="ed-snippet-title">{s.label}</span>
                                <span className="ed-snippet-desc">{s.desc}</span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
}
