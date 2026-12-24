class_name Uw2SeaPhysics
extends RefCounted
## Continuous sea sailing physics & circle coastal sliding

const SHIP_COLLISION_RADIUS := 0.96
const DIAGONAL_COLLISION_RADIUS := 0.68
const HERO_TURN_RATE_RAD := 10.5
const NPC_TURN_RATE_RAD := 8.0

const DIR8_ANGLES := [
	0.0,
	PI * 0.25,
	PI * 0.5,
	PI * 0.75,
	PI,
	PI * 1.25,
	PI * 1.5,
	PI * 1.75,
]

var bodies: Dictionary = {} # int (fleet ref) -> Dictionary

func clear() -> void:
	bodies.clear()

func clear_npc(addr: int) -> void:
	bodies.erase(addr)

static func wrap_world_x(x: float) -> float:
	var w := float(Uw2SeaMap.SEA_WORLD_W)
	return fmod(fmod(x, w) + w, w)

static func wrap_world_ix(x: int) -> int:
	return posmod(x, Uw2SeaMap.SEA_WORLD_W)

static func wrap_delta_x(from_x: float, to_x: float) -> float:
	var d := wrap_world_x(to_x) - wrap_world_x(from_x)
	var half_w := float(Uw2SeaMap.SEA_WORLD_W) * 0.5
	if d > half_w:
		d -= float(Uw2SeaMap.SEA_WORLD_W)
	elif d < -half_w:
		d += float(Uw2SeaMap.SEA_WORLD_W)
	return d

static func normalize_angle(rad: float) -> float:
	var two_pi := PI * 2.0
	return fmod(fmod(rad, two_pi) + two_pi, two_pi)

static func shortest_angle_delta(from_rad: float, to_rad: float) -> float:
	var d := normalize_angle(to_rad) - normalize_angle(from_rad)
	if d > PI:
		d -= PI * 2.0
	elif d < -PI:
		d += PI * 2.0
	return d

static func slew_angle(cur_rad: float, target_rad: float, max_step_rad: float) -> float:
	var delta := shortest_angle_delta(cur_rad, target_rad)
	if absf(delta) <= max_step_rad:
		return normalize_angle(target_rad)
	return normalize_angle(cur_rad + signf(delta) * max_step_rad)

static func angle_to_dir8(rad: float, prev_dir: int = -1) -> int:
	var norm := normalize_angle(rad)
	if prev_dir >= 0 and prev_dir <= 7:
		var prev_center := float(DIR8_ANGLES[prev_dir])
		if absf(shortest_angle_delta(prev_center, norm)) <= (PI / 8.0 + 0.105):
			return prev_dir
	return int(floorf(normalize_angle(norm + PI / 8.0) / (PI / 4.0))) & 7

static func interp_speed_for_angle(heading_rad: float, speed_at_dir8: Callable) -> float:
	var oct := normalize_angle(heading_rad) / (PI / 4.0)
	var d0 := int(floorf(oct)) & 7
	var d1 := (d0 + 1) & 7
	var t := oct - floorf(oct)
	return float(speed_at_dir8.call(d0)) * (1.0 - t) + float(speed_at_dir8.call(d1)) * t

static func compute_continuous_velocity(
	heading_rad: float,
	ship_speed: float,
	cur_dir: int,
	cur_str: int,
	step_ms: float,
	dir_x: Array,
	dir_y: Array
) -> Vector2:
	if not is_finite(step_ms) or step_ms <= 0.0:
		return Vector2.ZERO
	var step_sec := step_ms * 0.001
	var ship_step_x := sin(heading_rad) * (ship_speed / 60.0)
	var ship_step_y := -cos(heading_rad) * (ship_speed / 60.0)
	var cur_step_x := 0.0
	var cur_step_y := 0.0
	if cur_str > 0:
		var cd := cur_dir & 7
		var cx := float(dir_x[cd]) if cd < dir_x.size() else 0.0
		var cy := float(dir_y[cd]) if cd < dir_y.size() else 0.0
		var clen := hypotf_2(cx, cy)
		if clen <= 0.0:
			clen = 1.0
		cur_step_x = (cx / clen) * (float(cur_str) / 60.0)
		cur_step_y = (cy / clen) * (float(cur_str) / 60.0)
	return Vector2((ship_step_x + cur_step_x) / step_sec, (ship_step_y + cur_step_y) / step_sec)

static func hypotf_2(x: float, y: float) -> float:
	return sqrt(x * x + y * y)

static func _tile_is_land_wrapped(tx: int, ty: int, is_tile_land: Callable) -> bool:
	if ty < 0 or ty >= Uw2SeaMap.SEA_WORLD_H:
		return true
	return bool(is_tile_land.call(wrap_world_ix(tx), ty))

static func is_circle_water_clear(cx: float, cy: float, radius: float, is_tile_land: Callable) -> bool:
	if cy - radius < 0.0 or cy + radius > float(Uw2SeaMap.SEA_WORLD_H):
		return false
	var min_tx := int(floorf(cx - radius - 0.05))
	var max_tx := int(floorf(cx + radius + 0.05))
	var min_ty := int(floorf(cy - radius - 0.05))
	var max_ty := int(floorf(cy + radius + 0.05))
	var r2_limit := radius * radius - 1e-9
	for ty in range(min_ty, max_ty + 1):
		for tx in range(min_tx, max_tx + 1):
			if not _tile_is_land_wrapped(tx, ty, is_tile_land):
				continue
			var qx := clampf(cx, float(tx), float(tx + 1))
			var qy := clampf(cy, float(ty), float(ty + 1))
			var dx := cx - qx
			var dy := cy - qy
			if dx * dx + dy * dy < r2_limit:
				return false
	return true

static func push_circle_out_of_land(cx0: float, cy0: float, radius: float, is_tile_land: Callable, iterations: int = 4) -> Dictionary:
	var cx := cx0
	var cy := clampf(cy0, radius, float(Uw2SeaMap.SEA_WORLD_H) - radius)
	var hit := false
	for _it in range(iterations):
		var moved := false
		var min_tx := int(floorf(cx - radius - 0.05))
		var max_tx := int(floorf(cx + radius + 0.05))
		var min_ty := int(floorf(cy - radius - 0.05))
		var max_ty := int(floorf(cy + radius + 0.05))
		for ty in range(min_ty, max_ty + 1):
			for tx in range(min_tx, max_tx + 1):
				if not _tile_is_land_wrapped(tx, ty, is_tile_land):
					continue
				var qx := clampf(cx, float(tx), float(tx + 1))
				var qy := clampf(cy, float(ty), float(ty + 1))
				var dx := cx - qx
				var dy := cy - qy
				var d2 := dx * dx + dy * dy
				if d2 >= radius * radius:
					continue
				hit = true
				moved = true
				if d2 < 1e-12:
					var left_pen := cx - float(tx)
					var right_pen := float(tx + 1) - cx
					var top_pen := cy - float(ty)
					var bot_pen := float(ty + 1) - cy
					var min_pen := minf(minf(left_pen, right_pen), minf(top_pen, bot_pen))
					if min_pen == left_pen:
						cx = float(tx) - radius - 1e-4
					elif min_pen == right_pen:
						cx = float(tx + 1) + radius + 1e-4
					elif min_pen == top_pen:
						cy = float(ty) - radius - 1e-4
					else:
						cy = float(ty + 1) + radius + 1e-4
				else:
					var d := sqrt(d2)
					var push := radius + 1e-4 - d
					cx += (dx / d) * push
					cy += (dy / d) * push
				cy = clampf(cy, radius, float(Uw2SeaMap.SEA_WORLD_H) - radius)
		if not moved:
			break
	return {"cx": cx, "cy": cy, "hit": hit}

static func is_footprint_2x2_water_at(ix: int, iy: int, is_tile_land: Callable) -> bool:
	if iy < 0 or iy >= Uw2SeaMap.SEA_WORLD_H - 1:
		return false
	return (
		not _tile_is_land_wrapped(ix, iy, is_tile_land)
		and not _tile_is_land_wrapped(ix + 1, iy, is_tile_land)
		and not _tile_is_land_wrapped(ix, iy + 1, is_tile_land)
		and not _tile_is_land_wrapped(ix + 1, iy + 1, is_tile_land)
	)

static func ship_collision_radius_at(wx: float, wy: float, is_tile_land: Callable) -> float:
	var x := int(floorf(wx))
	var y := int(floorf(wy))
	var nw := is_footprint_2x2_water_at(x, y, is_tile_land)
	if (
		is_footprint_2x2_water_at(x + 1, y, is_tile_land) != nw
		and is_footprint_2x2_water_at(x, y + 1, is_tile_land) != nw
		and is_footprint_2x2_water_at(x + 1, y + 1, is_tile_land) == nw
	):
		var inset := minf(minf(wx - float(x), float(x + 1) - wx), minf(wy - float(y), float(y + 1) - wy))
		return maxf(DIAGONAL_COLLISION_RADIUS, SHIP_COLLISION_RADIUS - inset)
	return SHIP_COLLISION_RADIUS

static func _push_moving_ship(cx: float, cy: float, radius: float, is_tile_land: Callable, slide: bool) -> Dictionary:
	var pushed := push_circle_out_of_land(cx, cy, radius, is_tile_land)
	if not bool(pushed["hit"]) or not slide or not is_equal_approx(radius, SHIP_COLLISION_RADIUS):
		return pushed
	var narrow := ship_collision_radius_at(cx - 1.0, cy - 1.0, is_tile_land)
	return push_circle_out_of_land(cx, cy, narrow, is_tile_land) if narrow < radius else pushed

static func resolve_circle_sea_move(
	wx0: float,
	wy0: float,
	dx: float,
	dy: float,
	is_tile_land: Callable,
	radius: float = SHIP_COLLISION_RADIUS,
	desire_x: float = NAN,
	desire_y: float = NAN,
	enable_corner_slide: bool = true
) -> Dictionary:
	var total_dist := hypotf_2(dx, dy)
	var steps := maxi(1, int(ceilf(total_dist / 0.18)))
	var cx := wx0 + 1.0
	var cy := wy0 + 1.0
	var hit_coast := false

	var rdx := dx if is_nan(desire_x) else desire_x
	var rdy := dy if is_nan(desire_y) else desire_y
	var dlen := hypotf_2(rdx, rdy)
	var ux := (rdx / dlen) if dlen > 1e-6 else 0.0
	var uy := (rdy / dlen) if dlen > 1e-6 else 0.0
	var step_dx := dx / float(steps)
	var step_dy := dy / float(steps)
	var step_dist := hypotf_2(step_dx, step_dy)

	for _s in range(steps):
		var start_cx := cx
		var start_cy := cy
		cx += step_dx
		cy += step_dy
		var pushed := _push_moving_ship(cx, cy, radius, is_tile_land, enable_corner_slide)
		cx = float(pushed["cx"])
		cy = float(pushed["cy"])
		if bool(pushed["hit"]):
			hit_coast = true
			if enable_corner_slide and step_dist > 1e-5 and dlen > 1e-6:
				var fwd := (cx - start_cx) * ux + (cy - start_cy) * uy
				if fwd < 0.35 * step_dist:
					var t1x := -uy; var t1y := ux
					var t2x := uy; var t2y := -ux
					var slide_dir := 0
					for pair in [[0.55, 0.7], [0.55, 1.25], [0.25, 1.05]]:
						var fd := float(pair[0]); var pd := float(pair[1])
						var o1 := is_circle_water_clear(cx + ux * fd + t1x * pd, cy + uy * fd + t1y * pd, radius * 0.92, is_tile_land)
						var o2 := is_circle_water_clear(cx + ux * fd + t2x * pd, cy + uy * fd + t2y * pd, radius * 0.92, is_tile_land)
						if o1 != o2:
							slide_dir = 1 if o1 else -1
							break
					if slide_dir != 0:
						cx += (t1x if slide_dir > 0 else t2x) * 0.85 * step_dist
						cy += (t1y if slide_dir > 0 else t2y) * 0.85 * step_dist
						var pushed2 := _push_moving_ship(cx, cy, radius, is_tile_land, enable_corner_slide)
						cx = float(pushed2["cx"])
						cy = float(pushed2["cy"])

	return {
		"wx": wrap_world_x(cx - 1.0),
		"wy": clampf(cy - 1.0, 0.0, float(Uw2SeaMap.SEA_WORLD_H - 2)),
		"hitCoast": hit_coast,
	}

static func project_to_legal_2x2(wx: float, wy: float, is_tile_land: Callable) -> Dictionary:
	var nwx := wrap_world_x(wx)
	var nwy := clampf(wy, 0.0, float(Uw2SeaMap.SEA_WORLD_H - 2))
	var tick_x := int(roundf(nwx * 60.0))
	var tick_y := int(roundf(nwy * 60.0))
	@warning_ignore("integer_division")
	var cell_x := wrap_world_ix(int(floorf(float(tick_x) / 60.0)))
	@warning_ignore("integer_division")
	var cell_y := int(floorf(float(tick_y) / 60.0))
	if is_footprint_2x2_water_at(cell_x, cell_y, is_tile_land):
		return {"x": cell_x, "y": cell_y, "subX": tick_x % 60, "subY": tick_y % 60}

	var fx := int(floorf(nwx))
	var fy := int(floorf(nwy))
	var best_x := -1
	var best_y := -1
	var best_dist := INF
	for r in [1, 2]:
		for dy in range(-r, r + 1):
			for dx in range(-r, r + 1):
				if r > 1 and maxi(absi(dx), absi(dy)) != r:
					continue
				var cx := wrap_world_ix(fx + dx)
				var cy := fy + dy
				if not is_footprint_2x2_water_at(cx, cy, is_tile_land):
					continue
				var d := hypotf_2(wrap_delta_x(float(cx), nwx), nwy - float(cy))
				if d < best_dist:
					best_dist = d
					best_x = cx
					best_y = cy
		if best_x >= 0:
			break
	if best_x < 0:
		best_x = wrap_world_ix(int(roundf(nwx)))
		best_y = clampi(int(roundf(nwy)), 0, Uw2SeaMap.SEA_WORLD_H - 2)
	var sub_x := clampi(int(roundf(wrap_delta_x(float(best_x), nwx) * 60.0)), -59, 59)
	var sub_y := clampi(int(roundf((nwy - float(best_y)) * 60.0)), -59, 59)
	return {"x": best_x, "y": best_y, "subX": sub_x, "subY": sub_y}

func _is_externally_modified(body: Dictionary, fl: Dictionary) -> bool:
	return (
		int(fl.get("x", 0)) != int(body["lastAnchorX"])
		or int(fl.get("y", 0)) != int(body["lastAnchorY"])
		or int(fl.get("subX", 0)) != int(body["lastAnchorSubX"])
		or int(fl.get("subY", 0)) != int(body["lastAnchorSubY"])
	)

func ensure_body(fl_ref: int, fl: Dictionary, is_tile_land: Callable) -> Dictionary:
	if bodies.has(fl_ref):
		var ex: Dictionary = bodies[fl_ref]
		if not _is_externally_modified(ex, fl):
			return ex
	var sx := int(fl.get("subX", 0))
	var sy := int(fl.get("subY", 0))
	if sx > 127: sx -= 256
	if sy > 127: sy -= 256
	sx = clampi(sx, -59, 59)
	sy = clampi(sy, -59, 59)
	var base_wx := wrap_world_x(float(int(fl.get("x", 0))) + float(sx) / 60.0)
	var base_wy := clampf(float(int(fl.get("y", 0))) + float(sy) / 60.0, 0.0, float(Uw2SeaMap.SEA_WORLD_H - 2))
	var pushed := _push_moving_ship(base_wx + 1.0, base_wy + 1.0, SHIP_COLLISION_RADIUS, is_tile_land, true)
	var wx := wrap_world_x(float(pushed["cx"]) - 1.0)
	var wy := clampf(float(pushed["cy"]) - 1.0, 0.0, float(Uw2SeaMap.SEA_WORLD_H - 2))
	var init_angle := float(DIR8_ANGLES[int(fl.get("dir", 0)) & 7])
	var body := {
		"wx": wx, "wy": wy,
		"headingRad": init_angle, "targetHeadingRad": init_angle,
		"vx": 0.0, "vy": 0.0,
		"lastAnchorX": int(fl.get("x", 0)), "lastAnchorY": int(fl.get("y", 0)),
		"lastAnchorSubX": int(fl.get("subX", 0)), "lastAnchorSubY": int(fl.get("subY", 0)),
		"npcSpeed": 0.0, "npcActive": false,
	}
	bodies[fl_ref] = body
	return body

func get_pos(fl_ref: int, fl: Dictionary, is_tile_land: Callable) -> Vector2:
	var b := ensure_body(fl_ref, fl, is_tile_land)
	return Vector2(float(b["wx"]), float(b["wy"]))

func set_hero_target_heading(fl_ref: int, fl: Dictionary, rad: float, is_tile_land: Callable, snap: bool = false) -> Dictionary:
	var body := ensure_body(fl_ref, fl, is_tile_land)
	var norm := normalize_angle(rad)
	body["targetHeadingRad"] = norm
	if snap:
		body["headingRad"] = norm
	return body

func step_body(
	fl_ref: int,
	fl: Dictionary,
	dt_sec: float,
	ship_speed: float,
	cur_dir: int,
	cur_str: int,
	step_ms: float,
	dir_x: Array,
	dir_y: Array,
	is_tile_land: Callable,
	turn_rate: float
) -> Dictionary:
	var body := ensure_body(fl_ref, fl, is_tile_land)
	var prev_wx := float(body["wx"])
	var prev_wy := float(body["wy"])
	var h_rad := slew_angle(float(body["headingRad"]), float(body["targetHeadingRad"]), turn_rate * dt_sec)
	body["headingRad"] = h_rad
	var vel := compute_continuous_velocity(h_rad, ship_speed, cur_dir, cur_str, step_ms, dir_x, dir_y)
	body["vx"] = vel.x
	body["vy"] = vel.y
	var moved := resolve_circle_sea_move(prev_wx, prev_wy, vel.x * dt_sec, vel.y * dt_sec, is_tile_land, SHIP_COLLISION_RADIUS, sin(h_rad), -cos(h_rad), true)
	body["wx"] = float(moved["wx"])
	body["wy"] = float(moved["wy"])
	var moved_dist := hypotf_2(wrap_delta_x(prev_wx, float(body["wx"])), float(body["wy"]) - prev_wy)
	var proj := project_to_legal_2x2(float(body["wx"]), float(body["wy"]), is_tile_land)
	fl["x"] = int(proj["x"])
	fl["y"] = int(proj["y"])
	fl["subX"] = int(proj["subX"])
	fl["subY"] = int(proj["subY"])
	fl["dir"] = angle_to_dir8(h_rad, int(fl.get("dir", 0)))
	body["lastAnchorX"] = int(fl["x"])
	body["lastAnchorY"] = int(fl["y"])
	body["lastAnchorSubX"] = int(fl["subX"])
	body["lastAnchorSubY"] = int(fl["subY"])
	return {"movedDist": moved_dist, "hitCoast": bool(moved["hitCoast"])}

func set_npc_drive(fl_ref: int, fl: Dictionary, target_rad: float, speed_v: float, is_tile_land: Callable) -> Dictionary:
	var body := ensure_body(fl_ref, fl, is_tile_land)
	body["targetHeadingRad"] = normalize_angle(target_rad)
	body["npcSpeed"] = maxf(0.0, speed_v)
	body["npcDriven"] = true
	return body

func step_npc_bodies(
	st: Uw2GameState,
	hero_fleet_ref: int,
	dt_sec: float,
	cur_dir: int,
	cur_str: int,
	step_ms: float,
	dir_x: Array,
	dir_y: Array,
	is_tile_land: Callable
) -> void:
	if dt_sec <= 0.0:
		return
	for k in bodies.keys():
		var fl_ref := int(k)
		if fl_ref == hero_fleet_ref:
			continue
		var body: Dictionary = bodies[k]
		if not bool(body.get("npcDriven", false)):
			continue
		var fl := st.fleet(fl_ref)
		if fl.is_empty():
			bodies.erase(k)
			continue
		var ff := int(fl.get("flags", 0))
		if (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (ff & Uw2Flags.FleetFlag["IN_PORT"]) != 0 or (ff & Uw2Flags.FleetFlag["ARRIVED"]) != 0:
			bodies.erase(k)
			continue
		var sp := float(body.get("npcSpeed", 0.0))
		if sp <= 0.0 and cur_str <= 0:
			continue
		step_body(fl_ref, fl, dt_sec, sp, cur_dir, cur_str, step_ms, dir_x, dir_y, is_tile_land, NPC_TURN_RATE_RAD)
