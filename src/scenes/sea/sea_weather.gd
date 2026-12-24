class_name Uw2SeaWeather
extends RefCounted
## Sea weather hazards, storms, fog, doldrums, rats, scurvy, overboard losses, and sea medicine.
## Extracted from Uw2SeaScene (mirroring ).

static func crew_speaks_id(s: Uw2SeaScene) -> int:
	for i in range(1, Uw2Flags.PARTY_SLOTS):
		var cid: Variant = s.st.party_crew(i)
		if cid == null: continue
		var p := s.st.person(int(cid))
		if int(p.get("role", 0)) >= 1 and int(p.get("role", 0)) <= 3:
			return int(cid)
	return s.st.hero_id()

static func crew_say_notice(s: Uw2SeaScene, m0: int, m1: int, args: Array = []) -> Dictionary:
	var cid := crew_speaks_id(s)
	var alt := (int(s.st.person(cid).get("flags", 0)) & Uw2Flags.PersonTrait["ALT_VOICE"]) != 0
	var mid := m1 if alt else m0
	var txt := s.msgs.message_string(mid, args) if s.msgs != null else ""
	return {"speaker_id": cid, "text": txt}

static func weather_kind_name(s: Uw2SeaScene) -> String:
	var g := s.st.globals()
	var wk := int(g.get("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]
	var pf := int(g.get("portFlags", 0))
	if wk == 1: return "暴风雨"
	if wk == 2: return "无风"
	if wk == 3: return "浓雾"
	if (pf & Uw2Flags.SeaWind["STRENGTH_MASK"]) == 0: return "无风"
	return "晴"

static func active_disaster_names(s: Uw2SeaScene) -> Array[String]:
	var out: Array[String] = []
	var w := int(s.st.get_global("weather", 0))
	if (w & Uw2Flags.Weather["RATS"]) != 0: out.append("鼠患")
	if (w & Uw2Flags.Weather["SCURVY"]) != 0: out.append("坏血病")
	return out

static func active_sea_disasters(s: Uw2SeaScene) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var w := int(s.st.get_global("weather", 0))
	var wk := w & Uw2Flags.Weather["KIND_MASK"]
	var specs := []
	if (w & Uw2Flags.Weather["RATS"]) != 0:
		specs.append({"kind": "rats", "label": "鼠患", "item_id": Uw2Flags.ItemId["RAT_POISON"]})
	if (w & Uw2Flags.Weather["SCURVY"]) != 0:
		specs.append({"kind": "scurvy", "label": "坏血病", "item_id": Uw2Flags.ItemId["LIME_JUICE"]})
	if wk == 1:
		specs.append({"kind": "storm", "label": "暴风雨", "item_id": Uw2Flags.ItemId["STORM_CHARM"]})
	for sp in specs:
		var iid := int(sp["item_id"])
		var med_label := ""
		for slot in range(Uw2Flags.INV_SLOTS):
			var v: Variant = s.st.inventory(slot)
			if v != null and int(v) == iid:
				med_label = "使用" + Uw2TextUtil.clean_text(str(s.st.get_item(iid).get("name", "")))
				break
		out.append({"kind": str(sp["kind"]), "label": str(sp["label"]), "med_label": med_label})
	if s.st.get_global("port", null) != null:
		s._crew_loss_alert = false
	else:
		if s._crew_loss_alert:
			out.append({"kind": "crewLoss", "label": "水手减少", "med_label": ""})
	return out

static func active_medicine_item(s: Uw2SeaScene) -> Dictionary:
	var w := int(s.st.get_global("weather", 0))
	var wk := w & Uw2Flags.Weather["KIND_MASK"]
	var checks := []
	if (w & Uw2Flags.Weather["RATS"]) != 0:
		checks.append({"item_id": Uw2Flags.ItemId["RAT_POISON"], "kind": "rats"})
	if (w & Uw2Flags.Weather["SCURVY"]) != 0:
		checks.append({"item_id": Uw2Flags.ItemId["LIME_JUICE"], "kind": "scurvy"})
	if wk == 1:
		checks.append({"item_id": Uw2Flags.ItemId["STORM_CHARM"], "kind": "storm"})
	for c in checks:
		var iid := int(c["item_id"])
		for slot in range(Uw2Flags.INV_SLOTS):
			var v: Variant = s.st.inventory(slot)
			if v != null and int(v) == iid:
				var iname := Uw2TextUtil.clean_text(str(s.st.get_item(iid).get("name", "")))
				c["slot"] = slot
				c["label"] = "使用" + iname
				return c
	return {}

static func use_sea_medicine(s: Uw2SeaScene, kind_filter: String = "") -> Dictionary:
	var med := active_medicine_item(s)
	if not kind_filter.is_empty():
		var target_id := Uw2Flags.ItemId["RAT_POISON"] if kind_filter == "rats" else (Uw2Flags.ItemId["LIME_JUICE"] if kind_filter == "scurvy" else Uw2Flags.ItemId["STORM_CHARM"])
		med = {}
		for i in range(Uw2Flags.INV_SLOTS):
			var v: Variant = s.st.inventory(i)
			if v != null and int(v) == target_id:
				med = {"slot": i, "item_id": target_id, "kind": kind_filter}
				break
	if med.is_empty():
		return {}
	var slot := int(med["slot"])
	var kind := str(med["kind"])
	s.st.set_inventory(slot, null)
	var w := int(s.st.get_global("weather", 0))
	if kind == "rats":
		s.state_changed.emit()
		if (w & Uw2Flags.Weather["RATS"]) == Uw2Flags.Weather["RATS"]:
			s.st.set_global("weather", w & ~Uw2Flags.Weather["RATS"])
			return {"text": str(Uw2PortRules.COMMAND_TEXT["ratGone"])}
		return {"text": str(Uw2PortRules.COMMAND_TEXT["noTrouble"])}
	if kind == "scurvy":
		s.state_changed.emit()
		if (w & Uw2Flags.Weather["SCURVY"]) == Uw2Flags.Weather["SCURVY"]:
			s.st.set_global("weather", w & ~Uw2Flags.Weather["SCURVY"])
			return {"text": str(Uw2PortRules.COMMAND_TEXT["scurvyCured"])}
		return {"text": str(Uw2PortRules.COMMAND_TEXT["good"])}
	s.st.set_global("stormCooldown", s.rng.random(6) + 10)
	var t_now := int(s.st.get_global("time", 24))
	var storm_msg := str(Uw2PortRules.COMMAND_TEXT["noTrouble2"])
	if (w & Uw2Flags.Weather["KIND_MASK"]) == 1:
		s.st.set_global("weather", w & ~Uw2Flags.Weather["KIND_MASK"])
		if s.audio != null:
			s.audio.sfx_off()
		storm_msg = str(Uw2PortRules.COMMAND_TEXT["stormDay"]) if (t_now >= 12 and t_now < 60) else str(Uw2PortRules.COMMAND_TEXT["stormNight"])
	s.state_changed.emit()
	return {"text": storm_msg}

static func rats_daily(s: Uw2SeaScene) -> Array[Dictionary]:
	var g := s.st.globals()
	var out: Array[Dictionary] = []
	if (int(g.get("weather", 0)) & Uw2Flags.Weather["RATS"]) == 0:
		var h := s.st.hero_person()
		var stats: Array = h.get("stats", [])
		var luck := int(stats[7]) if stats.size() > 7 else 50
		var nav_lv := int(h.get("navLevel", 1))
		@warning_ignore("integer_division")
		var nav_div := int(nav_lv / 5) + 2
		if (s.sea_item_flags & 2) == 0 and int(g.get("daysAtSea", 0)) > 30 and s.rng.random(nav_div) == 0 and s.rng.random(105) > luck:
			g["weather"] = int(g.get("weather", 0)) | Uw2Flags.Weather["RATS"]
			out.append({"speaker_id": crew_speaks_id(s), "text": s.msgs.message_string(0x1D9), "event_pic": 0x39})
	if (int(g.get("weather", 0)) & Uw2Flags.Weather["RATS"]) != 0:
		for i in range(Uw2Flags.FLEET_SHIPS):
			var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
			if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
				continue
			var cs := s.st.crew_slot(i)
			var cur_f := int(cs.get("food", 0))
			cs["food"] = cur_f - mini(10, cur_f)
	return out

static func scurvy_daily(s: Uw2SeaScene) -> Array[Dictionary]:
	var g := s.st.globals()
	var out: Array[Dictionary] = []
	if (int(g.get("weather", 0)) & Uw2Flags.Weather["SCURVY"]) == 0:
		var h := s.st.hero_person()
		var stats: Array = h.get("stats", [])
		var luck := int(stats[7]) if stats.size() > 7 else 50
		if int(g.get("daysAtSea", 0)) > 60 and s.rng.random(105) > luck:
			g["weather"] = int(g.get("weather", 0)) | Uw2Flags.Weather["SCURVY"]
			out.append({"speaker_id": crew_speaks_id(s), "text": s.msgs.message_string(0x1DA), "event_pic": 0x3B})
	if (int(g.get("weather", 0)) & Uw2Flags.Weather["SCURVY"]) != 0:
		for i in range(Uw2Flags.FLEET_SHIPS):
			var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
			if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
				continue
			var cap := s.st.person(int(s.st.crew_slot(i).get("captain", s.st.hero_id())))
			var c_stats: Array = cap.get("stats", [])
			var know := int(c_stats[2]) if c_stats.size() > 2 else 50
			@warning_ignore("integer_division")
			var v := s.rng.random(2) + int((100 - know) / 5)
			var cur_c := int(sv.get("crew", 0))
			sv["crew"] = cur_c - mini(v, cur_c)
	return out

static func lost_check(s: Uw2SeaScene) -> Dictionary:
	var n := 0
	var crew := 0
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			crew += int(sv.get("crew", 0))
			n += 1
	if crew > 0 and n > 0:
		return {}
	var mid := 0x1BA if n > 0 else (0x1BA + 0x87)
	return {
		"notice": {"speaker_id": -1, "text": s.msgs.message_string(mid) if s.msgs != null else ""},
		"ending": Uw2Flags.EndingCode["BAD_NO_CREW"],
	}

static func _drop_hero_ship(s: Uw2SeaScene, slot: int) -> void:
	var cs := s.st.crew_slot(slot)
	var cap := int(cs.get("captain", Uw2Flags.EMPTY_SLOT))
	for k in range(Uw2Flags.PARTY_SLOTS):
		if s.st.party_crew(k) != null and int(s.st.party_crew(k)) == cap:
			s.st.set_party_crew(k, null)
			Uw2WorldHelpers.set_party_salary_unit(s.st, k, 0)
			break
	s.buildings.remove_ship(slot)
	if cap >= 0 and cap < Uw2WorldHelpers.TOTAL_PERSONS:
		var pc := s.st.person(cap)
		pc["role"] = 0
		pc["fleet"] = Uw2Flags.PersonFleet["NONE"]
		pc["stayPort"] = null
		pc["face"] = int(pc.get("face", 0)) & ~Uw2Flags.PersonFace["ACTIVE"]
	Uw2WorldHelpers.update_fleet_strength(s.hero_fl())

static func _overboard(s: Uw2SeaScene) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var hid := s.st.hero_id()
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var cs := s.st.crew_slot(i)
		var cap := int(cs.get("captain", hid))
		if cap == hid:
			continue
		var pc := s.st.person(cap)
		var p_stats: Array = pc.get("stats", [])
		var p_luck := int(p_stats[7]) if p_stats.size() > 7 else 50
		if s.rng.random(100) <= p_luck:
			continue
		if (int(pc.get("portrait", 0)) & Uw2Flags.Portrait["COMPOSED"]) == 0:
			continue
		var sname := str(s.st.ship(int(sv.get("ship", 0))).get("name", ""))
		_drop_hero_ship(s, i)
		s.buildings.fleet_recalc()
		out.append(crew_say_notice(s, 0x150, 0x151, [sname]))
		return out
	return out

static func _watcher(s: Uw2SeaScene) -> int:
	var a := -1
	var b_id := -1
	var a_int := 0
	var b_int := 0
	for i in range(Uw2Flags.PARTY_SLOTS):
		var n: Variant = s.st.party_crew(i)
		if n == null:
			continue
		var nid := int(n)
		var p := s.st.person(nid)
		var j := int(p.get("role", 0))
		var stats: Array = p.get("stats", [])
		var intu := int(stats[3]) if stats.size() > 3 else 0
		if j == 3:
			a = nid; a_int = intu
		elif j == 5:
			b_id = nid; b_int = intu
	if b_id < 0 and a < 0:
		return -1
	if b_id < 0:
		return a
	if a >= 0 and b_int < a_int:
		return a
	return b_id

static func _weather_begin(s: Uw2SeaScene, msg_id: int, kind: int) -> Array[Dictionary]:
	var g := s.st.globals()
	var w_id := _watcher(s)
	g["weather"] = (int(g.get("weather", 0)) & ~Uw2Flags.Weather["KIND_MASK"]) | kind | Uw2Flags.Weather["PENDING"]
	if w_id < 0:
		return []
	var p := s.st.person(w_id)
	var stats: Array = p.get("stats", [])
	var intu := int(stats[3]) if stats.size() > 3 else 0
	if s.rng.random(100) > intu:
		return []
	if g.get("port", null) != null:
		return []
	var know := int(stats[2]) if stats.size() > 2 else 0
	var mid := msg_id + (2 if know < 70 else 0)
	if (int(p.get("flags", 0)) & Uw2Flags.PersonTrait["ALT_VOICE"]) != 0:
		mid += 1
	return [{"speaker_id": w_id, "text": s.msgs.message_string(mid) if s.msgs != null else ""}]

static func weather_start(s: Uw2SeaScene) -> Array[Dictionary]:
	var g := s.st.globals()
	var cell := s.wind_at(s.hero_fl())
	var w_risk := int(cell["w_risk"])
	if (w_risk & 2) == 0:
		return []
	var h_stats: Array = s.st.hero_person().get("stats", [])
	var best := int(h_stats[7]) if h_stats.size() > 7 else 50
	for i in range(Uw2Flags.PARTY_SLOTS):
		var n: Variant = s.st.party_crew(i)
		if n == null:
			continue
		var p := s.st.person(int(n))
		var job := int(p.get("role", 0))
		var p_stats: Array = p.get("stats", [])
		var lk := int(p_stats[7]) if p_stats.size() > 7 else 0
		if (job == 3 or job == 5) and lk > best:
			best = lk
	var sum_fh := 0
	var cnt := 0
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			sum_fh += int(s.st.crew_slot(i).get("figurehead", 0))
			cnt += 1
	if s.rng.random(155) <= best + 50:
		return []
	if cnt > 0:
		@warning_ignore("integer_division")
		if s.rng.random(11) <= int(sum_fh / cnt):
			return []
	var out: Array[Dictionary] = []
	if (w_risk & 1) != 0:
		out.append_array(_overboard(s))
	var w_str := int(g.get("portFlags", 0)) & Uw2Flags.SeaWind["STRENGTH_MASK"]
	match int(cell["c_hazard"]):
		1:
			if s.rng.random(7) + 3 >= w_str and int(g.get("stormCooldown", 0)) == 0:
				out.append_array(_weather_begin(s, 0x154, 1))
				if s.audio != null:
					s.audio.play_sfx(0x0C5A)
		2:
			if s.rng.random(6) >= w_str:
				out.append_array(_weather_begin(s, 0x158, 2))
		3:
			if s.rng.random(10) == 0 and s.rng.random(6) >= w_str:
				out.append_array(_weather_begin(s, 0x15C, 3))
	return out

static func weather_ongoing(s: Uw2SeaScene) -> Dictionary:
	var g := s.st.globals()
	var w := int(g.get("weather", 0))
	var wk := w & Uw2Flags.Weather["KIND_MASK"]
	var out_notices: Array[Dictionary] = []
	var ending_code := 0

	if (w & Uw2Flags.Weather["PENDING"]) != 0:
		var msg_id := (wk + 0xAF) * 2
		var n := crew_say_notice(s, msg_id, msg_id + 1)
		if wk == 1:
			n["event_pic"] = 0x3A
		out_notices.append(n)
		g["weather"] = (w & ~Uw2Flags.Weather["PENDING"]) | Uw2Flags.Weather["PROTECTED"]

	if wk == 1:
		var fl := s.hero_fl()
		if (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) == 0:
			var hid := s.st.hero_id()
			for i in range(Uw2Flags.FLEET_SHIPS):
				var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
				if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
					continue
				var cs := s.st.crew_slot(i)
				var cap := int(cs.get("captain", hid))
				var pc := s.st.person(cap)
				var ship := s.st.ship(int(sv.get("ship", 0)))
				var stype := s.st.ship_type(int(ship.get("type", 0)))
				var p_stats: Array = pc.get("stats", [])
				var nav_s := int(p_stats[1]) if p_stats.size() > 1 else 50
				@warning_ignore("integer_division")
				var divisor := int(int(pc.get("navLevel", 1)) / 5) + 3
				@warning_ignore("integer_division")
				var damage := mini(10, int((100 - nav_s) / divisor) + 1) + s.rng.random(2)
				if (int(ship.get("flags", 0)) & Uw2Flags.ShipFlag["STORMPROOF"]) == 0:
					damage *= 5
				sv["durability"] = int(sv.get("durability", 0)) - mini(int(sv.get("durability", 0)), damage)
				@warning_ignore("integer_division")
				var h := int(damage / 2)
				sv["propulsion"] = int(sv.get("propulsion", 0)) - mini(int(sv.get("propulsion", 0)), h)
				sv["turn"] = int(sv.get("turn", 0)) - mini(int(sv.get("turn", 0)), h)
				var mx := maxi(int(stype.get("durability", 10)) >> 2, int(sv.get("maxDurability", 10)) - 1)
				sv["maxDurability"] = mx
				sv["durability"] = mini(mx, int(sv["durability"]))
				if int(sv["durability"]) > 0:
					continue
				if cap == hid:
					ending_code = Uw2Flags.EndingCode["BAD_STORM"]
					return {"notices": out_notices, "ending": ending_code}
				var sname := str(ship.get("name", ""))
				if (int(pc.get("portrait", 0)) & Uw2Flags.Portrait["COMPOSED"]) == 0:
					var base_n := crew_say_notice(s, 0x166, 0x167, [sname])
					var resc := s.msgs.message_string(Uw2MessageId.RESCUE_SURVIVOR, [str(pc.get("givenName", ""))]) if s.msgs != null else ""
					if not resc.is_empty():
						base_n["text"] = str(base_n.get("text", "")) + "\n" + resc
					s.buildings.remove_ship(i)
					out_notices.append(base_n)
				else:
					_drop_hero_ship(s, i)
					out_notices.append(crew_say_notice(s, 0x166, 0x167, [sname]))
			Uw2WorldHelpers.update_fleet_strength(fl)
		g["portFlags"] = int(g.get("portFlags", 0)) | Uw2Flags.SeaWind["STRENGTH_MASK"]
		if (int(g["weather"]) & Uw2Flags.Weather["PROTECTED"]) == 0 and (s.rng.random(8) == 0 or (int(g["portFlags"]) & Uw2Flags.SeaWind["WEATHER_ZONE"]) == 0):
			if s.audio != null:
				s.audio.sfx_off()
			g["weather"] = int(g["weather"]) & ~Uw2Flags.Weather["KIND_MASK"]
			out_notices.append(crew_say_notice(s, 0x168, 0x169))
		s.sea_panel()
	elif wk == 2:
		var cell := s.wind_at(s.hero_fl())
		if (int(g["weather"]) & Uw2Flags.Weather["PROTECTED"]) == 0 and s.rng.random(20) == 0 and int(cell["w_str"]) > 0:
			g["weather"] = int(g["weather"]) & ~Uw2Flags.Weather["KIND_MASK"]
			out_notices.append(crew_say_notice(s, 0x16A, 0x16B))
		g["portFlags"] = int(g.get("portFlags", 0)) & ~Uw2Flags.SeaWind["STRENGTH_MASK"]
	elif wk == 3:
		if (int(g["weather"]) & Uw2Flags.Weather["PROTECTED"]) == 0 and (s.rng.random(30) == 0 or (int(g["portFlags"]) & Uw2Flags.SeaWind["WEATHER_ZONE"]) == 0):
			g["weather"] = int(g["weather"]) & ~Uw2Flags.Weather["KIND_MASK"]
			out_notices.append({"speaker_id": crew_speaks_id(s), "text": s.msgs.message_string(Uw2MessageId.FOG_CLEARED)})
	return {"notices": out_notices, "ending": ending_code}
