class_name Uw2FortuneUI
extends RefCounted
## Fortune teller UI

static func run_fortune(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var art_url := b.building_art_url(11)
	var shell := Uw2WorkbenchShell.new("%s · 占卜师" % port_name, "wide", "")
	var money_pill := shell.add_header_pill("")
	var tabs := ["人生运", "事业运", "爱情运", "朋友运"]
	shell.set_banner_visible(false)
	var state := {"sel_crew": 0, "readings": ["", "", "", ""], "notice": b.cap_msg(0x12A)}
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		var crew_ids := Uw2WorldHelpers.party_members(st)
		if int(state["sel_crew"]) >= crew_ids.size():
			state["sel_crew"] = 0
		var is_female := st.hero_id() == 0 if st.is_gaiden else st.hero_id() == 1
		shell.clear_body()
		shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(art_url, state["notice"]))
		var grid := Uw2WorkbenchShell.make_panel_grid()
		for i in tabs.size():
			var idx := i
			var panel := Uw2WorkbenchShell.make_grid_panel(tabs[idx], "50 金币")
			var box: VBoxContainer = panel["box"]
			if idx == 3 and not crew_ids.is_empty():
				var crew_row := HFlowContainer.new()
				crew_row.add_theme_constant_override("h_separation", 6)
				crew_row.add_theme_constant_override("v_separation", 6)
				for j in crew_ids.size():
					var ci := j
					var pv := st.person(int(crew_ids[ci]))
					var given := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
					var family := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
					var name := given + ("·" if not given.is_empty() and not family.is_empty() else "") + family
					var mate := Uw2WorkbenchShell.make_action_button(name, false, true)
					if ci == int(state["sel_crew"]):
						mate.theme_type_variation = &"ActiveCompactButton"
					mate.pressed.connect(func() -> void:
						state["sel_crew"] = ci
						state["readings"][3] = ""
						render_fn[0].call()
					)
					crew_row.add_child(mate)
				box.add_child(crew_row)
			if not str(state["readings"][idx]).is_empty():
				box.add_child(Uw2WorkbenchShell.make_prose_line(state["readings"][idx]))
			var btn := Uw2WorkbenchShell.make_action_button("占卜「%s」" % tabs[idx])
			btn.disabled = (idx == 3 and crew_ids.is_empty()) or (idx == 2 and is_female)
			btn.pressed.connect(func() -> void:
				if b.money < 50:
					state["notice"] = b.cap_msg(0x12C)
				else:
					b.money -= 50
					if on_panels.is_valid():
						on_panels.call()
					state["notice"] = b.cap_msg(0x12D)
					state["readings"][idx] = _reading(b, idx, crew_ids, int(state["sel_crew"]))
				render_fn[0].call()
			)
			Uw2WorkbenchShell.add_action_bar(panel, [btn], true)
			grid.add_child(panel["panel"])
		shell.body_vbox.add_child(grid)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell


static func _reading(b: Uw2BuildingsLogic, tab: int, crew_ids: Array, sel_crew: int) -> String:
	var st := b.st
	var title_fame := [500, 2000, 4500, 8000, 12500, 18000, 24500, 32000, 40000, 54400]
	var h := st.hero_person(); var hd := st.get_hero_data()
	var hstats: Array = h.get("stats", [])
	var luk := int(hstats[7]) if hstats.size() > 7 else 50
	if tab == 0:
		@warning_ignore("integer_division")
		var base_life := b.cap_msg(int(luk / 25) + 0x12E)
		var fh := Uw2GaidenInfo.get_gaiden_fortune_fame_hint(st)
		return "%s\n\n%s" % [base_life, fh] if not fh.is_empty() else base_life
	elif tab == 1:
		var exp_need := func(lv: int) -> int: var m := mini(lv, 18); return m * m * 30
		var n_diff: int = exp_need.call(int(h.get("navLevel", 1))) - int(h.get("navExp", 0))
		var b_diff: int = exp_need.call(int(h.get("battleLevel", 1))) - int(h.get("battleExp", 0))
		var lines := [b.cap_msg(0x221, [n_diff]), b.cap_msg(0x222, [b_diff])]
		if (int(h.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]) != 6:
			var fame := maxi(int(hd.get("tradeFame", 0)), maxi(int(hd.get("pirateFame", 0)), int(hd.get("adventureFame", 0))))
			var rk := int(hd.get("rank", 0))
			if rk >= 0 and rk < title_fame.size() and int(title_fame[rk]) > fame:
				lines.append(b.cap_msg(0x223, [int(title_fame[rk]) - fame]))
			else:
				lines.append(b.cap_msg(0x2F2))
		return "\n".join(lines)
	elif tab == 2:
		var found_bm := {}
		var bms: Array = st.tables().get("barmaids", [])
		for bm_v in bms:
			var bm: Dictionary = bm_v
			var fl := int(bm.get("flags", 0))
			if int(bm.get("port", -1)) == b.port_id and (fl & Uw2Flags.BarmaidFlag["IN_SHOP"]) != 0 and (fl & Uw2Flags.BarmaidFlag["SPECIAL"]) == 0:
				found_bm = bm; break
		if found_bm.is_empty(): return b.cap_msg(0x149)
		elif int(found_bm.get("affection", 0)) >= 80: return b.cap_msg(0x146, [str(found_bm.get("name", ""))])
		else: return b.cap_msg(0x147 if int(found_bm.get("affection", 0)) >= 50 else 0x148)
	elif not crew_ids.is_empty():
		var pv := st.person(int(crew_ids[sel_crew]))
		var ps: Array = pv.get("stats", [])
		var pluk := int(ps[7]) if ps.size() > 7 else 50
		@warning_ignore("integer_division")
		var m1 := 0x4E + int(pluk / 25)
		@warning_ignore("integer_division")
		var m2 := 0x319 + int(int(pv.get("loyalty", 0)) / 25)
		return "%s\n%s" % [b.cap_msg(m1), b.cap_msg(m2)]
	return ""
