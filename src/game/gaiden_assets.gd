class_name Uw2GaidenAssets
extends RefCounted
## Lazy Gaiden asset bundle loader

var world_miranda: Dictionary = {}
var world_salvador: Dictionary = {}
var art_manifest: Dictionary = {}
var colony: Array = []
var item_mes: Array = []
var script_names: Dictionary = {}
var intro_data: Dictionary = {}
var ending_data: Dictionary = {}
var loaded: bool = false

func load_bundle(uw2_base_world: Dictionary) -> bool:
	if loaded:
		return true
	var miranda_v: Variant = Uw2Assets.load_json("res://assets/gaiden/data/world_miranda.json")
	var salvador_v: Variant = Uw2Assets.load_json("res://assets/gaiden/data/world_salvador.json")
	var art_m: Variant = Uw2Assets.load_json("res://assets/art/gaiden/manifest.json")
	var col_v: Variant = Uw2Assets.load_json("res://assets/gaiden/text/colony.json")
	var imes_v: Variant = Uw2Assets.load_json("res://assets/gaiden/text/item_mes.json")
	var sn_v: Variant = Uw2Assets.load_json("res://assets/gaiden/data/script_names.json")
	var intro_v: Variant = Uw2Assets.load_json("res://assets/gaiden/data/intro_data.json")
	var end_v: Variant = Uw2Assets.load_json("res://assets/gaiden/data/ending_data.json")

	if not (miranda_v is Dictionary and salvador_v is Dictionary):
		return false
	world_miranda = Uw2WorldSeed.expand_gaiden_world(uw2_base_world, miranda_v)
	world_salvador = Uw2WorldSeed.expand_gaiden_start(world_miranda, salvador_v)
	if art_m is Dictionary:
		art_manifest = art_m
	if col_v is Array:
		colony = col_v
	if imes_v is Array:
		item_mes = imes_v
	if sn_v is Dictionary:
		script_names = Uw2NameItems.expand_gaiden_script_names(sn_v)
	if intro_v is Dictionary:
		intro_data = intro_v
	if end_v is Dictionary:
		ending_data = end_v
	loaded = true
	return true
