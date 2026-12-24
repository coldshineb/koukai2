class_name Uw2Monthly
extends RefCounted
## Daily, monthly, and yearly simulation.

const MONTH_DAYS := [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

var st: Uw2GameState
var rng: Uw2Rng
var msgs: Uw2Messages
var ai: Uw2FleetAI
var wind_season: String = "summerWind"
var _warned_target_loop: bool = false

func _init(p_st: Uw2GameState, p_rng: Uw2Rng = null, p_msgs: Uw2Messages = null, p_ai: Uw2FleetAI = null) -> void:
	st = p_st
	rng = p_rng if p_rng != null else Uw2Rng.new()
	msgs = p_msgs
	ai = p_ai

static func is_leap_year(year_offset: int) -> bool:
	## (original UW2 leap-year rule on 1500 + year).
	var y := year_offset + 1500
	return (y % 4 == 0 and y % 100 == 0) and (y % 400 == 0)

static func days_in_month(year_offset: int, month_idx: int) -> int:
	var m := clampi(month_idx, 0, 11)
	if m == 1 and is_leap_year(year_offset):
		return 29
	return int(MONTH_DAYS[m])

func on_day_end() -> Array[Dictionary]:
	var notices: Array[Dictionary] = []
	if st == null:
		return notices
	var g := st.globals()
	g["weather"] = int(g.get("weather", 0)) & ~Uw2Flags.Weather["PROTECTED"]
	g["dailyFlags"] = 0
	ports_daily()
	var bms: Array = st.tables().get("barmaids", [])
	for bm in bms:
		if bm is Dictionary and bm.get("questDays", null) != null:
			var qd := int(bm["questDays"])
			if qd > 0:
				bm["questDays"] = qd - 1
	var scd := int(g.get("stormCooldown", 0))
	if scd > 0:
		g["stormCooldown"] = scd - 1
	return notices

func ports_daily() -> void:
	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		var port := st.port(p)
		var eco_v: Variant = st.get_port_economy(p)
		if not (eco_v is Dictionary):
			continue
		var eco: Dictionary = eco_v
		Uw2WorldHelpers.resolve_port_owner(port, eco, -1, p)
		if (int(port.get("region", 0)) & Uw2Flags.PortRegion["IMPORTANT"]) != 0 and int(eco.get("commerce", 0)) >= 150:
			port["region"] = int(port["region"]) & ~Uw2Flags.PortRegion["IMPORTANT"]
			var prices: Array = eco.get("prices", [])
			for k in range(mini(10, prices.size())):
				var v := int(prices[k])
				prices[k] = v + mini(rng.random(5) + 10, 100 - v)
		var bdays: Variant = eco.get("buildDays", null)
		if bdays != null and int(bdays) > 0:
			eco["buildDays"] = int(bdays) - 1

func month_end(ended_month: int = -1) -> Array[Dictionary]:
	var notices: Array[Dictionary] = []
	if st == null:
		return notices
	_season(ended_month)
	_interest()
	_economy()
	_power()
	_enemies()
	_policy()
	_targets()
	_diplomacy()
	_reinforce(Uw2FleetTables.ReinforcementGroup.FIRST)
	_reinforce(Uw2FleetTables.ReinforcementGroup.SECOND)
	_reinforce(Uw2FleetTables.ReinforcementGroup.THIRD)
	_launch()
	_aid()
	_persons()
	_rivals()
	_upgrade()
	var sal := _salary()
	if not sal.is_empty():
		notices.append(sal)
	st.globals()["day"] = 0
	return notices

func year_end(advance_year: bool = true) -> void:
	if st == null:
		return
	var g := st.globals()
	g["month"] = 0
	if advance_year:
		g["year"] = int(g.get("year", 0)) + 1
	for p in range(120):
		var pv := st.person(p)
		pv["age"] = int(pv.get("age", 20)) + 1
	for bm in st.tables().get("barmaids", []):
		if bm is Dictionary:
			bm["age"] = int(bm.get("age", 18)) + 1

func _season(ended_month: int = -1) -> void:
	var m := ended_month if ended_month >= 0 else int(st.get_global("month", 0))
	if m % 6 != 2:
		return
	wind_season = "summerWind" if m == 2 else "winterWind"
	for i in range(Uw2Flags.INV_SLOTS):
		var v: Variant = st.inventory(i)
		if v != null and int(v) >= Uw2Flags.ItemId["TAX_FREE_FIRST"] and int(v) <= Uw2Flags.ItemId["TAX_FREE_LAST"]:
			st.set_inventory(i, null)

func _interest() -> void:
	var g := st.globals()
	var bal := Uw2WorldHelpers.bank_balance(st)
	@warning_ignore("integer_division")
	var nb := bal + int((bal * (3 if bal >= 0 else 10)) / 100)
	nb = clampi(nb, -1000000, 1000000)
	var enc := Uw2Economy.encode_bank_balance(nb)
	g["bankQuotient"] = int(enc["quotient"])
	g["bankRem"] = int(enc["rem"])

func _economy() -> void:
	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		var eco_v: Variant = st.get_port_economy(p)
		if not (eco_v is Dictionary):
			continue
		var eco: Dictionary = eco_v
		@warning_ignore("integer_division")
		eco["commerce"] = mini(1000, int(eco.get("commerce", 0)) + int(int(eco.get("commerceInvest", 0)) / 300))
		@warning_ignore("integer_division")
		eco["industry"] = mini(1000, int(eco.get("industry", 0)) + int(int(eco.get("industryInvest", 0)) / 300))
		eco["industryInvest"] = 0
		eco["commerceInvest"] = 0
		var prices: Array = eco.get("prices", [])
		for i in range(mini(10, prices.size())):
			var r := rng.random(5) + 1
			var v := int(prices[i])
			prices[i] = (v - r) if v > 50 else (v + r)

func _present(slot: Dictionary) -> bool:
	return (int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]

func _power() -> void:
	var a_arr: Array[int] = []
	a_arr.resize(64)
	a_arr.fill(0)
	var b_arr: Array[int] = []
	b_arr.resize(64)
	b_arr.fill(0)
	var divs := Uw2FleetTables.REGION_INCOME_DIVISORS
	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		var port := st.port(p)
		var eco_v: Variant = st.get_port_economy(p)
		if not (eco_v is Dictionary):
			continue
		var eco: Dictionary = eco_v
		var reg := int(port.get("region", 0))
		var k := (((reg & Uw2Flags.PortRegion["OWNER_MASK"]) << 3) + int(eco.get("regionGroup", 0))) & 63
		a_arr[k] += int(eco.get("industry", 0))
		b_arr[k] += (2 if (reg & Uw2Flags.PortRegion["IMPORTANT"]) != 0 else 1) * int(eco.get("commerce", 0))
	var total := 0
	for n in range(6):
		var base := n * 8
		@warning_ignore("integer_division")
		var v := int(b_arr[base] / int(divs[0]))
		for k in range(4, 8):
			if a_arr[base + k] >= 300:
				@warning_ignore("integer_division")
				v += int(b_arr[base + k] / int(divs[k]))
			else:
				break
		for k in range(1, 3):
			if a_arr[base + k] >= 300:
				@warning_ignore("integer_division")
				v += int(b_arr[base + k] / int(divs[k]))
		if (a_arr[base + 2] >= 300 or a_arr[base + 4] >= 300) and a_arr[base + 3] >= 300:
			@warning_ignore("integer_division")
			v += int(b_arr[base + 3] / int(divs[3]))
		st.country(n)["power"] = v
		total += v
	@warning_ignore("integer_division")
	st.country(6)["power"] = int(total / 6)

func _enemies() -> void:
	var hd := st.get_hero_data()
	var standings: Array = hd.get("countryStanding", [])
	for i in range(6):
		var ci := st.country(i)
		var rels: Array = ci.get("relations", [])
		var best := 7
		var min_v := 0xFFFF
		for j in range(7):
			if j == i:
				continue
			var rel_j := int(rels[j]) if j < rels.size() else 0
			@warning_ignore("integer_division")
			var v := int((rel_j * int(st.country(j).get("power", 0))) / 100)
			if v < min_v:
				min_v = v
				best = j
		var st_i := int(standings[i]) if i < standings.size() else 100
		var standing_gap := absi(200 - st_i)
		var r := rng.random(180 - int(ci.get("aggressiveness", 0))) + 100
		ci["rival"] = 7 if r < standing_gap else best
	var c6 := st.country(6)
	var rels6: Array = c6.get("relations", [])
	var best6 := 0
	var max_v := 0
	for d in range(6):
		var rel_d := int(rels6[d]) if d < rels6.size() else 0
		var v := (100 - rel_d) * int(st.country(d).get("power", 0))
		if v > max_v:
			max_v = v
			best6 = d
	var st_6 := int(standings[6]) if 6 < standings.size() else 100
	var standing_gap6 := absi(200 - st_6)
	c6["rival"] = 7 if (rng.random(50) + 100) < standing_gap6 else best6

func _policy() -> void:
	var hero_face := int(st.hero_person().get("face", 0))
	for i in range(6):
		var ci := st.country(i)
		var t := int(ci.get("rival", 0))
		if t >= 7:
			t = hero_face & Uw2Flags.PersonFace["NATION_MASK"]
		var pt := int(st.country(t).get("power", 0))
		var pi := int(ci.get("power", 0))
		var aggr := int(ci.get("aggressiveness", 0))
		if rng.random(120 if pt >= pi else 90) < aggr:
			ci["policy"] = 4 if pt > pi else 5
		else:
			ci["policy"] = rng.random(3)
	var c6 := st.country(6)
	c6["policy"] = 7 if int(c6.get("rival", 0)) == 7 else 8

func _target_matches(act: int, i: int, p: int, port: Dictionary, ci: Dictionary, hero_face: int) -> bool:
	var reg := int(port.get("region", 0))
	var nat := reg & Uw2Flags.PortRegion["OWNER_MASK"]
	match act:
		0, 6:
			return nat == 6
		1:
			return nat == i and int(ci.get("capitalPort", -1)) != p
		2:
			return p >= 75 and p <= 92
		3:
			return ((reg ^ hero_face) & Uw2Flags.PortRegion["OWNER_MASK"]) == 0 and int(st.country(nat).get("capitalPort", -1)) != p
		4, 5:
			var r := int(ci.get("rival", 0))
			var t := (hero_face & Uw2Flags.PersonFace["NATION_MASK"]) if r == 7 else r
			return nat == t and int(st.country(nat).get("capitalPort", -1)) != p
	return false

func _targets() -> void:
	var hero_face := int(st.hero_person().get("face", 0))
	var next_act := [1, 2, 2, 0, 0, 0, 1]
	for i in range(6):
		var ci := st.country(i)
		var pick: int = Uw2Flags.EMPTY_SLOT
		var found := 0
		var act := int(ci.get("policy", 0))
		var guard := 0
		while pick == Uw2Flags.EMPTY_SLOT:
			guard += 1
			if act > 6 or guard > 10000:
				if not _warned_target_loop:
					_warned_target_loop = true
					push_warning("国家方针找不到目标港，本月跳过（原版这里会死循环）")
				break
			var p := 0
			while pick == Uw2Flags.EMPTY_SLOT and p < Uw2WorldHelpers.NORMAL_PORTS:
				if _target_matches(act, i, p, st.port(p), ci, hero_face):
					found = 1
					if rng.random(5) == 0:
						pick = p
				p += 1
			if found == 0:
				act = int(next_act[act])
		ci["keyPort"] = pick

func _diplomacy() -> void:
	for i in range(6):
		var treaties: Array = st.country(i).get("treaties", [])
		for j in range(6):
			if i == j:
				if j < treaties.size():
					treaties[j] = 0
				continue
			_rel_state(i, j)
			_rel_act(i, j)

func _rel_state(i: int, j: int) -> void:
	var ci := st.country(i)
	var cj := st.country(j)
	var pi := int(ci.get("power", 0))
	var pj := int(cj.get("power", 0))
	@warning_ignore("integer_division")
	var cls := 0 if int(pi / 2) > pj else (1 if int(pj / 2) > pi else (2 if pj < pi else 3))
	var treaties: Array = ci.get("treaties", [])
	if j >= treaties.size():
		return
	var f := int(treaties[j])
	var fc := 0 if (f & Uw2Flags.TreatyFlag["ALLY"]) != 0 else (1 if (f & Uw2Flags.TreatyFlag["BLOCKADE"]) != 0 else 2)
	var rels: Array = ci.get("relations", [])
	var rel := mini(100, int(rels[j]) if j < rels.size() else 0)
	@warning_ignore("integer_division")
	var row_idx := int((rel + 9) / 40)
	var v := 0
	if row_idx >= 0 and row_idx < Uw2FleetTables.DIPLOMACY_OUTCOMES.size():
		var row: Array = Uw2FleetTables.DIPLOMACY_OUTCOMES[row_idx]
		if cls >= 0 and cls < row.size():
			var cell: Array = row[cls]
			if fc >= 0 and fc < cell.size():
				v = int(cell[fc])
	match v:
		7: v = 3 if rng.random(100) < rel else 0
		8: v = 0 if rng.random(100) <= rel else 2
		9: v = 0 if (rng.random(20) + 30) <= rel else 2
		10: v = 2 if (rng.random(10) + 30) > rel else 0
	treaties[j] = (f & ~Uw2Flags.TreatyFlag["REL_MASK"]) | v

func _rel_act(i: int, j: int) -> void:
	var ci := st.country(i)
	var cj := st.country(j)
	var treaties: Array = ci.get("treaties", [])
	if j >= treaties.size():
		return
	var f := int(treaties[j]) & Uw2Flags.TreatyFlag["REL_MASK"]
	if f == 1:
		var ci_rels: Array = ci.get("relations", [])
		var cj_rels: Array = cj.get("relations", [])
		var cur := int(cj_rels[i]) if i < cj_rels.size() else 0
		var v := mini(100, cur + rng.random(5) + 3)
		if i < cj_rels.size():
			cj_rels[i] = v
		if j < ci_rels.size():
			ci_rels[j] = v
	elif f == 4:
		var pj := int(cj.get("power", 0))
		@warning_ignore("integer_division")
		var lim := mini(int(10 * int(ci.get("power", 0)) / pj), 50) if pj != 0 else 50
		if rng.random(50) < lim:
			_capture(i, j)

func _capture(i: int, j: int) -> void:
	var cap_j := int(st.country(j).get("capitalPort", -1))
	for p in range(Uw2WorldHelpers.NORMAL_PORTS - 1, -1, -1):
		var port := st.port(p)
		if (int(port.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]) != j or cap_j == p:
			continue
		var eco := st.get_port_economy(p)
		if eco.is_empty():
			continue
		var inf: Array = eco.get("influence", [])
		if i < inf.size():
			inf[i] = rng.random(10) + 80
		Uw2WorldHelpers.resolve_port_owner(port, eco, i, p)
		var caps: Array = st.country(i).get("capturedPorts", [])
		if i >= 0 and i < caps.size():
			caps[i] = p
		return

func _init_slot(k: int, slot: Dictionary) -> void:
	var ship := st.ship(int(slot.get("ship", 0)))
	var stype := st.ship_type(int(ship.get("type", 0)))
	var dur := int(stype.get("durability", 0))
	slot["maxDurability"] = dur
	slot["durability"] = dur
	slot["turn"] = int(stype.get("turn", 0))
	slot["propulsion"] = int(stype.get("propulsion", 0))
	slot["guns"] = int(ship.get("maxGuns", 0))
	var r := rng.random(3)
	slot["flags"] = (r - 3 * k + 4) | Uw2Flags.ShipSlotFlag["ACTIVE"]
	slot["crew"] = int(ship.get("maxCrew", 0))

func _reinforce(which: int) -> void:
	var rule: Dictionary = Uw2FleetTables.REINFORCEMENT_RULES[which]
	var div := int(rule["powerDivisor"])
	var k0 := int(rule["firstFleet"])
	var k1 := int(rule["endFleet"])
	var kk := int(rule["durabilityTier"])
	var choices: Array = rule["shipsByCountryAndPower"]
	var fallback_ship := 48 if which == Uw2FleetTables.ReinforcementGroup.SECOND else 40
	for n in range(7):
		var pw := int(st.country(n).get("power", 0))
		@warning_ignore("integer_division")
		var cnt := int(pw / div) + 5
		@warning_ignore("integer_division")
		var tier := mini(2, int(pw / 500))
		var k := k0
		var fl_idx := 10 * n + k0
		if which == Uw2FleetTables.ReinforcementGroup.THIRD:
			cnt -= 1
			while cnt != 0 and k < k1:
				var fl := st.fleet(fl_idx)
				for j in range(Uw2Flags.FLEET_SHIPS):
					var sv := Uw2WorldHelpers.fleet_ship_slot(fl, j)
					if not _present(sv):
						sv["ship"] = _pick_reinforce_ship(choices, n, tier, fallback_ship)
						_init_slot(kk, sv)
					if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0:
						break
				Uw2WorldHelpers.update_fleet_strength(fl)
				fl_idx += 1
				k += 1
				cnt -= 1
			continue
		while cnt != 0 and k < k1:
			var fl := st.fleet(fl_idx)
			for j in range(Uw2Flags.FLEET_SHIPS):
				if cnt == 0:
					break
				var sv := Uw2WorldHelpers.fleet_ship_slot(fl, j)
				if not _present(sv):
					sv["ship"] = _pick_reinforce_ship(choices, n, tier, fallback_ship)
					_init_slot(kk, sv)
					cnt -= 1
				if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0:
					break
			Uw2WorldHelpers.update_fleet_strength(fl)
			fl_idx += 1
			k += 1

func _pick_reinforce_ship(choices: Array, n: int, tier: int, fallback: int) -> int:
	if n >= 0 and n < choices.size():
		var tiers: Array = choices[n]
		if tier >= 0 and tier < tiers.size():
			var row: Array = tiers[tier]
			var idx := rng.random(3)
			if idx >= 0 and idx < row.size():
				return int(row[idx])
	return fallback

func _launch() -> void:
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		var fl := st.fleet(k)
		if k % 10 == 0 or (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0:
			continue
		var c := 0
		for j in range(Uw2Flags.FLEET_SHIPS):
			if _present(Uw2WorldHelpers.fleet_ship_slot(fl, j)):
				c += 1
		if rng.random(2) + 4 <= c:
			_assign(k)

func _find_free_person() -> int:
	for q in range(6, Uw2WorldHelpers.TOTAL_PERSONS):
		if (int(st.person(q).get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) == 0:
			return q
	return Uw2Flags.EMPTY_SLOT

func _assign(k: int) -> void:
	@warning_ignore("integer_division")
	var nat := int(k / 10)
	var p: int = Uw2Flags.EMPTY_SLOT
	if k < 60:
		if rng.random(2) == 0:
			for q in range(6, Uw2WorldHelpers.TOTAL_PERSONS):
				var pv := st.person(q)
				var f := int(pv.get("face", 0))
				if (f & Uw2Flags.PersonFace["NATION_MASK"]) == nat and (f & Uw2Flags.PersonFace["FEMALE"]) == 0 and (f & Uw2Flags.PersonFace["ACTIVE"]) != 0 and int(pv.get("fleet", Uw2Flags.PersonFleet["NONE"])) == Uw2Flags.PersonFleet["NONE"]:
					p = q
					break
		else:
			var q := _find_free_person()
			if q != Uw2Flags.EMPTY_SLOT:
				_new_person(q, nat, rng.random(2))
				p = q
	elif rng.random(2) == 0:
		for q in range(6, Uw2WorldHelpers.TOTAL_PERSONS):
			var pv := st.person(q)
			if int(pv.get("fleet", Uw2Flags.PersonFleet["NONE"])) == Uw2Flags.PersonFleet["NONE"] and (int(pv.get("flags", 0)) & Uw2Flags.PersonTrait["TEMPER_MASK"]) >= 2 and (int(pv.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) != 0:
				p = q
				break
	else:
		var q := _find_free_person()
		if q != Uw2Flags.EMPTY_SLOT:
			_new_person(q, rng.random(6), 2)
			p = q
	if p == Uw2Flags.EMPTY_SLOT:
		return
	var pv := st.person(p)
	pv["fleet"] = k
	pv["stayPort"] = null
	pv["role"] = 1
	_launch_fleet(nat, k, p)

func _launch_fleet(n: int, k: int, p: int) -> void:
	var ci := st.country(n)
	var capital := int(ci.get("capitalPort", 0))
	var port := st.port(capital)
	var fl := st.fleet(k)
	var fai := ai if ai != null else Uw2FleetAI.new(st, rng)
	fai.cur_fleet = k
	fl["x"] = int(port.get("x", 0))
	fl["y"] = int(port.get("y", 0))
	fai.go_port(0, capital, fl)
	@warning_ignore("integer_division")
	fl["funds"] = rng.random(3) + int(int(ci.get("power", 0)) / 10) + 1
	fl["cargoGood"] = null
	fl["cargoAmt"] = 0
	for i in range(4):
		Uw2WorldHelpers.set_fleet_officer(fl, i, null)
	fl["homePort"] = capital
	fl["stayDays"] = rng.random(10) + 5
	fl["flags"] = Uw2Flags.FleetFlag["AT_SEA"] | Uw2Flags.FleetFlag["IN_PORT"] | Uw2Flags.FleetFlag["ARRIVED"]
	fl["admiral"] = p
	Uw2WorldHelpers.update_fleet_strength(fl)

func _new_person(p: int, nat: int, kind: int) -> void:
	var pv := st.person(p)
	var pool: Dictionary = Uw2FleetNames.FLEET_NAME_POOLS[clampi(nat, 0, Uw2FleetNames.FLEET_NAME_POOLS.size() - 1)]
	var givens: Array = pool["given"]
	var families: Array = pool["family"]
	for _attempt in range(512):
		var given := str(givens[rng.random(givens.size())]) if not givens.is_empty() else ""
		var family := str(families[rng.random(families.size())]) if not families.is_empty() else ""
		pv["givenName"] = given
		pv["familyName"] = family
		var dup := false
		for q in range(Uw2WorldHelpers.TOTAL_PERSONS):
			if q == p:
				continue
			var rv := st.person(q)
			if str(rv.get("familyName", "")) == family and str(rv.get("givenName", "")) == given:
				dup = true
				break
		if not dup:
			break
	pv["age"] = rng.random(16) + 20
	var stats: Array = pv.get("stats", [])
	while stats.size() < 8:
		stats.append(50)
	for i in range(8):
		stats[i] = rng.random(35) + 60
	pv["stats"] = stats
	var lo_nav := rng.random(5) + 8
	var v_nav := rng.random(4) + int(pv.get("navLevel", 0)) + 2
	pv["navLevel"] = mini(maxi(v_nav, lo_nav), 100)
	var lo_bat := rng.random(5) + 8
	var v_bat := rng.random(4) + int(pv.get("battleLevel", 0)) + 2
	pv["battleLevel"] = mini(maxi(v_bat, lo_bat), 100)
	pv["battleExp"] = 0
	pv["navExp"] = 0
	pv["role"] = 0
	pv["flags"] = (rng.random(16) << 4) + kind
	pv["skills"] = rng.random(16)
	pv["face"] = nat | Uw2Flags.PersonFace["ACTIVE"]
	pv["portrait"] = rng.random(Uw2Flags.Portrait["PARTS_MASK"]) | Uw2Flags.Portrait["COMPOSED"]

func _aid() -> void:
	var hd := st.get_hero_data()
	var standings: Array = hd.get("countryStanding", [])
	var rank := int(hd.get("rank", 0))
	for n in range(6):
		var ci := st.country(n)
		var s := int(standings[n]) if n < standings.size() else 100
		if s >= 130:
			var pw := rank * int(ci.get("power", 0))
			@warning_ignore("integer_division")
			ci["aidMoneyK"] = mini(int(ci.get("aidMoneyK", 0)) + int(pw / 3000), 100)
			@warning_ignore("integer_division")
			ci["aidExtra"] = mini(int(ci.get("aidExtra", 0)) + int(pw / 1000), 100)
			@warning_ignore("integer_division")
			var t := int(pw / 4000)
			ci["aidShipType"] = mini(t, 7)
			ci["aidShipCount"] = int(ci.get("aidShipCount", 0)) + mini(t, 10)
		elif s < 70:
			ci["aidMoneyK"] = 0
			ci["aidExtra"] = 0
			ci["aidShipType"] = Uw2Flags.EMPTY_SLOT
			ci["aidShipCount"] = 0

func _persons() -> void:
	for p in range(6, Uw2WorldHelpers.TOTAL_PERSONS):
		var pv := st.person(p)
		var f := int(pv.get("face", 0))
		if (f & Uw2Flags.PersonFace["ACTIVE"]) != 0:
			if (f & Uw2Flags.PersonFace["FIXED_PORT"]) == 0 and int(pv.get("fleet", Uw2Flags.PersonFleet["NONE"])) == Uw2Flags.PersonFleet["NONE"] and pv.get("stayPort", null) != null and rng.random(3) == 0:
				var v := rng.random(5) + int(pv["stayPort"]) - 2
				pv["stayPort"] = clampi(v, 0, 96)
		elif rng.random(3) == 0:
			var kind := rng.random(3)
			var nat := rng.random(6)
			_new_person(p, nat, kind)
			pv["stayPort"] = rng.random(42)
			pv["fleet"] = Uw2Flags.PersonFleet["NONE"]

# 对手 (主角 0..5 与人物 60) 追上主角的等级 (循环变量到 6 时改成 60, 但记录指针已指到第 6 号人物, 原版如此)
func _rivals() -> void:
	var hr := st.hero_person()
	var hero := st.hero_id()
	var hr_nav := int(hr.get("navLevel", 0))
	var hr_bat := int(hr.get("battleLevel", 0))
	for i in range(7):
		var rec := st.person(i)
		var person_id := 60 if i == 6 else i
		if person_id == hero:
			continue
		var rec_nav := int(rec.get("navLevel", 0))
		if hr_nav > rec_nav and rec_nav < 100:
			var r := rng.random(2)
			var d := mini(100 - rec_nav, hr_nav - rec_nav + r + 1)
			rec["navLevel"] = rec_nav + d
			_grow(person_id, d, 0)
		var rec_bat := int(rec.get("battleLevel", 0))
		if hr_bat > rec_bat and rec_bat < 100:
			var r := rng.random(2)
			@warning_ignore("integer_division")
			var d := mini(100 - rec_bat, int((hr_bat - rec_bat) / 2) + r + 1)
			rec["battleLevel"] = rec_bat + d
			_grow(person_id, d, 1)

func _grow(p: int, d: int, kind: int) -> void:
	var pv := st.person(p)
	var stats: Array = pv.get("stats", [])
	while stats.size() < 8:
		stats.append(50)
	var n := d
	while true:
		stats[0] = mini(rng.random(3) + int(stats[0]), 100)
		if kind != 0:
			stats[4] = mini(rng.random(5) + int(stats[4]), 100)
			stats[5] = mini(rng.random(5) + int(stats[5]), 100)
		else:
			stats[1] = mini(rng.random(5) + int(stats[1]), 100)
			stats[2] = mini(rng.random(5) + int(stats[2]), 100)
			stats[3] = mini(rng.random(5) + int(stats[3]), 100)
		n -= 1
		if n <= 0:
			break
	pv["stats"] = stats

func _upgrade() -> void:
	var hero := st.hero_id()
	var hero_fl_idx := int(st.hero_person().get("fleet", 0))
	var hf := st.fleet(hero_fl_idx)
	Uw2WorldHelpers.update_fleet_strength(hf)
	@warning_ignore("integer_division")
	var tier := int(int(st.get_hero_data().get("rank", 0)) / 5)
	var rival_classes := [0, 1, 2, 0, 0, 3]
	for p in range(Uw2WorldHelpers.TOTAL_PERSONS):
		var pv := st.person(p)
		var fk := int(pv.get("fleet", Uw2Flags.PersonFleet["NONE"]))
		if p == hero or (int(pv.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) == 0:
			continue
		if p >= 6:
			if (int(pv.get("flags", 0)) & 4) == 0 or int(pv.get("role", 0)) != 1:
				continue
			if fk < 60 and fk % 10 < 5:
				continue
		if fk >= Uw2WorldHelpers.TOTAL_FLEETS or fk == hero_fl_idx:
			continue
		var fl := st.fleet(fk)
		Uw2WorldHelpers.update_fleet_strength(fl)
		if int(fl.get("strength", 0)) >= int(hf.get("strength", 0)) and rng.random(3) == 0:
			continue
		var c := int(rival_classes[p]) if p < 6 else (2 if fk % 10 >= 7 else 1)
		var min_ship: int = Uw2Flags.EMPTY_SLOT
		var slot: int = Uw2Flags.EMPTY_SLOT
		for j in range(Uw2Flags.FLEET_SHIPS):
			var sv := Uw2WorldHelpers.fleet_ship_slot(fl, j)
			if not _present(sv):
				slot = j
				break
			var sv_ship := int(sv.get("ship", Uw2Flags.EMPTY_SLOT))
			if sv_ship < min_ship:
				min_ship = sv_ship
				slot = j
		if slot == Uw2Flags.EMPTY_SLOT:
			return # 原版直接结束整个函数
		var sv := Uw2WorldHelpers.fleet_ship_slot(fl, slot)
		var up_row: Array = Uw2FleetTables.RIVAL_SHIP_UPGRADES[c] if c >= 0 and c < Uw2FleetTables.RIVAL_SHIP_UPGRADES.size() else []
		sv["ship"] = int(up_row[tier & 7]) if (tier & 7) < up_row.size() else 49
		_init_slot(1, sv)
		Uw2WorldHelpers.update_fleet_strength(fl)

func _salary() -> Dictionary:
	var total := 0
	for i in range(Uw2Flags.PARTY_SLOTS):
		if st.party_crew(i) != null:
			total += Uw2WorldHelpers.get_party_salary_unit(st, i)
	total *= 10
	var gold := int(st.get_global("money", 0))
	var paid := true
	var msg_id := 0x23E
	if total != 0 and total > gold:
		paid = false
		msg_id = 0x23C
		for i in range(Uw2Flags.PARTY_SLOTS):
			var n: Variant = st.party_crew(i)
			if n != null:
				var pv := st.person(int(n))
				pv["face"] = int(pv.get("face", 0)) | Uw2Flags.PersonFace["UNPAID"]
	else:
		Uw2WorldHelpers.set_hero_money(st, gold - total)

	var h1c := int(st.hero_person().get("stats", [50])[0])
	for i in range(Uw2Flags.PARTY_SLOTS):
		var n: Variant = st.party_crew(i)
		if n == null:
			continue
		var pv := st.person(int(n))
		var stats: Array = pv.get("stats", [])
		var mx := 0
		for j in range(mini(8, stats.size())):
			mx = maxi(mx, int(stats[j]))
		var loy := int(pv.get("loyalty", 50))
		if loy >= 100:
			continue
		var v := loy + Uw2WorldHelpers.get_party_salary_unit(st, i) * 2 - mx + h1c
		pv["loyalty"] = clampi(v, 0, 100)

	if (int(st.get_global("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) == 0 and total != 0 and st.get_global("port", null) == null:
		var sp_id := Uw2WorldHelpers.pick_crew_speaker(st, [4, 3, 5, 2, 6])
		if sp_id < 0 or sp_id >= Uw2WorldHelpers.TOTAL_PERSONS:
			sp_id = st.hero_id()
		var sp_p := st.person(sp_id)
		var g_nm := Uw2TextUtil.clean_text(str(sp_p.get("givenName", "")))
		var f_nm := Uw2TextUtil.clean_text(str(sp_p.get("familyName", "")))
		var sp_name := ("%s·%s" % [g_nm, f_nm]) if (not g_nm.is_empty() and not f_nm.is_empty()) else (g_nm if not g_nm.is_empty() else "会计")
		var txt := (msgs.message_string(msg_id, [total]).strip_edges()) if msgs != null else ""
		if txt.is_empty():
			txt = ("船长，支付了%d枚金币作为大家的工资。" % total) if paid else "船长，支付不起大家的工资了。"
		return {
			"tone": "info" if paid else "danger",
			"title": "月度发薪" if paid else "军饷告急",
			"speaker": sp_name,
			"speakerId": sp_id,
			"badge": ("-%s 金币" % Uw2WorkbenchShell.fmt_num(total)) if paid else "余额不足",
			"text": txt,
			"paid": paid,
			"amount": total,
			"duration": 4.6 if paid else 6.8,
		}
	return {}

static func finish_load(st_v: Uw2GameState) -> void:
	##
	if st_v == null:
		return
	Uw2StoryCrew.complete_pending_story_crew(st_v)
	Uw2WorldHelpers.fill_missing_fleet_strengths(st_v)
	var g := st_v.globals()
	g["dailyFlags"] = int(g.get("dailyFlags", 0)) & ~Uw2Flags.DailyFlag["SLEPT_AT_INN"]
	var opt := int(g.get("options", 0))
	var scen := int(Uw2Flags.OptionFlag["SCENARIO"])
	var end_rdy := int(Uw2Flags.OptionFlag["ENDING_READY"])
	if (opt & (scen | end_rdy)) == 0:
		g["heroChap"] = Uw2Flags.EMPTY_SLOT
		g["heroSec"] = 0
	elif (opt & end_rdy) != 0:
		opt |= scen
	g["options"] = opt
