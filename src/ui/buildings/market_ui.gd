class_name Uw2MarketUI
extends RefCounted
## Market UI

static func _make_step_dock(label: String, max_qty: int, init_qty: int, action_label: String, fmt_fn: Callable, on_commit: Callable, on_qty_changed: Callable, disabled_action: bool = false) -> Control:
	var box_info := Uw2WorkbenchShell.make_action_box(8)
	var box: VBoxContainer = box_info["box"]
	var cur := [clampi(init_qty, 0, max_qty)]
	if on_qty_changed.is_valid():
		on_qty_changed.call(cur[0])

	var head := HBoxContainer.new()
	var l_lbl := Label.new()
	l_lbl.text = label
	l_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	l_lbl.add_theme_font_size_override("font_size", 14)
	l_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var r_lbl := Label.new()
	r_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	r_lbl.add_theme_font_size_override("font_size", 14)
	r_lbl.add_theme_color_override("font_color", Uw2Theme.SUCCESS_GREEN if action_label == "卖出" else Uw2Theme.INK_DARK)
	head.add_child(l_lbl)
	head.add_child(r_lbl)
	box.add_child(head)

	var sl := HSlider.new()
	sl.min_value = 0; sl.max_value = maxi(1, max_qty); sl.value = cur[0]; sl.editable = max_qty > 0
	box.add_child(sl)

	var step_row := HBoxContainer.new()
	step_row.add_theme_constant_override("separation", 8)
	step_row.alignment = BoxContainer.ALIGNMENT_CENTER
	var act_btn := Button.new()
	act_btn.text = action_label
	Uw2WorkbenchShell.style_btn(act_btn, true)
	var seg_btns: Array[Button] = []

	var sync := func(n: int) -> void:
		cur[0] = clampi(n, 0, max_qty)
		if on_qty_changed.is_valid():
			on_qty_changed.call(cur[0])
		sl.set_value_no_signal(cur[0])
		r_lbl.text = str(fmt_fn.call(cur[0]))
		act_btn.disabled = cur[0] <= 0 or disabled_action
		if seg_btns.size() >= 5:
			var empty := max_qty <= 0
			seg_btns[0].disabled = empty or cur[0] <= 0
			seg_btns[1].disabled = empty or cur[0] <= 0
			seg_btns[2].disabled = empty or cur[0] >= max_qty
			seg_btns[3].disabled = empty or cur[0] >= max_qty
			seg_btns[4].disabled = empty or cur[0] >= max_qty

	var st_minus := Uw2WorkbenchShell.make_stepper([
		{"label": "-10", "on_click": func() -> void: sync.call(cur[0] - 10)},
		{"label": "-1", "on_click": func() -> void: sync.call(cur[0] - 1)},
	])
	var st_plus := Uw2WorkbenchShell.make_stepper([
		{"label": "+1", "on_click": func() -> void: sync.call(cur[0] + 1)},
		{"label": "+10", "on_click": func() -> void: sync.call(cur[0] + 10)},
		{"label": "MAX", "on_click": func() -> void: sync.call(max_qty)},
	])
	for b_m in st_minus.get_meta("step_buttons"):
		seg_btns.append(b_m as Button)
	for b_p in st_plus.get_meta("step_buttons"):
		seg_btns.append(b_p as Button)
	step_row.add_child(st_minus)
	step_row.add_child(st_plus)

	var sp := Control.new()
	sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	step_row.add_child(sp)
	step_row.add_child(act_btn)
	box.add_child(step_row)

	sl.value_changed.connect(func(v: float) -> void: sync.call(int(v)))
	act_btn.pressed.connect(func() -> void:
		if cur[0] > 0 and not disabled_action and on_commit.is_valid():
			on_commit.call(cur[0])
	)
	sync.call(cur[0])
	return box_info["panel"]

static func _collect_market_ships(st: Uw2GameState, b: Uw2BuildingsLogic) -> Array:
	var ships := []
	for slot in b.fleet_slots():
		var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
		var ship := st.ship(int(sv.get("ship", 0)))
		var max_c := int(ship.get("maxCargo", 0))
		var used := b.cargo_used(slot)
		var cs := st.crew_slot(slot)
		var cargo_list := []
		var seen := {}
		var cg: Array = cs.get("cargoGoods", [])
		for j in range(Uw2Flags.CARGO_SLOTS):
			if j >= cg.size() or cg[j] == null: continue
			var g := int(cg[j])
			if g >= 46 or seen.has(g): continue
			seen[g] = true
			cargo_list.append({
				"g": g, "name": b.goods_name(g),
				"amt": int(Uw2CommodityCargo.inspect_commodity(cs, g)["quantity"]),
				"sellPrice": b.market_sell_price(g),
			})
		ships.append({"slot": slot, "name": Uw2TextUtil.clean_text(str(ship.get("name", ""))), "used": used, "max": max_c, "free": maxi(0, max_c - used), "cargo": cargo_list})
	return ships

static func run_market(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 交易所" % port_name, "wide", b.building_art_url(0))
	var tax_pill := shell.add_header_pill("")
	var money_pill := shell.add_header_pill("")
	var hero := st.hero_person()
	var fam_ok := int(st.get_hero_data().get("tradeFame", 0)) >= 1000
	var init_msg := "%s %s" % [b.cap_msg(1 if fam_ok else 0, [str(hero.get("givenName", "")), str(hero.get("familyName", ""))]), b.cap_msg(0x2FA if b.market_licensed() else 0x2FB)]
	var state := {
		"tab": 0, "sel_good": 0, "sel_ship": 0, "sel_cargo": 0, "sel_cat": 0,
		"cargo_sel_by_ship": {}, "qty": 0, "invest_amt": 1000, "invest_reply": "",
		"haggle_open": false, "haggle_offer": 0, "agreed_code": -1, "agreed_price": 0,
		"toast": init_msg.strip_edges(),
	}
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	var ctx := {"st": st, "b": b, "hero": hero, "shell": shell, "state": state, "on_panels": on_panels, "render_ref": render_fn}

	render_fn[0] = func() -> void:
		var money := b.money
		var lic := b.market_licensed()
		Uw2WorkbenchShell.set_header_pill(tax_pill, "已免税" if lic else "购入税 20%", "gold" if lic else "")
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(money))
		shell.set_toast(str(state["toast"]), true)

		var goods := b.market_buy_goods()
		var ships := _collect_market_ships(st, b)
		if int(state["sel_good"]) >= goods.size(): state["sel_good"] = maxi(0, goods.size() - 1)
		if int(state["sel_ship"]) >= ships.size(): state["sel_ship"] = maxi(0, ships.size() - 1)

		var tabs := ["买进", "卖出", "投资", "物价"]
		var tab_specs := []
		for i in range(tabs.size()):
			var idx := i
			tab_specs.append({
				"label": tabs[i], "active": int(state["tab"]) == i,
				"disabled": (i == 0 or i == 1) and ships.is_empty(),
				"on_click": func() -> void:
					state["tab"] = idx; state["qty"] = 0
					state["sel_cargo"] = int(state["cargo_sel_by_ship"].get(int(state["sel_ship"]), 0))
					state["haggle_open"] = false; state["agreed_code"] = -1
					render_fn[0].call()
			})
		shell.set_tabs(tab_specs)
		shell.clear_body()

		match int(state["tab"]):
			0: _render_buy_tab(ctx, goods, ships, money)
			1: _render_sell_tab(ctx, ships, money)
			2: _render_invest_tab(ctx, money)
			_: _render_prices_tab(ctx)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func _render_buy_tab(ctx: Dictionary, goods: Array, ships: Array, money: int) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var hero: Dictionary = ctx["hero"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]

	var split := Uw2WorkbenchShell.make_split(0.45)
	var lp := Uw2WorkbenchShell.make_pane("商品名", 0.45, "价格 · 行情")
	var gl := Uw2WorkbenchShell.make_list_scroll()
	for i in range(goods.size()):
		var g: Dictionary = goods[i]
		var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_good"]), func() -> void:
			state["sel_good"] = idx; state["qty"] = 0; state["haggle_open"] = false; state["agreed_code"] = -1
			on_render.call()
		)
		Uw2WorkbenchShell.fill_row_card_lr(btn, str(g["name"]), "%d (%d%%)" % [int(g["price"]), int(g["idx"])], Uw2Theme.DIALOG_SPEAKER if bool(g["isSpec"]) else Uw2Theme.INK_DARK)
		gl["list"].add_child(btn)
	lp["root"].add_child(gl["scroll"])

	var rp := Uw2WorkbenchShell.make_pane("装载舰船", 0.55)
	var sl := Uw2WorkbenchShell.make_list_scroll()
	for i in range(ships.size()):
		var s: Dictionary = ships[i]
		var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_ship"]), func() -> void:
			state["sel_ship"] = idx; state["qty"] = 0; on_render.call()
		)
		var hb := HBoxContainer.new()
		hb.set_anchors_preset(Control.PRESET_FULL_RECT)
		hb.offset_left = 12; hb.offset_right = -12
		hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		hb.add_theme_constant_override("separation", 10)
		var nm := Uw2Theme.make_label(str(s["name"]), 14, true, Uw2Theme.INK_DARK)
		nm.custom_minimum_size = Vector2(110, 0); nm.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var ratio := float(s["used"]) / float(maxi(1, int(s["max"])))
		var bar := Uw2WorkbenchShell.make_bar(ratio, "red" if ratio > 0.85 else "green", 8)
		bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL; bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var cap_l := Uw2Theme.make_label("%d/%d" % [int(s["used"]), int(s["max"])], 12, true, Uw2Theme.INK_DARK)
		cap_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		hb.add_child(nm); hb.add_child(bar); hb.add_child(cap_l)
		btn.text = ""; btn.custom_minimum_size = Vector2(0, 40); btn.add_child(hb)
		sl["list"].add_child(btn)
	var ship_sc: ScrollContainer = sl["scroll"]
	ship_sc.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	ship_sc.custom_minimum_size.y = minf(float(maxi(1, ships.size())) * 46.0, 210.0)
	rp["root"].add_child(ship_sc)

	var sel_good: Dictionary = goods[int(state["sel_good"])] if not goods.is_empty() else {}
	var sel_ship: Dictionary = ships[int(state["sel_ship"])] if not ships.is_empty() else {}
	if int(state["agreed_code"]) >= 0 and (sel_good.is_empty() or int(state["agreed_code"]) != int(sel_good["code"])):
		state["agreed_code"] = -1
	var unit_price: int = int(state["agreed_price"]) if int(state["agreed_code"]) >= 0 else int(sel_good.get("price", 0))
	var max_qty := 0
	if not sel_good.is_empty() and not sel_ship.is_empty() and unit_price > 0:
		var cs := st.crew_slot(int(sel_ship["slot"]))
		var insp := Uw2CommodityCargo.inspect_commodity(cs, int(sel_good["code"]))
		if not (insp["matches"] as Array).is_empty() or int(insp["empty"]) >= 0:
			@warning_ignore("integer_division")
			max_qty = maxi(0, mini(int(sel_ship["free"]), int(money / unit_price)))
	var q := mini(int(state["qty"]), max_qty)
	if q == 0 and max_qty > 0: q = mini(10, max_qty)
	state["qty"] = q

	if not sel_good.is_empty() and int(sel_good["price"]) > 1 and int(state["agreed_code"]) < 0:
		_mount_market_haggle(rp["root"], st, b, hero, sel_good, state, on_render)

	var dock := _make_step_dock(
		"%s → %s" % [str(sel_good.get("name", "")), str(sel_ship.get("name", ""))] if not sel_good.is_empty() and not sel_ship.is_empty() else "",
		max_qty, int(state["qty"]), "买进",
		func(n: int) -> String: return "%d / %d (%d)" % [n, max_qty, n * unit_price],
		func(cq: int) -> void:
			if sel_good.is_empty() or sel_ship.is_empty(): return
			if b.market_execute_buy(int(sel_ship["slot"]), int(sel_good["code"]), cq, unit_price):
				if on_panels.is_valid(): on_panels.call()
				state["toast"] = "%s ×%d → %s" % [str(sel_good["name"]), cq, str(sel_ship["name"])]
				state["qty"] = 0; state["agreed_code"] = -1; state["haggle_open"] = false
			on_render.call(),
		func(v: int) -> void: state["qty"] = v,
		sel_good.is_empty() or sel_ship.is_empty(),
	)
	rp["root"].add_child(dock)
	split.add_child(lp["root"]); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)

static func _mount_market_haggle(parent_box: VBoxContainer, st: Uw2GameState, b: Uw2BuildingsLogic, hero: Dictionary, sel_good: Dictionary, state: Dictionary, on_render: Callable) -> void:
	var port_owner := int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	var hero_nat := int(hero.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	var bonus := int(st.get_hero_data().get("rank", 0)) if port_owner == hero_nat else 0
	var bounds := Uw2Economy.calc_haggle_bounds(int(sel_good["price"]), bonus)
	var lo := int(bounds["lo"]); var mid := int(bounds["mid"])
	var h_box := Uw2WorkbenchShell.make_action_box(6)
	var h_row := HBoxContainer.new()
	h_row.add_theme_constant_override("separation", 8)
	if not bool(state["haggle_open"]):
		var ask_l := Uw2Theme.make_label(b.cap_msg(0x96, [b.goods_name(int(sel_good["code"])), int(sel_good["price"])]).replace("\n", " "), 13, true, Uw2Theme.INK_DARK)
		ask_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL; ask_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		var h_btn := Button.new(); h_btn.text = "议价"; Uw2WorkbenchShell.style_btn(h_btn, false, true)
		h_btn.pressed.connect(func() -> void: state["haggle_open"] = true; state["haggle_offer"] = maxi(1, lo); on_render.call())
		h_row.add_child(ask_l); h_row.add_child(h_btn)
	else:
		if int(state["haggle_offer"]) < 1 or int(state["haggle_offer"]) >= int(sel_good["price"]):
			state["haggle_offer"] = maxi(1, lo)
		var hsl := HSlider.new(); hsl.min_value = 1; hsl.max_value = int(sel_good["price"]) - 1; hsl.value = int(state["haggle_offer"])
		hsl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var hv := Label.new(); hv.text = str(int(state["haggle_offer"])); hv.custom_minimum_size = Vector2(52, 0)
		hsl.value_changed.connect(func(v: float) -> void: state["haggle_offer"] = int(v); hv.text = str(int(v)))
		var bid_btn := Button.new(); bid_btn.text = "出价"; Uw2WorkbenchShell.style_btn(bid_btn, true, true)
		bid_btn.pressed.connect(func() -> void:
			var offer := int(state["haggle_offer"])
			if offer >= mid:
				state["agreed_code"] = int(sel_good["code"]); state["agreed_price"] = offer
				state["haggle_open"] = false; state["toast"] = b.cap_msg(0x0A); on_render.call(); return
			var acc := b.role_member(4)
			var h_sk := int(hero.get("skills", 0))
			var auto_cut := (h_sk & Uw2Flags.SkillFlag["NEGOTIATE"]) != 0 or (acc >= 0 and (int(st.person(acc).get("skills", 0)) & Uw2Flags.SkillFlag["ACCOUNTING"]) != 0)
			if auto_cut:
				state["agreed_code"] = int(sel_good["code"]); state["agreed_price"] = lo
				state["haggle_open"] = false; state["toast"] = "%s %s" % [b.cap_msg(0x353, [lo]), b.cap_msg(0x354, [lo])]; on_render.call(); return
			if ((mid - lo) & 0xFFFE) == 0:
				state["toast"] = b.cap_msg(0x0B); on_render.call(); return
			state["toast"] = b.cap_msg(0x0C, [maxi(lo, int(sel_good["price"]) - ((mid - lo) >> 1))])
			on_render.call()
		)
		h_row.add_child(hsl); h_row.add_child(hv); h_row.add_child(bid_btn)
	h_box["box"].add_child(h_row)
	parent_box.add_child(h_box["panel"])

static func _render_sell_tab(ctx: Dictionary, ships: Array, money: int) -> void:
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]

	var split := Uw2WorkbenchShell.make_split(0.32)
	var lp := Uw2WorkbenchShell.make_pane("选择舰船", 0.34)
	var sl := Uw2WorkbenchShell.make_list_scroll()
	for i in range(ships.size()):
		var s: Dictionary = ships[i]
		var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_ship"]), func() -> void:
			state["sel_ship"] = idx; state["sel_cargo"] = int(state["cargo_sel_by_ship"].get(idx, 0)); state["qty"] = 0; on_render.call()
		)
		var cnt := (s["cargo"] as Array).size()
		var hb_s := HBoxContainer.new(); hb_s.set_anchors_preset(Control.PRESET_FULL_RECT)
		hb_s.offset_left = 12; hb_s.offset_right = -12; hb_s.alignment = BoxContainer.ALIGNMENT_CENTER
		hb_s.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var sn_l := Uw2Theme.make_label(str(s["name"]), 14, true, Uw2Theme.INK_DARK)
		sn_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sn_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var sp_p := Uw2WorkbenchShell.make_pill("%d 种" % cnt if cnt > 0 else "空舱", "gold" if cnt > 0 else "")
		sp_p.mouse_filter = Control.MOUSE_FILTER_IGNORE
		hb_s.add_child(sn_l); hb_s.add_child(sp_p)
		btn.text = ""; btn.custom_minimum_size = Vector2(0, 40); btn.add_child(hb_s)
		sl["list"].add_child(btn)
	lp["root"].add_child(sl["scroll"])

	var rp := Uw2WorkbenchShell.make_pane("船舱交易品", 0.66)
	var sel_ship: Dictionary = ships[int(state["sel_ship"])] if not ships.is_empty() else {}
	var cargos: Array = sel_ship.get("cargo", [])
	if int(state["sel_cargo"]) >= cargos.size(): state["sel_cargo"] = maxi(0, cargos.size() - 1)
	if cargos.is_empty():
		rp["root"].add_child(Uw2WorkbenchShell.make_empty_box("该船货舱暂无可售交易品"))
	else:
		var cl := Uw2WorkbenchShell.make_list_scroll()
		for i in range(cargos.size()):
			var cg: Dictionary = cargos[i]
			var idx := i
			var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_cargo"]), func() -> void:
				state["sel_cargo"] = idx; state["cargo_sel_by_ship"][int(state["sel_ship"])] = idx; state["qty"] = int(cg["amt"]); on_render.call()
			)
			Uw2WorkbenchShell.fill_row_card_lr(btn, "%s ×%d" % [str(cg["name"]), int(cg["amt"])], str(int(cg["sellPrice"])), Uw2Theme.INK_DARK, Uw2Theme.SUCCESS_GREEN)
			cl["list"].add_child(btn)
		rp["root"].add_child(cl["scroll"])
		var sel_c: Dictionary = cargos[int(state["sel_cargo"])]
		var room := maxi(0, Uw2Flags.MAX_CASH - money)
		var sp_val := int(sel_c["sellPrice"])
		@warning_ignore("integer_division")
		var max_sell := mini(int(sel_c["amt"]), int(room / sp_val)) if sp_val > 0 else 0
		if int(state["qty"]) > max_sell: state["qty"] = max_sell
		if int(state["qty"]) == 0 and max_sell > 0: state["qty"] = max_sell
		if max_sell < int(sel_c["amt"]):
			var h_txt := "本港不收购此商品。" if sp_val <= 0 else ("持有现金已达上限，暂时无法卖出。" if room == 0 else "钱包还能收取 %s 金币，本次最多可卖 %d 份。" % [Uw2WorkbenchShell.fmt_num(room), max_sell])
			rp["root"].add_child(Uw2WorkbenchShell.make_speech_box(h_txt))
		var dock := _make_step_dock(
			str(sel_c["name"]), max_sell, int(state["qty"]), "卖出",
			func(n: int) -> String: return "%d / %d (+%d)" % [n, max_sell, n * sp_val],
			func(cq: int) -> void:
				if b.market_execute_sell(int(sel_ship["slot"]), int(sel_c["g"]), cq, sp_val):
					if on_panels.is_valid(): on_panels.call()
					state["toast"] = "%s ×%d  +%d" % [str(sel_c["name"]), cq, cq * sp_val]
					state["qty"] = 0
				else:
					state["toast"] = "可售数量已变化，请重新确认。"
				on_render.call(),
			func(v: int) -> void: state["qty"] = v,
		)
		rp["root"].add_child(dock)
	split.add_child(lp["root"]); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)

static func _render_invest_tab(ctx: Dictionary, money: int) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]
	shell.set_toast("")
	var eco := st.get_port_economy(b.port_id)
	var cur_inv := int(eco.get("commerceInvest", 0))
	var cap_m := mini(Uw2Flags.MAX_INVEST, money)
	var max_inv := 0 if b.is_capital() else mini(cap_m, maxi(0, Uw2Flags.MAX_INVEST - cur_inv))
	var block_msg := b.cap_msg(Uw2MessageId.INVESTMENT_NOT_ALLOWED) if b.is_capital() else ((str(state["invest_reply"]) if not str(state["invest_reply"]).is_empty() else b.cap_msg(Uw2MessageId.INVESTMENT_AT_LIMIT)) if cur_inv >= Uw2Flags.MAX_INVEST else "")
	shell.body_vbox.add_child(Uw2WorkbenchShell.make_invest_pane({
		"leftTitle": "港口商业", "rightTitle": "投资", "statLabel": "商业价值", "statValue": int(eco.get("commerce", 0)),
		"investLabel": "本月商业投资", "curInvest": cur_inv, "maxInvest": max_inv, "amount": mini(int(state["invest_amt"]), max_inv),
		"blockMsg": block_msg, "promptMsg": str(state["invest_reply"]) if not str(state["invest_reply"]).is_empty() else b.cap_msg(Uw2MessageId.ASK_INVESTMENT),
		"confirmLabel": "投资", "onAmountChange": func(v: int) -> void: state["invest_amt"] = v,
		"onConfirm": func(amt: int) -> void:
			if amt <= 0: return
			b.invest("commerce", amt)
			if on_panels.is_valid(): on_panels.call()
			state["invest_reply"] = b.cap_msg(0x0E if amt < 500 else (0x0F if amt < 10000 else 0x10))
			state["invest_amt"] = 0
			on_render.call(),
	}))

static func _render_prices_tab(ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_render: Callable = ctx["render_ref"][0]
	var eco := st.get_port_economy(b.port_id)
	var prices: Array = eco.get("prices", [])
	var split := Uw2WorkbenchShell.make_split(0.32)
	var lp := Uw2WorkbenchShell.make_pane("商品类别", 0.34)
	var cl := Uw2WorkbenchShell.make_list_scroll()
	for ci in range(10):
		var idx := ci
		var btn := Uw2WorkbenchShell.make_row_card(ci == int(state["sel_cat"]), func() -> void: state["sel_cat"] = idx; on_render.call())
		Uw2WorkbenchShell.fill_row_card_lr(btn, Uw2NameCatalog.GOODS_CATEGORIES[ci], "%d%%" % (int(prices[ci]) + 50))
		cl["list"].add_child(btn)
	lp["root"].add_child(cl["scroll"])

	var rp := Uw2WorkbenchShell.make_pane("商品", 0.66, "买价 / 卖价")
	var rl := Uw2WorkbenchShell.make_list_scroll()
	var cat := int(state["sel_cat"])
	var start := int(Uw2PortRules.GOODS_CATEGORY_ENDS[cat - 1]) if cat > 0 else 0
	var end_idx := int(Uw2PortRules.GOODS_CATEGORY_ENDS[cat])
	var sg: Variant = eco.get("specialtyGood", null)
	for g in range(start, end_idx):
		var rb := b.market_region_buy(g)
		var buy_str := str(rb) if rb != 0 else (str(b.market_buy_price(9)) if (sg != null and int(sg) == g) else " ----")
		var box := Uw2WorkbenchShell.make_action_box(2)
		box["box"].add_child(Uw2WorkbenchShell.make_kv_row(b.goods_name(g), "%s / %d" % [buy_str, b.market_sell_price(g)], Uw2Theme.SECTION_GOLD))
		rl["list"].add_child(box["panel"])
	rp["root"].add_child(rl["scroll"])
	split.add_child(lp["root"]); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)

