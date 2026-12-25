class_name Uw2OpeningPlayer
extends Control
## 1:1 UW2 Opening Player (12 scenes, SVG title mask, 8-pt stars, cinema panos & videos).

signal finished

const W := 1280.0
const H := 720.0
const CINEMA_Y := 160.0
const CINEMA_H := 400.0
const BASE_URL := "res://assets/art/opening/"

var art: Uw2ArtRegistry
var audio: Uw2AudioManager

var _imgs: Dictionary = {}
var _stage: Control
var _draw_canvas: Control
var _glint_canvas: Control
var _fade_canvas: Control
var _fade_rects: Array[Dictionary] = []
var _pending_glints: Array[Dictionary] = []
var _frame_cmds: Dictionary = {}
var _frame_ready_elapsed: float = -1.0
var _frame_ready_size: Vector2 = Vector2.ZERO
var _video_player: VideoStreamPlayer
var _mask_root: Control
var _mask_main: TextureRect
var _mask_ii: TextureRect
var _mask_tm: TextureRect
var _cap_panel: PanelContainer
var _cap_title: Label
var _cap_rule: TextureRect
var _cap_body: Label
var _star_glow_tex: Texture2D
var _skip_btn: Button

var _scenes: Array[Dictionary] = []
var _offsets: Array[float] = []
var _total_dur: float = 0.0
var _elapsed: float = 0.0
var _cur_idx: int = -1
var _done: bool = false
var _active_video_key: String = ""
var _video_failed: bool = false
var _video_ended: bool = false
var _s11_faded_out: bool = false
var _last_cap_white: int = -1
var _preload_queue: Array[String] = []
var _preload_wait_frames: int = 4
var _scene1_masks_ready: bool = false

func setup(p_art: Uw2ArtRegistry, p_audio: Uw2AudioManager) -> void:
	art = p_art
	audio = p_audio

static func _smoothstep(e0: float, e1: float, x: float) -> float:
	var t := clampf((x - e0) / maxf(1e-5, e1 - e0), 0.0, 1.0)
	return t * t * (3.0 - 2.0 * t)

static func _ease_out_cubic(t: float) -> float:
	return 1.0 - pow(1.0 - clampf(t, 0.0, 1.0), 3.0)

static func build_scenes() -> Array[Dictionary]:
	return [
		{"id": "s0", "duration": 11.94},
		{"id": "s1", "duration": 12.9},
		{
			"id": "s2", "duration": 21.82, "pano": "s02_fleet_pano.webp", "align": "bottom",
			"body": "由此开始充满光荣与梦想、跨越欧洲海域的冒险时代。",
		},
		{
			"id": "s3", "duration": 9.5, "video": "s03_otto.ogv", "videoStart": 0.35, "videoDur": 7.0,
			"endImg": "s03_end.webp", "capStart": 5.0, "capEnd": 8.75, "capPos": "upper", "align": "right",
			"title": "奥托·斯宾诺拉",
			"body": "25岁，英帝国皇家骑士，\n他将为国王亨利8世执行一项秘密行动，\n仅凭几支海盗船向所有西班牙舰队挑战，\n并将其击败。",
		},
		{
			"id": "s4", "duration": 10.05, "video": "s04_catalina.ogv", "videoStart": 0.35, "videoDur": 7.0,
			"endImg": "s04_end.webp", "capStart": 5.2, "capEnd": 9.25, "capPos": "upper", "align": "left",
			"title": "卡特琳娜·艾兰茨",
			"body": "迷人的红发女郎，\n18岁就被迫背离祖国西班牙，\n沦为女海盗，只为找出那个葡萄牙人，\n那个杀害她大哥和情郎的凶手。",
		},
		{
			"id": "s5", "duration": 10.53, "video": "s05_ernst.ogv", "videoStart": 0.35, "videoDur": 7.0,
			"endImg": "s05_end.webp", "capStart": 5.4, "capEnd": 9.75, "align": "right",
			"title": "恩斯特·洛佩斯",
			"body": "年仅23岁的荷兰著名地理学者，\n应好友梅尔卡特邀请，环游世界，\n以求完成一幅精确周详的世界地图。",
		},
		{
			"id": "s6", "duration": 11.79, "video": "s06_pietro.ogv", "videoStart": 0.3, "videoDur": 9.0,
			"endImg": "s06_end.webp", "capStart": 7.1, "capEnd": 11.0, "align": "left",
			"title": "皮耶德·康迪",
			"body": "康迪家族几年前破产，留给33岁的皮耶德的\n只有一大堆债务，为了还债，他只好奔波各地，\n倒卖珍玩古董了。",
		},
		{
			"id": "s7", "duration": 10.66, "video": "s07_ali.ogv", "videoStart": 0.3, "videoDur": 8.0,
			"endImg": "s07_end.webp", "capStart": 6.0, "capEnd": 9.85, "align": "right",
			"title": "阿兰·维斯特",
			"body": "19岁，出身贫寒，几年来，\n在土耳其一直致力经商，现在，终于有了自己的货船，\n可以开始国际间贸易，实现自己作亿万富翁的梦想了。",
		},
		{
			"id": "s8", "duration": 9.2, "video": "s08_barmaids.ogv", "videoStart": 0.35, "videoDur": 6.0,
			"endImg": "s08_end.webp", "capStart": 4.4, "capEnd": 8.4, "align": "left",
			"body": "大航海时代的航海家们少不了这些\n性格迥异、多姿多彩的少女们的帮助。",
		},
		{
			"id": "s9", "duration": 7.55, "video": "s09_antagonists.ogv", "videoStart": 0.35, "videoDur": 4.0,
			"endImg": "s09_end.webp", "capStart": 3.3, "capEnd": 6.75, "align": "left",
			"body": "司令官艾泽格一直在追捕女海盗卡特琳娜。\n马库斯·马丁内斯企图颠覆葡萄牙王国。",
		},
		{
			"id": "s10", "duration": 13.5, "video": "s10_joao.ogv", "videoStart": 0.35, "videoDur": 8.0,
			"endImg": "s10_end.webp", "capStart": 6.2, "capEnd": 12.6, "align": "left",
			"title": "约翰·法雷尔",
			"body": "18岁，莱昂·法雷尔王子之子，\n为了葡萄牙的荣誉而远航，试图在环球之旅中\n能发现传说的普莱斯特·约翰王国。",
		},
		{
			"id": "s11", "duration": 22.97, "pano": "s11_finale_pano.webp", "align": "bottom",
			"body": "为了各自的理想，朝着未知的世界，\n冒险家们启航了。",
		},
	]

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	_scenes = build_scenes()
	_offsets.clear()
	var acc := 0.0
	for s in _scenes:
		_offsets.append(acc)
		acc += float(s["duration"])
	_total_dur = acc
	_queue_deferred_preloads()
	_star_glow_tex = _make_star_glow_tex()
	_build_ui()

func _make_star_glow_tex() -> Texture2D:
	var grad := Gradient.new()
	grad.offsets = PackedFloat32Array([0.0, 0.22, 0.60, 1.0])
	grad.colors = PackedColorArray([
		Color(1.0, 1.0, 1.0, 0.95),
		Color(38.0 / 255.0, 142.0 / 255.0, 1.0, 0.88),
		Color(18.0 / 255.0, 90.0 / 255.0, 235.0 / 255.0, 0.32),
		Color(18.0 / 255.0, 90.0 / 255.0, 235.0 / 255.0, 0.0),
	])
	var gt := GradientTexture2D.new()
	gt.gradient = grad
	gt.width = 64
	gt.height = 64
	gt.fill = GradientTexture2D.FILL_RADIAL
	gt.fill_from = Vector2(0.5, 0.5)
	gt.fill_to = Vector2(1.0, 0.5)
	return gt

func _exit_tree() -> void:
	_imgs.clear()
	if art != null:
		art.evict_prefix(BASE_URL)

func _img(key: String) -> Texture2D:
	if _imgs.has(key):
		return _imgs[key]
	var tex: Texture2D = null
	var full_path := BASE_URL + key
	if key.ends_with(".svg") and FileAccess.file_exists(full_path):
		var svg_src := FileAccess.get_file_as_string(full_path)
		if not svg_src.is_empty():
			tex = DPITexture.create_from_string(svg_src, 4.0)
	if tex == null:
		tex = Uw2Assets.load_texture(full_path) if art == null else art.get_texture(full_path)
	_imgs[key] = tex
	return tex

func _queue_deferred_preloads() -> void:
	_preload_queue.clear()
	for k in [
		"s00_koei.svg", "s00_presents.svg", "s00_prod.svg", "s00_fromits.svg", "s00_rekoeition.svg",
		"s01_water.webp", "s01_sunset.webp",
		"s01_title_main.svg", "s01_title_ii.svg", "s01_title_tm.svg",
	]:
		_preload_queue.append(k)
	for s in _scenes:
		if s.has("pano"): _preload_queue.append(str(s["pano"]))
		if s.has("endImg"): _preload_queue.append(str(s["endImg"]))

func _ensure_scene1_masks() -> void:
	if _scene1_masks_ready or _mask_root == null:
		return
	_scene1_masks_ready = true
	_mask_main = _make_clipped_fill_mask(_img("s01_title_main.svg"))
	_mask_ii = _make_clipped_fill_mask(_img("s01_title_ii.svg"))
	_mask_tm = _make_clipped_fill_mask(_img("s01_title_tm.svg"))
	_mask_root.add_child(_mask_main)
	_mask_root.add_child(_mask_ii)
	_mask_root.add_child(_mask_tm)

func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg.color = Color.BLACK
	add_child(bg)

	var aspect := AspectRatioContainer.new()
	aspect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	aspect.ratio = W / H
	aspect.stretch_mode = AspectRatioContainer.STRETCH_FIT
	add_child(aspect)

	_stage = Control.new()
	_stage.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_stage.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_stage.clip_contents = true
	aspect.add_child(_stage)

	_video_player = VideoStreamPlayer.new()
	_video_player.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_video_player.expand = true
	_video_player.visible = false
	_video_player.finished.connect(func() -> void: _video_ended = true)
	_stage.add_child(_video_player)

	# Clipped title mask container (for Scene 1 SVG fill, built lazily so frame 1 renders instantly)
	_mask_root = Control.new()
	_mask_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_mask_root.visible = false
	_stage.add_child(_mask_root)

	_draw_canvas = Control.new()
	_draw_canvas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_draw_canvas.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_draw_canvas.draw.connect(_on_draw_canvas)
	_stage.add_child(_draw_canvas)

	_glint_canvas = Control.new()
	_glint_canvas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_glint_canvas.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var glint_mat := CanvasItemMaterial.new()
	glint_mat.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
	_glint_canvas.material = glint_mat
	_glint_canvas.draw.connect(_on_draw_glints)
	_stage.add_child(_glint_canvas)

	_fade_canvas = Control.new()
	_fade_canvas.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_fade_canvas.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_fade_canvas.draw.connect(_on_draw_fades)
	_stage.add_child(_fade_canvas)

	_cap_panel = PanelContainer.new()
	_cap_panel.modulate.a = 0.0
	_cap_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_cap_panel.theme_type_variation = &"OpeningCaptionDark"
	var cap_v := VBoxContainer.new()
	cap_v.add_theme_constant_override("separation", 8)
	_cap_panel.add_child(cap_v)
	_cap_title = Label.new()
	_cap_title.add_theme_font_override("font", Uw2Theme.build_display_font(true))
	_cap_title.add_theme_font_size_override("font_size", 32)
	_cap_title.add_theme_color_override("font_color", Uw2Theme.PARCHMENT_PANEL)
	_cap_title.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0))
	_cap_title.add_theme_constant_override("shadow_offset_x", 0)
	_cap_title.add_theme_constant_override("shadow_offset_y", 0)
	_cap_title.add_theme_constant_override("shadow_outline_size", 0)
	var rule_grad := Gradient.new()
	rule_grad.offsets = PackedFloat32Array([0.0, 1.0])
	rule_grad.colors = PackedColorArray([Color(0.941, 0.784, 0.439, 0.92), Color(0.941, 0.784, 0.439, 0.0)])
	var rule_gt := GradientTexture2D.new()
	rule_gt.gradient = rule_grad
	rule_gt.width = 160
	rule_gt.height = 4
	rule_gt.fill = GradientTexture2D.FILL_LINEAR
	rule_gt.fill_from = Vector2(0.0, 0.5)
	rule_gt.fill_to = Vector2(1.0, 0.5)
	_cap_rule = TextureRect.new()
	_cap_rule.texture = rule_gt
	_cap_rule.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_cap_rule.stretch_mode = TextureRect.STRETCH_SCALE
	_cap_rule.custom_minimum_size = Vector2(156, 2)
	_cap_rule.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	_cap_rule.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_cap_body = Label.new()
	_cap_body.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_cap_body.add_theme_font_override("font", Uw2Theme.build_spaced_font(false, true, 1))
	_cap_body.add_theme_font_size_override("font_size", 20)
	_cap_body.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
	_cap_body.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0))
	_cap_body.add_theme_constant_override("shadow_offset_x", 0)
	_cap_body.add_theme_constant_override("shadow_offset_y", 0)
	_cap_body.add_theme_constant_override("shadow_outline_size", 0)
	_cap_body.add_theme_constant_override("line_spacing", 6)
	cap_v.add_child(_cap_title)
	cap_v.add_child(_cap_rule)
	cap_v.add_child(_cap_body)
	_stage.add_child(_cap_panel)

	_skip_btn = Button.new()
	_skip_btn.text = "跳过开场" if Uw2Theme.is_mobile_os() else "跳过开场 [Esc]"
	_skip_btn.theme_type_variation = &"SkipButton"
	_skip_btn.anchor_left = 1.0
	_skip_btn.anchor_right = 1.0
	_skip_btn.offset_left = -168.0
	_skip_btn.offset_right = -22.0
	_skip_btn.offset_top = 18.0
	_skip_btn.offset_bottom = 54.0
	_skip_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_skip_btn.pressed.connect(_finish)
	add_child(_skip_btn)

func _make_clipped_fill_mask(mask_tex: Texture2D) -> TextureRect:
	var tr := TextureRect.new()
	tr.texture = mask_tex
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_SCALE
	tr.clip_children = Control.CLIP_CHILDREN_ONLY

	# Opaque white backing matches source-atop fill so Sunset never fades to semi-transparent when water hides.
	var white_back := ColorRect.new()
	white_back.name = "WhiteBack"
	white_back.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	white_back.color = Color.WHITE
	tr.add_child(white_back)

	var base_c := ColorRect.new()
	base_c.name = "Base"
	base_c.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	base_c.color = Uw2Theme.NAVY_DEEP
	tr.add_child(base_c)

	var water_a := TextureRect.new()
	water_a.name = "WaterA"
	water_a.texture = _img("s01_water.webp")
	water_a.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	water_a.stretch_mode = TextureRect.STRETCH_SCALE
	tr.add_child(water_a)

	var water_b := TextureRect.new()
	water_b.name = "WaterB"
	water_b.texture = _img("s01_water.webp")
	water_b.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	water_b.stretch_mode = TextureRect.STRETCH_SCALE
	tr.add_child(water_b)

	var cyc_tint := ColorRect.new()
	cyc_tint.name = "CycTint"
	cyc_tint.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	cyc_tint.color = Color(110.0 / 255.0, 210.0 / 255.0, 1.0, 0.2)
	tr.add_child(cyc_tint)

	var white_surge := ColorRect.new()
	white_surge.name = "WhiteSurge"
	white_surge.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	white_surge.color = Color(1.0, 1.0, 1.0, 0.0)
	tr.add_child(white_surge)

	var sunset := TextureRect.new()
	sunset.name = "Sunset"
	sunset.texture = _img("s01_sunset.webp")
	sunset.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	sunset.stretch_mode = TextureRect.STRETCH_SCALE
	sunset.modulate.a = 0.0
	tr.add_child(sunset)
	return tr

func play_opening(seek_sec: float = 0.0) -> void:
	_done = false
	_elapsed = clampf(seek_sec, 0.0, maxf(0.0, _total_dur - 0.1))
	_cur_idx = -1
	_s11_faded_out = false
	if audio != null:
		audio.play_song(0, false, true)
		audio.set_loop(true)
	set_process(true)
	await finished

func _finish() -> void:
	if _done:
		return
	_done = true
	set_process(false)
	if _video_player != null:
		_video_player.stop()
	if audio != null:
		audio.fade_out()
	finished.emit()

func _process(delta: float) -> void:
	if _done:
		return
	if _preload_wait_frames > 0:
		_preload_wait_frames -= 1
	elif not _preload_queue.is_empty():
		var next_k: String = str(_preload_queue.pop_front())
		if not _imgs.has(next_k):
			_img(next_k)
	_elapsed += minf(0.08, delta)
	if _elapsed >= _total_dur:
		_finish()
		return
	_prepare_frame()
	if _draw_canvas != null:
		_draw_canvas.queue_redraw()
	if _glint_canvas != null:
		_glint_canvas.queue_redraw()
	if _fade_canvas != null:
		_fade_canvas.queue_redraw()

func _unhandled_input(event: InputEvent) -> void:
	if _done:
		return
	if event is InputEventKey and event.pressed and not event.echo and event.keycode in [KEY_ESCAPE, KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
		_finish()
		get_viewport().set_input_as_handled()
	elif event is InputEventMouseButton and event.pressed and event.double_click and event.button_index == MOUSE_BUTTON_LEFT:
		_finish()
		get_viewport().set_input_as_handled()

func _current_scene() -> Dictionary:
	var idx := _scenes.size() - 1
	for i in range(_scenes.size()):
		if _elapsed < _offsets[i] + float(_scenes[i]["duration"]):
			idx = i
			break
	return {"idx": idx, "sc": _scenes[idx], "lt": _elapsed - _offsets[idx]}

func _start_scene(idx: int) -> void:
	_cur_idx = idx
	_active_video_key = ""
	_video_failed = false
	_video_ended = false
	_last_cap_white = -1
	if not _pending_glints.is_empty():
		_pending_glints.clear()
		if _glint_canvas != null:
			_glint_canvas.queue_redraw()
	if not _fade_rects.is_empty():
		_fade_rects.clear()
		if _fade_canvas != null:
			_fade_canvas.queue_redraw()
	_video_player.stop()
	_video_player.visible = false
	var sc := _scenes[idx]
	if str(sc["id"]) == "s11" and audio != null:
		audio.set_loop(false)
	var title_s := str(sc.get("title", ""))
	var body_s := str(sc.get("body", ""))
	_cap_title.text = title_s
	_cap_title.visible = not title_s.is_empty()
	_cap_rule.visible = not title_s.is_empty()
	_cap_body.text = body_s
	_cap_panel.modulate.a = 0.0

func _sync_title_mask(lt: float, sx: float, sy: float) -> void:
	_ensure_scene1_masks()
	var pan_u := _smoothstep(9.95, 10.35, lt)
	var main_x := lerpf(157.0, 64.0, _ease_out_cubic(pan_u)) * sx
	var main_y := 248.0 * sy
	_mask_root.visible = true
	_mask_main.position = Vector2(main_x, main_y)
	_mask_main.size = Vector2(966.0 * sx, 224.0 * sy)

	var ii_a := _smoothstep(10.35, 10.95, lt)
	_mask_ii.visible = ii_a > 0.01
	_mask_ii.modulate.a = ii_a
	_mask_ii.position = Vector2(1014.0 * sx, 260.0 * sy)
	_mask_ii.size = Vector2(152.0 * sx, 200.0 * sy)

	var gold_mix := _smoothstep(11.85, 12.75, lt)
	_mask_tm.visible = gold_mix > 0.01
	_mask_tm.modulate.a = gold_mix
	_mask_tm.position = Vector2(964.0 * sx, 255.0 * sy)
	_mask_tm.size = Vector2(46.0 * sx, 25.0 * sy)

	var scroll_y := fmod(lt * 88.0, H) * sy
	var water_gain := _smoothstep(0.0, 1.4, lt)
	var cyc := (0.14 + 0.14 * (0.5 + 0.5 * sin(lt * 2.5))) * water_gain
	var white_surge := _smoothstep(7.55, 8.9, lt)
	var show_water := lt < 12.3
	var s_dt := maxf(0.0, lt - 11.85)
	var s_scale := 1.0 + 0.025 * sin(s_dt * 0.8)
	var sw := W * s_scale * sx
	var sh := 420.0 * s_scale * sy
	var sx_pos := ((W - W * s_scale) * 0.5 + s_dt * -6.0) * sx
	var sy_pos := (360.0 - 420.0 * s_scale * 0.5) * sy

	for m in [_mask_main, _mask_ii, _mask_tm]:
		var base_c: ColorRect = m.get_node("Base")
		var wa: TextureRect = m.get_node("WaterA")
		var wb: TextureRect = m.get_node("WaterB")
		var ct: ColorRect = m.get_node("CycTint")
		var ws: ColorRect = m.get_node("WhiteSurge")
		var sn: TextureRect = m.get_node("Sunset")
		base_c.visible = show_water
		wa.visible = show_water
		wb.visible = show_water
		ct.visible = show_water
		ws.visible = show_water and white_surge > 0.005
		if show_water:
			wa.position = Vector2(-m.position.x, -m.position.y - scroll_y)
			wa.size = Vector2(W * sx, H * sy)
			wa.modulate.a = water_gain
			wb.position = Vector2(-m.position.x, -m.position.y + H * sy - scroll_y)
			wb.size = Vector2(W * sx, H * sy)
			wb.modulate.a = water_gain
			ct.color = Color(110.0 / 255.0, 210.0 / 255.0, 1.0, cyc)
			ws.color = Color(1.0, 1.0, 1.0, white_surge)
		sn.visible = gold_mix > 0.005
		if gold_mix > 0.005:
			sn.position = Vector2(sx_pos - m.position.x, sy_pos - m.position.y)
			sn.size = Vector2(sw, sh)
			sn.modulate.a = gold_mix

func _prepare_frame() -> void:
	_frame_ready_elapsed = _elapsed
	_frame_ready_size = _stage.size
	var info := _current_scene()
	var s_idx := int(info["idx"])
	var sc: Dictionary = info["sc"]
	var lt := float(info["lt"])
	if s_idx != _cur_idx:
		_start_scene(s_idx)

	var st_sz := _stage.size
	if st_sz.x <= 1.0 or st_sz.y <= 1.0:
		return
	var sx := st_sz.x / W
	var sy := st_sz.y / H
	var sid := str(sc["id"])
	_mask_root.visible = (sid == "s1" or (sid == "s2" and lt < 3.0))
	_pending_glints.clear()
	_fade_rects.clear()

	var cap_alpha := 0.0
	var is_white_cap := false
	_frame_cmds = {"sid": sid, "lt": lt, "sx": sx, "sy": sy, "sc": sc, "glint_vis": 0.0}

	if sid == "s1":
		_sync_title_mask(lt, sx, sy)
	elif sid == "s2":
		if lt < 3.0:
			_sync_title_mask(12.9, sx, sy)
			var wf := _smoothstep(2.0, 3.0, lt)
			if wf > 0.005:
				_fade_rects.append({"rect": Rect2(0, 0, st_sz.x, CINEMA_Y * sy), "col": Color(0, 0, 0, wf)})
				_fade_rects.append({"rect": Rect2(0, (CINEMA_Y + CINEMA_H) * sy, st_sz.x, (H - CINEMA_Y - CINEMA_H) * sy), "col": Color(0, 0, 0, wf)})
				_fade_rects.append({"rect": Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), "col": Color(1, 1, 1, wf)})
		elif lt < 7.6:
			is_white_cap = true
			cap_alpha = _smoothstep(3.1, 3.7, lt) * (1.0 - _smoothstep(6.8, 7.4, lt))
		else:
			var wi := 1.0 - _smoothstep(7.6, 8.9, lt)
			var bo := _smoothstep(19.6, 21.82, lt) if lt >= 19.6 else 0.0
			# Emit zero water glints during fade-in or fade-out so bars never linger or appear early.
			var glint_vis := _smoothstep(8.9, 9.6, lt) * (1.0 - _smoothstep(19.0, 19.6, lt))
			_frame_cmds["glint_vis"] = glint_vis
			if glint_vis > 0.01:
				var pano := _img(str(sc.get("pano", "")))
				if pano != null:
					_build_pano_glints(pano, clampf((lt - 9.0) / 10.6, 0.0, 1.0), 496.0, 500.0, lt, sx, sy, glint_vis)
			if wi > 0.005:
				_fade_rects.append({"rect": Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), "col": Color(1, 1, 1, wi)})
			if bo > 0.005:
				_fade_rects.append({"rect": Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), "col": Color(0, 0, 0, bo)})
			_fade_rects.append({"rect": Rect2(0, 0, st_sz.x, CINEMA_Y * sy), "col": Color.BLACK})
			_fade_rects.append({"rect": Rect2(0, (CINEMA_Y + CINEMA_H) * sy, st_sz.x, st_sz.y - (CINEMA_Y + CINEMA_H) * sy), "col": Color.BLACK})
	elif sid == "s11":
		if lt < 11.8:
			var bi := 1.0 - _smoothstep(0.15, 1.15, lt)
			var wo := _smoothstep(9.2, 11.8, lt)
			# Gate glints strictly off until fade-in finishes and off before white fade-out begins.
			var glint_vis := _smoothstep(1.15, 1.85, lt) * (1.0 - _smoothstep(8.7, 9.2, lt))
			_frame_cmds["glint_vis"] = glint_vis
			if glint_vis > 0.01:
				var pano := _img(str(sc.get("pano", "")))
				if pano != null:
					_build_pano_glints(pano, clampf((lt - 1.2) / 10.6, 0.0, 1.0), 320.0, 510.0, lt, sx, sy, glint_vis)
			if bi > 0.005:
				_fade_rects.append({"rect": Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), "col": Color(0, 0, 0, bi)})
			if wo > 0.005:
				_fade_rects.append({"rect": Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), "col": Color(1, 1, 1, wo)})
			_fade_rects.append({"rect": Rect2(0, 0, st_sz.x, CINEMA_Y * sy), "col": Color.BLACK})
			_fade_rects.append({"rect": Rect2(0, (CINEMA_Y + CINEMA_H) * sy, st_sz.x, st_sz.y - (CINEMA_Y + CINEMA_H) * sy), "col": Color.BLACK})
		else:
			is_white_cap = true
			cap_alpha = _smoothstep(13.2, 13.8, lt) * (1.0 - _smoothstep(19.2, 19.8, lt))
			if lt >= 20.5 and not _s11_faded_out:
				_s11_faded_out = true
				if audio != null:
					audio.fade_out()
			if lt >= 20.8:
				_fade_rects.append({"rect": Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), "col": Color(0, 0, 0, _smoothstep(20.8, 22.97, lt))})
	elif sid != "s0":
		var vkey := str(sc.get("video", ""))
		var vs := float(sc.get("videoStart", 0.35))
		var vd := float(sc.get("videoDur", 7.0))
		if not vkey.is_empty() and not _video_failed and not _video_ended and lt >= vs and lt < vs + vd - 0.12:
			if _active_video_key != vkey:
				_active_video_key = vkey
				var ogv_path := BASE_URL + vkey
				if FileAccess.file_exists(ogv_path):
					var stream := VideoStreamTheora.new()
					stream.file = ogv_path
					_video_player.stream = stream
					_video_player.visible = true
					_video_player.play()
					var seek_off := clampf(lt - vs, 0.0, maxf(0.0, vd - 0.05))
					if seek_off > 0.12:
						_video_player.stream_position = seek_off
				else:
					_video_failed = true
		var show_end := _video_ended or (_video_failed and lt >= vs) or (lt >= vs + vd)
		if show_end:
			_video_player.visible = false
		var dur := float(sc["duration"])
		if lt > dur - 0.75:
			_fade_rects.append({"rect": Rect2(Vector2.ZERO, st_sz), "col": Color(0, 0, 0, _smoothstep(dur - 0.75, dur, lt))})
		if sc.has("capStart") and sc.has("capEnd"):
			var cs := float(sc["capStart"])
			var ce := float(sc["capEnd"])
			cap_alpha = _smoothstep(cs, cs + 0.55, lt) * (1.0 - _smoothstep(ce - 0.55, ce, lt))

	_sync_caption(sc, cap_alpha, is_white_cap, sx, sy)

func _on_draw_canvas() -> void:
	if _frame_ready_elapsed != _elapsed or _frame_ready_size != _stage.size or _frame_cmds.is_empty():
		_prepare_frame()
		if _glint_canvas != null:
			_glint_canvas.queue_redraw()
		if _fade_canvas != null:
			_fade_canvas.queue_redraw()

	var sid := str(_frame_cmds.get("sid", ""))
	var lt := float(_frame_cmds.get("lt", 0.0))
	var sx := float(_frame_cmds.get("sx", 1.0))
	var sy := float(_frame_cmds.get("sy", 1.0))
	var sc: Dictionary = _frame_cmds.get("sc", {})
	var st_sz := _stage.size
	if st_sz.x <= 1.0 or st_sz.y <= 1.0:
		return

	if sid == "s0":
		_draw_scene0(lt, sx, sy)
	elif sid == "s1":
		_draw_title_stars(lt, sx, sy)
	elif sid == "s2":
		if lt < 3.0:
			pass
		elif lt < 7.6:
			_draw_canvas.draw_rect(Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), Color.WHITE)
		else:
			var pano := _img(str(sc.get("pano", "")))
			if pano != null:
				_draw_pano(pano, clampf((lt - 9.0) / 10.6, 0.0, 1.0), 496.0, 500.0, lt, sx, sy)
	elif sid == "s11":
		if lt < 11.8:
			var pano := _img(str(sc.get("pano", "")))
			if pano != null:
				_draw_pano(pano, clampf((lt - 1.2) / 10.6, 0.0, 1.0), 320.0, 510.0, lt, sx, sy)
		else:
			_draw_canvas.draw_rect(Rect2(0, CINEMA_Y * sy, st_sz.x, CINEMA_H * sy), Color.WHITE)
	else:
		var vs := float(sc.get("videoStart", 0.35))
		var vd := float(sc.get("videoDur", 7.0))
		var show_end := _video_ended or (_video_failed and lt >= vs) or (lt >= vs + vd)
		if show_end:
			var end_im := _img(str(sc.get("endImg", "")))
			if end_im != null:
				_draw_canvas.draw_texture_rect(end_im, Rect2(Vector2.ZERO, st_sz), false)
		elif not _video_player.visible:
			_draw_canvas.draw_rect(Rect2(Vector2.ZERO, st_sz), Color.BLACK)

func _draw_scene0(lt: float, sx: float, sy: float) -> void:
	if lt < 4.4:
		var a := _smoothstep(0.0, 1.0, lt) * (1.0 - _smoothstep(3.3, 4.4, lt))
		if a > 0.01:
			var k := _img("s00_koei.svg")
			var p := _img("s00_presents.svg")
			if k != null: _draw_canvas.draw_texture_rect(k, Rect2(432.0 * sx, 170.0 * sy, 416.0 * sx, 224.0 * sy), false, Color(1, 1, 1, a))
			if p != null: _draw_canvas.draw_texture_rect(p, Rect2(432.0 * sx, 452.0 * sy, 416.0 * sx, 48.0 * sy), false, Color(1, 1, 1, a))
	elif lt < 7.2:
		var a := _smoothstep(4.4, 4.8, lt) * (1.0 - _smoothstep(6.75, 7.2, lt))
		if a > 0.01:
			var pr := _img("s00_prod.svg")
			if pr != null: _draw_canvas.draw_texture_rect(pr, Rect2(240.0 * sx, 336.0 * sy, 800.0 * sx, 48.0 * sy), false, Color(1, 1, 1, a))
	elif lt < 10.9:
		var a := _smoothstep(7.2, 8.2, lt) * (1.0 - _smoothstep(10.35, 10.9, lt))
		if a > 0.01:
			var fr := _img("s00_fromits.svg")
			var rk := _img("s00_rekoeition.svg")
			if fr != null: _draw_canvas.draw_texture_rect(fr, Rect2(496.0 * sx, 224.0 * sy, 288.0 * sx, 112.0 * sy), false, Color(1, 1, 1, a))
			if rk != null: _draw_canvas.draw_texture_rect(rk, Rect2(256.0 * sx, 356.0 * sy, 768.0 * sx, 80.0 * sy), false, Color(1, 1, 1, a))

func _draw_title_stars(lt: float, sx: float, sy: float) -> void:
	if lt < 11.05 or lt > 11.95:
		return
	var slide_u := clampf((lt - 11.05) / 0.24, 0.0, 1.0)
	var x1 := lerpf(1018.0, 1162.0, _ease_out_cubic(slide_u)) * sx
	var x2 := lerpf(1162.0, 1018.0, _ease_out_cubic(slide_u)) * sx
	var fade_s := _smoothstep(11.05, 11.15, lt) * (1.0 - _smoothstep(11.78, 11.95, lt))
	var pulse := 0.72 + 0.28 * absf(sin(lt * 26.0))
	var r := 46.0 * pulse * minf(sx, sy)
	_draw_sparkle_star(Vector2(x1, 263.0 * sy), r, fade_s)
	_draw_sparkle_star(Vector2(x2, 456.0 * sy), r, fade_s)

func _draw_sparkle_star(c: Vector2, r: float, a: float) -> void:
	if a <= 0.01 or r <= 0.5:
		return
	if _star_glow_tex != null:
		var gr := r * 0.78
		_draw_canvas.draw_texture_rect(_star_glow_tex, Rect2(c.x - gr, c.y - gr, gr * 2.0, gr * 2.0), false, Color(1, 1, 1, a * 0.72))
	var w_main := maxf(1.2, r * 0.068)
	var r_diag := r * 0.44
	var w_diag := maxf(0.9, r * 0.05)
	for rot in [0.0, PI * 0.5]:
		_draw_needle(c, r, w_main * 1.55, rot, Color(0.14, 0.56, 1.0, a * 0.78))
		_draw_needle(c, r * 0.9, w_main * 0.75, rot, Color(1.0, 1.0, 1.0, a))
	for rot in [PI * 0.25, -PI * 0.25]:
		_draw_needle(c, r_diag, w_diag * 1.45, rot, Color(0.14, 0.56, 1.0, a * 0.72))
		_draw_needle(c, r_diag * 0.8, w_diag * 0.7, rot, Color(1.0, 1.0, 1.0, a * 0.95))

func _draw_needle(c: Vector2, length: float, base_w: float, rot: float, col: Color) -> void:
	var pts := PackedVector2Array([
		c + Vector2(0, -length).rotated(rot),
		c + Vector2(base_w, 0).rotated(rot),
		c + Vector2(0, length).rotated(rot),
		c + Vector2(-base_w, 0).rotated(rot),
	])
	_draw_canvas.draw_colored_polygon(pts, col)

func _build_pano_glints(pano: Texture2D, pan_u: float, max_scroll: float, water_top_y: float, lt: float, sx: float, sy: float, glint_vis: float) -> void:
	if glint_vis <= 0.01:
		return
	var pw := float(pano.get_width())
	var ph := maxf(1.0, float(pano.get_height()))
	var draw_w := roundf(pw * CINEMA_H / ph)
	var scroll_max := max_scroll if max_scroll > 0.0 else maxf(0.0, draw_w - W)
	var x0 := -clampf(pan_u, 0.0, 1.0) * scroll_max
	for i in range(14):
		var phase := lt * (1.8 + float(i % 3) * 0.5) + float(i) * 1.73
		var pulse := maxf(0.0, sin(phase))
		if pulse < 0.55:
			continue
		var gx := fposmod(float(i * 197) + x0 * 0.85 + sin(lt + float(i)) * 14.0, W)
		var gy := lerpf(water_top_y + 8.0, CINEMA_Y + CINEMA_H - 8.0, float((i * 37) % 100) / 100.0)
		var a := (pulse - 0.55) * 0.65 * glint_vis
		_pending_glints.append({"rect": Rect2((gx - 8.0) * sx, gy * sy, 16.0 * sx, maxf(1.5, 1.5 * sy)), "col": Color(0.88, 0.96, 1.0, a)})

func _draw_pano(pano: Texture2D, pan_u: float, max_scroll: float, water_top_y: float, lt: float, sx: float, sy: float) -> void:
	var pw := float(pano.get_width())
	var ph := maxf(1.0, float(pano.get_height()))
	var draw_w := roundf(pw * CINEMA_H / ph)
	var scroll_max := max_scroll if max_scroll > 0.0 else maxf(0.0, draw_w - W)
	var x0 := -clampf(pan_u, 0.0, 1.0) * scroll_max

	var ship_h := clampf(water_top_y - CINEMA_Y, 0.0, CINEMA_H)
	if ship_h > 0.0:
		var src_ship_h := (ship_h / CINEMA_H) * ph
		var src_x := (-x0 / maxf(1.0, draw_w)) * pw
		var src_w := minf(pw - src_x, (W / maxf(1.0, draw_w)) * pw)
		_draw_canvas.draw_texture_rect_region(pano, Rect2(0.0, CINEMA_Y * sy, W * sx, ship_h * sy), Rect2(src_x, 0.0, src_w, src_ship_h))

	var strip_h := 4.0
	var dy := water_top_y
	while dy < CINEMA_Y + CINEMA_H:
		var h_out := minf(strip_h, CINEMA_Y + CINEMA_H - dy)
		var depth := (dy - water_top_y) / maxf(1.0, CINEMA_Y + CINEMA_H - water_top_y)
		var sy0 := ((dy - CINEMA_Y) / CINEMA_H) * ph
		var sh0 := maxf(1.0, (h_out / CINEMA_H) * ph)
		var wave_dx := sin(lt * 3.1 + dy * 0.22) * (0.55 + depth * 0.85)
		var eff_x := x0 + wave_dx
		var dst_x := maxf(0.0, eff_x)
		var src_x := maxf(0.0, (-eff_x / maxf(1.0, draw_w)) * pw)
		var draw_strip_w := W - dst_x
		var src_w := minf(pw - src_x, (draw_strip_w / maxf(1.0, draw_w)) * pw)
		if src_w > 0.5:
			var h_draw := h_out * sy + (0.5 if (dy + h_out < CINEMA_Y + CINEMA_H - 0.01) else 0.0)
			_draw_canvas.draw_texture_rect_region(pano, Rect2(dst_x * sx, dy * sy, draw_strip_w * sx, h_draw), Rect2(src_x, sy0, src_w, sh0))
		dy += strip_h

func _on_draw_glints() -> void:
	for gl in _pending_glints:
		_glint_canvas.draw_rect(gl["rect"] as Rect2, gl["col"] as Color)

func _on_draw_fades() -> void:
	for fr in _fade_rects:
		_fade_canvas.draw_rect(fr["rect"] as Rect2, fr["col"] as Color)

func _sync_caption(sc: Dictionary, cap_alpha: float, is_white: bool, sx: float, sy: float) -> void:
	_cap_panel.modulate.a = cap_alpha
	if cap_alpha <= 0.01:
		return
	var st_sz := _stage.size
	if st_sz.x <= 1.0 or st_sz.y <= 1.0:
		return
	var align := str(sc.get("align", "bottom"))
	var cap_pos := str(sc.get("capPos", "mid"))
	var white_flag := 1 if is_white else 0
	if _last_cap_white != white_flag:
		_last_cap_white = white_flag
		if is_white:
			_cap_panel.theme_type_variation = &"OpeningCaptionClear"
			_cap_title.add_theme_color_override("font_color", Uw2Theme.NAVY_PANEL)
			_cap_body.add_theme_font_override("font", Uw2Theme.build_spaced_font(true, true, 1))
			_cap_body.add_theme_color_override("font_color", Uw2Theme.NAVY_PANEL)
			_cap_body.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0))
			_cap_body.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		else:
			_cap_panel.theme_type_variation = &"OpeningCaptionDark"
			_cap_title.add_theme_font_override("font", Uw2Theme.build_spaced_font(true, true, 2))
			_cap_title.add_theme_color_override("font_color", Uw2Theme.PARCHMENT_PANEL)
			_cap_body.add_theme_font_override("font", Uw2Theme.build_spaced_font(false, true, 1))
			_cap_body.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
			_cap_body.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0))
			_cap_body.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
	var title_fs := maxi(14, int(roundf(st_sz.x * 0.025)))
	var body_fs := maxi(12, int(roundf(st_sz.x * (0.0215 if is_white else 0.0156))))
	_cap_title.add_theme_font_size_override("font_size", title_fs)
	_cap_body.add_theme_font_size_override("font_size", body_fs)
	var pad_h := 24.0 if is_white else 44.0
	var pad_v := 16.0 if is_white else 32.0
	var max_cap_w := st_sz.x * (0.82 if is_white else (0.48 if st_sz.x < 900.0 else 0.41))
	var body_fnt := _cap_body.get_theme_font("font")
	var raw_lines := _cap_body.text.split("\n")
	var max_line_w := 140.0
	for ln in raw_lines:
		max_line_w = maxf(max_line_w, body_fnt.get_string_size(ln, HORIZONTAL_ALIGNMENT_LEFT, -1, body_fs).x)
	if _cap_title.visible:
		max_line_w = maxf(max_line_w, _cap_title.get_theme_font("font").get_string_size(_cap_title.text, HORIZONTAL_ALIGNMENT_LEFT, -1, title_fs).x)
	var body_w := clampf(max_line_w + 16.0, 120.0, maxf(120.0, max_cap_w - pad_h))
	_cap_body.custom_minimum_size = Vector2(body_w, 0.0)
	_cap_body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_cap_rule.custom_minimum_size.x = clampf(st_sz.x * 0.122, 64.0, 280.0)
	_cap_rule.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	var title_h := (_cap_title.get_theme_font("font").get_height(title_fs) + 8.0) if _cap_title.visible else 0.0
	var rule_h := (2.0 + 8.0) if _cap_rule.visible else 0.0
	var est_lines := 0
	for ln in raw_lines:
		var lw := body_fnt.get_string_size(ln, HORIZONTAL_ALIGNMENT_LEFT, -1, body_fs).x
		est_lines += maxi(1, int(ceilf(lw / maxf(1.0, body_w))))
	var body_h := float(est_lines) * (body_fnt.get_height(body_fs) + 6.0)
	var pw := body_w + pad_h
	var ph := title_h + rule_h + body_h + pad_v
	_cap_panel.custom_minimum_size = Vector2(pw, 0.0)
	var min_sz := _cap_panel.get_combined_minimum_size()
	pw = minf(st_sz.x - 24.0 * sx, maxf(pw, min_sz.x))
	ph = minf(st_sz.y - 24.0 * sy, maxf(ph, min_sz.y))
	_cap_panel.size = Vector2(pw, ph)
	var margin_x := 20.0 * sx if st_sz.x < 900.0 else 46.0 * sx
	var margin_y := 16.0 * sy if st_sz.y < 520.0 else 24.0 * sy
	if align == "left":
		var cy := st_sz.y * (0.39 if cap_pos == "upper" else 0.50)
		_cap_panel.position = Vector2(clampf(margin_x, 8.0, maxf(8.0, st_sz.x - pw - 8.0)), clampf(cy - ph * 0.5, margin_y, maxf(margin_y, st_sz.y - ph - margin_y)))
	elif align == "right":
		var cy := st_sz.y * (0.39 if cap_pos == "upper" else 0.50)
		_cap_panel.position = Vector2(clampf(st_sz.x - pw - margin_x, 8.0, maxf(8.0, st_sz.x - pw - 8.0)), clampf(cy - ph * 0.5, margin_y, maxf(margin_y, st_sz.y - ph - margin_y)))
	else:
		_cap_panel.position = Vector2(clampf((st_sz.x - pw) * 0.5, 8.0, maxf(8.0, st_sz.x - pw - 8.0)), clampf((CINEMA_Y + CINEMA_H * 0.5) * sy - ph * 0.5, margin_y, maxf(margin_y, st_sz.y - ph - margin_y)))
