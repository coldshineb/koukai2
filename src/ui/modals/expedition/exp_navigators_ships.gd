class_name Uw2ExpNavigatorsShips
extends RefCounted
## Expedition Console Tabs: 航海家与舰队 (navigators) & 船舰与积载 (ships).

static func render_navigators_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var art: Uw2ArtRegistry = ctx["art"]
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var hero_id := st.hero_id()
	var party_set := {hero_id: true}
	for i in range(Uw2Flags.PARTY_SLOTS):
		var p_v: Variant = st.party_crew(i)
		if p_v != null:
			party_set[int(p_v)] = true
	var admiral_set := {}
	for f in range(Uw2WorldHelpers.TOTAL_FLEETS):
		var fl := st.fleet(f)
		var adm: Variant = fl.get("admiral", null)
		if adm != null and int(adm) < Uw2WorldHelpers.TOTAL_PERSONS:
			admiral_set[int(adm)] = true

	var ctrl := VBoxContainer.new(); ctrl.add_theme_constant_override("separation", 6)
	var search := LineEdit.new()
	search.placeholder_text = "搜索航海家姓名或编号 (0–119)"
	search.text = str(state["nav_search"])
	ctrl.add_child(search)
	ctrl.add_child(Uw2ExpShared.make_chip_row([
		["party", "我方在队 (%d)" % party_set.size()],
		["free", "港内在野航海士"],
		["admirals", "各国提督"],
		["all", "全部人物 (120)"],
	], str(state["nav_filter"]), func(v: String) -> void:
		state["nav_filter"] = v; refresh.call()
	))
	root.add_child(ctrl)

	var split_holder := VBoxContainer.new()
	split_holder.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	split_holder.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.add_child(split_holder)

	var split_scroll_mem: Dictionary = ctx.get("scroll_mem", {})
	var render_split_box := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(split_holder, render_split_box)
	render_split_box[0] = func() -> void:
		if split_holder.get_child_count() > 0:
			Uw2WorkbenchShell.save_subtree_scrolls(split_holder, split_scroll_mem, "exp_tab:6")
		for ch in split_holder.get_children():
			split_holder.remove_child(ch); ch.queue_free()
		var q := str(state["nav_search"]).strip_edges().to_lower()
		var nflt := str(state["nav_filter"])
		var list_ids: Array[int] = []
		for pid in range(Uw2WorldHelpers.TOTAL_PERSONS):
			var pv := st.person(pid)
			var in_p := party_set.has(pid)
			var stay: Variant = pv.get("stayPort", null)
			if nflt == "party" and not in_p: continue
			if nflt == "free" and (in_p or stay == null or int(stay) >= Uw2WorldHelpers.NORMAL_PORTS or int(pv.get("fleet", 0)) != Uw2Flags.PersonFleet["NONE"] or (int(pv.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) == 0 or int(pv.get("role", 0)) != 0):
				continue
			if nflt == "admirals" and not admiral_set.has(pid): continue
			var gn := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
			var fn := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
			var full := ("%s·%s" % [gn, fn]) if not fn.is_empty() else gn
			if not q.is_empty() and full.to_lower().find(q) < 0 and str(pid).find(q) < 0: continue
			list_ids.append(pid)
		if not list_ids.is_empty() and not (int(state["selected_person_id"]) in list_ids):
			state["selected_person_id"] = list_ids[0]

		var split := Uw2WorkbenchShell.make_split(0.36)
		var sc_l := Uw2WorkbenchShell.make_list_scroll()
		sc_l["scroll"].size_flags_stretch_ratio = 0.78
		var lst_l: VBoxContainer = sc_l["list"]
		var saved_y := Uw2ExpShared.saved_scroll_y(ctx, "exp_tab:6", 0)
		var init_n := maxi(10, int(saved_y / 54) + 10)
		Uw2ExpShared.populate_chunked(lst_l, list_ids, func(pid_v: Variant) -> Control:
			var ppid := int(pid_v)
			var pv := st.person(ppid)
			var gn := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
			var fn := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
			var raw_nm := ("%s·%s" % [gn, fn]) if not fn.is_empty() else gn
			var emp_lbl := ""
			if raw_nm.is_empty():
				emp_lbl = ("未启用事件槽" if int(pv.get("portrait", 0)) == 0 else "未命名事件槽") if st.is_gaiden else "未命名"
			var stay_v: Variant = pv.get("stayPort", null)
			var fl_id := int(pv.get("fleet", Uw2Flags.PersonFleet["NONE"]))
			var stay_s := "在队" if party_set.has(ppid) else (
				Uw2ExpShared.get_port_name(st, int(stay_v)) if (stay_v != null and int(stay_v) < Uw2WorldHelpers.NORMAL_PORTS) else (
					("舰队#%d" % fl_id) if fl_id < Uw2WorldHelpers.TOTAL_FLEETS else "未在港"
				)
			)
			var role_i := int(pv.get("role", 0))
			var rnm: String = str(Uw2ExpShared.ROLE_NAMES[role_i]) if role_i < Uw2ExpShared.ROLE_NAMES.size() else "人物"
			var btn := Uw2WorkbenchShell.make_row_card(ppid == int(state["selected_person_id"]), func() -> void:
				state["selected_person_id"] = ppid; render_split_box[0].call()
			)
			btn.set_meta("uw2_no_hover_fx", true)
			Uw2WorkbenchShell.fill_row_card_lr(
				btn,
				"#%d %s\n%s · %s · 航%d/战%d" % [ppid, raw_nm if not raw_nm.is_empty() else ("(%s)" % emp_lbl), rnm, stay_s, int(pv.get("navLevel", 1)), int(pv.get("battleLevel", 1))]
			)
			return btn
		, init_n, 8)

		var sc_r := Uw2ExpShared.make_scroll_vbox(10)
		sc_r["scroll"].size_flags_stretch_ratio = 1.32
		var rbox: VBoxContainer = sc_r["box"]
		var pid := int(state["selected_person_id"])
		if pid in list_ids:
			var pv := st.person(pid)
			var gn := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
			var fn := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
			var raw_nm := ("%s·%s" % [gn, fn]) if not fn.is_empty() else gn
			var emp_lbl := ""
			if raw_nm.is_empty():
				emp_lbl = ("未启用事件槽" if int(pv.get("portrait", 0)) == 0 else "未命名事件槽") if st.is_gaiden else "未命名"
			var in_p := party_set.has(pid)

			var hd_ab := Uw2WorkbenchShell.make_action_box(8)
			var hrow := HBoxContainer.new(); hrow.add_theme_constant_override("separation", 12); hrow.alignment = BoxContainer.ALIGNMENT_CENTER
			hrow.add_child(Uw2WorkbenchShell.make_person_portrait(art, st, pid, 64, 80))
			var hv := VBoxContainer.new(); hv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; hv.add_theme_constant_override("separation", 8)
			var tl := Label.new()
			tl.text = ("#%d %s" % [pid, raw_nm]) if not raw_nm.is_empty() else ("#%d (%s)" % [pid, emp_lbl])
			tl.add_theme_font_override("font", Uw2Theme.build_font(true)); tl.add_theme_font_size_override("font_size", 15)
			hv.add_child(tl)
			var brow := HBoxContainer.new(); brow.add_theme_constant_override("separation", 8)
			var disp_gn := gn if not gn.is_empty() else ("#%d" % pid)
			if pid != hero_id:
				var pb := Button.new(); pb.text = "移出我方队伍" if in_p else "召入我方队伍"
				Uw2WorkbenchShell.style_btn(pb, not in_p, true)
				pb.pressed.connect(func() -> void:
					var ok := Uw2WorldHelpers.set_person_in_party(st, pid, not in_p)
					if ok:
						sync_fn.call("已将 %s %s我方队伍" % [disp_gn, "移出" if in_p else "召入"])
					else:
						sync_fn.call("请先为这艘船更换船长" if in_p else "队伍人数已满")
					refresh.call()
				)
				brow.add_child(pb)
			var max_b := Button.new(); max_b.text = "全属性 100 · 全技能"; Uw2WorkbenchShell.style_btn(max_b, false, true)
			max_b.pressed.connect(func() -> void:
				var sa: Array = pv.get("stats", [])
				for i in range(mini(8, sa.size())): sa[i] = 100
				pv["skills"] = int(pv.get("skills", 0)) | Uw2Flags.SkillFlag["ALL"]
				pv["loyalty"] = 100
				sync_fn.call("已强化航海家 %s" % disp_gn)
				refresh.call()
			)
			brow.add_child(max_b)
			hv.add_child(brow)
			hrow.add_child(hv)
			hd_ab["box"].add_child(hrow)
			rbox.add_child(hd_ab["panel"])

			var meta_ab := Uw2WorkbenchShell.make_action_box(8)
			var mf := Uw2ExpShared.make_fields_grid(2)
			var nat_opts := []
			for i in range(7): nat_opts.append([i, Uw2ExpShared.COUNTRY_NAMES[i]])
			mf.add_child(Uw2ExpShared.make_select_field("国籍", nat_opts, int(pv.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"], func(v: int) -> void:
				pv["face"] = (int(pv.get("face", 0)) & ~Uw2Flags.PersonFace["NATION_MASK"]) | (v & Uw2Flags.PersonFace["NATION_MASK"])
				sync_fn.call("")
			))
			var role_opts := []
			for ri in range(Uw2ExpShared.ROLE_NAMES.size()): role_opts.append([ri, Uw2ExpShared.ROLE_NAMES[ri]])
			mf.add_child(Uw2ExpShared.make_select_field("职务", role_opts, int(pv.get("role", 0)), func(v: int) -> void:
				pv["role"] = v; sync_fn.call("")
			))
			mf.add_child(Uw2ExpShared.make_num_editor("年龄", int(pv.get("age", 20)), 12, 99, func(v: int) -> void: pv["age"] = v; sync_fn.call("")))
			mf.add_child(Uw2ExpShared.make_num_editor("忠诚度", int(pv.get("loyalty", 50)), 0, 100, func(v: int) -> void: pv["loyalty"] = v; sync_fn.call("")))
			mf.add_child(Uw2ExpShared.make_num_editor("航海等级", int(pv.get("navLevel", 1)), 1, 100, func(v: int) -> void: pv["navLevel"] = v; sync_fn.call("")))
			mf.add_child(Uw2ExpShared.make_num_editor("战斗等级", int(pv.get("battleLevel", 1)), 1, 100, func(v: int) -> void: pv["battleLevel"] = v; sync_fn.call("")))
			mf.add_child(Uw2ExpShared.make_num_editor("航海经验", int(pv.get("navExp", 0)), 0, 65000, func(v: int) -> void: pv["navExp"] = v; sync_fn.call("")))
			mf.add_child(Uw2ExpShared.make_num_editor("战斗经验", int(pv.get("battleExp", 0)), 0, 65000, func(v: int) -> void: pv["battleExp"] = v; sync_fn.call("")))
			var sp_v: Variant = pv.get("stayPort", null)
			mf.add_child(Uw2ExpShared.make_num_editor("停留港ID (255海上)", 255 if sp_v == null else int(sp_v), 0, 255, func(v: int) -> void:
				pv["stayPort"] = null if v == 255 else v; sync_fn.call("")
			))
			mf.add_child(Uw2ExpShared.make_num_editor("所属舰队ID", int(pv.get("fleet", 255)), 0, 255, func(v: int) -> void: pv["fleet"] = v; sync_fn.call("")))
			meta_ab["box"].add_child(mf)
			rbox.add_child(meta_ab["panel"])

			var stat_ab := Uw2WorkbenchShell.make_action_box(8)
			var sf := Uw2ExpShared.make_fields_grid(2)
			var sa: Array = pv.get("stats", [])
			for i in range(8):
				var si := i
				sf.add_child(Uw2ExpShared.make_num_editor(Uw2ExpShared.STAT_LABELS[si], int(sa[si]) if si < sa.size() else 50, 1, 100, func(v: int) -> void:
					if si < sa.size(): sa[si] = v
					sync_fn.call("")
				))
			stat_ab["box"].add_child(sf)
			var sk_row := HFlowContainer.new(); sk_row.add_theme_constant_override("h_separation", 8)
			for sk in Uw2ExpShared.SKILL_ITEMS:
				var bit := int(sk[0]); var lbl := str(sk[1])
				sk_row.add_child(Uw2ExpShared.make_checkbox(lbl, (int(pv.get("skills", 0)) & bit) != 0, func(on: bool) -> void:
					var cur := int(pv.get("skills", 0))
					pv["skills"] = (cur | bit) if on else (cur & ~bit)
					sync_fn.call("")
				))
			stat_ab["box"].add_child(sk_row)
			rbox.add_child(stat_ab["panel"])

		split.add_child(sc_l["scroll"])
		split.add_child(sc_r["scroll"])
		split_holder.add_child(split)
		Uw2WorkbenchShell.restore_subtree_scrolls(split_holder, split_scroll_mem, "exp_tab:6")

	search.text_changed.connect(func(nt: String) -> void:
		state["nav_search"] = nt; render_split_box[0].call()
	)
	render_split_box[0].call()

static func _spawn_ship_into_slot(st: Uw2GameState, target_slot: int, ship_type_id: int) -> bool:
	var ship_rec_idx := -1
	for i in range(40):
		if st.ship(i).get("type", null) == null:
			ship_rec_idx = i; break
	if ship_rec_idx < 0:
		return false
	var t := clampi(ship_type_id, 0, 24)
	var tmpl := st.ship(40 + t)
	var stype := st.ship_type(t)
	var rec := st.ship(ship_rec_idx)
	rec["type"] = t
	rec["flags"] = int(tmpl.get("flags", 0))
	rec["maxGuns"] = int(tmpl.get("maxGuns", 0))
	rec["maxCrew"] = int(tmpl.get("maxCrew", 0))
	rec["maxCargo"] = maxi(0, int(stype.get("capacity", 0)) - int(rec["maxGuns"]) - int(rec["maxCrew"]))
	rec["name"] = str(tmpl.get("name", ""))

	@warning_ignore("integer_division")
	var d0 := int(9 * int(stype.get("durability", 10)) / 10)
	@warning_ignore("integer_division")
	var dur := maxi(10, d0 - int(d0 / 15))
	var slot := Uw2WorldHelpers.hero_or_dock_slot(st, target_slot)
	slot["ship"] = ship_rec_idx
	slot["flags"] = Uw2Flags.ShipSlotFlag["ACTIVE"] if target_slot < 10 else Uw2Flags.ShipSlotFlag["BUILDING"]
	slot["maxDurability"] = dur
	slot["durability"] = dur
	slot["turn"] = int(stype.get("turn", 0))
	slot["propulsion"] = int(stype.get("propulsion", 0))
	slot["guns"] = 0
	slot["crew"] = 0

	var cap_id := st.hero_id()
	if target_slot < 10:
		var used_caps := {}
		for i in range(Uw2Flags.FLEET_SHIPS):
			if i == target_slot: continue
			var ss := Uw2WorldHelpers.hero_or_dock_slot(st, i)
			if (int(ss.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
				used_caps[int(st.crew_slot(i).get("captain", 0))] = true
		if used_caps.has(cap_id):
			for i in range(Uw2Flags.PARTY_SLOTS):
				var p_v: Variant = st.party_crew(i)
				if p_v != null and not used_caps.has(int(p_v)):
					cap_id = int(p_v); break
	else:
		cap_id = Uw2Flags.DOCKED_CAPTAIN

	var cs := st.crew_slot(target_slot)
	cs["water"] = 0; cs["food"] = 0; cs["material"] = 0; cs["ammo"] = 0
	cs["navRatio"] = 25; cs["lookRatio"] = 50; cs["morale"] = 100
	cs["figurehead"] = 0; cs["captain"] = cap_id
	var cg: Array = cs.get("cargoGoods", [])
	var ca: Array = cs.get("cargoAmts", [])
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k < cg.size(): cg[k] = null
		if k < ca.size(): ca[k] = 0
	Uw2ExpShared.recalc_ship_slot_load(st, target_slot)
	Uw2WorldHelpers.update_fleet_strength(Uw2WorldHelpers.hero_fleet(st))
	return true

static func render_ships_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var art: Uw2ArtRegistry = ctx["art"]
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var cannons := Uw2NameCatalog.GAIDEN_CANNONS if st.is_gaiden else Uw2NameCatalog.CANNONS
	var active_cnt := 0
	for i in range(Uw2Flags.FLEET_SHIPS):
		if (int(Uw2WorldHelpers.hero_or_dock_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			active_cnt += 1
	var dock_list: Array[int] = []
	for i in range(10, 40):
		if (int(Uw2WorldHelpers.hero_or_dock_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != 0:
			dock_list.append(i)

	var ctrl := HBoxContainer.new(); ctrl.add_theme_constant_override("separation", 10); ctrl.alignment = BoxContainer.ALIGNMENT_CENTER
	var chips := Uw2ExpShared.make_chip_row([
		["fleet", "我方现役 (%d)" % active_cnt],
		["dock", "船坞/建造 (%d)" % dock_list.size()],
		["all_slots", "舰队全船位 (10)"],
	], str(state["ship_filter"]), func(v: String) -> void:
		state["ship_filter"] = v; refresh.call()
	)
	ctrl.add_child(chips)

	var add_row := HBoxContainer.new(); add_row.add_theme_constant_override("separation", 6)
	var add_type_opts := []
	for t in range(25):
		add_type_opts.append([t, "%d: %s" % [t, Uw2ExpShared.get_ship_type_name(st, t)]])
	var type_sel := Uw2ExpShared.make_lazy_option_button(add_type_opts, clampi(int(state["new_ship_type"]), 0, 24), func(v: int) -> void: state["new_ship_type"] = v, 150.0)
	type_sel.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	var add_b := Button.new(); add_b.text = "新建加入舰队"; Uw2WorkbenchShell.style_btn(add_b, true, true)
	add_b.pressed.connect(func() -> void:
		var free_slot := -1
		for i in range(Uw2Flags.FLEET_SHIPS):
			if (int(Uw2WorldHelpers.hero_or_dock_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == 0:
				free_slot = i; break
		if free_slot < 0:
			sync_fn.call("舰队 10 个船位已满，请先移除或清空一个船位"); return
		if not _spawn_ship_into_slot(st, free_slot, int(state["new_ship_type"])):
			sync_fn.call("全局船只记录池 (40 艘) 已满"); return
		state["selected_ship_slot"] = free_slot
		if str(state["ship_filter"]) == "dock": state["ship_filter"] = "fleet"
		sync_fn.call("已在船位 #%d 新建舰船" % (free_slot + 1))
		refresh.call()
	)
	add_row.add_child(type_sel); add_row.add_child(add_b)
	ctrl.add_child(add_row)
	root.add_child(ctrl)

	var visible_slots: Array[int] = []
	var sflt := str(state["ship_filter"])
	if sflt == "fleet":
		for i in range(Uw2Flags.FLEET_SHIPS):
			if (int(Uw2WorldHelpers.hero_or_dock_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
				visible_slots.append(i)
	elif sflt == "dock":
		visible_slots.append_array(dock_list)
	else:
		for i in range(Uw2Flags.FLEET_SHIPS): visible_slots.append(i)
	if not visible_slots.is_empty() and not (int(state["selected_ship_slot"]) in visible_slots):
		state["selected_ship_slot"] = visible_slots[0]

	var split := Uw2WorkbenchShell.make_split(0.35)
	var sc_l := Uw2WorkbenchShell.make_list_scroll()
	sc_l["scroll"].size_flags_stretch_ratio = 0.78
	var lst_l: VBoxContainer = sc_l["list"]
	var sel_slot := int(state["selected_ship_slot"])
	for si in visible_slots:
		var slot_v := Uw2WorldHelpers.hero_or_dock_slot(st, si)
		var has_sh := (int(slot_v.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != 0 and int(slot_v.get("ship", 255)) < 40
		var csi := si
		var btn := Uw2WorkbenchShell.make_row_card(si == sel_slot, func() -> void:
			state["selected_ship_slot"] = csi; refresh.call()
		)
		if has_sh:
			var rec := st.ship(int(slot_v["ship"]))
			var snm := Uw2TextUtil.clean_text(str(rec.get("name", "")))
			if snm.is_empty(): snm = "船只 #%d" % int(slot_v["ship"])
			var tnm := Uw2ExpShared.get_ship_type_name(st, int(rec.get("type", 0)))
			var cs := st.crew_slot(si)
			var cap_i := int(cs.get("captain", Uw2Flags.DOCKED_CAPTAIN))
			var cap_nm := Uw2TextUtil.clean_text(str(st.person(cap_i).get("givenName", ""))) if cap_i < Uw2WorldHelpers.TOTAL_PERSONS else "保管中"
			Uw2WorkbenchShell.fill_row_card_lr(
				btn,
				"#%d %s\n%s  %s" % [si + 1, snm, tnm, cap_nm]
			)
		else:
			Uw2WorkbenchShell.fill_row_card_lr(btn, "#%d（空）" % (si + 1))
		lst_l.add_child(btn)
	if visible_slots.is_empty():
		lst_l.add_child(Uw2WorkbenchShell.make_empty_box("当前筛选下无舰船"))

	var sc_r := Uw2ExpShared.make_scroll_vbox(10)
	sc_r["scroll"].size_flags_stretch_ratio = 1.32
	var rbox: VBoxContainer = sc_r["box"]
	var slot_v := Uw2WorldHelpers.hero_or_dock_slot(st, sel_slot)
	var is_occ := (int(slot_v.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != 0 and int(slot_v.get("ship", 255)) < 40
	if not (sel_slot in visible_slots):
		rbox.add_child(Uw2WorkbenchShell.make_empty_box("暂无选中船只"))
	elif not is_occ:
		var ab := Uw2WorkbenchShell.make_action_box(8)
		var lb := Label.new(); lb.text = "船位 #%d 当前为空，可使用上方所选船型直接配置一艘新船。" % (sel_slot + 1)
		lb.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; lb.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var mk_b := Button.new(); mk_b.text = "在船位 #%d 新建舰船" % (sel_slot + 1); Uw2WorkbenchShell.style_btn(mk_b, true, true)
		mk_b.pressed.connect(func() -> void:
			if _spawn_ship_into_slot(st, sel_slot, int(state["new_ship_type"])):
				sync_fn.call("已在船位 #%d 新建舰船" % (sel_slot + 1)); refresh.call()
		)
		ab["box"].add_child(lb); ab["box"].add_child(mk_b); rbox.add_child(ab["panel"])
	else:
		var rec := st.ship(int(slot_v["ship"]))
		var cs := st.crew_slot(sel_slot)
		var cur_nm := Uw2TextUtil.clean_text(str(rec.get("name", "")))

		# 1. Head: image, rename, actions
		var hd_ab := Uw2WorkbenchShell.make_action_box(8)
		var hrow := HBoxContainer.new(); hrow.add_theme_constant_override("separation", 12); hrow.alignment = BoxContainer.ALIGNMENT_CENTER
		var surl := art.ship_url(int(rec.get("type", 0))) if art != null else ""
		var stex := art.get_texture(surl) if not surl.is_empty() else null
		if stex != null:
			var sf := Uw2Theme.make_framed_image(stex, Vector2(96, 72), 2, 1, Uw2Theme.SHIP_FRAME_EDGE, Uw2Theme.NAVY_MID)
			hrow.add_child(sf["frame"])
		var hr := VBoxContainer.new(); hr.size_flags_horizontal = Control.SIZE_EXPAND_FILL; hr.add_theme_constant_override("separation", 8)
		var nr := HBoxContainer.new(); nr.add_theme_constant_override("separation", 6)
		var ninp := LineEdit.new(); ninp.size_flags_horizontal = Control.SIZE_EXPAND_FILL; ninp.size_flags_vertical = Control.SIZE_SHRINK_CENTER; ninp.custom_minimum_size = Vector2(0, 28); ninp.max_length = 14; ninp.text = cur_nm
		var rnb := Button.new(); rnb.text = "改名"; Uw2WorkbenchShell.style_btn(rnb, false, true)
		rnb.pressed.connect(func() -> void:
			var t := ninp.text.strip_edges()
			if t.is_empty(): return
			rec["name"] = t; sync_fn.call("已改名为 %s" % t); refresh.call()
		)
		nr.add_child(ninp); nr.add_child(rnb); hr.add_child(nr)
		var ar := HBoxContainer.new(); ar.add_theme_constant_override("separation", 6)
		var full_b := Button.new(); full_b.text = "补满状态"; Uw2WorkbenchShell.style_btn(full_b, true, true)
		full_b.pressed.connect(func() -> void:
			slot_v["durability"] = int(slot_v.get("maxDurability", 100))
			slot_v["crew"] = int(rec.get("maxCrew", 50))
			slot_v["guns"] = int(rec.get("maxGuns", 0))
			cs["morale"] = 100
			var room := maxi(0, int(rec.get("maxCargo", 0)) - Uw2ExpShared.compute_slot_cargo_used(st, sel_slot))
			if room >= 20:
				@warning_ignore("integer_division")
				var sh := mini(200, int(room / 3))
				cs["water"] = int(cs.get("water", 0)) + sh * 10
				cs["food"] = int(cs.get("food", 0)) + sh * 10
				cs["material"] = int(cs.get("material", 0)) + mini(40, room - sh * 2)
			Uw2ExpShared.recalc_ship_slot_load(st, sel_slot)
			Uw2WorldHelpers.update_fleet_strength(Uw2WorldHelpers.hero_fleet(st))
			sync_fn.call("%s 已补满耐久、水手与武装" % (cur_nm if not cur_nm.is_empty() else "舰船"))
			refresh.call()
		)
		var rst_b := Button.new(); rst_b.text = "按船型重置上限"; Uw2WorkbenchShell.style_btn(rst_b, false, true)
		rst_b.pressed.connect(func() -> void:
			var t := clampi(int(rec.get("type", 0)), 0, 24)
			var tmpl := st.ship(40 + t); var stype := st.ship_type(t)
			rec["flags"] = int(tmpl.get("flags", 0))
			rec["maxGuns"] = int(tmpl.get("maxGuns", 0))
			rec["maxCrew"] = int(tmpl.get("maxCrew", 0))
			rec["maxCargo"] = maxi(0, int(stype.get("capacity", 0)) - int(rec["maxGuns"]) - int(rec["maxCrew"]))
			@warning_ignore("integer_division")
			var d0 := int(9 * int(stype.get("durability", 10)) / 10)
			@warning_ignore("integer_division")
			var dur := maxi(10, d0 - int(d0 / 15))
			slot_v["maxDurability"] = dur; slot_v["durability"] = dur
			slot_v["turn"] = int(stype.get("turn", 0)); slot_v["propulsion"] = int(stype.get("propulsion", 0))
			Uw2ExpShared.recalc_ship_slot_load(st, sel_slot)
			Uw2WorldHelpers.update_fleet_strength(Uw2WorldHelpers.hero_fleet(st))
			sync_fn.call("已按当前船型规格刷新上限与基准性能")
			refresh.call()
		)
		var del_b := Button.new(); del_b.text = "移除此船"; Uw2WorkbenchShell.style_btn(del_b, false, true, true)
		del_b.pressed.connect(func() -> void:
			if Uw2WorldHelpers.can_release_ship_record(st, sel_slot): rec["type"] = null
			slot_v["flags"] = 0; slot_v["ship"] = Uw2Flags.EMPTY_SLOT; slot_v["crew"] = 0; slot_v["guns"] = 0
			cs["loadTotal"] = 0
			Uw2WorldHelpers.update_fleet_strength(Uw2WorldHelpers.hero_fleet(st))
			sync_fn.call("已清空船位 #%d" % (sel_slot + 1))
			refresh.call()
		)
		ar.add_child(full_b); ar.add_child(rst_b); ar.add_child(del_b)
		hr.add_child(ar); hrow.add_child(hr); hd_ab["box"].add_child(hrow)
		rbox.add_child(hd_ab["panel"])

		# 2. Ship specs
		var sp_c := Uw2ExpShared.make_section_card("船位 #%d · 船体、武装与船员参数" % (sel_slot + 1))
		var sf := Uw2ExpShared.make_fields_grid(2)
		var st_opts := []
		for t in range(25): st_opts.append([t, Uw2ExpShared.get_ship_type_name(st, t)])
		sf.add_child(Uw2ExpShared.make_select_field("船种", st_opts, int(rec.get("type", 0)), func(v: int) -> void:
			rec["type"] = v; sync_fn.call(""); refresh.call()
		))
		var cap_set := {st.hero_id(): true}
		for i in range(Uw2Flags.PARTY_SLOTS):
			var pv_i: Variant = st.party_crew(i)
			if pv_i != null: cap_set[int(pv_i)] = true
		var cur_cap := int(cs.get("captain", 0))
		if cur_cap < Uw2WorldHelpers.TOTAL_PERSONS: cap_set[cur_cap] = true
		var cap_opts := []
		if cur_cap >= Uw2WorldHelpers.TOTAL_PERSONS:
			cap_opts.append([cur_cap, "保管/建造 (%d)" % cur_cap])
		for cpid in cap_set.keys():
			var ci := int(cpid)
			cap_opts.append([ci, "#%d %s" % [ci, Uw2TextUtil.clean_text(str(st.person(ci).get("givenName", "")))]])
		sf.add_child(Uw2ExpShared.make_select_field("船长", cap_opts, cur_cap, func(v: int) -> void:
			cs["captain"] = v; sync_fn.call("")
		))
		var gun_opts := []
		for gi in range(cannons.size()): gun_opts.append([gi, cannons[gi]])
		sf.add_child(Uw2ExpShared.make_select_field("炮种", gun_opts, int(slot_v.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"], func(v: int) -> void:
			slot_v["flags"] = (int(slot_v.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["CANNON_MASK"]) | (v & Uw2Flags.ShipSlotFlag["CANNON_MASK"])
			Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_fn.call(""); refresh.call()
		))
		var fig_opts := []
		for fi in range(Uw2NameCatalog.FIGUREHEADS.size()): fig_opts.append([fi, Uw2NameCatalog.FIGUREHEADS[fi]])
		sf.add_child(Uw2ExpShared.make_select_field("船首像", fig_opts, int(cs.get("figurehead", 0)), func(v: int) -> void:
			cs["figurehead"] = v; sync_fn.call("")
		))
		sf.add_child(Uw2ExpShared.make_num_editor("当前耐久", int(slot_v.get("durability", 0)), 0, 255, func(v: int) -> void: slot_v["durability"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("最大耐久", int(slot_v.get("maxDurability", 1)), 1, 255, func(v: int) -> void: slot_v["maxDurability"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("转向力", int(slot_v.get("turn", 0)), 0, 255, func(v: int) -> void: slot_v["turn"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("推进力", int(slot_v.get("propulsion", 0)), 0, 255, func(v: int) -> void: slot_v["propulsion"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("当前水手", int(slot_v.get("crew", 0)), 0, 9999, func(v: int) -> void:
			slot_v["crew"] = v; Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_fn.call("")
		))
		sf.add_child(Uw2ExpShared.make_num_editor("水手上限", int(rec.get("maxCrew", 1)), 1, 9999, func(v: int) -> void: rec["maxCrew"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("当前火炮", int(slot_v.get("guns", 0)), 0, 255, func(v: int) -> void:
			slot_v["guns"] = v; Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_fn.call("")
		))
		sf.add_child(Uw2ExpShared.make_num_editor("火炮上限", int(rec.get("maxGuns", 0)), 0, 255, func(v: int) -> void: rec["maxGuns"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("货舱上限", int(rec.get("maxCargo", 0)), 0, 9999, func(v: int) -> void: rec["maxCargo"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("船体材质标志", int(rec.get("flags", 0)), 0, 255, func(v: int) -> void: rec["flags"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("水手士气", int(cs.get("morale", 100)), 0, 100, func(v: int) -> void: cs["morale"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("驾驶比例 %", int(cs.get("lookRatio", 50)), 0, 100, func(v: int) -> void: cs["lookRatio"] = v; sync_fn.call("")))
		sf.add_child(Uw2ExpShared.make_num_editor("瞭望比例 %", int(cs.get("navRatio", 25)), 0, 100, func(v: int) -> void: cs["navRatio"] = v; sync_fn.call("")))
		sp_c["box"].add_child(sf)
		rbox.add_child(sp_c["panel"])

		# 3. Supplies and cargo holds
		var used_cargo := Uw2ExpShared.compute_slot_cargo_used(st, sel_slot)
		var cg_c := Uw2ExpShared.make_section_card("补给与货舱积载（已用 %d / %d · 总载重 %d）" % [used_cargo, int(rec.get("maxCargo", 0)), int(cs.get("loadTotal", 0))])
		var cg_head := cg_c["box"].get_child(0) as Label
		var sync_cargo_hdr := func() -> void:
			cg_head.text = "补给与货舱积载（已用 %d / %d · 总载重 %d）" % [Uw2ExpShared.compute_slot_cargo_used(st, sel_slot), int(rec.get("maxCargo", 0)), int(cs.get("loadTotal", 0))]
		var sup_f := Uw2ExpShared.make_fields_grid(2)
		@warning_ignore("integer_division")
		sup_f.add_child(Uw2ExpShared.make_num_editor("水 (桶)", int(int(cs.get("water", 0)) / 10), 0, 5000, func(v: int) -> void:
			cs["water"] = v * 10; Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_cargo_hdr.call(); sync_fn.call("")
		))
		@warning_ignore("integer_division")
		sup_f.add_child(Uw2ExpShared.make_num_editor("粮食 (桶)", int(int(cs.get("food", 0)) / 10), 0, 5000, func(v: int) -> void:
			cs["food"] = v * 10; Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_cargo_hdr.call(); sync_fn.call("")
		))
		sup_f.add_child(Uw2ExpShared.make_num_editor("资材", int(cs.get("material", 0)), 0, 5000, func(v: int) -> void:
			cs["material"] = v; Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_cargo_hdr.call(); sync_fn.call("")
		))
		sup_f.add_child(Uw2ExpShared.make_num_editor("炮弹", int(cs.get("ammo", 0)), 0, 5000, func(v: int) -> void:
			cs["ammo"] = v; Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_cargo_hdr.call(); sync_fn.call("")
		))
		cg_c["box"].add_child(sup_f)

		var cg_arr: Array = cs.get("cargoGoods", [])
		var ca_arr: Array = cs.get("cargoAmts", [])
		var goods_names := Uw2ExpShared.get_goods_names(st, ctx.get("gaiden_assets", null))
		var good_opts := [[-1, "（空）"]]
		for gi in range(goods_names.size()): good_opts.append([gi, str(goods_names[gi])])
		# Show five holds initially and keep a free hold after the last occupied one.
		var visible_cargo := mini(5, Uw2Flags.CARGO_SLOTS)
		for k in range(mini(cg_arr.size(), Uw2Flags.CARGO_SLOTS)):
			if cg_arr[k] != null and int(cg_arr[k]) != Uw2Flags.EMPTY_SLOT:
				visible_cargo = maxi(visible_cargo, mini(Uw2Flags.CARGO_SLOTS, k + 2))
		for k in range(visible_cargo):
			var ck := k
			var hrow2 := HBoxContainer.new(); hrow2.add_theme_constant_override("separation", 8)
			var cur_g: Variant = cg_arr[ck] if ck < cg_arr.size() else null
			var cur_gi := -1 if (cur_g == null or int(cur_g) == Uw2Flags.EMPTY_SLOT) else int(cur_g)
			var sel_g := Uw2ExpShared.make_select_field("货格 %d" % (ck + 1), good_opts, cur_gi, func(v: int) -> void:
				if ck < cg_arr.size(): cg_arr[ck] = null if v < 0 else v
				if ck < ca_arr.size():
					if v < 0: ca_arr[ck] = 0
					elif int(ca_arr[ck]) <= 0: ca_arr[ck] = 10
				Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_fn.call(""); refresh.call()
			)
			sel_g.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var amt_ed := Uw2ExpShared.make_num_editor("数量", int(ca_arr[ck]) if ck < ca_arr.size() else 0, 0, 9999, func(v: int) -> void:
				if ck < ca_arr.size(): ca_arr[ck] = v
				if v == 0 and ck < cg_arr.size():
					cg_arr[ck] = null
					var ob := sel_g.get_child(1) as OptionButton
					if ob != null: ob.selected = 0
				Uw2ExpShared.recalc_ship_slot_load(st, sel_slot); sync_cargo_hdr.call(); sync_fn.call("")
			)
			amt_ed.custom_minimum_size = Vector2(140, 0)
			hrow2.add_child(sel_g); hrow2.add_child(amt_ed)
			cg_c["box"].add_child(hrow2)
		rbox.add_child(cg_c["panel"])

	split.add_child(sc_l["scroll"])
	split.add_child(sc_r["scroll"])
	root.add_child(split)
