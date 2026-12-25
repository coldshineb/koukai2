class_name Uw2ShipyardParts
extends RefCounted
## Shared shipyard header, cargo editor & leftovers modal

const CASH_LIMIT_MSG := "结算后现金将超过上限，请先存款。"
const DOCK_FULL_MSG := "所属舰队以外的船只，最多三十艘。"

static func make_cargo_ship_editor(b: Uw2BuildingsLogic, lg: Array, la: Array, ship_slot: int, ship_name: String, opts: Dictionary) -> Control:
	var st := b.st
	var sup_names := ["水", "粮食", "资材", "炮弹"]
	var item_name := func(code: int) -> String:
		return sup_names[code & Uw2Flags.Supply["INDEX_MASK"]] if (code & Uw2Flags.Supply["FLAG"]) != 0 else b.goods_name(code)
	var get_lefts := func() -> Array:
		var out := []
		for i in range(lg.size()):
			if lg[i] != null and int(la[i]) > 0:
				var code := int(lg[i])
				out.append({"idx": i, "code": code, "name": str(item_name.call(code)), "amt": int(la[i])})
		return out
	var pool_amt := func(code: int) -> int:
		var s := 0
		for i in range(lg.size()):
			if lg[i] != null and int(lg[i]) == code and int(la[i]) > 0: s += int(la[i])
		return s
	var find_write := func(code: int) -> int:
		for i in range(lg.size()):
			if lg[i] != null and int(lg[i]) == code: return i
		for i in range(lg.size()):
			if lg[i] == null or int(la[i]) <= 0: return i
		return -1
	var get_qty := func(slot: int, code: int) -> int:
		var cs := st.crew_slot(slot)
		@warning_ignore("integer_division")
		if code == 0x80: return int(int(cs.get("water", 0)) / 10)
		@warning_ignore("integer_division")
		if code == 0x81: return int(int(cs.get("food", 0)) / 10)
		if code == 0x82: return int(cs.get("material", 0))
		if code == 0x83: return int(cs.get("ammo", 0))
		return int(Uw2CommodityCargo.inspect_commodity(cs, code)["quantity"])

	var before_tr: Callable = opts.get("beforeTransfer", Callable())
	var after_tr: Callable = opts.get("afterTransfer", Callable())
	var on_mutate: Callable = opts.get("onMutate", Callable())

	var set_qty := func(slot: int, code: int, target_raw: int) -> bool:
		var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]: return false
		var ship := st.ship(int(sv.get("ship", 0))); var cs := st.crew_slot(slot)
		var cur := int(get_qty.call(slot, code))
		var free := maxi(0, int(ship.get("maxCargo", 0)) - b.cargo_used(slot))
		var in_pool := int(pool_amt.call(code))
		var can_unload := int(find_write.call(code)) >= 0
		var is_sup := (code & Uw2Flags.Supply["FLAG"]) != 0
		var cargo := {} if is_sup else Uw2CommodityCargo.inspect_commodity(cs, code)
		var min_v := 0 if can_unload else cur
		var blk_new := (not is_sup) and (cargo["matches"] as Array).is_empty() and int(cargo["empty"]) < 0
		var max_v := cur if blk_new else mini(cur + free, cur + in_pool)
		var target := clampi(target_raw, min_v, max_v)
		var delta := target - cur
		if delta == 0: return false
		if before_tr.is_valid(): before_tr.call(slot)
		if not is_sup and not Uw2CommodityCargo.set_commodity_quantity(cs, code, target): return false
		if delta > 0:
			var rem := delta
			for i in range(lg.size()):
				if rem <= 0: break
				if lg[i] == null or int(lg[i]) != code or int(la[i]) <= 0: continue
				var take := mini(rem, int(la[i]))
				la[i] = int(la[i]) - take; rem -= take
				if int(la[i]) <= 0: la[i] = 0; lg[i] = null
			if rem == delta: return false
		else:
			var ws := int(find_write.call(code))
			if ws < 0: return false
			lg[ws] = code; la[ws] = int(la[ws]) + (-delta)
		if code == 0x80: cs["water"] = int(cs.get("water", 0)) + delta * 10
		elif code == 0x81: cs["food"] = int(cs.get("food", 0)) + delta * 10
		elif code == 0x82: cs["material"] = maxi(0, int(cs.get("material", 0)) + delta)
		elif code == 0x83: cs["ammo"] = maxi(0, int(cs.get("ammo", 0)) + delta)
		cs["loadTotal"] = b.load_total(slot)
		if after_tr.is_valid(): after_tr.call()
		return true

	var codes := [Uw2Flags.Supply["WATER"], Uw2Flags.Supply["FOOD"], Uw2Flags.Supply["MATERIAL"], Uw2Flags.Supply["AMMO"]]
	var cur_m := st.crew_slot(ship_slot)
	var cg_arr: Array = cur_m.get("cargoGoods", []); var ca_arr: Array = cur_m.get("cargoAmts", [])
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k < cg_arr.size() and cg_arr[k] != null and (int(ca_arr[k]) if k < ca_arr.size() else 0) > 0:
			var g := int(cg_arr[k])
			if not codes.has(g): codes.append(g)
	for it in get_lefts.call():
		if not codes.has(int(it["code"])): codes.append(int(it["code"]))

	var card_pc := PanelContainer.new()
	card_pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card_pc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	card_pc.clip_contents = true
	card_pc.theme_type_variation = &"PanelBoxInset"

	var root := VBoxContainer.new()
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.add_theme_constant_override("separation", 0)
	card_pc.add_child(root)

	# Flush inset header bar: [Title + Cap] | [暂存: pills] | [自动装回舰队]
	var head_bar := PanelContainer.new()
	head_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	head_bar.custom_minimum_size = Vector2(0, 30)
	head_bar.theme_type_variation = &"PanelBoxHeadInset"
	head_bar.set_meta("uw2_pane_header", true)
	var top_hb := HBoxContainer.new()
	top_hb.add_theme_constant_override("separation", 8)
	top_hb.alignment = BoxContainer.ALIGNMENT_CENTER

	var title_grp := HBoxContainer.new()
	title_grp.add_theme_constant_override("separation", 6)
	title_grp.alignment = BoxContainer.ALIGNMENT_CENTER
	var title_lbl := Label.new()
	title_lbl.text = str(opts.get("title", "积载分配"))
	title_lbl.add_theme_font_override("font", Uw2Theme.build_display_font(true))
	title_lbl.add_theme_font_size_override("font_size", 13)
	title_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var r_title := Label.new()
	r_title.add_theme_font_override("font", Uw2Theme.build_font(true))
	r_title.add_theme_font_size_override("font_size", 11)
	r_title.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	title_grp.add_child(title_lbl)
	title_grp.add_child(r_title)

	var pool_flow := HFlowContainer.new()
	pool_flow.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pool_flow.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	pool_flow.add_theme_constant_override("h_separation", 5)
	pool_flow.add_theme_constant_override("v_separation", 3)

	var auto_btn := Button.new()
	auto_btn.text = str(opts.get("autoBtnLabel", "自动装入舰队"))
	Uw2WorkbenchShell.style_btn(auto_btn, true, true)
	top_hb.add_child(title_grp)
	top_hb.add_child(pool_flow)
	top_hb.add_child(auto_btn)
	var pad := MarginContainer.new()
	pad.add_theme_constant_override("margin_top", 6)
	pad.add_theme_constant_override("margin_bottom", 6)
	pad.add_child(top_hb)
	head_bar.add_child(pad)
	root.add_child(head_bar)

	var body_pad := Uw2WorkbenchShell.make_panel_padding(Uw2WorkbenchShell.COMPACT_PANEL_PADDING)
	var list_s := Uw2WorkbenchShell.make_list_scroll()
	list_s["scroll"].set_meta("uw2_keep_scroll_height", true)
	list_s["scroll"].custom_minimum_size.y = 116
	(list_s["list"] as VBoxContainer).add_theme_constant_override("separation", 5)
	body_pad.add_child(list_s["scroll"])
	root.add_child(body_pad)

	var sync_rows := []
	var sync_all := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(card_pc, sync_all)
	sync_all[0] = func() -> void:
		var lefts: Array = get_lefts.call()
		var any_free := false
		for s in b.fleet_slots():
			var ship := st.ship(int(Uw2WorldHelpers.hero_ship_slot(st, s).get("ship", 0)))
			var fr := maxi(0, int(ship.get("maxCargo", 0)) - b.cargo_used(s))
			if fr > 0: any_free = true
		auto_btn.disabled = lefts.is_empty() or not any_free
		for ch in pool_flow.get_children(): pool_flow.remove_child(ch); ch.queue_free()
		var pl := Label.new(); pl.text = str(opts.get("poolPrefix", "暂存:"))
		pl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		pl.add_theme_font_override("font", Uw2Theme.build_font(true))
		pl.add_theme_font_size_override("font_size", 11); pl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		pool_flow.add_child(pl)
		if lefts.is_empty():
			pool_flow.add_child(Uw2WorkbenchShell.make_pill(str(opts.get("poolEmptyText", "空")), "ok"))
		else:
			for it in lefts:
				pool_flow.add_child(Uw2WorkbenchShell.make_pill("%s ×%d" % [str(it["name"]), int(it["amt"])], "gold"))

		var smax := int(st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, ship_slot).get("ship", 0))).get("maxCargo", 0))
		var sused := b.cargo_used(ship_slot)
		var sfree := maxi(0, smax - sused)
		r_title.text = "%d/%d" % [sused, smax]
		r_title.add_theme_color_override("font_color", Uw2Theme.NOTICE_DANGER_TITLE if sfree == 0 else Uw2Theme.INK_MUTED)
		for rs in sync_rows:
			rs.call(sfree)
		if on_mutate.is_valid(): on_mutate.call()

	auto_btn.pressed.connect(func() -> void:
		var live := []
		for s in b.fleet_slots():
			var smax := int(st.ship(int(Uw2WorldHelpers.hero_ship_slot(st, s).get("ship", 0))).get("maxCargo", 0))
			live.append({"slot": s, "free": maxi(0, smax - b.cargo_used(s))})
		var moved := 0
		for mv in Uw2CommodityCargo.plan_cargo_loading(st, live, get_lefts.call()):
			var sl_i := int(mv["slot"]); var cd := int(mv["code"]); var cur := int(get_qty.call(sl_i, cd))
			if set_qty.call(sl_i, cd, cur + int(mv["amount"])): moved += int(get_qty.call(sl_i, cd)) - cur
		var rem: int = (get_lefts.call() as Array).size()
		var afd: Callable = opts.get("onAutoFillDone", Callable())
		if afd.is_valid() and bool(afd.call(moved, rem)): return
		if not sync_all.is_empty() and sync_all[0].is_valid():
			sync_all[0].call()
	)

	for code in codes:
		var c_code := int(code)
		var row_pc := PanelContainer.new()
		row_pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		row_pc.theme_type_variation = &"CargoRowCard"

		var mob_c := Uw2WorkbenchShell.is_compact_global()
		# Compact single-row layout matching web .uw2-fleet-cargo-row
		var row_hb := HBoxContainer.new()
		row_hb.add_theme_constant_override("separation", 4 if mob_c else 8)
		row_hb.alignment = BoxContainer.ALIGNMENT_CENTER
		row_pc.add_child(row_hb)

		var name_col := HBoxContainer.new()
		name_col.custom_minimum_size = Vector2(88 if mob_c else 126, 0)
		name_col.add_theme_constant_override("separation", 4 if mob_c else 5)
		name_col.alignment = BoxContainer.ALIGNMENT_BEGIN
		var nm_str := str(item_name.call(c_code))
		var ico_tex: Texture2D = null
		if c_code == Uw2Flags.Supply["WATER"]: ico_tex = Uw2UiIcons.res_icon("water")
		elif c_code == Uw2Flags.Supply["FOOD"]: ico_tex = Uw2UiIcons.res_icon("food")
		elif c_code == Uw2Flags.Supply["MATERIAL"]: ico_tex = Uw2UiIcons.res_icon("lumber")
		elif c_code == Uw2Flags.Supply["AMMO"]: ico_tex = Uw2UiIcons.res_icon("ammo")
		else: ico_tex = Uw2UiIcons.commodity_icon(c_code, nm_str)
		if ico_tex != null:
			name_col.add_child(Uw2UiIcons.make_icon(ico_tex, 15 if mob_c else 18))
		var nl := Label.new(); nl.text = nm_str
		nl.add_theme_font_override("font", Uw2Theme.build_font(true))
		nl.add_theme_font_size_override("font_size", 12 if mob_c else 13); nl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		var kind_lbl := Label.new(); kind_lbl.text = "补给" if (c_code & Uw2Flags.Supply["FLAG"]) != 0 else "货物"
		kind_lbl.visible = not mob_c
		kind_lbl.add_theme_font_size_override("font_size", 11); kind_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var pool_tag := Uw2WorkbenchShell.make_pill("", "gold")
		pool_tag.custom_minimum_size = Vector2(0, 18)
		pool_tag.visible = false
		var pool_tag_lbl: Label = pool_tag.get_child(0)
		name_col.add_child(nl); name_col.add_child(kind_lbl); name_col.add_child(pool_tag)

		var sl := HSlider.new()
		sl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		sl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		sl.custom_minimum_size = Vector2(28 if mob_c else 64, 0)
		sl.visible = not mob_c

		var apply_t := func(v: int) -> void:
			set_qty.call(ship_slot, c_code, v)
			if not sync_all.is_empty() and sync_all[0].is_valid():
				sync_all[0].call()

		var st_minus := Uw2WorkbenchShell.make_stepper([
			{"label": "-10", "on_click": func() -> void: apply_t.call(int(get_qty.call(ship_slot, c_code)) - 10)},
			{"label": "-1", "on_click": func() -> void: apply_t.call(int(get_qty.call(ship_slot, c_code)) - 1)},
		])
		var minus_btns: Array = st_minus.get_meta("step_buttons")

		var inp := Uw2WorkbenchShell.make_num_input(int(get_qty.call(ship_slot, c_code)), 0, 99999, func(v: int) -> void:
			apply_t.call(v)
		, true, true)
		inp.custom_minimum_size = Vector2(40 if mob_c else 52, 24)

		var meta_l := Label.new()
		meta_l.custom_minimum_size = Vector2(32 if mob_c else 44, 0)
		meta_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		meta_l.add_theme_font_size_override("font_size", 11)
		meta_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)

		var st_plus := Uw2WorkbenchShell.make_stepper([
			{"label": "+1", "on_click": func() -> void: apply_t.call(int(get_qty.call(ship_slot, c_code)) + 1)},
			{"label": "+10", "on_click": func() -> void: apply_t.call(int(get_qty.call(ship_slot, c_code)) + 10)},
			{"label": "MAX", "on_click": func() -> void: apply_t.call(int(sl.max_value))},
		])
		var plus_btns: Array = st_plus.get_meta("step_buttons")

		sl.value_changed.connect(func(v: float) -> void: apply_t.call(int(v)))

		var ctrl := HBoxContainer.new()
		ctrl.add_theme_constant_override("separation", 3 if mob_c else 5)
		ctrl.size_flags_horizontal = Control.SIZE_EXPAND_FILL if mob_c else Control.SIZE_SHRINK_END
		ctrl.alignment = BoxContainer.ALIGNMENT_CENTER
		ctrl.add_child(st_minus)
		ctrl.add_child(inp)
		ctrl.add_child(meta_l)
		ctrl.add_child(st_plus)

		row_hb.add_child(name_col)
		row_hb.add_child(sl)
		row_hb.add_child(ctrl)
		list_s["list"].add_child(row_pc)

		sync_rows.append(func(sfree: int) -> void:
			var cur := int(get_qty.call(ship_slot, c_code))
			var in_p := int(pool_amt.call(c_code))
			var cs_live := st.crew_slot(ship_slot)
			var cg_l: Array = cs_live.get("cargoGoods", []); var ca_l: Array = cs_live.get("cargoAmts", [])
			var cargo_kinds := 0
			for k_i in range(Uw2Flags.CARGO_SLOTS):
				if k_i < cg_l.size() and cg_l[k_i] != null and (int(ca_l[k_i]) if k_i < ca_l.size() else 0) > 0:
					cargo_kinds += 1
			var is_new_blocked := (c_code & Uw2Flags.Supply["FLAG"]) == 0 and cur == 0 and cargo_kinds >= Uw2Flags.CARGO_SLOTS
			var min_v := 0 if int(find_write.call(c_code)) >= 0 else cur
			var max_v := cur if is_new_blocked else mini(cur + sfree, cur + in_p)
			sl.min_value = min_v; sl.max_value = maxi(min_v + 1, max_v); sl.set_value_no_signal(cur); sl.editable = min_v < max_v
			if not inp.has_focus():
				var set_nv: Callable = inp.get_meta("set_num_val", Callable())
				if set_nv.is_valid():
					set_nv.call(cur)
				else:
					inp.text = str(cur)
			inp.editable = min_v < max_v
			meta_l.text = "满5/5" if is_new_blocked else ("/ %d" % max_v)
			pool_tag.visible = in_p > 0
			if in_p > 0:
				pool_tag_lbl.text = "+%d" % in_p
			(minus_btns[0] as Button).disabled = cur <= min_v
			(minus_btns[1] as Button).disabled = cur <= min_v
			(plus_btns[0] as Button).disabled = cur >= max_v
			(plus_btns[1] as Button).disabled = cur >= max_v
			(plus_btns[2] as Button).disabled = cur >= max_v
		)
	sync_all[0].call()
	return card_pc

static func _make_ship_header(art: Uw2ArtRegistry, ship_type_id: int, title_txt: String, sub_txt: String) -> HBoxContainer:
	var compact_sh := Uw2WorkbenchShell.is_compact_global()
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 8 if compact_sh else 14)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	var surl := art.ship_url(ship_type_id) if art != null else ""
	if not surl.is_empty():
		var tex := art.get_texture(surl)
		if tex != null:
			var sf := Uw2Theme.make_framed_image(tex, Vector2(48, 36) if compact_sh else Vector2(112, 84), 2, 1, Uw2Theme.SHIP_FRAME_EDGE, Uw2Theme.NAVY_SOFT, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
			hb.add_child(sf["frame"])
	var vb := VBoxContainer.new()
	vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL; vb.add_theme_constant_override("separation", 2 if compact_sh else 4)
	var tl := Label.new(); tl.text = title_txt
	tl.add_theme_font_override("font", Uw2Theme.build_font(true)); tl.add_theme_font_size_override("font_size", 14 if compact_sh else 17)
	var sl := Label.new(); sl.text = sub_txt; sl.autowrap_mode = TextServer.AUTOWRAP_OFF; sl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	sl.add_theme_font_size_override("font_size", 11 if compact_sh else 13); sl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	vb.add_child(tl); vb.add_child(sl); hb.add_child(vb)
	return hb

static func run_leftovers(parent: Control, b: Uw2BuildingsLogic, lg: Array, la: Array, on_done: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var shell := Uw2WorkbenchShell.new("物资与货物分配", "wide", "")
	shell.set_banner_visible(false)
	shell.close_btn.text = "完成"
	var sel_ship := [0]
	var discard_modal_open := [false]
	var has_remaining := func() -> bool:
		for i in range(lg.size()):
			if lg[i] != null and int(la[i]) > 0:
				return true
		return false
	var ship_syncers := []
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)

	var open_discard_confirm := func() -> void:
		if discard_modal_open[0]:
			return
		discard_modal_open[0] = true
		var csh := Uw2WorkbenchShell.show_confirm_modal(
			parent,
			"确认",
			"尚有未装船的物资，未装入部分将被放弃。\n确定放弃剩余物资并继续吗？",
			"放弃剩余",
			"返回分配",
			func() -> void:
				shell.close()
				if on_done.is_valid(): on_done.call()
		)
		csh.closed_modal.connect(func() -> void: discard_modal_open[0] = false)

	render_fn[0] = func() -> void:
		var ships := []
		for s in b.fleet_slots():
			var ship := st.ship(int(Uw2WorldHelpers.hero_ship_slot(st, s).get("ship", 0)))
			var max_c := int(ship.get("maxCargo", 0))
			ships.append({"slot": s, "name": Uw2TextUtil.clean_text(str(ship.get("name", ""))), "max": max_c})
		if ships.is_empty():
			if on_done.is_valid(): on_done.call()
			shell.close()
			return
		if sel_ship[0] >= ships.size(): sel_ship[0] = 0
		shell.clear_body()
		var split := Uw2WorkbenchShell.make_split(0.32)
		var lp := Uw2WorkbenchShell.make_pane("舰队船只", 0.34); var ll := Uw2WorkbenchShell.make_list_scroll()
		ship_syncers.clear()
		for i in range(ships.size()):
			var s: Dictionary = ships[i]; var idx := i; var s_slot := int(s["slot"]); var s_mx := int(s["max"])
			var btn := Uw2WorkbenchShell.make_row_card(i == sel_ship[0], func() -> void: sel_ship[0] = idx; render_fn[0].call())
			var vb := VBoxContainer.new(); vb.set_anchors_preset(Control.PRESET_FULL_RECT)
			var compact_lo := Uw2WorkbenchShell.is_compact_viewport(shell)
			vb.offset_left = 10 if compact_lo else 16; vb.offset_right = -(6 if compact_lo else 10); vb.offset_top = 4 if compact_lo else 6; vb.offset_bottom = -(4 if compact_lo else 6)
			vb.add_theme_constant_override("separation", 2 if compact_lo else 5); vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var top_r: BoxContainer = VBoxContainer.new() if compact_lo else HBoxContainer.new()
			top_r.add_theme_constant_override("separation", 1 if compact_lo else 6)
			top_r.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var nl := Label.new(); nl.text = str(s["name"]); nl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			nl.clip_text = true; nl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
			nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 12 if compact_lo else 14); nl.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var cap_l := Label.new(); cap_l.add_theme_font_size_override("font_size", 10 if compact_lo else 12); cap_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); cap_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
			top_r.add_child(nl); top_r.add_child(cap_l)
			var bar := Uw2WorkbenchShell.make_bar(0.0, "", 5 if compact_lo else 6, -1.0, i == sel_ship[0])
			if i == sel_ship[0]:
				cap_l.add_theme_color_override("font_color", Uw2Theme.ROW_META_SELECTED)
			vb.add_child(top_r); vb.add_child(bar)
			btn.text = ""; btn.custom_minimum_size = Vector2(0, 50 if compact_lo else 52); btn.add_child(vb)
			var sync_one := func() -> void:
				var u := b.cargo_used(s_slot)
				var fr := maxi(0, s_mx - u)
				cap_l.text = "空余 %d (%d/%d)" % [fr, u, s_mx]
				var pct := clampf(float(u) * 100.0 / float(maxi(1, s_mx)), 0.0, 100.0)
				bar.theme_type_variation = &"Uw2BarRed" if fr <= 0 else &"Uw2BarGold"
				bar.value = pct
			sync_one.call()
			ship_syncers.append(sync_one)
			ll["list"].add_child(btn)
		lp["root"].add_child(ll["scroll"])
		var cur_s: Dictionary = ships[sel_ship[0]]
		var rp := Uw2WorkbenchShell.make_pane("", 0.66)
		rp["root"].add_child(make_cargo_ship_editor(b, lg, la, int(cur_s["slot"]), str(cur_s["name"]), {
			"poolPrefix": "待分配：", "poolEmptyText": "已全部装船", "autoBtnLabel": "自动装入舰队",
			"onMutate": func() -> void:
				for fn in ship_syncers: fn.call(),
			"onAutoFillDone": func(_m: int, rem: int) -> bool:
				if rem == 0:
					if on_done.is_valid(): on_done.call()
					shell.close()
					return true
				return false,
		}))
		split.add_child(lp["root"]); split.add_child(rp["root"]); shell.body_vbox.add_child(split)

	shell.set_callbacks(
		func() -> void:
			if has_remaining.call():
				open_discard_confirm.call()
				return
			shell.close()
			if on_done.is_valid(): on_done.call(),
		func() -> bool:
			if has_remaining.call():
				open_discard_confirm.call()
				return true
			return false
	)
	parent.add_child(shell)
	render_fn[0].call()
	return shell
