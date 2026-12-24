class_name Uw2BattleAi
extends RefCounted
## Naval battle CPU ship AI: threat/attack maps, goal selection, pathfinding, and target picking.
## Extracted from Uw2BattleScene (mirroring ).

const UNSET := 0xFF
const FLEE_CORNERS := [[0,0],[51,0],[0,47],[51,47],[25,0],[26,0],[0,23],[0,24],[51,23],[51,24],[25,47],[26,47]]

static func cpu_turn(s: Uw2BattleScene) -> bool:
	var cur := s.combat.active_ship_id
	if not s.alive(cur):
		return true
	if s.move_pts(cur) > 0:
		if not _flag_healthy(s):
			s.combat.ship(cur)["orders"] = int(s.combat.ship(cur)["orders"]) | Uw2BattleState.ShipOrder["RETREAT"]
		_cpu_maps(s)
		_cpu_goal(s)
		_cpu_path(s)
		await s.run_path()
	await _cpu_attack(s)
	return s.end_check()

static func _flag_healthy(s: Uw2BattleScene) -> bool:
	var B := int(s.combat.fleet(s.combat.active_fleet_id).get("flagshipId", 0))
	if B == 0: return false
	var sv := Uw2WorldHelpers.ship_slot_by_ref(s.st, int(s.combat.ship(B).get("slotRef", 0)))
	var r := s.st.ship(int(sv.get("ship", 0)))
	@warning_ignore("integer_division")
	if int((int(r.get("maxCrew", 0)) << 2) / 10) >= int(sv.get("crew", 0)): return false
	@warning_ignore("integer_division")
	if int((int(sv.get("maxDurability", 0)) << 2) / 10) >= int(sv.get("durability", 0)): return false
	return (int(s.combat.ship(B).get("orders", 0)) & Uw2BattleState.ShipOrder["OUT"]) == 0

static func _cpu_maps(s: Uw2BattleScene) -> void:
	s.mv_fill(Uw2BattleState.NO_DIRECTION)
	s.combat.attack_value.fill(0)
	s.combat.threat.fill(0)
	var cur := s.combat.active_ship_id
	var pts := s.move_pts(cur)
	var cp := s.pos(cur)
	var dir := int(s.combat.ship(cur).get("direction", 0))
	s.combat.movement[int(s.combat.ship(cur).get("cell", 0))] |= Uw2BattleState.MoveCell["REACHABLE"]
	_calc_threat(s)
	for k in range(5, 8):
		_attack_val(s, cp.x, cp.y, (dir + k) % 6)
	_cpu_reach(s, int(s.combat.ship(cur).get("cell", 0)), dir, pts, int(s.combat.ship(cur).get("momentum", 0)))
	_ally_block(s)

static func _calc_threat(s: Uw2BattleScene) -> void:
	var cur := s.combat.active_ship_id
	var E := s.enemy_side(cur)
	for _k in range(2):
		var B := int(s.combat.fleet(E).get("flagshipId", 0))
		while B != 0:
			var bp := s.pos(B)
			var bdir := int(s.combat.ship(B).get("direction", 0))
			var hbd: Array = s.combat.ship(B).get("hitByDistance", [])
			var bpwr := int(s.combat.ship(B).get("power", 0))
			for yy in range(maxi(0, bp.y - 5), mini(Uw2BattleState.BATTLE_HEIGHT, bp.y + 6)):
				for xx in range(maxi(0, bp.x - 5), mini(Uw2BattleState.BATTLE_WIDTH, bp.x + 6)):
					var d := s.dist(bp.x, bp.y, xx, yy)
					if d == 0: continue
					var i := s.map_at(xx, yy)
					var add := 0
					if s.in_range(B, bp.x, bp.y, xx, yy, bdir):
						add += int(hbd[d - 1]) if d - 1 < hbd.size() else 0
					if d == 1:
						add += bpwr
					s.combat.threat[i] = mini(255, int(s.combat.threat[i]) + add)
			B = int(s.combat.ship(B).get("nextShipId", 0))
		E += 2

static func _attack_val(s: Uw2BattleScene, x: int, y: int, dir: int) -> void:
	var cur := s.combat.active_ship_id
	var f := int(s.combat.ship(cur).get("orders", 0))
	if (f & (Uw2BattleState.ShipOrder["OFFENSIVE"] | Uw2BattleState.ShipOrder["ATTACK"])) == 0:
		return
	var g := 2 if (f & Uw2BattleState.ShipOrder["GUNNERY"]) != 0 else 1
	var b := 1 if (f & Uw2BattleState.ShipOrder["GUNNERY"]) != 0 else 2
	var i := s.map_at(x, y)
	var E := s.enemy_side(cur)
	for _k in range(2):
		var T := int(s.combat.fleet(E).get("flagshipId", 0))
		while T != 0:
			var tp := s.pos(T)
			var d := s.dist(x, y, tp.x, tp.y)
			if s.in_range(cur, x, y, tp.x, tp.y, dir):
				var hbd: Array = s.combat.ship(T).get("hitByDistance", [])
				var v := mini(255, (int(hbd[d - 1]) if d >= 1 and d - 1 < hbd.size() else 0) * g)
				if v >= int(s.combat.attack_value[i]):
					s.combat.attack_value[i] = v
					s.combat.movement[i] = (s.combat.movement[i] & Uw2BattleState.MoveCell["REACHABLE"]) | dir | Uw2BattleState.MoveCell["MARKED"]
			if d == 1:
				var v := mini(255, int(s.combat.ship(T).get("power", 0)) * b)
				if v >= int(s.combat.attack_value[i]):
					s.combat.attack_value[i] = v
					s.combat.movement[i] = (s.combat.movement[i] & Uw2BattleState.MoveCell["REACHABLE"]) | dir | Uw2BattleState.MoveCell["MARKED"]
			T = int(s.combat.ship(T).get("nextShipId", 0))
		E += 2

static func _cpu_reach(s: Uw2BattleScene, p: int, dir: int, pts: int, mom: int) -> void:
	var cur := s.combat.active_ship_id
	var m := mini(Uw2BattleState.MAX_MOMENTUM, s.inertia(cur) + mom)
	for k in range(5, 8):
		if m < Uw2BattleState.TURN_MOMENTUM and k != 6: continue
		var nd := (k + dir) % 6
		var np := s.nb(p, nd)
		var cost := s.step_cost(cur, nd, dir)
		if not s.in_map(np.x, np.y): continue
		var q := s.map_at(np.x, np.y)
		if (s.combat.terrain[q] & Uw2BattleState.BattleCell["OCCUPIED"]) != 0 or cost > pts: continue
		_attack_val(s, np.x, np.y, nd)
		s.combat.movement[q] |= Uw2BattleState.MoveCell["REACHABLE"]
		_cpu_reach(s, q, nd, pts - cost, m if k == 6 else 0)

static func _ally_block(s: Uw2BattleScene) -> void:
	var cur := s.combat.active_ship_id
	var E := 1 + (s.side(cur) & 1)
	for _k in range(2):
		var B := int(s.combat.fleet(E).get("flagshipId", 0))
		while B != 0:
			if s.alive(B):
				var bp := s.pos(B); var cp := s.pos(cur)
				var free := 0; var n := 0
				for d in range(6):
					var np := s.nb(s.map_at(bp.x, bp.y), d)
					if not s.in_map(np.x, np.y): continue
					var cell := s.map_at(np.x, np.y)
					if (s.combat.terrain[cell] & Uw2BattleState.BattleCell["OCCUPIED"]) != 0 and not (np.x == cp.x and np.y == cp.y):
						n += 1
					else:
						free = cell
					if int(s.combat.ship(B).get("direction", 0)) == d and (s.combat.movement[cell] & Uw2BattleState.MoveCell["REACHABLE"]) != 0:
						s.combat.movement[cell] = Uw2BattleState.NO_DIRECTION
				if n == 5 and (s.combat.movement[free] & Uw2BattleState.MoveCell["REACHABLE"]) != 0:
					s.combat.movement[free] = Uw2BattleState.NO_DIRECTION
			B = int(s.combat.ship(B).get("nextShipId", 0))
		E += 2

static func _cpu_goal(s: Uw2BattleScene) -> void:
	var cur := s.combat.active_ship_id
	var f := int(s.combat.ship(cur).get("orders", 0)) & Uw2BattleState.ShipOrder["MOVE_MASK"]
	if f < 2:
		_goal_safe(s)
	elif f < 4:
		var T := int(s.combat.ship(cur).get("targetId", 0)) if (int(s.combat.ship(cur).get("orders", 0)) & Uw2BattleState.ShipOrder["HAS_TARGET"]) != 0 else int(s.combat.fleet(s.enemy_side(cur)).get("flagshipId", 0))
		var tp := s.pos(T)
		_approach(s, tp.x, tp.y)
	elif f < 6:
		_goal_guard(s)
	elif f < 8:
		var fp := s.pos(int(s.combat.fleet(s.combat.active_fleet_id).get("flagshipId", 0)))
		_approach(s, fp.x, fp.y)
	else:
		_goal_flee(s)

static func _goal_safe(s: Uw2BattleScene) -> void:
	var cur := s.combat.active_ship_id
	var bt := UNSET; var bd := 0; var bx := 0; var by := 0
	for y in range(Uw2BattleState.BATTLE_HEIGHT):
		for x in range(Uw2BattleState.BATTLE_WIDTH):
			var i := s.map_at(x, y)
			if (s.combat.movement[i] & Uw2BattleState.MoveCell["REACHABLE"]) == 0: continue
			var d := s.dist_to(cur, x, y); var t := int(s.combat.threat[i])
			if t < bt or (t == bt and bd < d):
				bx = x; by = y; bd = d; bt = t
	s.combat.destination = s.map_at(bx, by)

static func _approach(s: Uw2BattleScene, tx: int, ty: int) -> void:
	var cur := s.combat.active_ship_id
	var rng_v := int(s.combat.ship(cur).get("range", 0))
	var b9 := 0; var b8 := 0; var b7 := UNSET; var bx := 0; var by := 0
	for y in range(Uw2BattleState.BATTLE_HEIGHT):
		for x in range(Uw2BattleState.BATTLE_WIDTH):
			var i := s.map_at(x, y)
			if (s.combat.movement[i] & Uw2BattleState.MoveCell["REACHABLE"]) == 0: continue
			var d2 := maxi(s.dist(x, y, tx, ty), rng_v); var d4 := s.dist_to(cur, x, y); var v3 := int(s.combat.attack_value[i])
			@warning_ignore("integer_division")
			var a := int((((12 - mini(d2, 10)) * b8) * 10) / 100)
			@warning_ignore("integer_division")
			var b1 := int((a + 9) / 10) * 10
			if d2 < b7 or (d2 == b7 and (b1 < v3 or (b1 == v3 and b9 < d4))):
				bx = x; by = y; b8 = v3; b7 = d2; b9 = d4
	s.combat.destination = s.map_at(bx, by)

static func _goal_guard(s: Uw2BattleScene) -> void:
	var cur := s.combat.active_ship_id
	var fp := s.pos(int(s.combat.fleet(s.combat.active_fleet_id).get("flagshipId", 0)))
	var b7 := UNSET; var b8 := UNSET; var b9 := 0; var bx := 0; var by := 0
	for y in range(Uw2BattleState.BATTLE_HEIGHT):
		for x in range(Uw2BattleState.BATTLE_WIDTH):
			var i := s.map_at(x, y)
			if (s.combat.movement[i] & Uw2BattleState.MoveCell["REACHABLE"]) == 0: continue
			var d2 := s.dist(x, y, fp.x, fp.y); var d4 := s.dist_to(cur, x, y); var v3 := int(s.combat.threat[i])
			@warning_ignore("integer_division")
			var a := int(((mini(d2, 10) * b8) * 10) / 100)
			@warning_ignore("integer_division")
			var b1 := int((a + 9) / 10) * 10
			if b7 > d2 or (b7 == d2 and (b1 > v3 or (b1 == v3 and b9 < d4))):
				bx = x; by = y; b8 = v3; b7 = d2; b9 = d4
	s.combat.destination = s.map_at(bx, by)

static func _goal_flee(s: Uw2BattleScene) -> void:
	var cur := s.combat.active_ship_id
	var p0 := s.pos(cur)
	if s.edge_sea(p0.x, p0.y):
		s.leave_field(cur); return
	var be := 0; var bex := 0; var bey := 0
	var best_c := UNSET; var cx := 0; var cy := 0
	for y in range(Uw2BattleState.BATTLE_HEIGHT):
		for x in range(Uw2BattleState.BATTLE_WIDTH):
			if (s.combat.movement[s.map_at(x, y)] & Uw2BattleState.MoveCell["REACHABLE"]) == 0: continue
			var d := s.dist_to(cur, x, y)
			if s.edge_sea(x, y):
				if be < d: bex = x; bey = y; be = d
			else:
				for cp in FLEE_CORNERS:
					var cd := s.dist(x, y, int(cp[0]), int(cp[1]))
					if cd < best_c and (s.combat.terrain[s.map_at(int(cp[0]), int(cp[1]))] & Uw2BattleState.BattleCell["BLOCKED"]) == 0:
						cx = x; cy = y; best_c = cd
	s.combat.destination = s.map_at(bex if be > 0 else cx, bey if be > 0 else cy)

static func _cpu_path(s: Uw2BattleScene) -> void:
	for i in range(Uw2BattleState.MAX_BATTLE_STEPS):
		s.combat.route[i] = Uw2BattleState.NO_DIRECTION
		s.combat.candidate_route[i] = Uw2BattleState.NO_DIRECTION
	var cur := s.combat.active_ship_id
	var pts := s.move_pts(cur)
	s.combat.fewest_turns = Uw2BattleState.NO_DIRECTION
	var c_cell := int(s.combat.ship(cur).get("cell", 0))
	if c_cell == s.combat.destination:
		s.combat.route[0] = _face_dir(s)
	else:
		_path_rec(s, c_cell, int(s.combat.ship(cur).get("direction", 0)), pts, 0, int(s.combat.ship(cur).get("momentum", 0)))

static func _face_dir(s: Uw2BattleScene) -> int:
	var cur := s.combat.active_ship_id
	var v := s.combat.movement[int(s.combat.ship(cur).get("cell", 0))]
	if (v & Uw2BattleState.MoveCell["MARKED"]) != 0:
		return v & Uw2BattleState.MoveCell["DIR_MASK"]
	var T := int(s.combat.ship(cur).get("targetId", 0)) if (int(s.combat.ship(cur).get("orders", 0)) & Uw2BattleState.ShipOrder["HAS_TARGET"]) != 0 else int(s.combat.fleet(s.enemy_side(cur)).get("flagshipId", 0))
	var tp := s.pos(T); var dir := int(s.combat.ship(cur).get("direction", 0)); var p := int(s.combat.ship(cur).get("cell", 0))
	var bd := UNSET; var r := Uw2BattleState.NO_DIRECTION
	for k in range(5, 8):
		var nd := (dir + k) % 6; var np := s.nb(p, nd); var d := s.dist(np.x, np.y, tp.x, tp.y)
		if d < bd: bd = d; r = nd
	return r

static func _path_rec(s: Uw2BattleScene, p: int, dir: int, pts: int, ptr: int, mom: int) -> void:
	if p == s.combat.destination:
		_path_end(s, p, dir); return
	if ptr >= Uw2BattleState.MAX_BATTLE_STEPS: return
	var cur := s.combat.active_ship_id
	var m := mini(Uw2BattleState.MAX_MOMENTUM, s.inertia(cur) + mom)
	for k in range(5, 8):
		if m < Uw2BattleState.TURN_MOMENTUM and k != 6: continue
		var nd := (dir + k) % 6; var np := s.nb(p, nd); var cost := s.step_cost(cur, nd, dir)
		if not s.in_map(np.x, np.y): continue
		var q := s.map_at(np.x, np.y)
		if (s.combat.terrain[q] & Uw2BattleState.BattleCell["OCCUPIED"]) != 0 or cost > pts: continue
		s.combat.candidate_route[ptr] = nd
		_path_rec(s, q, nd, pts - cost, ptr + 1, m if k == 6 else 0)
		s.combat.candidate_route[ptr] = Uw2BattleState.NO_DIRECTION

static func _path_end(s: Uw2BattleScene, p: int, dir: int) -> void:
	var n := _turns_in(s)
	var t := s.combat.movement[p] & Uw2BattleState.MoveCell["DIR_MASK"]
	if t == Uw2BattleState.NO_DIRECTION:
		if n < s.combat.fewest_turns:
			for i in range(Uw2BattleState.MAX_BATTLE_STEPS): s.combat.route[i] = s.combat.candidate_route[i]
			s.combat.fewest_turns = n
	elif t == dir:
		for i in range(Uw2BattleState.MAX_BATTLE_STEPS): s.combat.route[i] = s.combat.candidate_route[i]

static func _turns_in(s: Uw2BattleScene) -> int:
	var prev := int(s.combat.ship(s.combat.active_ship_id).get("direction", 0))
	var n := 0
	for i in range(Uw2BattleState.MAX_BATTLE_STEPS):
		if s.combat.candidate_route[i] >= 6: break
		if s.combat.candidate_route[i] != prev: n += 1
		prev = s.combat.candidate_route[i]
	return n

static func _cpu_attack(s: Uw2BattleScene) -> void:
	var cur := s.combat.active_ship_id
	if not s.alive(cur) or (s.combat.movement[int(s.combat.ship(cur).get("cell", 0))] & Uw2BattleState.MoveCell["MARKED"]) == 0:
		return
	var r := _pick_cpu_target(s)
	if r == 1: await s.gunnery(s.combat.cpu_target_id)
	elif r == 2: await s.board(s.combat.cpu_target_id)

static func _pick_cpu_target(s: Uw2BattleScene) -> int:
	var cur := s.combat.active_ship_id
	if (int(s.combat.ship(cur).get("orders", 0)) & Uw2BattleState.ShipOrder["HAS_TARGET"]) != 0:
		var tid := int(s.combat.ship(cur).get("targetId", 0))
		var r := _can_hit(s, tid)
		if r != 0:
			s.combat.cpu_target_id = tid; return r
	var E := s.enemy_side(cur)
	for _k in range(2):
		var T := int(s.combat.fleet(E).get("flagshipId", 0))
		while T != 0:
			var r := _can_hit(s, T)
			if r != 0:
				s.combat.cpu_target_id = T; return r
			T = int(s.combat.ship(T).get("nextShipId", 0))
		E += 2
	return 0

static func _can_hit(s: Uw2BattleScene, T: int) -> int:
	if not s.alive(T): return 0
	var cur := s.combat.active_ship_id
	var tp := s.pos(T); var cp := s.pos(cur)
	var g_ok := s.in_range(cur, cp.x, cp.y, tp.x, tp.y, int(s.combat.ship(cur).get("direction", 0)))
	var b_ok := s.dist(cp.x, cp.y, tp.x, tp.y) == 1
	if (int(s.combat.ship(cur).get("orders", 0)) & Uw2BattleState.ShipOrder["GUNNERY"]) != 0:
		return 1 if g_ok else (2 if b_ok else 0)
	return 2 if b_ok else (1 if g_ok else 0)
