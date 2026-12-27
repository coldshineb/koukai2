class_name Uw2InfoModal
extends RefCounted
## Info hub modal

const INFO_TABS := ["舰队与积载", "人物", "发现物", "航海日志", "船载品一览"]


static func run_info_hub(parent: Control, cmd: Uw2CommandsLogic, on_panels: Callable, initial_tab: int = 0) -> Uw2WorkbenchShell:
	var b := cmd.b
	var st := b.st
	var shell := Uw2WorkbenchShell.new("情报", "wide")
	parent.add_child(shell)

	var has_ships := func() -> bool: return not b.fleet_slots().is_empty()
	var has_disc := func() -> bool: return not cmd.known_discoveries().is_empty()
	var has_log := func() -> bool: return Uw2WorldHelpers.has_trade_log_entries(st)
	var has_cargo := func() -> bool: return not cmd.cargo_price_table().is_empty()
	var is_disabled := func(idx: int) -> bool:
		if idx == 0: return not bool(has_ships.call())
		if idx == 2: return not bool(has_disc.call())
		if idx == 3: return not bool(has_log.call())
		if idx == 4: return not bool(has_cargo.call())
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
		elif cur_tab == 3:
			_render_log_tab(shell, cmd)
		else:
			_render_cargo_price_tab(shell, cmd, state_box, redraw_box)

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

	var sum_tp := Uw2WorkbenchShell.make_action_box(4, true)
	(sum_tp["panel"] as PanelContainer).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var sum_h := HBoxContainer.new(); sum_h.add_theme_constant_override("separation", 10); sum_h.alignment = BoxContainer.ALIGNMENT_CENTER
	sum_h.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, adm_id, 44, 54))
	var adm_col := VBoxContainer.new(); adm_col.add_theme_constant_override("separation", 4)
	var anm := Label.new(); anm.text = Uw2TextUtil.clean_text(str(admiral.get("givenName", "")))
	anm.add_theme_font_override("font", Uw2Theme.build_display_font(true)); anm.add_theme_font_size_override("font_size", 16)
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
	sum_h.add_child(kgrid); sum_tp["box"].add_child(sum_h)
	return sum_tp["panel"]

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
	var compact_sd := Uw2WorkbenchShell.is_compact_global()
	var top_tp := Uw2WorkbenchShell.make_action_box(4, true)
	(top_tp["panel"] as PanelContainer).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var top_h := HBoxContainer.new(); top_h.add_theme_constant_override("separation", 6 if compact_sd else 8); top_h.alignment = BoxContainer.ALIGNMENT_CENTER
	var surl := b.art.ship_url(int(si["typeId"]))
	if not surl.is_empty():
		var ship_img_sz := Vector2(76, 56) if compact_sd else Vector2(104, 78)
		top_h.add_child(Uw2Theme.make_framed_image(b.art.get_texture(surl), ship_img_sz, 2, 1)["frame"])
	var fhid := int(si.get("figureheadId", 0))
	if fhid > 0:
		var furl := b.art.figurehead_url(fhid)
		if not furl.is_empty():
			var fh_img_sz := Vector2(48, 48) if compact_sd else Vector2(60, 60)
			top_h.add_child(Uw2Theme.make_framed_image(b.art.get_texture(furl), fh_img_sz, 2, 1)["frame"])
	var sups: Array = si.get("supplies", [0, 0, 0, 0])
	var sup_grid := GridContainer.new(); sup_grid.columns = 4; sup_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sup_grid.size_flags_vertical = Control.SIZE_SHRINK_CENTER; sup_grid.add_theme_constant_override("h_separation", 4 if compact_sd else 6)
	sup_grid.add_theme_constant_override("v_separation", 4)
	var info_sup_names := ["水", "粮食", "物资", "炮弹"]
	var info_sup_icons := ["water", "food", "lumber", "ammo"]
	for k in range(4):
		var spc := PanelContainer.new(); spc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; spc.theme_type_variation = &"MiniKpiCard"
		if compact_sd:
			var sm_sb := StyleBoxFlat.new()
			sm_sb.bg_color = Color(0.24, 0.16, 0.09, 0.04)
			sm_sb.border_color = Color(0.604, 0.467, 0.220, 0.16)
			sm_sb.set_border_width_all(1); sm_sb.set_corner_radius_all(2)
			sm_sb.content_margin_left = 3; sm_sb.content_margin_right = 3
			sm_sb.content_margin_top = 3; sm_sb.content_margin_bottom = 3
			spc.add_theme_stylebox_override("panel", sm_sb)
			var svb := VBoxContainer.new(); svb.add_theme_constant_override("separation", 1); svb.alignment = BoxContainer.ALIGNMENT_CENTER
			var kh := HBoxContainer.new(); kh.add_theme_constant_override("separation", 2); kh.alignment = BoxContainer.ALIGNMENT_CENTER
			var sico := Uw2UiIcons.res_icon(info_sup_icons[k])
			if sico != null:
				kh.add_child(Uw2UiIcons.make_icon(sico, 11))
			var slb := Label.new(); slb.text = info_sup_names[k]
			slb.add_theme_font_size_override("font_size", 10); slb.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			kh.add_child(slb)
			var svl := Label.new(); svl.text = str(int(sups[k])); svl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			svl.add_theme_font_override("font", Uw2Theme.build_font(true)); svl.add_theme_font_size_override("font_size", 13); svl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			svb.add_child(kh); svb.add_child(svl); spc.add_child(svb)
		else:
			var shb := HBoxContainer.new(); shb.add_theme_constant_override("separation", 4); shb.alignment = BoxContainer.ALIGNMENT_CENTER
			var sico := Uw2UiIcons.res_icon(info_sup_icons[k])
			if sico != null:
				shb.add_child(Uw2UiIcons.make_icon(sico, 14))
			var slb := Label.new(); slb.text = info_sup_names[k]; slb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			slb.add_theme_font_size_override("font_size", 12); slb.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			var svl := Label.new(); svl.text = str(int(sups[k]))
			svl.add_theme_font_override("font", Uw2Theme.build_font(true)); svl.add_theme_font_size_override("font_size", 14); svl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			shb.add_child(slb); shb.add_child(svl); spc.add_child(shb)
		sup_grid.add_child(spc)
	top_h.add_child(sup_grid); top_tp["box"].add_child(top_h); rcol.add_child(top_tp["panel"])

	var bsplit := Uw2WorkbenchShell.make_split(0.48)
	bsplit.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var info_tp := Uw2WorkbenchShell.make_action_box(4, true)
	(info_tp["panel"] as PanelContainer).size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var ib: VBoxContainer = info_tp["box"]
	var ship_head := HBoxContainer.new()
	var title := Uw2Theme.make_label(str(meta["shipTitle"]), 17, true, Uw2Theme.INK_DARK)
	title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	title.clip_text = true
	ship_head.add_child(title)
	ship_head.add_child(Uw2WorkbenchShell.make_pill(str(meta["shipClass"])))
	ib.add_child(ship_head)
	ib.add_child(Uw2WorkbenchShell.make_divider())
	var lp_v := int(meta["loadPct"])
	var gun_v := "%s %d/%d 门（重 %d）" % [str(meta["cannonName"]), int(meta["guns"]), int(meta["maxGuns"]), int(meta["gunWeight"])] if bool(meta["hasCannon"]) else str(meta["cannonName"])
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

	var bar_tp := Uw2WorkbenchShell.make_action_box(4, true)
	(bar_tp["panel"] as PanelContainer).size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var bb: VBoxContainer = bar_tp["box"]; var prev_sb: Dictionary = state_box["prev_ship_bars"]; var next_sb := {}
	for br_v in si["bars"]:
		var br: Dictionary = br_v; var lbl_s := str(br["label"])
		var cur := int(br["cur"]); var mx := maxi(1, int(br["max"]))
		var ratio := clampf(float(cur) / float(mx), 0.0, 1.0)
		var from_r := float(prev_sb.get(lbl_s, -1.0)); next_sb[lbl_s] = ratio
		var bv := VBoxContainer.new(); bv.add_theme_constant_override("separation", 3)
		bv.add_child(Uw2WorkbenchShell.make_kv_row(lbl_s, "%d / %d" % [cur, mx]))
		bv.add_child(Uw2WorkbenchShell.make_bar(ratio, "green" if ratio >= 0.70 else ("red" if ratio < 0.35 else ""), 7, from_r)); bb.add_child(bv)
	state_box["prev_ship_bars"] = next_sb
	bsplit.add_child(info_tp["panel"]); bsplit.add_child(bar_tp["panel"]); rcol.add_child(bsplit)

	var cs := st.crew_slot(cur_slot); var cg: Array = cs.get("cargoGoods", []); var ca: Array = cs.get("cargoAmts", [])
	var sc_items := []; var sc_tot := 0
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k >= cg.size() or cg[k] == null: continue
		var amt := int(ca[k]) if k < ca.size() else 0
		sc_items.append({"g": int(cg[k]), "amt": amt}); sc_tot += amt
	var c_tp := Uw2WorkbenchShell.make_action_box(6, true)
	var heading := HBoxContainer.new()
	var cargo_title := Uw2Theme.make_label("本船积载货物", 13, true, Uw2Theme.INK_DARK)
	cargo_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	heading.add_child(cargo_title)
	heading.add_child(Uw2WorkbenchShell.make_pill(("%d 种 · %d 箱" % [sc_items.size(), sc_tot]) if not sc_items.is_empty() else "空舱"))
	c_tp["box"].add_child(heading)
	var slots := GridContainer.new()
	slots.columns = 16
	slots.add_theme_constant_override("h_separation", 4)
	for i in range(maxi(16, sc_items.size())):
		var cell: Control
		if i >= sc_items.size():
			cell = PanelContainer.new()
			cell.theme_type_variation = &"ShopEmpty"
		else:
			var gid := int(sc_items[i]["g"])
			var quantity := "×%d" % int(sc_items[i]["amt"])
			var btn := Button.new()
			btn.theme_type_variation = &"ShopTileSelected" if gid == int(state_box["sel_good"]) else &"ShopTile"
			btn.tooltip_text = "%s %s" % [b.goods_name(gid), quantity]
			btn.pressed.connect(func() -> void: state_box["sel_good"] = gid; redraw_box[0].call())
			var contents := VBoxContainer.new()
			contents.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
			contents.mouse_filter = Control.MOUSE_FILTER_IGNORE
			contents.alignment = BoxContainer.ALIGNMENT_CENTER
			contents.add_theme_constant_override("separation", 0)
			var icon := Uw2UiIcons.make_icon(Uw2UiIcons.commodity_icon(gid, b.goods_name(gid)), 18)
			icon.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
			contents.add_child(icon)
			var amount := Uw2Theme.make_label(quantity, 10, true, Uw2Theme.INK_DARK)
			amount.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			contents.add_child(amount)
			btn.add_child(contents)
			cell = btn
		cell.custom_minimum_size.y = 36
		cell.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		slots.add_child(cell)
	c_tp["box"].add_child(slots)
	rcol.add_child(c_tp["panel"])

static func _build_fleet_cargo_summary_card(cmd: Uw2CommandsLogic, cargo: Dictionary, state_box: Dictionary, redraw_box: Array) -> PanelContainer:
	var b := cmd.b; var st := b.st
	var totals: Dictionary = cargo["totals"]; var good_order: Array = cargo["order"]; var per_ship: Dictionary = cargo["per_ship"]
	if good_order.is_empty():
		var empty := Uw2WorkbenchShell.make_action_box(4, true)
		empty["box"].add_child(Uw2WorkbenchShell.make_kv_row("全舰队积载汇总与行情", "全舰队当前未装载任何交易品", Uw2Theme.INK_MUTED))
		return empty["panel"]
	var fc_tp := Uw2WorkbenchShell.make_titled_panel("全舰队积载汇总与行情", Uw2WorkbenchShell.make_pill("共 %d 种 · %d 箱" % [good_order.size(), int(cargo["total_count"])]), true, 6)
	(fc_tp["panel"] as PanelContainer).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var fcb: VBoxContainer = fc_tp["box"]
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
	return fc_tp["panel"]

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
	var compact_fl := Uw2WorkbenchShell.is_compact_viewport(shell)
	var lp_tp := Uw2WorkbenchShell.make_titled_panel("舰队船只 (%d 艘)" % slots.size(), null, false, 4, true)
	(lp_tp["panel"] as PanelContainer).size_flags_stretch_ratio = 1.05 if compact_fl else 0.72
	var sc := Uw2WorkbenchShell.make_list_scroll()
	var lst: VBoxContainer = sc["list"]
	for i in range(slots.size()):
		var sl := int(slots[i]); var sv := Uw2WorldHelpers.hero_or_dock_slot(st, sl); var sh := st.ship(int(sv.get("ship", 0)))
		var used := b.cargo_used(sl); var max_c := int(sh.get("maxCargo", 0)); var free_c := maxi(0, max_c - used)
		var idx := i
		var sub_s := "耐%d  炮%d" % [int(sv.get("durability", 0)), int(sv.get("guns", 0))]
		var durability := float(sv.get("durability", 0)) / maxi(1, int(sv.get("maxDurability", 0)))
		var select_ship := func() -> void:
			state_box["ship_slot"] = idx
			redraw_box[0].call()
		lst.add_child(Uw2WorkbenchShell.make_ship_list_row(b.art, int(sh.get("type", 0)), Uw2TextUtil.clean_text(str(sh.get("name", ""))), i == 0, sub_s, "余 %d" % free_c, i == int(state_box["ship_slot"]), select_ship, durability, Uw2Theme.INK_MUTED, true))
	lp_tp["box"].add_child(sc["scroll"])
	(state_box["scroll_refs"] as Dictionary)["fleet_l"] = sc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int((state_box["scroll_pos"] as Dictionary).get("fleet_l", 0)))

	var rp := Uw2WorkbenchShell.make_pane("", 1.22 if compact_fl else 1.48)
	var rsc := ScrollContainer.new()
	rsc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; rsc.size_flags_vertical = Control.SIZE_EXPAND_FILL; rsc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var rpad := MarginContainer.new()
	rpad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var rcol := VBoxContainer.new(); rcol.size_flags_horizontal = Control.SIZE_EXPAND_FILL; rcol.add_theme_constant_override("separation", 6)
	rpad.add_child(rcol); rsc.add_child(rpad)
	if not slots.is_empty():
		_append_ship_detail_cards(rcol, cmd, state_box, int(slots[int(state_box["ship_slot"])]), redraw_box)
	rcol.add_child(_build_fleet_cargo_summary_card(cmd, cargo, state_box, redraw_box))
	rp["root"].add_child(rsc)
	(state_box["scroll_refs"] as Dictionary)["fleet_r"] = rsc
	Uw2WorkbenchShell.restore_scroll_pos(rsc, int((state_box["scroll_pos"] as Dictionary).get("fleet_r", 0)))
	split.add_child(lp_tp["panel"]); split.add_child(rp["root"]); shell.body_vbox.add_child(split)

static func make_person_list(cmd: Uw2CommandsLogic, pids: Array, selected: int, on_select: Callable, show_loyalty := false) -> ScrollContainer:
	var st := cmd.b.st
	var list := Uw2WorkbenchShell.make_list_scroll()
	var scroll: ScrollContainer = list["scroll"]
	for id in pids:
		var pid := int(id)
		var person := st.person(pid)
		var subtitle := cmd.crew_role_label(pid)
		if show_loyalty and pid != st.hero_id():
			subtitle = "%s · 忠诚 %d" % [subtitle, int(person.get("loyalty", 50))]
		list["list"].add_child(Uw2WorkbenchShell.make_entity_row({
			"name": Uw2WorldHelpers.person_full_name(person), "sub_text": subtitle,
			"portrait": Uw2WorkbenchShell.make_person_portrait(cmd.b.art, st, pid, 36, 45),
			"selected": pid == selected, "on_click": on_select.bind(pid),
		}))
	return scroll

static func _make_person_profile(cmd: Uw2CommandsLogic, info: Dictionary) -> Dictionary:
	var meta: Dictionary = info["meta"]
	var pid := int(info["personId"])
	var compact_pp := Uw2WorkbenchShell.is_compact_global()
	var profile := Uw2WorkbenchShell.make_titled_panel("人物档案", null, true, 6 if compact_pp else 10, false, true)
	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 8 if compact_pp else 14)
	var portrait := Uw2WorkbenchShell.make_person_portrait(cmd.b.art, cmd.b.st, pid, 48 if compact_pp else 64, 60 if compact_pp else 80)
	portrait.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	head.add_child(portrait)
	var ident := VBoxContainer.new()
	ident.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ident.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	ident.add_theme_constant_override("separation", 4 if compact_pp else 6)
	var full_name := Uw2Theme.make_label(str(meta["fullName"]), 14 if compact_pp else 17, true, Uw2Theme.INK_DARK, true)
	ident.add_child(full_name)
	var tags: Container = HBoxContainer.new() if compact_pp else HFlowContainer.new()
	if compact_pp:
		tags.add_theme_constant_override("separation", 3)
	else:
		tags.add_theme_constant_override("h_separation", 6)
		tags.add_theme_constant_override("v_separation", 4)
	var pill_defs := [["%d岁" % int(meta["age"]) if compact_pp else "%d 岁" % int(meta["age"]), ""]]
	var role := str(meta["roleLabel"]) if meta["mode"] else cmd.crew_role_label(pid)
	if not role.is_empty():
		pill_defs.append([role, "gold"])
	if not str(meta["shipName"]).is_empty():
		pill_defs.append([str(meta["shipName"]), ""])
	for pd in pill_defs:
		var pl_c := Uw2WorkbenchShell.make_pill(str(pd[0]), str(pd[1]))
		if compact_pp:
			var pl_lbl := pl_c.get_child(0) as Label
			if pl_lbl != null:
				pl_lbl.add_theme_font_size_override("font_size", 9)
			var psb := Uw2Theme.make_badge_style(Color(0.78, 0.64, 0.35, 0.24) if str(pd[1]) == "gold" else Color(0.643, 0.494, 0.220, 0.14), Color(0.60, 0.47, 0.22, 0.48), 1, 2)
			psb.content_margin_left = 4; psb.content_margin_right = 4
			psb.content_margin_top = 0; psb.content_margin_bottom = 0
			pl_c.add_theme_stylebox_override("panel", psb)
		tags.add_child(pl_c)
	ident.add_child(tags)
	if not bool(meta["mode"]) and not str(meta["nation"]).is_empty():
		ident.add_child(Uw2Theme.make_label(str(meta["nation"]), 11 if compact_pp else 13, false, Uw2Theme.INK_MUTED))
	head.add_child(ident)
	profile["box"].add_child(head)
	return profile

static func make_person_detail(cmd: Uw2CommandsLogic, pid: int, greeting: String, actions: Array, list_panel: Control = null) -> Control:
	var info := cmd.person_info(pid, 0)
	var split := Uw2WorkbenchShell.make_split(0.32 if list_panel else 0.5)
	if list_panel:
		list_panel.size_flags_stretch_ratio = 0.90
		split.add_child(list_panel)
	var profile := _make_person_profile(cmd, info)
	var lb: VBoxContainer = profile["box"]
	if not greeting.is_empty():
		lb.add_child(Uw2WorkbenchShell.make_speech_box(greeting))
	lb.add_child(Uw2WorkbenchShell.make_divider())
	Uw2WorkbenchShell.add_person_levels(lb, info["meta"])
	if not actions.is_empty():
		var controls := []
		for action in actions:
			var btn := Uw2WorkbenchShell.make_action_button(action["label"], bool(action.get("primary", false)))
			btn.disabled = bool(action.get("disabled", false))
			btn.pressed.connect(action["on_click"])
			controls.append(btn)
		Uw2WorkbenchShell.add_action_bar(profile, controls)
	split.add_child(profile["panel"])
	split.add_child(Uw2WorkbenchShell.make_person_abilities(info))
	return split

static func _render_person_tab(shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic, state_box: Dictionary, redraw_box: Array) -> void:
	var b := cmd.b
	var st := b.st
	var pids := b.hero_and_crew()
	if pids.is_empty():
		return
	state_box["person_idx"] = clampi(int(state_box["person_idx"]), 0, pids.size() - 1)
	var pid := int(pids[int(state_box["person_idx"])])

	var split := Uw2WorkbenchShell.make_split(0.32)
	var lp := Uw2WorkbenchShell.make_pane("舰队人物 (%d 人)" % pids.size(), 0.90)
	var scroll := make_person_list(cmd, pids, pid, func(selected: int) -> void:
		state_box["person_idx"] = pids.find(selected)
		redraw_box[0].call()
	, true)
	lp["root"].add_child(scroll)
	(state_box["scroll_refs"] as Dictionary)["person_l"] = scroll
	Uw2WorkbenchShell.restore_scroll_pos(scroll, int((state_box["scroll_pos"] as Dictionary).get("person_l", 0)))

	var pi := cmd.person_info(pid, 1)
	var meta: Dictionary = pi["meta"]
	var left_ab := _make_person_profile(cmd, pi)
	var lb: VBoxContainer = left_ab["box"]
	if bool(meta["isHero"]) and not str(meta.get("titleLabel", "")).is_empty():
		var tv := str(meta.get("titleValue", ""))
		lb.add_child(Uw2WorkbenchShell.make_kv_row(str(meta["titleLabel"]), tv if not tv.is_empty() else "无", Uw2Theme.SECTION_GOLD))
	elif meta.get("salary", null) != null:
		lb.add_child(Uw2WorkbenchShell.make_kv_row("酬金", "%d 金币" % int(meta["salary"]), Uw2Theme.SECTION_GOLD))
	lb.add_child(Uw2WorkbenchShell.make_kv_row("国籍", str(meta["nation"])))
	Uw2WorkbenchShell.add_person_levels(lb, meta)
	lb.add_child(Uw2WorkbenchShell.make_divider())
	if pid == st.hero_id():
		var hd := st.get_hero_data()
		lb.add_child(Uw2Theme.make_label("声望", 12, false, Uw2Theme.INK_MUTED))
		for spec in [["贸易声望", "tradeFame", "scale"], ["海盗声望", "pirateFame", "swords"], ["冒险声望", "adventureFame", "spyglass"]]:
			var value := int(hd.get(spec[1], 0))
			var row := HBoxContainer.new()
			row.add_child(Uw2UiIcons.make_icon(Uw2UiIcons.res_icon(spec[2]), 16))
			row.add_child(Uw2Theme.make_label(spec[0], 12, false, Uw2Theme.INK_MUTED))
			row.add_child(Uw2WorkbenchShell.make_bar(float(value) / Uw2Flags.MAX_FAME))
			var number := Uw2Theme.make_label(Uw2WorkbenchShell.fmt_num(value), 13, true, Uw2Theme.INK_DARK)
			number.custom_minimum_size.x = 47
			number.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
			row.add_child(number)
			lb.add_child(row)
	else:
		var wlbl := Label.new(); wlbl.text = "酬金设置"; wlbl.add_theme_font_size_override("font_size", 12); wlbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		lb.add_child(wlbl)
		_mount_mate_wage_form(lb, cmd, pid, state_box, redraw_box)

	var abilities := Uw2WorkbenchShell.make_person_abilities(pi, state_box["prev_person_bars"])
	split.add_child(lp["root"])
	split.add_child(left_ab["panel"])
	split.add_child(abilities)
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
	var lp := Uw2WorkbenchShell.make_pane("发现物清单 (%d)" % ids.size(), 0.82)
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

	var ab := Uw2WorkbenchShell.make_titled_panel("发现物详情", null, true, 10)
	var bx: VBoxContainer = ab["box"]
	var disc := st.discovery(cur_d)
	var rec2 := Uw2ColonyAssets.colony_entry(st, cmd.gaiden_assets, cur_d)
	var imp := Uw2MenuItems.get_menu(Uw2Flags.MenuId["ITEM_GRADES"])

	var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 16); head.alignment = BoxContainer.ALIGNMENT_CENTER
	var durl := b.art.discovery_url(int(rec2.get("icon", 0)))
	if not durl.is_empty():
		var dtex := b.art.get_texture(durl)
		if dtex != null:
			var df := Uw2Theme.make_framed_image(dtex, Vector2(96, 96), 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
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
	tags.add_child(Uw2WorkbenchShell.make_pill("重要度 %s" % imp_name))
	meta_v.add_child(tags); head.add_child(meta_v); bx.add_child(head)

	var desc_l := Label.new(); desc_l.text = str(rec2.get("description", ""))
	desc_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; desc_l.add_theme_font_size_override("font_size", 15)
	bx.add_child(desc_l)

	ab["panel"].size_flags_stretch_ratio = 1.35
	split.add_child(lp["root"]); split.add_child(ab["panel"])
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
	var dt := Uw2WorkbenchShell.make_data_table([{"label": "日期"}, {"label": "航海记录"}], [0.20, 0.80])
	for ent in entries:
		var dl := Uw2Theme.make_label(str(ent["date"]).strip_edges(), 12, true, Uw2Theme.TEXT_GOLD_DARK)
		var tl := Uw2Theme.make_label(str(ent["text"]), 13, false, Uw2Theme.INK_DARK)
		tl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		dt["add_row"].call([dl, tl])
	lst.add_child(dt["root"])
	var log_panel := Uw2WorkbenchShell.make_titled_panel("航海日志 (%d 条)" % entries.size(), null, false, 0, true, true)
	log_panel["box"].add_child(sc["scroll"])
	shell.body_vbox.add_child(log_panel["panel"])

## "船载品一览" (cargo price table): every good on board with the best visited port to sell at.
## Ported back from the DOS/PC original's 船載品一覧表; independent of the accounting skill.
static func _render_cargo_price_tab(shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic, state_box: Dictionary, redraw_box: Array) -> void:
	var b := cmd.b
	var st := b.st
	var rows := cmd.cargo_price_table()
	if rows.is_empty():
		return
	var sel_good := int(state_box.get("cargo_sel_good", -1))
	if sel_good < 0 or not rows.any(func(r: Dictionary) -> bool: return int(r["good"]) == sel_good):
		sel_good = int(rows[0]["good"])
	state_box["cargo_sel_good"] = sel_good

	# Summary card: total stock and the coin the whole cargo would fetch at each good's best port.
	var total_amt := 0
	var total_val := 0
	for r in rows:
		total_amt += int(r["amount"])
		total_val += int(r["total"])
	var sum_tp := Uw2WorkbenchShell.make_action_box(6, true)
	(sum_tp["panel"] as PanelContainer).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var sum_h := HBoxContainer.new(); sum_h.add_theme_constant_override("separation", 12); sum_h.alignment = BoxContainer.ALIGNMENT_CENTER
	var sum_kgrid := GridContainer.new(); sum_kgrid.columns = 4; sum_kgrid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sum_kgrid.add_theme_constant_override("h_separation", 10)
	for kp in [
		["货物品类", "%d 种" % rows.size()],
		["总箱数", Uw2WorkbenchShell.fmt_num(total_amt)],
		["最优卖出合计", "%s 金币" % Uw2WorkbenchShell.fmt_num(total_val), true],
		["行情范围", "仅已到访港口"],
	]:
		var k_lbl := Uw2Theme.make_label(str(kp[0]), 12, false, Uw2Theme.INK_MUTED)
		var k_val := Uw2Theme.make_label(str(kp[1]), 15, true, Uw2Theme.SECTION_GOLD if kp.size() > 2 and bool(kp[2]) else Uw2Theme.INK_DARK)
		var k_col := VBoxContainer.new(); k_col.add_theme_constant_override("separation", 2)
		k_col.add_child(k_lbl); k_col.add_child(k_val)
		sum_kgrid.add_child(k_col)
	sum_h.add_child(sum_kgrid); sum_tp["box"].add_child(sum_h)
	shell.body_vbox.add_child(sum_tp["panel"])

	var split := Uw2WorkbenchShell.make_split(0.58)

	# Left: the price table itself.
	var lp := Uw2WorkbenchShell.make_titled_panel("船载品一览", Uw2WorkbenchShell.make_header_pill("按可卖总价排序", "gold"), false, 0, true, true)
	var lsc := Uw2WorkbenchShell.make_list_scroll()
	var lst: VBoxContainer = lsc["list"]
	var dt := Uw2WorkbenchShell.make_data_table([
		{"label": "货物"}, {"label": "数量"}, {"label": "最高价港口"}, {"label": "单价"}, {"label": "全部卖出"},
	], [0.32, 0.11, 0.25, 0.14, 0.18])
	for r in rows:
		var g := int(r["good"])
		var is_sel := g == sel_good
		var gname := b.goods_name(g)
		var name_h := HBoxContainer.new(); name_h.add_theme_constant_override("separation", 5)
		var gico := Uw2UiIcons.make_icon(Uw2UiIcons.commodity_icon(g, gname), 15)
		gico.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		name_h.add_child(gico)
		var n_lbl := Uw2Theme.make_label(gname, 12, true, Uw2Theme.INK_DARK)
		n_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		n_lbl.clip_text = true
		name_h.add_child(n_lbl)
		if bool(r["specialty"]):
			var spec_pill := Uw2WorkbenchShell.make_pill("特产", "gold", true)
			spec_pill.tooltip_text = "此货物是该港口的特产，按特产价收购"
			spec_pill.size_flags_horizontal = Control.SIZE_SHRINK_END
			name_h.add_child(spec_pill)
		var port_lbl := Uw2Theme.make_label(str(r["port_name"]) if int(r["port"]) >= 0 else "无已知港口", 12, false, Uw2Theme.INK_DARK if int(r["port"]) >= 0 else Uw2Theme.INK_MUTED)
		port_lbl.clip_text = true
		var row_cells := [
			name_h,
			Uw2Theme.make_label("×%d" % int(r["amount"]), 12, false),
			port_lbl,
			Uw2Theme.make_label(Uw2WorkbenchShell.fmt_num(int(r["unit"])), 12, false),
			Uw2Theme.make_label(Uw2WorkbenchShell.fmt_num(int(r["total"])), 12, true, Uw2Theme.SECTION_GOLD),
		]
		var rpc: PanelContainer = dt["add_row"].call(row_cells)
		rpc.mouse_filter = Control.MOUSE_FILTER_STOP
		rpc.tooltip_text = "%s：在 %s 单价 %s，全部 %d 箱可卖 %s 金币" % [gname, str(r["port_name"]), Uw2WorkbenchShell.fmt_num(int(r["unit"])), int(r["amount"]), Uw2WorkbenchShell.fmt_num(int(r["total"]))]
		var g_cap := g
		rpc.gui_input.connect(func(ev: InputEvent) -> void:
			if ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
				state_box["cargo_sel_good"] = g_cap
				redraw_box[0].call()
		)
		if is_sel:
			rpc.modulate = Color(1.0, 0.95, 0.80)
	lst.add_child(dt["root"])
	lp["box"].add_child(lsc["scroll"])
	(state_box["scroll_refs"] as Dictionary)["cargo_l"] = lsc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(lsc["scroll"], int((state_box["scroll_pos"] as Dictionary).get("cargo_l", 0)))
	split.add_child(lp["panel"])

	# Right: per-port price ranking for the selected good.
	var rp := Uw2WorkbenchShell.make_titled_panel("港口单价排行", Uw2WorkbenchShell.make_header_pill(b.goods_name(sel_good), "gold"), true, 6, false, true)
	var rbox: VBoxContainer = rp["box"]
	var ranking: Array[Dictionary] = []
	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		if (int(st.port(p).get("region", 0)) & Uw2Flags.PortRegion["VISITED"]) == 0:
			continue
		var pv := cmd.good_sell_price_at(sel_good, p)
		if pv <= 0:
			continue
		ranking.append({"port": p, "price": pv})
	ranking.sort_custom(func(x: Dictionary, y: Dictionary) -> bool: return int(x["price"]) > int(y["price"]))
	if ranking.is_empty():
		rbox.add_child(Uw2Theme.make_label("尚无已到访港口的行情数据。", 13, false, Uw2Theme.INK_MUTED))
	else:
		var top_price := int(ranking[0]["price"])
		var sel_amt := 0
		for r in rows:
			if int(r["good"]) == sel_good: sel_amt = int(r["amount"])
		rbox.add_child(Uw2Theme.make_label("最高可卖 %s 金币 / 箱 · 舰队共 %d 箱" % [Uw2WorkbenchShell.fmt_num(top_price), sel_amt], 13, true, Uw2Theme.SECTION_GOLD))
		var rdt := Uw2WorkbenchShell.make_data_table([{"label": "港口"}, {"label": "单价"}, {"label": "对比"}], [0.46, 0.27, 0.27])
		var shown := 0
		for rk in ranking:
			if shown >= 12: break
			shown += 1
			var pn := Uw2TextUtil.clean_text(str(st.port(int(rk["port"])).get("name", "")))
			var pv := int(rk["price"])
			var diff := pv - top_price
			var diff_txt := "最高" if diff == 0 else ("低 %d" % -diff)
			rdt["add_row"].call([
				Uw2Theme.make_label(pn, 12, shown == 1, Uw2Theme.SECTION_GOLD if shown == 1 else Uw2Theme.INK_DARK),
				Uw2Theme.make_label(Uw2WorkbenchShell.fmt_num(pv), 12, shown == 1, Uw2Theme.SECTION_GOLD if shown == 1 else Uw2Theme.INK_DARK),
				Uw2Theme.make_label(diff_txt, 12, false, Uw2Theme.SECTION_GOLD if diff == 0 else Uw2Theme.INK_MUTED),
			])
		rbox.add_child(rdt["root"])
		if ranking.size() > 12:
			rbox.add_child(Uw2Theme.make_label("…另有 %d 个港口未列出" % (ranking.size() - 12), 11, false, Uw2Theme.INK_MUTED))
	split.add_child(rp["panel"])
	shell.body_vbox.add_child(split)
