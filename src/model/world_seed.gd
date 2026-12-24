class_name Uw2WorldSeed
extends RefCounted
## World seed & Gaiden world variant expanders.

static func create_story_progress() -> Dictionary:
	return { "values": {}, "flags": {} }

static func create_world_runtime() -> Dictionary:
	var port_npcs := []
	for _i in range(8):
		port_npcs.append({ "x": 0, "y": 0, "d": 0 })
	var cells := []
	for _r in range(45):
		var row := []
		row.resize(96)
		row.fill(false)
		cells.append(row)
	var loc_nodes := []
	loc_nodes.resize(768)
	loc_nodes.fill(false)
	var encounters := []
	for _i in range(10):
		encounters.append({ "x": 0, "y": 0, "eventId": 0 })
	var journal := []
	for _i in range(48):
		journal.append({ "dateWord": 65535, "type": 65535, "arg4": 65535, "arg6": 65535, "arg8": 65535, "arg10": 65535 })
	var name_indices := []
	name_indices.resize(240)
	name_indices.fill(0)
	return {
		"story": { "hero": create_story_progress(), "common": create_story_progress() },
		"pendingStoryCrew": _null_array(8),
		"portNpcs": port_npcs,
		"exploration": { "cells": cells, "total": 0, "unreported": 0, "locationNodes": loc_nodes },
		"seaEncounters": encounters,
		"seaEncounterIndex": 0,
		"journal": journal,
		"gaiden": {
			"personNameIndices": name_indices,
		},
	}

static func _null_array(n: int) -> Array:
	var arr := []
	arr.resize(n)
	arr.fill(null)
	return arr

static func expand_initial_world(seed_data: Dictionary) -> Dictionary:
	assert(seed_data.get("format", "") == "uw2-world-seed-v2" and seed_data.get("campaign", "") == "uw2", "本篇初始世界格式错误")
	var state: Dictionary = seed_data.duplicate(true)
	state.erase("format")
	var sea_encounters: Array = state.get("seaEncounters", [])
	state.erase("seaEncounters")
	var rt := create_world_runtime()
	rt["seaEncounters"] = sea_encounters
	state["format"] = "uw2-world-5"
	state["runtime"] = rt
	return state

static func _apply_fields(target: Dictionary, fields: Dictionary, label: String) -> void:
	for k in fields.keys():
		assert(target.has(k), "未知外传字段：%s/%s" % [label, str(k)])
		var v: Variant = fields[k]
		target[k] = v.duplicate(true) if (v is Dictionary or v is Array) else v

static func _apply_rows(rows: Array, changes: Array, label: String) -> void:
	var seen := {}
	for ch in changes:
		var id := int(ch.get("id", ch.get("personId", ch.get("slotId", -1))))
		assert(id >= 0 and id < rows.size() and not seen.has(id), "外传世界实体编号无效：%s/%d" % [label, id])
		seen[id] = true
		_apply_fields(rows[id], ch["fields"], "%s/%d" % [label, id])

static func expand_gaiden_world(base_uw2: Dictionary, variant: Dictionary) -> Dictionary:
	assert(base_uw2.get("format", "") == "uw2-world-5" and base_uw2.get("campaign", "") == "uw2", "基础世界格式错误")
	assert(variant.get("format", "") == "uw2-gaiden-world-v3", "外传共享世界格式错误")
	var world: Dictionary = base_uw2.duplicate(true)
	world["campaign"] = "gaiden"
	_apply_fields(world["globals"], variant["globals"], "globals")
	_apply_fields(world["party"], variant["party"], "party")
	var tables: Dictionary = world["tables"]
	var overrides: Dictionary = variant["tableOverrides"]
	for key in overrides.keys():
		assert(tables.has(key), "未知外传实体表：" + str(key))
		var chs: Variant = overrides[key]
		if chs is Array:
			_apply_rows(tables[key], chs, str(key))
	var indices: Array = variant["personNameIndices"]
	assert(indices.size() == 240, "外传人物名索引长度错误")
	world["runtime"]["gaiden"]["personNameIndices"] = indices.duplicate()
	return world

static func expand_gaiden_start(base_gaiden: Dictionary, variant: Dictionary) -> Dictionary:
	assert(base_gaiden.get("format", "") == "uw2-world-5" and base_gaiden.get("campaign", "") == "gaiden", "外传基础世界格式错误")
	assert(variant.get("format", "") == "uw2-gaiden-start-v3", "外传开局格式错误")
	var world: Dictionary = base_gaiden.duplicate(true)
	_apply_fields(world["globals"], variant["globals"], "globals")
	var tables: Dictionary = world["tables"]
	_apply_rows(tables["persons"], variant["persons"], "persons")
	_apply_rows(tables["crewSlots"], variant["crewSlots"], "crewSlots")
	var indices: Array = variant["personNameIndices"]
	assert(indices.size() == 240, "外传人物名索引长度错误")
	world["runtime"]["gaiden"]["personNameIndices"] = indices.duplicate()
	return world
