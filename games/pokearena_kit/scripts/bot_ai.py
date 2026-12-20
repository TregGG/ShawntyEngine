"""Autonomous CPU rival AI so solo players can immediately duel, test Evolution,
Mega Evolution, and trigger Beam Clashes!"""
import math
import shawnty


class BotFighter:
    # @header("AI Tuning")
    # @export_range(2, 12, 0.5) preferred_range
    preferred_range = 5.5
    # @export_range(0.3, 3.0, 0.1) decision_interval
    decision_interval = 0.45

    def OnStart(self, entity, input):
        self.timer = 0.2
        self.strafe_dir = 1.0
        self.strafe_swap = 0.0

    def OnUpdate(self, entity, dt, input):
        players = shawnty.get_players()
        if not players:
            return
        target = players[0]
        if not target.is_alive():
            return
        f = entity.get_script("Fighter")
        if not f:
            return

        # Automatically Evolve & Mega Evolve when ready!
        if not f.evolved and f.xp >= f.evo_xp_needed:
            f.try_evolve(entity)
        if not f.mega_active and f.mega_charge >= f.mega_charge_needed:
            f.try_mega_evolve(entity)

        delta = target.position - entity.position
        dist = delta.length()
        to_player = delta.normalized() if dist > 0.05 else shawnty.Vec2(-1.0, 0.0)

        # Strafe & spacing movement
        self.strafe_swap += dt
        if self.strafe_swap > 2.4:
            self.strafe_swap = 0.0
            self.strafe_dir = -self.strafe_dir
        perp = shawnty.Vec2(-to_player.y * self.strafe_dir, to_player.x * self.strafe_dir)
        move_vec = perp * 0.75
        if dist > self.preferred_range + 1.5:
            move_vec = move_vec + to_player * 0.85
        elif dist < self.preferred_range - 1.5:
            move_vec = move_vec - to_player * 0.85

        rb = entity.get_rigidbody()
        if rb and move_vec.length() > 0.01:
            rb.velocity = move_vec.normalized() * (f.get_target_speed() * 0.72)

        # Periodically fire Abilities 1-4
        self.timer -= dt
        if self.timer <= 0.0:
            self.timer = float(self.decision_interval)
            if f.active_clash_id is None:
                if f.cooldowns.get(4, 99.0) <= 0.0 and dist < 8.5:
                    f.cast_slot(entity, 4, to_player)
                elif f.cooldowns.get(2, 99.0) <= 0.0 and dist < 10.5:
                    f.cast_slot(entity, 2, to_player)
                elif f.cooldowns.get(3, 99.0) <= 0.0 and dist < 4.5:
                    f.cast_slot(entity, 3, to_player)
                else:
                    f.cast_slot(entity, 1, to_player)
