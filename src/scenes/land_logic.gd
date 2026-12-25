class_name Uw2LandLogic
extends RefCounted
## Shore & discovery exploration logic.

var sea: Uw2SeaScene
var st: Uw2GameState
var rng: Uw2Rng
var water_found: int = 0
var guide_count: int = 0
var _visit_id: int = 0

func _init(p_sea: Uw2SeaScene) -> void:
	sea = p_sea
	st = sea.st
	rng = sea.rng
	_visit_id = sea.land_visit_id
	var landed := int(st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]
	if landed != 0:
		sea.land_flag = 0 if landed == Uw2Flags.SeaFlag2["LANDED_SHORE"] else 1
	var h := st.hero_person()
	var stats: Array = h.get("stats", [])
	var luck := int(stats[7]) if stats.size() > 7 else 50
	water_found = 1 if (luck * sea.land_flag) > rng.random(100) else 0
	if has_unfound_discovery():
		sea._location_bits()
		guide_count = 0

func has_unfound_discovery() -> bool:
	var did: Variant = st.get_global("discoveryId", null)
	if did == null:
		return false
	return (int(st.discovery(int(did)).get("flags", 0)) & Uw2Flags.DiscoveryFlag["FOUND"]) == 0

func present(slot: int) -> bool:
	return (int(Uw2WorldHelpers.hero_ship_slot(st, slot).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]

func ship_slots() -> Array[int]:
	var out: Array[int] = []
	for i in range(Uw2Flags.FLEET_SHIPS):
		if present(i):
			out.append(i)
	return out

func must_leave() -> bool:
	if _visit_id != sea.land_visit_id or st.get_global("port", null) != null:
		return true
	var any_f := false
	var any_c := false
	for sl in ship_slots():
		if int(st.crew_slot(sl).get("food", 0)) > 0: any_f = true
		if int(Uw2WorldHelpers.hero_ship_slot(st, sl).get("crew", 0)) > 0: any_c = true
	return (not any_f) or (not any_c)

func any_food() -> bool:
	for sl in ship_slots():
		if int(st.crew_slot(sl).get("food", 0)) > 0:
			return true
	return false

func speaker_info() -> Dictionary:
	var who := Uw2WorldHelpers.pick_crew_speaker(st, [3, 4, 5, 2, 6])
	if who < 0:
		who = st.hero_id()
	var p := st.person(who)
	var roles := Uw2NameItems.crew_role_items()
	var r_idx := int(p.get("role", 6))
	var role_lbl := Uw2TextUtil.clean_text(str(roles[r_idx])) if (r_idx >= 0 and r_idx < roles.size()) else ""
	if role_lbl.is_empty(): role_lbl = "船员"
	var nm := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
	if nm.is_empty(): nm = "副官"
	return {"personId": who, "name": nm, "roleLabel": role_lbl}

func overview() -> Dictionary:
	var did_v: Variant = st.get_global("discoveryId", null)
	var d: Dictionary = st.discovery(int(did_v)) if did_v != null else {}
	var discovered := (not d.is_empty()) and (int(d.get("flags", 0)) & (Uw2Flags.DiscoveryFlag["KNOWN"] | Uw2Flags.DiscoveryFlag["FOUND"])) != 0
	var ent := Uw2ColonyAssets.colony_entry(st, sea.buildings.gaiden_assets, int(did_v)) if (discovered and did_v != null) else {}
	var disc_details: Dictionary = Uw2BuildingsExtra.new(sea.buildings).discovery_details(int(did_v)) if (discovered and did_v != null) else {}
	var name := Uw2TextUtil.clean_text(str(ent.get("name", "")))
	var terrain := "村落" if ((not d.is_empty()) and (int(d.get("flags", 0)) & Uw2Flags.DiscoveryFlag["FOUND"]) == 0) else ("海岸" if sea.land_flag != 0 else "沙漠岸边")
	var display_name := name if not name.is_empty() else terrain
	var food := 0; var water := 0; var material := 0; var crew := 0; var ships := 0
	for i in ship_slots():
		var cs := st.crew_slot(i)
		ships += 1
		food += int(cs.get("food", 0))
		water += int(cs.get("water", 0))
		material += int(cs.get("material", 0))
		crew += int(Uw2WorldHelpers.hero_ship_slot(st, i).get("crew", 0))
	return {
		"name": display_name, "location": display_name, "discovered": discovered,
		"discovery": ("已发现" if discovered else "尚未发现") if not d.is_empty() else "",
		"discoveryDetails": disc_details,
		"desc": str(ent.get("description", "")),
		"guides": guide_count, "food": food, "water": water, "material": material, "crew": crew, "ships": ships,
	}

func attack_pct() -> int:
	var hero := st.hero_person()
	var stats: Array = hero.get("stats", [])
	var a := (int(stats[5]) if stats.size() > 5 else 50) >> 1
	@warning_ignore("integer_division")
	var v := mini(int((a * int(hero.get("battleLevel", 1))) / 25) + a, 100)
	return (100 - v) >> 1

func crew_loss(p: int) -> int:
	var total := 0
	for i in ship_slots():
		var sv := Uw2WorldHelpers.hero_ship_slot(st, i)
		var c := int(sv.get("crew", 0))
		var q := p * c
		@warning_ignore("integer_division")
		var lost := int(q / 100)
		total += lost
		sv["crew"] = maxi(0, c - lost)
	return total

func _exchange_treasure_map(d: Dictionary) -> bool:
	var item_id := int(d.get("item", 0))
	var map_id := Uw2Flags.ItemId["TREASURE_MAP_FIRST"] + item_id - Uw2Flags.ItemId["TREASURE_DISCOVERY_BASE"]
	if map_id < Uw2Flags.ItemId["TREASURE_MAP_FIRST"] or map_id > Uw2Flags.treasure_map_last(st.is_gaiden):
		return false
	for i in range(Uw2Flags.INV_SLOTS):
		var iv: Variant = st.inventory(i)
		if iv != null and int(iv) == map_id:
			st.set_inventory(i, item_id)
			d["flags"] = int(d.get("flags", 0)) | Uw2Flags.DiscoveryFlag["REPORTED"]
			return true
	return false

func search(desert_confirmed: bool = false) -> Dictionary:
	## Returns {"text": String} or {"confirm_desert": true, "text": String} or {"show_water": true}.
	var did_v: Variant = st.get_global("discoveryId", null)
	if did_v != null:
		var d := st.discovery(int(did_v))
		var state_bits := int(d.get("flags", 0)) & Uw2Flags.DiscoveryFlag["STATE_MASK"]
		if state_bits == (Uw2Flags.DiscoveryFlag["KNOWN"] | Uw2Flags.DiscoveryFlag["FOUND"]) and _exchange_treasure_map(d):
			var it_name := Uw2TextUtil.clean_text(str(st.get_item(int(d.get("item", 0))).get("name", "")))
			return {"text": sea.msgs.message_string(0x1AF, [it_name])}
	if sea.land_flag == 0 and not desert_confirmed:
		return {"confirm_desert": true, "text": sea.msgs.message_string(0x1A8)}
	if water_found == 0:
		return {"text": sea.msgs.message_string(0x1A9)}
	return {"show_water": true}

func investigate() -> Dictionary:
	if not any_food():
		return {"text": sea.msgs.message_string(0x1AC)}
	var did_v: Variant = st.get_global("discoveryId", null)
	if did_v == null:
		return {"text": sea.msgs.message_string(0x1AD)}
	var d := st.discovery(int(did_v))
	var fl := int(d.get("flags", 0))
	if (fl & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0:
		return {"text": sea.msgs.message_string(0x1B0)}
	var h := st.hero_person()
	var stats: Array = h.get("stats", [])
	var int_v := int(stats[3]) if stats.size() > 3 else 50
	var luck := int(stats[7]) if stats.size() > 7 else 50
	@warning_ignore("integer_division")
	var v := int(7 * int_v / 20) + int(3 * luck / 20) + guide_count
	if v <= int(d.get("importance", 0)):
		return {"text": sea.msgs.message_string(0x1AD)}
	var kind := fl & Uw2Flags.DiscoveryFlag["KIND_MASK"]
	if kind == 0 and sea.audio != null:
		sea.audio.play_sfx(0x0c18)
	var cats := Uw2NameItems.disc_category_items()
	var cat_name := str(cats[kind]) if kind >= 0 and kind < cats.size() else ""
	var out_text := ""
	if kind == 1 or kind == 5:
		var lost := crew_loss(attack_pct())
		out_text = sea.msgs.message_string(Uw2MessageId.ATTACKED_BY, [cat_name]) + "\n" + sea.msgs.message_string(Uw2MessageId.CREW_CASUALTIES, [lost])
	else:
		out_text = sea.msgs.message_string(Uw2MessageId.DISCOVERY_FOUND, [cat_name])
	d["flags"] = fl | Uw2Flags.DiscoveryFlag["KNOWN"]
	sea.sea_panel()
	return {"text": out_text, "discovered_now": true}

func feast_guides_confirmed() -> String:
	if _take_supply("food", 20):
		sea.sea_panel()
		guide_count += 5
		return sea.msgs.message_string(0x1B2, [guide_count])
	return sea.msgs.message_string(0x1B3)

func hunt_confirmed() -> Dictionary:
	var food_barrels := (rng.random(5) + 2) * 10
	var out_text := sea.msgs.message_string(Uw2MessageId.FOOD_LOOTED, [food_barrels])
	var counterattack := false
	var crew_lost := 0
	if rng.random(4) == 0:
		counterattack = true
		crew_lost = crew_loss(attack_pct())
		out_text += "\n" + sea.msgs.message_string(Uw2MessageId.LOCALS_COUNTERATTACK) + "\n" + sea.msgs.message_string(Uw2MessageId.CREW_CASUALTIES, [crew_lost])
	var h := st.hero_person()
	var stats: Array = h.get("stats", [])
	if stats.size() > 6:
		stats[6] = maxi(50 if int(stats[6]) >= 50 else 0, int(stats[6]) - 2)
	if stats.size() > 7:
		stats[7] = maxi(0, int(stats[7]) - 2)
	guide_count = 0
	sea.sea_panel()
	return {"text": out_text, "food_barrels": food_barrels, "counterattack": counterattack, "crew_lost": crew_lost}

func repair_rows(slot: int) -> Array:
	var sv := Uw2WorldHelpers.hero_ship_slot(st, slot)
	var sh := st.ship(int(sv.get("ship", 0)))
	var ty := st.ship_type(int(sh.get("type", 0)))
	return [
		{"label": "耐久", "key": "durability", "cur": int(sv.get("durability", 0)), "max": int(sv.get("maxDurability", 100))},
		{"label": "转向", "key": "turn", "cur": int(sv.get("turn", 0)), "max": int(ty.get("turn", 100))},
		{"label": "推进", "key": "propulsion", "cur": int(sv.get("propulsion", 0)), "max": int(ty.get("propulsion", 100))},
	]

func repair_ships() -> Array:
	var out: Array = []
	for sl in ship_slots():
		var sv := Uw2WorldHelpers.hero_ship_slot(st, sl)
		var sh := st.ship(int(sv.get("ship", 0)))
		out.append({
			"slot": sl,
			"name": Uw2TextUtil.clean_text(str(sh.get("name", ""))),
			"rows": repair_rows(sl),
		})
	return out

func total_fleet_material() -> int:
	var sum := 0
	for sl in ship_slots():
		sum += int(st.crew_slot(sl).get("material", 0))
	return sum

func repair_max_for(slot: int, sel: int) -> Dictionary:
	var total := total_fleet_material()
	if total <= 0:
		return {"ok": false, "text": sea.msgs.message_string(0x1A3)}
	var rows := repair_rows(slot)
	if sel < 0 or sel >= rows.size():
		return {"ok": false, "text": ""}
	var row: Dictionary = rows[sel]
	if int(row["cur"]) >= int(row["max"]):
		return {"ok": false, "text": sea.msgs.message_string(0x1A4)}
	var mx := mini(total, int(ceil(float(int(row["max"]) - int(row["cur"])) / 5.0)))
	return {"ok": true, "max": mx, "prompt": sea.msgs.message_string(Uw2MessageId.ASK_REPAIR_MATERIALS, [mx])}

func repair_do(slot: int, sel: int, amount: int) -> bool:
	if amount <= 0:
		return false
	var rows := repair_rows(slot)
	if sel < 0 or sel >= rows.size():
		return false
	var row: Dictionary = rows[sel]
	if not _take_supply("material", amount):
		return false
	var sv := Uw2WorldHelpers.hero_ship_slot(st, slot)
	var k := str(row["key"])
	sv[k] = mini(int(row["max"]), int(row["cur"]) + amount * 5)
	sea.fleet_durability()
	return true

func _take_supply(key: String, amt: int) -> bool:
	var slots := ship_slots()
	if key == "food":
		for sl in slots:
			var cs := st.crew_slot(sl)
			if int(cs.get("food", 0)) >= amt:
				cs["food"] = int(cs.get("food", 0)) - amt
				return true
	var total := 0
	for sl in slots:
		total += int(st.crew_slot(sl).get(key, 0))
	if total < amt:
		return false
	var left := amt
	for sl in slots:
		if left <= 0: break
		var cs := st.crew_slot(sl)
		var v := int(cs.get(key, 0))
		var take := mini(left, v)
		cs[key] = v - take
		left -= take
	return true
