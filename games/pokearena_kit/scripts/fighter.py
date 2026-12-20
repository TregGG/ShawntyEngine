"""Core Fighter component: HP, 4 abilities, dodge dash, permanent Evolution,
limited-time Mega Evolution, Beam Clash mashing, and per-player HUD."""
import math
import os
import sys
_SCRIPTS_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPTS_DIR not in sys.path:
    sys.path.insert(0, _SCRIPTS_DIR)
import shawnty
from arena_types import ELEMENT_COLORS, make_bar, hex_to_rgb, hex_to_rgba
import session_store
from ability_slot import execute_ability


class Fighter:
    # @header("Identity")
    fighter_name = "Emberfox"
    # @export_enum(Fire, Water, Grass, Electric, Normal) element
    element = "Fire"
    # @export_sprite base_sprite
    base_sprite = "char_ember"
    # @export_range(60, 300, 5) max_hp
    max_hp = 130.0
    # @export_range(3, 14, 0.5) move_speed
    move_speed = 7.6
    # @export_range(8, 28, 1) dash_speed
    dash_speed = 18.0
    # @export_range(0.5, 6.0, 0.1) dash_cooldown
    dash_cooldown = 1.4

    # @header("Evolution (Permanent)")
    evo_enabled = True
    evo_name = "Blazehound"
    # @export_sprite evo_sprite
    evo_sprite = "char_ember"
    # @export_range(20, 300, 5) evo_xp_needed
    evo_xp_needed = 80.0
    # @export_range(10, 150, 5) evo_hp_bonus
    evo_hp_bonus = 45.0
    # @export_range(1.0, 2.5, 0.05) evo_dmg_mult
    evo_dmg_mult = 1.25
    # @export_range(1.0, 1.8, 0.05) evo_speed_mult
    evo_speed_mult = 1.12
    # @export_range(1.0, 1.8, 0.05) evo_size_scale
    evo_size_scale = 1.22

    # @header("Mega Evolution (Limited Time)")
    mega_enabled = True
    mega_name = "MEGA INFERNO"
    # @export_sprite mega_sprite
    mega_sprite = "char_ember"
    # @export_range(20, 300, 5) mega_charge_needed
    mega_charge_needed = 100.0
    # @export_range(3.0, 30.0, 0.5) mega_duration
    mega_duration = 12.0
    # @export_range(1.1, 3.0, 0.05) mega_dmg_mult
    mega_dmg_mult = 1.55
    # @export_range(1.0, 2.0, 0.05) mega_speed_mult
    mega_speed_mult = 1.26
    # @export_range(1.1, 2.0, 0.05) mega_size_scale
    mega_size_scale = 1.38
    # @export_color mega_color
    mega_color = "#ff8a2a"

    def OnStart(self, entity, input):
        # Ignore template prefabs spawned offscreen by read_character_prefab()
        cat = entity.get_category()
        if cat not in ("Player", "Enemy"):
            return
        self.is_bot = (cat == "Enemy")
        self.hp = float(self.max_hp)
        self.cur_max_hp = float(self.max_hp)
        self.base_size = 1.1
        self.abilities = []
        self.cooldowns = {1: 0.0, 2: 0.0, 3: 0.0, 4: 0.0}
        self.xp = 0.0
        self.evolved = False
        self.mega_charge = 0.0
        self.mega_active = False
        self.mega_timer = 0.0
        self.dash_timer = 0.0
        self.iframe_until = 0.0
        self.shield_until = 0.0
        self.active_clash_id = None
        self.status_msg = ""
        self.status_until = 0.0
        self.hud_accum = 0.0
        self.char_prefab = session_store.get_player_char(entity) if not self.is_bot else self.base_sprite
        self.last_aim = shawnty.Vec2(1.0, 0.0)
        self.spawn_home = entity.position
        self.kos = 0

        if not self.is_bot:
            self.load_character(entity, self.char_prefab, silent=True)
            self._push_hud(entity)

    def load_character(self, entity, char_prefab, silent=False):
        data, abilities = session_store.read_character_prefab(char_prefab)
        if not data:
            return False
        self.char_prefab = char_prefab
        for k, v in data.items():
            setattr(self, k, v)
        self.abilities = abilities
        self.evolved = False
        self.mega_active = False
        self.mega_timer = 0.0
        self.xp = 0.0
        self.mega_charge = 0.0
        self.cur_max_hp = float(self.max_hp)
        self.hp = self.cur_max_hp
        self.cooldowns = {1: 0.0, 2: 0.0, 3: 0.0, 4: 0.0}
        self.apply_visual_form(entity, "base")
        if not self.is_bot:
            session_store.set_player_char(entity, char_prefab)
            if not silent:
                shawnty.play_sound("pickup", volume=0.7, player=entity)
                self._flash_status(entity, f"Selected {self.fighter_name} ({self.element})!")
                shawnty.emit_particles(
                    entity.position, count=18,
                    color=(*ELEMENT_COLORS.get(self.element, (1, 1, 1)), 1.0),
                    color_end=(1, 1, 1, 0), speed=3.5, spread=360.0, gravity=0.0, shape="spark",
                )
        return True

    def get_damage_mult(self):
        mult = 1.0
        if self.evolved:
            mult *= float(self.evo_dmg_mult)
        if self.mega_active:
            mult *= float(self.mega_dmg_mult)
        return mult

    def get_target_speed(self):
        spd = float(self.move_speed)
        if self.evolved:
            spd *= float(self.evo_speed_mult)
        if self.mega_active:
            spd *= float(self.mega_speed_mult)
        return spd

    def get_display_name(self):
        if self.mega_active:
            return self.mega_name
        if self.evolved:
            return self.evo_name
        return self.fighter_name

    def apply_visual_form(self, entity, form):
        sp = entity.get_sprite()
        anim = entity.get_animator()
        tr = entity.get_transform()
        ctrl = entity.get_controller()
        if form == "mega":
            target_sprite = self.mega_sprite or self.base_sprite
            scale = float(self.mega_size_scale)
            clip = "mega"
        elif form == "evolved":
            target_sprite = self.evo_sprite or self.base_sprite
            scale = float(self.evo_size_scale)
            clip = "evolved"
        else:
            target_sprite = self.base_sprite
            scale = 1.0
            clip = "base"

        if sp and target_sprite:
            try:
                sp.object_id = target_sprite
            except Exception:
                pass
        if anim:
            if anim.has_animation(clip):
                anim.play(clip, True)
            elif anim.has_animation("idle"):
                anim.play("idle", True)
        if tr:
            s = self.base_size * scale
            tr.size = shawnty.Vec2(s, s)
        if ctrl:
            ctrl.speed = self.get_target_speed()

        # Aura light during Mega Evolution (removed on revert)
        if form == "mega":
            rgb = hex_to_rgb(self.mega_color)
            entity.add_light(color=rgb, intensity=2.1, radius=5.8, falloff=1.35, flicker=0.1, glow=0.4)
        else:
            entity.remove_light()

    def try_evolve(self, entity):
        if self.evolved or not self.evo_enabled:
            return False
        if self.xp < float(self.evo_xp_needed):
            if not self.is_bot:
                self._flash_status(entity, f"Need {int(self.evo_xp_needed - self.xp)} more XP to Evolve!")
            return False
        self.evolved = True
        self.cur_max_hp += float(self.evo_hp_bonus)
        self.hp = min(self.cur_max_hp, self.hp + float(self.evo_hp_bonus))
        self.apply_visual_form(entity, "mega" if self.mega_active else "evolved")
        shawnty.play_sound("evolve", volume=0.9, entity=entity)
        shawnty.emit_particles(
            entity.position, count=42, color=(1.0, 0.92, 0.35, 1.0), color_end=(0.45, 0.9, 1.0, 0.0),
            speed=6.5, spread=360.0, gravity=0.0, size=0.32, lifetime=0.75, shape="spark",
        )
        if not self.is_bot:
            shawnty.camera_shake(0.35, 0.28, player=entity)
            self._flash_status(entity, f"EVOLVED INTO {self.evo_name.upper()}!")
        return True

    def try_mega_evolve(self, entity):
        if self.mega_active or not self.mega_enabled:
            return False
        if self.mega_charge < float(self.mega_charge_needed):
            if not self.is_bot:
                self._flash_status(entity, f"Mega Gauge {int(self.mega_charge)}/{int(self.mega_charge_needed)}")
            return False
        self.mega_active = True
        self.mega_charge = 0.0
        self.mega_timer = float(self.mega_duration)
        self.apply_visual_form(entity, "mega")
        shawnty.play_sound("mega", volume=0.95, entity=entity)
        rgba = hex_to_rgba(self.mega_color, 1.0)
        shawnty.emit_particles(
            entity.position, count=56, color=rgba, color_end=(1.0, 1.0, 1.0, 0.0),
            speed=8.0, spread=360.0, gravity=0.0, size=0.4, lifetime=0.85, shape="spark",
        )
        if not self.is_bot:
            shawnty.camera_shake(0.55, 0.4, player=entity)
            self._flash_status(entity, f"{self.mega_name}! ({int(self.mega_duration)}s)")
        return True

    def revert_mega(self, entity):
        if not self.mega_active:
            return
        self.mega_active = False
        self.mega_timer = 0.0
        self.apply_visual_form(entity, "evolved" if self.evolved else "base")
        shawnty.emit_particles(
            entity.position, count=20, color=(0.85, 0.85, 1.0, 0.9), color_end=(0.5, 0.5, 0.8, 0.0),
            speed=3.0, spread=360.0, gravity=0.0, size=0.22, lifetime=0.4, shape="circle",
        )
        if not self.is_bot:
            self._flash_status(entity, "Mega Evolution faded.")

    def add_xp(self, entity, amount):
        if self.evolved or not self.evo_enabled:
            return
        prev = self.xp
        self.xp = min(float(self.evo_xp_needed), self.xp + float(amount))
        if prev < float(self.evo_xp_needed) <= self.xp and not self.is_bot:
            self._flash_status(entity, "EVOLUTION READY! Press [F]")

    def add_mega_charge(self, entity, amount):
        if self.mega_active or not self.mega_enabled:
            return
        prev = self.mega_charge
        self.mega_charge = min(float(self.mega_charge_needed), self.mega_charge + float(amount))
        if prev < float(self.mega_charge_needed) <= self.mega_charge and not self.is_bot:
            self._flash_status(entity, "MEGA READY! Press [R]")

    def heal(self, entity, amount):
        self.hp = min(self.cur_max_hp, self.hp + float(amount))

    def grant_iframes(self, duration):
        self.iframe_until = max(self.iframe_until, shawnty.time() + float(duration))

    def grant_shield(self, entity, duration, col_rgba):
        self.shield_until = max(self.shield_until, shawnty.time() + float(duration))
        self.grant_iframes(duration * 0.65)

    def cast_slot(self, entity, slot_num, aim_dir):
        if self.cooldowns.get(slot_num, 0.0) > 0.0:
            return False
        cfg = None
        for a in self.abilities:
            if int(a.get("slot", 0)) == slot_num:
                cfg = a
                break
        if cfg is None:
            return False
        self.cooldowns[slot_num] = float(cfg.get("cooldown", 0.5))
        execute_ability(entity, self, cfg, aim_dir, is_bot=self.is_bot)
        return True

    def take_damage(self, entity, amount, attacker=None, attacker_fighter=None, knockback_vec=None, note=""):
        now = shawnty.time()
        if now < self.iframe_until:
            return
        dmg = float(amount)
        if now < self.shield_until:
            dmg *= 0.25
        self.hp -= dmg
        self.add_mega_charge(entity, max(4.0, dmg * 0.45))
        if knockback_vec is not None:
            rb = entity.get_rigidbody()
            if rb:
                rb.velocity = rb.velocity + knockback_vec
        if not self.is_bot:
            shawnty.camera_shake(0.28, 0.16, player=entity)
            if note:
                self._flash_status(entity, f"{note} (-{int(dmg)})")
        if self.hp <= 0.0:
            self._handle_ko(entity, attacker, attacker_fighter)

    def _handle_ko(self, entity, attacker, attacker_fighter):
        shawnty.play_sound("hit", volume=0.95, entity=entity)
        shawnty.emit_particles(
            entity.position, count=40, color=(1.0, 0.42, 0.24, 1.0), color_end=(1.0, 0.85, 0.35, 0.0),
            speed=7.0, spread=360.0, gravity=0.0, size=0.35, lifetime=0.65, shape="spark",
        )
        if attacker is not None and attacker_fighter is not None and attacker.get_id() != entity.get_id():
            attacker_fighter.kos += 1
            key = session_store.get_player_key(attacker)
            session_store.MATCH_SCORES[key] = attacker_fighter.kos
            attacker_fighter.add_xp(attacker, 40.0)
            attacker_fighter.add_mega_charge(attacker, 35.0)
            if not attacker_fighter.is_bot:
                shawnty.play_sound("win", volume=0.75, player=attacker)
                attacker_fighter._flash_status(attacker, f"KO! Score: {attacker_fighter.kos}/{session_store.MATCH_KOS_TO_WIN}")
            # Notify ArenaManager if present
            mgr = shawnty.find("ArenaManager")
            if mgr:
                am = mgr.get_script("ArenaManager")
                if am and hasattr(am, "on_ko"):
                    am.on_ko(attacker, attacker_fighter)
        # Respawn safely (NEVER destroy a Player entity!)
        self.hp = self.cur_max_hp
        entity.position = self.spawn_home
        rb = entity.get_rigidbody()
        if rb:
            rb.velocity = shawnty.Vec2(0.0, 0.0)
        self.grant_iframes(1.5)
        if not self.is_bot:
            self._flash_status(entity, "KO'd! Respawned with shield.")

    def _flash_status(self, entity, text, duration=2.2):
        self.status_msg = text
        self.status_until = shawnty.time() + duration

    def OnUpdate(self, entity, dt, input):
        if entity.get_category() not in ("Player", "Enemy"):
            return
        # Tick cooldowns
        for s in (1, 2, 3, 4):
            if self.cooldowns[s] > 0.0:
                self.cooldowns[s] = max(0.0, self.cooldowns[s] - dt)
        if self.dash_timer > 0.0:
            self.dash_timer = max(0.0, self.dash_timer - dt)

        # Limited-time Mega Evolution countdown
        if self.mega_active:
            self.mega_timer -= dt
            if self.mega_timer <= 0.0:
                self.revert_mega(entity)

        if self.is_bot:
            return

        # Compute aim vector from mouse
        aim_world = input.get_aim()
        delta = aim_world - entity.position
        if delta.length() > 0.05:
            self.last_aim = delta.normalized()

        # Beam Clash mashing!
        if self.active_clash_id is not None:
            clash = session_store.ACTIVE_CLASHES.get(self.active_clash_id)
            if clash is None:
                self.active_clash_id = None
            elif input.is_key_pressed(shawnty.KEY_SPACE) or input.is_mouse_pressed(shawnty.MOUSE_LEFT):
                if clash["a_id"] == entity.get_id():
                    clash["balance"] = min(1.0, clash["balance"] + 0.16)
                else:
                    clash["balance"] = max(-1.0, clash["balance"] - 0.16)
                shawnty.play_sound("clash", volume=0.45, pitch=1.15, player=entity)
                shawnty.emit_particles(clash["pos"], count=10, color=(1, 0.95, 0.4, 1), color_end=(1, 0.4, 0.9, 0), speed=5.0, spread=360.0, gravity=0.0, shape="spark")

        # Q in Lobby cycles character quickly
        if session_store.IN_LOBBY and input.is_key_pressed(shawnty.KEY_Q):
            roster = session_store.ROSTER
            try:
                idx = roster.index(self.char_prefab)
            except ValueError:
                idx = -1
            next_char = roster[(idx + 1) % len(roster)]
            self.load_character(entity, next_char)

        # Dodge Dash (Space) when not clashing
        if self.active_clash_id is None and input.is_key_pressed(shawnty.KEY_SPACE) and self.dash_timer <= 0.0:
            self.dash_timer = float(self.dash_cooldown)
            self.grant_iframes(0.28)
            rb = entity.get_rigidbody()
            if rb:
                dash_dir = rb.velocity.normalized() if rb.velocity.length() > 0.3 else self.last_aim
                rb.velocity = dash_dir * float(self.dash_speed)
            shawnty.play_sound("dash", volume=0.65, player=entity)
            shawnty.emit_particles(entity.position, count=14, color=(0.8, 0.92, 1.0, 0.95), color_end=(0.4, 0.65, 1.0, 0.0), speed=3.2, spread=180.0, gravity=0.0, shape="circle")

        # Evolution [F] and Limited-Time Mega Evolution [R]
        if input.is_key_pressed(shawnty.KEY_F):
            self.try_evolve(entity)
        if input.is_key_pressed(shawnty.KEY_R):
            self.try_mega_evolve(entity)

        # 4 Ability Slots (LMB/1, RMB/2, 3, E/4) — allow firing even in lobby to test moves!
        if self.active_clash_id is None:
            if input.is_mouse_pressed(shawnty.MOUSE_LEFT) or input.is_key_pressed(shawnty.KEY_1):
                self.cast_slot(entity, 1, self.last_aim)
            if input.is_mouse_pressed(shawnty.MOUSE_RIGHT) or input.is_key_pressed(shawnty.KEY_2):
                self.cast_slot(entity, 2, self.last_aim)
            if input.is_key_pressed(shawnty.KEY_3):
                self.cast_slot(entity, 3, self.last_aim)
            if input.is_key_pressed(shawnty.KEY_4) or input.is_key_pressed(shawnty.KEY_E):
                self.cast_slot(entity, 4, self.last_aim)

        # Periodic HUD refresh (~15 Hz keeps packets super light)
        self.hud_accum += dt
        if self.hud_accum >= 0.066:
            self.hud_accum = 0.0
            self._push_hud(entity)

    def _push_hud(self, entity):
        col = ELEMENT_COLORS.get(self.element, (0.95, 0.95, 1.0))
        hp_bar = make_bar(self.hp, self.cur_max_hp, 12)
        stage_tag = " [MEGA]" if self.mega_active else (" [EVO]" if self.evolved else "")
        top = f"{self.get_display_name()}{stage_tag} ({self.element})  HP {hp_bar} {int(max(0, self.hp))}/{int(self.cur_max_hp)}  KO:{self.kos}"
        shawnty.set_hud("fighter_top", top, x=24, y=20, color=col, player=entity)

        # Evolution & Mega bars
        evo_str = "EVOLVED" if self.evolved else (f"EVO READY [F]" if self.xp >= self.evo_xp_needed else f"EVO {make_bar(self.xp, self.evo_xp_needed, 8)} {int(self.xp)}/{int(self.evo_xp_needed)}")
        if self.mega_active:
            mega_str = f"MEGA ACTIVE: {self.mega_timer:.1f}s!"
            mega_col = hex_to_rgb(self.mega_color)
        elif self.mega_charge >= self.mega_charge_needed:
            mega_str = "MEGA READY [R]!"
            mega_col = hex_to_rgb(self.mega_color)
        else:
            mega_str = f"MEGA {make_bar(self.mega_charge, self.mega_charge_needed, 8)} {int(self.mega_charge)}/{int(self.mega_charge_needed)}"
            mega_col = (0.95, 0.85, 0.45)
        shawnty.set_hud("fighter_evo", f"{evo_str}   |   {mega_str}", x=24, y=46, color=mega_col, player=entity)

        # 4 Abilities bar at bottom
        parts = []
        keys_label = {1: "1/LMB", 2: "2/RMB", 3: "3", 4: "4/E"}
        by_slot = {int(a.get("slot", 0)): a for a in self.abilities}
        for s in (1, 2, 3, 4):
            a = by_slot.get(s)
            nm = a.get("ability_name", f"Move {s}") if a else f"Empty"
            cd = self.cooldowns[s]
            cd_txt = "READY" if cd <= 0.01 else f"{cd:.1f}s"
            parts.append(f"[{keys_label[s]}] {nm}: {cd_txt}")
        shawnty.set_hud("fighter_moves", "  |  ".join(parts), x=24, y=676, color=(0.92, 0.94, 1.0), player=entity)

        # Dash + controls hint
        dash_txt = "READY" if self.dash_timer <= 0.01 else f"{self.dash_timer:.1f}s"
        hint = f"[SPACE] Dash:{dash_txt}  [F] Evolve  [R] Mega" + ("  [Q] Switch Fighter" if session_store.IN_LOBBY else "")
        shawnty.set_hud("fighter_hint", hint, x=24, y=650, color=(0.72, 0.78, 0.92), player=entity)

        # Status / Clash banner
        if self.active_clash_id is not None and self.active_clash_id in session_store.ACTIVE_CLASHES:
            cl = session_store.ACTIVE_CLASHES[self.active_clash_id]
            bal = cl["balance"] if cl["a_id"] == entity.get_id() else -cl["balance"]
            bar = make_bar((bal + 1.0) * 0.5, 1.0, 18)
            shawnty.set_hud("fighter_status", f"BEAM CLASH! MASH SPACE/LMB! {bar}", x=360, y=110, color=(1.0, 0.92, 0.28), player=entity)
        elif self.status_msg and shawnty.time() < self.status_until:
            shawnty.set_hud("fighter_status", self.status_msg, x=24, y=78, color=(1.0, 0.88, 0.42), player=entity)
        else:
            shawnty.clear_hud("fighter_status", player=entity)
