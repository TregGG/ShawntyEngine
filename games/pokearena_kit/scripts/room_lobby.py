"""Lobby Room & Character Select system.
Every pedestal & pad is editable directly in the ShawntyEngine Web Editor Inspector!"""
import os
import sys
_SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)
import shawnty
import session_store


class LobbyManager:
    def OnStart(self, entity, input):
        session_store.IN_LOBBY = True
        session_store.reset_match_runtime()
        self.hud_accum = 0.0

    def OnUpdate(self, entity, dt, input):
        self.hud_accum += dt
        if self.hud_accum < 0.25:
            return
        self.hud_accum = 0.0
        arena_label = session_store.ARENAS.get(session_store.SELECTED_ARENA, session_store.SELECTED_ARENA)
        bot_txt = "ON" if session_store.BOT_ENABLED else "OFF"
        for pl in shawnty.get_players():
            rm = session_store.get_player_room(pl)
            cnt = session_store.count_room_players(rm)
            shawnty.set_hud(
                "room_banner",
                f"LOBBY  |  {rm} ({cnt} player(s))  |  Arena: {arena_label}  |  CPU Bot: {bot_txt}",
                x=24, y=108, color=(0.68, 0.86, 1.0), player=pl,
            )


class CharacterPedestal:
    # @header("Character Pedestal")
    # @export_prefab char_prefab
    char_prefab = "char_ember"
    display_label = "Emberfox (Fire)"

    def OnStart(self, entity, input):
        self.cooldown = {}

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        now = shawnty.time()
        pid = other.get_id()
        if now - self.cooldown.get(pid, -10.0) < 0.6:
            return
        self.cooldown[pid] = now
        fighter = other.get_script("Fighter")
        if fighter:
            fighter.load_character(other, self.char_prefab)


class RoomPad:
    # @header("Room Selector")
    # @export_enum(Room 1, Room 2, Room 3) room_id
    room_id = "Room 1"

    def OnStart(self, entity, input):
        self.cooldown = {}

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        now = shawnty.time()
        pid = other.get_id()
        if now - self.cooldown.get(pid, -10.0) < 0.8:
            return
        self.cooldown[pid] = now
        session_store.set_player_room(other, self.room_id)
        session_store.ACTIVE_ROOM = self.room_id
        session_store.SELECTED_ARENA = session_store.ROOM_HOST_ARENA.get(self.room_id, "meadow")
        shawnty.play_sound("pickup", volume=0.65, player=other)
        f = other.get_script("Fighter")
        if f:
            f._flash_status(other, f"Joined {self.room_id} (Arena: {session_store.ARENAS.get(session_store.SELECTED_ARENA)})")


class ArenaPad:
    # @header("Arena Selector")
    # @export_enum(meadow, volcano, seafoam) arena_id
    arena_id = "meadow"

    def OnStart(self, entity, input):
        self.cooldown = {}

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        now = shawnty.time()
        pid = other.get_id()
        if now - self.cooldown.get(pid, -10.0) < 0.8:
            return
        self.cooldown[pid] = now
        rm = session_store.get_player_room(other)
        session_store.SELECTED_ARENA = self.arena_id
        session_store.ROOM_HOST_ARENA[rm] = self.arena_id
        shawnty.play_sound("pickup", volume=0.65, player=other)
        f = other.get_script("Fighter")
        if f:
            f._flash_status(other, f"Arena set to {session_store.ARENAS.get(self.arena_id, self.arena_id)}!")


class BotTogglePad:
    def OnStart(self, entity, input):
        self.cooldown = {}

    def OnTriggerEnter(self, entity, other, input):
        if other.get_category() != "Player":
            return
        now = shawnty.time()
        pid = other.get_id()
        if now - self.cooldown.get(pid, -10.0) < 1.0:
            return
        self.cooldown[pid] = now
        session_store.BOT_ENABLED = not session_store.BOT_ENABLED
        shawnty.play_sound("dash", volume=0.6, player=other)
        f = other.get_script("Fighter")
        if f:
            f._flash_status(other, f"CPU Rival Bot: {'ON' if session_store.BOT_ENABLED else 'OFF'}")


class PlayPad:
    # @header("Match Launch")
    # @export_range(1, 10, 1) kos_to_win
    kos_to_win = 3

    def OnStart(self, entity, input):
        self.launching = False

    def OnTriggerEnter(self, entity, other, input):
        if self.launching or other.get_category() != "Player":
            return
        self.launching = True
        session_store.MATCH_KOS_TO_WIN = int(self.kos_to_win)
        session_store.MATCH_SCORES.clear()
        arena = session_store.SELECTED_ARENA
        shawnty.play_sound("win", volume=0.85)
        for pl in shawnty.get_players():
            shawnty.set_hud("room_banner", f"Launching {session_store.ARENAS.get(arena, arena)}...", x=380, y=140, color=(0.45, 1.0, 0.72), player=pl)
        shawnty.after(0.8, lambda a=arena: shawnty.change_scene(f"scenes/{a}.scene"))
