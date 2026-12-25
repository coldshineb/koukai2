class_name Uw2ExpDiplomacy
extends RefCounted
## Expedition Console Tab 5: 外交与人物 (diplomacy: 国家外交 / 酒吧女郎 / 住宅与国王).
##

static func render_diplomacy_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]

	root.add_child(Uw2ExpShared.make_chip_row([
		["countries", "国家外交"],
		["barmaids", "酒吧女郎"],
		["nobles", "住宅与国王"],
	], str(state["dip_sub"]), func(v: String) -> void:
		state["dip_sub"] = v
		refresh.call()
	))

	match str(state["dip_sub"]):
		"countries": _render_countries(root, ctx)
		"barmaids": _render_barmaids(root, ctx)
		_: _render_nobles(root, ctx)

static func _render_countries(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var src_id := clampi(int(state["dip_country"]), 0, 6)
	var c := st.country(src_id)

	var nat_chips := []
	for i in range(Uw2ExpShared.COUNTRY_NAMES.size()):
		nat_chips.append([str(i), "%d: %s" % [i, Uw2ExpShared.COUNTRY_NAMES[i]]])
	root.add_child(Uw2ExpShared.make_chip_row(nat_chips, str(src_id), func(v: String) -> void:
		state["dip_country"] = int(v)
		refresh.call()
	))

	var sc := Uw2ExpShared.make_scroll_vbox(10)
	var box: VBoxContainer = sc["box"]
	root.add_child(sc["scroll"])

	var port_opts := []
	for i in range(100):
		port_opts.append([i, "%d: %s" % [i, Uw2ExpShared.get_port_name(st, i)]])
	var ship_opts := []
	for t in range(25):
		ship_opts.append([t, "%d: %s" % [t, Uw2ExpShared.get_ship_type_name(st, t)]])

	var info_c := Uw2ExpShared.make_section_card("%s (#%d) 国家参数" % [Uw2ExpShared.COUNTRY_NAMES[src_id], src_id])
	var f := Uw2ExpShared.make_fields_grid(2)
	var cap_v: Variant = c.get("capitalPort", null)
	f.add_child(Uw2ExpShared.make_select_field("首都港口", port_opts, int(cap_v) if cap_v != null else 0, func(v: int) -> void:
		c["capitalPort"] = v; sync_fn.call("已更新首都港口"); refresh.call()
	))
	f.add_child(Uw2ExpShared.make_select_field("援助船型", ship_opts, int(c.get("aidShipType", 0)), func(v: int) -> void:
		c["aidShipType"] = v; sync_fn.call("已更新援助船型"); refresh.call()
	))
	f.add_child(Uw2ExpShared.make_num_editor("国力/收益", int(c.get("power", 0)), 0, 65535, func(v: int) -> void:
		c["power"] = v; sync_fn.call("已更新国力")
	))
	f.add_child(Uw2ExpShared.make_num_editor("资金援助 (千)", int(c.get("aidMoneyK", 0)), 0, 255, func(v: int) -> void:
		c["aidMoneyK"] = v; sync_fn.call("已更新资金援助")
	))
	f.add_child(Uw2ExpShared.make_num_editor("援助船数", int(c.get("aidShipCount", 0)), 0, 255, func(v: int) -> void:
		c["aidShipCount"] = v; sync_fn.call("已更新援助船数")
	))
	info_c["box"].add_child(f)

	var rels: Array = c.get("relations", [])
	var trs: Array = c.get("treaties", [])
	var qrow := HBoxContainer.new(); qrow.add_theme_constant_override("separation", 8)
	var b1 := Button.new(); b1.text = "全势力友好 100"; Uw2WorkbenchShell.style_btn(b1, true, true)
	b1.pressed.connect(func() -> void:
		for k in range(mini(7, rels.size())):
			if k != src_id: rels[k] = 100
		sync_fn.call("%s 对外友好度已全部设为 100" % Uw2ExpShared.COUNTRY_NAMES[src_id])
		refresh.call()
	)
	var b2 := Button.new(); b2.text = "解除所有封锁"; Uw2WorkbenchShell.style_btn(b2, false, true)
	b2.pressed.connect(func() -> void:
		for k in range(mini(7, trs.size())):
			trs[k] = int(trs[k]) & ~Uw2Flags.TreatyFlag["BLOCKADE"]
		sync_fn.call("%s 已解除全部封锁" % Uw2ExpShared.COUNTRY_NAMES[src_id])
		refresh.call()
	)
	var b3 := Button.new(); b3.text = "与主角国同盟"; Uw2WorkbenchShell.style_btn(b3, false, true)
	b3.pressed.connect(func() -> void:
		var hn := int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
		if hn < 0 or hn >= 7: return
		if hn == src_id:
			sync_fn.call("当前所选即为主角所属国")
			return
		if hn < trs.size():
			trs[hn] = (int(trs[hn]) | Uw2Flags.TreatyFlag["ALLY"]) & ~Uw2Flags.TreatyFlag["BLOCKADE"]
		var htrs: Array = st.country(hn).get("treaties", [])
		if src_id < htrs.size():
			htrs[src_id] = (int(htrs[src_id]) | Uw2Flags.TreatyFlag["ALLY"]) & ~Uw2Flags.TreatyFlag["BLOCKADE"]
		sync_fn.call("%s 已与 %s 结盟" % [Uw2ExpShared.COUNTRY_NAMES[src_id], Uw2ExpShared.COUNTRY_NAMES[hn]])
		refresh.call()
	)
	qrow.add_child(b1); qrow.add_child(b2); qrow.add_child(b3)
	info_c["box"].add_child(qrow)
	box.add_child(info_c["panel"])

	var mat_c := Uw2ExpShared.make_section_card("外交关系与条约矩阵")
	for k in range(7):
		if k == src_id: continue
		var ck := k
		var row_p := PanelContainer.new()
		row_p.add_theme_stylebox_override("panel", Uw2ExpShared.make_row_panel_style(false, 6, 10, 5))
		var hb := HBoxContainer.new(); hb.add_theme_constant_override("separation", 12); hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var lb := Label.new(); lb.text = "%d: %s" % [ck, Uw2ExpShared.COUNTRY_NAMES[ck]]
		lb.custom_minimum_size = Vector2(110, 0)
		lb.add_theme_font_override("font", Uw2Theme.build_font(true)); lb.add_theme_font_size_override("font_size", 13)
		hb.add_child(lb)
		var rel_v := int(rels[ck]) if ck < rels.size() else 50
		var red := Uw2ExpShared.make_num_editor("友好", rel_v, 0, 100, func(v: int) -> void:
			if ck < rels.size(): rels[ck] = v
			sync_fn.call("已更新友好度")
		)
		red.custom_minimum_size = Vector2(140, 0)
		hb.add_child(red)
		var tr_v := int(trs[ck]) if ck < trs.size() else 0
		hb.add_child(Uw2ExpShared.make_checkbox("同盟", (tr_v & Uw2Flags.TreatyFlag["ALLY"]) != 0, func(on: bool) -> void:
			if ck < trs.size():
				var cur := int(trs[ck])
				trs[ck] = (cur | Uw2Flags.TreatyFlag["ALLY"]) if on else (cur & ~Uw2Flags.TreatyFlag["ALLY"])
			sync_fn.call("已更新同盟状态"); refresh.call()
		))
		hb.add_child(Uw2ExpShared.make_checkbox("封锁", (tr_v & Uw2Flags.TreatyFlag["BLOCKADE"]) != 0, func(on: bool) -> void:
			if ck < trs.size():
				var cur := int(trs[ck])
				trs[ck] = (cur | Uw2Flags.TreatyFlag["BLOCKADE"]) if on else (cur & ~Uw2Flags.TreatyFlag["BLOCKADE"])
			sync_fn.call("已更新封锁状态"); refresh.call()
		))
		row_p.add_child(hb)
		mat_c["box"].add_child(row_p)
	box.add_child(mat_c["panel"])

static func _render_barmaids(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var ctrl := HBoxContainer.new(); ctrl.add_theme_constant_override("separation", 8)
	var search := LineEdit.new()
	search.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	search.placeholder_text = "搜索女郎姓名、港口或编号 (0..29)"
	search.text = str(state["barmaid_search"])
	var max_b := Button.new(); max_b.text = "全部女郎好感 100"; Uw2WorkbenchShell.style_btn(max_b, true, true)
	max_b.pressed.connect(func() -> void:
		for i in range(30):
			var bm := st.barmaid(i)
			if not bm.is_empty(): bm["affection"] = 100
		sync_fn.call("全部 30 位酒吧女郎好感度已设为 100")
		refresh.call()
	)
	ctrl.add_child(search); ctrl.add_child(max_b)
	root.add_child(ctrl)

	var sc := Uw2ExpShared.make_scroll_vbox(8)
	var lst: VBoxContainer = sc["box"]
	root.add_child(sc["scroll"])

	var quest_opts := [[255, "无委托 (255)"]]
	for qi in range(Uw2ExpShared.COUNTRY_NAMES.size()):
		quest_opts.append([qi, "国家舰队调查: %s (%d)" % [Uw2ExpShared.COUNTRY_NAMES[qi], qi]])

	var render_list_box := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(root, render_list_box)
	render_list_box[0] = func() -> void:
		var prev_scroll_y := int((sc["scroll"] as ScrollContainer).scroll_vertical)
		for ch in lst.get_children():
			lst.remove_child(ch); ch.queue_free()
		var q := str(state["barmaid_search"]).strip_edges().to_lower()
		for i in range(30):
			var bm := st.barmaid(i)
			if bm.is_empty(): continue
			var nm := Uw2TextUtil.clean_text(str(bm.get("name", "")))
			if nm.is_empty(): nm = "女郎 #%d" % i
			var pnm := Uw2ExpShared.get_port_name(st, bm.get("port", 0))
			if not q.is_empty() and nm.to_lower().find(q) < 0 and pnm.to_lower().find(q) < 0 and str(i).find(q) < 0:
				continue
			var ab := Uw2WorkbenchShell.make_action_box(6)
			var bx: VBoxContainer = ab["box"]
			var hd := HBoxContainer.new(); hd.add_theme_constant_override("separation", 6)
			var nl := Label.new(); nl.text = "#%d %s" % [i, nm]
			nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 14)
			var qv: Variant = bm.get("quest", null)
			var q_int := 255 if (qv == null or int(qv) == 255) else int(qv)
			var qd_v: Variant = bm.get("questDays", null)
			var qd_int := 0 if (qd_v == null or int(qd_v) == 255) else int(qd_v)
			var qtxt := "无委托"
			if q_int != 255:
				var qn := q_int & Uw2Flags.BarmaidQuest["NATION_MASK"]
				var qnn: String = str(Uw2ExpShared.COUNTRY_NAMES[qn]) if qn < Uw2ExpShared.COUNTRY_NAMES.size() else ("势力#%d" % qn)
				qtxt = "国家: %s · 类型: %d (剩%d天)" % [qnn, q_int >> Uw2Flags.BarmaidQuest["KIND_SHIFT"], qd_int]
			hd.add_child(nl)
			var bmp_v: Variant = bm.get("port", null)
			hd.add_child(Uw2ExpShared.make_badge("%s (%d)" % [pnm, int(bmp_v) if bmp_v != null else -1]))
			var q_badge := Uw2ExpShared.make_badge(qtxt, "muted" if q_int == 255 else "ok")
			hd.add_child(q_badge)
			bx.add_child(hd)

			var bname := nm
			var chks := HBoxContainer.new(); chks.add_theme_constant_override("separation", 10)
			chks.add_child(Uw2ExpShared.make_checkbox("当前在店 (flags bit3)", (int(bm.get("flags", 0)) & Uw2Flags.BarmaidFlag["IN_SHOP"]) != 0, func(on: bool) -> void:
				var cf := int(bm.get("flags", 0))
				bm["flags"] = (cf | Uw2Flags.BarmaidFlag["IN_SHOP"]) if on else (cf & ~Uw2Flags.BarmaidFlag["IN_SHOP"])
				sync_fn.call("已更新 %s 在店状态" % bname); render_list_box[0].call()
			))
			chks.add_child(Uw2ExpShared.make_checkbox("已登场激活 (flags bit6)", (int(bm.get("flags", 0)) & Uw2Flags.BarmaidFlag["SPECIAL"]) != 0, func(on: bool) -> void:
				var cf := int(bm.get("flags", 0))
				bm["flags"] = (cf | Uw2Flags.BarmaidFlag["SPECIAL"]) if on else (cf & ~Uw2Flags.BarmaidFlag["SPECIAL"])
				sync_fn.call("已更新 %s 登场状态" % bname); render_list_box[0].call()
			))
			var clb := Button.new(); clb.text = "清除当前委托"; Uw2WorkbenchShell.style_btn(clb, false, true)
			clb.pressed.connect(func() -> void:
				bm["quest"] = null; bm["questDays"] = null
				sync_fn.call("已清除 %s 当前委托" % bname); render_list_box[0].call()
			)
			chks.add_child(clb)
			bx.add_child(chks)

			var f := Uw2ExpShared.make_fields_grid(2)
			f.add_child(Uw2ExpShared.make_select_field("委托编码 (255=无)", quest_opts, q_int, func(v: int) -> void:
				bm["quest"] = null if v == 255 else v
				sync_fn.call("已更新 %s 委托" % bname); render_list_box[0].call()
			))
			f.add_child(Uw2ExpShared.make_num_editor("芳龄", int(bm.get("age", 20)), 0, 99, func(v: int) -> void:
				bm["age"] = v; sync_fn.call("已更新 %s 芳龄" % bname)
			))
			f.add_child(Uw2ExpShared.make_num_editor("好感", int(bm.get("affection", 0)), 0, 100, func(v: int) -> void:
				bm["affection"] = v; sync_fn.call("已更新 %s 好感度" % bname)
			))
			f.add_child(Uw2ExpShared.make_num_editor("剩余天数", qd_int, 0, 255, func(v: int) -> void:
				bm["questDays"] = null if v == 255 else v
				var qcur: Variant = bm.get("quest", null)
				var qci := 255 if (qcur == null or int(qcur) == 255) else int(qcur)
				if qci != 255:
					var qn2 := qci & Uw2Flags.BarmaidQuest["NATION_MASK"]
					var qnn2: String = str(Uw2ExpShared.COUNTRY_NAMES[qn2]) if qn2 < Uw2ExpShared.COUNTRY_NAMES.size() else ("势力#%d" % qn2)
					Uw2WorkbenchShell.set_pill(q_badge, "国家: %s · 类型: %d (剩%d天)" % [qnn2, qci >> Uw2Flags.BarmaidQuest["KIND_SHIFT"], 0 if v == 255 else v], "ok")
				sync_fn.call("已更新 %s 委托天数" % bname)
			))
			bx.add_child(f)
			lst.add_child(ab["panel"])
		Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"] as ScrollContainer, prev_scroll_y)

	search.text_changed.connect(func(nt: String) -> void:
		state["barmaid_search"] = nt; render_list_box[0].call()
	)
	render_list_box[0].call()

static func _render_nobles(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var sc := Uw2ExpShared.make_scroll_vbox(6)
	var lst: VBoxContainer = sc["box"]
	root.add_child(sc["scroll"])

	var max_idx := 21 if st.is_gaiden else 19
	for i in range(max_idx + 1):
		var nb := st.noble(i)
		if nb.is_empty(): continue
		var nm := Uw2TextUtil.clean_text(str(nb.get("name", "")))
		if nm.is_empty(): nm = "人物 #%d" % i
		var kind := int(nb.get("kind", 0))
		var klbl := str(Uw2ExpShared.NOBLE_KIND_LABELS.get(kind, "类型(%d)" % kind))
		var pnm := Uw2ExpShared.get_port_name(st, nb.get("port", 0))

		var row_p := PanelContainer.new()
		row_p.add_theme_stylebox_override("panel", Uw2ExpShared.make_row_panel_style(false, 8, 12, 7))
		var hb := HBoxContainer.new(); hb.add_theme_constant_override("separation", 8); hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var nl := Label.new(); nl.text = "#%d %s" % [i, nm]
		nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 13)
		hb.add_child(nl)
		hb.add_child(Uw2ExpShared.make_badge(klbl, "warn" if kind == 255 else "ok"))
		hb.add_child(Uw2ExpShared.make_badge(pnm, "muted"))
		var sp := Control.new(); sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL; hb.add_child(sp)
		var n_name := nm
		var red := Uw2ExpShared.make_num_editor("酬金等级", int(nb.get("flags", 0)) & Uw2Flags.NobleFlag["REWARD_MASK"], 0, 3, func(v: int) -> void:
			nb["flags"] = (int(nb.get("flags", 0)) & ~Uw2Flags.NobleFlag["REWARD_MASK"]) | (v & Uw2Flags.NobleFlag["REWARD_MASK"])
			sync_fn.call("已更新 %s 酬金等级" % n_name)
		)
		red.custom_minimum_size = Vector2(145, 0)
		hb.add_child(red)
		hb.add_child(Uw2ExpShared.make_checkbox("已签约 (CONTRACTED)", (int(nb.get("flags", 0)) & Uw2Flags.NobleFlag["CONTRACTED"]) != 0, func(on: bool) -> void:
			var cf := int(nb.get("flags", 0))
			nb["flags"] = (cf | Uw2Flags.NobleFlag["CONTRACTED"]) if on else (cf & ~Uw2Flags.NobleFlag["CONTRACTED"])
			sync_fn.call("已更新 %s 签约状态" % n_name); refresh.call()
		))
		row_p.add_child(hb)
		lst.add_child(row_p)
