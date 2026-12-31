class_name Uw2LandModal
extends RefCounted
## Shore & Village Exploration UI modal.

static func _menu_labels(discovery: bool) -> Array[String]:
	var fb: Array[String] = []
	if discovery:
		fb.assign(["探索", "宴请住民", "粮食掠夺", "出航", "休息"])
	else:
		fb.assign(["出航", "紧急修理", "探索", "休息"])
	var raw := Uw2MenuItems.get_menu(Uw2Flags.MenuId["DISCOVERY_ACT"] if discovery else Uw2Flags.MenuId["LAND_ACT"])
	var out: Array[String] = []
	for i in range(fb.size()):
		var s := Uw2TextUtil.clean_text(str(raw[i])).replace(" ", "") if i < raw.size() else ""
		out.append(s if not s.is_empty() else fb[i])
	return out

static func _open_stacked_confirm(parent: Control, sea: Uw2SeaScene, land: Uw2LandLogic, text: String, on_answer: Callable) -> void:
	var sp := land.speaker_info()
	var shead := HBoxContainer.new(); shead.add_theme_constant_override("separation", 10); shead.alignment = BoxContainer.ALIGNMENT_BEGIN
	shead.add_child(Uw2WorkbenchShell.make_person_portrait(sea.buildings.art, sea.st, int(sp["personId"]), 48, 60))
	var svb := VBoxContainer.new(); svb.add_theme_constant_override("separation", 2)
	var spn := Label.new(); spn.text = str(sp["name"]); spn.add_theme_font_override("font", Uw2Theme.build_font(true)); spn.add_theme_font_size_override("font_size", 15)
	svb.add_child(spn); svb.add_child(Uw2WorkbenchShell.make_pill(str(sp["roleLabel"])))
	shead.add_child(svb)
	Uw2WorkbenchShell.show_confirm_modal(
		parent,
		"是 / 否",
		text,
		"是",
		"否",
		func() -> void:
			if on_answer.is_valid(): on_answer.call(true),
		func() -> void:
			if on_answer.is_valid(): on_answer.call(false),
		0.0,
		false,
		true,
		true,
		false,
		shead
	)

static func _open_repair_amount_modal(parent: Control, title: String, prompt_text: String, max_val: int, on_result: Callable) -> void:
	var dlg := Uw2WorkbenchShell.new(title if not title.is_empty() else "紧急修理", "sm", "", true)
	dlg.set_banner_visible(false)
	dlg.close_btn.text = "取消"
	parent.add_child(dlg)
	var settled := [false]
	var finish := func(val: int) -> void:
		if settled[0]: return
		settled[0] = true
		dlg.close()
		if on_result.is_valid(): on_result.call(val)
	dlg.set_callbacks(func() -> void: finish.call(0))
	var ptxt := prompt_text if not prompt_text.is_empty() else ("使用多少资材（0--%d）？" % max_val)
	dlg.body_vbox.add_child(Uw2WorkbenchShell.make_speech_box(ptxt))
	var cur := [max_val]
	var slider := HSlider.new()
	slider.min_value = 0; slider.max_value = maxi(1, max_val); slider.step = 1; slider.value = max_val
	var sync_val := [Callable()]
	var num_le := Uw2WorkbenchShell.make_num_input(max_val, 0, max_val, func(v: int) -> void:
		cur[0] = clampi(v, 0, max_val)
		slider.set_value_no_signal(cur[0])
	)
	sync_val[0] = func(v: int) -> void:
		cur[0] = clampi(v, 0, max_val)
		slider.set_value_no_signal(cur[0])
		(num_le.get_meta("set_num_val") as Callable).call(cur[0])
	slider.value_changed.connect(func(v: float) -> void: sync_val[0].call(int(v)))
	var quick := Uw2WorkbenchShell.make_stepper([
		{"label": "清空", "on_click": func() -> void: sync_val[0].call(0)},
		{"label": "最大", "on_click": func() -> void: sync_val[0].call(max_val)},
	])
	var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 10); arow.alignment = BoxContainer.ALIGNMENT_END
	var cancel_b := Button.new(); cancel_b.text = "取消"; Uw2WorkbenchShell.style_btn(cancel_b)
	cancel_b.pressed.connect(func() -> void: finish.call(0))
	var ok_b := Button.new(); ok_b.text = "确定"; Uw2WorkbenchShell.style_btn(ok_b, true)
	ok_b.pressed.connect(func() -> void: finish.call(int(cur[0])))
	num_le.text_submitted.connect(func(_t: String) -> void: finish.call(int(cur[0])))
	arow.add_child(cancel_b); arow.add_child(ok_b)
	dlg.body_vbox.add_child(slider)
	dlg.body_vbox.add_child(num_le)
	dlg.body_vbox.add_child(quick)
	dlg.body_vbox.add_child(arow)

static func run_land(parent: Control, sea: Uw2SeaScene, on_panels: Callable) -> Uw2WorkbenchShell:
	var land := Uw2LandLogic.new(sea)
	var st := sea.st
	var is_disc := land.has_unfound_discovery()
	var nav_raw := Uw2MenuItems.get_menu(Uw2Flags.MenuId["SEA_NAV"])
	var title_s := Uw2TextUtil.clean_text(str(nav_raw[3])).replace(" ", "") if nav_raw.size() > 3 else ""
	if title_s.is_empty(): title_s = "登陆"

	var labels := _menu_labels(is_disc)
	var depart_lbl := labels[3] if is_disc else labels[0]
	var repair_lbl := "" if is_disc else labels[1]
	var explore_lbl := labels[0] if is_disc else labels[2]
	var rest_lbl := labels[4] if is_disc else labels[3]
	var feast_lbl := labels[1] if is_disc else ""
	var raid_lbl := labels[2] if is_disc else ""

	var shell := Uw2WorkbenchShell.new(title_s, "md" if is_disc else "wide")
	shell.set_preferred_size(Vector2(shell._pref_modal_size.x, 460 if is_disc else 420))
	if is_disc:
		shell.set_banner_visible(false)
	parent.add_child(shell)
	var loc_pill := shell.add_header_pill("")
	var status_pill := shell.add_header_pill("")

	var state := {"tab": 0, "water_ready": false, "report": "", "report_warn": false, "confirm_text": "", "confirm_cb": Callable(), "pending_cb": Callable(), "pending_btn_label": ""}
	var redraw_box := [Callable()]
	shell.bind_cleanup(redraw_box)
	var finish_close := func() -> void:
		shell.close()
		if on_panels.is_valid(): on_panels.call()

	var has_inline := func() -> bool:
		return is_disc or (int(state["tab"]) == 0 and not bool(state["water_ready"]))

	var ask_confirm := func(txt: String, on_ok: Callable) -> void:
		if has_inline.call():
			state["confirm_text"] = txt
			state["confirm_cb"] = on_ok
			redraw_box[0].call()
		else:
			_open_stacked_confirm(parent, sea, land, txt, func(ok: bool) -> void:
				if ok and on_ok.is_valid():
					on_ok.call()
			)

	var do_depart_confirm := func() -> void:
		var msg_leave := sea.msgs.message_string(0x1A1)
		ask_confirm.call(msg_leave, func() -> void:
			sea.leave_land_for_map_travel()
			finish_close.call()
		)

	var consume_pending := func() -> bool:
		var pcb: Callable = state["pending_cb"]
		if not pcb.is_valid():
			return false
		state["pending_cb"] = Callable()
		state["pending_btn_label"] = ""
		pcb.call()
		return true

	shell.set_callbacks(
		func() -> void:
			if consume_pending.call():
				return
			do_depart_confirm.call(),
		func() -> bool:
			if not str(state["confirm_text"]).is_empty():
				state["confirm_text"] = ""; state["confirm_cb"] = Callable(); redraw_box[0].call()
				return true
			if consume_pending.call():
				return true
			do_depart_confirm.call()
			return true
	)

	var rest_btn := Button.new(); rest_btn.text = rest_lbl; Uw2WorkbenchShell.style_btn(rest_btn)
	rest_btn.pressed.connect(func() -> void:
		var g := st.globals()
		g["seaFlags2"] = (int(g.get("seaFlags2", 0)) & ~(Uw2Flags.SeaFlag2["AUTO_MASK"] | Uw2Flags.SeaFlag2["LANDED_MASK"])) | Uw2Flags.SeaFlag2["STOPPED"] | (Uw2Flags.SeaFlag2["LANDED_DISCOVERY"] if is_disc else (Uw2Flags.SeaFlag2["LANDED_COAST"] if sea.land_flag != 0 else Uw2Flags.SeaFlag2["LANDED_SHORE"]))
		finish_close.call()
	)
	var dep_btn := Button.new(); dep_btn.text = depart_lbl; Uw2WorkbenchShell.style_btn(dep_btn, true)
	dep_btn.pressed.connect(func() -> void: do_depart_confirm.call())
	shell.footer_right.add_child(rest_btn)
	shell.footer_right.add_child(dep_btn)

	var redraw := func() -> void:
		if land.must_leave():
			finish_close.call()
			return
		var ov := land.overview()
		Uw2WorkbenchShell.set_header_pill(loc_pill, str(ov["name"]))
		if is_disc:
			Uw2WorkbenchShell.set_header_pill(status_pill, str(ov["discovery"]), "ok" if bool(ov["discovered"]) else "")
		else:
			status_pill.visible = not bool(has_inline.call())
			if status_pill.visible:
				@warning_ignore("integer_division")
				var wb := int(int(ov["water"]) / 10)
				@warning_ignore("integer_division")
				var fb := int(int(ov["food"]) / 10)
				Uw2WorkbenchShell.set_header_pill(status_pill, "水 %d  粮 %d  资材 %d" % [wb, fb, int(ov["material"])])
			shell.set_tabs([
				{"label": explore_lbl, "active": int(state["tab"]) == 0, "on_click": func() -> void: state["tab"] = 0; redraw_box[0].call()},
				{"label": repair_lbl, "active": int(state["tab"]) == 1, "on_click": func() -> void: state["tab"] = 1; redraw_box[0].call()},
			])
		shell.clear_body()

		var inline_now: bool = bool(has_inline.call())
		var pending_now: bool = (state["pending_cb"] as Callable).is_valid()
		rest_btn.disabled = pending_now
		dep_btn.disabled = pending_now
		shell.set_preferred_size(Vector2(shell._pref_modal_size.x, (460 if is_disc else 420) if inline_now else 560))
		shell.set_toast("" if inline_now else str(state["report"]), true)

		if inline_now:
			var split := Uw2WorkbenchShell.make_split(0.45)
			var left_ab := Uw2WorkbenchShell.make_action_box(6); left_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var lb: VBoxContainer = left_ab["box"]
			if is_disc:
				var dd: Dictionary = ov.get("discoveryDetails", {})
				if not dd.is_empty():
					var dhead := HBoxContainer.new(); dhead.add_theme_constant_override("separation", 10); dhead.alignment = BoxContainer.ALIGNMENT_BEGIN
					var img_url := str(dd.get("imageUrl", ""))
					if not img_url.is_empty() and sea.buildings.art != null:
						var dtex := sea.buildings.art.get_texture(img_url)
						if dtex != null:
							var df := Uw2Theme.make_framed_image(dtex, Vector2(64, 64), 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_MID, TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
							dhead.add_child(df["frame"])
					var dmeta := VBoxContainer.new(); dmeta.add_theme_constant_override("separation", 3); dmeta.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					var dt := Label.new(); dt.text = str(dd.get("title", "")); dt.add_theme_font_override("font", Uw2Theme.build_font(true)); dt.add_theme_font_size_override("font_size", 15)
					var ds := Label.new(); ds.text = "%s · %s" % [str(dd.get("category", "")), str(dd.get("importance", ""))]
					ds.add_theme_font_size_override("font_size", 12); ds.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
					dmeta.add_child(dt); dmeta.add_child(ds); dhead.add_child(dmeta)
					lb.add_child(dhead)
					var ddesc := str(dd.get("description", ""))
					if not ddesc.is_empty():
						var dl := Label.new(); dl.text = ddesc; dl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
						dl.add_theme_font_size_override("font_size", 12); dl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
						lb.add_child(dl)
					lb.add_child(Uw2WorkbenchShell.make_dashed_divider())
				else:
					var lh := Label.new(); lh.text = "现场情报"
					lh.add_theme_font_size_override("font_size", 12); lh.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
					lb.add_child(lh)
					lb.add_child(Uw2WorkbenchShell.make_kv_row("地点", str(ov["location"])))
				lb.add_child(Uw2WorkbenchShell.make_kv_row("友好度", str(int(ov["guides"]))))
			else:
				var lh := Label.new(); lh.text = "舰队与补给"
				lh.add_theme_font_size_override("font_size", 12); lh.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
				lb.add_child(lh)
				lb.add_child(Uw2WorkbenchShell.make_kv_row("地点", str(ov["location"])))
			@warning_ignore("integer_division")
			lb.add_child(Uw2WorkbenchShell.make_kv_row("粮食", str(int(int(ov["food"]) / 10))))
			@warning_ignore("integer_division")
			lb.add_child(Uw2WorkbenchShell.make_kv_row("水", str(int(int(ov["water"]) / 10))))
			lb.add_child(Uw2WorkbenchShell.make_kv_row("资材", str(int(ov["material"]))))
			lb.add_child(Uw2WorkbenchShell.make_kv_row("舰队", "%d 艘  水手 %d" % [int(ov["ships"]), int(ov["crew"])]))
			if not is_disc:
				var slots := land.ship_slots()
				if not slots.is_empty():
					lb.add_child(Uw2WorkbenchShell.make_dashed_divider())
					var s_sc := ScrollContainer.new()
					s_sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
					s_sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
					s_sc.custom_minimum_size.y = float(mini(slots.size(), 3)) * 26.0
					var s_pad := MarginContainer.new()
					s_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					s_pad.add_theme_constant_override("margin_right", 10)
					var s_vb := VBoxContainer.new()
					s_vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					s_vb.add_theme_constant_override("separation", 3)
					for sl in slots:
						var sv := Uw2WorldHelpers.hero_ship_slot(st, sl); var cs := st.crew_slot(sl)
						var sh := st.ship(int(sv.get("ship", 0)))
						var free_c := maxi(0, int(sh.get("maxCargo", 0)) - sea.buildings.cargo_used(sl))
						@warning_ignore("integer_division")
						var sw := int(int(cs.get("water", 0)) / 10)
						s_vb.add_child(Uw2WorkbenchShell.make_kv_row(Uw2TextUtil.clean_text(str(sh.get("name", ""))), "水 %d  余舱 %d" % [sw, free_c]))
					s_pad.add_child(s_vb)
					s_sc.add_child(s_pad)
					lb.add_child(s_sc)

			var compact_land := Uw2WorkbenchShell.is_compact_viewport(shell)
			var right_ab := Uw2WorkbenchShell.make_action_box(6 if compact_land else 12); right_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var rb: VBoxContainer = right_ab["box"]
			var sp := land.speaker_info()
			var shead := HBoxContainer.new(); shead.add_theme_constant_override("separation", 10); shead.alignment = BoxContainer.ALIGNMENT_BEGIN
			shead.add_child(Uw2WorkbenchShell.make_person_portrait(sea.buildings.art, st, int(sp["personId"]), 40 if compact_land else 48, 50 if compact_land else 60))
			var svb := VBoxContainer.new(); svb.add_theme_constant_override("separation", 4); svb.alignment = BoxContainer.ALIGNMENT_CENTER
			var spn := Label.new(); spn.text = str(sp["name"]); spn.add_theme_font_override("font", Uw2Theme.build_font(true)); spn.add_theme_font_size_override("font_size", 15)
			var rpill := Uw2WorkbenchShell.make_pill(str(sp["roleLabel"])); rpill.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
			svb.add_child(spn); svb.add_child(rpill)
			shead.add_child(svb); rb.add_child(shead)

			var is_conf := not str(state["confirm_text"]).is_empty()
			var sp_txt := str(state["confirm_text"]) if is_conf else str(state["report"])
			var sp_box := Uw2WorkbenchShell.make_speech_box(sp_txt, is_conf or bool(state["report_warn"]))
			sp_box.custom_minimum_size = Vector2(0, 44 if compact_land else 88)
			if sp_txt.is_empty():
				sp_box.theme_type_variation = &"ActionBoxCompact"
			rb.add_child(sp_box)

			var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 8)
			if is_conf:
				var ccb: Callable = state["confirm_cb"]
				var no_b := Button.new(); no_b.text = "否"; Uw2WorkbenchShell.style_btn(no_b)
				no_b.pressed.connect(func() -> void:
					state["confirm_text"] = ""; state["confirm_cb"] = Callable(); redraw_box[0].call()
				)
				var yes_b := Button.new(); yes_b.text = "是"; Uw2WorkbenchShell.style_btn(yes_b, true)
				yes_b.pressed.connect(func() -> void:
					state["confirm_text"] = ""; state["confirm_cb"] = Callable()
					if ccb.is_valid(): ccb.call()
				)
				arow.add_child(no_b); arow.add_child(yes_b)
			elif pending_now:
				var cont_b := Button.new()
				var p_lbl := str(state["pending_btn_label"])
				cont_b.text = p_lbl if not p_lbl.is_empty() else "继续"
				Uw2WorkbenchShell.style_btn(cont_b, true)
				cont_b.pressed.connect(func() -> void: consume_pending.call())
				arow.add_child(cont_b)
				cont_b.grab_focus()
			elif is_disc:
				var b_inv := Button.new(); b_inv.text = explore_lbl; Uw2WorkbenchShell.style_btn(b_inv, not bool(ov["discovered"]))
				b_inv.pressed.connect(func() -> void:
					var res := land.investigate()
					state["report"] = str(res.get("text", ""))
					state["report_warn"] = false
					redraw_box[0].call()
				)
				var b_fst := Button.new(); b_fst.text = feast_lbl; Uw2WorkbenchShell.style_btn(b_fst)
				b_fst.pressed.connect(func() -> void:
					ask_confirm.call(sea.msgs.message_string(0x1B1), func() -> void:
						state["report"] = land.feast_guides_confirmed()
						state["report_warn"] = false
						redraw_box[0].call()
					)
				)
				var b_rad := Button.new(); b_rad.text = raid_lbl; Uw2WorkbenchShell.style_btn(b_rad)
				b_rad.pressed.connect(func() -> void:
					ask_confirm.call(sea.msgs.message_string(0x1B4), func() -> void:
						var res := land.hunt_confirmed()
						state["report"] = str(res.get("text", ""))
						state["report_warn"] = bool(res.get("counterattack", false))
						var f_barrels := int(res.get("food_barrels", 0))
						if land.must_leave():
							finish_close.call()
							return
						if f_barrels > 0:
							state["pending_btn_label"] = "继续"
							state["pending_cb"] = func() -> void:
								var lg: Array = [Uw2Flags.Supply["FOOD"], null, null, null, null, null, null, null, null]
								var la: Array = [f_barrels, 0, 0, 0, 0, 0, 0, 0, 0]
								Uw2ShipyardParts.run_leftovers(parent, sea.buildings, lg, la, func() -> void:
									sea.sea_panel()
									redraw_box[0].call()
								)
						redraw_box[0].call()
					)
				)
				arow.add_child(b_inv); arow.add_child(b_fst); arow.add_child(b_rad)
			else:
				var b_srch := Button.new(); b_srch.text = explore_lbl; Uw2WorkbenchShell.style_btn(b_srch, true)
				b_srch.pressed.connect(func() -> void:
					var res := land.search(false)
					if bool(res.get("confirm_desert", false)):
						ask_confirm.call(str(res.get("text", "")), func() -> void:
							var r2 := land.search(true)
							if bool(r2.get("show_water", false)):
								state["water_ready"] = true; state["report"] = ""
							else:
								state["report"] = str(r2.get("text", ""))
							redraw_box[0].call()
						)
						return
					if bool(res.get("show_water", false)):
						state["water_ready"] = true; state["report"] = ""
					else:
						state["report"] = str(res.get("text", ""))
					redraw_box[0].call()
				)
				arow.add_child(b_srch)
			rb.add_child(arow)
			split.add_child(left_ab["panel"]); split.add_child(right_ab["panel"])
			shell.body_vbox.add_child(split)
		elif int(state["tab"]) == 0:
			Uw2SeaModal.mount_land_water(shell.body_vbox, sea, func(tot: int) -> void:
				state["report"] = "+%d 桶" % tot
				redraw_box[0].call()
			)
		else:
			var mat := int(ov["material"])
			if mat <= 0:
				var no_m := sea.msgs.message_string(0x1A3)
				shell.body_vbox.add_child(Uw2WorkbenchShell.make_speech_box(no_m if not no_m.is_empty() else "没有资材。"))
			var sc := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc["list"]
			(sc["scroll"] as ScrollContainer).custom_minimum_size.y = 320
			for sh_v in land.repair_ships():
				var sh_d: Dictionary = sh_v
				var s_idx := int(sh_d["slot"])
				var ab := Uw2WorkbenchShell.make_action_box(6); var bx: VBoxContainer = ab["box"]
				var nm_s := str(sh_d["name"])
				var tl := Label.new(); tl.text = nm_s if not nm_s.is_empty() else ("船只 %d" % (s_idx + 1))
				tl.add_theme_font_override("font", Uw2Theme.build_font(true))
				tl.add_theme_font_size_override("font_size", 13); tl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
				bx.add_child(tl)
				var rows_a: Array = sh_d["rows"]
				for ri in range(rows_a.size()):
					var r_d: Dictionary = rows_a[ri]
					var r_idx := ri
					var cur_v := int(r_d["cur"]); var mx_v := int(r_d["max"])
					var rbtn := Uw2WorkbenchShell.make_row_card(false, func() -> void:
						var chk := land.repair_max_for(s_idx, r_idx)
						if not bool(chk.get("ok", false)):
							state["report"] = str(chk.get("text", ""))
							redraw_box[0].call()
							return
						_open_repair_amount_modal(parent, repair_lbl, str(chk.get("prompt", "")), int(chk.get("max", 1)), func(amt: int) -> void:
							if amt > 0 and land.repair_do(s_idx, r_idx, amt):
								state["report"] = ""
							redraw_box[0].call()
						)
					)
					rbtn.disabled = mat <= 0 or cur_v >= mx_v
					Uw2WorkbenchShell.fill_row_card_lr(rbtn, str(r_d["label"]), "%d / %d" % [cur_v, mx_v])
					bx.add_child(rbtn)
				lst.add_child(ab["panel"])
			shell.body_vbox.add_child(sc["scroll"])

	redraw_box[0] = func() -> void: redraw.call()
	redraw.call()
	return shell
