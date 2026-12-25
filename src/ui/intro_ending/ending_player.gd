class_name Uw2EndingPlayer
extends Control
## 1:1 UW2 & Gaiden Victory/Bad Ending Player.,,} &.

signal finished

var game_state: Uw2GameState
var art: Uw2ArtRegistry
var audio: Uw2AudioManager
var gaiden_assets: Uw2GaidenAssets
var messages: Uw2Messages

var _bg_rect: ColorRect
var _stage: Control
var _fade_rect: ColorRect
var _skip_btn: Button
var _aborted: bool = false
var _fast_held: bool = false
var _adv_sig_waiting: bool = false
var _adv_reason: String = "next"
var _adv_token: int = 0
var _card_modal_open: bool = false
var _lantern_node: Control = null

signal _adv_done

const BAD_ENDINGS_DEFAULT := {
	"defeat": "{year}年{month}月{day}日，\n{given}·{family}战败。旗舰的碎片四处漂流。此后，谁也没再见到过{given}·{family}。",
	"storm": "{year}年{month}月{day}日，\n{given}·{family}的船遭遇猛烈的暴风雨，船体严重受损，不久即沉没。从此，再也没有人见到过{given}·{family}。",
	"noCrew": "{year}年{month}月{day}日，\n{given}·{family}的船勉强航行，丧失了所有水手，不能航行了。此后，再也没有人见到过{given}·{family}和他的船。",
	"retire": "{year}年{month}月{day}日，\n{given}·{family}结束了海上的生活。长期的航海，在他的脸上刻下了深深的皱纹。以后，他平静地度过了余生。",
	"journal": "{year}年{month}月{day}日，\n{given}·{family}的航海日记写完了最后一页。{given}·{family}奔波传奇的生涯就此结束。",
	"duelDefeat": "{year}年{month}月{day}日，\n{given}·{family}战败了。\n此后，没人知道{given}·{family}\n和他的伙伴们的去向。",
}

const UW2_BAD_MSG_IDS := {
	"defeat": 0x3F5,
	"storm": 0x3F6,
	"noCrew": 0x3F7,
	"journal": 0x3F8,
}

static func bad_ending_key(code: int, is_gaiden: bool = false) -> String:
	if is_gaiden and code == 27:
		return "duelDefeat"
	match code:
		0x10:
			return "journal"
		0x18:
			return "storm"
		0x19:
			return "noCrew"
		0x1A:
			return "defeat"
		0x89:
			return "retire"
	return "defeat"

func setup(
	p_state: Uw2GameState,
	p_art: Uw2ArtRegistry,
	p_audio: Uw2AudioManager,
	p_gaiden: Uw2GaidenAssets = null,
	p_msgs: Uw2Messages = null
) -> void:
	game_state = p_state
	art = p_art
	audio = p_audio
	gaiden_assets = p_gaiden
	messages = p_msgs

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	z_index = 220

	_bg_rect = ColorRect.new()
	_bg_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_bg_rect.color = Uw2Theme.STAGE_BLACK
	add_child(_bg_rect)

	_stage = Control.new()
	_stage.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	add_child(_stage)

	_fade_rect = ColorRect.new()
	_fade_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_fade_rect.color = Color(0, 0, 0, 0)
	_fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_fade_rect)

	_skip_btn = Button.new()
	_skip_btn.text = "跳过" if Uw2Theme.is_mobile_os() else "跳过 [Esc]"
	_skip_btn.anchor_left = 1.0
	_skip_btn.anchor_right = 1.0
	_skip_btn.offset_left = -132.0
	_skip_btn.offset_right = -18.0
	_skip_btn.offset_top = 14.0
	_skip_btn.offset_bottom = 48.0
	_skip_btn.theme_type_variation = &"SkipButton"
	_skip_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_skip_btn.pressed.connect(_trigger_skip)
	add_child(_skip_btn)

func _start_lantern_tween(lantern: Control) -> void:
	if lantern == null or not is_instance_valid(lantern) or Uw2Theme.is_headless():
		return
	lantern.pivot_offset = lantern.size * Vector2(0.84, 0.14)
	lantern.resized.connect(func() -> void:
		if is_instance_valid(lantern):
			lantern.pivot_offset = lantern.size * Vector2(0.84, 0.14)
	)
	var tw := lantern.create_tween().set_loops().set_parallel(true).set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
	tw.tween_property(lantern, "modulate:a", 1.0, 1.6).from(0.78)
	tw.tween_property(lantern, "scale", Vector2(1.06, 1.06), 1.6).from(Vector2.ONE)
	tw.chain().set_parallel(true)
	tw.tween_property(lantern, "modulate:a", 0.78, 1.6)
	tw.tween_property(lantern, "scale", Vector2.ONE, 1.6)

func _is_fast_held() -> bool:
	return (
		_fast_held
		or Input.is_key_pressed(KEY_ENTER)
		or Input.is_key_pressed(KEY_KP_ENTER)
		or Input.is_key_pressed(KEY_SPACE)
		or Input.is_key_pressed(KEY_DOWN)
		or Input.is_key_pressed(KEY_RIGHT)
	)

func _trigger_skip() -> void:
	if _aborted:
		return
	_aborted = true
	_resolve_waiter("skip")

func _advance() -> void:
	_resolve_waiter("next")

func _resolve_waiter(reason: String) -> void:
	if _adv_sig_waiting:
		_adv_sig_waiting = false
		_adv_reason = reason
		_adv_token += 1
		_adv_done.emit()

func _enter_tree() -> void:
	set_meta("uw2_touch_hold_exempt", true)
	Uw2MobileTouchController.hold_exempt_count += 1

func _exit_tree() -> void:
	Uw2MobileTouchController.hold_exempt_count = maxi(0, Uw2MobileTouchController.hold_exempt_count - 1)

func _input(event: InputEvent) -> void:
	if not visible or _card_modal_open:
		return
	if event is InputEventKey:
		var kev := event as InputEventKey
		if kev.keycode == KEY_ESCAPE and kev.pressed and not kev.echo:
			_trigger_skip()
			if get_viewport() != null:
				get_viewport().set_input_as_handled()
		elif kev.keycode in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE, KEY_DOWN, KEY_RIGHT]:
			if kev.pressed:
				_fast_held = true
				if not kev.echo:
					_advance()
			else:
				_fast_held = false
			if get_viewport() != null:
				get_viewport().set_input_as_handled()
	elif event is InputEventScreenTouch:
		var st := event as InputEventScreenTouch
		if _skip_btn != null and _skip_btn.visible and _skip_btn.get_global_rect().has_point(st.position):
			return
		if st.pressed:
			_fast_held = true
			_advance()
		else:
			_fast_held = false
	elif event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT or mb.button_index == MOUSE_BUTTON_RIGHT:
			if _skip_btn != null and _skip_btn.visible and _skip_btn.get_global_rect().has_point(mb.global_position):
				return
			if mb.pressed:
				_fast_held = true
				_advance()
			else:
				_fast_held = false

func _clear_stage() -> void:
	_lantern_node = null
	for c in _stage.get_children():
		c.queue_free()

func _fade(to_alpha: float, dur: float) -> void:
	if not is_inside_tree() or dur <= 0.0:
		_fade_rect.color.a = to_alpha
		return
	var tw := create_tween()
	tw.tween_property(_fade_rect, "color:a", to_alpha, dur)
	await tw.finished

func _sleep_sec(sec: float) -> void:
	if _aborted or sec <= 0.0 or not is_inside_tree():
		return
	var elapsed := 0.0
	while elapsed < sec and not _aborted and is_inside_tree():
		await get_tree().process_frame
		elapsed += get_process_delta_time()

func _wait_advance(timeout_sec: float = 0.0) -> String:
	if _aborted:
		return "skip"
	_adv_sig_waiting = true
	_adv_reason = "next"
	_adv_token += 1
	var tok := _adv_token
	if timeout_sec > 0.0 and is_inside_tree():
		var t := get_tree().create_timer(timeout_sec)
		t.timeout.connect(func() -> void:
			if _adv_sig_waiting and _adv_token == tok:
				_resolve_waiter("next")
		, CONNECT_ONE_SHOT)
	await _adv_done
	return _adv_reason

func _ending_tex(idx: int) -> Texture2D:
	return art.get_texture("res://assets/art/ending/end_%02d.png" % idx)

static func _tpl(s: String, given: String, family: String) -> String:
	return s.replace("{given}", given).replace("{family}", family)

static func _make_radial_bg(center_col: Color, edge_col: Color, center_uv: Vector2 = Vector2(0.5, 0.5), radius_uv: float = 0.72) -> TextureRect:
	var grad := Gradient.new()
	grad.offsets = PackedFloat32Array([0.0, 1.0])
	grad.colors = PackedColorArray([center_col, edge_col])
	var tex := GradientTexture2D.new()
	tex.gradient = grad
	tex.fill = GradientTexture2D.FILL_RADIAL
	tex.fill_from = center_uv
	tex.fill_to = center_uv + Vector2(radius_uv, 0.0)
	tex.width = 256
	tex.height = 256
	var tr := TextureRect.new()
	tr.texture = tex
	tr.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_SCALE
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return tr

static func _make_gold_frame(w: float, h: float, radius: int = 0, with_shadow: bool = true) -> PanelContainer:
	var fi := Uw2Theme.make_framed_image(null, Vector2(w, h), radius, 2, Uw2Theme.GOLD_MID, Uw2Theme.FRAME_BG_DARK, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0, with_shadow, 24.0, 8.0, Color(0, 0, 0, 0.45))
	var panel: PanelContainer = fi["frame"]
	var clip_box: PanelContainer = fi["clip"]
	var img: TextureRect = fi["img"]
	img.queue_free()
	panel.custom_minimum_size = Vector2(w, h)
	panel.set_meta("_clip", clip_box)
	return panel

static func _gold_frame_add(frame: PanelContainer, child: Control) -> void:
	var clip_box: Control = frame.get_meta("_clip", frame)
	clip_box.add_child(child)

static func _make_prompt_lbl() -> Label:
	var lbl := Label.new()
	lbl.text = "▼"
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 16)
	lbl.add_theme_color_override("font_color", Uw2Theme.DIALOG_ARROW)
	lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lbl.ready.connect(func() -> void:
		var base_y := lbl.position.y
		var tw := lbl.create_tween().set_loops().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
		tw.tween_property(lbl, "position:y", base_y + 4.0, 0.45)
		tw.tween_property(lbl, "position:y", base_y, 0.45)
	)
	return lbl


func _resolve_step_portrait(step: Dictionary) -> Texture2D:
	return Uw2DialogCard.resolve_portrait_tex(art, int(step.get("portrait", -1)), str(step.get("portraitUrl", "")))

func _run_dialogue(parent_box: Control, steps: Array, given: String, family: String, opts: Dictionary = {}) -> void:
	var in_column := bool(opts.get("in_column", false))
	var center_bottom := bool(opts.get("center_bottom", false))

	var layer := MarginContainer.new()
	layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if in_column:
		layer.add_theme_constant_override("margin_top", 16)
		layer.add_theme_constant_override("margin_bottom", 16)
		layer.add_theme_constant_override("margin_left", 0)
		layer.add_theme_constant_override("margin_right", 0)
	else:
		var side_pad := 48
		if get_viewport() != null:
			side_pad = maxi(24, int((get_viewport().get_visible_rect().size.x - 1200.0) * 0.5))
		layer.add_theme_constant_override("margin_top", 56)
		layer.add_theme_constant_override("margin_bottom", 48 if center_bottom else 56)
		layer.add_theme_constant_override("margin_left", side_pad)
		layer.add_theme_constant_override("margin_right", side_pad)
	parent_box.add_child(layer)

	var vbox := VBoxContainer.new()
	vbox.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	vbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(vbox)

	var vp_w_end := get_viewport().get_visible_rect().size.x if get_viewport() != null else 1280.0
	var end_safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var end_lay := Uw2DialogCard.compute_responsive_layout(vp_w_end, end_safe)
	var end_card_w := float(end_lay["target_w"])
	var end_card_h := 104.0 if bool(end_lay["is_compact"]) else 118.0

	var top_card := Uw2DialogCard.new()
	top_card.visible = false
	if in_column:
		top_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	else:
		top_card.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
		top_card.custom_minimum_size = Vector2(end_card_w, end_card_h)
	vbox.add_child(top_card)

	var spacer := Control.new()
	spacer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	spacer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	vbox.add_child(spacer)

	var bot_card := Uw2DialogCard.new()
	bot_card.visible = false
	if in_column:
		bot_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	elif center_bottom:
		bot_card.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		bot_card.custom_minimum_size = Vector2(end_card_w, end_card_h)
	else:
		bot_card.size_flags_horizontal = Control.SIZE_SHRINK_END
		bot_card.custom_minimum_size = Vector2(end_card_w, end_card_h)
	vbox.add_child(bot_card)

	for st_item in steps:
		if _aborted:
			break
		var step: Dictionary = st_item
		if bool(step.get("closeAll", false)) or str(step.get("kind", "")) == "close":
			top_card.visible = false
			bot_card.visible = false
			await _sleep_sec(0.22)
			continue
		var pos_s := str(step.get("pos", step.get("position", "bottom")))
		var is_top := pos_s == "top"
		var active_card := top_card if is_top else bot_card
		var inactive_card := bot_card if is_top else top_card
		active_card.show_line(_resolve_step_portrait(step), str(step.get("speaker", "")), _tpl(str(step.get("text", "")), given, family), true, false, true, true)
		inactive_card.set_wait_arrow(false)
		inactive_card.set_active_dim(false)
		await _wait_advance()

	if is_instance_valid(layer):
		layer.queue_free()

func play_ending(code: int) -> void:
	_aborted = false
	_fast_held = false
	var hero := game_state.hero_id()
	var hp := game_state.hero_person()
	var given := Uw2TextUtil.clean_text(str(hp.get("givenName", "")))
	var family := Uw2TextUtil.clean_text(str(hp.get("familyName", "")))

	if game_state.is_gaiden:
		await _play_gaiden_ending(code, hero, given, family)
	else:
		await _play_uw2_ending(code, hero, given, family)
	if audio != null:
		audio.stop_bgm()
	finished.emit()

func _load_gaiden_ending_data() -> Dictionary:
	if gaiden_assets != null and not gaiden_assets.ending_data.is_empty():
		return gaiden_assets.ending_data
	var loaded: Variant = Uw2Assets.load_json("res://assets/gaiden/data/ending_data.json")
	return loaded if loaded is Dictionary else {}

func _format_bad_ending(code_key: String, given: String, family: String) -> Dictionary:
	var yr_raw := int(game_state.get_global("year", 21))
	var yr := 1501 + yr_raw
	var mo := int(game_state.get_global("month", 0)) + 1
	var da := int(game_state.get_global("day", 0)) + 1

	if game_state.is_gaiden:
		var ed := _load_gaiden_ending_data()
		var bad_map: Dictionary = ed.get("badEndings", {})
		var key := code_key if (bad_map.has(code_key) or BAD_ENDINGS_DEFAULT.has(code_key)) else "defeat"
		var scene: Dictionary = bad_map.get(key, {})
		var raw := str(scene.get("template", BAD_ENDINGS_DEFAULT.get(key, BAD_ENDINGS_DEFAULT["defeat"])))
		var no_pic := (str(scene.get("layout", "")) == "textOnly") if not scene.is_empty() else (key in ["journal", "duelDefeat", "retire"])
		var txt := raw.replace("{year}", str(yr)).replace("{month}", str(mo)).replace("{day}", str(da)).replace("{given}", given).replace("{family}", family)
		return {"text": txt, "no_pic": no_pic}

	var no_pic_uw2 := code_key in ["journal", "duelDefeat", "retire"]
	if messages != null and UW2_BAD_MSG_IDS.has(code_key):
		var msg_txt := messages.message_string(int(UW2_BAD_MSG_IDS[code_key]), [yr_raw + 1, mo, da, given, family, given, family])
		if not msg_txt.is_empty():
			return {"text": msg_txt, "no_pic": no_pic_uw2}
	var raw_fb := str(BAD_ENDINGS_DEFAULT.get(code_key, BAD_ENDINGS_DEFAULT["defeat"]))
	var txt_fb := raw_fb.replace("{year}", str(yr)).replace("{month}", str(mo)).replace("{day}", str(da)).replace("{given}", given).replace("{family}", family)
	return {"text": txt_fb, "no_pic": no_pic_uw2}

func _play_bad_ending_card(code_key: String, given: String, family: String) -> void:
	if _skip_btn != null:
		_skip_btn.visible = false
	if audio != null:
		if game_state.is_gaiden:
			audio.play_gaiden_song(12, false)
		else:
			audio.play_song(0x14, false, false)
	var fmt := _format_bad_ending(code_key, given, family)
	var txt := str(fmt["text"])
	var no_pic := bool(fmt["no_pic"])

	_clear_stage()
	var sh := Uw2WorkbenchShell.show_story_card(
		_stage,
		art,
		"航海终结",
		txt,
		-1 if no_pic else 0x3D,
		"返回标题",
		"GRAPH.DAT",
		true,
		false
	)
	_card_modal_open = true
	sh.closed_modal.connect(_advance, CONNECT_ONE_SHOT)

	_fade_rect.color.a = 1.0
	await _fade(0.0, 0.35)
	await _wait_advance()
	_card_modal_open = false
	if is_instance_valid(sh):
		sh.close()
	if audio != null:
		audio.fade_out(0.5)
	await _fade(1.0, 0.35)

func _show_location_card(loc_text: String) -> void:
	_clear_stage()
	_stage.add_child(_make_radial_bg(Uw2Theme.NAVY_PANEL, Uw2Theme.STAGE_BLACK, Vector2(0.5, 0.5), 0.72))
	var center := CenterContainer.new()
	center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_stage.add_child(center)
	var box := PanelContainer.new()
	box.theme_type_variation = &"EndingLocBanner"
	var lbl := Label.new()
	lbl.text = loc_text
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 34)
	lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT)
	box.add_child(lbl)
	center.add_child(box)
	_fade_rect.color.a = 1.0
	await _fade(0.0, 0.45)
	await _wait_advance(1.65)
	if not _aborted:
		await _fade(1.0, 0.42)

func _play_gaiden_ending(code: int, hero_id: int, given: String, family: String) -> void:
	var fb_given := "米兰达" if hero_id == 0 else "萨尔瓦多"
	var fb_family := "贝尔蒂" if hero_id == 0 else "雷斯"
	if given.is_empty(): given = fb_given
	if family.is_empty(): family = fb_family

	if code != 1 and code != 2:
		await _play_bad_ending_card(bad_ending_key(code, true), given, family)
		return

	if _skip_btn != null:
		_skip_btn.visible = true
	var ed := _load_gaiden_ending_data()

	if hero_id == 0:
		var m_ed: Dictionary = ed.get("miranda", {})
		var home: Dictionary = m_ed.get("home", {})
		await _show_location_card(str(home.get("location", "热那亚的家")))
		if _aborted:
			return
		if audio != null:
			audio.play_gaiden_song(11, true)
		_clear_stage()
		var bg_t := art.get_texture(art.background_url(str(home.get("background", "ending_genoa_home"))))
		if bg_t != null:
			var tr := TextureRect.new()
			tr.texture = bg_t
			tr.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
			tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
			_stage.add_child(tr)
		await _fade(0.0, 0.45)
		await _run_dialogue(_stage, home.get("dialog", []), given, family)
		if _aborted:
			return
		await _fade(1.0, 0.45)
		_clear_stage()

		# Act 3: Miranda Letter Theater (event_08 -> event_09 at line 26 + scrolling letter + "我！！")
		var ltr: Dictionary = m_ed.get("letter", {})
		var lines: Array = ltr.get("lines", [])
		var ev8 := art.get_texture(art.event_url(0, int(ltr.get("eventArt", 8))))
		var change_cfg: Dictionary = ltr.get("changeArt", {})
		var ev9 := art.get_texture(art.event_url(0, int(change_cfg.get("eventArt", 9))))
		var after_line := int(change_cfg.get("afterLine", 26))

		_stage.add_child(_make_radial_bg(Uw2Theme.INK_DARK, Uw2Theme.STAGE_BLACK, Vector2(0.5, 0.28), 0.78))
		var vp_sz := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
		var is_mob_land := (Uw2Theme.is_mobile_os() or vp_sz.y <= 520.0) and vp_sz.x > vp_sz.y
		var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
		var margin := MarginContainer.new()
		margin.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		margin.add_theme_constant_override("margin_top", 14 if is_mob_land else 28)
		margin.add_theme_constant_override("margin_bottom", 14 if is_mob_land else 28)
		margin.add_theme_constant_override("margin_left", int(maxf(24.0, float(safe["left"]) + 12.0)) if is_mob_land else 24)
		margin.add_theme_constant_override("margin_right", int(maxf(24.0, float(safe["right"]) + 12.0)) if is_mob_land else 24)
		_stage.add_child(margin)

		# Mobile landscape matches 15_ending.css:559-571: art on LEFT, scrolling letter on RIGHT (full height).
		var col: BoxContainer = HBoxContainer.new() if is_mob_land else VBoxContainer.new()
		col.alignment = BoxContainer.ALIGNMENT_CENTER
		col.add_theme_constant_override("separation", 20 if is_mob_land else 18)
		margin.add_child(col)

		var art_center := CenterContainer.new()
		if is_mob_land:
			art_center.size_flags_vertical = Control.SIZE_EXPAND_FILL
			art_center.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		var art_w := clampf(vp_sz.x * 0.38, 220.0, 290.0) if is_mob_land else 440.0
		var art_h := roundf(art_w * 160.0 / 224.0) if is_mob_land else 314.0
		var art_frame := _make_gold_frame(art_w, art_h)
		var art_stack := Control.new()
		art_stack.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		var img_a := TextureRect.new()
		img_a.texture = ev8
		img_a.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		img_a.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		img_a.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		var img_b := TextureRect.new()
		img_b.texture = ev9
		img_b.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		img_b.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		img_b.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		img_b.modulate.a = 0.0
		art_stack.add_child(img_a)
		art_stack.add_child(img_b)
		_gold_frame_add(art_frame, art_stack)
		art_center.add_child(art_frame)
		col.add_child(art_center)

		var vp_center := HBoxContainer.new()
		vp_center.alignment = BoxContainer.ALIGNMENT_CENTER
		vp_center.size_flags_vertical = Control.SIZE_EXPAND_FILL
		if is_mob_land:
			vp_center.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var letter_vp := Control.new()
		letter_vp.clip_contents = true
		letter_vp.custom_minimum_size = Vector2(0, 120) if is_mob_land else Vector2(560, 180)
		letter_vp.size_flags_vertical = Control.SIZE_EXPAND_FILL
		if is_mob_land:
			letter_vp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var track := VBoxContainer.new()
		track.anchor_left = 0.0; track.anchor_right = 1.0
		track.add_theme_constant_override("separation", 6 if is_mob_land else 8)
		var last_non_empty_ctrl: Control = null
		for ln in lines:
			var s := str(ln)
			if s.strip_edges().is_empty():
				var sp := Control.new()
				sp.custom_minimum_size = Vector2(0, 10 if is_mob_land else 12)
				track.add_child(sp)
			else:
				var lbl := Label.new()
				lbl.text = s
				lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				lbl.add_theme_font_size_override("font_size", 18)
				lbl.add_theme_color_override("font_color", Uw2Theme.PARCHMENT_BG)
				lbl.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.85))
				lbl.add_theme_constant_override("shadow_offset_y", 2)
				track.add_child(lbl)
				last_non_empty_ctrl = lbl
		letter_vp.add_child(track)
		vp_center.add_child(letter_vp)
		col.add_child(vp_center)

		track.position.y = 1200.0
		await _fade(0.0, 0.45)
		if is_inside_tree():
			await get_tree().process_frame
		var v_h := maxf(180.0, letter_vp.size.y)
		var t_h := maxf(700.0, track.get_combined_minimum_size().y)
		var last_line_bottom := (last_non_empty_ctrl.position.y + last_non_empty_ctrl.size.y) if (last_non_empty_ctrl != null and last_non_empty_ctrl.size.y > 0.0) else t_h
		var s_y := v_h
		var e_y := -t_h - 20.0
		var y_pos := s_y
		var swapped := false
		var since_last := -1.0
		var reply_state := {"card": null, "done": false}
		var rep: Dictionary = ltr.get("reply", {})

		var show_reply := func() -> void:
			var r_layer := MarginContainer.new()
			r_layer.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
			r_layer.add_theme_constant_override("margin_bottom", 48)
			r_layer.grow_vertical = Control.GROW_DIRECTION_BEGIN
			r_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var rc_center := HBoxContainer.new()
			rc_center.alignment = BoxContainer.ALIGNMENT_CENTER
			var r_card := Uw2DialogCard.new()
			var rc_w := minf(vp_sz.x * 0.90, 560.0) if is_mob_land else 720.0
			r_card.custom_minimum_size = Vector2(rc_w, 104 if is_mob_land else 118)
			r_card.show_line(Uw2DialogCard.resolve_portrait_tex(art, int(rep.get("portrait", 130))), given, str(rep.get("text", "我！！")), true, false, true, false)
			rc_center.add_child(r_card)
			r_layer.add_child(rc_center)
			_stage.add_child(r_layer)
			reply_state["card"] = r_card
			_adv_sig_waiting = true
			_adv_token += 1
			_adv_done.connect(func() -> void: reply_state["done"] = true, CONNECT_ONE_SHOT)

		while y_pos > e_y and not bool(reply_state["done"]) and not _aborted and is_inside_tree():
			var dt := get_process_delta_time() * (3.0 if _is_fast_held() else 1.0)
			y_pos -= 28.0 * dt
			track.position.y = y_pos
			for ch in track.get_children():
				if ch is Control:
					var lc := ch as Control
					var top_y := y_pos + lc.position.y
					var bot_y := top_y + lc.size.y
					var a_top := clampf(bot_y / 48.0, 0.0, 1.0)
					var a_bot := clampf((v_h - top_y) / 48.0, 0.0, 1.0)
					lc.modulate.a = minf(a_top, a_bot)
			var prog := clampf((s_y - y_pos) / maxf(1.0, s_y - e_y), 0.0, 1.0)
			if not swapped and prog >= float(after_line) / float(maxi(1, lines.size())):
				swapped = true
				var tw_ev := create_tween()
				tw_ev.tween_property(img_b, "modulate:a", 1.0, 0.75)
			if reply_state["card"] == null and y_pos + last_line_bottom <= v_h * 0.88:
				since_last = maxf(0.0, since_last) + dt
				if since_last >= 2.5:
					show_reply.call()
			await get_tree().process_frame

		if _aborted:
			return
		if reply_state["card"] == null:
			show_reply.call()
		if not bool(reply_state["done"]):
			await _adv_done
		if _aborted:
			return
		await _fade(1.0, 0.5)
	else:
		var s_ed: Dictionary = ed.get("salvador", {})
		var tav: Dictionary = s_ed.get("tavern", {})
		await _show_location_card(str(tav.get("location", "在休达酒馆")))
		if _aborted:
			return
		if audio != null:
			audio.play_gaiden_song(11, true)
		_clear_stage()
		var bg_t := art.get_texture(art.background_url(str(tav.get("background", "ending_ceuta_tavern"))))
		if bg_t != null:
			var tr := TextureRect.new()
			tr.texture = bg_t
			tr.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
			tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
			_stage.add_child(tr)

		var layout_wrap := MarginContainer.new()
		layout_wrap.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		layout_wrap.add_theme_constant_override("margin_left", 48)
		layout_wrap.add_theme_constant_override("margin_right", 48)
		layout_wrap.add_theme_constant_override("margin_top", 44)
		layout_wrap.add_theme_constant_override("margin_bottom", 44)
		_stage.add_child(layout_wrap)

		var split := HBoxContainer.new()
		split.add_theme_constant_override("separation", 28)
		layout_wrap.add_child(split)

		var talk_col := Control.new()
		talk_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		talk_col.size_flags_vertical = Control.SIZE_EXPAND_FILL
		talk_col.size_flags_stretch_ratio = 1.15
		split.add_child(talk_col)

		var poster_wrap := CenterContainer.new()
		poster_wrap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		poster_wrap.size_flags_vertical = Control.SIZE_EXPAND_FILL
		poster_wrap.size_flags_stretch_ratio = 0.85
		split.add_child(poster_wrap)

		var wp: Dictionary = s_ed.get("wantedPoster", {})
		var pc: Dictionary = s_ed.get("posterCloseUp", {})
		var poster_frame := _make_gold_frame(420, 300)
		poster_frame.modulate.a = 0.0
		var poster_stack := Control.new()
		poster_stack.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		var p_img_a := TextureRect.new()
		p_img_a.texture = art.get_texture(art.event_url(0, int(wp.get("eventArt", 10))))
		p_img_a.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		p_img_a.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		p_img_a.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		var p_img_b := TextureRect.new()
		p_img_b.texture = art.get_texture(art.event_url(0, int(pc.get("eventArt", 11))))
		p_img_b.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		p_img_b.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		p_img_b.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		p_img_b.modulate.a = 0.0
		poster_stack.add_child(p_img_a)
		poster_stack.add_child(p_img_b)
		_gold_frame_add(poster_frame, poster_stack)
		poster_wrap.add_child(poster_frame)

		await _fade(0.0, 0.45)
		if code == 2:
			await _run_dialogue(talk_col, s_ed.get("tavernIntroduction", []), given, family, {"in_column": true})
		if _aborted:
			return
		var tw_p1 := create_tween()
		tw_p1.tween_property(poster_frame, "modulate:a", 1.0, 0.55)
		await _sleep_sec(0.5)
		await _run_dialogue(talk_col, wp.get("dialog", []), given, family, {"in_column": true})
		if _aborted:
			return
		var tw_p2 := create_tween()
		tw_p2.tween_property(p_img_b, "modulate:a", 1.0, 0.55)
		await _sleep_sec(0.55)
		await _run_dialogue(talk_col, pc.get("dialog", []), given, family, {"in_column": true})
		if _aborted:
			return
		await _fade(1.0, 0.5)

	# Final Gaiden KOEI Logo
	if audio != null:
		audio.fade_out(0.8)
	_clear_stage()
	var wbg := ColorRect.new()
	wbg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	wbg.color = Uw2Theme.TEXT_WHITE
	_stage.add_child(wbg)
	var logo_center := CenterContainer.new()
	logo_center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var vp_lg := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
	var lg_w := minf(460.0, minf(vp_lg.x * 0.62, (vp_lg.y * 0.56) * (460.0 / 220.0)))
	var logo_tr := TextureRect.new()
	logo_tr.texture = art.get_texture("res://assets/art/gaiden/backgrounds/end_logo.svg")
	logo_tr.custom_minimum_size = Vector2(roundf(lg_w), roundf(lg_w * 220.0 / 460.0))
	logo_tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	logo_tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	logo_center.add_child(logo_tr)
	_stage.add_child(logo_center)
	await _fade(0.0, 0.55)
	await _wait_advance(6.0)
	await _fade(1.0, 0.5)

func _play_uw2_ending(code: int, hero_id: int, given: String, family: String) -> void:
	var is_rank9 := code == int(Uw2Flags.EndingCode["RANK9"])
	var is_victory := is_rank9 or (code >= 0 and code <= 5)
	if not is_victory:
		await _play_bad_ending_card(bad_ending_key(code, false), given, family)
		return

	if _skip_btn != null:
		_skip_btn.visible = true
	var raw_scripts: Variant = Uw2Assets.load_json("res://assets/data/ending_scripts.json")
	if not (raw_scripts is Dictionary):
		await _play_bad_ending_card("retire", given, family)
		return
	var scripts: Dictionary = raw_scripts
	var heroes: Array = scripts.get("heroes", [])
	var eff_hero := hero_id if is_rank9 else code
	var h_script: Dictionary = heroes[clampi(eff_hero, 0, heroes.size() - 1)]
	var speakers: Array = scripts.get("speakers", [])
	var full_hero := ("%s·%s" % [given, family]) if not family.is_empty() else given
	var nation := int(game_state.hero_person().get("face", 0)) & int(Uw2Flags.PersonFace["NATION_MASK"])

	await _play_uw2_ending_act1(scripts, h_script, speakers, is_rank9, eff_hero, nation, given, family, full_hero)
	if _aborted:
		return
	if audio != null:
		audio.play_song(2, false, true)
	if not is_rank9:
		await _play_uw2_ending_act2_flashbacks(h_script)
		if _aborted:
			return
	await _play_uw2_ending_act3_finale(scripts, h_script, eff_hero)
	if _aborted:
		return
	await _play_uw2_ending_act4_copyright()

func _play_uw2_ending_act1(scripts: Dictionary, h_script: Dictionary, speakers: Array, is_rank9: bool, eff_hero: int, nation: int, given: String, family: String, full_hero: String) -> void:
	var resolve_speaker := func(face_id: int) -> Dictionary:
		var sp_e: Dictionary = speakers[face_id] if face_id >= 0 and face_id < speakers.size() else {}
		var sp_n := str(sp_e.get("name", full_hero))
		if sp_n == "{hero}":
			sp_n = full_hero
		var pid := int(sp_e.get("portrait", eff_hero))
		return {"name": sp_n, "portraitUrl": art.portrait_url(pid)}

	# ---- Act 1: Prologue Dialogue + Summary Card (BGM 1) ----
	if audio != null:
		audio.play_song(1, false, true)
	_clear_stage()
	var bg56 := _ending_tex(56)
	if bg56 != null:
		var tr := TextureRect.new()
		tr.texture = bg56
		tr.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		_stage.add_child(tr)
	_stage.add_child(_make_radial_bg(Color(0.024, 0.039, 0.071, 0.25), Color(0.024, 0.039, 0.071, 0.72), Vector2(0.5, 0.48), 0.75))
	_fade_rect.color.a = 1.0
	await _fade(0.0, 0.45)

	var dlgs: Array = []
	if is_rank9:
		var r9: Dictionary = scripts.get("rank9", {})
		var monarch_face := nation + 6
		for item in r9.get("lines", []):
			var ln: Dictionary = item
			var face_id := monarch_face if str(ln.get("speaker", "")) == "monarch" else eff_hero
			var sp: Dictionary = resolve_speaker.call(face_id)
			dlgs.append({
				"pos": str(ln.get("pos", "bottom")),
				"portraitUrl": str(sp["portraitUrl"]),
				"speaker": str(sp["name"]),
				"text": str(ln.get("text", "")),
			})
	else:
		for item in h_script.get("prologue", []):
			var ln: Dictionary = item
			if str(ln.get("kind", "")) == "close":
				dlgs.append({"closeAll": true})
				continue
			var sp: Dictionary = resolve_speaker.call(int(ln.get("speakerId", eff_hero)))
			dlgs.append({
				"pos": str(ln.get("position", "bottom")),
				"portraitUrl": str(sp["portraitUrl"]),
				"speaker": str(sp["name"]),
				"text": str(ln.get("text", "")),
			})
	if not dlgs.is_empty():
		await _run_dialogue(_stage, dlgs, given, family)

	if not _aborted:
		var summary_d: Dictionary = h_script.get("summary", {})
		var fin_pic: Dictionary = summary_d.get("rank9Art", {}) if (is_rank9 and summary_d.has("rank9Art")) else summary_d.get("art", {})
		var fin_url := art.event_url(int(fin_pic.get("eventPack", 0)), int(fin_pic.get("picId", 0))) if not fin_pic.is_empty() else ""
		var raw_fin_txt := str(scripts.get("rank9", {}).get("finalText", "")) if is_rank9 else str(summary_d.get("text", ""))
		var fin_text := _tpl(raw_fin_txt, given, family)

		var sum_center := CenterContainer.new()
		sum_center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		_stage.add_child(sum_center)

		var vp_sum := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
		var sum_w := minf(560.0, maxf(300.0, vp_sum.x - 48.0))
		var sum_card := PanelContainer.new()
		sum_card.custom_minimum_size = Vector2(sum_w, 0)
		sum_card.theme_type_variation = &"EndingSummaryCard"
		sum_center.add_child(sum_card)

		var sv := VBoxContainer.new()
		sv.add_theme_constant_override("separation", 10 if vp_sum.y <= 500.0 else 16)
		sum_card.add_child(sv)

		if not fin_url.is_empty():
			var fin_tex := art.get_texture(fin_url)
			if fin_tex != null:
				var ac := CenterContainer.new()
				var af_h := minf(257.0, maxf(130.0, vp_sum.y * 0.44))
				var af_w := minf(360.0, minf(sum_w - 48.0, af_h * 360.0 / 257.0))
				var af := _make_gold_frame(roundf(af_w), roundf(af_w * 257.0 / 360.0), 5, false)
				var aimg := TextureRect.new()
				aimg.texture = fin_tex
				aimg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
				aimg.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
				aimg.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
				_gold_frame_add(af, aimg)
				ac.add_child(af)
				sv.add_child(ac)

		var stxt := Label.new()
		stxt.text = fin_text
		stxt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		stxt.add_theme_font_size_override("font_size", 18)
		stxt.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		stxt.add_theme_constant_override("line_spacing", 8)
		sv.add_child(stxt)

		var pr_row := HBoxContainer.new()
		pr_row.alignment = BoxContainer.ALIGNMENT_END
		pr_row.add_child(_make_prompt_lbl())
		sv.add_child(pr_row)

		await _wait_advance()

	if _aborted:
		return
	if audio != null:
		audio.fade_out(0.6)
	await _fade(1.0, 0.5)
	_clear_stage()

func _play_uw2_ending_act2_flashbacks(h_script: Dictionary) -> void:
	if true:
		var bg07 := _ending_tex(7)
		if bg07 != null:
			var tr2 := TextureRect.new()
			tr2.texture = bg07
			tr2.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
			tr2.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
			tr2.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
			tr2.modulate = Color(0.45, 0.45, 0.50, 1.0)
			_stage.add_child(tr2)

		var lantern := _make_radial_bg(Color(1.0, 0.776, 0.376, 0.36), Color(0, 0, 0, 0), Vector2(0.84, 0.14), 0.56)
		_stage.add_child(lantern)
		_lantern_node = lantern
		_start_lantern_tween(lantern)

		var fb_center := CenterContainer.new()
		fb_center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		_stage.add_child(fb_center)

		var vp_fb := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
		var fb_safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
		var fb_avail_w := maxf(320.0, vp_fb.x - float(fb_safe["left"]) - float(fb_safe["right"]) - 40.0)
		var fb_row_w := minf(1060.0, fb_avail_w)
		var fb_sep := 16 if fb_row_w < 920.0 else 28
		var fb_art_h := minf(380.0, maxf(160.0, vp_fb.y - 48.0))
		var fb_art_w := minf(532.0, minf(fb_row_w * 0.48, fb_art_h * 532.0 / 380.0))
		fb_art_h = roundf(fb_art_w * 380.0 / 532.0)
		var fb_row := HBoxContainer.new()
		fb_row.custom_minimum_size = Vector2(fb_row_w, 0)
		fb_row.add_theme_constant_override("separation", fb_sep)
		fb_row.alignment = BoxContainer.ALIGNMENT_CENTER
		fb_center.add_child(fb_row)

		var fb_art_frame := _make_gold_frame(roundf(fb_art_w), fb_art_h)
		var fb_img := TextureRect.new()
		fb_img.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		fb_img.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		fb_img.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		_gold_frame_add(fb_art_frame, fb_img)
		fb_row.add_child(fb_art_frame)

		var fb_text_panel := PanelContainer.new()
		fb_text_panel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		fb_text_panel.custom_minimum_size = Vector2(minf(460.0, maxf(220.0, fb_row_w - fb_art_w - float(fb_sep))), minf(280.0, maxf(160.0, vp_fb.y - 64.0)))
		fb_text_panel.theme_type_variation = &"EndingFlashbackCard"
		fb_row.add_child(fb_text_panel)

		var fb_tv := VBoxContainer.new()
		fb_tv.alignment = BoxContainer.ALIGNMENT_CENTER
		fb_tv.size_flags_vertical = Control.SIZE_EXPAND_FILL
		fb_text_panel.add_child(fb_tv)

		var fb_lbl := Label.new()
		fb_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		fb_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
		fb_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		fb_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		fb_lbl.add_theme_font_size_override("font_size", 19)
		fb_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		fb_lbl.add_theme_constant_override("line_spacing", 10)
		fb_tv.add_child(fb_lbl)

		var fb_pr_row := HBoxContainer.new()
		fb_pr_row.alignment = BoxContainer.ALIGNMENT_END
		var fb_prompt := _make_prompt_lbl()
		fb_prompt.modulate.a = 0.0
		fb_pr_row.add_child(fb_prompt)
		fb_tv.add_child(fb_pr_row)

		await _fade(0.0, 0.5)
		for seg in h_script.get("flashbacks", []):
			if _aborted:
				break
			var sg: Dictionary = seg
			var ev_tex := art.get_texture(art.event_url(int(sg.get("eventPack", 0)), int(sg.get("picId", 0))))
			if ev_tex != null:
				fb_img.texture = ev_tex
				fb_img.modulate.a = 0.0
				fb_img.pivot_offset = fb_img.size * 0.5
				fb_img.scale = Vector2(1.04, 1.04)
				var base_img_y := fb_img.position.y
				fb_img.position.y = base_img_y + 18.0
				var tw_rev := create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
				tw_rev.tween_property(fb_img, "modulate:a", 1.0, 0.75)
				tw_rev.tween_property(fb_img, "scale", Vector2.ONE, 0.85)
				tw_rev.tween_property(fb_img, "position:y", base_img_y, 0.85)
			var full_txt := "\n".join(sg.get("lines", []))
			fb_lbl.text = ""
			fb_prompt.modulate.a = 0.0
			var char_idx := 0
			var accum := 0.0
			var clicked_early := [false]
			_adv_sig_waiting = true
			_adv_token += 1
			var tok_fb := _adv_token
			_adv_done.connect(func() -> void:
				if _adv_reason == "next":
					clicked_early[0] = true
			, CONNECT_ONE_SHOT)
			while char_idx < full_txt.length() and not clicked_early[0] and not _aborted and is_inside_tree():
				var dt := get_process_delta_time() * (3.0 if _is_fast_held() else 1.0)
				accum += dt
				while accum >= 0.048 and char_idx < full_txt.length():
					accum -= 0.048
					char_idx += 1
				fb_lbl.text = full_txt.substr(0, char_idx)
				await get_tree().process_frame
			if _adv_sig_waiting and _adv_token == tok_fb:
				_adv_sig_waiting = false
			fb_lbl.text = full_txt
			fb_prompt.modulate.a = 1.0
			if not _aborted and not clicked_early[0]:
				await _wait_advance(2.4)
		if _aborted:
			return
		await _fade(1.0, 0.48)
		_clear_stage()

func _play_uw2_ending_act3_finale(scripts: Dictionary, h_script: Dictionary, eff_hero: int) -> void:
	var fin_d: Dictionary = h_script.get("finale", {})
	_stage.add_child(_make_radial_bg(Uw2Theme.INK_DARK, Uw2Theme.STAGE_BLACK, Vector2(0.28, 0.5), 0.72))

	var vp_a3 := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
	var mob_a3 := (Uw2Theme.is_mobile_os() or vp_a3.y <= 520.0) and vp_a3.x > vp_a3.y
	var act3_pad := MarginContainer.new()
	act3_pad.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	act3_pad.add_theme_constant_override("margin_top", 14 if mob_a3 else 36)
	act3_pad.add_theme_constant_override("margin_bottom", 14 if mob_a3 else 36)
	act3_pad.add_theme_constant_override("margin_left", 20 if mob_a3 else 40)
	act3_pad.add_theme_constant_override("margin_right", 20 if mob_a3 else 40)
	_stage.add_child(act3_pad)

	var act3_hb := HBoxContainer.new()
	act3_hb.add_theme_constant_override("separation", 18 if mob_a3 else 32)
	act3_pad.add_child(act3_hb)

	var left_pane := CenterContainer.new()
	left_pane.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_pane.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left_pane.size_flags_stretch_ratio = 1.05
	act3_hb.add_child(left_pane)

	var is_tall := eff_hero == 3
	var hf_w := (minf(210.0, vp_a3.x * 0.30) if is_tall else minf(320.0, vp_a3.x * 0.42)) if mob_a3 else (410.0 if is_tall else 560.0)
	var hf_h := (roundf(hf_w * 518.0 / 410.0) if is_tall else roundf(hf_w * 438.0 / 560.0)) if mob_a3 else (518.0 if is_tall else 438.0)
	var hero_frame := _make_gold_frame(hf_w, hf_h)
	var hero_stack := Control.new()
	hero_stack.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var h_img_a := TextureRect.new()
	h_img_a.texture = _ending_tex(int(fin_d.get("artId", 8)))
	h_img_a.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	h_img_a.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	h_img_a.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	var h_img_b := TextureRect.new()
	if fin_d.get("poseArtId", null) != null:
		h_img_b.texture = _ending_tex(int(fin_d["poseArtId"]))
	h_img_b.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	h_img_b.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	h_img_b.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	h_img_b.modulate.a = 0.0
	hero_stack.add_child(h_img_a)
	hero_stack.add_child(h_img_b)
	_gold_frame_add(hero_frame, hero_stack)
	left_pane.add_child(hero_frame)

	var right_outer := CenterContainer.new()
	right_outer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_outer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_outer.size_flags_stretch_ratio = 0.95
	act3_hb.add_child(right_outer)

	var right_box := Control.new()
	right_box.custom_minimum_size = Vector2(maxf(260.0, vp_a3.x * 0.44), maxf(240.0, vp_a3.y - 32.0)) if mob_a3 else Vector2(460, 620)
	right_outer.add_child(right_box)

	var r_v := VBoxContainer.new()
	r_v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	r_v.alignment = BoxContainer.ALIGNMENT_CENTER
	r_v.add_theme_constant_override("separation", 10 if mob_a3 else 22)
	right_box.add_child(r_v)

	var vig_center := CenterContainer.new()
	var vig_w := minf(220.0, vp_a3.x * 0.34) if mob_a3 else 400.0
	var vig_frame := _make_gold_frame(vig_w, roundf(vig_w * 286.0 / 400.0))
	var vig_stack := Control.new()
	vig_stack.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var v_img_a := TextureRect.new()
	v_img_a.texture = _ending_tex(0)
	v_img_a.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	v_img_a.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	v_img_a.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	var v_img_b := TextureRect.new()
	v_img_b.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	v_img_b.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	v_img_b.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	v_img_b.modulate.a = 0.0
	vig_stack.add_child(v_img_a)
	vig_stack.add_child(v_img_b)
	_gold_frame_add(vig_frame, vig_stack)
	vig_center.add_child(vig_frame)
	r_v.add_child(vig_center)

	var scroll_vp := Control.new()
	scroll_vp.clip_contents = true
	scroll_vp.custom_minimum_size = Vector2(0, 120) if mob_a3 else Vector2(440, 260)
	scroll_vp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	scroll_vp.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var scroll_track := VBoxContainer.new()
	scroll_track.anchor_left = 0.0; scroll_track.anchor_right = 1.0
	scroll_track.offset_left = 8; scroll_track.offset_right = -8
	scroll_track.add_theme_constant_override("separation", 18)
	for eline in scripts.get("epilogueLines", []):
		var lbl := Label.new()
		lbl.text = str(eline)
		lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		lbl.add_theme_font_size_override("font_size", 17)
		lbl.add_theme_constant_override("line_spacing", 8)
		lbl.add_theme_color_override("font_color", Uw2Theme.PARCHMENT_BG)
		lbl.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.85))
		lbl.add_theme_constant_override("shadow_offset_y", 2)
		scroll_track.add_child(lbl)
	scroll_vp.add_child(scroll_track)
	r_v.add_child(scroll_vp)

	var fin_svg := TextureRect.new()
	fin_svg.texture = art.get_texture("res://assets/art/ending/end_fin.svg")
	fin_svg.anchor_left = 0.5; fin_svg.anchor_right = 0.5
	fin_svg.anchor_top = 0.72; fin_svg.anchor_bottom = 0.72
	fin_svg.offset_left = -110; fin_svg.offset_right = 110
	fin_svg.offset_top = -38; fin_svg.offset_bottom = 38
	fin_svg.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	fin_svg.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	fin_svg.modulate.a = 0.0
	fin_svg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	right_box.add_child(fin_svg)

	scroll_track.position.y = 1200.0
	await _fade(0.0, 0.5)
	if is_inside_tree():
		await get_tree().process_frame

	var view_h := maxf(180.0, scroll_vp.size.y)
	var total_h := maxf(400.0, maxf(scroll_track.size.y, scroll_track.get_combined_minimum_size().y))
	var start_y := view_h
	var end_y := -total_h - 20.0
	var cur_y := start_y
	var cur_vig := 0

	while cur_y > end_y and not _aborted and is_inside_tree():
		var dt := get_process_delta_time() * (3.0 if _is_fast_held() else 1.0)
		cur_y -= 26.0 * dt
		scroll_track.position.y = cur_y
		for ch in scroll_track.get_children():
			if ch is Control:
				var lc := ch as Control
				var top_y := cur_y + lc.position.y
				var bot_y := top_y + lc.size.y
				var a_top := clampf(bot_y / 48.0, 0.0, 1.0)
				var a_bot := clampf((view_h - top_y) / 48.0, 0.0, 1.0)
				lc.modulate.a = minf(a_top, a_bot)
		var prog := clampf((start_y - cur_y) / maxf(1.0, start_y - end_y), 0.0, 1.0)
		var target_vig := mini(5, int(floorf(prog * 6.0)))
		if target_vig != cur_vig:
			cur_vig = target_vig
			var next_tex := _ending_tex(cur_vig)
			if next_tex != null:
				v_img_b.texture = next_tex
				v_img_b.modulate.a = 0.0
				var tw_v := create_tween()
				tw_v.tween_property(v_img_b, "modulate:a", 1.0, 0.55)
				tw_v.finished.connect(func() -> void:
					if is_instance_valid(v_img_a) and is_instance_valid(v_img_b):
						v_img_a.texture = next_tex
						v_img_b.modulate.a = 0.0
				)
		await get_tree().process_frame

	if _aborted:
		return

	if fin_d.get("poseArtId", null) != null and h_img_b.texture != null:
		var tw_h := create_tween()
		tw_h.tween_property(h_img_b, "modulate:a", 1.0, 0.75)
	if is_instance_valid(hero_frame):
		var hsb_orig: StyleBoxFlat = hero_frame.get_theme_stylebox("panel") as StyleBoxFlat
		if hsb_orig != null:
			var hsb := hsb_orig.duplicate() as StyleBoxFlat
			hero_frame.add_theme_stylebox_override("panel", hsb)
			var tw_glow := create_tween().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
			tw_glow.tween_method(func(p: float) -> void:
				hsb.shadow_size = int(roundf(lerpf(12.0, 26.0, p)))
				hsb.shadow_color = Color(0.92, 0.76, 0.42, lerpf(0.28, 0.58, p))
				hsb.border_color = Uw2Theme.GOLD_MID.lerp(Uw2Theme.TEXT_GOLD_SOFT, p)
			, 0.0, 1.0, 1.1)
	var end06 := _ending_tex(6)
	if end06 != null:
		v_img_b.texture = end06
		v_img_b.modulate.a = 0.0
		var tw_e6 := create_tween()
		tw_e6.tween_property(v_img_b, "modulate:a", 1.0, 0.75)
	await _sleep_sec(0.7)
	if not _aborted and is_instance_valid(fin_svg):
		fin_svg.pivot_offset = fin_svg.size * 0.5
		fin_svg.scale = Vector2(0.92, 0.92)
		var tw_fin := create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		tw_fin.tween_property(fin_svg, "modulate:a", 1.0, 1.0)
		tw_fin.tween_property(fin_svg, "scale", Vector2.ONE, 1.0)
	await _wait_advance(4.2)
	if _aborted:
		return
	if audio != null:
		audio.fade_out(0.8)
	await _fade(1.0, 0.75)
	_clear_stage()

func _play_uw2_ending_act4_copyright() -> void:
	var act4_bg := ColorRect.new()
	act4_bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	act4_bg.color = Uw2Theme.STAGE_BLACK
	_stage.add_child(act4_bg)
	var act4_c := CenterContainer.new()
	act4_c.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var act4_v := VBoxContainer.new()
	act4_v.alignment = BoxContainer.ALIGNMENT_CENTER
	act4_v.add_theme_constant_override("separation", 24)
	var vp_a4 := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
	var kw4 := minf(300.0, vp_a4.x * 0.50)
	var cw4 := minf(380.0, vp_a4.x - 40.0)
	var k_tr := TextureRect.new()
	k_tr.texture = art.get_texture("res://assets/art/opening/s00_koei.svg")
	k_tr.custom_minimum_size = Vector2(roundf(kw4), roundf(kw4 * 0.5))
	k_tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	k_tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	var c_tr := TextureRect.new()
	c_tr.texture = art.get_texture("res://assets/art/ending/end_copyright.svg")
	c_tr.custom_minimum_size = Vector2(roundf(cw4), roundf(cw4 * 38.0 / 380.0))
	c_tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	c_tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	act4_v.add_child(k_tr)
	act4_v.add_child(c_tr)
	act4_c.add_child(act4_v)
	_stage.add_child(act4_c)
	await _fade(0.0, 0.65)
	await _wait_advance(6.0)
	await _fade(1.0, 0.5)
