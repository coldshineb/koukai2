class_name Uw2OrderModal
extends RefCounted
## Sea fleet orders modal (F3).

const FALLBACK_LABELS := ["侦察", "交涉", "战斗", "队形变更", "粮食分配", "酬金设置"]

static func open(
	parent: Control,
	sea_scene: Uw2SeaScene,
	on_action: Callable
) -> Uw2WorkbenchShell:
	var st := sea_scene.st
	var cmd := Uw2CommandsLogic.new(sea_scene.buildings)
	var s := cmd.order_summary()
	var near_cnt := sea_scene.near_admirals(2).size()
	var t := int(st.get_global("time", 24))
	var is_night := t < 15 or t >= 60
	var raw_items := Uw2MenuItems.get_menu(Uw2Flags.MenuId["FLEET_ORDERS"])
	var labels: Array[String] = []
	for i in range(FALLBACK_LABELS.size()):
		var lbl := Uw2TextUtil.clean_text(str(raw_items[i])).replace(" ", "") if i < raw_items.size() else ""
		labels.append(lbl if not lbl.is_empty() else FALLBACK_LABELS[i])

	var sh := Uw2WorkbenchShell.new("命令", "sm", "", true)
	sh.set_banner_visible(false)
	parent.add_child(sh)

	var sc := Uw2WorkbenchShell.make_list_scroll()
	var sc_ctrl: ScrollContainer = sc["scroll"]
	var ord_h := minf(324.0, maxf(160.0, sh.get_body_viewport_budget().y - 8.0))
	sc_ctrl.custom_minimum_size = Vector2(0, ord_h)
	var list: VBoxContainer = sc["list"]
	sh.body_vbox.add_child(sc_ctrl)

	var nav_btns: Array[Button] = []
	var nav_idx := [0]
	var sync_nav := func() -> void:
		for i in range(nav_btns.size()):
			var b := nav_btns[i]
			if is_instance_valid(b):
				Uw2WorkbenchShell.style_row_card(b, i == int(nav_idx[0]))

	var add_order_row := func(label_txt: String, act: String, is_disabled: bool, meta_txt: String, meta_tone: String) -> void:
		var row_i := nav_btns.size()
		var btn := Uw2WorkbenchShell.make_row_card(false, func() -> void:
			if on_action.is_valid(): on_action.call(act)
			sh.close()
		)
		btn.disabled = is_disabled
		btn.custom_minimum_size = Vector2(0, 42)
		btn.text = ""
		var hb := HBoxContainer.new()
		hb.set_anchors_preset(Control.PRESET_FULL_RECT)
		hb.offset_left = 16; hb.offset_right = -12; hb.offset_top = 4; hb.offset_bottom = -4
		hb.alignment = BoxContainer.ALIGNMENT_CENTER
		hb.add_theme_constant_override("separation", 8)
		hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var ll := Label.new()
		ll.text = label_txt
		ll.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		ll.add_theme_font_override("font", Uw2Theme.build_font(true))
		ll.add_theme_font_size_override("font_size", 14)
		ll.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		ll.mouse_filter = Control.MOUSE_FILTER_IGNORE
		btn.set_meta("row_title", ll)
		hb.add_child(ll)
		if meta_txt == "›":
			var rl := Label.new()
			rl.text = "›"
			rl.add_theme_font_override("font", Uw2Theme.build_font(true))
			rl.add_theme_font_size_override("font_size", 14)
			rl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			rl.mouse_filter = Control.MOUSE_FILTER_IGNORE
			hb.add_child(rl)
		elif not meta_txt.is_empty():
			var mp := Uw2WorkbenchShell.make_pill(meta_txt, meta_tone)
			mp.mouse_filter = Control.MOUSE_FILTER_IGNORE
			btn.set_meta("row_pill", mp)
			hb.add_child(mp)
		btn.add_child(hb)
		btn.mouse_entered.connect(func() -> void:
			if not btn.disabled:
				nav_idx[0] = row_i
				sync_nav.call()
		)
		list.add_child(btn)
		nav_btns.append(btn)

	var sea_acts := [
		{"label": labels[0], "act": "scout", "disabled": false, "meta": "›", "tone": ""},
		{"label": labels[1], "act": "negotiate", "disabled": false, "meta": ("附近 %d" % near_cnt) if near_cnt > 0 else "›", "tone": "ok" if near_cnt > 0 else ""},
		{"label": labels[2], "act": "battle", "disabled": false, "meta": "夜间" if is_night else (("附近 %d" % near_cnt) if near_cnt > 0 else "›"), "tone": "gold" if is_night else ("ok" if near_cnt > 0 else "")},
	]
	for item in sea_acts:
		add_order_row.call(str(item["label"]), str(item["act"]), bool(item["disabled"]), str(item["meta"]), str(item["tone"]))

	list.add_child(Uw2WorkbenchShell.make_divider())

	var no_ships := int(s["shipCount"]) <= 0
	var no_crew := int(s["crewCount"]) <= 0
	var setting_acts := [
		{"label": labels[3], "act": "fleet_macro", "disabled": no_ships, "meta": "%d 艘" % int(s["shipCount"]), "tone": ""},
		{"label": labels[4], "act": "fleet_macro", "disabled": no_ships, "meta": "水 %d%% · 粮 %d%%" % [int(s["waterPct"]), int(s["foodPct"])], "tone": ""},
		{"label": labels[5], "act": "info_person", "disabled": no_crew, "meta": "%d 人" % int(s["crewCount"]), "tone": ""},
	]
	for item in setting_acts:
		add_order_row.call(str(item["label"]), str(item["act"]), bool(item["disabled"]), str(item["meta"]), str(item["tone"]))

	sync_nav.call()
	sh.add_child(_OrderKeyNav.new(sh, nav_btns, nav_idx, sync_nav))
	return sh

class _OrderKeyNav extends Node:
	var sh: Uw2WorkbenchShell
	var btns: Array[Button]
	var nav_idx: Array
	var sync_fn: Callable

	func _init(p_sh: Uw2WorkbenchShell, p_btns: Array[Button], p_idx: Array, p_sync: Callable) -> void:
		sh = p_sh; btns = p_btns; nav_idx = p_idx; sync_fn = p_sync

	func _input(event: InputEvent) -> void:
		if not is_instance_valid(sh) or not sh.visible or not sh._is_top_modal():
			return
		if event is InputEventKey and event.pressed and not event.echo:
			var kc := (event as InputEventKey).keycode
			if kc in [KEY_UP, KEY_W, KEY_DOWN, KEY_S]:
				var step := -1 if (kc == KEY_UP or kc == KEY_W) else 1
				var n := btns.size()
				for k in range(1, n + 1):
					var cand := posmod(int(nav_idx[0]) + step * k, n)
					if is_instance_valid(btns[cand]) and not btns[cand].disabled:
						nav_idx[0] = cand
						sync_fn.call()
						break
				get_viewport().set_input_as_handled()
			elif kc in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				var cur := int(nav_idx[0])
				if cur >= 0 and cur < btns.size() and is_instance_valid(btns[cur]) and not btns[cur].disabled:
					btns[cur].emit_signal("pressed")
				get_viewport().set_input_as_handled()
