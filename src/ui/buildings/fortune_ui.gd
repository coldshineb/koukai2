class_name Uw2FortuneUI
extends RefCounted
## Fortune teller UI

static func run_fortune(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 占卜师" % port_name, "wide", b.building_art_url(11))
	var money_pill := shell.add_header_pill("")
	var tabs := ["人生运", "事业运", "爱情运", "朋友运"]
	var title_fame := [500, 2000, 4500, 8000, 12500, 18000, 24500, 32000, 40000, 54400]
	var state := {"tab": 0, "sel_crew": 0, "reading": "", "notice": b.cap_msg(0x12A)}

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["notice"]), true)
		var crew_ids := Uw2WorldHelpers.party_members(st)
		if int(state["sel_crew"]) >= crew_ids.size(): state["sel_crew"] = 0
		var is_female := st.hero_id() == 0 if st.is_gaiden else st.hero_id() == 1
		var tab := int(state["tab"])
		var specs := []
		for i in range(tabs.size()):
			var idx := i
			specs.append({
				"label": tabs[i], "active": tab == i,
				"disabled": (i == 3 and crew_ids.is_empty()) or (i == 2 and is_female),
				"on_click": func() -> void: state["tab"] = idx; state["reading"] = ""; render_fn[0].call(),
			})
		shell.set_tabs(specs)
		shell.clear_body()

		var ab := Uw2WorkbenchShell.make_action_box(12)
		var box: VBoxContainer = ab["box"]
		if tab == 3 and not crew_ids.is_empty():
			var crow := HFlowContainer.new(); crow.add_theme_constant_override("h_separation", 8); crow.add_theme_constant_override("v_separation", 6)
			for i in range(crew_ids.size()):
				var pid := int(crew_ids[i]); var pv := st.person(pid)
				var idx := i
				var gn := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
				var fn := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
				var cb := Button.new(); cb.text = ("%s·%s" % [gn, fn]) if (not gn.is_empty() and not fn.is_empty()) else (gn + fn)
				Uw2WorkbenchShell.style_btn(cb, i == int(state["sel_crew"]), true)
				cb.pressed.connect(func() -> void: state["sel_crew"] = idx; render_fn[0].call())
				crow.add_child(cb)
			box.add_child(crow)

		box.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x12B)))
		var btn := Button.new(); btn.text = "占卜「%s」（50 金币）" % tabs[tab]; btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
		btn.pressed.connect(func() -> void:
			if b.money < 50: state["notice"] = b.cap_msg(0x12C); render_fn[0].call(); return
			b.money = b.money - 50
			if on_panels.is_valid(): on_panels.call()
			state["notice"] = b.cap_msg(0x12D)
			var h := st.hero_person(); var hd := st.get_hero_data()
			var hstats: Array = h.get("stats", [])
			var luk := int(hstats[7]) if hstats.size() > 7 else 50
			if tab == 0:
				@warning_ignore("integer_division")
				var base_life := b.cap_msg(int(luk / 25) + 0x12E)
				var fh := Uw2GaidenInfo.get_gaiden_fortune_fame_hint(st)
				state["reading"] = "%s\n\n%s" % [base_life, fh] if not fh.is_empty() else base_life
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
				state["reading"] = "\n".join(lines)
			elif tab == 2:
				var found_bm := {}
				var bms: Array = st.tables().get("barmaids", [])
				for bm_v in bms:
					var bm: Dictionary = bm_v
					var fl := int(bm.get("flags", 0))
					if int(bm.get("port", -1)) == b.port_id and (fl & Uw2Flags.BarmaidFlag["IN_SHOP"]) != 0 and (fl & Uw2Flags.BarmaidFlag["SPECIAL"]) == 0:
						found_bm = bm; break
				if found_bm.is_empty(): state["reading"] = b.cap_msg(0x149)
				elif int(found_bm.get("affection", 0)) >= 80: state["reading"] = b.cap_msg(0x146, [str(found_bm.get("name", ""))])
				else: state["reading"] = b.cap_msg(0x147 if int(found_bm.get("affection", 0)) >= 50 else 0x148)
			elif not crew_ids.is_empty():
				var pv := st.person(int(crew_ids[int(state["sel_crew"])]))
				var ps: Array = pv.get("stats", [])
				var pluk := int(ps[7]) if ps.size() > 7 else 50
				@warning_ignore("integer_division")
				var m1 := 0x4E + int(pluk / 25)
				@warning_ignore("integer_division")
				var m2 := 0x319 + int(int(pv.get("loyalty", 0)) / 25)
				state["reading"] = "%s\n%s" % [b.cap_msg(m1), b.cap_msg(m2)]
			render_fn[0].call()
		)
		box.add_child(btn)
		if not str(state["reading"]).is_empty():
			box.add_child(Uw2WorkbenchShell.make_speech_box(str(state["reading"])))
		shell.body_vbox.add_child(ab["panel"])

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

