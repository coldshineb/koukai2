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
	var art_url := b.building_art_url(6)
	var shell := Uw2WorkbenchShell.new("%s · 事务所" % port_name, "wide", "")
	shell.set_banner_visible(false)
	var money_pill := shell.add_header_pill("")
	var nation_names := []
	for i in range(6):
		nation_names.append(Uw2TextUtil.clean_text(b.nation_name(i)).replace(" ", ""))
	var nation_report := func(sel: int) -> String:
		var c := st.country(sel)
		var rival := int(c.get("rival", 6))
		var rtxt := b.cap_msg(0x58, [b.nation_name(sel), b.nation_name(rival)]) if rival < 7 else b.cap_msg(0x355, [b.nation_name(sel)])
		var ptxt := b.cap_msg(0x59, [str(st.port(int(c.get("keyPort", 0))).get("name", ""))])
		return "%s\n%s" % [rtxt, ptxt]

	var init_greet := b.cap_msg(0x55)
	var state := {"sel_nation": 0, "paid_nation": -1, "notice": init_greet, "cached_hint": {}}
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast("", true)
		shell.clear_body()

		# 1. 顶部引导卡
		shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(art_url, str(state["notice"])))

		# 2. 双栏合页：左栏 委托介绍 / 右栏 各国情报（顶部 6 国按钮切换）
		var compact_off := Uw2WorkbenchShell.is_compact_viewport(shell)
		var split := Uw2WorkbenchShell.make_split(0.36 if compact_off else 0.42)
		split.size_flags_vertical = Control.SIZE_EXPAND_FILL

		# 左栏：委托介绍
		var job_tp := Uw2WorkbenchShell.make_titled_panel("委托介绍", null, false, 7, true)
		var job_pane: PanelContainer = job_tp["panel"]
		job_pane.size_flags_stretch_ratio = 0.36 if compact_off else 0.42
		var wk := Uw2StoryBusiness.get_work_state(st)
		var chap := int(st.get_global("commonChap", 0))
		var locked := chap != 0 or (bool(wk["commissionFameEligible"]) and bool(wk["royalRequestPending"]))
		if not locked:
			var offered: Array = wk["offered"]
			var ll := Uw2WorkbenchShell.make_list_scroll()
			for i in range(3):
				var k := int(offered[i]["kind"]) if i < offered.size() else 0
				var idx := i
				var j_nm: String = str(OFFICE_JOB_NAMES[k]) if k < OFFICE_JOB_NAMES.size() else str(OFFICE_JOB_NAMES[0])
				var btn := Uw2WorkbenchShell.make_row_card(false, func() -> void: on_action.call({"type": "office_job", "idx": idx}); shell.close())
				Uw2WorkbenchShell.fill_row_card_lr(btn, "%d. %s" % [i + 1, j_nm], "›", Uw2Theme.INK_DARK, Uw2Theme.INK_MUTED, false)
				ll["list"].add_child(btn)
			job_tp["box"].add_child(ll["scroll"])
		else:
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
			else:
				status_txt = b.cap_msg(Uw2MessageId.KING_MANUEL + (int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"])) + b.cap_msg(Uw2MessageId.SOMEONE_SEEKING_HERO)
			job_tp["box"].add_child(Uw2WorkbenchShell.make_speech_box(status_txt))
			if office_map:
				var mrow := HBoxContainer.new(); mrow.alignment = BoxContainer.ALIGNMENT_END; mrow.add_theme_constant_override("separation", 8)
				mrow.add_child(Uw2Theme.make_label("1,000 金币", 13, true, Uw2Theme.SECTION_GOLD))
				var mbtn := Button.new(); mbtn.text = "购买藏宝图"; Uw2WorkbenchShell.style_btn(mbtn, true)
				mbtn.pressed.connect(func() -> void: on_action.call({"type": "office_map"}); shell.close())
				mrow.add_child(mbtn)
				Uw2WorkbenchShell.add_action_bar(job_tp, [mrow])

		# 右栏：各国情报（6 国切换栏 + 购买情报 / 外交明细）
		var sel := int(state["sel_nation"])
		var intel_tp := Uw2WorkbenchShell.make_titled_panel("各国情报", null, false, 7)
		var intel_pane: PanelContainer = intel_tp["panel"]
		intel_pane.size_flags_stretch_ratio = 0.64 if compact_off else 0.58
		var ibox: VBoxContainer = intel_tp["box"]

		var nat_bar := HBoxContainer.new()
		nat_bar.add_theme_constant_override("separation", 0)
		for i in range(6):
			var idx := i
			var nbtn := Button.new()
			nbtn.text = str(nation_names[i])
			nbtn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			nbtn.custom_minimum_size.y = 28 if compact_off else 34
			if compact_off:
				nbtn.add_theme_font_size_override("font_size", 11)
			nbtn.clip_text = true
			nbtn.theme_type_variation = &"OfficeNationActive" if i == sel else &"OfficeNation"
			if int(state["paid_nation"]) == i:
				nbtn.draw.connect(func() -> void: nbtn.draw_circle(Vector2(nbtn.size.x - 7, 7), 3, Uw2Theme.SUCCESS_GREEN))
			nbtn.pressed.connect(func() -> void:
				state["sel_nation"] = idx
				if int(state["paid_nation"]) == idx:
					state["notice"] = nation_report.call(idx)
				else:
					state["notice"] = b.cap_msg(0xA2)
				render_fn[0].call()
			)
			nat_bar.add_child(nbtn)
		intel_tp["outer"].add_child(nat_bar)
		intel_tp["outer"].move_child(nat_bar, 1)

		if int(state["paid_nation"]) != sel:
			var p_lbl := Uw2Theme.make_label(b.cap_msg(0x56).replace("\n", " "), 13, false, Uw2Theme.INK_DARK)
			p_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			ibox.add_child(p_lbl)
			var ybtn := Button.new(); ybtn.text = "购买情报"; Uw2WorkbenchShell.style_btn(ybtn, true)
			ybtn.pressed.connect(func() -> void:
				if b.money < 100: state["notice"] = b.cap_msg(0xA3); render_fn[0].call(); return
				b.money = b.money - 100; state["paid_nation"] = sel
				if on_panels.is_valid(): on_panels.call()
				state["notice"] = nation_report.call(sel)
				render_fn[0].call()
			)
			Uw2WorkbenchShell.add_action_bar(intel_tp, [ybtn])
		else:
			var c := st.country(sel); var cs_arr: Array = st.get_hero_data().get("countryStanding", [])
			var standing := int(cs_arr[sel]) if sel < cs_arr.size() else 100
			var contrib := 100 - standing
			var kpi_g := GridContainer.new(); Uw2WorkbenchShell.adapt_grid(kpi_g); kpi_g.add_theme_constant_override("h_separation", 8)
			kpi_g.add_child(Uw2WorkbenchShell.make_mini_kpi("国力收益", str(int(c.get("power", 0))), Uw2Theme.INK_DARK))
			kpi_g.add_child(Uw2WorkbenchShell.make_mini_kpi("贡献度", "%s%d" % ["-" if standing < 100 else "", absi(contrib)], Uw2Theme.DANGER_RED if standing < 100 else Uw2Theme.SUCCESS_GREEN))
			var rel_tbl := Uw2WorkbenchShell.make_data_table(
				[{"label": "国家"}, {"label": "友好度", "align": "center"}, {"label": "条约", "align": "right"}],
				[1.2, 1.0, 0.9]
			)
			for i in range(6):
				if i == sel: continue
				var rel := int((c.get("relations", []) as Array)[i]) if i < (c.get("relations", []) as Array).size() else 30
				var diff := 30 - rel
				var tr := int((c.get("treaties", []) as Array)[i]) if i < (c.get("treaties", []) as Array).size() else 0
				var tgs: Array[String] = []
				if (tr & Uw2Flags.TreatyFlag["ALLY"]) != 0: tgs.append("同盟")
				if (tr & Uw2Flags.TreatyFlag["BLOCKADE"]) != 0: tgs.append("封锁")
				var nat_cell := HBoxContainer.new()
				nat_cell.add_theme_constant_override("separation", 6)
				nat_cell.alignment = BoxContainer.ALIGNMENT_BEGIN
				var ctex := Uw2UiIcons.nation_crest(i)
				if ctex != null:
					nat_cell.add_child(Uw2UiIcons.make_icon(ctex, 16))
				nat_cell.add_child(Uw2Theme.make_label(str(nation_names[i]), 12, true, Uw2Theme.INK_DARK))
				var rel_l := Uw2Theme.make_label("%s%d" % ["-" if rel < 30 else "", absi(diff)], 12, true, Uw2Theme.DANGER_RED if rel < 30 else Uw2Theme.SUCCESS_GREEN)
				rel_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
				var tr_l := Uw2Theme.make_label(" · ".join(tgs) if not tgs.is_empty() else "—", 12, true, Uw2Theme.SECTION_GOLD if not tgs.is_empty() else Uw2Theme.INK_MUTED)
				tr_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
				rel_tbl["add_row"].call([nat_cell, rel_l, tr_l])
			var rel_sc := Uw2WorkbenchShell.make_list_scroll(6 if compact_off else 8)
			rel_sc["list"].add_child(kpi_g)
			rel_sc["list"].add_child(rel_tbl["root"])
			ibox.add_child(rel_sc["scroll"])

		split.add_child(job_pane); split.add_child(intel_pane)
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
	var shell := Uw2WorkbenchShell.new("%s · 王宫" % port_name, "wide", "")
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
		shell.set_toast("")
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
		shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(b.building_art_url(5), state["notice"]))

		var split := Uw2WorkbenchShell.make_split(0.45)
		var lp_panel: PanelContainer
		if tab == 1:
			var lp := Uw2WorkbenchShell.make_titled_panel("海域地区", null, false, 4, true)
			lp_panel = lp["panel"]
			lp_panel.size_flags_stretch_ratio = 0.45
			var ll := Uw2WorkbenchShell.make_list_scroll()
			for i in range(region_names.size()):
				var idx := i
				var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_region"]), func() -> void: state["sel_region"] = idx; render_fn[0].call())
				btn.text = str(region_names[i]); ll["list"].add_child(btn)
			lp["box"].add_child(ll["scroll"])
		else:
			var lp := Uw2WorkbenchShell.make_titled_panel("王室觐见", null, true, 7)
			lp_panel = lp["panel"]
			lp_panel.size_flags_stretch_ratio = 0.45
			var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 12); head.alignment = BoxContainer.ALIGNMENT_CENTER
			var kurl := b.art.portrait_url(int(king.get("portrait", 0)) & Uw2Flags.Portrait["ID_MASK"])
			if not kurl.is_empty():
				var tex := Uw2Assets.load_texture(kurl)
				if tex != null:
					var kf := Uw2Theme.make_framed_image(tex, Vector2(70, 86), 2, 2)
					head.add_child(kf["frame"])
			var cs_arr: Array = hd.get("countryStanding", [])
			var st_val := int(cs_arr[nation]) if nation < cs_arr.size() else 100
			var title_s := str(titles[int(hd.get("rank", 0))]) if int(hd.get("rank", 0)) != 0 else "平民"
			var kv := VBoxContainer.new()
			kv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			kv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			kv.add_theme_constant_override("separation", 8)
			kv.add_child(Uw2Theme.make_label(Uw2TextUtil.clean_text(str(king.get("name", ""))), 17, true))
			var standing := HBoxContainer.new()
			standing.add_theme_constant_override("separation", 10)
			standing.add_child(Uw2WorkbenchShell.make_mini_kpi("当前爵位", title_s, Uw2Theme.SECTION_GOLD))
			standing.add_child(Uw2WorkbenchShell.make_mini_kpi("贡献度", str(st_val - 100), Uw2Theme.SECTION_GOLD))
			kv.add_child(standing)
			head.add_child(kv)
			lp["box"].add_child(head)
			if tab == 0:
				var situation := Uw2WorkbenchShell.make_action_button("势力状况", false)
				situation.pressed.connect(func() -> void: state["tab"] = 1; render_fn[0].call())
				var audience := Uw2WorkbenchShell.make_action_button("晋见国王")
				audience.pressed.connect(func() -> void: on_action.call({"type": "palace_audience"}); shell.close())
				Uw2WorkbenchShell.add_action_bar(lp, [situation, audience])
				shell.body_vbox.add_child(lp_panel)
				split.free()
				return

		var rp_title := ("%s · 本国同盟港" % str(region_names[int(state["sel_region"])])) if tab == 1 else ("许可与国籍" if tab == 2 else "王室援助")
		var rp := Uw2WorkbenchShell.make_titled_panel(rp_title, null, true, 7 if tab == 1 else 0, tab != 1)
		var rp_panel: PanelContainer = rp["panel"]
		rp_panel.size_flags_stretch_ratio = 0.55
		var box: VBoxContainer = rp["box"]
		if tab == 1:
			var ev := ex.palace_eval_region(int(state["sel_region"]))
			var sum_box := Uw2WorkbenchShell.make_speech_box(str(ev["summary"]).replace("\n", " "))
			box.add_child(sum_box)
			var ev_ports: Array = ev["ports"]
			if not ev_ports.is_empty():
				var ll := Uw2WorkbenchShell.make_list_scroll()
				(ll["scroll"] as ScrollContainer).custom_minimum_size.y = 180
				var ptbl := Uw2WorkbenchShell.make_data_table(
					[{"label": "港口"}, {"label": "占有", "align": "right"}, {"label": "工业", "align": "right"}, {"label": "商业", "align": "right"}],
					[1.4, 0.8, 0.7, 0.7]
				)
				for p_v in ev_ports:
					var pd: Dictionary = p_v
					ptbl["add_row"].call([str(pd["name"]), "%d%%" % int(pd["inf"]), str(int(pd["ind"])), str(int(pd["com"]))])
				ll["list"].add_child(ptbl["root"])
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
				Uw2WorkbenchShell.add_action_bar(rp, [nob, yesb])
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
				var nb_box := Uw2WorkbenchShell.make_titled_panel("%s · 命名" % Uw2TextUtil.clean_text(str(tmpl.get("name", ""))), null, true, 8)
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
				arow.add_child(cb2); arow.add_child(okb); nb_box["box"].add_child(le); nb_box["box"].add_child(arow); box.add_child(nb_box["panel"])
		split.add_child(lp_panel); split.add_child(rp_panel)
		shell.body_vbox.add_child(split)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell
