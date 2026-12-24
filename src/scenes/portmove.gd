class_name Uw2PortMove
extends RefCounted
## Port building quick-move BFS & teleport

const P_MAP_W := 96
const P_VIEW := 24
const P_VIEW_MAX := 72

static func enabled(game_state: Uw2GameState) -> bool:
	return game_state != null and int(game_state.get_global("port", 255)) < 255

static func present(scene: Uw2PortScene, k: int) -> bool:
	var e := scene.entrance(k)
	var x := e[0]
	var y := scene.door_entry_y(e[1])
	return x >= 0 and x < P_MAP_W - 1 and y >= 0 and y < P_MAP_W - 1 and not (e[0] == 0 and e[1] == 0)

static func reachable_mask(scene: Uw2PortScene) -> int:
	if scene.port < 0 or scene.port >= 255:
		return 0
	var target := PackedInt32Array()
	target.resize(P_MAP_W * P_MAP_W)
	target.fill(-1)
	var open_door := PackedByteArray()
	open_door.resize(P_MAP_W * P_MAP_W)
	var all_present := 0
	for k in range(12):
		if not present(scene, k):
			continue
		var e := scene.entrance(k)
		var ex := e[0]
		var ey := scene.door_entry_y(e[1])
		var idx := ey * P_MAP_W + ex
		target[idx] = k
		if scene.is_open(k):
			open_door[idx] = 1
		all_present |= 1 << k
	if all_present == 0:
		return 0

	var sx := clampi(scene.vx + scene.hx, 0, P_MAP_W - 2)
	var sy := clampi(scene.vy + scene.hy, 0, P_MAP_W - 2)
	var seen := PackedByteArray()
	seen.resize(P_MAP_W * P_MAP_W)

	# Blockade guards only (standing NPCs 4..7 with d == 2).
	if not scene.night():
		for i in range(4, 8):
			var n := scene.npc(i)
			var nx := int(n["x"])
			var ny := int(n["y"])
			if int(n["d"]) != 2 or nx == Uw2PortScene.PORT_NPC_HIDDEN or ny == Uw2PortScene.PORT_NPC_HIDDEN:
				continue
			for dy in range(-1, 2):
				var cy := ny + dy
				if cy < 0 or cy >= P_MAP_W - 1:
					continue
				var row_off := cy * P_MAP_W
				for dx in range(-1, 2):
					var cx := nx + dx
					if cx >= 0 and cx < P_MAP_W - 1:
						seen[row_off + cx] = 2

	var solid := scene.solid_map
	var use_solid := not solid.is_empty()
	var q := PackedInt32Array()
	q.resize(P_MAP_W * P_MAP_W)
	var head := 0
	var tail := 0
	var s_idx := sy * P_MAP_W + sx
	seen[s_idx] = 1
	q[tail] = s_idx
	tail += 1
	var mask := 0

	while head < tail:
		var p := q[head]
		head += 1
		var tk := target[p]
		if tk >= 0:
			mask |= 1 << tk
			if mask == all_present:
				return mask
		if p != s_idx and open_door[p] != 0:
			continue
		@warning_ignore("integer_division")
		var py := p / P_MAP_W
		var px := p - py * P_MAP_W

		# Right
		if px + 1 < P_MAP_W - 1:
			var np := p + 1
			if seen[np] == 0:
				var blk := (solid[np + P_MAP_W] != 0 or solid[np + P_MAP_W + 1] != 0) if use_solid else (scene.blocked_at(np + P_MAP_W) != 0)
				if not blk:
					seen[np] = 1; q[tail] = np; tail += 1
		# Left
		if px > 0:
			var np := p - 1
			if seen[np] == 0:
				var blk := (solid[np + P_MAP_W] != 0 or solid[np + P_MAP_W + 1] != 0) if use_solid else (scene.blocked_at(np + P_MAP_W) != 0)
				if not blk:
					seen[np] = 1; q[tail] = np; tail += 1
		# Down
		if py + 1 < P_MAP_W - 1:
			var np := p + P_MAP_W
			if seen[np] == 0:
				var blk := (solid[np + P_MAP_W] != 0 or solid[np + P_MAP_W + 1] != 0) if use_solid else (scene.blocked_at(np + P_MAP_W) != 0)
				if not blk:
					seen[np] = 1; q[tail] = np; tail += 1
		# Up
		if py > 0:
			var np := p - P_MAP_W
			if seen[np] == 0:
				var blk := (solid[np + P_MAP_W] != 0 or solid[np + P_MAP_W + 1] != 0) if use_solid else (scene.blocked_at(np + P_MAP_W) != 0)
				if not blk:
					seen[np] = 1; q[tail] = np; tail += 1
	return mask

static func clear_door(scene: Uw2PortScene, ex: int, ey: int) -> void:
	##
	for b in range(8):
		var n := scene.npc(b)
		if int(n["x"]) != ex or int(n["y"]) != ey:
			continue
		var seen := PackedByteArray()
		seen.resize(P_MAP_W * P_MAP_W)
		var q: Array[int] = [ey * P_MAP_W + ex]
		seen[q[0]] = 1
		var h := 0
		while h < q.size():
			var idx := q[h]
			h += 1
			var x := idx % P_MAP_W
			@warning_ignore("integer_division")
			var y := int(idx / P_MAP_W)
			if h > 1 and x < P_MAP_W - 2 and y < P_MAP_W - 2 and not (absi(x - ex) <= 2 and absi(y - ey) <= 2):
				var near_other := false
				for o in range(8):
					if o == b:
						continue
					var m := scene.npc(o)
					if int(m["x"]) - 1 <= x and int(m["x"]) + 1 >= x and int(m["y"]) - 1 <= y and int(m["y"]) + 1 >= y:
						near_other = true
						break
				if not near_other:
					scene.set_npc(b, int(n["d"]), x, y)
					break
			for off in [Vector2i(0, -1), Vector2i(1, 0), Vector2i(0, 1), Vector2i(-1, 0)]:
				var nx: int = x + off.x
				var ny: int = y + off.y
				if nx < 0 or ny < 0 or nx >= P_MAP_W - 1 or ny >= P_MAP_W - 1:
					continue
				var ni := ny * P_MAP_W + nx
				if seen[ni] != 0 or scene.blocked_at((ny + 1) * P_MAP_W + nx) != 0:
					continue
				seen[ni] = 1
				q.append(ni)

static func teleport(scene: Uw2PortScene, k: int) -> bool:
	var e := scene.entrance(k)
	var ex := e[0]
	var ey := scene.door_entry_y(e[1])
	if not scene.night() and not scene.is_open(k):
		clear_door(scene, ex, ey)
	var sx := clampi(ex - 12, 0, P_VIEW_MAX)
	var sy := clampi(ey - 13, 0, P_VIEW_MAX)
	scene.vx = sx
	scene.vy = sy
	scene.hx = ex - sx
	scene.hy = ey - sy
	scene.view_buf_offset = sy * P_MAP_W + sx
	scene.compass(0)
	scene.toggle ^= 1
	scene.draw_hero(scene.hx, scene.hy, 0)
	scene.npcs()
	return true
