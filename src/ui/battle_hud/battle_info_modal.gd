class_name Uw2BattleInfoModal
extends RefCounted
## 5-tab Naval Battle Info Modal (参战舰队 / 我方舰船 / 敌方舰船 / 航海士提督 / 作战一览)
## extracted cleanly from Uw2BattleHud to match

static func _ship_slot_label(idx: int) -> String:
	return "旗舰" if idx == 0 else ("%d号" % idx)

static func _ship_status(st: Uw2GameState, b: Uw2BattleScene, slot: Dictionary, b_ptr: int) -> Dictionary:
	if int(slot.get("durability", 0)) <= 0: return {"text": "已击沉", "tone": "err"}
	if b_ptr != 0 and (int(b.combat.ship(b_ptr).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) != 0: return {"text": "已离场", "tone": ""}
	if int(slot.get("crew", 0)) <= 0: return {"text": "无人船", "tone": "gold"}
	if b_ptr != 0 and Uw2GaidenFortress.is_fortress_core_protected(st, b.combat, b_ptr): return {"text": "炮台保护中", "tone": "gold"}
	return {"text": "在战场", "tone": "ok"}

static func _make_section_head(title_t: String, cnt_v: int, tone_s: String) -> HBoxContainer:
	var sh_h := HBoxContainer.new()
	sh_h.add_theme_constant_override("separation", 8)
	sh_h.alignment = BoxContainer.ALIGNMENT_CENTER
	var st_lbl := Uw2Theme.make_label(title_t, 12, true, Uw2Theme.INK_MUTED)
	st_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sh_h.add_child(st_lbl)
	sh_h.add_child(Uw2WorkbenchShell.make_pill(str(cnt_v), tone_s))
	return sh_h

static func _fill_rich_ship_row(card: Button, title_t: String, sub_t: String, right_top: String, right_bot: String, pills: Array, compact: bool = false) -> void:
	var mg := MarginContainer.new(); mg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mg.add_theme_constant_override("margin_left", 8 if compact else 16); mg.add_theme_constant_override("margin_right", 6 if compact else 12)
	mg.add_theme_constant_override("margin_top", 5 if compact else 7); mg.add_theme_constant_override("margin_bottom", 5 if compact else 7)
	var hr := HBoxContainer.new(); hr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hr.add_theme_constant_override("separation", 5 if compact else 10); hr.alignment = BoxContainer.ALIGNMENT_CENTER
	var lv := VBoxContainer.new(); lv.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; lv.alignment = BoxContainer.ALIGNMENT_CENTER
	lv.add_theme_constant_override("separation", 2 if compact else 3)
	var tr := HBoxContainer.new(); tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tr.add_theme_constant_override("separation", 4 if compact else 5); tr.alignment = BoxContainer.ALIGNMENT_BEGIN
	var tl := Uw2Theme.make_label(title_t, 12 if compact else 14, true, Uw2Theme.INK_DARK); tl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tl.clip_text = true; tl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tr.add_child(tl)
	for pl in pills:
		var pnode := Uw2WorkbenchShell.make_pill(str(pl[0]), str(pl[1]), compact)
		pnode.mouse_filter = Control.MOUSE_FILTER_IGNORE
		tr.add_child(pnode)
	var sl := Uw2Theme.make_label(sub_t, 10 if compact else 12, false, Uw2Theme.INK_MUTED); sl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	sl.clip_text = true; sl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	lv.add_child(tr); lv.add_child(sl)
	var rv := VBoxContainer.new(); rv.mouse_filter = Control.MOUSE_FILTER_IGNORE
	rv.alignment = BoxContainer.ALIGNMENT_CENTER; rv.add_theme_constant_override("separation", 1 if compact else 2)
	var rl1 := Uw2Theme.make_label(right_top, 10 if compact else 12, true, Uw2Theme.SECTION_GOLD); rl1.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT; rl1.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var rl2 := Uw2Theme.make_label(right_bot, 10 if compact else 11, false, Uw2Theme.INK_MUTED); rl2.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT; rl2.mouse_filter = Control.MOUSE_FILTER_IGNORE
	rv.add_child(rl1); rv.add_child(rl2)
	hr.add_child(lv); hr.add_child(rv)
	mg.add_child(hr); card.add_child(mg)
	card.custom_minimum_size = Vector2(0, 46 if compact else 56)

static func _fill_portrait_row(art: Uw2ArtRegistry, st: Uw2GameState, card: Button, pid: int, title_t: String, faction_t: String, is_ally_p: bool, sub_t: String, compact: bool = false) -> void:
	var mg := MarginContainer.new(); mg.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mg.add_theme_constant_override("margin_left", 8 if compact else 16); mg.add_theme_constant_override("margin_right", 6 if compact else 10)
	mg.add_theme_constant_override("margin_top", 4 if compact else 6); mg.add_theme_constant_override("margin_bottom", 4 if compact else 6)
	var hr := HBoxContainer.new(); hr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hr.add_theme_constant_override("separation", 6 if compact else 10); hr.alignment = BoxContainer.ALIGNMENT_CENTER
	var p_node := Uw2WorkbenchShell.make_person_portrait(art, st, pid, 30 if compact else 38, 36 if compact else 46)
	p_node.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hr.add_child(p_node)
	var tv := VBoxContainer.new(); tv.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tv.alignment = BoxContainer.ALIGNMENT_CENTER
	tv.add_theme_constant_override("separation", 2 if compact else 3)
	var hd := HBoxContainer.new(); hd.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hd.add_theme_constant_override("separation", 4 if compact else 6); hd.alignment = BoxContainer.ALIGNMENT_CENTER
	var nm := Uw2Theme.make_label(title_t, 12 if compact else 14, true, Uw2Theme.INK_DARK); nm.mouse_filter = Control.MOUSE_FILTER_IGNORE
	nm.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	nm.clip_text = true; nm.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	var fp := Uw2WorkbenchShell.make_pill(faction_t, "ok" if is_ally_p else "err", compact)
	fp.mouse_filter = Control.MOUSE_FILTER_IGNORE
	hd.add_child(nm); hd.add_child(fp)
	var sl := Uw2Theme.make_label(sub_t, 10 if compact else 12, false, Uw2Theme.INK_MUTED); sl.mouse_filter = Control.MOUSE_FILTER_IGNORE
	sl.clip_text = true; sl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	tv.add_child(hd); tv.add_child(sl)
	hr.add_child(tv); mg.add_child(hr); card.add_child(mg)
	card.custom_minimum_size = Vector2(0, 48 if compact else 60)

static func _collect_roster(st: Uw2GameState, b: Uw2BattleScene) -> Dictionary:
	var hf := b.hero_fleet()
	var hero_parity := 0 if b.combat.player_attacks != 0 else 1
	var roles := Uw2NameItems.crew_role_items()
	var fleets: Array = []
	var own_ships: Array = []
	var other_ships: Array = []
	var fleet_by_ptr: Dictionary = {}
	var hero_slot_by_ref: Dictionary = {}
	for i in range(Uw2Flags.FLEET_SHIPS):
		var hs := Uw2WorldHelpers.hero_ship_slot(st, i)
		if (int(hs.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			hero_slot_by_ref[hf * 10 + i + 1] = i

	var ally_alive := 0
	var enemy_alive := 0
	for k in range(4):
		var e_idx := k + 1
		var fl := b.combat.fleet(e_idx)
		var fref := int(fl.get("fleetRef", -1))
		if fref < 0:
			continue
		var is_own := fref == hf
		var is_ally := is_own or ((k & 1) == hero_parity)
		var f_short := "我方" if is_own else ("盟友" if is_ally else ("敌援" if k >= 2 else "敌方"))
		var chain: Array = []
		var sid := int(fl.get("flagshipId", 0))
		while sid != 0:
			chain.append(sid)
			var sh := b.combat.ship(sid)
			var sr := int(sh.get("slotRef", 0))
			if sr > 0:
				var sl := Uw2WorldHelpers.ship_slot_by_ref(st, sr)
				if int(sl.get("durability", 0)) > 0 and (int(sh.get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0:
					if is_ally: ally_alive += 1
					else: enemy_alive += 1
			if is_own: own_ships.append(sid)
			else: other_ships.append(sid)
			sid = int(sh.get("nextShipId", 0))
		var fobj := {"ref": fref, "E": e_idx, "admiral": int(fl.get("admiralId", 0)), "own": is_own, "ally": is_ally, "short": f_short, "ships": chain}
		fleets.append(fobj)
		for p_s in chain:
			fleet_by_ptr[int(p_s)] = fobj
	fleets.sort_custom(func(a: Dictionary, c: Dictionary) -> bool:
		if bool(a["ally"]) != bool(c["ally"]): return bool(a["ally"])
		return bool(a["own"]) and not bool(c["own"])
	)

	var people_map: Dictionary = {}
	var hero_id := st.hero_id()
	var crew_ids: Array = [hero_id]
	for i in range(Uw2Flags.PARTY_SLOTS):
		var c: Variant = st.party_crew(i)
		if c != null and not crew_ids.has(int(c)):
			crew_ids.append(int(c))
	var own_cmd_ships: Dictionary = {}
	var own_flag_ptr := int(own_ships[0]) if not own_ships.is_empty() else 0
	for b_own in own_ships:
		var cap_ref := int(b.combat.ship(int(b_own)).get("captainRef", -1))
		if cap_ref < 0:
			continue
		var cap_sl := Uw2WorldHelpers.ship_slot_by_ref(st, int(b.combat.ship(int(b_own)).get("slotRef", 0)))
		var cap_sn := Uw2TextUtil.clean_text(str(st.ship(int(cap_sl.get("ship", 0))).get("name", "")))
		var lbl_sn := ("旗舰 " + cap_sn) if int(b_own) == own_flag_ptr else cap_sn
		if not own_cmd_ships.has(cap_ref):
			own_cmd_ships[cap_ref] = []
		(own_cmd_ships[cap_ref] as Array).append(lbl_sn)
	var hero_fn := Uw2WorldHelpers.person_full_name_by_id(st, hero_id)
	for cid in crew_ids:
		var pid_c := int(cid)
		var p := st.person(pid_c)
		var r_idx := int(p.get("role", 6))
		var base_r := Uw2TextUtil.clean_text(str(roles[r_idx])) if r_idx >= 0 and r_idx < roles.size() else ""
		var cmd_list: Array = own_cmd_ships.get(pid_c, [])
		var r_lbl := "提督" if pid_c == hero_id else ((("%s 舰长" % base_r) if not base_r.is_empty() else "舰长") if not cmd_list.is_empty() else (base_r if not base_r.is_empty() else "航海士"))
		var ship_title := "、".join(cmd_list) if not cmd_list.is_empty() else ""
		people_map[pid_c] = {"id": pid_c, "ally": true, "ownCrew": true, "short": "我方", "role": r_lbl, "fleetLabel": "%s 舰队" % hero_fn, "shipTitle": ship_title}
	for fobj in fleets:
		var aid := int(fobj["admiral"])
		var f_ships: Array = fobj["ships"]
		var flag_t := ""
		if not f_ships.is_empty():
			var f_sl := Uw2WorldHelpers.ship_slot_by_ref(st, int(b.combat.ship(int(f_ships[0])).get("slotRef", 0)))
			flag_t = "旗舰 %s" % Uw2TextUtil.clean_text(str(st.ship(int(f_sl.get("ship", 0))).get("name", "")))
		if people_map.has(aid):
			people_map[aid]["role"] = "提督"
			if str(people_map[aid].get("shipTitle", "")).is_empty() and not flag_t.is_empty():
				people_map[aid]["shipTitle"] = flag_t
		else:
			people_map[aid] = {"id": aid, "ally": bool(fobj["ally"]), "ownCrew": false, "short": str(fobj["short"]), "role": "提督", "fleetLabel": "%s 舰队" % Uw2WorldHelpers.person_full_name_by_id(st, aid), "shipTitle": flag_t}
	var people_list: Array = people_map.values()
	people_list.sort_custom(func(a: Dictionary, c: Dictionary) -> bool:
		if bool(a["ally"]) != bool(c["ally"]): return bool(a["ally"])
		return int(a["id"]) == hero_id
	)

	var other_has_allies := false
	for sp in other_ships:
		var fo: Dictionary = fleet_by_ptr.get(int(sp), {})
		if bool(fo.get("ally", false)):
			other_has_allies = true; break

	return {
		"fleets": fleets, "own_ships": own_ships, "other_ships": other_ships,
		"fleet_by_ptr": fleet_by_ptr, "hero_slot_by_ref": hero_slot_by_ref,
		"people_list": people_list, "ally_alive": ally_alive, "enemy_alive": enemy_alive,
		"other_has_allies": other_has_allies, "hero_id": hero_id,
	}

static func _render_orders_tab(st: Uw2GameState, b: Uw2BattleScene, own_ships: Array) -> ScrollContainer:
	var sc_o := Uw2WorkbenchShell.make_list_scroll()
	var ol: VBoxContainer = sc_o["list"]
	ol.add_theme_constant_override("separation", 8)
	var fl_id := int(own_ships[0]) if not own_ships.is_empty() else 0
	var s_it := fl_id
	var cnt_o := 0
	while s_it != 0:
		if b.alive(s_it):
			cnt_o += 1
			var sh := b.combat.ship(s_it)
			var slot := Uw2WorldHelpers.ship_slot_by_ref(st, int(sh.get("slotRef", 0)))
			var srec := st.ship(int(slot.get("ship", 0)))
			var num := int(sh.get("affiliation", 0)) & Uw2BattleState.Affiliation["INDEX_MASK"]
			var ab := Uw2WorkbenchShell.make_action_box(6)
			var tr := HBoxContainer.new(); tr.add_theme_constant_override("separation", 8); tr.alignment = BoxContainer.ALIGNMENT_CENTER
			var left_grp := HBoxContainer.new(); left_grp.size_flags_horizontal = Control.SIZE_EXPAND_FILL; left_grp.add_theme_constant_override("separation", 6); left_grp.alignment = BoxContainer.ALIGNMENT_BEGIN
			left_grp.add_child(Uw2Theme.make_label("%s %s" % [_ship_slot_label(num), Uw2TextUtil.clean_text(str(srec.get("name", "")))], 14, true, Uw2Theme.INK_DARK))
			if s_it == fl_id:
				left_grp.add_child(Uw2WorkbenchShell.make_pill("旗舰", "gold"))
			tr.add_child(left_grp)
			var right_grp := HBoxContainer.new(); right_grp.add_theme_constant_override("separation", 5); right_grp.alignment = BoxContainer.ALIGNMENT_END
			if s_it == fl_id:
				right_grp.add_child(Uw2WorkbenchShell.make_pill("提督指挥", "gold"))
			else:
				var f := int(sh.get("orders", 0))
				var form := "撤离" if (f & Uw2BattleState.ShipOrder["RETREAT"]) != 0 else ("集结" if (f & Uw2BattleState.ShipOrder["CONCENTRATE"]) != 0 else "分散")
				var stance := "攻势" if (f & Uw2BattleState.ShipOrder["OFFENSIVE"]) != 0 else "守势"
				var strat := "攻击" if (f & Uw2BattleState.ShipOrder["ATTACK"]) != 0 else "退避"
				var tact := "炮击" if (f & Uw2BattleState.ShipOrder["GUNNERY"]) != 0 else "肉搏"
				right_grp.add_child(Uw2WorkbenchShell.make_pill(form, "gold" if (f & Uw2BattleState.ShipOrder["RETREAT"]) != 0 else ""))
				right_grp.add_child(Uw2WorkbenchShell.make_pill(stance, "err" if (f & Uw2BattleState.ShipOrder["OFFENSIVE"]) != 0 else "ok"))
				right_grp.add_child(Uw2WorkbenchShell.make_pill(strat, "ok" if (f & Uw2BattleState.ShipOrder["ATTACK"]) != 0 else "gold"))
				right_grp.add_child(Uw2WorkbenchShell.make_pill(tact))
				if (f & Uw2BattleState.ShipOrder["HAS_TARGET"]) != 0:
					var t_id := int(sh.get("targetId", 0))
					var ta := int(b.combat.ship(t_id).get("affiliation", 0))
					var stg := "敌援" if (ta & Uw2BattleState.Affiliation["REINFORCEMENT_SLOT"]) != 0 else "敌"
					right_grp.add_child(Uw2WorkbenchShell.make_pill("目标 %s %s" % [stg, Uw2TextUtil.clean_text(_ship_slot_label(ta & Uw2BattleState.Affiliation["INDEX_MASK"]))], "err"))
				else:
					right_grp.add_child(Uw2WorkbenchShell.make_pill("委任"))
			tr.add_child(right_grp)
			ab["box"].add_child(tr)
			ab["box"].add_child(Uw2WorkbenchShell.make_divider())
			ab["box"].add_child(Uw2Theme.make_label("耐久 %d/%d  水手 %d/%d  弹药 %d  战力 %d" % [
				int(slot.get("durability", 0)), int(slot.get("maxDurability", 0)),
				int(slot.get("crew", 0)), int(srec.get("maxCrew", 0)),
				int(sh.get("ammo", 0)), int(sh.get("power", 0)),
			], 12, false, Uw2Theme.INK_MUTED))
			ol.add_child(ab["panel"])
		s_it = int(b.combat.ship(s_it).get("nextShipId", 0))
	if cnt_o == 0:
		ol.add_child(Uw2WorkbenchShell.make_empty_box("当前无存活船只"))
	return sc_o["scroll"]

static func _render_ship_detail(
	st: Uw2GameState, art: Uw2ArtRegistry, b: Uw2BattleScene,
	roster: Dictionary, state: Dictionary, cannons: Array, box: VBoxContainer, b_ptr: int
) -> void:
	var sh := b.combat.ship(b_ptr)
	var s_ref := int(sh.get("slotRef", 0))
	var slot := Uw2WorldHelpers.ship_slot_by_ref(st, s_ref)
	var ship := st.ship(int(slot.get("ship", 0)))
	var tid := int(ship.get("type", 0))
	var ty := st.ship_type(tid)
	var tname := Uw2TextUtil.clean_text(str(st.ship(tid + 40).get("name", "")))
	var fobj: Dictionary = (roster["fleet_by_ptr"] as Dictionary).get(b_ptr, {})
	var hero_slot_by_ref: Dictionary = roster["hero_slot_by_ref"]
	var is_ally := bool(fobj.get("ally", false))
	var is_flag := not fobj.is_empty() and not (fobj["ships"] as Array).is_empty() and int(fobj["ships"][0]) == b_ptr
	var st_m := _ship_status(st, b, slot, b_ptr)
	var c_idx := int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]
	var c_name := Uw2TextUtil.clean_text(str(cannons[c_idx])) if (c_idx > 0 and c_idx < cannons.size()) else "无"
	var g_wt := Uw2PortRules.cannon_weight(c_idx, st.is_gaiden) * int(slot.get("guns", 0)) if c_idx > 0 else 0

	var hero_ab := Uw2WorkbenchShell.make_action_box(8)
	var hrow := HBoxContainer.new(); hrow.add_theme_constant_override("separation", 10); hrow.alignment = BoxContainer.ALIGNMENT_CENTER
	var surl := art.ship_url(tid) if art != null else ""
	if not surl.is_empty():
		var stex := art.get_texture(surl)
		if stex != null:
			var sf := Uw2Theme.make_framed_image(stex, Vector2(108, 81), 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
			hrow.add_child(sf["frame"])
	if hero_slot_by_ref.has(s_ref):
		var fh_id := int(st.crew_slot(int(hero_slot_by_ref[s_ref])).get("figurehead", 0))
		if fh_id > 0 and art != null:
			var ftex := art.get_texture(art.figurehead_url(fh_id))
			if ftex != null:
				var ff := Uw2Theme.make_framed_image(ftex, Vector2(64, 64), 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
				hrow.add_child(ff["frame"])
	var kpi_row := GridContainer.new(); kpi_row.columns = 4; kpi_row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	kpi_row.add_theme_constant_override("h_separation", 8); kpi_row.add_theme_constant_override("v_separation", 6)
	var speed_val := ""
	if hero_slot_by_ref.has(s_ref) and (int(sh.get("affiliation", 0)) & Uw2BattleState.Affiliation["PLAYER_SIDE"]) != 0 and b.sea != null and b.sea.buildings != null:
		speed_val = "%d 节" % ((b.sea.buildings.ship_speed(int(hero_slot_by_ref[s_ref])) + 1) >> 1)
	var fourth_kpi := ["航速", speed_val] if not speed_val.is_empty() else ["射程", str(int(sh.get("range", 0)))]
	for kp in [["弹药", str(int(sh.get("ammo", 0)))], ["战力", str(int(sh.get("power", 0)))], ["士气", str(int(sh.get("morale", 0)))], fourth_kpi]:
		kpi_row.add_child(Uw2WorkbenchShell.make_sup_mini_card(str(kp[0]), str(kp[1])))
	hrow.add_child(kpi_row); hero_ab["box"].add_child(hrow); box.add_child(hero_ab["panel"])

	var det_split := Uw2WorkbenchShell.make_split(0.50)
	var lab := Uw2WorkbenchShell.make_action_box(8); lab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var lb: VBoxContainer = lab["box"]
	lb.add_child(Uw2Theme.make_label(Uw2TextUtil.clean_text(str(ship.get("name", ""))), 17, true, Uw2Theme.INK_DARK))
	var stags := HFlowContainer.new(); stags.add_theme_constant_override("h_separation", 6); stags.add_theme_constant_override("v_separation", 4)
	stags.add_child(Uw2WorkbenchShell.make_pill(str(fobj.get("short", "我方" if is_ally else "敌方")), "ok" if is_ally else "err"))
	if is_flag: stags.add_child(Uw2WorkbenchShell.make_pill("旗舰", "gold"))
	stags.add_child(Uw2WorkbenchShell.make_pill(tname))
	if str(st_m["text"]) != "在战场": stags.add_child(Uw2WorkbenchShell.make_pill(str(st_m["text"]), str(st_m["tone"])))
	lb.add_child(stags)
	lb.add_child(Uw2WorkbenchShell.make_divider())
	var kv_rows: Array = []
	if not fobj.is_empty(): kv_rows.append(["所属舰队", Uw2WorldHelpers.person_full_name_by_id(st, int(fobj["admiral"])), Uw2Theme.INK_DARK])
	kv_rows.append(["船长", Uw2WorldHelpers.person_full_name_by_id(st, int(sh.get("captainRef", 0))), Uw2Theme.INK_DARK])
	kv_rows.append(["火炮", ("%s %d/%d 门%s" % [c_name, int(slot.get("guns", 0)), int(ship.get("maxGuns", 0)), ("（重 %d）" % g_wt) if g_wt > 0 else ""]) if c_idx > 0 else c_name, Uw2Theme.INK_DARK])
	if not speed_val.is_empty():
		kv_rows.append(["射程", str(int(sh.get("range", 0))), Uw2Theme.INK_DARK])
	var min_c := int(ty.get("minCrew", 1))
	kv_rows.append(["必要水手", "%d 名" % min_c, Uw2Theme.NOTICE_DANGER_TITLE if int(slot.get("crew", 0)) < min_c else Uw2Theme.INK_DARK])
	if hero_slot_by_ref.has(s_ref):
		var cs := st.crew_slot(int(hero_slot_by_ref[s_ref]))
		var tot_c := int(slot.get("crew", 0))
		@warning_ignore("integer_division")
		var w_c := int(int(cs.get("lookRatio", 50)) * tot_c / 100)
		@warning_ignore("integer_division")
		var d_c := int(int(cs.get("navRatio", 25)) * tot_c / 100)
		kv_rows.append(["水手分工", "驾驶 %d  瞭望 %d  甲板 %d" % [d_c, w_c, maxi(0, tot_c - w_c - d_c)], Uw2Theme.INK_DARK])
	for ki in range(kv_rows.size()):
		if ki > 0:
			lb.add_child(Uw2WorkbenchShell.make_dashed_divider())
		lb.add_child(Uw2WorkbenchShell.make_kv_row(str(kv_rows[ki][0]), str(kv_rows[ki][1]), kv_rows[ki][2] as Color))

	var rab := Uw2WorkbenchShell.make_action_box(8); rab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var rb: VBoxContainer = rab["box"]
	rb.add_child(Uw2Theme.make_label("船体性能", 12, true, Uw2Theme.INK_MUTED))
	var prev_sb: Dictionary = state["prev_ship_bars"]
	var next_sb := {}
	var add_bar := func(lbl_t: String, cur_v: int, mx_v: int, tone_s: String) -> void:
		var ratio := clampf(float(cur_v) / float(maxi(1, mx_v)), 0.0, 1.0)
		var from_r := float(prev_sb.get(lbl_t, -1.0))
		next_sb[lbl_t] = ratio
		rb.add_child(Uw2WorkbenchShell.make_bar_row(lbl_t, cur_v, mx_v, tone_s, "%d / %d" % [cur_v, mx_v], 8, from_r))
	add_bar.call("耐久", int(slot.get("durability", 0)), int(slot.get("maxDurability", 1)), "auto")
	var c_tone := "red" if (int(slot.get("crew", 0)) < min_c or (int(ship.get("maxCrew", 1)) > 0 and int(slot.get("crew", 0)) * 100 < int(ship.get("maxCrew", 1)) * 35)) else "green"
	add_bar.call("水手", int(slot.get("crew", 0)), int(ship.get("maxCrew", 1)), c_tone)
	add_bar.call("转向", int(slot.get("turn", 0)), int(ty.get("turn", 1)), "gold")
	add_bar.call("推进", int(slot.get("propulsion", 0)), int(ty.get("propulsion", 1)), "gold")
	var mor := int(sh.get("morale", 0))
	add_bar.call("士气", mor, 100, "red" if mor < 35 else "green")
	state["prev_ship_bars"] = next_sb
	det_split.add_child(lab["panel"]); det_split.add_child(rab["panel"])
	box.add_child(det_split)

static func _render_fleet_detail(
	st: Uw2GameState, art: Uw2ArtRegistry, b: Uw2BattleScene,
	roster: Dictionary, state: Dictionary, fo_sel: Dictionary, det: VBoxContainer, on_redraw: Callable
) -> void:
	var aid := int(fo_sel["admiral"])
	var fl_rec := st.fleet(int(fo_sel["ref"]))
	var chain: Array = fo_sel["ships"]
	var p_adm := st.person(aid)
	var alv := 0; var tot_c := 0; var tot_g := 0; var min_d := 100; var min_t := 100; var min_p := 100
	for ptr in chain:
		var s_d := b.combat.ship(int(ptr))
		var sl := Uw2WorldHelpers.ship_slot_by_ref(st, int(s_d.get("slotRef", 0)))
		if int(sl.get("durability", 0)) > 0 and (int(s_d.get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0: alv += 1
		tot_c += int(sl.get("crew", 0)); tot_g += int(sl.get("guns", 0))
		min_d = mini(min_d, int(sl.get("durability", 0)))
		min_t = mini(min_t, int(sl.get("turn", 0)))
		min_p = mini(min_p, int(sl.get("propulsion", 0)))

	var sum_ab := Uw2WorkbenchShell.make_action_box(10)
	var sh_r := HBoxContainer.new(); sh_r.add_theme_constant_override("separation", 12); sh_r.alignment = BoxContainer.ALIGNMENT_CENTER
	sh_r.add_child(Uw2WorkbenchShell.make_person_portrait(art, st, aid, 48, 60))
	var av := VBoxContainer.new(); av.add_theme_constant_override("separation", 5)
	av.add_child(Uw2Theme.make_label("%s 舰队" % Uw2WorldHelpers.person_full_name_by_id(st, aid), 16, true, Uw2Theme.INK_DARK))
	var atags := HBoxContainer.new(); atags.add_theme_constant_override("separation", 5)
	atags.add_child(Uw2WorkbenchShell.make_pill(str(fo_sel["short"]), "ok" if bool(fo_sel["ally"]) else "err"))
	atags.add_child(Uw2WorkbenchShell.make_pill("航海 Lv.%d" % int(p_adm.get("navLevel", 1))))
	atags.add_child(Uw2WorkbenchShell.make_pill("战斗 Lv.%d" % int(p_adm.get("battleLevel", 1))))
	av.add_child(atags); sh_r.add_child(av)
	var kgrid := GridContainer.new(); kgrid.columns = 3
	kgrid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	kgrid.add_theme_constant_override("h_separation", 6); kgrid.add_theme_constant_override("v_separation", 6)
	for kp in [
		["存活", "%d/%d 艘" % [alv, chain.size()], Uw2Theme.NOTICE_DANGER_TITLE if alv == 0 else Uw2Theme.INK_DARK],
		["水手", "%d 名" % tot_c, Uw2Theme.INK_DARK],
		["火炮", "%d 门" % tot_g, Uw2Theme.INK_DARK],
		["最低耐久", str(min_d if not chain.is_empty() else 0), Uw2Theme.NOTICE_DANGER_TITLE if (not chain.is_empty() and min_d < 40) else Uw2Theme.INK_DARK],
		["转向/推进", "%d / %d" % [min_t if not chain.is_empty() else 0, min_p if not chain.is_empty() else 0], Uw2Theme.INK_DARK],
		["战力", str(int(fl_rec.get("strength", 0))), Uw2Theme.INK_DARK],
	]:
		kgrid.add_child(Uw2WorkbenchShell.make_mini_kpi(str(kp[0]), str(kp[1]), kp[2] as Color))
	sh_r.add_child(kgrid)
	sum_ab["box"].add_child(sh_r); det.add_child(sum_ab["panel"])

	det.add_child(_make_section_head("舰队舰船", chain.size(), "ok" if bool(fo_sel["ally"]) else "err"))
	var rows := VBoxContainer.new()
	rows.add_theme_constant_override("separation", 0)
	det.add_child(rows)
	var own_ships: Array = roster["own_ships"]
	var other_ships: Array = roster["other_ships"]
	var flag_ptr := int(chain[0]) if not chain.is_empty() else 0
	for ptr in chain:
		var b_ptr := int(ptr)
		var s_d := b.combat.ship(b_ptr)
		var sl := Uw2WorldHelpers.ship_slot_by_ref(st, int(s_d.get("slotRef", 0)))
		var srec := st.ship(int(sl.get("ship", 0)))
		var tname_s := Uw2TextUtil.clean_text(str(st.ship(int(srec.get("type", 0)) + 40).get("name", "")))
		var st_m := _ship_status(st, b, sl, b_ptr)
		var pills_s: Array = []
		if b_ptr == flag_ptr: pills_s.append(["旗舰", "gold"])
		if str(st_m["text"]) != "在战场": pills_s.append([str(st_m["text"]), str(st_m["tone"])])
		var srow := Uw2WorkbenchShell.make_row_card(false, func() -> void:
			if own_ships.has(b_ptr):
				state["tab"] = 1; state["sel"][1] = own_ships.find(b_ptr); state["filter"][1] = "all"; on_redraw.call()
			elif other_ships.has(b_ptr):
				state["tab"] = 2; state["sel"][2] = other_ships.find(b_ptr); state["filter"][2] = "all"; on_redraw.call()
		)
		srow.set_meta("uw2_nav_skip", true)
		_fill_rich_ship_row(srow, Uw2TextUtil.clean_text(str(srec.get("name", ""))), tname_s, "耐久 %d/%d" % [int(sl.get("durability", 0)), int(sl.get("maxDurability", 0))], "水手 %d/%d" % [int(sl.get("crew", 0)), int(srec.get("maxCrew", 0))], pills_s)
		rows.add_child(srow)

static func _render_person_detail(
	st: Uw2GameState, art: Uw2ArtRegistry, hero_id: int,
	state: Dictionary, pe_sel: Dictionary, det: VBoxContainer
) -> void:
	const SKILL_NAMES := ["测量", "地图制作", "炮术", "会计", "交涉"]
	const STAT_NAMES := ["统御力", "航海术", "知识", "直觉", "勇气", "剑术", "魅力", "运气"]
	var pid := int(pe_sel["id"])
	var p := st.person(pid)
	var psplit := Uw2WorkbenchShell.make_split(0.50)
	var pl := Uw2WorkbenchShell.make_action_box(8); pl["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var ph := HBoxContainer.new(); ph.add_theme_constant_override("separation", 12); ph.alignment = BoxContainer.ALIGNMENT_BEGIN
	var p_ava := Uw2WorkbenchShell.make_person_portrait(art, st, pid, 72, 90)
	p_ava.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	ph.add_child(p_ava)
	var pv := VBoxContainer.new(); pv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; pv.size_flags_vertical = Control.SIZE_SHRINK_BEGIN; pv.add_theme_constant_override("separation", 6)
	pv.add_child(Uw2Theme.make_label(Uw2WorldHelpers.person_full_name_by_id(st, pid), 17, true, Uw2Theme.INK_DARK))
	var pt := HFlowContainer.new(); pt.add_theme_constant_override("h_separation", 5); pt.add_theme_constant_override("v_separation", 4)
	pt.add_child(Uw2WorkbenchShell.make_pill(str(pe_sel["short"]), "ok" if bool(pe_sel["ally"]) else "err"))
	pt.add_child(Uw2WorkbenchShell.make_pill("%d 岁" % int(p.get("age", 20))))
	pt.add_child(Uw2WorkbenchShell.make_pill(str(pe_sel["role"]), "gold"))
	var p_stitle := str(pe_sel.get("shipTitle", ""))
	if not p_stitle.is_empty():
		pt.add_child(Uw2WorkbenchShell.make_pill(p_stitle))
	pv.add_child(pt); ph.add_child(pv); pl["box"].add_child(ph)
	var p_kvs: Array = []
	p_kvs.append(["所属舰队", str(pe_sel["fleetLabel"]), Uw2Theme.INK_DARK, ""])
	if bool(pe_sel["ownCrew"]) and pid != hero_id:
		var loy_v := int(p.get("loyalty", 50))
		p_kvs.append(["忠诚", str(loy_v), Uw2Theme.NOTICE_DANGER_TITLE if loy_v < 30 else Uw2Theme.INK_DARK, ""])
	if pid == hero_id:
		var hd := st.get_hero_data()
		var rk := int(hd.get("rank", 0))
		if st.is_gaiden and hero_id == 1:
			var pir_i := clampi(rk, 0, Uw2ExpShared.PIRATE_RANK_NAMES.size() - 1)
			p_kvs.append(["海盗等级", str(Uw2ExpShared.PIRATE_RANK_NAMES[pir_i]), Uw2Theme.SECTION_GOLD, ""])
		else:
			var rk_items := Uw2NameCatalog.OTTOMAN_TITLES if hero_id == 5 else Uw2NameCatalog.TITLES
			var rk_lbl := str(rk_items[rk]) if rk > 0 and rk < rk_items.size() else "无"
			p_kvs.append(["爵位", rk_lbl, Uw2Theme.SECTION_GOLD, ""])
	elif bool(pe_sel["ownCrew"]):
		for pi_s in range(Uw2Flags.PARTY_SLOTS):
			var pc_v: Variant = st.party_crew(pi_s)
			if pc_v != null and int(pc_v) == pid:
				p_kvs.append(["酬金", "%d 金币" % (10 * Uw2WorldHelpers.get_party_salary_unit(st, pi_s)), Uw2Theme.SECTION_GOLD, ""])
				break
	var nat_i := clampi(int(p.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"], 0, Uw2NameCatalog.COUNTRIES.size() - 1)
	p_kvs.append(["国籍", str(Uw2NameCatalog.COUNTRIES[nat_i]), Uw2Theme.INK_DARK, ""])
	p_kvs.append(["航海等级", "Lv.%d" % int(p.get("navLevel", 1)), Uw2Theme.INK_DARK, "经验 %d" % int(p.get("navExp", 0))])
	p_kvs.append(["战斗等级", "Lv.%d" % int(p.get("battleLevel", 1)), Uw2Theme.INK_DARK, "经验 %d" % int(p.get("battleExp", 0))])
	for pki in range(p_kvs.size()):
		if pki > 0:
			pl["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
		pl["box"].add_child(Uw2WorkbenchShell.make_kv_row(str(p_kvs[pki][0]), str(p_kvs[pki][1]), p_kvs[pki][2] as Color, str(p_kvs[pki][3])))
	pl["box"].add_child(Uw2WorkbenchShell.make_dashed_divider())
	pl["box"].add_child(Uw2Theme.make_label("技能", 12, true, Uw2Theme.INK_MUTED))
	var sk_flow := HFlowContainer.new(); sk_flow.add_theme_constant_override("h_separation", 6); sk_flow.add_theme_constant_override("v_separation", 4)
	var sk_bits := int(p.get("skills", 0))
	for si in range(SKILL_NAMES.size()):
		var has_sk := (sk_bits & (Uw2Flags.SkillFlag["SURVEY"] >> si)) != 0
		sk_flow.add_child(Uw2WorkbenchShell.make_skill_pill(SKILL_NAMES[si], has_sk))
	pl["box"].add_child(sk_flow)

	var pr_ab := Uw2WorkbenchShell.make_action_box(8); pr_ab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var sgrid := GridContainer.new(); sgrid.columns = 2
	sgrid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sgrid.add_theme_constant_override("h_separation", 14); sgrid.add_theme_constant_override("v_separation", 10)
	var prev_pb: Dictionary = state["prev_person_bars"]
	var next_pb := {}
	var stats: Array = p.get("stats", [])
	for si in range(mini(8, stats.size())):
		var sv := int(stats[si])
		var ratio := clampf(float(sv) / 100.0, 0.0, 1.0)
		var sname_k := str(STAT_NAMES[si])
		var from_r := float(prev_pb.get(sname_k, -1.0))
		next_pb[sname_k] = ratio
		sgrid.add_child(Uw2WorkbenchShell.make_bar_row(sname_k, sv, 100, "" if sv >= 80 else "green", str(sv), 7, from_r))
	state["prev_person_bars"] = next_pb
	pr_ab["box"].add_child(sgrid)
	psplit.add_child(pl["panel"]); psplit.add_child(pr_ab["panel"])
	det.add_child(psplit)

static func open(modal_layer: Control, st: Uw2GameState, art: Uw2ArtRegistry, b: Uw2BattleScene, ship_ptr: int = 0) -> Uw2WorkbenchShell:
	var roster := _collect_roster(st, b)
	var fleets: Array = roster["fleets"]
	var own_ships: Array = roster["own_ships"]
	var other_ships: Array = roster["other_ships"]
	var fleet_by_ptr: Dictionary = roster["fleet_by_ptr"]
	var people_list: Array = roster["people_list"]
	var other_has_allies := bool(roster["other_has_allies"])
	var cannons := Uw2NameItems.cannon_items(st.is_gaiden)

	var shell := Uw2WorkbenchShell.new("海战情报", "wide", "", true)
	modal_layer.add_child(shell)
	shell.add_header_pill("我方 %d 艘" % int(roster["ally_alive"]), "ok")
	shell.add_header_pill("敌方 %d 艘" % int(roster["enemy_alive"]), "err")

	var init_tab := 0
	var init_sel := 0
	if ship_ptr != 0:
		if own_ships.has(ship_ptr):
			init_tab = 1; init_sel = own_ships.find(ship_ptr)
		elif other_ships.has(ship_ptr):
			init_tab = 2; init_sel = other_ships.find(ship_ptr)
	var state := {"tab": init_tab, "sel": [0, 0, 0, 0, 0], "filter": ["all", "all", "all", "all", "all"], "scroll_refs": {}, "scroll_pos": {}, "prev_tab": -1, "prev_ship_bars": {}, "prev_person_bars": {}}
	state["sel"][init_tab] = init_sel

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		var srefs: Dictionary = state["scroll_refs"]
		var spos: Dictionary = state["scroll_pos"]
		var prev_t := int(state["prev_tab"])
		if prev_t >= 0:
			for sk in srefs.keys():
				if is_instance_valid(srefs[sk]):
					spos["%d_%s" % [prev_t, sk]] = (srefs[sk] as ScrollContainer).scroll_vertical
		srefs.clear()
		if prev_t != int(state["tab"]):
			state["prev_ship_bars"] = {}
			state["prev_person_bars"] = {}
		state["prev_tab"] = int(state["tab"])
		var t_idx := int(state["tab"])
		shell.set_tabs([
			{"label": "参战舰队 (%d)" % fleets.size(), "active": t_idx == 0, "on_click": func() -> void: state["tab"] = 0; render_fn[0].call()},
			{"label": "我方舰船 (%d)" % own_ships.size(), "active": t_idx == 1, "on_click": func() -> void: state["tab"] = 1; render_fn[0].call()},
			{"label": "%s (%d)" % [("他方舰船" if other_has_allies else "敌方舰船"), other_ships.size()], "active": t_idx == 2, "on_click": func() -> void: state["tab"] = 2; render_fn[0].call()},
			{"label": "航海士 / 提督 (%d)" % people_list.size(), "active": t_idx == 3, "on_click": func() -> void: state["tab"] = 3; render_fn[0].call()},
			{"label": "作战一览", "active": t_idx == 4, "on_click": func() -> void: state["tab"] = 4; render_fn[0].call()},
		])
		shell.clear_body()

		if t_idx == 4:
			shell.body_vbox.add_child(_render_orders_tab(st, b, own_ships))
			return

		var compact_bi := Uw2WorkbenchShell.is_compact_viewport(shell)
		var split := Uw2WorkbenchShell.make_split(0.40 if compact_bi else 0.32)
		var lp := Uw2WorkbenchShell.make_pane("", 0.86 if compact_bi else 0.62)
		var sc_l := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc_l["list"]
		var rp := Uw2WorkbenchShell.make_pane("", 1.14 if compact_bi else 1.38)
		var sc_r := Uw2WorkbenchShell.make_list_scroll(); var det: VBoxContainer = sc_r["list"]
		det.add_theme_constant_override("separation", 10)
		rp["root"].add_child(sc_r["scroll"])

		var all_items: Array = fleets if t_idx == 0 else (own_ships if t_idx == 1 else (other_ships if t_idx == 2 else people_list))
		var item_is_ally := func(it: Variant) -> bool:
			if t_idx == 0 or t_idx == 3: return bool((it as Dictionary).get("ally", false))
			return bool((fleet_by_ptr.get(int(it), {}) as Dictionary).get("ally", false))

		var ally_cnt := 0
		for it in all_items:
			if bool(item_is_ally.call(it)): ally_cnt += 1
		var enemy_cnt := all_items.size() - ally_cnt
		var has_both := ally_cnt > 0 and enemy_cnt > 0
		var cur_f := str(state["filter"][t_idx]) if has_both else "all"
		state["filter"][t_idx] = cur_f
		if has_both:
			var chip_bar := HBoxContainer.new()
			chip_bar.add_theme_constant_override("separation", 6)
			for fspec in [["all", "全部 %d" % all_items.size()], ["ally", "我方 %d" % ally_cnt], ["enemy", "敌方 %d" % enemy_cnt]]:
				var fkey := str(fspec[0])
				var cb := Button.new()
				cb.text = str(fspec[1])
				cb.focus_mode = Control.FOCUS_NONE
				cb.theme_type_variation = &"NavyChipButtonActive" if cur_f == fkey else &"ChipButton"
				cb.custom_minimum_size.y = 30
				cb.pressed.connect(func() -> void:
					if cur_f == fkey:
						return
					state["filter"][t_idx] = fkey
					render_fn[0].call()
				)
				chip_bar.add_child(cb)
			lp["root"].add_child(chip_bar)
		lp["root"].add_child(sc_l["scroll"])

		var visible_indices: Array[int] = []
		for i in range(all_items.size()):
			var ia := bool(item_is_ally.call(all_items[i]))
			if cur_f == "all" or (cur_f == "ally" and ia) or (cur_f == "enemy" and not ia):
				visible_indices.append(i)
		var sel_i := int(state["sel"][t_idx])
		if not visible_indices.has(sel_i):
			sel_i = visible_indices[0] if not visible_indices.is_empty() else 0
		state["sel"][t_idx] = sel_i

		if visible_indices.is_empty():
			det.add_child(Uw2WorkbenchShell.make_empty_box("无对应条目"))
		else:
			var ally_grp: Array[int] = []
			var enemy_grp: Array[int] = []
			for vi in visible_indices:
				if bool(item_is_ally.call(all_items[vi])): ally_grp.append(vi)
				else: enemy_grp.append(vi)
			var grp_titles := ["我方舰队", "敌方舰队"] if t_idx == 0 else (["我方", "敌方"] if t_idx == 3 else ["我方盟友舰船", "敌方舰船"])
			for gpair in [[grp_titles[0], ally_grp, "ok"], [grp_titles[1], enemy_grp, "err"]]:
				var g_list: Array = gpair[1]
				if g_list.is_empty(): continue
				if has_both and cur_f == "all":
					lst.add_child(_make_section_head(str(gpair[0]), g_list.size(), str(gpair[2])))
				for idx in g_list:
					var i_cap := int(idx)
					var card := Uw2WorkbenchShell.make_row_card(i_cap == sel_i, func() -> void: state["sel"][t_idx] = i_cap; render_fn[0].call())
					if t_idx == 0:
						var fo: Dictionary = fleets[i_cap]
						var aid_r := int(fo["admiral"])
						var ch_r: Array = fo["ships"]
						var alv_r := 0; var tc_r := 0; var tg_r := 0
						for p_r in ch_r:
							var sd_r := b.combat.ship(int(p_r))
							var sl_r := Uw2WorldHelpers.ship_slot_by_ref(st, int(sd_r.get("slotRef", 0)))
							if int(sl_r.get("durability", 0)) > 0 and (int(sd_r.get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0: alv_r += 1
							tc_r += int(sl_r.get("crew", 0)); tg_r += int(sl_r.get("guns", 0))
						_fill_portrait_row(art, st, card, aid_r, "%s 舰队" % Uw2WorldHelpers.person_full_name_by_id(st, aid_r), str(fo["short"]), bool(fo["ally"]), "%d/%d 艘" % [alv_r, ch_r.size()], compact_bi)
					elif t_idx == 1 or t_idx == 2:
						var b_ptr := int(all_items[i_cap])
						var sh := b.combat.ship(b_ptr)
						var sl := Uw2WorldHelpers.ship_slot_by_ref(st, int(sh.get("slotRef", 0)))
						var srec := st.ship(int(sl.get("ship", 0)))
						var tid_r := int(srec.get("type", 0))
						var tname_r := Uw2TextUtil.clean_text(str(st.ship(tid_r + 40).get("name", "")))
						var fo_r: Dictionary = fleet_by_ptr.get(b_ptr, {})
						var st_r := _ship_status(st, b, sl, b_ptr)
						var pills_r: Array = []
						if t_idx == 2 and other_has_allies: pills_r.append([str(fo_r.get("short", "敌方")), "ok" if bool(fo_r.get("ally", false)) else "err"])
						if not fo_r.is_empty() and not (fo_r["ships"] as Array).is_empty() and int(fo_r["ships"][0]) == b_ptr: pills_r.append(["旗舰", "gold"])
						if str(st_r["text"]) != "在战场": pills_r.append([str(st_r["text"]), str(st_r["tone"])])
						_fill_rich_ship_row(card, Uw2TextUtil.clean_text(str(srec.get("name", ""))), tname_r, "耐 %d/%d" % [int(sl.get("durability", 0)), int(sl.get("maxDurability", 0))], "战力 %d" % int(sh.get("power", 0)), pills_r, compact_bi)
					else:
						var pe: Dictionary = people_list[i_cap]
						var p_r := st.person(int(pe["id"]))
						var st_p := str(pe.get("shipTitle", ""))
						var sub_p := "%s  %s" % [str(pe["role"]), st_p] if not st_p.is_empty() else str(pe["role"])
						_fill_portrait_row(art, st, card, int(pe["id"]), Uw2WorldHelpers.person_full_name_by_id(st, int(pe["id"])), str(pe["short"]), bool(pe["ally"]), sub_p, compact_bi)
					lst.add_child(card)

			if t_idx == 0:
				_render_fleet_detail(st, art, b, roster, state, fleets[sel_i] as Dictionary, det, render_fn[0])
			elif t_idx == 1 or t_idx == 2:
				_render_ship_detail(st, art, b, roster, state, cannons, det, int(all_items[sel_i]))
			else:
				_render_person_detail(st, art, int(roster["hero_id"]), state, people_list[sel_i] as Dictionary, det)

		split.add_child(lp["root"]); split.add_child(rp["root"])
		shell.body_vbox.add_child(split)
		(state["scroll_refs"] as Dictionary)["l"] = sc_l["scroll"]
		(state["scroll_refs"] as Dictionary)["r"] = sc_r["scroll"]
		Uw2WorkbenchShell.restore_scroll_pos(sc_l["scroll"], int((state["scroll_pos"] as Dictionary).get("%d_l" % t_idx, 0)))
		Uw2WorkbenchShell.restore_scroll_pos(sc_r["scroll"], int((state["scroll_pos"] as Dictionary).get("%d_r" % t_idx, 0)))

	render_fn[0].call()
	return shell
