class_name Uw2TitleScreen
extends Control
## 1:1 Title Screen + Load / New Game / Presets / Settings modals

signal start_world_requested(named_world: Dictionary, label: String, extra_logs: Array)
signal start_gaiden_new_game_requested(named_world: Dictionary, label: String, hero_id: int)

const SONG_TITLE := 3

const PRESET_HERO_TABS := [
	{ "key": "uw2_0", "label": "约翰", "campaign": "uw2", "heroId": 0, "portraitId": 0 },
	{ "key": "uw2_1", "label": "卡特琳娜", "campaign": "uw2", "heroId": 1, "portraitId": 1 },
	{ "key": "uw2_2", "label": "奥托", "campaign": "uw2", "heroId": 2, "portraitId": 2 },
	{ "key": "uw2_3", "label": "恩斯特", "campaign": "uw2", "heroId": 3, "portraitId": 3 },
	{ "key": "uw2_4", "label": "皮耶德", "campaign": "uw2", "heroId": 4, "portraitId": 4 },
	{ "key": "uw2_5", "label": "阿兰", "campaign": "uw2", "heroId": 5, "portraitId": 5 },
	{ "key": "gaiden_0", "label": "外传·米兰达", "campaign": "gaiden", "heroId": 0, "portraitId": 130 },
	{ "key": "gaiden_1", "label": "外传·萨尔瓦多", "campaign": "gaiden", "heroId": 1, "portraitId": 131 },
]

var _art: Uw2ArtRegistry
var _messages: Uw2Messages
var _audio: Uw2AudioManager
var _prefs: Uw2Prefs
var _save_store: Uw2SaveStore
var _uw2_base_world: Dictionary
var _gaiden_assets: Uw2GaidenAssets

var _map_tex: Texture2D
var _stars: Array = []
var _embers: Array = []
var _elapsed: float = 0.0
var _selected_menu: int = 0
var _menu_buttons: Array[Button] = []
var _menu_rows: Array[Dictionary] = []
var _stage_margin: MarginContainer
var _stage_vbox: VBoxContainer
var _sub_lbl: Label
var _title_lbl: Label
var _rule_row: HBoxContainer
var _menu_panel: PanelContainer
var _menu_grid: GridContainer
var _update_slot: Control
var _update_btn: Button
var _update_pad: MarginContainer
var _update_dot: Panel
var _update_lbl: Label
var _unsub_update: Callable = Callable()
var _bg_rect: ColorRect
var _sea_canvas: Control
var _vignette_rect: ColorRect
var _compass_canvas: Control
var _modal_layer: Control
var _transitioning: bool = false

func setup(
	art: Uw2ArtRegistry,
	messages: Uw2Messages,
	audio: Uw2AudioManager,
	prefs: Uw2Prefs,
	save_store: Uw2SaveStore,
	uw2_base_world: Dictionary,
	gaiden_assets: Uw2GaidenAssets = null
) -> void:
	_art = art
	_messages = messages
	_audio = audio
	_prefs = prefs
	_save_store = save_store
	_uw2_base_world = uw2_base_world
	_gaiden_assets = gaiden_assets if gaiden_assets != null else Uw2GaidenAssets.new()

func _ready() -> void:
	theme = Uw2Theme.get_shared_theme()
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	offset_top = Uw2Shell.TOPBAR_H
	for i in range(68):
		_stars.append({
			"x": float((i * 173) % 1000) / 1000.0,
			"y": float((i * 317) % 520) / 1000.0,
			"r": 0.7 + float((i * 29) % 10) * 0.14,
			"phase": float(i) * 0.87,
			"speed": 0.9 + float((i * 17) % 7) * 0.25,
		})
	for i in range(28):
		_embers.append({
			"x": float((i * 241) % 1000) / 1000.0,
			"y": 0.15 + float((i * 193) % 800) / 1000.0,
			"r": 1.0 + float((i * 13) % 8) * 0.24,
			"vx": -0.008 - float((i * 7) % 5) * 0.003,
			"vy": -0.006 - float((i * 11) % 6) * 0.0025,
			"phase": float(i) * 1.13,
		})
	if _art != null:
		var map_url := _art.background_url("worldmap")
		if not map_url.is_empty():
			_map_tex = _art.get_texture(map_url)
	_build_backdrop_layers()
	_build_ui()
	resized.connect(_sync_backdrop_uniforms)
	resized.connect(_sync_responsive_layout)
	_sync_backdrop_uniforms()
	_sync_responsive_layout()
	if _audio != null:
		_audio.play_song(SONG_TITLE, false, true)
	Uw2Updater.maybe_run_startup_check(self, _prefs)

func _exit_tree() -> void:
	if _unsub_update.is_valid():
		_unsub_update.call()
		_unsub_update = Callable()

func _process(delta: float) -> void:
	if _has_open_modal():
		return
	_elapsed += delta
	if is_instance_valid(_sea_canvas):
		_sea_canvas.queue_redraw()
	if is_instance_valid(_compass_canvas):
		_compass_canvas.queue_redraw()

func _build_backdrop_layers() -> void:
	var sh := ResourceLoader.load("res://src/renderer/shaders/title_backdrop.gdshader") as Shader if not Uw2Theme.is_headless() else null

	_bg_rect = ColorRect.new()
	_bg_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_bg_rect.color = Uw2Theme.NAVY_DEEP
	_bg_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if sh != null:
		var mat0 := ShaderMaterial.new()
		mat0.shader = sh
		mat0.set_shader_parameter("u_pass", 0)
		if _map_tex != null:
			mat0.set_shader_parameter("u_map_tex", _map_tex)
			mat0.set_shader_parameter("u_has_map", true)
			mat0.set_shader_parameter("u_map_size", _map_tex.get_size())
		_bg_rect.material = mat0
	add_child(_bg_rect)

	_sea_canvas = Control.new()
	_sea_canvas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_sea_canvas.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_sea_canvas.draw.connect(_draw_sea_scene)
	add_child(_sea_canvas)

	_vignette_rect = ColorRect.new()
	_vignette_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_vignette_rect.color = Color(0, 0, 0, 0)
	_vignette_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if sh != null:
		var mat1 := ShaderMaterial.new()
		mat1.shader = sh
		mat1.set_shader_parameter("u_pass", 1)
		_vignette_rect.material = mat1
	add_child(_vignette_rect)

	_compass_canvas = Control.new()
	_compass_canvas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_compass_canvas.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_compass_canvas.draw.connect(_draw_compass_overlay)
	add_child(_compass_canvas)

func _sync_backdrop_uniforms() -> void:
	var sz := size
	if sz.x < 10.0 or sz.y < 10.0:
		return
	for cr in [_bg_rect, _vignette_rect]:
		if is_instance_valid(cr) and cr.material is ShaderMaterial:
			(cr.material as ShaderMaterial).set_shader_parameter("u_size", sz)
	if is_instance_valid(_update_slot):
		var right_m := clampf(sz.x * 0.04, 16.0, 48.0)
		_update_slot.offset_right = -right_m

func _draw_sea_scene() -> void:
	var c := _sea_canvas
	var sz := c.size
	if sz.x < 10.0 or sz.y < 10.0:
		return
	var cw := sz.x
	var ch := sz.y
	var horizon_y := ch * 0.56
	var sun_x := cw * 0.72

	# Subtle nautical grid lines: rgba(232,192,107,0.06), step 160x120)
	var grid_col := Color(0.910, 0.753, 0.420, 0.06)
	var gx := 0.0
	while gx < cw:
		c.draw_line(Vector2(gx, 0.0), Vector2(gx, horizon_y), grid_col, 1.0)
		gx += 160.0
	var gy := 80.0
	while gy < horizon_y:
		c.draw_line(Vector2(0.0, gy), Vector2(cw, gy), grid_col, 1.0)
		gy += 120.0

	# Twinkling stars above horizon: y * horizonY * 0.92)
	for s in _stars:
		var a := 0.20 + 0.55 * (0.5 + 0.5 * sin(_elapsed * float(s["speed"]) + float(s["phase"])))
		c.draw_circle(Vector2(float(s["x"]) * cw, float(s["y"]) * horizon_y * 0.92), float(s["r"]), Color(1.0, 0.933, 0.769, a))

	# Distant slowly sailing caravel silhouette + foreground hero galleon (exact scales & motion)
	var far_x := fposmod(cw * 0.44 - _elapsed * 9.0 + 80.0, cw + 160.0) - 80.0
	var far_y := horizon_y + 8.0 + sin(_elapsed * 1.1) * 2.5
	_draw_galleon(c, Vector2(far_x, far_y), 0.52, sin(_elapsed * 1.2) * 0.025, _elapsed + 2.1, 0.65)

	var hero_x := cw * 0.72 + sin(_elapsed * 0.25) * 18.0
	var hero_y := horizon_y + 22.0 + sin(_elapsed * 1.45) * 5.0
	_draw_galleon(c, Vector2(hero_x, hero_y), 1.48, sin(_elapsed * 1.45 - 0.6) * 0.032, _elapsed, 0.96)

	# 5 progressive perspective wave swells (exact:644-650 non-linear offsets +2/+26/+58/+98/+148!)
	var wave_layers := [
		[horizon_y + 2.0, 4.0, 0.012, 0.90, Color(18.0 / 255.0, 44.0 / 255.0, 76.0 / 255.0, 0.72)],
		[horizon_y + 26.0, 6.0, 0.010, 1.35, Color(13.0 / 255.0, 34.0 / 255.0, 62.0 / 255.0, 0.82)],
		[horizon_y + 58.0, 9.0, 0.008, 1.75, Color(10.0 / 255.0, 27.0 / 255.0, 51.0 / 255.0, 0.88)],
		[horizon_y + 98.0, 12.0, 0.007, 2.10, Color(7.0 / 255.0, 19.0 / 255.0, 38.0 / 255.0, 0.92)],
		[horizon_y + 148.0, 15.0, 0.006, 2.45, Color(4.0 / 255.0, 12.0 / 255.0, 25.0 / 255.0, 0.96)],
	]
	for li in range(wave_layers.size()):
		var wl: Array = wave_layers[li]
		var base_y := float(wl[0])
		var amp := float(wl[1])
		var freq := float(wl[2])
		var spd := float(wl[3])
		var col: Color = wl[4]
		var poly := PackedVector2Array()
		var wx := 0.0
		while wx <= cw + 24.0:
			var wy := base_y + sin(wx * freq + _elapsed * spd + float(li) * 1.3) * amp
			poly.append(Vector2(wx, wy))
			wx += 24.0
		poly.append(Vector2(cw + 24.0, ch))
		poly.append(Vector2(0.0, ch))
		c.draw_colored_polygon(poly, col)

	# 22 golden water shimmer bars beneath main ship (exact:665-672)
	for i in range(22):
		var ry := horizon_y + 8.0 + float(i) * ((ch - horizon_y) / 24.0)
		var rw := 26.0 + sin(_elapsed * 2.8 + float(i) * 0.9) * 18.0 + float(i) * 2.2
		var rx := sun_x + sin(_elapsed * 1.6 + float(i) * 1.7) * (10.0 + float(i) * 1.6) - rw * 0.5
		c.draw_rect(Rect2(rx, ry, rw, 2.0), Color(1.0, 0.831, 0.510, maxf(0.03, 0.22 - float(i) * 0.008)))

	# Floating golden embers
	for em in _embers:
		var ex := fposmod(float(em["x"]) + _elapsed * float(em["vx"]), 1.0) * cw
		var ey := fposmod(float(em["y"]) + _elapsed * float(em["vy"]), 1.0) * ch
		var ea := 0.18 + 0.35 * (0.5 + 0.5 * sin(_elapsed * 2.2 + float(em["phase"])))
		c.draw_circle(Vector2(ex, ey), float(em["r"]), Color(1.0, 0.847, 0.502, ea))

func _draw_compass_overlay() -> void:
	var c := _compass_canvas
	var sz := c.size
	if sz.x < 10.0 or sz.y < 10.0:
		return
	var rose_c := Vector2(sz.x * 0.26, sz.y * 0.50)
	var outer_r := 280.0
	var inner_r := 205.0
	var rot_out := _elapsed * 0.0449
	var rot_in := -_elapsed * 0.0661
	var outer_tex := Uw2VectorIcon.make_texture("title_compass_outer", 560, Uw2Theme.GOLD_BRIGHT)
	if outer_tex != null:
		c.draw_set_transform(rose_c, rot_out, Vector2.ONE)
		c.draw_texture_rect(outer_tex, Rect2(-outer_r, -outer_r, outer_r * 2.0, outer_r * 2.0), false, Color(1, 1, 1, 0.55))
		c.draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)
	var inner_tex := Uw2VectorIcon.make_texture("title_compass_inner", 410, Uw2Theme.GOLD_BRIGHT)
	if inner_tex != null:
		c.draw_set_transform(rose_c, rot_in, Vector2.ONE)
		c.draw_texture_rect(inner_tex, Rect2(-inner_r, -inner_r, inner_r * 2.0, inner_r * 2.0), false, Color(1, 1, 1, 0.45))
		c.draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)

func _draw_galleon(c: Control, pos: Vector2, sc: float, tilt: float, t: float, alpha: float = 0.88) -> void:
	c.draw_set_transform(pos, tilt, Vector2(sc, sc))
	# Stern wake ripples:489-496)
	var wake_col := Color(0.765, 0.894, 1.0, 0.28 * alpha)
	for w in range(3):
		var wy := 24.0 + float(w) * 4.0
		var wpts := PackedVector2Array()
		var p0 := Vector2(-78.0 - float(w) * 14.0, wy)
		var pc := Vector2(0.0, wy + sin(t * 2.4 + float(w)) * 3.0)
		var p2 := Vector2(74.0 + float(w) * 8.0, wy)
		for si in range(9):
			wpts.append(_qbez(p0, pc, p2, float(si) / 8.0))
		c.draw_polyline(wpts, wake_col, 2.0, true)

	var rig := Color(0.910, 0.753, 0.420, 0.22 * alpha)
	c.draw_line(Vector2(-34, -72), Vector2(2, -96), rig, 0.9)
	c.draw_line(Vector2(2, -96), Vector2(36, -66), rig, 0.9)
	c.draw_line(Vector2(36, -66), Vector2(76, -18), rig, 0.9)
	c.draw_line(Vector2(-48, -6), Vector2(-34, -72), rig, 0.9)
	c.draw_line(Vector2(-10, -2), Vector2(2, -96), rig, 0.9)

	var nest_col := Color(0.086, 0.129, 0.200, alpha)
	c.draw_rect(Rect2(-39, -68, 10, 2.5), nest_col)
	c.draw_rect(Rect2(-4, -88, 12, 2.8), nest_col)

	var mast_col := Color(0.067, 0.106, 0.169, alpha)
	for m in [[-34.0, 72.0], [2.0, 96.0], [36.0, 66.0]]:
		c.draw_rect(Rect2(float(m[0]) - 1.5, -float(m[1]), 3.0, float(m[1]) + 10.0), mast_col)
	c.draw_line(Vector2(42, 4), Vector2(78, -18), nest_col, 2.6)

	var billow := 11.0 + sin(t * 1.9) * 2.5
	_draw_sail(c, -34.0, -62.0, -26.0, 26.0, billow, Color(0.886, 0.800, 0.651, 0.90 * alpha), Color(0.588, 0.494, 0.376, 0.38 * alpha), false)
	_draw_sail(c, 2.0, -84.0, -44.0, 34.0, billow, Color(0.973, 0.894, 0.737, 0.95 * alpha), Color(0.675, 0.549, 0.408, 0.34 * alpha), true)
	_draw_sail(c, 2.0, -40.0, -10.0, 38.0, billow, Color(0.910, 0.816, 0.659, 0.90 * alpha), Color(0.612, 0.502, 0.376, 0.38 * alpha), false)
	_draw_sail(c, 36.0, -54.0, -22.0, 24.0, billow, Color(0.871, 0.776, 0.620, 0.88 * alpha), Color(0.573, 0.478, 0.369, 0.40 * alpha), false)

	var fl_pts := PackedVector2Array([Vector2(2, -96)])
	for si in range(1, 7):
		fl_pts.append(_qbez(Vector2(2, -96), Vector2(-10, -101.0 + sin(t * 5.0) * 2.5), Vector2(-22, -95.0 + cos(t * 4.5) * 2.0), float(si) / 6.0))
	fl_pts.append(Vector2(2, -90))
	c.draw_colored_polygon(fl_pts, Color(0.839, 0.604, 0.251, 0.88 * alpha))

	var hull := PackedVector2Array([
		Vector2(-54, 4), Vector2(-48, -6), Vector2(-22, 0),
		Vector2(36, 2), Vector2(58, -4), Vector2(50, 22), Vector2(-42, 24),
	])
	c.draw_colored_polygon(hull, Color(0.086, 0.125, 0.200, alpha))
	c.draw_polyline(hull + PackedVector2Array([hull[0]]), Color(0.910, 0.753, 0.420, 0.52 * alpha), 1.2)
	c.draw_line(Vector2(-47, 1), Vector2(48, 4), Color(0.839, 0.682, 0.376, 0.42 * alpha), 1.0)

	# Stern lantern warm glow & windows:593-604)
	c.draw_circle(Vector2(-37, 6), 16.0, Color(1.0, 0.776, 0.384, 0.16 * alpha))
	c.draw_circle(Vector2(-37, 6), 7.0, Color(1.0, 0.816, 0.463, 0.34 * alpha))
	var win_a := (0.68 + sin(t * 4.0) * 0.20) * alpha
	for lx in [-43.0, -37.0, -31.0]:
		c.draw_rect(Rect2(lx, 4.0, 3.0, 4.0), Color(1.0, 0.863, 0.549, win_a))
	c.draw_set_transform(Vector2.ZERO, 0.0, Vector2.ONE)

func _draw_sail(c: Control, mx: float, top: float, bot: float, w: float, billow: float, tint: Color, shadow: Color, crest: bool) -> void:
	var mid_y := (top + bot) * 0.5
	var p0 := Vector2(mx - w * 0.45, top)
	var p1 := Vector2(mx + billow, mid_y)
	var p2 := Vector2(mx - w * 0.45, bot)
	var q0 := Vector2(mx + w * 0.55, bot + 2.0)
	var q1 := Vector2(mx + w * 0.55 + billow * 0.85, mid_y)
	var q2 := Vector2(mx + w * 0.55, top + 2.0)
	var pts := PackedVector2Array()
	var segs := 8
	for s in range(segs + 1):
		pts.append(_qbez(p0, p1, p2, float(s) / float(segs)))
	for s in range(segs + 1):
		pts.append(_qbez(q0, q1, q2, float(s) / float(segs)))
	c.draw_colored_polygon(pts, tint)

	# Left shadow fold for 3D sun-lit volume:547-554)
	var sh_pts := PackedVector2Array()
	for s in range(segs + 1):
		sh_pts.append(_qbez(p0, p1, p2, float(s) / float(segs)))
	var sq0 := Vector2(mx - w * 0.12, bot + 1.0)
	var sq1 := Vector2(mx + billow * 0.5, mid_y)
	var sq2 := Vector2(mx - w * 0.12, top + 1.0)
	for s in range(segs + 1):
		sh_pts.append(_qbez(sq0, sq1, sq2, float(s) / float(segs)))
	c.draw_colored_polygon(sh_pts, shadow)

	c.draw_polyline(pts + PackedVector2Array([pts[0]]), Color(0.910, 0.753, 0.420, 0.38), 1.0)
	if crest:
		var cx := mx + billow * 0.52
		c.draw_rect(Rect2(cx - 1.5, mid_y - 7.0, 3.0, 14.0), Color(0.690, 0.220, 0.165, 0.72))
		c.draw_rect(Rect2(cx - 6.0, mid_y - 1.5, 12.0, 3.0), Color(0.690, 0.220, 0.165, 0.72))

static func _qbez(a: Vector2, c: Vector2, b: Vector2, u: float) -> Vector2:
	var inv := 1.0 - u
	return a * (inv * inv) + c * (2.0 * inv * u) + b * (u * u)

func _build_hero_banner(stage: VBoxContainer) -> void:
	var hero := VBoxContainer.new()
	hero.add_theme_constant_override("separation", 8)
	stage.add_child(hero)

	var sub := Label.new()
	_sub_lbl = sub; sub.text = "UNCHARTED WATERS II"
	sub.add_theme_font_override("font", Uw2Theme.build_spaced_font(false, false, 6))
	sub.add_theme_font_size_override("font_size", 12)
	sub.add_theme_color_override("font_color", Color(0.91, 0.80, 0.55, 0.78))
	hero.add_child(sub)

	var title_lbl := Label.new()
	_title_lbl = title_lbl; title_lbl.text = "大航海时代 II"
	title_lbl.add_theme_font_override("font", Uw2Theme.build_spaced_font(true, true, 8))
	title_lbl.add_theme_font_size_override("font_size", 56)
	title_lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT)
	if not Uw2Theme.is_headless():
		var shimmer_sh := ResourceLoader.load("res://src/renderer/shaders/title_gold_shimmer.gdshader") as Shader
		if shimmer_sh != null:
			var smat := ShaderMaterial.new(); smat.shader = shimmer_sh; smat.set_shader_parameter("u_size", Vector2(440.0, 68.0))
			title_lbl.material = smat
			title_lbl.resized.connect(func() -> void:
				if is_instance_valid(title_lbl) and title_lbl.size.x > 10.0:
					smat.set_shader_parameter("u_size", title_lbl.size)
			)
	hero.add_child(title_lbl)

	var rule_row := HBoxContainer.new()
	_rule_row = rule_row; rule_row.add_theme_constant_override("separation", 10)
	rule_row.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; rule_row.custom_minimum_size = Vector2(310, 12)
	hero.add_child(rule_row)
	var mk_rule_bar := func(c0: Color, c1: Color) -> TextureRect:
		var grad := Gradient.new(); grad.offsets = PackedFloat32Array([0.0, 1.0]); grad.colors = PackedColorArray([c0, c1])
		var gt := GradientTexture2D.new(); gt.gradient = grad; gt.width = 140; gt.height = 4
		gt.fill = GradientTexture2D.FILL_LINEAR; gt.fill_from = Vector2(0.0, 0.5); gt.fill_to = Vector2(1.0, 0.5)
		var tr := TextureRect.new(); tr.texture = gt; tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE; tr.stretch_mode = TextureRect.STRETCH_SCALE
		tr.custom_minimum_size = Vector2(140, 2); tr.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tr.size_flags_vertical = Control.SIZE_SHRINK_CENTER; tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
		return tr
	var gem := Control.new(); gem.custom_minimum_size = Vector2(20, 20); gem.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var gem_glow_grad := Gradient.new(); gem_glow_grad.offsets = PackedFloat32Array([0.0, 0.45, 1.0])
	gem_glow_grad.colors = PackedColorArray([Color(0.961, 0.871, 0.627, 0.72), Color(0.961, 0.871, 0.627, 0.24), Color(0.961, 0.871, 0.627, 0.0)])
	var gem_glow_tex := GradientTexture2D.new(); gem_glow_tex.gradient = gem_glow_grad; gem_glow_tex.width = 32; gem_glow_tex.height = 32
	gem_glow_tex.fill = GradientTexture2D.FILL_RADIAL; gem_glow_tex.fill_from = Vector2(0.5, 0.5); gem_glow_tex.fill_to = Vector2(1.0, 0.5)
	gem.draw.connect(func() -> void:
		var c := gem.size * 0.5
		gem.draw_texture_rect(gem_glow_tex, Rect2(c.x - 12.0, c.y - 12.0, 24.0, 24.0), false)
		var r := 5.6
		gem.draw_colored_polygon(PackedVector2Array([Vector2(c.x, c.y - r), Vector2(c.x + r, c.y), Vector2(c.x, c.y + r), Vector2(c.x - r, c.y)]), Uw2Theme.TEXT_GOLD_SOFT)
	)
	rule_row.add_child(mk_rule_bar.call(Uw2Theme.TEXT_GOLD_SOFT, Color(0.784, 0.635, 0.345, 0.35)))
	rule_row.add_child(gem)
	rule_row.add_child(mk_rule_bar.call(Color(0.784, 0.635, 0.345, 0.85), Color(0.784, 0.635, 0.345, 0.0)))

func _build_menu_panel(stage: VBoxContainer) -> void:
	var menu_panel := PanelContainer.new()
	_menu_panel = menu_panel; menu_panel.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	menu_panel.custom_minimum_size = Vector2(344, 0); menu_panel.theme_type_variation = &"TitleMenuPanel"
	stage.add_child(menu_panel)
	var menu_box := GridContainer.new(); _menu_grid = menu_box; menu_box.columns = 1
	menu_box.add_theme_constant_override("h_separation", 6); menu_box.add_theme_constant_override("v_separation", 8)
	menu_panel.add_child(menu_box)

	var items := [["继续航海进度", "title_anchor"], ["开始新航海", "title_compass"], ["预制剧本", "title_compass"], ["设置", "title_helm"]]
	_menu_buttons.clear(); _menu_rows.clear()
	for idx in range(items.size()):
		var it: Array = items[idx]
		var slot := Control.new(); slot.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		slot.custom_minimum_size = Vector2(320, 56); slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		menu_box.add_child(slot)

		var btn := Button.new(); btn.focus_mode = Control.FOCUS_NONE; btn.set_meta("uw2_no_hover_fx", true)
		btn.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT); btn.custom_minimum_size = Vector2(320, 56)
		btn.alignment = HORIZONTAL_ALIGNMENT_LEFT; btn.text = ""; btn.theme_type_variation = &"TitleNavBtn"
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		var captured := idx
		btn.pressed.connect(func(): _activate_menu(captured))
		btn.mouse_entered.connect(func(): _set_selected(captured))
		btn.focus_entered.connect(func():
			if _selected_menu != captured: _set_selected(captured)
		)
		slot.add_child(btn)

		var accent_bar := Panel.new(); accent_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
		accent_bar.position = Vector2(0, 8); accent_bar.size = Vector2(3, 40); accent_bar.pivot_offset = Vector2(1.5, 20.0)
		accent_bar.theme_type_variation = &"TitleAccentBar"; accent_bar.scale = Vector2(1.0, 0.0); btn.add_child(accent_bar)

		var row_pad := MarginContainer.new(); row_pad.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		row_pad.mouse_filter = Control.MOUSE_FILTER_IGNORE; row_pad.add_theme_constant_override("margin_left", 16); row_pad.add_theme_constant_override("margin_right", 16)
		btn.add_child(row_pad)

		var hbox := HBoxContainer.new(); hbox.mouse_filter = Control.MOUSE_FILTER_IGNORE; hbox.add_theme_constant_override("separation", 12)
		row_pad.add_child(hbox)

		var ico_box := PanelContainer.new(); ico_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ico_box.custom_minimum_size = Vector2(32, 32); ico_box.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var ico_cc := CenterContainer.new(); ico_cc.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var ico := Uw2VectorIcon.new(str(it[1]), Vector2(17, 17), Uw2Theme.GOLD_BRIGHT)
		ico_cc.add_child(ico); ico_box.add_child(ico_cc); hbox.add_child(ico_box)

		var main_lbl := Label.new(); main_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		main_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; main_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		main_lbl.text = str(it[0]); main_lbl.add_theme_font_override("font", Uw2Theme.build_spaced_font(true, true, 3))
		main_lbl.add_theme_font_size_override("font_size", 16); main_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT)
		hbox.add_child(main_lbl)

		var arr_wrap := Control.new(); arr_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
		arr_wrap.custom_minimum_size = Vector2(16, 20); arr_wrap.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var arr_lbl := Label.new(); arr_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE; arr_lbl.text = "▸"
		arr_lbl.position = Vector2(-6.0, 0.0); arr_lbl.modulate.a = 0.0
		arr_lbl.add_theme_font_size_override("font_size", 14); arr_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_SOFT)
		arr_wrap.add_child(arr_lbl); hbox.add_child(arr_wrap)

		_menu_buttons.append(btn)
		_menu_rows.append({ "slot": slot, "btn": btn, "main": main_lbl, "arr": arr_lbl, "arr_wrap": arr_wrap, "row_pad": row_pad, "hbox": hbox, "ico_box": ico_box, "ico": ico, "accent": accent_bar })

func _build_update_pill() -> void:
	_update_slot = Control.new()
	_update_slot.set_anchors_preset(Control.PRESET_TOP_RIGHT); _update_slot.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	_update_slot.offset_top = 14.0; _update_slot.offset_right = -36.0; _update_slot.custom_minimum_size = Vector2(124, 30)
	_update_slot.mouse_filter = Control.MOUSE_FILTER_IGNORE; add_child(_update_slot)

	_update_btn = Button.new(); _update_btn.focus_mode = Control.FOCUS_NONE; _update_btn.theme_type_variation = &"TitleUpdateBtn"
	_update_btn.custom_minimum_size = Vector2(0, 30); _update_btn.text = ""; _update_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	var u_pad := MarginContainer.new(); _update_pad = u_pad; u_pad.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	u_pad.mouse_filter = Control.MOUSE_FILTER_IGNORE; u_pad.add_theme_constant_override("margin_left", 12); u_pad.add_theme_constant_override("margin_right", 12)
	u_pad.add_theme_constant_override("margin_top", 0); u_pad.add_theme_constant_override("margin_bottom", 0)
	var u_row := HBoxContainer.new(); u_row.mouse_filter = Control.MOUSE_FILTER_IGNORE; u_row.alignment = BoxContainer.ALIGNMENT_CENTER
	u_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL; u_row.size_flags_vertical = Control.SIZE_EXPAND_FILL; u_row.add_theme_constant_override("separation", 7)
	_update_dot = Panel.new(); _update_dot.custom_minimum_size = Vector2(8, 8); _update_dot.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_update_dot.theme_type_variation = &"TitleUpdateDot"; _update_dot.mouse_filter = Control.MOUSE_FILTER_IGNORE; _update_dot.visible = false
	_update_lbl = Label.new(); _update_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE; _update_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_update_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER; _update_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	_update_lbl.add_theme_font_size_override("font_size", 12); _update_lbl.add_theme_color_override("font_color", Color(0.933, 0.855, 0.682, 0.90))
	u_row.add_child(_update_dot); u_row.add_child(_update_lbl); u_pad.add_child(u_row); _update_btn.add_child(u_pad)
	_update_btn.mouse_entered.connect(func() -> void:
		if not _has_open_modal():
			Uw2Theme.animate_hover_lift(_update_btn, -1.0, 0.14); _update_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
	)
	_update_btn.mouse_exited.connect(func() -> void:
		Uw2Theme.animate_hover_lift(_update_btn, 0.0, 0.14)
		var avail := Uw2Updater.is_update_available_for_user(Uw2Updater.get_cached_result(), _prefs)
		_update_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM if avail else Color(0.933, 0.855, 0.682, 0.90))
	)
	_update_btn.pressed.connect(_open_update_modal); _update_slot.add_child(_update_btn)
	_sync_update_badge(Uw2Updater.get_cached_result())
	_unsub_update = Uw2Updater.subscribe(_sync_update_badge)

func _build_ui() -> void:
	_stage_margin = MarginContainer.new()
	var margin := _stage_margin
	margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	margin.add_theme_constant_override("margin_left", 96); margin.add_theme_constant_override("margin_right", 64)
	margin.add_theme_constant_override("margin_top", 40); margin.add_theme_constant_override("margin_bottom", 40)
	add_child(margin)

	var vcenter := CenterContainer.new()
	vcenter.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; vcenter.size_flags_vertical = Control.SIZE_EXPAND_FILL
	margin.add_child(vcenter)

	var stage := VBoxContainer.new(); _stage_vbox = stage
	stage.add_theme_constant_override("separation", 24); stage.custom_minimum_size = Vector2(344, 0)
	vcenter.add_child(stage)

	_build_hero_banner(stage)
	_build_menu_panel(stage)
	_build_update_pill()

	_modal_layer = Control.new()
	_modal_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_modal_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE; _modal_layer.visible = false
	_modal_layer.child_exiting_tree.connect(func(_ch: Node) -> void:
		if is_instance_valid(_modal_layer) and _modal_layer.get_child_count() <= 1:
			_modal_layer.visible = false
	)
	add_child(_modal_layer)
	_set_selected(0)

	var skip_intro_fx := Uw2Theme.is_headless()
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot="):
			skip_intro_fx = true; break
	if not skip_intro_fx:
		_stage_margin.modulate.a = 0.0
		create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT).tween_property(_stage_margin, "modulate:a", 1.0, 0.22)
		var curtain := ColorRect.new(); curtain.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		curtain.color = Color(0, 0, 0, 1.0); curtain.mouse_filter = Control.MOUSE_FILTER_IGNORE; curtain.z_index = 20
		add_child(curtain)
		var c_tw := create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		c_tw.tween_property(curtain, "color:a", 0.0, 0.72)
		c_tw.finished.connect(func() -> void:
			if is_instance_valid(curtain): curtain.queue_free()
		)

func _fade_to_black_then(on_done: Callable) -> void:
	if _transitioning:
		return
	_transitioning = true
	if Uw2Theme.is_headless() or not is_inside_tree():
		on_done.call()
		return
	var blk := ColorRect.new()
	blk.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	blk.color = Color(0, 0, 0, 0.0)
	blk.mouse_filter = Control.MOUSE_FILTER_STOP
	blk.z_index = 60
	add_child(blk)
	var tw := create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(blk, "color:a", 1.0, 0.22)
	tw.finished.connect(func() -> void:
		on_done.call()
	)

func _sync_responsive_layout() -> void:
	if not is_instance_valid(_stage_margin) or not is_instance_valid(_menu_grid):
		return
	var vp_sz := size if size.x > 0.0 else (get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0))
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var s_l := float(safe["left"])
	var s_r := float(safe["right"])
	var s_b := float(safe["bottom"])
	# Match :486-546: 2x2 menu when vertical space is tight (<= 540px)
	var compact := (vp_sz.y <= 540.0 and vp_sz.x >= 520.0) or (Uw2Theme.is_mobile_os() and vp_sz.y <= 580.0)
	if compact:
		_stage_margin.add_theme_constant_override("margin_left", int(roundf(maxf(20.0, s_l + 14.0))))
		_stage_margin.add_theme_constant_override("margin_right", int(roundf(maxf(16.0, s_r + 12.0))))
		_stage_margin.add_theme_constant_override("margin_top", 10)
		_stage_margin.add_theme_constant_override("margin_bottom", int(roundf(maxf(10.0, s_b + 8.0))))
		var panel_w := clampf(vp_sz.x * 0.64, 340.0, 460.0)
		_stage_vbox.add_theme_constant_override("separation", 12)
		_stage_vbox.custom_minimum_size = Vector2(panel_w, 0)
		_sub_lbl.add_theme_font_size_override("font_size", 11)
		_title_lbl.add_theme_font_size_override("font_size", 42)
		_rule_row.custom_minimum_size = Vector2(250, 10)
		_menu_panel.custom_minimum_size = Vector2(panel_w, 0)
		_menu_grid.columns = 2
		_menu_grid.add_theme_constant_override("h_separation", 8)
		_menu_grid.add_theme_constant_override("v_separation", 8)
		for r in _menu_rows:
			var slot: Control = r["slot"]
			var btn: Button = r["btn"]
			var row_pad: MarginContainer = r["row_pad"]
			var hbox: HBoxContainer = r["hbox"]
			var ico_box: PanelContainer = r["ico_box"]
			var main_lbl: Label = r["main"]
			var arr_wrap: Control = r["arr_wrap"]
			var accent: Panel = r["accent"]
			slot.custom_minimum_size = Vector2(0, 48)
			btn.custom_minimum_size = Vector2(0, 48)
			accent.position = Vector2(0, 7)
			accent.size = Vector2(3, 34)
			row_pad.add_theme_constant_override("margin_left", 12)
			row_pad.add_theme_constant_override("margin_right", 12)
			hbox.add_theme_constant_override("separation", 9)
			ico_box.custom_minimum_size = Vector2(28, 28)
			main_lbl.add_theme_font_override("font", Uw2Theme.build_spaced_font(true, true, 1))
			main_lbl.add_theme_font_size_override("font_size", 15)
			arr_wrap.visible = false
	else:
		_stage_margin.add_theme_constant_override("margin_left", int(roundf(96.0 + s_l)))
		_stage_margin.add_theme_constant_override("margin_right", int(roundf(64.0 + s_r)))
		_stage_margin.add_theme_constant_override("margin_top", 40)
		_stage_margin.add_theme_constant_override("margin_bottom", int(roundf(40.0 + s_b)))
		_stage_vbox.add_theme_constant_override("separation", 24)
		_stage_vbox.custom_minimum_size = Vector2(344, 0)
		_sub_lbl.add_theme_font_size_override("font_size", 12)
		_title_lbl.add_theme_font_size_override("font_size", 56)
		_rule_row.custom_minimum_size = Vector2(310, 12)
		_menu_panel.custom_minimum_size = Vector2(344, 0)
		_menu_grid.columns = 1
		_menu_grid.add_theme_constant_override("h_separation", 6)
		_menu_grid.add_theme_constant_override("v_separation", 8)
		for r in _menu_rows:
			var slot: Control = r["slot"]
			var btn: Button = r["btn"]
			var row_pad: MarginContainer = r["row_pad"]
			var hbox: HBoxContainer = r["hbox"]
			var ico_box: PanelContainer = r["ico_box"]
			var main_lbl: Label = r["main"]
			var arr_wrap: Control = r["arr_wrap"]
			var accent: Panel = r["accent"]
			slot.custom_minimum_size = Vector2(320, 56)
			btn.custom_minimum_size = Vector2(320, 56)
			accent.position = Vector2(0, 8)
			accent.size = Vector2(3, 40)
			row_pad.add_theme_constant_override("margin_left", 16)
			row_pad.add_theme_constant_override("margin_right", 16)
			hbox.add_theme_constant_override("separation", 12)
			ico_box.custom_minimum_size = Vector2(32, 32)
			main_lbl.add_theme_font_override("font", Uw2Theme.build_spaced_font(true, true, 3))
			main_lbl.add_theme_font_size_override("font_size", 16)
			arr_wrap.visible = true
	if is_instance_valid(_update_slot):
		_update_slot.offset_top = 10.0 if compact else 14.0
		_update_slot.offset_right = -(maxf(14.0, s_r + 12.0) if compact else (36.0 + s_r))
		_sync_update_badge_size()

func _sync_update_badge_size() -> void:
	if not is_instance_valid(_update_btn) or not is_instance_valid(_update_slot):
		return
	var pad_w := _update_pad.get_combined_minimum_size().x if is_instance_valid(_update_pad) else (_update_lbl.get_minimum_size().x + 28.0)
	var btn_w := maxf(104.0, ceilf(pad_w) + 4.0)
	_update_btn.custom_minimum_size = Vector2(btn_w, 30.0)
	_update_btn.size = Vector2(btn_w, 30.0)
	_update_slot.custom_minimum_size = Vector2(btn_w, 30.0)
	_update_slot.offset_left = _update_slot.offset_right - btn_w

func _sync_update_badge(res: Dictionary) -> void:
	if not is_instance_valid(_update_btn) or not is_instance_valid(_update_lbl):
		return
	var info := Uw2Updater.get_build_info()
	var base_label := Uw2Updater.get_build_badge_label(info)
	if Uw2Updater.is_update_available_for_user(res, _prefs):
		var lat: Dictionary = res["latest"]
		var cnt := (res.get("newCommits", []) as Array).size()
		var suffix := (" · %d 项新提交" % cnt) if cnt > 0 else ""
		_update_btn.theme_type_variation = &"TitleUpdateBtnAvailable"
		_update_dot.visible = true
		_update_lbl.text = "发现新版 Nightly (%s%s)" % [str(lat.get("shortSha", "")), suffix]
		_update_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
	else:
		_update_btn.theme_type_variation = &"TitleUpdateBtn"
		_update_dot.visible = false
		_update_lbl.text = base_label
		_update_lbl.add_theme_color_override("font_color", Color(0.933, 0.855, 0.682, 0.90))
	_sync_update_badge_size()
	call_deferred("_sync_update_badge_size")

func _has_open_modal() -> bool:
	return not Uw2WorkbenchShell._modal_stack.is_empty()

func _set_title_dimmed(dimmed: bool) -> void:
	var dim_a := 0.25 if dimmed else 1.0
	if is_instance_valid(_update_btn):
		_update_btn.disabled = dimmed
		_update_btn.mouse_filter = Control.MOUSE_FILTER_IGNORE if dimmed else Control.MOUSE_FILTER_STOP
	if Uw2Theme.is_headless() or not is_inside_tree():
		if is_instance_valid(_stage_margin):
			_stage_margin.modulate.a = dim_a
		if is_instance_valid(_update_slot):
			_update_slot.modulate.a = dim_a
		return
	var tw := create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	if is_instance_valid(_stage_margin):
		tw.tween_property(_stage_margin, "modulate:a", dim_a, 0.13)
	if is_instance_valid(_update_slot):
		tw.tween_property(_update_slot, "modulate:a", dim_a, 0.13)

func _show_modal_layer() -> void:
	if _modal_layer != null:
		_modal_layer.visible = true
	_set_title_dimmed(true)

func _on_modal_closed() -> void:
	if not _has_open_modal():
		_set_title_dimmed(false)
	if is_instance_valid(_modal_layer) and _modal_layer.get_child_count() == 0:
		_modal_layer.visible = false

func _open_update_modal() -> void:
	if _has_open_modal():
		return
	_close_modal()
	_show_modal_layer()
	Uw2UpdateModal.open(_modal_layer, _prefs, _on_modal_closed)

func _style_menu_row(row: Dictionary, selected: bool) -> void:
	var btn: Button = row["btn"]
	var main_lbl: Label = row["main"]
	var arr_lbl: Label = row["arr"]
	var ico_box: PanelContainer = row["ico_box"]
	var ico: Uw2VectorIcon = row["ico"]
	var accent: Panel = row["accent"]
	btn.theme_type_variation = &"TitleNavBtnActive" if selected else &"TitleNavBtn"
	main_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM if selected else Uw2Theme.TEXT_LIGHT)
	ico_box.theme_type_variation = &"TitleIconBoxActive" if selected else &"TitleIconBox"
	ico.icon_color = Uw2Theme.INK_DARK if selected else Uw2Theme.GOLD_BRIGHT
	ico.queue_redraw()
	if btn.has_meta("_row_tw"):
		var old_tw: Tween = btn.get_meta("_row_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
	if btn.is_inside_tree():
		var tw := btn.create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		tw.tween_property(btn, "position:x", 4.0 if selected else 0.0, 0.16)
		tw.tween_property(accent, "scale:y", 1.0 if selected else 0.0, 0.16)
		tw.tween_property(arr_lbl, "modulate:a", 1.0 if selected else 0.0, 0.16)
		tw.tween_property(arr_lbl, "position:x", 0.0 if selected else -6.0, 0.16)
		btn.set_meta("_row_tw", tw)
	else:
		btn.position.x = 4.0 if selected else 0.0
		accent.scale.y = 1.0 if selected else 0.0
		arr_lbl.modulate.a = 1.0 if selected else 0.0
		arr_lbl.position.x = 0.0 if selected else -6.0

func _set_selected(idx: int) -> void:
	_selected_menu = idx
	for i in range(_menu_rows.size()):
		_style_menu_row(_menu_rows[i], i == idx)

func _unhandled_input(event: InputEvent) -> void:
	if _has_open_modal():
		if event.is_action_pressed("ui_cancel"):
			_close_modal()
			get_viewport().set_input_as_handled()
		return
	if event.is_action_pressed("ui_up"):
		_set_selected((_selected_menu + _menu_buttons.size() - 1) % _menu_buttons.size())
		get_viewport().set_input_as_handled()
	elif event.is_action_pressed("ui_down"):
		_set_selected((_selected_menu + 1) % _menu_buttons.size())
		get_viewport().set_input_as_handled()
	elif event.is_action_pressed("ui_accept") and not event.is_echo():
		_activate_menu(_selected_menu)
		get_viewport().set_input_as_handled()

func _activate_menu(idx: int) -> void:
	if _has_open_modal():
		return
	match idx:
		0: _open_load_modal()
		1: _open_new_game_modal()
		2: _open_presets_modal()
		3: _open_settings_modal()

func open_settings_from_shell() -> void:
	_open_settings_modal()

func open_load_from_shell() -> void:
	_open_load_modal()

func open_tutorial_from_shell() -> void:
	_close_modal()
	_show_modal_layer()
	Uw2TutorialModal.run_tutorial(_modal_layer, _on_modal_closed)

func _open_load_modal() -> void:
	_close_modal()
	_show_modal_layer()
	Uw2SaveModal.open_save_modal(
		_modal_layer,
		_save_store,
		null,
		func(slot: Dictionary):
			var snap: Variant = slot.get("snapshot", null)
			if snap is Dictionary:
				var ex_logs: Variant = slot.get("extraTradeLogs", [])
				_close_modal()
				_fade_to_black_then(func() -> void:
					start_world_requested.emit(snap, "", (ex_logs as Array) if ex_logs is Array else [])
				),
		func(_msg: String): pass,
		_on_modal_closed
	)

func _close_modal() -> void:
	if _modal_layer == null:
		return
	for ch in _modal_layer.get_children():
		if ch is Uw2WorkbenchShell:
			(ch as Uw2WorkbenchShell).close()
		else:
			ch.queue_free()
	_set_title_dimmed(false)
	if _modal_layer.get_child_count() == 0:
		_modal_layer.visible = false

func _fmt_money(money: int) -> String:
	var safe := maxi(0, money)
	@warning_ignore("integer_division")
	return "金块 %d · 金币 %s" % [int(safe / 10000), Uw2WorkbenchShell.fmt_num(safe % 10000)]

func _open_new_game_modal() -> void:
	_close_modal()
	_show_modal_layer()
	Uw2NewGameModal.open(
		_modal_layer,
		self,
		_art,
		_messages,
		_audio,
		_uw2_base_world,
		_gaiden_assets,
		func(snap: Dictionary, label: String) -> void:
			_fade_to_black_then(func() -> void:
				start_world_requested.emit(snap, label, [])
			),
		func(snap: Dictionary, label: String, hero_id: int) -> void:
			_fade_to_black_then(func() -> void:
				start_gaiden_new_game_requested.emit(snap, label, hero_id)
			),
		_on_modal_closed
	)

func _open_presets_modal() -> void:
	_close_modal()
	_show_modal_layer()
	var sh := Uw2WorkbenchShell.new("预制剧本", "wide", "", true)
	_modal_layer.add_child(sh)
	sh.closed_modal.connect(_on_modal_closed, CONNECT_ONE_SHOT)

	var idx_data: Variant = Uw2Assets.load_json("res://assets/presets/index.json")
	var presets: Array = idx_data.get("presets", []) if idx_data is Dictionary else []
	var count_pill := sh.add_header_pill("0 个章节")

	sh.toast_lbl.text = "载入节点不会覆盖现有存档槽位"
	sh.toast_lbl.add_theme_font_override("font", Uw2Theme.build_font(false))
	sh.toast_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var cancel_btn := Button.new()
	cancel_btn.text = "取消"
	Uw2WorkbenchShell.style_btn(cancel_btn, false)
	cancel_btn.pressed.connect(func() -> void: sh.close())
	var load_btn := Button.new()
	load_btn.text = "载入此节点"
	Uw2WorkbenchShell.style_btn(load_btn, true)
	sh.footer_right.add_child(cancel_btn)
	sh.footer_right.add_child(load_btn)
	sh.footer_bar.visible = true

	var state_box := { "tab": PRESET_HERO_TABS[0]["key"], "selected_id": "", "scroll_ref": null, "scroll_v": 0, "prev_tab": "" }

	var sync_presets := [Callable()]
	sh.bind_cleanup(sync_presets)
	sync_presets[0] = func() -> void:
		if is_instance_valid(state_box["scroll_ref"]):
			state_box["scroll_v"] = (state_box["scroll_ref"] as ScrollContainer).scroll_vertical
		state_box["scroll_ref"] = null
		if str(state_box["prev_tab"]) != str(state_box["tab"]):
			state_box["scroll_v"] = 0
			state_box["prev_tab"] = str(state_box["tab"])
		var cur_tab: Dictionary = PRESET_HERO_TABS[0]
		var tab_specs := []
		for t in PRESET_HERO_TABS:
			var tkey := str(t["key"])
			if tkey == state_box["tab"]:
				cur_tab = t
			tab_specs.append({
				"label": str(t["label"]),
				"active": tkey == state_box["tab"],
				"on_click": func() -> void: state_box["tab"] = tkey; sync_presets[0].call(),
			})
		sh.set_tabs(tab_specs)

		var filtered := []
		for p in presets:
			if p is Dictionary and p.get("campaign", "") == cur_tab["campaign"] and int(p.get("heroId", -1)) == int(cur_tab["heroId"]):
				filtered.append(p)
		Uw2WorkbenchShell.set_header_pill(count_pill, "%d 个章节" % filtered.size())
		if not filtered.is_empty():
			var found := false
			for p in filtered:
				if p.get("id", "") == state_box["selected_id"]:
					found = true
					break
			if not found:
				state_box["selected_id"] = str(filtered[0].get("id", ""))

		sh.clear_body()
		var split := Uw2WorkbenchShell.make_split(0.46)
		var lp := Uw2WorkbenchShell.make_pane("章节节点", 0.46)
		var ls := Uw2WorkbenchShell.make_list_scroll()
		var list: VBoxContainer = ls["list"]

		var selected_item: Dictionary = {}
		for p in filtered:
			var is_sel: bool = str(p.get("id", "")) == state_box["selected_id"]
			if is_sel:
				selected_item = p
			var pid := str(p.get("id", ""))
			var rb := Uw2WorkbenchShell.make_row_card(is_sel, func() -> void:
				state_box["selected_id"] = pid
				sync_presets[0].call()
			)
			rb.gui_input.connect(func(ev: InputEvent) -> void:
				if ev is InputEventMouseButton:
					var mb := ev as InputEventMouseButton
					if mb.button_index == MOUSE_BUTTON_LEFT and mb.double_click:
						state_box["selected_id"] = pid
						load_btn.emit_signal("pressed")
			)
			var ch_title := str(p.get("chapterTitle", "")).strip_edges()
			var row_title := ("%s · %s" % [str(p.get("chapterLabel", "")), ch_title]) if not ch_title.is_empty() else str(p.get("chapterLabel", ""))
			var date_s := str(p.get("dateStr", "")).strip_edges()
			if date_s.is_empty():
				date_s = "%d年" % int(p.get("year", 1521))
			Uw2WorkbenchShell.fill_row_card_lr(
				rb,
				row_title,
				"%s · %s" % [date_s, str(p.get("portName", ""))],
				Uw2Theme.INK_DARK,
				Uw2Theme.INK_MUTED,
				false
			)
			list.add_child(rb)
		if filtered.is_empty():
			var emp_l := Label.new()
			emp_l.text = "暂无该主角的预制章节"
			emp_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			list.add_child(emp_l)
		lp["root"].add_child(ls["scroll"])
		state_box["scroll_ref"] = ls["scroll"]
		Uw2WorkbenchShell.restore_scroll_pos(ls["scroll"], int(state_box["scroll_v"]))
		load_btn.disabled = selected_item.is_empty()

		var rp := Uw2WorkbenchShell.make_pane("节点详情", 0.54)
		var rsc := Uw2WorkbenchShell.make_list_scroll()
		var detail_ab := Uw2WorkbenchShell.make_action_box(8)
		var detail_box: VBoxContainer = detail_ab["box"]
		if not selected_item.is_empty():
			var top_row := HBoxContainer.new()
			top_row.add_theme_constant_override("separation", 12)
			top_row.alignment = BoxContainer.ALIGNMENT_CENTER
			detail_box.add_child(top_row)
			var p_tex := _art.gaiden_portrait_url(int(cur_tab["portraitId"])) if cur_tab["campaign"] == "gaiden" else _art.portrait_url(int(cur_tab["heroId"]))
			var pf := Uw2Theme.make_framed_image(_art.get_texture(p_tex), Vector2(56, 68), 6, 2)
			top_row.add_child(pf["frame"])

			var h_col := VBoxContainer.new()
			h_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			h_col.add_theme_constant_override("separation", 4)
			var h_lbl := Label.new()
			var sel_ct := str(selected_item.get("chapterTitle", "")).strip_edges()
			h_lbl.text = ("%s · %s" % [str(selected_item.get("chapterLabel", "")), sel_ct]) if not sel_ct.is_empty() else ("%s · %s" % [str(selected_item.get("heroName", "")), str(selected_item.get("chapterLabel", ""))])
			h_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
			h_lbl.add_theme_font_size_override("font_size", 17)
			h_col.add_child(h_lbl)
			var desc := Label.new()
			desc.text = str(selected_item.get("desc", ""))
			desc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			desc.add_theme_font_size_override("font_size", 12)
			desc.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			h_col.add_child(desc)
			top_row.add_child(h_col)

			var ship_cnt := int(selected_item.get("shipCount", 0))
			var ship_s := str(selected_item.get("shipName", "")).strip_edges()
			if ship_s.is_empty():
				ship_s = "旗舰"
			var port_s := str(selected_item.get("portName", "")).strip_edges()
			if port_s.is_empty():
				port_s = "海上"
			var crew_arr: Array = selected_item.get("crewNames", [])
			var wep_s := str(selected_item.get("weaponName", ""))
			var arm_s := str(selected_item.get("armorName", ""))
			var wep_arm := "无（序章开局）" if (wep_s.is_empty() and arm_s.is_empty()) else ("%s / %s" % [wep_s if not wep_s.is_empty() else "无", arm_s if not arm_s.is_empty() else "无"])
			var rows := [
				["篇章", "外传 · 1525" if str(selected_item.get("campaign", "")) == "gaiden" else "本篇 · 1521"],
				["日期", str(selected_item.get("dateStr", ""))],
				["所在港口", port_s],
				["旗舰配置", ("%s（%d 艘）" % [ship_s, ship_cnt]) if ship_cnt > 0 else "尚未领船（序章开局）"],
				["随行同伴", "、".join(crew_arr) if not crew_arr.is_empty() else "无（序章开局）"],
				["武器 / 防具", wep_arm],
				["资金", _fmt_money(int(selected_item.get("money", 0)))],
				["航海 / 战斗等级", "Lv.%d / Lv.%d" % [int(selected_item.get("navLevel", 1)), int(selected_item.get("battleLevel", 1))]],
			]
			for ri in range(rows.size()):
				detail_box.add_child(Uw2WorkbenchShell.make_kv_row(str(rows[ri][0]), str(rows[ri][1])))
		else:
			var emp_d := Label.new()
			emp_d.text = "请选择章节节点"
			emp_d.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			detail_box.add_child(emp_d)
		(rsc["list"] as VBoxContainer).add_child(detail_ab["panel"])
		rp["root"].add_child(rsc["scroll"])
		split.add_child(lp["root"]); split.add_child(rp["root"])
		sh.body_vbox.add_child(split)

	var do_load_preset := func() -> void:
		for p in presets:
			if p is Dictionary and str(p.get("id", "")) == state_box["selected_id"]:
				var snap: Variant = Uw2Assets.load_json("res://assets/presets/" + str(p.get("file", "")))
				if snap is Dictionary:
					var named: Dictionary = Uw2SaveFormat.named_world_from_save(snap["state"]) if snap.has("state") else snap
					var ex_logs: Array = Uw2SaveFormat.extract_extra_logs(snap["state"]) if (snap.has("state") and snap["state"] is Dictionary) else []
					sh.close()
					var p_lbl := "%s · %s" % [str(p.get("heroName", "")), str(p.get("chapterTitle", ""))]
					_fade_to_black_then(func() -> void:
						start_world_requested.emit(named, p_lbl, ex_logs)
					)
				return
	load_btn.pressed.connect(do_load_preset)
	sh.add_child(_PresetKeyNav.new(sh, state_box, presets, sync_presets[0], do_load_preset, load_btn))
	sync_presets[0].call()

class _PresetKeyNav extends Node:
	var sh: Uw2WorkbenchShell
	var state_box: Dictionary
	var presets: Array
	var sync_fn: Callable
	var load_fn: Callable
	var load_btn: Button

	func _init(p_sh: Uw2WorkbenchShell, p_state: Dictionary, p_presets: Array, p_sync: Callable, p_load: Callable, p_btn: Button) -> void:
		sh = p_sh; state_box = p_state; presets = p_presets; sync_fn = p_sync; load_fn = p_load; load_btn = p_btn

	func _input(event: InputEvent) -> void:
		if not is_instance_valid(sh) or not sh.visible or not sh._is_top_modal():
			return
		if event is InputEventKey and event.pressed and not event.echo:
			var kc := (event as InputEventKey).keycode
			if kc == KEY_UP or kc == KEY_DOWN:
				var cur_tab: Dictionary = PRESET_HERO_TABS[0]
				for t in PRESET_HERO_TABS:
					if str(t["key"]) == str(state_box["tab"]):
						cur_tab = t; break
				var flt := []
				for p in presets:
					if p is Dictionary and p.get("campaign", "") == cur_tab["campaign"] and int(p.get("heroId", -1)) == int(cur_tab["heroId"]):
						flt.append(p)
				if flt.is_empty():
					return
				var cur_i := 0
				for i in range(flt.size()):
					if str(flt[i].get("id", "")) == str(state_box["selected_id"]):
						cur_i = i; break
				var next_i := (cur_i + flt.size() - 1) % flt.size() if kc == KEY_UP else (cur_i + 1) % flt.size()
				state_box["selected_id"] = str(flt[next_i].get("id", ""))
				sync_fn.call()
				get_viewport().set_input_as_handled()
			elif (kc == KEY_ENTER or kc == KEY_KP_ENTER) and is_instance_valid(load_btn) and not load_btn.disabled:
				load_fn.call()
				get_viewport().set_input_as_handled()

func _open_settings_modal() -> void:
	_close_modal()
	_show_modal_layer()
	Uw2SettingsModal.open_settings_modal(
		_modal_layer,
		_prefs,
		_audio,
		func():
			if _audio != null:
				_audio.apply_prefs(_prefs),
		_on_modal_closed
	)
