class_name Uw2SaveStore
extends RefCounted
## Native save file bundle stored in user://saves/uw2-saves-v4.json.

const SAVE_DIR := "user://saves"
const BUNDLE_PATH := "user://saves/uw2-saves-v4.json"
const LEGACY_ANDROID_BUNDLE_PATH := "user://saves/uw2_saves_v4.json"

var bundle: Dictionary = {}

static func _empty_bundle(hero_id: int = 0) -> Dictionary:
	var slots := []
	slots.resize(Uw2SaveFormat.SAVE_SLOTS_COUNT)
	slots.fill(null)
	return {
		"format": Uw2SaveFormat.SAVE_FORMAT,
		"version": Uw2SaveFormat.SAVE_VERSION,
		"heroId": hero_id,
		"updatedAt": Time.get_datetime_string_from_system(true),
		"slots": slots,
		"autoSave": null,
	}

static func _read_bundle_file(path: String) -> Variant:
	if not FileAccess.file_exists(path):
		return null
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return null
	var parsed: Variant = JSON.parse_string(f.get_as_text())
	if parsed is Dictionary and parsed.get("format", "") == Uw2SaveFormat.SAVE_FORMAT:
		return parsed
	return null

static func open(hero_id: int = 0) -> Uw2SaveStore:
	DirAccess.make_dir_recursive_absolute(SAVE_DIR)
	var store := Uw2SaveStore.new()
	var main_b: Variant = _read_bundle_file(BUNDLE_PATH)
	var legacy_b: Variant = _read_bundle_file(LEGACY_ANDROID_BUNDLE_PATH)
	if main_b is Dictionary and legacy_b is Dictionary:
		var m_ts := str((main_b as Dictionary).get("updatedAt", ""))
		var l_ts := str((legacy_b as Dictionary).get("updatedAt", ""))
		if l_ts > m_ts:
			store.bundle = legacy_b
			store._flush()
			return store
		store.bundle = main_b
		return store
	if main_b is Dictionary:
		store.bundle = main_b
		return store
	if legacy_b is Dictionary:
		store.bundle = legacy_b
		store._flush()
		return store
	store.bundle = _empty_bundle(hero_id)
	return store

func _flush() -> bool:
	DirAccess.make_dir_recursive_absolute(SAVE_DIR)
	bundle["updatedAt"] = Time.get_datetime_string_from_system(true)
	var f := FileAccess.open(BUNDLE_PATH, FileAccess.WRITE)
	if f == null:
		return false
	f.store_string(JSON.stringify(bundle, "\t"))
	return true

func save_named(slot_index: int, named_world: Dictionary, extra_logs: Array = []) -> Dictionary:
	assert(slot_index >= 0, "存档槽位越界")
	var slots: Array = bundle.get("slots", [])
	while slots.size() <= slot_index:
		slots.append(null)
	bundle["slots"] = slots
	var save_state := Uw2SaveFormat.save_state_from_named_world(named_world, extra_logs)
	var slot := {
		"format": Uw2SaveFormat.SAVE_FORMAT,
		"version": Uw2SaveFormat.SAVE_VERSION,
		"slotIndex": slot_index,
		"summary": Uw2SaveFormat.build_summary(save_state),
		"state": save_state,
	}
	slots[slot_index] = slot
	_flush()
	return slot

func slot_count() -> int:
	var slots: Array = bundle.get("slots", [])
	return maxi(Uw2SaveFormat.SAVE_SLOTS_COUNT, slots.size())

func restore_slot_raw(slot_index: Variant, slot_dict: Dictionary) -> void:
	if str(slot_index) == "auto":
		bundle["autoSave"] = slot_dict
	else:
		var idx := int(slot_index)
		var slots: Array = bundle.get("slots", [])
		while slots.size() <= idx:
			slots.append(null)
		bundle["slots"] = slots
		slots[idx] = slot_dict
	_flush()

func save_auto(named_world: Dictionary, extra_logs: Array = []) -> Dictionary:
	var save_state := Uw2SaveFormat.save_state_from_named_world(named_world, extra_logs)
	var slot := {
		"format": Uw2SaveFormat.SAVE_FORMAT,
		"version": Uw2SaveFormat.SAVE_VERSION,
		"slotIndex": "auto",
		"summary": Uw2SaveFormat.build_summary(save_state),
		"state": save_state,
	}
	bundle["autoSave"] = slot
	_flush()
	return slot

func get_slot(slot_index: Variant) -> Variant:
	if str(slot_index) == "auto":
		return bundle.get("autoSave", null)
	var idx := int(slot_index)
	var slots: Array = bundle.get("slots", [])
	return slots[idx] if idx >= 0 and idx < slots.size() else null

func delete_slot(slot_index: Variant) -> void:
	if str(slot_index) == "auto":
		bundle["autoSave"] = null
	else:
		var idx := int(slot_index)
		var slots: Array = bundle.get("slots", [])
		if idx >= 0 and idx < slots.size():
			slots[idx] = null
		while slots.size() > Uw2SaveFormat.SAVE_SLOTS_COUNT and slots[slots.size() - 1] == null:
			slots.pop_back()
	_flush()

static func save_dir_path() -> String:
	return ProjectSettings.globalize_path(SAVE_DIR)

func export_bundle_json() -> String:
	return JSON.stringify(bundle, "\t")
