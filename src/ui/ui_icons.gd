class_name Uw2UiIcons
extends RefCounted
## Centralized UI art asset loader & commodity/nation/resource icon resolver.
## Ported from the gilded parchment UI visual upgrade (assets/art/ui/*.png).

const UI_ART_DIR := "assets/art/ui/"
const CORNER_FILES := [
	"corner_tl.png",
	"corner_tr.png",
	"corner_bl.png",
	"corner_br.png",
]
const RES_FILES := {
	"water": "res_water.png",
	"food": "res_food.png",
	"lumber": "res_lumber.png",
	"ammo": "res_ammo.png",
	"ingot": "res_ingot.png",
	"coin": "res_coin.png",
	"scale": "res_scale.png",
	"swords": "res_swords.png",
	"spyglass": "res_spyglass.png",
}

const BLD_FILES := {
	"bld_0": "bld_0.png",
	"bld_1": "bld_1.png",
	"bld_2": "bld_2.png",
	"bld_3": "bld_3.png",
	"bld_4": "bld_4.png",
	"bld_5": "bld_5.png",
	"bld_6": "bld_6.png",
	"bld_7": "bld_7.png",
	"bld_8": "bld_8.png",
	"bld_9": "bld_9.png",
	"bld_10": "bld_10.png",
	"bld_11": "bld_11.png",
	"bld_10_mosque": "bld_10_mosque.png",
	"bld_7_pirate": "bld_7_pirate.png",
	"bld_7_berti": "bld_7_berti.png",
}

const UI_FILES := {
	"info": "ui_info.png",
	"manage": "ui_manage.png",
	"belongings": "ui_belongings.png",
	"map": "ui_map.png",
	"survey": "ui_survey.png",
	"settings": "ui_settings.png",
	"sword": "ui_sword.png",
	"shield": "ui_shield.png",
	"crossed_swords": "ui_crossed_swords.png",
	"dawn": "ui_dawn.png",
	"sun": "ui_sun.png",
	"dusk": "ui_dusk.png",
	"moon": "ui_moon.png",
}

const GOOD_ICON_COUNT := 46

static var _tex_cache: Dictionary = {}

static func clear_static_caches() -> void:
	_tex_cache.clear()

static func _load_ui_tex(filename: String) -> Texture2D:
	if filename.is_empty():
		return null
	if _tex_cache.has(filename):
		return _tex_cache[filename] as Texture2D
	var tex: Texture2D = Uw2Assets.load_texture(UI_ART_DIR + filename)
	if tex == null:
		var res_path := "res://" + UI_ART_DIR + filename
		if ResourceLoader.exists(res_path):
			var loaded := ResourceLoader.load(res_path)
			if loaded is Texture2D:
				tex = loaded as Texture2D
	_tex_cache[filename] = tex
	return tex

static func parchment_bg() -> Texture2D:
	return _load_ui_tex("parchment_bg.png")

static func corner_tex(idx: int) -> Texture2D:
	if idx < 0 or idx >= CORNER_FILES.size():
		return null
	return _load_ui_tex(CORNER_FILES[idx])

static func title_compass() -> Texture2D:
	return _load_ui_tex("title_compass.png")

static func compass_rose() -> Texture2D:
	return _load_ui_tex("compass_rose.png")

static func helm_thumb() -> Texture2D:
	return _load_ui_tex("helm_thumb.png")

static func nation_crest(nation_id: int) -> Texture2D:
	if nation_id < 0 or nation_id > 5:
		return null
	return _load_ui_tex("crest_%d.png" % nation_id)

static func res_icon(key: String) -> Texture2D:
	var fn: String = RES_FILES.get(key, "")
	if fn.is_empty():
		return null
	return _load_ui_tex(fn)

static func bld_icon(key: String) -> Texture2D:
	var fn: String = BLD_FILES.get(key, "")
	if fn.is_empty():
		return null
	return _load_ui_tex(fn)

static func ui_icon(key: String) -> Texture2D:
	var fn: String = UI_FILES.get(key, "")
	if fn.is_empty():
		return null
	return _load_ui_tex(fn)

static func commodity_icon_index(code: int, _good_name: String = "") -> int:
	if code >= 0 and code < GOOD_ICON_COUNT:
		return code
	return absi(code) % GOOD_ICON_COUNT

static func commodity_icon(code: int, good_name: String = "") -> Texture2D:
	var idx := commodity_icon_index(code, good_name)
	return _load_ui_tex("good_%02d.png" % idx)

static func make_icon(tex: Texture2D, sz: int = 16) -> TextureRect:
	var tr := TextureRect.new()
	tr.texture = tex
	tr.custom_minimum_size = Vector2(sz, sz)
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	tr.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	tr.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return tr
