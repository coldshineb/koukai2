class_name Uw2PersonPickerModal
extends RefCounted
## Lightweight 2-column Person Picker Modal (船长变更 / 人事变更 / 酬金 / 测量任命).
##:277-513.

const SKILL_FILTERS := [
	["all", "全部", 0],
	["survey", "测量", 0x10],
	["cartography", "制图", 0x08],
	["gunnery", "炮术", 0x04],
	["accounting", "会计", 0x02],
	["negotiate", "交涉", 0x01],
]

const SORT_OPTIONS := [
	["orig", "默认排序"],
	["total", "综合能力"],
	["stat0", "统御力"],
	["stat1", "航海术"],
	["stat2", "知识"],
	["stat3", "直觉"],
	["stat4", "勇气"],
	["stat5", "剑术"],
	["stat6", "魅力"],
	["navLv", "航海等级"],
	["batLv", "战斗等级"],
]

const DEFAULT_STAT_LABELS := ["统御力", "航海术", "知识", "直觉", "勇气", "剑术", "魅力"]
const DEFAULT_SKILL_LABELS := ["测量", "地图制作", "炮术", "会计", "交涉"]
const SHORT_SKILL_LABELS := ["测量", "制图", "炮术", "会计", "交涉"]

static func _style_chip(btn: Button, selected: bool) -> void:
	Uw2Theme.style_chip(btn, selected, 30)

static func _make_compact_role_pill(txt: String, is_officer: bool) -> PanelContainer:
	var p := PanelContainer.new()
	p.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	p.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	p.custom_minimum_size = Vector2(0, 19)
	p.theme_type_variation = &"PillCompactGold" if is_officer else &"PillCompact"
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var l := Label.new()
	l.text = txt
	l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	l.add_theme_font_override("font", Uw2Theme.build_font(true))
	l.add_theme_font_size_override("font_size", 11)
	l.add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_DARK if is_officer else Uw2Theme.INK_DARK)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	p.add_child(l)
	return p

static func _make_short_skill_badge(txt: String) -> PanelContainer:
	var p := PanelContainer.new()
	p.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	p.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	p.custom_minimum_size = Vector2(0, 19)
	p.theme_type_variation = &"SkillBadge"
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var l := Label.new()
	l.text = txt
	l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	l.add_theme_font_override("font", Uw2Theme.build_font(true))
	l.add_theme_font_size_override("font_size", 11)
	l.add_theme_color_override("font_color", Uw2Theme.NOTICE_INFO_BADGE)
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	p.add_child(l)
	return p

static func _stat_badge_for_sort(e: Dictionary, sort_key: String) -> String:
	var stats: Array = e["stats"]
	match sort_key:
		"total": return "综合 %d" % int(e["totalStats"])
		"stat0": return "统御 %d" % int(stats[0]["val"])
		"stat1": return "航海 %d" % int(stats[1]["val"])
		"stat2": return "知识 %d" % int(stats[2]["val"])
		"stat3": return "直觉 %d" % int(stats[3]["val"])
		"stat4": return "勇气 %d" % int(stats[4]["val"])
		"stat5": return "剑术 %d" % int(stats[5]["val"])
		"stat6": return "魅力 %d" % int(stats[6]["val"])
		"navLv": return "航Lv.%d" % int(e["navLevel"])
		"batLv": return "战Lv.%d" % int(e["battleLevel"])
		_: return "统%d 航%d" % [int(stats[0]["val"]), int(stats[1]["val"])]

static func _build_entries(st: Uw2GameState, pids: Array) -> Array[Dictionary]:
	var entries: Array[Dictionary] = []
	var crew_roles := Uw2NameItems.crew_role_items()
	var stat_names := Uw2NameCatalog.STATS
	var skill_names := Uw2NameCatalog.SKILLS
	var hero_id := st.hero_id()

	for i in range(pids.size()):
		var pid := int(pids[i])
		var p := st.person(pid)
		var is_hero := pid == hero_id
		var given := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
		if given.is_empty():
			given = str(pid)
		var full_name := Uw2WorldHelpers.person_full_name(p, str(pid))

		var ship_name := ""
		for s in range(Uw2Flags.FLEET_SHIPS):
			var sv := Uw2WorldHelpers.hero_or_dock_slot(st, s)
			if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
				continue
			if int(st.crew_slot(s).get("captain", Uw2Flags.EMPTY_SLOT)) == pid:
				var sn := Uw2TextUtil.clean_text(str(st.ship(int(sv.get("ship", 0))).get("name", "")))
				ship_name = sn if not sn.is_empty() else ("#%d" % (s + 1))
				break

		var role := int(p.get("role", 6))
		var role_label := str(crew_roles[role]) if (role >= 0 and role < crew_roles.size() and not str(crew_roles[role]).is_empty()) else (
			"提督" if role == 1 else ("船长" if role == 2 else ("助手" if role == 3 else ("会计" if role == 4 else ("水手长" if role == 5 else "水手"))))
		)

		var raw_stats: Array = p.get("stats", [])
		var stats: Array[Dictionary] = []
		var total_stats := 0
		for si in range(7):
			var lbl: String = str(stat_names[si]) if si < stat_names.size() else str(DEFAULT_STAT_LABELS[si])
			var v := int(raw_stats[si]) if si < raw_stats.size() else 50
			stats.append({"label": lbl, "val": v})
			total_stats += v

		var sk_mask := int(p.get("skills", 0)) & Uw2Flags.SkillFlag["ALL"]
		var skills: Array[Dictionary] = []
		var short_skills: Array[String] = []
		for ski in range(5):
			var bit := 0x10 >> ski
			var owned := (sk_mask & bit) != 0
			var slbl: String = str(skill_names[ski]) if ski < skill_names.size() else str(DEFAULT_SKILL_LABELS[ski])
			skills.append({"label": slbl, "owned": owned})
			if owned:
				short_skills.append(SHORT_SKILL_LABELS[ski])

		entries.append({
			"index": i,
			"pid": pid,
			"fullName": full_name,
			"shortName": given,
			"age": int(p.get("age", 20)),
			"roleLabel": role_label,
			"shipName": ship_name,
			"isHero": is_hero,
			"isCaptain": role == 2,
			"isOfficer": role >= 1 and role <= 5,
			"loyalty": int(p.get("loyalty", 50)),
			"navLevel": int(p.get("navLevel", 1)),
			"battleLevel": int(p.get("battleLevel", 1)),
			"stats": stats,
			"totalStats": total_stats,
			"skillsMask": sk_mask,
			"skills": skills,
			"shortSkills": short_skills,
		})
	return entries

static func _filter_and_sort_entries(entries: Array[Dictionary], state: Dictionary) -> Array[Dictionary]:
	var list: Array[Dictionary] = []
	var free_only := bool(state["free_only"])
	var sk_mask := int(state["skill_mask"])
	for e in entries:
		if free_only and bool(e["isOfficer"]):
			continue
		if sk_mask != 0 and (int(e["skillsMask"]) & sk_mask) == 0:
			continue
		list.append(e)
	var sk := str(state["sort_key"])
	if sk == "total":
		list.sort_custom(func(a: Dictionary, c: Dictionary) -> bool:
			if int(a["totalStats"]) != int(c["totalStats"]): return int(a["totalStats"]) > int(c["totalStats"])
			return int(a["index"]) < int(c["index"])
		)
	elif sk == "navLv":
		list.sort_custom(func(a: Dictionary, c: Dictionary) -> bool:
			if int(a["navLevel"]) != int(c["navLevel"]): return int(a["navLevel"]) > int(c["navLevel"])
			if int(a["stats"][1]["val"]) != int(c["stats"][1]["val"]): return int(a["stats"][1]["val"]) > int(c["stats"][1]["val"])
			return int(a["index"]) < int(c["index"])
		)
	elif sk == "batLv":
		list.sort_custom(func(a: Dictionary, c: Dictionary) -> bool:
			if int(a["battleLevel"]) != int(c["battleLevel"]): return int(a["battleLevel"]) > int(c["battleLevel"])
			if int(a["stats"][5]["val"]) != int(c["stats"][5]["val"]): return int(a["stats"][5]["val"]) > int(c["stats"][5]["val"])
			return int(a["index"]) < int(c["index"])
		)
	elif sk.begins_with("stat"):
		var si := int(sk.substr(4))
		list.sort_custom(func(a: Dictionary, c: Dictionary) -> bool:
			var va := int(a["stats"][si]["val"])
			var vc := int(c["stats"][si]["val"])
			if va != vc: return va > vc
			if int(a["totalStats"]) != int(c["totalStats"]): return int(a["totalStats"]) > int(c["totalStats"])
			return int(a["index"]) < int(c["index"])
		)
	else:
		list.sort_custom(func(a: Dictionary, c: Dictionary) -> bool: return int(a["index"]) < int(c["index"]))
	return list

static func _build_toolbar(sh: Uw2WorkbenchShell, entries: Array[Dictionary], state: Dictionary, on_changed: Callable) -> Dictionary:
	var toolbar := HBoxContainer.new()
	toolbar.add_theme_constant_override("separation", 8)
	toolbar.alignment = BoxContainer.ALIGNMENT_CENTER
	var filter_bar := HBoxContainer.new()
	filter_bar.add_theme_constant_override("separation", 5)
	filter_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL

	var skill_btns: Array[Dictionary] = []
	for spec in SKILL_FILTERS:
		var b_sk := Button.new()
		b_sk.text = str(spec[1])
		var mask_v := int(spec[2])
		b_sk.pressed.connect(func() -> void:
			state["skill_mask"] = mask_v
			on_changed.call()
		)
		filter_bar.add_child(b_sk)
		skill_btns.append({"mask": mask_v, "btn": b_sk})

	var ctrl_right := HBoxContainer.new()
	ctrl_right.add_theme_constant_override("separation", 6)
	ctrl_right.alignment = BoxContainer.ALIGNMENT_CENTER

	var free_btn := Button.new()
	free_btn.text = "仅空闲"
	free_btn.pressed.connect(func() -> void:
		state["free_only"] = not bool(state["free_only"])
		on_changed.call()
	)
	ctrl_right.add_child(free_btn)

	# 2-column parchment sort popover .uw2-pers-sort-menu 1:1
	var sort_btn := Button.new()
	sort_btn.text = ""
	sort_btn.custom_minimum_size = Vector2(96, 30)
	_style_chip(sort_btn, false)
	var sort_hb := HBoxContainer.new()
	sort_hb.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	sort_hb.offset_left = 10; sort_hb.offset_right = -8
	sort_hb.alignment = BoxContainer.ALIGNMENT_CENTER
	sort_hb.add_theme_constant_override("separation", 4)
	sort_hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sort_lbl := Label.new()
	sort_lbl.text = "默认排序"
	sort_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	sort_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	sort_lbl.add_theme_font_size_override("font_size", 12)
	sort_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	sort_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var chev_wrap := Control.new()
	chev_wrap.custom_minimum_size = Vector2(12, 12)
	chev_wrap.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	chev_wrap.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var chev_tex := Uw2VectorIcon.make_texture("chevron_down", 12, Uw2Theme.INK_BROWN)
	var chev_tex_act := Uw2VectorIcon.make_texture("chevron_down", 12, Uw2Theme.PARCHMENT_BG)
	var chev_ic := TextureRect.new()
	chev_ic.texture = chev_tex
	chev_ic.size = Vector2(12, 12)
	chev_ic.pivot_offset = Vector2(6, 6)
	chev_ic.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	chev_ic.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	chev_ic.mouse_filter = Control.MOUSE_FILTER_IGNORE
	chev_wrap.add_child(chev_ic)
	sort_hb.add_child(sort_lbl)
	sort_hb.add_child(chev_wrap)
	sort_btn.add_child(sort_hb)
	ctrl_right.add_child(sort_btn)

	var sort_pop := PopupPanel.new()
	sort_pop.transparent_bg = true
	var sort_pop_closed_msec := [0]
	var set_chev_open := func(is_open: bool) -> void:
		var tgt := 180.0 if is_open else 0.0
		if Uw2Theme.is_headless() or not chev_ic.is_inside_tree():
			chev_ic.rotation_degrees = tgt
			return
		var tw := chev_ic.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		tw.tween_property(chev_ic, "rotation_degrees", tgt, 0.16)
	sort_pop.popup_hide.connect(func() -> void:
		sort_pop_closed_msec[0] = Time.get_ticks_msec()
		set_chev_open.call(false)
	)
	sort_pop.theme_type_variation = &"SortPopoverPanel"
	var sort_grid := GridContainer.new()
	sort_grid.columns = 2
	sort_grid.custom_minimum_size = Vector2(206, 0)
	sort_grid.add_theme_constant_override("h_separation", 4)
	sort_grid.add_theme_constant_override("v_separation", 4)
	sort_pop.add_child(sort_grid)
	var sort_opt_btns: Array[Dictionary] = []
	for opt in SORT_OPTIONS:
		var ok_k := str(opt[0]); var ok_lbl := str(opt[1])
		var ob := Button.new()
		ob.text = ok_lbl
		ob.focus_mode = Control.FOCUS_NONE
		ob.alignment = HORIZONTAL_ALIGNMENT_LEFT
		ob.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		ob.custom_minimum_size.y = 28
		ob.theme_type_variation = &"SortOptBtn"
		Uw2Theme.set_interactive_cursor(ob, true)
		ob.pressed.connect(func() -> void:
			state["sort_key"] = ok_k
			sort_pop.hide()
			on_changed.call()
		)
		sort_grid.add_child(ob)
		sort_opt_btns.append({"key": ok_k, "label": ok_lbl, "btn": ob})
	sh.add_child(sort_pop)
	sort_btn.pressed.connect(func() -> void:
		if sort_pop.visible:
			sort_pop.hide()
			return
		if Time.get_ticks_msec() - int(sort_pop_closed_msec[0]) < 220:
			return
		var gpos := sort_btn.get_screen_position()
		var pop_w := 218
		var px := int(gpos.x + sort_btn.size.x - float(pop_w))
		var py := int(gpos.y + sort_btn.size.y + 6.0)
		sort_pop.position = Vector2i(maxi(8, px), py)
		sort_pop.popup()
		set_chev_open.call(true)
	)

	var count_lbl := Label.new()
	count_lbl.text = "%d/%d" % [entries.size(), entries.size()]
	count_lbl.add_theme_font_size_override("font_size", 12)
	count_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	ctrl_right.add_child(count_lbl)

	toolbar.add_child(filter_bar)
	toolbar.add_child(ctrl_right)

	var sync_fn := func() -> void:
		var cur_sk := int(state["skill_mask"])
		for sb in skill_btns:
			_style_chip(sb["btn"] as Button, int(sb["mask"]) == cur_sk)
		_style_chip(free_btn, bool(state["free_only"]))
		var cur_sort_k := str(state["sort_key"])
		var cur_sort_lbl := "默认排序"
		for rec in sort_opt_btns:
			var is_s := str(rec["key"]) == cur_sort_k
			if is_s:
				cur_sort_lbl = str(rec["label"])
			var ob: Button = rec["btn"]
			ob.theme_type_variation = &"SortOptBtnActive" if is_s else &"SortOptBtn"
		sort_lbl.text = cur_sort_lbl
		var sort_act := cur_sort_k != "orig"
		_style_chip(sort_btn, sort_act)
		sort_lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT if sort_act else Uw2Theme.INK_DARK)
		chev_ic.texture = chev_tex_act if sort_act else chev_tex
		sort_btn.custom_minimum_size.x = maxf(96.0, float(cur_sort_lbl.length() * 14 + 38))

	return {"toolbar": toolbar, "count_lbl": count_lbl, "sync": sync_fn}

static func _render_detail_card(
	art: Uw2ArtRegistry,
	st: Uw2GameState,
	detail_wrap: VBoxContainer,
	ok_btn: Button,
	active: Dictionary,
	state: Dictionary,
	is_post_assign: bool
) -> void:
	for ch in detail_wrap.get_children():
		detail_wrap.remove_child(ch)
		ch.queue_free()
	if active.is_empty():
		detail_wrap.add_child(Uw2WorkbenchShell.make_empty_box("当前筛选条件下没有人物"))
		ok_btn.disabled = true
		ok_btn.text = "确认选择"
		return

	var cb: VBoxContainer = detail_wrap

	var head := HBoxContainer.new()
	head.add_theme_constant_override("separation", 12)
	head.alignment = BoxContainer.ALIGNMENT_BEGIN
	var ava := Uw2WorkbenchShell.make_person_portrait(art, st, int(active["pid"]), 64, 80, 2)
	ava.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	head.add_child(ava)

	var meta := VBoxContainer.new()
	meta.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	meta.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	meta.add_theme_constant_override("separation", 6)
	var fn_lbl := Label.new()
	fn_lbl.text = str(active["fullName"])
	fn_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	fn_lbl.add_theme_font_size_override("font_size", 17)
	meta.add_child(fn_lbl)

	var tags := HFlowContainer.new()
	tags.add_theme_constant_override("h_separation", 5)
	tags.add_theme_constant_override("v_separation", 4)
	tags.add_child(Uw2WorkbenchShell.make_pill("%d 岁" % int(active["age"])))
	tags.add_child(Uw2WorkbenchShell.make_pill(str(active["roleLabel"]), "gold"))
	if not str(active["shipName"]).is_empty():
		tags.add_child(Uw2WorkbenchShell.make_pill(str(active["shipName"])))
	if not bool(active["isHero"]):
		tags.add_child(Uw2WorkbenchShell.make_pill("忠 %d" % int(active["loyalty"])))
	tags.add_child(Uw2WorkbenchShell.make_pill("航Lv.%d / 战Lv.%d" % [int(active["navLevel"]), int(active["battleLevel"])]))
	meta.add_child(tags)
	head.add_child(meta)
	cb.add_child(head)

	var blocked := is_post_assign and bool(active["isCaptain"])
	if blocked:
		var ship_lbl := str(active["shipName"]) if not str(active["shipName"]).is_empty() else "在役舰船"
		var warn := Uw2WorkbenchShell.make_speech_box(
			"%s 目前担任船长（%s），按规则不可直接改任该职务；请先变更该船船长后再任用。" % [str(active["shortName"]), ship_lbl],
			true
		)
		cb.add_child(warn)

	var sgrid := GridContainer.new()
	sgrid.columns = 2
	sgrid.add_theme_constant_override("h_separation", 12)
	sgrid.add_theme_constant_override("v_separation", 5)
	var prev_pb: Dictionary = state.get("prev_bars", {})
	var next_pb := {}
	for sv in active["stats"]:
		var sd: Dictionary = sv
		var val := int(sd["val"])
		var slbl := str(sd["label"])
		var ratio := clampf(float(val) / 100.0, 0.0, 1.0)
		var from_r := float(prev_pb.get(slbl, -1.0))
		next_pb[slbl] = ratio
		var scol := VBoxContainer.new()
		scol.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		scol.add_theme_constant_override("separation", 2)
		scol.add_child(Uw2WorkbenchShell.make_kv_row(slbl, str(val)))
		scol.add_child(Uw2WorkbenchShell.make_bar(ratio, "" if val >= 80 else "green", 8, from_r))
		sgrid.add_child(scol)
	state["prev_bars"] = next_pb
	cb.add_child(sgrid)

	var sk_flow := HFlowContainer.new()
	sk_flow.add_theme_constant_override("h_separation", 6)
	sk_flow.add_theme_constant_override("v_separation", 4)
	for skv in active["skills"]:
		var skd: Dictionary = skv
		sk_flow.add_child(Uw2WorkbenchShell.make_skill_pill(str(skd["label"]), bool(skd["owned"])))
	cb.add_child(sk_flow)

	if blocked:
		ok_btn.disabled = true
		ok_btn.text = "不可任用"
	else:
		ok_btn.disabled = false
		ok_btn.text = "确认选择"

static func _build_person_row(
	art: Uw2ArtRegistry,
	st: Uw2GameState,
	e: Dictionary,
	is_sel: bool,
	locked: bool,
	cur_sort: String,
	state: Dictionary,
	on_select: Callable,
	on_double_click: Callable
) -> Button:
	var e_idx := int(e["index"])
	var btn := Uw2WorkbenchShell.make_row_card(is_sel, on_select)
	btn.custom_minimum_size = Vector2(0, 56)
	if locked:
		btn.modulate.a = 0.72
	Uw2WorkbenchShell.bind_double_click(
		btn,
		state,
		e_idx,
		on_double_click,
		func() -> bool: return int(state["selected_index"]) == e_idx,
		not locked
	)

	var hb := HBoxContainer.new()
	hb.set_anchors_preset(Control.PRESET_FULL_RECT)
	hb.offset_left = 16; hb.offset_right = -9
	hb.add_theme_constant_override("separation", 9)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hb.add_child(Uw2WorkbenchShell.make_person_portrait(art, st, int(e["pid"]), 34, 43, 2))

	var mid := VBoxContainer.new()
	mid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mid.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	mid.alignment = BoxContainer.ALIGNMENT_CENTER
	mid.add_theme_constant_override("separation", 3)
	mid.mouse_filter = Control.MOUSE_FILTER_IGNORE

	var top_line := HBoxContainer.new()
	top_line.add_theme_constant_override("separation", 6)
	top_line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var nm_l := Label.new()
	nm_l.text = str(e["fullName"])
	nm_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	nm_l.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	nm_l.add_theme_font_override("font", Uw2Theme.build_font(true))
	nm_l.add_theme_font_size_override("font_size", 14)
	nm_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var stat_l := Label.new()
	stat_l.text = _stat_badge_for_sort(e, cur_sort)
	stat_l.add_theme_font_override("font", Uw2Theme.build_font(true))
	stat_l.add_theme_font_size_override("font_size", 12)
	stat_l.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	stat_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	top_line.add_child(nm_l)
	top_line.add_child(stat_l)
	mid.add_child(top_line)

	var tag_line := HBoxContainer.new()
	tag_line.add_theme_constant_override("separation", 4)
	tag_line.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var role_txt := ("%s·%s" % [str(e["roleLabel"]), str(e["shipName"])]) if not str(e["shipName"]).is_empty() else str(e["roleLabel"])
	var role_pill := _make_compact_role_pill(role_txt, bool(e["isOfficer"]))
	btn.set_meta("row_title", nm_l)
	tag_line.add_child(role_pill)
	var ssk: Array = e["shortSkills"]
	if not ssk.is_empty():
		for sk_nm in ssk:
			tag_line.add_child(_make_short_skill_badge(str(sk_nm)))
	else:
		var no_sk := Label.new()
		no_sk.text = "无特长"
		no_sk.add_theme_font_size_override("font_size", 11)
		no_sk.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		no_sk.mouse_filter = Control.MOUSE_FILTER_IGNORE
		tag_line.add_child(no_sk)
	mid.add_child(tag_line)

	hb.add_child(mid)
	btn.add_child(hb)
	return btn

static func open(
	parent: Control,
	cmd: Uw2CommandsLogic,
	prompt_text: String,
	pids: Array,
	on_pick: Callable,
	base_title: String = "选择船员",
	initial_pid: int = -1
) -> Uw2WorkbenchShell:
	var b := cmd.b
	var st := b.st
	var art := b.art
	var entries := _build_entries(st, pids)
	var is_post_assign := prompt_text.find("助手") >= 0 or prompt_text.find("会计") >= 0 or prompt_text.find("水手长") >= 0
	var modal_title := ("%s · %s" % [base_title, prompt_text]) if (not prompt_text.is_empty() and prompt_text != base_title) else base_title

	var sh := Uw2WorkbenchShell.new(modal_title, "wide", "", true)
	sh.set_preferred_size(Vector2(840, 520))
	sh.set_banner_visible(false)
	parent.add_child(sh)

	var init_sel_idx := int(entries[0]["index"]) if not entries.is_empty() else -1
	if initial_pid >= 0:
		for e in entries:
			if int(e["pid"]) == initial_pid:
				init_sel_idx = int(e["index"])
				break
	var state := {
		"free_only": false,
		"skill_mask": 0,
		"sort_key": "orig",
		"selected_index": init_sel_idx,
		"settled": false,
	}

	var finish := func(picked_idx: int) -> void:
		if bool(state["settled"]):
			return
		state["settled"] = true
		sh.close()
		if picked_idx >= 0 and picked_idx < entries.size() and on_pick.is_valid():
			on_pick.call(int(entries[picked_idx]["pid"]))

	sh.set_callbacks(func() -> void: finish.call(-1))

	var is_blocked := func(e: Dictionary) -> bool:
		return not e.is_empty() and is_post_assign and bool(e["isCaptain"])

	var sync_toolbar_box := [Callable()]
	var render_filtered_box := [Callable()]
	sh.bind_cleanup(sync_toolbar_box)
	sh.bind_cleanup(render_filtered_box)

	var tb := _build_toolbar(sh, entries, state, func() -> void:
		sync_toolbar_box[0].call()
		render_filtered_box[0].call()
	)
	sync_toolbar_box[0] = tb["sync"]
	var count_lbl: Label = tb["count_lbl"]
	sh.body_vbox.add_child(tb["toolbar"])

	var split := Uw2WorkbenchShell.make_split(0.48)
	split.add_theme_constant_override("separation", 12)
	var lp := Uw2WorkbenchShell.make_titled_panel("可选人物", null, false, 0, true)
	var lp_panel: PanelContainer = lp["panel"]
	lp_panel.size_flags_stretch_ratio = 0.96
	var sc_l := Uw2WorkbenchShell.make_list_scroll()
	var list_scroll: ScrollContainer = sc_l["scroll"]
	var list_box: VBoxContainer = sc_l["list"]
	lp["box"].add_child(list_scroll)

	var rp := Uw2WorkbenchShell.make_titled_panel("人物详情", null, false, 8)
	var rp_panel: PanelContainer = rp["panel"]
	rp_panel.size_flags_stretch_ratio = 1.04
	var detail := Uw2WorkbenchShell.make_list_scroll(10)
	var detail_wrap: VBoxContainer = detail["list"]
	rp["box"].add_child(detail["scroll"])

	split.add_child(lp_panel)
	split.add_child(rp_panel)
	sh.body_vbox.add_child(split)

	var cancel_btn := Uw2WorkbenchShell.make_action_button("取消", false)
	cancel_btn.pressed.connect(func() -> void: finish.call(-1))
	var ok_btn := Uw2WorkbenchShell.make_action_button("确认选择")
	ok_btn.pressed.connect(func() -> void:
		var idx := int(state["selected_index"])
		if idx >= 0 and idx < entries.size() and not bool(is_blocked.call(entries[idx])):
			finish.call(idx)
	)
	sh.footer_right.add_child(cancel_btn)
	sh.footer_right.add_child(ok_btn)

	var render_detail := func(active: Dictionary) -> void:
		_render_detail_card(art, st, detail_wrap, ok_btn, active, state, is_post_assign)

	var row_btns: Array[Dictionary] = []
	var update_selection_visuals := func() -> void:
		var sel_i := int(state["selected_index"])
		for rec in row_btns:
			var is_sel := int(rec["index"]) == sel_i
			var rb: Button = rec["btn"]
			Uw2WorkbenchShell.style_row_card(rb, is_sel)
			if bool(rec.get("locked", false)):
				rb.modulate.a = 0.72

	render_filtered_box[0] = func() -> void:
		var prev_scroll_y := int(list_scroll.scroll_vertical)
		var filtered := _filter_and_sort_entries(entries, state)
		var cur_sel := int(state["selected_index"])
		var found := false
		for e in filtered:
			if int(e["index"]) == cur_sel:
				found = true
				break
		if not found:
			cur_sel = int(filtered[0]["index"]) if not filtered.is_empty() else -1
			state["selected_index"] = cur_sel

		count_lbl.text = "%d/%d" % [filtered.size(), entries.size()]
		row_btns.clear()
		for ch in list_box.get_children():
			list_box.remove_child(ch)
			ch.queue_free()

		if filtered.is_empty():
			var empty_msg := "没有符合筛选条件的人物" if not entries.is_empty() else "当前没有可选人物"
			var can_reset := not entries.is_empty() and (bool(state["free_only"]) or int(state["skill_mask"]) != 0)
			list_box.add_child(Uw2WorkbenchShell.make_empty_box(
				empty_msg,
				"重置筛选" if can_reset else "",
				func() -> void:
					state["free_only"] = false
					state["skill_mask"] = 0
					sync_toolbar_box[0].call()
					render_filtered_box[0].call()
			))
			render_detail.call({})
			return

		var cur_sort := str(state["sort_key"])
		var active_entry: Dictionary = {}
		for e in filtered:
			var e_idx := int(e["index"])
			var is_sel := e_idx == cur_sel
			if is_sel:
				active_entry = e
			var locked := bool(is_blocked.call(e))
			var entry_copy := e
			var btn := _build_person_row(
				art, st, entry_copy, is_sel, locked, cur_sort, state,
				func() -> void:
					state["selected_index"] = e_idx
					update_selection_visuals.call()
					render_detail.call(entry_copy),
				func() -> void: finish.call(e_idx)
			)
			list_box.add_child(btn)
			row_btns.append({"index": e_idx, "btn": btn, "locked": locked, "entry": entry_copy})

		Uw2WorkbenchShell.restore_scroll_pos(list_scroll, prev_scroll_y)
		render_detail.call(active_entry)

	sync_toolbar_box[0].call()
	render_filtered_box[0].call()
	if initial_pid >= 0:
		for rec in row_btns:
			if int(rec["index"]) == int(state["selected_index"]):
				Uw2WorkbenchShell._ensure_control_in_scroll.call_deferred(rec["btn"] as Control)
				break
	sh.add_child(_PersonPickerKeyNav.new(sh, state, row_btns, update_selection_visuals, render_detail, ok_btn))
	return sh

class _PersonPickerKeyNav extends Node:
	var sh: Uw2WorkbenchShell
	var state: Dictionary
	var row_btns: Array[Dictionary]
	var sync_fn: Callable
	var detail_fn: Callable
	var ok_btn: Button

	func _init(p_sh: Uw2WorkbenchShell, p_state: Dictionary, p_rows: Array[Dictionary], p_sync: Callable, p_det: Callable, p_ok: Button) -> void:
		sh = p_sh; state = p_state; row_btns = p_rows; sync_fn = p_sync; detail_fn = p_det; ok_btn = p_ok

	func _input(event: InputEvent) -> void:
		if not is_instance_valid(sh) or not sh.visible or not sh._is_top_modal():
			return
		var fo := get_viewport().gui_get_focus_owner() if get_viewport() != null else null
		var in_form := fo is LineEdit or fo is TextEdit or fo is OptionButton
		if event is InputEventKey and event.pressed:
			var kev := event as InputEventKey
			var kc := kev.keycode
			if kc in [KEY_UP, KEY_DOWN] or (not in_form and kc in [KEY_W, KEY_S]):
				if row_btns.is_empty():
					return
				var cur_i := int(state["selected_index"])
				var pos := 0
				for i in range(row_btns.size()):
					if int(row_btns[i]["index"]) == cur_i:
						pos = i; break
				var step := -1 if (kc == KEY_UP or kc == KEY_W) else 1
				var next_pos := clampi(pos + step, 0, row_btns.size() - 1) if kev.echo else posmod(pos + step, row_btns.size())
				var rec: Dictionary = row_btns[next_pos]
				state["selected_index"] = int(rec["index"])
				sync_fn.call()
				detail_fn.call(rec["entry"])
				Uw2WorkbenchShell._ensure_control_in_scroll(rec["btn"] as Control)
				get_viewport().set_input_as_handled()
			elif not kev.echo and (kc == KEY_ENTER or kc == KEY_KP_ENTER) and not in_form and is_instance_valid(ok_btn) and not ok_btn.disabled:
				ok_btn.emit_signal("pressed")
				get_viewport().set_input_as_handled()
