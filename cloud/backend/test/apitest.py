"""Run by the backend tests on a real game server. Prints "<NAME> ok" or FAIL lines."""
import math
import shawnty
from shawnty import Vec2


def check(condition, what):
    if not condition:
        print("FAIL", what)


def raises(error, call, what):
    try:
        call()
    except error:
        return
    except Exception as e:
        print("FAIL", what, "raised", type(e).__name__, e)
        return
    print("FAIL", what, "did not raise")


class Crate:
    hp = 1
    started = False

    def OnStart(self, entity, input):
        self.started = True
        self.hits = []

    def OnCollisionEnter(self, entity, other, input):
        self.hits.append(other.get_name())

    def OnTriggerEnter(self, entity, other, input):
        if other.get_name() == "Zone":
            print("TRIGGER ok")

    def OnDestroy(self, entity):
        print("DESTROYED ok")


class Orphan:
    """Creates more of the same kind of thing while the engine is going through its scripts."""

    def OnStart(self, entity, input):
        if self.depth > 0:
            shawnty.create_entity("Chain", entity.position, script="apitest", script_class="Orphan", properties={"depth": self.depth - 1})

    def OnUpdate(self, entity, dt, input):
        entity.destroy()
        entity.destroy()


class Loop:
    def OnStart(self, entity, input):
        self.done = False

    def OnUpdate(self, entity, dt, input):
        if not self.done:
            self.done = True
            while True:
                pass
        print("LOOP ok")
        entity.destroy()


class Tester:
    def OnStart(self, entity, input):
        self.entity = entity
        self.ticks = 0
        self.ran = False

    def OnPlayerJoined(self, entity, player):
        check(player.get_category() == "Player", "joined category")
        check(player in shawnty.get_players(), "joined player listed")
        print("JOINED ok")
        self.begin()

    def OnPlayerLeft(self, entity, player):
        check(player.is_alive(), "leaving player is still alive")
        print("LEFT ok")

    def OnUpdate(self, entity, dt, input):
        check(not input.is_key_down(shawnty.KEY_E), "only players have input")

    def begin(self):
        if self.ran:
            return
        self.ran = True

        floor = shawnty.find("Floor")
        check(floor is not None and shawnty.find("Nope") is None, "find")
        check(floor == shawnty.find("Floor") and floor != self.entity and len({floor, shawnty.find("Floor")}) == 1, "equality")
        check(len(shawnty.find_all(category="Player")) >= 1, "find_all category")

        hit = shawnty.raycast(Vec2(-8, 5), Vec2(0, -2), 50, ignore=self.entity)
        check(hit is not None and hit.entity == floor and abs(hit.point.y + 2.5) < 0.01 and hit.normal.y > 0.9 and abs(hit.distance - 7.5) < 0.01, "raycast")
        check(shawnty.raycast(Vec2(-8, 5), Vec2(0, 1), 5) is None, "raycast miss")
        check(shawnty.raycast(Vec2(-8, 5), Vec2(0, -1), 50, ignore=floor) is None, "raycast ignore")
        hit = shawnty.box_cast(Vec2(-8, 5), Vec2(-8, -10), Vec2(1, 1))
        check(hit is not None and hit.entity == floor, "box_cast")
        hit = shawnty.circle_cast(Vec2(-8, 5), Vec2(-8, -10), 0.5)
        check(hit is not None and hit.entity == floor, "circle_cast")
        check(floor in shawnty.overlap_box(Vec2(-8, -3), Vec2(1, 1)), "overlap_box")

        crate = shawnty.spawn("crate", Vec2(-8, 2))
        check(crate.get_name() == "Crate" and crate.get_category() == "Enemy" and abs(crate.position.y - 2) < 0.01, "spawn")
        self.crate = crate
        made = shawnty.create_entity("Zone", Vec2(-8, -1.5), Vec2(2, 1), sprite="player_box", collider="trigger", layer="Background")
        check(made.get_sprite().object_id == "player_box" and made.get_collider().is_trigger and made.get_rigidbody() is None, "create_entity")
        made.get_sprite().object_id = "ground_2"
        made.get_sprite().frame = 0
        check(made.get_sprite().layer == "Background", "sprite layer")
        check(shawnty.find("Zone") == made, "find created")

        raises(ValueError, lambda: shawnty.spawn("nope"), "unknown prefab")
        raises(ValueError, lambda: shawnty.spawn("../prefabs/crate"), "prefab path")
        raises(ValueError, lambda: shawnty.create_entity("X", sprite="nope"), "unknown sprite")
        raises(ValueError, lambda: shawnty.create_entity("X", collider="round"), "bad collider")
        raises(ValueError, lambda: shawnty.create_entity("X", script="../../x", script_class="X"), "script path")
        raises(ValueError, lambda: shawnty.create_entity("X", Vec2(math.nan, 0)), "NaN position")
        raises(ValueError, lambda: setattr(made, "position", Vec2(0, math.inf)), "infinite position")
        raises(ValueError, lambda: shawnty.change_scene("scenes/nope.scene"), "unknown scene")
        raises(ValueError, lambda: shawnty.raycast(Vec2(0, 0), Vec2(0, 0), 1), "zero direction")
        raises(ValueError, lambda: shawnty.after(-1, lambda: None), "negative delay")
        raises(RuntimeError, lambda: shawnty.get_players()[0].destroy(), "destroying a player")
        raises(AttributeError, lambda: shawnty.create_entity("X", unknown=1) if False else made.nope, "unknown attribute")
        shawnty.set_hud("score", "Score: 100", 24, 24, color=(1.0, 0.9, 0.2), scale=1.2)
        shawnty.set_hud("hp", "HP: 100", 24, 60, player=shawnty.get_players()[0])
        shawnty.clear_hud("score")
        raises(ValueError, lambda: shawnty.set_hud("", "bad"), "empty hud id")
        raises(ValueError, lambda: shawnty.set_hud("x", "bad", math.nan, 0), "NaN hud coord")
        print("BASICS ok")

        self.log = []
        shawnty.after(0.5, lambda: self.log.append("a"))
        shawnty.after(0.2, lambda: self.log.append("b"))
        repeating = shawnty.every(0.1, lambda: self.log.append("r"))
        cancelled = shawnty.after(0.3, lambda: self.log.append("never"))
        shawnty.cancel(cancelled)
        shawnty.after(0.6, lambda: shawnty.cancel(repeating))
        shawnty.after(1.0, self.check_timers)
        shawnty.after(2.5, self.check_crate)

        # Timers of a destroyed entity don't run
        shawnty.create_entity("Chain", Vec2(0, 30), script="apitest", script_class="Orphan", properties={"depth": 5})
        shawnty.after(0.5, lambda: check(shawnty.find("Chain") is None, "chain destroyed itself"))
        shawnty.after(3.0, lambda: shawnty.create_entity("Looper", script="apitest", script_class="Loop"))

    def check_timers(self):
        check(self.log.count("a") == 1 and self.log.count("b") == 1 and "never" not in self.log, f"timers {self.log}")
        check(4 <= self.log.count("r") <= 7, f"repeating timer {self.log}")
        check(self.log.index("b") < self.log.index("a"), "timer order")
        check(shawnty.time() > 0.9, "time")
        print("TIMERS ok")

    def check_crate(self):
        script = self.crate.get_script()
        check(script is not None and script.started and script.hp == 7, "spawned script and its properties")
        check("Floor" in script.hits, f"collision with the floor: {script.hits}")
        print("COLLISION ok")
        self.crate.destroy()
        check(self.crate.is_alive(), "destroyed at the end of the frame")
        shawnty.after(0.2, lambda: check(not self.crate.is_alive() and self.crate.get_script() is None, "crate destroyed"))
