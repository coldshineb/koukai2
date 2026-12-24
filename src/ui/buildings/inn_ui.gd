class_name Uw2InnUI
extends RefCounted
## Inn UI

static func render_person_stat_card(b: Uw2BuildingsLogic, cmd: Uw2CommandsLogic, pid: int, greeting: String, actions: Array) -> Control:
	var st := b.st
	var info := cmd.person_info(pid, 0)
	var meta: Dictionary = info["meta"]
	var split := Uw2WorkbenchShell.make_split(0.48)
	split.size_flags_vertical = Control.SIZE_SHRINK_BEGIN

	var left_ab := Uw2WorkbenchShell.make_action_box(12)
	var lb: VBoxContainer = left_ab["box"]
	var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 12); head.alignment = BoxContainer.ALIGNMENT_BEGIN
	var head_ava := Uw2WorkbenchShell.make_person_portrait(b.art, st, pid, 76, 95)
	head_ava.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	head.add_child(head_ava)
	var ident := VBoxContainer.new(); ident.size_flags_horizontal = Control.SIZE_EXPAND_FILL; ident.size_flags_vertical = Control.SIZE_SHRINK_BEGIN; ident.add_theme_constant_override("separation", 6)
	var nm := Label.new(); nm.text = str(meta["fullName"]); nm.add_theme_font_override("font", Uw2Theme.build_font(true)); nm.add_theme_font_size_override("font_size", 17)
	ident.add_child(nm)
	var tags := HFlowContainer.new(); tags.add_theme_constant_override("h_separation", 6); tags.add_theme_constant_override("v_separation", 4)
	tags.add_child(Uw2WorkbenchShell.make_pill("%d 岁" % int(meta["age"])))
	var roles := Uw2NameItems.crew_role_items()
	var r_idx := int(st.person(pid).get("role", 0))
	var role_s := Uw2TextUtil.clean_text(str(roles[r_idx])) if r_idx >= 0 and r_idx < roles.size() else ""
	if not role_s.is_empty():
		tags.add_child(Uw2WorkbenchShell.make_pill(role_s, "gold"))
	ident.add_child(tags)
	head.add_child(ident)
	lb.add_child(head)
	if not greeting.is_empty():
		lb.add_child(Uw2WorkbenchShell.make_speech_box(greeting))
	if not actions.is_empty():
		var act_col := VBoxContainer.new(); act_col.add_theme_constant_override("separation", 6)
		var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 8)
		for ai in range(mini(2, actions.size())):
			var act: Dictionary = actions[ai]
			var btn := Button.new(); btn.text = str(act.get("label", ""))
			btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			Uw2WorkbenchShell.style_btn(btn, bool(act.get("primary", false)))
			btn.disabled = bool(act.get("disabled", false))
			var cb: Callable = act.get("on_click", Callable())
			if cb.is_valid(): btn.pressed.connect(cb)
			arow.add_child(btn)
		act_col.add_child(arow)
		if actions.size() > 2:
			var arow2 := HBoxContainer.new(); arow2.add_theme_constant_override("separation", 8)
			for ai in range(2, actions.size()):
				var act2: Dictionary = actions[ai]
				var btn2 := Button.new(); btn2.text = str(act2.get("label", ""))
				btn2.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				Uw2WorkbenchShell.style_btn(btn2, bool(act2.get("primary", false)))
				btn2.disabled = bool(act2.get("disabled", false))
				var cb2: Callable = act2.get("on_click", Callable())
				if cb2.is_valid(): btn2.pressed.connect(cb2)
				arow2.add_child(btn2)
			act_col.add_child(arow2)
		lb.add_child(act_col)

	var right_ab := Uw2WorkbenchShell.make_action_box(10)
	var rb: VBoxContainer = right_ab["box"]
	var stat_grid := GridContainer.new(); stat_grid.columns = 2
	stat_grid.add_theme_constant_override("h_separation", 14); stat_grid.add_theme_constant_override("v_separation", 8)
	for s_v in info["stats"]:
		var sd: Dictionary = s_v; var val := int(sd["val"])
		var sc_col := VBoxContainer.new(); sc_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sc_col.add_theme_constant_override("separation", 3)
		sc_col.add_child(Uw2WorkbenchShell.make_kv_row(str(sd["label"]), str(val)))
		sc_col.add_child(Uw2WorkbenchShell.make_bar(clampf(float(val) / 100.0, 0.0, 1.0), "" if val >= 80 else "green"))
		stat_grid.add_child(sc_col)
	rb.add_child(stat_grid)
	rb.add_child(Uw2WorkbenchShell.make_kv_row("国籍", str(meta["nation"])))
	for lv_spec in [["航海等级", int(meta["navLevel"]), int(meta["navExp"])], ["战斗等级", int(meta["battleLevel"]), int(meta["battleExp"])]]:
		var lrow := HBoxContainer.new(); lrow.alignment = BoxContainer.ALIGNMENT_CENTER
		var lk := Label.new(); lk.text = str(lv_spec[0]); lk.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lk.add_theme_font_size_override("font_size", 13); lk.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var lval := HBoxContainer.new(); lval.add_theme_constant_override("separation", 6); lval.alignment = BoxContainer.ALIGNMENT_CENTER
		var lv_l := Label.new(); lv_l.text = "Lv.%d" % int(lv_spec[1])
		lv_l.add_theme_font_override("font", Uw2Theme.build_font(true)); lv_l.add_theme_font_size_override("font_size", 14)
		lv_l.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		var exp_l := Label.new(); exp_l.text = "经验 %d" % int(lv_spec[2])
		exp_l.add_theme_font_size_override("font_size", 12); exp_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		lval.add_child(lv_l); lval.add_child(exp_l)
		lrow.add_child(lk); lrow.add_child(lval)
		rb.add_child(lrow)
	var div := HSeparator.new()
	var div_sb := StyleBoxLine.new()
	div_sb.color = Color(0.60, 0.47, 0.22, 0.24)
	div_sb.thickness = 1
	div.add_theme_stylebox_override("separator", div_sb)
	rb.add_child(div)
	var sk_lbl := Label.new(); sk_lbl.text = "技能"; sk_lbl.add_theme_font_size_override("font_size", 12)
	sk_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	rb.add_child(sk_lbl)
	var sk_flow := HFlowContainer.new(); sk_flow.add_theme_constant_override("h_separation", 6); sk_flow.add_theme_constant_override("v_separation", 4)
	for sk_v in meta["skills"]:
		var sk: Dictionary = sk_v
		sk_flow.add_child(Uw2WorkbenchShell.make_skill_pill(str(sk["label"]), bool(sk["owned"])))
	rb.add_child(sk_flow)

	left_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	right_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	split.add_child(left_ab["panel"]); split.add_child(right_ab["panel"])
	return split

static func run_inn(parent: Control, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, cmd: Uw2CommandsLogic, on_panels: Callable, on_action: Callable, persist: Dictionary = {}) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 旅馆" % port_name, "wide", b.building_art_url(4))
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
		shell.set_toast(str(state["notice"]), true)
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

		if tab == 0:
			var pt := ex.port_talkers()
			var pids: Array = pt["talkers"]
			if not pids.has(int(state["chat_pid"])): state["chat_pid"] = int(pids[0]) if not pids.is_empty() else -1
			var chat_pid := int(state["chat_pid"])
			if int(state["greet_pid"]) != chat_pid:
				state["greet_pid"] = chat_pid
				state["greet"] = ex.inn_greet_text(chat_pid) if chat_pid >= 0 else ""

			var split := Uw2WorkbenchShell.make_split(0.32)
			var lp := Uw2WorkbenchShell.make_pane(tabs[0], 0.34)
			if pids.is_empty():
				lp["root"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x43 if int(pt["total"]) == 0 else 0x44)))
			else:
				var ll := Uw2WorkbenchShell.make_list_scroll()
				var roles := Uw2NameItems.crew_role_items()
				var sel_btn: Button = null
				for pid_v in pids:
					var pid := int(pid_v); var pv := st.person(pid)
					var g_n := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
					var f_n := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
					var nm := ("%s·%s" % [g_n, f_n]) if not f_n.is_empty() else g_n
					var r_idx := int(pv.get("role", 0))
					var role_s := Uw2TextUtil.clean_text(str(roles[r_idx])) if r_idx >= 0 and r_idx < roles.size() else ""
					var btn := Uw2WorkbenchShell.make_row_card(pid == chat_pid, func() -> void: state["chat_pid"] = pid; render_fn[0].call())
					if pid == chat_pid:
						sel_btn = btn
					var hb := HBoxContainer.new(); hb.set_anchors_preset(Control.PRESET_FULL_RECT)
					hb.offset_left = 10; hb.offset_right = -10; hb.alignment = BoxContainer.ALIGNMENT_CENTER
					hb.mouse_filter = Control.MOUSE_FILTER_IGNORE; hb.add_theme_constant_override("separation", 10)
					hb.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, pid, 36, 44))
					var tv := VBoxContainer.new()
					tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					tv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
					tv.alignment = BoxContainer.ALIGNMENT_CENTER
					tv.add_theme_constant_override("separation", 2)
					tv.mouse_filter = Control.MOUSE_FILTER_IGNORE
					var nml := Label.new(); nml.text = nm; nml.add_theme_font_override("font", Uw2Theme.build_font(true)); nml.add_theme_font_size_override("font_size", 14); nml.mouse_filter = Control.MOUSE_FILTER_IGNORE
					tv.add_child(nml)
					if not role_s.is_empty():
						var rml := Label.new(); rml.text = role_s; rml.add_theme_font_size_override("font_size", 12)
						rml.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); rml.mouse_filter = Control.MOUSE_FILTER_IGNORE
						tv.add_child(rml)
					hb.add_child(tv)
					btn.text = ""; btn.custom_minimum_size = Vector2(0, 62); btn.add_child(hb)
					ll["list"].add_child(btn)
				lp["root"].add_child(ll["scroll"])
				if sel_btn != null:
					var sc_w: ScrollContainer = ll["scroll"]
					var sb_ref: WeakRef = weakref(sel_btn)
					var sc_ref: WeakRef = weakref(sc_w)
					sc_w.tree_entered.connect(func() -> void:
						var tr := sc_w.get_tree()
						if tr != null:
							tr.process_frame.connect(func() -> void:
								var sc2 := sc_ref.get_ref() as ScrollContainer
								var b2 := sb_ref.get_ref() as Control
								if sc2 != null and b2 != null and sc2.is_inside_tree() and b2.is_inside_tree():
									sc2.ensure_control_visible(b2)
							, CONNECT_ONE_SHOT)
					, CONNECT_ONE_SHOT)

			var rp := Uw2WorkbenchShell.make_pane("", 0.66)
			if chat_pid >= 0:
				var same_fleet := int(st.hero_person().get("fleet", 0)) == int(st.person(chat_pid).get("fleet", Uw2Flags.PersonFleet["NONE"]))
				var labels := Uw2MenuItems.get_menu(Uw2Flags.MenuId["NAVIGATOR_CHAT"])
				var acts := []
				if not same_fleet:
					acts = [
						{"label": str(labels[0]), "primary": true, "on_click": func() -> void: on_action.call({"type": "inn_talk", "pid": chat_pid, "action": "info"}); shell.close()},
						{"label": str(labels[1]), "on_click": func() -> void: on_action.call({"type": "inn_talk", "pid": chat_pid, "action": "hire"}); shell.close()},
					]
				rp["root"].add_child(render_person_stat_card(b, cmd, chat_pid, str(state["greet"]), acts))
			split.add_child(lp["root"]); split.add_child(rp["root"])
			shell.body_vbox.add_child(split)
		elif tab == 1:
			var eco := st.get_port_economy(b.port_id)
			var inf: Array = eco.get("influence", [])
			var ally := int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
			var pane := Uw2WorkbenchShell.make_pane("各国海港支持度")
			var ab := Uw2WorkbenchShell.make_action_box(10)
			for i in range(Uw2WorldHelpers.TOTAL_COUNTRIES):
				var pct := int(inf[i]) if i < inf.size() else 0
				var nn := b.nation_name(i) + (" ★ 同盟港" if ally == i else "")
				ab["box"].add_child(Uw2WorkbenchShell.make_kv_row(nn, "%d%%" % pct))
				ab["box"].add_child(Uw2WorkbenchShell.make_bar(float(pct) / 100.0, "" if ally == i else "green"))
			pane["root"].add_child(ab["panel"])
			shell.body_vbox.add_child(pane["root"])
		else:
			#.uw2-inn-sleep (max-width: 680px centered, NO outer ActionBox wrapper)
			var center_wrap := CenterContainer.new()
			center_wrap.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var box := VBoxContainer.new()
			box.custom_minimum_size = Vector2(minf(680.0, shell.get_body_viewport_budget().x - 8.0), 0)
			box.add_theme_constant_override("separation", 14)
			center_wrap.add_child(box)

			var hero_banner := PanelContainer.new()
			hero_banner.theme_type_variation = &"InnHeroDay"
			var hero_row := HBoxContainer.new(); hero_row.add_theme_constant_override("separation", 10); hero_row.alignment = BoxContainer.ALIGNMENT_CENTER
			var tod_ico := Uw2VectorIcon.new("sun", Vector2(24, 24), Uw2Theme.RARE_GOLD)
			var clk := Label.new(); clk.add_theme_font_override("font", Uw2Theme.build_font(true)); clk.add_theme_font_size_override("font_size", 24)
			var tag_pill := Uw2WorkbenchShell.make_pill("", "")
			var sp := Control.new(); sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var sleep_btn := Button.new(); sleep_btn.text = "就寝"; Uw2WorkbenchShell.style_btn(sleep_btn, true)
			sleep_btn.pressed.connect(func() -> void: on_action.call({"type": "inn_sleep", "wakeHour": int(state["wake_hour"])}); shell.close())
			hero_row.add_child(tod_ico); hero_row.add_child(clk); hero_row.add_child(tag_pill); hero_row.add_child(sp); hero_row.add_child(sleep_btn)
			hero_banner.add_child(hero_row)
			box.add_child(hero_banner)

			var grid := GridContainer.new(); grid.columns = 6; grid.add_theme_constant_override("h_separation", 8)
			var preset_btns: Array[Dictionary] = []
			var sync_sleep_ref := [Callable()]
			for p_item in [[2, "02:00", "夜市"], [4, "04:00", "黎明"], [8, "08:00", "清晨"], [12, "12:00", "正午"], [16, "16:00", "黄昏"], [20, "20:00", "夜晚"]]:
				var h_val := int(p_item[0])
				var pb := Button.new(); pb.size_flags_horizontal = Control.SIZE_EXPAND_FILL; pb.custom_minimum_size = Vector2(0, 52)
				pb.focus_mode = Control.FOCUS_NONE; pb.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
				pb.theme_type_variation = &"InnPresetBtn"
				var pvb := VBoxContainer.new(); pvb.set_anchors_preset(Control.PRESET_FULL_RECT)
				pvb.alignment = BoxContainer.ALIGNMENT_CENTER; pvb.add_theme_constant_override("separation", 2); pvb.mouse_filter = Control.MOUSE_FILTER_IGNORE
				var l_t := Label.new(); l_t.text = str(p_item[1]); l_t.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				l_t.add_theme_font_override("font", Uw2Theme.build_font(true)); l_t.add_theme_font_size_override("font_size", 14); l_t.mouse_filter = Control.MOUSE_FILTER_IGNORE
				var l_s := Label.new(); l_s.text = str(p_item[2]); l_s.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				l_s.add_theme_font_size_override("font_size", 11); l_s.mouse_filter = Control.MOUSE_FILTER_IGNORE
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
			shell.body_vbox.add_child(center_wrap)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

