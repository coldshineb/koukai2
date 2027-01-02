class_name Uw2GameSession
extends Control
## Active gameplay session host combining Topbar (Uw2Shell), PortStage, WorldHud, StoryHost, and PortScene loop.

signal return_to_title_requested

var art: Uw2ArtRegistry
var messages: Uw2Messages
var audio: Uw2AudioManager
var prefs: Uw2Prefs
var save_store: Uw2SaveStore
var game_state: Uw2GameState

var rng: Uw2Rng
var port_scene: Uw2PortScene
var sea_scene: Uw2SeaScene
var uw2_base_world: Dictionary
var story_adapter: Uw2StoryAdapter
var story_runner: Uw2StoryRunner
var gaiden_assets: Uw2GaidenAssets

var port_stage: Uw2PortStage
var sea_stage: Uw2SeaStage
var battle_stage: Uw2BattleStage
var world_hud: Uw2WorldHud
var battle_hud: Uw2BattleHud
var story_host: Uw2StoryHost
var workbench_host: Uw2WorkbenchHost
var shell: Uw2Shell

var monthly: Uw2Monthly

const PORT_STEP_SEC := 5.0 * 0.01675

var _walk_cd: float = 0.0
var _port_idle_wait: bool = true
var _held_dirs: Array[int] = []
var _touch_dirs: Dictionary = {}
var _sea_dragging: bool = false
var _busy_modal: bool = false
var _story_busy: bool = false
var _battle_active: bool = false
var _gaiden_harbor_check: bool = false
var _owns_shell: bool = false
var _active_exp_modal: Uw2WorkbenchShell = null
var _shell_conns: Array[Dictionary] = []
var _input_block_until_frame: int = 0
var _auto_save_elapsed: float = 0.0
var _last_auto_save_sig: String = ""
var _fade_veil: ColorRect
var _last_stage_mode: String = ""

func _can_capture_save() -> bool:
	if save_store == null or game_state == null:
		return false
	if _busy_modal or _story_busy or _battle_active or (story_host != null and story_host.is_locked()):
		return false
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--shot="):
			return false
	var g := game_state.globals()
	if int(g.get("month", 0)) >= Uw2Flags.TIME_ABORT or int(g.get("day", 0)) >= Uw2Flags.TIME_ABORT:
		return false
	if int(g.get("time", 0)) >= 72:
		return false
	if (int(g.get("dailyFlags", 0)) & int(Uw2Flags.DailyFlag["SLEPT_AT_INN"])) != 0:
		return false
	if Uw2WorldHelpers.needs_command_ship(game_state):
		return false
	return true

func _try_auto_save() -> bool:
	if not _can_capture_save():
		return false
	var snap := game_state.capture_named_state()
	var ex_logs := game_state.extra_trade_logs
	var sig := JSON.stringify([snap, ex_logs])
	if sig == _last_auto_save_sig:
		return false
	save_store.save_auto(snap, ex_logs)
	_last_auto_save_sig = sig
	return true

func _reset_movement_and_block_input(frames: int = 2) -> void:
	_held_dirs.clear()
	_walk_cd = 0.0
	_port_idle_wait = true
	_sea_dragging = false
	_input_block_until_frame = Engine.get_process_frames() + frames

func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT or what == NOTIFICATION_WM_WINDOW_FOCUS_OUT:
		_held_dirs.clear()
		_sea_dragging = false
		_try_auto_save()
	elif what == NOTIFICATION_WM_CLOSE_REQUEST:
		_try_auto_save()

func setup(
	p_state: Uw2GameState,
	p_art: Uw2ArtRegistry,
	p_msgs: Uw2Messages,
	p_audio: Uw2AudioManager,
	p_prefs: Uw2Prefs,
	p_store: Uw2SaveStore,
	p_base_world: Dictionary = {},
	p_shell: Uw2Shell = null
) -> void:
	game_state = p_state
	art = p_art
	messages = p_msgs
	audio = p_audio
	prefs = p_prefs
	save_store = p_store
	uw2_base_world = p_base_world
	shell = p_shell

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	theme = Uw2Theme.get_shared_theme()

	rng = Uw2Rng.new()
	monthly = Uw2Monthly.new(game_state, rng, messages)
	gaiden_assets = Uw2GaidenAssets.new()
	if game_state.is_gaiden:
		gaiden_assets.load_bundle(uw2_base_world)
		if not gaiden_assets.art_manifest.is_empty():
			art.set_campaign_overlay(gaiden_assets.art_manifest, "gaiden")
	else:
		art.clear_overlay()
	if audio != null:
		audio.set_campaign(game_state.is_gaiden)

	port_scene = Uw2PortScene.new(game_state, art, messages, audio, rng)
	port_scene.gaiden_assets = gaiden_assets
	sea_scene = Uw2SeaScene.new(game_state, art, messages, audio, rng, port_scene, prefs)
	sea_scene.gaiden_assets = gaiden_assets
	sea_scene.buildings.gaiden_assets = gaiden_assets
	monthly.ai = sea_scene.fleet_ai

	story_host = Uw2StoryHost.new()
	story_host.setup(game_state, art, audio, port_scene)

	story_adapter = Uw2StoryAdapter.new(game_state, gaiden_assets)
	story_runner = Uw2StoryRunner.new(story_adapter, story_host)
	story_runner.duel_hp_fn = func() -> int: return story_host.last_duel_health
	port_scene.story_runner = story_runner

	port_stage = Uw2PortStage.new()
	port_stage.setup(port_scene, prefs, game_state, art)
	port_stage.offset_top = Uw2Shell.TOPBAR_H
	add_child(port_stage)

	sea_stage = Uw2SeaStage.new()
	sea_stage.setup(sea_scene, prefs, game_state, art)
	sea_stage.offset_top = Uw2Shell.TOPBAR_H
	sea_stage.visible = false
	sea_stage.gui_input.connect(_on_sea_stage_gui_input)
	add_child(sea_stage)

	battle_stage = Uw2BattleStage.new()
	battle_stage.setup(null, game_state, art, sea_scene)
	battle_stage.offset_top = Uw2Shell.TOPBAR_H
	battle_stage.visible = false
	add_child(battle_stage)

	world_hud = Uw2WorldHud.new()
	world_hud.setup(game_state, art, messages, port_scene)
	world_hud.sea_scene = sea_scene
	add_child(world_hud)

	battle_hud = Uw2BattleHud.new()
	battle_hud.setup(battle_stage, game_state, art, messages, audio, rng)
	battle_hud.set_belongings_handler(func() -> void: await workbench_host.open_global_modal("belongings", 0))
	add_child(battle_hud)

	add_child(story_host)

	_fade_veil = ColorRect.new()
	_fade_veil.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_fade_veil.offset_top = Uw2Shell.TOPBAR_H
	_fade_veil.color = Color(0.02, 0.04, 0.08, 1.0)
	_fade_veil.visible = true
	_fade_veil.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_fade_veil.z_index = 180
	add_child(_fade_veil)

	if shell == null:
		shell = Uw2Shell.new()
		shell.setup(prefs, audio)
		add_child(shell)
		_owns_shell = true
	else:
		shell.set_title_mode(false)
		shell.sync_from_prefs()

	workbench_host = Uw2WorkbenchHost.new(
		self,
		game_state,
		art,
		messages,
		audio,
		rng,
		gaiden_assets,
		port_scene,
		story_host,
		func(): world_hud.sync(),
		func(slots: int): _advance_time_slots(slots),
		func(_days: int, commit_cb: Callable = Callable()):
			if sea_scene.depart_from_port(_days, commit_cb):
				_sync_stage_mode()
				world_hud.sync()
			else:
				shell.show_toast("无通行水域")
	)
	workbench_host.sea_scene = sea_scene

	_connect_signals()
	battle_hud.shell_ref = shell
	world_hud.sync_speed(shell.speed)
	battle_hud.sync_speed(shell.speed)
	var init_ts := float(shell.effective_speed()) if shell.effective_speed() > 0 else 0.0
	port_stage.time_scale = init_ts
	sea_stage.time_scale = init_ts
	battle_stage.time_scale = float(maxi(0, shell.speed))
	_boot_scene()
	call_deferred("_maybe_open_cli_ui")

func _exit_tree() -> void:
	for c in _shell_conns:
		var sig: Signal = c["sig"]
		var cb: Callable = c["cb"]
		if sig.is_connected(cb):
			sig.disconnect(cb)
	_shell_conns.clear()

func _bind_shell(sig: Signal, cb: Callable) -> void:
	sig.connect(cb)
	_shell_conns.append({"sig": sig, "cb": cb})

func _connect_signals() -> void:
	_bind_shell(shell.speed_changed, func(sp: int):
		var ts := float(sp) if sp >= 0 else 0.0
		port_stage.time_scale = ts
		sea_stage.time_scale = ts
		if battle_stage != null:
			battle_stage.time_scale = ts
		if world_hud != null:
			world_hud.sync_speed(sp)
		if battle_hud != null:
			battle_hud.sync_speed(sp)
	)
	sea_scene.entered_sea.connect(func():
		shell.set_sea_paused(sea_scene.sea_paused)
		_sync_stage_mode()
		world_hud.sync()
	)
	sea_scene.docked_at_port.connect(func(_pid: int):
		shell.set_sea_paused(false)
		_on_sea_docked()
	)
	sea_scene.state_changed.connect(func():
		if shell != null:
			shell.set_sea_paused(game_state.get_global("port", null) == null and sea_scene.sea_paused)
		world_hud.sync()
	)
	_bind_shell(shell.return_to_title_requested, func():
		if not _is_input_locked():
			_request_return_to_title()
	)
	_bind_shell(shell.open_save_requested, _on_open_save)
	_bind_shell(shell.open_settings_requested, _on_open_settings)
	_bind_shell(shell.open_tutorial_requested, func():
		if not _is_input_locked():
			_open_modal_async("tutorial")
	)
	_bind_shell(shell.open_expedition_requested, func():
		if not _is_input_locked():
			_open_expedition_modal()
	)
	_bind_shell(shell.touch_dir_changed, func(dir_idx: int, down: bool):
		if down and not _is_input_locked() and Uw2WorkbenchShell._modal_stack.is_empty():
			_touch_dirs[dir_idx] = true
			_held_dirs.erase(dir_idx)
			_held_dirs.append(dir_idx)
		else:
			_touch_dirs.erase(dir_idx)
			if not _is_dir_pressed(dir_idx):
				_held_dirs.erase(dir_idx)
	)
	_bind_shell(shell.touch_back_requested, func():
		if _battle_active:
			var esc := InputEventKey.new()
			esc.keycode = KEY_ESCAPE
			esc.pressed = true
			Input.parse_input_event(esc)
			var esc_up := InputEventKey.new()
			esc_up.keycode = KEY_ESCAPE
			esc_up.pressed = false
			Input.parse_input_event(esc_up)
			return
		if not _is_input_locked() and Uw2WorkbenchShell._modal_stack.is_empty() and game_state.get_global("port", null) == null:
			sea_scene.sea_paused = not sea_scene.sea_paused
			shell.set_sea_paused(sea_scene.sea_paused)
			world_hud.sync()
	)

	world_hud.pm_target_requested.connect(_on_pm_target)
	world_hud.action_requested.connect(_on_hud_action)
	port_scene.hero_talk_requested.connect(_on_npc_talk)
	port_scene.building_closed_requested.connect(_on_building_closed)
	port_scene.state_changed.connect(func(): world_hud.sync())

	story_host.hud_lock_changed.connect(func(locked: bool):
		var all_locked := locked or _busy_modal or _battle_active
		world_hud.set_input_locked(all_locked)
		if shell != null:
			shell.set_touch_hud_hidden(locked)
	)
	story_host.on_run_duel = func(person_id: int, hp_arg: Variant) -> int:
		return await _run_story_duel(person_id, hp_arg)
	story_host.on_launch_sea_fortress_battle = func(runner: Uw2StoryRunner) -> int:
		return await _launch_sea_fortress_battle(runner)
	story_host.on_trigger_ending = func(code: int) -> void:
		await _trigger_ending(code)
	story_host.on_run_gaiden_algiers_voyage = func() -> void:
		await _run_gaiden_algiers_voyage()
	story_host.on_refresh_panels = func() -> void:
		world_hud.sync()
	story_host.on_resume_fleet = func(k: int) -> void:
		if sea_scene != null and sea_scene.fleet_ai != null:
			sea_scene.fleet_ai.resume(k)
	story_host.on_recalc_fleet_strength = func() -> void:
		story_host.recalc_fleet_strength()
	story_host.on_gaiden_harbor_check = func(v: bool) -> void:
		_gaiden_harbor_check = v

func _is_input_locked() -> bool:
	return _busy_modal or _story_busy or _battle_active or story_host.is_locked()

func _flash_scene_fade() -> void:
	if _fade_veil == null or not is_inside_tree() or Uw2Theme.is_headless():
		return
	if _fade_veil.has_meta("_fade_tw"):
		var old_tw: Tween = _fade_veil.get_meta("_fade_tw")
		if old_tw != null and old_tw.is_valid():
			old_tw.kill()
	_fade_veil.visible = true
	_fade_veil.color.a = 0.78
	var tw := _fade_veil.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(_fade_veil, "color:a", 0.0, 0.22)
	tw.finished.connect(func() -> void:
		if is_instance_valid(_fade_veil):
			_fade_veil.visible = false
	)
	_fade_veil.set_meta("_fade_tw", tw)

func _sync_stage_mode() -> void:
	if _battle_active:
		var entered_battle := not _last_stage_mode.is_empty() and _last_stage_mode != "battle"
		if story_host != null:
			story_host.clear_building_backdrop()
		port_stage.visible = false
		sea_stage.visible = false
		world_hud.visible = false
		battle_stage.visible = true
		battle_hud.visible = true
		if shell != null:
			shell.set_touch_battle_mode(true)
			shell.set_touch_hud_hidden(false)
		_last_stage_mode = "battle"
		if entered_battle:
			_flash_scene_fade()
		return
	battle_stage.visible = false
	battle_hud.visible = false
	world_hud.visible = true
	if shell != null:
		shell.set_touch_battle_mode(false)
		shell.set_touch_hud_hidden(story_host.is_locked())
	var at_sea := game_state.get_global("port", null) == null
	if at_sea and story_host != null:
		story_host.clear_building_backdrop()
	var next_mode := "sea" if at_sea else "port"
	var switched := not _last_stage_mode.is_empty() and _last_stage_mode != next_mode
	_last_stage_mode = next_mode
	port_stage.visible = not at_sea
	sea_stage.visible = at_sea
	if switched:
		_flash_scene_fade()

func _boot_scene() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--time="):
			game_state.set_global("time", int(arg.substr(7)))
	var boot_m := int(game_state.get_global("month", 0))
	monthly.wind_season = "summerWind" if (boot_m >= 3 and boot_m < 9) else "winterWind"
	if audio != null:
		audio.sfx_off()
		if (int(game_state.get_global("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) == 1:
			audio.play_sfx(0x0C5A)
	var force_sea := OS.get_cmdline_user_args().has("--sea")
	var gp: Variant = game_state.get_global("port", null)
	if force_sea:
		if gp != null and int(gp) < 255:
			port_scene.port = int(gp)
			sea_scene.depart_from_port(10)
		else:
			sea_scene.enter_sea(false)
	elif gp != null and int(gp) < 255:
		port_scene.enter_port(int(gp), false)
		var bp := game_state.port(int(gp))
		sea_scene.queue_prewarm_around(int(bp.get("x", 0)), int(bp.get("y", 0)), 2, 2)
		if audio != null:
			audio.call_deferred("preload_song", int(game_state.get_global("hero", 0)) + 4, false)
	else:
		sea_scene.enter_sea(false)
	_sync_stage_mode()
	world_hud.sync()
	call_deferred("_reveal_after_boot")

func _reveal_after_boot() -> void:
	if not is_inside_tree() or _fade_veil == null:
		return
	if Uw2Theme.is_headless():
		_fade_veil.visible = false
		return
	await get_tree().process_frame
	if not is_inside_tree() or not is_instance_valid(_fade_veil):
		return
	await get_tree().process_frame
	if not is_inside_tree() or not is_instance_valid(_fade_veil):
		return
	var tw := _fade_veil.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(_fade_veil, "color:a", 0.0, 0.20)
	tw.finished.connect(func() -> void:
		if is_instance_valid(_fade_veil):
			_fade_veil.visible = false
	)
	_fade_veil.set_meta("_fade_tw", tw)

func _on_npc_talk(_code: int, text: String, speaker: String) -> void:
	if _story_busy:
		return
	_story_busy = true
	await story_host.prompt_dialog(speaker, text)
	_story_busy = false

func _on_building_closed(_k: int, label: String, text: String, art_url: String) -> void:
	if _story_busy:
		return
	_story_busy = true
	var tex := art.get_texture(art_url) if not art_url.is_empty() else null
	await story_host.prompt_dialog(label, text, tex, true)
	_story_busy = false

func _on_pm_target(k: int) -> void:
	if _is_input_locked() or port_scene.port >= 255:
		return
	Uw2PortMove.teleport(port_scene, k)
	world_hud.sync()
	await _try_enter_door()

func _try_enter_door() -> void:
	if _story_busy:
		return
	var res := port_scene.step_enter_door()
	if not bool(res.get("entered", false)):
		if port_stage != null:
			port_stage.snap_hero_to_logic()
		world_hud.sync()
		return
	var k := int(res["k"])
	var cost := int(res["cost"])
	_held_dirs.clear()
	_walk_cd = 0.0
	_port_idle_wait = true
	_story_busy = true
	world_hud.set_input_locked(true)
	if k == 1:
		audio.play_song(0x13, false)
	elif k == 5:
		audio.play_song(0x12, false)
	elif k == 7 and game_state.is_gaiden and port_scene.port == 4:
		audio.play_song(13, true)
	port_scene.hy += 1
	if port_stage != null:
		port_stage.snap_hero_to_logic()
	var r1: int = 1
	if story_runner.check_trigger(Uw2StoryAdapter.ENV_COMMON, port_scene.port, k):
		story_host.refresh_building(k)
		r1 = await story_runner.run_matched()
		world_hud.sync()
	var r2: int = 1
	if int(Uw2StoryBusiness.get_work_state(game_state).get("commonEvent", 0)) == 0 and story_runner.check_trigger(Uw2StoryAdapter.ENV_HERO, port_scene.port, k):
		story_host.refresh_building(k)
		r2 = await story_runner.run_matched()
		world_hud.sync()
	if _gaiden_harbor_check:
		_gaiden_harbor_check = false
		if story_runner.check_trigger(Uw2StoryAdapter.ENV_HERO, port_scene.port, 0x13):
			await story_runner.run_matched()
			world_hud.sync()
	story_host.clear_building_backdrop()

	if (r1 != 0 and r2 != 0) or k == 4:
		await workbench_host.enter_building(k)
		story_host.clear_building_backdrop()

	if not workbench_host.slept_at_inn:
		_advance_time_slots(cost)
	if game_state.get_global("port", null) != null:
		port_scene.port_bgm()
	_story_busy = false
	_reset_movement_and_block_input()
	world_hud.set_input_locked(story_host.is_locked() or _busy_modal)
	world_hud.sync()

func _advance_time_slots(slots: int) -> void:
	var t := int(game_state.get_global("time", 24))
	var notices: Array[Dictionary] = []
	for _s in range(maxi(0, slots)):
		if t >= 0 and t < Uw2WorldHelpers.TOTAL_FLEETS and sea_scene != null and sea_scene.fleet_ai != null:
			sea_scene.fleet_ai.daily(t, t + 1)
		t += 1
		if t >= 72:
			t -= 72
			notices.append_array(monthly.on_day_end())
			var day := int(game_state.get_global("day", 0)) + 1
			var month := int(game_state.get_global("month", 0))
			var year := int(game_state.get_global("year", 0))
			if day >= Uw2Monthly.days_in_month(year, month):
				day = 0
				notices.append_array(monthly.month_end())
				month += 1
				if month >= 12:
					month = 0
					monthly.year_end()
				game_state.set_global("month", month)
			game_state.set_global("day", day)
	game_state.set_global("time", t)
	port_scene.time_slot = t
	if not notices.is_empty():
		_show_monthly_notices(notices)

func _show_monthly_notices(notices: Array[Dictionary]) -> void:
	for n in notices:
		var title := str(n.get("title", "航海通知"))
		var body := str(n.get("text", ""))
		if not body.is_empty():
			var payload: Dictionary = {
				"tone": str(n.get("tone", "info")),
				"title": title,
				"speaker": str(n.get("speaker", "")),
				"badge": str(n.get("badge", "")),
				"text": body,
				"duration": float(n.get("duration", 4.6)),
			}
			var sid := int(n.get("speakerId", -1))
			if sid >= 0 and art != null:
				var rec := game_state.person(sid)
				payload["portraitTex"] = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(rec), game_state.is_gaiden, sid)
			shell.show_notice(payload)
		elif not title.is_empty():
			shell.show_toast(title)

func _on_sea_docked() -> void:
	_sync_stage_mode()
	var gp_d: Variant = game_state.get_global("port", null)
	if gp_d != null and int(gp_d) < 255 and sea_scene != null:
		var bp_d := game_state.port(int(gp_d))
		sea_scene.queue_prewarm_around(int(bp_d.get("x", 0)), int(bp_d.get("y", 0)), 2, 2)
	world_hud.sync()
	call_deferred("_reveal_after_dock")

func _reveal_after_dock() -> void:
	if not is_inside_tree() or _fade_veil == null:
		return
	if Uw2Theme.is_headless():
		_fade_veil.visible = false
		return
	await get_tree().process_frame
	if not is_inside_tree() or not is_instance_valid(_fade_veil):
		return
	await get_tree().process_frame
	if not is_inside_tree() or not is_instance_valid(_fade_veil):
		return
	var tw := _fade_veil.create_tween().set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	tw.tween_property(_fade_veil, "color:a", 0.0, 0.20)
	tw.finished.connect(func() -> void:
		if is_instance_valid(_fade_veil):
			_fade_veil.visible = false
	)
	_fade_veil.set_meta("_fade_tw", tw)
	_try_auto_save()
	if not sea_scene.last_arrival_notices.is_empty():
		var arr := sea_scene.last_arrival_notices.duplicate()
		sea_scene.last_arrival_notices.clear()
		call_deferred("_handle_sea_notices", arr)

func _request_return_to_title() -> void:
	if _is_input_locked() or not Uw2WorkbenchShell._modal_stack.is_empty():
		return
	_story_busy = true
	world_hud.set_input_locked(true)
	var ok := await _confirm_sea_dlg("", str(Uw2PortRules.COMMAND_TEXT["quitAsk"]))
	_story_busy = false
	world_hud.set_input_locked(story_host.is_locked() or _busy_modal)
	if ok:
		return_to_title_requested.emit()

func _on_hud_action(act: Variant) -> void:
	var act_s := str(act)
	if act_s.begins_with("speed:"):
		if shell != null:
			shell.set_speed(int(act_s.substr(6)))
		return
	if act_s == "menu":
		if shell != null and not _is_input_locked() and Uw2WorkbenchShell._modal_stack.is_empty():
			var msh := shell.open_system_menu(self)
			world_hud.set_input_locked(true)
			msh.closed_modal.connect(func() -> void:
				world_hud.set_input_locked(_is_input_locked() or not Uw2WorkbenchShell._modal_stack.is_empty())
			, CONNECT_ONE_SHOT)
		return
	if act_s == "quit":
		_request_return_to_title()
		return
	if _is_input_locked() or not Uw2WorkbenchShell._modal_stack.is_empty():
		return
	if act_s in ["lord", "info", "manage", "belongings", "map", "tutorial"]:
		_open_modal_async(act_s)
		return
	if act_s == "fleet_macro":
		_open_modal_async("manage", 1)
		return
	if act_s == "info_person":
		_open_modal_async("info", 1)
		return
	if act_s == "expedition":
		_open_expedition_modal()
		return
	if act_s == "orders":
		if game_state.get_global("port", null) == null:
			_open_order_modal()
		else:
			_open_modal_async("manage", 1)
		return
	if game_state.get_global("port", null) == null:
		if act_s == "medicine" or act_s.begins_with("medicine:"):
			var kind_flt := act_s.substr(9) if act_s.begins_with("medicine:") else ""
			var med_res := sea_scene.use_sea_medicine(kind_flt)
			if not med_res.is_empty():
				var cid := sea_scene.crew_speaks_id()
				var spk := Uw2TextUtil.clean_text(str(game_state.person(cid).get("givenName", "")))
				_story_busy = true
				await story_host.prompt_dialog(spk, str(med_res.get("text", "")), null, false)
				_story_busy = false
			world_hud.sync()
			return
		match act_s:
			"stopToggle":
				if (int(game_state.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) == 0:
					sea_scene.sea_paused = false
					sea_scene.toggle_stop()
					var fl_st := sea_scene.hero_fl()
					if (int(game_state.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["STOPPED"]) == 0 and int(fl_st.get("dir", 8)) == 8:
						sea_scene.steer_angle(0.0)
					world_hud.sync()
			"dock":
				var pid := world_hud.get_active_dock_pid()
				if pid < 0:
					pid = sea_scene.nearby_dock_port()
				if pid >= 0:
					var pname := Uw2TextUtil.clean_text(str(game_state.port(pid).get("name", "")))
					var cid := sea_scene.crew_speaks_id()
					var crec := game_state.person(cid)
					var cspk := Uw2TextUtil.clean_text(str(crec.get("givenName", "")))
					var ctex := art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(crec), game_state.is_gaiden, cid)
					_story_busy = true
					if await _confirm_sea_dlg(cspk, messages.message_string(Uw2MessageId.CONFIRM_DOCK_AT_PORT, [pname]), ctex):
						sea_scene.dock_at(pid)
					_story_busy = false
					world_hud.sync()
			"land":
				await _handle_sea_land()
			"survey":
				await _handle_sea_survey()
			"delegate":
				if not sea_scene.can_delegate():
					var cid := sea_scene.crew_speaks_id()
					var mid := 0x358 if cid != game_state.hero_id() else 0x357
					shell.show_toast(messages.message_string(mid))
					return
				_reset_movement_and_block_input()
				_busy_modal = true
				shell.auto_pause_depth += 1
				world_hud.set_input_locked(true)
				var dsh := Uw2DelegatePortModal.open(self, sea_scene, func(pid: int):
					if sea_scene.delegate_to_port(pid):
						sea_scene.sea_paused = false
						var pname := Uw2TextUtil.clean_text(str(game_state.port(pid).get("name", "")))
						shell.show_toast("已委任航行：%s" % pname)
				)
				await dsh.closed_modal
				_busy_modal = false
				_reset_movement_and_block_input()
				shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
				world_hud.set_input_locked(story_host.is_locked())
				world_hud.sync()
			"cancelDelegate":
				sea_scene.cancel_delegate()
				shell.show_toast("已取消委任")
				world_hud.sync()
			"scout":
				await _handle_sea_scout()
			"negotiate":
				await _handle_sea_negotiate()
			"battle":
				await _handle_sea_battle()

func _confirm_sea_dlg(speaker: String, text: String, portrait_tex: Texture2D = null) -> bool:
	story_host.open_window(2)
	var card: Uw2DialogCard = story_host._active_pane()["card"]
	card.set_portrait(portrait_tex, false)
	card.set_speaker(speaker)
	card.set_text(text)
	var ans := await story_host.confirm_yes_no()
	story_host.close_window(2)
	return ans

func _handle_sea_notices(notices: Array, pending_ending: int = 0) -> void:
	if _story_busy or _busy_modal:
		if pending_ending != 0:
			call_deferred("_trigger_ending", pending_ending)
		return
	_story_busy = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)
	for n in notices:
		var nd: Dictionary = n
		if nd.has("sfx") and audio != null:
			audio.play_sfx(int(nd["sfx"]))
		var sid := int(nd.get("speaker_id", game_state.hero_id()))
		var sp_name := ""
		var ptex: Texture2D = null
		if sid >= 0:
			var sp_rec := game_state.person(sid)
			sp_name = Uw2TextUtil.clean_text(str(sp_rec.get("givenName", "航海士")))
			ptex = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(sp_rec), game_state.is_gaiden, sid)
		var ev_tex: Texture2D = null
		var ep := int(nd.get("event_pic", -1))
		if ep >= 0 and art != null:
			var eurl := art.graph_url("GRAPH.DAT", ep)
			if not eurl.is_empty():
				ev_tex = art.get_texture(eurl)
		await story_host.prompt_dialog(sp_name, str(nd.get("text", "")), ptex, false, ev_tex)
	_story_busy = false
	shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
	world_hud.set_input_locked(_busy_modal)
	world_hud.sync()
	if pending_ending != 0:
		call_deferred("_trigger_ending", pending_ending)

func _open_modal_async(kind: String, initial_tab: int = 0) -> void:
	if _busy_modal or story_host.is_locked():
		return
	_reset_movement_and_block_input()
	_busy_modal = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)
	await workbench_host.open_global_modal(kind, initial_tab)
	_busy_modal = false
	_reset_movement_and_block_input()
	shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
	world_hud.set_input_locked(story_host.is_locked() or not Uw2WorkbenchShell._modal_stack.is_empty())
	world_hud.sync()

func _open_expedition_modal(initial_tab: int = 0) -> void:
	if is_instance_valid(_active_exp_modal) and not _active_exp_modal._closed:
		if bool(_active_exp_modal.get_meta("uw2_collapsed", false)):
			var expand_cb: Callable = _active_exp_modal.get_meta("uw2_set_collapsed", Callable())
			if expand_cb.is_valid():
				expand_cb.call(false)
		return
	if _busy_modal or story_host.is_locked():
		return
	_reset_movement_and_block_input()
	var paused_by_exp := [true]
	_busy_modal = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)
	var esh := Uw2ExpeditionModal.open(
		self, game_state, art, messages,
		func():
			_sync_stage_mode()
			world_hud.sync(),
		{
			"port_scene": port_scene,
			"sea_scene": sea_scene,
			"gaiden_assets": gaiden_assets,
			"on_toast": func(msg: String): shell.show_toast(msg),
			"initial_tab": initial_tab,
			"get_folded_pos": func() -> Vector2:
				if _battle_active and battle_hud != null and is_instance_valid(battle_hud._speed_strip):
					var br := battle_hud._speed_strip.get_global_rect()
					return Vector2(br.end.x + 8.0, br.position.y)
				if world_hud != null and is_instance_valid(world_hud._speed_strip):
					var sr := world_hud._speed_strip.get_global_rect()
					return Vector2(sr.end.x + 6.0, sr.position.y)
				return Vector2(167.0, 116.0),
			"on_fold_changed": func(folded: bool) -> void:
				if folded:
					if shell != null:
						shell.close_system_menu()
					if paused_by_exp[0]:
						paused_by_exp[0] = false
						_busy_modal = false
						shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
					world_hud.set_input_locked(story_host.is_locked())
				else:
					_reset_movement_and_block_input()
					if not paused_by_exp[0]:
						paused_by_exp[0] = true
						_busy_modal = true
						shell.auto_pause_depth += 1
					world_hud.set_input_locked(true),
		}
	)
	_active_exp_modal = esh
	await esh.closed_modal
	if _active_exp_modal == esh:
		_active_exp_modal = null
	if paused_by_exp[0]:
		paused_by_exp[0] = false
		_busy_modal = false
		shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
	_reset_movement_and_block_input()
	world_hud.set_input_locked(story_host.is_locked() or not Uw2WorkbenchShell._modal_stack.is_empty())
	world_hud.sync()

func _open_order_modal() -> void:
	if _busy_modal or story_host.is_locked():
		return
	_reset_movement_and_block_input()
	_busy_modal = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)
	var osh := Uw2OrderModal.open(self, sea_scene, func(act: String):
		call_deferred("_on_hud_action", act)
	)
	await osh.closed_modal
	_busy_modal = false
	_reset_movement_and_block_input()
	shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
	world_hud.set_input_locked(story_host.is_locked())
	world_hud.sync()

func _maybe_open_cli_ui() -> void:
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--open-building="):
			var k := int(arg.substr(16))
			_story_busy = true
			world_hud.set_input_locked(true)
			await workbench_host.enter_building(k)
			_story_busy = false
			world_hud.set_input_locked(story_host.is_locked() or _busy_modal)
			world_hud.sync()
			return
		elif arg.begins_with("--open-modal="):
			var m := arg.substr(13)
			if m == "land":
				_on_hud_action("land")
			elif m == "duel":
				_story_busy = true
				var du := Uw2DuelScene.new(game_state, rng, audio)
				var opp_id := 1
				var opp := game_state.person(opp_id)
				du.configure(game_state.hero_person(), game_state.hero_id(), opp, opp_id, Uw2DuelScene.DuelSide.PLAYER, 100)
				var modal := Uw2DuelModal.new()
				modal.setup(du, art, shell)
				add_child(modal)
				modal.run_duel_loop(true)
			elif m == "battle":
				_launch_preview_battle()
			elif m == "settings":
				_on_open_settings()
			elif m == "expedition":
				var tab_idx := 0
				for a2 in OS.get_cmdline_user_args():
					if a2.begins_with("--exp-tab="):
						tab_idx = int(a2.substr(10))
				_open_expedition_modal(tab_idx)
			elif m == "map_zoom":
				_reset_movement_and_block_input()
				_busy_modal = true
				shell.auto_pause_depth += 1
				world_hud.set_input_locked(true)
				var msh := Uw2MapModal.run_map(self, workbench_host.cmd, func(): world_hud.sync(), {"zoom": true})
				await msh.closed_modal
				_busy_modal = false
				_reset_movement_and_block_input()
				shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
				world_hud.set_input_locked(story_host.is_locked())
				world_hud.sync()
			elif m == "ending":
				_trigger_ending(1)
			else:
				await _open_modal_async(m)
			return

func _on_open_save() -> void:
	if _busy_modal or story_host.is_locked():
		return
	_reset_movement_and_block_input()
	_busy_modal = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)
	Uw2SaveModal.open_save_modal(
		self,
		save_store,
		game_state,
		func(slot: Dictionary):
			var snap: Variant = slot.get("snapshot", null)
			if snap is Dictionary:
				var prev_gaiden := game_state.is_gaiden
				game_state.restore_named_state(snap)
				var ex_logs: Variant = slot.get("extraTradeLogs", [])
				if ex_logs is Array:
					game_state.extra_trade_logs = (ex_logs as Array).duplicate(true)
				Uw2Monthly.finish_load(game_state)
				var lm := int(game_state.get_global("month", 0))
				monthly.wind_season = "summerWind" if (lm >= 3 and lm < 9) else "winterWind"
				sea_scene.reset_delegate_route_state()
				_last_auto_save_sig = ""
				if game_state.is_gaiden != prev_gaiden:
					if game_state.is_gaiden:
						gaiden_assets.load_bundle(uw2_base_world)
						if not gaiden_assets.art_manifest.is_empty():
							art.set_campaign_overlay(gaiden_assets.art_manifest, "gaiden")
					else:
						art.clear_overlay()
				if audio != null:
					audio.set_campaign(game_state.is_gaiden)
					audio.sfx_off()
					if (int(game_state.get_global("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) == 1:
						audio.play_sfx(0x0C5A)
				if shell != null:
					shell.close_system_menu()
				_boot_scene()
				world_hud.sync(),
		func(msg: String): shell.show_toast(msg),
		func():
			_busy_modal = false
			_reset_movement_and_block_input()
			shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
			world_hud.set_input_locked(story_host.is_locked() or not Uw2WorkbenchShell._modal_stack.is_empty())
	)

func _on_open_settings() -> void:
	if _busy_modal:
		return
	_reset_movement_and_block_input()
	_busy_modal = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)
	Uw2SettingsModal.open_settings_modal(
		self,
		prefs,
		audio,
		func(): shell.sync_from_prefs(),
		func():
			_busy_modal = false
			_reset_movement_and_block_input()
			shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
			world_hud.set_input_locked(story_host.is_locked() or not Uw2WorkbenchShell._modal_stack.is_empty())
	)

func _process(delta: float) -> void:
	_auto_save_elapsed += delta
	if _auto_save_elapsed >= 60.0:
		_auto_save_elapsed = 0.0
		_try_auto_save()
	if _is_input_locked() or shell.effective_speed() <= 0:
		return
	if game_state.get_global("port", null) == null:
		var dx := (1 if (_touch_dirs.has(1) or Input.is_key_pressed(KEY_D) or Input.is_key_pressed(KEY_RIGHT) or Input.is_key_pressed(KEY_KP_6) or Input.is_key_pressed(KEY_KP_9) or Input.is_key_pressed(KEY_KP_3)) else 0) - (1 if (_touch_dirs.has(3) or Input.is_key_pressed(KEY_A) or Input.is_key_pressed(KEY_LEFT) or Input.is_key_pressed(KEY_KP_4) or Input.is_key_pressed(KEY_KP_7) or Input.is_key_pressed(KEY_KP_1)) else 0)
		var dy := (1 if (_touch_dirs.has(2) or Input.is_key_pressed(KEY_S) or Input.is_key_pressed(KEY_DOWN) or Input.is_key_pressed(KEY_KP_2) or Input.is_key_pressed(KEY_KP_1) or Input.is_key_pressed(KEY_KP_3)) else 0) - (1 if (_touch_dirs.has(0) or Input.is_key_pressed(KEY_W) or Input.is_key_pressed(KEY_UP) or Input.is_key_pressed(KEY_KP_8) or Input.is_key_pressed(KEY_KP_7) or Input.is_key_pressed(KEY_KP_9)) else 0)
		if dx != 0 or dy != 0:
			sea_scene.sea_paused = false
			shell.set_sea_paused(false)
			sea_scene.steer_angle(atan2(float(dx), float(-dy)))
		elif sea_scene.sea_paused:
			return
		var res := sea_scene.step_continuous_frame(delta, float(maxi(1, shell.effective_speed())))
		var arr_pid := int(res.get("arrivedPort", -1))
		if arr_pid >= 0:
			call_deferred("_prompt_arrived_dock", arr_pid)
			return
		if bool(res.get("arrivedCoord", false)):
			world_hud.sync()
			call_deferred("_on_arrived_rechoose_dest")
			return
		var end_c := int(res.get("ending", 0))
		if end_c != 0:
			var end_notices: Array = res.get("notices", [])
			if not end_notices.is_empty():
				call_deferred("_handle_sea_notices", end_notices, end_c)
			else:
				call_deferred("_trigger_ending", end_c)
			return
		var amb: Dictionary = res.get("ambush", {})
		if not amb.is_empty() and amb.get("ambush_admiral", null) != null:
			var adm := int(amb["ambush_admiral"])
			var amb_fl := int(amb.get("ambush_fleet", -1))
			call_deferred("_run_ambush_battle", adm, amb_fl)
			return
		if bool(res.get("dayRollover", false)):
			var d_notices := monthly.on_day_end()
			var ended_m := int(res.get("endedMonth", -1))
			if ended_m >= 0:
				d_notices.append_array(monthly.month_end(ended_m))
				if bool(res.get("endedYear", false)):
					monthly.year_end(false)
			if not d_notices.is_empty():
				_show_monthly_notices(d_notices)
			call_deferred("_check_sea_daily_story")
		var notices: Array = res.get("notices", [])
		if not notices.is_empty():
			_handle_sea_notices(notices)
		if int(res.get("slotsAdvanced", 0)) > 0 or bool(res.get("dayRollover", false)):
			world_hud.sync()
		else:
			world_hud.sync_sea_heading()
		return
	if port_scene.port >= 255:
		return
	if sea_scene != null:
		sea_scene.step_prewarm_chunk()
	var sp := maxi(1, shell.effective_speed())
	var step_sec := PORT_STEP_SEC / float(sp)
	var step_dt := clampf(delta, 0.0, 0.05)
	var dir := _current_port_dir()
	if _walk_cd > 0.0:
		_walk_cd -= step_dt
	if _walk_cd > 0.0 and not (_port_idle_wait and dir >= 0):
		return
	if dir >= 0:
		if _port_idle_wait or _walk_cd < -step_sec:
			_walk_cd = maxf(0.0, step_sec - step_dt)
		else:
			_walk_cd = maxf(0.0, _walk_cd + step_sec)
		_port_idle_wait = false
		port_scene.move_step(dir)
		if port_scene.door_at() >= 0:
			_try_enter_door()
	else:
		_walk_cd = step_sec
		_port_idle_wait = true
		port_scene.toggle ^= 1
		port_scene.npcs()

func _prompt_arrived_dock(pid: int) -> void:
	if _story_busy or _busy_modal:
		return
	var pname := Uw2TextUtil.clean_text(str(game_state.port(pid).get("name", "")))
	var cid := sea_scene.crew_speaks_id()
	var crec := game_state.person(cid)
	var cspk := Uw2TextUtil.clean_text(str(crec.get("givenName", "")))
	var ctex := art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(crec), game_state.is_gaiden, cid)
	_story_busy = true
	var ok := await _confirm_sea_dlg(cspk, messages.message_string(Uw2MessageId.CONFIRM_DOCK_AT_PORT, [pname]), ctex)
	_story_busy = false
	if ok:
		sea_scene.dock_at(pid)
	else:
		sea_scene.stop_navigation()
		shell.set_sea_paused(false)
		world_hud.sync()
		call_deferred("_on_arrived_rechoose_dest")
		return
	world_hud.sync()

func _on_arrived_rechoose_dest() -> void:
	if _story_busy or _busy_modal or _battle_active:
		return
	if game_state.get_global("port", null) != null:
		return
	await _handle_sea_choose_dest()

func _check_sea_daily_story() -> void:
	if _story_busy or _busy_modal or _battle_active:
		return
	var days := int(game_state.get_global("daysAtSea", 0))
	if story_runner.check_trigger(Uw2StoryAdapter.ENV_HERO, 0xA0, days):
		_story_busy = true
		world_hud.set_input_locked(true)
		await story_runner.run_matched()
		_story_busy = false
		world_hud.set_input_locked(story_host.is_locked() or _busy_modal)
		world_hud.sync()

static func _dir_from_keycode(kc: int) -> int:
	match kc:
		KEY_W, KEY_UP, KEY_KP_8: return 0
		KEY_D, KEY_RIGHT, KEY_KP_6: return 1
		KEY_S, KEY_DOWN, KEY_KP_2: return 2
		KEY_A, KEY_LEFT, KEY_KP_4: return 3
	return -1

func _is_dir_pressed(d: int) -> bool:
	if _touch_dirs.has(d):
		return true
	match d:
		0:
			return Input.is_physical_key_pressed(KEY_W) or Input.is_key_pressed(KEY_W) or Input.is_physical_key_pressed(KEY_UP) or Input.is_key_pressed(KEY_UP) or Input.is_physical_key_pressed(KEY_KP_8) or Input.is_key_pressed(KEY_KP_8)
		1:
			return Input.is_physical_key_pressed(KEY_D) or Input.is_key_pressed(KEY_D) or Input.is_physical_key_pressed(KEY_RIGHT) or Input.is_key_pressed(KEY_RIGHT) or Input.is_physical_key_pressed(KEY_KP_6) or Input.is_key_pressed(KEY_KP_6)
		2:
			return Input.is_physical_key_pressed(KEY_S) or Input.is_key_pressed(KEY_S) or Input.is_physical_key_pressed(KEY_DOWN) or Input.is_key_pressed(KEY_DOWN) or Input.is_physical_key_pressed(KEY_KP_2) or Input.is_key_pressed(KEY_KP_2)
		3:
			return Input.is_physical_key_pressed(KEY_A) or Input.is_key_pressed(KEY_A) or Input.is_physical_key_pressed(KEY_LEFT) or Input.is_key_pressed(KEY_LEFT) or Input.is_physical_key_pressed(KEY_KP_4) or Input.is_key_pressed(KEY_KP_4)
	return false

func _current_port_dir() -> int:
	var kept: Array[int] = []
	for d in _held_dirs:
		if _is_dir_pressed(d):
			kept.append(d)
	_held_dirs = kept
	if not _held_dirs.is_empty():
		return _held_dirs[-1]
	for d in range(4):
		if _is_dir_pressed(d):
			return d
	return -1

func _input(event: InputEvent) -> void:
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_LEFT and not mb.pressed:
			_sea_dragging = false
	elif event is InputEventKey:
		var kev: InputEventKey = event
		var kd := _dir_from_keycode(kev.physical_keycode)
		if kd < 0:
			kd = _dir_from_keycode(kev.keycode)
		if kd >= 0:
			if kev.pressed and not kev.echo:
				if not _is_input_locked() and Uw2WorkbenchShell._modal_stack.is_empty():
					_held_dirs.erase(kd)
					_held_dirs.append(kd)
			elif not kev.pressed:
				if not _is_dir_pressed(kd):
					_held_dirs.erase(kd)

func _on_sea_stage_gui_input(event: InputEvent) -> void:
	if _is_input_locked() or not Uw2WorkbenchShell._modal_stack.is_empty():
		_sea_dragging = false
		return
	if game_state.get_global("port", null) != null:
		_sea_dragging = false
		return
	if Engine.get_process_frames() <= _input_block_until_frame:
		return
	if event is InputEventMouseButton:
		var mb := event as InputEventMouseButton
		if mb.button_index == MOUSE_BUTTON_RIGHT and mb.pressed:
			sea_scene.sea_paused = not sea_scene.sea_paused
			shell.set_sea_paused(sea_scene.sea_paused)
			world_hud.sync()
			sea_stage.accept_event()
		elif mb.button_index == MOUSE_BUTTON_LEFT:
			var d := mb.position - sea_stage.get_hero_local_pos()
			if mb.pressed:
				if d.length() >= 32.0:
					_sea_dragging = true
					sea_scene.sea_paused = false
					shell.set_sea_paused(false)
					sea_scene.steer_angle(atan2(d.x, -d.y))
					world_hud.sync()
				else:
					_sea_dragging = false
				sea_stage.accept_event()
			elif d.length() < 32.0 and not _sea_dragging:
				call_deferred("_handle_sea_choose_dest")
				sea_stage.accept_event()
	elif event is InputEventMouseMotion:
		var mm := event as InputEventMouseMotion
		if _sea_dragging or (mm.button_mask & MOUSE_BUTTON_MASK_LEFT) != 0:
			_sea_dragging = true
			var d := mm.position - sea_stage.get_hero_local_pos()
			if d.length() >= 32.0:
				sea_scene.sea_paused = false
				shell.set_sea_paused(false)
				sea_scene.steer_angle(atan2(d.x, -d.y))
				world_hud.sync_sea_heading()
			sea_stage.accept_event()

func _unhandled_input(event: InputEvent) -> void:
	if _is_input_locked() or not Uw2WorkbenchShell._modal_stack.is_empty():
		return

	if Engine.get_process_frames() <= _input_block_until_frame and (event is InputEventMouseButton or event is InputEventMouseMotion):
		return

	if event is InputEventKey and event.pressed and not event.echo:
		var kc := (event as InputEventKey).keycode
		match kc:
			KEY_C:
				_on_hud_action("lord")
				get_viewport().set_input_as_handled(); return
			KEY_M:
				if Uw2StoryBusiness.get_explore_total(game_state) > 0:
					_on_hud_action("map")
				get_viewport().set_input_as_handled(); return
			KEY_B:
				_on_hud_action("belongings")
				get_viewport().set_input_as_handled(); return
			KEY_I:
				_on_hud_action("belongings")
				get_viewport().set_input_as_handled(); return
			KEY_F8:
				if prefs != null and prefs.expedition_console:
					_on_hud_action("expedition")
				get_viewport().set_input_as_handled(); return

	if game_state.get_global("port", null) == null:
		if event is InputEventKey and event.pressed and not event.echo:
			var kc := (event as InputEventKey).keycode
			if kc == KEY_SPACE or kc == KEY_KP_5:
				if (int(game_state.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
					return
				sea_scene.sea_paused = false
				shell.set_sea_paused(false)
				sea_scene.toggle_stop()
				var fl_sp := sea_scene.hero_fl()
				if (int(game_state.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["STOPPED"]) == 0 and int(fl_sp.get("dir", 8)) == 8:
					sea_scene.steer_angle(0.0)
				world_hud.sync()
				get_viewport().set_input_as_handled()
			elif kc == KEY_ESCAPE or kc == KEY_0:
				sea_scene.sea_paused = not sea_scene.sea_paused
				shell.set_sea_paused(sea_scene.sea_paused)
				world_hud.sync()
				get_viewport().set_input_as_handled()

# ==================== Sea Actions (delegated to Uw2SeaSessionActions) ====================

func _crew_speaker_info() -> Dictionary:
	return Uw2SeaSessionActions.crew_speaker_info(self)

func _handle_sea_land() -> void:
	await Uw2SeaSessionActions.handle_sea_land(self)

func _handle_sea_survey() -> void:
	await Uw2SeaSessionActions.handle_sea_survey(self)

func _handle_sea_choose_dest() -> void:
	await Uw2SeaSessionActions.handle_sea_choose_dest(self)

func _handle_sea_scout() -> void:
	await Uw2SeaSessionActions.handle_sea_scout(self)

func _handle_sea_negotiate() -> void:
	await Uw2SeaSessionActions.handle_sea_negotiate(self)

func _handle_sea_battle() -> void:
	await Uw2SeaSessionActions.handle_sea_battle(self)

func _run_ambush_battle(admiral_id: int, fleet_idx: int) -> void:
	await _run_naval_battle(admiral_id, game_state.hero_id())
	if sea_scene != null and sea_scene.fleet_ai != null and fleet_idx >= 0:
		sea_scene.fleet_ai.post_ambush_cleanup(fleet_idx)

var _battle_in_flight: bool = false

func _run_naval_battle(attacker: int, defender: int, a_ally: int = -1, d_ally: int = -1, sea_fortress: bool = false) -> int:
	if _battle_active or _battle_in_flight:
		return Uw2BattleState.BattleEndReason["CANCELLED"]
	if sea_scene != null:
		sea_scene.sea_paused = false
	if shell != null:
		shell.set_sea_paused(false)
	_battle_in_flight = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)

	var battle := Uw2BattleScene.new(sea_scene)
	battle.sea_fortress_mode = sea_fortress
	battle.ui_host = battle_hud
	# 援军对话在海上画面显示（对齐网页原版 allies -> open 顺序，避免提前切进未初始化的灰屏战场）
	battle.on_pre_battle_notice = func(speaker: String, text: String, portrait_pid: int) -> void:
		var p_tex: Texture2D = null
		if portrait_pid >= 0 and game_state != null and art != null:
			p_tex = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(game_state.person(portrait_pid)), game_state.is_gaiden, portrait_pid)
		await story_host.prompt_dialog(speaker, text, p_tex, false, null)
	battle.on_enter_battle_stage = func(_b: Uw2BattleScene) -> void:
		_battle_active = true
		if battle_stage != null:
			battle_stage.time_scale = float(maxi(0, shell.speed))
		_sync_stage_mode()
	var end_reason := await battle.run_engagement(attacker, defender, a_ally, d_ally)

	battle_hud.deactivate_battle()
	_battle_active = false
	_battle_in_flight = false
	shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
	world_hud.set_input_locked(story_host.is_locked() or _busy_modal)
	_sync_stage_mode()
	if not sea_fortress or end_reason == Uw2BattleState.BattleEndReason["ONGOING"]:
		sea_scene.play_sea_bgm()
	world_hud.sync()

	if end_reason == Uw2BattleState.BattleEndReason["PLAYER_DEFEATED"] or end_reason == Uw2BattleState.BattleEndReason["PLAYER_FLAGSHIP_CAPTURED"]:
		await _trigger_ending(Uw2Flags.EndingCode["BAD_DEFEAT"])
	return end_reason

func _launch_sea_fortress_battle(_runner: Uw2StoryRunner) -> int:
	var boss_id := 60
	Uw2GaidenFortress.prepare_sea_fortress_enemy_fleet(game_state, boss_id)
	var reason := await _run_naval_battle(game_state.hero_id(), boss_id, -1, -1, true)
	return Uw2GaidenFortress.map_fortress_battle_result(reason)

func _launch_preview_battle() -> void:
	if Uw2WorldHelpers.fleet_ship_count(sea_scene.hero_fl()) <= 0:
		var hs := Uw2WorldHelpers.hero_ship_slot(game_state, 0)
		hs["flags"] = Uw2Flags.ShipSlotFlag["ACTIVE"]
		hs["ship"] = 40
		hs["durability"] = 100
		hs["maxDurability"] = 100
		hs["crew"] = 500
		hs["guns"] = 20
		var cs := game_state.crew_slot(0)
		cs["captain"] = game_state.hero_id()
		cs["ammo"] = 40
		sea_scene.buildings.fleet_recalc()
	sea_scene.enter_sea(false)
	sea_scene.sea_view()
	var adm := -1
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		var fl := game_state.fleet(k)
		var aid: Variant = fl.get("admiral", null)
		if aid != null and int(aid) != game_state.hero_id() and Uw2WorldHelpers.fleet_ship_count(fl) > 0:
			adm = int(aid)
			break
	if adm < 0:
		return
	var fl := game_state.fleet(int(game_state.person(adm).get("fleet", 0)))
	var hfl := sea_scene.hero_fl()
	fl["flags"] = (int(fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["IN_PORT"]) | Uw2Flags.FleetFlag["AT_SEA"]
	fl["x"] = int(hfl.get("x", 0))
	fl["y"] = int(hfl.get("y", 0))
	if sea_scene != null:
		sea_scene.sea_paused = false
	if shell != null:
		shell.set_sea_paused(false)
	_battle_active = true
	if battle_stage != null:
		battle_stage.time_scale = float(maxi(0, shell.speed))
	_sync_stage_mode()
	var battle := Uw2BattleScene.new(sea_scene)
	battle.ui_host = battle_hud
	battle.setup_battle(game_state.hero_id(), adm)
	battle.draw_panel()
	battle.draw_ships()
	battle_hud.activate_battle(battle)
	var active_id := int(battle.combat.fleet(1).get("flagshipId", 0))
	if active_id == 0:
		active_id = int(battle.combat.fleet(2).get("flagshipId", 0))
	battle.combat.active_ship_id = active_id
	_drive_preview_battle_turn(battle)

func _drive_preview_battle_turn(battle: Uw2BattleScene) -> void:
	while _battle_active and is_inside_tree() and battle_hud.battle == battle:
		var res: Dictionary = await battle_hud.run_player_turn(battle, 0)
		if not _battle_active or battle_hud.battle != battle:
			return
		if int(res.get("shipPtr", 0)) > 0:
			await battle_hud.open_ship_orders(battle, int(res["shipPtr"]))
			continue
		if int(res.get("inspectShipPtr", 0)) > 0:
			await battle_hud.open_battle_info(battle, int(res["inspectShipPtr"]))
			continue
		if int(res.get("cmd", -1)) == 2:
			await battle_hud.open_battle_info(battle, 0)
			continue
		break

func _run_story_duel(person_id: int, hp_arg: Variant = null) -> int:
	var opp_id := person_id if person_id >= 0 else -1
	var opp_rec := game_state.person(opp_id) if opp_id >= 0 else Uw2DuelScene.create_gaiden_intro_opponent()
	var init_hp := int(hp_arg) if (game_state.is_gaiden and hp_arg != null and int(hp_arg) > 0 and int(hp_arg) < 200) else 100
	var frect := ColorRect.new()
	frect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	frect.color = Color(0, 0, 0, 0)
	frect.mouse_filter = Control.MOUSE_FILTER_STOP
	add_child(frect)
	var tw1 := create_tween()
	tw1.tween_property(frect, "color:a", 1.0, 0.25)
	await tw1.finished

	var duel := Uw2DuelScene.new(game_state, rng, audio)
	duel.configure(game_state.hero_person(), game_state.hero_id(), opp_rec, opp_id, Uw2DuelScene.DuelSide.PLAYER, init_hp)
	var modal := Uw2DuelModal.new()
	modal.setup(duel, art, shell)
	add_child(modal)
	move_child(frect, get_child_count() - 1)
	var tw2 := create_tween()
	tw2.tween_property(frect, "color:a", 0.0, 0.22)
	await tw2.finished
	frect.visible = false
	frect.mouse_filter = Control.MOUSE_FILTER_IGNORE

	var hp_res := await modal.run_duel_loop(true)
	frect.visible = true
	frect.mouse_filter = Control.MOUSE_FILTER_STOP
	move_child(frect, get_child_count() - 1)
	var tw3 := create_tween()
	tw3.tween_property(frect, "color:a", 1.0, 0.22)
	await tw3.finished
	modal.queue_free()
	var tw4 := create_tween()
	tw4.tween_property(frect, "color:a", 0.0, 0.22)
	await tw4.finished
	frect.queue_free()
	story_host.last_duel_health = hp_res
	if game_state.is_gaiden and opp_id < 0:
		story_host.last_duel_health = 200 if Uw2DuelScene.is_gaiden_intro_duel_win(hp_res) else 0
	return story_host.last_duel_health

func _run_gaiden_algiers_voyage() -> void:
	world_hud.set_input_locked(true)
	await Uw2GaidenIntroPlayer.play_algiers_voyage(self, game_state, art, messages, audio, prefs, rng)
	sea_scene.teleport_to_port(4)
	_sync_stage_mode()
	world_hud.set_input_locked(story_host.is_locked() or _busy_modal)
	world_hud.sync()

func _show_victory_clear_save_prompt() -> void:
	var veil := ColorRect.new()
	veil.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	veil.color = Color("#06080e")
	veil.mouse_filter = Control.MOUSE_FILTER_STOP
	veil.z_index = 95
	add_child(veil)

	var sh := Uw2WorkbenchShell.show_confirm_modal(
		self,
		"伟大航程的终点",
		messages.message_string(Uw2MessageId.SAVE_AFTER_ENDING),
		"保存通关存档",
		"",
		Callable(),
		Callable(),
		680.0
	)
	sh.z_index = 216
	await sh.closed_modal
	if is_instance_valid(veil):
		veil.queue_free()

func _trigger_ending(code: int) -> void:
	if _busy_modal:
		return
	_busy_modal = true
	shell.auto_pause_depth += 1
	world_hud.set_input_locked(true)
	world_hud.visible = false
	var foc := get_viewport().gui_get_focus_owner() if get_viewport() != null else null
	if foc != null:
		foc.release_focus()
	if audio != null:
		audio.sfx_off()
	var is_rank9 := code == int(Uw2Flags.EndingCode["RANK9"])
	var is_uw2_victory := (not game_state.is_gaiden) and (is_rank9 or (code >= 0 and code <= 5))
	if is_uw2_victory:
		await _show_victory_clear_save_prompt()
		var opts := int(game_state.get_global("options", 0)) & ~int(Uw2Flags.OptionFlag["ENDING_READY"])
		if not is_rank9:
			opts &= ~int(Uw2Flags.OptionFlag["SCENARIO"])
		elif (opts & int(Uw2Flags.OptionFlag["SCENARIO"])) != 0:
			var cc := int(game_state.get_global("commonChap", 0))
			if cc == 0 or cc > 5:
				game_state.set_global("commonChap", 0)
				game_state.set_global("commonSec", 0)
		game_state.set_global("options", opts)
		var save_done := [false]
		Uw2SaveModal.open_save_modal(
			self,
			save_store,
			game_state,
			Callable(),
			func(msg: String) -> void: shell.show_toast(msg),
			func() -> void: save_done[0] = true,
			"save"
		)
		while not save_done[0] and is_inside_tree():
			await get_tree().process_frame
		if audio != null:
			audio.fade_out(0.5)
	elif game_state.is_gaiden and (code == 1 or code == 2 or code == 27):
		if audio != null:
			audio.fade_out(0.5)
	var ep := Uw2EndingPlayer.new()
	ep.setup(game_state, art, audio, gaiden_assets, messages)
	if shell != null:
		shell.visible = false
	add_child(ep)
	await ep.play_ending(code)
	ep.queue_free()
	if shell != null:
		shell.visible = true
	_busy_modal = false
	shell.auto_pause_depth = maxi(0, shell.auto_pause_depth - 1)
	return_to_title_requested.emit()
