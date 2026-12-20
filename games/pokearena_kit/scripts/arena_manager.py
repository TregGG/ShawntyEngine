"""Arena match manager: spawns CPU rival bot, tracks KO victory, returns to Lobby."""
import os
import sys
_SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)
import shawnty
import session_store


class ArenaManager:
    # @header("Match Rules")
    arena_label = "Emerald Meadow"
    # @export_range(1, 10, 1) kos_to_win
    kos_to_win = 3
    # @export_range(2.0, 12.0, 0.5) lobby_return_delay
    lobby_return_delay = 5.0
    spawn_bot_pos_x = 6.0
    spawn_bot_pos_y = 0.0

    def OnStart(self, entity, input):
        session_store.IN_LOBBY = False
        session_store.reset_match_runtime()
        self.match_over = False
        self.bot_spawned = False
        self.hud_accum = 0.0
        self.kos_goal = int(session_store.MATCH_KOS_TO_WIN or self.kos_to_win)
        shawnty.after(0.6, lambda: self._maybe_spawn_bot(entity))

    def _maybe_spawn_bot(self, entity):
        if not entity.is_alive() or self.bot_spawned:
            return
        if not session_store.BOT_ENABLED and len(shawnty.get_players()) >= 2:
            return
        if not session_store.BOT_ENABLED:
            return
        self.bot_spawned = True
        try:
            bot = shawnty.spawn("bot_rival", shawnty.Vec2(self.spawn_bot_pos_x, self.spawn_bot_pos_y))
            players = shawnty.get_players()
            taken = session_store.get_player_char(players[0]) if players else ""
            choices = [c for c in session_store.ROSTER if c != taken]
            pick = choices[0] if choices else "char_tide"
            bf = bot.get_script("Fighter")
            if bf:
                bf.is_bot = True
                bf.load_character(bot, pick, silent=True)
                bf.spawn_home = shawnty.Vec2(self.spawn_bot_pos_x, self.spawn_bot_pos_y)
        except Exception as exc:
            print(f"[PokeArena] Could not spawn bot rival: {exc}")

    def on_ko(self, winner, winner_fighter):
        if self.match_over:
            return
        if winner_fighter.kos >= self.kos_goal:
            self.match_over = True
            name = winner_fighter.get_display_name()
            shawnty.play_sound("win", volume=1.0)
            for pl in shawnty.get_players():
                shawnty.set_hud(
                    "room_banner",
                    f"MATCH OVER! {name} WINS ({winner_fighter.kos} KOs)! Returning to Lobby...",
                    x=260, y=140, color=(1.0, 0.92, 0.32), player=pl,
                )
            shawnty.after(self.lobby_return_delay, lambda: shawnty.change_scene("scenes/main.scene"))

    def OnUpdate(self, entity, dt, input):
        if self.match_over:
            return
        self.hud_accum += dt
        if self.hud_accum < 0.3:
            return
        self.hud_accum = 0.0
        for pl in shawnty.get_players():
            shawnty.set_hud(
                "room_banner",
                f"{self.arena_label}  |  First to {self.kos_goal} KOs  |  {session_store.ACTIVE_ROOM}",
                x=24, y=108, color=(0.72, 0.92, 0.78), player=pl,
            )
