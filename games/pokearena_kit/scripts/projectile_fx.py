"""Projectile & Beam collision handler with type effectiveness and Beam Clashes."""
import os
import sys
_SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)
import shawnty
from arena_types import get_multiplier, effectiveness_label
import session_store


class ProjectileHit:
    def OnTriggerEnter(self, entity, other, input):
        pid = entity.get_id()
        meta = session_store.ACTIVE_PROJECTILES.get(pid)
        if not meta or meta.get("clashed"):
            return

        oid = other.get_id()
        if oid == meta.get("owner_id"):
            return

        other_cat = other.get_category()

        # Beam Clash check: two opposing can_clash beams collide!
        if other_cat == "Projectile" and meta.get("can_clash"):
            ometa = session_store.ACTIVE_PROJECTILES.get(oid)
            if ometa and ometa.get("can_clash") and not ometa.get("clashed") and ometa.get("owner_id") != meta.get("owner_id"):
                meta["clashed"] = True
                ometa["clashed"] = True
                _start_beam_clash(entity, meta, other, ometa)
                return
            return

        # Hit wall / solid obstacle
        if other_cat == "Environment" or other_cat == "Ground":
            col = other.get_collider()
            if col and not col.is_trigger:
                shawnty.emit_particles(entity.position, count=8, color=meta["color"], color_end=(1, 1, 1, 0), speed=3.0, spread=360.0, gravity=0.0, size=0.18, lifetime=0.25, shape="spark")
                session_store.ACTIVE_PROJECTILES.pop(pid, None)
                entity.destroy()
            return

        # Hit Fighter (Player or Enemy bot)
        tf = other.get_script("Fighter")
        if tf:
            owner = meta["owner"]
            of = meta["owner_fighter"]
            mult = get_multiplier(meta["element"], tf.element)
            note = effectiveness_label(mult)
            push = meta["dir"] * float(meta["knockback"])
            tf.take_damage(other, float(meta["damage"]) * mult, owner, of, push, note)
            if owner and owner.is_alive() and of:
                of.add_xp(owner, float(meta["xp_gain"]))
                of.add_mega_charge(owner, float(meta["mega_gain"]))
                if not meta.get("owner_is_bot"):
                    shawnty.camera_shake(0.18, 0.12, player=owner)
            shawnty.play_sound("hit", volume=0.65, entity=other)
            shawnty.emit_particles(entity.position, count=14, color=meta["color"], color_end=(1, 1, 1, 0), speed=4.2, spread=360.0, gravity=0.0, size=0.24, lifetime=0.35, shape="spark")
            session_store.ACTIVE_PROJECTILES.pop(pid, None)
            entity.destroy()


def _start_beam_clash(beam_a, meta_a, beam_b, meta_b):
    mid = shawnty.Vec2((beam_a.position.x + beam_b.position.x) * 0.5, (beam_a.position.y + beam_b.position.y) * 0.5)
    session_store.ACTIVE_PROJECTILES.pop(beam_a.get_id(), None)
    session_store.ACTIVE_PROJECTILES.pop(beam_b.get_id(), None)
    if beam_a.is_alive():
        beam_a.destroy()
    if beam_b.is_alive():
        beam_b.destroy()

    core = shawnty.spawn("clash_core", mid)
    cid = session_store.next_clash_id()
    owner_a, owner_b = meta_a["owner"], meta_b["owner"]
    fa, fb = meta_a["owner_fighter"], meta_b["owner_fighter"]
    cl = {
        "id": cid,
        "core": core,
        "pos": mid,
        "a": owner_a,
        "b": owner_b,
        "a_id": meta_a["owner_id"],
        "b_id": meta_b["owner_id"],
        "fa": fa,
        "fb": fb,
        "balance": 0.0,  # +1 -> A wins, -1 -> B wins
        "ends_at": shawnty.time() + 3.2,
    }
    session_store.ACTIVE_CLASHES[cid] = cl
    fa.active_clash_id = cid
    fb.active_clash_id = cid
    shawnty.play_sound("clash", volume=0.95, entity=core)
    shawnty.emit_particles(mid, count=36, color=(1.0, 0.95, 0.45, 1.0), color_end=(0.75, 0.35, 1.0, 0.0), speed=6.5, spread=360.0, gravity=0.0, size=0.32, lifetime=0.6, shape="spark")
    if not meta_a.get("owner_is_bot") and owner_a.is_alive():
        shawnty.camera_shake(0.35, 0.3, player=owner_a)
    if not meta_b.get("owner_is_bot") and owner_b.is_alive():
        shawnty.camera_shake(0.35, 0.3, player=owner_b)

    def _tick():
        cur = session_store.ACTIVE_CLASHES.get(cid)
        if cur is None:
            return
        # Bot gently pushes back so clashes feel exciting solo too
        if cur["fa"].is_bot:
            cur["balance"] = min(1.0, cur["balance"] + 0.06)
        if cur["fb"].is_bot:
            cur["balance"] = max(-1.0, cur["balance"] - 0.06)
        if abs(cur["balance"]) >= 1.0 or shawnty.time() >= cur["ends_at"]:
            _resolve_clash(cur)
        else:
            shawnty.after(0.18, _tick)

    shawnty.after(0.18, _tick)


def _resolve_clash(cl):
    cid = cl["id"]
    session_store.ACTIVE_CLASHES.pop(cid, None)
    core = cl["core"]
    pos = cl["pos"]
    if core and core.is_alive():
        core.destroy()
    fa, fb = cl["fa"], cl["fb"]
    a, b = cl["a"], cl["b"]
    if fa.active_clash_id == cid:
        fa.active_clash_id = None
    if fb.active_clash_id == cid:
        fb.active_clash_id = None

    if cl["balance"] >= 0.0:
        winner, wf, loser, lf = a, fa, b, fb
    else:
        winner, wf, loser, lf = b, fb, a, fa

    shawnty.play_sound("mega", volume=0.85, entity=loser if loser.is_alive() else None)
    shawnty.emit_particles(pos, count=52, color=(1.0, 0.92, 0.38, 1.0), color_end=(1.0, 0.25, 0.15, 0.0), speed=9.0, spread=360.0, gravity=0.0, size=0.42, lifetime=0.75, shape="spark")
    if loser.is_alive():
        push = (loser.position - pos)
        push = push.normalized() * 14.0 if push.length() > 0.01 else shawnty.Vec2(12.0, 0.0)
        lf.take_damage(loser, 38.0, winner, wf, push, "LOST BEAM CLASH!")
    if winner.is_alive():
        wf.add_xp(winner, 28.0)
        wf.add_mega_charge(winner, 24.0)
        if not wf.is_bot:
            wf._flash_status(winner, "BEAM CLASH WON!")
            shawnty.camera_shake(0.45, 0.3, player=winner)
