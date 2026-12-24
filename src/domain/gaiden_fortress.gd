class_name Uw2GaidenFortress
extends RefCounted
## Sea Fortress rules

const FORTRESS_CORE_TYPE := 25
const FORTRESS_TURRET_MAX := 31
const GAIDEN_FORTRESS_BATTLE_UNAVAILABLE := -1

const SEA_FORTRESS_HEX_OFFSETS := [
	Vector2i(0, 0),
	Vector2i(0, -1),
	Vector2i(1, -1),
	Vector2i(1, 0),
	Vector2i(0, 1),
	Vector2i(-1, 0),
	Vector2i(-1, -1),
]

static func is_sea_fortress_type(type_id: int) -> bool:
	return type_id >= FORTRESS_CORE_TYPE and type_id <= FORTRESS_TURRET_MAX

static func is_sea_fortress_core(type_id: int) -> bool:
	return type_id == FORTRESS_CORE_TYPE

static func fortress_sprite_index(type_id: int, destroyed: bool) -> int:
	var part := clampi(type_id - FORTRESS_CORE_TYPE, 0, 6)
	return (7 if destroyed else 0) + part

static func map_fortress_battle_result(battle_result: int) -> int:
	if battle_result == 4 or battle_result == 6:
		return 0
	if battle_result in [1, 2, 3, 8, 9]:
		return 2
	if battle_result == 5 or battle_result == 7:
		return 1
	return GAIDEN_FORTRESS_BATTLE_UNAVAILABLE

static func is_fortress_core_protected(st: Uw2GameState, combat: Uw2BattleState, target_b: int) -> bool:
	if st == null or not st.is_gaiden or combat == null:
		return false
	var ship_d: Dictionary = combat.ship(target_b)
	var slot_ref := int(ship_d.get("slotRef", 0))
	if slot_ref <= 0:
		return false
	var sv := Uw2WorldHelpers.ship_slot_by_ref(st, slot_ref)
	var type_id := int(st.ship(int(sv.get("ship", 0))).get("type", 0))
	if not is_sea_fortress_core(type_id):
		return false
	var side_idx := (int(ship_d.get("affiliation", 0)) >> 4) & 3
	var e_id := side_idx + 1
	var b := int(combat.fleet(e_id).get("flagshipId", 0))
	while b != 0:
		var bs := combat.ship(b)
		var ts_ref := int(bs.get("slotRef", 0))
		if ts_ref > 0:
			var tv := Uw2WorldHelpers.ship_slot_by_ref(st, ts_ref)
			var tt := int(st.ship(int(tv.get("ship", 0))).get("type", 0))
			if tt > FORTRESS_CORE_TYPE and tt <= FORTRESS_TURRET_MAX and int(tv.get("durability", 0)) > 0 and int(tv.get("crew", 0)) > 0 and (int(bs.get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0:
				return true
		b = int(bs.get("nextShipId", 0))
	return false

static func prepare_sea_fortress_enemy_fleet(st: Uw2GameState, boss_person_id: int = 60) -> void:
	var boss := st.person(boss_person_id)
	var fl := st.fleet(int(boss.get("fleet", 0)))
	if fl.is_empty():
		return
	var h_fl := Uw2WorldHelpers.hero_fleet(st)
	fl["x"] = int(h_fl.get("x", 0))
	fl["y"] = int(h_fl.get("y", 0))
	fl["subX"] = int(h_fl.get("subX", 0))
	fl["subY"] = int(h_fl.get("subY", 0))
	fl["flags"] = (int(fl.get("flags", 0)) | Uw2Flags.FleetFlag["AT_SEA"]) & ~Uw2Flags.FleetFlag["IN_PORT"]
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.fleet_ship_slot(fl, i)
		if i < 7:
			var ship_idx := 65 + i
			var type_id := FORTRESS_CORE_TYPE + i
			var stype := st.ship_type(type_id)
			var dur := int(stype.get("durability", 70))
			sv["ship"] = ship_idx
			sv["durability"] = dur
			sv["maxDurability"] = dur
			sv["turn"] = 0
			sv["propulsion"] = 0
			sv["guns"] = 0 if i == 0 else int(stype.get("maxGuns", 100))
			sv["crew"] = 300 if i == 0 else 200
			sv["flags"] = Uw2Flags.ShipSlotFlag["ACTIVE"] | (0 if i == 0 else 7)
			var sr := st.ship(ship_idx)
			sr["type"] = type_id
			sr["flags"] = Uw2Flags.ShipFlag["LARGE"]
			sr["maxGuns"] = int(stype.get("maxGuns", 100))
			sr["maxCrew"] = 300 if i == 0 else 200
		else:
			sv["flags"] = 0
			sv["durability"] = 0
			sv["crew"] = 0
	Uw2WorldHelpers.update_fleet_strength(fl)
