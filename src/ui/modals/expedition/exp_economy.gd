class_name Uw2ExpEconomy
extends RefCounted
## Expedition Console Tab 1: 港口经济 (economy).
##

static func _avg_price_pct(eco: Dictionary) -> int:
	var prices: Array = eco.get("prices", [])
	var s := 0
	for k in range(mini(10, prices.size())):
		s += int(prices[k])
	return int(roundf(float(s) / 10.0 + 50.0))

static func _item_label(st: Uw2GameState, item_id: int) -> String:
	if item_id == Uw2Flags.EMPTY_SLOT:
		return "255 - 空"
	var nm := Uw2TextUtil.clean_text(str(st.get_item(item_id).get("name", "")))
	return "#%d %s" % [item_id, nm if not nm.is_empty() else ("道具 #%d" % item_id)]

static func _build_eco_base_section(p: Dictionary, eco: Dictionary, port_name: String, cur_nat: int, price_reg_names: Array, reg_grp_names: Array, commit: Callable) -> PanelContainer:
	var eco_extra := Uw2WorldHelpers.get_port_eco_extra(eco)
	var base_c := Uw2ExpShared.make_section_card("基础与归属")
	var bb: VBoxContainer = base_c["box"]
	bb.add_child(Uw2ExpShared.make_checkbox("同盟/双倍收益标志 (region bit3)", (int(p.get("region", 0)) & Uw2Flags.PortRegion["IMPORTANT"]) != 0, func(on: bool) -> void:
		var r := int(p.get("region", 0))
		p["region"] = (r | Uw2Flags.PortRegion["IMPORTANT"]) if on else (r & ~Uw2Flags.PortRegion["IMPORTANT"])
		commit.call("已%s %s 同盟/翻倍收益标志" % ["开启" if on else "关闭", port_name])
	))
	var bf := Uw2ExpShared.make_fields_grid(2)
	var nat_opts := []
	for ni in range(Uw2ExpShared.COUNTRY_NAMES.size()):
		nat_opts.append([ni, "%d: %s" % [ni, Uw2ExpShared.COUNTRY_NAMES[ni]]])
	bf.add_child(Uw2ExpShared.make_select_field("所属国家", nat_opts, cur_nat, func(nat: int) -> void:
		p["region"] = (int(p.get("region", 0)) & ~Uw2Flags.PortRegion["OWNER_MASK"]) | (nat & Uw2Flags.PortRegion["OWNER_MASK"])
		commit.call("已将 %s 归属设为 %s" % [port_name, Uw2ExpShared.COUNTRY_NAMES[nat] if nat < Uw2ExpShared.COUNTRY_NAMES.size() else str(nat)])
	))
	bf.add_child(Uw2ExpShared.make_num_editor("商业值", int(eco.get("commerce", 0)), 0, 1000, func(v: int) -> void:
		eco["commerce"] = v; commit.call("%s 商业值已设为 %d" % [port_name, v])
	))
	bf.add_child(Uw2ExpShared.make_num_editor("商业投资", int(eco.get("commerceInvest", 0)), 0, Uw2Flags.MAX_INVEST, func(v: int) -> void:
		eco["commerceInvest"] = v; commit.call("%s 商业投资已设为 %d" % [port_name, v])
	))
	bf.add_child(Uw2ExpShared.make_num_editor("工业值", int(eco.get("industry", 0)), 0, 1000, func(v: int) -> void:
		eco["industry"] = v; commit.call("%s 工业值已设为 %d" % [port_name, v])
	))
	bf.add_child(Uw2ExpShared.make_num_editor("工业投资", int(eco.get("industryInvest", 0)), 0, Uw2Flags.MAX_INVEST, func(v: int) -> void:
		eco["industryInvest"] = v; commit.call("%s 工业投资已设为 %d" % [port_name, v])
	))
	var bdays_v := int(eco_extra["buildDays"]) if eco_extra["buildDays"] != null else 255
	bf.add_child(Uw2ExpShared.make_num_editor("造船剩余天数（255=无）", bdays_v, 0, 255, func(v: int) -> void:
		eco["buildDays"] = null if v == 255 else v
		commit.call("%s 造船剩余天数已设为 %d" % [port_name, v])
	))
	var liq_opts := []
	for li in range(Uw2NameCatalog.LIQUORS.size()):
		liq_opts.append([li, "%d: %s" % [li, Uw2NameCatalog.LIQUORS[li]]])
	bf.add_child(Uw2ExpShared.make_select_field("酒馆招牌酒", liq_opts, int(eco.get("liquor", 0)), func(v: int) -> void:
		eco["liquor"] = v
		commit.call("%s 酒馆招牌酒已设为 %s" % [port_name, Uw2NameCatalog.LIQUORS[v] if v < Uw2NameCatalog.LIQUORS.size() else str(v)])
	))
	var pr_opts := []
	for pri in range(price_reg_names.size()):
		pr_opts.append([pri, "%d: %s" % [pri, price_reg_names[pri]]])
	bf.add_child(Uw2ExpShared.make_select_field("所属物价区", pr_opts, int(eco.get("priceRegion", 0)), func(v: int) -> void:
		eco["priceRegion"] = v; commit.call("%s 所属物价区已设为 %s" % [port_name, price_reg_names[v] if v < price_reg_names.size() else str(v)])
	))
	var rg_opts := []
	for rgi in range(reg_grp_names.size()):
		rg_opts.append([rgi, "%d: %s" % [rgi, reg_grp_names[rgi]]])
	bf.add_child(Uw2ExpShared.make_select_field("海域群组", rg_opts, int(eco.get("regionGroup", 0)), func(v: int) -> void:
		eco["regionGroup"] = v; commit.call("%s 海域群组已设为 %s" % [port_name, reg_grp_names[v] if v < reg_grp_names.size() else str(v)])
	))
	bb.add_child(bf)
	return base_c["panel"]

static func _build_eco_influence_section(eco: Dictionary, port_name: String, cur_nat: int, commit: Callable) -> PanelContainer:
	var inf_arr: Array = eco.get("influence", [])
	var inf_sum := 0
	for i in range(mini(6, inf_arr.size())):
		inf_sum += int(inf_arr[i])
	var inf_ab := Uw2WorkbenchShell.make_action_box(8)
	var inf_hdr := HBoxContainer.new(); inf_hdr.add_theme_constant_override("separation", 8)
	var inf_tl := Label.new(); inf_tl.text = "6 国支持度 (总和必须为 100)"; inf_tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	inf_tl.add_theme_font_override("font", Uw2Theme.build_font(true)); inf_tl.add_theme_font_size_override("font_size", 14)
	inf_hdr.add_child(inf_tl)
	inf_hdr.add_child(Uw2ExpShared.make_badge("当前总和: %d / 100" % inf_sum, "ok" if inf_sum == 100 else "warn"))
	inf_ab["box"].add_child(inf_hdr)
	var inf_f := Uw2ExpShared.make_fields_grid(3)
	for i in range(6):
		var ci := i
		var cur_inf := int(inf_arr[ci]) if ci < inf_arr.size() else 0
		inf_f.add_child(Uw2ExpShared.make_num_editor(Uw2ExpShared.COUNTRY_NAMES[ci], cur_inf, 0, 100, func(v: int) -> void:
			if ci < inf_arr.size():
				inf_arr[ci] = v
			commit.call("%s %s支持度已设为 %d%%" % [port_name, Uw2ExpShared.COUNTRY_NAMES[ci], v])
		))
	inf_ab["box"].add_child(inf_f)
	var inf_btns := HBoxContainer.new(); inf_btns.add_theme_constant_override("separation", 8)
	var bal_b := Button.new(); bal_b.text = "自动平衡至 100"; Uw2WorkbenchShell.style_btn(bal_b, true, true)
	bal_b.pressed.connect(func() -> void:
		var vals: Array[int] = []; var total := 0
		for i in range(6):
			var vv := clampi(int(inf_arr[i]) if i < inf_arr.size() else 0, 0, 100)
			vals.append(vv); total += vv
		var diff := 100 - total
		var order: Array[int] = [0, 1, 2, 3, 4, 5]
		order.sort_custom(func(a: int, b: int) -> bool: return vals[a] > vals[b])
		while diff != 0:
			var prog := false
			for oi in order:
				if diff > 0 and vals[oi] < 100:
					var step := mini(diff, 100 - vals[oi]); vals[oi] += step; diff -= step; prog = true
				elif diff < 0 and vals[oi] > 0:
					var step := mini(-diff, vals[oi]); vals[oi] -= step; diff += step; prog = true
				if diff == 0: break
			if not prog: break
		for i in range(mini(6, inf_arr.size())):
			inf_arr[i] = vals[i]
		commit.call("%s 支持度已自动平衡至 100%%" % port_name)
	)
	var own_b := Button.new(); own_b.text = "全归属国 100%"; own_b.disabled = cur_nat >= 6; Uw2WorkbenchShell.style_btn(own_b, false, true)
	own_b.pressed.connect(func() -> void:
		if cur_nat >= 6: return
		for i in range(mini(6, inf_arr.size())):
			inf_arr[i] = 100 if i == cur_nat else 0
		commit.call("%s 支持度已设为 %s 100%%" % [port_name, Uw2ExpShared.COUNTRY_NAMES[cur_nat]])
	)
	inf_btns.add_child(bal_b); inf_btns.add_child(own_b); inf_ab["box"].add_child(inf_btns)
	return inf_ab["panel"]

static func _build_eco_prices_and_shop(st: Uw2GameState, eco: Dictionary, port_name: String, rbox: VBoxContainer, commit: Callable) -> void:
	var price_c := Uw2ExpShared.make_section_card("10 类商品物价指数 (原始 0..100，显示为 +50%)")
	var prices_arr: Array = eco.get("prices", [])
	var pf := Uw2ExpShared.make_fields_grid(2)
	for k in range(10):
		var ck := k
		var raw_p := int(prices_arr[ck]) if ck < prices_arr.size() else 50
		pf.add_child(Uw2ExpShared.make_num_editor("%s (%d%%)" % [Uw2ExpShared.GOOD_CATEGORY_NAMES[ck], raw_p + 50], raw_p, 0, 100, func(v: int) -> void:
			if ck < prices_arr.size(): prices_arr[ck] = v
			commit.call("%s %s物价已设为 %d%%" % [port_name, Uw2ExpShared.GOOD_CATEGORY_NAMES[ck], v + 50])
		))
	price_c["box"].add_child(pf)
	var pbtns := HBoxContainer.new(); pbtns.add_theme_constant_override("separation", 8)
	for pspec in [["全低价 (50%)", 0], ["全基准 (100%)", 50], ["全高价 (150%)", 100]]:
		var b := Button.new(); b.text = str(pspec[0]); Uw2WorkbenchShell.style_btn(b, false, true)
		var rv := int(pspec[1])
		b.pressed.connect(func() -> void:
			for k in range(mini(10, prices_arr.size())): prices_arr[k] = rv
			commit.call("%s 全部物价已设为 %d%%" % [port_name, rv + 50])
		)
		pbtns.add_child(b)
	price_c["box"].add_child(pbtns)
	rbox.add_child(price_c["panel"])

	var shop_c := Uw2ExpShared.make_section_card("道具店 4 格货架 (含夜市第 4 格)")
	var item_opts := [[-1, "（空）"]]
	for ii in range(Uw2WorldHelpers.TOTAL_ITEMS):
		item_opts.append([ii, _item_label(st, ii)])
	var shop_arr: Array = eco.get("shopItems", [])
	var shf := Uw2ExpShared.make_fields_grid(2)
	var slot_lbls := ["常规货架 #1", "常规货架 #2", "常规货架 #3", "夜市货架 #4"]
	for s in range(4):
		var cs_i := s
		var cur_it: Variant = shop_arr[cs_i] if cs_i < shop_arr.size() else null
		var cur_it_i := -1 if (cur_it == null or int(cur_it) == Uw2Flags.EMPTY_SLOT) else int(cur_it)
		shf.add_child(Uw2ExpShared.make_select_field(slot_lbls[cs_i], item_opts, cur_it_i, func(v: int) -> void:
			if cs_i < shop_arr.size(): shop_arr[cs_i] = null if v < 0 else v
			commit.call("%s %s 已设为 %s" % [port_name, slot_lbls[cs_i], "空" if v < 0 else _item_label(st, v)])
		))
	shop_c["box"].add_child(shf)
	rbox.add_child(shop_c["panel"])

static func _build_eco_cache_section(st: Uw2GameState, eco: Dictionary, state: Dictionary, price_reg_names: Array, goods_names: Array, refresh: Callable, commit: Callable) -> PanelContainer:
	var ext_c := Uw2ExpShared.make_section_card("造船厂中古船缓存 (最近 3 港) & 物价区基准")
	var eb: VBoxContainer = ext_c["box"]
	for c_i in range(3):
		var cache := st.used_ship_cache(c_i)
		var cp: Variant = cache.get("port", null)
		var plbl := "空" if (cp == null or int(cp) == Uw2Flags.EMPTY_SLOT) else ("#%d %s" % [int(cp), Uw2ExpShared.get_port_name(st, int(cp))])
		var stypes: Array = cache.get("shipTypes", [])
		var snames: Array[String] = []
		for k in range(mini(5, stypes.size())):
			if stypes[k] != null and int(stypes[k]) != Uw2Flags.EMPTY_SLOT:
				snames.append(Uw2ExpShared.get_ship_type_name(st, int(stypes[k])))
		eb.add_child(Uw2WorkbenchShell.make_kv_row("缓存 #%d · %s" % [c_i + 1, plbl], " / ".join(snames) if not snames.is_empty() else "无中古船"))
	var pr_idx := clampi(int(eco.get("priceRegion", 0)), 0, 12)
	var pr_nm: String = str(price_reg_names[pr_idx]) if pr_idx < price_reg_names.size() else ("#%d" % pr_idx)
	var show_rp := bool(state["eco_show_region_prices"])
	var tog_rp := Button.new()
	tog_rp.text = ("收起物价区 %s 基准表" % pr_nm) if show_rp else ("展开物价区 %s 基准表 (9 种可买商品)" % pr_nm)
	Uw2WorkbenchShell.style_btn(tog_rp, show_rp, true)
	tog_rp.pressed.connect(func() -> void: state["eco_show_region_prices"] = not show_rp; refresh.call())
	eb.add_child(tog_rp)
	if show_rp:
		var rp := st.region_price(pr_idx)
		var bg_arr: Array = rp.get("buyGoods", []); var bb_arr: Array = rp.get("buyBase", []); var bl_arr: Array = rp.get("buyLevels", [])
		var buy_opts := [[-1, "（无）"]]
		for gi in range(goods_names.size()):
			buy_opts.append([gi, "#%d %s" % [gi, str(goods_names[gi])]])
		for k in range(9):
			var ck := k
			if ck > 0: eb.add_child(Uw2WorkbenchShell.make_divider())
			var bg_v: Variant = bg_arr[ck] if ck < bg_arr.size() else null
			var bg_i := -1 if (bg_v == null or int(bg_v) == Uw2Flags.EMPTY_SLOT) else int(bg_v)
			eb.add_child(Uw2ExpShared.make_select_field("可买商品 #%d" % (ck + 1), buy_opts, bg_i, func(v: int) -> void:
				if ck < bg_arr.size(): bg_arr[ck] = null if v < 0 else v
				commit.call("物价区 #%d 槽位 #%d 商品已更新" % [pr_idx, ck + 1])
			))
			var nf := Uw2ExpShared.make_fields_grid(2)
			nf.add_child(Uw2ExpShared.make_num_editor("买价基准 #%d" % (ck + 1), int(bb_arr[ck]) if ck < bb_arr.size() else 0, 0, 65535, func(v: int) -> void:
				if ck < bb_arr.size(): bb_arr[ck] = v
				commit.call("物价区 #%d 槽位 #%d 买价基准已设为 %d" % [pr_idx, ck + 1, v])
			))
			nf.add_child(Uw2ExpShared.make_num_editor("所需商业等级 #%d" % (ck + 1), int(bl_arr[ck]) if ck < bl_arr.size() else 0, 0, 255, func(v: int) -> void:
				if ck < bl_arr.size(): bl_arr[ck] = v
				commit.call("物价区 #%d 槽位 #%d 所需商业等级已设为 %d" % [pr_idx, ck + 1, v])
			))
			eb.add_child(nf)
	return ext_c["panel"]

static func render_economy_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var msgs: Uw2Messages = ctx.get("msgs", null)
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var cur_port_v: Variant = st.get_global("port", null)
	var cur_port := int(cur_port_v) if cur_port_v != null else -1
	if not bool(state["eco_has_picked"]) and cur_port >= 0 and cur_port < Uw2WorldHelpers.NORMAL_PORTS:
		state["eco_port_id"] = cur_port
	var sel_pid := clampi(int(state["eco_port_id"]), 0, Uw2WorldHelpers.NORMAL_PORTS - 1)
	state["eco_port_id"] = sel_pid

	var price_reg_names := Uw2ExpShared.get_price_region_names(msgs)
	var reg_grp_names := Uw2ExpShared.get_region_group_names(msgs)

	var search_inp := LineEdit.new()
	search_inp.placeholder_text = "搜索港口名或编号 (0..99)..."
	search_inp.text = str(state["eco_search"])
	root.add_child(search_inp)

	var split := Uw2WorkbenchShell.make_split(0.36)
	var sc_l := Uw2WorkbenchShell.make_list_scroll()
	sc_l["scroll"].size_flags_stretch_ratio = 0.72
	var list_l: VBoxContainer = sc_l["list"]

	var render_list := func() -> void:
		for ch in list_l.get_children():
			list_l.remove_child(ch); ch.queue_free()
		var kw := str(state["eco_search"]).strip_edges().to_lower()
		var ids: Array = []
		for pid in range(Uw2WorldHelpers.NORMAL_PORTS):
			var nm := Uw2ExpShared.get_port_name(st, pid)
			if not kw.is_empty() and nm.to_lower().find(kw) < 0 and str(pid).find(kw) < 0:
				continue
			ids.append(pid)
		if ids.is_empty():
			var emp := Label.new(); emp.text = "未找到匹配的港口"
			emp.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); list_l.add_child(emp)
			return
		Uw2ExpShared.populate_chunked(list_l, ids, func(pid_v: Variant) -> Control:
			var pid := int(pid_v); var nm := Uw2ExpShared.get_port_name(st, pid)
			var p := st.port(pid); var eco := st.get_port_economy(pid)
			var nat := int(p.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
			var nat_nm: String = str(Uw2ExpShared.COUNTRY_NAMES[nat]) if nat < Uw2ExpShared.COUNTRY_NAMES.size() else ("国家#%d" % nat)
			var btn := Uw2WorkbenchShell.make_row_card(pid == sel_pid, func() -> void:
				state["eco_port_id"] = pid; state["eco_has_picked"] = true; refresh.call()
			)
			btn.set_meta("uw2_no_hover_fx", true); btn.text = ""; btn.custom_minimum_size = Vector2(0, 56)
			var vb := VBoxContainer.new(); vb.set_anchors_preset(Control.PRESET_FULL_RECT)
			vb.offset_left = 12; vb.offset_right = -10; vb.offset_top = 6; vb.offset_bottom = -6
			vb.alignment = BoxContainer.ALIGNMENT_CENTER; vb.add_theme_constant_override("separation", 3); vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var top_r := HBoxContainer.new(); top_r.add_theme_constant_override("separation", 6); top_r.alignment = BoxContainer.ALIGNMENT_BEGIN; top_r.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var nm_l := Label.new(); nm_l.text = "#%d %s" % [pid, nm]; nm_l.add_theme_font_override("font", Uw2Theme.build_font(true)); nm_l.add_theme_font_size_override("font_size", 14); nm_l.add_theme_color_override("font_color", Uw2Theme.INK_DARK); nm_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
			top_r.add_child(nm_l)
			var nat_b := Uw2ExpShared.make_badge(nat_nm, "muted" if nat >= 6 else ""); nat_b.mouse_filter = Control.MOUSE_FILTER_IGNORE; top_r.add_child(nat_b)
			if pid == cur_port:
				var cur_b := Uw2ExpShared.make_badge("当前", "ok"); cur_b.mouse_filter = Control.MOUSE_FILTER_IGNORE; top_r.add_child(cur_b)
			var sub_l := Label.new(); sub_l.text = "商 %d / 工 %d · 物价 %d%%" % [int(eco.get("commerce", 0)), int(eco.get("industry", 0)), _avg_price_pct(eco)]
			sub_l.add_theme_font_size_override("font_size", 11); sub_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); sub_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
			vb.add_child(top_r); vb.add_child(sub_l); btn.add_child(vb)
			return btn
		, ids.size(), maxi(1, ids.size()))

	search_inp.text_changed.connect(func(nt: String) -> void: state["eco_search"] = nt; render_list.call())
	render_list.call()

	var sc_r := Uw2ExpShared.make_scroll_vbox(10); sc_r["scroll"].size_flags_stretch_ratio = 1.38
	var rbox: VBoxContainer = sc_r["box"]
	var pid := sel_pid; var port_name := Uw2ExpShared.get_port_name(st, pid); var p := st.port(pid); var eco := st.get_port_economy(pid)
	var commit := func(msg: String) -> void: sync_fn.call(msg); refresh.call()
	var cur_nat := int(p.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	var cur_nat_nm: String = str(Uw2ExpShared.COUNTRY_NAMES[cur_nat]) if cur_nat < Uw2ExpShared.COUNTRY_NAMES.size() else ("国家#%d" % cur_nat)

	var s_badges := [
		Uw2ExpShared.make_badge("所属国: %s" % cur_nat_nm, "muted" if cur_nat >= 6 else ""),
		Uw2ExpShared.make_badge("region 0x%02X" % int(p.get("region", 0)), "muted"),
	]
	if pid == cur_port: s_badges.append(Uw2ExpShared.make_badge("当前港口", "ok"))
	rbox.add_child(Uw2ExpShared.make_summary_box("#%d %s" % [pid, port_name], s_badges, [
		{"label": "商业值 / 投资", "val": "%d / %d" % [int(eco.get("commerce", 0)), int(eco.get("commerceInvest", 0))]},
		{"label": "工业值 / 投资", "val": "%d / %d" % [int(eco.get("industry", 0)), int(eco.get("industryInvest", 0))]},
		{"label": "平均物价%", "val": "%d%%" % _avg_price_pct(eco)},
	]))
	rbox.add_child(_build_eco_base_section(p, eco, port_name, cur_nat, price_reg_names, reg_grp_names, commit))

	var goods_names := Uw2ExpShared.get_goods_names(st, ctx.get("gaiden_assets", null))
	var spec_c := Uw2ExpShared.make_section_card("特产配置")
	var sf := Uw2ExpShared.make_fields_grid(2)
	var good_opts := [[-1, "（无特产）"]]
	for gi in range(goods_names.size()): good_opts.append([gi, "#%d %s" % [gi, str(goods_names[gi])]])
	var cur_sg: Variant = eco.get("specialtyGood", null)
	var cur_sg_i := -1 if (cur_sg == null or int(cur_sg) == Uw2Flags.EMPTY_SLOT) else int(cur_sg)
	sf.add_child(Uw2ExpShared.make_select_field("特产商品", good_opts, cur_sg_i, func(v: int) -> void:
		eco["specialtyGood"] = null if v < 0 else v
		commit.call("%s 特产商品已设为 %s" % [port_name, "无" if v < 0 else (str(goods_names[v]) if v < goods_names.size() else ("#%d" % v))])
	))
	sf.add_child(Uw2ExpShared.make_num_editor("特产基准价", int(eco.get("specialtyBase", 0)), 0, 65535, func(v: int) -> void:
		eco["specialtyBase"] = v; commit.call("%s 特产基准价已设为 %d" % [port_name, v])
	))
	sf.add_child(Uw2ExpShared.make_num_editor("出现所需商业等级", int(eco.get("specialtyLevel", 0)), 0, 255, func(v: int) -> void:
		eco["specialtyLevel"] = v; commit.call("%s 特产出现商业等级已设为 %d" % [port_name, v])
	))
	spec_c["box"].add_child(sf); rbox.add_child(spec_c["panel"])

	rbox.add_child(_build_eco_influence_section(eco, port_name, cur_nat, commit))
	_build_eco_prices_and_shop(st, eco, port_name, rbox, commit)
	rbox.add_child(_build_eco_cache_section(st, eco, state, price_reg_names, goods_names, refresh, commit))

	split.add_child(sc_l["scroll"]); split.add_child(sc_r["scroll"]); root.add_child(split)
