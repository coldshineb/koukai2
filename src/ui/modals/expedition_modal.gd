class_name Uw2ExpeditionModal
extends RefCounted
## Full 1:1 Expedition Console ("航海统筹面板" / 修改器) covering all 9 tabs from :
## 0:港口传送 1:港口经济 2:未发现村落 3:主角与金币 4:随身宝物 5:外交与人物 6:航海家与舰队 7:船舰与积载 8:探索·天时·调试

const TAB_DEFS := [
	["ports", "港口传送"],
	["economy", "港口经济"],
	["villages", "未发现村落"],
	["hero", "主角与金币"],
	["items", "随身宝物"],
	["diplomacy", "外交与人物"],
	["navigators", "航海家与舰队"],
	["ships", "船舰与积载"],
	["world_debug", "探索·天时·调试"],
]

static var _shared_state: Dictionary = {
	"active_tab": 0,
	"port_search": "",
	"port_filter": "all",
	"eco_port_id": 0,
	"eco_has_picked": false,
	"eco_search": "",
	"eco_show_region_prices": false,
	"village_search": "",
	"village_filter": "unfound_active",
	"selected_village_key": null,
	"item_slot": 0,
	"item_search": "",
	"item_kind_filter": "all",
	"dip_sub": "countries",
	"dip_country": 0,
	"barmaid_search": "",
	"nav_search": "",
	"nav_filter": "party",
	"selected_person_id": 0,
	"ship_filter": "fleet",
	"selected_ship_slot": 0,
	"new_ship_type": 0,
	"debug_sub": "time_explore",
	"fleet_only_active": true,
	"selected_fleet_id": 1,
	"log_search": "",
	"unlock_danger_debug": false,
}

static func open(
	parent: Control,
	st: Uw2GameState,
	art: Uw2ArtRegistry,
	msgs: Uw2Messages,
	on_sync: Callable,
	opts: Dictionary = {}
) -> Uw2WorkbenchShell:
	var sh := Uw2WorkbenchShell.new("航海统筹面板", "wide", "", true)
	sh.set_preferred_size(Vector2(1080, 652))
	parent.add_child(sh)

	if opts.has("initial_tab"):
		_shared_state["active_tab"] = clampi(int(opts["initial_tab"]), 0, TAB_DEFS.size() - 1)

	var status_pill := sh.add_header_pill("")
	var fold_btn := Button.new()
	fold_btn.text = "收起"
	fold_btn.custom_minimum_size = Vector2(56, 27)
	Uw2WorkbenchShell._style_header_btn(fold_btn)
	sh.header_right.add_child(fold_btn)
	sh.header_right.move_child(fold_btn, maxi(0, sh.close_btn.get_index()))
	var on_fold_changed: Callable = opts.get("on_fold_changed", Callable())
	var fold_bar := PanelContainer.new()
	fold_bar.visible = false
	fold_bar.mouse_filter = Control.MOUSE_FILTER_STOP
	fold_bar.add_theme_stylebox_override("panel", Uw2Shell.make_hud_pill_panel_style())
	var frow := HBoxContainer.new()
	frow.add_theme_constant_override("separation", 0)
	frow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	fold_bar.add_child(frow)
	var sans_bold := Uw2Theme._get_raw_family_font("sans", true)
	var ft_pad := MarginContainer.new()
	ft_pad.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ft_pad.add_theme_constant_override("margin_left", 9)
	ft_pad.add_theme_constant_override("margin_right", 8)
	var ft_lbl := Label.new()
	ft_lbl.text = "航海统筹"
	ft_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	if sans_bold != null:
		ft_lbl.add_theme_font_override("font", sans_bold)
	ft_lbl.add_theme_font_size_override("font_size", 12)
	ft_lbl.add_theme_color_override("font_color", Color("#f0e3c4"))
	ft_pad.add_child(ft_lbl)
	frow.add_child(ft_pad)
	var mk_fdiv := func() -> ColorRect:
		var d := ColorRect.new()
		d.custom_minimum_size = Vector2(1, 16)
		d.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		d.color = Color(0.722, 0.569, 0.263, 0.34)
		d.mouse_filter = Control.MOUSE_FILTER_IGNORE
		return d
	frow.add_child(mk_fdiv.call())
	var f_expand_btn := Button.new()
	f_expand_btn.focus_mode = Control.FOCUS_NONE
	f_expand_btn.text = "展开"
	f_expand_btn.custom_minimum_size = Vector2(44, 26)
	f_expand_btn.set_meta("uw2_no_hover_fx", true)
	if sans_bold != null:
		f_expand_btn.add_theme_font_override("font", sans_bold)
	f_expand_btn.add_theme_font_size_override("font_size", 12)
	f_expand_btn.add_theme_stylebox_override("normal", Uw2Shell._make_seg_btn_style(Color("#c8a258")))
	f_expand_btn.add_theme_stylebox_override("hover", Uw2Shell._make_seg_btn_style(Color("#dab66c")))
	f_expand_btn.add_theme_stylebox_override("pressed", Uw2Shell._make_seg_btn_style(Color("#b89143")))
	f_expand_btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	f_expand_btn.add_theme_color_override("font_color", Color("#161108"))
	f_expand_btn.add_theme_color_override("font_hover_color", Color("#161108"))
	f_expand_btn.add_theme_color_override("font_pressed_color", Color("#161108"))
	Uw2Theme.set_interactive_cursor(f_expand_btn, true)
	frow.add_child(f_expand_btn)
	frow.add_child(mk_fdiv.call())
	var f_close_btn := Button.new()
	f_close_btn.focus_mode = Control.FOCUS_NONE
	f_close_btn.text = "×"
	f_close_btn.custom_minimum_size = Vector2(28, 26)
	f_close_btn.set_meta("uw2_no_hover_fx", true)
	if sans_bold != null:
		f_close_btn.add_theme_font_override("font", sans_bold)
	f_close_btn.add_theme_font_size_override("font_size", 13)
	f_close_btn.add_theme_stylebox_override("normal", Uw2Shell._make_seg_btn_style(Color(0, 0, 0, 0)))
	f_close_btn.add_theme_stylebox_override("hover", Uw2Shell._make_seg_btn_style(Color(0.88, 0.42, 0.34, 0.30)))
	f_close_btn.add_theme_stylebox_override("pressed", Uw2Shell._make_seg_btn_style(Color(0.88, 0.42, 0.34, 0.45)))
	f_close_btn.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	f_close_btn.add_theme_color_override("font_color", Color("#ede0c2"))
	f_close_btn.add_theme_color_override("font_hover_color", Color("#fff6dc"))
	f_close_btn.add_theme_color_override("font_pressed_color", Color("#fff6dc"))
	Uw2Theme.set_interactive_cursor(f_close_btn, true)
	frow.add_child(f_close_btn)
	sh.add_child(fold_bar)

	var get_folded_pos: Callable = opts.get("get_folded_pos", Callable())
	var set_collapsed := func(want_fold: bool) -> void:
		var cur_fold := bool(sh.get_meta("uw2_collapsed", false))
		if want_fold == cur_fold:
			return
		sh.set_meta("uw2_collapsed", want_fold)
		if want_fold:
			if is_instance_valid(sh._dim):
				sh._dim.visible = false
			if is_instance_valid(sh._center_holder):
				sh._center_holder.visible = false
			sh.mouse_filter = Control.MOUSE_FILTER_IGNORE
			sh.z_index = 115
			fold_bar.position = (get_folded_pos.call() as Vector2) if get_folded_pos.is_valid() else Vector2(167.0, 116.0)
			fold_bar.reset_size()
			fold_bar.visible = true
			fold_btn.text = "展开"
			if on_fold_changed.is_valid():
				on_fold_changed.call(true)
			sh.leave_modal_stack()
		else:
			fold_bar.visible = false
			sh.z_index = 100
			sh.mouse_filter = Control.MOUSE_FILTER_STOP
			if is_instance_valid(sh._dim):
				sh._dim.visible = true
			if is_instance_valid(sh._center_holder):
				sh._center_holder.visible = true
			fold_btn.text = "收起"
			sh.set_preferred_size(Vector2(1080, 652))
			sh.enter_modal_stack()
			if on_fold_changed.is_valid():
				on_fold_changed.call(false)
	sh.set_meta("uw2_set_collapsed", set_collapsed)
	fold_btn.pressed.connect(func() -> void:
		set_collapsed.call(not bool(sh.get_meta("uw2_collapsed", false)))
	)
	f_expand_btn.pressed.connect(func() -> void:
		set_collapsed.call(false)
	)
	f_close_btn.pressed.connect(func() -> void:
		sh.close()
	)
	var on_toast: Callable = opts.get("on_toast", Callable())
	var port_scene: Uw2PortScene = opts.get("port_scene", null)
	var sea_scene: Uw2SeaScene = opts.get("sea_scene", null)

	var data_ver := [0]
	var tab_cache: Dictionary = {} # tab_idx -> {"node": VBoxContainer, "ver": int}
	var scroll_mem: Dictionary = {}

	var sync_header := func() -> void:
		var g := st.globals()
		var fl := Uw2WorldHelpers.hero_fleet(st)
		var yr := int(g.get("year", 21))
		var mo := int(g.get("month", 0))
		var dy := int(g.get("day", 0))
		var p_v: Variant = g.get("port", null)
		var compact_exp := Uw2WorkbenchShell.is_compact_global()
		if compact_exp:
			var port_short := Uw2ExpShared.get_port_name(st, int(p_v)) if p_v != null else str(Uw2ExpShared.format_lat_lon(int(fl.get("x", 0)), int(fl.get("y", 0)))["full"])
			Uw2WorkbenchShell.set_header_pill(status_pill, "%d/%d/%d · %s" % [1501 + yr, mo + 1, dy + 1, port_short])
		else:
			var port_txt := ("停泊：%s (#%d)" % [Uw2ExpShared.get_port_name(st, int(p_v)), int(p_v)]) if p_v != null else ("航行海域：%s" % str(Uw2ExpShared.format_lat_lon(int(fl.get("x", 0)), int(fl.get("y", 0)))["full"]))
			Uw2WorkbenchShell.set_header_pill(status_pill, "%d年%d月%d日 · %s" % [1501 + yr, mo + 1, dy + 1, port_txt])

	var sync_fn := func(msg: String = "") -> void:
		data_ver[0] = int(data_ver[0]) + 1
		sync_header.call()
		if on_sync.is_valid():
			on_sync.call()
		if not msg.is_empty():
			sh.set_toast(msg, true)
			if on_toast.is_valid():
				on_toast.call(msg)

	var render_box := [Callable()]
	sh.bind_cleanup(render_box)
	var build_tab := func(idx: int, container: VBoxContainer) -> void:
		var ctx := {
			"st": st,
			"art": art,
			"msgs": msgs,
			"port_scene": port_scene,
			"sea_scene": sea_scene,
			"gaiden_assets": opts.get("gaiden_assets", null),
			"state": _shared_state,
			"scroll_mem": scroll_mem,
			"refresh": func() -> void: render_box[0].call(true),
			"sync": sync_fn,
		}
		match idx:
			0: Uw2ExpPortsVillages.render_ports_tab(container, ctx)
			1: Uw2ExpEconomy.render_economy_tab(container, ctx)
			2: Uw2ExpPortsVillages.render_villages_tab(container, ctx)
			3: Uw2ExpHeroItems.render_hero_tab(container, ctx)
			4: Uw2ExpHeroItems.render_items_tab(container, ctx)
			5: Uw2ExpDiplomacy.render_diplomacy_tab(container, ctx)
			6: Uw2ExpNavigatorsShips.render_navigators_tab(container, ctx)
			7: Uw2ExpNavigatorsShips.render_ships_tab(container, ctx)
			8: Uw2ExpDebug.render_debug_tab(container, ctx)

	# Build the 9 compact tab buttons once and only update their active style on click
	var init_specs := []
	for i in range(TAB_DEFS.size()):
		var ti := i
		init_specs.append({
			"label": str(TAB_DEFS[i][1]),
			"active": i == clampi(int(_shared_state["active_tab"]), 0, TAB_DEFS.size() - 1),
			"on_click": func() -> void:
				if int(_shared_state["active_tab"]) == ti:
					return
				_shared_state["active_tab"] = ti
				render_box[0].call(false)
		})
	sh.set_tabs(init_specs, true)

	render_box[0] = func(force_rebuild: bool = false) -> void:
		sync_header.call()
		var active_idx := clampi(int(_shared_state["active_tab"]), 0, TAB_DEFS.size() - 1)
		for i in range(sh._tab_buttons.size()):
			var is_act := i == active_idx
			var tb := sh._tab_buttons[i]
			if bool(tb.get_meta("uw2_tab_active", false)) != is_act:
				tb.set_meta("uw2_tab_active", is_act)
				Uw2WorkbenchShell.style_tab_button(tb, is_act, true)

		for k in tab_cache.keys():
			var rec: Dictionary = tab_cache[k]
			var nd: Control = rec["node"]
			if is_instance_valid(nd):
				nd.visible = (int(k) == active_idx)

		var scope := "exp_tab:%d" % active_idx
		var cur_ver := int(data_ver[0])
		var cached: Dictionary = tab_cache.get(active_idx, {})
		var need_build := force_rebuild or cached.is_empty() or not is_instance_valid(cached.get("node", null)) or int(cached.get("ver", -1)) != cur_ver
		if not need_build:
			return

		var container: VBoxContainer
		if not cached.is_empty() and is_instance_valid(cached.get("node", null)):
			container = cached["node"]
			Uw2WorkbenchShell.save_subtree_scrolls(container, scroll_mem, scope)
			for ch in container.get_children():
				container.remove_child(ch)
				ch.queue_free()
		else:
			container = VBoxContainer.new()
			container.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			container.size_flags_vertical = Control.SIZE_EXPAND_FILL
			container.add_theme_constant_override("separation", 10)
			sh.body_vbox.add_child(container)
		container.visible = true
		build_tab.call(active_idx, container)
		tab_cache[active_idx] = {"node": container, "ver": cur_ver}
		if scroll_mem.has(scope):
			Uw2WorkbenchShell.restore_subtree_scrolls(container, scroll_mem, scope)

	render_box[0].call(true)
	return sh
