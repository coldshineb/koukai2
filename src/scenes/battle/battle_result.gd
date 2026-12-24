class_name Uw2BattleResult
extends RefCounted
## Naval battle pre-battle parley, desertion, post-battle loot/capture, reputation, and sea negotiation.
## Extracted from Uw2BattleScene (mirroring ).

static func parley(s: Uw2BattleScene, arg: int = 0) -> bool:
	if int(s.combat.fleet(1).get("admiralId", 0)) == s.st.hero_id():
		return await _parley_hero(s, arg)
	return await _parley_enemy(s)

static func _parley_hero(s: Uw2BattleScene, arg: int = 0) -> bool:
	var enemy := s.st.person(int(s.combat.fleet(2).get("admiralId", 0)))
	var eid := int(s.combat.fleet(2).get("admiralId", 0))
	var f := int(enemy.get("fleet", 0))
	if (int(enemy.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]) == 6:
		f = 60
	var egn := Uw2TextUtil.clean_text(str(enemy.get("givenName", "")))
	var efn := Uw2TextUtil.clean_text(str(enemy.get("familyName", "")))
	var h_nm := Uw2TextUtil.clean_text(str(s.st.hero_person().get("givenName", "")))
	var e_nm := Uw2TextUtil.clean_text(str(enemy.get("givenName", "")))
	@warning_ignore("integer_division")
	if int(f / 10) == 6:
		await s._prompt_story(h_nm, s._msg(0x32A if arg != 0 else 0x32B, [egn, efn]), -1, s.st.hero_id())
		await s._prompt_story(e_nm, s._msg(0x32D), -1, eid)
		return false
	await s._prompt_story(h_nm, s._msg(0x32C), -1, s.st.hero_id())
	if (f % 10) != 0 and (f % 10) < 5:
		if (s.combat.enemy_strength * 3) >> 1 < s.combat.friendly_strength:
			if await s._prompt_yes_no(e_nm, s._msg(0x32F), eid):
				s.combat.end_reason = Uw2BattleState.BattleEndReason["ENEMY_RETREATED"]
				return true
			return false
		await s._prompt_story(e_nm, s._msg(0x330), -1, eid)
	else:
		await s._prompt_story(e_nm, s._msg(0x32E), -1, eid)
	return false

static func _parley_enemy(s: Uw2BattleScene) -> bool:
	var eid := int(s.combat.fleet(1).get("admiralId", 0))
	var enemy := s.st.person(eid)
	var H := s.st.hero_person()
	var f := int(enemy.get("fleet", 0))
	if (int(enemy.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]) == 6:
		f = 60
	@warning_ignore("integer_division")
	var enat := int(f / 10)
	var t_msg := ""
	if enat == 6:
		t_msg = s._msg(0x331)
	elif int(s.st.fleet(int(enemy.get("fleet", 0))).get("mission", 0)) == 3:
		t_msg = s._msg(0x332, [Uw2TextUtil.clean_text(str(H.get("familyName", ""))), s._nation_name(enat)])
	else:
		t_msg = s._msg(0x333, [s._nation_name(int(H.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"])])
	var e_nm := Uw2TextUtil.clean_text(str(enemy.get("givenName", "")))
	await s._prompt_story(e_nm, t_msg, -1, eid)
	var adv_msg := s._msg(0x335 if ((s.combat.friendly_strength * 3) >> 1 >= s.combat.enemy_strength) else 0x334)
	var spk_id := s.sea.crew_speaks_id()
	var spk_nm := Uw2TextUtil.clean_text(str(s.st.person(spk_id).get("givenName", "")))
	var parley_opts := Uw2MenuItems.get_menu(Uw2Flags.MenuId["BATTLE_PARLEY"])
	if parley_opts.size() < 3:
		parley_opts = ["交  战", "撤  离", "投  降"]
	var choice := await s._prompt_popup(spk_nm, adv_msg, parley_opts, spk_id)
	if choice == 1:
		var hstats: Array = H.get("stats", [])
		var luck := int(hstats[7]) if hstats.size() > 7 else 50
		if int(H.get("navLevel", 1)) + luck > s._rnd(150):
			await s._prompt_story(spk_nm, s._msg(0x336), -1, spk_id)
			s.combat.end_reason = Uw2BattleState.BattleEndReason["PLAYER_RETREATED"]
			return true
		await s._prompt_story(spk_nm, s._msg(0x338), -1, spk_id)
		return false
	elif choice == 2:
		var keep := 0
		if enat != 6:
			await s._prompt_story(e_nm, s._msg(0x339), -1, eid)
			s.st.set_global("money", int(int(s.st.get_global("money", 0)) * 2 / 3))
			keep = 2
		else:
			await s._prompt_story(e_nm, s._msg(0x33A), -1, eid)
			var mon := int(s.st.get_global("money", 0))
			if mon < 1000:
				await s._prompt_story(e_nm, s._msg(0x33B), -1, eid)
				s.st.set_global("money", mon + 1000)
			elif mon < 10000:
				await s._prompt_story(e_nm, s._msg(0x33C), -1, eid)
			else:
				await s._prompt_story(e_nm, s._msg(0x33D), -1, eid)
				s.st.set_global("money", 5000)
		for i in range(10):
			var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
			if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]: continue
			var cs := s.st.crew_slot(i)
			var goods: Array = cs.get("cargoGoods", [])
			var amts: Array = cs.get("cargoAmts", [])
			for k in range(mini(5, amts.size())):
				@warning_ignore("integer_division")
				var nv := int((int(amts[k]) * keep) / 3)
				amts[k] = nv
				if nv == 0 and k < goods.size(): goods[k] = null
		s.combat.end_reason = Uw2BattleState.BattleEndReason["SURRENDERED"]
		return true
	return false

static func desert(s: Uw2BattleScene) -> void:
	if (s.combat.friendly_strength + 20) > s.combat.enemy_strength:
		return
	var E := 1
	for i in range(4):
		if int(s.combat.fleet(E).get("fleetRef", -1)) == s.hero_fleet(): break
		E += 1
	var prev := int(s.combat.fleet(E).get("flagshipId", 0))
	var ship := int(s.combat.ship(prev).get("nextShipId", 0))
	while ship != 0:
		var pid := int(s.combat.ship(ship).get("captainRef", 0))
		var P := s.st.person(pid)
		if int(P.get("loyalty", 50)) >= 40:
			prev = ship
			ship = int(s.combat.ship(prev).get("nextShipId", 0))
			continue
		await s._prompt_story(Uw2TextUtil.clean_text(str(P.get("givenName", ""))), s._msg(0x313 + (int(P.get("flags", 0)) >> 6), [Uw2TextUtil.clean_text(str(P.get("familyName", "")))]), -1, pid)
		leave_hero_captain(s, s.hero_slot_index(ship))
		s.combat.ship(prev)["nextShipId"] = int(s.combat.ship(ship).get("nextShipId", 0))
		s.combat.terrain[int(s.combat.ship(ship).get("cell", 0))] &= Uw2BattleState.BattleCell["TILE_MASK"]
		ship = int(s.combat.ship(prev).get("nextShipId", 0))

static func leave_hero_captain(s: Uw2BattleScene, slot_idx: int) -> void:
	var cs := s.st.crew_slot(slot_idx)
	var cap := int(cs.get("captain", Uw2Flags.EMPTY_SLOT))
	if cap < Uw2WorldHelpers.TOTAL_PERSONS:
		for k in range(Uw2Flags.PARTY_SLOTS):
			if s.st.party_crew(k) != null and int(s.st.party_crew(k)) == cap:
				s.st.set_party_crew(k, null)
				Uw2WorldHelpers.set_party_salary_unit(s.st, k, 0)
	s.sea.buildings.remove_ship(slot_idx)
	if cap < Uw2WorldHelpers.TOTAL_PERSONS:
		var P := s.st.person(cap)
		P["role"] = 0
		P["fleet"] = Uw2Flags.PersonFleet["NONE"]
		P["stayPort"] = s._rnd(54) + 3

static func after(s: Uw2BattleScene, total_dur: int, other: int) -> void:
	var hf := s.hero_fleet()
	for k in range(4):
		var E := k + 1
		if int(s.combat.fleet(E).get("fleetRef", -1)) == hf:
			var B := int(s.combat.fleet(E).get("flagshipId", 0))
			while B != 0:
				s.st.crew_slot(s.hero_slot_index(B))["ammo"] = int(s.combat.ship(B).get("ammo", 0))
				B = int(s.combat.ship(B).get("nextShipId", 0))
			break
	var r := s.combat.end_reason
	if r != 5 and r != 7:
		for i in range(10):
			var cs := s.st.crew_slot(i)
			if int(cs.get("captain", Uw2Flags.EMPTY_SLOT)) >= 120: continue
			if (int(Uw2WorldHelpers.hero_ship_slot(s.st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
				s.sea.buildings.remove_ship(i)
				continue
			if (r & 1) == 0:
				@warning_ignore("integer_division")
				s.gain_exp(int(cs.get("captain", s.st.hero_id())), int(total_dur / 5))
	if not s.sea_fortress_mode or r == 5 or r == 7:
		await resolve_result(s, other)
		if r == 5 or r == 7 or s.sea_fortress_mode:
			return
		await _repute(s, other)
	var f := int(s.st.person(other).get("fleet", 0))
	for k in range(4):
		var E := k + 1
		var B := int(s.combat.fleet(E).get("flagshipId", 0))
		s.combat.active_ship_id = B
		if B == 0: continue
		var f_ref := int(s.combat.fleet(E).get("fleetRef", -1))
		var F := s.st.fleet(f_ref)
		Uw2WorldHelpers.update_fleet_strength(F)
		if f_ref == hf: continue
		var S := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(B).get("slotRef", 0)))
		var cap_p := s.st.person(int(s.combat.ship(B).get("captainRef", 0)))
		if (int(S.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"] and (int(cap_p.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) != 0 and int(S.get("crew", 0)) > 0 and int(S.get("durability", 0)) > 0 and (s.combat.end_reason != 6 or (int(s.combat.ship(B).get("affiliation", 0)) & Uw2BattleState.Affiliation["PLAYER_SIDE"]) != 0):
			continue
		if F.get("admiral", null) != null:
			_dissolve_fleet(s, int(F["admiral"]))
	if s.sea_fortress_mode:
		return
	if (s.prefs == null or s.prefs.fix_pirate_chase) and f < 70 and r in [1, 2, 3, 9]:
		var efl := s.st.fleet(f)
		if (int(efl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0 and (int(efl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) == 0:
			var e_tgt: Variant = efl.get("target", null)
			if r in [2, 3, 9] or (e_tgt != null and int(e_tgt) == s.st.hero_id()):
				s.sea.fleet_ai.send_fleet_home(efl)
			s.sea.fleet_ai.grant_escape_grace(f, 36 if r == 1 else 72, 12 if r == 1 else 18)
	var sr_after: Uw2StoryRunner = s.sea.port_scene.story_runner if s.sea.port_scene != null else null
	if sr_after != null:
		var ws_post := Uw2StoryBusiness.get_work_state(s.st)
		if sr_after.check_trigger(Uw2StoryAdapter.ENV_COMMON, 0xA2, int(ws_post["commonBattleTarget"])):
			await sr_after.run_matched()
		if sr_after.check_trigger(Uw2StoryAdapter.ENV_HERO, 0xA2, int(ws_post["heroBattleTarget"])):
			await sr_after.run_matched()
	var ws_done := Uw2StoryBusiness.get_work_state(s.st)
	if int(ws_done["commonEvent"]) == 0 and int(ws_done["heroEvent"]) == 0 and r in [2, 4, 6]:
		var s1 := (r != 2)
		var h := f % 10
		@warning_ignore("integer_division")
		var fnat := int(f / 10)
		var taunt_id := (0x33E if s1 else 0x342) if fnat == 6 else ((0x340 if s1 else 0x344) if (h != 0 and h < 5) else (0x33F if s1 else 0x343))
		var op := s.st.person(other)
		var onm := Uw2TextUtil.clean_text(str(op.get("givenName", "")))
		await s._prompt_story(onm, s._msg(taunt_id), -1, other)

static func _dissolve_fleet(s: Uw2BattleScene, p_id: int) -> void:
	var P := s.st.person(p_id)
	var f_idx := int(P.get("fleet", 0))
	if f_idx >= 0 and f_idx < Uw2WorldHelpers.TOTAL_FLEETS:
		var F := s.st.fleet(f_idx)
		F["strength"] = 0
		F["flags"] = int(F.get("flags", 0)) & ~Uw2Flags.FleetFlag["AT_SEA"]
		F["admiral"] = null
		var sls: Array = F.get("ships", [])
		for i in range(sls.size()):
			(sls[i] as Dictionary)["flags"] = 0
	P["role"] = 0
	P["fleet"] = Uw2Flags.PersonFleet["NONE"]
	P["stayPort"] = s._rnd(42)
	if (int(P.get("portrait", 0)) & Uw2Flags.Portrait["COMPOSED"]) != 0:
		P["face"] = int(P.get("face", 0)) & ~Uw2Flags.PersonFace["ACTIVE"]

static func resolve_result(s: Uw2BattleScene, other: int) -> void:
	var H := s.st.hero_person()
	var r := s.combat.end_reason
	if s.st.is_gaiden and s.st.hero_id() == 1:
		Uw2StoryProgress.write_story_value(s.st.runtime().get("story", {}).get("hero", {}), "salvador.battleContribution", 0)
	if r == Uw2BattleState.BattleEndReason["CANCELLED"]:
		return
	var P := s.st.person(other)
	var f := int(P.get("fleet", 0))
	var F := s.st.fleet(f)
	var Y := int(s.st.get_global("year", 21)) + 1501
	var Mo := int(s.st.get_global("month", 0)) + 1
	var D := int(s.st.get_global("day", 0)) + 1
	var hgn := Uw2TextUtil.clean_text(str(H.get("givenName", "")))
	var hfn := Uw2TextUtil.clean_text(str(H.get("familyName", "")))
	var loot := false
	match r:
		0, 2, 4, 6:
			Uw2WorldHelpers.append_trade_log(s.st, s.st.globals(), 2, f, 0, 0, 0)
			loot = (r != 2)
			var fame_scale := 3
			if loot:
				if s.audio != null: s.audio.play_song(0x15, false)
				@warning_ignore("integer_division")
				await s._prompt_story("海战胜利", s._msg(0x341, [hgn, hfn, s._nation_name(int(f / 10)), Y, Mo, D]), 0x35)
				if s.audio != null: s.audio.play_song(0x11, false)
			else:
				await s._prompt_story("战斗结束", s._msg(0x235), 0x36)
				fame_scale = 1
			if (int(H.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]) == 6:
				fame_scale *= 3
			else:
				var c := _classify(s)
				if c == 2: fame_scale <<= 1
				elif c == 3: fame_scale *= 3
				elif c == 4: fame_scale <<= 2
			var lv := int(P.get("battleLevel", 1))
			var v := (mini(lv, 30) * mini(lv, 15) * fame_scale) + 200
			var hi: Dictionary = s.st.get_hero_data()
			hi["pirateFame"] = mini(Uw2Flags.MAX_FAME, int(hi.get("pirateFame", 0)) + v)
			if s.st.is_gaiden and s.st.hero_id() == 1:
				Uw2StoryProgress.write_story_value(s.st.runtime().get("story", {}).get("hero", {}), "salvador.battleContribution", v)
		1:
			Uw2WorldHelpers.append_trade_log(s.st, s.st.globals(), 2, f, 0, 0, 1)
			await s._prompt_story("日落休战", s._msg(0x233), 0x37)
		3, 9:
			if r == 9 and (int(F.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) == 0 and int(F.get("mission", 0)) != 7:
				s.sea.fleet_ai.go_port(0, int(F.get("homePort", 0)), F)
			Uw2WorldHelpers.append_trade_log(s.st, s.st.globals(), 2, f, 0, 0, 2)
			await s._prompt_story("撤离战场" if r == 3 else "向敌投降", s._msg(0x234 if r == 3 else 0x236), 0x36)
			for i in range(10):
				var hsv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
				if (int(hsv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
					continue
				var cid := int(s.st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT))
				if cid == s.st.hero_id() or cid >= Uw2WorldHelpers.TOTAL_PERSONS:
					continue
				var cp := s.st.person(cid)
				if int(cp.get("loyalty", 50)) >= 40:
					continue
				await s._prompt_story("", s._msg(0x317, [Uw2TextUtil.clean_text(str(cp.get("familyName", "")))]), -1, s.sea.crew_speaks_id())
				leave_hero_captain(s, i)
		5, 7:
			if s.audio != null: s.audio.play_song(0x14, false)
			await s._prompt_story("海战战败", s._msg(0x3F9, [Y, Mo, D, hgn, hfn, hgn, hfn]), 0x38)
			s.ending_requested.emit(Uw2Flags.EndingCode["BAD_DEFEAT"])
			return
	if loot:
		await _loot(s)

static func _classify(s: Uw2BattleScene) -> int:
	var H := s.st.hero_person()
	var hn := int(H.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	var r := 0
	for i in range(Uw2Flags.INV_SLOTS):
		if s.st.inventory(i) != null and int(s.st.inventory(i)) == hn + 29:
			r = 1
	var adm := int(s.combat.fleet(2).get("admiralId", 0)) if int(s.combat.fleet(1).get("admiralId", 0)) == s.st.hero_id() else int(s.combat.fleet(1).get("admiralId", 0))
	@warning_ignore("integer_division")
	var on := clampi(int(int(s.st.person(adm).get("fleet", 0)) / 10), 0, 6)
	if r != 0 and on < Uw2WorldHelpers.TOTAL_COUNTRIES and hn < Uw2WorldHelpers.TOTAL_COUNTRIES:
		var nh := s.st.country(hn); var no := s.st.country(on)
		var nh_rel: Array = nh.get("relations", [])
		var rel_on := int(nh_rel[on]) if on < nh_rel.size() else 50
		var no_tr: Array = no.get("treaties", [])
		var nh_tr: Array = nh.get("treaties", [])
		if rel_on <= 40: r = 2
		if hn < no_tr.size() and (int(no_tr[hn]) & Uw2Flags.TreatyFlag["BLOCKADE"]) != 0: r = 3
		if int(nh.get("rival", -1)) == on: r = 4
		if rel_on >= 60: r = 5
		if on < nh_tr.size() and (int(nh_tr[on]) & Uw2Flags.TreatyFlag["ALLY"]) != 0: r = 6
	return r

static func _loot(s: Uw2BattleScene) -> void:
	var E := 2 if int(s.combat.fleet(1).get("fleetRef", -1)) == s.hero_fleet() else (1 if int(s.combat.fleet(2).get("fleetRef", -1)) == s.hero_fleet() else 0)
	if E == 0: return
	var F := s.st.fleet(int(s.combat.fleet(E).get("fleetRef", 0)))
	var money := (int(F.get("funds", 0)) + 1) * 100
	var item_id := -1
	if (int(s.combat.ship(int(s.combat.fleet(E).get("flagshipId", 0))).get("affiliation", 0)) & Uw2BattleState.Affiliation["PLAYER_SIDE"]) == 0:
		if Uw2WorldHelpers.inventory_items(s.st).size() < Uw2Flags.INV_SLOTS:
			var off_v: Variant = Uw2WorldHelpers.get_fleet_officer(F, 0)
			if off_v != null: item_id = int(off_v)
	var txt := s._msg(0x230, [money])
	if item_id >= 0:
		txt += s._msg(0x231, [Uw2TextUtil.clean_text(str(s.st.get_item(item_id).get("name", "")))])
		for i in range(Uw2Flags.INV_SLOTS):
			if s.st.inventory(i) == null:
				s.st.set_inventory(i, item_id); break
	txt += s._msg(0x232)
	s.st.set_global("money", mini(Uw2Flags.MAX_CASH, int(s.st.get_global("money", 0)) + money))
	await s._prompt_story("战利品", txt, -1, -1)
	await _capture(s, E)

static func _capture(s: Uw2BattleScene, E: int) -> void:
	var cap_list: Array[int] = []
	var total_alive := 0
	var B := int(s.combat.fleet(E).get("flagshipId", 0))
	while B != 0:
		var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(B).get("slotRef", 0)))
		var is_fort := s.st.is_gaiden and Uw2GaidenFortress.is_sea_fortress_type(int(s.st.ship(int(sv.get("ship", 0))).get("type", 0)))
		if int(sv.get("durability", 0)) > 0 and not is_fort:
			total_alive += 1
			if (int(s.combat.ship(B).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0:
				var bp := s.pos(B)
				if s.in_view(bp.x, bp.y):
					cap_list.append(B)
		B = int(s.combat.ship(B).get("nextShipId", 0))
	var n := cap_list.size()
	if n == 0:
		return
	var cap_sum := 0
	for b_id in cap_list:
		var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(b_id).get("slotRef", 0)))
		cap_sum += int(s.st.ship(int(sv.get("ship", 0))).get("maxCargo", 0))
	var adm_id := int(s.combat.fleet(E).get("admiralId", 0))
	var f_num := int(s.st.person(adm_id).get("fleet", 0))
	var F := s.st.fleet(int(s.combat.fleet(E).get("fleetRef", 0)))
	if F.get("cargoGood", null) != null:
		@warning_ignore("integer_division")
		F["cargoAmt"] = int(int(F.get("cargoAmt", 0)) * n / maxi(1, total_alive))
	elif s._rnd(2) != 0 and (f_num % 10) != 0 and (f_num % 10) < 5:
		var camt := cap_sum
		if s._rnd(10) != 0:
			F["cargoGood"] = s._rnd(6) + 10
		else:
			F["cargoGood"] = s._rnd(7) + 26
			@warning_ignore("integer_division")
			camt = int(camt / 4)
		@warning_ignore("integer_division")
		F["cargoAmt"] = int(camt / 5)
	else:
		F["cargoAmt"] = 0
	@warning_ignore("integer_division")
	var per_ship_good := int(int(F.get("cargoAmt", 0)) / n)
	var types: Array = [Uw2Flags.Supply["WATER"], Uw2Flags.Supply["FOOD"], Uw2Flags.Supply["MATERIAL"], Uw2Flags.Supply["AMMO"], F.get("cargoGood", null), null, null, null, null]
	var amt: Array = [0, 0, 0, 0, 0, 0, 0, 0, 0]
	for b_id in cap_list:
		var sh_ammo := int(s.combat.ship(b_id).get("ammo", 0))
		var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(b_id).get("slotRef", 0)))
		var d_cap := maxi(0, int(s.st.ship(int(sv.get("ship", 0))).get("maxCargo", 0)) - sh_ammo - per_ship_good)
		@warning_ignore("integer_division")
		amt[0] = int(amt[0]) + int(((s._rnd(5) + 30) * d_cap) / 100)
		@warning_ignore("integer_division")
		amt[1] = int(amt[1]) + int(((s._rnd(5) + 30) * d_cap) / 100)
		@warning_ignore("integer_division")
		amt[2] = int(amt[2]) + int(((s._rnd(2) + 2) * d_cap) / 100)
		amt[3] = int(amt[3]) + sh_ammo
		amt[4] = int(amt[4]) + per_ship_good
	var has_loot := false
	for k in range(9):
		if int(amt[k]) <= 0 or types[k] == null:
			types[k] = null; amt[k] = 0
		else:
			has_loot = true

	var empty_berths: Array[int] = []
	for i in range(Uw2Flags.FLEET_SHIPS):
		if (int(Uw2WorldHelpers.hero_ship_slot(s.st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == 0:
			empty_berths.append(i)
	var free_recs := Uw2WorldHelpers.find_free_ship_records(s.st)
	var captains := Uw2WorldHelpers.collect_available_captains(s.st)
	var left := mini(mini(empty_berths.size(), free_recs.size()), mini(captains.size(), n))
	if left > 0 and s.ui_host != null and s.ui_host.has_method("run_capture_select"):
		var picks: Array = await s.ui_host.run_capture_select(s, cap_list, left)
		var claimed: Dictionary = {}
		for pick in picks:
			if claimed.size() >= left: break
			var idx := int(pick.get("index", -1))
			if idx < 0 or idx >= n or claimed.has(idx): continue
			var b_id := cap_list[idx]
			if (int(s.combat.ship(b_id).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) != 0: continue
			var s_ref := int(s.combat.ship(b_id).get("slotRef", 0))
			var avail := Uw2WorldHelpers.collect_available_captains(s.st)
			if avail.is_empty(): break
			if _capture_ship(s, s_ref, int(avail[0]), str(pick.get("name", ""))):
				claimed[idx] = true
	if has_loot and s.ui_host != null and s.ui_host.has_method("run_battle_leftovers"):
		await s.ui_host.run_battle_leftovers(s, types, amt)

static func _capture_ship(s: Uw2BattleScene, s_ref: int, capt: int, custom_name: String) -> bool:
	var S := Uw2WorldHelpers.ship_slot_by_ref(s.st, s_ref)
	var R := s.st.ship(int(S.get("ship", 0)))
	var berth := Uw2WorldHelpers.find_free_fleet_slot(s.st)
	var rec := Uw2WorldHelpers.find_ship_record(s.st)
	var avail_caps := Uw2WorldHelpers.collect_available_captains(s.st)
	if (
		berth < 0 or rec < 0 or not avail_caps.has(capt)
		or int(S.get("durability", 0)) <= 0
		or (int(S.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]
		or R.get("type", null) == null
		or (s.st.is_gaiden and Uw2GaidenFortress.is_sea_fortress_type(int(R.get("type", 0))))
	):
		return false
	var D := Uw2WorldHelpers.hero_ship_slot(s.st, berth)
	var M := s.st.crew_slot(berth)
	var N := s.st.ship(rec)
	D["maxDurability"] = int(S.get("maxDurability", 10))
	D["durability"] = int(S.get("durability", 10))
	D["turn"] = int(S.get("turn", 0))
	D["propulsion"] = int(S.get("propulsion", 0))
	D["guns"] = int(S.get("guns", 0))
	@warning_ignore("integer_division")
	D["crew"] = mini(int(int(S.get("crew", 0)) / 10), int(R.get("maxCrew", 10)))
	D["ship"] = rec
	D["flags"] = int(S.get("flags", 0))
	N["maxGuns"] = int(R.get("maxGuns", 0))
	N["type"] = int(R.get("type", 0))
	N["flags"] = int(R.get("flags", 0))
	N["maxCrew"] = int(R.get("maxCrew", 0))
	N["maxCargo"] = int(R.get("maxCargo", 0))
	N["name"] = custom_name if custom_name != "" else str(R.get("name", ""))
	M["water"] = 0; M["food"] = 0; M["material"] = 0; M["ammo"] = 0
	M["navRatio"] = 25; M["lookRatio"] = 50; M["captain"] = capt; M["morale"] = 60
	M["loadTotal"] = 0
	var cg: Array = M.get("cargoGoods", []); var ca: Array = M.get("cargoAmts", [])
	for k in range(mini(5, cg.size())): cg[k] = null; ca[k] = 0
	s.st.person(capt)["role"] = 2
	return true

static func _repute(s: Uw2BattleScene, other: int) -> void:
	if (s.combat.end_reason & 1) != 0 or s.combat.end_reason == Uw2BattleState.BattleEndReason["CANCELLED"]:
		return
	var H := s.st.hero_person()
	var hn := int(H.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	@warning_ignore("integer_division")
	var on := clampi(int(int(s.st.person(other).get("fleet", 0)) / 10), 0, 6)
	Uw2WorldHelpers.lower_mutual_relations(s.st, hn, on, s._rnd(5) + 3)
	var hi: Dictionary = s.st.get_hero_data()
	var cs: Array = hi.get("countryStanding", [])
	var scale_s := 1; var w := 30
	match _classify(s):
		2: scale_s = 2; w = 10
		3: scale_s = 3; w = 6
		4: scale_s = 4; w = 3
		5: scale_s = -1; w = 90
		6: scale_s = -1; w = 60
	if on != 6 and on < cs.size():
		@warning_ignore("integer_division")
		var v := int(((s._rnd(5) + 10) * w) / 30)
		cs[on] = maxi(0, int(cs[on]) - v)
	if hn == 6 or hn >= cs.size(): return
	if on != hn:
		if scale_s >= 0: cs[hn] = mini(200, ((s._rnd(5) + 5) * scale_s) + int(cs[hn]))
		else: cs[hn] = maxi(0, int(cs[hn]) - (s._rnd(5) + 5) * (-scale_s))
		return
	cs[hn] = maxi(0, int(cs[hn]) - (s._rnd(5) + 10))
	if int(cs[hn]) <= 40:
		await s._prompt_story("", s._msg(0x238), -1, -1)
		hi["rank"] = 0; H["face"] = (int(H.get("face", 0)) & ~Uw2Flags.PersonFace["NATION_MASK"]) | 6
	elif int(hi.get("rank", 0)) > 0 and int(cs[hn]) <= 70:
		await s._prompt_story("", s._msg(0x239), -1, -1)
		hi["rank"] = 0
	else:
		return
	s.st.set_global("commonSec", 0)
	s.st.set_global("commonChap", 0)
	Uw2StoryBusiness.clear_work_flags(s.st)

static func negotiate_talk_info(st_v: Uw2GameState, msgs_v: Uw2Messages, admiral_id: int) -> Dictionary:
	var p := st_v.person(admiral_id)
	var fl := st_v.fleet(int(p.get("fleet", 0)))
	var task := int(fl.get("mission", 0))
	var tgt_v: Variant = fl.get("target", null)
	var target := int(tgt_v) if tgt_v != null else 0
	if task >= 5 and task <= 7 and target == st_v.hero_id():
		task = 0x0B
	var nation_of := func(pid: int) -> String:
		var ni := clampi(int(st_v.person(pid).get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"], 0, Uw2NameCatalog.COUNTRIES.size() - 1)
		return str(Uw2NameCatalog.COUNTRIES[ni])
	var gn := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
	var txt := ""
	var hostile := false
	match task:
		0xFF: txt = msgs_v.message_string(Uw2MessageId.INTRODUCE_FLEET_COMMANDER, [nation_of.call(admiral_id), gn])
		0: txt = msgs_v.message_string(152)
		1: txt = msgs_v.message_string(153, [Uw2TextUtil.clean_text(str(st_v.port(target).get("name", "")))])
		2: txt = msgs_v.message_string(154, [Uw2TextUtil.clean_text(str(st_v.port(target).get("name", "")))])
		3: txt = msgs_v.message_string(155); hostile = true
		4: txt = msgs_v.message_string(156); hostile = true
		5, 6, 7:
			var tgn := Uw2TextUtil.clean_text(str(st_v.person(target).get("givenName", "")))
			txt = msgs_v.message_string(157, [nation_of.call(target), tgn])
		8: txt = msgs_v.message_string(158)
		9: txt = msgs_v.message_string(159)
		10: txt = msgs_v.message_string(160)
		11: txt = msgs_v.message_string(161); hostile = true
		_: txt = msgs_v.message_string(Uw2MessageId.INTRODUCE_FLEET_COMMANDER, [nation_of.call(admiral_id), gn])
	return {"text": txt, "hostile": hostile, "admiral": admiral_id, "name": gn}
