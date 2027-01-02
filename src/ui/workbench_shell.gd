class_name Uw2WorkbenchShell
extends Control
## Shared parchment modal shell & reusable UI primitives.

signal closed_modal

static var _modal_stack: Array[Uw2WorkbenchShell] = []
static var _stack_listeners: Array[Callable] = []
static var _reparenting_depth: int = 0

static func register_stack_listener(cb: Callable) -> void:
	if cb.is_valid() and not _stack_listeners.has(cb):
		_stack_listeners.append(cb)

static func unregister_stack_listener(cb: Callable) -> void:
	_stack_listeners.erase(cb)

static func has_open_modal() -> bool:
	var i := _modal_stack.size() - 1
	while i >= 0:
		var m := _modal_stack[i]
		if not is_instance_valid(m) or not m.is_inside_tree():
			_modal_stack.remove_at(i)
		i -= 1
	return not _modal_stack.is_empty()

static func _notify_stack_changed() -> void:
	var i := _stack_listeners.size() - 1
	while i >= 0:
		var cb := _stack_listeners[i]
		if not cb.is_valid():
			_stack_listeners.remove_at(i)
		i -= 1
	for cb in _stack_listeners.duplicate():
		if cb.is_valid():
			cb.call()

var modal_panel: PanelContainer
var header_bar: PanelContainer
var title_lbl: Label
var header_right: HBoxContainer
var close_btn: Button
var banner_panel: PanelContainer
var banner_img: TextureRect
var toolbar_box: HBoxContainer
var body_scroll: ScrollContainer
var _body_fixed_host: Control
var _explicit_locked_body: bool = false
var _auto_locked_body: bool = false
var _split_layout_queued: bool = false
const PANEL_STACK_WIDTH := 860.0
const GRID_STACK_WIDTH := 560.0
const PANEL_PADDING := Vector2i(11, 9)
const COMPACT_PANEL_PADDING := Vector2i(10, 8)
var body_pad: MarginContainer
var body_vbox: VBoxContainer
var footer_bar: PanelContainer
var toast_lbl: Label
var footer_right: HBoxContainer

var _dim: TextureRect
var _center_holder: CenterContainer
var _closed: bool = false
var _open_tween: Tween
var _on_back: Callable = Callable()
var _on_close: Callable = Callable()
var _cancelable: bool = true
var _backdrop_close_enabled: bool = true
var _tab_buttons: Array[Button] = []
var _pref_modal_size: Vector2 = Vector2(1020, 648)
var _modal_size_key: String = "wide"
var _scroll_mem: Dictionary = {}
var _scroll_keyed_mem: Dictionary = {}
var _scroll_scope: String = "__default__"
var _scroll_saved_pass: bool = false
var _scroll_restore_queued: bool = false
var _scroll_restore_gen: int = 0
var _cleanup_boxes: Array = []

func bind_cleanup(box: Array) -> void:
	_cleanup_boxes.append(box)

static func bind_node_cleanup(node: Node, box: Array) -> void:
	if node == null:
		return
	if node is Uw2WorkbenchShell:
		(node as Uw2WorkbenchShell).bind_cleanup(box)
	else:
		node.tree_exiting.connect(func() -> void:
			if _reparenting_depth > 0:
				return
			if is_instance_valid(node) and not node.is_queued_for_deletion():
				var p := node.get_parent()
				var dying := false
				while p != null:
					if p.is_queued_for_deletion():
						dying = true
						break
					p = p.get_parent()
				if not dying:
					return
			box.clear()
		)

static func clear_static_caches() -> void:
	pass

func _init(p_title: String = "", p_size: String = "wide", p_art_url: String = "", p_cancelable: bool = true) -> void:
	_cancelable = p_cancelable
	set_anchors_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_STOP
	process_mode = Node.PROCESS_MODE_ALWAYS
	z_index = 100

	_dim = TextureRect.new()
	_dim.set_anchors_preset(Control.PRESET_FULL_RECT)
	_dim.texture = Uw2Theme.make_modal_backdrop_texture()
	_dim.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_dim.stretch_mode = TextureRect.STRETCH_SCALE
	_dim.mouse_filter = Control.MOUSE_FILTER_STOP
	_dim.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton:
			_dim.accept_event()
			if get_viewport() != null:
				get_viewport().set_input_as_handled()
			var mb := ev as InputEventMouseButton
			if mb.pressed and p_cancelable and _backdrop_close_enabled and (mb.button_index == MOUSE_BUTTON_RIGHT or mb.button_index == MOUSE_BUTTON_LEFT):
				call_deferred("_trigger_close")
	)
	add_child(_dim)

	_center_holder = CenterContainer.new()
	_center_holder.set_anchors_preset(Control.PRESET_FULL_RECT)
	_center_holder.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_center_holder)

	modal_panel = PanelContainer.new()
	_modal_size_key = p_size
	var w := 1020 if p_size == "wide" else (760 if p_size == "md" else 480)
	var h := 648 if p_size == "wide" else (520 if p_size == "md" else 0)
	_pref_modal_size = Vector2(w, h)
	modal_panel.custom_minimum_size = _pref_modal_size
	modal_panel.clip_contents = true
	modal_panel.theme_type_variation = &"ModalPanel"
	modal_panel.mouse_filter = Control.MOUSE_FILTER_STOP
	_center_holder.add_child(modal_panel)
	Uw2Theme.attach_gilded_chrome(modal_panel, 34.0, 6.0)

	var outer := VBoxContainer.new()
	outer.add_theme_constant_override("separation", 0)
	modal_panel.add_child(outer)

	# Navy Header
	header_bar = PanelContainer.new()
	header_bar.theme_type_variation = &"ModalHeader"
	header_bar.custom_minimum_size.y = 48
	outer.add_child(header_bar)

	var hrow := HBoxContainer.new()
	hrow.add_theme_constant_override("separation", 9)
	header_bar.add_child(hrow)

	var title_ico := Uw2UiIcons.title_compass()
	if title_ico != null:
		hrow.add_child(Uw2UiIcons.make_icon(title_ico, 24))

	title_lbl = Label.new()
	title_lbl.text = p_title
	title_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	title_lbl.add_theme_font_override("font", Uw2Theme.build_display_font(true))
	title_lbl.add_theme_font_size_override("font_size", 18)
	title_lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT)
	hrow.add_child(title_lbl)

	header_right = HBoxContainer.new()
	header_right.add_theme_constant_override("separation", 8)
	header_right.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	hrow.add_child(header_right)

	close_btn = Button.new()
	close_btn.text = "× 关闭"
	close_btn.custom_minimum_size = Vector2(64, 27)
	_style_header_btn(close_btn)
	close_btn.visible = p_cancelable
	close_btn.pressed.connect(_trigger_close)
	header_right.add_child(close_btn)

	# Banner / Toolbar Strip
	banner_panel = PanelContainer.new()
	banner_panel.theme_type_variation = &"ModalBanner"
	outer.add_child(banner_panel)

	var brow := HBoxContainer.new()
	brow.add_theme_constant_override("separation", 14)
	brow.alignment = BoxContainer.ALIGNMENT_BEGIN
	banner_panel.add_child(brow)

	if not p_art_url.is_empty():
		var tex := Uw2Assets.load_texture(p_art_url)
		if tex != null:
			var bf := Uw2Theme.make_framed_image(tex, Vector2(84, 62), 2, 1)
			banner_img = bf["img"]
			brow.add_child(bf["frame"])

	var tb_scroll := ScrollContainer.new()
	tb_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tb_scroll.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	tb_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	tb_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	tb_scroll.follow_focus = true
	toolbar_box = HBoxContainer.new()
	toolbar_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	toolbar_box.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	toolbar_box.add_theme_constant_override("separation", 4)
	tb_scroll.add_child(toolbar_box)
	brow.add_child(tb_scroll)

	# Split panes scroll independently when the visible area fits their controls.
	body_scroll = ScrollContainer.new()
	body_scroll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body_scroll.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	body_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	body_scroll.clip_contents = true
	outer.add_child(body_scroll)

	_body_fixed_host = MarginContainer.new()
	_body_fixed_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	_body_fixed_host.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_body_fixed_host.clip_contents = true
	_body_fixed_host.visible = false
	outer.add_child(_body_fixed_host)

	body_pad = MarginContainer.new()
	body_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body_pad.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body_pad.add_theme_constant_override("margin_left", 20)
	body_pad.add_theme_constant_override("margin_right", 20)
	body_pad.add_theme_constant_override("margin_top", 14)
	body_pad.add_theme_constant_override("margin_bottom", 14)
	body_scroll.add_child(body_pad)

	body_vbox = VBoxContainer.new()
	body_vbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body_vbox.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body_vbox.add_theme_constant_override("separation", 10)
	body_vbox.minimum_size_changed.connect(func() -> void:
		if _auto_locked_body and not _closed and is_inside_tree():
			_queue_split_layout_sync()
		if not _closed and is_inside_tree() and _pref_modal_size.y <= 0.0:
			call_deferred("_fit_modal_to_viewport")
	)
	body_vbox.child_entered_tree.connect(func(ch: Node) -> void:
		if ch != null and bool(ch.get_meta("uw2_is_split", false)):
			_queue_split_layout_sync()
	)
	body_pad.add_child(body_vbox)

	# Footer (hidden automatically when both toast and actions are empty,
	footer_bar = PanelContainer.new()
	footer_bar.visible = false
	footer_bar.theme_type_variation = &"ModalFooter"
	outer.add_child(footer_bar)

	var frow := HBoxContainer.new()
	frow.add_theme_constant_override("separation", 10)
	footer_bar.add_child(frow)

	toast_lbl = Label.new()
	toast_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	toast_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	toast_lbl.add_theme_font_size_override("font_size", 13)
	toast_lbl.add_theme_color_override("font_color", Uw2Theme.SUCCESS_GREEN)
	toast_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	frow.add_child(toast_lbl)

	footer_right = HBoxContainer.new()
	footer_right.add_theme_constant_override("separation", 8)
	footer_right.child_entered_tree.connect(func(_n: Node) -> void: _sync_footer_vis())
	footer_right.child_exiting_tree.connect(func(_n: Node) -> void: call_deferred("_sync_footer_vis"))
	frow.add_child(footer_right)

func _enter_tree() -> void:
	enter_modal_stack()

func enter_modal_stack() -> void:
	if _closed:
		return
	_modal_stack.erase(self)
	_modal_stack.append(self)
	_notify_stack_changed()

func leave_modal_stack() -> void:
	_leave_modal_stack()

func set_locked_body(locked: bool) -> void:
	_explicit_locked_body = locked
	_apply_body_host_mode()

func _apply_body_host_mode() -> void:
	if not is_instance_valid(body_pad) or not is_instance_valid(body_scroll) or not is_instance_valid(_body_fixed_host):
		return
	var use_fixed := _explicit_locked_body or _auto_locked_body
	if _auto_locked_body and not _explicit_locked_body:
		# Leave the outer page scrollable if the panes and action strip cannot fit.
		var available := modal_panel.custom_minimum_size - Vector2(12, 12)
		for bar in [header_bar, banner_panel, footer_bar]:
			if bar.visible:
				available.y -= bar.get_combined_minimum_size().y
		var needed := body_pad.get_combined_minimum_size()
		use_fixed = needed.x <= available.x and needed.y <= available.y
	var target_parent: Node = _body_fixed_host if use_fixed else body_scroll
	if body_pad.get_parent() != target_parent:
		_reparenting_depth += 1
		body_pad.reparent(target_parent, false)
		_reparenting_depth -= 1
	_body_fixed_host.visible = use_fixed
	body_scroll.visible = not use_fixed

func _queue_split_layout_sync() -> void:
	if _split_layout_queued:
		return
	_split_layout_queued = true
	call_deferred("_sync_split_panes_scroll")

static func is_compact_viewport(node: Control) -> bool:
	if node == null or not node.is_inside_tree():
		return false
	var vp := node.get_viewport_rect().size
	return vp.x < PANEL_STACK_WIDTH or vp.y < 540.0

static func is_compact_global() -> bool:
	var ml := Engine.get_main_loop()
	if ml is SceneTree:
		var vp := (ml as SceneTree).root.get_visible_rect().size
		if vp.x >= 100.0 and vp.y >= 100.0:
			return vp.x < PANEL_STACK_WIDTH or vp.y < 540.0
	return false

func _sync_split_panes_scroll() -> void:
	_split_layout_queued = false
	if _closed or not is_instance_valid(body_vbox):
		return
	var has_top_split := false
	for ch in body_vbox.get_children():
		if ch is BoxContainer and bool(ch.get_meta("uw2_is_split", false)):
			var stacked_sizes: Array = ch.get_meta("stacked_sizes", [])
			var stacked := not stacked_sizes.is_empty() and is_compact_viewport(self)
			if not stacked_sizes.is_empty():
				ch.vertical = stacked
			if not ch.has_meta("panes_ready"):
				_ensure_split_children_scrollable(ch)
				ch.set_meta("panes_ready", true)
			for idx in range(mini(stacked_sizes.size(), ch.get_child_count())):
				ch.get_child(idx).custom_minimum_size.y = stacked_sizes[idx] if stacked else 0
			has_top_split = has_top_split or not stacked
	_auto_locked_body = has_top_split
	_apply_body_host_mode()

static func _node_has_scroll_child(node: Node) -> bool:
	if node is ScrollContainer:
		return true
	for c in node.get_children():
		if _node_has_scroll_child(c):
			return true
	return false

static func _ensure_split_children_scrollable(split: BoxContainer) -> void:
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.custom_minimum_size.y = 0.0
	for pane_n in split.get_children():
		if not (pane_n is Control):
			continue
		var pane := pane_n as Control
		pane.size_flags_vertical = Control.SIZE_EXPAND_FILL
		pane.custom_minimum_size.y = 0.0
		var target_vb: VBoxContainer = null
		if pane is VBoxContainer:
			target_vb = pane as VBoxContainer
		elif pane is PanelContainer and pane.has_meta("uw2_titled_panel_body"):
			var tb_v: Variant = pane.get_meta("uw2_titled_panel_body")
			if tb_v is VBoxContainer:
				target_vb = tb_v as VBoxContainer
		if _node_has_scroll_child(pane):
			var scs: Array[ScrollContainer] = []
			collect_scroll_containers(pane, scs)
			var multi_sc := scs.size() > 1
			for sc_c in scs:
				var is_shrunk := (sc_c.size_flags_vertical & Control.SIZE_EXPAND) == 0 and sc_c.custom_minimum_size.y > 0.0
				if (multi_sc and is_shrunk) or bool(sc_c.get_meta("uw2_keep_scroll_height", false)):
					continue
				sc_c.size_flags_vertical = Control.SIZE_EXPAND_FILL
				sc_c.custom_minimum_size.y = 0.0
			continue
		if target_vb == null:
			continue
		var to_wrap: Array[Node] = []
		for c in target_vb.get_children():
			if bool(c.get_meta("uw2_pane_header", false)):
				continue
			to_wrap.append(c)
		if to_wrap.is_empty():
			continue
		var sc := ScrollContainer.new()
		sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
		sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		sc.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
		sc.custom_minimum_size.y = 0.0
		var pad := MarginContainer.new()
		pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		pad.size_flags_vertical = Control.SIZE_EXPAND_FILL
		var is_framed_pane := bool(target_vb.get_meta("uw2_framed_pane", false))
		pad.add_theme_constant_override("margin_left", 8 if is_framed_pane else 0)
		pad.add_theme_constant_override("margin_right", 12 if is_framed_pane else 10)
		pad.add_theme_constant_override("margin_top", 8 if is_framed_pane else 0)
		pad.add_theme_constant_override("margin_bottom", 8 if is_framed_pane else 0)
		var inner := VBoxContainer.new()
		inner.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		inner.size_flags_vertical = Control.SIZE_EXPAND_FILL
		inner.add_theme_constant_override("separation", 8 if is_framed_pane else target_vb.get_theme_constant("separation"))
		pad.add_child(inner)
		sc.add_child(pad)
		target_vb.add_child(sc)
		_reparenting_depth += 1
		for c in to_wrap:
			c.reparent(inner, false)
			_fix_wrapped_richtext(c)
		_reparenting_depth -= 1
		if pane is PanelContainer and pane.has_meta("uw2_titled_panel_body") and to_wrap.size() == 1 and to_wrap[0] is PanelContainer:
			var sole := to_wrap[0] as PanelContainer
			if sole.theme_type_variation == &"ActionBox" or sole.theme_type_variation == &"ActionBoxCompact":
				sole.theme_type_variation = &"ActionBoxFlush"
				sole.size_flags_vertical = Control.SIZE_EXPAND_FILL

static func _fix_wrapped_richtext(node: Node) -> void:
	if node is RichTextLabel:
		var rtl := node as RichTextLabel
		rtl.fit_content = true
		rtl.scroll_active = false
	for ch in node.get_children():
		_fix_wrapped_richtext(ch)

func _ready() -> void:
	Uw2Theme.clear_stale_hover_overrides(true)
	var vp_node := get_viewport()
	if vp_node != null and not vp_node.size_changed.is_connected(_fit_modal_to_viewport):
		vp_node.size_changed.connect(_fit_modal_to_viewport)
	_fit_modal_to_viewport()
	call_deferred("_fit_modal_to_viewport")
	if modal_panel != null and is_inside_tree() and not Uw2Theme.is_headless():
		modal_panel.modulate.a = 0.0
		modal_panel.scale = Vector2(0.982, 0.982)
		if _dim != null:
			_dim.modulate.a = 0.0
		call_deferred("_play_open_pop")

func _notification(what: int) -> void:
	if what == NOTIFICATION_RESIZED and is_instance_valid(modal_panel):
		_fit_modal_to_viewport()

func set_preferred_size(sz: Vector2) -> void:
	_pref_modal_size = sz
	_fit_modal_to_viewport()

func _fit_modal_to_viewport() -> void:
	if not is_instance_valid(modal_panel):
		return
	if bool(get_meta("uw2_collapsed", false)):
		return
	if not is_inside_tree():
		modal_panel.custom_minimum_size = _pref_modal_size
		return
	var vp := get_viewport_rect().size
	if vp.x < 100.0 or vp.y < 100.0:
		return
	# Keep modal content strictly below topbar (Uw2Shell.TOPBAR_H) and clear of notch/safe area.
	var safe := Uw2Theme.get_safe_area_insets(get_viewport())
	var s_l := float(safe["left"])
	var s_r := float(safe["right"])
	var s_b := float(safe["bottom"])
	var top_guard := float(safe["top"]) if bool(get_meta("uw2_ignore_topbar", false)) else maxf(float(safe["top"]), Uw2Shell.TOPBAR_H - global_position.y)
	if is_instance_valid(_center_holder):
		_center_holder.offset_top = top_guard
		_center_holder.offset_left = s_l
		_center_holder.offset_right = -s_r
		_center_holder.offset_bottom = -s_b
	var host_w := (size.x if size.x >= 100.0 else vp.x) - s_l - s_r
	var host_h := (size.y if size.y >= 100.0 else vp.y) - s_b
	var avail_h := maxf(240.0, host_h - top_guard)
	var max_w := maxf(320.0, host_w - 24.0)
	var max_h := maxf(240.0, avail_h - 16.0)
	var v_pad := 10 if avail_h <= 560.0 else clampi(roundi(host_h * 0.014), 14, 20)
	if is_instance_valid(body_pad) and not bool(body_pad.get_meta("uw2_zero_pad", false)):
		var h_pad := 14 if host_w < 820 else clampi(roundi(host_w * 0.018), 22, 28)
		body_pad.add_theme_constant_override("margin_left", h_pad)
		body_pad.add_theme_constant_override("margin_right", h_pad)
		body_pad.add_theme_constant_override("margin_top", v_pad)
		body_pad.add_theme_constant_override("margin_bottom", v_pad)
	var tw := minf(_pref_modal_size.x, max_w)
	var th := minf(_pref_modal_size.y, max_h) if _pref_modal_size.y > 0.0 else 0.0
	if is_instance_valid(body_scroll):
		if _pref_modal_size.y > 0.0:
			body_scroll.custom_minimum_size = Vector2.ZERO
		else:
			var chrome_h := 8.0
			if is_instance_valid(header_bar) and header_bar.visible:
				chrome_h += maxf(42.0, header_bar.get_combined_minimum_size().y)
			if is_instance_valid(banner_panel) and banner_panel.visible:
				chrome_h += banner_panel.get_combined_minimum_size().y
			if is_instance_valid(footer_bar) and footer_bar.visible:
				chrome_h += footer_bar.get_combined_minimum_size().y
			var avail_body := maxf(72.0, max_h - chrome_h)
			var want_body := body_pad.get_combined_minimum_size().y if is_instance_valid(body_pad) else 0.0
			body_scroll.custom_minimum_size = Vector2(0.0, minf(want_body, avail_body))
	modal_panel.custom_minimum_size = Vector2(tw, th)
	_queue_split_layout_sync()
	if modal_panel.size.y > max_h or modal_panel.size.x > max_w:
		modal_panel.size = Vector2(minf(modal_panel.size.x, max_w), minf(modal_panel.size.y, max_h))

func get_body_viewport_budget() -> Vector2:
	var vp := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
	if vp.x < 100.0 or vp.y < 100.0:
		vp = Vector2(1280.0, 720.0)
	var safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var s_l := float(safe["left"])
	var s_r := float(safe["right"])
	var s_b := float(safe["bottom"])
	var top_guard := float(safe["top"]) if bool(get_meta("uw2_ignore_topbar", false)) else maxf(float(safe["top"]), Uw2Shell.TOPBAR_H - (global_position.y if is_inside_tree() else 0.0))
	var host_w := (size.x if size.x >= 100.0 else vp.x) - s_l - s_r
	var host_h := (size.y if size.y >= 100.0 else vp.y) - s_b
	var avail_h := maxf(240.0, host_h - top_guard)
	var max_w := maxf(320.0, host_w - 24.0)
	var max_h := maxf(240.0, avail_h - 16.0)
	var tw := minf(_pref_modal_size.x, max_w)
	var th := minf(_pref_modal_size.y, max_h) if _pref_modal_size.y > 0.0 else max_h
	var h_pad := 40.0
	var v_pad := 20.0 if avail_h <= 560.0 else 28.0
	var chrome_h := 56.0
	if is_instance_valid(banner_panel) and banner_panel.visible:
		chrome_h += maxf(54.0, banner_panel.get_combined_minimum_size().y)
	if is_instance_valid(footer_bar) and footer_bar.visible:
		chrome_h += maxf(40.0, footer_bar.get_combined_minimum_size().y)
	return Vector2(maxf(240.0, tw - h_pad - 12.0), maxf(140.0, th - chrome_h - v_pad - 12.0))

func _play_open_pop() -> void:
	if _closed or not is_instance_valid(modal_panel) or not modal_panel.is_inside_tree():
		return
	_open_tween = Uw2Theme.animate_modal_open(_dim, modal_panel, _center_holder)

func _exit_tree() -> void:
	var vp_node := get_viewport()
	if vp_node != null and vp_node.size_changed.is_connected(_fit_modal_to_viewport):
		vp_node.size_changed.disconnect(_fit_modal_to_viewport)
	_leave_modal_stack()
	for b in _cleanup_boxes:
		if b is Array:
			(b as Array).clear()
	_cleanup_boxes.clear()

func _leave_modal_stack() -> void:
	if _modal_stack.has(self):
		_modal_stack.erase(self)
		_notify_stack_changed()

func _is_top_modal() -> bool:
	return has_open_modal() and _modal_stack.back() == self

func _collect_row_cards(node: Node, out: Array[Button]) -> void:
	if node is Button:
		var b := node as Button
		if b.visible and not b.disabled and b.has_meta("uw2_row_card") and not bool(b.get_meta("uw2_nav_skip", false)):
			out.append(b)
	for ch in node.get_children():
		_collect_row_cards(ch, out)

static func _ensure_control_in_scroll(ctrl: Control) -> void:
	if ctrl == null or not is_instance_valid(ctrl):
		return
	var cur: Node = ctrl.get_parent()
	while cur != null:
		if cur is ScrollContainer:
			(cur as ScrollContainer).ensure_control_visible(ctrl)
			return
		cur = cur.get_parent()

func ensure_selected_row_visible() -> void:
	if not is_instance_valid(body_vbox):
		return
	var rows: Array[Button] = []
	_collect_row_cards(body_vbox, rows)
	for r in rows:
		if bool(r.get_meta("uw2_selected", false)):
			_ensure_control_in_scroll(r)
			return

func _input(event: InputEvent) -> void:
	if not visible or not _is_top_modal():
		return
	if _closed:
		if event is InputEventKey or event is InputEventMouseButton:
			get_viewport().set_input_as_handled()
		return
	var focus_owner := get_viewport().gui_get_focus_owner()
	var editing_text := focus_owner is LineEdit or focus_owner is TextEdit
	var adjusting_range := focus_owner is Range
	if event is InputEventKey and event.pressed:
		var kev := event as InputEventKey
		var kc := kev.keycode
		if kc == KEY_ESCAPE and not kev.echo and _cancelable:
			get_viewport().set_input_as_handled()
			_trigger_close()
			return
		if editing_text:
			return
		if (kc == KEY_LEFT or kc == KEY_RIGHT or kc == KEY_A or kc == KEY_D) and not kev.echo and not adjusting_range and _tab_buttons.size() > 1:
			var enabled_tabs: Array[Button] = []
			var cur_idx := -1
			for tb in _tab_buttons:
				if is_instance_valid(tb) and tb.visible and not tb.disabled:
					if bool(tb.get_meta("uw2_tab_active", false)):
						cur_idx = enabled_tabs.size()
					enabled_tabs.append(tb)
			if enabled_tabs.size() > 1:
				var delta := -1 if (kc == KEY_LEFT or kc == KEY_A) else 1
				var next_idx := (cur_idx + delta + enabled_tabs.size()) % enabled_tabs.size() if cur_idx >= 0 else 0
				get_viewport().set_input_as_handled()
				enabled_tabs[next_idx].emit_signal("pressed")
				return
		if (kc == KEY_UP or kc == KEY_DOWN or kc == KEY_W or kc == KEY_S) and not adjusting_range:
			var rows: Array[Button] = []
			_collect_row_cards(body_vbox, rows)
			if rows.size() > 1:
				var cur_row := -1
				var has_selection := false
				for ri in range(rows.size()):
					if bool(rows[ri].get_meta("uw2_selected", false)):
						cur_row = ri
						has_selection = true
						break
				if cur_row < 0 and focus_owner is Button:
					cur_row = rows.find(focus_owner as Button)
				var delta := -1 if (kc == KEY_UP or kc == KEY_W) else 1
				var next_row: int
				if cur_row < 0:
					next_row = 0 if delta > 0 else rows.size() - 1
				elif kev.echo:
					next_row = clampi(cur_row + delta, 0, rows.size() - 1)
				else:
					next_row = (cur_row + delta + rows.size()) % rows.size()
				get_viewport().set_input_as_handled()
				if next_row != cur_row:
					var target_btn := rows[next_row]
					_ensure_control_in_scroll(target_btn)
					target_btn.grab_focus()
					if has_selection:
						target_btn.emit_signal("pressed")
						ensure_selected_row_visible.call_deferred()
				return
		if not kev.echo and (kc == KEY_ENTER or kc == KEY_KP_ENTER) and focus_owner is Button and modal_panel.is_ancestor_of(focus_owner):
			var fb := focus_owner as Button
			if fb.visible and not fb.disabled:
				get_viewport().set_input_as_handled()
				fb.emit_signal("pressed")
				return
	elif event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_RIGHT and _cancelable and _backdrop_close_enabled and not editing_text:
		get_viewport().set_input_as_handled()
		call_deferred("_trigger_close")

func _trigger_close() -> void:
	if _closed:
		return
	if _on_back.is_valid() and bool(_on_back.call()):
		return
	if _on_close.is_valid():
		_on_close.call()
	else:
		close()

func close(after_fade: Callable = Callable()) -> void:
	if _closed:
		return
	_closed = true
	if _open_tween != null and _open_tween.is_valid():
		_open_tween.kill()
	# While a choice is pending, let _exit_tree release the input lock.
	# The same click or a repeated key must not reach the underlying window.
	if not after_fade.is_valid():
		_leave_modal_stack()
		mouse_filter = Control.MOUSE_FILTER_IGNORE
	Uw2Theme.clear_stale_hover_overrides(true)
	closed_modal.emit()
	var fade := Uw2Theme.animate_modal_close(self, _dim, modal_panel)
	# A choice may rebuild the window underneath or open the next prompt.
	# Keep that work out of the frame in which the fade starts.
	if after_fade.is_valid():
		if fade != null:
			fade.finished.connect(after_fade, CONNECT_ONE_SHOT)
		else:
			after_fade.call()

const DOUBLE_CLICK_MS := 400

static func bind_double_click(
	btn: Control,
	tracker: Dictionary,
	item_key: Variant,
	on_confirm: Callable,
	is_selected: Callable = Callable(),
	enabled: bool = true
) -> void:
	## Per-item double-click guard: ignores Godot's global mb.double_click flag
	## (which misfires when rapidly clicking item A then moving to item B on mouse or touch).
	btn.gui_input.connect(func(ev: InputEvent) -> void:
		if not (ev is InputEventMouseButton):
			return
		var mb := ev as InputEventMouseButton
		if not mb.pressed or mb.button_index != MOUSE_BUTTON_LEFT:
			return
		if not enabled:
			tracker["dbl_key"] = null
			tracker["dbl_ms"] = 0
			return
		var now_ms := Time.get_ticks_msec()
		var prev_key: Variant = tracker.get("dbl_key", null)
		var prev_ms := int(tracker.get("dbl_ms", 0))
		var same_key: bool = typeof(prev_key) == typeof(item_key) and prev_key == item_key
		var sel_ok := (not is_selected.is_valid()) or bool(is_selected.call())
		if same_key and sel_ok and (now_ms - prev_ms) <= DOUBLE_CLICK_MS:
			tracker["dbl_key"] = null
			tracker["dbl_ms"] = 0
			btn.accept_event()
			on_confirm.call()
		else:
			tracker["dbl_key"] = item_key
			tracker["dbl_ms"] = now_ms
	)

func set_backdrop_close_enabled(on: bool) -> void:
	_backdrop_close_enabled = on

func set_callbacks(on_close: Callable, on_back: Callable = Callable()) -> void:
	_on_close = on_close
	_on_back = on_back

func _sync_footer_vis() -> void:
	if footer_bar == null:
		return
	var has_toast := toast_lbl != null and not toast_lbl.text.strip_edges().is_empty()
	var has_btns := footer_right != null and footer_right.get_child_count() > 0
	footer_bar.visible = has_toast or has_btns

func set_toast(text: String, ok: bool = true) -> void:
	toast_lbl.text = text.replace("\n", " ").strip_edges()
	toast_lbl.add_theme_color_override("font_color", Uw2Theme.SUCCESS_GREEN if ok else Uw2Theme.DANGER_RED)
	_sync_footer_vis()

func set_banner_visible(vis: bool) -> void:
	banner_panel.visible = vis

static func set_scroll_key(sc: ScrollContainer, key: String) -> void:
	if sc != null and is_instance_valid(sc) and not key.is_empty():
		sc.set_meta("uw2_scroll_key", key)

func set_scroll_scope(scope: String) -> void:
	var next_scope := scope if not scope.is_empty() else "__default__"
	if next_scope == _scroll_scope:
		return
	if not _scroll_saved_pass and body_vbox != null and body_vbox.get_child_count() > 0:
		save_subtree_scrolls(body_vbox, _scroll_mem, _scroll_scope, _scroll_keyed_mem)
		_scroll_saved_pass = true
		call_deferred("_clear_scroll_saved_pass")
	_scroll_scope = next_scope

func _clear_scroll_saved_pass() -> void:
	if not _scroll_restore_queued:
		_scroll_saved_pass = false

func set_tabs(specs: Array, compact_tab: bool = false) -> void:
	banner_panel.theme_type_variation = &"TabStrip" if not specs.is_empty() else &"ModalBanner"
	var active_scope := "__default__"
	for i in range(specs.size()):
		var sp: Dictionary = specs[i]
		if bool(sp.get("active", false)):
			active_scope = "tab:%d" % i
			break
	set_scroll_scope(active_scope)
	var can_reuse := _tab_buttons.size() == specs.size()
	if can_reuse:
		for i in range(specs.size()):
			var btn_ex := _tab_buttons[i]
			if not is_instance_valid(btn_ex) or btn_ex.text != str((specs[i] as Dictionary).get("label", "")):
				can_reuse = false
				break
	if can_reuse:
		for i in range(specs.size()):
			var spec: Dictionary = specs[i]
			var btn := _tab_buttons[i]
			var was_act := bool(btn.get_meta("uw2_tab_active", false))
			var is_act := bool(spec.get("active", false))
			var prev_compact := bool(btn.get_meta("uw2_tab_compact", false))
			btn.disabled = bool(spec.get("disabled", false))
			btn.set_meta("uw2_tab_active", is_act)
			btn.set_meta("uw2_tab_compact", compact_tab)
			btn.set_meta("_uw2_tab_cb", spec.get("on_click", Callable()))
			Uw2Theme.set_interactive_cursor(btn, not btn.disabled)
			var old_var: StringName = (&"CompactTabButtonActive" if was_act else &"CompactTabButton") if prev_compact else (&"TabButtonActive" if was_act else &"TabButton")
			var new_var: StringName = (&"CompactTabButtonActive" if is_act else &"CompactTabButton") if compact_tab else (&"TabButtonActive" if is_act else &"TabButton")
			if was_act != is_act:
				Uw2Theme.animate_tab_transition(btn, old_var, new_var, 0.14)
			elif old_var != new_var:
				btn.theme_type_variation = new_var
		return
	for c in toolbar_box.get_children():
		toolbar_box.remove_child(c)
		c.queue_free()
	_tab_buttons.clear()
	for spec_v in specs:
		var spec: Dictionary = spec_v
		var btn := Button.new()
		btn.text = str(spec.get("label", ""))
		btn.disabled = bool(spec.get("disabled", false))
		btn.custom_minimum_size = Vector2(0, 28 if compact_tab else 30)
		var is_act := bool(spec.get("active", false))
		btn.set_meta("uw2_tab_active", is_act)
		btn.set_meta("uw2_tab_compact", compact_tab)
		btn.set_meta("_uw2_tab_cb", spec.get("on_click", Callable()))
		style_tab_button(btn, is_act, compact_tab)
		btn.pressed.connect(func() -> void:
			var cb_cur: Variant = btn.get_meta("_uw2_tab_cb", Callable())
			if cb_cur is Callable and (cb_cur as Callable).is_valid():
				(cb_cur as Callable).call()
		)
		toolbar_box.add_child(btn)
		_tab_buttons.append(btn)

func clear_body() -> void:
	if not _scroll_saved_pass and body_vbox.get_child_count() > 0:
		save_subtree_scrolls(body_vbox, _scroll_mem, _scroll_scope, _scroll_keyed_mem)
	_scroll_saved_pass = true
	_scroll_restore_gen += 1
	_auto_locked_body = false
	_apply_body_host_mode()
	for c in body_vbox.get_children():
		body_vbox.remove_child(c)
		c.queue_free()
	if not _scroll_restore_queued:
		_scroll_restore_queued = true
		call_deferred("_finish_scroll_restore")

func _finish_scroll_restore() -> void:
	_scroll_restore_queued = false
	_scroll_saved_pass = false
	var scope := _scroll_scope
	var gen := _scroll_restore_gen
	apply_subtree_scrolls(body_vbox, _scroll_mem, scope, _scroll_keyed_mem)
	if not is_inside_tree():
		return
	var any_nonzero := false
	if _scroll_mem.has(scope):
		for v in _scroll_mem[scope]:
			if (v as Vector2i).x > 0 or (v as Vector2i).y > 0:
				any_nonzero = true
				break
	if not any_nonzero and not _scroll_keyed_mem.is_empty():
		var cur_scs: Array[ScrollContainer] = []
		collect_scroll_containers(body_vbox, cur_scs)
		for sc in cur_scs:
			var sk := str(sc.get_meta("uw2_scroll_key", ""))
			if not sk.is_empty() and _scroll_keyed_mem.has(sk):
				var kv: Vector2i = _scroll_keyed_mem[sk]
				if kv.x > 0 or kv.y > 0:
					any_nonzero = true
					break
	if not any_nonzero:
		return
	var self_ref: WeakRef = weakref(self)
	var tree := get_tree()
	if tree != null:
		tree.process_frame.connect(func() -> void:
			var sh := self_ref.get_ref() as Uw2WorkbenchShell
			if sh != null and not sh.is_queued_for_deletion() and sh.is_inside_tree() and gen == sh._scroll_restore_gen and sh._scroll_scope == scope:
				apply_subtree_scrolls(sh.body_vbox, sh._scroll_mem, scope, sh._scroll_keyed_mem)
		, CONNECT_ONE_SHOT)

static func collect_scroll_containers(root: Node, out: Array[ScrollContainer]) -> void:
	if root == null or not is_instance_valid(root) or root.is_queued_for_deletion():
		return
	if root is ScrollContainer:
		out.append(root as ScrollContainer)
	for ch in root.get_children():
		collect_scroll_containers(ch, out)

static func save_subtree_scrolls(root: Node, mem: Dictionary, scope: String, keyed_mem: Dictionary = {}) -> void:
	var scs: Array[ScrollContainer] = []
	collect_scroll_containers(root, scs)
	if scs.is_empty():
		return
	var vals: Array[Vector2i] = []
	for sc in scs:
		var pos := Vector2i(sc.scroll_horizontal, sc.scroll_vertical)
		var sk := str(sc.get_meta("uw2_scroll_key", ""))
		if not sk.is_empty():
			keyed_mem[sk] = pos
		else:
			vals.append(pos)
	if not vals.is_empty():
		mem[scope] = vals

static func apply_subtree_scrolls(root: Node, mem: Dictionary, scope: String, keyed_mem: Dictionary = {}) -> void:
	if root == null or not is_instance_valid(root):
		return
	var scs: Array[ScrollContainer] = []
	collect_scroll_containers(root, scs)
	if scs.is_empty():
		return
	var vals: Array = mem.get(scope, [])
	var u_idx := 0
	for sc in scs:
		if not is_instance_valid(sc):
			continue
		var sk := str(sc.get_meta("uw2_scroll_key", ""))
		if not sk.is_empty():
			var kv: Vector2i = keyed_mem.get(sk, Vector2i.ZERO)
			sc.scroll_horizontal = kv.x
			sc.scroll_vertical = kv.y
		else:
			if u_idx < vals.size():
				var v: Vector2i = vals[u_idx]
				sc.scroll_horizontal = v.x
				sc.scroll_vertical = v.y
			u_idx += 1

static func restore_subtree_scrolls(root: Control, mem: Dictionary, scope: String) -> void:
	if root == null or not is_instance_valid(root) or not mem.has(scope):
		return
	apply_subtree_scrolls(root, mem, scope)
	var tree: SceneTree = root.get_tree() if root.is_inside_tree() else (Engine.get_main_loop() as SceneTree)
	if tree == null:
		return
	var gen := int(root.get_meta("_uw2_srestore_gen", 0)) + 1
	root.set_meta("_uw2_srestore_gen", gen)
	var root_ref: WeakRef = weakref(root)
	tree.process_frame.connect(func() -> void:
		var nd := root_ref.get_ref() as Control
		if nd != null and not nd.is_queued_for_deletion() and nd.is_inside_tree() and int(nd.get_meta("_uw2_srestore_gen", 0)) == gen:
			apply_subtree_scrolls(nd, mem, scope)
	, CONNECT_ONE_SHOT)

static func restore_scroll_pos(sc: ScrollContainer, scroll_v: int, scroll_h: int = 0) -> void:
	if sc == null or not is_instance_valid(sc):
		return
	sc.scroll_horizontal = scroll_h
	sc.scroll_vertical = scroll_v
	if scroll_v > 0 or scroll_h > 0:
		var tree: SceneTree = sc.get_tree() if sc.is_inside_tree() else (Engine.get_main_loop() as SceneTree)
		if tree == null:
			return
		var sc_ref: WeakRef = weakref(sc)
		tree.process_frame.connect(func() -> void:
			var sc2 := sc_ref.get_ref() as ScrollContainer
			if sc2 != null and not sc2.is_queued_for_deletion() and sc2.is_inside_tree():
				sc2.scroll_horizontal = scroll_h
				sc2.scroll_vertical = scroll_v
		, CONNECT_ONE_SHOT)

func add_header_pill(text: String, tone: String = "") -> Control:
	var p := make_header_pill(text, tone)
	header_right.add_child(p)
	header_right.move_child(p, header_right.get_child_count() - 2)
	return p

# ---------------- Static Styling & Reusable Builders ----------------

static func fmt_num(n: int) -> String:
	return Uw2TextUtil.fmt_num(n)

static func make_num_input(init_val: int, min_v: int, max_v: int, on_change: Callable, commit_only: bool = false, compact: bool = false) -> LineEdit:
	var le := LineEdit.new()
	le.text = str(clampi(init_val, min_v, maxi(min_v, max_v)))
	le.alignment = HORIZONTAL_ALIGNMENT_CENTER if compact else HORIZONTAL_ALIGNMENT_RIGHT
	le.theme_type_variation = &"SmallNumber" if compact else &"AmountInput"
	le.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	le.custom_minimum_size = Vector2(62 if compact else 110, 26 if compact else 28)
	le.add_theme_font_override("font", Uw2Theme.build_font(true))
	le.add_theme_font_size_override("font_size", 13 if compact else 14)
	var syncing := [false]
	var max_box := [max_v]
	var strip_non_digits := func(raw: String) -> String:
		var out := ""
		for i in range(raw.length()):
			var ch := raw[i]
			if ch >= "0" and ch <= "9":
				out += ch
		return out
	var sanitize_digits := func(raw: String) -> String:
		var digits: String = strip_non_digits.call(raw)
		if digits != raw:
			syncing[0] = true
			var prev_col := le.caret_column
			le.text = digits
			le.caret_column = mini(digits.length(), prev_col)
			syncing[0] = false
		return digits
	var parse_and_emit := func(raw: String, snap_text: bool) -> void:
		if syncing[0]:
			return
		var digits: String = sanitize_digits.call(raw)
		if not snap_text and digits.is_empty():
			return
		var parsed := int(digits) if not digits.is_empty() else min_v
		var nv := clampi(parsed, min_v, maxi(min_v, int(max_box[0])))
		if snap_text and le.text != str(nv):
			syncing[0] = true
			le.text = str(nv)
			le.caret_column = le.text.length()
			syncing[0] = false
		if on_change.is_valid():
			on_change.call(nv)
	if commit_only:
		le.text_changed.connect(func(nt: String) -> void:
			if not syncing[0]:
				sanitize_digits.call(nt)
		)
		le.text_submitted.connect(func(nt: String) -> void: parse_and_emit.call(nt, true))
		le.focus_exited.connect(func() -> void: parse_and_emit.call(le.text, true))
	else:
		le.text_changed.connect(func(nt: String) -> void: parse_and_emit.call(nt, false))
		le.text_submitted.connect(func(nt: String) -> void: parse_and_emit.call(nt, true))
		le.focus_exited.connect(func() -> void: parse_and_emit.call(le.text, true))
	le.set_meta("set_num_val", func(v: int) -> void:
		var nv := clampi(v, min_v, maxi(min_v, int(max_box[0])))
		syncing[0] = true
		le.text = str(nv)
		syncing[0] = false
	)
	le.set_meta("set_num_max", func(m: int) -> void:
		max_box[0] = m
	)
	return le

const MONEY_PILL_PREFIX := "__UW2_MONEY__:"

static func fmt_money_pill(money: int) -> String:
	@warning_ignore("integer_division")
	var bars := int(money / 10000)
	return "%s%d:%d" % [MONEY_PILL_PREFIX, bars, money % 10000]

static func _style_header_btn(btn: Button) -> void:
	btn.theme_type_variation = &"ModalHeaderButton"
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)

static func style_tab_button(btn: Button, active: bool, compact_tab: bool = false) -> void:
	btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	btn.custom_minimum_size.y = maxf(btn.custom_minimum_size.y, 28.0 if compact_tab else 30.0)
	if compact_tab:
		btn.theme_type_variation = &"CompactTabButtonActive" if active else &"CompactTabButton"
	else:
		btn.theme_type_variation = &"TabButtonActive" if active else &"TabButton"
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)

static func style_btn(btn: Button, primary: bool = false, compact: bool = false, danger: bool = false) -> void:
	btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	btn.custom_minimum_size.y = maxf(btn.custom_minimum_size.y, 27.0 if compact else 32.0)
	if compact:
		btn.theme_type_variation = &"PrimaryCompactButton" if primary else (&"DangerCompactButton" if danger else &"CompactButton")
	else:
		btn.theme_type_variation = &"PrimaryWorkbenchButton" if primary else (&"DangerWorkbenchButton" if danger else &"WorkbenchButton")
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)

static func make_stepper(items: Array, crew: bool = false) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pc.theme_type_variation = &"StepperBox"
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 3)
	pc.add_child(hb)
	var step_buttons: Array[Button] = []
	for spec in items:
		var b := Button.new()
		b.text = str(spec.get("label", ""))
		b.disabled = bool(spec.get("disabled", false))
		b.custom_minimum_size = Vector2(24, 23) if crew else Vector2(25, 24)
		var active := bool(spec.get("active", false))
		if crew:
			b.theme_type_variation = &"CrewStepActive" if active else &"CrewStep"
		else:
			Uw2Theme.style_stepper_btn(b, active)
		var cb: Callable = spec.get("on_click", Callable())
		if cb.is_valid():
			b.pressed.connect(cb)
		hb.add_child(b)
		step_buttons.append(b)
	pc.set_meta("step_buttons", step_buttons)
	return pc

static func make_seg_group(labels: Array, active_idx: int, on_pick: Callable) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pc.theme_type_variation = &"SegGroupBox"
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 0)
	pc.add_child(hb)
	var n_labels := labels.size()
	for i in range(n_labels):
		var idx := i
		if i > 0:
			var sep := ColorRect.new()
			sep.color = Uw2Theme.SEGMENT_EDGE
			sep.custom_minimum_size = Vector2(1, 18)
			sep.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			hb.add_child(sep)
		var is_act := i == active_idx
		var b := Button.new()
		b.text = str(labels[i])
		b.custom_minimum_size = Vector2(60, 29)
		Uw2Theme.style_seg_btn(b, is_act, 5 if i == 0 else 0, 5 if i == n_labels - 1 else 0)
		if on_pick.is_valid():
			b.pressed.connect(func() -> void: on_pick.call(idx))
		hb.add_child(b)
	return pc

static func _header_pill_variation(tone: String) -> StringName:
	match tone:
		"gold": return &"HeaderPillGold"
		"ok": return &"HeaderPillOk"
		"err": return &"HeaderPillErr"
		_: return &"HeaderPill"

static func make_header_pill(text: String, tone: String = "") -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pc.custom_minimum_size = Vector2(0, 24)
	pc.theme_type_variation = _header_pill_variation(tone)
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 5)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	pc.add_child(hb)

	var money_row := HBoxContainer.new()
	money_row.add_theme_constant_override("separation", 10)
	money_row.alignment = BoxContainer.ALIGNMENT_CENTER
	money_row.visible = false
	var ingot_pair := HBoxContainer.new()
	ingot_pair.tooltip_text = "金块"
	ingot_pair.add_theme_constant_override("separation", 4)
	ingot_pair.alignment = BoxContainer.ALIGNMENT_CENTER
	var ingot_tex := Uw2UiIcons.res_icon("ingot")
	if ingot_tex != null:
		ingot_pair.add_child(Uw2UiIcons.make_icon(ingot_tex, 18))
	var ingot_lbl := Label.new()
	ingot_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	ingot_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	ingot_lbl.add_theme_font_size_override("font_size", 13)
	ingot_lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT)
	ingot_pair.add_child(ingot_lbl)
	money_row.add_child(ingot_pair)

	var coin_pair := HBoxContainer.new()
	coin_pair.tooltip_text = "金币"
	coin_pair.add_theme_constant_override("separation", 4)
	coin_pair.alignment = BoxContainer.ALIGNMENT_CENTER
	var coin_tex := Uw2UiIcons.res_icon("coin")
	if coin_tex != null:
		coin_pair.add_child(Uw2UiIcons.make_icon(coin_tex, 18))
	var coin_lbl := Label.new()
	coin_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	coin_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	coin_lbl.add_theme_font_size_override("font_size", 13)
	coin_lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT)
	coin_pair.add_child(coin_lbl)
	money_row.add_child(coin_pair)
	hb.add_child(money_row)

	var lbl := Label.new()
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 12)
	hb.add_child(lbl)
	pc.set_meta("money_row", money_row)
	pc.set_meta("ingot_lbl", ingot_lbl)
	pc.set_meta("coin_lbl", coin_lbl)
	pc.set_meta("pill_lbl", lbl)
	set_header_pill(pc, text, tone)
	return pc

static func set_header_pill(pc: PanelContainer, text: String, tone: String = "") -> void:
	var lbl: Label = pc.get_meta("pill_lbl")
	var money_row: Control = pc.get_meta("money_row", null) as Control
	var fg := Uw2Theme.SUCCESS_SOFT if tone == "ok" else (Uw2Theme.DANGER_SOFT if tone == "err" else Uw2Theme.GOLD_BRIGHT)
	if money_row != null and text.begins_with(MONEY_PILL_PREFIX):
		var parts := text.substr(MONEY_PILL_PREFIX.length()).split(":")
		var bars_s := parts[0] if parts.size() > 0 else "0"
		var coins_s := parts[1] if parts.size() > 1 else "0"
		var ingot_lbl: Label = pc.get_meta("ingot_lbl")
		var coin_lbl: Label = pc.get_meta("coin_lbl")
		ingot_lbl.text = bars_s
		coin_lbl.text = coins_s
		ingot_lbl.add_theme_color_override("font_color", fg)
		coin_lbl.add_theme_color_override("font_color", fg)
		money_row.visible = true
		lbl.visible = false
		lbl.text = ""
	else:
		if money_row != null:
			money_row.visible = false
		lbl.visible = true
		lbl.text = text
		lbl.add_theme_color_override("font_color", fg)
	pc.theme_type_variation = _header_pill_variation(tone)

static func set_pill(pc: PanelContainer, text: String, tone: String = "", shop := false) -> void:
	pc.theme_type_variation = &"PillOk" if tone == "ok" else (&"PillErr" if tone == "err" else (&"PillGold" if tone == "gold" else &"PillDefault"))
	if shop:
		pc.theme_type_variation = "Shop" + str(pc.theme_type_variation)
	var lbl := pc.get_child(0) as Label
	if lbl != null:
		lbl.text = text
		var fg := Uw2Theme.SUCCESS_DARK if tone == "ok" else (Uw2Theme.PILL_ERROR if tone == "err" else (Uw2Theme.TEXT_GOLD_DARK if tone == "gold" else Uw2Theme.PILL_INK))
		lbl.add_theme_color_override("font_color", fg)

static func make_pill(text: String, tone: String = "", shop := false) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pc.custom_minimum_size = Vector2(0, 17 if shop else 20)
	var lbl := Label.new()
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 11 if shop else 12)
	pc.add_child(lbl)
	set_pill(pc, text, tone, shop)
	return pc

static func make_skill_pill(label: String, owned: bool) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pc.custom_minimum_size = Vector2(0, 22)
	pc.theme_type_variation = &"SkillPillOwned" if owned else &"SkillPill"
	if owned:
		var hb := HBoxContainer.new()
		hb.add_theme_constant_override("separation", 4)
		hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var ic := TextureRect.new()
		ic.texture = Uw2VectorIcon.make_texture("check", 11, Uw2Theme.SUCCESS_DARK)
		ic.custom_minimum_size = Vector2(11, 11)
		ic.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		ic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		ic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
		ic.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var lbl := Label.new()
		lbl.text = label
		lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
		lbl.add_theme_font_size_override("font_size", 12)
		lbl.add_theme_color_override("font_color", Uw2Theme.SUCCESS_DARK)
		hb.add_child(ic)
		hb.add_child(lbl)
		pc.add_child(hb)
	else:
		var lbl := Label.new()
		lbl.text = label
		lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		lbl.add_theme_font_override("font", Uw2Theme.build_font(false))
		lbl.add_theme_font_size_override("font_size", 12)
		lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		pc.add_child(lbl)
	return pc

static func make_empty_box(text: String, action_label: String = "", on_action: Callable = Callable()) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.theme_type_variation = &"EmptyDashedBox"
	pc.draw.connect(Uw2Theme.draw_empty_frame.bind(pc))
	var lbl := Label.new()
	lbl.text = text
	lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 13)
	lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	if action_label.is_empty():
		pc.add_child(lbl)
		return pc
	var vb := VBoxContainer.new()
	vb.alignment = BoxContainer.ALIGNMENT_CENTER
	vb.add_theme_constant_override("separation", 10)
	vb.add_child(lbl)
	var btn := Button.new()
	btn.text = action_label
	btn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	style_btn(btn, false, true)
	if on_action.is_valid():
		btn.pressed.connect(on_action)
	vb.add_child(btn)
	pc.add_child(vb)
	return pc

static func make_split(left_ratio: float = 0.46, stacked_sizes: Array = []) -> BoxContainer:
	var hbox: BoxContainer = BoxContainer.new() if not stacked_sizes.is_empty() else HBoxContainer.new()
	if not stacked_sizes.is_empty():
		hbox.set_meta("stacked_sizes", stacked_sizes)
	hbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hbox.size_flags_vertical = Control.SIZE_EXPAND_FILL
	hbox.add_theme_constant_override("separation", 14)
	hbox.set_meta("left_ratio", left_ratio)
	hbox.set_meta("uw2_is_split", true)
	return hbox

static func _make_panel_header(title: String, right_item: Variant, inset: bool, height: int) -> Dictionary:
	var head_bar := PanelContainer.new()
	head_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_bar.custom_minimum_size = Vector2(0, height)
	head_bar.theme_type_variation = &"PanelBoxHeadInset" if inset else &"PanelBoxHead"
	head_bar.set_meta("uw2_pane_header", true)
	if not inset:
		Uw2Theme.attach_panel_head_watermark(head_bar)
	var hrow := HBoxContainer.new()
	hrow.add_theme_constant_override("separation", 8)
	hrow.alignment = BoxContainer.ALIGNMENT_CENTER
	var tl := Uw2Theme.make_label(title, 13, true, Uw2Theme.INK_DARK if inset else Uw2Theme.HUD_HEAD_GOLD, true)
	tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hrow.add_child(tl)
	if right_item is Control:
		if not inset and right_item is Button:
			var hbtn := right_item as Button
			hbtn.theme_type_variation = &"PanelHeadBtn"
			hbtn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			hbtn.custom_minimum_size = Vector2(0, 23)
			Uw2Theme.set_interactive_cursor(hbtn, not hbtn.disabled)
		hrow.add_child(right_item as Control)
	elif right_item is String and not (right_item as String).is_empty():
		hrow.add_child(Uw2Theme.make_label(right_item, 12, true, Uw2Theme.INK_MUTED if inset else Uw2Theme.HUD_CREAM_TEXT))
	head_bar.add_child(hrow)
	return {"head": head_bar, "head_row": hrow}

static func make_pane(title: String = "", stretch_ratio: float = 1.0, right_title: String = "") -> Dictionary:
	var root := VBoxContainer.new()
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.size_flags_stretch_ratio = stretch_ratio
	if not title.is_empty():
		root.clip_contents = true
		root.add_theme_constant_override("separation", 0)
		root.set_meta("uw2_framed_pane", true)
		root.draw.connect(func() -> void: Uw2Theme.draw_pane_box_bg(root))
		root.add_child(_make_panel_header(title, right_title, false, 29)["head"])
	else:
		root.add_theme_constant_override("separation", 8)
	return {"root": root}

static func make_list_scroll(separation := 0) -> Dictionary:
	var sc := ScrollContainer.new()
	sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var col := VBoxContainer.new()
	col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	col.add_theme_constant_override("separation", separation)
	sc.add_child(col)
	return {"scroll": sc, "list": col}

static func make_action_box(sep: int = 10, compact: bool = false) -> Dictionary:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.theme_type_variation = &"ActionBoxCompact" if compact else &"ActionBox"
	Uw2Theme.attach_paper_background(pc)
	var vb := VBoxContainer.new()
	vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vb.add_theme_constant_override("separation", sep)
	pc.add_child(vb)
	return {"panel": pc, "box": vb}

static func _sync_row(btn: Button) -> void:
	if btn.has_meta("uw2_even_row"):
		btn.remove_theme_stylebox_override("normal")
		btn.remove_meta("uw2_even_row")
	if not btn.get_meta("uw2_selected", false) and btn.get_index() % 2 == 1 and not btn.has_theme_stylebox_override("normal"):
		btn.add_theme_stylebox_override("normal", btn.get_theme_stylebox("even", "ShopTile" if btn.has_meta("uw2_shop_tile") else "RowCard"))
		btn.set_meta("uw2_even_row", true)
	if btn.has_meta("row_pill"):
		Uw2Theme.style_row_pill(btn.get_meta("row_pill"), btn.get_meta("uw2_selected"))
	if btn.has_meta("row_title"):
		var title: Label = btn.get_meta("row_title")
		title.add_theme_color_override("font_color", Uw2Theme.ROW_TITLE_SELECTED if btn.get_meta("uw2_selected") else Uw2Theme.INK_DARK)
	if btn.has_meta("row_subtitle"):
		var subtitle: Label = btn.get_meta("row_subtitle")
		subtitle.add_theme_color_override("font_color", Uw2Theme.ROW_META_SELECTED if btn.get_meta("uw2_selected") else Uw2Theme.INK_MUTED)
	btn.queue_redraw()

static func style_row_card(btn: Button, selected: bool) -> void:
	if not btn.has_meta("uw2_row_card"):
		btn.draw.connect(Uw2Theme.draw_row_selection.bind(btn))
		btn.tree_entered.connect(_sync_row.bind(btn))
	btn.set_meta("uw2_row_card", true)
	btn.set_meta("uw2_selected", selected)
	btn.theme_type_variation = &"RowCardSelected" if selected else &"RowCard"
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)
	btn.modulate.a = 0.42 if btn.disabled else 1.0
	if btn.is_inside_tree():
		_sync_row(btn)

# Both grids share the same tile gutters. A visible scrollbar fits into
# the outer padding so it cannot change the width of just one grid.
static func make_shop_grid(parent: Container, pad: MarginContainer, compact := false) -> GridContainer:
	var content := make_list_scroll()
	var scroll: ScrollContainer = content["scroll"]
	var bar := scroll.get_v_scroll_bar()
	var gutter := pad.get_theme_constant("margin_right")
	var fit_bar := func() -> void:
		var width := ceili(bar.get_combined_minimum_size().x) if bar.visible else 0
		pad.add_theme_constant_override("margin_right", maxi(0, gutter - width))
	bar.visibility_changed.connect(fit_bar)
	parent.add_child(scroll)
	fit_bar.call()
	var grid := GridContainer.new()
	var gap := 6 if compact else 8
	if compact and is_compact_global():
		grid.columns = 1
	else:
		adapt_grid(grid)
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", gap)
	grid.add_theme_constant_override("v_separation", gap)
	content["list"].add_child(grid)
	return grid

static func _shop_tile_height(compact: bool) -> int:
	return 50 if compact else 62

static func make_shop_card(icon_tex: Texture2D, title: String, name_col: Color, pill_txt: String, pill_tone: String, sub_txt: String, sub_col: Color, price_txt: String, price_col: Color, selected: bool, on_click: Callable, compact: bool = false) -> Button:
	var btn := make_row_card(selected, on_click)
	btn.set_meta("uw2_shop_tile", true)
	btn.theme_type_variation = &"ShopTileSelected" if selected else &"ShopTile"
	btn.custom_minimum_size.y = _shop_tile_height(compact)
	var hb := HBoxContainer.new()
	hb.set_anchors_preset(Control.PRESET_FULL_RECT)
	hb.offset_left = 10 if compact else 11
	hb.offset_right = -hb.offset_left
	hb.offset_top = 5 if compact else 7
	hb.offset_bottom = -hb.offset_top
	hb.add_theme_constant_override("separation", 8)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if icon_tex != null:
		var sz := 34 if compact else 42
		hb.add_child(Uw2Theme.make_framed_image(icon_tex, Vector2(sz, sz), 2, 1, Uw2Theme.SHOP_ICON_EDGE, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_CENTERED)["frame"])
	var vb := VBoxContainer.new()
	vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	vb.add_theme_constant_override("separation", 2)
	vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var top := HBoxContainer.new()
	top.add_theme_constant_override("separation", 5)
	top.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var nm := Uw2Theme.make_label(title, 13, true, Uw2Theme.ROW_TITLE_SELECTED if selected else name_col)
	nm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	nm.clip_text = true
	nm.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top.add_child(nm)
	if not pill_txt.is_empty():
		var p := make_pill(pill_txt, pill_tone, true)
		p.mouse_filter = Control.MOUSE_FILTER_IGNORE
		btn.set_meta("row_pill", p)
		top.add_child(p)
	var bot := HBoxContainer.new()
	bot.add_theme_constant_override("separation", 6)
	bot.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if selected:
		if sub_col == Uw2Theme.INK_MUTED:
			sub_col = Uw2Theme.ROW_META_SELECTED
		elif sub_col == Uw2Theme.SUCCESS_GREEN:
			sub_col = Uw2Theme.ROW_OK_SELECTED
		elif sub_col == Uw2Theme.DANGER_RED:
			sub_col = Uw2Theme.ROW_UP_SELECTED
		if price_col == Uw2Theme.SUCCESS_GREEN:
			price_col = Uw2Theme.ROW_OK_SELECTED
	var sl := Uw2Theme.make_label(sub_txt, 12, false, sub_col)
	sl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var pl := Uw2Theme.make_label(price_txt, 12, true, price_col)
	pl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bot.add_child(sl); bot.add_child(pl)
	vb.add_child(top); vb.add_child(bot)
	hb.add_child(vb)
	btn.text = ""
	btn.add_child(hb)
	return btn

static func make_flag_pill() -> PanelContainer:
	var flag := PanelContainer.new()
	flag.theme_type_variation = &"FlagshipPill"
	flag.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	flag.custom_minimum_size.y = 18
	flag.mouse_filter = Control.MOUSE_FILTER_IGNORE
	flag.add_child(Uw2Theme.make_label("旗舰", 11, true, Uw2Theme.FLAGSHIP_TEXT))
	return flag

static func pad_shop_grid(grid: GridContainer, minimum: int = 8, compact: bool = false) -> void:
	var count := grid.get_child_count()
	for i in range(count, maxi(minimum, count + count % 2)):
		var slot := PanelContainer.new()
		slot.theme_type_variation = &"ShopEmpty"
		slot.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		slot.custom_minimum_size.y = _shop_tile_height(compact)
		grid.add_child(slot)

static func make_row_card(selected: bool, on_click: Callable = Callable()) -> Button:
	var btn := Button.new()
	btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn.custom_minimum_size = Vector2(0, 33)
	btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
	style_row_card(btn, selected)
	if on_click.is_valid():
		btn.pressed.connect(on_click)
	return btn

static func fill_row_card_lr(btn: Button, left_text: String, right_text: String = "", left_col: Color = Uw2Theme.INK_DARK, right_col: Color = Uw2Theme.SECTION_GOLD, right_bold: bool = true, icon_tex: Texture2D = null, icon_sz: int = 20) -> void:
	var selected := bool(btn.get_meta("uw2_selected", false))
	if selected and left_col == Uw2Theme.INK_DARK:
		left_col = Uw2Theme.ROW_TITLE_SELECTED
	var hb := HBoxContainer.new()
	hb.set_anchors_preset(Control.PRESET_FULL_RECT)
	hb.offset_left = 16
	hb.offset_right = -12
	hb.offset_top = 4
	hb.offset_bottom = -4
	hb.add_theme_constant_override("separation", 8)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	if icon_tex != null:
		hb.add_child(Uw2UiIcons.make_icon(icon_tex, icon_sz))
	var l_lines := left_text.split("\n")
	if l_lines.size() >= 2:
		var lv := VBoxContainer.new()
		lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		lv.add_theme_constant_override("separation", 2)
		lv.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var l1 := Label.new()
		l1.text = l_lines[0]
		l1.clip_text = true
		l1.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		l1.add_theme_font_override("font", Uw2Theme.build_font(true))
		l1.add_theme_font_size_override("font_size", 14)
		l1.add_theme_color_override("font_color", left_col)
		var l2 := Label.new()
		l2.text = l_lines[1]
		l2.clip_text = true
		l2.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		l2.add_theme_font_size_override("font_size", 12)
		l2.add_theme_color_override("font_color", Uw2Theme.ROW_META_SELECTED if selected else Uw2Theme.INK_MUTED)
		lv.add_child(l1); lv.add_child(l2)
		hb.add_child(lv)
	else:
		var l := Label.new()
		l.text = left_text
		l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		l.size_flags_vertical = Control.SIZE_EXPAND_FILL
		l.add_theme_font_override("font", Uw2Theme.build_font(true))
		l.add_theme_font_size_override("font_size", 14)
		l.add_theme_color_override("font_color", left_col)
		hb.add_child(l)
	if not right_text.is_empty():
		var r_lines := right_text.split("\n")
		if r_lines.size() >= 2:
			var rv := VBoxContainer.new()
			rv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			rv.add_theme_constant_override("separation", 2)
			rv.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var r1 := Label.new()
			r1.text = r_lines[0]
			r1.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			r1.add_theme_font_override("font", Uw2Theme.build_font(true))
			r1.add_theme_font_size_override("font_size", 13)
			r1.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			var r2 := Label.new()
			r2.text = r_lines[1]
			r2.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			r2.add_theme_font_size_override("font_size", 12)
			r2.add_theme_color_override("font_color", Uw2Theme.ROW_META_SELECTED if selected else Uw2Theme.INK_MUTED)
			rv.add_child(r1); rv.add_child(r2)
			hb.add_child(rv)
		else:
			var r := Label.new()
			r.text = right_text
			r.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			r.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
			r.size_flags_vertical = Control.SIZE_EXPAND_FILL
			r.add_theme_font_override("font", Uw2Theme.build_font(right_bold))
			r.add_theme_font_size_override("font_size", 13)
			r.add_theme_color_override("font_color", right_col)
			hb.add_child(r)
	btn.text = ""
	var line_cnt := maxi(l_lines.size(), right_text.split("\n").size() if not right_text.is_empty() else 1)
	var target_h := 50.0 if line_cnt >= 2 else 33.0
	btn.custom_minimum_size = Vector2(btn.custom_minimum_size.x, maxf(btn.custom_minimum_size.y, target_h))
	btn.add_child(hb)

static func make_speech_box(text: String, warn: bool = false) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.theme_type_variation = &"WarnSpeechBox" if warn else &"SpeechBox"
	var lbl := Label.new()
	lbl.text = text
	lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lbl.add_theme_font_size_override("font_size", 13 if warn else 14)
	lbl.add_theme_color_override("font_color", Uw2Theme.NOTICE_DANGER_TITLE if warn else Uw2Theme.INK_DARK)
	pc.add_child(lbl)
	return pc

static func make_divider(col: Color = Uw2Theme.DIVIDER) -> ColorRect:
	var line := ColorRect.new()
	line.color = col
	line.custom_minimum_size = Vector2(0, 1)
	line.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return line

static func make_dashed_divider(col: Color = Uw2Theme.DASHED_DIVIDER, dash: float = 4.0, gap: float = 3.0) -> Control:
	var line := Control.new()
	line.custom_minimum_size = Vector2(0, 1)
	line.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	line.draw.connect(func() -> void:
		var w := line.size.x
		if w <= 1.0:
			return
		var x := 0.0
		var y := 0.5
		while x < w:
			var x2 := minf(w, x + dash)
			line.draw_line(Vector2(x, y), Vector2(x2, y), col, 1.0)
			x += dash + gap
	)
	return line

static func make_mini_kpi(label: String, value: String, val_color: Color = Uw2Theme.INK_DARK) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.theme_type_variation = &"MiniKpiCard"
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 2)
	var kl := Label.new()
	kl.text = label
	kl.add_theme_font_size_override("font_size", 11)
	kl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var kv := Label.new()
	kv.text = value
	kv.add_theme_font_override("font", Uw2Theme.build_font(true))
	kv.add_theme_font_size_override("font_size", 15)
	kv.add_theme_color_override("font_color", val_color)
	vb.add_child(kl)
	vb.add_child(kv)
	pc.add_child(vb)
	return pc

static func make_sup_mini_card(label: String, value: String, val_color: Color = Uw2Theme.INK_DARK) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.theme_type_variation = &"MiniKpiCard"
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 6)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	var kl := Label.new()
	kl.text = label
	kl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	kl.add_theme_font_size_override("font_size", 12)
	kl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var kv := Label.new()
	kv.text = value
	kv.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	kv.add_theme_font_override("font", Uw2Theme.build_font(true))
	kv.add_theme_font_size_override("font_size", 14)
	kv.add_theme_color_override("font_color", val_color)
	hb.add_child(kl)
	hb.add_child(kv)
	pc.add_child(hb)
	return pc

static func make_kv_row(label: String, value: String, val_color: Color = Uw2Theme.INK_DARK, sub_text: String = "", icon: Texture2D = null, icon_size := 16) -> HBoxContainer:
	var hb := HBoxContainer.new()
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	if icon != null:
		hb.add_child(Uw2UiIcons.make_icon(icon, icon_size))
	var l := Label.new()
	l.text = label
	l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l.add_theme_font_size_override("font_size", 13)
	l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	hb.add_child(l)
	var v := Label.new()
	v.text = value
	v.add_theme_font_override("font", Uw2Theme.build_font(true))
	v.add_theme_font_size_override("font_size", 14)
	v.add_theme_color_override("font_color", val_color)
	hb.add_child(v)
	if not sub_text.is_empty():
		var sp := Label.new()
		sp.text = "  " + sub_text
		sp.add_theme_font_size_override("font_size", 12)
		sp.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		hb.add_child(sp)
	return hb

static func make_lead_card(art_url: String, speech: String, warn: bool = false) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.theme_type_variation = &"HudCardFlush"
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 10)
	pc.add_child(hb)
	var fr: Control = null
	if not art_url.is_empty():
		var tex := Uw2Assets.load_texture(art_url)
		if tex != null:
			fr = Uw2Theme.make_lead_illustration(tex)
			hb.add_child(fr)
	var bubble := PanelContainer.new()
	bubble.theme_type_variation = &"LeadSpeech"
	bubble.custom_minimum_size.y = 70
	bubble.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var lbl := Uw2Theme.make_label(speech, 14, false, Uw2Theme.NOTICE_DANGER_TITLE if warn else Uw2Theme.INK_DARK)
	lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	bubble.add_child(lbl)
	hb.add_child(bubble)
	var sync_compact := func() -> void:
		var compact := is_compact_viewport(pc)
		pc.visible = (not compact) or (not speech.strip_edges().is_empty())
		if fr != null:
			fr.visible = not compact
		if compact:
			bubble.custom_minimum_size.y = 0.0
			lbl.add_theme_font_size_override("font_size", 12)
			var base_sb := bubble.get_theme_stylebox("panel", "LeadSpeech")
			if base_sb != null:
				var csb := base_sb.duplicate() as StyleBox
				csb.content_margin_left = 12
				csb.content_margin_right = 10
				csb.content_margin_top = 5
				csb.content_margin_bottom = 5
				bubble.add_theme_stylebox_override("panel", csb)
		else:
			bubble.custom_minimum_size.y = 70.0
			lbl.add_theme_font_size_override("font_size", 14)
			bubble.remove_theme_stylebox_override("panel")
	pc.tree_entered.connect(sync_compact)
	pc.resized.connect(sync_compact)
	return pc

static func _set_panel_padding(pad: MarginContainer, amount: Vector2i) -> void:
	for side in ["left", "right", "top", "bottom"]:
		pad.add_theme_constant_override("margin_" + side, amount.x if side in ["left", "right"] else amount.y)

static func make_panel_padding(amount := PANEL_PADDING) -> MarginContainer:
	var pad := MarginContainer.new()
	pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pad.size_flags_vertical = Control.SIZE_EXPAND_FILL
	_set_panel_padding(pad, amount)
	return pad

static func make_titled_panel(title: String, right_item: Variant = null, inset: bool = true, sep: int = 8, flush_body: bool = false, expand_v: bool = false) -> Dictionary:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.size_flags_vertical = Control.SIZE_EXPAND_FILL if expand_v else Control.SIZE_FILL
	pc.clip_contents = true
	pc.theme_type_variation = &"PanelBoxInset" if inset else &"PanelBox"
	var outer := VBoxContainer.new()
	outer.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	outer.size_flags_vertical = Control.SIZE_EXPAND_FILL
	outer.add_theme_constant_override("separation", 0)
	pc.add_child(outer)

	var header := _make_panel_header(title, right_item, inset, 27 if inset else 30)
	outer.add_child(header["head"])

	var body_pad_m := make_panel_padding(Vector2i.ZERO if flush_body else PANEL_PADDING)
	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.size_flags_vertical = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", sep)
	body_pad_m.add_child(body)
	outer.add_child(body_pad_m)
	pc.set_meta("uw2_titled_panel_body", body)
	return {"panel": pc, "head": header["head"], "head_row": header["head_row"], "box": body, "outer": outer, "body_pad": body_pad_m}

static func _add_table_cell(row: HBoxContainer, cell: Control, column: Variant, ratios: Array, index: int) -> void:
	cell.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if index < ratios.size():
		cell.size_flags_stretch_ratio = float(ratios[index])
	if cell is Label and column is Dictionary:
		match column.get("align", "left"):
			"right": cell.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			"center": cell.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	row.add_child(cell)

static func make_list_subhdr(cols: Array, stretch_ratios: Array = [], table_header := false) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.custom_minimum_size.y = 28 if table_header else 26
	pc.theme_type_variation = &"DataTableHead" if table_header else &"SubHdrBar"
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 8)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	for i in range(cols.size()):
		var col: Variant = cols[i]
		var text := str(col.get("label", "")) if col is Dictionary else str(col)
		var label := Uw2Theme.make_label(text, 12, true, Uw2Theme.HUD_HEAD_GOLD if table_header else Uw2Theme.INK_BROWN, table_header)
		_add_table_cell(row, label, col, stretch_ratios, i)
	pc.add_child(row)
	return pc

static func make_data_table(cols: Array, stretch_ratios: Array = [], framed := true) -> Dictionary:
	var root := PanelContainer.new()
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.clip_contents = true
	root.theme_type_variation = &"DataTableBox" if framed else &"DataTableFlush"
	var vb := VBoxContainer.new()
	vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vb.add_theme_constant_override("separation", 0)
	root.add_child(vb)

	var head := make_list_subhdr(cols, stretch_ratios, true)
	vb.add_child(head)

	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	body.add_theme_constant_override("separation", 0)
	vb.add_child(body)

	var row_cnt := [0]
	var add_row := func(cells: Array) -> PanelContainer:
		var r_idx := int(row_cnt[0])
		row_cnt[0] = r_idx + 1
		var rpc := PanelContainer.new()
		rpc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		rpc.theme_type_variation = &"DataTableRowOdd" if (r_idx % 2) == 1 else &"DataTableRowEven"
		var rhb := HBoxContainer.new()
		rhb.add_theme_constant_override("separation", 8)
		rhb.alignment = BoxContainer.ALIGNMENT_CENTER
		for i in range(cols.size()):
			var val: Variant = cells[i] if i < cells.size() else ""
			if val is Control:
				_add_table_cell(rhb, val, null, stretch_ratios, i)
			else:
				var label := Uw2Theme.make_label(str(val), 12, i == 0)
				label.clip_text = true
				_add_table_cell(rhb, label, cols[i], stretch_ratios, i)
		rpc.add_child(rhb)
		body.add_child(rpc)
		return rpc

	return {"root": root, "head": head, "body": body, "add_row": add_row}

static func _make_row_content(btn: Button, height: int, right_inset := 10, gap := 8) -> HBoxContainer:
	btn.custom_minimum_size.y = height
	var row := HBoxContainer.new()
	row.set_anchors_preset(Control.PRESET_FULL_RECT)
	row.offset_left = 16
	row.offset_right = -right_inset
	row.offset_top = 4
	row.offset_bottom = -4
	row.add_theme_constant_override("separation", gap)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	btn.add_child(row)
	return row

static func _add_row_title(btn: Button, row: HBoxContainer, title: String, subtitle: String, pill: PanelContainer,
		color := Uw2Theme.INK_DARK, large := false) -> void:
	var selected := bool(btn.get_meta("uw2_selected", false))
	var text := VBoxContainer.new()
	text.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	text.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	text.add_theme_constant_override("separation", 2 if large else 1)
	text.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var line := HBoxContainer.new()
	line.add_theme_constant_override("separation", 5)
	line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var label := Uw2Theme.make_label(title, 14 if large else 13, true, Uw2Theme.ROW_TITLE_SELECTED if selected else color)
	label.clip_text = not large
	label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if color == Uw2Theme.INK_DARK:
		btn.set_meta("row_title", label)
	line.add_child(label)
	if pill != null:
		btn.set_meta("row_pill", pill)
		pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
		line.add_child(pill)
	text.add_child(line)
	if not subtitle.is_empty():
		var sub := Uw2Theme.make_label(subtitle, 12 if large else 11, false, Uw2Theme.ROW_META_SELECTED if selected else Uw2Theme.INK_MUTED)
		sub.clip_text = not large
		btn.set_meta("row_subtitle", sub)
		text.add_child(sub)
	row.add_child(text)

static func make_ship_list_row(
	art: Uw2ArtRegistry,
	ship_type_id: int,
	ship_name: String,
	is_flagship: bool,
	sub_text: String,
	right_text: String,
	selected: bool,
	on_click: Callable,
	capacity: float = -1.0,
	right_color: Color = Uw2Theme.TEXT_GOLD_DARK,
	durability_bar := false
) -> Button:
	var btn := make_row_card(selected, on_click)
	var mob_row := is_compact_global()
	var rhb := _make_row_content(btn, 44 if (mob_row and not sub_text.is_empty()) else (46 if not sub_text.is_empty() else 38), 6 if mob_row else 10, 5 if mob_row else 8)
	if mob_row:
		rhb.offset_left = 10
	btn.set_meta("row_hbox", rhb)
	if art != null and ship_type_id >= 0:
		var surl := art.ship_url(ship_type_id)
		if not surl.is_empty():
			var ttex := art.get_texture(surl)
			if ttex != null:
				var tf := Uw2Theme.make_framed_image(ttex, Vector2(26, 20) if mob_row else Vector2(34, 26), 2, 1)
				(tf["frame"] as Control).mouse_filter = Control.MOUSE_FILTER_IGNORE
				rhb.add_child(tf["frame"])
	var pill := make_pill("旗舰", "gold") if is_flagship else null
	_add_row_title(btn, rhb, ship_name, sub_text, pill)
	if not right_text.is_empty():
		var rl := Uw2Theme.make_label(right_text, 11 if mob_row else 12, true, Uw2Theme.ROW_META_SELECTED if selected and capacity >= 0 else right_color)
		rl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		if capacity >= 0:
			var gauge := VBoxContainer.new()
			gauge.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			gauge.custom_minimum_size.x = (44 if durability_bar else 62) if mob_row else (54 if durability_bar else 118)
			gauge.add_theme_constant_override("separation", 3)
			gauge.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var warn := capacity < 0.4 if durability_bar else capacity > 0.85
			var bar := make_bar(capacity, "red" if warn else "green", 5 if durability_bar else 6, -1.0, selected)
			gauge.add_child(bar if durability_bar else rl)
			gauge.add_child(rl if durability_bar else bar)
			rhb.add_child(gauge)
		else:
			rhb.add_child(rl)
	return btn

static func make_entity_row(opts: Dictionary) -> Button:
	var selected := bool(opts.get("selected", false))
	var btn := make_row_card(selected, opts.get("on_click", Callable()))
	btn.disabled = bool(opts.get("disabled", false))
	var sub_txt := str(opts.get("sub_text", ""))
	var portrait: Control = opts.get("portrait")
	var mob_ent := is_compact_global()
	var height := (50 if mob_ent else 62) if portrait else (44 if not sub_txt.is_empty() else 36)
	var rhb := _make_row_content(btn, height, 6 if mob_ent else 10, (6 if mob_ent else 10) if portrait else 8)
	if mob_ent and portrait != null:
		rhb.offset_left = 8
	var ico_tex: Variant = opts.get("icon_tex", null)
	if portrait != null:
		rhb.add_child(portrait)
	elif ico_tex is Texture2D:
		var ic: Control
		if opts.get("figurehead", false):
			ic = Uw2Theme.make_framed_image(ico_tex, Vector2(34, 34), 2, 1, Uw2Theme.SHIP_FRAME_EDGE, Uw2Theme.NAVY_SOFT, TextureRect.STRETCH_KEEP_ASPECT_CENTERED, 2)["frame"]
			btn.custom_minimum_size.y = 44
		else:
			ic = Uw2UiIcons.make_icon(ico_tex as Texture2D, int(opts.get("icon_size", 20)))
		ic.mouse_filter = Control.MOUSE_FILTER_IGNORE
		rhb.add_child(ic)
	var pill: PanelContainer
	var spec: Variant = opts.get("pill")
	if spec is Dictionary and not str(spec.get("text", "")).is_empty():
		pill = make_pill(str(spec["text"]), str(spec.get("tone", "")))
	_add_row_title(btn, rhb, str(opts.get("name", "")), sub_txt, pill, opts.get("name_color", Uw2Theme.INK_DARK), portrait != null)
	var mid_txt := str(opts.get("mid_text", ""))
	if not mid_txt.is_empty():
		rhb.add_child(Uw2Theme.make_label(mid_txt, 12, false, Uw2Theme.ROW_META_SELECTED if selected else Uw2Theme.INK_MUTED))
	var right_txt := str(opts.get("right_text", ""))
	if not right_txt.is_empty():
		var rl := Uw2Theme.make_label(right_txt, 12, true, opts.get("right_color", Uw2Theme.TEXT_GOLD_DARK))
		rl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		rhb.add_child(rl)
	if opts.has("star"):
		var star := Uw2Theme.make_label("★" if opts["star"] else "", 14, true, Uw2Theme.SECTION_GOLD)
		star.custom_minimum_size.x = 16
		star.mouse_filter = Control.MOUSE_FILTER_IGNORE
		rhb.add_child(star)
	return btn


static func make_bar(ratio: float, tone: String = "", height_px: int = 8, from_ratio: float = -1.0, selected := false) -> ProgressBar:
	var pb := ProgressBar.new()
	pb.show_percentage = false
	pb.min_value = 0.0
	pb.max_value = 100.0
	pb.custom_minimum_size = Vector2(0, height_px)
	pb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	pb.theme_type_variation = &"Uw2BarGreen" if tone == "green" else (&"Uw2BarRed" if tone == "red" else &"Uw2BarGold")
	if selected:
		pb.add_theme_stylebox_override("background", Uw2Theme.get_shared_theme().get_stylebox("selected_background", "ProgressBar"))
	var target := clampf(ratio, 0.0, 1.0) * 100.0
	if from_ratio >= 0.0 and not Uw2Theme.is_headless():
		var start_v := clampf(from_ratio, 0.0, 1.0) * 100.0
		pb.value = start_v
		if not is_equal_approx(start_v, target):
			pb.ready.connect(func() -> void: Uw2Theme.animate_bar_value(pb, target, 0.24))
	else:
		pb.value = target
	return pb

static func make_bar_row(label: String, cur: int, max_v: int, tone: String = "auto", value_text: String = "", height_px: int = 8, from_ratio: float = -1.0) -> VBoxContainer:
	var pct := clampf(float(cur) / float(maxi(1, max_v)), 0.0, 1.0)
	var col_t := tone
	if col_t == "auto":
		col_t = "red" if pct < 0.35 else "green"
	var vb := VBoxContainer.new()
	vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vb.add_theme_constant_override("separation", 3)
	var head := HBoxContainer.new()
	var kl := Label.new()
	kl.text = label
	kl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	kl.add_theme_font_override("font", Uw2Theme.build_font(true))
	kl.add_theme_font_size_override("font_size", 12)
	kl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var vl := Label.new()
	vl.text = value_text if not value_text.is_empty() else "%d / %d" % [cur, max_v]
	vl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	vl.add_theme_font_override("font", Uw2Theme.build_font(true))
	vl.add_theme_font_size_override("font_size", 12)
	vl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	head.add_child(kl)
	head.add_child(vl)
	vb.add_child(head)
	vb.add_child(make_bar(pct, col_t, height_px, from_ratio))
	return vb

static func show_story_card(
	parent: Control,
	art: Uw2ArtRegistry,
	title: String,
	text: String,
	pic_id: int = -1,
	button_label: String = "继续",
	graph_file: String = "GRAPH.DAT",
	ignore_topbar: bool = false
) -> Uw2WorkbenchShell:
	## Unified CG Story Card runDomStoryCard 1:1.
	var sh := Uw2WorkbenchShell.new(title if not title.is_empty() else "航海日志", "md", "", true)
	if ignore_topbar:
		sh.set_meta("uw2_ignore_topbar", true)
	sh.set_backdrop_close_enabled(false)
	sh.set_banner_visible(false)
	sh.set_preferred_size(Vector2(560, 0))
	parent.add_child(sh)
	var compact := is_compact_viewport(sh)
	var budget := sh.get_body_viewport_budget()
	var sep_px := 8 if compact else 10
	var font_sz := 14 if compact else 16
	var line_sp := 4 if compact else 8
	var btn_h := 34.0 if compact else 36.0
	sh.body_vbox.add_theme_constant_override("separation", sep_px)
	if pic_id >= 0 and art != null:
		var gurl := art.graph_url(graph_file, pic_id)
		var gtex := art.get_texture(gurl) if not gurl.is_empty() else null
		if gtex != null:
			var tsz := gtex.get_size()
			var max_w := minf(508.0, maxf(160.0, budget.x - 4.0))
			var chars_per_line := maxf(14.0, floorf((budget.x - 12.0) / float(font_sz)))
			var est_lines := ceilf(float(text.length()) / chars_per_line) + float(text.count("\n"))
			var est_text_h := clampf(est_lines * (float(font_sz) + float(line_sp) + 4.0) + 6.0, 26.0, 120.0)
			var max_h := clampf(budget.y - est_text_h - btn_h - float(sep_px * 2) - 8.0, 108.0, 330.0)
			var fit_sc := minf(max_w / maxf(1.0, tsz.x), max_h / maxf(1.0, tsz.y))
			var draw_sz := Vector2(roundf(tsz.x * fit_sc), roundf(tsz.y * fit_sc))
			var pic_center := CenterContainer.new()
			var pic_frame := Uw2Theme.make_framed_image(gtex, draw_sz, 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.FRAME_BG_DARK, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0, true, 16.0, 4.0, Uw2Theme.PORTRAIT_SHADOW)
			pic_center.add_child(pic_frame["frame"])
			sh.body_vbox.add_child(pic_center)
	var msg := Label.new()
	msg.text = text
	msg.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	msg.add_theme_font_size_override("font_size", font_sz)
	msg.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	msg.add_theme_constant_override("line_spacing", line_sp)
	sh.body_vbox.add_child(msg)
	var btn_row := HBoxContainer.new()
	btn_row.alignment = BoxContainer.ALIGNMENT_END
	var btn := Button.new()
	btn.text = button_label if not button_label.is_empty() else "继续"
	btn.custom_minimum_size = Vector2(0, btn_h)
	Uw2Theme.style_button(btn, true)
	btn.pressed.connect(func() -> void: sh.close())
	btn_row.add_child(btn)
	sh.body_vbox.add_child(btn_row)
	btn.grab_focus()
	return sh

static func show_confirm_modal(
	parent: Control,
	title: String,
	text: String,
	yes_label: String = "确定",
	no_label: String = "取消",
	on_confirm: Callable = Callable(),
	on_cancel: Callable = Callable(),
	pref_width: float = 440.0,
	yes_danger: bool = false,
	cancelable: bool = true,
	use_speech_box: bool = false,
	speech_warn: bool = false,
	header_node: Control = null
) -> Uw2WorkbenchShell:
	var csh := Uw2WorkbenchShell.new(title if not title.is_empty() else "确认", "sm", "", cancelable)
	csh.set_banner_visible(false)
	if pref_width > 0.0:
		csh.set_preferred_size(Vector2(pref_width, 0))
	parent.add_child(csh)
	csh.body_vbox.add_theme_constant_override("separation", 14)
	if header_node != null:
		csh.body_vbox.add_child(header_node)
	if use_speech_box:
		csh.body_vbox.add_child(make_speech_box(text, speech_warn))
	else:
		var msg := Label.new()
		msg.text = text
		msg.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		msg.add_theme_font_size_override("font_size", 15)
		msg.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		msg.add_theme_constant_override("line_spacing", 6)
		csh.body_vbox.add_child(msg)
	var row := HBoxContainer.new()
	row.alignment = BoxContainer.ALIGNMENT_END
	row.add_theme_constant_override("separation", 8)
	var cancel := csh.close.bind(on_cancel)
	if not no_label.is_empty():
		var no_b := make_action_button(no_label, false)
		no_b.pressed.connect(cancel)
		row.add_child(no_b)
	var yes_b := Button.new()
	yes_b.text = yes_label
	style_btn(yes_b, not yes_danger, false, yes_danger)
	yes_b.pressed.connect(csh.close.bind(on_confirm))
	row.add_child(yes_b)
	csh.body_vbox.add_child(row)
	csh.set_callbacks(cancel)
	return csh

static func show_pick_list_modal(
	parent: Control,
	title: String,
	items: Array,
	on_pick: Callable,
	opts: Dictionary = {}
) -> Uw2WorkbenchShell:
	var size_key := str(opts.get("size", "sm"))
	var cancelable := bool(opts.get("cancelable", true))
	var sh := Uw2WorkbenchShell.new(title, size_key, "", cancelable)
	sh.set_banner_visible(false)
	if opts.has("pref_size") and opts["pref_size"] is Vector2:
		sh.set_preferred_size(opts["pref_size"])
	parent.add_child(sh)
	var note_txt := str(opts.get("note", ""))
	if not note_txt.is_empty():
		var note := Label.new()
		note.text = note_txt
		note.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		sh.body_vbox.add_child(note)
	var sc := make_list_scroll()
	if opts.has("scroll_min_h"):
		(sc["scroll"] as ScrollContainer).custom_minimum_size = Vector2(0, float(opts["scroll_min_h"]))
	var lst: VBoxContainer = sc["list"]
	for i in range(items.size()):
		var ci := i
		var entry: Variant = items[i]
		var left_s := str(entry.get("left", "")) if entry is Dictionary else str(entry)
		var right_s := str(entry.get("right", "")) if entry is Dictionary else ""
		var btn := make_row_card(false, func() -> void:
			sh.close()
			if on_pick.is_valid(): on_pick.call(ci)
		)
		fill_row_card_lr(btn, left_s, right_s)
		lst.add_child(btn)
	sh.body_vbox.add_child(sc["scroll"])
	return sh

static func show_info_lines_modal(parent: Control, title: String, lines: Array, ok_label: String = "确定") -> Uw2WorkbenchShell:
	var sh := Uw2WorkbenchShell.new(title, "sm", "", true)
	sh.set_banner_visible(false)
	parent.add_child(sh)
	var ab := make_action_box(8)
	for ln in lines:
		var l := Label.new()
		l.text = str(ln)
		l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		l.add_theme_font_size_override("font_size", 14)
		l.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		ab["box"].add_child(l)
	sh.body_vbox.add_child(ab["panel"])
	var arow := HBoxContainer.new()
	arow.alignment = BoxContainer.ALIGNMENT_END
	var okb := Button.new()
	okb.text = ok_label
	style_btn(okb, true)
	okb.pressed.connect(func() -> void: sh.close())
	arow.add_child(okb)
	sh.body_vbox.add_child(arow)
	return sh

static func add_person_levels(box: VBoxContainer, meta: Dictionary) -> void:
	for spec in [["航海等级", "navLevel", "navExp"], ["战斗等级", "battleLevel", "battleExp"]]:
		box.add_child(make_kv_row(spec[0], "Lv.%d" % int(meta[spec[1]]), Uw2Theme.INK_DARK, "经验 %d" % int(meta[spec[2]])))

static func make_person_abilities(info: Dictionary, previous: Dictionary = {}) -> PanelContainer:
	var panel := make_titled_panel("核心能力与技能", null, true, 8, false, true)
	var box: VBoxContainer = panel["box"]
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 12)
	grid.add_theme_constant_override("v_separation", 6)
	for stat in info["stats"]:
		var value := int(stat["val"])
		var label := str(stat["label"])
		var ratio := clampf(float(value) / 100.0, 0.0, 1.0)
		var column := VBoxContainer.new()
		column.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		column.add_theme_constant_override("separation", 3)
		column.add_child(make_kv_row(label, str(value)))
		column.add_child(make_bar(ratio, "" if value >= 80 else "green", 8, float(previous.get(label, -1.0))))
		previous[label] = ratio
		grid.add_child(column)
	box.add_child(grid)
	box.add_child(Uw2Theme.make_label("技能", 12, false, Uw2Theme.INK_MUTED))
	var skills := HFlowContainer.new()
	skills.add_theme_constant_override("h_separation", 6)
	skills.add_theme_constant_override("v_separation", 4)
	for skill in info["meta"]["skills"]:
		skills.add_child(make_skill_pill(str(skill["label"]), bool(skill["owned"])))
	box.add_child(skills)
	return panel["panel"]

static func make_person_portrait(art: Uw2ArtRegistry, st: Uw2GameState, pid: int, w: int = 68, h: int = 85, radius: int = 2) -> Control:
	var tex: Texture2D = null
	if pid >= 0 and pid < Uw2WorldHelpers.TOTAL_PERSONS:
		var pd := Uw2WorldHelpers.person_portrait(st.person(pid))
		tex = art.get_person_portrait_texture(pd, st.is_gaiden, pid)
	var pf := Uw2Theme.make_framed_image(tex, Vector2(w, h), radius, 2)
	return pf["frame"]

## Shared building controls from ui/buildings/shared.ts and theme/10_panels.css.

static func adapt_grid(grid: GridContainer, columns := 2) -> void:
	var sync := func() -> void:
		if grid.is_inside_tree():
			var vp := grid.get_viewport_rect().size
			grid.columns = 1 if (vp.x <= GRID_STACK_WIDTH or vp.x < vp.y) else columns
	grid.columns = columns
	grid.tree_entered.connect(sync)
	grid.resized.connect(sync)

static func make_detail_row(info: Control, trade: Control) -> BoxContainer:
	var row := BoxContainer.new()
	row.add_theme_constant_override("separation", 12)
	var divider := ColorRect.new()
	divider.color = Uw2Theme.DETAIL_DIVIDER
	info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_child(info)
	row.add_child(divider)
	row.add_child(trade)
	var sync := func() -> void:
		if row.is_inside_tree():
			var vp := row.get_viewport_rect().size
			row.vertical = vp.x <= GRID_STACK_WIDTH or vp.x < vp.y
			divider.custom_minimum_size = Vector2(0, 1) if row.vertical else Vector2(1, 0)
	row.tree_entered.connect(sync)
	row.resized.connect(sync)
	return row

static func make_panel_grid() -> GridContainer:
	var g := GridContainer.new()
	adapt_grid(g)
	g.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	g.size_flags_vertical = Control.SIZE_EXPAND_FILL
	g.add_theme_constant_override("h_separation", 10)
	g.add_theme_constant_override("v_separation", 10)
	return g

static func make_grid_panel(title: String, subtitle := "") -> Dictionary:
	var panel := make_titled_panel(title, subtitle, true, 6, false, true)
	_set_panel_padding(panel["body_pad"], COMPACT_PANEL_PADDING)
	return panel

static func make_prose_line(text: String, muted := false) -> Label:
	var lbl := Uw2Theme.make_label(text, 14, false, Uw2Theme.INK_MUTED if muted else Uw2Theme.INK_DARK)
	lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.custom_minimum_size.y = 25
	return lbl

static func make_action_button(text: String, primary := true, compact := false) -> Button:
	var btn := Button.new()
	btn.text = text
	style_btn(btn, primary, compact)
	return btn

static func add_action_bar(panel: Dictionary, actions: Array, dense := false) -> HBoxContainer:
	var bar := PanelContainer.new()
	bar.theme_type_variation = &"DenseActionBar" if dense else &"PanelActionBar"
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 10)
	row.alignment = BoxContainer.ALIGNMENT_END
	for item in actions:
		row.add_child(item)
	bar.add_child(row)
	panel["outer"].add_child(bar)
	return row

# Empty or partially edited drafts are retained until commit. Buttons and
# the wheel slider always operate on the last valid, bounded number.
static func make_amount_control(value: int, limit: int, quick: Array, changed: Callable, dense := false, disable_at_bounds := false) -> VBoxContainer:
	var compact_ac := dense and is_compact_global()
	var wrap := VBoxContainer.new()
	wrap.add_theme_constant_override("separation", 4 if compact_ac else 8)
	var row := HFlowContainer.new()
	row.add_theme_constant_override("h_separation", 4 if compact_ac else 8)
	row.add_theme_constant_override("v_separation", 4 if compact_ac else 8)
	wrap.add_child(row)
	var slider := HSlider.new()
	slider.max_value = limit
	slider.step = 1
	slider.value = clampi(value, 0, limit)
	var buttons: Array[Button] = []
	var update := func(n: int) -> void:
		slider.set_value_no_signal(n)
		if disable_at_bounds:
			for i in buttons.size():
				buttons[i].disabled = (n <= 0 if int(quick[i][1]) < 0 else n >= limit)
		if changed.is_valid():
			changed.call(n)
	var edit := make_num_input(value, 0, limit, update)
	edit.custom_minimum_size.x = 74 if compact_ac else (140 if dense else 190)
	if compact_ac:
		edit.custom_minimum_size.y = 26
	row.add_child(edit)
	var sync := func(raw: int) -> void:
		var n := clampi(raw, 0, limit)
		edit.get_meta("set_num_val").call(n)
		update.call(n)
	for spec in quick:
		var btn := make_action_button(str(spec[0]), false, true)
		if compact_ac:
			btn.custom_minimum_size = Vector2(0, 24)
			btn.add_theme_font_size_override("font_size", 11)
		var delta := int(spec[1])
		btn.pressed.connect(func() -> void:
			sync.call(0 if delta == 0 else int(slider.value) + delta)
		)
		buttons.append(btn)
		row.add_child(btn)
	slider.value_changed.connect(func(n: float) -> void: sync.call(int(n)))
	wrap.add_child(slider)
	if disable_at_bounds:
		update.call(int(slider.value))
	return wrap

static func make_invest_pane(opts: Dictionary) -> Control:
	var split := make_split()
	var left := make_titled_panel(opts["leftTitle"], null, true, 7)
	var right := make_titled_panel(opts["rightTitle"], null, true, 7)
	left["panel"].size_flags_stretch_ratio = 0.46
	right["panel"].size_flags_stretch_ratio = 0.54
	left["box"].add_child(make_kv_row(opts["statLabel"], str(opts["statValue"])))
	var invested := fmt_num(opts["curInvest"])
	left["box"].add_child(make_kv_row(opts["investLabel"], "%s / %s" % [invested, fmt_num(Uw2Flags.MAX_INVEST)]))
	if not str(opts.get("blockMsg", "")).is_empty():
		right["box"].add_child(make_prose_line(opts["blockMsg"]))
	else:
		if not str(opts.get("resultMsg", "")).is_empty():
			right["box"].add_child(make_prose_line(opts["resultMsg"]))
		var limit := int(opts["maxInvest"])
		var current := [clampi(int(opts["amount"]), 0, limit)]
		var confirm := make_action_button(opts["confirmLabel"])
		confirm.pressed.connect(func() -> void: opts["onConfirm"].call(current[0]))
		var quick := [["-5000", -5000], ["-1000", -1000], ["+1000", 1000], ["+5000", 5000], ["MAX", limit]]
		var changed := func(n: int) -> void:
			current[0] = n
			confirm.disabled = n <= 0 or limit <= 0
			opts["onAmountChange"].call(n)
		right["box"].add_child(make_amount_control(current[0], limit, quick, changed, false, true))
		add_action_bar(right, [confirm])
	split.add_child(left["panel"])
	split.add_child(right["panel"])
	return split
