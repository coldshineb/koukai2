class_name Uw2Prefs
extends RefCounted
## User preferences stored at user://prefs.json

const PREFS_PATH := "user://prefs.json"
const LEGACY_ANDROID_PREFS_PATH := "user://saves/uw2_prefs_v1.json"

var bgm_pack: String = "ps1" # "ps1" | "cd30" | "pc98"
var bgm_volume: float = 0.8
var sfx_volume: float = 0.8
var bgm_muted: bool = false
var sfx_muted: bool = false
var font_family: String = "serif" # "serif" | "sans"
var ui_scale: String = "auto" # "auto" | "1" | "1.25" | "1.5" | "1.75" | "2"
var graphics_quality: String = "high" # "low" | "medium" | "high" | "custom"
var graphics_resolution: String = "2" # "1" | "1.5" | "2"
var graphics_shadow: String = "high" # "off" | "low" | "high"
var graphics_atmosphere: String = "high" # "off" | "low" | "high"
var graphics_postfx: String = "high" # "off" | "low" | "high"
var fix_pirate_chase: bool = true
var fix_delegate_route: bool = true
var expedition_console: bool = false
var auto_check_update: bool = true
var ignored_nightly_sha: String = ""

static func load_prefs() -> Uw2Prefs:
	var p := Uw2Prefs.new()
	var src_path := PREFS_PATH if FileAccess.file_exists(PREFS_PATH) else (LEGACY_ANDROID_PREFS_PATH if FileAccess.file_exists(LEGACY_ANDROID_PREFS_PATH) else "")
	if src_path.is_empty():
		return p
	var f := FileAccess.open(src_path, FileAccess.READ)
	if f == null:
		return p
	var data: Variant = JSON.parse_string(f.get_as_text())
	if data is Dictionary:
		if data.get("bgmPack", "") in ["ps1", "cd30", "pc98"]:
			p.bgm_pack = str(data["bgmPack"])
		if data.has("bgmVolume"):
			p.bgm_volume = clampf(float(data["bgmVolume"]), 0.0, 1.0)
		if data.has("sfxVolume"):
			p.sfx_volume = clampf(float(data["sfxVolume"]), 0.0, 1.0)
		if data.has("bgmMuted"):
			p.bgm_muted = bool(data["bgmMuted"])
		if data.has("sfxMuted"):
			p.sfx_muted = bool(data["sfxMuted"])
		if data.get("fontFamily", "") in ["serif", "sans"]:
			p.font_family = str(data["fontFamily"])
		if data.get("uiScale", "") in ["auto", "1", "1.25", "1.5", "1.75", "2"]:
			p.ui_scale = str(data["uiScale"])
		if data.get("graphicsQuality", "") in ["low", "medium", "high", "custom"]:
			p.graphics_quality = str(data["graphicsQuality"])
		if data.get("graphicsResolution", "") in ["1", "1.5", "2"]:
			p.graphics_resolution = str(data["graphicsResolution"])
		var sh_v := str(data.get("graphicsShadow", ""))
		if sh_v == "medium":
			sh_v = "low"
		if sh_v in ["off", "low", "high"]:
			p.graphics_shadow = sh_v
		if data.get("graphicsAtmosphere", "") in ["off", "low", "high"]:
			p.graphics_atmosphere = str(data["graphicsAtmosphere"])
		if data.get("graphicsPostfx", "") in ["off", "low", "high"]:
			p.graphics_postfx = str(data["graphicsPostfx"])
		if data.has("fixPirateChase"):
			p.fix_pirate_chase = bool(data["fixPirateChase"])
		if data.has("fixDelegateRoute"):
			p.fix_delegate_route = bool(data["fixDelegateRoute"])
		if data.has("expeditionConsole"):
			p.expedition_console = bool(data["expeditionConsole"])
		if data.has("autoCheckUpdate"):
			p.auto_check_update = bool(data["autoCheckUpdate"])
		if data.has("ignoredNightlySha"):
			p.ignored_nightly_sha = str(data["ignoredNightlySha"])
	return p

func apply_graphics_preset(preset: String) -> void:
	graphics_quality = preset
	match preset:
		"low":
			graphics_resolution = "1"
			graphics_shadow = "off"
			graphics_atmosphere = "off"
			graphics_postfx = "off"
		"medium":
			graphics_resolution = "1.5"
			graphics_shadow = "low"
			graphics_atmosphere = "low"
			graphics_postfx = "low"
		"high":
			graphics_resolution = "2"
			graphics_shadow = "high"
			graphics_atmosphere = "high"
			graphics_postfx = "high"

func detect_graphics_preset() -> String:
	if graphics_resolution == "1" and graphics_shadow == "off" and graphics_atmosphere == "off" and graphics_postfx == "off":
		return "low"
	if graphics_resolution == "1.5" and (graphics_shadow == "low" or graphics_shadow == "medium") and graphics_atmosphere == "low" and graphics_postfx == "low":
		return "medium"
	if graphics_resolution == "2" and graphics_shadow == "high" and graphics_atmosphere == "high" and graphics_postfx == "high":
		return "high"
	return "custom"

func save_prefs() -> void:
	var f := FileAccess.open(PREFS_PATH, FileAccess.WRITE)
	if f == null:
		return
	f.store_string(JSON.stringify({
		"bgmPack": bgm_pack,
		"bgmVolume": bgm_volume,
		"sfxVolume": sfx_volume,
		"bgmMuted": bgm_muted,
		"sfxMuted": sfx_muted,
		"fontFamily": font_family,
		"uiScale": ui_scale,
		"graphicsQuality": graphics_quality,
		"graphicsResolution": graphics_resolution,
		"graphicsShadow": graphics_shadow,
		"graphicsAtmosphere": graphics_atmosphere,
		"graphicsPostfx": graphics_postfx,
		"fixPirateChase": fix_pirate_chase,
		"fixDelegateRoute": fix_delegate_route,
		"expeditionConsole": expedition_console,
		"autoCheckUpdate": auto_check_update,
		"ignoredNightlySha": ignored_nightly_sha,
	}, "\t"))
