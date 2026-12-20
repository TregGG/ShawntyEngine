"""Modular AbilitySlot script component.
Attach up to 4 copies of AbilitySlot onto any Character Prefab (slot 1..4) and
customize every stat visually in the ShawntyEngine Web Editor Inspector!"""
import math
import os
import sys
_SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)
import shawnty
from arena_types import hex_to_rgb, hex_to_rgba, get_multiplier, effectiveness_label
import session_store


class AbilitySlot:
    # @header("Slot & Identity")
    # @export_range(1, 4, 1) slot
    slot = 1
    ability_name = "Ember Shot"
    # @export_enum(Fire, Water, Grass, Electric, Normal) element
    element = "Fire"
    # @export_enum(projectile, beam, aoe_burst, shield, dash_strike, volley) kind
    kind = "projectile"

    # @header("Combat Stats")
    # @export_range(0, 80, 1) damage
    damage = 14.0
    # @export_range(0.1, 15.0, 0.05) cooldown
    cooldown = 0.4
    # @export_range(1, 35, 0.5) speed
    speed = 16.0
    # @export_range(0.1, 5.0, 0.1) lifetime
    lifetime = 1.4
    # @export_range(0.2, 6.0, 0.1) size
    size = 0.65
    # @export_range(0, 25, 0.5) knockback
    knockback = 4.5
    # @export_range(0, 60, 1) heal_on_cast
    heal_on_cast = 0.0
    # @export_range(1, 12, 1) projectile_count
    projectile_count = 1
    # @export_range(0, 180, 2) spread_deg
    spread_deg = 0.0

    # @header("Evolution & Mega Gain")
    # @export_range(0, 40, 1) xp_gain
    xp_gain = 12.0
    # @export_range(0, 40, 1) mega_gain
    mega_gain = 10.0

    # @header("Visuals & Beam Clash")
    # @export_prefab prefab
    prefab = "proj_fire"
    # @export_color color
    color = "#ff7830"
    # @export_enum(shot, beam, dash, hit, pickup, evolve, mega, win) sound
    sound = "shot"
    can_clash = False

    def OnStart(self, entity, input):
        # Template prefabs (category != Player) stay completely inert.
        pass


def execute_ability(caster, caster_fighter, cfg, aim_dir, is_bot=False):
    """Fire any AbilitySlot configuration dict from a player or AI bot entity."""
    kind = str(cfg.get("kind", "projectile"))
    element = str(cfg.get("element", "Normal"))
    dmg_base = float(cfg.get("damage", 12.0)) * caster_fighter.get_damage_mult()
    speed = float(cfg.get("speed", 16.0))
    lifetime = float(cfg.get("lifetime", 1.3))
    size = float(cfg.get("size", 0.65))
    knockback = float(cfg.get("knockback", 4.0))
    heal_amt = float(cfg.get("heal_on_cast", 0.0))
    count = max(1, int(cfg.get("projectile_count", 1)))
    spread_deg = float(cfg.get("spread_deg", 0.0))
    xp_gain = float(cfg.get("xp_gain", 10.0))
    mega_gain = float(cfg.get("mega_gain", 8.0))
    prefab_name = str(cfg.get("prefab", "proj_fire")) or "proj_fire"
    col_hex = str(cfg.get("color", "#ff7830"))
    col_rgb = hex_to_rgb(col_hex)
    col_rgba = hex_to_rgba(col_hex, 1.0)
    sound_name = str(cfg.get("sound", "shot"))
    can_clash = bool(cfg.get("can_clash", False))

    if aim_dir.length() < 0.01:
        aim_dir = shawnty.Vec2(1.0, 0.0)
    else:
        aim_dir = aim_dir.normalized()

    if heal_amt > 0.0:
        caster_fighter.heal(caster, heal_amt)

    if sound_name:
        shawnty.play_sound(sound_name, volume=0.72, entity=caster)

    if kind == "shield":
        caster_fighter.grant_shield(caster, lifetime, col_rgba)
        shawnty.emit_particles(
            caster.position, count=22, color=col_rgba, color_end=(1.0, 1.0, 1.0, 0.0),
            speed=3.5, spread=360.0, gravity=0.0, size=0.26, lifetime=0.45, shape="circle",
        )
        if not is_bot:
            shawnty.camera_shake(0.14, 0.12, player=caster)
        return

    if kind == "aoe_burst":
        radius = max(1.8, size * 1.45)
        shawnty.emit_particles(
            caster.position, count=34, color=col_rgba, color_end=(col_rgb[0], col_rgb[1], col_rgb[2], 0.0),
            speed=radius * 2.4, spread=360.0, gravity=0.0, size=0.34, lifetime=0.42, shape="spark",
        )
        if not is_bot:
            shawnty.camera_shake(0.32, 0.22, player=caster)
        hits = shawnty.overlap_box(caster.position, shawnty.Vec2(radius * 2.0, radius * 2.0))
        for target in hits:
            if not target.is_alive() or target.get_id() == caster.get_id():
                continue
            tf = target.get_script("Fighter")
            if not tf:
                continue
            delta = target.position - caster.position
            dist = delta.length()
            if dist > radius:
                continue
            push = delta.normalized() if dist > 0.01 else shawnty.Vec2(1.0, 0.0)
            mult = get_multiplier(element, tf.element)
            tf.take_damage(target, dmg_base * mult, caster, caster_fighter, push * knockback, effectiveness_label(mult))
            caster_fighter.add_xp(caster, xp_gain)
            caster_fighter.add_mega_charge(caster, mega_gain)
        return

    if kind == "dash_strike":
        rb = caster.get_rigidbody()
        if rb:
            rb.velocity = aim_dir * speed
        caster_fighter.grant_iframes(0.32)
        shawnty.emit_particles(
            caster.position, count=22, color=col_rgba, color_end=(1.0, 1.0, 1.0, 0.0),
            speed=4.2, spread=180.0, gravity=0.0, size=0.28, lifetime=0.35, shape="spark",
        )
        if not is_bot:
            shawnty.camera_shake(0.24, 0.16, player=caster)
        _spawn_projectile(caster, caster_fighter, prefab_name, aim_dir, speed * 0.85, lifetime, size, dmg_base, element, knockback, xp_gain, mega_gain, col_rgba, False, is_bot)
        return

    # projectile / beam / volley
    base_angle = math.atan2(aim_dir.y, aim_dir.x)
    if kind == "volley" and count > 1:
        total_rad = math.radians(max(10.0, spread_deg))
        for i in range(count):
            frac = (i / (count - 1)) - 0.5
            ang = base_angle + frac * total_rad
            d = shawnty.Vec2(math.cos(ang), math.sin(ang))
            _spawn_projectile(caster, caster_fighter, prefab_name, d, speed, lifetime, size, dmg_base, element, knockback, xp_gain * 0.5, mega_gain * 0.5, col_rgba, False, is_bot)
    else:
        _spawn_projectile(caster, caster_fighter, prefab_name, aim_dir, speed, lifetime, size, dmg_base, element, knockback, xp_gain, mega_gain, col_rgba, can_clash or kind == "beam", is_bot)
    if not is_bot:
        shawnty.camera_shake(0.22 if (can_clash or kind == "beam") else 0.08, 0.14 if kind == "beam" else 0.07, player=caster)


def _spawn_projectile(owner, owner_fighter, prefab_name, direction, speed, lifetime, size, damage, element, knockback, xp_gain, mega_gain, col_rgba, can_clash, is_bot):
    spawn_pos = owner.position + direction * 1.15
    try:
        proj = shawnty.spawn(prefab_name, spawn_pos)
    except Exception as exc:
        print(f"[PokeArena] Failed to spawn projectile '{prefab_name}': {exc}")
        return
    tr = proj.get_transform()
    if tr:
        tr.size = shawnty.Vec2(size * (1.45 if can_clash else 1.0), size * (0.85 if can_clash else 1.0))
        tr.rotation = math.atan2(direction.y, direction.x)
    rb = proj.get_rigidbody()
    if rb:
        rb.velocity = direction * speed
    pid = proj.get_id()
    meta = {
        "owner": owner,
        "owner_id": owner.get_id(),
        "owner_fighter": owner_fighter,
        "owner_is_bot": is_bot,
        "damage": damage,
        "element": element,
        "knockback": knockback,
        "xp_gain": xp_gain,
        "mega_gain": mega_gain,
        "color": col_rgba,
        "dir": direction,
        "can_clash": bool(can_clash),
        "clashed": False,
    }
    session_store.ACTIVE_PROJECTILES[pid] = meta

    def _expire(p=proj, eid=pid):
        session_store.ACTIVE_PROJECTILES.pop(eid, None)
        if p.is_alive():
            p.destroy()

    shawnty.after(lifetime, _expire)
