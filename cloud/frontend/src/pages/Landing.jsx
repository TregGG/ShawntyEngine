import { API_URL } from '../api';
import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Play,
  BookOpen,
  Code2,
  Download,
  ExternalLink,
  Layers,
  Film,
  Terminal,
  Grid,
  Radio,
  ShieldCheck,
  Archive,
  Compass,
  Server,
  Cpu,
  Gamepad2,
  Car,
  Crosshair,
  Rocket,
  ArrowUpRight,
  ChevronRight,
  Menu,
  X,
} from 'lucide-react';
import BrandMark from '../components/BrandMark';

const GITHUB_URL = 'https://github.com/TregGG/ShawntyEngine';
const RELEASES_URL = `${GITHUB_URL}/releases`;

const SHOWCASE_TABS = [
  { id: 'scene', label: 'Scene Editor' },
  { id: 'physics', label: '2D Physics' },
  { id: 'scripting', label: 'Python Scripting' },
  { id: 'playtest', label: 'Instant Playtest' },
];

const ENGINE_SPECS = [
  { value: '60 Hz', label: 'Authoritative physics tick', tone: 'primary' },
  { value: 'Python 3', label: 'Multi-script server logic', tone: 'secondary' },
  { value: '1200 B', label: 'Internet-safe UDP sync', tone: 'tertiary' },
  { value: '28 guides', label: 'Live in-editor docs', tone: 'neutral' },
];

const PYTHON_SNIPPET = `import shawnty
from shawnty import Vec2

class Player:
    speed = 7.5
    jump_force = 13.0
    ground_ray: shawnty.Raycast = "ground_ray"

    def OnUpdate(self, entity, dt, input):
        if input.is_key_down(shawnty.KEY_D):
            pos = entity.position
            entity.position = Vec2(pos.x + self.speed * dt, pos.y)
        if input.is_key_pressed(shawnty.KEY_SPACE) and self.ground_ray.is_colliding():
            rb = entity.get_rigidbody()
            if rb:
                rb.apply_impulse(Vec2(0.0, self.jump_force))`;

const CAPABILITIES = [
  {
    icon: Layers,
    tone: 'primary',
    title: 'Visual Scene Hierarchy',
    subtitle: 'Linked prefabs, folders, and gizmos',
    desc: 'Snap objects to a unit grid, organize assets into folders, and save or revert linked prefabs from the Inspector.',
  },
  {
    icon: Film,
    tone: 'secondary',
    title: 'Sprite & Sheet Pipeline',
    subtitle: 'Drag-and-drop asset drawer',
    desc: 'Upload image files to the Assets drawer, slice sprite sheets into clips, preview animations live, and assign render layers.',
  },
  {
    icon: Terminal,
    tone: 'tertiary',
    title: 'Python & Live Watch',
    subtitle: 'Multi-script server behaviors',
    desc: 'Attach multiple Python scripts per object with typed inspector fields, hot-reload running rooms, and watch live positions.',
  },
  {
    icon: Compass,
    tone: 'secondary',
    title: 'Collision Layers & Raycasts',
    subtitle: 'Named masks and visual sensors',
    desc: 'Filter collisions across Default, Ground, Player, Enemy, and Projectile layers, and query visual raycast sensors from Python.',
  },
  {
    icon: Server,
    tone: 'tertiary',
    title: 'Dedicated UDP Rooms',
    subtitle: 'Sandboxed multiplayer hosting',
    desc: 'Launch an isolated game server per project in one click, share join codes, and keep all gameplay scripts private on the host.',
  },
  {
    icon: Archive,
    tone: 'primary',
    title: 'Safe Refactors & Backups',
    subtitle: 'Reference scanning and snapshots',
    desc: 'Rename or duplicate scenes safely with automatic reference checks, validate Python syntax on save, and export project backups.',
  },
];

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Compose your 2D scene',
    desc: 'Place sprites, platforms, and cameras on a snap grid. Group reusable objects into linked prefabs so edits stay in sync.',
    detail: 'main.scene • prefabs/ • sprites/',
    tone: 'primary',
  },
  {
    step: '02',
    title: 'Script behavior in Python',
    desc: 'Write OnStart and OnUpdate methods with the shawnty module. Expose numbers, prefabs, and raycasts directly in the Inspector.',
    detail: 'scripts/player.py • live syntax check',
    tone: 'secondary',
  },
  {
    step: '03',
    title: 'Launch and test live',
    desc: 'Start your sandboxed server right from the toolbar. Share the join code with testers and stream scene edits while the room runs.',
    detail: 'UDP room • 10 Hz live watch',
    tone: 'tertiary',
  },
];

const RUNTIME_PILLARS = [
  {
    icon: ShieldCheck,
    title: 'Isolated per-project sandbox',
    desc: 'Every room runs in its own restricted process with a script watchdog that stops runaway loops without affecting other games.',
  },
  {
    icon: Cpu,
    title: 'Server-authoritative physics',
    desc: 'The C++17 runtime steps collisions, rigid bodies, and Python callbacks at 60 Hz so clients stay synchronized.',
  },
  {
    icon: Radio,
    title: 'Private scripts, live asset sync',
    desc: 'Players automatically download scenes, prefabs, and textures over UDP while your Python gameplay code stays on the server.',
  },
];

const COMPONENT_DOCS = [
  { name: 'Transform & Camera', desc: 'Position, rotation, scale, and viewport framing', to: '/docs/comp-transform' },
  { name: 'Sprite & Animator', desc: 'Texture slicing, frame clips, and draw order', to: '/docs/comp-animator' },
  { name: 'RigidBody & Collider', desc: 'Gravity, damping, triggers, and layer masks', to: '/docs/comp-collider' },
  { name: 'Physics Effector', desc: '0ms predicted bounce pads, boost strips, wind & gravity wells', to: '/docs/comp-effector' },
  { name: 'Raycast Sensor', desc: 'Visual line checks referenced straight in Python', to: '/docs/comp-raycast' },
  { name: 'Shawnty Python API', desc: 'Spawning, timers, input, effectors, and collision hooks', to: '/docs/api-shawnty' },
];

const TEMPLATES = [
  {
    id: 'platformer',
    name: 'Skybound Platformer',
    desc: 'Animated hero, grass tiles, moving platform, spinning coins, spring pads, and summit flag',
    icon: Gamepad2,
    tone: 'primary',
  },
  {
    id: 'car',
    name: 'Circuit Drift Racer',
    desc: 'Sports coupe, oval asphalt track, lap timer finish line, boost strips, and nitro boost',
    icon: Car,
    tone: 'secondary',
  },
  {
    id: 'topdown',
    name: 'Neon Arena Shooter',
    desc: 'Cyber trooper, cover crates, patrolling target drones, medkits, and plasma blaster',
    icon: Crosshair,
    tone: 'tertiary',
  },
  {
    id: 'space',
    name: 'Starfield Dogfight',
    desc: 'Zero-G starfighter, drifting asteroids, central gravity well, warp crystals, and twin lasers',
    icon: Rocket,
    tone: 'primary',
  },
];

const QUICK_GUIDES = [
  { title: 'Platformer Controller', tag: 'Movement', to: '/docs/guide-platformer' },
  { title: '0ms Predicted Effectors', tag: 'Physics', to: '/docs/guide-effectors' },
  { title: '2D Car Drift & Nitro', tag: 'Vehicles', to: '/docs/guide-car' },
  { title: 'Spawning Projectiles', tag: 'Combat', to: '/docs/guide-shoot' },
  { title: 'Ground Check Raycasts', tag: 'Physics', to: '/docs/guide-raycast' },
  { title: 'Live Player Overlays', tag: 'Interface', to: '/docs/guide-hud' },
];

export default function Landing() {
  const [signedIn, setSignedIn] = useState(false);
  const [activeTab, setActiveTab] = useState('scene');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    fetch(`${API_URL}/api/auth/me`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.user) setSignedIn(true);
      })
      .catch(() => {});
  }, []);

  const editorPath = signedIn ? '/dashboard' : '/login';
  const templatePath = (tplId) =>
    signedIn
      ? `/dashboard?template=${tplId}`
      : `/login?next=${encodeURIComponent(`/dashboard?template=${tplId}`)}`;

  return (
    <div className="tf-page">
      {/* Top Navigation */}
      <header className="tf-nav">
        <div className="tf-container tf-nav-inner">
          <Link to="/" className="tf-brand">
            <BrandMark size={32} />
            <span className="tf-brand-name">ShawntyEngine</span>
          </Link>

          <nav aria-label="Primary navigation" className="tf-nav-links">
            <a href="#capabilities">Capabilities</a>
            <a href="#workflow">Workflow</a>
            <a href="#architecture">Architecture</a>
            <Link to="/docs">Documentation</Link>
            <Link to="/dashboard">Projects</Link>
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="tf-nav-ext">
              <span>GitHub</span>
              <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
            </a>
          </nav>

          <div className="tf-nav-actions">
            <Link to={signedIn ? '/dashboard' : '/login'} className="tf-btn-ghost">
              {signedIn ? 'Projects' : 'Sign In'}
            </Link>
            <Link to={editorPath} className="tf-btn-primary">
              <Play size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Launch Editor</span>
            </Link>
          </div>

          <button
            type="button"
            className="tf-menu-btn"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Menu"
            aria-expanded={mobileMenuOpen}
          >
            {mobileMenuOpen ? <X size={18} strokeWidth={1.5} aria-hidden="true" /> : <Menu size={18} strokeWidth={1.5} aria-hidden="true" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <nav className="tf-mobile-nav" aria-label="Mobile navigation">
            <a href="#capabilities" onClick={() => setMobileMenuOpen(false)}>Capabilities</a>
            <a href="#workflow" onClick={() => setMobileMenuOpen(false)}>Workflow</a>
            <a href="#architecture" onClick={() => setMobileMenuOpen(false)}>Architecture</a>
            <Link to="/docs" onClick={() => setMobileMenuOpen(false)}>Documentation</Link>
            <Link to="/dashboard" onClick={() => setMobileMenuOpen(false)}>Projects</Link>
            <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" onClick={() => setMobileMenuOpen(false)}>Download Client</a>
            <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" onClick={() => setMobileMenuOpen(false)}>GitHub</a>
            <div className="tf-mobile-nav-foot">
              <Link to={signedIn ? '/dashboard' : '/login'} className="tf-btn-ghost" onClick={() => setMobileMenuOpen(false)}>
                {signedIn ? 'Projects' : 'Sign In'}
              </Link>
              <Link to={editorPath} className="tf-btn-primary" onClick={() => setMobileMenuOpen(false)}>
                <Play size={15} strokeWidth={1.75} aria-hidden="true" />
                <span>Launch Editor</span>
              </Link>
            </div>
          </nav>
        )}
      </header>

      <main className="tf-main">
        {/* Centered Hero with Masked 2D Coordinate Grid */}
        <section className="tf-hero">
          <div className="tf-hero-grid-bg" aria-hidden="true" />
          <div className="tf-container tf-hero-inner">
            <h1>Build, script, and host 2D multiplayer games in your browser.</h1>
            <p className="tf-hero-sub">
              Author 2D scenes, layer-filtered physics, and Python scripts in your browser. Launch dedicated cloud UDP rooms and join live with the native desktop client.
            </p>

            <div className="tf-hero-actions">
              <Link to={editorPath} className="tf-btn-primary tf-btn-lg">
                <Play size={16} strokeWidth={1.75} aria-hidden="true" />
                <span>Open Editor</span>
              </Link>
              <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" className="tf-btn-secondary tf-btn-lg">
                <Download size={16} strokeWidth={1.6} aria-hidden="true" />
                <span>Download Client</span>
              </a>
              <Link to="/docs" className="tf-btn-subtle tf-btn-lg">
                <BookOpen size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>Documentation</span>
              </Link>
              <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer" className="tf-btn-subtle tf-btn-lg">
                <Code2 size={16} strokeWidth={1.5} aria-hidden="true" />
                <span>GitHub</span>
              </a>
            </div>
          </div>
        </section>

        {/* Interactive Feature Tabs + Editor Showcase */}
        <section className="tf-container tf-showcase-section">
          <div role="tablist" aria-label="Engine highlights" className="tf-tabs">
            {SHOWCASE_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                aria-controls={`panel-${tab.id}`}
                className={`tf-tab${activeTab === tab.id ? ' is-active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="tf-showcase-frame">
            <div className="tf-vermilion-hairline" aria-hidden="true" />
            <div className="tf-showcase-bar">
              <span className="tf-mono tf-muted">main.scene • ShawntyEngine Cloud</span>
              <span className="tf-mono tf-teal tf-tabular">UDP 7777 • 60 Hz</span>
            </div>

            {activeTab === 'scene' && (
              <div role="tabpanel" id="panel-scene" aria-labelledby="tab-scene" className="tf-panel-scene">
                <div className="tf-mock-dock tf-mock-left" aria-hidden="true">
                  <span className="tf-mock-heading">Hierarchy</span>
                  <div className="tf-mock-row is-selected">
                    <span>Floor</span>
                    <span className="tf-mono tf-sky">Prefab</span>
                  </div>
                  <div className="tf-mock-row">Moving Platform</div>
                  <div className="tf-mock-row">Player Spawn</div>
                  <div className="tf-mock-row">Main Camera</div>
                </div>

                <div className="tf-mock-canvas" aria-hidden="true">
                  <div className="tf-mock-camera">
                    <span className="tf-mock-cam-tag tf-mono">Main Camera • 1.0x</span>
                    <div className="tf-mock-platform">
                      <span className="tf-mono tf-teal">Moving Platform</span>
                    </div>
                    <div className="tf-mock-floor">
                      <span className="tf-mono tf-sky">Floor (24 × 1)</span>
                      <span className="tf-handle tf-h-tl" />
                      <span className="tf-handle tf-h-tr" />
                      <span className="tf-handle tf-h-bl" />
                      <span className="tf-handle tf-h-br" />
                    </div>
                  </div>
                </div>

                <div className="tf-mock-dock tf-mock-right" aria-hidden="true">
                  <span className="tf-mock-heading">Inspector</span>
                  <div className="tf-mock-group">
                    <span className="tf-mock-label">Transform</span>
                    <div className="tf-mock-kv-grid tf-mono tf-tabular">
                      <div className="tf-mock-kv"><span className="tf-vermilion-txt">X</span> 0</div>
                      <div className="tf-mock-kv"><span className="tf-teal">Y</span> -3</div>
                    </div>
                  </div>
                  <div className="tf-mock-group">
                    <span className="tf-mock-label">Collider Layers</span>
                    <div className="tf-mock-chips">
                      <span className="tf-layer-chip">Default</span>
                      <span className="tf-layer-chip">Ground</span>
                      <span className="tf-layer-chip">Player</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'physics' && (
              <div role="tabpanel" id="panel-physics" aria-labelledby="tab-physics" className="tf-panel-split">
                <div className="tf-panel-copy tf-panel-copy-left">
                  <Grid size={32} strokeWidth={1.5} className="tf-sky" aria-hidden="true" />
                  <h2>Layer-filtered 2D colliders &amp; raycasts</h2>
                  <p>
                    Configure trigger zones, match collider bounds to sprites, and attach visual raycast sensors. Filter hits across named layers directly in the Inspector.
                  </p>
                  <Link to="/docs/comp-raycast" className="tf-inline-link">
                    <span>Read Raycast guide</span>
                    <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </div>
                <div className="tf-panel-spec-card" aria-hidden="true">
                  <span className="tf-mock-heading">Physics Matrix</span>
                  <div className="tf-matrix-row">
                    <span>Player → Ground</span>
                    <span className="tf-mono tf-teal">Solid</span>
                  </div>
                  <div className="tf-matrix-row">
                    <span>Bullet → Enemy</span>
                    <span className="tf-mono tf-vermilion-txt">Trigger</span>
                  </div>
                  <div className="tf-matrix-row">
                    <span>GroundRay (0, -0.65)</span>
                    <span className="tf-mono tf-sky">Ground</span>
                  </div>
                  <div className="tf-matrix-row">
                    <span>Gravity / Damping</span>
                    <span className="tf-mono tf-muted">-24.0 / 0.12</span>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'scripting' && (
              <div role="tabpanel" id="panel-scripting" aria-labelledby="tab-scripting" className="tf-panel-center">
                <pre className="tf-code-block tf-mono">
                  <code>{PYTHON_SNIPPET}</code>
                </pre>
              </div>
            )}

            {activeTab === 'playtest' && (
              <div role="tabpanel" id="panel-playtest" aria-labelledby="tab-playtest" className="tf-panel-split">
                <div className="tf-panel-copy tf-panel-copy-left">
                  <Radio size={32} strokeWidth={1.5} className="tf-teal" aria-hidden="true" />
                  <h2>Dedicated sandboxed UDP rooms in one click</h2>
                  <p>
                    Every project runs inside an isolated C++17 server sandbox with 60 Hz physics. Share the room join code and watch live updates while teammates play.
                  </p>
                  <Link to={editorPath} className="tf-inline-link">
                    <span>Launch a room</span>
                    <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                </div>
                <div className="tf-panel-spec-card" aria-hidden="true">
                  <span className="tf-mock-heading">Live Server Telemetry</span>
                  <div className="tf-matrix-row">
                    <span>Room Status</span>
                    <span className="tf-mono tf-teal">Running</span>
                  </div>
                  <div className="tf-matrix-row">
                    <span>Join Endpoint</span>
                    <span className="tf-mono tf-sky">UDP 7777</span>
                  </div>
                  <div className="tf-matrix-row">
                    <span>Live Watch Stream</span>
                    <span className="tf-mono tf-muted">10 Hz delta</span>
                  </div>
                  <div className="tf-matrix-row">
                    <span>Script Sandbox</span>
                    <span className="tf-mono tf-vermilion-txt">Watchdog ON</span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Compact Technical Spec Strip */}
          <dl className="tf-specs-strip" aria-label="Engine technical specifications">
            {ENGINE_SPECS.map((spec) => (
              <div key={spec.label} className="tf-spec-item">
                <dt className="tf-spec-label">{spec.label}</dt>
                <dd className={`tf-spec-val tf-mono tf-tabular tf-tone-${spec.tone}`}>{spec.value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Capabilities (6-card Studio Grid) */}
        <section id="capabilities" className="tf-container tf-section">
          <div className="tf-section-head">
            <h2>Everything required to ship 2D multiplayer worlds</h2>
            <p>Author scenes, script server logic in Python, and launch isolated rooms from one studio.</p>
          </div>

          <div className="tf-cap-grid">
            {CAPABILITIES.map((cap) => {
              const Icon = cap.icon;
              return (
                <article key={cap.title} className="tf-card-elevated">
                  <header className="tf-card-head">
                    <Icon size={22} strokeWidth={1.5} className={`tf-tone-${cap.tone}`} aria-hidden="true" />
                    <h3>{cap.title}</h3>
                    <span className="tf-card-sub">{cap.subtitle}</span>
                  </header>
                  <p className="tf-card-desc">{cap.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* 3-Step Workflow Section */}
        <section id="workflow" className="tf-band">
          <div className="tf-container tf-section tf-band-inner">
            <div className="tf-section-head">
              <h2>From blank scene to live multiplayer room</h2>
              <p>A fast loop built for solo developers and small teams iterating together.</p>
            </div>

            <ol className="tf-workflow-grid">
              {WORKFLOW_STEPS.map((item) => (
                <li key={item.step} className="tf-workflow-card">
                  <span className={`tf-step-num tf-mono tf-tone-${item.tone}`}>{item.step}</span>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                  <span className="tf-workflow-foot tf-mono">{item.detail}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Architecture & Built-in Components Split */}
        <section id="architecture" className="tf-container tf-section">
          <div className="tf-arch-grid">
            <div className="tf-arch-col">
              <div className="tf-section-head">
                <h2>Built for real multiplayer hosting</h2>
                <p>No local compilers, port forwarding, or separate game server deployments.</p>
              </div>

              <div className="tf-pillar-list">
                {RUNTIME_PILLARS.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <article key={pillar.title} className="tf-pillar-item">
                      <span className="tf-pillar-icon">
                        <Icon size={18} strokeWidth={1.5} className="tf-teal" aria-hidden="true" />
                      </span>
                      <div>
                        <h3>{pillar.title}</h3>
                        <p>{pillar.desc}</p>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>

            <div className="tf-arch-col">
              <div className="tf-section-head">
                <h2>Built-in component kit</h2>
                <p>Jump straight into live documentation for every component and Python API.</p>
              </div>

              <div className="tf-comp-list">
                {COMPONENT_DOCS.map((comp) => (
                  <Link key={comp.to} to={comp.to} className="tf-comp-row">
                    <div>
                      <h3>{comp.name}</h3>
                      <p>{comp.desc}</p>
                    </div>
                    <ArrowUpRight size={16} strokeWidth={1.5} className="tf-tpl-arrow" aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Starter Templates */}
        <section id="templates" className="tf-container tf-section">
          <div className="tf-section-head">
            <h2>Start from a playable template</h2>
            <p>Pick a genre preset to launch a pre-wired scene with scripts, sprites, and camera ready.</p>
          </div>

          <div className="tf-tpl-grid">
            {TEMPLATES.map((tpl) => {
              const Icon = tpl.icon;
              return (
                <Link key={tpl.id} to={templatePath(tpl.id)} className="tf-tpl-card">
                  <div className="tf-tpl-head">
                    <span className={`tf-tpl-icon tf-tone-${tpl.tone}`}>
                      <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
                    </span>
                    <ArrowUpRight size={15} strokeWidth={1.5} className="tf-tpl-arrow" aria-hidden="true" />
                  </div>
                  <h3>{tpl.name}</h3>
                  <p>{tpl.desc}</p>
                </Link>
              );
            })}
          </div>
        </section>

        {/* Quick Documentation Guides + Closing Studio CTA */}
        <section className="tf-container tf-section">
          <div className="tf-guides-strip">
            <div className="tf-guides-head">
              <h2>Learn while you build</h2>
              <Link to="/docs" className="tf-inline-link">
                <span>All 28 guides</span>
                <ChevronRight size={14} strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </div>
            <div className="tf-guides-row">
              {QUICK_GUIDES.map((guide) => (
                <Link key={guide.to} to={guide.to} className="tf-guide-chip">
                  <span className="tf-guide-tag tf-mono">{guide.tag}</span>
                  <span className="tf-guide-title">{guide.title}</span>
                  <ArrowUpRight size={14} strokeWidth={1.5} className="tf-tpl-arrow" aria-hidden="true" />
                </Link>
              ))}
            </div>
          </div>

          <div className="tf-cta-banner">
            <div className="tf-vermilion-hairline" aria-hidden="true" />
            <div className="tf-cta-inner">
              <div className="tf-cta-copy">
                <h2>Ready to build your 2D multiplayer game?</h2>
                <p>Open a starter template in the browser or explore the live scripting reference.</p>
              </div>
              <div className="tf-cta-actions">
                <Link to={editorPath} className="tf-btn-primary tf-btn-lg">
                  <Play size={16} strokeWidth={1.75} aria-hidden="true" />
                  <span>Open Editor</span>
                </Link>
                <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer" className="tf-btn-secondary tf-btn-lg">
                  <Download size={16} strokeWidth={1.6} aria-hidden="true" />
                  <span>Download Client</span>
                </a>
                <Link to="/docs" className="tf-btn-subtle tf-btn-lg">
                  <BookOpen size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>Browse Docs</span>
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="tf-footer">
        <div className="tf-container tf-footer-grid">
          <div className="tf-footer-about">
            <div className="tf-footer-brand">
              <BrandMark size={24} />
              <span className="tf-brand-name tf-footer-name">ShawntyEngine</span>
            </div>
            <p className="tf-footer-tagline">
              Browser-based 2D multiplayer game studio with authoritative C++17 physics and Python scripting.
            </p>
          </div>

          <div className="tf-footer-cols">
            <div className="tf-footer-col">
              <h3>Studio</h3>
              <Link to={editorPath}>Open Editor</Link>
              <Link to="/dashboard">Projects</Link>
              <a href="#templates">Starter Templates</a>
            </div>
            <div className="tf-footer-col">
              <h3>Documentation</h3>
              <Link to="/docs">All Guides</Link>
              <Link to="/docs/api-shawnty">Python API</Link>
              <Link to="/docs/comp-collider">Physics &amp; Layers</Link>
            </div>
            <div className="tf-footer-col">
              <h3>Source</h3>
              <a href={RELEASES_URL} target="_blank" rel="noopener noreferrer">Download Native Client</a>
              <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">GitHub Repository</a>
              <a href={`${GITHUB_URL}/issues`} target="_blank" rel="noopener noreferrer">Report an Issue</a>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
