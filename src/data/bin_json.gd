class_name Uw2BinJson
extends RefCounted
## Binary/JSON tile run and world map decoders

const ENTRANCES := [
	"market",
	"tavern",
	"shipyard",
	"wharf",
	"inn",
	"palace",
	"guild",
	"house",
	"bank",
	"itemShop",
	"church",
	"fortuneTeller",
]

const TERRAIN_CODE := {
	"water": 0,
	"grass": 1,
	"sand": 2,
	"plaza": 3,
}

static func decode_tile_runs(runs: Array) -> PackedByteArray:
	var total := 0
	for item in runs:
		total += int(item[1]) if (item is Array and item.size() >= 2) else 1
	var out := PackedByteArray()
	out.resize(total)
	var idx := 0
	for item in runs:
		if item is Array and item.size() >= 2:
			var tile := int(item[0]) & 0xFF
			var count := int(item[1])
			for _k in range(count):
				out[idx] = tile
				idx += 1
		else:
			out[idx] = int(item) & 0xFF
			idx += 1
	return out

static func decode_collision_runs(packed: Dictionary) -> PackedByteArray:
	var lengths: Variant = packed.get("runLengths", [])
	var total := 0
	if lengths is Array:
		for n in lengths:
			total += int(n)
	var out := PackedByteArray()
	out.resize(total)
	var val := 1 if bool(packed.get("startsBlocked", false)) else 0
	var idx := 0
	if lengths is Array:
		for n in lengths:
			var count := int(n)
			for _k in range(count):
				out[idx] = val
				idx += 1
			val ^= 1
	return out

static func decode_terrain_runs(runs: Array, total_expected: int) -> PackedByteArray:
	var out := PackedByteArray()
	out.resize(total_expected)
	var idx := 0
	for item in runs:
		if idx >= total_expected:
			break
		if item is Array and item.size() >= 2:
			var raw_code: Variant = item[0]
			var code := int(TERRAIN_CODE.get(str(raw_code), int(raw_code) if (raw_code is int or raw_code is float) else 0)) & 0xFF
			var count := mini(int(item[1]), total_expected - idx)
			for _k in range(count):
				out[idx] = code
				idx += 1
		else:
			var code := int(TERRAIN_CODE.get(str(item), int(item) if (item is int or item is float) else 0)) & 0xFF
			out[idx] = code
			idx += 1
	return out

const DIRECTIONS := {"N": 0, "NE": 1, "E": 2, "SE": 3, "S": 4, "SW": 5, "W": 6, "NW": 7}

const SEA_ENCOUNTERS := {
	"loseQuarterCrew": 0,
	"reduceCaptainsCourage": 1,
	"loseNonFlagshipAndCaptain": 2,
	"dialogueOnly": 3,
	"raiseFleetMorale": 4,
	"halveNonFlagshipPropulsion": 5,
	"clearFleetCargo": 6,
	"reduceFleetMorale": 7,
	"halveNonFlagshipDurability": 8,
	"reduceHeroLuck": 9,
}

static var _cached_world_bytes: PackedByteArray = PackedByteArray()
static var _cached_wind_cur: Dictionary = {}
static var _cached_map_nodes: Array = []
static var _cached_monsters: Array = []

static func load_world_map_bytes() -> PackedByteArray:
	if _cached_world_bytes.is_empty():
		var raw: Variant = Uw2Assets.load_json("res://assets/data/worldmap.json")
		if raw is Dictionary:
			_cached_world_bytes = decode_world_map_bytes(raw)
	return _cached_world_bytes

static func load_wind_cur() -> Dictionary:
	if _cached_wind_cur.is_empty():
		var raw: Variant = Uw2Assets.load_json("res://assets/data/windcur.json")
		if raw is Dictionary:
			_cached_wind_cur = decode_wind_cur_json(raw)
	return _cached_wind_cur

static func load_map_nodes() -> Array:
	if _cached_map_nodes.is_empty():
		var raw: Variant = Uw2Assets.load_json("res://assets/data/mapnodes.json")
		if raw is Dictionary and raw.get("nodes", []) is Array:
			_cached_map_nodes = raw["nodes"]
	return _cached_map_nodes

static func load_monsters() -> Array:
	if _cached_monsters.is_empty():
		var raw: Variant = Uw2Assets.load_json("res://assets/data/monster.json")
		if raw is Dictionary and raw.get("encounters", []) is Array:
			_cached_monsters = raw["encounters"]
	return _cached_monsters

static func decode_wind_cur_json(j: Dictionary) -> Dictionary:
	var parse_grid := func(g: Dictionary, extra_key: String) -> Dictionary:
		var dirs: Array = g.get("direction", [])
		var strs: Array = g.get("strength", [])
		var ext: Array = g.get(extra_key, [])
		var dir_out := []
		var str_out := []
		var ext_out := []
		for r in range(dirs.size()):
			var d_row: Array = dirs[r]
			var s_row: Array = strs[r] if r < strs.size() else []
			var e_row: Array = ext[r] if r < ext.size() else []
			var dr := []
			var sr := []
			var er := []
			for c in range(d_row.size()):
				dr.append(int(DIRECTIONS.get(str(d_row[c]), 0)))
				sr.append(int(s_row[c]) if c < s_row.size() else 0)
				er.append(int(e_row[c]) if c < e_row.size() else 0)
			dir_out.append(dr)
			str_out.append(sr)
			ext_out.append(er)
		return {"dir": dir_out, "str": str_out, "extra": ext_out}
	return {
		"rows": int(j.get("rows", 15)),
		"cols": int(j.get("cols", 30)),
		"summerWind": parse_grid.call(j.get("summerWind", {}), "weatherRisk"),
		"winterWind": parse_grid.call(j.get("winterWind", {}), "weatherRisk"),
		"current": parse_grid.call(j.get("current", {}), "hazardKind"),
	}

static func decode_world_map_bytes(raw: Dictionary) -> PackedByteArray:
	if raw.has("bands"):
		var bands: Array = raw.get("bands", [])
		var s_rows := int(raw.get("sectorRows", 45))
		var s_cols := int(raw.get("sectorColumns", 30))
		var s_w := int(raw.get("sectorWidth", 12))
		var s_h := int(raw.get("sectorHeight", 12))
		var sector_bytes := s_w * s_h
		var out := PackedByteArray()
		out.resize(bands.size() * s_rows * s_cols * sector_bytes)
		var p := 0
		for band in bands:
			for row in band:
				for sector in row:
					if sector is int or sector is float:
						var tv := int(sector) & 0xFF
						for _k in range(sector_bytes):
							out[p] = tv
							p += 1
					elif sector is Array:
						for run in sector:
							if run is Array and run.size() >= 2:
								var tv := int(run[0]) & 0xFF
								var cnt := int(run[1])
								for _k in range(cnt):
									out[p] = tv
									p += 1
							else:
								out[p] = int(run) & 0xFF
								p += 1
		return out
	return PackedByteArray()

static func decode_world_map_json(raw: Dictionary) -> Dictionary:
	if raw.has("bands"):
		return {"bytes": decode_world_map_bytes(raw)}
	var chunks := PackedByteArray()
	var raw_chunks: Variant = raw.get("chunks", [])
	if raw_chunks is Array:
		for entry in raw_chunks:
			if entry is Dictionary:
				var tiles: Variant = entry.get("tileRuns", [])
				if tiles is Array:
					chunks.append_array(decode_tile_runs(tiles))
	var layout_dict: Variant = raw.get("layout", {})
	var block_runs: Variant = layout_dict.get("blockRuns", []) if layout_dict is Dictionary else []
	return {
		"land": PackedByteArray(),
		"layout": decode_tile_runs(block_runs) if block_runs is Array else PackedByteArray(),
		"chunks": chunks,
	}
