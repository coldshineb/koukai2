class_name Uw2BattleStage
extends Control
## 52x48 Hex Naval Battle renderer. 1:1.

signal cell_picked(cell: int)
signal cancel_picked
signal ship_clicked(hit: Dictionary)
signal ship_hovered(hit: Dictionary)

const DIR_VEC := [
	Vector2(0.0, -1.0),
	Vector2(0.866, -0.5),
	Vector2(0.866, 0.5),
	Vector2(0.0, 1.0),
	Vector2(-0.866, 0.5),
	Vector2(-0.866, -0.5),
]

const TILE_PX := 32.0

var battle: Uw2BattleScene
var game_state: Uw2GameState
var art: Uw2ArtRegistry
var sea_scene: Uw2SeaScene

var _tex_ships: Texture2D
var _tex_props: Texture2D
var _tex_fx_lg: Texture2D
var _tex_fx_sm: Texture2D
var _tex_ball: Texture2D
var _tex_board: Texture2D
var _tex_fortress: Texture2D

var _t_sec: float = 0.0
var _last_dt: float = 0.016
var time_scale: float = 1.0
var _smooth_map: Dictionary = {} # B -> {visX, visY, prevX, prevY, moving}
var _vis_cam: Vector2 = Vector2.ZERO
var _vis_cam_init: bool = false
var _hud_right_reserve: float = 408.0
var _hover_cell: int = -1
var _last_vp: Dictionary = {}
var _font_bold: Font
var _font_reg: Font
var _surf_grad_tex: Texture2D
var _badge_sb: StyleBoxFlat = null
var _touch_active_id: int = -1
var _touch_start_pos: Vector2 = Vector2.ZERO
var _touch_down_ms: int = 0
var _touch_moved: bool = false
var _touch_multi_blocked: bool = false
var _last_touch_tap_ms: int = -10000

func setup(p_battle: Uw2BattleScene, p_state: Uw2GameState, p_art: Uw2ArtRegistry, p_sea: Uw2SeaScene) -> void:
	battle = p_battle
	game_state = p_state
	art = p_art
	sea_scene = p_sea
	_smooth_map.clear()
	_vis_cam_init = false
	if battle != null:
		_load_textures()

func _ready() -> void:
	var saved_top := offset_top
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	offset_top = saved_top
	clip_contents = true
	mouse_filter = Control.MOUSE_FILTER_STOP
	_font_bold = Uw2Theme.build_font(true)
	_font_reg = Uw2Theme.build_font(false)
	_surf_grad_tex = _make_radial_glow_tex()
	if battle != null or visible:
		_load_textures()

func _refresh_fonts() -> void:
	_font_bold = Uw2Theme.build_font(true)
	_font_reg = Uw2Theme.build_font(false)
	queue_redraw()

func _notification(what: int) -> void:
	if what == NOTIFICATION_VISIBILITY_CHANGED and visible and _tex_ships == null:
		_load_textures()

func _load_textures() -> void:
	if art == null or _tex_ships != null:
		return
	_tex_ships = _load_sheet("battle_ships", "res://assets/art/sheets/battle_ships.png")
	_tex_props = _load_sheet("battle_terrain_props", "res://assets/art/sheets/battle_terrain_props.png")
	_tex_fx_lg = _load_sheet("battle_fx_lg", "res://assets/art/sheets/battle_fx_lg.png")
	_tex_fx_sm = _load_sheet("battle_fx_sm", "res://assets/art/sheets/battle_fx_sm.png")
	_tex_ball = _load_sheet("battle_ball", "res://assets/art/sheets/battle_ball.png")
	_tex_board = _load_sheet("board_fx", "res://assets/art/sheets/board_fx.png")
	_tex_fortress = art.get_texture("res://assets/art/gaiden/sheets/battle_fortress.png")

func _load_sheet(key: String, fallback_path: String) -> Texture2D:
	var u := art.sheet_url(key)
	if not u.is_empty():
		var t := art.get_texture(u)
		if t != null:
			return t
	return art.get_texture(fallback_path)

func _make_radial_glow_tex() -> Texture2D:
	var grad := Gradient.new()
	grad.offsets = PackedFloat32Array([0.0, 0.5, 1.0])
	grad.colors = PackedColorArray([Color(1.0, 1.0, 1.0, 1.0), Color(1.0, 1.0, 1.0, 0.25), Color(1.0, 1.0, 1.0, 0.0)])
	var gt := GradientTexture2D.new()
	gt.gradient = grad
	gt.width = 64
	gt.height = 64
	gt.fill = GradientTexture2D.FILL_RADIAL
	gt.fill_from = Vector2(0.5, 0.5)
	gt.fill_to = Vector2(1.0, 0.5)
	return gt

func set_hud_reserve(w: float) -> void:
	_hud_right_reserve = maxf(0.0, w)

func get_viewport_rect_info() -> Dictionary:
	return _last_vp

func compute_viewport_rect_info(use_target_cam: bool = true) -> Dictionary:
	if battle == null:
		return _last_vp
	return _compute_vp(use_target_cam)

func _process(delta: float) -> void:
	if not visible or battle == null:
		return
	var real_dt := clampf(delta, 0.0, 0.05)
	var sc := maxf(0.0, time_scale)
	var scaled_dt := clampf(delta, 0.0, 0.25) * sc
	_last_dt = scaled_dt
	_t_sec += scaled_dt
	var tvp := _compute_vp(true)
	var target_cam := Vector2(float(tvp["cam_x"]), float(tvp["cam_y"]))
	if not _vis_cam_init:
		_vis_cam = target_cam
		_vis_cam_init = true
	else:
		var cam_alpha := 1.0 - exp(-26.0 * real_dt)
		_vis_cam = _vis_cam.lerp(target_cam, cam_alpha)
		if _vis_cam.distance_squared_to(target_cam) < 0.000004:
			_vis_cam = target_cam
	queue_redraw()

func _battle_mode() -> String:
	if game_state != null:
		var w := int(game_state.get_global("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]
		if w == 1:
			return "storm"
		if w == 3:
			return "overcast"
	var t := int(game_state.get_global("time", 24)) % 72 if game_state != null else 24
	if t >= 24 and t < 48:
		return "day"
	if t >= 12 and t < 24:
		return "dawn"
	if t >= 48 and t < 60:
		return "dusk"
	return "night"

func _compute_vp(use_target_cam: bool = false) -> Dictionary:
	var sz := size
	var avail_w := maxf(320.0, sz.x - _hud_right_reserve - 20.0)
	var avail_h := maxf(240.0, sz.y - 16.0)
	var base_w := float(Uw2BattleState.BATTLE_VIEW_COLS) * TILE_PX
	var base_h := float(Uw2BattleState.BATTLE_VIEW_ROWS) * TILE_PX
	var scale := minf(avail_w / base_w, avail_h / base_h)
	scale = clampf(scale, 0.85, 2.2)
	var vis_cols := clampf(avail_w / (TILE_PX * scale), 10.0, float(Uw2BattleState.BATTLE_WIDTH))
	var vis_rows := clampf(avail_h / (TILE_PX * scale), 9.0, float(Uw2BattleState.BATTLE_HEIGHT))
	var vp_w := vis_cols * TILE_PX * scale
	var vp_h := vis_rows * TILE_PX * scale
	var vp_x := 10.0 + (avail_w - vp_w) * 0.5
	var vp_y := 8.0 + (avail_h - vp_h) * 0.5

	var cam_x := float(battle.combat.camera.x)
	var cam_y := float(battle.combat.camera.y)
	if battle.cam_override != null and battle.cam_override is Vector2:
		var ov: Vector2 = battle.cam_override
		cam_x = ov.x
		cam_y = ov.y
	else:
		cam_x = float(battle.combat.camera.x) + float(Uw2BattleState.BATTLE_VIEW_COLS) * 0.5 - vis_cols * 0.5
		cam_y = float(battle.combat.camera.y) + float(Uw2BattleState.BATTLE_VIEW_ROWS) * 0.5 - vis_rows * 0.5
	var max_cx := maxf(0.0, float(Uw2BattleState.BATTLE_WIDTH) - vis_cols)
	var max_cy := maxf(0.0, float(Uw2BattleState.BATTLE_HEIGHT) - vis_rows)
	cam_x = clampf(cam_x, 0.0, max_cx)
	cam_y = clampf(cam_y, 0.0, max_cy)
	if not use_target_cam and _vis_cam_init:
		cam_x = clampf(_vis_cam.x, 0.0, max_cx)
		cam_y = clampf(_vis_cam.y, 0.0, max_cy)

	return {
		"x": vp_x,
		"y": vp_y,
		"w": vp_w,
		"h": vp_h,
		"scale": scale,
		"cam_x": cam_x,
		"cam_y": cam_y,
		"vis_cols": vis_cols,
		"vis_rows": vis_rows,
	}

func _hex_center(gx: float, gy: float, vp: Dictionary) -> Vector2:
	var sc := float(vp["scale"])
	var cx := float(vp["cam_x"])
	var cy := float(vp["cam_y"])
	var odd_off := 0.5 if (int(round(gx)) & 1) == 1 else 0.0
	return Vector2(
		float(vp["x"]) + (gx - cx + 0.5) * TILE_PX * sc,
		float(vp["y"]) + (gy - cy + 0.5 + odd_off) * TILE_PX * sc
	)

func _hex_poly(center: Vector2, scale: float, shrink: float = 1.0) -> PackedVector2Array:
	var hh := 16.0 * scale * shrink
	var a := 10.67 * scale * shrink
	var r := 21.33 * scale * shrink
	return PackedVector2Array([
		center + Vector2(-a, -hh),
		center + Vector2(a, -hh),
		center + Vector2(r, 0.0),
		center + Vector2(a, hh),
		center + Vector2(-a, hh),
		center + Vector2(-r, 0.0),
	])

static func _hash2(x: float, y: float) -> float:
	var v := sin(x * 127.1 + y * 311.7) * 43758.5453123
	return v - floor(v)

func _draw() -> void:
	if battle == null:
		return
	draw_rect(Rect2(Vector2.ZERO, size), Color("#081222"))

	var vp := _compute_vp()
	_last_vp = vp
	var vp_rect := Rect2(float(vp["x"]), float(vp["y"]), float(vp["w"]), float(vp["h"]))
	var scale := float(vp["scale"])
	var mode := _battle_mode()

	# Clip battlefield drawing cleanly inside vp_rect
	_draw_ocean_backdrop(vp, mode)
	_draw_terrain_and_grid(vp, mode)
	_draw_tactical_marks(vp)
	var units := _draw_ships_and_forts(vp)
	_draw_combat_fx(vp)
	_draw_atmosphere(vp_rect, mode)

	# Matte-clip any sprites/badges extending outside the battlefield viewport
	var matte := Color("#081222")
	draw_rect(Rect2(0.0, 0.0, size.x, vp_rect.position.y), matte)
	draw_rect(Rect2(0.0, vp_rect.end.y, size.x, maxf(0.0, size.y - vp_rect.end.y)), matte)
	draw_rect(Rect2(0.0, 0.0, vp_rect.position.x, size.y), matte)
	draw_rect(Rect2(vp_rect.end.x, 0.0, maxf(0.0, size.x - vp_rect.end.x), size.y), matte)

	# Viewport frame border
	draw_rect(vp_rect.grow(1.0), Color("#b8904a"), false, 2.0)

	# Keep hit list for hover/click tests
	_last_vp["units"] = units

func _draw_ocean_backdrop(vp: Dictionary, mode: String) -> void:
	var r := Rect2(float(vp["x"]), float(vp["y"]), float(vp["w"]), float(vp["h"]))
	var scale := float(vp["scale"])
	var top_col := Color("#0d3c74")
	var bot_col := Color("#072248")
	match mode:
		"night":
			top_col = Color("#081833"); bot_col = Color("#040b18")
		"dawn":
			top_col = Color("#2b4b75"); bot_col = Color("#102749")
		"dusk":
			top_col = Color("#343e6d"); bot_col = Color("#131d3d")
		"storm":
			top_col = Color("#0c1b2e"); bot_col = Color("#1b3654")
		"overcast":
			top_col = Color("#16375a"); bot_col = Color("#265d8a")

	# Vertical ocean gradient via 12 strips
	var strips := 12
	for i in range(strips):
		var t := float(i) / float(strips)
		var col := top_col.lerp(bot_col, t)
		var sr := Rect2(r.position.x, r.position.y + r.size.y * t, r.size.x, r.size.y / float(strips) + 1.0)
		draw_rect(sr, col)

	var w_dir := int(battle.combat.wind_dir) % 6
	var w_str := float(battle.combat.wind_str)
	var w_vec: Vector2 = DIR_VEC[w_dir]
	var speed := (4.0 + w_str * 1.4) * scale * 0.55
	var drift_x := _t_sec * speed * w_vec.x - float(vp["cam_x"]) * TILE_PX * scale
	var drift_y := _t_sec * speed * w_vec.y - float(vp["cam_y"]) * TILE_PX * scale

	# Swell bands (world-anchored infinite scroll without wrap snap-back)
	var band_gap := 62.0 * scale * 0.72
	var band_scroll := drift_y * 0.6 + drift_x * 0.25
	var start_bi := int(floor((-30.0 - band_scroll) / band_gap)) - 1
	var end_bi := int(ceil((r.size.y + 30.0 - band_scroll) / band_gap)) + 1
	for bi in range(start_bi, end_bi + 1):
		var by := r.position.y + float(bi) * band_gap + band_scroll
		if by < r.position.y - 30.0 or by > r.end.y + 30.0:
			continue
		var is_light := (bi & 1) == 0
		var scol := Color(0.61, 0.91, 1.0, 0.055) if is_light else Color(0.02, 0.13, 0.30, 0.085)
		if mode == "night":
			scol = Color(0.57, 0.76, 1.0, 0.045) if is_light else Color(0.015, 0.04, 0.10, 0.10)
		elif mode == "dusk" and is_light:
			scol = Color(1.0, 0.81, 0.57, 0.05)
		var pts := PackedVector2Array()
		var step := 64.0
		var px := -20.0
		while px <= r.size.x + 64.0:
			var wy := clampf(by + sin((px - drift_x * 0.45) * 0.011 + float(bi) * 1.7 + _t_sec * 0.65) * 9.0 * scale * 0.6, r.position.y, r.end.y)
			pts.append(Vector2(clampf(r.position.x + px, r.position.x, r.end.x), wy))
			px += step
		if pts.size() >= 2:
			draw_polyline(pts, scol, maxf(4.0, (12.0 + float(bi & 3) * 3.0) * scale * 0.45), true)

	# World-anchored broken waves & glints
	var cell_w := 54.0 * scale * 0.62
	var cell_h := 32.0 * scale * 0.62
	var start_col := int(floor(-drift_x / cell_w)) - 1
	var end_col := int(ceil((r.size.x - drift_x) / cell_w)) + 1
	var start_row := int(floor(-drift_y / cell_h)) - 1
	var end_row := int(ceil((r.size.y - drift_y) / cell_h)) + 1
	var crest_col := Color(0.76, 0.95, 1.0)
	if mode == "night":
		crest_col = Color(0.65, 0.82, 1.0)
	elif mode == "dusk":
		crest_col = Color(1.0, 0.80, 0.55)
	elif mode == "dawn":
		crest_col = Color(1.0, 0.86, 0.84)

	var sh_pts := PackedVector2Array()
	var sh_cols := PackedColorArray()
	var cr_pts := PackedVector2Array()
	var cr_cols := PackedColorArray()
	for gy in range(start_row, end_row + 1):
		for gx in range(start_col, end_col + 1):
			var h1 := _hash2(float(gx), float(gy))
			if h1 < 0.28:
				continue
			var h2 := _hash2(float(gx) + 19.3, float(gy) - 7.1)
			var h3 := _hash2(float(gx) - 31.7, float(gy) + 13.9)
			var h4 := _hash2(float(gx) + 53.1, float(gy) + 29.4)
			var cx := r.position.x + (float(gx) + 0.5 + (h2 - 0.5) * 0.84) * cell_w + drift_x
			var cy := r.position.y + (float(gy) + 0.5 + (h3 - 0.5) * 0.82) * cell_h + drift_y
			if cx < r.position.x + 8.0 or cx > r.end.x - 8.0 or cy < r.position.y + 6.0 or cy > r.end.y - 6.0:
				continue
			var breath := 0.5 + 0.5 * sin(_t_sec * (1.15 + h4 * 1.15) + h1 * TAU + h2 * 4.1)
			var vis_a := 0.28 + 0.72 * breath
			var half_len := (6.5 + h4 * 11.0) * scale * 0.6
			var tilt := (h2 - 0.5) * 0.24
			var dx := cos(tilt) * half_len
			var dy := sin(tilt) * half_len
			var lift := (1.1 + h3 * 1.9) * scale * 0.55
			var s_mid := Vector2(cx, cy + 2.0 - lift * 0.6)
			var s_col := Color(0.02, 0.12, 0.28, 0.13 * vis_a)
			sh_pts.append(Vector2(cx - dx, cy + 2.0 - dy)); sh_pts.append(s_mid); sh_cols.append(s_col)
			sh_pts.append(s_mid); sh_pts.append(Vector2(cx + dx, cy + 2.0 + dy)); sh_cols.append(s_col)
			var c_mid := Vector2(cx, cy - lift)
			var c_col := Color(crest_col.r, crest_col.g, crest_col.b, 0.16 * vis_a)
			cr_pts.append(Vector2(cx - dx * 0.9, cy - dy * 0.9)); cr_pts.append(c_mid); cr_cols.append(c_col)
			cr_pts.append(c_mid); cr_pts.append(Vector2(cx + dx * 0.9, cy + dy * 0.9)); cr_cols.append(c_col)
	if not sh_pts.is_empty():
		draw_multiline_colors(sh_pts, sh_cols, maxf(1.0, 1.5 * scale * 0.55), false)
	if not cr_pts.is_empty():
		draw_multiline_colors(cr_pts, cr_cols, maxf(1.0, 1.1 * scale * 0.55), false)

func _cell_visual_at(gx: int, gy: int) -> int:
	var c := int(battle.combat.terrain[battle.map_at(gx, gy)])
	if battle.unmanned_cells.has("%d,%d" % [gx, gy]):
		c &= ~Uw2BattleState.BattleCell["BLOCKED"]
	return c

func _draw_terrain_and_grid(vp: Dictionary, mode: String) -> void:
	var scale := float(vp["scale"])
	var r := Rect2(float(vp["x"]), float(vp["y"]), float(vp["w"]), float(vp["h"]))
	var min_gx := maxi(0, int(floor(float(vp["cam_x"]))) - 1)
	var max_gx := mini(Uw2BattleState.BATTLE_WIDTH - 1, int(ceil(float(vp["cam_x"]) + float(vp["vis_cols"]))) + 1)
	var min_gy := maxi(0, int(floor(float(vp["cam_y"]))) - 1)
	var max_gy := mini(Uw2BattleState.BATTLE_HEIGHT - 1, int(ceil(float(vp["cam_y"]) + float(vp["vis_rows"]))) + 1)

	var grid_col := Color(0.67, 0.83, 1.0, 0.095) if mode == "night" else Color(1.0, 1.0, 1.0, 0.085)
	var grid_segs := PackedVector2Array()
	var land_queue: Array[Dictionary] = []

	for gy in range(min_gy, max_gy + 1):
		for gx in range(min_gx, max_gx + 1):
			var c := _cell_visual_at(gx, gy)
			var center := _hex_center(float(gx), float(gy), vp)
			if center.x < r.position.x - 24.0 or center.x > r.end.x + 24.0 or center.y < r.position.y - 24.0 or center.y > r.end.y + 24.0:
				continue
			if (c & Uw2BattleState.BattleCell["BLOCKED"]) == 0:
				var poly := _hex_poly(center, scale, 1.0)
				for pi in range(6):
					grid_segs.append(poly[pi])
					grid_segs.append(poly[(pi + 1) % 6])
			var t := c & Uw2BattleState.BattleCell["TILE_MASK"]
			var is_land := ((c & Uw2BattleState.BattleCell["BLOCKED"]) != 0) or t >= 2
			if not is_land:
				continue
			if t == 3 and (c & Uw2BattleState.BattleCell["BLOCKED"]) == 0:
				var pulse := 0.5 + 0.5 * sin(_t_sec * 2.4 + float(gx) * 1.1 + float(gy) * 1.7)
				if _surf_grad_tex != null:
					var rad := 20.0 * scale
					draw_texture_rect(_surf_grad_tex, Rect2(center.x - rad, center.y - rad, rad * 2.0, rad * 2.0), false, Color(0.34, 0.81, 0.88, 0.34))
				draw_arc(center + Vector2(0, 2.0 * scale), (7.0 + 3.0 * pulse) * scale, PI * 1.15, PI * 1.85, 12, Color(0.92, 0.98, 1.0, 0.28 + 0.25 * pulse), 1.5, true)
				continue
			var surf := 0.5 + 0.5 * sin(_t_sec * 2.2 + float(gx) * 0.9 + float(gy) * 1.4)
			var halo_r := (23.0 if t == 2 else 28.0) * scale
			if _surf_grad_tex != null:
				draw_texture_rect(_surf_grad_tex, Rect2(center.x - halo_r, center.y + 2.0 * scale - halo_r, halo_r * 2.0, halo_r * 2.0), false, Color(0.24, 0.78, 0.83, 0.38))
			draw_arc(center + Vector2(0, 3.0 * scale), (14.5 + 2.0 * surf) * scale, 0.0, TAU, 20, Color(0.91, 0.97, 1.0, 0.20 + 0.18 * surf), maxf(1.0, 1.5 * scale * 0.6), true)
			land_queue.append({"gx": gx, "gy": gy, "t": t, "sx": center.x, "sy": center.y})
	if not grid_segs.is_empty():
		draw_multiline(grid_segs, grid_col, 1.0, false)

	land_queue.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a["sy"]) < float(b["sy"]))
	if _tex_props != null:
		for item in land_queue:
			var t := int(item["t"])
			var gx := int(item["gx"])
			var gy := int(item["gy"])
			var prop_idx := 1 if ((gx * 7 + gy * 13) & 1) != 0 else 3
			var mult := 1.38
			if t == 2:
				prop_idx = 0; mult = 1.24
			elif t == 4:
				prop_idx = 2; mult = 1.48
			var sz := TILE_PX * scale * mult
			var dest := Rect2(float(item["sx"]) - sz * 0.5, float(item["sy"]) - sz * 0.56, sz, sz)
			if dest.intersects(r):
				draw_texture_rect_region(_tex_props, dest, Rect2(float(prop_idx * 128), 0.0, 128.0, 128.0))

func _draw_tactical_marks(vp: Dictionary) -> void:
	var scale := float(vp["scale"])
	var r := Rect2(float(vp["x"]), float(vp["y"]), float(vp["w"]), float(vp["h"]))
	var pulse := 0.5 + 0.5 * sin(_t_sec * 5.2)

	for key in battle.marks.keys():
		var parts := str(key).split(",")
		if parts.size() != 2:
			continue
		var gx := int(parts[0])
		var gy := int(parts[1])
		var kind := int(battle.marks[key])
		var c := _hex_center(float(gx), float(gy), vp)
		if not r.grow(24.0).has_point(c):
			continue
		if (kind & Uw2BattleState.ROUTE_MARK) != 0:
			var poly := _hex_poly(c, scale, 0.90)
			draw_colored_polygon(poly, Color(86.0 / 255.0, 212.0 / 255.0, 1.0, 0.24))
			var outline := poly.duplicate(); outline.append(poly[0])
			draw_polyline(outline, Color(176.0 / 255.0, 240.0 / 255.0, 1.0, 0.88), maxf(1.5, 1.8 * scale * 0.65), true)
			var dv: Vector2 = DIR_VEC[(kind & 7) % 6]
			var ang := atan2(dv.y, dv.x)
			var ca := cos(ang); var sa := sin(ang)
			var ar := 8.5 * scale
			var raw_pts := [Vector2(ar, 0.0), Vector2(-ar * 0.65, -ar * 0.62), Vector2(-ar * 0.25, 0.0), Vector2(-ar * 0.65, ar * 0.62)]
			var apts := PackedVector2Array()
			for pt in raw_pts:
				apts.append(c + Vector2(pt.x * ca - pt.y * sa, pt.x * sa + pt.y * ca))
			draw_colored_polygon(apts, Color("#fff1a8"))
			var aout := apts.duplicate(); aout.append(apts[0])
			draw_polyline(aout, Color("#1b3a5c"), 1.5, true)
		elif kind == 1:
			var poly := _hex_poly(c, scale, 0.92)
			draw_colored_polygon(poly, Color(56.0 / 255.0, 224.0 / 255.0, 152.0 / 255.0, 0.20 + 0.08 * pulse))
			var outline := poly.duplicate(); outline.append(poly[0])
			draw_polyline(outline, Color("#6ef7be"), maxf(1.8, 2.2 * scale * 0.65), true)
		elif kind == 2:
			var poly := _hex_poly(c, scale, 0.91)
			draw_colored_polygon(poly, Color(92.0 / 255.0, 184.0 / 255.0, 1.0, 0.16))
			var outline := poly.duplicate(); outline.append(poly[0])
			draw_polyline(outline, Color(148.0 / 255.0, 218.0 / 255.0, 1.0, 0.72), maxf(1.2, 1.5 * scale * 0.65), true)
		elif kind == 3:
			var poly := _hex_poly(c, scale, 0.94)
			draw_colored_polygon(poly, Color(1.0, 192.0 / 255.0, 56.0 / 255.0, 0.22 + 0.10 * pulse))
			var outline := poly.duplicate(); outline.append(poly[0])
			draw_polyline(outline, Color("#ffd666"), maxf(2.0, 2.4 * scale * 0.65), true)
		elif kind == 4:
			var poly := _hex_poly(c, scale, 0.94)
			draw_colored_polygon(poly, Color(1.0, 72.0 / 255.0, 82.0 / 255.0, 0.24 + 0.10 * pulse))
			var outline := poly.duplicate(); outline.append(poly[0])
			draw_polyline(outline, Color("#ff6b74"), maxf(2.2, 2.6 * scale * 0.65), true)

	# Hover / keyboard cursor hex outline during pick_cell
	if battle.pick_active:
		var cur_cell := battle.pick_cursor if battle.pick_cursor >= 0 else _hover_cell
		if cur_cell >= 0:
			@warning_ignore("integer_division")
			var hx := cur_cell % Uw2BattleState.BATTLE_WIDTH
			@warning_ignore("integer_division")
			var hy := int(cur_cell / Uw2BattleState.BATTLE_WIDTH)
			var hc := _hex_center(float(hx), float(hy), vp)
			if r.grow(24.0).has_point(hc):
				var poly := _hex_poly(hc, scale, 0.96)
				draw_colored_polygon(poly, Color(1.0, 232.0 / 255.0, 128.0 / 255.0, 0.14 + 0.10 * pulse))
				var outline := poly.duplicate(); outline.append(poly[0])
				draw_polyline(outline, Color("#fff099"), maxf(2.2, 2.8 * scale * 0.65), true)

func _draw_ships_and_forts(vp: Dictionary) -> Array[Dictionary]:
	var scale := float(vp["scale"])
	var r := Rect2(float(vp["x"]), float(vp["y"]), float(vp["w"]), float(vp["h"]))
	var list: Array[Dictionary] = []
	var seen: Dictionary = {}
	var dt_sec := _last_dt
	var lerp_alpha := 1.0 - exp(-16.0 * dt_sec)
	var cam_x := float(vp["cam_x"])
	var cam_y := float(vp["cam_y"])
	var vp_x := float(vp["x"])
	var vp_y := float(vp["y"])

	for k in range(4):
		var flag_id := int(battle.combat.fleet(k + 1).get("flagshipId", 0))
		var B := flag_id
		while B != 0:
			var sh_d := battle.combat.ship(B)
			var s_ref := int(sh_d.get("slotRef", 0))
			if s_ref > 0:
				var slot := Uw2WorldHelpers.ship_slot_by_ref(game_state, s_ref)
				var ship_rec := game_state.ship(int(slot.get("ship", 0)))
				var ship_type := int(ship_rec.get("type", 0))
				var is_fort := game_state.is_gaiden and Uw2GaidenFortress.is_sea_fortress_type(ship_type)
				var dur := int(slot.get("durability", 0))
				var destroyed := dur <= 0 or (int(sh_d.get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) != 0
				if not (destroyed and not is_fort):
					var cp := battle.pos(B)
					var gx := float(cp.x)
					var gy := float(cp.y)
					var target := _hex_center(gx, gy, vp)
					var dir := int(sh_d.get("direction", 0)) % 6
					var sm: Dictionary = _smooth_map.get(B, {})
					if sm.is_empty() or Vector2(gx - float(sm["prevX"]), gy - float(sm["prevY"])).length() > 2.2:
						sm = {"visX": gx, "visY": gy, "prevX": gx, "prevY": gy, "moving": 0.0}
					else:
						if gx != float(sm["prevX"]) or gy != float(sm["prevY"]):
							sm["prevX"] = gx
							sm["prevY"] = gy
							sm["moving"] = 1.0
						sm["visX"] = float(sm["visX"]) + (gx - float(sm["visX"])) * lerp_alpha
						sm["visY"] = float(sm["visY"]) + (gy - float(sm["visY"])) * lerp_alpha
						var rem := Vector2(gx - float(sm["visX"]), gy - float(sm["visY"])).length()
						if rem < 0.015:
							sm["visX"] = gx
							sm["visY"] = gy
							sm["moving"] = maxf(0.0, float(sm["moving"]) - dt_sec * 4.0)
						else:
							sm["moving"] = 1.0
					_smooth_map[B] = sm
					seen[B] = true

					var vis_x := float(sm["visX"])
					var vis_y := float(sm["visY"])
					var fl_x := int(floor(vis_x))
					var frac_x := vis_x - float(fl_x)
					var par0 := 0.5 if (fl_x & 1) != 0 else 0.0
					var par1 := 0.5 if ((fl_x + 1) & 1) != 0 else 0.0
					var stagger_y := lerpf(par0, par1, frac_x)
					var sm_sx := vp_x + (vis_x - cam_x + 0.5) * TILE_PX * scale
					var sm_sy := vp_y + (vis_y - cam_y + 0.5 + stagger_y) * TILE_PX * scale

					var fl := int(sh_d.get("affiliation", 0))
					var is_player_side := (fl & Uw2BattleState.Affiliation["PLAYER_SIDE"]) != 0
					var is_ally_reinforce := is_player_side and ((fl & Uw2BattleState.Affiliation["REINFORCEMENT"]) != 0)
					var sprite_row := 0 if is_player_side else 1
					if (int(ship_rec.get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) == 0:
						sprite_row += 2
					list.append({
						"B": B,
						"sideIdx": k,
						"sx": target.x if absf(sm_sx - target.x) < 0.5 else sm_sx,
						"sy": target.y if absf(sm_sy - target.y) < 0.5 else sm_sy,
						"moving": float(sm["moving"]) > 0.05,
						"dir": dir,
						"fl": fl,
						"isPlayerSide": is_player_side,
						"isAllyReinforce": is_ally_reinforce,
						"isFlag": flag_id == B,
						"slotIdx": fl & Uw2BattleState.Affiliation["INDEX_MASK"],
						"crew": int(slot.get("crew", 0)),
						"dur": dur,
						"maxDur": int(slot.get("maxDurability", 1)),
						"spriteIdx": sprite_row * 6 + dir,
						"isFortress": is_fort,
						"fortressIdx": Uw2GaidenFortress.fortress_sprite_index(ship_type, destroyed) if is_fort else 0,
						"destroyed": destroyed,
					})
			B = int(sh_d.get("nextShipId", 0))

	for key in _smooth_map.keys():
		if not seen.has(key):
			_smooth_map.erase(key)

	list.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a["sy"]) < float(b["sy"]))
	var active_ship_id := battle.combat.active_ship_id

	for sh in list:
		var sx := float(sh["sx"])
		var sy := float(sh["sy"])
		if sx < r.position.x - 40.0 or sx > r.end.x + 40.0 or sy < r.position.y - 40.0 or sy > r.end.y + 40.0:
			continue
		var is_fort := bool(sh["isFortress"])
		var bob := 0.0 if is_fort else sin(_t_sec * 2.2 + float(sh["B"]) * 0.13) * 1.6 * scale
		var draw_y := sy + bob

		# Selected / Hovered hex highlight or Active ship acting ring (1:1
		var sh_id := int(sh["B"])
		if not bool(sh["destroyed"]):
			if battle.selected_ship == sh_id:
				var p_sel := 0.5 + 0.5 * sin(_t_sec * 5.2)
				var poly := _hex_poly(Vector2(sx, sy), scale, 0.92)
				draw_colored_polygon(poly, Color(1.0, 224.0 / 255.0, 102.0 / 255.0, 0.16 + 0.08 * p_sel))
				var out_p := poly.duplicate(); out_p.append(poly[0])
				draw_polyline(out_p, Color("#ffe066"), maxf(2.0, 2.5 * scale * 0.65), true)
			elif battle.hover_ship == sh_id:
				var poly := _hex_poly(Vector2(sx, sy), scale, 0.90)
				draw_colored_polygon(poly, Color(125.0 / 255.0, 224.0 / 255.0, 1.0, 0.14))
				var out_p := poly.duplicate(); out_p.append(poly[0])
				draw_polyline(out_p, Color(148.0 / 255.0, 232.0 / 255.0, 1.0, 0.88), maxf(1.6, 2.0 * scale * 0.62), true)
			elif sh_id == active_ship_id:
				var p_act := 0.5 + 0.5 * sin(_t_sec * 4.5)
				var act_col := Color(1.0, 232.0 / 255.0, 118.0 / 255.0, 0.55 + 0.35 * p_act) if bool(sh["isPlayerSide"]) else Color(1.0, 110.0 / 255.0, 110.0 / 255.0, 0.55 + 0.35 * p_act)
				var ell := PackedVector2Array()
				var rx := 16.0 * scale; var ry := 10.0 * scale
				var ec := Vector2(sx, sy + 5.0 * scale)
				for ei in range(25):
					var ea := float(ei) * TAU / 24.0
					ell.append(ec + Vector2(cos(ea) * rx, sin(ea) * ry))
				draw_polyline(ell, act_col, 2.2, true)

		if is_fort:
			if _tex_fortress != null:
				var fidx := int(sh["fortressIdx"])
				var col := fidx % 7
				@warning_ignore("integer_division")
				var row := int(fidx / 7)
				var tw := floorf(_tex_fortress.get_width() / 7.0)
				var th := floorf(_tex_fortress.get_height() / 2.0)
				var fsz := TILE_PX * scale * 1.32
				draw_texture_rect_region(
					_tex_fortress,
					Rect2(sx - fsz * 0.5, sy - fsz * 0.5, fsz, fsz),
					Rect2(float(col) * tw, float(row) * th, tw, th)
				)
		else:
			# Water ripple & moving wake
			var rip := fmod(_t_sec * 0.55 + float(sh_id) * 0.17, 1.0)
			draw_arc(Vector2(sx, sy + 6.0 * scale), (10.0 + rip * 7.0) * scale, 0.0, TAU, 16, Color(0.75, 0.93, 1.0, (1.0 - rip) * 0.18), 1.0, true)
			if bool(sh["moving"]):
				var dv: Vector2 = DIR_VEC[int(sh["dir"]) % 6]
				var wake_pts := PackedVector2Array([
					Vector2(sx, sy + 4.0 * scale),
					Vector2(sx - dv.x * 16.0 * scale, sy + 4.0 * scale - dv.y * 16.0 * scale),
				])
				draw_polyline(wake_pts, Color(0.84, 0.96, 1.0, 0.36), 3.2 * scale, true)

			var sz := TILE_PX * scale * 1.50
			if _tex_ships != null:
				var sidx := int(sh["spriteIdx"])
				var scol := sidx % 6
				@warning_ignore("integer_division")
				var srow := int(sidx / 6)
				var src_rect := Rect2(float(scol * 128), float(srow * 128), 128.0, 128.0)
				# Subtle inverted hull reflection
				draw_texture_rect_region(
					_tex_ships,
					Rect2(sx - sz * 0.5, sy + sz * 0.56, sz, -sz * 0.52),
					src_rect,
					Color(1.0, 1.0, 1.0, 0.20)
				)
				# Drop shadow
				draw_circle(Vector2(sx + 1.5 * scale, sy + 6.0 * scale), 10.0 * scale, Color(0.01, 0.04, 0.10, 0.30))
				# Main ship sprite
				draw_texture_rect_region(
					_tex_ships,
					Rect2(sx - sz * 0.5, draw_y - sz * 0.56, sz, sz),
					src_rect
				)

		# Faction badge (rounded pill at top-left/right) & damaged-only HP bar beneath ship (1:1
		if not bool(sh["destroyed"]):
			var fl_v := int(sh["fl"])
			var is_reinf_slot := (fl_v & Uw2BattleState.Affiliation["REINFORCEMENT_SLOT"]) != 0
			var is_flag := bool(sh["isFlag"])
			var s_crew := int(sh["crew"])
			var b_scale := maxf(0.85, scale * 0.62)
			var bw := (22.0 if is_flag else 16.0) * b_scale
			var bh := 14.0 * b_scale
			var bx := sx + (10.0 if is_reinf_slot else -11.0) * scale
			var by := draw_y - 12.0 * scale

			var fill_col: Color
			var bd_col: Color
			if s_crew <= 0:
				fill_col = Color(0.165, 0.188, 0.227, 0.88)
				bd_col = Color("#94a3b8")
			elif bool(sh["isPlayerSide"]):
				fill_col = Color(0.063, 0.431, 0.322, 0.92) if bool(sh["isAllyReinforce"]) else Color(0.094, 0.267, 0.541, 0.92)
				bd_col = Color("#ffd859") if is_flag else Color("#93c5fd")
			else:
				fill_col = Color(0.580, 0.110, 0.141, 0.92)
				bd_col = Color("#ffd859") if is_flag else Color("#fca5a5")

			if _badge_sb == null:
				_badge_sb = Uw2Theme.make_badge_style(fill_col, bd_col, 2 if is_flag else 1, 4, true)
			_badge_sb.bg_color = fill_col
			_badge_sb.border_color = bd_col
			_badge_sb.set_border_width_all(2 if is_flag else 1)
			draw_style_box(_badge_sb, Rect2(bx - bw * 0.5, by - bh * 0.5, bw, bh))

			if _font_bold != null:
				var tag := "×" if s_crew <= 0 else (("★%d" % int(sh["slotIdx"])) if is_flag else str(int(sh["slotIdx"])))
				var fs := maxi(9, int(round(9.5 * b_scale)))
				var tsz := _font_bold.get_string_size(tag, HORIZONTAL_ALIGNMENT_LEFT, -1, fs)
				draw_string(
					_font_bold,
					Vector2(bx - tsz.x * 0.5, by + fs * 0.36),
					tag,
					HORIZONTAL_ALIGNMENT_LEFT,
					-1,
					fs,
					Color("#ffe87a") if is_flag else Color("#ffffff")
				)

			var dur_v := int(sh["dur"])
			var max_dur_v := int(sh["maxDur"])
			if max_dur_v > 0 and dur_v < max_dur_v:
				var pct := clampf(float(dur_v) / float(max_dur_v), 0.0, 1.0)
				var bar_w := 22.0 * scale * 0.85
				var bar_h := maxf(3.0, 3.5 * scale * 0.6)
				var bar_x := sx - bar_w * 0.5
				var bar_y := sy + 11.0 * scale
				var hp_col := Color("#ef4444") if pct < 0.35 else (Color("#f59e0b") if pct < 0.68 else Color("#34d399"))
				draw_rect(Rect2(bar_x - 1.0, bar_y - 1.0, bar_w + 2.0, bar_h + 2.0), Color(0.031, 0.063, 0.118, 0.78))
				draw_rect(Rect2(bar_x, bar_y, bar_w * pct, bar_h), hp_col)

	return list

func _draw_combat_fx(vp: Dictionary) -> void:
	var scale := float(vp["scale"])
	var core_x := float(vp["x"]) + (float(battle.combat.camera.x) - float(vp["cam_x"])) * TILE_PX * scale
	var core_y := float(vp["y"]) + (float(battle.combat.camera.y) - float(vp["cam_y"])) * TILE_PX * scale

	var ball: Variant = battle.fx.get("ball", null)
	if ball is Dictionary:
		var b: Dictionary = ball
		var trail: Array = b.get("trail", [])
		var tlen := maxi(1, trail.size())
		for i in range(trail.size()):
			var tv: Vector2 = trail[i]
			var frac := float(i + 1) / float(tlen)
			var px := core_x + tv.x * scale
			var py := core_y + tv.y * scale
			draw_circle(Vector2(px, py), (2.2 + (1.0 - frac) * 3.8) * scale * 0.65, Color(232.0 / 255.0, 236.0 / 255.0, 244.0 / 255.0, frac * 0.42))

		var bvx := float(b.get("vx", 0.0))
		var bvy := float(b.get("vy", 0.0))
		var bx := core_x + bvx * scale
		var by := core_y + bvy * scale
		var bx0 := float(b.get("x0", bvx)); var by0 := float(b.get("y0", bvy))
		var bx1 := float(b.get("x1", bvx)); var by1 := float(b.get("y1", bvy))
		var total_d := maxf(1.0, Vector2(bx1 - bx0, by1 - by0).length())
		var cur_d := Vector2(bvx - bx0, bvy - by0).length()
		var t_lin := clampf(cur_d / total_d, 0.0, 1.0)
		var sea_x := core_x + lerpf(bx0, bx1, t_lin) * scale
		var sea_y := core_y + lerpf(by0, by1, t_lin) * scale + 6.0 * scale
		draw_circle(Vector2(sea_x, sea_y), 4.0 * scale * 0.65, Color(4.0 / 255.0, 12.0 / 255.0, 28.0 / 255.0, 0.38))
		if _surf_grad_tex != null:
			var gr := 11.0 * scale * 0.65
			draw_texture_rect(_surf_grad_tex, Rect2(bx - gr, by - gr, gr * 2.0, gr * 2.0), false, Color(1.0, 0.82, 0.47, 0.72))
		var bsz := 11.0 * scale
		if _tex_ball != null:
			draw_texture_rect(_tex_ball, Rect2(bx - bsz * 0.5, by - bsz * 0.5, bsz, bsz), false)
		else:
			draw_circle(Vector2(bx, by), bsz * 0.42, Color("#262c38"))

	var imp: Variant = battle.fx.get("impact", null)
	if imp is Dictionary:
		var im: Dictionary = imp
		var p1 := _hex_center(float(im.get("tx", im.get("x", 0))), float(im.get("ty", im.get("y", 0))), vp)
		var sm_f := int(im.get("smFrame", -1))
		if sm_f >= 0:
			var sm_off_x := (8.0 if int(im.get("smOffset", 0)) != 0 else -8.0) * scale
			var sm_x := p1.x + sm_off_x
			var sm_y := p1.y + 6.0 * scale
			var ring_r := (8.0 + float(sm_f) * 6.0) * scale
			draw_arc(Vector2(sm_x, sm_y + 4.0 * scale), ring_r, 0.0, TAU, 20, Color(224.0 / 255.0, 248.0 / 255.0, 1.0, maxf(0.1, 0.72 - float(sm_f) * 0.15)), 1.8, true)
			if _tex_fx_sm != null:
				var sw := 24.0 * scale * 1.15; var sh := 30.0 * scale * 1.15
				draw_texture_rect_region(_tex_fx_sm, Rect2(sm_x - sw * 0.5, sm_y - sh * 0.78, sw, sh), Rect2(float((sm_f & 3) * 64), 0.0, 64.0, 80.0))
		var lg_f := int(im.get("lgFrame", -1))
		if lg_f >= 0:
			if _surf_grad_tex != null:
				var fr := (30.0 if lg_f <= 1 else 22.0) * scale
				var fcol := Color(1.0, 0.94, 0.67, 0.78) if lg_f <= 1 else Color(1.0, 0.63, 0.24, 0.35)
				draw_texture_rect(_surf_grad_tex, Rect2(p1.x - fr, p1.y - fr, fr * 2.0, fr * 2.0), false, fcol)
			if _tex_fx_lg != null:
				var lsz := TILE_PX * scale * 1.55
				draw_texture_rect_region(_tex_fx_lg, Rect2(p1.x - lsz * 0.5, p1.y - lsz * 0.54, lsz, lsz), Rect2(float((lg_f & 3) * 128), 0.0, 128.0, 128.0))

	var brd: Variant = battle.fx.get("board", null)
	if brd is Dictionary:
		var bd: Dictionary = brd
		var p2 := _hex_center(float(bd.get("x", 0)), float(bd.get("y", 0)), vp)
		if _tex_board != null:
			var bsz := TILE_PX * scale * 1.45
			draw_texture_rect_region(_tex_board, Rect2(p2.x - bsz * 0.5, p2.y - bsz * 0.55, bsz, bsz), Rect2(float((int(bd.get("frame", 0)) & 3) * 128), 0.0, 128.0, 128.0))

func _draw_atmosphere(r: Rect2, mode: String) -> void:
	if mode == "dusk":
		draw_rect(r, Color(0.85, 0.45, 0.25, 0.10))
	elif mode == "dawn":
		draw_rect(r, Color(0.95, 0.72, 0.76, 0.09))
	elif mode == "night":
		draw_rect(r, Color(0.04, 0.09, 0.21, 0.22))
	elif mode == "storm":
		draw_rect(r, Color(0.03, 0.06, 0.12, 0.24))

func _screen_to_hex(mpos: Vector2) -> int:
	if battle == null or _last_vp.is_empty():
		return -1
	var vp := _last_vp
	var r := Rect2(float(vp["x"]), float(vp["y"]), float(vp["w"]), float(vp["h"]))
	if not r.has_point(mpos):
		return -1
	var scale := float(vp["scale"])
	var cx := float(vp["cam_x"])
	var cy := float(vp["cam_y"])
	var gx_est := int(round((mpos.x - float(vp["x"])) / (TILE_PX * scale) + cx - 0.5))
	var best_cell := -1
	var best_d2 := 1e12
	for gx in range(maxi(0, gx_est - 1), mini(Uw2BattleState.BATTLE_WIDTH, gx_est + 2)):
		var odd_off := 0.5 if (gx & 1) == 1 else 0.0
		var gy_est := int(round((mpos.y - float(vp["y"])) / (TILE_PX * scale) + cy - 0.5 - odd_off))
		for gy in range(maxi(0, gy_est - 1), mini(Uw2BattleState.BATTLE_HEIGHT, gy_est + 2)):
			var hc := _hex_center(float(gx), float(gy), vp)
			var d2 := mpos.distance_squared_to(hc)
			if d2 < best_d2:
				best_d2 = d2
				best_cell = battle.map_at(gx, gy)
	return best_cell

func _hit_test_ship(mpos: Vector2, coarse: bool = false) -> Dictionary:
	if _last_vp.is_empty() or not _last_vp.has("units"):
		return {}
	var units: Array = _last_vp["units"]
	var scale := float(_last_vp["scale"])
	var radius := (28.0 if coarse else 24.0) * scale
	var best: Dictionary = {}
	var best_d := radius * radius
	for i in range(units.size() - 1, -1, -1):
		var sh: Dictionary = units[i]
		if bool(sh.get("destroyed", false)):
			continue
		var base_c := Vector2(float(sh["sx"]), float(sh["sy"]))
		var hull_c := Vector2(float(sh["sx"]), float(sh["sy"]) - 4.0 * scale)
		var d2 := minf(mpos.distance_squared_to(base_c), mpos.distance_squared_to(hull_c))
		if d2 <= best_d:
			best_d = d2
			best = {
				"ptr": int(sh["B"]),
				"sideIdx": int(sh.get("sideIdx", 0)),
				"isAlly": bool(sh["isPlayerSide"]),
				"kind": "flagship" if bool(sh["isFlag"]) else ("subordinate" if bool(sh["isPlayerSide"]) and not bool(sh["isAllyReinforce"]) else "other"),
			}
	return best

func _dispatch_pick_at(pos: Vector2, coarse: bool) -> bool:
	if battle.pick_active:
		var cell := _screen_to_hex(pos)
		if cell >= 0:
			cell_picked.emit(cell)
			return true
		return false
	var hit := _hit_test_ship(pos, coarse)
	if not hit.is_empty():
		ship_clicked.emit(hit)
		return true
	return false

func _gui_input(event: InputEvent) -> void:
	if battle == null:
		return
	if event is InputEventScreenTouch:
		var st := event as InputEventScreenTouch
		if st.pressed:
			if _touch_active_id >= 0 and _touch_active_id != st.index:
				_touch_multi_blocked = true
				_touch_active_id = -1
				return
			_touch_multi_blocked = false
			_touch_active_id = st.index
			_touch_start_pos = st.position
			_touch_down_ms = Time.get_ticks_msec()
			_touch_moved = false
		else:
			if _touch_active_id != st.index:
				_touch_multi_blocked = false
				return
			var blocked := _touch_multi_blocked or _touch_moved or (Time.get_ticks_msec() - _touch_down_ms >= 450)
			_touch_active_id = -1
			_touch_multi_blocked = false
			if not blocked:
				_last_touch_tap_ms = Time.get_ticks_msec()
				if _dispatch_pick_at(st.position, true):
					accept_event()
		return
	elif event is InputEventScreenDrag:
		var sd := event as InputEventScreenDrag
		if _touch_active_id == sd.index and not _touch_moved:
			if sd.position.distance_to(_touch_start_pos) > 14.0:
				_touch_moved = true
		return
	if event is InputEventMouseMotion:
		var mm := event as InputEventMouseMotion
		_hover_cell = _screen_to_hex(mm.position)
		if battle.pick_active and _hover_cell >= 0:
			battle.pick_cursor = _hover_cell
		var hit := _hit_test_ship(mm.position, false)
		var new_h := int(hit.get("ptr", 0)) if not hit.is_empty() else 0
		if battle.hover_ship != new_h:
			battle.hover_ship = new_h
		ship_hovered.emit(hit)
		mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if (not hit.is_empty() or (battle.pick_active and _hover_cell >= 0)) else Control.CURSOR_ARROW
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if not mb.pressed:
			return
		if mb.button_index == MOUSE_BUTTON_RIGHT:
			if battle.pick_active:
				cancel_picked.emit()
				accept_event()
		elif mb.button_index == MOUSE_BUTTON_LEFT:
			if Time.get_ticks_msec() - _last_touch_tap_ms < 400:
				return
			if _dispatch_pick_at(mb.position, false):
				accept_event()
