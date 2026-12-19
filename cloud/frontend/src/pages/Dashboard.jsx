import { API_URL } from '../api';
import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Plus,
  Copy,
  Check,
  Pencil,
  Trash2,
  Gamepad2,
  Car,
  Crosshair,
  FilePlus2,
  X,
  LogOut,
  ArrowUpRight,
  BookOpen,
} from 'lucide-react';

const TEMPLATES = [
  {
    id: 'platformer',
    name: 'Platformer',
    desc: 'Gravity, jump physics, moving platform, and click-to-shoot starter.',
    icon: Gamepad2,
  },
  {
    id: 'car',
    name: '2D Car Racer',
    desc: 'Top-down track with car steering, drift grip, nitro boost, and speed HUD.',
    icon: Car,
  },
  {
    id: 'topdown',
    name: 'Top-Down Shooter',
    desc: '8-way movement arena with cover walls and mouse-aimed projectiles.',
    icon: Crosshair,
  },
  {
    id: 'blank',
    name: 'Blank Project',
    desc: 'Empty scene with camera and minimal player prefab ready to build from scratch.',
    icon: FilePlus2,
  },
];

const Dashboard = () => {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('user')); } catch { return null; }
  });
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newTemplate, setNewTemplate] = useState('platformer');
  const [creating, setCreating] = useState(false);

  // Rename modal
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  // Delete confirm modal
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const navigate = useNavigate();

  const handleLogout = useCallback(async () => {
    try {
      await fetch(`${API_URL}/api/auth/logout`, { method: 'POST', credentials: 'include' });
    } catch { /* ignore */ }
    localStorage.removeItem('user');
    localStorage.removeItem('token');
    document.cookie = 'token=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/;';
    navigate('/login');
  }, [navigate]);

  const fetchProjects = useCallback(async () => {
    try {
      const res = await fetch(`${API_URL}/api/projects`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setProjects(data);
      } else if (res.status === 401 || res.status === 403) {
        handleLogout();
      }
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [handleLogout]);

  useEffect(() => {
    fetch(`${API_URL}/api/auth/me`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user) {
          setUser(data.user);
          localStorage.setItem('user', JSON.stringify(data.user));
          fetchProjects();
        } else {
          navigate('/login');
        }
      })
      .catch(() => navigate('/login'));
  }, [navigate, fetchProjects]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setCreateOpen(false);
        setRenameTarget(null);
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openCreateModal = () => {
    setErrorMsg('');
    setNewName('');
    setNewTemplate('platformer');
    setCreateOpen(true);
  };

  const handleCreateProject = async (e) => {
    e.preventDefault();
    const trimmed = newName.trim() || 'New Project';
    setCreating(true);
    setErrorMsg('');
    try {
      const res = await fetch(`${API_URL}/api/projects`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed, template: newTemplate }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.id) {
        setCreateOpen(false);
        navigate(`/editor/${data.id}`);
      } else {
        setErrorMsg(data.error || 'Could not create project.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Network error creating project.');
    } finally {
      setCreating(false);
    }
  };

  const openRenameModal = (project) => {
    setErrorMsg('');
    setRenameTarget(project);
    setRenameValue(project.name);
  };

  const handleRenameProject = async (e) => {
    e.preventDefault();
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setErrorMsg('Project name cannot be empty.');
      return;
    }
    setRenaming(true);
    setErrorMsg('');
    try {
      const res = await fetch(`${API_URL}/api/projects/${renameTarget.id}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setProjects((prev) => prev.map((p) => (p.id === renameTarget.id ? { ...p, name: data.name || trimmed } : p)));
        setRenameTarget(null);
      } else {
        setErrorMsg(data.error || 'Could not rename project.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Network error renaming project.');
    } finally {
      setRenaming(false);
    }
  };

  const handleDeleteProject = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setErrorMsg('');
    try {
      const res = await fetch(`${API_URL}/api/projects/${deleteTarget.id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (res.ok) {
        setProjects((prev) => prev.filter((p) => p.id !== deleteTarget.id));
        setDeleteTarget(null);
      } else {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data.error || 'Could not delete project.');
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Network error deleting project.');
    } finally {
      setDeleting(false);
    }
  };

  const copyToClipboard = (project) => {
    navigator.clipboard.writeText(project.server_token);
    setCopiedId(project.id);
    setTimeout(() => setCopiedId((curr) => (curr === project.id ? null : curr)), 1600);
  };

  return (
    <div className="dashboard">
      <header className="dashboard-header">
        <div className="dashboard-brand">
          <div className="auth-logo-monogram">SE</div>
          <span>ShawntyEngine Cloud</span>
        </div>

        <div className="dashboard-user">
          <Link to="/docs" className="btn-secondary btn-sm">
            <BookOpen size={14} aria-hidden="true" />
            <span>Docs</span>
          </Link>
          {user?.isSuper && <span className="dashboard-badge">ADMIN</span>}
          <span className="dashboard-email">{user?.email || user?.name || 'User'}</span>
          <button type="button" className="btn-secondary btn-sm" onClick={handleLogout}>
            <LogOut size={14} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="dashboard-content">
        <div className="dashboard-top-bar">
          <div>
            <h1 className="dashboard-title">Your Projects</h1>
            <p className="dashboard-subtitle">
              Open a game in the cloud editor or start from a multiplayer starter template.
            </p>
          </div>
          <button type="button" className="btn-primary" onClick={openCreateModal}>
            <Plus size={16} aria-hidden="true" />
            <span>New Project</span>
          </button>
        </div>

        {loading ? (
          <div className="dashboard-empty">Loading projects...</div>
        ) : (
          <div className="project-grid">
            {projects.map((project) => (
              <article key={project.id} className="project-card">
                <div className="project-card-header">
                  <div className="project-card-meta">
                    <h2 className="project-card-title">{project.name}</h2>
                    <div className="project-card-date">
                      Created {new Date(project.created_at).toLocaleDateString()}
                    </div>
                  </div>
                  <div className="project-card-icon-actions">
                    <button
                      type="button"
                      className="dash-icon-btn"
                      onClick={() => openRenameModal(project)}
                      title="Rename project"
                      aria-label={`Rename ${project.name}`}
                    >
                      <Pencil size={15} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="dash-icon-btn danger"
                      onClick={() => { setErrorMsg(''); setDeleteTarget(project); }}
                      title="Delete project"
                      aria-label={`Delete ${project.name}`}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="token-field">
                  <span className="token-label">Token</span>
                  <code>{project.server_token}</code>
                  <button
                    type="button"
                    onClick={() => copyToClipboard(project)}
                    title={copiedId === project.id ? 'Copied!' : 'Copy server token'}
                    aria-label={`Copy server token for ${project.name}`}
                  >
                    {copiedId === project.id ? (
                      <Check size={15} className="token-copied" aria-hidden="true" />
                    ) : (
                      <Copy size={15} aria-hidden="true" />
                    )}
                  </button>
                </div>

                <div className="project-card-actions">
                  <Link to={`/editor/${project.id}`} className="btn-primary">
                    <span>Open Editor</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            ))}

            {projects.length === 0 && (
              <button
                type="button"
                className="project-card new-project-card"
                onClick={openCreateModal}
              >
                <div className="new-project-icon">
                  <Plus size={22} aria-hidden="true" />
                </div>
                <div className="new-project-label">Create your first project</div>
                <div className="new-project-hint">Platformer, 2D Car Racer, Top-Down, or Blank</div>
              </button>
            )}
          </div>
        )}
      </main>

      {/* Create Project Modal */}
      {createOpen && (
        <div className="dash-modal-backdrop" onClick={() => setCreateOpen(false)} role="presentation">
          <div
            className="dash-modal dash-modal-lg"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-project-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dash-modal-header">
              <h2 id="create-project-title">Create New Project</h2>
              <button
                type="button"
                className="dash-icon-btn"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleCreateProject} className="dash-modal-body">
              <div className="dash-field">
                <label htmlFor="new-project-name">Project Name</label>
                <input
                  id="new-project-name"
                  type="text"
                  maxLength={100}
                  placeholder="My Multiplayer Game"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="dash-field">
                <span className="dash-field-label">Starter Template</span>
                <div className="template-grid" role="radiogroup" aria-label="Starter Template">
                  {TEMPLATES.map((tpl) => {
                    const Icon = tpl.icon;
                    const selected = newTemplate === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`template-card${selected ? ' selected' : ''}`}
                        onClick={() => setNewTemplate(tpl.id)}
                      >
                        <div className="template-card-head">
                          <Icon size={18} aria-hidden="true" />
                          <span>{tpl.name}</span>
                        </div>
                        <p className="template-card-desc">{tpl.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {errorMsg && <div className="dash-error" role="alert">{errorMsg}</div>}

              <div className="dash-modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={creating}>
                  {creating ? 'Creating...' : 'Create & Open Editor'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Project Modal */}
      {renameTarget && (
        <div className="dash-modal-backdrop" onClick={() => setRenameTarget(null)} role="presentation">
          <div
            className="dash-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-project-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dash-modal-header">
              <h2 id="rename-project-title">Rename Project</h2>
              <button
                type="button"
                className="dash-icon-btn"
                onClick={() => setRenameTarget(null)}
                aria-label="Close modal"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleRenameProject} className="dash-modal-body">
              <div className="dash-field">
                <label htmlFor="rename-project-input">Project Name</label>
                <input
                  id="rename-project-input"
                  type="text"
                  maxLength={100}
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  autoFocus
                />
              </div>
              {errorMsg && <div className="dash-error" role="alert">{errorMsg}</div>}
              <div className="dash-modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setRenameTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={renaming}>
                  {renaming ? 'Saving...' : 'Save Name'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="dash-modal-backdrop" onClick={() => setDeleteTarget(null)} role="presentation">
          <div
            className="dash-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-project-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dash-modal-header">
              <h2 id="delete-project-title">Delete Project</h2>
              <button
                type="button"
                className="dash-icon-btn"
                onClick={() => setDeleteTarget(null)}
                aria-label="Close modal"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="dash-modal-body">
              <p className="dash-confirm-text">
                Permanently delete <strong>{deleteTarget.name}</strong>? This stops its game server and removes all scenes, prefabs, scripts, and textures.
              </p>
              {errorMsg && <div className="dash-error" role="alert">{errorMsg}</div>}
              <div className="dash-modal-footer">
                <button type="button" className="btn-secondary" onClick={() => setDeleteTarget(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn-danger"
                  onClick={handleDeleteProject}
                  disabled={deleting}
                >
                  {deleting ? 'Deleting...' : 'Delete Project'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Dashboard;
