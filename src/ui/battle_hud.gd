class_name Uw2BattleHud
extends Control
## Right-side Parchment Naval Battle HUD & Modals.

signal belongings_requested
signal _pick_done(val: Variant)

const HUD_W := 394.0
const WIND_NAMES := ["北", "东北", "东南", "南", "西南", "西北"]
const WIND_ANGLES := [0.0, 60.0, 120.0, 180.0, 240.0, 300.0]
const CMD_FALLBACK := ["移动", "攻击", "情报", "全舰信号", "作战", "停船", "随身物", "撤离"]

static func _cmd_label(idx: int) -> String:
	var raw := Uw2MenuItems.get_menu(Uw2Flags.MenuId["NAVAL_BATTLE_COMMANDS"])
	if idx >= 0 and idx < raw.size():
		var s := Uw2TextUtil.clean_text(str(raw[idx])).replace(" ", "")
		if not s.is_empty():
			return s
	return CMD_FALLBACK[idx] if idx >= 0 and idx < CMD_FALLBACK.size() else ""

var battle: Uw2BattleScene
var stage: Uw2BattleStage
var game_state: Uw2GameState
var art: Uw2ArtRegistry
var messages: Uw2Messages
var audio: Uw2AudioManager
var rng: Uw2Rng
var shell_ref: Uw2Shell = null

var _panel_col: VBoxContainer
var _dock: MarginContainer
var _top_left_bar: HBoxContainer
var _menu_btn: Button
var _speed_strip: PanelContainer
var _speed_btns: Dictionary = {}
var _mobile_top_row: HBoxContainer
var _mobile_mode: bool = false
var _force_mobile_mode: int = -1 # -1 auto, 0 desktop, 1 mobile
var _status_card: PanelContainer
var _ship_name_lbl: Label
var _fleet_sub_lbl: Label
var _clock_lbl: Label
var _wind_lbl: Label
var _wind_icon: Uw2VectorIcon
var _dur_bar: ProgressBar
var _dur_val_lbl: Label
var _crew_bar: ProgressBar
var _crew_val_lbl: Label
var _turn_lbl: Label
var _prop_lbl: Label
var _ammo_lbl: Label

var _mini_card: PanelContainer
var _mini_head: HBoxContainer
var _mini_canvas: Control
var _mini_reset_btn: Button
var _mini_touch_id: int = -1
var _mini_terrain_tex: ImageTexture = null

var _msg_card: PanelContainer
var _msg_lbl: Label
var _msg_cancel_btn: Button

var _action_card: PanelContainer
var _action_box: VBoxContainer

var _hover_card: PanelContainer
var _hover_box: VBoxContainer

var _modal_layer: Control
var _dialog_shield: Control
var _battle_dialog: Uw2DialogCard
var _fade_rect: ColorRect
var _last_status_key: String = ""
var _picking_cell: bool = false
var _mini_dragging: bool = false
var _belongings_handler: Callable = Callable()
var _ui_mode: String = ""
var _nav_btns: Array[Button] = []
var _nav_idx: int = 0
var _info_tab_cb: Callable = Callable()
var _confirm_btns: Array[Button] = []
var _confirm_idx: int = 1

func setup(p_stage: Uw2BattleStage, p_state: Uw2GameState, p_art: Uw2ArtRegistry, p_msgs: Uw2Messages, p_audio: Uw2AudioManager, p_rng: Uw2Rng) -> void:
	stage = p_stage
	game_state = p_state
	art = p_art
	messages = p_msgs
	audio = p_audio
	rng = p_rng

func set_belongings_handler(cb: Callable) -> void:
	_belongings_handler = cb

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	offset_top = Uw2Shell.TOPBAR_H
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_ui()
	resized.connect(_auto_sync_mobile_layout)
	_auto_sync_mobile_layout()
	visible = false

func _build_ui() -> void:
	# Top-left compact system menu + speed strip (no global topbar)
	_top_left_bar = HBoxContainer.new()
	_top_left_bar.position = Vector2(12, 12)
	_top_left_bar.add_theme_constant_override("separation", 8)
	_top_left_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_top_left_bar)

	var menu_res := Uw2Shell.make_hud_menu_pill(func() -> void:
		if shell_ref != null and Uw2WorkbenchShell._modal_stack.is_empty():
			shell_ref.open_system_menu(self)
	)
	_menu_btn = menu_res["button"] as Button
	_top_left_bar.add_child(menu_res["panel"] as PanelContainer)

	var sp_res := Uw2Shell.make_speed_strip(func(sp_val: int) -> void:
		if shell_ref != null:
			shell_ref.set_speed(sp_val)
	, shell_ref.speed if shell_ref != null else 1)
	_speed_strip = sp_res["panel"] as PanelContainer
	_speed_btns = sp_res["buttons"] as Dictionary
	_top_left_bar.add_child(_speed_strip)

	# Floating Hover Card on bottom-left of battlefield
	_hover_card = PanelContainer.new()
	_hover_card.visible = false
	_hover_card.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hover_card.set_anchors_preset(Control.PRESET_BOTTOM_LEFT)
	_hover_card.offset_left = 12.0
	_hover_card.offset_bottom = -12.0
	_hover_card.grow_vertical = Control.GROW_DIRECTION_BEGIN
	_hover_card.custom_minimum_size = Vector2(356, 0)
	_hover_card.theme_type_variation = &"BattlePreview"
	add_child(_hover_card)
	_hover_box = VBoxContainer.new()
	_hover_box.add_theme_constant_override("separation", 5)
	_hover_box.custom_minimum_size = Vector2(326, 0)
	_hover_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hover_card.add_child(_hover_box)

	# Right Parchment Dock
	_dock = MarginContainer.new()
	_dock.set_anchors_and_offsets_preset(Control.PRESET_RIGHT_WIDE)
	_dock.custom_minimum_size = Vector2(HUD_W, 0)
	_dock.offset_left = -HUD_W
	_dock.offset_right = 0.0
	_dock.clip_contents = true
	_dock.add_theme_constant_override("margin_left", 6)
	_dock.add_theme_constant_override("margin_right", 10)
	_dock.add_theme_constant_override("margin_top", 8)
	_dock.add_theme_constant_override("margin_bottom", 8)
	_dock.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_dock)

	_panel_col = VBoxContainer.new()
	_panel_col.add_theme_constant_override("separation", 8)
	_panel_col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_dock.add_child(_panel_col)

	_mobile_top_row = HBoxContainer.new()
	_mobile_top_row.add_theme_constant_override("separation", 5)
	_mobile_top_row.visible = false
	_mobile_top_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_panel_col.add_child(_mobile_top_row)

	_build_status_card()
	_build_minimap_card()
	_build_msg_and_action_cards()
	for card in [_status_card, _mini_card, _msg_card, _action_card]:
		Uw2Theme.attach_gilded_chrome(card, 20.0, 4.0)

	_modal_layer = Control.new()
	_modal_layer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_modal_layer.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_modal_layer)

	_dialog_shield = Control.new()
	_dialog_shield.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_dialog_shield.visible = false
	_dialog_shield.mouse_filter = Control.MOUSE_FILTER_STOP
	_dialog_shield.gui_input.connect(func(ev: InputEvent) -> void:
		if _ui_mode == "notice" and ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed:
			var bi := (ev as InputEventMouseButton).button_index
			if bi == MOUSE_BUTTON_LEFT or bi == MOUSE_BUTTON_RIGHT:
				_pick_done.emit(true)
				_dialog_shield.accept_event()
	)
	add_child(_dialog_shield)

	_battle_dialog = Uw2DialogCard.new()
	_battle_dialog.visible = false
	_battle_dialog.clicked.connect(func() -> void:
		if _ui_mode == "notice":
			_pick_done.emit(true)
	)
	add_child(_battle_dialog)
	_layout_battle_dialog()

	_fade_rect = ColorRect.new()
	_fade_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_fade_rect.color = Color(0, 0, 0, 0)
	_fade_rect.visible = false
	_fade_rect.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(_fade_rect)

func _build_status_card() -> void:
	_status_card = PanelContainer.new()
	_status_card.theme_type_variation = &"BattleCard"
	_status_card.mouse_filter = Control.MOUSE_FILTER_STOP
	_status_card.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_status_card.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
			_reset_cam_override()
	)
	_panel_col.add_child(_status_card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 6)
	_status_card.add_child(v)

	var head := HBoxContainer.new()
	head.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_child(head)
	var left_v := VBoxContainer.new()
	left_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	left_v.add_theme_constant_override("separation", 2)
	_ship_name_lbl = Uw2Theme.make_label("旗舰", 16, true, Uw2Theme.INK_DARK)
	_fleet_sub_lbl = Uw2Theme.make_label("—", 12, false, Uw2Theme.INK_MUTED)
	left_v.add_child(_ship_name_lbl)
	left_v.add_child(_fleet_sub_lbl)
	head.add_child(left_v)

	var right_meta := HBoxContainer.new()
	right_meta.alignment = BoxContainer.ALIGNMENT_CENTER
	right_meta.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	right_meta.add_theme_constant_override("separation", 10)
	_clock_lbl = Uw2Theme.make_label("08:00", 14, true, Uw2Theme.INK_DARK)
	var wind_row := HBoxContainer.new()
	wind_row.alignment = BoxContainer.ALIGNMENT_CENTER
	wind_row.add_theme_constant_override("separation", 4)
	var wind_ring := PanelContainer.new()
	wind_ring.theme_type_variation = &"HudDialCircle"
	wind_ring.custom_minimum_size = Vector2(22, 22)
	var wcc := CenterContainer.new()
	_wind_icon = Uw2VectorIcon.new("dial_arrow", Vector2(14, 14), Uw2Theme.NOTICE_DANGER_TITLE)
	wcc.add_child(_wind_icon); wind_ring.add_child(wcc)
	_wind_lbl = Uw2Theme.make_label("—", 13, true, Uw2Theme.INK_DARK)
	wind_row.add_child(wind_ring)
	wind_row.add_child(_wind_lbl)
	right_meta.add_child(_clock_lbl)
	right_meta.add_child(wind_row)
	head.add_child(right_meta)

	# Bars
	var dur_row := _build_bar_row("耐久")
	_dur_bar = dur_row["bar"]
	_dur_val_lbl = dur_row["lbl"]
	v.add_child(dur_row["row"])

	var crew_row := _build_bar_row("水手")
	_crew_bar = crew_row["bar"]
	_crew_val_lbl = crew_row["lbl"]
	v.add_child(crew_row["row"])

	v.add_child(Uw2WorkbenchShell.make_divider(Color(0.541, 0.365, 0.090, 0.20)))
	var grid := HBoxContainer.new()
	grid.add_theme_constant_override("separation", 10)
	v.add_child(grid)
	var mk_grid_cell := func(k_txt: String) -> Label:
		var cell := HBoxContainer.new()
		cell.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		cell.add_theme_constant_override("separation", 4)
		var kl := Uw2Theme.make_label(k_txt, 12, false, Uw2Theme.INK_MUTED)
		kl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var vl := Uw2Theme.make_label("—", 12, true, Uw2Theme.INK_DARK)
		vl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		cell.add_child(kl)
		cell.add_child(vl)
		grid.add_child(cell)
		return vl
	_turn_lbl = mk_grid_cell.call("转向")
	_prop_lbl = mk_grid_cell.call("推进")
	_ammo_lbl = mk_grid_cell.call("炮弹")

func _build_bar_row(title: String) -> Dictionary:
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	var tl := Uw2Theme.make_label(title, 12, false, Uw2Theme.INK_MUTED)
	tl.custom_minimum_size = Vector2(34, 0)
	var bar := Uw2WorkbenchShell.make_bar(1.0, "green", 8)
	bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var vl := Uw2Theme.make_label("0/0", 12, true, Uw2Theme.INK_DARK)
	vl.custom_minimum_size = Vector2(68, 0)
	vl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	row.add_child(tl)
	row.add_child(bar)
	row.add_child(vl)
	return {"row": row, "bar": bar, "lbl": vl}

func _build_minimap_card() -> void:
	_mini_card = PanelContainer.new()
	_mini_card.theme_type_variation = &"BattleCard"
	_panel_col.add_child(_mini_card)

	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 6)
	_mini_card.add_child(v)

	_mini_head = HBoxContainer.new()
	_mini_head.custom_minimum_size = Vector2(0, 24)
	_mini_head.alignment = BoxContainer.ALIGNMENT_CENTER
	v.add_child(_mini_head)
	var tl := Uw2Theme.make_label("战场态势", 13, true, Uw2Theme.INK_DARK)
	tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_mini_head.add_child(tl)
	_mini_reset_btn = Button.new()
	_mini_reset_btn.text = "回旗舰"
	_mini_reset_btn.visible = false
	_mini_reset_btn.focus_mode = Control.FOCUS_NONE
	Uw2WorkbenchShell.style_btn(_mini_reset_btn, false, true)
	_mini_reset_btn.custom_minimum_size = Vector2(0, 22)
	_mini_reset_btn.add_theme_font_size_override("font_size", 11)
	_mini_reset_btn.pressed.connect(_reset_cam_override)
	_mini_head.add_child(_mini_reset_btn)

	var center := CenterContainer.new()
	v.add_child(center)
	_mini_canvas = Control.new()
	_mini_canvas.custom_minimum_size = Vector2(208, 192)
	_mini_canvas.mouse_filter = Control.MOUSE_FILTER_STOP
	_mini_canvas.draw.connect(_draw_minimap)
	_mini_canvas.gui_input.connect(_on_minimap_input)
	center.add_child(_mini_canvas)

func _build_msg_and_action_cards() -> void:
	_msg_card = PanelContainer.new()
	_msg_card.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_msg_card.theme_type_variation = &"BattleCard"
	_panel_col.add_child(_msg_card)

	var mv := VBoxContainer.new()
	mv.add_theme_constant_override("separation", 8)
	_msg_card.add_child(mv)
	var mt := Uw2Theme.make_label("战况", 13, true, Uw2Theme.INK_MUTED)
	_msg_lbl = Uw2Theme.make_label("—", 14, false, Uw2Theme.INK_DARK)
	_msg_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_msg_lbl.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_msg_cancel_btn = Button.new()
	_msg_cancel_btn.text = "取消"
	_msg_cancel_btn.visible = false
	Uw2Theme.style_button(_msg_cancel_btn, false)
	_msg_cancel_btn.pressed.connect(func() -> void:
		if _picking_cell:
			_picking_cell = false
			_msg_cancel_btn.visible = false
			_pick_done.emit(-1)
	)
	mv.add_child(mt)
	mv.add_child(_msg_lbl)
	mv.add_child(_msg_cancel_btn)

	_action_card = PanelContainer.new()
	_action_card.visible = false
	_action_card.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_action_card.theme_type_variation = &"BattleCard"
	_panel_col.add_child(_action_card)

	_action_box = VBoxContainer.new()
	_action_box.add_theme_constant_override("separation", 8)
	_action_card.add_child(_action_box)

func _clear_action_box() -> void:
	for c in _action_box.get_children():
		c.queue_free()

func _show_action_card() -> void:
	_msg_card.visible = false
	_action_card.visible = true

func _show_msg_card() -> void:
	_action_card.visible = false
	_msg_card.visible = true

func _auto_sync_mobile_layout() -> void:
	if _force_mobile_mode >= 0:
		_apply_mobile_layout(_force_mobile_mode == 1)
		return
	var vp_w := size.x if size.x > 0.0 else (get_viewport_rect().size.x if is_inside_tree() else 1280.0)
	_apply_mobile_layout(vp_w < 860.0)

func set_mobile_layout(on: bool) -> void:
	_force_mobile_mode = 1 if on else 0
	_apply_mobile_layout(on)

func is_mobile_layout() -> bool:
	return _mobile_mode

func _apply_mobile_layout(on: bool) -> void:
	_mobile_mode = on
	if _dock == null or _panel_col == null or _mobile_top_row == null or _status_card == null or _mini_card == null:
		return
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var s_r := float(safe["right"])
	var s_b := float(safe["bottom"])
	var vp_w := size.x if size.x > 0.0 else (get_viewport_rect().size.x if is_inside_tree() else 1280.0)
	var dock_w := clampf(vp_w * 0.44, 290.0, 380.0) if on else HUD_W
	_dock.custom_minimum_size = Vector2(dock_w + s_r, 0)
	_dock.offset_left = -(dock_w + s_r)
	_dock.add_theme_constant_override("margin_left", 4 if on else 6)
	_dock.add_theme_constant_override("margin_right", int(roundf((6.0 if on else 10.0) + s_r)))
	_dock.add_theme_constant_override("margin_top", 4 if on else 8)
	_dock.add_theme_constant_override("margin_bottom", int(roundf((4.0 if on else 8.0) + s_b)))
	_panel_col.add_theme_constant_override("separation", 4 if on else 8)
	for card in [_status_card, _mini_card, _msg_card, _action_card]:
		card.theme_type_variation = &"HudCardCompactMob" if (on and card != _action_card) else (&"HudCardCompact" if on else &"BattleCard")
	if on:
		_hover_card.visible = false
		_fleet_sub_lbl.visible = false
		_ship_name_lbl.add_theme_font_size_override("font_size", 12)
		_ship_name_lbl.clip_text = true
		_clock_lbl.add_theme_font_size_override("font_size", 11)
		_wind_lbl.add_theme_font_size_override("font_size", 10)
		_dur_val_lbl.custom_minimum_size.x = 40
		_dur_val_lbl.add_theme_font_size_override("font_size", 10)
		_crew_val_lbl.custom_minimum_size.x = 40
		_crew_val_lbl.add_theme_font_size_override("font_size", 10)
		for lb_s in [_turn_lbl, _prop_lbl, _ammo_lbl]:
			if lb_s != null:
				lb_s.add_theme_font_size_override("font_size", 10)
		if _dur_bar != null and _dur_bar.get_parent() is HBoxContainer:
			var dr: HBoxContainer = _dur_bar.get_parent()
			dr.add_theme_constant_override("separation", 4)
			(dr.get_child(0) as Label).custom_minimum_size.x = 24
			(dr.get_child(0) as Label).add_theme_font_size_override("font_size", 10)
		if _crew_bar != null and _crew_bar.get_parent() is HBoxContainer:
			var cr: HBoxContainer = _crew_bar.get_parent()
			cr.add_theme_constant_override("separation", 4)
			(cr.get_child(0) as Label).custom_minimum_size.x = 24
			(cr.get_child(0) as Label).add_theme_font_size_override("font_size", 10)
		if _turn_lbl != null and _turn_lbl.get_parent().get_parent() is HBoxContainer:
			var gr: HBoxContainer = _turn_lbl.get_parent().get_parent()
			gr.add_theme_constant_override("separation", 3)
			for cell_n in gr.get_children():
				if cell_n is HBoxContainer and cell_n.get_child_count() >= 1 and cell_n.get_child(0) is Label:
					(cell_n as HBoxContainer).add_theme_constant_override("separation", 1)
					(cell_n.get_child(0) as Label).add_theme_font_size_override("font_size", 10)
		_mini_head.visible = false
		_mini_canvas.custom_minimum_size = Vector2(62, 56)
		_mobile_top_row.visible = true
		if _status_card.get_parent() != _mobile_top_row:
			_status_card.reparent(_mobile_top_row)
		_status_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		if _mini_card.get_parent() != _mobile_top_row:
			_mini_card.reparent(_mobile_top_row)
		_mini_card.size_flags_horizontal = Control.SIZE_SHRINK_END
		_panel_col.move_child(_mobile_top_row, 0)
	else:
		_fleet_sub_lbl.visible = true
		_ship_name_lbl.add_theme_font_size_override("font_size", 16)
		_ship_name_lbl.clip_text = false
		_clock_lbl.add_theme_font_size_override("font_size", 14)
		_wind_lbl.add_theme_font_size_override("font_size", 13)
		_dur_val_lbl.custom_minimum_size.x = 68
		_dur_val_lbl.add_theme_font_size_override("font_size", 12)
		_crew_val_lbl.custom_minimum_size.x = 68
		_crew_val_lbl.add_theme_font_size_override("font_size", 12)
		for lb_s in [_turn_lbl, _prop_lbl, _ammo_lbl]:
			if lb_s != null:
				lb_s.add_theme_font_size_override("font_size", 12)
		if _dur_bar != null and _dur_bar.get_parent() is HBoxContainer:
			var dr2: HBoxContainer = _dur_bar.get_parent()
			dr2.add_theme_constant_override("separation", 8)
			(dr2.get_child(0) as Label).custom_minimum_size.x = 34
			(dr2.get_child(0) as Label).add_theme_font_size_override("font_size", 12)
		if _crew_bar != null and _crew_bar.get_parent() is HBoxContainer:
			var cr2: HBoxContainer = _crew_bar.get_parent()
			cr2.add_theme_constant_override("separation", 8)
			(cr2.get_child(0) as Label).custom_minimum_size.x = 34
			(cr2.get_child(0) as Label).add_theme_font_size_override("font_size", 12)
		if _turn_lbl != null and _turn_lbl.get_parent().get_parent() is HBoxContainer:
			var gr2: HBoxContainer = _turn_lbl.get_parent().get_parent()
			gr2.add_theme_constant_override("separation", 10)
			for cell_n in gr2.get_children():
				if cell_n is HBoxContainer and cell_n.get_child_count() >= 1 and cell_n.get_child(0) is Label:
					(cell_n as HBoxContainer).add_theme_constant_override("separation", 4)
					(cell_n.get_child(0) as Label).add_theme_font_size_override("font_size", 12)
		_mini_head.visible = true
		_mini_canvas.custom_minimum_size = Vector2(208, 192)
		_mobile_top_row.visible = false
		if _status_card.get_parent() != _panel_col:
			_status_card.reparent(_panel_col)
		_status_card.size_flags_horizontal = Control.SIZE_FILL
		if _mini_card.get_parent() != _panel_col:
			_mini_card.reparent(_panel_col)
		_mini_card.size_flags_horizontal = Control.SIZE_FILL
		_panel_col.move_child(_status_card, 0)
		_panel_col.move_child(_mini_card, 1)
	if stage != null:
		stage.set_hud_reserve(dock_w)
	if _mini_canvas != null:
		_mini_canvas.queue_redraw()
	_layout_battle_dialog()

func _layout_battle_dialog() -> void:
	if _battle_dialog == null:
		return
	var vp_w := size.x if size.x > 0.0 else (get_viewport_rect().size.x if is_inside_tree() else 1280.0)
	var dock_w := _dock.custom_minimum_size.x if _dock != null else HUD_W
	_battle_dialog.anchor_left = 0.0
	_battle_dialog.anchor_right = 0.0
	_battle_dialog.anchor_top = 1.0
	_battle_dialog.anchor_bottom = 1.0
	_battle_dialog.grow_vertical = Control.GROW_DIRECTION_BEGIN
	if _mobile_mode:
		var mw := clampf(vp_w * 0.55, 320.0, 460.0)
		_battle_dialog.offset_left = 6.0
		_battle_dialog.offset_right = 6.0 + mw
		_battle_dialog.offset_bottom = -36.0
		_battle_dialog.offset_top = -126.0
		_battle_dialog.custom_minimum_size = Vector2(mw, 52.0)
	else:
		var stage_w := maxf(460.0, vp_w - dock_w - 48.0)
		var dw := clampf(stage_w, 460.0, 760.0)
		_battle_dialog.offset_left = 24.0
		_battle_dialog.offset_right = 24.0 + dw
		_battle_dialog.offset_bottom = -18.0
		_battle_dialog.offset_top = -136.0
		_battle_dialog.custom_minimum_size = Vector2(dw, 118.0)

func sync_speed(sp: int) -> void:
	Uw2Shell.sync_speed_strip(_speed_btns, sp)

func activate_battle(b: Uw2BattleScene) -> void:
	battle = b
	_mini_terrain_tex = null
	visible = true
	sync_speed(shell_ref.speed if shell_ref != null else 1)
	_auto_sync_mobile_layout()
	if stage != null:
		stage.battle = b
		stage.set_hud_reserve(_dock.custom_minimum_size.x if _dock != null else HUD_W)
		stage.visible = true
		if not stage.ship_hovered.is_connected(_on_ship_hovered):
			stage.ship_hovered.connect(_on_ship_hovered)
	if not b.redraw_requested.is_connected(sync_view):
		b.redraw_requested.connect(sync_view)
	if not b.message_changed.is_connected(_on_message_changed):
		b.message_changed.connect(_on_message_changed)
	sync_view()

func deactivate_battle() -> void:
	visible = false
	_ui_mode = ""
	_picking_cell = false
	_mini_terrain_tex = null
	_nav_btns.clear()
	_confirm_btns.clear()
	_info_tab_cb = Callable()
	_hover_card.visible = false
	if stage != null:
		stage.visible = false
		stage.battle = null
	if _battle_dialog != null:
		_battle_dialog.visible = false
	if _dialog_shield != null:
		_dialog_shield.visible = false
	for c in _modal_layer.get_children():
		c.queue_free()
	battle = null

func _on_message_changed(text: String) -> void:
	if _msg_lbl != null:
		var t := text.strip_edges()
		_msg_lbl.text = t if not t.is_empty() else "—"

func _ship_slot_label(idx: int) -> String:
	return Uw2BattleInfoModal._ship_slot_label(idx)

func _style_cmd_btn(btn: Button, selected: bool) -> void:
	btn.custom_minimum_size.y = 34
	btn.theme_type_variation = &"BattleCmdButtonSelected" if selected else &"BattleCmdButton"
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)

static func _style_sig_pill_btn(btn: Button, tone: String) -> void:
	btn.custom_minimum_size.y = 26
	btn.theme_type_variation = &"BattleSigDanger" if tone == "is-danger" else (&"BattleSigOn" if tone == "is-on" else &"BattleSigOk")
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)

func _set_nav_selection(idx: int) -> void:
	if _nav_btns.is_empty():
		return
	_nav_idx = posmod(idx, _nav_btns.size())
	for i in range(_nav_btns.size()):
		var b := _nav_btns[i]
		if is_instance_valid(b):
			var next_var: StringName = &"BattleCmdButtonSelected" if i == _nav_idx else &"BattleCmdButton"
			var prev_var: StringName = b.theme_type_variation
			if prev_var != &"" and prev_var != next_var:
				Uw2Theme.animate_tab_transition(b, prev_var, next_var, 0.12)
			else:
				b.theme_type_variation = next_var
			Uw2Theme.set_interactive_cursor(b, not b.disabled)
	if is_instance_valid(_nav_btns[_nav_idx]):
		_nav_btns[_nav_idx].grab_focus()

func _move_nav_selection(step: int) -> void:
	if _nav_btns.is_empty():
		return
	var n := _nav_btns.size()
	for k in range(1, n + 1):
		var cand := posmod(_nav_idx + step * k, n)
		if is_instance_valid(_nav_btns[cand]) and not _nav_btns[cand].disabled:
			_set_nav_selection(cand)
			return

func _input(event: InputEvent) -> void:
	if not visible or _ui_mode.is_empty():
		return
	if not Uw2WorkbenchShell._modal_stack.is_empty():
		return
	var vp := get_viewport()
	var focus_owner := vp.gui_get_focus_owner() if vp != null else null
	var editing_text := focus_owner is LineEdit or focus_owner is TextEdit

	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.pressed and mb.button_index == MOUSE_BUTTON_RIGHT:
			match _ui_mode:
				"pick_cell":
					_picking_cell = false
					_pick_done.emit(-1)
					vp.set_input_as_handled()
				"notice":
					_pick_done.emit(true)
					vp.set_input_as_handled()
				"confirm":
					_pick_done.emit(false)
					vp.set_input_as_handled()
				"signal":
					_pick_done.emit(1)
					vp.set_input_as_handled()
				"orders":
					_pick_done.emit({"type": "done"})
					vp.set_input_as_handled()
				"info":
					_pick_done.emit(0)
					vp.set_input_as_handled()
				"capture":
					if not editing_text:
						_pick_done.emit([])
						vp.set_input_as_handled()
		return

	if not (event is InputEventKey):
		return
	var kev := event as InputEventKey
	if not kev.pressed or kev.echo or kev.alt_pressed or kev.ctrl_pressed or kev.meta_pressed:
		return
	if editing_text:
		if kev.keycode == KEY_ESCAPE and _ui_mode == "capture":
			_pick_done.emit([])
			vp.set_input_as_handled()
		return

	var code := kev.keycode
	match _ui_mode:
		"pick_cell":
			if code == KEY_ESCAPE:
				_picking_cell = false
				_pick_done.emit(-1)
				vp.set_input_as_handled()
			elif code in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				if battle != null and battle.pick_cursor >= 0:
					_picking_cell = false
					_pick_done.emit(battle.pick_cursor)
					vp.set_input_as_handled()
			elif battle != null:
				var dx := 0; var dy := 0
				match code:
					KEY_LEFT, KEY_A, KEY_KP_4: dx = -1
					KEY_RIGHT, KEY_D, KEY_KP_6: dx = 1
					KEY_UP, KEY_W, KEY_KP_8: dy = -1
					KEY_DOWN, KEY_S, KEY_KP_2: dy = 1
					KEY_KP_7: dx = -1; dy = -1
					KEY_KP_9: dx = 1; dy = -1
					KEY_KP_1: dx = -1; dy = 1
					KEY_KP_3: dx = 1; dy = 1
				if dx != 0 or dy != 0:
					var cur_c := battle.pick_cursor if battle.pick_cursor >= 0 else int(battle.combat.ship(battle.combat.active_ship_id).get("cell", 0))
					@warning_ignore("integer_division")
					var cx := clampi((cur_c % Uw2BattleState.BATTLE_WIDTH) + dx, 0, Uw2BattleState.BATTLE_WIDTH - 1)
					@warning_ignore("integer_division")
					var cy := clampi(int(cur_c / Uw2BattleState.BATTLE_WIDTH) + dy, 0, Uw2BattleState.BATTLE_HEIGHT - 1)
					battle.pick_cursor = battle.map_at(cx, cy)
					if stage != null: stage.queue_redraw()
					vp.set_input_as_handled()
		"notice":
			if code in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE, KEY_ESCAPE]:
				_pick_done.emit(true)
				vp.set_input_as_handled()
		"confirm":
			if code == KEY_Y:
				_pick_done.emit(true)
				vp.set_input_as_handled()
			elif code in [KEY_N, KEY_ESCAPE]:
				_pick_done.emit(false)
				vp.set_input_as_handled()
			elif code in [KEY_LEFT, KEY_RIGHT, KEY_A, KEY_D]:
				_confirm_idx = 1 - _confirm_idx
				if _confirm_idx < _confirm_btns.size() and is_instance_valid(_confirm_btns[_confirm_idx]):
					_confirm_btns[_confirm_idx].grab_focus()
				vp.set_input_as_handled()
			elif code in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				_pick_done.emit(_confirm_idx == 1)
				vp.set_input_as_handled()
		"turn", "popup":
			if code in [KEY_UP, KEY_LEFT, KEY_W, KEY_A]:
				_move_nav_selection(-1)
				vp.set_input_as_handled()
			elif code in [KEY_DOWN, KEY_RIGHT, KEY_S, KEY_D]:
				_move_nav_selection(1)
				vp.set_input_as_handled()
			elif code in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				if _nav_idx >= 0 and _nav_idx < _nav_btns.size() and is_instance_valid(_nav_btns[_nav_idx]) and not _nav_btns[_nav_idx].disabled:
					_nav_btns[_nav_idx].pressed.emit()
				vp.set_input_as_handled()
		"signal":
			if code in [KEY_ESCAPE, KEY_ENTER, KEY_KP_ENTER]:
				_pick_done.emit(1)
				vp.set_input_as_handled()
		"orders":
			if code == KEY_ESCAPE:
				_pick_done.emit({"type": "done"})
				vp.set_input_as_handled()
		"info":
			if code == KEY_ESCAPE:
				_pick_done.emit(0)
				vp.set_input_as_handled()
			elif code in [KEY_LEFT, KEY_A] and _info_tab_cb.is_valid():
				_info_tab_cb.call(-1)
				vp.set_input_as_handled()
			elif code in [KEY_RIGHT, KEY_D] and _info_tab_cb.is_valid():
				_info_tab_cb.call(1)
				vp.set_input_as_handled()
		"capture":
			if code == KEY_ESCAPE:
				_pick_done.emit([])
				vp.set_input_as_handled()

func sync_view() -> void:
	if battle == null or game_state == null:
		return
	var B := 0
	var flag_slot: Dictionary = {}
	var flag_ship: Dictionary = {}
	var flag_type: Dictionary = {}
	var ally_ships := 0
	var enemy_ships := 0
	var hero_parity := 0 if battle.combat.player_attacks != 0 else 1
	for k in range(4):
		var E := k + 1
		var fl := battle.combat.fleet(E)
		if int(fl.get("fleetRef", -1)) == battle.hero_fleet():
			B = int(fl.get("flagshipId", 0))
			if B != 0:
				flag_slot = Uw2WorldHelpers.ship_slot_by_ref(game_state, int(battle.combat.ship(B).get("slotRef", 0)))
				flag_ship = game_state.ship(int(flag_slot.get("ship", 0)))
				flag_type = game_state.ship_type(int(flag_ship.get("type", 0)))
		var s := int(fl.get("flagshipId", 0))
		while s != 0:
			var sh := battle.combat.ship(s)
			var sr := int(sh.get("slotRef", 0))
			if sr > 0 and (int(sh.get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0:
				if int(Uw2WorldHelpers.ship_slot_by_ref(game_state, sr).get("durability", 0)) > 0:
					if (k & 1) == hero_parity:
						ally_ships += 1
					else:
						enemy_ships += 1
			s = int(sh.get("nextShipId", 0))

	var sname := Uw2TextUtil.clean_text(str(flag_ship.get("name", "旗舰"))) if not flag_ship.is_empty() else "旗舰"
	var t := int(game_state.get_global("time", 0))
	@warning_ignore("integer_division")
	var hh := "%02d" % int(t / 3)
	var mm := "%02d" % ((t % 3) * 20)
	var wdir := int(battle.combat.wind_dir) % 6
	var wstr := int(battle.combat.wind_str)
	var dur := int(flag_slot.get("durability", 0))
	var max_dur := maxi(1, int(flag_slot.get("maxDurability", 100)))
	var crew := int(flag_slot.get("crew", 0))
	var max_crew := maxi(1, int(flag_ship.get("maxCrew", 100)))
	var turn := int(flag_slot.get("turn", 0))
	var max_turn := int(flag_type.get("turn", 0))
	var prop := int(flag_slot.get("propulsion", 0))
	var max_prop := int(flag_type.get("propulsion", 0))
	var ammo := int(battle.combat.ship(B).get("ammo", 0)) if B != 0 else 0

	_mini_reset_btn.visible = battle.cam_override != null
	var skey := "%s|%s:%s|%d|%d|%d/%d|%d/%d|%d/%d|%d/%d|%d|%d|%d" % [
		sname, hh, mm, wdir, wstr, dur, max_dur, crew, max_crew, turn, max_turn, prop, max_prop, ammo, ally_ships, enemy_ships
	]
	if skey != _last_status_key:
		_last_status_key = skey
		_ship_name_lbl.text = sname
		_fleet_sub_lbl.text = "我方 %d 艘 · 敌方 %d 艘" % [ally_ships, enemy_ships]
		_clock_lbl.text = "%s:%s" % [hh, mm]
		_wind_lbl.text = "%s %d" % [WIND_NAMES[wdir], wstr]
		if _wind_icon != null:
			_wind_icon.angle_deg = WIND_ANGLES[wdir]
			_wind_icon.queue_redraw()
		var dur_ratio := clampf(float(dur) / float(max_dur), 0.0, 1.0)
		_dur_bar.theme_type_variation = &"Uw2BarRed" if dur_ratio < 0.35 else &"Uw2BarGreen"
		Uw2Theme.animate_bar_value(_dur_bar, dur_ratio * 100.0, 0.28)
		_dur_val_lbl.text = "%d/%d" % [dur, max_dur]
		var crew_ratio := clampf(float(crew) / float(max_crew), 0.0, 1.0)
		_crew_bar.theme_type_variation = &"Uw2BarRed" if crew_ratio < 0.35 else &"Uw2BarGreen"
		Uw2Theme.animate_bar_value(_crew_bar, crew_ratio * 100.0, 0.28)
		_crew_val_lbl.text = "%d/%d" % [crew, max_crew]
		_turn_lbl.text = "%d/%d" % [turn, max_turn]
		_prop_lbl.text = "%d/%d" % [prop, max_prop]
		_ammo_lbl.text = "%d" % ammo
	if _mini_canvas != null:
		_mini_canvas.queue_redraw()

func _reset_cam_override() -> void:
	if battle == null:
		return
	battle.cam_override = null
	if _mini_reset_btn != null:
		_mini_reset_btn.visible = false
	if _mini_canvas != null:
		_mini_canvas.queue_redraw()
	if stage != null:
		stage.queue_redraw()

func _ensure_mini_terrain_tex() -> ImageTexture:
	if _mini_terrain_tex != null or battle == null:
		return _mini_terrain_tex
	var img := Image.create(Uw2BattleState.BATTLE_WIDTH, Uw2BattleState.BATTLE_HEIGHT, false, Image.FORMAT_RGBA8)
	var sea_col := Uw2Theme.INFO_NAVY
	var land_col := Uw2Theme.SUCCESS_GREEN
	img.fill(sea_col)
	for y in range(Uw2BattleState.BATTLE_HEIGHT):
		for x in range(Uw2BattleState.BATTLE_WIDTH):
			if (battle.combat.terrain[battle.map_at(x, y)] & Uw2BattleState.BattleCell["BLOCKED"]) != 0:
				img.set_pixel(x, y, land_col)
	_mini_terrain_tex = ImageTexture.create_from_image(img)
	return _mini_terrain_tex

func _draw_minimap() -> void:
	if battle == null or game_state == null:
		return
	var mw := maxf(1.0, _mini_canvas.size.x if _mini_canvas.size.x > 0.0 else _mini_canvas.custom_minimum_size.x)
	var mh := maxf(1.0, _mini_canvas.size.y if _mini_canvas.size.y > 0.0 else _mini_canvas.custom_minimum_size.y)
	var cw := mw / float(Uw2BattleState.BATTLE_WIDTH)
	var ch := mh / float(Uw2BattleState.BATTLE_HEIGHT)
	var ttex := _ensure_mini_terrain_tex()
	if ttex != null:
		_mini_canvas.texture_filter = CanvasItem.TEXTURE_FILTER_NEAREST
		_mini_canvas.draw_texture_rect(ttex, Rect2(0, 0, mw, mh), false)
	else:
		_mini_canvas.draw_rect(Rect2(0, 0, mw, mh), Uw2Theme.INFO_NAVY)

	var vp := stage.compute_viewport_rect_info(true) if stage != null else {}
	var vc := float(vp.get("vis_cols", 13.0))
	var vr := float(vp.get("vis_rows", 12.0))
	var cam_x := float(vp.get("cam_x", battle.combat.camera.x))
	var cam_y := float(vp.get("cam_y", battle.combat.camera.y))
	var rx := maxf(0.75, cam_x * cw + 0.75)
	var ry := maxf(0.75, cam_y * ch + 0.75)
	var rw := maxf(8.0, minf(mw - 0.75 - rx, vc * cw - 1.5))
	var rh := maxf(8.0, minf(mh - 0.75 - ry, vr * ch - 1.5))
	_mini_canvas.draw_rect(Rect2(rx, ry, rw, rh), Color(1.0, 0.96, 0.80, 0.85), false, 1.5)

	var dot_w := maxf(2.0, cw)
	var dot_h := maxf(2.0, ch)
	for k in range(4):
		var fid := int(battle.combat.fleet(k + 1).get("flagshipId", 0))
		var s := fid
		while s != 0:
			var sh := battle.combat.ship(s)
			var sr := int(sh.get("slotRef", 0))
			if sr > 0 and (int(sh.get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0:
				if int(Uw2WorldHelpers.ship_slot_by_ref(game_state, sr).get("durability", 0)) > 0:
					var sp := battle.pos(s)
					var is_ally := (int(sh.get("affiliation", 0)) & Uw2BattleState.Affiliation["PLAYER_SIDE"]) != 0
					var col := (Uw2Theme.GOLD_HIGHLIGHT if s == fid else Uw2Theme.SUCCESS_SOFT) if is_ally else (Uw2Theme.DANGER_LIGHT if s == fid else Uw2Theme.DANGER_SOFT)
					_mini_canvas.draw_rect(Rect2(sp.x * cw, sp.y * ch, dot_w, dot_h), col)
			s = int(sh.get("nextShipId", 0))

func _on_minimap_input(ev: InputEvent) -> void:
	if battle == null or battle.pick_active:
		return
	if ev is InputEventScreenTouch:
		var st := ev as InputEventScreenTouch
		if st.pressed:
			if _mini_touch_id < 0:
				_mini_touch_id = st.index
				_mini_dragging = true
				_pan_camera_from_mini(st.position)
		elif st.index == _mini_touch_id:
			_mini_touch_id = -1
			_mini_dragging = false
		return
	elif ev is InputEventScreenDrag:
		var sd := ev as InputEventScreenDrag
		if sd.index == _mini_touch_id:
			_pan_camera_from_mini(sd.position)
		return
	if ev is InputEventMouseButton:
		var mb := ev as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT:
			_mini_dragging = mb.pressed
			if mb.pressed:
				_pan_camera_from_mini(mb.position)
		elif mb.button_index == MOUSE_BUTTON_RIGHT and mb.pressed:
			_reset_cam_override()
	elif ev is InputEventMouseMotion and _mini_dragging:
		_pan_camera_from_mini((ev as InputEventMouseMotion).position)

func _pan_camera_from_mini(p: Vector2) -> void:
	var mw := maxf(1.0, _mini_canvas.size.x if _mini_canvas.size.x > 0.0 else _mini_canvas.custom_minimum_size.x)
	var mh := maxf(1.0, _mini_canvas.size.y if _mini_canvas.size.y > 0.0 else _mini_canvas.custom_minimum_size.y)
	var vp := stage.compute_viewport_rect_info(true) if stage != null else {}
	var vc := float(vp.get("vis_cols", 13.0))
	var vr := float(vp.get("vis_rows", 12.0))
	var cx := clampf((p.x / mw) * float(Uw2BattleState.BATTLE_WIDTH) - vc * 0.5, 0.0, float(Uw2BattleState.BATTLE_WIDTH) - vc)
	var cy := clampf((p.y / mh) * float(Uw2BattleState.BATTLE_HEIGHT) - vr * 0.5, 0.0, float(Uw2BattleState.BATTLE_HEIGHT) - vr)
	battle.cam_override = Vector2(cx, cy)
	_mini_reset_btn.visible = true
	if _mini_canvas != null:
		_mini_canvas.queue_redraw()
	if stage != null:
		stage.queue_redraw()

static func _make_hover_pill(text: String, tone: String = "") -> PanelContainer:
	if tone == "gold":
		var gp := Uw2WorkbenchShell.make_pill(text, "gold")
		gp.custom_minimum_size = Vector2(0, 21)
		if gp.get_child_count() > 0 and gp.get_child(0) is Label:
			(gp.get_child(0) as Label).add_theme_font_size_override("font_size", 11)
		return gp
	var pc := Uw2WorkbenchShell.make_header_pill(text, tone)
	pc.custom_minimum_size = Vector2(0, 21)
	var lbl: Label = pc.get_meta("pill_lbl")
	if lbl != null:
		lbl.add_theme_font_size_override("font_size", 11)
	return pc

func _append_hover_stat(flow: HFlowContainer, label_t: String, val_t: String, danger: bool = false) -> void:
	var item := HBoxContainer.new()
	item.add_theme_constant_override("separation", 3)
	item.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var kl := Uw2Theme.make_label(label_t, 12, false, Uw2Theme.NOTICE_DANGER_TITLE if danger else Uw2Theme.INK_MUTED)
	kl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var vl := Uw2Theme.make_label(val_t, 12, true, Uw2Theme.NOTICE_DANGER_TITLE if danger else Uw2Theme.INK_DARK)
	vl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	item.add_child(kl)
	item.add_child(vl)
	flow.add_child(item)

func _on_ship_hovered(hit: Dictionary) -> void:
	if _mobile_mode or battle == null or game_state == null or hit.is_empty():
		_hover_card.visible = false
		return
	var B := int(hit.get("ptr", 0))
	var s_ref := int(battle.combat.ship(B).get("slotRef", 0))
	if s_ref <= 0:
		_hover_card.visible = false
		return
	var slot := Uw2WorldHelpers.ship_slot_by_ref(game_state, s_ref)
	var ship := game_state.ship(int(slot.get("ship", 0)))
	var stype := game_state.ship_type(int(ship.get("type", 0)))
	var sname := Uw2TextUtil.clean_text(str(ship.get("name", "")))
	var tname := Uw2TextUtil.clean_text(str(game_state.ship(int(ship.get("type", 0)) + 40).get("name", "")))
	var kind := str(hit.get("kind", "other"))
	var side_idx := int(hit.get("sideIdx", 0))
	var E := side_idx + 1
	var is_own := E == battle.combat.active_fleet_id
	var is_ally := bool(hit.get("isAlly", false))
	var faction_lbl := "我方" if is_own else ("盟友" if is_ally else ("敌援" if side_idx >= 2 else "敌方"))
	var sh_d := battle.combat.ship(B)
	var ship_idx := int(sh_d.get("affiliation", 0)) & Uw2BattleState.Affiliation["INDEX_MASK"]
	var is_flag := int(battle.combat.fleet(E).get("flagshipId", 0)) == B
	var title_txt := "%d号 %s" % [ship_idx, sname] if is_own and not is_flag else sname

	for ch in _hover_box.get_children():
		_hover_box.remove_child(ch)
		ch.queue_free()

	var head := HFlowContainer.new()
	head.add_theme_constant_override("h_separation", 5)
	head.add_theme_constant_override("v_separation", 4)
	head.mouse_filter = Control.MOUSE_FILTER_IGNORE
	head.add_child(_make_hover_pill(faction_lbl, "ok" if is_ally else "err"))
	if is_flag:
		head.add_child(_make_hover_pill("旗舰", "gold"))
	var nm_lbl := Uw2Theme.make_label(title_txt, 13, true, Uw2Theme.INK_DARK)
	nm_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	nm_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	head.add_child(nm_lbl)
	head.add_child(_make_hover_pill(tname))
	_hover_box.add_child(head)

	var stats := HFlowContainer.new()
	stats.add_theme_constant_override("h_separation", 10)
	stats.add_theme_constant_override("v_separation", 2)
	stats.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var dur := int(slot.get("durability", 0))
	var mdur := int(slot.get("maxDurability", 0))
	var dur_pct := (float(dur) * 100.0 / float(mdur)) if mdur > 0 else 0.0
	var crew := int(slot.get("crew", 0))
	var mcrew := int(ship.get("maxCrew", 0))
	var min_c := int(stype.get("minCrew", 1))
	var crew_danger := crew < min_c or (mcrew > 0 and crew * 100 < mcrew * 35)
	var guns := int(slot.get("guns", 0))
	var ammo := int(sh_d.get("ammo", 0))
	var morale := int(sh_d.get("morale", 0))
	_append_hover_stat(stats, "耐久", "%d/%d" % [dur, mdur], dur_pct < 35.0)
	_append_hover_stat(stats, "水手", "%d/%d" % [crew, mcrew], crew_danger)
	_append_hover_stat(stats, "火炮", ("%d 门 · 射程 %d" % [guns, int(sh_d.get("range", 0))]) if guns > 0 else "无")
	_append_hover_stat(stats, "弹药", str(ammo))
	_append_hover_stat(stats, "甲板", "%d%%" % morale, morale < 35)
	_hover_box.add_child(stats)

	if kind == "subordinate":
		_hover_box.add_child(Uw2WorkbenchShell.make_divider(Color(0.541, 0.365, 0.090, 0.22)))
		var f := int(sh_d.get("orders", 0))
		var orders := HFlowContainer.new()
		orders.add_theme_constant_override("h_separation", 5)
		orders.add_theme_constant_override("v_separation", 4)
		orders.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var is_atk := (f & Uw2BattleState.ShipOrder["ATTACK"]) != 0
		orders.add_child(_make_hover_pill("攻击" if is_atk else "退避", "ok" if is_atk else ""))
		orders.add_child(_make_hover_pill("炮击" if (f & Uw2BattleState.ShipOrder["GUNNERY"]) != 0 else "肉搏"))
		if (f & Uw2BattleState.ShipOrder["HAS_TARGET"]) != 0:
			var tid := int(sh_d.get("targetId", 0))
			var t_aff := int(battle.combat.ship(tid).get("affiliation", 0))
			var side_tag := "敌援" if (t_aff & Uw2BattleState.Affiliation["REINFORCEMENT_SLOT"]) != 0 else "敌"
			orders.add_child(_make_hover_pill("目标 %s·%s" % [side_tag, Uw2TextUtil.clean_text(_ship_slot_label(t_aff & Uw2BattleState.Affiliation["INDEX_MASK"]))], "err"))
		else:
			orders.add_child(_make_hover_pill("目标 委任"))
		_hover_box.add_child(orders)

	_hover_card.visible = true

# ==================== Uw2BattleScene ui_host Implementation ====================

func wait_ticks(ticks: int) -> void:
	if ticks <= 0 or not is_inside_tree():
		return
	var rem := float(ticks) * (1.0 / 60.309)
	while rem > 0.0 and is_inside_tree():
		await get_tree().process_frame
		var sp := shell_ref.speed if shell_ref != null else 1
		if sp > 0:
			rem -= minf(get_process_delta_time(), 0.05) * float(sp)

func _build_dialog_header(title: String, portrait_pid: int) -> Control:
	if portrait_pid >= 0 and game_state != null and art != null:
		var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 10); row.alignment = BoxContainer.ALIGNMENT_CENTER
		row.add_child(Uw2WorkbenchShell.make_person_portrait(art, game_state, portrait_pid, 46, 58))
		var tl := Uw2Theme.make_label(title if not title.is_empty() else Uw2TextUtil.clean_text(str(game_state.person(portrait_pid).get("givenName", ""))), 15, true, Uw2Theme.INK_DARK)
		tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row.add_child(tl)
		return row
	return Uw2Theme.make_label(title, 15, true, Uw2Theme.INK_DARK)

func show_story_notice(title: String, text: String, pic_id: int = -1, portrait_pid: int = -1) -> void:
	_hover_card.visible = false
	var prev_mode := _ui_mode
	if pic_id >= 0:
		var sh := Uw2WorkbenchShell.show_story_card(
			_modal_layer,
			art,
			title if not title.is_empty() else "战况",
			text,
			pic_id,
			"继续"
		)
		await sh.closed_modal
		_ui_mode = prev_mode
		return
	_ui_mode = "notice"

	# Character speech (no CG): float standard Uw2DialogCard at bottom-left of battlefield
	_layout_battle_dialog()
	var p_tex: Texture2D = null
	if portrait_pid >= 0 and game_state != null and art != null:
		p_tex = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(game_state.person(portrait_pid)), game_state.is_gaiden, portrait_pid)
	_battle_dialog.show_line(p_tex, title, text, true, false, true, false)
	_dialog_shield.visible = true
	_battle_dialog.play_entrance()
	await _pick_done
	_battle_dialog.hide_line()
	_dialog_shield.visible = false
	_ui_mode = prev_mode

func confirm_prompt(title: String, text: String, portrait_pid: int = -1) -> bool:
	var prompt_txt := text if not text.is_empty() else "确定？"
	var prev_mode := _ui_mode
	if portrait_pid >= 0 and _battle_dialog != null:
		_hover_card.visible = false
		_layout_battle_dialog()
		var p_tex: Texture2D = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(game_state.person(portrait_pid)), game_state.is_gaiden, portrait_pid) if (game_state != null and art != null) else null
		_battle_dialog.set_portrait(p_tex, false)
		_battle_dialog.set_speaker(title)
		_battle_dialog.set_text(prompt_txt)
		_battle_dialog.set_wait_arrow(false)
		var d_btns: Array[Button] = _battle_dialog.show_actions(["否", "是"], func(idx: int) -> void: _pick_done.emit(idx == 1), 1)
		_dialog_shield.visible = true
		_battle_dialog.visible = true
		_battle_dialog.play_entrance()
		_confirm_btns = d_btns
		_confirm_idx = 1
		if d_btns.size() > 1:
			d_btns[1].grab_focus()
		_ui_mode = "confirm"
		var d_ans := bool(await _pick_done)
		_ui_mode = prev_mode
		_confirm_btns.clear()
		_battle_dialog.clear_actions()
		_battle_dialog.visible = false
		_dialog_shield.visible = false
		return d_ans

	_clear_action_box()
	_show_action_card()
	_action_box.add_child(_build_dialog_header(title if not title.is_empty() else "确认", portrait_pid))
	var msg := Uw2Theme.make_label(prompt_txt, 14, false, Uw2Theme.INK_DARK)
	msg.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	msg.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_action_box.add_child(msg)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	_action_box.add_child(row)
	var no_b := Button.new(); no_b.text = "否"; no_b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	Uw2WorkbenchShell.style_btn(no_b, false, true)
	no_b.pressed.connect(func() -> void: _pick_done.emit(false))
	var yes_b := Button.new(); yes_b.text = "是"; yes_b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	Uw2WorkbenchShell.style_btn(yes_b, true, true)
	yes_b.pressed.connect(func() -> void: _pick_done.emit(true))
	row.add_child(no_b)
	row.add_child(yes_b)
	yes_b.grab_focus()
	_confirm_btns = [no_b, yes_b]
	_confirm_idx = 1
	_ui_mode = "confirm"
	var ans := bool(await _pick_done)
	_ui_mode = prev_mode
	_confirm_btns.clear()
	_clear_action_box()
	_show_msg_card()
	return ans

func popup_prompt(title: String, text: String, opts: Array, portrait_pid: int = -1) -> int:
	var prev_mode := _ui_mode
	if portrait_pid >= 0 and _battle_dialog != null:
		_hover_card.visible = false
		_layout_battle_dialog()
		var p_tex: Texture2D = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(game_state.person(portrait_pid)), game_state.is_gaiden, portrait_pid) if (game_state != null and art != null) else null
		var labels: Array[String] = []
		for o in opts:
			labels.append(Uw2TextUtil.clean_text(str(o)).replace("  ", ""))
		_battle_dialog.set_portrait(p_tex, false)
		_battle_dialog.set_speaker(title)
		_battle_dialog.set_text(text)
		_battle_dialog.set_wait_arrow(false)
		var d_btns: Array[Button] = _battle_dialog.show_actions(labels, func(idx: int) -> void: _pick_done.emit(idx), 0)
		_dialog_shield.visible = true
		_battle_dialog.visible = true
		_battle_dialog.play_entrance()
		_nav_btns = d_btns
		_nav_idx = 0
		if not d_btns.is_empty():
			d_btns[0].grab_focus()
		_ui_mode = "popup"
		var d_res := int(await _pick_done)
		_ui_mode = prev_mode
		_nav_btns.clear()
		_battle_dialog.clear_actions()
		_battle_dialog.visible = false
		_dialog_shield.visible = false
		return d_res

	_clear_action_box()
	_show_action_card()
	if not title.is_empty() or portrait_pid >= 0:
		_action_box.add_child(_build_dialog_header(title, portrait_pid))
	if not text.is_empty():
		var msg := Uw2Theme.make_label(text, 14, false, Uw2Theme.INK_DARK)
		msg.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_action_box.add_child(msg)
	_nav_btns.clear()
	for i in range(opts.size()):
		var idx := i
		var b := Button.new()
		b.text = str(opts[i])
		Uw2Theme.style_button(b, i == 0)
		b.mouse_entered.connect(func() -> void: _set_nav_selection(idx))
		b.pressed.connect(func() -> void: _pick_done.emit(idx))
		_action_box.add_child(b)
		_nav_btns.append(b)
	_set_nav_selection(0)
	_ui_mode = "popup"
	var res := int(await _pick_done)
	_ui_mode = prev_mode
	_nav_btns.clear()
	_clear_action_box()
	_show_msg_card()
	return res

func run_player_turn(b: Uw2BattleScene, disabled_mask: int) -> Dictionary:
	battle = b
	sync_view()
	_clear_action_box()
	_show_action_card()

	var cur := b.combat.active_ship_id
	var can_signal := (disabled_mask & (1 << 3)) == 0
	if can_signal:
		var sig_pc := PanelContainer.new()
		sig_pc.theme_type_variation = &"ActionBoxCompact"
		var sig_bar := HBoxContainer.new()
		sig_bar.add_theme_constant_override("separation", 3 if _mobile_mode else 6)
		sig_bar.alignment = BoxContainer.ALIGNMENT_CENTER
		var sig_lbl := Uw2Theme.make_label("信号" if _mobile_mode else "全舰信号", 11 if _mobile_mode else 12, true, Uw2Theme.INK_MUTED)
		sig_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		sig_bar.add_child(sig_lbl)
		var sig_pills := HBoxContainer.new()
		sig_pills.add_theme_constant_override("separation", 3 if _mobile_mode else 5)
		sig_bar.add_child(sig_pills)
		var sig_defs := [
			{"bit": Uw2BattleState.ShipOrder["RETREAT"], "on": "撤离", "off": "作战", "tone": "is-danger"},
			{"bit": Uw2BattleState.ShipOrder["CONCENTRATE"], "on": "集结", "off": "分散", "tone": "is-on"},
			{"bit": Uw2BattleState.ShipOrder["OFFENSIVE"], "on": "攻势", "off": "守势", "tone": "is-danger"},
		]
		var sync_sig := [Callable()]
		Uw2WorkbenchShell.bind_node_cleanup(sig_pc, sync_sig)
		sync_sig[0] = func() -> void:
			for c in sig_pills.get_children():
				c.queue_free()
			var f := int(b.combat.ship(cur).get("orders", 0))
			for sd in sig_defs:
				var bit := int(sd["bit"])
				var is_on := (f & bit) != 0
				var sb := Button.new()
				sb.text = str(sd["on"]) if is_on else str(sd["off"])
				_style_sig_pill_btn(sb, str(sd["tone"]) if is_on else "is-ok")
				if _mobile_mode:
					sb.custom_minimum_size = Vector2(0, 24)
					sb.add_theme_font_size_override("font_size", 11)
				sb.pressed.connect(func() -> void:
					var nf := int(b.combat.ship(cur).get("orders", 0)) ^ bit
					b.combat.ship(cur)["orders"] = nf
					var s := int(b.combat.ship(cur).get("nextShipId", 0))
					while s != 0:
						b.combat.ship(s)["orders"] = (int(b.combat.ship(s).get("orders", 0)) & ~Uw2BattleState.ShipOrder["MOVE_MASK"]) | (nf & Uw2BattleState.ShipOrder["SIGNALS"]) | (Uw2BattleState.ShipOrder["ATTACK"] if (nf & Uw2BattleState.ShipOrder["OFFENSIVE"]) != 0 else 0)
						s = int(b.combat.ship(s).get("nextShipId", 0))
					b.redraw_requested.emit()
					(sync_sig[0] as Callable).call()
				)
				sig_pills.add_child(sb)
		(sync_sig[0] as Callable).call()
		sig_pc.add_child(sig_bar)
		_action_box.add_child(sig_pc)

	var head := HBoxContainer.new()
	head.add_child(Uw2Theme.make_label("战斗指令", 15, true, Uw2Theme.INK_DARK))
	_action_box.add_child(head)

	var grid := GridContainer.new()
	grid.columns = 2
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 5 if _mobile_mode else 8)
	grid.add_theme_constant_override("v_separation", 5 if _mobile_mode else 8)
	_action_box.add_child(grid)

	var click_handler := func(hit: Dictionary) -> void:
		if str(hit.get("kind", "")) == "subordinate":
			_pick_done.emit({"cmd": -1, "shipPtr": int(hit.get("ptr", 0))})
		else:
			_pick_done.emit({"cmd": -1, "inspectShipPtr": int(hit.get("ptr", 0))})

	if stage != null and not stage.ship_clicked.is_connected(click_handler):
		stage.ship_clicked.connect(click_handler)

	var cmd_indices: Array = [0, 1, 2, 5, 6, 7]
	_nav_btns.clear()
	var first_idx := -1
	for i in range(cmd_indices.size()):
		var cmd_idx: int = int(cmd_indices[i])
		var nav_pos := i
		var dis: bool = (disabled_mask & (1 << cmd_idx)) != 0
		var btn := Button.new()
		btn.text = _cmd_label(cmd_idx)
		btn.disabled = dis
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		_style_cmd_btn(btn, false)
		if _mobile_mode:
			btn.custom_minimum_size = Vector2(0, 30)
			btn.add_theme_font_size_override("font_size", 12)
		btn.mouse_entered.connect(func() -> void:
			if not dis:
				_set_nav_selection(nav_pos)
		)
		btn.pressed.connect(func() -> void: _pick_done.emit({"cmd": cmd_idx}))
		grid.add_child(btn)
		_nav_btns.append(btn)
		if first_idx < 0 and not dis:
			first_idx = nav_pos
	if first_idx >= 0:
		_set_nav_selection(first_idx)

	var prev_mode := _ui_mode
	_ui_mode = "turn"
	var picked: Dictionary = await _pick_done
	_ui_mode = prev_mode
	_nav_btns.clear()
	if stage != null and stage.ship_clicked.is_connected(click_handler):
		stage.ship_clicked.disconnect(click_handler)
	_clear_action_box()
	_show_msg_card()
	return picked

func pick_battle_cell(b: Uw2BattleScene) -> int:
	battle = b
	b.pick_active = true
	b.pick_cursor = int(b.combat.ship(b.combat.active_ship_id).get("cell", -1))
	_picking_cell = true
	_show_msg_card()
	_msg_cancel_btn.visible = true

	var on_cell := func(c: int) -> void:
		if _picking_cell:
			_picking_cell = false
			_pick_done.emit(c)
	var on_cancel := func() -> void:
		if _picking_cell:
			_picking_cell = false
			_pick_done.emit(-1)

	if stage != null:
		stage.cell_picked.connect(on_cell, CONNECT_ONE_SHOT)
		stage.cancel_picked.connect(on_cancel, CONNECT_ONE_SHOT)

	var prev_mode := _ui_mode
	_ui_mode = "pick_cell"
	var cell := int(await _pick_done)
	_ui_mode = prev_mode
	b.pick_active = false
	b.pick_cursor = -1
	_picking_cell = false
	_msg_cancel_btn.visible = false
	if stage != null:
		if stage.cell_picked.is_connected(on_cell):
			stage.cell_picked.disconnect(on_cell)
		if stage.cancel_picked.is_connected(on_cancel):
			stage.cancel_picked.disconnect(on_cancel)
	return cell

func open_signal_panel(b: Uw2BattleScene, ship_ptr: int) -> void:
	battle = b
	var prev_mode := _ui_mode
	_ui_mode = "signal"
	while true:
		_clear_action_box()
		_show_action_card()
		var cur_f := int(b.combat.ship(ship_ptr).get("orders", 0))
		var head := HBoxContainer.new()
		var tl := Uw2Theme.make_label("全舰信号", 15, true, Uw2Theme.INK_DARK)
		tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var done_b := Button.new(); done_b.text = "确定"
		Uw2Theme.style_button(done_b, true)
		done_b.pressed.connect(func() -> void: _pick_done.emit(1))
		head.add_child(tl); head.add_child(done_b)
		_action_box.add_child(head)

		var defs := [
			["行动", ("撤离" if (cur_f & Uw2BattleState.ShipOrder["RETREAT"]) != 0 else "继续作战"), Uw2BattleState.ShipOrder["RETREAT"]],
			["阵形", ("集结" if (cur_f & Uw2BattleState.ShipOrder["CONCENTRATE"]) != 0 else "分散"), Uw2BattleState.ShipOrder["CONCENTRATE"]],
			["态势", ("攻势" if (cur_f & Uw2BattleState.ShipOrder["OFFENSIVE"]) != 0 else "守势"), Uw2BattleState.ShipOrder["OFFENSIVE"]],
		]
		for d in defs:
			var bit := int(d[2])
			var btn := Button.new()
			btn.text = "%s：%s" % [str(d[0]), str(d[1])]
			Uw2Theme.style_button(btn, (cur_f & bit) != 0)
			btn.pressed.connect(func() -> void:
				b.combat.ship(ship_ptr)["orders"] = int(b.combat.ship(ship_ptr).get("orders", 0)) ^ bit
				_pick_done.emit(0)
			)
			_action_box.add_child(btn)

		var res := int(await _pick_done)
		if res == 1:
			break
	_ui_mode = prev_mode
	_clear_action_box()
	_show_msg_card()

func open_ship_orders(b: Uw2BattleScene, start_ptr: int) -> void:
	battle = b
	var cur_b := start_ptr
	var prev_mode := _ui_mode
	while true:
		b.selected_ship = cur_b
		b.redraw_requested.emit()
		var sh := b.combat.ship(cur_b)
		var slot := Uw2WorldHelpers.ship_slot_by_ref(game_state, int(sh.get("slotRef", 0)))
		var ship_rec := game_state.ship(int(slot.get("ship", 0)))
		var sidx := int(sh.get("affiliation", 0)) & Uw2BattleState.Affiliation["INDEX_MASK"]
		var slabel := "%s %s" % [("旗舰" if sidx == 0 else "%d号" % sidx), Uw2TextUtil.clean_text(str(ship_rec.get("name", "")))]

		var subs: Array[int] = []
		var fl_id := int(b.combat.fleet(b.combat.active_fleet_id).get("flagshipId", 0))
		var s_iter := int(b.combat.ship(fl_id).get("nextShipId", 0))
		while s_iter != 0:
			if b.alive(s_iter):
				subs.append(s_iter)
			s_iter = int(b.combat.ship(s_iter).get("nextShipId", 0))

		_clear_action_box()
		_show_action_card()
		if _mobile_mode:
			_action_box.add_theme_constant_override("separation", 4)
		var head := HBoxContainer.new()
		head.add_theme_constant_override("separation", 3 if _mobile_mode else 4)
		head.alignment = BoxContainer.ALIGNMENT_CENTER
		var tl := Uw2Theme.make_label(slabel, 12 if _mobile_mode else 13, true, Uw2Theme.INK_DARK)
		tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tl.clip_text = true
		tl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		head.add_child(tl)
		if subs.size() > 1:
			var sub_i := subs.find(cur_b)
			if sub_i < 0:
				sub_i = 0
			var b_prev := Button.new(); b_prev.text = ""; b_prev.icon = Uw2VectorIcon.make_texture("tri_left", 10, Color("#241506")); b_prev.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER; Uw2WorkbenchShell.style_btn(b_prev, false, true)
			b_prev.custom_minimum_size = Vector2(22 if _mobile_mode else 26, 24 if _mobile_mode else 26)
			var prev_ptr := subs[posmod(sub_i - 1, subs.size())]
			b_prev.pressed.connect(func() -> void: _pick_done.emit({"type": "switchShip", "shipPtr": prev_ptr}))
			var b_next := Button.new(); b_next.text = ""; b_next.icon = Uw2VectorIcon.make_texture("tri_right", 10, Color("#241506")); b_next.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER; Uw2WorkbenchShell.style_btn(b_next, false, true)
			b_next.custom_minimum_size = Vector2(22 if _mobile_mode else 26, 24 if _mobile_mode else 26)
			var next_ptr := subs[posmod(sub_i + 1, subs.size())]
			b_next.pressed.connect(func() -> void: _pick_done.emit({"type": "switchShip", "shipPtr": next_ptr}))
			head.add_child(b_prev); head.add_child(b_next)
		var b_det := Button.new(); b_det.text = "详情"; Uw2WorkbenchShell.style_btn(b_det, false, true)
		var b_done := Button.new(); b_done.text = "完成"; Uw2WorkbenchShell.style_btn(b_done, true, true)
		if _mobile_mode:
			for hb_m in [b_det, b_done]:
				(hb_m as Button).custom_minimum_size = Vector2(0, 24)
				(hb_m as Button).add_theme_font_size_override("font_size", 11)
		b_det.pressed.connect(func() -> void: _pick_done.emit({"type": "inspect", "shipPtr": cur_b}))
		b_done.pressed.connect(func() -> void: _pick_done.emit({"type": "done"}))
		head.add_child(b_det); head.add_child(b_done)
		_action_box.add_child(head)

		var stat_pc := Uw2WorkbenchShell.make_action_box(4, true)
		var stat := Uw2Theme.make_label("耐久 %d/%d  水手 %d/%d  火炮 %d门  弹药 %d  甲板 %d%%" % [
			int(slot.get("durability", 0)), int(slot.get("maxDurability", 0)),
			int(slot.get("crew", 0)), int(ship_rec.get("maxCrew", 0)),
			int(slot.get("guns", 0)), int(sh.get("ammo", 0)), int(sh.get("morale", 0)),
		], 11, false, Uw2Theme.INK_MUTED)
		stat.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		stat_pc["box"].add_child(stat)
		_action_box.add_child(stat_pc["panel"])

		var f := int(sh.get("orders", 0))
		var r1_pc := Uw2WorkbenchShell.make_action_box(4, true)
		var r1 := HBoxContainer.new(); r1.add_theme_constant_override("separation", 3 if _mobile_mode else 4); r1.alignment = BoxContainer.ALIGNMENT_CENTER
		var r1_lbl := Uw2Theme.make_label("策略", 11 if _mobile_mode else 12, true, Uw2Theme.INK_MUTED); r1_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		r1.add_child(r1_lbl)
		var ba := Button.new(); ba.text = "攻击"
		var br := Button.new(); br.text = "退避"
		Uw2WorkbenchShell.style_btn(ba, (f & Uw2BattleState.ShipOrder["ATTACK"]) != 0, true)
		Uw2WorkbenchShell.style_btn(br, (f & Uw2BattleState.ShipOrder["ATTACK"]) == 0, true)
		if _mobile_mode:
			for bm_1 in [ba, br]:
				(bm_1 as Button).custom_minimum_size = Vector2(0, 24)
				(bm_1 as Button).add_theme_font_size_override("font_size", 11)
		ba.pressed.connect(func() -> void:
			b.combat.ship(cur_b)["orders"] = int(b.combat.ship(cur_b).get("orders", 0)) | Uw2BattleState.ShipOrder["OFFENSIVE"] | Uw2BattleState.ShipOrder["ATTACK"]
			_pick_done.emit({"type": "refresh"})
		)
		br.pressed.connect(func() -> void:
			b.combat.ship(cur_b)["orders"] = int(b.combat.ship(cur_b).get("orders", 0)) & ~(Uw2BattleState.ShipOrder["OFFENSIVE"] | Uw2BattleState.ShipOrder["ATTACK"])
			_pick_done.emit({"type": "refresh"})
		)
		r1.add_child(ba); r1.add_child(br)
		r1_pc["box"].add_child(r1); _action_box.add_child(r1_pc["panel"])

		var r2_pc := Uw2WorkbenchShell.make_action_box(4, true)
		var r2 := HBoxContainer.new(); r2.add_theme_constant_override("separation", 3 if _mobile_mode else 4); r2.alignment = BoxContainer.ALIGNMENT_CENTER
		var r2_lbl := Uw2Theme.make_label("战术", 11 if _mobile_mode else 12, true, Uw2Theme.INK_MUTED); r2_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		r2.add_child(r2_lbl)
		var bg := Button.new(); bg.text = "炮击"
		var bm := Button.new(); bm.text = "肉搏"
		Uw2WorkbenchShell.style_btn(bg, (f & Uw2BattleState.ShipOrder["GUNNERY"]) != 0, true)
		Uw2WorkbenchShell.style_btn(bm, (f & Uw2BattleState.ShipOrder["GUNNERY"]) == 0, true)
		if _mobile_mode:
			for bm_2 in [bg, bm]:
				(bm_2 as Button).custom_minimum_size = Vector2(0, 24)
				(bm_2 as Button).add_theme_font_size_override("font_size", 11)
		bg.pressed.connect(func() -> void:
			b.combat.ship(cur_b)["orders"] = int(b.combat.ship(cur_b).get("orders", 0)) | Uw2BattleState.ShipOrder["GUNNERY"]
			_pick_done.emit({"type": "refresh"})
		)
		bm.pressed.connect(func() -> void:
			b.combat.ship(cur_b)["orders"] = int(b.combat.ship(cur_b).get("orders", 0)) & ~Uw2BattleState.ShipOrder["GUNNERY"]
			_pick_done.emit({"type": "refresh"})
		)
		r2.add_child(bg); r2.add_child(bm)
		r2_pc["box"].add_child(r2); _action_box.add_child(r2_pc["panel"])

		var r3_pc := Uw2WorkbenchShell.make_action_box(4, true)
		var r3 := HBoxContainer.new(); r3.add_theme_constant_override("separation", 3 if _mobile_mode else 4); r3.alignment = BoxContainer.ALIGNMENT_CENTER
		var r3_lbl := Uw2Theme.make_label("目标", 11 if _mobile_mode else 12, true, Uw2Theme.INK_MUTED); r3_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		r3.add_child(r3_lbl)
		var has_tgt := (f & Uw2BattleState.ShipOrder["HAS_TARGET"]) != 0
		var tgt_txt := "委任"
		if has_tgt:
			var tid := int(sh.get("targetId", 0))
			var t_aff := int(b.combat.ship(tid).get("affiliation", 0))
			var side_tag := "敌援" if (t_aff & Uw2BattleState.Affiliation["REINFORCEMENT_SLOT"]) != 0 else "敌"
			tgt_txt = "%s·%s" % [side_tag, Uw2TextUtil.clean_text(_ship_slot_label(t_aff & Uw2BattleState.Affiliation["INDEX_MASK"]))]
		r3.add_child(Uw2WorkbenchShell.make_pill(tgt_txt, "err" if has_tgt else "", _mobile_mode))
		var bp := Button.new(); bp.text = "更换" if has_tgt else "指定"
		Uw2WorkbenchShell.style_btn(bp, false, true)
		if _mobile_mode:
			bp.custom_minimum_size = Vector2(0, 24)
			bp.add_theme_font_size_override("font_size", 11)
		bp.pressed.connect(func() -> void: _pick_done.emit({"type": "pickTarget"}))
		r3.add_child(bp)
		if has_tgt:
			var bc := Button.new(); bc.text = "清除"; Uw2WorkbenchShell.style_btn(bc, false, true)
			if _mobile_mode:
				bc.custom_minimum_size = Vector2(0, 24)
				bc.add_theme_font_size_override("font_size", 11)
			bc.pressed.connect(func() -> void:
				b.combat.ship(cur_b)["orders"] = int(b.combat.ship(cur_b).get("orders", 0)) & ~Uw2BattleState.ShipOrder["HAS_TARGET"]
				b.combat.ship(cur_b)["targetId"] = 0
				_pick_done.emit({"type": "refresh"})
			)
			r3.add_child(bc)
		r3_pc["box"].add_child(r3); _action_box.add_child(r3_pc["panel"])

		var ord_click := func(hit: Dictionary) -> void:
			var ptr := int(hit.get("ptr", 0))
			if str(hit.get("kind", "")) == "subordinate" and ptr != cur_b:
				_pick_done.emit({"type": "switchShip", "shipPtr": ptr})
			elif str(hit.get("kind", "")) != "subordinate":
				_pick_done.emit({"type": "inspect", "shipPtr": ptr})
		if stage != null and not stage.ship_clicked.is_connected(ord_click):
			stage.ship_clicked.connect(ord_click)

		_ui_mode = "orders"
		var act: Dictionary = await _pick_done
		if stage != null and stage.ship_clicked.is_connected(ord_click):
			stage.ship_clicked.disconnect(ord_click)
		var t := str(act.get("type", "done"))
		if t == "done":
			break
		if t == "switchShip" and int(act.get("shipPtr", 0)) > 0:
			cur_b = int(act["shipPtr"])
			continue
		if t == "inspect":
			await open_battle_info(b, int(act.get("shipPtr", cur_b)))
		elif t == "pickTarget":
			var tid := await _pick_enemy_ship(b)
			if tid != 0:
				b.combat.ship(cur_b)["orders"] = int(b.combat.ship(cur_b)["orders"]) | Uw2BattleState.ShipOrder["HAS_TARGET"]
				b.combat.ship(cur_b)["targetId"] = tid
			else:
				b.combat.ship(cur_b)["orders"] = int(b.combat.ship(cur_b)["orders"]) & ~Uw2BattleState.ShipOrder["HAS_TARGET"]
	_ui_mode = prev_mode
	b.selected_ship = 0
	b.hover_ship = 0
	_clear_action_box()
	_show_msg_card()

func _pick_enemy_ship(b: Uw2BattleScene) -> int:
	b.mv_fill(0)
	b.marks.clear()
	var E := b.enemy_side(b.combat.active_ship_id)
	for _k in range(2):
		var ship := int(b.combat.fleet(E).get("flagshipId", 0))
		while ship != 0:
			if b.alive(ship):
				var p := b.pos(ship)
				if b.in_view(p.x, p.y):
					b.mark(p.x, p.y, 2)
					b.combat.movement[int(b.combat.ship(ship).get("cell", 0))] |= Uw2BattleState.MoveCell["MARKED"]
			ship = int(b.combat.ship(ship).get("nextShipId", 0))
		E += 2
	b._set_msg(messages.message_string(0x306) if messages != null else "")
	var cell := -1
	while true:
		cell = await pick_battle_cell(b)
		if cell < 0:
			b.redraw()
			return 0
		if (b.combat.movement[cell] & Uw2BattleState.MoveCell["MARKED"]) != 0:
			break
	b.redraw()
	E = b.enemy_side(b.combat.active_ship_id)
	for _k in range(2):
		var ship := int(b.combat.fleet(E).get("flagshipId", 0))
		while ship != 0:
			if b.alive(ship) and int(b.combat.ship(ship).get("cell", 0)) == cell:
				return ship
			ship = int(b.combat.ship(ship).get("nextShipId", 0))
		E += 2
	return 0

func open_belongings() -> void:
	if _belongings_handler.is_valid():
		await _belongings_handler.call()
	else:
		belongings_requested.emit()

func run_battle_leftovers(b: Uw2BattleScene, types: Array, amt: Array) -> void:
	_hover_card.visible = false
	var lsh := Uw2ShipyardParts.run_leftovers(_modal_layer, b.sea.buildings, types, amt, Callable())
	if lsh != null:
		await lsh.closed_modal

func open_battle_info(b: Uw2BattleScene, ship_ptr: int = 0) -> void:
	battle = b
	_hover_card.visible = false
	var shell := Uw2BattleInfoModal.open(_modal_layer, game_state, art, b, ship_ptr)
	var prev_mode := _ui_mode
	_ui_mode = "info"
	await shell.closed_modal
	_ui_mode = prev_mode

func run_capture_select(b: Uw2BattleScene, cap_list: Array, left: int) -> Array:
	battle = b
	_hover_card.visible = false
	var prev_mode := _ui_mode
	_ui_mode = "capture"
	var out: Array = await Uw2BattleCaptureModal.run(_modal_layer, game_state, art, b, cap_list, left)
	_ui_mode = prev_mode
	return out

func run_duel_for_battle(atk_cap: int, def_cap: int, initiator: int, init_hp: int, player_challenged: int) -> int:
	var prev_mode := _ui_mode
	_ui_mode = ""
	await _fade_black(true, 0.25)
	var duel := Uw2DuelScene.new(game_state, rng, audio)
	duel.configure(game_state.person(atk_cap), atk_cap, game_state.person(def_cap), def_cap, initiator, init_hp)
	var modal := Uw2DuelModal.new()
	modal.setup(duel, art, shell_ref)
	_modal_layer.add_child(modal)
	await _fade_black(false, 0.22)
	var hp_res := await modal.run_duel_loop(true)
	var won := duel.apply_exp(player_challenged)
	await _fade_black(true, 0.22)
	modal.queue_free()
	await _fade_black(false, 0.22)
	_ui_mode = prev_mode
	if won:
		await show_story_notice("", "击败对手。")
	return hp_res

func _fade_black(to_black: bool, dur: float) -> void:
	if _fade_rect == null:
		return
	_fade_rect.visible = true
	_fade_rect.mouse_filter = Control.MOUSE_FILTER_STOP
	var tw := create_tween()
	tw.tween_property(_fade_rect, "color:a", 1.0 if to_black else 0.0, dur)
	await tw.finished
	if not to_black:
		_fade_rect.visible = false
		_fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
