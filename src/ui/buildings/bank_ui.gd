class_name Uw2BankUI
extends RefCounted
## Bank UI — 单页四合一工作台（存款 / 提款 / 贷款 / 还款 2×2 并列）

static func run_bank(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var art_url := b.building_art_url(8)
	var shell := Uw2WorkbenchShell.new("%s · 银行" % port_name, "wide", "")
	shell.set_banner_visible(false)
	var money_pill := shell.add_header_pill("")
	var init_greet := b.cap_msg(0x61) if b.port_id == Uw2Flags.VENICE_PORT_ID else b.cap_msg(0x62, [str(st.port(b.port_id).get("name", ""))])
	var ops := ["存款", "提款", "贷款", "还款"]
	var state := {
		"amts": [0, 0, 0, 0],
		"notice": init_greet,
	}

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
		shell.set_toast("", true)
		shell.clear_body()

		var bal := b.bank_bal()
		var rank := int(st.get_hero_data().get("rank", 0))
		var amts: Array = state["amts"]

		var compact_bk := Uw2WorkbenchShell.is_compact_viewport(shell)
		shell.body_vbox.add_theme_constant_override("separation", 6 if compact_bk else 10)
		# 1. 顶部引导卡（建筑插画 + 行员对白）
		shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(art_url, str(state["notice"])))

		var summary := GridContainer.new()
		Uw2WorkbenchShell.adapt_grid(summary, 3)
		summary.add_theme_constant_override("v_separation", 4 if compact_bk else 8)
		summary.add_theme_constant_override("h_separation", 6 if compact_bk else 12)
		var stats := [
			["持有现金", b.money, Uw2Theme.INK_DARK],
			["当前借款" if bal < 0 else "当前存款", absi(bal), Uw2Theme.DANGER_RED if bal < 0 else Uw2Theme.SUCCESS_GREEN],
			["爵位信用额度", Uw2Economy.calc_loan_limit(rank, 0), Uw2Theme.INK_DARK],
		]
		for stat in stats:
			if compact_bk:
				summary.add_child(Uw2WorkbenchShell.make_sup_mini_card(str(stat[0]), "%s 金币" % Uw2WorkbenchShell.fmt_num(stat[1]), stat[2]))
			else:
				var card := PanelContainer.new()
				card.theme_type_variation = &"AccountValue"
				card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				card.add_child(Uw2WorkbenchShell.make_kv_row(stat[0], "%s 金币" % Uw2WorkbenchShell.fmt_num(stat[1]), stat[2]))
				summary.add_child(card)
		shell.body_vbox.add_child(summary)

		var ops_grid := Uw2WorkbenchShell.make_panel_grid()
		if compact_bk:
			ops_grid.add_theme_constant_override("h_separation", 6)
			ops_grid.add_theme_constant_override("v_separation", 6)
		var balances := [b.money, bal, Uw2Economy.calc_loan_limit(rank, 0), -bal]
		for op_idx in range(4):
			var idx := op_idx
			var lim_d: Dictionary = get_limit.call(idx)
			var max_v := int(lim_d["max"])
			var block := str(lim_d["block"])
			var limit_text := ""
			if block.is_empty() and max_v < int(balances[idx]):
				limit_text = "0–%s 金币" % Uw2WorkbenchShell.fmt_num(max_v)
			var tp := Uw2WorkbenchShell.make_grid_panel(ops[idx], limit_text)
			if compact_bk:
				Uw2WorkbenchShell._set_panel_padding(tp["body_pad"], Vector2i(7, 5))
			var box: VBoxContainer = tp["box"]
			if compact_bk:
				box.add_theme_constant_override("separation", 4)
			if not block.is_empty():
				box.add_child(Uw2WorkbenchShell.make_prose_line(block, true))
			else:
				amts[idx] = mini(int(amts[idx]), max_v)
				var quick := [["清空", 0], ["+1,000", 1000], ["+10,000", 10000], ["全部", max_v]]
				box.add_child(Uw2WorkbenchShell.make_amount_control(amts[idx], max_v, quick, func(n: int) -> void: amts[idx] = n, true))
				var ok_btn := Uw2WorkbenchShell.make_action_button(ops[idx], true, compact_bk)
				Uw2WorkbenchShell.add_action_bar(tp, [ok_btn], true)
				ok_btn.pressed.connect(func() -> void:
					var amt := int(amts[idx])
					if amt <= 0: return
					var cur_bal := b.bank_bal()
					if idx == 0:
						b.bank_store(cur_bal + amt, "normal"); b.money = b.money - amt; state["notice"] = b.cap_msg(0x6A, [amt])
					elif idx == 1:
						if b.money + amt > Uw2Flags.MAX_CASH: state["notice"] = b.cap_msg(0x6D); render_fn[0].call(); return
						b.bank_store(cur_bal - amt, "normal"); b.money = b.money + amt; state["notice"] = b.cap_msg(0x6E, [amt])
					elif idx == 2:
						var l2: Dictionary = get_limit.call(2)
						if amt > int(l2["max"]): state["notice"] = str(l2["block"]) if not str(l2["block"]).is_empty() else "可借金额已变化，请重新确认。"; render_fn[0].call(); return
						b.bank_store(cur_bal - amt, "loan"); b.money = b.money + amt; state["notice"] = b.cap_msg(0x74, [amt])
					else:
						b.bank_store(cur_bal + amt, "repay"); b.money = b.money - amt; state["notice"] = b.cap_msg(0x78)
					amts[idx] = 0
					if on_panels.is_valid(): on_panels.call()
					render_fn[0].call()
				)

			ops_grid.add_child(tp["panel"])

		shell.body_vbox.add_child(ops_grid)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell
