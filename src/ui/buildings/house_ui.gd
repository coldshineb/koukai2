class_name Uw2HouseUI
extends RefCounted
## House / HQ UI

static func _house_reportable_discs(st: Uw2GameState) -> Array[int]:
	var out: Array[int] = []
	for i in range(Uw2WorldHelpers.MAP_DISCOVERIES):
		var f := int(st.discovery(i).get("flags", 0))
		if (f & Uw2Flags.DiscoveryFlag["FOUND"]) == 0 and (f & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0 and (f & Uw2Flags.DiscoveryFlag["REPORTED"]) == 0:
			out.append(i)
	return out

static func _house_receive_pay(b: Uw2BuildingsLogic, state: Dictionary, amt: int) -> bool:
	if amt > Uw2Flags.MAX_CASH - b.money:
		state["speech"] = "报酬将超过现金上限，请先存款再来报告。"; state["notice"] = state["speech"]; return false
	b.money = b.money + amt; return true

static func _render_house_profile(b: Uw2BuildingsLogic, noble: Dictionary, kind: int) -> Dictionary:
	var compact_hp := Uw2WorkbenchShell.is_compact_global()
	var status_s := ("已签约" if (int(noble.get("flags", 0)) & Uw2Flags.NobleFlag["CONTRACTED"]) != 0 else "未签约") if kind <= 1 else ("炮术指导" if kind == 3 else "测量技术指导")
	var prof_box := Uw2WorkbenchShell.make_titled_panel(Uw2TextUtil.clean_text(str(noble.get("name", ""))), null, true, 5 if compact_hp else 7)
	if compact_hp:
		Uw2WorkbenchShell._set_panel_padding(prof_box["body_pad"], Vector2i(7, 5))
	var prof := HBoxContainer.new(); prof.add_theme_constant_override("separation", 8 if compact_hp else 14); prof.alignment = BoxContainer.ALIGNMENT_CENTER
	var purl := b.art.portrait_url(int(noble.get("portrait", 0)))
	if not purl.is_empty():
		var tex := b.art.get_texture(purl)
		if tex != null:
			var pf := Uw2Theme.make_framed_image(tex, Vector2(40, 50) if compact_hp else Vector2(72, 90), 2, 2)
			prof.add_child(pf["frame"])
	var pm := VBoxContainer.new(); pm.add_theme_constant_override("separation", 2 if compact_hp else 4); pm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var nl := Label.new(); nl.text = Uw2TextUtil.clean_text(str(noble.get("name", ""))); nl.add_theme_font_override("font", Uw2Theme.build_display_font(true)); nl.add_theme_font_size_override("font_size", 14 if compact_hp else 17); nl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var sl := Label.new(); sl.text = status_s
	sl.add_theme_font_size_override("font_size", 12); sl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	pm.add_child(nl); pm.add_child(sl); prof.add_child(pm)
	prof_box["box"].add_child(prof)
	return prof_box

static func _render_house_knowledge_skill(b: Uw2BuildingsLogic, hero: Dictionary, hstats: Array, hskills: int, fee: int, state: Dictionary, rbox: VBoxContainer, sk_label: String, sk_bit: int, min_know: int, on_panels: Callable, refresh: Callable) -> void:
	var cur_k := int(hstats[Uw2Flags.PersonStat.KNOWLEDGE]) if hstats.size() > Uw2Flags.PersonStat.KNOWLEDGE else 0
	var learned := (hskills & sk_bit) != 0
	rbox.add_child(Uw2WorkbenchShell.make_kv_row(Uw2NameCatalog.STATS[Uw2Flags.PersonStat.KNOWLEDGE], "%d / %d" % [cur_k, min_know], Uw2Theme.SUCCESS_GREEN if cur_k >= min_know else Uw2Theme.DANGER_RED))
	rbox.add_child(Uw2WorkbenchShell.make_kv_row("学费", "%s 金币" % Uw2WorkbenchShell.fmt_num(fee), Uw2Theme.SECTION_GOLD))
	var sp_t := str(state["speech"]) if not str(state["speech"]).is_empty() else (b.cap_msg(0x2EF) if learned else b.cap_msg(0x1F7, [fee]))
	rbox.add_child(Uw2WorkbenchShell.make_speech_box(sp_t))
	if not learned:
		var btn := Button.new(); btn.text = "学习%s" % sk_label; btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
		btn.pressed.connect(func() -> void:
			if cur_k < min_know: state["speech"] = b.cap_msg(0x2F0, [Uw2NameCatalog.STATS[Uw2Flags.PersonStat.KNOWLEDGE], min_know]); state["notice"] = state["speech"]; refresh.call(); return
			if b.money < fee: state["speech"] = b.cap_msg(0x1F8); state["notice"] = state["speech"]; refresh.call(); return
			b.money = b.money - fee; hero["skills"] = hskills | sk_bit
			if on_panels.is_valid(): on_panels.call()
			state["speech"] = b.cap_msg(0x1FD); state["notice"] = state["speech"]; refresh.call()
		)
		rbox.add_child(btn)

static func _render_house_patron_tab(b: Uw2BuildingsLogic, noble: Dictionary, hero: Dictionary, hstats: Array, hskills: int, fee: int, tab: int, tab_labels: Array, state: Dictionary, lp: Dictionary, rbox: VBoxContainer, on_panels: Callable, refresh: Callable) -> void:
	var st := b.st
	var is_c := (int(noble.get("flags", 0)) & Uw2Flags.NobleFlag["CONTRACTED"]) != 0
	if tab == 0:
		rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else (b.cap_msg(0x1DE, [str(hero.get("familyName", ""))]) if is_c else "%s %s" % [b.cap_msg(0x1E0, [str(hero.get("familyName", ""))]), b.cap_msg(0x1E1)])))
		if not is_c:
			var btn := Button.new(); btn.text = Uw2TextUtil.clean_text(str(tab_labels[0])); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				for i in range(22 if st.is_gaiden else 20):
					var nb := st.noble(i)
					if int(nb.get("kind", 0)) == 0: nb["flags"] = int(nb.get("flags", 0)) & ~Uw2Flags.NobleFlag["CONTRACTED"]
				noble["flags"] = int(noble.get("flags", 0)) | Uw2Flags.NobleFlag["CONTRACTED"]
				state["speech"] = b.cap_msg(0x1E3); state["notice"] = state["speech"]; refresh.call()
			)
			rbox.add_child(btn)
	elif tab == 1:
		var discs: Array[int] = _house_reportable_discs(st)
		var disc_hdr := Label.new()
		disc_hdr.text = "%s (%d)" % [Uw2TextUtil.clean_text(str(tab_labels[1])), discs.size()]
		disc_hdr.add_theme_font_override("font", Uw2Theme.build_font(true))
		disc_hdr.add_theme_font_size_override("font_size", 13)
		disc_hdr.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
		lp["root"].add_child(disc_hdr)
		if discs.is_empty(): lp["root"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x1E4)))
		else:
			if int(state["sel_disc"]) >= discs.size(): state["sel_disc"] = 0
			var ll := Uw2WorkbenchShell.make_list_scroll()
			for i in range(discs.size()):
				var n := discs[i]; var d := st.discovery(n); var v := int(d.get("importance", 0))
				var pay := (5 - (int(noble.get("flags", 0)) & Uw2Flags.NobleFlag["REWARD_MASK"])) * (4 if v == 100 else 1) * v * 50
				var idx := i
				var btn := Uw2WorkbenchShell.make_row_card(i == int(state["sel_disc"]), func() -> void: state["sel_disc"] = idx; state["speech"] = ""; refresh.call())
				Uw2WorkbenchShell.fill_row_card_lr(btn, Uw2ColonyAssets.colony_entry(st, b.gaiden_assets, n)["name"], "%s 金币" % Uw2WorkbenchShell.fmt_num(pay))
				ll["list"].add_child(btn)
			lp["root"].add_child(ll["scroll"])
		if not is_c: rbox.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x1DD)))
		elif discs.is_empty(): rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else b.cap_msg(0x1E4)))
		else:
			var n := discs[int(state["sel_disc"])]; var d := st.discovery(n); var v := int(d.get("importance", 0))
			var pay := (5 - (int(noble.get("flags", 0)) & Uw2Flags.NobleFlag["REWARD_MASK"])) * (4 if v == 100 else 1) * v * 50
			var dname: String = Uw2ColonyAssets.colony_entry(st, b.gaiden_assets, n)["name"]
			rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else b.cap_msg(0x1E5)))
			rbox.add_child(Uw2WorkbenchShell.make_kv_row("预计报酬", "+%s 金币" % Uw2WorkbenchShell.fmt_num(pay), Uw2Theme.SECTION_GOLD))
			var btn := Button.new(); btn.text = "%s「%s」" % [Uw2TextUtil.clean_text(str(tab_labels[1])), dname]; btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				if not _house_receive_pay(b, state, pay): refresh.call(); return
				@warning_ignore("integer_division")
				state["speech"] = b.cap_msg(0x1E6 + int(v / 25), [dname, pay]); state["notice"] = state["speech"]
				var hd := st.get_hero_data(); var adv := int(hd.get("adventureFame", 0))
				hd["adventureFame"] = adv + mini(Uw2Flags.MAX_FAME - adv, (15 if v == 100 else 8) * v)
				d["flags"] = int(d.get("flags", 0)) | Uw2Flags.DiscoveryFlag["REPORTED"]
				if on_panels.is_valid(): on_panels.call()
				refresh.call()
			)
			rbox.add_child(btn)
	elif tab == 2:
		rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else (b.cap_msg(0x1DE, [str(hero.get("familyName", ""))]) if is_c else b.cap_msg(0x1DD))))
		if is_c:
			var btn := Button.new(); btn.text = Uw2TextUtil.clean_text(str(tab_labels[2])); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				var dirs := Uw2MenuItems.get_menu(Uw2Flags.MenuId["COORDINATE_DIRECTIONS"])
				var target_d := {}
				for i in range(Uw2WorldHelpers.MAP_DISCOVERIES):
					var dc := st.discovery(i)
					if (int(dc.get("flags", 0)) & (Uw2Flags.DiscoveryFlag["FOUND"] | Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"])) == 0: target_d = dc; break
				if target_d.is_empty(): state["speech"] = b.cap_msg(0x1EB); state["notice"] = state["speech"]; refresh.call(); return
				var luk := int(hstats[7]) if hstats.size() > 7 else 50
				var ew := 0; var lon := 0; var ns := 2; var lat := 0
				if b.rng.random(80) > luk:
					var roll := b.rng.random(72); ew = 1 if roll >= 36 else 0; lon = absi(roll - 36) * 5
					var r := b.rng.random(27); ns = 2 if r >= 10 else 3; lat = absi(r - 10) * 5
				else:
					var loff := (int(target_d.get("x", 0)) + (Uw2PortRules.SEA_WORLD_W - Uw2PortRules.GREENWICH_X)) % Uw2PortRules.SEA_WORLD_W
					if loff > int(Uw2PortRules.SEA_WORLD_W / 2): ew = 1; loff = Uw2PortRules.SEA_WORLD_W - loff
					@warning_ignore("integer_division")
					lon = int(int(loff / 6) / 5) * 5
					var vv := Uw2PortRules.EQUATOR_Y - int(target_d.get("y", 0))
					ns = 2 if vv >= 0 else 3
					@warning_ignore("integer_division")
					lat = int(int((absi(vv) << 3) / 0x39) / 5) * 5
				state["speech"] = b.cap_msg(0x1EC, [str(dirs[ew]), lon, str(dirs[ns]), lat]); state["notice"] = state["speech"]; refresh.call()
			)
			rbox.add_child(btn)
	elif tab == 3:
		_render_house_knowledge_skill(b, hero, hstats, hskills, fee, state, rbox, "交涉", Uw2Flags.SkillFlag["NEGOTIATE"], 80, on_panels, refresh)

static func _render_house_cartographer_tab(shell: Uw2WorkbenchShell, b: Uw2BuildingsLogic, noble: Dictionary, hero: Dictionary, hstats: Array, hskills: int, fee: int, tab: int, tab_labels: Array, state: Dictionary, lp: Dictionary, rbox: VBoxContainer, on_panels: Callable, on_action: Callable, refresh: Callable) -> void:
	var st := b.st
	var is_c := (int(noble.get("flags", 0)) & Uw2Flags.NobleFlag["CONTRACTED"]) != 0
	var unrep := Uw2StoryBusiness.get_explore_unrep(st)
	var tot_exp := Uw2StoryBusiness.get_explore_total(st)
	lp["root"].add_child(Uw2WorkbenchShell.make_kv_row("地图制作技能", "已习得" if (hskills & Uw2Flags.SkillFlag["CARTOGRAPHY"]) != 0 else "未习得"))
	lp["root"].add_child(Uw2WorkbenchShell.make_kv_row("未报告探索格数", str(unrep)))
	lp["root"].add_child(Uw2WorkbenchShell.make_kv_row("累计探索格数", "%d / 3300" % tot_exp))

	if tab == 0:
		rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else (b.cap_msg(0x1EE, [str(hero.get("familyName", ""))]) if is_c else b.cap_msg(0x1EF))))
		if not is_c:
			var btn := Button.new(); btn.text = Uw2TextUtil.clean_text(str(tab_labels[0])); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				if (hskills & Uw2Flags.SkillFlag["CARTOGRAPHY"]) == 0: state["speech"] = b.cap_msg(0x1F0); state["notice"] = state["speech"]; refresh.call(); return
				for i in range(22 if st.is_gaiden else 20):
					var nb := st.noble(i)
					if int(nb.get("kind", 0)) == 1: nb["flags"] = int(nb.get("flags", 0)) & ~Uw2Flags.NobleFlag["CONTRACTED"]
				noble["flags"] = int(noble.get("flags", 0)) | Uw2Flags.NobleFlag["CONTRACTED"]
				st.runtime()["exploration"]["unreported"] = 0
				state["speech"] = b.cap_msg(0x1F4); state["notice"] = state["speech"]; refresh.call()
			)
			rbox.add_child(btn)
	elif tab == 1:
		var nav_idxs := [Uw2Flags.PersonStat.NAVIGATION, Uw2Flags.PersonStat.KNOWLEDGE, Uw2Flags.PersonStat.INTUITION]
		var names := Uw2MenuItems.get_menu(Uw2Flags.MenuId["SURVEY_SKILL_LABELS"])
		for i in range(3):
			var cur_s := int(hstats[nav_idxs[i]]) if hstats.size() > nav_idxs[i] else 0
			rbox.add_child(Uw2WorkbenchShell.make_kv_row(Uw2TextUtil.clean_text(str(names[i])), "%d / 75" % cur_s, Uw2Theme.SUCCESS_GREEN if cur_s >= 75 else Uw2Theme.DANGER_RED))
		rbox.add_child(Uw2WorkbenchShell.make_kv_row("学费", "%s 金币" % Uw2WorkbenchShell.fmt_num(fee), Uw2Theme.SECTION_GOLD))
		rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else b.cap_msg(0x1F5)))
		if (hskills & Uw2Flags.SkillFlag["CARTOGRAPHY"]) == 0:
			var btn := Button.new(); btn.text = Uw2TextUtil.clean_text(str(tab_labels[1])); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				for i in range(3):
					var cur_s := int(hstats[nav_idxs[i]]) if hstats.size() > nav_idxs[i] else 0
					if cur_s < 75: state["speech"] = b.cap_msg(0x1F6, [str(names[i])]); state["notice"] = state["speech"]; refresh.call(); return
				if b.money < fee: state["speech"] = b.cap_msg(0x1F8); state["notice"] = state["speech"]; refresh.call(); return
				b.money = b.money - fee; hero["skills"] = hskills | Uw2Flags.SkillFlag["CARTOGRAPHY"]
				if on_panels.is_valid(): on_panels.call()
				state["speech"] = b.cap_msg(0x1F7, [fee]); state["notice"] = state["speech"]; refresh.call()
			)
			rbox.add_child(btn)
	elif tab == 2:
		var pay := (5 - (int(noble.get("flags", 0)) & Uw2Flags.NobleFlag["REWARD_MASK"])) * unrep * 20
		rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else (b.cap_msg(0x1FC, [pay]) if unrep > 0 else b.cap_msg(0x1FA))))
		if is_c and not bool(state["reported_geo"]) and unrep > 0:
			var btn := Button.new(); btn.text = Uw2TextUtil.clean_text(str(tab_labels[2])); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				if bool(state["reported_geo"]) or not _house_receive_pay(b, state, pay): refresh.call(); return
				state["reported_geo"] = true
				var hd := st.get_hero_data(); var adv := int(hd.get("adventureFame", 0))
				hd["adventureFame"] = adv + mini(Uw2Flags.MAX_FAME - adv, 5 * unrep)
				st.runtime()["exploration"]["unreported"] = 0
				if on_panels.is_valid(): on_panels.call()
				if tot_exp >= 3300:
					Uw2WorldHelpers.reveal_entire_world_map(st)
					on_action.call({"type": "world_map_story", "text": b.cap_msg(0x1FB)}); shell.close(); return
				state["speech"] = "%s %s" % [b.cap_msg(0x1FC, [pay]), b.cap_msg(0x1FD)]; state["notice"] = state["speech"]; refresh.call()
			)
			rbox.add_child(btn)
	elif tab == 3:
		var map_id := -1
		var max_map := Uw2Flags.treasure_map_last(st.is_gaiden)
		for i in range(Uw2Flags.INV_SLOTS):
			var v: Variant = st.inventory(i)
			if v != null and int(v) >= Uw2Flags.ItemId["TREASURE_MAP_FIRST"] and int(v) <= max_map:
				map_id = int(v); break
		rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else (b.cap_msg(0x311) if map_id >= 0 else b.cap_msg(0x1FA))))
		if map_id >= 0:
			rbox.add_child(Uw2WorkbenchShell.make_kv_row("鉴宝费用", "20,000 金币", Uw2Theme.SECTION_GOLD))
			var btn := Button.new(); btn.text = Uw2TextUtil.clean_text(str(tab_labels[3])); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void:
				if b.money < 20000: state["speech"] = b.cap_msg(0xEF); state["notice"] = state["speech"]; refresh.call(); return
				var d := st.discovery(int(st.get_item(map_id).get("power", 0)))
				var loff := (int(d.get("x", 0)) + (Uw2PortRules.SEA_WORLD_W - Uw2PortRules.GREENWICH_X)) % Uw2PortRules.SEA_WORLD_W
				var lat_off := Uw2PortRules.EQUATOR_Y - int(d.get("y", 0)); var ew := 0x80
				if loff > int(Uw2PortRules.SEA_WORLD_W / 2): ew = 0x81; loff = Uw2PortRules.SEA_WORLD_W - loff
				var ns := 0x7E if lat_off >= 0 else 0x7F
				@warning_ignore("integer_division")
				lat_off = int((absi(lat_off) << 3) / 0x39)
				@warning_ignore("integer_division")
				loff = (int(int(loff / 6) / 5) + b.rng.random(2)) * 5
				@warning_ignore("integer_division")
				lat_off = (int(lat_off / 5) + b.rng.random(2)) * 5
				b.money = b.money - 20000
				if on_panels.is_valid(): on_panels.call()
				state["speech"] = "%s%s%s%s" % [b.cap_msg(Uw2MessageId.TREASURE_MAP_LOCATION_PREFIX), b.cap_msg(ns, [lat_off]), b.cap_msg(ew, [loff]), b.cap_msg(Uw2MessageId.TREASURE_MAP_LOCATION_SUFFIX)]
				state["notice"] = state["speech"]; refresh.call()
			)
			rbox.add_child(btn)
	elif tab == 4:
		_render_house_knowledge_skill(b, hero, hstats, hskills, fee, state, rbox, "会计", Uw2Flags.SkillFlag["ACCOUNTING"], 90, on_panels, refresh)

static func _render_house_master_tab(b: Uw2BuildingsLogic, hero: Dictionary, hstats: Array, hskills: int, fee: int, kind: int, tab_labels: Array, state: Dictionary, lp: Dictionary, rbox: VBoxContainer, on_panels: Callable, refresh: Callable) -> void:
	var is_gun := kind == 3
	var req := [75, 65, 80] if is_gun else [70, 80, 70]
	var s_idxs := [Uw2Flags.PersonStat.LEADERSHIP, Uw2Flags.PersonStat.KNOWLEDGE, Uw2Flags.PersonStat.COURAGE] if is_gun else [Uw2Flags.PersonStat.NAVIGATION, Uw2Flags.PersonStat.KNOWLEDGE, Uw2Flags.PersonStat.INTUITION]
	var bit := Uw2Flags.SkillFlag["GUNNERY"] if is_gun else Uw2Flags.SkillFlag["SURVEY"]
	var learned := (hskills & bit) != 0
	lp["root"].add_child(Uw2WorkbenchShell.make_kv_row("状态", "已习得" if learned else "未习得"))
	for i in range(3):
		var cur_v := int(hstats[s_idxs[i]]) if hstats.size() > s_idxs[i] else 0
		lp["root"].add_child(Uw2WorkbenchShell.make_kv_row(Uw2NameCatalog.STATS[s_idxs[i]], "%d / %d" % [cur_v, req[i]], Uw2Theme.SUCCESS_GREEN if cur_v >= req[i] else Uw2Theme.DANGER_RED))
	lp["root"].add_child(Uw2WorkbenchShell.make_kv_row("学费", "%s 金币" % Uw2WorkbenchShell.fmt_num(fee), Uw2Theme.SECTION_GOLD))

	var m_ask := 0x2E7 if is_gun else 0x2EE; var m_done := 0x2E8 if is_gun else 0x2EF
	var m_lack := 0x2E9 if is_gun else 0x2F0; var m_poor := 0x2EB if is_gun else 0x1F8; var m_bye := 0x2ED if is_gun else 0x2F1
	rbox.add_child(Uw2WorkbenchShell.make_speech_box(str(state["speech"]) if not str(state["speech"]).is_empty() else b.cap_msg(m_done if learned else m_ask)))
	if not learned:
		var btn := Button.new(); btn.text = Uw2TextUtil.clean_text(str(tab_labels[0])); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
		btn.pressed.connect(func() -> void:
			for i in range(3):
				var cur_v := int(hstats[s_idxs[i]]) if hstats.size() > s_idxs[i] else 0
				if cur_v < req[i]: state["speech"] = b.cap_msg(m_lack, [Uw2NameCatalog.STATS[s_idxs[i]], req[i]]); state["notice"] = state["speech"]; refresh.call(); return
			if b.money < fee: state["speech"] = b.cap_msg(m_poor); state["notice"] = state["speech"]; refresh.call(); return
			b.money = b.money - fee; hero["skills"] = hskills | bit
			if on_panels.is_valid(): on_panels.call()
			state["speech"] = b.cap_msg(m_bye); state["notice"] = state["speech"]; refresh.call()
		)
		rbox.add_child(btn)

static func run_house(parent: Control, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, info: Dictionary, on_panels: Callable, on_action: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var noble: Dictionary = info.get("noble", {})
	var hero := st.hero_person()
	var kind := int(noble.get("kind", 0))
	var shell := Uw2WorkbenchShell.new("%s · 住宅" % port_name, "wide", "")
	var money_pill := shell.add_header_pill("")
	var tab_labels: Array = []
	if kind == 0:
		tab_labels = Uw2MenuItems.get_menu(Uw2Flags.MenuId["DISCOVERY_PATRON"]).slice(0, 3)
		if st.is_gaiden and b.port_id == 9: tab_labels.append("学交涉")
	elif kind == 1:
		tab_labels = Uw2MenuItems.get_menu(Uw2Flags.MenuId["CARTOGRAPHY_PATRON"]).slice(0, 4)
		if st.is_gaiden and b.port_id == 13: tab_labels.append("学会计")
	else:
		tab_labels = ["炮术" if kind == 3 else "测量技术"]
	var contracted := (int(noble.get("flags", 0)) & Uw2Flags.NobleFlag["CONTRACTED"]) != 0
	var init_g := ((b.cap_msg(0x1DE, [str(hero.get("familyName", ""))]) if contracted else b.cap_msg(0x1DD)) if kind == 0 else (b.cap_msg(0x1EE if contracted else 0x1ED, [str(hero.get("familyName", ""))]) if kind == 1 else b.cap_msg(0x2E7 if kind == 3 else 0x2EE)))
	var state := {"tab": 0, "sel_disc": 0, "reported_geo": false, "speech": "", "notice": init_g}

	var render_h := [Callable()]
	shell.bind_cleanup(render_h)
	render_h[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast("")
		var tab := int(state["tab"])
		var specs := []
		for i in range(tab_labels.size()):
			var idx := i
			specs.append({"label": Uw2TextUtil.clean_text(str(tab_labels[i])), "active": tab == i, "on_click": func() -> void: state["tab"] = idx; state["speech"] = ""; render_h[0].call()})
		shell.set_tabs(specs)
		shell.clear_body()
		shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(b.building_art_url(7), str(state["notice"]) if not str(state["notice"]).is_empty() else str(state["speech"])))

		var split := Uw2WorkbenchShell.make_split(0.45)
		var profile := _render_house_profile(b, noble, kind)
		profile["panel"].size_flags_stretch_ratio = 0.45
		var lp := {"root": profile["box"]}
		var rp_tp := Uw2WorkbenchShell.make_titled_panel(Uw2TextUtil.clean_text(str(tab_labels[tab])), null, true, 7)
		(rp_tp["panel"] as PanelContainer).size_flags_stretch_ratio = 0.55
		var rbox: VBoxContainer = rp_tp["box"]
		var hstats: Array = hero.get("stats", [])
		var hskills := int(hero.get("skills", 0))
		var fee := ex.house_fee()

		if kind == 0:
			_render_house_patron_tab(b, noble, hero, hstats, hskills, fee, tab, tab_labels, state, lp, rbox, on_panels, render_h[0])
		elif kind == 1:
			_render_house_cartographer_tab(shell, b, noble, hero, hstats, hskills, fee, tab, tab_labels, state, lp, rbox, on_panels, on_action, render_h[0])
		else:
			_render_house_master_tab(b, hero, hstats, hskills, fee, kind, tab_labels, state, lp, rbox, on_panels, render_h[0])

		var actions := []
		for child in rbox.get_children():
			if child is Button:
				rbox.remove_child(child)
				actions.append(child)
		if not actions.is_empty():
			Uw2WorkbenchShell.add_action_bar(rp_tp, actions)
		split.add_child(profile["panel"])
		split.add_child(rp_tp["panel"])
		shell.body_vbox.add_child(split)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_h[0].call()
	return shell
