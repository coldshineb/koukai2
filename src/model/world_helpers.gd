class_name Uw2WorldHelpers
extends RefCounted
## Composite world helpers

const NORMAL_PORTS := 100
const TOTAL_PORTS := 130
const MAP_DISCOVERIES := 98
const TOTAL_DISCOVERIES := 100
const TOTAL_ITEMS := 100
const TOTAL_FLEETS := 70
const TOTAL_PERSONS := 120
const TOTAL_COUNTRIES := 6
const TOTAL_SHIP_TYPES := 25
const TOTAL_DOCK_SLOTS := 30
const TOTAL_SHIPS := 40
const PERSONAL_SHIP_RECORDS := Uw2Flags.FLEET_SHIPS + TOTAL_DOCK_SLOTS

static func hero_fleet(st: Uw2GameState) -> Dictionary:
	var fl_idx := int(st.hero_person().get("fleet", 0))
	return st.fleet(fl_idx)

static func person_full_name(p: Dictionary, fallback: String = "") -> String:
	var g := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
	var f := Uw2TextUtil.clean_text(str(p.get("familyName", "")))
	if not g.is_empty() and not f.is_empty():
		return "%s·%s" % [g, f]
	var nm := g if not g.is_empty() else f
	return nm if not nm.is_empty() else fallback

static func person_full_name_by_id(st: Uw2GameState, pid: int, fallback: String = "") -> String:
	if st == null or pid < 0 or pid >= TOTAL_PERSONS:
		return fallback
	var nm := person_full_name(st.person(pid))
	return nm if not nm.is_empty() else fallback

## 外传米兰达是否已装备「伊斯兰女装」(#99) 进行奥斯曼伪装。
static func is_miranda_ottoman_disguised(st: Uw2GameState) -> bool:
	return st != null and st.is_gaiden and int(st.get_global("hero", 0)) == 0 and (int(st.get_item(99).get("kindFlags", 0)) & int(Uw2Flags.ItemFlag["EQUIPPED"])) != 0

static func hero_ship_slot(st: Uw2GameState, slot: int) -> Dictionary:
	var fl := hero_fleet(st)
	var ships: Array = fl.get("ships", [])
	return ships[slot] if slot >= 0 and slot < ships.size() else {}

static func hero_or_dock_slot(st: Uw2GameState, slot: int) -> Dictionary:
	if slot < Uw2Flags.FLEET_SHIPS:
		return hero_ship_slot(st, slot)
	var dock: Array = st.tables().get("dockSlots", [])
	var idx := slot - Uw2Flags.FLEET_SHIPS
	return dock[idx] if idx >= 0 and idx < dock.size() else {}

static func fleet_strength(fl: Dictionary) -> int:
	var sum := 0
	var ships: Array = fl.get("ships", [])
	for i in range(mini(Uw2Flags.FLEET_SHIPS, ships.size())):
		var sv: Dictionary = ships[i]
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			sum += int(sv.get("durability", 0))
	@warning_ignore("integer_division")
	return int((sum + 4) / 5)

static func update_fleet_strength(fl: Dictionary) -> void:
	fl["strength"] = fleet_strength(fl)
	if int(fl["strength"]) <= 0:
		fl["flags"] = int(fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["AT_SEA"]

static func fill_missing_fleet_strengths(st: Uw2GameState) -> void:
	for i in range(TOTAL_FLEETS):
		var fl := st.fleet(i)
		if int(fl.get("strength", 0)) == 0 and (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0:
			fl["strength"] = fleet_strength(fl)

static func lower_mutual_relations(st: Uw2GameState, a: int, b: int, loss: int) -> void:
	if a == b:
		return
	var countries: Array = st.tables()["countries"]
	if a < 0 or a >= countries.size() or b < 0 or b >= countries.size():
		return
	var ra: Array = countries[a]["relations"]
	var rb: Array = countries[b]["relations"]
	var before := mini(100, mini(int(ra[b]), int(rb[a])))
	var after := maxi(0, before - loss)
	ra[b] = after
	rb[a] = after

static func _normalize_port_influence(eco: Dictionary, preferred: int) -> int:
	var inf: Array = eco.get("influence", [])
	var owner := 6
	var total := 0
	for i in range(mini(TOTAL_COUNTRIES, inf.size())):
		var v := clampi(int(inf[i]), 0, 100)
		inf[i] = v
		if v >= 75:
			owner = i
		total += v
	if total <= 100:
		return owner
	if preferred >= 0 and preferred < TOTAL_COUNTRIES and int(inf[preferred]) >= 75:
		owner = preferred
	var own := 0 if owner == 6 else int(inf[owner])
	var room := 100 - own
	total -= own
	for i in range(TOTAL_COUNTRIES):
		if total <= 0:
			break
		if i == owner:
			continue
		var before := int(inf[i])
		var retained := int(roundf(float(before * room) / float(total)))
		inf[i] = retained
		room -= retained
		total -= before
	return owner

static func resolve_port_owner(port: Dictionary, eco: Dictionary, conqueror: int = -1, port_id: int = -1) -> int:
	var prev := int(port.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	var owner := _normalize_port_influence(eco, conqueror if conqueror >= 0 else prev)
	if owner != prev:
		var reg := (int(port.get("region", 0)) & ~Uw2Flags.PortRegion["OWNER_MASK"]) | owner
		var pid := port_id if port_id >= 0 else int(port.get("id", 0))
		if owner == 6:
			reg &= ~Uw2Flags.PortRegion["IMPORTANT"]
		elif pid >= 42 and int(eco.get("commerce", 0)) < 150:
			reg |= Uw2Flags.PortRegion["IMPORTANT"]
		port["region"] = reg
	return owner

static func _occupied_ship_record_ids(st: Uw2GameState, except_slot: int) -> Dictionary:
	var used := {}
	for i in range(PERSONAL_SHIP_RECORDS):
		if i == except_slot:
			continue
		var s := hero_or_dock_slot(st, i)
		var state := int(s.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]
		if state == Uw2Flags.ShipSlotFlag["ACTIVE"] or state == Uw2Flags.ShipSlotFlag["BUILDING"]:
			used[int(s.get("ship", 255))] = true
	return used

static func find_ship_record(st: Uw2GameState, trade_slot: int = -1) -> int:
	var reserved := _occupied_ship_record_ids(st, trade_slot)
	if trade_slot >= 0:
		var cur := int(hero_or_dock_slot(st, trade_slot).get("ship", 255))
		if cur < PERSONAL_SHIP_RECORDS and not reserved.has(cur):
			return cur
	var ships: Array = st.tables()["ships"]
	for i in range(PERSONAL_SHIP_RECORDS):
		if not reserved.has(i) and ships[i].get("type", null) == null:
			return i
	return -1

static func find_free_fleet_slot(st: Uw2GameState) -> int:
	for i in range(Uw2Flags.FLEET_SHIPS):
		var state := int(hero_ship_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]
		if state != Uw2Flags.ShipSlotFlag["ACTIVE"] and state != Uw2Flags.ShipSlotFlag["BUILDING"]:
			return i
	return -1

static func party_members(st: Uw2GameState) -> Array:
	var out := []
	var crew_ids: Array = st.party().get("crewIds", [])
	for i in range(mini(Uw2Flags.PARTY_SLOTS, crew_ids.size())):
		if crew_ids[i] != null:
			out.append(int(crew_ids[i]))
	return out

static func collect_available_captains(st: Uw2GameState) -> Array:
	var hero_id := st.hero_id()
	var busy := {}
	for i in range(Uw2Flags.FLEET_SHIPS):
		if (int(hero_ship_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			var cs: Dictionary = st.tables()["crewSlots"][i]
			if cs.get("captain", null) != null:
				busy[int(cs["captain"])] = true
	var out := []
	if not busy.has(hero_id):
		out.append(hero_id)
	var idle := []
	var assigned := []
	for pid in party_members(st):
		if busy.has(pid):
			continue
		var role := int(st.person(pid).get("role", 6))
		if role > 5:
			idle.append(pid)
		elif role > 2:
			assigned.append(pid)
	out.append_array(idle)
	out.append_array(assigned)
	return out

static func person_portrait(rec: Dictionary) -> Dictionary:
	var gname := Uw2TextUtil.clean_text(str(rec.get("givenName", "")))
	var fname := Uw2TextUtil.clean_text(str(rec.get("familyName", "")))
	return {
		"portrait": int(rec.get("portrait", 0)),
		"face": int(rec.get("face", 0)),
		"hasName": (not gname.is_empty()) or (not fname.is_empty()),
	}

static func get_port_eco_extra(eco: Dictionary) -> Dictionary:
	var bd: Variant = eco.get("buildDays", null)
	return {
		"buildDays": null if (bd == null or int(bd) == Uw2Flags.EMPTY_SLOT) else int(bd),
	}

static func bank_balance(st: Uw2GameState) -> int:
	var g := st.globals()
	return int(g.get("bankQuotient", 0)) * 100 + int(g.get("bankRem", 0))

static func set_hero_money(st: Uw2GameState, v: int) -> void:
	st.globals()["money"] = clampi(v, 0, Uw2Flags.MAX_CASH)

static func inventory_items(st: Uw2GameState) -> Array[int]:
	var out: Array[int] = []
	for i in range(Uw2Flags.INV_SLOTS):
		var v: Variant = st.inventory(i)
		if v != null:
			out.append(int(v))
	return out

static func barmaid_by_ref(st: Uw2GameState, ref_val: int) -> Dictionary:
	var arr: Array = st.tables().get("barmaids", [])
	var idx := ref_val - 1
	return arr[idx] if idx >= 0 and idx < arr.size() and arr[idx] is Dictionary else {}

static func is_capital_port(st: Uw2GameState, port_id: int) -> bool:
	for i in range(TOTAL_COUNTRIES):
		if int(st.country(i).get("capitalPort", -1)) == port_id:
			return true
	return false

static func transfer_port_influence(port: Dictionary, eco: Dictionary, nation: int, points: float) -> void:
	##
	var inf: Array = eco.get("influence", [])
	if inf.size() < TOTAL_COUNTRIES:
		return
	_normalize_port_influence(eco, int(port.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"])
	var own := int(inf[nation]) if (nation >= 0 and nation < TOTAL_COUNTRIES) else 0
	var remaining := mini(100 - own, maxi(0, int(points)))
	if nation >= 0 and nation < TOTAL_COUNTRIES:
		inf[nation] = own + remaining
	while remaining > 0:
		var before := remaining
		for i in range(TOTAL_COUNTRIES):
			if remaining <= 0:
				break
			if i == nation or int(inf[i]) <= 0:
				continue
			inf[i] = int(inf[i]) - 1
			remaining -= 1
		if remaining == before:
			break

static func can_release_ship_record(st: Uw2GameState, except_slot: int) -> bool:
	var s := hero_or_dock_slot(st, except_slot)
	var ship_id := int(s.get("ship", 255))
	if ship_id >= PERSONAL_SHIP_RECORDS:
		return false
	var used := _occupied_ship_record_ids(st, except_slot)
	return not used.has(ship_id)

static func swap_ship_and_crew_slots(st: Uw2GameState, a: int, b: int) -> void:
	if a == b:
		return
	var fl := hero_fleet(st)
	var fleet_ships: Array = fl.get("ships", [])
	var dock_slots: Array = st.tables().get("dockSlots", [])
	var crew_slots: Array = st.tables().get("crewSlots", [])
	var sa: Dictionary = hero_or_dock_slot(st, a)
	var sb: Dictionary = hero_or_dock_slot(st, b)
	if a < Uw2Flags.FLEET_SHIPS:
		fleet_ships[a] = sb
	else:
		dock_slots[a - Uw2Flags.FLEET_SHIPS] = sb
	if b < Uw2Flags.FLEET_SHIPS:
		fleet_ships[b] = sa
	else:
		dock_slots[b - Uw2Flags.FLEET_SHIPS] = sa
	var ca: Variant = crew_slots[a]
	crew_slots[a] = crew_slots[b]
	crew_slots[b] = ca

static func pick_crew_speaker(st: Uw2GameState, order: Array = [3, 4, 5, 2, 6]) -> int:
	var hero := st.hero_id()
	var who := hero
	for role in order:
		for i in range(Uw2Flags.PARTY_SLOTS):
			var pid: Variant = st.party_crew(i)
			if pid == null:
				continue
			who = int(pid)
			if int(st.person(who).get("role", 6)) == int(role):
				return who
	return who

static func get_party_salary_unit(st: Uw2GameState, idx: int) -> int:
	var arr: Array = st.party().get("salaryUnits", [])
	return int(arr[idx]) if idx >= 0 and idx < arr.size() else 0

static func set_party_salary_unit(st: Uw2GameState, idx: int, units: int) -> void:
	var arr: Array = st.party().get("salaryUnits", [])
	if idx >= 0 and idx < arr.size():
		arr[idx] = clampi(units, 0, 255)

static func enlist_crew(st: Uw2GameState, slot_idx: int, pid: int, stay_port: Variant = null) -> void:
	var p := st.person(pid)
	var hero_fl := int(st.hero_person().get("fleet", 0))
	var old_fl_idx := int(p.get("fleet", Uw2Flags.PersonFleet["NONE"]))
	if old_fl_idx >= 0 and old_fl_idx < TOTAL_FLEETS and old_fl_idx != hero_fl:
		var old_fl := st.fleet(old_fl_idx)
		if old_fl.get("admiral", null) != null and int(old_fl["admiral"]) == pid:
			old_fl["flags"] = int(old_fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["AT_SEA"]
			old_fl["admiral"] = null
	st.set_party_crew(slot_idx, pid)
	p["face"] = int(p.get("face", 0)) | Uw2Flags.PersonFace["ACTIVE"]
	p["role"] = 6
	p["fleet"] = hero_fl
	p["stayPort"] = stay_port
	p["flags"] = int(p.get("flags", 0)) & ~Uw2Flags.PersonTrait["IN_TAVERN"]

static func captain_slot(st: Uw2GameState, pid: int) -> int:
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := hero_ship_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		if int(st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT)) == pid:
			return i
	return -1

static func needs_command_ship(st: Uw2GameState) -> bool:
	var hero := st.hero_id()
	var has_ship := false
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := hero_ship_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		has_ship = true
		if int(st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT)) == hero:
			return false
	return has_ship

static func prepare_granted_ship(st: Uw2GameState, ship_type_id: int, port_id: int, replace_slot: int = -1) -> Dictionary:
	var free_slot := replace_slot if replace_slot >= 0 else find_free_fleet_slot(st)
	if free_slot < 0 or free_slot >= Uw2Flags.FLEET_SHIPS:
		return {}
	var sv := hero_ship_slot(st, free_slot)
	var state := int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]
	if state == Uw2Flags.ShipSlotFlag["BUILDING"]:
		return {}
	var replacing := state == Uw2Flags.ShipSlotFlag["ACTIVE"]
	var rec := find_ship_record(st, free_slot if replacing else -1)
	if rec < 0:
		return {}
	var cs := st.crew_slot(free_slot)
	var prev_cap: Variant = cs.get("captain", null) if replacing else null
	var tmpl := st.ship(ship_type_id + TOTAL_SHIPS)
	var stype := st.ship_type(ship_type_id)
	var ship := st.ship(rec)
	ship["type"] = ship_type_id
	ship["flags"] = int(tmpl.get("flags", 0))
	ship["maxGuns"] = int(tmpl.get("maxGuns", 0))
	ship["maxCrew"] = int(tmpl.get("maxCrew", 0))
	ship["maxCargo"] = int(stype.get("capacity", 0)) - int(ship["maxGuns"]) - int(ship["maxCrew"])
	@warning_ignore("integer_division")
	var d := int(9 * int(stype.get("durability", 10)) / 10)
	sv["maxDurability"] = d
	sv["durability"] = d
	sv["turn"] = int(stype.get("turn", 0))
	sv["propulsion"] = int(stype.get("propulsion", 0))
	sv["guns"] = 0
	sv["crew"] = 0
	sv["ship"] = rec
	sv["flags"] = Uw2Flags.ShipSlotFlag["BUILDING"]
	cs["water"] = 0
	cs["food"] = 0
	cs["material"] = 0
	cs["ammo"] = 0
	cs["navRatio"] = 25
	cs["lookRatio"] = 50
	cs["figurehead"] = 0
	cs["morale"] = 0
	cs["captain"] = port_id | Uw2Flags.DOCKED_CAPTAIN
	cs["loadTotal"] = 0
	var cg: Array = cs.get("cargoGoods", [])
	var ca: Array = cs.get("cargoAmts", [])
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k < cg.size(): cg[k] = null
		if k < ca.size(): ca[k] = 0
	return {"slot": free_slot, "record": rec, "captain": prev_cap}

static func append_trade_log(st: Uw2GameState, rt: Dictionary, kind: int, a0: int, price: int, amount: int, a6: int = 0) -> void:
	var journal: Array = st.runtime().get("journal", [])
	if journal.is_empty():
		return
	var yr := int(rt.get("year", 21))
	var mo := int(rt.get("month", 0))
	var dy := int(rt.get("day", 0))
	var date_word := (12 * yr + mo) * 31 + dy
	var entry := {
		"dateWord": date_word,
		"type": kind,
		"arg4": a0,
		"arg6": a6,
		"arg8": price,
		"arg10": amount,
	}
	var write_idx := -1
	for i in range(journal.size()):
		if int(journal[i].get("dateWord", 0xFFFF)) == 0xFFFF:
			write_idx = i
			break
	if write_idx >= 0:
		journal[write_idx] = entry
	else:
		st.extra_trade_logs.append((journal[0] as Dictionary).duplicate())
		journal.pop_front()
		journal.append(entry)

static func collect_trade_log_entries(st: Uw2GameState) -> Array:
	var out := []
	for ex in st.extra_trade_logs:
		if int((ex as Dictionary).get("dateWord", 0xFFFF)) != 0xFFFF:
			out.append(ex)
	var journal: Array = st.runtime().get("journal", [])
	for e in journal:
		if int(e.get("dateWord", 0xFFFF)) == 0xFFFF:
			break
		out.append(e)
	return out

static func has_trade_log_entries(st: Uw2GameState) -> bool:
	if not st.extra_trade_logs.is_empty():
		return true
	var journal: Array = st.runtime().get("journal", [])
	return not journal.is_empty() and int(journal[0].get("dateWord", 0xFFFF)) != 0xFFFF

static func is_world_cell_explored(st: Uw2GameState, wcol: int, row: int) -> bool:
	var cells: Array = st.runtime().get("exploration", {}).get("cells", [])
	if row < 0 or row >= cells.size():
		return false
	var r: Array = cells[row]
	var c := ((wcol % 90) + 90) % 90
	return c < r.size() and bool(r[c])

static func reveal_entire_world_map(st: Uw2GameState) -> void:
	var exp: Dictionary = st.runtime().get("exploration", {})
	var cells: Array = exp.get("cells", [])
	for row in range(mini(45, cells.size())):
		var r: Array = cells[row]
		for col in range(mini(90, r.size())):
			r[col] = true
	exp["total"] = 4050

static func clear_explore_map(st: Uw2GameState) -> void:
	var exp: Dictionary = st.runtime().get("exploration", {})
	var cells: Array = exp.get("cells", [])
	for row in range(mini(45, cells.size())):
		var r: Array = cells[row]
		for col in range(mini(90, r.size())):
			r[col] = false
	exp["total"] = 0
	exp["unreported"] = 0

static func clear_trade_logs_buffer(st: Uw2GameState) -> void:
	var journal: Array = st.runtime().get("journal", [])
	for i in range(journal.size()):
		journal[i] = {"dateWord": 0xFFFF, "type": 0, "arg4": 0, "arg6": 0, "arg8": 0, "arg10": 0}
	st.extra_trade_logs.clear()

static func set_bank_total(st: Uw2GameState, total: int) -> void:
	var clamped := clampi(total, -10_000_000, 200_000_000)
	@warning_ignore("integer_division")
	var q := int(clamped / 100)
	var r := clamped - q * 100
	var g := st.globals()
	g["bankQuotient"] = q
	g["bankRem"] = r

static func set_person_in_party(st: Uw2GameState, pid: int, want_in_party: bool) -> bool:
	if pid == st.hero_id():
		return false
	var p := st.person(pid)
	if want_in_party:
		if is_crew_member(st, pid):
			return true
		for i in range(Uw2Flags.PARTY_SLOTS):
			if st.party_crew(i) == null:
				enlist_crew(st, i, pid)
				return true
		return false
	if captain_slot(st, pid) >= 0:
		return false
	for i in range(Uw2Flags.PARTY_SLOTS):
		if st.party_crew(i) != null and int(st.party_crew(i)) == pid:
			for k in range(i, Uw2Flags.PARTY_SLOTS - 1):
				st.set_party_crew(k, st.party_crew(k + 1))
				set_party_salary_unit(st, k, get_party_salary_unit(st, k + 1))
			st.set_party_crew(Uw2Flags.PARTY_SLOTS - 1, null)
			set_party_salary_unit(st, Uw2Flags.PARTY_SLOTS - 1, 0)
			p["fleet"] = Uw2Flags.PersonFleet["ABSENT"]
			p["stayPort"] = null
			p["role"] = 0
			return true
	return false

static func fleet_ship_slot(fl: Dictionary, slot: int) -> Dictionary:
	var ships: Array = fl.get("ships", [])
	return ships[slot] if (slot >= 0 and slot < ships.size() and ships[slot] is Dictionary) else {}

static func discover_world_cell_if_unseen(st: Uw2GameState, wcol: int, row: int) -> bool:
	var exp: Dictionary = st.runtime().get("exploration", {})
	var cells: Array = exp.get("cells", [])
	if row < 0 or row >= cells.size():
		return false
	var r: Array = cells[row]
	var c := ((wcol % 90) + 90) % 90
	if c >= r.size() or bool(r[c]):
		return false
	r[c] = true
	exp["total"] = int(exp.get("total", 0)) + 1
	exp["unreported"] = int(exp.get("unreported", 0)) + 1
	return true

static func is_crew_member(st: Uw2GameState, pid: int) -> bool:
	for i in range(Uw2Flags.PARTY_SLOTS):
		if st.party_crew(i) != null and int(st.party_crew(i)) == pid:
			return true
	return false

static func is_explore_location_node_marked(st: Uw2GameState, node_idx: int) -> bool:
	var nodes: Array = st.runtime().get("exploration", {}).get("locationNodes", [])
	return node_idx >= 0 and node_idx < nodes.size() and bool(nodes[node_idx])

static func get_fleet_route_mode(fl: Dictionary) -> int:
	return (int(fl.get("routeFlags", 0)) >> 8) & 0xFF

static func set_fleet_route_mode(fl: Dictionary, mode: int) -> void:
	fl["routeFlags"] = (int(fl.get("routeFlags", 0)) & 0xFF) | ((mode & 0xFF) << 8)

static func get_fleet_officer(fl: Dictionary, idx: int) -> Variant:
	var off: Array = fl.get("officers", [])
	return off[idx] if idx >= 0 and idx < off.size() else null

static func set_fleet_officer(fl: Dictionary, idx: int, val: Variant) -> void:
	var off: Array = fl.get("officers", [])
	if idx >= 0 and idx < off.size():
		off[idx] = val

static func get_fleet_route_pt(fl: Dictionary, idx: int) -> int:
	var pts: Array = fl.get("routePts", [])
	return int(pts[idx]) if idx >= 0 and idx < pts.size() and pts[idx] != null else 0

static func set_fleet_route_pt(fl: Dictionary, idx: int, val: int) -> void:
	var pts: Array = fl.get("routePts", [])
	while pts.size() <= idx:
		pts.append(0)
	pts[idx] = val
	fl["routePts"] = pts

static func ship_slot_by_ref(st: Uw2GameState, slot_ref: int) -> Dictionary:
	if slot_ref <= 0:
		return {}
	@warning_ignore("integer_division")
	var fl_idx := int((slot_ref - 1) / 10)
	var s_idx := (slot_ref - 1) % 10
	return fleet_ship_slot(st.fleet(fl_idx), s_idx)

static func find_free_ship_records(st: Uw2GameState) -> Array[int]:
	var used := _occupied_ship_record_ids(st, -1)
	var out: Array[int] = []
	var ships_arr: Array = st.tables().get("ships", [])
	for i in range(PERSONAL_SHIP_RECORDS):
		if i < ships_arr.size() and not used.has(i) and (ships_arr[i] as Dictionary).get("type", null) == null:
			out.append(i)
	return out

static func fleet_ship_count(fl: Dictionary) -> int:
	var n := 0
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := fleet_ship_slot(fl, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			n += 1
	return n
