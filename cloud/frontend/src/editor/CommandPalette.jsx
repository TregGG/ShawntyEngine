import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  Box,
  Code2,
  Layers,
  Zap,
  Crosshair,
  BookOpen,
} from 'lucide-react';

const GROUP_ICON = {
  Action: Zap,
  Entity: Crosshair,
  Scene: Layers,
  Prefab: Box,
  Script: Code2,
  Docs: BookOpen,
};

export default function CommandPalette({ open, onClose, items }) {
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 40);
    const terms = q.split(/\s+/);
    return items
      .map((item) => {
        const hay = `${item.label} ${item.group} ${item.detail || ''} ${item.keywords || ''}`.toLowerCase();
        if (!terms.every((t) => hay.includes(t))) return null;
        const starts = item.label.toLowerCase().startsWith(q) ? 0 : 1;
        return { item, score: starts };
      })
      .filter(Boolean)
      .sort((a, b) => a.score - b.score)
      .map((x) => x.item)
      .slice(0, 40);
  }, [items, query]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.children[activeIdx];
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIdx, open]);

  if (!open) return null;

  const runItem = (item) => {
    if (!item) return;
    onClose();
    item.run?.();
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runItem(filtered[activeIdx]);
    }
  };

  return (
    <div className="ed-modal-backdrop ed-palette-backdrop" onClick={onClose}>
      <div
        className="ed-palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command Palette"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="ed-palette-input-row">
          <Search size={15} className="ed-muted-icon" />
          <input
            ref={inputRef}
            type="text"
            className="ed-palette-input"
            placeholder="Jump to entity, script, prefab, scene, or command..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commands and project items"
          />
          <kbd className="ed-kbd">Esc</kbd>
        </div>

        <div className="ed-palette-list" ref={listRef} role="listbox">
          {filtered.length === 0 ? (
            <div className="ed-empty-hint">No matches for &ldquo;{query.trim()}&rdquo;.</div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon || GROUP_ICON[item.group] || Zap;
              const isActive = idx === activeIdx;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isActive}
                  className={`ed-palette-row ${isActive ? 'is-active' : ''}`}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => runItem(item)}
                >
                  <Icon size={14} className="ed-palette-icon" />
                  <span className="ed-palette-label">{item.label}</span>
                  {item.detail && <span className="ed-palette-detail">{item.detail}</span>}
                  <span className="ed-palette-group">{item.group}</span>
                  {item.shortcut && <kbd className="ed-kbd">{item.shortcut}</kbd>}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
