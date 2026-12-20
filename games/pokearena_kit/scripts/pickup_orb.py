"""Respawning arena pickup orbs: Heal Berry, Evolution XP Crystal, or Mega Shard."""
import shawnty


class PickupOrb:
    # @header("Pickup Settings")
    # @export_enum(heal, xp, mega) orb_type
    orb_type = "heal"
    # @export_range(5, 100, 5) amount
    amount = 35.0
    # @export_range(2.0, 20.0, 0.5) respawn_time
    respawn_time = 8.0

    def OnStart(self, entity, input):
        self.home = entity.position
        self.taken = False

    def OnTriggerEnter(self, entity, other, input):
        if self.taken:
            return
        fighter = other.get_script("Fighter")
        if not fighter:
            return
        self.taken = True
        if self.orb_type == "heal":
            fighter.heal(other, self.amount)
            col = (0.35, 1.0, 0.55, 1.0)
            msg = f"+{int(self.amount)} HP"
        elif self.orb_type == "xp":
            fighter.add_xp(other, self.amount)
            col = (0.72, 0.45, 1.0, 1.0)
            msg = f"+{int(self.amount)} EVO XP"
        else:
            fighter.add_mega_charge(other, self.amount)
            col = (1.0, 0.85, 0.25, 1.0)
            msg = f"+{int(self.amount)} MEGA"

        shawnty.play_sound("pickup", volume=0.78, entity=entity)
        shawnty.emit_particles(entity.position, count=18, color=col, color_end=(1, 1, 1, 0), speed=3.8, spread=360.0, gravity=0.0, size=0.25, lifetime=0.45, shape="spark")
        if not fighter.is_bot:
            fighter._flash_status(other, msg, 1.4)
        entity.position = shawnty.Vec2(self.home.x, 9999.0)
        shawnty.after(self.respawn_time, lambda: self._respawn(entity))

    def _respawn(self, entity):
        if entity.is_alive():
            entity.position = self.home
            self.taken = False
