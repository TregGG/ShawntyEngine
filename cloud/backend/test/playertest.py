import shawnty
from shawnty import Vec2


class Player:
    def OnStart(self, entity, input):
        self.pressed = 0
        self.released = 0
        self.held = 0
        self.said = False
        controller = entity.get_controller()
        if controller is None or controller.type != "platformer" or controller.speed != 6.0:
            print("FAIL controller")
        controller.speed = 8

    def OnUpdate(self, entity, dt, input):
        self.pressed += input.is_key_pressed(shawnty.KEY_E)
        self.released += input.is_key_released(shawnty.KEY_E)
        self.held += input.is_key_down(shawnty.KEY_E)
        if input.is_key_down(shawnty.KEY_Q) or entity.get_input().is_key_down(shawnty.KEY_W):
            print("FAIL keys that were not pressed")
        if input.is_mouse_pressed(shawnty.MOUSE_LEFT):
            aim = input.get_aim()
            if abs(aim.x - 3.5) > 0.01 or abs(aim.y + 1.25) > 0.01:
                print("FAIL aim", aim)
            elif self.pressed == 1:
                print("AIM ok")
            bullet = shawnty.create_entity("Bullet", entity.position + Vec2(0, 2), Vec2(0.3, 0.3), sprite="player_box",
                                           category="Projectile", collider="trigger", body="kinematic")
            bullet.get_rigidbody().velocity = Vec2(10, 0)
            shawnty.after(0.5, bullet.destroy)
        if self.pressed == 4 and not self.said:
            self.said = True
            # Each press and release is seen exactly once, however frames and ticks line up
            if self.released != 3 or self.held < 60:
                print("FAIL input", self.pressed, self.released, self.held)
            print("INPUT ok")
