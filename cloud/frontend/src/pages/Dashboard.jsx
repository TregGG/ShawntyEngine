import { API_URL } from '../api';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Plus,
  Copy,
  Check,
  Pencil,
  Trash2,
  Gamepad2,
  Car,
  Crosshair,
  Rocket,
  FilePlus2,
  X,
  LogOut,
  Search,
  AlertCircle,
  RefreshCw,
  Loader2,
  ExternalLink,
  Download,
  Upload,
  Users,
  Layers,
  Box,
  Code2,
  Image as ImageIcon,
  FileArchive,
  Volume2,
  Bot,
} from 'lucide-react';
import BrandMark from '../components/BrandMark';
import ShareModal from '../editor/ShareModal';
import McpModal from '../editor/McpModal';
import { editorApi } from '../editor/editorApi';

const GITHUB_URL = 'https://github.com/TregGG/ShawntyEngine';
const RELEASES_URL = `${GITHUB_URL}/releases`;

const TEMPLATES = [
  {
    id: 'platformer',
    name: 'Skybound Platformer',
    desc: 'Animated pixel runner, grass ledges, moving platform, spinning coins, spring pads, spikes, and summit flag.',
    icon: Gamepad2,
    tone: 'primary',
  },
  {
    id: 'car',
    name: 'Circuit Drift Racer',
    desc: 'Sports coupe, asphalt oval track, red/white curbs, lap timer finish line, boost strips, cones, and nitro HUD.',
    icon: Car,
    tone: 'secondary',
  },
  {
    id: 'topdown',
    name: 'Neon Arena Shooter',
    desc: 'Cyber trooper, gridded arena, cover crates, patrolling target drones, medkits, and plasma blaster HUD.',
    icon: Crosshair,
    tone: 'tertiary',
  },
  {
    id: 'space',
    name: 'Starfield Dogfight',
    desc: 'Zero-G starfighter with ion thrusters, drifting asteroids, central gravity well, warp crystals, and twin lasers.',
    icon: Rocket,
    tone: 'primary',
  },
  {
    id: 'blank',
    name: 'Blank 2D Scene',
    desc: 'Empty world grid with a default Main Camera and minimal player prefab at (0, 0).',
    icon: FilePlus2,
    tone: 'neutral',
  },
];

const TEMPLATE_IDS = new Set(TEMPLATES.map((t) => t.id));

function formatDate(raw) {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

const PKG_GROUPS = [
  { key: 'scenes', label: 'Scenes', icon: Layers },
  { key: 'prefabs', label: 'Prefabs', icon: Box },
  { key: 'scripts', label: 'Python Scripts', icon: Code2 },
  { key: 'objects', label: 'Sprites & Animations', icon: ImageIcon },
  { key: 'audio', label: 'Audio Clips', icon: Volume2 },
  { key: 'textures', label: 'Standalone Textures', icon: ImageIcon },
];

function formatBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${n} B`;
}

function getInitials(email) {
  if (!email) return 'SE';
  const local = email.split('@')[0] || 'SE';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return local.slice(0, 2).toUpperCase();
}

const Dashboard = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('user')); } catch { return null; }
  });
  const [projects, setProjects] = useState(null);
  const [fetchError, setFetchError] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [mcpOpen, setMcpOpen] = useState(false);

  // Tabs & search
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'live' | 'templates'
  const [search, setSearch] = useState('');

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

  // Share / collaborators modal
  const [shareTarget, setShareTarget] = useState(null);

  // Import .spack as new project modal
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState(null);
  const [importName, setImportName] = useState('');
  const [importInspecting, setImportInspecting] = useState(false);
  const [importPreview, setImportPreview] = useState(null);
  const [importSel, setImportSel] = useState({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });
  const [importSettings, setImportSettings] = useState(true);
  const [importDragOver, setImportDragOver] = useState(false);
  const [importingPkg, setImportingPkg] = useState(false);
  const importFileRef = useRef(null);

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
    setFetchError(null);
    try {
      const res = await fetch(`${API_URL}/api/projects`, { credentials: 'include' });
      if (res.ok) {
        const data = await res.json();
        setProjects(Array.isArray(data) ? data : []);
      } else if (res.status === 401 || res.status === 403) {
        handleLogout();
      } else {
        setFetchError('Could not load projects. The server returned an error.');
      }
    } catch {
      setFetchError('Could not reach the server. Check your connection and try again.');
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
    const tpl = searchParams.get('template');
    if (tpl && TEMPLATE_IDS.has(tpl)) {
      setNewTemplate(tpl);
      setNewName('');
      setErrorMsg('');
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setCreateOpen(false);
        setImportOpen(false);
        setRenameTarget(null);
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const liveCount = useMemo(
    () => (projects ? projects.filter((p) => p.running).length : 0),
    [projects]
  );

  const collabCount = useMemo(
    () => (projects ? projects.filter((p) => p.is_owner === false).length : 0),
    [projects]
  );

  const filteredProjects = useMemo(() => {
    if (!projects) return [];
    const q = search.trim().toLowerCase();
    return projects.filter((p) => {
      if (activeTab === 'live' && !p.running) return false;
      if (activeTab === 'shared' && p.is_owner !== false) return false;
      if (q && !(p.name || '').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [projects, activeTab, search]);

  const ownedProjects = useMemo(
    () => filteredProjects.filter((p) => p.is_owner !== false),
    [filteredProjects]
  );

  const sharedProjects = useMemo(
    () => filteredProjects.filter((p) => p.is_owner === false),
    [filteredProjects]
  );

  const openCreateModal = (presetTemplate = 'platformer') => {
    setErrorMsg('');
    setNewName('');
    setNewTemplate(presetTemplate);
    setCreateOpen(true);
  };

  const openImportModal = () => {
    setErrorMsg('');
    setImportFile(null);
    setImportName('');
    setImportPreview(null);
    setImportSel({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });
    setImportSettings(true);
    setImportOpen(true);
  };

  const handleImportFileChosen = async (file) => {
    if (!file) return;
    setImportFile(file);
    setImportPreview(null);
    setErrorMsg('');
    setImportInspecting(true);
    try {
      const summary = await editorApi.inspectStandalonePackage(file);
      setImportPreview(summary);
      if (!importName.trim()) {
        setImportName((summary.packageName || file.name.replace(/\.(spack|zip)$/i, '').replace(/[_-]+/g, ' ')).trim().slice(0, 60));
      }
      setImportSel({
        scenes: (summary.items?.scenes || []).map((i) => i.name),
        prefabs: (summary.items?.prefabs || []).map((i) => i.name),
        scripts: (summary.items?.scripts || []).map((i) => i.name),
        objects: (summary.items?.objects || []).map((i) => i.name),
        audio: (summary.items?.audio || []).map((i) => i.name),
        textures: (summary.items?.textures || []).map((i) => i.name),
      });
      setImportSettings(Boolean(summary.hasSettings));
    } catch (err) {
      setImportFile(null);
      setErrorMsg(err.message || 'Could not inspect .spack archive.');
    } finally {
      setImportInspecting(false);
    }
  };

  const toggleImportItem = (group, name) => {
    setImportSel((prev) => {
      const cur = prev[group] || [];
      return { ...prev, [group]: cur.includes(name) ? cur.filter((x) => x !== name) : [...cur, name] };
    });
  };

  const setImportGroupAll = (group, names, checked) => {
    setImportSel((prev) => ({ ...prev, [group]: checked ? [...names] : [] }));
  };

  const importSelectedCount =
    importSel.scenes.length +
    importSel.prefabs.length +
    importSel.scripts.length +
    importSel.objects.length +
    importSel.audio.length +
    importSel.textures.length;

  const importTotalInPackage = importPreview
    ? PKG_GROUPS.reduce((sum, g) => sum + (importPreview.items?.[g.key]?.length || 0), 0)
    : 0;

  const handleImportPackageProject = async (e) => {
    e.preventDefault();
    if (!importFile || !importPreview) {
      setErrorMsg('Choose a .spack package file to import.');
      return;
    }
    if (importSelectedCount === 0 && !importSettings) {
      setErrorMsg('Select at least one file or project setting to import.');
      return;
    }
    setImportingPkg(true);
    setErrorMsg('');
    try {
      const created = await editorApi.importProjectFromPackage(importFile, importName, {
        scenes: importSel.scenes,
        prefabs: importSel.prefabs,
        scripts: importSel.scripts,
        objects: importSel.objects,
        audio: importSel.audio,
        textures: importSel.textures,
        importSettings,
      });
      setImportOpen(false);
      await fetchProjects();
      if (created?.id) navigate(`/editor/${created.id}`);
    } catch (err) {
      setErrorMsg(err.message || 'Could not import .spack package.');
    } finally {
      setImportingPkg(false);
    }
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
    } catch {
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
        setProjects((prev) =>
          (prev || []).map((p) => (p.id === renameTarget.id ? { ...p, name: data.name || trimmed } : p))
        );
        setRenameTarget(null);
      } else {
        setErrorMsg(data.error || 'Could not rename project.');
      }
    } catch {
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
        setProjects((prev) => (prev || []).filter((p) => p.id !== deleteTarget.id));
        setDeleteTarget(null);
      } else {
        const data = await res.json().catch(() => ({}));
        setErrorMsg(data.error || 'Could not delete project.');
      }
    } catch {
      setErrorMsg('Network error deleting project.');
    } finally {
      setDeleting(false);
    }
  };

  const copyToClipboard = (project) => {
    navigator.clipboard?.writeText(project.server_token).catch(() => {});
    setCopiedId(project.id);
    setTimeout(() => setCopiedId((curr) => (curr === project.id ? null : curr)), 1600);
  };

  const userEmail = user?.email || user?.name || '';
  const userHandle = userEmail ? userEmail.split('@')[0] : 'developer';

  return (
    <div className="tf-page">
      {/* Studio App Shell Header */}
      <header className="tf-nav">
        <div className="tf-container tf-nav-inner">
          <div className="tf-nav-left">
            <Link to="/" className="tf-brand">
              <BrandMark size={32} />
              <span className="tf-brand-name">ShawntyEngine</span>
            </Link>
            <nav aria-label="Developer workspace" className="tf-shell-tabs">
              <Link to="/dashboard" className="tf-shell-tab is-active">Projects</Link>
              <Link to="/docs" className="tf-shell-tab">Documentation</Link>
              <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="tf-shell-tab tf-nav-ext">
                <span>GitHub</span>
                <ExternalLink size={13} strokeWidth={1.5} aria-hidden="true" />
              </a>
            </nav>
          </div>

          <div className="tf-nav-right">
            <a
              href={RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="tf-btn-secondary"
              title="Download the native game client from GitHub Releases"
            >
              <Download size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>Download Client</span>
            </a>

            <button type="button" className="tf-btn-secondary" onClick={() => setMcpOpen(true)} title="Connect Claude Code, Cursor, VS Code, or Antigravity via MCP">
              <Bot size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>AI Agents (MCP)</span>
            </button>

            <button type="button" className="tf-btn-secondary" onClick={openImportModal} title="Create a new project from a shared .spack package">
              <Upload size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>Import .spack</span>
            </button>

            <button type="button" className="tf-btn-primary" onClick={() => openCreateModal('platformer')}>
              <Plus size={16} strokeWidth={1.75} aria-hidden="true" />
              <span>New Project</span>
            </button>

            <div className="tf-user-chip">
              <span className="tf-avatar tf-mono" aria-hidden="true">{getInitials(userEmail)}</span>
              <span className="tf-user-name" title={userEmail}>{userHandle}</span>
              <button
                type="button"
                className="tf-icon-btn"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="tf-container tf-dash-main">
        {/* Page Title & Search */}
        <div className="tf-dash-top">
          <div className="tf-dash-title-group">
            <h1>Developer Projects</h1>
            <p>Manage your 2D multiplayer scenes, launch the editor, or start from a template.</p>
          </div>

          <div className="tf-dash-search">
            <Search size={16} strokeWidth={1.5} className="tf-input-left-icon" aria-hidden="true" />
            <input
              type="search"
              placeholder="Filter projects..."
              aria-label="Filter projects"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="tf-input-right-btn"
                onClick={() => setSearch('')}
                aria-label="Clear search"
              >
                <X size={14} strokeWidth={1.5} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Tabs */}
        <div role="tablist" aria-label="Project filter" className="tf-tabs tf-tabs-left">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'all'}
            className={`tf-tab${activeTab === 'all' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('all')}
          >
            All Projects ({projects ? projects.length : 0})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'live'}
            className={`tf-tab${activeTab === 'live' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('live')}
          >
            Live Rooms ({liveCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'shared'}
            className={`tf-tab${activeTab === 'shared' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('shared')}
          >
            Collaborations ({collabCount})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'templates'}
            className={`tf-tab${activeTab === 'templates' ? ' is-active' : ''}`}
            onClick={() => setActiveTab('templates')}
          >
            Starter Templates ({TEMPLATES.length})
          </button>
        </div>

        {/* Loading skeletons */}
        {activeTab !== 'templates' && projects === null && !fetchError && (
          <div className="tf-proj-grid" aria-busy="true" aria-label="Loading projects">
            {[0, 1].map((idx) => (
              <div key={idx} className="tf-proj-card tf-skel-card" aria-hidden="true">
                <div className="tf-skel-line tf-skel-w60" />
                <div className="tf-skel-line tf-skel-w40" />
                <div className="tf-skel-box" />
              </div>
            ))}
          </div>
        )}

        {/* Fetch Error */}
        {activeTab !== 'templates' && fetchError && (
          <section className="tf-state-card tf-state-error" role="alert">
            <AlertCircle size={18} strokeWidth={1.5} aria-hidden="true" />
            <div className="tf-state-copy">
              <h2>Unable to load projects</h2>
              <p>{fetchError}</p>
            </div>
            <button type="button" className="tf-btn-secondary" onClick={fetchProjects}>
              <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
              <span>Try again</span>
            </button>
          </section>
        )}

        {/* Active Projects Grid */}
        {activeTab !== 'templates' && projects !== null && !fetchError && (
          <>
            {filteredProjects.length === 0 ? (
              <section className="tf-state-card">
                <div className="tf-state-copy">
                  <h2>
                    {search.trim()
                      ? 'No matching projects'
                      : activeTab === 'live'
                        ? 'No live rooms right now'
                        : 'No projects yet'}
                  </h2>
                  <p>
                    {search.trim()
                      ? `No projects match "${search.trim()}".`
                      : activeTab === 'live'
                        ? 'Open a project in the editor to start its dedicated UDP game server.'
                        : 'Create your first project or pick a starter template below.'}
                  </p>
                </div>
                {search.trim() ? (
                  <button type="button" className="tf-btn-secondary" onClick={() => setSearch('')}>
                    Clear filter
                  </button>
                ) : activeTab === 'live' ? (
                  <button type="button" className="tf-btn-secondary" onClick={() => setActiveTab('all')}>
                    View all projects
                  </button>
                ) : (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button type="button" className="tf-btn-secondary" onClick={() => setMcpOpen(true)} title="Connect Claude Code, Cursor, VS Code, or Antigravity via MCP">
              <Bot size={15} strokeWidth={1.6} aria-hidden="true" />
              <span>AI Agents (MCP)</span>
            </button>

            <button type="button" className="tf-btn-secondary" onClick={openImportModal} title="Create a new project from a shared .spack package">
                      <Upload size={15} strokeWidth={1.6} aria-hidden="true" />
                      <span>Import .spack</span>
                    </button>
                    <button type="button" className="tf-btn-primary" onClick={() => openCreateModal('platformer')}>
                      <Plus size={15} strokeWidth={1.75} aria-hidden="true" />
                      <span>New Project</span>
                    </button>
                  </div>
                )}
              </section>
            ) : (
              <>
                {ownedProjects.length > 0 && (
                  <section aria-label="My projects" className="tf-proj-section">
                    {sharedProjects.length > 0 && <h2 className="tf-group-heading">My Projects</h2>}
                    <div className="tf-proj-grid">
                      {ownedProjects.map((project, index) => (
                        <article key={project.id} className="tf-proj-card">
                          <div className="tf-proj-top">
                            <header className="tf-proj-head">
                              <div className="tf-proj-meta">
                                <h2 title={project.name}>{project.name}</h2>
                                <p className="tf-mono tf-tabular tf-proj-sub">
                                  <span>Created {formatDate(project.created_at)}</span>
                                  {typeof project.asset_count === 'number' && (
                                    <>
                                      <span>•</span>
                                      <span>{project.asset_count} {project.asset_count === 1 ? 'asset' : 'assets'}</span>
                                    </>
                                  )}
                                  {project.running && project.join_code && (
                                    <>
                                      <span>•</span>
                                      <span className="tf-teal">{project.join_code}</span>
                                    </>
                                  )}
                                </p>
                              </div>

                              <div className="tf-proj-badges">
                                <span className={`tf-status-chip tf-mono ${project.running ? 'is-running' : ''}`}>
                                  {project.running ? 'Running' : 'Idle'}
                                </span>
                                <button
                                  type="button"
                                  className="tf-icon-btn"
                                  onClick={() => setShareTarget(project)}
                                  title="Share & Collaborators"
                                  aria-label={`Share ${project.name}`}
                                >
                                  <Users size={15} strokeWidth={1.5} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="tf-icon-btn"
                                  onClick={() => openRenameModal(project)}
                                  title="Rename project"
                                  aria-label={`Rename ${project.name}`}
                                >
                                  <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  className="tf-icon-btn danger"
                                  onClick={() => { setErrorMsg(''); setDeleteTarget(project); }}
                                  title="Delete project"
                                  aria-label={`Delete ${project.name}`}
                                >
                                  <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
                                </button>
                              </div>
                            </header>

                            {project.server_token && (
                              <div className="tf-token-row">
                                <span className="tf-token-lbl tf-mono">Token</span>
                                <code className="tf-mono">{project.server_token}</code>
                                <button
                                  type="button"
                                  onClick={() => copyToClipboard(project)}
                                  title={copiedId === project.id ? 'Copied' : 'Copy server token'}
                                  aria-label={`Copy server token for ${project.name}`}
                                >
                                  {copiedId === project.id
                                    ? <Check size={14} strokeWidth={1.75} className="tf-teal" aria-hidden="true" />
                                    : <Copy size={14} strokeWidth={1.5} aria-hidden="true" />}
                                </button>
                              </div>
                            )}
                          </div>

                          <footer className="tf-proj-foot">
                            <span className="tf-mono tf-muted">main.scene</span>
                            <Link
                              to={`/editor/${project.id}`}
                              className={project.running || index === 0 ? 'tf-btn-primary tf-btn-sm' : 'tf-btn-secondary tf-btn-sm'}
                            >
                              <span>Open in Editor</span>
                            </Link>
                          </footer>
                        </article>
                      ))}
                    </div>
                  </section>
                )}

                {sharedProjects.length > 0 && (
                  <section aria-label="Collaborations" className="tf-proj-section">
                    <h2 className="tf-group-heading">Collaborations</h2>
                    <div className="tf-proj-grid">
                      {sharedProjects.map((project) => (
                        <article key={project.id} className="tf-proj-card">
                          <div className="tf-proj-top">
                            <header className="tf-proj-head">
                              <div className="tf-proj-meta">
                                <h2 title={project.name}>{project.name}</h2>
                                <p className="tf-mono tf-tabular tf-proj-sub">
                                  <span>By {project.owner_email || 'Owner'}</span>
                                  <span>•</span>
                                  <span className="tf-sky">{project.role === 'viewer' ? 'Viewer' : 'Editor'}</span>
                                  {project.running && project.join_code && (
                                    <>
                                      <span>•</span>
                                      <span className="tf-teal">{project.join_code}</span>
                                    </>
                                  )}
                                </p>
                              </div>

                              <div className="tf-proj-badges">
                                <span className={`tf-status-chip tf-mono ${project.running ? 'is-running' : ''}`}>
                                  {project.running ? 'Running' : 'Idle'}
                                </span>
                              </div>
                            </header>
                          </div>

                          <footer className="tf-proj-foot">
                            <span className="tf-mono tf-muted">Shared project</span>
                            <Link
                              to={`/editor/${project.id}`}
                              className={project.running ? 'tf-btn-primary tf-btn-sm' : 'tf-btn-secondary tf-btn-sm'}
                            >
                              <span>{project.role === 'viewer' ? 'View Project' : 'Open in Editor'}</span>
                            </Link>
                          </footer>
                        </article>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </>
        )}

        {/* Starter Templates Section */}
        <section className="tf-dash-templates" aria-label="Starter templates">
          <h2>Start from a template</h2>
          <div className="tf-tpl-grid">
            {TEMPLATES.map((tpl) => {
              const Icon = tpl.icon;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  className="tf-tpl-card"
                  onClick={() => openCreateModal(tpl.id)}
                >
                  <div className="tf-tpl-head">
                    <h3>{tpl.name}</h3>
                    <Icon size={18} strokeWidth={1.5} className={`tf-tone-${tpl.tone}`} aria-hidden="true" />
                  </div>
                  <p>{tpl.desc}</p>
                </button>
              );
            })}
          </div>
        </section>
      </main>

      {/* Share & Collaborators Modal */}
      <ShareModal
        open={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        projectId={shareTarget?.id}
        projectName={shareTarget?.name}
      />

      {/* Create Project Modal */}
      {createOpen && (
        <div className="tf-modal-backdrop" onClick={() => setCreateOpen(false)} role="presentation">
          <div
            className="tf-modal tf-modal-lg"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-project-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tf-vermilion-hairline" aria-hidden="true" />
            <div className="tf-modal-header">
              <h2 id="create-project-title">Create New Project</h2>
              <button type="button" className="tf-icon-btn" onClick={() => setCreateOpen(false)} aria-label="Close modal">
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleCreateProject} className="tf-modal-body">
              {errorMsg && (
                <div className="tf-alert" role="alert">
                  <AlertCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="tf-field">
                <label htmlFor="new-project-name">Project name</label>
                <input
                  id="new-project-name"
                  type="text"
                  maxLength={100}
                  placeholder="Neon Cavern Runner"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  autoFocus
                />
              </div>

              <div className="tf-field">
                <span className="tf-field-label">Starter template</span>
                <div className="tf-modal-tpl-grid" role="radiogroup" aria-label="Starter template">
                  {TEMPLATES.map((tpl) => {
                    const Icon = tpl.icon;
                    const selected = newTemplate === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`tf-modal-tpl${selected ? ' is-selected' : ''}`}
                        onClick={() => setNewTemplate(tpl.id)}
                      >
                        <div className="tf-modal-tpl-head">
                          <Icon size={16} strokeWidth={1.5} className={`tf-tone-${tpl.tone}`} aria-hidden="true" />
                          <span>{tpl.name}</span>
                        </div>
                        <p>{tpl.desc}</p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="tf-modal-footer">
                <button type="button" className="tf-btn-secondary" onClick={() => setCreateOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="tf-btn-primary" disabled={creating}>
                  {creating && <Loader2 size={15} strokeWidth={1.75} className="se-spin" aria-hidden="true" />}
                  <span>{creating ? 'Creating…' : 'Create & Open Editor'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Import .spack as New Project Modal */}
      {importOpen && (
        <div className="tf-modal-backdrop" onClick={() => !importingPkg && setImportOpen(false)} role="presentation">
          <div
            className="tf-modal tf-modal-wide"
            role="dialog"
            aria-modal="true"
            aria-labelledby="import-pkg-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tf-modal-header">
              <h2 id="import-pkg-title">Import Project Package (.spack)</h2>
              <button type="button" className="tf-icon-btn" onClick={() => !importingPkg && setImportOpen(false)} aria-label="Close modal">
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleImportPackageProject} className="tf-modal-body">
              {errorMsg && (
                <div className="tf-alert" role="alert">
                  <AlertCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <input
                ref={importFileRef}
                type="file"
                accept=".spack,.zip"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) handleImportFileChosen(f);
                }}
              />

              <div
                className={`tf-pkg-dropzone${importDragOver ? ' is-over' : ''}${importPreview ? ' is-compact' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => importFileRef.current?.click()}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') importFileRef.current?.click(); }}
                onDragOver={(e) => { e.preventDefault(); setImportDragOver(true); }}
                onDragLeave={() => setImportDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setImportDragOver(false);
                  const f = e.dataTransfer?.files?.[0];
                  if (f) handleImportFileChosen(f);
                }}
              >
                <FileArchive size={importPreview ? 18 : 24} strokeWidth={1.5} aria-hidden="true" />
                <div className="tf-pkg-drop-copy">
                  <strong>
                    {importInspecting
                      ? 'Reading package contents...'
                      : importPreview
                        ? `${importPreview.packageName} (${formatBytes(importPreview.totalBytes)})`
                        : 'Drop a .spack package here or click to browse'}
                  </strong>
                  <span>
                    {importPreview
                      ? `${importPreview.totalFiles} files${importPreview.sourceProject ? ` from ${importPreview.sourceProject}` : ''} · Click to choose another file`
                      : 'Inspect and pick the exact files you want in your new project'}
                  </span>
                </div>
              </div>

              <div className="tf-field">
                <label htmlFor="import-spack-name">New project name</label>
                <input
                  id="import-spack-name"
                  type="text"
                  maxLength={60}
                  placeholder="My Imported Game"
                  value={importName}
                  onChange={(e) => setImportName(e.target.value)}
                />
              </div>

              {importPreview && (
                <>
                  <div className="tf-pkg-toolbar">
                    {importPreview.hasSettings ? (
                      <label className="tf-pkg-check-row">
                        <input
                          type="checkbox"
                          checked={importSettings}
                          onChange={(e) => setImportSettings(e.target.checked)}
                        />
                        <span>Include project settings (keybinds, physics layers)</span>
                      </label>
                    ) : (
                      <span className="tf-pkg-count">Choose files to import</span>
                    )}
                    <button
                      type="button"
                      className="tf-pkg-link-btn"
                      onClick={() => {
                        if (importSelectedCount > 0 || importSettings) {
                          setImportSel({ scenes: [], prefabs: [], scripts: [], objects: [], audio: [], textures: [] });
                          setImportSettings(false);
                        } else {
                          setImportSel({
                            scenes: (importPreview.items?.scenes || []).map((i) => i.name),
                            prefabs: (importPreview.items?.prefabs || []).map((i) => i.name),
                            scripts: (importPreview.items?.scripts || []).map((i) => i.name),
                            objects: (importPreview.items?.objects || []).map((i) => i.name),
                            audio: (importPreview.items?.audio || []).map((i) => i.name),
                            textures: (importPreview.items?.textures || []).map((i) => i.name),
                          });
                          setImportSettings(Boolean(importPreview.hasSettings));
                        }
                      }}
                    >
                      {importSelectedCount > 0 || importSettings ? 'Clear all' : `Select all (${importTotalInPackage})`}
                    </button>
                  </div>

                  <div className="tf-pkg-groups">
                    {PKG_GROUPS.map(({ key, label, icon: Icon }) => {
                      const items = importPreview.items?.[key] || [];
                      if (items.length === 0) return null;
                      const names = items.map((i) => i.name);
                      const chosen = importSel[key] || [];
                      const allOn = chosen.length === items.length;
                      return (
                        <div key={key} className="tf-pkg-group">
                          <div className="tf-pkg-group-head">
                            <div className="tf-pkg-group-title">
                              <Icon size={14} strokeWidth={1.6} aria-hidden="true" />
                              <span>{label}</span>
                              <span className="tf-pkg-count">{chosen.length}/{items.length}</span>
                            </div>
                            <button
                              type="button"
                              className="tf-pkg-link-btn"
                              onClick={() => setImportGroupAll(key, names, !allOn)}
                            >
                              {allOn ? 'None' : 'All'}
                            </button>
                          </div>
                          <div className="tf-pkg-list">
                            {items.map((it) => {
                              const checked = chosen.includes(it.name);
                              return (
                                <label key={it.name} className={`tf-pkg-item${checked ? ' is-checked' : ''}`}>
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleImportItem(key, it.name)}
                                  />
                                  <span className="tf-pkg-item-name">
                                    {key === 'scenes' ? `${it.name}.scene` : it.name}
                                  </span>
                                  <span className="tf-pkg-item-meta">{formatBytes(it.bytes)}</span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}

              <div className="tf-modal-footer">
                <button type="button" className="tf-btn-secondary" onClick={() => setImportOpen(false)} disabled={importingPkg}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="tf-btn-primary"
                  disabled={importingPkg || importInspecting || !importPreview || (importSelectedCount === 0 && !importSettings)}
                >
                  {importingPkg && <Loader2 size={15} strokeWidth={1.75} className="se-spin" aria-hidden="true" />}
                  <span>
                    {importingPkg
                      ? 'Importing...'
                      : importPreview
                        ? `Create Project (${importSelectedCount} File${importSelectedCount === 1 ? '' : 's'})`
                        : 'Create Project from .spack'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Rename Project Modal */}
      {renameTarget && (
        <div className="tf-modal-backdrop" onClick={() => setRenameTarget(null)} role="presentation">
          <div
            className="tf-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rename-project-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tf-modal-header">
              <h2 id="rename-project-title">Rename Project</h2>
              <button type="button" className="tf-icon-btn" onClick={() => setRenameTarget(null)} aria-label="Close modal">
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
            <form onSubmit={handleRenameProject} className="tf-modal-body">
              {errorMsg && (
                <div className="tf-alert" role="alert">
                  <AlertCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <div className="tf-field">
                <label htmlFor="rename-project-input">Project name</label>
                <input
                  id="rename-project-input"
                  type="text"
                  maxLength={100}
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  autoFocus
                />
              </div>
              <div className="tf-modal-footer">
                <button type="button" className="tf-btn-secondary" onClick={() => setRenameTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="tf-btn-primary" disabled={renaming}>
                  {renaming && <Loader2 size={15} strokeWidth={1.75} className="se-spin" aria-hidden="true" />}
                  <span>{renaming ? 'Saving…' : 'Save Name'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="tf-modal-backdrop" onClick={() => setDeleteTarget(null)} role="presentation">
          <div
            className="tf-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-project-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tf-modal-header">
              <h2 id="delete-project-title">Delete Project</h2>
              <button type="button" className="tf-icon-btn" onClick={() => setDeleteTarget(null)} aria-label="Close modal">
                <X size={16} strokeWidth={1.5} aria-hidden="true" />
              </button>
            </div>
            <div className="tf-modal-body">
              {errorMsg && (
                <div className="tf-alert" role="alert">
                  <AlertCircle size={15} strokeWidth={1.5} aria-hidden="true" />
                  <span>{errorMsg}</span>
                </div>
              )}
              <p className="tf-confirm-text">
                Permanently delete <strong>{deleteTarget.name}</strong>? This stops its game server and removes all scenes, prefabs, scripts, and textures.
              </p>
              <div className="tf-modal-footer">
                <button type="button" className="tf-btn-secondary" onClick={() => setDeleteTarget(null)}>
                  Cancel
                </button>
                <button type="button" className="tf-btn-danger" onClick={handleDeleteProject} disabled={deleting}>
                  {deleting && <Loader2 size={15} strokeWidth={1.75} className="se-spin" aria-hidden="true" />}
                  <span>{deleting ? 'Deleting…' : 'Delete Project'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <McpModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
    </div>
  );
};

export default Dashboard;
