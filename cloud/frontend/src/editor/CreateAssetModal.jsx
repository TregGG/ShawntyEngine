import { useState, useEffect } from 'react';
import { X, Box, Code2, BookmarkPlus, AlertCircle } from 'lucide-react';

const PREFAB_TEMPLATES = [
  {
    id: 'player',
    label: 'Player (Platformer)',
    desc: 'Dynamic body, collider, sprite, and platformer controller',
    build: (name, spriteId) => ({
      version: 1,
      prefab: {
        name,
        category: 'Player',
        components: {
          transform: { position: [0, 0], size: [1, 1], rotation: 0 },
          ...(spriteId ? { sprite: { objectId: spriteId, frameIndex: 0, layer: 'Player' } } : {}),
          collider: { autoBounds: true, isTrigger: false },
          rigidbody: { bodyType: 'Dynamic', drag: 2, useGravity: true, gravityScale: 2, mass: 1, elasticity: 0 },
          controller: { type: 'platformer', speed: 5, jump: 18, freeze: false },
        },
      },
    }),
  },
  {
    id: 'car',
    label: 'Player (2D Car)',
    desc: 'Top-down vehicle with steering, throttle, and tire drift',
    build: (name, spriteId) => ({
      version: 1,
      prefab: {
        name,
        category: 'Player',
        components: {
          transform: { position: [0, 0], size: [0.9, 1.6], rotation: 0 },
          ...(spriteId ? { sprite: { objectId: spriteId, frameIndex: 0, layer: 'Player' } } : {}),
          collider: { autoBounds: true, isTrigger: false },
          rigidbody: { bodyType: 'Dynamic', drag: 0.5, useGravity: false, gravityScale: 0, mass: 1, elasticity: 0.2 },
          controller: { type: 'car', speed: 10, acceleration: 18, turnSpeed: 3.4, grip: 5.5 },
        },
      },
    }),
  },
  {
    id: 'enemy',
    label: 'Physics Object / Enemy',
    desc: 'Dynamic body with gravity and solid collider',
    build: (name, spriteId) => ({
      version: 1,
      prefab: {
        name,
        category: 'Enemy',
        components: {
          transform: { position: [0, 0], size: [1, 1], rotation: 0 },
          ...(spriteId ? { sprite: { objectId: spriteId, frameIndex: 0, layer: 'Foreground' } } : {}),
          collider: { autoBounds: true, isTrigger: false },
          rigidbody: { bodyType: 'Dynamic', drag: 1, useGravity: true, gravityScale: 1, mass: 1, elasticity: 0.1 },
        },
      },
    }),
  },
  {
    id: 'collectible',
    label: 'Collectible / Trigger',
    desc: 'Trigger collider that fires OnTriggerEnter in scripts',
    build: (name, spriteId) => ({
      version: 1,
      prefab: {
        name,
        category: 'Environment',
        components: {
          transform: { position: [0, 0], size: [0.75, 0.75], rotation: 0 },
          ...(spriteId ? { sprite: { objectId: spriteId, frameIndex: 0, layer: 'Foreground' } } : {}),
          collider: { autoBounds: true, isTrigger: true },
        },
      },
    }),
  },
  {
    id: 'platform',
    label: 'Solid Platform',
    desc: 'Static collider and sprite for floors and walls',
    build: (name, spriteId) => ({
      version: 1,
      prefab: {
        name,
        category: 'Environment',
        components: {
          transform: { position: [0, 0], size: [4, 0.75], rotation: 0 },
          ...(spriteId ? { sprite: { objectId: spriteId, frameIndex: 0, layer: 'Background' } } : {}),
          collider: { autoBounds: true, isTrigger: false },
          rigidbody: { bodyType: 'Static' },
        },
      },
    }),
  },
  {
    id: 'empty',
    label: 'Empty Prefab',
    desc: 'Transform only — add your own components',
    build: (name) => ({
      version: 1,
      prefab: {
        name,
        category: 'Environment',
        components: {
          transform: { position: [0, 0], size: [1, 1], rotation: 0 },
        },
      },
    }),
  },
];

const SCRIPT_TEMPLATES = [
  {
    id: 'basic',
    label: 'Basic Script',
    desc: 'OnStart and OnUpdate lifecycle hooks',
    build: (cls) => `import shawnty
from shawnty import Vec2


class ${cls}:
    speed = 5.0

    def OnStart(self, entity, input):
        pass

    def OnUpdate(self, entity, dt, input):
        pass
`,
  },
  {
    id: 'collectible',
    label: 'Collectible Pickup',
    desc: 'Destroys itself when touched by a Player',
    build: (cls) => `import shawnty


class ${cls}:
    points = 10

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player":
            print(f"+{self.points} points!")
            entity.destroy()
`,
  },
  {
    id: 'patrol',
    label: 'Horizontal Patrol',
    desc: 'Oscillates smoothly back and forth',
    build: (cls) => `import math
import shawnty
from shawnty import Vec2


class ${cls}:
    distance = 3.0
    speed = 1.5

    def OnStart(self, entity, input):
        self.origin = entity.position
        self.t = 0.0

    def OnUpdate(self, entity, dt, input):
        self.t += dt
        offset = math.sin(self.t * self.speed) * self.distance
        entity.position = Vec2(self.origin.x + offset, self.origin.y)
`,
  },
  {
    id: 'player_shoot',
    label: 'Player Action / Shooter',
    desc: 'Spawns an Inspector-assigned bullet prefab toward mouse aim',
    build: (cls) => `import shawnty


class ${cls}:
    bullet_prefab: shawnty.Prefab = "bullet"
    bullet_speed = 15.0
    bullet_lifetime = 2.0

    def OnUpdate(self, entity, dt, input):
        if input.is_mouse_pressed(shawnty.MOUSE_LEFT) and self.bullet_prefab:
            direction = (input.get_aim() - entity.position).normalized()
            bullet = shawnty.spawn(self.bullet_prefab, entity.position + direction * 1.2)
            rb = bullet.get_rigidbody()
            if rb:
                rb.velocity = direction * self.bullet_speed
            shawnty.after(self.bullet_lifetime, bullet.destroy)
`,
  },
  {
    id: 'nitro',
    label: 'Nitro Speed Boost',
    desc: 'Hold Shift to boost controller speed & acceleration',
    build: (cls) => `import shawnty


class ${cls}:
    boost_speed = 16.0
    boost_accel = 28.0

    def OnStart(self, entity, input):
        ctrl = entity.get_controller()
        self.base_speed = ctrl.speed if ctrl else 10.0
        self.base_accel = ctrl.acceleration if ctrl else 18.0

    def OnUpdate(self, entity, dt, input):
        ctrl = entity.get_controller()
        if not ctrl:
            return
        if input.is_key_down(shawnty.KEY_SHIFT):
            ctrl.speed = self.boost_speed
            ctrl.acceleration = self.boost_accel
        else:
            ctrl.speed = self.base_speed
            ctrl.acceleration = self.base_accel
`,
  },
  {
    id: 'scene_portal',
    label: 'Scene Portal Trigger',
    desc: 'Loads another scene when a Player enters',
    build: (cls) => `import shawnty


class ${cls}:
    # @export_enum(scenes) next_scene
    next_scene = "scenes/main.scene"

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player" and self.next_scene:
            shawnty.change_scene(self.next_scene)
`,
  },
];

function toClassName(raw) {
  return (
    raw
      .replace(/\.py$/i, '')
      .replace(/[^A-Za-z0-9_]+/g, ' ')
      .trim()
      .replace(/\b\w/g, (m) => m.toUpperCase())
      .replace(/\s+/g, '') || 'MyScript'
  );
}

export default function CreateAssetModal({
  mode, // null | 'prefab' | 'script' | 'save-prefab'
  defaultName = '',
  defaultSprite = '',
  onClose,
  onSubmit,
}) {
  const [name, setName] = useState(defaultName);
  const [template, setTemplate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!mode) return;
    setName(defaultName);
    setTemplate(mode === 'prefab' ? 'enemy' : mode === 'script' ? 'basic' : '');
    setError(null);
  }, [mode, defaultName]);

  if (!mode) return null;

  const isPrefab = mode === 'prefab';
  const isScript = mode === 'script';
  const isSavePrefab = mode === 'save-prefab';
  const templates = isPrefab ? PREFAB_TEMPLATES : isScript ? SCRIPT_TEMPLATES : [];

  const handleSubmit = async (e) => {
    e.preventDefault();
    const clean = name.trim().replace(/\.(prefab|py)$/i, '');
    if (!clean || !/^[A-Za-z0-9_][A-Za-z0-9_ -]{0,80}$/.test(clean)) {
      setError('Use letters, numbers, underscores, or hyphens (starting with a letter or number).');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (isPrefab) {
        const tpl = PREFAB_TEMPLATES.find((t) => t.id === template) || PREFAB_TEMPLATES[0];
        const displayName = clean.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
        const json = tpl.build(displayName, defaultSprite);
        await onSubmit({ name: clean, content: JSON.stringify(json, null, 2) });
      } else if (isScript) {
        const fileName = `${clean}.py`;
        const className = toClassName(clean);
        const tpl = SCRIPT_TEMPLATES.find((t) => t.id === template) || SCRIPT_TEMPLATES[0];
        await onSubmit({ name: fileName, className, content: tpl.build(className) });
      } else {
        await onSubmit({ name: clean });
      }
      onClose();
    } catch (err) {
      setError(err.message || 'Could not create asset.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="ed-modal-backdrop" onClick={onClose}>
      <div className="ed-modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="ed-modal-header">
          <div className="ed-modal-title-row">
            {isScript ? <Code2 size={16} className="ed-accent-icon" /> : isSavePrefab ? <BookmarkPlus size={16} className="ed-accent-icon" /> : <Box size={16} className="ed-accent-icon" />}
            <h2>
              {isPrefab ? 'Create Prefab' : isScript ? 'Create Python Script' : 'Save Entity as Prefab'}
            </h2>
          </div>
          <button type="button" className="ed-btn ed-btn-ghost ed-btn-icon" onClick={onClose} aria-label="Close dialog">
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="ed-modal-body">
          <label className="ed-field">
            <span className="ed-field-label">Name</span>
            <input
              className="ed-input"
              placeholder={isScript ? 'coin_pickup' : 'crate'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
            />
          </label>

          {templates.length > 0 && (
            <div className="ed-template-grid" role="radiogroup" aria-label="Starting template">
              {templates.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={template === t.id}
                  className={`ed-template-card ${template === t.id ? 'is-selected' : ''}`}
                  onClick={() => setTemplate(t.id)}
                >
                  <span className="ed-template-title">{t.label}</span>
                  <span className="ed-template-desc">{t.desc}</span>
                </button>
              ))}
            </div>
          )}

          {error && (
            <div className="ed-banner is-error" role="alert">
              <AlertCircle size={14} />
              <span>{error}</span>
            </div>
          )}

          <div className="ed-modal-footer">
            <button type="button" className="ed-btn ed-btn-ghost ed-btn-sm" onClick={onClose}>Cancel</button>
            <button type="submit" className="ed-btn ed-btn-primary ed-btn-sm" disabled={submitting}>
              {submitting ? 'Creating...' : isSavePrefab ? 'Save Prefab' : 'Create'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
