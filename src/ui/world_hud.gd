class_name Uw2WorldHud
extends Control
## Floating parchment HUD + 1:1.

const BLD_NAMES := [
	"交易所", "酒馆", "造船厂", "码头",
	"旅馆", "王宫", "事务所", "住宅",
	"银行", "道具店", "教会", "占卜师",
]

signal action_requested(action: Variant)
signal pm_target_requested(building_idx: int)

var game_state: Uw2GameState
var art: Uw2ArtRegistry
var messages: Uw2Messages
var port_scene: Uw2PortScene
var sea_scene: Uw2SeaScene

var _input_locked: bool = false
var _port_support_expanded: bool = false
var _sea_stats_expanded: bool = true
var _sea_stats_mob_init: bool = false
var _last_tl_key: String = ""
var _last_tl_status_key: String = ""
var _last_tr_key: String = ""
var _last_sup_key: String = ""
var _cur_sup_key: String = ""
var _tr_min_h_queued: bool = false
var _last_pm_key: String = ""
var _last_reach_key: String = ""
var _last_reach_mask: int = 0
var _last_reach_pos: Vector2i = Vector2i(-999, -999)
var _last_bl_key: String = ""
var _last_tools_key: String = ""
var _last_sea_ctx_key: String = ""

var _tl_btn: Button
var _tl_hbox: HBoxContainer
var _tl_portrait_frame: PanelContainer
var _tl_portrait: TextureRect
var _tl_info: VBoxContainer
var _tl_head_bar: PanelContainer
var _tl_head_row: HBoxContainer
var _tl_date_lbl: Label
var _tl_grid_pad: MarginContainer
var _tl_grid: GridContainer
var _speed_strip: PanelContainer
var _speed_btns: Dictionary = {}
var _tl_status_strip: HFlowContainer

var _tr_unified_panel: PanelContainer
var _tr_wrap: VBoxContainer
var _tr_card: PanelContainer
var _tr_chrome_at_sea: int = -1
var _br_col: VBoxContainer
var _br_wrap: HBoxContainer
var _tr_port_body: VBoxContainer
var _tr_sea_box: HBoxContainer
var _tr_sea_wind_lbl: Label
var _tr_sea_cur_lbl: Label
var _tr_sea_head_lbl: Label
var _sea_wind_icon: Uw2VectorIcon
var _sea_cur_icon: Uw2VectorIcon
var _sea_head_icon: Uw2VectorIcon
var _tr_crest: TextureRect
var _tr_port_name: Label
var _tr_owner_pill: PanelContainer
var _tr_owner_ico: Uw2VectorIcon
var _tr_owner_lbl: Label
var _tr_region_lbl: Label
var _tr_com_lbl: RichTextLabel
var _tr_price_lbl: RichTextLabel
var _tr_ind_lbl: RichTextLabel
var _tr_eco_row1: GridContainer
var _tr_eco_row2: HBoxContainer
var _tr_build_pill: PanelContainer
var _tr_build_lbl: Label
var _tr_alert_lbl: Label
var _tr_sup_wrap: VBoxContainer
var _tr_sup_btn: Button
var _tr_sup_grid: GridContainer

var _pm_card: PanelContainer
var _pm_grid: GridContainer
var _sea_stats_toggle: Button
var _sea_stats_grid: GridContainer
var _sea_stat_rows: Array[Dictionary] = []
var _pm_buttons: Array[Dictionary] = []

var _bl_wrap: BoxContainer
var _compass_card: PanelContainer
var _compass_icon: Uw2VectorIcon
var _map_btn: Button
var _survey_btn: Button
var _bl_mobile_mode: bool = false
var _bl_narrow_mode: bool = false
var _force_bl_mobile: int = -1
var _sea_ctx_panel: PanelContainer
var _sea_bar_panel: PanelContainer
var _sea_ctx_row: HBoxContainer
var _sea_land_btn: Button
var _sea_dock_btn: Button
var _sea_bar_row: HBoxContainer
var _sticky_dock_pid: int = -1
var _sticky_dock_until_ms: int = 0
var _cmd_buttons: Array[Button] = []

func get_active_dock_pid() -> int:
	if sea_scene == null or game_state == null or game_state.get_global("port", null) != null:
		return -1
	var live_pid := sea_scene.nearby_dock_port()
	if live_pid >= 0:
		return live_pid
	if _sticky_dock_pid >= 0 and Time.get_ticks_msec() <= _sticky_dock_until_ms:
		var fl := sea_scene.hero_fl()
		var pr := game_state.port(_sticky_dock_pid)
		var dx := absi(sea_scene.wrap_delta_x(int(fl.get("x", 0)), int(pr.get("x", -999))))
		var dy := absi(int(fl.get("y", 0)) - int(pr.get("y", -999)))
		if dx <= 4 and dy <= 4:
			return _sticky_dock_pid
	return -1

func setup(p_state: Uw2GameState, p_art: Uw2ArtRegistry, p_msgs: Uw2Messages, p_scene: Uw2PortScene) -> void:
	game_state = p_state
	art = p_art
	messages = p_msgs
	port_scene = p_scene

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	offset_top = Uw2Shell.TOPBAR_H + 2.0
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build_tl()
	_build_tr()
	_build_bl()
	_build_br()
	resized.connect(_auto_sync_bl_mobile)
	var vp_node := get_viewport()
	if vp_node != null and not vp_node.size_changed.is_connected(_auto_sync_bl_mobile):
		vp_node.size_changed.connect(_auto_sync_bl_mobile)
	_auto_sync_bl_mobile()
	call_deferred("_auto_sync_bl_mobile")

func _process(_delta: float) -> void:
	if _sticky_dock_pid >= 0 and Time.get_ticks_msec() > _sticky_dock_until_ms:
		_sticky_dock_pid = -1
		if game_state != null and game_state.get_global("port", null) == null:
			_sync_sea_panels()

func _exit_tree() -> void:
	var vp_node := get_viewport()
	if vp_node != null and vp_node.size_changed.is_connected(_auto_sync_bl_mobile):
		vp_node.size_changed.disconnect(_auto_sync_bl_mobile)

func set_input_locked(locked: bool) -> void:
	_input_locked = locked
	modulate = Color(1, 1, 1, 1)
	Uw2Theme.clear_stale_hover_overrides(true)
	for b in _cmd_buttons:
		b.disabled = locked
		b.modulate.a = 0.45 if locked else 1.0
		b.mouse_default_cursor_shape = Control.CURSOR_ARROW if locked else Control.CURSOR_POINTING_HAND
		if locked:
			b.position.y = 0.0
			Uw2Theme.reset_button_hover(b)
	_tl_btn.disabled = locked
	_tl_btn.modulate.a = 0.55 if locked else 1.0
	_tl_btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if locked else Control.CURSOR_POINTING_HAND
	if locked:
		_tl_btn.position.y = 6.0 if _bl_mobile_mode else 14.0
		Uw2Theme.reset_button_hover(_tl_btn)
	_tr_sup_btn.disabled = locked
	_tr_sup_btn.modulate.a = 0.55 if locked else 1.0
	_tr_sup_btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if locked else Control.CURSOR_POINTING_HAND
	if locked:
		Uw2Theme.reset_button_hover(_tr_sup_btn)
	if _sea_stats_toggle != null:
		_sea_stats_toggle.disabled = locked
		_sea_stats_toggle.mouse_default_cursor_shape = Control.CURSOR_ARROW if locked else Control.CURSOR_POINTING_HAND
		if locked:
			Uw2Theme.reset_button_hover(_sea_stats_toggle)
	for sp_val in _speed_btns:
		var spb: Button = _speed_btns[sp_val] as Button
		if is_instance_valid(spb):
			spb.disabled = locked
			spb.modulate.a = 0.55 if locked else 1.0
			spb.mouse_default_cursor_shape = Control.CURSOR_ARROW if locked else Control.CURSOR_POINTING_HAND
			if locked:
				Uw2Theme.reset_button_hover(spb)
	for item in _pm_buttons:
		var pb: Button = item["btn"]
		if locked or (pb.is_hovered() and not pb.get_global_rect().has_point(pb.get_global_mouse_position())):
			Uw2Theme.reset_button_hover(pb)
	if not locked:
		for b in _cmd_buttons:
			if b.is_hovered() and not b.get_global_rect().has_point(b.get_global_mouse_position()):
				Uw2Theme.reset_button_hover(b)
	sync()

func _tween_y(ctrl: Control, target_y: float, dur: float = 0.12) -> void:
	Uw2Theme.animate_hover_lift(ctrl, target_y, dur)

func _build_tl() -> void:
	_tl_btn = Button.new()
	_tl_btn.focus_mode = Control.FOCUS_NONE
	_tl_btn.position = Vector2(16, 14)
	_tl_btn.mouse_filter = Control.MOUSE_FILTER_STOP
	_tl_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_tl_btn.theme_type_variation = &"HudCardButton"
	Uw2Theme.attach_gilded_chrome(_tl_btn, 16.0, 4.0)
	_tl_btn.mouse_entered.connect(func() -> void:
		if not _input_locked and not _tl_btn.disabled:
			_tween_y(_tl_btn, (5.0 if _bl_mobile_mode else 13.0))
	)
	_tl_btn.mouse_exited.connect(func() -> void:
		_tween_y(_tl_btn, (6.0 if _bl_mobile_mode else 14.0))
	)
	_tl_btn.pressed.connect(func():
		if not _input_locked:
			action_requested.emit("lord")
	)
	add_child(_tl_btn)

	_tl_hbox = HBoxContainer.new()
	_tl_hbox.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tl_hbox.add_theme_constant_override("separation", 0)
	_tl_btn.add_child(_tl_hbox)

	var pf := Uw2Theme.make_framed_image(null, Vector2(64, 78), 0, 1)
	_tl_portrait_frame = pf["frame"]
	_tl_portrait_frame.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_tl_portrait = pf["img"]
	_tl_hbox.add_child(_tl_portrait_frame)

	_tl_info = VBoxContainer.new()
	_tl_info.custom_minimum_size = Vector2(244, 0)
	_tl_info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tl_info.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_tl_info.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tl_info.add_theme_constant_override("separation", 0)
	_tl_hbox.add_child(_tl_info)

	_tl_head_bar = PanelContainer.new()
	_tl_head_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tl_head_bar.theme_type_variation = &"HudSubHeader"
	_tl_info.add_child(_tl_head_bar)

	_tl_head_row = HBoxContainer.new()
	_tl_head_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tl_head_row.add_theme_constant_override("separation", 6)
	_tl_head_bar.add_child(_tl_head_row)

	_tl_date_lbl = Label.new()
	_tl_date_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tl_date_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	_tl_date_lbl.add_theme_font_size_override("font_size", 14)
	_tl_date_lbl.add_theme_color_override("font_color", Uw2Theme.HUD_HEAD_GOLD)
	_tl_head_row.add_child(_tl_date_lbl)

	_tl_grid_pad = MarginContainer.new()
	_tl_grid_pad.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tl_grid_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tl_grid_pad.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_tl_grid_pad.add_theme_constant_override("margin_left", 10)
	_tl_grid_pad.add_theme_constant_override("margin_right", 10)
	_tl_grid_pad.add_theme_constant_override("margin_top", 5)
	_tl_grid_pad.add_theme_constant_override("margin_bottom", 5)
	_tl_info.add_child(_tl_grid_pad)

	_tl_grid = GridContainer.new()
	_tl_grid.columns = 2
	_tl_grid.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tl_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tl_grid.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_tl_grid.add_theme_constant_override("h_separation", 10)
	_tl_grid.add_theme_constant_override("v_separation", 2)
	_tl_grid_pad.add_child(_tl_grid)

	# Compact parchment card matching web 04_hud_1.css (.uw2-hud-tl padding:4px)
	_tl_btn.custom_minimum_size = Vector2(316, 96)
	_tl_hbox.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_tl_hbox.offset_left = 4
	_tl_hbox.offset_right = -4
	_tl_hbox.offset_top = 4
	_tl_hbox.offset_bottom = -4

	var sp_res := Uw2Shell.make_speed_strip(func(sp_val: int) -> void:
		if not _input_locked:
			action_requested.emit("speed:%d" % sp_val)
	, 1)
	_speed_strip = sp_res["panel"] as PanelContainer
	_speed_btns = sp_res["buttons"] as Dictionary
	_speed_strip.position = Vector2(16, 114)
	add_child(_speed_strip)

	_tl_status_strip = HFlowContainer.new()
	_tl_status_strip.position = Vector2(16, 148)
	_tl_status_strip.custom_minimum_size = Vector2(316, 0)
	_tl_status_strip.size = Vector2(316, 0)
	_tl_status_strip.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_tl_status_strip.add_theme_constant_override("h_separation", 5)
	_tl_status_strip.add_theme_constant_override("v_separation", 4)
	_tl_status_strip.visible = false
	add_child(_tl_status_strip)

func sync_speed(sp: int) -> void:
	Uw2Shell.sync_speed_strip(_speed_btns, sp)

func _make_eco_rtl(expand: bool) -> RichTextLabel:
	var rtl := RichTextLabel.new()
	rtl.bbcode_enabled = true; rtl.fit_content = true; rtl.scroll_active = false
	rtl.autowrap_mode = TextServer.AUTOWRAP_OFF; rtl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if expand:
		rtl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rtl.add_theme_font_override("normal_font", Uw2Theme.build_font(false))
	rtl.add_theme_font_override("bold_font", Uw2Theme.build_font(true))
	rtl.add_theme_font_size_override("normal_font_size", 14)
	rtl.add_theme_font_size_override("bold_font_size", 14)
	rtl.add_theme_color_override("default_color", Uw2Theme.INK_DARK)
	return rtl

func _build_tr_sea_dials(tr_inner: VBoxContainer) -> void:
	_tr_sea_box = HBoxContainer.new()
	_tr_sea_box.visible = false
	_tr_sea_box.add_theme_constant_override("separation", 6)
	var dial_specs := [
		["风向", "_tr_sea_wind_lbl", "_sea_wind_icon", Uw2Theme.SUCCESS_GREEN, 1.0],
		["洋流", "_tr_sea_cur_lbl", "_sea_cur_icon", Uw2Theme.INFO_BLUE, 1.0],
		["航向", "_tr_sea_head_lbl", "_sea_head_icon", Uw2Theme.DANGER_RED, 1.25],
	]
	for pair in dial_specs:
		var vb := VBoxContainer.new()
		vb.alignment = BoxContainer.ALIGNMENT_CENTER; vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		vb.size_flags_stretch_ratio = float(pair[4]); vb.add_theme_constant_override("separation", 3)
		var hl := Label.new(); hl.text = str(pair[0]); hl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		hl.add_theme_font_size_override("font_size", 12); hl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var dial_cc := CenterContainer.new()
		var dial := PanelContainer.new(); dial.custom_minimum_size = Vector2(26, 26); dial.theme_type_variation = &"HudDialCircle"
		var cc := CenterContainer.new()
		var ico := Uw2VectorIcon.new("dial_arrow", Vector2(18, 18), pair[3] as Color)
		cc.add_child(ico); dial.add_child(cc); dial_cc.add_child(dial)
		var vl := Label.new(); vl.text = "-"; vl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		vl.add_theme_font_override("font", Uw2Theme.build_font(true)); vl.add_theme_font_size_override("font_size", 14)
		vl.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD if str(pair[0]) == "航向" else Uw2Theme.INK_DARK)
		vb.add_child(hl); vb.add_child(dial_cc); vb.add_child(vl)
		_tr_sea_box.add_child(vb)
		set(str(pair[1]), vl); set(str(pair[2]), ico)
	tr_inner.add_child(_tr_sea_box)

func _build_tr_port_body(tr_inner: VBoxContainer) -> void:
	_tr_port_body = VBoxContainer.new()
	_tr_port_body.add_theme_constant_override("separation", 0)
	tr_inner.add_child(_tr_port_body)

	var head_bar := PanelContainer.new(); head_bar.mouse_filter = Control.MOUSE_FILTER_IGNORE; head_bar.theme_type_variation = &"HudSubHeader"
	Uw2Theme.attach_panel_head_watermark(head_bar)
	_tr_port_body.add_child(head_bar)
	var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 8); head.alignment = BoxContainer.ALIGNMENT_CENTER
	head_bar.add_child(head)
	_tr_crest = Uw2UiIcons.make_icon(null, 36); _tr_crest.visible = false
	head.add_child(_tr_crest)
	var head_col := VBoxContainer.new(); head_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL; head_col.add_theme_constant_override("separation", 2)
	head.add_child(head_col)
	var head_top := HBoxContainer.new(); head_top.add_theme_constant_override("separation", 6); head_top.alignment = BoxContainer.ALIGNMENT_CENTER
	head_col.add_child(head_top)
	_tr_port_name = Label.new(); _tr_port_name.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tr_port_name.add_theme_font_override("font", Uw2Theme.build_font(true)); _tr_port_name.add_theme_font_size_override("font_size", 18)
	_tr_port_name.add_theme_color_override("font_color", Uw2Theme.HUD_HEAD_GOLD); head_top.add_child(_tr_port_name)
	_tr_region_lbl = Label.new()
	_tr_region_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); _tr_region_lbl.add_theme_font_size_override("font_size", 12)
	_tr_region_lbl.add_theme_color_override("font_color", Uw2Theme.HUD_SUB_TEXT); head_top.add_child(_tr_region_lbl)

	_tr_owner_pill = PanelContainer.new(); _tr_owner_pill.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; _tr_owner_pill.size_flags_vertical = Control.SIZE_SHRINK_CENTER; _tr_owner_pill.theme_type_variation = &"HudOwnerPillGold"
	var owner_row := HBoxContainer.new(); owner_row.add_theme_constant_override("separation", 4); owner_row.alignment = BoxContainer.ALIGNMENT_CENTER
	_tr_owner_ico = Uw2VectorIcon.new("warning_crest", Vector2(13, 13)); _tr_owner_ico.visible = false
	_tr_owner_lbl = Label.new(); _tr_owner_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_tr_owner_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); _tr_owner_lbl.add_theme_font_size_override("font_size", 11)
	owner_row.add_child(_tr_owner_ico); owner_row.add_child(_tr_owner_lbl)
	_tr_owner_pill.add_child(owner_row); head_col.add_child(_tr_owner_pill)

	var meta_pad := MarginContainer.new()
	meta_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	meta_pad.add_theme_constant_override("margin_left", 12); meta_pad.add_theme_constant_override("margin_right", 12)
	meta_pad.add_theme_constant_override("margin_top", 7); meta_pad.add_theme_constant_override("margin_bottom", 6)
	var body := VBoxContainer.new(); body.add_theme_constant_override("separation", 5)
	meta_pad.add_child(body); _tr_port_body.add_child(meta_pad)

	_tr_eco_row1 = GridContainer.new(); _tr_eco_row1.columns = 3
	_tr_eco_row1.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tr_eco_row1.add_theme_constant_override("h_separation", 8)
	body.add_child(_tr_eco_row1)
	_tr_com_lbl = _make_eco_rtl(true); _tr_com_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER; _tr_eco_row1.add_child(_tr_com_lbl)
	_tr_price_lbl = _make_eco_rtl(true); _tr_price_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER; _tr_eco_row1.add_child(_tr_price_lbl)
	_tr_ind_lbl = _make_eco_rtl(true); _tr_ind_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER; _tr_eco_row1.add_child(_tr_ind_lbl)

	_tr_eco_row2 = HBoxContainer.new(); _tr_eco_row2.visible = false; body.add_child(_tr_eco_row2)
	_tr_build_pill = PanelContainer.new(); _tr_build_pill.visible = false; _tr_build_pill.theme_type_variation = &"PillOk"
	_tr_build_lbl = Label.new()
	_tr_build_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); _tr_build_lbl.add_theme_font_size_override("font_size", 12)
	_tr_build_lbl.add_theme_color_override("font_color", Uw2Theme.SUCCESS_GREEN)
	_tr_build_pill.add_child(_tr_build_lbl); _tr_eco_row2.add_child(_tr_build_pill)

	var alert_wrap := VBoxContainer.new(); alert_wrap.visible = false; alert_wrap.add_theme_constant_override("separation", 5)
	alert_wrap.add_child(Uw2WorkbenchShell.make_dashed_divider(Color(0.722, 0.239, 0.239, 0.28)))
	_tr_alert_lbl = Label.new(); _tr_alert_lbl.visible = false; _tr_alert_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_tr_alert_lbl.add_theme_font_size_override("font_size", 11); _tr_alert_lbl.add_theme_color_override("font_color", Uw2Theme.NOTICE_DANGER_TITLE)
	alert_wrap.add_child(_tr_alert_lbl); body.add_child(alert_wrap)

	_tr_sup_wrap = VBoxContainer.new(); _tr_sup_wrap.add_theme_constant_override("separation", 6)
	_tr_sup_wrap.add_child(Uw2WorkbenchShell.make_dashed_divider(Color(0.604, 0.467, 0.220, 0.30)))
	body.add_child(_tr_sup_wrap)

	_tr_sup_btn = Button.new(); _tr_sup_btn.focus_mode = Control.FOCUS_NONE; _tr_sup_btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	_tr_sup_btn.text = "各国支持度 ▼"; _tr_sup_btn.theme_type_variation = &"HudToggleButton"; _tr_sup_btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_tr_sup_btn.pressed.connect(func():
		if _input_locked: return
		_port_support_expanded = not _port_support_expanded
		_tr_sup_btn.text = "各国支持度 ▲" if _port_support_expanded else "各国支持度 ▼"
		if _port_support_expanded and (_tr_sup_grid.get_child_count() == 0 or _last_sup_key != _cur_sup_key):
			_last_sup_key = ""
			_last_tr_key = ""
			sync()
		else:
			_tr_sup_grid.visible = _port_support_expanded and _tr_sup_grid.get_child_count() > 0
		_shrink_tr_panel()
		if _port_support_expanded and not _bl_mobile_mode and _tr_sup_grid.visible and not Uw2Theme.is_headless() and is_inside_tree():
			_tr_sup_grid.modulate.a = 0.0
			create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT).tween_property(_tr_sup_grid, "modulate:a", 1.0, 0.16)
		else:
			_tr_sup_grid.modulate.a = 1.0
	)
	_tr_sup_wrap.add_child(_tr_sup_btn)

	_tr_sup_grid = GridContainer.new(); _tr_sup_grid.columns = 2; _tr_sup_grid.visible = false
	_tr_sup_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_tr_sup_grid.add_theme_constant_override("h_separation", 12); _tr_sup_grid.add_theme_constant_override("v_separation", 5)
	_tr_sup_wrap.add_child(_tr_sup_grid)

func _build_tr_pm_card(tr_wrap: VBoxContainer) -> void:
	_pm_card = PanelContainer.new(); _pm_card.custom_minimum_size = Vector2(356, 0); _pm_card.theme_type_variation = &"HudCardCompact"
	Uw2Theme.attach_gilded_chrome(_pm_card, 16.0, 4.0)
	tr_wrap.add_child(_pm_card)
	var pm_outer := VBoxContainer.new(); pm_outer.name = "PmOuter"; pm_outer.add_theme_constant_override("separation", 6); _pm_card.add_child(pm_outer)

	_sea_stats_toggle = Button.new(); _sea_stats_toggle.focus_mode = Control.FOCUS_NONE; _sea_stats_toggle.visible = false
	_sea_stats_toggle.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; _sea_stats_toggle.text = "船况 ▼"
	_sea_stats_toggle.theme_type_variation = &"HudToggleButton"; _sea_stats_toggle.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	_sea_stats_toggle.pressed.connect(func():
		if _input_locked or not _sea_stats_toggle.visible: return
		_sea_stats_expanded = not _sea_stats_expanded
		_sea_stats_toggle.text = "船况 ▲" if _sea_stats_expanded else "船况 ▼"
		_sea_stats_grid.visible = _sea_stats_expanded
		if _sea_stats_expanded:
			_last_pm_key = ""
			if sea_scene != null and not sea_scene.sea_stats.is_empty():
				_update_sea_stat_bars(sea_scene.sea_stats, not _bl_mobile_mode)
		_shrink_tr_panel()
	)
	pm_outer.add_child(_sea_stats_toggle)

	_sea_stats_grid = GridContainer.new(); _sea_stats_grid.columns = 2; _sea_stats_grid.visible = false
	_sea_stats_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_sea_stats_grid.add_theme_constant_override("h_separation", 10); _sea_stats_grid.add_theme_constant_override("v_separation", 6)
	pm_outer.add_child(_sea_stats_grid)
	for s_name in ["转向力", "推进力", "耐久度", "吃水量", "瞭望范围", "水手", "船舰状态"]:
		var svb := VBoxContainer.new(); svb.size_flags_horizontal = Control.SIZE_EXPAND_FILL; svb.add_theme_constant_override("separation", 3)
		var sh := HBoxContainer.new()
		var sk_lbl := Label.new(); sk_lbl.text = s_name; sk_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		sk_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); sk_lbl.add_theme_font_size_override("font_size", 12); sk_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var sv_lbl := Label.new(); sv_lbl.text = "-"
		sv_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); sv_lbl.add_theme_font_size_override("font_size", 12); sv_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		sh.add_child(sk_lbl); sh.add_child(sv_lbl)
		var pb := ProgressBar.new(); pb.show_percentage = false; pb.min_value = 0.0; pb.max_value = 100.0; pb.value = 0.0
		pb.custom_minimum_size = Vector2(0, 6); pb.size_flags_horizontal = Control.SIZE_EXPAND_FILL; pb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		pb.theme_type_variation = &"Uw2BarGold"
		svb.add_child(sh); svb.add_child(pb); _sea_stats_grid.add_child(svb)
		_sea_stat_rows.append({"vb": svb, "k_lbl": sk_lbl, "val_lbl": sv_lbl, "bar": pb})

	_pm_grid = GridContainer.new(); _pm_grid.columns = 4; _pm_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_pm_grid.add_theme_constant_override("h_separation", 5); _pm_grid.add_theme_constant_override("v_separation", 5)
	pm_outer.add_child(_pm_grid)

	for k in range(12):
		var btn := Button.new(); btn.focus_mode = Control.FOCUS_NONE; btn.custom_minimum_size = Vector2(79, 46)
		btn.theme_type_variation = &"HudPortBtn"; btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		var dot := Panel.new(); dot.set_anchors_preset(Control.PRESET_TOP_RIGHT)
		dot.offset_left = -10; dot.offset_right = -4; dot.offset_top = 4; dot.offset_bottom = 10
		dot.theme_type_variation = &"PortOpenDot"; dot.mouse_filter = Control.MOUSE_FILTER_IGNORE; btn.add_child(dot)
		var vb := VBoxContainer.new(); vb.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		vb.alignment = BoxContainer.ALIGNMENT_CENTER; vb.mouse_filter = Control.MOUSE_FILTER_IGNORE; vb.add_theme_constant_override("separation", 1)
		btn.add_child(vb)
		var ic_wrap := CenterContainer.new(); ic_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var ico := Uw2UiIcons.make_icon(Uw2UiIcons.bld_icon("bld_%d" % k), 22)
		ic_wrap.add_child(ico); vb.add_child(ic_wrap)
		var lbl := Label.new(); lbl.text = BLD_NAMES[k]; lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); lbl.add_theme_font_size_override("font_size", 12)
		lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK); lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE; vb.add_child(lbl)
		var idx := k
		btn.pressed.connect(func():
			if _input_locked: return
			Uw2Theme.reset_button_hover(btn); pm_target_requested.emit(idx)
		)
		_pm_grid.add_child(btn)
		_pm_buttons.append({"btn": btn, "dot": dot, "lbl": lbl, "vb": vb, "ico": ico})

func _build_tr() -> void:
	_tr_unified_panel = PanelContainer.new()
	_tr_unified_panel.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
	_tr_unified_panel.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	_tr_unified_panel.offset_left = -376; _tr_unified_panel.offset_right = -16; _tr_unified_panel.offset_top = 14
	_tr_unified_panel.custom_minimum_size = Vector2(360, 0)
	_tr_unified_panel.theme_type_variation = &"HudCard"
	Uw2Theme.attach_gilded_chrome(_tr_unified_panel, 16.0, 4.0)
	add_child(_tr_unified_panel)

	var tr_wrap := VBoxContainer.new()
	_tr_wrap = tr_wrap
	tr_wrap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tr_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tr_wrap.add_theme_constant_override("separation", 0)
	_tr_unified_panel.add_child(tr_wrap)

	_tr_card = PanelContainer.new(); _tr_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL; _tr_card.theme_type_variation = &"HudCardFlush"
	Uw2Theme.attach_gilded_chrome(_tr_card, 16.0, 4.0)
	tr_wrap.add_child(_tr_card)
	var tr_inner := VBoxContainer.new(); tr_inner.add_theme_constant_override("separation", 5); _tr_card.add_child(tr_inner)

	_build_tr_sea_dials(tr_inner)
	_build_tr_port_body(tr_inner)
	_build_tr_pm_card(tr_wrap)
	_apply_tr_chrome_mode(false)

func _apply_tr_chrome_mode(at_sea: bool) -> void:
	var target := 1 if at_sea else 0
	if _tr_chrome_at_sea == target:
		return
	_tr_chrome_at_sea = target
	if is_instance_valid(_tr_unified_panel):
		_tr_unified_panel.theme_type_variation = &"HudWrapPlain" if at_sea else &"HudCard"
		_tr_unified_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE if at_sea else Control.MOUSE_FILTER_STOP
		Uw2Theme.set_gilded_chrome_visible(_tr_unified_panel, not at_sea)
	if is_instance_valid(_tr_wrap):
		_tr_wrap.add_theme_constant_override("separation", (4 if _bl_mobile_mode else 8) if at_sea else 0)
	if is_instance_valid(_tr_card):
		_tr_card.theme_type_variation = &"HudCard" if at_sea else &"HudCardFlush"
		Uw2Theme.set_gilded_chrome_visible(_tr_card, at_sea)
	if is_instance_valid(_pm_card):
		_pm_card.theme_type_variation = (&"HudCardCompactMob" if _bl_mobile_mode else &"HudCardCompact") if at_sea else &"HudPmFlush"
		Uw2Theme.set_gilded_chrome_visible(_pm_card, at_sea)
	_shrink_tr_panel()

func _shrink_tr_panel() -> void:
	if not is_instance_valid(_tr_unified_panel):
		return
	if not is_inside_tree():
		_apply_tr_panel_min_h()
		return
	if _tr_min_h_queued:
		return
	_tr_min_h_queued = true
	call_deferred("_apply_tr_panel_min_h")

func _apply_tr_panel_min_h() -> void:
	_tr_min_h_queued = false
	if not is_instance_valid(_tr_unified_panel):
		return
	var min_h := _tr_unified_panel.get_combined_minimum_size().y
	_tr_unified_panel.offset_bottom = _tr_unified_panel.offset_top + min_h
	_tr_unified_panel.size.y = min_h

func _build_bl() -> void:
	_bl_wrap = HBoxContainer.new()
	_bl_wrap.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
	_bl_wrap.offset_left = 16
	_bl_wrap.offset_bottom = -16
	_bl_wrap.offset_top = -94
	_bl_wrap.alignment = BoxContainer.ALIGNMENT_END
	_bl_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_bl_wrap.add_theme_constant_override("separation", 10)
	add_child(_bl_wrap)

	_compass_card = PanelContainer.new()
	_compass_card.custom_minimum_size = Vector2(82, 82)
	_compass_card.theme_type_variation = &"HudCompassCard"
	_compass_icon = Uw2VectorIcon.new("compass", Vector2(68, 68))
	_compass_card.add_child(_compass_icon)
	_bl_wrap.add_child(_compass_card)

	var tools := HBoxContainer.new()
	tools.name = "BlTools"
	tools.size_flags_vertical = Control.SIZE_SHRINK_END
	tools.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tools.add_theme_constant_override("separation", 8)
	_bl_wrap.add_child(tools)

	var map_slot := Control.new()
	map_slot.custom_minimum_size = Vector2(88, 36)
	map_slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_map_btn = _make_hud_icon_btn("航海图", "map", "航海图 (M)")
	_map_btn.size = Vector2(88, 36)
	_map_btn.mouse_entered.connect(func() -> void:
		if not _input_locked and not _map_btn.disabled:
			_tween_y(_map_btn, -1.0)
	)
	_map_btn.mouse_exited.connect(func() -> void:
		_tween_y(_map_btn, 0.0)
	)
	_map_btn.pressed.connect(func():
		if not _input_locked:
			action_requested.emit("map")
	)
	map_slot.add_child(_map_btn)
	tools.add_child(map_slot)

	var surv_slot := Control.new()
	surv_slot.custom_minimum_size = Vector2(88, 36)
	surv_slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	surv_slot.visible = false
	_survey_btn = _make_hud_icon_btn("测位", "survey", "测量经纬度")
	_survey_btn.size = Vector2(88, 36)
	_survey_btn.visible = false
	_survey_btn.visibility_changed.connect(func() -> void:
		if is_instance_valid(surv_slot):
			surv_slot.visible = _survey_btn.visible
	)
	_survey_btn.mouse_entered.connect(func() -> void:
		if not _input_locked and not _survey_btn.disabled:
			_tween_y(_survey_btn, -1.0)
	)
	_survey_btn.mouse_exited.connect(func() -> void:
		_tween_y(_survey_btn, 0.0)
	)
	_survey_btn.pressed.connect(func():
		if not _input_locked:
			action_requested.emit("survey")
	)
	surv_slot.add_child(_survey_btn)
	tools.add_child(surv_slot)

func _auto_sync_bl_mobile() -> void:
	if _force_bl_mobile >= 0:
		_apply_bl_mobile(_force_bl_mobile == 1)
		return
	var vp := get_viewport_rect().size if is_inside_tree() else size
	var vp_w := minf(size.x, vp.x) if (size.x > 0.0 and vp.x > 0.0) else (size.x if size.x > 0.0 else (vp.x if vp.x > 0.0 else 1280.0))
	var vp_h := minf(size.y, vp.y) if (size.y > 0.0 and vp.y > 0.0) else (size.y if size.y > 0.0 else (vp.y if vp.y > 0.0 else 720.0))
	_apply_bl_mobile(vp_w < 860.0 or vp_h < 540.0)

func set_mobile_layout(on: bool) -> void:
	_force_bl_mobile = 1 if on else 0
	_apply_bl_mobile(on)

func is_mobile_layout() -> bool:
	return _bl_mobile_mode

func _apply_bl_mobile(on: bool) -> void:
	var prev_mob := _bl_mobile_mode
	_bl_mobile_mode = on
	if _bl_wrap == null or _compass_card == null or _compass_icon == null:
		return
	var tools := _bl_wrap.get_node_or_null("BlTools") as HBoxContainer
	if tools == null:
		return
	var want_vertical := on
	var is_vertical := _bl_wrap is VBoxContainer
	if want_vertical != is_vertical:
		var new_wrap: BoxContainer = VBoxContainer.new() if want_vertical else HBoxContainer.new()
		new_wrap.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_LEFT)
		new_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
		new_wrap.alignment = BoxContainer.ALIGNMENT_END
		var parent := _bl_wrap.get_parent()
		var idx := _bl_wrap.get_index()
		_compass_card.reparent(new_wrap)
		tools.reparent(new_wrap)
		parent.remove_child(_bl_wrap)
		_bl_wrap.queue_free()
		parent.add_child(new_wrap)
		parent.move_child(new_wrap, idx)
		_bl_wrap = new_wrap
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var s_l := float(safe["left"])
	var s_r := float(safe["right"])
	var s_b := float(safe["bottom"])
	var vp_cur := get_viewport_rect().size if is_inside_tree() else size
	var vp_w_cur := vp_cur.x if vp_cur.x > 0.0 else (size.x if size.x > 0.0 else 1280.0)
	var prev_narrow := _bl_narrow_mode
	var narrow := on and vp_w_cur <= 620.0
	_bl_narrow_mode = narrow
	var edge_x := (6.0 if narrow else 8.0) if on else 16.0
	var edge_y := 6.0 if on else 14.0
	var tl_sz := (Vector2(188, 76) if narrow else Vector2(218, 74)) if on else Vector2(316, 96)
	if is_instance_valid(_tl_head_bar):
		if on:
			var mh_sb := StyleBoxFlat.new()
			mh_sb.bg_color = Color("#152844")
			mh_sb.border_color = Color("#b89143")
			mh_sb.border_width_bottom = 2
			mh_sb.content_margin_left = 6 if narrow else 8
			mh_sb.content_margin_right = 6 if narrow else 8
			mh_sb.content_margin_top = 3
			mh_sb.content_margin_bottom = 3
			_tl_head_bar.add_theme_stylebox_override("panel", mh_sb)
		else:
			_tl_head_bar.remove_theme_stylebox_override("panel")
	if is_instance_valid(_tl_info):
		_tl_info.custom_minimum_size = Vector2(0, 0) if on else Vector2(244, 0)
		_tl_info.add_theme_constant_override("separation", 0)
	if is_instance_valid(_tl_head_row):
		_tl_head_row.add_theme_constant_override("separation", 4 if on else 6)
	if is_instance_valid(_tl_date_lbl):
		_tl_date_lbl.add_theme_font_size_override("font_size", (10 if narrow else 11) if on else 14)
		_tl_date_lbl.add_theme_constant_override("line_spacing", -3 if narrow else 0)
	if is_instance_valid(_tl_grid_pad):
		var gx := (4 if narrow else 6) if on else 10
		var gy := (2 if narrow else 3) if on else 4
		_tl_grid_pad.add_theme_constant_override("margin_left", gx)
		_tl_grid_pad.add_theme_constant_override("margin_right", gx)
		_tl_grid_pad.add_theme_constant_override("margin_top", gy)
		_tl_grid_pad.add_theme_constant_override("margin_bottom", gy)
	if is_instance_valid(_tl_grid):
		_tl_grid.add_theme_constant_override("h_separation", (4 if narrow else 6) if on else 10)
		_tl_grid.add_theme_constant_override("v_separation", 1 if on else 2)
		var stat_fs := (11 if narrow else 12) if on else 15
		var stat_ico := (14 if narrow else 16) if on else 20
		for ch in _tl_grid.get_children():
			if ch.has_meta("k_lbl"):
				(ch.get_meta("k_lbl") as Label).add_theme_font_size_override("font_size", stat_fs)
			if ch.has_meta("v_lbl"):
				(ch.get_meta("v_lbl") as Label).add_theme_font_size_override("font_size", stat_fs)
			if ch.has_meta("ico"):
				var ic: Control = ch.get_meta("ico") as Control
				if is_instance_valid(ic):
					ic.custom_minimum_size = Vector2(stat_ico, stat_ico)
	var tl_h := tl_sz.y
	if is_instance_valid(_tl_info):
		tl_h = maxf(tl_h, ceilf(_tl_info.get_combined_minimum_size().y) + 8.0)
	var p_w := (30.0 if narrow else 46.0) if on else 64.0
	var p_h := maxf(48.0 if on else 86.0, tl_h - 10.0)
	if is_instance_valid(_tl_portrait_frame):
		_tl_portrait_frame.custom_minimum_size = Vector2(p_w, p_h)
		if is_instance_valid(_tl_portrait):
			_tl_portrait.custom_minimum_size = Vector2(p_w - 2.0, p_h - 2.0)
	tl_sz = Vector2(tl_sz.x, tl_h)
	if is_instance_valid(_tl_btn):
		_tl_btn.position.x = edge_x + s_l
		_tl_btn.position.y = edge_y
		_tl_btn.custom_minimum_size = tl_sz
		_tl_btn.size = tl_sz
	if is_instance_valid(_tl_hbox):
		_tl_hbox.add_theme_constant_override("separation", 0)
		_tl_hbox.offset_left = 4
		_tl_hbox.offset_right = -4
		_tl_hbox.offset_top = 4
		_tl_hbox.offset_bottom = -4
	var sp_y := edge_y + tl_sz.y + (4.0 if on else 4.0)
	var sp_h := 28.0
	if is_instance_valid(_speed_strip):
		_speed_strip.position = Vector2(edge_x + s_l, sp_y)
		sp_h = maxf(28.0, ceilf(_speed_strip.get_combined_minimum_size().y))
	if is_instance_valid(_tl_status_strip):
		_tl_status_strip.position.x = edge_x + s_l
		_tl_status_strip.position.y = sp_y + sp_h + (4.0 if on else 6.0)
		_tl_status_strip.custom_minimum_size = Vector2(tl_sz.x, 0)
		_tl_status_strip.size.x = tl_sz.x
	if on and not _sea_stats_mob_init:
		_sea_stats_mob_init = true
		_sea_stats_expanded = false
	if is_instance_valid(_sea_ctx_panel):
		_sea_ctx_panel.theme_type_variation = &"HudCardDarkMob" if on else &"HudCardDark"
	if is_instance_valid(_sea_ctx_row):
		_sea_ctx_row.add_theme_constant_override("separation", 4 if on else 8)
	if is_instance_valid(_sea_bar_panel):
		_sea_bar_panel.theme_type_variation = &"HudCardDarkMob" if on else &"HudCardDark"
	if is_instance_valid(_sea_bar_row):
		_sea_bar_row.add_theme_constant_override("separation", 4 if on else 6)
		_sea_bar_row.set_meta("bar_sig", "")
	if on != prev_mob or narrow != prev_narrow:
		_last_tl_key = ""
		_last_tl_status_key = ""
		_last_sea_ctx_key = ""
		call_deferred("sync")
	var tr_w := clampf(vp_w_cur * 0.34, 248.0, 296.0) if on else 356.0
	# Shrink children BEFORE resizing _tr_wrap so Control.set_size() does not clamp against stale desktop min-width (356px).
	if is_instance_valid(_pm_grid):
		_pm_grid.add_theme_constant_override("h_separation", 3 if on else 5)
		_pm_grid.add_theme_constant_override("v_separation", 3 if on else 5)
	for pm_item in _pm_buttons:
		var pbtn: Button = pm_item["btn"]
		var plbl: Label = pm_item["lbl"]
		var pvb: VBoxContainer = pm_item.get("vb", null)
		var pico: Control = pm_item.get("ico", null)
		if is_instance_valid(pbtn):
			pbtn.size_flags_horizontal = Control.SIZE_EXPAND_FILL if on else Control.SIZE_SHRINK_BEGIN
			pbtn.custom_minimum_size = Vector2(0, 40) if on else Vector2(79, 46)
		if is_instance_valid(pico):
			pico.custom_minimum_size = Vector2(18, 18) if on else Vector2(22, 22)
		if is_instance_valid(pvb):
			pvb.add_theme_constant_override("separation", 0 if on else 1)
			pvb.offset_top = 3 if on else 2
			pvb.offset_bottom = 0
		if is_instance_valid(plbl):
			plbl.add_theme_font_size_override("font_size", 12)
	if is_instance_valid(_tr_port_name):
		_tr_port_name.add_theme_font_size_override("font_size", 19)
	var inner_tr_w := tr_w - 8.0
	if is_instance_valid(_tr_card):
		_tr_card.custom_minimum_size = Vector2(inner_tr_w, 0)
	if is_instance_valid(_pm_card):
		_pm_card.custom_minimum_size = Vector2(inner_tr_w, 0)
		var pm_out := _pm_card.get_node_or_null("PmOuter") as VBoxContainer
		if pm_out != null:
			pm_out.add_theme_constant_override("separation", 3 if on else 6)
	if is_instance_valid(_sea_stats_toggle):
		_sea_stats_toggle.custom_minimum_size = Vector2(0, 22) if on else Vector2.ZERO
		if on:
			_sea_stats_toggle.add_theme_font_size_override("font_size", 11)
		else:
			_sea_stats_toggle.remove_theme_font_size_override("font_size")
	if is_instance_valid(_sea_stats_grid):
		_sea_stats_grid.add_theme_constant_override("h_separation", 6 if on else 10)
		_sea_stats_grid.add_theme_constant_override("v_separation", 2 if on else 6)
		for sr_item in _sea_stat_rows:
			var svb_n := sr_item.get("vb", null) as VBoxContainer
			if svb_n != null:
				svb_n.add_theme_constant_override("separation", 1 if on else 3)
			var sk_n := sr_item.get("k_lbl", null) as Label
			if sk_n != null:
				sk_n.add_theme_font_size_override("font_size", 10 if on else 12)
			var sv_n := sr_item.get("val_lbl", null) as Label
			if sv_n != null:
				sv_n.add_theme_font_size_override("font_size", 10 if on else 12)
			var pb_n := sr_item.get("bar", null) as ProgressBar
			if pb_n != null:
				pb_n.custom_minimum_size = Vector2(0, 4 if on else 6)
	if is_instance_valid(_tr_unified_panel):
		_tr_unified_panel.custom_minimum_size = Vector2(tr_w, 0)
		_tr_unified_panel.offset_right = -(edge_x + s_r)
		_tr_unified_panel.offset_left = _tr_unified_panel.offset_right - tr_w
		_tr_unified_panel.offset_top = edge_y
		_tr_unified_panel.size.x = tr_w
		_shrink_tr_panel()
	if is_instance_valid(_tr_wrap):
		_tr_wrap.add_theme_constant_override("separation", (4 if on else 8) if _tr_chrome_at_sea == 1 else 0)
	for rtl_eco in [_tr_com_lbl, _tr_price_lbl, _tr_ind_lbl]:
		if is_instance_valid(rtl_eco):
			rtl_eco.add_theme_font_size_override("normal_font_size", 11 if on else 12)
			rtl_eco.add_theme_font_size_override("bold_font_size", 13 if on else 15)
	if on != prev_mob:
		_last_tr_key = ""
	if is_instance_valid(_br_col):
		var br_r := -(edge_x + s_r)
		var br_b := -((6.0 if on else 16.0) + s_b)
		_br_col.offset_right = br_r
		_br_col.offset_left = br_r
		_br_col.offset_bottom = br_b
		_br_col.offset_top = br_b
		_br_col.add_theme_constant_override("separation", 5 if on else 8)
	if is_instance_valid(_br_wrap):
		_br_wrap.add_theme_constant_override("separation", 6 if on else 10)
	var cmd_h := 32.0 if on else 42.0
	for cbtn in _cmd_buttons:
		if is_instance_valid(cbtn):
			if on:
				cbtn.add_theme_font_size_override("font_size", 12)
				cbtn.add_theme_constant_override("icon_max_width", 16)
				cbtn.add_theme_constant_override("h_separation", 4)
			else:
				cbtn.remove_theme_font_size_override("font_size")
				cbtn.add_theme_constant_override("icon_max_width", 18)
				cbtn.add_theme_constant_override("h_separation", 6)
			cbtn.custom_minimum_size = Vector2(0, cmd_h)
			var bw := maxf(68.0 if on else 102.0, ceilf(cbtn.get_combined_minimum_size().x))
			var sz := Vector2(bw, cmd_h)
			cbtn.custom_minimum_size = sz
			cbtn.size = sz
			var cslot := cbtn.get_parent() as Control
			if cslot != null:
				cslot.custom_minimum_size = sz
	if on:
		# Mobile : column-reverse (tools above 44x44 compass at left:8+safe bottom:6+safe),
		# clearing room at left:60+safe bottom:6+safe for 方向盘 + 右键/返回 pills and D-pad above!
		_bl_wrap.offset_left = 8.0 + s_l
		_bl_wrap.offset_bottom = -(6.0 + s_b)
		_bl_wrap.offset_top = -(90.0 + s_b)
		_bl_wrap.add_theme_constant_override("separation", 4)
		_bl_wrap.move_child(tools, 0)
		_bl_wrap.move_child(_compass_card, 1)
		_compass_card.custom_minimum_size = Vector2(44, 44)
		_compass_card.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
		_compass_icon.custom_minimum_size = Vector2(34, 34)
		tools.add_theme_constant_override("separation", 4)
		for b in [_map_btn, _survey_btn]:
			if b != null:
				b.add_theme_font_size_override("font_size", 11)
				b.add_theme_constant_override("h_separation", 4)
				b.custom_minimum_size = Vector2(0, 28)
				var bw := maxf(68.0, ceilf(b.get_combined_minimum_size().x) + 2.0)
				b.custom_minimum_size = Vector2(bw, 28)
				b.size = Vector2(bw, 28)
				var slot := b.get_parent() as Control
				if slot != null:
					slot.custom_minimum_size = Vector2(bw, 28)
	else:
		_bl_wrap.offset_left = 16.0 + s_l
		_bl_wrap.offset_bottom = -(16.0 + s_b)
		_bl_wrap.offset_top = -(94.0 + s_b)
		_bl_wrap.add_theme_constant_override("separation", 10)
		_bl_wrap.move_child(_compass_card, 0)
		_bl_wrap.move_child(tools, 1)
		_compass_card.custom_minimum_size = Vector2(82, 82)
		_compass_card.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		_compass_icon.custom_minimum_size = Vector2(68, 68)
		tools.add_theme_constant_override("separation", 8)
		for b in [_map_btn, _survey_btn]:
			if b != null:
				b.remove_theme_font_size_override("font_size")
				b.add_theme_constant_override("h_separation", 6)
				b.custom_minimum_size = Vector2(0, 36)
				var bw := maxf(88.0, ceilf(b.get_combined_minimum_size().x) + 2.0)
				b.custom_minimum_size = Vector2(bw, 36)
				b.size = Vector2(bw, 36)
				var slot := b.get_parent() as Control
				if slot != null:
					slot.custom_minimum_size = Vector2(bw, 36)

func _make_hud_icon_btn(txt: String, ico: String, _tip: String) -> Button:
	var btn := Button.new()
	btn.focus_mode = Control.FOCUS_NONE
	btn.text = txt
	btn.icon = Uw2UiIcons.ui_icon(ico)
	btn.add_theme_constant_override("icon_max_width", 16)
	btn.add_theme_constant_override("h_separation", 6)
	btn.theme_type_variation = &"HudIconButton"
	btn.custom_minimum_size = Vector2(88, 36)
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	return btn

func _build_br() -> void:
	var br_col := VBoxContainer.new()
	_br_col = br_col
	br_col.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	br_col.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	br_col.grow_vertical = Control.GROW_DIRECTION_BEGIN
	br_col.offset_right = -16
	br_col.offset_bottom = -16
	br_col.offset_left = -16
	br_col.offset_top = -16
	br_col.alignment = BoxContainer.ALIGNMENT_END
	br_col.mouse_filter = Control.MOUSE_FILTER_IGNORE
	br_col.add_theme_constant_override("separation", 8)
	add_child(br_col)

	_sea_ctx_panel = PanelContainer.new()
	_sea_ctx_panel.visible = false
	_sea_ctx_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	_sea_ctx_panel.size_flags_horizontal = Control.SIZE_SHRINK_END
	_sea_ctx_panel.theme_type_variation = &"HudCardDark"
	br_col.add_child(_sea_ctx_panel)

	_sea_ctx_row = HBoxContainer.new()
	_sea_ctx_row.alignment = BoxContainer.ALIGNMENT_END
	_sea_ctx_row.mouse_filter = Control.MOUSE_FILTER_STOP
	_sea_ctx_row.add_theme_constant_override("separation", 8)
	_sea_ctx_panel.add_child(_sea_ctx_row)
	# Fixed persistent slots: land on the left, dock anchored at the right edge so positions never jump.
	_sea_land_btn = _make_sea_cmd_btn("登陆", "land", true, "", true)
	_sea_land_btn.visible = false
	_sea_dock_btn = _make_sea_cmd_btn("靠港", "dock", true, "", true)
	_sea_dock_btn.visible = false
	_sea_ctx_row.add_child(_sea_land_btn)
	_sea_ctx_row.add_child(_sea_dock_btn)

	_sea_bar_panel = PanelContainer.new()
	_sea_bar_panel.visible = false
	_sea_bar_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_sea_bar_panel.size_flags_horizontal = Control.SIZE_SHRINK_END
	_sea_bar_panel.theme_type_variation = &"HudCardDark"
	br_col.add_child(_sea_bar_panel)

	_sea_bar_row = HBoxContainer.new()
	_sea_bar_row.alignment = BoxContainer.ALIGNMENT_END
	_sea_bar_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_sea_bar_row.add_theme_constant_override("separation", 6)
	_sea_bar_panel.add_child(_sea_bar_row)

	var br_wrap := HBoxContainer.new()
	_br_wrap = br_wrap
	br_wrap.size_flags_horizontal = Control.SIZE_SHRINK_END
	br_wrap.alignment = BoxContainer.ALIGNMENT_END
	br_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	br_wrap.add_theme_constant_override("separation", 10)
	br_col.add_child(br_wrap)

	for spec in [["情报", "info", "info"], ["经营", "manage", "manage"], ["随身物", "belongings", "belongings"], ["菜单", "menu", "menu"]]:
		var slot := Control.new()
		slot.custom_minimum_size = Vector2(102, 42)
		slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var btn := Button.new()
		btn.focus_mode = Control.FOCUS_NONE
		btn.text = str(spec[0])
		var ico_key := str(spec[2])
		var cmd_tex := Uw2UiIcons.ui_icon(ico_key)
		if cmd_tex == null:
			cmd_tex = Uw2VectorIcon.make_texture(ico_key, 16, Uw2Theme.HUD_CREAM_TEXT)
		if cmd_tex != null:
			btn.icon = cmd_tex
			btn.add_theme_constant_override("icon_max_width", 18)
			btn.add_theme_constant_override("h_separation", 6)
		btn.size = Vector2(102, 42)
		btn.custom_minimum_size = Vector2(102, 42)
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		btn.theme_type_variation = &"HudCmdButton"
		var act := str(spec[1])
		btn.mouse_entered.connect(func() -> void:
			if not _input_locked and not btn.disabled:
				_tween_y(btn, -1.0)
		)
		btn.mouse_exited.connect(func() -> void:
			_tween_y(btn, 0.0)
		)
		btn.pressed.connect(func():
			if not _input_locked:
				action_requested.emit(act)
		)
		slot.add_child(btn)
		br_wrap.add_child(slot)
		_cmd_buttons.append(btn)

func sync() -> void:
	if game_state == null or port_scene == null:
		return
	var at_sea := game_state.get_global("port", null) == null
	var P := port_scene.port if not at_sea else 255
	if not at_sea and P >= Uw2WorldHelpers.TOTAL_PORTS:
		return
	var hero_id := int(game_state.get_global("hero", 0))
	var yr := int(game_state.get_global("year", 0))
	var mo := int(game_state.get_global("month", 0))
	var dy := int(game_state.get_global("day", 0))
	var t := int(game_state.get_global("time", 24)) if at_sea else port_scene.time_slot
	@warning_ignore("integer_division")
	var hh := ((int(t / 3) + 11) % 12) + 1
	var mm := "%02d" % ((t % 3) * 20)
	var ap := "PM" if t >= 36 else "AM"
	var date_sep := "\n" if _bl_narrow_mode else "  "
	var date_txt := "A.D.%d %d %d" % [yr + 1501, mo + 1, dy + 1] if at_sea else "A.D.%d %d %d%s%d:%s%s" % [yr + 1501, mo + 1, dy + 1, date_sep, hh, mm, ap]
	var hd: Dictionary = game_state.get_hero_data()
	var fame := maxi(int(hd.get("tradeFame", 0)), maxi(int(hd.get("pirateFame", 0)), int(hd.get("adventureFame", 0))))
	var money := int(game_state.get_global("money", 0))
	@warning_ignore("integer_division")
	var bars := int(money / 10000)
	var gold := money % 10000
	var sup_water := 0
	var sup_food := 0
	var sup_mat := 0
	var sup_shot := 0
	if at_sea:
		var hfl: Dictionary = sea_scene.hero_fl() if sea_scene != null else {}
		for i in range(Uw2Flags.FLEET_SHIPS):
			var slot := Uw2WorldHelpers.fleet_ship_slot(hfl, i)
			if (int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
				continue
			var cs := game_state.crew_slot(i)
			if cs.is_empty():
				continue
			sup_water += int(cs.get("water", 0))
			sup_food += int(cs.get("food", 0))
			sup_mat += int(cs.get("material", 0))
			sup_shot += int(cs.get("ammo", 0))
		@warning_ignore("integer_division")
		sup_water = int(sup_water / 10)
		@warning_ignore("integer_division")
		sup_food = int(sup_food / 10)

	var tl_key := "%s|%d|%s|%d|%d|%d|%d,%d,%d,%d" % [
		"S" if at_sea else "P", hero_id, date_txt, fame, bars, gold, sup_water, sup_food, sup_mat, sup_shot
	]
	if tl_key != _last_tl_key:
		_last_tl_key = tl_key
		var hero_rec: Dictionary = game_state.get_person(hero_id)
		_tl_portrait.texture = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(hero_rec), game_state.is_gaiden, hero_id)
		_tl_date_lbl.text = date_txt
		if _tl_grid.get_child_count() != (4 if at_sea else 3):
			for ch in _tl_grid.get_children():
				_tl_grid.remove_child(ch)
				ch.queue_free()
			_tl_grid.columns = 2
			if at_sea:
				for k_s in [["水", "water"], ["粮食", "food"], ["物资", "lumber"], ["炮弹", "ammo"]]:
					_add_stat_pair(_tl_grid, str(k_s[0]), "-", Uw2Theme.INK_DARK, str(k_s[1]))
			else:
				for k_p in [["声望", "scale"], ["金块", "ingot"], ["金币", "coin"]]:
					_add_stat_pair(_tl_grid, str(k_p[0]), "-", Uw2Theme.INK_DARK, str(k_p[1]))
		if at_sea:
			_set_stat_pair(_tl_grid, 0, "水", str(sup_water), Uw2Theme.DANGER_RED if sup_water <= 10 else Uw2Theme.INFO_BLUE)
			_set_stat_pair(_tl_grid, 1, "粮食", str(sup_food), Uw2Theme.DANGER_RED if sup_food <= 10 else Uw2Theme.SUCCESS_GREEN)
			_set_stat_pair(_tl_grid, 2, "物资", str(sup_mat), Uw2Theme.INK_DARK)
			_set_stat_pair(_tl_grid, 3, "炮弹", str(sup_shot), Uw2Theme.INK_DARK)
		else:
			_set_stat_pair(_tl_grid, 0, "声望", str(fame), Uw2Theme.INK_DARK)
			_set_stat_pair(_tl_grid, 1, "金块", str(bars), Uw2Theme.RARE_GOLD)
			_set_stat_pair(_tl_grid, 2, "金币", str(gold), Uw2Theme.RARE_GOLD)

	_sync_tl_status_strip(at_sea)
	_apply_tr_chrome_mode(at_sea)
	if at_sea:
		_sync_sea_panels()
		return
	_tr_sea_box.visible = false
	_tr_port_body.visible = true
	_sea_stats_toggle.visible = false
	_sea_stats_grid.visible = false
	_pm_grid.visible = true
	_sea_ctx_panel.visible = false
	_sticky_dock_pid = -1
	_sticky_dock_until_ms = 0
	_sea_bar_panel.visible = false
	_survey_btn.visible = false
	# TR port panel
	var pr: Dictionary = game_state.get_port(P)
	var port_name := Uw2TextUtil.clean_text(str(pr.get("name", "")))
	var eco: Dictionary = game_state.get_port_economy(P) if P < 100 else {}
	var region_name := "补给港"
	if not eco.is_empty() and messages != null:
		region_name = messages.message_string(Uw2MessageId.IBERIA_REGION + int(eco.get("priceRegion", 0))).strip_edges()
	var owner_idx := (int(pr.get("region", 0)) & int(Uw2Flags.PortRegion["OWNER_MASK"])) if P < 100 else 6
	var nat_name := port_scene.nations[owner_idx] if owner_idx < port_scene.nations.size() else ""
	var standings: Variant = hd.get("countryStanding", [])
	var standing := int(standings[owner_idx]) if (standings is Array and owner_idx < standings.size()) else 100
	var disguised := owner_idx == 2 and Uw2WorldHelpers.is_miranda_ottoman_disguised(game_state)
	var is_alert := owner_idx < Uw2WorldHelpers.TOTAL_COUNTRIES and not disguised and standing < 80
	var badge_txt := "中立港" if owner_idx >= Uw2WorldHelpers.TOTAL_COUNTRIES else (
		"%s · 警戒" % (nat_name if not nat_name.is_empty() else "他国") if is_alert else (
			"%s · 伪装" % (nat_name if not nat_name.is_empty() else "奥斯曼") if disguised else "%s同盟" % (nat_name if not nat_name.is_empty() else "本国")
		)
	)
	var com := int(eco.get("commerce", 0)) if not eco.is_empty() else 0
	var ind := int(eco.get("industry", 0)) if not eco.is_empty() else 0
	var com_inv := int(eco.get("commerceInvest", 0)) if not eco.is_empty() else 0
	var ind_inv := int(eco.get("industryInvest", 0)) if not eco.is_empty() else 0
	var avg_price := 100
	if not eco.is_empty():
		var prices: Variant = eco.get("prices", [])
		if prices is Array and prices.size() >= 10:
			var s := 0
			for i in range(10):
				s += int(prices[i])
			@warning_ignore("integer_division")
			avg_price = int(s / 10) + 50
	var eco_extra: Dictionary = Uw2WorldHelpers.get_port_eco_extra(eco) if not eco.is_empty() else {}
	var bdays: Variant = eco_extra.get("buildDays", null)
	var inf_vals: Array[int] = []
	if not eco.is_empty() and not is_alert:
		var inf_arr: Variant = eco.get("influence", [])
		for i in range(Uw2WorldHelpers.TOTAL_COUNTRIES):
			inf_vals.append(int(inf_arr[i]) if (inf_arr is Array and i < inf_arr.size()) else 0)
	var show_sup := (not eco.is_empty()) and (not is_alert) and _port_support_expanded
	var sup_key := "%d|%d|%s|%s" % [P, owner_idx, str(inf_vals), str(_bl_mobile_mode)] if ((not eco.is_empty()) and (not is_alert)) else ""
	_cur_sup_key = sup_key
	var want_sup_rebuild := sup_key != _last_sup_key and (show_sup or sup_key.is_empty())
	var want_sup_vis := show_sup and _tr_sup_grid.get_child_count() > 0
	var tr_key := "%d|%s|%s|%s|%s|%d|%d|%d|%d|%d" % [P, port_name, region_name, badge_txt, str(bdays), com, ind, com_inv, ind_inv, avg_price]
	if tr_key != _last_tr_key or want_sup_rebuild or _tr_sup_grid.visible != want_sup_vis:
		_last_tr_key = tr_key
		var crest_tex := Uw2UiIcons.nation_crest(owner_idx)
		_tr_crest.texture = crest_tex
		_tr_crest.visible = crest_tex != null
		_tr_port_name.text = port_name
		_tr_region_lbl.text = region_name
		_tr_owner_lbl.text = badge_txt
		if owner_idx >= Uw2WorldHelpers.TOTAL_COUNTRIES:
			_tr_owner_ico.visible = false
			_tr_owner_pill.theme_type_variation = &"HudOwnerPillNeutral"
			_tr_owner_lbl.add_theme_color_override("font_color", Uw2Theme.HUD_PILL_NEU_FG)
		elif is_alert:
			_tr_owner_ico.visible = true
			_tr_owner_pill.theme_type_variation = &"HudOwnerPillErr"
			_tr_owner_lbl.add_theme_color_override("font_color", Uw2Theme.HUD_PILL_ERR_FG)
		else:
			_tr_owner_ico.visible = false
			_tr_owner_pill.theme_type_variation = &"HudOwnerPillGold"
			_tr_owner_lbl.add_theme_color_override("font_color", Uw2Theme.HUD_PILL_GOLD_FG)
		var has_eco := not eco.is_empty()
		var show_build := has_eco and bdays != null and int(bdays) != Uw2Flags.EMPTY_SLOT
		_tr_eco_row1.visible = has_eco
		_tr_eco_row2.visible = show_build
		if has_eco:
			_tr_com_lbl.text = "[center][font_size=11][color=#7a6343]商业[/color][/font_size]\n[b]%d[/b]\n[font_size=10][color=#8a6428]投资 %d[/color][/font_size][/center]" % [com, com_inv]
			_tr_price_lbl.text = "[center][font_size=11][color=#7a6343]物价[/color][/font_size]\n[b][color=#8a5d17]%d%%[/color][/b][/center]" % avg_price
			_tr_ind_lbl.text = "[center][font_size=11][color=#7a6343]工业[/color][/font_size]\n[b]%d[/b]\n[font_size=10][color=#8a6428]投资 %d[/color][/font_size][/center]" % [ind, ind_inv]
			if show_build:
				_tr_build_pill.visible = true
				_tr_build_lbl.text = "造船 剩%d天" % int(bdays) if int(bdays) > 0 else "新船完工"
			else:
				_tr_build_pill.visible = false
		else:
			_tr_build_pill.visible = false
		var show_alert := has_eco and is_alert
		_tr_alert_lbl.visible = show_alert
		if _tr_alert_lbl.get_parent() is Control:
			(_tr_alert_lbl.get_parent() as Control).visible = show_alert
		if is_alert:
			_tr_alert_lbl.text = "声望 < 80"
		_tr_sup_wrap.visible = (not eco.is_empty()) and (not is_alert)
		if sup_key != _last_sup_key and (show_sup or sup_key.is_empty()):
			_last_sup_key = sup_key
			for ch in _tr_sup_grid.get_children():
				_tr_sup_grid.remove_child(ch)
				ch.queue_free()
			if show_sup:
				_tr_sup_grid.add_theme_constant_override("h_separation", 8 if _bl_mobile_mode else 12)
				for i in range(inf_vals.size()):
					var nn := port_scene.nations[i] if i < port_scene.nations.size() else ("国%d" % (i + 1))
					var is_own := owner_idx == i
					var row_box := VBoxContainer.new()
					row_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					row_box.add_theme_constant_override("separation", 2)
					var h := HBoxContainer.new()
					h.add_theme_constant_override("separation", 4)
					var sup_crest := Uw2UiIcons.nation_crest(i)
					if sup_crest != null:
						h.add_child(Uw2UiIcons.make_icon(sup_crest, 14))
					var nl := Label.new()
					nl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					nl.text = nn + (" ★" if is_own else "")
					nl.add_theme_font_size_override("font_size", 12)
					nl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
					var pl := Label.new()
					pl.text = "%d%%" % inf_vals[i]
					pl.add_theme_font_override("font", Uw2Theme.build_font(true))
					pl.add_theme_font_size_override("font_size", 12)
					pl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
					h.add_child(nl)
					h.add_child(pl)
					row_box.add_child(h)
					var pb := ProgressBar.new()
					pb.show_percentage = false
					pb.custom_minimum_size = Vector2(0, 5)
					pb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					pb.max_value = 100
					pb.value = mini(100, inf_vals[i])
					pb.theme_type_variation = &"Uw2BarGold" if is_own else &"Uw2BarGreen"
					row_box.add_child(pb)
					_tr_sup_grid.add_child(row_box)
		_tr_sup_btn.text = "各国支持度 ▲" if _port_support_expanded else "各国支持度 ▼"
		_tr_sup_grid.visible = show_sup and _tr_sup_grid.get_child_count() > 0

	# 12 Building Grid
	var present_mask := 0
	var open_mask := 0
	for k in range(12):
		if not Uw2PortMove.present(port_scene, k):
			continue
		present_mask |= 1 << k
		if port_scene.is_open(k):
			open_mask |= 1 << k
	var guard_key := "N"
	if not port_scene.night():
		var gparts: PackedStringArray = []
		for bi in range(4, 8):
			var np := port_scene.npc(bi)
			if int(np["d"]) == 2:
				gparts.append("%d,%d" % [int(np["x"]), int(np["y"])])
		guard_key = ";".join(gparts)
	var cur_wx := port_scene.vx + port_scene.hx
	var cur_wy := port_scene.vy + port_scene.hy
	var jumped := maxi(absi(cur_wx - _last_reach_pos.x), absi(cur_wy - _last_reach_pos.y)) > 2
	var reach_key := "%s|%d|%d|%d|%d|%s" % ["G" if game_state.is_gaiden else "U", P, port_scene.ground_map_version, present_mask, open_mask, guard_key]
	if reach_key != _last_reach_key or jumped:
		_last_reach_key = reach_key
		_last_reach_mask = Uw2PortMove.reachable_mask(port_scene) if present_mask != 0 else 0
	_last_reach_pos = Vector2i(cur_wx, cur_wy)
	var is_mosque := port_scene.colony_church()
	var pm_key := "%s|%d|%d|%d|%d|%d|%d" % ["G" if game_state.is_gaiden else "U", P, present_mask, open_mask, _last_reach_mask, 1 if _input_locked else 0, 1 if is_mosque else 0]
	_pm_card.visible = present_mask != 0
	if pm_key != _last_pm_key:
		_last_pm_key = pm_key
		for k in range(12):
			var item: Dictionary = _pm_buttons[k]
			var btn: Button = item["btn"]
			var dot: Panel = item["dot"]
			var lbl: Label = item["lbl"]
			var is_pres := (present_mask & (1 << k)) != 0
			var is_op := (open_mask & (1 << k)) != 0
			var is_ok := (_last_reach_mask & (1 << k)) != 0
			var b_txt: String = str(BLD_NAMES[k])
			var ico_key := "bld_%d" % k
			if k == 7 and game_state.is_gaiden:
				if P == 4:
					b_txt = "海盗总部"
					ico_key = "bld_7_pirate"
				elif P == 8:
					b_txt = "贝尔蒂家"
					ico_key = "bld_7_berti"
			elif k == 10 and is_mosque:
				ico_key = "bld_10_mosque"
			var ico_rect := item.get("ico", null) as TextureRect
			if ico_rect != null:
				var want_tex := Uw2UiIcons.bld_icon(ico_key)
				if ico_rect.texture != want_tex:
					ico_rect.texture = want_tex
			lbl.text = b_txt
			btn.disabled = _input_locked or (not is_pres) or (not is_ok)
			if btn.disabled:
				Uw2Theme.reset_button_hover(btn)
			btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if (_input_locked or not is_pres) else (Control.CURSOR_FORBIDDEN if not is_ok else Control.CURSOR_POINTING_HAND)
			dot.visible = is_pres
			dot.theme_type_variation = &"PortOpenDot" if is_op else &"PortClosedDot"
			var want_var: StringName = &"HudPortBtnAbsent" if not is_pres else &"HudPortBtn"
			if btn.theme_type_variation != want_var:
				btn.theme_type_variation = want_var
			if not is_pres:
				btn.modulate.a = 0.28
			elif _input_locked or not is_ok:
				btn.modulate.a = 0.42
			elif not is_op:
				btn.modulate.a = 0.72
			else:
				btn.modulate.a = 1.0

	# BL Compass & map button
	var deg := float(sea_scene.needle) * 45.0 if (at_sea and sea_scene != null) else float(port_scene.needle) * 90.0
	var bl_key := "%.1f" % deg
	if bl_key != _last_bl_key:
		_last_bl_key = bl_key
		_compass_icon.angle_deg = deg
		_compass_icon.queue_redraw()
	var can_map := Uw2StoryBusiness.get_explore_total(game_state) > 0
	var t_key := "%s|%s" % [str(can_map), str(_input_locked)]
	if t_key != _last_tools_key:
		_last_tools_key = t_key
		_map_btn.disabled = _input_locked or not can_map
		_map_btn.modulate.a = 0.45 if (_input_locked or not can_map) else 1.0

func _sync_tl_status_strip(at_sea: bool) -> void:
	if not at_sea or sea_scene == null:
		_tl_status_strip.visible = false
		_last_tl_status_key = ""
		return
	var g := game_state.globals()
	var sf2 := int(g.get("seaFlags2", 0))
	var is_landed := (sf2 & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0
	var is_stopped := (sf2 & Uw2Flags.SeaFlag2["STOPPED"]) != 0 and not is_landed
	var is_deleg := (sf2 & Uw2Flags.SeaFlag2["DELEGATED"]) != 0
	var deleg_name := sea_scene.delegated_port_name()
	var dis := sea_scene.active_sea_disasters()
	var dis_keys: PackedStringArray = []
	for d_v in dis:
		dis_keys.append("%s:%s" % [str(d_v["kind"]), str(d_v["med_label"])])
	var skey := "%s|%s|%s|%s|%s|%s" % [str(is_deleg), deleg_name, str(is_stopped), ",".join(dis_keys), str(_input_locked), str(_bl_mobile_mode)]
	if skey == _last_tl_status_key:
		return
	_last_tl_status_key = skey
	for ch in _tl_status_strip.get_children():
		ch.queue_free()
	var has_any := is_deleg or is_stopped or not dis.is_empty()
	_tl_status_strip.visible = has_any
	if not has_any:
		return
	var act_h := 18.0 if _bl_mobile_mode else 20.0
	var pill_fs := 11 if _bl_mobile_mode else 12
	_tl_status_strip.add_theme_constant_override("h_separation", 4 if _bl_mobile_mode else 5)
	_tl_status_strip.add_theme_constant_override("v_separation", 3 if _bl_mobile_mode else 4)
	if is_deleg:
		var p := _make_status_pill(false, true)
		var hb := HBoxContainer.new(); hb.add_theme_constant_override("separation", 5 if _bl_mobile_mode else 6); hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var lb := Label.new(); lb.text = "自动航行 · %s" % deleg_name if not deleg_name.is_empty() else "自动航行"
		lb.add_theme_font_override("font", Uw2Theme._get_raw_family_font("sans", true))
		lb.add_theme_font_size_override("font_size", pill_fs); lb.add_theme_color_override("font_color", Color("#f0e3c4"))
		var cb := Button.new(); cb.text = "取消"; cb.disabled = _input_locked
		cb.focus_mode = Control.FOCUS_NONE
		cb.theme_type_variation = &"StatusPillAct"
		cb.custom_minimum_size = Vector2(0, act_h)
		cb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		Uw2Theme.set_interactive_cursor(cb, not cb.disabled)
		cb.pressed.connect(func():
			if not _input_locked:
				action_requested.emit("cancelDelegate")
		)
		hb.add_child(lb); hb.add_child(cb); p.add_child(hb); _tl_status_strip.add_child(p)
	elif is_stopped:
		var p := _make_status_pill(false, false)
		var sb := Button.new()
		sb.focus_mode = Control.FOCUS_NONE
		sb.text = "已停船"
		sb.flat = true
		sb.disabled = _input_locked
		sb.custom_minimum_size = Vector2(0, act_h)
		sb.add_theme_font_override("font", Uw2Theme._get_raw_family_font("sans", true))
		sb.add_theme_font_size_override("font_size", pill_fs)
		sb.add_theme_color_override("font_color", Color("#f0e3c4"))
		sb.add_theme_color_override("font_hover_color", Color("#fff6dc"))
		sb.add_theme_color_override("font_pressed_color", Color("#f0e3c4"))
		sb.add_theme_color_override("font_hover_pressed_color", Color("#f0e3c4"))
		sb.add_theme_color_override("font_focus_color", Color("#f0e3c4"))
		sb.add_theme_stylebox_override("normal", StyleBoxEmpty.new())
		sb.add_theme_stylebox_override("hover", StyleBoxEmpty.new())
		sb.add_theme_stylebox_override("pressed", StyleBoxEmpty.new())
		sb.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
		Uw2Theme.set_interactive_cursor(sb, not sb.disabled)
		sb.pressed.connect(func():
			if not _input_locked:
				action_requested.emit("stopToggle")
		)
		p.add_child(sb); _tl_status_strip.add_child(p)
	for d_item in dis:
		var m_lbl := str(d_item["med_label"])
		var p := _make_status_pill(true, not m_lbl.is_empty())
		var hb := HBoxContainer.new(); hb.add_theme_constant_override("separation", 4 if _bl_mobile_mode else 5); hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var crest_sz := 12 if _bl_mobile_mode else 13
		var crest := Uw2VectorIcon.new("warning_crest", Vector2(crest_sz, crest_sz))
		crest.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		hb.add_child(crest)
		var lb := Label.new(); lb.text = str(d_item["label"])
		lb.add_theme_font_override("font", Uw2Theme._get_raw_family_font("sans", true))
		lb.add_theme_font_size_override("font_size", pill_fs); lb.add_theme_color_override("font_color", Color("#fce5dc"))
		hb.add_child(lb)
		if not m_lbl.is_empty():
			var d_kind := str(d_item["kind"])
			var mb := Button.new(); mb.text = m_lbl; mb.disabled = _input_locked
			mb.focus_mode = Control.FOCUS_NONE
			mb.theme_type_variation = &"StatusPillActDanger"
			mb.custom_minimum_size = Vector2(0, act_h)
			mb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			Uw2Theme.set_interactive_cursor(mb, not mb.disabled)
			mb.pressed.connect(func():
				if not _input_locked:
					action_requested.emit("medicine:" + d_kind)
			)
			hb.add_child(mb)
		p.add_child(hb); _tl_status_strip.add_child(p)

func _make_status_pill(is_danger: bool, has_action: bool = false) -> PanelContainer:
	var p := PanelContainer.new()
	p.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	p.custom_minimum_size = Vector2(0, 22 if _bl_mobile_mode else 26)
	var pad_l := 7 if _bl_mobile_mode else 9
	var pad_r := (3 if _bl_mobile_mode else 4) if has_action else (7 if _bl_mobile_mode else 9)
	var pad_v := 2 if _bl_mobile_mode else 3
	var sb := StyleBoxFlat.new()
	if is_danger:
		sb.bg_color = Color(0.32, 0.09, 0.09, 0.94)
		sb.border_color = Color("#c85a4c")
	else:
		sb.bg_color = Color(0.082, 0.157, 0.267, 0.92)
		sb.border_color = Color(0.722, 0.569, 0.263, 0.85)
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(2)
	sb.content_margin_left = pad_l
	sb.content_margin_right = pad_r
	sb.content_margin_top = pad_v
	sb.content_margin_bottom = pad_v
	sb.shadow_size = 5
	sb.shadow_offset = Vector2(0, 2)
	sb.shadow_color = Color(0, 0, 0, 0.32)
	p.add_theme_stylebox_override("panel", sb)
	return p

func _find_survey_item_name() -> String:
	var best_pow := 999999
	var best_name := ""
	for i in range(Uw2Flags.INV_SLOTS):
		var v: Variant = game_state.inventory(i)
		if v == null:
			continue
		var iid := int(v)
		var it := game_state.get_item(iid)
		if (int(it.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]) != Uw2Flags.ItemKind["SURVEY"]:
			continue
		var pw := int(it.get("power", 999))
		if best_name.is_empty() or pw < best_pow:
			best_pow = pw
			best_name = Uw2TextUtil.clean_text(str(it.get("name", "")))
	return best_name

func _update_sea_stat_bars(ss: Dictionary, animate: bool) -> void:
	var sea_pm_key := "SEA|%d|%d|%d|%d|%d|%d/%d|%d" % [
		int(ss.get("turn", 0)), int(ss.get("prop", 0)), int(ss.get("minDur", 0)),
		int(ss.get("loadPct", 0)), int(ss.get("sightPct", 0)), int(ss.get("crewSum", 0)),
		int(ss.get("maxCrewSum", 0)), int(ss.get("morale", 0)),
	]
	if sea_pm_key == _last_pm_key:
		return
	_last_pm_key = sea_pm_key
	var c_sum := int(ss.get("crewSum", 0))
	var c_max := maxi(1, int(ss.get("maxCrewSum", 1)))
	@warning_ignore("integer_division")
	var c_pct := int(c_sum * 100 / c_max)
	var bars := [
		[str(int(ss.get("turn", 0))), int(ss.get("turn", 0)), ""],
		[str(int(ss.get("prop", 0))), int(ss.get("prop", 0)), ""],
		[str(int(ss.get("minDur", 0))), int(ss.get("minDur", 0)), "red" if int(ss.get("minDur", 0)) < 40 else "green"],
		["%d%%" % int(ss.get("loadPct", 0)), int(ss.get("loadPct", 0)), "red" if int(ss.get("loadPct", 0)) >= 90 else ""],
		["%d%%" % int(ss.get("sightPct", 0)), int(ss.get("sightPct", 0)), ""],
		["%d/%d" % [c_sum, int(ss.get("maxCrewSum", 0))], c_pct, "red" if c_pct < 40 else "green"],
		[str(int(ss.get("morale", 0))), int(ss.get("morale", 0)), "red" if int(ss.get("morale", 0)) < 40 else "green"],
	]
	for i in range(mini(bars.size(), _sea_stat_rows.size())):
		var item: Array = bars[i]
		var row_ref: Dictionary = _sea_stat_rows[i]
		(row_ref["val_lbl"] as Label).text = str(item[0])
		var tone := str(item[2])
		var pb: ProgressBar = row_ref["bar"] as ProgressBar
		var want_bar_var: StringName = &"Uw2BarRed" if tone == "red" else (&"Uw2BarGreen" if tone == "green" else &"Uw2BarGold")
		if pb.theme_type_variation != want_bar_var:
			pb.theme_type_variation = want_bar_var
		var target_v := clampf(float(item[1]), 0.0, 100.0)
		if animate:
			Uw2Theme.animate_bar_value(pb, target_v, 0.28)
		else:
			pb.value = target_v

func _sync_sea_panels() -> void:
	if sea_scene == null:
		return
	_tr_sea_box.visible = true
	_tr_port_body.visible = false
	_pm_grid.visible = false
	_pm_card.visible = true
	var prev_grid_vis := _sea_stats_grid.visible
	if _bl_mobile_mode:
		_sea_stats_toggle.visible = true
		_sea_stats_toggle.text = "船况 ▲" if _sea_stats_expanded else "船况 ▼"
		_sea_stats_grid.visible = _sea_stats_expanded
	else:
		# Desktop matches where.uw2-hud-pm-toggle is hidden and stats stay visible.
		_sea_stats_expanded = true
		_sea_stats_toggle.visible = false
		_sea_stats_grid.visible = true
	if prev_grid_vis != _sea_stats_grid.visible:
		_shrink_tr_panel()
	var surv_name := _find_survey_item_name()
	_survey_btn.visible = not surv_name.is_empty()

	var dirs := ["北", "东北", "东", "东南", "南", "西南", "西", "西北"]
	var g := game_state.globals()
	var pf := int(g.get("portFlags", 0))
	var wc := int(g.get("windCur", 0))
	var wd := (pf & Uw2Flags.SeaWind["DIR_MASK"]) >> 3
	var ws := pf & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var cd := (wc & Uw2Flags.SeaWind["DIR_MASK"]) >> 3
	var cs := wc & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var fl := sea_scene.hero_fl()
	var hd := int(fl.get("dir", 8))
	var spd := (sea_scene.speed + 1) >> 1
	var days := int(g.get("daysAtSea", 0))
	_sea_wind_icon.visible = true
	_sea_wind_icon.kind = "dial_arrow" if ws > 0 else "dial_dot"
	_sea_wind_icon.icon_color = Uw2Theme.SUCCESS_GREEN if ws > 0 else Uw2Theme.INK_MUTED
	_sea_wind_icon.angle_deg = float(wd & 7) * 45.0
	_sea_wind_icon.queue_redraw()
	_tr_sea_wind_lbl.text = "%s %d" % [dirs[wd & 7], ws] if ws > 0 else "无风"
	_sea_cur_icon.visible = true
	_sea_cur_icon.kind = "dial_arrow" if cs > 0 else "dial_dot"
	_sea_cur_icon.icon_color = Uw2Theme.INFO_BLUE if cs > 0 else Uw2Theme.INK_MUTED
	_sea_cur_icon.angle_deg = float(cd & 7) * 45.0
	_sea_cur_icon.queue_redraw()
	_tr_sea_cur_lbl.text = "%s %d" % [dirs[cd & 7], cs] if cs > 0 else "平静"
	var h_deg := rad_to_deg(sea_scene.hero_heading_rad()) if hd < 8 else float(hd & 7) * 45.0
	_sea_head_icon.visible = true
	_sea_head_icon.kind = "dial_arrow" if hd < 8 else "dial_dot"
	_sea_head_icon.icon_color = Uw2Theme.DANGER_RED if hd < 8 else Uw2Theme.INK_MUTED
	_sea_head_icon.angle_deg = h_deg
	_sea_head_icon.queue_redraw()
	_tr_sea_head_lbl.text = "%d节  %d天" % [spd if hd < 8 else 0, days]

	var ss: Dictionary = sea_scene.sea_stats
	_pm_card.visible = not ss.is_empty()
	if _sea_stats_expanded and not ss.is_empty():
		_update_sea_stat_bars(ss, not _bl_mobile_mode)

	var live_dock_pid := sea_scene.nearby_dock_port()
	var now_ms := Time.get_ticks_msec()
	var land_info := sea_scene.nearby_land_info()
	var is_landed := bool(land_info.get("landed", false))
	if live_dock_pid >= 0 and not is_landed:
		_sticky_dock_pid = live_dock_pid
		_sticky_dock_until_ms = now_ms + 700
	elif is_landed or now_ms > _sticky_dock_until_ms:
		_sticky_dock_pid = -1
	var dock_pid := get_active_dock_pid()
	var disc_name := str(land_info.get("discoveryName", ""))
	var sf2 := int(g.get("seaFlags2", 0))
	var is_stopped := (sf2 & Uw2Flags.SeaFlag2["STOPPED"]) != 0
	var can_del := sea_scene.can_delegate()
	var near_cnt := sea_scene.near_admirals(2).size()
	var t_slot := int(g.get("time", 24))
	var is_night := t_slot < 15 or t_slot >= 60

	var ctx_key := "%d|%s|%d|%s|%s|%s" % [dock_pid, str(is_landed), int(land_info.get("count", 0)), disc_name, str(_input_locked), str(_bl_mobile_mode)]
	if ctx_key != _last_sea_ctx_key:
		_last_sea_ctx_key = ctx_key
		var show_dock := dock_pid >= 0
		var show_land := is_landed or int(land_info.get("count", 0)) > 0
		_sea_ctx_panel.visible = show_dock or show_land
		var ctx_min_w := 68.0 if _bl_mobile_mode else 88.0
		var ctx_min_h := 28.0 if _bl_mobile_mode else 32.0
		var ctx_var: StringName = &"SeaCtxButtonMob" if _bl_mobile_mode else &"SeaCtxButton"
		_sea_land_btn.visible = show_land
		if show_land:
			_sea_land_btn.text = "探索" if is_landed else ("登陆 · %s" % disc_name if not disc_name.is_empty() else "登陆")
			_sea_land_btn.theme_type_variation = ctx_var
			_sea_land_btn.custom_minimum_size = Vector2(ctx_min_w, ctx_min_h)
			_sea_land_btn.disabled = _input_locked
			_sea_land_btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if _input_locked else Control.CURSOR_POINTING_HAND
		_sea_dock_btn.visible = show_dock
		if show_dock:
			var pname := Uw2TextUtil.clean_text(str(game_state.port(dock_pid).get("name", "")))
			_sea_dock_btn.text = "靠港 · %s" % pname
			_sea_dock_btn.theme_type_variation = ctx_var
			_sea_dock_btn.custom_minimum_size = Vector2(ctx_min_w, ctx_min_h)
			_sea_dock_btn.disabled = _input_locked
			_sea_dock_btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if _input_locked else Control.CURSOR_POINTING_HAND

	_sea_bar_panel.visible = true
	var bar_sig := "%s|%s|%s|%d|%s|%s" % [str(is_stopped), str(is_landed), str(can_del), near_cnt, str(is_night), str(_input_locked)]
	if _sea_bar_row.get_child_count() == 0 or _sea_bar_row.get_meta("bar_sig", "") != bar_sig:
		_sea_bar_row.set_meta("bar_sig", bar_sig)
		if _sea_bar_row.get_child_count() == 0:
			var b_stop0 := _make_sea_cmd_btn("停船", "stopToggle", false)
			_sea_bar_row.add_child(b_stop0)
			var b_del0 := _make_sea_cmd_btn("委任", "delegate", false)
			_sea_bar_row.add_child(b_del0)
			var sep := ColorRect.new()
			sep.custom_minimum_size = Vector2(1, 14 if _bl_mobile_mode else 18)
			sep.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			sep.color = Color(0.83, 0.65, 0.29, 0.40)
			_sea_bar_row.add_child(sep)
			_sea_bar_row.add_child(_make_sea_cmd_btn("侦察", "scout", false))
			_sea_bar_row.add_child(_make_sea_cmd_btn("交涉", "negotiate", false, ""))
			_sea_bar_row.add_child(_make_sea_cmd_btn("战斗", "battle", false, ""))
		var b_min_w := 48.0 if _bl_mobile_mode else 68.0
		var b_min_h := 28.0 if _bl_mobile_mode else 32.0
		var b_sep := _sea_bar_row.get_child(2) as ColorRect
		b_sep.custom_minimum_size = Vector2(1, 14 if _bl_mobile_mode else 18)
		var b_stop := _sea_bar_row.get_child(0) as Button
		b_stop.text = "起航" if is_stopped else "停船"
		b_stop.theme_type_variation = (&"SeaCmdButtonPrimaryMob" if is_stopped else &"SeaCmdButtonMob") if _bl_mobile_mode else (&"SeaCmdButtonPrimary" if is_stopped else &"SeaCmdButton")
		b_stop.custom_minimum_size = Vector2(b_min_w, b_min_h)
		b_stop.disabled = _input_locked or is_landed
		b_stop.mouse_default_cursor_shape = Control.CURSOR_ARROW if b_stop.disabled else Control.CURSOR_POINTING_HAND
		var b_del := _sea_bar_row.get_child(1) as Button
		b_del.theme_type_variation = &"SeaCmdButtonMob" if _bl_mobile_mode else &"SeaCmdButton"
		b_del.custom_minimum_size = Vector2(b_min_w, b_min_h)
		b_del.disabled = _input_locked or not can_del
		b_del.mouse_default_cursor_shape = Control.CURSOR_ARROW if b_del.disabled else Control.CURSOR_POINTING_HAND
		for idx_b in [3, 4, 5]:
			var bb := _sea_bar_row.get_child(idx_b) as Button
			bb.theme_type_variation = &"SeaCmdButtonMob" if _bl_mobile_mode else &"SeaCmdButton"
			bb.custom_minimum_size = Vector2(b_min_w, b_min_h)
			bb.disabled = _input_locked
			bb.mouse_default_cursor_shape = Control.CURSOR_ARROW if _input_locked else Control.CURSOR_POINTING_HAND
		var neg_badge := str(near_cnt) if near_cnt > 0 else ""
		_set_sea_cmd_badge(_sea_bar_row.get_child(4) as Button, neg_badge)
		var bat_badge := str(near_cnt) if near_cnt > 0 else ("夜" if is_night else "")
		_set_sea_cmd_badge(_sea_bar_row.get_child(5) as Button, bat_badge)

	var h_deg_c := rad_to_deg(sea_scene.hero_heading_rad()) if hd < 8 else float(sea_scene.needle) * 45.0
	var bl_key := "S|%d" % int(roundf(h_deg_c))
	if bl_key != _last_bl_key:
		_last_bl_key = bl_key
		_compass_icon.angle_deg = h_deg_c
		_compass_icon.queue_redraw()
	var can_map := Uw2StoryBusiness.get_explore_total(game_state) > 0
	_map_btn.disabled = _input_locked or not can_map
	_map_btn.modulate.a = 0.45 if (_input_locked or not can_map) else 1.0
	_map_btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if _input_locked else (Control.CURSOR_POINTING_HAND if can_map else Control.CURSOR_FORBIDDEN)
	_survey_btn.disabled = _input_locked
	_survey_btn.modulate.a = 0.45 if _input_locked else 1.0
	_survey_btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if _input_locked else Control.CURSOR_POINTING_HAND

func sync_sea_heading() -> void:
	if sea_scene == null or game_state == null or game_state.get_global("port", null) != null:
		return
	var fl := sea_scene.hero_fl()
	var hd := int(fl.get("dir", 8))
	if hd >= 8:
		return
	var h_deg := rad_to_deg(sea_scene.hero_heading_rad())
	var bl_key := "S|%d" % int(roundf(h_deg))
	if bl_key != _last_bl_key:
		_last_bl_key = bl_key
		_compass_icon.angle_deg = h_deg
		_compass_icon.queue_redraw()
		_sea_head_icon.kind = "dial_arrow"
		_sea_head_icon.icon_color = Uw2Theme.DANGER_RED
		_sea_head_icon.angle_deg = h_deg
		_sea_head_icon.queue_redraw()
		var spd := (sea_scene.speed + 1) >> 1
		var days := int(game_state.get_global("daysAtSea", 0))
		_tr_sea_head_lbl.text = "%d节  %d天" % [spd, days]

func _make_sea_cmd_btn(txt: String, act: String, primary: bool, badge: String = "", is_ctx: bool = false) -> Button:
	var btn := Button.new()
	btn.focus_mode = Control.FOCUS_NONE
	btn.text = txt
	var min_w := (68 if is_ctx else 48) if _bl_mobile_mode else (88 if is_ctx else 68)
	var min_h := 28 if _bl_mobile_mode else 32
	btn.custom_minimum_size = Vector2(min_w, min_h)
	btn.disabled = _input_locked
	btn.mouse_default_cursor_shape = Control.CURSOR_ARROW if _input_locked else Control.CURSOR_POINTING_HAND
	if is_ctx:
		btn.theme_type_variation = &"SeaCtxButtonMob" if _bl_mobile_mode else &"SeaCtxButton"
	elif _bl_mobile_mode:
		btn.theme_type_variation = &"SeaCmdButtonPrimaryMob" if primary else &"SeaCmdButtonMob"
	else:
		btn.theme_type_variation = &"SeaCmdButtonPrimary" if primary else &"SeaCmdButton"
	btn.pressed.connect(func():
		if not _input_locked:
			action_requested.emit(act)
	)
	if not badge.is_empty():
		_set_sea_cmd_badge(btn, badge)
	return btn

func _set_sea_cmd_badge(btn: Button, badge: String) -> void:
	var bp: PanelContainer = btn.get_node_or_null("Uw2Badge") as PanelContainer
	if badge.is_empty():
		if bp != null:
			bp.visible = false
		return
	if bp == null:
		bp = PanelContainer.new()
		bp.name = "Uw2Badge"
		bp.mouse_filter = Control.MOUSE_FILTER_IGNORE
		bp.custom_minimum_size = Vector2(17, 16)
		bp.set_anchors_and_offsets_preset(Control.PRESET_TOP_RIGHT)
		bp.offset_left = -13; bp.offset_right = 4; bp.offset_top = -6; bp.offset_bottom = 10
		var bl := Label.new()
		bl.name = "Lbl"
		bl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		bl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		bl.add_theme_font_override("font", Uw2Theme.build_font(true))
		bl.add_theme_font_size_override("font_size", 10); bl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
		bp.add_child(bl)
		btn.add_child(bp)
	bp.visible = true
	bp.theme_type_variation = &"SeaBadgeNight" if badge == "夜" else &"SeaBadgeOk"
	(bp.get_node("Lbl") as Label).text = badge

func _set_stat_pair(grid: GridContainer, idx: int, label_txt: String, val_txt: String, val_col: Color) -> void:
	if idx < 0 or idx >= grid.get_child_count():
		return
	var hb := grid.get_child(idx) as HBoxContainer
	if hb == null:
		return
	var v_lbl: Label = hb.get_meta("v_lbl", null) as Label
	if v_lbl == null:
		return
	if hb.has_meta("k_lbl"):
		var k_lbl: Label = hb.get_meta("k_lbl") as Label
		if k_lbl != null and k_lbl.text != label_txt:
			k_lbl.text = label_txt
	if v_lbl.text != val_txt:
		v_lbl.text = val_txt
	v_lbl.add_theme_color_override("font_color", val_col)

func _add_stat_pair(grid: GridContainer, label_txt: String, val_txt: String, val_col: Color, ico_key: String = "") -> void:
	var hb := HBoxContainer.new()
	hb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hb.add_theme_constant_override("separation", 4 if _bl_mobile_mode else 6)
	hb.tooltip_text = label_txt
	var stat_fs := (11 if _bl_narrow_mode else 12) if _bl_mobile_mode else 15
	var stat_ico := (14 if _bl_narrow_mode else 16) if _bl_mobile_mode else 20
	var has_ico := false
	if not ico_key.is_empty():
		var tex := Uw2UiIcons.res_icon(ico_key)
		if tex != null:
			var ic := Uw2UiIcons.make_icon(tex, stat_ico)
			ic.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			hb.add_child(ic)
			hb.set_meta("ico", ic)
			has_ico = true
	if not has_ico:
		var k_lbl := Label.new()
		k_lbl.text = label_txt
		k_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
		k_lbl.add_theme_font_size_override("font_size", stat_fs)
		k_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		hb.add_child(k_lbl)
		hb.set_meta("k_lbl", k_lbl)
	var v_lbl := Label.new()
	v_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	v_lbl.text = val_txt
	v_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	v_lbl.add_theme_font_size_override("font_size", stat_fs)
	v_lbl.add_theme_color_override("font_color", val_col)
	hb.add_child(v_lbl)
	hb.set_meta("v_lbl", v_lbl)
	grid.add_child(hb)
