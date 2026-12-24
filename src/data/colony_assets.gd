class_name Uw2ColonyAssets
extends RefCounted
## Cached loader for colony discoveries, item descriptions, and tutorial JSON.

static var _uw2_colony: Array = []
static var _uw2_item_mes: Array = []
static var _tutorial: Dictionary = {}

static func _ensure_uw2() -> void:
	if _uw2_colony.is_empty():
		var col: Variant = Uw2Assets.load_json("res://assets/text/colony.json")
		if col is Array:
			_uw2_colony = col
	if _uw2_item_mes.is_empty():
		var imes: Variant = Uw2Assets.load_json("res://assets/text/item_mes.json")
		if imes is Array:
			_uw2_item_mes = imes

static func colony_entry(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets, n: int) -> Dictionary:
	_ensure_uw2()
	var arr: Array = gaiden_assets.colony if (st.is_gaiden and gaiden_assets != null and not gaiden_assets.colony.is_empty()) else _uw2_colony
	if n >= 0 and n < arr.size() and arr[n] is Dictionary:
		var e: Dictionary = arr[n]
		return {
			"name": Uw2TextUtil.single_line(str(e.get("name", ""))),
			"icon": int(e.get("icon", 0)),
			"description": Uw2TextUtil.single_line(str(e.get("description", ""))),
		}
	return {"name": "", "icon": 0, "description": ""}

static func item_description(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets, item_id: int) -> String:
	_ensure_uw2()
	var arr: Array = gaiden_assets.item_mes if (st.is_gaiden and gaiden_assets != null and not gaiden_assets.item_mes.is_empty()) else _uw2_item_mes
	if item_id >= 0 and item_id < arr.size() and arr[item_id] != null:
		return str(arr[item_id])
	return ""

static func tutorial_data() -> Dictionary:
	if _tutorial.is_empty():
		var d: Variant = Uw2Assets.load_json("res://assets/tutorial.json")
		if d is Dictionary:
			_tutorial = d
	return _tutorial
