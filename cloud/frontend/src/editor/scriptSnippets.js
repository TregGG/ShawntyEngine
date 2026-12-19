export const SNIPPET_CATEGORIES = [
  {
    id: 'inspector',
    label: 'Inspector & Setup',
    snippets: [
      {
        label: 'Expose Prefab / Asset / Raycast Slots',
        desc: 'Unity-style drag-and-drop Prefab, Sprite, Scene, Entity & Raycast fields',
        tags: 'export prefab sprite scene entity raycast field variable inspector',
        code: `bullet_prefab: shawnty.Prefab = "bullet"
    hit_sprite: shawnty.Sprite = "player_box"
    next_scene: shawnty.Scene = "scenes/main.scene"
    target_name: shawnty.Entity = ""
    sight: shawnty.Raycast = "sight"`,
      },
      {
        label: 'Expose Dropdown Enum',
        desc: 'Show a custom dropdown menu in the Inspector',
        tags: 'export enum dropdown options inspector variable',
        code: `# @export_enum(Red, Green, Blue) team_color
    team_color = "Red"`,
      },
      {
        label: 'Script Class Boilerplate',
        desc: 'Complete class with OnStart, OnUpdate and OnDestroy',
        tags: 'class lifecycle start update destroy template',
        code: `class MyBehavior:
    speed = 5.0

    def OnStart(self, entity, input):
        pass

    def OnUpdate(self, entity, dt, input):
        pass

    def OnDestroy(self, entity):
        pass`,
      },
    ],
  },
  {
    id: 'input',
    label: 'Input & Movement',
    snippets: [
      {
        label: 'Keyboard Input',
        desc: 'Check held, just-pressed, and released keys',
        tags: 'key input keyboard wasd space shift down pressed released',
        code: `if input.is_key_down(shawnty.KEY_W):
            pass
        if input.is_key_pressed(shawnty.KEY_SPACE):
            pass
        if input.is_key_released(shawnty.KEY_SHIFT):
            pass`,
      },
      {
        label: 'Mouse Aim & Click',
        desc: 'Get aim direction from entity toward player cursor',
        tags: 'mouse aim click direction shoot cursor',
        code: `if input.is_mouse_pressed(shawnty.MOUSE_LEFT):
            direction = (input.get_aim() - entity.position).normalized()`,
      },
      {
        label: 'Nitro / Controller Boost',
        desc: 'Tune Car, Platformer, or Spaceship controller live',
        tags: 'controller car speed acceleration grip nitro boost shift',
        code: `ctrl = entity.get_controller()
        if ctrl:
            ctrl.speed = 16.0 if input.is_key_down(shawnty.KEY_SHIFT) else 10.0
            ctrl.acceleration = 26.0 if input.is_key_down(shawnty.KEY_SHIFT) else 18.0`,
      },
      {
        label: 'Switch Controller Mode',
        desc: 'Switch between platformer, topdown, car, spaceship, or none',
        tags: 'controller mode car spaceship platformer topdown none',
        code: `ctrl = entity.get_controller()
        if ctrl:
            ctrl.type = "car"  # platformer | topdown | car | spaceship | none
            ctrl.speed = 10.0
            ctrl.turn_speed = 3.4
            ctrl.grip = 5.5`,
      },
      {
        label: 'RigidBody Velocity & Impulse',
        desc: 'Set velocity, apply instant impulse, or continuous force',
        tags: 'rigidbody velocity impulse force jump knockback physics',
        code: `rb = entity.get_rigidbody()
        if rb:
            rb.velocity = shawnty.Vec2(5.0, rb.velocity.y)
            rb.apply_impulse(shawnty.Vec2(0.0, 12.0))`,
      },
      {
        label: 'Patrol / Moving Platform',
        desc: 'Smooth sine-wave horizontal movement',
        tags: 'move platform patrol sin oscillate',
        code: `self.t = getattr(self, "t", 0.0) + dt
        origin = getattr(self, "origin", entity.position)
        self.origin = origin
        entity.position = shawnty.Vec2(origin.x + math.sin(self.t * 2.0) * 3.0, origin.y)`,
      },
    ],
  },
  {
    id: 'colliders',
    label: 'Colliders & Physics',
    snippets: [
      {
        label: 'OnTriggerEnter / Exit',
        desc: 'React when another collider enters or leaves a trigger zone',
        tags: 'collider trigger enter exit pickup zone overlap',
        code: `def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player":
            print(f"{other.get_name()} entered {entity.get_name()}")

    def OnTriggerExit(self, entity, other, input):
        print(f"{other.get_name()} left {entity.get_name()}")`,
      },
      {
        label: 'OnCollisionEnter / Exit',
        desc: 'React when two solid colliders touch or separate',
        tags: 'collider collision hit solid bounce damage impact',
        code: `def OnCollisionEnter(self, entity, other, input):
        print(f"Hit {other.get_name()} ({other.get_category()})")

    def OnCollisionExit(self, entity, other, input):
        pass`,
      },
      {
        label: 'Toggle Collider Trigger / Mask',
        desc: 'Switch between solid and trigger or change collision layer mask',
        tags: 'collider is_trigger layer_mask solid pass through',
        code: `col = entity.get_collider()
        if col:
            col.is_trigger = True
            col.layer_mask = 0xFFFFFFFF`,
      },
      {
        label: 'Raycast Sensor Reference',
        desc: 'Bind an Inspector Raycast component and query hits in OnUpdate',
        tags: 'raycast sensor component sight ground check reference inspector',
        code: `sight: shawnty.Raycast = "sight"

    def OnUpdate(self, entity, dt, input):
        if self.sight and self.sight.is_colliding():
            hit_entity = self.sight.get_collider()
            print("Saw:", hit_entity.get_name(), "dist:", self.sight.get_distance())`,
      },
      {
        label: 'Ground / Line Raycast',
        desc: 'Cast a ray and inspect hit entity, point, normal & distance',
        tags: 'raycast ground line of sight physics hit',
        code: `hit = shawnty.raycast(entity.position, shawnty.Vec2(0, -1), 1.0, ignore=entity)
        if hit:
            print("Hit:", hit.entity.get_name(), "at", hit.point, "dist:", hit.distance)`,
      },
      {
        label: 'Box / Circle Sweep Cast',
        desc: 'Sweep a box or circle along a path to detect obstacles',
        tags: 'box_cast circle_cast sweep cast collider physics',
        code: `hit = shawnty.box_cast(entity.position, entity.position + shawnty.Vec2(3, 0), shawnty.Vec2(1, 1), ignore=entity)
        # Or: shawnty.circle_cast(start, end, radius, ignore=entity)
        if hit:
            print("Blocked by:", hit.entity.get_name())`,
      },
      {
        label: 'Area Overlap (Explosion / Aura)',
        desc: 'Find all entities overlapping a box region',
        tags: 'overlap_box area explosion radius query collider',
        code: `nearby = shawnty.overlap_box(entity.position, shawnty.Vec2(4.0, 4.0))
        for other in nearby:
            if other != entity and other.get_category() == "Enemy":
                other.destroy()`,
      },
    ],
  },
  {
    id: 'animation',
    label: 'Animation & Sprites',
    snippets: [
      {
        label: 'Play / Stop Animation',
        desc: 'Play a named animation clip and control playback speed',
        tags: 'animator animation play stop speed clip loop',
        code: `anim = entity.get_animator()
        if anim and anim.has_animation("run"):
            anim.set_speed(1.2)
            anim.play("run", loop=True)`,
      },
      {
        label: 'One-Shot Animation',
        desc: 'Play a non-looping clip like attack or jump',
        tags: 'animator animation oneshot attack jump non-looping',
        code: `anim = entity.get_animator()
        if anim and anim.has_animation("attack"):
            anim.play("attack", loop=False)`,
      },
      {
        label: 'Swap Sprite / Frame / Layer',
        desc: 'Change an entity sprite object, frame index, or render layer',
        tags: 'sprite object_id frame layer swap visual texture',
        code: `sp = entity.get_sprite()
        if sp:
            sp.object_id = "player_box"
            sp.frame = 0
            sp.layer = "Foreground"  # Background | Foreground | Player | UI`,
      },
      {
        label: 'Rotate & Resize Transform',
        desc: 'Update rotation (radians), size, or world position',
        tags: 'transform rotation scale size position angle',
        code: `t = entity.get_transform()
        if t:
            t.rotation += 2.0 * dt
            t.size = shawnty.Vec2(1.5, 1.5)`,
      },
    ],
  },
  {
    id: 'entities',
    label: 'Entities & Prefabs',
    snippets: [
      {
        label: 'Shoot Prefab on Click',
        desc: 'Spawn an Inspector-assigned bullet prefab toward mouse aim',
        tags: 'shoot bullet projectile prefab spawn click weapon',
        code: `if input.is_mouse_pressed(shawnty.MOUSE_LEFT) and self.bullet_prefab:
            direction = (input.get_aim() - entity.position).normalized()
            bullet = shawnty.spawn(self.bullet_prefab, entity.position + direction * 1.2)
            rb = bullet.get_rigidbody()
            if rb:
                rb.velocity = direction * self.bullet_speed
            shawnty.after(2.0, bullet.destroy)`,
      },
      {
        label: 'Spawn Prefab',
        desc: 'Instantiate any prefab by name at a world position',
        tags: 'spawn prefab instantiate enemy crate item',
        code: `obj = shawnty.spawn("bullet", entity.position + shawnty.Vec2(0, 1.5))`,
      },
      {
        label: 'Create Entity in Code',
        desc: 'Build a dynamic entity with sprite, collider, and rigidbody',
        tags: 'create_entity dynamic spawn runtime',
        code: `e = shawnty.create_entity(
            "Crate", entity.position + shawnty.Vec2(2, 0), shawnty.Vec2(1, 1),
            sprite="player_box", category="Enemy", collider="solid", body="dynamic", gravity=True
        )`,
      },
      {
        label: 'Find Entities & Categories',
        desc: 'Look up a single entity by name or all entities in a category',
        tags: 'find find_all enemy player lookup search',
        code: `boss = shawnty.find("Boss")
        enemies = shawnty.find_all(category="Enemy")`,
      },
      {
        label: 'Call Another Script Component',
        desc: 'Access a sibling or another entity script by class name',
        tags: 'get_script get_scripts component health damage communicate',
        code: `health = other.get_script("Health")
        if health:
            health.hp -= 10`,
      },
      {
        label: 'Collectible Pickup (Destroy)',
        desc: 'Remove entity when a Player touches its trigger',
        tags: 'destroy pickup coin collectible trigger',
        code: `def OnTriggerEnter(self, entity, other, input):
        if other.get_category() == "Player":
            entity.destroy()`,
      },
      {
        label: 'Spawn Predicted Gravity Well / Repulsor',
        desc: 'Create a 0ms client-predicted radial physics zone from Python',
        tags: 'effector radial gravity black hole repulsor predicted bounce boost wind',
        code: `well = shawnty.create_entity(
            "GravityWell",
            position=entity.position + shawnty.Vec2(3.0, 0.0),
            size=shawnty.Vec2(4.0, 4.0),
            collider="trigger",
        )
        well.add_effector(mode="radial", strength=-35.0)  # negative=pull, positive=push
        shawnty.after(3.0, lambda: well.is_alive() and well.destroy())`,
      },
      {
        label: 'Toggle / Tune Physics Effector Live',
        desc: 'Enable, disable, re-aim, or scale a predicted Physics Effector at runtime',
        tags: 'effector trampoline bounce boost pad wind fan toggle strength direction',
        code: `eff = entity.get_effector()
        if eff:
            eff.enabled = not eff.enabled
            eff.strength = 24.0
            eff.direction = shawnty.Vec2(0.0, 1.0)`,
      },
      {
        label: 'Predicted Moving Platform / Elevator (Mover)',
        desc: 'Attach or tune a 0ms tick-deterministic Path Mover that carries players smoothly',
        tags: 'mover moving platform elevator orbit pingpong linear carry predicted',
        code: `mv = entity.get_mover()
        if not mv:
            mv = entity.add_mover(mode="pingpong", offset=shawnty.Vec2(4.0, 0.0), speed=1.2, carry_bodies=True)
        else:
            mv.enabled = not mv.enabled`,
      },
    ],
  },
  {
    id: 'world',
    label: 'Timers, Players & Scenes',
    snippets: [
      {
        label: 'Delayed Timer (after)',
        desc: 'Run a callback once after N seconds',
        tags: 'timer after delay cooldown schedule',
        code: `shawnty.after(1.5, lambda: print("1.5s elapsed!"))`,
      },
      {
        label: 'Repeating Timer (every / cancel)',
        desc: 'Run a function on an interval and cancel it later',
        tags: 'timer every repeat cancel interval spawner time',
        code: `self.timer = shawnty.every(2.0, self.on_tick)
        # Stop later with: shawnty.cancel(self.timer)`,
      },
      {
        label: 'Player Join / Leave',
        desc: 'React when any player connects or disconnects',
        tags: 'player joined left multiplayer get_players connect disconnect',
        code: `def OnPlayerJoined(self, entity, player):
        print(f"Player joined! Total: {len(shawnty.get_players())}")

    def OnPlayerLeft(self, entity, player):
        print("Player left")`,
      },
      {
        label: 'Change Scene',
        desc: 'Transition all connected players to another scene',
        tags: 'scene change_scene level portal transition',
        code: `shawnty.change_scene("scenes/level_2.scene")`,
      },
      {
        label: 'HUD Text (Score / Speed / HP)',
        desc: 'Show live on-screen HUD text for everyone or one player (1280x720 canvas)',
        tags: 'hud ui text score health speed banner set_hud clear_hud overlay',
        code: `# Global HUD for all players:
        shawnty.set_hud("score", f"Score: {self.score}", x=24, y=24, color=(1.0, 0.9, 0.3), scale=1.2)
        # Or per-player HUD:
        # shawnty.set_hud("hp", f"HP: {self.hp}", x=24, y=60, player=entity)
        # Hide later:
        # shawnty.clear_hud("score")`,
      },
    ],
  },
];
