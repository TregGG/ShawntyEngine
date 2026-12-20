// Context-aware CodeMirror 6 autocomplete for ShawntyEngine Python scripts

const SHAWNTY_MEMBERS = [
  { label: 'Vec2', type: 'class', detail: '(x, y)', info: '2D vector with .length(), .normalized(), +, -, *' },
  { label: 'Prefab', type: 'type', detail: 'type annotation', info: 'Expose a drag-and-drop Prefab slot in the Inspector' },
  { label: 'Sprite', type: 'type', detail: 'type annotation', info: 'Expose a drag-and-drop Sprite slot in the Inspector' },
  { label: 'Scene', type: 'type', detail: 'type annotation', info: 'Expose a Scene picker slot in the Inspector' },
  { label: 'Entity', type: 'type', detail: 'type annotation', info: 'Expose an Entity picker slot in the Inspector' },
  { label: 'Raycast', type: 'type', detail: 'type annotation', info: 'Expose a Raycast sensor picker slot in the Inspector (auto-hydrated to live Raycast)' },
  { label: 'spawn', type: 'function', detail: '(prefab, position=Vec2(0,0)) -> Entity', apply: 'spawn("")' },
  { label: 'create_entity', type: 'function', detail: '(name, position, size, sprite, ...)' },
  { label: 'find', type: 'function', detail: '(name) -> Entity | None' },
  { label: 'find_all', type: 'function', detail: '(name=None, category=None) -> list[Entity]' },
  { label: 'get_players', type: 'function', detail: '() -> list[Entity]' },
  { label: 'set_hud', type: 'function', detail: '(id, text, x=24, y=24, color=(1,1,1), scale=1.0, player=None)' },
  { label: 'clear_hud', type: 'function', detail: '(id, player=None)' },
  { label: 'play_sound', type: 'function', detail: '(clip, volume=1.0, pitch=1.0, entity=None, player=None, max_distance=24.0)' },
  { label: 'play_music', type: 'function', detail: '(clip, volume=0.65, loop=True, player=None)' },
  { label: 'stop_music', type: 'function', detail: '(player=None)' },
  { label: 'emit_particles', type: 'function', detail: '(position, count=16, color=None, color_end=None, speed=4.0, spread=360.0, angle=90.0, gravity=-6.0, size=0.22, size_end=0.03, lifetime=0.45, shape="circle", additive=True, player=None)' },
  { label: 'camera_shake', type: 'function', detail: '(intensity=0.45, duration=0.25, frequency=28.0, player=None)' },
  { label: 'set_camera_zoom', type: 'function', detail: '(scale, smoothness=6.0, player=None)' },
  { label: 'set_camera_position', type: 'function', detail: '(position, duration=0.0, player=None)' },
  { label: 'set_camera_bounds', type: 'function', detail: '(min_pos, max_pos, enabled=True, player=None)' },
  { label: 'reset_camera', type: 'function', detail: '(player=None)' },
  { label: 'set_ambient_light', type: 'function', detail: '(color=(0.28,0.32,0.44), intensity=0.4, enabled=True, player=None)' },
  { label: 'raycast', type: 'function', detail: '(origin, direction, length, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF)' },
  { label: 'box_cast', type: 'function', detail: '(start, end, size, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF)' },
  { label: 'circle_cast', type: 'function', detail: '(start, end, radius, ignore=None, hit_triggers=False, layer_mask=0xFFFFFFFF)' },
  { label: 'overlap_box', type: 'function', detail: '(center, size) -> list[Entity]' },
  { label: 'time', type: 'function', detail: '() -> float' },
  { label: 'after', type: 'function', detail: '(seconds, callback) -> int' },
  { label: 'every', type: 'function', detail: '(seconds, callback) -> int' },
  { label: 'cancel', type: 'function', detail: '(timer_id)' },
  { label: 'change_scene', type: 'function', detail: '(path: str)' },
  { label: 'is_server', type: 'function', detail: '() -> bool' },
  { label: 'KEY_W', type: 'constant' },
  { label: 'KEY_A', type: 'constant' },
  { label: 'KEY_S', type: 'constant' },
  { label: 'KEY_D', type: 'constant' },
  { label: 'KEY_SPACE', type: 'constant' },
  { label: 'KEY_SHIFT', type: 'constant' },
  { label: 'KEY_E', type: 'constant' },
  { label: 'KEY_F', type: 'constant' },
  { label: 'KEY_Q', type: 'constant' },
  { label: 'KEY_R', type: 'constant' },
  { label: 'KEY_UP', type: 'constant' },
  { label: 'KEY_DOWN', type: 'constant' },
  { label: 'KEY_LEFT', type: 'constant' },
  { label: 'KEY_RIGHT', type: 'constant' },
  { label: 'MOUSE_LEFT', type: 'constant' },
  { label: 'MOUSE_RIGHT', type: 'constant' },
];

const ENTITY_MEMBERS = [
  { label: 'position', type: 'property', detail: 'Vec2' },
  { label: 'get_name', type: 'method', detail: '() -> str' },
  { label: 'get_id', type: 'method', detail: '() -> int' },
  { label: 'get_category', type: 'method', detail: '() -> str' },
  { label: 'is_alive', type: 'method', detail: '() -> bool' },
  { label: 'get_transform', type: 'method', detail: '() -> Transform | None' },
  { label: 'get_rigidbody', type: 'method', detail: '() -> RigidBody | None' },
  { label: 'get_collider', type: 'method', detail: '() -> Collider | None' },
  { label: 'get_animator', type: 'method', detail: '() -> Animator | None' },
  { label: 'get_sprite', type: 'method', detail: '() -> Sprite | None' },
  { label: 'get_controller', type: 'method', detail: '() -> Controller | None' },
  { label: 'get_raycast', type: 'method', detail: '(name="") -> Raycast | None' },
  { label: 'get_raycasts', type: 'method', detail: '() -> list[Raycast]' },
  { label: 'get_effector', type: 'method', detail: '() -> Effector | None' },
  { label: 'add_effector', type: 'method', detail: '(mode="bounce", direction=Vec2(0,1), strength=21.0, ...) -> Effector' },
  { label: 'remove_effector', type: 'method', detail: '() -> None' },
  { label: 'get_mover', type: 'method', detail: '() -> Mover | None' },
  { label: 'add_mover', type: 'method', detail: '(mode="pingpong", offset=Vec2(4,0), speed=1.0, ...) -> Mover' },
  { label: 'remove_mover', type: 'method', detail: '() -> None' },
  { label: 'get_audio_source', type: 'method', detail: '() -> AudioSource | None' },
  { label: 'add_audio_source', type: 'method', detail: '(clip="", bus="sfx", volume=0.8, pitch=1.0, loop=False, play_on_start=True, spatial=False, max_distance=24.0) -> AudioSource' },
  { label: 'remove_audio_source', type: 'method', detail: '() -> None' },
  { label: 'get_particles', type: 'method', detail: '() -> ParticleEmitter | None' },
  { label: 'add_particles', type: 'method', detail: '(emit_rate=22.0, burst_count=16, shape="circle", additive=True, emitting=True) -> ParticleEmitter' },
  { label: 'remove_particles', type: 'method', detail: '() -> None' },
  { label: 'burst_particles', type: 'method', detail: '(count=0, player=None) -> None' },
  { label: 'get_parallax', type: 'method', detail: '() -> Parallax | None' },
  { label: 'add_parallax', type: 'method', detail: '(factor=Vec2(0.5,0.25), repeat_x=False, repeat_y=False, auto_scroll=Vec2(0,0), sort_order=-10) -> Parallax' },
  { label: 'remove_parallax', type: 'method', detail: '() -> None' },
  { label: 'get_light', type: 'method', detail: '() -> Light2D | None' },
  { label: 'add_light', type: 'method', detail: '(color=(1,0.85,0.55), intensity=1.4, radius=6.0, falloff=1.6, outer_angle=360, inner_angle=360, flicker=0, glow=0.22) -> Light2D' },
  { label: 'remove_light', type: 'method', detail: '() -> None' },
  { label: 'get_tilemap', type: 'method', detail: '() -> Tilemap | None' },
  { label: 'add_tilemap', type: 'method', detail: '(object_id="", width=24, height=12, tile_size=1.0, generate_colliders=True, layer="Background", physics_layer=1) -> Tilemap' },
  { label: 'remove_tilemap', type: 'method', detail: '() -> None' },
  { label: 'get_script', type: 'method', detail: '(class_name="") -> Any' },
  { label: 'get_scripts', type: 'method', detail: '() -> list[Any]' },
  { label: 'get_input', type: 'method', detail: '() -> Input' },
  { label: 'destroy', type: 'method', detail: '() -> None' },
];

const INPUT_MEMBERS = [
  { label: 'is_key_down', type: 'method', detail: '(key) -> bool' },
  { label: 'is_key_pressed', type: 'method', detail: '(key) -> bool' },
  { label: 'is_key_released', type: 'method', detail: '(key) -> bool' },
  { label: 'is_mouse_down', type: 'method', detail: '(button) -> bool' },
  { label: 'is_mouse_pressed', type: 'method', detail: '(button) -> bool' },
  { label: 'get_aim', type: 'method', detail: '() -> Vec2' },
  { label: 'get_mouse_position', type: 'method', detail: '() -> Vec2' },
];

const RB_MEMBERS = [
  { label: 'velocity', type: 'property', detail: 'Vec2' },
  { label: 'drag', type: 'property', detail: 'float' },
  { label: 'damping', type: 'property', detail: 'float (alias of drag)' },
  { label: 'gravity_scale', type: 'property', detail: 'float' },
  { label: 'use_gravity', type: 'property', detail: 'bool' },
  { label: 'elasticity', type: 'property', detail: 'float' },
  { label: 'mass', type: 'property', detail: 'float' },
  { label: 'add_force', type: 'method', detail: '(force: Vec2)' },
  { label: 'apply_impulse', type: 'method', detail: '(impulse: Vec2)' },
];

const CTRL_MEMBERS = [
  { label: 'type', type: 'property', detail: '"platformer"|"topdown"|"car"|"spaceship"|"none"' },
  { label: 'speed', type: 'property', detail: 'float' },
  { label: 'acceleration', type: 'property', detail: 'float' },
  { label: 'damping', type: 'property', detail: 'float' },
  { label: 'jump', type: 'property', detail: 'float' },
  { label: 'fall_gravity', type: 'property', detail: 'float' },
  { label: 'max_fall_speed', type: 'property', detail: 'float' },
  { label: 'air_control', type: 'property', detail: 'float' },
  { label: 'coyote_time', type: 'property', detail: 'float (seconds)' },
  { label: 'ground_check_dist', type: 'property', detail: 'float' },
  { label: 'ground_categories', type: 'property', detail: 'list[str]' },
  { label: 'turn_speed', type: 'property', detail: 'float (rad/s)' },
  { label: 'grip', type: 'property', detail: 'float' },
  { label: 'brake_force', type: 'property', detail: 'float' },
  { label: 'reverse_factor', type: 'property', detail: 'float' },
  { label: 'min_steer_speed', type: 'property', detail: 'float' },
  { label: 'freeze', type: 'property', detail: 'bool' },
];

const ANIM_MEMBERS = [
  { label: 'play', type: 'method', detail: '(clip_name, loop=True)' },
  { label: 'stop', type: 'method', detail: '()' },
  { label: 'has_animation', type: 'method', detail: '(clip_name) -> bool' },
  { label: 'is_playing', type: 'property', detail: 'bool' },
  { label: 'set_speed', type: 'method', detail: '(speed: float)' },
];

const SPRITE_MEMBERS = [
  { label: 'object_id', type: 'property', detail: 'str' },
  { label: 'frame', type: 'property', detail: 'int' },
  { label: 'layer', type: 'property', detail: '"Background"|"Foreground"|"Player"|"UI"' },
];

const COLLIDER_MEMBERS = [
  { label: 'is_trigger', type: 'property', detail: 'bool' },
  { label: 'layer', type: 'property', detail: 'int (physics layer 0-31)' },
  { label: 'layer_mask', type: 'property', detail: 'int (32-bit mask)' },
];

const RAYCAST_MEMBERS = [
  { label: 'cast', type: 'method', detail: '() -> RaycastHit | None' },
  { label: 'is_colliding', type: 'method', detail: '() -> bool' },
  { label: 'get_collider', type: 'method', detail: '() -> Entity | None' },
  { label: 'get_point', type: 'method', detail: '() -> Vec2' },
  { label: 'get_normal', type: 'method', detail: '() -> Vec2' },
  { label: 'get_distance', type: 'method', detail: '() -> float' },
  { label: 'get_origin', type: 'method', detail: '() -> Vec2' },
  { label: 'get_world_direction', type: 'method', detail: '() -> Vec2' },
  { label: 'name', type: 'property', detail: 'str' },
  { label: 'enabled', type: 'property', detail: 'bool' },
  { label: 'offset', type: 'property', detail: 'Vec2' },
  { label: 'direction', type: 'property', detail: 'Vec2' },
  { label: 'length', type: 'property', detail: 'float' },
  { label: 'rotate_with_entity', type: 'property', detail: 'bool' },
  { label: 'hit_triggers', type: 'property', detail: 'bool' },
  { label: 'layer_mask', type: 'property', detail: 'int' },
];

const EFFECTOR_MEMBERS = [
  { label: 'enabled', type: 'property', detail: 'bool' },
  { label: 'mode', type: 'property', detail: '"bounce"|"impulse"|"force"|"radial"|"surface"' },
  { label: 'direction', type: 'property', detail: 'Vec2' },
  { label: 'strength', type: 'property', detail: 'float' },
  { label: 'preserve_perpendicular', type: 'property', detail: 'bool' },
  { label: 'layer_mask', type: 'property', detail: 'int' },
];

const MOVER_MEMBERS = [
  { label: 'enabled', type: 'property', detail: 'bool' },
  { label: 'mode', type: 'property', detail: '"pingpong"|"linear"|"orbit"' },
  { label: 'anchor', type: 'property', detail: 'Vec2' },
  { label: 'offset', type: 'property', detail: 'Vec2' },
  { label: 'speed', type: 'property', detail: 'float' },
  { label: 'phase', type: 'property', detail: 'float' },
  { label: 'spin_speed', type: 'property', detail: 'float' },
  { label: 'carry_bodies', type: 'property', detail: 'bool' },
];

const TRANSFORM_MEMBERS = [
  { label: 'position', type: 'property', detail: 'Vec2' },
  { label: 'local_position', type: 'property', detail: 'Vec2' },
  { label: 'size', type: 'property', detail: 'Vec2' },
  { label: 'rotation', type: 'property', detail: 'float (radians)' },
  { label: 'get_world_position', type: 'method', detail: '() -> Vec2' },
];

const AUDIO_MEMBERS = [
  { label: 'clip', type: 'property', detail: 'str (audio/ filename)' },
  { label: 'bus', type: 'property', detail: '"sfx"|"music"' },
  { label: 'volume', type: 'property', detail: 'float (0..2)' },
  { label: 'pitch', type: 'property', detail: 'float (0.25..4)' },
  { label: 'loop', type: 'property', detail: 'bool' },
  { label: 'spatial', type: 'property', detail: 'bool' },
  { label: 'max_distance', type: 'property', detail: 'float' },
  { label: 'play', type: 'method', detail: '(player=None) -> None' },
];

const PARTICLE_MEMBERS = [
  { label: 'enabled', type: 'property', detail: 'bool' },
  { label: 'emitting', type: 'property', detail: 'bool' },
  { label: 'emit_rate', type: 'property', detail: 'float (particles/sec)' },
  { label: 'burst_count', type: 'property', detail: 'int' },
  { label: 'gravity', type: 'property', detail: 'float' },
  { label: 'angle', type: 'property', detail: 'float (degrees)' },
  { label: 'spread', type: 'property', detail: 'float (degrees)' },
  { label: 'shape', type: 'property', detail: '"circle"|"square"|"spark"' },
  { label: 'additive', type: 'property', detail: 'bool' },
  { label: 'burst', type: 'method', detail: '(count=0, player=None) -> None' },
];

const PARALLAX_MEMBERS = [
  { label: 'enabled', type: 'property', detail: 'bool' },
  { label: 'factor', type: 'property', detail: 'Vec2' },
  { label: 'repeat_x', type: 'property', detail: 'bool' },
  { label: 'repeat_y', type: 'property', detail: 'bool' },
  { label: 'auto_scroll', type: 'property', detail: 'Vec2' },
  { label: 'sort_order', type: 'property', detail: 'int' },
];

const LIGHT2D_MEMBERS = [
  { label: 'enabled', type: 'property', detail: 'bool' },
  { label: 'color', type: 'property', detail: '(r, g, b)' },
  { label: 'intensity', type: 'property', detail: 'float (0..5)' },
  { label: 'radius', type: 'property', detail: 'float (0.5..50)' },
  { label: 'falloff', type: 'property', detail: 'float (0.25..6)' },
  { label: 'inner_angle', type: 'property', detail: 'float (degrees)' },
  { label: 'outer_angle', type: 'property', detail: 'float (degrees)' },
  { label: 'flicker', type: 'property', detail: 'float (0..0.6)' },
  { label: 'glow', type: 'property', detail: 'float (0..1)' },
];

const TILEMAP_MEMBERS = [
  { label: 'enabled', type: 'property', detail: 'bool' },
  { label: 'object_id', type: 'property', detail: 'str' },
  { label: 'tile_size', type: 'property', detail: 'float' },
  { label: 'width', type: 'property', detail: 'int (read-only)' },
  { label: 'height', type: 'property', detail: 'int (read-only)' },
  { label: 'generate_colliders', type: 'property', detail: 'bool' },
  { label: 'physics_layer', type: 'property', detail: 'int (0..31)' },
  { label: 'merged_collider_count', type: 'property', detail: 'int (read-only)' },
  { label: 'get_tile', type: 'method', detail: '(col, row) -> int' },
  { label: 'set_tile', type: 'method', detail: '(col, row, tile_id) -> None' },
  { label: 'fill_rect', type: 'method', detail: '(col, row, width, height, tile_id) -> None' },
  { label: 'clear', type: 'method', detail: '() -> None' },
  { label: 'world_to_cell', type: 'method', detail: '(position: Vec2) -> tuple[int, int]' },
  { label: 'cell_to_world', type: 'method', detail: '(col, row) -> Vec2' },
];

const LIFECYCLE_AND_GLOBALS = [
  { label: 'shawnty', type: 'namespace', detail: 'engine module' },
  { label: 'Vec2', type: 'class', detail: '(x, y)' },
  { label: 'OnStart', type: 'method', apply: 'OnStart(self, entity, input):\n        ' },
  { label: 'OnUpdate', type: 'method', apply: 'OnUpdate(self, entity, dt, input):\n        ' },
  { label: 'OnDestroy', type: 'method', apply: 'OnDestroy(self, entity):\n        ' },
  { label: 'OnCollisionEnter', type: 'method', apply: 'OnCollisionEnter(self, entity, other, input):\n        ' },
  { label: 'OnCollisionExit', type: 'method', apply: 'OnCollisionExit(self, entity, other, input):\n        ' },
  { label: 'OnTriggerEnter', type: 'method', apply: 'OnTriggerEnter(self, entity, other, input):\n        ' },
  { label: 'OnTriggerExit', type: 'method', apply: 'OnTriggerExit(self, entity, other, input):\n        ' },
  { label: 'OnPlayerJoined', type: 'method', apply: 'OnPlayerJoined(self, entity, player):\n        ' },
  { label: 'OnPlayerLeft', type: 'method', apply: 'OnPlayerLeft(self, entity, player):\n        ' },
  { label: '@export_range', type: 'keyword', apply: '@export_range(0, 100, 1) ' },
  { label: '@export_color', type: 'keyword', apply: '@export_color ' },
  { label: '@export_enum', type: 'keyword', apply: '@export_enum(OptionA, OptionB) ' },
  { label: '@export_raycast', type: 'keyword', apply: '@export_raycast ' },
  { label: '@header', type: 'keyword', apply: '@header("Section")' },
];

export function createShawntyCompletionSource({ prefabs = [], scenes = [], sprites = [] }) {
  return (context) => {
    // String literal completions for shawnty.spawn("...") and shawnty.change_scene("...")
    const spawnStr = context.matchBefore(/shawnty\.spawn\(\s*["'][^"']*$/);
    if (spawnStr) {
      const qIdx = Math.max(spawnStr.text.lastIndexOf('"'), spawnStr.text.lastIndexOf("'"));
      return {
        from: spawnStr.from + qIdx + 1,
        options: prefabs.map((p) => ({ label: p, type: 'text', detail: 'prefab' })),
      };
    }
    const sceneStr = context.matchBefore(/shawnty\.change_scene\(\s*["'][^"']*$/);
    if (sceneStr) {
      const qIdx = Math.max(sceneStr.text.lastIndexOf('"'), sceneStr.text.lastIndexOf("'"));
      return {
        from: sceneStr.from + qIdx + 1,
        options: scenes.map((s) => ({ label: `scenes/${s}.scene`, type: 'text', detail: 'scene' })),
      };
    }
    const spriteStr = context.matchBefore(/(?:sprite\s*=\s*|object_id\s*=\s*)["'][^"']*$/);
    if (spriteStr) {
      const qIdx = Math.max(spriteStr.text.lastIndexOf('"'), spriteStr.text.lastIndexOf("'"));
      return {
        from: spriteStr.from + qIdx + 1,
        options: sprites.map((s) => ({ label: s, type: 'text', detail: 'sprite' })),
      };
    }

    // Dot-member completions
    const dot = context.matchBefore(/([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z0-9_]*)$/);
    if (dot) {
      const [, obj, partial] = dot.text.match(/([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z0-9_]*)$/) || [];
      const from = dot.to - (partial ? partial.length : 0);
      const low = (obj || '').toLowerCase();
      if (obj === 'shawnty') return { from, options: SHAWNTY_MEMBERS };
      if (low === 'entity' || low === 'other' || low === 'player' || low === 'bullet' || low === 'target') {
        return { from, options: ENTITY_MEMBERS };
      }
      if (low === 'input' || low === 'inp') return { from, options: INPUT_MEMBERS };
      if (low === 'rb' || low === 'body' || low === 'rigidbody') return { from, options: RB_MEMBERS };
      if (low === 'ctrl' || low === 'controller') return { from, options: CTRL_MEMBERS };
      if (low === 'anim' || low === 'animator') return { from, options: ANIM_MEMBERS };
      if (low === 'sprite' || low === 'sp') return { from, options: SPRITE_MEMBERS };
      if (low === 'col' || low === 'collider') return { from, options: COLLIDER_MEMBERS };
      if (low === 'ray' || low === 'raycast' || low === 'sight' || low === 'sensor' || low.endsWith('_ray')) {
        return { from, options: RAYCAST_MEMBERS };
      }
      if (low === 'eff' || low === 'effector') return { from, options: EFFECTOR_MEMBERS };
      if (low === 'mv' || low === 'mover') return { from, options: MOVER_MEMBERS };
      if (low === 'tr' || low === 'trans' || low === 'transform') return { from, options: TRANSFORM_MEMBERS };
      if (low === 'audio' || low === 'sfx' || low === 'src' || low === 'audiosource') return { from, options: AUDIO_MEMBERS };
      if (low === 'pt' || low === 'particles' || low === 'emitter' || low === 'vfx') return { from, options: PARTICLE_MEMBERS };
      if (low === 'px' || low === 'parallax') return { from, options: PARALLAX_MEMBERS };
      if (low === 'light' || low === 'light2d' || low === 'lamp') return { from, options: LIGHT2D_MEMBERS };
      if (low === 'tm' || low === 'tilemap' || low === 'grid') return { from, options: TILEMAP_MEMBERS };
      return null;
    }

    // Decorator or keyword/lifecycle completions
    const word = context.matchBefore(/[@A-Za-z_][A-Za-z0-9_]*/);
    if (!word || (word.from === word.to && !context.explicit)) return null;
    return {
      from: word.from,
      options: LIFECYCLE_AND_GLOBALS,
    };
  };
}
