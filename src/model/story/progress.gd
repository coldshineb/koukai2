class_name Uw2StoryProgress
extends RefCounted
## Story value and flag dictionary helpers

static func read_story_value(progress: Dictionary, name: String) -> Variant:
	var values: Dictionary = progress.get("values", {})
	return values.get(name, 0)

static func write_story_value(progress: Dictionary, name: String, value: Variant) -> void:
	var values: Dictionary = progress["values"]
	if value is int and int(value) == 0:
		values.erase(name)
	else:
		values[name] = value

static func read_story_flag(progress: Dictionary, name: String) -> bool:
	var flags: Dictionary = progress.get("flags", {})
	var v: Variant = flags.get(name, false)
	if v is bool:
		return v
	if v is int or v is float:
		return float(v) != 0.0
	return false

static func write_story_flag(progress: Dictionary, name: String, on: bool) -> void:
	var flags: Dictionary = progress["flags"]
	if on:
		flags[name] = true
	else:
		flags.erase(name)

static func clear_chapter_flags(progress: Dictionary) -> void:
	var flags: Dictionary = progress.get("flags", {})
	var to_erase := []
	for k in flags.keys():
		if str(k).begins_with("chapter."):
			to_erase.append(k)
	for k in to_erase:
		flags.erase(k)
