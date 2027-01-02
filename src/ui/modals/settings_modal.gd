class_name Uw2SettingsModal
extends RefCounted
## Settings modal

static func _settings_preset_label(prefs: Uw2Prefs) -> String:
	match prefs.detect_graphics_preset():
		"low": return "低"
		"medium": return "中"
		"high": return "高"
		_: return "自定义"

static func _settings_scale_badge(prefs: Uw2Prefs) -> String:
	match prefs.ui_scale:
		"auto": return "自动"
		"1": return "100%"
		"1.25": return "125%"
		"1.5": return "150%"
		"1.75": return "175%"
		"2": return "200%"
		_: return "自动"

static func _make_settings_nav_item(spec: Array, active_tab: Array, is_compact: bool, refresh: Callable) -> Control:
	var tid: String = str(spec[0])
	var is_act: bool = (tid == str(active_tab[0]))
	var nb := Button.new()
	nb.theme_type_variation = &"SettingsNavButtonActive" if is_act else &"SettingsNavButton"
	nb.set_meta("uw2_no_hover_fx", true)
	nb.text = ""
	nb.focus_mode = Control.FOCUS_NONE
	nb.custom_minimum_size = Vector2(0, 34 if is_compact else 40)
	nb.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	nb.pressed.connect(func() -> void:
		if str(active_tab[0]) != tid:
			active_tab[0] = tid
			refresh.call()
	)
	var n_row := HBoxContainer.new()
	n_row.add_theme_constant_override("separation", 6 if is_compact else 8)
	n_row.alignment = BoxContainer.ALIGNMENT_CENTER if is_compact else BoxContainer.ALIGNMENT_BEGIN
	n_row.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var ico := Uw2VectorIcon.new(str(spec[2]), Vector2(14, 14) if is_compact else Vector2(15, 15), Uw2Theme.GOLD_BRIGHT if is_act else Uw2Theme.INK_MUTED)
	ico.size_flags_vertical = Control.SIZE_SHRINK_CENTER; ico.mouse_filter = Control.MOUSE_FILTER_IGNORE
	n_row.add_child(ico)
	var n_lbl := Label.new()
	n_lbl.text = str(spec[1])
	if not is_compact:
		n_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	n_lbl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	n_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	n_lbl.add_theme_font_size_override("font_size", 13)
	n_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT if is_act else Uw2Theme.INK_MUTED)
	n_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	n_row.add_child(n_lbl)
	var btxt: String = str(spec[3])
	if not btxt.is_empty():
		var bpc := PanelContainer.new()
		bpc.mouse_filter = Control.MOUSE_FILTER_IGNORE
		bpc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		bpc.theme_type_variation = &"SettingsNavBadgeActive" if is_act else &"SettingsNavBadge"
		var bl := Label.new(); bl.text = btxt
		bl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		bl.add_theme_font_override("font", Uw2Theme.build_font(true)); bl.add_theme_font_size_override("font_size", 11)
		bl.add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT if is_act else Uw2Theme.SECTION_GOLD)
		bl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		bpc.add_child(bl); n_row.add_child(bpc)
	if is_compact:
		var slot := MarginContainer.new()
		slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		slot.custom_minimum_size = Vector2(0, 34); slot.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		nb.size_flags_horizontal = Control.SIZE_EXPAND_FILL; nb.size_flags_vertical = Control.SIZE_EXPAND_FILL
		slot.add_child(nb)
		var nb_pad := MarginContainer.new()
		nb_pad.mouse_filter = Control.MOUSE_FILTER_IGNORE
		nb_pad.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; nb_pad.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		nb_pad.add_theme_constant_override("margin_left", 10); nb_pad.add_theme_constant_override("margin_right", 10)
		nb_pad.add_theme_constant_override("margin_top", 5); nb_pad.add_theme_constant_override("margin_bottom", 5)
		nb_pad.add_child(n_row); slot.add_child(nb_pad)
		return slot
	n_row.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	n_row.offset_left = 12; n_row.offset_right = -10
	nb.add_child(n_row)
	return nb

static func _render_settings_general(vb: VBoxContainer, prefs: Uw2Prefs, audio: Uw2AudioManager, apply_scale_now: Callable, on_changed: Callable, refresh: Callable) -> void:
	var h_lbl := Label.new(); h_lbl.text = "显示与音频"
	h_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); h_lbl.add_theme_font_size_override("font_size", 17)
	vb.add_child(h_lbl); vb.add_child(Uw2WorkbenchShell.make_divider())

	var sec1 := _make_settings_section(12)
	_add_choice_row(sec1["box"], "音乐版本", "", [["ps1", "PS1版"], ["cd30", "30周年CD"], ["pc98", "PC-98版"]], prefs.bgm_pack, func(v: String) -> void:
		prefs.bgm_pack = v
		if audio != null:
			audio.apply_prefs(prefs)
		prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	sec1["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_volume_row(sec1["box"], "音乐音量", prefs.bgm_volume, prefs.bgm_muted, func(vol: float, muted: bool) -> void:
		prefs.bgm_volume = vol; prefs.bgm_muted = muted
		if audio != null: audio.apply_prefs(prefs)
		prefs.save_prefs(); on_changed.call()
	)
	sec1["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_volume_row(sec1["box"], "音效音量", prefs.sfx_volume, prefs.sfx_muted, func(vol: float, muted: bool) -> void:
		prefs.sfx_volume = vol; prefs.sfx_muted = muted
		if audio != null: audio.apply_prefs(prefs)
		prefs.save_prefs(); on_changed.call()
	)
	if not Uw2Theme.is_mobile_os():
		var win_ref := vb.get_window()
		var is_fs_now := win_ref != null and (win_ref.mode == Window.MODE_FULLSCREEN or win_ref.mode == Window.MODE_EXCLUSIVE_FULLSCREEN)
		sec1["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
		_add_choice_row(sec1["box"], "显示模式", "", [["windowed", "窗口"], ["fullscreen", "全屏"]], "fullscreen" if is_fs_now else "windowed", func(v: String) -> void:
			Uw2Theme.set_window_fullscreen(vb.get_window(), v == "fullscreen")
			on_changed.call(); refresh.call()
		)
	sec1["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_choice_row(sec1["box"], "界面缩放", "", [["auto", "自动"], ["1", "100%"], ["1.25", "125%"], ["1.5", "150%"], ["1.75", "175%"], ["2", "200%"]], prefs.ui_scale, func(v: String) -> void:
		prefs.ui_scale = v; prefs.save_prefs(); apply_scale_now.call(); on_changed.call(); refresh.call()
	)
	sec1["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_choice_row(sec1["box"], "界面字体", "", [["serif", "思源宋体"], ["sans", "方正兰亭黑"]], prefs.font_family, func(v: String) -> void:
		prefs.font_family = v; prefs.save_prefs(); Uw2Theme.set_font_family(v, vb.get_tree()); on_changed.call(); refresh.call()
	)
	vb.add_child(sec1["panel"])

	var sec2 := _make_settings_section(12)
	var shdr := HBoxContainer.new(); shdr.alignment = BoxContainer.ALIGNMENT_CENTER
	var s2t := Label.new(); s2t.text = "画面与特效"; s2t.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	s2t.add_theme_font_override("font", Uw2Theme.build_font(true))
	s2t.add_theme_font_size_override("font_size", 13); s2t.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	shdr.add_child(s2t); shdr.add_child(Uw2WorkbenchShell.make_pill(_settings_preset_label(prefs)))
	sec2["box"].add_child(shdr); sec2["box"].add_child(Uw2WorkbenchShell.make_divider())
	_add_choice_row(sec2["box"], "画质预设", "", [["low", "低"], ["medium", "中"], ["high", "高"], ["custom", "自定义"]], prefs.detect_graphics_preset(), func(v: String) -> void:
		if v != "custom":
			prefs.apply_graphics_preset(v); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	sec2["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_choice_row(sec2["box"], "渲染清晰度", "", [["1", "1x"], ["1.5", "1.5x"], ["2", "2x"]], prefs.graphics_resolution, func(v: String) -> void:
		prefs.graphics_resolution = v; prefs.graphics_quality = prefs.detect_graphics_preset(); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	sec2["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_choice_row(sec2["box"], "阴影与遮蔽", "", [["off", "关"], ["low", "简"], ["high", "高"]], prefs.graphics_shadow, func(v: String) -> void:
		prefs.graphics_shadow = v; prefs.graphics_quality = prefs.detect_graphics_preset(); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	sec2["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_choice_row(sec2["box"], "大气与光效", "", [["off", "关"], ["low", "轻"], ["high", "全开"]], prefs.graphics_atmosphere, func(v: String) -> void:
		prefs.graphics_atmosphere = v; prefs.graphics_quality = prefs.detect_graphics_preset(); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	sec2["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_choice_row(sec2["box"], "后期特效", "", [["off", "关"], ["low", "轻"], ["high", "全开"]], prefs.graphics_postfx, func(v: String) -> void:
		prefs.graphics_postfx = v; prefs.graphics_quality = prefs.detect_graphics_preset(); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	vb.add_child(sec2["panel"])

static func _render_settings_rules(vb: VBoxContainer, prefs: Uw2Prefs, on_cnt: int, on_changed: Callable, refresh: Callable) -> void:
	var rhead := HBoxContainer.new(); rhead.alignment = BoxContainer.ALIGNMENT_CENTER
	var rl := Label.new(); rl.text = "规则与修复"; rl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rl.add_theme_font_override("font", Uw2Theme.build_font(true)); rl.add_theme_font_size_override("font_size", 17)
	var rbtn := Button.new(); rbtn.text = "恢复默认"; Uw2WorkbenchShell.style_btn(rbtn, false, true)
	rbtn.pressed.connect(func() -> void:
		prefs.fix_pirate_chase = true; prefs.fix_delegate_route = true; prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	rhead.add_child(rl); rhead.add_child(rbtn); vb.add_child(rhead)
	vb.add_child(Uw2WorkbenchShell.make_divider())
	var sec := _make_settings_section(12)
	var shdr := HBoxContainer.new(); shdr.alignment = BoxContainer.ALIGNMENT_CENTER
	var st1 := Label.new(); st1.text = "体验修复"; st1.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	st1.add_theme_font_override("font", Uw2Theme.build_font(true))
	st1.add_theme_font_size_override("font_size", 13); st1.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	shdr.add_child(st1); shdr.add_child(Uw2WorkbenchShell.make_pill("%d/2" % on_cnt))
	sec["box"].add_child(shdr); sec["box"].add_child(Uw2WorkbenchShell.make_divider())
	_add_choice_row(sec["box"], "海盗追踪与脱战优化", "", [["1", "开"], ["0", "关"]], "1" if prefs.fix_pirate_chase else "0", func(v: String) -> void:
		prefs.fix_pirate_chase = (v == "1"); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	sec["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	_add_choice_row(sec["box"], "委任路线优化", "", [["1", "开"], ["0", "关"]], "1" if prefs.fix_delegate_route else "0", func(v: String) -> void:
		prefs.fix_delegate_route = (v == "1"); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	vb.add_child(sec["panel"])

static func _render_settings_about(vb: VBoxContainer, parent: Control, prefs: Uw2Prefs, on_changed: Callable, refresh: Callable) -> void:
	var bl := Label.new(); bl.text = "版本与更新"
	bl.add_theme_font_override("font", Uw2Theme.build_font(true)); bl.add_theme_font_size_override("font_size", 17)
	vb.add_child(bl); vb.add_child(Uw2WorkbenchShell.make_divider())
	var bi := Uw2Updater.get_build_info()
	var vcard := PanelContainer.new(); vcard.theme_type_variation = &"SettingsVersionCard"
	var vrow := HBoxContainer.new(); vrow.add_theme_constant_override("separation", 16); vrow.alignment = BoxContainer.ALIGNMENT_CENTER
	var vl := VBoxContainer.new(); vl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; vl.add_theme_constant_override("separation", 3)
	var vt := Label.new(); vt.text = "当前版本：%s" % Uw2Updater.get_build_badge_label(bi)
	vt.add_theme_font_override("font", Uw2Theme.build_font(true)); vt.add_theme_font_size_override("font_size", 14); vt.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var vh := Label.new()
	vh.text = "%s · v%s" % [Uw2Updater.format_build_timestamp(str(bi.get("builtAt", ""))), str(bi.get("version", "0.1.0"))]
	vh.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; vh.add_theme_font_size_override("font_size", 11); vh.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	vl.add_child(vt); vl.add_child(vh)
	var chk_btn := Button.new(); chk_btn.text = "检查更新"; Uw2WorkbenchShell.style_btn(chk_btn, true)
	chk_btn.pressed.connect(func() -> void: Uw2UpdateModal.open(parent, prefs))
	vrow.add_child(vl); vrow.add_child(chk_btn); vcard.add_child(vrow); vb.add_child(vcard)
	var sec := _make_settings_section(12)
	_add_choice_row(sec["box"], "启动时检查更新", "", [["1", "开"], ["0", "关"]], "1" if prefs.auto_check_update else "0", func(v: String) -> void:
		prefs.auto_check_update = (v == "1"); prefs.save_prefs(); on_changed.call(); refresh.call()
	)
	vb.add_child(sec["panel"])

static func open_settings_modal(
	parent: Control,
	prefs: Uw2Prefs,
	audio: Uw2AudioManager,
	on_changed: Callable,
	on_closed: Callable = Callable()
) -> void:
	var sh := Uw2WorkbenchShell.new("设置", "md", "", true)
	sh.set_preferred_size(Vector2(760, 520))
	sh.set_banner_visible(false)
	sh.body_pad.set_meta("uw2_zero_pad", true)
	sh.body_pad.add_theme_constant_override("margin_left", 0)
	sh.body_pad.add_theme_constant_override("margin_right", 0)
	sh.body_pad.add_theme_constant_override("margin_top", 0)
	sh.body_pad.add_theme_constant_override("margin_bottom", 0)
	parent.add_child(sh)
	if on_closed.is_valid():
		sh.closed_modal.connect(on_closed, CONNECT_ONE_SHOT)
	sh.set_locked_body(true)

	var layout_box := BoxContainer.new()
	layout_box.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	layout_box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	layout_box.add_theme_constant_override("separation", 0)
	sh.body_vbox.add_child(layout_box)
	var rail := PanelContainer.new()
	layout_box.add_child(rail)

	var sc := ScrollContainer.new()
	sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	layout_box.add_child(sc)
	var sc_pad := MarginContainer.new(); sc_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sc.add_child(sc_pad)
	var vb := VBoxContainer.new(); vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL; vb.add_theme_constant_override("separation", 14)
	sc_pad.add_child(vb)

	var active_tab := ["general"]
	var apply_scale_now := func() -> void:
		var win := parent.get_window()
		if win != null:
			win.content_scale_factor = Uw2Theme.resolve_ui_scale_factor(prefs.ui_scale, win.size)

	var prev_rendered_tab := [""]
	var render_tab := [Callable()]
	sh.bind_cleanup(render_tab)
	render_tab[0] = func() -> void:
		var same_tab := str(active_tab[0]) == str(prev_rendered_tab[0])
		var saved_v := sc.scroll_vertical if same_tab else 0
		prev_rendered_tab[0] = str(active_tab[0])
		# A scale change can switch between the left rail and the top strip
		# while this same window is still open.
		var vp := sh.get_viewport_rect().size
		var is_compact := vp.x <= 760.0 or vp.y < 520.0
		layout_box.vertical = is_compact
		for ch in rail.get_children():
			rail.remove_child(ch)
			ch.queue_free()
		rail.theme_type_variation = &"SettingsTopRail" if is_compact else &"SettingsRail"
		rail.custom_minimum_size.x = 0 if is_compact else 196
		rail.size_flags_horizontal = Control.SIZE_EXPAND_FILL if is_compact else Control.SIZE_FILL
		rail.size_flags_vertical = Control.SIZE_SHRINK_BEGIN if is_compact else Control.SIZE_EXPAND_FILL
		var nav := BoxContainer.new()
		nav.vertical = not is_compact
		nav.add_theme_constant_override("separation", 6)
		if is_compact:
			var nav_sc := ScrollContainer.new()
			nav_sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			nav_sc.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
			nav_sc.custom_minimum_size.y = 38
			rail.add_child(nav_sc)
			nav_sc.add_child(nav)
		else:
			rail.add_child(nav)
		for side in ["left", "right"]:
			sc_pad.add_theme_constant_override("margin_" + side, 14 if is_compact else 22)
		for side in ["top", "bottom"]:
			sc_pad.add_theme_constant_override("margin_" + side, 12 if is_compact else 18)
		var on_cnt := (1 if prefs.fix_pirate_chase else 0) + (1 if prefs.fix_delegate_route else 0)
		var nav_specs := [
			["general", "显示与音频", "monitor", _settings_scale_badge(prefs)],
			["rules", "规则与修复", "sliders", "%d/2" % on_cnt],
			["assist", "辅助工具", "title_compass", "已开启" if prefs.expedition_console else "关闭"],
			["about", "版本与更新", "info_circle", ""],
		]
		for spec in nav_specs:
			nav.add_child(_make_settings_nav_item(spec, active_tab, is_compact, render_tab[0]))
		for ch in vb.get_children():
			vb.remove_child(ch); ch.queue_free()
		match active_tab[0]:
			"general":
				_render_settings_general(vb, prefs, audio, apply_scale_now, on_changed, render_tab[0])
			"rules":
				_render_settings_rules(vb, prefs, on_cnt, on_changed, render_tab[0])
			"assist":
				var al := Label.new(); al.text = "辅助工具"
				al.add_theme_font_override("font", Uw2Theme.build_font(true)); al.add_theme_font_size_override("font_size", 17)
				vb.add_child(al); vb.add_child(Uw2WorkbenchShell.make_divider())
				var sec := _make_settings_section(12)
				_add_choice_row(sec["box"], "航海统筹面板", "F8", [["1", "开"], ["0", "关"]], "1" if prefs.expedition_console else "0", func(v: String) -> void:
					prefs.expedition_console = (v == "1"); prefs.save_prefs(); on_changed.call(); render_tab[0].call()
				)
				vb.add_child(sec["panel"])
			"about":
				_render_settings_about(vb, parent, prefs, on_changed, render_tab[0])
		Uw2WorkbenchShell.restore_scroll_pos(sc, saved_v)

	render_tab[0].call()

static func _make_settings_section(sep: int = 12) -> Dictionary:
	var ab := Uw2WorkbenchShell.make_action_box(sep)
	var pc: PanelContainer = ab["panel"]
	pc.theme_type_variation = &"SettingsSection"
	return ab

static func _add_choice_row(parent: VBoxContainer, label_txt: String, hint_txt: String, opts: Array, cur_val: String, on_pick: Callable) -> void:
	var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 12); row.alignment = BoxContainer.ALIGNMENT_CENTER
	var lwrap := VBoxContainer.new(); lwrap.size_flags_horizontal = Control.SIZE_EXPAND_FILL; lwrap.add_theme_constant_override("separation", 2)
	var lbl := Label.new(); lbl.text = label_txt
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 14); lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	lwrap.add_child(lbl)
	if not hint_txt.is_empty():
		var hl := Label.new(); hl.text = hint_txt; hl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		hl.add_theme_font_size_override("font_size", 11); hl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		lwrap.add_child(hl)
	row.add_child(lwrap)

	var labels: Array = []
	var vals: Array = []
	var active_idx := 0
	for i in range(opts.size()):
		vals.append(str(opts[i][0]))
		labels.append(str(opts[i][1]))
		if str(opts[i][0]) == cur_val:
			active_idx = i
	var seg := Uw2WorkbenchShell.make_seg_group(labels, active_idx, func(idx: int) -> void:
		if idx >= 0 and idx < vals.size():
			on_pick.call(str(vals[idx]))
	)
	row.add_child(seg)
	parent.add_child(row)

static func _add_volume_row(parent: VBoxContainer, label_txt: String, init_vol: float, init_muted: bool, on_update: Callable) -> void:
	var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 10); row.alignment = BoxContainer.ALIGNMENT_CENTER
	var lbl := Label.new(); lbl.text = label_txt
	lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 14); lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	row.add_child(lbl)

	var state := [clampf(init_vol, 0.0, 1.0), init_muted, false] # [vol, muted, syncing]
	var mute_btn := Button.new()
	mute_btn.focus_mode = Control.FOCUS_NONE
	mute_btn.custom_minimum_size = Vector2(54, 28)
	var sl := HSlider.new()
	sl.min_value = 0.0; sl.max_value = 100.0; sl.step = 1.0
	sl.custom_minimum_size = Vector2(180, 22)
	sl.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	sl.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	var pct_lbl := Label.new()
	pct_lbl.custom_minimum_size = Vector2(40, 0)
	pct_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	pct_lbl.add_theme_font_size_override("font_size", 13)
	pct_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)

	var sync_visuals := func() -> void:
		var muted_now: bool = bool(state[1])
		var vol_now: float = float(state[0])
		state[2] = true
		sl.value = 0.0 if muted_now else roundf(vol_now * 100.0)
		state[2] = false
		mute_btn.text = "静音" if muted_now else "开"
		Uw2WorkbenchShell.style_btn(mute_btn, not muted_now, true)
		pct_lbl.text = "%d%%" % int(roundf(0.0 if muted_now else vol_now * 100.0))

	sync_visuals.call()
	mute_btn.pressed.connect(func() -> void:
		state[1] = not bool(state[1])
		sync_visuals.call()
		on_update.call(float(state[0]), bool(state[1]))
	)
	sl.value_changed.connect(func(v: float) -> void:
		if bool(state[2]):
			return
		var nv := clampf(v / 100.0, 0.0, 1.0)
		state[0] = nv
		state[1] = nv <= 0.001
		sync_visuals.call()
		on_update.call(nv, bool(state[1]))
	)
	row.add_child(mute_btn)
	row.add_child(sl)
	row.add_child(pct_lbl)
	parent.add_child(row)
