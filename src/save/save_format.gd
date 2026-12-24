class_name Uw2SaveFormat
extends RefCounted
## Save format uw2-save-v4 serializer/deserializer compatible with web/Electron exports.

const SAVE_FORMAT := "uw2-save-v4"
const SAVE_VERSION := 4
const SAVE_SLOTS_COUNT := 10

static func save_date(g: Dictionary) -> Dictionary:
	var year := 1501 + int(g.get("year", 0))
	var month := int(g.get("month", 0)) + 1
	var day := int(g.get("day", 0)) + 1
	var date_str := "%d-%02d-%02d" % [year, month, day]
	return { "year": year, "month": month, "day": day, "dateStr": date_str }

static func build_summary(save_state: Dictionary, saved_at: String = "") -> Dictionary:
	var g: Dictionary = save_state.get("globals", {})
	var hero_id := int(g.get("hero", 0))
	var persons: Array = save_state.get("tables", {}).get("persons", [])
	var hero_name := ""
	if hero_id >= 0 and hero_id < persons.size() and persons[hero_id] is Dictionary:
		var rec: Dictionary = persons[hero_id]
		var given := str(rec.get("givenName", ""))
		var family := str(rec.get("familyName", ""))
		hero_name = ("%s %s" % [given, family] if (not given.is_empty() and not family.is_empty()) else given + family).strip_edges()

	var d := save_date(g)
	var time_val := int(g.get("time", 0))
	var port_id: Variant = g.get("port", null)
	var port_name := "海上"
	if port_id != null:
		var pid := int(port_id)
		var ports: Array = save_state.get("tables", {}).get("ports", [])
		if pid >= 0 and pid < ports.size() and ports[pid] is Dictionary:
			port_name = Uw2TextUtil.clean_text(ports[pid].get("name", ""))
		if port_name.is_empty():
			port_name = "港口#%d" % pid

	return {
		"campaign": str(save_state.get("campaign", "uw2")),
		"heroId": hero_id,
		"heroName": hero_name,
		"dateStr": d["dateStr"],
		"year": d["year"],
		"month": d["month"],
		"day": d["day"],
		"time": time_val,
		"portId": port_id,
		"portName": port_name,
		"money": int(g.get("money", 0)),
		"savedAt": saved_at if not saved_at.is_empty() else Time.get_datetime_string_from_system(true),
	}

static func capture_manual_save(state: Uw2GameState) -> Dictionary:
	## captureManualSave: sets lastPort=TOTAL_PORTS in snapshot only.
	var snap := state.capture_named_state()
	var g: Dictionary = snap.get("globals", {})
	if g.get("port", null) != null and g.get("lastPort", null) != null:
		g["lastPort"] = Uw2WorldHelpers.TOTAL_PORTS
	return snap

static func extract_extra_logs(save_state: Dictionary) -> Array:
	var logs: Variant = save_state.get("extraTradeLogs", [])
	return (logs as Array).duplicate(true) if logs is Array else []

static func named_world_from_save(save_state: Dictionary) -> Dictionary:
	var named := save_state.duplicate(true)
	named.erase("modelVersion")
	named.erase("extraTradeLogs")
	named["format"] = "uw2-world-5"
	return named

static func save_state_from_named_world(named_world: Dictionary, extra_logs: Array = []) -> Dictionary:
	var st := named_world.duplicate(true)
	st.erase("format")
	st["modelVersion"] = 5
	if not extra_logs.is_empty():
		st["extraTradeLogs"] = extra_logs.duplicate(true)
	return st
