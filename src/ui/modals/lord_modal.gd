class_name Uw2LordModal
extends RefCounted
## Lord modal

static func _fmt_num(n: int) -> String:
	var neg := n < 0
	var s := str(absi(n))
	var out := ""
	var count := 0
	for i in range(s.length() - 1, -1, -1):
		if count > 0 and count % 3 == 0:
			out = "," + out
		out = s[i] + out
		count += 1
	return ("-" + out) if neg else out

static func _split_lord_header(raw: String) -> Array[String]:
	var cleaned := Uw2TextUtil.clean_text(raw).strip_edges()
	var parts := cleaned.split(" ", false)
	if parts.size() >= 2:
		return [parts[0], parts[parts.size() - 1]]
	return [cleaned, cleaned]

static func run_lord(parent: Control, cmd: Uw2CommandsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var b := cmd.b
	var st := b.st
	var hd := st.get_hero_data()
	var pid := st.hero_id()
	var hero_p := st.hero_person()
	var lab := Uw2MenuItems.get_menu(Uw2Flags.MenuId["FAME_TYPES"])

	var shell := Uw2WorkbenchShell.new("主公情报", "md")
	shell.set_preferred_size(Vector2(820, 0))
	shell.set_banner_visible(false)
	parent.add_child(shell)
	shell.set_callbacks(func() -> void:
		shell.close()
		if on_panels.is_valid(): on_panels.call()
	)

	var root := VBoxContainer.new()
	root.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	root.add_theme_constant_override("separation", 10)
	if st.is_gaiden:
		shell.set_preferred_size(Vector2(840, 480))
		var sc := ScrollContainer.new()
		sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
		sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		shell.body_vbox.add_child(sc)
		sc.add_child(root)
	else:
		shell.body_vbox.add_child(root)

	if st.is_gaiden:
		var missions := Uw2GaidenInfo.get_gaiden_active_missions(st, cmd.gaiden_assets)
		var contracts := Uw2GaidenInfo.get_gaiden_contracts(st)
		var main_t := str(missions.get("mainTask", ""))
		var guild_t := str(missions.get("guildTask", ""))
		var gd_split := Uw2WorkbenchShell.make_split(0.5)
		var work_ab := Uw2WorkbenchShell.make_action_box(6)
		work_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var wb: VBoxContainer = work_ab["box"]
		var wt := Label.new(); wt.text = "工作"; wt.add_theme_font_size_override("font_size", 12); wt.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		wb.add_child(wt)
		if main_t.is_empty() and guild_t.is_empty():
			var emp := Label.new(); emp.text = "无"; emp.add_theme_font_size_override("font_size", 14); emp.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			wb.add_child(emp)
		else:
			if not main_t.is_empty():
				var ml := Label.new(); ml.text = main_t; ml.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				ml.add_theme_font_size_override("font_size", 14); ml.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
				wb.add_child(ml)
			if not guild_t.is_empty():
				var gl := Label.new(); gl.text = guild_t; gl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				gl.add_theme_font_size_override("font_size", 14); gl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
				wb.add_child(gl)

		var con_ab := Uw2WorkbenchShell.make_action_box(6)
		con_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var cb: VBoxContainer = con_ab["box"]
		var ct := Label.new(); ct.text = "合同"; ct.add_theme_font_size_override("font_size", 12); ct.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		cb.add_child(ct)
		cb.add_child(Uw2WorkbenchShell.make_kv_row("学者：", str(contracts.get("scholar", ""))))
		cb.add_child(Uw2WorkbenchShell.make_kv_row("地图：", str(contracts.get("mapmaker", ""))))
		gd_split.add_child(work_ab["panel"]); gd_split.add_child(con_ab["panel"])
		root.add_child(gd_split)

	var split := Uw2WorkbenchShell.make_split(0.5)
	var left := VBoxContainer.new(); left.size_flags_horizontal = Control.SIZE_EXPAND_FILL; left.add_theme_constant_override("separation", 10)

	var top_ab := Uw2WorkbenchShell.make_action_box(8)
	var top_h := HBoxContainer.new(); top_h.add_theme_constant_override("separation", 14); top_h.alignment = BoxContainer.ALIGNMENT_CENTER
	top_h.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, pid, 76, 95))
	var hdr_pair := _split_lord_header(b.cap_msg(Uw2MessageId.HERO_INFO_GOLD_AND_CONTRIBUTION))
	var hero_name := b.cap_msg(Uw2MessageId.PERSON_INFO_FULL_NAME, [str(hero_p.get("givenName", "")), str(hero_p.get("familyName", ""))])
	var money_v := b.money
	@warning_ignore("integer_division")
	var bars_v := int(money_v / 10000)
	var coins_v := money_v % 10000
	var mcol := VBoxContainer.new(); mcol.size_flags_horizontal = Control.SIZE_EXPAND_FILL; mcol.add_theme_constant_override("separation", 7)
	var htitle := Label.new(); htitle.text = hero_name if not hero_name.is_empty() else hdr_pair[0]
	htitle.add_theme_font_size_override("font_size", 13); htitle.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	mcol.add_child(htitle)
	var cur_row := HBoxContainer.new(); cur_row.add_theme_constant_override("separation", 24)
	for pair in [["ingot", bars_v, "金块"], ["coin", coins_v, "金币"]]:
		var ph := HBoxContainer.new(); ph.add_theme_constant_override("separation", 6)
		ph.tooltip_text = str(pair[2])
		var ic := Uw2UiIcons.make_icon(Uw2UiIcons.res_icon(str(pair[0])), 22)
		ic.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var vl := Label.new(); vl.text = _fmt_num(int(pair[1]))
		vl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		vl.add_theme_font_override("font", Uw2Theme.build_font(true))
		vl.add_theme_font_size_override("font_size", 17)
		vl.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
		ph.add_child(ic); ph.add_child(vl); cur_row.add_child(ph)
	mcol.add_child(cur_row)
	top_h.add_child(mcol)
	top_ab["box"].add_child(top_h)
	left.add_child(top_ab["panel"])

	var fame_ab := Uw2WorkbenchShell.make_action_box(8)
	var fb: VBoxContainer = fame_ab["box"]
	var fh := Label.new(); fh.text = b.cap_msg(Uw2MessageId.HERO_INFO_FAME)
	fh.add_theme_font_override("font", Uw2Theme.build_font(true))
	fh.add_theme_font_size_override("font_size", 12); fh.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	fb.add_child(fh)
	var fame_icons := ["scale", "swords", "spyglass"]
	var fame_vals := [int(hd.get("tradeFame", 0)), int(hd.get("pirateFame", 0)), int(hd.get("adventureFame", 0))]
	for i in range(3):
		var flbl := Uw2TextUtil.clean_text(str(lab[i])) if i < lab.size() else ""
		var val := int(fame_vals[i])
		var item_v := VBoxContainer.new(); item_v.add_theme_constant_override("separation", 4)
		item_v.add_child(Uw2WorkbenchShell.make_kv_row(flbl, _fmt_num(val), Uw2Theme.INK_DARK, "", Uw2UiIcons.res_icon(fame_icons[i])))
		item_v.add_child(Uw2WorkbenchShell.make_bar(clampf(float(val) / float(Uw2Flags.MAX_FAME), 0.0, 1.0), "", 9))
		fb.add_child(item_v)
	left.add_child(fame_ab["panel"])

	var right_ab := Uw2WorkbenchShell.make_action_box(8)
	right_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var rb: VBoxContainer = right_ab["box"]
	var rh := Label.new(); rh.text = hdr_pair[1]
	rh.add_theme_font_override("font", Uw2Theme.build_font(true))
	rh.add_theme_font_size_override("font_size", 12); rh.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	rb.add_child(rh)
	var cs_v: Variant = hd.get("countryStanding", [])
	var cs_arr: Array = cs_v if cs_v is Array else []
	for i in range(Uw2WorldHelpers.TOTAL_COUNTRIES):
		var v := int(cs_arr[i]) if i < cs_arr.size() else 100
		var diff := v - 100
		var diff_txt := ("+%d" % diff) if diff > 0 else str(diff)
		var col := Uw2Theme.SUCCESS_GREEN if v >= 100 else Uw2Theme.DANGER_RED
		var item_v := VBoxContainer.new(); item_v.add_theme_constant_override("separation", 4)
		item_v.add_child(Uw2WorkbenchShell.make_kv_row(str(Uw2NameCatalog.COUNTRIES[i]), diff_txt, col, "", Uw2UiIcons.nation_crest(i), 18))
		item_v.add_child(Uw2WorkbenchShell.make_bar(clampf(float(v) / 200.0, 0.0, 1.0), "green" if v >= 100 else "red", 9))
		rb.add_child(item_v)

	split.add_child(left); split.add_child(right_ab["panel"])
	root.add_child(split)
	return shell
