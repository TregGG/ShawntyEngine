// Single-source Godot-style documentation registry for ShawntyEngine Cloud.
// Powers: F1 Live Help Drawer, Inspector '?' buttons & tooltips, CodeMirror hover/F1/Ctrl+Click docs,
// Ctrl+K Command Palette doc entries, and the standalone /docs reference page.

export const DOC_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'component', label: 'Components' },
  { id: 'class', label: 'Python API' },
  { id: 'guide', label: 'Recipes' },
];

export const DOCS_ENTRIES = [
  // =========================================================================
  // COMPONENTS (Inspector <-> Python mapping)
  // =========================================================================
  {
    id: 'comp-transform',
    category: 'component',
    title: 'Transform',
    subtitle: 'Position, size, and rotation in 2D world space',
    summary: 'Every entity in a scene has a Transform that controls where it sits, how large it is, and how it is rotated. Coordinates use world units where +X points right and +Y points up. Every vector property (Position, Size, Local Offset) is a Vec2 made of two numbers: .x and .y.',
    seeAlso: ['api-transform', 'api-vec2', 'comp-controller'],
    properties: [
      {
        name: 'Position',
        py: 'entity.position / tr.position',
        type: 'Vec2',
        desc: 'The world-space center of the entity in scene units. Move an entity left/right by changing X, or up/down by changing Y.',
        parts: [
          { name: '.x', desc: 'Horizontal position (+X is right, -X is left)' },
          { name: '.y', desc: 'Vertical position (+Y is up, -Y is down)' },
        ],
        note: 'Reading entity.position returns a copy of the Vec2. Writing entity.position.x = 5 will NOT move the entity — always assign a new Vec2 back when updating only X or only Y.',
        example: `from shawnty import Vec2

# Read the whole position or just one part
pos = entity.position
x_only = entity.position.x
y_only = entity.position.y

# Set both X and Y at once
entity.position = Vec2(4.0, 2.5)

# Modify ONLY X while keeping Y unchanged
pos = entity.position
entity.position = Vec2(pos.x + 3.0 * dt, pos.y)

# Modify ONLY Y while keeping X unchanged
entity.position = Vec2(pos.x, 1.0)`,
      },
      {
        name: 'Size',
        py: 'tr.size',
        type: 'Vec2',
        desc: 'Width and height of the entity in world units. Controls how big the sprite renders and (when Match Size is on) how big the Collider box is.',
        parts: [
          { name: '.x', desc: 'Width of the entity in world units' },
          { name: '.y', desc: 'Height of the entity in world units' },
        ],
        note: 'Like Position, tr.size returns a Vec2 copy. Reassign tr.size with a new Vec2 to change width or height alone.',
        example: `from shawnty import Vec2

tr = entity.get_transform()
if tr:
    # Read width and height separately
    width = tr.size.x
    height = tr.size.y

    # Double ONLY the width, keep height the same
    tr.size = Vec2(width * 2.0, height)

    # Set both width and height together
    tr.size = Vec2(2.0, 1.5)`,
      },
      {
        name: 'Rotation',
        py: 'tr.rotation',
        type: 'float (rad)',
        desc: 'Counter-clockwise angle around the entity center. Positive values rotate counter-clockwise; negative values rotate clockwise.',
        note: 'The Inspector displays degrees (0°–360°), while Python reads and writes radians. Use math.radians(deg) and math.degrees(rad) to convert.',
        example: `import math

tr = entity.get_transform()
if tr:
    # Read current angle in degrees
    angle_deg = math.degrees(tr.rotation)

    # Set an exact angle (90 degrees counter-clockwise)
    tr.rotation = math.radians(90)

    # Spin continuously every frame
    tr.rotation += 2.0 * dt`,
      },
      {
        name: 'Local Offset',
        py: 'tr.local_position',
        type: 'Vec2',
        desc: 'Offset from the parent entity when this entity is nested inside another in the Hierarchy (for example, a weapon held by a player).',
        parts: [
          { name: '.x', desc: 'Horizontal offset relative to the parent' },
          { name: '.y', desc: 'Vertical offset relative to the parent' },
        ],
        note: 'If the entity has no parent, edit entity.position instead. Reassign a new Vec2 to change only .x or .y.',
        example: `from shawnty import Vec2

tr = entity.get_transform()
if tr:
    # Flip a child weapon to the left or right side of its parent
    off = tr.local_position
    tr.local_position = Vec2(-abs(off.x), off.y)`,
      },
    ],
    examples: [
      {
        title: 'Move horizontally and spin an entity in Python',
        code: `from shawnty import Vec2

class Spinner:
    speed = 2.0
    move_x = 1.5

    def OnUpdate(self, entity, dt, input):
        tr = entity.get_transform()
        if tr:
            tr.rotation += self.speed * dt
        pos = entity.position
        entity.position = Vec2(pos.x + self.move_x * dt, pos.y)`,
      },
    ],
  },
  {
    id: 'comp-sprite',
    category: 'component',
    title: 'Sprite',
    subtitle: '2D textured visual rendered from a spritesheet',
    summary: 'Draws a 2D image or a single frame from a sliced spritesheet. Use the Edit Sheet button in the Inspector to slice multi-frame sheets or create animation clips. Change Sprite properties in Python to swap outfits, damage states, or draw order at runtime.',
    seeAlso: ['comp-animator', 'api-sprite'],
    properties: [
      {
        name: 'Sprite Asset',
        py: 'sprite.object_id',
        type: 'str',
        desc: 'Name of the Sprite asset (from your Assets drawer) currently rendered by this entity.',
        example: `sp = entity.get_sprite()
if sp:
    current = sp.object_id       # Read active sprite name
    sp.object_id = "chest_open"  # Swap to another sprite asset`,
      },
      {
        name: 'Frame',
        py: 'sprite.frame',
        type: 'int',
        desc: '0-based frame index inside the spritesheet (0 is the first frame, 1 is the second, and so on).',
        note: 'If an Animator component is actively playing a clip, it will overwrite sprite.frame each tick — call anim.stop() first if you want manual frame control.',
        example: `sp = entity.get_sprite()
if sp:
    sp.frame = 0                 # Reset to first frame
    sp.frame = (sp.frame + 1) % 4  # Cycle frames 0..3`,
      },
      {
        name: 'Layer',
        py: 'sprite.layer',
        type: 'str',
        desc: 'Visual draw order controlling which sprites appear in front of others.',
        parts: [
          { name: '"Background"', desc: 'Drawn furthest back (skies, walls, backdrops)' },
          { name: '"Foreground"', desc: 'Standard world props and platforms' },
          { name: '"Player"', desc: 'Characters and interactive actors' },
          { name: '"UI"', desc: 'Drawn on top of world sprites' },
        ],
        note: 'Visual sorting only — this does NOT affect physics collisions. Use Collider → Physics Layer for collision filtering.',
        example: `sp = entity.get_sprite()
if sp:
    sp.layer = "Foreground"  # Move in front of Background sprites`,
      },
    ],
    examples: [
      {
        title: 'Swap sprite frame and bring to front when touched',
        code: `class Switch:
    def OnTriggerEnter(self, entity, other, input):
        sp = entity.get_sprite()
        if sp:
            sp.frame = 1
            sp.layer = "Foreground"`,
      },
    ],
  },
  {
    id: 'comp-collider',
    category: 'component',
    title: 'Collider',
    subtitle: '2D solid box or trigger hitbox with 32-bit Physics Layers',
    summary: 'Defines the physical hitbox of an entity. Solid colliders block movement and fire OnCollisionEnter/Exit. Trigger colliders let objects pass through while firing OnTriggerEnter/Exit (great for coins, checkpoints, and damage zones). Use Physics Layers to control exactly which groups collide.',
    seeAlso: ['comp-rigidbody', 'comp-raycast', 'api-collider', 'guide-raycast'],
    properties: [
      {
        name: 'Is Trigger',
        py: 'col.is_trigger',
        type: 'bool',
        desc: 'Switches between a solid blocking wall (False) and a pass-through sensor zone (True).',
        example: `col = entity.get_collider()
if col:
    col.is_trigger = True   # Turn solid door into pass-through zone
    col.is_trigger = False  # Make it solid again`,
      },
      {
        name: 'Match Size',
        py: 'autoBounds',
        type: 'bool',
        desc: 'Inspector option that keeps the collider box automatically matched to Transform Size. Uncheck or click Edit Collider Bounds to drag a tighter custom hitbox in the Viewport.',
        note: 'Configured in the Inspector (not modified at runtime in Python). Resize Transform tr.size if Match Size is enabled.',
      },
      {
        name: 'Physics Layer',
        py: 'col.layer',
        type: 'int (0-31)',
        desc: 'The single layer slot (0 to 31) that this collider belongs to. Rename layers in Project Settings → Physics Collision Layers.',
        parts: [
          { name: '0', desc: 'Default' },
          { name: '1', desc: 'Ground' },
          { name: '2', desc: 'Player' },
          { name: '3', desc: 'Enemy' },
          { name: '4', desc: 'Projectile' },
        ],
        example: `col = entity.get_collider()
if col:
    current_layer = col.layer
    col.layer = 4  # Move collider onto Projectile layer`,
      },
      {
        name: 'Collides With',
        py: 'col.layer_mask',
        type: 'int (32-bit bitmask)',
        desc: 'Bitmask choosing which Physics Layers this collider can hit. Layer i corresponds to bit (1 << i). Two colliders interact only when each includes the other in its mask.',
        parts: [
          { name: '1 << i', desc: 'Bit value for layer i (e.g. layer 1 = 2, layer 3 = 8)' },
          { name: '0xFFFFFFFF', desc: 'All 32 layers enabled' },
        ],
        example: `col = entity.get_collider()
if col:
    # Check if layer 3 (Enemy) is enabled
    hits_enemies = bool(col.layer_mask & (1 << 3))

    # Disable ONLY layer 3 (e.g. temporary invincibility)
    col.layer_mask &= ~(1 << 3)

    # Enable ONLY layer 3 again
    col.layer_mask |= (1 << 3)

    # Collide ONLY with layer 1 (Ground) and layer 2 (Player)
    col.layer_mask = (1 << 1) | (1 << 2)`,
      },
    ],
    examples: [
      {
        title: 'Collectible coin using a Trigger Collider',
        code: `class Coin:
    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player":
            print(f"{other.get_name()} collected coin!")
            entity.destroy()`,
      },
    ],
  },
  {
    id: 'comp-rigidbody',
    category: 'component',
    title: 'RigidBody',
    subtitle: 'Physics simulation body (Static, Dynamic, or Kinematic)',
    summary: 'Gives an entity motion, gravity, friction, and bounce under the 60 Hz physics engine. Pair it with a Collider so it can land on floors or bump into walls.',
    seeAlso: ['comp-collider', 'comp-controller', 'api-rigidbody'],
    properties: [
      {
        name: 'Body Type',
        py: 'bodyType (Inspector)',
        type: 'Static | Dynamic | Kinematic',
        desc: 'Chooses how the physics engine treats this body.',
        parts: [
          { name: 'Static', desc: 'Never moves (floors, walls, terrain)' },
          { name: 'Dynamic', desc: 'Affected by gravity, velocity, forces, and collisions (players, crates)' },
          { name: 'Kinematic', desc: 'Moved directly by scripts/velocity without physics pushing it (moving platforms, bullets)' },
        ],
      },
      {
        name: 'Use Gravity',
        py: 'rb.use_gravity',
        type: 'bool',
        desc: 'Turns downward world gravity (-9.81 × Gravity Scale) on or off for this body. Disable it for top-down shooters, cars, or space games.',
        example: `rb = entity.get_rigidbody()
if rb:
    rb.use_gravity = False  # Enter zero-gravity / flying mode`,
      },
      {
        name: 'Gravity Scale',
        py: 'rb.gravity_scale',
        type: 'float',
        desc: 'Multiplies world gravity (-9.81 u/s²). Use 2.0 for heavier platformer jumps, 0.3 for moon physics, or negative values to fall upward.',
        example: `rb = entity.get_rigidbody()
if rb:
    rb.gravity_scale = 0.4   # Low-gravity moon jump
    rb.gravity_scale = -1.0  # Flip gravity upside down`,
      },
      {
        name: 'Mass',
        py: 'rb.mass',
        type: 'float',
        desc: 'How heavy the body is. Heavier bodies accelerate slower from add_force() and apply_impulse().',
        example: `rb = entity.get_rigidbody()
if rb:
    rb.mass = 2.5  # Make crate heavier to push`,
      },
      {
        name: 'Linear Damping',
        py: 'rb.drag / rb.damping',
        type: 'float',
        desc: 'Smooth air/ground drag that slows velocity down over time. Higher values stop faster; 0 glides forever like ice.',
        example: `rb = entity.get_rigidbody()
if rb:
    rb.damping = 0.2  # Slippery ice surface
    rb.damping = 5.0  # Thick mud`,
      },
      {
        name: 'Bounce',
        py: 'rb.elasticity',
        type: 'float (0-1)',
        desc: 'How much speed is kept after bouncing off a solid surface (0.0 = dead stop, 1.0 = full elastic bounce).',
        example: `rb = entity.get_rigidbody()
if rb:
    rb.elasticity = 0.85  # Bouncy rubber ball`,
      },
    ],
    examples: [
      {
        title: 'Launch a Dynamic entity upward without changing horizontal speed',
        code: `from shawnty import Vec2

rb = entity.get_rigidbody()
if rb:
    # Instant upward kick (adds to current velocity)
    rb.apply_impulse(Vec2(0.0, 14.0))

    # Or overwrite ONLY vertical velocity while preserving horizontal speed
    v = rb.velocity
    rb.velocity = Vec2(v.x, 12.0)`,
      },
    ],
  },
  {
    id: 'comp-effector',
    category: 'component',
    title: 'Physics Effector',
    subtitle: '0ms client-predicted bounce pads, boost strips, wind zones, gravity wells, and surface modifiers',
    summary: 'Attach a Physics Effector alongside a Collider (usually a Trigger) to create instant, lag-free physics zones. Because effectors run identically in C++ on both the server and client, players feel zero rollback or rubber-banding on trampolines, speed pads, conveyors, and gravity fields — and Python scripts can still spawn, aim, toggle, or scale them dynamically at runtime.',
    seeAlso: ['comp-collider', 'comp-rigidbody', 'api-effector'],
    properties: [
      {
        name: 'Mode',
        py: 'eff.mode',
        type: '"bounce" | "impulse" | "force" | "radial" | "surface"',
        desc: 'Selects the physics behavior applied to any overlapping Dynamic RigidBody.',
        parts: [
          { name: 'bounce', desc: 'Sets velocity along Direction to Strength (trampoline / spring / wall bumper)' },
          { name: 'impulse', desc: 'Rapidly accelerates velocity along Direction up to Strength (nitro strip / boost pad)' },
          { name: 'force', desc: 'Applies continuous acceleration Strength * dt along Direction (wind tunnel / conveyor / updraft)' },
          { name: 'radial', desc: 'Pushes outward (strength > 0, repulsor) or pulls inward (strength < 0, black hole / gravity well)' },
          { name: 'surface', desc: 'Multiplies speed smoothly while inside (< 1 slows like mud/water, > 1 speeds up like ice/turbo)' },
        ],
      },
      {
        name: 'Direction',
        py: 'eff.direction',
        type: 'Vec2',
        desc: 'World-space push vector used by bounce, impulse, and force modes (normalized automatically).',
        parts: [
          { name: '.x', desc: 'Horizontal push direction (+1 right, -1 left)' },
          { name: '.y', desc: 'Vertical push direction (+1 up, -1 down)' },
        ],
        example: `from shawnty import Vec2
eff = entity.get_effector()
if eff:
    eff.direction = Vec2(0.5, 1.0)  # Launch diagonally up-right`,
      },
      {
        name: 'Strength',
        py: 'eff.strength',
        type: 'float',
        desc: 'Target launch velocity (bounce/impulse), acceleration in u/s² (force/radial), or speed multiplier (surface).',
        example: `eff = entity.get_effector()
if eff:
    eff.strength = 26.0  # Super-charged trampoline`,
      },
      {
        name: 'Preserve Side Velocity',
        py: 'eff.preserve_perpendicular',
        type: 'bool',
        desc: 'In Bounce mode, keeps velocity perpendicular to Direction (e.g. horizontal movement on an upward trampoline). Uncheck to snap velocity strictly along Direction.',
        example: `eff = entity.get_effector()
if eff:
    eff.preserve_perpendicular = False  # Fixed launch cannon angle`,
      },
      {
        name: 'Affects Layers',
        py: 'eff.layer_mask',
        type: 'int (32-bit bitmask)',
        desc: 'Only affects bodies whose Collider Physics Layer is included in this bitmask. Layer i corresponds to bit (1 << i).',
        parts: [
          { name: '1 << i', desc: 'Single Physics Layer bit (e.g. Player layer = 1 << 2)' },
          { name: '0xFFFFFFFF', desc: 'Affects all 32 layers' },
        ],
        example: `eff = entity.get_effector()
if eff:
    # Affect ONLY layer 2 (Player) and layer 4 (Projectile)
    eff.layer_mask = (1 << 2) | (1 << 4)`,
      },
    ],
    examples: [
      {
        title: 'Spawn a temporary 0ms predicted gravity well from Python',
        code: `import shawnty
from shawnty import Vec2

class GravityGun:
    def OnUpdate(self, entity, dt, input):
        if input.is_key_pressed(shawnty.KEY_E):
            well = shawnty.create_entity(
                "GravityWell",
                position=entity.position + Vec2(3.0, 0.0),
                size=Vec2(4.0, 4.0),
                collider="trigger",
            )
            well.add_effector(mode="radial", strength=-35.0)
            shawnty.after(3.0, lambda: well.is_alive() and well.destroy())`,
      },
    ],
  },
  {
    id: 'comp-mover',
    category: 'component',
    title: 'Path Mover',
    subtitle: '0ms tick-deterministic moving platforms, doors, and orbiting hazards with automatic player carrying',
    summary: 'Attach a Path Mover to any platform, door, or hazard to animate it deterministically from the exact server tick on both server and client. Players standing on a moving platform are carried automatically without sliding or edge-fall desync, and Python scripts can still toggle, speed up, or re-target the path live.',
    seeAlso: ['comp-collider', 'comp-effector', 'api-mover'],
    properties: [
      {
        name: 'Mode',
        py: 'mv.mode',
        type: '"pingpong" | "linear" | "orbit"',
        desc: 'Selects the deterministic motion path around the entity’s starting position (Anchor).',
        parts: [
          { name: 'pingpong', desc: 'Smooth sine-wave oscillation between anchor - offset and anchor + offset' },
          { name: 'linear', desc: 'Constant-speed back-and-forth motion between anchor - offset and anchor + offset' },
          { name: 'orbit', desc: 'Circular or elliptical orbit around anchor using offset as (radiusX, radiusY)' },
        ],
      },
      {
        name: 'Travel Offset',
        py: 'mv.offset',
        type: 'Vec2',
        desc: 'How far the entity travels from its starting Anchor position along X and Y.',
        parts: [
          { name: '.x', desc: 'Horizontal travel amplitude (or horizontal orbit radius)' },
          { name: '.y', desc: 'Vertical travel amplitude (or vertical orbit radius)' },
        ],
        example: `from shawnty import Vec2
mv = entity.get_mover()
if mv:
    mv.offset = Vec2(0.0, 3.5)  # Switch to a vertical elevator`,
      },
      {
        name: 'Speed',
        py: 'mv.speed',
        type: 'float',
        desc: 'Oscillation speed in radians/sec (higher = faster cycles).',
      },
      {
        name: 'Phase (rad)',
        py: 'mv.phase',
        type: 'float',
        desc: 'Starting phase offset in radians (use 3.14159 to start two platforms out of sync).',
      },
      {
        name: 'Spin Speed',
        py: 'mv.spin_speed',
        type: 'float',
        desc: 'Optional continuous rotation speed in radians/sec (great for spinning saws or asteroids).',
      },
      {
        name: 'Carry Players on Top',
        py: 'mv.carry_bodies',
        type: 'bool',
        desc: 'Automatically moves Dynamic bodies standing on top of this solid platform by the exact platform delta each tick.',
      },
    ],
    examples: [
      {
        title: 'Toggle a bridge mover with a switch in Python',
        code: `import shawnty

class BridgeSwitch:
    bridge: shawnty.Entity = "Moving Platform"

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        target = shawnty.find(self.bridge)
        if target:
            mv = target.get_mover()
            if mv:
                mv.enabled = not mv.enabled`,
      },
    ],
  },
  {
    id: 'comp-audio',
    category: 'component',
    title: 'Audio Source',
    subtitle: 'Play sound effects (.wav, .mp3, .flac) and looping background music on clients',
    summary: 'Attach an Audio Source to any entity for looping background music, ambient world audio, or entity-linked sound effects. Upload .wav, .mp3, or .flac clips into the Audio folder, preview them right in the browser, or trigger synced audio anytime from Python via shawnty.play_sound() and shawnty.play_music().',
    seeAlso: ['api-shawnty', 'api-entity'],
    properties: [
      { name: 'Clip', py: 'src.clip', type: 'str', desc: 'Audio filename or stem from the project Audio folder (e.g. "coin" or "bgm.mp3").' },
      { name: 'Bus', py: 'src.bus', type: '"sfx" | "music"', desc: 'Routes volume through the client Pause Menu SFX or Music slider.' },
      { name: 'Volume', py: 'src.volume', type: 'float (0..2)', desc: 'Relative gain for this clip.' },
      { name: 'Pitch', py: 'src.pitch', type: 'float (0.25..4)', desc: 'Playback speed & pitch multiplier (great for slight random pitch variation on hits/coins).' },
      { name: 'Play On Start', py: 'playOnStart', type: 'bool', desc: 'Starts automatically on clients when the scene loads.' },
      { name: 'Loop', py: 'src.loop', type: 'bool', desc: 'Continuously repeats music or ambient audio.' },
      { name: 'Spatial (Distance)', py: 'src.spatial', type: 'bool', desc: 'Attenuates SFX smoothly as the entity moves farther from the camera up to Max Distance.' },
    ],
    examples: [
      {
        title: 'Play sound effects and background music from Python',
        code: `import shawnty

class Coin:
    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player":
            # Play spatially at the coin's world position for all players
            shawnty.play_sound("coin", volume=0.8, pitch=1.05, entity=entity)

class MusicManager:
    def OnStart(self, entity, input):
        shawnty.play_music("theme", volume=0.55, loop=True)`,
      },
    ],
  },
  {
    id: 'comp-particles',
    category: 'component',
    title: 'Particle Emitter',
    subtitle: '0ms client-side 2D particles (sparks, fire, smoke, trails, explosions)',
    summary: 'Simulates and renders smooth GPU-batched 2D particles directly on every client with zero server physics cost. Choose a built-in preset (Sparks, Fire, Smoke, Coin Glow, Nitro, Snow) in the Inspector, preview live in the viewport, or fire synchronized bursts from Python via entity.burst_particles() and shawnty.emit_particles().',
    seeAlso: ['api-particles', 'api-shawnty', 'comp-audio'],
    properties: [
      { name: 'Shape', py: 'pt.shape', type: '"circle" | "square" | "spark"', desc: 'Soft glowing disc, crisp retro pixel quad, or sharp diamond spark.' },
      { name: 'Emitting', py: 'pt.emitting', type: 'bool', desc: 'Continuously emit at Emit Rate when checked; uncheck for burst-only effects (like explosions).' },
      { name: 'Additive Glow', py: 'pt.additive', type: 'bool', desc: 'Additive blending makes fire, lasers, and magic glow brightly; uncheck for solid dust or smoke.' },
      { name: 'Emit Rate (/s)', py: 'pt.emit_rate', type: 'float (0..240)', desc: 'Continuous particles spawned per second.' },
      { name: 'Burst Count', py: 'pt.burst_count', type: 'int (1..256)', desc: 'Default number of particles spawned on Burst On Start or entity.burst_particles().' },
      { name: 'Angle / Spread (°)', py: 'pt.angle / pt.spread', type: 'float', desc: 'Center emission angle (90° = up, 0° = right) and cone width (360° = full radial burst).' },
      { name: 'Speed / Lifetime', py: 'speedMin..Max / lifetimeMin..Max', type: 'float', desc: 'Randomized launch speed (world units/sec) and lifespan (seconds) per particle.' },
      { name: 'Size / Color Start → End', py: 'sizeStart..End / colorStart..End', type: 'float / RGBA', desc: 'Each particle smoothly interpolates size and RGBA color over its lifetime.' },
      { name: 'Gravity & Drag', py: 'pt.gravity / drag', type: 'float', desc: 'Vertical acceleration (negative falls down, positive rises like fire/smoke) and air resistance.' },
    ],
    examples: [
      {
        title: 'Trigger a one-liner particle burst on coin pickup or explosion',
        code: `import shawnty

class Coin:
    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player":
            shawnty.emit_particles(
                entity.position,
                count=18,
                color=(1.0, 0.9, 0.35, 1.0),
                color_end=(1.0, 0.45, 0.1, 0.0),
                speed=4.2,
                spread=360.0,
                shape="spark",
            )
            shawnty.play_sound("coin", volume=0.75, entity=entity)`,
      },
      {
        title: 'Trigger an attached Particle Emitter component from Python',
        code: `class Thruster:
    def OnUpdate(self, entity, dt, input):
        if input.is_key_pressed(shawnty.KEY_SPACE):
            entity.burst_particles(24)`,
      },
    ],
  },
  {
    id: 'comp-parallax',
    category: 'component',
    title: 'Parallax Background',
    subtitle: 'Depth-layered camera-relative scrolling & infinite seamless tiling',
    summary: 'Turns any Background sprite entity into a depth-scrolling parallax layer. Factor 0 pins the layer to the camera (skybox), 0.2–0.6 feels distant (mountains, clouds, nebula), and 1.0 moves at normal world speed. Enable Repeat X / Y for infinite seamless tiling across any map size.',
    seeAlso: ['api-parallax', 'comp-camera-spawn', 'comp-sprite'],
    properties: [
      { name: 'Scroll Factor', py: 'px.factor', type: 'Vec2', desc: 'Parallax scroll multiplier per axis relative to the camera (0 = pinned to screen, 0.5 = half speed, 1.0 = world speed).' },
      { name: 'Auto Scroll', py: 'px.auto_scroll', type: 'Vec2', desc: 'Continuous world-units/sec drift for clouds, scrolling starfields, or water.' },
      { name: 'Repeat Horizontally / Vertically', py: 'px.repeat_x / px.repeat_y', type: 'bool', desc: 'Seamlessly tiles the sprite across the entire camera viewport in X and/or Y.' },
      { name: 'Sort Order', py: 'px.sort_order', type: 'int', desc: 'Depth tie-breaker within the same layer (negative values render further behind, e.g. -20 sky, -10 mountains).' },
    ],
    examples: [
      {
        title: 'Add a scrolling infinite starfield from Python',
        code: `from shawnty import Vec2

px = entity.add_parallax(
    factor=Vec2(0.3, 0.3),
    repeat_x=True,
    repeat_y=True,
    auto_scroll=Vec2(-0.4, 0.0),
    sort_order=-20,
)`,
      },
    ],
  },
  {
    id: 'comp-light2d',
    category: 'component',
    title: 'Light 2D & Scene Lighting',
    subtitle: 'Real-time GPU point & spotlight shading, flicker, glow halos, and ambient darkness',
    summary: 'Adds dynamic GPU-accelerated 2D point lights and directional spotlights (up to 32 simultaneous lights per frame) plus soft additive volumetric glow halos. Enable 2D Lighting under Main Camera to shade sprites with an ambient darkness color, or call shawnty.set_ambient_light() from Python for day/night cycles and lightning flashes.',
    seeAlso: ['api-light2d', 'api-shawnty', 'comp-camera-spawn'],
    properties: [
      { name: 'Color', py: 'light.color', type: '(r, g, b)', desc: 'Light RGB color in 0..1.' },
      { name: 'Intensity', py: 'light.intensity', type: 'float (0..5)', desc: 'Brightness multiplier contributed inside the light radius.' },
      { name: 'Radius', py: 'light.radius', type: 'float (0.5..50)', desc: 'World-unit reach before attenuation hits zero.' },
      { name: 'Falloff', py: 'light.falloff', type: 'float (0.25..6)', desc: 'Attenuation curve exponent; higher values create a tighter bright core.' },
      { name: 'Inner / Outer Cone (°)', py: 'light.inner_angle / light.outer_angle', type: 'float (1..360)', desc: '360° = omnidirectional point light; smaller angles create a directional spotlight rotated with entity Transform.rotation.' },
      { name: 'Flicker', py: 'light.flicker', type: 'float (0..0.6)', desc: 'Subtle organic intensity modulation for torches, campfires, and neon signs.' },
      { name: 'Glow Halo', py: 'light.glow', type: 'float (0..1)', desc: 'Additive volumetric radial bloom drawn over the scene.' },
    ],
    examples: [
      {
        title: 'Dynamic day/night ambient shift and torch light in Python',
        code: `import shawnty

# Dim the scene to moody twilight for all players
shawnty.set_ambient_light((0.25, 0.3, 0.48), intensity=0.35, enabled=True)

# Attach a flickering warm torch light to an entity
light = entity.add_light(
    color=(1.0, 0.7, 0.3),
    intensity=1.8,
    radius=7.0,
    flicker=0.14,
    glow=0.3,
)`,
      },
    ],
  },
  {
    id: 'comp-tilemap',
    category: 'component',
    title: 'Tilemap (Auto-Merged Colliders)',
    subtitle: 'Grid-based level terrain with frustum-culled rendering and greedy rectangle collision merging',
    summary: 'Paint crisp, non-stretched 2D tile grids directly in the viewport. When Auto-Merged Colliders is enabled, ShawntyEngine automatically merges adjacent solid tiles into minimal seamless AABB collision rectangles (zero floor-seam snagging, full raycast & 0ms client-side prediction support).',
    seeAlso: ['api-tilemap', 'comp-collider', 'comp-sprite'],
    properties: [
      { name: 'Tileset Sprite', py: 'tm.object_id', type: 'str', desc: 'Sprite sheet asset used to render tiles; each painted cell stores a frame index (>= 0) or -1 for empty.' },
      { name: 'Tile Size', py: 'tm.tile_size', type: 'float (0.25..8)', desc: 'World-unit width and height of every square tile cell.' },
      { name: 'Columns / Rows', py: 'tm.width / tm.height', type: 'int (1..256)', desc: 'Grid dimensions anchored at Transform.position as the bottom-left origin.' },
      { name: 'Auto-Merged Colliders', py: 'tm.generate_colliders', type: 'bool', desc: 'Merges neighboring solid tiles via greedy 2D rectangle merging into minimal seam-free solid colliders.' },
      { name: 'Physics Layer', py: 'tm.physics_layer', type: 'int (0..31)', desc: 'Physics collision layer occupied by the auto-merged colliders (default 1 = Ground).' },
      { name: 'Render Layer / Sort Order', py: 'layer / sortOrder', type: 'Layer / int', desc: 'Sprite render layer and depth tie-breaker; tiles automatically receive Phase 4 GPU 2D lighting.' },
    ],
    examples: [
      {
        title: 'Build or break destructible tiles at runtime in Python',
        code: `tm = entity.get_tilemap()
if tm:
    # Fill a 6x1 ground bridge (auto-merges into 1 single collider!)
    tm.fill_rect(0, 0, 6, 1, 0)
    print("Merged colliders:", tm.merged_collider_count)

    # Break the tile at a world impact coordinate
    col, row = tm.world_to_cell(hit_pos)
    tm.set_tile(col, row, -1)`,
      },
    ],
  },
  {
    id: 'comp-controller',
    category: 'component',
    title: 'Controller',
    subtitle: 'Client-predicted multiplayer movement (Platformer, Top-Down, Car, Spaceship, or None)',
    summary: 'Handles responsive player movement identically on both the player client (zero-lag prediction) and the authoritative server. Set Mode to None if you want to script 100% custom movement in Python. Any Controller field can be changed live in Python for power-ups, nitro, ice, or stuns.',
    seeAlso: ['api-controller', 'guide-platformer', 'guide-car'],
    properties: [
      {
        name: 'Mode',
        py: 'ctrl.type',
        type: 'str',
        desc: 'Selects which built-in movement physics model runs on this player.',
        parts: [
          { name: '"platformer"', desc: 'Left/right run, jump, coyote time, fall gravity' },
          { name: '"topdown"', desc: '8-way WASD movement with no gravity' },
          { name: '"car"', desc: 'Throttle, brake, steering, and tire drift grip' },
          { name: '"spaceship"', desc: 'Rotational thrust with low-drag inertia' },
          { name: '"none"', desc: 'Disabled — drive movement fully from Python' },
        ],
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.type = "topdown"  # Switch to swimming / overhead mode`,
      },
      {
        name: 'Move / Top Speed',
        py: 'ctrl.speed',
        type: 'float',
        desc: 'Maximum target speed in world units per second.',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.speed = 14.0  # Sprint or nitro boost`,
      },
      {
        name: 'Acceleration',
        py: 'ctrl.acceleration',
        type: 'float',
        desc: 'How quickly the player reaches top speed. Use 0 for crisp instant arcade movement, or a positive number for gradual ramp-up.',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.acceleration = 28.0  # Smooth ramp-up`,
      },
      {
        name: 'Move / Coast Damping',
        py: 'ctrl.damping',
        type: 'float',
        desc: 'How fast the player slows down when no movement key is held.',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.damping = 1.0   # Slide further on ice
    ctrl.damping = 12.0  # Crisp instant stop`,
      },
      {
        name: 'Jump Impulse',
        py: 'ctrl.jump',
        type: 'float',
        desc: 'Platformer mode: upward launch speed applied when pressing Space/W on ground.',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.jump = 22.0  # High-jump powerup`,
      },
      {
        name: 'Fall Gravity ×',
        py: 'ctrl.fall_gravity',
        type: 'float',
        desc: 'Platformer mode: extra gravity multiplier while falling downward so jumps feel snappy instead of floaty.',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.fall_gravity = 1.8  # Snappy descent`,
      },
      {
        name: 'Air Control',
        py: 'ctrl.air_control',
        type: 'float (0-1)',
        desc: 'Platformer mode: fraction of horizontal acceleration available while in mid-air (0 = locked jump arc, 1 = full steering in air).',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.air_control = 0.85`,
      },
      {
        name: 'Coyote Time (s)',
        py: 'ctrl.coyote_time',
        type: 'float',
        desc: 'Platformer mode: short grace window (in seconds) after walking off a ledge where jumping still works.',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.coyote_time = 0.1  # 100 ms forgiveness window`,
      },
      {
        name: 'What is Ground',
        py: 'ctrl.ground_categories',
        type: 'list[str]',
        desc: 'Platformer mode: list of entity category names the player is allowed to jump off. Leave empty to treat any solid collider as ground.',
        example: `ctrl = entity.get_controller()
if ctrl:
    # Replace the list
    ctrl.ground_categories = ["Ground", "MovingPlatform"]

    # Add one category without removing existing ones
    cats = list(ctrl.ground_categories)
    if "Ice" not in cats:
        cats.append("Ice")
        ctrl.ground_categories = cats`,
      },
      {
        name: 'Turn Speed / Tire Grip',
        py: 'ctrl.turn_speed / ctrl.grip',
        type: 'float',
        desc: 'Car & Spaceship modes: turn_speed is steering speed in radians/sec; grip controls sideways tire traction (lower = wider drift).',
        example: `ctrl = entity.get_controller()
if ctrl:
    ctrl.turn_speed = 3.8  # Faster steering
    ctrl.grip = 2.5        # Drift mode (default ~6.0)`,
      },
    ],
    examples: [
      {
        title: 'Hold Shift for Nitro Boost in Python',
        code: `import shawnty

class Nitro:
    boost_speed = 18.0
    normal_speed = 10.0

    def OnUpdate(self, entity, dt, input):
        ctrl = entity.get_controller()
        if ctrl:
            boosting = input.is_key_down(shawnty.KEY_SHIFT)
            ctrl.speed = self.boost_speed if boosting else self.normal_speed`,
      },
    ],
  },
  {
    id: 'comp-animator',
    category: 'component',
    title: 'Animator',
    subtitle: 'Frame-based spritesheet clip playback',
    summary: 'Plays named frame animations (like "idle", "run", or "jump") created inside the Sprite & Animation Editor. Enable Gizmos → Preview Animations in the Editor toolbar to watch clips play in real time.',
    seeAlso: ['comp-sprite', 'api-animator'],
    properties: [
      {
        name: 'Sprite Object',
        py: 'objectId (Inspector)',
        type: 'str',
        desc: 'The Sprite asset whose animation clips are loaded into this Animator.',
      },
      {
        name: 'Default Clip',
        py: 'defaultClip (Inspector)',
        type: 'str',
        desc: 'Clip played automatically as soon as the entity enters the scene. Switch clips later using anim.play("name").',
        example: `anim = entity.get_animator()
if anim and anim.has_animation("run"):
    anim.play("run", loop=True)`,
      },
      {
        name: 'Speed',
        py: 'anim.set_speed(v)',
        type: 'float',
        desc: 'Playback speed multiplier: 1.0 is normal speed, 2.0 is double speed, 0.5 is slow motion.',
        example: `anim = entity.get_animator()
if anim:
    anim.set_speed(1.5)  # Speed up animation while sprinting`,
      },
      {
        name: 'Loop',
        py: 'anim.play(clip, loop)',
        type: 'bool',
        desc: 'Whether the clip repeats endlessly (True) or stops on the final frame (False, ideal for attack or death animations).',
        example: `anim = entity.get_animator()
if anim and anim.has_animation("attack"):
    anim.play("attack", loop=False)  # Play once and hold last frame`,
      },
    ],
    examples: [
      {
        title: 'Switch between idle and run based on horizontal speed',
        code: `anim = entity.get_animator()
rb = entity.get_rigidbody()
if anim and rb:
    if abs(rb.velocity.x) > 0.3 and anim.has_animation("run"):
        anim.play("run", loop=True)
    elif anim.has_animation("idle"):
        anim.play("idle", loop=True)`,
      },
    ],
  },
  {
    id: 'comp-raycast',
    category: 'component',
    title: 'Raycast Sensor',
    subtitle: 'Visual line-of-sight & ground/wall sensor usable directly from Python',
    summary: 'Casts an invisible physics laser from an entity to detect walls, ledges, floors, or players. Each sensor appears as a cyan arrow in the Viewport with a draggable tip handle (hold Shift to snap 45°). Bind it in Python using sight: shawnty.Raycast = "sight" or entity.get_raycast("sight").',
    seeAlso: ['api-raycast', 'api-raycasthit', 'comp-collider', 'guide-raycast'],
    properties: [
      {
        name: 'Name',
        py: 'ray.name',
        type: 'str',
        desc: 'Unique sensor label on this entity, used to look up the raycast from Python.',
        example: `ray = entity.get_raycast("ground_ray")
if ray and ray.is_colliding():
    print("Standing on:", ray.get_collider().get_name())`,
      },
      {
        name: 'Offset',
        py: 'ray.offset',
        type: 'Vec2',
        desc: 'Starting point of the ray relative to the entity center (for example, right in front of the character or at their feet).',
        parts: [
          { name: '.x', desc: 'Horizontal local offset from entity center' },
          { name: '.y', desc: 'Vertical local offset from entity center' },
        ],
        note: 'Returns a Vec2 copy — assign a new Vec2 back to flip only .x or .y.',
        example: `from shawnty import Vec2

# Flip ONLY the horizontal offset when turning around
off = self.wall_ray.offset
self.wall_ray.offset = Vec2(-off.x, off.y)`,
      },
      {
        name: 'Direction',
        py: 'ray.direction',
        type: 'Vec2',
        desc: 'Direction the ray points (automatically normalized when cast). Vec2(1, 0) is right, Vec2(-1, 0) is left, Vec2(0, -1) is down.',
        parts: [
          { name: '.x', desc: 'Horizontal direction component' },
          { name: '.y', desc: 'Vertical direction component' },
        ],
        note: 'Returns a Vec2 copy — assign a new Vec2 back to change direction.',
        example: `from shawnty import Vec2

# Aim ray straight right, or flip ONLY X to point left
self.wall_ray.direction = Vec2(1.0, 0.0)
d = self.wall_ray.direction
self.wall_ray.direction = Vec2(-d.x, d.y)`,
      },
      {
        name: 'Length',
        py: 'ray.length',
        type: 'float',
        desc: 'Maximum detection reach in world units.',
        example: `self.sight.length = 12.0  # Extend vision range to 12 units`,
      },
      {
        name: 'Rotate w/ Entity',
        py: 'ray.rotate_with_entity',
        type: 'bool',
        desc: 'When True, both offset and direction rotate automatically as the entity rotates (ideal for turrets, cars, and spaceships).',
        example: `self.sight.rotate_with_entity = True`,
      },
      {
        name: 'Hit Triggers',
        py: 'ray.hit_triggers',
        type: 'bool',
        desc: 'Set True to detect trigger zones as well as solid colliders; False ignores triggers.',
        example: `self.sight.hit_triggers = False  # Solid walls & actors only`,
      },
      {
        name: 'Target Layers',
        py: 'ray.layer_mask',
        type: 'int (32-bit bitmask)',
        desc: 'Bitmask selecting which Physics Layers this ray can hit. Layer i is bit (1 << i).',
        parts: [
          { name: '1 << i', desc: 'Enable layer index i' },
          { name: '0xFFFFFFFF', desc: 'Detect all layers' },
        ],
        example: `# Detect ONLY Ground (layer 1) and Player (layer 2)
self.sight.layer_mask = (1 << 1) | (1 << 2)`,
      },
    ],
    examples: [
      {
        title: 'Bind a Raycast Sensor in Python via Inspector slot',
        code: `import shawnty

class Guard:
    sight: shawnty.Raycast = "sight"

    def OnUpdate(self, entity, dt, input):
        if self.sight and self.sight.is_colliding():
            target = self.sight.get_collider()
            if target and target.get_category() == "Player":
                print(f"Spotted {target.get_name()} at {self.sight.get_distance():.1f}u!")`,
      },
    ],
  },
  {
    id: 'comp-script',
    category: 'component',
    title: 'Python Script',
    subtitle: 'Server-authoritative gameplay behavior with Inspector-exposed variables',
    summary: 'Attach one or more Python scripts to any entity (for example health.py + weapon.py + ai.py). Any class-level variable becomes an editable field in the Inspector so you can tune each instance without duplicating code. Scripts run sandboxed on the server and hot-reload on save.',
    seeAlso: ['api-lifecycle', 'api-exports', 'api-shawnty', 'api-entity'],
    properties: [
      {
        name: 'Script File',
        py: 'scripts/<name>.py',
        type: 'str',
        desc: 'Path to the Python file inside your project scripts/ folder.',
      },
      {
        name: 'Class',
        py: 'class <Name>:',
        type: 'str',
        desc: 'The Python class inside the file that gets instantiated for this entity.',
      },
      {
        name: 'Enabled',
        py: 'enabled (Inspector)',
        type: 'bool',
        desc: 'Uncheck to temporarily turn off a script without deleting its Inspector property values.',
      },
      {
        name: 'Properties',
        py: 'self.<name>',
        type: 'any',
        desc: 'Class attributes exposed in the Inspector. Override values per entity or prefab instance and read them via self.<name> in Python.',
        example: `class Health:
    max_hp = 100  # Editable in Inspector

    def OnStart(self, entity, input):
        self.hp = self.max_hp

    def take_damage(self, amount):
        self.hp = max(0, self.hp - amount)`,
      },
    ],
    examples: [
      {
        title: 'Complete script with Inspector properties & lifecycle',
        code: `import shawnty
from shawnty import Vec2

class Turret:
    # @header("Combat")
    bullet_prefab: shawnty.Prefab = "bullet"
    sight: shawnty.Raycast = "sight"
    # @export_range(0.1, 5.0, 0.1) fire_rate
    fire_rate = 0.8

    def OnStart(self, entity, input):
        self.cooldown = 0.0

    def OnUpdate(self, entity, dt, input):
        self.cooldown = max(0.0, self.cooldown - dt)
        if self.cooldown <= 0 and self.sight and self.sight.is_colliding():
            shawnty.spawn(self.bullet_prefab, self.sight.get_origin())
            self.cooldown = self.fire_rate`,
      },
    ],
  },
  {
    id: 'comp-camera-spawn',
    category: 'component',
    title: 'Main Camera & Player Spawn',
    subtitle: 'Camera follow, deadzone, velocity look-ahead, world bounds, screen shake, and spawn point',
    summary: 'Every scene automatically includes a Main Camera (dashed blue 16:9 frame), optional amber World Bounds clamp box, and a blue Player Spawn marker. Select Main Camera in the Hierarchy to drag its viewport frame or world-bounds corners directly in the canvas, or trigger camera shake, zoom, focus pans, and bounds changes from Python.',
    seeAlso: ['api-shawnty', 'comp-transform', 'guide-platformer'],
    properties: [
      {
        name: 'Camera Position',
        py: 'scene.camera.position / shawnty.set_camera_position(...)',
        type: 'Vec2',
        desc: 'Initial world-space center of the camera when the scene loads.',
        parts: [
          { name: 'X', desc: 'Initial horizontal camera center' },
          { name: 'Y', desc: 'Initial vertical camera center' },
        ],
      },
      {
        name: 'Zoom Scale',
        py: 'scene.camera.scale / shawnty.set_camera_zoom(...)',
        type: 'float',
        desc: 'Viewport zoom factor (0.2–10). Scale 1.0 shows 17.8 × 10.0 world units; larger numbers zoom further out to reveal more of the map.',
      },
      {
        name: 'Follow Player',
        py: 'scene.camera.followPlayer (Inspector)',
        type: 'bool',
        desc: 'When enabled, the camera smoothly tracks each connected client’s own player entity using exponential damping.',
      },
      {
        name: 'Smoothness',
        py: 'scene.camera.smoothness (Inspector)',
        type: 'float',
        desc: 'Exponential follow stiffness (0 = instant snap, 6–12 = smooth arcade follow). Frame-rate independent across 60Hz and 144Hz monitors.',
      },
      {
        name: 'Follow Offset',
        py: 'scene.camera.followOffset (Inspector)',
        type: 'Vec2',
        desc: 'Constant world-unit offset added to the followed player’s position (e.g. [0, 1.0] to show more sky above the player in platformers).',
        parts: [
          { name: 'X', desc: 'Horizontal lead offset from player center' },
          { name: 'Y', desc: 'Vertical framing offset from player center' },
        ],
      },
      {
        name: 'Deadzone',
        py: 'scene.camera.deadzone (Inspector)',
        type: 'Vec2',
        desc: 'Half-width and half-height of the inner box around the camera center where the player can move freely before the camera begins scrolling. Visualized as a dashed inner box when Main Camera is selected.',
        parts: [
          { name: 'X', desc: 'Horizontal half-deadzone in world units' },
          { name: 'Y', desc: 'Vertical half-deadzone in world units' },
        ],
      },
      {
        name: 'Look-Ahead',
        py: 'scene.camera.lookAhead (Inspector)',
        type: 'float',
        desc: 'Velocity-based look-ahead lead in seconds (0–1.5). Smoothly shifts the camera ahead of the player’s movement direction (clamped to 25% of the view).',
      },
      {
        name: 'World Bounds (Clamp to Bounds)',
        py: 'scene.camera.useBounds / boundsMin / boundsMax',
        type: 'bool + Vec2 + Vec2',
        desc: 'Keeps the camera viewport edges inside the amber world-bounds rectangle so players never see past level walls. Use "Fit Bounds to Scene" or drag the amber corner handles in the viewport, or lock into an arena at runtime with shawnty.set_camera_bounds().',
      },
      {
        name: 'Spawn Position',
        py: 'scene.settings.spawnPosition (Inspector)',
        type: 'Vec2',
        desc: 'World coordinates where joining players appear when entering this scene.',
        parts: [
          { name: 'X', desc: 'Horizontal spawn coordinate' },
          { name: 'Y', desc: 'Vertical spawn coordinate' },
        ],
        example: `from shawnty import Vec2

# Respawn a player back at a checkpoint coordinate in Python
player.position = Vec2(0.0, 2.0)`,
      },
    ],
    examples: [
      {
        title: 'Impact screen shake, dramatic zoom, and boss room bounds',
        code: `import shawnty
from shawnty import Vec2

class BossDoor:
    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        # Shake screen for the triggering player
        shawnty.camera_shake(intensity=0.5, duration=0.3, player=other)
        # Pan toward the boss for 1.5s, then return to player follow
        shawnty.set_camera_position(Vec2(18.0, 4.0), duration=1.5, player=other)
        # Zoom out slightly and clamp camera to the boss arena
        shawnty.set_camera_zoom(1.4, smoothness=5.0, player=other)
        shawnty.set_camera_bounds(Vec2(6.0, -6.0), Vec2(30.0, 12.0), enabled=True, player=other)`,
      },
    ],
  },

  // =========================================================================
  // PYTHON API CLASSES & LIFECYCLE
  // =========================================================================
  {
    id: 'api-shawnty',
    category: 'class',
    title: 'shawnty (Module)',
    subtitle: 'Global engine functions, physics queries, timers, on-screen HUD, and key constants',
    summary: 'Import shawnty in any Python script to spawn prefabs, find entities, run ad-hoc physics casts, schedule timers, switch scenes, and display synced multiplayer HUD text.',
    seeAlso: ['api-entity', 'api-vec2', 'api-raycast', 'api-lifecycle'],
    properties: [
      {
        name: 'KEY_W / A / S / D / SPACE / SHIFT / E / F / Q / R',
        type: 'int',
        desc: 'Keyboard key constants passed to input.is_key_down(), is_key_pressed(), and is_key_released().',
        example: `import shawnty

if input.is_key_down(shawnty.KEY_D):
    print("Holding D")
if input.is_key_pressed(shawnty.KEY_SPACE):
    print("Pressed Space this frame")`,
      },
      {
        name: 'KEY_UP / DOWN / LEFT / RIGHT / 1..5 / ENTER / TAB / ESCAPE',
        type: 'int',
        desc: 'Arrow, number-row, and control key constants.',
      },
      {
        name: 'MOUSE_LEFT / MOUSE_RIGHT / MOUSE_MIDDLE',
        type: 'int',
        desc: 'Mouse button constants passed to input.is_mouse_down() and input.is_mouse_pressed().',
        example: `import shawnty

if input.is_mouse_pressed(shawnty.MOUSE_LEFT):
    aim_point = input.get_aim()  # Vec2(x, y) in world coordinates`,
      },
      {
        name: 'Prefab / Sprite / Scene / Entity / Raycast',
        type: 'type',
        desc: 'Type annotations that turn Python class attributes into visual pickers in the Inspector.',
        example: `import shawnty

class Spawner:
    enemy: shawnty.Prefab = "slime"
    sight: shawnty.Raycast = "sight"`,
      },
    ],
    methods: [
      {
        name: 'spawn',
        sig: 'shawnty.spawn(prefab: str, position: Vec2 = Vec2(0,0)) -> Entity',
        desc: 'Instantiate a saved prefab by name at a world position and return the new Entity handle.',
        example: `from shawnty import Vec2
import shawnty

bullet = shawnty.spawn("bullet", entity.position + Vec2(1.0, 0.0))`,
      },
      {
        name: 'create_entity',
        sig: 'shawnty.create_entity(name, position=..., size=..., sprite="", category="Environment", layer="Foreground", collider="", body="", gravity=False, script="", script_class="", properties={}) -> Entity',
        desc: 'Build a brand-new entity purely from Python without needing a prefab (collider: "solid"|"trigger", body: "static"|"dynamic"|"kinematic").',
        example: `from shawnty import Vec2
import shawnty

crate = shawnty.create_entity(
    "Crate",
    position=Vec2(2.0, 4.0),
    size=Vec2(1.0, 1.0),
    sprite="box",
    collider="solid",
    body="dynamic",
    gravity=True,
)`,
      },
      {
        name: 'find',
        sig: 'shawnty.find(name: str) -> Entity | None',
        desc: 'Return the first alive entity matching the exact name, or None if not found.',
        example: `door = shawnty.find("ExitDoor")
if door:
    door.destroy()`,
      },
      {
        name: 'find_all',
        sig: 'shawnty.find_all(name=None, category=None) -> list[Entity]',
        desc: 'Return a list of every alive entity matching an optional name and/or category.',
        example: `enemies = shawnty.find_all(category="Enemy")
print("Enemies remaining:", len(enemies))`,
      },
      {
        name: 'get_players',
        sig: 'shawnty.get_players() -> list[Entity]',
        desc: 'Return all currently connected player entities.',
        example: `for p in shawnty.get_players():
    print(p.get_name(), p.position.x, p.position.y)`,
      },
      {
        name: 'raycast',
        sig: 'shawnty.raycast(origin: Vec2, direction: Vec2, length: float, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF) -> RaycastHit | None',
        desc: 'Cast an ad-hoc physics ray from origin along direction and return the closest RaycastHit (or None). Pass ignore=entity so the ray does not hit itself.',
        example: `from shawnty import Vec2
import shawnty

hit = shawnty.raycast(entity.position, Vec2(0.0, -1.0), 1.2, ignore=entity)
if hit:
    print("Hit:", hit.entity.get_name(), "at Y =", hit.point.y)`,
      },
      {
        name: 'box_cast',
        sig: 'shawnty.box_cast(start: Vec2, end: Vec2, size: Vec2, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF) -> RaycastHit | None',
        desc: 'Sweep an axis-aligned rectangle of width/height size from start to end.',
      },
      {
        name: 'circle_cast',
        sig: 'shawnty.circle_cast(start: Vec2, end: Vec2, radius: float, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF) -> RaycastHit | None',
        desc: 'Sweep a circle of the given radius from start to end.',
      },
      {
        name: 'overlap_box',
        sig: 'shawnty.overlap_box(center: Vec2, size: Vec2) -> list[Entity]',
        desc: 'Return every entity whose collider overlaps a box centered at center with width size.x and height size.y.',
        example: `from shawnty import Vec2
import shawnty

for other in shawnty.overlap_box(entity.position, Vec2(4.0, 4.0)):
    if other.get_category() == "Enemy":
        other.destroy()`,
      },
      {
        name: 'time',
        sig: 'shawnty.time() -> float',
        desc: 'Total elapsed scene time in seconds (great for sine-wave floating or cooldowns).',
        example: `import math, shawnty
from shawnty import Vec2

# Smoothly bob up and down on Y only
y = math.sin(shawnty.time() * 3.0) * 0.5
entity.position = Vec2(entity.position.x, y)`,
      },
      {
        name: 'after',
        sig: 'shawnty.after(seconds: float, callback) -> int',
        desc: 'Run callback once after seconds have elapsed; returns a timer ID you can cancel.',
        example: `timer_id = shawnty.after(2.0, lambda: entity.is_alive() and entity.destroy())`,
      },
      {
        name: 'every',
        sig: 'shawnty.every(seconds: float, callback) -> int',
        desc: 'Run callback repeatedly every N seconds; returns a timer ID.',
        example: `self.wave_timer = shawnty.every(5.0, self.spawn_enemy)`,
      },
      {
        name: 'cancel',
        sig: 'shawnty.cancel(timer_id: int) -> None',
        desc: 'Cancel an active timer returned by after() or every().',
      },
      {
        name: 'change_scene',
        sig: 'shawnty.change_scene(path: str) -> None',
        desc: 'Transition all connected players to another scene file in your project.',
        example: `shawnty.change_scene("scenes/level_2.scene")`,
      },
      {
        name: 'set_hud',
        sig: 'shawnty.set_hud(id: str, text: str, x=24, y=24, color=(1,1,1), scale=1.0, player=None) -> None',
        desc: 'Show or update synced on-screen HUD text using 1280×720 canvas coordinates. Color is an (r, g, b) tuple from 0.0 to 1.0. Pass player=entity to show only to one player.',
        example: `# Show gold score text in top-left for one player
shawnty.set_hud("score", f"Score: {self.score}", x=24, y=24, color=(1.0, 0.85, 0.3), player=entity)`,
      },
      {
        name: 'clear_hud',
        sig: 'shawnty.clear_hud(id: str, player=None) -> None',
        desc: 'Remove a HUD text element by its id.',
      },
      {
        name: 'play_sound',
        sig: 'shawnty.play_sound(clip: str, volume=1.0, pitch=1.0, entity=None, player=None, max_distance=24.0) -> None',
        desc: 'Play a .wav/.mp3/.flac sound effect on connected clients. Pass entity= to attenuate by distance, or player= to play only for one player.',
        example: `shawnty.play_sound("coin", volume=0.8, pitch=1.0, entity=entity)`,
      },
      {
        name: 'play_music',
        sig: 'shawnty.play_music(clip: str, volume=0.65, loop=True, player=None) -> None',
        desc: 'Stream a background music track on clients (also automatically synced to late-joining players).',
        example: `shawnty.play_music("bgm_space", volume=0.5, loop=True)`,
      },
      {
        name: 'stop_music',
        sig: 'shawnty.stop_music(player=None) -> None',
        desc: 'Stop the currently playing background music track.',
      },
      {
        name: 'emit_particles',
        sig: 'shawnty.emit_particles(position: Vec2, count=16, color=(1,0.85,0.3,1), color_end=None, speed=4.0, spread=360.0, angle=90.0, gravity=-6.0, size=0.22, size_end=0.03, lifetime=0.45, shape="circle", additive=True, player=None) -> None',
        desc: 'Spawn an instant 2D particle burst at any world position on connected clients (no ParticleEmitter component required).',
        example: `# Gold sparkle burst at an entity's position
shawnty.emit_particles(entity.position, count=18, color=(1.0, 0.9, 0.35), shape="spark")`,
      },
      {
        name: 'camera_shake',
        sig: 'shawnty.camera_shake(intensity=0.45, duration=0.25, frequency=28.0, player=None) -> None',
        desc: 'Trigger a smooth trauma-damped screen shake (position jitter + subtle roll). Passing player=None broadcasts to ALL connected clients; pass player=entity or player=shooter to shake ONLY that single client.',
        example: `# Shake ONLY the player who fired or took a hit (recommended in multiplayer)
shawnty.camera_shake(0.35, 0.2, player=entity)

# Broadcast an earthquake / boss slam to every connected client
shawnty.camera_shake(0.55, 0.3)`,
      },
      {
        name: 'set_camera_zoom',
        sig: 'shawnty.set_camera_zoom(scale: float, smoothness=6.0, player=None) -> None',
        desc: 'Smoothly animate the client camera zoom scale (0.2–10.0; larger zooms out). Pass smoothness=0 for an instant snap.',
        example: `shawnty.set_camera_zoom(1.5, smoothness=5.0, player=other)`,
      },
      {
        name: 'set_camera_position',
        sig: 'shawnty.set_camera_position(position: Vec2, duration=0.0, player=None) -> None',
        desc: 'Smoothly pan the camera to a world coordinate. When duration > 0, holds focus for that many seconds before resuming player follow; when duration == 0, holds until shawnty.reset_camera().',
        example: `shawnty.set_camera_position(shawnty.Vec2(12.0, 4.0), duration=1.5)`,
      },
      {
        name: 'set_camera_bounds',
        sig: 'shawnty.set_camera_bounds(min_pos: Vec2, max_pos: Vec2, enabled=True, player=None) -> None',
        desc: 'Update or toggle the camera world-bounds clamping rectangle at runtime (great for locking into boss rooms or stage zones).',
        example: `shawnty.set_camera_bounds(shawnty.Vec2(-14, -6), shawnty.Vec2(14, 10), enabled=True)`,
      },
      {
        name: 'reset_camera',
        sig: 'shawnty.reset_camera(player=None) -> None',
        desc: 'Clear scripted zoom/focus overrides and active screen shake, restoring the scene’s default camera.',
      },
      {
        name: 'set_ambient_light',
        sig: 'shawnty.set_ambient_light(color=(0.28, 0.32, 0.44), intensity=0.4, enabled=True, player=None) -> None',
        desc: 'Enable, tint, or dim 2D ambient lighting across all clients (or one target player) for night scenes, caves, or lightning flashes.',
        example: `shawnty.set_ambient_light((0.22, 0.28, 0.48), intensity=0.35, enabled=True)`,
      },
      {
        name: 'is_server',
        sig: 'shawnty.is_server() -> bool',
        desc: 'Returns True when executing on the authoritative server.',
      },
    ],
    examples: [
      {
        title: 'Delayed explosion using after() and overlap_box()',
        code: `import shawnty
from shawnty import Vec2

def explode(pos):
    for other in shawnty.overlap_box(pos, Vec2(4.0, 4.0)):
        if other.get_category() == "Enemy":
            other.destroy()

shawnty.after(1.5, lambda: explode(entity.position))`,
      },
    ],
  },
  {
    id: 'api-entity',
    category: 'class',
    title: 'Entity',
    subtitle: 'Safe handle to a scene entity and its attached components',
    summary: 'Passed as the entity argument to every lifecycle callback. Use it to read or set position, check liveness, inspect attached components, or talk to sibling Python scripts.',
    seeAlso: ['api-transform', 'api-rigidbody', 'api-collider', 'api-controller', 'api-raycast'],
    properties: [
      {
        name: 'position',
        py: 'entity.position',
        type: 'Vec2',
        desc: 'Shortcut for Transform position in world units (+X right, +Y up).',
        parts: [
          { name: '.x', desc: 'Horizontal world coordinate' },
          { name: '.y', desc: 'Vertical world coordinate' },
        ],
        note: 'Returns a Vec2 copy — assign a new Vec2 back to modify only X or only Y.',
        example: `from shawnty import Vec2

# Read X or Y individually
x = entity.position.x
y = entity.position.y

# Move right by 2 units without changing Y
entity.position = Vec2(x + 2.0, y)`,
      },
    ],
    methods: [
      { name: 'get_name', sig: 'entity.get_name() -> str', desc: 'Return the entity name shown in the Hierarchy.' },
      { name: 'get_id', sig: 'entity.get_id() -> int', desc: 'Return the unique numeric EntityID.' },
      { name: 'get_category', sig: 'entity.get_category() -> str', desc: 'Return the category name (e.g. "Player", "Ground", "Enemy", or custom).' },
      { name: 'is_alive', sig: 'entity.is_alive() -> bool', desc: 'False after the entity has been destroyed. Always check inside delayed shawnty.after() timers.' },
      { name: 'get_transform', sig: 'entity.get_transform() -> Transform | None', desc: 'Get Transform component proxy to read/edit position, size, rotation, or local_position.' },
      { name: 'get_rigidbody', sig: 'entity.get_rigidbody() -> RigidBody | None', desc: 'Get RigidBody proxy to edit velocity, gravity, damping, or apply impulses.' },
      { name: 'get_collider', sig: 'entity.get_collider() -> Collider | None', desc: 'Get Collider proxy to toggle triggers or update Physics Layer bitmasks.' },
      { name: 'get_controller', sig: 'entity.get_controller() -> Controller | None', desc: 'Get Controller proxy to tune speed, jump, or vehicle handling live.' },
      { name: 'get_animator', sig: 'entity.get_animator() -> Animator | None', desc: 'Get Animator proxy to play, stop, or speed-scale sprite animations.' },
      { name: 'get_sprite', sig: 'entity.get_sprite() -> Sprite | None', desc: 'Get Sprite proxy to swap sprite assets, frames, or visual draw layer.' },
      { name: 'get_raycast', sig: 'entity.get_raycast(name="") -> Raycast | None', desc: 'Get a Raycast Sensor attached to this entity by name (or the first sensor if omitted).' },
      { name: 'get_raycasts', sig: 'entity.get_raycasts() -> list[Raycast]', desc: 'Return all Raycast Sensors attached to this entity.' },
      { name: 'get_effector', sig: 'entity.get_effector() -> Effector | None', desc: 'Get the Physics Effector attached to this entity to toggle, aim, or tune strength live (replicated to all clients).' },
      { name: 'add_effector', sig: 'entity.add_effector(mode="bounce", direction=Vec2(0,1), strength=21.0, preserve_perpendicular=True, enabled=True, layer_mask=0xFFFFFFFF) -> Effector', desc: 'Attach or replace a 0ms client-predicted Physics Effector on this entity at runtime.' },
      { name: 'remove_effector', sig: 'entity.remove_effector() -> None', desc: 'Remove the Physics Effector from this entity and replicate the removal to clients.' },
      { name: 'get_mover', sig: 'entity.get_mover() -> Mover | None', desc: 'Get the tick-deterministic Path Mover attached to this entity to toggle, speed up, or change path live.' },
      { name: 'add_mover', sig: 'entity.add_mover(mode="pingpong", offset=Vec2(4,0), speed=1.0, phase=0.0, spin_speed=0.0, carry_bodies=True, enabled=True) -> Mover', desc: 'Attach or replace a 0ms client-predicted Path Mover on this entity at runtime.' },
      { name: 'remove_mover', sig: 'entity.remove_mover() -> None', desc: 'Remove the Path Mover from this entity and replicate the removal to clients.' },
      { name: 'get_audio_source', sig: 'entity.get_audio_source() -> AudioSource | None', desc: 'Get the AudioSource component attached to this entity.' },
      { name: 'add_audio_source', sig: 'entity.add_audio_source(clip="", bus="sfx", volume=0.8, pitch=1.0, loop=False, play_on_start=True, spatial=False, max_distance=24.0) -> AudioSource', desc: 'Attach an AudioSource component to this entity.' },
      { name: 'remove_audio_source', sig: 'entity.remove_audio_source() -> None', desc: 'Remove the AudioSource component from this entity.' },
      { name: 'get_particles', sig: 'entity.get_particles() -> ParticleEmitter | None', desc: 'Get the ParticleEmitter component attached to this entity.' },
      { name: 'add_particles', sig: 'entity.add_particles(emit_rate=22.0, burst_count=16, shape="circle", additive=True, emitting=True) -> ParticleEmitter', desc: 'Attach a 2D ParticleEmitter component to this entity.' },
      { name: 'remove_particles', sig: 'entity.remove_particles() -> None', desc: 'Remove the ParticleEmitter component from this entity.' },
      { name: 'burst_particles', sig: 'entity.burst_particles(count=0, player=None) -> None', desc: 'Emit a synced particle burst at this entity using its ParticleEmitter settings (or a default sparkle burst if none is attached).' },
      { name: 'get_parallax', sig: 'entity.get_parallax() -> Parallax | None', desc: 'Get the Parallax Background component attached to this entity.' },
      { name: 'add_parallax', sig: 'entity.add_parallax(factor=Vec2(0.5, 0.25), repeat_x=False, repeat_y=False, auto_scroll=Vec2(0, 0), sort_order=-10) -> Parallax', desc: 'Attach a Parallax Background component to this entity.' },
      { name: 'remove_parallax', sig: 'entity.remove_parallax() -> None', desc: 'Remove the Parallax Background component from this entity.' },
      { name: 'get_light', sig: 'entity.get_light() -> Light2D | None', desc: 'Get the Light2D component attached to this entity.' },
      { name: 'add_light', sig: 'entity.add_light(color=(1.0, 0.85, 0.55), intensity=1.4, radius=6.0, falloff=1.6, outer_angle=360.0, inner_angle=360.0, flicker=0.0, glow=0.22) -> Light2D', desc: 'Attach a 2D point or spotlight component to this entity.' },
      { name: 'remove_light', sig: 'entity.remove_light() -> None', desc: 'Remove the Light2D component from this entity.' },
      { name: 'get_tilemap', sig: 'entity.get_tilemap() -> Tilemap | None', desc: 'Get the 2D Tilemap component attached to this entity.' },
      { name: 'add_tilemap', sig: 'entity.add_tilemap(object_id="", width=24, height=12, tile_size=1.0, generate_colliders=True, layer="Background", physics_layer=1) -> Tilemap', desc: 'Attach a 2D Tilemap with auto-merged colliders to this entity.' },
      { name: 'remove_tilemap', sig: 'entity.remove_tilemap() -> None', desc: 'Remove the Tilemap component from this entity.' },
      {
        name: 'get_script',
        sig: 'entity.get_script(class_name="") -> Any | None',
        desc: 'Access another Python script instance attached to this entity so scripts can call methods on each other.',
        example: `health = other.get_script("Health")
if health:
    health.take_damage(25)`,
      },
      { name: 'get_scripts', sig: 'entity.get_scripts() -> list[Any]', desc: 'Return all Python script instances attached to this entity.' },
      { name: 'get_input', sig: 'entity.get_input() -> Input', desc: 'Get this player entity input state (empty for non-players).' },
      {
        name: 'destroy',
        sig: 'entity.destroy() -> None',
        desc: 'Schedule this entity (and all nested children) for removal at the end of the current frame.',
        note: 'Player entities cannot be destroyed — teleport players back to spawn via player.position = Vec2(0, 2) instead.',
      },
    ],
    examples: [
      {
        title: 'Call a method on another script attached to an entity',
        code: `health = other.get_script("Health")
if health:
    health.take_damage(25)`,
      },
    ],
  },
  {
    id: 'api-vec2',
    category: 'class',
    title: 'Vec2',
    subtitle: '2D floating-point vector with math operators',
    summary: 'Represents any 2D pair of numbers — positions, velocities, sizes, offsets, and directions. A Vec2 has two float components: .x and .y. Supports +, -, *, unary -, .length(), .normalized(), Vec2.distance(a, b), and Vec2.dot(a, b).',
    seeAlso: ['api-transform', 'api-rigidbody'],
    properties: [
      {
        name: 'x',
        py: 'v.x',
        type: 'float',
        desc: 'Horizontal component (+X points right, or Width when used for Transform.size).',
        example: `from shawnty import Vec2

v = Vec2(3.0, 4.0)
print(v.x)  # 3.0
v.x = 10.0  # OK on a local Vec2 variable`,
      },
      {
        name: 'y',
        py: 'v.y',
        type: 'float',
        desc: 'Vertical component (+Y points up, or Height when used for Transform.size).',
        note: 'You can edit .x or .y directly on a local Vec2 variable, then assign that Vec2 back to entity.position or rb.velocity.',
        example: `from shawnty import Vec2

pos = entity.position
pos.y += 1.5           # Edit only Y on your local Vec2 copy
entity.position = pos  # Assign back to actually move the entity`,
      },
    ],
    methods: [
      {
        name: 'Vec2',
        sig: 'Vec2(x: float = 0.0, y: float = 0.0)',
        desc: 'Create a new 2D vector with x and y components.',
        example: `from shawnty import Vec2
vel = Vec2(5.0, 0.0)  # 5 units/sec to the right`,
      },
      {
        name: 'length',
        sig: 'v.length() -> float',
        desc: 'Euclidean magnitude sqrt(x² + y²) — useful for measuring speed from rb.velocity.',
        example: `speed = rb.velocity.length()`,
      },
      {
        name: 'normalized',
        sig: 'v.normalized() -> Vec2',
        desc: 'Returns a unit-length (length 1.0) copy pointing the same direction, or Vec2(0, 0) if zero.',
        example: `dir_to_target = (target.position - entity.position).normalized()`,
      },
      {
        name: 'distance',
        sig: 'Vec2.distance(a: Vec2, b: Vec2) -> float',
        desc: 'Straight-line distance between two 2D points.',
        example: `if Vec2.distance(entity.position, player.position) < 3.0:
    print("Player is close!")`,
      },
      {
        name: 'dot',
        sig: 'Vec2.dot(a: Vec2, b: Vec2) -> float',
        desc: 'Dot product (a.x * b.x + a.y * b.y) — positive if pointing the same way, negative if opposite.',
      },
      {
        name: 'zero / one / up / right',
        sig: 'Vec2.zero() | Vec2.one() | Vec2.up() | Vec2.right()',
        desc: 'Built-in shorthand constructors for (0,0), (1,1), (0,1), and (1,0).',
      },
    ],
    examples: [
      {
        title: 'Move toward a target and read single components',
        code: `from shawnty import Vec2

delta = target.position - entity.position
dist = delta.length()
if dist > 0.1:
    direction = delta.normalized()
    # Keep only horizontal chase, let gravity control Y:
    rb = entity.get_rigidbody()
    if rb:
        rb.velocity = Vec2(direction.x * 4.0, rb.velocity.y)`,
      },
    ],
  },
  {
    id: 'api-effector',
    category: 'class',
    title: 'Effector',
    subtitle: 'Runtime proxy for a 0ms client-predicted Physics Effector component',
    summary: 'Returned by entity.get_effector() or entity.add_effector(...). Any change made in Python automatically replicates to connected clients so they predict the updated physics with zero lag.',
    seeAlso: ['comp-effector', 'api-entity', 'api-rigidbody'],
    properties: [
      {
        name: 'enabled',
        py: 'eff.enabled',
        type: 'bool',
        desc: 'Turn the effector zone on or off live (e.g. switch-controlled wind fan or timed jump pad).',
        example: `eff = entity.get_effector()
if eff:
    eff.enabled = False  # Temporarily disable pad`,
      },
      {
        name: 'mode',
        py: 'eff.mode',
        type: 'str',
        desc: 'One of "bounce", "impulse", "force", "radial", or "surface".',
        parts: [
          { name: '"bounce"', desc: 'Trampoline / spring pad (sets velocity along direction)' },
          { name: '"impulse"', desc: 'Boost strip / speed ring (rapidly boosts up to strength)' },
          { name: '"force"', desc: 'Wind tunnel / conveyor (continuous acceleration)' },
          { name: '"radial"', desc: 'Repulsor (>0) or black hole / gravity well (<0)' },
          { name: '"surface"', desc: 'Mud/water slow (<1) or turbo surface (>1)' },
        ],
        example: `eff = entity.get_effector()
if eff:
    eff.mode = "force"
    eff.strength = 30.0`,
      },
      {
        name: 'direction',
        py: 'eff.direction',
        type: 'Vec2',
        desc: 'Directional push vector for bounce, impulse, and force modes (normalized automatically).',
        parts: [
          { name: '.x', desc: 'Horizontal component (+X right, -X left)' },
          { name: '.y', desc: 'Vertical component (+Y up, -Y down)' },
        ],
        note: 'Returns a Vec2 copy — assign a new Vec2 back to change X or Y individually.',
        example: `from shawnty import Vec2
eff = entity.get_effector()
if eff:
    # Flip horizontal direction while keeping vertical component
    d = eff.direction
    eff.direction = Vec2(-d.x, d.y)`,
      },
      {
        name: 'strength',
        py: 'eff.strength',
        type: 'float',
        desc: 'Launch speed (bounce/impulse), acceleration in u/s² (force/radial), or speed multiplier (surface).',
        example: `eff = entity.get_effector()
if eff:
    eff.strength *= 1.5  # Overcharge by 50%`,
      },
      {
        name: 'preserve_perpendicular',
        py: 'eff.preserve_perpendicular',
        type: 'bool',
        desc: 'Keep perpendicular velocity in bounce mode (True = bouncy trampoline, False = fixed-angle launch cannon).',
      },
      {
        name: 'layer_mask',
        py: 'eff.layer_mask',
        type: 'int',
        desc: '32-bit Physics Layer filter mask deciding which colliders are affected.',
      },
    ],
    methods: [],
    examples: [
      {
        title: 'Toggle a wind fan every 2 seconds',
        code: `import shawnty

class TimedFan:
    def OnStart(self, entity, input):
        def toggle():
            if not entity.is_alive():
                return
            eff = entity.get_effector()
            if eff:
                eff.enabled = not eff.enabled
        shawnty.every(2.0, toggle)`,
      },
    ],
  },
  {
    id: 'api-mover',
    category: 'class',
    title: 'Mover',
    subtitle: 'Runtime proxy for a 0ms tick-deterministic Path Mover component',
    summary: 'Returned by entity.get_mover() or entity.add_mover(...). Any changes replicate automatically to all clients so moving platforms and obstacles stay bit-for-bit aligned across the network.',
    seeAlso: ['comp-mover', 'api-entity', 'comp-effector'],
    properties: [
      { name: 'enabled', py: 'mv.enabled', type: 'bool', desc: 'Pause or resume movement live.' },
      { name: 'mode', py: 'mv.mode', type: 'str', desc: 'One of "pingpong", "linear", or "orbit".' },
      { name: 'anchor', py: 'mv.anchor', type: 'Vec2', desc: 'Center point of the motion path in world units.' },
      { name: 'offset', py: 'mv.offset', type: 'Vec2', desc: 'Travel amplitude (pingpong/linear) or ellipse radii (orbit).' },
      { name: 'speed', py: 'mv.speed', type: 'float', desc: 'Oscillation speed in radians/sec.' },
      { name: 'phase', py: 'mv.phase', type: 'float', desc: 'Phase offset in radians.' },
      { name: 'spin_speed', py: 'mv.spin_speed', type: 'float', desc: 'Continuous rotation speed in radians/sec.' },
      { name: 'carry_bodies', py: 'mv.carry_bodies', type: 'bool', desc: 'Carry Dynamic bodies resting on top.' },
    ],
    methods: [],
    examples: [
      {
        title: 'Spawn a predicted moving elevator from Python',
        code: `import shawnty
from shawnty import Vec2

plat = shawnty.create_entity("Elevator", Vec2(0, 0), Vec2(3.0, 0.6), sprite="moving_plat", collider="solid", body="static")
plat.add_mover(mode="linear", offset=Vec2(0.0, 3.0), speed=1.2, carry_bodies=True)`,
      },
    ],
  },
  {
    id: 'api-particles',
    category: 'class',
    title: 'ParticleEmitter',
    subtitle: 'Live proxy to a 2D ParticleEmitter component on an entity',
    summary: 'Returned by entity.get_particles() or entity.add_particles(...). Configure emission rate, angle, spread, gravity, shape, or fire synced bursts on clients with burst().',
    seeAlso: ['comp-particles', 'api-shawnty', 'api-entity'],
    properties: [
      { name: 'enabled', py: 'pt.enabled', type: 'bool', desc: 'Master enable toggle for this emitter.' },
      { name: 'emitting', py: 'pt.emitting', type: 'bool', desc: 'Whether continuous emission is active.' },
      { name: 'emit_rate', py: 'pt.emit_rate', type: 'float', desc: 'Particles per second (0..240).' },
      { name: 'burst_count', py: 'pt.burst_count', type: 'int', desc: 'Default particle count for burst().' },
      { name: 'angle', py: 'pt.angle', type: 'float', desc: 'Center emission angle in degrees (90 = up).' },
      { name: 'spread', py: 'pt.spread', type: 'float', desc: 'Cone spread in degrees (0..360).' },
      { name: 'gravity', py: 'pt.gravity', type: 'float', desc: 'Vertical acceleration in world units/s².' },
      { name: 'shape', py: 'pt.shape', type: '"circle" | "square" | "spark"', desc: 'Particle quad shape.' },
      { name: 'additive', py: 'pt.additive', type: 'bool', desc: 'Additive glow blending vs normal alpha blending.' },
    ],
    methods: [
      {
        name: 'burst',
        sig: 'pt.burst(count=0, player=None) -> None',
        desc: 'Fire a synchronized particle burst on clients using this emitter configuration. Pass count=0 to use burst_count.',
        example: `pt = entity.get_particles()
if pt:
    pt.burst(24)`,
      },
    ],
  },
  {
    id: 'api-parallax',
    category: 'class',
    title: 'Parallax',
    subtitle: 'Live proxy to a Parallax Background component on an entity',
    summary: 'Returned by entity.get_parallax() or entity.add_parallax(...). Adjust camera-relative scroll factor, auto-scroll velocity, infinite tiling, or depth sort order at runtime.',
    seeAlso: ['comp-parallax', 'api-entity'],
    properties: [
      { name: 'enabled', py: 'px.enabled', type: 'bool', desc: 'Enable or disable parallax scrolling.' },
      { name: 'factor', py: 'px.factor', type: 'Vec2', desc: 'Camera-relative scroll multiplier (0 = screen-pinned, 0.5 = half speed, 1 = world speed).' },
      { name: 'repeat_x', py: 'px.repeat_x', type: 'bool', desc: 'Tile seamlessly across the horizontal viewport.' },
      { name: 'repeat_y', py: 'px.repeat_y', type: 'bool', desc: 'Tile seamlessly across the vertical viewport.' },
      { name: 'auto_scroll', py: 'px.auto_scroll', type: 'Vec2', desc: 'Continuous world-units/sec drift velocity.' },
      { name: 'sort_order', py: 'px.sort_order', type: 'int', desc: 'Depth tie-breaker within the sprite layer.' },
    ],
  },
  {
    id: 'api-light2d',
    category: 'class',
    title: 'Light2D',
    subtitle: 'Live proxy to a 2D point or spotlight component on an entity',
    summary: 'Returned by entity.get_light() or entity.add_light(...). Dynamically animate light color, intensity, radius, spotlight cone, flicker, or volumetric glow from Python.',
    seeAlso: ['comp-light2d', 'api-shawnty', 'api-entity'],
    properties: [
      { name: 'enabled', py: 'light.enabled', type: 'bool', desc: 'Turn this light on or off.' },
      { name: 'color', py: 'light.color', type: '(r, g, b)', desc: 'RGB tint tuple in 0..1.' },
      { name: 'intensity', py: 'light.intensity', type: 'float', desc: 'Brightness multiplier (0..5).' },
      { name: 'radius', py: 'light.radius', type: 'float', desc: 'World-unit light reach (0.5..50).' },
      { name: 'falloff', py: 'light.falloff', type: 'float', desc: 'Radial falloff exponent (0.25..6).' },
      { name: 'inner_angle', py: 'light.inner_angle', type: 'float', desc: 'Spotlight full-brightness inner cone in degrees (360 = point light).' },
      { name: 'outer_angle', py: 'light.outer_angle', type: 'float', desc: 'Spotlight outer cone cutoff in degrees (360 = point light).' },
      { name: 'flicker', py: 'light.flicker', type: 'float', desc: 'Organic intensity flicker amplitude (0..0.6).' },
      { name: 'glow', py: 'light.glow', type: 'float', desc: 'Volumetric additive bloom halo strength (0..1).' },
    ],
  },
  {
    id: 'api-tilemap',
    category: 'class',
    title: 'Tilemap',
    subtitle: 'Live proxy to a 2D Tilemap component with greedy auto-merged colliders',
    summary: 'Returned by entity.get_tilemap() or entity.add_tilemap(...). Read, paint, fill, or erase individual grid cells at runtime with automatic collider re-merging.',
    seeAlso: ['comp-tilemap', 'api-entity'],
    properties: [
      { name: 'enabled', py: 'tm.enabled', type: 'bool', desc: 'Master enable toggle for tile rendering and collision.' },
      { name: 'object_id', py: 'tm.object_id', type: 'str', desc: 'Sprite sheet asset used to render tiles.' },
      { name: 'tile_size', py: 'tm.tile_size', type: 'float', desc: 'World-unit size of each grid cell (0.25..8.0).' },
      { name: 'width / height', py: 'tm.width / tm.height', type: 'int (read-only)', desc: 'Grid dimensions in columns and rows.' },
      { name: 'generate_colliders', py: 'tm.generate_colliders', type: 'bool', desc: 'Whether solid tiles automatically generate merged AABB colliders.' },
      { name: 'physics_layer', py: 'tm.physics_layer', type: 'int', desc: 'Physics layer index (0..31) for merged colliders.' },
      { name: 'merged_collider_count', py: 'tm.merged_collider_count', type: 'int (read-only)', desc: 'Current number of greedy-merged AABB rectangles generated from painted tiles.' },
    ],
    methods: [
      { name: 'get_tile', sig: 'tm.get_tile(col: int, row: int) -> int', desc: 'Returns the tile frame index at (col, row), or -1 if empty or out of bounds.' },
      { name: 'set_tile', sig: 'tm.set_tile(col: int, row: int, tile_id: int) -> None', desc: 'Sets cell (col, row) to tile_id (>=0) or clears it (-1) and marks colliders for automatic re-merge.' },
      { name: 'fill_rect', sig: 'tm.fill_rect(col: int, row: int, width: int, height: int, tile_id: int) -> None', desc: 'Fills a rectangular grid region with tile_id (or -1 to carve).' },
      { name: 'clear', sig: 'tm.clear() -> None', desc: 'Clears all tiles in the grid to -1.' },
      { name: 'world_to_cell', sig: 'tm.world_to_cell(position: Vec2) -> tuple[int, int]', desc: 'Converts a world-space Vec2 to grid (col, row).' },
      { name: 'cell_to_world', sig: 'tm.cell_to_world(col: int, row: int) -> Vec2', desc: 'Returns the world-space center Vec2 of cell (col, row).' },
    ],
  },
  {
    id: 'api-raycast',
    category: 'class',
    title: 'Raycast',
    subtitle: 'Live proxy to a Raycast Sensor component on an entity',
    summary: 'Returned by entity.get_raycast("name") or automatically hydrated onto any script field typed as shawnty.Raycast (e.g. sight: shawnty.Raycast = "sight"). Every query casts live against the current physics world.',
    seeAlso: ['comp-raycast', 'api-raycasthit', 'api-collider', 'guide-raycast'],
    properties: [
      { name: 'name', py: 'ray.name', type: 'str', desc: 'Sensor name on the entity.' },
      {
        name: 'enabled',
        py: 'ray.enabled',
        type: 'bool',
        desc: 'Disabled sensors always return False from is_colliding() and None from cast().',
        example: `self.sight.enabled = False  # Blind the enemy temporarily`,
      },
      {
        name: 'offset',
        py: 'ray.offset',
        type: 'Vec2',
        desc: 'Local ray start point relative to entity center.',
        parts: [
          { name: '.x', desc: 'Horizontal local start offset' },
          { name: '.y', desc: 'Vertical local start offset' },
        ],
        note: 'Returns a Vec2 copy — assign a new Vec2 to update only .x or .y.',
        example: `from shawnty import Vec2
off = self.ledge_ray.offset
self.ledge_ray.offset = Vec2(0.6 * self.facing, off.y)`,
      },
      {
        name: 'direction',
        py: 'ray.direction',
        type: 'Vec2',
        desc: 'Ray direction vector (normalized automatically when cast).',
        parts: [
          { name: '.x', desc: 'Horizontal direction' },
          { name: '.y', desc: 'Vertical direction' },
        ],
        note: 'Returns a Vec2 copy — assign a new Vec2 to update direction.',
        example: `from shawnty import Vec2
self.wall_ray.direction = Vec2(self.facing, 0.0)`,
      },
      { name: 'length', py: 'ray.length', type: 'float', desc: 'Maximum cast distance in world units.', example: `self.sight.length = 8.0` },
      { name: 'rotate_with_entity', py: 'ray.rotate_with_entity', type: 'bool', desc: 'Rotate offset and direction with the entity Transform rotation.' },
      { name: 'hit_triggers', py: 'ray.hit_triggers', type: 'bool', desc: 'Whether trigger colliders are detected.' },
      {
        name: 'layer_mask',
        py: 'ray.layer_mask',
        type: 'int (bitmask)',
        desc: '32-bit Physics Layer filter mask (layer i = 1 << i).',
        example: `self.sight.layer_mask = (1 << 1) | (1 << 2)  # Ground + Player`,
      },
    ],
    methods: [
      {
        name: 'cast',
        sig: 'ray.cast() -> RaycastHit | None',
        desc: 'Run the raycast once and get the full RaycastHit object (entity, point, normal, distance), or None.',
        example: `hit = self.sight.cast()
if hit:
    print(hit.entity.get_name(), hit.point.x, hit.point.y, hit.distance)`,
      },
      { name: 'is_colliding', sig: 'ray.is_colliding() -> bool', desc: 'Fast True/False check for whether the ray currently hits a matching collider.' },
      { name: 'get_collider', sig: 'ray.get_collider() -> Entity | None', desc: 'Return the hit Entity, or None.' },
      { name: 'get_point', sig: 'ray.get_point() -> Vec2', desc: 'World-space hit point (.x, .y) — Vec2(0, 0) if nothing was hit.' },
      { name: 'get_normal', sig: 'ray.get_normal() -> Vec2', desc: 'Outward unit surface normal (.x, .y) at the hit point.' },
      { name: 'get_distance', sig: 'ray.get_distance() -> float', desc: 'Distance from ray origin to hit point (0.0 if no hit).' },
      { name: 'get_origin', sig: 'ray.get_origin() -> Vec2', desc: 'Computed world-space ray start point (ideal for spawning muzzle bullets).' },
      { name: 'get_world_direction', sig: 'ray.get_world_direction() -> Vec2', desc: 'Normalized world-space ray direction after entity rotation.' },
    ],
    examples: [
      {
        title: 'Patrol enemy that turns around at ledges or walls',
        code: `import shawnty
from shawnty import Vec2

class PatrolEnemy:
    wall_ray: shawnty.Raycast = "wall_ray"
    ledge_ray: shawnty.Raycast = "ledge_ray"
    speed = 3.0
    facing = 1.0

    def OnUpdate(self, entity, dt, input):
        hit_wall = self.wall_ray and self.wall_ray.is_colliding()
        no_ground = self.ledge_ray and not self.ledge_ray.is_colliding()
        if hit_wall or no_ground:
            self.facing *= -1.0
            if self.wall_ray:
                self.wall_ray.direction = Vec2(self.facing, 0.0)
            if self.ledge_ray:
                off = self.ledge_ray.offset
                self.ledge_ray.offset = Vec2(0.6 * self.facing, off.y)
        rb = entity.get_rigidbody()
        if rb:
            rb.velocity = Vec2(self.facing * self.speed, rb.velocity.y)`,
      },
    ],
  },
  {
    id: 'api-raycasthit',
    category: 'class',
    title: 'RaycastHit',
    subtitle: 'Result returned by shawnty.raycast(), box_cast(), circle_cast(), or ray.cast()',
    summary: 'Read-only impact snapshot describing what a physics cast struck, where it hit, and how far away it was.',
    seeAlso: ['api-raycast', 'api-shawnty'],
    properties: [
      { name: 'entity', py: 'hit.entity', type: 'Entity', desc: 'The Entity whose collider was struck.' },
      {
        name: 'point',
        py: 'hit.point',
        type: 'Vec2',
        desc: 'Exact world-space impact coordinates.',
        parts: [
          { name: '.x', desc: 'Impact X coordinate' },
          { name: '.y', desc: 'Impact Y coordinate' },
        ],
        example: `hit = self.sight.cast()
if hit:
    shawnty.spawn("spark", hit.point)
    hit_x = hit.point.x`,
      },
      {
        name: 'normal',
        py: 'hit.normal',
        type: 'Vec2',
        desc: 'Unit vector pointing straight out of the hit surface (for example Vec2(0, 1) on a flat floor, Vec2(-1, 0) on a right wall).',
        parts: [
          { name: '.x', desc: 'Horizontal normal component' },
          { name: '.y', desc: 'Vertical normal component' },
        ],
        example: `if hit and hit.normal.y > 0.7:
    print("Landed on a flat floor")`,
      },
      { name: 'distance', py: 'hit.distance', type: 'float', desc: 'Distance in world units from the ray start to the impact point.' },
    ],
    examples: [],
  },
  {
    id: 'api-transform',
    category: 'class',
    title: 'Transform (API)',
    subtitle: 'Python proxy returned by entity.get_transform()',
    summary: 'Read or modify an entity’s position, parent-relative offset, size, and rotation in radians from Python.',
    seeAlso: ['comp-transform', 'api-vec2'],
    properties: [
      {
        name: 'position',
        py: 'tr.position',
        type: 'Vec2',
        desc: 'World-space center position in units.',
        parts: [
          { name: '.x', desc: 'Horizontal position (+X right)' },
          { name: '.y', desc: 'Vertical position (+Y up)' },
        ],
        note: 'Returns a Vec2 copy — assign a new Vec2 back to change only .x or .y.',
        example: `from shawnty import Vec2
tr = entity.get_transform()
if tr:
    tr.position = Vec2(tr.position.x + 1.0, tr.position.y)`,
      },
      {
        name: 'local_position',
        py: 'tr.local_position',
        type: 'Vec2',
        desc: 'Position relative to the parent entity when nested in Hierarchy.',
        parts: [
          { name: '.x', desc: 'Local X offset from parent' },
          { name: '.y', desc: 'Local Y offset from parent' },
        ],
        example: `from shawnty import Vec2
tr.local_position = Vec2(0.5, tr.local_position.y)`,
      },
      {
        name: 'size',
        py: 'tr.size',
        type: 'Vec2',
        desc: 'Width and height in world units.',
        parts: [
          { name: '.x', desc: 'Width in world units' },
          { name: '.y', desc: 'Height in world units' },
        ],
        example: `from shawnty import Vec2
tr.size = Vec2(tr.size.x, 2.0)  # Change height only`,
      },
      {
        name: 'rotation',
        py: 'tr.rotation',
        type: 'float (rad)',
        desc: 'Counter-clockwise rotation angle in radians.',
        example: `import math
tr.rotation = math.radians(45)`,
      },
    ],
    methods: [
      {
        name: 'get_world_position',
        sig: 'tr.get_world_position() -> Vec2',
        desc: 'Compute world-space position including any parent transforms.',
        example: `world_pos = tr.get_world_position()
print(world_pos.x, world_pos.y)`,
      },
    ],
    examples: [],
  },
  {
    id: 'api-rigidbody',
    category: 'class',
    title: 'RigidBody (API)',
    subtitle: 'Python proxy returned by entity.get_rigidbody()',
    summary: 'Read or set physics velocity, apply forces or instant impulses, and adjust gravity, drag, mass, or bounce at runtime.',
    seeAlso: ['comp-rigidbody', 'api-vec2'],
    properties: [
      {
        name: 'velocity',
        py: 'rb.velocity',
        type: 'Vec2',
        desc: 'Current linear speed in world units per second.',
        parts: [
          { name: '.x', desc: 'Horizontal velocity (+ right, - left)' },
          { name: '.y', desc: 'Vertical velocity (+ up, - falling down)' },
        ],
        note: 'Returns a Vec2 copy — to change ONLY horizontal speed without breaking gravity/jumping, copy rb.velocity.y into a new Vec2.',
        example: `from shawnty import Vec2

rb = entity.get_rigidbody()
if rb:
    # Read single axis speed
    vx = rb.velocity.x
    vy = rb.velocity.y

    # Change ONLY horizontal speed, keep vertical velocity untouched
    rb.velocity = Vec2(6.0, vy)

    # Stop vertical fall only
    rb.velocity = Vec2(vx, 0.0)`,
      },
      {
        name: 'drag / damping',
        py: 'rb.drag / rb.damping',
        type: 'float',
        desc: 'Linear velocity damping slowing movement each second (drag and damping are aliases).',
        example: `rb.damping = 3.0`,
      },
      {
        name: 'gravity_scale',
        py: 'rb.gravity_scale',
        type: 'float',
        desc: 'Multiplier on world gravity (-9.81 u/s²).',
        example: `rb.gravity_scale = 0.5`,
      },
      {
        name: 'use_gravity',
        py: 'rb.use_gravity',
        type: 'bool',
        desc: 'Enable or disable gravity on this body.',
        example: `rb.use_gravity = False`,
      },
      {
        name: 'elasticity',
        py: 'rb.elasticity',
        type: 'float (0-1)',
        desc: 'Bounce restitution (0 = no bounce, 1 = full elastic bounce).',
        example: `rb.elasticity = 0.7`,
      },
      {
        name: 'mass',
        py: 'rb.mass',
        type: 'float',
        desc: 'Inertial mass used when applying forces and impulses.',
        example: `rb.mass = 1.5`,
      },
    ],
    methods: [
      {
        name: 'add_force',
        sig: 'rb.add_force(force: Vec2) -> None',
        desc: 'Apply a continuous push for this frame (use inside OnUpdate for thrusters, wind, or conveyor belts).',
        example: `from shawnty import Vec2
rb.add_force(Vec2(0.0, 25.0))  # Upward jetpack thrust`,
      },
      {
        name: 'apply_impulse',
        sig: 'rb.apply_impulse(impulse: Vec2) -> None',
        desc: 'Apply a one-shot instant velocity kick scaled by mass (ideal for jumps, dash bursts, and knockback).',
        example: `from shawnty import Vec2
rb.apply_impulse(Vec2(-8.0, 6.0))  # Knockback up-left`,
      },
    ],
    examples: [],
  },
  {
    id: 'api-collider',
    category: 'class',
    title: 'Collider (API)',
    subtitle: 'Python proxy returned by entity.get_collider()',
    summary: 'Toggle trigger behavior or dynamically switch Physics Layer and Collides With bitmasks from Python.',
    seeAlso: ['comp-collider', 'api-raycast'],
    properties: [
      {
        name: 'is_trigger',
        py: 'col.is_trigger',
        type: 'bool',
        desc: 'True = overlap events only (no blocking); False = solid physics blocking.',
        example: `col.is_trigger = True`,
      },
      {
        name: 'layer',
        py: 'col.layer',
        type: 'int (0-31)',
        desc: 'Physics Layer slot occupied by this collider.',
        example: `col.layer = 2`,
      },
      {
        name: 'layer_mask',
        py: 'col.layer_mask',
        type: 'int (32-bit)',
        desc: 'Bitmask of Physics Layers this collider interacts with (layer i = 1 << i).',
        example: `col.layer_mask &= ~(1 << 3)  # Ignore layer 3
col.layer_mask |= (1 << 3)   # Re-enable layer 3`,
      },
    ],
    examples: [
      {
        title: 'Temporarily ignore Enemy layer (layer 3) for invincibility',
        code: `col = entity.get_collider()
if col:
    col.layer_mask &= ~(1 << 3)  # Ignore layer 3`,
      },
    ],
  },
  {
    id: 'api-controller',
    category: 'class',
    title: 'Controller (API)',
    subtitle: 'Python proxy returned by entity.get_controller()',
    summary: 'Modify movement mode and tuning values live from Python; changes automatically replicate to the owning client so movement prediction stays synchronized.',
    seeAlso: ['comp-controller', 'guide-car', 'guide-platformer'],
    properties: [
      { name: 'type', py: 'ctrl.type', type: 'str', desc: '"platformer" | "topdown" | "car" | "spaceship" | "none".', example: `ctrl.type = "car"` },
      { name: 'speed', py: 'ctrl.speed', type: 'float', desc: 'Target move / top speed in units/sec.', example: `ctrl.speed = 16.0` },
      { name: 'acceleration', py: 'ctrl.acceleration', type: 'float', desc: 'Acceleration rate (0 = instant).' },
      { name: 'damping', py: 'ctrl.damping', type: 'float', desc: 'Coasting / movement damping.' },
      { name: 'jump', py: 'ctrl.jump', type: 'float', desc: 'Platformer jump impulse.' },
      { name: 'fall_gravity', py: 'ctrl.fall_gravity', type: 'float', desc: 'Extra gravity multiplier when falling.' },
      { name: 'max_fall_speed', py: 'ctrl.max_fall_speed', type: 'float', desc: 'Terminal fall speed cap (0 = unlimited).' },
      { name: 'air_control', py: 'ctrl.air_control', type: 'float', desc: 'Airborne control factor (0–1).' },
      { name: 'coyote_time', py: 'ctrl.coyote_time', type: 'float', desc: 'Coyote jump window in seconds.' },
      { name: 'ground_check_dist', py: 'ctrl.ground_check_dist', type: 'float', desc: 'Ground probe distance below feet.' },
      {
        name: 'ground_categories',
        py: 'ctrl.ground_categories',
        type: 'list[str]',
        desc: 'List of entity categories treated as jumpable ground.',
        example: `ctrl.ground_categories = ["Ground", "Platform"]`,
      },
      {
        name: 'turn_speed / grip / brake_force / reverse_factor / min_steer_speed',
        py: 'ctrl.turn_speed, ctrl.grip, ...',
        type: 'float',
        desc: 'Vehicle & spaceship steering, drift grip, braking, reverse ratio, and minimum steer speed.',
        example: `ctrl.turn_speed = 3.5
ctrl.grip = 4.0`,
      },
      { name: 'freeze', py: 'ctrl.freeze', type: 'bool', desc: 'Enable F-key freeze toggle.' },
    ],
    examples: [],
  },
  {
    id: 'api-animator',
    category: 'class',
    title: 'Animator (API)',
    subtitle: 'Python proxy returned by entity.get_animator()',
    summary: 'Play, stop, check, and speed-adjust spritesheet animation clips from Python.',
    seeAlso: ['comp-animator', 'api-sprite'],
    properties: [
      {
        name: 'is_playing',
        py: 'anim.is_playing',
        type: 'bool (read-only)',
        desc: 'True while an animation clip is currently playing.',
        example: `if not anim.is_playing:
    anim.play("idle", loop=True)`,
      },
    ],
    methods: [
      {
        name: 'play',
        sig: 'anim.play(clip_name: str, loop: bool = True) -> None',
        desc: 'Start playing a named animation clip. Calling play() with the already-active clip keeps it running smoothly.',
        example: `anim.play("run", loop=True)`,
      },
      { name: 'stop', sig: 'anim.stop() -> None', desc: 'Stop playback immediately.' },
      { name: 'has_animation', sig: 'anim.has_animation(clip_name: str) -> bool', desc: 'Check whether a clip exists before playing it.' },
      { name: 'set_speed', sig: 'anim.set_speed(speed: float) -> None', desc: 'Adjust playback speed multiplier (1.0 = normal).' },
    ],
    examples: [],
  },
  {
    id: 'api-sprite',
    category: 'class',
    title: 'Sprite (API)',
    subtitle: 'Python proxy returned by entity.get_sprite()',
    summary: 'Swap sprite assets, frames, or visual render sorting layer at runtime.',
    seeAlso: ['comp-sprite', 'api-animator'],
    properties: [
      { name: 'object_id', py: 'sprite.object_id', type: 'str', desc: 'Active sprite asset name.', example: `sp.object_id = "hero_damaged"` },
      { name: 'frame', py: 'sprite.frame', type: 'int', desc: '0-based active frame index inside the spritesheet.', example: `sp.frame = 2` },
      { name: 'layer', py: 'sprite.layer', type: 'str', desc: 'Visual draw layer: "Background" | "Foreground" | "Player" | "UI".', example: `sp.layer = "Player"` },
    ],
    examples: [],
  },
  {
    id: 'api-input',
    category: 'class',
    title: 'Input',
    subtitle: 'Per-player keyboard, mouse, and world-aim input state',
    summary: 'Passed into OnStart, OnUpdate, OnCollisionEnter/Exit, and OnTriggerEnter/Exit (or fetched via player.get_input()). For non-player entities, input is empty.',
    seeAlso: ['api-shawnty', 'guide-shoot'],
    methods: [
      {
        name: 'is_key_down',
        sig: 'input.is_key_down(key: int) -> bool',
        desc: 'True every frame while the key is held down (best for continuous movement or sprinting).',
        example: `if input.is_key_down(shawnty.KEY_SHIFT):
    print("Sprinting...")`,
      },
      {
        name: 'is_key_pressed',
        sig: 'input.is_key_pressed(key: int) -> bool',
        desc: 'True only on the single tick the key was first pressed (best for jumping, interacting, or firing once).',
        example: `if input.is_key_pressed(shawnty.KEY_E):
    print("Interact pressed!")`,
      },
      { name: 'is_key_released', sig: 'input.is_key_released(key: int) -> bool', desc: 'True only on the tick the key was released.' },
      { name: 'is_mouse_down', sig: 'input.is_mouse_down(button: int) -> bool', desc: 'True every frame while the mouse button is held (e.g. automatic fire).' },
      { name: 'is_mouse_pressed', sig: 'input.is_mouse_pressed(button: int) -> bool', desc: 'True only on the frame the mouse button was clicked.' },
      {
        name: 'get_aim',
        sig: 'input.get_aim() -> Vec2',
        desc: 'World-space point (.x, .y) directly under the player’s mouse cursor (ideal for aiming projectiles or facing the cursor).',
        example: `aim = input.get_aim()
direction = (aim - entity.position).normalized()
# Check if cursor is to the left or right of player
facing_right = aim.x >= entity.position.x`,
      },
      { name: 'get_mouse_position', sig: 'input.get_mouse_position() -> Vec2', desc: 'Screen-space mouse position (.x, .y) in pixels.' },
    ],
    examples: [],
  },
  {
    id: 'api-lifecycle',
    category: 'class',
    title: 'Script Lifecycle Callbacks',
    subtitle: 'Methods the engine calls automatically on your Python class',
    summary: 'Define only the callbacks you need on your script class. All callbacks run on the authoritative server.',
    seeAlso: ['comp-script', 'api-exports', 'api-entity'],
    methods: [
      {
        name: 'OnStart',
        sig: 'def OnStart(self, entity, input):',
        desc: 'Called once when the entity enters the scene or spawns. Use it to initialize per-instance state like self.hp.',
        example: `def OnStart(self, entity, input):
    self.start_pos = entity.position
    self.hp = 100`,
      },
      {
        name: 'OnUpdate',
        sig: 'def OnUpdate(self, entity, dt, input):',
        desc: 'Called every server tick (60 Hz) with delta time dt in seconds. Multiply speeds by dt so motion stays frame-rate independent.',
        example: `def OnUpdate(self, entity, dt, input):
    pos = entity.position
    entity.position = Vec2(pos.x + 2.0 * dt, pos.y)`,
      },
      { name: 'OnDestroy', sig: 'def OnDestroy(self, entity):', desc: 'Called when the entity is destroyed or the scene unloads (clean up timers or spawn loot here).' },
      {
        name: 'OnCollisionEnter',
        sig: 'def OnCollisionEnter(self, entity, other, input):',
        desc: 'Called once when two solid colliders start touching.',
        example: `def OnCollisionEnter(self, entity, other, input):
    if other.get_category() == "Hazard":
        entity.position = self.start_pos`,
      },
      { name: 'OnCollisionExit', sig: 'def OnCollisionExit(self, entity, other, input):', desc: 'Called when two solid colliders stop touching.' },
      {
        name: 'OnTriggerEnter',
        sig: 'def OnTriggerEnter(self, entity, other, input):',
        desc: 'Called when another collider enters a trigger zone (Is Trigger = True).',
        example: `def OnTriggerEnter(self, entity, other, input):
    if other.get_category() == "Player":
        entity.destroy()`,
      },
      { name: 'OnTriggerExit', sig: 'def OnTriggerExit(self, entity, other, input):', desc: 'Called when another collider leaves a trigger zone.' },
      { name: 'OnPlayerJoined', sig: 'def OnPlayerJoined(self, entity, player):', desc: 'Called on every script when a multiplayer client connects.' },
      { name: 'OnPlayerLeft', sig: 'def OnPlayerLeft(self, entity, player):', desc: 'Called on every script when a multiplayer client disconnects.' },
    ],
    examples: [],
  },
  {
    id: 'api-exports',
    category: 'class',
    title: 'Inspector Export Annotations',
    subtitle: 'Expose Unity-style slots, sliders, color pickers, and raycast refs from Python',
    summary: 'Declare typed class attributes or comment decorators inside your Python class to turn them into rich Inspector controls automatically.',
    seeAlso: ['comp-script', 'comp-raycast'],
    properties: [
      {
        name: 'var: shawnty.Prefab = "bullet"',
        type: 'Prefab Slot',
        desc: 'Drag-and-drop Prefab picker. Pass self.var directly to shawnty.spawn().',
        example: `bullet: shawnty.Prefab = "bullet"
# Later in OnUpdate:
shawnty.spawn(self.bullet, entity.position)`,
      },
      { name: 'var: shawnty.Sprite = "box"', type: 'Sprite Slot', desc: 'Drag-and-drop Sprite picker with thumbnail preview.' },
      { name: 'var: shawnty.Scene = "scenes/main.scene"', type: 'Scene Slot', desc: 'Scene dropdown picker (pass to shawnty.change_scene).' },
      { name: 'var: shawnty.Entity = "Door"', type: 'Entity Slot', desc: 'Pick an entity name from the current scene (pass to shawnty.find).' },
      {
        name: 'var: shawnty.Raycast = "sight"',
        type: 'Raycast Slot',
        desc: 'Pick a Raycast Sensor on this entity; automatically hydrated to a live shawnty.Raycast object at runtime.',
        example: `sight: shawnty.Raycast = "sight"
# In OnUpdate:
if self.sight and self.sight.is_colliding():
    print("Hit!")`,
      },
      {
        name: 'var: shawnty.Vec2 = Vec2(0, 1)',
        type: 'Vec2 Field',
        desc: 'Editable X / Y vector input in the Inspector; hydrated to a shawnty.Vec2 with .x and .y.',
        parts: [
          { name: '.x', desc: 'Horizontal value editable in Inspector' },
          { name: '.y', desc: 'Vertical value editable in Inspector' },
        ],
        example: `muzzle: shawnty.Vec2 = Vec2(0.8, 0.2)
# Access one part:
spawn_x = entity.position.x + self.muzzle.x`,
      },
      { name: '# @export_range(0, 100, 1) hp', type: 'Range Slider', desc: 'Renders a slider + numeric input clamped to (min, max, step).' },
      { name: '# @export_color tint', type: 'Color Picker', desc: 'Renders a hex color swatch picker.' },
      { name: '# @export_enum(Red, Blue) team', type: 'Dropdown', desc: 'Renders a custom dropdown list of string options.' },
      { name: '# @header("Combat")', type: 'Section Header', desc: 'Adds a visual divider heading above the next property in the Inspector.' },
    ],
    examples: [
      {
        title: 'Rich Inspector fields in one script',
        code: `import shawnty
from shawnty import Vec2

class Weapon:
    # @header("Projectile")
    bullet: shawnty.Prefab = "bullet"
    muzzle_offset: shawnty.Vec2 = Vec2(0.8, 0.0)
    # @export_range(5, 40, 1) speed
    speed = 18
    # @export_enum(Single, Burst, Auto) fire_mode
    fire_mode = "Single"
    sight: shawnty.Raycast = "aim_ray"`,
      },
    ],
  },

  // =========================================================================
  // RECIPES (Task-focused quick guides)
  // =========================================================================
  {
    id: 'guide-platformer',
    category: 'guide',
    title: 'Recipe: Tune a Snappy Platformer',
    subtitle: 'Tilemaps, Coyote Time, Fall Gravity, Camera Bounds & Game Juice',
    summary: 'Paint crisp non-stretched floors using the Tilemap component (with Auto-Merged Colliders so players never snag on tile seams), set Main Camera Follow + Deadzone + World Bounds, and tune Coyote Time & Fall Gravity in the Player prefab.',
    seeAlso: ['comp-tilemap', 'comp-controller', 'comp-camera-spawn', 'guide-juice'],
    examples: [
      {
        title: 'Recommended platformer numbers',
        code: `# In Player Prefab Inspector:
# RigidBody: Dynamic, Use Gravity = True, Gravity Scale = 2.0, Linear Damping = 2.0
# Controller: Mode = Platformer
#   Move Speed = 6.5 | Jump Impulse = 18 | Fall Gravity = 1.6
#   Coyote Time = 0.08 | Air Control = 0.85
#   What is Ground = [Ground, Environment]`,
      },
    ],
  },
  {
    id: 'guide-car',
    category: 'guide',
    title: 'Recipe: 2D Top-Down Car with Nitro',
    subtitle: 'Car Controller + Shift boost + SFX, particles & screen shake',
    summary: 'Set Player prefab Controller Mode to Car / 2D Vehicle, paint track barriers with a Tilemap component, and combine Shift nitro with shawnty.play_sound(), shawnty.emit_particles(), and shawnty.camera_shake().',
    seeAlso: ['comp-controller', 'comp-tilemap', 'guide-juice', 'guide-hud'],
    examples: [
      {
        title: 'car_nitro.py',
        code: `import shawnty

class CarNitro:
    normal_speed = 12.0
    nitro_speed = 20.0

    def OnUpdate(self, entity, dt, input):
        ctrl = entity.get_controller()
        rb = entity.get_rigidbody()
        if ctrl:
            boosting = input.is_key_down(shawnty.KEY_SHIFT)
            ctrl.speed = self.nitro_speed if boosting else self.normal_speed
        if rb:
            spd = int(rb.velocity.length() * 10)
            shawnty.set_hud("speed", f"Speed: {spd} km/h", x=24, y=24, player=entity)`,
      },
    ],
  },
  {
    id: 'guide-shoot',
    category: 'guide',
    title: 'Recipe: Shoot Prefab Bullets Toward Cursor',
    subtitle: 'Inspector Prefab slot + mouse aim + trigger damage',
    summary: 'Create a "bullet" prefab with a Sprite, Trigger Collider, and Kinematic RigidBody, then attach this shooter script to your Player prefab and drag the bullet prefab into the Inspector slot.',
    seeAlso: ['api-exports', 'api-input', 'api-shawnty'],
    examples: [
      {
        title: 'shooter.py',
        code: `import shawnty

class Shooter:
    bullet_prefab: shawnty.Prefab = "bullet"
    bullet_speed = 16.0

    def OnUpdate(self, entity, dt, input):
        if input.is_mouse_pressed(shawnty.MOUSE_LEFT) and self.bullet_prefab:
            direction = (input.get_aim() - entity.position).normalized()
            if direction.length() < 0.01:
                direction = shawnty.Vec2.right()
            bullet = shawnty.spawn(self.bullet_prefab, entity.position + direction * 0.9)
            rb = bullet.get_rigidbody()
            if rb:
                rb.velocity = direction * self.bullet_speed
            shawnty.after(2.0, lambda: bullet.is_alive() and bullet.destroy())`,
      },
    ],
  },
  {
    id: 'guide-raycast',
    category: 'guide',
    title: 'Recipe: Enemy Vision with Raycast Sensor & Physics Layers',
    subtitle: 'Visual viewport ray aiming + layer filtering + Python ref',
    summary: '1) Add a Raycast Sensor component to an enemy and name it "sight". 2) Drag its cyan arrow tip in the Viewport to aim. 3) Under Target Layers, enable Player and Ground (so walls block vision). 4) Declare sight: shawnty.Raycast = "sight" in your script.',
    seeAlso: ['comp-raycast', 'api-raycast', 'comp-collider'],
    examples: [
      {
        title: 'guard_ai.py',
        code: `import shawnty

class GuardAI:
    sight: shawnty.Raycast = "sight"
    chase_speed = 4.0

    def OnUpdate(self, entity, dt, input):
        if not self.sight:
            return
        hit = self.sight.cast()
        if hit and hit.entity.get_category() == "Player":
            direction = (hit.entity.position - entity.position).normalized()
            rb = entity.get_rigidbody()
            if rb:
                rb.velocity = direction * self.chase_speed`,
      },
    ],
  },
  {
    id: 'guide-hud',
    category: 'guide',
    title: 'Recipe: Multiplayer Scoreboard & Player Join HUD',
    subtitle: 'Sync live score and player counts across all connected clients',
    summary: 'Attach a Manager script to any empty entity in your scene. Use OnPlayerJoined / OnPlayerLeft and shawnty.set_hud() to update HUD text for everyone or for a single player.',
    seeAlso: ['api-shawnty', 'api-lifecycle'],
    examples: [
      {
        title: 'game_manager.py',
        code: `import shawnty

class GameManager:
    def OnStart(self, entity, input):
        self.refresh_hud()

    def OnPlayerJoined(self, entity, player):
        self.refresh_hud()

    def OnPlayerLeft(self, entity, player):
        self.refresh_hud()

    def refresh_hud(self):
        count = len(shawnty.get_players())
        shawnty.set_hud("players", f"Players Online: {count}", x=24, y=24, color=(0.75, 0.95, 1.0))`,
      },
    ],
  },
  {
    id: 'guide-effectors',
    category: 'guide',
    title: 'Recipe: 0ms Predicted Trampolines, Boost Pads & Gravity Wells',
    subtitle: 'Zero-lag multiplayer physics zones authored in the Inspector or spawned from Python',
    summary: 'Because Python scripts run only on the authoritative server, setting rb.velocity directly inside OnTriggerEnter introduces one round-trip of latency on the client. Instead, attach a Physics Effector component (or call entity.add_effector() from Python) so both client and server simulate the exact same bounce, boost, wind, radial pull, or surface drag at 0ms — and use Python alongside it for HUD feedback, scoring, cooldowns, or dynamic aiming.',
    seeAlso: ['comp-effector', 'api-effector', 'comp-collider'],
    examples: [
      {
        title: 'Editor-placed Bounce Pad + Python HUD feedback',
        code: `# 1. On your Bounce Pad entity in the Inspector:
#    - Add Component -> Collider (Is Trigger = True)
#    - Add Component -> Physics Effector (Mode = Bounce, Direction = [0, 1], Strength = 21)
# 2. Optionally attach a lightweight script for HUD/scoring or dynamic power-ups:
import shawnty

class SuperPad:
    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player":
            shawnty.set_hud("alert", "BOING!", x=24, y=56, color=(0.35, 0.92, 0.85), player=other)
            shawnty.after(0.8, lambda: shawnty.clear_hud("alert", player=other))`,
      },
      {
        title: 'Spawn a temporary 0ms predicted Shockwave / Gravity Well from Python',
        code: `import shawnty
from shawnty import Vec2

class RepulsorAbility:
    def OnUpdate(self, entity, dt, input):
        if input.is_key_pressed(shawnty.KEY_E):
            zone = shawnty.create_entity(
                "RepulsorWave",
                position=entity.position,
                size=Vec2(5.0, 5.0),
                collider="trigger",
            )
            # Positive strength pushes outward; negative strength pulls inward like a black hole
            zone.add_effector(mode="radial", strength=45.0)
            shawnty.after(0.35, lambda: zone.is_alive() and zone.destroy())`,
      },
    ],
  },
  {
    id: 'guide-juice',
    category: 'guide',
    title: 'Recipe: Game Juice (Audio, Particles & Screen Shake)',
    subtitle: 'Sync sound effects, GPU particle bursts & trauma shake to every player',
    summary: 'Combine shawnty.play_sound(), shawnty.emit_particles() / entity.burst_particles(), and shawnty.camera_shake() on hits, pickups, boosts, and checkpoints. Pass player=other to target a single client, or entity=entity for spatial falloff across all nearby clients.',
    seeAlso: ['comp-audio', 'comp-particles', 'comp-camera-spawn', 'api-shawnty'],
    examples: [
      {
        title: 'Pickup & impact feedback in Python',
        code: `import shawnty

class JuicyPickup:
    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        # Spatial SFX heard by nearby players
        shawnty.play_sound("coin", volume=0.8, entity=entity)
        # GPU spark burst at the pickup's world position
        shawnty.emit_particles(
            entity.position,
            count=18,
            color=(1.0, 0.92, 0.35, 1.0),
            color_end=(1.0, 0.45, 0.1, 0.0),
            speed=4.2,
            spread=360.0,
            shape="spark",
        )
        # Subtle trauma shake only for the player who grabbed it
        shawnty.camera_shake(0.22, 0.16, player=other)
        entity.destroy()`,
      },
    ],
  },
  {
    id: 'guide-atmosphere',
    category: 'guide',
    title: 'Recipe: Parallax Depth & Dynamic 2D Lighting',
    subtitle: 'Seamless scrolling backdrops, ambient mood tint & pulsing Point/Spot lights',
    summary: 'Attach a Parallax component to sky, starfield, or floor deck entities (with scrollFactor < 1.0 for depth or 1.0 + Repeat X/Y for endless tiled floors). Set Scene Ambient Light in the Inspector, then attach Light2D components to torches, headlights, crystals, and hazards — or animate them dynamically from Python.',
    seeAlso: ['comp-parallax', 'comp-light2d', 'api-light2d', 'api-parallax'],
    examples: [
      {
        title: 'Flickering torch & dynamic day/night shift',
        code: `import math
import shawnty

class FlickeringTorch:
    base_intensity = 1.4
    base_radius = 6.5

    def OnUpdate(self, entity, dt, input):
        light = entity.get_light()
        if light:
            t = shawnty.time()
            flicker = 0.12 * math.sin(t * 14.0) + 0.06 * math.cos(t * 23.0)
            light.intensity = self.base_intensity + flicker
            light.radius = self.base_radius + flicker * 0.8

# Tip: Dim or shift the whole scene from any manager script:
# shawnty.set_ambient_light(0.18, 0.22, 0.38, 1.0)`,
      },
    ],
  },
  {
    id: 'guide-tilemap',
    category: 'guide',
    title: 'Recipe: Tilemaps, Auto-Merged Colliders & Destructible Blocks',
    subtitle: 'Crisp non-stretched worlds painted in the Viewport and mutated live at runtime',
    summary: 'Add a Tilemap component to any entity to paint crisp repeating tiles without texture stretching. Solid tiles automatically greedily merge into minimal box colliders — preventing seam snags while supporting OnCollisionEnter, raycasts, circle casts, and overlap_box queries. Scripts can also break or place tiles live with tm.set_tile(col, row, id).',
    seeAlso: ['comp-tilemap', 'api-tilemap', 'comp-collider', 'guide-platformer'],
    examples: [
      {
        title: 'Breakable brick blocks when hit by a projectile',
        code: `import shawnty

class BreakableWall:
    def OnCollisionEnter(self, entity, other, input):
        if other.get_category() != "Projectile":
            return
        tm = entity.get_tilemap()
        if not tm:
            return
        col, row = tm.world_to_cell(other.position)
        if tm.get_tile(col, row) != 0:
            tm.set_tile(col, row, 0)  # Clears tile & rebuilds merged colliders
            shawnty.play_sound("hit", volume=0.75, entity=other)
            shawnty.emit_particles(other.position, count=14, speed=4.0, spread=360.0)
            other.destroy()`,
      },
    ],
  },
  {
    id: 'guide-pixel-art',
    category: 'guide',
    title: 'Recipe: Paint & Animate Sprites in Pixel Sprite Studio',
    subtitle: 'Built-in pixel art editor with multi-frame onion skinning, palettes & instant TGA/PNG sync',
    summary: 'Open Pixel Sprite Studio from the Asset Browser ("Draw Sprite"), any Sprite card ("Paint"), the Sprite Inspector ("Draw" / "Paint"), the Sprite & Animation modal ("Edit Pixels"), or Ctrl+K. Paint single tiles or multi-frame animations right in the browser with Pencil (B), Eraser (E), Fill (G), Eyedropper (I), Line (L), Rect (R), Circle (C), Mirror X/Y (M), Onion Skin (O), and 40-step Undo/Redo — then press Ctrl+S to atomically save PNG, uncompressed 32-bit TGA, spritesheet frames, and animation clips straight into your live game server.',
    seeAlso: ['comp-sprite', 'comp-animator', 'comp-tilemap'],
    properties: [
      { name: 'Drawing Tools', py: 'B / E / G / I / L / R / C', type: 'Shortcuts', desc: 'Pencil (B), Eraser (E or right-click), Paint Bucket Fill (G), Eyedropper (I or Alt+Click), Line (L), Rectangle (R, outline or filled), and Circle/Ellipse (C).' },
      { name: 'Symmetry & Transforms', py: 'M · Flip · Rotate · Nudge', type: 'Tools', desc: 'Toggle Mirror X (M) or Mirror Y for symmetrical characters/ships; flip horizontally/vertically, rotate 90°, or nudge pixels 1px at a time with full Undo support.' },
      { name: 'Frame Timeline & Onion Skin', py: '[ / ] · O · 1–24 FPS', type: 'Animation', desc: 'Add, duplicate, reorder, or delete up to 32 frames, toggle Onion Skin (O) to trace the previous frame, and preview your loop live on dark, grid, or light backdrops.' },
      { name: 'Instant Engine Sync', py: 'Ctrl+S (Save to Project)', type: 'Pipeline', desc: 'Exports a horizontal PNG strip, converts to uncompressed bottom-up 32-bit TGA for C++ clients, updates spritesheet frame rects and the idle animation clip (preserving extra clips like run/jump), and hot-reloads the server.' },
    ],
    examples: [
      {
        title: 'Animate your painted sprite in Python',
        code: `# 1. Click "Draw Sprite" in the Asset Browser and paint a 4-frame character named "slime".
# 2. Save to Project (Ctrl+S) — ShawntyEngine creates texture, spritesheet, animations & sprite asset automatically.
# 3. Add Sprite + Animator components to an entity (or switch clips from Python):
import shawnty

class SlimeAnim:
    def OnUpdate(self, entity, dt, input):
        anim = entity.get_animator()
        rb = entity.get_rigidbody()
        if anim and rb:
            moving = abs(rb.velocity.x) > 0.2
            anim.speed = 1.4 if moving else 0.7`,
      },
    ],
  },
  {
    id: 'guide-mcp',
    category: 'guide',
    title: 'Recipe: Connect AI Agents via MCP (Claude Code, Cursor, Antigravity)',
    subtitle: 'Let external AI coding agents build, paint, script & live-debug multiplayer games',
    summary: 'Open AI Agents (MCP) from the Dashboard header or Settings -> AI Agents (MCP), create a revocable Personal API Key (shw_...), and paste the Streamable HTTP config into your agent client. Connected agents automatically receive the full engine guide (shawnty://guide) and 18 tools — including create_pixel_sprite, create_sfx, syntax-checked save_script, upsert_entity, control_server, and get_server_logs.',
    seeAlso: ['guide-pixel-art', 'guide-tilemap', 'guide-juice'],
    examples: [
      {
        title: 'Streamable HTTP MCP Config (Cursor / Antigravity / VS Code)',
        code: `{
  "mcpServers": {
    "shawnty": {
      "url": "https://shawntyengine.centralindia.cloudapp.azure.com/mcp",
      "headers": {
        "Authorization": "Bearer shw_YOUR_API_KEY_HERE"
      }
    }
  }
}`,
      },
      {
        title: 'Claude Code CLI one-liner',
        code: `claude mcp add --transport http shawnty \\
  "https://shawntyengine.centralindia.cloudapp.azure.com/mcp" \\
  --header "Authorization: Bearer shw_YOUR_API_KEY_HERE"`,
      },
    ],
  },
];

export const DOCS_BY_ID = Object.fromEntries(DOCS_ENTRIES.map((e) => [e.id, e]));

// Search both top-level entries AND individual methods/properties (Godot F1 style!)
export function searchDocs(query, category = 'all') {
  const q = String(query || '').trim().toLowerCase();
  const base = category === 'all' ? DOCS_ENTRIES : DOCS_ENTRIES.filter((e) => e.category === category);
  if (!q) {
    return base.map((e) => ({
      entryId: e.id,
      member: null,
      kind: e.category,
      title: e.title,
      subtitle: e.subtitle,
      score: 0,
    }));
  }

  const results = [];
  for (const e of base) {
    const titleLow = e.title.toLowerCase();
    const hay = `${e.title} ${e.subtitle} ${e.summary}`.toLowerCase();
    if (hay.includes(q)) {
      results.push({
        entryId: e.id,
        member: null,
        kind: e.category,
        title: e.title,
        subtitle: e.subtitle,
        score: titleLow.startsWith(q) ? 0 : titleLow.includes(q) ? 1 : 3,
      });
    }
    for (const m of e.methods || []) {
      const mLow = m.name.toLowerCase();
      if (mLow.includes(q) || m.sig.toLowerCase().includes(q) || m.desc.toLowerCase().includes(q)) {
        results.push({
          entryId: e.id,
          member: m.name,
          kind: 'method',
          title: `${e.title}.${m.name}()`,
          subtitle: m.desc,
          score: mLow === q ? 0 : mLow.startsWith(q) ? 1 : 2,
        });
      }
    }
    for (const p of e.properties || []) {
      const pLow = p.name.toLowerCase();
      const pyLow = (p.py || '').toLowerCase();
      if (pLow.includes(q) || pyLow.includes(q) || p.desc.toLowerCase().includes(q)) {
        results.push({
          entryId: e.id,
          member: p.name,
          kind: 'property',
          title: `${e.title} · ${p.name}`,
          subtitle: p.py ? `${p.py} — ${p.desc}` : p.desc,
          score: pLow === q || pyLow === q ? 0 : pLow.startsWith(q) ? 1 : 2,
        });
      }
    }
  }

  results.sort((a, b) => a.score - b.score || a.title.localeCompare(b.title));
  return results.slice(0, 50);
}

// Prefix -> API doc entry mapping for CodeMirror hover docs & F1/Ctrl+Click
const PREFIX_TO_DOC = {
  shawnty: 'api-shawnty',
  entity: 'api-entity',
  other: 'api-entity',
  player: 'api-entity',
  bullet: 'api-entity',
  target: 'api-entity',
  input: 'api-input',
  inp: 'api-input',
  rb: 'api-rigidbody',
  body: 'api-rigidbody',
  rigidbody: 'api-rigidbody',
  ctrl: 'api-controller',
  controller: 'api-controller',
  anim: 'api-animator',
  animator: 'api-animator',
  sprite: 'api-sprite',
  sp: 'api-sprite',
  col: 'api-collider',
  collider: 'api-collider',
  tr: 'api-transform',
  trans: 'api-transform',
  transform: 'api-transform',
  ray: 'api-raycast',
  raycast: 'api-raycast',
  sight: 'api-raycast',
  sensor: 'api-raycast',
  eff: 'api-effector',
  effector: 'api-effector',
  mv: 'api-mover',
  mover: 'api-mover',
  pt: 'api-particles',
  particles: 'api-particles',
  px: 'api-parallax',
  parallax: 'api-parallax',
  light: 'api-light2d',
  light2d: 'api-light2d',
  tm: 'api-tilemap',
  tilemap: 'api-tilemap',
  hit: 'api-raycasthit',
  Vec2: 'api-vec2',
};

const DIRECT_SYMBOLS = {
  shawnty: 'api-shawnty',
  Vec2: 'api-vec2',
  Entity: 'api-entity',
  Raycast: 'api-raycast',
  RaycastHit: 'api-raycasthit',
  Effector: 'api-effector',
  Mover: 'api-mover',
  ParticleEmitter: 'api-particles',
  Parallax: 'api-parallax',
  Light2D: 'api-light2d',
  Tilemap: 'api-tilemap',
  Transform: 'api-transform',
  RigidBody: 'api-rigidbody',
  Collider: 'api-collider',
  Controller: 'api-controller',
  Animator: 'api-animator',
  Sprite: 'api-sprite',
  Input: 'api-input',
  Prefab: 'api-exports',
  Scene: 'api-exports',
};

export function lookupSymbolDoc(word, objPrefix = '') {
  if (!word) return null;

  // 1. Check lifecycle callbacks directly
  const lifecycle = DOCS_BY_ID['api-lifecycle'];
  const lcMethod = lifecycle?.methods?.find((m) => m.name === word);
  if (lcMethod) {
    return { entryId: 'api-lifecycle', member: lcMethod.name, title: lcMethod.name, sig: lcMethod.sig, desc: lcMethod.desc };
  }

  // 2. Check object-prefixed member (e.g. shawnty.raycast, entity.get_raycast, self.sight.is_colliding)
  if (objPrefix) {
    const lowPref = objPrefix.toLowerCase();
    const mappedId = PREFIX_TO_DOC[objPrefix]
      || PREFIX_TO_DOC[lowPref]
      || (lowPref.endsWith('_ray') ? 'api-raycast' : null);
    if (mappedId && DOCS_BY_ID[mappedId]) {
      const entry = DOCS_BY_ID[mappedId];
      const m = (entry.methods || []).find((x) => x.name === word);
      if (m) return { entryId: entry.id, member: m.name, title: `${entry.title}.${m.name}`, sig: m.sig, desc: m.desc };
      const p = (entry.properties || []).find((x) => x.name === word || x.name.split(/\s*\/\s*/).includes(word));
      if (p) return { entryId: entry.id, member: p.name, title: `${entry.title}.${word}`, sig: `${word}: ${p.type}`, desc: p.desc };
    }
  }

  // 3. Direct class / module symbol
  const directId = DIRECT_SYMBOLS[word];
  if (directId && DOCS_BY_ID[directId]) {
    const entry = DOCS_BY_ID[directId];
    return { entryId: entry.id, member: null, title: entry.title, sig: entry.subtitle, desc: entry.summary };
  }

  // 4. Fallback: search exact method/property match across all Python API docs
  for (const entry of DOCS_ENTRIES) {
    if (entry.category !== 'class') continue;
    const m = (entry.methods || []).find((x) => x.name === word);
    if (m) return { entryId: entry.id, member: m.name, title: `${entry.title}.${m.name}`, sig: m.sig, desc: m.desc };
    const p = (entry.properties || []).find((x) => x.name === word);
    if (p) return { entryId: entry.id, member: p.name, title: `${entry.title}.${p.name}`, sig: `${p.name}: ${p.type}`, desc: p.desc };
  }

  return null;
}

// Concise Godot-style hover tooltips for Inspector fields (includes Python API name)
export const INSPECTOR_TOOLTIPS = {
  'collider.isTrigger': 'Trigger zones fire OnTriggerEnter/Exit without blocking movement (Python: col.is_trigger)',
  'collider.autoBounds': 'Match collider size to Transform Size. Uncheck to set custom Offset/Size or use Edit Collider Bounds',
  'collider.layer': 'Which Physics Layer (0-15) this collider lives on. Define names in Project Settings (Python: col.layer)',
  'collider.layerMask': 'Which Physics Layers this collider can collide with (Python: col.layer_mask)',
  'rigidbody.useGravity': 'Apply world gravity (-9.81 * Gravity Scale). Disable for top-down, car, or spaceship games (Python: rb.use_gravity)',
  'rigidbody.gravityScale': 'Multiplier on world gravity -9.81 u/s² (Python: rb.gravity_scale)',
  'rigidbody.drag': 'Linear velocity damping slowing the body smoothly over time (Python: rb.drag / rb.damping)',
  'rigidbody.elasticity': 'Bounciness from 0 (no bounce) to 1 (elastic bounce) (Python: rb.elasticity)',
  'controller.speed': 'Target move or top speed in world units/sec (Python: ctrl.speed)',
  'controller.acceleration': '0 = instant arcade movement; > 0 = smooth ramp-up (Python: ctrl.acceleration)',
  'controller.damping': 'Deceleration rate when releasing movement keys (Python: ctrl.damping)',
  'controller.jump': 'Upward jump velocity applied when grounded (Python: ctrl.jump)',
  'controller.fallGravity': 'Extra gravity multiplier while falling for tighter jumps (Python: ctrl.fall_gravity)',
  'controller.airControl': 'Horizontal movement control multiplier while in mid-air (Python: ctrl.air_control)',
  'controller.coyoteTime': 'Grace window (seconds) after walking off a ledge where jump still works (Python: ctrl.coyote_time)',
  'controller.groundCheckDist': 'How far below the collider feet to probe for ground (Python: ctrl.ground_check_dist)',
  'controller.turnSpeed': 'Vehicle/spaceship steering speed in rad/s (Python: ctrl.turn_speed)',
  'controller.grip': 'Lateral tire traction; lower values drift more (Python: ctrl.grip)',
  'controller.minSteerSpeed': 'Minimum speed required to steer; set 0 for tank turning (Python: ctrl.min_steer_speed)',
  'raycast.name': 'Name used to reference this raycast in Python via sight: shawnty.Raycast = "name" or entity.get_raycast("name")',
  'raycast.rotateWithEntity': 'Rotate offset and direction with the entity Transform rotation (Python: ray.rotate_with_entity)',
  'raycast.hitTriggers': 'Detect trigger colliders as well as solid colliders (Python: ray.hit_triggers)',
  'raycast.layerMask': 'Only hit colliders whose Physics Layer is enabled here (Python: ray.layer_mask)',
  'effector.mode': 'Physics zone mode: bounce, impulse, force, radial, or surface (Python: eff.mode)',
  'effector.strength': 'Launch speed, boost target, acceleration, radial force (+push/-pull), or surface multiplier (Python: eff.strength)',
  'effector.preservePerpendicular': 'Keep perpendicular speed on Bounce (Python: eff.preserve_perpendicular)',
  'effector.layerMask': 'Only affect bodies on these Physics Layers (Python: eff.layer_mask)',
  'mover.mode': 'Path motion mode: pingpong (smooth sine), linear (constant speed), or orbit (Python: mv.mode)',
  'mover.speed': 'Oscillation speed in radians/sec (Python: mv.speed)',
  'mover.phase': 'Starting phase offset in radians (Python: mv.phase)',
  'mover.spinSpeed': 'Optional continuous rotation in radians/sec (Python: mv.spin_speed)',
  'mover.carryBodies': 'Carry Dynamic players/bodies resting on top of this solid platform (Python: mv.carry_bodies)',
  'audioSource.clip': 'Audio asset from the Audio folder (.wav, .mp3, or .flac) (Python: src.clip)',
  'audioSource.bus': 'Routes volume through the client Pause Menu SFX or Music slider (Python: src.bus)',
  'audioSource.volume': 'Relative volume gain from 0.0 to 2.0 (Python: src.volume)',
  'audioSource.pitch': 'Playback speed & pitch multiplier from 0.25 to 4.0 (Python: src.pitch)',
  'audioSource.playOnStart': 'Automatically starts playing when the scene loads on clients',
  'audioSource.loop': 'Continuously repeat this clip (recommended for background music) (Python: src.loop)',
  'audioSource.spatial': 'Attenuate volume by distance from camera up to Max Distance (Python: src.spatial)',
  'audioSource.maxDistance': 'World units where spatial audio fades to silence (Python: src.max_distance)',
  'particles.shape': 'Particle visual shape: circle (soft glow), square (pixel), or spark (diamond) (Python: pt.shape)',
  'particles.emitting': 'Continuously emit particles while active; uncheck for burst-only effects (Python: pt.emitting)',
  'particles.additive': 'Additive blending makes fire/lasers/sparks glow; uncheck for dust or smoke (Python: pt.additive)',
  'particles.burstOnStart': 'Fire one automatic burst when the scene enters on clients',
  'particles.colorStart': 'Starting RGBA color when each particle spawns',
  'particles.colorEnd': 'Ending RGBA color faded toward as each particle expires',
  'particles.emitRate': 'Particles spawned per second (0..240) (Python: pt.emit_rate)',
  'particles.burstCount': 'Default number of particles spawned on burst() (Python: pt.burst_count)',
  'particles.angleDeg': 'Center launch angle in degrees (0 = right, 90 = up, 270 = down) (Python: pt.angle)',
  'particles.spreadDeg': 'Cone spread angle in degrees (360 = full radial burst) (Python: pt.spread)',
  'particles.speed': 'Min/max initial velocity in world units per second',
  'particles.lifetime': 'Min/max lifespan in seconds before each particle disappears',
  'particles.size': 'World-unit diameter interpolated from start to end of lifetime',
  'particles.gravity': 'Vertical acceleration (negative falls down, positive rises) (Python: pt.gravity)',
  'particles.drag': 'Air resistance slowing particles over time',
  'particles.localOffset': 'Spawn offset relative to entity center',
  'particles.spawnRadius': 'Random circle radius around emitter center where particles appear',
  'camera.position': 'Initial world-space center of the Main Camera when the scene loads',
  'camera.scale': 'Viewport zoom factor (1.0 = 17.8 × 10.0 units; larger zooms out) (Python: shawnty.set_camera_zoom)',
  'camera.followPlayer': 'Smoothly track each connected client’s own player entity',
  'camera.smoothness': 'Frame-rate-independent follow speed (0 = instant snap, 6–12 = smooth arcade follow)',
  'camera.followOffset': 'Constant offset added to the followed player position (e.g. [0, 0.8] to show more sky)',
  'camera.deadzone': 'Half-width and half-height around camera center where the player can move before scrolling starts',
  'camera.lookAhead': 'Velocity lead in seconds so the camera looks ahead of fast movement (clamped to 25% of view)',
  'camera.useBounds': 'Clamp camera edges inside the amber world-bounds rectangle (Python: shawnty.set_camera_bounds)',
  'camera.boundsMin': 'Bottom-left world coordinate of the camera clamp rectangle',
  'camera.boundsMax': 'Top-right world coordinate of the camera clamp rectangle',
  'lighting.enabled': 'Shade scene sprites with Ambient Color & Light 2D components (Python: shawnty.set_ambient_light)',
  'lighting.ambientColor': 'Base ambient light tint across unlit areas of the scene',
  'lighting.ambientIntensity': 'Ambient brightness from 0.0 (pitch dark) to 1.0 (full daylight)',
  'parallax.factor': 'Scroll rate relative to camera (0 = pinned to screen, 0.5 = half speed, 1 = world speed) (Python: px.factor)',
  'parallax.autoScroll': 'Continuous drift velocity in world units/sec (clouds, stars) (Python: px.auto_scroll)',
  'parallax.repeatX': 'Tile seamlessly across the entire horizontal viewport (Python: px.repeat_x)',
  'parallax.repeatY': 'Tile seamlessly across the entire vertical viewport (Python: px.repeat_y)',
  'parallax.sortOrder': 'Depth order within the layer (lower numbers render further behind) (Python: px.sort_order)',
  'light2d.color': 'RGB color emitted by this light (Python: light.color)',
  'light2d.intensity': 'Brightness multiplier inside the light radius (0..5) (Python: light.intensity)',
  'light2d.radius': 'World-unit reach of the light (0.5..50) (Python: light.radius)',
  'light2d.falloff': 'Smoothness curve exponent (higher = tighter bright core) (Python: light.falloff)',
  'light2d.angles': '360° = omnidirectional point light; smaller values create a directional spotlight rotated with Transform.rotation',
  'light2d.flicker': 'Organic animated intensity flicker for torches and neon signs (0..0.6) (Python: light.flicker)',
  'light2d.glow': 'Soft volumetric additive halo rendered over the scene (0..1) (Python: light.glow)',
  'light2d.localOffset': 'Offset relative to entity Transform center',
  'tilemap.objectId': 'Sprite sheet asset used to render every painted tile cell (Python: tm.object_id)',
  'tilemap.brushFrame': 'Sprite sheet frame index painted by left-click/drag (0 for single-frame sprites)',
  'tilemap.tileSize': 'World-unit width & height of each square tile cell (0.25..8) (Python: tm.tile_size)',
  'tilemap.dimensions': 'Grid width (columns) and height (rows) anchored at Transform.position as bottom-left origin',
  'tilemap.layer': 'Sprite render layer for this tilemap (Background, Foreground, Player, UI)',
  'tilemap.sortOrder': 'Depth tie-breaker within the render layer (lower draws further behind)',
  'tilemap.generateColliders': 'Automatically merge adjacent solid tiles into minimal seamless AABB colliders (Python: tm.generate_colliders)',
  'tilemap.physicsLayer': 'Physics layer assigned to the auto-merged tilemap colliders (default 1 = Ground) (Python: tm.physics_layer)',
};
