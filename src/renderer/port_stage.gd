class_name Uw2PortStage
extends Control
## 1:1 Godot implementation of StagePortRenderer + renderWidePort:
## Ground smoothing/waves/fireflies/lantern, height/shadow/AO pass, Y-sorted buildings/ships/props/arrows/chars,
## HDR Bloom + Tilt-Shift DoF + ACES Filmic + Vignette.

const VIEW_W := 1280
const VIEW_H := 720
const TILE := 32
const SHADOW_CULL_PAD := 48
const P_MAP_W := 96

class _EntityItem extends Node2D:
	var tex: Texture2D
	var dst: Rect2
	var src: Rect2
	var poly_pts: PackedVector2Array
	var poly_uvs: PackedVector2Array
	var use_poly: bool = false

	func set_rect_draw(p_tex: Texture2D, p_dst: Rect2, p_src: Rect2, p_mat: ShaderMaterial, p_z: int) -> void:
		if not use_poly and visible and tex == p_tex and dst == p_dst and src == p_src and material == p_mat and z_index == p_z:
			return
		use_poly = false
		tex = p_tex
		dst = p_dst
		src = p_src
		material = p_mat
		z_index = p_z
		visible = true
		queue_redraw()

	func set_poly_draw(p_tex: Texture2D, p_pts: PackedVector2Array, p_uvs: PackedVector2Array, p_mat: ShaderMaterial, p_z: int) -> void:
		if use_poly and visible and tex == p_tex and material == p_mat and z_index == p_z and poly_pts == p_pts and poly_uvs == p_uvs:
			return
		use_poly = true
		tex = p_tex
		poly_pts = p_pts
		poly_uvs = p_uvs
		material = p_mat
		z_index = p_z
		visible = true
		queue_redraw()

	func _draw() -> void:
		if tex == null:
			return
		if use_poly:
			if poly_pts.size() == 4:
				draw_polygon(poly_pts, PackedColorArray([Color.WHITE, Color.WHITE, Color.WHITE, Color.WHITE]), poly_uvs, tex)
		else:
			draw_texture_rect_region(tex, dst, src)

var port_scene: Uw2PortScene
var prefs: Uw2Prefs
var game_state: Uw2GameState
var art: Uw2ArtRegistry

var time_scale: float = 1.0
var fade_val: float = 1.0

var _height_vp: SubViewport
var _shadow_vp: SubViewport
var _lit_vp: SubViewport
var _bloom_ext_vp: SubViewport
var _bloom_a_vp: SubViewport
var _bloom_b_vp: SubViewport

var _h_bg: ColorRect
var _shadow_rect: ColorRect
var _ground_rect: ColorRect
var _bloom_ext_rect: ColorRect
var _bloom_a_rect: ColorRect
var _bloom_b_rect: ColorRect
var _final_rect: TextureRect
var _cur_view_sz: Vector2i = Vector2i(VIEW_W, VIEW_H)
var _cur_lit_view_sz: Vector2i = Vector2i(VIEW_W, VIEW_H)
var _cur_shadow_scale: float = 1.0
var _cur_shadow_active: bool = true
var _cur_bloom_active: bool = true
var _cached_tex_style: int = -1
var _tex_g_alb: Texture2D
var _tex_g_nrm: Texture2D
var _tex_bld_alb: Texture2D
var _tex_bld_nrm: Texture2D
var _tex_bld_mat: Texture2D
var _tex_arrow_alb: Texture2D
var _tex_arrow_nrm: Texture2D
var _tex_props_alb: Texture2D
var _tex_props_nrm: Texture2D
var _tex_ships_alb: Texture2D
var _tex_ships_nrm: Texture2D
var _tex_chars_alb: Texture2D
var _tex_chars_nrm: Texture2D
var _last_bound_style: int = -2
var _last_bound_sh_tex: Texture2D = null
var _last_bound_use_sh: int = -1
var _last_bound_direct: int = -1
var _last_bound_atmo: float = -1.0
var _last_bound_simple: float = -1.0
var _last_bound_sh_lvl: float = -1.0
var _last_bound_mob_sh: float = -1.0

var _height_root: Node2D
var _lit_root: Node2D

var _noise_tex: ImageTexture
var _ground_map_tex: ImageTexture
var _dummy_tex: ImageTexture

var _mat_ground: ShaderMaterial
var _mat_shadow_mask: ShaderMaterial
var _mat_bloom_ext: ShaderMaterial
var _mat_bloom_blur_a: ShaderMaterial
var _mat_bloom_blur_b: ShaderMaterial
var _mat_final: ShaderMaterial

var _mat_bld: ShaderMaterial
var _mat_arrow: ShaderMaterial
var _mat_prop_ground: ShaderMaterial
var _mat_prop_upright: ShaderMaterial
var _mat_ship: ShaderMaterial
var _mat_char: ShaderMaterial
var _mat_foot: ShaderMaterial

var _hmat_bld: ShaderMaterial
var _hmat_prop: ShaderMaterial
var _hmat_ship: ShaderMaterial
var _hmat_char: ShaderMaterial

var _lit_pool: Array[_EntityItem] = []
var _height_pool: Array[_EntityItem] = []

var _cached_port_id: int = -1
var _last_bld_style: int = -1
var _last_ground_ver: int = -1
var _elapsed_sec: float = 0.0

var _hero_tw: Dictionary = {}
var _npc_tws: Array = []
var _smooth_port_id: int = -1
var _env_mix_active: bool = false
var _night_mix: float = 0.0
var _dawn_mix: float = 0.0
var _dusk_mix: float = 0.0
var _overcast_mix: float = 0.0

func setup(p_scene: Uw2PortScene, p_prefs: Uw2Prefs, p_state: Uw2GameState, p_art: Uw2ArtRegistry) -> void:
	port_scene = p_scene
	prefs = p_prefs
	game_state = p_state
	art = p_art

func _ready() -> void:
	var saved_top := offset_top
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	offset_top = saved_top
	mouse_filter = Control.MOUSE_FILTER_PASS
	_npc_tws.resize(8)
	_build_shared_textures()
	_build_materials()
	_build_pipeline()
	if not visible:
		_suspend_viewports()

func _notification(what: int) -> void:
	if what == NOTIFICATION_VISIBILITY_CHANGED and _lit_vp != null:
		if visible:
			_lit_vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		else:
			_suspend_viewports()

func _suspend_viewports() -> void:
	for vp in [_height_vp, _shadow_vp, _lit_vp, _bloom_ext_vp, _bloom_a_vp, _bloom_b_vp]:
		if vp != null:
			vp.render_target_update_mode = SubViewport.UPDATE_DISABLED
			vp.size = Vector2i(2, 2)
	_cur_view_sz = Vector2i.ZERO
	_cur_lit_view_sz = Vector2i.ZERO
	_cur_shadow_active = false
	_cur_bloom_active = false
	_last_bound_sh_tex = null

func _build_shared_textures() -> void:
	var dummy_img := Image.create(1, 1, false, Image.FORMAT_RGBA8)
	dummy_img.fill(Color(0.5, 0.5, 1.0, 1.0))
	_dummy_tex = ImageTexture.create_from_image(dummy_img)

	_noise_tex = Uw2StageNoise.get_noise_texture()

	var empty_map := Image.create(P_MAP_W, P_MAP_W, false, Image.FORMAT_L8)
	empty_map.fill(Color(0, 0, 0, 1))
	_ground_map_tex = ImageTexture.create_from_image(empty_map)

func _make_mat(shader_path: String) -> ShaderMaterial:
	return Uw2StageUtils.make_mat(shader_path)

func _build_materials() -> void:
	_mat_ground = _make_mat("res://src/renderer/shaders/port_ground.gdshader")
	_mat_ground.set_shader_parameter("uGroundMapTex", _ground_map_tex)
	_mat_ground.set_shader_parameter("uNoiseTex", _noise_tex)
	_mat_ground.set_shader_parameter("uViewSize", Vector2(VIEW_W, VIEW_H))
	_mat_ground.set_shader_parameter("uMapSize", Vector2(P_MAP_W, P_MAP_W))
	_mat_ground.set_shader_parameter("uTilePx", float(TILE))

	_mat_shadow_mask = _make_mat("res://src/renderer/shaders/port_shadow_mask.gdshader")
	_mat_shadow_mask.set_shader_parameter("uViewSize", Vector2(VIEW_W, VIEW_H))
	_mat_shadow_mask.set_shader_parameter("uHeightPad", float(SHADOW_CULL_PAD))

	_mat_bloom_ext = _make_mat("res://src/renderer/shaders/port_bloom_extract.gdshader")
	_mat_bloom_blur_a = _make_mat("res://src/renderer/shaders/port_bloom_blur.gdshader")
	_mat_bloom_blur_b = _make_mat("res://src/renderer/shaders/port_bloom_blur.gdshader")
	_mat_final = _make_mat("res://src/renderer/shaders/port_final.gdshader")
	_mat_final.set_shader_parameter("uViewSize", Vector2(VIEW_W, VIEW_H))

	_mat_bld = _make_entity_mat(0.0, 0.0, 0.04, 1.0)
	_mat_arrow = _make_entity_mat(1.0, 0.0, 0.04, 0.0)
	_mat_prop_ground = _make_entity_mat(2.0, 0.0, 0.04, 0.0)
	_mat_prop_upright = _make_entity_mat(3.0, 0.0, 0.04, 0.0)
	_mat_ship = _make_entity_mat(4.0, 0.0, 0.04, 0.0)
	_mat_char = _make_entity_mat(5.0, 0.0, 0.04, 0.0)
	_mat_foot = _make_entity_mat(5.0, 1.0, 0.12, 0.0)

	_hmat_bld = _make_height_mat(0.0)
	_hmat_prop = _make_height_mat(3.0)
	_hmat_ship = _make_height_mat(4.0)
	_hmat_char = _make_height_mat(5.0)

func _make_entity_mat(entity_mode: float, shadow_mode: float, alpha_cut: float, has_mat: float) -> ShaderMaterial:
	var m := _make_mat("res://src/renderer/shaders/port_entity.gdshader")
	m.set_shader_parameter("uEntityMode", entity_mode)
	m.set_shader_parameter("uShadowMode", shadow_mode)
	m.set_shader_parameter("uAlphaCut", alpha_cut)
	m.set_shader_parameter("uHasMatTex", has_mat)
	m.set_shader_parameter("uShadowAlpha", 0.28)
	m.set_shader_parameter("uViewSize", Vector2(VIEW_W, VIEW_H))
	m.set_shader_parameter("uMatTex", _dummy_tex)
	m.set_shader_parameter("uShadowTex", _dummy_tex)
	return m

func _make_height_mat(entity_mode: float) -> ShaderMaterial:
	var m := _make_mat("res://src/renderer/shaders/port_height.gdshader")
	m.set_shader_parameter("uEntityMode", entity_mode)
	return m

func _make_vp(sz: Vector2i, bg_transparent: bool = false) -> SubViewport:
	return Uw2StageUtils.make_vp(sz, bg_transparent)

func _build_pipeline() -> void:
	_height_vp = _make_vp(Vector2i(VIEW_W + SHADOW_CULL_PAD * 2, VIEW_H + SHADOW_CULL_PAD * 2), false)
	_h_bg = ColorRect.new()
	_h_bg.size = Vector2(VIEW_W + SHADOW_CULL_PAD * 2, VIEW_H + SHADOW_CULL_PAD * 2)
	_h_bg.color = Color(0.04, 0.0, 0.0, 1.0)
	_h_bg.z_index = -4000
	_height_vp.add_child(_h_bg)
	_height_root = Node2D.new()
	_height_vp.add_child(_height_root)
	add_child(_height_vp)

	_shadow_vp = _make_vp(Vector2i(VIEW_W, VIEW_H), false)
	_shadow_rect = ColorRect.new()
	_shadow_rect.size = Vector2(VIEW_W, VIEW_H)
	_mat_shadow_mask.set_shader_parameter("uHeightTex", _height_vp.get_texture())
	_shadow_rect.material = _mat_shadow_mask
	_shadow_vp.add_child(_shadow_rect)
	add_child(_shadow_vp)

	_lit_vp = _make_vp(Vector2i(VIEW_W, VIEW_H), false)
	_ground_rect = ColorRect.new()
	_ground_rect.size = Vector2(VIEW_W, VIEW_H)
	_ground_rect.z_index = -4000
	_ground_rect.material = _mat_ground
	_lit_vp.add_child(_ground_rect)
	_lit_root = Node2D.new()
	_lit_vp.add_child(_lit_root)
	add_child(_lit_vp)

	var bw := maxi(64, VIEW_W / 4)
	var bh := maxi(64, VIEW_H / 4)
	_bloom_ext_vp = _make_vp(Vector2i(bw, bh), false)
	_bloom_ext_rect = ColorRect.new()
	_bloom_ext_rect.size = Vector2(bw, bh)
	_mat_bloom_ext.set_shader_parameter("uLitTex", _lit_vp.get_texture())
	_bloom_ext_rect.material = _mat_bloom_ext
	_bloom_ext_vp.add_child(_bloom_ext_rect)
	add_child(_bloom_ext_vp)

	_bloom_a_vp = _make_vp(Vector2i(bw, bh), false)
	_bloom_a_rect = ColorRect.new()
	_bloom_a_rect.size = Vector2(bw, bh)
	_mat_bloom_blur_a.set_shader_parameter("uTex", _bloom_ext_vp.get_texture())
	_mat_bloom_blur_a.set_shader_parameter("uDir", Vector2(1.8 / float(bw), 0.0))
	_bloom_a_rect.material = _mat_bloom_blur_a
	_bloom_a_vp.add_child(_bloom_a_rect)
	add_child(_bloom_a_vp)

	_bloom_b_vp = _make_vp(Vector2i(bw, bh), false)
	_bloom_b_rect = ColorRect.new()
	_bloom_b_rect.size = Vector2(bw, bh)
	_mat_bloom_blur_b.set_shader_parameter("uTex", _bloom_a_vp.get_texture())
	_mat_bloom_blur_b.set_shader_parameter("uDir", Vector2(0.0, 1.8 / float(bh)))
	_bloom_b_rect.material = _mat_bloom_blur_b
	_bloom_b_vp.add_child(_bloom_b_rect)
	add_child(_bloom_b_vp)

	_mat_final.set_shader_parameter("uLitTex", _lit_vp.get_texture())
	_mat_final.set_shader_parameter("uBloomTex", _bloom_b_vp.get_texture())

	_final_rect = TextureRect.new()
	_final_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_final_rect.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_final_rect.stretch_mode = TextureRect.STRETCH_SCALE
	_final_rect.texture = _lit_vp.get_texture()
	_final_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_final_rect)

func _is_mobile_perf() -> bool:
	return Uw2Theme.is_mobile_os()

func _quality_params() -> Dictionary:
	var res_f := float(prefs.graphics_resolution) if prefs != null else 2.0
	var sh_str := prefs.graphics_shadow if prefs != null else "high"
	var sh_lvl := 0 if sh_str == "off" else (1 if (sh_str == "low" or sh_str == "medium") else 2)
	var at_str := prefs.graphics_atmosphere if prefs != null else "high"
	var at_lvl := 0 if at_str == "off" else (1 if at_str == "low" else 2)
	var pf_str := prefs.graphics_postfx if prefs != null else "high"
	var q_preset := prefs.graphics_quality if prefs != null else "high"
	var is_mob := _is_mobile_perf()
	# Mobile uses single-pass forward output (matches vite 2334440 graphics_quality.ts):
	# skip bloom & DoF FBO passes while keeping ACES + vignette + fade inside _lit_vp.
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
		"shadow_scale": 0.5 if is_mob else 1.0,
		"mobile_shadow": is_mob,
	}

func _sync_ground_texture() -> void:
	if port_scene == null or port_scene.ground_map.size() < P_MAP_W * P_MAP_W:
		return
	var ver := port_scene.ground_map_version
	if ver == _last_ground_ver and _cached_port_id == port_scene.port:
		return
	_last_ground_ver = ver
	_cached_port_id = port_scene.port
	var img := Image.create_from_data(P_MAP_W, P_MAP_W, false, Image.FORMAT_L8, port_scene.ground_map)
	_ground_map_tex.update(img)

func _step_grid_tween(tw: Dictionary, logic_x: int, logic_y: int, dt_ms: float, dur_ms: float, reset: bool) -> Dictionary:
	if tw.is_empty() or reset or maxi(absi(logic_x - int(tw["prevX"])), absi(logic_y - int(tw["prevY"]))) > 1:
		return {"fromX": float(logic_x), "fromY": float(logic_y), "toX": float(logic_x), "toY": float(logic_y), "prevX": logic_x, "prevY": logic_y, "elapsed": dur_ms, "dur": dur_ms}
	var elapsed := float(tw["elapsed"])
	var dur := float(tw["dur"])
	var prev_done := elapsed >= dur
	var raw_elapsed := elapsed + dt_ms
	elapsed = minf(dur, raw_elapsed)
	var t := clampf(elapsed / dur, 0.0, 1.0) if dur > 0.0 else 1.0
	var cur_x := lerpf(float(tw["fromX"]), float(tw["toX"]), t)
	var cur_y := lerpf(float(tw["fromY"]), float(tw["toY"]), t)
	if logic_x != int(tw["prevX"]) or logic_y != int(tw["prevY"]):
		var next_elapsed := dt_ms if prev_done else clampf(raw_elapsed - dur, 0.0, dur_ms)
		return {"fromX": cur_x, "fromY": cur_y, "toX": float(logic_x), "toY": float(logic_y), "prevX": logic_x, "prevY": logic_y, "elapsed": next_elapsed, "dur": dur_ms}
	tw["elapsed"] = elapsed
	return tw

func _eval_tween(tw: Dictionary) -> Vector2:
	var dur := float(tw.get("dur", 1.0))
	var t := clampf(float(tw.get("elapsed", 1.0)) / dur, 0.0, 1.0) if dur > 0.0 else 1.0
	return Vector2(lerpf(float(tw["fromX"]), float(tw["toX"]), t), lerpf(float(tw["fromY"]), float(tw["toY"]), t))

func _acquire_item(pool: Array[_EntityItem], parent_node: Node2D, idx: int) -> _EntityItem:
	while pool.size() <= idx:
		var item := _EntityItem.new()
		parent_node.add_child(item)
		pool.append(item)
	return pool[idx]

func snap_hero_to_logic() -> void:
	if port_scene == null:
		return
	var hx := float(port_scene.vx + port_scene.hx)
	var hy := float(port_scene.vy + port_scene.hy)
	_hero_tw = {
		"fromX": hx, "fromY": hy,
		"toX": hx, "toY": hy,
		"prevX": int(hx), "prevY": int(hy),
		"elapsed": 1.0, "dur": 1.0,
	}

func _hide_unused(pool: Array[_EntityItem], used_count: int) -> void:
	for i in range(used_count, pool.size()):
		if pool[i].visible:
			pool[i].visible = false

func _logical_view_size() -> Vector2i:
	if size.x >= 200.0 and size.y >= 160.0:
		var is_mob := _is_mobile_perf()
		var mult := 1.0
		if is_mob:
			var win := get_window()
			if win != null:
				mult = clampf(win.content_scale_factor, 1.0, 2.2)
			# Preserve aspect ratio while keeping mobile logical render base <= 1280x720
			# so older SoCs (e.g. SD845) render crisp 1:1 instead of oversampling to 1600x900.
			mult = minf(mult, minf(1280.0 / size.x, 720.0 / size.y))
			mult = maxf(mult, 200.0 / size.x)
		var lw := clampi(int(round(size.x * mult)), 200, 1280 if is_mob else 1600)
		var lh := clampi(int(round(size.y * mult)), 160, 720 if is_mob else 900)
		return Vector2i(lw, lh)
	return Vector2i(VIEW_W, VIEW_H)

func _sync_view_size(vs: Vector2i, use_shadow: bool = true, shadow_scale: float = 1.0, use_bloom: bool = true) -> void:
	var view_changed := vs != _cur_view_sz
	var sh_changed := view_changed or use_shadow != _cur_shadow_active or not is_equal_approx(shadow_scale, _cur_shadow_scale)
	var bl_changed := view_changed or use_bloom != _cur_bloom_active
	if not view_changed and not sh_changed and not bl_changed:
		return
	_cur_view_sz = vs
	_cur_shadow_active = use_shadow
	_cur_shadow_scale = shadow_scale
	_cur_bloom_active = use_bloom
	var vw := vs.x
	var vh := vs.y
	if view_changed:
		if _ground_rect != null:
			_ground_rect.size = Vector2(vw, vh)
		var v_vec := Vector2(vw, vh)
		_mat_ground.set_shader_parameter("uViewSize", v_vec)
		_mat_shadow_mask.set_shader_parameter("uViewSize", v_vec)
		_mat_final.set_shader_parameter("uViewSize", v_vec)
		for em in [_mat_bld, _mat_arrow, _mat_prop_ground, _mat_prop_upright, _mat_ship, _mat_char, _mat_foot]:
			em.set_shader_parameter("uViewSize", v_vec)
	if sh_changed:
		if use_shadow:
			var full_hw := vw + SHADOW_CULL_PAD * 2
			var full_hh := vh + SHADOW_CULL_PAD * 2
			var sw := maxi(64, int(round(float(vw) * shadow_scale)))
			var sh := maxi(64, int(round(float(vh) * shadow_scale)))
			var hw := maxi(64, int(round(float(full_hw) * shadow_scale)))
			var hh := maxi(64, int(round(float(full_hh) * shadow_scale)))
			_height_vp.size = Vector2i(hw, hh)
			_height_vp.canvas_transform = Transform2D().scaled(Vector2(float(hw) / float(full_hw), float(hh) / float(full_hh)))
			if _h_bg != null:
				_h_bg.size = Vector2(full_hw, full_hh)
			_shadow_vp.size = Vector2i(sw, sh)
			if _shadow_rect != null:
				_shadow_rect.size = Vector2(sw, sh)
		else:
			_height_vp.size = Vector2i(2, 2)
			_shadow_vp.size = Vector2i(2, 2)
	if bl_changed:
		if use_bloom:
			var bw := maxi(64, int(vw / 4))
			var bh := maxi(64, int(vh / 4))
			_bloom_ext_vp.size = Vector2i(bw, bh)
			if _bloom_ext_rect != null:
				_bloom_ext_rect.size = Vector2(bw, bh)
			_bloom_a_vp.size = Vector2i(bw, bh)
			if _bloom_a_rect != null:
				_bloom_a_rect.size = Vector2(bw, bh)
			_bloom_b_vp.size = Vector2i(bw, bh)
			if _bloom_b_rect != null:
				_bloom_b_rect.size = Vector2(bw, bh)
			_mat_bloom_blur_a.set_shader_parameter("uDir", Vector2(1.8 / float(bw), 0.0))
			_mat_bloom_blur_b.set_shader_parameter("uDir", Vector2(0.0, 1.8 / float(bh)))
		else:
			_bloom_ext_vp.size = Vector2i(2, 2)
			_bloom_a_vp.size = Vector2i(2, 2)
			_bloom_b_vp.size = Vector2i(2, 2)

func _ensure_port_textures(style_id: int) -> void:
	if _last_bld_style >= 0 and _last_bld_style != style_id:
		art.evict_path(art.building_atlas_url(_last_bld_style))
		art.evict_path(art.building_atlas_normal_url(_last_bld_style))
		art.evict_path(art.building_atlas_mat_url(_last_bld_style))
	_last_bld_style = style_id
	if _cached_tex_style == style_id and _tex_bld_alb != null:
		return
	_cached_tex_style = style_id
	if _tex_g_alb == null:
		_tex_g_alb = art.get_texture(art.ground_atlas_url())
		_tex_g_nrm = art.get_texture(art.ground_normal_url())
		_tex_arrow_alb = art.get_texture(art.door_arrows_url())
		_tex_arrow_nrm = art.get_texture(art.door_arrows_normal_url())
		_tex_props_alb = art.get_texture(art.port_props_url())
		_tex_props_nrm = art.get_texture(art.port_props_normal_url())
		_tex_ships_alb = art.get_texture(art.sheet_url("sea_ships"))
		_tex_ships_nrm = art.get_texture(art.sheet_normal_url("sea_ships"))
		_tex_chars_alb = art.get_texture(art.sheet_url("chars"))
		_tex_chars_nrm = art.get_texture(art.sheet_normal_url("chars"))
	_tex_bld_alb = art.get_texture(art.building_atlas_url(style_id))
	_tex_bld_nrm = art.get_texture(art.building_atlas_normal_url(style_id))
	_tex_bld_mat = art.get_texture(art.building_atlas_mat_url(style_id))
	_last_bound_style = -2

func _process(delta: float) -> void:
	if port_scene == null or not visible or port_scene.port >= 255:
		return
	_elapsed_sec += delta
	_sync_ground_texture()

	var q := _quality_params()
	var direct: bool = q["direct"]
	var sh_lvl: int = q["shadow_level"]
	var use_shadow := sh_lvl > 0
	var use_bloom: bool = (not direct) and float(q["bloom_strength"]) > 0.001

	var vs := _logical_view_size()
	_sync_view_size(vs, use_shadow, float(q["shadow_scale"]), use_bloom)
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

	var sh_mode := SubViewport.UPDATE_ALWAYS if use_shadow else SubViewport.UPDATE_DISABLED
	if _height_vp.render_target_update_mode != sh_mode:
		_height_vp.render_target_update_mode = sh_mode
		_shadow_vp.render_target_update_mode = sh_mode

	var bloom_mode := SubViewport.UPDATE_ALWAYS if use_bloom else SubViewport.UPDATE_DISABLED
	if _bloom_ext_vp.render_target_update_mode != bloom_mode:
		_bloom_ext_vp.render_target_update_mode = bloom_mode
		_bloom_a_vp.render_target_update_mode = bloom_mode
		_bloom_b_vp.render_target_update_mode = bloom_mode

	if direct:
		_final_rect.material = null
	else:
		_final_rect.material = _mat_final
		_mat_final.set_shader_parameter("uFade", fade_val)
		_mat_final.set_shader_parameter("uDofStrength", 0.45 * float(q["dof_scale"]))
		_mat_final.set_shader_parameter("uBloomStrength", float(q["bloom_strength"]))
		_mat_final.set_shader_parameter("uVignetteStrength", float(q["vignette_strength"]))

	var port_id := port_scene.port
	var gap_reset := _smooth_port_id != port_id or port_scene.raw_cutscene_camera
	_smooth_port_id = port_id
	var dt_ms := 16.0 if gap_reset else clampf(delta * 1000.0, 0.0, 50.0)
	var speed_scale := maxf(0.25, time_scale)
	var step_dur := maxf(18.0, (5.0 * 16.75) / speed_scale)

	var hero_wx := port_scene.vx + port_scene.hx
	var hero_wy := port_scene.vy + port_scene.hy
	_hero_tw = _step_grid_tween(_hero_tw, hero_wx, hero_wy, dt_ms, step_dur, gap_reset)
	var vis_hero := port_scene.cutscene_cam_pos if port_scene.cutscene_cam_pos.x >= 0.0 else (Vector2(hero_wx, hero_wy) if port_scene.raw_cutscene_camera else _eval_tween(_hero_tw))

	var view_cols := float(vw) / float(TILE)
	var view_rows := float(vh) / float(TILE)
	var max_cam_x := maxf(0.0, float(P_MAP_W) - view_cols)
	var max_cam_y := maxf(0.0, float(P_MAP_W) - view_rows)
	var cam_x := clampf(vis_hero.x - (view_cols * 0.5 - 1.0), 0.0, max_cam_x)
	var cam_y := clampf(vis_hero.y - (view_rows * 0.5 - 1.0), 0.0, max_cam_y)
	var cam_px_x := clampi(int(round(cam_x * float(TILE))), 0, int(round(max_cam_x * float(TILE))))
	var cam_px_y := clampi(int(round(cam_y * float(TILE))), 0, int(round(max_cam_y * float(TILE))))

	var mode_str := port_scene.port_mode_from_time()
	var tgt_night := 1.0 if mode_str == "night" else 0.0
	var tgt_dawn := 1.0 if mode_str == "dawn" else 0.0
	var tgt_dusk := 1.0 if mode_str == "dusk" else 0.0
	var tgt_overcast := 1.0 if mode_str == "overcast" else 0.0
	if not _env_mix_active or delta > 0.5:
		_env_mix_active = true
		_night_mix = tgt_night
		_dawn_mix = tgt_dawn
		_dusk_mix = tgt_dusk
		_overcast_mix = tgt_overcast
	else:
		var a := minf(1.0, delta * 1.4)
		_night_mix += (tgt_night - _night_mix) * a
		_dawn_mix += (tgt_dawn - _dawn_mix) * a
		_dusk_mix += (tgt_dusk - _dusk_mix) * a
		_overcast_mix += (tgt_overcast - _overcast_mix) * a

	var hx_px := float(int(round(vis_hero.x * float(TILE))) - cam_px_x)
	var hy_px := float(int(round(vis_hero.y * float(TILE))) - cam_px_y)
	var hero_uv := Vector2((hx_px + float(TILE)) / float(vw), (hy_px + float(TILE) * 1.4) / float(vh))

	var style_id := int(port_scene.port_layout.get("style", 0))
	_ensure_port_textures(style_id)

	var sh_tex: Texture2D = _shadow_vp.get_texture() if use_shadow else _dummy_tex
	var use_sh_i := 1 if use_shadow else 0
	var use_sh_f := 1.0 if use_shadow else 0.0
	var direct_i := 1 if direct else 0
	var direct_f := 1.0 if direct else 0.0
	var fade_f := fade_val if direct else 1.0
	var vig_f := float(q["vignette_strength"]) if direct else 0.0
	var atmo_f := float(q["atmosphere_level"])
	var simple_f := 1.0 if q["simple_water"] else 0.0
	var sh_lvl_f := float(sh_lvl)
	var mob_sh_f := 1.0 if bool(q["mobile_shadow"]) else 0.0

	if _last_bound_style != style_id:
		_last_bound_style = style_id
		if _tex_g_alb != null:
			_mat_ground.set_shader_parameter("uGroundAtlas", _tex_g_alb)
		if _tex_g_nrm != null:
			_mat_ground.set_shader_parameter("uGroundNrmTex", _tex_g_nrm)
		_mat_ground.set_shader_parameter("uPortStyle", float(style_id))
		_bind_set(_mat_bld, _tex_bld_alb, _tex_bld_nrm, _tex_bld_mat)
		_bind_set(_mat_arrow, _tex_arrow_alb, _tex_arrow_nrm, _dummy_tex)
		_bind_set(_mat_prop_ground, _tex_props_alb, _tex_props_nrm, _dummy_tex)
		_bind_set(_mat_prop_upright, _tex_props_alb, _tex_props_nrm, _dummy_tex)
		_bind_set(_mat_ship, _tex_ships_alb, _tex_ships_nrm, _dummy_tex)
		_bind_set(_mat_char, _tex_chars_alb, _tex_chars_nrm, _dummy_tex)
		_bind_set(_mat_foot, _tex_chars_alb, _tex_chars_nrm, _dummy_tex)
		_bind_height(_hmat_bld, _tex_bld_alb, _tex_bld_nrm)
		_bind_height(_hmat_prop, _tex_props_alb, _tex_props_nrm)
		_bind_height(_hmat_ship, _tex_ships_alb, _tex_ships_nrm)
		_bind_height(_hmat_char, _tex_chars_alb, _tex_chars_nrm)

	var sh_tex_changed := _last_bound_sh_tex != sh_tex
	var use_sh_changed := _last_bound_use_sh != use_sh_i
	if sh_tex_changed or use_sh_changed:
		_last_bound_sh_tex = sh_tex
		_last_bound_use_sh = use_sh_i
		_mat_ground.set_shader_parameter("uShadowTex", sh_tex)
		_mat_ground.set_shader_parameter("uUseShadowTex", use_sh_f)
		for em in [_mat_bld, _mat_arrow, _mat_prop_ground, _mat_prop_upright, _mat_ship, _mat_char, _mat_foot]:
			em.set_shader_parameter("uShadowTex", sh_tex)
			em.set_shader_parameter("uUseShadowTex", use_sh_f)

	if _last_bound_atmo != atmo_f:
		_last_bound_atmo = atmo_f
		_mat_ground.set_shader_parameter("uAtmosphereLevel", atmo_f)
	if _last_bound_simple != simple_f:
		_last_bound_simple = simple_f
		_mat_ground.set_shader_parameter("uSimpleWater", simple_f)
	if _last_bound_direct != direct_i:
		_last_bound_direct = direct_i
		_mat_ground.set_shader_parameter("uDirectFinal", direct_f)
		for em in [_mat_bld, _mat_arrow, _mat_prop_ground, _mat_prop_upright, _mat_ship, _mat_char, _mat_foot]:
			em.set_shader_parameter("uDirectFinal", direct_f)

	_mat_ground.set_shader_parameter("uCamPx", Vector2(cam_px_x, cam_px_y))
	_mat_ground.set_shader_parameter("uTimeSec", _elapsed_sec)
	_apply_env(_mat_ground, direct_f, fade_f, vig_f, hero_uv)

	if use_shadow:
		_mat_shadow_mask.set_shader_parameter("uNightMix", _night_mix)
		_mat_shadow_mask.set_shader_parameter("uDawnMix", _dawn_mix)
		_mat_shadow_mask.set_shader_parameter("uDuskMix", _dusk_mix)
		_mat_shadow_mask.set_shader_parameter("uOvercastMix", _overcast_mix)
		if _last_bound_sh_lvl != sh_lvl_f:
			_last_bound_sh_lvl = sh_lvl_f
			_mat_shadow_mask.set_shader_parameter("uShadowLevel", sh_lvl_f)
		if _last_bound_mob_sh != mob_sh_f:
			_last_bound_mob_sh = mob_sh_f
			_mat_shadow_mask.set_shader_parameter("uMobileShadow", mob_sh_f)

	for em in [_mat_bld, _mat_arrow, _mat_prop_ground, _mat_prop_upright, _mat_ship, _mat_char, _mat_foot]:
		em.set_shader_parameter("uTimeSec", _elapsed_sec)
		_apply_env(em, direct_f, fade_f, vig_f, hero_uv)

	var counts: Array[int] = [0, 0]
	_emit_port_world_sprites(vw, vh, cam_px_x, cam_px_y, style_id, use_shadow, _tex_bld_alb, _tex_ships_alb, _tex_props_alb, _tex_arrow_alb, counts)
	_emit_port_characters(vw, vh, cam_px_x, cam_px_y, hx_px, hy_px, dt_ms, step_dur, gap_reset, mode_str, use_shadow, _tex_chars_alb, counts)
	_hide_unused(_lit_pool, counts[0])
	_hide_unused(_height_pool, counts[1])

func _emit_port_world_sprites(vw: int, vh: int, cam_px_x: int, cam_px_y: int, style_id: int, use_shadow: bool, bld_alb: Texture2D, ships_alb: Texture2D, props_alb: Texture2D, arrow_alb: Texture2D, counts: Array[int]) -> void:
	var lit_idx := counts[0]
	var h_idx := counts[1]
	# 1. Buildings
	var blds: Variant = port_scene.port_layout.get("buildings", [])
	if blds is Array and bld_alb != null:
		var b_sz := bld_alb.get_size()
		for b in blds:
			var bx := float(b["x"]) * float(TILE) - float(cam_px_x)
			var by := float(b["y"]) * float(TILE) - float(cam_px_y)
			var bw := float(b["w"]) * float(TILE)
			var bh := float(b["h"]) * float(TILE)
			if bx + bw <= -float(SHADOW_CULL_PAD) or bx >= float(vw + SHADOW_CULL_PAD) or by + bh <= -float(SHADOW_CULL_PAD) or by >= float(vh + SHADOW_CULL_PAD):
				continue
			var uv: Array = b["uvRect"]
			var src := Rect2(uv[0] * b_sz.x, uv[1] * b_sz.y, (uv[2] - uv[0]) * b_sz.x, (uv[3] - uv[1]) * b_sz.y)
			var sort_y := clampi(int(round(by + bh)), -3000, 3000)
			_acquire_item(_lit_pool, _lit_root, lit_idx).set_rect_draw(bld_alb, Rect2(bx, by, bw, bh), src, _mat_bld, sort_y)
			lit_idx += 1
			if use_shadow:
				_acquire_item(_height_pool, _height_root, h_idx).set_rect_draw(bld_alb, Rect2(bx + SHADOW_CULL_PAD, by + SHADOW_CULL_PAD, bw, bh), src, _hmat_bld, sort_y)
				h_idx += 1

	# 2. Moored ships
	var ships_arr: Variant = port_scene.port_layout.get("ships", [])
	var ships_meta := art.sheet_meta("sea_ships")
	if ships_arr is Array and ships_alb != null and not ships_meta.is_empty():
		var scols := maxi(1, int(ships_meta.get("cols", 8)))
		var srows := maxi(1, int(ships_meta.get("rows", 4)))
		var s_sz := ships_alb.get_size()
		var sp_pad_u := 0.5 / float(scols * 128)
		var sp_pad_v := 0.5 / float(srows * 128)
		for sh in ships_arr:
			var sw := float(round(float(sh["size"]) * float(TILE)))
			var sh_px := sw
			var sx := float(round(float(sh["x"]) * float(TILE) - sw * 0.5 - float(cam_px_x)))
			var bob := sin(_elapsed_sec * 2.2 + float(sh["x"]) * 0.7 + float(sh["y"]) * 0.5) * 1.4
			var sy := float(sh["y"]) * float(TILE) - sh_px * 0.90 - float(cam_px_y) + bob
			if sx + sw <= -float(SHADOW_CULL_PAD) or sx >= float(vw + SHADOW_CULL_PAD) or sy + sh_px <= -float(SHADOW_CULL_PAD) or sy >= float(vh + SHADOW_CULL_PAD):
				continue
			var s_idx := int(sh["spriteIdx"])
			var col := s_idx % scols
			@warning_ignore("integer_division")
			var row := s_idx / scols
			var u0 := float(col) / float(scols) + sp_pad_u
			var v0 := float(row) / float(srows) + sp_pad_v
			var u1 := float(col + 1) / float(scols) - sp_pad_u
			var v1 := float(row + 1) / float(srows) - sp_pad_v
			var src := Rect2(u0 * s_sz.x, v0 * s_sz.y, (u1 - u0) * s_sz.x, (v1 - v0) * s_sz.y)
			var sort_y := clampi(int(round(float(sh["y"]) * float(TILE) - float(cam_px_y))), -3000, 3000)
			_acquire_item(_lit_pool, _lit_root, lit_idx).set_rect_draw(ships_alb, Rect2(sx, sy, sw, sh_px), src, _mat_ship, sort_y)
			lit_idx += 1
			if use_shadow:
				_acquire_item(_height_pool, _height_root, h_idx).set_rect_draw(ships_alb, Rect2(sx + SHADOW_CULL_PAD, sy + SHADOW_CULL_PAD, sw, sh_px), src, _hmat_ship, sort_y)
				h_idx += 1

	# 3. Ground & upright props
	var props_arr: Variant = port_scene.port_layout.get("props", [])
	if props_arr is Array and props_alb != null:
		var p_sz := props_alb.get_size()
		for pr in props_arr:
			var pw := float(round(float(pr["size"]) * float(TILE)))
			var ph := pw
			var px := float(round(float(pr["x"]) * float(TILE) - pw * 0.5 - float(cam_px_x)))
			var py := float(round(float(pr["y"]) * float(TILE) - ph * 0.95 - float(cam_px_y)))
			if px + pw <= -float(SHADOW_CULL_PAD) or px >= float(vw + SHADOW_CULL_PAD) or py + ph <= -float(SHADOW_CULL_PAD) or py >= float(vh + SHADOW_CULL_PAD):
				continue
			var uv: Array = pr["uvRect"]
			var src := Rect2(uv[0] * p_sz.x, uv[1] * p_sz.y, (uv[2] - uv[0]) * p_sz.x, (uv[3] - uv[1]) * p_sz.y)
			if bool(pr["ground"]):
				_acquire_item(_lit_pool, _lit_root, lit_idx).set_rect_draw(props_alb, Rect2(px, py, pw, ph), src, _mat_prop_ground, -3500)
				lit_idx += 1
			else:
				var sort_y := clampi(int(round(float(pr["y"]) * float(TILE) - float(cam_px_y))), -3000, 3000)
				_acquire_item(_lit_pool, _lit_root, lit_idx).set_rect_draw(props_alb, Rect2(px, py, pw, ph), src, _mat_prop_upright, sort_y)
				lit_idx += 1
				if use_shadow:
					_acquire_item(_height_pool, _height_root, h_idx).set_rect_draw(props_alb, Rect2(px + SHADOW_CULL_PAD, py + SHADOW_CULL_PAD, pw, ph), src, _hmat_prop, sort_y)
					h_idx += 1

	# 4. Door arrows
	if arrow_alb != null:
		var a_sz_tex := arrow_alb.get_size()
		var arrow_style := style_id % 7
		var u0 := float(arrow_style) / 7.0 + 0.002
		var u1 := float(arrow_style + 1) / 7.0 - 0.002
		var a_sz := float(round(float(TILE) * 0.86))
		var src := Rect2(u0 * a_sz_tex.x, 0.004 * a_sz_tex.y, (u1 - u0) * a_sz_tex.x, 0.992 * a_sz_tex.y)
		for k in range(12):
			var e := port_scene.entrance(k)
			var dx_t := e[0]
			var dy_t := e[1]
			if (dx_t == 0 and dy_t == 0) or dx_t >= P_MAP_W - 1 or dy_t >= P_MAP_W - 1:
				continue
			var bob := sin(_elapsed_sec * 4.5 + float(k) * 0.7) * 3.0
			var ax := float(round((float(dx_t) + 1.0) * float(TILE) - a_sz * 0.5 - float(cam_px_x)))
			var ay := float(round((float(dy_t) + 1.04) * float(TILE) + bob - float(cam_px_y)))
			if ax + a_sz <= 0.0 or ax >= float(vw) or ay + a_sz <= 0.0 or ay >= float(vh):
				continue
			var sort_y := clampi(int(round((float(dy_t) + 1.0) * float(TILE) - float(cam_px_y) + 2.0)), -3000, 3000)
			_acquire_item(_lit_pool, _lit_root, lit_idx).set_rect_draw(arrow_alb, Rect2(ax, ay, a_sz, a_sz), src, _mat_arrow, sort_y)
			lit_idx += 1
	counts[0] = lit_idx
	counts[1] = h_idx

func _emit_port_characters(vw: int, vh: int, cam_px_x: int, cam_px_y: int, hx_px: float, hy_px: float, dt_ms: float, step_dur: float, gap_reset: bool, mode_str: String, use_shadow: bool, chars_alb: Texture2D, counts: Array[int]) -> void:
	var lit_idx := counts[0]
	var h_idx := counts[1]
	# 5. Characters (NPCs + Hero + Extra)
	var chars_meta := art.sheet_meta("chars")
	if chars_alb != null and not chars_meta.is_empty():
		var ccols := maxi(1, int(chars_meta.get("cols", 8)))
		var crows := maxi(1, int(chars_meta.get("rows", 9)))
		var c_sz := chars_alb.get_size()
		var pad_u := 0.5 / maxf(1.0, c_sz.x)
		var pad_v := 0.5 / maxf(1.0, c_sz.y)
		var foot_shear_x := 0.42 if mode_str == "dusk" else (-0.34 if mode_str == "dawn" else -0.18)

		var sprites: Array[Dictionary] = []
		if not port_scene.night() and not port_scene.hide_npcs:
			for i in range(8):
				var n := port_scene.npc(i)
				var nx := int(n["x"])
				var ny := int(n["y"])
				var nd := int(n["d"])
				if nx == Uw2PortScene.PORT_NPC_HIDDEN or ny == Uw2PortScene.PORT_NPC_HIDDEN:
					_npc_tws[i] = {}
					continue
				var tw_cur: Dictionary = _npc_tws[i] if (_npc_tws[i] is Dictionary) else {}
				var n_tw := _step_grid_tween(tw_cur, nx, ny, dt_ms, step_dur * 1.15, gap_reset)
				_npc_tws[i] = n_tw
				var nv := _eval_tween(n_tw)
				var sx := float(round(nv.x * float(TILE))) - float(cam_px_x)
				var sy := float(round(nv.y * float(TILE))) - float(cam_px_y)
				if sx < -64.0 - float(SHADOW_CULL_PAD) or sx > float(vw + SHADOW_CULL_PAD) or sy < -64.0 - float(SHADOW_CULL_PAD) or sy > float(vh + SHADOW_CULL_PAD):
					continue
				var anim := 0
				if i >= 4:
					anim = port_scene.npc_frames[i - 4] if (i - 4 < port_scene.npc_frames.size()) else ((port_scene.toggle ^ i) & 1)
				else:
					anim = 1 if (((nx + ny) & 1) == 0) else 0
				var local_idx := (nd + 12) * 2 + anim if i >= 4 else ((i & 1) * 4 + nd + 4) * 2 + anim
				var global_idx := 48 + clampi(local_idx - 8, 0, 23)
				sprites.append({"idx": global_idx, "x": sx, "y": sy})
		else:
			for i in range(8):
				_npc_tws[i] = {}

		if not port_scene.hide_hero_sprite:
			var h_dir := port_scene.last_dir
			var h_phase := 1 if port_scene.phase != 0 else 0
			var disguised := Uw2WorldHelpers.is_miranda_ottoman_disguised(game_state)
			var hero_row := port_scene.override_hero_sprite_row if port_scene.override_hero_sprite_row >= 0 else (6 if disguised else int(game_state.get_global("hero", 0)))
			var h_idx_sp := hero_row * 8 + h_dir * 2 + h_phase
			sprites.append({"idx": h_idx_sp, "x": hx_px, "y": hy_px})

		for ex in port_scene.extra_cutscene_sprites:
			var ex_px := float(round(float(ex["wx"]) * float(TILE))) - float(cam_px_x)
			var ey_px := float(round(float(ex["wy"]) * float(TILE))) - float(cam_px_y)
			sprites.append({"idx": int(ex["spriteIdx"]), "x": ex_px, "y": ey_px})

		var cw := float(TILE * 2)
		var ch := float(TILE * 2)
		for sp in sprites:
			var s_idx := int(sp["idx"])
			var sx := float(sp["x"])
			var sy := float(sp["y"])
			var col := s_idx % ccols
			@warning_ignore("integer_division")
			var row := s_idx / ccols
			var u0 := float(col) / float(ccols) + pad_u
			var v0 := float(row) / float(crows) + pad_v
			var u1 := float(col + 1) / float(ccols) - pad_u
			var v1 := float(row + 1) / float(crows) - pad_v
			var src := Rect2(u0 * c_sz.x, v0 * c_sz.y, (u1 - u0) * c_sz.x, (v1 - v0) * c_sz.y)
			var sort_y := clampi(int(round(sy + ch)), -3000, 3000)

			# Foot shadow quad
			var foot_x := sx + cw * 0.5
			var foot_y := sy + ch - 3.0
			var sh_y_off := 0.24 * ch * 0.18
			var pts := PackedVector2Array([
				Vector2(foot_x - 0.5 * cw * 0.56 + foot_shear_x * cw, foot_y + sh_y_off),
				Vector2(foot_x + 0.5 * cw * 0.56 + foot_shear_x * cw, foot_y + sh_y_off),
				Vector2(foot_x + 0.5 * cw * 0.56, foot_y),
				Vector2(foot_x - 0.5 * cw * 0.56, foot_y),
			])
			var uvs := PackedVector2Array([
				Vector2(u0, v0),
				Vector2(u1, v0),
				Vector2(u1, v1),
				Vector2(u0, v1),
			])
			_acquire_item(_lit_pool, _lit_root, lit_idx).set_poly_draw(chars_alb, pts, uvs, _mat_foot, -3400)
			lit_idx += 1

			# Character sprite (yShift = -3.0)
			_acquire_item(_lit_pool, _lit_root, lit_idx).set_rect_draw(chars_alb, Rect2(sx, sy - 3.0, cw, ch), src, _mat_char, sort_y)
			lit_idx += 1
			if use_shadow:
				_acquire_item(_height_pool, _height_root, h_idx).set_rect_draw(chars_alb, Rect2(sx + SHADOW_CULL_PAD, sy - 3.0 + SHADOW_CULL_PAD, cw, ch), src, _hmat_char, sort_y)
				h_idx += 1
	counts[0] = lit_idx
	counts[1] = h_idx

func _apply_env(mat: ShaderMaterial, _direct_f: float, fade_f: float, vig_f: float, hero_uv: Vector2) -> void:
	mat.set_shader_parameter("uNightMix", _night_mix)
	mat.set_shader_parameter("uDawnMix", _dawn_mix)
	mat.set_shader_parameter("uDuskMix", _dusk_mix)
	mat.set_shader_parameter("uOvercastMix", _overcast_mix)
	mat.set_shader_parameter("uHeroUv", hero_uv)
	mat.set_shader_parameter("uFade", fade_f)
	mat.set_shader_parameter("uVignetteStrength", vig_f)

func _bind_set(mat: ShaderMaterial, alb: Texture2D, nrm: Texture2D, mat_tex: Texture2D) -> void:
	if alb != null:
		mat.set_shader_parameter("uAlbTex", alb)
	if nrm != null:
		mat.set_shader_parameter("uNrmTex", nrm)
	if mat_tex != null:
		mat.set_shader_parameter("uMatTex", mat_tex)

func _bind_height(mat: ShaderMaterial, alb: Texture2D, nrm: Texture2D) -> void:
	if alb != null:
		mat.set_shader_parameter("uAlbTex", alb)
	if nrm != null:
		mat.set_shader_parameter("uNrmTex", nrm)
