import { X, Keyboard } from 'lucide-react';

const SHORTCUTS = [
  ['Ctrl + S', 'Save current scene, prefab, or script & hot-reload server'],
  ['Ctrl + Z', 'Undo last edit'],
  ['Ctrl + Y / Ctrl + Shift + Z', 'Redo edit'],
  ['Ctrl + D', 'Duplicate selected entity'],
  ['F', 'Frame selected entity in viewport'],
  ['Delete / Backspace', 'Delete selected entity or UI element'],
  ['Space + Drag / Middle or Right Drag', 'Pan viewport camera'],
  ['Mouse Wheel', 'Zoom viewport toward cursor'],
  ['?', 'Open keyboard shortcuts'],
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
        <div className="ed-modal-body">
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
