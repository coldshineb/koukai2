class_name Uw2Shell
extends Control
## Pause badge, system menu, speed strip helpers, and notice/toast stack

const TOPBAR_H := 0.0

signal speed_changed(speed: int)
signal open_expedition_requested
signal open_tutorial_requested
signal open_save_requested
signal open_settings_requested
signal return_to_title_requested
signal touch_dir_changed(dir_idx: int, down: bool)
signal touch_back_requested

var prefs: Uw2Prefs
var audio: Uw2AudioManager

var speed: int = 1
var auto_pause_depth: int = 0:
	set(val):
		var next := maxi(0, val)
		if auto_pause_depth == next:
			return
		auto_pause_depth = next
		_sync_touch_visibility()
var _sea_paused: bool = false
var _active_system_menu: Uw2WorkbenchShell = null
var _pause_badge: PanelContainer
var _toast_panel: PanelContainer
var _toast_lbl: Label
var _notice_stack: VBoxContainer
var _toast_timer: float = 0.0
var _toast_tw: Tween
var _title_mode: bool = false
var _touch_enabled: bool = false
var _touch_ext_hidden: bool = false
var _touch_battle_mode: bool = false
var _touch_layer: CanvasLayer
var _touch_hud: Control
var _touch_dpad: Control
var _touch_actions: HBoxContainer
var _touch_pad_btn: Button
var _touch_dir_btns: Dictionary = {}
var _touch_active_dirs: Dictionary = {}

func setup(p_prefs: Uw2Prefs, p_audio: Uw2AudioManager) -> void:
	prefs = p_prefs
	audio = p_audio

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_pause_badge()
	_build_touch_hud()
	_build_toast()
	resized.connect(_layout_touch_hud)
	resized.connect(_layout_notice_stack)
	visibility_changed.connect(_sync_touch_visibility)
	Uw2WorkbenchShell.register_stack_listener(_sync_touch_visibility)
	sync_from_prefs()
	_touch_enabled = OS.has_feature("android") or OS.has_feature("ios") or DisplayServer.is_touchscreen_available()
	_sync_touch_visibility()
	_layout_touch_hud()
	_layout_notice_stack()

func _exit_tree() -> void:
	Uw2WorkbenchShell.unregister_stack_listener(_sync_touch_visibility)

func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT or what == NOTIFICATION_WM_WINDOW_FOCUS_OUT:
		clear_touch_dirs()
	elif what == NOTIFICATION_VISIBILITY_CHANGED:
		_sync_touch_visibility()

func _build_touch_hud() -> void:
	# Dedicated CanvasLayer above game stages so touch controls are never occluded by port/sea/battle input
	_touch_layer = CanvasLayer.new()
	_touch_layer.layer = 10
	_touch_layer.visible = false
	add_child(_touch_layer)

	_touch_hud = Control.new()
	_touch_hud.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_touch_hud.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_touch_hud.theme = Uw2Theme.get_shared_theme()
	_touch_hud.visible = false
	_touch_layer.add_child(_touch_hud)

	_touch_dpad = Control.new()
	_touch_dpad.visible = false
	_touch_dpad.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_touch_hud.add_child(_touch_dpad)

	var grid := GridContainer.new()
	grid.columns = 3
	grid.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	grid.add_theme_constant_override("h_separation", 5)
	grid.add_theme_constant_override("v_separation", 5)
	grid.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_touch_dpad.add_child(grid)

	# 3x3 cross grid (.uw2-dpad-up/left/right/down)
	var cells: Array = [
		-1, 0, -1,
		3, -1, 1,
		-1, 2, -1,
	]
	var icon_kinds := {0: "tri_up", 1: "tri_right", 2: "tri_down", 3: "tri_left"}
	for cell_dir in cells:
		if int(cell_dir) < 0:
			var sp := Control.new()
			sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			sp.size_flags_vertical = Control.SIZE_EXPAND_FILL
			sp.mouse_filter = Control.MOUSE_FILTER_IGNORE
			grid.add_child(sp)
			continue
		var dir_idx := int(cell_dir)
		var btn := Button.new()
		btn.text = ""
		btn.icon = Uw2VectorIcon.make_texture(str(icon_kinds[dir_idx]), 18, Uw2Theme.GOLD_BRIGHT)
		btn.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		btn.focus_mode = Control.FOCUS_NONE
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		btn.size_flags_vertical = Control.SIZE_EXPAND_FILL
		btn.theme_type_variation = &"TouchDpadBtn"
		btn.set_meta("uw2_no_hover_fx", true)
		btn.set_meta("uw2_touch_dpad_btn", true)
		btn.gui_input.connect(func(ev: InputEvent) -> void:
			if ev is InputEventScreenTouch:
				var st := ev as InputEventScreenTouch
				_set_touch_dir(dir_idx, st.pressed)
				btn.accept_event()
			elif ev is InputEventMouseButton:
				var mb := ev as InputEventMouseButton
				if mb.button_index == MOUSE_BUTTON_LEFT:
					_set_touch_dir(dir_idx, mb.pressed)
					btn.accept_event()
		)
		btn.mouse_exited.connect(func() -> void:
			if _touch_active_dirs.has(dir_idx):
				_set_touch_dir(dir_idx, false)
		)
		grid.add_child(btn)
		_touch_dir_btns[dir_idx] = btn

	_touch_actions = HBoxContainer.new()
	_touch_actions.add_theme_constant_override("separation", 8)
	_touch_actions.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_touch_hud.add_child(_touch_actions)

	_touch_pad_btn = Button.new()
	_touch_pad_btn.text = "方向盘"
	_touch_pad_btn.focus_mode = Control.FOCUS_NONE
	_touch_pad_btn.theme_type_variation = &"TouchPill"
	_touch_pad_btn.pressed.connect(func() -> void:
		var next_vis := not _touch_dpad.visible
		_touch_dpad.visible = next_vis
		_touch_pad_btn.theme_type_variation = &"TouchPillActive" if next_vis else &"TouchPill"
		if not next_vis:
			clear_touch_dirs()
	)
	_touch_actions.add_child(_touch_pad_btn)

	var back_btn := Button.new()
	back_btn.text = "右键 / 返回"
	back_btn.focus_mode = Control.FOCUS_NONE
	back_btn.theme_type_variation = &"TouchPill"
	back_btn.pressed.connect(func() -> void:
		touch_back_requested.emit()
	)
	_touch_actions.add_child(back_btn)

func _set_touch_dir(dir_idx: int, down: bool) -> void:
	var blocked := (not visible) or (not is_visible_in_tree()) or _title_mode or auto_pause_depth > 0 or _touch_ext_hidden or Uw2WorkbenchShell.has_open_modal()
	var active := down and not blocked
	var btn: Button = _touch_dir_btns.get(dir_idx, null)
	if active:
		if _touch_active_dirs.has(dir_idx):
			return
		_touch_active_dirs[dir_idx] = true
		Uw2MobileTouchController.dpad_hold_count = _touch_active_dirs.size()
		if is_instance_valid(btn):
			btn.theme_type_variation = &"TouchDpadBtnActive"
		touch_dir_changed.emit(dir_idx, true)
	else:
		if _touch_active_dirs.has(dir_idx):
			_touch_active_dirs.erase(dir_idx)
			Uw2MobileTouchController.dpad_hold_count = _touch_active_dirs.size()
			touch_dir_changed.emit(dir_idx, false)
		if is_instance_valid(btn):
			btn.theme_type_variation = &"TouchDpadBtn"

func clear_touch_dirs() -> void:
	for dir_idx in _touch_active_dirs.keys():
		touch_dir_changed.emit(int(dir_idx), false)
	_touch_active_dirs.clear()
	Uw2MobileTouchController.dpad_hold_count = 0
	for dir_idx in _touch_dir_btns:
		var b: Button = _touch_dir_btns[dir_idx]
		if is_instance_valid(b):
			b.theme_type_variation = &"TouchDpadBtn"

func _layout_touch_hud() -> void:
	var vp_sz := size if size.x > 0.0 else (get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0))
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var s_l := float(safe["left"])
	var s_b := float(safe["bottom"])
	if _touch_dpad == null or _touch_actions == null:
		return
	var narrow := vp_sz.x < 860.0 or vp_sz.y < 540.0
	var pad_sz := 140.0 if narrow else 156.0
	var pad_x := (10.0 if narrow else 14.0) + s_l
	var pad_bot := (92.0 if narrow else 106.0) + s_b
	_touch_dpad.anchor_left = 0.0; _touch_dpad.anchor_right = 0.0
	_touch_dpad.anchor_top = 1.0; _touch_dpad.anchor_bottom = 1.0
	_touch_dpad.offset_left = pad_x; _touch_dpad.offset_right = pad_x + pad_sz
	_touch_dpad.offset_top = -(pad_bot + pad_sz); _touch_dpad.offset_bottom = -pad_bot
	_touch_actions.add_theme_constant_override("separation", 5 if narrow else 8)
	_touch_actions.reset_size()
	if _touch_battle_mode:
		_touch_actions.anchor_left = 0.0; _touch_actions.anchor_right = 0.0
		_touch_actions.anchor_top = 1.0; _touch_actions.anchor_bottom = 1.0
		_touch_actions.offset_left = 6.0 + s_l; _touch_actions.offset_right = 6.0 + s_l + maxf(160.0, _touch_actions.get_combined_minimum_size().x)
		_touch_actions.offset_top = -(34.0 + s_b); _touch_actions.offset_bottom = -(4.0 + s_b)
	elif narrow:
		_touch_actions.anchor_left = 0.0; _touch_actions.anchor_right = 0.0
		_touch_actions.anchor_top = 1.0; _touch_actions.anchor_bottom = 1.0
		_touch_actions.offset_left = 60.0 + s_l; _touch_actions.offset_right = 60.0 + s_l + maxf(160.0, _touch_actions.get_combined_minimum_size().x)
		_touch_actions.offset_top = -(36.0 + s_b); _touch_actions.offset_bottom = -(6.0 + s_b)
	else:
		var w := maxf(180.0, _touch_actions.get_combined_minimum_size().x)
		_touch_actions.anchor_left = 0.5; _touch_actions.anchor_right = 0.5
		_touch_actions.anchor_top = 1.0; _touch_actions.anchor_bottom = 1.0
		_touch_actions.offset_left = -w * 0.5; _touch_actions.offset_right = w * 0.5
		_touch_actions.offset_top = -(38.0 + s_b); _touch_actions.offset_bottom = -(8.0 + s_b)

func _sync_touch_visibility() -> void:
	if _touch_hud == null:
		return
	var shell_vis := visible and is_visible_in_tree()
	var show_it := _touch_enabled and shell_vis and (not _title_mode) and (auto_pause_depth <= 0) and (not _touch_ext_hidden) and (not Uw2WorkbenchShell.has_open_modal())
	_touch_hud.visible = show_it
	if _touch_layer != null:
		_touch_layer.visible = show_it
	if not show_it:
		clear_touch_dirs()

func set_touch_assist_enabled(on: bool) -> void:
	_touch_enabled = on
	_sync_touch_visibility()
	_layout_touch_hud()

func set_touch_hud_hidden(hidden: bool) -> void:
	_touch_ext_hidden = hidden
	_sync_touch_visibility()

func set_touch_battle_mode(in_battle: bool) -> void:
	_touch_battle_mode = in_battle
	_layout_touch_hud()

func set_touch_dpad_expanded(open: bool) -> void:
	if _touch_dpad == null or _touch_pad_btn == null:
		return
	_touch_dpad.visible = open
	_touch_pad_btn.theme_type_variation = &"TouchPillActive" if open else &"TouchPill"
	if not open:
		clear_touch_dirs()

static func make_hud_pill_panel_style() -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.082, 0.157, 0.267, 0.94)
	sb.border_color = Color("#b89143")
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(2)
	sb.content_margin_left = 0
	sb.content_margin_right = 0
	sb.content_margin_top = 0
	sb.content_margin_bottom = 0
	sb.shadow_size = 6
	sb.shadow_offset = Vector2(0, 2)
	sb.shadow_color = Color(0, 0, 0, 0.36)
	return sb

static func _make_seg_btn_style(bg: Color) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.set_border_width_all(0)
	sb.set_corner_radius_all(0)
	sb.content_margin_left = 8
	sb.content_margin_right = 8
	sb.content_margin_top = 3
	sb.content_margin_bottom = 3
	return sb

static func make_hud_menu_pill(on_pressed: Callable) -> Dictionary:
	var panel := PanelContainer.new()
	panel.mouse_filter = Control.MOUSE_FILTER_STOP
	panel.add_theme_stylebox_override("panel", make_hud_pill_panel_style())
	var b := Button.new()
	b.focus_mode = Control.FOCUS_NONE
	b.text = "菜单"
	b.icon = Uw2VectorIcon.make_texture("menu", 13, Color("#f0e3c4"))
	b.add_theme_constant_override("h_separation", 5)
	b.custom_minimum_size = Vector2(68, 26)
	b.add_theme_font_override("font", Uw2Theme._get_raw_family_font("sans", true))
	b.add_theme_font_size_override("font_size", 12)
	b.add_theme_color_override("font_color", Color("#f0e3c4"))
	b.add_theme_color_override("font_hover_color", Color("#fff6dc"))
	b.add_theme_color_override("font_pressed_color", Color("#fff6dc"))
	b.add_theme_color_override("font_focus_color", Color("#f0e3c4"))
	b.add_theme_stylebox_override("normal", _make_seg_btn_style(Color(0, 0, 0, 0)))
	b.add_theme_stylebox_override("hover", _make_seg_btn_style(Color(0.902, 0.776, 0.486, 0.18)))
	b.add_theme_stylebox_override("pressed", _make_seg_btn_style(Color(0.902, 0.776, 0.486, 0.28)))
	b.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	Uw2Theme.set_interactive_cursor(b, true)
	b.pressed.connect(func() -> void:
		if on_pressed.is_valid():
			on_pressed.call()
	)
	panel.add_child(b)
	return {"panel": panel, "button": b}

static func make_speed_strip(on_pick: Callable, cur_speed: int = 1) -> Dictionary:
	var panel := PanelContainer.new()
	panel.mouse_filter = Control.MOUSE_FILTER_STOP
	panel.add_theme_stylebox_override("panel", make_hud_pill_panel_style())
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 0)
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	panel.add_child(row)
	var sans_bold := Uw2Theme._get_raw_family_font("sans", true)
	var btns: Dictionary = {}
	var specs := [[0, ""], [1, "1x"], [2, "2x"], [4, "4x"]]
	for i in range(specs.size()):
		if i > 0:
			var div := ColorRect.new()
			div.custom_minimum_size = Vector2(1, 16)
			div.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			div.color = Color(0.722, 0.569, 0.263, 0.34)
			div.mouse_filter = Control.MOUSE_FILTER_IGNORE
			row.add_child(div)
		var sp_val: int = specs[i][0]
		var b := Button.new()
		b.focus_mode = Control.FOCUS_NONE
		b.text = str(specs[i][1])
		b.custom_minimum_size = Vector2(34 if sp_val == 0 else 36, 26)
		b.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		b.set_meta("uw2_no_hover_fx", true)
		if sp_val == 0:
			b.icon_alignment = HORIZONTAL_ALIGNMENT_CENTER
		else:
			if sans_bold != null:
				b.add_theme_font_override("font", sans_bold)
			b.add_theme_font_size_override("font_size", 12)
		b.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
		b.pressed.connect(func() -> void:
			if on_pick.is_valid():
				on_pick.call(sp_val)
		)
		row.add_child(b)
		btns[sp_val] = b
	sync_speed_strip(btns, cur_speed)
	return {"panel": panel, "buttons": btns}

static func sync_speed_strip(btns: Dictionary, cur_speed: int) -> void:
	for sp_val in btns:
		var b: Button = btns[sp_val] as Button
		if not is_instance_valid(b):
			continue
		var active := int(sp_val) == cur_speed
		var bg_n := Color("#c8a258") if active else Color(0, 0, 0, 0)
		var bg_h := Color("#dab66c") if active else Color(0.902, 0.776, 0.486, 0.18)
		var bg_p := Color("#b89143") if active else Color(0.902, 0.776, 0.486, 0.28)
		var fg := Color("#161108") if active else Color("#ede0c2")
		var fg_dis := Color(fg.r, fg.g, fg.b, 0.45)
		b.add_theme_stylebox_override("normal", _make_seg_btn_style(bg_n))
		b.add_theme_stylebox_override("hover", _make_seg_btn_style(bg_h))
		b.add_theme_stylebox_override("pressed", _make_seg_btn_style(bg_p))
		b.add_theme_stylebox_override("hover_pressed", _make_seg_btn_style(bg_p))
		b.add_theme_stylebox_override("disabled", _make_seg_btn_style(Color(bg_n.r, bg_n.g, bg_n.b, bg_n.a * 0.55)))
		b.add_theme_color_override("font_color", fg)
		b.add_theme_color_override("font_hover_color", Color("#161108") if active else Color("#fff6dc"))
		b.add_theme_color_override("font_pressed_color", fg)
		b.add_theme_color_override("font_hover_pressed_color", fg)
		b.add_theme_color_override("font_focus_color", fg)
		b.add_theme_color_override("font_disabled_color", fg_dis)
		if int(sp_val) == 0:
			b.icon = Uw2VectorIcon.make_texture("pause", 11, fg)
		Uw2Theme.set_interactive_cursor(b, not b.disabled)

func close_system_menu() -> void:
	if is_instance_valid(_active_system_menu) and not _active_system_menu._closed:
		_active_system_menu.close()
	_active_system_menu = null

func open_system_menu(parent: Control) -> Uw2WorkbenchShell:
	if is_instance_valid(_active_system_menu) and not _active_system_menu._closed:
		_active_system_menu.visible = _active_system_menu._is_top_modal()
		return _active_system_menu
	var sh := Uw2WorkbenchShell.new("菜单", "sm", "", true)
	sh.set_preferred_size(Vector2(290, 0))
	sh.set_banner_visible(false)
	sh.set_locked_body(true)
	parent.add_child(sh)
	_active_system_menu = sh
	auto_pause_depth += 1

	var sync_menu_vis := func() -> void:
		if is_instance_valid(sh) and not sh._closed:
			sh.visible = sh._is_top_modal()
	Uw2WorkbenchShell.register_stack_listener(sync_menu_vis)

	var released := [false]
	var release_pause := func() -> void:
		if not released[0]:
			released[0] = true
			Uw2WorkbenchShell.unregister_stack_listener(sync_menu_vis)
			if _active_system_menu == sh:
				_active_system_menu = null
			auto_pause_depth = maxi(0, auto_pause_depth - 1)
	sh.closed_modal.connect(release_pause, CONNECT_ONE_SHOT)
	sh.tree_exiting.connect(release_pause, CONNECT_ONE_SHOT)

	var items: Array = [
		["存档管理", open_save_requested, false],
		["航海教程", open_tutorial_requested, false],
		["设置", open_settings_requested, false],
	]
	if (not _title_mode) and prefs != null and prefs.expedition_console:
		items.append(["航海统筹", open_expedition_requested, false])

	for spec in items:
		var sig: Signal = spec[1]
		var btn := Button.new()
		btn.text = str(spec[0])
		btn.focus_mode = Control.FOCUS_NONE
		btn.custom_minimum_size = Vector2(0, 40)
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		Uw2WorkbenchShell.style_btn(btn, false)
		btn.pressed.connect(func() -> void:
			sig.emit()
			sync_menu_vis.call()
		)
		sh.body_vbox.add_child(btn)

	if not _title_mode:
		sh.body_vbox.add_child(Uw2WorkbenchShell.make_divider())
		var title_btn := Button.new()
		title_btn.text = "返回标题"
		title_btn.focus_mode = Control.FOCUS_NONE
		title_btn.custom_minimum_size = Vector2(0, 40)
		title_btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		title_btn.theme_type_variation = &"DangerWorkbenchButton"
		Uw2Theme.set_interactive_cursor(title_btn, true)
		title_btn.pressed.connect(func() -> void:
			sh.close()
			return_to_title_requested.emit()
		)
		sh.body_vbox.add_child(title_btn)
	return sh

func _build_pause_badge() -> void:
	var wrap := CenterContainer.new()
	wrap.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	wrap.offset_top = 14
	wrap.offset_bottom = 46
	wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	wrap.z_index = 25
	add_child(wrap)

	_pause_badge = PanelContainer.new()
	_pause_badge.visible = false
	_pause_badge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_pause_badge.theme_type_variation = &"PauseBadge"
	var lbl := Label.new()
	lbl.text = "已暂停"
	lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl.add_theme_font_size_override("font_size", 13)
	lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT)
	_pause_badge.add_child(lbl)
	wrap.add_child(_pause_badge)

func _layout_notice_stack() -> void:
	if _notice_stack == null:
		return
	var vp_sz := size if size.x > 0.0 else (get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0))
	if vp_sz.x < 1120.0:
		# Below TL card + speed strip so transient notices never overlap TL/TR cards on 4:3 tablets.
		_notice_stack.anchor_left = 0.0
		_notice_stack.anchor_right = 0.0
		_notice_stack.anchor_top = 0.0
		_notice_stack.offset_left = 16.0
		_notice_stack.offset_right = 336.0
		_notice_stack.offset_top = 158.0
	else:
		_notice_stack.anchor_left = 0.5
		_notice_stack.anchor_right = 0.5
		_notice_stack.anchor_top = 0.0
		_notice_stack.offset_left = -210.0
		_notice_stack.offset_right = 210.0
		_notice_stack.offset_top = 52.0

func _build_toast() -> void:
	var ov := Control.new()
	ov.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	ov.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ov.z_index = 120
	add_child(ov)

	_notice_stack = VBoxContainer.new()
	_notice_stack.anchor_left = 0.5
	_notice_stack.anchor_right = 0.5
	_notice_stack.anchor_top = 0.0
	_notice_stack.offset_left = -210
	_notice_stack.offset_right = 210
	_notice_stack.offset_top = 52
	_notice_stack.add_theme_constant_override("separation", 8)
	_notice_stack.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ov.add_child(_notice_stack)

	var toast_wrap := CenterContainer.new()
	toast_wrap.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	toast_wrap.offset_top = -64
	toast_wrap.offset_bottom = -18
	toast_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ov.add_child(toast_wrap)

	_toast_panel = PanelContainer.new()
	_toast_panel.visible = false
	_toast_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_toast_panel.theme_type_variation = &"ToastCard"
	_toast_lbl = Label.new()
	_toast_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_toast_lbl.add_theme_font_size_override("font_size", 13)
	_toast_lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT)
	_toast_panel.add_child(_toast_lbl)
	toast_wrap.add_child(_toast_panel)

func set_title_mode(on_title: bool) -> void:
	_title_mode = on_title
	if on_title:
		clear_notices()
		_sea_paused = false
	if _pause_badge != null:
		_pause_badge.visible = (not _title_mode) and (speed == 0 or _sea_paused)
	_sync_touch_visibility()

func _dismiss_notice_card(card: Control) -> void:
	if not is_instance_valid(card) or card.has_meta("_dismissing"):
		return
	card.set_meta("_dismissing", true)
	if not card.is_inside_tree() or Uw2Theme.is_headless():
		card.queue_free()
		return
	var tw := card.create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(card, "modulate:a", 0.0, 0.18)
	tw.tween_property(card, "scale", Vector2(0.98, 0.98), 0.18)
	tw.finished.connect(func() -> void:
		if is_instance_valid(card):
			card.queue_free()
	)

func show_notice(spec: Dictionary) -> void:
	if _notice_stack == null:
		return
	var tone := str(spec.get("tone", "info"))
	var card := PanelContainer.new()
	card.mouse_filter = Control.MOUSE_FILTER_STOP
	card.theme_type_variation = &"NoticeDanger" if tone == "danger" else (&"NoticeWarn" if tone == "warn" else &"NoticeInfo")
	card.modulate.a = 0.0
	card.scale = Vector2(0.98, 0.98)

	var hb := HBoxContainer.new()
	hb.mouse_filter = Control.MOUSE_FILTER_PASS
	hb.add_theme_constant_override("separation", 10)
	card.add_child(hb)

	var p_tex: Texture2D = spec.get("portraitTex", null) as Texture2D
	if p_tex == null:
		var portrait_url := str(spec.get("portraitUrl", ""))
		if not portrait_url.is_empty():
			p_tex = Uw2Assets.load_texture(portrait_url)
	if p_tex != null:
		var pf := Uw2Theme.make_framed_image(p_tex, Vector2(38, 38), 2, 1)
		(pf["frame"] as Control).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
		hb.add_child(pf["frame"])

	var vb := VBoxContainer.new()
	vb.mouse_filter = Control.MOUSE_FILTER_PASS
	vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vb.add_theme_constant_override("separation", 3)
	hb.add_child(vb)

	var head := HBoxContainer.new()
	head.mouse_filter = Control.MOUSE_FILTER_PASS
	head.add_theme_constant_override("separation", 6)
	vb.add_child(head)

	var title_wrap := HBoxContainer.new()
	title_wrap.mouse_filter = Control.MOUSE_FILTER_PASS
	title_wrap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_wrap.add_theme_constant_override("separation", 6)
	head.add_child(title_wrap)

	var parts: PackedStringArray = []
	var speaker := str(spec.get("speaker", ""))
	if not speaker.is_empty():
		parts.append(speaker)
	var title_part := str(spec.get("title", ""))
	if not title_part.is_empty():
		parts.append(title_part)
	var t_lbl := Label.new()
	t_lbl.text = " · ".join(parts) if not parts.is_empty() else "航海通知"
	t_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	t_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	t_lbl.add_theme_font_size_override("font_size", 13)
	t_lbl.add_theme_color_override("font_color", Uw2Theme.NOTICE_DANGER_TITLE if tone == "danger" else Uw2Theme.NOTICE_INFO_TITLE)
	title_wrap.add_child(t_lbl)

	var badge_txt := str(spec.get("badge", ""))
	if not badge_txt.is_empty():
		var bp := PanelContainer.new()
		bp.mouse_filter = Control.MOUSE_FILTER_IGNORE
		bp.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		bp.theme_type_variation = &"NoticeBadgeDanger" if tone == "danger" else &"NoticeBadgeInfo"
		var bl := Label.new()
		bl.text = badge_txt
		bl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		bl.add_theme_font_override("font", Uw2Theme.build_font(true))
		bl.add_theme_font_size_override("font_size", 11)
		bl.add_theme_color_override("font_color", Uw2Theme.NOTICE_DANGER_BADGE if tone == "danger" else Uw2Theme.NOTICE_INFO_BADGE)
		bp.add_child(bl)
		title_wrap.add_child(bp)

	var msg_txt := str(spec.get("text", spec.get("message", "")))
	var b_lbl := Label.new()
	b_lbl.text = msg_txt
	b_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	b_lbl.add_theme_font_size_override("font_size", 13)
	b_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	vb.add_child(b_lbl)

	_notice_stack.add_child(card)
	while _notice_stack.get_child_count() > 4:
		var oldest := _notice_stack.get_child(0)
		_notice_stack.remove_child(oldest)
		oldest.queue_free()

	if Uw2Theme.is_headless():
		card.modulate.a = 1.0
		card.scale = Vector2.ONE
	else:
		card.call_deferred("set_pivot_offset", Vector2(220, 24))
		var ntw := card.create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		ntw.tween_property(card, "modulate:a", 1.0, 0.20)
		ntw.tween_property(card, "scale", Vector2.ONE, 0.20)

	var default_ttl := 6.8 if tone == "danger" else (5.6 if tone == "warn" else 4.8)
	var ttl := float(spec.get("duration", default_ttl))
	if ttl > 0.0:
		var tm := Timer.new()
		tm.one_shot = true
		tm.wait_time = ttl
		tm.timeout.connect(func() -> void: _dismiss_notice_card(card))
		card.add_child(tm)
		tm.start()
		card.mouse_entered.connect(func() -> void:
			if is_instance_valid(tm):
				tm.stop()
		)
		card.mouse_exited.connect(func() -> void:
			if is_instance_valid(tm) and is_instance_valid(card):
				tm.start(ttl)
		)

func clear_notices() -> void:
	if _notice_stack != null:
		for c in _notice_stack.get_children():
			c.queue_free()

func _unhandled_input(event: InputEvent) -> void:
	if not visible or _title_mode:
		return
	if event is InputEventKey and event.pressed and not event.echo:
		if event.alt_pressed and (auto_pause_depth <= 0 or (_touch_battle_mode and Uw2WorkbenchShell._modal_stack.is_empty())):
			if event.keycode == KEY_P:
				set_speed(1 if speed == 0 else 0)
				get_viewport().set_input_as_handled()
			elif event.keycode == KEY_1:
				set_speed(1)
				get_viewport().set_input_as_handled()
			elif event.keycode == KEY_2:
				set_speed(2)
				get_viewport().set_input_as_handled()
			elif event.keycode == KEY_4:
				set_speed(4)
				get_viewport().set_input_as_handled()
		elif auto_pause_depth <= 0 and event.keycode == KEY_F8 and prefs != null and prefs.expedition_console:
			open_expedition_requested.emit()
			get_viewport().set_input_as_handled()

func _process(delta: float) -> void:
	if _toast_timer > 0.0:
		_toast_timer -= delta
		if _toast_timer <= 0.0:
			if _toast_tw != null and _toast_tw.is_valid():
				_toast_tw.kill()
			if Uw2Theme.is_headless() or not is_inside_tree():
				_toast_panel.visible = false
			else:
				_toast_tw = create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
				_toast_tw.tween_property(_toast_panel, "modulate:a", 0.0, 0.22)
				_toast_tw.finished.connect(func() -> void:
					if is_instance_valid(_toast_panel) and _toast_timer <= 0.0:
						_toast_panel.visible = false
				)

func show_toast(msg: String, duration_sec: float = 2.4) -> void:
	_toast_lbl.text = msg
	if msg.length() > 36:
		_toast_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		_toast_lbl.custom_minimum_size.x = 460.0
	else:
		_toast_lbl.autowrap_mode = TextServer.AUTOWRAP_OFF
		_toast_lbl.custom_minimum_size.x = 0.0
	if _toast_tw != null and _toast_tw.is_valid():
		_toast_tw.kill()
	_toast_panel.visible = true
	_toast_timer = duration_sec
	if Uw2Theme.is_headless() or not is_inside_tree():
		_toast_panel.modulate.a = 1.0
	else:
		_toast_panel.modulate.a = 0.0
		_toast_tw = create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		_toast_tw.tween_property(_toast_panel, "modulate:a", 1.0, 0.16)

func set_speed(next_speed: int) -> void:
	speed = next_speed
	sync_from_prefs()
	speed_changed.emit(speed)

func set_sea_paused(paused: bool) -> void:
	_sea_paused = paused
	if _pause_badge != null:
		_pause_badge.visible = (not _title_mode) and (speed == 0 or _sea_paused)

func effective_speed() -> int:
	return 0 if auto_pause_depth > 0 else speed

func sync_from_prefs() -> void:
	if _pause_badge != null:
		_pause_badge.visible = (not _title_mode) and (speed == 0 or _sea_paused)
