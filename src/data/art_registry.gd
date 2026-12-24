class_name Uw2ArtRegistry
extends RefCounted
## Art manifest & campaign overlay resolver

var base_url: String = "res://assets/art"
var manifest: Dictionary = {}
var overlay_manifest: Dictionary = {}
var overlay_base_url: String = ""
var _tex_cache: Dictionary = {}

func _init(assets_base: String = "res://assets") -> void:
	base_url = assets_base.rstrip("/") + "/art"

func load_manifest() -> bool:
	var data: Variant = Uw2Assets.load_json(base_url + "/manifest.json")
	if data is Dictionary:
		manifest = data
		return true
	return false

func set_campaign_overlay(ov_manifest: Dictionary, sub_dir: String = "") -> void:
	overlay_manifest = ov_manifest
	if not ov_manifest.is_empty() and not sub_dir.is_empty():
		overlay_base_url = base_url + "/" + sub_dir.trim_prefix("/").trim_suffix("/")
	else:
		overlay_base_url = base_url

func clear_overlay() -> void:
	overlay_manifest = {}
	overlay_base_url = ""

func has_overlay() -> bool:
	return not overlay_manifest.is_empty()

func _resolve(entry: Variant, use_overlay: bool = false) -> String:
	if not (entry is Dictionary):
		return ""
	var p := str(entry.get("path", ""))
	if p.is_empty():
		return ""
	var root := overlay_base_url if (use_overlay and not overlay_base_url.is_empty()) else base_url
	return root + "/" + p

func portrait_url(face_id: int) -> String:
	var k := str(face_id)
	var ov_portraits: Variant = overlay_manifest.get("portraits", null)
	if ov_portraits is Dictionary and ov_portraits.has(k):
		return _resolve(ov_portraits[k], true)
	var portraits: Variant = manifest.get("portraits", null)
	if portraits is Dictionary and portraits.has(k):
		return _resolve(portraits[k], false)
	return ""

func gaiden_portrait_url(face_id: int) -> String:
	return "%s/gaiden/portraits/portrait_%03d.png" % [base_url, face_id]

func item_icon_offset() -> int:
	if overlay_manifest.has("itemIconOffset"):
		return int(overlay_manifest["itemIconOffset"])
	if has_overlay():
		return 0x68
	if manifest.has("itemIconOffset"):
		return int(manifest["itemIconOffset"])
	return 0x55

func discovery_url(id: int) -> String:
	var k := str(id)
	var ov: Variant = overlay_manifest.get("discoveries", null)
	if ov is Dictionary and ov.has(k):
		return _resolve(ov[k], true)
	var base: Variant = manifest.get("discoveries", null)
	if base is Dictionary and base.has(k):
		return _resolve(base[k], false)
	return ""

func item_url(icon_id: int) -> String:
	var idx := icon_id + item_icon_offset()
	if idx < 0 or idx > 0xFF:
		return ""
	return discovery_url(idx)

func building_url(id: int) -> String:
	var k := str(id)
	var ov_blds: Variant = overlay_manifest.get("buildings", null)
	var base_blds: Variant = manifest.get("buildings", null)
	var has_ov: bool = ov_blds is Dictionary and ov_blds.has(k)
	var has_base: bool = base_blds is Dictionary and base_blds.has(k)
	if not has_ov and not has_base:
		return ""
	if id >= 0 and id <= 15:
		return "%s/interiors/building_%02d.png" % [base_url, id]
	if has_ov:
		return _resolve(ov_blds[k], true)
	return _resolve(base_blds[k], false)

func ship_url(type_id: int) -> String:
	var k := str(type_id)
	var ov: Variant = overlay_manifest.get("ships", null)
	if ov is Dictionary and ov.has(k):
		return _resolve(ov[k], true)
	var base: Variant = manifest.get("ships", null)
	if base is Dictionary and base.has(k):
		return _resolve(base[k], false)
	return ""

func figurehead_url(id: int) -> String:
	var k := str(id)
	var ov: Variant = overlay_manifest.get("figureheads", null)
	if ov is Dictionary and ov.has(k):
		return _resolve(ov[k], true)
	var base: Variant = manifest.get("figureheads", null)
	if base is Dictionary and base.has(k):
		return _resolve(base[k], false)
	return ""

func background_url(name: String) -> String:
	var ov: Variant = overlay_manifest.get("backgrounds", null)
	if ov is Dictionary and ov.has(name):
		return _resolve(ov[name], true)
	var key := "duel_sea" if name == "duel_bg" else name
	var base: Variant = manifest.get("backgrounds", null)
	if base is Dictionary and base.has(key):
		return _resolve(base[key], false)
	return ""

func event_url(hero_no: int, pic_id: int) -> String:
	var ov_events: Variant = overlay_manifest.get("events", null)
	if ov_events is Dictionary:
		var gaiden_list: Variant = ov_events.get("gaiden", null)
		if gaiden_list is Array and pic_id >= 0 and pic_id < gaiden_list.size():
			var u := _resolve(gaiden_list[pic_id], true)
			if not u.is_empty():
				return u
	var events: Variant = manifest.get("events", null)
	if events is Dictionary:
		var arr: Variant = events.get("event%d" % hero_no, null)
		if arr is Array and pic_id >= 0 and pic_id < arr.size():
			return _resolve(arr[pic_id], false)
	return ""

func graph_url(file_name: String, index: int) -> String:
	var key := file_name.to_upper()
	var graph: Variant = manifest.get("graph", null)
	if graph is Dictionary:
		var tbl: Variant = graph.get(key, null)
		var pic: Variant = null
		if tbl is Dictionary:
			pic = tbl.get(str(index), null)
		elif tbl is Array and index >= 0 and index < (tbl as Array).size():
			pic = (tbl as Array)[index]
		if pic is Dictionary:
			var pd: Dictionary = pic
			if pd.has("buildingId"):
				return building_url(int(pd["buildingId"]))
			if pd.has("shipTypeId"):
				return ship_url(int(pd["shipTypeId"]))
			if pd.has("backgroundKey"):
				return background_url(str(pd["backgroundKey"]))
			return _resolve(pd, false)
	if key.begins_with("EVENT") and key.ends_with(".DAT"):
		var ov_events: Variant = overlay_manifest.get("events", null)
		if ov_events is Dictionary:
			var gd_list: Variant = ov_events.get("gaiden", null)
			if gd_list is Array and index >= 0 and index < (gd_list as Array).size():
				var u := _resolve((gd_list as Array)[index], true)
				if not u.is_empty():
					return u
		var mid := key.substr(5, key.length() - 9)
		if mid.length() == 1 and mid.is_valid_int():
			return event_url(int(mid), index)
	return ""

func sheet_meta(sheet_name: String) -> Dictionary:
	var ov_sheets: Variant = overlay_manifest.get("sheets", null)
	if ov_sheets is Dictionary and ov_sheets.has(sheet_name):
		var d: Variant = ov_sheets[sheet_name]
		if d is Dictionary:
			var copy: Dictionary = d.duplicate()
			copy["_overlay"] = true
			return copy
	var sheets: Variant = manifest.get("sheets", null)
	if sheets is Dictionary and sheets.has(sheet_name):
		var d: Variant = sheets[sheet_name]
		if d is Dictionary:
			return d
	return {}

func sheet_url(sheet_name: String) -> String:
	var meta := sheet_meta(sheet_name)
	if meta.is_empty():
		return ""
	return _resolve(meta, bool(meta.get("_overlay", false)))

func sheet_normal_url(sheet_name: String) -> String:
	var meta := sheet_meta(sheet_name)
	if meta.is_empty():
		return ""
	if sheet_name == "chars" and bool(meta.get("_overlay", false)) and not overlay_base_url.is_empty():
		return "%s/sheets/chars_nrm.png" % overlay_base_url
	if sheet_name in ["chars", "seachip", "sea_ships"]:
		return "%s/sheets/%s_nrm.png" % [base_url, sheet_name]
	return ""

func sheet_mat_url(sheet_name: String) -> String:
	if sheet_meta(sheet_name).is_empty():
		return ""
	if sheet_name == "seachip":
		return "%s/sheets/%s_mat.png" % [base_url, sheet_name]
	return ""

func building_atlas_url(style: int) -> String:
	return "%s/buildings/bld_style_%d.png" % [base_url, style]

func building_atlas_normal_url(style: int) -> String:
	return "%s/buildings/bld_style_%d_nrm.png" % [base_url, style]

func building_atlas_mat_url(style: int) -> String:
	return "%s/buildings/bld_style_%d_mat.png" % [base_url, style]

func ground_atlas_url() -> String:
	return "%s/buildings/ground_atlas.png" % base_url

func ground_normal_url() -> String:
	return "%s/buildings/ground_atlas_nrm.png" % base_url

func door_arrows_url() -> String:
	return "%s/buildings/door_arrows.png" % base_url

func door_arrows_normal_url() -> String:
	return "%s/buildings/door_arrows_nrm.png" % base_url

func port_props_url() -> String:
	return "%s/buildings/port_props.png" % base_url

func port_props_normal_url() -> String:
	return "%s/buildings/port_props_nrm.png" % base_url

func kao_part_sheet(part_key: String) -> Dictionary:
	var kp: Variant = manifest.get("kaoParts", null)
	if kp is Dictionary and kp.has(part_key):
		var d: Variant = kp[part_key]
		if d is Dictionary:
			return d
	return {}

func get_texture(res_path: String) -> Texture2D:
	if res_path.is_empty():
		return null
	if _tex_cache.has(res_path):
		return _tex_cache[res_path]
	var tex := Uw2Assets.load_texture(res_path)
	if tex != null:
		_tex_cache[res_path] = tex
	return tex

func evict_path(res_path: String) -> void:
	if not res_path.is_empty():
		_tex_cache.erase(res_path)

func evict_prefix(prefix: String) -> void:
	if prefix.is_empty():
		return
	var to_drop: Array[String] = []
	for k in _tex_cache.keys():
		if str(k).begins_with(prefix):
			to_drop.append(str(k))
	for k in to_drop:
		_tex_cache.erase(k)

func get_composed_portrait_texture(style_in: int, parts: int) -> Texture2D:
	var s := clampi(style_in, 0, 6)
	var key := "composed:%d_%d" % [s, parts]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var meta_a := kao_part_sheet("a")
	if meta_a.is_empty():
		return null
	var tex_a := get_texture("%s/%s" % [base_url, str(meta_a.get("path", ""))])
	var ref_w := int(meta_a.get("w", 512))
	var scale := 1
	if tex_a != null and ref_w > 0:
		scale = clampi(int(round(float(tex_a.get_width()) / float(ref_w))), 1, 4)
	var cw := 64 * scale
	var ch := 80 * scale
	var canvas := Image.create(cw, ch, false, Image.FORMAT_RGBA8)
	canvas.fill(Color("#141c2b"))
	var layers := [
		["a", parts & 7, 0],
		["b", (parts >> 3) & 7, 33],
		["c", (parts >> 8) & 7, 21],
		["d", (parts >> 6) & 3, 29],
		["e", (parts >> 11) & 7, 45],
	]
	for layer in layers:
		var k: String = layer[0]
		var idx: int = layer[1]
		var y_off: int = layer[2]
		var meta := kao_part_sheet(k)
		if meta.is_empty():
			continue
		var tex := get_texture("%s/%s" % [base_url, str(meta.get("path", ""))])
		if tex == null:
			continue
		var src_img := tex.get_image()
		if src_img == null:
			continue
		if src_img.is_compressed():
			src_img.decompress()
		if src_img.get_format() != Image.FORMAT_RGBA8:
			src_img.convert(Image.FORMAT_RGBA8)
		var mw := maxi(1, int(meta.get("w", tex.get_width())))
		var mh := maxi(1, int(meta.get("h", tex.get_height())))
		var tw := int(meta.get("tileW", 64))
		var th := int(meta.get("tileH", 80))
		var sx := float(src_img.get_width()) / float(mw)
		var sy := float(src_img.get_height()) / float(mh)
		var src_rect := Rect2i(
			int(round(float(idx * tw) * sx)),
			int(round(float(s * th) * sy)),
			int(round(float(tw) * sx)),
			int(round(float(th) * sy))
		)
		var patch := src_img.get_region(src_rect)
		if patch.get_width() != tw * scale or patch.get_height() != th * scale:
			patch.resize(tw * scale, th * scale, Image.INTERPOLATE_BILINEAR if scale > 1 else Image.INTERPOLATE_NEAREST)
		canvas.blend_rect(patch, Rect2i(0, 0, tw * scale, th * scale), Vector2i(0, y_off * scale))
	var out_tex := ImageTexture.create_from_image(canvas)
	_tex_cache[key] = out_tex
	return out_tex

func get_person_portrait_texture(rec: Dictionary, is_gaiden: bool = false, person_id: int = -1) -> Texture2D:
	if rec.is_empty():
		return null
	var parts := int(rec.get("portrait", 0))
	if (parts & 49152) == 0:
		var face_id := parts
		if is_gaiden and face_id == 0:
			if person_id == 0:
				face_id = 130
			elif person_id == 1:
				face_id = 131
			elif not bool(rec.get("hasName", true)):
				return null
		return get_texture(portrait_url(face_id))
	return get_composed_portrait_texture(int(rec.get("face", 0)) & 15, parts)
