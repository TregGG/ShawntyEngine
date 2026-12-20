# Physics & Collisions

The engine separates collision detection (bounding boxes and triggers) from physics simulation (movement, acceleration, and bouncing) using registry components.

---

## 1. Colliders (Hitboxes)
To make an entity interact with the physics system, attach a `ColliderComponent` using the registry. This defines an axis-aligned bounding box (AABB) around the entity.

```cpp
ColliderComponent pc;
pc.SetAutoBounds(true); // Automatically scales hitbox to match the sprite's size
scene->registry.AddComponent<ColliderComponent>(pID, pc);
```

### Triggers vs. Solid Colliders
By default, colliders are solid and displace other objects. Marking a collider as a trigger turns it into a sensor:
```cpp
pc.SetTrigger(true); // Objects pass right through it
```

### Handling Trigger Events
Triggers notify registered listeners on collision using OnTriggerEnter and OnTriggerExit events:
```cpp
pc.SetOnTriggerEnter([scene](EntityID self, EntityID other) {
    std::string_view selfName = scene->registry.GetName(self);
    std::string_view otherName = scene->registry.GetName(other);
    ENGINE_LOG("'%s' collided with '%s'", std::string(selfName).c_str(), std::string(otherName).c_str());
});
```

---

## 2. RigidBodies (Forces & Movement)
Adding a `RigidBodyComponent` to an entity enables physics updates (gravity, velocity, drag, elasticity) inside the `PhysicsSystem`.

```cpp
RigidBodyComponent prb;
prb.SetType(BodyType::Dynamic); // Dynamic (simulated), Static (walls/ground), or Kinematic (manual velocity)
prb.SetMass(1.0f);
prb.SetDrag(2.0f); // Damping coefficient slowing velocity
prb.SetUseGravity(true);
prb.SetGravityScale(2.0f);
scene->registry.AddComponent<RigidBodyComponent>(pID, prb);
```

### Applying Forces
Instead of manually updating positions, apply force vectors to the RigidBody component:
```cpp
if (m_Input->IsKeyDown(GLFW_KEY_D)) {
    auto& rb = scene->registry.GetComponent<RigidBodyComponent>(pID);
    rb.AddForce(glm::vec2(50.0f, 0.0f));
}
```

---

## 3. Raycasting & Shape Casting
The `PhysicsSystem` can test what entities intersect lines or shapes swept along a path.

### Raycasts
Shoots a ray of given length in a direction and returns a `RaycastHit` struct containing the point of collision and the `EntityID` of the object hit.
```cpp
RaycastHit hit;
glm::vec2 start = transform.position;
glm::vec2 direction(1.0f, 0.0f);
float length = 15.0f;

if (RAYCAST(start, direction, length, hit)) {
    std::string_view hitName = scene->registry.GetName(hit.entity);
    ENGINE_LOG("Ray hit object: %s", std::string(hitName).c_str());
}
```

### Shape Sweeps
Sweeps a Box or Circle shape centered along the path from `start` to `end` coordinates.
```cpp
RaycastHit hit;
uint32_t layerMask = 0xFFFFFFFF;

// Sweep a 1.0x1.0 box
if (BOX_CAST(start, end, glm::vec2(1.0f), hit, layerMask)) {
    // hit.point represents the surface point of contact
}

// Sweep a circle with a radius of 0.5
if (CIRCLE_CAST(start, end, 0.5f, hit, layerMask)) {
    ...
}
```

---

## 4. Physics Effectors (0 ms Client-Predicted Zones)

`EffectorComponent` creates data-driven physics zones (trampolines, boost pads, wind tunnels, gravity wells, slow/speed surfaces) that execute identically inside `PhysicsSystem::Update()` and `PhysicsSystem::StepBody()` on **both server and client**. Because they replicate over `NetLook` and run inside client prediction and rollback replay, players feel **0 ms latency** with no rubber-banding even when spawned or modified dynamically from Python.

Attach an `EffectorComponent` alongside a `ColliderComponent` (typically `isTrigger: true`):

| Mode | Scene JSON `"mode"` | Behavior |
|---|---|---|
| `EffectorComponent::Mode::Bounce` | `"bounce"` | Sets velocity along `direction` to `strength` (trampoline / spring pad). Keeps perpendicular speed when `preservePerpendicular` is true. |
| `EffectorComponent::Mode::Impulse` | `"impulse"` | Rapidly accelerates velocity along `direction` up to `strength` (nitro strip / boost pad). |
| `EffectorComponent::Mode::Force` | `"force"` | Applies continuous acceleration `strength * dt` along `direction` while overlapping (wind tunnel / conveyor). |
| `EffectorComponent::Mode::Radial` | `"radial"` | Pushes outward (`strength > 0`, repulsor) or pulls inward (`strength < 0`, black hole / gravity well) toward the entity center. |
| `EffectorComponent::Mode::Surface` | `"surface"` | Smoothly scales speed toward `strength` while inside (`< 1` mud/water slow, `> 1` ice/turbo). |

### Scene JSON Example
```json
"effector": {
  "enabled": true,
  "mode": "bounce",
  "direction": [0, 1],
  "strength": 21.0,
  "preservePerpendicular": true,
  "layerMask": 4294967295
}
```

---

## 5. Path Movers (0 ms Tick-Deterministic Moving Platforms)

`MoverComponent` moves platforms, elevators, doors, and orbiting hazards deterministically from the exact integer network tick (`tick / 60.0`) on **both server and client**, and automatically carries Dynamic bodies standing on top (`carryBodies: true`). Because both sides evaluate the exact same platform position at every tick (including during rollback replay), standing near a moving platform's edge never snaps or desyncs.

| Mode | Scene JSON `"mode"` | Path |
|---|---|---|
| `MoverComponent::Mode::PingPong` | `"pingpong"` | `anchor + offset * sin(t * speed + phase)` |
| `MoverComponent::Mode::Linear` | `"linear"` | Constant-speed triangle back-and-forth between `anchor - offset` and `anchor + offset` |
| `MoverComponent::Mode::Orbit` | `"orbit"` | `anchor + (offset.x * cos, offset.y * sin)` |

---

## 6. Tilemaps & Auto-Merged Colliders

`TilemapComponent` automatically runs a greedy 2D rectangle-merging pass (`RebuildMergedColliders()`) to fuse neighboring solid tiles into the minimal set of seam-free AABB colliders. Merged tilemap colliders participate identically in:
- `PhysicsSystem::Update()` and `StepBody()` (**0 ms client-side prediction & rollback parity**)
- `CheckCollisions()` (`OnCollisionEnter` / `OnCollisionExit` Python callbacks)
- `Raycast`, `BoxCast`, `CircleCast`, and `shawnty.overlap_box`

See [`tilemaps.md`](./tilemaps.md) for the full JSON schema, Python `Tilemap` API, and Web Editor painting workflow.
