class_name Uw2DialogCard
extends PanelContainer
## Parchment dialogue card

signal clicked

var _portrait_rect: TextureRect
var _portrait_wrap: PanelContainer
var _speaker_lbl: Label
var _text_lbl: Label
var _next_lbl: Label
var _actions_row: HBoxContainer
var _bob_tw: Tween
var _is_active: bool = true
var _entry_tw: Tween
var _dim_tw: Tween
var _pressed_on_self: bool = false

static func compute_responsive_layout(vp_w: float, safe: Dictionary) -> Dictionary:
	var s_l := float(safe.get("left", 0.0))
	var s_r := float(safe.get("right", 0.0))
	var s_b := float(safe.get("bottom", 0.0))
	var avail_w := maxf(320.0, vp_w - s_l - s_r)
	var is_compact := Uw2Theme.is_mobile_os() or vp_w <= 980.0
	var target_w := minf(avail_w * 0.94, 680.0) if is_compact else minf(avail_w * 0.92, clampf(avail_w * 0.56, 720.0, 1080.0))
	var side_pad := maxf(12.0, (avail_w - target_w) * 0.5)
	return {
		"is_compact": is_compact,
		"target_w": target_w,
		"margin_left": int(roundf(s_l + side_pad)),
		"margin_right": int(roundf(s_r + side_pad)),
		"safe_bottom": s_b,
	}

func _init() -> void:
	custom_minimum_size = Vector2(0, 118)
	mouse_filter = Control.MOUSE_FILTER_STOP
	theme_type_variation = &"DialogCard"
	mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	Uw2Theme.attach_gilded_chrome(self, 22.0, 5.0)

	var root_row := HBoxContainer.new()
	root_row.add_theme_constant_override("separation", 16)
	root_row.alignment = BoxContainer.ALIGNMENT_CENTER
	root_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(root_row)

	var pf := Uw2Theme.make_framed_image(null, Vector2(76, 95), 2, 2)
	_portrait_wrap = pf["frame"]
	_portrait_wrap.visible = false
	_portrait_rect = pf["img"]
	root_row.add_child(_portrait_wrap)

	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.alignment = BoxContainer.ALIGNMENT_CENTER
	body.add_theme_constant_override("separation", 4)
	body.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root_row.add_child(body)

	_speaker_lbl = Label.new()
	_speaker_lbl.visible = false
	_speaker_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_speaker_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	_speaker_lbl.add_theme_font_size_override("font_size", 15)
	_speaker_lbl.add_theme_color_override("font_color", Uw2Theme.DIALOG_SPEAKER)
	body.add_child(_speaker_lbl)

	_text_lbl = Label.new()
	_text_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_text_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_text_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_text_lbl.add_theme_font_override("font", Uw2Theme.build_font(false))
	_text_lbl.add_theme_font_size_override("font_size", 18)
	_text_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	_text_lbl.add_theme_constant_override("line_spacing", 6)
	body.add_child(_text_lbl)

	_actions_row = HBoxContainer.new()
	_actions_row.visible = false
	_actions_row.alignment = BoxContainer.ALIGNMENT_END
	_actions_row.size_flags_horizontal = Control.SIZE_SHRINK_END
	_actions_row.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	_actions_row.add_theme_constant_override("separation", 8)
	root_row.add_child(_actions_row)

	var next_wrap := Control.new()
	next_wrap.custom_minimum_size = Vector2(18, 24)
	next_wrap.size_flags_vertical = Control.SIZE_SHRINK_END
	next_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	root_row.add_child(next_wrap)

	_next_lbl = Label.new()
	_next_lbl.visible = false
	_next_lbl.text = "▼"
	_next_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_next_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	_next_lbl.add_theme_font_size_override("font_size", 15)
	_next_lbl.add_theme_color_override("font_color", Uw2Theme.DIALOG_ARROW)
	next_wrap.add_child(_next_lbl)

func _ready() -> void:
	if visible:
		play_entrance()

func play_entrance() -> void:
	if not is_inside_tree():
		return
	modulate.a = 0.0
	if _entry_tw != null and _entry_tw.is_valid():
		_entry_tw.kill()
	call_deferred("_play_card_in")

func _play_card_in() -> void:
	if not is_inside_tree():
		return
	var target_col := Color(1, 1, 1, 1) if _is_active else Color(0.86, 0.86, 0.86, 0.72)
	if Uw2Theme.is_headless():
		modulate = target_col
		return
	if _entry_tw != null and _entry_tw.is_valid():
		_entry_tw.kill()
	_entry_tw = create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_entry_tw.tween_property(self, "modulate", target_col, 0.20)

func _gui_input(event: InputEvent) -> void:
	if _actions_row.visible:
		_pressed_on_self = false
		return
	if event is InputEventMouseButton and (event.button_index == MOUSE_BUTTON_LEFT or event.button_index == MOUSE_BUTTON_RIGHT):
		if event.pressed:
			_pressed_on_self = true
			accept_event()
		elif _pressed_on_self:
			_pressed_on_self = false
			accept_event()
			clicked.emit()

func set_portrait(tex: Texture2D, is_building: bool = false) -> void:
	if tex != null:
		_portrait_rect.texture = tex
		_portrait_rect.custom_minimum_size = Vector2(104, 86) if is_building else Vector2(76, 95)
		_portrait_wrap.visible = true
	else:
		_portrait_rect.texture = null
		_portrait_wrap.visible = false

func set_speaker(speaker: String) -> void:
	var clean := speaker.strip_edges()
	_speaker_lbl.text = clean
	_speaker_lbl.visible = not clean.is_empty()

func set_text(txt: String) -> void:
	_text_lbl.text = txt

func set_wait_arrow(show_arrow: bool) -> void:
	_next_lbl.visible = show_arrow
	if _bob_tw != null and _bob_tw.is_valid():
		_bob_tw.kill()
		_bob_tw = null
	if show_arrow and is_inside_tree():
		_next_lbl.position.y = 2.0
		_bob_tw = create_tween().set_loops().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_IN_OUT)
		_bob_tw.tween_property(_next_lbl, "position:y", 6.5, 0.45)
		_bob_tw.tween_property(_next_lbl, "position:y", 1.5, 0.45)

func set_active_dim(active: bool) -> void:
	_is_active = active
	var target_col := Color(1, 1, 1, 1) if active else Color(0.86, 0.86, 0.86, 0.72)
	if _entry_tw != null and _entry_tw.is_valid() and _entry_tw.is_running():
		return
	if _dim_tw != null and _dim_tw.is_valid():
		_dim_tw.kill()
	if not is_inside_tree() or Uw2Theme.is_headless():
		modulate = target_col
		return
	_dim_tw = create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_dim_tw.tween_property(self, "modulate", target_col, 0.20)

func show_actions(labels: Array[String], callback: Callable, primary_idx: int = 0) -> Array[Button]:
	for ch in _actions_row.get_children():
		ch.queue_free()
	var btns: Array[Button] = []
	for i in range(labels.size()):
		var b := Button.new()
		b.text = labels[i]
		Uw2Theme.style_button(b, i == primary_idx)
		b.custom_minimum_size = Vector2(0, 36)
		b.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var idx := i
		b.pressed.connect(func(): callback.call(idx))
		_actions_row.add_child(b)
		btns.append(b)
	_actions_row.visible = not btns.is_empty()
	mouse_default_cursor_shape = Control.CURSOR_ARROW if _actions_row.visible else Control.CURSOR_POINTING_HAND
	return btns

func clear_actions() -> void:
	for ch in _actions_row.get_children():
		ch.queue_free()
	_actions_row.visible = false
	mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND

static func resolve_portrait_tex(art: Uw2ArtRegistry, pid: int, purl: String = "") -> Texture2D:
	if art == null:
		return null
	var url := purl
	if url.is_empty() and pid >= 0:
		url = art.portrait_url(pid)
		if url.is_empty():
			url = art.gaiden_portrait_url(pid)
	return art.get_texture(url) if not url.is_empty() else null

func show_line(
	tex: Texture2D,
	speaker: String,
	text: String,
	show_arrow: bool = true,
	is_building: bool = false,
	is_active: bool = true,
	play_in_if_hidden: bool = true
) -> void:
	clear_actions()
	set_portrait(tex, is_building)
	set_speaker(speaker)
	set_text(text)
	set_wait_arrow(show_arrow)
	set_active_dim(is_active)
	var was_vis := visible
	visible = true
	if play_in_if_hidden and not was_vis:
		play_entrance()

func hide_line() -> void:
	clear_actions()
	set_wait_arrow(false)
	visible = false
