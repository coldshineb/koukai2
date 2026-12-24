class_name Uw2SeaMap
extends RefCounted
## World sea map constants and tile predicates

const SEA_WORLD_W := 2160
const SEA_WORLD_H := 1080
const SEA_CELL := 24
const SEA_CELL_COLS := 90
const SEA_CELL_ROWS := 45
const SEA_PAGE_W := 720
const SEA_PAGE_COLS := 30
const SEA_BUF_W := 96
const SEA_BUF_SIZE := 96 * 96
const SEA_BUF_INNER := 72
const SEA_BUF_MAX_COL := 27
const SEA_BUF_MAX_ROW := 42
const EQUATOR_Y := 640
const GREENWICH_X := 179

const SeaTile := {
	"CHART_LAND_MIN": 0x29,
	"LAND_MIN": 0x34,
	"PLAIN_TROPIC": 0x41,
	"PLAIN_TEMPERATE": 0x49,
	"PLAIN_POLAR": 0x51,
	"PLAIN_SHORE": 0x59,
	"PORT_MIN": 0x74,
	"PORT_DOCK": 0x74,
	"PORT_DOCK_ALT": 0x78,
	"SITE_MIN": 0x7C,
	"SITE_END": 0x80,
}

static func is_plain_tile(t: int) -> bool:
	return t == SeaTile["PLAIN_TROPIC"] or t == SeaTile["PLAIN_TEMPERATE"] or t == SeaTile["PLAIN_POLAR"] or t == SeaTile["PLAIN_SHORE"]

static func is_site_tile(t: int) -> bool:
	return t >= SeaTile["SITE_MIN"] and t < SeaTile["SITE_END"]

static func is_dock_tile(t: int) -> bool:
	return t == SeaTile["PORT_DOCK"] or t == SeaTile["PORT_DOCK_ALT"]
