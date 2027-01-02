class_name Uw2Theme
extends RefCounted
## Parchment / gold / deep-navy UI theme.

const NAVY_DEEP := Color("#091322")
const NAVY_BAR := Color(0.043, 0.086, 0.149, 0.94)
const NAVY_MID := Color("#102138")
const GOLD_BRIGHT := Color("#e6c67c")
const GOLD_MID := Color("#c8a258")
const GOLD_DIM := Color(0.784, 0.635, 0.345, 0.32)
const PARCHMENT_BG := Color("#f4ead2")
const PARCHMENT_PANEL := Color("#e8dab8")
const INK_DARK := Color("#24190e")
const INK_MUTED := Color("#65523b")
const ROW_TITLE_SELECTED := Color("#211306")
const ROW_META_SELECTED := Color("#4b3112")
const ROW_PILL_SELECTED := Color("#422709")
const ROW_OK_SELECTED := Color("#14542d")
const ROW_UP_SELECTED := Color("#961c1c")
const PILL_INK := Color("#4f3108")
const PILL_ERROR := Color("#a82a2a")
const WOOD := Color("#3d2817")
const DANGER := Color("#a9382b")
const NOTICE_INFO_TITLE := Color("#6f480e")
const NOTICE_INFO_BADGE := Color("#5b3b09")
const NOTICE_DANGER_TITLE := Color("#9e2626")
const NOTICE_DANGER_BADGE := Color("#8f2222")
const PANEL_EDGE := Color("#9f7934")
const PANEL_BORDER := 1
const SEGMENT_EDGE := Color(0.541, 0.400, 0.165, 0.22)
const DIVIDER := Color(0.24, 0.16, 0.09, 0.12)
const DASHED_DIVIDER := Color(0.604, 0.467, 0.220, 0.16)
const DETAIL_DIVIDER := Color("#9a7738", 0.28)
const SHIP_FRAME_EDGE := Color("#9a7738", 0.45)
const SHOP_ICON_EDGE := Color("#a8823c")
const FLAGSHIP_TEXT := Color("#fff6e0")
const CREW_DISMISS := Color("#a13626")
const PORTRAIT_SHADOW := Color("#0a1220", 0.22)
const STAGE_BACKDROP := Color(0.03, 0.05, 0.10, 0.94)
const CG_SHADOW := Color(0.0, 0.0, 0.0, 0.78)
const SECTION_GOLD := Color("#7c5216")
const DIALOG_SPEAKER := Color("#a66006")
const DIALOG_ARROW := Color("#9e6f1e")
const CG_BORDER_GOLD := Color(212.0 / 255.0, 175.0 / 255.0, 95.0 / 255.0, 0.75)
const CG_BG_DARK := Color(18.0 / 255.0, 12.0 / 255.0, 8.0 / 255.0, 0.92)
const FRAME_BG_DARK := Color("#0c1018")
const SUCCESS_GREEN := Color("#247544")
const SUCCESS_DARK := Color("#1f6439")
const DANGER_RED := Color("#b83d3d")
const RARE_GOLD := Color("#8a5d17")
const INK_WARM := Color("#2b1d0e")
const INK_BROWN := Color("#5b4126")
const INK_SUBTLE := Color("#7c5c32")
const TEXT_GOLD_DARK := Color("#6e4308")
const TEXT_GOLD_DEEP := Color("#5c3603")
const TEXT_WHITE := Color("#ffffff")
const TEXT_CREAM := Color("#fff8e8")
const TEXT_LIGHT := Color("#f9e8bc")
const TEXT_GOLD_SOFT := Color("#f4d68c")
const GOLD_BORDER := Color("#b3873a")
const GOLD_HIGHLIGHT := Color("#ffe082")
const GOLD_BUTTON := Color("#b68432")
const GOLD_BUTTON_HOVER := Color("#c89640")
const SURFACE_IVORY := Color("#fffdf6")
const NAVY_PANEL := Color("#141c2b")
const NAVY_SOFT := Color("#1b2a40")
const NAVY_SLATE := Color("#3a4c66")
const STAGE_BLACK := Color("#07080d")
const DANGER_DARK := Color("#842020")
const DANGER_BRIGHT := Color("#e03131")
const DANGER_LIGHT := Color("#ff4d4d")
const DANGER_SOFT := Color("#ff9c9c")
const DANGER_BG_SOFT := Color("#fce4e0")
const SUCCESS_BRIGHT := Color("#2d8d59")
const SUCCESS_SOFT := Color("#8de8a8")
const INFO_BLUE := Color("#2a6bb8")
const INFO_NAVY := Color("#163b64")
const INFO_SKY := Color("#80d4ff")
const INFO_LIGHT := Color("#e6f2ff")
const WARN_AMBER := Color("#f59e0b")
const GOLD_RIM_HI := Color("#edd493")
const GOLD_RIM_MID := Color("#c49a48")
const GOLD_RIM_INNER := Color("#bd9549")
const GOLD_BTN_BORDER := Color("#593807")
const NAVY_CHANNEL := Color("#0d1d33")
const HUD_HEAD_GOLD := Color("#ebd08c")
const HUD_CREAM_TEXT := Color("#f4e6c2")
const HUD_SUB_TEXT := Color("#dcd0b4")
const HUD_PILL_GOLD_FG := Color("#f0d89c")
const HUD_PILL_ERR_FG := Color("#ffd0d0")
const HUD_PILL_NEU_FG := Color("#d6e2f0")

class _GildedParchmentBg extends Node2D:
	var inset: float = 5.0
	var tex_alpha: float = 0.68
	func _draw() -> void:
		var p := get_parent() as Control
		if p == null:
			return
		var sz := p.size
		if sz.x <= inset * 2.0 or sz.y <= inset * 2.0:
			return
		var tex := Uw2UiIcons.parchment_bg()
		if tex == null:
			return
		var rect := Rect2(Vector2(inset, inset), Vector2(sz.x - inset * 2.0, sz.y - inset * 2.0))
		draw_texture_rect(tex, rect, false, Color(1.0, 1.0, 1.0, tex_alpha))

class _GildedCorners extends Node2D:
	var corner_sz: float = 34.0
	func _draw() -> void:
		var p := get_parent() as Control
		if p == null:
			return
		var sz := p.size
		if sz.x < 16.0 or sz.y < 16.0:
			return
		var cs := minf(corner_sz, minf(sz.x * 0.45, sz.y * 0.45))
		var rects := [
			Rect2(Vector2(0.0, 0.0), Vector2(cs, cs)),
			Rect2(Vector2(sz.x - cs, 0.0), Vector2(cs, cs)),
			Rect2(Vector2(0.0, sz.y - cs), Vector2(cs, cs)),
			Rect2(Vector2(sz.x - cs, sz.y - cs), Vector2(cs, cs)),
		]
		for i in range(4):
			var tex := Uw2UiIcons.corner_tex(i)
			if tex != null:
				draw_texture_rect(tex, rects[i], false)

static func attach_paper_background(panel: PanelContainer) -> void:
	var paper := _GildedParchmentBg.new()
	paper.inset = PANEL_BORDER
	paper.tex_alpha = 0.75
	panel.add_child(paper, false, Node.INTERNAL_MODE_FRONT)
	panel.resized.connect(paper.queue_redraw)

static func attach_gilded_chrome(ctrl: Control, corner_sz: float = 34.0, bg_inset: float = 5.0, with_bg: bool = true) -> void:
	if ctrl == null or ctrl.has_meta("_uw2_gilded_chrome"):
		return
	ctrl.set_meta("_uw2_gilded_chrome", true)
	var bg_node: _GildedParchmentBg = null
	if with_bg:
		bg_node = _GildedParchmentBg.new()
		bg_node.inset = bg_inset
		bg_node.z_index = 0
		ctrl.add_child(bg_node)
		ctrl.move_child(bg_node, 0)
		ctrl.set_meta("_uw2_gilded_bg", bg_node)
	var corners := _GildedCorners.new()
	corners.corner_sz = corner_sz
	corners.z_index = 0
	ctrl.add_child(corners)
	ctrl.set_meta("_uw2_gilded_corners", corners)
	var sync_cb := func() -> void:
		if bg_node != null and is_instance_valid(bg_node):
			if bg_node.get_index() != 0:
				ctrl.move_child(bg_node, 0)
			bg_node.queue_redraw()
		if is_instance_valid(corners):
			var last_idx := ctrl.get_child_count() - 1
			if corners.get_index() != last_idx:
				ctrl.move_child(corners, last_idx)
			corners.queue_redraw()
	ctrl.resized.connect(sync_cb)
	ctrl.child_entered_tree.connect(func(_n: Node) -> void: sync_cb.call_deferred())
	if ctrl.is_inside_tree():
		sync_cb.call()
	else:
		ctrl.ready.connect(sync_cb, CONNECT_ONE_SHOT)

static func set_gilded_chrome_visible(ctrl: Control, vis: bool) -> void:
	if ctrl == null:
		return
	if ctrl.has_meta("_uw2_gilded_bg"):
		var bg_n: Variant = ctrl.get_meta("_uw2_gilded_bg")
		if bg_n is CanvasItem and is_instance_valid(bg_n):
			(bg_n as CanvasItem).visible = vis
	if ctrl.has_meta("_uw2_gilded_corners"):
		var cr_n: Variant = ctrl.get_meta("_uw2_gilded_corners")
		if cr_n is CanvasItem and is_instance_valid(cr_n):
			(cr_n as CanvasItem).visible = vis

static func draw_pane_box_bg(ctrl: Control) -> void:
	if ctrl == null or not is_instance_valid(ctrl):
		return
	var sz := ctrl.size
	if sz.x < 2.0 or sz.y < 2.0:
		return
	var r := Rect2(Vector2.ZERO, sz)
	ctrl.draw_rect(r, Color(0.984, 0.957, 0.886, 0.92), true)
	var ptex := Uw2UiIcons.parchment_bg()
	if ptex != null:
		ctrl.draw_texture_rect(ptex, r, false, Color(1.0, 1.0, 1.0, 0.22))
	ctrl.draw_rect(Rect2(Vector2(0.5, 0.5), sz - Vector2(1.0, 1.0)), PANEL_EDGE, false, PANEL_BORDER)

# A fixed-size marker is drawn independently of the stretchable row background.
static func draw_row_selection(btn: Button) -> void:
	if not btn.get_meta("uw2_selected", false) or btn.has_meta("uw2_shop_tile"):
		return
	var y := floorf(btn.size.y / 2.0)
	var tri := PackedVector2Array([Vector2(5, y - 5), Vector2(11, y), Vector2(5, y + 5)])
	btn.draw_colored_polygon(PackedVector2Array([tri[0] + Vector2.DOWN, tri[1] + Vector2.DOWN, tri[2] + Vector2.DOWN]), Color("#382006", 0.55))
	btn.draw_polygon(tri, PackedColorArray([Color("#fff2be"), Color("#d9b56b"), Color("#b37818")]))

# Draw dashes at the actual panel size, so corners never cut through a tile.
static func draw_empty_frame(panel: PanelContainer) -> void:
	var rect := Rect2(Vector2.ZERO, panel.size).grow(-5)
	if rect.size.x < 20 or rect.size.y < 20:
		return
	var corners := [rect.position, Vector2(rect.end.x, rect.position.y), rect.end, Vector2(rect.position.x, rect.end.y)]
	for i in 4:
		var p: Vector2 = corners[i]
		var q: Vector2 = corners[(i + 1) % 4]
		var along := p.direction_to(q)
		panel.draw_line(p, p + along * 7, Color(PANEL_EDGE, 0.78), 1)
		panel.draw_line(q, q - along * 7, Color(PANEL_EDGE, 0.78), 1)
		panel.draw_dashed_line(p + along * 10, q - along * 10, Color(PANEL_EDGE, 0.36), 1, 3, true)

static func attach_panel_head_watermark(head: Control) -> void:
	if head == null or head.has_meta("_uw2_head_wm"):
		return
	head.set_meta("_uw2_head_wm", true)
	head.clip_contents = true
	var wm_tex := Uw2UiIcons.compass_rose()
	if wm_tex == null:
		return
	head.draw.connect(func() -> void:
		var sz := head.size
		if sz.x < 40.0 or sz.y < 14.0:
			return
		var icon_sz := 44.0
		var dst := Rect2(sz.x - icon_sz - 8.0, (sz.y - icon_sz) * 0.5, icon_sz, icon_sz)
		head.draw_texture_rect(wm_tex, dst, false, Color(1.0, 1.0, 1.0, 0.14))
	)

static func make_label(txt: String, sz: int = 13, bold: bool = false, col: Color = INK_DARK, display := false) -> Label:
	var l := Label.new()
	l.text = txt
	l.add_theme_font_override("font", build_display_font(bold) if display else build_font(bold))
	l.add_theme_font_size_override("font_size", sz)
	l.add_theme_color_override("font_color", col)
	return l

static func style_chip(btn: Button, selected: bool, min_h: int = 0) -> void:
	btn.focus_mode = Control.FOCUS_NONE
	if min_h > 0:
		btn.custom_minimum_size = Vector2(btn.custom_minimum_size.x, min_h)
	btn.theme_type_variation = &"NavyChipButtonActive" if selected else &"ChipButton"
	set_interactive_cursor(btn, not btn.disabled)

static func make_badge_style(fill_col: Color, bd_col: Color, border_w: int = 1, radius: int = 4, with_shadow: bool = false) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = fill_col
	sb.border_color = bd_col
	sb.set_border_width_all(border_w)
	sb.set_corner_radius_all(radius)
	if with_shadow:
		sb.shadow_color = Color(0.0, 0.0, 0.0, 0.36)
		sb.shadow_size = 3
		sb.shadow_offset = Vector2(0.0, 1.0)
	return sb

# A selected row can be reused while moving through orders or the person picker.
static func style_row_pill(pill: PanelContainer, selected: bool) -> void:
	var label := pill.get_child(0) as Label
	if selected and not pill.has_meta("row_pill_style"):
		pill.set_meta("row_pill_style", [pill.theme_type_variation, label.get_theme_color("font_color")])
		pill.theme_type_variation = &"ShopSelectedRowPill" if str(pill.theme_type_variation).begins_with("Shop") else &"SelectedRowPill"
		label.add_theme_color_override("font_color", ROW_PILL_SELECTED)
	elif not selected and pill.has_meta("row_pill_style"):
		var saved: Array = pill.get_meta("row_pill_style")
		pill.theme_type_variation = saved[0]
		label.add_theme_color_override("font_color", saved[1])
		pill.remove_meta("row_pill_style")

static func style_stepper_btn(b: Button, is_act: bool) -> void:
	b.theme_type_variation = &"AmountStepActive" if is_act else &"AmountStep"
	set_interactive_cursor(b, not b.disabled)

static func style_seg_btn(b: Button, is_act: bool, rl: int, rr: int) -> void:
	var gkey := "%d_%d_%d" % [1 if is_act else 0, rl, rr]
	var cached: Array = _seg_btn_styles.get(gkey, [])
	if cached.is_empty():
		var bn := StyleBoxFlat.new()
		bn.bg_color = Color("#a67324") if is_act else Color(0, 0, 0, 0)
		bn.corner_radius_top_left = rl; bn.corner_radius_bottom_left = rl
		bn.corner_radius_top_right = rr; bn.corner_radius_bottom_right = rr
		bn.content_margin_left = 14; bn.content_margin_right = 14; bn.content_margin_top = 5; bn.content_margin_bottom = 5
		var bh := bn.duplicate() as StyleBoxFlat
		bh.bg_color = Color("#b9852e") if is_act else Color(0.784, 0.635, 0.345, 0.22)
		var bd := bn.duplicate() as StyleBoxFlat
		bd.bg_color = Color(bn.bg_color.r, bn.bg_color.g, bn.bg_color.b, bn.bg_color.a * 0.45)
		cached = [bn, bh, bh, bd]
		_seg_btn_styles[gkey] = cached
	b.set_meta("uw2_no_hover_fx", true)
	b.add_theme_stylebox_override("normal", cached[0])
	b.add_theme_stylebox_override("hover", cached[1])
	b.add_theme_stylebox_override("pressed", cached[2])
	b.add_theme_stylebox_override("hover_pressed", cached[2])
	b.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	b.add_theme_stylebox_override("disabled", cached[3])
	b.add_theme_font_override("font", build_font(true))
	b.add_theme_font_size_override("font_size", 12)
	var fg := TEXT_CREAM if is_act else INK_MUTED
	b.add_theme_color_override("font_color", fg)
	b.add_theme_color_override("font_hover_color", fg if is_act else INK_DARK)
	b.add_theme_color_override("font_pressed_color", fg if is_act else INK_DARK)
	b.add_theme_color_override("font_hover_pressed_color", fg if is_act else INK_DARK)
	b.add_theme_color_override("font_focus_color", fg)
	b.add_theme_color_override("font_disabled_color", Color(fg.r, fg.g, fg.b, 0.45))
	set_interactive_cursor(b, not b.disabled)

static var _font_family: String = "serif"
static var _serif_font_reg: FontFile = null
static var _serif_font_bold: FontFile = null
static var _sans_font_reg: FontFile = null
static var _sans_font_bold: FontFile = null
static var _font_meta: Dictionary = {}
static var _display_font_reg: Font
static var _display_font_bold: Font
static var _spaced_font_cache: Dictionary = {}
static var _slider_knob_cache: Dictionary = {}
static var _helm_knob_cache: Dictionary = {}
static var _framed_img_sb_cache: Dictionary = {}
static var _grad_sb_cache: Dictionary = {}
static var _seg_btn_styles: Dictionary = {}
static var _backdrop_tex: GradientTexture2D = null
static var _shared_theme: Theme = null
static var _active_transition_btns: Array[Button] = []

static func is_headless() -> bool:
	return DisplayServer.get_name() == "headless"

static func is_mobile_os() -> bool:
	return OS.has_feature("android") or OS.has_feature("ios")

static func get_safe_area_insets(vp: Viewport) -> Dictionary:
	var zero := {"left": 0.0, "top": 0.0, "right": 0.0, "bottom": 0.0}
	if is_headless() or not is_mobile_os() or vp == null:
		return zero
	var win_sz := DisplayServer.window_get_size()
	if win_sz.x <= 0 or win_sz.y <= 0:
		return zero
	var safe := DisplayServer.get_display_safe_area()
	if safe.size.x <= 0 or safe.size.y <= 0:
		return zero
	var vp_sz := vp.get_visible_rect().size
	if vp_sz.x <= 0.0 or vp_sz.y <= 0.0:
		return zero
	var sx := vp_sz.x / float(win_sz.x)
	var sy := vp_sz.y / float(win_sz.y)
	return {
		"left": maxf(0.0, float(safe.position.x) * sx),
		"top": maxf(0.0, float(safe.position.y) * sy),
		"right": maxf(0.0, float(win_sz.x - (safe.position.x + safe.size.x)) * sx),
		"bottom": maxf(0.0, float(win_sz.y - (safe.position.y + safe.size.y)) * sy),
	}

static func clear_static_caches() -> void:
	_serif_font_reg = null
	_serif_font_bold = null
	_sans_font_reg = null
	_sans_font_bold = null
	_font_meta.clear()
	_display_font_reg = null
	_display_font_bold = null
	_spaced_font_cache.clear()
	_slider_knob_cache.clear()
	_helm_knob_cache.clear()
	_framed_img_sb_cache.clear()
	_grad_sb_cache.clear()
	_seg_btn_styles.clear()
	_backdrop_tex = null
	_shared_theme = null
	_active_transition_btns.clear()
	Uw2UiIcons.clear_static_caches()

static func configure_main_window(win: Window, tree: SceneTree, prefs: Uw2Prefs) -> void:
	if not is_headless() and win != null:
		if is_mobile_os():
			DisplayServer.screen_set_orientation(DisplayServer.SCREEN_SENSOR_LANDSCAPE)
		else:
			var usable := DisplayServer.screen_get_usable_rect(win.current_screen)
			if usable.size.x > 0 and usable.size.y > 0:
				var min_w := mini(960, maxi(320, usable.size.x))
				var min_h := mini(540, maxi(240, usable.size.y))
				win.min_size = Vector2i(min_w, min_h)
				if win.mode == Window.MODE_WINDOWED and not win.has_meta("_uw2_sized_once"):
					win.set_meta("_uw2_sized_once", true)
					if win.size.x > usable.size.x or win.size.y > usable.size.y:
						var s := minf(float(usable.size.x) * 0.9 / float(win.size.x), float(usable.size.y) * 0.9 / float(win.size.y))
						var tw := maxi(min_w, int(floorf(float(win.size.x) * s)))
						var th := maxi(min_h, int(floorf(float(win.size.y) * s)))
						win.size = Vector2i(tw, th)
						win.position = usable.position + (usable.size - win.size) / 2
					else:
						var dpi_s := clampf(float(DisplayServer.screen_get_dpi(win.current_screen)) / 96.0, 1.0, 2.0)
						if dpi_s > 1.01 and win.size == Vector2i(1280, 720):
							var max_s := minf(float(usable.size.x) * 0.90 / 1280.0, float(usable.size.y) * 0.90 / 720.0)
							var eff_s := minf(dpi_s, max_s)
							if eff_s > 1.05:
								win.size = Vector2i(maxi(min_w, int(roundf(1280.0 * eff_s))), maxi(min_h, int(roundf(720.0 * eff_s))))
								win.position = usable.position + (usable.size - win.size) / 2
			else:
				win.min_size = Vector2i(960, 540)
	if tree != null:
		install_cursor_hook(tree)
	if prefs != null and prefs.font_family != _font_family:
		set_font_family(prefs.font_family, tree)
	if win != null and prefs != null:
		win.content_scale_factor = resolve_ui_scale_factor(prefs.ui_scale, win.size)
		if is_mobile_os() and not win.has_meta("_uw2_scale_hook"):
			win.set_meta("_uw2_scale_hook", true)
			win.size_changed.connect(func() -> void:
				if prefs.ui_scale == "auto" or prefs.ui_scale.is_empty():
					var next_s := resolve_ui_scale_factor(prefs.ui_scale, win.size)
					if not is_equal_approx(win.content_scale_factor, next_s):
						win.content_scale_factor = next_s
			)

static func cleanup_runtime_resources(audio: Uw2AudioManager, art: Uw2ArtRegistry) -> void:
	if audio != null:
		audio.stop_bgm()
		if audio._bgm_player != null:
			audio._bgm_player.stream = null
	if art != null:
		art._tex_cache.clear()
	clear_static_caches()

static func get_shared_theme() -> Theme:
	if _shared_theme == null:
		_shared_theme = build_theme()
	return _shared_theme

static func build_spaced_font(bold: bool = false, display: bool = false, glyph_spacing: int = 0) -> Font:
	var base := build_display_font(bold) if display else build_font(bold)
	if glyph_spacing == 0:
		return base
	var key := "%d_%d_%d" % [1 if bold else 0, 1 if display else 0, glyph_spacing]
	if _spaced_font_cache.has(key):
		return _spaced_font_cache[key]
	var fv := FontVariation.new()
	fv.base_font = base
	fv.spacing_glyph = glyph_spacing
	_font_meta[fv.get_instance_id()] = [bold, display, glyph_spacing]
	_spaced_font_cache[key] = fv
	return fv

static func compute_auto_ui_scale(_raw_w: int, _raw_h: int) -> float:
	# Unified desktop & tablet baseline: stretch/mode="canvas_items" on a 1280x720 viewport.
	# Users can still override ui_scale manually in Settings.
	return 1.0

static func set_window_fullscreen(win: Window, fullscreen: bool) -> void:
	if win == null:
		return
	var is_fs_now := win.mode == Window.MODE_FULLSCREEN or win.mode == Window.MODE_EXCLUSIVE_FULLSCREEN
	if fullscreen:
		if not is_fs_now:
			win.set_meta("_uw2_prev_mode", int(win.mode))
			win.set_meta("_uw2_prev_size", win.size)
			win.set_meta("_uw2_prev_pos", win.position)
		win.mode = Window.MODE_FULLSCREEN
	else:
		var prev_mode := int(win.get_meta("_uw2_prev_mode", Window.MODE_WINDOWED))
		if prev_mode == Window.MODE_MAXIMIZED:
			win.mode = Window.MODE_MAXIMIZED
		else:
			win.mode = Window.MODE_WINDOWED
			if win.has_meta("_uw2_prev_size"):
				var ps: Vector2i = win.get_meta("_uw2_prev_size")
				if ps.x > 0 and ps.y > 0:
					win.size = ps
			if win.has_meta("_uw2_prev_pos"):
				win.position = win.get_meta("_uw2_prev_pos")

static func resolve_ui_scale_factor(pref: String, win_size: Vector2i) -> float:
	if pref != "auto" and not pref.is_empty():
		var f := float(pref)
		if f >= 0.75 and f <= 2.2:
			return f
	return compute_auto_ui_scale(win_size.x, win_size.y)

static func get_font_family() -> String:
	return _font_family

static func set_font_family(family: String, tree: SceneTree = null) -> void:
	var norm := "sans" if family == "sans" else "serif"
	if norm == _font_family and _shared_theme != null and tree == null:
		return
	_font_family = norm
	_display_font_reg = null
	_display_font_bold = null
	_spaced_font_cache.clear()
	_shared_theme = null
	if tree != null and tree.root != null:
		_refresh_node_fonts(tree.root, get_shared_theme())

static func _refresh_node_fonts(node: Node, new_theme: Theme) -> void:
	if node is Window and (node as Window).theme != null:
		(node as Window).theme = new_theme
	if node is Control:
		var ctrl := node as Control
		if ctrl.theme != null:
			ctrl.theme = new_theme
		for fkey in ["font", "normal_font", "bold_font"]:
			if ctrl.has_theme_font_override(fkey):
				var cur_f := ctrl.get_theme_font(fkey)
				if cur_f != null and _font_meta.has(cur_f.get_instance_id()):
					var spec: Array = _font_meta[cur_f.get_instance_id()]
					ctrl.add_theme_font_override(fkey, build_spaced_font(bool(spec[0]), bool(spec[1]), int(spec[2])))
	if node.has_method("_refresh_fonts"):
		node.call("_refresh_fonts")
	for ch in node.get_children():
		_refresh_node_fonts(ch, new_theme)

static func _load_bundled_font(path: String) -> FontFile:
	if ResourceLoader.exists(path):
		var loaded: Resource = ResourceLoader.load(path)
		if loaded is FontFile:
			var ff := loaded as FontFile
			ff.hinting = TextServer.HINTING_LIGHT
			ff.subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_AUTO
			ff.allow_system_fallback = false
			return ff
	push_error("Bundled font missing or invalid: " + path)
	return null

static func _get_raw_family_font(family: String, bold: bool) -> FontFile:
	if family == "sans":
		if bold:
			if _sans_font_bold == null:
				_sans_font_bold = _load_bundled_font("res://assets/fonts/FZLTHProGlobal-Demibold.ttf")
			return _sans_font_bold
		if _sans_font_reg == null:
			_sans_font_reg = _load_bundled_font("res://assets/fonts/FZLTHProGlobal-Regular.ttf")
		return _sans_font_reg
	if bold:
		if _serif_font_bold == null:
			_serif_font_bold = _load_bundled_font("res://assets/fonts/NotoSerifSC-Bold.woff2")
		return _serif_font_bold
	if _serif_font_reg == null:
		_serif_font_reg = _load_bundled_font("res://assets/fonts/NotoSerifSC-Regular.woff2")
	return _serif_font_reg

static func build_symbol_font(bold: bool = true) -> Font:
	return build_display_font(bold)

static func build_font(bold: bool = false) -> Font:
	return build_display_font(bold)

static func apply_shadow(sb: StyleBoxFlat, blur_px: float, offset_y: float = 0.0, col: Color = Color(0, 0, 0, 0.35), offset_x: float = 0.0) -> void:
	# Godot StyleBoxFlat uses a linear ramp starting at full alpha at the edge,
	# whereas CSS Gaussian box-shadow starts around ~0.5x alpha and decays exponentially.
	if blur_px <= 0.0 or col.a <= 0.001:
		sb.shadow_size = 0
		sb.shadow_color = Color(0, 0, 0, 0)
		sb.shadow_offset = Vector2.ZERO
		return
	sb.shadow_size = maxi(1, int(roundf(blur_px * 0.45)))
	sb.shadow_offset = Vector2(roundf(offset_x * 0.55), roundf(offset_y * 0.55))
	sb.shadow_color = Color(col.r, col.g, col.b, clampf(col.a * 0.55, 0.0, 0.50))

static func set_interactive_cursor(ctrl: Control, enabled: bool = true) -> void:
	ctrl.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if enabled else Control.CURSOR_FORBIDDEN

static func animate_hover_lift(ctrl: Control, target_y: float, dur: float = 0.12) -> void:
	if not is_instance_valid(ctrl) or not ctrl.is_inside_tree() or is_headless():
		if is_instance_valid(ctrl):
			ctrl.position.y = target_y
		return
	if ctrl.has_meta("_y_tw"):
		var old_tw: Tween = ctrl.get_meta("_y_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
	var tw := ctrl.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(ctrl, "position:y", target_y, dur)
	ctrl.set_meta("_y_tw", tw)

static func make_modal_backdrop_texture() -> GradientTexture2D:
	if _backdrop_tex != null:
		return _backdrop_tex
	var g := Gradient.new()
	g.offsets = PackedFloat32Array([0.0, 1.0])
	g.colors = PackedColorArray([Color(0.024, 0.055, 0.110, 0.52), Color(0.012, 0.031, 0.063, 0.74)])
	var gt := GradientTexture2D.new()
	gt.gradient = g
	gt.width = 128
	gt.height = 128
	gt.fill = GradientTexture2D.FILL_RADIAL
	gt.fill_from = Vector2(0.5, 0.45)
	gt.fill_to = Vector2(1.0, 0.95)
	_backdrop_tex = gt
	return gt

static func make_gradient_stylebox(
	top_col: Color,
	bot_col: Color,
	border_col: Color,
	radius: int = 7,
	border_w: float = 1.0,
	mx: int = 12,
	my: int = 4,
	horizontal: bool = false,
	sheen: bool = false,
	shadow_blur: float = 0.0,
	shadow_y: float = 0.0,
	shadow_col: Color = Color(0, 0, 0, 0),
	accent_left_w: int = 0
) -> StyleBoxTexture:
	var key := "%s|%s|%s|%d|%.2f|%d|%d|%d|%d|%.1f|%.1f|%s|%d" % [
		top_col.to_html(), bot_col.to_html(), border_col.to_html(),
		radius, border_w, mx, my, 1 if horizontal else 0, 1 if sheen else 0,
		shadow_blur, shadow_y, shadow_col.to_html(), accent_left_w
	]
	if _grad_sb_cache.has(key):
		return _grad_sb_cache[key]
	var inner := 64
	var eff_r := mini(radius, 18)
	var pad := clampi(int(ceilf(shadow_blur * 0.42)), 4, 14) if (shadow_blur > 0.0 and shadow_col.a > 0.01) else 0
	var sy_px := clampi(int(roundf(shadow_y * 0.45)), 0, 10) if pad > 0 else 0
	var pad_b := pad + sy_px
	var svg_w := inner + pad * 2
	var svg_h := inner + pad + pad_b
	var sh_svg := ""
	if pad > 0:
		var sh_hex := "#" + shadow_col.to_html(false)
		var steps := 8
		for st_i in range(steps):
			var frac := float(steps - st_i) / float(steps)
			var spread := float(pad) * frac * 0.90
			var dy := float(sy_px) * (0.25 + 0.75 * frac)
			var weight := pow(1.0 - frac + 0.12, 1.65)
			var a := shadow_col.a * (0.045 + 0.085 * weight)
			sh_svg += '<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" rx="%.1f" fill="%s" fill-opacity="%.3f"/>' % [
				float(pad) - spread * 0.65, float(pad) + dy - spread * 0.28,
				float(inner) + spread * 1.30, float(inner) + spread * 0.85,
				float(eff_r) + spread * 0.45, sh_hex, a
			]
	var x1 := "0"
	var y1 := "0"
	var x2 := "1" if horizontal else "0"
	var y2 := "0" if horizontal else "1"
	var bw_f := float(border_w)
	var half_b := bw_f * 0.5
	var stroke_attr := 'stroke="#%s" stroke-opacity="%.3f" stroke-width="%.2f"' % [border_col.to_html(false), border_col.a, bw_f] if (bw_f > 0.0 and border_col.a > 0.005) else 'stroke="none"'
	var sheen_svg := ""
	if sheen:
		var sx0 := float(pad) + maxf(float(eff_r), bw_f + 2.0)
		var sx1 := float(pad + inner) - maxf(float(eff_r), bw_f + 2.0)
		var sy0 := float(pad) + bw_f + 0.9
		if sx1 > sx0:
			sheen_svg = '<line x1="%.2f" y1="%.2f" x2="%.2f" y2="%.2f" stroke="#ffffff" stroke-opacity="0.34" stroke-width="0.8"/>' % [sx0, sy0, sx1, sy0]
	var left_svg := ""
	if accent_left_w > 0 and border_col.a > 0.01:
		left_svg = '<rect x="%.2f" y="%.2f" width="%d" height="%.2f" rx="2" fill="#%s" fill-opacity="%.3f"/>' % [
			float(pad), float(pad) + 1.0, accent_left_w, float(inner) - 2.0, border_col.to_html(false), border_col.a
		]
	var svg := '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d"><defs><linearGradient id="g" x1="%s" y1="%s" x2="%s" y2="%s"><stop offset="0%%" stop-color="#%s" stop-opacity="%.3f"/><stop offset="100%%" stop-color="#%s" stop-opacity="%.3f"/></linearGradient></defs>%s<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" rx="%d" fill="url(#g)" %s/>%s%s</svg>' % [
		svg_w, svg_h, svg_w, svg_h, x1, y1, x2, y2,
		top_col.to_html(false), top_col.a, bot_col.to_html(false), bot_col.a,
		sh_svg,
		float(pad) + half_b, float(pad) + half_b, float(inner) - bw_f, float(inner) - bw_f,
		eff_r, stroke_attr, sheen_svg, left_svg
	]
	var tex: Texture2D = DPITexture.create_from_string(svg, 1.0)
	var sb := StyleBoxTexture.new()
	sb.texture = tex
	var edge := mini(22, maxi(eff_r + border_w + 1, accent_left_w + 2))
	sb.texture_margin_left = float(pad + edge)
	sb.texture_margin_right = float(pad + edge)
	sb.texture_margin_top = float(pad + edge)
	sb.texture_margin_bottom = float(pad_b + edge)
	if pad > 0:
		sb.expand_margin_left = float(pad)
		sb.expand_margin_right = float(pad)
		sb.expand_margin_top = float(pad)
		sb.expand_margin_bottom = float(pad_b)
	sb.content_margin_left = float(mx)
	sb.content_margin_right = float(mx)
	sb.content_margin_top = float(my)
	sb.content_margin_bottom = float(my)
	sb.axis_stretch_horizontal = StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH
	sb.axis_stretch_vertical = StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH
	_grad_sb_cache[key] = sb
	return sb

static func animate_story_card_in(ctrl: Control, dur: float = 0.20) -> void:
	if not is_instance_valid(ctrl) or not ctrl.is_inside_tree() or is_headless():
		if is_instance_valid(ctrl):
			ctrl.modulate.a = 1.0
		return
	ctrl.modulate.a = 0.0
	var tw := ctrl.create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(ctrl, "modulate:a", 1.0, dur)
	if not (ctrl.get_parent() is Container):
		var base_y := ctrl.position.y
		ctrl.position.y = base_y + 10.0
		tw.tween_property(ctrl, "position:y", base_y, dur)

static func animate_modal_open(dim: Control, panel: Control, holder: Control = null) -> Tween:
	if not is_instance_valid(panel) or not panel.is_inside_tree() or is_headless():
		if is_instance_valid(dim):
			dim.modulate.a = 1.0
		if is_instance_valid(panel):
			panel.modulate.a = 1.0
			panel.scale = Vector2.ONE
		return null
	panel.pivot_offset = panel.size * 0.5
	panel.scale = Vector2(0.982, 0.982)
	panel.modulate.a = 0.0
	if is_instance_valid(dim):
		dim.modulate.a = 0.0
	var tw := panel.create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(panel, "modulate:a", 1.0, 0.22)
	tw.tween_property(panel, "scale", Vector2.ONE, 0.22)
	var move_holder: Control = holder
	if move_holder == null and panel.get_parent() is CenterContainer:
		move_holder = panel.get_parent() as Control
	if is_instance_valid(move_holder) and not (move_holder.get_parent() is Container):
		var base_top := move_holder.offset_top
		var base_bot := move_holder.offset_bottom
		move_holder.offset_top = base_top + 10.0
		move_holder.offset_bottom = base_bot + 10.0
		tw.tween_property(move_holder, "offset_top", base_top, 0.22)
		tw.tween_property(move_holder, "offset_bottom", base_bot, 0.22)
	elif not (panel.get_parent() is Container):
		var base_y := panel.position.y
		panel.position.y = base_y + 10.0
		tw.tween_property(panel, "position:y", base_y, 0.22)
	if is_instance_valid(dim):
		tw.tween_property(dim, "modulate:a", 1.0, 0.18)
	return tw

static func animate_modal_close(root: Control, dim: Control, panel: Control) -> Tween:
	if not is_instance_valid(root):
		return null
	if not root.is_inside_tree() or is_headless():
		if root.get_parent() != null:
			root.get_parent().remove_child(root)
		root.queue_free()
		return null
	if is_instance_valid(dim):
		dim.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if is_instance_valid(panel):
		panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
		panel.pivot_offset = panel.size * 0.5
	var tw := root.create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	if is_instance_valid(panel):
		tw.tween_property(panel, "modulate:a", 0.0, 0.13)
		tw.tween_property(panel, "scale", Vector2(0.985, 0.985), 0.13)
	if is_instance_valid(dim):
		tw.tween_property(dim, "modulate:a", 0.0, 0.13)
	tw.finished.connect(func() -> void:
		if is_instance_valid(root):
			if root.get_parent() != null:
				root.get_parent().remove_child(root)
			root.queue_free()
	)
	return tw

static func animate_bar_value(pb: ProgressBar, target: float, dur: float = 0.34) -> void:
	if not is_instance_valid(pb):
		return
	if not pb.is_inside_tree() or is_headless():
		pb.value = target
		return
	if pb.has_meta("_bar_tw"):
		var old_tw: Tween = pb.get_meta("_bar_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
	var tw := pb.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(pb, "value", target, dur)
	pb.set_meta("_bar_tw", tw)

const _EDIT_MENU_LABELS := {
	LineEdit.MENU_COPY: "复制",
	LineEdit.MENU_PASTE: "粘贴",
	LineEdit.MENU_CUT: "剪切",
	LineEdit.MENU_SELECT_ALL: "全选",
	LineEdit.MENU_CLEAR: "清空",
}

static func _localize_edit_menu(pm: PopupMenu) -> void:
	if not is_instance_valid(pm):
		return
	var i := pm.item_count - 1
	while i >= 0:
		var id := pm.get_item_id(i)
		if pm.is_item_separator(i) or not _EDIT_MENU_LABELS.has(id):
			pm.remove_item(i)
		else:
			pm.set_item_text(i, str(_EDIT_MENU_LABELS[id]))
		i -= 1

static var _in_ctx_config: bool = false

static func configure_edit_context_menu(ctrl: Control) -> PopupMenu:
	if _in_ctx_config or not is_instance_valid(ctrl):
		return null
	var p_cur: Node = ctrl.get_parent()
	while p_cur != null:
		if p_cur is PopupMenu:
			return null
		p_cur = p_cur.get_parent()
	var pm: PopupMenu = null
	_in_ctx_config = true
	if ctrl is LineEdit:
		(ctrl as LineEdit).context_menu_enabled = true
		pm = (ctrl as LineEdit).get_menu()
	elif ctrl is TextEdit:
		(ctrl as TextEdit).context_menu_enabled = true
		pm = (ctrl as TextEdit).get_menu()
	_in_ctx_config = false
	if pm == null:
		return null
	pm.theme = get_shared_theme()
	pm.theme_type_variation = &"EditContextMenu"
	pm.transparent_bg = true
	pm.min_size = Vector2i(118, 0)
	_localize_edit_menu(pm)
	if not ctrl.has_meta("_uw2_ctx_hooked"):
		ctrl.set_meta("_uw2_ctx_hooked", true)
		pm.about_to_popup.connect(_localize_edit_menu.bind(pm))
	return pm

static func _resolve_theme_for(ctrl: Control) -> Theme:
	var cur: Node = ctrl
	while cur != null:
		if cur is Control and (cur as Control).theme != null:
			return (cur as Control).theme
		cur = cur.get_parent()
	return get_shared_theme()

static func _kill_btn_style_tween(b: Control) -> void:
	if b.has_meta("_uw2_st_tw"):
		var old_tw: Tween = b.get_meta("_uw2_st_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
		b.remove_meta("_uw2_st_tw")

static func _clear_btn_transition_override(b: Button) -> void:
	if not is_instance_valid(b):
		return
	_active_transition_btns.erase(b)
	if b.has_meta("_uw2_tr_sb"):
		var tr_sb: Variant = b.get_meta("_uw2_tr_sb")
		if (not b.has_theme_stylebox_override("normal")) or b.get_theme_stylebox("normal") == tr_sb:
			for k in ["normal", "hover", "pressed", "hover_pressed"]:
				b.remove_theme_stylebox_override(k)
		b.remove_meta("_uw2_tr_sb")
	if b.has_meta("_uw2_tr_fc"):
		for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color"]:
			b.remove_theme_color_override(ck)
		b.remove_meta("_uw2_tr_fc")
	if b.has_meta("_uw2_tr_var"):
		b.remove_meta("_uw2_tr_var")

static func clear_stale_hover_overrides(force_all: bool = false) -> void:
	var i := _active_transition_btns.size() - 1
	while i >= 0:
		var btn := _active_transition_btns[i]
		if not is_instance_valid(btn):
			_active_transition_btns.remove_at(i)
		elif force_all or btn.disabled or not btn.is_inside_tree() or not btn.is_visible_in_tree():
			_kill_btn_style_tween(btn)
			_clear_btn_transition_override(btn)
		i -= 1

static func reset_button_hover(btn: BaseButton) -> void:
	if not is_instance_valid(btn):
		return
	if btn is Button:
		_kill_btn_style_tween(btn)
		_clear_btn_transition_override(btn as Button)
	if btn.is_hovered():
		btn.notification(Control.NOTIFICATION_MOUSE_EXIT)

static func _start_btn_style_lerp(
	btn: Button,
	tr_var: StringName,
	base_template: StyleBoxFlat,
	src_bg: Color, src_bd: Color, src_sh: Color, src_fc: Color,
	dst_bg: Color, dst_bd: Color, dst_sh: Color, dst_fc: Color,
	manage_fc: bool,
	dur: float
) -> void:
	if src_bg.is_equal_approx(dst_bg) and src_bd.is_equal_approx(dst_bd) and ((not manage_fc) or src_fc.is_equal_approx(dst_fc)) and src_sh.is_equal_approx(dst_sh):
		_kill_btn_style_tween(btn)
		_clear_btn_transition_override(btn)
		return
	var tr_sb: StyleBoxFlat
	if btn.has_meta("_uw2_tr_sb"):
		tr_sb = btn.get_meta("_uw2_tr_sb") as StyleBoxFlat
	else:
		tr_sb = base_template.duplicate() as StyleBoxFlat
		btn.set_meta("_uw2_tr_sb", tr_sb)
		if manage_fc:
			btn.set_meta("_uw2_tr_fc", true)
	btn.set_meta("_uw2_tr_var", tr_var)
	if not _active_transition_btns.has(btn):
		_active_transition_btns.append(btn)
	_kill_btn_style_tween(btn)
	for k in ["normal", "hover", "pressed", "hover_pressed"]:
		btn.add_theme_stylebox_override(k, tr_sb)
	var apply_colors := func(t_val: float) -> void:
		if not is_instance_valid(btn):
			return
		if (not btn.has_meta("_uw2_tr_sb")) or btn.get_theme_stylebox("normal") != tr_sb:
			return
		tr_sb.bg_color = src_bg.lerp(dst_bg, t_val)
		tr_sb.border_color = src_bd.lerp(dst_bd, t_val)
		tr_sb.shadow_color = src_sh.lerp(dst_sh, t_val)
		if manage_fc and btn.has_meta("_uw2_tr_fc"):
			var c_fc := src_fc.lerp(dst_fc, t_val)
			for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color"]:
				btn.add_theme_color_override(ck, c_fc)
		btn.queue_redraw()
	apply_colors.call(0.0)
	var tw := btn.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_method(apply_colors, 0.0, 1.0, dur)
	tw.finished.connect(func() -> void:
		if not is_instance_valid(btn):
			return
		btn.remove_meta("_uw2_st_tw")
		# Always release temporary override at end of transition so native Godot
		# normal/hover/disabled states drive rendering and hover can never stick.
		_clear_btn_transition_override(btn)
	)
	btn.set_meta("_uw2_st_tw", tw)

static func _transition_btn_style(b: BaseButton, to_hover: bool, dur: float = 0.12) -> void:
	if not is_instance_valid(b) or not (b is Button) or not b.is_inside_tree() or is_headless():
		return
	var btn := b as Button
	if btn.disabled:
		_kill_btn_style_tween(btn)
		_clear_btn_transition_override(btn)
		return
	if btn.has_meta("uw2_no_hover_fx") or btn.flat:
		return
	if not btn.has_meta("_uw2_tr_sb"):
		for ok in ["normal", "hover", "pressed", "hover_pressed"]:
			if btn.has_theme_stylebox_override(ok):
				return
	elif btn.has_theme_stylebox_override("normal") and btn.get_theme_stylebox("normal") != btn.get_meta("_uw2_tr_sb"):
		_kill_btn_style_tween(btn)
		_active_transition_btns.erase(btn)
		btn.remove_meta("_uw2_tr_sb")
		btn.remove_meta("_uw2_tr_fc")
		btn.remove_meta("_uw2_tr_var")
		return
	var cur_var := btn.theme_type_variation
	if btn.has_meta("_uw2_tr_var") and btn.get_meta("_uw2_tr_var") != cur_var:
		_kill_btn_style_tween(btn)
		_clear_btn_transition_override(btn)
	var base_th := _resolve_theme_for(btn)
	var lookup_cls := StringName(cur_var) if cur_var != &"" else &"Button"
	var sb_n := base_th.get_stylebox("normal", lookup_cls)
	var sb_h := base_th.get_stylebox("hover", lookup_cls)
	if not (sb_n is StyleBoxFlat) or not (sb_h is StyleBoxFlat):
		return
	var nf := sb_n as StyleBoxFlat
	var hf := sb_h as StyleBoxFlat
	var manage_fc := (not btn.has_theme_color_override("font_color")) or btn.has_meta("_uw2_tr_fc")
	var fc_n := base_th.get_color("font_color", lookup_cls)
	var fc_h := base_th.get_color("font_hover_color", lookup_cls)
	var dst_bg := hf.bg_color if to_hover else nf.bg_color
	var dst_bd := hf.border_color if to_hover else nf.border_color
	var dst_sh := hf.shadow_color if to_hover else nf.shadow_color
	var dst_fc := fc_h if to_hover else fc_n
	var src_bg: Color
	var src_bd: Color
	var src_sh: Color
	var src_fc: Color
	var base_tpl := nf if to_hover else hf
	if btn.has_meta("_uw2_tr_sb"):
		var cur_sb := btn.get_meta("_uw2_tr_sb") as StyleBoxFlat
		src_bg = cur_sb.bg_color
		src_bd = cur_sb.border_color
		src_sh = cur_sb.shadow_color
		src_fc = btn.get_theme_color("font_color") if manage_fc else dst_fc
	else:
		src_bg = base_tpl.bg_color
		src_bd = base_tpl.border_color
		src_sh = base_tpl.shadow_color
		src_fc = fc_n if to_hover else fc_h
	_start_btn_style_lerp(btn, cur_var, base_tpl, src_bg, src_bd, src_sh, src_fc, dst_bg, dst_bd, dst_sh, dst_fc, manage_fc, dur)

static func animate_tab_transition(btn: Button, from_var: StringName, to_var: StringName, dur: float = 0.14) -> void:
	if not is_instance_valid(btn):
		return
	_kill_btn_style_tween(btn)
	btn.theme_type_variation = to_var
	if not btn.is_inside_tree() or is_headless() or from_var == to_var:
		_clear_btn_transition_override(btn)
		return
	if not btn.has_meta("_uw2_tr_sb") and btn.has_theme_stylebox_override("normal"):
		return
	var base_th := _resolve_theme_for(btn)
	var sb_from := base_th.get_stylebox("normal", from_var)
	var sb_to := base_th.get_stylebox("normal", to_var)
	if not (sb_from is StyleBoxFlat) or not (sb_to is StyleBoxFlat):
		_clear_btn_transition_override(btn)
		return
	var ff := sb_from as StyleBoxFlat
	var tf := sb_to as StyleBoxFlat
	var manage_fc := (not btn.has_theme_color_override("font_color")) or btn.has_meta("_uw2_tr_fc")
	var fc_from := base_th.get_color("font_color", from_var)
	var fc_to := base_th.get_color("font_color", to_var)
	var src_bg: Color
	var src_bd: Color
	var src_sh: Color
	var src_fc: Color
	if btn.has_meta("_uw2_tr_sb"):
		var cur_sb := btn.get_meta("_uw2_tr_sb") as StyleBoxFlat
		src_bg = cur_sb.bg_color
		src_bd = cur_sb.border_color
		src_sh = cur_sb.shadow_color
		src_fc = btn.get_theme_color("font_color") if manage_fc else fc_to
	else:
		src_bg = ff.bg_color
		src_bd = ff.border_color
		src_sh = ff.shadow_color
		src_fc = fc_from
	_start_btn_style_lerp(btn, to_var, tf, src_bg, src_bd, src_sh, src_fc, tf.bg_color, tf.border_color, tf.shadow_color, fc_to, manage_fc, dur)

static func _on_btn_hover_in(b: BaseButton) -> void:
	if is_mobile_os() or not is_instance_valid(b) or b.disabled or b.has_meta("uw2_no_hover_fx"):
		return
	var tr := b.get_tree()
	if tr != null and tr.get_frame() <= int(b.get_meta("_uw2_born_f", -10)) + 1:
		return
	_transition_btn_style(b, true, 0.12)

static func _on_btn_hover_out(b: BaseButton) -> void:
	if is_mobile_os():
		return
	if is_instance_valid(b) and not b.has_meta("uw2_no_hover_fx"):
		_transition_btn_style(b, false, 0.12)

static func cancel_smooth_scroll(sc: ScrollContainer) -> void:
	if not is_instance_valid(sc):
		return
	if sc.has_meta("_uw2_ss_tw"):
		var old_tw: Tween = sc.get_meta("_uw2_ss_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
		sc.remove_meta("_uw2_ss_tw")
	sc.remove_meta("_uw2_ss_target")

static func _on_scroll_wheel_input(ev: InputEvent, sc: ScrollContainer) -> void:
	if not (ev is InputEventMouseButton):
		return
	var mb := ev as InputEventMouseButton
	if not mb.pressed or (mb.button_index != MOUSE_BUTTON_WHEEL_UP and mb.button_index != MOUSE_BUTTON_WHEEL_DOWN):
		return
	if mb.ctrl_pressed or mb.meta_pressed or mb.shift_pressed or sc.vertical_scroll_mode == ScrollContainer.SCROLL_MODE_DISABLED:
		return
	var vb := sc.get_v_scroll_bar()
	if vb == null:
		return
	var max_v := maxf(0.0, vb.max_value - vb.page)
	if max_v <= 0.5:
		return
	var step := maxf(24.0, 96.0 * (mb.factor if mb.factor > 0.0 else 1.0))
	var base := float(sc.get_meta("_uw2_ss_target", sc.scroll_vertical))
	var target := clampf(base + (-step if mb.button_index == MOUSE_BUTTON_WHEEL_UP else step), 0.0, max_v)
	if is_equal_approx(target, float(sc.scroll_vertical)) and not sc.has_meta("_uw2_ss_target"):
		return
	if is_headless() or not sc.is_inside_tree():
		sc.scroll_vertical = int(roundf(target))
		sc.accept_event()
		return
	if sc.has_meta("_uw2_ss_tw"):
		var old_tw: Tween = sc.get_meta("_uw2_ss_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
	sc.set_meta("_uw2_ss_target", target)
	var tw := sc.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(sc, "scroll_vertical", int(roundf(target)), 0.16)
	tw.finished.connect(func() -> void:
		if is_instance_valid(sc):
			sc.remove_meta("_uw2_ss_tw")
			sc.remove_meta("_uw2_ss_target")
	)
	sc.set_meta("_uw2_ss_tw", tw)
	sc.accept_event()

static func _hook_smooth_scroll(sc: ScrollContainer) -> void:
	if sc.has_meta("_uw2_ss_hooked"):
		return
	sc.set_meta("_uw2_ss_hooked", true)
	sc.scroll_deadzone = 12
	sc.gui_input.connect(_on_scroll_wheel_input.bind(sc))
	var vb := sc.get_v_scroll_bar()
	if vb != null:
		vb.scrolling.connect(cancel_smooth_scroll.bind(sc))

static func _edit_hover(edit: LineEdit, hovered: bool) -> void:
	if edit.has_meta("_uw2_hover_style"):
		edit.remove_theme_stylebox_override("normal")
		edit.remove_meta("_uw2_hover_style")
	if hovered and edit.editable and not edit.has_theme_stylebox_override("normal") and edit.has_theme_stylebox("hover"):
		edit.add_theme_stylebox_override("normal", edit.get_theme_stylebox("hover"))
		edit.set_meta("_uw2_hover_style", true)

static func install_cursor_hook(tree: SceneTree) -> void:
	if tree == null or tree.has_meta("_uw2_cursor_hook"):
		return
	tree.set_meta("_uw2_cursor_hook", true)
	if not is_headless() and tree.root != null and tree.root.get_node_or_null("Uw2MobileTouchController") == null:
		var tc_script := load("res://src/ui/mobile_touch_controller.gd") as Script
		if tc_script != null:
			var tc: Node = tc_script.call("new") as Node
			if tc != null:
				tc.name = "Uw2MobileTouchController"
				tree.root.call_deferred("add_child", tc)
	tree.node_added.connect(func(n: Node) -> void:
		if n is Control and not (n as Control).tooltip_text.is_empty():
			(n as Control).tooltip_text = ""
		if n is ScrollContainer:
			_hook_smooth_scroll(n as ScrollContainer)
		elif n is BaseButton:
			var b := n as BaseButton
			b.set_meta("_uw2_born_f", tree.get_frame())
			if b.mouse_default_cursor_shape == Control.CURSOR_ARROW:
				b.mouse_default_cursor_shape = Control.CURSOR_FORBIDDEN if b.disabled else Control.CURSOR_POINTING_HAND
			if not b.has_meta("_uw2_fx_hooked") and not b.has_meta("uw2_no_hover_fx") and not (b is CheckBox) and not (b is CheckButton) and not (b is OptionButton):
				b.set_meta("_uw2_fx_hooked", true)
				b.mouse_entered.connect(_on_btn_hover_in.bind(b))
				b.mouse_exited.connect(_on_btn_hover_out.bind(b))
				b.hidden.connect(reset_button_hover.bind(b))
				b.tree_exiting.connect(func() -> void:
					if b is Button:
						_kill_btn_style_tween(b)
						_active_transition_btns.erase(b as Button)
				)
		elif n is Slider:
			var sl := n as Slider
			sl.scrollable = false
			if sl.mouse_default_cursor_shape == Control.CURSOR_ARROW:
				sl.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if sl.editable else Control.CURSOR_FORBIDDEN
		elif n is LineEdit or n is TextEdit:
			configure_edit_context_menu(n as Control)
			if n is LineEdit and not n.has_meta("_uw2_edit_hover"):
				n.set_meta("_uw2_edit_hover", true)
				n.mouse_entered.connect(_edit_hover.bind(n, true))
				n.mouse_exited.connect(_edit_hover.bind(n, false))
	)

static func make_slider_knob(sz: int = 16, edge_c: Color = Color("#5e3f0f"), highlight: bool = false) -> Texture2D:
	var key := "%d_%s_%d" % [sz, edge_c.to_html(), 1 if highlight else 0]
	if _slider_knob_cache.has(key):
		return _slider_knob_cache[key]
	var c0 := "#fff4c8" if highlight else "#f7e3a8"
	var c1 := "#e8c370" if highlight else "#d4aa58"
	var c2 := "#b3832e" if highlight else "#9a6e22"
	var stroke_hex := "#" + edge_c.to_html(false)
	var canvas := sz + 4
	var half := float(canvas) * 0.5
	var base_rad := float(sz) * 0.5 - 0.85
	var rad := base_rad * (1.07 if highlight else 1.0)
	var sh_a := "0.26" if highlight else "0.22"
	var svg := """<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d">
  <defs>
    <radialGradient id="g" cx="35%%" cy="30%%" r="70%%">
      <stop offset="0%%" stop-color="%s"/>
      <stop offset="52%%" stop-color="%s"/>
      <stop offset="100%%" stop-color="%s"/>
    </radialGradient>
  </defs>
  <circle cx="%.2f" cy="%.2f" r="%.2f" fill="#201408" fill-opacity="0.10"/>
  <circle cx="%.2f" cy="%.2f" r="%.2f" fill="#201408" fill-opacity="%s"/>
  <circle cx="%.2f" cy="%.2f" r="%.2f" fill="url(#g)" stroke="%s" stroke-width="1.5"/>
</svg>""" % [
		canvas, canvas, canvas, canvas,
		c0, c1, c2,
		half, half + 1.2, rad + 1.1,
		half, half + 0.9, rad + 0.2, sh_a,
		half, half, rad, stroke_hex
	]
	var tex: Texture2D = DPITexture.create_from_string(svg, 1.0)
	_slider_knob_cache[key] = tex
	return tex

static func make_helm_knob(sz: int = 24, highlight: bool = false) -> Texture2D:
	var key := "%d_%d" % [sz, 1 if highlight else 0]
	if _helm_knob_cache.has(key):
		return _helm_knob_cache[key]
	var raw := Uw2UiIcons.helm_thumb()
	if raw == null:
		return make_slider_knob(maxi(16, sz - 4), GOLD_BTN_BORDER, highlight)
	var img := raw.get_image()
	if img == null:
		return raw
	var target_sz := sz + (2 if highlight else 0)
	var copy := img.duplicate() as Image
	if copy.is_compressed():
		copy.decompress()
	copy.resize(target_sz, target_sz, Image.INTERPOLATE_LANCZOS)
	var tex := ImageTexture.create_from_image(copy)
	_helm_knob_cache[key] = tex
	return tex

static func make_gold_button_stylebox(state: String = "normal", radius: int = 5, mx: int = 16, my: int = 5) -> StyleBoxTexture:
	var key := "goldbtn|%s|%d|%d|%d" % [state, radius, mx, my]
	if _grad_sb_cache.has(key):
		return _grad_sb_cache[key]
	var c0 := "#f8e19a"; var c1 := "#e0ac46"; var c2 := "#bc8321"; var c3 := "#d09e3e"
	var bd := "#593807"; var op := "1.0"
	if state == "hover":
		c0 = "#fceab0"; c1 = "#e9b956"; c2 = "#c8902a"; c3 = "#dca949"
	elif state == "close":
		c0 = "#f2d589"; c1 = "#d4a243"; c2 = "#b27d22"; c3 = "#c59030"; bd = "#f0d797"
	elif state == "close_hover":
		c0 = "#fae4a4"; c1 = "#e2b355"; c2 = "#c28b2c"; c3 = "#d5a03c"; bd = "#fff0c2"
	elif state == "disabled":
		c0 = "#dfca91"; c1 = "#cfba80"; c2 = "#c4a65e"; c3 = "#c4a65e"; op = "0.68"
	var inner := 64
	var r := mini(radius, 12)
	var svg := '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%%" stop-color="%s" stop-opacity="%s"/><stop offset="48%%" stop-color="%s" stop-opacity="%s"/><stop offset="52%%" stop-color="%s" stop-opacity="%s"/><stop offset="100%%" stop-color="%s" stop-opacity="%s"/></linearGradient></defs><rect x="0.75" y="0.75" width="%.2f" height="%.2f" rx="%d" fill="url(#g)" stroke="%s" stroke-width="1.2"/><line x1="%d" y1="2" x2="%d" y2="2" stroke="#fff8dc" stroke-opacity="0.55" stroke-width="1"/></svg>' % [
		inner, inner, inner, inner,
		c0, op, c1, op, c2, op, c3, op,
		float(inner) - 1.5, float(inner) - 1.5, r, bd,
		r + 2, inner - r - 2
	]
	var sb := StyleBoxTexture.new()
	sb.texture = DPITexture.create_from_string(svg, 1.0)
	var edge := float(maxi(r + 3, 8))
	sb.texture_margin_left = edge; sb.texture_margin_right = edge
	sb.texture_margin_top = edge; sb.texture_margin_bottom = edge
	sb.content_margin_left = float(mx); sb.content_margin_right = float(mx)
	sb.content_margin_top = float(my); sb.content_margin_bottom = float(my)
	sb.axis_stretch_horizontal = StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH
	sb.axis_stretch_vertical = StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH
	_grad_sb_cache[key] = sb
	return sb

static func make_gilded_parchment_stylebox(mx: int = 6, my: int = 6, frame_w: int = 6, hovered: bool = false, shadow_blur: float = 28.0, shadow_y: float = 10.0, shadow_a: float = 0.52) -> StyleBoxTexture:
	var key := "gilded|%d|%d|%d|%d|%.1f|%.1f|%.2f" % [mx, my, frame_w, 1 if hovered else 0, shadow_blur, shadow_y, shadow_a]
	if _grad_sb_cache.has(key):
		return _grad_sb_cache[key]
	var inner := 72
	var pad := clampi(int(ceilf(shadow_blur * 0.42)), 4, 14) if shadow_blur > 0.0 else 0
	var sy_px := clampi(int(roundf(shadow_y * 0.45)), 0, 10) if pad > 0 else 0
	var pad_b := pad + sy_px
	var svg_w := inner + pad * 2
	var svg_h := inner + pad + pad_b
	var sh_svg := ""
	if pad > 0:
		for st_i in range(6):
			var frac := float(6 - st_i) / 6.0
			var sp := float(pad) * frac * 0.88
			var dy := float(sy_px) * (0.25 + 0.75 * frac)
			var a := shadow_a * (0.045 + 0.085 * pow(1.0 - frac + 0.12, 1.6))
			sh_svg += '<rect x="%.2f" y="%.2f" width="%.2f" height="%.2f" fill="#030812" fill-opacity="%.3f"/>' % [
				float(pad) - sp * 0.65, float(pad) + dy - sp * 0.25,
				float(inner) + sp * 1.30, float(inner) + sp * 0.85, a
			]
	var g_out := "#d6ad58" if hovered else "#c49a48"
	var g_hi := "#f6e2a4" if hovered else "#edd493"
	var g_in := "#d4ab58" if hovered else "#bd9549"
	var p := float(pad)
	var fw := float(clampi(frame_w, 4, 7))
	var svg := '<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="0 0 %d %d"><defs><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0%%" stop-color="#efe2c0"/><stop offset="100%%" stop-color="#e1cda0"/></linearGradient></defs>%s<rect x="%.1f" y="%.1f" width="%d" height="%d" fill="#060a12"/><rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="%s"/><rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="#0d1d33"/><rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="%s"/><rect x="%.1f" y="%.1f" width="%.1f" height="%.1f" fill="url(#p)"/><line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="%s" stroke-width="1"/></svg>' % [
		svg_w, svg_h, svg_w, svg_h, sh_svg,
		p, p, inner, inner,
		p + 1.0, p + 1.0, float(inner) - 2.0, float(inner) - 2.0, g_out,
		p + 2.5, p + 2.5, float(inner) - 5.0, float(inner) - 5.0,
		p + fw - 1.2, p + fw - 1.2, float(inner) - (fw - 1.2) * 2.0, float(inner) - (fw - 1.2) * 2.0, g_in,
		p + fw, p + fw, float(inner) - fw * 2.0, float(inner) - fw * 2.0,
		p + 1.0, p + 1.5, p + float(inner) - 1.0, p + 1.5, g_hi
	]
	var sb := StyleBoxTexture.new()
	sb.texture = DPITexture.create_from_string(svg, 1.0)
	var m := float(pad) + fw + 2.0
	sb.texture_margin_left = m; sb.texture_margin_right = m
	sb.texture_margin_top = m; sb.texture_margin_bottom = float(pad_b) + fw + 2.0
	if pad > 0:
		sb.expand_margin_left = float(pad); sb.expand_margin_right = float(pad)
		sb.expand_margin_top = float(pad); sb.expand_margin_bottom = float(pad_b)
	sb.content_margin_left = float(mx); sb.content_margin_right = float(mx)
	sb.content_margin_top = float(my); sb.content_margin_bottom = float(my)
	sb.axis_stretch_horizontal = StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH
	sb.axis_stretch_vertical = StyleBoxTexture.AXIS_STRETCH_MODE_STRETCH
	_grad_sb_cache[key] = sb
	return sb

static func build_display_font(bold: bool = false) -> Font:
	if bold and _display_font_bold != null:
		return _display_font_bold
	if not bold and _display_font_reg != null:
		return _display_font_reg
	var result: Font = null
	if _font_family == "sans":
		var sans_base := _get_raw_family_font("sans", bold)
		var serif_fb := _get_raw_family_font("serif", bold)
		if sans_base != null:
			var fv := FontVariation.new()
			fv.base_font = sans_base
			if serif_fb != null:
				fv.fallbacks = [serif_fb]
			result = fv
		else:
			result = serif_fb
	else:
		result = _get_raw_family_font("serif", bold)
	if result != null:
		_font_meta[result.get_instance_id()] = [bold, true, 0]
		if bold:
			_display_font_bold = result
		else:
			_display_font_reg = result
	return result

static func make_lead_illustration(tex: Texture2D) -> PanelContainer:
	var image := make_framed_image(tex, Vector2(74, 60), 2, 2, Color("#5e3d0e"), Color("#c9993e"),
		TextureRect.STRETCH_KEEP_ASPECT_COVERED, 5, true, 8, 3, Color("#1c1004", 0.34))
	var frame: PanelContainer = image["frame"]
	frame.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	return frame

## Creates a CSS-equivalent rounded-corner image frame (`border-radius` + `overflow: hidden` + border drawn ON TOP of clipped image).
## Returns {"frame": PanelContainer, "img": TextureRect, "border": Panel, "clip": PanelContainer}.
static func make_framed_image(
	tex: Texture2D,
	img_size: Vector2,
	radius: int = 2,
	border_w: int = 2,
	border_col: Color = GOLD_MID,
	bg_col: Color = NAVY_PANEL,
	stretch_mode: TextureRect.StretchMode = TextureRect.STRETCH_KEEP_ASPECT_COVERED,
	pad: int = 0,
	with_shadow: bool = false,
	shadow_size: float = 24.0,
	shadow_offset_y: float = 8.0,
	shadow_color: Color = Color(0.0, 0.0, 0.0, 0.40)
) -> Dictionary:
	var frame := PanelContainer.new()
	frame.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	frame.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sh_key := "0" if not with_shadow else "%.1f_%.1f_%s" % [shadow_size, shadow_offset_y, shadow_color.to_html()]
	var fkey := "%d_%d_%s_%s_%d_%s" % [radius, border_w, border_col.to_html(), bg_col.to_html(), pad, sh_key]
	var cached: Array = _framed_img_sb_cache.get(fkey, [])
	if cached.is_empty():
		var outer_sb := StyleBoxFlat.new()
		outer_sb.draw_center = with_shadow
		outer_sb.bg_color = bg_col
		outer_sb.set_corner_radius_all(radius)
		outer_sb.content_margin_left = 0; outer_sb.content_margin_right = 0
		outer_sb.content_margin_top = 0; outer_sb.content_margin_bottom = 0
		if with_shadow:
			apply_shadow(outer_sb, shadow_size, shadow_offset_y, shadow_color)
		var clip_sb := StyleBoxFlat.new()
		clip_sb.bg_color = bg_col
		clip_sb.set_corner_radius_all(radius)
		clip_sb.content_margin_left = pad; clip_sb.content_margin_right = pad
		clip_sb.content_margin_top = pad; clip_sb.content_margin_bottom = pad
		var bsb := StyleBoxFlat.new()
		bsb.draw_center = false
		bsb.border_color = border_col
		bsb.set_border_width_all(border_w)
		bsb.set_corner_radius_all(radius)
		cached = [outer_sb, clip_sb, bsb]
		_framed_img_sb_cache[fkey] = cached
	frame.add_theme_stylebox_override("panel", cached[0])

	var clip_box := PanelContainer.new()
	clip_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_box.clip_children = CanvasItem.CLIP_CHILDREN_AND_DRAW
	clip_box.add_theme_stylebox_override("panel", cached[1])
	frame.add_child(clip_box)

	var tr := TextureRect.new()
	tr.texture = tex
	tr.custom_minimum_size = img_size
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = stretch_mode
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_box.add_child(tr)

	var border_ov := Panel.new()
	border_ov.mouse_filter = Control.MOUSE_FILTER_IGNORE
	border_ov.add_theme_stylebox_override("panel", cached[2])
	border_ov.visible = border_w > 0
	frame.add_child(border_ov)

	return {"frame": frame, "img": tr, "border": border_ov, "clip": clip_box}

static func make_panel_style(bg: Color = PARCHMENT_BG, border: Color = GOLD_MID, radius: int = 10, border_w: int = 2, with_shadow: bool = true) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(border_w)
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = 14
	sb.content_margin_right = 14
	sb.content_margin_top = 10
	sb.content_margin_bottom = 10
	if with_shadow:
		apply_shadow(sb, 24.0, 8.0, Color(0.0, 0.0, 0.0, 0.40))
	return sb

static func make_button_style(bg: Color, border: Color, radius: int = 7) -> StyleBoxFlat:
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = border
	sb.set_border_width_all(1)
	sb.set_corner_radius_all(radius)
	sb.content_margin_left = 12
	sb.content_margin_right = 12
	sb.content_margin_top = 4
	sb.content_margin_bottom = 4
	return sb

static func _apply_button_variant(btn: Button, variant: StringName) -> void:
	for key in ["normal", "hover", "pressed", "hover_pressed", "focus", "disabled"]:
		btn.remove_theme_stylebox_override(key)
	for key in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		btn.remove_theme_color_override(key)
	btn.theme_type_variation = variant
	set_interactive_cursor(btn, not btn.disabled)

static func style_button(btn: Button, primary: bool = false) -> void:
	_apply_button_variant(btn, &"PrimaryButton" if primary else &"")

static func style_danger_button(btn: Button) -> void:
	_apply_button_variant(btn, &"DangerButton")

static func build_theme() -> Theme:
	var t := Theme.new()
	var font_reg := build_font(false)
	var font_bold := build_font(true)
	var empty_focus := StyleBoxEmpty.new()
	t.set_stylebox("focus", "Button", empty_focus)
	t.default_font = font_reg
	t.default_font_size = 15
	t.set_color("font_color", "Label", INK_DARK)
	_register_base_controls(t, font_reg, font_bold, empty_focus)
	_register_core_buttons(t, font_bold, empty_focus)
	_register_unified_buttons(t, font_bold, font_reg, empty_focus)
	_register_unified_panels_and_pills(t, font_bold, font_reg)
	_register_feature_variations(t, font_bold, font_reg)
	_register_workbench_controls(t, font_bold, font_reg)
	return t

static func _register_base_controls(t: Theme, font_reg: Font, font_bold: Font, empty_focus: StyleBoxEmpty) -> void:
	var btn_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)
	var opt_n := make_button_style(Color("#fffdf6"), Color(0.604, 0.467, 0.22, 0.55), 6)
	opt_n.content_margin_left = 8; opt_n.content_margin_right = 8; opt_n.content_margin_top = 2; opt_n.content_margin_bottom = 2
	var opt_h := make_button_style(Color("#efe0bc"), GOLD_MID, 6)
	opt_h.content_margin_left = 8; opt_h.content_margin_right = 8; opt_h.content_margin_top = 2; opt_h.content_margin_bottom = 2
	var opt_p := opt_h
	var opt_d := make_button_style(Color(0.98, 0.96, 0.91, 0.45), Color(0.604, 0.467, 0.22, 0.26), 6)
	opt_d.content_margin_left = 8; opt_d.content_margin_right = 8; opt_d.content_margin_top = 2; opt_d.content_margin_bottom = 2
	t.set_stylebox("normal", "OptionButton", opt_n)
	t.set_stylebox("hover", "OptionButton", opt_h)
	t.set_stylebox("pressed", "OptionButton", opt_p)
	t.set_stylebox("hover_pressed", "OptionButton", opt_p)
	t.set_stylebox("focus", "OptionButton", empty_focus)
	t.set_stylebox("disabled", "OptionButton", opt_d)
	t.set_font_size("font_size", "OptionButton", 12)
	t.set_color("font_color", "OptionButton", INK_DARK)
	t.set_color("font_hover_color", "OptionButton", INK_DARK)
	t.set_color("font_pressed_color", "OptionButton", INK_DARK)
	t.set_color("font_hover_pressed_color", "OptionButton", INK_DARK)
	t.set_color("font_focus_color", "OptionButton", INK_DARK)
	t.set_color("font_disabled_color", "OptionButton", btn_dis)
	for ccls in ["CheckBox", "CheckButton"]:
		t.set_color("font_color", ccls, INK_DARK)
		t.set_color("font_hover_color", ccls, INK_DARK)
		t.set_color("font_pressed_color", ccls, INK_DARK)
		t.set_color("font_hover_pressed_color", ccls, INK_DARK)
		t.set_color("font_focus_color", ccls, INK_DARK)
		t.set_color("font_disabled_color", ccls, btn_dis)
		var cb_empty := StyleBoxEmpty.new()
		t.set_stylebox("normal", ccls, cb_empty)
		t.set_stylebox("hover", ccls, cb_empty)
		t.set_stylebox("pressed", ccls, cb_empty)
		t.set_stylebox("hover_pressed", ccls, cb_empty)
		t.set_stylebox("focus", ccls, cb_empty)
		t.set_stylebox("disabled", ccls, cb_empty)
	var chk_on := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#e5c47a"/><stop offset="55%" stop-color="#bc8934"/><stop offset="100%" stop-color="#966820"/></linearGradient></defs><rect x="1" y="1" width="16" height="16" rx="3.5" fill="url(#g)" stroke="#684510" stroke-width="1.3"/><path d="M2.6 2.6H15.4" stroke="#fff3cf" stroke-opacity="0.55" stroke-width="0.9" stroke-linecap="round"/><path d="M4.8 9.2L7.7 12.1L13.2 5.9" fill="none" stroke="#5a3b0d" stroke-opacity="0.45" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" transform="translate(0,0.6)"/><path d="M4.8 9.2L7.7 12.1L13.2 5.9" fill="none" stroke="#fffcf2" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>', 1.0)
	var chk_off := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><defs><linearGradient id="i" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ede2c9"/><stop offset="100%" stop-color="#fffdf5"/></linearGradient></defs><rect x="1" y="1" width="16" height="16" rx="3.5" fill="url(#i)" stroke="#8e6a2e" stroke-width="1.3"/><rect x="2.2" y="2.2" width="13.6" height="13.6" rx="2.3" fill="none" stroke="#c8ab72" stroke-opacity="0.45" stroke-width="0.8"/></svg>', 1.0)
	var chk_on_d := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><rect x="1" y="1" width="16" height="16" rx="3.5" fill="#c89f53" fill-opacity="0.38" stroke="#7c5416" stroke-opacity="0.38" stroke-width="1.3"/><path d="M4.8 9.2L7.7 12.1L13.2 5.9" fill="none" stroke="#fffdf6" stroke-opacity="0.65" stroke-width="2.0" stroke-linecap="round" stroke-linejoin="round"/></svg>', 1.0)
	var chk_off_d := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><rect x="1.2" y="1.2" width="15.6" height="15.6" rx="3.5" fill="#e9dfc7" fill-opacity="0.32" stroke="#8a7044" stroke-opacity="0.42" stroke-width="1.2" stroke-dasharray="2.4 2.0"/></svg>', 1.0)
	t.set_icon("checked", "CheckBox", chk_on)
	t.set_icon("unchecked", "CheckBox", chk_off)
	t.set_icon("checked_disabled", "CheckBox", chk_on_d)
	t.set_icon("unchecked_disabled", "CheckBox", chk_off_d)
	t.set_icon("checked_hover", "CheckBox", chk_on)
	t.set_icon("unchecked_hover", "CheckBox", chk_off)
	var spin_up := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="8" viewBox="0 0 12 8"><path d="M2.5 6.2L6 2.2L9.5 6.2" fill="none" stroke="#5b4126" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>', 1.0)
	var spin_dn := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="8" viewBox="0 0 12 8"><path d="M2.5 1.8L6 5.8L9.5 1.8" fill="none" stroke="#5b4126" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>', 1.0)
	var spin_up_d := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="8" viewBox="0 0 12 8"><path d="M2.5 6.2L6 2.2L9.5 6.2" fill="none" stroke="#5b4126" stroke-opacity="0.32" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>', 1.0)
	var spin_dn_d := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="12" height="8" viewBox="0 0 12 8"><path d="M2.5 1.8L6 5.8L9.5 1.8" fill="none" stroke="#5b4126" stroke-opacity="0.32" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>', 1.0)
	t.set_icon("up", "SpinBox", spin_up)
	t.set_icon("up_hover", "SpinBox", spin_up)
	t.set_icon("up_pressed", "SpinBox", spin_up)
	t.set_icon("up_disabled", "SpinBox", spin_up_d)
	t.set_icon("down", "SpinBox", spin_dn)
	t.set_icon("down_hover", "SpinBox", spin_dn)
	t.set_icon("down_pressed", "SpinBox", spin_dn)
	t.set_icon("down_disabled", "SpinBox", spin_dn_d)
	var spin_bd := Color(0.60, 0.47, 0.22, 0.58)
	var spin_up_bg := StyleBoxFlat.new()
	spin_up_bg.bg_color = Color(0.95, 0.90, 0.78, 0.78)
	spin_up_bg.border_color = spin_bd
	spin_up_bg.border_width_left = 1; spin_up_bg.border_width_top = 1; spin_up_bg.border_width_right = 1
	spin_up_bg.corner_radius_top_right = 6
	spin_up_bg.content_margin_left = 3; spin_up_bg.content_margin_right = 3
	spin_up_bg.content_margin_top = 2; spin_up_bg.content_margin_bottom = 1
	var spin_up_bg_h := spin_up_bg.duplicate() as StyleBoxFlat
	spin_up_bg_h.bg_color = Color(0.84, 0.69, 0.39, 0.46)
	var spin_up_bg_d := spin_up_bg.duplicate() as StyleBoxFlat
	spin_up_bg_d.bg_color = Color(0.95, 0.92, 0.84, 0.55)
	var spin_dn_bg := StyleBoxFlat.new()
	spin_dn_bg.bg_color = Color(0.95, 0.90, 0.78, 0.78)
	spin_dn_bg.border_color = spin_bd
	spin_dn_bg.border_width_left = 1; spin_dn_bg.border_width_top = 1; spin_dn_bg.border_width_right = 1; spin_dn_bg.border_width_bottom = 1
	spin_dn_bg.corner_radius_bottom_right = 6
	spin_dn_bg.content_margin_left = 3; spin_dn_bg.content_margin_right = 3
	spin_dn_bg.content_margin_top = 1; spin_dn_bg.content_margin_bottom = 2
	var spin_dn_bg_h := spin_dn_bg.duplicate() as StyleBoxFlat
	spin_dn_bg_h.bg_color = Color(0.84, 0.69, 0.39, 0.46)
	var spin_dn_bg_d := spin_dn_bg.duplicate() as StyleBoxFlat
	spin_dn_bg_d.bg_color = Color(0.95, 0.92, 0.84, 0.55)
	t.set_stylebox("up_background", "SpinBox", spin_up_bg)
	t.set_stylebox("up_background_hovered", "SpinBox", spin_up_bg_h)
	t.set_stylebox("up_background_pressed", "SpinBox", spin_up_bg_h)
	t.set_stylebox("up_background_disabled", "SpinBox", spin_up_bg_d)
	t.set_stylebox("down_background", "SpinBox", spin_dn_bg)
	t.set_stylebox("down_background_hovered", "SpinBox", spin_dn_bg_h)
	t.set_stylebox("down_background_pressed", "SpinBox", spin_dn_bg_h)
	t.set_stylebox("down_background_disabled", "SpinBox", spin_dn_bg_d)
	t.set_constant("buttons_vertical_separation", "SpinBox", 0)
	t.set_color("default_color", "RichTextLabel", INK_DARK)
	var pm_panel := StyleBoxFlat.new()
	pm_panel.bg_color = Color("#fbf5e6")
	pm_panel.border_color = GOLD_MID
	pm_panel.set_border_width_all(1)
	pm_panel.set_corner_radius_all(6)
	pm_panel.content_margin_left = 4; pm_panel.content_margin_right = 4; pm_panel.content_margin_top = 4; pm_panel.content_margin_bottom = 4
	var pm_hover := StyleBoxFlat.new()
	pm_hover.bg_color = Color("#e8d09a")
	pm_hover.set_corner_radius_all(4)
	t.set_stylebox("panel", "PopupMenu", pm_panel)
	t.set_stylebox("hover", "PopupMenu", pm_hover)
	t.set_color("font_color", "PopupMenu", INK_DARK)
	t.set_color("font_hover_color", "PopupMenu", INK_DARK)
	t.set_color("font_disabled_color", "PopupMenu", btn_dis)

	# Dark-navy Edit Context Menu .uw2-ctx-menu 1:1
	t.set_type_variation(&"EditContextMenu", &"PopupMenu")
	var ctx_panel := StyleBoxFlat.new()
	ctx_panel.bg_color = Color(0.055, 0.106, 0.180, 0.97)
	ctx_panel.border_color = Color(0.784, 0.635, 0.345, 0.72)
	ctx_panel.set_border_width_all(1)
	ctx_panel.set_corner_radius_all(0)
	ctx_panel.content_margin_left = 5; ctx_panel.content_margin_right = 5
	ctx_panel.content_margin_top = 5; ctx_panel.content_margin_bottom = 5
	var ctx_hover := StyleBoxFlat.new()
	ctx_hover.bg_color = Color(0.784, 0.635, 0.345, 0.22)
	ctx_hover.border_color = Color(0.784, 0.635, 0.345, 0.48)
	ctx_hover.set_border_width_all(1)
	ctx_hover.set_corner_radius_all(4)
	t.set_stylebox("panel", "EditContextMenu", ctx_panel)
	t.set_stylebox("hover", "EditContextMenu", ctx_hover)
	t.set_font("font", "EditContextMenu", font_reg)
	t.set_font_size("font_size", "EditContextMenu", 13)
	t.set_color("font_color", "EditContextMenu", Color("#f4ead2"))
	t.set_color("font_hover_color", "EditContextMenu", GOLD_BRIGHT)
	t.set_color("font_disabled_color", "EditContextMenu", Color(0.957, 0.918, 0.824, 0.40))
	t.set_constant("v_separation", "EditContextMenu", 6)
	t.set_constant("item_start_padding", "EditContextMenu", 10)
	t.set_constant("item_end_padding", "EditContextMenu", 10)

	t.set_stylebox("panel", "PanelContainer", make_panel_style(PARCHMENT_BG, GOLD_MID, 10, 2, false))

	# Gilded dark-bronze HSlider with ship-helm wheel thumb (helm_thumb.png)
	var sl_track := StyleBoxFlat.new()
	sl_track.bg_color = Color("#7a5f32")
	sl_track.border_color = Color("#4d3716")
	sl_track.set_border_width_all(1)
	sl_track.set_corner_radius_all(4)
	sl_track.content_margin_top = 3
	sl_track.content_margin_bottom = 4
	var sl_empty := StyleBoxEmpty.new()
	var knob := make_helm_knob(24, false)
	var knob_hi := make_helm_knob(24, true)
	t.set_stylebox("slider", "HSlider", sl_track)
	t.set_stylebox("grabber_area", "HSlider", sl_empty)
	t.set_stylebox("grabber_area_highlight", "HSlider", sl_empty)
	t.set_icon("grabber", "HSlider", knob)
	t.set_icon("grabber_highlight", "HSlider", knob_hi)
	t.set_icon("grabber_disabled", "HSlider", knob)

	# TopbarSlider variation:354-380
	t.set_type_variation(&"TopbarSlider", &"HSlider")
	var tsl_track := StyleBoxFlat.new()
	tsl_track.bg_color = Color(0.949, 0.847, 0.608, 0.24)
	tsl_track.border_color = Color(0.839, 0.682, 0.376, 0.48)
	tsl_track.set_border_width_all(1)
	tsl_track.set_corner_radius_all(4)
	tsl_track.content_margin_top = 2
	tsl_track.content_margin_bottom = 2
	var t_knob := make_slider_knob(14, Color("#2c1d07"), false)
	var t_knob_hi := make_slider_knob(14, Color("#2c1d07"), true)
	t.set_stylebox("slider", "TopbarSlider", tsl_track)
	t.set_stylebox("grabber_area", "TopbarSlider", sl_empty)
	t.set_stylebox("grabber_area_highlight", "TopbarSlider", sl_empty)
	t.set_icon("grabber", "TopbarSlider", t_knob)
	t.set_icon("grabber_highlight", "TopbarSlider", t_knob_hi)
	t.set_icon("grabber_disabled", "TopbarSlider", t_knob)

static func _register_core_buttons(t: Theme, font_bold: Font, empty_focus: StyleBoxEmpty) -> void:
	# Native Theme Type Variations (Godot equivalent of CSS utility classes)
	t.set_type_variation(&"SkipButton", &"Button")
	var sk_n := make_button_style(Color(0.05, 0.08, 0.14, 0.65), Color(0.902, 0.776, 0.486, 0.50), 999)
	var sk_h := make_button_style(Color(0.10, 0.16, 0.27, 0.85), GOLD_BRIGHT, 999)
	sk_n.content_margin_left = 14; sk_n.content_margin_right = 14; sk_n.content_margin_top = 5; sk_n.content_margin_bottom = 5
	sk_h.content_margin_left = 14; sk_h.content_margin_right = 14; sk_h.content_margin_top = 5; sk_h.content_margin_bottom = 5
	var sk_p := sk_h
	t.set_stylebox("normal", "SkipButton", sk_n)
	t.set_stylebox("hover", "SkipButton", sk_h)
	t.set_stylebox("pressed", "SkipButton", sk_p)
	t.set_stylebox("hover_pressed", "SkipButton", sk_p)
	t.set_stylebox("focus", "SkipButton", empty_focus)
	t.set_color("font_color", "SkipButton", Color("#f4ead2"))
	t.set_color("font_hover_color", "SkipButton", Color("#fff5d8"))
	t.set_color("font_pressed_color", "SkipButton", Color("#fff5d8"))
	t.set_color("font_focus_color", "SkipButton", Color("#f4ead2"))
	t.set_font_size("font_size", "SkipButton", 13)

	var tb_n := make_button_style(Color(1, 1, 1, 0.05), GOLD_DIM, 5)
	var tb_h := make_button_style(Color(0.784, 0.635, 0.345, 0.18), GOLD_MID, 5)
	var tb_d := make_button_style(Color(1, 1, 1, 0.025), Color(0.784, 0.635, 0.345, 0.15), 5)
	for sb in [tb_n, tb_h, tb_d]:
		sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 4; sb.content_margin_bottom = 4
	_register_button(t, &"TopbarButton", null, 12, [PARCHMENT_BG, PARCHMENT_BG, Color(PARCHMENT_BG, 0.45)], tb_n, tb_h, tb_d)

	var tba_n := make_button_style(Color("#c8a258"), GOLD_BRIGHT, 5)
	var tba_h := make_button_style(Color("#e6c67c"), Color("#f3d796"), 5)
	var tba_d := make_button_style(Color(0.784, 0.635, 0.345, 0.45), Color(0.902, 0.776, 0.486, 0.45), 5)
	for sb in [tba_n, tba_h, tba_d]:
		sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 4; sb.content_margin_bottom = 4
	_register_button(t, &"TopbarButtonActive", font_bold, 12, ["1a1207", "1a1207", Color(0.102, 0.071, 0.027, 0.45)], tba_n, tba_h, tba_d)

	var tbe_n := make_button_style(Color(0.784, 0.635, 0.345, 0.22), GOLD_MID, 5)
	var tbe_h := make_button_style(Color(0.784, 0.635, 0.345, 0.34), GOLD_BRIGHT, 5)
	var tbe_d := make_button_style(Color(0.784, 0.635, 0.345, 0.10), Color(0.784, 0.635, 0.345, 0.25), 5)
	for sb in [tbe_n, tbe_h, tbe_d]:
		sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 4; sb.content_margin_bottom = 4
	_register_button(t, &"TopbarButtonExp", null, 12, [GOLD_BRIGHT, "fff2cf", Color(GOLD_BRIGHT, 0.45)], tbe_n, tbe_h, tbe_d)

	var ht_n := make_button_style(Color(1.0, 0.98, 0.925, 0.85), Color(0.604, 0.467, 0.220, 0.40), 0)
	var ht_h := make_button_style(Color("#f6e3b4"), Color("#b3873a"), 0)
	var ht_d := make_button_style(Color(0.95, 0.92, 0.85, 0.48), Color(0.604, 0.467, 0.220, 0.22), 0)
	for sb in [ht_n, ht_h, ht_d]:
		sb.content_margin_left = 8; sb.content_margin_right = 8; sb.content_margin_top = 2; sb.content_margin_bottom = 2
	_register_button(t, &"HudToggleButton", font_bold, 12, ["6b450c", "6b450c", Color(0.42, 0.27, 0.05, 0.45)], ht_n, ht_h, ht_d)

	t.set_type_variation(&"HudIconButton", &"Button")
	var hi_n := make_gradient_stylebox(Color("#1b3456"), Color("#0e1e36"), GOLD_MID, 6, 1.4, 14, 4, false, true, 18.0, 6.0, Color(0, 0, 0, 0.36))
	var hi_h := make_gradient_stylebox(Color("#244470"), Color("#142b4d"), GOLD_BRIGHT, 6, 1.4, 14, 4, false, true, 20.0, 8.0, Color(0, 0, 0, 0.42))
	var hi_p := hi_h
	var hi_d := make_button_style(Color("#12243d"), GOLD_MID, 6)
	t.set_stylebox("normal", "HudIconButton", hi_n)
	t.set_stylebox("hover", "HudIconButton", hi_h)
	t.set_stylebox("pressed", "HudIconButton", hi_p)
	t.set_stylebox("hover_pressed", "HudIconButton", hi_p)
	t.set_stylebox("focus", "HudIconButton", empty_focus)
	t.set_stylebox("disabled", "HudIconButton", hi_d)
	t.set_font("font", "HudIconButton", font_bold)
	t.set_font_size("font_size", "HudIconButton", 14)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		t.set_color(ck, "HudIconButton", HUD_CREAM_TEXT)

	t.set_type_variation(&"SeaCmdButton", &"Button")
	var sc_n := make_button_style(Color("#ead5a7"), Color("#b3873a"), 3)
	var sc_h := make_button_style(Color("#faf0d7"), Color("#d4a64a"), 3)
	var sc_p := sc_h
	# Pre-composited over dark navy bar (#0e182a)
	var sc_d := make_button_style(Color("#706b60"), Color("#564d3b"), 3)
	for sb in [sc_n, sc_h, sc_d]:
		sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 4; sb.content_margin_bottom = 4
	t.set_stylebox("normal", "SeaCmdButton", sc_n)
	t.set_stylebox("hover", "SeaCmdButton", sc_h)
	t.set_stylebox("pressed", "SeaCmdButton", sc_p)
	t.set_stylebox("hover_pressed", "SeaCmdButton", sc_p)
	t.set_stylebox("focus", "SeaCmdButton", empty_focus)
	t.set_stylebox("disabled", "SeaCmdButton", sc_d)
	t.set_font("font", "SeaCmdButton", font_bold)
	t.set_font_size("font_size", "SeaCmdButton", 13)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color"]:
		t.set_color(ck, "SeaCmdButton", Color("#2b1d0e"))
	t.set_color("font_disabled_color", "SeaCmdButton", Color("#241b11"))

	t.set_type_variation(&"SeaCmdButtonPrimary", &"SeaCmdButton")
	var scp_n := make_gradient_stylebox(Color("#dfb862"), Color("#b88d3a"), Color("#f6dc9b"), 3, 1, 10, 4, false, true)
	var scp_h := make_gradient_stylebox(Color("#f1d488"), Color("#cfa54d"), Color("#ffe7a8"), 3, 1, 10, 4, false, true)
	var scp_p := scp_h
	var scp_d := make_button_style(Color("#6a5c3c"), Color("#70664c"), 3)
	scp_d.content_margin_left = 10; scp_d.content_margin_right = 10; scp_d.content_margin_top = 4; scp_d.content_margin_bottom = 4
	t.set_stylebox("normal", "SeaCmdButtonPrimary", scp_n)
	t.set_stylebox("hover", "SeaCmdButtonPrimary", scp_h)
	t.set_stylebox("pressed", "SeaCmdButtonPrimary", scp_p)
	t.set_stylebox("hover_pressed", "SeaCmdButtonPrimary", scp_p)
	t.set_stylebox("focus", "SeaCmdButtonPrimary", empty_focus)
	t.set_stylebox("disabled", "SeaCmdButtonPrimary", scp_d)

	# Compact mobile sea command buttons matching vite 08_mobile_1.css (48x28, padding 0 4px, font 11.5px).
	t.set_type_variation(&"SeaCmdButtonMob", &"SeaCmdButton")
	var scm_n := make_button_style(Color("#ead5a7"), Color("#b3873a"), 3)
	var scm_h := make_button_style(Color("#faf0d7"), Color("#d4a64a"), 3)
	var scm_d := make_button_style(Color("#706b60"), Color("#564d3b"), 3)
	for sb in [scm_n, scm_h, scm_d]:
		sb.content_margin_left = 4; sb.content_margin_right = 4; sb.content_margin_top = 0; sb.content_margin_bottom = 0
	t.set_stylebox("normal", "SeaCmdButtonMob", scm_n)
	t.set_stylebox("hover", "SeaCmdButtonMob", scm_h)
	t.set_stylebox("pressed", "SeaCmdButtonMob", scm_h)
	t.set_stylebox("hover_pressed", "SeaCmdButtonMob", scm_h)
	t.set_stylebox("disabled", "SeaCmdButtonMob", scm_d)
	t.set_font_size("font_size", "SeaCmdButtonMob", 11)

	t.set_type_variation(&"SeaCmdButtonPrimaryMob", &"SeaCmdButtonPrimary")
	var scpm_n := make_gradient_stylebox(Color("#dfb862"), Color("#b88d3a"), Color("#f6dc9b"), 3, 1, 4, 0, false, true)
	var scpm_h := make_gradient_stylebox(Color("#f1d488"), Color("#cfa54d"), Color("#ffe7a8"), 3, 1, 4, 0, false, true)
	var scpm_d := make_button_style(Color("#6a5c3c"), Color("#70664c"), 3)
	scpm_d.content_margin_left = 4; scpm_d.content_margin_right = 4; scpm_d.content_margin_top = 0; scpm_d.content_margin_bottom = 0
	t.set_stylebox("normal", "SeaCmdButtonPrimaryMob", scpm_n)
	t.set_stylebox("hover", "SeaCmdButtonPrimaryMob", scpm_h)
	t.set_stylebox("pressed", "SeaCmdButtonPrimaryMob", scpm_h)
	t.set_stylebox("hover_pressed", "SeaCmdButtonPrimaryMob", scpm_h)
	t.set_stylebox("disabled", "SeaCmdButtonPrimaryMob", scpm_d)
	t.set_font_size("font_size", "SeaCmdButtonPrimaryMob", 11)

	t.set_type_variation(&"CloseIconButton", &"Button")
	var ci_n := StyleBoxEmpty.new()
	var ci_h := make_button_style(Color(0.24, 0.16, 0.09, 0.12), Color(0, 0, 0, 0), 4)
	ci_h.set_border_width_all(0)
	for sb in [ci_h]:
		sb.content_margin_left = 0; sb.content_margin_right = 0; sb.content_margin_top = 0; sb.content_margin_bottom = 0
	t.set_stylebox("normal", "CloseIconButton", ci_n)
	t.set_stylebox("hover", "CloseIconButton", ci_h)
	t.set_stylebox("pressed", "CloseIconButton", ci_h)
	t.set_stylebox("focus", "CloseIconButton", ci_n)
	t.set_color("font_color", "CloseIconButton", INK_MUTED)
	t.set_color("font_hover_color", "CloseIconButton", INK_DARK)
	t.set_font_size("font_size", "CloseIconButton", 14)

	# Sleek parchment-gold VScrollBar / HScrollBar:88-103 (exact 7px crisp flat grabber, never clipped)
	var sb_track := StyleBoxFlat.new()
	sb_track.bg_color = Color(0.91, 0.855, 0.72, 0.45)
	sb_track.set_corner_radius_all(4)
	sb_track.content_margin_left = 4; sb_track.content_margin_right = 4
	sb_track.content_margin_top = 4; sb_track.content_margin_bottom = 4
	var sb_grab := StyleBoxFlat.new()
	sb_grab.bg_color = Color(0.725, 0.569, 0.278, 0.86)
	sb_grab.border_color = Color(0.957, 0.918, 0.824, 0.55)
	sb_grab.set_border_width_all(1)
	sb_grab.set_corner_radius_all(4)
	sb_grab.content_margin_left = 3; sb_grab.content_margin_right = 3
	sb_grab.content_margin_top = 3; sb_grab.content_margin_bottom = 3
	var sb_grab_h := sb_grab.duplicate() as StyleBoxFlat
	sb_grab_h.bg_color = Color(0.812, 0.651, 0.337, 0.96)
	sb_grab_h.border_color = Color(0.957, 0.918, 0.824, 0.75)
	for cls in ["VScrollBar", "HScrollBar"]:
		t.set_stylebox("scroll", cls, sb_track)
		t.set_stylebox("grabber", cls, sb_grab)
		t.set_stylebox("grabber_highlight", cls, sb_grab_h)
		t.set_stylebox("grabber_pressed", cls, sb_grab_h)

# The three text colors are normal, hover and disabled. Pressed buttons
# keep their hover colors and can supply a separate pressed surface.
static func _register_button(
	t: Theme, key: StringName, font: Font, size: int, colors: Array,
	normal: StyleBox, hover: StyleBox, disabled: StyleBox, pressed: StyleBox = null
) -> void:
	t.set_type_variation(key, &"Button")
	if font != null:
		t.set_font("font", key, font)
	t.set_font_size("font_size", key, size)
	t.set_stylebox("normal", key, normal)
	t.set_stylebox("hover", key, hover)
	t.set_stylebox("pressed", key, pressed if pressed else hover)
	t.set_stylebox("hover_pressed", key, pressed if pressed else hover)
	t.set_stylebox("disabled", key, disabled if disabled else normal)
	t.set_stylebox("focus", key, t.get_stylebox("focus", "Button"))
	t.set_color("font_color", key, Color(colors[0]))
	t.set_color("font_focus_color", key, Color(colors[0]))
	for state in ["font_hover_color", "font_pressed_color", "font_hover_pressed_color"]:
		t.set_color(state, key, Color(colors[1]))
	t.set_color("font_disabled_color", key, Color(colors[2]))

static func _set_btn_variation(
	t: Theme,
	vname: StringName,
	bg_n: Color, bg_h: Color, bg_d: Color,
	bd_n: Color, bd_h: Color, bd_d: Color,
	fg: Color, fg_h: Color, fg_d: Color,
	rad: int, mx: int, my: int, fsize: int, fnt: Font,
	bw: int = 1, bw_left: int = -1,
	sh_n: Array = [], sh_h: Array = []
) -> void:
	var specs := [[bg_n, bd_n, sh_n], [bg_h, bd_h, sh_h], [bg_d, bd_d, []]]
	var sbs: Array[StyleBoxFlat] = []
	for sp in specs:
		var bc := sp[1] as Color
		# StyleBoxFlat only takes integer border_width; soften 1px alpha slightly to offset 1280x720 -> 1080p/2K scaling.
		if bw == 1 and bc.a > 0.01:
			bc = Color(bc.r, bc.g, bc.b, bc.a * 0.72)
		var sb := make_button_style(sp[0] as Color, bc, rad)
		sb.set_border_width_all(bw)
		if bw_left >= 0:
			sb.border_width_left = bw_left
		sb.content_margin_left = mx; sb.content_margin_right = mx
		sb.content_margin_top = my; sb.content_margin_bottom = my
		var sh: Array = sp[2]
		if sh.size() >= 3:
			apply_shadow(sb, float(sh[0]), float(sh[1]), sh[2] as Color)
		sbs.append(sb)
	_register_button(t, vname, fnt, fsize, [fg, fg_h, fg_d], sbs[0], sbs[1], sbs[2])

static func _set_panel_variation(
	t: Theme, vname: StringName, bg: Color, bd: Color, rad: int,
	mx: int, my: int, bw: int = 1, sh: Array = [],
	base_cls: StringName = &"PanelContainer"
) -> StyleBoxFlat:
	t.set_type_variation(vname, base_cls)
	var sb := StyleBoxFlat.new()
	sb.bg_color = bg
	sb.border_color = Color(bd.r, bd.g, bd.b, bd.a * 0.70) if (bw == 1 and bd.a > 0.01) else bd
	sb.set_border_width_all(bw)
	sb.set_corner_radius_all(rad)
	if rad >= 12:
		sb.corner_detail = 24 if rad >= 30 else 20
		sb.anti_aliasing = true
		sb.anti_aliasing_size = 1.25
	sb.content_margin_left = mx; sb.content_margin_right = mx
	sb.content_margin_top = my; sb.content_margin_bottom = my
	if sh.size() >= 3:
		apply_shadow(sb, float(sh[0]), float(sh[1]), sh[2] as Color)
	t.set_stylebox("panel", vname, sb)
	return sb

## CSS references: theme/{01,02,03}_base, 06_hud_3, 10_panels, 11_fleet.
## Scale the middle of the texture only. Corners, bevels and borders keep their
## thickness on long labels and on two-line rows.

static func _workbench_surface(stops: Array, edge: String, radius: int, mx: int, my: int, kind := "button", mid := 0.5) -> StyleBoxTexture:
	var key := [&"workbench", stops, edge, radius, mx, my, kind, mid]
	if _grad_sb_cache.has(key):
		return _grad_sb_cache[key]
	var offsets := [0.0, 1.0] if stops.size() == 2 else [0.0, mid, 1.0] if stops.size() == 3 else [0.0, mid, 0.88, 1.0]
	var gradient := ""
	for i in stops.size():
		var c := Color(stops[i])
		gradient += '<stop offset="%.2f" stop-color="#%s" stop-opacity="%.3f"/>' % [offsets[i], c.to_html(false), c.a]
	var border := Color(edge)
	var line_only := kind in ["row", "selected", "head"]
	var tab := kind in ["tab", "page"]
	var inner := ""
	var shadow := ""
	var y := 5 if kind == "pressed" else 4
	if kind in ["button", "step", "pressed", "lead"]:
		var depth := 1 if kind in ["pressed", "step"] else 2
		shadow = '<rect x="4" y="%d" width="64" height="32" rx="%d" fill="#241606" fill-opacity=".18"/>' % [y + depth, radius]
	if kind == "lead":
		inner = '<rect x="8.5" y="8.5" width="55" height="23" rx="1" fill="none" stroke="#b08a42" stroke-opacity=".42"/>'
	elif kind in ["input", "focus", "pressed"]:
		inner = '<path d="M6 %dh60" stroke="#442c0e" stroke-width="2" stroke-opacity="%s"/>' % [y + 2, ".35" if kind == "pressed" else ".14"]
		if kind == "focus":
			shadow = '<rect x="3" y="3" width="66" height="34" rx="3" fill="none" stroke="#c8a258" stroke-width="2" stroke-opacity=".34"/>'
	elif kind not in ["row", "selected", "tile_selected", "page"]:
		var a := ".18" if kind in ["tab", "head"] else ".45" if kind == "disabled" else ".86"
		inner = '<path d="M6 5.5h60" stroke="#fffbe8" stroke-opacity="%s"/>' % a
		if kind in ["button", "step"]:
			inner += '<path d="M6 34h60" stroke="#482a04" stroke-width="%d" stroke-opacity=".42"/>' % [2 if kind == "button" else 1]
	if line_only:
		inner += '<path d="M4 35.5h64" stroke="#%s" stroke-opacity="%.3f"/>' % [border.to_html(false), border.a]
	if kind == "page":
		inner += '<path d="M5 6h62" stroke="#f2d68a" stroke-width="2"/>'
	var shape := '<rect x="4" y="4" width="64" height="32" fill="url(#g)"/>' if line_only else (
		'<rect x="4.5" y="%.1f" width="63" height="%d" rx="%d" fill="url(#g)" stroke="#%s" stroke-opacity="%.3f"/>' % [y + 0.5, 35 if tab else 31, radius, border.to_html(false), border.a])
	if tab:
		shape = '<path d="M4.5 40V7.5Q4.5 4.5 7.5 4.5H64.5Q67.5 4.5 67.5 7.5V40" fill="url(#g)" stroke="#%s" stroke-opacity="%.3f"/>' % [border.to_html(false), border.a]
	# Flush rows have no transparent perimeter. At fractional scale a
	# transparent texel beside the gold fill would leave a pale seam.
	var bounds := 'width="64" height="32" viewBox="4 4 64 32"' if line_only else 'width="72" height="40"'
	var xml := '<svg xmlns="http://www.w3.org/2000/svg" %s><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">%s</linearGradient></defs>%s%s%s</svg>' % [bounds, gradient, shadow, shape, inner]
	var sb := StyleBoxTexture.new()
	sb.texture = DPITexture.create_from_string(xml, 1.0)
	sb.set_texture_margin_all(4 if line_only else (10 if kind == "lead" else 8))
	sb.set_expand_margin_all(0 if line_only else 4)
	if kind == "head":
		# Scroll clipping rounds the first row inward at half-pixel boundaries.
		sb.expand_margin_bottom = 0.5
	if tab:
		sb.texture_margin_bottom = 9
		sb.expand_margin_bottom = 0 if kind == "tab" else 2
	sb.content_margin_left = mx
	sb.content_margin_right = mx
	sb.content_margin_top = my
	sb.content_margin_bottom = my
	if line_only and kind != "head":
		sb.content_margin_left = 16
		sb.content_margin_right = 10
	_grad_sb_cache[key] = sb
	return sb

# Only the end caps use fixed horizontal margins. The gradient scales to the
# full height of the 5–9 px tracks, including very short progress values.
static func _bar_surface(top: String, mid: String, bottom: String, edge := "", horizontal := false) -> StyleBoxTexture:
	var border := 'stroke="#%s"' % edge if not edge.is_empty() else 'stroke="none"'
	var svg := '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="8"><defs><linearGradient id="g" x1="0" y1="0" x2="%d" y2="%d"><stop stop-color="#%s"/><stop offset="%s" stop-color="#%s"/><stop offset="1" stop-color="#%s"/></linearGradient></defs><rect x=".5" y=".5" width="19" height="7" rx="3.5" fill="url(#g)" %s/></svg>' % [int(horizontal), int(not horizontal), top, ".65" if horizontal else ".48", mid, bottom, border]
	var face := StyleBoxTexture.new()
	face.texture = DPITexture.create_from_string(svg, 1.0)
	face.texture_margin_left = 4
	face.texture_margin_right = 4
	face.content_margin_left = 0
	face.content_margin_right = 0
	return face

static func _register_workbench_controls(t: Theme, bold: Font, regular: Font) -> void:
	for small in [false, true]:
		var mx := 11 if small else 16
		var size := 12 if small else 13
		var suffix := "CompactButton" if small else "WorkbenchButton"
		var off := _workbench_surface(["eadbb6", "d4be88"], "8a662a8f", 3, mx, 0, "disabled")
		_register_button(t, suffix, bold, size, ["241506", "241506", "34220e9e"],
			_workbench_surface(["fdf4dc", "ebd196", "cfa858", "dfb96c"], "6b4812", 3, mx, 0, "button", 0.48),
			_workbench_surface(["fff9e8", "f3ddab", "dbb668", "e8c67c"], "543709", 3, mx, 0, "button", 0.48), off,
			_workbench_surface(["fff9e8", "f3ddab", "dbb668", "e8c67c"], "543709", 3, mx, 0, "pressed", 0.48))
		_register_button(t, "Primary" + suffix, bold, size, ["1c1004", "140a02", "2d1c0a8f"],
			_workbench_surface(["f8e19a", "e0ac46", "bc8321", "d09e3e"], "593807", 3, mx, 0, "button", 0.46),
			_workbench_surface(["fceab0", "e9b956", "c8902a", "dca949"], "4a2e04", 3, mx, 0, "button", 0.46),
			_workbench_surface(["dfca91", "c4a65e"], "8a662a99", 3, mx, 0, "disabled"),
			_workbench_surface(["fceab0", "e9b956", "c8902a", "dca949"], "4a2e04", 3, mx, 0, "pressed", 0.46))
		_register_button(t, "Danger" + suffix, bold, size, ["fff4ef", "fff4ef", "fff4efaa"],
			_workbench_surface(["ba3c30", "8f2118", "6e130c"], "c99d4a", 3, mx, 0, "button", 0.52),
			_workbench_surface(["cb473a", "a2291f", "7f1912"], "e4bd6d", 3, mx, 0, "button", 0.52),
			_workbench_surface(["ba3c3073", "6e130c73"], "c99d4a73", 3, mx, 0, "disabled"))
		_register_button(t, "Active" + suffix, bold, size, ["1a1207", "1a1207", "34220e9e"],
			_workbench_surface(["c8a258", "c8a258"], "e6c67c", 3, mx, 0, "plain"),
			_workbench_surface(["e6c67c", "e6c67c"], "f3d796", 3, mx, 0, "plain"), off)
		var tab := "CompactTabButton" if small else "TabButton"
		mx = 10 if small else 15
		_register_button(t, tab, bold, size, ["d6c59e", "e6c67c", "a89a7a"],
			_workbench_surface(["1b3252", "102138"], "c8a25880", 3, mx, 0, "tab"),
			_workbench_surface(["25436c", "152b48"], "c8a258", 3, mx, 0, "tab"),
			_workbench_surface(["34455d", "253449"], "8e7d5d", 3, mx, 0, "disabled"))
		var page := _workbench_surface(["f0d9ab", "f6e7c8"], "cba05a", 3, mx, 0, "page")
		_register_button(t, tab + "Active", bold, size, ["24190e", "24190e", "65523b"], page, page, page)
		var step := "CrewStep" if small else "AmountStep"
		var r := 2 if small else 4
		mx = 6 if small else 8
		var step_off := _workbench_surface(["dfd0aa", "c6af77"], "8a662a9e", r, mx, 0, "disabled")
		_register_button(t, step, bold, 12, ["2b1a09", "1c1004", "2b1a098a"],
			_workbench_surface(["f5e2b5", "dfc078", "c79a44"], "8a621c", r, mx, 0, "step", 0.54),
			_workbench_surface(["fbf0cf", "ecd296", "d6ac59"], "6b4910", r, mx, 0, "step", 0.54), step_off,
			_workbench_surface(["dfb870", "c89f4e"], "8a621c", r, mx, 0, "step"))
		_register_button(t, step + "Active", bold, 12, ["1b1004", "160c02", "2b1a098a"],
			_workbench_surface(["ecd082", "ce9c3f", "ad791f"], "754e0f", r, mx, 0, "step", 0.54),
			_workbench_surface(["f4de99", "dbab4c"], "754e0f", r, mx, 0, "step"), step_off)
	# The keyboard cursor in battle selects the primary face. Signals and
	# the sort menu share the compact button states.
	var variants := {
		"BattleCmdButton": "WorkbenchButton", "BattleCmdButtonSelected": "PrimaryWorkbenchButton",
		"BattleSigOk": "CompactButton", "BattleSigOn": "PrimaryCompactButton",
		"BattleSigDanger": "DangerCompactButton", "SortOptBtn": "CompactButton",
		"SortOptBtnActive": "PrimaryCompactButton",
	}
	for key in variants:
		var base: StringName = variants[key]
		t.set_type_variation(key, base)
		for state in t.get_stylebox_list(base):
			t.set_stylebox(state, key, t.get_stylebox(state, base))
	# Native dialogs use the same button faces, with vertical content padding
	# in place of the minimum height set by the workbench.
	var padded_faces := {}
	for key in ["Button", "MenuButton", "PrimaryButton", "DangerButton"]:
		var source := "WorkbenchButton" if key in ["Button", "MenuButton"] else str(key).replace("Button", "WorkbenchButton")
		if key in ["PrimaryButton", "DangerButton"]:
			t.set_type_variation(key, &"Button")
		t.set_font("font", key, bold)
		t.set_font_size("font_size", key, 13)
		for state in ["normal", "hover", "pressed", "hover_pressed", "focus", "disabled"]:
			var face := t.get_stylebox(state, source)
			if not padded_faces.has(face):
				var padded := face.duplicate() as StyleBox
				if state != "focus":
					padded.content_margin_top = 5
					padded.content_margin_bottom = 5
				padded_faces[face] = padded
			t.set_stylebox(state, key, padded_faces[face])
		for prop in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
			t.set_color(prop, key, t.get_color(prop, source))
	_register_button(t, &"ModalHeaderButton", bold, 13, ["1d1104", "1a1004", "34220e9e"],
		_workbench_surface(["f2d589", "d4a243", "b27d22"], "f0d797", 3, 12, 0, "button", 0.52),
		_workbench_surface(["ebd08c", "cda04c"], "fae4ad", 3, 12, 0),
		_workbench_surface(["dfca91", "c4a65e"], "8a662a99", 3, 12, 0, "disabled"))
	# The HUD frame itself is four pixels wide. Reserve space inside it as well.
	_reg_panel_sb(t, &"BattleCard", make_gilded_parchment_stylebox(16, 12, 4, false, 14.0, 5.0, 0.32))
	_reg_panel_sb(t, &"BattlePreview", make_gilded_parchment_stylebox(15, 12, 4, false, 14.0, 5.0, 0.32))
	var nation := _workbench_surface(["f4e8c8c7", "e5d3a8a3"], "9a77386b", 0, 4, 0, "head")
	var nation_hi := _workbench_surface(["efdcae", "e4c889"], "9a77386b", 0, 4, 0, "head")
	var nation_on := _workbench_surface(["f3dd9e", "dab05a", "c5963e"], "9a77386b", 0, 4, 0, "head", 0.55)
	_register_button(t, "OfficeNation", bold, 13, ["4a3418", "241608", "65523b"], nation, nation_hi, nation)
	_register_button(t, "OfficeNationActive", bold, 13, ["241406", "241406", "65523b"], nation_on, nation_on, nation)
	for odd in [false, true]:
		var row := _set_panel_variation(t, "CrewRowOdd" if odd else "CrewRowEven", Color("#ebdab4", 0.26) if odd else Color("#fffbf0", 0.44), Color("#9a7738", 0.24), 0, 12, 8, 0)
		row.border_width_bottom = 1
	_set_panel_variation(t, "DockColumn", Color("#fffcf4", 0.62), Color("#ad8842"), 2, 0, 0, 1)
	_register_button(t, "SupplyStep", bold, 12, ["2b1a09", "2b1a09", "3d28178a"],
		_workbench_surface(["faf0d4", "ead299", "d6b264"], "7c5617", 2, 7, 0, "step", 0.54),
		_workbench_surface(["fbf0cf", "ecd296", "d6ac59"], "6b4910", 2, 7, 0, "step", 0.54),
		_workbench_surface(["ebe0c4", "d8c69a"], "8a662a73", 2, 7, 0, "disabled"))
	var chip_off := _workbench_surface(["faf0d488", "ead4a088"], "9c793888", 2, 12, 0, "disabled")
	_register_button(t, "ChipButton", bold, 13, ["2b1a09", "2b1a09", "65523b99"],
		_workbench_surface(["faf0d4", "ead4a0"], "9c7938", 2, 12, 0, "step"),
		_workbench_surface(["fdf5df", "f1dfb2"], "7d5918", 2, 12, 0, "step"), chip_off)
	for key in ["ChipButtonActive", "NavyChipButtonActive"]:
		_register_button(t, key, bold, 13, ["f6e3ae", "fff2cc", "65523b99"],
			_workbench_surface(["1d395e", "10243f"], "c8a258", 2, 12, 0, "step"),
			_workbench_surface(["264875", "152d4e"], "e6c67c", 2, 12, 0, "step"), chip_off)
	# Shop tiles are bordered rectangles. Only ledger rows use the left pointer.
	var tile := _workbench_surface(["fffcf4b8", "fffcf4b8"], "9a773857", 2, 0, 0, "plain")
	var tile_alt := _workbench_surface(["f6ecd48f", "f6ecd48f"], "9a773857", 2, 0, 0, "plain")
	var tile_hi := _workbench_surface(["faecc6d9", "e8ce92c7"], "9a773857", 2, 0, 0, "plain")
	var tile_sel := _workbench_surface(["f3d991", "dab052", "c09130"], "825610", 2, 0, 0, "tile_selected")
	_register_button(t, "ShopTile", bold, 13, ["24190e", "24190e", "65523b"], tile, tile_hi, tile)
	t.set_stylebox("even", "ShopTile", tile_alt)
	_register_button(t, "ShopTileSelected", bold, 13, ["211306", "211306", "65523b"], tile_sel, tile_sel, tile_sel)
	_set_panel_variation(t, "ShopEmpty", Color("#e8d9b8", 0.22), Color("#9a7738", 0.2), 2, 0, 0, 1)
	_set_panel_variation(t, "FlagshipPill", Color("#a9382b"), Color("#d77265"), 2, 6, 0, 1)
	_set_panel_variation(t, "AccountValue", Color("#fffcf2", 0.82), Color("#ad8842"), 2, 11, 7, 1)
	_set_panel_variation(t, "SelectedRowPill", Color("#fff9e8", 0.88), Color("#8f6218"), 2, 7, 0, 1)
	for pill in ["PillDefault", "PillGold", "PillOk", "PillErr", "SelectedRowPill"]:
		var mini_pill := t.get_stylebox("panel", pill).duplicate() as StyleBoxFlat
		mini_pill.content_margin_left = 6
		mini_pill.content_margin_right = 6
		mini_pill.content_margin_top = 0
		mini_pill.content_margin_bottom = 0
		_reg_panel_sb(t, "Shop" + pill, mini_pill)
	var base := _workbench_surface(["fffbf070", "fffbf070"], "9a773838", 0, 0, 5, "row")
	var even := _workbench_surface(["ebdab442", "ebdab442"], "9a773838", 0, 0, 5, "row")
	var hover := _workbench_surface(["faecc6d9", "e8ce92c7"], "9a773838", 0, 0, 5, "row")
	var gold := _workbench_surface(["f3d991", "dab052", "c09130"], "825812", 0, 0, 5, "selected")
	_register_button(t, "RowCard", regular, 13, ["24190e", "24190e", "24190e"], base, hover, base)
	t.set_stylebox("even", "RowCard", even)
	_register_button(t, "RowCardSelected", bold, 13, ["1d1004", "1d1004", "1d1004"], gold, gold, gold)
	for key in ["LineEdit", "TextEdit", "AmountInput", "SmallNumber"]:
		var field: bool = key in ["LineEdit", "TextEdit"]
		if field:
			t.set_font_size("font_size", key, 14)
			t.set_color("font_color", key, INK_DARK)
			t.set_color("font_placeholder_color", key, Color(0.396, 0.322, 0.231, 0.68))
			t.set_color("font_selected_color", key, Color("#fffdf6"))
			t.set_color("selection_color", key, Color("#9e6f1e"))
			t.set_color("caret_color", key, INK_DARK)
		else:
			t.set_type_variation(key, "LineEdit")
		var x := 11 if field else 10 if key == "AmountInput" else 6
		var y := 5 if field else 0
		var fill := ["f0e2c2e0", "fcf5e3f0", "fffbf0f5"]
		t.set_font("font", key, bold)
		t.set_stylebox("normal", key, _workbench_surface(fill, "9a77388f", 2, x, y, "input", 0.44))
		t.set_stylebox("hover", key, _workbench_surface(fill, "9a722ad1", 2, x, y, "input", 0.44))
		t.set_stylebox("focus", key, _workbench_surface(["f6ecd2f2", "fffcf2fa"], "9e6f1e", 2, x, y, "focus"))
		t.set_stylebox("read_only", key, _workbench_surface(["ebdfc49e", "ebdfc49e"], "9a773850", 2, x, y, "disabled"))
	for key in ["LeadSpeech", "TabStrip", "PanelBoxHead", "PanelBoxHeadInset", "ModalHeader"]:
		t.set_type_variation(key, "PanelContainer")
	t.set_stylebox("panel", "LeadSpeech", _workbench_surface(["fffcf4f5", "f8efd9f0"], "9e7732", 2, 19, 11, "lead"))
	var strip := _workbench_surface(["0d1d33", "132844"], "c8a258", 0, 18, 0, "head")
	strip.content_margin_top = 5
	strip.content_margin_bottom = 1
	t.set_stylebox("panel", "TabStrip", strip)
	t.set_stylebox("panel", "PanelBoxHead", _workbench_surface(["1d3e68", "102542", "0a182c"], "c49b49", 0, 11, 0, "head", 0.52))
	t.set_stylebox("panel", "PanelBoxHeadInset", _workbench_surface(["f5e9c8e6", "e2cc9ab8"], "b58d42", 0, 11, 0, "head"))
	t.set_stylebox("panel", "ModalHeader", _workbench_surface(["1a3559", "10233e", "091628"], "c69d4c", 0, 21, 7, "head", 0.54))
	t.set_type_variation("CrewBar", "ProgressBar")
	t.set_stylebox("background", "CrewBar", t.get_stylebox("background", "Uw2BarGreen"))
	t.set_stylebox("fill", "CrewBar", _bar_surface("2b6f8f", "589eb8", "c7a24e", "", true))

static func _register_unified_buttons(t: Theme, font_bold: Font, font_reg: Font, empty_focus: StyleBoxEmpty) -> void:
	var ink_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)

	_set_btn_variation(t, &"SortTabButton",
		Color("#f4e8ce"), Color("#ebd9b3"), Color(0.95, 0.92, 0.85, 0.45),
		Color("#cdb78a"), GOLD_MID, Color(0.604, 0.467, 0.220, 0.25),
		INK_DARK, INK_DARK, ink_dis, 6, 10, 4, 12, font_reg)
	_set_btn_variation(t, &"SortTabButtonActive",
		Color("#1d3354"), Color("#243f66"), Color(0.11, 0.20, 0.33, 0.45),
		Color("#d4af5a"), GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.30),
		Color("#fff3cf"), Color("#fff3cf"), ink_dis, 6, 10, 4, 12, font_bold)

	# Settings Navigation Button (split active/inactive variations so clicking/holding never hides icons or flashes wrong colors)
	t.set_type_variation(&"SettingsNavButton", &"Button")
	var sn_n := StyleBoxFlat.new()
	sn_n.bg_color = Color(0, 0, 0, 0); sn_n.border_color = Color(0, 0, 0, 0); sn_n.set_border_width_all(1); sn_n.set_corner_radius_all(2)
	sn_n.content_margin_left = 12; sn_n.content_margin_right = 10; sn_n.content_margin_top = 8; sn_n.content_margin_bottom = 8
	var sn_h := sn_n.duplicate(); sn_h.bg_color = Color(0.784, 0.635, 0.345, 0.18)
	var sn_dn := sn_h
	t.set_stylebox("normal", "SettingsNavButton", sn_n)
	t.set_stylebox("hover", "SettingsNavButton", sn_h)
	t.set_stylebox("pressed", "SettingsNavButton", sn_dn)
	t.set_stylebox("hover_pressed", "SettingsNavButton", sn_dn)
	t.set_stylebox("focus", "SettingsNavButton", empty_focus)
	t.set_font("font", "SettingsNavButton", font_bold)
	t.set_font_size("font_size", "SettingsNavButton", 13)
	t.set_color("font_color", "SettingsNavButton", INK_MUTED)
	t.set_color("font_hover_color", "SettingsNavButton", INK_DARK)
	t.set_color("font_pressed_color", "SettingsNavButton", INK_DARK)
	t.set_color("font_hover_pressed_color", "SettingsNavButton", INK_DARK)
	t.set_color("font_focus_color", "SettingsNavButton", INK_MUTED)

	t.set_type_variation(&"SettingsNavButtonActive", &"Button")
	var sna_n := make_gradient_stylebox(Color("#1b3152"), Color("#11213a"), Color(0.831, 0.659, 0.337, 0.55), 2, 0.72, 12, 8, false, false, 6.0, 2.0, Color(0.06, 0.11, 0.19, 0.18))
	var sna_h := make_gradient_stylebox(Color("#213b62"), Color("#152946"), Color(0.886, 0.729, 0.439, 0.65), 2, 0.72, 12, 8, false, false, 6.0, 2.0, Color(0.06, 0.11, 0.19, 0.22))
	t.set_stylebox("normal", "SettingsNavButtonActive", sna_n)
	t.set_stylebox("hover", "SettingsNavButtonActive", sna_h)
	t.set_stylebox("pressed", "SettingsNavButtonActive", sna_n)
	t.set_stylebox("hover_pressed", "SettingsNavButtonActive", sna_h)
	t.set_stylebox("focus", "SettingsNavButtonActive", empty_focus)
	t.set_font("font", "SettingsNavButtonActive", font_bold)
	t.set_font_size("font_size", "SettingsNavButtonActive", 13)
	t.set_color("font_color", "SettingsNavButtonActive", Color("#f9e8bc"))
	t.set_color("font_hover_color", "SettingsNavButtonActive", Color("#fff2cc"))
	t.set_color("font_pressed_color", "SettingsNavButtonActive", Color("#f9e8bc"))
	t.set_color("font_hover_pressed_color", "SettingsNavButtonActive", Color("#fff2cc"))
	t.set_color("font_focus_color", "SettingsNavButtonActive", Color("#f9e8bc"))

	# Mobile Touch Assist Pills & D-Pad
	_set_btn_variation(t, &"TouchPill",
		Color(0.035, 0.075, 0.133, 0.84), Color(0.078, 0.141, 0.235, 0.92), Color(0.035, 0.075, 0.133, 0.45),
		Color(0.784, 0.635, 0.345, 0.52), GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		PARCHMENT_BG, PARCHMENT_BG, Color(PARCHMENT_BG.r, PARCHMENT_BG.g, PARCHMENT_BG.b, 0.45), 999, 11, 5, 12, font_bold)
	_set_btn_variation(t, &"TouchPillActive",
		Color(0.784, 0.635, 0.345, 0.34), Color(0.784, 0.635, 0.345, 0.40), Color(0.784, 0.635, 0.345, 0.18),
		GOLD_BRIGHT, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		GOLD_BRIGHT, GOLD_BRIGHT, Color(GOLD_BRIGHT.r, GOLD_BRIGHT.g, GOLD_BRIGHT.b, 0.45), 999, 11, 5, 12, font_bold)
	_set_btn_variation(t, &"TouchDpadBtn",
		Color(0.035, 0.075, 0.133, 0.72), Color(0.078, 0.141, 0.235, 0.84), Color(0.035, 0.075, 0.133, 0.40),
		Color(0.784, 0.635, 0.345, 0.62), GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		GOLD_BRIGHT, GOLD_BRIGHT, Color(GOLD_BRIGHT.r, GOLD_BRIGHT.g, GOLD_BRIGHT.b, 0.40), 10, 0, 0, 18, font_bold)
	_set_btn_variation(t, &"TouchDpadBtnActive",
		Color(0.784, 0.635, 0.345, 0.45), Color(0.784, 0.635, 0.345, 0.45), Color(0.784, 0.635, 0.345, 0.20),
		GOLD_BRIGHT, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		GOLD_BRIGHT, GOLD_BRIGHT, Color(GOLD_BRIGHT.r, GOLD_BRIGHT.g, GOLD_BRIGHT.b, 0.40), 10, 0, 0, 18, font_bold)
	# World HUD Buttons (TL Hero Card, Bottom-Right Command Buttons, 4x3 Port Buildings)
	t.set_type_variation(&"HudCardButton", &"Button")
	t.set_stylebox("normal", "HudCardButton", make_gilded_parchment_stylebox(4, 4, 4, false, 24.0, 8.0, 0.44))
	var hcb_h := make_gilded_parchment_stylebox(4, 4, 4, true, 26.0, 10.0, 0.50)
	t.set_stylebox("hover", "HudCardButton", hcb_h)
	t.set_stylebox("pressed", "HudCardButton", hcb_h)
	t.set_stylebox("hover_pressed", "HudCardButton", hcb_h)
	t.set_stylebox("focus", "HudCardButton", empty_focus)
	t.set_stylebox("disabled", "HudCardButton", t.get_stylebox("normal", "HudCardButton"))
	t.set_font("font", "HudCardButton", font_bold)
	t.set_font_size("font_size", "HudCardButton", 14)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		t.set_color(ck, "HudCardButton", INK_DARK)

	t.set_type_variation(&"HudCmdButton", &"Button")
	t.set_stylebox("normal", "HudCmdButton", make_gradient_stylebox(Color("#1b3456"), Color("#0e1e36"), GOLD_MID, 6, 1.4, 14, 4, false, true, 18.0, 6.0, Color(0, 0, 0, 0.36)))
	var hcmd_h := make_gradient_stylebox(Color("#244470"), Color("#142b4d"), GOLD_BRIGHT, 6, 1.4, 14, 4, false, true, 22.0, 8.0, Color(0, 0, 0, 0.42))
	t.set_stylebox("hover", "HudCmdButton", hcmd_h)
	t.set_stylebox("pressed", "HudCmdButton", hcmd_h)
	t.set_stylebox("hover_pressed", "HudCmdButton", hcmd_h)
	t.set_stylebox("focus", "HudCmdButton", empty_focus)
	t.set_stylebox("disabled", "HudCmdButton", make_gradient_stylebox(Color(0.106, 0.204, 0.337, 0.55), Color(0.055, 0.118, 0.212, 0.55), Color(0.784, 0.635, 0.345, 0.40), 6, 1.2, 14, 4))
	t.set_font("font", "HudCmdButton", font_bold)
	t.set_font_size("font_size", "HudCmdButton", 15)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color"]:
		t.set_color(ck, "HudCmdButton", HUD_CREAM_TEXT)
	t.set_color("font_disabled_color", "HudCmdButton", Color(HUD_CREAM_TEXT.r, HUD_CREAM_TEXT.g, HUD_CREAM_TEXT.b, 0.48))

	_set_btn_variation(t, &"HudPortBtn",
		Color(1, 0.988, 0.957, 0.90), Color("#f6e3b4"), Color(0.97, 0.95, 0.90, 0.72),
		Color(0.604, 0.467, 0.220, 0.45), Color("#b3873a"), Color(0.604, 0.467, 0.220, 0.28),
		INK_DARK, INK_DARK, Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.55), 0, 2, 4, 12, font_bold)
	# Absent port building button .uw2-pm-btn.absent (1px dashed border)
	t.set_type_variation(&"HudPortBtnAbsent", &"Button")
	var absent_svg := '<svg xmlns="http://www.w3.org/2000/svg" width="84" height="52" viewBox="0 0 84 52"><rect x="0.5" y="0.5" width="83" height="51" rx="0" fill="#f5eee0" fill-opacity="0.45" stroke="#9a7738" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="4 3"/></svg>'
	var absent_sb := StyleBoxTexture.new()
	absent_sb.texture = DPITexture.create_from_string(absent_svg, 1.0)
	absent_sb.texture_margin_left = 10; absent_sb.texture_margin_right = 10
	absent_sb.texture_margin_top = 10; absent_sb.texture_margin_bottom = 10
	absent_sb.content_margin_left = 2; absent_sb.content_margin_right = 2
	absent_sb.content_margin_top = 4; absent_sb.content_margin_bottom = 4
	absent_sb.axis_stretch_horizontal = StyleBoxTexture.AXIS_STRETCH_MODE_TILE
	absent_sb.axis_stretch_vertical = StyleBoxTexture.AXIS_STRETCH_MODE_TILE
	for sk in ["normal", "hover", "pressed", "hover_pressed", "disabled"]:
		t.set_stylebox(sk, "HudPortBtnAbsent", absent_sb)
	t.set_stylebox("focus", "HudPortBtnAbsent", empty_focus)
	t.set_font("font", "HudPortBtnAbsent", font_bold)
	t.set_font_size("font_size", "HudPortBtnAbsent", 12)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		t.set_color(ck, "HudPortBtnAbsent", Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.55))
	# Compact gilded action buttons inside dark-navy / crimson top-left status chips
	_set_btn_variation(t, &"StatusPillAct",
		Color(0.784, 0.635, 0.345, 0.22), Color(0.784, 0.635, 0.345, 0.38), Color(0.784, 0.635, 0.345, 0.10),
		Color(0.839, 0.682, 0.376, 0.72), GOLD_BRIGHT, Color(0.839, 0.682, 0.376, 0.30),
		Color("#f3e6c8"), Color("#fff6dc"), Color(0.95, 0.90, 0.78, 0.45), 2, 7, 0, 11, font_bold)
	_set_btn_variation(t, &"StatusPillActDanger",
		Color(0.88, 0.42, 0.34, 0.24), Color(0.88, 0.42, 0.34, 0.44), Color(0.88, 0.42, 0.34, 0.10),
		Color(0.92, 0.56, 0.46, 0.78), Color("#f49988"), Color(0.92, 0.56, 0.46, 0.30),
		Color("#fff0ea"), Color("#ffffff"), Color(1.0, 0.94, 0.92, 0.45), 2, 7, 0, 11, font_bold)

static func _register_unified_panels_and_pills(t: Theme, font_bold: Font, font_reg: Font) -> void:
	var ink_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)
	# Unified Panels, Modals, Cards, Boxes, Badges, Map Frames
	t.set_type_variation(&"ModalPanel", &"PanelContainer")
	t.set_stylebox("panel", "ModalPanel", make_gilded_parchment_stylebox(6, 6, 6, false, 36.0, 14.0, 0.62))
	var hsub_sb := _set_panel_variation(t, &"HudSubHeader", Color("#152844"), Color("#b89143"), 0, 11, 6, 0)
	hsub_sb.border_width_bottom = 2
	# Web-parity .uw2-panel-box / .uw2-panel-head flush framed containers
	_set_panel_variation(t, &"PanelBox", Color("#fbf4e2", 0.95), PANEL_EDGE, 2, 1, 1, PANEL_BORDER)
	_set_panel_variation(t, &"PanelBoxInset", Color("#fcf6e7", 0.96), PANEL_EDGE, 2, 1, 1, PANEL_BORDER)
	var flb_sb := _set_panel_variation(t, &"FleetLeftBottom", Color("#122744"), Color("#b58d42"), 0, 8, 5, 0)
	flb_sb.border_width_top = 2
	var shdr_sb := _set_panel_variation(t, &"SubHdrBar", Color("#e6d2a4", 0.85), Color("#9a7738", 0.55), 0, 11, 4, 0)
	shdr_sb.border_width_bottom = 1
	_set_panel_variation(t, &"CargoRowCard", Color(1.0, 0.992, 0.965, 0.64), Color(0.604, 0.467, 0.220, 0.20), 4, 8, 4, 1)
	_set_panel_variation(t, &"DataTableBox", Color("#fbf4e2", 0.94), PANEL_EDGE, 2, 0, 0, PANEL_BORDER)
	_set_panel_variation(t, &"DataTableFlush", Color.TRANSPARENT, Color.TRANSPARENT, 0, 0, 0, 0)
	var dth_sb := _set_panel_variation(t, &"DataTableHead", Color("#152c4e"), Color("#c49b49"), 0, 10, 5, 0)
	dth_sb.border_width_bottom = 2
	var dtre_sb := _set_panel_variation(t, &"DataTableRowEven", Color("#fcf7ea", 0.90), Color("#9a7738", 0.24), 0, 10, 5, 0)
	dtre_sb.border_width_bottom = 1
	var dtro_sb := _set_panel_variation(t, &"DataTableRowOdd", Color("#f2e6c8", 0.86), Color("#9a7738", 0.24), 0, 10, 5, 0)
	dtro_sb.border_width_bottom = 1
	var mb_sb := _set_panel_variation(t, &"ModalBanner", Color(0.24, 0.16, 0.09, 0.08), Color(0.24, 0.16, 0.09, 0.16), 0, 18, 8, 0)
	mb_sb.border_width_bottom = 1
	var mf_sb := _set_panel_variation(t, &"ModalFooter", Color(0.24, 0.16, 0.09, 0.08), Color(0.24, 0.16, 0.09, 0.16), 0, 18, 10, 0)
	mf_sb.border_width_top = 1
	var tb_sb := _set_panel_variation(t, &"TopbarBg", NAVY_BAR, GOLD_DIM, 0, 14, 0, 0, [10.0, 2.0, Color(0, 0, 0, 0.45)])
	tb_sb.border_width_bottom = 1
	_set_panel_variation(t, &"PauseBadge", Color(0.05, 0.11, 0.20, 0.88), GOLD_MID, 999, 14, 4, 1, [12.0, 4.0, Color(0, 0, 0, 0.35)])
	for compact in [false, true]:
		var key := "ActionBoxCompact" if compact else "ActionBox"
		_set_panel_variation(t, key, Color("#fef9ec", 0.94), PANEL_EDGE, 2, 12, 8 if compact else 10, PANEL_BORDER)
		var action := _set_panel_variation(t, "DenseActionBar" if compact else "PanelActionBar", Color.TRANSPARENT, Color("#9a7738", 0.25), 0, 10 if compact else 11, 7 if compact else 8, 0)
		action.border_width_top = 1
		action.content_margin_top = 8 if compact else 9
	_set_panel_variation(t, &"ActionBoxFlush", Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 2, 2, 0)
	var ph_dis := make_button_style(Color(1.0, 1.0, 1.0, 0.06), Color(0.784, 0.635, 0.345, 0.28), 3)
	ph_dis.content_margin_left = 10; ph_dis.content_margin_right = 10
	ph_dis.content_margin_top = 0; ph_dis.content_margin_bottom = 0
	_register_button(t, &"PanelHeadBtn", font_bold, 12, ["1d1104", "1a1004", Color(PARCHMENT_BG, 0.52)],
		_workbench_surface(["f2d589", "d4a243", "b27d22"], "f0d797", 3, 10, 0, "button", 0.52),
		_workbench_surface(["fceab0", "e9b956", "c8902a", "dca949"], "fae4ad", 3, 10, 0, "button", 0.46),
		ph_dis,
		_workbench_surface(["fceab0", "e9b956", "c8902a", "dca949"], "fae4ad", 3, 10, 0, "pressed", 0.46))
	_set_panel_variation(t, &"EquipSlot", Color(1.0, 0.988, 0.957, 0.72), Color(0.604, 0.467, 0.220, 0.36), 2, 10, 6, 1)
	_set_panel_variation(t, &"EquipSlotFilled", Color(0.969, 0.910, 0.761, 0.90), GOLD_MID, 2, 10, 6, 1)
	_set_panel_variation(t, &"EmptyDashedBox", Color("#eedfbf", 0.32), Color.TRANSPARENT, 2, 14, 18, 0)
	t.set_type_variation(&"HudCardCompact", &"PanelContainer")
	t.set_stylebox("panel", "HudCardCompact", make_gilded_parchment_stylebox(11, 10, 4, false, 22.0, 8.0, 0.44))
	t.set_type_variation(&"HudCardCompactMob", &"PanelContainer")
	t.set_stylebox("panel", "HudCardCompactMob", make_gilded_parchment_stylebox(7, 4, 4, false, 14.0, 4.0, 0.38))
	_set_panel_variation(t, &"HudCompassCard", Color("#102138", 0.94), GOLD_MID, 999, 2, 2, 2, [24.0, 8.0, Color(0, 0, 0, 0.40)])
	_set_panel_variation(t, &"HudDialCircle", Color(1.0, 0.985, 0.935, 0.95), Color("#b3873a"), 13, 0, 0, 1)
	_set_panel_variation(t, &"SeaBadgeNight", Color("#1d2b45"), Color(0.831, 0.651, 0.290, 0.72), 8, 3, 0, 1, [6.0, 2.0, Color(0, 0, 0, 0.35)])
	_set_panel_variation(t, &"SeaBadgeOk", SUCCESS_GREEN, Color("#9be0b5"), 8, 3, 0, 1, [6.0, 2.0, Color(0, 0, 0, 0.35)])
	_set_btn_variation(t, &"SeaCtxButton",
		Color("#cfa64e"), Color("#e7c981"), Color(0.812, 0.651, 0.306, 0.42),
		Color("#ffe399"), Color("#fff2be"), Color(1.0, 0.890, 0.600, 0.35),
		Color("#1f1407"), Color("#1f1407"), Color(0.122, 0.078, 0.027, 0.45), 7, 10, 4, 13, font_bold, 1, -1,
		[14.0, 0.0, Color(0.953, 0.812, 0.471, 0.55)], [18.0, 0.0, Color(0.953, 0.812, 0.471, 0.72)])
	_set_btn_variation(t, &"SeaCtxButtonMob",
		Color("#cfa64e"), Color("#e7c981"), Color(0.812, 0.651, 0.306, 0.42),
		Color("#ffe399"), Color("#fff2be"), Color(1.0, 0.890, 0.600, 0.35),
		Color("#1f1407"), Color("#1f1407"), Color(0.122, 0.078, 0.027, 0.45), 4, 8, 0, 11, font_bold, 1, -1,
		[10.0, 0.0, Color(0.953, 0.812, 0.471, 0.48)], [12.0, 0.0, Color(0.953, 0.812, 0.471, 0.64)])
	_set_panel_variation(t, &"SettingsSection", Color(1.0, 0.988, 0.949, 0.72), Color(0.604, 0.467, 0.220, 0.28), 6, 14, 12, 1, [3.0, 1.0, Color(0.361, 0.259, 0.110, 0.06)])
	_set_btn_variation(t, &"TutListItem",
		Color(1.0, 0.988, 0.957, 0.72), Color(0.949, 0.878, 0.706, 0.85), Color(0.95, 0.92, 0.85, 0.42),
		Color(0.549, 0.424, 0.204, 0.32), GOLD_MID, Color(0.549, 0.424, 0.204, 0.16),
		INK_DARK, INK_DARK, ink_dis, 0, 12, 8, 13, font_bold)
	_set_btn_variation(t, &"TutListItemActive",
		Color("#142847"), Color("#1b355c"), Color(0.08, 0.16, 0.28, 0.55),
		GOLD_MID, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.35),
		Color("#f6e7c4"), Color("#fff2d4"), Color(0.965, 0.906, 0.769, 0.55), 0, 12, 8, 13, font_bold)
	var sr_sb := _set_panel_variation(t, &"SettingsRail", Color(0.910, 0.851, 0.729, 0.65), Color(0.541, 0.400, 0.165, 0.24), 0, 10, 14, 0)
	sr_sb.border_width_right = 1; sr_sb.corner_radius_bottom_left = 8
	var str_sb := _set_panel_variation(t, &"SettingsTopRail", Color(0.910, 0.855, 0.725, 0.92), Color(0.604, 0.467, 0.220, 0.30), 0, 10, 8, 0)
	str_sb.border_width_bottom = 1
	var speech := _set_panel_variation(t, &"SpeechBox", Color("#f2e5c6", 0.42), Color("#a88038", 0.42), 2, 10, 6, 1)
	speech.border_width_left = 3
	_set_panel_variation(t, &"WarnSpeechBox", Color(0.722, 0.239, 0.239, 0.10), Color(0.722, 0.239, 0.239, 0.38), 2, 10, 6, 1)
	_set_panel_variation(t, &"MiniKpiCard", Color(0.24, 0.16, 0.09, 0.04), Color(0.604, 0.467, 0.220, 0.16), 2, 8, 6, 1)
	t.set_type_variation(&"HudCard", &"PanelContainer")
	t.set_stylebox("panel", "HudCard", make_gilded_parchment_stylebox(4, 4, 4, false, 24.0, 8.0, 0.44))
	_set_panel_variation(t, &"HudWrapPlain", Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 0, 0, 0)
	_set_panel_variation(t, &"HudCardFlush", Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 0, 0, 0)
	var hpm_f := _set_panel_variation(t, &"HudPmFlush", Color(0, 0, 0, 0), Color(0.604, 0.467, 0.220, 0.36), 0, 11, 8, 0)
	hpm_f.border_width_top = 1; hpm_f.content_margin_bottom = 10
	_set_panel_variation(t, &"HudCardDark", NAVY_BAR, GOLD_MID, 8, 8, 6, 1, [16.0, 6.0, Color(0, 0, 0, 0.38)])
	_set_panel_variation(t, &"HudCardDarkMob", NAVY_BAR, GOLD_MID, 6, 5, 4, 1, [8.0, 3.0, Color(0, 0, 0, 0.34)])
	_set_panel_variation(t, &"ToastCard", NAVY_BAR, GOLD_MID, 0, 18, 7, 1, [18.0, 6.0, Color(0, 0, 0, 0.40)])
	_set_panel_variation(t, &"TitleCardPanel", Color(0.031, 0.059, 0.110, 0.76), Color(0.831, 0.686, 0.373, 0.55), 14, 46, 26, 1, [24.0, 8.0, Color(0, 0, 0, 0.40)])
	t.set_type_variation(&"DialogCard", &"PanelContainer")
	t.set_stylebox("panel", "DialogCard", make_gilded_parchment_stylebox(20, 14, 5, false, 26.0, 8.0, 0.52))
	_set_panel_variation(t, &"DarkMapFrame", Color("#0a1b32"), GOLD_MID, 6, 0, 0, 1)
	_set_panel_variation(t, &"StepperBox", Color.TRANSPARENT, Color.TRANSPARENT, 0, 0, 0, 0)
	_set_panel_variation(t, &"SegGroupBox", Color(0.925, 0.878, 0.776, 0.65), Color(0.541, 0.400, 0.165, 0.45), 6, 1, 1, 1)

	# Styled parchment-navy TooltipPanel / TooltipLabel (replaces default grey/black Godot tooltip)
	var tip_sb := StyleBoxFlat.new()
	tip_sb.bg_color = Color(0.055, 0.106, 0.180, 0.96)
	tip_sb.border_color = Color(0.831, 0.659, 0.337, 0.78)
	tip_sb.set_border_width_all(1)
	tip_sb.set_corner_radius_all(6)
	tip_sb.content_margin_left = 9; tip_sb.content_margin_right = 9
	tip_sb.content_margin_top = 4; tip_sb.content_margin_bottom = 4
	apply_shadow(tip_sb, 14.0, 4.0, Color(0, 0, 0, 0.42))
	t.set_stylebox("panel", "TooltipPanel", tip_sb)
	t.set_font("font", "TooltipLabel", font_reg)
	t.set_font_size("font_size", "TooltipLabel", 12)
	t.set_color("font_color", "TooltipLabel", Color("#f4ead2"))
	t.set_color("font_shadow_color", "TooltipLabel", Color(0, 0, 0, 0))

	# Unified Pills & Badges (exact & dimensions/colors)
	_set_panel_variation(t, &"PillDefault", Color(0.643, 0.494, 0.220, 0.14), Color(0.604, 0.467, 0.220, 0.48), 2, 7, 1, 1)
	_set_panel_variation(t, &"PillGold", Color(0.78, 0.64, 0.35, 0.24), Color(0.60, 0.47, 0.22, 0.52), 2, 7, 1, 1)
	_set_panel_variation(t, &"PillOk", Color(0.14, 0.46, 0.27, 0.12), Color(0.14, 0.46, 0.27, 0.42), 2, 7, 1, 1)
	_set_panel_variation(t, &"PillErr", Color(0.72, 0.24, 0.24, 0.12), Color(0.72, 0.24, 0.24, 0.42), 2, 7, 1, 1)
	_set_panel_variation(t, &"PillCompact", Color(0.643, 0.494, 0.220, 0.14), Color(0.604, 0.467, 0.220, 0.48), 2, 6, 1, 1)
	_set_panel_variation(t, &"PillCompactGold", Color(0.78, 0.64, 0.35, 0.24), Color(0.60, 0.47, 0.22, 0.52), 2, 6, 1, 1)
	_set_panel_variation(t, &"SkillPill", Color(0.24, 0.16, 0.09, 0.06), Color(0.24, 0.16, 0.09, 0.14), 2, 9, 1, 1)
	_set_panel_variation(t, &"SkillPillOwned", Color(0.14, 0.46, 0.27, 0.12), Color(0.14, 0.46, 0.27, 0.42), 2, 9, 1, 1)
	_set_panel_variation(t, &"HudOwnerPillGold", Color(0.855, 0.698, 0.376, 0.18), Color(0.855, 0.698, 0.376, 0.52), 999, 7, 0, 1)
	_set_panel_variation(t, &"HudOwnerPillErr", Color(0.769, 0.267, 0.267, 0.28), Color(0.922, 0.463, 0.463, 0.62), 999, 7, 0, 1)
	_set_panel_variation(t, &"HudOwnerPillNeutral", Color(0.620, 0.698, 0.808, 0.18), Color(0.690, 0.769, 0.878, 0.42), 999, 7, 0, 1)
	_set_panel_variation(t, &"HeaderPill", Color("#0b1626", 0.55), GOLD_DIM, 3, 10, 0, 1)
	_set_panel_variation(t, &"HeaderPillGold", Color(0.027, 0.059, 0.110, 0.72), GOLD_MID, 3, 11, 2, 1)
	_set_panel_variation(t, &"HeaderPillOk", Color(0.027, 0.059, 0.110, 0.72), Color(0.553, 0.910, 0.659, 0.45), 3, 11, 2, 1)
	_set_panel_variation(t, &"HeaderPillErr", Color(0.027, 0.059, 0.110, 0.72), Color(1.0, 0.612, 0.612, 0.50), 3, 11, 2, 1)
	_set_panel_variation(t, &"SkillBadge", Color(0.784, 0.635, 0.345, 0.22), Color(0.604, 0.467, 0.220, 0.40), 4, 5, 1, 1)
	_set_panel_variation(t, &"CampaignUw2Badge", Color("#1e4a73"), Color(0, 0, 0, 0), 4, 6, 1, 0)
	_set_panel_variation(t, &"CampaignGaidenBadge", Color("#7c3a14"), Color(0, 0, 0, 0), 4, 6, 1, 0)
	# Non-blocking notice cards matching web.uw2-notice-card ():
	# NoticeInfo has NO left accent bar; only NoticeDanger & NoticeWarn use 4px left accent bar.
	t.set_type_variation(&"NoticeInfo", &"PanelContainer")
	t.set_stylebox("panel", "NoticeInfo", make_gradient_stylebox(Color(0.988, 0.961, 0.878, 0.96), Color(0.949, 0.886, 0.737, 0.96), Color("#b3873a"), 0, 1.5, 12, 10, false, true, 26.0, 10.0, Color(0, 0, 0, 0.36), 0))
	t.set_type_variation(&"NoticeDanger", &"PanelContainer")
	t.set_stylebox("panel", "NoticeDanger", make_gradient_stylebox(Color(1.0, 0.953, 0.945, 0.97), Color(0.980, 0.871, 0.855, 0.96), Color("#b83d3d"), 0, 1.5, 12, 10, false, true, 26.0, 10.0, Color(0, 0, 0, 0.36), 4))
	t.set_type_variation(&"NoticeWarn", &"PanelContainer")
	t.set_stylebox("panel", "NoticeWarn", make_gradient_stylebox(Color(0.988, 0.961, 0.878, 0.96), Color(0.949, 0.886, 0.737, 0.96), Color("#b3873a"), 0, 1.5, 12, 10, false, true, 26.0, 10.0, Color(0, 0, 0, 0.36), 4))
	_set_panel_variation(t, &"NoticeBadgeInfo", Color(0.702, 0.529, 0.227, 0.16), Color(0.702, 0.529, 0.227, 0.45), 999, 7, 1, 1)
	_set_panel_variation(t, &"NoticeBadgeDanger", Color(0.722, 0.239, 0.239, 0.12), Color(0.722, 0.239, 0.239, 0.45), 999, 7, 1, 1)

	var bar_bg := _bar_surface("3c2e1c", "4a3924", "58452c", "967234")
	var selected_bg := StyleBoxFlat.new()
	selected_bg.bg_color = Color("#36220c", 0.24)
	selected_bg.border_color = Color("#583810", 0.42)
	selected_bg.set_corner_radius_all(4)
	selected_bg.set_border_width_all(1)
	t.set_stylebox("selected_background", "ProgressBar", selected_bg)
	for spec in [
		[&"Uw2BarGold", "f6d475", "d49d32", "a67216"],
		[&"Uw2BarGreen", "7ad89c", "379d60", "1f6f3f"],
		[&"Uw2BarRed", "ef7c72", "c83f33", "98241a"],
	]:
		var vn: StringName = spec[0]
		t.set_type_variation(vn, &"ProgressBar")
		t.set_stylebox("background", vn, bar_bg)
		t.set_stylebox("fill", vn, _bar_surface(spec[1], spec[2], spec[3]))
	t.set_stylebox("background", "ProgressBar", bar_bg)
	t.set_stylebox("fill", "ProgressBar", t.get_stylebox("fill", "Uw2BarGold"))

static func _reg_panel_sb(t: Theme, vname: StringName, sb: StyleBox, base_cls: StringName = &"PanelContainer") -> void:
	t.set_type_variation(vname, base_cls)
	t.set_stylebox("panel", vname, sb)

static func _register_feature_variations(t: Theme, font_bold: Font, font_reg: Font) -> void:
	var pri_fg := Color("#1b1207")
	var ink_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)

	# Reusable Sub-Cards & Compact Inputs
	_set_panel_variation(t, &"SubCard", Color(1.0, 0.992, 0.965, 0.85), Color(0.604, 0.467, 0.220, 0.30), 6, 10, 6, 1)
	_set_panel_variation(t, &"SubCardWide", Color(1.0, 0.992, 0.965, 0.85), Color(0.604, 0.467, 0.220, 0.30), 6, 12, 8, 1)
	_set_panel_variation(t, &"SubCardMuted", Color(0.24, 0.16, 0.09, 0.035), Color(0.604, 0.467, 0.220, 0.22), 8, 12, 10, 1)
	_set_panel_variation(t, &"SubCardSoft", Color(1.0, 0.992, 0.965, 0.72), Color(0.604, 0.467, 0.220, 0.36), 2, 12, 8, 1)
	_set_panel_variation(t, &"MapStatusCard", Color(0.24, 0.16, 0.09, 0.045), Color(0.604, 0.467, 0.220, 0.34), 6, 12, 6, 1)

	# SpinBox Compact LineEdit
	t.set_type_variation(&"Uw2SpinLineEdit", &"LineEdit")
	var sp_le_n := make_button_style(Color("#fffdf6"), Color(0.60, 0.47, 0.22, 0.58), 6)
	sp_le_n.corner_radius_top_right = 0; sp_le_n.corner_radius_bottom_right = 0; sp_le_n.border_width_right = 0
	sp_le_n.content_margin_left = 4; sp_le_n.content_margin_right = 4; sp_le_n.content_margin_top = 3; sp_le_n.content_margin_bottom = 3
	var sp_le_f := sp_le_n.duplicate() as StyleBoxFlat
	sp_le_f.bg_color = Color("#ffffff"); sp_le_f.border_color = GOLD_MID
	t.set_stylebox("normal", "Uw2SpinLineEdit", sp_le_n)
	t.set_stylebox("focus", "Uw2SpinLineEdit", sp_le_f)
	t.set_stylebox("read_only", "Uw2SpinLineEdit", sp_le_n)
	t.set_font("font", "Uw2SpinLineEdit", font_bold)
	t.set_font_size("font_size", "Uw2SpinLineEdit", 13)

	# Header-embedded Primary Compact Button (dark-navy disabled appearance)
	var hpc_dis := make_button_style(Color(1.0, 1.0, 1.0, 0.06), Color(0.784, 0.635, 0.345, 0.24), 6)
	hpc_dis.content_margin_left = 10; hpc_dis.content_margin_right = 10; hpc_dis.content_margin_top = 2; hpc_dis.content_margin_bottom = 2
	_register_button(t, &"HeaderPrimaryCompactBtn", font_bold, 12, [Color("#1c1004"), Color("#1c1004"), Color(PARCHMENT_BG.r, PARCHMENT_BG.g, PARCHMENT_BG.b, 0.52)],
		make_gold_button_stylebox("normal", 4, 10, 2),
		make_gold_button_stylebox("hover", 4, 10, 2), hpc_dis)

	# World HUD Port Building Open/Closed Status Dots
	var dot_open := StyleBoxFlat.new()
	dot_open.bg_color = Color("#2f9e59"); dot_open.set_corner_radius_all(3)
	dot_open.shadow_color = Color(0.184, 0.620, 0.349, 0.42); dot_open.shadow_size = 2; dot_open.shadow_offset = Vector2.ZERO
	_reg_panel_sb(t, &"PortOpenDot", dot_open, &"Panel")
	var dot_closed := StyleBoxFlat.new()
	dot_closed.bg_color = Color("#8c8c8c"); dot_closed.set_corner_radius_all(3)
	_reg_panel_sb(t, &"PortClosedDot", dot_closed, &"Panel")

	_set_panel_variation(t, &"SortPopoverPanel", Color("#f7ebce"), PANEL_EDGE, 2, 5, 5, PANEL_BORDER,
		[10.0, 4.0, Color(0.094, 0.118, 0.173, 0.24)], &"PopupPanel")
	# Tutorial Badges & Greeting Bar
	_set_panel_variation(t, &"TutNumBadge", Color(0.784, 0.635, 0.345, 0.25), Color(0, 0, 0, 0), 4, 4, 2, 0)
	var tut_g := StyleBoxFlat.new()
	tut_g.bg_color = Color(0.886, 0.800, 0.612, 0.45); tut_g.border_color = Color("#a87c2d"); tut_g.border_width_left = 3
	tut_g.corner_radius_top_right = 6; tut_g.corner_radius_bottom_right = 6; tut_g.content_margin_left = 12; tut_g.content_margin_right = 12; tut_g.content_margin_top = 8; tut_g.content_margin_bottom = 8
	_reg_panel_sb(t, &"TutGreetCard", tut_g)
	_set_panel_variation(t, &"TutNpcBadge", Color("#142847"), Color(0, 0, 0, 0), 4, 8, 2, 0)

	# Settings Rail Badges & Version Card
	_set_panel_variation(t, &"SettingsNavBadge", Color(0.604, 0.467, 0.220, 0.16), Color(0, 0, 0, 0), 999, 7, 1, 0)
	_set_panel_variation(t, &"SettingsNavBadgeActive", Color(0.941, 0.788, 0.459, 0.22), Color(0, 0, 0, 0), 999, 7, 1, 0)
	_reg_panel_sb(t, &"SettingsVersionCard", make_gradient_stylebox(Color(1.0, 0.980, 0.925, 0.92), Color(0.957, 0.914, 0.808, 0.78), Color(0.604, 0.467, 0.220, 0.35), 6, 1, 16, 14, false, false))

	# Fleet Hub Rank Badges & Post Cards
	_set_panel_variation(t, &"FleetRankBadge", Color(0.24, 0.16, 0.09, 0.07), Color(0, 0, 0, 0), 2, 0, 0, 0)
	_set_panel_variation(t, &"FleetRankBadgeFlag", Color(0.839, 0.682, 0.361, 0.38), Color(0, 0, 0, 0), 2, 0, 0, 0)
	_register_button(t, &"FleetPostBtn", font_reg, 14, [INK_DARK, INK_DARK, ink_dis],
		make_gradient_stylebox(Color(1.0, 0.992, 0.965, 0.92), Color(0.941, 0.886, 0.761, 0.85), Color(0.486, 0.337, 0.141, 0.28), 6, 1, 12, 8),
		make_gradient_stylebox(Color("#fffdf7"), Color("#f5e5bd"), Color("#b48534"), 6, 1, 12, 8), null)

	# Map Modal Frame Parts
	var mf_o := StyleBoxFlat.new(); mf_o.draw_center = false; mf_o.set_corner_radius_all(6)
	_reg_panel_sb(t, &"MapFrameOuter", mf_o)
	var mf_c := StyleBoxFlat.new(); mf_c.bg_color = Color("#0a1b32"); mf_c.set_corner_radius_all(6)
	mf_c.content_margin_left = 0; mf_c.content_margin_right = 0; mf_c.content_margin_top = 0; mf_c.content_margin_bottom = 0
	_reg_panel_sb(t, &"MapFrameClip", mf_c)
	var mf_b := StyleBoxFlat.new(); mf_b.draw_center = false; mf_b.border_color = GOLD_MID; mf_b.set_border_width_all(1); mf_b.set_corner_radius_all(6)
	_reg_panel_sb(t, &"MapFrameBorder", mf_b, &"Panel")

	# Warmup Overlay Card, Dot & ProgressBar (main.gd)
	_set_panel_variation(t, &"WarmupCard", Color(8.0 / 255.0, 19.0 / 255.0, 36.0 / 255.0, 0.84), Color(214.0 / 255.0, 174.0 / 255.0, 96.0 / 255.0, 0.48), 0, 13, 9, 1, [24.0, 8.0, Color(0, 0, 0, 0.42)])
	_set_panel_variation(t, &"WarmupCardDone", Color(8.0 / 255.0, 19.0 / 255.0, 36.0 / 255.0, 0.84), Color(240.0 / 255.0, 202.0 / 255.0, 118.0 / 255.0, 0.88), 0, 13, 9, 1, [24.0, 8.0, Color(0, 0, 0, 0.42)])
	var wdot := StyleBoxFlat.new(); wdot.bg_color = Color("#f0ca76"); wdot.set_corner_radius_all(999)
	apply_shadow(wdot, 8.0, 0.0, Color(240.0 / 255.0, 202.0 / 255.0, 118.0 / 255.0, 0.85))
	_reg_panel_sb(t, &"WarmupDot", wdot, &"Panel")
	t.set_type_variation(&"WarmupBar", &"ProgressBar")
	var w_bg := StyleBoxFlat.new(); w_bg.bg_color = Color(1.0, 1.0, 1.0, 0.12); w_bg.set_corner_radius_all(999)
	var w_fl := StyleBoxFlat.new(); w_fl.bg_color = Color("#f3cf7a"); w_fl.set_corner_radius_all(999)
	t.set_stylebox("background", "WarmupBar", w_bg)
	t.set_stylebox("fill", "WarmupBar", w_fl)

	# Opening & Ending Cinematic Panels
	_set_panel_variation(t, &"OpeningCaptionDark", Color(0.016, 0.035, 0.071, 0.62), Color(0, 0, 0, 0), 12, 22, 16, 0)
	_set_panel_variation(t, &"OpeningCaptionClear", Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 12, 8, 0)
	var eloc := StyleBoxFlat.new()
	eloc.bg_color = Color(0, 0, 0, 0); eloc.border_color = Color(0.831, 0.686, 0.373, 0.55)
	eloc.border_width_top = 1; eloc.border_width_bottom = 1; eloc.border_width_left = 0; eloc.border_width_right = 0
	eloc.content_margin_left = 42; eloc.content_margin_right = 42; eloc.content_margin_top = 16; eloc.content_margin_bottom = 16
	_reg_panel_sb(t, &"EndingLocBanner", eloc)
	_reg_panel_sb(t, &"EndingSummaryCard", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 0, 2, 24, 23, false, true, 36.0, 12.0, Color(0, 0, 0, 0.52)))
	_reg_panel_sb(t, &"EndingFlashbackCard", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 0, 2, 26, 25, false, true, 32.0, 10.0, Color(0, 0, 0, 0.45)))

	# Inn Time-of-Day Banners & Preset Buttons
	_reg_panel_sb(t, &"InnHeroDay", make_gradient_stylebox(Color(1.0, 0.980, 0.910, 0.96), Color(0.965, 0.906, 0.761, 0.92), Color(0.604, 0.467, 0.220, 0.36), 6, 1, 18, 14, true))
	_reg_panel_sb(t, &"InnHeroDawn", make_gradient_stylebox(Color(0.988, 0.925, 0.878, 0.96), Color(0.949, 0.839, 0.737, 0.92), Color(0.604, 0.467, 0.220, 0.36), 6, 1, 18, 14, true))
	_reg_panel_sb(t, &"InnHeroDusk", make_gradient_stylebox(Color(0.965, 0.878, 0.776, 0.96), Color(0.886, 0.729, 0.573, 0.92), Color(0.604, 0.467, 0.220, 0.36), 6, 1, 18, 14, true))
	_reg_panel_sb(t, &"InnHeroNight", make_gradient_stylebox(Color("#1b2f50"), Color("#101e36"), Color(0.831, 0.659, 0.337, 0.52), 6, 1, 18, 14, true))
	_set_panel_variation(t, &"InnNightPill", Color(0.941, 0.788, 0.459, 0.18), Color(0.941, 0.788, 0.459, 0.62), 999, 9, 1, 1)
	_set_btn_variation(t, &"InnPresetBtn",
		Color(1.0, 0.988, 0.949, 0.78), Color(0.831, 0.686, 0.400, 0.22), Color(0.95, 0.92, 0.85, 0.45),
		Color(0.604, 0.467, 0.220, 0.34), Color(0.604, 0.467, 0.220, 0.58), Color(0.604, 0.467, 0.220, 0.20),
		INK_DARK, INK_DARK, ink_dis, 6, 6, 6, 13, font_bold)
	var inn_act := make_gradient_stylebox(Color("#1b3152"), Color("#11213a"), Color(0.831, 0.659, 0.337, 0.65), 6, 1, 6, 6, false, false, 6.0, 2.0, Color(0.059, 0.110, 0.188, 0.22))
	_register_button(t, &"InnPresetBtnActive", font_bold, 13, [Color("#f9e8bc"), Color("#f9e8bc"), Color("#f9e8bc")], inn_act, inn_act, inn_act)

	# Tavern Gambling Cards
	_set_panel_variation(t, &"GambleCardFace", Color("#fffdf8"), Color("#9c7432"), 4, 4, 4, 2)
	_reg_panel_sb(t, &"GambleCardBack", make_gradient_stylebox(Color("#1b365d"), Color("#102138"), Color("#9c7432"), 4, 2, 4, 4))
	for held in [false, true]:
		var face := make_button_style(Color(GOLD_MID, 0.34) if held else SURFACE_IVORY, DIALOG_ARROW if held else Color(WOOD, 0.25), 4)
		face.set_border_width_all(2)
		_register_button(t, "HeldDie" if held else "GambleDie", font_bold, 12, ["24190e","24190e","24190e"], face, face, face)

	# Title Screen Menu, Update Pill, Update Modal & New Game Hero Picker
	# NOTE: sheen=false on dark-navy TitleMenuPanel & TitleNavBtnActive eliminates the glaring white top stripe!
	_reg_panel_sb(t, &"TitleMenuPanel", make_gradient_stylebox(
		Color(0.035, 0.078, 0.149, 0.90), Color(0.024, 0.055, 0.110, 0.95),
		Color(0.84, 0.68, 0.38, 0.38), 0, 1, 12, 12, false, false, 48.0, 20.0, Color(0, 0, 0, 0.68)))
	var tab_bar := StyleBoxFlat.new(); tab_bar.bg_color = Color("#f4d68c"); tab_bar.set_corner_radius_all(2)
	_reg_panel_sb(t, &"TitleAccentBar", tab_bar, &"Panel")
	var tnav_n := make_button_style(Color(1.0, 1.0, 1.0, 0.03), Color(0.84, 0.68, 0.38, 0.14), 6)
	_register_button(t, &"TitleNavBtn", font_bold, 16, [Color("#efe2c2"), Color("#fff6dc"), Color("#efe2c2")], tnav_n, tnav_n, tnav_n)
	var tnav_a := make_gradient_stylebox(Color(0.84, 0.68, 0.38, 0.22), Color(0.714, 0.525, 0.188, 0.10), Color(0.90, 0.78, 0.49, 0.65), 6, 1, 0, 0, true, false, 20.0, 6.0, Color(0, 0, 0, 0.38))
	_register_button(t, &"TitleNavBtnActive", font_bold, 16, [Color("#fff6dc"), Color("#fff6dc"), Color("#fff6dc")], tnav_a, tnav_a, tnav_a)
	_set_panel_variation(t, &"TitleIconBox", Color(0.84, 0.68, 0.38, 0.10), Color(0.84, 0.68, 0.38, 0.34), 7, 0, 0, 1)
	_reg_panel_sb(t, &"TitleIconBoxActive", make_gradient_stylebox(Color("#e6c67c"), Color("#b58431"), Color("#fff0c2"), 7, 1, 0, 0, false, false))
	_set_btn_variation(t, &"TitleUpdateBtn",
		Color(0.039, 0.086, 0.165, 0.82), Color(0.063, 0.141, 0.259, 0.92), Color(0.039, 0.086, 0.165, 0.45),
		Color(0.839, 0.682, 0.376, 0.52), Color(0.949, 0.808, 0.502, 0.92), Color(0.839, 0.682, 0.376, 0.25),
		Color(0.933, 0.855, 0.682, 0.92), Color("#fff6dc"), Color(0.933, 0.855, 0.682, 0.45), 999, 12, 5, 12, font_bold)
	_set_btn_variation(t, &"TitleUpdateBtnAvailable",
		Color(0.659, 0.463, 0.125, 0.94), Color(0.737, 0.529, 0.161, 0.98), Color(0.659, 0.463, 0.125, 0.48),
		Color(0.961, 0.784, 0.376, 0.90), Color("#ffe294"), Color(0.961, 0.784, 0.376, 0.45),
		Color("#fff8e2"), Color("#fffdf0"), Color(1.0, 0.973, 0.886, 0.50), 999, 12, 5, 12, font_bold, 1, -1,
		[8.0, 0.0, Color(0, 0, 0, 0.32)], [10.0, 0.0, Color(0, 0, 0, 0.38)])
	var udot := StyleBoxFlat.new(); udot.bg_color = Color("#ffe07c"); udot.set_corner_radius_all(999)
	apply_shadow(udot, 6.0, 0.0, Color("#ffe07c"))
	_reg_panel_sb(t, &"TitleUpdateDot", udot, &"Panel")

	# Update Modal Badges & Cards (.uw2-update-*)
	_set_panel_variation(t, &"UpdateVerCard", Color("#f7efdc", 0.60), Color("#9a7738", 0.35), 2, 10, 7, 1)
	for spec in [
		[&"UpdateCommitCard", Color("#fffcf4", 0.74)],
		[&"UpdateCommitCardEven", Color("#f6ecd4", 0.45)],
		[&"UpdateCommitCardNew", Color("#d6a544", 0.14)],
	]:
		var row := _set_panel_variation(t, spec[0], spec[1], Color("#9a7738", 0.22), 0, 12, 8, 0)
		row.border_width_bottom = 1
		if spec[0] == &"UpdateCommitCardNew":
			row.border_width_left = 3
			row.border_color = Color("#b88424")
	_set_panel_variation(t, &"UpdateShaBadge", Color("#ebdcba", 0.56), Color("#9a7738", 0.32), 2, 6, 1, 1)

	# New Game Modal Chips, Hero Cards & Dossier
	_set_panel_variation(t, &"SealChip", Color(0.549, 0.376, 0.110, 0.14), Color(0.604, 0.467, 0.220, 0.45), 2, 9, 2, 1)
	_set_panel_variation(t, &"SealChipNavy", Color("#132846"), Color(0.784, 0.635, 0.345, 0.64), 2, 9, 2, 1)
	_register_button(t, &"HeroPickCard", font_bold, 12, [INK_DARK, INK_DARK, ink_dis],
		make_gradient_stylebox(Color("#fffdf6"), Color("#f0e2c2"), Color(0.486, 0.337, 0.141, 0.28), 2, 1, 0, 0, false, true, 8.0, 2.0, Color(0.141, 0.098, 0.055, 0.10)),
		make_gradient_stylebox(Color("#fffdf7"), Color("#f5e5bd"), Color("#b48534"), 2, 1, 0, 0, false, true, 16.0, 6.0, Color(0.620, 0.435, 0.118, 0.22)), null)
	_register_button(t, &"HeroPickCardActive", font_bold, 12, [INK_DARK, INK_DARK, ink_dis],
		make_gradient_stylebox(Color("#fff9ea"), Color("#f3da9e"), Color("#9e6d1c"), 2, 1, 0, 0, false, true, 20.0, 8.0, Color(0.518, 0.345, 0.071, 0.24)),
		make_gradient_stylebox(Color("#fffbf0"), Color("#f7e3b2"), Color("#9e6d1c"), 2, 1, 0, 0, false, true, 22.0, 8.0, Color(0.518, 0.345, 0.071, 0.28)), null)
	var hhalo := StyleBoxFlat.new(); hhalo.draw_center = false; hhalo.border_color = Color(0.784, 0.596, 0.220, 0.42); hhalo.set_border_width_all(2); hhalo.set_corner_radius_all(2)
	_reg_panel_sb(t, &"HeroPickHalo", hhalo, &"Panel")
	var hring := StyleBoxFlat.new(); hring.draw_center = false; hring.border_color = Color(0.620, 0.427, 0.110, 0.35); hring.set_border_width_all(1); hring.set_corner_radius_all(1)
	_reg_panel_sb(t, &"HeroPickRing", hring, &"Panel")
	_set_panel_variation(t, &"HeroPickTag", Color(0.063, 0.129, 0.220, 0.09), Color(0, 0, 0, 0), 2, 7, 2, 0)
	_set_panel_variation(t, &"HeroPickTagActive", Color("#1a2f4d"), Color(0, 0, 0, 0), 2, 7, 2, 0)
	_set_panel_variation(t, &"DossierInputBox", Color(1.0, 0.992, 0.973, 0.82), Color(0.604, 0.467, 0.220, 0.50), 5, 10, 4, 1)
	_set_panel_variation(t, &"DossierInputBoxFocus", Color(1.0, 0.992, 0.973, 0.92), GOLD_MID, 5, 10, 4, 1, [4.0, 0.0, Color(0.784, 0.635, 0.345, 0.38)])
	var dq_sb := StyleBoxFlat.new(); dq_sb.bg_color = Color(0.922, 0.863, 0.729, 0.40); dq_sb.border_color = Color("#b58534"); dq_sb.border_width_left = 3
	dq_sb.corner_radius_top_right = 6; dq_sb.corner_radius_bottom_right = 6
	dq_sb.content_margin_left = 14; dq_sb.content_margin_right = 12; dq_sb.content_margin_top = 9; dq_sb.content_margin_bottom = 9
	_reg_panel_sb(t, &"DossierQuoteBox", dq_sb)

	# Duel Modal Cards, Stage Frames, Clash Pills, Move Cards & HP Bars
	_reg_panel_sb(t, &"DuelCard", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1, 12, 10, false, true, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelCardRound", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1, 14, 8, false, true, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelCardFooter", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1, 10, 8, false, true, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelStageEnemy", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, Color(0.77, 0.28, 0.24, 0.65), 0, 2, 12, 12, false, true, 42.0, 18.0, Color(0.016, 0.035, 0.071, 0.55)))
	_reg_panel_sb(t, &"DuelStageHero", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, Color(0.22, 0.62, 0.42, 0.65), 0, 2, 12, 12, false, true, 42.0, 18.0, Color(0.016, 0.035, 0.071, 0.55)))
	_reg_panel_sb(t, &"DuelPhaseAtk", make_gradient_stylebox(Color("#9d2e2e"), Color("#7b1e1e"), Color(0.922, 0.698, 0.471, 0.45), 7, 1, 10, 6, false, true))
	_reg_panel_sb(t, &"DuelPhaseDef", make_gradient_stylebox(Color("#1f4678"), Color("#142f52"), Color(0.604, 0.761, 0.941, 0.45), 7, 1, 10, 6, false, true))
	_reg_panel_sb(t, &"DuelClashHit", make_gradient_stylebox(Color("#d64538"), Color("#9b2319"), Color(1.0, 0.831, 0.659, 0.55), 18, 1, 22, 8, false, true, 28.0, 10.0, Color(0, 0, 0, 0.50)))
	_reg_panel_sb(t, &"DuelClashBlock", make_gradient_stylebox(Color("#2f6999"), Color("#1c4466"), Color(0.698, 0.855, 1.0, 0.48), 18, 1, 22, 8, false, true, 28.0, 10.0, Color(0, 0, 0, 0.50)))
	_reg_panel_sb(t, &"DuelClashKo", make_gradient_stylebox(Color("#a6221a"), Color("#64110c"), Color(1.0, 0.855, 0.510, 0.65), 18, 1, 22, 8, false, true, 28.0, 10.0, Color(0, 0, 0, 0.55)))
	_reg_panel_sb(t, &"DuelClashIdle", make_gradient_stylebox(Color(0.047, 0.078, 0.133, 0.76), Color(0.035, 0.060, 0.105, 0.82), Color(0.886, 0.729, 0.439, 0.45), 18, 1, 20, 8, false, false, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelMovePillAtk", make_gradient_stylebox(Color("#c94638"), Color("#94261c"), Color(1.0, 0.808, 0.698, 0.45), 14, 1, 14, 4, false, true, 14.0, 6.0, Color(0, 0, 0, 0.40)))
	_reg_panel_sb(t, &"DuelMovePillDef", make_gradient_stylebox(Color("#2d6fa3"), Color("#1d4a70"), Color(0.729, 0.878, 1.0, 0.45), 14, 1, 14, 4, false, true, 14.0, 6.0, Color(0, 0, 0, 0.40)))
	_register_button(t, &"DuelMoveBtn", font_bold, 14, [INK_DARK, INK_DARK, ink_dis],
		make_gradient_stylebox(Color("#fffdf8"), Color("#f5e9ce"), Color(0.604, 0.467, 0.220, 0.48), 6, 1, 0, 0, false, true),
		make_gradient_stylebox(Color("#fff9ea"), Color("#f1d698"), Color("#9e6d1c"), 6, 1, 0, 0, false, true, 12.0, 4.0, Color(0.424, 0.275, 0.055, 0.20)), null)
	_register_button(t, &"DuelMoveBtnActive", font_bold, 14, [INK_DARK, INK_DARK, ink_dis],
		make_gradient_stylebox(Color("#fff9ea"), Color("#f1d698"), Color("#9e6d1c"), 6, 2, 0, 0, false, true, 12.0, 4.0, Color(0.424, 0.275, 0.055, 0.24)),
		make_gradient_stylebox(Color("#fffbf0"), Color("#f4dc9f"), Color("#9e6d1c"), 6, 2, 0, 0, false, true, 14.0, 4.0, Color(0.424, 0.275, 0.055, 0.28)), null)
	_set_panel_variation(t, &"DuelMoveCap", Color(0.094, 0.180, 0.306, 0.12), Color(0.094, 0.180, 0.306, 0.35), 5, 0, 0, 1)
	_set_panel_variation(t, &"DuelMoveCapActive", Color("#1a2f4d"), Color("#1a2f4d"), 5, 0, 0, 1)
	_set_panel_variation(t, &"DuelBarTrack", Color(0.27, 0.19, 0.09, 0.16), Color(0.47, 0.35, 0.16, 0.45), 999, 1, 1, 1)
	_set_panel_variation(t, &"DuelTugTrack", Color(0.24, 0.16, 0.09, 0.18), Color(0, 0, 0, 0), 999, 1, 1, 0)
	var dmask := StyleBoxFlat.new(); dmask.bg_color = Color.WHITE; dmask.set_corner_radius_all(999)
	_reg_panel_sb(t, &"DuelBarMask", dmask, &"Panel")
	var df_e := StyleBoxFlat.new(); df_e.bg_color = Color("#a82828").lerp(Color("#dc4e42"), 0.5); df_e.set_corner_radius_all(999)
	_reg_panel_sb(t, &"DuelBarFillEnemy", df_e, &"Panel")
	var df_h := StyleBoxFlat.new(); df_h.bg_color = Color("#329460").lerp(Color("#23744a"), 0.5); df_h.set_corner_radius_all(999)
	_reg_panel_sb(t, &"DuelBarFillHero", df_h, &"Panel")
