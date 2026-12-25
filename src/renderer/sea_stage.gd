class_name Uw2SeaStage
extends Control
## GPU 1:1 Sea Forward Renderer +.

const VIEW_W := 1280
const VIEW_H := 720
const TILE := 32

class _SeaSpriteItem extends Node2D:
	var tex: Texture2D
	var dst: Rect2
	var src: Rect2
	var tint: Color = Color.WHITE
	var use_quad: bool = false

	func set_draw(p_tex: Texture2D, p_dst: Rect2, p_src: Rect2, p_mat: ShaderMaterial, p_z: int, p_tint: Color = Color.WHITE) -> void:
		if not use_quad and visible and tex == p_tex and dst == p_dst and src == p_src and tint == p_tint and material == p_mat and z_index == p_z:
			return
		use_quad = false
		tex = p_tex; dst = p_dst; src = p_src; tint = p_tint; material = p_mat; z_index = p_z; visible = true
		queue_redraw()

	func set_quad_draw(p_tex: Texture2D, p_dst: Rect2, p_mat: ShaderMaterial, p_z: int, p_tint: Color = Color.WHITE) -> void:
		if use_quad and visible and tex == p_tex and dst == p_dst and tint == p_tint and material == p_mat and z_index == p_z:
			return
		use_quad = true
		tex = p_tex; dst = p_dst; tint = p_tint; material = p_mat; z_index = p_z; visible = true
		queue_redraw()

	func _draw() -> void:
		if tex == null:
			return
		if use_quad:
			var x0 := dst.position.x
			var y0 := dst.position.y
			var x1 := x0 + dst.size.x
			var y1 := y0 + dst.size.y
			var pts := PackedVector2Array([Vector2(x0, y0), Vector2(x1, y0), Vector2(x1, y1), Vector2(x0, y1)])
			var cols := PackedColorArray([tint, tint, tint, tint])
			var uvs := PackedVector2Array([Vector2(0, 0), Vector2(1, 0), Vector2(1, 1), Vector2(0, 1)])
			draw_polygon(pts, cols, uvs, tex)
		else:
			draw_texture_rect_region(tex, dst, src, tint)

var sea_scene: Uw2SeaScene
var prefs: Uw2Prefs
var game_state: Uw2GameState
var art: Uw2ArtRegistry

var time_scale: float = 1.0
var fade_val: float = 1.0

var cutscene_active: bool = false
var cutscene_cam: Vector2 = Vector2.ZERO
var cutscene_moving: bool = false
var cutscene_ships: Array[Dictionary] = []

var _lit_vp: SubViewport
var _bloom_ext_vp: SubViewport
var _bloom_blur_a_vp: SubViewport
var _bloom_blur_b_vp: SubViewport
var _sea_bg: ColorRect
var _be_rect: ColorRect
var _bba_rect: ColorRect
var _bbb_rect: ColorRect
var _final_rect: TextureRect
var _lit_root: Node2D
var _cur_view_sz: Vector2i = Vector2i(VIEW_W, VIEW_H)
var _cur_lit_view_sz: Vector2i = Vector2i(VIEW_W, VIEW_H)
var _cur_bloom_active: bool = true
var _last_disc_check_sec: float = -1.0
var _last_direct_i: int = -1
var _last_atmo_f: float = -1.0
var _last_simple_f: float = -1.0
var _last_sh_lvl_f: float = -1.0

var _noise_tex: ImageTexture
var _sea_map_tex: ImageTexture
var _sea_map_img: Image
var _dummy_tex: ImageTexture
var _sea_buf_bytes: PackedByteArray = PackedByteArray()
var _last_buf_key: String = ""

var _seachip_alb: Texture2D
var _seachip_nrm: Texture2D
var _seachip_mat: Texture2D
var _ships_alb: Texture2D
var _ships_nrm: Texture2D

var _mat_sea: ShaderMaterial
var _mat_bloom_ext: ShaderMaterial
var _mat_bloom_blur_a: ShaderMaterial
var _mat_bloom_blur_b: ShaderMaterial
var _mat_final: ShaderMaterial
var _mat_ship: ShaderMaterial
var _mat_refl: ShaderMaterial
var _mat_wake: ShaderMaterial
var _mat_beacon: ShaderMaterial

var _pool: Array[_SeaSpriteItem] = []
var _elapsed_sec: float = 0.0
var _drift_x: float = 0.0
var _drift_y: float = 0.0
var _drift_vx: float = 0.0
var _drift_vy: float = 0.0
var _night_mix: float = 0.0
var _dawn_mix: float = 0.0
var _dusk_mix: float = 0.0
var _overcast_mix: float = 0.0
var _env_snapped: bool = false
var _pipeline_ready: bool = false

func setup(p_scene: Uw2SeaScene, p_prefs: Uw2Prefs, p_state: Uw2GameState, p_art: Uw2ArtRegistry) -> void:
	sea_scene = p_scene
	prefs = p_prefs
	game_state = p_state
	art = p_art

func _ready() -> void:
	var saved_top := offset_top
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	offset_top = saved_top
	mouse_filter = Control.MOUSE_FILTER_STOP
	if visible:
		_ensure_pipeline()

func _ensure_pipeline() -> void:
	if _pipeline_ready:
		return
	_pipeline_ready = true
	_load_textures()
	_build_materials()
	_build_pipeline()

func _notification(what: int) -> void:
	if what == NOTIFICATION_VISIBILITY_CHANGED:
		if visible:
			_ensure_pipeline()
			_last_disc_check_sec = -1.0
			if _lit_vp != null:
				_lit_vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		elif _pipeline_ready:
			_suspend_viewports()

func _suspend_viewports() -> void:
	for vp in [_lit_vp, _bloom_ext_vp, _bloom_blur_a_vp, _bloom_blur_b_vp]:
		if vp != null:
			vp.render_target_update_mode = SubViewport.UPDATE_DISABLED
			vp.size = Vector2i(2, 2)
	_cur_view_sz = Vector2i.ZERO
	_cur_lit_view_sz = Vector2i.ZERO
	_cur_bloom_active = false

func _load_textures() -> void:
	var dummy_img := Image.create(1, 1, false, Image.FORMAT_RGBA8)
	dummy_img.fill(Color(0.5, 0.5, 1.0, 1.0))
	_dummy_tex = ImageTexture.create_from_image(dummy_img)
	_noise_tex = Uw2StageNoise.get_noise_texture()

	var sc_u := art.sheet_url("seachip")
	_seachip_alb = art.get_texture(sc_u if not sc_u.is_empty() else "res://assets/art/sheets/seachip.png")
	var scn_u := art.sheet_normal_url("seachip")
	_seachip_nrm = art.get_texture(scn_u if not scn_u.is_empty() else "res://assets/art/sheets/seachip_nrm.png")
	var scm_u := art.sheet_mat_url("seachip")
	_seachip_mat = art.get_texture(scm_u if not scm_u.is_empty() else "res://assets/art/sheets/seachip_mat.png")
	var sh_u := art.sheet_url("sea_ships")
	_ships_alb = art.get_texture(sh_u if not sh_u.is_empty() else "res://assets/art/sheets/sea_ships.png")
	var shn_u := art.sheet_normal_url("sea_ships")
	_ships_nrm = art.get_texture(shn_u if not shn_u.is_empty() else "res://assets/art/sheets/sea_ships_nrm.png")

	var empty_map := Image.create(44, 27, false, Image.FORMAT_L8)
	empty_map.fill(Color(0, 0, 0, 1))
	_sea_map_tex = ImageTexture.create_from_image(empty_map)

func _make_mat(path: String) -> ShaderMaterial:
	return Uw2StageUtils.make_mat(path)

func _build_materials() -> void:
	_mat_sea = _make_mat("res://src/renderer/shaders/sea_forward.gdshader")
	_mat_sea.set_shader_parameter("uMapTex", _sea_map_tex)
	_mat_sea.set_shader_parameter("uAlbTex", _seachip_alb if _seachip_alb else _dummy_tex)
	_mat_sea.set_shader_parameter("uNrmTex", _seachip_nrm if _seachip_nrm else _dummy_tex)
	_mat_sea.set_shader_parameter("uMatTex", _seachip_mat if _seachip_mat else _dummy_tex)
	_mat_sea.set_shader_parameter("uNoiseTex", _noise_tex)
	_mat_sea.set_shader_parameter("uViewSize", Vector2(VIEW_W, VIEW_H))
	_mat_sea.set_shader_parameter("uAtlasGrid", Vector2(16.0, 8.0))
	_mat_sea.set_shader_parameter("uTilePx", float(TILE))
	_mat_sea.set_shader_parameter("uDirectFinal", 0.0)

	_mat_bloom_ext = _make_mat("res://src/renderer/shaders/port_bloom_extract.gdshader")
	_mat_bloom_blur_a = _make_mat("res://src/renderer/shaders/port_bloom_blur.gdshader")
	_mat_bloom_blur_b = _make_mat("res://src/renderer/shaders/port_bloom_blur.gdshader")
	_mat_final = _make_mat("res://src/renderer/shaders/port_final.gdshader")
	_mat_final.set_shader_parameter("uViewSize", Vector2(VIEW_W, VIEW_H))
	_mat_final.set_shader_parameter("uDofStrength", 0.08)

	_mat_ship = _make_entity_mat(0.0, 0.04)
	_mat_refl = _make_entity_mat(2.0, 0.04)
	_mat_wake = _make_entity_mat(3.0, 0.01)
	_mat_beacon = _make_entity_mat(4.0, 0.01)

func _make_entity_mat(sh_mode: float, alpha_cut: float) -> ShaderMaterial:
	var m := _make_mat("res://src/renderer/shaders/sea_entity.gdshader")
	m.set_shader_parameter("uShadowMode", sh_mode)
	m.set_shader_parameter("uAlphaCut", alpha_cut)
	m.set_shader_parameter("uNrmTex", _ships_nrm if _ships_nrm else _dummy_tex)
	m.set_shader_parameter("uMatTex", _seachip_mat if _seachip_mat else _dummy_tex)
	m.set_shader_parameter("uSeaMapTex", _sea_map_tex)
	m.set_shader_parameter("uViewSize", Vector2(VIEW_W, VIEW_H))
	m.set_shader_parameter("uTilePx", float(TILE))
	m.set_shader_parameter("uAtlasGrid", Vector2(16.0, 8.0))
	m.set_shader_parameter("uDirectFinal", 0.0)
	return m

func _make_vp(sz: Vector2i) -> SubViewport:
	return Uw2StageUtils.make_vp(sz, false)

func _build_pipeline() -> void:
	_lit_vp = _make_vp(Vector2i(VIEW_W, VIEW_H))
	_sea_bg = ColorRect.new()
	_sea_bg.size = Vector2(VIEW_W, VIEW_H)
	_sea_bg.material = _mat_sea
	_lit_vp.add_child(_sea_bg)
	_lit_root = Node2D.new()
	_lit_vp.add_child(_lit_root)
	add_child(_lit_vp)

	var bw := maxi(64, int(VIEW_W / 4))
	var bh := maxi(64, int(VIEW_H / 4))
	_bloom_ext_vp = _make_vp(Vector2i(bw, bh))
	_be_rect = ColorRect.new(); _be_rect.size = Vector2(bw, bh)
	_mat_bloom_ext.set_shader_parameter("uLitTex", _lit_vp.get_texture())
	_be_rect.material = _mat_bloom_ext
	_bloom_ext_vp.add_child(_be_rect); add_child(_bloom_ext_vp)

	_bloom_blur_a_vp = _make_vp(Vector2i(bw, bh))
	_bba_rect = ColorRect.new(); _bba_rect.size = Vector2(bw, bh)
	_mat_bloom_blur_a.set_shader_parameter("uTex", _bloom_ext_vp.get_texture())
	_mat_bloom_blur_a.set_shader_parameter("uDir", Vector2(1.8 / float(bw), 0.0))
	_bba_rect.material = _mat_bloom_blur_a
	_bloom_blur_a_vp.add_child(_bba_rect); add_child(_bloom_blur_a_vp)

	_bloom_blur_b_vp = _make_vp(Vector2i(bw, bh))
	_bbb_rect = ColorRect.new(); _bbb_rect.size = Vector2(bw, bh)
	_mat_bloom_blur_b.set_shader_parameter("uTex", _bloom_blur_a_vp.get_texture())
	_mat_bloom_blur_b.set_shader_parameter("uDir", Vector2(0.0, 1.8 / float(bh)))
	_bbb_rect.material = _mat_bloom_blur_b
	_bloom_blur_b_vp.add_child(_bbb_rect); add_child(_bloom_blur_b_vp)

	_mat_final.set_shader_parameter("uLitTex", _lit_vp.get_texture())
	_mat_final.set_shader_parameter("uBloomTex", _bloom_blur_b_vp.get_texture())
	_final_rect = TextureRect.new()
	_final_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_final_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_final_rect.stretch_mode = TextureRect.STRETCH_SCALE
	_final_rect.texture = _lit_vp.get_texture()
	_final_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_final_rect.material = _mat_final
	add_child(_final_rect)

func _process(delta: float) -> void:
	if not visible or sea_scene == null or game_state == null:
		return
	_ensure_pipeline()
	if cutscene_active:
		_elapsed_sec += delta
		_night_mix = 0.0
		_dawn_mix = 0.0
		_dusk_mix = 0.0
		_overcast_mix = 0.0
		_env_snapped = true
		_render_sea_frame()
		return
	if game_state.get_global("port", null) != null:
		return
	sea_scene.step_prewarm_chunk()
	var paused := time_scale <= 0.0 or sea_scene.sea_paused
	if not paused:
		_elapsed_sec += delta * time_scale
	_update_ocean_drift(delta, paused)
	_update_env_lighting(delta)
	_render_sea_frame()

func _update_ocean_drift(dt: float, paused: bool) -> void:
	if paused or dt <= 0.0:
		return
	var wc := int(game_state.get_global("windCur", 0))
	var cdir := (wc & Uw2Flags.SeaWind["DIR_MASK"]) >> 3
	var cstr := wc & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var mag := minf(1.0, float(cstr) / 5.0) if cstr > 0 else 0.0
	var ang := float(cdir & 7) * PI * 0.25
	var tvx := sin(ang) * mag
	var tvy := -cos(ang) * mag
	var a := minf(1.0, dt * 1.6)
	_drift_vx += (tvx - _drift_vx) * a
	_drift_vy += (tvy - _drift_vy) * a
	_drift_x = fmod(_drift_x + _drift_vx * dt * 42.0, 69120.0)
	_drift_y = fmod(_drift_y + _drift_vy * dt * 42.0, 69120.0)

var _npc_smooth: Dictionary = {}
var _last_hero_scr: Vector2 = Vector2(640.0, 360.0)
var _cam_base_wx: int = 0
var _cam_base_wy: int = 0
var _cam_off_px_x: float = 0.0
var _cam_off_px_y: float = 0.0
var _cam_view_cols: int = 40
var _cam_view_rows: int = 23

func get_hero_local_pos() -> Vector2:
	return _last_hero_scr

func get_hero_screen_pos() -> Vector2:
	return global_position + _last_hero_scr

func get_cam_info() -> Dictionary:
	return {
		"base_wx": _cam_base_wx,
		"base_wy": _cam_base_wy,
		"off_px_x": _cam_off_px_x,
		"off_px_y": _cam_off_px_y,
		"view_cols": _cam_view_cols,
		"view_rows": _cam_view_rows,
	}

func _is_mobile_perf() -> bool:
	return Uw2Theme.is_mobile_os()

func _logical_view_size() -> Vector2i:
	if size.x >= 200.0 and size.y >= 160.0:
		var is_mob := _is_mobile_perf()
		var mult := 1.0
		if is_mob:
			var win := get_window()
			if win != null:
				mult = clampf(win.content_scale_factor, 1.0, 2.2)
			mult = minf(mult, minf(1280.0 / size.x, 720.0 / size.y))
			mult = maxf(mult, 200.0 / size.x)
		var lw := clampi(int(round(size.x * mult)), 200, 1280 if is_mob else 1600)
		var lh := clampi(int(round(size.y * mult)), 160, 720 if is_mob else 900)
		return Vector2i(lw, lh)
	return Vector2i(VIEW_W, VIEW_H)

func _sync_view_size(vs: Vector2i, use_bloom: bool = true) -> void:
	var view_changed := vs != _cur_view_sz
	var bl_changed := view_changed or use_bloom != _cur_bloom_active
	if not view_changed and not bl_changed:
		return
	_cur_view_sz = vs
	_cur_bloom_active = use_bloom
	var vw := vs.x
	var vh := vs.y
	if view_changed:
		if _sea_bg != null:
			_sea_bg.size = Vector2(vw, vh)
		var v_vec := Vector2(vw, vh)
		_mat_sea.set_shader_parameter("uViewSize", v_vec)
		_mat_final.set_shader_parameter("uViewSize", v_vec)
		for m in [_mat_ship, _mat_refl, _mat_wake, _mat_beacon]:
			m.set_shader_parameter("uViewSize", v_vec)
	if bl_changed:
		if use_bloom:
			var bw := maxi(64, int(vw / 4))
			var bh := maxi(64, int(vh / 4))
			_bloom_ext_vp.size = Vector2i(bw, bh)
			if _be_rect != null: _be_rect.size = Vector2(bw, bh)
			_bloom_blur_a_vp.size = Vector2i(bw, bh)
			if _bba_rect != null: _bba_rect.size = Vector2(bw, bh)
			_bloom_blur_b_vp.size = Vector2i(bw, bh)
			if _bbb_rect != null: _bbb_rect.size = Vector2(bw, bh)
			_mat_bloom_blur_a.set_shader_parameter("uDir", Vector2(1.8 / float(bw), 0.0))
			_mat_bloom_blur_b.set_shader_parameter("uDir", Vector2(0.0, 1.8 / float(bh)))
		else:
			_bloom_ext_vp.size = Vector2i(2, 2)
			_bloom_blur_a_vp.size = Vector2i(2, 2)
			_bloom_blur_b_vp.size = Vector2i(2, 2)

func tile_local_size() -> Vector2:
	var vs := _cur_view_sz
	var sx := size.x / float(vs.x) if size.x > 1.0 else 1.0
	var sy := size.y / float(vs.y) if size.y > 1.0 else 1.0
	return Vector2(float(TILE) * sx, float(TILE) * sy)

func world_to_local(wx: float, wy: float) -> Vector2:
	var vs := _cur_view_sz
	var dx := Uw2SeaPhysics.wrap_delta_x(float(_cam_base_wx), wx)
	var dy := wy - float(_cam_base_wy)
	var vx := dx * float(TILE) - _cam_off_px_x
	var vy := dy * float(TILE) - _cam_off_px_y
	var sx := size.x / float(vs.x) if size.x > 1.0 else 1.0
	var sy := size.y / float(vs.y) if size.y > 1.0 else 1.0
	return Vector2(vx * sx, vy * sy)

func local_to_world(local_pos: Vector2) -> Vector2i:
	var vs := _cur_view_sz
	var sx := size.x / float(vs.x) if size.x > 1.0 else 1.0
	var sy := size.y / float(vs.y) if size.y > 1.0 else 1.0
	var vx := local_pos.x / maxf(0.001, sx)
	var vy := local_pos.y / maxf(0.001, sy)
	var col := int(roundf((vx + _cam_off_px_x) / float(TILE) - 1.0))
	var row := int(roundf((vy + _cam_off_px_y) / float(TILE) - 1.0))
	var wx := Uw2SeaPhysics.wrap_world_ix(_cam_base_wx + col)
	var wy := clampi(_cam_base_wy + row, 0, Uw2SeaMap.SEA_WORLD_H - 1)
	return Vector2i(wx, wy)

func pick_landing_cell(cells: Array, prompt_text: String = "请选择登陆地点") -> int:
	if cells.is_empty():
		return -1
	var ov := _SeaLandingOverlay.new(self, cells, prompt_text)
	add_child(ov)
	var res := int(await ov.picked)
	if is_instance_valid(ov):
		ov.queue_free()
	return res

func pick_world_target(init_wx: int, init_wy: int, prompt_text: String = "请选择侦察目标") -> Variant:
	var ov := _SeaTargetOverlay.new(self, init_wx, init_wy, prompt_text)
	add_child(ov)
	var res: Variant = await ov.picked
	if is_instance_valid(ov):
		ov.queue_free()
	return res

func _update_env_lighting(dt: float) -> void:
	var t := int(game_state.get_global("time", 24))
	var w := int(game_state.get_global("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]
	var tgt_night := 1.0 if (t < 12 or t >= 60 or w == 1) else 0.0
	var tgt_dawn := 1.0 if (t >= 12 and t <= 23 and w != 1) else 0.0
	var tgt_dusk := 1.0 if (t >= 48 and t <= 59 and w != 1) else 0.0
	var tgt_over := 1.0 if (w == 3) else 0.0
	var k := 1.0 if not _env_snapped else clampf(dt * 4.0, 0.0, 1.0)
	_env_snapped = true
	_night_mix = lerpf(_night_mix, tgt_night, k)
	_dawn_mix = lerpf(_dawn_mix, tgt_dawn, k)
	_dusk_mix = lerpf(_dusk_mix, tgt_dusk, k)
	_overcast_mix = lerpf(_overcast_mix, tgt_over, k)

func _acquire_item(idx: int) -> _SeaSpriteItem:
	while idx >= _pool.size():
		var it := _SeaSpriteItem.new()
		_lit_root.add_child(it)
		_pool.append(it)
	return _pool[idx]

func _quality_params() -> Dictionary:
	var res_f := float(prefs.graphics_resolution) if prefs != null else 2.0
	var sh_str := prefs.graphics_shadow if prefs != null else "high"
	var sh_lvl := 0 if sh_str == "off" else (1 if (sh_str == "low" or sh_str == "medium") else 2)
	var at_str := prefs.graphics_atmosphere if prefs != null else "high"
	var at_lvl := 0 if at_str == "off" else (1 if at_str == "low" else 2)
	var pf_str := prefs.graphics_postfx if prefs != null else "high"
	var q_preset := prefs.graphics_quality if prefs != null else "high"
	var is_mob := _is_mobile_perf()
	# Mobile uses single-pass forward output (matches vite 2334440 graphics_quality.ts).
	var bloom_str := 0.0 if is_mob else (0.38 if pf_str == "high" else (0.18 if pf_str == "low" else 0.0))
	var dof_scale := 0.0 if is_mob else (1.0 if pf_str == "high" else 0.0)
	var vig_str := 0.42 if pf_str == "high" else (0.24 if pf_str == "low" else 0.0)
	return {
		"res": clampf(res_f, 1.0, 2.0),
		"shadow_level": sh_lvl,
		"atmosphere_level": at_lvl,
		"simple_water": q_preset == "low",
		"bloom_strength": bloom_str,
		"dof_scale": dof_scale,
		"vignette_strength": vig_str,
		"direct": is_mob or (bloom_str <= 0.001 and dof_scale <= 0.001),
	}

func _render_sea_frame() -> void:
	var q := _quality_params()
	var direct: bool = q["direct"]
	var use_bloom: bool = (not direct) and float(q["bloom_strength"]) > 0.001

	var vs := _logical_view_size()
	_sync_view_size(vs, use_bloom)
	var vw := vs.x
	var vh := vs.y

	var res_scale: float = q["res"]
	var win := get_window()
	var is_mob := _is_mobile_perf()
	var eff_res := 1.0
	if is_mob:
		eff_res = 0.75 if res_scale <= 1.05 else (0.875 if res_scale <= 1.6 else 1.0)
	else:
		var ui_sf := maxf(1.0, win.content_scale_factor) if win != null else 1.0
		var win_ratio := clampf(float(win.size.x) / maxf(1.0, float(vw)), 1.0, 2.5) if (win != null and win.size.x > 0) else 2.0
		eff_res = clampf(minf(maxf(res_scale, ui_sf), win_ratio), 1.0, 2.5)
	var rw := clampi(int(round(float(vw) * eff_res)), 320, 1280 if is_mob else 2560)
	var rh := clampi(int(round(float(vh) * eff_res)), 180, 720 if is_mob else 1440)
	if _lit_vp.size != Vector2i(rw, rh) or _cur_lit_view_sz != vs:
		_lit_vp.size = Vector2i(rw, rh)
		_cur_lit_view_sz = vs
		_lit_vp.canvas_transform = Transform2D().scaled(Vector2(float(rw) / float(vw), float(rh) / float(vh)))
	var bloom_mode := SubViewport.UPDATE_ALWAYS if use_bloom else SubViewport.UPDATE_DISABLED
	if _bloom_ext_vp.render_target_update_mode != bloom_mode:
		_bloom_ext_vp.render_target_update_mode = bloom_mode
		_bloom_blur_a_vp.render_target_update_mode = bloom_mode
		_bloom_blur_b_vp.render_target_update_mode = bloom_mode
	if direct:
		_final_rect.material = null
	else:
		_final_rect.material = _mat_final
		_mat_final.set_shader_parameter("uFade", fade_val)
		_mat_final.set_shader_parameter("uDofStrength", 0.08 * float(q["dof_scale"]))
		_mat_final.set_shader_parameter("uBloomStrength", float(q["bloom_strength"]))
		_mat_final.set_shader_parameter("uVignetteStrength", float(q["vignette_strength"]))

	var now_sec := float(Time.get_ticks_msec()) * 0.001
	if _last_disc_check_sec < 0.0 or (now_sec - _last_disc_check_sec) >= 0.25:
		_last_disc_check_sec = now_sec
		sea_scene.check_invalidate_chunks()
	var is_land := Callable(sea_scene, "is_sea_tile_land")
	var hero_fl := sea_scene.hero_fl()
	var hpos := cutscene_cam if cutscene_active else sea_scene.physics.get_pos(sea_scene.hero_fleet_ref, hero_fl, is_land)
	var view_cols_f := float(vw) / float(TILE)
	var view_rows_f := float(vh) / float(TILE)
	var cam_wx := Uw2SeaPhysics.wrap_world_x(hpos.x - (view_cols_f * 0.5 - 1.0))
	var cam_wy := clampf(hpos.y - (view_rows_f * 0.5 - 1.0), 0.0, maxf(0.0, float(Uw2SeaMap.SEA_WORLD_H) - view_rows_f))
	var base_wx := Uw2SeaPhysics.wrap_world_ix(int(floorf(cam_wx)))
	var base_wy := clampi(int(floorf(cam_wy)), 0, Uw2SeaMap.SEA_WORLD_H - 1)
	var off_px_x := Uw2SeaPhysics.wrap_world_x(cam_wx - float(base_wx)) * float(TILE)
	var off_px_y := (cam_wy - float(base_wy)) * float(TILE)
	var view_cols := int(ceilf((float(vw) + off_px_x) / float(TILE))) + 1
	var view_rows := int(ceilf((float(vh) + off_px_y) / float(TILE))) + 1
	_cam_base_wx = base_wx
	_cam_base_wy = base_wy
	_cam_off_px_x = off_px_x
	_cam_off_px_y = off_px_y
	_cam_view_cols = view_cols
	_cam_view_rows = view_rows
	var pad_w := view_cols + 4
	var pad_h := view_rows + 4
	var buf_key := "%d,%d,%d,%d,%d" % [base_wx, base_wy, pad_w, pad_h, sea_scene._disc_sig]
	if buf_key != _last_buf_key:
		_last_buf_key = buf_key
		_sea_buf_bytes.resize(pad_w * pad_h)
		_sea_buf_bytes.fill(0)
		for r in range(pad_h):
			var wy := base_wy - 2 + r
			if wy < 0 or wy >= Uw2SeaMap.SEA_WORLD_H: continue
			var ro := r * pad_w
			for c in range(pad_w):
				_sea_buf_bytes[ro + c] = sea_scene.get_global_sea_tile(base_wx - 2 + c, wy)
		if _sea_map_img == null or _sea_map_img.get_width() != pad_w or _sea_map_img.get_height() != pad_h:
			_sea_map_img = Image.create_from_data(pad_w, pad_h, false, Image.FORMAT_L8, _sea_buf_bytes)
			_sea_map_tex.set_image(_sea_map_img)
		else:
			_sea_map_img.set_data(pad_w, pad_h, false, Image.FORMAT_L8, _sea_buf_bytes)
			_sea_map_tex.update(_sea_map_img)

	var hx_scr := Uw2SeaPhysics.wrap_delta_x(float(base_wx), hpos.x) * float(TILE) - off_px_x + float(TILE)
	var hy_scr := (hpos.y - float(base_wy)) * float(TILE) - off_px_y + float(TILE) * 1.3
	var hero_uv := Vector2(hx_scr / float(vw), hy_scr / float(vh))

	var g := game_state.globals()
	var w_kind := 0 if cutscene_active else (int(g.get("weather", 0)) & Uw2Flags.Weather["KIND_MASK"])
	var hero_stopped := (not cutscene_moving) if cutscene_active else (time_scale <= 0.0 or sea_scene.sea_paused or (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["STOPPED"]) != 0 or int(hero_fl.get("dir", 8)) == 8)
	var move_dir := Vector2.ZERO
	if cutscene_active:
		for cs_d in cutscene_ships:
			if bool(cs_d.get("isHero", false)):
				var cfx := Uw2SeaPhysics.wrap_delta_x(float(base_wx), float(cs_d.get("x", hpos.x)))
				var cfy := float(cs_d.get("y", hpos.y)) - float(base_wy)
				hx_scr = cfx * float(TILE) - off_px_x + float(TILE)
				hy_scr = cfy * float(TILE) - off_px_y + float(TILE) * 1.3
				hero_uv = Vector2(hx_scr / float(vw), hy_scr / float(vh))
				if cutscene_moving:
					var cang := float(int(cs_d.get("dir", 0)) & 7) * PI * 0.25
					move_dir = Vector2(sin(cang), -cos(cang))
				break
	elif not hero_stopped:
		var ang := sea_scene.hero_heading_rad()
		move_dir = Vector2(sin(ang), -cos(ang))

	var storm_mix := 1.0 if w_kind == 1 else (0.35 if w_kind == 2 else 0.0)
	var direct_val := 1.0 if direct else 0.0
	var direct_fade := fade_val if direct else 1.0
	var direct_vig := float(q["vignette_strength"]) if direct else 0.0
	var tile_tex_w := float(_seachip_alb.get_width()) / 16.0 if _seachip_alb != null else 64.0
	var tile_tex_h := float(_seachip_alb.get_height()) / 8.0 if _seachip_alb != null else 64.0
	var pad_half := Vector2(minf(0.25, 0.75 / maxf(1.0, tile_tex_w)), minf(0.25, 0.75 / maxf(1.0, tile_tex_h)))
	_mat_sea.set_shader_parameter("uCamPx", Vector2(off_px_x + 2.0 * float(TILE), off_px_y + 2.0 * float(TILE)))
	_last_hero_scr = Vector2(hx_scr * (size.x / float(vw)), hy_scr * (size.y / float(vh)))
	_mat_sea.set_shader_parameter("uWorldOriginPx", Vector2(cam_wx * float(TILE), cam_wy * float(TILE)))
	_mat_sea.set_shader_parameter("uMapSize", Vector2(pad_w, pad_h))
	_mat_sea.set_shader_parameter("uSeaMip", 0.0)
	_mat_sea.set_shader_parameter("uSeaPadHalf", pad_half)
	_mat_sea.set_shader_parameter("uTimeSec", _elapsed_sec)
	_mat_sea.set_shader_parameter("uStormMix", storm_mix)
	_mat_sea.set_shader_parameter("uHeroMoveDir", move_dir)
	_mat_sea.set_shader_parameter("uOceanDrift", Vector2(_drift_x, _drift_y))
	_mat_sea.set_shader_parameter("uOceanVel", Vector2(_drift_vx, _drift_vy))
	_mat_sea.set_shader_parameter("uHeroUv", hero_uv)
	_mat_sea.set_shader_parameter("uNightMix", _night_mix)
	_mat_sea.set_shader_parameter("uDawnMix", _dawn_mix)
	_mat_sea.set_shader_parameter("uDuskMix", _dusk_mix)
	_mat_sea.set_shader_parameter("uOvercastMix", _overcast_mix)
	var direct_i := 1 if direct else 0
	var atmo_f := float(q["atmosphere_level"])
	var simple_f := 1.0 if bool(q["simple_water"]) else 0.0
	var sh_lvl_f := float(q["shadow_level"])
	if _last_direct_i != direct_i:
		_last_direct_i = direct_i
		_mat_sea.set_shader_parameter("uDirectFinal", direct_val)
		for m in [_mat_ship, _mat_refl, _mat_wake, _mat_beacon]:
			m.set_shader_parameter("uDirectFinal", direct_val)
	if _last_atmo_f != atmo_f:
		_last_atmo_f = atmo_f
		_mat_sea.set_shader_parameter("uAtmosphereLevel", atmo_f)
	if _last_simple_f != simple_f:
		_last_simple_f = simple_f
		_mat_sea.set_shader_parameter("uSimpleWater", simple_f)
	if _last_sh_lvl_f != sh_lvl_f:
		_last_sh_lvl_f = sh_lvl_f
		_mat_sea.set_shader_parameter("uShadowLevel", sh_lvl_f)
	_mat_sea.set_shader_parameter("uFade", direct_fade)
	_mat_sea.set_shader_parameter("uVignetteStrength", direct_vig)

	for m in [_mat_ship, _mat_refl, _mat_wake, _mat_beacon]:
		m.set_shader_parameter("uCamPx", Vector2(off_px_x + 2.0 * float(TILE), off_px_y + 2.0 * float(TILE)))
		m.set_shader_parameter("uMapSize", Vector2(pad_w, pad_h))
		m.set_shader_parameter("uTimeSec", _elapsed_sec)
		m.set_shader_parameter("uNightMix", _night_mix)
		m.set_shader_parameter("uDawnMix", _dawn_mix)
		m.set_shader_parameter("uDuskMix", _dusk_mix)
		m.set_shader_parameter("uOvercastMix", _overcast_mix)
		m.set_shader_parameter("uFade", direct_fade)
		m.set_shader_parameter("uVignetteStrength", direct_vig)

	# Draw entities & port beacons
	var pool_idx := _emit_sea_entities(vw, vh, base_wx, base_wy, off_px_x, off_px_y, view_cols, view_rows, pad_w, pad_h, hpos, w_kind, hero_stopped)
	for i in range(pool_idx, _pool.size()):
		if _pool[i].visible:
			_pool[i].visible = false

func _emit_sea_entities(vw: int, vh: int, base_wx: int, base_wy: int, off_px_x: float, off_px_y: float, view_cols: int, view_rows: int, pad_w: int, pad_h: int, hpos: Vector2, w_kind: int, hero_stopped: bool) -> int:
	var pool_idx := 0
	var beacon_fade := clampf(_night_mix + _dusk_mix * 0.55 + _dawn_mix * 0.30, 0.0, 1.0)
	if beacon_fade > 0.01:
		_mat_beacon.set_shader_parameter("uShadowAlpha", beacon_fade)
		for r in range(1, pad_h - 1):
			var ro := r * pad_w
			for c in range(1, pad_w - 1):
				var tid := int(_sea_buf_bytes[ro + c])
				if tid >= 0x74 and tid <= 0x7B:
					var t_l := int(_sea_buf_bytes[ro + c - 1])
					var t_u := int(_sea_buf_bytes[ro - pad_w + c])
					if not (t_l >= 0x74 and t_l <= 0x7B) and not (t_u >= 0x74 and t_u <= 0x7B):
						var bx := (float(c - 2) + 1.0) * float(TILE) - off_px_x
						var by := (float(r - 2) + 0.48) * float(TILE) - off_px_y
						if bx >= -48.0 and bx <= float(vw) + 48.0 and by >= -48.0 and by <= float(vh) + 48.0:
							_acquire_item(pool_idx).set_quad_draw(_dummy_tex, Rect2(bx - 23.0, by - 23.0, 46.0, 46.0), _mat_beacon, 3500)
							pool_idx += 1

	if _ships_alb != null:
		var tw := float(_ships_alb.get_width())
		var th := float(_ships_alb.get_height())
		var cw := tw / 8.0
		var ch := th / 4.0
		var sail_phase := int(floorf(_elapsed_sec * 4.16))
		if cutscene_active:
			var ship_dir_tab := [0, 1, 1, 1, 2, 3, 3, 3]
			var anim_phase := int(floorf(_elapsed_sec * 4.0)) & 1
			var ship_scale := 1.28
			var sw := roundf(float(TILE) * 2.0 * ship_scale)
			var sh := sw
			for cs_d in cutscene_ships:
				var fx := Uw2SeaPhysics.wrap_delta_x(float(base_wx), float(cs_d.get("x", 0.0)))
				var fy := float(cs_d.get("y", 0.0)) - float(base_wy)
				if fx < -2.0 or fx > float(view_cols) + 1.0 or fy < -2.0 or fy > float(view_rows) + 1.0:
					continue
				var sx := roundf(fx * float(TILE)) - off_px_x
				var sy := roundf(fy * float(TILE)) - off_px_y
				var fdir := int(cs_d.get("dir", 0)) & 7
				var d_spr: int = ship_dir_tab[fdir]
				var is_hero := bool(cs_d.get("isHero", false))
				var sp_idx := (0 if is_hero else 16) + d_spr * 2 + anim_phase
				var sc := sp_idx % 8
				@warning_ignore("integer_division")
				var sr := int(sp_idx / 8)
				var src_r := Rect2(float(sc) * cw + 0.5, float(sr) * ch + 0.5, cw - 1.0, ch - 1.0)
				var dx := roundf(sx + float(TILE) - sw * 0.5)
				var dy := roundf(sy + float(TILE) * 2.0 - sh * 0.96)
				var z_ord := int(clampi(int(sy + float(TILE) * 2.0), 10, 4000))
				if cutscene_moving and not is_hero:
					var c_ang := float(fdir) * PI * 0.25
					var md := Vector2(sin(c_ang), -cos(c_ang))
					var wk_sz := sw * 0.68
					var wk_c := Vector2(dx + sw * 0.5, dy + sh * 0.5) - md * 22.0
					_acquire_item(pool_idx).set_quad_draw(
						_dummy_tex,
						Rect2(wk_c.x - wk_sz * 0.5, wk_c.y - wk_sz * 0.5, wk_sz, wk_sz),
						_mat_wake,
						z_ord - 3,
						Color(md.x * 0.5 + 0.5, md.y * 0.5 + 0.5, 1.0, 1.0)
					)
					pool_idx += 1
				_acquire_item(pool_idx).set_draw(_ships_alb, Rect2(dx, dy + sh * 0.92, sw, sh * 0.65), src_r, _mat_refl, z_ord - 2)
				pool_idx += 1
				_acquire_item(pool_idx).set_draw(_ships_alb, Rect2(dx, dy, sw, sh), src_r, _mat_ship, z_ord)
				pool_idx += 1
		else:
			var h_ref := sea_scene.hero_fleet_ref
			var visible_w := w_kind == 0 or w_kind == 2
			for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
				var fl := game_state.fleet(k)
				var ff := int(fl.get("flags", 0))
				var is_hero := k == h_ref
				if not is_hero and ((ff & Uw2Flags.FleetFlag["IN_PORT"]) != 0 or (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0):
					continue
				if not visible_w and not is_hero:
					continue
				var pos := hpos
				if not is_hero:
					var raw_x := float(int(fl.get("x", 0)))
					var raw_y := float(int(fl.get("y", 0)))
					if sea_scene.is_sea_tile_land(int(raw_x), int(raw_y)):
						continue
					if sea_scene.physics.bodies.has(k):
						var nb: Dictionary = sea_scene.physics.bodies[k]
						pos = Vector2(float(nb["wx"]), float(nb["wy"]))
						_npc_smooth[k] = pos
					else:
						var prev: Vector2 = _npc_smooth.get(k, Vector2(raw_x, raw_y))
						if absf(Uw2SeaPhysics.wrap_delta_x(prev.x, raw_x)) > 4.0 or absf(raw_y - prev.y) > 4.0:
							prev = Vector2(raw_x, raw_y)
						else:
							prev = prev.lerp(Vector2(raw_x, raw_y), 0.22)
						_npc_smooth[k] = prev
						pos = prev
				var fx := Uw2SeaPhysics.wrap_delta_x(float(base_wx), pos.x)
				var fy := pos.y - float(base_wy)
				if fx < -2.0 or fx > float(view_cols) + 1.0 or fy < -2.0 or fy > float(view_rows) + 1.0:
					continue
				var sx := fx * float(TILE) - off_px_x
				var sy := fy * float(TILE) - off_px_y - 3.0
				var sprite_off := 0
				if is_hero:
					var fi := 0
					while fi < Uw2Flags.FLEET_SHIPS and int(game_state.crew_slot(fi).get("captain", Uw2Flags.EMPTY_SLOT)) != game_state.hero_id():
						fi += 1
					var ship_id := int(Uw2WorldHelpers.fleet_ship_slot(fl, fi if fi < Uw2Flags.FLEET_SHIPS else 0).get("ship", 0))
					sprite_off = (int(game_state.ship(ship_id).get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) << 8
				else:
					var ship_id := int(Uw2WorldHelpers.fleet_ship_slot(fl, 0).get("ship", 0))
					sprite_off = ((int(game_state.ship(ship_id).get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) << 8) + 0x2000
				var fdir := int(fl.get("dir", 0)) & 7
				var d_spr: int = [0, 1, 1, 1, 2, 3, 3, 3][fdir] + 16
				var anim_bit := (0 if hero_stopped else (sail_phase & 1)) if is_hero else (0 if time_scale <= 0.0 else ((sail_phase + k) & 1))
				sprite_off = (sprite_off + ((d_spr * 2 + anim_bit) << 9)) if is_hero else (sprite_off + (d_spr << 10) + (anim_bit << 9))
				var sp_idx := clampi((sprite_off - 0x4000) >> 9, 0, 31)
				var sc := sp_idx % 8
				@warning_ignore("integer_division")
				var sr := int(sp_idx / 8)
				var src_r := Rect2(float(sc) * cw + 0.5, float(sr) * ch + 0.5, cw - 1.0, ch - 1.0)
				var sz_px := float(TILE * 2)
				var z_ord := int(clampi(int(sy + sz_px), 10, 4000))
				if not is_hero and time_scale > 0.0 and not sea_scene.sea_paused and int(fl.get("dir", 8)) < 8:
					var npc_ang := float(fdir) * PI * 0.25
					var md := Vector2(sin(npc_ang), -cos(npc_ang))
					var wk_sz := sz_px * 0.68
					var wk_c := Vector2(sx + sz_px * 0.5, sy + sz_px * 0.5) - md * 22.0
					_acquire_item(pool_idx).set_quad_draw(
						_dummy_tex,
						Rect2(wk_c.x - wk_sz * 0.5, wk_c.y - wk_sz * 0.5, wk_sz, wk_sz),
						_mat_wake,
						z_ord - 3,
						Color(md.x * 0.5 + 0.5, md.y * 0.5 + 0.5, 1.0, 1.0)
					)
					pool_idx += 1
				# Water reflection (positive dst rect below hull; flipped vertically in shader)
				_acquire_item(pool_idx).set_draw(_ships_alb, Rect2(sx, sy + sz_px * 0.92, sz_px, sz_px * 0.65), src_r, _mat_refl, z_ord - 2)
				pool_idx += 1
				# Ship body
				_acquire_item(pool_idx).set_draw(_ships_alb, Rect2(sx, sy, sz_px, sz_px), src_r, _mat_ship, z_ord)
				pool_idx += 1

	return pool_idx

class _SeaLandingOverlay extends Control:
	signal picked(idx: int)

	var stage: Uw2SeaStage
	var cells: Array
	var prompt_text: String
	var cur: int = 0
	var _t: float = 0.0
	var _done: bool = false
	var _left_down: bool = false

	func _init(p_stage: Uw2SeaStage, p_cells: Array, p_prompt: String) -> void:
		stage = p_stage; cells = p_cells; prompt_text = p_prompt
		set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		mouse_filter = Control.MOUSE_FILTER_STOP
		mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		z_index = 90
		for i in range(cells.size()):
			if bool((cells[i] as Dictionary).get("valid", false)):
				cur = i; break

	func _finish(val: int) -> void:
		if _done:
			return
		_done = true
		picked.emit(val)

	func _cell_rect(i: int) -> Rect2:
		var c: Dictionary = cells[i]
		var pos := stage.world_to_local(float(int(c["wx"])), float(int(c["wy"])))
		var tsz := stage.tile_local_size()
		return Rect2(pos, tsz)

	func _hit_idx(p: Vector2) -> int:
		for i in range(cells.size()):
			if _cell_rect(i).has_point(p):
				return i
		return -1

	func _process(delta: float) -> void:
		_t += delta
		queue_redraw()

	func _draw_dashed_rect(r: Rect2, col: Color, w: float) -> void:
		var tl := r.position
		var tr := Vector2(r.end.x, r.position.y)
		var br := r.end
		var bl := Vector2(r.position.x, r.end.y)
		draw_dashed_line(tl, tr, col, w, 6.0)
		draw_dashed_line(tr, br, col, w, 6.0)
		draw_dashed_line(br, bl, col, w, 6.0)
		draw_dashed_line(bl, tl, col, w, 6.0)

	func _draw() -> void:
		for i in range(cells.size()):
			if i == cur:
				continue
			var r := _cell_rect(i)
			var valid := bool((cells[i] as Dictionary).get("valid", false))
			draw_rect(r, Color(0.961, 0.784, 0.361, 0.14) if valid else Color(0.706, 0.765, 0.843, 0.04))
			_draw_dashed_rect(r.grow(-1.0), Color(1.0, 0.878, 0.510, 0.82) if valid else Color(0.784, 0.824, 0.882, 0.24), 2.2 if valid else 1.2)
		if cur >= 0 and cur < cells.size():
			var cr := _cell_rect(cur)
			var pulse := 0.72 + 0.28 * sin(_t * 8.0)
			draw_rect(cr, Color(0.961, 0.784, 0.361, 0.24 * pulse))
			draw_rect(cr.grow(-1.75), Color(1.0, 0.910, 0.580, 0.98 * pulse), false, 3.5)
		if not prompt_text.is_empty():
			var fnt := Uw2Theme.build_font(true)
			var tw := fnt.get_string_size(prompt_text, HORIZONTAL_ALIGNMENT_LEFT, -1, 15).x + 36.0
			var ph := 38.0
			var px := (size.x - tw) * 0.5
			var py := 20.0
			var pr := Rect2(px, py, tw, ph)
			draw_rect(pr, Color(0.965, 0.925, 0.831, 0.96))
			draw_rect(pr, Color("#9c7432"), false, 2.0)
			draw_string(fnt, Vector2(px, py + 24.0), prompt_text, HORIZONTAL_ALIGNMENT_CENTER, tw, 15, Color("#3d2817"))

	func _gui_input(event: InputEvent) -> void:
		if event is InputEventMouseMotion:
			var hi := _hit_idx((event as InputEventMouseMotion).position)
			if hi >= 0 and hi != cur:
				cur = hi; queue_redraw()
			accept_event()
		elif event is InputEventMouseButton:
			var mb := event as InputEventMouseButton
			if mb.button_index == MOUSE_BUTTON_RIGHT and mb.pressed:
				_left_down = false
				_finish(-1); accept_event()
			elif mb.button_index == MOUSE_BUTTON_LEFT:
				if mb.pressed:
					_left_down = true
					accept_event()
				elif _left_down:
					_left_down = false
					var hi := _hit_idx(mb.position)
					if hi >= 0:
						cur = hi; _finish(hi)
					else:
						_finish(-1)
					accept_event()

	func _input(event: InputEvent) -> void:
		if _done or not is_inside_tree():
			return
		if event is InputEventKey:
			var kev := event as InputEventKey
			if not kev.pressed or kev.echo:
				return
			var kc := kev.keycode
			var n := cells.size()
			if kc == KEY_ESCAPE:
				_finish(-1); get_viewport().set_input_as_handled()
			elif kc in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				_finish(cur); get_viewport().set_input_as_handled()
			elif kc in [KEY_LEFT, KEY_UP, KEY_A, KEY_W, KEY_KP_4, KEY_KP_8]:
				cur = (cur + n - 1) % n; queue_redraw(); get_viewport().set_input_as_handled()
			elif kc in [KEY_RIGHT, KEY_DOWN, KEY_D, KEY_S, KEY_KP_6, KEY_KP_2]:
				cur = (cur + 1) % n; queue_redraw(); get_viewport().set_input_as_handled()

class _SeaTargetOverlay extends Control:
	signal picked(pos: Variant)

	var stage: Uw2SeaStage
	var cur_wx: int
	var cur_wy: int
	var prompt_text: String
	var _t: float = 0.0
	var _done: bool = false
	var _left_down: bool = false
	var _cancel_btn: Button

	func _init(p_stage: Uw2SeaStage, init_wx: int, init_wy: int, p_prompt: String) -> void:
		stage = p_stage
		cur_wx = Uw2SeaPhysics.wrap_world_ix(init_wx)
		cur_wy = clampi(init_wy, 0, Uw2SeaMap.SEA_WORLD_H - 1)
		prompt_text = p_prompt
		set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		mouse_filter = Control.MOUSE_FILTER_STOP
		mouse_default_cursor_shape = Control.CURSOR_CROSS
		z_index = 90

	func _ready() -> void:
		var bar := PanelContainer.new()
		bar.theme_type_variation = &"HudCard"
		bar.set_anchors_preset(Control.PRESET_CENTER_TOP)
		bar.grow_horizontal = Control.GROW_DIRECTION_BOTH
		bar.grow_vertical = Control.GROW_DIRECTION_END
		bar.offset_top = 18.0
		bar.offset_bottom = 18.0
		var hb := HBoxContainer.new()
		hb.add_theme_constant_override("separation", 12)
		hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var lbl := Label.new()
		lbl.text = prompt_text if not prompt_text.is_empty() else "请选择目标"
		lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
		lbl.add_theme_font_size_override("font_size", 15)
		lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		_cancel_btn = Button.new()
		_cancel_btn.text = "取消"
		Uw2WorkbenchShell.style_btn(_cancel_btn, false, true)
		_cancel_btn.pressed.connect(func() -> void: _finish(null))
		hb.add_child(lbl)
		hb.add_child(_cancel_btn)
		bar.add_child(hb)
		add_child(bar)

	func _finish(val: Variant) -> void:
		if _done:
			return
		_done = true
		picked.emit(val)

	func _process(delta: float) -> void:
		_t += delta
		queue_redraw()

	func _draw() -> void:
		var tl := stage.world_to_local(float(cur_wx), float(cur_wy))
		var tsz := stage.tile_local_size() * 2.0
		var r := Rect2(tl, tsz)
		var pulse := 0.72 + 0.28 * sin(_t * 8.0)
		draw_rect(r, Color(0.961, 0.784, 0.361, 0.18 * pulse))
		draw_rect(r.grow(-1.5), Color(1.0, 0.878, 0.510, 0.95 * pulse), false, 3.0)
		var cl := 14.0
		var cc := Color("#fff4cc")
		var x := r.position.x; var y := r.position.y; var w := r.size.x; var h := r.size.y
		draw_polyline(PackedVector2Array([Vector2(x - 2.0, y + cl), Vector2(x - 2.0, y - 2.0), Vector2(x + cl, y - 2.0)]), cc, 4.0)
		draw_polyline(PackedVector2Array([Vector2(x + w - cl, y - 2.0), Vector2(x + w + 2.0, y - 2.0), Vector2(x + w + 2.0, y + cl)]), cc, 4.0)
		draw_polyline(PackedVector2Array([Vector2(x - 2.0, y + h - cl), Vector2(x - 2.0, y + h + 2.0), Vector2(x + cl, y + h + 2.0)]), cc, 4.0)
		draw_polyline(PackedVector2Array([Vector2(x + w - cl, y + h + 2.0), Vector2(x + w + 2.0, y + h + 2.0), Vector2(x + w + 2.0, y + h - cl)]), cc, 4.0)

	func _gui_input(event: InputEvent) -> void:
		if event is InputEventMouseMotion:
			var wp := stage.local_to_world((event as InputEventMouseMotion).position)
			if wp.x != cur_wx or wp.y != cur_wy:
				cur_wx = wp.x; cur_wy = wp.y; queue_redraw()
			accept_event()
		elif event is InputEventMouseButton:
			var mb := event as InputEventMouseButton
			if mb.button_index == MOUSE_BUTTON_RIGHT and mb.pressed:
				_left_down = false
				_finish(null); accept_event()
			elif mb.button_index == MOUSE_BUTTON_LEFT:
				if mb.pressed:
					_left_down = true
					accept_event()
				elif _left_down:
					_left_down = false
					var wp := stage.local_to_world(mb.position)
					cur_wx = wp.x; cur_wy = wp.y
					_finish(Vector2i(cur_wx, cur_wy))
					accept_event()

	func _input(event: InputEvent) -> void:
		if _done or not is_inside_tree():
			return
		if event is InputEventKey:
			var kev := event as InputEventKey
			if not kev.pressed or kev.echo:
				return
			var kc := kev.keycode
			if kc == KEY_ESCAPE:
				_finish(null); get_viewport().set_input_as_handled()
			elif kc in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
				_finish(Vector2i(cur_wx, cur_wy)); get_viewport().set_input_as_handled()
			elif kc in [KEY_LEFT, KEY_A, KEY_KP_4]:
				cur_wx = Uw2SeaPhysics.wrap_world_ix(cur_wx - 1); queue_redraw(); get_viewport().set_input_as_handled()
			elif kc in [KEY_RIGHT, KEY_D, KEY_KP_6]:
				cur_wx = Uw2SeaPhysics.wrap_world_ix(cur_wx + 1); queue_redraw(); get_viewport().set_input_as_handled()
			elif kc in [KEY_UP, KEY_W, KEY_KP_8]:
				cur_wy = clampi(cur_wy - 1, 0, Uw2SeaMap.SEA_WORLD_H - 1); queue_redraw(); get_viewport().set_input_as_handled()
			elif kc in [KEY_DOWN, KEY_S, KEY_KP_2]:
				cur_wy = clampi(cur_wy + 1, 0, Uw2SeaMap.SEA_WORLD_H - 1); queue_redraw(); get_viewport().set_input_as_handled()
