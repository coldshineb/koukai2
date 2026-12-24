class_name Uw2AudioManager
extends Node
## Native Godot BGM + SFX manager supporting PS1, CD30, PC98 and Gaiden overlays.

const MAIN_SONGS := {
	0: "ps1_01.mp3", 1: "ps1_23.mp3", 2: "ps1_24.mp3", 3: "ps1_02.mp3",
	4: "ps1_04.mp3", 5: "ps1_06.mp3", 6: "ps1_05.mp3", 7: "ps1_09.mp3",
	8: "ps1_07.mp3", 9: "ps1_08.mp3", 10: "ps1_03.mp3", 11: "ps1_16.mp3",
	12: "ps1_19.mp3", 13: "ps1_20.mp3", 14: "ps1_22.mp3", 15: "ps1_21.mp3",
	16: "ps1_11.mp3", 17: "ps1_14.mp3", 18: "ps1_15.mp3", 19: "ps1_10.mp3",
	20: "ps1_25.mp3", 21: "ps1_13.mp3",
}

const CD30_PACK := {
	0: "cd30/cd30_01.mp3", 2: "cd30/cd30_12.mp3", 3: "cd30/cd30_02.mp3", 4: "cd30/cd30_02.mp3",
	5: "cd30/cd30_03.mp3", 10: "cd30/cd30_09.mp3", 11: "cd30/cd30_06.mp3", 12: "cd30/cd30_05.mp3",
	13: "cd30/cd30_04.mp3", 14: "cd30/cd30_07.mp3", 16: "cd30/cd30_08.mp3", 18: "cd30/cd30_10.mp3",
	19: "cd30/cd30_11.mp3",
}

const PC98_PACK := {
	0: "pc98/pc98_23.mp3", 1: "pc98/pc98_45.mp3", 2: "pc98/pc98_46.mp3", 3: "pc98/pc98_24.mp3",
	4: "pc98/pc98_25.mp3", 5: "pc98/pc98_26.mp3", 6: "pc98/pc98_30.mp3", 7: "pc98/pc98_28.mp3",
	8: "pc98/pc98_27.mp3", 9: "pc98/pc98_29.mp3", 10: "pc98/pc98_31.mp3", 11: "pc98/pc98_36.mp3",
	12: "pc98/pc98_32.mp3", 13: "pc98/pc98_33.mp3", 14: "pc98/pc98_34.mp3", 15: "pc98/pc98_35.mp3",
	16: "pc98/pc98_37.mp3", 17: "pc98/pc98_40.mp3", 18: "pc98/pc98_41.mp3", 19: "pc98/pc98_42.mp3",
	20: "pc98/pc98_44.mp3", 21: "pc98/pc98_38.mp3",
}

const GAIDEN_SONGS := {
	0: "cd30/cd30_02.mp3", 1: "gaiden/gd_01_miranda.mp3", 2: "gaiden/gd_02_salvador.mp3",
	3: "cd30/cd30_04.mp3", 4: "cd30/cd30_05.mp3", 5: "cd30/cd30_06.mp3",
	6: "cd30/cd30_07.mp3", 7: "cd30/cd30_09.mp3", 8: "cd30/cd30_08.mp3",
	9: "cd30/cd30_10.mp3", 10: "cd30/cd30_11.mp3", 11: "cd30/cd30_12.mp3",
	12: "gaiden/gd_12_bad_end.mp3", 13: "gaiden/gd_13_pirate_hq.mp3",
}

const GAIDEN_PS1_PACK := {
	0: "ps1_02.mp3", 3: "ps1_20.mp3", 4: "ps1_19.mp3", 5: "ps1_16.mp3", 6: "ps1_22.mp3",
	7: "ps1_03.mp3", 8: "ps1_11.mp3", 9: "ps1_15.mp3", 10: "ps1_10.mp3", 11: "ps1_24.mp3",
}

const GAIDEN_PC98_PACK := {
	0: "pc98/pc98_24.mp3", 3: "pc98/pc98_33.mp3", 4: "pc98/pc98_32.mp3", 5: "pc98/pc98_36.mp3",
	6: "pc98/pc98_34.mp3", 7: "pc98/pc98_31.mp3", 8: "pc98/pc98_37.mp3", 9: "pc98/pc98_41.mp3",
	10: "pc98/pc98_42.mp3", 11: "pc98/pc98_46.mp3",
}

const UW2_TO_GAIDEN_SONG := {
	1: 11, 2: 11, 3: 0,
	4: 1, 5: 2, 6: 1, 7: 2, 8: 1, 9: 2,
	10: 5, 11: 5, 12: 4, 13: 3, 14: 6,
	16: 8, 17: 8, 18: 9, 19: 10, 20: 8, 21: 12,
}

const LOOPING_FM_SFX := {
	0x0c02: true,
	0x0c5a: true,
	5: true,
	12: true,
}

var pack: String = "ps1"
var bgm_volume: float = 0.8
var sfx_volume: float = 0.8
var bgm_muted: bool = false
var sfx_muted: bool = false
var campaign: String = "uw2"
var current_song: int = -1
var current_is_gaiden: bool = false
var current_track_path: String = ""
var _loop_current: bool = true
var _fade_tween: Tween = null
var _fade_token: int = 0
var _fm_looping: bool = false

const BUS_BGM := &"BGM"
const BUS_SFX := &"SFX"

var _bgm_player: AudioStreamPlayer
var _sfx_player: AudioStreamPlayer
var _fm_sfx_player: AudioStreamPlayer
var _sfx_pool: Array[AudioStreamPlayer] = []
var _sfx_cursor: int = 0
var _bgm_bus_idx: int = -1
var _sfx_bus_idx: int = -1
var _stream_cache: Dictionary = {}

func _ensure_bus(bus_name: StringName) -> int:
	var idx := AudioServer.get_bus_index(bus_name)
	if idx < 0:
		AudioServer.add_bus()
		idx = AudioServer.bus_count - 1
		AudioServer.set_bus_name(idx, bus_name)
		AudioServer.set_bus_send(idx, &"Master")
	return idx

func _ready() -> void:
	_bgm_bus_idx = _ensure_bus(BUS_BGM)
	_sfx_bus_idx = _ensure_bus(BUS_SFX)
	_bgm_player = AudioStreamPlayer.new()
	_bgm_player.bus = BUS_BGM
	add_child(_bgm_player)
	_bgm_player.finished.connect(_on_bgm_finished)
	_fm_sfx_player = AudioStreamPlayer.new()
	_fm_sfx_player.bus = BUS_SFX
	add_child(_fm_sfx_player)
	_fm_sfx_player.finished.connect(_on_fm_sfx_finished)
	for _i in range(8):
		var sp := AudioStreamPlayer.new()
		sp.bus = BUS_SFX
		add_child(sp)
		_sfx_pool.append(sp)
	_sfx_player = _sfx_pool[0]
	_apply_volumes()

func get_bgm_playback_position() -> float:
	if _bgm_player != null and _bgm_player.playing:
		return _bgm_player.get_playback_position()
	return 0.0

func is_bgm_playing() -> bool:
	return _bgm_player != null and _bgm_player.playing

func set_campaign(is_gaiden: bool) -> void:
	campaign = "gaiden" if is_gaiden else "uw2"
	if not is_gaiden:
		current_is_gaiden = false

func apply_prefs(p: Uw2Prefs) -> void:
	var pack_changed := (pack != p.bgm_pack)
	pack = p.bgm_pack
	bgm_volume = p.bgm_volume
	sfx_volume = p.sfx_volume
	bgm_muted = p.bgm_muted
	sfx_muted = p.sfx_muted
	_apply_volumes()
	if pack_changed and current_song >= 0 and _bgm_player != null and _bgm_player.playing:
		var was_loop := _loop_current
		current_track_path = ""
		if current_is_gaiden:
			play_gaiden_song(current_song, was_loop)
		else:
			play_song(current_song, false, was_loop)

func _apply_volumes() -> void:
	if _bgm_bus_idx >= 0:
		AudioServer.set_bus_mute(_bgm_bus_idx, bgm_muted or bgm_volume <= 0.001)
		AudioServer.set_bus_volume_db(_bgm_bus_idx, -80.0 if bgm_volume <= 0.001 else linear_to_db(clampf(bgm_volume, 0.0, 1.0)))
	if _sfx_bus_idx >= 0:
		AudioServer.set_bus_mute(_sfx_bus_idx, sfx_muted or sfx_volume <= 0.001)
		AudioServer.set_bus_volume_db(_sfx_bus_idx, -80.0 if sfx_volume <= 0.001 else linear_to_db(clampf(sfx_volume, 0.0, 1.0)))
	if _bgm_player != null and _fade_tween == null:
		_bgm_player.volume_db = 0.0
	if _fm_sfx_player != null:
		_fm_sfx_player.volume_db = 0.0
	for sp in _sfx_pool:
		if sp != null:
			var sc := float(sp.get_meta("gain_scale", 1.0))
			sp.volume_db = -80.0 if sc <= 0.001 else linear_to_db(clampf(sc, 0.0, 1.0))

func _cancel_fade() -> void:
	_fade_token += 1
	if _fade_tween != null and _fade_tween.is_valid():
		_fade_tween.kill()
	_fade_tween = null

func set_loop(v: bool) -> void:
	_loop_current = v
	if _bgm_player != null and _bgm_player.stream is AudioStreamMP3:
		(_bgm_player.stream as AudioStreamMP3).loop = v

func resolve_track(song_id: int, is_gaiden: bool = false) -> String:
	if is_gaiden:
		if pack == "ps1" and GAIDEN_PS1_PACK.has(song_id):
			return "res://bgm/" + str(GAIDEN_PS1_PACK[song_id])
		if pack == "pc98" and GAIDEN_PC98_PACK.has(song_id):
			return "res://bgm/" + str(GAIDEN_PC98_PACK[song_id])
		if GAIDEN_SONGS.has(song_id):
			return "res://bgm/" + str(GAIDEN_SONGS[song_id])
		return ""
	if pack == "cd30" and CD30_PACK.has(song_id):
		return "res://bgm/" + str(CD30_PACK[song_id])
	if pack == "pc98" and PC98_PACK.has(song_id):
		return "res://bgm/" + str(PC98_PACK[song_id])
	if MAIN_SONGS.has(song_id):
		return "res://bgm/" + str(MAIN_SONGS[song_id])
	return ""

func play_gaiden_song(gd_id: int, loop_track: bool = true) -> void:
	if gd_id == 45 or gd_id == 46:
		fade_out()
		return
	if not GAIDEN_SONGS.has(gd_id):
		return
	var track := resolve_track(gd_id, true)
	if track.is_empty():
		stop_bgm()
		return
	current_song = gd_id
	current_is_gaiden = true
	_loop_current = loop_track and (gd_id != 12)
	_play_resolved_track(track)

func play_song(song_id: int, is_gaiden: bool = false, loop_track: bool = true) -> void:
	if is_gaiden:
		play_gaiden_song(song_id, loop_track)
		return
	if campaign == "gaiden":
		if UW2_TO_GAIDEN_SONG.has(song_id):
			play_gaiden_song(int(UW2_TO_GAIDEN_SONG[song_id]), loop_track)
			return
		if GAIDEN_SONGS.has(song_id):
			play_gaiden_song(song_id, loop_track)
			return
	if song_id == 22 or song_id == 23:
		stop_bgm()
		return
	var track := resolve_track(song_id, false)
	if track.is_empty():
		return
	if song_id <= 0x17:
		current_song = song_id
		current_is_gaiden = false
	_loop_current = loop_track and (song_id != 21)
	_play_resolved_track(track)

func _start_track_now(track: String) -> void:
	current_track_path = track
	var stream := _load_audio_stream(track, _loop_current)
	if stream != null and _bgm_player != null:
		_bgm_player.stream = stream
		_bgm_player.volume_db = 0.0
		_bgm_player.play()

func _play_resolved_track(track: String) -> void:
	if track == current_track_path and _bgm_player != null and _bgm_player.playing and _fade_tween == null:
		set_loop(_loop_current)
		return
	var should_fade := _bgm_player != null and _bgm_player.playing and not current_track_path.is_empty() and current_track_path != track and not bgm_muted and bgm_volume > 0.001 and is_inside_tree() and not Uw2Theme.is_headless()
	_cancel_fade()
	if not should_fade:
		_start_track_now(track)
		return
	var tok := _fade_token
	current_track_path = track
	_fade_tween = create_tween()
	_fade_tween.tween_method(func(v: float) -> void:
		if tok != _fade_token or _bgm_player == null:
			return
		_bgm_player.volume_db = -80.0 if v <= 0.001 else linear_to_db(v)
	, 1.0, 0.0, 0.22)
	_fade_tween.finished.connect(func() -> void:
		if tok != _fade_token:
			return
		_fade_tween = null
		_start_track_now(track)
	)

func fade_out(duration_sec: float = 0.8) -> void:
	if _bgm_player == null or not _bgm_player.playing:
		stop_bgm()
		return
	_cancel_fade()
	var tok := _fade_token
	_loop_current = false
	var start_lin := 1.0
	if bgm_muted or bgm_volume <= 0.001 or duration_sec <= 0.01 or not is_inside_tree():
		stop_bgm()
		return
	_fade_tween = create_tween()
	_fade_tween.tween_method(func(v: float) -> void:
		if tok != _fade_token or _bgm_player == null:
			return
		_bgm_player.volume_db = -80.0 if v <= 0.001 else linear_to_db(v)
	, start_lin, 0.0, duration_sec)
	_fade_tween.finished.connect(func() -> void:
		if tok != _fade_token:
			return
		_fade_tween = null
		current_track_path = ""
		if _bgm_player != null:
			_bgm_player.stop()
			_bgm_player.volume_db = 0.0
	)

func stop_bgm() -> void:
	_cancel_fade()
	current_track_path = ""
	if _bgm_player != null:
		_bgm_player.stop()

const UW2_SFX_TABLE := {
	0x0bc0: "res://bgm/sfx/uw2_0bc0.wav",
	0x0bd6: "res://bgm/sfx/uw2_0bd6.wav",
	0x0bec: "res://bgm/sfx/uw2_0bec.wav",
	0x0c02: "res://bgm/sfx/uw2_0c02.wav",
	0x0c18: "res://bgm/sfx/uw2_0c18.wav",
	0x0c2e: "res://bgm/sfx/uw2_0c2e.wav",
	0x0c44: "res://bgm/sfx/uw2_0c44.wav",
	0x0c5a: "res://bgm/sfx/uw2_0c5a.wav",
	0x0c70: "res://bgm/sfx/uw2_0c70.wav",
	5: "res://bgm/sfx/uw2_0c5a.wav",
	10: "res://bgm/sfx/uw2_0bec.wav",
	12: "res://bgm/sfx/uw2_0c02.wav",
}

func _pick_sfx_player() -> AudioStreamPlayer:
	for sp in _sfx_pool:
		if sp != null and not sp.playing:
			return sp
	if _sfx_pool.is_empty():
		return _sfx_player
	var sp := _sfx_pool[_sfx_cursor % _sfx_pool.size()]
	_sfx_cursor += 1
	return sp

func play_sfx(sfx_id: int) -> void:
	if sfx_muted:
		return
	var p := str(UW2_SFX_TABLE.get(sfx_id, ""))
	if p.is_empty():
		return
	var stream := _load_audio_stream(p, false)
	if stream == null:
		return
	if LOOPING_FM_SFX.has(sfx_id) and _fm_sfx_player != null:
		_fm_looping = true
		_fm_sfx_player.stream = stream
		_fm_sfx_player.volume_db = 0.0
		_fm_sfx_player.play()
		return
	var sp := _pick_sfx_player()
	if sp != null:
		sp.set_meta("gain_scale", 1.0)
		sp.stream = stream
		sp.volume_db = 0.0
		sp.play()

func stop_sfx() -> void:
	_fm_looping = false
	if _fm_sfx_player != null:
		_fm_sfx_player.stop()

func sfx_off() -> void:
	stop_sfx()

func play_gaiden_sfx(sfx_id: int) -> void:
	if sfx_muted:
		return
	var candidates: Array[String] = []
	var gain_scale := 1.0
	if sfx_id == 0 or sfx_id == 27:
		candidates.append("res://bgm/gaiden/gd_inn_sleep.wav")
		gain_scale = 0.5
	else:
		candidates.append("res://bgm/gaiden/sfx/gd_sfx_%d.wav" % sfx_id)
		candidates.append("res://bgm/gaiden/sfx_%02d.wav" % sfx_id)
	for p in candidates:
		var stream := _load_audio_stream(p, false)
		if stream != null:
			var sp := _pick_sfx_player()
			if sp != null:
				sp.set_meta("gain_scale", gain_scale)
				sp.stream = stream
				sp.volume_db = -80.0 if gain_scale <= 0.001 else linear_to_db(clampf(gain_scale, 0.0, 1.0))
				sp.play()
			return

class _JingleSkipGuard extends Node:
	signal done
	var armed: bool = false
	var finished: bool = false

	func trigger() -> void:
		if finished:
			return
		finished = true
		done.emit()

	func _input(ev: InputEvent) -> void:
		if not armed or finished:
			return
		if ev is InputEventMouseButton and (ev as InputEventMouseButton).pressed and (ev as InputEventMouseButton).button_index == MOUSE_BUTTON_LEFT:
			trigger()
		elif ev is InputEventKey and (ev as InputEventKey).pressed and not (ev as InputEventKey).echo:
			var kc := (ev as InputEventKey).keycode
			if kc == KEY_SPACE or kc == KEY_ENTER or kc == KEY_KP_ENTER or kc == KEY_ESCAPE:
				trigger()

func play_jingle_and_wait(res_path: String, max_sec: float = 7.5) -> void:
	if res_path.is_empty() or _bgm_player == null or not is_inside_tree():
		return
	var prev_track := current_track_path
	var prev_loop := _loop_current
	var was_playing := _bgm_player.playing
	stop_bgm()
	var stream := _load_audio_stream(res_path, false)
	if stream != null:
		_bgm_player.stream = stream
		_bgm_player.volume_db = 0.0
		_bgm_player.play()
		var guard := _JingleSkipGuard.new()
		add_child(guard)
		var on_end := func() -> void:
			if is_instance_valid(guard):
				guard.trigger()
		_bgm_player.finished.connect(on_end, CONNECT_ONE_SHOT)
		get_tree().create_timer(0.35).timeout.connect(func() -> void:
			if is_instance_valid(guard):
				guard.armed = true
		, CONNECT_ONE_SHOT)
		get_tree().create_timer(max_sec).timeout.connect(on_end, CONNECT_ONE_SHOT)
		await guard.done
		if _bgm_player != null and _bgm_player.finished.is_connected(on_end):
			_bgm_player.finished.disconnect(on_end)
		if is_instance_valid(guard):
			guard.queue_free()
		if _bgm_player != null:
			_bgm_player.stop()
	if was_playing and not prev_track.is_empty():
		_loop_current = prev_loop
		_play_resolved_track(prev_track)

func _on_bgm_finished() -> void:
	if _loop_current and not current_track_path.is_empty() and _bgm_player != null and _fade_tween == null:
		_bgm_player.play()

func _on_fm_sfx_finished() -> void:
	if _fm_looping and not sfx_muted and _fm_sfx_player != null and _fm_sfx_player.stream != null:
		_fm_sfx_player.play()

func _load_audio_stream(res_path: String, want_loop: bool = false) -> AudioStream:
	if _stream_cache.has(res_path):
		var cached: AudioStream = _stream_cache[res_path]
		if cached is AudioStreamMP3:
			(cached as AudioStreamMP3).loop = want_loop
		return cached
	if ResourceLoader.exists(res_path):
		var res := ResourceLoader.load(res_path)
		if res is AudioStreamMP3:
			var dup := res.duplicate() as AudioStreamMP3
			dup.loop = want_loop
			_stream_cache[res_path] = dup
			return dup
		if res is AudioStream:
			_stream_cache[res_path] = res
			return res
	if FileAccess.file_exists(res_path) and res_path.ends_with(".mp3"):
		var bytes := FileAccess.get_file_as_bytes(res_path)
		var mp3 := AudioStreamMP3.new()
		mp3.data = bytes
		mp3.loop = want_loop
		_stream_cache[res_path] = mp3
		return mp3
	return null

func preload_song(song_id: int, is_gaiden: bool = false) -> void:
	var track := resolve_track(song_id, is_gaiden)
	if not track.is_empty():
		_load_audio_stream(track, true)
