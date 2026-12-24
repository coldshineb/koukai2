class_name Uw2Flags
extends RefCounted
## Game rule constants and bitfield masks & WorldConst.

const TOTAL_COUNTRIES := 7
const TOTAL_PORTS := 130
const TOTAL_PERSONS := 120
const TOTAL_FLEETS := 70
const TOTAL_SHIP_TYPES := 32

const MAX_CASH := 2_000_000_000
const MAX_FAME := 50_000
const MAX_INVEST := 50_000
const INV_SLOTS := 20
const PARTY_SLOTS := 30
const FLEET_SHIPS := 10
const CARGO_SLOTS := 5
const EMPTY_SLOT := 0xFF
const TIME_ABORT := 0xF0
const DOCKED_CAPTAIN := 0x80
const VENICE_PORT_ID := 13
const TRADE_LOG_COUNT := 48

enum PersonStat {
	LEADERSHIP = 0,
	NAVIGATION = 1,
	KNOWLEDGE = 2,
	INTUITION = 3,
	COURAGE = 4,
	SWORDSMANSHIP = 5,
	CHARM = 6,
}

enum SkillId {
	SURVEY = 0,
	CARTOGRAPHY = 1,
	GUNNERY = 2,
	ACCOUNTING = 3,
	NEGOTIATION = 4,
}

const SkillFlag := {
	"NEGOTIATE": 0x01,
	"ACCOUNTING": 0x02,
	"GUNNERY": 0x04,
	"CARTOGRAPHY": 0x08,
	"SURVEY": 0x10,
	"ALL": 0x1F,
}

const ShipSlotFlag := {
	"CANNON_MASK": 0x0F,
	"STATE_MASK": 0x30,
	"ACTIVE": 0x10,
	"BUILDING": 0x20,
}

const ShipFlag := {
	"MATERIAL_MASK": 0x07,
	"LARGE": 0x10,
	"STORMPROOF": 0x40,
}

const FleetFlag := {
	"AT_SEA": 0x01,
	"IN_PORT": 0x10,
	"ARRIVED": 0x20,
	"SCENARIO": 0x40,
}

const PortRegion := {
	"OWNER_MASK": 0x07,
	"IMPORTANT": 0x08,
	"DISCOVERED": 0x10,
	"HIDDEN": 0x20,
	"VISITED": 0x40,
	"COLONY": 0x80,
}

const PersonFace := {
	"NATION_MASK": 0x0F,
	"FEMALE": 0x10,
	"ACTIVE": 0x20,
	"FIXED_PORT": 0x40,
	"UNPAID": 0x80,
}

const Portrait := {
	"ID_MASK": 0x00FF,
	"COMPOSED": 0xC000,
	"PARTS_MASK": 0x3FFF,
}

const DiscoveryFlag := {
	"KIND_MASK": 0x07,
	"REPORTED": 0x10,
	"KNOWN": 0x20,
	"SEEN_AT_SEA": 0x40,
	"FOUND": 0x80,
	"STATE_MASK": 0xF0,
}

const ItemFlag := {
	"KIND_MASK": 0x0F,
	"EQUIPPED": 0x10,
}

const PersonFleet := {
	"NONE": 0xFF,
	"ABSENT": 0xFE,
}

const DailyFlag := {
	"HIRED_SAILORS": 0x01,
	"SHIPYARD_ANGRY": 0x02,
	"WEATHER_APPLIED": 0x04,
	"BARMAID_HEARD": 0x40,
	"SLEPT_AT_INN": 0x80,
}

const NobleFlag := {
	"REWARD_MASK": 0x03,
	"CONTRACTED": 0x10,
}

const TreatyFlag := {
	"REL_MASK": 0x0F,
	"BLOCKADE": 0x10,
	"ALLY": 0x20,
}

const OptionFlag := {
	"ANIMATION": 0x01,
	"ENDING_READY": 0x02,
	"BGM": 0x04,
	"SFX": 0x08,
	"SCENARIO": 0x40,
	"FRAME_16": 0x80,
}

const BarmaidFlag := {
	"IN_SHOP": 0x08,
	"LEVEL_MASK": 0x30,
	"LEVEL_SHIFT": 4,
	"SPECIAL": 0x40,
}

const BarmaidQuest := {
	"NATION_MASK": 0x0F,
	"KIND_SHIFT": 4,
}

const PersonTrait := {
	"TEMPER_MASK": 0x03,
	"ALT_VOICE": 0x08,
	"IN_TAVERN": 0x10,
	"STAYS_OUT": 0x20,
	"WARM": 0x40,
	"CAUTIOUS": 0x80,
}

const Supply := {
	"FLAG": 0x80,
	"INDEX_MASK": 0x7F,
	"WATER": 0x80,
	"FOOD": 0x81,
	"MATERIAL": 0x82,
	"AMMO": 0x83,
}

const ItemKind := {
	"SURVEY": 7,
	"SUNDRY": 8,
	"CONSUMABLE": 9,
	"GIFT_A": 10,
	"GIFT_B": 11,
	"TREASURE_MAP": 12,
}

const ItemId := {
	"TELESCOPE": 0x18,
	"CAT": 0x19,
	"RAT_POISON": 0x29,
	"STORM_CHARM": 0x2A,
	"LIME_JUICE": 0x2B,
	"TAX_FREE_FIRST": 0x23,
	"TAX_FREE_LAST": 0x28,
	"NAV_TOOL_FIRST": 0x17,
	"NAV_TOOL_LAST": 0x1C,
	"TREASURE_MAP_FIRST": 0x50,
	"TREASURE_MAP_LAST": 0x59,
	"GAIDEN_TREASURE_MAP_LAST": 0x56,
	"TREASURE_DISCOVERY_BASE": 0x5A,
}

static func treasure_map_last(is_gaiden: bool) -> int:
	return int(ItemId["GAIDEN_TREASURE_MAP_LAST"]) if is_gaiden else int(ItemId["TREASURE_MAP_LAST"])

const WorkKind := {
	"COMBAT": 4,
	"FIND_PERSON": 5,
	"ALLY_PORT": 9,
	"RARE_DISCOVERY": 10,
	"TREASURE_MAP": 11,
	"SURVEY": 12,
}

const WorkFlag := {
	"CARGO_DELIVERED": 0x01,
	"ON_TIME": 0x02,
	"LATE": 0x04,
	"DONE_MASK": 0x06,
	"BATTLE_TARGET": 0x08,
}

const SeaFlag2 := {
	"LANDED_MASK": 0x18,
	"LANDED_COAST": 0x08,
	"LANDED_SHORE": 0x10,
	"LANDED_DISCOVERY": 0x18,
	"STOPPED": 0x20,
	"AUTO_DESTINATION": 0x40,
	"DELEGATED": 0x80,
	"AUTO_MASK": 0xC0,
}

const SeaWind := {
	"STRENGTH_MASK": 0x07,
	"DIR_MASK": 0x38,
	"DIR_SHIFT": 3,
	"WEATHER_ZONE": 0x80,
}

const Weather := {
	"KIND_MASK": 0x0F,
	"RATS": 0x10,
	"SCURVY": 0x20,
	"PENDING": 0x40,
	"PROTECTED": 0x80,
}

const MenuId := {
	"FLEET_KINDS": 2,
	"NAVIGATOR_CHAT": 3,
	"NAVIGATOR_FAME_TYPES": 10,
	"TAVERN_FLEET_KINDS": 11,
	"TAVERN_CHAT": 12,
	"BARMAID_INFO": 13,
	"BARMAID": 14,
	"FUNCTIONS": 20,
	"DISCOVERY_PATRON": 24,
	"CARTOGRAPHY_PATRON": 25,
	"FLEET_MANAGEMENT": 27,
	"FLEET_ORDERS": 28,
	"SEA_NAV": 29,
	"ITEM_GRADES": 34,
	"DISCOVERY_ACT": 35,
	"LAND_ACT": 36,
	"SCOUTED_FLEET_TYPES": 39,
	"COMPASS_HEADINGS": 40,
	"SHIP_STAT_LABELS": 41,
	"FAME_TYPES": 42,
	"SURVEY_SKILL_LABELS": 43,
	"NATIONAL_FLEET_TYPES": 44,
	"PIRATE_FLEET_TYPES": 45,
	"SEA_NAV_STOPPED": 46,
	"LIST_TITLES": 47,
	"COORDINATE_DIRECTIONS": 48,
	"NAVAL_BATTLE_COMMANDS": 50,
	"BATTLE_FLEET_LABELS": 52,
	"BATTLE_OUTCOMES": 53,
	"BATTLE_PARLEY": 54,
	"SUPPLY_PORT": 57,
}

const RouteFlag := {
	"NODE_MASK": 0x0007,
	"NODE_STEP": 0x0010,
	"NODES_LEFT": 0x00F0,
	"KEEP": 0x0100,
	"NODE_ADVANCED": 0x0200,
	"TO_DESTINATION": 0x2000,
	"NEEDS_ROUTE": 0x4000,
	"TO_MIDPOINT": 0x8000,
}

const RouteMode := {
	"RESET_LINE": 0x02,
	"FINAL_NODE": 0x08,
	"TO_DESTINATION": 0x20,
	"NODES_USED_UP": 0x40,
	"TO_MIDPOINT": 0x80,
}

const EndingCode := {
	"CATEGORY_MASK": 0xF0,
	"BAD_DETAIL_MASK": 0x0F,
	"RANK9": 0x0F,
	"BAD_CATEGORY": 0x10,
	"BAD_JOURNAL": 0x10,
	"BAD_STORM": 0x18,
	"BAD_NO_CREW": 0x19,
	"BAD_DEFEAT": 0x1A,
	"QUIT_TO_TITLE": 0x88,
	"RETIRE": 0x89,
}
