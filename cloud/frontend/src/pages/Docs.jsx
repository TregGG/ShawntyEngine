import { useState, useMemo } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { Search, Box, Code2, Lightbulb, ExternalLink } from 'lucide-react';
import { DOC_CATEGORIES, DOCS_ENTRIES, DOCS_BY_ID, searchDocs } from '../editor/docsData';
import { DocsArticle } from '../editor/DocsDrawer';
import BrandMark from '../components/BrandMark';
import '../editor/editor.css';

const GITHUB_URL = 'https://github.com/TregGG/ShawntyEngine';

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
    <div className="ed-docs-page tf-docs-shell">
      <header className="tf-nav">
        <div className="tf-container tf-nav-inner">
          <div className="tf-nav-left">
            <Link to="/" className="tf-brand">
              <BrandMark size={32} />
              <span className="tf-brand-name">ShawntyEngine</span>
            </Link>
            <nav aria-label="Documentation navigation" className="tf-shell-tabs">
              <Link to="/docs" className="tf-shell-tab is-active">Documentation</Link>
              <Link to="/dashboard" className="tf-shell-tab">Projects</Link>
              <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="tf-shell-tab tf-nav-ext">
                <span>GitHub</span>
                <ExternalLink size={13} strokeWidth={1.5} aria-hidden="true" />
              </a>
            </nav>
          </div>

          <div className="tf-nav-right">
            <div className="tf-docs-search-wrap">
              <Search size={15} strokeWidth={1.5} className="tf-input-left-icon" aria-hidden="true" />
              <input
                type="search"
                placeholder="Search docs..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search documentation"
              />
            </div>
            <Link to="/dashboard" className="tf-btn-primary tf-btn-sm">
              <span>Open Editor</span>
            </Link>
          </div>
        </div>
      </header>

      <div className="ed-docs-page-layout tf-docs-body">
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
                    <Icon size={15} strokeWidth={1.5} className={`ed-doc-res-icon is-${r.kind}`} aria-hidden="true" />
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
