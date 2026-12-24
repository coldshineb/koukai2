class_name Uw2FleetAI
extends RefCounted
## Fleet AI control, dispatch, and scenario fleet resumption

const RouteFlag := Uw2Flags.RouteFlag
const GOODS_CATEGORY_ENDS := [6, 10, 17, 21, 26, 31, 33, 36, 40, 46]
const FLEET_MISSIONS_BY_POLICY := [
	[1, 9, 8], [1, 9, 8], [2, 9, 8], [1, 6, 6], [1, 5, 6],
	[1, 5, 6], [1, 5, 6], [6, 9, 6], [6, 4, 6],
]
const FA_SPOT_12 := [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1]

var st: Uw2GameState
var rng: Uw2Rng
var prefs: Uw2Prefs
var _sea_ref: WeakRef = null
var sea: Variant:
	get:
		return _sea_ref.get_ref() if _sea_ref != null else null
	set(v):
		_sea_ref = weakref(v) if v != null else null

var hero_ambush_grace: int = 0
var fleet_cooldowns: Dictionary = {}
var cur_fleet: int = 0
var mission_nation: int = 0
var mission_fleet: int = 0
var no_fleets: bool = false

func _init(p_state: Uw2GameState, p_rng: Uw2Rng, p_prefs: Uw2Prefs = null) -> void:
	st = p_state
	rng = p_rng
	prefs = p_prefs

func _fleet_index(fl: Dictionary) -> int:
	var fleets: Array = st.tables().get("fleets", [])
	for i in range(fleets.size()):
		if fleets[i] == fl:
			return i
	return cur_fleet

func target_fleet(person_id: int) -> Dictionary:
	if person_id < 0 or person_id >= Uw2WorldHelpers.TOTAL_PERSONS:
		return {}
	var p := st.person(person_id)
	var fl_id := int(p.get("fleet", Uw2Flags.PersonFleet["NONE"]))
	if fl_id < 0 or fl_id >= Uw2WorldHelpers.TOTAL_FLEETS:
		return {}
	var fl := st.fleet(fl_id)
	var adm: Variant = fl.get("admiral", null)
	if adm == null or int(adm) != person_id or (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0:
		return {}
	return fl

func go_port(mission_arg: int, port_id: int, fl: Dictionary) -> void:
	var port_rec := st.port(port_id)
	if mission_arg == 0:
		fl["destX"] = int(port_rec.get("x", 0))
		fl["destY"] = int(port_rec.get("y", 0))
	var fl_id := _fleet_index(fl)
	if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) == 0 and group_busy(fl_id) and mission_arg != 0:
		idle(fl)
		return
	if not _leave_port(fl):
		idle(fl)
		return
	if mission_arg != Uw2Flags.EMPTY_SLOT:
		fl["mission"] = mission_arg
	fl["target"] = port_id
	fl["destX"] = int(port_rec.get("x", 0))
	fl["destY"] = int(port_rec.get("y", 0))
	fl["routeFlags"] = RouteFlag["NEEDS_ROUTE"]
	fl["flags"] = int(fl.get("flags", 0)) & ~(Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["ARRIVED"])

func idle(fl: Dictionary) -> void:
	fl["mission"] = 0
	fl["target"] = int(fl.get("homePort", 0))
	fl["stayDays"] = 5

func send_fleet_home(fl: Dictionary) -> void:
	if fl.is_empty():
		return
	var hp := int(fl.get("homePort", 0))
	if hp < Uw2WorldHelpers.TOTAL_PORTS:
		go_port(0, hp, fl)
	else:
		idle(fl)

func chase_fleet(mission_arg: int, target_fleet_id: int, fl: Dictionary) -> void:
	var target_fl := st.fleet(target_fleet_id)
	var fl_id := _fleet_index(fl)
	var is_scen := (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) != 0
	var t_adm: Variant = target_fl.get("admiral", null) if not target_fl.is_empty() else null
	if (prefs == null or prefs.fix_pirate_chase) and not is_scen and t_adm != null and int(t_adm) == st.hero_id() and _is_hero_docked():
		send_fleet_home(fl)
		return
	if not is_scen and group_busy(fl_id):
		idle(fl)
		return
	if target_fl.is_empty() or t_adm == null or target_fleet_id == fl_id:
		send_fleet_home(fl)
		return
	if (int(target_fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0:
		if is_scen and int(t_adm) == st.hero_id():
			if not _leave_port(fl):
				idle(fl)
				return
			if mission_arg != Uw2Flags.EMPTY_SLOT:
				fl["mission"] = mission_arg
			fl["target"] = int(t_adm)
			fl["destX"] = int(target_fl.get("x", 0))
			fl["destY"] = int(target_fl.get("y", 0))
			fl["routeFlags"] = RouteFlag["NEEDS_ROUTE"]
			fl["flags"] = (int(fl.get("flags", 0)) & ~(Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["ARRIVED"])) | Uw2Flags.FleetFlag["AT_SEA"]
			return
		send_fleet_home(fl)
		return
	if not _leave_port(fl):
		idle(fl)
		return
	if mission_arg != Uw2Flags.EMPTY_SLOT:
		fl["mission"] = mission_arg
	fl["target"] = int(t_adm)
	fl["destX"] = int(target_fl.get("x", 0))
	fl["destY"] = int(target_fl.get("y", 0))
	fl["routeFlags"] = RouteFlag["NEEDS_ROUTE"]
	fl["flags"] = int(fl.get("flags", 0)) & ~(Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["ARRIVED"])

func resume(fleet_idx_or_ref: int) -> void:
	if fleet_idx_or_ref < 0 or fleet_idx_or_ref >= Uw2WorldHelpers.TOTAL_FLEETS:
		return
	var fl := st.fleet(fleet_idx_or_ref)
	if fl.is_empty():
		return
	var is_scenario := (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) != 0
	if is_scenario and int(fl.get("strength", 0)) <= 0:
		Uw2WorldHelpers.update_fleet_strength(fl)
	if int(fl.get("strength", 0)) <= 0:
		return
	var b := int(fl.get("mission", 0))
	var tgt := int(fl.get("target", 0))
	if b <= 3 or b == 9:
		go_port(Uw2Flags.EMPTY_SLOT, tgt, fl)
		return
	if b == 4:
		if int(st.get_hero_data().get("rank", 0)) > 0:
			chase_fleet(Uw2Flags.EMPTY_SLOT, int(st.hero_person().get("fleet", 0)), fl)
		return
	if is_scenario and tgt == st.hero_id():
		chase_fleet(Uw2Flags.EMPTY_SLOT, int(st.hero_person().get("fleet", 0)), fl)
		return
	var tf := target_fleet(tgt)
	if tf.is_empty():
		send_fleet_home(fl)
	else:
		chase_fleet(Uw2Flags.EMPTY_SLOT, int(st.person(tgt).get("fleet", 0)), fl)

func grant_escape_grace(fleet_idx: int, fleet_ticks: int = 72, global_ticks: int = 18) -> void:
	if prefs != null and not prefs.fix_pirate_chase:
		return
	hero_ambush_grace = maxi(hero_ambush_grace, global_ticks)
	fleet_cooldowns[fleet_idx] = maxi(int(fleet_cooldowns.get(fleet_idx, 0)), fleet_ticks)

func post_ambush_cleanup(fleet_idx: int) -> void:
	if fleet_idx < 0 or fleet_idx >= Uw2WorldHelpers.TOTAL_FLEETS:
		return
	var fl := st.fleet(fleet_idx)
	var ff := int(fl.get("flags", 0))
	if (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (ff & Uw2Flags.FleetFlag["SCENARIO"]) != 0:
		return
	if prefs == null or prefs.fix_pirate_chase:
		grant_escape_grace(fleet_idx, 72, 18)
		send_fleet_home(fl)
		return
	if int(fl.get("mission", 0)) == 7 or _rnd(3) != 0:
		return
	send_fleet_home(fl)

func tick_grace_counters() -> void:
	if hero_ambush_grace > 0:
		hero_ambush_grace -= 1
	for k in fleet_cooldowns.keys():
		var left := int(fleet_cooldowns[k])
		if left <= 1:
			fleet_cooldowns.erase(k)
		else:
			fleet_cooldowns[k] = left - 1

func _rnd(n: int) -> int:
	return rng.random(n) if (rng != null and n > 0) else 0

func _hero_fleet_ref() -> int:
	return int(st.hero_person().get("fleet", 0))

func _hero_rank() -> int:
	return int(st.get_hero_data().get("rank", 0))

func _is_hero_docked() -> bool:
	return st.get_global("port", null) != null

func has_hero_encounter_cooldown(fleet_idx: int, fl: Dictionary) -> bool:
	if prefs != null and not prefs.fix_pirate_chase:
		return false
	if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) != 0:
		return false
	if _is_hero_docked():
		return true
	if hero_ambush_grace > 0:
		return true
	return int(fleet_cooldowns.get(fleet_idx, 0)) > 0

func on_port_depart() -> void:
	if prefs != null and not prefs.fix_pirate_chase:
		return
	var hero_id := st.hero_id()
	var hfl := st.fleet(_hero_fleet_ref())
	var hx := int(hfl.get("x", 0))
	var hy := int(hfl.get("y", 0))
	hero_ambush_grace = maxi(hero_ambush_grace, 24)
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		var fl := st.fleet(k)
		var ff := int(fl.get("flags", 0))
		if k == _hero_fleet_ref() or (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (ff & Uw2Flags.FleetFlag["SCENARIO"]) != 0:
			continue
		var dx := posmod(posmod(int(fl.get("x", 0)) - hx, Uw2SeaMap.SEA_WORLD_W) + 3240, Uw2SeaMap.SEA_WORLD_W) - 1080
		var dy := int(fl.get("y", 0)) - hy
		var near_harbor := (ff & Uw2Flags.FleetFlag["IN_PORT"]) == 0 and absi(dx) <= 6 and absi(dy) <= 6
		var targeting := int(fl.get("target", 0)) == hero_id and int(fl.get("mission", 0)) >= 4 and int(fl.get("mission", 0)) <= 8
		if targeting or near_harbor:
			grant_escape_grace(k, 72, 24)
			if (ff & Uw2Flags.FleetFlag["IN_PORT"]) == 0:
				send_fleet_home(fl)
			elif targeting:
				idle(fl)

func _same_xy(a: Dictionary, b: Dictionary) -> bool:
	return int(a.get("x", -1)) == int(b.get("x", -2)) and int(a.get("y", -1)) == int(b.get("y", -2))

func _same_dest(fl: Dictionary) -> bool:
	return int(fl.get("destX", -1)) == int(fl.get("x", -2)) and int(fl.get("destY", -1)) == int(fl.get("y", -2))

func _land(x: int, y: int) -> bool:
	return sea != null and sea.land_at(x, y)

func _goods_cat(g: int) -> int:
	for i in range(10):
		if GOODS_CATEGORY_ENDS[i] > g:
			return i
	return 0

func group_busy(kf: int) -> bool:
	var sub := kf % 10
	var base := kf - sub
	var cnt := func(a: int, b: int) -> int:
		var n := 0
		for j in range(a, b):
			if base + j == kf: continue
			var ff := int(st.fleet(base + j).get("flags", 0))
			if (ff & Uw2Flags.FleetFlag["AT_SEA"]) != 0 and (ff & Uw2Flags.FleetFlag["IN_PORT"]) == 0:
				n += 1
		return n
	if sub >= 1 and sub < 5: return cnt.call(1, 5) >= 2
	if sub < 7: return cnt.call(5, 7) > 0
	return cnt.call(7, 10) > 0

func _leave_port(fl: Dictionary) -> bool:
	if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["IN_PORT"]) == 0 or sea == null or not sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
		return true
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	for i in range(12):
		var sx := fx + int(FA_SPOT_12[2 * i])
		var sy := fy + int(FA_SPOT_12[2 * i + 1])
		if sea.in_region(sx, sy) and not _land(sx, sy):
			fl["x"] = sx; fl["y"] = sy
			return true
	return false

func release(fl: Dictionary) -> void:
	fl["flags"] = int(fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["AT_SEA"]
	var adm: Variant = fl.get("admiral", null)
	if adm != null:
		var pv := st.person(int(adm))
		if not pv.is_empty():
			pv["role"] = 0
			pv["fleet"] = Uw2Flags.PersonFleet["NONE"]
			if (int(pv.get("portrait", 0)) & Uw2Flags.Portrait["COMPOSED"]) == 0 and _rnd(10) != 0:
				pv["stayPort"] = _rnd(42)
			else:
				pv["stayPort"] = null
				pv["face"] = int(pv.get("face", 0)) & ~Uw2Flags.PersonFace["ACTIVE"]
	fl["admiral"] = null

func should_hold_scenario_hero_target(fl: Dictionary) -> bool:
	if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) == 0 or int(fl.get("target", -1)) != st.hero_id():
		return false
	var hp := st.hero_person()
	var hfl_id := int(hp.get("fleet", Uw2Flags.PersonFleet["NONE"]))
	if hfl_id >= Uw2WorldHelpers.TOTAL_FLEETS:
		return false
	var hfl := st.fleet(hfl_id)
	return hfl.get("admiral", null) != null and int(hfl["admiral"]) == st.hero_id()

func follow_target(fl: Dictionary, clear: bool) -> void:
	var g_fl := target_fleet(int(fl.get("target", 0)))
	if g_fl.is_empty() and should_hold_scenario_hero_target(fl):
		g_fl = st.fleet(int(st.hero_person().get("fleet", 0)))
	if g_fl.is_empty():
		send_fleet_home(fl)
		return
	fl["destX"] = int(g_fl.get("x", 0))
	fl["destY"] = int(g_fl.get("y", 0))
	var in_r: bool = sea != null and sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0)))
	fl["routeFlags"] = (Uw2Flags.RouteFlag["NEEDS_ROUTE"] | Uw2Flags.RouteFlag["TO_DESTINATION"]) if in_r else Uw2Flags.RouteFlag["NEEDS_ROUTE"]
	if clear:
		fl["flags"] = int(fl.get("flags", 0)) & ~(Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["ARRIVED"])

func _countdown() -> bool:
	var fl := st.fleet(mission_fleet)
	var sd := int(fl.get("stayDays", 0))
	if sd > 0:
		fl["stayDays"] = sd - 1
	return int(fl.get("stayDays", 0)) > 0

func _next_mission(fl: Dictionary) -> int:
	var ci := st.country(mission_nation)
	if int(fl.get("target", -1)) != int(ci.get("capitalPort", -2)):
		return 0
	var sub := cur_fleet % 10
	var group := 0 if (sub >= 1 and sub < 5) else (1 if sub < 7 else 2)
	var pol := clampi(int(ci.get("policy", 0)), 0, FLEET_MISSIONS_BY_POLICY.size() - 1)
	return int(FLEET_MISSIONS_BY_POLICY[pol][group])

func _dispatch(fl: Dictionary) -> void:
	var ci := st.country(mission_nation)
	var rival := int(ci.get("rival", 0))
	var t := (int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]) if rival == 7 else rival
	var pol := int(ci.get("policy", 0))
	match int(fl.get("mission", 0)):
		0, 9: go_port(Uw2Flags.EMPTY_SLOT, int(fl.get("homePort", 0)), fl)
		1, 2: go_port(Uw2Flags.EMPTY_SLOT, int(ci.get("keyPort", 0)), fl)
		4: chase_fleet(Uw2Flags.EMPTY_SLOT, _hero_fleet_ref(), fl)
		5, 6:
			match pol:
				3, 7: chase_fleet(Uw2Flags.EMPTY_SLOT, _hero_fleet_ref(), fl)
				4, 8:
					var tf := (_rnd(5) + 10 * t) if _hero_rank() > 2 else (_rnd(4) + 10 * t + 1)
					chase_fleet(Uw2Flags.EMPTY_SLOT, tf, fl)
				5: chase_fleet(Uw2Flags.EMPTY_SLOT, _rnd(2) + 10 * t + 5, fl)
				6: chase_fleet(Uw2Flags.EMPTY_SLOT, _rnd(9) + 61, fl)
		8:
			chase_fleet(Uw2Flags.EMPTY_SLOT, 10 * mission_nation + _rnd(4) + 1, fl)

func _m0(fl: Dictionary) -> void:
	if _countdown(): return
	if fl.get("cargoGood", null) != null:
		var eco := st.get_port_economy(int(fl.get("target", 0)))
		var k := _goods_cat(int(fl["cargoGood"]))
		var prices: Array = eco.get("prices", [])
		for i in range(mini(10, prices.size())):
			var d := _rnd(3) + (2 if k == i else 0)
			var p := int(prices[i])
			prices[i] = p - mini(p, d)
	var ships: Array = fl.get("ships", [])
	for j in range(mini(Uw2Flags.FLEET_SHIPS, ships.size())):
		ships[j]["durability"] = int(ships[j].get("maxDurability", 0))
	for i in range(4):
		if _rnd((i + 1) * 2) != 0: break
		if Uw2WorldHelpers.get_fleet_officer(fl, i) == null:
			Uw2WorldHelpers.set_fleet_officer(fl, i, _rnd(20) + 50)
	Uw2WorldHelpers.update_fleet_strength(fl)
	@warning_ignore("integer_division")
	fl["funds"] = _rnd(3) + int(int(st.country(mission_nation).get("power", 0)) / 10) + 1
	fl["cargoGood"] = null
	fl["cargoAmt"] = 0
	fl["mission"] = _next_mission(fl)
	_dispatch(fl)

func _m1(fl: Dictionary) -> void:
	if _countdown(): return
	var tgt := int(fl.get("target", 0))
	if int(fl.get("funds", 0)) >= 2 and tgt >= 0 and tgt < Uw2WorldHelpers.NORMAL_PORTS and not Uw2WorldHelpers.is_capital_port(st, tgt):
		var eco := st.get_port_economy(tgt)
		@warning_ignore("integer_division")
		var budget := int(int(fl.get("funds", 0)) / 2)
		var comm_first := int(eco.get("industry", 0)) > int(eco.get("commerce", 0))
		var first_k := "commerceInvest" if comm_first else "industryInvest"
		var second_k := "industryInvest" if comm_first else "commerceInvest"
		var key := first_k if Uw2Flags.MAX_INVEST - int(eco.get(first_k, 0)) >= 100 else second_k
		@warning_ignore("integer_division")
		var spent := mini(budget, int((Uw2Flags.MAX_INVEST - int(eco.get(key, 0))) / 100))
		if spent > 0:
			eco[key] = int(eco.get(key, 0)) + spent * 100
			fl["funds"] = int(fl.get("funds", 0)) - spent
			var basis := int(fl["funds"]) if spent == budget else spent
			Uw2WorldHelpers.transfer_port_influence(st.port(tgt), eco, mission_nation, 6.0 * float(basis) / 10.0)
	fl["mission"] = 0
	_dispatch(fl)

func _m2(fl: Dictionary) -> void:
	if _countdown(): return
	var ci := st.country(mission_nation)
	var tgt := int(fl.get("target", 0))
	if tgt != int(ci.get("capitalPort", -1)):
		var eco := st.get_port_economy(tgt)
		var g := _rnd(16) + 10
		var k := _goods_cat(g)
		var rp := st.region_price(int(eco.get("priceRegion", 0)))
		var sell_bases: Array = rp.get("sellBase", [])
		var base := int(sell_bases[g]) if g < sell_bases.size() else 10
		var prices: Array = eco.get("prices", [])
		var p_val := int(prices[k]) if k < prices.size() else 50
		@warning_ignore("integer_division")
		var price := int(base * (p_val + 50) / 100)
		var cap := 100 * int(fl.get("funds", 0))
		if price > 0 and cap >= price:
			@warning_ignore("integer_division")
			var q := mini(int(cap / price), 1000)
			if k < prices.size():
				prices[k] = p_val + mini(_rnd(3) + 3, 100 - p_val)
			@warning_ignore("integer_division")
			fl["funds"] = int(fl.get("funds", 0)) - int(q * price / 100)
			fl["cargoGood"] = g
			fl["cargoAmt"] = q
	fl["mission"] = 0
	_dispatch(fl)

func mission(fl_idx: int, fl: Dictionary) -> void:
	var b := int(fl.get("mission", 0))
	mission_fleet = fl_idx
	if b < 3 or b == 9:
		@warning_ignore("integer_division")
		mission_nation = int(cur_fleet / 10)
		if b == 0: _m0(fl)
		elif b == 1: _m1(fl)
		elif b == 2: _m2(fl)

func retarget(fl: Dictionary) -> void:
	var b := int(fl.get("mission", 0))
	if not ((b >= 5 and b <= 8) or b == 10):
		return
	var tgt := int(fl.get("target", 0))
	var is_scen := (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) != 0
	if (prefs == null or prefs.fix_pirate_chase) and not is_scen and tgt == st.hero_id():
		if _is_hero_docked():
			send_fleet_home(fl)
			return
		if sea != null and not sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))) and _rnd(4) == 0:
			send_fleet_home(fl)
			return
	var tf := target_fleet(tgt)
	if (not tf.is_empty() and (int(st.person(tgt).get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) != 0) or should_hold_scenario_hero_target(fl):
		if sea != null and not sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))) and _rnd(4) != 0:
			return
		follow_target(fl, false)
	else:
		go_port(0, int(fl.get("homePort", 0)), fl)

func decide(fl: Dictionary, t: int) -> void:
	var k := cur_fleet
	@warning_ignore("integer_division")
	var nat := int(k / 10)
	var sub := k % 10
	if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) != 0:
		return
	if k > 60 or sub >= 5:
		var adm: Variant = fl.get("admiral", null)
		if adm == null: return
		var pa := st.person(int(adm))
		var b := int(fl.get("mission", 0))
		if b >= 4 and b <= 6:
			var g_fl := st.fleet(int(st.person(int(fl.get("target", 0))).get("fleet", 0)))
			var home := int(g_fl.get("stayDays", 0)) != 0
			if (prefs == null or prefs.fix_pirate_chase) and int(fl.get("target", 0)) == st.hero_id():
				if _is_hero_docked():
					home = true
				elif not home and sea != null and not sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
					home = _rnd(3) == 0
			if not home:
				var stays := (int(pa.get("flags", 0)) & Uw2Flags.PersonTrait["STAYS_OUT"]) != 0
				home = _rnd((30 if stays else 15) if sub <= 6 else (60 if stays else 30)) == 0
			if home:
				go_port(0, int(fl.get("homePort", 0)), fl)
		elif b == 8 or b == 9:
			if t % 12 == 0:
				for i in range(Uw2WorldHelpers.TOTAL_FLEETS):
					var g_fl := st.fleet(i)
					if (int(g_fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or i == k: continue
					var gm := int(g_fl.get("mission", 0))
					if gm < 5 or gm >= 8: continue
					@warning_ignore("integer_division")
					if int(int(st.person(int(g_fl.get("target", 0))).get("fleet", 0)) / 10) != nat: continue
					if _rnd(2 if (int(pa.get("flags", 0)) & Uw2Flags.PersonTrait["CAUTIOUS"]) != 0 else 1) != 0: continue
					chase_fleet(6 if sub > 6 else 5, i, fl)
	if k > 60 and int(fl.get("mission", 0)) == 4 and sea != null and sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
		var adm: Variant = fl.get("admiral", null)
		var caut := adm != null and (int(st.person(int(adm)).get("flags", 0)) & Uw2Flags.PersonTrait["CAUTIOUS"]) != 0
		if _rnd(3 if caut else 2) == 0:
			var cand: Array[int] = []
			for i in range(60):
				var g_fl := st.fleet(i)
				if g_fl.get("admiral", null) != null and int(g_fl["admiral"]) == st.hero_id() and _hero_rank() == 0: continue
				if (prefs == null or prefs.fix_pirate_chase) and i == _hero_fleet_ref():
					if has_hero_encounter_cooldown(k, fl) or not sea.in_region(int(g_fl.get("x", 0)), int(g_fl.get("y", 0))): continue
				var s := i % 10
				if not ((s >= 1 and s < 5) or i == _hero_fleet_ref()): continue
				if (int(g_fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0 and i != k:
					cand.append(i)
			if (prefs == null or prefs.fix_pirate_chase) and cand.is_empty():
				return
			if not cand.is_empty():
				chase_fleet(5, cand[_rnd(cand.size())], fl)

func cell_target(fl_idx: int, fl: Dictionary) -> int:
	@warning_ignore("integer_division")
	var cell := int(int(fl.get("x", 0)) / 24) + int(int(fl.get("y", 0)) / 24) * 90
	var b := int(fl.get("mission", 0))
	if b < 4 or b > 7: return Uw2Flags.EMPTY_SLOT
	if b == 4:
		for i in range(60):
			var g_fl := st.fleet(i)
			if (int(g_fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0: continue
			if (prefs == null or prefs.fix_pirate_chase) and i == _hero_fleet_ref() and has_hero_encounter_cooldown(fl_idx, fl): continue
			@warning_ignore("integer_division")
			var gcell := int(int(g_fl.get("x", 0)) / 24) + int(int(g_fl.get("y", 0)) / 24) * 90
			if gcell != cell: continue
			if (int(g_fl.get("flags", 0)) & (Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["SCENARIO"])) != 0: continue
			if int(fl.get("strength", 0)) > int(g_fl.get("strength", 0)) and g_fl.get("admiral", null) != null:
				fl["mission"] = 5
				fl["target"] = int(g_fl["admiral"])
				return int(fl["target"])
		return Uw2Flags.EMPTY_SLOT
	var tgt := int(fl.get("target", 0))
	var g_fl := target_fleet(tgt)
	if g_fl.is_empty():
		if not should_hold_scenario_hero_target(fl):
			send_fleet_home(fl)
		return Uw2Flags.EMPTY_SLOT
	var g_idx := int(st.person(tgt).get("fleet", 0))
	if (prefs == null or prefs.fix_pirate_chase) and g_idx == _hero_fleet_ref() and has_hero_encounter_cooldown(fl_idx, fl):
		if _is_hero_docked(): send_fleet_home(fl)
		return Uw2Flags.EMPTY_SLOT
	if (int(g_fl.get("flags", 0)) & (Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["SCENARIO"])) != 0:
		return Uw2Flags.EMPTY_SLOT
	@warning_ignore("integer_division")
	var tcell := int(int(g_fl.get("x", 0)) / 24) + int(int(g_fl.get("y", 0)) / 24) * 90
	return tgt if tcell == cell else Uw2Flags.EMPTY_SLOT

func contact(fl_idx: int, fl: Dictionary) -> int:
	var b := int(fl.get("mission", 0))
	if b < 4 or b > 7: return Uw2Flags.EMPTY_SLOT
	if b == 4:
		if has_hero_encounter_cooldown(fl_idx, fl): return Uw2Flags.EMPTY_SLOT
		var h_fl := st.fleet(_hero_fleet_ref())
		if _same_xy(h_fl, fl):
			fl["mission"] = 5
			fl["target"] = st.hero_id()
			return st.hero_id()
		return Uw2Flags.EMPTY_SLOT
	var tgt := int(fl.get("target", 0))
	var g_fl := target_fleet(tgt)
	if g_fl.is_empty():
		if not should_hold_scenario_hero_target(fl):
			send_fleet_home(fl)
		return Uw2Flags.EMPTY_SLOT
	var g_idx := int(st.person(tgt).get("fleet", 0))
	if (prefs == null or prefs.fix_pirate_chase) and g_idx == _hero_fleet_ref() and has_hero_encounter_cooldown(fl_idx, fl):
		if _is_hero_docked(): send_fleet_home(fl)
		return Uw2Flags.EMPTY_SLOT
	if (int(g_fl.get("flags", 0)) & (Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["SCENARIO"])) != 0:
		return Uw2Flags.EMPTY_SLOT
	return tgt if _same_xy(g_fl, fl) else Uw2Flags.EMPTY_SLOT

func fight(fl_idx: int, target: int, fl: Dictionary, t: int) -> Dictionary:
	var g_fl := target_fleet(target)
	if g_fl.is_empty():
		if not should_hold_scenario_hero_target(fl):
			send_fleet_home(fl)
		return {}
	var g_idx := int(st.person(target).get("fleet", 0))
	if g_idx == fl_idx:
		send_fleet_home(fl)
		return {}
	if t < 18 or t >= 54:
		return {}
	if sea != null and sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
		if target == st.hero_id():
			if has_hero_encounter_cooldown(fl_idx, fl):
				return {}
			if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) == 0 and _hero_rank() == 0:
				send_fleet_home(fl)
				return {}
			return {"ambush_admiral": fl.get("admiral", null), "ambush_fleet": fl_idx}
	else:
		if target == st.hero_id():
			return {}
		var stats: Array = st.person(target).get("stats", [])
		var nav_s := int(stats[1]) if stats.size() > 1 else 50
		if _rnd(150) < nav_s:
			if int(fl.get("mission", 0)) != 7:
				send_fleet_home(fl)
			return {}
	if int(fl.get("mission", 0)) != 7:
		send_fleet_home(fl)
	var gff := int(g_fl.get("flags", 0))
	if (gff & Uw2Flags.FleetFlag["SCENARIO"]) != 0 or (gff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (gff & Uw2Flags.FleetFlag["IN_PORT"]) != 0:
		return {}
	@warning_ignore("integer_division")
	var a := int(int(fl.get("strength", 0)) / 10)
	@warning_ignore("integer_division")
	var b := int(int(g_fl.get("strength", 0)) / 10)
	var g_ships: Array = g_fl.get("ships", [])
	for j in range(mini(Uw2Flags.FLEET_SHIPS, g_ships.size()) - 1, -1, -1):
		var sv: Dictionary = g_ships[j]
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]: continue
		var s := int(sv.get("durability", 0))
		if s > a:
			sv["durability"] = s - a
			break
		a -= s
		sv["flags"] = int(sv.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["ACTIVE"]
		@warning_ignore("integer_division")
		var q := int(int(g_fl.get("cargoAmt", 0)) / 5)
		g_fl["cargoAmt"] = int(g_fl.get("cargoAmt", 0)) - q
		fl["cargoAmt"] = int(fl.get("cargoAmt", 0)) + mini(1000 - int(fl.get("cargoAmt", 0)), q)
		fl["cargoGood"] = g_fl.get("cargoGood", null)
		@warning_ignore("integer_division")
		var q2 := int(int(g_fl.get("funds", 0)) / 5)
		g_fl["funds"] = int(g_fl.get("funds", 0)) - q2
		fl["funds"] = int(fl.get("funds", 0)) + mini(60000 - int(fl.get("funds", 0)), q2)
	Uw2WorldHelpers.update_fleet_strength(g_fl)
	if (int(g_fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0:
		release(g_fl)
		send_fleet_home(fl)
	var c := b
	var f_ships: Array = fl.get("ships", [])
	for j in range(mini(Uw2Flags.FLEET_SHIPS, f_ships.size()) - 1, -1, -1):
		var sv: Dictionary = f_ships[j]
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]: continue
		var s := int(sv.get("durability", 0))
		if s > c:
			sv["durability"] = s - c
			break
		c -= s
		sv["flags"] = int(sv.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["ACTIVE"]
	Uw2WorldHelpers.update_fleet_strength(fl)
	if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0:
		release(fl)
	@warning_ignore("integer_division")
	var bd := int(fl_idx / 10)
	@warning_ignore("integer_division")
	var tn := int(g_idx / 10)
	if bd != tn:
		Uw2WorldHelpers.lower_mutual_relations(st, bd, tn, _rnd(2) + 2)
	return {}

func next_point(fl: Dictionary) -> Vector2i:
	var rf := int(fl.get("routeFlags", 0))
	if (rf & Uw2Flags.RouteFlag["NEEDS_ROUTE"]) != 0 and _same_dest(fl) and (sea == null or not sea.route_fleet(fl)):
		if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["SCENARIO"]) == 0:
			go_port(0, int(fl.get("homePort", 0)), fl)
		return Vector2i(int(fl.get("x", 0)), int(fl.get("y", 0)))
	if (rf & Uw2Flags.RouteFlag["TO_MIDPOINT"]) != 0:
		return Vector2i(int(fl.get("midX", 0)), int(fl.get("midY", 0)))
	if (rf & Uw2Flags.RouteFlag["TO_DESTINATION"]) != 0:
		return Vector2i(int(fl.get("destX", 0)), int(fl.get("destY", 0)))
	var n := Uw2WorldHelpers.get_fleet_route_pt(fl, rf & Uw2Flags.RouteFlag["NODE_MASK"])
	return sea.node_position(n) if sea != null else Vector2i(int(fl.get("destX", 0)), int(fl.get("destY", 0)))

func arrive(fl: Dictionary) -> void:
	var b := int(fl.get("mission", 0))
	fl["flags"] = int(fl.get("flags", 0)) | Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["ARRIVED"]
	var pt := Vector2i(-1, -1)
	if b <= 2 or b == 9:
		var pr := st.port(int(fl.get("target", 0)))
		if not pr.is_empty():
			pt = Vector2i(int(pr.get("x", 0)), int(pr.get("y", 0)))
	elif b == 3:
		fl["flags"] = int(fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["IN_PORT"]
	elif (b >= 5 and b <= 8) or b == 10:
		var tf := st.fleet(int(st.person(int(fl.get("target", 0))).get("fleet", 0)))
		if not tf.is_empty():
			pt = Vector2i(int(tf.get("x", 0)), int(tf.get("y", 0)))
	if pt.x >= 0:
		fl["x"] = pt.x; fl["y"] = pt.y
	fl["stayDays"] = _rnd(8) + 8

func at_dest(fl: Dictionary, from_daily: bool) -> void:
	var b := int(fl.get("mission", 0))
	if b == 4:
		if from_daily and _rnd(10) == 0:
			go_port(0, int(fl.get("homePort", 0)), fl)
		return
	if (b >= 5 and b <= 8) or b == 10:
		follow_target(fl, true)
	else:
		arrive(fl)

func jump(pt: Vector2i, fl: Dictionary) -> void:
	if sea == null:
		return
	var entry: Variant = sea.find_region_entry(fl, pt) if sea.in_region(pt.x, pt.y) else pt
	if not (entry is Vector2i):
		return
	var ep: Vector2i = entry
	fl["x"] = posmod(ep.x, Uw2SeaMap.SEA_WORLD_W)
	fl["y"] = clampi(ep.y, 0, Uw2SeaMap.SEA_WORLD_H - 1)
	fl["subX"] = 0; fl["subY"] = 0
	if _same_dest(fl):
		at_dest(fl, true)
	if sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
		sea.route_fleet(fl)

func daily(fl_idx: int, t: int) -> Dictionary:
	var fl := st.fleet(fl_idx)
	if fl.is_empty() or (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or fl_idx == _hero_fleet_ref():
		return {}
	cur_fleet = fl_idx
	if not _is_hero_docked() and sea != null and sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
		if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["IN_PORT"]) != 0:
			mission(fl_idx, fl)
		else:
			fl["routeFlags"] = int(fl.get("routeFlags", 0)) | Uw2Flags.RouteFlag["TO_MIDPOINT"]
		return {}
	retarget(fl)
	decide(fl, t)
	var target := cell_target(fl_idx, fl)
	if target != Uw2Flags.EMPTY_SLOT:
		var t_fl := st.fleet(int(st.person(target).get("fleet", 0)))
		if sea == null or not sea.in_region(int(t_fl.get("x", 0)), int(t_fl.get("y", 0))):
			return fight(fl_idx, target, fl, t)
		return {}
	if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["IN_PORT"]) != 0:
		mission(fl_idx, fl)
		if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["IN_PORT"]) != 0:
			return {}
	if sea != null and sea.route_fleet(fl):
		jump(next_point(fl), fl)
	return {}

func sea_tick(t: int) -> Dictionary:
	tick_grace_counters()
	if sea == null or no_fleets:
		return {}
	var g := st.globals()
	var pf := int(g.get("portFlags", 0))
	var wc := int(g.get("windCur", 0))
	var w_dir := (pf & Uw2Flags.SeaWind["DIR_MASK"]) >> 3
	var w_str := pf & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var c_dir := (wc & Uw2Flags.SeaWind["DIR_MASK"]) >> 3
	var c_str := wc & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var is_land: Callable = sea._is_land_cb
	var ambush: Dictionary = {}
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		cur_fleet = k
		var fl := st.fleet(k)
		var ff := int(fl.get("flags", 0))
		if k == _hero_fleet_ref() or (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0:
			continue
		if (ff & Uw2Flags.FleetFlag["IN_PORT"]) != 0:
			sea.physics.clear_npc(k)
			continue
		if _land(int(fl.get("x", 0)), int(fl.get("y", 0))):
			sea.physics.clear_npc(k)
			continue
		if _is_hero_docked() or not sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
			fl["routeFlags"] = int(fl.get("routeFlags", 0)) & ~Uw2Flags.RouteFlag["TO_MIDPOINT"]
			sea.physics.clear_npc(k)
			continue
		var ct := contact(k, fl)
		if ct != Uw2Flags.EMPTY_SLOT:
			var f_res := fight(k, ct, fl, t)
			if not f_res.is_empty() and ambush.is_empty():
				ambush = f_res
			continue
		var mis := int(fl.get("mission", 0))
		var tgt := int(fl.get("target", 0))
		if (mis <= 2 or mis == 9) and tgt < Uw2WorldHelpers.TOTAL_PORTS:
			if _same_dest(fl) or sea.is_at_target_dock_ring(fl, tgt):
				at_dest(fl, false)
				sea.physics.clear_npc(k)
				continue
		elif _same_dest(fl) and mis != 4:
			at_dest(fl, false)
		var d: int = sea.auto_steer(fl)
		if d == 8:
			fl["flags"] = int(fl.get("flags", 0)) | Uw2Flags.FleetFlag["ARRIVED"]
			sea.physics.clear_npc(k)
			continue
		if d == 0xFF:
			var r_body: Dictionary = sea.physics.ensure_body(k, fl, is_land)
			var dest_key := (int(fl.get("destX", 0)) << 12) | int(fl.get("destY", 0))
			if int(r_body.get("failDestKey", -1)) != dest_key:
				r_body["failDestKey"] = dest_key
				r_body["routeFailCd"] = 0
			if int(r_body.get("routeFailCd", 0)) > 0:
				r_body["routeFailCd"] = int(r_body["routeFailCd"]) - 1
				sea.physics.clear_npc(k)
				continue
			fl["routeFlags"] = (int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["KEEP"]) | Uw2Flags.RouteFlag["NEEDS_ROUTE"]
			var routed: bool = sea.route_fleet(fl)
			d = sea.auto_steer(fl)
			if d == 8:
				fl["flags"] = int(fl.get("flags", 0)) | Uw2Flags.FleetFlag["ARRIVED"]
				sea.physics.clear_npc(k)
				continue
			if d == 0xFF:
				if not routed:
					r_body["routeFailCd"] = 60
				d = maxi(0, sea.bfs_next_step_dir(fl))
		fl["dir"] = d
		var v: float = sea.fleet_speed(fl, w_dir, w_str, c_str, c_dir)
		var body: Dictionary = sea.physics.ensure_body(k, fl, is_land)
		var route_ang: Variant = sea.compute_continuous_route_heading(fl, float(body["wx"]), float(body["wy"]))
		var target_rad: float = float(route_ang) if route_ang != null else float(Uw2SeaPhysics.DIR8_ANGLES[d & 7])
		sea.physics.set_npc_drive(k, fl, target_rad, v, is_land)
		if v > 0.0:
			var dest_key2 := (int(fl.get("destX", 0)) << 12) | int(fl.get("destY", 0))
			if int(body.get("failDestKey", -1)) != dest_key2:
				body["failDestKey"] = dest_key2
				body["routeFailCd"] = 0
			if int(body.get("routeFailCd", 0)) > 0:
				body["routeFailCd"] = int(body["routeFailCd"]) - 1
			var moved := hypotf_2(Uw2SeaPhysics.wrap_delta_x(float(body.get("stallAnchorX", body["wx"])), float(body["wx"])), float(body["wy"]) - float(body.get("stallAnchorY", body["wy"])))
			if moved >= 0.3:
				body["stallAnchorX"] = float(body["wx"])
				body["stallAnchorY"] = float(body["wy"])
				body["stallTicks"] = 0
				body["stallBackoff"] = 10
				body["routeFailCd"] = 0
			elif int(body.get("routeFailCd", 0)) <= 0:
				var backoff := int(body.get("stallBackoff", 10))
				body["stallTicks"] = int(body.get("stallTicks", 0)) + 1
				if int(body["stallTicks"]) >= backoff:
					fl["routeFlags"] = (int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["KEEP"]) | Uw2Flags.RouteFlag["NEEDS_ROUTE"]
					if not sea.route_fleet(fl):
						body["routeFailCd"] = 60
					body["stallBackoff"] = mini(60, backoff * 2)
					body["stallAnchorX"] = float(body["wx"])
					body["stallAnchorY"] = float(body["wy"])
					body["stallTicks"] = 0
	return ambush

static func hypotf_2(dx: float, dy: float) -> float:
	return Uw2SeaPhysics.hypotf_2(dx, dy)

func region_change() -> void:
	if sea == null:
		return
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		cur_fleet = k
		var fl := st.fleet(k)
		var ff := int(fl.get("flags", 0))
		if (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (ff & Uw2Flags.FleetFlag["ARRIVED"]) != 0 or k == _hero_fleet_ref():
			continue
		if not sea.in_region(int(fl.get("x", 0)), int(fl.get("y", 0))):
			continue
		if _land(int(fl.get("x", 0)), int(fl.get("y", 0))):
			next_point(fl)
		if sea.in_region(int(fl.get("midX", 0)), int(fl.get("midY", 0))) and _land(int(fl.get("midX", 0)), int(fl.get("midY", 0))):
			fl["routeFlags"] = (int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["KEEP"]) | Uw2Flags.RouteFlag["NEEDS_ROUTE"]
