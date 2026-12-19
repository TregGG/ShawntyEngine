import { useState, useEffect, useMemo, useRef } from 'react';
import {
  BookOpen,
  Search,
  X,
  ArrowLeft,
  ArrowRight,
  Home,
  Copy,
  Check,
  Code2,
  ExternalLink,
  Box,
  Lightbulb,
  CornerDownRight,
} from 'lucide-react';
import { DOC_CATEGORIES, DOCS_BY_ID, searchDocs } from './docsData';

const KIND_BADGE = {
  component: 'Component',
  class: 'API',
  guide: 'Recipe',
  method: 'Method',
  property: 'Property',
};

export function DocsArticle({
  entry,
  highlightMember,
  onNavigate,
  onInsertCode,
}) {
  const [copiedIdx, setCopiedIdx] = useState(null);
  const articleRef = useRef(null);

  useEffect(() => {
    if (!highlightMember || !articleRef.current) return;
    const target = articleRef.current.querySelector(`[data-doc-member="${CSS.escape(highlightMember)}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [entry?.id, highlightMember]);

  if (!entry) return null;

  const copyCode = (code, idx) => {
    navigator.clipboard?.writeText(code);
    setCopiedIdx(idx);
    setTimeout(() => setCopiedIdx(null), 1600);
  };

  return (
    <article className="ed-doc-article" ref={articleRef}>
      <div className="ed-doc-hero">
        <span className={`ed-doc-badge is-${entry.category}`}>
          {KIND_BADGE[entry.category] || entry.category}
        </span>
        <h3 className="ed-doc-title">{entry.title}</h3>
        <p className="ed-doc-subtitle">{entry.subtitle}</p>
        <p className="ed-doc-summary">{entry.summary}</p>
      </div>

      {entry.seeAlso?.length > 0 && (
        <div className="ed-doc-seealso">
          <span className="ed-doc-seealso-label">See also</span>
          {entry.seeAlso.map((id) => {
            const target = DOCS_BY_ID[id];
            if (!target) return null;
            return (
              <button
                key={id}
                type="button"
                className="ed-doc-link-chip"
                onClick={() => onNavigate(id, null)}
              >
                {target.title}
              </button>
            );
          })}
        </div>
      )}

      {entry.properties?.length > 0 && (
        <section className="ed-doc-section">
          <h4>Properties</h4>
          <div className="ed-doc-list">
            {entry.properties.map((p) => {
              const isHi = highlightMember && (p.name === highlightMember || p.py === highlightMember);
              const copyKey = `prop_${p.name}`;
              return (
                <div
                  key={p.name}
                  data-doc-member={p.name}
                  className={`ed-doc-member ${isHi ? 'is-highlight' : ''}`}
                >
                  <div className="ed-doc-member-head">
                    <code className="ed-doc-member-name">{p.name}</code>
                    <span className="ed-doc-member-type">{p.type}</span>
                  </div>
                  {p.py && (
                    <div className="ed-doc-member-py">
                      Python: <code>{p.py}</code>
                    </div>
                  )}
                  <p className="ed-doc-member-desc">{p.desc}</p>

                  {p.parts?.length > 0 && (
                    <div className="ed-doc-parts">
                      <span className="ed-doc-parts-label">Components</span>
                      <div className="ed-doc-parts-grid">
                        {p.parts.map((part) => (
                          <div key={part.name} className="ed-doc-part">
                            <code>{part.name}</code>
                            <span>{part.desc}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {p.note && (
                    <div className="ed-doc-note">
                      <strong>Note:</strong> {p.note}
                    </div>
                  )}

                  {p.example && (
                    <div className="ed-doc-mini-example">
                      <div className="ed-doc-mini-head">
                        <span>How to read &amp; modify</span>
                        <div className="ed-doc-example-actions">
                          {onInsertCode && (
                            <button
                              type="button"
                              className="ed-btn ed-btn-primary ed-btn-xs"
                              onClick={() => onInsertCode(p.example)}
                              title="Insert snippet into Script Editor"
                            >
                              <CornerDownRight size={11} />
                              <span>Insert</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="ed-btn ed-btn-secondary ed-btn-xs"
                            onClick={() => copyCode(p.example, copyKey)}
                          >
                            {copiedIdx === copyKey ? <Check size={11} className="ed-text-success" /> : <Copy size={11} />}
                            <span>{copiedIdx === copyKey ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                      <pre className="ed-doc-pre"><code>{p.example}</code></pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {entry.methods?.length > 0 && (
        <section className="ed-doc-section">
          <h4>Methods</h4>
          <div className="ed-doc-list">
            {entry.methods.map((m) => {
              const isHi = highlightMember === m.name;
              const copyKey = `meth_${m.name}`;
              return (
                <div
                  key={m.name}
                  data-doc-member={m.name}
                  className={`ed-doc-member ${isHi ? 'is-highlight' : ''}`}
                >
                  <code className="ed-doc-sig">{m.sig}</code>
                  <p className="ed-doc-member-desc">{m.desc}</p>

                  {m.note && (
                    <div className="ed-doc-note">
                      <strong>Note:</strong> {m.note}
                    </div>
                  )}

                  {m.example && (
                    <div className="ed-doc-mini-example">
                      <div className="ed-doc-mini-head">
                        <span>Usage example</span>
                        <div className="ed-doc-example-actions">
                          {onInsertCode && (
                            <button
                              type="button"
                              className="ed-btn ed-btn-primary ed-btn-xs"
                              onClick={() => onInsertCode(m.example)}
                              title="Insert snippet into Script Editor"
                            >
                              <CornerDownRight size={11} />
                              <span>Insert</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="ed-btn ed-btn-secondary ed-btn-xs"
                            onClick={() => copyCode(m.example, copyKey)}
                          >
                            {copiedIdx === copyKey ? <Check size={11} className="ed-text-success" /> : <Copy size={11} />}
                            <span>{copiedIdx === copyKey ? 'Copied' : 'Copy'}</span>
                          </button>
                        </div>
                      </div>
                      <pre className="ed-doc-pre"><code>{m.example}</code></pre>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {entry.examples?.length > 0 && (
        <section className="ed-doc-section">
          <h4>Examples</h4>
          {entry.examples.map((ex, idx) => (
            <div key={ex.title || idx} className="ed-doc-example">
              <div className="ed-doc-example-head">
                <span>{ex.title}</span>
                <div className="ed-doc-example-actions">
                  {onInsertCode && (
                    <button
                      type="button"
                      className="ed-btn ed-btn-primary ed-btn-xs"
                      onClick={() => onInsertCode(ex.code)}
                      title="Insert this example at your cursor in the Script Editor"
                    >
                      <CornerDownRight size={11} />
                      <span>Insert</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="ed-btn ed-btn-secondary ed-btn-xs"
                    onClick={() => copyCode(ex.code, idx)}
                  >
                    {copiedIdx === idx ? <Check size={11} className="ed-text-success" /> : <Copy size={11} />}
                    <span>{copiedIdx === idx ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <pre className="ed-doc-pre"><code>{ex.code}</code></pre>
            </div>
          ))}
        </section>
      )}
    </article>
  );
}

export default function DocsDrawer({
  open,
  target, // { entryId, member, ts } | null
  onClose,
  onInsertCode,
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [history, setHistory] = useState([]); // [{ entryId, member }]
  const [histIdx, setHistIdx] = useState(-1);
  const searchRef = useRef(null);

  // Navigate when parent requests a specific doc (e.g. Inspector '?' or Script Editor F1/Ctrl+Click)
  useEffect(() => {
    if (!open) return;
    if (target?.entryId && DOCS_BY_ID[target.entryId]) {
      setHistory((prev) => {
        const cur = prev[histIdx];
        if (cur && cur.entryId === target.entryId && cur.member === (target.member || null)) return prev;
        const sliced = prev.slice(0, histIdx + 1);
        const next = [...sliced, { entryId: target.entryId, member: target.member || null }];
        setHistIdx(next.length - 1);
        return next;
      });
      setQuery('');
    } else if (histIdx === -1) {
      setTimeout(() => searchRef.current?.focus(), 0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, target?.entryId, target?.member, target?.ts]);

  const currentLoc = histIdx >= 0 ? history[histIdx] : null;
  const activeEntry = currentLoc ? DOCS_BY_ID[currentLoc.entryId] : null;

  const navigate = (entryId, member = null) => {
    if (!entryId) {
      setHistIdx(-1);
      setTimeout(() => searchRef.current?.focus(), 0);
      return;
    }
    if (!DOCS_BY_ID[entryId]) return;
    const next = [...history.slice(0, histIdx + 1), { entryId, member }];
    setHistory(next);
    setHistIdx(next.length - 1);
    setQuery('');
  };

  const results = useMemo(() => searchDocs(query, category), [query, category]);
  const showingSearch = !activeEntry || query.trim().length > 0;

  if (!open) return null;

  return (
    <aside className="ed-docs-drawer" role="dialog" aria-label="Live Engine Documentation">
      <div className="ed-docs-head">
        <div className="ed-docs-title-row">
          <BookOpen size={15} className="ed-accent-icon" />
          <span>Live Help</span>
          <kbd className="ed-kbd">F1</kbd>
        </div>
        <div className="ed-docs-nav-btns">
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            disabled={histIdx <= 0}
            onClick={() => setHistIdx((i) => Math.max(0, i - 1))}
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft size={14} />
          </button>
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            disabled={histIdx >= history.length - 1 || histIdx < 0}
            onClick={() => setHistIdx((i) => Math.min(history.length - 1, i + 1))}
            title="Forward"
            aria-label="Forward"
          >
            <ArrowRight size={14} />
          </button>
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            onClick={() => { setQuery(''); setHistIdx(-1); setTimeout(() => searchRef.current?.focus(), 0); }}
            title="Docs Index"
            aria-label="Docs Index"
          >
            <Home size={14} />
          </button>
          <a
            href={activeEntry ? `/docs/${activeEntry.id}` : '/docs'}
            target="_blank"
            rel="noopener noreferrer"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            title="Open full docs page in a new tab"
            aria-label="Open full docs page"
          >
            <ExternalLink size={13} />
          </a>
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            onClick={onClose}
            title="Close Live Help (Esc)"
            aria-label="Close Live Help"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      <div className="ed-docs-search-bar">
        <div className="ed-search-wrap" style={{ flex: 1 }}>
          <Search size={13} className="ed-search-icon" />
          <input
            ref={searchRef}
            type="search"
            className="ed-search-input"
            placeholder="Search classes, methods, components, recipes..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search documentation"
          />
        </div>
        {showingSearch && (
          <div className="ed-docs-cats" role="tablist" aria-label="Documentation categories">
            {DOC_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={category === c.id}
                className={`ed-cat-chip ${category === c.id ? 'is-on' : ''}`}
                onClick={() => setCategory(c.id)}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="ed-docs-body">
        {showingSearch ? (
          <div className="ed-docs-results">
            {results.length === 0 ? (
              <div className="ed-empty-hint">No documentation matches &ldquo;{query.trim()}&rdquo;.</div>
            ) : (
              results.map((r, i) => {
                const Icon = r.kind === 'component' ? Box : r.kind === 'guide' ? Lightbulb : Code2;
                return (
                  <button
                    key={`${r.entryId}_${r.member || 'root'}_${i}`}
                    type="button"
                    className="ed-doc-result-row"
                    onClick={() => navigate(r.entryId, r.member)}
                  >
                    <Icon size={14} className={`ed-doc-res-icon is-${r.kind}`} />
                    <div className="ed-doc-res-text">
                      <span className="ed-doc-res-title">{r.title}</span>
                      <span className="ed-doc-res-sub">{r.subtitle}</span>
                    </div>
                    <span className={`ed-doc-badge is-${r.kind}`}>{KIND_BADGE[r.kind] || r.kind}</span>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <DocsArticle
            entry={activeEntry}
            highlightMember={currentLoc?.member}
            onNavigate={navigate}
            onInsertCode={onInsertCode}
          />
        )}
      </div>
    </aside>
  );
}
