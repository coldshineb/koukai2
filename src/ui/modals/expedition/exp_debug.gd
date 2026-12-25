class_name Uw2ExpDebug
extends RefCounted
## Expedition Console Tab 8: 探索·天时·调试 (天时与探索 / 他国舰队 / 日志·剧本·模板).

static func render_debug_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]

	root.add_child(Uw2ExpShared.make_chip_row([
		["time_explore", "天时与探索"],
		["npc_fleets", "他国舰队"],
		["readonly_debug", "日志·剧本·模板(只读/调试)"],
	], str(state["debug_sub"]), func(v: String) -> void:
		state["debug_sub"] = v; refresh.call()
	))

	match str(state["debug_sub"]):
		"time_explore": _render_time_explore(root, ctx)
		"npc_fleets": _render_npc_fleets(root, ctx)
		_: _render_readonly_debug(root, ctx)

static func _render_time_explore(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var g := st.globals()
	var port_scene: Uw2PortScene = ctx.get("port_scene", null)
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var sc := Uw2ExpShared.make_scroll_vbox(10)
	var box: VBoxContainer = sc["box"]
	root.add_child(sc["scroll"])

	var yr := int(g.get("year", 21))
	var mo := int(g.get("month", 0))
	var dy := int(g.get("day", 0))
	var tm := int(g.get("time", 24))

	# 1. 日期与时刻
	var dt_c := Uw2ExpShared.make_section_card("日期与时刻 (当前 %d年 %d月 %d日 · %s)" % [1501 + yr, mo + 1, dy + 1, Uw2ExpShared.format_game_clock(tm)])
	var dt_head := dt_c["box"].get_child(0) as Label
	var df := Uw2ExpShared.make_fields_grid(2)
	var sync_dt_ref := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(dt_c["panel"], sync_dt_ref)
	var yr_ed := Uw2ExpShared.make_num_editor("年份 (1501+%d)" % yr, yr, 0, 255, func(v: int) -> void: g["year"] = v; sync_dt_ref[0].call("已设为 %d 年" % (1501 + v)))
	var mo_ed := Uw2ExpShared.make_num_editor("月份 (1..12)", mo + 1, 1, 12, func(v: int) -> void: g["month"] = v - 1; sync_dt_ref[0].call("已设为 %d 月" % v))
	var dy_ed := Uw2ExpShared.make_num_editor("日期 (1..31)", dy + 1, 1, 31, func(v: int) -> void: g["day"] = v - 1; sync_dt_ref[0].call("已设为 %d 日" % v))
	var tm_ed := Uw2ExpShared.make_num_editor("时刻 %s (0..71)" % Uw2ExpShared.format_game_clock(tm), tm, 0, 71, func(v: int) -> void: g["time"] = v; sync_dt_ref[0].call("已设为时刻 %s (%d)" % [Uw2ExpShared.format_game_clock(v), v]))
	sync_dt_ref[0] = func(msg: String) -> void:
		var cy := int(g.get("year", 21))
		var cm := int(g.get("month", 0))
		var cd := int(g.get("day", 0))
		var ct := int(g.get("time", 24))
		if port_scene != null:
			port_scene.time_slot = ct
		dt_head.text = "日期与时刻 (当前 %d年 %d月 %d日 · %s)" % [1501 + cy, cm + 1, cd + 1, Uw2ExpShared.format_game_clock(ct)]
		(yr_ed.get_child(0) as Label).text = "年份 (1501+%d)" % cy
		(tm_ed.get_child(0) as Label).text = "时刻 %s (0..71)" % Uw2ExpShared.format_game_clock(ct)
		sync_fn.call(msg)
	df.add_child(yr_ed); df.add_child(mo_ed); df.add_child(dy_ed); df.add_child(tm_ed)
	dt_c["box"].add_child(df)
	box.add_child(dt_c["panel"])

	# 2. 海象与冷却
	var wc := int(g.get("windCur", 0))
	var cur_dir := (wc & Uw2Flags.SeaWind["DIR_MASK"]) >> Uw2Flags.SeaWind["DIR_SHIFT"]
	var cur_str := wc & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var sea_c := Uw2ExpShared.make_section_card("海象与冷却")
	var sf := Uw2ExpShared.make_fields_grid(2)
	var w_opts := []
	for wi in range(Uw2ExpShared.WEATHER_NAMES.size()): w_opts.append([wi, "%d: %s" % [wi, Uw2ExpShared.WEATHER_NAMES[wi]]])
	var d_opts := []
	for di in range(Uw2ExpShared.DIR_LABELS.size()): d_opts.append([di, "%d: %s" % [di, Uw2ExpShared.DIR_LABELS[di]]])
	sf.add_child(Uw2ExpShared.make_select_field("天候", w_opts, int(g.get("weather", 0)), func(v: int) -> void:
		g["weather"] = v; sync_fn.call("已切换天候为 %s" % Uw2ExpShared.WEATHER_NAMES[v]); refresh.call()
	))
	sf.add_child(Uw2ExpShared.make_select_field("海流方向", d_opts, cur_dir, func(v: int) -> void:
		var c_str := int(g.get("windCur", 0)) & 7
		g["windCur"] = ((v & 7) << 3) | c_str
		sync_fn.call("已更新海流方向为 %s" % Uw2ExpShared.DIR_LABELS[v]); refresh.call()
	))
	sf.add_child(Uw2ExpShared.make_num_editor("海流强度 (0..7)", cur_str, 0, 7, func(v: int) -> void:
		var c_dir := (int(g.get("windCur", 0)) >> 3) & 7
		g["windCur"] = (c_dir << 3) | (v & 7)
		sync_fn.call("已更新海流强度为 %d" % v)
	))
	sf.add_child(Uw2ExpShared.make_num_editor("出航天数", int(g.get("daysAtSea", 0)), 0, 255, func(v: int) -> void:
		g["daysAtSea"] = v; sync_fn.call("已更新出航天数")
	))
	sf.add_child(Uw2ExpShared.make_num_editor("暴风雨冷却天数", int(g.get("stormCooldown", 0)), 0, 255, func(v: int) -> void:
		g["stormCooldown"] = v; sync_fn.call("已更新暴风雨冷却天数")
	))
	sea_c["box"].add_child(sf)

	var dflags := int(g.get("dailyFlags", 0))
	var drow := HFlowContainer.new(); drow.add_theme_constant_override("h_separation", 8); drow.add_theme_constant_override("v_separation", 6)
	drow.add_child(Uw2ExpShared.make_badge("每日标志: 0x%02x" % dflags))
	drow.add_child(Uw2ExpShared.make_checkbox("bit1: 今日造船厂被拒", (dflags & Uw2Flags.DailyFlag["SHIPYARD_ANGRY"]) != 0, func(on: bool) -> void:
		var df_v := int(g.get("dailyFlags", 0))
		g["dailyFlags"] = (df_v | Uw2Flags.DailyFlag["SHIPYARD_ANGRY"]) if on else (df_v & ~Uw2Flags.DailyFlag["SHIPYARD_ANGRY"])
		sync_fn.call("已更新每日造船厂冷却标志"); refresh.call()
	))
	drow.add_child(Uw2ExpShared.make_checkbox("bit6: 今日女郎见闻已探听", (dflags & Uw2Flags.DailyFlag["BARMAID_HEARD"]) != 0, func(on: bool) -> void:
		var df_v := int(g.get("dailyFlags", 0))
		g["dailyFlags"] = (df_v | Uw2Flags.DailyFlag["BARMAID_HEARD"]) if on else (df_v & ~Uw2Flags.DailyFlag["BARMAID_HEARD"])
		sync_fn.call("已更新每日女郎探听标志"); refresh.call()
	))
	var rdb := Button.new(); rdb.text = "重置每日冷却"; Uw2WorkbenchShell.style_btn(rdb, false, true)
	rdb.pressed.connect(func() -> void: g["dailyFlags"] = 0; sync_fn.call("已重置每日冷却标志"); refresh.call())
	drow.add_child(rdb)
	sea_c["box"].add_child(drow)
	box.add_child(sea_c["panel"])

	# 3. OptionFlag 位开关
	var opt_c := Uw2ExpShared.make_section_card("环境与全局标志位")
	var orow := HFlowContainer.new(); orow.add_theme_constant_override("h_separation", 10); orow.add_theme_constant_override("v_separation", 6)
	var opts_val := int(g.get("options", 0))
	for op in [
		[Uw2Flags.OptionFlag["ANIMATION"], "窗口与转场动画 (0x01)"],
		[Uw2Flags.OptionFlag["ENDING_READY"], "结局尚未触发 (0x02)"],
		[Uw2Flags.OptionFlag["BGM"], "背景音乐 BGM (0x04)"],
		[Uw2Flags.OptionFlag["SFX"], "效果音 SFX (0x08)"],
		[Uw2Flags.OptionFlag["SCENARIO"], "主角专属剧本 (0x40)"],
	]:
		var bit := int(op[0]); var lbl := str(op[1])
		orow.add_child(Uw2ExpShared.make_checkbox(lbl, (opts_val & bit) != 0, func(on: bool) -> void:
			var cur := int(g.get("options", 0))
			g["options"] = (cur | bit) if on else (cur & ~bit)
			sync_fn.call("已更新全局标志位"); refresh.call()
		))
	opt_c["box"].add_child(orow)
	box.add_child(opt_c["panel"])

	# 4. 外传专有状态 (Gaiden)
	if st.is_gaiden and st.hero_id() == 1:
		var hd := st.get_hero_data()
		var gc := Uw2ExpShared.make_section_card("外传专有状态 (Gaiden)")
		var gf := Uw2ExpShared.make_fields_grid(2)
		var pr_opts := []
		for pi in range(Uw2ExpShared.PIRATE_RANK_NAMES.size()): pr_opts.append([pi, "%d: %s" % [pi, Uw2ExpShared.PIRATE_RANK_NAMES[pi]]])
		gf.add_child(Uw2ExpShared.make_select_field("海盗爵位", pr_opts, int(hd.get("rank", 0)), func(v: int) -> void:
			hd["rank"] = v; sync_fn.call("已更新海盗爵位为 %s" % Uw2ExpShared.PIRATE_RANK_NAMES[v]); refresh.call()
		))
		var hprog: Dictionary = st.runtime().get("story", {}).get("hero", {})
		var trib := int(Uw2StoryProgress.read_story_value(hprog, "salvador.tributeTotal"))
		gf.add_child(Uw2ExpShared.make_num_editor("累计上缴金块", trib, 0, 9999999, func(v: int) -> void:
			Uw2StoryProgress.write_story_value(hprog, "salvador.tributeTotal", v)
			sync_fn.call("已更新累计上缴金块")
		))
		gc["box"].add_child(gf)
		box.add_child(gc["panel"])

	# 5. 世界地图探索度
	var exp_d: Dictionary = st.runtime().get("exploration", {})
	var exp_tot := int(exp_d.get("total", 0))
	var exp_unrep := int(exp_d.get("unreported", 0))
	var exp_pct := minf(100.0, float(exp_tot) / 4050.0 * 100.0)
	var exp_unrep_badge := Uw2ExpShared.make_badge("未报告 %d" % exp_unrep, "warn" if exp_unrep > 0 else "dim")
	var exp_sum := Uw2ExpShared.make_summary_box("世界地图探索度", [
		Uw2ExpShared.make_badge("已全开" if exp_tot >= 4050 else "探索中", "ok" if exp_tot >= 4050 else "muted"),
		exp_unrep_badge,
	], [
		{"label": "已探索总格数", "val": str(exp_tot)},
		{"label": "未报告格数", "val": str(exp_unrep)},
		{"label": "完成度 %", "val": "%.1f%%" % exp_pct},
	])
	box.add_child(exp_sum)

	var ec := Uw2ExpShared.make_section_card("探索地图缩略图与操作")
	ec["box"].add_child(Uw2ExpShared.ExploreMiniCanvas.new(st))
	var ebtns := HFlowContainer.new(); ebtns.add_theme_constant_override("h_separation", 8); ebtns.add_theme_constant_override("v_separation", 6)
	var b_all := Button.new(); b_all.text = "全开世界地图"; Uw2WorkbenchShell.style_btn(b_all, true, true)
	b_all.pressed.connect(func() -> void: Uw2WorldHelpers.reveal_entire_world_map(st); sync_fn.call("已全开世界探索地图"); refresh.call())
	var b_unr := Button.new(); b_unr.text = "清零未报告格数"; Uw2WorkbenchShell.style_btn(b_unr, false, true)
	b_unr.pressed.connect(func() -> void: exp_d["unreported"] = 0; sync_fn.call("已清零未报告探索格数"); refresh.call())
	var b_rst := Button.new(); b_rst.text = "重置探索迷雾"; Uw2WorkbenchShell.style_btn(b_rst, false, true, true)
	b_rst.pressed.connect(func() -> void: Uw2WorldHelpers.clear_explore_map(st); sync_fn.call("已重置世界探索迷雾"); refresh.call())
	ebtns.add_child(b_all); ebtns.add_child(b_unr); ebtns.add_child(b_rst)
	ec["box"].add_child(ebtns)
	ec["box"].add_child(Uw2ExpShared.make_num_editor("未报告格数 (EXPLORE_UNREP)", exp_unrep, 0, 4000, func(v: int) -> void:
		exp_d["unreported"] = v
		Uw2WorkbenchShell.set_pill(exp_unrep_badge, "未报告 %d" % v, "gold" if v > 0 else "")
		exp_unrep_badge.modulate.a = 1.0 if v > 0 else 0.72
		((exp_sum.get_meta("kpi_vals") as Array)[1] as Label).text = str(v)
		sync_fn.call("已更新未报告探索格数")
	))
	box.add_child(ec["panel"])

static func _render_npc_fleets(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var active_ids: Array[int] = []
	var fleet_ids: Array[int] = []
	var only_act := bool(state["fleet_only_active"])
	for f in range(1, 70):
		var fl := st.fleet(f)
		var ac := Uw2WorldHelpers.fleet_ship_count(fl)
		var is_a := (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0 or ac > 0 or fl.get("admiral", null) != null
		if is_a: active_ids.append(f)
		if (not only_act) or is_a: fleet_ids.append(f)

	root.add_child(Uw2ExpShared.make_chip_row([
		["active", "仅活跃舰队 (%d)" % active_ids.size()],
		["all", "全部 1..69 (69)"],
	], "active" if only_act else "all", func(v: String) -> void:
		state["fleet_only_active"] = (v == "active"); refresh.call()
	))

	if not fleet_ids.is_empty() and not (int(state["selected_fleet_id"]) in fleet_ids):
		state["selected_fleet_id"] = fleet_ids[0]
	var sel_id := clampi(int(state["selected_fleet_id"]), 1, 69)

	var split := Uw2WorkbenchShell.make_split(0.36)
	var sc_l := Uw2WorkbenchShell.make_list_scroll()
	sc_l["scroll"].size_flags_stretch_ratio = 0.78
	var lst_l: VBoxContainer = sc_l["list"]
	for f in fleet_ids:
		var fl := st.fleet(f)
		var ac := Uw2WorldHelpers.fleet_ship_count(fl)
		var cf := f
		var btn := Uw2WorkbenchShell.make_row_card(f == sel_id, func() -> void:
			state["selected_fleet_id"] = cf; refresh.call()
		)
		var mis := int(fl.get("mission", 0))
		var mlbl := str(Uw2ExpShared.FLEET_MISSION_NAMES.get(mis, "任务 %d" % mis))
		var ll := str(Uw2ExpShared.format_lat_lon(int(fl.get("x", 0)), int(fl.get("y", 0)))["full"])
		Uw2WorkbenchShell.fill_row_card_lr(
			btn,
			"#%d %s\n母港:%s · %s · %s" % [f, Uw2ExpShared.get_person_name(st, fl.get("admiral", null)), Uw2ExpShared.get_port_name(st, fl.get("homePort", 255)), mlbl, ll],
			"%d船" % ac
		)
		lst_l.add_child(btn)
	if fleet_ids.is_empty():
		lst_l.add_child(Uw2WorkbenchShell.make_empty_box("无符合条件的舰队"))

	var sc_r := Uw2ExpShared.make_scroll_vbox(10)
	sc_r["scroll"].size_flags_stretch_ratio = 1.32
	var rbox: VBoxContainer = sc_r["box"]
	var fl := st.fleet(sel_id)
	var ac := Uw2WorldHelpers.fleet_ship_count(fl)
	var goods_names := Uw2ExpShared.get_goods_names(st, ctx.get("gaiden_assets", null))
	var cg_v: Variant = fl.get("cargoGood", null)
	var cg_lbl := "%s ×%d" % [str(goods_names[int(cg_v)]) if (cg_v != null and int(cg_v) >= 0 and int(cg_v) < goods_names.size()) else "无", int(fl.get("cargoAmt", 0))]
	var is_a := (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0
	var mis := int(fl.get("mission", 0))
	var fl_sum := Uw2ExpShared.make_summary_box(
		"舰队 #%d · 提督 %s" % [sel_id, Uw2ExpShared.get_person_name(st, fl.get("admiral", null))],
		[
			Uw2ExpShared.make_badge("活跃" if is_a else "休眠", "ok" if is_a else "muted"),
			Uw2ExpShared.make_badge(str(Uw2ExpShared.FLEET_MISSION_NAMES.get(mis, "任务 %d" % mis))),
		],
		[
			{"label": "母港", "val": Uw2ExpShared.get_port_name(st, fl.get("homePort", 255))},
			{"label": "坐标", "val": str(Uw2ExpShared.format_lat_lon(int(fl.get("x", 0)), int(fl.get("y", 0)))["full"])},
			{"label": "现役船数", "val": "%d/10" % ac, "danger": ac == 0},
			{"label": "载货", "val": cg_lbl},
			{"label": "舰队资金", "val": str(int(fl.get("funds", 0)))},
			{"label": "战力", "val": str(int(fl.get("strength", 0)))},
		]
	)
	rbox.add_child(fl_sum)

	var ed_c := Uw2ExpShared.make_section_card("舰队参数编辑")
	var ef := Uw2ExpShared.make_fields_grid(2)
	var port_opts := []
	for i in range(Uw2WorldHelpers.TOTAL_PORTS): port_opts.append([i, "%d: %s" % [i, Uw2ExpShared.get_port_name(st, i)]])
	port_opts.append([Uw2Flags.EMPTY_SLOT, "海上/无母港 (255)"])
	ef.add_child(Uw2ExpShared.make_select_field("母港", port_opts, int(fl.get("homePort", 255)), func(v: int) -> void:
		fl["homePort"] = v; sync_fn.call("已更新舰队 #%d 母港为 %s" % [sel_id, Uw2ExpShared.get_port_name(st, v)]); refresh.call()
	))
	var m_opts := []
	for i in range(12): m_opts.append([i, str(Uw2ExpShared.FLEET_MISSION_NAMES.get(i, "任务 %d" % i))])
	if mis > 11: m_opts.append([mis, "未知任务 (%d)" % mis])
	ef.add_child(Uw2ExpShared.make_select_field("任务 (mission)", m_opts, mis, func(v: int) -> void:
		fl["mission"] = v; sync_fn.call("已更新舰队 #%d 任务" % sel_id); refresh.call()
	))
	var fl_kpis: Array = fl_sum.get_meta("kpi_vals")
	ef.add_child(Uw2ExpShared.make_num_editor("坐标 X", int(fl.get("x", 0)), 0, 2160, func(v: int) -> void:
		fl["x"] = v; (fl_kpis[1] as Label).text = str(Uw2ExpShared.format_lat_lon(v, int(fl.get("y", 0)))["full"]); sync_fn.call("已更新舰队 #%d X" % sel_id)
	))
	ef.add_child(Uw2ExpShared.make_num_editor("坐标 Y", int(fl.get("y", 0)), 0, 1080, func(v: int) -> void:
		fl["y"] = v; (fl_kpis[1] as Label).text = str(Uw2ExpShared.format_lat_lon(int(fl.get("x", 0)), v)["full"]); sync_fn.call("已更新舰队 #%d Y" % sel_id)
	))
	ef.add_child(Uw2ExpShared.make_num_editor("舰队资金", int(fl.get("funds", 0)), 0, 65535, func(v: int) -> void:
		fl["funds"] = v; (fl_kpis[4] as Label).text = str(v); sync_fn.call("已更新舰队 #%d 资金" % sel_id)
	))
	ef.add_child(Uw2ExpShared.make_num_editor("战力 (strength)", int(fl.get("strength", 0)), 0, 255, func(v: int) -> void:
		fl["strength"] = v; (fl_kpis[5] as Label).text = str(v); sync_fn.call("已更新舰队 #%d 战力" % sel_id)
	))
	ef.add_child(Uw2ExpShared.make_num_editor("停港天数", int(fl.get("stayDays", 0)), 0, 255, func(v: int) -> void:
		fl["stayDays"] = v; sync_fn.call("已更新舰队 #%d 停港天数" % sel_id)
	))
	ed_c["box"].add_child(ef)
	rbox.add_child(ed_c["panel"])

	var sl_c := Uw2ExpShared.make_section_card("10 艘船位只读状态")
	for k in range(Uw2Flags.FLEET_SHIPS):
		var sl := Uw2WorldHelpers.fleet_ship_slot(fl, k)
		var flg := int(sl.get("flags", 0))
		var is_act := (flg & Uw2Flags.ShipSlotFlag["ACTIVE"]) != 0
		var is_bld := (flg & Uw2Flags.ShipSlotFlag["BUILDING"]) != 0
		var st_s := "现役" if is_act else ("建造/寄存" if is_bld else "空位")
		var sh_id := int(sl.get("ship", 255))
		var snm := Uw2TextUtil.clean_text(str(st.ship(sh_id).get("name", ""))) if sh_id < 72 else ""
		if snm.is_empty(): snm = "船#%d" % sh_id
		sl_c["box"].add_child(Uw2WorkbenchShell.make_kv_row(
			"#%d [%s] %s" % [k, st_s, snm],
			"耐久 %d/%d · 水手 %d · 炮 %d · 转/推 %d/%d" % [int(sl.get("durability", 0)), int(sl.get("maxDurability", 0)), int(sl.get("crew", 0)), int(sl.get("guns", 0)), int(sl.get("turn", 0)), int(sl.get("propulsion", 0))]
		))
	rbox.add_child(sl_c["panel"])

	split.add_child(sc_l["scroll"])
	split.add_child(sc_r["scroll"])
	root.add_child(split)

static func _render_readonly_debug(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var g := st.globals()
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var sc := Uw2ExpShared.make_scroll_vbox(10)
	var box: VBoxContainer = sc["box"]
	root.add_child(sc["scroll"])

	# 1. 航海日志
	var log_c := Uw2ExpShared.make_section_card("航海日志（只读检索）")
	var lctrl := HBoxContainer.new(); lctrl.add_theme_constant_override("separation", 8)
	var lsearch := LineEdit.new(); lsearch.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lsearch.placeholder_text = "按关键字或类型编号过滤..."; lsearch.text = str(state["log_search"])
	var clb := Button.new(); clb.text = "清空日志缓冲"; Uw2WorkbenchShell.style_btn(clb, false, true, true)
	clb.pressed.connect(func() -> void:
		Uw2WorldHelpers.clear_trade_logs_buffer(st)
		st.extra_trade_logs.clear()
		sync_fn.call("已清空航海日志缓冲"); refresh.call()
	)
	lctrl.add_child(lsearch); lctrl.add_child(clb)
	log_c["box"].add_child(lctrl)

	var entries := Uw2WorldHelpers.collect_trade_log_entries(st)
	var log_sc := ScrollContainer.new()
	log_sc.custom_minimum_size = Vector2(0, 170)
	log_sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var log_lst := VBoxContainer.new(); log_lst.size_flags_horizontal = Control.SIZE_EXPAND_FILL; log_lst.add_theme_constant_override("separation", 4)
	log_sc.add_child(log_lst)
	var render_logs := func() -> void:
		for ch in log_lst.get_children(): log_lst.remove_child(ch); ch.queue_free()
		var q := str(state["log_search"]).strip_edges().to_lower()
		var cnt := 0
		for i in range(entries.size() - 1, -1, -1):
			var e: Dictionary = entries[i]
			var ds := Uw2ExpShared.format_trade_log_date(int(e.get("dateWord", 0)))
			var desc := Uw2ExpShared.describe_trade_log(st, e, ctx.get("gaiden_assets", null))
			var full := "[%s] %s" % [ds, desc]
			if not q.is_empty() and full.to_lower().find(q) < 0 and str(int(e.get("type", 0))).find(q) < 0: continue
			cnt += 1
			log_lst.add_child(Uw2WorkbenchShell.make_kv_row(ds, desc))
		if cnt == 0:
			log_lst.add_child(Uw2WorkbenchShell.make_empty_box("暂无航海日志" if entries.is_empty() else "无匹配日志"))
	lsearch.text_changed.connect(func(nt: String) -> void: state["log_search"] = nt; render_logs.call())
	render_logs.call()
	log_c["box"].add_child(log_sc)
	box.add_child(log_c["panel"])

	# 2. 剧情与工作状态机
	var ws := Uw2StoryBusiness.get_work_state(st)
	var fsm_c := Uw2ExpShared.make_section_card("剧情与工作状态机")
	var unlock := bool(state["unlock_danger_debug"])
	fsm_c["box"].add_child(Uw2ExpShared.make_checkbox("解锁高危调试（允许修改剧本章节）", unlock, func(on: bool) -> void:
		state["unlock_danger_debug"] = on; refresh.call()
	))
	var hero_kv := Uw2WorkbenchShell.make_kv_row("主角剧本 (章 / 节)", "%d / %d" % [int(g.get("heroChap", 0)), int(g.get("heroSec", 0))], Uw2Theme.RARE_GOLD)
	var common_kv := Uw2WorkbenchShell.make_kv_row("共用工作 (章 / 节)", "%d / %d" % [int(g.get("commonChap", 0)), int(g.get("commonSec", 0))])
	if unlock:
		fsm_c["box"].add_child(Uw2WorkbenchShell.make_speech_box("高危警告：直接修改剧本章节 (heroChap/heroSec/commonChap/commonSec) 可能导致剧情卡死或事件错乱！", true))
		var cf := Uw2ExpShared.make_fields_grid(2)
		var sync_chaps := func() -> void:
			(hero_kv.get_child(1) as Label).text = "%d / %d" % [int(g.get("heroChap", 0)), int(g.get("heroSec", 0))]
			(common_kv.get_child(1) as Label).text = "%d / %d" % [int(g.get("commonChap", 0)), int(g.get("commonSec", 0))]
		cf.add_child(Uw2ExpShared.make_num_editor("主角剧本 章 (heroChap)", int(g.get("heroChap", 0)), 0, 255, func(v: int) -> void: g["heroChap"] = v; sync_chaps.call(); sync_fn.call("已修改主角剧本 章")))
		cf.add_child(Uw2ExpShared.make_num_editor("主角剧本 节 (heroSec)", int(g.get("heroSec", 0)), 0, 255, func(v: int) -> void: g["heroSec"] = v; sync_chaps.call(); sync_fn.call("已修改主角剧本 节")))
		cf.add_child(Uw2ExpShared.make_num_editor("共用工作 章 (commonChap)", int(g.get("commonChap", 0)), 0, 255, func(v: int) -> void: g["commonChap"] = v; sync_chaps.call(); sync_fn.call("已修改共用工作 章")))
		cf.add_child(Uw2ExpShared.make_num_editor("共用工作 节 (commonSec)", int(g.get("commonSec", 0)), 0, 255, func(v: int) -> void: g["commonSec"] = v; sync_chaps.call(); sync_fn.call("已修改共用工作 节")))
		fsm_c["box"].add_child(cf)

	var tport := int(ws.get("targetPort", 255))
	var tpers := int(ws.get("targetPerson", 255))
	var tit := int(ws.get("targetItem", 255))
	var tit_nm := "无"
	if tit != Uw2Flags.EMPTY_SLOT and tit < 120:
		var nm_i := Uw2TextUtil.clean_text(str(st.get_item(tit).get("name", "")))
		tit_nm = nm_i if not nm_i.is_empty() else ("物品#%d" % tit)
	fsm_c["box"].add_child(hero_kv)
	fsm_c["box"].add_child(common_kv)
	fsm_c["box"].add_child(Uw2WorkbenchShell.make_kv_row("海上状态位", "seaFlags=0x%x · seaFlags2=0x%x" % [int(g.get("seaFlags", 0)), int(g.get("seaFlags2", 0))]))
	var compact_dbg := Uw2WorkbenchShell.is_compact_global()
	var view_str := "port(%d,%d) hero(%d,%d) sea(%d,%d)" % [int(g.get("portViewX", 0)), int(g.get("portViewY", 0)), int(g.get("heroWinX", 0)), int(g.get("heroWinY", 0)), int(g.get("seaViewX", 0)), int(g.get("seaViewY", 0))] if compact_dbg else "portView=(%d,%d) · heroWin=(%d,%d) · seaView=(%d,%d)" % [int(g.get("portViewX", 0)), int(g.get("portViewY", 0)), int(g.get("heroWinX", 0)), int(g.get("heroWinY", 0)), int(g.get("seaViewX", 0)), int(g.get("seaViewY", 0))]
	fsm_c["box"].add_child(Uw2WorkbenchShell.make_kv_row("视口 / 坐标", view_str))
	fsm_c["box"].add_child(Uw2WorkbenchShell.make_kv_row("工作状态机", "flags=0x%x · curKind=%d · curParam=%d" % [int(ws.get("flags", 0)), int(ws.get("curKind", 0)), int(ws.get("curParam", 0))]))
	fsm_c["box"].add_child(Uw2WorkbenchShell.make_kv_row("目标港口 / 人物", "%s (%d) / %s (%d)" % [Uw2ExpShared.get_port_name(st, tport), tport, Uw2ExpShared.get_person_name(st, tpers), tpers]))
	fsm_c["box"].add_child(Uw2WorkbenchShell.make_kv_row("目标物品 / 敕命章", "%s (%d) / %d" % [tit_nm, tit, int(ws.get("royalChap", 0))]))
	box.add_child(fsm_c["panel"])

	# 3. 全局船型模板只读速览
	var max_st := 31 if st.is_gaiden else 24
	var tpl_c := Uw2ExpShared.make_section_card("全局船型模板只读速览 (0..%d)" % max_st)
	var tpl_sc := ScrollContainer.new(); tpl_sc.custom_minimum_size = Vector2(0, 200)
	tpl_sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var tpl_lst := VBoxContainer.new(); tpl_lst.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tpl_lst.add_theme_constant_override("separation", 3)
	tpl_sc.add_child(tpl_lst)
	for t in range(max_st + 1):
		var stp := st.ship_type(t)
		var tpl_fmt := "耐%d 转%d 推%d 载%d 炮%d 人%d 工%d 价%d" if compact_dbg else "耐久 %d · 转向 %d · 推进 %d · 载重 %d · 最大炮 %d · 最小水手 %d · 工业 %d · 造价 %d"
		tpl_lst.add_child(Uw2WorkbenchShell.make_kv_row(
			"#%d %s" % [t, Uw2ExpShared.get_ship_type_name(st, t)],
			tpl_fmt % [
				int(stp.get("durability", 0)), int(stp.get("turn", 0)), int(stp.get("propulsion", 0)),
				int(stp.get("capacity", 0)), int(stp.get("maxGuns", 0)), int(stp.get("minCrew", 0)),
				int(stp.get("buildLevel", 0)), int(stp.get("price", 0)),
			]
		))
	tpl_c["box"].add_child(tpl_sc)
	box.add_child(tpl_c["panel"])
