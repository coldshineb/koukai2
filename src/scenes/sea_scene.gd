class_name Uw2SeaScene
extends RefCounted
## Sea sailing state, worldmap buffer/decoding, continuous motion, wind/weather, daily ticks, docking & discoveries.

const HEADING_STEPS := [
	Vector2i(0, -1), Vector2i(1, -1), Vector2i(1, 0), Vector2i(1, 1),
	Vector2i(0, 1), Vector2i(-1, 1), Vector2i(-1, 0), Vector2i(-1, -1),
]
const DOCK_OFFSETS := [
	Vector2i(-1, -2), Vector2i(0, -2), Vector2i(1, -2),
	Vector2i(-2, -1), Vector2i(-2, 0), Vector2i(-2, 1),
	Vector2i(2, -1), Vector2i(2, 0), Vector2i(2, 1),
	Vector2i(-1, 2), Vector2i(0, 2), Vector2i(1, 2),
]
const LANDING_OFFSETS := [
	Vector2i(0, -1), Vector2i(1, -1), Vector2i(2, 0), Vector2i(2, 1),
	Vector2i(1, 2), Vector2i(0, 2), Vector2i(-1, 1), Vector2i(-1, 0),
]

const NAV_STEPS := [
	{"dx": 0, "dy": -1, "cost": 2},
	{"dx": 1, "dy": -1, "cost": 3},
	{"dx": 1, "dy": 0, "cost": 2},
	{"dx": 1, "dy": 1, "cost": 3},
	{"dx": 0, "dy": 1, "cost": 2},
	{"dx": -1, "dy": 1, "cost": 3},
	{"dx": -1, "dy": 0, "cost": 2},
	{"dx": -1, "dy": -1, "cost": 3},
]
const HEADING_BY_DELTA := [
	[7, 0, 1],
	[6, 8, 2],
	[5, 4, 3],
]
const NEAREST_EXACT := 0x8000
const USED_SHIPYARD_BY_COMMERCE := [0, 1, 18, 4, 5, 6, 2, 3, 19, 7, 8, 20, 12, 9, 21, 11, 10, 13]
const SEA_TEXT_CAPTAIN := "船长！"
const SEA_TEXT_FOUND_PORT := "发现%s港！\n"
const SEA_TEXT_FOUND_VILLAGE := "发现村落！\n"
const SEA_TEXT_SEA_EVENT := "船长！不得了啦！快看海面上！"

const SEA_TICK_HZ := 1193181.67 / 4096.0 * 53.0 / 256.0
const SEA_TICK_MS := 1000.0 / SEA_TICK_HZ
const SEA_STEP_MS := SEA_TICK_MS * 3.0

signal notice_requested(pic: int, text: String)
signal entered_sea
signal docked_at_port(port_id: int)
signal state_changed

var st: Uw2GameState
var art: Uw2ArtRegistry
var msgs: Uw2Messages
var audio: Uw2AudioManager
var rng: Uw2Rng
var port_scene: Uw2PortScene
var prefs: Uw2Prefs
var gaiden_assets: Uw2GaidenAssets = null

var wm: Uw2WorldMap
var fleet_ai: Uw2FleetAI
var physics: Uw2SeaPhysics
var buildings: Uw2BuildingsLogic
var nodes: Array = []
var monsters: Array = []

var sea_buf: PackedByteArray = PackedByteArray()
var path_buf: PackedInt32Array = PackedInt32Array()
var _last_path_cost: int = 0
var _last_path_entry_cell: int = -1
var _delegate_port_id: int = -1
var _hero_auto_cell_key: String = ""
var _hero_auto_dir: int = -1
var _delegate_direct_fallback: bool = false
var _last_direct_check_key: int = -1
var _daily_fleet_cursor: int = 0
var region: int = 0xFFFF
var item: int = 0xFF
var buf_origin_x: int = 0
var buf_origin_y: int = 0
var speed: int = 0
var sight: int = 0
var needle: int = 0
var sea_paused: bool = false
var sea_item_flags: int = 0
var land_flag: int = 1
var land_visit_id: int = 0
var sea_stats: Dictionary = {}
var sea_time_accum: float = 0.0
var _step_ms: float = SEA_STEP_MS
var _tick_count: int = 0
var _sea_chunk_cache: Dictionary = {}
var _decode_tmp: PackedByteArray = PackedByteArray()
var _prewarm_queue: Array[Vector2i] = []
var _disc_sig: int = -1
var _last_disc_scan_key: String = ""
var _disc_has_sight_cand: bool = true
var _hero_spd_key: String = ""
var _hero_spd8: PackedFloat32Array = PackedFloat32Array()
var _node_count: int = 0
var _node_x: PackedInt32Array = PackedInt32Array()
var _node_y: PackedInt32Array = PackedInt32Array()
var _node_link: PackedInt32Array = PackedInt32Array()
var _node_cost: PackedFloat32Array = PackedFloat32Array()
var _spfa_best: PackedFloat64Array = PackedFloat64Array()
var _spfa_next: PackedInt32Array = PackedInt32Array()
var _spfa_inq: PackedByteArray = PackedByteArray()
var _spfa_q: Array[int] = []
var _npc_spfa_cache: Dictionary = {} # goal_id -> [best: PackedFloat64Array, next: PackedInt32Array]
var _npc_spfa_order: Array[int] = []
var _region_base_buf: PackedInt32Array = PackedInt32Array()
var _region_land72: PackedByteArray = PackedByteArray()
var _region_block2x2: PackedByteArray = PackedByteArray()
var _region_cache_valid: bool = false
var _pf_b0: PackedInt32Array = PackedInt32Array()
var _pf_b1: PackedInt32Array = PackedInt32Array()
var _pf_b2: PackedInt32Array = PackedInt32Array()
var _pf_b3: PackedInt32Array = PackedInt32Array()
var _rw_dist: PackedInt32Array = PackedInt32Array()
var _rw_q: PackedInt32Array = PackedInt32Array()
var _is_land_cb: Callable = Callable()

var direction_x: Array = [0, 1, 1, 1, 0, -1, -1, -1]
var direction_y: Array = [-1, -1, 0, 1, 1, 1, 0, -1]

func _init(p_state: Uw2GameState, p_art: Uw2ArtRegistry, p_msgs: Uw2Messages, p_audio: Uw2AudioManager, p_rng: Uw2Rng, p_ps: Uw2PortScene, p_prefs: Uw2Prefs = null) -> void:
	st = p_state
	art = p_art
	msgs = p_msgs
	audio = p_audio
	rng = p_rng if p_rng != null else Uw2Rng.new()
	port_scene = p_ps
	prefs = p_prefs
	wm = Uw2WorldMap.new(Uw2BinJson.load_world_map_bytes())
	physics = Uw2SeaPhysics.new()
	fleet_ai = Uw2FleetAI.new(st, rng, prefs)
	fleet_ai.sea = self
	nodes = Uw2BinJson.load_map_nodes()
	_init_node_graph()
	monsters = Uw2BinJson.load_monsters()
	buildings = Uw2BuildingsLogic.new(st, st.globals(), msgs, art, null, rng, port_scene)
	sea_buf.resize(Uw2SeaMap.SEA_BUF_SIZE)
	path_buf.resize(0x8000)
	_region_base_buf.resize(72 * 72)
	_region_land72.resize(72 * 72)
	_region_block2x2.resize(72 * 72)
	_pf_b0.resize(16384)
	_pf_b1.resize(16384)
	_pf_b2.resize(16384)
	_pf_b3.resize(16384)
	_rw_dist.resize(72 * 72)
	_rw_q.resize(72 * 72 + 16)
	_is_land_cb = Callable(self, "is_sea_tile_land")

func _rebuild_region_cache() -> void:
	var buf_w := Uw2SeaMap.SEA_BUF_W
	var land_min: int = Uw2SeaMap.SeaTile["LAND_MIN"]
	for y in range(72):
		var src_row := y * buf_w
		var dst_row := y * 72
		for x in range(72):
			var is_l := 1 if sea_buf[src_row + x] >= land_min else 0
			_region_land72[dst_row + x] = is_l
			_region_base_buf[dst_row + x] = 0x801 if is_l != 0 else 0x800
	var left := item * Uw2SeaMap.SEA_PAGE_W + buf_origin_x
	var top := buf_origin_y
	for y in range(72):
		var row := y * 72
		for x in range(72):
			if x == 71 or y == 71:
				_region_block2x2[row + x] = 1 if land_at(left + x, top + y) else 0
			else:
				var idx := row + x
				_region_block2x2[idx] = 1 if (_region_land72[idx] != 0 or _region_land72[idx + 1] != 0 or _region_land72[idx + 72] != 0 or _region_land72[idx + 73] != 0) else 0
	_region_cache_valid = true

func _init_node_graph() -> void:
	_node_count = nodes.size()
	_node_x.resize(_node_count)
	_node_y.resize(_node_count)
	_node_link.resize(_node_count * 4)
	_node_cost.resize(_node_count * 4)
	_spfa_best.resize(_node_count)
	_spfa_next.resize(_node_count)
	_spfa_inq.resize(_node_count)
	for i in range(_node_count):
		var nd: Dictionary = nodes[i]
		_node_x[i] = int(nd.get("x", 0))
		_node_y[i] = int(nd.get("y", 0))
		var links: Array = nd.get("links", [])
		var costs: Array = nd.get("costs", [])
		var base := i * 4
		for k in range(4):
			var lk := -1
			var cs := 0.0
			if k < links.size() and links[k] != null:
				var raw_l := int(links[k])
				if raw_l != 0xFFFF and raw_l >= 0 and raw_l < _node_count:
					lk = raw_l
			if k < costs.size() and costs[k] != null:
				cs = float(costs[k])
			_node_link[base + k] = lk
			_node_cost[base + k] = cs

var hero_fleet_ref: int:
	get:
		return int(st.hero_person().get("fleet", 0))

func hero_fl() -> Dictionary:
	return Uw2WorldHelpers.hero_fleet(st)

func get_global_sea_tile(wx: int, wy: int) -> int:
	if wy < 0 or wy >= Uw2SeaMap.SEA_WORLD_H:
		return 0
	var gwx := posmod(wx, Uw2SeaMap.SEA_WORLD_W)
	@warning_ignore("integer_division")
	var wcol := int(gwx / Uw2SeaMap.SEA_CELL)
	@warning_ignore("integer_division")
	var wrow := int(wy / Uw2SeaMap.SEA_CELL)
	var key := wrow * Uw2SeaMap.SEA_CELL_COLS + wcol
	var chunk: PackedByteArray
	if _sea_chunk_cache.has(key):
		chunk = _sea_chunk_cache[key]
	else:
		chunk = PackedByteArray()
		wm.decode_chunk_24(st, wcol, wrow, chunk)
		if _sea_chunk_cache.size() > 400:
			_sea_chunk_cache.erase(_sea_chunk_cache.keys()[0])
		_sea_chunk_cache[key] = chunk
	return int(chunk[(wy % 24) * 24 + (gwx % 24)])

func queue_prewarm_around(wx: int, wy: int, col_radius: int = 2, row_radius: int = 2) -> void:
	check_invalidate_chunks()
	_prewarm_queue.clear()
	@warning_ignore("integer_division")
	var cw := int(posmod(wx, Uw2SeaMap.SEA_WORLD_W) / Uw2SeaMap.SEA_CELL)
	@warning_ignore("integer_division")
	var rw := int(clampi(wy, 0, Uw2SeaMap.SEA_WORLD_H - 1) / Uw2SeaMap.SEA_CELL)
	for dr in range(-row_radius, row_radius + 1):
		var rr := rw + dr
		if rr < 0 or rr >= Uw2SeaMap.SEA_CELL_ROWS:
			continue
		for dc in range(-col_radius, col_radius + 1):
			var cc := posmod(cw + dc, Uw2SeaMap.SEA_CELL_COLS)
			var key := rr * Uw2SeaMap.SEA_CELL_COLS + cc
			if not _sea_chunk_cache.has(key):
				_prewarm_queue.append(Vector2i(cc, rr))

func step_prewarm_chunk() -> bool:
	if _prewarm_queue.is_empty():
		return false
	var cell: Vector2i = _prewarm_queue.pop_front()
	var key := cell.y * Uw2SeaMap.SEA_CELL_COLS + cell.x
	if not _sea_chunk_cache.has(key):
		get_global_sea_tile(cell.x * Uw2SeaMap.SEA_CELL, cell.y * Uw2SeaMap.SEA_CELL)
	return not _prewarm_queue.is_empty()

func calc_disc_sig() -> int:
	var sig := 0
	for p in range(Uw2WorldHelpers.TOTAL_PORTS):
		if (int(st.port(p).get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) != 0:
			sig += 1
	for d in range(Uw2WorldHelpers.TOTAL_DISCOVERIES):
		if (int(st.discovery(d).get("flags", 0)) & Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"]) != 0:
			sig += 256
	return sig

func check_invalidate_chunks() -> bool:
	var s := calc_disc_sig()
	if s != _disc_sig:
		_disc_sig = s
		_sea_chunk_cache.clear()
		return true
	return false

func _world_cell_tile_land(wx: int, wy: int) -> int:
	if wy < 0 or wy >= Uw2SeaMap.SEA_WORLD_H:
		return 1
	var x := posmod(wx, Uw2SeaMap.SEA_WORLD_W)
	@warning_ignore("integer_division")
	var cell_x := int(x / 24)
	@warning_ignore("integer_division")
	var cell_y := int(wy / 24)
	@warning_ignore("integer_division")
	var it := int(cell_x / 30)
	var col := cell_x % 30
	@warning_ignore("integer_division")
	var sub_c := int((x % 24) / 2)
	@warning_ignore("integer_division")
	var sub_r := int((wy % 24) / 2)
	if wm.codes.is_empty():
		return 0
	var idx := (it * 1350 + cell_y * 30 + col) * 144 + sub_r * 12 + sub_c
	var v := int(wm.codes[idx]) if idx < wm.codes.size() else 0
	var quad := ((wy & 1) << 1) | (x & 1)
	if v < 0x10:
		return 1 if (v & (8 >> quad)) != 0 else 0
	if v == 0x10 or v == 0x11 or v == 0x12:
		return 1
	return 1 if wm.terrain_tile(v, quad) >= Uw2SeaMap.SeaTile["LAND_MIN"] else 0

func is_sea_tile_land(tx: int, ty: int) -> bool:
	if ty < 0 or ty >= Uw2SeaMap.SEA_WORLD_H:
		return true
	var wx := posmod(tx, Uw2SeaMap.SEA_WORLD_W)
	@warning_ignore("integer_division")
	var it := int(wx / Uw2SeaMap.SEA_PAGE_W)
	var lx := (wx % Uw2SeaMap.SEA_PAGE_W) - buf_origin_x
	var ly := ty - buf_origin_y
	if region != 0xFFFF and it == item and lx >= 0 and lx < Uw2SeaMap.SEA_BUF_INNER and ly >= 0 and ly < Uw2SeaMap.SEA_BUF_INNER:
		if _region_cache_valid:
			return _region_land72[ly * 72 + lx] != 0
		return int(sea_buf[ly * Uw2SeaMap.SEA_BUF_W + lx]) >= Uw2SeaMap.SeaTile["LAND_MIN"]
	return _world_cell_tile_land(wx, ty) != 0

func land_at(x: int, y: int) -> bool:
	return is_sea_tile_land(x, y) or is_sea_tile_land(x + 1, y) or is_sea_tile_land(x, y + 1) or is_sea_tile_land(x + 1, y + 1)

func safe_world_land_at(x: int, y: int) -> bool:
	return _world_cell_tile_land(x, y) != 0 or _world_cell_tile_land(x + 1, y) != 0 or _world_cell_tile_land(x, y + 1) != 0 or _world_cell_tile_land(x + 1, y + 1) != 0

func find_nearest_sea_coord(tx: int, ty: int) -> Variant:
	var wx := posmod(tx, Uw2SeaMap.SEA_WORLD_W)
	var wy := clampi(ty, 2, 1076)
	if not safe_world_land_at(wx, wy):
		return Vector2i(wx, wy)
	for r in range(1, 13):
		for dy in range(-r, r + 1):
			for dx in range(-r, r + 1):
				if absi(dx) != r and absi(dy) != r:
					continue
				var sx := posmod(wx + dx, Uw2SeaMap.SEA_WORLD_W)
				var sy := clampi(wy + dy, 2, 1076)
				if not safe_world_land_at(sx, sy):
					return Vector2i(sx, sy)
	return null

func find_port_sea_coord(tx: int, ty: int) -> Variant:
	var wx := posmod(tx, Uw2SeaMap.SEA_WORLD_W)
	var wy := clampi(ty, 2, 1076)
	var near_offsets := [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1]
	for i in range(12):
		var sx := posmod(wx + near_offsets[2 * i], Uw2SeaMap.SEA_WORLD_W)
		var sy := clampi(wy + near_offsets[2 * i + 1], 2, 1076)
		if not safe_world_land_at(sx, sy):
			return Vector2i(sx, sy)
	return find_nearest_sea_coord(tx, ty)

func wrap_delta_x(ax: int, bx: int) -> int:
	var d := bx - ax
	@warning_ignore("integer_division")
	var hw := int(Uw2SeaMap.SEA_WORLD_W / 2)
	if d > hw: d -= Uw2SeaMap.SEA_WORLD_W
	elif d < -hw: d += Uw2SeaMap.SEA_WORLD_W
	return d

func stop_navigation() -> void:
	var g := st.globals()
	g["seaFlags2"] = (int(g.get("seaFlags2", 0)) & ~Uw2Flags.SeaFlag2["AUTO_MASK"]) | Uw2Flags.SeaFlag2["STOPPED"]
	_reset_delegate_route_state(-1)

func leave_land_for_map_travel() -> void:
	land_visit_id += 1
	var g := st.globals()
	g["seaFlags2"] = int(g.get("seaFlags2", 0)) & ~Uw2Flags.SeaFlag2["LANDED_MASK"]
	g["discoveryId"] = null
	land_flag = 1

func depart_from_port(days: int, commit_supplies: Callable = Callable()) -> bool:
	var g := st.globals()
	var pid_v: Variant = g.get("port", null)
	if pid_v == null:
		return false
	var pid := int(pid_v)
	var fl := hero_fl()
	var p := st.port(pid)
	var dx := wrap_delta_x(int(fl.get("x", 0)), int(p.get("x", 0)))
	var dy := int(p.get("y", 0)) - int(fl.get("y", 0))
	var in_place := false
	for off in DOCK_OFFSETS:
		if off.x == dx and off.y == dy:
			in_place = true
			break
	in_place = in_place and not safe_world_land_at(int(fl.get("x", 0)), int(fl.get("y", 0)))
	var berth: Variant = null if in_place else find_port_sea_coord(int(p.get("x", 0)), int(p.get("y", 0)))
	if not in_place and berth == null:
		return false
	if commit_supplies.is_valid():
		commit_supplies.call()
	if berth is Vector2i:
		fl["x"] = berth.x
		fl["y"] = berth.y
		fl["subX"] = 0
		fl["subY"] = 0
	Uw2WorldHelpers.append_trade_log(st, g, 1, days, 0, 0, pid)
	g["daysAtSea"] = 0
	fl["dir"] = 8
	fl["flags"] = (int(fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["IN_PORT"]) | Uw2Flags.FleetFlag["AT_SEA"]
	leave_land_for_map_travel()
	g["seaFlags2"] = int(g.get("seaFlags2", 0)) & ~(Uw2Flags.SeaFlag2["STOPPED"] | Uw2Flags.SeaFlag2["AUTO_MASK"])
	food_daily()
	water_daily()
	enter_sea(true)
	g["lastPort"] = null
	return true

func enter_sea(from_port: bool = false) -> void:
	var g := st.globals()
	sea_item_flags = 0
	for i in range(Uw2Flags.INV_SLOTS):
		var v: Variant = st.inventory(i)
		if v != null:
			if int(v) == Uw2Flags.ItemId["TELESCOPE"]: sea_item_flags |= 1
			elif int(v) == Uw2Flags.ItemId["CAT"]: sea_item_flags |= 2
	g["port"] = null
	var fl := hero_fl()
	buildings.fleet_recalc()
	var hx := int(fl.get("x", 0))
	var hy := int(fl.get("y", 0))
	@warning_ignore("integer_division")
	var h_item := int(hx / Uw2SeaMap.SEA_PAGE_W)
	item = h_item
	g["seaViewX"] = clampi(hx - 11, h_item * Uw2SeaMap.SEA_PAGE_W, h_item * Uw2SeaMap.SEA_PAGE_W + Uw2SeaMap.SEA_PAGE_W - Uw2SeaMap.SEA_CELL)
	g["seaViewY"] = clampi(hy - 11, 0, Uw2SeaMap.SEA_WORLD_H - Uw2SeaMap.SEA_CELL)
	if from_port:
		_reset_delegate_route_state(-1)
		fleet_ai.hero_ambush_grace = 0
		fleet_ai.on_port_depart()
	play_sea_bgm()
	region = 0xFFFF
	sea_view()
	queue_prewarm_around(hx, hy, 2, 2)
	sea_paused = false
	physics.clear()
	physics.ensure_body(hero_fleet_ref, fl, _is_land_cb)
	update_wind_at_hero()
	sea_panel()
	if (int(g.get("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) == 1 and audio != null:
		audio.play_sfx(0x0C5A)
	entered_sea.emit()
	state_changed.emit()

func play_sea_bgm() -> void:
	if audio != null:
		audio.play_song(int(st.globals().get("hero", 0)) + 4, false)

func region_of() -> int:
	var fl := hero_fl()
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	@warning_ignore("integer_division")
	var cx := (int(fx / Uw2SeaMap.SEA_CELL) % Uw2SeaMap.SEA_PAGE_COLS) - 1
	@warning_ignore("integer_division")
	var cy := (int(fy / Uw2SeaMap.SEA_CELL) % Uw2SeaMap.SEA_CELL_ROWS) - 1
	cx = clampi(cx, 0, Uw2SeaMap.SEA_BUF_MAX_COL)
	cy = clampi(cy, 0, Uw2SeaMap.SEA_BUF_MAX_ROW)
	buf_origin_x = Uw2SeaMap.SEA_CELL * cx
	buf_origin_y = Uw2SeaMap.SEA_CELL * cy
	return 30 * cy + cx

func explore() -> void:
	var fl := hero_fl()
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	@warning_ignore("integer_division")
	var cx0 := (int(fx / Uw2SeaMap.SEA_CELL) + Uw2SeaMap.SEA_CELL_COLS - 1) % Uw2SeaMap.SEA_CELL_COLS
	@warning_ignore("integer_division")
	var ry := int(fy / 24) - 1
	for _k in range(3):
		if ry >= 0 and ry < Uw2SeaMap.SEA_CELL_ROWS:
			var cx := cx0
			for _j in range(3):
				Uw2WorldHelpers.discover_world_cell_if_unseen(st, cx, ry)
				cx = (cx + 1) % Uw2SeaMap.SEA_CELL_COLS
		ry += 1

func sea_view() -> void:
	var r := region_of()
	if region != r:
		region = r
		wm.decode(st, item, r, sea_buf)
		_rebuild_region_cache()
		explore()
	sea_panel()

func wind_at(fl: Dictionary) -> Dictionary:
	var wc := Uw2BinJson.load_wind_cur()
	if wc.is_empty():
		return {"w_dir": 0, "w_str": 0, "w_risk": 0, "c_dir": 0, "c_str": 0, "c_hazard": 0}
	var rows := maxi(1, int(wc.get("rows", 15)))
	var cols := maxi(1, int(wc.get("cols", 30)))
	var r := clampi(int(floorf(float(int(fl.get("y", 0))) / 72.0)), 0, rows - 1)
	var c := clampi(int(floorf(float(posmod(int(fl.get("x", 0)), Uw2SeaMap.SEA_WORLD_W)) / 72.0)), 0, cols - 1)
	var mo := int(st.get_global("month", 0))
	var wg: Dictionary = wc["summerWind"] if (mo >= 3 and mo <= 8) else wc["winterWind"]
	var cg: Dictionary = wc["current"]
	return {
		"w_dir": int(wg["dir"][r][c]) & 7,
		"w_str": int(wg["str"][r][c]) & Uw2Flags.SeaWind["STRENGTH_MASK"],
		"w_risk": int(wg["extra"][r][c]),
		"c_dir": int(cg["dir"][r][c]) & 7,
		"c_str": int(cg["str"][r][c]) & Uw2Flags.SeaWind["STRENGTH_MASK"],
		"c_hazard": int(cg["extra"][r][c]),
	}

func update_wind_at_hero() -> void:
	var wc := Uw2BinJson.load_wind_cur()
	if wc.is_empty():
		return
	var g := st.globals()
	var cell := wind_at(hero_fl())
	var v := 0
	if (int(g.get("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) != 0:
		v = (int(g.get("portFlags", 0)) & (Uw2Flags.SeaWind["STRENGTH_MASK"] | Uw2Flags.SeaWind["DIR_MASK"])) | (int(cell["w_risk"]) << 6)
	else:
		var sum_s := rng.random(2) + int(cell["w_str"])
		var mn := mini(7, sum_s)
		var turn := rng.random(3)
		var a := rng.random(5)
		var wdir := (int(cell["w_dir"]) + (a >> 2) * (turn - 1) + 8) % 8
		v = (wdir << 3) | mn
	g["portFlags"] = v
	g["windCur"] = int(cell["c_str"]) | (int(cell["c_dir"]) << 3) | (int(cell["c_hazard"]) << 6)

func wind_factor(rel_heading: int, build_level: int) -> int:
	var d := absi(rel_heading)
	if d > 4: d = 8 - d
	var row := clampi(d, 0, 4)
	var col := clampi(build_level, 0, 7)
	return int(Uw2PortRules.WIND_EFFICIENCY[row][col]) if row < Uw2PortRules.WIND_EFFICIENCY.size() else 8

func ship_speed_at(heading: int, w_str: int, w_dir: int) -> float:
	##
	var rel := absi(w_dir - (heading & 7))
	var beat := rel >= 3 and rel <= 5
	var best := 200
	var fore := 0
	for i in range(10):
		var sv := Uw2WorldHelpers.hero_ship_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var ship := st.ship(int(sv.get("ship", 0)))
		var ws := w_str
		if (int(ship.get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) == 0:
			ws = 3 if w_str < 3 else w_str
			fore += 1
		var t := int(ship.get("type", 0)) if ship.get("type", null) != null else 0
		var stype := st.ship_type(t)
		var cs := st.crew_slot(i)
		var cap := st.person(int(cs.get("captain", st.hero_id())))
		var nav := int(cap.get("navLevel", 1))
		var stats: Array = cap.get("stats", [])
		var sk := int(stats[1]) if stats.size() > 1 else 50
		var min_c := maxi(1, int(stype.get("minCrew", 1)))
		var cap_w := maxi(1, int(stype.get("capacity", 1)))
		@warning_ignore("integer_division")
		var v := int((wind_factor(rel, int(stype.get("buildLevel", 0))) * int(sv.get("propulsion", 0)) * ws) / 150)
		@warning_ignore("integer_division")
		var q := int((int(cs.get("lookRatio", 50)) * int(sv.get("crew", 0))) / min_c)
		@warning_ignore("integer_division")
		v = int((mini(100, q) * v) / 100)
		@warning_ignore("integer_division")
		var pct := int((100 * int(cs.get("loadTotal", 0))) / cap_w)
		var c := mini(150, maxi(0, 180 - pct))
		@warning_ignore("integer_division")
		v = int(floorf(float(v * c) / 100.0))
		@warning_ignore("integer_division")
		var b7 := mini(30, int((nav * v) / 10) + v)
		@warning_ignore("integer_division")
		var sp := mini(40, int((sk * b7) / 75))
		if beat:
			@warning_ignore("integer_division")
			sp = int((int(sv.get("turn", 0)) * sp) / 100)
		if sp < best:
			best = sp
	if best < 2:
		best = 2
	return 0.0 if (w_str == 0 and fore == 0) else float(best)

func continuous_hero_speed(heading_rad: float) -> float:
	var a := int(st.get_global("portFlags", 0))
	var w_str := a & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var w_dir := (a & Uw2Flags.SeaWind["DIR_MASK"]) >> 3
	var sk := "%d|%d|%d" % [w_str, w_dir, _tick_count]
	if sk != _hero_spd_key or _hero_spd8.size() != 8:
		_hero_spd_key = sk
		_hero_spd8.resize(8)
		for d in range(8):
			_hero_spd8[d] = ship_speed_at(d, w_str, w_dir)
	var spd_arr := _hero_spd8
	return Uw2SeaPhysics.interp_speed_for_angle(heading_rad, func(d: int) -> float: return spd_arr[d & 7])

func fleet_speed(fl: Dictionary, w_dir: int, w_str: int, c_str: int, c_dir: int) -> float:
	##
	var adm: Variant = fl.get("admiral", null)
	if adm == null:
		return 0.0
	var cap := st.person(int(adm))
	var lv := int(cap.get("navLevel", 1))
	var stats: Array = cap.get("stats", [])
	var sk := int(stats[1]) if stats.size() > 1 else 50
	var hd := int(fl.get("dir", 8)) & 7
	var k := absi(w_dir - hd)
	var k2 := absi(c_dir - hd)
	var beat := k >= 3 and k <= 5
	var best := 255
	var fore := 0
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.fleet_ship_slot(fl, i)
		if sv.is_empty() or (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var ship := st.ship(int(sv.get("ship", 0)))
		if (int(ship.get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) == 0:
			fore += 1
		var stype := st.ship_type(int(ship.get("type", 0)) if ship.get("type", null) != null else 0)
		@warning_ignore("integer_division")
		var v := int((wind_factor(k, int(stype.get("buildLevel", 0))) * int(sv.get("propulsion", 0)) * w_str) / 150)
		@warning_ignore("integer_division")
		v = mini(30, int((v * lv) / 10) + v)
		@warning_ignore("integer_division")
		v = mini(40, int((v * sk) / 75))
		if beat:
			@warning_ignore("integer_division")
			v = int((int(sv.get("turn", 0)) * v) / 100)
		if v < best:
			best = v
	if best < 2:
		best = 2
	if k2 == 0 or k2 == 1 or k2 >= 7:
		best = best + mini(40 - best, c_str)
	elif k2 >= 3 and k2 <= 5:
		best = best - mini(best - 1, c_str)
	return 0.0 if (w_str == 0 and fore == 0) else float(best)

func sea_panel() -> void:
	if st.get_global("port", null) != null:
		return
	var g := st.globals()
	var fl := hero_fl()
	var min_spd := 10000
	var slow_slot := Uw2WorldHelpers.hero_ship_slot(st, 0)
	var slow_idx := 0
	var min_dur := 100
	var max_look := 0
	var crew_sum := 0
	var max_crew_sum := 0
	var morale_acc := 0
	var sums := [0, 0, 0, 0]
	var rel_head := absi(((int(g.get("portFlags", 0)) & Uw2Flags.SeaWind["DIR_MASK"]) >> 3) - int(fl.get("dir", 0)))
	for i in range(10):
		var sv := Uw2WorldHelpers.hero_ship_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var ship := st.ship(int(sv.get("ship", 0)))
		var tid := int(ship.get("type", 0)) if ship.get("type", null) != null else 0
		var ty := st.ship_type(tid)
		var min_c := maxi(1, int(ty.get("minCrew", 1)))
		var crew := int(sv.get("crew", 0))
		crew_sum += crew
		max_crew_sum += int(ship.get("maxCrew", 0))
		var cs := st.crew_slot(i)
		var load := buildings.load_total(i)
		cs["loadTotal"] = load
		var cap_w := maxi(1, int(ty.get("capacity", 1)))
		var cap_p := st.person(int(cs.get("captain", st.hero_id())))
		var stats: Array = cap_p.get("stats", [])
		var sk := int(stats[1]) if stats.size() > 1 else 50
		morale_acc += crew * int(cs.get("morale", 0))
		var w2 := wind_factor(rel_head, int(ty.get("buildLevel", 0))) * int(sv.get("propulsion", 0))
		@warning_ignore("integer_division")
		var q := mini(100, int(int(cs.get("lookRatio", 50)) * crew / min_c))
		@warning_ignore("integer_division")
		var c := mini(150, 180 - mini(180, int(100 * load / cap_w)))
		@warning_ignore("integer_division")
		var u := int(int(q * w2 / 100) * c / 100)
		@warning_ignore("integer_division")
		var v1 := mini(30, int(u * int(cap_p.get("navLevel", 1)) / 10) + u)
		@warning_ignore("integer_division")
		var spd := mini(40, int(v1 * sk / 75))
		if spd < min_spd:
			min_spd = spd; slow_slot = sv; slow_idx = i
		if int(sv.get("durability", 100)) < min_dur:
			min_dur = int(sv.get("durability", 100))
		var lk := int(cs.get("navRatio", 25)) * crew
		if lk > max_look: max_look = lk
		sums[0] += int(cs.get("water", 0))
		sums[1] += int(cs.get("food", 0))
		sums[2] += int(cs.get("material", 0))
		sums[3] += int(cs.get("ammo", 0))
	var s_tid := int(st.ship(int(slow_slot.get("ship", 0))).get("type", 0))
	var s_cap := maxi(1, int(st.ship_type(s_tid).get("capacity", 1)))
	@warning_ignore("integer_division")
	var load_pct := int(int(st.crew_slot(slow_idx).get("loadTotal", 0)) * 100 / s_cap)
	@warning_ignore("integer_division")
	var avg_morale := int(morale_acc / crew_sum) if crew_sum > 0 else 0
	@warning_ignore("integer_division")
	sight = (2 if (sea_item_flags & 1) != 0 else 1) * mini(12, int(max_look / 100))
	@warning_ignore("integer_division")
	sea_stats = {
		"turn": int(slow_slot.get("turn", 0)),
		"prop": int(slow_slot.get("propulsion", 0)),
		"minDur": min_dur,
		"loadPct": load_pct,
		"sight": sight,
		"sightPct": int(100 * sight / 24),
		"crewSum": crew_sum,
		"maxCrewSum": max_crew_sum,
		"morale": avg_morale,
		"water": int(sums[0] / 10),
		"food": int(sums[1] / 10),
		"lumber": sums[2],
		"ammo": sums[3],
		"daysAtSea": int(g.get("daysAtSea", 0)),
	}

func steer_dir(dir8: int) -> void:
	if dir8 < 0 or dir8 > 7:
		return
	var g := st.globals()
	if (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		return
	steer_angle(float(Uw2SeaPhysics.DIR8_ANGLES[dir8]))

func hero_heading_rad() -> float:
	var fl := hero_fl()
	var body := physics.ensure_body(hero_fleet_ref, fl, Callable(self, "is_sea_tile_land"))
	return float(body.get("headingRad", float(int(fl.get("dir", 0)) & 7) * PI * 0.25))

func steer_angle(rad: float) -> void:
	var g := st.globals()
	if (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		return
	g["seaFlags2"] = int(g.get("seaFlags2", 0)) & ~(Uw2Flags.SeaFlag2["STOPPED"] | Uw2Flags.SeaFlag2["AUTO_MASK"])
	_reset_delegate_route_state(-1)
	var fl := hero_fl()
	physics.set_hero_target_heading(hero_fleet_ref, fl, rad, Callable(self, "is_sea_tile_land"))
	var qdir := Uw2SeaPhysics.angle_to_dir8(rad, int(fl.get("dir", 0)))
	fl["dir"] = qdir
	needle = qdir

func toggle_stop() -> void:
	var g := st.globals()
	if (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		return
	var stopped := (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["STOPPED"]) != 0
	if stopped:
		g["seaFlags2"] = int(g.get("seaFlags2", 0)) & ~Uw2Flags.SeaFlag2["STOPPED"]
	else:
		stop_navigation()
	state_changed.emit()

func food_daily() -> void:
	_daily_supply(true)

func water_daily() -> void:
	_daily_supply(false)

func _daily_supply(is_food: bool) -> void:
	var key := "food" if is_food else "water"
	var rate := int(st.party().get("foodRation" if is_food else "waterRation", 100))
	var landed := (int(st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0
	var ships := buildings.fleet_slots()
	for i in ships:
		var need := Uw2FleetRules.daily_supply_cost(int(Uw2WorldHelpers.hero_ship_slot(st, i).get("crew", 0)), rate, landed)
		var own := st.crew_slot(i)
		var cur_own := int(own.get(key, 0))
		var missing := maxi(0, need - cur_own)
		own[key] = cur_own - (need - missing)
		for j in ships:
			if missing == 0: break
			if j == i: continue
			var other := st.crew_slot(j)
			var take := mini(missing, int(other.get(key, 0)))
			other[key] = int(other.get(key, 0)) - take
			missing -= take
		if missing == need:
			_starve(i)
		else:
			_apply_ration_morale(i, rate)

func _starve(i: int) -> void:
	var m := st.crew_slot(i)
	var mo := int(m.get("morale", 0))
	m["morale"] = mo - mini(16, mo)
	if int(m["morale"]) < 20: _desert(i)

func _desert(i: int) -> void:
	var m := st.crew_slot(i)
	var s := Uw2WorldHelpers.hero_ship_slot(st, i)
	var mo := int(m.get("morale", 0))
	if mo >= 20: return
	var n := int(s.get("crew", 0))
	@warning_ignore("integer_division")
	var loss := int((20 - mo) * n / 100) + 1
	s["crew"] = n - mini(loss, n)
	if n > 0 and loss > 0:
		_crew_loss_alert = true

func _apply_ration_morale(i: int, rate: int) -> void:
	var m := st.crew_slot(i)
	var cap := st.person(int(m.get("captain", st.hero_id())))
	var stats: Array = cap.get("stats", [])
	var lead := int(stats[0]) if stats.size() > 0 else 50
	@warning_ignore("integer_division")
	var v := 100 - int(lead / 5) - rate
	@warning_ignore("integer_division")
	var d := int(v / (5 if v > 0 else 10))
	var mo := clampi(int(m.get("morale", 0)) - d, 0, 100)
	m["morale"] = mo
	if mo < 20: _desert(i)

func step_continuous_frame(dt_sec: float, time_scale_v: float = 1.0) -> Dictionary:
	if sea_paused or st.get_global("port", null) != null or dt_sec <= 0.0 or time_scale_v <= 0.0:
		return {"dayRollover": false, "slotsAdvanced": 0, "arrivedPort": -1, "arrivedCoord": false, "notices": [], "ambush": {}, "ending": 0}
	var scaled := dt_sec * time_scale_v
	var g := st.globals()
	var fl := hero_fl()
	var is_land := _is_land_cb
	var hero_body := physics.ensure_body(hero_fleet_ref, fl, is_land)
	var arrived_port := -1
	var arrived_coord := false
	var notices: Array[Dictionary] = []
	var ambush: Dictionary = {}
	var ending_code := 0

	if (int(g.get("seaFlags2", 0)) & (Uw2Flags.SeaFlag2["STOPPED"] | Uw2Flags.SeaFlag2["LANDED_MASK"])) == 0:
		if (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["AUTO_MASK"]) != 0:
			var hres := heading_tick()
			arrived_port = int(hres.get("arrived_port", -1))
			arrived_coord = bool(hres.get("arrived_coord", false))
			if arrived_port >= 0 or arrived_coord:
				return {"dayRollover": false, "slotsAdvanced": 0, "arrivedPort": arrived_port, "arrivedCoord": arrived_coord, "notices": notices, "ambush": ambush, "ending": 0}
			var route_ang: Variant = compute_continuous_route_heading(fl, float(hero_body["wx"]), float(hero_body["wy"]))
			if route_ang != null:
				hero_body["targetHeadingRad"] = Uw2SeaPhysics.normalize_angle(float(route_ang))
		if int(fl.get("dir", 8)) != 8:
			var b_wc := int(g.get("windCur", 0))
			var cur_dir := (b_wc & Uw2Flags.SeaWind["DIR_MASK"]) >> 3
			var cur_str := b_wc & Uw2Flags.SeaWind["STRENGTH_MASK"]
			var slice_steps := maxi(1, int(ceilf(scaled * 1000.0 / SEA_TICK_MS - 1e-9)))
			var slice_dt := scaled / float(slice_steps)
			var last_sp := 0.0
			var is_deleg := (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["DELEGATED"]) != 0
			var deleg_pid := resolve_delegated_port_id(fl) if is_deleg else -1
			for _si in range(slice_steps):
				var pre_h := float(hero_body["headingRad"])
				var pre_dir := int(fl.get("dir", 0))
				if is_deleg:
					var ra2: Variant = compute_continuous_route_heading(fl, float(hero_body["wx"]), float(hero_body["wy"]))
					if ra2 != null:
						hero_body["targetHeadingRad"] = Uw2SeaPhysics.normalize_angle(float(ra2))
				last_sp = continuous_hero_speed(float(hero_body["headingRad"]))
				physics.step_body(hero_fleet_ref, fl, slice_dt, last_sp, cur_dir, cur_str, _step_ms, direction_x, direction_y, is_land, Uw2SeaPhysics.HERO_TURN_RATE_RAD)
				if is_deleg:
					if deleg_pid >= 0:
						if is_at_target_dock_ring(fl, deleg_pid):
							hero_body["headingRad"] = pre_h
							hero_body["targetHeadingRad"] = pre_h
							hero_body["vx"] = 0.0
							hero_body["vy"] = 0.0
							fl["dir"] = pre_dir
							speed = 0
							return {"dayRollover": false, "slotsAdvanced": 0, "arrivedPort": deleg_pid, "arrivedCoord": false, "notices": notices, "ambush": ambush, "ending": 0}
					else:
						var rem_dx := Uw2SeaPhysics.wrap_delta_x(float(hero_body["wx"]), float(fl.get("destX", 0)))
						var rem_dy := float(fl.get("destY", 0)) - float(hero_body["wy"])
						if (int(fl.get("x", 0)) == int(fl.get("destX", 0)) and int(fl.get("y", 0)) == int(fl.get("destY", 0))) or (rem_dx * rem_dx + rem_dy * rem_dy <= 0.25):
							hero_body["headingRad"] = pre_h
							hero_body["targetHeadingRad"] = pre_h
							hero_body["vx"] = 0.0
							hero_body["vy"] = 0.0
							fl["dir"] = pre_dir
							stop_navigation()
							speed = 0
							return {"dayRollover": false, "slotsAdvanced": 0, "arrivedPort": -1, "arrivedCoord": true, "notices": notices, "ambush": ambush, "ending": 0}
			speed = int(roundf(last_sp))
			var fx := int(fl.get("x", 0))
			var fy := int(fl.get("y", 0))
			@warning_ignore("integer_division")
			var nxt_item := int(fx / Uw2SeaMap.SEA_PAGE_W)
			if nxt_item != item:
				item = nxt_item
				region = 0xFFFF
			var prev_reg := region
			g["seaViewX"] = clampi(fx - 11, item * Uw2SeaMap.SEA_PAGE_W, item * Uw2SeaMap.SEA_PAGE_W + Uw2SeaMap.SEA_PAGE_W - Uw2SeaMap.SEA_CELL)
			g["seaViewY"] = clampi(fy - 11, 0, Uw2SeaMap.SEA_WORLD_H - Uw2SeaMap.SEA_CELL)
			sea_view()
			if region != prev_reg:
				fleet_ai.region_change()
			if (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["DELEGATED"]) != 0:
				var moved := sqrt(pow(Uw2SeaPhysics.wrap_delta_x(float(hero_body.get("stallAnchorX", hero_body["wx"])), float(hero_body["wx"])), 2.0) + pow(float(hero_body["wy"]) - float(hero_body.get("stallAnchorY", hero_body["wy"])), 2.0))
				if moved >= 0.25:
					hero_body["stallAnchorX"] = float(hero_body["wx"])
					hero_body["stallAnchorY"] = float(hero_body["wy"])
					hero_body["stallTicks"] = 0
				elif last_sp > 0.0 or (b_wc & Uw2Flags.SeaWind["STRENGTH_MASK"]) > 0:
					hero_body["stallTicks"] = int(hero_body.get("stallTicks", 0)) + 1
					if int(hero_body["stallTicks"]) >= 24:
						recover_delegate_route(fl)
						hero_body["stallAnchorX"] = float(hero_body["wx"])
						hero_body["stallAnchorY"] = float(hero_body["wy"])
						hero_body["stallTicks"] = 0
		else:
			speed = 0
	else:
		speed = 0

	# NPC fleet_speed already accounts for ocean current along relative heading (matches:363).
	var npc_steps := maxi(1, int(ceilf(scaled * 1000.0 / SEA_TICK_MS - 1e-9)))
	var npc_dt := scaled / float(npc_steps)
	for _ns in range(npc_steps):
		for k_npc in physics.bodies.keys():
			var n_ref := int(k_npc)
			if n_ref == hero_fleet_ref:
				continue
			var n_body: Dictionary = physics.bodies[k_npc]
			if not bool(n_body.get("npcDriven", false)):
				continue
			var n_sp := float(n_body.get("npcSpeed", 0.0))
			if n_sp <= 0.0:
				continue
			var n_fl := st.fleet(n_ref)
			var n_ff := int(n_fl.get("flags", 0))
			if n_fl.is_empty() or (n_ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (n_ff & Uw2Flags.FleetFlag["IN_PORT"]) != 0 or (n_ff & Uw2Flags.FleetFlag["ARRIVED"]) != 0 or not in_region(int(n_fl.get("x", 0)), int(n_fl.get("y", 0))):
				continue
			var n_ra: Variant = compute_continuous_route_heading(n_fl, float(n_body["wx"]), float(n_body["wy"]))
			if n_ra != null:
				n_body["targetHeadingRad"] = Uw2SeaPhysics.normalize_angle(float(n_ra))
			physics.step_body(n_ref, n_fl, npc_dt, n_sp, 0, 0, _step_ms, direction_x, direction_y, is_land, Uw2SeaPhysics.NPC_TURN_RATE_RAD)

	# Logical clock tick: 1 game slot per _step_ms (matches calcSeaStepMs &.
	sea_time_accum += scaled * 1000.0
	var slots_adv := 0
	var day_roll := false
	var ended_month := -1
	var ended_year := false
	while sea_time_accum >= _step_ms:
		sea_time_accum -= _step_ms
		_tick_count += 1
		slots_adv += 1
		var t_before := int(g.get("time", 24))
		var prev_day := int(g.get("day", 0))
		var adv := _advance_one_slot()
		if int(adv["endedMonth"]) >= 0:
			ended_month = int(adv["endedMonth"])
		if bool(adv["endedYear"]):
			ended_year = true
		var t_now := int(g.get("time", 24))
		if t_before >= 0 and t_before < Uw2WorldHelpers.TOTAL_FLEETS:
			var d_amb := fleet_ai.daily(t_before, t_before + 1)
			if not d_amb.is_empty() and ambush.is_empty():
				ambush = d_amb
		var tick_amb := fleet_ai.sea_tick(t_now)
		if not tick_amb.is_empty() and ambush.is_empty():
			ambush = tick_amb
		if (t_now % 12) == 0:
			update_wind_at_hero()
			if (int(g.get("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) != 0:
				var wo := weather_ongoing()
				notices.append_array(wo.get("notices", []))
				if int(wo.get("ending", 0)) != 0:
					ending_code = int(wo["ending"])
					break
			if (int(g.get("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) == 0:
				notices.append_array(weather_start())
		notices.append_array(discover())
		if int(g.get("day", 0)) != prev_day:
			day_roll = true
			g["daysAtSea"] = int(g.get("daysAtSea", 0)) + 1
			food_daily()
			water_daily()
			notices.append_array(rats_daily())
			notices.append_array(scurvy_daily())
			var lc := lost_check()
			if not lc.is_empty():
				if lc.has("notice"):
					notices.append(lc["notice"])
				ending_code = int(lc.get("ending", 0))
				break
			sea_panel()
	return {"dayRollover": day_roll, "endedMonth": ended_month, "endedYear": ended_year, "slotsAdvanced": slots_adv, "arrivedPort": arrived_port, "arrivedCoord": arrived_coord, "notices": notices, "ambush": ambush, "ending": ending_code}

func _advance_one_slot() -> Dictionary:
	var ended_month := -1
	var ended_year := false
	var t := int(st.get_global("time", 24)) + 1
	while t >= 72:
		t -= 72
		var day := int(st.get_global("day", 0)) + 1
		var mo := int(st.get_global("month", 0))
		var yr := int(st.get_global("year", 0))
		if day >= Uw2Monthly.days_in_month(yr, mo):
			ended_month = mo
			day = 0
			mo += 1
			if mo >= 12:
				mo = 0
				ended_year = true
				st.set_global("year", yr + 1)
			st.set_global("month", mo)
		st.set_global("day", day)
	st.set_global("time", t)
	port_scene.time_slot = t
	return {"endedMonth": ended_month, "endedYear": ended_year}

var last_arrival_notices: Array[Dictionary] = []

# ==================== Docking, Landing, Scouting & Discoveries (delegated to Uw2SeaActions) ====================

func port_id_at(x: int, y: int) -> int:
	return Uw2SeaActions.port_id_at(self, x, y)

func nearby_dock_port() -> int:
	return Uw2SeaActions.nearby_dock_port(self)

func disc_near(x: int, y: int) -> int:
	return Uw2SeaActions.disc_near(self, x, y)

func disc_at_tile(tx: int, ty: int) -> Variant:
	return Uw2SeaActions.disc_at_tile(self, tx, ty)

func prepare_landing() -> Dictionary:
	return Uw2SeaActions.prepare_landing(self)

func get_landing_cells() -> Array[Dictionary]:
	return Uw2SeaActions.get_landing_cells(self)

func try_land_at(tx: int, ty: int) -> Dictionary:
	return Uw2SeaActions.try_land_at(self, tx, ty)

func fleet_speed_for(fl: Dictionary) -> int:
	return Uw2SeaActions.fleet_speed_for(self, fl)

func build_scout_report(admiral_id: int) -> Dictionary:
	return Uw2SeaActions.build_scout_report(self, admiral_id)

func scout_at_world(wx: int, wy: int) -> Dictionary:
	return Uw2SeaActions.scout_at_world(self, wx, wy)

func fleet_durability() -> void:
	buildings.fleet_recalc()
	sea_panel()

func nearby_land_info() -> Dictionary:
	return Uw2SeaActions.nearby_land_info(self)

func _location_bits() -> void:
	Uw2SeaActions._location_bits(self)

func _build_level_up_notice(pid: int, p: Dictionary, kind: int) -> Dictionary:
	return Uw2SeaActions._build_level_up_notice(self, pid, p, kind)

func dock_at(pid: int) -> bool:
	return Uw2SeaActions.dock_at(self, pid)

func near_admirals(radius: int = 2) -> Array[int]:
	return Uw2SeaActions.near_admirals(self, radius)

func teleport_to_port(pid: int) -> bool:
	return Uw2SeaActions.teleport_to_port(self, pid)

func teleport_to_sea_near(tx: int, ty: int) -> bool:
	return Uw2SeaActions.teleport_to_sea_near(self, tx, ty)

# --- Routing, Pathing, Delegate & Weather/Disasters ---

# ==================== Routing, Pathing & Delegate (delegated to Uw2SeaRouting) ====================

func node_position(id: int) -> Vector2i:
	return Uw2SeaRouting.node_position(self, id)

func heading_from_delta(dx: int, dy: int) -> int:
	return Uw2SeaRouting.heading_from_delta(dx, dy)

func in_region(x: int, y: int) -> bool:
	return Uw2SeaRouting.in_region(self, x, y)

func wrap_x(fx: int, tx: int) -> int:
	return Uw2SeaRouting.wrap_x(fx, tx)

func nearest_node(px: int, py: int) -> int:
	return Uw2SeaRouting.nearest_node(self, px, py)

func port_approach_node(px: int, py: int, nearest: int) -> int:
	return Uw2SeaRouting.port_approach_node(self, px, py, nearest)

func has_open_sea_approach(fl: Dictionary) -> bool:
	return Uw2SeaRouting.has_open_sea_approach(self, fl)

func path_field(fl: Dictionary, target: Vector2i) -> bool:
	return Uw2SeaRouting.path_field(self, fl, target)

func line_clear_in_region(fx: int, fy: int, x0: int, y0: int) -> bool:
	return Uw2SeaRouting.line_clear_in_region(self, fx, fy, x0, y0)

func path_step(fl: Dictionary, w_ref: Array, mode: int) -> bool:
	return Uw2SeaRouting.path_step(self, fl, w_ref, mode)

func bfs_next_step_dir(fl: Dictionary, target_opt: Variant = null) -> int:
	return Uw2SeaRouting.bfs_next_step_dir(self, fl, target_opt)

func near_sea(fl: Dictionary, w_ref: Array) -> bool:
	return Uw2SeaRouting.near_sea(self, fl, w_ref)

func find_reachable_region_waypoint(fl: Dictionary, w_ref: Array) -> bool:
	return Uw2SeaRouting.find_reachable_region_waypoint(self, fl, w_ref)

static func hypotf_2(dx: float, dy: float) -> float:
	return Uw2SeaRouting.hypotf_2(dx, dy)

func route_search(fl: Dictionary) -> bool:
	return Uw2SeaRouting.route_search(self, fl)

func next_node(fl: Dictionary, node_slot: int) -> void:
	Uw2SeaRouting.next_node(fl, node_slot)

func region_route(fl: Dictionary) -> bool:
	return Uw2SeaRouting.region_route(self, fl)

func route_fleet(fl: Dictionary) -> bool:
	return Uw2SeaRouting.route_fleet(self, fl)

func auto_steer(fl: Dictionary) -> int:
	return Uw2SeaRouting.auto_steer(self, fl)

func find_region_entry(fl: Dictionary, target: Vector2i) -> Variant:
	return Uw2SeaRouting.find_region_entry(self, fl, target)

func compute_continuous_route_heading(fl: Dictionary, wx: float, wy: float) -> Variant:
	return Uw2SeaRouting.compute_continuous_route_heading(self, fl, wx, wy)

func recover_delegate_route(fl: Dictionary) -> void:
	Uw2SeaRouting.recover_delegate_route(self, fl)

func _reset_delegate_route_state(port_id: int = -1) -> void:
	Uw2SeaRouting.reset_delegate_route_state(self, port_id)

func reset_delegate_route_state(port_id: int = -1) -> void:
	Uw2SeaRouting.reset_delegate_route_state(self, port_id)

func resolve_delegated_port_id(fl: Dictionary) -> int:
	return Uw2SeaRouting.resolve_delegated_port_id(self, fl)

func is_at_target_dock_ring(fl: Dictionary, target_pid: int) -> bool:
	return Uw2SeaRouting.is_at_target_dock_ring(self, fl, target_pid)

func can_delegate() -> bool:
	return Uw2SeaRouting.can_delegate(self)

func delegated_port_name() -> String:
	return Uw2SeaRouting.delegated_port_name(self)

func delegate_to_port(port_id: int) -> bool:
	return Uw2SeaRouting.delegate_to_port(self, port_id)

func delegate_to_coord(wx: int, wy: int) -> bool:
	return Uw2SeaRouting.delegate_to_coord(self, wx, wy)

func cancel_delegate() -> void:
	Uw2SeaRouting.cancel_delegate(self)

func heading_tick() -> Dictionary:
	return Uw2SeaRouting.heading_tick(self)

# ==================== Weather, Disasters & Sea Medicine (delegated to Uw2SeaWeather) ====================

var _crew_loss_alert: bool = false

func crew_speaks_id() -> int:
	return Uw2SeaWeather.crew_speaks_id(self)

func _crew_say_notice(m0: int, m1: int, args: Array = []) -> Dictionary:
	return Uw2SeaWeather.crew_say_notice(self, m0, m1, args)

func weather_kind_name() -> String:
	return Uw2SeaWeather.weather_kind_name(self)

func active_disaster_names() -> Array[String]:
	return Uw2SeaWeather.active_disaster_names(self)

func active_sea_disasters() -> Array[Dictionary]:
	return Uw2SeaWeather.active_sea_disasters(self)

func active_medicine_item() -> Dictionary:
	return Uw2SeaWeather.active_medicine_item(self)

func use_sea_medicine(kind_filter: String = "") -> Dictionary:
	return Uw2SeaWeather.use_sea_medicine(self, kind_filter)

func rats_daily() -> Array[Dictionary]:
	return Uw2SeaWeather.rats_daily(self)

func scurvy_daily() -> Array[Dictionary]:
	return Uw2SeaWeather.scurvy_daily(self)

func lost_check() -> Dictionary:
	return Uw2SeaWeather.lost_check(self)

func weather_start() -> Array[Dictionary]:
	return Uw2SeaWeather.weather_start(self)

func weather_ongoing() -> Dictionary:
	return Uw2SeaWeather.weather_ongoing(self)

# ==================== Proximity, Discovery & Scouting (delegated to Uw2SeaActions) ====================

func near(r: int, x: int, y: int) -> bool:
	return Uw2SeaActions.near(self, r, x, y)

func in_sight(r: int, x: int, y: int) -> bool:
	return Uw2SeaActions.in_sight(self, r, x, y)

func discover() -> Array[Dictionary]:
	return Uw2SeaActions.discover(self)

func scout_nearby_summary() -> Array[String]:
	return Uw2SeaActions.scout_nearby_summary(self)
