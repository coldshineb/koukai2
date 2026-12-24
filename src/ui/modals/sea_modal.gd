class_name Uw2SeaModal
extends RefCounted
## Treasure chart viewer & LandModal coastal water resupply helper.

static func _wrap_dx(dx: int) -> int:
	return (((dx % 2160) + 3240) % 2160) - 1080

static func open_treasure_map(
	parent: Control,
	st: Uw2GameState,
	art: Uw2ArtRegistry,
	item_id: int
) -> Uw2WorkbenchShell:
	var it := st.get_item(item_id)
	var iname := Uw2TextUtil.clean_text(str(it.get("name", "")))
	var sh := Uw2WorkbenchShell.new(iname, "md", "", true)
	sh.set_banner_visible(false)
	parent.add_child(sh)

	var tx: int
	var ty: int
	if st.is_gaiden and item_id == 87:
		# 外传「鳞之地图」对应萨尔瓦多第 16 章北方卑尔根 (#41) 线索，并非随机发现物
		var bergen := st.port(41)
		tx = ((int(bergen.get("x", 0)) % 2160) + 2160) % 2160
		ty = int(bergen.get("y", 0))
	else:
		var disc_id := int(it.get("power", 0))
		var disc := st.discovery(disc_id)
		tx = ((int(disc.get("x", 0)) % 2160) + 2160) % 2160
		ty = int(disc.get("y", 0))

	@warning_ignore("integer_division")
	var cell_x := int(tx / Uw2SeaMap.SEA_CELL)
	@warning_ignore("integer_division")
	var cell_y := int(ty / Uw2SeaMap.SEA_CELL)
	if (tx % Uw2SeaMap.SEA_CELL) < int(Uw2SeaMap.SEA_CELL / 2):
		cell_x = (cell_x + (Uw2SeaMap.SEA_CELL_COLS - 1)) % Uw2SeaMap.SEA_CELL_COLS
	if (ty % Uw2SeaMap.SEA_CELL) < int(Uw2SeaMap.SEA_CELL / 2) and cell_y > 0:
		cell_y -= 1
	var base_wx := cell_x * 24
	var base_wy := cell_y * 24

	var tiles48 := PackedByteArray()
	tiles48.resize(48 * 48)
	tiles48.fill(0xFF)
	var wm := Uw2WorldMap.new(Uw2BinJson.load_world_map_bytes())
	var buf := PackedByteArray()
	buf.resize(Uw2SeaMap.SEA_BUF_SIZE)
	var load_quad := func(qx: int, qy: int, bc_raw: int, br: int) -> void:
		var bc := ((bc_raw % Uw2SeaMap.SEA_CELL_COLS) + Uw2SeaMap.SEA_CELL_COLS) % Uw2SeaMap.SEA_CELL_COLS
		if br < 0 or br >= Uw2SeaMap.SEA_CELL_ROWS:
			return
		@warning_ignore("integer_division")
		var it_idx := 3 * int(br / Uw2SeaMap.SEA_CELL_ROWS) + int(bc / Uw2SeaMap.SEA_PAGE_COLS)
		var ox := Uw2SeaMap.SEA_CELL
		var oy := Uw2SeaMap.SEA_CELL
		var r := (br % Uw2SeaMap.SEA_CELL_ROWS) - 1
		var c_idx := (bc % Uw2SeaMap.SEA_PAGE_COLS) - 1
		if c_idx < 0:
			c_idx = 0; ox = 0
		elif c_idx > Uw2SeaMap.SEA_BUF_MAX_COL:
			ox = 2 * Uw2SeaMap.SEA_CELL; c_idx = Uw2SeaMap.SEA_BUF_MAX_COL
		if r < 0:
			r = 0; oy = 0
		elif r > Uw2SeaMap.SEA_BUF_MAX_ROW:
			oy = 2 * Uw2SeaMap.SEA_CELL; r = Uw2SeaMap.SEA_BUF_MAX_ROW
		wm.decode_chart(it_idx, Uw2SeaMap.SEA_PAGE_COLS * r + c_idx, buf)
		for rr in range(24):
			for cc in range(24):
				tiles48[(qy + rr) * 48 + (qx + cc)] = buf[Uw2SeaMap.SEA_BUF_W * (oy + rr) + ox + cc]
	load_quad.call(0, 0, cell_x, cell_y)
	load_quad.call(24, 0, cell_x + 1, cell_y)
	load_quad.call(0, 24, cell_x, cell_y + 1)
	load_quad.call(24, 24, cell_x + 1, cell_y + 1)

	var disc_ports := []
	for p in range(Uw2WorldHelpers.TOTAL_PORTS):
		var pv := st.port(p)
		if (int(pv.get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) == 0:
			continue
		var px := ((int(pv.get("x", 0)) % 2160) + 2160) % 2160
		var py := int(pv.get("y", 0))
		var dx := _wrap_dx(px - base_wx)
		var dy := py - base_wy
		if dx < 0 or dx >= 48 or dy < 0 or dy >= 48:
			continue
		disc_ports.append({"id": p, "dx": dx, "dy": dy, "name": Uw2TextUtil.clean_text(str(pv.get("name", ""))), "supply": p >= Uw2WorldHelpers.NORMAL_PORTS})

	var fl := Uw2WorldHelpers.hero_fleet(st)
	var frx := _wrap_dx((((int(fl.get("x", 0)) % 2160) + 2160) % 2160) - base_wx)
	var fry := int(fl.get("y", 0)) - base_wy
	var fleet_in_box := frx >= 0 and frx < 48 and fry >= 0 and fry < 48
	var rx := _wrap_dx(tx - base_wx)
	var ry := ty - base_wy

	var center := CenterContainer.new()
	center.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	center.size_flags_vertical = Control.SIZE_EXPAND_FILL
	var frame := PanelContainer.new()
	frame.theme_type_variation = &"DarkMapFrame"
	var cv := _TreasureChartCanvas.new(tiles48, rx, ry, frx, fry, fleet_in_box, disc_ports, art)
	var budget := sh.get_body_viewport_budget()
	var cv_side := floorf(clampf(minf(budget.x - 24.0, budget.y - 40.0), 180.0, 432.0))
	cv.custom_minimum_size = Vector2(cv_side, cv_side)
	frame.add_child(cv)
	center.add_child(frame)
	sh.body_vbox.add_child(center)

	if not disc_ports.is_empty() or fleet_in_box:
		var leg := HBoxContainer.new(); leg.alignment = BoxContainer.ALIGNMENT_CENTER; leg.add_theme_constant_override("separation", 18)
		var lx := Label.new(); lx.text = "✕ 藏宝标记"; lx.add_theme_font_size_override("font_size", 13); lx.add_theme_color_override("font_color", Uw2Theme.DANGER_BRIGHT)
		leg.add_child(lx)
		if not disc_ports.is_empty():
			var lp := Label.new(); lp.text = "● 图内已知港"; lp.add_theme_font_size_override("font_size", 13); lp.add_theme_color_override("font_color", Uw2Theme.GOLD_BUTTON)
			leg.add_child(lp)
		if fleet_in_box:
			var lf := Label.new(); lf.text = "● 我方舰队"; lf.add_theme_font_size_override("font_size", 13); lf.add_theme_color_override("font_color", Uw2Theme.DANGER_LIGHT)
			leg.add_child(lf)
		sh.body_vbox.add_child(leg)
	return sh

static func calc_land_water_match_food(ships: Array, water_ration: int = 100, food_ration: int = 100) -> Dictionary:
	var tot_w := 0; var tot_f := 0; var dw := 0.0; var df := 0.0
	for s_v in ships:
		var s: Dictionary = s_v
		tot_w += maxi(0, int(s["waterRaw"]))
		tot_f += maxi(0, int(s["foodRaw"]))
		dw += Uw2FleetRules.daily_supply_cost(int(s["crew"]), water_ration, false)
		df += Uw2FleetRules.daily_supply_cost(int(s["crew"]), food_ration, false)
	var target_w := int(ceil(float(tot_f) * dw / df)) if df > 0.0 else 0
	var rem_raw := target_w - tot_w
	var out := {}
	if rem_raw <= 0:
		return out
	var add_on_ship := func(s: Dictionary, want_raw: int) -> void:
		var sl := int(s["slot"])
		var prev := int(out.get(sl, 0))
		var avail := maxi(0, int(s["free"]) - prev)
		if avail <= 0 or want_raw <= 0: return
		var want := int(ceil(float(want_raw) / 10.0))
		var take := mini(avail, maxi(0, want))
		if take <= 0: return
		out[sl] = prev + take
		rem_raw = maxi(0, rem_raw - take * 10)
	for s_v in ships:
		if rem_raw <= 0: break
		var s: Dictionary = s_v
		var s_df := Uw2FleetRules.daily_supply_cost(int(s["crew"]), food_ration, false)
		var s_dw := Uw2FleetRules.daily_supply_cost(int(s["crew"]), water_ration, false)
		var gap := (int(ceil(float(int(s["foodRaw"])) * s_dw / s_df)) if s_df > 0.0 else 0) - int(s["waterRaw"])
		if gap > 0:
			add_on_ship.call(s, mini(gap, rem_raw))
	for s_v in ships:
		if rem_raw <= 0: break
		add_on_ship.call(s_v, rem_raw)
	return out

static func mount_land_water(
	parent: Control,
	sea_scene: Uw2SeaScene,
	on_commit: Callable
) -> VBoxContainer:
	var st := sea_scene.st
	var b := sea_scene.buildings
	var ships := []
	var tot_free := 0; var tot_w := 0; var tot_f := 0; var dw := 0.0; var df := 0.0
	var w_rat := int(st.party().get("waterRation", 100))
	var f_rat := int(st.party().get("foodRation", 100))
	for sl in b.fleet_slots():
		var sv := Uw2WorldHelpers.hero_ship_slot(st, sl)
		var cs := st.crew_slot(sl)
		var sh := st.ship(int(sv.get("ship", 0)))
		var used := b.cargo_used(sl)
		var max_c := int(sh.get("maxCargo", 0))
		var wr := int(cs.get("water", 0)); var fr := int(cs.get("food", 0))
		@warning_ignore("integer_division")
		var water_cap := maxi(0, int((0x7FFF - wr) / 10))
		var free_c := mini(maxi(0, max_c - used), water_cap)
		var crew := int(sv.get("crew", 0))
		var cap_id := int(cs.get("captain", Uw2Flags.EMPTY_SLOT))
		var cap_n := Uw2TextUtil.clean_text(str(st.person(cap_id).get("givenName", ""))) if cap_id < Uw2WorldHelpers.TOTAL_PERSONS else ""
		ships.append({
			"slot": sl, "name": Uw2TextUtil.clean_text(str(sh.get("name", ""))), "captain": cap_n,
			"crew": crew, "waterRaw": wr, "foodRaw": fr, "usedCargo": used, "maxCargo": max_c, "free": free_c,
		})
		tot_free += free_c; tot_w += maxi(0, wr); tot_f += maxi(0, fr)
		dw += Uw2FleetRules.daily_supply_cost(crew, w_rat, false)
		df += Uw2FleetRules.daily_supply_cost(crew, f_rat, false)
	var target_w := int(ceil(float(tot_f) * dw / df)) if df > 0.0 else 0
	var cur_w_days := int(floorf(float(tot_w) / dw)) if dw > 0.0 else 0
	var food_days := int(floorf(float(tot_f) / df)) if df > 0.0 else 0

	var box := VBoxContainer.new(); box.size_flags_horizontal = Control.SIZE_EXPAND_FILL; box.size_flags_vertical = Control.SIZE_EXPAND_FILL
	box.add_theme_constant_override("separation", 8)
	parent.add_child(box)

	var head_ab := Uw2WorkbenchShell.make_action_box(8)
	var greet_msg := sea_scene.msgs.message_string(Uw2MessageId.FRESHWATER_DISCOVERED)
	var full_msg := sea_scene.msgs.message_string(Uw2MessageId.CARGO_CAPACITY_REACHED)
	head_ab["box"].add_child(Uw2WorkbenchShell.make_speech_box(greet_msg if tot_free > 0 else ("%s %s" % [greet_msg, full_msg]).strip_edges()))

	var srow := HBoxContainer.new(); srow.add_theme_constant_override("separation", 8); srow.alignment = BoxContainer.ALIGNMENT_CENTER
	var days_lbl := Label.new(); days_lbl.add_theme_font_size_override("font_size", 12); days_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var tot_lbl := Label.new(); tot_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tot_lbl.add_theme_font_size_override("font_size", 13)
	var btn_match := Button.new(); btn_match.text = "按粮补水"; Uw2WorkbenchShell.style_btn(btn_match, false, true)
	var btn_fill := Button.new(); btn_fill.text = "全补满"; Uw2WorkbenchShell.style_btn(btn_fill, false, true)
	var btn_clr := Button.new(); btn_clr.text = "0"; Uw2WorkbenchShell.style_btn(btn_clr, false, true)
	var btn_ok := Button.new(); btn_ok.text = "确认补水"; Uw2WorkbenchShell.style_btn(btn_ok, true, true)
	srow.add_child(tot_lbl); srow.add_child(days_lbl); srow.add_child(btn_match); srow.add_child(btn_fill); srow.add_child(btn_clr); srow.add_child(btn_ok)
	head_ab["box"].add_child(srow)
	box.add_child(head_ab["panel"])

	var sc := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc["list"]
	box.add_child(sc["scroll"])

	var draft := {}
	var row_syncs := []
	var sync_all := [Callable()]
	Uw2WorkbenchShell.bind_node_cleanup(box, sync_all)
	sync_all[0] = func() -> void:
		var tot_add := 0
		for s in ships: tot_add += int(draft.get(int(s["slot"]), 0))
		var next_wd := int(floorf(float(tot_w + tot_add * 10) / dw)) if dw > 0.0 else 0
		days_lbl.text = ("出海后淡水 %d→%d 天 · 粮食 %d 天" % [cur_w_days, next_wd, food_days]) if (tot_add > 0 and next_wd != cur_w_days) else ("出海后淡水 %d 天 · 粮食 %d 天" % [next_wd, food_days])
		tot_lbl.text = ("+%d 桶（余空舱 %d/%d）" % [tot_add, tot_free - tot_add, tot_free]) if tot_free > 0 else "全舰队货舱已满"
		btn_match.disabled = tot_free <= 0 or tot_w >= target_w
		btn_fill.disabled = tot_free <= 0 or tot_add >= tot_free
		btn_clr.disabled = tot_add <= 0
		btn_ok.disabled = tot_add <= 0
		for fn in row_syncs: fn.call()

	for s_v in ships:
		var s: Dictionary = s_v
		var sl := int(s["slot"]); var free_c := int(s["free"])
		var cab := Uw2WorkbenchShell.make_action_box(4)
		var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 8); row.alignment = BoxContainer.ALIGNMENT_CENTER
		var tv := VBoxContainer.new(); tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var nl := Label.new(); nl.text = ("%s（船长 %s）" % [str(s["name"]), str(s["captain"])]) if not str(s["captain"]).is_empty() else str(s["name"])
		nl.add_theme_font_size_override("font_size", 14)
		var ml := Label.new(); ml.add_theme_font_size_override("font_size", 12); ml.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		tv.add_child(nl); tv.add_child(ml); row.add_child(tv)
		var slider := HSlider.new(); slider.min_value = 0; slider.max_value = maxi(1, free_c); slider.editable = free_c > 0; slider.custom_minimum_size = Vector2(110, 0)
		var set_d := func(v: int) -> void:
			var nv := clampi(v, 0, free_c)
			if nv > 0: draft[sl] = nv
			else: draft.erase(sl)
			sync_all[0].call()
		slider.value_changed.connect(func(v: float) -> void: set_d.call(int(v)))
		row.add_child(slider)
		var sbtns := []
		for pair in [[-10, "-10"], [-1, "-1"], [1, "+1"], [10, "+10"], [0, "满"]]:
			var sb := Button.new(); sb.text = str(pair[1]); Uw2WorkbenchShell.style_btn(sb, false, true)
			var dv := int(pair[0]); var is_f := str(pair[1]) == "满"
			sb.pressed.connect(func() -> void: set_d.call(free_c if is_f else int(draft.get(sl, 0)) + dv))
			row.add_child(sb); sbtns.append(sb)
		var dl := Label.new(); dl.custom_minimum_size = Vector2(40, 0); dl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		row.add_child(dl); cab["box"].add_child(row); lst.add_child(cab["panel"])
		var cw := float(int(s["waterRaw"])) / 10.0
		@warning_ignore("integer_division")
		var cf := int(int(s["foodRaw"]) / 10)
		var used_c := int(s["usedCargo"]); var max_c := int(s["maxCargo"])
		row_syncs.append(func() -> void:
			var v := int(draft.get(sl, 0))
			ml.text = ("水 %s → %s · 粮 %d · 货舱 %d → %d/%d（余 %d）" % [str(cw), str(cw + float(v)), cf, used_c, used_c + v, max_c, free_c - v]) if v > 0 else ("水 %s · 粮 %d · 货舱 %d/%d（余 %d）" % [str(cw), cf, used_c, max_c, free_c])
			slider.set_value_no_signal(v)
			dl.text = ("+%d" % v) if v > 0 else "0"
			dl.add_theme_color_override("font_color", Uw2Theme.SUCCESS_GREEN if v > 0 else Uw2Theme.INK_MUTED)
			(sbtns[0] as Button).disabled = v <= 0; (sbtns[1] as Button).disabled = v <= 0
			(sbtns[2] as Button).disabled = v >= free_c; (sbtns[3] as Button).disabled = v >= free_c
			(sbtns[4] as Button).disabled = free_c <= 0 or v >= free_c
		)

	btn_match.pressed.connect(func() -> void:
		draft.clear()
		var mf := calc_land_water_match_food(ships, w_rat, f_rat)
		for k in mf.keys(): draft[int(k)] = int(mf[k])
		sync_all[0].call()
	)
	btn_fill.pressed.connect(func() -> void:
		draft.clear()
		for s in ships:
			if int(s["free"]) > 0: draft[int(s["slot"])] = int(s["free"])
		sync_all[0].call()
	)
	btn_clr.pressed.connect(func() -> void: draft.clear(); sync_all[0].call())
	btn_ok.pressed.connect(func() -> void:
		var tot := 0
		for sl_k in draft.keys():
			var add_b := int(draft[sl_k])
			if add_b <= 0: continue
			var cs := st.crew_slot(int(sl_k))
			cs["water"] = int(cs.get("water", 0)) + add_b * 10
			cs["loadTotal"] = b.load_total(int(sl_k))
			tot += add_b
		if tot > 0:
			sea_scene.sea_panel()
			if on_commit.is_valid(): on_commit.call(tot)
	)
	sync_all[0].call()
	return box

class _TreasureChartCanvas extends Control:
	var tiles48: PackedByteArray
	var rx: int
	var ry: int
	var frx: int
	var fry: int
	var fleet_in_box: bool
	var ports: Array
	var art: Uw2ArtRegistry
	var _baked_tex: ImageTexture = null

	func _init(p_t: PackedByteArray, p_rx: int, p_ry: int, p_frx: int, p_fry: int, p_fin: bool, p_ports: Array, p_art: Uw2ArtRegistry) -> void:
		tiles48 = p_t; rx = p_rx; ry = p_ry; frx = p_frx; fry = p_fry; fleet_in_box = p_fin; ports = p_ports; art = p_art
		_bake_tiles()

	func _bake_tiles() -> void:
		const PX := 9
		var dst_img := Image.create(48 * PX, 48 * PX, false, Image.FORMAT_RGBA8)
		dst_img.fill(Uw2Theme.NAVY_MID)
		var sea_img: Image = null
		var sea_meta: Dictionary = {}
		if art != null:
			sea_meta = art.sheet_meta("seachip")
			var surl := art.sheet_url("seachip")
			if not surl.is_empty():
				var stex := art.get_texture(surl)
				if stex != null:
					sea_img = stex.get_image()
					if sea_img != null:
						if sea_img.is_compressed():
							sea_img.decompress()
						if sea_img.get_format() != Image.FORMAT_RGBA8:
							sea_img.convert(Image.FORMAT_RGBA8)
		var cols := maxi(1, int(sea_meta.get("cols", 16)))
		var tile_w := float(sea_meta.get("tileW", 16))
		var tile_h := float(sea_meta.get("tileH", 16))
		var tile_cnt := int(sea_meta.get("count", 0))
		var sx_scale := (float(sea_img.get_width()) / float(sea_meta.get("w", 256))) if (sea_img != null and int(sea_meta.get("w", 0)) > 0) else 1.0
		var sy_scale := (float(sea_img.get_height()) / float(sea_meta.get("h", 256))) if (sea_img != null and int(sea_meta.get("h", 0)) > 0) else 1.0
		var src_w := maxi(1, int(roundf(tile_w * sx_scale)))
		var src_h := maxi(1, int(roundf(tile_h * sy_scale)))
		var cache: Dictionary = {}
		for rr in range(48):
			for cc in range(48):
				var t := int(tiles48[rr * 48 + cc])
				if t == 0xFF:
					continue
				var dp := Vector2i(cc * PX, rr * PX)
				if sea_img != null and t < tile_cnt:
					var ti: Image = cache.get(t, null)
					if ti == null:
						@warning_ignore("integer_division")
						var srow := int(t / cols)
						var scol := t % cols
						ti = sea_img.get_region(Rect2i(int(roundf(float(scol) * tile_w * sx_scale)), int(roundf(float(srow) * tile_h * sy_scale)), src_w, src_h))
						ti.convert(Image.FORMAT_RGBA8)
						ti.resize(PX, PX, Image.INTERPOLATE_BILINEAR)
						cache[t] = ti
					dst_img.blit_rect(ti, Rect2i(0, 0, PX, PX), dp)
				elif t >= Uw2SeaMap.SeaTile["LAND_MIN"]:
					dst_img.fill_rect(Rect2i(dp.x, dp.y, PX, PX), Uw2Theme.SUCCESS_GREEN)
				else:
					dst_img.fill_rect(Rect2i(dp.x, dp.y, PX, PX), Uw2Theme.INFO_NAVY)
		_baked_tex = ImageTexture.create_from_image(dst_img)

	func _draw() -> void:
		var sz := size
		if _baked_tex != null:
			draw_texture_rect(_baked_tex, Rect2(Vector2.ZERO, sz), false)
		else:
			draw_rect(Rect2(Vector2.ZERO, sz), Uw2Theme.NAVY_MID)
		var tw := sz.x / 48.0; var th := sz.y / 48.0
		# 24-tile grid line
		draw_line(Vector2(24.0 * tw, 0.0), Vector2(24.0 * tw, sz.y), Color(0.96, 0.86, 0.63, 0.2))
		draw_line(Vector2(0.0, 24.0 * th), Vector2(sz.x, 24.0 * th), Color(0.96, 0.86, 0.63, 0.2))
		var fnt := Uw2Theme.build_font(true)
		for pt_v in ports:
			var pt: Dictionary = pt_v
			var ppos := Vector2((float(int(pt["dx"])) + 0.5) * tw, (float(int(pt["dy"])) + 0.5) * th)
			draw_circle(ppos, 4.0, Uw2Theme.INFO_SKY if bool(pt["supply"]) else Uw2Theme.GOLD_HIGHLIGHT)
			var pname := str(pt["name"])
			var lbl_w := fnt.get_string_size(pname, HORIZONTAL_ALIGNMENT_LEFT, -1, 11).x + 10.0
			var lx := clampf(ppos.x, lbl_w * 0.5 + 4.0, sz.x - lbl_w * 0.5 - 4.0)
			var ly := clampf(ppos.y - 14.0, 11.0, sz.y - 11.0)
			var pill := Rect2(lx - lbl_w * 0.5, ly - 8.5, lbl_w, 17.0)
			draw_rect(pill, Color(0.031, 0.071, 0.133, 0.88))
			draw_rect(pill, Color(0.91, 0.76, 0.447, 0.85), false, 1.0)
			draw_string(fnt, Vector2(pill.position.x + 5.0, pill.position.y + 12.5), pname, HORIZONTAL_ALIGNMENT_LEFT, -1, 11, Uw2Theme.PARCHMENT_BG)
		if fleet_in_box:
			var fp := Vector2((float(frx) + 0.5) * tw, (float(fry) + 0.5) * th)
			if rx >= 0 and rx < 48 and ry >= 0 and ry < 48:
				var tp := Vector2((float(rx) + 0.5) * tw, (float(ry) + 0.5) * th)
				draw_dashed_line(fp, tp, Color(1.0, 0.88, 0.51, 0.72), 1.6, 5.0)
			draw_circle(fp, 5.2, Uw2Theme.DANGER_LIGHT)
			draw_arc(fp, 5.2, 0.0, TAU, 16, Color.WHITE, 1.8)
		if rx >= 0 and rx < 48 and ry >= 0 and ry < 48:
			var cp := Vector2((float(rx) + 0.5) * tw, (float(ry) + 0.5) * th)
			draw_circle(cp, 14.0, Color(0.86, 0.15, 0.15, 0.22))
			draw_arc(cp, 14.0, 0.0, TAU, 24, Color(1.0, 0.89, 0.58, 0.9), 1.6)
			draw_line(cp + Vector2(-9, -9), cp + Vector2(9, 9), Uw2Theme.PARCHMENT_BG, 5.0)
			draw_line(cp + Vector2(9, -9), cp + Vector2(-9, 9), Uw2Theme.PARCHMENT_BG, 5.0)
			draw_line(cp + Vector2(-9, -9), cp + Vector2(9, 9), Uw2Theme.DANGER_BRIGHT, 2.8)
			draw_line(cp + Vector2(9, -9), cp + Vector2(-9, 9), Uw2Theme.DANGER_BRIGHT, 2.8)
