"""Attached to every player. Click to shoot; move with A, D and Space."""
import shawnty
from shawnty import Vec2


class Player:
    bullet_speed = 15.0

    def OnUpdate(self, entity, dt, input):
        if input.is_mouse_pressed(shawnty.MOUSE_LEFT):
            direction = (input.get_aim() - entity.position).normalized()
            bullet = shawnty.create_entity(
                "Bullet", entity.position + direction * 1.2, Vec2(0.3, 0.3),
                sprite="player_box", category="Projectile", collider="trigger", body="kinematic")
            bullet.get_rigidbody().velocity = direction * self.bullet_speed
            shawnty.after(2, bullet.destroy)
