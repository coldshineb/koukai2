extends Control
## Lightweight bootstrap scene: renders Opening animation on Frame 1 while loading
## res:cn (and the full GDScript dependency graph) on a background thread.

const MAIN_SCENE_PATH := "res://src/app/main.tscn"

var _prefs: Uw2Prefs
var _audio: Uw2AudioManager
var _art: Uw2ArtRegistry
var _main_inst: Control = null
var _threaded_requested: bool = false
var _opening_done: bool = false

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var args := OS.get_cmdline_user_args()
	var open_seek := -1.0
	var needs_direct_main := Uw2Theme.is_headless()
	for a in args:
		if a == "--opening":
			open_seek = 0.0
		elif a.begins_with("--opening="):
			open_seek = float(a.substr(10))
		elif a == "--skip-opening" or a.begins_with("--shot=") or a.begins_with("--preset=") or a.begins_with("--hero=") or a.begins_with("--gaiden="):
			needs_direct_main = true

	if needs_direct_main:
		get_tree().change_scene_to_file.call_deferred(MAIN_SCENE_PATH)
		return

	_prefs = Uw2Prefs.load_prefs()
	Uw2Theme.set_font_family(_prefs.font_family)
	theme = Uw2Theme.get_shared_theme()
	Uw2Theme.configure_main_window(get_window(), get_tree(), _prefs)

	_audio = Uw2AudioManager.new()
	add_child(_audio)
	_audio.apply_prefs(_prefs)
	_audio.set_campaign(false)

	_art = Uw2ArtRegistry.new("res://assets")

	ResourceLoader.load_threaded_request(MAIN_SCENE_PATH, "PackedScene")
	_threaded_requested = true

	_run_opening_then_handoff(open_seek if open_seek >= 0.0 else 0.0)

func _process(_delta: float) -> void:
	if not _threaded_requested or _main_inst != null or _opening_done:
		return
	var st := ResourceLoader.load_threaded_get_status(MAIN_SCENE_PATH)
	if st == ResourceLoader.THREAD_LOAD_LOADED:
		var packed := ResourceLoader.load_threaded_get(MAIN_SCENE_PATH) as PackedScene
		if packed != null:
			_mount_prebooted_main(packed)

func _mount_prebooted_main(packed: PackedScene) -> void:
	if _main_inst != null:
		return
	var inst := packed.instantiate() as Control
	if inst == null:
		return
	inst.visible = false
	inst.call("attach_prebooted", _prefs, _audio, _art)
	add_child(inst)
	move_child(inst, 0)
	_main_inst = inst

func _run_opening_then_handoff(seek_sec: float) -> void:
	var op := Uw2OpeningPlayer.new()
	op.setup(_art, _audio)
	add_child(op)
	await op.play_opening(seek_sec)
	_opening_done = true
	if _main_inst == null:
		var packed: PackedScene = null
		if _threaded_requested:
			packed = ResourceLoader.load_threaded_get(MAIN_SCENE_PATH) as PackedScene
		if packed == null:
			packed = load(MAIN_SCENE_PATH) as PackedScene
		if packed != null:
			_mount_prebooted_main(packed)
	op.queue_free()
	if _main_inst != null:
		if _audio != null and _audio.get_parent() == self:
			_audio.reparent(_main_inst)
		_main_inst.visible = true
		_main_inst.call("enter_title_from_boot")

func _exit_tree() -> void:
	if _main_inst == null:
		Uw2Theme.cleanup_runtime_resources(_audio, _art)
