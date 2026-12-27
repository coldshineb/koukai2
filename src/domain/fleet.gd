class_name Uw2FleetRules
extends RefCounted
## Pure ship cargo, weight, daily supply, speed, and resale value formulas

## Shipyard asking price for a ship before the half-price resale cut.
## `ship` is the ship record (type / material flags), `ship_type` its type table row,
## `price_index` the current port's 0..100-ish market index (from Uw2BuildingsLogic.price_index).
static func calc_ship_price(ship: Dictionary, ship_type: Dictionary, price_index: int) -> int:
	var base := int(ship_type.get("price", 0))
	@warning_ignore("integer_division")
	var q := int(base * 4 / 5)
	@warning_ignore("integer_division")
	var r := int(base * (int(ship.get("flags", 0)) & Uw2Flags.ShipFlag["MATERIAL_MASK"]) / 10)
	@warning_ignore("integer_division")
	return int(((q + r) * (price_index + 50)) / 100) * 10

## Coin actually received when selling a ship at the shipyard (half of asking price).
static func calc_ship_resale(ship: Dictionary, ship_type: Dictionary, price_index: int) -> int:
	@warning_ignore("integer_division")
	return int(calc_ship_price(ship, ship_type, price_index) / 2)

static func daily_supply_cost(crew: int, ration: int, landed: bool = false) -> int:
	var denom := 200 if landed else 100
	@warning_ignore("integer_division")
	return int(floorf(float(crew * ration) / float(denom))) + 1

static func calc_cargo_used(water: int, food: int, lumber: int, ammo: int, cargo_goods: Array, cargo_amts: Array) -> int:
	@warning_ignore("integer_division")
	var v: int = int(food / 10) + lumber + ammo + int(water / 10)
	for k in range(mini(5, cargo_goods.size())):
		if cargo_goods[k] != null:
			v += int(cargo_amts[k])
	return v

static func calc_ship_load_total(cargo_used: int, gun_weight: int, guns: int, crew: int) -> int:
	@warning_ignore("integer_division")
	var g: int = int((gun_weight * guns) / 10)
	return cargo_used + g + crew

static func calc_ship_speed(p: Dictionary) -> int:
	var speed_rate := int(p.get("speedRate", 0))
	var propulsion := int(p.get("propulsion", 0))
	var sail_ratio := int(p.get("sailRatio", 0))
	var crew := int(p.get("crew", 0))
	var min_crew := int(p.get("minCrew", 1))
	if min_crew <= 0:
		min_crew = 1
	var load_total := int(p.get("loadTotal", 0))
	var capacity := int(p.get("capacity", 1))
	if capacity <= 0:
		capacity = 1
	var cap_nav := int(p.get("captainNavLevel", 0))
	var cap_sail := int(p.get("captainSailing", 0))

	@warning_ignore("integer_division")
	var speed: int = int((speed_rate * propulsion * 4) / 150)
	@warning_ignore("integer_division")
	var q: int = int((sail_ratio * crew) / min_crew)
	var a := mini(100, q)
	@warning_ignore("integer_division")
	var c: int = mini(150, 180 - int((100 * load_total) / capacity))
	@warning_ignore("integer_division")
	var x: int = int((a * speed) / 100)
	speed = int(floorf(float(x * c) / 100.0))
	@warning_ignore("integer_division")
	var v: int = mini(30, int((cap_nav * speed) / 10) + speed)
	@warning_ignore("integer_division")
	return mini(40, int((cap_sail * v) / 75))
