import { useState, useMemo } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { BookOpen, Search, ArrowLeft, Box, Code2, Lightbulb } from 'lucide-react';
import { DOC_CATEGORIES, DOCS_ENTRIES, DOCS_BY_ID, searchDocs } from '../editor/docsData';
import { DocsArticle } from '../editor/DocsDrawer';
import '../editor/editor.css';

export default function Docs() {
  const { docId } = useParams();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [highlightMember, setHighlightMember] = useState(null);

  const activeId = docId && DOCS_BY_ID[docId] ? docId : DOCS_ENTRIES[0].id;
  const activeEntry = DOCS_BY_ID[activeId];

  const results = useMemo(() => searchDocs(query, category), [query, category]);

  const openEntry = (id, member = null) => {
    setHighlightMember(member);
    navigate(`/docs/${id}`);
  };

  return (
    <div className="ed-docs-page">
      <header className="ed-docs-page-header">
        <div className="ed-docs-title-row">
          <Link to="/dashboard" className="ed-btn ed-btn-ghost ed-btn-sm">
            <ArrowLeft size={14} />
            <span>Projects</span>
          </Link>
          <div className="ed-divider" />
          <BookOpen size={16} className="ed-accent-icon" />
          <h1 className="ed-docs-page-brand">ShawntyEngine Reference</h1>
        </div>
        <div className="ed-search-wrap ed-docs-page-search">
          <Search size={14} className="ed-search-icon" />
          <input
            type="search"
            className="ed-search-input"
            placeholder="Search components, Python API, methods, recipes..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search documentation"
          />
        </div>
      </header>

      <div className="ed-docs-page-layout">
        <aside className="ed-docs-page-sidebar" aria-label="Documentation topics">
          <div className="ed-docs-cats" role="tablist">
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

          <nav className="ed-docs-page-nav">
            {results.length === 0 ? (
              <div className="ed-empty-hint">No matches for &ldquo;{query.trim()}&rdquo;.</div>
            ) : (
              results.map((r, i) => {
                const Icon = r.kind === 'component' ? Box : r.kind === 'guide' ? Lightbulb : Code2;
                const isSelected = !r.member && r.entryId === activeId;
                return (
                  <button
                    key={`${r.entryId}_${r.member || 'root'}_${i}`}
                    type="button"
                    className={`ed-doc-result-row ${isSelected ? 'is-active' : ''}`}
                    onClick={() => openEntry(r.entryId, r.member)}
                  >
                    <Icon size={14} className={`ed-doc-res-icon is-${r.kind}`} />
                    <div className="ed-doc-res-text">
                      <span className="ed-doc-res-title">{r.title}</span>
                      <span className="ed-doc-res-sub">{r.subtitle}</span>
                    </div>
                  </button>
                );
              })
            )}
          </nav>
        </aside>

        <main className="ed-docs-page-main">
          <div className="ed-docs-page-content">
            <DocsArticle
              entry={activeEntry}
              highlightMember={highlightMember}
              onNavigate={openEntry}
            />
          </div>
        </main>
      </div>
    </div>
  );
}
