class_name Uw2BankUI
extends RefCounted
## Bank UI

static func run_bank(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 银行" % port_name, "wide", b.building_art_url(8))
	var money_pill := shell.add_header_pill("")
	var init_greet := b.cap_msg(0x61) if b.port_id == Uw2Flags.VENICE_PORT_ID else b.cap_msg(0x62, [str(st.port(b.port_id).get("name", ""))])
	var tabs := ["存款", "提款", "贷款", "还款"]
	var state := {"tab": 0, "amt": 0, "notice": init_greet}

	var get_limit := func(t: int) -> Dictionary:
		var bal := b.bank_bal()
		var g := st.globals()
		var bq := int(g.get("bankQuotient", 0)); var br := int(g.get("bankRem", 0))
		var rank := int(st.get_hero_data().get("rank", 0))
		if t == 0:
			if b.money <= 1000: return {"max": 0, "block": b.cap_msg(0x64)}
			if bal >= 1000000: return {"max": 0, "block": b.cap_msg(0x65)}
			if bal < 0: return {"max": 0, "block": b.cap_msg(0x66)}
			return {"max": Uw2Economy.calc_deposit_limit(bq, br, b.money), "block": ""}
		elif t == 1:
			if bal <= 0: return {"max": 0, "block": b.cap_msg(0x68)}
			var room := Uw2Flags.MAX_CASH - b.money
			if room <= 0: return {"max": 0, "block": b.cap_msg(0x6B)}
			return {"max": mini(bal, room), "block": ""}
		elif t == 2:
			if bal > 0: return {"max": 0, "block": b.cap_msg(0x6F)}
			if not Uw2Economy.can_take_loan(rank, bq, br): return {"max": 0, "block": b.cap_msg(0x71)}
			var room := Uw2Flags.MAX_CASH - b.money
			if room <= 0: return {"max": 0, "block": "持有现金已达上限，不能再贷款。"}
			return {"max": mini(room, Uw2Economy.calc_loan_limit(rank, bal)), "block": ""}
		if bal >= 0: return {"max": 0, "block": b.cap_msg(0x76)}
		return {"max": mini(-bal, b.money), "block": ""}

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["notice"]), true)
		var tab_specs := []
		for i in range(tabs.size()):
			var idx := i
			tab_specs.append({"label": tabs[i], "active": int(state["tab"]) == i, "on_click": func() -> void: state["tab"] = idx; state["amt"] = 0; render_fn[0].call()})
		shell.set_tabs(tab_specs)
		shell.clear_body()

		var tab := int(state["tab"])
		var bal := b.bank_bal()
		var rank := int(st.get_hero_data().get("rank", 0))
		var split := Uw2WorkbenchShell.make_split(0.45)
		var lp := Uw2WorkbenchShell.make_pane("账户概览", 0.45)
		var info_box := Uw2WorkbenchShell.make_action_box(10)
		var mk_bank_row := func(k_txt: String, v_txt: String, v_col: Color) -> HBoxContainer:
			var hr := HBoxContainer.new()
			var kl := Label.new(); kl.text = k_txt; kl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			kl.add_theme_font_size_override("font_size", 14); kl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			var vl := Label.new(); vl.text = v_txt
			vl.add_theme_font_override("font", Uw2Theme.build_font(true))
			vl.add_theme_font_size_override("font_size", 14); vl.add_theme_color_override("font_color", v_col)
			hr.add_child(kl); hr.add_child(vl)
			return hr
		info_box["box"].add_child(mk_bank_row.call("持有现金", "%s 金币" % Uw2WorkbenchShell.fmt_num(b.money), Uw2Theme.INK_DARK))
		info_box["box"].add_child(mk_bank_row.call("当前借款" if bal < 0 else "当前存款", "%s 金币" % Uw2WorkbenchShell.fmt_num(absi(bal)), Uw2Theme.DANGER_RED if bal < 0 else Uw2Theme.SUCCESS_GREEN))
		info_box["box"].add_child(mk_bank_row.call("爵位信用额度", "%s 金币" % Uw2WorkbenchShell.fmt_num(rank * rank * 10000 + 1000), Uw2Theme.INK_DARK))
		lp["root"].add_child(info_box["panel"])

		var rp := Uw2WorkbenchShell.make_pane(tabs[tab], 0.55)
		var ab := Uw2WorkbenchShell.make_action_box(10)
		var box: VBoxContainer = ab["box"]
		var lim_d: Dictionary = get_limit.call(tab)
		var max_v := int(lim_d["max"])
		var block := str(lim_d["block"])
		if not block.is_empty():
			var bl_lbl := Label.new(); bl_lbl.text = block; bl_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			bl_lbl.add_theme_font_size_override("font_size", 14); bl_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			box.add_child(bl_lbl)
		else:
			state["amt"] = mini(int(state["amt"]), max_v)
			var prompt_id: int = [0x69, 0x6C, 0x73, 0x77][tab]
			var pr_lbl := Label.new(); pr_lbl.text = b.cap_msg(prompt_id, [max_v]); pr_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			pr_lbl.add_theme_font_size_override("font_size", 14); pr_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			box.add_child(pr_lbl)
			var sync_ref := [Callable()]
			var inp := Uw2WorkbenchShell.make_num_input(int(state["amt"]), 0, max_v, func(v: int) -> void:
				if sync_ref[0].is_valid(): sync_ref[0].call(v)
			)
			inp.editable = max_v > 0
			var sl := HSlider.new(); sl.min_value = 0; sl.max_value = maxi(1, max_v); sl.value = int(state["amt"]); sl.editable = max_v > 0
			var ok_btn := Button.new(); ok_btn.text = "确认" + tabs[tab]; ok_btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(ok_btn, true)
			var sync_v := func(v: int) -> void:
				var nv := clampi(v, 0, max_v)
				state["amt"] = nv
				var set_fn: Callable = inp.get_meta("set_num_val")
				if set_fn.is_valid(): set_fn.call(nv)
				sl.set_value_no_signal(nv)
				ok_btn.disabled = nv <= 0 or max_v <= 0
			sync_ref[0] = sync_v
			sl.value_changed.connect(func(v: float) -> void: sync_v.call(int(v)))
			var qrow := HFlowContainer.new(); qrow.add_theme_constant_override("h_separation", 8); qrow.add_theme_constant_override("v_separation", 6)
			for qs in [["清空", 0], ["+1,000", 1000], ["+10,000", 10000], ["全部", -1]]:
				var qb := Button.new(); qb.text = str(qs[0]); Uw2WorkbenchShell.style_btn(qb, false, false)
				var qd := int(qs[1])
				qb.pressed.connect(func() -> void:
					sync_v.call(0 if qd == 0 else (max_v if qd < 0 else (int(state["amt"]) + qd)))
				)
				qrow.add_child(qb)
			sync_v.call(int(state["amt"]))
			ok_btn.pressed.connect(func() -> void:
				var amt := int(state["amt"])
				if amt <= 0: return
				if tab == 0:
					b.bank_store(bal + amt, "normal"); b.money = b.money - amt; state["notice"] = b.cap_msg(0x6A, [amt])
				elif tab == 1:
					if b.money + amt > Uw2Flags.MAX_CASH: state["notice"] = b.cap_msg(0x6D); render_fn[0].call(); return
					b.bank_store(bal - amt, "normal"); b.money = b.money + amt; state["notice"] = b.cap_msg(0x6E, [amt])
				elif tab == 2:
					var l2: Dictionary = get_limit.call(2)
					if amt > int(l2["max"]): state["notice"] = str(l2["block"]) if not str(l2["block"]).is_empty() else "可借金额已变化，请重新确认。"; render_fn[0].call(); return
					b.bank_store(b.bank_bal() - amt, "loan"); b.money = b.money + amt; state["notice"] = b.cap_msg(0x74, [amt])
				else:
					b.bank_store(bal + amt, "repay"); b.money = b.money - amt; state["notice"] = b.cap_msg(0x78)
				state["amt"] = 0
				if on_panels.is_valid(): on_panels.call()
				render_fn[0].call()
			)
			box.add_child(inp); box.add_child(sl); box.add_child(qrow); box.add_child(ok_btn)
		rp["root"].add_child(ab["panel"])
		split.add_child(lp["root"]); split.add_child(rp["root"])
		shell.body_vbox.add_child(split)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

