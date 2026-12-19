import { AlertTriangle, X } from 'lucide-react';

/**
 * Reusable in-editor confirmation modal (replaces native window.confirm
 * and powers the 3-way Save / Discard / Cancel unsaved-changes prompt).
 */
export default function ConfirmModal({ config, onClose }) {
  if (!config) return null;
  const {
    title = 'Confirm',
    message = '',
    confirmLabel = 'Confirm',
    confirmDanger = false,
    secondaryLabel = null,
    secondaryDanger = false,
    cancelLabel = 'Cancel',
    onConfirm,
    onSecondary,
  } = config;

  return (
    <div className="ed-modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="ed-modal ed-modal-sm"
        role="dialog"
        aria-modal="true"
        aria-labelledby="ed-confirm-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            <AlertTriangle size={16} className={confirmDanger ? 'ed-danger-icon' : 'ed-accent-icon'} />
            <h2 id="ed-confirm-title">{title}</h2>
          </div>
          <button
            type="button"
            className="ed-btn ed-btn-ghost ed-btn-icon"
            onClick={onClose}
            aria-label="Close confirmation"
          >
            <X size={16} />
          </button>
        </div>

        <div className="ed-modal-body">
          <p className="ed-confirm-msg">{message}</p>
          <div className="ed-modal-footer">
            {cancelLabel && (
              <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onClose}>
                {cancelLabel}
              </button>
            )}
            {secondaryLabel && (
              <button
                type="button"
                className={`ed-btn ed-btn-sm ${secondaryDanger ? 'ed-btn-danger' : 'ed-btn-secondary'}`}
                onClick={() => {
                  onClose();
                  onSecondary?.();
                }}
              >
                {secondaryLabel}
              </button>
            )}
            <button
              type="button"
              className={`ed-btn ed-btn-sm ${confirmDanger ? 'ed-btn-danger' : 'ed-btn-primary'}`}
              onClick={() => {
                onClose();
                onConfirm?.();
              }}
              autoFocus
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
