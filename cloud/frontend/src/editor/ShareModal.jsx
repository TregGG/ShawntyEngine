import { useState, useEffect, useCallback } from 'react';
import {
  X,
  UserPlus,
  Link2,
  Copy,
  Check,
  Trash2,
  AlertCircle,
  ShieldCheck,
  Clock,
  Crown,
} from 'lucide-react';
import { editorApi } from './editorApi';
import './editor.css';

export default function ShareModal({ open, onClose, projectId, projectName }) {
  const [loading, setLoading] = useState(false);
  const [owner, setOwner] = useState(null);
  const [myRole, setMyRole] = useState('viewer');
  const [collaborators, setCollaborators] = useState([]);
  const [invites, setInvites] = useState([]);

  // Email invite form
  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('editor');

  // Shareable link form
  const [linkRole, setLinkRole] = useState('editor');
  const [requireApproval, setRequireApproval] = useState(true);
  const [copiedId, setCopiedId] = useState(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const isOwner = myRole === 'owner';

  const loadData = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const data = await editorApi.getCollaborators(projectId);
      setOwner(data.owner || null);
      setMyRole(data.role || 'viewer');
      setCollaborators(Array.isArray(data.collaborators) ? data.collaborators : []);
      setInvites(Array.isArray(data.invites) ? data.invites : []);
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (open) {
      setFeedback(null);
      setEmail('');
      loadData();
    }
  }, [open, loadData]);

  if (!open) return null;

  const activeCollabs = collaborators.filter((c) => c.status === 'active');
  const pendingCollabs = collaborators.filter((c) => c.status === 'pending');

  const handleInviteEmail = async (e) => {
    e.preventDefault();
    const cleaned = email.trim();
    if (!cleaned) return;
    setBusy(true);
    setFeedback(null);
    try {
      await editorApi.inviteCollaborator(projectId, { email: cleaned, role: inviteRole });
      setEmail('');
      setFeedback({ kind: 'ok', text: `Added ${cleaned} as an approved ${inviteRole}.` });
      await loadData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleApprove = async (collab) => {
    setBusy(true);
    setFeedback(null);
    try {
      await editorApi.updateCollaborator(projectId, collab.id, { status: 'active' });
      setFeedback({ kind: 'ok', text: `Approved ${collab.email}.` });
      await loadData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleChangeRole = async (collab, nextRole) => {
    setBusy(true);
    setFeedback(null);
    try {
      await editorApi.updateCollaborator(projectId, collab.id, { role: nextRole });
      await loadData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (collab) => {
    setBusy(true);
    setFeedback(null);
    try {
      await editorApi.removeCollaborator(projectId, collab.id);
      setFeedback({ kind: 'ok', text: `Removed ${collab.email}.` });
      await loadData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateLink = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await editorApi.createInviteLink(projectId, { role: linkRole, requireApproval });
      if (res?.invite?.token) {
        const url = `${window.location.origin}/invite/${res.invite.token}`;
        navigator.clipboard?.writeText(url).catch(() => {});
        setCopiedId(res.invite.id);
        setTimeout(() => setCopiedId(null), 2000);
        setFeedback({ kind: 'ok', text: 'Invite link created and copied to clipboard.' });
      }
      await loadData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeLink = async (inv) => {
    setBusy(true);
    setFeedback(null);
    try {
      await editorApi.revokeInviteLink(projectId, inv.id);
      await loadData();
    } catch (err) {
      setFeedback({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  const copyInviteUrl = (inv) => {
    const url = `${window.location.origin}/invite/${inv.token}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(inv.id);
    setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div className="ed-modal" role="dialog" aria-modal="true" aria-labelledby="ed-share-title" onClick={(e) => e.stopPropagation()}>
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            <UserPlus size={16} className="ed-accent-icon" />
            <h2 id="ed-share-title">Share &ldquo;{projectName || 'Project'}&rdquo;</h2>
          </div>
          <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close share dialog">
            <X size={16} />
          </button>
        </div>

        <div className="ed-modal-body ed-modal-scroll">
          {feedback && (
            <div className={`ed-banner ${feedback.kind === 'error' ? 'is-error' : 'is-ok'}`} role={feedback.kind === 'error' ? 'alert' : 'status'}>
              {feedback.kind === 'error' ? <AlertCircle size={14} /> : <Check size={14} />}
              <span>{feedback.text}</span>
            </div>
          )}

          {isOwner && (
            <div className="ed-modal-section">
              <h3>Add Collaborator by Email</h3>
              <form onSubmit={handleInviteEmail} className="ed-inline-field">
                <input
                  type="email"
                  className="ed-input"
                  placeholder="teammate@studio.dev"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  disabled={busy}
                />
                <select
                  className="ed-select"
                  style={{ width: 110, flex: 'none' }}
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value)}
                  disabled={busy}
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button type="submit" className="ed-btn ed-btn-primary ed-btn-xs" disabled={busy || !email.trim()}>
                  <UserPlus size={12} />
                  <span>Add</span>
                </button>
              </form>
              <p className="ed-help-text">
                Approved collaborators see this project under Collaborations in both the web dashboard and desktop client.
              </p>
            </div>
          )}

          {isOwner && pendingCollabs.length > 0 && (
            <div className="ed-modal-section">
              <h3>Pending Approval ({pendingCollabs.length})</h3>
              <div className="ed-collab-list">
                {pendingCollabs.map((c) => (
                  <div key={c.id} className="ed-collab-row is-pending">
                    <div className="ed-collab-meta">
                      <span className="ed-collab-email">{c.email}</span>
                      <span className="ed-collab-sub">
                        <Clock size={11} /> Requested {c.role} access
                      </span>
                    </div>
                    <div className="ed-player-actions">
                      <button
                        type="button"
                        className="ed-btn ed-btn-primary ed-btn-xs"
                        disabled={busy}
                        onClick={() => handleApprove(c)}
                      >
                        <ShieldCheck size={12} />
                        <span>Approve</span>
                      </button>
                      <button
                        type="button"
                        className="ed-btn ed-btn-ghost ed-btn-xs ed-btn-danger-hover"
                        disabled={busy}
                        onClick={() => handleRemove(c)}
                      >
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="ed-modal-section">
            <h3>People with Access ({activeCollabs.length + (owner ? 1 : 0)})</h3>
            {loading ? (
              <p className="ed-help-text">Loading collaborators...</p>
            ) : (
              <div className="ed-collab-list">
                {owner && (
                  <div className="ed-collab-row">
                    <div className="ed-collab-meta">
                      <span className="ed-collab-email">{owner.email}</span>
                    </div>
                    <span className="ed-player-pill is-account">
                      <Crown size={10} style={{ marginRight: 4, verticalAlign: -1 }} />
                      Owner
                    </span>
                  </div>
                )}
                {activeCollabs.map((c) => (
                  <div key={c.id} className="ed-collab-row">
                    <div className="ed-collab-meta">
                      <span className="ed-collab-email">{c.email}</span>
                    </div>
                    <div className="ed-player-actions">
                      {isOwner ? (
                        <>
                          <select
                            className="ed-select ed-select-xs"
                            value={c.role}
                            disabled={busy}
                            onChange={(e) => handleChangeRole(c, e.target.value)}
                          >
                            <option value="editor">Editor</option>
                            <option value="viewer">Viewer</option>
                          </select>
                          <button
                            type="button"
                            className="ed-btn ed-btn-ghost ed-btn-icon ed-btn-danger-hover"
                            disabled={busy}
                            onClick={() => handleRemove(c)}
                            title={`Remove ${c.email}`}
                            aria-label={`Remove ${c.email}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </>
                      ) : (
                        <span className="ed-player-pill is-guest">{c.role}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {isOwner && (
            <div className="ed-modal-section">
              <h3>Shareable Invite Links</h3>
              <div className="ed-inline-field">
                <select
                  className="ed-select"
                  style={{ width: 110, flex: 'none' }}
                  value={linkRole}
                  onChange={(e) => setLinkRole(e.target.value)}
                  disabled={busy}
                >
                  <option value="editor">Editor</option>
                  <option value="viewer">Viewer</option>
                </select>
                <label className="ed-field-check" style={{ flex: 1, fontSize: 12, color: 'var(--ed-text-2)' }}>
                  <input
                    type="checkbox"
                    checked={requireApproval}
                    onChange={(e) => setRequireApproval(e.target.checked)}
                  />
                  <span>Require owner approval</span>
                </label>
                <button type="button" className="ed-btn ed-btn-secondary ed-btn-xs" disabled={busy} onClick={handleCreateLink}>
                  <Link2 size={12} />
                  <span>Create Link</span>
                </button>
              </div>

              {invites.length > 0 && (
                <div className="ed-collab-list" style={{ marginTop: 6 }}>
                  {invites.map((inv) => (
                    <div key={inv.id} className="ed-collab-row">
                      <div className="ed-collab-meta">
                        <span className="ed-mono" style={{ fontSize: 11.5, color: 'var(--ed-secondary)' }}>
                          /invite/{inv.token.slice(0, 12)}...
                        </span>
                        <span className="ed-collab-sub">
                          {inv.role} • {inv.require_approval ? 'Requires approval' : 'Instant join'}
                        </span>
                      </div>
                      <div className="ed-player-actions">
                        <button
                          type="button"
                          className="ed-btn ed-btn-secondary ed-btn-xs"
                          onClick={() => copyInviteUrl(inv)}
                        >
                          {copiedId === inv.id ? <Check size={12} className="ed-text-success" /> : <Copy size={12} />}
                          <span>{copiedId === inv.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          className="ed-btn ed-btn-ghost ed-btn-icon ed-btn-danger-hover"
                          disabled={busy}
                          onClick={() => handleRevokeLink(inv)}
                          title="Revoke invite link"
                          aria-label="Revoke invite link"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="ed-modal-footer">
            <button type="button" className="ed-btn ed-btn-secondary ed-btn-sm" onClick={onClose}>Done</button>
          </div>
        </div>
      </div>
    </div>
  );
}
