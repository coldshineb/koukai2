class_name Uw2BattleCombat
extends RefCounted
## Naval battle gunnery, boarding, melee, animations, EXP, and captain duel logic.
## Extracted from Uw2BattleScene (mirroring ).

static func best_abil(s: Uw2BattleScene, B: int, k: int) -> int:
	var pid := int(s.combat.ship(B).get("captainRef", 0))
	var stats: Array = s.st.person(pid).get("stats", [])
	var v := int(stats[k]) if k < stats.size() else 50
	if pid == s.st.hero_id():
		for role in [3, 5]:
			var n := _role_member(s, role)
			if n >= 0:
				var ns: Array = s.st.person(n).get("stats", [])
				if k < ns.size() and int(ns[k]) > v:
					v = int(ns[k])
	return v

static func best_level(s: Uw2BattleScene, B: int) -> int:
	var pid := int(s.combat.ship(B).get("captainRef", 0))
	var v := int(s.st.person(pid).get("battleLevel", 1))
	if pid == s.st.hero_id():
		for role in [3, 5]:
			var n := _role_member(s, role)
			if n >= 0:
				v = maxi(v, int(s.st.person(n).get("battleLevel", 1)))
	return v

static func gun_skill(s: Uw2BattleScene, B: int) -> bool:
	var pid := int(s.combat.ship(B).get("captainRef", 0))
	if (int(s.st.person(pid).get("skills", 0)) & Uw2Flags.SkillFlag["GUNNERY"]) != 0:
		return true
	if pid != s.st.hero_id():
		return false
	for role in [3, 5]:
		var n := _role_member(s, role)
		if n >= 0 and (int(s.st.person(n).get("skills", 0)) & Uw2Flags.SkillFlag["GUNNERY"]) != 0:
			return true
	return false

static func _role_member(s: Uw2BattleScene, role_id: int) -> int:
	for i in range(Uw2Flags.PARTY_SLOTS):
		var c: Variant = s.st.party_crew(i)
		if c != null and int(s.st.person(int(c)).get("role", 0)) == role_id:
			return int(c)
	return -1

static func gun_power(s: Uw2BattleScene, B: int, d: int) -> int:
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(B).get("slotRef", 0)))
	var P := s.st.person(int(s.combat.ship(B).get("captainRef", 0)))
	var a10 := best_abil(s, B, 0)
	var lv := best_level(s, B)
	@warning_ignore("integer_division")
	var v8 := int((a10 * lv) / 100) + (a10 >> 1)
	@warning_ignore("integer_division")
	var m1 := int((int(s.combat.ship(B).get("morale", 50)) * int(sv.get("crew", 0))) / 100)
	var guns := mini(int(sv.get("guns", 0)) >> 1, m1 >> 1)
	var hbd: Array = s.combat.ship(B).get("hitByDistance", [])
	var h_val := int(hbd[d - 1]) if (d >= 1 and d - 1 < hbd.size()) else 0
	@warning_ignore("integer_division")
	var q := int((h_val * guns) / 10)
	@warning_ignore("integer_division")
	var r := int((q + 19) / 20) if gun_skill(s, B) else int((q + 39) / 40)
	@warning_ignore("integer_division")
	var v := int(r * v8 / 100)
	@warning_ignore("integer_division")
	v = int(v * (s._rnd(best_abil(s, B, 5) >> 1) + 50) / 100)
	v = mini(v, s._rnd(int(P.get("battleLevel", 1)) >> 1) + 50)
	return maxi(v, 1)

static func apply_gun_damage(s: Uw2BattleScene, T: int) -> void:
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
	var cur := s.combat.active_ship_id
	var protected_core := Uw2GaidenFortress.is_fortress_core_protected(s.st, s.combat, T)
	var d := s.ship_dist(cur, T)
	var dmg := gun_power(s, cur, d)
	var k := 0
	if dmg >= 10 or s._rnd(5) == 0:
		k = int([1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 3, 3, 5, 5, 6, 6, 7][s._rnd(19)])
	if dmg >= 20:
		k = int([3, 3, 5, 5, 6, 6, 7][s._rnd(7)])
	if dmg >= 40:
		k = 7
	sv["durability"] = maxi(0, int(sv.get("durability", 0)) - mini(int(sv.get("durability", 0)), dmg))
	sv["durability"] = mini(int(sv["durability"]), int(sv.get("maxDurability", 0)))
	var closs := s._rnd(3) + (dmg >> 1)
	sv["crew"] = maxi(0, int(sv.get("crew", 0)) - mini(int(sv.get("crew", 0)), closs))
	if protected_core:
		if int(sv["durability"]) < 1: sv["durability"] = 1
		if int(sv["crew"]) < 1: sv["crew"] = 1
	if (k & 1) != 0:
		var t_dur := int(s.st.ship_type(int(s.st.ship(int(sv.get("ship", 0))).get("type", 0))).get("durability", 10)) >> 2
		sv["maxDurability"] = maxi(t_dur, int(sv.get("maxDurability", 10)) - 1)
	if (k & 2) != 0:
		var pl := s._rnd(3) + (dmg >> 1)
		sv["propulsion"] = maxi(0, int(sv.get("propulsion", 0)) - pl)
	if (k & 4) != 0:
		var tl := s._rnd(3) + (dmg >> 1)
		sv["turn"] = maxi(0, int(sv.get("turn", 0)) - tl)

static func gunnery(s: Uw2BattleScene, T: int) -> void:
	apply_gun_damage(s, T)
	await _shot_anim(s, T)
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
	if int(sv.get("durability", 0)) <= 0:
		sink(s, T)
	elif int(sv.get("crew", 0)) <= 0:
		unmanned(s, T)
	elif int(s.combat.fleet(s.combat.active_fleet_id).get("fleetRef", -1)) == s.hero_fleet():
		gain_exp(s, int(s.combat.ship(s.combat.active_ship_id).get("captainRef", 0)), 10)
	var B := s.combat.active_ship_id
	s.combat.ship(B)["ammo"] = maxi(0, int(s.combat.ship(B).get("ammo", 0)) - 1)

static func _shot_anim(s: Uw2BattleScene, T: int) -> void:
	if s.fast_mode:
		return
	var B := s.combat.active_ship_id
	var p0 := s.pos(B); var pt := s.pos(T)
	if s.in_view(p0.x, p0.y) or s.in_view(pt.x, pt.y):
		if s.audio != null: s.audio.play_sfx(10)
		var x0 := float(p0.x * 32) + 16.0
		var y0 := float(p0.y * 32 + (16 if (p0.x % 2) == 1 else 0)) + 16.0
		var x1 := float(pt.x * 32) + 16.0
		var y1 := float(pt.y * 32 + (16 if (pt.x % 2) == 1 else 0)) + 16.0
		var trail: Array = []
		for step_i in range(1, 9):
			var f := float(step_i) / 8.0
			var vx := lerpf(x0, x1, f) - float(s.combat.camera.x * 32)
			var vy := lerpf(y0, y1, f) - float(s.combat.camera.y * 32) - sin(f * PI) * 14.0
			trail.append(Vector2(vx, vy))
			s.fx["ball"] = {"vx": vx, "vy": vy, "x0": x0 - float(s.combat.camera.x * 32), "y0": y0 - float(s.combat.camera.y * 32), "x1": x1 - float(s.combat.camera.x * 32), "y1": y1 - float(s.combat.camera.y * 32), "trail": trail.duplicate()}
			s.redraw_requested.emit()
			await s._wait_ticks(1)
		s.fx["ball"] = null
	if s.in_view(pt.x, pt.y):
		if s.audio != null: s.audio.play_sfx(0x0bec)
		var play_both := func() -> void:
			var o := 0 if s._rnd(2) != 0 else 2
			for i in range(4):
				s.fx["impact"] = {"tx": pt.x, "ty": pt.y, "lgFrame": i, "smFrame": i, "smOffset": o}
				s.redraw_requested.emit()
				await s._wait_ticks(4)
		await play_both.call()
		var r_val := int(s.combat.ship(B).get("range", 0))
		if r_val >= 4 and s.ship_dist(T, B) == r_val:
			var o2 := 0 if s._rnd(2) != 0 else 2
			for i in range(4):
				s.fx["impact"] = {"tx": pt.x, "ty": pt.y, "lgFrame": -1, "smFrame": i, "smOffset": o2}
				s.redraw_requested.emit()
				await s._wait_ticks(4)
		else:
			for i in range(4):
				s.fx["impact"] = {"tx": pt.x, "ty": pt.y, "lgFrame": i, "smFrame": -1, "smOffset": 0}
				s.redraw_requested.emit()
				await s._wait_ticks(4)
		await play_both.call()
		s.fx["impact"] = null
		s.redraw_requested.emit()

static func gain_exp(s: Uw2BattleScene, p_ref: int, n: int) -> void:
	var P := s.st.person(p_ref)
	var c := _level_up(s, P, n)
	var stats: Array = P.get("stats", [])
	for _i in range(c):
		if stats.size() > 4: stats[4] = mini(100, s._rnd(3) + int(stats[4]))
		if stats.size() > 5: stats[5] = mini(100, s._rnd(2) + int(stats[5]))

static func _level_up(s: Uw2BattleScene, P: Dictionary, g: int) -> int:
	var n := 0
	P["battleExp"] = int(P.get("battleExp", 0)) + g
	while true:
		var lv := int(P.get("battleLevel", 1))
		var m := mini(lv, 18)
		var need := m * m * 30
		if need > int(P["battleExp"]): break
		if lv >= 100: P["battleExp"] = 0; break
		n += 1
		P["battleExp"] = int(P["battleExp"]) - need
		P["battleLevel"] = lv + 1
	if n > 0:
		var stats: Array = P.get("stats", [])
		for i in range(mini(4, stats.size())):
			stats[i] = int(stats[i]) + mini(s._rnd(3), 100 - int(stats[i]))
	return n

static func sink(s: Uw2BattleScene, T: int) -> void:
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
	if int(s.combat.fleet(s.combat.active_fleet_id).get("fleetRef", -1)) == s.hero_fleet():
		gain_exp(s, int(s.combat.ship(s.combat.active_ship_id).get("captainRef", 0)), 10 * int(sv.get("maxDurability", 0)))
	s.erase(T)
	s.untarget(T)
	sv["flags"] = 0

static func unmanned(s: Uw2BattleScene, T: int) -> void:
	var pt := s.pos(T)
	var p := s.map_at(pt.x, pt.y)
	s.unmanned_cells["%d,%d" % [pt.x, pt.y]] = true
	s.combat.terrain[p] = (s.combat.terrain[p] & Uw2BattleState.BattleCell["TILE_MASK"]) | Uw2BattleState.BattleCell["BLOCKED"]
	if int(s.combat.fleet(s.combat.active_fleet_id).get("fleetRef", -1)) == s.hero_fleet():
		var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
		gain_exp(s, int(s.combat.ship(s.combat.active_ship_id).get("captainRef", 0)), 10 * int(sv.get("maxDurability", 0)))
	s.untarget(T)
	s.draw_ships()
	s.redraw_requested.emit()

static func melee_power(s: Uw2BattleScene, B: int) -> int:
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(B).get("slotRef", 0)))
	@warning_ignore("integer_division")
	var cp := int(((s._rnd(10) + int(sv.get("crew", 0))) * int(s.combat.ship(B).get("morale", 50))) / 100)
	var sk := s._rnd(best_abil(s, B, 5) >> 1) + 50
	@warning_ignore("integer_division")
	var a := int((int(s.combat.ship(B).get("power", 10)) * cp) / 100)
	@warning_ignore("integer_division")
	var v := int((a * sk) / 100)
	return maxi(mini(50, v), 1)

static func melee(s: Uw2BattleScene, T: int) -> void:
	var cur := s.combat.active_ship_id
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
	var p1 := melee_power(s, cur)
	sv["crew"] = maxi(0, int(sv.get("crew", 0)) - mini(int(sv.get("crew", 0)), p1))
	var cv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(cur).get("slotRef", 0)))
	var p2 := melee_power(s, T)
	cv["crew"] = maxi(0, int(cv.get("crew", 0)) - mini(int(cv.get("crew", 0)), p2))
	if int(cv["crew"]) <= 0 and Uw2GaidenFortress.is_fortress_core_protected(s.st, s.combat, cur):
		cv["crew"] = 1

static func board(s: Uw2BattleScene, T: int) -> void:
	var cur := s.combat.active_ship_id
	if Uw2GaidenFortress.is_fortress_core_protected(s.st, s.combat, T):
		s._set_msg("外围炮台尚存，无法对要塞本体接舷！")
		return
	if int(s.combat.fleet(s.combat.active_fleet_id).get("flagshipId", 0)) == cur and not Uw2GaidenFortress.is_fortress_core_protected(s.st, s.combat, cur):
		var es := s.enemy_side(cur); var d2 := es + 2
		if (int(s.combat.fleet(es).get("fleetRef", -1)) == s.hero_fleet() and int(s.combat.fleet(es).get("flagshipId", 0)) == T) or (int(s.combat.fleet(d2).get("fleetRef", -1)) == s.hero_fleet() and int(s.combat.fleet(d2).get("flagshipId", 0)) == T):
			var a := s._rnd(15) + s._abil(cur, 5)
			var hstats: Array = s.st.hero_person().get("stats", [])
			var h_sw := int(hstats[5]) if hstats.size() > 5 else 50
			if a >= h_sw:
				var sv_t := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
				var r := s._rnd(maxi(1, int(sv_t.get("crew", 1))))
				if s._abil(cur, 7) >= r:
					s.combat.duel_health = 200 - s.combat.duel_health
					await run_battle_duel(s, 0, T)
					s.combat.duel_health = 200 - s.combat.duel_health
					return
	melee(s, T)
	await _board_anim(s, T)
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
	if int(sv.get("crew", 0)) <= 0:
		unmanned(s, T)
	elif int(s.combat.fleet(s.combat.active_fleet_id).get("fleetRef", -1)) == s.hero_fleet():
		gain_exp(s, int(s.combat.ship(cur).get("captainRef", 0)), 10)

static func _board_anim(s: Uw2BattleScene, T: int) -> void:
	if s.fast_mode:
		return
	var cur := s.combat.active_ship_id
	var pc := s.pos(cur); var pt := s.pos(T)
	if not s.in_view(pc.x, pc.y) and not s.in_view(pt.x, pt.y):
		return
	if s.audio != null: s.audio.play_sfx(12)
	var tab := [0, 1, 2, 3, 1, 3, 0, 2]
	for k in range(3):
		var xp := pc if (k % 2 == 1) else pt
		if not s.in_view(xp.x, xp.y): continue
		for i in range(8):
			s.fx["board"] = {"x": xp.x, "y": xp.y, "frame": tab[i]}
			s.redraw_requested.emit()
			await s._wait_ticks(2)
	s.fx["board"] = null
	if s.audio != null: s.audio.sfx_off()
	s.draw_ships()
	s.redraw_requested.emit()

static func duel_offer(s: Uw2BattleScene, T: int) -> bool:
	if Uw2GaidenFortress.is_fortress_core_protected(s.st, s.combat, T):
		return false
	var E := s.enemy_side(s.combat.active_ship_id)
	if int(s.combat.fleet(E).get("flagshipId", 0)) != T and int(s.combat.fleet(E + 2).get("flagshipId", 0)) != T:
		return false
	s._set_msg(s._msg(0x302))
	if await s._prompt_yes_no("单挑", s._msg(0x302), int(s.combat.ship(T).get("captainRef", -1))):
		var hstats: Array = s.st.hero_person().get("stats", [])
		var luck := int(hstats[7]) if hstats.size() > 7 else 50
		var s_cur := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(s.combat.active_ship_id).get("slotRef", 0)))
		var s_t := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))
		if s._rnd(luck) + int(s_cur.get("crew", 0)) >= int(s_t.get("crew", 0)):
			await run_battle_duel(s, 1, T)
			return true
		await s._prompt_story("白刃战", s._msg(0x303), -1, -1)
	s.msg_area()
	return false

static func run_battle_duel(s: Uw2BattleScene, player_challenged: int, T: int) -> void:
	var B := s.combat.active_ship_id
	if player_challenged == 0:
		var cap_p := int(s.combat.ship(B).get("captainRef", -1))
		var cap_nm := Uw2TextUtil.clean_text(str(s.st.person(cap_p).get("givenName", ""))) if cap_p >= 0 else ""
		await s._prompt_story(cap_nm, s._msg(0x318), -1, cap_p)
		if int(s.combat.ship(B).get("captainRef", 0)) != s.combat.duel_opponent_ref:
			s.combat.duel_health = 100
		s.combat.duel_opponent_ref = int(s.combat.ship(B).get("captainRef", 0))
	else:
		if s.combat.duel_opponent_ref != int(s.combat.ship(T).get("captainRef", 0)):
			s.combat.duel_health = 100
		s.combat.duel_opponent_ref = int(s.combat.ship(T).get("captainRef", 0))
	var v := 100
	if s.ui_host != null and s.ui_host.has_method("run_duel_for_battle"):
		v = int(await s.ui_host.run_duel_for_battle(
			int(s.combat.ship(B).get("captainRef", 0)),
			int(s.combat.ship(T).get("captainRef", 0)),
			Uw2DuelScene.DuelSide.COMPUTER if player_challenged < 1 else Uw2DuelScene.DuelSide.PLAYER,
			s.combat.duel_health,
			player_challenged
		))
	else:
		s.duel_requested.emit(player_challenged, T)
	s.combat.duel_health = v
	if v == 0 or v == 200:
		if player_challenged != 0:
			if v < 1: s.combat.end_reason = 7
			elif (int(s.combat.ship(T).get("affiliation", 0)) & (Uw2BattleState.Affiliation["REINFORCEMENT"] | Uw2BattleState.Affiliation["PLAYER_SIDE"])) == 0:
				s.combat.end_reason = 6
			else:
				Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(T).get("slotRef", 0)))["crew"] = 0
				unmanned(s, T)
		else:
			s.combat.end_reason = 6 if v < 1 else 7
	s.draw_panel()
	s.redraw()
