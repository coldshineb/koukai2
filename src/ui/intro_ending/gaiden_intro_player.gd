class_name Uw2GaidenIntroPlayer
extends Control
## 1:1 Gaiden Open Video (open.ogv) & Interactive Hero Intro Player.,,}.

signal finished

const DIR8_DX := [0.0, 1.0, 1.0, 1.0, 0.0, -1.0, -1.0, -1.0]
const DIR8_DY := [-1.0, -1.0, 0.0, 1.0, 1.0, 1.0, 0.0, -1.0]
const HEADING_TO_DIR8 := {
	"north": 0, "northEast": 1, "east": 2, "southEast": 3,
	"south": 4, "southWest": 5, "west": 6, "northWest": 7,
}
const OPPOSITE_HEADING := {
	"north": "south", "northEast": "southWest", "east": "west", "southEast": "northWest",
	"south": "north", "southWest": "northEast", "west": "east", "northWest": "southEast",
}
const OPEN_VIDEO_PATH := "res://assets/gaiden/video/open.ogv"
const HOLD_INITIAL_DELAY := 0.16
const HOLD_REPEAT_INTERVAL := 0.055

class _GaidenVideoOverlay extends Control:
	signal done
	var _player: VideoStreamPlayer
	var _settled: bool = false

	func _ready() -> void:
		set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		mouse_filter = Control.MOUSE_FILTER_STOP
		z_index = 220

		var bg := ColorRect.new()
		bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		bg.color = Uw2Theme.STAGE_BLACK
		add_child(bg)

		var aspect := AspectRatioContainer.new()
		aspect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		aspect.ratio = 4.0 / 3.0
		aspect.stretch_mode = AspectRatioContainer.STRETCH_FIT
		aspect.mouse_filter = Control.MOUSE_FILTER_IGNORE
		add_child(aspect)

		_player = VideoStreamPlayer.new()
		_player.expand = true
		_player.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_player.size_flags_vertical = Control.SIZE_EXPAND_FILL
		_player.mouse_filter = Control.MOUSE_FILTER_IGNORE
		if AudioServer.get_bus_index(Uw2AudioManager.BUS_BGM) >= 0:
			_player.bus = Uw2AudioManager.BUS_BGM
		_player.finished.connect(_finish)
		aspect.add_child(_player)

		var skip_btn := Button.new()
		skip_btn.text = "跳过动画 [Esc]"
		skip_btn.anchor_left = 1.0
		skip_btn.anchor_right = 1.0
		skip_btn.offset_left = -168.0
		skip_btn.offset_right = -22.0
		skip_btn.offset_top = 18.0
		skip_btn.offset_bottom = 54.0
		skip_btn.theme_type_variation = &"SkipButton"
		skip_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		skip_btn.pressed.connect(_finish)
		add_child(skip_btn)

		if FileAccess.file_exists(OPEN_VIDEO_PATH):
			var stream := VideoStreamTheora.new()
			stream.file = OPEN_VIDEO_PATH
			_player.stream = stream
			_player.play()
		else:
			call_deferred("_finish")

	func _input(event: InputEvent) -> void:
		if _settled:
			return
		if event is InputEventKey and event.pressed and not event.echo:
			var kev := event as InputEventKey
			if kev.keycode in [KEY_ESCAPE, KEY_SPACE, KEY_ENTER, KEY_KP_ENTER]:
				_finish()
				if get_viewport() != null:
					get_viewport().set_input_as_handled()

	func _finish() -> void:
		if _settled:
			return
		_settled = true
		if _player != null:
			_player.stop()
			_player.stream = null
		done.emit()

static func play_open_video(parent: Control, p_audio: Uw2AudioManager) -> void:
	if parent == null:
		return
	var was_playing := (p_audio != null and p_audio.is_bgm_playing() and not p_audio.bgm_muted)
	if p_audio != null:
		p_audio.stop_bgm()
	var ov := _GaidenVideoOverlay.new()
	parent.add_child(ov)
	await ov.done
	if is_instance_valid(ov):
		ov.queue_free()
	if p_audio != null and was_playing:
		p_audio.play_song(3, false, true)

static func play_algiers_voyage(
	parent: Control,
	p_state: Uw2GameState,
	p_art: Uw2ArtRegistry,
	p_msgs: Uw2Messages,
	p_audio: Uw2AudioManager,
	p_prefs: Uw2Prefs,
	p_rng: Uw2Rng
) -> void:
	## (story2 15/0: ship sailing into Algiers harbor).
	if parent == null or p_state == null:
		return
	var scratch := Uw2GameState.from_named_world(p_state.capture_named_state())
	var harbor := scratch.port(4)
	if harbor.is_empty():
		return
	harbor["region"] = int(harbor.get("region", 0)) | int(Uw2Flags.PortRegion["DISCOVERED"])
	var ps := Uw2PortScene.new(scratch, p_art, p_msgs, p_audio, p_rng)
	var ss := Uw2SeaScene.new(scratch, p_art, p_msgs, p_audio, p_rng, ps, p_prefs)
	var hx := int(harbor.get("x", 0)); var hy := int(harbor.get("y", 0))
	var best_dist := 0
	var start_ship: Dictionary = {}
	var end_ship: Dictionary = {}
	for d in range(8):
		var dx := int(DIR8_DX[d]); var dy := int(DIR8_DY[d])
		var near_n := 1
		while near_n <= 4:
			var ny := hy + dy * near_n
			if ny >= 0 and ny < Uw2SeaMap.SEA_WORLD_H and ss.get_global_sea_tile(hx + dx * near_n, ny) < Uw2SeaMap.SeaTile["LAND_MIN"]:
				break
			near_n += 1
		if near_n > 4:
			continue
		var far_n := near_n
		while far_n < 14:
			var fy := hy + dy * (far_n + 1)
			if fy < 0 or fy >= Uw2SeaMap.SEA_WORLD_H or ss.get_global_sea_tile(hx + dx * (far_n + 1), fy) >= Uw2SeaMap.SeaTile["LAND_MIN"]:
				break
			far_n += 1
		var dist := far_n - near_n
		if dist >= 3 and dist > best_dist:
			best_dist = dist
			var heading := (d + 4) & 7
			start_ship = {"x": float(hx + dx * far_n), "y": float(hy + dy * far_n), "dir": heading, "isHero": true}
			end_ship = {"x": float(hx + dx * near_n), "y": float(hy + dy * near_n), "dir": heading, "isHero": true}
	if start_ship.is_empty():
		return

	var wrap := Control.new()
	wrap.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	wrap.mouse_filter = Control.MOUSE_FILTER_STOP
	wrap.z_index = 210
	var bg := ColorRect.new(); bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT); bg.color = Uw2Theme.NAVY_DEEP
	wrap.add_child(bg)
	var sea_st := Uw2SeaStage.new()
	sea_st.setup(ss, p_prefs, scratch, p_art)
	sea_st.cutscene_active = true
	sea_st.cutscene_cam = Vector2(float(start_ship["x"]), float(start_ship["y"]))
	sea_st.cutscene_ships = [start_ship.duplicate()]
	sea_st.cutscene_moving = true
	wrap.add_child(sea_st)
	var veil := ColorRect.new(); veil.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	veil.color = Color(0.031, 0.063, 0.118, 1.0); veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
	wrap.add_child(veil)

	var done_flag := [false]
	var skip_b := Button.new()
	skip_b.text = "跳过过场 [Esc]"
	skip_b.anchor_left = 1.0; skip_b.anchor_right = 1.0
	skip_b.offset_left = -168.0; skip_b.offset_right = -22.0; skip_b.offset_top = 18.0; skip_b.offset_bottom = 54.0
	skip_b.theme_type_variation = &"SkipButton"
	skip_b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	skip_b.pressed.connect(func() -> void: done_flag[0] = true)
	wrap.add_child(skip_b)
	var key_guard := _VoyageSkipListener.new(done_flag)
	wrap.add_child(key_guard)
	parent.add_child(wrap)

	var elapsed := 0.0
	var dur := 2.5
	while elapsed < dur and not done_flag[0] and is_instance_valid(wrap) and wrap.is_inside_tree():
		var p := clampf(elapsed / dur, 0.0, 1.0)
		var sx := lerpf(float(start_ship["x"]), float(end_ship["x"]), p)
		var sy := lerpf(float(start_ship["y"]), float(end_ship["y"]), p)
		sea_st.cutscene_cam = Vector2(sx, sy)
		sea_st.cutscene_ships = [{"x": sx, "y": sy, "dir": int(end_ship["dir"]), "isHero": true}]
		sea_st.cutscene_moving = p < 1.0
		var fade_a := clampf(maxf(1.0 - elapsed / 0.18, 1.0 - (dur - elapsed) / 0.22), 0.0, 1.0)
		veil.color.a = fade_a
		await parent.get_tree().process_frame
		elapsed += parent.get_process_delta_time()
	if is_instance_valid(wrap):
		wrap.queue_free()

class _VoyageSkipListener extends Node:
	var _done_flag: Array

	func _init(p_done: Array) -> void:
		_done_flag = p_done

	func _input(event: InputEvent) -> void:
		if event is InputEventKey:
			var kev := event as InputEventKey
			if kev.pressed and not kev.echo and kev.keycode in [KEY_ESCAPE, KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				_done_flag[0] = true
				get_viewport().set_input_as_handled()

var game_state: Uw2GameState
var art: Uw2ArtRegistry
var audio: Uw2AudioManager
var messages: Uw2Messages
var prefs: Uw2Prefs
var rng: Uw2Rng
var gaiden_assets: Uw2GaidenAssets
var shell_ref: Uw2Shell = null

var _scratch_state: Uw2GameState
var _stage_host: Control
var _veil: ColorRect
var _title_panel: PanelContainer
var _title_lbl: Label
var _bot_align: MarginContainer
var _dialog_card: Uw2DialogCard
var _skip_btn: Button

var _port_stage: Uw2PortStage
var _sea_stage: Uw2SeaStage
var _skipped: bool = false
var _waiting_adv: bool = false
var _duel_running: bool = false
var _hold_time: float = 0.0
var _hold_cd: float = 0.0

signal _adv_done

func setup(
	p_state: Uw2GameState,
	p_art: Uw2ArtRegistry,
	p_audio: Uw2AudioManager,
	p_msgs: Uw2Messages,
	p_prefs: Uw2Prefs,
	p_rng: Uw2Rng,
	p_gaiden: Uw2GaidenAssets,
	p_shell: Uw2Shell = null
) -> void:
	game_state = p_state
	art = p_art
	audio = p_audio
	messages = p_msgs
	prefs = p_prefs
	rng = p_rng
	gaiden_assets = p_gaiden
	shell_ref = p_shell

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	z_index = 200
	_build_ui()
	resized.connect(_sync_dialog_layout)
	_sync_dialog_layout()
	call_deferred("_sync_dialog_layout")

func _build_ui() -> void:
	var bg := ColorRect.new()
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg.color = Uw2Theme.NAVY_DEEP
	add_child(bg)

	_stage_host = Control.new()
	_stage_host.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_stage_host.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_stage_host)

	_veil = ColorRect.new()
	_veil.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_veil.color = Color(0.02, 0.04, 0.09, 0.16)
	_veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_veil)

	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	center.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(center)

	_title_panel = PanelContainer.new()
	_title_panel.visible = false
	_title_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_title_panel.theme_type_variation = &"TitleCardPanel"
	_title_lbl = Label.new()
	_title_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_title_lbl.add_theme_font_override("font", Uw2Theme.build_spaced_font(true, false, 4))
	_title_lbl.add_theme_font_size_override("font_size", 32)
	_title_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT)
	_title_lbl.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.85))
	_title_lbl.add_theme_constant_override("shadow_offset_y", 2)
	_title_lbl.add_theme_constant_override("line_spacing", 8)
	_title_panel.add_child(_title_lbl)
	center.add_child(_title_panel)

	_bot_align = MarginContainer.new()
	_bot_align.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	_bot_align.add_theme_constant_override("margin_left", 280)
	_bot_align.add_theme_constant_override("margin_right", 280)
	_bot_align.add_theme_constant_override("margin_bottom", 28)
	_bot_align.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_bot_align.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_bot_align)

	_dialog_card = Uw2DialogCard.new()
	_dialog_card.visible = false
	_dialog_card.clicked.connect(_advance_if_waiting)
	_bot_align.add_child(_dialog_card)

	_skip_btn = Button.new()
	_skip_btn.text = "跳过序章 [Esc]"
	_skip_btn.anchor_left = 1.0
	_skip_btn.anchor_right = 1.0
	_skip_btn.offset_left = -168.0
	_skip_btn.offset_right = -22.0
	_skip_btn.offset_top = 18.0
	_skip_btn.offset_bottom = 54.0
	_skip_btn.theme_type_variation = &"SkipButton"
	_skip_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_skip_btn.pressed.connect(_trigger_skip)
	add_child(_skip_btn)

func _sync_dialog_layout() -> void:
	var vp_w := size.x if size.x > 100.0 else (get_viewport_rect().size.x if is_inside_tree() else 1280.0)
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var lay := Uw2DialogCard.compute_responsive_layout(vp_w, safe)
	if is_instance_valid(_bot_align):
		_bot_align.add_theme_constant_override("margin_left", int(lay["margin_left"]))
		_bot_align.add_theme_constant_override("margin_right", int(lay["margin_right"]))
		var base_b := 18.0 if bool(lay["is_compact"]) else 28.0
		_bot_align.add_theme_constant_override("margin_bottom", int(roundf(base_b + float(lay["safe_bottom"]))))
	if is_instance_valid(_skip_btn):
		var s_r := float(safe.get("right", 0.0))
		var edge_r := (12.0 if bool(lay["is_compact"]) else 22.0) + s_r
		_skip_btn.offset_right = -edge_r
		_skip_btn.offset_left = -(edge_r + 146.0)

func _advance_if_waiting() -> void:
	if _waiting_adv:
		_waiting_adv = false
		_adv_done.emit()

func _trigger_skip() -> void:
	_skipped = true
	_advance_if_waiting()

func _process(delta: float) -> void:
	if _duel_running or not visible or not _waiting_adv:
		_hold_time = 0.0
		_hold_cd = 0.0
		return
	var holding := Input.is_key_pressed(KEY_SPACE) or Input.is_key_pressed(KEY_ENTER) or Input.is_key_pressed(KEY_KP_ENTER)
	if not holding:
		_hold_time = 0.0
		_hold_cd = 0.0
		return
	_hold_time += delta
	if _hold_time >= HOLD_INITIAL_DELAY:
		_hold_cd -= delta
		if _hold_cd <= 0.0:
			_hold_cd = HOLD_REPEAT_INTERVAL
			_advance_if_waiting()

func _input(event: InputEvent) -> void:
	if _duel_running or not visible:
		return
	if event is InputEventKey and event.pressed:
		var kev := event as InputEventKey
		if kev.keycode == KEY_ESCAPE and not kev.echo:
			_trigger_skip()
			if get_viewport() != null:
				get_viewport().set_input_as_handled()
		elif _waiting_adv and not kev.echo and kev.keycode in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
			_advance_if_waiting()
			if get_viewport() != null:
				get_viewport().set_input_as_handled()
	elif _waiting_adv and event is InputEventMouseButton and event.pressed:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT or mb.button_index == MOUSE_BUTTON_RIGHT:
			if _skip_btn != null and _skip_btn.visible and _skip_btn.get_global_rect().has_point(mb.global_position):
				return
			_advance_if_waiting()
			if get_viewport() != null:
				get_viewport().set_input_as_handled()

func _schedule_sfx(sfx_id: int, delay_sec: float) -> void:
	if _skipped or audio == null or not is_inside_tree():
		return
	if delay_sec <= 0.0:
		audio.play_gaiden_sfx(sfx_id)
		return
	var self_ref: WeakRef = weakref(self)
	var t := get_tree().create_timer(delay_sec)
	t.timeout.connect(func() -> void:
		var me := self_ref.get_ref() as Uw2GaidenIntroPlayer
		if me != null and not me._skipped and me.is_inside_tree() and me.audio != null:
			me.audio.play_gaiden_sfx(sfx_id)
	, CONNECT_ONE_SHOT)

func _clear_stages() -> void:
	if _port_stage != null:
		_port_stage.queue_free()
		_port_stage = null
	if _sea_stage != null:
		_sea_stage.queue_free()
		_sea_stage = null

func _wait_advance() -> void:
	if _skipped:
		return
	_waiting_adv = true
	await _adv_done

func _wait_card_or_click(sec: float) -> void:
	if _skipped:
		return
	_waiting_adv = true
	var self_ref: WeakRef = weakref(self)
	var t := get_tree().create_timer(sec)
	t.timeout.connect(func() -> void:
		var me := self_ref.get_ref() as Uw2GaidenIntroPlayer
		if me != null and not me.is_queued_for_deletion():
			me._advance_if_waiting()
	, CONNECT_ONE_SHOT)
	await _adv_done

func _show_title_card(lines: Variant, sec: float = 2.2) -> void:
	if _skipped:
		return
	_dialog_card.visible = false
	_veil.color = Color(0.02, 0.05, 0.09, 0.48)
	_title_lbl.text = "\n".join(lines) if lines is Array else str(lines)
	_title_panel.visible = true
	await _wait_card_or_click(sec)
	_title_panel.visible = false
	_veil.color = Color(0.02, 0.04, 0.09, 0.16)

func _fade_veil(veil: ColorRect, target_a: float, duration: float, ease_type: Tween.EaseType) -> void:
	if not is_instance_valid(veil):
		return
	var tw := veil.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(ease_type)
	tw.tween_property(veil, "color:a", target_a, duration)
	await tw.finished

func _play_dialog_list(list: Array) -> void:
	for item in list:
		if _skipped:
			return
		var line: Dictionary = item
		var tex := Uw2DialogCard.resolve_portrait_tex(art, int(line.get("portrait", -1)))
		_dialog_card.show_line(tex, str(line.get("speaker", "")), str(line.get("text", "")), true)
		await _wait_advance()
	_dialog_card.hide_line()

func _mount_port_stage(port_id: int, cam_x: float, cam_y: float, time_slot: int, actors: Array) -> Uw2PortScene:
	_clear_stages()
	var st_ref := _scratch_state if _scratch_state != null else game_state
	st_ref.set_global("time", time_slot)
	var ps := Uw2PortScene.new(st_ref, art, messages, audio, rng)
	ps.load_port(port_id)
	ps.time_slot = time_slot
	ps.raw_cutscene_camera = true
	ps.cutscene_cam_pos = Vector2(cam_x, cam_y)
	ps.hide_hero_sprite = true
	ps.hide_npcs = true
	ps.vx = int(floorf(cam_x))
	ps.vy = int(floorf(cam_y))
	ps.hx = 0
	ps.hy = 0
	_sync_actor_sprites(actors, ps)

	_port_stage = Uw2PortStage.new()
	_port_stage.setup(ps, prefs, st_ref, art)
	_stage_host.add_child(_port_stage)
	return ps

func _sync_actor_sprites(actors: Array, ps: Uw2PortScene) -> void:
	var out: Array[Dictionary] = []
	for a in actors:
		if bool(a.get("hidden", false)):
			continue
		var sidx := int(a["row"]) * 8 + (int(a["dir"]) & 3) * 2 + (int(a["phase"]) & 1)
		out.append({"wx": float(a["wx"]), "wy": float(a["wy"]), "spriteIdx": sidx})
	ps.extra_cutscene_sprites = out

func _walk_actors(ps: Uw2PortScene, all_actors: Array, moves: Array, follow: Dictionary = {}, cam_end_off: Vector2 = Vector2.ZERO) -> void:
	if _skipped:
		return
	var tracks: Array[Dictionary] = []
	var max_dur := 0.15
	for mv in moves:
		var actor: Dictionary = mv["actor"]
		var pts: Array = [[float(actor["wx"]), float(actor["wy"])]]
		pts.append_array(mv["path"])
		var segs: Array[Dictionary] = []
		var total_dist := 0.0
		for i in range(pts.size() - 1):
			var dx := float(pts[i + 1][0]) - float(pts[i][0])
			var dy := float(pts[i + 1][1]) - float(pts[i][1])
			var d := sqrt(dx * dx + dy * dy)
			if d < 1e-4:
				continue
			var dir := (1 if dx >= 0.0 else 3) if absf(dx) >= absf(dy) else (2 if dy >= 0.0 else 0)
			segs.append({"x0": float(pts[i][0]), "y0": float(pts[i][1]), "x1": float(pts[i + 1][0]), "y1": float(pts[i + 1][1]), "d": d, "dir": dir})
			total_dist += d
		var spd := float(mv.get("speed", 9.5))
		var dur := maxf(0.15, total_dist / spd)
		max_dur = maxf(max_dur, dur)
		tracks.append({"actor": actor, "segs": segs, "total": total_dist, "dur": dur})

	var elapsed := 0.0
	var start_off := (ps.cutscene_cam_pos - Vector2(float(follow.get("wx", 0.0)), float(follow.get("wy", 0.0)))) if not follow.is_empty() else Vector2.ZERO
	var end_off := cam_end_off if not follow.is_empty() else start_off
	while elapsed < max_dur and not _skipped and is_inside_tree():
		var dt := get_process_delta_time()
		elapsed += dt
		for tr in tracks:
			var p := clampf(elapsed / float(tr["dur"]), 0.0, 1.0)
			var rem := p * float(tr["total"])
			var segs: Array = tr["segs"]
			for si in range(segs.size()):
				var seg: Dictionary = segs[si]
				if rem <= float(seg["d"]) or si == segs.size() - 1:
					var f := clampf(rem / float(seg["d"]), 0.0, 1.0) if float(seg["d"]) > 0.0 else 1.0
					var act: Dictionary = tr["actor"]
					act["wx"] = lerpf(float(seg["x0"]), float(seg["x1"]), f)
					act["wy"] = lerpf(float(seg["y0"]), float(seg["y1"]), f)
					act["dir"] = int(seg["dir"])
					act["phase"] = int(floorf(elapsed / 0.12)) & 1 if p < 1.0 else 0
					break
				rem -= float(seg["d"])
		if not follow.is_empty():
			var cp := clampf(elapsed / max_dur, 0.0, 1.0)
			var s := cp * cp * (3.0 - 2.0 * cp)
			var off := start_off.lerp(end_off, s)
			ps.cutscene_cam_pos = Vector2(float(follow["wx"]) + off.x, float(follow["wy"]) + off.y)
		_sync_actor_sprites(all_actors, ps)
		await get_tree().process_frame

	for tr in tracks:
		var segs: Array = tr["segs"]
		if not segs.is_empty():
			var last: Dictionary = segs[segs.size() - 1]
			var act: Dictionary = tr["actor"]
			act["wx"] = float(last["x1"]); act["wy"] = float(last["y1"])
			act["dir"] = int(last["dir"]); act["phase"] = 0
	if not follow.is_empty():
		ps.cutscene_cam_pos = Vector2(float(follow["wx"]) + end_off.x, float(follow["wy"]) + end_off.y)
	_sync_actor_sprites(all_actors, ps)

func _pack_cutscene_ships(ships: Array) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	for s in ships:
		var sd: Dictionary = s
		out.append({
			"x": float(sd["x"]),
			"y": float(sd["y"]),
			"dir": int(sd["dir"]),
			"isHero": bool(sd["isHero"]),
		})
	return out

func _mount_sea_stage(cam_x: float, cam_y: float, ships: Array) -> Uw2SeaScene:
	_clear_stages()
	var st_ref := _scratch_state if _scratch_state != null else game_state
	var ps := Uw2PortScene.new(st_ref, art, messages, audio, rng)
	var ss := Uw2SeaScene.new(st_ref, art, messages, audio, rng, ps, prefs)
	_sea_stage = Uw2SeaStage.new()
	_sea_stage.setup(ss, prefs, st_ref, art)
	_sea_stage.cutscene_active = true
	_sea_stage.cutscene_cam = Vector2(cam_x, cam_y)
	_sea_stage.cutscene_ships = _pack_cutscene_ships(ships)
	_sea_stage.cutscene_moving = false
	_stage_host.add_child(_sea_stage)
	return ss

func _play_sea_leg(ship: Dictionary, leg: Array, chase_target: Dictionary = {}, step_sec: float = 0.026) -> void:
	if _skipped or _sea_stage == null:
		return
	var flat_dirs: Array[int] = []
	for s in leg:
		var sd: Dictionary = s
		var d8 := int(HEADING_TO_DIR8.get(str(sd.get("heading", "north")), 0))
		for _i in range(int(sd.get("steps", 1))):
			flat_dirs.append(d8)
	var n := flat_dirs.size()
	var total := maxf(0.5, float(n) * step_sec)
	var xs := PackedFloat32Array()
	var ys := PackedFloat32Array()
	xs.resize(n + 1)
	ys.resize(n + 1)
	xs[0] = float(ship["x"])
	ys[0] = float(ship["y"])
	for i in range(n):
		xs[i + 1] = xs[i] + DIR8_DX[flat_dirs[i]] / 8.0
		ys[i + 1] = ys[i] + DIR8_DY[flat_dirs[i]] / 8.0

	var has_target := not chase_target.is_empty()
	var update_target := func(frac: float) -> void:
		if not has_target:
			return
		var t_ship: Dictionary = chase_target["ship"]
		var lead_s := float(chase_target["startLead"])
		var lead_e := float(chase_target["endLead"])
		var lead_steps := int(round((lead_s * (1.0 - frac) + lead_e * frac) * 8.0))
		var raw_idx := int(floorf(frac * float(n))) + lead_steps
		var t_idx := mini(n, raw_idx)
		var extra := maxf(0.0, float(raw_idx - n)) / 8.0
		var last_d := flat_dirs[n - 1] if n > 0 else 0
		t_ship["x"] = xs[t_idx] + DIR8_DX[last_d] * extra
		t_ship["y"] = ys[t_idx] + DIR8_DY[last_d] * extra
		t_ship["dir"] = flat_dirs[mini(n - 1, t_idx)] if n > 0 else last_d

	var elapsed := 0.0
	_sea_stage.cutscene_moving = true
	while elapsed < total and not _skipped and is_inside_tree():
		elapsed += get_process_delta_time()
		var frac := clampf(elapsed / total, 0.0, 1.0)
		var f_idx := frac * float(n)
		var lo := mini(n, int(floorf(f_idx)))
		var hi := mini(n, lo + 1)
		var sub := f_idx - float(lo)
		ship["x"] = lerpf(xs[lo], xs[hi], sub)
		ship["y"] = lerpf(ys[lo], ys[hi], sub)
		if lo < n:
			ship["dir"] = flat_dirs[lo]
		update_target.call(frac)
		var cur_ships := [ship, chase_target["ship"]] if has_target else [ship]
		_sea_stage.cutscene_cam = Vector2(float(ship["x"]), float(ship["y"]))
		_sea_stage.cutscene_ships = _pack_cutscene_ships(cur_ships)
		await get_tree().process_frame

	ship["x"] = xs[n]
	ship["y"] = ys[n]
	if n > 0:
		ship["dir"] = flat_dirs[n - 1]
	update_target.call(1.0)
	var final_ships := [ship, chase_target["ship"]] if has_target else [ship]
	if is_instance_valid(_sea_stage):
		_sea_stage.cutscene_cam = Vector2(float(ship["x"]), float(ship["y"]))
		_sea_stage.cutscene_ships = _pack_cutscene_ships(final_ships)
		_sea_stage.cutscene_moving = false

func play_intro(hero_id: int) -> void:
	_skipped = false
	_duel_running = false
	if art != null and gaiden_assets != null and not gaiden_assets.art_manifest.is_empty():
		art.set_campaign_overlay(gaiden_assets.art_manifest, "gaiden")

	var intro_data: Dictionary = gaiden_assets.intro_data if (gaiden_assets != null and not gaiden_assets.intro_data.is_empty()) else {}
	if intro_data.is_empty():
		var loaded: Variant = Uw2Assets.load_json("res://assets/gaiden/data/intro_data.json")
		if loaded is Dictionary:
			intro_data = loaded

	# Ensure Genoa (8) & Algiers (4) draw as discovered ports at sea,
	# and isolate cutscene port/time/fleet mutations in a scratch copy of GameState.
	for pid in [4, 8]:
		var pr := game_state.port(pid)
		if not pr.is_empty():
			pr["region"] = int(pr.get("region", 0)) | int(Uw2Flags.PortRegion["DISCOVERED"])
	_scratch_state = Uw2GameState.from_named_world(game_state.capture_named_state())

	if hero_id == 0 and intro_data.has("miranda"):
		var m_data: Dictionary = intro_data["miranda"]
		var gs: Dictionary = m_data["genoaStreet"]
		if audio != null:
			audio.play_song(int(gs.get("bgm", 1)), true)
		var pietro := {"row": 4, "wx": 51.0, "wy": 53.0, "dir": 2, "phase": 0, "hidden": false}
		var creditor := {"row": 7, "wx": 44.0, "wy": 54.0, "dir": 1, "phase": 0, "hidden": true}
		var miranda := {"row": 0, "wx": 69.0, "wy": 42.0, "dir": 2, "phase": 0, "hidden": false}
		var actors := [pietro, creditor, miranda]
		var ps := _mount_port_stage(8, 51.0, 53.0, 32, actors)
		var title_lines: Array = []
		var gs_t: Variant = gs.get("title", "")
		if gs_t is Array:
			for ln in gs_t: title_lines.append(str(ln))
		else:
			title_lines.append(str(gs_t))
		title_lines.append("")
		title_lines.append_array(gs.get("prologue", []))
		await _show_title_card(title_lines, 2.6)
		var dlg1: Array = gs.get("dialog", [])
		if not _skipped and dlg1.size() >= 3:
			await _play_dialog_list(dlg1.slice(0, 1))
			creditor["hidden"] = false
			_sync_actor_sprites(actors, ps)
			_schedule_sfx(24, 0.0)
			await _walk_actors(ps, actors, [{"actor": creditor, "path": [[49, 54]], "speed": 11.0}])
			await _play_dialog_list(dlg1.slice(1, 3))
			_schedule_sfx(25, 0.0)
			await _walk_actors(ps, actors, [
				{"actor": pietro, "path": [[51, 54], [69, 54], [69, 43]], "speed": 12.0},
				{"actor": creditor, "path": [[67, 54], [67, 44]], "speed": 11.2},
			], pietro, Vector2(-1.0, -2.0))
			pietro["dir"] = 0; miranda["dir"] = 2; creditor["dir"] = 1
			_sync_actor_sprites(actors, ps)
			await _play_dialog_list(dlg1.slice(3))
		elif not _skipped:
			await _play_dialog_list(dlg1)

		if not _skipped:
			var ga: Dictionary = m_data["genoaApproach"]
			var st_pt: Dictionary = ga["start"]
			var ship := {
				"x": float(st_pt["x"]),
				"y": float(st_pt["y"]),
				"dir": int(HEADING_TO_DIR8.get(str(st_pt.get("heading", "north")), 0)),
				"isHero": true,
			}
			_mount_sea_stage(float(ship["x"]), float(ship["y"]), [ship])
			await _show_title_card(ga.get("title", ""), 1.8)
			await _play_sea_leg(ship, ga.get("outboundLeg", []), {}, 0.024)
			if not _skipped:
				await _play_dialog_list(ga.get("midSeaDialog", []))
			await _play_sea_leg(ship, ga.get("arrivalLeg", []), {}, 0.024)

		if not _skipped:
			var gd: Dictionary = m_data["genoaDocks"]
			var furio := {"row": 5, "wx": 45.0, "wy": 64.0, "dir": 1, "phase": 0, "hidden": false}
			var merch := {"row": 7, "wx": 48.0, "wy": 64.0, "dir": 3, "phase": 0, "hidden": false}
			var mdock := {"row": 0, "wx": 46.0, "wy": 65.0, "dir": 0, "phase": 0, "hidden": false}
			var d_actors := [furio, merch, mdock]
			var dps := _mount_port_stage(8, 46.0, 63.0, 34, d_actors)
			await _show_title_card(gd.get("title", ""), 1.2)
			var dlg3: Array = gd.get("dialog", [])
			if dlg3.size() >= 7:
				await _play_dialog_list(dlg3.slice(0, 7))
				await _walk_actors(dps, d_actors, [{"actor": mdock, "path": [[53, 65], [53, 55]], "speed": 12.0}])
				mdock["hidden"] = true
				_sync_actor_sprites(d_actors, dps)
				_schedule_sfx(25, 0.0)
				await _play_dialog_list(dlg3.slice(7))
			else:
				await _play_dialog_list(dlg3)
	elif hero_id == 1 and intro_data.has("salvador"):
		var s_data: Dictionary = intro_data["salvador"]
		var night: Dictionary = s_data["algiersNight"]
		var pursuit: Dictionary = s_data["pursuit"]
		if audio != null:
			audio.play_song(int(night.get("bgm", 13)), true)
		var esm := {"row": 6, "wx": 47.0, "wy": 83.0, "dir": 2, "phase": 0, "hidden": false}
		var jose := {"row": 5, "wx": 49.0, "wy": 83.0, "dir": 3, "phase": 0, "hidden": false}
		var aydin := {"row": 2, "wx": 40.0, "wy": 84.0, "dir": 1, "phase": 0, "hidden": true}
		var hilton := {"row": 7, "wx": 39.0, "wy": 84.0, "dir": 1, "phase": 0, "hidden": true}
		var n_actors := [esm, jose, aydin, hilton]
		var nps := _mount_port_stage(4, 48.0, 84.0, 4, n_actors)
		var sdlg: Array = night.get("dialog", [])
		if sdlg.size() >= 6:
			_schedule_sfx(31, 0.0)
			_schedule_sfx(31, 0.22)
			_schedule_sfx(32, 0.46)
			await _play_dialog_list(sdlg.slice(0, 3))
			_schedule_sfx(25, 0.0)
			await _walk_actors(nps, n_actors, [{"actor": jose, "path": [[49, 84], [43, 84]], "speed": 8.0}])
			jose["hidden"] = true
			_sync_actor_sprites(n_actors, nps)
			_schedule_sfx(26, 0.0)
			_schedule_sfx(15, 0.26)
			await _play_dialog_list(sdlg.slice(3, 5))
			aydin["hidden"] = false; hilton["hidden"] = false
			_sync_actor_sprites(n_actors, nps)
			_schedule_sfx(25, 0.0)
			_schedule_sfx(34, 0.22)
			await _walk_actors(nps, n_actors, [
				{"actor": aydin, "path": [[45, 84]], "speed": 9.0},
				{"actor": hilton, "path": [[44, 84]], "speed": 8.0},
			])
			await _play_dialog_list(sdlg.slice(5))
		else:
			await _play_dialog_list(sdlg)

		if not _skipped:
			var pursuit_bgm := int(pursuit.get("bgm", 2))
			if audio != null:
				audio.play_song(pursuit_bgm, true)
			var st_pt: Dictionary = pursuit["start"]
			var lead: Dictionary = pursuit.get("targetLead", {"start": 4.5, "end": 1.1})
			var lead_start := float(lead.get("start", 4.5))
			var lead_end := float(lead.get("end", 1.1))
			var player_ship := {
				"x": float(st_pt["x"]),
				"y": float(st_pt["y"]),
				"dir": int(HEADING_TO_DIR8.get(str(st_pt.get("heading", "west")), 6)),
				"isHero": true,
			}
			var target_ship := {
				"x": float(player_ship["x"]),
				"y": float(player_ship["y"]) - lead_start,
				"dir": 0,
				"isHero": false,
			}
			_mount_sea_stage(float(player_ship["x"]), float(player_ship["y"]), [player_ship, target_ship])
			await _show_title_card(pursuit.get("title", ""), 1.8)
			await _play_sea_leg(player_ship, pursuit.get("course", []), {"ship": target_ship, "startLead": lead_start, "endLead": lead_end}, 0.020)
			if not _skipped:
				_schedule_sfx(26, 0.0)
				await _play_dialog_list(pursuit.get("boardingDialog", []))
			if not _skipped:
				_schedule_sfx(15, 0.0)
				_dialog_card.hide_line()
				_duel_running = true
				var host_parent := get_parent()
				var veil: ColorRect = null
				if host_parent != null and not Uw2Theme.is_headless():
					veil = ColorRect.new()
					veil.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
					veil.color = Color(0.0, 0.0, 0.0, 0.0)
					veil.mouse_filter = Control.MOUSE_FILTER_STOP
					veil.z_index = 90
					host_parent.add_child(veil)
					await _fade_veil(veil, 1.0, 0.24, Tween.EASE_IN)
				var prev_shell_vis := shell_ref != null and shell_ref.visible
				if shell_ref != null:
					shell_ref.visible = true
					shell_ref.sync_from_prefs()
				visible = false
				if audio != null:
					audio.play_song(0x10, false)
				var duel := Uw2DuelScene.new(game_state, rng, audio)
				duel.bg_mode_override = "sea"
				duel.equipment_override = {"player": {"weapon": 15, "armor": Uw2Flags.EMPTY_SLOT}}
				var opp := Uw2DuelScene.create_gaiden_intro_opponent()
				duel.configure(game_state.hero_person(), game_state.hero_id(), opp, -1, 0, 100)
				var dm := Uw2DuelModal.new()
				dm.setup(duel, art, shell_ref)
				host_parent.add_child(dm)
				if is_instance_valid(veil):
					host_parent.move_child(veil, host_parent.get_child_count() - 1)
					veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
					await _fade_veil(veil, 0.0, 0.26, Tween.EASE_OUT)
					if is_instance_valid(veil):
						veil.visible = false
				var hp_res := await dm.run_duel_loop(true)
				if is_instance_valid(veil):
					veil.visible = true
					veil.mouse_filter = Control.MOUSE_FILTER_STOP
					host_parent.move_child(veil, host_parent.get_child_count() - 1)
					await _fade_veil(veil, 1.0, 0.20, Tween.EASE_IN)
				if is_instance_valid(dm):
					dm.queue_free()
				if shell_ref != null:
					shell_ref.visible = prev_shell_vis
				if audio != null:
					audio.play_song(pursuit_bgm, true)
				visible = true
				if is_instance_valid(veil):
					veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
					await _fade_veil(veil, 0.0, 0.24, Tween.EASE_OUT)
					if is_instance_valid(veil):
						veil.queue_free()
				_duel_running = false
				var won := Uw2DuelScene.is_gaiden_intro_duel_win(hp_res)
				Uw2StoryProgress.write_story_value(game_state.runtime()["story"]["hero"], "salvador.tributePayment", 1 if won else 0)
				await _play_dialog_list(pursuit.get("postDuelDialog", []) if won else pursuit.get("defeatPostDuelDialog", pursuit.get("postDuelDialog", [])))
				await _play_dialog_list(pursuit.get("yorkDialog", []))
				if not _skipped:
					var ret_course: Array = []
					var orig: Array = pursuit.get("course", [])
					for idx in range(orig.size() - 1, -1, -1):
						var st_step: Dictionary = orig[idx]
						ret_course.append({
							"heading": OPPOSITE_HEADING.get(str(st_step.get("heading", "north")), "south"),
							"steps": int(st_step.get("steps", 1)),
						})
					await _play_sea_leg(player_ship, ret_course, {"ship": target_ship, "startLead": lead_end, "endLead": 2.0}, 0.016)

	_clear_stages()
	_scratch_state = null
	finished.emit()
