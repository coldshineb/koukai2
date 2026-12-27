class_name Uw2BattleCaptureModal
extends RefCounted
## Post-battle Captured Ship Selection & Naming Modal extracted cleanly from Uw2BattleHud.

## Builds one display/sort entry per capturable ship, ordered by shipyard resale value (highest first).
## When at sea (globals["port"] == null), uses neutral price_index=50 (100% baseline).
## Ties are broken by combat worth (durability, guns, propulsion, turning).
static func build_entries(st: Uw2GameState, b: Uw2BattleScene, cap_list: Array) -> Array[Dictionary]:
	var cannons := Uw2NameItems.cannon_items(st.is_gaiden)
	var port_v: Variant = st.get_global("port", null)
	var at_port := port_v != null
	var price_idx := 50
	if at_port:
		var eco: Dictionary = st.get_port_economy(int(port_v))
		var prices: Array = eco.get("prices", [])
		var psum := 0
		for i in range(mini(10, prices.size())):
			psum += int(prices[i])
		@warning_ignore("integer_division")
		price_idx = int(psum / 10)
	var entries: Array[Dictionary] = []
	for i in range(cap_list.size()):
		var b_id := int(cap_list[i])
		var slot_ref := int(b.combat.ship(b_id).get("slotRef", 0))
		var slot := Uw2WorldHelpers.ship_slot_by_ref(st, slot_ref)
		var srec := st.ship(int(slot.get("ship", 0)))
		var tid := int(srec.get("type", 0))
		var stype := st.ship_type(tid)
		var dur := int(slot.get("durability", 0))
		var mdur := maxi(1, int(slot.get("maxDurability", 1)))
		@warning_ignore("integer_division")
		var cap_crew := mini(int(int(slot.get("crew", 0)) / 10), int(srec.get("maxCrew", 10)))
		var def_name := Uw2TextUtil.clean_text(str(srec.get("name", "")))
		var tname := Uw2TextUtil.clean_text(str(st.ship(tid + 40).get("name", "")))
		var c_idx := int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]
		var c_name := Uw2TextUtil.clean_text(str(cannons[c_idx])) if (c_idx > 0 and c_idx < cannons.size()) else "无"
		var resale := Uw2FleetRules.calc_ship_resale(srec, stype, price_idx)
		var tie_score := float(dur) / float(mdur) * 200.0 + float(dur * 2 + int(slot.get("guns", 0)) * 3 + int(slot.get("propulsion", 0)) + int(slot.get("turn", 0)))
		entries.append({
			"orig_idx": i, "slot_ref": slot_ref, "slot": slot, "ship": srec, "type": stype, "tid": tid,
			"def_name": def_name, "tname": tname, "cap_crew": cap_crew, "c_idx": c_idx, "c_name": c_name,
			"dur_pct": int(roundf(float(dur) * 100.0 / float(mdur))),
			"resale": resale, "price_idx": price_idx, "at_port": at_port,
			"score": tie_score,
		})
	entries.sort_custom(func(x: Dictionary, y: Dictionary) -> bool:
		var rx := int(x["resale"])
		var ry := int(y["resale"])
		if rx != ry:
			return rx > ry
		return float(x["score"]) > float(y["score"])
	)
	return entries

static func _format_hull_material(mat_v: int) -> String:
	var mname := Uw2TextUtil.clean_text(str(Uw2NameCatalog.HULL_MATERIALS[mat_v])) if (mat_v >= 0 and mat_v < Uw2NameCatalog.HULL_MATERIALS.size()) else ""
	if mname.is_empty():
		return "无加成" if mat_v == 0 else ("+%d0%%" % mat_v)
	return mname if mat_v == 0 else ("%s (+%d0%%)" % [mname, mat_v])

static func run(modal_layer: Control, st: Uw2GameState, art: Uw2ArtRegistry, b: Uw2BattleScene, cap_list: Array, left: int) -> Array:
	var max_pick := mini(left, cap_list.size())
	if max_pick <= 0:
		return []
	var captains := Uw2WorldHelpers.collect_available_captains(st)
	var cap_names: Array[String] = []
	for cid in captains:
		cap_names.append(Uw2WorldHelpers.person_full_name_by_id(st, int(cid)))

	var entries := build_entries(st, b, cap_list)
	var price_idx := int(entries[0]["price_idx"]) if not entries.is_empty() else 50
	var at_port := bool(entries[0]["at_port"]) if not entries.is_empty() else false

	var picked_order: Array[int] = []
	var custom_names: Dictionary = {}
	var focused := [int(entries[0]["orig_idx"])]
	var result_box: Array = [[]]

	var shell := Uw2WorkbenchShell.new("缴获舰船收编", "wide", "", true)
	shell.close_btn.text = "放弃收编"
	modal_layer.add_child(shell)

	var btn_ok := Button.new(); btn_ok.text = "确认收编 (0)"; btn_ok.disabled = true
	Uw2WorkbenchShell.style_btn(btn_ok, true, true)
	Uw2Theme.set_interactive_cursor(btn_ok, false)
	shell.header_right.add_child(btn_ok)

	var sum_lbl := Uw2Theme.make_label("", 13, false, Uw2Theme.INK_MUTED)
	sum_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sum_lbl.tooltip_text = ("按当前港口物价 %d%% 估算回收价" % (price_idx + 50)) if at_port else "按基准物价 100% 估算参考回收价（各港随物价浮动）"
	var btn_auto := Button.new(); btn_auto.text = "择优全选"; Uw2WorkbenchShell.style_btn(btn_auto, false, true)
	var btn_clr := Button.new(); btn_clr.text = "清空"; Uw2WorkbenchShell.style_btn(btn_clr, false, true)
	shell.toolbar_box.add_child(sum_lbl); shell.toolbar_box.add_child(btn_auto); shell.toolbar_box.add_child(btn_clr)
	shell.banner_panel.visible = true

	var split := Uw2WorkbenchShell.make_split(0.38)
	var lp := Uw2WorkbenchShell.make_titled_panel("缴获战舰", str(entries.size()), false, 0, true)
	lp["panel"].size_flags_stretch_ratio = 0.76
	var sc_l := Uw2WorkbenchShell.make_list_scroll()
	var list_box: VBoxContainer = sc_l["list"]
	lp["box"].add_child(sc_l["scroll"])
	var rp := Uw2WorkbenchShell.make_pane("", 1.24)
	var sc_r := Uw2WorkbenchShell.make_list_scroll(); var det_box: VBoxContainer = sc_r["list"]
	det_box.add_theme_constant_override("separation", 10)
	rp["root"].add_child(sc_r["scroll"])
	split.add_child(lp["panel"]); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)

	var render_all := [Callable()]
	shell.bind_cleanup(render_all)
	var toggle_pick := func(oid: int) -> void:
		if picked_order.has(oid): picked_order.erase(oid)
		elif picked_order.size() < max_pick: picked_order.append(oid)
		focused[0] = oid
		render_all[0].call()

	render_all[0] = func() -> void:
		var saved_v := (sc_l["scroll"] as ScrollContainer).scroll_vertical
		var picked_val := 0
		for ent_p in entries:
			if picked_order.has(int(ent_p["orig_idx"])):
				picked_val += int(ent_p["resale"])
		sum_lbl.text = ("缴获 %d · 已选 %d/%d · 约 %s 金币" % [entries.size(), picked_order.size(), max_pick, Uw2WorkbenchShell.fmt_num(picked_val)]) if not picked_order.is_empty() else ("缴获 %d · 已选 %d/%d" % [entries.size(), picked_order.size(), max_pick])
		btn_ok.text = "确认收编 (%d)" % picked_order.size()
		btn_ok.disabled = picked_order.is_empty()
		btn_auto.disabled = picked_order.size() >= max_pick
		btn_clr.disabled = picked_order.is_empty()

		for c in list_box.get_children(): list_box.remove_child(c); c.queue_free()
		for c in det_box.get_children(): det_box.remove_child(c); c.queue_free()

		var full := picked_order.size() >= max_pick
		var focus_ent: Dictionary = entries[0]
		var row_title_lbls := {}
		for ent in entries:
			var oid := int(ent["orig_idx"])
			if oid == int(focused[0]): focus_ent = ent
			var ord_i := picked_order.find(oid)
			var is_p := ord_i >= 0
			var sl: Dictionary = ent["slot"]
			var d_name := str(custom_names.get(oid, "")).strip_edges()
			if d_name.is_empty(): d_name = str(ent["def_name"])

			var card := Uw2WorkbenchShell.make_row_card(oid == int(focused[0]), func() -> void:
				focused[0] = oid; render_all[0].call()
			)
			card.custom_minimum_size = Vector2(0, 56)
			var mg := MarginContainer.new(); mg.mouse_filter = Control.MOUSE_FILTER_IGNORE
			mg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
			mg.add_theme_constant_override("margin_left", 16); mg.add_theme_constant_override("margin_right", 10)
			mg.add_theme_constant_override("margin_top", 6); mg.add_theme_constant_override("margin_bottom", 6)
			var hr := HBoxContainer.new(); hr.add_theme_constant_override("separation", 8); hr.alignment = BoxContainer.ALIGNMENT_CENTER
			hr.size_flags_horizontal = Control.SIZE_EXPAND_FILL; hr.size_flags_vertical = Control.SIZE_EXPAND_FILL; hr.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var tv := VBoxContainer.new(); tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tv.alignment = BoxContainer.ALIGNMENT_CENTER; tv.add_theme_constant_override("separation", 2); tv.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var tm := HBoxContainer.new(); tm.add_theme_constant_override("separation", 6); tm.alignment = BoxContainer.ALIGNMENT_BEGIN; tm.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var title_lbl := Uw2Theme.make_label(d_name, 14, true, Uw2Theme.INK_DARK)
			row_title_lbls[oid] = title_lbl
			tm.add_child(title_lbl)
			if is_p: tm.add_child(Uw2WorkbenchShell.make_pill("#%d" % (ord_i + 1), "gold"))
			tv.add_child(tm)
			tv.add_child(Uw2Theme.make_label("回收 %s · 耐久 %d/%d · 炮 %d" % [Uw2WorkbenchShell.fmt_num(int(ent["resale"])), int(sl.get("durability", 0)), int(sl.get("maxDurability", 0)), int(sl.get("guns", 0))], 11, false, Uw2Theme.INK_MUTED))
			var pb := Button.new(); pb.text = "已选" if is_p else "收编"; pb.disabled = (not is_p) and full
			pb.size_flags_vertical = Control.SIZE_SHRINK_CENTER; pb.custom_minimum_size = Vector2(52, 26)
			Uw2WorkbenchShell.style_btn(pb, is_p, true)
			pb.pressed.connect(func() -> void: toggle_pick.call(oid))
			hr.add_child(tv); hr.add_child(pb); mg.add_child(hr); card.add_child(mg)
			list_box.add_child(card)
		Uw2WorkbenchShell.restore_scroll_pos(sc_l["scroll"], saved_v)

		var f_oid := int(focus_ent["orig_idx"])
		var f_ord := picked_order.find(f_oid)
		var f_picked := f_ord >= 0
		var cap_idx := f_ord if f_picked else mini(picked_order.size(), maxi(0, max_pick - 1))
		var cap_lbl := cap_names[cap_idx] if cap_idx < cap_names.size() else "待分派航海士"
		var f_sl: Dictionary = focus_ent["slot"]; var f_sh: Dictionary = focus_ent["ship"]; var f_ty: Dictionary = focus_ent["type"]

		var hero_ab := Uw2WorkbenchShell.make_action_box(8)
		var hrow := HBoxContainer.new(); hrow.add_theme_constant_override("separation", 12); hrow.alignment = BoxContainer.ALIGNMENT_CENTER
		var surl := art.ship_url(int(focus_ent["tid"])) if art != null else ""
		if not surl.is_empty():
			var stex := art.get_texture(surl)
			if stex != null:
				var sf := Uw2Theme.make_framed_image(stex, Vector2(108, 81), 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
				hrow.add_child(sf["frame"])
		var hv := VBoxContainer.new(); hv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; hv.add_theme_constant_override("separation", 6)
		var ht := HBoxContainer.new(); ht.add_theme_constant_override("separation", 6); ht.alignment = BoxContainer.ALIGNMENT_BEGIN
		ht.add_child(Uw2Theme.make_label(str(focus_ent["tname"]), 17, true, Uw2Theme.INK_DARK))
		var dpct := int(focus_ent["dur_pct"])
		ht.add_child(Uw2WorkbenchShell.make_pill("完好" if dpct >= 85 else ("轻伤" if dpct >= 45 else "重伤"), "ok" if dpct >= 85 else ("gold" if dpct >= 45 else "err")))
		hv.add_child(ht)
		if f_picked or not full:
			hv.add_child(Uw2Theme.make_label(("船长：%s" % cap_lbl) if f_picked else ("备选船长：%s" % cap_lbl), 12, false, Uw2Theme.INK_MUTED))
		var tbtn := Button.new(); tbtn.text = "取消收编" if f_picked else ("名额已满" if full else "收编此船")
		tbtn.disabled = (not f_picked) and full; tbtn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
		Uw2WorkbenchShell.style_btn(tbtn, not f_picked)
		tbtn.pressed.connect(func() -> void: toggle_pick.call(f_oid))
		hv.add_child(tbtn); hrow.add_child(hv); hero_ab["box"].add_child(hrow); det_box.add_child(hero_ab["panel"])

		var name_ab := Uw2WorkbenchShell.make_action_box(6)
		var nh := HBoxContainer.new(); nh.alignment = BoxContainer.ALIGNMENT_CENTER
		var nl := Uw2Theme.make_label("舰船命名", 12, true, Uw2Theme.INK_MUTED); nl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var rbtn := Button.new(); rbtn.text = "恢复原名"; Uw2WorkbenchShell.style_btn(rbtn, false, true)
		nh.add_child(nl); nh.add_child(rbtn); name_ab["box"].add_child(nh)
		var le := LineEdit.new(); le.max_length = 12; le.placeholder_text = str(focus_ent["def_name"])
		le.text = str(custom_names.get(f_oid, focus_ent["def_name"]))
		var sync_row_title := func(raw: String) -> void:
			var trm := raw.strip_edges()
			if trm.is_empty() or trm == str(focus_ent["def_name"]): custom_names.erase(f_oid)
			else: custom_names[f_oid] = trm
			if row_title_lbls.has(f_oid) and is_instance_valid(row_title_lbls[f_oid]):
				(row_title_lbls[f_oid] as Label).text = trm if not trm.is_empty() else str(focus_ent["def_name"])
		le.text_changed.connect(func(nt: String) -> void: sync_row_title.call(nt))
		le.focus_exited.connect(func() -> void:
			if le.text.strip_edges().is_empty():
				le.text = str(focus_ent["def_name"])
				sync_row_title.call(str(focus_ent["def_name"]))
		)
		rbtn.pressed.connect(func() -> void:
			custom_names.erase(f_oid); le.text = str(focus_ent["def_name"]); render_all[0].call()
		)
		name_ab["box"].add_child(le); det_box.add_child(name_ab["panel"])

		var bar_ab := Uw2WorkbenchShell.make_action_box(8)
		bar_ab["box"].add_child(Uw2WorkbenchShell.make_bar_row("耐久度", int(f_sl.get("durability", 0)), int(f_sl.get("maxDurability", 1)), "auto"))
		bar_ab["box"].add_child(Uw2WorkbenchShell.make_bar_row(
			"编入水手",
			int(focus_ent["cap_crew"]),
			maxi(1, int(f_sh.get("maxCrew", 1))),
			"red" if int(focus_ent["cap_crew"]) < int(f_ty.get("minCrew", 1)) else "green",
			"%d / %d（必要 %d）" % [int(focus_ent["cap_crew"]), int(f_sh.get("maxCrew", 0)), int(f_ty.get("minCrew", 0))]
		))
		det_box.add_child(bar_ab["panel"])

		var stat_ab := Uw2WorkbenchShell.make_action_box(6)
		var s_grid := GridContainer.new()
		s_grid.columns = 2
		s_grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		s_grid.add_theme_constant_override("h_separation", 16)
		s_grid.add_theme_constant_override("v_separation", 8)
		var mat_v := int(f_sh.get("flags", 0)) & Uw2Flags.ShipFlag["MATERIAL_MASK"]
		for kv_pair in [
			["估价", "%s 金币" % Uw2WorkbenchShell.fmt_num(int(focus_ent["resale"]))],
			["材质", _format_hull_material(mat_v)],
			["配备火炮", ("%s %d/%d 门" % [str(focus_ent["c_name"]), int(f_sl.get("guns", 0)), int(f_sh.get("maxGuns", 0))]) if int(focus_ent["c_idx"]) > 0 else "无火炮"],
			["最大载货", str(int(f_sh.get("maxCargo", 0)))],
			["转向", "%d / %d" % [int(f_sl.get("turn", 0)), int(f_ty.get("turn", 0))]],
			["推进", "%d / %d" % [int(f_sl.get("propulsion", 0)), int(f_ty.get("propulsion", 0))]],
		]:
			var kvr := Uw2WorkbenchShell.make_kv_row(str(kv_pair[0]), str(kv_pair[1]))
			kvr.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			s_grid.add_child(kvr)
		stat_ab["box"].add_child(s_grid)
		det_box.add_child(stat_ab["panel"])

	btn_auto.pressed.connect(func() -> void:
		picked_order.clear()
		for i in range(mini(max_pick, entries.size())):
			picked_order.append(int(entries[i]["orig_idx"]))
		render_all[0].call()
	)
	btn_clr.pressed.connect(func() -> void: picked_order.clear(); render_all[0].call())
	btn_ok.pressed.connect(func() -> void:
		var out: Array = []
		for oid in picked_order:
			var cname := str(custom_names.get(oid, "")).strip_edges()
			out.append({"index": oid, "name": cname})
		result_box[0] = out
		shell.close()
	)
	render_all[0].call()
	await shell.closed_modal
	return result_box[0]
