class_name Uw2MapModal
extends RefCounted
## World chart modal

static func run_map(parent: Control, cmd: Uw2CommandsLogic, on_panels: Callable, opts: Dictionary = {}) -> Uw2WorkbenchShell:
	var b := cmd.b
	var st := b.st
	var shell := Uw2WorkbenchShell.new(str(opts.get("title", "航海图")), "wide")
	shell.set_banner_visible(false)
	parent.add_child(shell)

	var fl := Uw2WorldHelpers.hero_fleet(st)
	@warning_ignore("integer_division")
	var init_zc := ((int(int(fl.get("x", 0)) / 24) - 1) + 90) % 90
	@warning_ignore("integer_division")
	var init_zr := clampi(int(int(fl.get("y", 0)) / 24) - 1, 0, 42)
	var state_box := {
		"mode": "local" if bool(opts.get("zoom", false)) else "world",
		"sel_port": -1,
		"zoom_col": init_zc,
		"zoom_row": init_zr,
	}
	var redraw_box := [Callable()]
	shell.bind_cleanup(redraw_box)
	shell.set_callbacks(
		func() -> void:
			shell.close()
			if on_panels.is_valid(): on_panels.call(),
		func() -> bool:
			if str(state_box["mode"]) == "local":
				state_box["mode"] = "world"
				redraw_box[0].call()
				return true
			return false
	)

	var map_tex := Uw2Assets.load_texture("res://assets/art/backgrounds/worldmap.png")
	var wm := Uw2WorldMap.new(Uw2BinJson.load_world_map_bytes())
	var redraw := func() -> void:
		shell.clear_body()
		var wrap := Uw2WorkbenchShell.make_action_box(10)
		wrap["panel"].size_flags_vertical = Control.SIZE_EXPAND_FILL
		var bx: VBoxContainer = wrap["box"]
		bx.size_flags_vertical = Control.SIZE_EXPAND_FILL
		var cur_mode := str(state_box["mode"])

		if cur_mode == "local":
			var tbar := HBoxContainer.new(); tbar.add_theme_constant_override("separation", 8)
			var back_b := Button.new(); back_b.text = "← 返回"; Uw2WorkbenchShell.style_btn(back_b, true, true)
			back_b.add_theme_font_override("font", Uw2Theme.build_symbol_font(true))
			back_b.pressed.connect(func() -> void: state_box["mode"] = "world"; redraw_box[0].call())
			tbar.add_child(back_b)
			var sp := Control.new(); sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tbar.add_child(sp)
			var pan_items: Array = []
			for p_op in [["←", -1, 0], ["↑", 0, -1], ["↓", 0, 1], ["→", 1, 0]]:
				var dc := int(p_op[1]); var dr := int(p_op[2])
				pan_items.append({"label": str(p_op[0]), "on_click": func() -> void:
					state_box["zoom_col"] = (int(state_box["zoom_col"]) + dc + 90) % 90
					state_box["zoom_row"] = clampi(int(state_box["zoom_row"]) + dr, 0, 42)
					redraw_box[0].call()
				})
			var stepper := Uw2WorkbenchShell.make_stepper(pan_items)
			for sb_v in stepper.get_meta("step_buttons", []):
				if sb_v is Button:
					(sb_v as Button).add_theme_font_override("font", Uw2Theme.build_symbol_font(true))
					(sb_v as Button).add_theme_font_size_override("font_size", 14)
			tbar.add_child(stepper)
			bx.add_child(tbar)

		var center := CenterContainer.new(); center.size_flags_horizontal = Control.SIZE_EXPAND_FILL; center.size_flags_vertical = Control.SIZE_EXPAND_FILL
		var map_frame := PanelContainer.new()
		map_frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
		map_frame.theme_type_variation = &"MapFrameOuter"
		var mf_clip := PanelContainer.new()
		mf_clip.clip_children = CanvasItem.CLIP_CHILDREN_AND_DRAW
		mf_clip.theme_type_variation = &"MapFrameClip"
		map_frame.add_child(mf_clip)

		var canvas := _MapChartCanvas.new(
			st, map_tex, wm, b.art, cur_mode,
			int(state_box["sel_port"]), int(state_box["zoom_col"]), int(state_box["zoom_row"]),
			func(p_idx: int) -> void: state_box["sel_port"] = p_idx; redraw_box[0].call(),
			func(wcol: int, row: int) -> void:
				state_box["zoom_col"] = (wcol - 1 + 90) % 90
				state_box["zoom_row"] = clampi(row - 1, 0, 42)
				state_box["mode"] = "local"
				redraw_box[0].call(),
			func() -> void:
				state_box["mode"] = "world"
				redraw_box[0].call()
		)
		var budget := shell.get_body_viewport_budget()
		var avail_w := maxf(240.0, budget.x - 28.0)
		var extra_h := 56.0 if cur_mode == "world" else 64.0
		var avail_h := maxf(140.0, budget.y - extra_h)
		if cur_mode == "world":
			var cw := floorf(minf(810.0, minf(avail_w, avail_h * 2.0)))
			canvas.custom_minimum_size = Vector2(cw, floorf(cw * 0.5))
		else:
			var side := floorf(clampf(minf(avail_w, avail_h), 180.0, 432.0))
			canvas.custom_minimum_size = Vector2(side, side)
		mf_clip.add_child(canvas)
		var mf_border := Panel.new()
		mf_border.mouse_filter = Control.MOUSE_FILTER_IGNORE
		mf_border.theme_type_variation = &"MapFrameBorder"
		map_frame.add_child(mf_border)
		center.add_child(map_frame)
		bx.add_child(center)

		var sel_p := int(state_box["sel_port"])
		if sel_p >= 0 and sel_p < Uw2WorldHelpers.TOTAL_PORTS:
			var pr := st.port(sel_p)
			var is_sup := sel_p >= Uw2WorldHelpers.NORMAL_PORTS
			var sbar_card := PanelContainer.new()
			sbar_card.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			sbar_card.theme_type_variation = &"MapStatusCard"
			var sbar := HBoxContainer.new(); sbar.add_theme_constant_override("separation", 10); sbar.alignment = BoxContainer.ALIGNMENT_CENTER
			var pt_l := Label.new(); pt_l.text = Uw2TextUtil.clean_text(str(pr.get("name", ""))) + (" · 补给港" if is_sup else "")
			pt_l.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			pt_l.add_theme_font_override("font", Uw2Theme.build_font(true))
			pt_l.add_theme_font_size_override("font_size", 14)
			pt_l.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			sbar.add_child(pt_l)
			var on_del: Variant = opts.get("on_delegate_port", Callable())
			if bool(opts.get("can_delegate", false)) and on_del is Callable and (on_del as Callable).is_valid():
				var db := Button.new(); db.text = "委任航行"; Uw2WorkbenchShell.style_btn(db, true, true)
				var dp := sel_p
				db.pressed.connect(func() -> void:
					(on_del as Callable).call(dp)
					shell.close()
					if on_panels.is_valid(): on_panels.call()
				)
				sbar.add_child(db)
			if cur_mode == "world":
				var zb := Button.new(); zb.text = "放大海域"; Uw2WorkbenchShell.style_btn(zb, false, true)
				zb.pressed.connect(func() -> void:
					@warning_ignore("integer_division")
					state_box["zoom_col"] = ((int(int(pr.get("x", 0)) / 24) - 1) + 90) % 90
					@warning_ignore("integer_division")
					state_box["zoom_row"] = clampi(int(int(pr.get("y", 0)) / 24) - 1, 0, 42)
					state_box["mode"] = "local"
					redraw_box[0].call()
				)
				sbar.add_child(zb)
			var xb := Button.new(); xb.text = "×"; xb.custom_minimum_size = Vector2(28, 26); Uw2WorkbenchShell.style_btn(xb, false, true)
			xb.pressed.connect(func() -> void: state_box["sel_port"] = -1; redraw_box[0].call())
			sbar.add_child(xb)
			sbar_card.add_child(sbar)
			bx.add_child(sbar_card)

		if cur_mode == "world":
			var leg := HBoxContainer.new(); leg.alignment = BoxContainer.ALIGNMENT_CENTER; leg.add_theme_constant_override("separation", 18)
			for lspec in [["●", Uw2Theme.DANGER_LIGHT, "舰队"], ["■", Uw2Theme.GOLD_BUTTON_HOVER, "港口"], ["■", Uw2Theme.INFO_BLUE, "补给港"]]:
				var litem := HBoxContainer.new(); litem.add_theme_constant_override("separation", 4); litem.alignment = BoxContainer.ALIGNMENT_CENTER
				var lsym := Label.new(); lsym.text = str(lspec[0]); lsym.add_theme_font_size_override("font_size", 13); lsym.add_theme_color_override("font_color", lspec[1])
				var ltxt := Label.new(); ltxt.text = str(lspec[2]); ltxt.add_theme_font_size_override("font_size", 13); ltxt.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
				litem.add_child(lsym); litem.add_child(ltxt); leg.add_child(litem)
			bx.add_child(leg)

		shell.body_vbox.add_child(wrap["panel"])

	redraw_box[0] = func() -> void: redraw.call()
	redraw.call()
	return shell


class _MapChartCanvas extends Control:
	var st: Uw2GameState
	var tex: Texture2D
	var wm: Uw2WorldMap
	var art: Uw2ArtRegistry
	var mode: String
	var sel_port: int
	var zoom_col: int
	var zoom_row: int
	var on_pick: Callable
	var on_zoom: Callable
	var on_back_world: Callable
	var _port_rects: Array = []
	var _hover_name: String = ""
	var _hover_pos: Vector2 = Vector2.ZERO
	var _hover_cell: Vector2i = Vector2i(-1, -1)
	var _local_port_boxes: Array = []
	var _local_tiles: PackedByteArray = PackedByteArray()
	var _local_baked_tex: ImageTexture = null

	func _init(p_st: Uw2GameState, p_tex: Texture2D, p_wm: Uw2WorldMap, p_art: Uw2ArtRegistry, p_mode: String, p_sel: int, p_zc: int, p_zr: int, p_pick: Callable, p_zoom: Callable, p_back_world: Callable = Callable()) -> void:
		st = p_st; tex = p_tex; wm = p_wm; art = p_art; mode = p_mode; sel_port = p_sel
		zoom_col = p_zc; zoom_row = p_zr; on_pick = p_pick; on_zoom = p_zoom; on_back_world = p_back_world
		mouse_filter = Control.MOUSE_FILTER_STOP
		if mode == "local":
			_build_local_tiles()

	static func _hash2d(wx: int, wy: int) -> int:
		var h := (((wx + 374761393) * 668265263) & 0xFFFFFFFF) ^ (((wy + 1274126177) * 2246822519) & 0xFFFFFFFF)
		h = (((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF)
		return (h ^ (h >> 16)) & 255

	func _build_local_tiles() -> void:
		_local_tiles = PackedByteArray()
		_local_tiles.resize(72 * 72)
		_local_tiles.fill(0xFF)
		var decoded_items: Dictionary = {}
		for dr in range(3):
			var r_cell := zoom_row + dr
			if r_cell < 0 or r_cell >= 45:
				continue
			for dc in range(3):
				var wcol := (zoom_col + dc + 90) % 90
				if not Uw2WorldHelpers.is_world_cell_explored(st, wcol, r_cell):
					continue
				@warning_ignore("integer_division")
				var item_idx := int(wcol / 30)
				var col_in_item := wcol % 30
				var c0 := clampi(col_in_item, 0, Uw2SeaMap.SEA_BUF_MAX_COL)
				var r0 := clampi(r_cell, 0, Uw2SeaMap.SEA_BUF_MAX_ROW)
				var dkey := "%d_%d_%d" % [item_idx, r0, c0]
				var buf: PackedByteArray
				if decoded_items.has(dkey):
					buf = decoded_items[dkey]
				else:
					buf = PackedByteArray()
					buf.resize(Uw2SeaMap.SEA_BUF_SIZE)
					wm.decode(st, item_idx, r0 * 30 + c0, buf)
					decoded_items[dkey] = buf
				var off_c := (col_in_item - c0) * 24
				var off_r := (r_cell - r0) * 24
				for ty in range(24):
					var row_off := (off_r + ty) * Uw2SeaMap.SEA_BUF_W + off_c
					var gy := dr * 24 + ty
					for tx in range(24):
						_local_tiles[gy * 72 + (dc * 24 + tx)] = buf[row_off + tx]
		_bake_local_texture()

	func _bake_local_texture() -> void:
		const PX := 6
		var dst_img := Image.create(72 * PX, 72 * PX, false, Image.FORMAT_RGBA8)
		dst_img.fill(Uw2Theme.NAVY_DEEP)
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
		var tile_w := int(sea_meta.get("tileW", 16))
		var tile_h := int(sea_meta.get("tileH", 16))
		var tile_cnt := int(sea_meta.get("count", 128))
		var sxs := (float(sea_img.get_width()) / float(sea_meta.get("w", 256))) if (sea_img != null and int(sea_meta.get("w", 0)) > 0) else 1.0
		var sys := (float(sea_img.get_height()) / float(sea_meta.get("h", 256))) if (sea_img != null and int(sea_meta.get("h", 0)) > 0) else 1.0
		var src_w := maxi(1, int(roundf(float(tile_w) * sxs)))
		var src_h := maxi(1, int(roundf(float(tile_h) * sys)))
		var base_wx := zoom_col * 24
		var base_wy := zoom_row * 24
		var tile_cache: Dictionary = {}
		for gy in range(72):
			var wy := base_wy + gy
			for gx in range(72):
				var tid := int(_local_tiles[gy * 72 + gx])
				var dst_pos := Vector2i(gx * PX, gy * PX)
				if tid == 0xFF:
					continue
				elif sea_img != null and tid < tile_cnt:
					var timg: Image = tile_cache.get(tid, null)
					if timg == null:
						@warning_ignore("integer_division")
						var sx := int(roundf(float(tid % cols) * float(tile_w) * sxs))
						@warning_ignore("integer_division")
						var sy := int(roundf(float(int(tid / cols)) * float(tile_h) * sys))
						timg = sea_img.get_region(Rect2i(sx, sy, src_w, src_h))
						timg.convert(Image.FORMAT_RGBA8)
						timg.resize(PX, PX, Image.INTERPOLATE_BILINEAR)
						tile_cache[tid] = timg
					dst_img.blit_rect(timg, Rect2i(0, 0, PX, PX), dst_pos)
				elif tid >= Uw2SeaMap.SeaTile["LAND_MIN"]:
					dst_img.fill_rect(Rect2i(dst_pos.x, dst_pos.y, PX, PX), Uw2Theme.SUCCESS_GREEN)
				else:
					dst_img.fill_rect(Rect2i(dst_pos.x, dst_pos.y, PX, PX), Uw2Theme.INFO_NAVY)
				if sea_img != null:
					var wx := posmod(base_wx + gx, 2160)
					var h := _hash2d(wx, wy)
					var tint := Color(0, 0, 0, 0)
					if tid < Uw2SeaMap.SeaTile["LAND_MIN"]:
						var dist1 := _is_local_land(gx - 1, gy) or _is_local_land(gx + 1, gy) or _is_local_land(gx, gy - 1) or _is_local_land(gx, gy + 1)
						var dist2 := (not dist1) and (
							_is_local_land(gx - 2, gy) or _is_local_land(gx + 2, gy) or _is_local_land(gx, gy - 2) or _is_local_land(gx, gy + 2)
							or _is_local_land(gx - 1, gy - 1) or _is_local_land(gx + 1, gy - 1) or _is_local_land(gx - 1, gy + 1) or _is_local_land(gx + 1, gy + 1)
						)
						if dist1: tint = Color(98.0 / 255.0, 196.0 / 255.0, 238.0 / 255.0, 0.17)
						elif dist2: tint = Color(68.0 / 255.0, 160.0 / 255.0, 218.0 / 255.0, 0.08)
						elif h < 96: tint = Color(6.0 / 255.0, 22.0 / 255.0, 52.0 / 255.0, 0.09)
						elif h > 195: tint = Color(110.0 / 255.0, 186.0 / 255.0, 240.0 / 255.0, 0.07)
					elif tid < Uw2SeaMap.SeaTile["PORT_MIN"]:
						if h < 85: tint = Color(14.0 / 255.0, 38.0 / 255.0, 20.0 / 255.0, 0.10)
						elif h > 175: tint = Color(226.0 / 255.0, 240.0 / 255.0, 168.0 / 255.0, 0.09)
					if tint.a > 0.0:
						var ov := Image.create(PX, PX, false, Image.FORMAT_RGBA8)
						ov.fill(tint)
						dst_img.blend_rect(ov, Rect2i(0, 0, PX, PX), dst_pos)
		_local_baked_tex = ImageTexture.create_from_image(dst_img)

	func _is_local_land(gx: int, gy: int) -> bool:
		if gx < 0 or gx >= 72 or gy < 0 or gy >= 72:
			return false
		var v := int(_local_tiles[gy * 72 + gx])
		return v != 0xFF and v >= Uw2SeaMap.SeaTile["LAND_MIN"]

	static func _world_to_chart_x(wx: float, chart_w: float) -> float:
		return fposmod(wx / 24.0 + 30.0, 90.0) / 90.0 * chart_w

	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		_port_rects.clear()
		if mode == "world":
			draw_rect(r, Uw2Theme.NAVY_MID)
			if tex != null:
				var tw := tex.get_width(); var th := tex.get_height()
				draw_texture_rect_region(tex, r, Rect2(tw * 50.0 / 640.0, th * 50.0 / 400.0, tw * 540.0 / 640.0, th * 270.0 / 400.0))
			var cw := r.size.x / 90.0; var ch := r.size.y / 45.0
			# Exact non-overlapping floor-snapped fog rects
			var fog_col := Color(8.0 / 255.0, 18.0 / 255.0, 34.0 / 255.0, 214.0 / 255.0)
			for frow in range(45):
				var fy0 := floorf(float(frow) * ch)
				var fy1 := floorf(float(frow + 1) * ch)
				var fh := maxf(1.0, fy1 - fy0)
				var run_start := -1
				for fcol in range(91):
					var unexp := false
					if fcol < 90:
						var wcol := (fcol - 30 + 90) % 90
						unexp = not Uw2WorldHelpers.is_world_cell_explored(st, wcol, frow)
					if unexp and run_start < 0:
						run_start = fcol
					elif (not unexp) and run_start >= 0:
						var fx0 := floorf(float(run_start) * cw)
						var fx1 := floorf(float(fcol) * cw)
						draw_rect(Rect2(fx0, fy0, maxf(1.0, fx1 - fx0), fh), fog_col)
						run_start = -1
			for col in range(0, 91, 15):
				draw_line(Vector2(col * cw, 0.0), Vector2(col * cw, r.size.y), Color(0.84, 0.68, 0.38, 0.14))
			for row in range(0, 46, 9):
				draw_line(Vector2(0.0, row * ch), Vector2(r.size.x, row * ch), Color(0.84, 0.68, 0.38, 0.14))
			if _hover_cell.x >= 0:
				var sc := ((_hover_cell.x + 30) % 90) - 1
				var sr := clampi(_hover_cell.y - 1, 0, 42)
				draw_rect(Rect2(float(sc) * cw, float(sr) * ch, cw * 3.0, ch * 3.0), Color(1.0, 0.88, 0.51, 0.9), false, 1.5)
			for p in range(Uw2WorldHelpers.TOTAL_PORTS):
				var pr := st.port(p)
				if (int(pr.get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) == 0: continue
				var px := _world_to_chart_x(float(pr.get("x", 0)), r.size.x)
				var py := float(pr.get("y", 0)) / float(Uw2PortRules.SEA_WORLD_H) * r.size.y
				var col := Uw2Theme.INFO_SKY if p >= Uw2WorldHelpers.NORMAL_PORTS else Uw2Theme.TEXT_GOLD_SOFT
				draw_rect(Rect2(px - 2.0, py - 2.0, 4.0, 4.0), col)
				if p == sel_port:
					draw_arc(Vector2(px, py), 7.0, 0.0, TAU, 16, Color.WHITE, 2.0)
				_port_rects.append({"p": p, "pos": Vector2(px, py), "name": Uw2TextUtil.clean_text(str(pr.get("name", "")))})
			var fl := Uw2WorldHelpers.hero_fleet(st)
			var hp := Vector2(_world_to_chart_x(float(fl.get("x", 0)), r.size.x), float(fl.get("y", 0)) / float(Uw2PortRules.SEA_WORLD_H) * r.size.y)
			draw_circle(hp, 5.5, Uw2Theme.DANGER_LIGHT)
			draw_arc(hp, 5.5, 0.0, TAU, 16, Color.WHITE, 1.8)
			if not _hover_name.is_empty():
				var fnt := Uw2Theme.build_font(true)
				var tw2 := fnt.get_string_size(_hover_name, HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x + 14.0
				var bx2 := clampf(_hover_pos.x + 10.0, 4.0, r.size.x - tw2 - 4.0)
				var by2 := clampf(_hover_pos.y - 26.0, 4.0, r.size.y - 24.0)
				draw_rect(Rect2(bx2, by2, tw2, 22.0), Color(0.05, 0.09, 0.16, 0.94))
				draw_rect(Rect2(bx2, by2, tw2, 22.0), Uw2Theme.GOLD_MID, false, 1.0)
				draw_string(fnt, Vector2(bx2 + 7.0, by2 + 15.0), _hover_name, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Uw2Theme.PARCHMENT_BG)
		else:
			_local_port_boxes.clear()
			draw_rect(r, Uw2Theme.NAVY_PANEL)
			var tw := r.size.x / 72.0; var th := r.size.y / 72.0
			if _local_baked_tex == null:
				_build_local_tiles()
			if _local_baked_tex != null:
				draw_texture_rect(_local_baked_tex, r, false)
			var base_wx := zoom_col * 24; var base_wy := zoom_row * 24
			# 24-tile chart grid lines
			for g in [24, 48]:
				draw_line(Vector2(float(g) * tw, 0.0), Vector2(float(g) * tw, r.size.y), Color(0.957, 0.863, 0.627, 0.14), 1.0)
				draw_line(Vector2(0.0, float(g) * th), Vector2(r.size.x, float(g) * th), Color(0.957, 0.863, 0.627, 0.14), 1.0)
			var fnt := Uw2Theme.build_font(true)
			var pending_pills: Array[Dictionary] = []
			for p in range(Uw2WorldHelpers.TOTAL_PORTS):
				var pr := st.port(p)
				if (int(pr.get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) == 0: continue
				var dx := (((int(pr.get("x", 0)) - base_wx) % 2160) + 3240) % 2160 - 1080
				var dy := int(pr.get("y", 0)) - base_wy
				if dx < 0 or dx >= 72 or dy < 0 or dy >= 72: continue
				var ppos := Vector2((float(dx) + 0.5) * tw, (float(dy) + 0.5) * th)
				draw_circle(ppos, 4.0, Uw2Theme.INFO_SKY if p >= Uw2WorldHelpers.NORMAL_PORTS else Uw2Theme.GOLD_HIGHLIGHT)
				var pname := Uw2TextUtil.clean_text(str(pr.get("name", "")))
				var lbl_w := fnt.get_string_size(pname, HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x + 10.0
				var lx := clampf(ppos.x, lbl_w * 0.5 + 4.0, r.size.x - lbl_w * 0.5 - 4.0)
				var ly := maxf(12.0, ppos.y - 14.0)
				var pill := Rect2(lx - lbl_w * 0.5, ly - 9.0, lbl_w, 18.0)
				_port_rects.append({"p": p, "pos": ppos, "name": pname})
				_local_port_boxes.append({"p": p, "rect": pill})
				pending_pills.append({"pill": pill, "name": pname, "sel": p == sel_port})
			var fl := Uw2WorldHelpers.hero_fleet(st)
			var hdx := (((int(fl.get("x", 0)) - base_wx) % 2160) + 3240) % 2160 - 1080
			var hdy := int(fl.get("y", 0)) - base_wy
			if hdx >= 0 and hdx < 72 and hdy >= 0 and hdy < 72:
				var hp := Vector2((float(hdx) + 1.0) * tw, (float(hdy) + 1.0) * th)
				draw_circle(hp, 5.5, Uw2Theme.DANGER_LIGHT)
				draw_arc(hp, 5.5, 0.0, TAU, 16, Color.WHITE, 2.0)
			for pp in pending_pills:
				var pill: Rect2 = pp["pill"]
				var is_sel: bool = bool(pp["sel"])
				draw_rect(pill, Color(0.25, 0.17, 0.055, 0.96) if is_sel else Color(0.031, 0.071, 0.133, 0.88))
				draw_rect(pill, Uw2Theme.TEXT_LIGHT if is_sel else Color(0.91, 0.76, 0.447, 0.9), false, 2.0 if is_sel else 1.0)
				draw_string(fnt, Vector2(pill.position.x + 5.0, pill.position.y + 13.0), str(pp["name"]), HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Uw2Theme.PARCHMENT_BG)

	func _gui_input(event: InputEvent) -> void:
		if event is InputEventMouseMotion and mode == "world":
			var pos: Vector2 = (event as InputEventMouseMotion).position
			var disp_col := clampi(int(floorf(pos.x / maxf(1.0, size.x) * 90.0)), 0, 89)
			var row := clampi(int(floorf(pos.y / maxf(1.0, size.y) * 45.0)), 0, 44)
			var new_cell := Vector2i((disp_col - 30 + 90) % 90, row)
			var best_n := ""; var best_d := 144.0
			for item in _port_rects:
				var d := pos.distance_squared_to(item["pos"])
				if d < best_d: best_d = d; best_n = str(item["name"])
			if best_n != _hover_name or not best_n.is_empty() or new_cell != _hover_cell:
				_hover_cell = new_cell; _hover_name = best_n; _hover_pos = pos; queue_redraw()
		elif event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_RIGHT:
			if mode == "local" and on_back_world.is_valid():
				accept_event()
				on_back_world.call()
		elif event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
			var pos: Vector2 = (event as InputEventMouseButton).position
			if mode == "local":
				for i in range(_local_port_boxes.size() - 1, -1, -1):
					var b_d: Dictionary = _local_port_boxes[i]
					if (b_d["rect"] as Rect2).has_point(pos):
						if on_pick.is_valid(): on_pick.call(int(b_d["p"]))
						return
			var best_p := -1; var best_d := 196.0
			for item in _port_rects:
				var d := pos.distance_squared_to(item["pos"])
				if d < best_d: best_d = d; best_p = int(item["p"])
			if best_p >= 0 and on_pick.is_valid():
				on_pick.call(best_p)
			elif mode == "world" and on_zoom.is_valid():
				var disp_col := clampi(int(floorf(pos.x / maxf(1.0, size.x) * 90.0)), 0, 89)
				var row := clampi(int(floorf(pos.y / maxf(1.0, size.y) * 45.0)), 0, 44)
				var wcol := (disp_col - 30 + 90) % 90
				var any_seen := false
				for dr in range(-1, 2):
					for dc in range(-1, 2):
						if Uw2WorldHelpers.is_world_cell_explored(st, (wcol + dc + 90) % 90, clampi(row + dr, 0, 44)):
							any_seen = true
				if any_seen:
					on_zoom.call(wcol, row)
