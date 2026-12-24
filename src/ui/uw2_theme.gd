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
const WOOD := Color("#3d2817")
const DANGER := Color("#a9382b")
const NOTICE_INFO_TITLE := Color("#6f480e")
const NOTICE_INFO_BADGE := Color("#5b3b09")
const NOTICE_DANGER_TITLE := Color("#9e2626")
const NOTICE_DANGER_BADGE := Color("#8f2222")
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

static func make_label(txt: String, sz: int = 13, bold: bool = false, col: Color = INK_DARK) -> Label:
	var l := Label.new()
	l.text = txt
	l.add_theme_font_override("font", build_font(bold))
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

static func style_stepper_btn(b: Button, is_act: bool, rl: int, rr: int) -> void:
	var skey := "%d_%d_%d" % [1 if is_act else 0, rl, rr]
	var cached: Array = _stepper_btn_styles.get(skey, [])
	if cached.is_empty():
		var bn := StyleBoxFlat.new()
		bn.bg_color = Color(0.82, 0.64, 0.30, 0.42) if is_act else Color(0, 0, 0, 0)
		bn.corner_radius_top_left = rl; bn.corner_radius_bottom_left = rl
		bn.corner_radius_top_right = rr; bn.corner_radius_bottom_right = rr
		bn.content_margin_left = 8; bn.content_margin_right = 8; bn.content_margin_top = 2; bn.content_margin_bottom = 2
		var bh := bn.duplicate() as StyleBoxFlat
		bh.bg_color = Color(0.86, 0.68, 0.34, 0.54) if is_act else Color(0.784, 0.635, 0.345, 0.22)
		cached = [bn, bh]
		_stepper_btn_styles[skey] = cached
	b.set_meta("uw2_no_hover_fx", true)
	b.add_theme_stylebox_override("normal", cached[0])
	b.add_theme_stylebox_override("hover", cached[1])
	b.add_theme_stylebox_override("pressed", cached[1])
	b.add_theme_stylebox_override("hover_pressed", cached[1])
	b.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	b.add_theme_stylebox_override("disabled", cached[0])
	b.add_theme_font_override("font", build_font(true))
	b.add_theme_font_size_override("font_size", 11)
	var fc := TEXT_GOLD_DEEP if is_act else INK_BROWN
	b.add_theme_color_override("font_color", fc)
	b.add_theme_color_override("font_hover_color", INK_DARK)
	b.add_theme_color_override("font_pressed_color", INK_DARK)
	b.add_theme_color_override("font_hover_pressed_color", INK_DARK)
	b.add_theme_color_override("font_focus_color", fc)
	b.add_theme_color_override("font_disabled_color", Color(fc.r, fc.g, fc.b, 0.35))
	set_interactive_cursor(b, not b.disabled)

static func style_seg_btn(b: Button, is_act: bool, rl: int, rr: int) -> void:
	var gkey := "%d_%d_%d" % [1 if is_act else 0, rl, rr]
	var cached: Array = _seg_btn_styles.get(gkey, [])
	if cached.is_empty():
		var bn := StyleBoxFlat.new()
		bn.bg_color = GOLD_BUTTON if is_act else Color(0, 0, 0, 0)
		bn.corner_radius_top_left = rl; bn.corner_radius_bottom_left = rl
		bn.corner_radius_top_right = rr; bn.corner_radius_bottom_right = rr
		bn.content_margin_left = 10; bn.content_margin_right = 10; bn.content_margin_top = 2; bn.content_margin_bottom = 2
		var bh := bn.duplicate() as StyleBoxFlat
		bh.bg_color = GOLD_BUTTON_HOVER if is_act else Color(0.784, 0.635, 0.345, 0.22)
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

static var _ui_font_reg: Font
static var _ui_font_bold: Font
static var _display_font_reg: Font
static var _display_font_bold: Font
static var _spaced_font_cache: Dictionary = {}
static var _slider_knob_cache: Dictionary = {}
static var _framed_img_sb_cache: Dictionary = {}
static var _grad_sb_cache: Dictionary = {}
static var _stepper_btn_styles: Dictionary = {}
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
	_ui_font_reg = null
	_ui_font_bold = null
	_display_font_reg = null
	_display_font_bold = null
	_spaced_font_cache.clear()
	_slider_knob_cache.clear()
	_framed_img_sb_cache.clear()
	_grad_sb_cache.clear()
	_stepper_btn_styles.clear()
	_seg_btn_styles.clear()
	_backdrop_tex = null
	_shared_theme = null
	_active_transition_btns.clear()

static func configure_main_window(win: Window, tree: SceneTree, prefs: Uw2Prefs) -> void:
	if not is_headless() and win != null:
		if is_mobile_os():
			DisplayServer.screen_set_orientation(DisplayServer.SCREEN_SENSOR_LANDSCAPE)
		else:
			win.min_size = Vector2i(1920, 1080)
			if win.mode == Window.MODE_WINDOWED and (win.size.x < 1920 or win.size.y < 1080):
				win.size = Vector2i(1920, 1080)
	if tree != null:
		install_cursor_hook(tree)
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
	_spaced_font_cache[key] = fv
	return fv

static func compute_auto_ui_scale(raw_w: int, raw_h: int) -> float:
	if is_mobile_os():
		# On phones (e.g. OnePlus 13 3168x1440 @ ~510 DPI), 1280x720 canvas_items at 1.0x
		# gives 720 logical height vs web/'s ~411 CSS px. 1.75x (720 / 1.75 = 411.4) matches 1:1.
		var short_px := float(mini(raw_w, raw_h))
		var dpi := float(DisplayServer.screen_get_dpi())
		if short_px > 0.0 and dpi >= 120.0:
			var short_in := short_px / dpi
			if short_in < 4.5:
				return 1.75
			elif short_in < 6.0:
				return 1.25
			return 1.1
		return 1.75
	# Desktop: project.godot uses stretch/mode="canvas_items" on a 1280x720 base viewport.
	return 1.0

static func resolve_ui_scale_factor(pref: String, win_size: Vector2i) -> float:
	if pref != "auto" and not pref.is_empty():
		var f := float(pref)
		if f >= 0.75 and f <= 2.2:
			return f
	return compute_auto_ui_scale(win_size.x, win_size.y)

static var _symbol_font_reg: Font = null
static var _symbol_font_bold: Font = null

static func build_symbol_font(bold: bool = true) -> Font:
	if bold and _symbol_font_bold != null:
		return _symbol_font_bold
	if not bold and _symbol_font_reg != null:
		return _symbol_font_reg
	var f := SystemFont.new()
	f.font_names = PackedStringArray([
		"PingFang SC",
		"Microsoft YaHei UI",
		"Microsoft YaHei",
		"Noto Sans SC",
		"Segoe UI",
		"Roboto",
		"sans-serif",
	])
	f.font_weight = 700 if bold else 400
	f.hinting = TextServer.HINTING_LIGHT
	f.subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_AUTO
	if bold:
		_symbol_font_bold = f
	else:
		_symbol_font_reg = f
	return f

static func build_font(bold: bool = false) -> Font:
	if bold and _ui_font_bold != null:
		return _ui_font_bold
	if not bold and _ui_font_reg != null:
		return _ui_font_reg
	var path := "res://assets/fonts/FZLTHProGlobal-Demibold.ttf" if bold else "res://assets/fonts/FZLTHProGlobal-Regular.ttf"
	if ResourceLoader.exists(path):
		var loaded: Resource = ResourceLoader.load(path)
		if loaded is Font:
			if loaded is FontFile:
				(loaded as FontFile).hinting = TextServer.HINTING_LIGHT
				(loaded as FontFile).subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_AUTO
			# FZLTHProGlobal has asymmetric hhea metrics (ascent=1186, descent=-267 vs CJK/digit visual center),
			# so a gentle -0.055 lift centers both digits (120/200) and CJK cleanly inside compact pills & buttons.
			var fv := FontVariation.new()
			fv.base_font = loaded as Font
			fv.baseline_offset = -0.055
			fv.fallbacks = [build_symbol_font(bold)]
			if bold:
				_ui_font_bold = fv
			else:
				_ui_font_reg = fv
			return fv
	var f := build_symbol_font(bold)
	if bold:
		_ui_font_bold = f
	else:
		_ui_font_reg = f
	return f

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

static func animate_modal_open(dim: Control, panel: Control, holder: Control = null) -> void:
	if not is_instance_valid(panel) or not panel.is_inside_tree() or is_headless():
		if is_instance_valid(dim):
			dim.modulate.a = 1.0
		if is_instance_valid(panel):
			panel.modulate.a = 1.0
			panel.scale = Vector2.ONE
		return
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

static func animate_modal_close(root: Control, dim: Control, panel: Control) -> void:
	if not is_instance_valid(root):
		return
	if not root.is_inside_tree() or is_headless():
		if root.get_parent() != null:
			root.get_parent().remove_child(root)
		root.queue_free()
		return
	root.mouse_filter = Control.MOUSE_FILTER_IGNORE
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
	if not is_instance_valid(b) or b.disabled or b.has_meta("uw2_no_hover_fx"):
		return
	var tr := b.get_tree()
	if tr != null and tr.get_frame() <= int(b.get_meta("_uw2_born_f", -10)) + 1:
		return
	_transition_btn_style(b, true, 0.12)

static func _on_btn_hover_out(b: BaseButton) -> void:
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

static func build_display_font(bold: bool = false) -> Font:
	if bold and _display_font_bold != null:
		return _display_font_bold
	if not bold and _display_font_reg != null:
		return _display_font_reg
	var path := "res://assets/fonts/NotoSerifSC-Bold.woff2" if bold else "res://assets/fonts/NotoSerifSC-Regular.woff2"
	if ResourceLoader.exists(path):
		var loaded: Resource = ResourceLoader.load(path)
		if loaded is Font:
			if loaded is FontFile:
				(loaded as FontFile).hinting = TextServer.HINTING_LIGHT
				(loaded as FontFile).subpixel_positioning = TextServer.SUBPIXEL_POSITIONING_AUTO
			if bold:
				_display_font_bold = loaded
			else:
				_display_font_reg = loaded
			return loaded
	var sf := SystemFont.new()
	sf.font_names = PackedStringArray(["Noto Serif SC", "Songti SC", "SimSun", "Microsoft YaHei UI", "serif"])
	sf.font_weight = 700 if bold else 400
	if bold:
		_display_font_bold = sf
	else:
		_display_font_reg = sf
	return sf

## Creates a CSS-equivalent rounded-corner image frame (`border-radius` + `overflow: hidden` + border drawn ON TOP of clipped image).
## Returns {"frame": PanelContainer, "img": TextureRect, "border": Panel, "clip": PanelContainer}.
static func make_framed_image(
	tex: Texture2D,
	img_size: Vector2,
	radius: int = 6,
	border_w: int = 2,
	border_col: Color = GOLD_MID,
	bg_col: Color = Color("#141c2b"),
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

static func style_button(btn: Button, primary: bool = false) -> void:
	for k in ["normal", "hover", "pressed", "hover_pressed", "focus", "disabled"]:
		btn.remove_theme_stylebox_override(k)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		btn.remove_theme_color_override(ck)
	btn.theme_type_variation = &"PrimaryButton" if primary else &""
	set_interactive_cursor(btn, not btn.disabled)

static func style_danger_button(btn: Button) -> void:
	for k in ["normal", "hover", "pressed", "hover_pressed", "focus", "disabled"]:
		btn.remove_theme_stylebox_override(k)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		btn.remove_theme_color_override(ck)
	btn.theme_type_variation = &"DangerButton"
	set_interactive_cursor(btn, not btn.disabled)

static func build_theme() -> Theme:
	var t := Theme.new()
	var font_reg := build_font(false)
	var font_bold := build_font(true)
	var empty_focus := StyleBoxEmpty.new()
	t.default_font = font_reg
	t.default_font_size = 15
	t.set_color("font_color", "Label", INK_DARK)
	_register_base_controls(t, font_reg, font_bold, empty_focus)
	_register_core_buttons(t, font_bold, empty_focus)
	_register_unified_variations(t, font_bold)
	return t

static func _register_base_controls(t: Theme, font_reg: Font, font_bold: Font, empty_focus: StyleBoxEmpty) -> void:
	var btn_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)
	var btn_n := make_button_style(Color(1.0, 0.988, 0.957, 0.92), Color(0.604, 0.467, 0.22, 0.55), 7)
	btn_n.content_margin_left = 16; btn_n.content_margin_right = 16; btn_n.content_margin_top = 5; btn_n.content_margin_bottom = 5
	var btn_h := make_button_style(Color("#efe0bc"), GOLD_MID, 7)
	btn_h.content_margin_left = 16; btn_h.content_margin_right = 16; btn_h.content_margin_top = 5; btn_h.content_margin_bottom = 5
	var btn_p := btn_h
	var btn_d := make_button_style(Color(0.98, 0.96, 0.91, 0.45), Color(0.604, 0.467, 0.22, 0.26), 7)
	btn_d.content_margin_left = 16; btn_d.content_margin_right = 16; btn_d.content_margin_top = 5; btn_d.content_margin_bottom = 5
	var opt_n := make_button_style(Color("#fffdf6"), Color(0.604, 0.467, 0.22, 0.55), 6)
	opt_n.content_margin_left = 8; opt_n.content_margin_right = 8; opt_n.content_margin_top = 2; opt_n.content_margin_bottom = 2
	var opt_h := make_button_style(Color("#efe0bc"), GOLD_MID, 6)
	opt_h.content_margin_left = 8; opt_h.content_margin_right = 8; opt_h.content_margin_top = 2; opt_h.content_margin_bottom = 2
	var opt_p := opt_h
	var opt_d := make_button_style(Color(0.98, 0.96, 0.91, 0.45), Color(0.604, 0.467, 0.22, 0.26), 6)
	opt_d.content_margin_left = 8; opt_d.content_margin_right = 8; opt_d.content_margin_top = 2; opt_d.content_margin_bottom = 2
	for bcls in ["Button", "MenuButton"]:
		t.set_stylebox("normal", bcls, btn_n)
		t.set_stylebox("hover", bcls, btn_h)
		t.set_stylebox("pressed", bcls, btn_p)
		t.set_stylebox("hover_pressed", bcls, btn_p)
		t.set_stylebox("focus", bcls, empty_focus)
		t.set_stylebox("disabled", bcls, btn_d)
		t.set_font("font", bcls, font_bold)
		t.set_font_size("font_size", bcls, 13)
		t.set_color("font_color", bcls, INK_DARK)
		t.set_color("font_hover_color", bcls, INK_DARK)
		t.set_color("font_pressed_color", bcls, INK_DARK)
		t.set_color("font_hover_pressed_color", bcls, INK_DARK)
		t.set_color("font_focus_color", bcls, INK_DARK)
		t.set_color("font_disabled_color", bcls, btn_dis)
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
	var chk_on := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="3" fill="#c89f53" stroke="#7c5416" stroke-width="1.4"/><path d="M4.2 8.2L6.9 10.9L11.9 5.3" fill="none" stroke="#fffdf6" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>', 1.0)
	var chk_off := DPITexture.create_from_string('<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><rect x="1" y="1" width="14" height="14" rx="3" fill="#fffdf6" stroke="#9a7738" stroke-width="1.4"/></svg>', 1.0)
	t.set_icon("checked", "CheckBox", chk_on)
	t.set_icon("unchecked", "CheckBox", chk_off)
	t.set_icon("checked_disabled", "CheckBox", chk_on)
	t.set_icon("unchecked_disabled", "CheckBox", chk_off)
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
	ctx_panel.set_corner_radius_all(9)
	ctx_panel.content_margin_left = 5; ctx_panel.content_margin_right = 5
	ctx_panel.content_margin_top = 5; ctx_panel.content_margin_bottom = 5
	var ctx_hover := StyleBoxFlat.new()
	ctx_hover.bg_color = Color(0.784, 0.635, 0.345, 0.22)
	ctx_hover.border_color = Color(0.784, 0.635, 0.345, 0.48)
	ctx_hover.set_border_width_all(1)
	ctx_hover.set_corner_radius_all(6)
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
	var le_n := make_button_style(Color("#fffdf6"), Color(0.60, 0.47, 0.22, 0.58), 6)
	le_n.content_margin_left = 12; le_n.content_margin_right = 12; le_n.content_margin_top = 6; le_n.content_margin_bottom = 6
	var le_f := make_button_style(Color("#ffffff"), GOLD_MID, 6)
	le_f.content_margin_left = 12; le_f.content_margin_right = 12; le_f.content_margin_top = 6; le_f.content_margin_bottom = 6
	apply_shadow(le_f, 4.0, 0.0, Color(0.784, 0.635, 0.345, 0.36))
	var le_ro := make_button_style(Color(0.94, 0.90, 0.82, 0.7), Color(0.60, 0.47, 0.22, 0.35), 6)
	le_ro.content_margin_left = 12; le_ro.content_margin_right = 12; le_ro.content_margin_top = 6; le_ro.content_margin_bottom = 6
	t.set_font_size("font_size", "LineEdit", 14)
	t.set_stylebox("normal", "LineEdit", le_n)
	t.set_stylebox("focus", "LineEdit", le_f)
	t.set_stylebox("read_only", "LineEdit", le_ro)
	t.set_color("font_color", "LineEdit", INK_DARK)
	t.set_color("font_placeholder_color", "LineEdit", Color(0.396, 0.322, 0.231, 0.68))
	t.set_color("font_selected_color", "LineEdit", Color("#fffdf6"))
	t.set_color("selection_color", "LineEdit", Color("#9e6f1e"))
	t.set_color("caret_color", "LineEdit", INK_DARK)
	t.set_font_size("font_size", "TextEdit", 14)
	t.set_stylebox("normal", "TextEdit", le_n)
	t.set_stylebox("focus", "TextEdit", le_f)
	t.set_stylebox("read_only", "TextEdit", le_ro)
	t.set_color("font_color", "TextEdit", INK_DARK)
	t.set_color("font_placeholder_color", "TextEdit", Color(0.396, 0.322, 0.231, 0.68))
	t.set_color("font_selected_color", "TextEdit", Color("#fffdf6"))
	t.set_color("selection_color", "TextEdit", Color("#9e6f1e"))
	t.set_color("caret_color", "TextEdit", INK_DARK)

	# Warm parchment-gold HSlider (no colored left fill)
	var sl_track := StyleBoxFlat.new()
	sl_track.bg_color = Color(0.55, 0.42, 0.20, 0.25)
	sl_track.border_color = Color(0.54, 0.40, 0.165, 0.42)
	sl_track.set_border_width_all(1)
	sl_track.set_corner_radius_all(4)
	sl_track.content_margin_top = 2
	sl_track.content_margin_bottom = 2
	var sl_empty := StyleBoxEmpty.new()
	var knob := make_slider_knob(16, Color("#5e3f0f"), false)
	var knob_hi := make_slider_knob(16, Color("#5e3f0f"), true)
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
	var t_knob := make_slider_knob(13, Color("#2c1d07"), false)
	var t_knob_hi := make_slider_knob(13, Color("#2c1d07"), true)
	t.set_stylebox("slider", "TopbarSlider", tsl_track)
	t.set_stylebox("grabber_area", "TopbarSlider", sl_empty)
	t.set_stylebox("grabber_area_highlight", "TopbarSlider", sl_empty)
	t.set_icon("grabber", "TopbarSlider", t_knob)
	t.set_icon("grabber_highlight", "TopbarSlider", t_knob_hi)
	t.set_icon("grabber_disabled", "TopbarSlider", t_knob)

static func _register_core_buttons(t: Theme, font_bold: Font, empty_focus: StyleBoxEmpty) -> void:
	# Native Theme Type Variations (Godot equivalent of CSS utility classes)
	t.set_type_variation(&"PrimaryButton", &"Button")
	var pri_n := make_gradient_stylebox(Color("#d7b268"), Color("#b58d42"), GOLD_BRIGHT, 7, 0.72, 16, 5, false, true)
	var pri_h := make_gradient_stylebox(Color("#e6c67c"), Color("#c8a258"), GOLD_BRIGHT, 7, 0.72, 16, 5, false, true)
	var pri_p := pri_h
	var pri_d := make_gradient_stylebox(Color(0.843, 0.698, 0.408, 0.45), Color(0.710, 0.553, 0.259, 0.45), Color(0.902, 0.776, 0.486, 0.35), 7, 0.72, 16, 5)
	var pri_fg := Color("#1b1207")
	t.set_stylebox("normal", "PrimaryButton", pri_n)
	t.set_stylebox("hover", "PrimaryButton", pri_h)
	t.set_stylebox("pressed", "PrimaryButton", pri_p)
	t.set_stylebox("hover_pressed", "PrimaryButton", pri_p)
	t.set_stylebox("focus", "PrimaryButton", empty_focus)
	t.set_stylebox("disabled", "PrimaryButton", pri_d)
	t.set_font("font", "PrimaryButton", font_bold)
	t.set_font_size("font_size", "PrimaryButton", 13)
	t.set_color("font_color", "PrimaryButton", pri_fg)
	t.set_color("font_hover_color", "PrimaryButton", pri_fg)
	t.set_color("font_pressed_color", "PrimaryButton", pri_fg)
	t.set_color("font_hover_pressed_color", "PrimaryButton", pri_fg)
	t.set_color("font_focus_color", "PrimaryButton", pri_fg)
	t.set_color("font_disabled_color", "PrimaryButton", Color(pri_fg.r, pri_fg.g, pri_fg.b, 0.45))

	t.set_type_variation(&"DangerButton", &"Button")
	var dan_n := make_button_style(Color(1.0, 0.988, 0.957, 0.92), Color(0.722, 0.239, 0.239, 0.45), 7)
	var dan_h := make_button_style(Color("#f7e5e3"), Color(0.722, 0.239, 0.239, 0.72), 7)
	var dan_p := dan_h
	var dan_d := make_button_style(Color(1.0, 0.988, 0.957, 0.45), Color(0.722, 0.239, 0.239, 0.30), 7)
	for sb in [dan_n, dan_h, dan_d]:
		sb.content_margin_left = 16; sb.content_margin_right = 16; sb.content_margin_top = 5; sb.content_margin_bottom = 5
	var dan_fg := Color("#a82a2a")
	t.set_stylebox("normal", "DangerButton", dan_n)
	t.set_stylebox("hover", "DangerButton", dan_h)
	t.set_stylebox("pressed", "DangerButton", dan_p)
	t.set_stylebox("hover_pressed", "DangerButton", dan_p)
	t.set_stylebox("focus", "DangerButton", empty_focus)
	t.set_stylebox("disabled", "DangerButton", dan_d)
	t.set_font("font", "DangerButton", font_bold)
	t.set_font_size("font_size", "DangerButton", 13)
	t.set_color("font_color", "DangerButton", dan_fg)
	t.set_color("font_hover_color", "DangerButton", dan_fg)
	t.set_color("font_pressed_color", "DangerButton", dan_fg)
	t.set_color("font_hover_pressed_color", "DangerButton", dan_fg)
	t.set_color("font_focus_color", "DangerButton", dan_fg)
	t.set_color("font_disabled_color", "DangerButton", Color(0.659, 0.165, 0.165, 0.45))

	t.set_type_variation(&"SkipButton", &"Button")
	var sk_n := make_button_style(Color(0.05, 0.08, 0.14, 0.65), Color(0.902, 0.776, 0.486, 0.50), 999)
	sk_n.content_margin_left = 14; sk_n.content_margin_right = 14; sk_n.content_margin_top = 5; sk_n.content_margin_bottom = 5
	var sk_h := make_button_style(Color(0.10, 0.16, 0.27, 0.85), GOLD_BRIGHT, 999)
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

	t.set_type_variation(&"TopbarButton", &"Button")
	var tb_n := make_button_style(Color(1, 1, 1, 0.05), GOLD_DIM, 5)
	var tb_h := make_button_style(Color(0.784, 0.635, 0.345, 0.18), GOLD_MID, 5)
	var tb_p := tb_h
	var tb_d := make_button_style(Color(1, 1, 1, 0.025), Color(0.784, 0.635, 0.345, 0.15), 5)
	for sb in [tb_n, tb_h, tb_d]:
		sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 4; sb.content_margin_bottom = 4
	t.set_stylebox("normal", "TopbarButton", tb_n)
	t.set_stylebox("hover", "TopbarButton", tb_h)
	t.set_stylebox("pressed", "TopbarButton", tb_p)
	t.set_stylebox("hover_pressed", "TopbarButton", tb_p)
	t.set_stylebox("focus", "TopbarButton", empty_focus)
	t.set_stylebox("disabled", "TopbarButton", tb_d)
	t.set_font_size("font_size", "TopbarButton", 12)
	t.set_color("font_color", "TopbarButton", PARCHMENT_BG)
	t.set_color("font_hover_color", "TopbarButton", PARCHMENT_BG)
	t.set_color("font_pressed_color", "TopbarButton", PARCHMENT_BG)
	t.set_color("font_focus_color", "TopbarButton", PARCHMENT_BG)
	t.set_color("font_disabled_color", "TopbarButton", Color(PARCHMENT_BG.r, PARCHMENT_BG.g, PARCHMENT_BG.b, 0.45))

	t.set_type_variation(&"TopbarButtonActive", &"Button")
	var tba_n := make_button_style(Color("#c8a258"), GOLD_BRIGHT, 5)
	var tba_h := make_button_style(Color("#e6c67c"), Color("#f3d796"), 5)
	var tba_p := tba_h
	var tba_d := make_button_style(Color(0.784, 0.635, 0.345, 0.45), Color(0.902, 0.776, 0.486, 0.45), 5)
	for sb in [tba_n, tba_h, tba_d]:
		sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 4; sb.content_margin_bottom = 4
	t.set_stylebox("normal", "TopbarButtonActive", tba_n)
	t.set_stylebox("hover", "TopbarButtonActive", tba_h)
	t.set_stylebox("pressed", "TopbarButtonActive", tba_p)
	t.set_stylebox("hover_pressed", "TopbarButtonActive", tba_p)
	t.set_stylebox("focus", "TopbarButtonActive", empty_focus)
	t.set_stylebox("disabled", "TopbarButtonActive", tba_d)
	t.set_font("font", "TopbarButtonActive", font_bold)
	t.set_font_size("font_size", "TopbarButtonActive", 12)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color"]:
		t.set_color(ck, "TopbarButtonActive", Color("#1a1207"))
	t.set_color("font_disabled_color", "TopbarButtonActive", Color(0.102, 0.071, 0.027, 0.45))

	t.set_type_variation(&"TopbarButtonExp", &"Button")
	var tbe_n := make_button_style(Color(0.784, 0.635, 0.345, 0.22), GOLD_MID, 5)
	var tbe_h := make_button_style(Color(0.784, 0.635, 0.345, 0.34), GOLD_BRIGHT, 5)
	var tbe_p := tbe_h
	var tbe_d := make_button_style(Color(0.784, 0.635, 0.345, 0.10), Color(0.784, 0.635, 0.345, 0.25), 5)
	for sb in [tbe_n, tbe_h, tbe_d]:
		sb.content_margin_left = 10; sb.content_margin_right = 10; sb.content_margin_top = 4; sb.content_margin_bottom = 4
	t.set_stylebox("normal", "TopbarButtonExp", tbe_n)
	t.set_stylebox("hover", "TopbarButtonExp", tbe_h)
	t.set_stylebox("pressed", "TopbarButtonExp", tbe_p)
	t.set_stylebox("hover_pressed", "TopbarButtonExp", tbe_p)
	t.set_stylebox("focus", "TopbarButtonExp", empty_focus)
	t.set_stylebox("disabled", "TopbarButtonExp", tbe_d)
	t.set_font_size("font_size", "TopbarButtonExp", 12)
	t.set_color("font_color", "TopbarButtonExp", GOLD_BRIGHT)
	t.set_color("font_hover_color", "TopbarButtonExp", Color("#fff2cf"))
	t.set_color("font_pressed_color", "TopbarButtonExp", Color("#fff2cf"))
	t.set_color("font_focus_color", "TopbarButtonExp", GOLD_BRIGHT)
	t.set_color("font_disabled_color", "TopbarButtonExp", Color(GOLD_BRIGHT.r, GOLD_BRIGHT.g, GOLD_BRIGHT.b, 0.45))

	t.set_type_variation(&"HudToggleButton", &"Button")
	var ht_n := make_button_style(Color(1.0, 0.98, 0.925, 0.85), Color(0.604, 0.467, 0.220, 0.40), 6)
	var ht_h := make_button_style(Color("#f6e3b4"), Color("#b3873a"), 6)
	var ht_p := ht_h
	var ht_d := make_button_style(Color(0.95, 0.92, 0.85, 0.48), Color(0.604, 0.467, 0.220, 0.22), 6)
	for sb in [ht_n, ht_h, ht_d]:
		sb.content_margin_left = 8; sb.content_margin_right = 8; sb.content_margin_top = 2; sb.content_margin_bottom = 2
	t.set_stylebox("normal", "HudToggleButton", ht_n)
	t.set_stylebox("hover", "HudToggleButton", ht_h)
	t.set_stylebox("pressed", "HudToggleButton", ht_p)
	t.set_stylebox("hover_pressed", "HudToggleButton", ht_p)
	t.set_stylebox("focus", "HudToggleButton", empty_focus)
	t.set_stylebox("disabled", "HudToggleButton", ht_d)
	t.set_font("font", "HudToggleButton", font_bold)
	t.set_font_size("font_size", "HudToggleButton", 12)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color"]:
		t.set_color(ck, "HudToggleButton", Color("#6b450c"))
	t.set_color("font_disabled_color", "HudToggleButton", Color(0.42, 0.27, 0.05, 0.45))

	t.set_type_variation(&"HudIconButton", &"Button")
	var hi_n := make_button_style(Color("#f3e4be"), Color("#b3873a"), 9)
	apply_shadow(hi_n, 18.0, 6.0, Color(0, 0, 0, 0.30))
	var hi_h := make_button_style(Color("#faecc8"), Color("#d4a64a"), 9)
	apply_shadow(hi_h, 20.0, 8.0, Color(0, 0, 0, 0.36))
	var hi_p := hi_h
	var hi_d := make_button_style(Color("#f3e4be"), Color("#b3873a"), 9)
	for sb in [hi_n, hi_h, hi_d]:
		sb.content_margin_left = 12; sb.content_margin_right = 12
	t.set_stylebox("normal", "HudIconButton", hi_n)
	t.set_stylebox("hover", "HudIconButton", hi_h)
	t.set_stylebox("pressed", "HudIconButton", hi_p)
	t.set_stylebox("hover_pressed", "HudIconButton", hi_p)
	t.set_stylebox("focus", "HudIconButton", empty_focus)
	t.set_stylebox("disabled", "HudIconButton", hi_d)
	t.set_font("font", "HudIconButton", font_bold)
	t.set_font_size("font_size", "HudIconButton", 13)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		t.set_color(ck, "HudIconButton", Color("#2b1d0e"))

	t.set_type_variation(&"SeaCmdButton", &"Button")
	var sc_n := make_button_style(Color("#ead5a7"), Color("#b3873a"), 7)
	var sc_h := make_button_style(Color("#faf0d7"), Color("#d4a64a"), 7)
	var sc_p := sc_h
	# Pre-composited over dark navy bar (#0e182a)
	var sc_d := make_button_style(Color("#706b60"), Color("#564d3b"), 7)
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
	var scp_n := make_gradient_stylebox(Color("#dfb862"), Color("#b88d3a"), Color("#f6dc9b"), 7, 1, 10, 4, false, true)
	var scp_h := make_gradient_stylebox(Color("#f1d488"), Color("#cfa54d"), Color("#ffe7a8"), 7, 1, 10, 4, false, true)
	var scp_p := scp_h
	var scp_d := make_button_style(Color("#6a5c3c"), Color("#70664c"), 7)
	scp_d.content_margin_left = 10; scp_d.content_margin_right = 10; scp_d.content_margin_top = 4; scp_d.content_margin_bottom = 4
	t.set_stylebox("normal", "SeaCmdButtonPrimary", scp_n)
	t.set_stylebox("hover", "SeaCmdButtonPrimary", scp_h)
	t.set_stylebox("pressed", "SeaCmdButtonPrimary", scp_p)
	t.set_stylebox("hover_pressed", "SeaCmdButtonPrimary", scp_p)
	t.set_stylebox("focus", "SeaCmdButtonPrimary", empty_focus)
	t.set_stylebox("disabled", "SeaCmdButtonPrimary", scp_d)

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

static func _set_btn_variation(
	t: Theme,
	vname: StringName,
	bg_n: Color, bg_h: Color, bg_p: Color, bg_d: Color,
	bd_n: Color, bd_h: Color, bd_p: Color, bd_d: Color,
	fg: Color, fg_h: Color, fg_p: Color, fg_d: Color,
	rad: int, mx: int, my: int, fsize: int, fnt: Font,
	bw: int = 1, bw_left: int = -1,
	sh_n: Array = [], sh_h: Array = [], sh_p: Array = []
) -> void:
	t.set_type_variation(vname, &"Button")
	var specs := [[bg_n, bd_n, sh_n], [bg_h, bd_h, sh_h], [bg_h, bd_h, sh_h], [bg_d, bd_d, []]]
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
	t.set_stylebox("normal", vname, sbs[0])
	t.set_stylebox("hover", vname, sbs[1])
	t.set_stylebox("pressed", vname, sbs[1])
	t.set_stylebox("hover_pressed", vname, sbs[1])
	t.set_stylebox("focus", vname, StyleBoxEmpty.new())
	t.set_stylebox("disabled", vname, sbs[3])
	if fnt != null:
		t.set_font("font", vname, fnt)
	t.set_font_size("font_size", vname, fsize)
	t.set_color("font_color", vname, fg)
	t.set_color("font_hover_color", vname, fg_h)
	t.set_color("font_pressed_color", vname, fg_h)
	t.set_color("font_hover_pressed_color", vname, fg_h)
	t.set_color("font_focus_color", vname, fg)
	t.set_color("font_disabled_color", vname, fg_d)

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

static func _register_unified_variations(t: Theme, font_bold: Font) -> void:
	var font_reg := build_font(false)
	var empty_focus := StyleBoxEmpty.new()
	_register_unified_buttons(t, font_bold, font_reg, empty_focus)
	_register_unified_panels_and_pills(t, font_bold, font_reg)
	_register_feature_variations(t, font_bold, font_reg, empty_focus)

static func _register_unified_buttons(t: Theme, font_bold: Font, font_reg: Font, empty_focus: StyleBoxEmpty) -> void:
	var ink_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)
	var pri_fg := Color("#1b1207")
	var dan_fg := Color("#a82a2a")

	# Unified Workbench & Action Buttons (normal + compact variants, primary with gold gradient)
	_set_btn_variation(t, &"WorkbenchButton",
		Color(1.0, 0.988, 0.957, 0.92), Color("#efe0bc"), Color("#e2cea0"), Color(1.0, 0.988, 0.957, 0.45),
		Color(0.604, 0.467, 0.220, 0.55), GOLD_MID, Color("#9e6f1e"), Color(0.604, 0.467, 0.220, 0.32),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 7, 16, 4, 13, font_bold)
	for pspec in [[&"PrimaryWorkbenchButton", 7, 16, 4, 13], [&"PrimaryCompactButton", 6, 10, 2, 12]]:
		var pv: StringName = pspec[0]; var pr: int = pspec[1]; var pmx: int = pspec[2]; var pmy: int = pspec[3]; var pfs: int = pspec[4]
		t.set_type_variation(pv, &"Button")
		t.set_stylebox("normal", pv, make_gradient_stylebox(Color("#d7b268"), Color("#b58d42"), GOLD_BRIGHT, pr, 0.72, pmx, pmy, false, true))
		var ph_sb := make_gradient_stylebox(Color("#e6c67c"), Color("#c8a258"), GOLD_BRIGHT, pr, 0.72, pmx, pmy, false, true)
		t.set_stylebox("hover", pv, ph_sb)
		t.set_stylebox("pressed", pv, ph_sb)
		t.set_stylebox("hover_pressed", pv, ph_sb)
		t.set_stylebox("focus", pv, empty_focus)
		t.set_stylebox("disabled", pv, make_gradient_stylebox(Color(0.843, 0.698, 0.408, 0.45), Color(0.710, 0.553, 0.259, 0.45), Color(0.902, 0.776, 0.486, 0.32), pr, 0.72, pmx, pmy))
		t.set_font("font", pv, font_bold)
		t.set_font_size("font_size", pv, pfs)
		for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color"]:
			t.set_color(ck, pv, pri_fg)
		t.set_color("font_disabled_color", pv, Color(pri_fg.r, pri_fg.g, pri_fg.b, 0.45))
	_set_btn_variation(t, &"DangerWorkbenchButton",
		Color(1.0, 0.988, 0.957, 0.92), Color("#f7e5e3"), Color("#efd1ce"), Color(1.0, 0.988, 0.957, 0.45),
		Color(0.722, 0.239, 0.239, 0.45), Color(0.722, 0.239, 0.239, 0.72), Color("#a82a2a"), Color(0.722, 0.239, 0.239, 0.32),
		dan_fg, dan_fg, Color("#8e1f1f"), Color(dan_fg.r, dan_fg.g, dan_fg.b, 0.45), 7, 16, 4, 13, font_bold)
	_set_btn_variation(t, &"CompactButton",
		Color(1.0, 0.988, 0.957, 0.92), Color("#efe0bc"), Color("#e2cea0"), Color(1.0, 0.988, 0.957, 0.45),
		Color(0.604, 0.467, 0.220, 0.55), GOLD_MID, Color("#9e6f1e"), Color(0.604, 0.467, 0.220, 0.32),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 6, 10, 2, 12, font_bold)
	_set_btn_variation(t, &"DangerCompactButton",
		Color(1.0, 0.988, 0.957, 0.92), Color("#f7e5e3"), Color("#efd1ce"), Color(1.0, 0.988, 0.957, 0.45),
		Color(0.722, 0.239, 0.239, 0.45), Color(0.722, 0.239, 0.239, 0.72), Color("#a82a2a"), Color(0.722, 0.239, 0.239, 0.32),
		dan_fg, dan_fg, Color("#8e1f1f"), Color(dan_fg.r, dan_fg.g, dan_fg.b, 0.45), 6, 10, 2, 12, font_bold)

	# Modal Header Close / Action Button
	_set_btn_variation(t, &"ModalHeaderButton",
		Color(1, 1, 1, 0.05), Color(0.784, 0.635, 0.345, 0.18), Color(0.784, 0.635, 0.345, 0.28), Color(1, 1, 1, 0.03),
		GOLD_DIM, GOLD_MID, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.18),
		PARCHMENT_BG, PARCHMENT_BG, PARCHMENT_BG, Color(PARCHMENT_BG.r, PARCHMENT_BG.g, PARCHMENT_BG.b, 0.45), 5, 12, 4, 13, font_bold)

	# Unified Tab Buttons
	var tab_dis := Color(0.45, 0.36, 0.24, 0.45)
	_set_btn_variation(t, &"TabButton",
		Color("#fffdf6"), Color("#f2e2be"), Color("#e5d0a1"), Color(0.95, 0.92, 0.85, 0.48),
		Color(0.60, 0.47, 0.22, 0.45), GOLD_MID, Color("#9e6f1e"), Color(0.60, 0.47, 0.22, 0.22),
		INK_DARK, INK_DARK, INK_DARK, tab_dis, 6, 12, 3, 13, font_bold)
	_set_btn_variation(t, &"TabButtonActive",
		NAVY_MID, Color("#173052"), Color("#0d1d33"), Color(0.95, 0.92, 0.85, 0.48),
		GOLD_MID, GOLD_BRIGHT, GOLD_MID, Color(0.60, 0.47, 0.22, 0.22),
		GOLD_BRIGHT, Color("#f4d996"), Color("#f4d996"), tab_dis, 6, 12, 3, 13, font_bold)
	_set_btn_variation(t, &"CompactTabButton",
		Color("#fffdf6"), Color("#f2e2be"), Color("#e5d0a1"), Color(0.95, 0.92, 0.85, 0.48),
		Color(0.60, 0.47, 0.22, 0.45), GOLD_MID, Color("#9e6f1e"), Color(0.60, 0.47, 0.22, 0.22),
		INK_DARK, INK_DARK, INK_DARK, tab_dis, 6, 9, 3, 12, font_bold)
	_set_btn_variation(t, &"CompactTabButtonActive",
		NAVY_MID, Color("#173052"), Color("#0d1d33"), Color(0.95, 0.92, 0.85, 0.48),
		GOLD_MID, GOLD_BRIGHT, GOLD_MID, Color(0.60, 0.47, 0.22, 0.22),
		GOLD_BRIGHT, Color("#f4d996"), Color("#f4d996"), tab_dis, 6, 9, 3, 12, font_bold)

	# Unified Row Cards
	_set_btn_variation(t, &"RowCard",
		Color(1.0, 0.992, 0.965, 0.84), Color("#f2e4c4"), Color("#e8d5ab"), Color(0.95, 0.92, 0.85, 0.42),
		Color(0.24, 0.16, 0.09, 0.20), GOLD_MID, Color("#9e6f1e"), Color(0.24, 0.16, 0.09, 0.12),
		INK_DARK, INK_DARK, INK_DARK, Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.42), 8, 12, 9, 14, font_reg)
	_set_btn_variation(t, &"RowCardSelected",
		Color("#e9d5a8"), Color("#e3cb96"), Color("#dac086"), Color(0.95, 0.92, 0.85, 0.42),
		Color("#9e6f1e"), Color("#9e6f1e"), Color("#855b14"), Color(0.24, 0.16, 0.09, 0.12),
		INK_DARK, INK_DARK, INK_DARK, Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.42), 8, 12, 9, 14, font_reg, 1, 4)

	# Unified Filter Chips & Sort Tabs (delegate_port_modal + person_picker_modal + expedition_modal, .uw2-cargo-chip)
	_set_btn_variation(t, &"ChipButton",
		Color(1.0, 0.992, 0.965, 0.88), Color("#f3e4c2"), Color("#e6d0a0"), Color(0.95, 0.92, 0.85, 0.45),
		Color(0.604, 0.467, 0.220, 0.38), GOLD_MID, Color("#9e6f1e"), Color(0.604, 0.467, 0.220, 0.22),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 999, 11, 3, 12, font_bold)
	_set_btn_variation(t, &"ChipButtonActive",
		Color("#c89f53"), Color("#d7b268"), Color("#b38a40"), Color(0.784, 0.624, 0.325, 0.45),
		GOLD_MID, GOLD_BRIGHT, Color("#9e6f1e"), Color(0.604, 0.467, 0.220, 0.25),
		pri_fg, pri_fg, pri_fg, ink_dis, 999, 11, 3, 12, font_bold)
	_set_btn_variation(t, &"NavyChipButtonActive",
		NAVY_MID, Color("#183052"), Color("#0d1d33"), Color(0.09, 0.16, 0.27, 0.45),
		GOLD_MID, GOLD_BRIGHT, GOLD_MID, Color(0.784, 0.635, 0.345, 0.30),
		GOLD_BRIGHT, Color("#f4d996"), Color("#f4d996"), ink_dis, 999, 11, 3, 12, font_bold)
	_set_btn_variation(t, &"SortTabButton",
		Color("#f4e8ce"), Color("#ebd9b3"), Color("#dfc796"), Color(0.95, 0.92, 0.85, 0.45),
		Color("#cdb78a"), GOLD_MID, Color("#9e6f1e"), Color(0.604, 0.467, 0.220, 0.25),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 6, 10, 4, 12, font_reg)
	_set_btn_variation(t, &"SortTabButtonActive",
		Color("#1d3354"), Color("#243f66"), Color("#132540"), Color(0.11, 0.20, 0.33, 0.45),
		Color("#d4af5a"), GOLD_BRIGHT, GOLD_MID, Color(0.784, 0.635, 0.345, 0.30),
		Color("#fff3cf"), Color("#fff3cf"), Color("#fff3cf"), ink_dis, 6, 10, 4, 12, font_bold)

	# Settings Navigation Button (split active/inactive variations so clicking/holding never hides icons or flashes wrong colors)
	t.set_type_variation(&"SettingsNavButton", &"Button")
	var sn_n := StyleBoxFlat.new()
	sn_n.bg_color = Color(0, 0, 0, 0); sn_n.border_color = Color(0, 0, 0, 0); sn_n.set_border_width_all(1); sn_n.set_corner_radius_all(8)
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
	var sna_n := make_gradient_stylebox(Color("#1b3152"), Color("#11213a"), Color(0.831, 0.659, 0.337, 0.55), 8, 0.72, 12, 8, false, false, 6.0, 2.0, Color(0.06, 0.11, 0.19, 0.18))
	var sna_h := make_gradient_stylebox(Color("#213b62"), Color("#152946"), Color(0.886, 0.729, 0.439, 0.65), 8, 0.72, 12, 8, false, false, 6.0, 2.0, Color(0.06, 0.11, 0.19, 0.22))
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

	# Battle HUD Command & Signal Pill Buttons
	var cmd_hi_bg := Color(0.784, 0.635, 0.345, 0.34)
	var cmd_hi_bd := Color("#9e6f1e")
	_set_btn_variation(t, &"BattleCmdButton",
		Color(1.0, 0.992, 0.965, 0.88), cmd_hi_bg, cmd_hi_bg, Color(1.0, 0.992, 0.965, 0.36),
		Color(0.24, 0.16, 0.09, 0.24), cmd_hi_bd, cmd_hi_bd, Color(0.24, 0.16, 0.09, 0.12),
		INK_DARK, INK_DARK, INK_DARK, Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.36), 7, 12, 7, 14, font_bold)
	_set_btn_variation(t, &"BattleCmdButtonSelected",
		cmd_hi_bg, cmd_hi_bg, cmd_hi_bg, Color(1.0, 0.992, 0.965, 0.36),
		cmd_hi_bd, cmd_hi_bd, cmd_hi_bd, Color(0.24, 0.16, 0.09, 0.12),
		INK_DARK, INK_DARK, INK_DARK, Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.36), 7, 12, 7, 14, font_bold, 1)
	# Mobile Touch Assist Pills & D-Pad
	_set_btn_variation(t, &"TouchPill",
		Color(0.035, 0.075, 0.133, 0.84), Color(0.078, 0.141, 0.235, 0.92), Color(0.784, 0.635, 0.345, 0.34), Color(0.035, 0.075, 0.133, 0.45),
		Color(0.784, 0.635, 0.345, 0.52), GOLD_BRIGHT, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		PARCHMENT_BG, PARCHMENT_BG, GOLD_BRIGHT, Color(PARCHMENT_BG.r, PARCHMENT_BG.g, PARCHMENT_BG.b, 0.45), 999, 11, 5, 12, font_bold)
	_set_btn_variation(t, &"TouchPillActive",
		Color(0.784, 0.635, 0.345, 0.34), Color(0.784, 0.635, 0.345, 0.40), Color(0.784, 0.635, 0.345, 0.40), Color(0.784, 0.635, 0.345, 0.18),
		GOLD_BRIGHT, GOLD_BRIGHT, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		GOLD_BRIGHT, GOLD_BRIGHT, GOLD_BRIGHT, Color(GOLD_BRIGHT.r, GOLD_BRIGHT.g, GOLD_BRIGHT.b, 0.45), 999, 11, 5, 12, font_bold)
	_set_btn_variation(t, &"TouchDpadBtn",
		Color(0.035, 0.075, 0.133, 0.72), Color(0.078, 0.141, 0.235, 0.84), Color(0.784, 0.635, 0.345, 0.45), Color(0.035, 0.075, 0.133, 0.40),
		Color(0.784, 0.635, 0.345, 0.62), GOLD_BRIGHT, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		GOLD_BRIGHT, GOLD_BRIGHT, GOLD_BRIGHT, Color(GOLD_BRIGHT.r, GOLD_BRIGHT.g, GOLD_BRIGHT.b, 0.40), 10, 0, 0, 18, font_bold)
	_set_btn_variation(t, &"TouchDpadBtnActive",
		Color(0.784, 0.635, 0.345, 0.45), Color(0.784, 0.635, 0.345, 0.45), Color(0.784, 0.635, 0.345, 0.45), Color(0.784, 0.635, 0.345, 0.20),
		GOLD_BRIGHT, GOLD_BRIGHT, GOLD_BRIGHT, Color(0.784, 0.635, 0.345, 0.24),
		GOLD_BRIGHT, GOLD_BRIGHT, GOLD_BRIGHT, Color(GOLD_BRIGHT.r, GOLD_BRIGHT.g, GOLD_BRIGHT.b, 0.40), 10, 0, 0, 18, font_bold)
	_set_btn_variation(t, &"BattleSigOk",
		Color(0.141, 0.459, 0.267, 0.14), Color(0.141, 0.459, 0.267, 0.22), Color(0.141, 0.459, 0.267, 0.30), Color(0.141, 0.459, 0.267, 0.08),
		Color(0.141, 0.459, 0.267, 0.46), Color(0.141, 0.459, 0.267, 0.65), Color(0.141, 0.459, 0.267, 0.72), Color(0.141, 0.459, 0.267, 0.22),
		Color("#1e643a"), Color("#1e643a"), Color("#1e643a"), ink_dis, 999, 10, 3, 12, font_bold)
	_set_btn_variation(t, &"BattleSigOn",
		Color(0.784, 0.635, 0.345, 0.24), Color(0.784, 0.635, 0.345, 0.34), Color(0.784, 0.635, 0.345, 0.42), Color(0.784, 0.635, 0.345, 0.10),
		Color(0.604, 0.467, 0.220, 0.56), GOLD_MID, Color("#855b14"), Color(0.604, 0.467, 0.220, 0.24),
		Color("#6b450c"), Color("#6b450c"), Color("#6b450c"), ink_dis, 999, 10, 3, 12, font_bold)
	_set_btn_variation(t, &"BattleSigDanger",
		Color(0.722, 0.239, 0.239, 0.15), Color(0.722, 0.239, 0.239, 0.24), Color(0.722, 0.239, 0.239, 0.32), Color(0.722, 0.239, 0.239, 0.08),
		Color(0.722, 0.239, 0.239, 0.48), Color(0.722, 0.239, 0.239, 0.68), Color("#a82a2a"), Color(0.722, 0.239, 0.239, 0.22),
		Color("#a32626"), Color("#a32626"), Color("#a32626"), ink_dis, 999, 10, 3, 12, font_bold)

	# World HUD Buttons (TL Hero Card, Bottom-Right Command Buttons, 4x3 Port Buildings)
	t.set_type_variation(&"HudCardButton", &"Button")
	t.set_stylebox("normal", "HudCardButton", make_gradient_stylebox(Color(0.965, 0.925, 0.831, 0.96), Color(0.910, 0.855, 0.722, 0.96), GOLD_MID, 10, 1.3, 14, 10, false, true, 24.0, 8.0, Color(0, 0, 0, 0.35)))
	var hcb_h := make_gradient_stylebox(Color(0.976, 0.941, 0.855, 0.98), Color(0.929, 0.878, 0.753, 0.98), GOLD_BRIGHT, 10, 1.3, 14, 10, false, true, 28.0, 10.0, Color(0, 0, 0, 0.42))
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
	t.set_stylebox("normal", "HudCmdButton", make_gradient_stylebox(Color("#f8eed6"), Color("#e8d5a8"), Color("#b3873a"), 9, 1.0, 12, 4, false, true, 18.0, 6.0, Color(0, 0, 0, 0.32)))
	var hcmd_h := make_gradient_stylebox(Color("#fff6e0"), Color("#f2dfb2"), Color("#d4a64a"), 9, 1.0, 12, 4, false, true, 22.0, 8.0, Color(0, 0, 0, 0.38))
	t.set_stylebox("hover", "HudCmdButton", hcmd_h)
	t.set_stylebox("pressed", "HudCmdButton", hcmd_h)
	t.set_stylebox("hover_pressed", "HudCmdButton", hcmd_h)
	t.set_stylebox("focus", "HudCmdButton", empty_focus)
	t.set_stylebox("disabled", "HudCmdButton", t.get_stylebox("normal", "HudCmdButton"))
	t.set_font("font", "HudCmdButton", font_bold)
	t.set_font_size("font_size", "HudCmdButton", 15)
	for ck in ["font_color", "font_hover_color", "font_pressed_color", "font_hover_pressed_color", "font_focus_color", "font_disabled_color"]:
		t.set_color(ck, "HudCmdButton", Color("#2b1d0e"))

	_set_btn_variation(t, &"HudPortBtn",
		Color(1, 0.988, 0.957, 0.90), Color("#f6e3b4"), Color("#ebd39c"), Color(0.97, 0.95, 0.90, 0.72),
		Color(0.604, 0.467, 0.220, 0.45), Color("#b3873a"), Color("#9e6f1e"), Color(0.604, 0.467, 0.220, 0.28),
		INK_DARK, INK_DARK, INK_DARK, Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.55), 6, 2, 4, 12, font_bold)
	# Absent port building button .uw2-pm-btn.absent (1px dashed border)
	t.set_type_variation(&"HudPortBtnAbsent", &"Button")
	var absent_svg := '<svg xmlns="http://www.w3.org/2000/svg" width="84" height="52" viewBox="0 0 84 52"><rect x="0.5" y="0.5" width="83" height="51" rx="6" fill="#f5eee0" fill-opacity="0.45" stroke="#9a7738" stroke-opacity="0.45" stroke-width="1" stroke-dasharray="4 3"/></svg>'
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
	# Compact capsule action buttons inside top-left status pills (standard global button hover palette)
	_set_btn_variation(t, &"StatusPillAct",
		Color(1.0, 0.988, 0.957, 0.92), Color("#efe0bc"), Color("#e2cea0"), Color(1.0, 0.988, 0.957, 0.45),
		Color(0.604, 0.467, 0.220, 0.55), GOLD_MID, Color("#9e6f1e"), Color(0.604, 0.467, 0.220, 0.32),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 999, 10, 0, 12, font_bold)
	_set_btn_variation(t, &"StatusPillActDanger",
		Color(1.0, 0.988, 0.988, 0.92), Color(0.722, 0.239, 0.239, 0.16), Color(0.722, 0.239, 0.239, 0.26), Color(1.0, 0.96, 0.96, 0.55),
		Color(0.722, 0.239, 0.239, 0.48), Color("#b83d3d"), Color("#9c2d2d"), Color(0.722, 0.239, 0.239, 0.24),
		Color("#8c2323"), Color("#8c2323"), Color("#701717"), ink_dis, 999, 10, 0, 12, font_bold)

static func _register_unified_panels_and_pills(t: Theme, font_bold: Font, font_reg: Font) -> void:
	var ink_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)
	# Unified Panels, Modals, Cards, Boxes, Badges, Map Frames
	t.set_type_variation(&"ModalPanel", &"PanelContainer")
	t.set_stylebox("panel", "ModalPanel", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1.3, 2, 2, false, false, 36.0, 14.0, Color(0, 0, 0, 0.55)))
	var mh_sb := _set_panel_variation(t, &"ModalHeader", NAVY_MID, GOLD_DIM, 0, 20, 11, 0)
	mh_sb.border_width_bottom = 1; mh_sb.corner_radius_top_left = 8; mh_sb.corner_radius_top_right = 8; mh_sb.content_margin_right = 18
	var mb_sb := _set_panel_variation(t, &"ModalBanner", Color(0.24, 0.16, 0.09, 0.08), Color(0.24, 0.16, 0.09, 0.16), 0, 18, 8, 0)
	mb_sb.border_width_bottom = 1
	var mf_sb := _set_panel_variation(t, &"ModalFooter", Color(0.24, 0.16, 0.09, 0.08), Color(0.24, 0.16, 0.09, 0.16), 0, 18, 10, 0)
	mf_sb.border_width_top = 1; mf_sb.corner_radius_bottom_left = 8; mf_sb.corner_radius_bottom_right = 8
	var tb_sb := _set_panel_variation(t, &"TopbarBg", NAVY_BAR, GOLD_DIM, 0, 14, 0, 0, [10.0, 2.0, Color(0, 0, 0, 0.45)])
	tb_sb.border_width_bottom = 1
	_set_panel_variation(t, &"PauseBadge", Color(0.05, 0.11, 0.20, 0.88), GOLD_MID, 999, 14, 4, 1, [12.0, 4.0, Color(0, 0, 0, 0.35)])
	# Unified Action Boxes (solid translucent cream .uw2-action-box — NO gradients!)
	_set_panel_variation(t, &"ActionBox", Color(1.0, 0.992, 0.965, 0.88), Color(0.24, 0.16, 0.09, 0.22), 8, 14, 12, 1)
	_set_panel_variation(t, &"ActionBoxCompact", Color(1.0, 0.992, 0.965, 0.88), Color(0.24, 0.16, 0.09, 0.22), 8, 14, 8, 1)
	_set_panel_variation(t, &"EquipSlot", Color(1.0, 0.988, 0.957, 0.72), Color(0.604, 0.467, 0.220, 0.35), 8, 10, 8, 1)
	_set_panel_variation(t, &"EquipSlotFilled", Color(0.969, 0.910, 0.761, 0.90), GOLD_MID, 8, 10, 8, 1)
	t.set_type_variation(&"EmptyDashedBox", &"PanelContainer")
	var empty_svg := '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64"><rect x="0.5" y="0.5" width="95" height="63" rx="8" fill="#fffdf6" fill-opacity="0.55" stroke="#9a7738" stroke-opacity="0.35" stroke-width="1" stroke-dasharray="4 3"/></svg>'
	var empty_sb := StyleBoxTexture.new()
	empty_sb.texture = DPITexture.create_from_string(empty_svg, 1.0)
	empty_sb.texture_margin_left = 12; empty_sb.texture_margin_right = 12
	empty_sb.texture_margin_top = 12; empty_sb.texture_margin_bottom = 12
	empty_sb.content_margin_left = 14; empty_sb.content_margin_right = 14
	empty_sb.content_margin_top = 18; empty_sb.content_margin_bottom = 18
	empty_sb.axis_stretch_horizontal = StyleBoxTexture.AXIS_STRETCH_MODE_TILE
	empty_sb.axis_stretch_vertical = StyleBoxTexture.AXIS_STRETCH_MODE_TILE
	t.set_stylebox("panel", "EmptyDashedBox", empty_sb)
	t.set_type_variation(&"HudCardCompact", &"PanelContainer")
	t.set_stylebox("panel", "HudCardCompact", make_gradient_stylebox(Color(0.965, 0.925, 0.831, 0.96), Color(0.910, 0.855, 0.722, 0.96), GOLD_MID, 10, 1.3, 11, 10, false, true, 24.0, 8.0, Color(0, 0, 0, 0.35)))
	_set_panel_variation(t, &"HudCompassCard", Color("#f7eed8", 0.96), GOLD_MID, 999, 8, 8, 1, [24.0, 8.0, Color(0, 0, 0, 0.35)])
	_set_panel_variation(t, &"HudDialCircle", Color(1.0, 0.985, 0.935, 0.95), Color("#b3873a"), 13, 0, 0, 1)
	_set_panel_variation(t, &"SeaBadgeNight", Color("#1d2b45"), Color(0.831, 0.651, 0.290, 0.72), 8, 3, 0, 1, [6.0, 2.0, Color(0, 0, 0, 0.35)])
	_set_panel_variation(t, &"SeaBadgeOk", Color("#247544"), Color("#9be0b5"), 8, 3, 0, 1, [6.0, 2.0, Color(0, 0, 0, 0.35)])
	_set_btn_variation(t, &"SeaCtxButton",
		Color("#cfa64e"), Color("#e7c981"), Color("#b98e3a"), Color(0.812, 0.651, 0.306, 0.42),
		Color("#ffe399"), Color("#fff2be"), Color("#ffe399"), Color(1.0, 0.890, 0.600, 0.35),
		Color("#1f1407"), Color("#1f1407"), Color("#1f1407"), Color(0.122, 0.078, 0.027, 0.45), 7, 10, 4, 13, font_bold, 1, -1,
		[14.0, 0.0, Color(0.953, 0.812, 0.471, 0.55)], [18.0, 0.0, Color(0.953, 0.812, 0.471, 0.72)], [])
	_set_panel_variation(t, &"SettingsSection", Color(1.0, 0.988, 0.949, 0.72), Color(0.604, 0.467, 0.220, 0.28), 10, 14, 12, 1, [3.0, 1.0, Color(0.361, 0.259, 0.110, 0.06)])
	_set_btn_variation(t, &"TutListItem",
		Color(1.0, 0.988, 0.957, 0.72), Color(0.949, 0.878, 0.706, 0.85), Color("#e6cf98"), Color(0.95, 0.92, 0.85, 0.42),
		Color(0.549, 0.424, 0.204, 0.32), GOLD_MID, Color("#9e6f1e"), Color(0.549, 0.424, 0.204, 0.16),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 7, 12, 8, 13, font_bold)
	_set_btn_variation(t, &"TutListItemActive",
		Color("#142847"), Color("#1b355c"), Color("#0f1f38"), Color(0.08, 0.16, 0.28, 0.55),
		GOLD_MID, GOLD_BRIGHT, GOLD_MID, Color(0.784, 0.635, 0.345, 0.35),
		Color("#f6e7c4"), Color("#fff2d4"), Color("#f6e7c4"), Color(0.965, 0.906, 0.769, 0.55), 7, 12, 8, 13, font_bold)
	var sr_sb := _set_panel_variation(t, &"SettingsRail", Color(0.910, 0.851, 0.729, 0.65), Color(0.541, 0.400, 0.165, 0.24), 0, 10, 14, 0)
	sr_sb.border_width_right = 1; sr_sb.corner_radius_bottom_left = 8
	var str_sb := _set_panel_variation(t, &"SettingsTopRail", Color(0.910, 0.855, 0.725, 0.92), Color(0.604, 0.467, 0.220, 0.30), 0, 10, 8, 0)
	str_sb.border_width_bottom = 1
	_set_panel_variation(t, &"SpeechBox", Color(1.0, 0.988, 0.949, 0.72), Color(0.604, 0.467, 0.220, 0.24), 6, 10, 8, 1)
	_set_panel_variation(t, &"WarnSpeechBox", Color(0.722, 0.239, 0.239, 0.10), Color(0.722, 0.239, 0.239, 0.38), 6, 10, 7, 1)
	_set_panel_variation(t, &"MiniKpiCard", Color(0.24, 0.16, 0.09, 0.04), Color(0.604, 0.467, 0.220, 0.16), 6, 8, 6, 1)
	t.set_type_variation(&"HudCard", &"PanelContainer")
	t.set_stylebox("panel", "HudCard", make_gradient_stylebox(Color(0.965, 0.925, 0.831, 0.96), Color(0.910, 0.855, 0.722, 0.96), GOLD_MID, 10, 1.3, 14, 10, false, true, 24.0, 8.0, Color(0, 0, 0, 0.35)))
	_set_panel_variation(t, &"HudCardDark", NAVY_BAR, GOLD_MID, 8, 8, 6, 1, [16.0, 6.0, Color(0, 0, 0, 0.38)])
	_set_panel_variation(t, &"ToastCard", NAVY_BAR, GOLD_MID, 8, 18, 7, 1, [18.0, 6.0, Color(0, 0, 0, 0.40)])
	_set_panel_variation(t, &"TitleCardPanel", Color(0.031, 0.059, 0.110, 0.76), Color(0.831, 0.686, 0.373, 0.55), 14, 46, 26, 1, [24.0, 8.0, Color(0, 0, 0, 0.40)])
	t.set_type_variation(&"DialogCard", &"PanelContainer")
	t.set_stylebox("panel", "DialogCard", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1.3, 20, 14, false, true, 26.0, 8.0, Color(0.04, 0.07, 0.13, 0.48)))
	_set_panel_variation(t, &"DarkMapFrame", Color("#0a1b32"), GOLD_MID, 8, 0, 0, 1)
	_set_panel_variation(t, &"StepperBox", Color(1.0, 0.992, 0.969, 0.88), Color(0.541, 0.400, 0.180, 0.34), 12, 0, 0, 1)
	_set_panel_variation(t, &"SegGroupBox", Color(0.925, 0.878, 0.776, 0.65), Color(0.541, 0.400, 0.165, 0.45), 8, 0, 0, 1)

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
	_set_panel_variation(t, &"PillDefault", Color(0.24, 0.16, 0.09, 0.08), Color(0.60, 0.47, 0.22, 0.36), 999, 9, 1, 1)
	_set_panel_variation(t, &"PillGold", Color(0.78, 0.64, 0.35, 0.24), Color(0.60, 0.47, 0.22, 0.48), 999, 9, 1, 1)
	_set_panel_variation(t, &"PillOk", Color(0.14, 0.46, 0.27, 0.12), Color(0.14, 0.46, 0.27, 0.42), 999, 9, 1, 1)
	_set_panel_variation(t, &"PillErr", Color(0.72, 0.24, 0.24, 0.12), Color(0.72, 0.24, 0.24, 0.42), 999, 9, 1, 1)
	_set_panel_variation(t, &"PillCompact", Color(0.24, 0.16, 0.09, 0.08), Color(0.60, 0.47, 0.22, 0.36), 999, 6, 1, 1)
	_set_panel_variation(t, &"PillCompactGold", Color(0.78, 0.64, 0.35, 0.24), Color(0.60, 0.47, 0.22, 0.48), 999, 6, 1, 1)
	_set_panel_variation(t, &"SkillPill", Color(0.24, 0.16, 0.09, 0.06), Color(0.24, 0.16, 0.09, 0.14), 999, 9, 1, 1)
	_set_panel_variation(t, &"SkillPillOwned", Color(0.14, 0.46, 0.27, 0.12), Color(0.14, 0.46, 0.27, 0.42), 999, 9, 1, 1)
	_set_panel_variation(t, &"HudOwnerPillGold", Color(0.965, 0.890, 0.706, 0.72), Color(0.604, 0.467, 0.220, 0.35), 999, 7, 0, 1)
	_set_panel_variation(t, &"HudOwnerPillErr", Color(0.722, 0.239, 0.239, 0.14), Color(0.722, 0.239, 0.239, 0.45), 999, 7, 0, 1)
	_set_panel_variation(t, &"HudOwnerPillNeutral", Color(0.227, 0.298, 0.400, 0.12), Color(0.227, 0.298, 0.400, 0.30), 999, 7, 0, 1)
	_set_panel_variation(t, &"HeaderPill", Color(0.043, 0.086, 0.149, 0.55), Color(0.784, 0.635, 0.345, 0.36), 999, 11, 2, 1)
	_set_panel_variation(t, &"HeaderPillGold", Color(0.784, 0.635, 0.345, 0.24), GOLD_MID, 999, 11, 2, 1)
	_set_panel_variation(t, &"HeaderPillOk", Color(0.043, 0.086, 0.149, 0.55), Color(0.553, 0.910, 0.659, 0.45), 999, 11, 2, 1)
	_set_panel_variation(t, &"HeaderPillErr", Color(0.043, 0.086, 0.149, 0.55), Color(1.0, 0.612, 0.612, 0.50), 999, 11, 2, 1)
	_set_panel_variation(t, &"SkillBadge", Color(0.784, 0.635, 0.345, 0.22), Color(0.604, 0.467, 0.220, 0.40), 4, 5, 1, 1)
	_set_panel_variation(t, &"CampaignUw2Badge", Color("#1e4a73"), Color(0, 0, 0, 0), 4, 6, 1, 0)
	_set_panel_variation(t, &"CampaignGaidenBadge", Color("#7c3a14"), Color(0, 0, 0, 0), 4, 6, 1, 0)
	# Non-blocking notice cards matching web.uw2-notice-card ():
	# NoticeInfo has NO left accent bar; only NoticeDanger & NoticeWarn use 4px left accent bar.
	t.set_type_variation(&"NoticeInfo", &"PanelContainer")
	t.set_stylebox("panel", "NoticeInfo", make_gradient_stylebox(Color(0.988, 0.961, 0.878, 0.96), Color(0.949, 0.886, 0.737, 0.96), Color("#b3873a"), 10, 1.5, 12, 10, false, true, 26.0, 10.0, Color(0, 0, 0, 0.36), 0))
	t.set_type_variation(&"NoticeDanger", &"PanelContainer")
	t.set_stylebox("panel", "NoticeDanger", make_gradient_stylebox(Color(1.0, 0.953, 0.945, 0.97), Color(0.980, 0.871, 0.855, 0.96), Color("#b83d3d"), 10, 1.5, 12, 10, false, true, 26.0, 10.0, Color(0, 0, 0, 0.36), 4))
	t.set_type_variation(&"NoticeWarn", &"PanelContainer")
	t.set_stylebox("panel", "NoticeWarn", make_gradient_stylebox(Color(0.988, 0.961, 0.878, 0.96), Color(0.949, 0.886, 0.737, 0.96), Color("#b3873a"), 10, 1.5, 12, 10, false, true, 26.0, 10.0, Color(0, 0, 0, 0.36), 4))
	_set_panel_variation(t, &"NoticeBadgeInfo", Color(0.702, 0.529, 0.227, 0.16), Color(0.702, 0.529, 0.227, 0.45), 999, 7, 1, 1)
	_set_panel_variation(t, &"NoticeBadgeDanger", Color(0.722, 0.239, 0.239, 0.12), Color(0.722, 0.239, 0.239, 0.45), 999, 7, 1, 1)

	# Native Godot ProgressBar variations using clean StyleBoxFlat rounded fills (never 9-slice pinched at tiny values).
	var bar_bg := StyleBoxFlat.new()
	bar_bg.bg_color = Color(0.24, 0.16, 0.09, 0.16)
	bar_bg.set_corner_radius_all(4)
	for bar_spec in [
		[&"Uw2BarGold", Color("#c89c48")],
		[&"Uw2BarGreen", Color("#3aa063")],
		[&"Uw2BarRed", Color("#cc504e")],
	]:
		var vn: StringName = bar_spec[0]
		t.set_type_variation(vn, &"ProgressBar")
		var fill := StyleBoxFlat.new()
		fill.bg_color = bar_spec[1] as Color
		fill.set_corner_radius_all(4)
		t.set_stylebox("background", vn, bar_bg)
		t.set_stylebox("fill", vn, fill)
	var def_fill := StyleBoxFlat.new()
	def_fill.bg_color = Color("#c89c48")
	def_fill.set_corner_radius_all(4)
	t.set_stylebox("background", "ProgressBar", bar_bg)
	t.set_stylebox("fill", "ProgressBar", def_fill)

static func _reg_panel_sb(t: Theme, vname: StringName, sb: StyleBox, base_cls: StringName = &"PanelContainer") -> void:
	t.set_type_variation(vname, base_cls)
	t.set_stylebox("panel", vname, sb)

static func _reg_grad_btn(
	t: Theme, vname: StringName, sb_n: StyleBox, sb_h: StyleBox, sb_d: StyleBox,
	fg: Color, fg_h: Color, fg_d: Color, fsize: int, fnt: Font, empty_focus: StyleBoxEmpty
) -> void:
	t.set_type_variation(vname, &"Button")
	t.set_stylebox("normal", vname, sb_n)
	t.set_stylebox("hover", vname, sb_h)
	t.set_stylebox("pressed", vname, sb_h)
	t.set_stylebox("hover_pressed", vname, sb_h)
	t.set_stylebox("focus", vname, empty_focus)
	t.set_stylebox("disabled", vname, sb_d if sb_d != null else sb_n)
	if fnt != null:
		t.set_font("font", vname, fnt)
	t.set_font_size("font_size", vname, fsize)
	t.set_color("font_color", vname, fg)
	t.set_color("font_hover_color", vname, fg_h)
	t.set_color("font_pressed_color", vname, fg_h)
	t.set_color("font_hover_pressed_color", vname, fg_h)
	t.set_color("font_focus_color", vname, fg)
	t.set_color("font_disabled_color", vname, fg_d)

static func _register_feature_variations(t: Theme, font_bold: Font, font_reg: Font, empty_focus: StyleBoxEmpty) -> void:
	var pri_fg := Color("#1b1207")
	var ink_dis := Color(INK_DARK.r, INK_DARK.g, INK_DARK.b, 0.45)

	# Reusable Sub-Cards & Compact Inputs
	_set_panel_variation(t, &"SubCard", Color(1.0, 0.992, 0.965, 0.85), Color(0.604, 0.467, 0.220, 0.30), 6, 10, 6, 1)
	_set_panel_variation(t, &"SubCardWide", Color(1.0, 0.992, 0.965, 0.85), Color(0.604, 0.467, 0.220, 0.30), 6, 12, 8, 1)
	_set_panel_variation(t, &"SubCardMuted", Color(0.24, 0.16, 0.09, 0.035), Color(0.604, 0.467, 0.220, 0.22), 8, 12, 10, 1)
	_set_panel_variation(t, &"SubCardSoft", Color(1.0, 0.992, 0.965, 0.72), Color(0.604, 0.467, 0.220, 0.36), 8, 12, 10, 1)
	_set_panel_variation(t, &"MapStatusCard", Color(0.24, 0.16, 0.09, 0.045), Color(0.604, 0.467, 0.220, 0.34), 8, 12, 6, 1)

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
	_reg_grad_btn(t, &"HeaderPrimaryCompactBtn",
		make_gradient_stylebox(Color("#d7b268"), Color("#b58d42"), GOLD_BRIGHT, 6, 0.72, 10, 2, false, true),
		make_gradient_stylebox(Color("#e6c67c"), Color("#c8a258"), GOLD_BRIGHT, 6, 0.72, 10, 2, false, true),
		hpc_dis, pri_fg, pri_fg, Color(PARCHMENT_BG.r, PARCHMENT_BG.g, PARCHMENT_BG.b, 0.52), 12, font_bold, empty_focus)

	# World HUD Port Building Open/Closed Status Dots
	var dot_open := StyleBoxFlat.new()
	dot_open.bg_color = Color("#2f9e59"); dot_open.set_corner_radius_all(3)
	dot_open.shadow_color = Color(0.184, 0.620, 0.349, 0.42); dot_open.shadow_size = 2; dot_open.shadow_offset = Vector2.ZERO
	_reg_panel_sb(t, &"PortOpenDot", dot_open, &"Panel")
	var dot_closed := StyleBoxFlat.new()
	dot_closed.bg_color = Color("#8c8c8c"); dot_closed.set_corner_radius_all(3)
	_reg_panel_sb(t, &"PortClosedDot", dot_closed, &"Panel")

	# Person Picker Sort Popover & Option Buttons
	var pop_sb := StyleBoxFlat.new()
	pop_sb.bg_color = Color("#fbf5e6"); pop_sb.border_color = Color(0.604, 0.467, 0.220, 0.55)
	pop_sb.set_border_width_all(1); pop_sb.set_corner_radius_all(10)
	pop_sb.content_margin_left = 6; pop_sb.content_margin_right = 6; pop_sb.content_margin_top = 6; pop_sb.content_margin_bottom = 6
	apply_shadow(pop_sb, 26.0, 10.0, Color(0.094, 0.118, 0.173, 0.28))
	_reg_panel_sb(t, &"SortPopoverPanel", pop_sb, &"PopupPanel")
	_set_btn_variation(t, &"SortOptBtn",
		Color(0, 0, 0, 0), Color(0.784, 0.635, 0.345, 0.20), Color(0.784, 0.635, 0.345, 0.20), Color(0, 0, 0, 0),
		Color(0, 0, 0, 0), Color(0.604, 0.467, 0.220, 0.36), Color(0.604, 0.467, 0.220, 0.36), Color(0, 0, 0, 0),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 6, 9, 5, 12, font_bold)
	_set_btn_variation(t, &"SortOptBtnActive",
		Color("#1b2a44"), Color("#1b2a44"), Color("#1b2a44"), Color("#1b2a44"),
		Color("#1b2a44"), Color("#1b2a44"), Color("#1b2a44"), Color("#1b2a44"),
		Color("#f6e7c1"), Color("#f6e7c1"), Color("#f6e7c1"), Color("#f6e7c1"), 6, 9, 5, 12, font_bold)

	# Tutorial Badges & Greeting Bar
	_set_panel_variation(t, &"TutNumBadge", Color(0.784, 0.635, 0.345, 0.25), Color(0, 0, 0, 0), 4, 4, 2, 0)
	var tut_g := StyleBoxFlat.new()
	tut_g.bg_color = Color(0.886, 0.800, 0.612, 0.45); tut_g.border_color = Color("#a87c2d"); tut_g.border_width_left = 3
	tut_g.set_corner_radius_all(7); tut_g.content_margin_left = 12; tut_g.content_margin_right = 12; tut_g.content_margin_top = 8; tut_g.content_margin_bottom = 8
	_reg_panel_sb(t, &"TutGreetCard", tut_g)
	_set_panel_variation(t, &"TutNpcBadge", Color("#142847"), Color(0, 0, 0, 0), 4, 8, 2, 0)

	# Settings Rail Badges & Version Card
	_set_panel_variation(t, &"SettingsNavBadge", Color(0.604, 0.467, 0.220, 0.16), Color(0, 0, 0, 0), 999, 7, 1, 0)
	_set_panel_variation(t, &"SettingsNavBadgeActive", Color(0.941, 0.788, 0.459, 0.22), Color(0, 0, 0, 0), 999, 7, 1, 0)
	_reg_panel_sb(t, &"SettingsVersionCard", make_gradient_stylebox(Color(1.0, 0.980, 0.925, 0.92), Color(0.957, 0.914, 0.808, 0.78), Color(0.604, 0.467, 0.220, 0.35), 10, 1, 16, 14, false, false))

	# Fleet Hub Rank Badges & Post Cards
	_set_panel_variation(t, &"FleetRankBadge", Color(0.24, 0.16, 0.09, 0.07), Color(0, 0, 0, 0), 999, 0, 0, 0)
	_set_panel_variation(t, &"FleetRankBadgeFlag", Color(0.839, 0.682, 0.361, 0.38), Color(0, 0, 0, 0), 999, 0, 0, 0)
	_reg_grad_btn(t, &"FleetPostBtn",
		make_gradient_stylebox(Color(1.0, 0.992, 0.965, 0.92), Color(0.941, 0.886, 0.761, 0.85), Color(0.486, 0.337, 0.141, 0.28), 8, 1, 12, 8),
		make_gradient_stylebox(Color("#fffdf7"), Color("#f5e5bd"), Color("#b48534"), 8, 1, 12, 8),
		null, INK_DARK, INK_DARK, ink_dis, 14, font_reg, empty_focus)

	# Map Modal Frame Parts
	var mf_o := StyleBoxFlat.new(); mf_o.draw_center = false; mf_o.set_corner_radius_all(8)
	_reg_panel_sb(t, &"MapFrameOuter", mf_o)
	var mf_c := StyleBoxFlat.new(); mf_c.bg_color = Color("#0a1b32"); mf_c.set_corner_radius_all(8)
	mf_c.content_margin_left = 0; mf_c.content_margin_right = 0; mf_c.content_margin_top = 0; mf_c.content_margin_bottom = 0
	_reg_panel_sb(t, &"MapFrameClip", mf_c)
	var mf_b := StyleBoxFlat.new(); mf_b.draw_center = false; mf_b.border_color = GOLD_MID; mf_b.set_border_width_all(1); mf_b.set_corner_radius_all(8)
	_reg_panel_sb(t, &"MapFrameBorder", mf_b, &"Panel")

	# Warmup Overlay Card, Dot & ProgressBar (main.gd)
	_set_panel_variation(t, &"WarmupCard", Color(8.0 / 255.0, 19.0 / 255.0, 36.0 / 255.0, 0.84), Color(214.0 / 255.0, 174.0 / 255.0, 96.0 / 255.0, 0.48), 10, 13, 9, 1, [24.0, 8.0, Color(0, 0, 0, 0.42)])
	_set_panel_variation(t, &"WarmupCardDone", Color(8.0 / 255.0, 19.0 / 255.0, 36.0 / 255.0, 0.84), Color(240.0 / 255.0, 202.0 / 255.0, 118.0 / 255.0, 0.88), 10, 13, 9, 1, [24.0, 8.0, Color(0, 0, 0, 0.42)])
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
	_reg_panel_sb(t, &"EndingSummaryCard", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 14, 2, 24, 23, false, true, 36.0, 12.0, Color(0, 0, 0, 0.52)))
	_reg_panel_sb(t, &"EndingFlashbackCard", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 12, 2, 26, 25, false, true, 32.0, 10.0, Color(0, 0, 0, 0.45)))

	# Inn Time-of-Day Banners & Preset Buttons
	_reg_panel_sb(t, &"InnHeroDay", make_gradient_stylebox(Color(1.0, 0.980, 0.910, 0.96), Color(0.965, 0.906, 0.761, 0.92), Color(0.604, 0.467, 0.220, 0.36), 10, 1, 18, 14, true))
	_reg_panel_sb(t, &"InnHeroDawn", make_gradient_stylebox(Color(0.988, 0.925, 0.878, 0.96), Color(0.949, 0.839, 0.737, 0.92), Color(0.604, 0.467, 0.220, 0.36), 10, 1, 18, 14, true))
	_reg_panel_sb(t, &"InnHeroDusk", make_gradient_stylebox(Color(0.965, 0.878, 0.776, 0.96), Color(0.886, 0.729, 0.573, 0.92), Color(0.604, 0.467, 0.220, 0.36), 10, 1, 18, 14, true))
	_reg_panel_sb(t, &"InnHeroNight", make_gradient_stylebox(Color("#1b2f50"), Color("#101e36"), Color(0.831, 0.659, 0.337, 0.52), 10, 1, 18, 14, true))
	_set_panel_variation(t, &"InnNightPill", Color(0.941, 0.788, 0.459, 0.18), Color(0.941, 0.788, 0.459, 0.62), 999, 9, 1, 1)
	_set_btn_variation(t, &"InnPresetBtn",
		Color(1.0, 0.988, 0.949, 0.78), Color(0.831, 0.686, 0.400, 0.22), Color(0.831, 0.686, 0.400, 0.22), Color(0.95, 0.92, 0.85, 0.45),
		Color(0.604, 0.467, 0.220, 0.34), Color(0.604, 0.467, 0.220, 0.58), Color(0.604, 0.467, 0.220, 0.58), Color(0.604, 0.467, 0.220, 0.20),
		INK_DARK, INK_DARK, INK_DARK, ink_dis, 8, 6, 6, 13, font_bold)
	var inn_act := make_gradient_stylebox(Color("#1b3152"), Color("#11213a"), Color(0.831, 0.659, 0.337, 0.65), 8, 1, 6, 6, false, false, 6.0, 2.0, Color(0.059, 0.110, 0.188, 0.22))
	_reg_grad_btn(t, &"InnPresetBtnActive", inn_act, inn_act, inn_act, Color("#f9e8bc"), Color("#f9e8bc"), Color("#f9e8bc"), 13, font_bold, empty_focus)

	# Tavern Gambling Cards
	_set_panel_variation(t, &"GambleCardFace", Color("#fffdf7"), GOLD_MID, 6, 4, 4, 2)
	_set_panel_variation(t, &"GambleCardBack", Color("#1d324f"), GOLD_MID, 6, 4, 4, 2)

	# Title Screen Menu, Update Pill, Update Modal & New Game Hero Picker
	# NOTE: sheen=false on dark-navy TitleMenuPanel & TitleNavBtnActive eliminates the glaring white top stripe!
	_reg_panel_sb(t, &"TitleMenuPanel", make_gradient_stylebox(
		Color(0.035, 0.078, 0.149, 0.90), Color(0.024, 0.055, 0.110, 0.95),
		Color(0.84, 0.68, 0.38, 0.38), 12, 1, 12, 12, false, false, 48.0, 20.0, Color(0, 0, 0, 0.68)))
	var tab_bar := StyleBoxFlat.new(); tab_bar.bg_color = Color("#f4d68c"); tab_bar.set_corner_radius_all(2)
	_reg_panel_sb(t, &"TitleAccentBar", tab_bar, &"Panel")
	var tnav_n := make_button_style(Color(1.0, 1.0, 1.0, 0.03), Color(0.84, 0.68, 0.38, 0.14), 8)
	_reg_grad_btn(t, &"TitleNavBtn", tnav_n, tnav_n, tnav_n, Color("#efe2c2"), Color("#fff6dc"), Color("#efe2c2"), 16, font_bold, empty_focus)
	var tnav_a := make_gradient_stylebox(Color(0.84, 0.68, 0.38, 0.22), Color(0.714, 0.525, 0.188, 0.10), Color(0.90, 0.78, 0.49, 0.65), 8, 1, 0, 0, true, false, 20.0, 6.0, Color(0, 0, 0, 0.38))
	_reg_grad_btn(t, &"TitleNavBtnActive", tnav_a, tnav_a, tnav_a, Color("#fff6dc"), Color("#fff6dc"), Color("#fff6dc"), 16, font_bold, empty_focus)
	_set_panel_variation(t, &"TitleIconBox", Color(0.84, 0.68, 0.38, 0.10), Color(0.84, 0.68, 0.38, 0.34), 7, 0, 0, 1)
	_reg_panel_sb(t, &"TitleIconBoxActive", make_gradient_stylebox(Color("#e6c67c"), Color("#b58431"), Color("#fff0c2"), 7, 1, 0, 0, false, false))
	_set_btn_variation(t, &"TitleUpdateBtn",
		Color(0.039, 0.086, 0.165, 0.82), Color(0.063, 0.141, 0.259, 0.92), Color(0.063, 0.141, 0.259, 0.92), Color(0.039, 0.086, 0.165, 0.45),
		Color(0.839, 0.682, 0.376, 0.52), Color(0.949, 0.808, 0.502, 0.92), Color(0.949, 0.808, 0.502, 0.92), Color(0.839, 0.682, 0.376, 0.25),
		Color(0.933, 0.855, 0.682, 0.92), Color("#fff6dc"), Color("#fff6dc"), Color(0.933, 0.855, 0.682, 0.45), 999, 12, 5, 12, font_bold)
	var tup_a := make_gradient_stylebox(Color(0.659, 0.463, 0.125, 0.92), Color(0.463, 0.306, 0.063, 0.94), Color(0.961, 0.784, 0.376, 0.88), 999, 1, 12, 5, false, false, 18.0, 4.0, Color(0, 0, 0, 0.45))
	var tup_ah := make_gradient_stylebox(Color(0.737, 0.529, 0.161, 0.96), Color(0.529, 0.357, 0.086, 0.96), Color("#ffe294"), 999, 1, 12, 5, false, false, 20.0, 4.0, Color(0, 0, 0, 0.50))
	_reg_grad_btn(t, &"TitleUpdateBtnAvailable", tup_a, tup_ah, tup_a, Color("#fff8e2"), Color("#fffdf0"), Color("#fff8e2"), 12, font_bold, empty_focus)
	var udot := StyleBoxFlat.new(); udot.bg_color = Color("#ffe07c"); udot.set_corner_radius_all(999)
	apply_shadow(udot, 8.0, 0.0, Color("#ffe07c"))
	_reg_panel_sb(t, &"TitleUpdateDot", udot, &"Panel")

	# Update Modal Badges & Cards (.uw2-update-*)
	_set_panel_variation(t, &"UpdateBadge", Color(0.604, 0.467, 0.220, 0.14), Color(0.604, 0.467, 0.220, 0.50), 999, 10, 3, 1)
	_reg_panel_sb(t, &"UpdateBadgeAvailable", make_gradient_stylebox(Color("#d7b268"), Color("#b58d42"), Color("#9a742e"), 999, 1, 10, 3, false, false))
	_set_panel_variation(t, &"UpdateBadgeLatest", Color(0.133, 0.478, 0.267, 0.14), Color(0.133, 0.478, 0.267, 0.55), 999, 10, 3, 1)
	_set_panel_variation(t, &"UpdateBadgeError", Color(0.659, 0.165, 0.165, 0.14), Color(0.659, 0.165, 0.165, 0.55), 999, 10, 3, 1)
	_set_panel_variation(t, &"UpdateVerCard", Color(0.969, 0.937, 0.863, 0.60), Color(0.604, 0.467, 0.220, 0.35), 6, 10, 8, 1)
	_set_panel_variation(t, &"UpdateCommitCard", Color(1.0, 0.992, 0.965, 0.88), Color(0.239, 0.157, 0.090, 0.25), 7, 10, 8, 1)
	_set_panel_variation(t, &"UpdateCommitCardNew", Color(1.0, 0.973, 0.871, 0.94), Color(0.714, 0.510, 0.141, 0.78), 7, 10, 8, 1)
	_set_panel_variation(t, &"UpdateNewTag", Color("#b58431"), Color(0, 0, 0, 0), 4, 6, 1, 0)
	_set_panel_variation(t, &"UpdateShaBadge", Color(0.239, 0.157, 0.090, 0.09), Color(0, 0, 0, 0), 4, 5, 1, 0)

	# New Game Modal Chips, Hero Cards & Dossier
	_set_panel_variation(t, &"SealChip", Color(0.549, 0.376, 0.110, 0.14), Color(0.604, 0.467, 0.220, 0.45), 999, 9, 2, 1)
	_set_panel_variation(t, &"SealChipNavy", Color("#132846"), Color(0.784, 0.635, 0.345, 0.64), 999, 9, 2, 1)
	_reg_grad_btn(t, &"HeroPickCard",
		make_gradient_stylebox(Color("#fffdf6"), Color("#f0e2c2"), Color(0.486, 0.337, 0.141, 0.28), 10, 1, 0, 0, false, true, 8.0, 2.0, Color(0.141, 0.098, 0.055, 0.10)),
		make_gradient_stylebox(Color("#fffdf7"), Color("#f5e5bd"), Color("#b48534"), 10, 1, 0, 0, false, true, 16.0, 6.0, Color(0.620, 0.435, 0.118, 0.22)),
		null, INK_DARK, INK_DARK, ink_dis, 12, font_bold, empty_focus)
	_reg_grad_btn(t, &"HeroPickCardActive",
		make_gradient_stylebox(Color("#fff9ea"), Color("#f3da9e"), Color("#9e6d1c"), 10, 1, 0, 0, false, true, 20.0, 8.0, Color(0.518, 0.345, 0.071, 0.24)),
		make_gradient_stylebox(Color("#fffbf0"), Color("#f7e3b2"), Color("#9e6d1c"), 10, 1, 0, 0, false, true, 22.0, 8.0, Color(0.518, 0.345, 0.071, 0.28)),
		null, INK_DARK, INK_DARK, ink_dis, 12, font_bold, empty_focus)
	var hhalo := StyleBoxFlat.new(); hhalo.draw_center = false; hhalo.border_color = Color(0.784, 0.596, 0.220, 0.42); hhalo.set_border_width_all(2); hhalo.set_corner_radius_all(12)
	_reg_panel_sb(t, &"HeroPickHalo", hhalo, &"Panel")
	var hring := StyleBoxFlat.new(); hring.draw_center = false; hring.border_color = Color(0.620, 0.427, 0.110, 0.35); hring.set_border_width_all(1); hring.set_corner_radius_all(7)
	_reg_panel_sb(t, &"HeroPickRing", hring, &"Panel")
	_set_panel_variation(t, &"HeroPickTag", Color(0.063, 0.129, 0.220, 0.09), Color(0, 0, 0, 0), 999, 7, 2, 0)
	_set_panel_variation(t, &"HeroPickTagActive", Color("#1a2f4d"), Color(0, 0, 0, 0), 999, 7, 2, 0)
	_set_panel_variation(t, &"DossierInputBox", Color(1.0, 0.992, 0.973, 0.82), Color(0.604, 0.467, 0.220, 0.50), 7, 10, 4, 1)
	_set_panel_variation(t, &"DossierInputBoxFocus", Color(1.0, 0.992, 0.973, 0.92), GOLD_MID, 7, 10, 4, 1, [4.0, 0.0, Color(0.784, 0.635, 0.345, 0.38)])
	var dq_sb := StyleBoxFlat.new(); dq_sb.bg_color = Color(0.922, 0.863, 0.729, 0.40); dq_sb.border_color = Color("#b58534"); dq_sb.border_width_left = 3
	dq_sb.corner_radius_top_right = 8; dq_sb.corner_radius_bottom_right = 8
	dq_sb.content_margin_left = 14; dq_sb.content_margin_right = 12; dq_sb.content_margin_top = 9; dq_sb.content_margin_bottom = 9
	_reg_panel_sb(t, &"DossierQuoteBox", dq_sb)

	# Duel Modal Cards, Stage Frames, Clash Pills, Move Cards & HP Bars
	_reg_panel_sb(t, &"DuelCard", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1, 12, 10, false, true, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelCardRound", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1, 14, 8, false, true, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelCardFooter", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, GOLD_MID, 10, 1, 10, 8, false, true, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelStageEnemy", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, Color(0.77, 0.28, 0.24, 0.65), 14, 2, 12, 12, false, true, 42.0, 18.0, Color(0.016, 0.035, 0.071, 0.55)))
	_reg_panel_sb(t, &"DuelStageHero", make_gradient_stylebox(PARCHMENT_BG, PARCHMENT_PANEL, Color(0.22, 0.62, 0.42, 0.65), 14, 2, 12, 12, false, true, 42.0, 18.0, Color(0.016, 0.035, 0.071, 0.55)))
	_reg_panel_sb(t, &"DuelPhaseAtk", make_gradient_stylebox(Color("#9d2e2e"), Color("#7b1e1e"), Color(0.922, 0.698, 0.471, 0.45), 7, 1, 10, 6, false, true))
	_reg_panel_sb(t, &"DuelPhaseDef", make_gradient_stylebox(Color("#1f4678"), Color("#142f52"), Color(0.604, 0.761, 0.941, 0.45), 7, 1, 10, 6, false, true))
	_reg_panel_sb(t, &"DuelClashHit", make_gradient_stylebox(Color("#d64538"), Color("#9b2319"), Color(1.0, 0.831, 0.659, 0.55), 18, 1, 22, 8, false, true, 28.0, 10.0, Color(0, 0, 0, 0.50)))
	_reg_panel_sb(t, &"DuelClashBlock", make_gradient_stylebox(Color("#2f6999"), Color("#1c4466"), Color(0.698, 0.855, 1.0, 0.48), 18, 1, 22, 8, false, true, 28.0, 10.0, Color(0, 0, 0, 0.50)))
	_reg_panel_sb(t, &"DuelClashKo", make_gradient_stylebox(Color("#a6221a"), Color("#64110c"), Color(1.0, 0.855, 0.510, 0.65), 18, 1, 22, 8, false, true, 28.0, 10.0, Color(0, 0, 0, 0.55)))
	_reg_panel_sb(t, &"DuelClashIdle", make_gradient_stylebox(Color(0.047, 0.078, 0.133, 0.76), Color(0.035, 0.060, 0.105, 0.82), Color(0.886, 0.729, 0.439, 0.45), 18, 1, 20, 8, false, false, 24.0, 8.0, Color(0, 0, 0, 0.45)))
	_reg_panel_sb(t, &"DuelMovePillAtk", make_gradient_stylebox(Color("#c94638"), Color("#94261c"), Color(1.0, 0.808, 0.698, 0.45), 14, 1, 14, 4, false, true, 14.0, 6.0, Color(0, 0, 0, 0.40)))
	_reg_panel_sb(t, &"DuelMovePillDef", make_gradient_stylebox(Color("#2d6fa3"), Color("#1d4a70"), Color(0.729, 0.878, 1.0, 0.45), 14, 1, 14, 4, false, true, 14.0, 6.0, Color(0, 0, 0, 0.40)))
	_reg_grad_btn(t, &"DuelMoveBtn",
		make_gradient_stylebox(Color("#fffdf8"), Color("#f5e9ce"), Color(0.604, 0.467, 0.220, 0.48), 8, 1, 0, 0, false, true),
		make_gradient_stylebox(Color("#fff9ea"), Color("#f1d698"), Color("#9e6d1c"), 8, 1, 0, 0, false, true, 12.0, 4.0, Color(0.424, 0.275, 0.055, 0.20)),
		null, INK_DARK, INK_DARK, ink_dis, 14, font_bold, empty_focus)
	_reg_grad_btn(t, &"DuelMoveBtnActive",
		make_gradient_stylebox(Color("#fff9ea"), Color("#f1d698"), Color("#9e6d1c"), 8, 2, 0, 0, false, true, 12.0, 4.0, Color(0.424, 0.275, 0.055, 0.24)),
		make_gradient_stylebox(Color("#fffbf0"), Color("#f4dc9f"), Color("#9e6d1c"), 8, 2, 0, 0, false, true, 14.0, 4.0, Color(0.424, 0.275, 0.055, 0.28)),
		null, INK_DARK, INK_DARK, ink_dis, 14, font_bold, empty_focus)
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
