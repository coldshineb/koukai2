class_name Uw2WharfUI
extends RefCounted
## Wharf workbench UI — 单页合页工作台（补给 + 船坞/补给港命名 + 出航）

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

static func _fill_ship_water_food(st: Uw2GameState, b: Uw2BuildingsLogic, draft: Dictionary, sl_i: int, budget: int) -> int:
	var mx := int(st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, sl_i).get("ship", 0))).get("maxCargo", 0))
	var cur: Array = draft[sl_i]
	var orig := _read_vals(st, sl_i)
	var free := maxi(0, mx - _goods_used(st, sl_i) - (int(cur[0]) + int(cur[1]) + int(cur[2]) + int(cur[3])))
	if free <= 0:
		return budget
	var pf := b.wharf_unit_price(1)
	if int(cur[0]) < int(cur[1]):
		var aw := mini(int(cur[1]) - int(cur[0]), free)
		cur[0] = int(cur[0]) + aw
		free -= aw
	elif int(cur[1]) < int(cur[0]):
		var nf := int(cur[0]) - int(cur[1])
		# Only spend budget for units added above original saved count.
		var free_above := maxi(0, int(orig[1]) - int(cur[1]))
		var paid_need := maxi(0, nf - free_above)
		@warning_ignore("integer_division")
		var aff_paid := int(budget / pf) if pf > 0 else paid_need
		var af := mini(nf, mini(free, free_above + aff_paid))
		var spent := maxi(0, af - free_above) * pf
		cur[1] = int(cur[1]) + af
		free -= af
		budget -= spent
	if free > 0:
		@warning_ignore("integer_division")
		var mps := int(free / 2)
		var free_above := maxi(0, int(orig[1]) - int(cur[1]))
		@warning_ignore("integer_division")
		var mpm := (free_above + int(budget / pf)) if pf > 0 else mps
		var prs := mini(mps, mpm)
		if prs > 0:
			var spent := maxi(0, prs - free_above) * pf
			cur[0] = int(cur[0]) + prs
			cur[1] = int(cur[1]) + prs
			free -= prs * 2
			budget -= spent
		if free > 0 and int(cur[0]) <= int(cur[1]):
			cur[0] = int(cur[0]) + 1
	return budget

static func _max_cell_target(st: Uw2GameState, b: Uw2BuildingsLogic, draft: Dictionary, sl_i: int, kk: int) -> int:
	var plan := _eval_draft(st, b, draft)
	var orig_v := _read_vals(st, sl_i)
	var vals: Array = draft.get(sl_i, orig_v)
	var cur_v := int(vals[kk])
	var free_now := 0
	for sd_v in (plan["ships"] as Array):
		var sd: Dictionary = sd_v
		if int(sd["slot"]) == sl_i:
			free_now = int(sd["free"])
			break
	var mx_now := cur_v + free_now
	var unit_p := b.wharf_unit_price(kk)
	if unit_p <= 0:
		return mx_now
	var cur_cell_cost := maxi(0, cur_v - int(orig_v[kk])) * unit_p
	var other_cost := int(plan["cost"]) - cur_cell_cost
	var avail_cash := maxi(0, b.money - other_cost)
	@warning_ignore("integer_division")
	var max_aff := int(orig_v[kk]) + int(avail_cash / unit_p)
	return mini(mx_now, maxi(cur_v, max_aff))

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
	var shell := Uw2WorkbenchShell.new("%s · 码头" % port_name, "wide", "")
	shell.set_banner_visible(false)
	var days_pill := shell.add_header_pill("")
	var money_pill := shell.add_header_pill("")

	var draft := {}
	var reset_draft := func() -> void:
		draft.clear()
		for sl_i in b.fleet_slots(): draft[sl_i] = _read_vals(st, sl_i)
	reset_draft.call()

	var state := {"toast": "", "toast_ok": true, "sel_fl": 0, "sel_dk": 0, "custom_name": port_name, "pad_slot": -1, "pad_k": 0}
	var cost_pill := Uw2WorkbenchShell.make_pill("")
	shell.footer_right.add_child(cost_pill)
	var confirm_btn := Button.new(); confirm_btn.text = "已同步"; Uw2WorkbenchShell.style_btn(confirm_btn)
	var depart_btn := Button.new(); depart_btn.text = "出航"; Uw2WorkbenchShell.style_btn(depart_btn, true)
	shell.footer_right.add_child(confirm_btn); shell.footer_right.add_child(depart_btn)

	var render_fn := [Callable()]
	var supply_ui := {"ships": [], "rst_btn": null, "pad_lbl": null, "pad_btns": []}
	shell.bind_cleanup(render_fn)
	var sync_chrome := func(plan: Dictionary, fl: Array) -> void:
		Uw2WorkbenchShell.set_header_pill(days_pill, "%d 天" % int(plan["days"]), "ok" if (int(plan["days"]) > 0 and not bool(plan["noDriver"])) else "err")
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["toast"]), bool(state["toast_ok"]))
		confirm_btn.visible = not fl.is_empty()
		confirm_btn.disabled = (not bool(plan["dirty"])) or int(plan["cost"]) > b.money
		cost_pill.visible = bool(plan["dirty"]) and int(plan["cost"]) > 0
		(cost_pill.get_child(0) as Label).text = "-%s 金币" % Uw2WorkbenchShell.fmt_num(int(plan["cost"]))
		confirm_btn.text = "确认补给" if bool(plan["dirty"]) else "已同步"
		depart_btn.disabled = fl.is_empty()
	var sync_pad_ui := func(ships: Array) -> void:
		var lbl_v: Variant = supply_ui.get("pad_lbl", null)
		if not (lbl_v is Label) or not is_instance_valid(lbl_v):
			return
		var sel_slot := int(state["pad_slot"])
		var sel_k := clampi(int(state["pad_k"]), 0, 3)
		var sel_sd: Dictionary = {}
		for sd_v in ships:
			var sd_d: Dictionary = sd_v
			if int(sd_d["slot"]) == sel_slot:
				sel_sd = sd_d
				break
		if sel_sd.is_empty() and not ships.is_empty():
			sel_sd = ships[0]
			sel_slot = int(sel_sd["slot"])
			state["pad_slot"] = sel_slot
		var names := ["水", "粮食", "物资", "炮弹"]
		if sel_sd.is_empty():
			(lbl_v as Label).text = ""
			return
		var cur_v := int((sel_sd["vals"] as Array)[sel_k])
		var mx_v := _max_cell_target(st, b, draft, sel_slot, sel_k)
		(lbl_v as Label).text = "%s · %s  %d" % [str(sel_sd["name"]), names[sel_k], cur_v]
		for pb_v in (supply_ui["pad_btns"] as Array):
			var pb: Button = pb_v
			if not is_instance_valid(pb): continue
			var mode := str(pb.get_meta("pad_mode", ""))
			if mode == "zero":
				pb.disabled = cur_v <= 0
			elif mode == "max":
				pb.disabled = cur_v >= mx_v
			else:
				var delta := int(pb.get_meta("pad_delta", 0))
				pb.disabled = (cur_v <= 0) if delta < 0 else (cur_v >= mx_v)

	var sync_supply := func() -> void:
		var plan := _eval_draft(st, b, draft)
		var fl: Array = plan["fleet"]
		var ships: Array = plan["ships"]
		sync_chrome.call(plan, fl)
		var rst_b: Variant = supply_ui.get("rst_btn", null)
		if rst_b is Button and is_instance_valid(rst_b):
			(rst_b as Button).disabled = not bool(plan["dirty"])
		var rows_ui: Array = supply_ui.get("ships", [])
		for ri in range(mini(ships.size(), rows_ui.size())):
			var sd: Dictionary = ships[ri]
			var rui: Dictionary = rows_ui[ri]
			var free_cap := int(sd["free"])
			var vals: Array = sd["vals"]
			var load_ratio := float(sd["used"]) / float(maxi(1, int(sd["max"])))
			var load_tone := "err" if free_cap == 0 else ("gold" if load_ratio >= 0.85 else "")
			var pill_n: PanelContainer = rui["load_pill"]
			if is_instance_valid(pill_n):
				Uw2WorkbenchShell.set_pill(pill_n, "%d/%d" % [int(sd["used"]), int(sd["max"])], load_tone)
			var sf_b: Variant = rui.get("ship_fill_btn", null)
			if sf_b is Button and is_instance_valid(sf_b):
				(sf_b as Button).disabled = free_cap <= 0
			for c_ui_v in (rui["cells"] as Array):
				var c_ui: Dictionary = c_ui_v
				var kk := int(c_ui["kk"])
				var fld: LineEdit = c_ui["field"]
				var mb: Button = c_ui["mb"]
				if is_instance_valid(fld) and fld.has_meta("set_num_max"):
					(fld.get_meta("set_num_max") as Callable).call(int(vals[kk]) + free_cap)
				if is_instance_valid(mb):
					mb.disabled = free_cap <= 0
		sync_pad_ui.call(ships)
	var ctx := {"st": st, "b": b, "cmd": cmd, "shell": shell, "draft": draft, "state": state, "reset_draft": reset_draft, "on_panels": on_panels, "render_ref": render_fn, "supply_ui": supply_ui, "sync_supply": sync_supply, "sync_pad_ui": sync_pad_ui}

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
		var show_dock := (not is_supply) and b.is_capital()
		sync_chrome.call(plan, fl)

		shell.clear_body()
		shell.body_vbox.add_theme_constant_override("separation", 12)
		(supply_ui["ships"] as Array).clear()
		(supply_ui["pad_btns"] as Array).clear()
		supply_ui["rst_btn"] = null
		supply_ui["pad_lbl"] = null

		# 1. 补给分区
		_mount_supply_panel(ctx, plan, fl, ships)

		# 2. 补给港命名 或 首都船坞分区（同页下方，免切换标签）
		if is_supply:
			_mount_rename_panel(ctx)
		elif show_dock:
			_mount_dock_panel(ctx, fl)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func _mount_supply_panel(ctx: Dictionary, plan: Dictionary, fl: Array, ships: Array) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var draft: Dictionary = ctx["draft"]
	var state: Dictionary = ctx["state"]
	var reset_draft: Callable = ctx["reset_draft"]
	var on_render: Callable = ctx["render_ref"][0]

	var head_acts: Control = null
	if not fl.is_empty():
		var hbox := HBoxContainer.new(); hbox.add_theme_constant_override("separation", 6)
		var full_btn := Button.new(); full_btn.text = "全补给"; Uw2WorkbenchShell.style_btn(full_btn, true, true)
		full_btn.pressed.connect(func() -> void:
			var budget := maxi(0, b.money)
			reset_draft.call()
			for sl_i in b.fleet_slots():
				budget = _fill_ship_water_food(st, b, draft, sl_i, budget)
			state["toast_ok"] = true; state["toast"] = ""; on_render.call()
		)
		var rst_btn := Button.new(); rst_btn.text = "重置"; Uw2WorkbenchShell.style_btn(rst_btn, false, true); rst_btn.disabled = not bool(plan["dirty"])
		rst_btn.pressed.connect(func() -> void: reset_draft.call(); state["toast"] = ""; on_render.call())
		(ctx["supply_ui"] as Dictionary)["rst_btn"] = rst_btn
		hbox.add_child(full_btn); hbox.add_child(rst_btn)
		head_acts = hbox

	var tp := Uw2WorkbenchShell.make_titled_panel("补给 (%d 艘)" % ships.size(), head_acts, true, 6)
	var box: VBoxContainer = tp["box"]
	if fl.is_empty():
		box.add_child(Uw2WorkbenchShell.make_empty_box("舰队暂无船只"))
		shell.body_vbox.add_child(tp["panel"])
		return

	var compact_wh := Uw2WorkbenchShell.is_compact_viewport(shell)
	var columns := [{"label": "舰船 / 载重"}]
	var names := ["水", "粮食", "物资", "炮弹"]
	for k in range(4):
		var p := b.wharf_unit_price(k)
		columns.append({"label": names[k] + (" (%d)" % p if p > 0 else ""), "align": "center"})
	var sync_supply: Callable = ctx["sync_supply"]
	var sync_pad_ui: Callable = ctx["sync_pad_ui"]
	var table := Uw2WorkbenchShell.make_data_table(columns, [1.25 if compact_wh else 1.6, 1, 1, 1, 1])
	box.add_child(table["root"])
	for sd in ships:
		var vals: Array = sd["vals"]
		var sl_i := int(sd["slot"])
		var orig_v := _read_vals(st, sl_i)
		var ship_info := HBoxContainer.new()
		ship_info.custom_minimum_size.x = 128 if compact_wh else 230
		ship_info.add_theme_constant_override("separation", 4 if compact_wh else 8)
		var slot := Uw2WorldHelpers.hero_or_dock_slot(st, sl_i)
		var ship := st.ship(int(slot.get("ship", 0)))
		if b.art != null and not compact_wh:
			var tex := b.art.get_texture(b.art.ship_url(int(ship.get("type", 0))))
			if tex != null:
				var thumb := Uw2Theme.make_framed_image(tex, Vector2(34, 26), 2, 1)
				thumb["frame"].size_flags_vertical = Control.SIZE_SHRINK_CENTER
				ship_info.add_child(thumb["frame"])
		var iv := VBoxContainer.new()
		iv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		iv.add_theme_constant_override("separation", 2)
		ship_info.add_child(iv)
		var sh_head := HBoxContainer.new(); sh_head.add_theme_constant_override("separation", 4 if compact_wh else 6); sh_head.alignment = BoxContainer.ALIGNMENT_CENTER
		var s_nm := Uw2Theme.make_label(str(sd["name"]), 12 if compact_wh else 13, true, Uw2Theme.INK_DARK); s_nm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		s_nm.clip_text = true
		var load_ratio := float(sd["used"]) / float(maxi(1, int(sd["max"])))
		var load_tone := "err" if int(sd["free"]) == 0 else ("gold" if load_ratio >= 0.85 else "")
		var load_pill := Uw2WorkbenchShell.make_pill("%d/%d" % [int(sd["used"]), int(sd["max"])], load_tone)
		var ship_fill_btn := Button.new()
		ship_fill_btn.text = "补满"
		ship_fill_btn.theme_type_variation = &"SupplyStep"
		ship_fill_btn.custom_minimum_size = Vector2(38, 20) if compact_wh else Vector2(40, 22)
		ship_fill_btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		ship_fill_btn.disabled = int(sd["free"]) <= 0
		ship_fill_btn.pressed.connect(func() -> void:
			var cur_plan := _eval_draft(st, b, draft)
			var orig_s := _read_vals(st, sl_i)
			var vals_s: Array = draft.get(sl_i, orig_s)
			var ship_cost := 0
			for kk_c in range(4):
				ship_cost += maxi(0, int(vals_s[kk_c]) - int(orig_s[kk_c])) * b.wharf_unit_price(kk_c)
			var avail := maxi(0, b.money - (int(cur_plan["cost"]) - ship_cost))
			_fill_ship_water_food(st, b, draft, sl_i, avail)
			state["toast_ok"] = true; state["toast"] = ""; on_render.call()
		)
		if compact_wh:
			sh_head.add_child(s_nm)
			iv.add_child(sh_head)
			var sh_sub := HBoxContainer.new(); sh_sub.add_theme_constant_override("separation", 4); sh_sub.alignment = BoxContainer.ALIGNMENT_CENTER
			sh_sub.add_child(load_pill); sh_sub.add_child(ship_fill_btn)
			iv.add_child(sh_sub)
		else:
			sh_head.add_child(s_nm); sh_head.add_child(load_pill); sh_head.add_child(ship_fill_btn)
			iv.add_child(sh_head)
		var cell_refs: Array = []
		var cells := [ship_info]
		for k in range(4):
			var c_info := _make_supply_cell(st, b, draft, state, sl_i, k, vals, int(sd["free"]), on_render, sync_supply, sync_pad_ui, compact_wh)
			cells.append(c_info["node"])
			cell_refs.append({"kk": k, "field": c_info["field"], "mb": c_info["mb"]})
		((ctx["supply_ui"] as Dictionary)["ships"] as Array).append({"slot": sl_i, "load_pill": load_pill, "ship_fill_btn": ship_fill_btn, "cells": cell_refs})
		table["add_row"].call(cells)
	if b.is_capital() and ships.size() > 4:
		var body: VBoxContainer = table["body"]
		var host := body.get_parent()
		var scroll := ScrollContainer.new()
		scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		scroll.custom_minimum_size.y = 220
		host.add_child(scroll)
		body.reparent(scroll, false)

	var pad_card := PanelContainer.new()
	pad_card.theme_type_variation = &"SubCardSoft"
	var pad_row := HBoxContainer.new()
	pad_row.add_theme_constant_override("separation", 6 if compact_wh else 8)
	pad_row.alignment = BoxContainer.ALIGNMENT_CENTER
	var pad_lbl := Uw2Theme.make_label("", 12 if compact_wh else 13, true, Uw2Theme.INK_DARK)
	pad_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pad_lbl.clip_text = true
	(ctx["supply_ui"] as Dictionary)["pad_lbl"] = pad_lbl
	pad_row.add_child(pad_lbl)
	var apply_pad := func(mode: String, delta: int) -> void:
		var sel_slot := int(state["pad_slot"])
		var sel_k := clampi(int(state["pad_k"]), 0, 3)
		if not draft.has(sel_slot):
			return
		var orig_v := _read_vals(st, sel_slot)
		var cur_v := int((draft[sel_slot] as Array)[sel_k])
		var mx_v := _max_cell_target(st, b, draft, sel_slot, sel_k)
		var next_v := cur_v
		if mode == "zero":
			next_v = 0
		elif mode == "max":
			next_v = mx_v
		else:
			var hi := maxi(cur_v, mx_v) if delta > 0 else maxi(0, int(orig_v[sel_k]) if mx_v < cur_v else mx_v)
			next_v = clampi(cur_v + delta, 0, hi)
		if next_v == cur_v:
			return
		(draft[sel_slot] as Array)[sel_k] = next_v
		var rows_ui: Array = (ctx["supply_ui"] as Dictionary)["ships"]
		for rui_v in rows_ui:
			var rui: Dictionary = rui_v
			if int(rui["slot"]) != sel_slot: continue
			for c_ui_v in (rui["cells"] as Array):
				var c_ui: Dictionary = c_ui_v
				if int(c_ui["kk"]) == sel_k:
					var fld: LineEdit = c_ui["field"]
					if is_instance_valid(fld) and fld.has_meta("set_num_val"):
						(fld.get_meta("set_num_val") as Callable).call(next_v)
					break
			break
		sync_supply.call()
	var pad_specs := [
		["归零", "zero", 0],
		["-50", "delta", -50],
		["-10", "delta", -10],
		["-1", "delta", -1],
		["+1", "delta", 1],
		["+10", "delta", 10],
		["+50", "delta", 50],
		["满", "max", 0],
	]
	for spec in pad_specs:
		var pb := Button.new()
		pb.text = str(spec[0])
		pb.theme_type_variation = &"SupplyStep"
		pb.custom_minimum_size = Vector2(36 if compact_wh else 44, 24 if compact_wh else 26)
		pb.set_meta("pad_mode", str(spec[1]))
		pb.set_meta("pad_delta", int(spec[2]))
		var m_s := str(spec[1])
		var d_i := int(spec[2])
		pb.pressed.connect(func() -> void: apply_pad.call(m_s, d_i))
		pad_row.add_child(pb)
		((ctx["supply_ui"] as Dictionary)["pad_btns"] as Array).append(pb)
	pad_card.add_child(pad_row)
	box.add_child(pad_card)
	sync_pad_ui.call(ships)
	shell.body_vbox.add_child(tp["panel"])

static func _make_supply_cell(st: Uw2GameState, b: Uw2BuildingsLogic, draft: Dictionary, state: Dictionary, sl_i: int, kk: int, vals: Array, free_cap: int, on_render: Callable, sync_supply: Callable, sync_pad_ui: Callable, compact := false) -> Dictionary:
	var cell := HBoxContainer.new(); cell.size_flags_horizontal = Control.SIZE_EXPAND_FILL; cell.alignment = BoxContainer.ALIGNMENT_CENTER; cell.add_theme_constant_override("separation", 2 if compact else 3)
	var mx_this := int(vals[kk]) + free_cap
	var on_edit := func(nv: int) -> void:
		if draft.has(sl_i) and int(draft[sl_i][kk]) != nv:
			draft[sl_i][kk] = nv
			sync_supply.call()
	var field := Uw2WorkbenchShell.make_num_input(int(vals[kk]), 0, mx_this, on_edit, true, true)
	if compact:
		field.custom_minimum_size = Vector2(44, 24)
		field.add_theme_font_size_override("font_size", 12)
	field.focus_entered.connect(func() -> void:
		state["pad_slot"] = sl_i
		state["pad_k"] = kk
		sync_pad_ui.call(_eval_draft(st, b, draft)["ships"])
	)
	var mb := Button.new()
	mb.text = "满"
	mb.custom_minimum_size = Vector2(24, 22) if compact else Vector2(28, 24)
	mb.theme_type_variation = &"SupplyStep"
	mb.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	mb.disabled = free_cap <= 0
	mb.pressed.connect(func() -> void:
		state["pad_slot"] = sl_i
		state["pad_k"] = kk
		# Re-evaluate live draft after any pending LineEdit focus_exited commit.
		var target_v := _max_cell_target(st, b, draft, sl_i, kk)
		(draft[sl_i] as Array)[kk] = target_v
		on_render.call()
	)
	cell.add_child(field); cell.add_child(mb)
	return {"node": cell, "field": field, "mb": mb}

static func _mount_rename_panel(ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var b: Uw2BuildingsLogic = ctx["b"]
	var shell: Uw2WorkbenchShell = ctx["shell"]
	var state: Dictionary = ctx["state"]
	var on_panels: Callable = ctx["on_panels"]
	var on_render: Callable = ctx["render_ref"][0]
	var label := str(Uw2MenuItems.get_menu(Uw2Flags.MenuId["SUPPLY_PORT"])[2]).replace(" ", "")
	var tp := Uw2WorkbenchShell.make_titled_panel(label, null, true, 0, true)
	var le := LineEdit.new(); le.text = str(state["custom_name"]); le.max_length = 8; le.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	le.text_changed.connect(func(value: String) -> void: state["custom_name"] = value)
	var sb := Uw2WorkbenchShell.make_action_button(label)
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
	Uw2WorkbenchShell.add_action_bar(tp, [le, sb])
	shell.body_vbox.add_child(tp["panel"])

static func _mount_dock_panel(ctx: Dictionary, fl: Array) -> void:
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

	var tp := Uw2WorkbenchShell.make_titled_panel("船坞 (%d/%d)" % [dk_l.size(), b.dock_capacity], "舰队 %d/10" % fl_l.size(), true, 0, false, true)
	var dbox: VBoxContainer = tp["box"]

	var split := GridContainer.new()
	Uw2WorkbenchShell.adapt_grid(split)
	split.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	split.size_flags_vertical = Control.SIZE_EXPAND_FILL
	split.add_theme_constant_override("h_separation", 10)
	split.add_theme_constant_override("v_separation", 10)
	for is_fleet in [true, false]:
		var frame := PanelContainer.new()
		frame.theme_type_variation = &"DockColumn"
		frame.size_flags_vertical = Control.SIZE_EXPAND_FILL
		frame.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var column := VBoxContainer.new()
		column.add_theme_constant_override("separation", 0)
		var title := "舰队 (%d/10)" % fl_l.size() if is_fleet else "船坞 (%d/%d)" % [dk_l.size(), b.dock_capacity]
		column.add_child(Uw2WorkbenchShell.make_list_subhdr([title]))
		var rows := Uw2WorkbenchShell.make_list_scroll()
		rows["scroll"].custom_minimum_size.y = 48
		column.add_child(rows["scroll"])
		frame.add_child(column)
		split.add_child(frame)
		var ships: Array = fl_l if is_fleet else dk_l
		var key := "sel_fl" if is_fleet else "sel_dk"
		if not is_fleet and ships.is_empty():
			rows["list"].add_child(Uw2WorkbenchShell.make_empty_box("船坞暂无保管船只"))
		for i in range(ships.size()):
			var data: Dictionary = ships[i]
			var slot := Uw2WorldHelpers.hero_or_dock_slot(st, int(data["slot"]))
			var ship := st.ship(int(slot.get("ship", 0)))
			var right := "%s  水手 %d" % [str(data["cap"]), int(data["crew"])] if is_fleet else "最大水手 %d" % int(data["maxCrew"])
			var idx := i
			var pick := func() -> void:
				state[key] = idx
				on_render.call()
			rows["list"].add_child(Uw2WorkbenchShell.make_ship_list_row(b.art, int(ship.get("type", 0)), str(data["name"]), bool(data.get("isHero", false)), "", right, i == int(state[key]), pick, -1, Uw2Theme.INK_MUTED))
	dbox.add_child(split)

	var sel_f: Dictionary = fl_l[int(state["sel_fl"])] if not fl_l.is_empty() else {}
	var sel_d: Dictionary = dk_l[int(state["sel_dk"])] if not dk_l.is_empty() else {}
	var finish_dk := func(fs: int, ds: int) -> void:
		for sl_x in [fs, ds]: st.crew_slot(sl_x)["loadTotal"] = b.load_total(sl_x) if b.slot_state(sl_x) == Uw2Flags.ShipSlotFlag["ACTIVE"] else 0
		b.compact_slots(); b.fleet_recalc(); reset_draft.call(); if on_panels.is_valid(): on_panels.call()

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
	Uw2WorkbenchShell.add_action_bar(tp, [kbtn, tbtn, sbtn], true)
	shell.body_vbox.add_child(tp["panel"])
