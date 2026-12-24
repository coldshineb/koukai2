class_name Uw2GameState
extends RefCounted
## Live game state holding NamedWorldState dictionary and convenience accessors.

var data: Dictionary = {}
var campaign: String = "uw2"
var extra_trade_logs: Array = []

static func from_named_world(named_world: Dictionary) -> Uw2GameState:
	var st := Uw2GameState.new()
	st.restore_named_state(named_world)
	return st

func restore_named_state(named_world: Dictionary) -> void:
	data = named_world.duplicate(true)
	campaign = str(data.get("campaign", "uw2"))
	extra_trade_logs = []

func capture_named_state() -> Dictionary:
	var snap: Dictionary = data.duplicate(true)
	snap["format"] = "uw2-world-5"
	snap["campaign"] = campaign
	return snap

func globals() -> Dictionary:
	return data["globals"]

func party() -> Dictionary:
	return data["party"]

func tables() -> Dictionary:
	return data["tables"]

func runtime() -> Dictionary:
	return data["runtime"]

func hero_id() -> int:
	return int(globals().get("hero", 0))

func person(id: int) -> Dictionary:
	var arr: Array = tables()["persons"]
	return arr[id] if id >= 0 and id < arr.size() else {}

func hero_person() -> Dictionary:
	return person(hero_id())

func port(id: int) -> Dictionary:
	var arr: Array = tables()["ports"]
	return arr[id] if id >= 0 and id < arr.size() else {}

func fleet(id: int) -> Dictionary:
	var arr: Array = tables()["fleets"]
	return arr[id] if id >= 0 and id < arr.size() else {}

var is_gaiden: bool:
	get:
		return campaign == "gaiden"

func get_global(key: String, fallback: Variant = null) -> Variant:
	return globals().get(key, fallback)

func set_global(key: String, val: Variant) -> void:
	globals()[key] = val

func get_port(id: int) -> Dictionary:
	return port(id)

func get_port_economy(id: int) -> Dictionary:
	var arr: Variant = tables().get("portEconomy", [])
	if arr is Array and id >= 0 and id < arr.size() and arr[id] is Dictionary:
		return arr[id]
	return {}

func get_hero_data() -> Dictionary:
	var hd_arr: Variant = tables().get("heroData", [])
	var hid := hero_id()
	if hd_arr is Array and hid >= 0 and hid < hd_arr.size() and hd_arr[hid] is Dictionary:
		return hd_arr[hid]
	return {}

func get_item(id: int) -> Dictionary:
	var arr: Variant = tables().get("items", [])
	if arr is Array and id >= 0 and id < arr.size() and arr[id] is Dictionary:
		return arr[id]
	return {}

func get_person(id: int) -> Dictionary:
	return person(id)

func get_hero_person() -> Dictionary:
	return hero_person()

func get_port_npc(i: int) -> Dictionary:
	var npcs: Variant = runtime().get("portNpcs", [])
	if npcs is Array and i >= 0 and i < npcs.size() and npcs[i] is Dictionary:
		return npcs[i]
	return {"x": 0, "y": 0, "d": 0}

func set_port_npc(i: int, d: int, x: int, y: int) -> void:
	var npcs: Variant = runtime().get("portNpcs", [])
	if npcs is Array and i >= 0 and i < npcs.size():
		npcs[i] = {"x": x, "y": y, "d": d}

func ship(id: int) -> Dictionary:
	var arr: Array = tables().get("ships", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func ship_type(id: int) -> Dictionary:
	var arr: Array = tables().get("shipTypes", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func crew_slot(slot: int) -> Dictionary:
	var arr: Array = tables().get("crewSlots", [])
	return arr[slot] if slot >= 0 and slot < arr.size() and arr[slot] is Dictionary else {}

func noble(id: int) -> Dictionary:
	var arr: Array = tables().get("nobles", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func barmaid(id: int) -> Dictionary:
	var arr: Array = tables().get("barmaids", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func discovery(id: int) -> Dictionary:
	var arr: Array = tables().get("discoveries", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func region_price(id: int) -> Dictionary:
	var arr: Array = tables().get("regionPrices", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func used_ship_cache(id: int) -> Dictionary:
	var arr: Array = tables().get("usedShipCache", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func country(id: int) -> Dictionary:
	var arr: Array = tables().get("countries", [])
	return arr[id] if id >= 0 and id < arr.size() and arr[id] is Dictionary else {}

func inventory(i: int) -> Variant:
	var arr: Array = party().get("inventory", [])
	return arr[i] if i >= 0 and i < arr.size() else null

func set_inventory(i: int, v: Variant) -> void:
	var arr: Array = party().get("inventory", [])
	if i >= 0 and i < arr.size():
		arr[i] = v

func party_crew(i: int) -> Variant:
	var arr: Array = party().get("crewIds", [])
	return arr[i] if i >= 0 and i < arr.size() else null

func set_party_crew(i: int, v: Variant) -> void:
	var arr: Array = party().get("crewIds", [])
	if i >= 0 and i < arr.size():
		arr[i] = v
