class_name Uw2Shell
extends Control
## Topbar, pause badge, audio controls and notice/toast stack

const TOPBAR_H := 40.0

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
var _speed_buttons: Dictionary = {}
var _bgm_btn: Button
var _bgm_slider: HSlider
var _sfx_btn: Button
var _sfx_slider: HSlider
var _exp_btn: Button
var _tut_btn: Button
var _save_btn: Button
var _title_btn: Button
var _pause_badge: PanelContainer
var _toast_panel: PanelContainer
var _toast_lbl: Label
var _notice_stack: VBoxContainer
var _toast_timer: float = 0.0
var _toast_tw: Tween
var _syncing_sliders: bool = false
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
var _bar_safe_pad: MarginContainer
var _bar_hbox: HBoxContainer
var _brand_lbl: Label
var _bar_spacer: Control
var _ctrl_row: HBoxContainer
var _ctrl_spacer: Control
var _all_bar_btns: Array[Button] = []
var _touch_active_dirs: Dictionary = {}

func setup(p_prefs: Uw2Prefs, p_audio: Uw2AudioManager) -> void:
	prefs = p_prefs
	audio = p_audio

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_topbar()
	_build_pause_badge()
	_build_touch_hud()
	_build_toast()
	resized.connect(_layout_touch_hud)
	visibility_changed.connect(_sync_touch_visibility)
	Uw2WorkbenchShell.register_stack_listener(_sync_touch_visibility)
	sync_from_prefs()
	_touch_enabled = OS.has_feature("android") or OS.has_feature("ios") or DisplayServer.is_touchscreen_available()
	_sync_touch_visibility()
	_layout_touch_hud()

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
	var is_mobile_env := Uw2Theme.is_mobile_os() or DisplayServer.is_touchscreen_available()
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var s_l := float(safe["left"])
	var s_r := float(safe["right"])
	var s_b := float(safe["bottom"])
	if is_instance_valid(_bar_safe_pad):
		_bar_safe_pad.add_theme_constant_override("margin_left", int(roundf(s_l)))
		_bar_safe_pad.add_theme_constant_override("margin_right", int(roundf(s_r)))
	_layout_topbar_responsive(vp_sz, is_mobile_env)
	if _touch_dpad == null or _touch_actions == null:
		return
	var narrow := is_mobile_env or vp_sz.x <= 980.0 or vp_sz.y <= 540.0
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

func _layout_topbar_responsive(vp_sz: Vector2, is_mobile_env: bool) -> void:
	if not is_instance_valid(_ctrl_row):
		return
	# Match :86-114 & 14_overlays.css:284-344
	var tight := vp_sz.x <= 960.0 or (is_mobile_env and vp_sz.x <= 1120.0)
	var compact := (not tight) and (vp_sz.x <= 1140.0 or is_mobile_env or vp_sz.y <= 540.0)
	if is_instance_valid(_brand_lbl):
		_brand_lbl.visible = not tight
		_brand_lbl.add_theme_font_size_override("font_size", 13 if compact else 15)
	if is_instance_valid(_bar_spacer):
		_bar_spacer.visible = not tight
	if is_instance_valid(_ctrl_spacer):
		_ctrl_spacer.visible = tight
	if is_instance_valid(_bar_hbox):
		_bar_hbox.add_theme_constant_override("separation", 6 if tight else (8 if compact else 12))
	_ctrl_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL if tight else Control.SIZE_SHRINK_END
	_ctrl_row.add_theme_constant_override("separation", 6 if tight else (8 if compact else 14))
	var sl_w := 44.0 if tight else (50.0 if compact else 68.0)
	if is_instance_valid(_bgm_slider):
		_bgm_slider.custom_minimum_size = Vector2(sl_w, 18)
	if is_instance_valid(_sfx_slider):
		_sfx_slider.custom_minimum_size = Vector2(sl_w, 18)
	var btn_h := 24.0 if tight else (26.0 if compact else 28.0)
	for b in _all_bar_btns:
		if is_instance_valid(b):
			b.custom_minimum_size = Vector2(0, btn_h)
			if tight or compact:
				b.add_theme_font_size_override("font_size", 11 if tight else 12)
			else:
				b.remove_theme_font_size_override("font_size")

func _make_bar_btn(text: String, primary: bool = false) -> Button:
	var b := Button.new()
	b.text = text
	b.focus_mode = Control.FOCUS_NONE
	b.custom_minimum_size = Vector2(0, 28)
	b.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_apply_btn_style(b, false, primary)
	_all_bar_btns.append(b)
	return b

func _apply_btn_style(b: Button, active: bool, primary: bool = false, exp_style: bool = false) -> void:
	if active or primary:
		b.theme_type_variation = &"TopbarButtonActive"
	elif exp_style:
		b.theme_type_variation = &"TopbarButtonExp"
	else:
		b.theme_type_variation = &"TopbarButton"
	Uw2Theme.set_interactive_cursor(b, not b.disabled)

func _build_topbar() -> void:
	var bar_bg := PanelContainer.new()
	bar_bg.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	bar_bg.offset_bottom = TOPBAR_H
	bar_bg.custom_minimum_size = Vector2(0, TOPBAR_H)
	bar_bg.mouse_filter = Control.MOUSE_FILTER_STOP
	bar_bg.theme_type_variation = &"TopbarBg"
	bar_bg.z_index = 20
	add_child(bar_bg)

	_bar_safe_pad = MarginContainer.new()
	_bar_safe_pad.add_theme_constant_override("margin_left", 0)
	_bar_safe_pad.add_theme_constant_override("margin_right", 0)
	_bar_safe_pad.add_theme_constant_override("margin_top", 0)
	_bar_safe_pad.add_theme_constant_override("margin_bottom", 0)
	bar_bg.add_child(_bar_safe_pad)

	var hbox := HBoxContainer.new()
	_bar_hbox = hbox
	hbox.alignment = BoxContainer.ALIGNMENT_BEGIN
	hbox.add_theme_constant_override("separation", 12)
	_bar_safe_pad.add_child(hbox)

	var brand := Label.new()
	_brand_lbl = brand
	brand.text = "大航海时代 II"
	brand.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	brand.add_theme_font_override("font", Uw2Theme.build_display_font(true))
	brand.add_theme_font_size_override("font_size", 15)
	brand.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT)
	hbox.add_child(brand)

	var spacer := Control.new()
	_bar_spacer = spacer
	spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hbox.add_child(spacer)

	var ctrl_row := HBoxContainer.new()
	_ctrl_row = ctrl_row
	ctrl_row.add_theme_constant_override("separation", 14)
	ctrl_row.alignment = BoxContainer.ALIGNMENT_CENTER
	hbox.add_child(ctrl_row)

	# Speed buttons
	var sp_grp := HBoxContainer.new()
	sp_grp.add_theme_constant_override("separation", 4)
	for spec in [[0, "暂停"], [1, "1×"], [2, "2×"], [4, "4×"]]:
		var sp_val: int = spec[0]
		var btn := _make_bar_btn(str(spec[1]))
		if sp_val > 0:
			btn.add_theme_font_override("font", Uw2Theme.build_symbol_font(true))
		btn.pressed.connect(func(): set_speed(sp_val))
		sp_grp.add_child(btn)
		_speed_buttons[sp_val] = btn
	ctrl_row.add_child(sp_grp)

	# BGM slider
	var bgm_box := HBoxContainer.new()
	bgm_box.add_theme_constant_override("separation", 5)
	_bgm_btn = _make_bar_btn("音乐")
	_bgm_btn.pressed.connect(func():
		if prefs != null and audio != null:
			prefs.bgm_muted = not prefs.bgm_muted
			audio.apply_prefs(prefs)
			prefs.save_prefs()
			sync_from_prefs()
	)
	_bgm_slider = _make_slider()
	_bgm_slider.value_changed.connect(func(v: float):
		if _syncing_sliders or prefs == null or audio == null:
			return
		prefs.bgm_volume = clampf(v / 100.0, 0.0, 1.0)
		prefs.bgm_muted = prefs.bgm_volume <= 0.001
		audio.apply_prefs(prefs)
		prefs.save_prefs()
		sync_from_prefs()
	)
	bgm_box.add_child(_bgm_btn)
	bgm_box.add_child(_bgm_slider)
	ctrl_row.add_child(bgm_box)

	# SFX slider
	var sfx_box := HBoxContainer.new()
	sfx_box.add_theme_constant_override("separation", 5)
	_sfx_btn = _make_bar_btn("音效")
	_sfx_btn.pressed.connect(func():
		if prefs != null and audio != null:
			prefs.sfx_muted = not prefs.sfx_muted
			audio.apply_prefs(prefs)
			prefs.save_prefs()
			sync_from_prefs()
	)
	_sfx_slider = _make_slider()
	_sfx_slider.value_changed.connect(func(v: float):
		if _syncing_sliders or prefs == null or audio == null:
			return
		prefs.sfx_volume = clampf(v / 100.0, 0.0, 1.0)
		prefs.sfx_muted = prefs.sfx_volume <= 0.001
		audio.apply_prefs(prefs)
		prefs.save_prefs()
		sync_from_prefs()
	)
	sfx_box.add_child(_sfx_btn)
	sfx_box.add_child(_sfx_slider)
	ctrl_row.add_child(sfx_box)

	_ctrl_spacer = Control.new()
	_ctrl_spacer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_ctrl_spacer.visible = false
	ctrl_row.add_child(_ctrl_spacer)

	# Utility buttons
	var util_grp := HBoxContainer.new()
	util_grp.add_theme_constant_override("separation", 4)
	_exp_btn = _make_bar_btn("航海统筹")
	_apply_btn_style(_exp_btn, false, false, true)
	_exp_btn.visible = (not _title_mode) and prefs != null and prefs.expedition_console
	_exp_btn.pressed.connect(func(): open_expedition_requested.emit())
	util_grp.add_child(_exp_btn)

	_tut_btn = _make_bar_btn("航海教程")
	_tut_btn.pressed.connect(func(): open_tutorial_requested.emit())
	util_grp.add_child(_tut_btn)

	_save_btn = _make_bar_btn("存档管理", true)
	_save_btn.pressed.connect(func(): open_save_requested.emit())
	util_grp.add_child(_save_btn)

	var set_btn := _make_bar_btn("设置")
	set_btn.icon = Uw2VectorIcon.make_texture("gear", 13, Uw2Theme.PARCHMENT_BG)
	set_btn.add_theme_constant_override("h_separation", 5)
	set_btn.pressed.connect(func(): open_settings_requested.emit())
	util_grp.add_child(set_btn)

	_title_btn = _make_bar_btn("返回标题")
	_title_btn.visible = not _title_mode
	_title_btn.pressed.connect(func(): return_to_title_requested.emit())
	util_grp.add_child(_title_btn)

	if not Uw2Theme.is_mobile_os():
		var fs_btn := _make_bar_btn("全屏")
		var sync_fs_btn := func() -> void:
			var w := get_window()
			if w != null and is_instance_valid(fs_btn):
				var is_fs_now := w.mode == Window.MODE_FULLSCREEN or w.mode == Window.MODE_EXCLUSIVE_FULLSCREEN
				fs_btn.text = "窗口" if is_fs_now else "全屏"
		sync_fs_btn.call()
		var win_ref := get_window()
		if win_ref != null and not win_ref.size_changed.is_connected(sync_fs_btn):
			win_ref.size_changed.connect(sync_fs_btn)
			fs_btn.tree_exiting.connect(func() -> void:
				if is_instance_valid(win_ref) and win_ref.size_changed.is_connected(sync_fs_btn):
					win_ref.size_changed.disconnect(sync_fs_btn)
			, CONNECT_ONE_SHOT)
		fs_btn.pressed.connect(func():
			var win := get_window()
			if win != null:
				var is_fs := win.mode == Window.MODE_FULLSCREEN or win.mode == Window.MODE_EXCLUSIVE_FULLSCREEN
				var next_mode := Window.MODE_WINDOWED if is_fs else Window.MODE_FULLSCREEN
				win.mode = next_mode
				fs_btn.text = "全屏" if next_mode == Window.MODE_WINDOWED else "窗口"
				sync_fs_btn.call_deferred()
		)
		util_grp.add_child(fs_btn)
	ctrl_row.add_child(util_grp)

func _make_slider() -> HSlider:
	var sl := HSlider.new()
	sl.theme_type_variation = &"TopbarSlider"
	sl.min_value = 0.0
	sl.max_value = 100.0
	sl.step = 1.0
	sl.custom_minimum_size = Vector2(68, 18)
	sl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	sl.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	return sl

func _build_pause_badge() -> void:
	var wrap := CenterContainer.new()
	wrap.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	wrap.offset_top = 52
	wrap.offset_bottom = 84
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
	_notice_stack.offset_top = 54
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
	if _title_btn != null: _title_btn.visible = not on_title
	if _exp_btn != null: _exp_btn.visible = (not _title_mode) and prefs != null and prefs.expedition_console
	if on_title:
		_sea_paused = false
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
	for sp_val in _speed_buttons:
		var btn: Button = _speed_buttons[sp_val]
		_apply_btn_style(btn, speed == int(sp_val))
	_pause_badge.visible = (not _title_mode) and (speed == 0 or _sea_paused)
	if prefs != null:
		_syncing_sliders = true
		_apply_btn_style(_bgm_btn, not prefs.bgm_muted)
		_bgm_slider.value = 0.0 if prefs.bgm_muted else round(prefs.bgm_volume * 100.0)
		_apply_btn_style(_sfx_btn, not prefs.sfx_muted)
		_sfx_slider.value = 0.0 if prefs.sfx_muted else round(prefs.sfx_volume * 100.0)
		if _exp_btn != null:
			_exp_btn.visible = (not _title_mode) and prefs.expedition_console
		_syncing_sliders = false
