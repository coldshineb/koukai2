class_name Uw2WorkbenchShell
extends Control
## Shared parchment modal shell & reusable UI primitives.

signal closed_modal

static var _modal_stack: Array[Uw2WorkbenchShell] = []
static var _stack_listeners: Array[Callable] = []

static func register_stack_listener(cb: Callable) -> void:
	if cb.is_valid() and not _stack_listeners.has(cb):
		_stack_listeners.append(cb)

static func unregister_stack_listener(cb: Callable) -> void:
	_stack_listeners.erase(cb)

static func has_open_modal() -> bool:
	var i := _modal_stack.size() - 1
	while i >= 0:
		var m := _modal_stack[i]
		if not is_instance_valid(m) or not m.is_inside_tree() or m._closed:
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
var body_pad: MarginContainer
var body_vbox: VBoxContainer
var footer_bar: PanelContainer
var toast_lbl: Label
var footer_right: HBoxContainer

var _dim: TextureRect
var _center_holder: CenterContainer
var _closed: bool = false
var _on_back: Callable = Callable()
var _on_close: Callable = Callable()
var _cancelable: bool = true
var _tab_buttons: Array[Button] = []
var _pref_modal_size: Vector2 = Vector2(1020, 648)
var _modal_size_key: String = "wide"
var _scroll_mem: Dictionary = {}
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
		node.tree_exiting.connect(func() -> void: box.clear(), CONNECT_ONE_SHOT)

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
			if mb.pressed and p_cancelable and (mb.button_index == MOUSE_BUTTON_RIGHT or mb.button_index == MOUSE_BUTTON_LEFT):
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

	var outer := VBoxContainer.new()
	outer.add_theme_constant_override("separation", 0)
	modal_panel.add_child(outer)

	# Navy Header
	header_bar = PanelContainer.new()
	header_bar.theme_type_variation = &"ModalHeader"
	outer.add_child(header_bar)

	var hrow := HBoxContainer.new()
	hrow.add_theme_constant_override("separation", 10)
	header_bar.add_child(hrow)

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
	close_btn.text = "关闭"
	close_btn.custom_minimum_size = Vector2(54, 30)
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
			var bf := Uw2Theme.make_framed_image(tex, Vector2(84, 62), 6, 1)
			banner_img = bf["img"]
			brow.add_child(bf["frame"])

	toolbar_box = HBoxContainer.new()
	toolbar_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	toolbar_box.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	toolbar_box.add_theme_constant_override("separation", 6)
	brow.add_child(toolbar_box)

	# Body: whole-page vertical ScrollContainer by default; switches automatically to
	# _body_fixed_host when locked or hosting a top-level split pane so left/right panes scroll independently.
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
	body_vbox.add_theme_constant_override("separation", 12)
	body_vbox.minimum_size_changed.connect(func() -> void:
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
	_modal_stack.erase(self)
	_modal_stack.append(self)
	_notify_stack_changed()

func set_locked_body(locked: bool) -> void:
	_explicit_locked_body = locked
	_apply_body_host_mode()

func _apply_body_host_mode() -> void:
	if not is_instance_valid(body_pad) or not is_instance_valid(body_scroll) or not is_instance_valid(_body_fixed_host):
		return
	var use_fixed := _explicit_locked_body or _auto_locked_body
	var target_parent: Node = _body_fixed_host if use_fixed else body_scroll
	if body_pad.get_parent() != target_parent:
		body_pad.reparent(target_parent, false)
	_body_fixed_host.visible = use_fixed
	body_scroll.visible = not use_fixed

func _queue_split_layout_sync() -> void:
	if _split_layout_queued:
		return
	_split_layout_queued = true
	call_deferred("_sync_split_panes_scroll")

func _sync_split_panes_scroll() -> void:
	_split_layout_queued = false
	if _closed or not is_instance_valid(body_vbox):
		return
	var has_top_split := false
	for ch in body_vbox.get_children():
		if ch is HBoxContainer and bool(ch.get_meta("uw2_is_split", false)):
			has_top_split = true
			_ensure_split_children_scrollable(ch as HBoxContainer)
	_auto_locked_body = has_top_split
	_apply_body_host_mode()

static func _node_has_scroll_child(node: Node) -> bool:
	if node is ScrollContainer:
		return true
	for c in node.get_children():
		if c is ScrollContainer:
			return true
	return false

static func _ensure_split_children_scrollable(split: HBoxContainer) -> void:
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.custom_minimum_size.y = 0.0
	for pane_n in split.get_children():
		if not (pane_n is Control):
			continue
		var pane := pane_n as Control
		pane.size_flags_vertical = Control.SIZE_EXPAND_FILL
		pane.custom_minimum_size.y = 0.0
		if _node_has_scroll_child(pane):
			for sc_c in pane.get_children():
				if sc_c is ScrollContainer:
					(sc_c as ScrollContainer).size_flags_vertical = Control.SIZE_EXPAND_FILL
					(sc_c as ScrollContainer).custom_minimum_size.y = 0.0
			continue
		if not (pane is VBoxContainer):
			continue
		var vb := pane as VBoxContainer
		var to_wrap: Array[Node] = []
		for c in vb.get_children():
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
		pad.add_theme_constant_override("margin_right", 4)
		var inner := VBoxContainer.new()
		inner.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		inner.add_theme_constant_override("separation", vb.get_theme_constant("separation"))
		pad.add_child(inner)
		sc.add_child(pad)
		vb.add_child(sc)
		for c in to_wrap:
			c.reparent(inner, false)
			_fix_wrapped_richtext(c)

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
	var top_guard := maxf(float(safe["top"]), Uw2Shell.TOPBAR_H - global_position.y)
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
	var v_pad := 10 if avail_h <= 560.0 else 14
	if is_instance_valid(body_pad) and not bool(body_pad.get_meta("uw2_zero_pad", false)):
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
	var top_guard := maxf(float(safe["top"]), Uw2Shell.TOPBAR_H - (global_position.y if is_inside_tree() else 0.0))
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
	Uw2Theme.animate_modal_open(_dim, modal_panel, _center_holder)

func _exit_tree() -> void:
	var vp_node := get_viewport()
	if vp_node != null and vp_node.size_changed.is_connected(_fit_modal_to_viewport):
		vp_node.size_changed.disconnect(_fit_modal_to_viewport)
	_modal_stack.erase(self)
	_notify_stack_changed()
	for b in _cleanup_boxes:
		if b is Array:
			(b as Array).clear()
	_cleanup_boxes.clear()

func _is_top_modal() -> bool:
	var i := _modal_stack.size() - 1
	while i >= 0:
		var m := _modal_stack[i]
		if not is_instance_valid(m) or not m.is_inside_tree():
			_modal_stack.remove_at(i)
		i -= 1
	return not _modal_stack.is_empty() and _modal_stack[_modal_stack.size() - 1] == self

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

func _ensure_selected_row_visible() -> void:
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
						call_deferred("_ensure_selected_row_visible")
				return
		if not kev.echo and (kc == KEY_ENTER or kc == KEY_KP_ENTER) and focus_owner is Button and modal_panel.is_ancestor_of(focus_owner):
			var fb := focus_owner as Button
			if fb.visible and not fb.disabled:
				get_viewport().set_input_as_handled()
				fb.emit_signal("pressed")
				return
	elif event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_RIGHT and _cancelable and not editing_text:
		get_viewport().set_input_as_handled()
		call_deferred("_trigger_close")

func _trigger_close() -> void:
	if _on_back.is_valid() and bool(_on_back.call()):
		return
	if _on_close.is_valid():
		_on_close.call()
	else:
		close()

func close() -> void:
	if _closed:
		return
	_closed = true
	_modal_stack.erase(self)
	_notify_stack_changed()
	Uw2Theme.clear_stale_hover_overrides(true)
	closed_modal.emit()
	Uw2Theme.animate_modal_close(self, _dim, modal_panel)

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

func set_scroll_scope(scope: String) -> void:
	var next_scope := scope if not scope.is_empty() else "__default__"
	if next_scope == _scroll_scope:
		return
	if not _scroll_saved_pass and body_vbox != null and body_vbox.get_child_count() > 0:
		save_subtree_scrolls(body_vbox, _scroll_mem, _scroll_scope)
		_scroll_saved_pass = true
		call_deferred("_clear_scroll_saved_pass")
	_scroll_scope = next_scope

func _clear_scroll_saved_pass() -> void:
	if not _scroll_restore_queued:
		_scroll_saved_pass = false

func set_tabs(specs: Array, compact_tab: bool = false) -> void:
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
		btn.custom_minimum_size = Vector2(0, 32)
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
		save_subtree_scrolls(body_vbox, _scroll_mem, _scroll_scope)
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
	apply_subtree_scrolls(body_vbox, _scroll_mem, scope)
	if not is_inside_tree() or not _scroll_mem.has(scope):
		return
	var any_nonzero := false
	for v in _scroll_mem[scope]:
		if (v as Vector2i).x > 0 or (v as Vector2i).y > 0:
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
				apply_subtree_scrolls(sh.body_vbox, sh._scroll_mem, scope)
		, CONNECT_ONE_SHOT)

static func collect_scroll_containers(root: Node, out: Array[ScrollContainer]) -> void:
	if root == null or not is_instance_valid(root) or root.is_queued_for_deletion():
		return
	if root is ScrollContainer:
		out.append(root as ScrollContainer)
	for ch in root.get_children():
		collect_scroll_containers(ch, out)

static func save_subtree_scrolls(root: Node, mem: Dictionary, scope: String) -> void:
	var scs: Array[ScrollContainer] = []
	collect_scroll_containers(root, scs)
	if scs.is_empty():
		return
	var vals: Array[Vector2i] = []
	for sc in scs:
		vals.append(Vector2i(sc.scroll_horizontal, sc.scroll_vertical))
	mem[scope] = vals

static func apply_subtree_scrolls(root: Node, mem: Dictionary, scope: String) -> void:
	if root == null or not is_instance_valid(root) or not mem.has(scope):
		return
	var vals: Array = mem[scope]
	var scs: Array[ScrollContainer] = []
	collect_scroll_containers(root, scs)
	var n := mini(scs.size(), vals.size())
	for i in range(n):
		var v: Vector2i = vals[i]
		var sc := scs[i]
		if is_instance_valid(sc):
			sc.scroll_horizontal = v.x
			sc.scroll_vertical = v.y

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
	le.alignment = HORIZONTAL_ALIGNMENT_RIGHT if compact else HORIZONTAL_ALIGNMENT_LEFT
	le.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	le.custom_minimum_size = Vector2(54 if compact else 110, 26 if compact else 30)
	le.add_theme_font_override("font", Uw2Theme.build_font(true))
	le.add_theme_font_size_override("font_size", 12 if compact else 14)
	var syncing := [false]
	var strip_non_digits := func(raw: String) -> String:
		var out := ""
		for i in range(raw.length()):
			var ch := raw[i]
			if ch >= "0" and ch <= "9":
				out += ch
		return out
	var parse_and_emit := func(raw: String, snap_text: bool) -> void:
		if syncing[0]:
			return
		var digits: String = strip_non_digits.call(raw)
		if digits != raw:
			syncing[0] = true
			var prev_col := le.caret_column
			le.text = digits
			le.caret_column = mini(digits.length(), prev_col)
			syncing[0] = false
		var parsed := int(digits) if not digits.is_empty() else min_v
		var nv := clampi(parsed, min_v, maxi(min_v, max_v))
		if snap_text and le.text != str(nv):
			syncing[0] = true
			le.text = str(nv)
			le.caret_column = le.text.length()
			syncing[0] = false
		if on_change.is_valid():
			on_change.call(nv)
	if commit_only:
		le.text_changed.connect(func(nt: String) -> void:
			if syncing[0]:
				return
			var digits: String = strip_non_digits.call(nt)
			if digits != nt:
				syncing[0] = true
				var prev_col := le.caret_column
				le.text = digits
				le.caret_column = mini(digits.length(), prev_col)
				syncing[0] = false
		)
		le.text_submitted.connect(func(nt: String) -> void: parse_and_emit.call(nt, true))
		le.focus_exited.connect(func() -> void: parse_and_emit.call(le.text, true))
	else:
		le.text_changed.connect(func(nt: String) -> void: parse_and_emit.call(nt, false))
		le.focus_exited.connect(func() -> void: parse_and_emit.call(le.text, true))
	le.set_meta("set_num_val", func(v: int) -> void:
		var nv := clampi(v, min_v, maxi(min_v, max_v))
		syncing[0] = true
		le.text = str(nv)
		syncing[0] = false
	)
	return le

static func fmt_money_pill(money: int) -> String:
	@warning_ignore("integer_division")
	var bars := int(money / 10000)
	return "金块 %d  ·  金币 %d" % [bars, money % 10000]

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
	btn.custom_minimum_size.y = maxf(btn.custom_minimum_size.y, 26.0 if compact else 32.0)
	if compact:
		btn.theme_type_variation = &"PrimaryCompactButton" if primary else (&"DangerCompactButton" if danger else &"CompactButton")
	else:
		btn.theme_type_variation = &"PrimaryWorkbenchButton" if primary else (&"DangerWorkbenchButton" if danger else &"WorkbenchButton")
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)

static func style_stepper_btn(b: Button, is_act: bool, rl: int, rr: int) -> void:
	Uw2Theme.style_stepper_btn(b, is_act, rl, rr)

static func make_stepper(items: Array) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pc.theme_type_variation = &"StepperBox"
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 0)
	pc.add_child(hb)
	var step_buttons: Array[Button] = []
	var n_items := items.size()
	for i in range(n_items):
		var spec: Dictionary = items[i]
		if i > 0:
			var sep := ColorRect.new()
			sep.color = Color(0.541, 0.400, 0.180, 0.18)
			sep.custom_minimum_size = Vector2(1, 16)
			sep.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			hb.add_child(sep)
		var b := Button.new()
		b.text = str(spec.get("label", ""))
		b.disabled = bool(spec.get("disabled", false))
		b.custom_minimum_size = Vector2(26, 24)
		style_stepper_btn(b, bool(spec.get("active", false)), 11 if i == 0 else 0, 11 if i == n_items - 1 else 0)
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
			sep.color = Color(0.541, 0.400, 0.165, 0.22)
			sep.custom_minimum_size = Vector2(1, 18)
			sep.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			hb.add_child(sep)
		var is_act := i == active_idx
		var b := Button.new()
		b.text = str(labels[i])
		b.custom_minimum_size = Vector2(46 if n_labels > 3 else 54, 26)
		Uw2Theme.style_seg_btn(b, is_act, 7 if i == 0 else 0, 7 if i == n_labels - 1 else 0)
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
	pc.custom_minimum_size = Vector2(0, 26)
	pc.theme_type_variation = _header_pill_variation(tone)
	var lbl := Label.new()
	lbl.text = text
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 12)
	lbl.add_theme_color_override("font_color", Uw2Theme.SUCCESS_SOFT if tone == "ok" else (Uw2Theme.DANGER_SOFT if tone == "err" else Uw2Theme.GOLD_BRIGHT))
	pc.add_child(lbl)
	pc.set_meta("pill_lbl", lbl)
	return pc

static func set_header_pill(pc: PanelContainer, text: String, tone: String = "") -> void:
	var lbl: Label = pc.get_meta("pill_lbl")
	lbl.text = text
	var fg := Uw2Theme.SUCCESS_SOFT if tone == "ok" else (Uw2Theme.DANGER_SOFT if tone == "err" else Uw2Theme.GOLD_BRIGHT)
	lbl.add_theme_color_override("font_color", fg)
	pc.theme_type_variation = _header_pill_variation(tone)

static func make_pill(text: String, tone: String = "") -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pc.custom_minimum_size = Vector2(0, 22)
	pc.theme_type_variation = &"PillOk" if tone == "ok" else (&"PillErr" if tone == "err" else (&"PillGold" if tone == "gold" else &"PillDefault"))
	var lbl := Label.new()
	lbl.text = text
	lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 12)
	var fg := Uw2Theme.SUCCESS_DARK if tone == "ok" else (Uw2Theme.NOTICE_DANGER_TITLE if tone == "err" else (Uw2Theme.TEXT_GOLD_DARK if tone == "gold" else Uw2Theme.INK_DARK))
	lbl.add_theme_color_override("font_color", fg)
	pc.add_child(lbl)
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

static func make_split(left_ratio: float = 0.46) -> HBoxContainer:
	var hbox := HBoxContainer.new()
	hbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hbox.size_flags_vertical = Control.SIZE_EXPAND_FILL
	hbox.add_theme_constant_override("separation", 14)
	hbox.set_meta("left_ratio", left_ratio)
	hbox.set_meta("uw2_is_split", true)
	return hbox

static func make_pane(title: String = "", stretch_ratio: float = 1.0, right_title: String = "") -> Dictionary:
	var root := VBoxContainer.new()
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.size_flags_stretch_ratio = stretch_ratio
	root.add_theme_constant_override("separation", 8)
	if not title.is_empty():
		var h := HBoxContainer.new()
		h.set_meta("uw2_pane_header", true)
		var lt := Label.new()
		lt.text = title
		lt.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lt.add_theme_font_override("font", Uw2Theme.build_font(true))
		lt.add_theme_font_size_override("font_size", 12)
		lt.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		h.add_child(lt)
		if not right_title.is_empty():
			var rt := Label.new()
			rt.text = right_title
			rt.add_theme_font_override("font", Uw2Theme.build_font(true))
			rt.add_theme_font_size_override("font_size", 12)
			rt.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			h.add_child(rt)
		root.add_child(h)
	return {"root": root}

static func make_list_scroll() -> Dictionary:
	var sc := ScrollContainer.new()
	sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var pad := MarginContainer.new()
	pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pad.add_theme_constant_override("margin_right", 6)
	var col := VBoxContainer.new()
	col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	col.add_theme_constant_override("separation", 6)
	pad.add_child(col)
	sc.add_child(pad)
	return {"scroll": sc, "list": col}

static func make_action_box(sep: int = 10, compact: bool = false) -> Dictionary:
	var pc := PanelContainer.new()
	pc.theme_type_variation = &"ActionBoxCompact" if compact else &"ActionBox"
	var vb := VBoxContainer.new()
	vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	vb.add_theme_constant_override("separation", sep)
	pc.add_child(vb)
	return {"panel": pc, "box": vb}

static func style_row_card(btn: Button, selected: bool) -> void:
	btn.set_meta("uw2_row_card", true)
	btn.set_meta("uw2_selected", selected)
	btn.theme_type_variation = &"RowCardSelected" if selected else &"RowCard"
	Uw2Theme.set_interactive_cursor(btn, not btn.disabled)
	btn.modulate.a = 0.42 if btn.disabled else 1.0

static func make_row_card(selected: bool, on_click: Callable = Callable()) -> Button:
	var btn := Button.new()
	btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	btn.custom_minimum_size = Vector2(0, 38)
	btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
	style_row_card(btn, selected)
	if on_click.is_valid():
		btn.pressed.connect(on_click)
	return btn

static func fill_row_card_lr(btn: Button, left_text: String, right_text: String = "", left_col: Color = Uw2Theme.INK_DARK, right_col: Color = Uw2Theme.SECTION_GOLD, right_bold: bool = true) -> void:
	var hb := HBoxContainer.new()
	hb.set_anchors_preset(Control.PRESET_FULL_RECT)
	hb.offset_left = 12
	hb.offset_right = -12
	hb.offset_top = 4
	hb.offset_bottom = -4
	hb.add_theme_constant_override("separation", 8)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var l_lines := left_text.split("\n")
	if l_lines.size() >= 2:
		var lv := VBoxContainer.new()
		lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		lv.add_theme_constant_override("separation", 2)
		lv.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var l1 := Label.new()
		l1.text = l_lines[0]
		l1.add_theme_font_override("font", Uw2Theme.build_font(true))
		l1.add_theme_font_size_override("font_size", 14)
		l1.add_theme_color_override("font_color", left_col)
		var l2 := Label.new()
		l2.text = l_lines[1]
		l2.add_theme_font_size_override("font_size", 12)
		l2.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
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
			r2.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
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
	var target_h := 54.0 if line_cnt >= 2 else 38.0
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

static func make_divider(col: Color = Color(0.24, 0.16, 0.09, 0.12)) -> ColorRect:
	var line := ColorRect.new()
	line.color = col
	line.custom_minimum_size = Vector2(0, 1)
	line.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	return line

static func make_dashed_divider(col: Color = Color(0.604, 0.467, 0.220, 0.16), dash: float = 4.0, gap: float = 3.0) -> Control:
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

static func make_kv_row(label: String, value: String, val_color: Color = Uw2Theme.INK_DARK, sub_text: String = "") -> HBoxContainer:
	var hb := HBoxContainer.new()
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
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

static func make_bar(ratio: float, tone: String = "", height_px: int = 8, from_ratio: float = -1.0) -> Control:
	var pb := ProgressBar.new()
	pb.show_percentage = false
	pb.min_value = 0.0
	pb.max_value = 100.0
	pb.custom_minimum_size = Vector2(0, height_px)
	pb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	pb.theme_type_variation = &"Uw2BarGreen" if tone == "green" else (&"Uw2BarRed" if tone == "red" else &"Uw2BarGold")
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
	graph_file: String = "GRAPH.DAT"
) -> Uw2WorkbenchShell:
	## Unified CG Story Card runDomStoryCard 1:1.
	var sh := Uw2WorkbenchShell.new(title if not title.is_empty() else "航海日志", "md", "", true)
	sh.set_banner_visible(false)
	sh.set_preferred_size(Vector2(560, 0))
	parent.add_child(sh)
	sh.body_vbox.add_theme_constant_override("separation", 12)
	sh.body_vbox.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
			sh.close()
	)
	if pic_id >= 0 and art != null:
		var gurl := art.graph_url(graph_file, pic_id)
		var gtex := art.get_texture(gurl) if not gurl.is_empty() else null
		if gtex != null:
			var tsz := gtex.get_size()
			var max_w := 508.0
			var max_h := 330.0
			var fit_sc := minf(max_w / maxf(1.0, tsz.x), max_h / maxf(1.0, tsz.y))
			var draw_sz := Vector2(roundf(tsz.x * fit_sc), roundf(tsz.y * fit_sc))
			var pic_center := CenterContainer.new()
			var pic_frame := Uw2Theme.make_framed_image(gtex, draw_sz, 8, 1, Uw2Theme.GOLD_MID, Uw2Theme.FRAME_BG_DARK, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0, true, 16.0, 4.0, Color(10.0 / 255.0, 18.0 / 255.0, 32.0 / 255.0, 0.22))
			pic_center.add_child(pic_frame["frame"])
			sh.body_vbox.add_child(pic_center)
	var msg := Label.new()
	msg.text = text
	msg.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	msg.add_theme_font_size_override("font_size", 16)
	msg.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	msg.add_theme_constant_override("line_spacing", 8)
	sh.body_vbox.add_child(msg)
	var btn_row := HBoxContainer.new()
	btn_row.alignment = BoxContainer.ALIGNMENT_END
	var btn := Button.new()
	btn.text = button_label if not button_label.is_empty() else "继续"
	btn.custom_minimum_size = Vector2(0, 36)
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
	var settled := [false]
	if not no_label.is_empty():
		var no_b := Button.new()
		no_b.text = no_label
		style_btn(no_b, false)
		no_b.pressed.connect(func() -> void:
			if settled[0]: return
			settled[0] = true
			csh.close()
			if on_cancel.is_valid(): on_cancel.call()
		)
		row.add_child(no_b)
	var yes_b := Button.new()
	yes_b.text = yes_label
	style_btn(yes_b, not yes_danger, false, yes_danger)
	yes_b.pressed.connect(func() -> void:
		if settled[0]: return
		settled[0] = true
		csh.close()
		if on_confirm.is_valid(): on_confirm.call()
	)
	row.add_child(yes_b)
	csh.body_vbox.add_child(row)
	csh.set_callbacks(func() -> void:
		if not settled[0]:
			settled[0] = true
			csh.close()
			if on_cancel.is_valid(): on_cancel.call()
	)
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

static func make_person_portrait(art: Uw2ArtRegistry, st: Uw2GameState, pid: int, w: int = 68, h: int = 85) -> Control:
	var tex: Texture2D = null
	if pid >= 0 and pid < Uw2WorldHelpers.TOTAL_PERSONS:
		var pd := Uw2WorldHelpers.person_portrait(st.person(pid))
		tex = art.get_person_portrait_texture(pd, st.is_gaiden, pid)
	var pf := Uw2Theme.make_framed_image(tex, Vector2(w, h), 6, 2)
	return pf["frame"]

static func make_invest_pane(opts: Dictionary) -> Control:
	var split := make_split(0.45)
	var left_pane: VBoxContainer = make_pane(str(opts.get("leftTitle", "")))["root"]
	left_pane.size_flags_stretch_ratio = 0.9
	var ab_l := make_action_box()
	var lb_l: VBoxContainer = ab_l["box"]
	lb_l.add_child(make_kv_row(str(opts.get("statLabel", "")), fmt_num(int(opts.get("statValue", 0)))))
	lb_l.add_child(make_kv_row(str(opts.get("investLabel", "")), "%s / %s" % [fmt_num(int(opts.get("curInvest", 0))), fmt_num(Uw2Flags.MAX_INVEST)]))
	left_pane.add_child(ab_l["panel"])

	var right_pane: VBoxContainer = make_pane(str(opts.get("rightTitle", "")))["root"]
	right_pane.size_flags_stretch_ratio = 1.1
	var ab_r := make_action_box(10)
	var box: VBoxContainer = ab_r["box"]
	var block_msg := str(opts.get("blockMsg", ""))
	if not block_msg.is_empty():
		box.add_child(make_speech_box(block_msg))
	else:
		var prompt_msg := str(opts.get("promptMsg", ""))
		if not prompt_msg.is_empty():
			box.add_child(make_speech_box(prompt_msg))
		var max_inv := int(opts.get("maxInvest", 0))
		var cur_box := [clampi(int(opts.get("amount", 0)), 0, max_inv)]
		var sync_ref := [Callable()]
		var inp := make_num_input(cur_box[0], 0, max_inv, func(v: int) -> void:
			if sync_ref[0].is_valid():
				sync_ref[0].call(v)
		)
		inp.editable = max_inv > 0
		var sl := HSlider.new()
		sl.min_value = 0; sl.max_value = maxi(1, max_inv); sl.step = 100; sl.value = cur_box[0]; sl.editable = max_inv > 0
		var inv_btn := Button.new()
		inv_btn.text = str(opts.get("confirmLabel", "确认"))
		inv_btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
		style_btn(inv_btn, true)
		var step_row := HBoxContainer.new()
		step_row.add_theme_constant_override("separation", 8)
		var st_neg := make_stepper([
			{"label": "-5000", "on_click": func() -> void: sync_ref[0].call(cur_box[0] - 5000)},
			{"label": "-1000", "on_click": func() -> void: sync_ref[0].call(cur_box[0] - 1000)},
		])
		var st_pos := make_stepper([
			{"label": "+1000", "on_click": func() -> void: sync_ref[0].call(cur_box[0] + 1000)},
			{"label": "+5000", "on_click": func() -> void: sync_ref[0].call(cur_box[0] + 5000)},
			{"label": "MAX", "on_click": func() -> void: sync_ref[0].call(max_inv)},
		])
		step_row.add_child(st_neg)
		step_row.add_child(st_pos)
		var neg_btns: Array = st_neg.get_meta("step_buttons", [])
		var pos_btns: Array = st_pos.get_meta("step_buttons", [])
		var on_amt: Callable = opts.get("onAmountChange", Callable())
		var sync := func(v: int) -> void:
			var nv := clampi(v, 0, max_inv)
			cur_box[0] = nv
			var set_fn: Callable = inp.get_meta("set_num_val")
			if set_fn.is_valid():
				set_fn.call(nv)
			sl.set_value_no_signal(nv)
			inv_btn.disabled = nv <= 0 or max_inv <= 0
			if on_amt.is_valid():
				on_amt.call(nv)
			for b_v in neg_btns:
				(b_v as Button).disabled = max_inv <= 0 or nv <= 0
			for b_v in pos_btns:
				(b_v as Button).disabled = max_inv <= 0 or nv >= max_inv
		sync_ref[0] = sync
		sl.value_changed.connect(func(v: float) -> void: sync.call(int(v)))
		var on_confirm: Callable = opts.get("onConfirm", Callable())
		inv_btn.pressed.connect(func() -> void:
			if on_confirm.is_valid():
				on_confirm.call(cur_box[0])
		)
		sync.call(cur_box[0])
		box.add_child(inp)
		box.add_child(sl)
		box.add_child(step_row)
		box.add_child(inv_btn)
	right_pane.add_child(ab_r["panel"])
	split.add_child(left_pane)
	split.add_child(right_pane)
	return split
