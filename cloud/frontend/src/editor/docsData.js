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
    summary: 'Every entity in a scene has a Transform. Position is in world units (+X right, +Y up). Rotation is displayed in degrees in the Inspector and stored in radians for C++/Python physics.',
    seeAlso: ['api-transform', 'api-vec2', 'comp-controller'],
    properties: [
      { name: 'Position', py: 'entity.position / tr.position', type: 'Vec2', desc: 'World-space center coordinates in units.' },
      { name: 'Size', py: 'tr.size', type: 'Vec2', desc: 'Width and height of the entity in world units.' },
      { name: 'Rotation', py: 'tr.rotation', type: 'float (rad)', desc: 'Counter-clockwise rotation angle. Inspector shows degrees; Python reads/writes radians.' },
      { name: 'Local Offset', py: 'tr.local_position', type: 'Vec2', desc: 'Offset relative to parent entity when nested in Hierarchy.' },
    ],
    examples: [
      {
        title: 'Move and rotate an entity in Python',
        code: `import math
from shawnty import Vec2

class Spinner:
    speed = 2.0

    def OnUpdate(self, entity, dt, input):
        tr = entity.get_transform()
        if tr:
            tr.rotation += self.speed * dt
        entity.position = entity.position + Vec2(1.0 * dt, 0.0)`,
      },
    ],
  },
  {
    id: 'comp-sprite',
    category: 'component',
    title: 'Sprite',
    subtitle: '2D textured visual rendered from a spritesheet',
    summary: 'Displays a frame from a Sprite asset (object + spritesheet + texture). Use the Edit Sheet button to slice multi-frame spritesheets or configure animation clips.',
    seeAlso: ['comp-animator', 'api-sprite'],
    properties: [
      { name: 'Sprite Asset', py: 'sprite.object_id', type: 'str', desc: 'Name of the Sprite asset to draw.' },
      { name: 'Frame', py: 'sprite.frame', type: 'int', desc: '0-based frame index inside the spritesheet.' },
      { name: 'Layer', py: 'sprite.layer', type: 'str', desc: 'Render draw order: Background, Foreground, Player, or UI (visual sorting only — not physics layers).' },
    ],
    examples: [
      {
        title: 'Swap sprite or frame on hit',
        code: `sp = entity.get_sprite()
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
    summary: 'Gives an entity physical collision bounds. Enable Is Trigger for non-blocking overlap zones (pickups, checkpoints, portals). Assign a Physics Layer and toggle Collides With chips to control which layers interact. Define custom layer names in Project Settings → Physics Collision Layers.',
    seeAlso: ['comp-rigidbody', 'comp-raycast', 'api-collider', 'guide-raycast'],
    properties: [
      { name: 'Is Trigger', py: 'col.is_trigger', type: 'bool', desc: 'Trigger colliders fire OnTriggerEnter/Exit without blocking movement.' },
      { name: 'Match Size', py: 'autoBounds', type: 'bool', desc: 'Automatically matches Transform Size. Uncheck or click Edit Collider Bounds to drag custom bounds in Viewport.' },
      { name: 'Physics Layer', py: 'col.layer', type: 'int (0-31)', desc: 'Which Physics Layer this collider occupies. Edit layer names in Project Settings.' },
      { name: 'Collides With', py: 'col.layer_mask', type: 'int (bitmask)', desc: 'Bitmask of Physics Layers this collider can collide with (bit i = 1 << i).' },
    ],
    examples: [
      {
        title: 'React to trigger pickups or solid collisions',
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
    summary: 'Controls how physics moves an entity. Static bodies never move (floors, walls). Dynamic bodies respond to gravity, velocity, forces, impulses, and collisions. Kinematic bodies are moved directly by scripts/controllers without physics pushing them.',
    seeAlso: ['comp-collider', 'comp-controller', 'api-rigidbody'],
    properties: [
      { name: 'Body Type', py: 'bodyType', type: 'Static | Dynamic | Kinematic', desc: 'Simulation mode. Use Static for walls/floors and Dynamic for players/crates.' },
      { name: 'Use Gravity', py: 'rb.use_gravity', type: 'bool', desc: 'Apply downward gravity (-9.81 * Gravity Scale). Turn off for top-down/car/spaceship games.' },
      { name: 'Gravity Scale', py: 'rb.gravity_scale', type: 'float', desc: 'Multiplier on world gravity (-9.81 u/s²).' },
      { name: 'Mass', py: 'rb.mass', type: 'float', desc: 'Inertial mass affecting forces and impulses.' },
      { name: 'Linear Damping', py: 'rb.drag / rb.damping', type: 'float', desc: 'Air/ground friction slowing velocity smoothly each second.' },
      { name: 'Bounce', py: 'rb.elasticity', type: 'float (0-1)', desc: 'Restitution coefficient: 0 = no bounce, 1 = full elastic bounce.' },
    ],
    examples: [
      {
        title: 'Launch a Dynamic entity with an impulse',
        code: `from shawnty import Vec2

rb = entity.get_rigidbody()
if rb:
    rb.apply_impulse(Vec2(0.0, 14.0))`,
      },
    ],
  },
  {
    id: 'comp-controller',
    category: 'component',
    title: 'Controller',
    subtitle: 'Client-predicted multiplayer movement (Platformer, Top-Down, Car, Spaceship, or None)',
    summary: 'Runs identical movement physics on both client (for zero-lag prediction) and server (authoritative). Choose None to drive movement purely from Python scripts. Every parameter can also be modified live at runtime from Python (e.g. nitro boosts, ice physics, stun).',
    seeAlso: ['api-controller', 'guide-platformer', 'guide-car'],
    properties: [
      { name: 'Mode', py: 'ctrl.type', type: 'str', desc: '"platformer", "topdown", "car", "spaceship", or "none".' },
      { name: 'Move / Top Speed', py: 'ctrl.speed', type: 'float', desc: 'Target movement speed in units/sec.' },
      { name: 'Acceleration', py: 'ctrl.acceleration', type: 'float', desc: '0 = instant arcade acceleration; > 0 = smooth ramp up.' },
      { name: 'Move / Coast Damping', py: 'ctrl.damping', type: 'float', desc: 'Deceleration when no directional input is held.' },
      { name: 'Jump Impulse', py: 'ctrl.jump', type: 'float', desc: 'Platformer: upward velocity applied on jump.' },
      { name: 'Fall Gravity ×', py: 'ctrl.fall_gravity', type: 'float', desc: 'Platformer: extra gravity multiplier while falling for snappy jumps.' },
      { name: 'Air Control', py: 'ctrl.air_control', type: 'float', desc: 'Platformer: horizontal acceleration factor while airborne (0-1).' },
      { name: 'Coyote Time (s)', py: 'ctrl.coyote_time', type: 'float', desc: 'Platformer: grace window after walking off a ledge where jump still fires.' },
      { name: 'What is Ground', py: 'ctrl.ground_categories', type: 'list[str]', desc: 'Platformer: entity categories that allow jumping (empty = any solid collider).' },
      { name: 'Turn Speed / Tire Grip', py: 'ctrl.turn_speed / ctrl.grip', type: 'float', desc: 'Car/Spaceship: steering rad/s and lateral drift traction (lower grip = driftier).' },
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
    summary: 'Plays named animation clips defined in the Sprite & Animation Editor. Toggle Gizmos → Preview Animations in the toolbar to watch clips animate directly in the Viewport.',
    seeAlso: ['comp-sprite', 'api-animator'],
    properties: [
      { name: 'Sprite Object', py: 'objectId', type: 'str', desc: 'Sprite object whose animation set is bound.' },
      { name: 'Default Clip', py: 'defaultClip', type: 'str', desc: 'Clip started automatically when the entity spawns.' },
      { name: 'Speed', py: 'anim.set_speed(v)', type: 'float', desc: 'Playback speed multiplier (1.0 = normal).' },
      { name: 'Loop', py: 'loop', type: 'bool', desc: 'Whether the default clip loops continuously.' },
    ],
    examples: [
      {
        title: 'Switch animations based on horizontal speed',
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
    summary: 'Attach one or more named Raycast Sensors to any entity or prefab. Each ray renders as a cyan arrow in the Viewport with a draggable tip handle (hold Shift to snap 45°). Bind it in Python via sight: shawnty.Raycast = "sight" or entity.get_raycast("sight").',
    seeAlso: ['api-raycast', 'api-raycasthit', 'comp-collider', 'guide-raycast'],
    properties: [
      { name: 'Name', py: 'ray.name', type: 'str', desc: 'Identifier used to bind or look up this sensor in Python.' },
      { name: 'Offset', py: 'ray.offset', type: 'Vec2', desc: 'Local start offset relative to the entity center.' },
      { name: 'Direction', py: 'ray.direction', type: 'Vec2', desc: 'Ray direction vector (auto-normalized at cast time).' },
      { name: 'Length', py: 'ray.length', type: 'float', desc: 'Maximum detection range in world units.' },
      { name: 'Rotate w/ Entity', py: 'ray.rotate_with_entity', type: 'bool', desc: 'Rotate offset and direction with the entity Transform rotation.' },
      { name: 'Hit Triggers', py: 'ray.hit_triggers', type: 'bool', desc: 'Include trigger colliders in hits (false = solid colliders only).' },
      { name: 'Target Layers', py: 'ray.layer_mask', type: 'int (bitmask)', desc: 'Only detect colliders whose Physics Layer is enabled in this mask.' },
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
    summary: 'Attach multiple composable Python scripts to any entity (e.g. health.py + weapon.py + ai.py). Class-level attributes automatically appear as editable fields in the Inspector. Scripts run sandboxed on the server and hot-reload on save.',
    seeAlso: ['api-lifecycle', 'api-exports', 'api-shawnty', 'api-entity'],
    properties: [
      { name: 'Script File', py: 'path', type: 'str', desc: 'Python script under scripts/.' },
      { name: 'Class', py: 'class', type: 'str', desc: 'Python class inside the script to instantiate per entity.' },
      { name: 'Enabled', py: 'enabled', type: 'bool', desc: 'Uncheck to disable the script without losing its configured properties.' },
      { name: 'Properties', py: 'self.<name>', type: 'any', desc: 'Override class-level variables per entity or prefab instance.' },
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
    subtitle: 'Per-scene camera framing, follow smoothness, and multiplayer spawn point',
    summary: 'Every scene has a built-in Main Camera (dashed 16:9 frame) and draggable blue Player Spawn marker. Select either in the Hierarchy or click their handles in the Viewport.',
    seeAlso: ['comp-transform', 'guide-platformer'],
    properties: [
      { name: 'Camera Position', py: 'scene.camera.position', type: 'Vec2', desc: 'Initial world center of the camera.' },
      { name: 'Zoom Scale', py: 'scene.camera.scale', type: 'float', desc: '1.0 shows 17.8 x 10.0 world units; higher values zoom out.' },
      { name: 'Follow Player', py: 'scene.camera.followPlayer', type: 'bool', desc: 'Smoothly track the local player entity.' },
      { name: 'Spawn Position', py: 'scene.settings.spawnPosition', type: 'Vec2', desc: 'World position where joining players spawn in this scene.' },
    ],
    examples: [],
  },

  // =========================================================================
  // PYTHON API CLASSES & LIFECYCLE
  // =========================================================================
  {
    id: 'api-shawnty',
    category: 'class',
    title: 'shawnty (Module)',
    subtitle: 'Global engine functions, physics queries, timers, on-screen HUD, and key constants',
    summary: 'Import shawnty in any Python script to spawn prefabs, find entities, run physics casts, schedule timers, switch scenes, and display multiplayer HUD elements.',
    seeAlso: ['api-entity', 'api-vec2', 'api-raycast', 'api-lifecycle'],
    properties: [
      { name: 'KEY_W / A / S / D / SPACE / SHIFT / E / F / Q / R', type: 'int', desc: 'Keyboard key constants for input.is_key_down / pressed / released.' },
      { name: 'KEY_UP / DOWN / LEFT / RIGHT / 1..5 / ENTER / TAB / ESCAPE', type: 'int', desc: 'Arrow, number, and control key constants.' },
      { name: 'MOUSE_LEFT / MOUSE_RIGHT / MOUSE_MIDDLE', type: 'int', desc: 'Mouse button constants for input.is_mouse_down / pressed.' },
      { name: 'Prefab / Sprite / Scene / Entity / Raycast', type: 'type', desc: 'Type annotations that turn class variables into Inspector pickers.' },
    ],
    methods: [
      { name: 'spawn', sig: 'shawnty.spawn(prefab: str, position: Vec2 = Vec2(0,0)) -> Entity', desc: 'Instantiate a saved prefab by name at a world position.' },
      { name: 'create_entity', sig: 'shawnty.create_entity(name, position=..., size=..., sprite="", category="Environment", layer="Foreground", collider="", body="", gravity=False, script="", script_class="", properties={}) -> Entity', desc: 'Create a new entity dynamically from code (collider: "solid"|"trigger", body: "static"|"dynamic"|"kinematic").' },
      { name: 'find', sig: 'shawnty.find(name: str) -> Entity | None', desc: 'Find the first alive entity matching name.' },
      { name: 'find_all', sig: 'shawnty.find_all(name=None, category=None) -> list[Entity]', desc: 'List all alive entities matching optional name and/or category.' },
      { name: 'get_players', sig: 'shawnty.get_players() -> list[Entity]', desc: 'Return all currently connected player entities.' },
      { name: 'raycast', sig: 'shawnty.raycast(origin: Vec2, direction: Vec2, length: float, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF) -> RaycastHit | None', desc: 'Cast an ad-hoc physics ray and return the closest hit.' },
      { name: 'box_cast', sig: 'shawnty.box_cast(start: Vec2, end: Vec2, size: Vec2, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF) -> RaycastHit | None', desc: 'Sweep an axis-aligned box along a segment.' },
      { name: 'circle_cast', sig: 'shawnty.circle_cast(start: Vec2, end: Vec2, radius: float, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF) -> RaycastHit | None', desc: 'Sweep a circle along a segment.' },
      { name: 'overlap_box', sig: 'shawnty.overlap_box(center: Vec2, size: Vec2) -> list[Entity]', desc: 'Return all entities with colliders overlapping the box.' },
      { name: 'time', sig: 'shawnty.time() -> float', desc: 'Elapsed scene time in seconds.' },
      { name: 'after', sig: 'shawnty.after(seconds: float, callback) -> int', desc: 'Run callback once after delay; returns a timer ID.' },
      { name: 'every', sig: 'shawnty.every(seconds: float, callback) -> int', desc: 'Run callback repeatedly every N seconds; returns a timer ID.' },
      { name: 'cancel', sig: 'shawnty.cancel(timer_id: int) -> None', desc: 'Cancel a timer created by after() or every().' },
      { name: 'change_scene', sig: 'shawnty.change_scene(path: str) -> None', desc: 'Transition all players to another scene (e.g. "scenes/level_2.scene").' },
      { name: 'set_hud', sig: 'shawnty.set_hud(id: str, text: str, x=24, y=24, color=(1,1,1), scale=1.0, player=None) -> None', desc: 'Show or update synced HUD text at 1280x720 canvas coords for all players or one player.' },
      { name: 'clear_hud', sig: 'shawnty.clear_hud(id: str, player=None) -> None', desc: 'Remove a HUD text element by id.' },
      { name: 'is_server', sig: 'shawnty.is_server() -> bool', desc: 'True when running on the authoritative server.' },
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
    summary: 'Passed as the entity argument to every lifecycle callback. Checks liveness safely before accessing components so stale handles never crash the server.',
    seeAlso: ['api-transform', 'api-rigidbody', 'api-collider', 'api-controller', 'api-raycast'],
    properties: [
      { name: 'position', type: 'Vec2', desc: 'Shortcut to read world position or set Transform position.' },
    ],
    methods: [
      { name: 'get_name', sig: 'entity.get_name() -> str', desc: 'Return the entity name.' },
      { name: 'get_id', sig: 'entity.get_id() -> int', desc: 'Unique numeric EntityID.' },
      { name: 'get_category', sig: 'entity.get_category() -> str', desc: 'Entity category name (e.g. "Player", "Ground", "Enemy", or custom).' },
      { name: 'is_alive', sig: 'entity.is_alive() -> bool', desc: 'False after the entity has been destroyed.' },
      { name: 'get_transform', sig: 'entity.get_transform() -> Transform | None', desc: 'Get Transform component proxy.' },
      { name: 'get_rigidbody', sig: 'entity.get_rigidbody() -> RigidBody | None', desc: 'Get RigidBody component proxy.' },
      { name: 'get_collider', sig: 'entity.get_collider() -> Collider | None', desc: 'Get Collider component proxy.' },
      { name: 'get_controller', sig: 'entity.get_controller() -> Controller | None', desc: 'Get Controller component proxy.' },
      { name: 'get_animator', sig: 'entity.get_animator() -> Animator | None', desc: 'Get Animator component proxy.' },
      { name: 'get_sprite', sig: 'entity.get_sprite() -> Sprite | None', desc: 'Get Sprite component proxy.' },
      { name: 'get_raycast', sig: 'entity.get_raycast(name="") -> Raycast | None', desc: 'Get a Raycast Sensor attached to this entity by name (or the first one if omitted).' },
      { name: 'get_raycasts', sig: 'entity.get_raycasts() -> list[Raycast]', desc: 'Return all Raycast Sensors attached to this entity.' },
      { name: 'get_script', sig: 'entity.get_script(class_name="") -> Any | None', desc: 'Access another Python script instance attached to this entity.' },
      { name: 'get_scripts', sig: 'entity.get_scripts() -> list[Any]', desc: 'Return all Python script instances on this entity.' },
      { name: 'get_input', sig: 'entity.get_input() -> Input', desc: 'Get this player entity input state (empty for non-players).' },
      { name: 'destroy', sig: 'entity.destroy() -> None', desc: 'Schedule entity (and its children) for removal at end of frame. Players cannot be destroyed.' },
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
    summary: 'Used for positions, velocities, sizes, directions, and offsets. Supports +, -, *, unary -, .length(), .normalized(), Vec2.distance(a, b), and Vec2.dot(a, b).',
    seeAlso: ['api-transform', 'api-rigidbody'],
    properties: [
      { name: 'x', type: 'float', desc: 'Horizontal component (+X right).' },
      { name: 'y', type: 'float', desc: 'Vertical component (+Y up).' },
    ],
    methods: [
      { name: 'Vec2', sig: 'Vec2(x: float = 0.0, y: float = 0.0)', desc: 'Construct a 2D vector.' },
      { name: 'length', sig: 'v.length() -> float', desc: 'Euclidean magnitude sqrt(x² + y²).' },
      { name: 'normalized', sig: 'v.normalized() -> Vec2', desc: 'Unit-length copy (returns Vec2(0,0) if zero).' },
      { name: 'distance', sig: 'Vec2.distance(a: Vec2, b: Vec2) -> float', desc: 'Distance between two points.' },
      { name: 'dot', sig: 'Vec2.dot(a: Vec2, b: Vec2) -> float', desc: 'Dot product a.x*b.x + a.y*b.y.' },
      { name: 'zero / one / up / right', sig: 'Vec2.zero() | Vec2.one() | Vec2.up() | Vec2.right()', desc: 'Convenience constant vector constructors.' },
    ],
    examples: [
      {
        title: 'Move toward a target position',
        code: `direction = (target.position - entity.position).normalized()
dist = Vec2.distance(entity.position, target.position)`,
      },
    ],
  },
  {
    id: 'api-raycast',
    category: 'class',
    title: 'Raycast',
    subtitle: 'Live proxy to a Raycast Sensor component on an entity',
    summary: 'Returned by entity.get_raycast("name") or auto-hydrated onto any script field annotated with shawnty.Raycast (e.g. sight: shawnty.Raycast = "sight"). Each query casts live against current physics state using the sensor offset, direction, rotation, length, trigger flag, and layer_mask.',
    seeAlso: ['comp-raycast', 'api-raycasthit', 'api-collider', 'guide-raycast'],
    properties: [
      { name: 'name', type: 'str', desc: 'Sensor name.' },
      { name: 'enabled', type: 'bool', desc: 'Disabled sensors always report no collision.' },
      { name: 'offset', type: 'Vec2', desc: 'Local origin offset from entity center.' },
      { name: 'direction', type: 'Vec2', desc: 'Local (or world) ray direction.' },
      { name: 'length', type: 'float', desc: 'Maximum cast distance in world units.' },
      { name: 'rotate_with_entity', type: 'bool', desc: 'Rotate offset & direction with entity rotation.' },
      { name: 'hit_triggers', type: 'bool', desc: 'Whether to detect trigger colliders.' },
      { name: 'layer_mask', type: 'int', desc: '32-bit Physics Layer filter mask.' },
    ],
    methods: [
      { name: 'cast', sig: 'ray.cast() -> RaycastHit | None', desc: 'Perform the raycast and return full RaycastHit details or None.' },
      { name: 'is_colliding', sig: 'ray.is_colliding() -> bool', desc: 'Quick boolean check: True if the ray hits a matching collider.' },
      { name: 'get_collider', sig: 'ray.get_collider() -> Entity | None', desc: 'Return the hit Entity, or None.' },
      { name: 'get_point', sig: 'ray.get_point() -> Vec2', desc: 'World-space hit point (Vec2(0,0) if no hit).' },
      { name: 'get_normal', sig: 'ray.get_normal() -> Vec2', desc: 'Surface normal at hit point.' },
      { name: 'get_distance', sig: 'ray.get_distance() -> float', desc: 'Distance from ray origin to hit point (0.0 if no hit).' },
      { name: 'get_origin', sig: 'ray.get_origin() -> Vec2', desc: 'Computed world-space ray start point (great for muzzle spawns).' },
      { name: 'get_world_direction', sig: 'ray.get_world_direction() -> Vec2', desc: 'Normalized world-space ray direction.' },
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
                self.ledge_ray.offset = Vec2(0.6 * self.facing, 0.0)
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
    summary: 'Contains the hit entity, exact world impact point, surface normal, and distance from origin.',
    seeAlso: ['api-raycast', 'api-shawnty'],
    properties: [
      { name: 'entity', type: 'Entity', desc: 'The Entity whose collider was hit.' },
      { name: 'point', type: 'Vec2', desc: 'World-space impact point.' },
      { name: 'normal', type: 'Vec2', desc: 'Outward unit surface normal at impact.' },
      { name: 'distance', type: 'float', desc: 'Distance from origin to impact point.' },
    ],
    examples: [],
  },
  {
    id: 'api-transform',
    category: 'class',
    title: 'Transform (API)',
    subtitle: 'Python proxy returned by entity.get_transform()',
    summary: 'Read or modify position, local offset, size, and rotation in radians.',
    seeAlso: ['comp-transform', 'api-vec2'],
    properties: [
      { name: 'position', type: 'Vec2', desc: 'World position.' },
      { name: 'local_position', type: 'Vec2', desc: 'Local position relative to parent.' },
      { name: 'size', type: 'Vec2', desc: 'Width and height in world units.' },
      { name: 'rotation', type: 'float', desc: 'Rotation in radians (CCW).' },
    ],
    methods: [
      { name: 'get_world_position', sig: 'tr.get_world_position() -> Vec2', desc: 'Compute world-space position including parent transforms.' },
    ],
    examples: [],
  },
  {
    id: 'api-rigidbody',
    category: 'class',
    title: 'RigidBody (API)',
    subtitle: 'Python proxy returned by entity.get_rigidbody()',
    summary: 'Drive physics velocity, apply forces or instant impulses, and adjust gravity or damping at runtime.',
    seeAlso: ['comp-rigidbody', 'api-vec2'],
    properties: [
      { name: 'velocity', type: 'Vec2', desc: 'Current linear velocity in units/sec.' },
      { name: 'drag / damping', type: 'float', desc: 'Linear velocity damping.' },
      { name: 'gravity_scale', type: 'float', desc: 'Gravity multiplier.' },
      { name: 'use_gravity', type: 'bool', desc: 'Enable or disable gravity on this body.' },
      { name: 'elasticity', type: 'float', desc: 'Bounce restitution (0..1).' },
      { name: 'mass', type: 'float', desc: 'Body mass.' },
    ],
    methods: [
      { name: 'add_force', sig: 'rb.add_force(force: Vec2) -> None', desc: 'Apply continuous force for this physics step.' },
      { name: 'apply_impulse', sig: 'rb.apply_impulse(impulse: Vec2) -> None', desc: 'Apply an instant velocity change scaled by mass.' },
    ],
    examples: [],
  },
  {
    id: 'api-collider',
    category: 'class',
    title: 'Collider (API)',
    subtitle: 'Python proxy returned by entity.get_collider()',
    summary: 'Toggle trigger behavior or dynamically switch Physics Layer and Collides With bitmask at runtime.',
    seeAlso: ['comp-collider', 'api-raycast'],
    properties: [
      { name: 'is_trigger', type: 'bool', desc: 'True = overlap events only; False = solid physics blocking.' },
      { name: 'layer', type: 'int (0-31)', desc: 'Physics Layer index occupied by this collider.' },
      { name: 'layer_mask', type: 'int (32-bit)', desc: 'Bitmask of Physics Layers this collider interacts with.' },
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
    summary: 'Modify movement mode and tuning values live from Python; changes replicate cleanly to the owning client so prediction stays in sync.',
    seeAlso: ['comp-controller', 'guide-car', 'guide-platformer'],
    properties: [
      { name: 'type', type: 'str', desc: '"platformer" | "topdown" | "car" | "spaceship" | "none".' },
      { name: 'speed', type: 'float', desc: 'Move / top speed.' },
      { name: 'acceleration', type: 'float', desc: 'Acceleration rate (0 = instant).' },
      { name: 'damping', type: 'float', desc: 'Coasting / movement damping.' },
      { name: 'jump', type: 'float', desc: 'Jump impulse.' },
      { name: 'fall_gravity', type: 'float', desc: 'Extra gravity multiplier when falling.' },
      { name: 'max_fall_speed', type: 'float', desc: 'Terminal fall speed cap (0 = unlimited).' },
      { name: 'air_control', type: 'float', desc: 'Airborne control factor.' },
      { name: 'coyote_time', type: 'float', desc: 'Coyote jump window in seconds.' },
      { name: 'ground_check_dist', type: 'float', desc: 'Ground probe distance below feet.' },
      { name: 'ground_categories', type: 'list[str]', desc: 'Categories treated as jumpable ground.' },
      { name: 'turn_speed / grip / brake_force / reverse_factor / min_steer_speed', type: 'float', desc: 'Vehicle & spaceship handling tuning.' },
      { name: 'freeze', type: 'bool', desc: 'Enable F-key freeze toggle.' },
    ],
    examples: [],
  },
  {
    id: 'api-animator',
    category: 'class',
    title: 'Animator (API)',
    subtitle: 'Python proxy returned by entity.get_animator()',
    summary: 'Play, stop, check, and speed-adjust spritesheet animation clips.',
    seeAlso: ['comp-animator', 'api-sprite'],
    properties: [
      { name: 'is_playing', type: 'bool (read-only)', desc: 'True while an animation clip is active.' },
    ],
    methods: [
      { name: 'play', sig: 'anim.play(clip_name: str, loop: bool = True) -> None', desc: 'Start playing a named animation clip.' },
      { name: 'stop', sig: 'anim.stop() -> None', desc: 'Stop playback.' },
      { name: 'has_animation', sig: 'anim.has_animation(clip_name: str) -> bool', desc: 'Check whether a clip exists before playing it.' },
      { name: 'set_speed', sig: 'anim.set_speed(speed: float) -> None', desc: 'Adjust playback speed multiplier.' },
    ],
    examples: [],
  },
  {
    id: 'api-sprite',
    category: 'class',
    title: 'Sprite (API)',
    subtitle: 'Python proxy returned by entity.get_sprite()',
    summary: 'Swap sprite assets, frames, or render sorting layer at runtime.',
    seeAlso: ['comp-sprite', 'api-animator'],
    properties: [
      { name: 'object_id', type: 'str', desc: 'Active sprite object asset name.' },
      { name: 'frame', type: 'int', desc: 'Active frame index.' },
      { name: 'layer', type: 'str', desc: '"Background" | "Foreground" | "Player" | "UI".' },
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
      { name: 'is_key_down', sig: 'input.is_key_down(key: int) -> bool', desc: 'True every frame while key is held.' },
      { name: 'is_key_pressed', sig: 'input.is_key_pressed(key: int) -> bool', desc: 'True only on the frame the key was pressed.' },
      { name: 'is_key_released', sig: 'input.is_key_released(key: int) -> bool', desc: 'True only on the frame the key was released.' },
      { name: 'is_mouse_down', sig: 'input.is_mouse_down(button: int) -> bool', desc: 'True while mouse button is held.' },
      { name: 'is_mouse_pressed', sig: 'input.is_mouse_pressed(button: int) -> bool', desc: 'True only on the frame the mouse button was clicked.' },
      { name: 'get_aim', sig: 'input.get_aim() -> Vec2', desc: 'World-space point under the player cursor (ideal for aiming projectiles).' },
      { name: 'get_mouse_position', sig: 'input.get_mouse_position() -> Vec2', desc: 'Screen-space mouse position.' },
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
      { name: 'OnStart', sig: 'def OnStart(self, entity, input):', desc: 'Called once when the entity enters the scene or spawns.' },
      { name: 'OnUpdate', sig: 'def OnUpdate(self, entity, dt, input):', desc: 'Called every server tick with delta time dt in seconds.' },
      { name: 'OnDestroy', sig: 'def OnDestroy(self, entity):', desc: 'Called when the entity is destroyed or the scene unloads.' },
      { name: 'OnCollisionEnter', sig: 'def OnCollisionEnter(self, entity, other, input):', desc: 'Called when two solid colliders start touching.' },
      { name: 'OnCollisionExit', sig: 'def OnCollisionExit(self, entity, other, input):', desc: 'Called when two solid colliders separate.' },
      { name: 'OnTriggerEnter', sig: 'def OnTriggerEnter(self, entity, other, input):', desc: 'Called when another collider enters a trigger zone.' },
      { name: 'OnTriggerExit', sig: 'def OnTriggerExit(self, entity, other, input):', desc: 'Called when another collider leaves a trigger zone.' },
      { name: 'OnPlayerJoined', sig: 'def OnPlayerJoined(self, entity, player):', desc: 'Called on every script when a multiplayer client joins.' },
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
      { name: 'var: shawnty.Prefab = "bullet"', type: 'Prefab Slot', desc: 'Drag-and-drop Prefab picker (pass to shawnty.spawn).' },
      { name: 'var: shawnty.Sprite = "box"', type: 'Sprite Slot', desc: 'Drag-and-drop Sprite picker with thumbnail preview.' },
      { name: 'var: shawnty.Scene = "scenes/main.scene"', type: 'Scene Slot', desc: 'Scene picker (pass to shawnty.change_scene).' },
      { name: 'var: shawnty.Entity = "Door"', type: 'Entity Slot', desc: 'Pick an entity name from the current scene.' },
      { name: 'var: shawnty.Raycast = "sight"', type: 'Raycast Slot', desc: 'Pick a Raycast Sensor on this entity; auto-hydrated to a live shawnty.Raycast object!' },
      { name: 'var: shawnty.Vec2 = Vec2(0, 1)', type: 'Vec2 Field', desc: 'Editable X / Y vector field; hydrated to shawnty.Vec2.' },
      { name: '# @export_range(0, 100, 1) hp', type: 'Range Slider', desc: 'Renders a slider + numeric input.' },
      { name: '# @export_color tint', type: 'Color Picker', desc: 'Renders a hex color swatch picker.' },
      { name: '# @export_enum(Red, Blue) team', type: 'Dropdown', desc: 'Renders a custom dropdown list.' },
      { name: '# @header("Combat")', type: 'Section Header', desc: 'Adds a clean divider heading above the next property.' },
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
    subtitle: 'Ground categories, Coyote Time, and Fall Gravity',
    summary: 'Open your Player prefab (top of Hierarchy → Edit), select the Controller component, and set Mode to Platformer. Tag your floors with category "Ground", then pick Ground under What is Ground so players cannot wall-jump off enemies or props.',
    seeAlso: ['comp-controller', 'comp-rigidbody', 'comp-collider'],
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
    subtitle: 'Car Controller + live Shift boost + speed HUD',
    summary: 'Set Player prefab Controller Mode to Car / 2D Vehicle, turn off Use Gravity on RigidBody, and attach this short script for Shift nitro and a live speedometer HUD.',
    seeAlso: ['comp-controller', 'api-shawnty', 'guide-hud'],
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
  hit: 'api-raycasthit',
  Vec2: 'api-vec2',
};

const DIRECT_SYMBOLS = {
  shawnty: 'api-shawnty',
  Vec2: 'api-vec2',
  Entity: 'api-entity',
  Raycast: 'api-raycast',
  RaycastHit: 'api-raycasthit',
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
};
