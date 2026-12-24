class_name Uw2WharfUI
extends RefCounted
## Wharf workbench UI (supplies, port rename, shipyard dock storage).

static func _read_vals(st: Uw2GameState, slot: int) -> Array[int]:
	var cs := st.crew_slot(slot)
	@warning_ignore("integer_division")
	var w := int(int(cs.get("water", 0)) / 10)
	@warning_ignore("integer_division")
	var f := int(int(cs.get("food", 0)) / 10)
	var out: Array[int] = [w, f, int(cs.get("material", 0)), int(cs.get("ammo", 0))]
	return out

static func _sup_amt(barrels: int, prev: int) -> int:
	return barrels * 10 + (prev % 10)

static func _goods_used(st: Uw2GameState, slot: int) -> int:
	var cs := st.crew_slot(slot); var cg: Array = cs.get("cargoGoods", []); var ca: Array = cs.get("cargoAmts", []); var s := 0
	for j in range(Uw2Flags.CARGO_SLOTS):
		if j < cg.size() and cg[j] != null: s += int(ca[j]) if j < ca.size() else 0
	return s

static func _eval_draft(st: Uw2GameState, b: Uw2BuildingsLogic, draft: Dictionary) -> Dictionary:
	var fl := b.fleet_slots(); var cost := 0; var dirty := false; var no_drv := false
	var wt := 0; var ft := 0; var dw := 0.0; var df := 0.0; var ships := []
	for slot in fl:
		var cs := st.crew_slot(slot); var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot); var ship := st.ship(int(sv.get("ship", 0)))
		var crew := int(sv.get("crew", 0))
		@warning_ignore("integer_division")
		var drv := int(crew * int(cs.get("lookRatio", 50)) / 100)
		@warning_ignore("integer_division")
		var look := int(crew * int(cs.get("navRatio", 25)) / 100)
		if drv == 0: no_drv = true
		var orig := _read_vals(st, slot); var vals: Array = draft.get(slot, orig)
		for k in range(4):
			if int(vals[k]) != int(orig[k]): dirty = true
			if int(vals[k]) > int(orig[k]): cost += (int(vals[k]) - int(orig[k])) * b.wharf_unit_price(k)
		wt += _sup_amt(int(vals[0]), int(cs.get("water", 0)))
		ft += _sup_amt(int(vals[1]), int(cs.get("food", 0)))
		dw += Uw2FleetRules.daily_supply_cost(crew, int(st.party().get("waterRation", 100)))
		df += Uw2FleetRules.daily_supply_cost(crew, int(st.party().get("foodRation", 100)))
		var used := _goods_used(st, slot) + int(vals[0]) + int(vals[1]) + int(vals[2]) + int(vals[3])
		var mx := int(ship.get("maxCargo", 0))
		ships.append({"slot": slot, "name": Uw2TextUtil.clean_text(str(ship.get("name", ""))), "drv": drv, "look": look, "deck": maxi(0, crew - drv - look), "used": used, "max": mx, "free": maxi(0, mx - used), "vals": vals})
	var days := int(floorf(minf(float(wt) / maxf(0.01, dw), float(ft) / maxf(0.01, df)))) if not fl.is_empty() else 0
	return {"cost": cost, "dirty": dirty, "fleet": fl, "ships": ships, "noDriver": no_drv, "days": days}

static func _apply_draft(st: Uw2GameState, b: Uw2BuildingsLogic, plan: Dictionary) -> void:
	if not bool(plan["dirty"]): return
	for s_v in plan["ships"]:
		var sd: Dictionary = s_v; var slot := int(sd["slot"]); var vals: Array = sd["vals"]; var cs := st.crew_slot(slot)
		cs["water"] = _sup_amt(int(vals[0]), int(cs.get("water", 0)))
		cs["food"] = _sup_amt(int(vals[1]), int(cs.get("food", 0)))
		cs["material"] = int(vals[2]); cs["ammo"] = int(vals[3]); cs["loadTotal"] = b.load_total(slot)
	if int(plan["cost"]) > 0: b.money = b.money - int(plan["cost"])

static func run_wharf(parent: Control, b: Uw2BuildingsLogic, cmd: Uw2CommandsLogic, on_panels: Callable, on_depart: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var is_supply := b.port_id >= Uw2WorldHelpers.NORMAL_PORTS and b.port_id < Uw2WorldHelpers.TOTAL_PORTS
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 码头" % port_name, "wide", b.building_art_url(3))
	var days_pill := shell.add_header_pill("")
	var money_pill := shell.add_header_pill("")

	var draft := {}
	var reset_draft := func() -> void:
		draft.clear()
		for sl_i in b.fleet_slots(): draft[sl_i] = _read_vals(st, sl_i)
	reset_draft.call()

	var state := {"tab": 1 if (is_supply and b.fleet_slots().is_empty()) else 0, "toast": b.cap_msg(Uw2MessageId.ASK_DEPARTURE), "toast_ok": true, "sel_fl": 0, "sel_dk": 0, "custom_name": port_name}
	var confirm_btn := Button.new(); confirm_btn.text = "已同步"; Uw2WorkbenchShell.style_btn(confirm_btn)
	var depart_btn := Button.new(); depart_btn.text = "出航"; Uw2WorkbenchShell.style_btn(depart_btn, true)
	shell.footer_right.add_child(confirm_btn); shell.footer_right.add_child(depart_btn)

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	var ctx := {"st": st, "b": b, "cmd": cmd, "shell": shell, "draft": draft, "state": state, "reset_draft": reset_draft, "on_panels": on_panels, "render_ref": render_fn}

	confirm_btn.pressed.connect(func() -> void:
		var plan := _eval_draft(st, b, draft)
		if int(plan["cost"]) > b.money: state["toast_ok"] = false; state["toast"] = b.cap_msg(Uw2MessageId.INSUFFICIENT_GOLD); render_fn[0].call(); return
		if not bool(plan["dirty"]): return
		_apply_draft(st, b, plan); if on_panels.is_valid(): on_panels.call()
		reset_draft.call(); state["toast_ok"] = true; state["toast"] = ("已补给 (-%d)" % int(plan["cost"])) if int(plan["cost"]) > 0 else "已更新补给"; render_fn[0].call()
	)
	depart_btn.pressed.connect(func() -> void:
		var plan := _eval_draft(st, b, draft)
		if int(plan["cost"]) > b.money: state["toast_ok"] = false; state["toast"] = b.cap_msg(Uw2MessageId.INSUFFICIENT_GOLD); render_fn[0].call(); return
		if (plan["fleet"] as Array).is_empty() or bool(plan["noDriver"]): state["toast_ok"] = false; state["toast"] = b.cap_msg(Uw2MessageId.CANNOT_DEPART); render_fn[0].call(); return
		if int(plan["days"]) <= 0: state["toast_ok"] = false; state["toast"] = b.cap_msg(Uw2MessageId.DEPARTURE_CREW_WILL_STARVE); render_fn[0].call(); return
		if on_depart.is_valid(): on_depart.call(int(plan["days"]), func() -> void: _apply_draft(st, b, plan))
		shell.close()
	)

	render_fn[0] = func() -> void:
		var plan := _eval_draft(st, b, draft); var fl: Array = plan["fleet"]; var ships: Array = plan["ships"]
		var tab := int(state["tab"])
		Uw2WorkbenchShell.set_header_pill(days_pill, "%d 天" % int(plan["days"]), "ok" if (int(plan["days"]) > 0 and not bool(plan["noDriver"])) else "err")
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["toast"]), bool(state["toast_ok"]))
		confirm_btn.visible = tab == 0
		confirm_btn.disabled = (not bool(plan["dirty"])) or int(plan["cost"]) > b.money
		confirm_btn.text = ("确认补给 (%s)" % (("-%d" % int(plan["cost"])) if int(plan["cost"]) > 0 else "0")) if bool(plan["dirty"]) else "已同步"
		depart_btn.disabled = fl.is_empty()

		var t1_lbl := "命名" if is_supply else "船坞"
		shell.set_tabs([
			{"label": "补给", "active": tab == 0, "disabled": fl.is_empty(), "on_click": func() -> void: state["tab"] = 0; state["toast"] = ""; render_fn[0].call()},
			{"label": t1_lbl, "active": tab == 1, "disabled": (not is_supply) and (not b.is_capital()), "on_click": func() -> void: state["tab"] = 1; state["toast"] = ""; render_fn[0].call()},
		])
		shell.clear_body()
		for ch in shell.toolbar_box.get_children():
			if bool(ch.get_meta("uw2_wharf_extra", false)):
				shell.toolbar_box.remove_child(ch)
				ch.queue_free()

		if tab == 0:
			_render_supply_tab(ctx, plan, fl, ships)
		elif is_supply:
			_render_rename_tab(ctx)
		else:
			_render_dock_tab(ctx, fl)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func _render_supply_tab(ctx: Dictionary, plan: Dictionary, fl: Array, ships: Array) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var draft: Dictionary = ctx["draft"]
	var state: Dictionary = ctx["state"]
	var reset_draft: Callable = ctx["reset_draft"]
	var on_render: Callable = ctx["render_ref"][0]

	if not fl.is_empty():
		var top_sp := Control.new(); top_sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL; top_sp.set_meta("uw2_wharf_extra", true)
		var full_btn := Button.new(); full_btn.text = "全补给"; Uw2WorkbenchShell.style_btn(full_btn, true, true); full_btn.set_meta("uw2_wharf_extra", true)
		full_btn.pressed.connect(func() -> void:
			var budget := maxi(0, b.money); reset_draft.call(); var pf := b.wharf_unit_price(1)
			for sl_i in b.fleet_slots():
				var mx := int(st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, sl_i).get("ship", 0))).get("maxCargo", 0))
				var cur: Array = draft[sl_i]
				var free := maxi(0, mx - _goods_used(st, sl_i) - (int(cur[0]) + int(cur[1]) + int(cur[2]) + int(cur[3])))
				if free <= 0: continue
				if int(cur[0]) < int(cur[1]):
					var aw := mini(int(cur[1]) - int(cur[0]), free); cur[0] = int(cur[0]) + aw; free -= aw
				elif int(cur[1]) < int(cur[0]):
					var nf := int(cur[0]) - int(cur[1])
					@warning_ignore("integer_division")
					var aff := int(budget / pf) if pf > 0 else nf
					var af := mini(nf, mini(free, aff)); cur[1] = int(cur[1]) + af; free -= af; budget -= af * pf
				if free > 0:
					@warning_ignore("integer_division")
					var mps := int(free / 2)
					@warning_ignore("integer_division")
					var mpm := int(budget / pf) if pf > 0 else mps
					var prs := mini(mps, mpm)
					if prs > 0: cur[0] = int(cur[0]) + prs; cur[1] = int(cur[1]) + prs; free -= prs * 2; budget -= prs * pf
					if free > 0 and int(cur[0]) <= int(cur[1]): cur[0] = int(cur[0]) + 1
			state["toast_ok"] = true; state["toast"] = ""; on_render.call()
		)
		var rst_btn := Button.new(); rst_btn.text = "重置"; Uw2WorkbenchShell.style_btn(rst_btn, false, true); rst_btn.disabled = not bool(plan["dirty"]); rst_btn.set_meta("uw2_wharf_extra", true)
		rst_btn.pressed.connect(func() -> void: reset_draft.call(); state["toast"] = ""; on_render.call())
		shell.toolbar_box.add_child(top_sp); shell.toolbar_box.add_child(full_btn); shell.toolbar_box.add_child(rst_btn)

	var col_hdr := HBoxContainer.new(); col_hdr.add_theme_constant_override("separation", 8)
	var ch0 := Uw2Theme.make_label("舰船 / 载重", 12, true, Uw2Theme.INK_MUTED); ch0.custom_minimum_size = Vector2(224, 0)
	col_hdr.add_child(ch0)
	for k in range(4):
		var p := b.wharf_unit_price(k)
		var chk := Uw2Theme.make_label("%s%s" % [Uw2PortRules.SUPPLY_NAMES[k], (" (%d)" % p) if p > 0 else ""], 12, true, Uw2Theme.INK_MUTED)
		chk.size_flags_horizontal = Control.SIZE_EXPAND_FILL; chk.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		col_hdr.add_child(chk)
	shell.body_vbox.add_child(col_hdr)

	var ll := Uw2WorkbenchShell.make_list_scroll()
	for s_v in ships:
		var sd: Dictionary = s_v; var vals: Array = sd["vals"]; var sl_i := int(sd["slot"])
		var orig_v := _read_vals(st, sl_i)
		var ab := Uw2WorkbenchShell.make_action_box(6, true)
		var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 8); row.alignment = BoxContainer.ALIGNMENT_CENTER
		var iv := VBoxContainer.new(); iv.custom_minimum_size = Vector2(226, 0); iv.add_theme_constant_override("separation", 4)
		var sh_head := HBoxContainer.new(); sh_head.add_theme_constant_override("separation", 8); sh_head.alignment = BoxContainer.ALIGNMENT_CENTER
		var s_nm := Uw2Theme.make_label(str(sd["name"]), 14, true, Uw2Theme.INK_DARK); s_nm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var load_ratio := float(sd["used"]) / float(maxi(1, int(sd["max"])))
		var load_tone := "err" if int(sd["free"]) == 0 else ("gold" if load_ratio >= 0.85 else "")
		sh_head.add_child(s_nm); sh_head.add_child(Uw2WorkbenchShell.make_pill("%d/%d" % [int(sd["used"]), int(sd["max"])], load_tone))
		iv.add_child(sh_head)
		iv.add_child(Uw2Theme.make_label("驾驶 %d · 瞭望 %d · 甲板 %d" % [int(sd["drv"]), int(sd["look"]), int(sd["deck"])], 12, false, Uw2Theme.INK_MUTED))
		row.add_child(iv)
		for k in range(4):
			row.add_child(_make_supply_cell(b, draft, plan, sl_i, k, vals, orig_v, int(sd["free"]), on_render))
		ab["box"].add_child(row); ll["list"].add_child(ab["panel"])
	shell.body_vbox.add_child(ll["scroll"])

static func _make_supply_cell(b: Uw2BuildingsLogic, draft: Dictionary, plan: Dictionary, sl_i: int, kk: int, vals: Array, orig_v: Array, free_cap: int, on_render: Callable) -> HBoxContainer:
	var cell := HBoxContainer.new(); cell.size_flags_horizontal = Control.SIZE_EXPAND_FILL; cell.alignment = BoxContainer.ALIGNMENT_CENTER; cell.add_theme_constant_override("separation", 4)
	var mx_this := int(vals[kk]) + free_cap
	var spn := SpinBox.new()
	spn.min_value = 0; spn.max_value = mx_this; spn.step = 1; spn.rounded = true
	spn.alignment = HORIZONTAL_ALIGNMENT_CENTER; spn.value = int(vals[kk])
	spn.custom_minimum_size = Vector2(78, 30); spn.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; spn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var sp_le := spn.get_line_edit()
	if sp_le != null:
		sp_le.theme_type_variation = &"Uw2SpinLineEdit"
		var le_syncing := [false]
		sp_le.text_changed.connect(func(nt: String) -> void:
			if le_syncing[0]: return
			var digs := ""
			for ci in range(nt.length()):
				if nt[ci] >= "0" and nt[ci] <= "9": digs += nt[ci]
			if digs != nt:
				le_syncing[0] = true; var cpos := sp_le.caret_column
				sp_le.text = digs; sp_le.caret_column = mini(digs.length(), cpos); le_syncing[0] = false
		)
	spn.value_changed.connect(func(v: float) -> void:
		var nv := clampi(int(roundf(v)), 0, mx_this)
		if int((draft[sl_i] as Array)[kk]) != nv:
			(draft[sl_i] as Array)[kk] = nv; on_render.call()
	)
	var mb := Button.new(); mb.text = "满"; mb.custom_minimum_size = Vector2(28, 26); Uw2WorkbenchShell.style_btn(mb, false, true); mb.disabled = free_cap <= 0
	mb.pressed.connect(func() -> void:
		var unit_p := b.wharf_unit_price(kk)
		var target_v := mx_this
		if unit_p > 0:
			var cur_cell_cost := maxi(0, int(vals[kk]) - int(orig_v[kk])) * unit_p
			var other_cost := int(plan["cost"]) - cur_cell_cost
			var avail_cash := maxi(0, b.money - other_cost)
			@warning_ignore("integer_division")
			var max_aff := int(orig_v[kk]) + int(avail_cash / unit_p)
			target_v = mini(mx_this, maxi(int(vals[kk]), max_aff))
		(draft[sl_i] as Array)[kk] = target_v; on_render.call()
	)
	cell.add_child(spn); cell.add_child(mb)
	return cell

static func _render_rename_tab(ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]
	var ab := Uw2WorkbenchShell.make_action_box(10)
	var hrow := HBoxContainer.new(); hrow.add_theme_constant_override("separation", 10)
	var le := LineEdit.new(); le.text = str(state["custom_name"]); le.max_length = 8; le.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var sb := Button.new(); sb.text = "命名"; Uw2WorkbenchShell.style_btn(sb, true)
	sb.pressed.connect(func() -> void:
		var tr := le.text.strip_edges()
		if tr.is_empty(): state["toast_ok"] = false; state["toast"] = b.cap_msg(Uw2MessageId.ASK_NEW_PORT_NAME); on_render.call(); return
		var nn := Uw2TextUtil.single_line(tr)
		for pn in range(Uw2WorldHelpers.TOTAL_PORTS):
			if pn != b.port_id and Uw2TextUtil.clean_text(str(st.port(pn).get("name", ""))) == nn:
				state["toast_ok"] = false; state["toast"] = b.cap_msg(Uw2MessageId.PORT_NAME_ALREADY_USED); on_render.call(); return
		st.port(b.port_id)["name"] = nn; state["custom_name"] = nn
		shell.title_lbl.text = "%s · 码头" % nn; if on_panels.is_valid(): on_panels.call()
		state["toast_ok"] = true; state["toast"] = b.cap_msg(Uw2MessageId.PORT_NAME_ACCEPTED, [nn]); on_render.call()
	)
	hrow.add_child(le); hrow.add_child(sb); ab["box"].add_child(hrow); shell.body_vbox.add_child(ab["panel"])

static func _render_dock_tab(ctx: Dictionary, fl: Array) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var reset_draft: Callable = ctx["reset_draft"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]

	b.dock_scan()
	var fl_l := []
	for sl_i in fl:
		var sv := Uw2WorldHelpers.hero_or_dock_slot(st, sl_i); var cap_id := int(st.crew_slot(sl_i).get("captain", Uw2Flags.EMPTY_SLOT))
		fl_l.append({"slot": sl_i, "name": Uw2TextUtil.clean_text(str(st.ship(int(sv.get("ship", 0))).get("name", ""))), "cap": Uw2TextUtil.clean_text(str(st.person(cap_id).get("givenName", ""))) if cap_id < Uw2WorldHelpers.TOTAL_PERSONS else "----", "crew": int(sv.get("crew", 0)), "isHero": cap_id == st.hero_id()})
	var dk_l := []
	for i in range(b.docked_count):
		var ds: Variant = b.dock_list[i]
		if ds == null: continue
		var dship := st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, int(ds)).get("ship", 0)))
		dk_l.append({"slot": int(ds), "name": Uw2TextUtil.clean_text(str(dship.get("name", ""))), "maxCrew": int(dship.get("maxCrew", 0))})
	state["sel_fl"] = clampi(int(state["sel_fl"]), 0, maxi(0, fl_l.size() - 1))
	state["sel_dk"] = clampi(int(state["sel_dk"]), 0, maxi(0, dk_l.size() - 1))

	var split := Uw2WorkbenchShell.make_split(0.5)
	var lp := Uw2WorkbenchShell.make_pane("舰队 (%d/10)" % fl_l.size()); var fl_sc := Uw2WorkbenchShell.make_list_scroll()
	for i in range(fl_l.size()):
		var fd: Dictionary = fl_l[i]; var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_fl"]), func() -> void: state["sel_fl"] = idx; on_render.call())
		Uw2WorkbenchShell.fill_row_card_lr(btn, str(fd["name"]), "%s · 水手 %d" % [str(fd["cap"]), int(fd["crew"])])
		fl_sc["list"].add_child(btn)
	lp["root"].add_child(fl_sc["scroll"])

	var rp := Uw2WorkbenchShell.make_pane("船坞 (%d/%d)" % [dk_l.size(), b.dock_capacity]); var dk_sc := Uw2WorkbenchShell.make_list_scroll()
	if dk_l.is_empty(): dk_sc["list"].add_child(Uw2WorkbenchShell.make_empty_box("船坞暂无保管船只"))
	for i in range(dk_l.size()):
		var dd: Dictionary = dk_l[i]; var idx := i
		var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_dk"]), func() -> void: state["sel_dk"] = idx; on_render.call())
		Uw2WorkbenchShell.fill_row_card_lr(btn, str(dd["name"]), "最大水手 %d" % int(dd["maxCrew"]))
		dk_sc["list"].add_child(btn)
	rp["root"].add_child(dk_sc["scroll"])

	var sel_f: Dictionary = fl_l[int(state["sel_fl"])] if not fl_l.is_empty() else {}
	var sel_d: Dictionary = dk_l[int(state["sel_dk"])] if not dk_l.is_empty() else {}
	var finish_dk := func(fs: int, ds: int) -> void:
		for sl_x in [fs, ds]: st.crew_slot(sl_x)["loadTotal"] = b.load_total(sl_x) if b.slot_state(sl_x) == Uw2Flags.ShipSlotFlag["ACTIVE"] else 0
		b.compact_slots(); b.fleet_recalc(); reset_draft.call(); if on_panels.is_valid(): on_panels.call()

	var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 8); arow.alignment = BoxContainer.ALIGNMENT_END
	var kbtn := Button.new(); kbtn.text = "保管"; Uw2WorkbenchShell.style_btn(kbtn)
	kbtn.disabled = sel_f.is_empty() or bool(sel_f["isHero"]) or b.docked_count >= b.dock_capacity
	kbtn.pressed.connect(func() -> void:
		var d_v: Variant = b.dock_list[b.docked_count]; if d_v == null: return
		var d := int(d_v); var fs := int(sel_f["slot"])
		b.swap_slots(fs, d); var mf := st.crew_slot(fs); var md := st.crew_slot(d)
		mf["morale"] = 0; md["morale"] = 0; Uw2WorldHelpers.hero_or_dock_slot(st, fs)["crew"] = 0; Uw2WorldHelpers.hero_or_dock_slot(st, d)["crew"] = 0
		mf["captain"] = Uw2Flags.EMPTY_SLOT; st.person(int(md["captain"]))["role"] = 6; md["captain"] = b.port_id | Uw2Flags.DOCKED_CAPTAIN
		finish_dk.call(fs, d); state["toast_ok"] = true; state["toast"] = b.cap_msg(Uw2MessageId.SHIP_STORED); on_render.call()
	)
	var cands := b.captain_candidates(); var free_fs := Uw2WorldHelpers.find_free_fleet_slot(st)
	var tbtn := Button.new(); tbtn.text = "配备"; Uw2WorkbenchShell.style_btn(tbtn)
	tbtn.disabled = sel_d.is_empty() or free_fs < 0 or cands.is_empty() or b.captain_limit <= b.fleet_ship_count
	tbtn.pressed.connect(func() -> void:
		var cid := int(cands[0]); var ds := int(sel_d["slot"])
		b.swap_slots(free_fs, ds); var mf := st.crew_slot(free_fs); var md := st.crew_slot(ds)
		mf["morale"] = 0; md["morale"] = 0; Uw2WorldHelpers.hero_or_dock_slot(st, free_fs)["crew"] = 0; Uw2WorldHelpers.hero_or_dock_slot(st, ds)["crew"] = 0
		mf["captain"] = cid; st.person(cid)["role"] = 1 if cid == st.hero_id() else 2; md["captain"] = b.port_id | Uw2Flags.DOCKED_CAPTAIN
		finish_dk.call(free_fs, ds); state["toast_ok"] = true; state["toast"] = b.cap_msg(Uw2MessageId.SHIP_MOVED_TO_PORT); on_render.call()
	)
	var sbtn := Button.new(); sbtn.text = "交换"; Uw2WorkbenchShell.style_btn(sbtn, true)
	sbtn.disabled = sel_f.is_empty() or sel_d.is_empty()
	sbtn.pressed.connect(func() -> void:
		var fs := int(sel_f["slot"]); var ds := int(sel_d["slot"])
		var cap_c := int(st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, ds).get("ship", 0))).get("maxCrew", 0))
		b.swap_slots(fs, ds); var mf := st.crew_slot(fs); var md := st.crew_slot(ds)
		mf["morale"] = int(md.get("morale", 0)); md["morale"] = 0
		var sf := Uw2WorldHelpers.hero_or_dock_slot(st, fs); var sd_s := Uw2WorldHelpers.hero_or_dock_slot(st, ds)
		sf["crew"] = mini(int(sd_s.get("crew", 0)), cap_c); sd_s["crew"] = 0
		mf["captain"] = md.get("captain", st.hero_id()); md["captain"] = b.port_id | Uw2Flags.DOCKED_CAPTAIN
		finish_dk.call(fs, ds); state["toast_ok"] = true; state["toast"] = b.cap_msg(Uw2MessageId.SHIP_EXCHANGE_COMPLETE); on_render.call()
	)
	arow.add_child(kbtn); arow.add_child(tbtn); arow.add_child(sbtn); rp["root"].add_child(arow)
	split.add_child(lp["root"]); split.add_child(rp["root"]); shell.body_vbox.add_child(split)
