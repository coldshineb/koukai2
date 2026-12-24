class_name Uw2MobileTouchController
extends Node
## Global mobile touch helper:
## 1. Universal ScrollContainer touch-drag scrolling (works even when starting on cards/buttons) with inertia.
## 2. 460ms stationary long-press & 2-finger tap right-click / modal close.

const LONG_PRESS_MS := 460
const MOVE_CANCEL_PX := 12.0
const DRAG_START_PX := 10.0

static var dpad_hold_count: int = 0
static var hold_exempt_count: int = 0

var _touches: Dictionary = {} # index -> Vector2
var _touch_id: int = -1
var _start_pos: Vector2 = Vector2.ZERO
var _last_pos: Vector2 = Vector2.ZERO
var _down_ms: int = 0
var _last_drag_ms: int = 0
var _moved_far: bool = false
var _dragging: bool = false
var _long_press_fired: bool = false
var _multi_fired: bool = false
var _block_long_press: bool = false
var _scroll_target: ScrollContainer = null
var _vel: Vector2 = Vector2.ZERO
var _drag_rem: Vector2 = Vector2.ZERO
var _inertia_target: ScrollContainer = null
var _inertia_rem: Vector2 = Vector2.ZERO
var _suppress_mouse_until_ms: int = 0

func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS

func _process(delta: float) -> void:
	# 1. Stationary 460ms long-press check (never fire while virtual D-pad or ending hold-to-fast is active)
	if dpad_hold_count <= 0 and hold_exempt_count <= 0 and _touch_id >= 0 and not _moved_far and not _dragging and not _long_press_fired and not _multi_fired and not _block_long_press and _touches.size() == 1:
		if Time.get_ticks_msec() - _down_ms >= LONG_PRESS_MS:
			_long_press_fired = true
			_suppress_mouse_until_ms = Time.get_ticks_msec() + 360
			_cancel_pressed_controls()
			_fire_right_click(_start_pos)

	# 2. Kinetic scroll inertia after touch drag release
	if not _dragging and _inertia_target != null:
		if not is_instance_valid(_inertia_target) or not _inertia_target.is_visible_in_tree():
			_inertia_target = null
			_vel = Vector2.ZERO
			return
		var speed := _vel.length()
		if speed < 18.0:
			_inertia_target = null
			_vel = Vector2.ZERO
			return
		var step := _vel * delta
		_inertia_rem += step
		var ix := int(_inertia_rem.x)
		var iy := int(_inertia_rem.y)
		_inertia_rem -= Vector2(ix, iy)
		var moved := _apply_scroll_delta(_inertia_target, Vector2(ix, iy))
		if not moved and (ix != 0 or iy != 0):
			_inertia_target = null
			_vel = Vector2.ZERO
			return
		_vel *= pow(0.06, delta)

func _input(event: InputEvent) -> void:
	var now := Time.get_ticks_msec()
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT and (_dragging or _long_press_fired or now < _suppress_mouse_until_ms):
			if not mb.pressed:
				get_viewport().set_input_as_handled()
			elif _dragging or _long_press_fired:
				get_viewport().set_input_as_handled()
		return

	if event is InputEventScreenTouch:
		var st := event as InputEventScreenTouch
		if st.pressed:
			_touches[st.index] = st.position
			if _touches.size() >= 2:
				# 2-finger tap cancels single-finger drag/long-press and triggers right-click / close
				if not _multi_fired and not _block_long_press:
					_multi_fired = true
					_long_press_fired = true
					_dragging = false
					_scroll_target = null
					_suppress_mouse_until_ms = now + 360
					_cancel_pressed_controls()
					_fire_right_click(st.position)
				return
			# Single finger down
			_touch_id = st.index
			_start_pos = st.position
			_last_pos = st.position
			_down_ms = now
			_last_drag_ms = now
			_moved_far = false
			_dragging = false
			_long_press_fired = false
			_multi_fired = false
			_vel = Vector2.ZERO
			_drag_rem = Vector2.ZERO
			_inertia_target = null
			_inertia_rem = Vector2.ZERO
			var hit := _find_deepest_control_at(get_tree().root, st.position)
			_block_long_press = dpad_hold_count > 0 or hold_exempt_count > 0 or _is_long_press_exempt(hit)
			_scroll_target = null if (dpad_hold_count > 0 or hold_exempt_count > 0 or _is_scroll_exempt(hit)) else _find_scrollable_ancestor(hit)
		else:
			_touches.erase(st.index)
			if st.index == _touch_id:
				var was_drag := _dragging
				var was_lp := _long_press_fired or _multi_fired
				if was_drag and is_instance_valid(_scroll_target) and _vel.length() >= 45.0:
					_inertia_target = _scroll_target
					_inertia_rem = Vector2.ZERO
				_touch_id = -1
				_dragging = false
				_scroll_target = null
				if was_drag or was_lp:
					_suppress_mouse_until_ms = now + 240
					_cancel_pressed_controls()
					get_viewport().set_input_as_handled()
			if _touches.is_empty():
				_long_press_fired = false
				_multi_fired = false
		return

	if event is InputEventScreenDrag:
		var sd := event as InputEventScreenDrag
		_touches[sd.index] = sd.position
		if sd.index != _touch_id:
			return
		if _long_press_fired or _multi_fired:
			get_viewport().set_input_as_handled()
			return
		var dist := sd.position.distance_to(_start_pos)
		if dist > MOVE_CANCEL_PX:
			_moved_far = true
		if _scroll_target != null and is_instance_valid(_scroll_target) and _scroll_target.is_visible_in_tree():
			if not _dragging and dist >= DRAG_START_PX:
				var total := sd.position - _start_pos
				if _can_scroll_along(_scroll_target, total):
					_dragging = true
					_moved_far = true
					_drag_rem = Vector2.ZERO
					_last_drag_ms = now
					Uw2Theme.cancel_smooth_scroll(_scroll_target)
					_cancel_pressed_controls()
			if _dragging:
				var delta_px := sd.position - _last_pos
				_drag_rem += delta_px
				var ix := int(_drag_rem.x)
				var iy := int(_drag_rem.y)
				if ix != 0 or iy != 0:
					_drag_rem -= Vector2(ix, iy)
					_apply_scroll_delta(_scroll_target, Vector2(ix, iy))
				var dt := maxf(float(now - _last_drag_ms) / 1000.0, 0.006)
				var inst_v := delta_px / dt
				_vel = _vel.lerp(inst_v, 0.50)
				_last_pos = sd.position
				_last_drag_ms = now
				get_viewport().set_input_as_handled()
				return
		_last_pos = sd.position

func _cancel_pressed_controls() -> void:
	var vp := get_viewport()
	if vp == null:
		return
	var fo := vp.gui_get_focus_owner()
	if fo is BaseButton:
		fo.release_focus()
	Uw2Theme.clear_stale_hover_overrides(true)

func _fire_right_click(pos: Vector2) -> void:
	# 1. Close topmost cancelable modal if any
	var stack := Uw2WorkbenchShell._modal_stack
	var i := stack.size() - 1
	while i >= 0:
		var m := stack[i]
		if is_instance_valid(m) and m.is_inside_tree() and m.visible:
			if m._cancelable:
				m.call_deferred("_trigger_close")
			return
		i -= 1
	# 2. Otherwise synthesize right-click for in-world/battle/dialog back action
	var down := InputEventMouseButton.new()
	down.button_index = MOUSE_BUTTON_RIGHT
	down.pressed = true
	down.position = pos
	down.global_position = pos
	Input.parse_input_event(down)
	var up := InputEventMouseButton.new()
	up.button_index = MOUSE_BUTTON_RIGHT
	up.pressed = false
	up.position = pos
	up.global_position = pos
	Input.parse_input_event(up)

static func _is_long_press_exempt(ctrl: Control) -> bool:
	var cur: Node = ctrl
	while cur != null:
		if cur is LineEdit or cur is TextEdit or cur is Slider:
			return true
		if cur.has_meta("uw2_touch_dpad_btn") or cur.has_meta("uw2_touch_hold_exempt"):
			return true
		cur = cur.get_parent()
	return false

static func _is_scroll_exempt(ctrl: Control) -> bool:
	var cur: Node = ctrl
	while cur != null:
		if cur is Slider or cur is LineEdit or cur is TextEdit:
			return true
		if cur.has_meta("uw2_touch_dpad_btn"):
			return true
		cur = cur.get_parent()
	return false

static func _find_scrollable_ancestor(ctrl: Control) -> ScrollContainer:
	var cur: Node = ctrl
	while cur != null:
		if cur is ScrollContainer:
			var sc := cur as ScrollContainer
			if _max_scroll(sc).length_squared() > 0.5:
				return sc
		cur = cur.get_parent()
	return null

static func _max_scroll(sc: ScrollContainer) -> Vector2:
	var mx := 0.0
	var my := 0.0
	if sc.horizontal_scroll_mode != ScrollContainer.SCROLL_MODE_DISABLED:
		var hb := sc.get_h_scroll_bar()
		if hb != null:
			mx = maxf(0.0, hb.max_value - hb.page)
	if sc.vertical_scroll_mode != ScrollContainer.SCROLL_MODE_DISABLED:
		var vb := sc.get_v_scroll_bar()
		if vb != null:
			my = maxf(0.0, vb.max_value - vb.page)
	return Vector2(mx, my)

static func _can_scroll_along(sc: ScrollContainer, delta: Vector2) -> bool:
	var ms := _max_scroll(sc)
	if ms.y > 0.5 and absf(delta.y) >= absf(delta.x) * 0.5:
		return true
	if ms.x > 0.5 and absf(delta.x) >= absf(delta.y) * 0.5:
		return true
	return ms.y > 0.5 or ms.x > 0.5

static func _apply_scroll_delta(sc: ScrollContainer, delta: Vector2) -> bool:
	var ms := _max_scroll(sc)
	var changed := false
	if ms.y > 0.5 and delta.y != 0.0:
		var old_y := sc.scroll_vertical
		var next_y := clampi(old_y - int(roundf(delta.y)), 0, int(ceilf(ms.y)))
		if next_y != old_y:
			sc.scroll_vertical = next_y
			changed = true
	if ms.x > 0.5 and delta.x != 0.0:
		var old_x := sc.scroll_horizontal
		var next_x := clampi(old_x - int(roundf(delta.x)), 0, int(ceilf(ms.x)))
		if next_x != old_x:
			sc.scroll_horizontal = next_x
			changed = true
	return changed

static func _collect_canvas_layers(node: Node, out: Array[CanvasLayer]) -> void:
	for ch in node.get_children():
		if ch is CanvasLayer:
			var cl := ch as CanvasLayer
			if cl.visible:
				out.append(cl)
			_collect_canvas_layers(cl, out)
		elif ch.get_child_count() > 0:
			_collect_canvas_layers(ch, out)

static func _find_deepest_control_at(node: Node, pos: Vector2) -> Control:
	# Check higher-layer CanvasLayers first (e.g. Touch HUD layer=10) so they are never occluded by tree-order siblings
	if node is Window:
		var cls: Array[CanvasLayer] = []
		_collect_canvas_layers(node, cls)
		cls.sort_custom(func(a: CanvasLayer, b: CanvasLayer) -> bool: return a.layer > b.layer)
		for cl in cls:
			if cl.layer > 0:
				var hit_cl := _find_deepest_control_at_inner(cl, pos)
				if hit_cl != null:
					return hit_cl
	return _find_deepest_control_at_inner(node, pos)

static func _find_deepest_control_at_inner(node: Node, pos: Vector2) -> Control:
	var best: Control = null
	var chs := node.get_children()
	for idx in range(chs.size() - 1, -1, -1):
		var ch := chs[idx]
		if ch is CanvasLayer:
			var cl := ch as CanvasLayer
			if not cl.visible or cl.layer > 0:
				continue
			var hit_cl := _find_deepest_control_at_inner(cl, pos)
			if hit_cl != null:
				return hit_cl
		elif ch is Control:
			var c := ch as Control
			if not c.visible:
				continue
			var r := c.get_global_rect()
			if c.clip_contents and not r.has_point(pos):
				continue
			var child_hit := _find_deepest_control_at_inner(c, pos)
			if child_hit != null:
				return child_hit
			if r.has_point(pos) and c.mouse_filter != Control.MOUSE_FILTER_IGNORE:
				return c
		elif ch.get_child_count() > 0:
			var sub_hit := _find_deepest_control_at_inner(ch, pos)
			if sub_hit != null:
				return sub_hit
	return best
