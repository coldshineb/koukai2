class_name Uw2StoryFields
extends RefCounted
## Story VM readable/writable world field schema

const STORY_NONE := 255
const TEXT := "text"
const ID := "id"

static func _list(length: int, shape: Variant) -> Dictionary:
	return { "_is_list": true, "length": length, "of": shape }

static func _ship_slot() -> Dictionary:
	return { "crew": 65535, "durability": 255, "maxDurability": 255, "turn": 255, "propulsion": 255, "guns": 255, "ship": 255, "flags": 255 }

static var STORY_FIELDS: Dictionary = {
	"countries": { "power": 65535, "rival": 255, "policy": 255, "keyPort": 255, "aidMoneyK": 255, "aidExtra": 255, "aidShipType": 255, "aidShipCount": 255, "aggressiveness": 255, "capitalPort": 255,
		"relations": _list(7, 255), "treaties": _list(7, 255), "capturedPorts": _list(7, ID) },
	"heroData": { "tradeFame": 65535, "pirateFame": 65535, "adventureFame": 65535, "countryStanding": _list(7, 255), "rank": 255 },
	"persons": { "givenName": TEXT, "familyName": TEXT, "portrait": 65535, "stats": _list(8, 255), "navLevel": 255, "battleLevel": 255, "navExp": 65535, "battleExp": 65535,
		"age": 255, "loyalty": 255, "fleet": 255, "stayPort": ID, "role": 255, "flags": 255, "skills": 255, "face": 255 },
	"nobles": { "name": TEXT, "kind": 255, "portrait": 65535, "flags": 255, "port": 255 },
	"barmaids": { "name": TEXT, "age": 255, "port": 255, "affection": 255, "quest": ID, "questDays": ID, "flags": 255 },
	"fleets": { "x": 65535, "y": 65535, "destX": 65535, "destY": 65535, "midX": 65535, "midY": 65535, "routeFlags": 65535, "routeErr": 65535, "routePts": _list(4, 65535),
		"subX": 255, "subY": 255, "dir": 255, "mission": 255, "target": 255, "officers": _list(4, ID), "cargoGood": ID, "cargoAmt": 65535, "funds": 65535,
		"homePort": 255, "stayDays": 255, "strength": 255, "flags": 255, "admiral": ID, "ships": _list(10, _ship_slot()) },
	"crewSlots": { "water": 65535, "food": 65535, "material": 65535, "ammo": 65535, "navRatio": 255, "lookRatio": 255, "loadTotal": 65535,
		"cargoAmts": _list(5, 65535), "cargoGoods": _list(5, ID), "captain": 255, "morale": 255, "figurehead": 255 },
	"dockSlots": _ship_slot(),
	"ships": { "name": TEXT, "type": ID, "flags": 255, "maxGuns": 255, "maxCrew": 65535, "maxCargo": 65535 },
	"shipTypes": { "shipClass": 255, "durability": 255, "turn": 255, "propulsion": 255, "maxCrewDiv10": 255, "minCrew": 255, "capacity": 65535, "maxGuns": 255, "buildLevel": 255, "price": 65535 },
	"ports": { "x": 65535, "y": 65535, "name": TEXT, "region": 255 },
	"portEconomy": { "commerce": 65535, "commerceInvest": 65535, "industry": 65535, "industryInvest": 65535, "influence": _list(6, 255), "prices": _list(10, 255),
		"specialtyBase": 65535, "specialtyGood": ID, "specialtyLevel": 255, "regionGroup": 255, "shopItems": _list(4, ID), "priceRegion": 255, "shipRegion": 255, "buildDays": ID, "liquor": 255 },
	"regionPrices": { "sellBase": _list(46, 65535), "buyBase": _list(9, 65535), "buyGoods": _list(9, ID), "buyLevels": _list(9, 255) },
	"discoveries": { "x": 65535, "y": 65535, "item": 255, "importance": 255, "flags": 255 },
	"items": { "name": TEXT, "icon": 255, "priceDiv100": 65535, "power": 255, "kindFlags": 255 },
	"globals": { "bankQuotient": 65535, "bankRem": 255, "hero": 255 },
	"party": { "daysAtSea": 255, "waterRation": 255, "foodRation": 255, "crewIds": _list(30, ID), "salaryUnits": _list(30, 255), "inventory": _list(20, ID) },
	"gaidenNames": { "givenNameIdx": 255, "familyNameIdx": 255 },
	"goodsPointer": { "name": TEXT },
	"goodsText": { "name": TEXT },
	"colonyText": { "name": TEXT, "description": TEXT },
}

const END_POSITIONS := { "party": ["inventory[20]", "crewIds[30]"] }

static func story_field(table: String, path: String) -> Variant:
	if not STORY_FIELDS.has(table):
		return null
	var rx := RegEx.new()
	rx.compile("\\w+")
	var shape: Variant = STORY_FIELDS[table]
	for m in rx.search_all(path):
		var token := m.get_string(0)
		if not (shape is Dictionary):
			return null
		if shape.get("_is_list", false):
			if not token.is_valid_int():
				return null
			var idx := int(token)
			if idx < 0 or idx >= int(shape["length"]):
				return null
			shape = shape["of"]
		else:
			if token.is_valid_int() or not shape.has(token):
				return null
			shape = shape[token]
	if shape is Dictionary:
		return null
	return shape

static func is_story_reference(v: Variant) -> bool:
	if not (v is Dictionary):
		return false
	if v.get("kind", "") != "story-reference":
		return false
	var idx: Variant = v.get("index", -1)
	if not (idx is int or idx is float) or int(idx) < 0:
		return false
	var table := str(v.get("table", ""))
	var field := str(v.get("field", ""))
	if story_field(table, field) != null:
		return true
	return int(idx) == 0 and END_POSITIONS.has(table) and field in END_POSITIONS[table]

static func story_reference(table: String, index: int, field: String) -> Dictionary:
	var r := { "kind": "story-reference", "table": table, "index": index, "field": field }
	assert(is_story_reference(r), "Invalid story field: %s.%d.%s" % [table, index, field])
	return r
