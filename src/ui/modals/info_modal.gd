class_name Uw2InfoModal
extends RefCounted
## Info hub modal

const INFO_TABS := ["舰队与积载", "人物", "发现物", "航海日志"]


static func run_info_hub(parent: Control, cmd: Uw2CommandsLogic, on_panels: Callable, initial_tab: int = 0) -> Uw2WorkbenchShell:
	var b := cmd.b
	var st := b.st
	var shell := Uw2WorkbenchShell.new("情报", "wide")
	parent.add_child(shell)

	var has_ships := func() -> bool: return not b.fleet_slots().is_empty()
	var has_disc := func() -> bool: return not cmd.known_discoveries().is_empty()
	var has_log := func() -> bool: return Uw2WorldHelpers.has_trade_log_entries(st)
	var is_disabled := func(idx: int) -> bool:
		if idx == 0: return not bool(has_ships.call())
		if idx == 2: return not bool(has_disc.call())
		if idx == 3: return not bool(has_log.call())
		return false

	var init_t := initial_tab if (initial_tab >= 0 and initial_tab < INFO_TABS.size()) else (0 if bool(has_ships.call()) else 1)
	var state_box := {
		"tab": init_t,
		"ship_slot": 0,
		"person_idx": 0,
		"sel_good": -1,
		"disc_idx": 0,
		"wage_notice": {},
		"scroll_refs": {},
		"scroll_pos": {},
		"prev_ship_bars": {},
		"prev_person_bars": {},
	}

	var close_fn := func() -> void:
		shell.close()
		if on_panels.is_valid(): on_panels.call()
	shell.set_callbacks(close_fn)

	var redraw_box := [Callable()]
	shell.bind_cleanup(redraw_box)
	var redraw := func() -> void:
		var srefs: Dictionary = state_box["scroll_refs"]
		var spos: Dictionary = state_box["scroll_pos"]
		for sk in srefs.keys():
			if is_instance_valid(srefs[sk]):
				spos[sk] = (srefs[sk] as ScrollContainer).scroll_vertical
		srefs.clear()
		if bool(is_disabled.call(int(state_box["tab"]))):
			state_box["tab"] = 0 if bool(has_ships.call()) else 1
		shell.set_toast("")
		var cur_tab := int(state_box["tab"])
		var specs := []
		for i in range(INFO_TABS.size()):
			var idx := i
			specs.append({
				"label": INFO_TABS[i],
				"active": cur_tab == i,
				"disabled": bool(is_disabled.call(i)),
				"on_click": func() -> void: state_box["tab"] = idx; redraw_box[0].call(),
			})
		shell.set_tabs(specs)
		shell.clear_body()
		if cur_tab == 0:
			_render_fleet_and_cargo_tab(shell, cmd, state_box, redraw_box)
		elif cur_tab == 1:
			_render_person_tab(shell, cmd, state_box, redraw_box)
		elif cur_tab == 2:
			_render_discoveries_tab(shell, cmd, state_box, redraw_box)
		else:
			_render_log_tab(shell, cmd)

	redraw_box[0] = func() -> void: redraw.call()
	redraw.call()
	return shell

static func _build_admiral_summary_card(b: Uw2BuildingsLogic, st: Uw2GameState) -> PanelContainer:
	var fl := Uw2WorldHelpers.hero_fleet(st)
	var adm_v: Variant = fl.get("admiral", null)
	var adm_id := int(adm_v) if adm_v != null else st.hero_id()
	var admiral := st.person(adm_id)
	var wind := absi(((int(st.get_global("portFlags", 0)) & Uw2Flags.SeaWind["DIR_MASK"]) >> 3) - int(fl.get("dir", 0)))
	var best := 10000
	var slow := Uw2WorldHelpers.fleet_ship_slot(fl, 0)
	var sum_sail := 0; var sum_guns := 0; var sum_x := 0; var min_dur := 100
	for i in range(Uw2Flags.FLEET_SHIPS):
		var slot := Uw2WorldHelpers.fleet_ship_slot(fl, i)
		if (int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var ship := st.ship(int(slot.get("ship", 0)))
		var stype := st.ship_type(int(ship.get("type", 0)))
		var min_s := maxi(1, int(stype.get("minCrew", 1)))
		var sail := int(slot.get("crew", 0))
		sum_sail += sail
		var cs := st.crew_slot(i)
		var r8 := int(cs.get("navRatio", 25)); var r9 := int(cs.get("lookRatio", 50))
		var w := b.load_total(i); var maxw := maxi(1, int(stype.get("capacity", 1)))
		var cap_p := st.person(int(cs.get("captain", st.hero_id())))
		var cstats: Array = cap_p.get("stats", [])
		var pd := int(cstats[1]) if cstats.size() > 1 else 50
		var guns := int(slot.get("guns", 0))
		sum_guns += guns
		@warning_ignore("integer_division")
		var deck := mini(300, int(((100 - r9 - r8) * sail) / 100))
		var cg := Uw2BattleData.cannon_gunnery(int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"], st.is_gaiden)
		@warning_ignore("integer_division")
		var g_pow := int((mini(guns, deck) * (2 * int(cg["range"]) + int(cg["hitScale"]))) / 10)
		var dur := int(slot.get("durability", 0))
		sum_x += 2 * dur + g_pow + deck
		var di2 := Uw2PortRules.sailing_wind_factor(wind, int(stype.get("buildLevel", 0))) * int(slot.get("propulsion", 0))
		@warning_ignore("integer_division")
		var q := mini(100, int((r9 * sail) / min_s))
		@warning_ignore("integer_division")
		var cc := mini(150, 180 - mini(180, int((100 * w) / maxw)))
		@warning_ignore("integer_division")
		var di3 := int((int((q * di2) / 100) * cc) / 100)
		@warning_ignore("integer_division")
		var v := mini(30, int((di3 * int(cap_p.get("navLevel", 1))) / 10) + di3)
		@warning_ignore("integer_division")
		var sp := mini(40, int((v * pd) / 75))
		if sp < best: best = sp; slow = slot
		if dur < min_dur: min_dur = dur

	var sum_ab := Uw2WorkbenchShell.make_action_box(6, true)
	var sum_h := HBoxContainer.new(); sum_h.add_theme_constant_override("separation", 12); sum_h.alignment = BoxContainer.ALIGNMENT_CENTER
	sum_h.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, adm_id, 48, 60))
	var adm_col := VBoxContainer.new(); adm_col.add_theme_constant_override("separation", 5)
	var anm := Label.new(); anm.text = Uw2TextUtil.clean_text(str(admiral.get("givenName", "")))
	anm.add_theme_font_override("font", Uw2Theme.build_font(true)); anm.add_theme_font_size_override("font_size", 17)
	adm_col.add_child(anm)
	var atags := HBoxContainer.new(); atags.add_theme_constant_override("separation", 6)
	atags.add_child(Uw2WorkbenchShell.make_pill("航海 Lv.%d" % int(admiral.get("navLevel", 1))))
	atags.add_child(Uw2WorkbenchShell.make_pill("战斗 Lv.%d" % int(admiral.get("battleLevel", 1))))
	adm_col.add_child(atags); sum_h.add_child(adm_col)

	var kgrid := GridContainer.new(); kgrid.columns = 6; kgrid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	kgrid.add_theme_constant_override("h_separation", 8)
	for kp in [
		["舰队转向", str(int(slow.get("turn", 0))), false],
		["舰队推进", str(int(slow.get("propulsion", 0))), false],
		["最低耐久", str(min_dur), min_dur < 40],
		["水手总数", "%d 名" % sum_sail, false],
		["总炮门数", "%d 门" % sum_guns, false],
		["舰队战力", str(sum_x), false],
	]:
		kgrid.add_child(Uw2WorkbenchShell.make_mini_kpi(str(kp[0]), str(kp[1]), Uw2Theme.DANGER_RED if bool(kp[2]) else Uw2Theme.INK_DARK))
	sum_h.add_child(kgrid); sum_ab["box"].add_child(sum_h)
	return sum_ab["panel"]

static func _collect_fleet_cargo(st: Uw2GameState) -> Dictionary:
	var totals := {}; var good_order: Array[int] = []; var per_ship := {}; var total_goods_count := 0
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.hero_or_dock_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var sname := Uw2TextUtil.clean_text(str(st.ship(int(sv.get("ship", 0))).get("name", "")))
		var cs := st.crew_slot(i)
		var cg: Array = cs.get("cargoGoods", []); var ca: Array = cs.get("cargoAmts", [])
		for j in range(Uw2Flags.CARGO_SLOTS):
			if j >= cg.size() or cg[j] == null: continue
			var g := int(cg[j]); var amt := int(ca[j]) if j < ca.size() else 0
			total_goods_count += amt
			if not totals.has(g):
				totals[g] = 0; good_order.append(g); per_ship[g] = []
			totals[g] = int(totals[g]) + amt
			var plist: Array = per_ship[g]; var found := false
			for pe in plist:
				if str(pe["shipName"]) == sname:
					pe["amt"] = int(pe["amt"]) + amt; found = true; break
			if not found:
				plist.append({"shipName": sname, "amt": amt})
	return {"totals": totals, "order": good_order, "per_ship": per_ship, "total_count": total_goods_count}

static func _append_ship_detail_cards(rcol: VBoxContainer, cmd: Uw2CommandsLogic, state_box: Dictionary, cur_slot: int, redraw_box: Array) -> void:
	var b := cmd.b; var st := b.st
	var si := cmd.ship_info(cur_slot); var meta: Dictionary = si["meta"]
	var top_ab := Uw2WorkbenchShell.make_action_box(6, true)
	var top_h := HBoxContainer.new(); top_h.add_theme_constant_override("separation", 10); top_h.alignment = BoxContainer.ALIGNMENT_CENTER
	var surl := b.art.ship_url(int(si["typeId"]))
	if not surl.is_empty():
		top_h.add_child(Uw2Theme.make_framed_image(b.art.get_texture(surl), Vector2(102, 72), 6, 1)["frame"])
	var fhid := int(si.get("figureheadId", 0))
	if fhid > 0:
		var furl := b.art.figurehead_url(fhid)
		if not furl.is_empty():
			top_h.add_child(Uw2Theme.make_framed_image(b.art.get_texture(furl), Vector2(58, 58), 6, 1)["frame"])
	var sups: Array = si.get("supplies", [0, 0, 0, 0])
	var sup_grid := GridContainer.new(); sup_grid.columns = 4; sup_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sup_grid.size_flags_vertical = Control.SIZE_SHRINK_CENTER; sup_grid.add_theme_constant_override("h_separation", 8)
	var info_sup_names := ["水", "粮食", "物资", "炮弹"]
	for k in range(4):
		var spc := PanelContainer.new(); spc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; spc.theme_type_variation = &"MiniKpiCard"
		var shb := HBoxContainer.new(); shb.alignment = BoxContainer.ALIGNMENT_CENTER
		var slb := Label.new(); slb.text = info_sup_names[k]; slb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		slb.add_theme_font_size_override("font_size", 12); slb.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var svl := Label.new(); svl.text = str(int(sups[k]))
		svl.add_theme_font_override("font", Uw2Theme.build_font(true)); svl.add_theme_font_size_override("font_size", 16); svl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		shb.add_child(slb); shb.add_child(svl); spc.add_child(shb); sup_grid.add_child(spc)
	top_h.add_child(sup_grid); top_ab["box"].add_child(top_h); rcol.add_child(top_ab["panel"])

	var bsplit := Uw2WorkbenchShell.make_split(0.48)
	var info_ab := Uw2WorkbenchShell.make_action_box(6, true); info_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var ib: VBoxContainer = info_ab["box"]
	var sh_h := HBoxContainer.new(); sh_h.add_theme_constant_override("separation", 8)
	var snm := Label.new(); snm.text = str(meta["shipTitle"]); snm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	snm.add_theme_font_override("font", Uw2Theme.build_font(true)); snm.add_theme_font_size_override("font_size", 17)
	sh_h.add_child(snm); sh_h.add_child(Uw2WorkbenchShell.make_pill(str(meta["shipClass"]))); ib.add_child(sh_h)
	var lp_v := int(meta["loadPct"])
	var gun_v := "%s · %d/%d 门（%d）" % [str(meta["cannonName"]), int(meta["guns"]), int(meta["maxGuns"]), int(meta["gunWeight"])] if bool(meta["hasCannon"]) else str(meta["cannonName"])
	var meta_rows := [
		["船长", str(meta["captainName"]) if not str(meta["captainName"]).is_empty() else "—", Uw2Theme.INK_DARK],
		["武装", gun_v, Uw2Theme.INK_DARK],
		["水手分工", "驾驶 %d · 瞭望 %d · 甲板 %d" % [int(meta["driveCrew"]), int(meta["watchCrew"]), int(meta["deckCrew"])], Uw2Theme.INK_DARK],
		["必要水手", "%d 名" % int(meta["minCrew"]), Uw2Theme.DANGER_RED if int(meta["curCrew"]) < int(meta["minCrew"]) else Uw2Theme.INK_DARK],
		["积载率", "%d%%" % lp_v, Uw2Theme.DANGER_RED if lp_v >= 80 else (Uw2Theme.DIALOG_ARROW if lp_v > 30 else Uw2Theme.INK_DARK)],
		["航速", "%d 节" % int(meta["speedKt"]), Uw2Theme.INK_DARK],
	]
	for mi in range(meta_rows.size()):
		if mi > 0: ib.add_child(Uw2WorkbenchShell.make_dashed_divider())
		ib.add_child(Uw2WorkbenchShell.make_kv_row(str(meta_rows[mi][0]), str(meta_rows[mi][1]), meta_rows[mi][2]))

	var bar_ab := Uw2WorkbenchShell.make_action_box(6, true); bar_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var bb: VBoxContainer = bar_ab["box"]; var prev_sb: Dictionary = state_box["prev_ship_bars"]; var next_sb := {}
	for br_v in si["bars"]:
		var br: Dictionary = br_v; var lbl_s := str(br["label"])
		var cur := int(br["cur"]); var mx := maxi(1, int(br["max"]))
		var ratio := clampf(float(cur) / float(mx), 0.0, 1.0)
		var from_r := float(prev_sb.get(lbl_s, -1.0)); next_sb[lbl_s] = ratio
		var bv := VBoxContainer.new(); bv.add_theme_constant_override("separation", 3)
		bv.add_child(Uw2WorkbenchShell.make_kv_row(lbl_s, "%d / %d" % [cur, mx]))
		bv.add_child(Uw2WorkbenchShell.make_bar(ratio, "", 7, from_r)); bb.add_child(bv)
	state_box["prev_ship_bars"] = next_sb
	bsplit.add_child(info_ab["panel"]); bsplit.add_child(bar_ab["panel"]); rcol.add_child(bsplit)

	var c_ab := Uw2WorkbenchShell.make_action_box(6)
	var cs := st.crew_slot(cur_slot); var cg: Array = cs.get("cargoGoods", []); var ca: Array = cs.get("cargoAmts", [])
	var sc_items := []; var sc_tot := 0
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k >= cg.size() or cg[k] == null: continue
		var amt := int(ca[k]) if k < ca.size() else 0
		sc_items.append({"g": int(cg[k]), "amt": amt}); sc_tot += amt
	var ch_h := HBoxContainer.new(); ch_h.add_theme_constant_override("separation", 8)
	var chl := Label.new(); chl.text = "本船积载货物"; chl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	chl.add_theme_font_size_override("font_size", 12); chl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	ch_h.add_child(chl); ch_h.add_child(Uw2WorkbenchShell.make_pill(("%d 种 · %d 箱" % [sc_items.size(), sc_tot]) if not sc_items.is_empty() else "空舱"))
	c_ab["box"].add_child(ch_h)
	if sc_items.is_empty():
		var dash := Label.new(); dash.text = "—"; dash.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); c_ab["box"].add_child(dash)
	else:
		var cgrid := HFlowContainer.new(); cgrid.add_theme_constant_override("h_separation", 6); cgrid.add_theme_constant_override("v_separation", 6)
		for it in sc_items:
			var gid := int(it["g"])
			var gb := Button.new(); gb.text = "%s ×%d" % [b.goods_name(gid), int(it["amt"])]
			Uw2WorkbenchShell.style_btn(gb, gid == int(state_box["sel_good"]), true)
			gb.pressed.connect(func() -> void: state_box["sel_good"] = gid; redraw_box[0].call())
			cgrid.add_child(gb)
		c_ab["box"].add_child(cgrid)
	rcol.add_child(c_ab["panel"])

static func _build_fleet_cargo_summary_card(cmd: Uw2CommandsLogic, cargo: Dictionary, state_box: Dictionary, redraw_box: Array) -> PanelContainer:
	var b := cmd.b; var st := b.st
	var totals: Dictionary = cargo["totals"]; var good_order: Array = cargo["order"]; var per_ship: Dictionary = cargo["per_ship"]
	var fc_ab := Uw2WorkbenchShell.make_action_box(6); var fcb: VBoxContainer = fc_ab["box"]
	var fch := HBoxContainer.new(); fch.add_theme_constant_override("separation", 8)
	var fcl := Label.new(); fcl.text = "全舰队积载汇总与行情"; fcl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	fcl.add_theme_font_size_override("font_size", 12); fcl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	fch.add_child(fcl); fch.add_child(Uw2WorkbenchShell.make_pill(("共 %d 种 · %d 箱" % [good_order.size(), int(cargo["total_count"])]) if not good_order.is_empty() else "无交易品"))
	fcb.add_child(fch)
	if good_order.is_empty():
		var e_l := Label.new(); e_l.text = "全舰队当前未装载任何交易品。"; e_l.add_theme_font_size_override("font_size", 13); e_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		fcb.add_child(e_l)
		return fc_ab["panel"]
	var chips := HFlowContainer.new(); chips.add_theme_constant_override("h_separation", 6); chips.add_theme_constant_override("v_separation", 6)
	for g in good_order:
		var gid := int(g)
		var cb := Button.new(); cb.text = "%s ×%d" % [b.goods_name(gid), int(totals[gid])]
		Uw2WorkbenchShell.style_btn(cb, gid == int(state_box["sel_good"]), true)
		cb.pressed.connect(func() -> void: state_box["sel_good"] = gid; redraw_box[0].call())
		chips.add_child(cb)
	fcb.add_child(chips)
	var ag := int(state_box["sel_good"])
	if ag >= 0 and per_ship.has(ag):
		var drow := HFlowContainer.new(); drow.add_theme_constant_override("h_separation", 6)
		var dl := Label.new(); dl.text = "分船分布"; dl.add_theme_font_size_override("font_size", 12); dl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		drow.add_child(dl)
		for pe in per_ship[ag]:
			drow.add_child(Uw2WorkbenchShell.make_pill("%s ×%d" % [str(pe["shipName"]), int(pe["amt"])]))
		fcb.add_child(drow)
		var bp_name := Uw2TextUtil.clean_text(str(st.port(cmd.best_port(ag)).get("name", "")))
		var gname := b.goods_name(ag); var hero := st.hero_person(); var remarks := []
		if (int(hero.get("skills", 0)) & Uw2Flags.SkillFlag["ACCOUNTING"]) != 0:
			remarks.append({"pid": st.hero_id(), "text": b.cap_msg(Uw2MessageId.GOODS_BEST_PRICE_KNOWN, [gname, bp_name])})
		else:
			for i in range(Uw2Flags.PARTY_SLOTS):
				var cid_v: Variant = st.party_crew(i)
				if cid_v == null: continue
				var cid := int(cid_v); var cp := st.person(cid)
				if int(cp.get("role", 0)) != 4: continue
				var txt := b.cap_msg(Uw2MessageId.GOODS_BEST_PRICE_REMEMBERED, [gname, bp_name]) if (int(cp.get("skills", 0)) & Uw2Flags.SkillFlag["ACCOUNTING"]) != 0 else b.cap_msg(Uw2MessageId.GOODS_BEST_PRICE_UNKNOWN, [gname])
				remarks.append({"pid": cid, "text": txt})
		for rm in remarks:
			var qr := HBoxContainer.new(); qr.add_theme_constant_override("separation", 10); qr.alignment = BoxContainer.ALIGNMENT_CENTER
			qr.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, int(rm["pid"]), 40, 50))
			var qt := Label.new(); qt.text = str(rm["text"]); qt.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			qt.size_flags_horizontal = Control.SIZE_EXPAND_FILL; qt.add_theme_font_size_override("font_size", 13)
			qr.add_child(qt); fcb.add_child(qr)
		if remarks.is_empty():
			var nr := Label.new(); nr.text = "暂无会计技能成员，无法推算最高价卖出港口。"; nr.add_theme_font_size_override("font_size", 13); nr.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			fcb.add_child(nr)
	return fc_ab["panel"]

static func _render_fleet_and_cargo_tab(shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic, state_box: Dictionary, redraw_box: Array) -> void:
	var b := cmd.b; var st := b.st
	shell.body_vbox.add_child(_build_admiral_summary_card(b, st))

	var slots := b.fleet_slots()
	state_box["ship_slot"] = clampi(int(state_box["ship_slot"]), 0, maxi(0, slots.size() - 1))
	var cargo := _collect_fleet_cargo(st)
	var good_order: Array = cargo["order"]
	if good_order.is_empty():
		state_box["sel_good"] = -1
	elif not (cargo["totals"] as Dictionary).has(int(state_box["sel_good"])):
		state_box["sel_good"] = good_order[0]

	var split := Uw2WorkbenchShell.make_split(0.34)
	var lp := Uw2WorkbenchShell.make_pane("舰队船只 (%d)" % slots.size(), 0.78)
	var sc := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc["list"]
	for i in range(slots.size()):
		var sl := int(slots[i]); var sv := Uw2WorldHelpers.hero_or_dock_slot(st, sl); var sh := st.ship(int(sv.get("ship", 0)))
		var used := b.cargo_used(sl); var max_c := int(sh.get("maxCargo", 0)); var free_c := maxi(0, max_c - used)
		var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state_box["ship_slot"]), func() -> void: state_box["ship_slot"] = idx; redraw_box[0].call())
		btn.text = ""; btn.custom_minimum_size = Vector2(0, 62)
		var rhb := HBoxContainer.new(); rhb.set_anchors_preset(Control.PRESET_FULL_RECT)
		rhb.offset_left = 12; rhb.offset_right = -12; rhb.offset_top = 6; rhb.offset_bottom = -6
		rhb.add_theme_constant_override("separation", 8); rhb.alignment = BoxContainer.ALIGNMENT_CENTER; rhb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var lv := VBoxContainer.new(); lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; lv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		lv.add_theme_constant_override("separation", 3); lv.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var th := HBoxContainer.new(); th.add_theme_constant_override("separation", 6); th.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var sn := Label.new(); sn.text = Uw2TextUtil.clean_text(str(sh.get("name", "")))
		sn.add_theme_font_override("font", Uw2Theme.build_font(true)); sn.add_theme_font_size_override("font_size", 14)
		sn.add_theme_color_override("font_color", Uw2Theme.INK_DARK); sn.mouse_filter = Control.MOUSE_FILTER_IGNORE; th.add_child(sn)
		if i == 0:
			var fp := Uw2WorkbenchShell.make_pill("旗舰", "gold"); fp.mouse_filter = Control.MOUSE_FILTER_IGNORE; th.add_child(fp)
		var sb_l := Label.new()
		sb_l.text = "耐久 %d/%d · 水手 %d · 炮 %d" % [int(sv.get("durability", 0)), int(sv.get("maxDurability", 0)), int(sv.get("crew", 0)), int(sv.get("guns", 0))]
		sb_l.add_theme_font_size_override("font_size", 11); sb_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); sb_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
		lv.add_child(th); lv.add_child(sb_l)
		var rv := VBoxContainer.new(); rv.size_flags_vertical = Control.SIZE_SHRINK_CENTER; rv.add_theme_constant_override("separation", 3); rv.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var r1 := Label.new(); r1.text = "载 %d/%d" % [used, max_c]; r1.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		r1.add_theme_font_override("font", Uw2Theme.build_font(true)); r1.add_theme_font_size_override("font_size", 13)
		r1.add_theme_color_override("font_color", Uw2Theme.INK_DARK); r1.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var r2 := Label.new(); r2.text = "空余 %d" % free_c; r2.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		r2.add_theme_font_size_override("font_size", 11); r2.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); r2.mouse_filter = Control.MOUSE_FILTER_IGNORE
		rv.add_child(r1); rv.add_child(r2); rhb.add_child(lv); rhb.add_child(rv); btn.add_child(rhb); lst.add_child(btn)
	lp["root"].add_child(sc["scroll"])
	(state_box["scroll_refs"] as Dictionary)["fleet_l"] = sc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int((state_box["scroll_pos"] as Dictionary).get("fleet_l", 0)))

	var rp := Uw2WorkbenchShell.make_pane("", 1.48)
	var rsc := ScrollContainer.new()
	rsc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; rsc.size_flags_vertical = Control.SIZE_EXPAND_FILL; rsc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var rcol := VBoxContainer.new(); rcol.size_flags_horizontal = Control.SIZE_EXPAND_FILL; rcol.add_theme_constant_override("separation", 8)
	rsc.add_child(rcol)
	if not slots.is_empty():
		_append_ship_detail_cards(rcol, cmd, state_box, int(slots[int(state_box["ship_slot"])]), redraw_box)
	rcol.add_child(_build_fleet_cargo_summary_card(cmd, cargo, state_box, redraw_box))
	rp["root"].add_child(rsc)
	(state_box["scroll_refs"] as Dictionary)["fleet_r"] = rsc
	Uw2WorkbenchShell.restore_scroll_pos(rsc, int((state_box["scroll_pos"] as Dictionary).get("fleet_r", 0)))
	split.add_child(lp["root"]); split.add_child(rp["root"]); shell.body_vbox.add_child(split)

static func _render_person_tab(shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic, state_box: Dictionary, redraw_box: Array) -> void:
	var b := cmd.b
	var st := b.st
	var pids := b.hero_and_crew()
	if pids.is_empty():
		return
	state_box["person_idx"] = clampi(int(state_box["person_idx"]), 0, pids.size() - 1)
	var pid := int(pids[int(state_box["person_idx"])])

	var split := Uw2WorkbenchShell.make_split(0.32)
	var lp := Uw2WorkbenchShell.make_pane("舰队人物", 0.72)
	var sc := Uw2WorkbenchShell.make_list_scroll()
	var lst: VBoxContainer = sc["list"]
	for i in range(pids.size()):
		var p := int(pids[i]); var pv := st.person(p)
		var g_n := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
		var f_n := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
		var full := ("%s·%s" % [g_n, f_n]) if not f_n.is_empty() else g_n
		var role_txt := cmd.crew_role_label(p)
		var sub_txt := role_txt if p == st.hero_id() else ("%s · 忠诚 %d" % [role_txt, int(pv.get("loyalty", 50))])
		var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state_box["person_idx"]), func() -> void:
			state_box["person_idx"] = idx; redraw_box[0].call()
		)
		btn.custom_minimum_size = Vector2(0, 62)
		var hb := HBoxContainer.new(); hb.set_anchors_preset(Control.PRESET_FULL_RECT)
		hb.offset_left = 10; hb.offset_right = -10; hb.add_theme_constant_override("separation", 10)
		hb.alignment = BoxContainer.ALIGNMENT_CENTER; hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		hb.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, p, 36, 45))
		var tv := VBoxContainer.new()
		tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		tv.alignment = BoxContainer.ALIGNMENT_CENTER
		tv.add_theme_constant_override("separation", 2)
		tv.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var l1 := Label.new(); l1.text = full
		l1.add_theme_font_override("font", Uw2Theme.build_font(true))
		l1.add_theme_font_size_override("font_size", 14); l1.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var l2 := Label.new(); l2.text = sub_txt; l2.add_theme_font_size_override("font_size", 12); l2.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); l2.mouse_filter = Control.MOUSE_FILTER_IGNORE
		tv.add_child(l1); tv.add_child(l2); hb.add_child(tv); btn.add_child(hb)
		lst.add_child(btn)
	lp["root"].add_child(sc["scroll"])
	(state_box["scroll_refs"] as Dictionary)["person_l"] = sc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int((state_box["scroll_pos"] as Dictionary).get("person_l", 0)))

	var rp := Uw2WorkbenchShell.make_pane("", 1.45)
	var pi := cmd.person_info(pid, 1)
	var meta: Dictionary = pi["meta"]
	var card_split := Uw2WorkbenchShell.make_split(0.48)
	card_split.size_flags_vertical = Control.SIZE_SHRINK_BEGIN

	var left_ab := Uw2WorkbenchShell.make_action_box(10); left_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var lb: VBoxContainer = left_ab["box"]
	var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 14); head.alignment = BoxContainer.ALIGNMENT_BEGIN
	var head_ava := Uw2WorkbenchShell.make_person_portrait(b.art, st, pid, 76, 95)
	head_ava.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	head.add_child(head_ava)
	var hcol := VBoxContainer.new(); hcol.size_flags_horizontal = Control.SIZE_EXPAND_FILL; hcol.size_flags_vertical = Control.SIZE_SHRINK_BEGIN; hcol.add_theme_constant_override("separation", 6)
	var fnm := Label.new(); fnm.text = str(meta["fullName"]); fnm.add_theme_font_override("font", Uw2Theme.build_font(true)); fnm.add_theme_font_size_override("font_size", 17)
	hcol.add_child(fnm)
	var tags := HFlowContainer.new(); tags.add_theme_constant_override("h_separation", 6); tags.add_theme_constant_override("v_separation", 4)
	tags.add_child(Uw2WorkbenchShell.make_pill("%d 岁" % int(meta["age"])))
	if not str(meta.get("roleLabel", "")).is_empty():
		tags.add_child(Uw2WorkbenchShell.make_pill(str(meta["roleLabel"]), "gold"))
	if not str(meta.get("shipName", "")).is_empty():
		tags.add_child(Uw2WorkbenchShell.make_pill(str(meta["shipName"])))
	hcol.add_child(tags); head.add_child(hcol); lb.add_child(head)

	if pid == st.hero_id():
		var hd := st.get_hero_data()
		var flbl := Label.new(); flbl.text = "声望"; flbl.add_theme_font_size_override("font_size", 12); flbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		lb.add_child(flbl)
		lb.add_child(Uw2WorkbenchShell.make_kv_row("贸易声望", str(int(hd.get("tradeFame", 0)))))
		lb.add_child(Uw2WorkbenchShell.make_kv_row("海盗声望", str(int(hd.get("pirateFame", 0)))))
		lb.add_child(Uw2WorkbenchShell.make_kv_row("冒险声望", str(int(hd.get("adventureFame", 0)))))
	else:
		var wlbl := Label.new(); wlbl.text = "酬金设置"; wlbl.add_theme_font_size_override("font_size", 12); wlbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		lb.add_child(wlbl)
		_mount_mate_wage_form(lb, cmd, pid, state_box, redraw_box)

	var right_ab := Uw2WorkbenchShell.make_action_box(8); right_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var rb: VBoxContainer = right_ab["box"]
	var sgrid := GridContainer.new(); sgrid.columns = 2; sgrid.add_theme_constant_override("h_separation", 12); sgrid.add_theme_constant_override("v_separation", 6)
	var prev_pb: Dictionary = state_box["prev_person_bars"]
	var next_pb := {}
	for sv in pi["stats"]:
		var sd: Dictionary = sv; var val := int(sd["val"]); var slbl := str(sd["label"])
		var ratio := clampf(float(val) / 100.0, 0.0, 1.0)
		var from_r := float(prev_pb.get(slbl, -1.0))
		next_pb[slbl] = ratio
		var sc_col := VBoxContainer.new(); sc_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sc_col.add_theme_constant_override("separation", 3)
		sc_col.add_child(Uw2WorkbenchShell.make_kv_row(slbl, str(val)))
		sc_col.add_child(Uw2WorkbenchShell.make_bar(ratio, "" if val >= 80 else "green", 8, from_r))
		sgrid.add_child(sc_col)
	state_box["prev_person_bars"] = next_pb
	rb.add_child(sgrid)
	if bool(meta["isHero"]) and not str(meta.get("titleLabel", "")).is_empty():
		var tv := str(meta.get("titleValue", ""))
		rb.add_child(Uw2WorkbenchShell.make_kv_row(str(meta["titleLabel"]), tv if not tv.is_empty() else "无", Uw2Theme.SECTION_GOLD))
	elif meta.get("salary", null) != null:
		rb.add_child(Uw2WorkbenchShell.make_kv_row("酬金", "%d 金币" % int(meta["salary"]), Uw2Theme.SECTION_GOLD))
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
	var skl := Label.new(); skl.text = "技能"; skl.add_theme_font_size_override("font_size", 12); skl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	rb.add_child(skl)
	var sk_flow := HFlowContainer.new(); sk_flow.add_theme_constant_override("h_separation", 6); sk_flow.add_theme_constant_override("v_separation", 4)
	for skv in meta["skills"]:
		var sk: Dictionary = skv
		sk_flow.add_child(Uw2WorkbenchShell.make_skill_pill(str(sk["label"]), bool(sk["owned"])))
	rb.add_child(sk_flow)

	card_split.add_child(left_ab["panel"]); card_split.add_child(right_ab["panel"])
	rp["root"].add_child(card_split)
	split.add_child(lp["root"]); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)

static func _mount_mate_wage_form(box: VBoxContainer, cmd: Uw2CommandsLogic, pid: int, state_box: Dictionary, redraw_box: Array) -> void:
	var b := cmd.b
	var terms := cmd.wage_terms(pid)
	var cur_w := int(terms["current"])
	var max_w := int(terms["max"])
	var cur_loy := int(terms["person"].get("loyalty", 50))
	var notices: Dictionary = state_box["wage_notice"]
	var saved_notice := str(notices.get(pid, ""))

	var loy_row := HBoxContainer.new()
	var loy_k := Label.new(); loy_k.text = "忠诚"; loy_k.size_flags_horizontal = Control.SIZE_EXPAND_FILL; loy_k.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var loy_v := Label.new(); loy_v.text = str(cur_loy)
	loy_row.add_child(loy_k); loy_row.add_child(loy_v); box.add_child(loy_row)
	box.add_child(Uw2WorkbenchShell.make_kv_row("当前酬金", str(cur_w)))

	var sp_txt := (saved_notice if not saved_notice.is_empty() else b.cap_msg(Uw2MessageId.CREW_SALARY_UNNECESSARY)) if bool(terms["locked"]) else (saved_notice if not saved_notice.is_empty() else cmd.wage_prompt_text(pid))
	var sp_box := Uw2WorkbenchShell.make_speech_box(sp_txt)
	box.add_child(sp_box)
	if bool(terms["locked"]):
		return

	var draft := [mini(cur_w, max_w)]
	var sl := HSlider.new(); sl.min_value = cur_w; sl.max_value = maxi(cur_w + 10, max_w); sl.step = 10; sl.value = draft[0]
	var reset_btn := Button.new(); reset_btn.text = "重置"; Uw2WorkbenchShell.style_btn(reset_btn, false, true)
	var ok_btn := Button.new(); ok_btn.text = "确定"; Uw2WorkbenchShell.style_btn(ok_btn, true, true)
	var sync_preview_ref := [Callable()]
	var inp := Uw2WorkbenchShell.make_num_input(draft[0], 0, max_w, func(v: int) -> void:
		sl.set_value_no_signal(clampi(v, cur_w, max_w))
		if sync_preview_ref[0].is_valid(): sync_preview_ref[0].call(v)
	)
	inp.custom_minimum_size = Vector2(88, 30)

	var sync_preview := func(v: int) -> void:
		draft[0] = v
		var offer: Variant = Uw2Economy.calc_wage_raise(cur_w, float(v), max_w, cur_loy)
		loy_v.text = ("%d → %d" % [cur_loy, int(offer["loyalty"])]) if offer is Dictionary else str(cur_loy)
		reset_btn.disabled = v == cur_w
	sync_preview_ref[0] = sync_preview
	var sync_draft := func(desired: int) -> void:
		var cl := clampi(desired, cur_w, max_w)
		sl.set_value_no_signal(cl)
		var set_fn: Callable = inp.get_meta("set_num_val")
		if set_fn.is_valid(): set_fn.call(cl)
		sync_preview.call(cl)

	sl.value_changed.connect(func(v: float) -> void: sync_draft.call(int(v)))
	box.add_child(sl)

	var crow := HBoxContainer.new(); crow.add_theme_constant_override("separation", 8); crow.alignment = BoxContainer.ALIGNMENT_CENTER
	crow.add_child(inp)
	@warning_ignore("integer_division")
	var max_loy_w := mini(max_w, cur_w + int(ceil(float(maxi(0, 100 - cur_loy) * 5) / 10.0)) * 10)
	crow.add_child(Uw2WorkbenchShell.make_stepper([
		{"label": "+10", "on_click": func() -> void: sync_draft.call(draft[0] + 10)},
		{"label": "+50", "on_click": func() -> void: sync_draft.call(draft[0] + 50)},
		{"label": "+100", "on_click": func() -> void: sync_draft.call(draft[0] + 100)},
		{"label": "满忠诚", "on_click": func() -> void: sync_draft.call(max_loy_w)},
	]))
	box.add_child(crow)

	var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 8)
	reset_btn.pressed.connect(func() -> void: sync_draft.call(cur_w))
	ok_btn.pressed.connect(func() -> void:
		var v := int(draft[0])
		if not (Uw2Economy.calc_wage_raise(cur_w, float(v), max_w, cur_loy) is Dictionary):
			notices[pid] = b.cap_msg(Uw2MessageId.SALARY_TOO_LOW)
			redraw_box[0].call()
			return
		if cmd.apply_wage(terms, v):
			notices[pid] = b.cap_msg(Uw2MessageId.THANK_FOR_SALARY)
		redraw_box[0].call()
	)
	arow.add_child(reset_btn); arow.add_child(ok_btn); box.add_child(arow)
	sync_preview.call(draft[0])

static func _render_discoveries_tab(shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic, state_box: Dictionary, redraw_box: Array) -> void:
	var b := cmd.b
	var st := b.st
	var ids := cmd.known_discoveries()
	if ids.is_empty():
		return
	state_box["disc_idx"] = clampi(int(state_box["disc_idx"]), 0, ids.size() - 1)
	var cur_d := int(ids[int(state_box["disc_idx"])])

	var split := Uw2WorkbenchShell.make_split(0.36)
	var lp := Uw2WorkbenchShell.make_pane("", 0.82)
	var sc := Uw2WorkbenchShell.make_list_scroll()
	var lst: VBoxContainer = sc["list"]
	for i in range(ids.size()):
		var did := int(ids[i])
		var rec := Uw2ColonyAssets.colony_entry(st, cmd.gaiden_assets, did)
		var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state_box["disc_idx"]), func() -> void:
			state_box["disc_idx"] = idx; redraw_box[0].call()
		)
		Uw2WorkbenchShell.fill_row_card_lr(btn, str(rec.get("name", "")))
		lst.add_child(btn)
	lp["root"].add_child(sc["scroll"])
	(state_box["scroll_refs"] as Dictionary)["disc_l"] = sc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int((state_box["scroll_pos"] as Dictionary).get("disc_l", 0)))

	var rp := Uw2WorkbenchShell.make_pane("", 1.35)
	var ab := Uw2WorkbenchShell.make_action_box(10)
	var bx: VBoxContainer = ab["box"]
	var disc := st.discovery(cur_d)
	var rec2 := Uw2ColonyAssets.colony_entry(st, cmd.gaiden_assets, cur_d)
	var imp := Uw2MenuItems.get_menu(Uw2Flags.MenuId["ITEM_GRADES"])

	var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 16); head.alignment = BoxContainer.ALIGNMENT_CENTER
	var durl := b.art.discovery_url(int(rec2.get("icon", 0)))
	if not durl.is_empty():
		var dtex := b.art.get_texture(durl)
		if dtex != null:
			var df := Uw2Theme.make_framed_image(dtex, Vector2(96, 96), 8, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
			head.add_child(df["frame"])
	var meta_v := VBoxContainer.new(); meta_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL; meta_v.add_theme_constant_override("separation", 8)
	var nm := Label.new(); nm.text = str(rec2.get("name", "")); nm.add_theme_font_size_override("font_size", 20)
	meta_v.add_child(nm)
	var tags := HBoxContainer.new(); tags.add_theme_constant_override("separation", 6)
	var cat_idx := int(disc.get("flags", 0)) & Uw2Flags.DiscoveryFlag["KIND_MASK"]
	var cat_name := str(Uw2NameCatalog.DISCOVERY_CATEGORIES[cat_idx]) if cat_idx < Uw2NameCatalog.DISCOVERY_CATEGORIES.size() else ""
	@warning_ignore("integer_division")
	var imp_idx := int(int(disc.get("importance", 0)) / 25)
	var imp_name := Uw2TextUtil.clean_text(str(imp[imp_idx])) if imp_idx >= 0 and imp_idx < imp.size() else ""
	tags.add_child(Uw2WorkbenchShell.make_pill(cat_name, "gold"))
	tags.add_child(Uw2WorkbenchShell.make_pill("重要度 · %s" % imp_name))
	meta_v.add_child(tags); head.add_child(meta_v); bx.add_child(head)

	var desc_l := Label.new(); desc_l.text = str(rec2.get("description", ""))
	desc_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; desc_l.add_theme_font_size_override("font_size", 15)
	bx.add_child(desc_l)

	rp["root"].add_child(ab["panel"])
	split.add_child(lp["root"]); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)

static func _render_log_tab(shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic) -> void:
	var b := cmd.b
	var st := b.st
	var logs := Uw2WorldHelpers.collect_trade_log_entries(st)
	var sc := Uw2WorkbenchShell.make_list_scroll()
	var lst: VBoxContainer = sc["list"]
	var m34 := Uw2MenuItems.get_menu(Uw2Flags.MenuId["BATTLE_FLEET_LABELS"])
	var m35 := Uw2MenuItems.get_menu(Uw2Flags.MenuId["BATTLE_OUTCOMES"])

	var entries := []
	for e_v in logs:
		var e: Dictionary = e_v
		var w := int(e.get("dateWord", 0xFFFF))
		if w == 0xFFFF:
			break
		@warning_ignore("integer_division")
		var d := int(w / 31)
		@warning_ignore("integer_division")
		var mon := int(d / 12)
		var date_str := "%4d/%2d/%2d " % [mon + 1501, (d % 12) + 1, (w % 31) + 1]
		var t := int(e.get("type", 0))
		var a4 := int(e.get("arg4", 0))
		var a6 := int(e.get("arg6", 0))
		var a8 := int(e.get("arg8", 0))
		var a10 := int(e.get("arg10", 0))
		var txt := ""
		if t == 0 or t == 1:
			txt = b.cap_msg(0x16F if t != 0 else 0x16E, [a4, Uw2TextUtil.clean_text(str(st.port(a6 & 0xFF).get("name", "")))])
		elif t == 2:
			var k := 0 if (a4 >= 60 or (a4 % 10) == 0) else (1 if (a4 % 10) < 5 else 2)
			@warning_ignore("integer_division")
			var nat_i := clampi(int(a4 / 10), 0, Uw2NameCatalog.COUNTRIES.size() - 1)
			var l34 := Uw2TextUtil.clean_text(str(m34[k])) if k < m34.size() else ""
			var l35 := Uw2TextUtil.clean_text(str(m35[a6])) if a6 >= 0 and a6 < m35.size() else ""
			txt = b.cap_msg(Uw2MessageId.BATTLE_JOURNAL_RESULT, [str(Uw2NameCatalog.COUNTRIES[nat_i]), l34, l35])
		elif t == 9:
			txt = b.cap_msg(Uw2MessageId.PORT_DISCOVERED, [Uw2TextUtil.clean_text(str(st.port(a4 & 0xFF).get("name", "")))])
		elif t == 12:
			var raw_u := ((a6 & 0xFFFF) << 16) | (a8 & 0xFFFF)
			var price_val := (raw_u - 0x100000000) if (raw_u & 0x80000000) != 0 else raw_u
			txt = b.cap_msg(Uw2MessageId.TRADE_PURCHASE_JOURNAL, [b.goods_name(a4), price_val, a10])
		if txt.is_empty() and st.is_gaiden:
			txt = Uw2GaidenInfo.format_gaiden_log_entry(st, cmd.gaiden_assets, e)
		entries.append({"date": date_str, "text": txt})

	entries.reverse()
	for ent in entries:
		var ab := Uw2WorkbenchShell.make_action_box(4)
		var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 12)
		var dl := Label.new(); dl.text = str(ent["date"]); dl.add_theme_font_size_override("font_size", 13); dl.add_theme_color_override("font_color", Uw2Theme.RARE_GOLD)
		var tl := Label.new(); tl.text = str(ent["text"]); tl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tl.add_theme_font_size_override("font_size", 14)
		row.add_child(dl); row.add_child(tl); ab["box"].add_child(row); lst.add_child(ab["panel"])
	shell.body_vbox.add_child(sc["scroll"])
