class_name Uw2OfficePalaceUI
extends RefCounted
## Port workbenches 5 (Palace) and 6 (Office).

const OFFICE_JOB_NAMES := ["商品输送", "商品购入", "信件传送", "海盗征剿", "债款催还"]

static func _resolve_job_hint(b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra) -> Dictionary:
	var st := b.st
	var wk := Uw2StoryBusiness.get_work_state(st)
	var dx := 1
	if int(wk["curKind"]) == Uw2Flags.WorkKind["TREASURE_MAP"]:
		var t := int(wk["targetItem"])
		for i in range(Uw2Flags.INV_SLOTS):
			var v: Variant = st.inventory(i)
			if v != null and (int(v) == t - 10 or int(v) == t): dx = 0; break
	if dx == 0 or int(wk["curKind"]) != Uw2Flags.WorkKind["TREASURE_MAP"]:
		return {"text": b.cap_msg(0x253), "officeMap": false}
	var tp := int(wk["targetPort"])
	if tp == 0xFF:
		tp = b.rng.random(42)
		Uw2StoryBusiness.set_common_progress(st, "contractOriginPort", tp)
	var item_name := str(st.get_item(int(wk["targetItem"])).get("name", ""))
	if tp == b.port_id:
		var hf := int(st.hero_person().get("fleet", 0))
		var who := int(wk["targetPerson"]) & 0xFF
		var valid := who < Uw2WorldHelpers.TOTAL_PERSONS
		if valid:
			var cp := st.person(who)
			var joined := hf != Uw2Flags.PersonFleet["NONE"] and int(cp.get("fleet", 0)) == hf
			var sp: Variant = cp.get("stayPort", null)
			if (int(cp.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) == 0 or joined or ((sp == null or int(sp) >= Uw2WorldHelpers.NORMAL_PORTS) and int(cp.get("fleet", 0)) >= Uw2WorldHelpers.TOTAL_FLEETS):
				valid = false
		if not valid:
			var far := b.rng.random(int(wk["randRange"]) + 1) != 0
			var pref: Array[int] = []; var alt: Array[int] = []
			for id in range(79, 120):
				var p := st.person(id)
				var sp: Variant = p.get("stayPort", null)
				if sp == null or int(sp) >= Uw2WorldHelpers.NORMAL_PORTS or (int(p.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) == 0: continue
				if hf != Uw2Flags.PersonFleet["NONE"] and int(p.get("fleet", 0)) == hf: continue
				if (int(sp) >= 42) == far: pref.append(id)
				else: alt.append(id)
			var pool := pref if not pref.is_empty() else alt
			if pool.is_empty():
				Uw2StoryBusiness.set_common_progress(st, "contractDestination", Uw2Flags.EMPTY_SLOT)
				return {"text": "能提供线索的航海士都不在港。事务所留有一份地图，可按原价购买。", "officeMap": true}
			who = pool[b.rng.random(pool.size())]
			Uw2StoryBusiness.set_common_progress(st, "contractDestination", who)
		var p := st.person(who)
		return {"text": "%s\n%s" % [b.cap_msg(0x254, [item_name, str(p.get("givenName", "")), str(p.get("familyName", ""))]), b.cap_msg(0x255)], "officeMap": false}
	var port := st.port(tp)
	var pos_msg := "%s%s%s" % [b.cap_msg(Uw2MessageId.PORT_LOCATION_PREFIX, [str(port.get("name", ""))]), ex.lat_long_text(int(port.get("x", 0)), int(port.get("y", 0))), b.cap_msg(Uw2MessageId.PORT_LOCATION_SUFFIX)]
	return {"text": "%s\n%s" % [b.cap_msg(0x256, [item_name, str(port.get("name", ""))]), pos_msg], "officeMap": false}

static func run_office(parent: Control, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, on_panels: Callable, on_action: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 事务所" % port_name, "wide", b.building_art_url(6))
	var money_pill := shell.add_header_pill("")
	var tabs := ["工作介绍", "各国情报"]
	var nation_names := []
	for i in range(6):
		nation_names.append(Uw2TextUtil.clean_text(b.nation_name(i)).replace(" ", ""))
	var nation_lines := func(sel: int) -> Dictionary:
		var c := st.country(sel)
		var rival := int(c.get("rival", 6))
		var rtxt := b.cap_msg(0x58, [b.nation_name(sel), b.nation_name(rival)]) if rival < 7 else b.cap_msg(0x355, [b.nation_name(sel)])
		var ptxt := b.cap_msg(0x59, [str(st.port(int(c.get("keyPort", 0))).get("name", ""))])
		return {"rival": rtxt, "port": ptxt}

	var init_greet := b.cap_msg(0x55)
	var state := {"tab": 0, "sel_nation": 0, "paid_nation": -1, "notice": init_greet, "cached_hint": {}}
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["notice"]), true)
		var tab := int(state["tab"])
		var specs := []
		for i in range(tabs.size()):
			var idx := i
			specs.append({"label": tabs[i], "active": tab == i, "on_click": func() -> void:
				state["tab"] = idx
				if idx == 1:
					if int(state["paid_nation"]) == int(state["sel_nation"]):
						var nl: Dictionary = nation_lines.call(int(state["sel_nation"]))
						state["notice"] = "%s\n%s" % [str(nl["rival"]), str(nl["port"])]
					else: state["notice"] = b.cap_msg(0xA2)
				else: state["notice"] = init_greet
				render_fn[0].call()
			})
		shell.set_tabs(specs)
		shell.clear_body()

		var split := Uw2WorkbenchShell.make_split(0.42)
		if tab == 0:
			var lp := Uw2WorkbenchShell.make_pane("委托列表", 0.42)
			var rp := Uw2WorkbenchShell.make_pane("委托状态", 0.58)
			var wk := Uw2StoryBusiness.get_work_state(st)
			var chap := int(st.get_global("commonChap", 0))
			var locked := chap != 0 or (bool(wk["commissionFameEligible"]) and bool(wk["royalRequestPending"]))
			var ll := Uw2WorkbenchShell.make_list_scroll()
			var offered: Array = wk["offered"]
			for i in range(3):
				var k := int(offered[i]["kind"]) if i < offered.size() else 0
				var idx := i
				var btn := Uw2WorkbenchShell.make_row_card(false, func() -> void: on_action.call({"type": "office_job", "idx": idx}); shell.close())
				btn.text = OFFICE_JOB_NAMES[k] if k < OFFICE_JOB_NAMES.size() else OFFICE_JOB_NAMES[0]
				btn.disabled = locked
				ll["list"].add_child(btn)
			lp["root"].add_child(ll["scroll"])

			var ab := Uw2WorkbenchShell.make_action_box(10)
			var status_txt := "—"
			var office_map := false
			if chap != 0:
				if int(wk["curKind"]) < 6:
					var tp := int(wk["targetPort"])
					status_txt = b.cap_msg(0x3A3) if tp == b.port_id else b.cap_msg(0x152, [str(st.port(tp).get("name", ""))])
				else:
					if (state["cached_hint"] as Dictionary).is_empty():
						state["cached_hint"] = _resolve_job_hint(b, ex)
					var hint: Dictionary = state["cached_hint"]
					status_txt = str(hint["text"])
					office_map = bool(hint["officeMap"])
			elif bool(wk["commissionFameEligible"]) and bool(wk["royalRequestPending"]):
				status_txt = b.cap_msg(Uw2MessageId.KING_MANUEL + (int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"])) + b.cap_msg(Uw2MessageId.SOMEONE_SEEKING_HERO)
			ab["box"].add_child(Uw2WorkbenchShell.make_speech_box(status_txt))
			if office_map:
				var mbtn := Button.new(); mbtn.text = "购买藏宝图（1,000 金）"; Uw2WorkbenchShell.style_btn(mbtn, true)
				mbtn.pressed.connect(func() -> void: on_action.call({"type": "office_map"}); shell.close())
				ab["box"].add_child(mbtn)
			rp["root"].add_child(ab["panel"])
			split.add_child(lp["root"]); split.add_child(rp["root"])
		else:
			var sel := int(state["sel_nation"])
			var lp := Uw2WorkbenchShell.make_pane("国家列表", 0.40)
			var ll := Uw2WorkbenchShell.make_list_scroll()
			for i in range(6):
				var idx := i
				var btn := Uw2WorkbenchShell.make_row_card(i == sel, func() -> void:
					state["sel_nation"] = idx
					if int(state["paid_nation"]) == idx:
						var nl: Dictionary = nation_lines.call(idx); state["notice"] = "%s\n%s" % [str(nl["rival"]), str(nl["port"])]
					else: state["notice"] = b.cap_msg(0xA2)
					render_fn[0].call()
				)
				btn.text = str(nation_names[i]); ll["list"].add_child(btn)
			lp["root"].add_child(ll["scroll"])

			var rp := Uw2WorkbenchShell.make_pane("%s · 各国情报" % str(nation_names[sel]), 0.60)
			var ab := Uw2WorkbenchShell.make_action_box(10)
			if int(state["paid_nation"]) != sel:
				var p_lbl := Label.new()
				p_lbl.text = b.cap_msg(0x56).replace("\n", " ")
				p_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				p_lbl.add_theme_font_size_override("font_size", 14)
				p_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
				ab["box"].add_child(p_lbl)
				var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 8); arow.alignment = BoxContainer.ALIGNMENT_END
				var nbtn := Button.new(); nbtn.text = "否"; Uw2WorkbenchShell.style_btn(nbtn)
				nbtn.pressed.connect(func() -> void: state["notice"] = b.cap_msg(0x57); render_fn[0].call())
				var ybtn := Button.new(); ybtn.text = "是"; Uw2WorkbenchShell.style_btn(ybtn, true)
				ybtn.pressed.connect(func() -> void:
					if b.money < 100: state["notice"] = b.cap_msg(0xA3); render_fn[0].call(); return
					b.money = b.money - 100; state["paid_nation"] = sel
					if on_panels.is_valid(): on_panels.call()
					var nl: Dictionary = nation_lines.call(sel); state["notice"] = "%s\n%s" % [str(nl["rival"]), str(nl["port"])]; render_fn[0].call()
				)
				arow.add_child(nbtn); arow.add_child(ybtn); ab["box"].add_child(arow)
			else:
				var c := st.country(sel); var cs_arr: Array = st.get_hero_data().get("countryStanding", [])
				var standing := int(cs_arr[sel]) if sel < cs_arr.size() else 100
				var contrib := 100 - standing
				var nl: Dictionary = nation_lines.call(sel)
				var top_g := GridContainer.new()
				top_g.columns = 2
				top_g.add_theme_constant_override("h_separation", 8)
				top_g.add_theme_constant_override("v_separation", 6)
				var p_rt := RichTextLabel.new(); p_rt.bbcode_enabled = true; p_rt.fit_content = true; p_rt.scroll_active = false
				p_rt.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				p_rt.add_theme_font_override("normal_font", Uw2Theme.build_font(false)); p_rt.add_theme_font_override("bold_font", Uw2Theme.build_font(true))
				p_rt.add_theme_font_size_override("normal_font_size", 13); p_rt.add_theme_font_size_override("bold_font_size", 13)
				p_rt.add_theme_color_override("default_color", Uw2Theme.INK_DARK)
				p_rt.text = "国力收益：[b]%d[/b]" % int(c.get("power", 0))
				var c_rt := RichTextLabel.new(); c_rt.bbcode_enabled = true; c_rt.fit_content = true; c_rt.scroll_active = false
				c_rt.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				c_rt.add_theme_font_override("normal_font", Uw2Theme.build_font(false)); c_rt.add_theme_font_override("bold_font", Uw2Theme.build_font(true))
				c_rt.add_theme_font_size_override("normal_font_size", 13); c_rt.add_theme_font_size_override("bold_font_size", 13)
				c_rt.add_theme_color_override("default_color", Uw2Theme.INK_DARK)
				c_rt.text = "贡献度：[b][color=%s]%s%d[/color][/b]" % ["#b83d3d" if standing < 100 else "#247544", "-" if standing < 100 else "", absi(contrib)]
				top_g.add_child(p_rt); top_g.add_child(c_rt)
				ab["box"].add_child(top_g)
				var intel_l := Label.new()
				intel_l.text = "%s %s" % [str(nl["rival"]).replace("\n", " "), str(nl["port"]).replace("\n", " ")]
				intel_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				intel_l.add_theme_font_size_override("font_size", 13)
				intel_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
				ab["box"].add_child(intel_l)
				var rel_col := VBoxContainer.new(); rel_col.add_theme_constant_override("separation", 6)
				for i in range(6):
					if i == sel: continue
					var rel := int((c.get("relations", []) as Array)[i]) if i < (c.get("relations", []) as Array).size() else 30
					var diff := 30 - rel
					var tr := int((c.get("treaties", []) as Array)[i]) if i < (c.get("treaties", []) as Array).size() else 0
					var tgs: Array[String] = []
					if (tr & Uw2Flags.TreatyFlag["ALLY"]) != 0: tgs.append("同盟")
					if (tr & Uw2Flags.TreatyFlag["BLOCKADE"]) != 0: tgs.append("封锁")
					var rcard := PanelContainer.new()
					rcard.theme_type_variation = &"SubCard"
					var rh := HBoxContainer.new(); rh.add_theme_constant_override("separation", 12); rh.alignment = BoxContainer.ALIGNMENT_CENTER
					var n1 := Label.new(); n1.text = str(nation_names[i]); n1.custom_minimum_size = Vector2(96, 0)
					n1.add_theme_font_override("font", Uw2Theme.build_font(true)); n1.add_theme_font_size_override("font_size", 13)
					var n2 := Label.new(); n2.text = "友好度 %s%d" % ["-" if rel < 30 else "", absi(diff)]; n2.size_flags_horizontal = Control.SIZE_EXPAND_FILL
					n2.add_theme_font_size_override("font_size", 13); n2.add_theme_color_override("font_color", Uw2Theme.DANGER_RED if rel < 30 else Uw2Theme.SUCCESS_GREEN)
					var n3 := Label.new(); n3.text = " · ".join(tgs) if not tgs.is_empty() else "—"
					n3.add_theme_font_override("font", Uw2Theme.build_font(true)); n3.add_theme_font_size_override("font_size", 12)
					n3.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
					rh.add_child(n1); rh.add_child(n2); rh.add_child(n3); rcard.add_child(rh)
					rel_col.add_child(rcard)
				ab["box"].add_child(rel_col)
			rp["root"].add_child(ab["panel"])
			split.add_child(lp["root"]); split.add_child(rp["root"])
		shell.body_vbox.add_child(split)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func run_palace(parent: Control, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, on_panels: Callable, on_action: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var nation := ex.palace_nation()
	var king := st.noble(nation + 10)
	var shell := Uw2WorkbenchShell.new("%s · 王宫" % port_name, "wide", b.building_art_url(5))
	var money_pill := shell.add_header_pill("")
	var tabs := ["晋见国王", "势力状况", "许可与归化", "王室援助"]
	var region_names := []
	for i in range(8): region_names.append(b.cap_msg(0x1D1 + i))
	var hd := st.get_hero_data(); var t := int(hd.get("rank", 0))
	var titles := Uw2NameCatalog.OTTOMAN_TITLES if st.hero_id() == 5 else Uw2NameCatalog.TITLES
	var init_greet := (b.cap_msg(0x1BC, [str(st.hero_person().get("familyName", "")), str(titles[t]) if t < titles.size() else ""]) if t != 0 else b.cap_msg(0x240)).replace("\n", "")
	var state := {"tab": 0, "sel_region": 0, "perm_confirm": "", "aid_naming": false, "aid_name": "", "notice": init_greet}

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["notice"]), true)
		var tab := int(state["tab"])
		var same := ex.palace_same(7)
		var chap := int(st.get_global("commonChap", 0))
		var wk := Uw2StoryBusiness.get_work_state(st)
		var can_nat := not (same or (chap != 0 and chap != Uw2Flags.EMPTY_SLOT and int(wk["curKind"]) >= 6) or bool(wk["royalRequestPending"]) or bool(wk["royalAudienceStarted"]))
		var specs := []
		for i in range(tabs.size()):
			var idx := i
			specs.append({"label": tabs[i], "active": tab == i, "disabled": i == 3 and not same, "on_click": func() -> void:
				state["tab"] = idx; state["perm_confirm"] = ""; state["aid_naming"] = false; render_fn[0].call()
			})
		shell.set_tabs(specs)
		shell.clear_body()

		var split := Uw2WorkbenchShell.make_split(0.45)
		var lp: Dictionary
		if tab == 1:
			lp = Uw2WorkbenchShell.make_pane("海域地区", 0.45)
			var ll := Uw2WorkbenchShell.make_list_scroll()
			for i in range(region_names.size()):
				var idx := i
				var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_region"]), func() -> void: state["sel_region"] = idx; render_fn[0].call())
				btn.text = str(region_names[i]); ll["list"].add_child(btn)
			lp["root"].add_child(ll["scroll"])
		else:
			lp = Uw2WorkbenchShell.make_pane("王室觐见", 0.45)
			var card := Uw2WorkbenchShell.make_action_box(10)
			var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 12); head.alignment = BoxContainer.ALIGNMENT_CENTER
			var kurl := b.art.portrait_url(int(king.get("portrait", 0)) & Uw2Flags.Portrait["ID_MASK"])
			if not kurl.is_empty():
				var tex := Uw2Assets.load_texture(kurl)
				if tex != null:
					var kf := Uw2Theme.make_framed_image(tex, Vector2(70, 86), 6, 2)
					head.add_child(kf["frame"])
			var pcnt := 0
			for q in range(100):
				if (int(st.port(q).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]) == nation: pcnt += 1
			var cs_arr: Array = hd.get("countryStanding", [])
			var st_val := int(cs_arr[nation]) if nation < cs_arr.size() else 100
			var title_s := str(titles[int(hd.get("rank", 0))]) if int(hd.get("rank", 0)) != 0 else "平民"
			var kv := VBoxContainer.new(); kv.add_theme_constant_override("separation", 4); kv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var knl := Label.new(); knl.text = Uw2TextUtil.clean_text(str(king.get("name", ""))); knl.add_theme_font_override("font", Uw2Theme.build_font(true)); knl.add_theme_font_size_override("font_size", 17)
			var m1 := Label.new(); m1.text = "当前爵位：%s · 贡献度：%d" % [title_s, st_val - 100]; m1.add_theme_font_size_override("font_size", 13); m1.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			var m2 := Label.new(); m2.text = "本国同盟港：%d 座" % pcnt; m2.add_theme_font_size_override("font_size", 13); m2.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			kv.add_child(knl); kv.add_child(m1); kv.add_child(m2); head.add_child(kv)
			card["box"].add_child(head)
			card["box"].add_child(Uw2WorkbenchShell.make_speech_box(str(state["notice"])))
			lp["root"].add_child(card["panel"])

		var rp_title := "觐见事项" if tab == 0 else (("%s · 本国同盟港" % str(region_names[int(state["sel_region"])])) if tab == 1 else ("许可与国籍" if tab == 2 else "王室援助"))
		var rp := Uw2WorkbenchShell.make_pane(rp_title, 0.55)
		var ab := Uw2WorkbenchShell.make_action_box(10)
		var box: VBoxContainer = ab["box"]
		if tab == 0:
			var b1 := Button.new(); b1.text = "晋见国王"; b1.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(b1, true)
			b1.pressed.connect(func() -> void: on_action.call({"type": "palace_audience"}); shell.close())
			var b2 := Button.new(); b2.text = "势力状况"; b2.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(b2)
			b2.pressed.connect(func() -> void: state["tab"] = 1; render_fn[0].call())
			box.add_child(b1); box.add_child(b2)
		elif tab == 1:
			(ab["panel"] as PanelContainer).size_flags_vertical = Control.SIZE_EXPAND_FILL
			box.size_flags_vertical = Control.SIZE_EXPAND_FILL
			var ev := ex.palace_eval_region(int(state["sel_region"]))
			var sum_box := Uw2WorkbenchShell.make_speech_box(str(ev["summary"]).replace("\n", " "))
			box.add_child(sum_box)
			var ev_ports: Array = ev["ports"]
			if not ev_ports.is_empty():
				var ll := Uw2WorkbenchShell.make_list_scroll()
				(ll["scroll"] as ScrollContainer).custom_minimum_size.y = 180
				for p_v in ev_ports:
					var pd: Dictionary = p_v
					var pr_card := PanelContainer.new()
					pr_card.theme_type_variation = &"SubCardWide"
					var prh := HBoxContainer.new(); prh.add_theme_constant_override("separation", 10); prh.alignment = BoxContainer.ALIGNMENT_BEGIN
					var pn_l := Label.new(); pn_l.text = str(pd["name"]); pn_l.custom_minimum_size = Vector2(96, 0); pn_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_LEFT
					pn_l.add_theme_font_override("font", Uw2Theme.build_font(true)); pn_l.add_theme_font_size_override("font_size", 14)
					var pi_l := Label.new(); pi_l.text = "占有 %d%% · 工业 %d · 商业 %d" % [int(pd["inf"]), int(pd["ind"]), int(pd["com"])]
					pi_l.add_theme_font_size_override("font_size", 13); pi_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
					prh.add_child(pn_l); prh.add_child(pi_l); pr_card.add_child(prh)
					ll["list"].add_child(pr_card)
				box.add_child(ll["scroll"])
		elif tab == 2:
			var lom := Uw2WorkbenchShell.make_row_card(false, func() -> void:
				state["perm_confirm"] = ""
				var target := nation + 0x1D; var slot := ex.palace_inv_slot(target)
				if slot == -1: state["notice"] = b.cap_msg(0x360); render_fn[0].call(); return
				if slot == -2: state["notice"] = b.cap_msg(0x361); render_fn[0].call(); return
				var pf := int(hd.get("pirateFame", 0))
				if pf < 1000: state["notice"] = b.cap_msg(0x363); render_fn[0].call(); return
				if pf < int(hd.get("tradeFame", 0)) or pf < int(hd.get("adventureFame", 0)): state["notice"] = b.cap_msg(0x364); render_fn[0].call(); return
				st.set_inventory(slot, target); state["notice"] = b.cap_msg(0x367); render_fn[0].call()
			)
			lom.disabled = not ex.palace_same()
			lom.text = "私掠许可证"
			var tf_target := Uw2Flags.ItemId["TAX_FREE_FIRST"] + nation
			var rank_v := int(hd.get("rank", 0))
			var tf_cost_w := (11 - rank_v) if not ex.palace_same() else ((7 - rank_v) if rank_v < 6 else 0)
			var tfb := Uw2WorkbenchShell.make_row_card(str(state["perm_confirm"]) == "taxFree", func() -> void:
				state["perm_confirm"] = ""
				var slot := ex.palace_inv_slot(tf_target)
				if slot == -1: state["notice"] = b.cap_msg(0x368); render_fn[0].call(); return
				if slot == -2: state["notice"] = b.cap_msg(0x361); render_fn[0].call(); return
				state["perm_confirm"] = "taxFree"
				var parts := [b.cap_msg(0x369)]
				if int(b.rt.get("month", 1)) % 6 < 3: parts.append(b.cap_msg(0x36A))
				parts.append(b.cap_msg(0x36D, [tf_cost_w]) if tf_cost_w > 0 else b.cap_msg(0x36B))
				state["notice"] = "\n".join(parts); render_fn[0].call()
			)
			tfb.text = "免税证"
			var natb := Uw2WorkbenchShell.make_row_card(str(state["perm_confirm"]) == "naturalize", func() -> void:
				state["perm_confirm"] = "naturalize"
				state["notice"] = b.cap_msg(0x1CA, [str(st.hero_person().get("familyName", ""))]); render_fn[0].call()
			)
			natb.disabled = not can_nat
			natb.text = "申请国籍"
			box.add_child(lom); box.add_child(tfb); box.add_child(natb)
			if not str(state["perm_confirm"]).is_empty():
				var cbox := Uw2WorkbenchShell.make_action_box(8)
				var crow := HBoxContainer.new(); crow.add_theme_constant_override("separation", 8); crow.alignment = BoxContainer.ALIGNMENT_END
				var nob := Button.new(); nob.text = "否"; Uw2WorkbenchShell.style_btn(nob)
				nob.pressed.connect(func() -> void:
					var k := str(state["perm_confirm"]); state["perm_confirm"] = ""
					state["notice"] = b.cap_msg(0x1CB) if k == "naturalize" else init_greet; render_fn[0].call()
				)
				var yesb := Button.new(); yesb.text = "是"; Uw2WorkbenchShell.style_btn(yesb, true)
				yesb.pressed.connect(func() -> void:
					var k := str(state["perm_confirm"]); state["perm_confirm"] = ""
					if k == "taxFree":
						var slot := ex.palace_inv_slot(tf_target)
						if slot == -1: state["notice"] = b.cap_msg(0x368); render_fn[0].call(); return
						if slot == -2: state["notice"] = b.cap_msg(0x361); render_fn[0].call(); return
						if tf_cost_w > 0:
							@warning_ignore("integer_division")
							if int(b.money / 10000) < tf_cost_w: state["notice"] = b.cap_msg(0x36E); render_fn[0].call(); return
							b.money = b.money - tf_cost_w * 10000
						st.set_inventory(slot, tf_target)
						if on_panels.is_valid(): on_panels.call()
						state["notice"] = b.cap_msg(0x367); render_fn[0].call(); return
					var hp := st.hero_person(); var old_nat := int(hp.get("face", 0)) & 7; var new_nat := nation
					hp["face"] = (int(hp.get("face", 0)) & ~Uw2Flags.PersonFace["NATION_MASK"]) | new_nat
					st.fleet(int(hp.get("fleet", 0)))["homePort"] = b.port_id
					var ctr := st.country(new_nat)
					if int(ctr.get("rival", 0)) == 7: ctr["rival"] = 6
					ctr["aidMoneyK"] = 0; ctr["aidExtra"] = 0; ctr["aidShipType"] = Uw2Flags.EMPTY_SLOT; ctr["aidShipCount"] = 0
					var cs_arr: Array = hd.get("countryStanding", [])
					if old_nat < cs_arr.size() and int(cs_arr[old_nat]) >= 30: cs_arr[old_nat] = int(cs_arr[old_nat]) - 30
					if new_nat < cs_arr.size(): cs_arr[new_nat] = clampi(int(cs_arr[new_nat]) + 10, 100, 200)
					if on_panels.is_valid(): on_panels.call()
					state["notice"] = b.cap_msg(0x1CC); render_fn[0].call()
				)
				crow.add_child(nob); crow.add_child(yesb); cbox["box"].add_child(crow); box.add_child(cbox["panel"])
		else:
			var ctr := st.country(nation)
			var fb := Uw2WorkbenchShell.make_row_card(false, func() -> void:
				state["aid_naming"] = false
				var amk := int(ctr.get("aidMoneyK", 0))
				if amk == 0: state["notice"] = b.cap_msg(0x1CD); render_fn[0].call(); return
				if b.money + amk * 1000 > Uw2Flags.MAX_CASH: state["notice"] = b.cap_msg(0x212); render_fn[0].call(); return
				b.money = b.money + amk * 1000; ctr["aidMoneyK"] = 0
				if on_panels.is_valid(): on_panels.call()
				state["notice"] = "%s\n%s" % [b.cap_msg(0x1CE, [amk]), b.cap_msg(0x1CF)]; render_fn[0].call()
			)
			fb.text = "资金援助"
			var sb_btn := Uw2WorkbenchShell.make_row_card(false, func() -> void:
				if int(ctr.get("aidShipCount", 0)) == 0: state["notice"] = b.cap_msg(0x1CD); render_fn[0].call(); return
				var free := b.free_slot_list()
				var has_dock := free.any(func(s: int) -> bool: return s >= Uw2Flags.FLEET_SHIPS)
				var has_fl := free.any(func(s: int) -> bool: return s < Uw2Flags.FLEET_SHIPS)
				if not has_dock or not has_fl or Uw2WorldHelpers.find_ship_record(st) < 0: state["notice"] = b.cap_msg(0x213); render_fn[0].call(); return
				if b.captain_candidates().is_empty(): state["notice"] = b.cap_msg(0x214); render_fn[0].call(); return
				var tag := b.port_id | Uw2Flags.DOCKED_CAPTAIN
				for i in range(40):
					if int(st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT)) == tag and b.slot_state(i) == Uw2Flags.ShipSlotFlag["BUILDING"]:
						state["notice"] = b.cap_msg(0x1CD); render_fn[0].call(); return
				var tmpl := st.ship(int(ctr.get("aidShipType", 0)) + 40)
				state["aid_name"] = Uw2TextUtil.clean_text(str(tmpl.get("name", ""))); state["aid_naming"] = true
				state["notice"] = "%s\n%s" % [b.cap_msg(0x1D0, [str(tmpl.get("name", ""))]), b.cap_msg(0x22B)]; render_fn[0].call()
			)
			sb_btn.text = "船舶援助"
			box.add_child(fb); box.add_child(sb_btn)
			if bool(state["aid_naming"]):
				var ast := int(ctr.get("aidShipType", 0)); var tmpl := st.ship(ast + 40)
				var nb_box := Uw2WorkbenchShell.make_action_box(8)
				var hdr_lbl := Label.new()
				hdr_lbl.text = "%s · 命名" % Uw2TextUtil.clean_text(str(tmpl.get("name", "")))
				hdr_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
				hdr_lbl.add_theme_font_size_override("font_size", 14)
				hdr_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
				var le := LineEdit.new(); le.text = str(state["aid_name"]); le.max_length = 14
				le.text_changed.connect(func(nt: String) -> void: state["aid_name"] = nt)
				var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 8); arow.alignment = BoxContainer.ALIGNMENT_END
				var cb2 := Button.new(); cb2.text = "取消"; Uw2WorkbenchShell.style_btn(cb2)
				cb2.pressed.connect(func() -> void: state["aid_naming"] = false; state["notice"] = init_greet; render_fn[0].call())
				var okb := Button.new(); okb.text = "确认"; Uw2WorkbenchShell.style_btn(okb, true)
				okb.pressed.connect(func() -> void:
					var nm := le.text.strip_edges()
					if nm.is_empty(): nm = str(tmpl.get("name", ""))
					var rec := ex.palace_make_ship(ast) if int(ctr.get("aidShipCount", 0)) > 0 else -1
					if rec < 0: state["aid_naming"] = false; state["notice"] = b.cap_msg(0x213); render_fn[0].call(); return
					ctr["aidShipCount"] = int(ctr["aidShipCount"]) - 1
					st.ship(rec)["name"] = nm
					if on_panels.is_valid(): on_panels.call()
					state["aid_naming"] = false; state["notice"] = "%s\n%s" % [b.cap_msg(0x228), b.cap_msg(0x1CF)]; render_fn[0].call()
				)
				arow.add_child(cb2); arow.add_child(okb); nb_box["box"].add_child(hdr_lbl); nb_box["box"].add_child(le); nb_box["box"].add_child(arow); box.add_child(nb_box["panel"])
		rp["root"].add_child(ab["panel"])
		split.add_child(lp["root"]); split.add_child(rp["root"])
		shell.body_vbox.add_child(split)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell
