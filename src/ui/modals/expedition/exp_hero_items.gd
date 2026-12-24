class_name Uw2ExpHeroItems
extends RefCounted
## Expedition Console Tabs: 主角与金币 (hero) & 随身宝物 (items).
##.

static func render_hero_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var g := st.globals()
	var hd := st.get_hero_data()
	var hero := st.hero_person()
	var cap := Uw2Flags.MAX_CASH
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var sc := Uw2ExpShared.make_scroll_vbox(10)
	var vbox: VBoxContainer = sc["box"]
	var grid := GridContainer.new()
	grid.columns = 2
	grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	grid.add_theme_constant_override("h_separation", 12)
	grid.add_theme_constant_override("v_separation", 12)

	# 1. 资金与存款
	var fin_c := Uw2ExpShared.make_section_card("资金与存款（现金上限 %s）" % Uw2ExpShared.fmt_num(cap))
	fin_c["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var fb: VBoxContainer = fin_c["box"]

	var cash_row := HBoxContainer.new(); cash_row.add_theme_constant_override("separation", 8)
	var cash_inp := LineEdit.new()
	cash_inp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	cash_inp.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	cash_inp.custom_minimum_size = Vector2(0, 28)
	cash_inp.text = str(int(g.get("money", 0)))
	var cash_btn := Button.new(); cash_btn.text = "应用现金"; Uw2WorkbenchShell.style_btn(cash_btn, true, true)
	cash_btn.pressed.connect(func() -> void:
		var raw := cash_inp.text.strip_edges()
		var v := clampi(int(raw) if raw.is_valid_int() else int(g.get("money", 0)), 0, cap)
		g["money"] = v
		sync_fn.call("已设置随身现金为 %s" % Uw2ExpShared.fmt_num(v))
		refresh.call()
	)
	cash_row.add_child(cash_inp); cash_row.add_child(cash_btn)
	fb.add_child(cash_row)

	var preset_vals := [100_000, 1_000_000, 10_000_000, cap]
	var seg := Uw2WorkbenchShell.make_seg_group(["+10万", "+100万", "+1000万", "设为上限"], -1, func(idx: int) -> void:
		var av: int = preset_vals[idx]
		var next := cap if av == cap else mini(cap, int(g.get("money", 0)) + av)
		g["money"] = next
		sync_fn.call("随身现金已更新为 %s" % Uw2ExpShared.fmt_num(next))
		refresh.call()
	)
	fb.add_child(seg)

	var bank_row := HBoxContainer.new(); bank_row.add_theme_constant_override("separation", 8)
	var bank_inp := LineEdit.new()
	bank_inp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	bank_inp.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	bank_inp.custom_minimum_size = Vector2(0, 28)
	bank_inp.text = str(Uw2WorldHelpers.bank_balance(st))
	var bank_btn := Button.new(); bank_btn.text = "设银行存款"; Uw2WorkbenchShell.style_btn(bank_btn, false, true)
	bank_btn.pressed.connect(func() -> void:
		var raw := bank_inp.text.strip_edges()
		var next := int(raw) if raw.is_valid_int() else Uw2WorldHelpers.bank_balance(st)
		Uw2WorldHelpers.set_bank_total(st, next)
		sync_fn.call("银行存款已调整为 %s" % Uw2ExpShared.fmt_num(Uw2WorldHelpers.bank_balance(st)))
		refresh.call()
	)
	bank_row.add_child(bank_inp); bank_row.add_child(bank_btn)
	fb.add_child(bank_row)
	grid.add_child(fin_c["panel"])

	# 2. 爵位/海盗等级、名声与各国声望
	var is_salvador := st.is_gaiden and st.hero_id() == 1
	var fame_c := Uw2ExpShared.make_section_card("海盗等级、上缴金块与名声" if is_salvador else "爵位、名声与各国声望")
	fame_c["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var fm_b: VBoxContainer = fame_c["box"]
	var rank_list := Uw2ExpShared.PIRATE_RANK_NAMES if is_salvador else Uw2ExpShared.RANK_NAMES
	var rank_opts := []
	for ri in range(rank_list.size()):
		rank_opts.append([ri, "%d: %s" % [ri, rank_list[ri]]])
	fm_b.add_child(Uw2ExpShared.make_select_field("海盗等级" if is_salvador else "爵位", rank_opts, int(hd.get("rank", 0)), func(nr: int) -> void:
		hd["rank"] = nr
		sync_fn.call("%s已改为 %s" % ["海盗等级" if is_salvador else "爵位", rank_list[nr] if nr < rank_list.size() else str(nr)])
		refresh.call()
	))
	if is_salvador:
		var hero_prog: Dictionary = st.runtime().get("story", {}).get("hero", {})
		var cur_trib := int(Uw2StoryProgress.read_story_value(hero_prog, "salvador.tributeTotal"))
		fm_b.add_child(Uw2ExpShared.make_num_editor("累计上缴金块", cur_trib, 0, 9999, func(v: int) -> void:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.tributeTotal", v)
			sync_fn.call("累计上缴金块已改为 %d" % v)
			refresh.call()
		))
	var fg := Uw2ExpShared.make_fields_grid(2)
	fg.add_child(Uw2ExpShared.make_num_editor("商业名声", int(hd.get("tradeFame", 0)), 0, 50000, func(v: int) -> void:
		hd["tradeFame"] = v; sync_fn.call(""); refresh.call()
	))
	fg.add_child(Uw2ExpShared.make_num_editor("海盗名声", int(hd.get("pirateFame", 0)), 0, 50000, func(v: int) -> void:
		hd["pirateFame"] = v; sync_fn.call(""); refresh.call()
	))
	fg.add_child(Uw2ExpShared.make_num_editor("冒险名声", int(hd.get("adventureFame", 0)), 0, 50000, func(v: int) -> void:
		hd["adventureFame"] = v; sync_fn.call(""); refresh.call()
	))
	fm_b.add_child(fg)
	var st_arr: Array = hd.get("countryStanding", [])
	var sg := Uw2ExpShared.make_fields_grid(3)
	for i in range(6):
		var ci := i
		sg.add_child(Uw2ExpShared.make_num_editor(Uw2ExpShared.COUNTRY_NAMES[ci], int(st_arr[ci]) if ci < st_arr.size() else 0, 0, 200, func(v: int) -> void:
			if ci < st_arr.size(): st_arr[ci] = v
			sync_fn.call("")
		))
	fm_b.add_child(sg)
	grid.add_child(fame_c["panel"])

	# 3. 主角自身能力与等级
	var hname := Uw2TextUtil.clean_text(str(hero.get("givenName", "")))
	var hs_c := Uw2ExpShared.make_section_card("主角属性 (%s)" % hname)
	hs_c["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var hsb: VBoxContainer = hs_c["box"]
	var hg := Uw2ExpShared.make_fields_grid(2)
	hg.add_child(Uw2ExpShared.make_num_editor("航海等级", int(hero.get("navLevel", 1)), 1, 100, func(v: int) -> void: hero["navLevel"] = v; sync_fn.call("")))
	hg.add_child(Uw2ExpShared.make_num_editor("战斗等级", int(hero.get("battleLevel", 1)), 1, 100, func(v: int) -> void: hero["battleLevel"] = v; sync_fn.call("")))
	hg.add_child(Uw2ExpShared.make_num_editor("航海经验", int(hero.get("navExp", 0)), 0, 65000, func(v: int) -> void: hero["navExp"] = v; sync_fn.call("")))
	hg.add_child(Uw2ExpShared.make_num_editor("战斗经验", int(hero.get("battleExp", 0)), 0, 65000, func(v: int) -> void: hero["battleExp"] = v; sync_fn.call("")))
	var stats_arr: Array = hero.get("stats", [])
	for i in range(8):
		var si := i
		hg.add_child(Uw2ExpShared.make_num_editor(Uw2ExpShared.STAT_LABELS[si], int(stats_arr[si]) if si < stats_arr.size() else 50, 1, 100, func(v: int) -> void:
			if si < stats_arr.size(): stats_arr[si] = v
			sync_fn.call("")
		))
	hsb.add_child(hg)
	var sk_row := HFlowContainer.new(); sk_row.add_theme_constant_override("h_separation", 8)
	for sk in Uw2ExpShared.SKILL_ITEMS:
		var bit := int(sk[0]); var lbl := str(sk[1])
		sk_row.add_child(Uw2ExpShared.make_checkbox(lbl, (int(hero.get("skills", 0)) & bit) != 0, func(on: bool) -> void:
			var cur := int(hero.get("skills", 0))
			hero["skills"] = (cur | bit) if on else (cur & ~bit)
			sync_fn.call("")
		))
	hsb.add_child(sk_row)
	var boost_b := Button.new(); boost_b.text = "主角全属性 100 · 全技能 · 等级 50"; Uw2WorkbenchShell.style_btn(boost_b, false, true)
	boost_b.pressed.connect(func() -> void:
		for i in range(mini(8, stats_arr.size())): stats_arr[i] = 100
		hero["navLevel"] = maxi(int(hero.get("navLevel", 1)), 50)
		hero["battleLevel"] = maxi(int(hero.get("battleLevel", 1)), 50)
		hero["skills"] = int(hero.get("skills", 0)) | Uw2Flags.SkillFlag["ALL"]
		sync_fn.call("已强化主角全属性与技能")
		refresh.call()
	)
	hsb.add_child(boost_b)
	grid.add_child(hs_c["panel"])

	# 4. 当前舰队快速整备
	var fl_c := Uw2ExpShared.make_section_card("当前舰队快速整备")
	fl_c["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var flb: VBoxContainer = fl_c["box"]
	var fl := Uw2WorldHelpers.hero_fleet(st)
	var acts := HFlowContainer.new(); acts.add_theme_constant_override("h_separation", 8); acts.add_theme_constant_override("v_separation", 8)

	var rep_b := Button.new(); rep_b.text = "全舰满耐久修复"; Uw2WorkbenchShell.style_btn(rep_b, true, true)
	rep_b.pressed.connect(func() -> void:
		var fixed := 0
		for i in range(Uw2Flags.FLEET_SHIPS):
			var s := Uw2WorldHelpers.fleet_ship_slot(fl, i)
			if (int(s.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]: continue
			s["durability"] = int(s.get("maxDurability", 100))
			fixed += 1
		Uw2WorldHelpers.update_fleet_strength(fl)
		sync_fn.call("已修复当前舰队 %d 艘船只耐久" % fixed)
	)
	var sup_b := Button.new(); sup_b.text = "补满水手·水粮·弹药·资材"; Uw2WorkbenchShell.style_btn(sup_b, false, true)
	sup_b.pressed.connect(func() -> void:
		var cnt := 0
		for i in range(Uw2Flags.FLEET_SHIPS):
			var s := Uw2WorldHelpers.fleet_ship_slot(fl, i)
			if (int(s.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]: continue
			var ship := st.ship(int(s.get("ship", 0)))
			var cs := st.crew_slot(i)
			s["crew"] = int(ship.get("maxCrew", 50))
			s["guns"] = int(ship.get("maxGuns", 0))
			var free_sp := maxi(40, int(ship.get("maxCargo", 100)))
			@warning_ignore("integer_division")
			var each := mini(250, int(free_sp / 2))
			cs["water"] = maxi(int(cs.get("water", 0)), each * 5)
			cs["food"] = maxi(int(cs.get("food", 0)), each * 5)
			cs["ammo"] = maxi(int(cs.get("ammo", 0)), mini(200, int(ship.get("maxGuns", 0)) * 2))
			cs["material"] = maxi(int(cs.get("material", 0)), 40)
			cs["morale"] = 100
			Uw2ExpShared.recalc_ship_slot_load(st, i)
			cnt += 1
		Uw2WorldHelpers.update_fleet_strength(fl)
		sync_fn.call("已补充 %d 艘现役船水手与物资" % cnt)
	)
	var clr_b := Button.new(); clr_b.text = "补满行动力 / 清异常天候"; Uw2WorkbenchShell.style_btn(clr_b, false, true)
	clr_b.pressed.connect(func() -> void:
		g["weather"] = 0
		g["daysAtSea"] = 0
		sync_fn.call("当前天候已转晴并重置出航天数")
	)
	acts.add_child(rep_b); acts.add_child(sup_b); acts.add_child(clr_b)
	flb.add_child(acts)
	grid.add_child(fl_c["panel"])

	vbox.add_child(grid)
	root.add_child(sc["scroll"])

static func _matches_kind(kind: int, flt: String) -> bool:
	match flt:
		"weapon": return kind >= 0 and kind <= 3
		"armor": return kind >= 4 and kind <= 6
		"navi": return kind == 7 or kind == 8
		"consumable": return kind == 9 or kind == 10
		"treasure": return kind >= 11 and kind <= 13
		_: return true

static func _power_desc(kind: int, power: int) -> String:
	if kind <= 3: return "攻击力 +%d" % power
	if kind <= 6: return "防御力 +%d" % power
	if kind == 12: return "对应发现物 #%d" % power
	if kind == 10 or kind == 11 or kind == 13: return "价值/魅力参数 %d" % power
	return "效果参数 %d" % power

static func _power_lbl(kind: int) -> String:
	if kind <= 3: return "攻击力"
	if kind <= 6: return "防御力"
	if kind == 12: return "对应发现物编号"
	return "效果/价值参数"

static func render_items_tab(root: VBoxContainer, ctx: Dictionary) -> void:
	var st: Uw2GameState = ctx["st"]
	var state: Dictionary = ctx["state"]
	var refresh: Callable = ctx["refresh"]
	var sync_fn: Callable = ctx["sync"]

	var sel_slot := clampi(int(state["item_slot"]), 0, Uw2Flags.INV_SLOTS - 1)
	state["item_slot"] = sel_slot

	var tbar := HBoxContainer.new(); tbar.add_theme_constant_override("separation", 8)
	var fill_b := Button.new(); fill_b.text = "补齐实用航海工具"; Uw2WorkbenchShell.style_btn(fill_b, true, true)
	fill_b.pressed.connect(func() -> void:
		var owned := {}
		var empty_slots: Array[int] = []
		for i in range(Uw2Flags.INV_SLOTS):
			var id_v: Variant = st.inventory(i)
			if id_v == null: empty_slots.append(i)
			else: owned[int(id_v)] = true
		var added := 0
		var si := 0
		for id in range(100):
			if si >= empty_slots.size(): break
			if owned.has(id): continue
			var it := st.get_item(id)
			var kind := int(it.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
			if kind != 7 and kind != 8: continue
			if Uw2TextUtil.clean_text(str(it.get("name", ""))).is_empty(): continue
			st.set_inventory(empty_slots[si], id)
			si += 1; owned[id] = true; added += 1
		sync_fn.call(("已补齐 %d 件实用航海工具" % added) if added > 0 else "无空位或已拥有全部航海工具")
		refresh.call()
	)
	var comp_b := Button.new(); comp_b.text = "整理空位"; Uw2WorkbenchShell.style_btn(comp_b, false, true)
	comp_b.pressed.connect(func() -> void:
		var kept: Array[int] = []
		for i in range(Uw2Flags.INV_SLOTS):
			var id_v: Variant = st.inventory(i)
			if id_v != null: kept.append(int(id_v))
		for i in range(Uw2Flags.INV_SLOTS):
			st.set_inventory(i, kept[i] if i < kept.size() else null)
		sync_fn.call("已整理随身宝物（共 %d 件）" % kept.size())
		refresh.call()
	)
	var clr_b := Button.new(); clr_b.text = "清空选中槽"; clr_b.disabled = st.inventory(sel_slot) == null
	Uw2WorkbenchShell.style_btn(clr_b, false, true)
	clr_b.pressed.connect(func() -> void:
		st.set_inventory(sel_slot, null)
		sync_fn.call("已清空槽位 #%d" % (sel_slot + 1))
		refresh.call()
	)
	tbar.add_child(fill_b); tbar.add_child(comp_b); tbar.add_child(clr_b)
	root.add_child(tbar)

	var split := Uw2WorkbenchShell.make_split(0.38)
	var sc_l := Uw2WorkbenchShell.make_list_scroll()
	sc_l["scroll"].size_flags_stretch_ratio = 0.80
	var lst_l: VBoxContainer = sc_l["list"]
	for i in range(Uw2Flags.INV_SLOTS):
		var si := i
		var id_v: Variant = st.inventory(si)
		var btn := Uw2WorkbenchShell.make_row_card(si == sel_slot, func() -> void:
			state["item_slot"] = si; refresh.call()
		)
		if id_v == null:
			Uw2WorkbenchShell.fill_row_card_lr(btn, "槽位 %d · （空位）\n可从右侧图鉴放入道具" % (si + 1))
		else:
			var iid := int(id_v)
			var it := st.get_item(iid)
			var inm := Uw2TextUtil.clean_text(str(it.get("name", "")))
			if inm.is_empty(): inm = "道具 #%d" % iid
			var kind := int(it.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
			var knm: String = str(Uw2ExpShared.ITEM_KIND_NAMES[kind]) if kind < Uw2ExpShared.ITEM_KIND_NAMES.size() else ("类型%d" % kind)
			var eq := (int(it.get("kindFlags", 0)) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0
			var price := int(it.get("priceDiv100", 0)) * 100
			btn.text = ""
			btn.custom_minimum_size = Vector2(0, 56)
			var vb := VBoxContainer.new()
			vb.set_anchors_preset(Control.PRESET_FULL_RECT)
			vb.offset_left = 12; vb.offset_right = -10; vb.offset_top = 6; vb.offset_bottom = -6
			vb.alignment = BoxContainer.ALIGNMENT_CENTER
			vb.add_theme_constant_override("separation", 3)
			vb.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var top_r := HBoxContainer.new()
			top_r.add_theme_constant_override("separation", 6)
			top_r.alignment = BoxContainer.ALIGNMENT_BEGIN
			top_r.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var nm_l := Label.new()
			nm_l.text = "槽位 %d · #%d %s" % [si + 1, iid, inm]
			nm_l.add_theme_font_override("font", Uw2Theme.build_font(true))
			nm_l.add_theme_font_size_override("font_size", 13)
			nm_l.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			nm_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
			top_r.add_child(nm_l)
			var kb := Uw2ExpShared.make_badge(knm)
			kb.mouse_filter = Control.MOUSE_FILTER_IGNORE
			top_r.add_child(kb)
			if eq:
				var eq_b := Uw2ExpShared.make_badge("已装备", "ok")
				eq_b.mouse_filter = Control.MOUSE_FILTER_IGNORE
				top_r.add_child(eq_b)
			var sub_l := Label.new()
			sub_l.text = "%s · 参考价 %s" % [_power_desc(kind, int(it.get("power", 0))), Uw2ExpShared.fmt_num(price)]
			sub_l.add_theme_font_size_override("font_size", 11)
			sub_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			sub_l.mouse_filter = Control.MOUSE_FILTER_IGNORE
			vb.add_child(top_r); vb.add_child(sub_l)
			btn.add_child(vb)
		lst_l.add_child(btn)

	# Right pane: slot editor + 0..99 catalog
	var rp := VBoxContainer.new()
	rp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	rp.size_flags_vertical = Control.SIZE_EXPAND_FILL
	rp.size_flags_stretch_ratio = 1.30
	rp.add_theme_constant_override("separation", 8)

	var cur_id_v: Variant = st.inventory(sel_slot)
	if cur_id_v == null:
		var ec := Uw2ExpShared.make_section_card("当前选中：槽位 %d（空位）" % (sel_slot + 1))
		var h := Label.new(); h.text = "请在下方道具图鉴中选择道具，点击「放入选中槽」添加到此处。"
		h.add_theme_font_size_override("font_size", 12); h.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		ec["box"].add_child(h)
		rp.add_child(ec["panel"])
	else:
		var cid := int(cur_id_v)
		var cit := st.get_item(cid)
		var cnm := Uw2TextUtil.clean_text(str(cit.get("name", "")))
		if cnm.is_empty(): cnm = "道具 #%d" % cid
		var ckind := int(cit.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
		var cknm: String = str(Uw2ExpShared.ITEM_KIND_NAMES[ckind]) if ckind < Uw2ExpShared.ITEM_KIND_NAMES.size() else ("类型%d" % ckind)
		var ec := Uw2ExpShared.make_section_card("当前选中：槽位 %d · #%d %s（%s）" % [sel_slot + 1, cid, cnm, cknm])
		var eb: VBoxContainer = ec["box"]
		eb.add_child(Uw2ExpShared.make_checkbox("当前已装备", (int(cit.get("kindFlags", 0)) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0, func(on: bool) -> void:
			var kf := int(cit.get("kindFlags", 0))
			cit["kindFlags"] = (kf | Uw2Flags.ItemFlag["EQUIPPED"]) if on else (kf & ~Uw2Flags.ItemFlag["EQUIPPED"])
			sync_fn.call("%s 已%s" % [cnm, "装备" if on else "卸下"])
			refresh.call()
		))
		var ef := Uw2ExpShared.make_fields_grid(2)
		ef.add_child(Uw2ExpShared.make_num_editor(_power_lbl(ckind), int(cit.get("power", 0)), 0, 255, func(v: int) -> void:
			cit["power"] = v; sync_fn.call("已更新 %s 参数为 %d" % [cnm, v]); refresh.call()
		))
		ef.add_child(Uw2ExpShared.make_num_editor("参考价 (百金币)", int(cit.get("priceDiv100", 0)), 0, 65535, func(v: int) -> void:
			cit["priceDiv100"] = v; sync_fn.call("已更新 %s 价格为 %s" % [cnm, Uw2ExpShared.fmt_num(v * 100)]); refresh.call()
		))
		eb.add_child(ef)
		var cb2 := Button.new(); cb2.text = "清空此槽"; cb2.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(cb2, false, true)
		cb2.pressed.connect(func() -> void:
			st.set_inventory(sel_slot, null); sync_fn.call("已清空槽位 #%d" % (sel_slot + 1)); refresh.call()
		)
		eb.add_child(cb2)
		rp.add_child(ec["panel"])

	# Catalog
	var cat_ab := Uw2WorkbenchShell.make_action_box(6)
	cat_ab["panel"].size_flags_vertical = Control.SIZE_EXPAND_FILL
	var cb: VBoxContainer = cat_ab["box"]
	cb.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var search_i := LineEdit.new()
	search_i.placeholder_text = "搜索道具名或编号 (0–99)"
	search_i.text = str(state["item_search"])
	cb.add_child(search_i)
	cb.add_child(Uw2ExpShared.make_chip_row([
		["all", "全部"],
		["weapon", "武器(0-3)"],
		["armor", "防具(4-6)"],
		["navi", "航海工具(7-8)"],
		["consumable", "消耗/饰品(9-10)"],
		["treasure", "宝物/地图/遗物(11-13)"],
	], str(state["item_kind_filter"]), func(v: String) -> void:
		state["item_kind_filter"] = v; refresh.call()
	))
	var sc_cat := Uw2WorkbenchShell.make_list_scroll()
	var cat_list: VBoxContainer = sc_cat["list"]
	cb.add_child(sc_cat["scroll"])

	var render_cat := func() -> void:
		for ch in cat_list.get_children():
			cat_list.remove_child(ch); ch.queue_free()
		var q := str(state["item_search"]).strip_edges().to_lower()
		var kf := str(state["item_kind_filter"])
		var rows: Array = []
		for id in range(100):
			var it := st.get_item(id)
			var nm := Uw2TextUtil.clean_text(str(it.get("name", "")))
			var id_match := (not q.is_empty()) and str(id).find(q) >= 0
			if nm.is_empty() and not id_match: continue
			var kind := int(it.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
			if not _matches_kind(kind, kf): continue
			var dnm := nm if not nm.is_empty() else ("道具 #%d" % id)
			if not q.is_empty() and dnm.to_lower().find(q) < 0 and not id_match: continue
			rows.append({"id": id, "it": it, "kind": kind, "dnm": dnm})
		if rows.is_empty():
			cat_list.add_child(Uw2WorkbenchShell.make_empty_box("没有符合条件的道具"))
			return
		Uw2ExpShared.populate_chunked(cat_list, rows, func(item: Dictionary) -> Control:
			var iid := int(item["id"])
			var it: Dictionary = item["it"]
			var kind := int(item["kind"])
			var item_nm := str(item["dnm"])
			var row_p := PanelContainer.new()
			row_p.add_theme_stylebox_override("panel", Uw2ExpShared.make_row_panel_style(false, 10, 6, 6))
			var rhb := HBoxContainer.new(); rhb.add_theme_constant_override("separation", 8); rhb.alignment = BoxContainer.ALIGNMENT_CENTER
			var lv := VBoxContainer.new(); lv.size_flags_horizontal = Control.SIZE_EXPAND_FILL; lv.add_theme_constant_override("separation", 2)
			var th := HBoxContainer.new(); th.add_theme_constant_override("separation", 5)
			var tl := Label.new(); tl.text = "#%d %s" % [iid, item_nm]
			tl.add_theme_font_override("font", Uw2Theme.build_font(true)); tl.add_theme_font_size_override("font_size", 13)
			var knm: String = str(Uw2ExpShared.ITEM_KIND_NAMES[kind]) if kind < Uw2ExpShared.ITEM_KIND_NAMES.size() else ("类型%d" % kind)
			th.add_child(tl); th.add_child(Uw2ExpShared.make_badge(knm))
			lv.add_child(th)
			var sl := Label.new()
			sl.text = "%s · 参考价 %s" % [_power_desc(kind, int(it.get("power", 0))), Uw2ExpShared.fmt_num(int(it.get("priceDiv100", 0)) * 100)]
			sl.add_theme_font_size_override("font_size", 11); sl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			lv.add_child(sl)
			rhb.add_child(lv)
			var b1 := Button.new(); b1.text = "放入选中槽"; b1.set_meta("uw2_no_hover_fx", true); Uw2WorkbenchShell.style_btn(b1, true, true)
			b1.pressed.connect(func() -> void:
				st.set_inventory(sel_slot, iid)
				sync_fn.call("已将 #%d %s 放入槽位 %d" % [iid, item_nm, sel_slot + 1])
				refresh.call()
			)
			var b2 := Button.new(); b2.text = "放入空位"; b2.set_meta("uw2_no_hover_fx", true); Uw2WorkbenchShell.style_btn(b2, false, true)
			b2.pressed.connect(func() -> void:
				var empty_i := -1
				for k in range(Uw2Flags.INV_SLOTS):
					if st.inventory(k) == null: empty_i = k; break
				if empty_i < 0:
					sync_fn.call("随身宝物 20 格已满，请先清空空位")
					return
				st.set_inventory(empty_i, iid)
				state["item_slot"] = empty_i
				sync_fn.call("已将 #%d %s 放入空槽位 %d" % [iid, item_nm, empty_i + 1])
				refresh.call()
			)
			rhb.add_child(b1); rhb.add_child(b2)
			row_p.add_child(rhb)
			return row_p
		, rows.size(), maxi(1, rows.size()))

	search_i.text_changed.connect(func(nt: String) -> void:
		state["item_search"] = nt; render_cat.call()
	)
	render_cat.call()
	rp.add_child(cat_ab["panel"])

	split.add_child(sc_l["scroll"])
	split.add_child(rp)
	root.add_child(split)
