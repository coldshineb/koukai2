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

static var _tex_cache: Dictionary = {}
static var _good_regexes: Array[RegEx] = []

static func clear_static_caches() -> void:
	_tex_cache.clear()
	_good_regexes.clear()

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

static func _ensure_good_regexes() -> void:
	if not _good_regexes.is_empty():
		return
	var patterns := [
		"乳|奶酪|黄油|橄榄油|蜂蜜|砂糖",
		"谷|麦|米|面|豆",
		"盐",
		"棉|麻|苎",
		"毛|呢",
		"矿|铜|铁|锡|铅|水银",
		"染|靛|茜|红花",
		"木|檀|杉|松",
		"毯|挂毯",
		"酒|茶|咖啡|可可",
		"香|胡椒|肉桂|丁香|豆蔻|姜",
		"丝|绸|锦|天鹅绒|蕾丝",
		"金|银|白金|首饰|工艺",
		"瓷|陶|玻璃|器皿",
		"枪|炮|剑|刀|甲|武器",
		"珠|宝|玉|珊瑚|琥珀|象牙|龟甲|钻",
	]
	for pat in patterns:
		var rx := RegEx.new()
		rx.compile(pat)
		_good_regexes.append(rx)

static func commodity_icon_index(code: int, good_name: String = "") -> int:
	if not good_name.is_empty():
		_ensure_good_regexes()
		for i in range(_good_regexes.size()):
			if _good_regexes[i].search(good_name) != null:
				return i
	return absi(code) % 16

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
