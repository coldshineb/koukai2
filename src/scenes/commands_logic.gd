class_name Uw2CommandsLogic
extends RefCounted
## Global HUD commands logic: Info, Fleet Management, Belongings, Lord, Survey/Medicine use.
## Matches {fleet.

var b: Uw2BuildingsLogic
var st: Uw2GameState
var rt: Dictionary
var msg: Uw2Messages
var art: Uw2ArtRegistry
var gaiden_assets: Uw2GaidenAssets
var rng: Uw2Rng
var posts: Array = [null, null, null]

func _init(p_b: Uw2BuildingsLogic) -> void:
	b = p_b
	st = b.st
	rt = b.rt
	msg = b.msg
	art = b.art
	gaiden_assets = b.gaiden_assets
	rng = b.rng

func best_port(g: int) -> int:
	var cats := Uw2PortRules.GOODS_CATEGORY_ENDS
	var cat := 0
	while cat < 10 and not (int(cats[cat]) > g):
		cat += 1
	if cat >= 10:
		cat = 0
	var best := 0
	var port_id := 0
	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		var r := st.port(p)
		var eco := st.get_port_economy(p)
		var prices: Array = eco.get("prices", [])
		var pr := (int(prices[cat]) if cat < prices.size() else 50) + 50
		var spec: Variant = eco.get("specialtyGood", null)
		var v := 0
		if spec != null and int(spec) == g:
			@warning_ignore("integer_division")
			v = int(pr * int(eco.get("specialtyBase", 0)) / 200)
		else:
			var sb: Array = st.region_price(int(eco.get("priceRegion", 0))).get("sellBase", [])
			var sbase := int(sb[g]) if g < sb.size() else 0
			@warning_ignore("integer_division")
			v = int(pr * sbase / 100)
		if v > best and (int(r.get("region", 0)) & Uw2Flags.PortRegion["VISITED"]) != 0:
			best = v
			port_id = p
	return port_id

## Unit sell price of good `g` at port `p` using the same formula as the market / best_port.
func good_sell_price_at(g: int, p: int) -> int:
	var cats := Uw2PortRules.GOODS_CATEGORY_ENDS
	var cat := 0
	while cat < 10 and not (int(cats[cat]) > g):
		cat += 1
	if cat >= 10:
		cat = 0
	var eco := st.get_port_economy(p)
	var prices: Array = eco.get("prices", [])
	var pr := (int(prices[cat]) if cat < prices.size() else 50) + 50
	var spec: Variant = eco.get("specialtyGood", null)
	if spec != null and int(spec) == g:
		@warning_ignore("integer_division")
		return int(pr * int(eco.get("specialtyBase", 0)) / 200)
	var sb: Array = st.region_price(int(eco.get("priceRegion", 0))).get("sellBase", [])
	var sbase := int(sb[g]) if g < sb.size() else 0
	@warning_ignore("integer_division")
	return int(pr * sbase / 100)

## "Cargo price table": every good carried by the fleet, with the best visited port to sell it at
## and the coin the whole stock would fetch there. Sorted by total value (highest first).
## Independent of the accounting skill: this is a convenience table, not a crew remark.
func cargo_price_table() -> Array[Dictionary]:
	var totals := {}
	var order: Array[int] = []
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.hero_or_dock_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var cg: Array = st.crew_slot(i).get("cargoGoods", [])
		var ca: Array = st.crew_slot(i).get("cargoAmts", [])
		for j in range(mini(Uw2Flags.CARGO_SLOTS, cg.size())):
			if cg[j] == null:
				continue
			var g := int(cg[j])
			var amt := int(ca[j]) if j < ca.size() else 0
			if amt <= 0:
				continue
			if not totals.has(g):
				totals[g] = 0
				order.append(g)
			totals[g] = int(totals[g]) + amt
	var out: Array[Dictionary] = []
	for g in order:
		var amt := int(totals[g])
		var bp := -1
		var bp_price := 0
		for p in range(Uw2WorldHelpers.NORMAL_PORTS):
			if (int(st.port(p).get("region", 0)) & Uw2Flags.PortRegion["VISITED"]) == 0:
				continue
			var v := good_sell_price_at(g, p)
			if v > bp_price:
				bp_price = v
				bp = p
		out.append({
			"good": g, "amount": amt,
			"port": bp, "port_name": Uw2TextUtil.clean_text(str(st.port(bp).get("name", ""))) if bp >= 0 else "",
			"unit": bp_price, "total": bp_price * amt,
			"specialty": bp >= 0 and st.get_port_economy(bp).get("specialtyGood", null) != null and int(st.get_port_economy(bp).get("specialtyGood", -1)) == g,
		})
	out.sort_custom(func(x: Dictionary, y: Dictionary) -> bool: return int(x["total"]) > int(y["total"]))
	return out

func set_captain(slot: int, p: int) -> void:
	var cs := st.crew_slot(slot)
	var old_cap := int(cs.get("captain", Uw2Flags.EMPTY_SLOT))
	var old_p := st.person(old_cap)
	var new_p := st.person(p)
	var other := Uw2WorldHelpers.captain_slot(st, p)
	if other >= 0:
		st.crew_slot(other)["captain"] = old_cap
	else:
		if int(old_p.get("role", 6)) != 1:
			old_p["role"] = 6
		if int(new_p.get("role", 6)) != 1:
			new_p["role"] = 2
	cs["captain"] = p

func scan_posts() -> Array:
	var out := [Uw2Flags.EMPTY_SLOT, Uw2Flags.EMPTY_SLOT, Uw2Flags.EMPTY_SLOT]
	for i in range(Uw2Flags.PARTY_SLOTS):
		var pid_v: Variant = st.party_crew(i)
		if pid_v == null:
			continue
		var r := int(st.person(int(pid_v)).get("role", 6))
		if r >= 3 and r <= 5:
			out[r - 3] = int(pid_v)
	posts = out
	return out

func assign_post(k: int, p: int) -> Dictionary:
	var roles := Uw2NameItems.crew_role_items()
	var person := st.person(p)
	var r := int(person.get("role", 6))
	if r == 2:
		return {"ok": false, "text": b.cap_msg(Uw2MessageId.CAPTAIN_CANNOT_CHANGE_ROLE, [str(person.get("givenName", "")), str(roles[3 + k])])}
	if r >= 3 and r <= 5:
		posts[r - 3] = null
	var cur: Variant = posts[k] if k < 3 else null
	if cur != null and int(cur) < Uw2WorldHelpers.TOTAL_PERSONS:
		st.person(int(cur))["role"] = 6
	person["role"] = k + 3
	if k < 3:
		posts[k] = p
	return {"ok": true, "text": b.cap_msg(Uw2MessageId.ASSIGN_CREW_ROLE, [str(person.get("givenName", "")), str(roles[int(person["role"])])])}

func ratio_step(r: int, t: Array[int]) -> void:
	if (r & 1) != 0:
		if t[0] < 100:
			t[0] += 1
			if t[1] > 0:
				t[1] -= 1
			else:
				t[2] -= 1
	elif t[0] > 0:
		t[0] -= 1
		t[1] += 1

func step_ship_ratio(slot: int, r: int, times: int = 1) -> void:
	var cs := st.crew_slot(slot)
	for _k in range(times):
		var a := int(cs.get("navRatio", 25))
		var b9 := int(cs.get("lookRatio", 50))
		var rest := 100 - a - b9
		if r <= 1:
			var t: Array[int] = [b9, a, rest]
			ratio_step(r, t)
			cs["navRatio"] = t[1]
			cs["lookRatio"] = t[0]
		elif r <= 3:
			var t: Array[int] = [a, rest, b9]
			ratio_step(r, t)
			cs["navRatio"] = t[0]
			cs["lookRatio"] = t[2]
		else:
			var t: Array[int] = [rest, b9, a]
			ratio_step(r, t)
			cs["navRatio"] = t[2]
			cs["lookRatio"] = t[1]

func fm_apply(old_arr: Array[int], nw_arr: Array[int]) -> void:
	for i in range(10):
		if nw_arr[i] == Uw2Flags.EMPTY_SLOT or nw_arr[i] == old_arr[i]:
			continue
		b.swap_slots(old_arr[i], nw_arr[i])
		for j in range(10):
			if nw_arr[j] == old_arr[i]:
				nw_arr[j] = nw_arr[i]
				nw_arr[i] = old_arr[i]
				break
	b.compact_slots()

func set_water_ration(pct: int) -> void:
	st.party()["waterRation"] = clampi(pct, 0, 100)

func set_food_ration(pct: int) -> void:
	st.party()["foodRation"] = clampi(pct, 0, 100)

func order_summary() -> Dictionary:
	var g := st.globals()
	var at_sea := g.get("port", null) == null
	var water_pct := int(st.party().get("waterRation", 100))
	var food_pct := int(st.party().get("foodRation", 100))
	var landed := (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0
	var ship_count := 0
	var total_crew := 0
	var water_raw := 0
	var food_raw := 0
	var daily_water := 0.0
	var daily_food := 0.0
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.hero_or_dock_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		ship_count += 1
		var crew := int(sv.get("crew", 0))
		total_crew += crew
		var cs := st.crew_slot(i)
		water_raw += int(cs.get("water", 0))
		food_raw += int(cs.get("food", 0))
		daily_water += Uw2FleetRules.daily_supply_cost(crew, water_pct, landed)
		daily_food += Uw2FleetRules.daily_supply_cost(crew, food_pct, landed)
	return {
		"atSea": at_sea,
		"shipCount": ship_count,
		"crewCount": Uw2WorldHelpers.party_members(st).size(),
		"waterPct": water_pct,
		"foodPct": food_pct,
		"waterRaw": water_raw,
		"foodRaw": food_raw,
		"totalCrew": total_crew,
		"waterDays": int(floorf(float(water_raw) / daily_water)) if daily_water > 0.0 else 0,
		"foodDays": int(floorf(float(food_raw) / daily_food)) if daily_food > 0.0 else 0,
	}

func wage_terms(p: int) -> Dictionary:
	var idx := -1
	for i in range(Uw2Flags.PARTY_SLOTS):
		var pid: Variant = st.party_crew(i)
		if pid != null and int(pid) == p:
			idx = i
			break
	var person := st.person(p)
	var locked := idx < 0 or p == st.hero_id() or int(person.get("loyalty", 0)) >= 80
	return {
		"idx": idx,
		"person": person,
		"current": 10 * Uw2WorldHelpers.get_party_salary_unit(st, idx),
		"max": 2000,
		"locked": locked,
	}

func apply_wage(terms: Dictionary, value: int) -> bool:
	var person: Dictionary = terms["person"]
	var offer: Variant = Uw2Economy.calc_wage_raise(int(terms["current"]), float(value), 2000, int(person.get("loyalty", 0)))
	if offer == null:
		return false
	Uw2WorldHelpers.set_party_salary_unit(st, int(terms["idx"]), int(offer["units"]))
	person["loyalty"] = int(offer["loyalty"])
	return true

func wage_prompt_text(p: int) -> String:
	var order := [4, 3, 5, 2, 6]
	var who := Uw2Flags.EMPTY_SLOT
	for role in order:
		var found := false
		for i in range(Uw2Flags.PARTY_SLOTS):
			var n: Variant = st.party_crew(i)
			if n == null:
				continue
			who = int(n)
			if int(st.person(who).get("role", 6)) == role:
				found = true
				break
		if found:
			break
	return b.cap_msg(Uw2MessageId.ASK_SALARY) if who == p else b.cap_msg(Uw2MessageId.ASK_NAMED_SALARY, [str(st.person(p).get("givenName", ""))])

func crew_role_label(p: int) -> String:
	var r := int(st.person(p).get("role", 6))
	var roles := Uw2NameItems.crew_role_items()
	return Uw2TextUtil.clean_text(str(roles[r])) if r >= 0 and r < roles.size() else ""

func known_discoveries() -> Array[int]:
	var out: Array[int] = []
	for i in range(Uw2WorldHelpers.TOTAL_DISCOVERIES):
		var f := int(st.discovery(i).get("flags", 0))
		if (f & Uw2Flags.DiscoveryFlag["FOUND"]) == 0 and (f & Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"]) != 0 and (f & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0:
			out.append(i)
	return out

func ship_info(slot: int) -> Dictionary:
	var sv := Uw2WorldHelpers.hero_ship_slot(st, slot)
	var cs := st.crew_slot(slot)
	var cap := st.person(int(cs.get("captain", st.hero_id())))
	var ship := st.ship(int(sv.get("ship", 0)))
	var tid := int(ship.get("type", 0)) if ship.get("type", null) != null else 0
	var tr := st.ship_type(tid)
	var tmpl := st.ship(tid + Uw2WorldHelpers.TOTAL_SHIPS)
	@warning_ignore("integer_division")
	var sup := [int(int(cs.get("water", 0)) / 10), int(int(cs.get("food", 0)) / 10), int(cs.get("material", 0)), int(cs.get("ammo", 0))]
	var load_tot := b.load_total(slot)
	var cur := [int(sv.get("durability", 0)), int(sv.get("turn", 0)), int(sv.get("propulsion", 0)), int(sv.get("crew", 0)), int(cs.get("morale", 0)), b.cargo_used(slot), load_tot]
	var max_v := [int(sv.get("maxDurability", 100)), int(tr.get("turn", 100)), int(tr.get("propulsion", 100)), int(ship.get("maxCrew", 100)), 100, int(ship.get("maxCargo", 100)), int(tr.get("capacity", 100))]
	var s0 := int(sv.get("crew", 0))
	@warning_ignore("integer_division")
	var a := int((int(cs.get("lookRatio", 50)) * s0) / 100)
	@warning_ignore("integer_division")
	var bb := int((int(cs.get("navRatio", 25)) * s0) / 100)
	var cap_w := maxi(1, int(max_v[6]))
	@warning_ignore("integer_division")
	var pct := int((100 * int(cur[6])) / cap_w)
	var cannon_idx := int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]
	var gun_weight := Uw2PortRules.cannon_weight(cannon_idx, st.is_gaiden) * int(sv.get("guns", 0)) if cannon_idx != 0 else 0
	var deck_crew := s0 - a - bb
	var speed_kt := (b.ship_speed(slot) + 1) >> 1
	var cannons := Uw2NameItems.cannon_items(st.is_gaiden)
	var lab := Uw2MenuItems.get_menu(Uw2Flags.MenuId["SHIP_STAT_LABELS"])
	var bars := []
	for i in range(mini(7, lab.size())):
		bars.append({"label": Uw2TextUtil.clean_text(str(lab[i])), "cur": cur[i], "max": max_v[i]})
	return {
		"typeId": tid,
		"figureheadId": int(cs.get("figurehead", 0)),
		"supplies": sup,
		"meta": {
			"shipTitle": b.cap_msg(Uw2MessageId.SHIP_INFO_NAME, [str(ship.get("name", ""))]),
			"shipClass": Uw2TextUtil.clean_text(str(tmpl.get("name", ""))),
			"captainName": Uw2TextUtil.clean_text(str(cap.get("givenName", ""))),
			"cannonName": Uw2TextUtil.clean_text(str(cannons[cannon_idx])),
			"hasCannon": cannon_idx != 0,
			"guns": int(sv.get("guns", 0)),
			"maxGuns": int(ship.get("maxGuns", 0)),
			"gunWeight": gun_weight,
			"driveCrew": a,
			"watchCrew": bb,
			"deckCrew": deck_crew,
			"curCrew": s0,
			"minCrew": int(tr.get("minCrew", 0)),
			"loadPct": pct,
			"speedKt": speed_kt,
		},
		"bars": bars,
	}

func person_info(n: int, mode: int = 1) -> Dictionary:
	var g := st.globals()
	var p := st.person(n)
	var hd := st.get_hero_data()
	var is_hero := n == st.hero_id()
	var si7 := -1
	var ship_r := {}
	if mode != 0:
		var found := false
		for i in range(Uw2Flags.FLEET_SHIPS):
			var sv := Uw2WorldHelpers.hero_ship_slot(st, i)
			if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
				continue
			var cap_id := int(st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT))
			if cap_id == n:
				found = true
				si7 = i
			if not found and cap_id == st.hero_id():
				si7 = i
		if si7 >= 0:
			ship_r = st.ship(int(Uw2WorldHelpers.hero_ship_slot(st, si7).get("ship", 0)))
	var full_name := b.cap_msg(Uw2MessageId.PERSON_INFO_FULL_NAME, [str(p.get("givenName", "")), str(p.get("familyName", ""))])
	var roles := Uw2NameItems.crew_role_items()
	var role := int(p.get("role", 6))
	var role_label := Uw2TextUtil.clean_text(str(roles[role])) if (mode != 0 and role < roles.size()) else ""
	var ship_label := b.cap_msg(Uw2MessageId.SHIP_INFO_NAME, [str(ship_r.get("name", ""))]) if (mode != 0 and not ship_r.is_empty()) else ""
	var title_label := ""
	var title_value := ""
	var salary: Variant = null
	if mode != 0:
		if is_hero:
			var ti := int(hd.get("rank", 0))
			if st.is_gaiden and st.hero_id() == 1:
				var pr := ["见习海盗", "战士", "猛士", "英雄"]
				title_label = "海盗等级"
				title_value = pr[clampi(ti, 0, 3)]
			else:
				title_label = b.cap_msg(Uw2MessageId.PERSON_INFO_RANK).rstrip("/／:： ").strip_edges()
				if title_label.is_empty(): title_label = "爵位"
				if ti != 0:
					var arr := Uw2NameCatalog.OTTOMAN_TITLES if st.hero_id() == 5 else Uw2NameCatalog.TITLES
					title_value = arr[ti] if ti < arr.size() else ""
				else:
					title_value = b.cap_msg(Uw2MessageId.PERSON_INFO_NO_RANK).strip_edges()
					if title_value.is_empty(): title_value = "无"
		else:
			for i in range(Uw2Flags.PARTY_SLOTS):
				if st.party_crew(i) != null and int(st.party_crew(i)) == n:
					salary = 10 * Uw2WorldHelpers.get_party_salary_unit(st, i)
					break
	var stats := []
	var p_stats: Array = p.get("stats", [])
	for i in range(mini(7, Uw2NameCatalog.STATS.size())):
		stats.append({"label": Uw2NameCatalog.STATS[i], "val": int(p_stats[i]) if i < p_stats.size() else 0})
	var skill_items := []
	var sk := int(p.get("skills", 0))
	for i in range(Uw2NameCatalog.SKILLS.size()):
		skill_items.append({"label": Uw2NameCatalog.SKILLS[i], "owned": (sk & (Uw2Flags.SkillFlag["SURVEY"] >> i)) != 0})
	return {
		"portraitData": Uw2WorldHelpers.person_portrait(p),
		"personId": n,
		"stats": stats,
		"meta": {
			"isHero": is_hero,
			"mode": mode != 0,
			"fullName": full_name,
			"age": int(p.get("age", 20)),
			"shipName": ship_label,
			"roleLabel": role_label,
			"titleLabel": title_label,
			"titleValue": title_value,
			"salary": salary,
			"loyalty": int(p.get("loyalty", 0)),
			"navLevel": int(p.get("navLevel", 1)),
			"navExp": int(p.get("navExp", 0)),
			"battleLevel": int(p.get("battleLevel", 1)),
			"battleExp": int(p.get("battleExp", 0)),
			"nation": b.nation_name(int(p.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]),
			"skills": skill_items,
		},
	}

func toggle_equip_direct(it: int) -> Dictionary:
	var item := st.get_item(it)
	var kf := int(item.get("kindFlags", 0))
	var t := kf & Uw2Flags.ItemFlag["KIND_MASK"]
	var is_disguise := st.is_gaiden and it == 99
	if t >= Uw2Flags.ItemKind["SURVEY"] and not is_disguise:
		return {"changed": false, "text": Uw2PortRules.COMMAND_TEXT["noEquip"]}
	if (kf & Uw2Flags.ItemFlag["EQUIPPED"]) != 0:
		item["kindFlags"] = kf & ~Uw2Flags.ItemFlag["EQUIPPED"]
		return {"changed": true, "equipped": false, "text": Uw2PortRules.COMMAND_TEXT["unequip"]}
	var cat_fn := func(id: int, k: int) -> int:
		if st.is_gaiden and id == 99: return 3
		if k <= 3: return 0
		if k <= 5: return 1
		if k == 6: return 2
		return -1
	var slots := [-1, -1, -1, -1]
	for i in range(Uw2Flags.INV_SLOTS):
		var x: Variant = st.inventory(i)
		if x == null: continue
		var xid := int(x)
		var q := st.get_item(xid)
		var qkf := int(q.get("kindFlags", 0))
		if (qkf & Uw2Flags.ItemFlag["EQUIPPED"]) == 0: continue
		q["kindFlags"] = qkf & ~Uw2Flags.ItemFlag["EQUIPPED"]
		var k := int(cat_fn.call(xid, qkf & Uw2Flags.ItemFlag["KIND_MASK"]))
		if k >= 0: slots[k] = xid
	var tk := int(cat_fn.call(it, t))
	if tk >= 0:
		slots[tk] = it
	for xid in slots:
		if xid >= 0:
			var qi := st.get_item(xid)
			qi["kindFlags"] = int(qi.get("kindFlags", 0)) | Uw2Flags.ItemFlag["EQUIPPED"]
	return {"changed": true, "equipped": true, "text": Uw2PortRules.COMMAND_TEXT["equipped"]}

func find_best_survey_item() -> Dictionary:
	var best_id := -1
	var best_pow := 999999
	var best_name := ""
	for i in range(Uw2Flags.INV_SLOTS):
		var v: Variant = st.inventory(i)
		if v == null:
			continue
		var iid := int(v)
		var it := st.get_item(iid)
		if (int(it.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]) != Uw2Flags.ItemKind["SURVEY"]:
			continue
		var pw := int(it.get("power", 999))
		if best_id < 0 or pw < best_pow:
			best_id = iid
			best_pow = pw
			best_name = Uw2TextUtil.clean_text(str(it.get("name", "")))
	if best_id < 0:
		return {}
	return {"itemId": best_id, "name": best_name}

func cant_use_text(t: int) -> String:
	var prefix := str(Uw2PortRules.COMMAND_TEXT["kThing"])
	if t <= 3:
		prefix = str(Uw2PortRules.COMMAND_TEXT["kWeapon"])
	elif t == 4:
		prefix = str(Uw2PortRules.COMMAND_TEXT["kShield"])
	elif t == 5:
		prefix = str(Uw2PortRules.COMMAND_TEXT["kDefense"]) + str(Uw2PortRules.COMMAND_TEXT["kWeapon"])
	elif t == 6:
		prefix = str(Uw2PortRules.COMMAND_TEXT["kArmor"])
	return prefix + str(Uw2PortRules.COMMAND_TEXT["cantUse"])

func hero_has_survey_skill() -> bool:
	return (int(st.hero_person().get("skills", 0)) & int(Uw2Flags.SkillFlag["SURVEY"])) != 0

func survey_with_person(it: int, surveyor_pid: int) -> Dictionary:
	## (explicit surveyor skill check & speaker).
	var item := st.get_item(it)
	var g := st.globals()
	if g.get("port", null) != null:
		return {"speaker_id": -1, "text": b.cap_msg(Uw2MessageId.SURVEY_REQUIRES_SHIP)}
	var pid := surveyor_pid if (surveyor_pid >= 0 and surveyor_pid < Uw2WorldHelpers.TOTAL_PERSONS) else st.hero_id()
	var sp := st.person(pid)
	var skilled := (int(sp.get("skills", 0)) & int(Uw2Flags.SkillFlag["SURVEY"])) != 0
	var err := 0
	var lead := ""
	if not skilled:
		if pid == st.hero_id():
			if (int(sp.get("face", 0)) & int(Uw2Flags.PersonFace["FEMALE"])) != 0:
				lead = b.cap_msg(Uw2MessageId.INEXPERIENCED_SURVEYOR) + b.cap_msg(Uw2MessageId.SURVEY_RESULT_CONFIDENT) + "\n"
			else:
				lead = b.cap_msg(Uw2MessageId.HERO_INEXPERIENCED_SURVEYOR) + b.cap_msg(Uw2MessageId.SURVEY_RESULT_UNCERTAIN) + "\n"
		else:
			lead = b.cap_msg(Uw2MessageId.INEXPERIENCED_SURVEYOR) + b.cap_msg(Uw2MessageId.SURVEY_RESULT_UNCERTAIN) + "\n"
		err = rng.random(100) + 1
	var fl := Uw2WorldHelpers.hero_fleet(st)
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var prec := maxi(1, int(item.get("power", 1)))
	var lon_off := (fx + (Uw2PortRules.SEA_WORLD_W - Uw2PortRules.GREENWICH_X)) % Uw2PortRules.SEA_WORLD_W
	var lon_msg := 0x80
	var lat_off := Uw2PortRules.EQUATOR_Y - fy
	if lon_off > int(Uw2PortRules.SEA_WORLD_W / 2):
		lon_msg = 0x81
		lon_off = Uw2PortRules.SEA_WORLD_W - lon_off
	@warning_ignore("integer_division")
	var lon := int(lon_off / (prec * 6)) * prec
	@warning_ignore("integer_division")
	var lat_v := int((absi(lat_off) << 3) / (prec * 57)) * prec
	var coords_text := b.cap_msg(0x7E if lat_off >= 0 else 0x7F, [err + lat_v]) + b.cap_msg(lon_msg, [err + lon])
	return {
		"speaker_id": pid,
		"lead_text": lead.strip_edges(),
		"coords_text": coords_text,
		"text": lead + coords_text,
	}

func use_belongings_item(it: int, surveyor_pid: int = -1) -> String:
	var item := st.get_item(it)
	var t := int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
	var g := st.globals()
	match t:
		Uw2Flags.ItemKind["SURVEY"]:
			if surveyor_pid >= 0:
				return str(survey_with_person(it, surveyor_pid).get("text", ""))
			if g.get("port", null) != null:
				return b.cap_msg(Uw2MessageId.SURVEY_REQUIRES_SHIP)
			var pick_pid := st.hero_id()
			if not hero_has_survey_skill():
				for pid_v in Uw2WorldHelpers.party_members(st):
					if (int(st.person(int(pid_v)).get("skills", 0)) & int(Uw2Flags.SkillFlag["SURVEY"])) != 0:
						pick_pid = int(pid_v)
						break
			return str(survey_with_person(it, pick_pid).get("text", ""))
		Uw2Flags.ItemKind["SUNDRY"]:
			var k := it - 0x17
			if k < 0 or k > 5:
				return cant_use_text(8)
			if k == 0:
				var tm := int(g.get("time", 12))
				@warning_ignore("integer_division")
				var h_str := str(Uw2PortRules.COMMAND_TEXT["hour"]) % int(tm / 3)
				var m_str := "" if (tm % 3) == 0 else (str(Uw2PortRules.COMMAND_TEXT["minute"]) % ((tm % 3) * 2))
				return h_str + m_str
			return str(Uw2PortRules.COMMAND_TEXT["meow"] if k == 2 else Uw2PortRules.COMMAND_TEXT["farSight"])
		Uw2Flags.ItemKind["CONSUMABLE"]:
			var w := int(g.get("weather", 0))
			if it == Uw2Flags.ItemId["RAT_POISON"]:
				_consume_one(it)
				if (w & Uw2Flags.Weather["RATS"]) == Uw2Flags.Weather["RATS"]:
					g["weather"] = w & ~Uw2Flags.Weather["RATS"]
					return str(Uw2PortRules.COMMAND_TEXT["ratGone"])
				return str(Uw2PortRules.COMMAND_TEXT["noTrouble"])
			elif it == Uw2Flags.ItemId["STORM_CHARM"]:
				g["stormCooldown"] = rng.random(6) + 10
				_consume_one(it)
				if (w & Uw2Flags.Weather["KIND_MASK"]) == 1:
					g["weather"] = w & ~Uw2Flags.Weather["KIND_MASK"]
					if b.port_scene != null and b.port_scene.audio != null:
						b.port_scene.audio.sfx_off()
					var tm := int(g.get("time", 12))
					return str(Uw2PortRules.COMMAND_TEXT["stormDay"] if (tm >= 12 and tm < 60) else Uw2PortRules.COMMAND_TEXT["stormNight"])
				return str(Uw2PortRules.COMMAND_TEXT["noTrouble2"])
			elif it == Uw2Flags.ItemId["LIME_JUICE"]:
				_consume_one(it)
				if (w & Uw2Flags.Weather["SCURVY"]) == Uw2Flags.Weather["SCURVY"]:
					g["weather"] = w & ~Uw2Flags.Weather["SCURVY"]
					return str(Uw2PortRules.COMMAND_TEXT["scurvyCured"])
				return str(Uw2PortRules.COMMAND_TEXT["good"])
			return cant_use_text(t)
		Uw2Flags.ItemKind["TREASURE_MAP"]:
			var dx := 0
			var dy := 0
			if st.is_gaiden and it == 87:
				var bergen := st.port(41)
				dx = int(bergen.get("x", 0))
				dy = int(bergen.get("y", 0))
			else:
				var d_idx := int(item.get("power", 0))
				var d := st.discovery(d_idx)
				dx = int(d.get("x", 0))
				dy = int(d.get("y", 0))
			var lon_off := (dx + (Uw2PortRules.SEA_WORLD_W - Uw2PortRules.GREENWICH_X)) % Uw2PortRules.SEA_WORLD_W
			var lat_off := Uw2PortRules.EQUATOR_Y - dy
			var ew := 0x80
			if lon_off > int(Uw2PortRules.SEA_WORLD_W / 2):
				ew = 0x81
				lon_off = Uw2PortRules.SEA_WORLD_W - lon_off
			var ns := 0x7E if lat_off >= 0 else 0x7F
			@warning_ignore("integer_division")
			var lat_deg := int((absi(lat_off) << 3) / 0x39)
			@warning_ignore("integer_division")
			var lon_deg := int(lon_off / 6)
			return "%s%s%s%s" % [b.cap_msg(Uw2MessageId.TREASURE_MAP_LOCATION_PREFIX), b.cap_msg(ns, [lat_deg]), b.cap_msg(ew, [lon_deg]), b.cap_msg(Uw2MessageId.TREASURE_MAP_LOCATION_SUFFIX)]
	return cant_use_text(t)

func _consume_one(it: int) -> void:
	for i in range(Uw2Flags.INV_SLOTS):
		if st.inventory(i) != null and int(st.inventory(i)) == it:
			st.set_inventory(i, null)
			break
