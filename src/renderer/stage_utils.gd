class_name Uw2StageUtils
extends RefCounted
## Shared SubViewport and ShaderMaterial factory helpers for 2D render stages.

static func make_mat(shader_path: String) -> ShaderMaterial:
	var mat := ShaderMaterial.new()
	mat.shader = load(shader_path) as Shader
	return mat

static func make_vp(sz: Vector2i, bg_transparent: bool = false) -> SubViewport:
	var vp := SubViewport.new()
	vp.size = sz
	vp.transparent_bg = bg_transparent
	vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
	vp.render_target_clear_mode = SubViewport.CLEAR_MODE_ALWAYS
	vp.disable_3d = true
	return vp
