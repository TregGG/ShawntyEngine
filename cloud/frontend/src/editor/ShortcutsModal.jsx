import { X, Keyboard } from 'lucide-react';

const SHORTCUTS = [
  ['F1', 'Open / Search Live Engine Documentation (or lookup symbol in Script Editor)'],
  ['Ctrl + Click (in Script)', 'Jump straight to symbol documentation in Live Help'],
  ['Ctrl + K', 'Open Command Palette (jump to entities, assets, docs & actions)'],
  ['Ctrl + S', 'Save scene, prefab, or script & hot-reload server'],
  ['Ctrl + Shift + S', 'Save all dirty scripts (in Script Editor)'],
  ['Ctrl + Z / Ctrl + Y', 'Undo / Redo edit'],
  ['Q / W / E / R', 'Hand (Pan) / Move / Rotate / Scale tools'],
  ['B', 'Toggle Tile / Stamp Paint Brush (Left paint, Right erase)'],
  ['Alt + Drag', 'Instant-duplicate entity while moving'],
  ['Shift + Drag', 'Lock move drag to X or Y axis'],
  ['Shift + Click / Drag Box', 'Multi-select entities in Viewport or Hierarchy'],
  ['Ctrl + C / Ctrl + V', 'Copy & paste entities (works across scenes)'],
  ['Ctrl + D / Ctrl + A', 'Duplicate selected / Select all unlocked entities'],
  ['Arrow Keys (+ Shift)', 'Nudge selected entities by grid step (or 0.1u)'],
  ['F2 / Double-Click', 'Inline rename entity in Hierarchy'],
  ['F', 'Frame selected entity in viewport'],
  ['Delete / Backspace', 'Delete selected entity subtree or UI element'],
  ['Space + Drag / Right Drag', 'Pan viewport (quick right-click opens menu)'],
  ['Mouse Wheel', 'Zoom viewport toward cursor'],
  ['?', 'Toggle keyboard shortcuts'],
];

export default function ShortcutsModal({ open, onClose }) {
  if (!open) return null;
  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div className="ed-modal ed-modal-sm" role="dialog" aria-modal="true" aria-labelledby="ed-shortcuts-title" onClick={(e) => e.stopPropagation()}>
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            <Keyboard size={16} className="ed-accent-icon" />
            <h2 id="ed-shortcuts-title">Keyboard Shortcuts</h2>
          </div>
          <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close shortcuts">
            <X size={16} />
          </button>
        </div>
        <div className="ed-modal-body ed-modal-scroll">
          <div className="ed-shortcuts-list">
            {SHORTCUTS.map(([keys, desc]) => (
              <div key={keys} className="ed-shortcut-row">
                <kbd className="ed-kbd">{keys}</kbd>
                <span>{desc}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
