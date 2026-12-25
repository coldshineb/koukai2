class_name Uw2ExpShared
extends RefCounted
## Shared constants, formatters, reusable editor widgets & map canvases for Expedition Console.
##, &.

const STAT_LABELS := ["统御力", "航海术", "知识", "直觉", "勇气", "剑术", "魅力", "运气"]
const SKILL_ITEMS := [
	[Uw2Flags.SkillFlag["SURVEY"], "测量"],
	[Uw2Flags.SkillFlag["CARTOGRAPHY"], "地图制作"],
	[Uw2Flags.SkillFlag["GUNNERY"], "炮术"],
	[Uw2Flags.SkillFlag["ACCOUNTING"], "会计"],
	[Uw2Flags.SkillFlag["NEGOTIATE"], "交涉"],
]
const COUNTRY_NAMES := ["葡萄牙", "西班牙", "奥斯曼帝国", "英国", "意大利", "荷兰", "无所属/海盗"]
const ROLE_NAMES := ["无职务", "提督", "船长", "助手", "会计", "水手长", "水手"]
const RANK_NAMES := ["无爵位", "士爵", "准爵士", "爵士", "准男爵", "男爵", "子爵", "伯爵", "侯爵", "公爵"]
const PIRATE_RANK_NAMES := ["见习海盗", "战士", "猛士", "英雄"]
const DISC_KIND_NAMES := ["遗迹/历史", "村落/部族", "生物", "植物", "地质奇观", "海兽/传闻", "珍宝", "秘境"]
const GOOD_CATEGORY_NAMES := [
	"食料品", "调味料", "嗜好品", "香料", "医药品",
	"织品", "贵金属", "美术品", "宝石", "武器/矿石",
]
const ITEM_KIND_NAMES := [
	"匕首", "西洋剑", "弯刀", "军刀", "盾牌", "防具", "铠甲",
	"航海工具", "海上用品", "消耗品", "饰品", "宝物", "地图", "遗物",
]
const WEATHER_NAMES := ["晴朗", "多云", "阴雨", "浓雾", "暴风", "暴风雨"]
const DIR_LABELS := ["北", "东北", "东", "东南", "南", "西南", "西", "西北"]
const FALLBACK_PRICE_REGIONS := [
	"伊比利亚", "地中海北岸", "地中海南岸", "北欧", "西非", "东非", "中东",
	"印度", "东南亚", "远东", "加勒比", "中南美", "北美",
]
const FALLBACK_REGION_GROUPS := [
	"伊比利亚", "北欧", "地中海", "非洲", "印度", "东南亚", "远东", "新大陆",
]
const NOBLE_KIND_LABELS := {
	0: "收藏家",
	1: "制图",
	2: "测量校",
	3: "炮术校",
	255: "国王",
}
const FLEET_MISSION_NAMES := {
	0: "0: 回母港/待命",
	1: "1: 港口投资",
	2: "2: 采购贸易",
	3: "3: 袭击港口(必战)",
	4: "4: 追击主角(必战)",
	5: "5: 交战/追击敌舰队",
	6: "6: 巡逻/追击目标",
	7: "7: 护航/特殊(免召回)",
	8: "8: 援护本国舰队",
	9: "9: 返航回母港",
	10: "10: 特殊/探索任务",
	11: "11: 敌对拦截(必战)",
}

static func fmt_num(n: int) -> String:
	return Uw2TextUtil.fmt_num(n)

static func format_lat_lon(x: float, y: float) -> Dictionary:
	var sx := posmod(int(roundf(x)), Uw2SeaMap.SEA_WORLD_W)
	var sy := int(roundf(y))
	var lon_off := (sx + (Uw2SeaMap.SEA_WORLD_W - Uw2SeaMap.GREENWICH_X)) % Uw2SeaMap.SEA_WORLD_W
	var ew := "东经"
	if lon_off > int(Uw2SeaMap.SEA_WORLD_W / 2):
		ew = "西经"
		lon_off = Uw2SeaMap.SEA_WORLD_W - lon_off
	var lon_deg := int(roundf(float(lon_off) / 6.0))
	var d_lat := Uw2SeaMap.EQUATOR_Y - sy
	var ns := "北纬" if d_lat >= 0 else "南纬"
	var lat_deg := int(roundf(float(absi(d_lat)) * 8.0 / 57.0))
	return {
		"lat": "%s%d°" % [ns, lat_deg],
		"lon": "%s%d°" % [ew, lon_deg],
		"full": "%s%d° %s%d°" % [ns, lat_deg, ew, lon_deg],
	}

static func format_game_clock(time_slot: int) -> String:
	var t := clampi(time_slot, 0, 71)
	@warning_ignore("integer_division")
	var hh := int(t / 3)
	var mm := (t % 3) * 20
	return "%02d:%02d" % [hh, mm]

static func get_port_name(st: Uw2GameState, pid: Variant) -> String:
	if pid == null or int(pid) == Uw2Flags.EMPTY_SLOT:
		return "海上"
	var id := int(pid)
	if id < 0 or id >= Uw2WorldHelpers.TOTAL_PORTS:
		return "未知(%d)" % id
	var nm := Uw2TextUtil.clean_text(str(st.port(id).get("name", "")))
	if not nm.is_empty():
		return nm
	return ("补给港 #%d" % id) if id >= 100 else ("港口 #%d" % id)

static func get_person_name(st: Uw2GameState, pid: Variant) -> String:
	if pid == null or int(pid) == Uw2Flags.EMPTY_SLOT:
		return "无"
	var id := int(pid)
	if id < 0 or id >= Uw2WorldHelpers.TOTAL_PERSONS:
		return "人物 #%d" % id
	return Uw2WorldHelpers.person_full_name_by_id(st, id, "航海家 #%d" % id)

static func get_ship_type_name(st: Uw2GameState, type_id: int) -> String:
	if type_id == Uw2Flags.EMPTY_SLOT or type_id < 0:
		return "（空）"
	var slot_idx := (40 + type_id) if type_id < 25 else (65 + (type_id - 25))
	var nm := Uw2TextUtil.clean_text(str(st.ship(slot_idx).get("name", "")))
	return nm if not nm.is_empty() else ("船型 #%d" % type_id)

static func get_price_region_names(msgs: Uw2Messages) -> Array[String]:
	var out: Array[String] = []
	for i in range(13):
		var s := msgs.message_string(0x181 + i).strip_edges() if msgs != null else ""
		out.append(s if not s.is_empty() else FALLBACK_PRICE_REGIONS[i])
	return out

static func get_region_group_names(msgs: Uw2Messages) -> Array[String]:
	var out: Array[String] = []
	for i in range(8):
		var s := msgs.message_string(0x1D1 + i).strip_edges() if msgs != null else ""
		out.append(s if not s.is_empty() else FALLBACK_REGION_GROUPS[i])
	return out

static func get_colony_entry(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets, id: int) -> Dictionary:
	var d := Uw2ColonyAssets.colony_entry(st, gaiden_assets, id)
	var nm := str(d.get("name", "")).strip_edges()
	return {
		"name": nm if not nm.is_empty() else ("地点 #%d" % id),
		"desc": str(d.get("description", "")).strip_edges(),
	}

static func compute_slot_cargo_used(st: Uw2GameState, slot: int) -> int:
	var cs := st.crew_slot(slot)
	var cg: Array = cs.get("cargoGoods", [])
	var ca: Array = cs.get("cargoAmts", [])
	return Uw2FleetRules.calc_cargo_used(
		int(cs.get("water", 0)),
		int(cs.get("food", 0)),
		int(cs.get("material", 0)),
		int(cs.get("ammo", 0)),
		cg,
		ca
	)

static func recalc_ship_slot_load(st: Uw2GameState, slot: int) -> void:
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
	var cs := st.crew_slot(slot)
	if sv.is_empty() or cs.is_empty():
		return
	var cannon_idx := int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]
	var gw := Uw2PortRules.cannon_weight(cannon_idx, st.is_gaiden)
	cs["loadTotal"] = Uw2FleetRules.calc_ship_load_total(
		compute_slot_cargo_used(st, slot),
		gw,
		int(sv.get("guns", 0)),
		int(sv.get("crew", 0))
	)

static func format_trade_log_date(date_word: int) -> String:
	@warning_ignore("integer_division")
	var d := int(date_word / 31)
	@warning_ignore("integer_division")
	var mon := int(d / 12)
	return "%d年%d月%d日" % [mon + 1501, (d % 12) + 1, (date_word % 31) + 1]

static func get_goods_names(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets = null) -> Array:
	if st != null and st.is_gaiden and gaiden_assets != null and gaiden_assets.loaded:
		var gd_goods: Variant = gaiden_assets.script_names.get("goods", [])
		if gd_goods is Array and not (gd_goods as Array).is_empty():
			return gd_goods
	return Uw2NameCatalog.GOODS

static func describe_trade_log(st: Uw2GameState, e: Dictionary, gaiden_assets: Uw2GaidenAssets = null) -> String:
	var t := int(e.get("type", 0))
	var a4 := int(e.get("arg4", 0))
	var a6 := int(e.get("arg6", 0))
	var a8 := int(e.get("arg8", 0))
	var a10 := int(e.get("arg10", 0))
	if t == 0 or t == 1:
		var pname := get_port_name(st, a6 & 0xFF)
		return "%s · 港口: %s · 金额: %d" % ["商业投资" if t == 0 else "工业投资", pname, a4]
	if t == 2:
		@warning_ignore("integer_division")
		var ni := int(a4 / 10)
		var nation: String = str(COUNTRY_NAMES[ni]) if (ni >= 0 and ni < COUNTRY_NAMES.size()) else ("势力#%d" % ni)
		return "海战战报 · %s (%d) · 参数: %d" % [nation, a4, a6]
	if t == 9:
		return "发现/入港 · %s" % get_port_name(st, a4 & 0xFF)
	if t == 12:
		var goods_names := get_goods_names(st, gaiden_assets)
		var gname: String = str(goods_names[a4]) if (a4 >= 0 and a4 < goods_names.size()) else ("商品#%d" % a4)
		var raw32 := ((a6 & 0xFFFF) << 16) | (a8 & 0xFFFF)
		var signed_p := raw32 - 0x100000000 if raw32 >= 0x80000000 else raw32
		return "贸易成交 · %s · 盈亏/额: %d · 数量: %d" % [gname, signed_p, a10]
	return "日志#%d · %d / %d / %d / %d" % [t, a4, a6, a8, a10]

# ---------------- Reusable Styled Widgets ----------------

static func make_row_panel_style(selected: bool = false, _pad_x: int = 10, _pad_y: int = 7, _radius: int = 8) -> StyleBox:
	return Uw2Theme.get_shared_theme().get_stylebox("normal", &"RowCardSelected" if selected else &"RowCard")

static func saved_scroll_y(ctx: Dictionary, scope: String, idx: int = 0) -> int:
	var mem: Variant = ctx.get("scroll_mem", null)
	if mem is Dictionary and mem.has(scope):
		var vals: Array = mem[scope]
		if idx >= 0 and idx < vals.size():
			return (vals[idx] as Vector2i).y
	return 0

static func populate_chunked(list_vbox: VBoxContainer, items: Array, make_row: Callable, initial_count: int = 12, batch_size: int = 8) -> void:
	if list_vbox == null or not is_instance_valid(list_vbox):
		return
	var gen := int(list_vbox.get_meta("_uw2_chunk_gen", 0)) + 1
	list_vbox.set_meta("_uw2_chunk_gen", gen)
	var total := items.size()
	var first_n := mini(total, maxi(1, initial_count))
	for i in range(first_n):
		var row: Control = make_row.call(items[i])
		if row != null:
			list_vbox.add_child(row)
	if first_n >= total:
		return
	var tree: SceneTree = list_vbox.get_tree() if list_vbox.is_inside_tree() else (Engine.get_main_loop() as SceneTree)
	if tree == null:
		for i in range(first_n, total):
			var row: Control = make_row.call(items[i])
			if row != null:
				list_vbox.add_child(row)
		return
	var list_ref: WeakRef = weakref(list_vbox)
	var idx_box := [first_n]
	var step_fn := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(list_vbox, step_fn)
	step_fn[0] = func() -> void:
		var lv := list_ref.get_ref() as VBoxContainer
		if lv == null or lv.is_queued_for_deletion() or not lv.is_inside_tree():
			return
		if int(lv.get_meta("_uw2_chunk_gen", 0)) != gen:
			return
		var start_i := int(idx_box[0])
		var end_i := mini(total, start_i + batch_size)
		for i in range(start_i, end_i):
			var row: Control = make_row.call(items[i])
			if row != null:
				lv.add_child(row)
		idx_box[0] = end_i
		if end_i < total and lv.is_inside_tree():
			lv.get_tree().process_frame.connect(step_fn[0], CONNECT_ONE_SHOT)
	tree.process_frame.connect(step_fn[0], CONNECT_ONE_SHOT)

static func make_chip_row(items: Array, active_key: String, on_pick: Callable) -> HFlowContainer:
	var row := HFlowContainer.new()
	row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_theme_constant_override("h_separation", 6)
	row.add_theme_constant_override("v_separation", 6)
	for pair in items:
		var k := str(pair[0])
		var txt := str(pair[1])
		var is_act := k == active_key
		var btn := Button.new()
		btn.text = txt
		btn.focus_mode = Control.FOCUS_NONE
		btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		btn.custom_minimum_size = Vector2(0, 30)
		btn.set_meta("uw2_no_hover_fx", true)
		btn.theme_type_variation = &"NavyChipButtonActive" if is_act else &"ChipButton"
		Uw2Theme.set_interactive_cursor(btn, true)
		btn.pressed.connect(func() -> void:
			if k == active_key:
				return
			on_pick.call(k)
		)
		row.add_child(btn)
	return row

static func make_badge(text: String, variant: String = "") -> PanelContainer:
	var tone := ""
	if variant == "ok":
		tone = "ok"
	elif variant == "warn":
		tone = "gold"
	elif variant == "err":
		tone = "err"
	var p := Uw2WorkbenchShell.make_pill(text, tone)
	if variant == "muted" or variant == "dim":
		p.modulate.a = 0.72
	return p

static func make_num_editor(label: String, val: int, min_v: int, max_v: int, on_commit: Callable) -> HBoxContainer:
	var compact_ed := Uw2WorkbenchShell.is_compact_global()
	var row := HBoxContainer.new()
	row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_theme_constant_override("separation", 4 if compact_ed else 6)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	var lb := Label.new()
	lb.text = label
	lb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lb.clip_text = true
	lb.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	lb.add_theme_font_size_override("font_size", 11 if compact_ed else 12)
	lb.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var last_val := [val]
	var inp := Uw2WorkbenchShell.make_num_input(val, min_v, max_v, func(n: int) -> void:
		if n != int(last_val[0]):
			last_val[0] = n
			on_commit.call(n)
	, true, true)
	inp.custom_minimum_size = Vector2(56 if compact_ed else 78, 24 if compact_ed else 26)
	row.add_child(lb)
	row.add_child(inp)
	return row

static func make_lazy_option_button(options: Array, current_val: Variant, on_commit: Callable, min_w: float = 110.0) -> OptionButton:
	var sel := OptionButton.new()
	sel.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sel.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	sel.custom_minimum_size = Vector2(minf(min_w, 64.0) if Uw2WorkbenchShell.is_compact_global() else min_w, 26)
	sel.clip_text = true
	sel.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	sel.add_theme_font_size_override("font_size", 12)
	var vals: Array = []
	var labels: Array[String] = []
	var sel_idx := -1
	for opt in options:
		var v: Variant = opt[0]
		var t: String = str(opt[1])
		if sel_idx < 0 and typeof(v) == typeof(current_val) and v == current_val:
			sel_idx = vals.size()
		vals.append(v)
		labels.append(t)
	if sel_idx < 0:
		sel_idx = vals.size()
		vals.append(current_val)
		labels.append("#%s" % str(current_val))

	# Lazy-hydrate popup items when count > 12 so initial tab build never shapes hundreds of hidden PopupMenu rows.
	if labels.size() <= 12:
		for t in labels:
			sel.add_item(t)
		sel.select(sel_idx)
		sel.item_selected.connect(func(idx: int) -> void:
			if idx >= 0 and idx < vals.size():
				on_commit.call(vals[idx])
		)
	else:
		sel.add_item(labels[sel_idx])
		sel.select(0)
		var hydrated := [false]
		var hydrate := func() -> void:
			if hydrated[0]:
				return
			hydrated[0] = true
			sel.clear()
			for t in labels:
				sel.add_item(t)
			sel.select(sel_idx)
		sel.button_down.connect(hydrate)
		sel.get_popup().about_to_popup.connect(func() -> void:
			if not hydrated[0]:
				hydrate.call()
				sel.get_popup().reset_size()
		)
		sel.item_selected.connect(func(idx: int) -> void:
			if not hydrated[0]:
				return
			if idx >= 0 and idx < vals.size():
				on_commit.call(vals[idx])
		)
	return sel

static func make_select_field(label: String, options: Array, current_val: Variant, on_commit: Callable) -> HBoxContainer:
	var row := HBoxContainer.new()
	row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	row.add_theme_constant_override("separation", 6)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	var lb := Label.new()
	lb.text = label
	lb.add_theme_font_override("font", Uw2Theme.build_font(true))
	lb.add_theme_font_size_override("font_size", 12)
	lb.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var sel := make_lazy_option_button(options, current_val, on_commit, 110.0)
	row.add_child(lb)
	row.add_child(sel)
	return row

static func make_checkbox(label: String, checked: bool, on_change: Callable) -> CheckBox:
	var cb := CheckBox.new()
	cb.text = label
	cb.button_pressed = checked
	cb.focus_mode = Control.FOCUS_NONE
	cb.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	cb.add_theme_font_size_override("font_size", 12)
	cb.toggled.connect(func(on: bool) -> void: on_change.call(on))
	return cb

static func make_section_card(title: String) -> Dictionary:
	var ab := Uw2WorkbenchShell.make_action_box(8)
	var bx: VBoxContainer = ab["box"]
	var head := Label.new()
	head.text = title
	head.add_theme_font_override("font", Uw2Theme.build_font(true))
	head.add_theme_font_size_override("font_size", 14)
	head.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	bx.add_child(head)
	return {"panel": ab["panel"], "box": bx}

static func make_summary_box(title: String, badges: Array, kpis: Array) -> PanelContainer:
	var ab := Uw2WorkbenchShell.make_action_box(8)
	var bx: VBoxContainer = ab["box"]
	var hrow := HBoxContainer.new()
	hrow.add_theme_constant_override("separation", 8)
	var tl := Label.new()
	tl.text = title
	tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tl.add_theme_font_override("font", Uw2Theme.build_font(true))
	tl.add_theme_font_size_override("font_size", 15)
	tl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	hrow.add_child(tl)
	for b in badges:
		hrow.add_child(b)
	bx.add_child(hrow)
	var kgrid := GridContainer.new()
	kgrid.columns = mini(3, maxi(1, kpis.size()))
	kgrid.add_theme_constant_override("h_separation", 8)
	kgrid.add_theme_constant_override("v_separation", 6)
	var kpi_vals: Array[Label] = []
	for kpi in kpis:
		var d: Dictionary = kpi
		var vc := Uw2Theme.DANGER_RED if bool(d.get("danger", false)) else Uw2Theme.INK_DARK
		var card := Uw2WorkbenchShell.make_mini_kpi(str(d.get("label", "")), str(d.get("val", "")), vc)
		kgrid.add_child(card)
		kpi_vals.append(card.get_child(0).get_child(1) as Label)
	ab["panel"].set_meta("kpi_vals", kpi_vals)
	bx.add_child(kgrid)
	return ab["panel"]

static func make_scroll_vbox(sep: int = 8) -> Dictionary:
	var content := Uw2WorkbenchShell.make_list_scroll()
	content["list"].add_theme_constant_override("separation", sep)
	return {"scroll": content["scroll"], "box": content["list"]}

static func make_fields_grid(cols: int = 2) -> GridContainer:
	var compact_fg := Uw2WorkbenchShell.is_compact_global()
	var g := GridContainer.new()
	g.columns = mini(cols, 2) if compact_fg else cols
	g.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	g.add_theme_constant_override("h_separation", 8 if compact_fg else 12)
	g.add_theme_constant_override("v_separation", 6)
	return g

class WorldPinsCanvas extends Control:
	var st: Uw2GameState
	var pins: Array
	var selected_key: Variant
	var map_tex: Texture2D

	func _init(p_st: Uw2GameState, p_pins: Array, p_sel: Variant) -> void:
		st = p_st; pins = p_pins; selected_key = p_sel
		map_tex = Uw2Assets.load_texture("res://assets/art/backgrounds/worldmap.png")
		custom_minimum_size = Vector2(360, 180)
		size_flags_horizontal = Control.SIZE_EXPAND_FILL

	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		draw_rect(r, Uw2Theme.NAVY_MID)
		if map_tex != null:
			var tw := float(map_tex.get_width())
			var th := float(map_tex.get_height())
			draw_texture_rect_region(map_tex, r, Rect2(tw * 50.0 / 640.0, th * 50.0 / 400.0, tw * 540.0 / 640.0, th * 270.0 / 400.0))
		for pin_v in pins:
			var pin: Dictionary = pin_v
			var px := fposmod(float(int(pin["x"]) + 720), 2160.0) / 2160.0 * r.size.x
			var py := clampf(float(int(pin["y"])), 0.0, 1080.0) / 1080.0 * r.size.y
			var is_sel := selected_key != null and int(pin["key"]) == int(selected_key)
			draw_circle(Vector2(px, py), 4.2 if is_sel else 2.6, Color(str(pin["color"])))
			if is_sel:
				draw_arc(Vector2(px, py), 7.0, 0.0, TAU, 16, Color.WHITE, 1.5)
		var fl := Uw2WorldHelpers.hero_fleet(st)
		var fx := fposmod(float(int(fl.get("x", 0)) + 720), 2160.0) / 2160.0 * r.size.x
		var fy := clampf(float(int(fl.get("y", 0))), 0.0, 1080.0) / 1080.0 * r.size.y
		draw_circle(Vector2(fx, fy), 4.5, Uw2Theme.DANGER_LIGHT)
		draw_arc(Vector2(fx, fy), 4.5, 0.0, TAU, 16, Color.WHITE, 1.5)

class ExploreMiniCanvas extends Control:
	var st: Uw2GameState

	func _init(p_st: Uw2GameState) -> void:
		st = p_st
		custom_minimum_size = Vector2(270, 72)

	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		draw_rect(r, Uw2Theme.NAVY_SOFT)
		var cw := r.size.x / 90.0
		var ch := r.size.y / 45.0
		for row in range(45):
			for col in range(90):
				if Uw2WorldHelpers.is_world_cell_explored(st, col, row):
					draw_rect(Rect2(float(col) * cw, float(row) * ch, cw + 0.3, ch + 0.3), Uw2Theme.GOLD_MID)
		draw_rect(r, Color(0.604, 0.467, 0.220, 0.55), false, 1.0)
