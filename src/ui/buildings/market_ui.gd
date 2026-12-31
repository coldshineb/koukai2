class_name Uw2MarketUI
extends RefCounted
## Market UI — 买卖合一工作台（交易 / 投资 / 物价）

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
		ships.append({
			"slot": slot, "type": int(ship.get("type", 0)),
			"name": Uw2TextUtil.clean_text(str(ship.get("name", ""))),
			"used": used,
			"max": max_c,
			"free": maxi(0, max_c - used),
			"cargo": cargo_list,
		})
	return ships

static func run_market(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var art_url := b.building_art_url(0)
	var shell := Uw2WorkbenchShell.new("%s · 交易所" % port_name, "wide", "")
	var tax_pill := shell.add_header_pill("")
	var money_pill := shell.add_header_pill("")
	var hero := st.hero_person()
	var fam_ok := int(st.get_hero_data().get("tradeFame", 0)) >= 1000
	var init_msg := "%s %s" % [b.cap_msg(1 if fam_ok else 0, [str(hero.get("givenName", "")), str(hero.get("familyName", ""))]), b.cap_msg(0x2FA if b.market_licensed() else 0x2FB)]
	var state := {
		"tab": 0, "trade_mode": "buy", "sel_good": 0, "sel_ship": 0, "sel_cargo": 0, "sel_cat": 0,
		"cargo_sel_by_ship": {}, "qty": 0, "invest_amt": 1000, "invest_reply": "",
		"haggle_open": false, "haggle_offer": 0, "agreed_code": -1, "agreed_price": 0,
		"greeting": init_msg.strip_edges(), "lead_speech": "", "receipt": "",
	}
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	var ctx := {"st": st, "b": b, "hero": hero, "shell": shell, "state": state, "art_url": art_url, "on_panels": on_panels, "render_ref": render_fn}

	render_fn[0] = func() -> void:
		var money := b.money
		var lic := b.market_licensed()
		Uw2WorkbenchShell.set_header_pill(tax_pill, "已免税" if lic else "购入税 20%", "gold" if lic else "")
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(money))
		shell.set_toast(str(state["receipt"]) if int(state["tab"]) == 0 else "", true)

		var goods := b.market_buy_goods()
		var ships := _collect_market_ships(st, b)
		if ships.is_empty() and int(state["tab"]) == 0:
			state["tab"] = 1
		if int(state["sel_good"]) >= goods.size(): state["sel_good"] = maxi(0, goods.size() - 1)
		if int(state["sel_ship"]) >= ships.size(): state["sel_ship"] = maxi(0, ships.size() - 1)

		var tabs := ["交易", "投资", "物价"]
		var tab_specs := []
		for i in range(tabs.size()):
			var idx := i
			tab_specs.append({
				"label": tabs[i], "active": int(state["tab"]) == i,
				"disabled": i == 0 and ships.is_empty(),
				"on_click": func() -> void:
					state["tab"] = idx; state["qty"] = 0
					state["lead_speech"] = ""; state["receipt"] = ""
					state["sel_cargo"] = int(state["cargo_sel_by_ship"].get(int(state["sel_ship"]), 0))
					state["haggle_open"] = false; state["agreed_code"] = -1
					render_fn[0].call()
			})
		shell.set_tabs(tab_specs)
		shell.clear_body()

		match int(state["tab"]):
			0: _render_trade_tab(ctx, goods, ships, money)
			1: _render_invest_tab(ctx, money)
			_: _render_prices_tab(ctx)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func _render_trade_tab(ctx: Dictionary, goods: Array, ships: Array, money: int) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var hero: Dictionary = ctx["hero"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var art_url: String = ctx["art_url"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]

	var sel_good: Dictionary = goods[int(state["sel_good"])] if not goods.is_empty() else {}
	var sel_ship: Dictionary = ships[int(state["sel_ship"])] if not ships.is_empty() else {}
	var cargos: Array = sel_ship.get("cargo", [])
	if int(state["sel_cargo"]) >= cargos.size(): state["sel_cargo"] = maxi(0, cargos.size() - 1)
	if str(state["trade_mode"]) == "sell" and cargos.is_empty():
		state["trade_mode"] = "buy"
	var trade_mode: String = str(state["trade_mode"])
	var sel_cargo: Dictionary = cargos[int(state["sel_cargo"])] if not cargos.is_empty() else {}

	if int(state["agreed_code"]) >= 0 and (sel_good.is_empty() or int(state["agreed_code"]) != int(sel_good["code"])):
		state["agreed_code"] = -1
	var unit_price: int = int(state["agreed_price"]) if int(state["agreed_code"]) >= 0 else int(sel_good.get("price", 0))

	# Held map across fleet for badges
	var held_map := {}
	var total_free := 0
	for s_d in ships:
		total_free += int(s_d["free"])
		for cg_d in (s_d["cargo"] as Array):
			var gc := int(cg_d["g"])
			held_map[gc] = int(held_map.get(gc, 0)) + int(cg_d["amt"])

	var max_buy_qty := 0
	if not sel_good.is_empty() and not sel_ship.is_empty() and unit_price > 0:
		var cs := st.crew_slot(int(sel_ship["slot"]))
		var insp := Uw2CommodityCargo.inspect_commodity(cs, int(sel_good["code"]))
		if not (insp["matches"] as Array).is_empty() or int(insp["empty"]) >= 0:
			@warning_ignore("integer_division")
			max_buy_qty = maxi(0, mini(int(sel_ship["free"]), int(money / unit_price)))

	var max_sell_qty := 0
	if not sel_cargo.is_empty():
		var room := maxi(0, Uw2Flags.MAX_CASH - money)
		var sp_v := int(sel_cargo["sellPrice"])
		@warning_ignore("integer_division")
		max_sell_qty = mini(int(sel_cargo["amt"]), int(room / sp_v)) if sp_v > 0 else 0

	var can_auto_fill := false
	if not sel_good.is_empty() and unit_price > 0 and money >= unit_price:
		for s_d in ships:
			if int(s_d["free"]) <= 0: continue
			var cs_f := st.crew_slot(int(s_d["slot"]))
			var insp_f := Uw2CommodityCargo.inspect_commodity(cs_f, int(sel_good["code"]))
			if not (insp_f["matches"] as Array).is_empty() or int(insp_f["empty"]) >= 0:
				can_auto_fill = true
				break

	var run_auto_fill := func() -> void:
		if sel_good.is_empty() or unit_price <= 0: return
		var total_bought := 0
		var total_spent := 0
		var g_code := int(sel_good["code"])
		var g_slot := int(sel_good.get("v", 0))
		var is_spec := bool(sel_good.get("isSpec", false))
		var had_agreed := int(state["agreed_code"]) == g_code
		var port_owner := int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
		var hero_nat := int(hero.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
		var haggle_bonus := int(st.get_hero_data().get("rank", 0)) if port_owner == hero_nat else 0
		var acc_id := b.role_member(4)
		var auto_cut := (int(hero.get("skills", 0)) & Uw2Flags.SkillFlag["NEGOTIATE"]) != 0 or (acc_id >= 0 and (int(st.person(acc_id).get("skills", 0)) & Uw2Flags.SkillFlag["ACCOUNTING"]) != 0)
		var bought_any := false
		var cur_price := unit_price
		for s_d in ships:
			var free_sp := int(s_d["free"])
			if free_sp <= 0: continue
			var cs_f := st.crew_slot(int(s_d["slot"]))
			var insp_f := Uw2CommodityCargo.inspect_commodity(cs_f, g_code)
			if (insp_f["matches"] as Array).is_empty() and int(insp_f["empty"]) < 0: continue
			if bought_any:
				if is_spec and b.market_sup(g_code) >= 90:
					break
				var listed_p := b.market_buy_price(g_slot)
				if had_agreed and listed_p > 1:
					var b_next := Uw2Economy.calc_haggle_bounds(listed_p, haggle_bonus)
					cur_price = maxi(1, int(b_next["lo"]) if auto_cut else int(b_next["mid"]))
				else:
					cur_price = listed_p
			if cur_price <= 0 or b.money < cur_price:
				break
			@warning_ignore("integer_division")
			var buy_q := mini(free_sp, int(b.money / cur_price))
			if buy_q <= 0: continue
			if b.market_execute_buy(int(s_d["slot"]), g_code, buy_q, cur_price):
				total_bought += buy_q
				total_spent += buy_q * cur_price
				bought_any = true
		if total_bought > 0:
			if on_panels.is_valid(): on_panels.call()
			state["receipt"] = "%s ×%d 已装入全舰队（%s 金币）" % [str(sel_good["name"]), total_bought, Uw2WorkbenchShell.fmt_num(total_spent)]
			state["lead_speech"] = ""
			state["qty"] = 0; state["agreed_code"] = -1; state["haggle_open"] = false
		on_render.call()

	# 顶部引导卡
	var active_speech := str(state["lead_speech"])
	if active_speech.is_empty():
		active_speech = state["greeting"]
		if trade_mode == "sell" and not sel_cargo.is_empty() and max_sell_qty < int(sel_cargo["amt"]):
			var room := maxi(0, Uw2Flags.MAX_CASH - money)
			if int(sel_cargo["sellPrice"]) <= 0:
				active_speech = "本港不收购此商品。"
			elif room == 0:
				active_speech = "持有现金已达上限，暂时无法卖出。"
			else:
				active_speech = "钱包还能收取 %s 金币，本次最多可卖 %d 份。" % [Uw2WorkbenchShell.fmt_num(room), max_sell_qty]
	shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(art_url, active_speech))
	var split := Uw2WorkbenchShell.make_split(0.5)
	split.add_theme_constant_override("separation", 12)

	# 左栏：舰队货舱
	var auto_btn := Button.new()
	auto_btn.text = "全舰队自动装舱"
	auto_btn.disabled = not can_auto_fill
	auto_btn.pressed.connect(run_auto_fill)
	var fleet_tp := Uw2WorkbenchShell.make_titled_panel("舰队货舱 (%d 艘)" % ships.size(), auto_btn, false, 0, true)
	var fleet_pane: PanelContainer = fleet_tp["panel"]
	fleet_pane.size_flags_stretch_ratio = 0.5
	var fbox: VBoxContainer = fleet_tp["box"]

	var sl := Uw2WorkbenchShell.make_list_scroll()
	for i in range(ships.size()):
		var s: Dictionary = ships[i]
		var idx := i
		var ratio := float(s["used"]) / float(maxi(1, int(s["max"])))
		var select := func() -> void:
			state["sel_ship"] = idx
			state["sel_cargo"] = int(state["cargo_sel_by_ship"].get(idx, 0))
			state["qty"] = 0
			state["lead_speech"] = ""
			on_render.call()
		var btn := Uw2WorkbenchShell.make_ship_list_row(b.art, s["type"], "%d. %s" % [i + 1, s["name"]], i == 0, "",
			"%d/%d (余%d)" % [s["used"], s["max"], s["free"]], i == int(state["sel_ship"]), select, ratio)
		sl["list"].add_child(btn)
	var ship_sc: ScrollContainer = sl["scroll"]
	ship_sc.set_meta("uw2_keep_scroll_height", true)
	ship_sc.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	ship_sc.custom_minimum_size.y = float(clampi(ships.size(), 1, 3)) * 38.0
	fbox.add_child(ship_sc)

	var c_hdr := Uw2WorkbenchShell.make_list_subhdr(["船舱货物 (%d 种)" % cargos.size()])
	fbox.add_child(c_hdr)
	var cargo_pad := Uw2WorkbenchShell.make_panel_padding()
	fbox.add_child(cargo_pad)
	var compact_mk := Uw2WorkbenchShell.is_compact_viewport(shell)
	if cargos.is_empty():
		cargo_pad.add_child(Uw2WorkbenchShell.make_empty_box("空舱"))
	else:
		var c_grid := Uw2WorkbenchShell.make_shop_grid(cargo_pad, cargo_pad, true)
		if compact_mk:
			var c_sc := c_grid.get_parent().get_parent() as ScrollContainer
			if c_sc != null:
				c_sc.set_meta("uw2_keep_scroll_height", true)
				c_sc.custom_minimum_size.y = float(clampi(cargos.size(), 1, 2)) * 56.0
		for i in range(cargos.size()):
			var cg: Dictionary = cargos[i]
			var idx := i
			var card := Uw2WorkbenchShell.make_shop_card(
				Uw2UiIcons.commodity_icon(int(cg["g"]), str(cg["name"])),
				str(cg["name"]), Uw2Theme.INK_DARK,
				"×%d" % int(cg["amt"]), "",
				"卖价", Uw2Theme.INK_MUTED,
				"%d 金币" % int(cg["sellPrice"]), Uw2Theme.SUCCESS_GREEN,
				trade_mode == "sell" and i == int(state["sel_cargo"]),
				func() -> void:
					state["trade_mode"] = "sell"
					state["sel_cargo"] = idx
					state["cargo_sel_by_ship"][int(state["sel_ship"])] = idx
					state["qty"] = 0
					state["haggle_open"] = false
					state["lead_speech"] = ""
					on_render.call(),
				true
			)
			c_grid.add_child(card)
		Uw2WorkbenchShell.pad_shop_grid(c_grid, 2, true)

	# 右栏：商品行情
	var shop_tp := Uw2WorkbenchShell.make_titled_panel("商品行情 (%d)" % goods.size(), null, false, 6)
	var shop_pane: PanelContainer = shop_tp["panel"]
	shop_pane.size_flags_stretch_ratio = 0.5
	var g_grid := Uw2WorkbenchShell.make_shop_grid(shop_tp["box"], shop_tp["body_pad"], true)
	if compact_mk:
		var g_sc := g_grid.get_parent().get_parent() as ScrollContainer
		if g_sc != null:
			g_sc.set_meta("uw2_keep_scroll_height", true)
			g_sc.custom_minimum_size.y = float(clampi(goods.size(), 1, 2)) * 56.0
	for i in range(goods.size()):
		var g: Dictionary = goods[i]
		var idx := i
		var g_idx := int(g["idx"])
		var trend := "↑" if g_idx > 100 else ("↓" if g_idx < 100 else "")
		var trend_col := Uw2Theme.DANGER_RED if g_idx > 100 else (Uw2Theme.SUCCESS_GREEN if g_idx < 100 else Uw2Theme.INK_MUTED)
		var held := int(held_map.get(int(g["code"]), 0))
		var p_txt := "特产" if bool(g["isSpec"]) else ("余 %d" % held if held > 0 else "")
		var p_tone := "gold" if bool(g["isSpec"]) else ""
		var card := Uw2WorkbenchShell.make_shop_card(
			Uw2UiIcons.commodity_icon(int(g["code"]), str(g["name"])),
			str(g["name"]), Uw2Theme.DIALOG_SPEAKER if bool(g["isSpec"]) else Uw2Theme.INK_DARK,
			p_txt, p_tone,
			"%d%%%s" % [g_idx, trend], trend_col,
			"%d 金币" % int(g["price"]), Uw2Theme.SECTION_GOLD,
			trade_mode == "buy" and i == int(state["sel_good"]),
			func() -> void:
				state["trade_mode"] = "buy"
				state["sel_good"] = idx
				state["qty"] = 0
				state["haggle_open"] = false
				state["agreed_code"] = -1
				state["lead_speech"] = ""
				on_render.call(),
			true
		)
		g_grid.add_child(card)
	Uw2WorkbenchShell.pad_shop_grid(g_grid, 8, true)

	split.add_child(fleet_pane)
	split.add_child(shop_pane)
	shell.body_vbox.add_child(split)

	# 底栏：横贯全宽的买卖交易操作区
	var trade_title := "买进" if trade_mode == "buy" else "卖出"
	var sum_lbl := Uw2Theme.make_label("—", 12, true, Uw2Theme.SUCCESS_GREEN if trade_mode == "sell" else Uw2Theme.INK_DARK)
	var trade_tp := Uw2WorkbenchShell.make_titled_panel(trade_title, sum_lbl, true, 6)
	var trade_panel: PanelContainer = trade_tp["panel"]
	trade_panel.size_flags_vertical = Control.SIZE_SHRINK_END
	var tbox: VBoxContainer = trade_tp["box"]

	var max_op_qty := max_buy_qty if trade_mode == "buy" else max_sell_qty
	var cur_q := mini(int(state["qty"]), max_op_qty)
	if cur_q == 0 and max_op_qty > 0:
		cur_q = mini(10, max_op_qty)
	state["qty"] = cur_q

	var trade_outer := HBoxContainer.new()
	trade_outer.add_theme_constant_override("separation", 12)
	trade_outer.alignment = BoxContainer.ALIGNMENT_CENTER
	var trade_code := int(sel_good.get("code", -1)) if trade_mode == "buy" else int(sel_cargo.get("g", -1))
	var trade_name := str(sel_good.get("name", "")) if trade_mode == "buy" else str(sel_cargo.get("name", ""))
	var trade_ico := Uw2UiIcons.commodity_icon(trade_code, trade_name) if trade_code >= 0 else null
	if trade_ico != null:
		var ico_frame := Uw2Theme.make_framed_image(trade_ico, Vector2(52, 52), 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
		trade_outer.add_child(ico_frame["frame"])
	var trade_rows := VBoxContainer.new()
	trade_rows.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	trade_rows.add_theme_constant_override("separation", 6)
	trade_outer.add_child(trade_rows)

	var row1 := HBoxContainer.new()
	row1.add_theme_constant_override("separation", 6)
	row1.alignment = BoxContainer.ALIGNMENT_CENTER
	var sl_qty := HSlider.new()
	sl_qty.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sl_qty.min_value = 0; sl_qty.max_value = maxi(1, max_op_qty); sl_qty.value = cur_q; sl_qty.editable = max_op_qty > 0
	var qty_lbl := Uw2Theme.make_label("%d / %d" % [cur_q, max_op_qty], 13, true, Uw2Theme.SUCCESS_GREEN if trade_mode == "sell" else Uw2Theme.INK_DARK)
	qty_lbl.custom_minimum_size = Vector2(72, 0)
	qty_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT

	var sync_ref := [Callable()]
	var st_btns := Uw2WorkbenchShell.make_stepper([
		{"label": "-10", "on_click": func() -> void: sync_ref[0].call(int(state["qty"]) - 10)},
		{"label": "-1", "on_click": func() -> void: sync_ref[0].call(int(state["qty"]) - 1)},
		{"label": "+1", "on_click": func() -> void: sync_ref[0].call(int(state["qty"]) + 1)},
		{"label": "+10", "on_click": func() -> void: sync_ref[0].call(int(state["qty"]) + 10)},
	])
	var steps: Array = st_btns.get_meta("step_buttons")
	for step in steps:
		step.custom_minimum_size = Vector2(34, 26)
	st_btns.get_child(0).add_theme_constant_override("separation", 6)
	row1.add_child(sl_qty); row1.add_child(qty_lbl); row1.add_child(st_btns)
	trade_rows.add_child(row1)

	var actions := HBoxContainer.new()
	actions.alignment = BoxContainer.ALIGNMENT_END
	actions.custom_minimum_size.x = 180
	actions.add_theme_constant_override("separation", 8)
	tbox.add_child(Uw2WorkbenchShell.make_detail_row(trade_outer, actions))
	var row2 := HBoxContainer.new()
	row2.add_theme_constant_override("separation", 8)
	row2.alignment = BoxContainer.ALIGNMENT_CENTER

	if trade_mode == "buy":
		var can_haggle := not sel_good.is_empty() and int(sel_good["price"]) > 1 and int(state["agreed_code"]) < 0
		var port_owner := int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
		var hero_nat := int(hero.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
		var bonus := int(st.get_hero_data().get("rank", 0)) if port_owner == hero_nat else 0
		var bounds := Uw2Economy.calc_haggle_bounds(int(sel_good.get("price", 1)), bonus)
		var lo := int(bounds["lo"]); var mid := int(bounds["mid"])

		var fill_ship_btn := Button.new()
		fill_ship_btn.text = "装满本船"
		Uw2Theme.style_stepper_btn(fill_ship_btn, false)
		fill_ship_btn.custom_minimum_size = Vector2(70, 26)
		fill_ship_btn.pressed.connect(func() -> void: sync_ref[0].call(max_buy_qty))

		var fill_fleet_btn := Button.new()
		fill_fleet_btn.text = "装满全队"
		fill_fleet_btn.disabled = not can_auto_fill
		Uw2Theme.style_stepper_btn(fill_fleet_btn, false)
		fill_fleet_btn.custom_minimum_size = Vector2(70, 26)
		fill_fleet_btn.pressed.connect(run_auto_fill)

		var haggle_btn := Button.new()
		haggle_btn.text = "取消" if (can_haggle and bool(state["haggle_open"])) else "议价"
		haggle_btn.disabled = not can_haggle
		Uw2Theme.style_stepper_btn(haggle_btn, bool(state["haggle_open"]))
		haggle_btn.custom_minimum_size = Vector2(56, 26)
		haggle_btn.pressed.connect(func() -> void:
			state["haggle_open"] = not bool(state["haggle_open"])
			state["haggle_offer"] = maxi(1, lo)
			on_render.call()
		)

		if can_haggle and bool(state["haggle_open"]) and not sel_good.is_empty():
			if int(state["haggle_offer"]) < 1 or int(state["haggle_offer"]) >= int(sel_good["price"]):
				state["haggle_offer"] = maxi(1, lo)
			var hsl := HSlider.new()
			hsl.min_value = 1; hsl.max_value = int(sel_good["price"]) - 1; hsl.value = int(state["haggle_offer"])
			hsl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var hv := Uw2Theme.make_label("%d 金币" % int(state["haggle_offer"]), 12, true, Uw2Theme.SECTION_GOLD)
			hv.custom_minimum_size = Vector2(68, 0)
			hsl.value_changed.connect(func(v: float) -> void: state["haggle_offer"] = int(v); hv.text = "%d 金币" % int(v))
			var bid_btn := Button.new()
			bid_btn.text = "出价"
			Uw2WorkbenchShell.style_btn(bid_btn, true, true)
			bid_btn.pressed.connect(func() -> void:
				var offer := int(state["haggle_offer"])
				if offer >= mid:
					state["agreed_code"] = int(sel_good["code"]); state["agreed_price"] = offer
					state["haggle_open"] = false; state["lead_speech"] = b.cap_msg(0x0A); on_render.call(); return
				var acc := b.role_member(4)
				var h_sk := int(hero.get("skills", 0))
				var auto_cut := (h_sk & Uw2Flags.SkillFlag["NEGOTIATE"]) != 0 or (acc >= 0 and (int(st.person(acc).get("skills", 0)) & Uw2Flags.SkillFlag["ACCOUNTING"]) != 0)
				if auto_cut:
					state["agreed_code"] = int(sel_good["code"]); state["agreed_price"] = lo
					state["haggle_open"] = false; state["lead_speech"] = "%s %s" % [b.cap_msg(0x353, [lo]), b.cap_msg(0x354, [lo])]; on_render.call(); return
				if ((mid - lo) & 0xFFFE) == 0:
					state["lead_speech"] = b.cap_msg(0x0B); on_render.call(); return
				state["lead_speech"] = b.cap_msg(0x0C, [maxi(lo, int(sel_good["price"]) - ((mid - lo) >> 1))])
				on_render.call()
			)
			row2.add_child(hsl); row2.add_child(hv); row2.add_child(bid_btn); row2.add_child(haggle_btn)
		else:
			row2.add_child(haggle_btn); row2.add_child(fill_ship_btn); row2.add_child(fill_fleet_btn)
			var sp_m := Control.new(); sp_m.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			row2.add_child(sp_m)

		var buy_btn := Button.new()
		buy_btn.text = "买进"
		Uw2WorkbenchShell.style_btn(buy_btn, true)
		buy_btn.pressed.connect(func() -> void:
			var cq := int(state["qty"])
			if sel_good.is_empty() or sel_ship.is_empty() or cq <= 0: return
			if b.market_execute_buy(int(sel_ship["slot"]), int(sel_good["code"]), cq, unit_price):
				if on_panels.is_valid(): on_panels.call()
				state["receipt"] = "%s ×%d → %s" % [str(sel_good["name"]), cq, str(sel_ship["name"])]
				state["lead_speech"] = ""
				state["qty"] = 0; state["agreed_code"] = -1; state["haggle_open"] = false
			on_render.call()
		)
		actions.add_child(buy_btn)

		var tax_str := "已免税" if b.market_licensed() else "购入税 20%"
		sync_ref[0] = func(nv: int) -> void:
			var q := clampi(nv, 0, max_buy_qty)
			for i in steps.size():
				steps[i].disabled = (q <= 0 if i < 2 else q >= max_buy_qty)
			state["qty"] = q
			sl_qty.set_value_no_signal(q)
			qty_lbl.text = "%d / %d" % [q, max_buy_qty]
			sum_lbl.text = (("议价 %d  %s  合计 %s 金币" % [unit_price, tax_str, Uw2WorkbenchShell.fmt_num(q * unit_price)]) if int(state["agreed_code"]) >= 0 else ("%s  合计 %s 金币" % [tax_str, Uw2WorkbenchShell.fmt_num(q * unit_price)])) if not sel_good.is_empty() else "—"
			fill_ship_btn.disabled = max_buy_qty <= 0 or q >= max_buy_qty
			buy_btn.disabled = q <= 0 or sel_good.is_empty() or sel_ship.is_empty()
		sl_qty.value_changed.connect(func(v: float) -> void: sync_ref[0].call(int(v)))
		sync_ref[0].call(cur_q)
	else:
		var zero_btn := Button.new()
		zero_btn.text = "归零"
		Uw2Theme.style_stepper_btn(zero_btn, false)
		zero_btn.custom_minimum_size = Vector2(70, 26)
		zero_btn.pressed.connect(func() -> void: sync_ref[0].call(0))
		var all_btn := Button.new()
		all_btn.text = "全部卖出"
		Uw2Theme.style_stepper_btn(all_btn, false)
		all_btn.custom_minimum_size = Vector2(70, 26)
		all_btn.pressed.connect(func() -> void: sync_ref[0].call(max_sell_qty))
		var sp_s := Control.new(); sp_s.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var sell_btn := Button.new()
		sell_btn.text = "卖出"
		Uw2WorkbenchShell.style_btn(sell_btn, true)
		var sp_val := int(sel_cargo.get("sellPrice", 0))
		sell_btn.pressed.connect(func() -> void:
			var cq := int(state["qty"])
			if sel_cargo.is_empty() or sel_ship.is_empty() or cq <= 0: return
			if b.market_execute_sell(int(sel_ship["slot"]), int(sel_cargo["g"]), cq, sp_val):
				if on_panels.is_valid(): on_panels.call()
				state["receipt"] = "%s ×%d  +%s" % [str(sel_cargo["name"]), cq, Uw2WorkbenchShell.fmt_num(cq * sp_val)]
				state["lead_speech"] = ""
				state["qty"] = 0
			else:
				state["lead_speech"] = "可售数量已变化，请重新确认。"
			on_render.call()
		)
		row2.add_child(zero_btn); row2.add_child(all_btn); row2.add_child(sp_s); actions.add_child(sell_btn)

		sync_ref[0] = func(nv: int) -> void:
			var q := clampi(nv, 0, max_sell_qty)
			for i in steps.size():
				steps[i].disabled = (q <= 0 if i < 2 else q >= max_sell_qty)
			state["qty"] = q
			sl_qty.set_value_no_signal(q)
			qty_lbl.text = "%d / %d" % [q, max_sell_qty]
			sum_lbl.text = "+%s 金币" % Uw2WorkbenchShell.fmt_num(q * sp_val) if not sel_cargo.is_empty() else "—"
			zero_btn.disabled = q <= 0
			all_btn.disabled = max_sell_qty <= 0 or q >= max_sell_qty
			sell_btn.disabled = q <= 0 or sel_cargo.is_empty() or sel_ship.is_empty()
		sl_qty.value_changed.connect(func(v: float) -> void: sync_ref[0].call(int(v)))
		sync_ref[0].call(cur_q)

	trade_rows.add_child(row2)
	shell.body_vbox.add_child(trade_panel)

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
		"blockMsg": block_msg, "resultMsg": str(state["invest_reply"]),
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

	var rp := Uw2WorkbenchShell.make_pane(Uw2NameCatalog.GOODS_CATEGORIES[int(state["sel_cat"])], 0.66)
	var rl := Uw2WorkbenchShell.make_list_scroll()
	var cat := int(state["sel_cat"])
	var start := int(Uw2PortRules.GOODS_CATEGORY_ENDS[cat - 1]) if cat > 0 else 0
	var end_idx := int(Uw2PortRules.GOODS_CATEGORY_ENDS[cat])
	var sg: Variant = eco.get("specialtyGood", null)
	var table := Uw2WorkbenchShell.make_data_table([{"label": "商品"}, {"label": "买价", "align": "right"}, {"label": "卖价", "align": "right"}], [2, 1, 1], false)
	for g in range(start, end_idx):
		var g_name := b.goods_name(g)
		var rb := b.market_region_buy(g)
		var buy_str := str(rb) if rb != 0 else (str(b.market_buy_price(9)) if (sg != null and int(sg) == g) else " ----")
		var name_cell := HBoxContainer.new()
		var g_tex := Uw2UiIcons.commodity_icon(g, g_name)
		if g_tex != null:
			name_cell.add_child(Uw2UiIcons.make_icon(g_tex, 18))
		name_cell.add_child(Uw2Theme.make_label(g_name, 13, true))
		table["add_row"].call([name_cell, buy_str, b.market_sell_price(g)])
	rl["list"].add_child(table["root"])
	rp["root"].add_child(rl["scroll"])
	split.add_child(lp["root"]); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)
