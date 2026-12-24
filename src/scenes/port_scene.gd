class_name Uw2PortScene
extends RefCounted
## Port scene state, layout decoding, NPC patrol/talk, hero movement and entry triggers.

const P_VIEW := 24
const P_MAP_W := 96
const P_VIEW_MAX := P_MAP_W - P_VIEW
const PORT_NPC_NONE := 0xFF
const PORT_NPC_HIDDEN := 0x100

const GAIDEN_EXTRA_HOUSES := {
	4: {
		"spriteKey": "house_res|7x5|7:4",
		"x": 45, "y": 86, "w": 7, "h": 5,
		"doorX": 49, "doorY": 90,
		"roadRects": [[49, 90, 2, 1], [42, 86, 3, 7], [43, 91, 9, 2]],
	},
	8: {
		"spriteKey": "house_res|7x5|7:4",
		"x": 65, "y": 37, "w": 7, "h": 5,
		"doorX": 69, "doorY": 41,
		"roadRects": [[69, 41, 2, 1], [63, 42, 9, 5], [67, 47, 4, 9]],
	},
}

static var _shared_layouts: Dictionary = {}

var game_state: Uw2GameState
var art: Uw2ArtRegistry
var messages: Uw2Messages
var audio: Uw2AudioManager
var rng: Uw2Rng
var story_runner: Uw2StoryRunner
var gaiden_assets: Uw2GaidenAssets = null

var port: int = 255
var time_slot: int = 24
var nations: Array[String] = []
var goods: Array[String] = []
var months: Array[String] = []

var entrances: Dictionary = {}
var layout_base_map: PackedByteArray = PackedByteArray()
var solid_map: PackedByteArray = PackedByteArray()
var ground_map: PackedByteArray = PackedByteArray()
var ground_map_version: int = 0
var port_layout: Dictionary = {}

var phase: int = 0
var toggle: int = 0
var talk_cool: int = 10
var needle: int = 2
var view_buf_offset: int = 0
var last_dir: int = 2
var last_talk_code: int = 0
var need_npc_clean: bool = false
var npc_frames: Array[int] = [0, 0, 0, 0]
var raw_cutscene_camera: bool = false
var cutscene_cam_pos: Vector2 = Vector2(-1.0, -1.0)
var hide_npcs: bool = false
var override_hero_sprite_row: int = -1
var hide_hero_sprite: bool = false
var extra_cutscene_sprites: Array[Dictionary] = []

var pm_target: int = -1
var pending_cmd: Variant = null

signal hero_talk_requested(code: int, text: String, speaker: String)
signal building_closed_requested(k: int, label: String, text: String, art_url: String)
signal building_entered(k: int, cost: int)
signal state_changed

var vx: int:
	get:
		return int(game_state.get_global("portViewX", 0))
	set(v):
		game_state.set_global("portViewX", v)

var vy: int:
	get:
		return int(game_state.get_global("portViewY", 0))
	set(v):
		game_state.set_global("portViewY", v)

var hx: int:
	get:
		return int(game_state.get_global("heroWinX", 12))
	set(v):
		game_state.set_global("heroWinX", v)

var hy: int:
	get:
		return int(game_state.get_global("heroWinY", 12))
	set(v):
		game_state.set_global("heroWinY", v)

func _init(p_state: Uw2GameState, p_art: Uw2ArtRegistry, p_msgs: Uw2Messages, p_audio: Uw2AudioManager, p_rng: Uw2Rng = null) -> void:
	game_state = p_state
	art = p_art
	messages = p_msgs
	audio = p_audio
	rng = p_rng if p_rng != null else Uw2Rng.new()
	for c_s in Uw2NameCatalog.COUNTRIES:
		nations.append(str(c_s))
	for g_s in Uw2NameCatalog.GOODS:
		goods.append(str(g_s))
	for i in range(12):
		months.append(str(i + 1))
	for k_name in Uw2BinJson.ENTRANCES:
		entrances[k_name] = [255, 255]
	_ensure_layouts_loaded()

static func _ensure_layouts_loaded() -> Dictionary:
	if _shared_layouts.is_empty():
		var data: Variant = Uw2Assets.load_json("res://assets/data/port_layouts.json")
		if data is Dictionary:
			_shared_layouts = data
	return _shared_layouts

func get_layouts() -> Dictionary:
	return _ensure_layouts_loaded()

func sync_from_globals() -> void:
	var gp: Variant = game_state.get_global("port", null)
	port = 255 if gp == null else int(gp)
	time_slot = int(game_state.get_global("time", 24))

func night() -> bool:
	return time_slot < 12 or time_slot >= 60

func port_mode_from_time() -> String:
	if time_slot >= 24 and time_slot < 48:
		return "day"
	if time_slot >= 12 and time_slot < 24:
		return "dawn"
	if time_slot >= 48 and time_slot < 60:
		return "dusk"
	return "night"

func port_bgm() -> void:
	if audio == null:
		return
	var song_table := [0, 0, 0, 1, 2, 1, 1, 1, 1, 2, 3, 4, 4]
	var song := 15
	if port < 100:
		var eco: Dictionary = game_state.get_port_economy(port)
		var reg := clampi(int(eco.get("priceRegion", 0)), 0, song_table.size() - 1)
		song = song_table[reg] + 10
	audio.play_song(song, false)

func entrance(k: int) -> Array[int]:
	if k < 0 or k >= Uw2BinJson.ENTRANCES.size():
		return [255, 255]
	var raw: Variant = entrances.get(Uw2BinJson.ENTRANCES[k], [255, 255])
	if raw is Array and raw.size() >= 2:
		return [int(raw[0]), int(raw[1])]
	return [255, 255]

func door_entry_y(ey: int) -> int:
	if ey <= 0 or ey >= PORT_NPC_NONE:
		return ey
	var has_layout := not solid_map.is_empty() or not port_layout.is_empty()
	return ey - 1 if has_layout else ey

func is_open(k: int) -> bool:
	match k:
		0, 2, 5, 6, 8:
			return time_slot >= 12 and time_slot < 60
		1:
			return time_slot < 12 or time_slot >= 24
		9:
			if time_slot >= 24 and time_slot < 60:
				return true
			return time_slot >= 6 and time_slot < 9
		10:
			return time_slot >= 12
		11:
			return time_slot >= 48
		_:
			return true

func load_port(port_id: int) -> void:
	port = port_id
	game_state.set_global("port", port_id)
	time_slot = int(game_state.get_global("time", 24))
	var layout_pack := get_layouts()
	var ports_arr: Variant = layout_pack.get("ports", [])
	var styles_arr: Variant = layout_pack.get("styles", [])
	var pid := mini(port_id, 100)
	if not (ports_arr is Array) or pid < 0 or pid >= ports_arr.size():
		return
	var rec: Dictionary = ports_arr[pid]
	var style_id := int(rec.get("styleId", 0))
	var style_pack: Dictionary = styles_arr[style_id] if (styles_arr is Array and style_id >= 0 and style_id < styles_arr.size()) else {}

	layout_base_map = PackedByteArray()
	layout_base_map.resize(P_MAP_W * P_MAP_W)
	var base_codes: Variant = style_pack.get("baseTileCodes", [])
	if base_codes is Array and not base_codes.is_empty():
		var fill_code := int(base_codes[0]) & 0xFF
		layout_base_map.fill(fill_code)

	var col_dict: Variant = rec.get("collision", {})
	if col_dict is Dictionary and not col_dict.is_empty():
		solid_map = Uw2BinJson.decode_collision_runs(col_dict)
	else:
		solid_map = PackedByteArray()

	var t_runs: Variant = rec.get("terrainRuns", [])
	if t_runs is Array and not t_runs.is_empty():
		ground_map = Uw2BinJson.decode_terrain_runs(t_runs, P_MAP_W * P_MAP_W)
	else:
		ground_map = PackedByteArray()

	for key in Uw2BinJson.ENTRANCES:
		entrances[key] = [255, 255]
	var rec_ent: Variant = rec.get("entrances", {})
	if rec_ent is Dictionary:
		for key in Uw2BinJson.ENTRANCES:
			var pt: Variant = rec_ent.get(key, null)
			if pt is Array and pt.size() >= 2:
				entrances[key] = [int(pt[0]), int(pt[1])]

	var uv_rects: Variant = style_pack.get("spriteUvRects", {})
	var blds: Array[Dictionary] = []
	var rec_blds: Variant = rec.get("buildings", [])
	if rec_blds is Array and uv_rects is Dictionary:
		for b in rec_blds:
			if not (b is Dictionary):
				continue
			var sk := str(b.get("spriteKey", ""))
			var uv: Variant = uv_rects.get(sk, null)
			if uv is Array and uv.size() >= 4:
				blds.append({
					"x": float(b.get("x", 0)),
					"y": float(b.get("y", 0)),
					"w": float(b.get("width", 1)),
					"h": float(b.get("height", 1)),
					"uvRect": [float(uv[0]), float(uv[1]), float(uv[2]), float(uv[3])],
				})

	var ships: Array[Dictionary] = []
	var rec_ships: Variant = rec.get("mooredShips", [])
	if rec_ships is Array:
		for sh in rec_ships:
			if sh is Dictionary:
				ships.append({
					"spriteIdx": int(sh.get("spriteIndex", 0)),
					"x": float(sh.get("x", 0)),
					"y": float(sh.get("y", 0)),
					"size": float(sh.get("size", 2)),
				})

	var props: Array[Dictionary] = []
	var prop_atlas: Variant = layout_pack.get("propAtlas", {})
	var prop_defs: Variant = layout_pack.get("propDefs", [])
	var sc_places: Variant = rec.get("sceneryPlacements", [])
	if sc_places is Array and prop_atlas is Dictionary and prop_defs is Array:
		var p_cols := maxi(1, int(prop_atlas.get("cols", 4)))
		var p_rows := maxi(1, int(prop_atlas.get("rows", 3)))
		var cell_px := maxi(1, int(prop_atlas.get("cellPx", 256)))
		var pad_u := 1.0 / float(p_cols * cell_px)
		var pad_v := 1.0 / float(p_rows * cell_px)
		for row in sc_places:
			if not (row is Array) or row.size() < 4:
				continue
			var p_idx := int(row[0])
			if p_idx < 0 or p_idx >= prop_defs.size():
				continue
			var pdef: Dictionary = prop_defs[p_idx]
			@warning_ignore("integer_division")
			var pcol := int(pdef.get("atlasColumn", p_idx % p_cols))
			@warning_ignore("integer_division")
			var prow := int(pdef.get("atlasRow", int(p_idx / p_cols)))
			props.append({
				"x": float(row[1]),
				"y": float(row[2]),
				"size": float(row[3]) * float(pdef.get("baseSize", 1.0)),
				"ground": bool(pdef.get("renderOnGround", false)),
				"uvRect": [
					float(pcol) / float(p_cols) + pad_u,
					float(prow) / float(p_rows) + pad_v,
					float(pcol + 1) / float(p_cols) - pad_u,
					float(prow + 1) / float(p_rows) - pad_v,
				],
			})

	# Gaiden extra house overlays in ports 4 (Algiers Pirate HQ) & 8 (Genoa Berti House)
	#,151-177 and:17-38.
	if game_state.is_gaiden and GAIDEN_EXTRA_HOUSES.has(pid):
		var extra: Dictionary = GAIDEN_EXTRA_HOUSES[pid]
		var sk := str(extra["spriteKey"])
		var uv: Variant = uv_rects.get(sk, null) if uv_rects is Dictionary else null
		var ex_x := int(extra["x"])
		var ex_y := int(extra["y"])
		var ex_w := int(extra["w"])
		var ex_h := int(extra["h"])
		var door_x := int(extra["doorX"])
		var door_y := int(extra["doorY"])
		if int(entrances["house"][0]) >= 95:
			entrances["house"] = [door_x, door_y]
		if uv is Array and uv.size() >= 4:
			if not solid_map.is_empty():
				for yy in range(maxi(0, ex_y), mini(P_MAP_W, ex_y + ex_h)):
					for xx in range(maxi(0, ex_x), mini(P_MAP_W, ex_x + ex_w)):
						var is_door_gap := yy == ex_y + ex_h - 1 and (xx == door_x or xx == door_x + 1)
						if not is_door_gap:
							solid_map[yy * P_MAP_W + xx] = 1
			var road_rects: Variant = extra.get("roadRects", [])
			if not ground_map.is_empty() and road_rects is Array:
				for rr in road_rects:
					if not (rr is Array) or rr.size() < 4:
						continue
					var rx := int(rr[0])
					var ry := int(rr[1])
					var rw := int(rr[2])
					var rh := int(rr[3])
					for yy in range(maxi(0, ry), mini(P_MAP_W, ry + rh)):
						for xx in range(maxi(0, rx), mini(P_MAP_W, rx + rw)):
							var off := yy * P_MAP_W + xx
							if solid_map.is_empty() or solid_map[off] == 0:
								ground_map[off] = 3
			blds.append({
				"x": float(ex_x),
				"y": float(ex_y),
				"w": float(ex_w),
				"h": float(ex_h),
				"uvRect": [float(uv[0]), float(uv[1]), float(uv[2]), float(uv[3])],
			})

	ground_map_version += 1
	port_layout = {
		"style": style_id,
		"buildings": blds,
		"ships": ships,
		"props": props,
	}

	view_buf_offset = vy * P_MAP_W + vx

func enter_port(port_id: int = -1, init_spawn: bool = false) -> void:
	var prev_last_port: Variant = game_state.get_global("lastPort", null)
	if port_id >= 0:
		load_port(port_id)
	else:
		sync_from_globals()
		if port < 255:
			load_port(port)
	var changed_port: bool = (prev_last_port == null) or (int(prev_last_port) != port)
	var entering_from_sea: bool = (prev_last_port == null)
	if init_spawn or (changed_port and entering_from_sea) or hero_blocked() != 0:
		var wh := entrance(3)
		var ex := wh[0]
		var ey := door_entry_y(wh[1])
		if ex < P_MAP_W - 1 and ey < P_MAP_W - 1:
			var sx := clampi(ex - 12, 0, P_VIEW_MAX)
			var sy := clampi(ey - 13, 0, P_VIEW_MAX)
			vx = sx
			vy = sy
			hx = clampi(ex - sx, 0, P_VIEW - 2)
			hy = clampi(ey - sy + 1, 0, P_VIEW - 2)
			view_buf_offset = sy * P_MAP_W + sx
	if changed_port:
		if entering_from_sea or init_spawn:
			init_npcs()
		game_state.set_global("lastPort", port)
		talk_cool = 10
	if int(npc(5)["d"]) == 0 and int(npc(7)["d"]) == 0:
		init_npcs()
	if not night():
		place_npcs_cleanly()
	compass(2)
	draw_hero(hx, hy, 2)
	port_bgm()

func npc(i: int) -> Dictionary:
	return game_state.get_port_npc(i)

func set_npc(i: int, d: int, x: int, y: int) -> void:
	game_state.set_port_npc(i, d, x, y)

func out_of_view(x: int, y: int) -> bool:
	return not (vx <= x and vx + P_VIEW - 1 > x and vy <= y and vy + P_VIEW - 1 > y)

func blocked_at(i: int) -> int:
	if solid_map.is_empty() or i < 0 or i + 1 >= solid_map.size():
		return 1
	return 1 if ((solid_map[i] | solid_map[i + 1]) != 0) else 0

func hero_blocked() -> int:
	return blocked_at((hy + vy) * P_MAP_W + hx + vx + P_MAP_W)

func collide(self_idx: int, x: int, y: int) -> int:
	if night():
		return 0
	for b in range(8):
		if b == self_idx:
			continue
		var n := npc(b)
		var nx := int(n["x"])
		var ny := int(n["y"])
		var nd := int(n["d"])
		if nx - 1 <= x and nx + 1 >= x and ny - 1 <= y and ny + 1 >= y:
			return 7 if (b > 3 and nd == 2) else (b + 1)
	if self_idx == -1:
		return 0
	var hero_wx := hx + vx
	var hero_wy := hy + vy
	if hero_wx >= x - 1 and hero_wx <= x + 1 and hero_wy >= y - 1 and hero_wy <= y + 1:
		return 1
	return 0

func init_npcs() -> void:
	var skip := 0
	for i in range(4):
		if i == 3:
			skip += 1
		var ent := entrance(skip + i)
		var x := ent[0]
		var y := ent[1]
		if x >= PORT_NPC_NONE or y >= PORT_NPC_NONE:
			set_npc(i, 2, PORT_NPC_HIDDEN, PORT_NPC_HIDDEN)
			set_npc(i + 4, i, PORT_NPC_HIDDEN, PORT_NPC_HIDDEN)
			continue
		set_npc(i, 2, x - 2, y + 1)
		set_npc(i + 4, i, x + 2, y + 1)
		if i == 2:
			set_npc(i, 2, x, y)
			set_npc(i + 4, i, PORT_NPC_HIDDEN, PORT_NPC_HIDDEN)
	var pr := game_state.get_port(port)
	var nation := int(pr.get("region", 0)) & int(Uw2Flags.PortRegion["OWNER_MASK"])
	if not night() and nation < 6:
		var hero_nation := int(game_state.get_hero_person().get("face", 0)) & int(Uw2Flags.PersonFace["NATION_MASK"])
		var wh := entrance(3)
		var wy := door_entry_y(wh[1])
		var treaties: Variant = game_state.country(nation).get("treaties", [])
		var tr_val := int(treaties[hero_nation]) if (treaties is Array and hero_nation >= 0 and hero_nation < treaties.size()) else 0
		if not (nation == 2 and Uw2WorldHelpers.is_miranda_ottoman_disguised(game_state)) and (tr_val & int(Uw2Flags.TreatyFlag["BLOCKADE"])) != 0 and (wh[0] - hx == vx) and (wy - hy - vy + 1 == 0):
			for i in range(3):
				set_npc(i + 4, 2, (i - 1) * 2 + wh[0], (i % 2) + wy + 2)

func _is_road_tile(px: int, py: int) -> bool:
	if px < 2 or py < 2 or px > P_MAP_W - 4 or py > P_MAP_W - 4:
		return false
	if blocked_at((py + 1) * P_MAP_W + px) != 0:
		return false
	var idx := (py + 1) * P_MAP_W + px
	if idx + 1 >= ground_map.size():
		return false
	return int(ground_map[idx]) == 3 and int(ground_map[idx + 1]) == 3

func _clear_row_for_npc(x: int, py: int) -> bool:
	if py < 2 or py > P_MAP_W - 4:
		return false
	for cx in range(x - 2, x + 3):
		if blocked_at((py + 1) * P_MAP_W + cx) != 0:
			return false
	return true

func _clear_col_for_npc(px: int, y: int) -> bool:
	if px < 2 or px > P_MAP_W - 4:
		return false
	for cy in range(y - 2, y + 3):
		if blocked_at((cy + 1) * P_MAP_W + px) != 0:
			return false
	return true

func npc_safe_spot(x: int, y: int, allow_wall_side: bool = false) -> bool:
	if ground_map.is_empty() or solid_map.is_empty():
		return true
	if not _is_road_tile(x, y):
		return false
	for k in range(12):
		var e := entrance(k)
		var dx := e[0]
		var raw_dy := e[1]
		if dx >= PORT_NPC_NONE or raw_dy >= PORT_NPC_NONE:
			continue
		var ey := door_entry_y(raw_dy)
		if absi(x - dx) <= 2 and absi(y - ey) <= 2:
			return false
		if absi(x - dx) <= 2 and absi(y - raw_dy) <= 2:
			return false
	if (_clear_row_for_npc(x, y - 2) or _clear_row_for_npc(x, y + 2)) and (_clear_col_for_npc(x - 2, y) or _clear_col_for_npc(x + 2, y)):
		return true
	if allow_wall_side and blocked_at(y * P_MAP_W + x) != 0 and _clear_row_for_npc(x, y + 2):
		return true
	return false

func place_npcs_cleanly() -> void:
	if ground_map.is_empty() or solid_map.is_empty():
		return
	if port >= 100:
		for idx in range(8):
			var cur := npc(idx)
			set_npc(idx, int(cur["d"]), PORT_NPC_HIDDEN, PORT_NPC_HIDDEN)
		return
	if int(npc(5)["d"]) == 1:
		set_npc(5, 1, PORT_NPC_HIDDEN, PORT_NPC_HIDDEN)
	var taken: Array[Vector2i] = []
	var non_guard_taken: Array[Vector2i] = []
	var preserved_guards: Dictionary = {}
	for idx in range(4, 8):
		var cur := npc(idx)
		var cx := int(cur["x"])
		var cy := int(cur["y"])
		if int(cur["d"]) == 2 and cx < P_MAP_W - 2 and cy < P_MAP_W - 2 and blocked_at((cy + 1) * P_MAP_W + cx) == 0:
			preserved_guards[idx] = true
			taken.append(Vector2i(cx, cy))
	var door_targets: Array[Vector2i] = []
	for k in range(12):
		var e := entrance(k)
		if e[0] < P_MAP_W - 1 and e[1] < P_MAP_W - 1:
			door_targets.append(Vector2i(e[0], door_entry_y(e[1])))
	var sx := vx + hx
	var sy := vy + hy
	var npc_blk := PackedByteArray()
	npc_blk.resize(P_MAP_W * P_MAP_W)
	var seen := PackedByteArray()
	seen.resize(P_MAP_W * P_MAP_W)
	var q := PackedInt32Array()
	q.resize(P_MAP_W * P_MAP_W)
	var run_bfs := func(extra_x: int, extra_y: int) -> void:
		npc_blk.fill(0)
		for pt in non_guard_taken:
			for oy in range(maxi(0, pt.y - 1), mini(P_MAP_W - 2, pt.y + 1) + 1):
				for ox in range(maxi(0, pt.x - 1), mini(P_MAP_W - 2, pt.x + 1) + 1):
					npc_blk[oy * P_MAP_W + ox] = 1
		if extra_x >= 0:
			for oy in range(maxi(0, extra_y - 1), mini(P_MAP_W - 2, extra_y + 1) + 1):
				for ox in range(maxi(0, extra_x - 1), mini(P_MAP_W - 2, extra_x + 1) + 1):
					npc_blk[oy * P_MAP_W + ox] = 1
		seen.fill(0)
		var head := 0
		var tail := 0
		var start := sy * P_MAP_W + sx
		if start >= 0 and start < P_MAP_W * P_MAP_W:
			q[tail] = start
			tail += 1
			seen[start] = 1
		while head < tail:
			var cur := q[head]
			head += 1
			var cx := cur % P_MAP_W
			@warning_ignore("integer_division")
			var cy := int(cur / P_MAP_W)
			if cy > 0:
				var nid := cur - P_MAP_W
				if seen[nid] == 0 and npc_blk[nid] == 0 and blocked_at(cur) == 0:
					seen[nid] = 1; q[tail] = nid; tail += 1
			if cx < P_MAP_W - 2:
				var nid := cur + 1
				if seen[nid] == 0 and npc_blk[nid] == 0 and blocked_at(nid + P_MAP_W) == 0:
					seen[nid] = 1; q[tail] = nid; tail += 1
			if cy < P_MAP_W - 2:
				var nid := cur + P_MAP_W
				if seen[nid] == 0 and npc_blk[nid] == 0 and blocked_at(nid + P_MAP_W) == 0:
					seen[nid] = 1; q[tail] = nid; tail += 1
			if cx > 0:
				var nid := cur - 1
				if seen[nid] == 0 and npc_blk[nid] == 0 and blocked_at(nid + P_MAP_W) == 0:
					seen[nid] = 1; q[tail] = nid; tail += 1
	run_bfs.call(-1, -1)
	var reachable_doors: Array[Vector2i] = []
	for dt in door_targets:
		var di := dt.y * P_MAP_W + dt.x
		if di >= 0 and di < seen.size() and seen[di] != 0:
			reachable_doors.append(dt)
	var bfs_all_doors_reachable := func(cand_x: int, cand_y: int) -> bool:
		if reachable_doors.is_empty():
			return true
		run_bfs.call(cand_x, cand_y)
		for dt in reachable_doors:
			if seen[dt.y * P_MAP_W + dt.x] == 0:
				return false
		return true
	var free_from_taken := func(tx: int, ty: int) -> bool:
		for pt in taken:
			if absi(pt.x - tx) <= 3 and absi(pt.y - ty) <= 3:
				return false
		return true
	var uw2_npc_anchor := [0, 1, 2, 4, 0, 1, 2, 4]
	var fallback_anchors: Array[int] = []
	for fk in [0, 1, 4, 3, 2, 6, 8, 9]:
		if entrance(fk)[0] < P_MAP_W - 1:
			fallback_anchors.append(fk)
	var walk_room_dirs := func(tx: int, ty: int) -> int:
		var dirs := 0
		for off: Vector2i in [Vector2i(0, -1), Vector2i(1, 0), Vector2i(0, 1), Vector2i(-1, 0)]:
			var nx: int = tx + off.x
			var ny: int = ty + off.y
			if nx >= 0 and ny >= 0 and nx < P_MAP_W - 2 and ny < P_MAP_W - 2 and blocked_at((ny + 1) * P_MAP_W + nx) == 0 and npc_safe_spot(nx, ny, false):
				dirs += 1
		return dirs
	for idx in range(8):
		if preserved_guards.has(idx):
			continue
		var cur := npc(idx)
		var cur_d := int(cur["d"])
		if int(cur["x"]) >= PORT_NPC_NONE or int(cur["y"]) >= PORT_NPC_NONE:
			continue
		var pref_k: int = uw2_npc_anchor[idx]
		var k: int = pref_k if entrance(pref_k)[0] < P_MAP_W - 1 else (fallback_anchors[idx % maxi(1, fallback_anchors.size())] if not fallback_anchors.is_empty() else 3)
		var ent := entrance(k)
		var door_x := ent[0]
		var ay := ent[1]
		var is_standing := idx >= 4
		var found := false
		var best := Vector2i(-1, -1)
		var dy_order := [0, 1, 2] if is_standing else [2, 3, 1, 4]
		var side_order := [-3, 3, -4, 4, -5, 5, -6, 6] if is_standing else [-3, 3, -4, 4, -5, 5, -6, 6, -7, 7, -8, 8]
		var min_dir_list := [0] if is_standing else [2, 1, 0]
		for min_dirs in min_dir_list:
			for dy in dy_order:
				for side in side_order:
					var tx := door_x + int(side)
					var ty := ay + int(dy)
					if npc_safe_spot(tx, ty, is_standing) and (is_standing or int(walk_room_dirs.call(tx, ty)) >= int(min_dirs)) and bool(free_from_taken.call(tx, ty)) and bool(bfs_all_doors_reachable.call(tx, ty)):
						best = Vector2i(tx, ty)
						found = true
						break
				if found:
					break
			if found:
				break
			for r in range(1, 29):
				for oy in range(-r, r + 1):
					for ox in range(-r, r + 1):
						if absi(ox) != r and absi(oy) != r:
							continue
						var tx := door_x + ox
						var ty := ay + oy
						if npc_safe_spot(tx, ty, is_standing) and (is_standing or int(walk_room_dirs.call(tx, ty)) >= int(min_dirs)) and bool(free_from_taken.call(tx, ty)) and bool(bfs_all_doors_reachable.call(tx, ty)):
							best = Vector2i(tx, ty)
							found = true
							break
					if found:
						break
				if found:
					break
			if found:
				break
		if found:
			set_npc(idx, cur_d, best.x, best.y)
			taken.append(best)
			non_guard_taken.append(best)
		else:
			set_npc(idx, cur_d, PORT_NPC_HIDDEN, PORT_NPC_HIDDEN)

func npcs() -> void:
	if night():
		need_npc_clean = true
		init_npcs()
		return
	if need_npc_clean:
		need_npc_clean = false
		place_npcs_cleanly()
	for i in range(4, 8):
		var n := npc(i)
		var nx := int(n["x"])
		var ny := int(n["y"])
		if out_of_view(nx, ny):
			npc_frames[i - 4] = (toggle ^ i) & 1
		else:
			npc_frames[i - 4] = rng.random(2)
	for i in range(4):
		var n := npc(i)
		var nx := int(n["x"])
		var ny := int(n["y"])
		if nx == PORT_NPC_HIDDEN or ny == PORT_NPC_HIDDEN:
			continue
		var can_step := func(tx: int, ty: int) -> bool:
			var stay_on_road := ground_map.is_empty() or npc_safe_spot(tx, ty, false)
			return collide(i, tx, ty) == 0 and tx >= 0 and ty >= 0 and tx < P_MAP_W - 2 and ty < P_MAP_W - 2 and blocked_at((ty + 1) * P_MAP_W + tx) == 0 and stay_on_road
		var step_delta := func(d: int) -> Vector2i:
			if (d & 1) != 0:
				return Vector2i(nx + 1 if d == 1 else nx - 1, ny)
			return Vector2i(nx, ny - 1 if d == 0 else ny + 1)
		var cur_d := int(n["d"])
		var dir := rng.random(4) if rng.random(10) == 0 else cur_d
		var nd := cur_d
		if rng.random(3) == 0:
			var pt: Vector2i = step_delta.call(dir)
			if bool(can_step.call(pt.x, pt.y)):
				nx = pt.x
				ny = pt.y
				nd = dir
			else:
				for cd in [dir ^ 2, (dir + 1) & 3, (dir + 3) & 3]:
					var cpt: Vector2i = step_delta.call(cd)
					if bool(can_step.call(cpt.x, cpt.y)):
						nd = cd
						break
		set_npc(i, nd, nx, ny)

func compass(dir: int) -> void:
	needle = dir

func draw_hero(_x: int, _y: int, dir: int) -> void:
	last_dir = dir
	phase ^= 0x280

func door_at() -> int:
	var x := hx + vx
	var y := hy + vy
	for k in range(12):
		var e := entrance(k)
		if e[0] == x and door_entry_y(e[1]) == y:
			return k
	return -1

func step_out_of_closed_door() -> void:
	var wx := vx + hx
	var wy := vy + hy
	if wy + 1 >= P_MAP_W - 1 or blocked_at((wy + 2) * P_MAP_W + wx) != 0:
		return
	hy += 1
	if hy > 18 and vy < P_VIEW_MAX:
		hy -= 1
		vy += 1
	elif hy >= P_VIEW - 1:
		hy = 22
		if vy < P_VIEW_MAX:
			vy += 1
	view_buf_offset = vy * P_MAP_W + vx
	draw_hero(hx, hy, 0)

func build_talk_payload(code: int) -> Dictionary:
	var p := game_state.get_port(port)
	var p_name := Uw2TextUtil.clean_text(str(p.get("name", "")))
	var nation := int(p.get("region", 0)) & int(Uw2Flags.PortRegion["OWNER_MASK"])
	var text := ""
	match code:
		1:
			if port < 100:
				text = messages.message_string(Uw2MessageId.DUKE_RESIDENCE_HINT + port)
			else:
				text = messages.message_string(Uw2MessageId.RARE_SHIP_VISIT, [p_name])
		2:
			var day := int(game_state.get_global("day", 0))
			text = messages.message_string((day % 10) + 0x276)
		3:
			var cache: Variant = game_state.tables().get("usedShipCache", [])
			var used: Variant = null
			if cache is Array and not cache.is_empty():
				var c0: Variant = cache[0]
				if c0 is Dictionary:
					var st_arr: Variant = c0.get("shipTypes", [])
					if st_arr is Array:
						for st_item in st_arr:
							if st_item != null and int(st_item) != 255:
								used = int(st_item)
								break
				elif c0 is Array:
					for st_item in c0:
						if st_item != null and int(st_item) != 255:
							used = int(st_item)
							break
			if used != null:
				var sname := Uw2TextUtil.clean_text(str(game_state.ship(int(used) + 40).get("name", "")))
				text = messages.message_string(Uw2MessageId.USED_SHIP_AVAILABLE, [sname])
			else:
				text = messages.message_string(Uw2MessageId.USED_SHIPS_SOLD_OUT)
		4:
			text = messages.message_string(nation + 0x26F)
		5:
			if port >= 100:
				text = messages.message_string(Uw2MessageId.RARE_SHIP_VISIT, [p_name])
			elif _is_capital():
				var nat_s := nations[nation] if nation < nations.size() else ""
				text = messages.message_string(Uw2MessageId.INTRODUCE_CAPITAL, [nat_s, p_name])
			elif nation != 6:
				var nat_s := nations[nation] if nation < nations.size() else ""
				var rel := "殖民地" if (int(p.get("region", 0)) & int(Uw2Flags.PortRegion["COLONY"])) != 0 else "同盟"
				text = messages.message_string(Uw2MessageId.INTRODUCE_NATIONAL_PORT, [nat_s, rel, p_name])
			else:
				text = messages.message_string(Uw2MessageId.INTRODUCE_PORT, [p_name])
		6:
			text = messages.message_string((port % 3) + 0x26B)
		7:
			var hero := game_state.get_hero_person()
			var nat_idx := int(hero.get("face", 0)) & int(Uw2Flags.PersonFace["NATION_MASK"])
			var nat_s := nations[nat_idx] if nat_idx < nations.size() else ""
			text = messages.message_string(Uw2MessageId.NATIONALITY_LANDING_FORBIDDEN, [nat_s])
		8:
			text = messages.message_string(Uw2MessageId.MERCHANT_GREETING)
			var g_v: Variant = game_state.get_port_economy(port).get("specialtyGood", null) if port < 100 else null
			var g_name := ""
			if g_v != null:
				var gi := int(g_v)
				if game_state.is_gaiden and gaiden_assets != null:
					var gn: Variant = gaiden_assets.script_names.get("goods", null)
					if gn is Array and gi >= 0 and gi < gn.size():
						g_name = Uw2TextUtil.clean_text(str(gn[gi]))
				if g_name.is_empty() and gi >= 0 and gi < goods.size():
					g_name = goods[gi]
			if not g_name.is_empty():
				text += "\n" + messages.message_string(Uw2MessageId.PORT_SPECIALTY, [g_name])
			else:
				text += "\n" + messages.message_string(Uw2MessageId.NO_PORT_SPECIALTY)
	var speaker := "卫兵" if code == 7 else ("市民" if code == 6 else "港内行人")
	return {"speaker": speaker, "text": text}

func _is_capital() -> bool:
	var countries: Variant = game_state.tables().get("countries", [])
	if countries is Array:
		for i in range(mini(6, countries.size())):
			var c: Variant = countries[i]
			if c is Dictionary and int(c.get("capitalPort", -1)) == port:
				return true
	return false

func move_step(dir: int) -> int:
	var dx := 1 if dir == 1 else (-1 if dir == 3 else 0)
	var dy := 1 if dir == 2 else (-1 if dir < 1 else 0)
	var face := dir
	var ox := hx
	var oy := hy
	var step_x := dx
	var step_y := dy
	if not (ox + dx < 0 or ox + dx >= P_VIEW - 1 or oy + dy < 0 or oy + dy >= P_VIEW - 1):
		var code := collide(-1, vx + ox + dx, oy + vy + dy)
		if code != 0 and (code != last_talk_code or talk_cool >= 3):
			last_talk_code = code
			talk_cool = 0
			var payload := build_talk_payload(code)
			hero_talk_requested.emit(code, str(payload["text"]), str(payload["speaker"]))
			return 0
		if talk_cool < 10:
			talk_cool += 1
		hx += dx
		hy += dy
		if hero_blocked() != 0 or collide(-1, hx + vx, hy + vy) != 0:
			var plus := _try_side(ox, oy, dx, dy, 1)
			var minus := _try_side(ox, oy, dx, dy, -1)
			if plus == 20 and minus == 20:
				hx = ox
				hy = oy
				step_y = dy
				step_x = dx
			else:
				if plus < minus:
					step_x = dy
					step_y = dx
				else:
					step_x = -dy
					step_y = -dx
				hx = ox + step_x
				hy = oy + step_y
		if (step_x == -1 and hx < 4 and vx != 0) or (step_x == 1 and hx > 18 and vx != P_VIEW_MAX):
			hx -= step_x
			if vx + step_x >= 0 and vx + step_x < P_VIEW_MAX + 1:
				vx += step_x
		if (step_y == -1 and hy < 4 and vy != 0) or (step_y == 1 and hy > 18 and vy != P_VIEW_MAX):
			hy -= step_y
			if vy + step_y >= 0 and vy + step_y < P_VIEW_MAX + 1:
				vy += step_y
		face = 0 if step_y < 0 else (2 if step_y > 0 else (1 if step_x >= 0 else 3))
	view_buf_offset = vy * P_MAP_W + vx
	compass(face)
	toggle ^= 1
	draw_hero(hx, hy, face)
	npcs()
	state_changed.emit()
	return 1

func _try_side(ox: int, oy: int, dx: int, dy: int, sgn: int) -> int:
	for k in range(1, 20):
		hy = oy + sgn * dx * k
		hx = ox + sgn * dy * k
		var map_x := hx + vx
		var map_y := hy + vy
		if map_x < 0 or map_x >= P_MAP_W - 1 or map_y < 0 or map_y >= P_MAP_W - 1:
			return 20
		if hero_blocked() != 0 or collide(-1, map_x, map_y) != 0:
			return 20
		map_y += dy
		map_x += dx
		if map_x < 0 or map_x >= P_MAP_W - 1 or map_y < 0 or map_y >= P_MAP_W - 1:
			return 20
		hx += dx
		hy += dy
		if hero_blocked() == 0 and collide(-1, hx + vx, hy + vy) == 0:
			return k
	return 20

func colony_church() -> bool:
	return port < 100 and int(port_layout.get("style", 0)) == 2

func step_enter_door() -> Dictionary:
	var k := door_at()
	if k < 0:
		return {"entered": false, "cost": 0, "k": -1}
	if not is_open(k):
		if not solid_map.is_empty():
			step_out_of_closed_door()
		var lbl := Uw2SpeakerNames.get_port_building_label(k, game_state.is_gaiden, port, colony_church())
		var url := art.building_url(14 if (k == 10 and colony_church()) else k)
		var txt := messages.message_string(Uw2MessageId.BUILDING_CLOSED)
		building_closed_requested.emit(k, lbl, txt, url)
		state_changed.emit()
		return {"entered": false, "cost": 0, "k": k, "closed": true}
	var cost := rng.random(3) + 2
	return {"entered": true, "cost": cost, "k": k}
