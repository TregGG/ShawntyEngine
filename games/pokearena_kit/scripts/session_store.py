"""Cross-scene session state for PokeArena Kit.
Because ShawntyEngine keeps the Python interpreter alive across shawnty.change_scene(),
module globals here persist cleanly between the Lobby and Arena scenes!"""
import shawnty

# Default roster order (add new char_*.prefab names here to include in Q-cycling)
ROSTER = ["char_ember", "char_tide", "char_bloom", "char_spark"]

# Available arenas (scene filenames under scenes/)
ARENAS = {
    "meadow": "Emerald Meadow",
    "volcano": "Cinnabar Volcano",
    "seafoam": "Seafoam Ice",
}

# Persistent selections keyed by player name (survives scene changes)
PLAYER_CHAR = {}      # player_name -> prefab name e.g. "char_ember"
PLAYER_ROOM = {}      # player_name -> room id e.g. "Room 1"
ROOM_HOST_ARENA = {
    "Room 1": "meadow",
    "Room 2": "volcano",
    "Room 3": "seafoam",
}

# Active match settings
ACTIVE_ROOM = "Room 1"
SELECTED_ARENA = "meadow"
BOT_ENABLED = True
IN_LOBBY = True
MATCH_KOS_TO_WIN = 3
MATCH_SCORES = {}     # fighter_key -> ko count

# Transient runtime registries (cleared on scene entry)
ACTIVE_PROJECTILES = {}   # projectile_entity_id -> metadata dict
ACTIVE_CLASHES = {}       # clash_id -> clash state dict
_NEXT_CLASH_ID = 1


def reset_match_runtime():
    ACTIVE_PROJECTILES.clear()
    ACTIVE_CLASHES.clear()


def next_clash_id():
    global _NEXT_CLASH_ID
    cid = _NEXT_CLASH_ID
    _NEXT_CLASH_ID += 1
    return cid


def get_player_key(entity):
    name = entity.get_name()
    return name if name else f"p_{entity.get_id()}"


def get_player_char(entity):
    key = get_player_key(entity)
    return PLAYER_CHAR.get(key, "char_ember")


def set_player_char(entity, char_prefab):
    PLAYER_CHAR[get_player_key(entity)] = char_prefab


def get_player_room(entity):
    key = get_player_key(entity)
    return PLAYER_ROOM.get(key, "Room 1")


def set_player_room(entity, room_id):
    PLAYER_ROOM[get_player_key(entity)] = room_id


def count_room_players(room_id):
    count = 0
    for pl in shawnty.get_players():
        if get_player_room(pl) == room_id:
            count += 1
    return count


def copy_script_fields(src_obj):
    """Snapshot all public non-callable data fields from an Inspector-edited script instance."""
    data = {}
    for attr in dir(src_obj):
        if attr.startswith("_"):
            continue
        try:
            val = getattr(src_obj, attr)
        except Exception:
            continue
        if callable(val):
            continue
        if isinstance(val, (int, float, bool, str)):
            data[attr] = val
    return data


def read_character_prefab(char_prefab):
    """Instantiate a char_*.prefab offscreen briefly to read its Inspector-edited
    Fighter stats and 4 AbilitySlot configs. Works both locally and in Cloud Studio sandbox!"""
    tpl = None
    try:
        tpl = shawnty.spawn(char_prefab, shawnty.Vec2(0.0, 9999.0))
        fighter_data = {}
        abilities = []
        for sc in tpl.get_scripts():
            cname = type(sc).__name__
            if cname == "Fighter":
                fighter_data = copy_script_fields(sc)
            elif cname == "AbilitySlot":
                abilities.append(copy_script_fields(sc))
        abilities.sort(key=lambda a: int(a.get("slot", 99)))
        return fighter_data, abilities
    except Exception as exc:
        print(f"[PokeArena] Failed to load character prefab '{char_prefab}': {exc}")
        return None, []
    finally:
        if tpl is not None and tpl.is_alive():
            tpl.destroy()
