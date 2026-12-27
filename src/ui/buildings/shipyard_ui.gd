class_name Uw2ShipyardUI
extends RefCounted
## Shipyard workbench UI (new build, used ships, repair, sell, remodel, industry invest).

const TABS := ["造新船", "买旧船", "修理 / 卖船", "改造", "工业投资"]
const REMODEL_TABS := ["船首像", "武装", "积载比例变更", "船名变更"]

static func _repair_cost(sv: Dictionary, stype: Dictionary) -> int:
	var dmg := int(sv.get("maxDurability", 0)) - int(sv.get("durability", 0)) - int(sv.get("turn", 0)) - int(sv.get("propulsion", 0)) + int(stype.get("turn", 0)) + int(stype.get("propulsion", 0))
	return dmg * 20 if dmg > 0 else 0

static func _calc_quote(b: Uw2BuildingsLogic, raw_base: int, mat: int = -1) -> int:
	@warning_ignore("integer_division")
	var eff := raw_base if mat < 0 else (int((raw_base * 4) / 5) + int((raw_base * mat) / 10))
	@warning_ignore("integer_division")
	return int(((b.price_index() + 50) * eff) / 100) * 10

static func _clamp_mat(eco: Dictionary, tid: int, new_mat: int) -> int:
	@warning_ignore("integer_division")
	var mc := 6 if tid == 0x18 else (int((int(eco.get("industry", 0)) - mini(500, int(eco.get("industry", 0)))) / 200) + 3)
	return clampi(new_mat, 0, mc - 1)

static func _base_fig_count(eco: Dictionary) -> int:
	@warning_ignore("integer_division")
	return mini(8, int(int(eco.get("commerce", 0)) / 100) + 1)

static func _base_gun_count(eco: Dictionary) -> int:
	@warning_ignore("integer_division")
	return mini(6, int((int(eco.get("industry", 0)) + int(eco.get("commerce", 0))) / 200) + 1)

static func _special_guns(st: Uw2GameState, b: Uw2BuildingsLogic, state: Dictionary) -> Array[int]:
	if st.is_gaiden:
		if st.hero_id() != 1 or b.port_id != 35:
			var empty_gd: Array[int] = []
			return empty_gd
		var hero_prog: Dictionary = st.runtime().get("story", {}).get("hero", {})
		var unlocked: Array[int] = []
		if int(Uw2StoryProgress.read_story_value(hero_prog, "salvador.gunpowderMissionResolved")) == 1:
			unlocked.append(7)
		if int(Uw2StoryProgress.read_story_value(hero_prog, "salvador.finalDiscoveryResolved")) == 1:
			unlocked.append(8)
		return unlocked
	var rare_uw2: Array[int] = []
	if bool(state["uw2_rare_gun"]):
		rare_uw2.append(7)
	return rare_uw2

static func _available_guns(st: Uw2GameState, b: Uw2BuildingsLogic, eco: Dictionary, state: Dictionary) -> Array[int]:
	var guns: Array[int] = []
	for v in range(1, _base_gun_count(eco) + 1):
		guns.append(v)
	for v in _special_guns(st, b, state):
		guns.append(v)
	return guns

static func _try_roll_remodel(ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var eco: Dictionary = ctx["eco"]
	var hero: Dictionary = ctx["hero"]
	var fig_tab: Array = ctx["fig_tab"]
	var state: Dictionary = ctx["state"]
	var special_msg_text: String = ctx["special_msg"]
	if int(state["tab"]) != 3:
		if str(state["notice"]).begins_with(special_msg_text):
			state["notice"] = ""
		return
	var rm := int(state["rm_sub"])
	var hstats: Array = hero.get("stats", [])
	var luck := int(hstats[7]) if hstats.size() > 7 else 0
	if rm == 0:
		var base_f := _base_fig_count(eco)
		var rolled := base_f
		if int(eco.get("industry", 0)) > 800 and int(eco.get("commerce", 0)) > 800 and luck > 80 and b.rng.random(20) == 0:
			rolled += 1
			if luck > 0 and b.rng.random(luck) >= 90:
				rolled += 1
		state["fig_max"] = maxi(int(state["fig_max"]), rolled)
		if int(state["fig_max"]) > base_f:
			var rares: Array[String] = []
			for v in range(base_f + 1, int(state["fig_max"]) + 1):
				if v < fig_tab.size(): rares.append(Uw2TextUtil.clean_text(str(fig_tab[v])))
			state["notice"] = "%s（稀有船首像：%s）" % [special_msg_text, " / ".join(rares)]
			state["toast_ok"] = true
		elif str(state["notice"]).begins_with(special_msg_text):
			state["notice"] = ""
	elif rm == 1:
		if not st.is_gaiden and not bool(state["uw2_rare_gun"]) and int(eco.get("industry", 0)) > 900 and int(eco.get("commerce", 0)) > 900 and luck > 90 and b.rng.random(20) == 0:
			state["uw2_rare_gun"] = true
		if not st.is_gaiden and bool(state["uw2_rare_gun"]):
			var cnames := Uw2NameItems.cannon_items(st.is_gaiden)
			var rares: Array[String] = []
			for v in _special_guns(st, b, state):
				if v < cnames.size(): rares.append(Uw2TextUtil.clean_text(str(cnames[v])))
			state["notice"] = "%s（稀有武装：%s）" % [special_msg_text, " / ".join(rares)]
			state["toast_ok"] = true
		elif str(state["notice"]).begins_with(special_msg_text):
			state["notice"] = ""
	elif str(state["notice"]).begins_with(special_msg_text):
		state["notice"] = ""

static func _add_replace_ship_bar(box: VBoxContainer, st: Uw2GameState, fl_slots: Array, state: Dictionary, on_render: Callable, prefix: String = "替换 ") -> void:
	if not fl_slots.has(int(state["rep_slot"])):
		state["rep_slot"] = int(fl_slots[0]) if not fl_slots.is_empty() else -1
	var rr := HFlowContainer.new()
	rr.add_theme_constant_override("h_separation", 6)
	rr.add_theme_constant_override("v_separation", 4)
	for fs in fl_slots:
		var sn := Uw2TextUtil.clean_text(str(st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, fs).get("ship", 0))).get("name", "")))
		var rb := Button.new()
		rb.text = prefix + sn
		Uw2WorkbenchShell.style_btn(rb, int(state["rep_slot"]) == fs, true)
		var fslot: int = int(fs)
		rb.pressed.connect(func() -> void: state["rep_slot"] = fslot; on_render.call())
		rr.add_child(rb)
	box.add_child(rr)

static func run_shipyard(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable, on_action: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var eco := st.get_port_economy(b.port_id)
	var hero := st.hero_person()
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 造船厂" % port_name, "wide", "")
	var money_pill := shell.add_header_pill("")
	var state := {
		"tab": 0, "sel": 0, "rm_sub": 0, "sel_fig": 1, "sel_gun": 1, "fig_slot": -1, "gun_slot": -1, "gun_qty": 1,
		"inv_amt": 1000, "inv_reply": "", "rep_slot": -1, "new_mat": 0,
		"d_crew": -1, "d_guns": -1, "ship_name": "", "last_pk": "", "offer": -1,
		"haggle_open": false, "haggle_acc_rand": 5,
		"notice": "", "toast_ok": true, "fig_max": _base_fig_count(eco),
		"uw2_rare_gun": false, "sell_picked": [],
	}
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	var on_shipyard_action := func(act: Dictionary) -> void:
		if on_action.is_valid(): on_action.call(act)
		if str(act.get("type", "")) == "shipyard_kicked_out":
			shell.close()
	var ctx := {
		"st": st, "b": b, "eco": eco, "hero": hero, "shell": shell, "state": state,
		"mat_tab": Uw2NameItems.hull_material_items(),
		"fig_tab": Uw2NameItems.figurehead_items(),
		"special_msg": b.cap_msg(0x10A),
		"on_panels": on_panels, "on_action": on_action, "on_shipyard_action": on_shipyard_action,
		"render_ref": render_fn,
	}

	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		var used_list := b.used_ships()
		var fl_slots := b.fleet_slots()
		var tab := int(state["tab"])
		var specs := []
		for i in range(TABS.size()):
			var idx := i
			specs.append({
				"label": TABS[i], "active": tab == i,
				"disabled": (i == 1 and used_list.is_empty()) or ((i == 2 or i == 3) and fl_slots.is_empty()),
			"on_click": func() -> void:
				state["tab"] = idx; state["sel"] = 0; state["rep_slot"] = -1; state["d_crew"] = -1; state["d_guns"] = -1
				state["sell_picked"] = []
				state["notice"] = ""; state["toast_ok"] = true
				_try_roll_remodel(ctx); render_fn[0].call()
			})
		shell.set_tabs(specs)
		if tab == 3:
			shell.set_scroll_scope("tab:3:%d" % int(state["rm_sub"]))
		shell.set_toast("" if tab == 4 else str(state["notice"]), bool(state["toast_ok"]))
		shell.clear_body()

		if tab == 4:
			_render_invest_tab(ctx)
			return

		var compact_sy := Uw2WorkbenchShell.is_compact_viewport(shell)
		shell.body_vbox.add_theme_constant_override("separation", 6 if compact_sy else 10)
		var split := Uw2WorkbenchShell.make_split(0.40 if compact_sy else 0.42)
		var build_days: Variant = Uw2WorldHelpers.get_port_eco_extra(eco)["buildDays"]
		var lp_title := (("建造中（剩余 %d 天）" % int(build_days)) if build_days != null else "可建造船型") if tab == 0 else ("买旧船" if tab == 1 else "自舰队 (%d 艘)" % fl_slots.size())
		var lp_tp := Uw2WorkbenchShell.make_titled_panel(lp_title, null, false, 0, true)
		(lp_tp["panel"] as PanelContainer).size_flags_stretch_ratio = 0.56 if compact_sy else 0.52
		var ll := Uw2WorkbenchShell.make_list_scroll()
		var lp := {"root": lp_tp["box"]}
		var ship_label := Uw2Theme.make_label("", 12, true, Uw2Theme.INK_MUTED)
		ship_label.visible = tab == 3
		var rp_tp := Uw2WorkbenchShell.make_titled_panel("舰船详情" if tab == 1 else TABS[tab], ship_label)
		if compact_sy:
			Uw2WorkbenchShell._set_panel_padding(rp_tp["body_pad"], Vector2i(7, 5))
		ctx["detail"] = rp_tp
		var detail := Uw2WorkbenchShell.make_list_scroll(4 if compact_sy else 6)
		var rsc: ScrollContainer = detail["scroll"]
		if not compact_sy:
			rsc.set_meta("uw2_keep_scroll_height", true)
			rsc.custom_minimum_size.y = 132
		else:
			rsc.size_flags_vertical = Control.SIZE_EXPAND_FILL
			rsc.custom_minimum_size.y = 0.0
		var box: VBoxContainer = detail["list"]
		rp_tp["box"].add_child(rsc)
		match tab:
			0: _render_build_tab(ctx, lp, ll, box, fl_slots, build_days)
			1: _render_used_tab(ctx, lp, ll, box, used_list, fl_slots)
			2: _render_repair_sell_tab(ctx, lp, ll, box, fl_slots)
			_: _render_remodel_tab(ctx, lp, ll, ship_label, box, fl_slots)

		split.add_child(lp_tp["panel"]); split.add_child(rp_tp["panel"])
		shell.body_vbox.add_child(split)

	shell.set_callbacks(func() -> void: b.fleet_recalc(); shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func _render_invest_tab(ctx: Dictionary) -> void:
	var b: Uw2BuildingsLogic = ctx["b"]
	var eco: Dictionary = ctx["eco"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]
	shell.set_toast("")
	var cur_inv := int(eco.get("industryInvest", 0))
	var max_inv := 0 if b.is_capital() else mini(mini(Uw2Flags.MAX_INVEST, b.money), maxi(0, Uw2Flags.MAX_INVEST - cur_inv))
	var blk := b.cap_msg(2) if b.is_capital() else ((str(state["inv_reply"]) if not str(state["inv_reply"]).is_empty() else b.cap_msg(7)) if cur_inv >= Uw2Flags.MAX_INVEST else "")
	shell.body_vbox.add_child(Uw2WorkbenchShell.make_invest_pane({
		"leftTitle": "港口工业", "rightTitle": "工业投资", "statLabel": "工业价值", "statValue": int(eco.get("industry", 0)),
		"investLabel": "本月工业投资", "curInvest": cur_inv, "maxInvest": max_inv, "amount": mini(int(state["inv_amt"]), max_inv),
		"blockMsg": blk, "resultMsg": str(state["inv_reply"]),
		"confirmLabel": "工业投资", "onAmountChange": func(v: int) -> void: state["inv_amt"] = v,
		"onConfirm": func(v: int) -> void:
			if v <= 0: state["inv_reply"] = b.cap_msg(0x0D); on_render.call(); return
			b.invest("industry", v); if on_panels.is_valid(): on_panels.call()
			state["inv_reply"] = b.cap_msg(0x0E if v < 500 else (0x0F if v < 10000 else 0x10)); state["inv_amt"] = 0; on_render.call()
	}))

static func _render_build_tab(ctx: Dictionary, lp: Dictionary, ll: Dictionary, box: VBoxContainer, fl_slots: Array, build_days: Variant) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var eco: Dictionary = ctx["eco"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var mat_tab: Array = ctx["mat_tab"]
	var on_panels: Callable = ctx["on_panels"]
	var on_action: Callable = ctx["on_action"]
	var on_shipyard_action: Callable = ctx["on_shipyard_action"]
	var on_render: Callable = ctx["render_ref"][0]

	var types := b.buildable_ship_types()
	if int(state["sel"]) >= types.size(): state["sel"] = maxi(0, types.size() - 1)
	for i in range(types.size()):
		var tid: int = types[i]
		var tmpl := st.ship(tid + 40)
		var stype_i := st.ship_type(tid)
		var lp_val := _calc_quote(b, int(stype_i.get("price", 0)), _clamp_mat(eco, tid, int(state["new_mat"])))
		var idx := i
		var btn := Uw2WorkbenchShell.make_ship_list_row(b.art, tid, Uw2TextUtil.clean_text(str(tmpl.get("name", ""))), false, "", "%s 金币" % Uw2WorkbenchShell.fmt_num(lp_val), i == int(state["sel"]), func() -> void: state["sel"] = idx; state["d_crew"] = -1; state["d_guns"] = -1; on_render.call())
		ll["list"].add_child(btn)
	lp["root"].add_child(ll["scroll"])

	if build_days != null:
		var bd := int(build_days)
		box.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x105 if bd > 0 else 0x106, [bd])))
		if bd != 0:
			return
		var tag := b.port_id | Uw2Flags.DOCKED_CAPTAIN
		var bslot := -1
		for i in range(Uw2WorldHelpers.TOTAL_SHIPS):
			if int(st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT)) == tag and b.slot_state(i) == Uw2Flags.ShipSlotFlag["BUILDING"]:
				bslot = i; break
		var in_fl := bslot >= 0 and bslot < Uw2Flags.FLEET_SHIPS
		var need_m := not b.find_mate()
		var need_rep := need_m or (not in_fl and Uw2WorldHelpers.find_free_fleet_slot(st) < 0)
		if need_rep:
			box.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0xA6 if need_m else 0xA7)))
			_add_replace_ship_bar(box, st, fl_slots, state, on_render)
		var dbtn := Button.new(); dbtn.text = "领取新船"; Uw2WorkbenchShell.style_btn(dbtn, true)
		dbtn.pressed.connect(func() -> void:
			if bslot < 0: return
			var tslot := bslot if in_fl else Uw2WorldHelpers.find_free_fleet_slot(st)
			var trade_in := -1
			var cap_id := b.delivery_captain if b.find_mate() else st.hero_id()
			if need_rep:
				trade_in = int(state["rep_slot"]); tslot = trade_in
				if trade_in < 0: return
				cap_id = int(st.crew_slot(trade_in).get("captain", st.hero_id()))
			if tslot < 0: return
			var bal := b.shipyard_funds(trade_in)
			if bal > Uw2Flags.MAX_CASH: state["notice"] = Uw2ShipyardParts.CASH_LIMIT_MSG; state["toast_ok"] = false; on_render.call(); return
			var sv := Uw2WorldHelpers.hero_or_dock_slot(st, bslot); var cs := st.crew_slot(bslot); var nrec := st.ship(int(sv.get("ship", 0)))
			sv["flags"] = (int(sv.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["BUILDING"]) | Uw2Flags.ShipSlotFlag["ACTIVE"]
			cs["captain"] = cap_id; eco["buildDays"] = null
			var left_d := {}
			if trade_in >= 0:
				var osv := Uw2WorldHelpers.hero_or_dock_slot(st, trade_in); var ocs := st.crew_slot(trade_in)
				sv["guns"] = mini(int(osv.get("guns", 0)), int(nrec.get("maxGuns", 0)))
				sv["flags"] = int(sv.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["CANNON_MASK"]
				if int(sv["guns"]) != 0: sv["flags"] = int(sv["flags"]) | (int(osv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"])
				sv["crew"] = mini(int(osv.get("crew", 0)), int(nrec.get("maxCrew", 0)))
				cs["morale"] = int(ocs.get("morale", 0)) if int(sv["crew"]) != 0 else 0
				if b.cargo_used(trade_in) <= int(nrec.get("maxCargo", 0)):
					cs["water"] = int(ocs.get("water", 0)); cs["food"] = int(ocs.get("food", 0))
					cs["material"] = int(ocs.get("material", 0)); cs["ammo"] = int(ocs.get("ammo", 0))
					cs["cargoGoods"] = (ocs.get("cargoGoods", []) as Array).duplicate()
					cs["cargoAmts"] = (ocs.get("cargoAmts", []) as Array).duplicate()
				else:
					cs["water"] = int(ocs.get("water", 0)) % 10; cs["food"] = int(ocs.get("food", 0)) % 10
					left_d = b.ship_leftovers(trade_in)
			cs["loadTotal"] = b.load_total(bslot)
			if tslot != bslot: b.swap_slots(bslot, tslot)
			if trade_in >= 0: b.sell_done(bslot, bal)
			b.compact_slots(); st.person(cap_id)["role"] = 2 if cap_id != st.hero_id() else 1; b.fleet_recalc()
			if on_panels.is_valid(): on_panels.call()
			if not left_d.is_empty():
				if on_action.is_valid(): on_action.call({"type": "leftovers", "left": left_d})
				shell.close()
				return
			state["notice"] = b.cap_msg(0xFA); state["toast_ok"] = true; state["rep_slot"] = -1; on_render.call()
		)
		Uw2WorkbenchShell.add_action_bar(ctx["detail"], [dbtn])
	elif not types.is_empty():
		var tid: int = types[int(state["sel"])]; var tmpl := st.ship(tid + 40); var stype := st.ship_type(tid)
		@warning_ignore("integer_division")
		var mat_cnt := 6 if tid == 0x18 else (int((int(eco.get("industry", 0)) - mini(500, int(eco.get("industry", 0)))) / 200) + 3)
		state["new_mat"] = clampi(int(state["new_mat"]), 0, mat_cnt - 1)
		@warning_ignore("integer_division")
		var dur_v := mini(int((int(state["new_mat"]) + 8) * int(stype.get("durability", 10)) / 10), 100)
		@warning_ignore("integer_division")
		var b_time := int(((100 - int(int(eco.get("industry", 0)) / 50)) * int(stype.get("durability", 10))) / 100)
		var lprice := _calc_quote(b, int(stype.get("price", 0)), int(state["new_mat"]))
		box.add_child(Uw2ShipyardParts._make_ship_header(b.art, tid, Uw2TextUtil.clean_text(str(tmpl.get("name", ""))), "耐久 %d  转向 %d  推进 %d  工期 %d 天" % [dur_v, int(stype.get("turn", 0)), int(stype.get("propulsion", 0)), b_time]))
		if tid < 25:
			box.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0xA8 + tid).replace("\n", "")))
		var free_sl := b.free_slot_list()
		var b_slot := int(free_sl[0]) if not free_sl.is_empty() else -1
		if b_slot < 10:
			box.add_child(Uw2WorkbenchShell.make_speech_box(Uw2ShipyardParts.DOCK_FULL_MSG))
		else:
			var mwrap := HBoxContainer.new(); mwrap.add_theme_constant_override("separation", 8); mwrap.alignment = BoxContainer.ALIGNMENT_BEGIN
			var mlbl := Uw2Theme.make_label("材质", 13, false, Uw2Theme.INK_MUTED)
			var materials := []
			for mi in range(mat_cnt):
				var idx_m := mi
				materials.append({"label": str(mat_tab[mi]), "active": int(state["new_mat"]) == mi,
					"on_click": func() -> void: state["new_mat"] = idx_m; on_render.call()})
			mwrap.add_child(mlbl)
			mwrap.add_child(Uw2WorkbenchShell.make_stepper(materials))
			box.add_child(mwrap)
			_mount_design_and_name(ctx["detail"], box, b, stype, state, "new_%d_%d" % [tid, int(state["new_mat"])], Uw2TextUtil.clean_text(str(tmpl.get("name", ""))), lprice, -1, "签约造船", on_render, on_shipyard_action, func(offer: int, avail: int, sname: String) -> void:
				var rec := Uw2WorldHelpers.find_ship_record(st)
				if rec < 0: state["notice"] = "没有空闲的船只记录，未签约或扣款。"; state["toast_ok"] = false; on_render.call(); return
				b.money = avail - offer
				var res := b.alloc_ship_record(rec, b_slot, tid, false, b.port_id | Uw2Flags.DOCKED_CAPTAIN, sname if not sname.is_empty() else str(tmpl.get("name", "")))
				var sv: Dictionary = res["slot"]; var srec: Dictionary = res["ship"]
				sv["flags"] = Uw2Flags.ShipSlotFlag["BUILDING"]
				srec["flags"] = (int(srec.get("flags", 0)) & ~Uw2Flags.ShipFlag["MATERIAL_MASK"]) | int(state["new_mat"])
				sv["maxDurability"] = dur_v; sv["durability"] = dur_v
				srec["maxCrew"] = int(state["d_crew"]); srec["maxGuns"] = int(state["d_guns"])
				srec["maxCargo"] = maxi(0, int(stype.get("capacity", 0)) - int(state["d_crew"]) - int(state["d_guns"]))
				eco["buildDays"] = b_time
				if on_panels.is_valid(): on_panels.call()
				state["notice"] = b.cap_msg(0x106, [b_time]); state["toast_ok"] = true; on_render.call()
			, -1, -1)
	else:
		box.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0xFB)))

static func _render_used_tab(ctx: Dictionary, lp: Dictionary, ll: Dictionary, box: VBoxContainer, used_list: Array, fl_slots: Array) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_action: Callable = ctx["on_action"]
	var on_shipyard_action: Callable = ctx["on_shipyard_action"]
	var on_render: Callable = ctx["render_ref"][0]

	if int(state["sel"]) >= used_list.size(): state["sel"] = maxi(0, used_list.size() - 1)
	for i in range(used_list.size()):
		var u: Dictionary = used_list[i]; var ut_i := int(u["type"]); var tmpl := st.ship(ut_i + 40)
		var stype_u := st.ship_type(ut_i)
		var pr := _calc_quote(b, int(stype_u.get("price", 0)), -1)
		var idx := i
		var btn := Uw2WorkbenchShell.make_ship_list_row(b.art, ut_i, Uw2TextUtil.clean_text(str(tmpl.get("name", ""))), false, "", "%s 金币" % Uw2WorkbenchShell.fmt_num(pr), i == int(state["sel"]), func() -> void: state["sel"] = idx; on_render.call())
		ll["list"].add_child(btn)
	lp["root"].add_child(ll["scroll"])
	if used_list.is_empty():
		return
	var u: Dictionary = used_list[int(state["sel"])]; var ut := int(u["type"]); var tmpl := st.ship(ut + 40); var stype := st.ship_type(ut)
	@warning_ignore("integer_division")
	var d0 := int(9 * int(stype.get("durability", 10)) / 10)
	@warning_ignore("integer_division")
	var udur := d0 - int(d0 / 15)
	box.add_child(Uw2ShipyardParts._make_ship_header(b.art, ut, Uw2TextUtil.clean_text(str(tmpl.get("name", ""))), "耐久 %d  转向 %d  推进 %d  容量 %d" % [udur, int(stype.get("turn", 0)), int(stype.get("propulsion", 0)), int(stype.get("capacity", 0))]))
	if ut < 25: box.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0xA8 + ut).replace("\n", "")))
	var has_m := b.find_mate(); var free_cap := b.delivery_captain if has_m else -1
	var need_rep := (not has_m) or Uw2WorldHelpers.find_free_fleet_slot(st) < 0
	if need_rep:
		box.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0xA6 if not has_m else 0xA7)))
		_add_replace_ship_bar(box, st, fl_slots, state, on_render)
	var tr_slot := int(state["rep_slot"]) if need_rep else -1
	var lprice := _calc_quote(b, int(stype.get("price", 0)), -1)
	_mount_design_and_name(ctx["detail"], box, b, {}, state, "used_%d_%d_%d" % [int(u["cacheIdx"]), ut, tr_slot], Uw2TextUtil.clean_text(str(tmpl.get("name", ""))), lprice, tr_slot, "买旧船", on_render, on_shipyard_action, func(offer: int, avail: int, sname: String) -> void:
		var tslot := int(state["rep_slot"]) if need_rep else Uw2WorldHelpers.find_free_fleet_slot(st)
		var cap_id := int(st.crew_slot(int(state["rep_slot"])).get("captain", -1)) if need_rep else free_cap
		if tslot < 0 or cap_id < 0: return
		var rec := Uw2WorldHelpers.find_ship_record(st, tslot if need_rep else -1)
		if rec < 0: state["notice"] = "没有空闲的船只记录，未购船或扣款。"; state["toast_ok"] = false; on_render.call(); return
		b.money = avail - offer
		var left_d := b.ship_leftovers(tslot) if need_rep else {}
		b.alloc_ship_record(rec, tslot, ut, need_rep, cap_id, sname if not sname.is_empty() else str(tmpl.get("name", "")))
		st.person(cap_id)["role"] = 1 if cap_id == st.hero_id() else 2
		(st.used_ship_cache(0).get("shipTypes", []) as Array)[int(u["cacheIdx"])] = null
		b.fleet_recalc(); if on_panels.is_valid(): on_panels.call()
		if not left_d.is_empty():
			if on_action.is_valid(): on_action.call({"type": "leftovers", "left": left_d})
			shell.close()
			return
		state["notice"] = Uw2TextUtil.clean_text(str(tmpl.get("name", ""))); state["toast_ok"] = true; state["rep_slot"] = -1; on_render.call()
	)

static func _render_repair_sell_tab(ctx: Dictionary, lp: Dictionary, ll: Dictionary, box: VBoxContainer, fl_slots: Array) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_action: Callable = ctx["on_action"]
	var on_render: Callable = ctx["render_ref"][0]

	if int(state["sel"]) >= fl_slots.size(): state["sel"] = maxi(0, fl_slots.size() - 1)
	# Batch-sell selection lives in state["sell_picked"] as fleet slot ids; drop any that are no longer sellable.
	var picked: Array = state.get("sell_picked", [])
	var hero_slot := -1
	for s_hv in fl_slots:
		if int(st.crew_slot(int(s_hv)).get("captain", -1)) == st.hero_id():
			hero_slot = int(s_hv); break
	picked = picked.filter(func(p_v: Variant) -> bool:
		var p := int(p_v)
		return p != hero_slot and fl_slots.has(p) and (int(Uw2WorldHelpers.hero_or_dock_slot(st, p).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"])
	state["sell_picked"] = picked
	var sellable_count := fl_slots.size() - (1 if hero_slot >= 0 else 0)
	var toggle_pick := func(sl_t: int) -> void:
		if picked.has(sl_t): picked.erase(sl_t)
		else: picked.append(sl_t)
		on_render.call()

	for i in range(fl_slots.size()):
		var sl_i: int = fl_slots[i]; var sv := Uw2WorldHelpers.hero_or_dock_slot(st, sl_i)
		var ship := st.ship(int(sv.get("ship", 0))); var stype := st.ship_type(int(ship.get("type", 0)))
		var cost := _repair_cost(sv, stype)
		var flagship := int(st.crew_slot(sl_i).get("captain", -1)) == st.hero_id()
		var idx := i
		var btn := Uw2WorkbenchShell.make_ship_list_row(b.art, int(ship.get("type", 0)), Uw2TextUtil.clean_text(str(ship.get("name", ""))), flagship, "", ("修 %s" % Uw2WorkbenchShell.fmt_num(cost)) if cost > 0 else "完好", i == int(state["sel"]), func() -> void: state["sel"] = idx; state["rep_slot"] = -1; on_render.call(), -1.0, Uw2Theme.DANGER_RED if cost > 0 else Uw2Theme.SUCCESS_GREEN)
		btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		if fl_slots.size() > 1:
			# Wrap the row with a dedicated check button on the right; the row itself still selects / inspects.
			var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 6)
			var cb := Button.new()
			cb.text = "已选" if picked.has(sl_i) else "卖出"
			cb.disabled = flagship
			cb.tooltip_text = "旗舰不能卖出" if flagship else ("点击取消勾选" if picked.has(sl_i) else "勾选加入批量卖出")
			cb.custom_minimum_size = Vector2(56, 30)
			cb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			Uw2WorkbenchShell.style_btn(cb, picked.has(sl_i), true)
			if picked.has(sl_i):
				var chk := Uw2VectorIcon.make_texture("check", 12, Uw2Theme.SUCCESS_DARK)
				if chk != null:
					cb.icon = chk
					cb.expand_icon = false
			var sl_cap := sl_i
			cb.pressed.connect(func() -> void: toggle_pick.call(sl_cap))
			row.add_child(btn); row.add_child(cb)
			ll["list"].add_child(row)
		else:
			ll["list"].add_child(btn)
	lp["root"].add_child(ll["scroll"])
	if fl_slots.is_empty():
		return

	# Batch-sell toolbar above the detail panel.
	if fl_slots.size() > 1:
		var tb := HFlowContainer.new(); tb.add_theme_constant_override("h_separation", 6); tb.add_theme_constant_override("v_separation", 4)
		var sel_lbl := Uw2Theme.make_label("已勾选 %d / %d 艘" % [picked.size(), sellable_count], 12, false, Uw2Theme.INK_MUTED)
		sel_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		sel_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		tb.add_child(sel_lbl)
		var mk_tb_btn := func(txt: String, fn: Callable) -> void:
			var tbn := Button.new(); tbn.text = txt; Uw2WorkbenchShell.style_btn(tbn, false, true)
			tbn.pressed.connect(fn)
			tb.add_child(tbn)
		mk_tb_btn.call("全选(不含旗舰)", func() -> void:
			picked.clear()
			for s_v in fl_slots:
				if int(s_v) != hero_slot: picked.append(int(s_v))
			on_render.call()
		)
		mk_tb_btn.call("反选", func() -> void:
			var np: Array = []
			for s_v2 in fl_slots:
				if int(s_v2) != hero_slot and not picked.has(int(s_v2)): np.append(int(s_v2))
			state["sell_picked"] = np
			on_render.call()
		)
		mk_tb_btn.call("清空", func() -> void: picked.clear(); on_render.call())
		box.add_child(tb)

	var sl_i: int = fl_slots[int(state["sel"])]; var cs := st.crew_slot(sl_i)
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, sl_i); var ship := st.ship(int(sv.get("ship", 0)))
	var stype := st.ship_type(int(ship.get("type", 0)))
	var cost := _repair_cost(sv, stype)
	@warning_ignore("integer_division")
	var val := int(b.ship_price(sl_i) / 2)
	var can_sell := fl_slots.size() > 1
	var is_hs := int(cs.get("captain", -1)) == st.hero_id()
	box.add_child(Uw2ShipyardParts._make_ship_header(b.art, int(ship.get("type", 0)), Uw2TextUtil.clean_text(str(ship.get("name", ""))), "耐久 %d/%d  转向 %d/%d  推进 %d/%d  载货 %d  水手 %d/%d" % [int(sv.get("durability", 0)), int(sv.get("maxDurability", 0)), int(sv.get("turn", 0)), int(stype.get("turn", 0)), int(sv.get("propulsion", 0)), int(stype.get("propulsion", 0)), b.cargo_used(sl_i), int(sv.get("crew", 0)), int(ship.get("maxCrew", 0))]))
	if not can_sell:
		var only_l := Uw2Theme.make_label(b.cap_msg(0xD0), 13, false, Uw2Theme.INK_MUTED)
		only_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		box.add_child(only_l)
	elif is_hs:
		var flag_l := Uw2Theme.make_label(b.cap_msg(0xD2), 13, false, Uw2Theme.INK_MUTED)
		flag_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		box.add_child(flag_l)
		var others := fl_slots.filter(func(s: int) -> bool: return s != sl_i)
		_add_replace_ship_bar(box, st, others, state, on_render, "")

	var act_items: Array = []
	if cost > 0:
		var rbtn := Uw2WorkbenchShell.make_action_button("修理")
		rbtn.pressed.connect(func() -> void:
			if cost > b.money: state["notice"] = b.cap_msg(0xCF); state["toast_ok"] = false; on_render.call(); return
			b.money = b.money - cost; sv["durability"] = int(sv.get("maxDurability", 100))
			sv["turn"] = int(stype.get("turn", 0)); sv["propulsion"] = int(stype.get("propulsion", 0))
			b.fleet_recalc(); if on_panels.is_valid(): on_panels.call()
			state["notice"] = ""; state["toast_ok"] = true; on_render.call()
		)
		act_items.append(Uw2Theme.make_label("%s 金币" % Uw2WorkbenchShell.fmt_num(cost), 13, true, Uw2Theme.SECTION_GOLD))
		act_items.append(rbtn)
	if can_sell:
		var sbtn := Uw2WorkbenchShell.make_action_button("卖船", false)
		sbtn.pressed.connect(func() -> void:
			var bal := b.shipyard_funds(sl_i)
			if bal > Uw2Flags.MAX_CASH: state["notice"] = Uw2ShipyardParts.CASH_LIMIT_MSG; state["toast_ok"] = false; on_render.call(); return
			var recv := int(state["rep_slot"]) if is_hs else -1
			if not is_hs:
				for s in fl_slots:
					if int(st.crew_slot(s).get("captain", -1)) == st.hero_id(): recv = s; break
			if recv < 0 or recv == sl_i: return
			var left_d := b.ship_leftovers(sl_i, recv)
			b.sell_done(sl_i, bal, int(state["rep_slot"]) if is_hs else -1)
			b.compact_slots(); b.fleet_recalc(); if on_panels.is_valid(): on_panels.call()
			state["sel"] = 0; state["rep_slot"] = -1; state["notice"] = ""; state["toast_ok"] = true
			if not left_d.is_empty():
				if on_action.is_valid(): on_action.call({"type": "leftovers", "left": left_d})
				shell.close()
				return
			on_render.call()
		)
		act_items.append(Uw2Theme.make_label("+%s 金币" % Uw2WorkbenchShell.fmt_num(val), 13, true, Uw2Theme.SUCCESS_GREEN))
		act_items.append(sbtn)
	# Batch sell: one click sells every checked ship; the flagship keeps all leftovers.
	if can_sell and sellable_count > 0:
		var batch_val := 0
		for s_bv in picked:
			@warning_ignore("integer_division")
			batch_val += int(b.ship_price(int(s_bv)) / 2)
		var bbtn := Uw2WorkbenchShell.make_action_button("一键卖出 (%d)" % picked.size(), true)
		bbtn.disabled = picked.is_empty() or (b.money + batch_val > Uw2Flags.MAX_CASH)
		if b.money + batch_val > Uw2Flags.MAX_CASH:
			bbtn.tooltip_text = Uw2ShipyardParts.CASH_LIMIT_MSG
		elif not picked.is_empty():
			bbtn.tooltip_text = "卖出：%s" % "、".join(picked.map(func(s_tv: Variant) -> String: return Uw2TextUtil.clean_text(str(st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, int(s_tv)).get("ship", 0))).get("name", "")))))
		bbtn.pressed.connect(func() -> void:
			if picked.is_empty(): return
			var keep := hero_slot if hero_slot >= 0 else int(fl_slots[0])
			var res := b.sell_batch(picked, keep)
			state["sell_picked"] = []; state["sel"] = 0; state["rep_slot"] = -1
			state["notice"] = "卖出 %d 艘，获得 %s 金币" % [int(res["sold"]), Uw2WorkbenchShell.fmt_num(int(res["gained"]))]; state["toast_ok"] = true
			if on_panels.is_valid(): on_panels.call()
			var l_left: Dictionary = res["left"]
			if not l_left.is_empty():
				if on_action.is_valid(): on_action.call({"type": "leftovers", "left": l_left})
				shell.close()
				return
			on_render.call()
		)
		act_items.append(Uw2Theme.make_label("+%s 金币" % Uw2WorkbenchShell.fmt_num(batch_val), 13, true, Uw2Theme.SUCCESS_GREEN))
		act_items.append(bbtn)
	if not act_items.is_empty():
		Uw2WorkbenchShell.add_action_bar(ctx["detail"], act_items)

static func _render_remodel_tab(ctx: Dictionary, lp: Dictionary, ll: Dictionary, ship_label: Label, box: VBoxContainer, fl_slots: Array) -> void:
	var st: Uw2GameState = ctx["st"]
	var state: Dictionary = ctx["state"]
	var on_render: Callable = ctx["render_ref"][0]

	var b_rm: Uw2BuildingsLogic = ctx["b"]
	if int(state["sel"]) >= fl_slots.size(): state["sel"] = maxi(0, fl_slots.size() - 1)
	for i in range(fl_slots.size()):
		var sl_i: int = fl_slots[i]; var sv := Uw2WorldHelpers.hero_or_dock_slot(st, sl_i); var ship := st.ship(int(sv.get("ship", 0)))
		var idx := i
		var sub_rm := "水手 %d/%d  火炮 %d/%d" % [int(sv.get("crew", 0)), int(ship.get("maxCrew", 0)), int(sv.get("guns", 0)), int(ship.get("maxGuns", 0))]
		var flagship := int(st.crew_slot(sl_i).get("captain", -1)) == st.hero_id()
		var btn := Uw2WorkbenchShell.make_ship_list_row(b_rm.art, int(ship.get("type", 0)), Uw2TextUtil.clean_text(str(ship.get("name", ""))), flagship, sub_rm, "", i == int(state["sel"]), func() -> void:
			if idx != int(state["sel"]):
				state["d_crew"] = -1
				state["d_guns"] = -1
			state["sel"] = idx
			on_render.call())
		ll["list"].add_child(btn)
	lp["root"].add_child(ll["scroll"])
	var sub_bar := Uw2WorkbenchShell.make_seg_group(REMODEL_TABS, int(state["rm_sub"]), func(idx: int) -> void:
		state["rm_sub"] = idx
		_try_roll_remodel(ctx)
		on_render.call())
	var detail_box: VBoxContainer = ctx["detail"]["box"]
	detail_box.add_child(sub_bar)
	detail_box.move_child(sub_bar, 0)
	if fl_slots.is_empty():
		return
	var sl_i: int = fl_slots[int(state["sel"])]
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, sl_i)
	var cs := st.crew_slot(sl_i)
	var ship := st.ship(int(sv.get("ship", 0)))
	ship_label.text = Uw2TextUtil.clean_text(str(ship.get("name", "")))
	match int(state["rm_sub"]):
		0: _render_remodel_figurehead(ctx, box, sl_i, cs)
		1: _render_remodel_guns(ctx, box, sl_i, sv, cs, ship)
		2: _render_remodel_ratio(ctx, box, sl_i, sv, cs, ship)
		_:
			box.add_child(Uw2ShipyardParts._make_ship_header(b_rm.art, int(ship.get("type", 0)), ship_label.text, "耐久 %d/%d  容量 %d" % [int(sv.get("durability", 0)), int(sv.get("maxDurability", 0)), int(ship.get("maxCargo", 0))]))
			_render_remodel_rename(ctx, box, ship)

static func _render_remodel_figurehead(ctx: Dictionary, box: VBoxContainer, sl_i: int, cs: Dictionary) -> void:
	var b: Uw2BuildingsLogic = ctx["b"]
	var eco: Dictionary = ctx["eco"]
	var fig_tab: Array = ctx["fig_tab"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]

	var base_fc := _base_fig_count(eco)
	var fcnt := int(state["fig_max"])
	if int(state["fig_slot"]) != sl_i:
		state["fig_slot"] = sl_i
		var eq_f := int(cs.get("figurehead", 0))
		state["sel_fig"] = eq_f if (eq_f >= 1 and eq_f <= fcnt) else 1
	if int(state["sel_fig"]) > fcnt: state["sel_fig"] = 1
	if fcnt > base_fc:
		var r_figs: Array[String] = []
		for v in range(base_fc + 1, fcnt + 1):
			if v < fig_tab.size(): r_figs.append(Uw2TextUtil.clean_text(str(fig_tab[v])))
		box.add_child(Uw2WorkbenchShell.make_speech_box("★ 稀有船首像已出现：%s" % " / ".join(r_figs)))
	var grid := GridContainer.new(); grid.columns = 2; grid.add_theme_constant_override("h_separation", 6); grid.add_theme_constant_override("v_separation", 6)
	for v in range(1, fcnt + 1):
		var fn := str(fig_tab[v]) if v < fig_tab.size() else "#%d" % v
		var p := v * v * 500
		var is_rare_f := v > base_fc
		var fv := v
		grid.add_child(Uw2WorkbenchShell.make_entity_row({
			"name": ("★ " if is_rare_f else "") + fn, "right_text": Uw2WorkbenchShell.fmt_num(p),
			"icon_tex": b.art.get_texture(b.art.figurehead_url(v)) if b.art != null else null, "figurehead": true,
			"pill": {"text": "已装", "tone": "ok"} if int(cs.get("figurehead", 0)) == v else null,
			"selected": int(state["sel_fig"]) == v,
			"on_click": func() -> void: state["sel_fig"] = fv; on_render.call()
		}))
	box.add_child(grid)
	if int(cs.get("figurehead", 0)) != int(state["sel_fig"]):
		var fp := int(state["sel_fig"]) * int(state["sel_fig"]) * 500
		var okb := Uw2WorkbenchShell.make_action_button("船首像")
		okb.pressed.connect(func() -> void:
			if b.money < fp: state["notice"] = b.cap_msg(0xCF); state["toast_ok"] = false; on_render.call(); return
			b.money = b.money - fp; cs["figurehead"] = int(state["sel_fig"])
			if on_panels.is_valid(): on_panels.call()
			state["notice"] = str(fig_tab[int(state["sel_fig"])]); state["toast_ok"] = true; on_render.call()
		)
		Uw2WorkbenchShell.add_action_bar(ctx["detail"], [Uw2Theme.make_label("%s 金币" % Uw2WorkbenchShell.fmt_num(fp), 13, true, Uw2Theme.SECTION_GOLD), okb])

static func _render_remodel_guns(ctx: Dictionary, box: VBoxContainer, sl_i: int, sv: Dictionary, cs: Dictionary, ship: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var eco: Dictionary = ctx["eco"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]

	var guns := _available_guns(st, b, eco, state)
	var specials := _special_guns(st, b, state)
	var cnames := Uw2NameItems.cannon_items(st.is_gaiden)
	var cprices := Uw2PortRules.cannon_prices(st.is_gaiden)
	var current := int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]
	var gun_info := "%d/%d" % [int(sv.get("guns", 0)), int(ship.get("maxGuns", 0))]
	var gun_name := Uw2TextUtil.clean_text(str(cnames[current])) if int(sv.get("guns", 0)) > 0 and current < cnames.size() else ""
	var compact_rg := Uw2WorkbenchShell.is_compact_global()
	if compact_rg:
		var gsum := Uw2Theme.make_label(("火炮 " if gun_name.is_empty() else gun_name + " ") + gun_info, 11, true, Uw2Theme.INK_MUTED)
		box.add_child(gsum)
	else:
		box.add_child(Uw2ShipyardParts._make_ship_header(b.art, int(ship.get("type", 0)), Uw2TextUtil.clean_text(str(ship.get("name", ""))), ("火炮 " if gun_name.is_empty() else gun_name + " ") + gun_info))
	if int(state["gun_slot"]) != sl_i:
		state["gun_slot"] = sl_i
		if int(sv.get("guns", 0)) > 0 and guns.has(current):
			state["sel_gun"] = current
		elif not guns.is_empty():
			state["sel_gun"] = guns[0]
	if not guns.has(int(state["sel_gun"])):
		state["sel_gun"] = guns[0] if not guns.is_empty() else 1
	if not st.is_gaiden and not specials.is_empty():
		var rares: Array[String] = []
		for v in specials:
			if v < cnames.size(): rares.append(Uw2TextUtil.clean_text(str(cnames[v])))
		box.add_child(Uw2WorkbenchShell.make_speech_box("★ 稀有武装已出现：%s" % " / ".join(rares)))
	var grid := GridContainer.new(); grid.columns = 2; grid.add_theme_constant_override("h_separation", 6); grid.add_theme_constant_override("v_separation", 6)
	for v in guns:
		var gn: String = str(cnames[v]) if v < cnames.size() else "#%d" % v
		var up := int(cprices[v]) if v < cprices.size() else 0
		var is_rare := specials.has(v)
		var gv := v
		grid.add_child(Uw2WorkbenchShell.make_entity_row({
			"name": ("★ " if is_rare else "") + gn, "right_text": "%s 金币/门" % Uw2WorkbenchShell.fmt_num(up),
			"pill": {"text": "已装", "tone": "ok"} if current == v and int(sv.get("guns", 0)) > 0 else null,
			"selected": int(state["sel_gun"]) == v,
			"on_click": func() -> void: state["sel_gun"] = gv; on_render.call()
		}))
	box.add_child(grid)
	var sg_idx := int(state["sel_gun"])
	var same := (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]) == sg_idx
	var max_g := int(ship.get("maxGuns", 0)); var cur_g := int(sv.get("guns", 0))
	var room := maxi(0, max_g - cur_g) if same else max_g
	state["gun_qty"] = clampi(int(state["gun_qty"]), 1 if room > 0 else 0, room)
	if room <= 0:
		Uw2WorkbenchShell.add_action_bar(ctx["detail"], [Uw2WorkbenchShell.make_empty_box(b.cap_msg(0x3FD if max_g == 0 else 0x3FC))])
		return
	var up := int(cprices[sg_idx]) if sg_idx < cprices.size() else 0
	var controls := VBoxContainer.new()
	controls.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if compact_rg:
		controls.add_theme_constant_override("separation", 2)
	var sl := HSlider.new()
	sl.min_value = 1
	sl.max_value = room
	sl.value = int(state["gun_qty"])
	controls.add_child(sl)
	var steps := []
	for delta in [-5, -1, 1, 5]:
		var d := int(delta)
		steps.append({"label": "%+d" % d, "on_click": func() -> void: sl.value += d})
	var stepper := Uw2WorkbenchShell.make_stepper(steps)
	if compact_rg:
		for sb_u in stepper.get_meta("step_buttons", []):
			(sb_u as Button).custom_minimum_size = Vector2(24, 21)
			(sb_u as Button).add_theme_font_size_override("font_size", 10)
	var gl := Uw2Theme.make_label("", 11 if compact_rg else 13, true, Uw2Theme.INK_DARK)
	gl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var sync := func(v: float) -> void:
		state["gun_qty"] = int(v)
		gl.text = "%d / %d 门（%s 金币）" % [int(v), room, Uw2WorkbenchShell.fmt_num(int(v) * up)]
		for step in stepper.get_meta("step_buttons"):
			step.disabled = v <= 1 if step.text.begins_with("-") else v >= room
	sl.value_changed.connect(sync)
	sync.call(sl.value)
	var numbers := HBoxContainer.new()
	numbers.add_child(gl)
	numbers.add_child(stepper)
	controls.add_child(numbers)
	var bg := Uw2WorkbenchShell.make_action_button("武装", true, compact_rg)
	bg.pressed.connect(func() -> void:
		var tot := int(state["gun_qty"]) * up
		if tot > b.money: state["notice"] = b.cap_msg(0xCF); state["toast_ok"] = false; on_render.call(); return
		b.money = b.money - tot
		var nq := (cur_g + int(state["gun_qty"])) if same else int(state["gun_qty"])
		sv["guns"] = nq; sv["flags"] = (int(sv.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["CANNON_MASK"]) | sg_idx
		cs["loadTotal"] = b.load_total(sl_i); if on_panels.is_valid(): on_panels.call()
		state["notice"] = "%s × %d" % [str(cnames[sg_idx]), nq]; state["toast_ok"] = true; on_render.call()
	)
	Uw2WorkbenchShell.add_action_bar(ctx["detail"], [controls, bg], compact_rg)

static func _render_remodel_ratio(ctx: Dictionary, box: VBoxContainer, sl_i: int, sv: Dictionary, cs: Dictionary, ship: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_shipyard_action: Callable = ctx["on_shipyard_action"]
	var on_render: Callable = ctx["render_ref"][0]

	var stype := st.ship_type(int(ship.get("type", 0))); var cost := int(stype.get("price", 0))
	box.add_child(Uw2ShipyardParts._make_ship_header(b.art, int(ship.get("type", 0)), Uw2TextUtil.clean_text(str(ship.get("name", ""))), "当前已载 %d/%d" % [b.cargo_used(sl_i), int(ship.get("maxCargo", 0))]))
	_mount_design_and_name(ctx["detail"], box, b, stype, state, "", "", -1, -1, "", on_render, on_shipyard_action, Callable(), int(ship.get("maxCrew", 0)), int(ship.get("maxGuns", 0)))
	var rmb := Uw2WorkbenchShell.make_action_button("积载比例变更")
	rmb.pressed.connect(func() -> void:
		if cost > b.money: state["notice"] = b.cap_msg(0xCF); state["toast_ok"] = false; on_render.call(); return
		var n_cargo := maxi(0, int(stype.get("capacity", 0)) - int(state["d_crew"]) - int(state["d_guns"]))
		if b.cargo_used(sl_i) > n_cargo: state["notice"] = b.cap_msg(0x14); state["toast_ok"] = false; on_render.call(); return
		b.money = b.money - cost; ship["maxCargo"] = n_cargo
		ship["maxCrew"] = int(state["d_crew"]); ship["maxGuns"] = int(state["d_guns"])
		sv["crew"] = mini(int(sv.get("crew", 0)), int(ship["maxCrew"]))
		sv["guns"] = mini(int(sv.get("guns", 0)), int(ship["maxGuns"]))
		if int(sv["guns"]) == 0: sv["flags"] = int(sv.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["CANNON_MASK"]
		cs["loadTotal"] = b.load_total(sl_i); if on_panels.is_valid(): on_panels.call()
		state["notice"] = "%s：载货 %d  水手 %d  火炮 %d" % [Uw2TextUtil.clean_text(str(ship.get("name", ""))), n_cargo, int(state["d_crew"]), int(state["d_guns"])]; state["toast_ok"] = true; on_render.call()
	)
	Uw2WorkbenchShell.add_action_bar(ctx["detail"], [Uw2Theme.make_label("%s 金币" % Uw2WorkbenchShell.fmt_num(cost), 13, true, Uw2Theme.SECTION_GOLD), rmb])

static func _render_remodel_rename(ctx: Dictionary, box: VBoxContainer, ship: Dictionary) -> void:
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]
	var le := LineEdit.new(); le.text = Uw2TextUtil.clean_text(str(ship.get("name", ""))); le.max_length = 12
	var btn := Button.new(); btn.text = "船名变更"; btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
	btn.pressed.connect(func() -> void:
		var nv := Uw2TextUtil.single_line(le.text)
		if nv.is_empty(): return
		ship["name"] = nv; if on_panels.is_valid(): on_panels.call()
		state["notice"] = nv; state["toast_ok"] = true; on_render.call()
	)
	var name_row := HBoxContainer.new()
	name_row.add_child(Uw2Theme.make_label("船名变更", 13, false, Uw2Theme.INK_MUTED))
	le.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	name_row.add_child(le)
	box.add_child(name_row)
	Uw2WorkbenchShell.add_action_bar(ctx["detail"], [btn])

static func _mount_design_and_name(detail: Dictionary, box: VBoxContainer, b: Uw2BuildingsLogic, stype: Dictionary, state: Dictionary, pk: String, def_name: String, list_price: int, trade_slot: int, submit_lbl: String, on_render: Callable, on_action: Callable, on_commit: Callable, init_c: int = -1, init_g: int = -1) -> void:
	if not stype.is_empty():
		var min_c := int(stype.get("minCrew", 1)); var max_c := int(stype.get("maxCrewDiv10", 1)) * 10
		var cap := int(stype.get("capacity", 100)); var max_g_t := int(stype.get("maxGuns", 0))
		if int(state["d_crew"]) < min_c or int(state["d_crew"]) > max_c:
			state["d_crew"] = clampi(init_c if init_c >= 0 else min_c, min_c, max_c)
		var max_ga := maxi(0, mini(max_g_t, cap - int(state["d_crew"])))
		if int(state["d_guns"]) < 0 or int(state["d_guns"]) > max_ga:
			state["d_guns"] = clampi(init_g if init_g >= 0 else 0, 0, max_ga)

		var compact_md := Uw2WorkbenchShell.is_compact_global()
		var dg_pc := PanelContainer.new()
		dg_pc.theme_type_variation = &"SubCardSoft"
		var dg_vb := VBoxContainer.new(); dg_vb.add_theme_constant_override("separation", 5 if compact_md else 8)
		dg_pc.add_child(dg_vb)

		var sum_l := Uw2Theme.make_label("", 11 if compact_md else 13, true, Uw2Theme.INK_DARK)
		dg_vb.add_child(sum_l)

		var csl := HSlider.new(); csl.min_value = min_c; csl.max_value = maxi(min_c, max_c); csl.step = 1; csl.scrollable = false; csl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; csl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var gsl := HSlider.new(); gsl.min_value = 0; gsl.max_value = maxi(1, max_ga); gsl.step = 1; gsl.scrollable = false; gsl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; gsl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var c_val := Uw2Theme.make_label("", 12 if compact_md else 13, true, Uw2Theme.INK_DARK); c_val.custom_minimum_size = Vector2(28 if compact_md else 34, 0); c_val.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		var g_val := Uw2Theme.make_label("", 12 if compact_md else 13, true, Uw2Theme.INK_DARK); g_val.custom_minimum_size = Vector2(28 if compact_md else 34, 0); g_val.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		var sync_d_ref := [Callable()]
		var c_step := Uw2WorkbenchShell.make_stepper([
			{"label": "-10", "on_click": func() -> void: state["d_crew"] = int(state["d_crew"]) - 10; sync_d_ref[0].call()},
			{"label": "-1", "on_click": func() -> void: state["d_crew"] = int(state["d_crew"]) - 1; sync_d_ref[0].call()},
			{"label": "+1", "on_click": func() -> void: state["d_crew"] = int(state["d_crew"]) + 1; sync_d_ref[0].call()},
			{"label": "+10", "on_click": func() -> void: state["d_crew"] = int(state["d_crew"]) + 10; sync_d_ref[0].call()},
		])
		var g_step := Uw2WorkbenchShell.make_stepper([
			{"label": "-5", "on_click": func() -> void: state["d_guns"] = int(state["d_guns"]) - 5; sync_d_ref[0].call()},
			{"label": "-1", "on_click": func() -> void: state["d_guns"] = int(state["d_guns"]) - 1; sync_d_ref[0].call()},
			{"label": "+1", "on_click": func() -> void: state["d_guns"] = int(state["d_guns"]) + 1; sync_d_ref[0].call()},
			{"label": "+5", "on_click": func() -> void: state["d_guns"] = int(state["d_guns"]) + 5; sync_d_ref[0].call()},
		])
		var c_sbs: Array = c_step.get_meta("step_buttons", [])
		var g_sbs: Array = g_step.get_meta("step_buttons", [])
		for sb_u in c_sbs:
			(sb_u as Button).custom_minimum_size = Vector2(28, 22) if compact_md else Vector2(38, (sb_u as Button).custom_minimum_size.y)
			if compact_md: (sb_u as Button).add_theme_font_size_override("font_size", 10)
		for sb_u in g_sbs:
			(sb_u as Button).custom_minimum_size = Vector2(28, 22) if compact_md else Vector2(38, (sb_u as Button).custom_minimum_size.y)
			if compact_md: (sb_u as Button).add_theme_font_size_override("font_size", 10)
		var sync_d := func() -> void:
			var dc := clampi(int(state["d_crew"]), min_c, max_c); state["d_crew"] = dc
			var mg := maxi(0, mini(max_g_t, cap - dc))
			var dg := clampi(int(state["d_guns"]), 0, mg); state["d_guns"] = dg
			csl.set_value_no_signal(dc); csl.editable = max_c > min_c
			gsl.max_value = maxi(1, mg); gsl.set_value_no_signal(dg); gsl.editable = mg > 0
			sum_l.text = "调整后 载货 %d/%d  水手 %d  火炮 %d" % [maxi(0, cap - dc - dg), cap, dc, dg]
			c_val.text = str(dc)
			g_val.text = str(dg)
			if c_sbs.size() >= 4:
				(c_sbs[0] as Button).disabled = dc <= min_c; (c_sbs[1] as Button).disabled = dc <= min_c
				(c_sbs[2] as Button).disabled = dc >= max_c; (c_sbs[3] as Button).disabled = dc >= max_c
			if g_sbs.size() >= 4:
				(g_sbs[0] as Button).disabled = dg <= 0; (g_sbs[1] as Button).disabled = dg <= 0
				(g_sbs[2] as Button).disabled = dg >= mg; (g_sbs[3] as Button).disabled = dg >= mg
		sync_d_ref[0] = sync_d
		csl.value_changed.connect(func(v: float) -> void: state["d_crew"] = int(v); sync_d.call())
		gsl.value_changed.connect(func(v: float) -> void: state["d_guns"] = int(v); sync_d.call())
		sync_d.call()

		var mk_drow := func(lbl_txt: String, sl_node: HSlider, v_lbl: Label, step_node: Control) -> Control:
			if compact_md:
				var dv := VBoxContainer.new(); dv.add_theme_constant_override("separation", 2)
				var top := HBoxContainer.new(); top.add_theme_constant_override("separation", 4); top.alignment = BoxContainer.ALIGNMENT_CENTER
				var dl := Uw2Theme.make_label(lbl_txt, 11, true, Uw2Theme.INK_MUTED); dl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				top.add_child(dl); top.add_child(v_lbl); top.add_child(step_node)
				dv.add_child(top); dv.add_child(sl_node)
				return dv
			var dr := HBoxContainer.new(); dr.add_theme_constant_override("separation", 10); dr.alignment = BoxContainer.ALIGNMENT_CENTER
			var dl := Uw2Theme.make_label(lbl_txt, 12, true, Uw2Theme.INK_MUTED); dl.custom_minimum_size = Vector2(60, 0)
			dr.add_child(dl); dr.add_child(sl_node); dr.add_child(v_lbl); dr.add_child(step_node)
			return dr
		dg_vb.add_child(mk_drow.call("最大水手", csl, c_val, c_step))
		dg_vb.add_child(mk_drow.call("最大火炮", gsl, g_val, g_step))
		box.add_child(dg_pc)

	if list_price >= 0:
		var avail := b.shipyard_funds(trade_slot); var max_o := maxi(0, mini(avail, list_price))
		if str(state["last_pk"]) != pk:
			state["last_pk"] = pk; state["ship_name"] = def_name; state["offer"] = max_o; state["haggle_open"] = false; state["haggle_acc_rand"] = b.rng.random(10)
		var hstats: Array = b.st.hero_person().get("stats", [])
		var s6 := int(hstats[6]) if hstats.size() > 6 else 50
		@warning_ignore("integer_division")
		var floor_p := int(((500 - s6) * list_price) / 500)
		var acc_id := b.role_member(4)
		var has_acc_skill := acc_id >= 0 and (int(b.st.person(acc_id).get("skills", 0)) & Uw2Flags.SkillFlag["ACCOUNTING"]) != 0
		var acc_k := 5 if has_acc_skill else int(state.get("haggle_acc_rand", 5))
		@warning_ignore("integer_division")
		var acc_hint := int(((acc_k + 95) * floor_p) / 100) if acc_id >= 0 else -1
		var hint_offer := mini(list_price, acc_hint) if acc_hint >= 0 else -1
		var name_row := HBoxContainer.new(); name_row.add_theme_constant_override("separation", 10); name_row.alignment = BoxContainer.ALIGNMENT_CENTER
		var nl := Uw2Theme.make_label("新船名", 13, false, Uw2Theme.INK_MUTED)
		var le := LineEdit.new(); le.text = str(state["ship_name"]); le.max_length = 12; le.size_flags_horizontal = Control.SIZE_EXPAND_FILL; le.size_flags_vertical = Control.SIZE_SHRINK_CENTER; le.custom_minimum_size = Vector2(0, 28)
		le.text_changed.connect(func(nt: String) -> void: state["ship_name"] = nt)
		name_row.add_child(nl); name_row.add_child(le); box.add_child(name_row)
		var try_c := func(offer: int) -> void:
			if offer < floor_p:
				if b.rng.random(5) == 0:
					b.st.set_global("dailyFlags", int(b.st.get_global("dailyFlags", 0)) | Uw2Flags.DailyFlag["SHIPYARD_ANGRY"])
					on_action.call({"type": "shipyard_kicked_out"}); return
				state["notice"] = b.cap_msg(0xC6); state["toast_ok"] = false; on_render.call(); return
			if avail < offer: state["notice"] = b.cap_msg(0xEF); state["toast_ok"] = false; on_render.call(); return
			if avail - offer > Uw2Flags.MAX_CASH: state["notice"] = Uw2ShipyardParts.CASH_LIMIT_MSG; state["toast_ok"] = false; on_render.call(); return
			on_commit.call(offer, avail, le.text)
		if not bool(state["haggle_open"]):
			var hb := Button.new(); hb.text = "议价"; Uw2WorkbenchShell.style_btn(hb); hb.disabled = list_price <= 0
			hb.pressed.connect(func() -> void: state["haggle_open"] = true; state["haggle_acc_rand"] = b.rng.random(10); state["offer"] = max_o; on_render.call())
			var bb := Uw2WorkbenchShell.make_action_button(submit_lbl)
			bb.pressed.connect(func() -> void: try_c.call(list_price))
			Uw2WorkbenchShell.add_action_bar(detail, [Uw2Theme.make_label("%s 金币" % Uw2WorkbenchShell.fmt_num(list_price), 13, true, Uw2Theme.SECTION_GOLD), hb, bb])
		else:
			var price_wrap := PanelContainer.new()
			price_wrap.theme_type_variation = &"SubCardSoft"
			var pw_vb := VBoxContainer.new(); pw_vb.add_theme_constant_override("separation", 6)
			price_wrap.add_child(pw_vb)
			var top_line := HBoxContainer.new(); top_line.add_theme_constant_override("separation", 8)
			var p_info := Uw2Theme.make_label("", 13, true, Uw2Theme.INK_DARK); p_info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			p_info.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			top_line.add_child(p_info)
			pw_vb.add_child(top_line)
			state["offer"] = clampi(int(state["offer"]), 0, max_o)
			var hag_prompt := ("%s %s" % [b.cap_msg(0xC3), b.cap_msg(0xC4, [acc_hint])]) if acc_hint >= 0 else b.cap_msg(0xC3)
			p_info.text = hag_prompt
			var offer_readout := Uw2Theme.make_label("", 13, true, Uw2Theme.SECTION_GOLD)
			top_line.add_child(offer_readout)
			var osl := HSlider.new(); osl.min_value = 0; osl.max_value = maxi(1, max_o); osl.step = 1; osl.value = int(state["offer"]); osl.editable = max_o > 0
			var gb := Button.new(); Uw2WorkbenchShell.style_btn(gb, true)
			var sync_o := func(v: int) -> void:
				var nv := clampi(v, 0, max_o)
				state["offer"] = nv; osl.set_value_no_signal(nv)
				offer_readout.text = "%s 金币" % Uw2WorkbenchShell.fmt_num(nv)
				gb.text = submit_lbl
				gb.disabled = avail < list_price and nv <= 0
			osl.value_changed.connect(func(v: float) -> void: sync_o.call(int(v)))
			sync_o.call(int(state["offer"]))
			pw_vb.add_child(osl)
			var hag_items := [{"label": "-5%", "on_click": func() -> void: sync_o.call(maxi(0, int(state["offer"]) - maxi(100, int(list_price * 0.05))))}]
			if acc_hint >= 0:
				hag_items.append({"label": "按提示价", "on_click": func() -> void: sync_o.call(hint_offer)})
			hag_items.append({"label": "原价", "on_click": func() -> void: sync_o.call(max_o)})
			var hag_seg := Uw2WorkbenchShell.make_stepper(hag_items)
			if acc_hint >= 0:
				var hbtns: Array = hag_seg.get_meta("step_buttons", [])
				if hbtns.size() > 1:
					(hbtns[1] as Button).disabled = list_price <= 0 or avail < hint_offer
			gb.pressed.connect(func() -> void: try_c.call(int(state["offer"])))
			Uw2WorkbenchShell.add_action_bar(detail, [hag_seg, gb])
			box.add_child(price_wrap)
