class_name Uw2ChurchUI
extends RefCounted
## Church UI

static func run_church(parent: Control, b: Uw2BuildingsLogic, base: int, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · %s" % [port_name, "清真寺" if b.mosque != 0 else "教会"], "wide", b.building_art_url(10))
	var money_pill := shell.add_header_pill("")
	var tabs := ["礼拜", "赠献"]
	var state := {"tab": 0, "amt": 0, "notice": b.cap_msg(base + 0x5B)}

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["notice"]), true)
		var tab := int(state["tab"])
		var specs := []
		for i in range(tabs.size()):
			var idx := i
			specs.append({"label": tabs[i], "active": tab == i, "on_click": func() -> void: state["tab"] = idx; render_fn[0].call()})
		shell.set_tabs(specs)
		shell.clear_body()
		var ab := Uw2WorkbenchShell.make_action_box(12)
		var box: VBoxContainer = ab["box"]
		if tab == 0:
			var ch_l := Label.new()
			ch_l.text = (str(state["notice"]) if not str(state["notice"]).is_empty() else b.cap_msg(base + 0x5B)).replace("\n", " ")
			ch_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			ch_l.add_theme_font_size_override("font_size", 14)
			ch_l.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			box.add_child(ch_l)
			var btn := Button.new(); btn.text = tabs[0]; btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				if b.worship != 0:
					var h := st.hero_person(); var stats: Array = h.get("stats", [])
					if stats.size() > 7:
						stats[7] = mini(100, b.rng.random(2) + int(stats[7]))
					b.worship = 0
				state["notice"] = b.cap_msg(base + 0x5C); render_fn[0].call()
			)
			box.add_child(btn)
		else:
			var max_v := b.money
			state["amt"] = mini(int(state["amt"]), max_v)
			var dn_l := Label.new()
			dn_l.text = b.cap_msg(base + 0x5D).replace("\n", " ")
			dn_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			dn_l.add_theme_font_size_override("font_size", 14)
			dn_l.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			box.add_child(dn_l)
			var sync_ch_ref := [Callable()]
			var inp := Uw2WorkbenchShell.make_num_input(int(state["amt"]), 0, max_v, func(v: int) -> void:
				if sync_ch_ref[0].is_valid(): sync_ch_ref[0].call(v)
			)
			inp.editable = max_v > 0
			var sl := HSlider.new(); sl.min_value = 0; sl.max_value = maxi(1, max_v); sl.value = int(state["amt"]); sl.editable = max_v > 0
			var btn := Button.new(); btn.text = "确认赠献"; btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			var sync_ch := func(v: int) -> void:
				var nv := clampi(v, 0, max_v)
				state["amt"] = nv
				var set_fn: Callable = inp.get_meta("set_num_val")
				if set_fn.is_valid(): set_fn.call(nv)
				sl.set_value_no_signal(nv)
				btn.disabled = nv <= 0 or max_v <= 0
			sync_ch_ref[0] = sync_ch
			sl.value_changed.connect(func(v: float) -> void: sync_ch.call(int(v)))
			sync_ch.call(int(state["amt"]))
			btn.pressed.connect(func() -> void:
				var amt := int(state["amt"])
				if amt <= 0 or amt > b.money: return
				@warning_ignore("integer_division")
				var ratio := int(b.money / amt)
				if ratio > 10:
					state["notice"] = b.cap_msg(base + 0x5E)
				else:
					state["notice"] = b.cap_msg(base + 0x5F)
					var r := (b.rng.random(5) + 1) * 100
					if amt >= r:
						var h := st.hero_person(); var stats: Array = h.get("stats", [])
						if stats.size() > 7:
							stats[7] = mini(100, int(stats[7]) - ratio + 11)
				b.money = b.money - amt; state["amt"] = 0
				if on_panels.is_valid(): on_panels.call()
				render_fn[0].call()
			)
			box.add_child(inp); box.add_child(sl); box.add_child(btn)
		shell.body_vbox.add_child(ab["panel"])

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

