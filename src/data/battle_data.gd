class_name Uw2BattleData
extends RefCounted
## Hex neighbor deltas and coastal tile bitmasks

const HEX_NEIGHBORS := [
	{"dx": 0, "even": -1, "odd": -1},
	{"dx": 1, "even": -1, "odd": 0},
	{"dx": 1, "even": 0, "odd": 1},
	{"dx": 0, "even": 1, "odd": 1},
	{"dx": -1, "even": 0, "odd": 1},
	{"dx": -1, "even": -1, "odd": 0},
]

const CANNON_GUNNERY := [
	{"range": 0, "hitScale": 0},
	{"range": 3, "hitScale": 20},
	{"range": 2, "hitScale": 14},
	{"range": 2, "hitScale": 10},
	{"range": 5, "hitScale": 10},
	{"range": 5, "hitScale": 4},
	{"range": 2, "hitScale": 4},
	{"range": 5, "hitScale": 20},
]

const GAIDEN_CANNON_GUNNERY := [
	{"range": 0, "hitScale": 0},
	{"range": 3, "hitScale": 20},
	{"range": 2, "hitScale": 14},
	{"range": 2, "hitScale": 10},
	{"range": 5, "hitScale": 10},
	{"range": 5, "hitScale": 4},
	{"range": 2, "hitScale": 4},
	{"range": 4, "hitScale": 20},
	{"range": 5, "hitScale": 20},
]

static func cannon_gunnery(kind: int, is_gaiden: bool = false) -> Dictionary:
	var table := GAIDEN_CANNON_GUNNERY if is_gaiden else CANNON_GUNNERY
	if kind >= 0 and kind < table.size():
		return table[kind]
	return table[0]

const BATTLE_COAST_TILES := [
	[0x01, 140], [0x02, 139], [0x03, 139], [0x04, 140], [0x06, 139], [0x07, 139],
	[0x08, 137], [0x09, 137], [0x0B, 140], [0x0F, 140], [0x10, 136], [0x14, 136],
	[0x16, 138], [0x17, 138], [0x20, 140], [0x28, 137], [0x29, 137], [0x2B, 140],
	[0x2F, 140], [0x40, 134], [0x60, 134], [0x68, 135], [0x69, 135], [0x80, 140],
	[0x90, 136], [0x94, 136], [0x96, 138], [0x97, 138], [0xC0, 134], [0xD0, 133],
	[0xD4, 133], [0xE0, 134], [0xE8, 135], [0xE9, 135], [0xF0, 133], [0xF4, 133],
]

static var _coast_map: Dictionary = {}

static func coast_by_mask() -> Dictionary:
	if _coast_map.is_empty():
		for pair in BATTLE_COAST_TILES:
			_coast_map[int(pair[0])] = int(pair[1])
	return _coast_map
