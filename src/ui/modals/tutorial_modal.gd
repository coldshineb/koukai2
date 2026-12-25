class_name Uw2TutorialModal
extends RefCounted
## Tutorial modal

const TAB_SHORT := {
	"market": "交易所",
	"tavern": "酒馆",
	"shipyard": "造船厂",
	"wharf": "码头",
}


static func run_tutorial(parent: Control, on_close: Callable) -> Uw2WorkbenchShell:
	var tut := Uw2ColonyAssets.tutorial_data()
	var cats: Array = tut.get("categories", [])
	var tips_all: Array = tut.get("tips", [])
	var shell := Uw2WorkbenchShell.new("航海教程", "wide")
	parent.add_child(shell)
	shell.set_locked_body(true)
	shell.set_callbacks(func() -> void:
		shell.close()
		if on_close.is_valid(): on_close.call()
	)

	var sel_entries := []
	for _i in range(cats.size()): sel_entries.append(0)
	var state_box := {"cat": 0, "tip_filter": "", "scroll_ref": null, "scroll_v": 0, "prev_cat": -1}
	var redraw_box := [Callable()]
	shell.bind_cleanup(redraw_box)
	var redraw := func() -> void:
		if is_instance_valid(state_box["scroll_ref"]):
			state_box["scroll_v"] = (state_box["scroll_ref"] as ScrollContainer).scroll_vertical
		state_box["scroll_ref"] = null
		if int(state_box["prev_cat"]) != int(state_box["cat"]):
			state_box["scroll_v"] = 0
			state_box["prev_cat"] = int(state_box["cat"])
		if cats.is_empty():
			shell.clear_body()
			return
		var ci := clampi(int(state_box["cat"]), 0, cats.size())
		var tabs := []
		for i in range(cats.size()):
			var c: Dictionary = cats[i]
			var cid := str(c.get("id", ""))
			var sname := str(TAB_SHORT.get(cid, str(c.get("name", ""))))
			var cnt := (c.get("entries", []) as Array).size()
			var idx := i
			tabs.append({"label": "%s (%d)" % [sname, cnt], "active": i == ci, "on_click": func() -> void: state_box["cat"] = idx; redraw_box[0].call()})
		tabs.append({"label": "航海小贴士 (%d)" % tips_all.size(), "active": ci == cats.size(), "on_click": func() -> void: state_box["cat"] = cats.size(); redraw_box[0].call()})
		shell.set_tabs(tabs)
		shell.clear_body()

		if ci == cats.size():
			var inp := LineEdit.new()
			inp.placeholder_text = "输入关键词筛选（如：两点间贸易、单挑、水手比例、炮术、学者……）"
			inp.text = str(state_box["tip_filter"])
			shell.body_vbox.add_child(inp)
			var sc_t := Uw2WorkbenchShell.make_list_scroll(); var lst_t: VBoxContainer = sc_t["list"]
			lst_t.add_theme_constant_override("separation", 8)
			shell.body_vbox.add_child(sc_t["scroll"])
			var render_tips := func(flt: String) -> void:
				for ch in lst_t.get_children(): lst_t.remove_child(ch); ch.queue_free()
				var kw := flt.strip_edges().to_lower()
				var matched := 0
				for j in range(tips_all.size()):
					var t_s := str(tips_all[j])
					if not kw.is_empty() and t_s.to_lower().find(kw) < 0:
						continue
					matched += 1
					var rab := Uw2WorkbenchShell.make_action_box(4, true)
					var rrow := HBoxContainer.new(); rrow.add_theme_constant_override("separation", 10); rrow.alignment = BoxContainer.ALIGNMENT_BEGIN
					var n_pc := PanelContainer.new()
					n_pc.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
					n_pc.theme_type_variation = &"TutNumBadge"
					var nl := Label.new(); nl.text = str(j + 1); nl.custom_minimum_size = Vector2(20, 0); nl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
					nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 12)
					nl.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
					n_pc.add_child(nl)
					var tl := Label.new(); tl.text = t_s; tl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
					tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tl.add_theme_font_size_override("font_size", 14)
					rrow.add_child(n_pc); rrow.add_child(tl); rab["box"].add_child(rrow); lst_t.add_child(rab["panel"])
				if matched == 0:
					lst_t.add_child(Uw2WorkbenchShell.make_empty_box("没有匹配的小贴士。"))
			inp.text_changed.connect(func(nt: String) -> void: state_box["tip_filter"] = nt; render_tips.call(nt))
			render_tips.call(str(state_box["tip_filter"]))
			return

		var cur_cat: Dictionary = cats[ci]
		var entries: Array = cur_cat.get("entries", [])
		var ei := clampi(int(sel_entries[ci]), 0, maxi(0, entries.size() - 1))

		var split := Uw2WorkbenchShell.make_split(0.34)
		var lp := Uw2WorkbenchShell.make_pane("", 0.34)
		lp["root"].custom_minimum_size = Vector2(148, 0)
		var sc := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc["list"]
		for j in range(entries.size()):
			var ent: Dictionary = entries[j]
			var e_idx := j
			var is_act := j == ei
			var btn := Button.new()
			btn.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			btn.custom_minimum_size = Vector2(0, 38)
			btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
			btn.clip_text = true
			btn.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
			btn.text = "%d. %s" % [j + 1, str(ent.get("title", ""))]
			btn.theme_type_variation = &"TutListItemActive" if is_act else &"TutListItem"
			btn.set_meta("uw2_row_card", true)
			btn.set_meta("uw2_selected", is_act)
			Uw2Theme.set_interactive_cursor(btn, true)
			btn.pressed.connect(func() -> void: sel_entries[ci] = e_idx; redraw_box[0].call())
			lst.add_child(btn)
		lp["root"].add_child(sc["scroll"])
		state_box["scroll_ref"] = sc["scroll"]
		Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int(state_box["scroll_v"]))

		var rp := Uw2WorkbenchShell.make_pane("", 0.66)
		rp["root"].custom_minimum_size = Vector2(220, 0)
		var ab := Uw2WorkbenchShell.make_action_box(0)
		ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
		ab["panel"].size_flags_vertical = Control.SIZE_EXPAND_FILL
		ab["box"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
		ab["box"].size_flags_vertical = Control.SIZE_EXPAND_FILL

		# Only the article scrolls. Page controls stay at the bottom of the card.
		var reader_sc := ScrollContainer.new()
		reader_sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		reader_sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
		reader_sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		reader_sc.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
		var bx := VBoxContainer.new()
		bx.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		bx.add_theme_constant_override("separation", 10)
		reader_sc.add_child(bx)
		ab["box"].add_child(reader_sc)

		# Greeting bar matching .uw2-tut-greet (dark navy NPC badge + 3px gold left accent)
		var g_pc := PanelContainer.new()
		g_pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		g_pc.theme_type_variation = &"TutGreetCard"
		var g_hb := HBoxContainer.new(); g_hb.add_theme_constant_override("separation", 10); g_hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var npc_pc := PanelContainer.new()
		npc_pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		npc_pc.theme_type_variation = &"TutNpcBadge"
		var npc_l := Label.new(); npc_l.text = str(cur_cat.get("npc", ""))
		npc_l.add_theme_font_override("font", Uw2Theme.build_font(true)); npc_l.add_theme_font_size_override("font_size", 12)
		npc_l.add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_SOFT)
		npc_pc.add_child(npc_l)
		var gr_l := Label.new(); gr_l.text = "「%s」" % str(cur_cat.get("greeting", ""))
		gr_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL; gr_l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		gr_l.add_theme_font_size_override("font_size", 13); gr_l.add_theme_color_override("font_color", Uw2Theme.INK_BROWN)
		g_hb.add_child(npc_pc); g_hb.add_child(gr_l); g_pc.add_child(g_hb)
		bx.add_child(g_pc)

		if ei < entries.size():
			var ent_d: Dictionary = entries[ei]
			var tl := Label.new(); tl.text = str(ent_d.get("title", ""))
			tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			tl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			tl.add_theme_font_override("font", Uw2Theme.build_font(true)); tl.add_theme_font_size_override("font_size", 18)
			bx.add_child(tl)
			bx.add_child(Uw2WorkbenchShell.make_divider())
			var rtl := RichTextLabel.new()
			rtl.bbcode_enabled = true
			rtl.fit_content = true
			rtl.scroll_active = false
			rtl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
			rtl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			rtl.custom_minimum_size = Vector2(0, 48)
			rtl.add_theme_font_override("normal_font", Uw2Theme.build_font(false))
			rtl.add_theme_font_override("bold_font", Uw2Theme.build_font(true))
			rtl.add_theme_font_size_override("normal_font_size", 15)
			rtl.add_theme_font_size_override("bold_font_size", 15)
			rtl.add_theme_constant_override("line_separation", 8)
			rtl.add_theme_color_override("default_color", Uw2Theme.INK_DARK)
			var bb := ""
			for seg_v in ent_d.get("segments", []):
				var seg: Dictionary = seg_v
				var txt := str(seg.get("t", "")).replace("[", "[lb]")
				bb += ("[color=#a9382b][b]%s[/b][/color]" % txt) if bool(seg.get("hi", false)) else txt
			rtl.text = bb
			bx.add_child(rtl)

			ab["box"].add_child(Uw2WorkbenchShell.make_divider())
			var nav := HBoxContainer.new(); nav.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			nav.add_theme_constant_override("separation", 10); nav.alignment = BoxContainer.ALIGNMENT_CENTER
			var prev_b := Button.new(); prev_b.text = "← 上一篇"; prev_b.disabled = ei <= 0; Uw2WorkbenchShell.style_btn(prev_b)
			prev_b.add_theme_font_override("font", Uw2Theme.build_symbol_font(true))
			prev_b.pressed.connect(func() -> void: sel_entries[ci] = ei - 1; redraw_box[0].call())
			var cnt_l := Label.new(); cnt_l.text = "%d / %d" % [ei + 1, entries.size()]
			cnt_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL; cnt_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			cnt_l.add_theme_font_size_override("font_size", 13); cnt_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			var next_b := Button.new(); next_b.text = "下一篇 →"; next_b.disabled = ei >= entries.size() - 1; Uw2WorkbenchShell.style_btn(next_b)
			next_b.add_theme_font_override("font", Uw2Theme.build_symbol_font(true))
			next_b.pressed.connect(func() -> void: sel_entries[ci] = ei + 1; redraw_box[0].call())
			nav.add_child(prev_b); nav.add_child(cnt_l); nav.add_child(next_b)
			ab["box"].add_theme_constant_override("separation", 9)
			ab["box"].add_child(nav)
		rp["root"].add_child(ab["panel"])
		split.add_child(lp["root"]); split.add_child(rp["root"])
		shell.body_vbox.add_child(split)

	redraw_box[0] = func() -> void: redraw.call()
	redraw.call()
	return shell
