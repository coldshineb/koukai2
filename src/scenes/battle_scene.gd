class_name Uw2BattleScene
extends RefCounted
## Full 52x48 Hex Naval Battle engine.

const UNSET := 0xFF
const BATTLE_SHIP_T_ROW := [0, 0, 0, 0, 0, 0, 10, 0, 0, 0, 0, 10, 9, 0, 0, 0, 10, 9, 8, 0, 0, 10, 9, 8, 7]

signal redraw_requested
signal message_changed(text: String)
signal duel_requested(player_challenged: int, target_ship_id: int)
signal ending_requested(ending_code: int)

var sea: Uw2SeaScene
var st: Uw2GameState
var msgs: Uw2Messages
var audio: Uw2AudioManager
var rng: Uw2Rng
var prefs: Uw2Prefs
var coast: Dictionary

var combat: Uw2BattleState
var marks: Dictionary = {} # "x,y" -> int
var unmanned_cells: Dictionary = {} # "x,y" -> true
var pick_active: bool = false
var pick_cursor: int = 0
var cam_override: Variant = null # Vector2 or null
var hover_ship: int = 0
var selected_ship: int = 0
var fx: Dictionary = {"ball": null, "impact": null, "board": null}
var wide_msg: String = ""
var msg_bar_on: bool = false
var fast_mode: bool = false
var sea_fortress_mode: bool = false
var on_pre_battle_notice: Callable = Callable()
var on_enter_battle_stage: Callable = Callable()

# UI callback delegates wired by Uw2BattleHud / GameSession
var ui_host: Variant = null

func _init(p_sea: Uw2SeaScene) -> void:
	sea = p_sea
	st = p_sea.st
	msgs = p_sea.msgs
	audio = p_sea.audio
	rng = p_sea.rng
	prefs = p_sea.prefs
	coast = Uw2BattleData.coast_by_mask()
	combat = Uw2BattleState.new()

func _rnd(n: int) -> int:
	return rng.random(n) if (rng != null and n > 0) else 0

func hero_fleet() -> int:
	return sea.hero_fleet_ref

func pos(B: int) -> Vector2i:
	var p := int(combat.ship(B).get("cell", 0))
	@warning_ignore("integer_division")
	return Vector2i(p % Uw2BattleState.BATTLE_WIDTH, int(p / Uw2BattleState.BATTLE_WIDTH))

func map_at(x: int, y: int) -> int:
	return y * Uw2BattleState.BATTLE_WIDTH + x

func in_map(x: int, y: int) -> bool:
	return x >= 0 and x < Uw2BattleState.BATTLE_WIDTH and y >= 0 and y < Uw2BattleState.BATTLE_HEIGHT

func in_view(x: int, y: int) -> bool:
	var ox := combat.camera.x
	var oy := combat.camera.y
	return ox <= x and ox + Uw2BattleState.BATTLE_VIEW_COLS > x and oy <= y and oy + Uw2BattleState.BATTLE_VIEW_ROWS > y

func side(B: int) -> int:
	return int(combat.ship(B).get("affiliation", 0)) >> 4

func enemy_side(B: int) -> int:
	return 2 - (side(B) & 1)

func is_own_battle_ship(ptr: int) -> bool:
	if ptr <= 0:
		return false
	var cur_side := combat.active_fleet_id
	if cur_side <= 0:
		return false
	var cur := int(combat.fleet(cur_side).get("flagshipId", 0))
	var guard := 0
	while cur > 0 and guard < 64:
		if cur == ptr:
			return true
		cur = int(combat.ship(cur).get("nextShipId", 0))
		guard += 1
	return false

func _msg(id: int, args: Array = []) -> String:
	return msgs.message_string(id, args) if msgs != null else ""

func _nation_name(n_idx: int) -> String:
	var n := clampi(n_idx, 0, Uw2NameCatalog.COUNTRIES.size() - 1)
	return str(Uw2NameCatalog.COUNTRIES[n])

func _set_msg(text: String) -> void:
	wide_msg = text
	message_changed.emit(text)

func msg_area() -> void:
	wide_msg = ""
	msg_bar_on = true
	message_changed.emit("")

func status() -> void:
	msg_bar_on = false

func redraw() -> void:
	marks.clear()
	draw_ships()
	redraw_requested.emit()

func mark(x: int, y: int, t: int) -> void:
	marks["%d,%d" % [x, y]] = t

func mv_fill(val: int) -> void:
	combat.movement.fill(val)

func _wait_ticks(ticks: int) -> void:
	if fast_mode or ui_host == null or not ui_host.has_method("wait_ticks"):
		return
	await ui_host.wait_ticks(ticks)

func _prompt_story(title: String, text: String, pic_id: int = -1, portrait_pid: int = -1) -> void:
	if fast_mode or ui_host == null or not ui_host.has_method("show_story_notice"):
		return
	await ui_host.show_story_notice(title, text, pic_id, portrait_pid)

func _prompt_yes_no(title: String, text: String, portrait_pid: int = -1) -> bool:
	if fast_mode or ui_host == null or not ui_host.has_method("confirm_prompt"):
		return false
	return bool(await ui_host.confirm_prompt(title, text, portrait_pid))

func _prompt_popup(title: String, text: String, opts: Array, portrait_pid: int = -1) -> int:
	if fast_mode or ui_host == null or not ui_host.has_method("popup_prompt"):
		return 0
	return int(await ui_host.popup_prompt(title, text, opts, portrait_pid))

# ==================== Setup ====================

func run_engagement(attacker: int, defender: int, attacker_ally: int = -1, defender_ally: int = -1) -> int:
	var hero := st.hero_id()
	var enemy := defender if hero == attacker else attacker
	Uw2StoryBusiness.set_common_battle_target(st, enemy)
	Uw2StoryBusiness.set_hero_battle_target(st, enemy)
	combat.end_reason = Uw2BattleState.BattleEndReason["ONGOING"]
	var ally := {"a": attacker_ally, "d": defender_ally}
	if not sea_fortress_mode:
		await _allies(attacker, defender, ally)
	var total_dur := await _open(attacker, defender, int(ally["a"]), int(ally["d"]))
	if total_dur >= 0 and combat.end_reason == Uw2BattleState.BattleEndReason["ONGOING"]:
		await main_loop()
	await _after(maxi(0, total_dur), enemy)
	return combat.end_reason

func _allies(attacker: int, defender: int, ally: Dictionary) -> void:
	if (int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]) == 6:
		return
	var near := sea.near_admirals(2)
	@warning_ignore("integer_division")
	var na := int(int(st.person(attacker).get("fleet", 0)) / 10)
	@warning_ignore("integer_division")
	var nd := int(int(st.person(defender).get("fleet", 0)) / 10)
	for p in near:
		if p == defender or p == attacker: continue
		var r := st.person(p)
		var f := int(r.get("fleet", 0))
		if (f % 10) < 5: continue
		var mid := 0
		@warning_ignore("integer_division")
		var fnat := int(f / 10)
		if int(ally["d"]) < 0 and fnat == nd:
			ally["d"] = p; mid = 0x30B
		elif int(ally["a"]) < 0 and fnat == na:
			ally["a"] = p; mid = 0x30C
		else:
			continue
		var gn := Uw2TextUtil.clean_text(str(r.get("givenName", "")))
		var fn := Uw2TextUtil.clean_text(str(r.get("familyName", "")))
		if not fast_mode and on_pre_battle_notice.is_valid():
			await on_pre_battle_notice.call(gn, _msg(mid, [gn, fn]), p)
		else:
			await _prompt_story(gn, _msg(mid, [gn, fn]), -1, p)

func _open(attacker: int, defender: int, attacker_ally: int, defender_ally: int) -> int:
	if audio != null:
		audio.play_song(0x10, false)
	var total_dur := setup_battle(attacker, defender, attacker_ally, defender_ally)
	draw_panel()
	marks.clear()
	redraw_requested.emit()
	if on_enter_battle_stage.is_valid():
		await on_enter_battle_stage.call(self)
	if ui_host != null and ui_host.has_method("activate_battle"):
		ui_host.activate_battle(self)
	var common_event := 0
	var sr: Uw2StoryRunner = sea.port_scene.story_runner if sea.port_scene != null else null
	if sr != null and not sea_fortress_mode:
		var ws_pre := Uw2StoryBusiness.get_work_state(st)
		if sr.check_trigger(Uw2StoryAdapter.ENV_HERO, 0xA1, int(ws_pre["heroBattleTarget"])):
			if await sr.run_matched() == 0:
				combat.end_reason = Uw2BattleState.BattleEndReason["CANCELLED"]
				return -1
		if sr.check_trigger(Uw2StoryAdapter.ENV_COMMON, 0xA1, int(ws_pre["commonBattleTarget"])):
			common_event = 1
			if await sr.run_matched() == 0:
				combat.end_reason = Uw2BattleState.BattleEndReason["CANCELLED"]
				return -1
	var ws_after_open := Uw2StoryBusiness.get_work_state(st)
	if not sea_fortress_mode and int(ws_after_open["commonEvent"]) == 0 and int(ws_after_open["heroEvent"]) == 0 and await _parley(common_event):
		return -1
	await _desert()
	draw_ships()
	combat.duel_health = 100
	combat.duel_opponent_ref = 0
	redraw_requested.emit()
	return total_dur

func setup_battle(attacker: int, defender: int, attacker_ally: int = -1, defender_ally: int = -1) -> int:
	var hero := st.hero_id()
	combat.fleet(1)["admiralId"] = attacker
	combat.fleet(2)["admiralId"] = defender
	combat.fleet(3)["admiralId"] = attacker_ally if attacker_ally >= 0 else Uw2Flags.EMPTY_SLOT
	combat.fleet(4)["admiralId"] = defender_ally if defender_ally >= 0 else Uw2Flags.EMPTY_SLOT
	combat.player_attacks = 1 if (hero == attacker or hero == attacker_ally) else 0
	var total := _sides()
	make_map()
	place()
	view_origin()
	return total

func _sides() -> int:
	var total := 0
	combat.enemy_strength = 0
	combat.friendly_strength = 0
	var a_atk := combat.player_attacks
	for k in range(4):
		var E := k + 1
		var adm := int(combat.fleet(E).get("admiralId", Uw2Flags.EMPTY_SLOT))
		if adm != Uw2Flags.EMPTY_SLOT:
			var f_idx := int(st.person(adm).get("fleet", 0))
			var F := st.fleet(f_idx)
			combat.fleet(E)["fleetRef"] = f_idx
			Uw2WorldHelpers.update_fleet_strength(F)
			var mine := (a_atk != 0 and (k & 1) == 0) or (a_atk == 0 and (k & 1) != 0)
			if mine:
				combat.friendly_strength += int(F.get("strength", 0))
			else:
				combat.enemy_strength += int(F.get("strength", 0))
			combat.fleet(E)["shipCount"] = _setup_fleet_ships(E, k)
			combat.fleet(E)["currentShipId"] = int(combat.fleet(E).get("flagshipId", 0))
			total += _crew_sum(E)
		else:
			combat.fleet(E)["fleetRef"] = -1
			combat.fleet(E)["shipCount"] = 0
			combat.fleet(E)["flagshipId"] = 0
			combat.fleet(E)["currentShipId"] = 0
	return total

func _crew_sum(E: int) -> int:
	var total := 0
	var ship := int(combat.fleet(E).get("flagshipId", 0))
	if ship <= 0 or (int(combat.ship(ship).get("affiliation", 0)) & Uw2BattleState.Affiliation["PLAYER_SIDE"]) != 0:
		return 0
	while ship != 0:
		var sv := Uw2WorldHelpers.ship_slot_by_ref(st, int(combat.ship(ship).get("slotRef", 0)))
		total += int(sv.get("maxDurability", 0))
		ship = int(combat.ship(ship).get("nextShipId", 0))
	return total

func _setup_fleet_ships(E: int, k: int) -> int:
	var f_idx := int(combat.fleet(E).get("fleetRef", -1))
	var F := st.fleet(f_idx)
	var a_atk := combat.player_attacks
	var hf := hero_fleet()
	var ship := 1 + 10 * k
	var first := 1
	var cnt := 0
	var mine := (a_atk != 0 and (k & 1) == 0) or (a_atk == 0 and (k & 1) != 0)
	var fl_bits := (Uw2BattleState.Affiliation["PLAYER_SIDE"] if f_idx == hf else (Uw2BattleState.Affiliation["PLAYER_SIDE"] | Uw2BattleState.Affiliation["REINFORCEMENT"])) if mine else (Uw2BattleState.Affiliation["REINFORCEMENT"] if k >= 2 else 0)
	for i in range(10):
		var S := Uw2WorldHelpers.fleet_ship_slot(F, i)
		var sh := combat.ship(ship)
		if (int(S.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			var cap := int(st.crew_slot(i).get("captain", st.hero_id())) if f_idx == hf else int(combat.fleet(E).get("admiralId", 0))
			var slot_ref := f_idx * 10 + i + 1
			sh["affiliation"] = (k << 4) | fl_bits | i
			sh["captainRef"] = cap
			sh["slotRef"] = slot_ref
			sh["cell"] = 0
			sh["targetId"] = 0
			sh["nextShipId"] = 0
			sh["direction"] = 0
			sh["momentum"] = 0
			if f_idx == hf:
				var crew_s := st.crew_slot(i)
				sh["morale"] = maxi(0, 100 - int(crew_s.get("navRatio", 25)) - int(crew_s.get("lookRatio", 50)))
			else:
				var sr := st.ship(int(S.get("ship", 0)))
				sh["morale"] = 25 if (int(sr.get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) != 0 else 50
			_init_ship_stats(ship, E, first)
			sh["orders"] = _init_ship_flags(ship)
			first = 0
			cnt += 1
		else:
			sh["affiliation"] = 0; sh["captainRef"] = 0; sh["slotRef"] = 0; sh["cell"] = 0; sh["targetId"] = 0
			sh["nextShipId"] = 0; sh["direction"] = 0; sh["momentum"] = 0; sh["orders"] = 0; sh["ammo"] = 0
			sh["hitByDistance"] = [0, 0, 0, 0, 0]; sh["range"] = 0; sh["power"] = 0
		ship += 1
	_chain(E, k)
	return cnt

func hero_slot_index(B: int) -> int:
	var s_ref := int(combat.ship(B).get("slotRef", 0))
	var hf := hero_fleet()
	if s_ref <= 0:
		return 0
	return (s_ref - hf * 10 - 1) if (s_ref - 1) >= hf * 10 and (s_ref - 1) < (hf + 1) * 10 else 0

func _init_ship_stats(ship: int, E: int, first: int) -> void:
	var sh := combat.ship(ship)
	var slot := Uw2WorldHelpers.ship_slot_by_ref(st, int(sh.get("slotRef", 0)))
	var mul := 2
	if int(combat.fleet(E).get("fleetRef", -1)) == hero_fleet():
		sh["ammo"] = int(st.crew_slot(hero_slot_index(ship)).get("ammo", 0))
		mul = 3
	else:
		var r := st.ship(int(slot.get("ship", 0)))
		var type_id := int(r.get("type", 0))
		@warning_ignore("integer_division")
		var b1 := int(int(st.ship_type(type_id).get("maxGuns", 0)) / 5)
		var f := int(st.person(int(sh.get("captainRef", 0))).get("fleet", 0))
		if st.is_gaiden and Uw2GaidenFortress.is_sea_fortress_type(type_id):
			sh["ammo"] = (maxi(10, b1) + _rnd(maxi(1, b1))) if int(slot.get("guns", 0)) > 0 else 0
		else:
			sh["ammo"] = b1 if ((f % 10 == 0 or f % 10 >= 5) and (int(r.get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) != 0) else 0
			sh["ammo"] = int(sh["ammo"]) + _rnd(b1)
		mul = 3 if first != 0 else 2
	var c_idx := int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]
	var cg: Dictionary = Uw2BattleData.cannon_gunnery(c_idx, st.is_gaiden)
	var rng_v := int(cg["range"])
	var hscale := int(cg["hitScale"])
	sh["range"] = rng_v
	var row := maxi(rng_v - 1, 0)
	var hbd := [0, 0, 0, 0, 0]
	for i in range(5):
		hbd[i] = int(BATTLE_SHIP_T_ROW[5 * row + i]) * hscale
	sh["hitByDistance"] = hbd
	var P := st.person(int(sh.get("captainRef", 0)))
	var a := int(P.get("battleLevel", 1))
	var stats: Array = P.get("stats", [])
	var b := int(stats[5]) if stats.size() > 5 else 50
	@warning_ignore("integer_division")
	sh["power"] = int((int(a * b / 100) + (b >> 1)) * mul / 3)

func _init_ship_flags(ship: int) -> int:
	var sh := combat.ship(ship)
	var slot := Uw2WorldHelpers.ship_slot_by_ref(st, int(sh.get("slotRef", 0)))
	var r := st.ship(int(slot.get("ship", 0)))
	var type_id := int(r.get("type", 0))
	if st.is_gaiden and Uw2GaidenFortress.is_sea_fortress_type(type_id):
		return Uw2BattleState.ShipOrder["ATTACK"] | (Uw2BattleState.ShipOrder["GUNNERY"] if int(sh.get("ammo", 0)) > 0 else 0)
	var P := st.person(int(sh.get("captainRef", 0)))
	var stats: Array = P.get("stats", [])
	var cour := int(stats[4]) if stats.size() > 4 else 50
	var v: int = Uw2BattleState.ShipOrder["ATTACK"] if _rnd(50) > cour else (Uw2BattleState.ShipOrder["ATTACK"] | Uw2BattleState.ShipOrder["OFFENSIVE"])
	if int(sh.get("ammo", 0)) > 0 and (int(r.get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) != 0:
		v |= Uw2BattleState.ShipOrder["GUNNERY"]
	var f := int(P.get("fleet", 0))
	@warning_ignore("integer_division")
	if (f % 10) != 0 and int(f / 10) != 6 and (f % 10) < 5:
		v |= Uw2BattleState.ShipOrder["RETREAT"]
	return v

func _chain(E: int, k: int) -> void:
	var hero := st.hero_id()
	var base := 1 + 10 * k
	var list: Array[int] = []
	var flag := 0
	var best := 0
	var f_idx := int(combat.fleet(E).get("fleetRef", -1))
	for i in range(10):
		var ship := base + i
		var s_ref := int(combat.ship(ship).get("slotRef", 0))
		if s_ref <= 0: continue
		var slot := Uw2WorldHelpers.ship_slot_by_ref(st, s_ref)
		if (int(slot.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]: continue
		list.append(i)
		if f_idx == hero_fleet():
			if int(st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT)) == hero:
				flag = i
		elif int(slot.get("maxDurability", 0)) > best:
			flag = i; best = int(slot.get("maxDurability", 0))
	if list.is_empty():
		combat.fleet(E)["flagshipId"] = 0
		return
	if not list.has(flag):
		flag = list[0]
	var head := base + flag
	combat.fleet(E)["flagshipId"] = head
	combat.ship(head)["orders"] = Uw2BattleState.ShipOrder["ATTACK"] | Uw2BattleState.ShipOrder["FLAGSHIP"]
	var ship := head
	var j := 0
	while j < list.size():
		if list[j] == flag:
			j += 1
			continue
		var nxt := base + list[j]
		combat.ship(ship)["nextShipId"] = nxt
		ship = nxt
		j += 1
	combat.ship(ship)["nextShipId"] = 0
	var n := 0
	var cur := head
	while cur != 0:
		combat.ship(cur)["affiliation"] = (int(combat.ship(cur)["affiliation"]) & ~Uw2BattleState.Affiliation["INDEX_MASK"]) | n
		n += 1
		cur = int(combat.ship(cur).get("nextShipId", 0))

func make_map() -> void:
	var f1 := st.fleet(int(combat.fleet(2).get("fleetRef", 0)))
	var grid_x := (int(f1.get("x", 0)) % 720) - sea.buf_origin_x - 2
	var grid_y := (int(f1.get("y", 0)) % 1080) - sea.buf_origin_y - 2
	var g := PackedByteArray(); g.resize(36)
	for row in range(6):
		for col in range(6):
			var bx := clampi(grid_x + col, 0, Uw2SeaMap.SEA_BUF_W - 1)
			var by := clampi(grid_y + row, 0, Uw2SeaMap.SEA_BUF_W - 1)
			var tile := int(sea.sea_buf[by * Uw2SeaMap.SEA_BUF_W + bx])
			g[row * 6 + col] = Uw2BattleState.BattleCell["LAND"] if tile >= Uw2SeaMap.SeaTile["LAND_MIN"] else 1
	for dy in range(6):
		for dx in range(6):
			var gv := g[dy * 6 + dx]
			for r in range(dy * 8, (dy + 1) * 8):
				for c in range(dx * 8 + 2, dx * 8 + 10):
					combat.terrain[r * Uw2BattleState.BATTLE_WIDTH + c] = gv
	for row in range(6):
		for col in range(6):
			if (g[row * 6 + col] & Uw2BattleState.BattleCell["BLOCKED"]) != 0:
				continue
			var x0 := maxi(0, col * 8 - 4) + 2; var x1 := mini(48, col * 8 + 12) + 2
			var y0 := maxi(0, row * 8 - 4); var y1 := mini(48, row * 8 + 12)
			for y in range(y0, y1):
				for x in range(x0, x1):
					@warning_ignore("integer_division")
					var gi := int(y / 8) * 6 + int(x / 8)
					var cell := int(g[gi]) if gi >= 0 and gi < g.size() else 0
					combat.terrain[y * Uw2BattleState.BATTLE_WIDTH + x] = 0 if ((cell & Uw2BattleState.BattleCell["BLOCKED"]) != 0 and _rnd(2) != 0) else 1
	for y in range(Uw2BattleState.BATTLE_HEIGHT):
		var r := y * Uw2BattleState.BATTLE_WIDTH
		combat.terrain[r + 1] = combat.terrain[r + 2]; combat.terrain[r] = combat.terrain[r + 2]
		combat.terrain[r + Uw2BattleState.BATTLE_WIDTH - 2] = combat.terrain[r + Uw2BattleState.BATTLE_WIDTH - 3]
		combat.terrain[r + Uw2BattleState.BATTLE_WIDTH - 1] = combat.terrain[r + Uw2BattleState.BATTLE_WIDTH - 3]
	_coast_tiles()
	_setup_wind()

func _coast_tiles() -> void:
	for y in range(Uw2BattleState.BATTLE_HEIGHT):
		for x in range(Uw2BattleState.BATTLE_WIDTH):
			if (combat.terrain[map_at(x, y)] & Uw2BattleState.BattleCell["BLOCKED"]) == 0:
				continue
			var m := 0; var bit := 0x80
			for ny in range(y - 1, y + 2):
				var yy := clampi(ny, 0, Uw2BattleState.BATTLE_HEIGHT - 1)
				for nx in range(x - 1, x + 2):
					var xx := clampi(nx, 0, Uw2BattleState.BATTLE_WIDTH - 1)
					if ny == y and nx == x: continue
					if (combat.terrain[yy * Uw2BattleState.BATTLE_WIDTH + xx] & Uw2BattleState.BattleCell["BLOCKED"]) == 0:
						m |= bit
					bit >>= 1
			if coast.has(m):
				combat.terrain[map_at(x, y)] = int(coast[m])

func _setup_wind() -> void:
	combat.wind_str = _rnd(8) + 1
	@warning_ignore("integer_division")
	var dir := int(floorf(float(_rnd(8) * 5) / 7.0))
	combat.wind_dir = dir
	for d in range(dir, dir + 6):
		var v := (dir - d + 7) if (d - dir > 3) else (d - dir + 1)
		combat.wind_dir_costs[d % 6] = v

func is_fortress_fleet(E: int) -> bool:
	if not st.is_gaiden:
		return false
	var flag := int(combat.fleet(E).get("flagshipId", 0))
	if flag == 0:
		return false
	var slot_ref := int(combat.ship(flag).get("slotRef", 0))
	if slot_ref <= 0:
		return false
	var sv := Uw2WorldHelpers.ship_slot_by_ref(st, slot_ref)
	return Uw2GaidenFortress.is_sea_fortress_type(int(st.ship(int(sv.get("ship", 0))).get("type", 0)))

func place() -> void:
	var b1 := st.fleet(int(combat.fleet(2).get("fleetRef", 0)))
	var x0 := int(b1.get("x", 0)); var y0 := int(b1.get("y", 0))
	var fort_def := is_fortress_fleet(2)
	var order: Array = [1, 0, 2, 3] if fort_def else [0, 1, 2, 3]
	for k in order:
		var E := int(k) + 1
		var f_ref := int(combat.fleet(E).get("fleetRef", -1))
		if f_ref < 0: continue
		_side_dir(E)
		if fort_def and E == 2:
			_place_side(E, 26, 24)
			continue
		if fort_def and E == 1:
			_place_side(E, 26, 30)
			continue
		var F := st.fleet(f_ref)
		var gx := clampi(int(F.get("x", 0)) - x0 + 2, 0, 4)
		var gy := clampi(int(F.get("y", 0)) - y0 + 2, 0, 4)
		_place_side(E, gx * 8 + 10, (gy + 1) * 8)

func _side_dir(E: int) -> void:
	var f_ref := int(combat.fleet(E).get("fleetRef", -1))
	@warning_ignore("integer_division")
	var d := int(5 * int(st.fleet(f_ref).get("dir", 0)) / 7) % 6
	var ship := int(combat.fleet(E).get("flagshipId", 0))
	while ship != 0:
		combat.ship(ship)["direction"] = d
		ship = int(combat.ship(ship).get("nextShipId", 0))

func _place_side(E: int, cx: int, cy: int) -> void:
	var ship := int(combat.fleet(E).get("flagshipId", 0))
	if ship == 0: return
	var flag_slot := Uw2WorldHelpers.ship_slot_by_ref(st, int(combat.ship(ship).get("slotRef", 0)))
	var is_fort := st.is_gaiden and not flag_slot.is_empty() and Uw2GaidenFortress.is_sea_fortress_type(int(st.ship(int(flag_slot.get("ship", 0))).get("type", 0)))
	if is_fort:
		var x := clampi(cx, 4, 46) & ~1
		var y := clampi(cy, 4, 38)
		var hero_y := y + 6
		for sy in range(maxi(1, y - 4), mini(Uw2BattleState.BATTLE_HEIGHT - 2, hero_y + 5) + 1):
			for sx in range(maxi(1, x - 5), mini(Uw2BattleState.BATTLE_WIDTH - 2, x + 5) + 1):
				if dist(x, y, sx, sy) > 3 and dist(x, hero_y, sx, sy) > 4:
					continue
				var q0 := Uw2BattleState.BATTLE_WIDTH * sy + sx
				if (combat.terrain[q0] & (Uw2BattleState.BattleCell["SIDE_A"] | Uw2BattleState.BattleCell["SIDE_B"])) == 0:
					combat.terrain[q0] = 1
		_coast_tiles()
		var bit := Uw2BattleState.BattleCell["SIDE_A"] << (side(ship) & 1)
		var part_idx := 0
		while ship != 0:
			var off: Vector2i = Uw2GaidenFortress.SEA_FORTRESS_HEX_OFFSETS[part_idx] if part_idx < Uw2GaidenFortress.SEA_FORTRESS_HEX_OFFSETS.size() else Vector2i.ZERO
			var sx := clampi(x + off.x, 1, 50)
			var sy := clampi(y + off.y, 1, 46)
			var q := Uw2BattleState.BATTLE_WIDTH * sy + sx
			combat.ship(ship)["cell"] = q
			combat.terrain[q] = 1 | bit
			part_idx += 1
			ship = int(combat.ship(ship).get("nextShipId", 0))
		return
	var x := cx; var y := cy
	var tries := 0
	while (not in_map(x, y) or (combat.terrain[map_at(x, y)] & Uw2BattleState.BattleCell["OCCUPIED"]) != 0) and tries < 400:
		x = _rnd(16) + cx - 8; y = _rnd(16) + cy - 8; tries += 1
	if not in_map(x, y) or (combat.terrain[map_at(x, y)] & Uw2BattleState.BattleCell["OCCUPIED"]) != 0:
		for yy in range(Uw2BattleState.BATTLE_HEIGHT):
			for xx in range(Uw2BattleState.BATTLE_WIDTH):
				if (combat.terrain[map_at(xx, yy)] & Uw2BattleState.BattleCell["OCCUPIED"]) == 0:
					x = xx; y = yy; break
			if in_map(x, y) and (combat.terrain[map_at(x, y)] & Uw2BattleState.BattleCell["OCCUPIED"]) == 0:
				break
	var p := Uw2BattleState.BATTLE_WIDTH * y + x
	combat.ship(ship)["cell"] = p
	var bit := Uw2BattleState.BattleCell["SIDE_A"] << (side(ship) & 1)
	combat.terrain[p] |= bit
	ship = int(combat.ship(ship).get("nextShipId", 0))
	var guard := 0
	while ship != 0 and guard < 800:
		guard += 1
		var sx := _rnd(8) + x - 4; var sy := _rnd(8) + y - 4
		if not in_map(sx, sy) or (combat.terrain[map_at(sx, sy)] & Uw2BattleState.BattleCell["OCCUPIED"]) != 0:
			continue
		var q := Uw2BattleState.BATTLE_WIDTH * sy + sx
		combat.ship(ship)["cell"] = q
		combat.terrain[q] |= bit
		ship = int(combat.ship(ship).get("nextShipId", 0))

func view_origin() -> void:
	for k in range(4):
		var E := k + 1
		if int(combat.fleet(E).get("fleetRef", -1)) == hero_fleet():
			view_for(int(combat.fleet(E).get("flagshipId", 0)))

func view_for(B: int) -> void:
	cam_override = null
	var p := pos(B)
	var cx := 0
	var cy := 0
	if p.x > 6:
		cx = mini(p.x - 6, Uw2BattleState.BATTLE_WIDTH - Uw2BattleState.BATTLE_VIEW_COLS)
	if p.y > 6:
		cy = mini(p.y - 6, Uw2BattleState.BATTLE_HEIGHT - Uw2BattleState.BATTLE_VIEW_ROWS)
	combat.camera = Vector2i(cx, cy)

func draw_panel() -> void:
	status()
	msg_area()

func draw_ships() -> void:
	for k in range(4):
		var ship := int(combat.fleet(k + 1).get("flagshipId", 0))
		while ship != 0:
			var p := pos(ship)
			if in_view(p.x, p.y):
				var sv := Uw2WorldHelpers.ship_slot_by_ref(st, int(combat.ship(ship).get("slotRef", 0)))
				if int(sv.get("durability", 0)) > 0 and (int(combat.ship(ship).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0 and int(sv.get("crew", 0)) > 0:
					msg_bar_on = false
			ship = int(combat.ship(ship).get("nextShipId", 0))

# ==================== Rules & Hex Math ====================

func nb(p: int, d: int) -> Vector2i:
	var x := p % Uw2BattleState.BATTLE_WIDTH
	@warning_ignore("integer_division")
	var y := int(p / Uw2BattleState.BATTLE_WIDTH)
	var n: Dictionary = Uw2BattleData.HEX_NEIGHBORS[d % 6]
	return Vector2i(x + int(n["dx"]), y + (int(n["even"]) if (x % 2) == 0 else int(n["odd"])))

func dist(x: int, y: int, tx: int, ty: int) -> int:
	var ay := (x % 2) + y * 2
	var by := (tx % 2) + ty * 2
	var dx := absi(tx - x)
	var dy := absi(ay - by)
	var a := (dx if dy < dx else dy) + dx
	return (a - (-1 if a < 0 else 0)) >> 1

func dist_to(B: int, x: int, y: int) -> int:
	var p := pos(B)
	return dist(p.x, p.y, x, y)

func ship_dist(A: int, B: int) -> int:
	var pa := pos(A); var pb := pos(B)
	return dist(pa.x, pa.y, pb.x, pb.y)

func arc(x: int, y: int, rng_v: int, tx: int, ty: int, dir: int) -> bool:
	var ay := (x % 2) + y * 2
	var by := (tx % 2) + ty * 2
	var dx := absi(tx - x)
	var dy := absi(by - ay)
	var d := dx if dy < dx else (((dy + dx) - (-1 if (dy + dx) < 0 else 0)) >> 1)
	if d > rng_v or d == 1:
		return false
	match dir % 3:
		0: return dy <= dx
		1:
			if dy < dx: return false
			if x >= tx and by <= ay: return true
			if tx < x or by < ay: return false
			return true
		2:
			if dy < dx: return false
			if x >= tx and by >= ay: return true
			if tx < x or by > ay: return false
			return true
	return false

func in_range(B: int, x: int, y: int, tx: int, ty: int, dir: int) -> bool:
	var sh := combat.ship(B)
	return int(sh.get("ammo", 0)) > 0 and arc(x, y, int(sh.get("range", 0)), tx, ty, dir)

func edge_sea(x: int, y: int) -> bool:
	if x != 0 and y != 0 and x != Uw2BattleState.BATTLE_WIDTH - 1 and y != Uw2BattleState.BATTLE_HEIGHT - 1:
		return false
	return (combat.terrain[map_at(x, y)] & Uw2BattleState.BattleCell["BLOCKED"]) == 0

func alive(B: int) -> bool:
	if B <= 0: return false
	var s_ref := int(combat.ship(B).get("slotRef", 0))
	if s_ref <= 0: return false
	var sv := Uw2WorldHelpers.ship_slot_by_ref(st, s_ref)
	return int(sv.get("crew", 0)) != 0 and int(sv.get("durability", 0)) != 0 and (int(combat.ship(B).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0

func erase(B: int) -> void:
	var p := pos(B)
	combat.terrain[map_at(p.x, p.y)] &= Uw2BattleState.BattleCell["TILE_MASK"]

func untarget(B: int) -> void:
	var E := enemy_side(B)
	for _k in range(2):
		var ship := int(combat.fleet(E).get("flagshipId", 0))
		while ship != 0:
			var sh := combat.ship(ship)
			if (int(sh.get("orders", 0)) & Uw2BattleState.ShipOrder["HAS_TARGET"]) != 0 and int(sh.get("targetId", 0)) == B:
				sh["targetId"] = 0
				sh["orders"] = int(sh["orders"]) & ~Uw2BattleState.ShipOrder["HAS_TARGET"]
			ship = int(sh.get("nextShipId", 0))
		E += 2

func leave_field(B: int) -> void:
	erase(B)
	untarget(B)
	combat.ship(B)["orders"] = int(combat.ship(B)["orders"]) | Uw2BattleState.ShipOrder["OUT"]

func compute_disabled_mask() -> int:
	var dis := 0
	var idx := combat.route_step
	var p := combat.route_cells[idx]
	var x := p % Uw2BattleState.BATTLE_WIDTH
	@warning_ignore("integer_division")
	var y := int(p / Uw2BattleState.BATTLE_WIDTH)
	var dir := combat.route_directions[idx]
	var cur := combat.active_ship_id
	var E := enemy_side(cur)
	var n := 0
	for _k in range(2):
		var ship := int(combat.fleet(E).get("flagshipId", 0))
		while ship != 0:
			if alive(ship):
				var ep := pos(ship)
				if in_range(cur, x, y, ep.x, ep.y, dir) or dist(x, y, ep.x, ep.y) == 1:
					n += 1
			ship = int(combat.ship(ship).get("nextShipId", 0))
		E += 2
	if n == 0: dis |= 2
	var alive_sub := 0; var vis_sub := 0
	var s := int(combat.ship(cur).get("nextShipId", 0))
	while s != 0:
		if alive(s):
			var sp := pos(s)
			if in_view(sp.x, sp.y): vis_sub += 1
			alive_sub += 1
		s = int(combat.ship(s).get("nextShipId", 0))
	if alive_sub == 0: dis |= 8
	if vis_sub == 0: dis |= 0x10
	if Uw2WorldHelpers.inventory_items(st).is_empty(): dis |= 0x40
	if not edge_sea(x, y): dis |= 0x80
	return dis

func end_check() -> bool:
	if combat.end_reason != Uw2BattleState.BattleEndReason["ONGOING"]:
		return false
	var E := 1
	if alive(int(combat.fleet(E).get("flagshipId", 0))):
		E = 2
		if alive(int(combat.fleet(E).get("flagshipId", 0))):
			return true
		combat.end_reason = Uw2BattleState.BattleEndReason["PLAYER_DEFEATED"] if int(combat.fleet(E).get("fleetRef", -1)) == hero_fleet() else Uw2BattleState.BattleEndReason["ENEMY_DEFEATED"]
	else:
		combat.end_reason = Uw2BattleState.BattleEndReason["PLAYER_DEFEATED"] if int(combat.fleet(E).get("fleetRef", -1)) == hero_fleet() else Uw2BattleState.BattleEndReason["ENEMY_DEFEATED"]
	var fship := int(combat.fleet(E).get("flagshipId", 0))
	if (int(combat.ship(fship).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) != 0:
		combat.end_reason -= 2
	return false

# ==================== Movement & Reach ====================

func _abil(B: int, k: int) -> int:
	var stats: Array = st.person(int(combat.ship(B).get("captainRef", 0))).get("stats", [])
	return int(stats[k]) if k < stats.size() else 50

func inertia(B: int) -> int:
	var sv := Uw2WorldHelpers.ship_slot_by_ref(st, int(combat.ship(B).get("slotRef", 0)))
	var P := st.person(int(combat.ship(B).get("captainRef", 0)))
	@warning_ignore("integer_division")
	var tp := int((int(sv.get("turn", 0)) * _abil(B, 1)) / 200)
	@warning_ignore("integer_division")
	return mini(Uw2BattleState.MAX_MOMENTUM, int((int(P.get("navLevel", 1)) * tp) / 15) + tp)

func move_pts(B: int) -> int:
	var sv := Uw2WorldHelpers.ship_slot_by_ref(st, int(combat.ship(B).get("slotRef", 0)))
	var sr := st.ship(int(sv.get("ship", 0)))
	if st.is_gaiden and Uw2GaidenFortress.is_sea_fortress_type(int(sr.get("type", 0))):
		return 0
	var P := st.person(int(combat.ship(B).get("captainRef", 0)))
	@warning_ignore("integer_division")
	var pwr := int(((int(sv.get("propulsion", 0)) * combat.wind_str) << 3) / 150) + 20
	@warning_ignore("integer_division")
	pwr = int((pwr * _abil(B, 1)) / 100)
	@warning_ignore("integer_division")
	var a := mini(25, int((int(P.get("navLevel", 1)) * pwr) / 15) + pwr)
	return maxi(a, 10)

func step_cost(B: int, nd: int, dir: int) -> int:
	var sv := Uw2WorldHelpers.ship_slot_by_ref(st, int(combat.ship(B).get("slotRef", 0)))
	var w := combat.wind_dir_costs[nd % 6]
	if nd == dir:
		@warning_ignore("integer_division")
		return int((int(sv.get("propulsion", 0)) * w) / 100) + 5
	if w < 3:
		return 5
	@warning_ignore("integer_division")
	return 10 - int((5 * int(sv.get("turn", 0))) / 100)

func reach(B: int, p: int, dir: int, pts: int, mom: int) -> void:
	mv_fill(Uw2BattleState.NO_DIRECTION)
	combat.movement[p] |= Uw2BattleState.MoveCell["REACHABLE"]
	_reach_rec(B, p, dir, pts, mom)
	for d in range(5, 8):
		var np := nb(p, (d + dir) % 6)
		if in_map(np.x, np.y):
			var q := map_at(np.x, np.y)
			if (combat.movement[q] & Uw2BattleState.MoveCell["REACHABLE"]) != 0:
				combat.movement[q] |= Uw2BattleState.MoveCell["MARKED"]

func _reach_rec(B: int, p: int, dir: int, pts: int, mom: int) -> void:
	var m := mini(Uw2BattleState.MAX_MOMENTUM, inertia(B) + mom)
	for d in range(5, 8):
		if m < Uw2BattleState.TURN_MOMENTUM and d != 6: continue
		var nd := (d + dir) % 6
		var np := nb(p, nd)
		var cost := step_cost(B, nd, dir)
		if not in_map(np.x, np.y): continue
		var q := map_at(np.x, np.y)
		if (combat.terrain[q] & Uw2BattleState.BattleCell["OCCUPIED"]) != 0 or cost > pts:
			continue
		combat.movement[q] |= Uw2BattleState.MoveCell["REACHABLE"]
		_reach_rec(B, q, nd, pts - cost, m if d == 6 else 0)

func show_reach() -> bool:
	var idx := combat.route_step
	var p := combat.route_cells[idx]
	var cx := p % Uw2BattleState.BATTLE_WIDTH
	@warning_ignore("integer_division")
	var cy := int(p / Uw2BattleState.BATTLE_WIDTH)
	var any_m := false
	for y in range(combat.camera.y, mini(Uw2BattleState.BATTLE_HEIGHT, combat.camera.y + Uw2BattleState.BATTLE_VIEW_ROWS)):
		for x in range(combat.camera.x, mini(Uw2BattleState.BATTLE_WIDTH, combat.camera.x + Uw2BattleState.BATTLE_VIEW_COLS)):
			var d := dist(cx, cy, x, y)
			var v := combat.movement[map_at(x, y)]
			if (v & Uw2BattleState.MoveCell["REACHABLE"]) == 0 or d == 0: continue
			if (v & Uw2BattleState.MoveCell["MARKED"]) != 0:
				mark(x, y, 1); any_m = true
			else:
				mark(x, y, 2)
	for i in range(1, combat.route_step + 1):
		var q := combat.route_cells[i]
		@warning_ignore("integer_division")
		mark(q % Uw2BattleState.BATTLE_WIDTH, int(q / Uw2BattleState.BATTLE_WIDTH), combat.route_directions[i] | Uw2BattleState.ROUTE_MARK)
	mark_targets()
	redraw_requested.emit()
	return any_m

func mark_targets() -> bool:
	var idx := combat.route_step
	var p := combat.route_cells[idx]
	var x := p % Uw2BattleState.BATTLE_WIDTH
	@warning_ignore("integer_division")
	var y := int(p / Uw2BattleState.BATTLE_WIDTH)
	var dir := combat.route_directions[idx]
	var cur := combat.active_ship_id
	var E := enemy_side(cur)
	var r := false
	for _k in range(2):
		var ship := int(combat.fleet(E).get("flagshipId", 0))
		while ship != 0:
			if alive(ship):
				var ep := pos(ship)
				var q := int(combat.ship(ship).get("cell", 0))
				if in_range(cur, x, y, ep.x, ep.y, dir):
					if in_view(ep.x, ep.y): mark(ep.x, ep.y, 3)
					combat.movement[q] |= (Uw2BattleState.MoveCell["TARGET"] | Uw2BattleState.MoveCell["CAN_SHOOT"])
					r = true
				if dist(x, y, ep.x, ep.y) == 1:
					if in_view(ep.x, ep.y): mark(ep.x, ep.y, 4)
					combat.movement[q] |= (Uw2BattleState.MoveCell["TARGET"] | Uw2BattleState.MoveCell["CAN_BOARD"])
					r = true
			ship = int(combat.ship(ship).get("nextShipId", 0))
		E += 2
	return r

func run_path() -> void:
	var cur := combat.active_ship_id
	var moved := int(combat.ship(cur).get("cell", 0)) != combat.destination
	for step_i in range(Uw2BattleState.MAX_BATTLE_STEPS):
		var rdir := combat.route[step_i]
		if rdir >= 6: break
		var old := int(combat.ship(cur).get("direction", 0))
		combat.ship(cur)["direction"] = rdir
		if old != rdir and moved:
			combat.ship(cur)["momentum"] = 0
		else:
			combat.ship(cur)["momentum"] = mini(Uw2BattleState.MAX_MOMENTUM, inertia(cur) + int(combat.ship(cur).get("momentum", 0)))
		await _step_ship(moved)

func _step_ship(moved: bool) -> void:
	var B := combat.active_ship_id
	var p := int(combat.ship(B).get("cell", 0))
	var nx_p := nb(p, int(combat.ship(B).get("direction", 0))) if moved else pos(B)
	if moved and not in_map(nx_p.x, nx_p.y):
		return
	var n := map_at(nx_p.x, nx_p.y)
	combat.ship(B)["cell"] = n
	var a := combat.terrain[p] & Uw2BattleState.BattleCell["OCCUPIED"]
	combat.terrain[p] &= Uw2BattleState.BattleCell["TILE_MASK"]
	combat.terrain[n] = (combat.terrain[n] & Uw2BattleState.BattleCell["TILE_MASK"]) | a
	draw_ships()
	redraw_requested.emit()
	await _wait_ticks(8)

func scroll_to() -> void:
	cam_override = null
	var ox := combat.camera.x; var oy := combat.camera.y
	view_for(combat.active_ship_id)
	var tx := combat.camera.x; var ty := combat.camera.y
	combat.camera = Vector2i(ox, oy)
	while combat.camera.x != tx or combat.camera.y != ty:
		if combat.camera.x != tx: combat.camera.x += (1 if combat.camera.x < tx else -1)
		if combat.camera.y != ty: combat.camera.y += (1 if combat.camera.y < ty else -1)
		await _wait_ticks(4)
		redraw()

# ==================== Combat, Gunnery, Boarding (delegated to Uw2BattleCombat) ====================

func best_abil(B: int, k: int) -> int:
	return Uw2BattleCombat.best_abil(self, B, k)

func best_level(B: int) -> int:
	return Uw2BattleCombat.best_level(self, B)

func gun_skill(B: int) -> bool:
	return Uw2BattleCombat.gun_skill(self, B)

func gun_power(B: int, d: int) -> int:
	return Uw2BattleCombat.gun_power(self, B, d)

func apply_gun_damage(T: int) -> void:
	Uw2BattleCombat.apply_gun_damage(self, T)

func gunnery(T: int) -> void:
	await Uw2BattleCombat.gunnery(self, T)

func gain_exp(p_ref: int, n: int) -> void:
	Uw2BattleCombat.gain_exp(self, p_ref, n)

func _sink(T: int) -> void:
	Uw2BattleCombat.sink(self, T)

func _unmanned(T: int) -> void:
	Uw2BattleCombat.unmanned(self, T)

func melee_power(B: int) -> int:
	return Uw2BattleCombat.melee_power(self, B)

func melee(T: int) -> void:
	Uw2BattleCombat.melee(self, T)

func board(T: int) -> void:
	await Uw2BattleCombat.board(self, T)

func _duel_offer(T: int) -> bool:
	return await Uw2BattleCombat.duel_offer(self, T)

func _run_battle_duel(player_challenged: int, T: int) -> void:
	await Uw2BattleCombat.run_battle_duel(self, player_challenged, T)

# ==================== Main Loop & Player / CPU Turns ====================

func main_loop() -> void:
	while int(st.get_global("time", 24)) < Uw2BattleState.BATTLE_NIGHTFALL:
		for k in range(4):
			var E := k + 1
			combat.fleet(E)["currentShipId"] = int(combat.fleet(E).get("flagshipId", 0))
		for _round in range(10):
			for k in range(4):
				combat.active_fleet_id = k + 1
				combat.active_ship_id = int(combat.fleet(k + 1).get("currentShipId", 0))
				if not await _turn():
					return
		st.set_global("time", int(st.get_global("time", 24)) + 1)
	combat.end_reason = Uw2BattleState.BattleEndReason["NIGHTFALL"]

func _turn() -> bool:
	var keep := true
	if combat.end_reason != Uw2BattleState.BattleEndReason["ONGOING"]:
		return false
	var B := combat.active_ship_id
	if B == 0:
		return true
	var sv := Uw2WorldHelpers.ship_slot_by_ref(st, int(combat.ship(B).get("slotRef", 0)))
	if int(sv.get("durability", 0)) > 0 and int(sv.get("crew", 0)) > 0 and (int(combat.ship(B).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0:
		var E := combat.active_fleet_id
		if int(combat.fleet(E).get("fleetRef", -1)) == hero_fleet() and int(combat.fleet(E).get("flagshipId", 0)) == B:
			keep = await _player_turn()
		else:
			keep = await cpu_turn()
	combat.fleet(combat.active_fleet_id)["currentShipId"] = int(combat.ship(combat.active_ship_id).get("nextShipId", 0))
	status()
	await _wait_ticks(8)
	return keep

func _player_turn() -> bool:
	if fast_mode or ui_host == null or not ui_host.has_method("run_player_turn"):
		return await cpu_turn()
	while true:
		combat.route_step = 0
		var B := combat.active_ship_id
		combat.route_cells[0] = int(combat.ship(B).get("cell", 0))
		combat.route_directions[0] = int(combat.ship(B).get("direction", 0))
		var dis := compute_disabled_mask()
		var res: Dictionary = await ui_host.run_player_turn(self, dis)
		if int(res.get("shipPtr", 0)) > 0:
			await ui_host.open_ship_orders(self, int(res["shipPtr"]))
			continue
		if int(res.get("inspectShipPtr", 0)) > 0:
			await ui_host.open_battle_info(self, int(res["inspectShipPtr"]))
			continue
		var cmd := int(res.get("cmd", 5))
		if cmd != 2 and cmd != 6 and cam_override != null:
			cam_override = null
			redraw_requested.emit()
		var done := await _player_command(cmd)
		if done:
			break
	return end_check()

func _player_command(cmd: int) -> bool:
	match cmd:
		0: return await _cmd_move()
		1: return await _cmd_attack()
		2:
			if ui_host != null and ui_host.has_method("open_battle_info"):
				await ui_host.open_battle_info(self, 0)
			return false
		3: return await _cmd_signal()
		4: return await _cmd_orders()
		5:
			_set_msg(_msg(0x307))
			var ok := await _prompt_yes_no("停船", _msg(0x307))
			msg_area()
			return ok
		6:
			if ui_host != null and ui_host.has_method("open_belongings"):
				await ui_host.open_belongings()
			redraw()
			return false
		7:
			_set_msg(_msg(0x308))
			if await _prompt_yes_no("撤离", _msg(0x308)):
				leave_field(combat.active_ship_id)
				msg_area()
				return true
			msg_area()
			return false
	return false

func _cmd_signal() -> bool:
	var cur := combat.active_ship_id
	if ui_host != null and ui_host.has_method("open_signal_panel"):
		await ui_host.open_signal_panel(self, cur)
	var f := int(combat.ship(cur).get("orders", 0))
	var b := int(combat.ship(cur).get("nextShipId", 0))
	while b != 0:
		combat.ship(b)["orders"] = (int(combat.ship(b).get("orders", 0)) & ~Uw2BattleState.ShipOrder["MOVE_MASK"]) | (f & Uw2BattleState.ShipOrder["SIGNALS"]) | (Uw2BattleState.ShipOrder["ATTACK"] if (f & Uw2BattleState.ShipOrder["OFFENSIVE"]) != 0 else 0)
		b = int(combat.ship(b).get("nextShipId", 0))
	msg_area()
	return false

func _cmd_orders() -> bool:
	while true:
		mv_fill(0)
		var any_own := false
		var cur := combat.active_ship_id
		var b := int(combat.ship(cur).get("nextShipId", 0))
		while b != 0:
			if alive(b):
				var p := pos(b)
				if in_view(p.x, p.y):
					mark(p.x, p.y, 1)
					combat.movement[int(combat.ship(b).get("cell", 0))] |= Uw2BattleState.MoveCell["MARKED"]
					any_own = true
			b = int(combat.ship(b).get("nextShipId", 0))
		if not any_own:
			return false
		_set_msg(_msg(0x305))
		redraw_requested.emit()
		var cell := -1
		while true:
			cell = await ui_host.pick_battle_cell(self)
			if cell < 0:
				msg_area(); redraw()
				return false
			if (combat.movement[cell] & Uw2BattleState.MoveCell["MARKED"]) != 0:
				break
		msg_area(); redraw()
		var picked_b := 0
		b = int(combat.ship(cur).get("nextShipId", 0))
		while b != 0:
			if alive(b) and int(combat.ship(b).get("cell", 0)) == cell:
				picked_b = b; break
			b = int(combat.ship(b).get("nextShipId", 0))
		if picked_b == 0:
			return false
		await ui_host.open_ship_orders(self, picked_b)
	return false

func _cmd_move() -> bool:
	var moved_steps := await _move_steps()
	if moved_steps == 0:
		if not await _turn_in_place():
			return false
	await _cmd_attack()
	return true

func _move_steps() -> int:
	var mom := []; mom.resize(Uw2BattleState.MAX_BATTLE_STEPS + 1); mom.fill(0)
	var pts := []; pts.resize(Uw2BattleState.MAX_BATTLE_STEPS + 1); pts.fill(0)
	while true:
		for i in range(Uw2BattleState.MAX_BATTLE_STEPS):
			combat.route[i] = Uw2BattleState.NO_DIRECTION
		combat.route_step = 0
		var B := combat.active_ship_id
		combat.route_cells[0] = int(combat.ship(B).get("cell", 0))
		combat.route_directions[0] = int(combat.ship(B).get("direction", 0))
		mom[0] = int(combat.ship(B).get("momentum", 0))
		pts[0] = move_pts(B)
		while true:
			var idx := combat.route_step
			reach(B, combat.route_cells[idx], combat.route_directions[idx], int(pts[idx]), int(mom[idx]))
			if not show_reach():
				break
			_set_msg(_msg(0x2FF))
			var cell: int = await ui_host.pick_battle_cell(self)
			if cell < 0:
				msg_area(); redraw(); break
			if cell == combat.route_cells[idx]:
				msg_area(); redraw()
				if combat.route_step > 0:
					combat.route_step -= 1
					combat.route[combat.route_step] = Uw2BattleState.NO_DIRECTION
				continue
			var picked_dir := -1
			var p := combat.route_cells[idx]
			var dir := combat.route_directions[idx]
			for d in range(5, 8):
				var nd := (dir + d) % 6
				var np := nb(p, nd)
				if in_map(np.x, np.y):
					var q := map_at(np.x, np.y)
					if q == cell and (combat.movement[q] & Uw2BattleState.MoveCell["MARKED"]) != 0:
						picked_dir = nd; break
			msg_area(); redraw()
			if picked_dir < 0:
				continue
			combat.route_cells[1 + idx] = cell
			combat.route_directions[1 + idx] = picked_dir
			if combat.route_directions[idx] != picked_dir:
				mom[idx + 1] = 0
			else:
				mom[idx + 1] = mini(Uw2BattleState.MAX_MOMENTUM, inertia(B) + int(mom[idx]))
			pts[idx + 1] = int(pts[idx]) - step_cost(B, picked_dir, combat.route_directions[idx])
			combat.route[idx] = picked_dir
			combat.route_step = idx + 1
			if idx >= 9:
				break
		if combat.route_step == 0:
			return 0
		show_reach()
		_set_msg(_msg(0x300))
		var ok := await _prompt_yes_no("", _msg(0x300))
		msg_area(); redraw()
		if ok:
			combat.destination = combat.route_cells[combat.route_step]
			await run_path()
			await scroll_to()
			return combat.route_step
	return 0

func _turn_in_place() -> bool:
	var B := combat.active_ship_id
	combat.route_step = 0
	combat.route_cells[0] = int(combat.ship(B).get("cell", 0))
	combat.route_directions[0] = int(combat.ship(B).get("direction", 0))
	mv_fill(0)
	var p := int(combat.ship(B).get("cell", 0))
	var dir := int(combat.ship(B).get("direction", 0))
	for d in [5, 7]:
		var np := nb(p, (dir + d) % 6)
		if in_map(np.x, np.y):
			combat.movement[map_at(np.x, np.y)] |= (Uw2BattleState.MoveCell["REACHABLE"] | Uw2BattleState.MoveCell["MARKED"])
	show_reach()
	_set_msg(_msg(0x301))
	while true:
		var cell: int = await ui_host.pick_battle_cell(self)
		if cell < 0 or cell == p:
			msg_area(); redraw()
			return false
		for d in [5, 7]:
			var nd: int = (dir + int(d)) % 6
			var np := nb(p, nd)
			if in_map(np.x, np.y) and map_at(np.x, np.y) == cell:
				combat.ship(B)["direction"] = nd
				combat.ship(B)["momentum"] = 0
				msg_area(); redraw()
				await _step_ship(false)
				await scroll_to()
				return true
	return false

func _cmd_attack() -> bool:
	mv_fill(0)
	combat.route_step = 0
	var B := combat.active_ship_id
	combat.route_cells[0] = int(combat.ship(B).get("cell", 0))
	combat.route_directions[0] = int(combat.ship(B).get("direction", 0))
	if not mark_targets():
		return false
	_set_msg(_msg(0x306))
	redraw_requested.emit()
	var c := -1
	while true:
		c = await ui_host.pick_battle_cell(self)
		if c < 0:
			msg_area(); redraw()
			return false
		if (combat.movement[c] & (Uw2BattleState.MoveCell["TARGET"] | Uw2BattleState.MoveCell["CAN_SHOOT"] | Uw2BattleState.MoveCell["CAN_BOARD"])) != 0:
			break
	msg_area(); redraw()
	var T := 0
	var E := enemy_side(B)
	for _k in range(2):
		var ship := int(combat.fleet(E).get("flagshipId", 0))
		while ship != 0:
			if alive(ship) and int(combat.ship(ship).get("cell", 0)) == c:
				T = ship; break
			ship = int(combat.ship(ship).get("nextShipId", 0))
		if T != 0: break
		E += 2
	if T == 0:
		return false
	if (combat.movement[c] & Uw2BattleState.MoveCell["CAN_SHOOT"]) != 0:
		await gunnery(T)
	elif not await _duel_offer(T):
		await board(T)
	return true

# ==================== CPU AI (delegated to Uw2BattleAi) ====================

func cpu_turn() -> bool:
	return await Uw2BattleAi.cpu_turn(self)

# ==================== Parley, Desert & Post-Battle Result (delegated to Uw2BattleResult) ====================

func _parley(arg: int = 0) -> bool:
	return await Uw2BattleResult.parley(self, arg)

func _desert() -> void:
	await Uw2BattleResult.desert(self)

func _after(total_dur: int, other: int) -> void:
	await Uw2BattleResult.after(self, total_dur, other)

func _leave_hero_captain(slot: int) -> void:
	Uw2BattleResult.leave_hero_captain(self, slot)

static func negotiate_talk_info(st_v: Uw2GameState, msgs_v: Uw2Messages, admiral_id: int) -> Dictionary:
	return Uw2BattleResult.negotiate_talk_info(st_v, msgs_v, admiral_id)
