class_name Uw2InnUI
extends RefCounted
## Inn UI

static func run_inn(parent: Control, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, cmd: Uw2CommandsLogic, on_panels: Callable, on_action: Callable, persist: Dictionary = {}) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 旅馆" % port_name, "wide", "")
	var money_pill := shell.add_header_pill("")
	var is_cap := b.is_capital()
	var tabs := ["与航海者闲聊", "海港支持度", "就寝"]
	if persist.is_empty():
		persist["tab"] = 0
		persist["wake_hour"] = 8
		persist["chat_pid"] = -1
		persist["greet_pid"] = -1
		persist["greet"] = ""
		persist["notice"] = b.cap_msg(0x42)
	var state := persist

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast("")
		var tab := int(state["tab"])
		var specs := []
		for i in range(tabs.size()):
			var idx := i
			specs.append({"label": tabs[i], "active": tab == i, "disabled": i == 1 and is_cap, "on_click": func() -> void:
				state["tab"] = idx
				if idx == 2:
					state["notice"] = ""
				render_fn[0].call()
			})
		shell.set_tabs(specs)
		shell.clear_body()
		var compact_inn := Uw2WorkbenchShell.is_compact_viewport(shell)
		var speech := str(state["notice"]) if not str(state["notice"]).is_empty() else b.cap_msg(0x42)
		if not (compact_inn and tab == 2):
			shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(b.building_art_url(4), speech))
		if tab == 0:
			var pt := ex.port_talkers()
			var pids: Array = pt["talkers"]
			if not pids.has(int(state["chat_pid"])): state["chat_pid"] = int(pids[0]) if not pids.is_empty() else -1
			var chat_pid := int(state["chat_pid"])
			if int(state["greet_pid"]) != chat_pid:
				state["greet_pid"] = chat_pid
				state["greet"] = ex.inn_greet_text(chat_pid) if chat_pid >= 0 else ""

			var lp := Uw2WorkbenchShell.make_titled_panel(tabs[0], null, false, 0, true)
			if pids.is_empty():
				lp["box"].add_child(Uw2WorkbenchShell.make_empty_box(b.cap_msg(0x43 if int(pt["total"]) == 0 else 0x44)))
				shell.body_vbox.add_child(lp["panel"])
				return
			lp["box"].add_child(Uw2InfoModal.make_person_list(cmd, pids, chat_pid, func(selected: int) -> void:
				state["chat_pid"] = selected
				render_fn[0].call()
			))
			var same_fleet := int(st.hero_person().get("fleet", 0)) == int(st.person(chat_pid).get("fleet", Uw2Flags.PersonFleet["NONE"]))
			var labels := Uw2MenuItems.get_menu(Uw2Flags.MenuId["NAVIGATOR_CHAT"])
			var acts := []
			if not same_fleet:
				acts = [
					{"label": str(labels[0]), "on_click": func() -> void: on_action.call({"type": "inn_talk", "pid": chat_pid, "action": "info"}); shell.close()},
					{"label": str(labels[1]), "primary": true, "on_click": func() -> void: on_action.call({"type": "inn_talk", "pid": chat_pid, "action": "hire"}); shell.close()},
				]
			shell.body_vbox.add_child(Uw2InfoModal.make_person_detail(cmd, chat_pid, str(state["greet"]), acts, lp["panel"]))
			shell.ensure_selected_row_visible.call_deferred()
		elif tab == 1:
			var eco := st.get_port_economy(b.port_id)
			var inf: Array = eco.get("influence", [])
			var ally := int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
			var tp := Uw2WorkbenchShell.make_titled_panel("各国海港支持度", null, true, 7)
			for i in range(Uw2WorldHelpers.TOTAL_COUNTRIES):
				var pct := int(inf[i]) if i < inf.size() else 0
				var r_hb := HBoxContainer.new(); r_hb.add_theme_constant_override("separation", 8); r_hb.alignment = BoxContainer.ALIGNMENT_CENTER
				var kv := Uw2WorkbenchShell.make_kv_row(b.nation_name(i) + (" ★ 同盟港" if ally == i else ""), "%d%%" % pct)
				kv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				r_hb.add_child(kv)
				tp["box"].add_child(r_hb)
				tp["box"].add_child(Uw2WorkbenchShell.make_bar(float(pct) / 100.0, "" if ally == i else "green"))
			shell.body_vbox.add_child(tp["panel"])
		else:
			var sleep_panel := Uw2WorkbenchShell.make_titled_panel(tabs[2], null, true, 5 if compact_inn else 14)
			if compact_inn:
				Uw2WorkbenchShell._set_panel_padding(sleep_panel["body_pad"], Vector2i(8, 5))
			var box: VBoxContainer = sleep_panel["box"]
			var hero_banner := PanelContainer.new()
			hero_banner.theme_type_variation = &"InnHeroDay"
			var hero_row := HBoxContainer.new(); hero_row.add_theme_constant_override("separation", 8 if compact_inn else 10); hero_row.alignment = BoxContainer.ALIGNMENT_CENTER
			var tod_ico := Uw2VectorIcon.new("sun", Vector2(18, 18) if compact_inn else Vector2(24, 24), Uw2Theme.RARE_GOLD)
			var clk := Label.new(); clk.add_theme_font_override("font", Uw2Theme.build_font(true)); clk.add_theme_font_size_override("font_size", 18 if compact_inn else 24)
			var tag_pill := Uw2WorkbenchShell.make_pill("", "")
			var sp := Control.new(); sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var sleep_btn := Button.new(); sleep_btn.text = "就寝"; Uw2WorkbenchShell.style_btn(sleep_btn, true, compact_inn)
			sleep_btn.pressed.connect(func() -> void: on_action.call({"type": "inn_sleep", "wakeHour": int(state["wake_hour"])}); shell.close())
			hero_row.add_child(tod_ico); hero_row.add_child(clk); hero_row.add_child(sp); hero_row.add_child(tag_pill)
			hero_banner.add_child(hero_row)
			box.add_child(hero_banner)

			var grid := GridContainer.new(); grid.columns = 6; grid.add_theme_constant_override("h_separation", 6 if compact_inn else 8)
			var preset_btns: Array[Dictionary] = []
			var sync_sleep_ref := [Callable()]
			for p_item in [[2, "02:00", "夜市"], [4, "04:00", "黎明"], [8, "08:00", "清晨"], [12, "12:00", "正午"], [16, "16:00", "黄昏"], [20, "20:00", "夜晚"]]:
				var h_val := int(p_item[0])
				var pb := Button.new(); pb.size_flags_horizontal = Control.SIZE_EXPAND_FILL; pb.custom_minimum_size = Vector2(0, 38 if compact_inn else 52)
				pb.focus_mode = Control.FOCUS_NONE; pb.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
				pb.theme_type_variation = &"InnPresetBtn"
				var pvb := VBoxContainer.new(); pvb.set_anchors_preset(Control.PRESET_FULL_RECT)
				pvb.alignment = BoxContainer.ALIGNMENT_CENTER; pvb.add_theme_constant_override("separation", 0 if compact_inn else 2); pvb.mouse_filter = Control.MOUSE_FILTER_IGNORE
				var l_t := Label.new(); l_t.text = str(p_item[1]); l_t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				l_t.add_theme_font_override("font", Uw2Theme.build_font(true)); l_t.add_theme_font_size_override("font_size", 13 if compact_inn else 14); l_t.mouse_filter = Control.MOUSE_FILTER_IGNORE
				var l_s := Label.new(); l_s.text = str(p_item[2]); l_s.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				l_s.add_theme_font_size_override("font_size", 10 if compact_inn else 11); l_s.mouse_filter = Control.MOUSE_FILTER_IGNORE
				pvb.add_child(l_t); pvb.add_child(l_s); pb.add_child(pvb)
				pb.pressed.connect(func() -> void: sync_sleep_ref[0].call(h_val))
				grid.add_child(pb)
				preset_btns.append({"h": h_val, "btn": pb, "l_t": l_t, "l_s": l_s})
			box.add_child(grid)

			var sl_card := PanelContainer.new()
			sl_card.theme_type_variation = &"SubCardSoft"
			var sl_row := HBoxContainer.new(); sl_row.add_theme_constant_override("separation", 12); sl_row.alignment = BoxContainer.ALIGNMENT_CENTER
			var mb := Button.new(); mb.text = "−"; Uw2WorkbenchShell.style_btn(mb, false, true)
			mb.pressed.connect(func() -> void: sync_sleep_ref[0].call(maxi(0, int(state["wake_hour"]) - 1)))
			var sl := HSlider.new(); sl.min_value = 0; sl.max_value = 23; sl.step = 1; sl.scrollable = false; sl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			sl.value_changed.connect(func(v: float) -> void: sync_sleep_ref[0].call(int(v)))
			var pb2 := Button.new(); pb2.text = "+"; Uw2WorkbenchShell.style_btn(pb2, false, true)
			pb2.pressed.connect(func() -> void: sync_sleep_ref[0].call(mini(23, int(state["wake_hour"]) + 1)))
			sl_row.add_child(mb); sl_row.add_child(sl); sl_row.add_child(pb2)
			sl_card.add_child(sl_row)
			box.add_child(sl_card)

			var sync_sleep := func(nh: int) -> void:
				var hr := clampi(nh, 0, 23)
				state["wake_hour"] = hr
				sl.set_value_no_signal(hr)
				mb.disabled = hr <= 0
				pb2.disabled = hr >= 23
				var is_night := hr < 4 or hr >= 20
				var is_dawn := hr >= 4 and hr < 8
				var is_dusk := hr >= 16 and hr < 20
				var tag := ("深夜" if hr < 4 else "夜晚") if is_night else ("黎明" if is_dawn else ("上午" if hr < 12 else ("正午" if hr < 16 else "黄昏")))
				hero_banner.theme_type_variation = &"InnHeroNight" if is_night else (&"InnHeroDawn" if is_dawn else (&"InnHeroDusk" if is_dusk else &"InnHeroDay"))
				var fg := Uw2Theme.TEXT_LIGHT if is_night else (Uw2Theme.WOOD if is_dawn else (Uw2Theme.WOOD if is_dusk else Uw2Theme.INK_DARK))
				clk.text = "次日 %02d:00" % hr
				clk.add_theme_color_override("font_color", fg)
				tod_ico.kind = "moon" if is_night else ("dawn" if is_dawn else ("dusk" if is_dusk else "sun"))
				tod_ico.icon_color = Uw2Theme.GOLD_BRIGHT if is_night else fg
				tod_ico.queue_redraw()
				var pill_lbl: Label = tag_pill.get_child(0)
				pill_lbl.text = tag
				tag_pill.theme_type_variation = &"InnNightPill" if is_night else &"PillDefault"
				pill_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT if is_night else Uw2Theme.INK_DARK)
				for pd in preset_btns:
					var active := int(pd["h"]) == hr
					var pbtn: Button = pd["btn"]
					pbtn.theme_type_variation = &"InnPresetBtnActive" if active else &"InnPresetBtn"
					(pd["l_t"] as Label).add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT if active else Uw2Theme.INK_DARK)
					(pd["l_s"] as Label).add_theme_color_override("font_color", Color(0.976, 0.910, 0.737, 0.82) if active else Uw2Theme.INK_MUTED)
			sync_sleep_ref[0] = sync_sleep
			sync_sleep.call(int(state["wake_hour"]))
			Uw2WorkbenchShell.add_action_bar(sleep_panel, [sleep_btn])
			shell.body_vbox.add_child(sleep_panel["panel"])

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell
