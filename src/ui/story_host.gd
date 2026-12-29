class_name Uw2StoryHost
extends Control
## Visual host for Uw2StoryRunner & port prompts: dual top/bottom talk cards, event CGs, blackout captions, menus & yes/no.

signal wait_key_done
signal menu_selected(idx: int)
signal yesno_selected(ans: bool)
signal theater_pause_done
signal hud_lock_changed(locked: bool)

var game_state: Uw2GameState
var art: Uw2ArtRegistry
var audio: Uw2AudioManager

var port_scene: Uw2PortScene
var story_fallback_art_url: String = ""
var story_fallback_speaker: String = ""
var last_duel_health: int = 100
var on_run_duel: Callable = Callable()
var on_launch_sea_fortress_battle: Callable = Callable()
var on_trigger_ending: Callable = Callable()
var on_run_gaiden_algiers_voyage: Callable = Callable()
var on_refresh_panels: Callable = Callable()
var on_resume_fleet: Callable = Callable()
var on_recalc_fleet_strength: Callable = Callable()
var on_gaiden_harbor_check: Callable = Callable()

func set_gaiden_harbor_check(v: bool) -> void:
	if on_gaiden_harbor_check.is_valid():
		on_gaiden_harbor_check.call(v)
var _active_choice_btns: Array[Button] = []
var _active_choice_mode: String = "" # "" | "yesno" | "menu"
var _active_choice_idx: int = 0

var _fade_rect: ColorRect
var _click_shield: Control
var _wait_down_btn: int = 0
var _stage_bg_wrap: CenterContainer
var _stage_bg_img: TextureRect
var _cg_wrap: CenterContainer
var _cg_img: TextureRect
var _caption_lbl: Label
var _align_bot: MarginContainer
var _talk_stack: VBoxContainer

var _panes: Dictionary = {} # "top" / "bottom" -> Dictionary
var _cur_win: int = -1
var _picture_parent: int = -1
var _waiting_continue: bool = false
var _waiting_theater: bool = false
var _wait_arm_frame: int = -1
var _hold_advance_time: float = 0.0
var _hold_advance_cd: float = 0.0
var _composed_style_cache: Dictionary = {}

const HOLD_INITIAL_DELAY := 0.32
const HOLD_REPEAT_INTERVAL := 0.065

func setup(p_state: Uw2GameState, p_art: Uw2ArtRegistry, p_audio: Uw2AudioManager, p_port_scene: Uw2PortScene = null) -> void:
	game_state = p_state
	art = p_art
	audio = p_audio
	port_scene = p_port_scene

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE

	_fade_rect = ColorRect.new()
	_fade_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_fade_rect.color = Color(0, 0, 0, 1)
	_fade_rect.visible = false
	_fade_rect.mouse_filter = Control.MOUSE_FILTER_STOP
	_fade_rect.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton and not ev.pressed and (ev.button_index == MOUSE_BUTTON_LEFT or ev.button_index == MOUSE_BUTTON_RIGHT):
			if _try_advance_wait(true):
				_fade_rect.accept_event()
	)
	add_child(_fade_rect)

	_stage_bg_wrap = CenterContainer.new()
	_stage_bg_wrap.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	_stage_bg_wrap.offset_top = 64
	_stage_bg_wrap.visible = false
	_stage_bg_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var bg_f := Uw2Theme.make_framed_image(null, Vector2(408, 336), 0, 2, Uw2Theme.GOLD_MID, Uw2Theme.STAGE_BACKDROP, TextureRect.STRETCH_KEEP_ASPECT_CENTERED, 0, true)
	_stage_bg_img = bg_f["img"]
	_stage_bg_wrap.add_child(bg_f["frame"])
	add_child(_stage_bg_wrap)

	# 对应网页原版.uw2-event-cg-overlay：固定在 left:50% top:38%，不随下方对话框自适应挤压
	_cg_wrap = CenterContainer.new()
	_cg_wrap.anchor_left = 0.5
	_cg_wrap.anchor_right = 0.5
	_cg_wrap.anchor_top = 0.38
	_cg_wrap.anchor_bottom = 0.38
	_cg_wrap.offset_left = 0.0
	_cg_wrap.offset_right = 0.0
	_cg_wrap.offset_top = 0.0
	_cg_wrap.offset_bottom = 0.0
	_cg_wrap.grow_horizontal = Control.GROW_DIRECTION_BOTH
	_cg_wrap.grow_vertical = Control.GROW_DIRECTION_BOTH
	_cg_wrap.visible = false
	_cg_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var cg_f := Uw2Theme.make_framed_image(null, Vector2(420, 274), 0, 2, Uw2Theme.CG_BORDER_GOLD, Uw2Theme.CG_BG_DARK, TextureRect.STRETCH_SCALE, 0, true, 26.0, 10.0, Uw2Theme.CG_SHADOW)
	_cg_img = cg_f["img"]
	_cg_wrap.add_child(cg_f["frame"])
	add_child(_cg_wrap)

	_caption_lbl = Label.new()
	_caption_lbl.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	_caption_lbl.offset_top = 220
	_caption_lbl.offset_left = 180
	_caption_lbl.offset_right = -180
	_caption_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_caption_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_caption_lbl.add_theme_font_override("font", Uw2Theme.build_spaced_font(false, true, 2))
	_caption_lbl.add_theme_font_size_override("font_size", 26)
	_caption_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
	_caption_lbl.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.85))
	_caption_lbl.add_theme_constant_override("shadow_offset_y", 2)
	_caption_lbl.visible = false
	add_child(_caption_lbl)

	_click_shield = Control.new()
	_click_shield.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_click_shield.mouse_filter = Control.MOUSE_FILTER_STOP
	_click_shield.visible = false
	_click_shield.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton and (ev.button_index == MOUSE_BUTTON_LEFT or ev.button_index == MOUSE_BUTTON_RIGHT):
			if ev.pressed:
				_wait_down_btn = int(ev.button_index)
				_click_shield.accept_event()
				return
			var matched: bool = (_wait_down_btn == int(ev.button_index))
			_wait_down_btn = 0
			if not matched:
				# Swallow stray release from a touch/D-pad hold that began before the dialog opened.
				_click_shield.accept_event()
				return
			if _active_choice_mode == "yesno":
				if ev.button_index == MOUSE_BUTTON_RIGHT:
					_active_choice_mode = ""
					_sync_click_shield()
					yesno_selected.emit(false)
					_click_shield.accept_event()
			elif _try_advance_wait(true):
				_click_shield.accept_event()
	)
	add_child(_click_shield)

	_align_bot = MarginContainer.new()
	_align_bot.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_align_bot.add_theme_constant_override("margin_left", 16)
	_align_bot.add_theme_constant_override("margin_right", 16)
	_align_bot.add_theme_constant_override("margin_bottom", 68)
	_align_bot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_align_bot)

	_talk_stack = VBoxContainer.new()
	_talk_stack.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_talk_stack.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_talk_stack.alignment = BoxContainer.ALIGNMENT_END
	_talk_stack.add_theme_constant_override("separation", 10)
	_talk_stack.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_align_bot.add_child(_talk_stack)
	resized.connect(_sync_bottom_margin)
	call_deferred("_sync_bottom_margin")

func _sync_bottom_margin() -> void:
	if _align_bot == null:
		return
	var at_sea := game_state != null and game_state.get_global("port", null) == null
	var vp_w := size.x if size.x > 100.0 else (get_viewport_rect().size.x if is_inside_tree() else 1280.0)
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var lay := Uw2DialogCard.compute_responsive_layout(vp_w, safe)
	var is_compact: bool = bool(lay["is_compact"])
	_align_bot.add_theme_constant_override("margin_left", int(lay["margin_left"]))
	_align_bot.add_theme_constant_override("margin_right", int(lay["margin_right"]))
	var base_b := (46.0 if is_compact else 68.0) if not at_sea else (86.0 if is_compact else 108.0)
	_align_bot.add_theme_constant_override("margin_bottom", int(roundf(base_b + float(lay["safe_bottom"]))))

func _sync_click_shield() -> void:
	_wait_down_btn = 0
	if _click_shield != null:
		_click_shield.visible = ((_waiting_continue or _waiting_theater) and _active_choice_mode.is_empty()) or _active_choice_mode == "yesno"

func is_locked() -> bool:
	return (_fade_rect.visible and _fade_rect.mouse_filter == Control.MOUSE_FILTER_STOP) or _cg_wrap.visible or _caption_lbl.visible or not _panes.is_empty()

func _emit_lock() -> void:
	hud_lock_changed.emit(is_locked())

func _preferred_slot(w: int) -> String:
	return "bottom" if w == 2 else "top"

func _pane_by_win(w: int) -> Dictionary:
	for slot in ["top", "bottom"]:
		if _panes.has(slot):
			var p: Dictionary = _panes[slot]
			if int(p["win"]) == w:
				return p
	return {}

func _ensure_pane(w: int) -> Dictionary:
	var matched := _pane_by_win(w)
	if not matched.is_empty():
		return matched
	var pref := _preferred_slot(w)
	var alt := "bottom" if pref == "top" else "top"
	var slot := pref if not _panes.has(pref) else (alt if not _panes.has(alt) else pref)
	if _panes.has(slot):
		var ex: Dictionary = _panes[slot]
		ex["win"] = w
		ex["faceId"] = -1
		ex["speaker"] = ""
		ex["buffer"] = ""
		ex["pendingClear"] = false
		var ex_card: Uw2DialogCard = ex["card"]
		ex_card.set_text("")
		ex_card.set_speaker("")
		ex_card.set_portrait(null, false)
		return ex
	var card := Uw2DialogCard.new()
	card.clicked.connect(func() -> void:
		_try_advance_wait(true)
	)
	_talk_stack.add_child(card)
	if slot == "top" and _panes.has("bottom"):
		_talk_stack.move_child(card, 0)
	var pane := {
		"slot": slot,
		"win": w,
		"card": card,
		"faceId": -1,
		"speaker": "",
		"buffer": "",
		"pendingClear": false,
	}
	_panes[slot] = pane
	_emit_lock()
	return pane

func _active_pane() -> Dictionary:
	var w := _cur_win if _cur_win >= 0 else 0
	return _ensure_pane(w)

func _sync_active_visuals() -> void:
	var has_top := _panes.has("top")
	var has_bot := _panes.has("bottom")
	var active_slot := ""
	if _cur_win >= 0:
		var mp := _pane_by_win(_cur_win)
		active_slot = str(mp.get("slot", _preferred_slot(_cur_win)))
	elif has_bot:
		active_slot = "bottom"
	elif has_top:
		active_slot = "top"
	var dual := has_top and has_bot
	for slot in ["top", "bottom"]:
		if not _panes.has(slot):
			continue
		var p: Dictionary = _panes[slot]
		var card: Uw2DialogCard = p["card"]
		card.set_active_dim((not dual) or slot == active_slot)

func _resolve_composed_style(face_id: int) -> int:
	if _composed_style_cache.has(face_id):
		return int(_composed_style_cache[face_id])
	var pid: Variant = game_state.get_global("port", null)
	var style := 0
	if pid != null and int(pid) < 100:
		var pr: Dictionary = game_state.get_port(int(pid))
		style = (int(pr.get("region", 0)) & int(Uw2Flags.PortRegion["OWNER_MASK"])) % 7
	else:
		style = ((face_id & 0x3F) + ((face_id >> 8) & 0x3F)) % 7
	_composed_style_cache[face_id] = style
	return style

func _sync_portrait(pane: Dictionary, face_id: int) -> void:
	pane["faceId"] = face_id
	var card: Uw2DialogCard = pane["card"]
	if face_id >= 0 and face_id != 0xFF and face_id != 0xFFFF and (face_id & int(Uw2Flags.Portrait["COMPOSED"])) != 0:
		var style := _resolve_composed_style(face_id)
		var tex := art.get_composed_portrait_texture(style, face_id)
		card.set_portrait(tex, false)
		return
	if face_id >= 0 and face_id < 256:
		var url := art.portrait_url(face_id)
		if not url.is_empty():
			card.set_portrait(art.get_texture(url), false)
			return
	if not story_fallback_art_url.is_empty():
		card.set_portrait(art.get_texture(story_fallback_art_url), true)
		return
	card.set_portrait(null, false)

func _refresh_speaker(pane: Dictionary, extracted_tag: String = "") -> void:
	if int(pane["win"]) == 3 and int(pane["faceId"]) < 0 and extracted_tag.is_empty() and str(pane["speaker"]).is_empty():
		(pane["card"] as Uw2DialogCard).set_speaker("")
		return
	var sp := Uw2SpeakerNames.resolve_unified_speaker(
		game_state,
		int(pane["faceId"]) if int(pane["faceId"]) >= 0 else -1,
		extracted_tag,
		str(pane["speaker"]),
		story_fallback_speaker
	)
	if not extracted_tag.is_empty():
		pane["speaker"] = sp
	(pane["card"] as Uw2DialogCard).set_speaker(sp)

func open_window(w: int) -> void:
	if w == 3:
		_picture_parent = _cur_win
		_cur_win = 3
		return
	_sync_bottom_margin()
	var p := _ensure_pane(w)
	p["faceId"] = -1
	p["speaker"] = ""
	p["buffer"] = ""
	p["pendingClear"] = false
	(p["card"] as Uw2DialogCard).set_text("")
	_cur_win = w
	_sync_portrait(p, -1)
	_refresh_speaker(p)
	_sync_active_visuals()

func close_window(w: int) -> void:
	var restore_parent := -1
	if w == 3:
		restore_parent = _picture_parent
		_picture_parent = -1
		_cg_wrap.visible = false
		_cg_img.texture = null
	var p := _pane_by_win(w)
	if not p.is_empty():
		var old_card: Uw2DialogCard = p["card"]
		if old_card.get_parent() == _talk_stack:
			_talk_stack.remove_child(old_card)
		old_card.queue_free()
		_panes.erase(p["slot"])
	if restore_parent >= 0 and restore_parent != 3 and not _pane_by_win(restore_parent).is_empty():
		_cur_win = restore_parent
	elif _cur_win == w:
		_cur_win = int(_panes["bottom"]["win"]) if _panes.has("bottom") else (int(_panes["top"]["win"]) if _panes.has("top") else -1)
	if _panes.is_empty():
		_cur_win = -1
	else:
		_sync_active_visuals()
	_emit_lock()

func close_all_pictures() -> void:
	_cg_wrap.visible = false
	_cg_img.texture = null
	_emit_lock()

func clear_window_text(w: int) -> void:
	var p := _pane_by_win(w)
	if not p.is_empty():
		p["pendingClear"] = true

func select_window(w: int) -> void:
	if w == 3:
		return
	var p := _ensure_pane(w)
	p["pendingClear"] = true
	_cur_win = w
	_sync_portrait(p, int(p["faceId"]))
	_refresh_speaker(p)
	_sync_active_visuals()

func draw_face(face_id: int, w: int) -> void:
	if w == 3:
		return
	var p := _ensure_pane(w)
	_cur_win = w
	if int(p["faceId"]) != face_id:
		p["speaker"] = ""
	_sync_portrait(p, face_id)
	_refresh_speaker(p)
	_sync_active_visuals()

func show_text(raw: String) -> void:
	_sync_bottom_margin()
	var p := _active_pane()
	var s := raw.strip_edges()
	if s.is_empty():
		return
	if bool(p["pendingClear"]):
		p["buffer"] = ""
		p["pendingClear"] = false
	if str(p["buffer"]).is_empty():
		var res := Uw2SpeakerNames.extract_leading_speaker_tag(s)
		var tag := str(res.get("speaker", ""))
		_refresh_speaker(p, tag)
		var body := str(res.get("body", "")).strip_edges()
		if body.is_empty():
			(p["card"] as Uw2DialogCard).set_text("")
			_sync_active_visuals()
			return
		p["buffer"] = body
	else:
		p["buffer"] = str(p["buffer"]) + "\n" + s
	(p["card"] as Uw2DialogCard).set_text(str(p["buffer"]))
	_sync_active_visuals()

func _try_advance_wait(guard_same_frame: bool) -> bool:
	if guard_same_frame and Engine.get_process_frames() <= _wait_arm_frame:
		return false
	if _waiting_theater:
		_waiting_theater = false
		_sync_click_shield()
		theater_pause_done.emit()
		return true
	if _waiting_continue:
		_waiting_continue = false
		_sync_click_shield()
		wait_key_done.emit()
		return true
	return false

func _show_cg_texture(tex: Texture2D) -> void:
	_cg_img.texture = tex
	if tex != null:
		var ts := tex.get_size()
		if ts.x > 0.0 and ts.y > 0.0:
			var max_w := 520.0
			var max_h := 340.0
			var s := minf(max_w / ts.x, max_h / ts.y)
			if s > 3.0:
				s = 3.0
			_cg_img.stretch_mode = TextureRect.STRETCH_SCALE
			_cg_img.custom_minimum_size = Vector2(roundf(ts.x * s), roundf(ts.y * s))
	if _cg_wrap.get_child_count() > 0:
		var fr := _cg_wrap.get_child(0) as Control
		if fr != null:
			if fr.get_child_count() > 0 and fr.get_child(0) is Control:
				(fr.get_child(0) as Control).reset_size()
			fr.reset_size()
	_cg_wrap.reset_size()
	_cg_wrap.visible = true
	if _cg_wrap.get_child_count() > 0:
		Uw2Theme.animate_story_card_in(_cg_wrap.get_child(0) as Control, 0.20)
	_emit_lock()

func wait_key() -> void:
	var p := _active_pane()
	_sync_active_visuals()
	var card: Uw2DialogCard = p["card"]
	card.set_wait_arrow(true)
	_wait_arm_frame = Engine.get_process_frames()
	_waiting_continue = true
	_sync_click_shield()
	await wait_key_done
	_waiting_continue = false
	_sync_click_shield()
	if is_instance_valid(card):
		card.set_wait_arrow(false)

func select_menu(raw_options: Array) -> int:
	if raw_options.is_empty():
		return 0
	var labels: Array[String] = []
	for opt in raw_options:
		labels.append(str(opt))
	var p := _active_pane()
	var card: Uw2DialogCard = p["card"]
	_active_choice_btns = card.show_actions(labels, func(idx: int):
		_active_choice_mode = ""
		_active_choice_btns.clear()
		menu_selected.emit(idx)
	, 0)
	_active_choice_mode = "menu"
	_active_choice_idx = 0
	_sync_click_shield()
	if not _active_choice_btns.is_empty():
		_active_choice_btns[0].grab_focus()
	var chosen: int = await menu_selected
	_active_choice_mode = ""
	_active_choice_btns.clear()
	_sync_click_shield()
	if is_instance_valid(card):
		card.clear_actions()
	return chosen

func confirm_yes_no() -> bool:
	var p := _active_pane()
	var card: Uw2DialogCard = p["card"]
	_active_choice_btns = card.show_actions(["否", "是"], func(idx: int):
		_active_choice_mode = ""
		_active_choice_btns.clear()
		yesno_selected.emit(idx == 1)
	, 1)
	_active_choice_mode = "yesno"
	_active_choice_idx = 1
	_sync_click_shield()
	if _active_choice_btns.size() >= 2:
		_active_choice_btns[1].grab_focus()
	var ans: bool = await yesno_selected
	_active_choice_mode = ""
	_active_choice_btns.clear()
	_sync_click_shield()
	if is_instance_valid(card):
		card.clear_actions()
	return ans

func discard_item() -> void:
	if game_state == null:
		return
	var inv_slots := Uw2WorldHelpers.inventory_items(game_state)
	if inv_slots.size() < Uw2Flags.INV_SLOTS:
		return
	while true:
		var done_sig := [false]
		var picked := [-1]
		var slot_ids: Array[int] = []
		var labels: Array[String] = []
		for slot_idx in range(Uw2Flags.INV_SLOTS):
			var it_v: Variant = game_state.inventory(slot_idx)
			if it_v == null:
				continue
			var it_id := int(it_v)
			var it := game_state.get_item(it_id)
			var eq := (int(it.get("kindFlags", 0)) & int(Uw2Flags.ItemFlag["EQUIPPED"])) != 0
			slot_ids.append(slot_idx)
			labels.append(Uw2TextUtil.clean_text(str(it.get("name", ""))) + ("（已装备）" if eq else ""))
		Uw2WorkbenchShell.show_pick_list_modal(self, "随身物品已满", labels, func(ci: int) -> void:
			picked[0] = slot_ids[ci]
			done_sig[0] = true
		, {"size": "md", "cancelable": false, "note": "请选择要丢弃的物品。"})
		while not done_sig[0] and is_inside_tree():
			await get_tree().process_frame
		if picked[0] >= 0:
			var p_it_id := int(game_state.inventory(picked[0]))
			var p_name := Uw2TextUtil.clean_text(str(game_state.get_item(p_it_id).get("name", "")))
			var c_done := [false]
			var c_ok := [false]
			Uw2WorkbenchShell.show_confirm_modal(
				self,
				"丢弃物品",
				"确定丢弃「%s」？" % p_name,
				"丢弃",
				"重新选择",
				func() -> void: c_ok[0] = true; c_done[0] = true,
				func() -> void: c_ok[0] = false; c_done[0] = true,
				0.0,
				true,
				false,
				true,
				true
			)
			while not c_done[0] and is_inside_tree():
				await get_tree().process_frame
			if c_ok[0]:
				Uw2InventoryRules.discard_inventory_slot(game_state, picked[0])
				break
		else:
			break

func play_music(song: int, is_gaiden: bool = false) -> void:
	if is_gaiden:
		play_gaiden_music(song)
	elif audio != null:
		audio.play_song(song, false)

func play_gaiden_music(song: int) -> void:
	if audio == null:
		return
	if song == 45 or song == 46:
		audio.stop_bgm()
		return
	if song >= 0 and song <= 13:
		audio.play_gaiden_song(song)
	elif song >= 14 and song <= 44:
		audio.play_gaiden_sfx(song)

func show_picture(pic: int) -> void:
	var url := ""
	if game_state.is_gaiden:
		url = art.event_url(0, pic)
	else:
		var h := int(game_state.get_global("hero", 0))
		url = art.graph_url("EVENT%d.DAT" % (h + 1), pic)
	if not url.is_empty():
		_show_cg_texture(art.get_texture(url))
		if game_state.is_gaiden:
			await _wait_pause(2.0)

func show_blackout_text(text: String) -> void:
	var clean := text.strip_edges()
	if clean.is_empty():
		return
	_fade_rect.mouse_filter = Control.MOUSE_FILTER_STOP
	_fade_rect.visible = true
	_caption_lbl.text = clean
	_caption_lbl.visible = true
	_emit_lock()
	await _wait_pause(2.0)

func sleep(ticks: int) -> void:
	var sec := minf(2.0, maxf(0.0, float(ticks)) * 0.02)
	if sec > 0.0:
		await get_tree().create_timer(sec).timeout

func screen_op(mode: int) -> void:
	if mode == 0:
		story_fallback_art_url = ""
		story_fallback_speaker = ""
	_cg_wrap.visible = false
	_cg_img.texture = null
	_caption_lbl.visible = false
	if _stage_bg_wrap != null:
		_stage_bg_wrap.visible = false
	if _stage_bg_img != null:
		_stage_bg_img.texture = null
	if _fade_rect.has_meta("_op_tw"):
		var old_tw: Tween = _fade_rect.get_meta("_op_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
		_fade_rect.remove_meta("_op_tw")
	if mode == 0:
		_fade_rect.mouse_filter = Control.MOUSE_FILTER_STOP
		_fade_rect.color.a = 1.0
		_fade_rect.visible = true
	else:
		_fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
		if _fade_rect.visible and is_inside_tree() and not Uw2Theme.is_headless():
			var tw := _fade_rect.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			tw.tween_property(_fade_rect, "color:a", 0.0, 0.28)
			tw.finished.connect(func() -> void:
				if is_instance_valid(_fade_rect):
					_fade_rect.visible = false
					_fade_rect.color.a = 1.0
				_emit_lock()
			)
			_fade_rect.set_meta("_op_tw", tw)
		else:
			_fade_rect.visible = false
			_fade_rect.color.a = 1.0
	_emit_lock()

func apply_building_fallback(bld: int) -> void:
	var pid := port_scene.port if port_scene != null else 255
	var col_ch := port_scene != null and port_scene.colony_church()
	var art_bld := 14 if (bld == 10 and col_ch) else bld
	story_fallback_art_url = art.building_url(art_bld) if art != null else ""
	story_fallback_speaker = Uw2SpeakerNames.get_port_building_label(bld, game_state.is_gaiden, pid, col_ch) if game_state != null else ""

func clear_building_backdrop() -> void:
	if _stage_bg_wrap != null:
		_stage_bg_wrap.visible = false
	if _stage_bg_img != null:
		_stage_bg_img.texture = null
	story_fallback_art_url = ""
	story_fallback_speaker = ""

func refresh_building(bld: int) -> void:
	_fade_rect.visible = false
	_caption_lbl.visible = false
	_cg_wrap.visible = false
	apply_building_fallback(bld)
	var btex: Texture2D = art.get_texture(story_fallback_art_url) if (art != null and not story_fallback_art_url.is_empty()) else null
	if btex != null:
		_stage_bg_img.texture = btex
		_stage_bg_wrap.visible = true
	else:
		_stage_bg_img.texture = null
		_stage_bg_wrap.visible = false
	_emit_lock()

func refresh_panels() -> void:
	if on_refresh_panels.is_valid():
		on_refresh_panels.call()

func recalc_fleet_strength() -> void:
	if game_state != null:
		for i in range(Uw2WorldHelpers.TOTAL_FLEETS):
			Uw2WorldHelpers.update_fleet_strength(game_state.fleet(i))

func resume_fleet(k: int) -> void:
	if on_resume_fleet.is_valid():
		on_resume_fleet.call(k)

func run_duel(person_id: int, hp_arg: Variant = null) -> int:
	destroy_all()
	if on_run_duel.is_valid():
		last_duel_health = int(await on_run_duel.call(person_id, hp_arg))
		return last_duel_health
	return last_duel_health

func launch_sea_fortress_battle(runner: Uw2StoryRunner) -> int:
	destroy_all()
	if on_launch_sea_fortress_battle.is_valid():
		return int(await on_launch_sea_fortress_battle.call(runner))
	return Uw2GaidenFortress.GAIDEN_FORTRESS_BATTLE_UNAVAILABLE

func trigger_ending(code: int) -> void:
	destroy_all()
	if on_trigger_ending.is_valid():
		await on_trigger_ending.call(code)

func run_gaiden_algiers_voyage() -> void:
	if on_run_gaiden_algiers_voyage.is_valid():
		await on_run_gaiden_algiers_voyage.call()

func cleanup() -> void:
	destroy_all()

func destroy_all() -> void:
	for slot in ["top", "bottom"]:
		if _panes.has(slot):
			(_panes[slot]["card"] as Uw2DialogCard).queue_free()
	_panes.clear()
	_cur_win = -1
	_picture_parent = -1
	_waiting_continue = false
	_waiting_theater = false
	_active_choice_mode = ""
	_sync_click_shield()
	story_fallback_art_url = ""
	story_fallback_speaker = ""
	screen_op(1)
	_emit_lock()

func prompt_dialog(speaker: String, text: String, portrait_tex: Texture2D = null, is_building: bool = false, event_tex: Texture2D = null) -> void:
	open_window(2)
	var p := _active_pane()
	var card: Uw2DialogCard = p["card"]
	card.set_portrait(portrait_tex, is_building)
	card.set_speaker(speaker)
	card.set_text(text)
	var showed_cg := false
	if event_tex != null:
		_show_cg_texture(event_tex)
		showed_cg = true
	await wait_key()
	if showed_cg:
		_cg_wrap.visible = false
		_cg_img.texture = null
	close_window(2)

func _wait_pause(sec: float) -> void:
	_wait_arm_frame = Engine.get_process_frames()
	_waiting_theater = true
	_sync_click_shield()
	var t := get_tree().create_timer(sec)
	t.timeout.connect(func():
		if _waiting_theater:
			_waiting_theater = false
			_sync_click_shield()
			theater_pause_done.emit()
	, CONNECT_ONE_SHOT)
	await theater_pause_done

func _sync_choice_highlight() -> void:
	for i in range(_active_choice_btns.size()):
		var b := _active_choice_btns[i]
		if is_instance_valid(b):
			Uw2Theme.style_button(b, i == _active_choice_idx)
			if i == _active_choice_idx:
				b.grab_focus()

func _process(delta: float) -> void:
	var holding := Input.is_key_pressed(KEY_SPACE) or Input.is_key_pressed(KEY_ENTER) or Input.is_key_pressed(KEY_KP_ENTER)
	if not holding or not Uw2WorkbenchShell._modal_stack.is_empty() or not _active_choice_mode.is_empty():
		_hold_advance_time = 0.0
		_hold_advance_cd = 0.0
		return
	if not (_waiting_continue or _waiting_theater or is_locked()):
		_hold_advance_time = 0.0
		_hold_advance_cd = 0.0
		return
	_hold_advance_time += delta
	if _hold_advance_time >= HOLD_INITIAL_DELAY:
		_hold_advance_cd -= delta
		if _hold_advance_cd <= 0.0:
			_hold_advance_cd = HOLD_REPEAT_INTERVAL
			_try_advance_wait(true)

func _input(event: InputEvent) -> void:
	if not Uw2WorkbenchShell._modal_stack.is_empty():
		return
	if not _active_choice_mode.is_empty():
		return
	if event is InputEventKey and event.pressed:
		var kev := event as InputEventKey
		var kc := kev.keycode
		if kc in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE, KEY_ESCAPE]:
			var allow_key := (kc != KEY_ESCAPE) or (not kev.echo)
			if allow_key and (_waiting_theater or _waiting_continue):
				if get_viewport() != null:
					get_viewport().set_input_as_handled()
				_try_advance_wait(true)
				return
			if is_locked() and kc in [KEY_SPACE, KEY_ENTER, KEY_KP_ENTER]:
				if get_viewport() != null:
					get_viewport().set_input_as_handled()
				return

func _unhandled_input(event: InputEvent) -> void:
	if _active_choice_mode == "yesno":
		if event is InputEventMouseButton and not event.pressed and event.button_index == MOUSE_BUTTON_RIGHT:
			_active_choice_mode = ""
			_active_choice_btns.clear()
			yesno_selected.emit(false)
			get_viewport().set_input_as_handled()
			return
		if event is InputEventKey and event.pressed and not event.echo:
			if event.keycode == KEY_Y:
				_active_choice_mode = ""
				_active_choice_btns.clear()
				yesno_selected.emit(true)
				get_viewport().set_input_as_handled()
				return
			elif event.keycode in [KEY_N, KEY_ESCAPE]:
				_active_choice_mode = ""
				_active_choice_btns.clear()
				yesno_selected.emit(false)
				get_viewport().set_input_as_handled()
				return
			elif event.keycode in [KEY_LEFT, KEY_RIGHT, KEY_A, KEY_D]:
				_active_choice_idx = 1 - _active_choice_idx
				_sync_choice_highlight()
				get_viewport().set_input_as_handled()
				return
			elif event.keycode in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				_active_choice_mode = ""
				_active_choice_btns.clear()
				yesno_selected.emit(_active_choice_idx == 1)
				get_viewport().set_input_as_handled()
				return
	elif _active_choice_mode == "menu" and not _active_choice_btns.is_empty():
		if event is InputEventKey and event.pressed and not event.echo:
			if event.keycode in [KEY_UP, KEY_LEFT, KEY_W, KEY_A]:
				_active_choice_idx = (_active_choice_idx - 1 + _active_choice_btns.size()) % _active_choice_btns.size()
				_sync_choice_highlight()
				get_viewport().set_input_as_handled()
				return
			elif event.keycode in [KEY_DOWN, KEY_RIGHT, KEY_S, KEY_D]:
				_active_choice_idx = (_active_choice_idx + 1) % _active_choice_btns.size()
				_sync_choice_highlight()
				get_viewport().set_input_as_handled()
				return
			elif event.keycode in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				var picked := _active_choice_idx
				_active_choice_mode = ""
				_active_choice_btns.clear()
				menu_selected.emit(picked)
				get_viewport().set_input_as_handled()
				return
			elif event.keycode == KEY_ESCAPE:
				get_viewport().set_input_as_handled()
				return
	if _waiting_theater or _waiting_continue:
		if event is InputEventMouseButton and (event.button_index == MOUSE_BUTTON_LEFT or event.button_index == MOUSE_BUTTON_RIGHT):
			if event.pressed:
				_wait_down_btn = int(event.button_index)
				if get_viewport() != null:
					get_viewport().set_input_as_handled()
				return
			var matched_u: bool = (_wait_down_btn == int(event.button_index))
			_wait_down_btn = 0
			if get_viewport() != null:
				get_viewport().set_input_as_handled()
			if matched_u:
				_try_advance_wait(true)
