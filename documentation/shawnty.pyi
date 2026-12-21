"""Type information for editors. Put next to your scripts for autocompletion in VS Code and others."""
from typing import Any, Callable, Optional, TypeAlias

Prefab: TypeAlias = str
"""Expose a prefab picker & drag-drop slot in the Inspector (pass to shawnty.spawn)."""
Scene: TypeAlias = str
"""Expose a scene picker slot in the Inspector (pass to shawnty.change_scene)."""

KEY_W: int
KEY_A: int
KEY_S: int
KEY_D: int
KEY_Q: int
KEY_E: int
KEY_R: int
KEY_F: int
KEY_SPACE: int
KEY_ESCAPE: int
KEY_ENTER: int
KEY_TAB: int
KEY_SHIFT: int
KEY_CTRL: int
KEY_ALT: int
KEY_UP: int
KEY_DOWN: int
KEY_LEFT: int
KEY_RIGHT: int
KEY_1: int
KEY_2: int
KEY_3: int
KEY_4: int
KEY_5: int
MOUSE_LEFT: int
MOUSE_RIGHT: int
MOUSE_MIDDLE: int

class Vec2:
    x: float
    y: float
    def __init__(self, x: float = ..., y: float = ...) -> None: ...
    def __add__(self, other: Vec2) -> Vec2: ...
    def __sub__(self, other: Vec2) -> Vec2: ...
    def __mul__(self, scale: float) -> Vec2: ...
    def __rmul__(self, scale: float) -> Vec2: ...
    def __neg__(self) -> Vec2: ...
    def length(self) -> float: ...
    def normalized(self) -> Vec2: ...
    @staticmethod
    def distance(a: Vec2, b: Vec2) -> float: ...
    @staticmethod
    def dot(a: Vec2, b: Vec2) -> float: ...
    @staticmethod
    def zero() -> Vec2: ...
    @staticmethod
    def one() -> Vec2: ...
    @staticmethod
    def up() -> Vec2: ...
    @staticmethod
    def right() -> Vec2: ...

class Transform:
    position: Vec2
    local_position: Vec2
    size: Vec2
    rotation: float
    def get_world_position(self) -> Vec2: ...

class RigidBody:
    velocity: Vec2
    drag: float
    damping: float
    gravity_scale: float
    use_gravity: bool
    elasticity: float
    mass: float
    def add_force(self, force: Vec2) -> None: ...
    def apply_impulse(self, impulse: Vec2) -> None: ...

class Collider:
    is_trigger: bool
    layer: int
    """Physics layer index (0-31) that this collider occupies"""
    layer_mask: int
    """Bitmask of physics layers this collider interacts with"""

class Animator:
    @property
    def is_playing(self) -> bool: ...
    def play(self, clip_name: str, loop: bool = True) -> None: ...
    def stop(self) -> None: ...
    def has_animation(self, clip_name: str) -> bool: ...
    def set_speed(self, speed: float) -> None: ...

class Sprite:
    object_id: str
    frame: int
    layer: str

class Controller:
    type: str
    """"platformer", "topdown", "car", "spaceship" or "none" (your script moves the player)"""
    speed: float
    acceleration: float
    damping: float
    jump: float
    fall_gravity: float
    max_fall_speed: float
    air_control: float
    coyote_time: float
    ground_check_dist: float
    turn_speed: float
    grip: float
    brake_force: float
    reverse_factor: float
    min_steer_speed: float
    freeze: bool
    ground_categories: list[str]
    """Categories that count as ground for Platformer jumping; empty = any solid collider"""

class Input:
    """A player's keys and mouse. Empty for scripts that are not on a player."""
    def is_key_down(self, key: int) -> bool: ...
    def is_key_pressed(self, key: int) -> bool: ...
    def is_key_released(self, key: int) -> bool: ...
    def is_mouse_down(self, button: int) -> bool: ...
    def is_mouse_pressed(self, button: int) -> bool: ...
    def get_aim(self) -> Vec2: ...
    """Where the player's mouse points in the world"""
    def get_mouse_position(self) -> Vec2: ...

class Entity:
    position: Vec2
    def get_name(self) -> str: ...
    def get_id(self) -> int: ...
    def get_category(self) -> str: ...
    def is_alive(self) -> bool: ...
    def get_transform(self) -> Optional[Transform]: ...
    def get_rigidbody(self) -> Optional[RigidBody]: ...
    def get_collider(self) -> Optional[Collider]: ...
    def get_animator(self) -> Optional[Animator]: ...
    def get_sprite(self) -> Optional[Sprite]: ...
    def get_controller(self) -> Optional[Controller]: ...
    def get_raycast(self, name: str | Raycast = "") -> Optional[Raycast]: ...
    """Get a Raycast sensor attached to this entity by name (or the first one if omitted)"""
    def get_raycasts(self) -> list[Raycast]: ...
    """All Raycast sensors attached to this entity"""
    def get_effector(self) -> Optional[Effector]: ...
    """Get the 0ms client-predicted Physics Effector attached to this entity, or None"""
    def add_effector(
        self,
        mode: str = "bounce",
        direction: Vec2 = ...,
        strength: float = 21.0,
        preserve_perpendicular: bool = True,
        enabled: bool = True,
        layer_mask: int = 0xFFFFFFFF,
    ) -> Effector: ...
    """Attach or replace a 0ms client-predicted Physics Effector (bounce, impulse, force, radial, or surface)"""
    def remove_effector(self) -> None: ...
    """Remove the Physics Effector from this entity and replicate the removal to clients"""
    def get_mover(self) -> Optional[Mover]: ...
    """Get the 0ms tick-deterministic Path Mover attached to this entity, or None"""
    def add_mover(
        self,
        mode: str = "pingpong",
        offset: Vec2 = ...,
        speed: float = 1.0,
        phase: float = 0.0,
        spin_speed: float = 0.0,
        carry_bodies: bool = True,
        enabled: bool = True,
    ) -> Mover: ...
    """Attach or replace a 0ms client-predicted Path Mover (pingpong, linear, or orbit)"""
    def remove_mover(self) -> None: ...
    """Remove the Path Mover from this entity and replicate the removal to clients"""
    def get_audio_source(self) -> Optional[AudioSource]: ...
    """Get the AudioSource component attached to this entity, or None"""
    def add_audio_source(
        self,
        clip: str = "",
        bus: str = "sfx",
        volume: float = 0.8,
        pitch: float = 1.0,
        loop: bool = False,
        play_on_start: bool = True,
        spatial: bool = False,
        max_distance: float = 24.0,
    ) -> AudioSource: ...
    """Attach or replace an AudioSource component on this entity"""
    def remove_audio_source(self) -> None: ...
    """Remove the AudioSource component from this entity"""
    def get_particles(self) -> Optional[ParticleEmitter]: ...
    """Get the ParticleEmitter component attached to this entity, or None"""
    def add_particles(
        self,
        emit_rate: float = 22.0,
        burst_count: int = 16,
        shape: str = "circle",
        additive: bool = True,
        emitting: bool = True,
    ) -> ParticleEmitter: ...
    """Attach or replace a 2D ParticleEmitter component on this entity"""
    def remove_particles(self) -> None: ...
    """Remove the ParticleEmitter component from this entity"""
    def burst_particles(self, count: int = 0, player: Optional[Entity] = None) -> None: ...
    """Emit a networked particle burst from this entity's position (count=0 uses component burst_count)"""
    def get_parallax(self) -> Optional[Parallax]: ...
    """Get the Parallax Background component attached to this entity, or None"""
    def add_parallax(
        self,
        factor: Vec2 = ...,
        repeat_x: bool = False,
        repeat_y: bool = False,
        auto_scroll: Vec2 = ...,
        sort_order: int = -10,
    ) -> Parallax: ...
    """Attach or replace a Parallax Background component on this entity"""
    def remove_parallax(self) -> None: ...
    """Remove the Parallax Background component from this entity"""
    def get_light(self) -> Optional[Light2D]: ...
    """Get the Light2D point/spotlight component attached to this entity, or None"""
    def add_light(
        self,
        color: Optional[tuple[float, float, float]] = None,
        intensity: float = 1.4,
        radius: float = 6.0,
        falloff: float = 1.6,
        outer_angle: float = 360.0,
        inner_angle: float = 360.0,
        flicker: float = 0.0,
        glow: float = 0.22,
    ) -> Light2D: ...
    """Attach or replace a 2D point or spotlight component on this entity"""
    def remove_light(self) -> None: ...
    """Remove the Light2D component from this entity"""
    def get_tilemap(self) -> Optional[Tilemap]: ...
    """Get the 2D Tilemap component attached to this entity, or None"""
    def add_tilemap(
        self,
        object_id: str = "",
        width: int = 24,
        height: int = 12,
        tile_size: float = 1.0,
        generate_colliders: bool = True,
        layer: str = "Background",
        physics_layer: int = 1,
    ) -> Tilemap: ...
    """Attach or replace a 2D Tilemap component with auto-merged colliders on this entity"""
    def remove_tilemap(self) -> None: ...
    """Remove the Tilemap component from this entity"""
    def get_script(self, class_name: str = "") -> Any: ...
    """The Python object attached to this entity (or the one matching class_name), or None"""
    def get_scripts(self) -> list[Any]: ...
    """All Python script objects attached to this entity"""
    def get_input(self) -> Input: ...
    def destroy(self) -> None: ...
    """Removes the entity and its children at the end of the frame"""

class RaycastHit:
    @property
    def entity(self) -> Entity: ...
    @property
    def point(self) -> Vec2: ...
    @property
    def normal(self) -> Vec2: ...
    @property
    def distance(self) -> float: ...

class Raycast:
    """Reference to a Raycast sensor component on an entity. Annotate a class field with shawnty.Raycast to pick one in the Inspector."""
    name: str
    enabled: bool
    offset: Vec2
    direction: Vec2
    length: float
    rotate_with_entity: bool
    hit_triggers: bool
    layer_mask: int
    def cast(self) -> Optional[RaycastHit]: ...
    def is_colliding(self) -> bool: ...
    def get_collider(self) -> Optional[Entity]: ...
    def get_point(self) -> Vec2: ...
    def get_normal(self) -> Vec2: ...
    def get_distance(self) -> float: ...
    def get_origin(self) -> Vec2: ...
    def get_world_direction(self) -> Vec2: ...

class Effector:
    """0ms client-predicted physics zone/surface effector (replicated automatically to all clients)."""
    enabled: bool
    mode: str
    direction: Vec2
    strength: float
    preserve_perpendicular: bool
    layer_mask: int

class Mover:
    """0ms tick-deterministic moving platform / orbiting obstacle (carries resting Dynamic bodies)."""
    enabled: bool
    mode: str
    anchor: Vec2
    offset: Vec2
    speed: float
    phase: float
    spin_speed: float
    carry_bodies: bool

class AudioSource:
    """Entity-attached SFX or music source (replicated on play)."""
    clip: str
    bus: str
    volume: float
    pitch: float
    loop: bool
    spatial: bool
    max_distance: float
    def play(self, player: Optional[Entity] = None) -> None: ...
    """Trigger this AudioSource clip on all clients (or one target player)"""

class ParticleEmitter:
    """Client-simulated 2D GPU-batched particle emitter."""
    enabled: bool
    emitting: bool
    emit_rate: float
    burst_count: int
    gravity: float
    angle: float
    spread: float
    shape: str
    additive: bool
    def burst(self, count: int = 0, player: Optional[Entity] = None) -> None: ...
    """Fire a networked particle burst using this emitter's settings"""

class Parallax:
    """Depth-layered camera-relative scrolling & infinite tiling background component."""
    enabled: bool
    factor: Vec2
    repeat_x: bool
    repeat_y: bool
    auto_scroll: Vec2
    sort_order: int

class Light2D:
    """GPU-shaded 2D point or spotlight with optional flicker and volumetric glow halo."""
    enabled: bool
    color: tuple[float, float, float]
    intensity: float
    radius: float
    falloff: float
    inner_angle: float
    outer_angle: float
    flicker: float
    glow: float

class Tilemap:
    """2D grid tilemap with frustum-culled rendering and greedy auto-merged AABB colliders."""
    enabled: bool
    object_id: str
    tile_size: float
    @property
    def width(self) -> int: ...
    @property
    def height(self) -> int: ...
    generate_colliders: bool
    physics_layer: int
    @property
    def merged_collider_count(self) -> int: ...
    def get_tile(self, col: int, row: int) -> int: ...
    def set_tile(self, col: int, row: int, tile_id: int) -> None: ...
    def fill_rect(self, col: int, row: int, width: int, height: int, tile_id: int) -> None: ...
    def clear(self) -> None: ...
    def world_to_cell(self, position: Vec2) -> tuple[int, int]: ...
    def cell_to_world(self, col: int, row: int) -> Vec2: ...

def spawn(prefab: str, position: Vec2 = ...) -> Entity: ...
def create_entity(
    name: str, position: Vec2 = ..., size: Vec2 = ..., sprite: str = "", category: str = "Environment",
    layer: str = "Foreground", collider: str = "", body: str = "", gravity: bool = False,
    script: str = "", script_class: str = "", properties: dict[str, Any] = ...,
) -> Entity: ...
def find(name: str) -> Optional[Entity]: ...
def find_all(name: Optional[str] = None, category: Optional[str] = None) -> list[Entity]: ...
def get_players() -> list[Entity]: ...
def raycast(origin: Vec2, direction: Vec2, length: float, ignore: Optional[Entity] = None, hit_triggers: bool = False, layer_mask: int = 0xFFFFFFFF) -> Optional[RaycastHit]: ...
def box_cast(start: Vec2, end: Vec2, size: Vec2, ignore: Optional[Entity] = None, hit_triggers: bool = False, layer_mask: int = 0xFFFFFFFF) -> Optional[RaycastHit]: ...
def circle_cast(start: Vec2, end: Vec2, radius: float, ignore: Optional[Entity] = None, hit_triggers: bool = False, layer_mask: int = 0xFFFFFFFF) -> Optional[RaycastHit]: ...
def overlap_box(center: Vec2, size: Vec2) -> list[Entity]: ...
def time() -> float: ...
def after(seconds: float, callback: Callable[[], Any]) -> int: ...
def every(seconds: float, callback: Callable[[], Any]) -> int: ...
def cancel(timer: int) -> None: ...
def change_scene(path: str) -> None: ...
def is_server() -> bool: ...
def set_hud(
    id: str,
    text: str,
    x: float = 24.0,
    y: float = 24.0,
    color: Optional[tuple[float, float, float]] = None,
    scale: float = 1.0,
    player: Optional[Entity] = None,
) -> None: ...
"""Display or update HUD text on all clients (or one player) at screen coords (1280x720 canvas)"""
def clear_hud(id: str, player: Optional[Entity] = None) -> None: ...
"""Hide a HUD text element by id"""
def play_sound(
    clip: str,
    volume: float = 1.0,
    pitch: float = 1.0,
    entity: Optional[Entity] = None,
    player: Optional[Entity] = None,
    max_distance: float = 24.0,
) -> None: ...
"""Play a one-shot SFX clip from audio/ on all clients (pass entity for 2D spatial audio, or player for one recipient)"""
def play_music(
    clip: str,
    volume: float = 0.65,
    loop: bool = True,
    player: Optional[Entity] = None,
) -> None: ...
"""Start a background music track from audio/ on all clients (or one player)"""
def stop_music(player: Optional[Entity] = None) -> None: ...
"""Stop background music on all clients (or one player)"""
def emit_particles(
    position: Vec2,
    count: int = 16,
    color: Optional[tuple[float, float, float] | tuple[float, float, float, float]] = None,
    color_end: Optional[tuple[float, float, float] | tuple[float, float, float, float]] = None,
    speed: float = 4.0,
    spread: float = 360.0,
    angle: float = 90.0,
    gravity: float = -6.0,
    size: float = 0.22,
    size_end: float = 0.03,
    lifetime: float = 0.45,
    shape: str = "circle",
    additive: bool = True,
    player: Optional[Entity] = None,
) -> None: ...
"""Spawn a networked one-shot 2D particle burst at a world position (colors are 0..1 RGB or RGBA tuples)"""
def camera_shake(
    intensity: float = 0.45,
    duration: float = 0.25,
    frequency: float = 28.0,
    player: Optional[Entity] = None,
) -> None: ...
"""Trigger trauma-damped screen shake on all clients (or one target player)"""
def set_camera_zoom(
    scale: float,
    smoothness: float = 6.0,
    player: Optional[Entity] = None,
) -> None: ...
"""Smoothly animate client camera zoom scale (0.2-10.0; larger zooms out; smoothness=0 snaps)"""
def set_camera_position(
    position: Vec2,
    duration: float = 0.0,
    player: Optional[Entity] = None,
) -> None: ...
"""Pan client camera to a world position (duration > 0 returns to player follow automatically; 0 holds until reset_camera)"""
def set_camera_bounds(
    min_pos: Vec2,
    max_pos: Vec2,
    enabled: bool = True,
    player: Optional[Entity] = None,
) -> None: ...
"""Update or toggle the client camera world-bounds clamp rectangle at runtime"""
def reset_camera(player: Optional[Entity] = None) -> None: ...
"""Clear scripted zoom, focus pan, and shake overrides, restoring scene camera defaults"""
def set_ambient_light(
    color: Optional[tuple[float, float, float]] = None,
    intensity: float = 0.4,
    enabled: bool = True,
    player: Optional[Entity] = None,
) -> None: ...
"""Enable, tint, or dim 2D ambient lighting across all clients (or one target player)"""
def get_ping(player: Entity) -> int: ...
"""Measured ENet round-trip time in milliseconds for a player (0 if offline)"""
def lag_compensate(projectile: Entity, owner: Entity, max_ms: float = 120.0) -> float: ...
"""Advance a newly spawned projectile along its velocity by half the owner's RTT (wall-clamped, max 150ms, ignores unsettled 500ms default RTT) and return seconds compensated"""
def set_predicted_shot(
    player: Entity,
    key: int,
    sprite: str,
    speed: float = 14.0,
    size: float = 0.6,
    lifetime: float = 0.18,
    cooldown: float = 0.25,
    is_mouse: bool = True,
    enabled: bool = True,
) -> None: ...
"""Configure a 0ms client-side cosmetic predicted projectile on the player's own client, seamlessly handed off on NetSpawn (key=-1 clears all rules)"""
def set_ui_active(target: str, active: bool, player: Optional[Entity] = None) -> None: ...
"""Show or hide an editor UI-mode element (Panel, Button, Text, Input) by editorId or name on all clients (or one player)"""
def set_ui_text(target: str, text: str, player: Optional[Entity] = None) -> None: ...
"""Update text of an editor UI-mode Text, Button label, or Input element by editorId or name on all clients (or one player)"""
