class_name Uw2StoryAdapter
extends RefCounted
## Story VM adapter reading/writing Uw2GameState

const ENV_COMMON := { "scope": "common", "portMax": Uw2WorldHelpers.TOTAL_PORTS, "addTime": false }
const ENV_HERO := { "scope": "hero", "portMax": Uw2WorldHelpers.NORMAL_PORTS, "addTime": true }

var st: Uw2GameState
var gaiden_assets: Uw2GaidenAssets
var base_colony: Array = []

var _goods_name: String = ""
var _colony: Dictionary = { "name": "", "description": "" }

func _init(p_state: Uw2GameState, p_gaiden: Uw2GaidenAssets = null, p_colony: Array = []) -> void:
	st = p_state
	gaiden_assets = p_gaiden
	base_colony = p_colony

func is_gaiden() -> bool:
	return st.campaign == "gaiden"

func progress(env: Dictionary) -> Dictionary:
	return st.runtime()["story"][str(env["scope"])]

func clear_event(env: Dictionary) -> void:
	Uw2StoryProgress.write_story_value(progress(env), "eventHandled", 0)

func get_chapter(env: Dictionary) -> Dictionary:
	var g := st.globals()
	if str(env["scope"]) == "hero":
		return { "chap": int(g.get("heroChap", 0)), "sec": int(g.get("heroSec", 0)) }
	return { "chap": int(g.get("commonChap", 0)), "sec": int(g.get("commonSec", 0)) }

func set_chapter(env: Dictionary, chap: int, sec: int) -> void:
	var g := st.globals()
	if str(env["scope"]) == "hero":
		g["heroChap"] = chap
		g["heroSec"] = sec
	else:
		g["commonChap"] = chap
		g["commonSec"] = sec

func select(table: String, index: int, field: String) -> Dictionary:
	if table == "globals" or table == "party":
		index = 0
	if table == "heroShip":
		if index < 10:
			field = "ships[%d].%s" % [index, field]
			index = int(st.hero_person().get("fleet", 0))
			table = "fleets"
		else:
			table = "dockSlots"
			index -= 10
	if table == "goodsText":
		_read_goods_name(index)
		index = 0
	if table == "colonyText":
		_read_colony(index)
		index = 0
	return Uw2StoryFields.story_reference(table, index, field)

func _row(ref: Dictionary) -> Variant:
	var table := str(ref["table"])
	if table == "globals":
		return st.globals()
	if table == "party":
		return st.party()
	var arr: Variant = st.tables().get(table, null)
	if arr is Array:
		var idx := int(ref["index"])
		if idx >= 0 and idx < arr.size():
			return arr[idx]
	return null

func _resolve_cell(ref: Dictionary) -> Dictionary:
	var cur: Variant = _row(ref)
	if cur == null:
		return {}
	var rx := RegEx.new()
	rx.compile("\\w+")
	var tokens := []
	for m in rx.search_all(str(ref["field"])):
		tokens.append(m.get_string(0))
	for i in range(tokens.size() - 1):
		var tok: String = tokens[i]
		if cur is Dictionary and cur.has(tok):
			cur = cur[tok]
		elif cur is Array and tok.is_valid_int():
			var idx := int(tok)
			if idx >= 0 and idx < cur.size():
				cur = cur[idx]
			else:
				return {}
		else:
			return {}
	var leaf_tok: String = tokens[tokens.size() - 1]
	return { "container": cur, "key": int(leaf_tok) if (cur is Array and leaf_tok.is_valid_int()) else leaf_tok }

func read_property(ref: Dictionary) -> int:
	var table := str(ref["table"])
	if table == "gaidenNames":
		var part := 1 if str(ref["field"]) == "familyNameIdx" else 0
		var indices: Array = st.runtime()["gaiden"]["personNameIndices"]
		var pos := int(ref["index"]) * 2 + part
		return int(indices[pos]) if pos >= 0 and pos < indices.size() else 0
	var leaf: Variant = Uw2StoryFields.story_field(table, str(ref["field"]))
	var is_id := str(leaf) == "id"
	var max_v := Uw2StoryFields.STORY_NONE if is_id else int(leaf)
	var cell := _resolve_cell(ref)
	if cell.is_empty():
		return 0
	var cont: Variant = cell["container"]
	var key: Variant = cell["key"]
	var v: Variant = cont[key] if cont is Dictionary or cont is Array else 0
	if is_id and v == null:
		return Uw2StoryFields.STORY_NONE
	return int(v) & max_v

func write_property(ref: Dictionary, value: int) -> void:
	var table := str(ref["table"])
	if table == "gaidenNames":
		var family := str(ref["field"]) == "familyNameIdx"
		var part := 1 if family else 0
		var idx := int(ref["index"])
		st.runtime()["gaiden"]["personNameIndices"][idx * 2 + part] = value
		var person := st.person(idx)
		if not person.is_empty() and gaiden_assets != null:
			var names: Array = gaiden_assets.script_names.get("persons", [])
			if value >= 0 and value < names.size() and names[value] is Dictionary:
				var entry: Dictionary = names[value]
				person["familyName" if family else "givenName"] = str(entry.get("family" if family else "given", ""))
			else:
				person["familyName" if family else "givenName"] = ""
		return
	var leaf: Variant = Uw2StoryFields.story_field(table, str(ref["field"]))
	var is_id := str(leaf) == "id"
	var max_v := Uw2StoryFields.STORY_NONE if is_id else int(leaf)
	var cell := _resolve_cell(ref)
	if cell.is_empty():
		return
	var cont: Variant = cell["container"]
	var key: Variant = cell["key"]
	var v := value & max_v
	cont[key] = null if (is_id and v == Uw2StoryFields.STORY_NONE) else v

func read_goods_name_reference(ref: Dictionary) -> Dictionary:
	_read_goods_name(int(ref["index"]))
	return Uw2StoryFields.story_reference("goodsText", 0, "name")

func read_string(ref: Dictionary) -> String:
	var table := str(ref["table"])
	var field := str(ref["field"])
	if table == "goodsText":
		return _goods_name
	if table == "colonyText":
		return str(_colony.get("description" if field == "description" else "name", ""))
	var cell := _resolve_cell(ref)
	if cell.is_empty():
		return ""
	var cont: Variant = cell["container"]
	var key: Variant = cell["key"]
	return str(cont[key] if cont[key] != null else "").strip_edges()

func write_string(ref: Dictionary, text_val: String) -> void:
	var cell := _resolve_cell(ref)
	if cell.is_empty():
		return
	var cont: Variant = cell["container"]
	var key: Variant = cell["key"]
	cont[key] = text_val

func _read_goods_name(i: int) -> void:
	if is_gaiden() and gaiden_assets != null:
		var g_goods: Array = gaiden_assets.script_names.get("goods", [])
		_goods_name = str(g_goods[i]) if i >= 0 and i < g_goods.size() else ""
	else:
		_goods_name = Uw2NameCatalog.GOODS[i] if i >= 0 and i < Uw2NameCatalog.GOODS.size() else ""

func _read_colony(i: int) -> void:
	if is_gaiden() and gaiden_assets != null and not gaiden_assets.colony.is_empty():
		var arr := gaiden_assets.colony
		if i >= 0 and i < arr.size() and arr[i] is Dictionary:
			var e: Dictionary = arr[i]
			_colony = { "name": Uw2TextUtil.single_line(e.get("name", "")), "description": Uw2TextUtil.single_line(e.get("description", "")) }
		else:
			_colony = { "name": "", "description": "" }
		return
	if not base_colony.is_empty():
		if i >= 0 and i < base_colony.size() and base_colony[i] is Dictionary:
			var e2: Dictionary = base_colony[i]
			_colony = { "name": Uw2TextUtil.single_line(e2.get("name", "")), "description": Uw2TextUtil.single_line(e2.get("description", "")) }
		else:
			_colony = { "name": "", "description": "" }
		return
	var ent := Uw2ColonyAssets.colony_entry(st, gaiden_assets, i)
	_colony = { "name": Uw2TextUtil.single_line(ent.get("name", "")), "description": Uw2TextUtil.single_line(ent.get("description", "")) }
