class_name Uw2ExpPortsVillages
extends RefCounted
## Expedition Console Tabs: 港口传送 (ports) & 未发现村落 (villages).

static func render_ports_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var g := st.globals()
	var sea_scene: Uw2SeaScene = ctx.get("sea_scene", null)
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var ctrl := VBoxContainer.new()
	ctrl.add_theme_constant_override("separation", 6)
	var search := LineEdit.new()
	search.placeholder_text = "搜索港名或编号（如 里斯本 / 0 / 长崎 / 100）"
	search.text = str(state["port_search"])
	ctrl.add_child(search)

	var chip_holder := HBoxContainer.new()
	chip_holder.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ctrl.add_child(chip_holder)
	root.add_child(ctrl)

	var sc := Uw2WorkbenchShell.make_list_scroll()
	var lst: VBoxContainer = sc["list"]
	root.add_child(sc["scroll"])

	var render_list_ref := [Callable()]
	var render_chips_ref := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(root, render_list_ref)
	Uw2WorkbenchShell.bind_node_cleanup(root, render_chips_ref)
	render_chips_ref[0] = func() -> void:
		for ch in chip_holder.get_children():
			chip_holder.remove_child(ch); ch.queue_free()
		chip_holder.add_child(Uw2ExpShared.make_chip_row([
			["all", "全部 (130)"],
			["normal", "普通港 (0–99)"],
			["supply", "补给港 (100–129)"],
			["found", "已发现"],
			["unfound", "未发现"],
		], str(state["port_filter"]), func(v: String) -> void:
			if str(state["port_filter"]) == v:
				return
			state["port_filter"] = v
			render_chips_ref[0].call()
			render_list_ref[0].call()
		))
	render_chips_ref[0].call()

	var render_list := func() -> void:
		for ch in lst.get_children():
			lst.remove_child(ch); ch.queue_free()
		var q := str(state["port_search"]).strip_edges().to_lower()
		var flt := str(state["port_filter"])
		var cur_port: Variant = g.get("port", null)
		var rows: Array = []
		for i in range(Uw2WorldHelpers.TOTAL_PORTS):
			var pv := st.port(i)
			var pname := Uw2TextUtil.clean_text(str(pv.get("name", "")))
			var supply := i >= Uw2WorldHelpers.NORMAL_PORTS
			var found := (int(pv.get("region", 0)) & (Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["HIDDEN"])) != 0
			var nation := int(pv.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
			if flt == "normal" and supply: continue
			if flt == "supply" and not supply: continue
			if flt == "found" and not found: continue
			if flt == "unfound" and found: continue
			if not q.is_empty() and pname.to_lower().find(q) < 0 and str(i).find(q) < 0: continue
			rows.append({"id": i, "pv": pv, "pname": pname, "supply": supply, "found": found, "nation": nation})
		if rows.is_empty():
			lst.add_child(Uw2WorkbenchShell.make_empty_box("没有符合条件的港口"))
			return
		Uw2ExpShared.populate_chunked(lst, rows, func(item: Dictionary) -> Control:
			var pid := int(item["id"])
			var pv: Dictionary = item["pv"]
			var p_nm := str(item["pname"])
			var supply := bool(item["supply"])
			var found := bool(item["found"])
			var nation := int(item["nation"])
			var wx := int(pv.get("x", 0))
			var wy := int(pv.get("y", 0))
			var latlon := str(Uw2ExpShared.format_lat_lon(wx, wy)["full"])
			var is_cur: bool = cur_port != null and int(cur_port) == pid

			var card := PanelContainer.new()
			card.add_theme_stylebox_override("panel", Uw2ExpShared.make_row_panel_style(is_cur, 12, 8, 8))

			var hb := HBoxContainer.new()
			hb.add_theme_constant_override("separation", 10)
			hb.alignment = BoxContainer.ALIGNMENT_CENTER
			var lv := VBoxContainer.new()
			lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			lv.add_theme_constant_override("separation", 3)
			var th := HBoxContainer.new()
			th.add_theme_constant_override("separation", 6)
			var tl := Label.new()
			tl.text = "#%d %s" % [pid, p_nm]
			tl.add_theme_font_override("font", Uw2Theme.build_font(true))
			tl.add_theme_font_size_override("font_size", 14)
			var nat_lbl: String = "补给港" if supply else (str(Uw2ExpShared.COUNTRY_NAMES[nation]) if nation < Uw2ExpShared.COUNTRY_NAMES.size() else "无所属")
			th.add_child(tl)
			th.add_child(Uw2ExpShared.make_badge(nat_lbl))
			th.add_child(Uw2ExpShared.make_badge("已发现" if found else "未发现", "ok" if found else "muted"))
			lv.add_child(th)
			var sub := Label.new()
			sub.text = "%s · 座标 (%d, %d)" % [latlon, wx, wy]
			sub.clip_text = true
			sub.add_theme_font_size_override("font_size", 12)
			sub.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			lv.add_child(sub)
			hb.add_child(lv)

			var btn_in := Button.new()
			btn_in.text = "传送进港"
			btn_in.disabled = sea_scene == null
			btn_in.set_meta("uw2_no_hover_fx", true)
			Uw2WorkbenchShell.style_btn(btn_in, true, true)
			btn_in.pressed.connect(func() -> void:
				if sea_scene == null: return
				var ok := sea_scene.teleport_to_port(pid)
				sync_fn.call(("已传送进入 %s" % p_nm) if ok else "无法进入该港，已保留原位置")
				refresh.call()
			)
			var btn_sea := Button.new()
			btn_sea.text = "港外海域"
			btn_sea.disabled = sea_scene == null
			btn_sea.set_meta("uw2_no_hover_fx", true)
			Uw2WorkbenchShell.style_btn(btn_sea, false, true)
			btn_sea.pressed.connect(func() -> void:
				if sea_scene == null: return
				var ok := sea_scene.teleport_to_sea_near(wx, wy)
				sync_fn.call(("已传送至 %s 附近海域" % p_nm) if ok else "附近没有可通行的水域，已保留原位置")
				refresh.call()
			)
			hb.add_child(btn_in)
			hb.add_child(btn_sea)
			card.add_child(hb)
			return card
		, rows.size(), maxi(1, rows.size()))
	render_list_ref[0] = render_list

	search.text_changed.connect(func(nt: String) -> void:
		state["port_search"] = nt
		render_list.call()
	)
	render_list.call()

static func render_villages_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var fl := Uw2WorldHelpers.hero_fleet(st)
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var sea_scene: Uw2SeaScene = ctx.get("sea_scene", null)
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var unfound_active := 0
	var sea_found := 0
	var known_unrep := 0
	var supply_unfound := 0
	for i in range(Uw2WorldHelpers.MAP_DISCOVERIES):
		var f := int(st.discovery(i).get("flags", 0))
		if (f & (Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"] | Uw2Flags.DiscoveryFlag["FOUND"])) == 0:
			unfound_active += 1
		elif (f & Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"]) != 0 and (f & Uw2Flags.DiscoveryFlag["KNOWN"]) == 0 and (f & Uw2Flags.DiscoveryFlag["FOUND"]) == 0:
			sea_found += 1
		if (f & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0 and (f & Uw2Flags.DiscoveryFlag["FOUND"]) == 0:
			known_unrep += 1
	for i in range(Uw2WorldHelpers.NORMAL_PORTS, Uw2WorldHelpers.TOTAL_PORTS):
		if (int(st.port(i).get("region", 0)) & (Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["HIDDEN"])) == 0:
			supply_unfound += 1

	var ctrl := VBoxContainer.new()
	ctrl.add_theme_constant_override("separation", 6)
	var search := LineEdit.new()
	search.placeholder_text = "搜索村落、发现物名称、坐标或编号"
	search.text = str(state["village_search"])
	ctrl.add_child(search)

	var chips := Uw2ExpShared.make_chip_row([
		["unfound_active", "本局未发现 (%d)" % unfound_active],
		["sea_found", "已发现待登岸 (%d)" % sea_found],
		["known_unrep", "已调查未上报 (%d)" % known_unrep],
		["supply_unfound", "未发现补给港 (%d)" % supply_unfound],
		["all_disc", "全部地点 (%d)" % Uw2WorldHelpers.MAP_DISCOVERIES],
	], str(state["village_filter"]), func(v: String) -> void:
		state["village_filter"] = v
		state["selected_village_key"] = null
		refresh.call()
	)
	ctrl.add_child(chips)
	root.add_child(ctrl)

	var split_holder := VBoxContainer.new()
	split_holder.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	split_holder.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.add_child(split_holder)

	var split_scroll_mem: Dictionary = ctx.get("scroll_mem", {})
	var render_split_box := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(split_holder, render_split_box)
	render_split_box[0] = func() -> void:
		if split_holder.get_child_count() > 0:
			Uw2WorkbenchShell.save_subtree_scrolls(split_holder, split_scroll_mem, "exp_tab:2")
		for ch in split_holder.get_children():
			split_holder.remove_child(ch); ch.queue_free()
		var q := str(state["village_search"]).strip_edges().to_lower()
		var vflt := str(state["village_filter"])
		var entries: Array[Dictionary] = []
		if vflt == "supply_unfound":
			for i in range(Uw2WorldHelpers.NORMAL_PORTS, Uw2WorldHelpers.TOTAL_PORTS):
				var pv := st.port(i)
				if (int(pv.get("region", 0)) & (Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["HIDDEN"])) != 0:
					continue
				var nm := Uw2TextUtil.clean_text(str(pv.get("name", "")))
				if not q.is_empty() and nm.to_lower().find(q) < 0 and str(i).find(q) < 0:
					continue
				var wx := int(pv.get("x", 0)); var wy := int(pv.get("y", 0))
				var dx := mini(absi(wx - fx), Uw2SeaMap.SEA_WORLD_W - absi(wx - fx))
				var dist := int(roundf(sqrt(float(dx * dx + (wy - fy) * (wy - fy)))))
				entries.append({
					"key": 1000 + i, "is_supply": true, "id": i, "name": nm, "cat": "补给港/聚落",
					"imp": 0, "flags": int(pv.get("region", 0)), "x": wx, "y": wy,
					"latlon": str(Uw2ExpShared.format_lat_lon(wx, wy)["full"]), "dist": dist,
					"desc": "未发现的补给港 #%d" % i, "status_text": "未发现", "status_cls": "muted",
				})
		else:
			for i in range(Uw2WorldHelpers.MAP_DISCOVERIES):
				var d := st.discovery(i)
				var f := int(d.get("flags", 0))
				var is_sea_only := (f & Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"]) != 0 and (f & Uw2Flags.DiscoveryFlag["KNOWN"]) == 0 and (f & Uw2Flags.DiscoveryFlag["FOUND"]) == 0
				var is_known_unrep := (f & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0 and (f & Uw2Flags.DiscoveryFlag["FOUND"]) == 0
				var is_unfound := (f & (Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"] | Uw2Flags.DiscoveryFlag["FOUND"])) == 0
				if vflt == "unfound_active" and not is_unfound: continue
				if vflt == "sea_found" and not is_sea_only: continue
				if vflt == "known_unrep" and not is_known_unrep: continue
				var col := Uw2ExpShared.get_colony_entry(st, ctx.get("gaiden_assets", null), i)
				var nm := str(col["name"]); var desc := str(col["desc"])
				if not q.is_empty() and nm.to_lower().find(q) < 0 and desc.to_lower().find(q) < 0 and str(i).find(q) < 0:
					continue
				var wx := int(d.get("x", 0)); var wy := int(d.get("y", 0))
				var dx := mini(absi(wx - fx), Uw2SeaMap.SEA_WORLD_W - absi(wx - fx))
				var dist := int(roundf(sqrt(float(dx * dx + (wy - fy) * (wy - fy)))))
				var st_txt := "未发现"; var st_cls := "muted"
				if (f & Uw2Flags.DiscoveryFlag["FOUND"]) != 0:
					st_txt = "已结案/未启用"; st_cls = "dim"
				elif (f & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0:
					st_txt = "已调查"; st_cls = "ok"
				elif (f & Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"]) != 0:
					st_txt = "已发现村落"; st_cls = "warn"
				var kind_i := f & Uw2Flags.DiscoveryFlag["KIND_MASK"]
				entries.append({
					"key": i, "is_supply": false, "id": i, "name": nm,
					"cat": Uw2ExpShared.DISC_KIND_NAMES[kind_i] if kind_i < Uw2ExpShared.DISC_KIND_NAMES.size() else "未知",
					"imp": int(d.get("importance", 0)), "flags": f, "x": wx, "y": wy,
					"latlon": str(Uw2ExpShared.format_lat_lon(wx, wy)["full"]), "dist": dist,
					"desc": desc, "status_text": st_txt, "status_cls": st_cls,
				})
		entries.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return int(a["dist"]) < int(b["dist"]))

		var split := Uw2WorkbenchShell.make_split(0.56)
		var sc := Uw2WorkbenchShell.make_list_scroll()
		sc["scroll"].size_flags_stretch_ratio = 1.25
		var lst: VBoxContainer = sc["list"]

		var sel_entry: Dictionary = {}
		for e in entries:
			if state["selected_village_key"] != null and int(state["selected_village_key"]) == int(e["key"]):
				sel_entry = e
				break
		if sel_entry.is_empty() and not entries.is_empty():
			sel_entry = entries[0]

		Uw2ExpShared.populate_chunked(lst, entries, func(e: Dictionary) -> Control:
			var is_sel := not sel_entry.is_empty() and int(e["key"]) == int(sel_entry["key"])
			var card := PanelContainer.new()
			card.add_theme_stylebox_override("panel", Uw2ExpShared.make_row_panel_style(is_sel, 10, 7, 8))
			var ekey := int(e["key"])
			card.gui_input.connect(func(ev: InputEvent) -> void:
				if ev is InputEventMouseButton and ev.pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
					state["selected_village_key"] = ekey
					render_split_box[0].call()
			)
			var hb := HBoxContainer.new(); hb.add_theme_constant_override("separation", 8); hb.alignment = BoxContainer.ALIGNMENT_CENTER
			var lv := VBoxContainer.new(); lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; lv.add_theme_constant_override("separation", 2)
			var th := HBoxContainer.new(); th.add_theme_constant_override("separation", 5)
			var tl := Label.new(); tl.text = "#%d %s" % [int(e["id"]), str(e["name"])]
			tl.add_theme_font_override("font", Uw2Theme.build_font(true)); tl.add_theme_font_size_override("font_size", 13)
			th.add_child(tl); th.add_child(Uw2ExpShared.make_badge(str(e["cat"])))
			th.add_child(Uw2ExpShared.make_badge(str(e["status_text"]), str(e["status_cls"])))
			lv.add_child(th)
			var sub := Label.new()
			sub.text = "%s · (%d, %d) · 距当前 %d 格" % [str(e["latlon"]), int(e["x"]), int(e["y"]), int(e["dist"])]
			sub.add_theme_font_size_override("font_size", 11); sub.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			lv.add_child(sub)
			hb.add_child(lv)

			var go_b := Button.new(); go_b.text = "传至附近"; go_b.disabled = sea_scene == null; go_b.set_meta("uw2_no_hover_fx", true)
			Uw2WorkbenchShell.style_btn(go_b, true, true)
			var ex := int(e["x"]); var ey := int(e["y"]); var ename := str(e["name"]); var elat := str(e["latlon"])
			go_b.pressed.connect(func() -> void:
				if sea_scene == null: return
				state["selected_village_key"] = ekey
				var ok := sea_scene.teleport_to_sea_near(ex, ey)
				sync_fn.call(("已传送至 %s 附近海域 (%s)" % [ename, elat]) if ok else "附近没有可通行的水域，已保留原位置")
				refresh.call()
			)
			var tog_b := Button.new()
			tog_b.set_meta("uw2_no_hover_fx", true)
			Uw2WorkbenchShell.style_btn(tog_b, false, true)
			var eid := int(e["id"])
			if bool(e["is_supply"]):
				tog_b.text = "标记已发现"
				tog_b.pressed.connect(func() -> void:
					var pv := st.port(eid)
					pv["region"] = int(pv.get("region", 0)) | Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["VISITED"]
					sync_fn.call("已将补给港 %s 设为已发现" % ename)
					refresh.call()
				)
			else:
				var is_f := (int(e["flags"]) & (Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"] | Uw2Flags.DiscoveryFlag["FOUND"])) != 0
				tog_b.text = "重置未发现" if is_f else "设为已发现"
				tog_b.pressed.connect(func() -> void:
					var dv := st.discovery(eid)
					var cf := int(dv.get("flags", 0))
					if is_f:
						dv["flags"] = cf & Uw2Flags.DiscoveryFlag["KIND_MASK"]
					else:
						dv["flags"] = cf | Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"] | Uw2Flags.DiscoveryFlag["KNOWN"]
					sync_fn.call("已更新 %s 状态" % ename)
					refresh.call()
				)
			hb.add_child(go_b); hb.add_child(tog_b)
			card.add_child(hb)
			return card
		, entries.size(), maxi(1, entries.size()))
		if entries.is_empty():
			var emp := Label.new(); emp.text = "当前筛选下无未发现村落或地点"
			emp.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); lst.add_child(emp)

		var rp := Uw2WorkbenchShell.make_pane("", 0.95)
		var map_card := Uw2WorkbenchShell.make_action_box(6)
		var pins := []
		for e in entries:
			pins.append({"x": int(e["x"]), "y": int(e["y"]), "key": int(e["key"]), "color": "#48c2ff" if bool(e["is_supply"]) else "#ffd24d"})
		var pins_cv := Uw2ExpShared.WorldPinsCanvas.new(st, pins, sel_entry.get("key", null) if not sel_entry.is_empty() else null)
		map_card["box"].add_child(pins_cv)
		var mnote := Label.new()
		mnote.text = "红圈：当前舰队 · 金点：筛选村落/地点 · 白框：当前选中目标"
		mnote.add_theme_font_size_override("font_size", 11); mnote.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		map_card["box"].add_child(mnote)
		rp["root"].add_child(map_card["panel"])

		var det := Uw2WorkbenchShell.make_action_box(6)
		if not sel_entry.is_empty():
			var dtitle := Label.new(); dtitle.text = "#%d %s" % [int(sel_entry["id"]), str(sel_entry["name"])]
			dtitle.add_theme_font_override("font", Uw2Theme.build_font(true)); dtitle.add_theme_font_size_override("font_size", 14)
			var dsub := Label.new()
			dsub.text = "类型：%s · 重要度：%d · %s (%d, %d)" % [str(sel_entry["cat"]), int(sel_entry["imp"]), str(sel_entry["latlon"]), int(sel_entry["x"]), int(sel_entry["y"])]
			dsub.add_theme_font_size_override("font_size", 12); dsub.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			var ddesc := Label.new()
			ddesc.text = str(sel_entry["desc"]) if not str(sel_entry["desc"]).is_empty() else "暂无描述"
			ddesc.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; ddesc.add_theme_font_size_override("font_size", 13)
			det["box"].add_child(dtitle); det["box"].add_child(dsub); det["box"].add_child(ddesc)
		else:
			var dhint := Label.new(); dhint.text = "无选中条目"
			dhint.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); det["box"].add_child(dhint)
		rp["root"].add_child(det["panel"])

		split.add_child(sc["scroll"])
		split.add_child(rp["root"])
		split_holder.add_child(split)
		Uw2WorkbenchShell.restore_subtree_scrolls(split_holder, split_scroll_mem, "exp_tab:2")

	search.text_changed.connect(func(nt: String) -> void:
		state["village_search"] = nt
		render_split_box[0].call()
	)
	render_split_box[0].call()
