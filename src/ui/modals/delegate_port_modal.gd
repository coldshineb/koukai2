class_name Uw2DelegatePortModal
extends RefCounted
## Delegated auto-sail target port picker.

const COUNTRY_NAMES := ["葡萄牙", "西班牙", "奥斯曼", "英国", "意大利", "荷兰", "无所属"]
const BEARING_ARROWS := ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"]
const BEARING_LABELS := ["正北", "东北", "正东", "东南", "正南", "西南", "正西", "西北"]

static func _format_lat_lon(x: int, y: int) -> String:
	return str(Uw2ExpShared.format_lat_lon(float(x), float(y))["full"])

static func _style_chip(btn: Button, selected: bool) -> void:
	Uw2Theme.style_chip(btn, selected)

static func _style_sort_tab(btn: Button, active: bool) -> void:
	btn.theme_type_variation = &"SortTabButtonActive" if active else &"SortTabButton"
	btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND

static func _collect_port_entries(sea_scene: Uw2SeaScene, fx: int, fy: int, dest_x: int, dest_y: int, is_delegating: bool) -> Dictionary:
	var st := sea_scene.st
	var msgs := sea_scene.msgs
	var all_entries: Array = []
	var normal_count := 0
	var supply_count := 0
	var region_groups: Dictionary = {}
	var idx_counter := 0
	for pid in range(Uw2WorldHelpers.TOTAL_PORTS):
		var pr := st.port(pid)
		if (int(pr.get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) == 0:
			continue
		var pname := Uw2TextUtil.clean_text(str(pr.get("name", "")))
		if pname.is_empty():
			pname = "#%d" % pid
		var is_sup := pid >= Uw2WorldHelpers.NORMAL_PORTS
		if is_sup: supply_count += 1
		else: normal_count += 1
		var eco: Dictionary = st.get_port_economy(pid) if not is_sup else {}
		var region_num := int(eco.get("priceRegion", 999)) if not is_sup else 999
		var reg_name := "补给港"
		if not is_sup:
			if msgs != null:
				reg_name = msgs.message_string(0x181 + int(eco.get("priceRegion", 0))).strip_edges()
				if reg_name.is_empty():
					reg_name = msgs.message_string(0x1D1 + int(eco.get("regionGroup", 0))).strip_edges()
			if reg_name.is_empty():
				reg_name = "普通港"
			if not region_groups.has(reg_name) or region_num < int(region_groups[reg_name]["order"]):
				region_groups[reg_name] = {"label": reg_name, "order": region_num}
		var owner := int(pr.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
		var owner_name := "补给港" if is_sup else (str(COUNTRY_NAMES[owner]) if owner < COUNTRY_NAMES.size() else "无所属")
		var ally := (not is_sup) and ((int(pr.get("region", 0)) & Uw2Flags.PortRegion["IMPORTANT"]) != 0)
		var commerce := int(eco.get("commerce", 0)) if not is_sup else 0
		var industry := int(eco.get("industry", 0)) if not is_sup else 0
		var avg_price := 100
		if not is_sup:
			var p_arr: Array = eco.get("prices", [])
			var sum_p := 0
			for k in range(mini(10, p_arr.size())):
				sum_p += int(p_arr[k])
			@warning_ignore("integer_division")
			avg_price = int(sum_p / 10) + 50
		var spec_name := ""
		var spec_v: Variant = eco.get("specialtyGood", null)
		if (not is_sup) and spec_v != null and int(eco.get("specialtyLevel", 0)) * 10 <= commerce:
			spec_name = sea_scene.buildings.goods_name(int(spec_v))
		var wx := int(pr.get("x", 0)); var wy := int(pr.get("y", 0))
		var dx := (((wx - fx) % 2160) + 3240) % 2160 - 1080
		var dy := wy - fy
		var dist := sqrt(float(dx * dx + dy * dy))
		var angle_deg := fposmod(rad_to_deg(atan2(float(dy), float(dx))) + 90.0, 360.0)
		var oct := int(floorf(fposmod(angle_deg + 22.5, 360.0) / 45.0)) % 8
		var lat_lon := _format_lat_lon(wx, wy)
		var is_cur := is_delegating and absi(wx - dest_x) <= 2 and absi(wy - dest_y) <= 2
		all_entries.append({
			"index": idx_counter, "id": pid, "name": pname, "supply": is_sup,
			"nation": owner_name, "ally": ally, "regionNum": region_num, "region": reg_name,
			"commerce": commerce, "industry": industry, "avgPrice": avg_price, "spec": spec_name,
			"wx": wx, "wy": wy, "latLon": lat_lon, "dist": dist,
			"bearingArrow": BEARING_ARROWS[oct], "bearingLabel": BEARING_LABELS[oct],
			"isCurrent": is_cur,
			"search": ("%d %s %s %s %s %s" % [pid, pname, reg_name, owner_name, spec_name, lat_lon]).to_lower(),
		})
		idx_counter += 1
	var region_chips: Array = region_groups.values()
	region_chips.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return int(a["order"]) < int(b["order"]))
	return {"entries": all_entries, "normal_count": normal_count, "supply_count": supply_count, "region_chips": region_chips}

static func _filter_and_sort_ports(all_entries: Array, state: Dictionary) -> Array:
	var q_low := str(state["q"]).strip_edges().to_lower()
	var fk := str(state["filter"])
	var out: Array = []
	for e_v in all_entries:
		var e: Dictionary = e_v
		if fk == "normal" and bool(e["supply"]): continue
		if fk == "supply" and not bool(e["supply"]): continue
		if fk.begins_with("rl:") and str(e["region"]) != fk.substr(3): continue
		if not q_low.is_empty() and str(e["search"]).find(q_low) < 0: continue
		out.append(e)
	var sk := str(state["sort"])
	out.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		if sk == "dist":
			if absf(float(a["dist"]) - float(b["dist"])) > 0.0001:
				return float(a["dist"]) < float(b["dist"])
			return int(a["index"]) < int(b["index"])
		if sk == "region":
			if int(a["regionNum"]) != int(b["regionNum"]):
				return int(a["regionNum"]) < int(b["regionNum"])
			if absf(float(a["dist"]) - float(b["dist"])) > 0.0001:
				return float(a["dist"]) < float(b["dist"])
			return int(a["index"]) < int(b["index"])
		if sk == "name":
			var c := str(a["name"]).naturalnocasecmp_to(str(b["name"]))
			if c != 0: return c < 0
			return int(a["index"]) < int(b["index"])
		return int(a["index"]) < int(b["index"])
	)
	return out

static func _render_port_detail(db: VBoxContainer, go_btn: Button, map_canvas: _DelegateMapCanvas, current_filtered: Array, active: Dictionary, compact: bool = false) -> void:
	for ch in db.get_children(): db.remove_child(ch); ch.queue_free()
	if active.is_empty():
		var el := Label.new(); el.text = "请选择目标港口"; el.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		db.add_child(el)
		go_btn.disabled = true; go_btn.text = "委任起航"
		map_canvas.update_state(current_filtered, {})
		return
	var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 6 if compact else 8); head.alignment = BoxContainer.ALIGNMENT_CENTER
	var tw := HBoxContainer.new(); tw.add_theme_constant_override("separation", 5 if compact else 6); tw.alignment = BoxContainer.ALIGNMENT_BEGIN; tw.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var nm := Label.new(); nm.text = str(active["name"]); nm.add_theme_font_override("font", Uw2Theme.build_font(true)); nm.add_theme_font_size_override("font_size", 14 if compact else 17)
	var sub := Label.new(); sub.text = "补给港" if bool(active["supply"]) else ("%s %s" % [str(active["region"]), str(active["nation"])])
	sub.add_theme_font_size_override("font_size", 11 if compact else 12); sub.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	tw.add_child(nm); tw.add_child(sub)
	if bool(active["ally"]): tw.add_child(Uw2WorkbenchShell.make_pill("同盟", "gold", compact))
	if bool(active["isCurrent"]): tw.add_child(Uw2WorkbenchShell.make_pill("当前目标", "", compact))
	var rt_l := Label.new(); rt_l.text = "%s %s · %d 格" % [str(active["bearingArrow"]), str(active["bearingLabel"]), int(roundf(float(active["dist"])))]
	rt_l.add_theme_font_override("font", Uw2Theme.build_font(true)); rt_l.add_theme_font_size_override("font_size", 11 if compact else 13); rt_l.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
	head.add_child(tw); head.add_child(rt_l)
	db.add_child(head)

	var kv_grid := GridContainer.new(); kv_grid.columns = 2
	kv_grid.add_theme_constant_override("h_separation", 12 if compact else 18); kv_grid.add_theme_constant_override("v_separation", 1 if compact else 2)
	var add_kv := func(k_txt: String, v_txt: String, v_col: Color = Uw2Theme.INK_DARK) -> void:
		var cell := VBoxContainer.new()
		cell.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		cell.add_theme_constant_override("separation", 1 if compact else 3)
		var kvr := Uw2WorkbenchShell.make_kv_row(k_txt, v_txt, v_col)
		if compact:
			for c in kvr.get_children():
				if c is Label: (c as Label).add_theme_font_size_override("font_size", 11)
		cell.add_child(kvr)
		cell.add_child(Uw2WorkbenchShell.make_dashed_divider(Color(0.604, 0.467, 0.220, 0.20)))
		kv_grid.add_child(cell)
	add_kv.call("经纬", str(active["latLon"]))
	if bool(active["supply"]):
		add_kv.call("补给", "淡水 · 修理")
	else:
		add_kv.call("商 / 工", "%d / %d" % [int(active["commerce"]), int(active["industry"])])
		add_kv.call("物价", "%d%%" % int(active["avgPrice"]))
		if not str(active["spec"]).is_empty():
			add_kv.call("特产", str(active["spec"]), Uw2Theme.SECTION_GOLD)
	db.add_child(kv_grid)
	go_btn.disabled = false
	go_btn.text = "委任前往"
	map_canvas.update_state(current_filtered, active)

static func _build_port_row_card(e: Dictionary, is_sel: bool, on_select: Callable, on_confirm: Callable) -> Button:
	var card := Uw2WorkbenchShell.make_row_card(is_sel, on_select)
	card.gui_input.connect(func(ev: InputEvent) -> void:
		if ev is InputEventMouseButton and (ev as InputEventMouseButton).double_click and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
			on_confirm.call()
	)
	var row_h := HBoxContainer.new(); row_h.add_theme_constant_override("separation", 8); row_h.alignment = BoxContainer.ALIGNMENT_CENTER
	row_h.size_flags_horizontal = Control.SIZE_EXPAND_FILL; row_h.size_flags_vertical = Control.SIZE_EXPAND_FILL; row_h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var main_v := HBoxContainer.new(); main_v.add_theme_constant_override("separation", 6); main_v.alignment = BoxContainer.ALIGNMENT_BEGIN
	main_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL; main_v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var nl := Label.new(); nl.text = str(e["name"]); nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 14)
	nl.add_theme_color_override("font_color", Uw2Theme.INK_DARK); nl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var ml := Label.new(); ml.text = "补给港" if bool(e["supply"]) else ("%s %s" % [str(e["region"]), str(e["nation"])])
	ml.add_theme_font_size_override("font_size", 11); ml.add_theme_color_override("font_color", Uw2Theme.INFO_BLUE if bool(e["supply"]) else Uw2Theme.INK_MUTED)
	ml.mouse_filter = Control.MOUSE_FILTER_IGNORE
	main_v.add_child(nl); main_v.add_child(ml)
	if bool(e["isCurrent"]):
		main_v.add_child(Uw2WorkbenchShell.make_pill("目标"))
	var dist_h := HBoxContainer.new(); dist_h.add_theme_constant_override("separation", 6); dist_h.alignment = BoxContainer.ALIGNMENT_CENTER; dist_h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var dl := Label.new(); dl.text = "%s %s" % [str(e["bearingArrow"]), str(e["bearingLabel"])]
	dl.add_theme_font_size_override("font_size", 11); dl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); dl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var num_l := Label.new(); num_l.text = str(int(roundf(float(e["dist"]))))
	num_l.add_theme_font_override("font", Uw2Theme.build_font(true)); num_l.add_theme_font_size_override("font_size", 13)
	num_l.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD); num_l.custom_minimum_size = Vector2(36, 0)
	num_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT; num_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	dist_h.add_child(dl); dist_h.add_child(num_l)
	row_h.add_child(main_v); row_h.add_child(dist_h)
	var mg := MarginContainer.new(); mg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mg.add_theme_constant_override("margin_left", 10); mg.add_theme_constant_override("margin_right", 10)
	mg.add_theme_constant_override("margin_top", 2); mg.add_theme_constant_override("margin_bottom", 2)
	mg.add_child(row_h)
	card.custom_minimum_size = Vector2(0, 38)
	card.add_child(mg)
	return card

static func open(
	parent: Control,
	sea_scene: Uw2SeaScene,
	on_picked: Callable
) -> Uw2WorkbenchShell:
	var st := sea_scene.st
	var sh := Uw2WorkbenchShell.new("委任航行 · 选择港口", "wide", "", true)
	sh.set_banner_visible(false)
	parent.add_child(sh)

	var hfl := sea_scene.hero_fl()
	var fx := int(hfl.get("x", 0)); var fy := int(hfl.get("y", 0))
	var dest_x := int(hfl.get("destX", -999)); var dest_y := int(hfl.get("destY", -999))
	var is_delegating := (int(st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["DELEGATED"]) != 0

	var collected := _collect_port_entries(sea_scene, fx, fy, dest_x, dest_y, is_delegating)
	var all_entries: Array = collected["entries"]
	var normal_count := int(collected["normal_count"])
	var supply_count := int(collected["supply_count"])
	var region_chips: Array = collected["region_chips"]

	var state := {"q": "", "filter": "all", "sort": "dist", "sel_id": -1}
	var current_filtered: Array = []
	var get_filtered := func() -> Array:
		return _filter_and_sort_ports(all_entries, state)

	var init_list: Array = get_filtered.call()
	for e_v in init_list:
		if bool((e_v as Dictionary)["isCurrent"]):
			state["sel_id"] = int((e_v as Dictionary)["id"])
			break
	if int(state["sel_id"]) < 0 and not init_list.is_empty():
		state["sel_id"] = int((init_list[0] as Dictionary)["id"])

	# Top search + sort + filter bar
	var compact_dp := Uw2WorkbenchShell.is_compact_viewport(sh)
	var ctrl_ab := Uw2WorkbenchShell.make_action_box(4 if compact_dp else 6, compact_dp)
	var ctrl_box: VBoxContainer = ctrl_ab["box"]
	var top_row := HBoxContainer.new(); top_row.add_theme_constant_override("separation", 6 if compact_dp else 8); top_row.alignment = BoxContainer.ALIGNMENT_CENTER
	var search := LineEdit.new()
	search.placeholder_text = "搜索港名 / 海域 / 国家 / 特产"
	search.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if compact_dp:
		search.custom_minimum_size.y = 26
		search.add_theme_font_size_override("font_size", 12)
	var clear_btn := Button.new(); clear_btn.text = "×"; Uw2WorkbenchShell.style_btn(clear_btn, false, true)
	clear_btn.visible = false
	top_row.add_child(search); top_row.add_child(clear_btn)

	var sort_row := HBoxContainer.new(); sort_row.add_theme_constant_override("separation", 4)
	var sort_specs := [["dist", "距离"], ["region", "海域"], ["name", "名称"], ["orig", "默认"]]
	var sort_btns: Array = []
	var render_fn := [Callable()]
	sh.bind_cleanup(render_fn)
	var sync_sort := func() -> void:
		for sb in sort_btns:
			_style_sort_tab(sb["btn"], str(sb["key"]) == str(state["sort"]))
	for sp in sort_specs:
		var b_s := Button.new(); b_s.text = str(sp[1])
		var skey := str(sp[0])
		b_s.pressed.connect(func() -> void:
			state["sort"] = skey
			sync_sort.call()
			render_fn[0].call()
		)
		sort_row.add_child(b_s)
		sort_btns.append({"key": skey, "btn": b_s})
	sync_sort.call()
	top_row.add_child(sort_row)
	ctrl_box.add_child(top_row)

	var chip_flow := HFlowContainer.new()
	chip_flow.add_theme_constant_override("h_separation", 6)
	chip_flow.add_theme_constant_override("v_separation", 4)
	var filter_btns: Array = []
	var sync_chips := func() -> void:
		for fb in filter_btns:
			_style_chip(fb["btn"], str(fb["key"]) == str(state["filter"]))
	var add_chip := func(fkey: String, flbl: String) -> void:
		var cb := Button.new(); cb.text = flbl
		cb.pressed.connect(func() -> void:
			state["filter"] = fkey
			sync_chips.call()
			render_fn[0].call()
		)
		chip_flow.add_child(cb)
		filter_btns.append({"key": fkey, "btn": cb})
	add_chip.call("all", "全部")
	if normal_count > 0 and supply_count > 0:
		add_chip.call("normal", "商港")
	if supply_count > 0:
		add_chip.call("supply", "补给港")
	if not region_chips.is_empty():
		var sep := ColorRect.new(); sep.color = Color(0.54, 0.40, 0.16, 0.35); sep.custom_minimum_size = Vector2(1, 20)
		chip_flow.add_child(sep)
		for rc_v in region_chips:
			var rlbl := str((rc_v as Dictionary)["label"])
			add_chip.call("rl:%s" % rlbl, rlbl)
	sync_chips.call()
	ctrl_box.add_child(chip_flow)
	sh.body_vbox.add_child(ctrl_ab["panel"])

	var reset_criteria := func(reset_filter: bool) -> void:
		state["q"] = ""
		search.text = ""
		clear_btn.visible = false
		if reset_filter:
			state["filter"] = "all"
			sync_chips.call()

	clear_btn.pressed.connect(func() -> void:
		reset_criteria.call(false)
		render_fn[0].call()
		search.grab_focus()
	)

	var split := Uw2WorkbenchShell.make_split(0.42)
	var lp := Uw2WorkbenchShell.make_pane("", 0.85)
	var lhead := HBoxContainer.new(); lhead.alignment = BoxContainer.ALIGNMENT_CENTER
	var l_title := Label.new(); l_title.text = "可选港口"; l_title.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	l_title.add_theme_font_override("font", Uw2Theme.build_font(true)); l_title.add_theme_font_size_override("font_size", 12)
	l_title.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var l_count := Label.new(); l_count.text = "%d / %d" % [all_entries.size(), all_entries.size()]
	l_count.add_theme_font_size_override("font_size", 12); l_count.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	lhead.add_child(l_title); lhead.add_child(l_count)
	lp["root"].add_child(lhead)
	var sc := Uw2WorkbenchShell.make_list_scroll(); var list: VBoxContainer = sc["list"]
	var sc_ctrl_pad: ScrollContainer = sc["scroll"]
	sc_ctrl_pad.clip_contents = true
	lp["root"].add_child(sc_ctrl_pad)

	var rp := Uw2WorkbenchShell.make_pane("", 1.25)
	var map_frame := PanelContainer.new()
	map_frame.theme_type_variation = &"DarkMapFrame"
	var map_tex := Uw2Assets.load_texture("res://assets/art/backgrounds/worldmap.png")
	var map_canvas := _DelegateMapCanvas.new(st, map_tex, all_entries, fx, fy, func(hit_id: int) -> void:
		state["sel_id"] = hit_id
		var vis: Array = get_filtered.call()
		var in_vis := false
		for ve in vis:
			if int((ve as Dictionary)["id"]) == hit_id: in_vis = true; break
		if not in_vis:
			reset_criteria.call(true)
		render_fn[0].call()
	)
	var budget := sh.get_body_viewport_budget()
	var rp_w := maxf(220.0, floorf((budget.x - 16.0) * 0.58 - 20.0))
	var dm_w := floorf(clampf(rp_w, 220.0, 540.0))
	var dm_h := minf(76.0, floorf(dm_w * 0.30)) if compact_dp else floorf(dm_w * 0.5)
	map_canvas.custom_minimum_size = Vector2(dm_w, dm_h)
	map_canvas.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	map_frame.add_child(map_canvas)
	rp["root"].add_child(map_frame)

	var detail_ab := Uw2WorkbenchShell.make_action_box(3 if compact_dp else 8, compact_dp); detail_ab["panel"].size_flags_vertical = Control.SIZE_EXPAND_FILL
	var d_wrap: VBoxContainer = detail_ab["box"]
	var db := VBoxContainer.new(); db.add_theme_constant_override("separation", 2 if compact_dp else 6); db.size_flags_vertical = Control.SIZE_EXPAND_FILL
	d_wrap.add_child(db)
	var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 8 if compact_dp else 10); arow.alignment = BoxContainer.ALIGNMENT_END
	var cancel_btn := Button.new(); cancel_btn.text = "取消"; Uw2WorkbenchShell.style_btn(cancel_btn, false, compact_dp)
	cancel_btn.pressed.connect(func() -> void: sh.close())
	var go_btn := Button.new(); go_btn.text = "委任起航"; Uw2WorkbenchShell.style_btn(go_btn, true, compact_dp)
	arow.add_child(cancel_btn); arow.add_child(go_btn)
	d_wrap.add_child(arow)
	rp["root"].add_child(detail_ab["panel"])

	split.add_child(lp["root"]); split.add_child(rp["root"])
	sh.body_vbox.add_child(split)

	var confirm_pick := func(pid: int) -> void:
		if pid < 0: return
		if on_picked.is_valid(): on_picked.call(pid)
		sh.close()

	go_btn.pressed.connect(func() -> void: confirm_pick.call(int(state["sel_id"])))

	render_fn[0] = func() -> void:
		var sc_ctrl: ScrollContainer = sc["scroll"]
		var saved_v := sc_ctrl.scroll_vertical
		for ch in list.get_children(): list.remove_child(ch); ch.queue_free()
		current_filtered = get_filtered.call()
		l_count.text = "%d / %d" % [current_filtered.size(), all_entries.size()]
		var active: Dictionary = {}
		for e_v in current_filtered:
			if int((e_v as Dictionary)["id"]) == int(state["sel_id"]):
				active = e_v; break
		if active.is_empty() and not current_filtered.is_empty():
			active = current_filtered[0]
			state["sel_id"] = int(active["id"])

		if current_filtered.is_empty():
			var empty_msg := "没有符合条件的港口" if not all_entries.is_empty() else "尚未发现任何港口"
			var can_reset := not all_entries.is_empty() and (not str(state["q"]).strip_edges().is_empty() or str(state["filter"]) != "all")
			list.add_child(Uw2WorkbenchShell.make_empty_box(
				empty_msg,
				"重置筛选" if can_reset else "",
				func() -> void: reset_criteria.call(true); render_fn[0].call()
			))
		else:
			for e_v in current_filtered:
				var e: Dictionary = e_v
				var eid := int(e["id"])
				var card := _build_port_row_card(
					e,
					eid == int(state["sel_id"]),
					func() -> void: state["sel_id"] = eid; render_fn[0].call(),
					func() -> void: confirm_pick.call(eid)
				)
				list.add_child(card)
		Uw2WorkbenchShell.restore_scroll_pos(sc_ctrl, saved_v)
		_render_port_detail(db, go_btn, map_canvas, current_filtered, active, compact_dp)

	search.text_changed.connect(func(nt: String) -> void:
		state["q"] = nt
		clear_btn.visible = not nt.is_empty()
		render_fn[0].call()
	)
	search.text_submitted.connect(func(_nt: String) -> void:
		confirm_pick.call(int(state["sel_id"]))
	)
	sh.add_child(_DelegatePortKeyNav.new(sh, state, get_filtered, render_fn, confirm_pick))
	render_fn[0].call()
	return sh

class _DelegatePortKeyNav extends Node:
	var sh: Uw2WorkbenchShell
	var state: Dictionary
	var get_filtered: Callable
	var render_fn: Array
	var confirm_pick: Callable

	func _init(p_sh: Uw2WorkbenchShell, p_state: Dictionary, p_get_filtered: Callable, p_render_fn: Array, p_confirm: Callable) -> void:
		sh = p_sh; state = p_state; get_filtered = p_get_filtered; render_fn = p_render_fn; confirm_pick = p_confirm

	func _input(event: InputEvent) -> void:
		if not is_instance_valid(sh) or not sh.visible or not sh._is_top_modal():
			return
		if not (event is InputEventKey):
			return
		var kev := event as InputEventKey
		if not kev.pressed or kev.echo:
			return
		var focus_owner := get_viewport().gui_get_focus_owner() if get_viewport() != null else null
		if focus_owner is LineEdit or focus_owner is TextEdit:
			return
		var kc := kev.keycode
		var vis: Array = get_filtered.call()
		if vis.is_empty():
			return
		var cur_i := 0
		for i in range(vis.size()):
			if int((vis[i] as Dictionary)["id"]) == int(state["sel_id"]):
				cur_i = i; break
		if kc in [KEY_UP, KEY_W]:
			state["sel_id"] = int((vis[(cur_i - 1 + vis.size()) % vis.size()] as Dictionary)["id"])
			(render_fn[0] as Callable).call()
			get_viewport().set_input_as_handled()
		elif kc in [KEY_DOWN, KEY_S]:
			state["sel_id"] = int((vis[(cur_i + 1) % vis.size()] as Dictionary)["id"])
			(render_fn[0] as Callable).call()
			get_viewport().set_input_as_handled()
		elif kc in [KEY_ENTER, KEY_KP_ENTER]:
			confirm_pick.call(int(state["sel_id"]))
			get_viewport().set_input_as_handled()

class _DelegateMapCanvas extends Control:
	var st: Uw2GameState
	var tex: Texture2D
	var entries: Array
	var fx: int
	var fy: int
	var on_pick: Callable
	var visible_ids: Dictionary = {}
	var active_entry: Dictionary = {}
	var _fog_runs: Array = []
	var _hover_tip: String = ""
	var _hover_pos: Vector2 = Vector2.ZERO

	func _init(p_st: Uw2GameState, p_tex: Texture2D, p_entries: Array, p_fx: int, p_fy: int, p_pick: Callable) -> void:
		st = p_st; tex = p_tex; entries = p_entries; fx = p_fx; fy = p_fy; on_pick = p_pick
		mouse_filter = Control.MOUSE_FILTER_STOP
		# Crisp straight-edged fog runs
		_fog_runs.clear()
		for row in range(45):
			var run_start := -1
			for disp_col in range(90):
				var wcol := (disp_col - 30 + 90) % 90
				var unexplored := not Uw2WorldHelpers.is_world_cell_explored(st, wcol, row)
				if unexplored and run_start < 0:
					run_start = disp_col
				elif not unexplored and run_start >= 0:
					_fog_runs.append(Vector3i(row, run_start, disp_col - run_start))
					run_start = -1
			if run_start >= 0:
				_fog_runs.append(Vector3i(row, run_start, 90 - run_start))

	func update_state(p_vis: Array, p_active: Dictionary) -> void:
		visible_ids.clear()
		for e_v in p_vis:
			visible_ids[int((e_v as Dictionary)["id"])] = true
		active_entry = p_active
		queue_redraw()

	func _to_px(wx: float, wy: float) -> Vector2:
		var mx := fposmod(wx / 24.0 + 30.0, 90.0) / 90.0 * size.x
		var my := clampf(wy / 24.0 / 45.0, 0.0, 1.0) * size.y
		return Vector2(mx, my)

	func _draw_dashed(a: Vector2, b: Vector2, col: Color, width: float, dash: float = 5.0, gap: float = 4.0) -> void:
		var d := b - a
		var dist := d.length()
		if dist < 0.5: return
		var dir := d / dist
		var t := 0.0
		while t < dist:
			var t2 := minf(dist, t + dash)
			draw_line(a + dir * t, a + dir * t2, col, width, true)
			t += dash + gap

	func _draw_wrapped_route(hp: Vector2, tp: Vector2, col: Color, width: float) -> void:
		var direct_dx := tp.x - hp.x
		if absf(direct_dx) <= size.x * 0.5:
			_draw_dashed(hp, tp, col, width)
		else:
			var wrapped_dx := (direct_dx - size.x) if direct_dx > 0.0 else (direct_dx + size.x)
			var exit_x := 0.0 if wrapped_dx < 0.0 else size.x
			var t_edge := absf(exit_x - hp.x) / maxf(1.0, absf(wrapped_dx))
			var edge_y := hp.y + (tp.y - hp.y) * t_edge
			_draw_dashed(hp, Vector2(exit_x, edge_y), col, width)
			_draw_dashed(Vector2(size.x if exit_x == 0.0 else 0.0, edge_y), tp, col, width)

	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		draw_rect(r, Uw2Theme.NAVY_MID)
		if tex != null:
			var tw := float(tex.get_width()); var th := float(tex.get_height())
			draw_texture_rect_region(tex, r, Rect2(tw * 50.0 / 640.0, th * 50.0 / 400.0, tw * 540.0 / 640.0, th * 270.0 / 400.0))
		if not _fog_runs.is_empty():
			var cw := size.x / 90.0
			var ch := size.y / 45.0
			var fog_col := Color(8.0 / 255.0, 18.0 / 255.0, 34.0 / 255.0, 199.0 / 255.0)
			for fr_v in _fog_runs:
				var fr: Vector3i = fr_v
				var x0 := floorf(float(fr.y) * cw)
				var y0 := floorf(float(fr.x) * ch)
				var x1 := ceilf(float(fr.y + fr.z) * cw)
				var y1 := ceilf(float(fr.x + 1) * ch)
				draw_rect(Rect2(x0, y0, x1 - x0, y1 - y0), fog_col)
		for e_v in entries:
			var e: Dictionary = e_v
			var p := _to_px(float(e["wx"]), float(e["wy"]))
			var in_f := visible_ids.has(int(e["id"]))
			var sz := 4.5 if in_f else 2.5
			if in_f:
				draw_rect(Rect2(p.x - sz * 0.5 - 0.8, p.y - sz * 0.5 - 0.8, sz + 1.6, sz + 1.6), Color(12.0 / 255.0, 24.0 / 255.0, 42.0 / 255.0, 0.72))
			var col := (Uw2Theme.INFO_SKY if in_f else Color(14.0 / 255.0, 116.0 / 255.0, 144.0 / 255.0, 0.40)) if bool(e["supply"]) else (Uw2Theme.WARN_AMBER if in_f else Color(138.0 / 255.0, 74.0 / 255.0, 8.0 / 255.0, 0.36))
			draw_rect(Rect2(p.x - sz * 0.5, p.y - sz * 0.5, sz, sz), col)
		var hp := _to_px(float(fx), float(fy))
		if not active_entry.is_empty():
			var tp := _to_px(float(active_entry["wx"]), float(active_entry["wy"]))
			_draw_wrapped_route(hp, tp, Color(12.0 / 255.0, 24.0 / 255.0, 42.0 / 255.0, 0.78), 3.4)
			_draw_wrapped_route(hp, tp, Uw2Theme.GOLD_HIGHLIGHT, 1.6)
			draw_arc(tp, 7.5, 0.0, TAU, 20, Uw2Theme.NAVY_MID, 3.2, true)
			draw_arc(tp, 7.5, 0.0, TAU, 20, Color.WHITE, 1.5, true)
			draw_circle(tp, 4.0, Uw2Theme.WARN_AMBER)
		draw_circle(hp, 5.0, Uw2Theme.DANGER_BRIGHT)
		draw_arc(hp, 5.0, 0.0, TAU, 18, Uw2Theme.NAVY_MID, 2.6, true)
		draw_arc(hp, 5.0, 0.0, TAU, 18, Color.WHITE, 1.4, true)
		if not _hover_tip.is_empty():
			var fnt := Uw2Theme.build_font(true)
			var tw2 := fnt.get_string_size(_hover_tip, HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x + 14.0
			var bx := clampf(_hover_pos.x + 8.0, 4.0, size.x - tw2 - 4.0)
			var by := clampf(_hover_pos.y - 26.0, 4.0, size.y - 24.0)
			draw_rect(Rect2(bx, by, tw2, 22.0), Color(0.05, 0.09, 0.16, 0.94))
			draw_rect(Rect2(bx, by, tw2, 22.0), Uw2Theme.GOLD_MID, false, 1.0)
			draw_string(fnt, Vector2(bx + 7.0, by + 15.0), _hover_tip, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Uw2Theme.PARCHMENT_BG)

	func _nearest_port(pos: Vector2) -> Dictionary:
		var best: Dictionary = {}
		var best_d := 14.0
		for e_v in entries:
			var e: Dictionary = e_v
			var d := pos.distance_to(_to_px(float(e["wx"]), float(e["wy"])))
			if d < best_d:
				best_d = d; best = e
		return best

	func _gui_input(event: InputEvent) -> void:
		if event is InputEventMouseMotion:
			var pos: Vector2 = (event as InputEventMouseMotion).position
			var hit := _nearest_port(pos)
			var tip := ("%s · %s%d" % [str(hit["name"]), str(hit["bearingArrow"]), int(roundf(float(hit["dist"])))]) if not hit.is_empty() else ""
			mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if not hit.is_empty() else Control.CURSOR_ARROW
			if tip != _hover_tip or not tip.is_empty():
				_hover_tip = tip; _hover_pos = pos; queue_redraw()
		elif event is InputEventMouseButton and (event as InputEventMouseButton).pressed and (event as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
			var hit := _nearest_port((event as InputEventMouseButton).position)
			if not hit.is_empty() and on_pick.is_valid():
				on_pick.call(int(hit["id"]))
