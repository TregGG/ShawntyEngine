"""Attached to every player. Click to shoot; move with A, D and Space."""
import shawnty


class Player:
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
