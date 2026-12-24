class_name Uw2BattleState
extends RefCounted
## Naval Battle 52x48 hex grid state

const BATTLE_WIDTH := 52
const BATTLE_HEIGHT := 48
const BATTLE_CELLS := BATTLE_WIDTH * BATTLE_HEIGHT
const BATTLE_FLEETS := 4
const SHIPS_PER_FLEET := 10
const MAX_BATTLE_STEPS := 10
const NO_DIRECTION := 15
const BATTLE_VIEW_COLS := 13
const BATTLE_VIEW_ROWS := 12
const BATTLE_NIGHTFALL := 63
const MAX_MOMENTUM := 100
const TURN_MOMENTUM := 50
const ROUTE_MARK := 0x80

const ShipOrder := {
	"OFFENSIVE": 0x01,
	"ATTACK": 0x02,
	"CONCENTRATE": 0x04,
	"RETREAT": 0x08,
	"GUNNERY": 0x10,
	"FLAGSHIP": 0x20,
	"OUT": 0x40,
	"HAS_TARGET": 0x80,
	"MOVE_MASK": 0x0F,
	"SIGNALS": 0x0D,
}

const BattleCell := {
	"TILE_MASK": 0x1F,
	"SIDE_A": 0x20,
	"SIDE_B": 0x40,
	"BLOCKED": 0x80,
	"OCCUPIED": 0xE0,
	"LAND": 0x84,
}

const MoveCell := {
	"DIR_MASK": 0x0F,
	"REACHABLE": 0x10,
	"MARKED": 0x80,
	"TARGET": 0x40,
	"CAN_SHOOT": 0x02,
	"CAN_BOARD": 0x01,
}

const Affiliation := {
	"INDEX_MASK": 0x0F,
	"REINFORCEMENT_SLOT": 0x20,
	"REINFORCEMENT": 0x40,
	"PLAYER_SIDE": 0x80,
}

const DirPick := {
	"BACK": 0x80,
	"CANCEL": 0xFF,
}

const BattleEndReason := {
	"ONGOING": 0,
	"NIGHTFALL": 1,
	"ENEMY_RETREATED": 2,
	"PLAYER_RETREATED": 3,
	"ENEMY_DEFEATED": 4,
	"PLAYER_DEFEATED": 5,
	"ENEMY_FLAGSHIP_CAPTURED": 6,
	"PLAYER_FLAGSHIP_CAPTURED": 7,
	"CANCELLED": 8,
	"SURRENDERED": 9,
}

var fleets: Array = []
var ships: Array = []
var terrain: PackedByteArray = PackedByteArray()
var movement: PackedByteArray = PackedByteArray()
var threat: PackedByteArray = PackedByteArray()
var attack_value: PackedByteArray = PackedByteArray()
var camera := Vector2i.ZERO
var wind_dir: int = 0
var wind_str: int = 0
var wind_dir_costs: Array[int] = [0, 0, 0, 0, 0, 0]

var route: Array[int] = []
var candidate_route: Array[int] = []
var route_cells: Array[int] = []
var route_directions: Array[int] = []
var route_step: int = 0
var destination: int = 0
var fewest_turns: int = NO_DIRECTION
var cpu_target_id: int = 0
var active_ship_id: int = 0
var active_fleet_id: int = 0
var player_attacks: int = 0
var friendly_strength: int = 0
var enemy_strength: int = 0
var duel_health: int = 100
var duel_opponent_ref: int = 0
var end_reason: int = 0

func _init() -> void:
	for _i in range(BATTLE_FLEETS + 1):
		fleets.append({"flagshipId": 0, "currentShipId": 0, "fleetRef": -1, "admiralId": 255, "shipCount": 0})
	for _i in range(BATTLE_FLEETS * SHIPS_PER_FLEET + 1):
		ships.append({
			"captainRef": 0, "slotRef": 0, "cell": 0, "targetId": 0, "nextShipId": 0,
			"direction": 0, "momentum": 0, "orders": 0, "affiliation": 0,
			"ammo": 0, "hitByDistance": [0, 0, 0, 0, 0], "range": 0, "power": 0, "morale": 0,
		})
	terrain.resize(BATTLE_CELLS)
	movement.resize(BATTLE_CELLS)
	threat.resize(BATTLE_CELLS)
	attack_value.resize(BATTLE_CELLS)
	route.resize(MAX_BATTLE_STEPS); route.fill(NO_DIRECTION)
	candidate_route.resize(MAX_BATTLE_STEPS); candidate_route.fill(NO_DIRECTION)
	route_cells.resize(MAX_BATTLE_STEPS + 1); route_cells.fill(0)
	route_directions.resize(MAX_BATTLE_STEPS + 1); route_directions.fill(0)

func fleet(id: int) -> Dictionary:
	return fleets[id] if id >= 0 and id < fleets.size() else fleets[0]

func ship(id: int) -> Dictionary:
	return ships[id] if id >= 0 and id < ships.size() else ships[0]
