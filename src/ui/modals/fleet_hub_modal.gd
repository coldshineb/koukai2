class_name Uw2FleetHubModal
extends RefCounted
## Fleet hub

const FLEET_HUB_TABS := ["舰船整备", "舰队统筹"]
const CREW_POSTS := ["助手", "会计", "水手长"]
const FORMATION_TITLE := "队形变更"
const BELONGINGS_ACTIONS := ["佩戴", "使用"]

static func _open_confirm_dialog(parent: Control, text: String, yes_lbl: String = "确定", no_lbl: String = "取消", title: String = "确认", on_choice: Callable = Callable()) -> void:
	Uw2WorkbenchShell.show_confirm_modal(
		parent,
		title,
		text,
		yes_lbl,
		no_lbl,
		on_choice.bind(true) if on_choice.is_valid() else Callable(),
		on_choice.bind(false) if on_choice.is_valid() else Callable(),
		0.0,
		false,
		true,
		true
	)

static func _open_person_picker(parent: Control, cmd: Uw2CommandsLogic, title: String, pids: Array, on_pick: Callable, initial_pid: int = -1) -> void:
	Uw2PersonPickerModal.open(parent, cmd, title, pids, on_pick, "选择船员", initial_pid)

static func run_fleet_hub(parent: Control, cmd: Uw2CommandsLogic, on_panels: Callable, initial_tab: int = 0) -> Uw2WorkbenchShell:
	var b := cmd.b
	var st := b.st
	var m1b_raw := Uw2MenuItems.get_menu(Uw2Flags.MenuId["FLEET_MANAGEMENT"])
	var m1b: Array[String] = []
	for i in range(mini(6, m1b_raw.size())): m1b.append(Uw2TextUtil.clean_text(str(m1b_raw[i])))
	var stat_raw := Uw2MenuItems.get_menu(Uw2Flags.MenuId["SHIP_STAT_LABELS"])
	var stat_labels: Array[String] = []
	for i in range(mini(7, stat_raw.size())): stat_labels.append(Uw2TextUtil.clean_text(str(stat_raw[i])))

	var shell := Uw2WorkbenchShell.new("经营", "wide")
	parent.add_child(shell)
	var pool_pill := shell.add_header_pill("", "gold")
	pool_pill.visible = false

	var temp_lg := []; var temp_la := []
	for _i in range(9): temp_lg.append(null); temp_la.append(0)
	var has_ships := func() -> bool: return not b.fleet_slots().is_empty()
	var init_t := initial_tab if (initial_tab >= 0 and initial_tab < FLEET_HUB_TABS.size()) else (0 if bool(has_ships.call()) else 1)

	var state_box := {
		"tab": init_t,
		"sel_ship": 0,
		"pool": 0,
		"pool_morale": 0,
		"toast": "",
		"closing": false,
		"pinned_slots": {},
		"fm_order": [],
		"ship_scroll_ref": null,
		"ship_scroll_v": 0,
		"macro_scroll_ref": null,
		"macro_scroll_v": 0,
	}

	var has_temp_left := func() -> bool:
		for i in range(temp_lg.size()):
			if temp_lg[i] != null and int(temp_la[i]) > 0: return true
		return false

	var redraw_box := [Callable()]
	shell.bind_cleanup(redraw_box)

	var finish_close := func() -> void:
		b.fleet_recalc()
		shell.close()
		if on_panels.is_valid(): on_panels.call()

	var confirm_leftovers := func(message: String, accept: String, proceed: Callable) -> void:
		state_box["closing"] = true
		_open_confirm_dialog(parent, message, accept, "返回分配", "确认", func(ok: bool) -> void:
			state_box["closing"] = false
			if ok:
				proceed.call()
			elif int(state_box["tab"]) != 0:
				state_box["tab"] = 0
				redraw_box[0].call()
		)

	var try_close := func() -> void:
		if bool(state_box["closing"]): return
		if Uw2WorldHelpers.needs_command_ship(st):
			state_box["toast"] = b.cap_msg(Uw2MessageId.HERO_HAS_NO_COMMAND_SHIP)
			redraw_box[0].call()
			return
		var check_cargo := func() -> void:
			if bool(has_temp_left.call()):
				confirm_leftovers.call("积载暂存区尚有未装回船只的物资，未装入部分将被放弃。\n确定放弃剩余物资并关闭吗？", "放弃剩余", finish_close)
			else:
				finish_close.call()
		var p_cnt := int(state_box["pool"])
		if p_cnt > 0:
			confirm_leftovers.call("尚有 %d 名待命水手未分配至舰船，离开后将被解雇。\n确定解雇剩余水手并关闭吗？" % p_cnt, "解雇并关闭", check_cargo)
		else:
			check_cargo.call()

	shell.set_callbacks(try_close)

	var get_ships := func() -> Array:
		var fleet := b.fleet_slots(); var out := []
		for slot in fleet:
			var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot); var cs := st.crew_slot(slot)
			var cap_id := int(cs.get("captain", Uw2Flags.EMPTY_SLOT))
			if (cap_id & Uw2Flags.DOCKED_CAPTAIN) != 0: continue
			var ship := st.ship(int(sv.get("ship", 0)))
			out.append({
				"slot": slot, "name": Uw2TextUtil.clean_text(str(ship.get("name", ""))),
				"typeId": int(ship.get("type", 0)), "capId": cap_id,
				"capName": Uw2TextUtil.clean_text(str(st.person(cap_id).get("givenName", ""))),
				"crew": int(sv.get("crew", 0)), "maxCrew": int(ship.get("maxCrew", 0)),
				"dur": int(sv.get("durability", 0)), "maxDur": int(sv.get("maxDurability", 100)),
				"turn": int(sv.get("turn", 0)), "prop": int(sv.get("propulsion", 0)),
				"used": b.cargo_used(slot), "maxCargo": int(ship.get("maxCargo", 0)),
				"speed": (b.ship_speed(slot) + 1) >> 1,
				"navR": int(cs.get("navRatio", 25)), "lookR": int(cs.get("lookRatio", 50)),
			})
		return out

	var adjust_sailors := func(slot: int, delta: int) -> void:
		var cs := st.crew_slot(slot); var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
		var ship := st.ship(int(sv.get("ship", 0)))
		var cur := int(sv.get("crew", 0)); var max_c := int(ship.get("maxCrew", 0)); var mor := int(cs.get("morale", 0))
		var p_cnt := int(state_box["pool"]); var p_mor := int(state_box["pool_morale"])
		var nxt := clampi(cur + delta, 0, mini(cur + p_cnt, max_c))
		if nxt == cur: return
		(state_box["pinned_slots"] as Dictionary)[slot] = true
		sv["crew"] = nxt
		if nxt < cur:
			var cnt := cur - nxt
			@warning_ignore("integer_division")
			state_box["pool_morale"] = int((p_mor * p_cnt + mor * cnt) / (p_cnt + cnt))
			state_box["pool"] = p_cnt + cnt
			if nxt == 0: cs["morale"] = 0
		else:
			var cnt := nxt - cur
			@warning_ignore("integer_division")
			cs["morale"] = int((mor * cur + p_mor * cnt) / nxt)
			state_box["pool"] = p_cnt - cnt
			if int(state_box["pool"]) == 0: state_box["pool_morale"] = 0
		cs["loadTotal"] = b.load_total(slot)
		if int(state_box["pool"]) == 0 and not bool(has_temp_left.call()):
			(state_box["pinned_slots"] as Dictionary).clear()
		redraw_box[0].call()

	var redraw := func() -> void:
		if is_instance_valid(state_box["ship_scroll_ref"]):
			state_box["ship_scroll_v"] = (state_box["ship_scroll_ref"] as ScrollContainer).scroll_vertical
		if is_instance_valid(state_box["macro_scroll_ref"]):
			state_box["macro_scroll_v"] = (state_box["macro_scroll_ref"] as ScrollContainer).scroll_vertical
		state_box["ship_scroll_ref"] = null
		state_box["macro_scroll_ref"] = null
		var ships_live: bool = bool(has_ships.call())
		if int(state_box["tab"]) == 0 and not ships_live:
			state_box["tab"] = 1
		var p_cnt := int(state_box["pool"])
		pool_pill.visible = p_cnt > 0
		if p_cnt > 0:
			Uw2WorkbenchShell.set_header_pill(pool_pill, "%s: %d" % [Uw2PortRules.COMMAND_TEXT["slRest"], p_cnt])
		shell.set_toast(str(state_box["toast"]), str(state_box["toast"]).is_empty())
		var cur_tab := int(state_box["tab"])
		shell.set_tabs([
			{"label": FLEET_HUB_TABS[0], "active": cur_tab == 0, "disabled": not ships_live, "on_click": func() -> void: state_box["tab"] = 0; redraw_box[0].call()},
			{"label": FLEET_HUB_TABS[1], "active": cur_tab == 1, "disabled": false, "on_click": func() -> void: state_box["tab"] = 1; redraw_box[0].call()},
		])
		shell.clear_body()
		var ships: Array = get_ships.call()
		if cur_tab == 1:
			_render_fleet_macro_tab(parent, shell, cmd, ships, state_box, has_temp_left, redraw_box)
		else:
			_render_ship_prep_tab(parent, shell, cmd, ships, temp_lg, temp_la, m1b, stat_labels, state_box, has_temp_left, adjust_sailors, redraw_box)

	redraw_box[0] = func() -> void: redraw.call()
	redraw.call()
	return shell

static func _render_ship_prep_tab(parent: Control, shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic, ships: Array, temp_lg: Array, temp_la: Array, m1b: Array[String], stat_labels: Array[String], state_box: Dictionary, has_temp_left: Callable, adjust_sailors: Callable, redraw_box: Array) -> void:
	var b := cmd.b; var st := b.st
	if ships.is_empty():
		return
	state_box["sel_ship"] = clampi(int(state_box["sel_ship"]), 0, ships.size() - 1)
	var sel_idx := int(state_box["sel_ship"])
	var cur_ship: Dictionary = ships[sel_idx]

	var split := Uw2WorkbenchShell.make_split(0.28)
	var tot_crew := 0; var tot_max_crew := 0; var min_spd := 999; var tot_free := 0; var tot_max_c := 0
	for s in ships:
		tot_crew += int(s["crew"]); tot_max_crew += int(s["maxCrew"])
		min_spd = mini(min_spd, int(s["speed"]))
		var u := b.cargo_used(int(s["slot"])); tot_max_c += int(s["maxCargo"]); tot_free += maxi(0, int(s["maxCargo"]) - u)
	if min_spd == 999: min_spd = 0
	var p_cnt := int(state_box["pool"])
	var tot_free_val_lbl := Uw2Theme.make_label("总空余 %s" % Uw2WorkbenchShell.fmt_num(tot_free), 11, true, Uw2Theme.HUD_CREAM_TEXT)
	var lp_tp := Uw2WorkbenchShell.make_titled_panel("舰队船只 (%d 艘)" % ships.size(), tot_free_val_lbl, false, 0, true)
	var compact_fh := Uw2WorkbenchShell.is_compact_viewport(shell)
	var lp_panel: PanelContainer = lp_tp["panel"]
	lp_panel.size_flags_stretch_ratio = 0.72 if compact_fh else 0.62

	var sc := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc["list"]
	var left_cargo_refs: Array = []
	for i in range(ships.size()):
		var s: Dictionary = ships[i]; var idx := i
		var free_c := maxi(0, int(s["maxCargo"]) - int(s["used"]))
		var subtitle := "水手 %d/%d  %d节" % [int(s["crew"]), int(s["maxCrew"]), int(s["speed"])]
		var btn := Uw2WorkbenchShell.make_ship_list_row(b.art, int(s["typeId"]), "%d. %s" % [i + 1, str(s["name"])], i == 0, subtitle, "", i == sel_idx, func() -> void:
			if int(state_box["sel_ship"]) != idx:
				state_box["sel_ship"] = idx
				redraw_box[0].call()
		)
		var sub_l: Label = btn.get_meta("row_subtitle")
		left_cargo_refs.append({"slot": int(s["slot"]), "maxCargo": int(s["maxCargo"]), "crew": int(s["crew"]), "maxCrew": int(s["maxCrew"]), "speed": int(s["speed"]), "lbl": sub_l})
		lst.add_child(btn)
	lp_tp["box"].add_child(sc["scroll"])
	state_box["ship_scroll_ref"] = sc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int(state_box["ship_scroll_v"]))

	# Compact dark-navy bottom summary bar matching web .uw2-fleet-left-bottom
	var st_kinds := 0; var st_units := 0
	for i in range(temp_lg.size()):
		if temp_lg[i] != null and int(temp_la[i]) > 0: st_kinds += 1; st_units += int(temp_la[i])
	var sum_bar := PanelContainer.new()
	sum_bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sum_bar.theme_type_variation = &"FleetLeftBottom"
	var sum_vb := VBoxContainer.new(); sum_vb.add_theme_constant_override("separation", 2); sum_vb.alignment = BoxContainer.ALIGNMENT_CENTER
	var sum_l1 := Uw2Theme.make_label("总水手 %d/%d" % [tot_crew, tot_max_crew], 11, true, Uw2Theme.HUD_HEAD_GOLD)
	sum_l1.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	var staging_val_lbl := Uw2Theme.make_label("跨船暂存 %s" % (("%d种 %d" % [st_kinds, st_units]) if st_kinds > 0 else "空"), 11, true, Uw2Theme.HUD_HEAD_GOLD)
	staging_val_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	sum_vb.add_child(sum_l1); sum_vb.add_child(staging_val_lbl)
	sum_bar.add_child(sum_vb)
	lp_tp["box"].add_child(sum_bar)

	# Right pane: Top ship prep card (inset titled panel) + Bottom cargo editor (inset titled panel)
	var rp := Uw2WorkbenchShell.make_pane("", 1.66)
	var cslot := int(cur_ship["slot"]); var cname := str(cur_ship["name"])
	var btns_hb := HBoxContainer.new(); btns_hb.add_theme_constant_override("separation", 6); btns_hb.alignment = BoxContainer.ALIGNMENT_END
	var cap_btn := Button.new(); cap_btn.text = m1b[0] if m1b.size() > 0 else "船长变更"; Uw2WorkbenchShell.style_btn(cap_btn, false, true)
	cap_btn.pressed.connect(func() -> void:
		state_box["toast"] = ""
		_open_person_picker(parent, cmd, "选派「%s」船长" % cname, b.hero_and_crew(), func(pid: int) -> void:
			cmd.set_captain(cslot, pid); b.fleet_recalc(); redraw_box[0].call()
		, int(cur_ship["capId"]))
	)
	var scrap_btn := Button.new(); scrap_btn.text = m1b[4] if m1b.size() > 4 else "报废"; Uw2WorkbenchShell.style_btn(scrap_btn, false, true, true)
	var pinned := not (state_box["pinned_slots"] as Dictionary).is_empty() or int(state_box["pool"]) > 0 or bool(has_temp_left.call())
	scrap_btn.disabled = pinned or ships.size() <= 1 or int(cur_ship["capId"]) == st.hero_id()
	scrap_btn.pressed.connect(func() -> void:
		if int(cur_ship["capId"]) == st.hero_id():
			state_box["toast"] = b.cap_msg(Uw2MessageId.CANNOT_DISCARD_FLAGSHIP); redraw_box[0].call(); return
		_open_confirm_dialog(parent, b.cap_msg(Uw2MessageId.CONFIRM_DISCARD_SHIP, [cname]), "确定", "取消", "确认", func(ok: bool) -> void:
			if not ok: return
			b.remove_ship(cslot); b.compact_slots(); b.fleet_recalc()
			state_box["sel_ship"] = 0; state_box["toast"] = ""; redraw_box[0].call()
		)
	)
	btns_hb.add_child(cap_btn); btns_hb.add_child(scrap_btn)

	var hero_tp := Uw2WorkbenchShell.make_titled_panel(cname, btns_hb, true, 8)
	(hero_tp["panel"] as PanelContainer).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var hrow_h: HBoxContainer = hero_tp["head_row"]
	var title_node: Label = hrow_h.get_child(0) as Label
	title_node.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	if sel_idx == 0:
		var fp2 := Uw2WorkbenchShell.make_pill("旗舰", "gold")
		hrow_h.add_child(fp2); hrow_h.move_child(fp2, 1)
	var ssub := Uw2Theme.make_label("船长 %s" % str(cur_ship["capName"]), 12, false, Uw2Theme.INK_MUTED)
	ssub.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	hrow_h.add_child(ssub); hrow_h.move_child(ssub, 2 if sel_idx == 0 else 1)
	var hb_box: VBoxContainer = hero_tp["box"]

	# 2-col prep on desktop; stacked cleanly on compact mobile viewports so steppers never clip.
	var psplit: BoxContainer = VBoxContainer.new() if compact_fh else HBoxContainer.new()
	psplit.add_theme_constant_override("separation", 10 if compact_fh else 14)
	var s_col := VBoxContainer.new(); s_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL; s_col.size_flags_stretch_ratio = 0.85
	s_col.add_theme_constant_override("separation", 5 if compact_fh else 8)
	var s_lbl := Label.new(); s_lbl.text = "船体与载况"
	s_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	s_lbl.add_theme_font_size_override("font_size", 13); s_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	s_col.add_child(s_lbl)
	var stats_host: Container = GridContainer.new() if compact_fh else s_col
	if compact_fh:
		(stats_host as GridContainer).columns = 2
		stats_host.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		stats_host.add_theme_constant_override("h_separation", 14)
		stats_host.add_theme_constant_override("v_separation", 4)
		s_col.add_child(stats_host)
	var cargo_bar_box: Array = [null]
	var cargo_val_lbl: Label = null
	var stat_specs := [
		[stat_labels[0] if stat_labels.size() > 0 else "耐久", int(cur_ship["dur"]), maxi(1, int(cur_ship["maxDur"]))],
		[stat_labels[1] if stat_labels.size() > 1 else "转向", int(cur_ship["turn"]), 100],
		[stat_labels[2] if stat_labels.size() > 2 else "推进", int(cur_ship["prop"]), 100],
		[stat_labels[5] if stat_labels.size() > 5 else "积载", int(cur_ship["used"]), maxi(1, int(cur_ship["maxCargo"]))],
	]
	for sp_idx in range(stat_specs.size()):
		var sp: Array = stat_specs[sp_idx]
		var srow := HBoxContainer.new(); srow.add_theme_constant_override("separation", 5 if compact_fh else 8); srow.alignment = BoxContainer.ALIGNMENT_CENTER
		srow.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var kl := Label.new(); kl.text = str(sp[0]); kl.custom_minimum_size = Vector2(34 if compact_fh else 44, 0)
		kl.add_theme_font_size_override("font_size", 11 if compact_fh else 12); kl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var bar := Uw2WorkbenchShell.make_bar(clampf(float(int(sp[1])) / float(int(sp[2])), 0.0, 1.0), "", 6 if compact_fh else 7)
		bar.size_flags_horizontal = Control.SIZE_EXPAND_FILL; bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		var vl := Label.new(); vl.text = "%d/%d" % [int(sp[1]), int(sp[2])]; vl.custom_minimum_size = Vector2(40 if compact_fh else 54, 0)
		vl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		vl.add_theme_font_override("font", Uw2Theme.build_font(true)); vl.add_theme_font_size_override("font_size", 11 if compact_fh else 12)
		vl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		srow.add_child(kl); srow.add_child(bar); srow.add_child(vl)
		stats_host.add_child(srow)
		if sp_idx == 3:
			cargo_bar_box[0] = bar
			cargo_val_lbl = vl

	var vsep: Control = Uw2WorkbenchShell.make_dashed_divider() if compact_fh else ColorRect.new()
	if not compact_fh:
		(vsep as ColorRect).color = Color(0.24, 0.16, 0.09, 0.14); vsep.custom_minimum_size = Vector2(1, 0)

	var c_col := VBoxContainer.new(); c_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL; c_col.size_flags_stretch_ratio = 1.15
	c_col.add_theme_constant_override("separation", 6)
	var ctop := HBoxContainer.new(); ctop.add_theme_constant_override("separation", 6); ctop.alignment = BoxContainer.ALIGNMENT_CENTER
	var ctl := Label.new(); ctl.text = m1b[2] if m1b.size() > 2 else "水手编组"
	ctl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	ctl.add_theme_font_override("font", Uw2Theme.build_font(true))
	ctl.add_theme_font_size_override("font_size", 13); ctl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	ctop.add_child(ctl)
	var s_cur := int(cur_ship["crew"]); var s_max := int(cur_ship["maxCrew"])
	var crew_st := Uw2WorkbenchShell.make_stepper([
		{"label": "清零", "disabled": s_cur <= 0, "on_click": func() -> void: adjust_sailors.call(cslot, -s_cur)},
		{"label": "-10", "disabled": s_cur <= 0, "on_click": func() -> void: adjust_sailors.call(cslot, -10)},
		{"label": "-1", "disabled": s_cur <= 0, "on_click": func() -> void: adjust_sailors.call(cslot, -1)},
		{"label": "+1", "disabled": p_cnt <= 0 or s_cur >= s_max, "on_click": func() -> void: adjust_sailors.call(cslot, 1)},
		{"label": "+10", "disabled": p_cnt <= 0 or s_cur >= s_max, "on_click": func() -> void: adjust_sailors.call(cslot, 10)},
	], compact_fh)
	if compact_fh:
		for sb_v in crew_st.get_meta("step_buttons", []):
			(sb_v as Button).custom_minimum_size = Vector2(0, 22)
			(sb_v as Button).add_theme_font_size_override("font_size", 10)
	ctop.add_child(crew_st)
	c_col.add_child(ctop)

	var look_r := int(cur_ship["lookR"]); var nav_r := int(cur_ship["navR"]); var deck_r := maxi(0, 100 - nav_r - look_r)
	var s_crew := int(cur_ship["crew"])
	@warning_ignore("integer_division")
	var drv_p := int((look_r * s_crew) / 100)
	@warning_ignore("integer_division")
	var wat_p := int((nav_r * s_crew) / 100)
	var dck_p := maxi(0, s_crew - drv_p - wat_p)
	var r_idx := 0
	for rspec in [
		[Uw2PortRules.COMMAND_TEXT["rDrive"], look_r, drv_p, 0, 1],
		[Uw2PortRules.COMMAND_TEXT["rWatch"], nav_r, wat_p, 2, 3],
		[Uw2PortRules.COMMAND_TEXT["rDeck"], deck_r, dck_p, 4, 5],
	]:
		if r_idx > 0:
			c_col.add_child(Uw2WorkbenchShell.make_dashed_divider())
		r_idx += 1
		var pct := int(rspec[1]); var da := int(rspec[3]); var ia := int(rspec[4])
		var rrow := HBoxContainer.new(); rrow.add_theme_constant_override("separation", 8); rrow.alignment = BoxContainer.ALIGNMENT_CENTER
		var rl_k := Label.new(); rl_k.text = str(rspec[0]); rl_k.custom_minimum_size = Vector2(28, 0)
		rl_k.add_theme_font_size_override("font_size", 12); rl_k.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var rmid := VBoxContainer.new(); rmid.size_flags_horizontal = Control.SIZE_EXPAND_FILL; rmid.add_theme_constant_override("separation", 3)
		var rl_v := Label.new(); rl_v.text = "%d人 (%d%%)" % [int(rspec[2]), pct]
		rl_v.add_theme_font_override("font", Uw2Theme.build_font(true)); rl_v.add_theme_font_size_override("font_size", 12)
		rl_v.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		rmid.add_child(rl_v)
		rmid.add_child(Uw2WorkbenchShell.make_bar(clampf(float(pct) / 100.0, 0.0, 1.0), "", 5))
		rrow.add_child(rl_k); rrow.add_child(rmid)
		var ratio_st := Uw2WorkbenchShell.make_stepper([
			{"label": "清零", "disabled": pct <= 0, "on_click": func() -> void: cmd.step_ship_ratio(cslot, da, pct); redraw_box[0].call()},
			{"label": "-5", "disabled": pct <= 0, "on_click": func() -> void: cmd.step_ship_ratio(cslot, da, 5); redraw_box[0].call()},
			{"label": "-", "disabled": pct <= 0, "on_click": func() -> void: cmd.step_ship_ratio(cslot, da, 1); redraw_box[0].call()},
			{"label": "+", "disabled": pct >= 100, "on_click": func() -> void: cmd.step_ship_ratio(cslot, ia, 1); redraw_box[0].call()},
			{"label": "+5", "disabled": pct >= 100, "on_click": func() -> void: cmd.step_ship_ratio(cslot, ia, 5); redraw_box[0].call()},
		], compact_fh)
		if compact_fh:
			for sb_v in ratio_st.get_meta("step_buttons", []):
				(sb_v as Button).custom_minimum_size = Vector2(0, 22)
				(sb_v as Button).add_theme_font_size_override("font_size", 10)
		rrow.add_child(ratio_st)
		c_col.add_child(rrow)

	psplit.add_child(s_col); psplit.add_child(vsep); psplit.add_child(c_col)
	hb_box.add_child(psplit)
	rp["root"].add_child(hero_tp["panel"])

	# Inline cargo editor with shared temp_lg / temp_la staging pool (framed PanelBoxInset)
	var ed := Uw2ShipyardParts.make_cargo_ship_editor(b, temp_lg, temp_la, cslot, cname, {
		"title": "积载分配", "poolPrefix": "暂存:", "poolEmptyText": "空", "autoBtnLabel": "自动装回舰队",
		"beforeTransfer": func(sl: int) -> void: (state_box["pinned_slots"] as Dictionary)[sl] = true,
		"afterTransfer": func() -> void:
			if int(state_box["pool"]) == 0 and not bool(has_temp_left.call()):
				(state_box["pinned_slots"] as Dictionary).clear(),
		"onAutoFillDone": func(_m: int, _r: int) -> bool: redraw_box[0].call(); return true,
		"onMutate": func() -> void:
			b.fleet_recalc()
			var pinned_now := not (state_box["pinned_slots"] as Dictionary).is_empty() or int(state_box["pool"]) > 0 or bool(has_temp_left.call())
			if is_instance_valid(scrap_btn):
				scrap_btn.disabled = pinned_now or ships.size() <= 1 or int(cur_ship["capId"]) == st.hero_id()
			var t_free := 0
			for lc in left_cargo_refs:
				var lc_slot := int(lc["slot"]); var lc_max := int(lc["maxCargo"])
				var lc_used := b.cargo_used(lc_slot)
				var lc_free := maxi(0, lc_max - lc_used)
				t_free += lc_free
				if is_instance_valid(lc["lbl"]):
					(lc["lbl"] as Label).text = "水手 %d/%d  %d节" % [int(lc["crew"]), int(lc["maxCrew"]), int(lc["speed"])]
			if is_instance_valid(tot_free_val_lbl):
				tot_free_val_lbl.text = "总空余 %s" % Uw2WorkbenchShell.fmt_num(t_free)
			if is_instance_valid(staging_val_lbl):
				var sk := 0; var su := 0
				for ti in range(temp_lg.size()):
					if temp_lg[ti] != null and int(temp_la[ti]) > 0:
						sk += 1; su += int(temp_la[ti])
				staging_val_lbl.text = "跨船暂存 %s" % (("%d种 %d" % [sk, su]) if sk > 0 else "空")
			var cur_max_c := int(cur_ship["maxCargo"])
			var cur_used_c := b.cargo_used(cslot)
			if is_instance_valid(cargo_val_lbl):
				cargo_val_lbl.text = "%d/%d" % [cur_used_c, cur_max_c]
			if is_instance_valid(cargo_bar_box[0]) and cargo_bar_box[0] is ProgressBar:
				Uw2Theme.animate_bar_value(cargo_bar_box[0] as ProgressBar, clampf(float(cur_used_c) / float(maxi(1, cur_max_c)), 0.0, 1.0) * 100.0, 0.24),
	})
	ed.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rp["root"].add_child(ed)

	split.add_child(lp_panel); split.add_child(rp["root"])
	shell.body_vbox.add_child(split)

static func _render_fleet_macro_tab(parent: Control, shell: Uw2WorkbenchShell, cmd: Uw2CommandsLogic, ships: Array, state_box: Dictionary, has_temp_left: Callable, redraw_box: Array) -> void:
	var b := cmd.b; var st := b.st
	var sc := ScrollContainer.new(); sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	var macro := VBoxContainer.new(); macro.size_flags_horizontal = Control.SIZE_EXPAND_FILL; macro.add_theme_constant_override("separation", 10)
	sc.add_child(macro); shell.body_vbox.add_child(sc)
	state_box["macro_scroll_ref"] = sc
	Uw2WorkbenchShell.restore_scroll_pos(sc, int(state_box["macro_scroll_v"]))

	var compact_mc := Uw2WorkbenchShell.is_compact_viewport(shell)
	var top_split := Uw2WorkbenchShell.make_split(0.58 if compact_mc else 0.54)

	# 1. Formation Card
	var fm_ab := Uw2WorkbenchShell.make_titled_panel(FORMATION_TITLE, Uw2WorkbenchShell.make_pill("%d 艘" % ships.size()), true, 6 if compact_mc else 8)
	fm_ab["panel"].size_flags_stretch_ratio = 1.45 if compact_mc else 1.32
	if compact_mc:
		Uw2WorkbenchShell._set_panel_padding(fm_ab["body_pad"], Vector2i(6, 5))
	var fb: VBoxContainer = fm_ab["box"]

	var old_slots := b.fleet_slots()
	var pinned := not (state_box["pinned_slots"] as Dictionary).is_empty() or int(state_box["pool"]) > 0 or bool(has_temp_left.call())
	if old_slots.is_empty():
		fb.add_child(Uw2WorkbenchShell.make_empty_box("无在役舰船"))
	elif pinned:
		fb.add_child(Uw2WorkbenchShell.make_empty_box("请先完成当前舰船调配，再调整队形。"))
	else:
		var order: Array = state_box["fm_order"]
		if order.size() != old_slots.size():
			order = old_slots.duplicate()
			state_box["fm_order"] = order
		else:
			for s in old_slots:
				if not order.has(s): order = old_slots.duplicate(); state_box["fm_order"] = order; break
		if old_slots.size() == 1:
			fb.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(Uw2MessageId.ONLY_ONE_SHIP)))
		for i in range(order.size()):
			var slot := int(order[i])
			var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot); var cs := st.crew_slot(slot)
			var ship := st.ship(int(sv.get("ship", 0)))
			var cap_id := int(cs.get("captain", Uw2Flags.EMPTY_SLOT))
			var cap_name := "----" if (cap_id & Uw2Flags.DOCKED_CAPTAIN) != 0 else Uw2TextUtil.clean_text(str(st.person(cap_id).get("givenName", "")))
			var row_ab := Uw2WorkbenchShell.make_action_box(2 if compact_mc else 4, true)
			var rh := HBoxContainer.new(); rh.add_theme_constant_override("separation", 5 if compact_mc else 10); rh.alignment = BoxContainer.ALIGNMENT_CENTER
			# Circular rank badge .uw2-fm-rank (22x22 borderless pill, gold for flagship)
			var rank_pc := PanelContainer.new()
			rank_pc.custom_minimum_size = Vector2(18 if compact_mc else 22, 18 if compact_mc else 22)
			rank_pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			rank_pc.theme_type_variation = &"FleetRankBadgeFlag" if i == 0 else &"FleetRankBadge"
			var num_l := Label.new(); num_l.text = str(i + 1)
			num_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			num_l.size_flags_vertical = Control.SIZE_EXPAND_FILL
			num_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; num_l.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
			num_l.add_theme_font_override("font", Uw2Theme.build_font(true)); num_l.add_theme_font_size_override("font_size", 11 if compact_mc else 12)
			num_l.add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_DEEP if i == 0 else Uw2Theme.INK_SUBTLE)
			rank_pc.add_child(num_l)
			rh.add_child(rank_pc)
			var surl := b.art.ship_url(int(ship.get("type", 0))) if b.art != null else ""
			if not surl.is_empty():
				var stex := b.art.get_texture(surl)
				if stex != null:
					var sf := Uw2Theme.make_framed_image(stex, Vector2(36, 28) if compact_mc else Vector2(56, 42), 2, 1, Color(0.604, 0.467, 0.220, 0.55), Uw2Theme.NAVY_DEEP, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
					rh.add_child(sf["frame"])
			var info_v := VBoxContainer.new(); info_v.size_flags_horizontal = Control.SIZE_EXPAND_FILL; info_v.add_theme_constant_override("separation", 1 if compact_mc else 2)
			var nm_row := HBoxContainer.new(); nm_row.add_theme_constant_override("separation", 4 if compact_mc else 6); nm_row.alignment = BoxContainer.ALIGNMENT_BEGIN
			var nm_l := Label.new(); nm_l.text = Uw2TextUtil.clean_text(str(ship.get("name", "")))
			nm_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			nm_l.clip_text = true; nm_l.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
			nm_l.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			nm_l.add_theme_font_override("font", Uw2Theme.build_font(true)); nm_l.add_theme_font_size_override("font_size", 12 if compact_mc else 13)
			nm_row.add_child(nm_l)
			if i == 0:
				var fl_pill := Uw2WorkbenchShell.make_pill("旗舰", "gold", compact_mc)
				fl_pill.size_flags_vertical = Control.SIZE_SHRINK_CENTER
				nm_row.add_child(fl_pill)
			if not compact_mc:
				var cap_l := Label.new(); cap_l.text = cap_name
				cap_l.size_flags_vertical = Control.SIZE_SHRINK_CENTER
				cap_l.add_theme_font_size_override("font_size", 12); cap_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
				nm_row.add_child(cap_l)
			var st_l := Label.new(); st_l.text = ("%s · 耐%d/%d 水%d" % [cap_name, int(sv.get("durability", 0)), int(sv.get("maxDurability", 0)), int(sv.get("crew", 0))]) if compact_mc else ("耐久 %d/%d  水手 %d" % [int(sv.get("durability", 0)), int(sv.get("maxDurability", 0)), int(sv.get("crew", 0))])
			st_l.clip_text = true
			st_l.add_theme_font_size_override("font_size", 10 if compact_mc else 11); st_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			info_v.add_child(nm_row); info_v.add_child(st_l); rh.add_child(info_v)
			if order.size() > 1:
				var idx := i
				var b_top := Button.new(); b_top.text = "顶" if compact_mc else "置顶"; b_top.disabled = i == 0; Uw2WorkbenchShell.style_btn(b_top, false, true)
				b_top.pressed.connect(func() -> void: var x = order[idx]; order.remove_at(idx); order.insert(0, x); redraw_box[0].call())
				var b_up := Button.new(); b_up.text = "↑"; b_up.disabled = i == 0; Uw2WorkbenchShell.style_btn(b_up, false, true)
				b_up.pressed.connect(func() -> void: var t = order[idx - 1]; order[idx - 1] = order[idx]; order[idx] = t; redraw_box[0].call())
				var b_dn := Button.new(); b_dn.text = "↓"; b_dn.disabled = i == order.size() - 1; Uw2WorkbenchShell.style_btn(b_dn, false, true)
				b_dn.pressed.connect(func() -> void: var t = order[idx + 1]; order[idx + 1] = order[idx]; order[idx] = t; redraw_box[0].call())
				if compact_mc:
					for ob in [b_top, b_up, b_dn]:
						(ob as Button).custom_minimum_size = Vector2(24, 24)
						(ob as Button).add_theme_font_size_override("font_size", 11)
				rh.add_child(b_top); rh.add_child(b_up); rh.add_child(b_dn)
			row_ab["box"].add_child(rh); fb.add_child(row_ab["panel"])
		if old_slots.size() > 1:
			var dirty := false
			for i in range(order.size()):
				if int(order[i]) != int(old_slots[i]): dirty = true; break
			var fa := HBoxContainer.new(); fa.add_theme_constant_override("separation", 8); fa.alignment = BoxContainer.ALIGNMENT_END
			var rst := Button.new(); rst.text = "重置"; rst.disabled = not dirty; Uw2WorkbenchShell.style_btn(rst, false, true)
			rst.pressed.connect(func() -> void: state_box["fm_order"] = old_slots.duplicate(); redraw_box[0].call())
			var okb := Button.new(); okb.text = "确定"; okb.disabled = not dirty; Uw2WorkbenchShell.style_btn(okb, true, true)
			okb.pressed.connect(func() -> void:
				var oa: Array[int] = []; var na: Array[int] = []
				for k in range(Uw2Flags.FLEET_SHIPS):
					oa.append(int(old_slots[k]) if k < old_slots.size() else Uw2Flags.EMPTY_SLOT)
					na.append(int(order[k]) if k < order.size() else Uw2Flags.EMPTY_SLOT)
				cmd.fm_apply(oa, na); b.fleet_recalc(); state_box["fm_order"] = b.fleet_slots(); redraw_box[0].call()
			)
			fa.add_child(rst); fa.add_child(okb); fb.add_child(fa)

	# 2. Posts Card (人事变更)
	var party := Uw2WorldHelpers.party_members(st)
	var posts_ab := Uw2WorkbenchShell.make_titled_panel("人事变更", Uw2WorkbenchShell.make_pill("在籍 %d 人" % party.size()), true, 6 if compact_mc else 8)
	posts_ab["panel"].size_flags_stretch_ratio = 0.90 if compact_mc else 1.0
	if compact_mc:
		Uw2WorkbenchShell._set_panel_padding(posts_ab["body_pad"], Vector2i(6, 5))
	var pb: VBoxContainer = posts_ab["box"]
	var posts := cmd.scan_posts()
	for k in range(3):
		var pid := int(posts[k]); var p_idx := k
		var who := Uw2TextUtil.clean_text(str(st.person(pid).get("givenName", ""))) if pid < Uw2WorldHelpers.TOTAL_PERSONS else "----"
		var btn := Uw2WorkbenchShell.make_row_card(false, func() -> void:
			if party.is_empty():
				state_box["toast"] = b.cap_msg(Uw2MessageId.NO_COMPANIONS); redraw_box[0].call(); return
			state_box["toast"] = ""
			_open_person_picker(parent, cmd, CREW_POSTS[p_idx], party, func(chosen_pid: int) -> void:
				cmd.scan_posts()
				var res := cmd.assign_post(p_idx, chosen_pid)
				state_box["toast"] = str(res.get("text", ""))
				redraw_box[0].call()
			, pid)
		)
		btn.custom_minimum_size = Vector2(0, 52 if compact_mc else 72)
		btn.set_meta("uw2_no_hover_fx", true)
		btn.theme_type_variation = &"FleetPostBtn"
		var chb := HBoxContainer.new(); chb.set_anchors_preset(Control.PRESET_FULL_RECT)
		chb.offset_left = 8 if compact_mc else 16; chb.offset_right = -(8 if compact_mc else 12); chb.add_theme_constant_override("separation", 8 if compact_mc else 12)
		chb.alignment = BoxContainer.ALIGNMENT_CENTER; chb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		# Always render portrait frame (even when empty)
		chb.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, pid, 32 if compact_mc else 44, 40 if compact_mc else 55))
		var mv := VBoxContainer.new()
		mv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		mv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		mv.alignment = BoxContainer.ALIGNMENT_CENTER
		mv.add_theme_constant_override("separation", 2)
		mv.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var rl := Label.new(); rl.text = CREW_POSTS[k]; rl.add_theme_font_size_override("font_size", 11); rl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); rl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var nl := Label.new(); nl.text = who; nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 14); nl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		mv.add_child(rl); mv.add_child(nl); chb.add_child(mv)
		var chv := Label.new(); chv.text = "更换 ›"
		chv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		chv.add_theme_font_size_override("font_size", 12)
		chv.add_theme_color_override("font_color", Uw2Theme.INK_SUBTLE)
		chv.mouse_filter = Control.MOUSE_FILTER_IGNORE
		btn.mouse_entered.connect(func() -> void:
			if is_instance_valid(chv):
				chv.add_theme_color_override("font_color", Uw2Theme.NOTICE_INFO_TITLE)
		)
		btn.mouse_exited.connect(func() -> void:
			if is_instance_valid(chv):
				chv.add_theme_color_override("font_color", Uw2Theme.INK_SUBTLE)
		)
		chb.add_child(chv); btn.add_child(chb)
		pb.add_child(btn)

	top_split.add_child(fm_ab["panel"]); top_split.add_child(posts_ab["panel"])
	macro.add_child(top_split)

	# 3. Rations Card (粮食分配)
	var rat_meta := HBoxContainer.new(); rat_meta.add_theme_constant_override("separation", 8); rat_meta.alignment = BoxContainer.ALIGNMENT_CENTER
	var rat_ab := Uw2WorkbenchShell.make_titled_panel("粮食分配", rat_meta if not old_slots.is_empty() else null, true, 8)
	(rat_ab["panel"] as PanelContainer).size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	var rb: VBoxContainer = rat_ab["box"]
	if old_slots.is_empty():
		rb.add_child(Uw2WorkbenchShell.make_empty_box("无在役舰船"))
	else:
		var sum_l := Label.new()
		sum_l.add_theme_font_size_override("font_size", 12); sum_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var days_pill_holder := HBoxContainer.new()
		rat_meta.add_child(sum_l); rat_meta.add_child(days_pill_holder)

		var rsplit: BoxContainer
		if compact_mc:
			rsplit = VBoxContainer.new()
			rsplit.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			rsplit.add_theme_constant_override("separation", 6)
		else:
			rsplit = Uw2WorkbenchShell.make_split(0.5)
		var card_syncs: Array[Callable] = []
		var sync_rations_ref := [Callable()]
		for spec in [
			{"key": "water", "label": "水", "set": func(v: int) -> void: cmd.set_water_ration(v)},
			{"key": "food", "label": "粮食", "set": func(v: int) -> void: cmd.set_food_ration(v)},
		]:
			var cab := Uw2WorkbenchShell.make_action_box(6); cab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
			(cab["panel"] as PanelContainer).theme_type_variation = &"SubCardMuted"
			var cb: VBoxContainer = cab["box"]
			var s_key := str(spec["key"]); var s_lbl := str(spec["label"]); var setter: Callable = spec["set"]
			var top_r := HBoxContainer.new(); top_r.add_theme_constant_override("separation", 8); top_r.alignment = BoxContainer.ALIGNMENT_CENTER
			var title_hb := HBoxContainer.new(); title_hb.add_theme_constant_override("separation", 6); title_hb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var l1 := Label.new(); l1.text = s_lbl
			l1.add_theme_font_override("font", Uw2Theme.build_font(true)); l1.add_theme_font_size_override("font_size", 14)
			l1.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			var d1 := Label.new()
			d1.vertical_alignment = VERTICAL_ALIGNMENT_BOTTOM
			d1.add_theme_font_override("font", Uw2Theme.build_font(true)); d1.add_theme_font_size_override("font_size", 12)
			d1.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
			title_hb.add_child(l1); title_hb.add_child(d1)
			var p1 := Label.new()
			p1.add_theme_font_override("font", Uw2Theme.build_font(true)); p1.add_theme_font_size_override("font_size", 15); p1.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			top_r.add_child(title_hb); top_r.add_child(p1); cb.add_child(top_r)
			var sl := HSlider.new(); sl.min_value = 0; sl.max_value = 100; sl.step = 1
			sl.value_changed.connect(func(v: float) -> void: setter.call(int(v)); sync_rations_ref[0].call())
			cb.add_child(sl)
			var crow := HBoxContainer.new(); crow.add_theme_constant_override("separation", 8); crow.alignment = BoxContainer.ALIGNMENT_BEGIN
			var step_items := []
			for d in [-10, -5, -1, 1, 5, 10]:
				var dv := int(d)
				step_items.append({"label": ("+%d" % dv) if dv > 0 else str(dv), "on_click": func() -> void:
					var s_now := cmd.order_summary()
					var cur_p := int(s_now["waterPct"]) if s_key == "water" else int(s_now["foodPct"])
					setter.call(cur_p + dv); sync_rations_ref[0].call()
				})
			var step_grp := Uw2WorkbenchShell.make_stepper(step_items, compact_mc)
			var crow_sp := Control.new(); crow_sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var preset_items := []
			for pr in [50, 80, 100]:
				var pv := int(pr)
				preset_items.append({"label": "%d%%" % pv, "on_click": func() -> void:
					setter.call(pv); sync_rations_ref[0].call()
				})
			var preset_grp := Uw2WorkbenchShell.make_stepper(preset_items, compact_mc)
			var step_bs: Array = step_grp.get_meta("step_buttons", [])
			var preset_bs: Array = preset_grp.get_meta("step_buttons", [])
			if compact_mc:
				crow.add_theme_constant_override("separation", 4)
				for sb_v in step_bs:
					(sb_v as Button).custom_minimum_size = Vector2(0, 22)
					(sb_v as Button).add_theme_font_size_override("font_size", 10)
				for pb_v in preset_bs:
					(pb_v as Button).custom_minimum_size = Vector2(0, 22)
					(pb_v as Button).add_theme_font_size_override("font_size", 10)
			crow.add_child(step_grp); crow.add_child(crow_sp); crow.add_child(preset_grp)
			cb.add_child(crow); rsplit.add_child(cab["panel"])
			card_syncs.append(func(s_now: Dictionary) -> void:
				var cur_p := int(s_now["waterPct"]) if s_key == "water" else int(s_now["foodPct"])
				var cur_d := int(s_now["waterDays"]) if s_key == "water" else int(s_now["foodDays"])
				l1.text = s_lbl
				d1.text = "约 %d 天" % cur_d
				p1.text = "%d%%" % cur_p
				sl.set_value_no_signal(cur_p)
				for idx_b in range(step_bs.size()):
					(step_bs[idx_b] as Button).disabled = (cur_p <= 0) if idx_b < 3 else (cur_p >= 100)
				for idx_p in range(preset_bs.size()):
					var pv: int = [50, 80, 100][idx_p]
					Uw2Theme.style_stepper_btn(preset_bs[idx_p] as Button, cur_p == pv)
			)
		sync_rations_ref[0] = func() -> void:
			var s_now := cmd.order_summary()
			@warning_ignore("integer_division")
			var wb_cnt := int(int(s_now["waterRaw"]) / 10)
			@warning_ignore("integer_division")
			var fb_cnt := int(int(s_now["foodRaw"]) / 10)
			sum_l.text = "水 %d 桶  粮食 %d 桶  水手 %d 人" % [wb_cnt, fb_cnt, int(s_now["totalCrew"])]
			var min_d := mini(int(s_now["waterDays"]), int(s_now["foodDays"]))
			for ch in days_pill_holder.get_children(): ch.queue_free()
			days_pill_holder.add_child(Uw2WorkbenchShell.make_pill("航程约 %d 天" % min_d, "ok" if min_d >= 20 else ("err" if min_d <= 5 else "")))
			for fn in card_syncs: fn.call(s_now)
		sync_rations_ref[0].call()
		rb.add_child(rsplit)
	macro.add_child(rat_ab["panel"])
