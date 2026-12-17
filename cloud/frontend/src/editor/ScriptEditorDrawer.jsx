import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { python } from '@codemirror/lang-python';
import { oneDark } from '@codemirror/theme-one-dark';
import { Code2, Save, X, Plus, BookOpen, Check, AlertCircle, Search, ChevronDown, ChevronRight } from 'lucide-react';
import { editorApi } from './editorApi';
import { SNIPPET_CATEGORIES } from './scriptSnippets';

export default function ScriptEditorDrawer({
  projectId,
  scripts,
  activeScript,
  onSelectScript,
  onClose,
  onCreateScript,
  onSaved,
}) {
  const [contentMap, setContentMap] = useState({});   // name -> string
  const [dirtyMap, setDirtyMap] = useState({});       // name -> bool
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null);         // { kind: 'ok'|'error', text }
  const [showSnippets, setShowSnippets] = useState(true);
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
      })
      .catch((err) => {
        if (alive) setStatus({ kind: 'error', text: err.message });
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [projectId, activeScript, contentMap]);

  const handleSave = useCallback(async () => {
    const name = activeRef.current;
    if (!projectId || !name) return;
    const text = viewRef.current ? viewRef.current.state.doc.toString() : (contentMap[name] || '');
    setSaving(true);
    setStatus(null);
    try {
      await editorApi.updateAsset(projectId, 'scripts', name, { content: text });
      setContentMap((prev) => ({ ...prev, [name]: text }));
      setDirtyMap((prev) => ({ ...prev, [name]: false }));
      setStatus({ kind: 'ok', text: `Saved ${name} and reloaded server` });
      onSaved?.(name);
      setTimeout(() => setStatus(null), 2500);
    } catch (err) {
      setStatus({ kind: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  }, [projectId, contentMap, onSaved]);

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
    ]);

    const state = EditorState.create({
      doc: loadedText,
      extensions: [
        basicSetup,
        python(),
        oneDark,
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

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Only re-init when switching scripts or when content first finishes loading
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeScript, loadedText === undefined]);

  const insertSnippet = (code) => {
    const view = viewRef.current;
    if (!view) return;
    const { from, to } = view.state.selection.main;
    view.dispatch({
      changes: { from, to, insert: code },
      selection: { anchor: from + code.length },
    });
    view.focus();
  };

  return (
    <div className="ed-script-overlay" role="dialog" aria-label="Python Script Editor">
      <div className="ed-script-shell">
        <div className="ed-script-header">
          <div className="ed-script-title">
            <Code2 size={16} className="ed-accent-icon" />
            <span>Python Script Editor</span>
            <span className="ed-script-hint">Runs on the server; save to hot-reload live</span>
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
            <button
              type="button"
              className={`ed-btn ed-btn-sm ${showSnippets ? 'ed-btn-active' : 'ed-btn-ghost'}`}
              onClick={() => setShowSnippets((v) => !v)}
            >
              <BookOpen size={14} />
              <span>Snippets</span>
            </button>
            <button
              type="button"
              className="ed-btn ed-btn-primary ed-btn-sm"
              disabled={!activeScript || saving}
              onClick={handleSave}
              title="Save script & reload server (Ctrl+S)"
            >
              <Save size={14} />
              <span>{saving ? 'Saving...' : dirtyMap[activeScript] ? 'Save *' : 'Save'}</span>
            </button>
            <button
              type="button"
              className="ed-btn ed-btn-ghost ed-btn-icon"
              onClick={onClose}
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
              <button
                type="button"
                className="ed-btn ed-btn-ghost ed-btn-icon"
                onClick={onCreateScript}
                title="Create new script"
                aria-label="Create new script"
              >
                <Plus size={14} />
              </button>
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
