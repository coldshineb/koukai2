extends Control
## Main Godot entry scene: boots platform/text/data/model/save layers and launches Title Screen.

const GAME_SESSION_SCRIPT_PATH := "res://src/app/game_session.gd"
const GAIDEN_INTRO_SCRIPT_PATH := "res://src/ui/intro_ending/gaiden_intro_player.gd"

var prefs: Uw2Prefs
var audio: Uw2AudioManager
var messages: Uw2Messages
var art: Uw2ArtRegistry
var save_store: Uw2SaveStore
var uw2_base_world: Dictionary
var game_state: Uw2GameState

var _title_screen: Uw2TitleScreen
var _session_view: Control
var _shell: Uw2Shell
var _core_boot_stage: int = 0
var _core_boot_raw_world: Variant = null
var _prebooted_from_loader: bool = false
var _runtime_preheat_started: bool = false

func attach_prebooted(p_prefs: Uw2Prefs, p_audio: Uw2AudioManager, p_art: Uw2ArtRegistry) -> void:
	_prebooted_from_loader = true
	prefs = p_prefs
	audio = p_audio
	art = p_art

func enter_title_from_boot() -> void:
	_show_title()

func _ready() -> void:
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	if _prebooted_from_loader:
		if prefs != null:
			Uw2Theme.set_font_family(prefs.font_family)
		theme = Uw2Theme.get_shared_theme()
		call_deferred("_boot_core_async")
		return
	prefs = Uw2Prefs.load_prefs()
	Uw2Theme.set_font_family(prefs.font_family)
	theme = Uw2Theme.get_shared_theme()
	Uw2Theme.configure_main_window(get_window(), get_tree(), prefs)
	audio = Uw2AudioManager.new()
	add_child(audio)
	audio.apply_prefs(prefs)

	art = Uw2ArtRegistry.new("res://assets")

	var args := OS.get_cmdline_user_args()
	var open_seek := -1.0
	var has_shot := false
	var has_cli_launch := false
	for a in args:
		if a == "--opening":
			open_seek = 0.0
		elif a.begins_with("--opening="):
			open_seek = float(a.substr(10))
		elif a.begins_with("--shot="):
			has_shot = true
		elif a.begins_with("--preset=") or a.begins_with("--hero=") or a.begins_with("--gaiden="):
			has_cli_launch = true

	if has_cli_launch or args.has("--skip-opening") or has_shot:
		_ensure_core_booted_sync()
		var launched_preset := _maybe_launch_cli_preset()
		if not launched_preset:
			if open_seek >= 0.0:
				_play_opening_then_title(open_seek)
			else:
				_show_title()
	else:
		_play_opening_then_title(open_seek if open_seek >= 0.0 else 0.0)
		call_deferred("_boot_core_async")
	_maybe_capture_shot()

func _step_core_boot() -> bool:
	match _core_boot_stage:
		0:
			messages = Uw2Messages.new()
			messages.load_from_assets()
			_core_boot_stage = 1
		1:
			art.load_manifest()
			_core_boot_stage = 2
		2:
			_shell = Uw2Shell.new()
			_shell.setup(prefs, audio)
			_shell.visible = false
			add_child(_shell)
			_core_boot_stage = 3
		3:
			_core_boot_raw_world = Uw2Assets.load_json("res://assets/data/world.json")
			assert(_core_boot_raw_world is Dictionary, "无法读取 world.json")
			_core_boot_stage = 4
		4:
			uw2_base_world = Uw2WorldSeed.expand_initial_world(_core_boot_raw_world)
			_core_boot_raw_world = null
			game_state = Uw2GameState.from_named_world(uw2_base_world)
			save_store = Uw2SaveStore.open(int(uw2_base_world["globals"].get("hero", 0)))
			_core_boot_stage = 5
		_:
			return true
	return _core_boot_stage >= 5

func _ensure_core_booted_sync() -> void:
	while _core_boot_stage < 5:
		_step_core_boot()

func _boot_core_async() -> void:
	for _w in range(2):
		if not is_inside_tree():
			return
		await get_tree().process_frame
	while _core_boot_stage < 5:
		if not is_inside_tree():
			return
		_step_core_boot()
		await get_tree().process_frame

func _maybe_launch_cli_preset() -> bool:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--preset="):
			var idx := int(arg.substr(9))
			var raw: Variant = Uw2Assets.load_json("res://assets/presets/index.json")
			var arr: Variant = raw.get("presets", []) if raw is Dictionary else raw
			if arr is Array and idx >= 0 and idx < arr.size():
				var p_entry: Dictionary = arr[idx]
				var snap: Variant = Uw2Assets.load_json("res://assets/presets/" + str(p_entry.get("file", "")))
				if snap is Dictionary:
					var named: Dictionary = Uw2SaveFormat.named_world_from_save(snap["state"]) if snap.has("state") else snap
					var ex_logs: Array = Uw2SaveFormat.extract_extra_logs(snap["state"]) if (snap.has("state") and snap["state"] is Dictionary) else []
					_on_start_world(named, str(p_entry.get("chapterTitle", "")), ex_logs)
					return true
		elif arg.begins_with("--hero="):
			var h := int(arg.substr(7))
			var st := Uw2GameState.from_named_world(uw2_base_world)
			st.globals()["hero"] = h
			Uw2NewGame.init_new_game(st, Uw2Rng.new(1), Uw2BinJson.load_map_nodes())
			_on_start_world(st.capture_named_state(), "Hero %d" % h)
			return true
		elif arg.begins_with("--gaiden="):
			var h := int(arg.substr(9))
			var ga := Uw2GaidenAssets.new()
			ga.load_bundle(uw2_base_world)
			var base: Dictionary = ga.world_salvador if h == 1 else ga.world_miranda
			var st := Uw2GameState.from_named_world(base)
			Uw2NewGame.init_new_game(st, Uw2Rng.new(1), Uw2BinJson.load_map_nodes())
			_on_start_world(st.capture_named_state(), "Gaiden %d" % h)
			return true
	return false

func _maybe_capture_shot() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--shot="):
			var out_path := arg.substr(7)
			await get_tree().create_timer(0.60).timeout
			for _f in range(8):
				await get_tree().process_frame
			var img := get_viewport().get_texture().get_image()
			img.save_png(out_path)
			get_tree().quit(0)
			return

func _exit_tree() -> void:
	Uw2WorkbenchShell.clear_static_caches()
	Uw2Updater.clear_static_caches()
	Uw2Theme.cleanup_runtime_resources(audio, art)

func apply_ui_scale(p: Uw2Prefs) -> void:
	var win := get_window()
	if win == null or p == null:
		return
	win.content_scale_factor = Uw2Theme.resolve_ui_scale_factor(p.ui_scale, win.size)

func _show_title() -> void:
	_ensure_core_booted_sync()
	if audio != null:
		audio.set_campaign(false)
	if art != null:
		art.clear_overlay()
	if _session_view != null:
		_session_view.queue_free()
		_session_view = null
	if _title_screen != null:
		_title_screen.queue_free()
	_title_screen = Uw2TitleScreen.new()
	_title_screen.setup(art, messages, audio, prefs, save_store, uw2_base_world)
	_title_screen.start_world_requested.connect(_on_start_world)
	_title_screen.start_gaiden_new_game_requested.connect(_on_start_gaiden_new_game)
	add_child(_title_screen)
	if _shell != null:
		_shell.visible = true
		_shell.set_title_mode(true)
		_shell.sync_from_prefs()
		move_child(_shell, 0)
		if not _shell.open_settings_requested.is_connected(_on_shell_settings_from_title):
			_shell.open_settings_requested.connect(_on_shell_settings_from_title)
		if not _shell.open_save_requested.is_connected(_on_shell_save_from_title):
			_shell.open_save_requested.connect(_on_shell_save_from_title)
		if not _shell.open_tutorial_requested.is_connected(_on_shell_tutorial_from_title):
			_shell.open_tutorial_requested.connect(_on_shell_tutorial_from_title)
	_preheat_runtime_scripts()
	if OS.get_cmdline_user_args().has("--open-presets"):
		_title_screen.call_deferred("_open_presets_modal")
	elif OS.get_cmdline_user_args().has("--open-new-game"):
		_title_screen.call_deferred("_open_new_game_modal")
	elif OS.get_cmdline_user_args().has("--open-save"):
		_title_screen.call_deferred("_open_load_modal")
	elif OS.get_cmdline_user_args().has("--open-settings"):
		_title_screen.call_deferred("_open_settings_modal")

func _preheat_runtime_scripts() -> void:
	if _runtime_preheat_started or Uw2Theme.is_headless():
		return
	_runtime_preheat_started = true
	ResourceLoader.load_threaded_request(GAME_SESSION_SCRIPT_PATH, "Script")
	ResourceLoader.load_threaded_request(GAIDEN_INTRO_SCRIPT_PATH, "Script")

func _load_runtime_script(path: String) -> Script:
	if _runtime_preheat_started:
		var st := ResourceLoader.load_threaded_get_status(path)
		if st == ResourceLoader.THREAD_LOAD_LOADED or st == ResourceLoader.THREAD_LOAD_IN_PROGRESS:
			var res := ResourceLoader.load_threaded_get(path) as Script
			if res != null:
				return res
	return load(path) as Script

func _on_shell_settings_from_title() -> void:
	if _title_screen != null and is_instance_valid(_title_screen):
		_title_screen.open_settings_from_shell()

func _on_shell_save_from_title() -> void:
	if _title_screen != null and is_instance_valid(_title_screen):
		_title_screen.open_load_from_shell()

func _on_shell_tutorial_from_title() -> void:
	if _title_screen != null and is_instance_valid(_title_screen):
		_title_screen.open_tutorial_from_shell()

func _play_opening_then_title(seek_sec: float = 0.0) -> void:
	if audio != null:
		audio.set_campaign(false)
	if _shell != null:
		_shell.visible = false
	var op := Uw2OpeningPlayer.new()
	op.setup(art, audio)
	add_child(op)
	await op.play_opening(seek_sec)
	op.queue_free()
	_show_title()

func _on_start_gaiden_new_game(named_world: Dictionary, label: String, hero_id: int) -> void:
	if _shell != null:
		_shell.visible = false
	game_state.restore_named_state(named_world)
	if _title_screen != null:
		_title_screen.queue_free()
		_title_screen = null
	var ga := Uw2GaidenAssets.new()
	ga.load_bundle(uw2_base_world)
	if not ga.art_manifest.is_empty():
		art.set_campaign_overlay(ga.art_manifest, "gaiden")
	if audio != null:
		audio.set_campaign(true)
	var intro_cls := _load_runtime_script(GAIDEN_INTRO_SCRIPT_PATH)
	if intro_cls != null:
		var intro: Control = intro_cls.call("new") as Control
		intro.call("setup", game_state, art, audio, messages, prefs, Uw2Rng.new(), ga, _shell)
		add_child(intro)
		await intro.call("play_intro", hero_id)
		intro.queue_free()
	_on_start_world(game_state.capture_named_state(), label)

func _make_warmup_overlay(is_port: bool) -> Dictionary:
	var ov := Control.new()
	ov.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	ov.mouse_filter = Control.MOUSE_FILTER_STOP
	ov.z_index = 200
	var bg := ColorRect.new()
	bg.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg.color = Color.BLACK
	ov.add_child(bg)

	#.uw2-title-warmup card in bottom-right corner
	var card := PanelContainer.new()
	card.set_anchors_preset(Control.PRESET_BOTTOM_RIGHT)
	card.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	card.grow_vertical = Control.GROW_DIRECTION_BEGIN
	card.offset_left = -316.0
	card.offset_right = -32.0
	card.offset_top = -74.0
	card.offset_bottom = -20.0
	card.custom_minimum_size = Vector2(284, 0)
	card.theme_type_variation = &"WarmupCard"
	ov.add_child(card)

	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 6)
	card.add_child(vb)

	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 7)
	row.alignment = BoxContainer.ALIGNMENT_CENTER
	vb.add_child(row)

	var dot := Panel.new()
	dot.custom_minimum_size = Vector2(7, 7)
	dot.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	dot.theme_type_variation = &"WarmupDot"
	row.add_child(dot)

	var lbl := Label.new()
	lbl.text = "正在预热渲染管线..."
	lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 12)
	lbl.add_theme_color_override("font_color", Color(242.0 / 255.0, 224.0 / 255.0, 184.0 / 255.0, 0.92))
	row.add_child(lbl)

	var pct_lbl := Label.new()
	pct_lbl.text = "0%"
	pct_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	pct_lbl.add_theme_font_size_override("font_size", 11)
	pct_lbl.add_theme_color_override("font_color", Color("#f0ca76"))
	row.add_child(pct_lbl)

	var pb := ProgressBar.new()
	pb.show_percentage = false
	pb.min_value = 0.0
	pb.max_value = 100.0
	pb.value = 0.0
	pb.custom_minimum_size = Vector2(0, 4)
	pb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pb.theme_type_variation = &"WarmupBar"
	vb.add_child(pb)

	var set_progress := func(p: float, text: String, done: bool = false) -> void:
		var cp := clampf(p, 0.0, 1.0)
		lbl.text = text
		pct_lbl.text = "%d%%" % int(roundf(cp * 100.0))
		pb.value = cp * 100.0
		if done:
			card.theme_type_variation = &"WarmupCardDone"
			pct_lbl.add_theme_color_override("font_color", Color("#f3cf7a"))

	add_child(ov)
	return {"root": ov, "card": card, "bg": bg, "set_progress": set_progress, "is_port": is_port}

func _on_start_world(named_world: Dictionary, _label: String, extra_logs: Array = []) -> void:
	var g_dict: Dictionary = named_world.get("globals", {}) if named_world.get("globals", null) is Dictionary else {}
	var is_port: bool = (g_dict.get("port", null) != null)
	var warmup: Dictionary = {}
	if not Uw2Theme.is_headless():
		warmup = _make_warmup_overlay(is_port)
		(warmup["set_progress"] as Callable).call(0.12, "正在预热渲染管线...", false)
		await get_tree().process_frame

	game_state.restore_named_state(named_world)
	if not extra_logs.is_empty():
		game_state.extra_trade_logs = extra_logs.duplicate(true)
	Uw2Monthly.finish_load(game_state)
	if not warmup.is_empty():
		(warmup["set_progress"] as Callable).call(0.42, "正在载入港口高清材质..." if is_port else "正在载入海域高清材质...", false)
		await get_tree().process_frame

	if _title_screen != null:
		_title_screen.queue_free()
		_title_screen = null
	if _session_view != null:
		_session_view.queue_free()
	var sess_cls := _load_runtime_script(GAME_SESSION_SCRIPT_PATH)
	var sess: Control = sess_cls.call("new") as Control
	sess.call("setup", game_state, art, messages, audio, prefs, save_store, uw2_base_world, _shell)
	sess.connect("return_to_title_requested", _show_title)
	_session_view = sess
	add_child(sess)
	if _shell != null:
		_shell.visible = true
		_shell.set_title_mode(false)
		_shell.sync_from_prefs()
		move_child(_shell, 0)
	if not warmup.is_empty():
		move_child(warmup["root"], get_child_count() - 1)
		(warmup["set_progress"] as Callable).call(0.85, "正在预热渲染管线...", false)
		await get_tree().process_frame
		await get_tree().process_frame
		(warmup["set_progress"] as Callable).call(1.0, "港口材质载入完成" if is_port else "海域材质载入完成", true)
		await get_tree().create_timer(0.18).timeout
		var ov: Control = warmup["root"]
		if is_instance_valid(ov):
			var tw := ov.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
			tw.tween_property(ov, "modulate:a", 0.0, 0.24)
			tw.finished.connect(func() -> void:
				if is_instance_valid(ov):
					ov.queue_free()
			)
