class_name Uw2PortRules
extends RefCounted
## Port/shipyard/fleet static constants,,.

const LIQUOR_PRICES := [3, 4, 5, 6, 3, 3, 2, 2, 1, 1, 3, 2, 3, 2]
const CANNON_PRICES := [0, 360, 80, 40, 250, 40, 5, 600]
const CANNON_WEIGHTS := [0, 20, 13, 10, 15, 11, 4, 15]
const GAIDEN_CANNON_PRICES := [0, 360, 80, 40, 250, 40, 5, 600, 800]
const GAIDEN_CANNON_WEIGHTS := [0, 20, 13, 10, 15, 11, 4, 20, 15]

static func cannon_prices(is_gaiden: bool = false) -> Array:
	return GAIDEN_CANNON_PRICES if is_gaiden else CANNON_PRICES

static func cannon_weights(is_gaiden: bool = false) -> Array:
	return GAIDEN_CANNON_WEIGHTS if is_gaiden else CANNON_WEIGHTS

static func cannon_weight(kind: int, is_gaiden: bool = false) -> int:
	var tbl := cannon_weights(is_gaiden)
	return int(tbl[kind]) if kind >= 0 and kind < tbl.size() else 0
const FLEET_SURVEY_BOUNDARIES := [1, 5, 7, 10]
const SUPPLY_NAMES := ["水", "粮食", "资材", "弹药"]
const REGION_INCOME_DIVISORS := [4, 3, 3, 2, 3, 1, 1, 1]
const GOODS_CATEGORY_ENDS := [6, 10, 17, 21, 26, 31, 33, 36, 40, 46]

const SHIP_TYPES_BY_REGION := [
	[0, 18, 5, 7, 19, 8, 9, 10],
	[6, 8, 9, 10, 13, 14, 15],
	[1, 5, 8, 9, 10, 14, 16],
	[1, 18, 6, 19, 8, 12, 21, 10],
	[18, 4, 5, 3, 19, 8, 20, 9],
	[18, 5, 19, 8, 11, 20, 9],
	[18, 2, 11],
	[18, 6, 8, 9],
	[17],
	[24, 23, 22],
	[7, 12, 8, 9, 10],
]

const WIND_EFFICIENCY := [
	[10, 8, 10, 9, 9, 8, 10, 10],
	[10, 9, 10, 10, 10, 10, 10, 10],
	[8, 9, 10, 10, 10, 10, 10, 10],
	[6, 7, 8, 9, 9, 10, 9, 10],
	[4, 6, 6, 7, 7, 8, 9, 10],
	[6, 7, 8, 9, 9, 10, 9, 10],
	[8, 9, 10, 10, 10, 10, 10, 10],
	[10, 9, 10, 10, 10, 10, 10, 10],
]

const SHIP_TYPE_SPEED_RATES := [
	10, 8, 10, 9, 9, 8, 10, 10,
	10, 9, 10, 10, 10, 10, 10, 10,
	8, 9, 10, 10, 10, 10, 10, 10,
	6,
]

const CANNON_GUNNERY := [
	{"range": 0, "hitScale": 0},
	{"range": 3, "hitScale": 20},
	{"range": 2, "hitScale": 14},
	{"range": 2, "hitScale": 10},
	{"range": 5, "hitScale": 10},
	{"range": 5, "hitScale": 4},
	{"range": 2, "hitScale": 4},
	{"range": 5, "hitScale": 20},
]

const SEA_WORLD_W := 2160
const SEA_WORLD_H := 1080
const GREENWICH_X := 179
const EQUATOR_Y := 640

const COMMAND_TEXT := {
	"noEquip": "这东西不能装备。",
	"unequip": "除去装备。",
	"equipped": "装备好了。",
	"kDefense": "防御",
	"kWeapon": "武器",
	"kShield": "盾",
	"kArmor": "甲",
	"kThing": "这东西",
	"cantUse": "在这儿用不了。",
	"hour": "%d时",
	"minute": "%d0分",
	"farSight": "可以看得很远。",
	"meow": "喵呜。",
	"ratGone": "老鼠不见了。",
	"noTrouble": "看来不会有什么意外了。",
	"stormNight": "暴风雨停了。已经深夜了。",
	"stormDay": "暴风雨停了。已经天亮了。",
	"noTrouble2": "看来不会有什么意外了。",
	"scurvyCured": "坏血病治好了。",
	"good": "太好了。",
	"quitAsk": "可以结束吗？",
	"slRest": "剩余水手",
	"rDrive": "驾驶",
	"rWatch": "瞭望",
	"rDeck": "甲板",
	"piTitle": "%s\n",
	"logDate": "%4d/%2d/%2d ",
}

static func sailing_wind_factor(relative_heading: int, build_level: int) -> int:
	var heading := ((relative_heading % 8) + 8) % 8
	var level := clampi(build_level, 0, 7)
	return int(WIND_EFFICIENCY[heading][level])
