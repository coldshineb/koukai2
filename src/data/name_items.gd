class_name Uw2NameItems
extends RefCounted
## Script name tables and Gaiden script name expansion

static func cannon_items(is_gaiden: bool = false) -> Array:
	return Uw2NameCatalog.GAIDEN_CANNONS if is_gaiden else Uw2NameCatalog.CANNONS

static func crew_role_items() -> Array:
	var out := [""]
	out.append_array(Uw2NameCatalog.CREW_ROLES)
	return out

static func figurehead_items() -> Array:
	var out := [""]
	out.append_array(Uw2NameCatalog.FIGUREHEADS)
	return out

static func hull_material_items() -> Array:
	var out := []
	out.append_array(Uw2NameCatalog.HULL_MATERIALS)
	out.append_array(figurehead_items())
	return out

static func item_category_items() -> Array:
	var out := ["剑"]
	out.append_array(Uw2NameCatalog.ITEM_CATEGORIES)
	return out

static func disc_category_items() -> Array:
	return Uw2NameCatalog.DISCOVERY_CATEGORIES

static func stat_items() -> Array:
	return Uw2NameCatalog.STATS

static func expand_gaiden_script_names(source: Dictionary) -> Dictionary:
	assert(source.get("format", "") == "gaiden-script-names-v2", "外传剧本名称格式错误")
	var goods := Uw2NameCatalog.GOODS.duplicate()
	var seen := {}
	for entry in source.get("goodsOverrides", []):
		if not (entry is Dictionary):
			continue
		var gid := int(entry.get("goodsId", -1))
		assert(gid >= 0 and gid < goods.size() and not seen.has(gid), "外传商品编号无效")
		seen[gid] = true
		goods[gid] = str(entry.get("name", ""))
	return { "persons": source.get("persons", []), "goods": goods }
