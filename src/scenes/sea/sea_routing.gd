class_name Uw2SeaRouting
extends RefCounted
## Sea routing, SPFA node graph search, BFS 72x72 pathfield, waypoint steering, and delegation.
## Extracted from Uw2SeaScene.

const _NS_DX: Array[int] = [0, 1, 1, 1, 0, -1, -1, -1]
const _NS_DY: Array[int] = [-1, -1, 0, 1, 1, 1, 0, -1]
const _NS_COST: Array[int] = [2, 3, 2, 3, 2, 3, 2, 3]
const _ROUTE_AE := [0x80, 0x40, 0x20, 0x10]

static func node_position(s: Uw2SeaScene, id: int) -> Vector2i:
	if id >= 0 and id < s.nodes.size():
		var nd: Dictionary = s.nodes[id]
		return Vector2i(int(nd.get("x", 0)), int(nd.get("y", 0)))
	return Vector2i.ZERO

static func heading_from_delta(dx: int, dy: int) -> int:
	var r := clampi(dy + 1, 0, 2)
	var c := clampi(dx + 1, 0, 2)
	return int(Uw2SeaScene.HEADING_BY_DELTA[r][c])

static func in_region(s: Uw2SeaScene, x: int, y: int) -> bool:
	if s.st.get_global("port", null) != null:
		return false
	var dx := x - (s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x)
	var dy := y - s.buf_origin_y
	return dx >= 0 and dx < Uw2SeaMap.SEA_BUF_INNER and dy >= 0 and dy < Uw2SeaMap.SEA_BUF_INNER

static func wrap_x(fx: int, tx: int) -> int:
	if fx < Uw2SeaMap.SEA_PAGE_W:
		if tx >= 2 * Uw2SeaMap.SEA_PAGE_W: tx -= Uw2SeaMap.SEA_WORLD_W
	elif fx >= 2 * Uw2SeaMap.SEA_PAGE_W:
		if tx < Uw2SeaMap.SEA_PAGE_W: tx += Uw2SeaMap.SEA_WORLD_W
	return tx

static func _wrap_dist2(s: Uw2SeaScene, x1: int, y1: int, x2: int, y2: int) -> float:
	var dx := float(s.wrap_delta_x(x1, x2))
	var dy := float(y2 - y1)
	return dx * dx + dy * dy

static func _hero_fix_delegate(s: Uw2SeaScene, fl: Dictionary) -> bool:
	return fl == s.hero_fl() and (int(s.st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["DELEGATED"]) != 0

static func _reachable_water(land: PackedByteArray, starts: Array[int], allow_narrow: bool = false) -> Dictionary:
	var sz := Uw2SeaMap.SEA_BUF_INNER
	var dist := PackedInt32Array()
	dist.resize(sz * sz)
	dist.fill(-1)
	var q: Array[int] = []
	for c in starts:
		if c >= 0 and c < sz * sz:
			dist[c] = 0
			q.append(c)
	var head := 0
	while head < q.size():
		var cur := q[head]
		head += 1
		var x := cur % sz
		@warning_ignore("integer_division")
		var y := int(cur / sz)
		for k in range(8):
			var nx := x + _NS_DX[k]
			var ny := y + _NS_DY[k]
			if nx < 0 or nx >= sz or ny < 0 or ny >= sz:
				continue
			var n := ny * sz + nx
			if dist[n] >= 0 or land[n] != 0:
				continue
			if not allow_narrow:
				if (nx + 1 < sz and land[n + 1] != 0) or (ny + 1 < sz and land[n + sz] != 0) or (nx + 1 < sz and ny + 1 < sz and land[n + sz + 1] != 0):
					continue
			dist[n] = dist[cur] + 1
			q.append(n)
	return {"dist": dist, "q": q}

static func _reachable_water_region_fast(s: Uw2SeaScene, start_cell: int, allow_narrow: bool) -> int:
	if not s._region_cache_valid:
		s._rebuild_region_cache()
	s._rw_dist.fill(-1)
	if start_cell < 0 or start_cell >= 5184:
		return 0
	s._rw_dist[start_cell] = 0
	s._rw_q[0] = start_cell
	var head := 0
	var tail := 1
	var land := s._region_land72
	var blk := s._region_block2x2
	var dist := s._rw_dist
	var q := s._rw_q
	while head < tail:
		var cur := q[head]
		head += 1
		var nd := dist[cur] + 1
		var x := cur % 72
		@warning_ignore("integer_division")
		var y := int(cur / 72)
		for k in range(8):
			var nx := x + _NS_DX[k]
			var ny := y + _NS_DY[k]
			if nx < 0 or nx >= 72 or ny < 0 or ny >= 72:
				continue
			var n := ny * 72 + nx
			if dist[n] >= 0 or land[n] != 0:
				continue
			if not allow_narrow and nx < 71 and ny < 71 and blk[n] != 0:
				continue
			dist[n] = nd
			q[tail] = n
			tail += 1
	return tail

static func nearest_node(s: Uw2SeaScene, px: int, py: int) -> int:
	var best := 1e18
	var bi := 0xFFFF
	for i in range(s.nodes.size() - 1, -1, -1):
		var np := node_position(s, i)
		var wdx := float(s.wrap_delta_x(px, np.x))
		var dy := float(np.y - py)
		var d := dy * dy + wdx * wdx
		if d < best:
			best = d
			bi = i
			if d == 0.0:
				break
	return (Uw2SeaScene.NEAREST_EXACT if best == 0.0 else 0) | bi

static func port_approach_node(s: Uw2SeaScene, px: int, py: int, nearest: int) -> int:
	var sz := Uw2SeaMap.SEA_BUF_INNER
	@warning_ignore("integer_division")
	var rad := int(sz / 2)
	var left := px - rad
	var top := py - rad
	var land := PackedByteArray()
	land.resize(sz * sz)
	for y in range(sz):
		for x in range(sz):
			land[y * sz + x] = s._world_cell_tile_land(left + x, top + y)
	var starts: Array[int] = []
	for off in Uw2SeaScene.DOCK_OFFSETS:
		var sx := rad + int(off.x)
		var sy := rad + int(off.y)
		if sx >= 0 and sx < sz - 1 and sy >= 0 and sy < sz - 1:
			var n: int = sy * sz + sx
			if land[n] == 0 and land[n + 1] == 0 and land[n + sz] == 0 and land[n + sz + 1] == 0:
				starts.append(n)
	var res := _reachable_water(land, starts, false)
	var dist: PackedInt32Array = res["dist"]
	var best := nearest
	var best_cost := 1 << 30
	for i in range(s.nodes.size()):
		var np := node_position(s, i)
		var x := s.wrap_delta_x(left, np.x)
		var y := np.y - top
		if x < 0 or x >= sz - 1 or y < 0 or y >= sz - 1 or dist[y * sz + x] < 0:
			continue
		if i == nearest:
			return i
		if dist[y * sz + x] < best_cost and Uw2WorldHelpers.is_explore_location_node_marked(s.st, i):
			best = i
			best_cost = dist[y * sz + x]
	return best

static func has_open_sea_approach(s: Uw2SeaScene, fl: Dictionary) -> bool:
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var dx0 := int(fl.get("destX", 0))
	var dy0 := int(fl.get("destY", 0))
	for off in Uw2SeaScene.DOCK_OFFSETS:
		var dx := s.wrap_delta_x(fx, dx0 + int(off.x))
		var dy := dy0 + int(off.y) - fy
		var steps := maxi(absi(dx), absi(dy))
		var ok := true
		for i in range(1, steps + 1):
			var sx := fx + int(roundf(float(dx * i) / float(maxi(1, steps))))
			var sy := fy + int(roundf(float(dy * i) / float(maxi(1, steps))))
			if s.safe_world_land_at(sx, sy):
				ok = false
				break
		if ok:
			return true
	return false

static func _run_path_field_pass(s: Uw2SeaScene, fl: Dictionary, target: Vector2i, allow_narrow: bool) -> bool:
	if not s._region_cache_valid:
		s._rebuild_region_cache()
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var sx := int(fl.get("x", 0)) - left
	var sy := int(fl.get("y", 0)) - top
	var tx := target.x - left
	var ty := target.y - top
	if sx < 0 or sy < 0 or tx < 0 or ty < 0 or sx >= 72 or sy >= 72 or tx >= 72 or ty >= 72:
		return false
	var pb := s._region_base_buf.duplicate()
	var ti := ty * 72 + tx
	if pb[ti] > 0x800:
		s.path_buf = pb
		return false
	pb[ti] = 0
	var si := sy * 72 + sx
	if si == ti:
		s.path_buf = pb
		s._last_path_cost = 0
		s._last_path_entry_cell = ti
		return true
	pb[si] = 0x800
	var blk := s._region_block2x2
	var b0 := s._pf_b0; var b1 := s._pf_b1; var b2 := s._pf_b2; var b3 := s._pf_b3
	var h0 := 0; var t0 := 1; var h1 := 0; var t1 := 0; var h2 := 0; var t2 := 0; var h3 := 0; var t3 := 0
	b0[0] = ti
	var cur_d := 0
	var remaining := 1
	while remaining > 0:
		var cur := -1
		var bi := cur_d & 3
		if bi == 0:
			if h0 == t0:
				cur_d += 1
				continue
			cur = b0[h0]; h0 = (h0 + 1) & 16383
		elif bi == 1:
			if h1 == t1:
				cur_d += 1
				continue
			cur = b1[h1]; h1 = (h1 + 1) & 16383
		elif bi == 2:
			if h2 == t2:
				cur_d += 1
				continue
			cur = b2[h2]; h2 = (h2 + 1) & 16383
		else:
			if h3 == t3:
				cur_d += 1
				continue
			cur = b3[h3]; h3 = (h3 + 1) & 16383
		remaining -= 1
		var d := pb[cur]
		if d != cur_d:
			continue
		var x := cur % 72
		@warning_ignore("integer_division")
		var y := int(cur / 72)
		var d2 := d + 2
		var d3 := d + 3
		# Unrolled 8 neighbors (0=N,1=NE,2=E,3=SE,4=S,5=SW,6=W,7=NW)
		var n: int
		if y > 0:
			n = cur - 72
			if n == si:
				s.path_buf = pb; s._last_path_cost = d2; s._last_path_entry_cell = cur; return true
			if pb[n] > d2 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
			if x < 71:
				n = cur - 71
				if n == si:
					s.path_buf = pb; s._last_path_cost = d3; s._last_path_entry_cell = cur; return true
				if pb[n] > d3 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
			if x > 0:
				n = cur - 73
				if n == si:
					s.path_buf = pb; s._last_path_cost = d3; s._last_path_entry_cell = cur; return true
				if pb[n] > d3 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
		if x < 71:
			n = cur + 1
			if n == si:
				s.path_buf = pb; s._last_path_cost = d2; s._last_path_entry_cell = cur; return true
			if pb[n] > d2 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
		if x > 0:
			n = cur - 1
			if n == si:
				s.path_buf = pb; s._last_path_cost = d2; s._last_path_entry_cell = cur; return true
			if pb[n] > d2 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
		if y < 71:
			n = cur + 72
			if n == si:
				s.path_buf = pb; s._last_path_cost = d2; s._last_path_entry_cell = cur; return true
			if pb[n] > d2 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
			if x < 71:
				n = cur + 73
				if n == si:
					s.path_buf = pb; s._last_path_cost = d3; s._last_path_entry_cell = cur; return true
				if pb[n] > d3 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
			if x > 0:
				n = cur + 71
				if n == si:
					s.path_buf = pb; s._last_path_cost = d3; s._last_path_entry_cell = cur; return true
				if pb[n] > d3 and pb[n] <= 0x800 and (allow_narrow or blk[n] == 0):
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
	s.path_buf = pb
	return false

static func _fill_dist_from_point(s: Uw2SeaScene, src: Vector2i) -> void:
	if not s._region_cache_valid:
		s._rebuild_region_cache()
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var sx := src.x - left
	var sy := src.y - top
	if sx < 0 or sy < 0 or sx >= 72 or sy >= 72:
		return
	var pb := s._region_base_buf.duplicate()
	var si := sy * 72 + sx
	pb[si] = 0
	var blk := s._region_block2x2
	var b0 := s._pf_b0; var b1 := s._pf_b1; var b2 := s._pf_b2; var b3 := s._pf_b3
	var h0 := 0; var t0 := 1; var h1 := 0; var t1 := 0; var h2 := 0; var t2 := 0; var h3 := 0; var t3 := 0
	b0[0] = si
	var cur_d := 0
	var remaining := 1
	while remaining > 0:
		var cur := -1
		var bi := cur_d & 3
		if bi == 0:
			if h0 == t0:
				cur_d += 1
				continue
			cur = b0[h0]; h0 = (h0 + 1) & 16383
		elif bi == 1:
			if h1 == t1:
				cur_d += 1
				continue
			cur = b1[h1]; h1 = (h1 + 1) & 16383
		elif bi == 2:
			if h2 == t2:
				cur_d += 1
				continue
			cur = b2[h2]; h2 = (h2 + 1) & 16383
		else:
			if h3 == t3:
				cur_d += 1
				continue
			cur = b3[h3]; h3 = (h3 + 1) & 16383
		remaining -= 1
		var d := pb[cur]
		if d != cur_d:
			continue
		var x := cur % 72
		@warning_ignore("integer_division")
		var y := int(cur / 72)
		var d2 := d + 2
		var d3 := d + 3
		var n: int
		if y > 0:
			n = cur - 72
			if pb[n] > d2 and pb[n] <= 0x800 and blk[n] == 0:
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
			if x < 71:
				n = cur - 71
				if pb[n] > d3 and pb[n] <= 0x800 and blk[n] == 0:
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
			if x > 0:
				n = cur - 73
				if pb[n] > d3 and pb[n] <= 0x800 and blk[n] == 0:
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
		if x < 71:
			n = cur + 1
			if pb[n] > d2 and pb[n] <= 0x800 and blk[n] == 0:
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
		if x > 0:
			n = cur - 1
			if pb[n] > d2 and pb[n] <= 0x800 and blk[n] == 0:
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
		if y < 71:
			n = cur + 72
			if pb[n] > d2 and pb[n] <= 0x800 and blk[n] == 0:
				pb[n] = d2
				match d2 & 3:
					0: b0[t0] = n; t0 = (t0 + 1) & 16383
					1: b1[t1] = n; t1 = (t1 + 1) & 16383
					2: b2[t2] = n; t2 = (t2 + 1) & 16383
					3: b3[t3] = n; t3 = (t3 + 1) & 16383
				remaining += 1
			if x < 71:
				n = cur + 73
				if pb[n] > d3 and pb[n] <= 0x800 and blk[n] == 0:
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
			if x > 0:
				n = cur + 71
				if pb[n] > d3 and pb[n] <= 0x800 and blk[n] == 0:
					pb[n] = d3
					match d3 & 3:
						0: b0[t0] = n; t0 = (t0 + 1) & 16383
						1: b1[t1] = n; t1 = (t1 + 1) & 16383
						2: b2[t2] = n; t2 = (t2 + 1) & 16383
						3: b3[t3] = n; t3 = (t3 + 1) & 16383
					remaining += 1
	s.path_buf = pb

static func path_field(s: Uw2SeaScene, fl: Dictionary, target: Vector2i) -> bool:
	return _run_path_field_pass(s, fl, target, false)

static func line_clear_in_region(s: Uw2SeaScene, fx: int, fy: int, x0: int, y0: int) -> bool:
	var cx := fx
	var cy := fy
	var dist_x := absi(x0 - fx)
	var dist_y := absi(y0 - fy)
	@warning_ignore("integer_division")
	var err := -int((dist_y if dist_y >= dist_x else dist_x) / 2)
	for _s in range(144):
		if cx == x0 and cy == y0:
			break
		var ex := 0
		var ey := 0
		if dist_y < dist_x:
			ex = signi(x0 - cx)
			err += dist_y
			if err >= 0:
				err -= dist_x
				ey = signi(y0 - cy)
		else:
			ey = signi(y0 - cy)
			err += dist_x
			if err >= 0:
				err -= dist_y
				ex = signi(x0 - cx)
		cx += ex
		cy += ey
		if cx < 0 or cx >= 72 or cy < 0 or cy >= 72:
			return false
		if s.land_at(s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x + cx, s.buf_origin_y + cy):
			return false
	return cx == x0 and cy == y0

static func path_step(s: Uw2SeaScene, fl: Dictionary, w_ref: Array, mode: int) -> bool:
	var T := Vector2i(int(w_ref[0]), int(w_ref[1]))
	if not path_field(s, fl, T):
		return false
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var fx := int(fl.get("x", 0)) - left
	var fy := int(fl.get("y", 0)) - top
	var tx := T.x - left
	var ty := T.y - top
	var ti := ty * 72 + tx
	var cur := fy * 72 + fx
	if cur == ti:
		return false
	var path: Array[int] = []
	var x := fx
	var y := fy
	while cur != ti and path.size() < 256:
		var best := s.path_buf[cur & 0x7FFF]
		var bd := 0
		var found_step := false
		for k in range(8):
			var nx := x + int(Uw2SeaScene.NAV_STEPS[k]["dx"])
			var ny := y + int(Uw2SeaScene.NAV_STEPS[k]["dy"])
			if nx < 0 or nx >= 72 or ny < 0 or ny >= 72:
				continue
			var w := s.path_buf[(cur + int(Uw2SeaScene.NAV_STEPS[k]["dy"]) * 72 + int(Uw2SeaScene.NAV_STEPS[k]["dx"])) & 0x7FFF]
			if w < best:
				best = w
				bd = k
				found_step = true
		if not found_step:
			break
		cur = cur + int(Uw2SeaScene.NAV_STEPS[bd]["dx"]) + 72 * int(Uw2SeaScene.NAV_STEPS[bd]["dy"])
		path.append(cur)
		x += int(Uw2SeaScene.NAV_STEPS[bd]["dx"])
		y += int(Uw2SeaScene.NAV_STEPS[bd]["dy"])
	if path.is_empty():
		return false
	@warning_ignore("integer_division")
	var y0 := int(path[0] / 72)
	var x0 := path[0] % 72
	var run := 0
	var step_idx := 1
	var d := heading_from_delta(x0 - fx, y0 - fy)
	var next_fn := func(k: int) -> int:
		return (x0 + int(s.direction_x[k])) + (y0 + int(s.direction_y[k])) * 72
	while step_idx < path.size():
		if path[step_idx] != next_fn.call(d):
			break
		x0 += int(s.direction_x[d])
		y0 += int(s.direction_y[d])
		step_idx += 1
		run += 1
	var straight_x := x0
	var straight_y := y0
	if mode != 0 and path.size() > step_idx:
		d = (d + 1) & 7
		var ok := path[step_idx] == int(next_fn.call(d))
		if not ok:
			d = (d - 2) & 7
			ok = path[step_idx] == int(next_fn.call(d))
		if ok:
			while true:
				x0 += int(s.direction_x[d])
				y0 += int(s.direction_y[d])
				step_idx += 1
				if run == 0 or path.size() <= step_idx or path[step_idx] != next_fn.call(d):
					break
	if not line_clear_in_region(s, fx, fy, x0, y0):
		if line_clear_in_region(s, fx, fy, straight_x, straight_y):
			x0 = straight_x
			y0 = straight_y
		else:
			@warning_ignore("integer_division")
			y0 = int(path[0] / 72)
			x0 = path[0] % 72
	w_ref[0] = x0 + left
	w_ref[1] = y0 + top
	return true

static func bfs_next_step_dir(s: Uw2SeaScene, fl: Dictionary, target_opt: Variant = null) -> int:
	var t_pt: Vector2i = target_opt if target_opt is Vector2i else Vector2i(int(fl.get("midX", 0)), int(fl.get("midY", 0)))
	if not path_field(s, fl, t_pt):
		var w_ref := [t_pt.x, t_pt.y]
		if not find_reachable_region_waypoint(s, fl, w_ref):
			return -1
		t_pt = Vector2i(int(w_ref[0]), int(w_ref[1]))
		if not path_field(s, fl, t_pt):
			return -1
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var sx := int(fl.get("x", 0)) - left
	var sy := int(fl.get("y", 0)) - top
	if sx < 0 or sx >= 72 or sy < 0 or sy >= 72:
		return -1
	var best := s.path_buf[sy * 72 + sx]
	var bd := -1
	for k in range(8):
		var nx := sx + int(Uw2SeaScene.NAV_STEPS[k]["dx"])
		var ny := sy + int(Uw2SeaScene.NAV_STEPS[k]["dy"])
		if nx < 0 or nx >= 72 or ny < 0 or ny >= 72:
			continue
		var w := s.path_buf[ny * 72 + nx]
		if w < best:
			best = w
			bd = k
	return heading_from_delta(int(Uw2SeaScene.NAV_STEPS[bd]["dx"]), int(Uw2SeaScene.NAV_STEPS[bd]["dy"])) if bd >= 0 else -1

static func near_sea(s: Uw2SeaScene, fl: Dictionary, w_ref: Array) -> bool:
	var D := [0, -2, 0, 2, 2, 0, -2, 0, -1, -2, 1, -2, 2, -1, 2, 1, -1, 2, 1, 2, -2, -1, -2, 1]
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var dx0 := int(fl.get("destX", 0))
	var dy0 := int(fl.get("destY", 0))
	if in_region(s, fx, fy):
		var left_n := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
		var top_n := s.buf_origin_y
		var filled := false
		var has_best := false
		var best_x := 0; var best_y := 0; var best_pc := 1 << 30; var best_d2 := 1e18
		for i in range(12):
			var wx := posmod(dx0 + int(D[2 * i]), Uw2SeaMap.SEA_WORLD_W)
			var wy := dy0 + int(D[2 * i + 1])
			var lx := wx - left_n
			var ly := wy - top_n
			if lx < 0 or ly < 0 or lx >= 72 or ly >= 72 or s.land_at(wx, wy):
				continue
			if not filled:
				_fill_dist_from_point(s, Vector2i(fx, fy))
				filled = true
			var pc := s.path_buf[ly * 72 + lx]
			if pc >= 0x800:
				continue
			var d2 := _wrap_dist2(s, fx, fy, wx, wy)
			if not has_best or pc < best_pc or (pc == best_pc and d2 < best_d2):
				has_best = true; best_x = wx; best_y = wy; best_pc = pc; best_d2 = d2
		if has_best:
			w_ref[0] = best_x; w_ref[1] = best_y
			return true
		if _hero_fix_delegate(s, fl) and resolve_delegated_port_id(s, fl) >= 0:
			return false
		for r in range(3, 7):
			var has_w := false; var wx_b := 0; var wy_b := 0; var w_pc := 1 << 30; var w_d2 := 1e18
			for dy in range(-r, r + 1):
				for dx in range(-r, r + 1):
					if maxi(absi(dx), absi(dy)) != r: continue
					var wx := posmod(dx0 + dx, Uw2SeaMap.SEA_WORLD_W)
					var wy := dy0 + dy
					var lx := wx - left_n
					var ly := wy - top_n
					if lx < 0 or ly < 0 or lx >= 72 or ly >= 72 or s.land_at(wx, wy): continue
					if not filled:
						_fill_dist_from_point(s, Vector2i(fx, fy))
						filled = true
					var pc := s.path_buf[ly * 72 + lx]
					if pc >= 0x800: continue
					var d2 := _wrap_dist2(s, fx, fy, wx, wy)
					if not has_w or pc < w_pc or (pc == w_pc and d2 < w_d2):
						has_w = true; wx_b = wx; wy_b = wy; w_pc = pc; w_d2 = d2
			if has_w:
				w_ref[0] = wx_b; w_ref[1] = wy_b
				return true
		w_ref[0] = dx0 + D[22]; w_ref[1] = dy0 + D[23]
		return false
	for i in range(12):
		var wx := dx0 + int(D[2 * i])
		var wy := dy0 + int(D[2 * i + 1])
		if not in_region(s, wx, wy) or s.land_at(wx, wy): continue
		if path_field(s, fl, Vector2i(wx, wy)):
			w_ref[0] = wx; w_ref[1] = wy
			return true
	return false

static func _way_target(s: Uw2SeaScene, fl: Dictionary, w_ref: Array) -> bool:
	var rmode := Uw2WorldHelpers.get_fleet_route_mode(fl)
	if (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) != 0:
		var b := int(fl.get("mission", 0))
		var dx0 := int(fl.get("destX", 0))
		var dy0 := int(fl.get("destY", 0))
		if (b <= 3 or b == 9) and in_region(s, dx0, dy0) and s.land_at(dx0, dy0):
			if _hero_fix_delegate(s, fl) and resolve_delegated_port_id(s, fl) >= 0:
				w_ref[0] = dx0; w_ref[1] = dy0
				return near_sea(s, fl, w_ref)
			near_sea(s, fl, w_ref)
			fl["destX"] = int(w_ref[0]); fl["destY"] = int(w_ref[1])
		w_ref[0] = int(fl.get("destX", 0)); w_ref[1] = int(fl.get("destY", 0))
	else:
		var n := Uw2WorldHelpers.get_fleet_route_pt(fl, int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODE_MASK"])
		var np := node_position(s, n)
		w_ref[0] = np.x; w_ref[1] = np.y
	return in_region(s, int(w_ref[0]), int(w_ref[1]))

static func _edge_target(s: Uw2SeaScene, fl: Dictionary, w_ref: Array) -> bool:
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var fm := fx % Uw2SeaMap.SEA_PAGE_W
	var tx := wrap_x(fx, int(w_ref[0]))
	var wy := int(w_ref[1])
	var try_edge := func(nx: int, ny: int) -> bool:
		if ny < 0 or ny >= Uw2SeaMap.SEA_WORLD_H: return false
		var wx := posmod(nx, Uw2SeaMap.SEA_WORLD_W)
		if s.safe_world_land_at(wx, ny): return false
		w_ref[0] = wx; w_ref[1] = ny
		return true
	if fm == 0 and fx > tx: return try_edge.call(fx - 2, fy)
	if fm >= Uw2SeaMap.SEA_PAGE_W - 2 and tx > fx: return try_edge.call(fx + 2, fy)
	if fy == 0 and wy < fy: return try_edge.call(fx, fy - 2)
	if fy == Uw2SeaMap.SEA_WORLD_H - 2 and wy > fy: return try_edge.call(fx, fy + 2)
	if fl != s.hero_fl():
		var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
		var top := s.buf_origin_y
		var rel_x := fx - left; var rel_y := fy - top
		if rel_x <= 0 and tx < left and try_edge.call(left - 2, fy): return true
		if rel_x >= 70 and tx >= left + 72 and try_edge.call(left + 72, fy): return true
		if rel_y <= 0 and wy < top and try_edge.call(fx, top - 2): return true
		if rel_y >= 70 and wy >= top + 72 and try_edge.call(fx, top + 72): return true
	return false

static func _clip_target(s: Uw2SeaScene, fl: Dictionary, w_ref: Array) -> bool:
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var x := wrap_x(fx, int(w_ref[0]))
	var y := int(w_ref[1])
	var q_fn := func(a: int, b: int, c: int) -> int:
		@warning_ignore("integer_division")
		return int((a * b) / c) if c != 0 else 0
	if left > x:
		y = y + q_fn.call(fy - y, left - x, fx - x); x = left
	elif left + Uw2SeaMap.SEA_BUF_INNER <= x:
		y = y + q_fn.call(fy - y, left - x + Uw2SeaMap.SEA_BUF_INNER - 2, fx - x); x = left + Uw2SeaMap.SEA_BUF_INNER - 2
	if top > y:
		x = x + q_fn.call(fx - x, top - y, fy - y); y = top
	elif top + Uw2SeaMap.SEA_BUF_INNER <= y:
		x = x + q_fn.call(fx - x, top - y + Uw2SeaMap.SEA_BUF_INNER - 2, fy - y); y = top + Uw2SeaMap.SEA_BUF_INNER - 2
	w_ref[0] = x; w_ref[1] = y
	return in_region(s, x, y)

static func find_reachable_region_waypoint(s: Uw2SeaScene, fl: Dictionary, w_ref: Array) -> bool:
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var sx := int(fl.get("x", 0)) - left
	var sy := int(fl.get("y", 0)) - top
	if sx < 0 or sy < 0 or sx >= 72 or sy >= 72:
		return false
	var tgt := [int(w_ref[0]), int(w_ref[1])]
	_way_target(s, fl, tgt)
	var tx := int(tgt[0]); var ty := int(tgt[1])
	var start_cell := sy * 72 + sx
	var allow_narrow := false
	var tail := _reachable_water_region_fast(s, start_cell, false)
	if tail <= 1:
		allow_narrow = true
		tail = _reachable_water_region_fast(s, start_cell, true)
	if tail <= 1:
		return false
	var q_arr := s._rw_q
	var dist_arr := s._rw_dist
	var best_score := 1e18
	var bx := -1
	var by := -1
	for i in range(tail):
		var idx := q_arr[i]
		var px := idx % 72
		@warning_ignore("integer_division")
		var py := int(idx / 72)
		if (px != 0 and px < 70 and py != 0 and py < 70) or (px == sx and py == sy):
			continue
		var wx := (left + px) % Uw2SeaMap.SEA_WORLD_W
		var wy := top + py
		var score := hypotf_2(float(s.wrap_delta_x(wx, tx)), float(ty - wy)) + float(dist_arr[idx]) * 0.25
		if score < best_score:
			best_score = score; bx = wx; by = wy
	if bx < 0 and not allow_narrow and not in_region(s, tx, ty):
		tail = _reachable_water_region_fast(s, start_cell, true)
		for i in range(tail):
			var idx := q_arr[i]
			var px := idx % 72
			@warning_ignore("integer_division")
			var py := int(idx / 72)
			if (px != 0 and px < 70 and py != 0 and py < 70) or (px == sx and py == sy):
				continue
			var wx := (left + px) % Uw2SeaMap.SEA_WORLD_W
			var wy := top + py
			var score := hypotf_2(float(s.wrap_delta_x(wx, tx)), float(ty - wy)) + float(dist_arr[idx]) * 0.25
			if score < best_score:
				best_score = score; bx = wx; by = wy
	if bx < 0:
		for i in range(tail):
			var idx := q_arr[i]
			var px := idx % 72
			@warning_ignore("integer_division")
			var py := int(idx / 72)
			if px == sx and py == sy:
				continue
			var wx := (left + px) % Uw2SeaMap.SEA_WORLD_W
			var wy := top + py
			var score := hypotf_2(float(s.wrap_delta_x(wx, tx)), float(ty - wy)) + float(dist_arr[idx]) * 0.25
			if score < best_score:
				best_score = score; bx = wx; by = wy
	if bx < 0:
		return false
	w_ref[0] = bx; w_ref[1] = by
	return true

static func hypotf_2(dx: float, dy: float) -> float:
	return Uw2SeaPhysics.hypotf_2(dx, dy)

static func _advance_region_step(s: Uw2SeaScene, fl: Dictionary, w_ref: Array) -> bool:
	if _way_target(s, fl, w_ref) and path_step(s, fl, w_ref, 1): return true
	if _edge_target(s, fl, w_ref): return true
	if _clip_target(s, fl, w_ref) and path_step(s, fl, w_ref, 1): return true
	if find_reachable_region_waypoint(s, fl, w_ref) and path_step(s, fl, w_ref, 1): return true
	return false

static func _path_stays_inside_region(s: Uw2SeaScene, fl: Dictionary, target: Vector2i) -> bool:
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var sx := int(fl.get("x", 0)) - left
	var sy := int(fl.get("y", 0)) - top
	var tx := target.x - left
	var ty := target.y - top
	var margin_ok := func(px: int, py: int) -> bool:
		var wx := (s.buf_origin_x + px) % Uw2SeaMap.SEA_PAGE_W
		var wy := s.buf_origin_y + py
		@warning_ignore("integer_division")
		var cx := clampi((int(wx / Uw2SeaMap.SEA_CELL) % Uw2SeaMap.SEA_PAGE_COLS) - 1, 0, Uw2SeaMap.SEA_BUF_MAX_COL)
		@warning_ignore("integer_division")
		var cy := clampi(int(wy / Uw2SeaMap.SEA_CELL) - 1, 0, Uw2SeaMap.SEA_BUF_MAX_ROW)
		var rel_tx := tx + s.buf_origin_x - cx * 24
		var rel_ty := ty + s.buf_origin_y - cy * 24
		var min_x := 0 if cx == 0 else 2; var max_x := 72 if cx == Uw2SeaMap.SEA_BUF_MAX_COL else 70
		var min_y := 0 if cy == 0 else 2; var max_y := 72 if cy == Uw2SeaMap.SEA_BUF_MAX_ROW else 70
		return rel_tx >= min_x and rel_tx < max_x and rel_ty >= min_y and rel_ty < max_y
	if not margin_ok.call(sx, sy): return false
	if sx == tx and sy == ty: return true
	var direct_steps := maxi(absi(tx - sx), absi(ty - sy))
	var has_nodes_left := (int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODES_LEFT"]) != 0
	var cur := s._last_path_entry_cell if s._last_path_entry_cell >= 0 else (sy * 72 + sx)
	var px := cur % 72
	@warning_ignore("integer_division")
	var py := int(cur / 72)
	for step_i in range(256):
		if not margin_ok.call(px, py): return false
		if px == tx and py == ty:
			return (not has_nodes_left) or step_i <= direct_steps + 10
		var best_v := s.path_buf[py * 72 + px]
		var nx := px; var ny := py
		for k in range(8):
			var qx := px + int(Uw2SeaScene.NAV_STEPS[k]["dx"])
			var qy := py + int(Uw2SeaScene.NAV_STEPS[k]["dy"])
			if qx < 0 or qx >= 72 or qy < 0 or qy >= 72: continue
			var v := s.path_buf[qy * 72 + qx]
			if v < best_v:
				best_v = v; nx = qx; ny = qy
		if nx == px and ny == py: break
		px = nx; py = ny
	return false

static func _try_direct_in_region_dest(s: Uw2SeaScene, fl: Dictionary) -> bool:
	var dx0 := int(fl.get("destX", 0))
	var dy0 := int(fl.get("destY", 0))
	if not in_region(s, dx0, dy0): return false
	var target := Vector2i(dx0, dy0)
	var b := int(fl.get("mission", 0))
	if (b <= 3 or b == 9) and s.land_at(dx0, dy0):
		var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
		var top := s.buf_origin_y
		var dx := s.wrap_delta_x(left, dx0)
		var dy := dy0 - top
		if dx < 4 or dx >= 68 or dy < 4 or dy >= 68: return false
		var tmp := [dx0, dy0]
		if not near_sea(s, fl, tmp): return false
		target = Vector2i(int(tmp[0]), int(tmp[1]))
	if not path_field(s, fl, target): return false
	if not _path_stays_inside_region(s, fl, target): return false
	fl["routeFlags"] = int(fl.get("routeFlags", 0)) & ~Uw2Flags.RouteFlag["NODES_LEFT"]
	var rm := Uw2WorldHelpers.get_fleet_route_mode(fl)
	Uw2WorldHelpers.set_fleet_route_mode(fl, (rm & ~Uw2Flags.RouteMode["NODES_USED_UP"]) | Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"])
	return true

static func route_search(s: Uw2SeaScene, fl: Dictionary) -> bool:
	var unavailable := func() -> bool:
		fl["routeFlags"] = int(fl.get("routeFlags", 0)) & ~Uw2Flags.RouteFlag["NODES_LEFT"]
		var rm := Uw2WorldHelpers.get_fleet_route_mode(fl)
		Uw2WorldHelpers.set_fleet_route_mode(fl, (rm & ~(Uw2Flags.RouteMode["TO_MIDPOINT"] | Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"])) | Uw2Flags.RouteMode["NODES_USED_UP"])
		return false
	var fix := _hero_fix_delegate(s, fl)
	if (fix and not s._delegate_direct_fallback) or (not fix and fl != s.hero_fl()):
		if in_region(s, int(fl.get("x", 0)), int(fl.get("y", 0))) and _try_direct_in_region_dest(s, fl):
			return true
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var dx0 := int(fl.get("destX", 0))
	var dy0 := int(fl.get("destY", 0))
	if fx == dx0 and fy == dy0:
		var rm_eq := Uw2WorldHelpers.get_fleet_route_mode(fl)
		Uw2WorldHelpers.set_fleet_route_mode(fl, (rm_eq & ~Uw2Flags.RouteMode["NODES_USED_UP"]) | Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"])
		return true
	var s0 := nearest_node(s, fx, fy)
	var start := s0 & ~Uw2SeaScene.NEAREST_EXACT
	var goal := nearest_node(s, dx0, dy0) & ~Uw2SeaScene.NEAREST_EXACT
	if start >= s.nodes.size() or goal >= s.nodes.size():
		return unavailable.call()
	if fix and resolve_delegated_port_id(s, fl) >= 0:
		var nearest_p := node_position(s, goal)
		var d2 := _wrap_dist2(s, nearest_p.x, nearest_p.y, dx0, dy0)
		if d2 < float(Uw2SeaMap.SEA_BUF_INNER * Uw2SeaMap.SEA_BUF_INNER):
			goal = port_approach_node(s, dx0, dy0, goal)
		elif not s._delegate_direct_fallback and has_open_sea_approach(s, fl):
			fl["routeFlags"] = int(fl.get("routeFlags", 0)) & ~Uw2Flags.RouteFlag["NODES_LEFT"]
			var rm2 := Uw2WorldHelpers.get_fleet_route_mode(fl)
			Uw2WorldHelpers.set_fleet_route_mode(fl, (rm2 & ~Uw2Flags.RouteMode["NODES_USED_UP"]) | Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"])
			return true
	if (s0 & Uw2SeaScene.NEAREST_EXACT) != 0 and start == goal:
		var rm3 := Uw2WorldHelpers.get_fleet_route_mode(fl)
		Uw2WorldHelpers.set_fleet_route_mode(fl, rm3 | Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"])
		return true

	var hero_only := (fl == s.hero_fl())
	var count := s._node_count
	if count == 0:
		return unavailable.call()
	var spfa_best: PackedFloat64Array
	var spfa_next: PackedInt32Array
	if not hero_only and s._npc_spfa_cache.has(goal):
		var ce: Array = s._npc_spfa_cache[goal]
		spfa_best = ce[0]
		spfa_next = ce[1]
	else:
		s._spfa_best.fill(1e18)
		s._spfa_next.fill(-1)
		s._spfa_inq.fill(0)
		s._spfa_best[goal] = 0.0
		s._spfa_q.clear()
		s._spfa_q.append(goal)
		s._spfa_inq[goal] = 1
		var qi := 0
		while qi < s._spfa_q.size():
			var u := s._spfa_q[qi]; qi += 1
			s._spfa_inq[u] = 0
			var cu := s._spfa_best[u]
			var u_base := u * 4
			for k in range(4):
				var nb := s._node_link[u_base + k]
				if nb < 0: continue
				if hero_only and nb != start and not Uw2WorldHelpers.is_explore_location_node_marked(s.st, nb): continue
				var w := s._node_cost[u_base + k]
				var nb_base := nb * 4
				for j in range(4):
					if s._node_link[nb_base + j] == u:
						w = s._node_cost[nb_base + j]
						break
				var nc := cu + w
				if nc < s._spfa_best[nb]:
					s._spfa_best[nb] = nc
					s._spfa_next[nb] = u
					if s._spfa_inq[nb] == 0:
						s._spfa_q.append(nb); s._spfa_inq[nb] = 1
		if not hero_only:
			spfa_best = s._spfa_best.duplicate()
			spfa_next = s._spfa_next.duplicate()
			if s._npc_spfa_order.size() >= 32:
				var evict := s._npc_spfa_order.pop_front() as int
				s._npc_spfa_cache.erase(evict)
			s._npc_spfa_order.append(goal)
			s._npc_spfa_cache[goal] = [spfa_best, spfa_next]
		else:
			spfa_best = s._spfa_best
			spfa_next = s._spfa_next

	var entry := -1
	var best_score := 1e18
	if in_region(s, fx, fy):
		var left_e := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
		var top_e := s.buf_origin_y
		var filled := false
		for i in range(count):
			if spfa_best[i] >= 1e17: continue
			var tx_e := s._node_x[i] - left_e
			var ty_e := s._node_y[i] - top_e
			if tx_e < 0 or ty_e < 0 or tx_e >= 72 or ty_e >= 72: continue
			if not filled:
				_fill_dist_from_point(s, Vector2i(fx, fy))
				filled = true
			var d_e := s.path_buf[ty_e * 72 + tx_e]
			if d_e >= 0x800: continue
			var score := float(d_e) * 2.15 + spfa_best[i]
			if score < best_score:
				best_score = score; entry = i
	if entry < 0:
		if spfa_best[start] < 1e17:
			entry = start
			var n1 := spfa_next[start]
			if n1 >= 0 and (s0 & Uw2SeaScene.NEAREST_EXACT) == 0:
				var sp := node_position(s, start)
				var np1 := node_position(s, n1)
				var dot := float(s.wrap_delta_x(fx, sp.x) * s.wrap_delta_x(fx, np1.x) + (sp.y - fy) * (np1.y - fy))
				if dot <= 0.0 and _wrap_dist2(s, fx, fy, np1.x, np1.y) <= _wrap_dist2(s, sp.x, sp.y, np1.x, np1.y) * 1.2:
					entry = n1
		else:
			return unavailable.call()
	if entry >= 0:
		var ep := node_position(s, entry)
		if ep.x == fx and ep.y == fy:
			if entry == goal:
				var rm4 := Uw2WorldHelpers.get_fleet_route_mode(fl)
				Uw2WorldHelpers.set_fleet_route_mode(fl, (rm4 & ~Uw2Flags.RouteMode["NODES_USED_UP"]) | Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"])
				return true
			if spfa_next[entry] >= 0:
				entry = spfa_next[entry]
		var path: Array[int] = []
		var cur := entry
		while cur >= 0 and path.size() < 4:
			path.append(cur)
			if cur == goal: break
			cur = spfa_next[cur]
		var slot := int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODE_MASK"]
		for _g in range(4):
			if (_ROUTE_AE[slot & 3] & int(fl.get("routeFlags", 0))) == 0: break
			slot = (slot + 1) & 3
		for i in range(path.size()):
			if (int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODES_LEFT"]) == Uw2Flags.RouteFlag["NODES_LEFT"]:
				break
			fl["routeFlags"] = int(fl.get("routeFlags", 0)) | _ROUTE_AE[slot & 3]
			Uw2WorldHelpers.set_fleet_route_pt(fl, slot, path[i])
			if path[i] == goal:
				Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) | Uw2Flags.RouteMode["FINAL_NODE"])
				break
			slot = (slot + 1) & 3
	Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) & ~Uw2Flags.RouteMode["NODES_USED_UP"])
	return true

static func next_node(fl: Dictionary, node_slot: int) -> void:
	var c := int(fl.get("routeFlags", 0)) & ~int(_ROUTE_AE[node_slot & 3]) & 0xFFFF
	c = (c & ~Uw2Flags.RouteFlag["NODE_MASK"]) | ((node_slot + 1) & 3) | Uw2Flags.RouteFlag["NODE_ADVANCED"]
	fl["routeFlags"] = c
	if (c & Uw2Flags.RouteFlag["NODES_LEFT"]) == 0:
		Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) | Uw2Flags.RouteMode["NODES_USED_UP"])

static func region_route(s: Uw2SeaScene, fl: Dictionary) -> bool:
	var fix := _hero_fix_delegate(s, fl)
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var dx0 := int(fl.get("destX", 0))
	var dy0 := int(fl.get("destY", 0))
	var rmode := Uw2WorldHelpers.get_fleet_route_mode(fl)
	if fix and (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) == 0 and not s._delegate_direct_fallback:
		var close := 1 if (absi(s.wrap_delta_x(fx, dx0)) <= 22 and absi(dy0 - fy) <= 22) else 0
		var reg_key := (s.item << 16) | s.region | (close << 24)
		if s._last_direct_check_key != reg_key:
			s._last_direct_check_key = reg_key
			if _try_direct_in_region_dest(s, fl):
				Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) & ~Uw2Flags.RouteMode["TO_MIDPOINT"])
	rmode = Uw2WorldHelpers.get_fleet_route_mode(fl)
	var mx := int(fl.get("midX", 0))
	var my := int(fl.get("midY", 0))
	if (rmode & Uw2Flags.RouteMode["TO_MIDPOINT"]) != 0:
		var stale := (mx == 0 and my == 0) or s.safe_world_land_at(mx, my) or absi(s.wrap_delta_x(fx, mx)) > 74 or absi(my - fy) > 74
		if stale:
			Uw2WorldHelpers.set_fleet_route_mode(fl, rmode & ~Uw2Flags.RouteMode["TO_MIDPOINT"])
	rmode = Uw2WorldHelpers.get_fleet_route_mode(fl)
	var w_ref := [int(fl.get("midX", 0)), int(fl.get("midY", 0))]
	if (rmode & Uw2Flags.RouteMode["TO_MIDPOINT"]) == 0:
		Uw2WorldHelpers.set_fleet_route_mode(fl, rmode | Uw2Flags.RouteMode["RESET_LINE"] | Uw2Flags.RouteMode["TO_MIDPOINT"])
	else:
		var at_mid := int(w_ref[0]) == fx and int(w_ref[1]) == fy
		var near_mid := (int(w_ref[0]) != dx0 or int(w_ref[1]) != dy0) and absi(s.wrap_delta_x(fx, int(w_ref[0]))) <= 1 and absi(int(w_ref[1]) - fy) <= 1
		if not at_mid and not near_mid:
			return true
		var prev_mx := int(w_ref[0]); var prev_my := int(w_ref[1])
		if near_mid and not at_mid:
			Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) & ~Uw2Flags.RouteMode["TO_MIDPOINT"])
		var node_slot := int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODE_MASK"]
		var np := node_position(s, Uw2WorldHelpers.get_fleet_route_pt(fl, node_slot))
		if np.x == fx and np.y == fy:
			next_node(fl, node_slot)
		rmode = Uw2WorldHelpers.get_fleet_route_mode(fl)
		if (rmode & Uw2Flags.RouteMode["NODES_USED_UP"]) != 0:
			if (rmode & Uw2Flags.RouteMode["FINAL_NODE"]) != 0:
				Uw2WorldHelpers.set_fleet_route_mode(fl, rmode | Uw2Flags.RouteMode["TO_DESTINATION"])
			elif not route_search(s, fl):
				return false
		if _advance_region_step(s, fl, w_ref):
			fl["midX"] = int(w_ref[0]); fl["midY"] = int(w_ref[1])
			var nm := Uw2WorldHelpers.get_fleet_route_mode(fl) | Uw2Flags.RouteMode["TO_MIDPOINT"]
			if int(w_ref[0]) != prev_mx or int(w_ref[1]) != prev_my:
				nm |= Uw2Flags.RouteMode["RESET_LINE"]
			Uw2WorldHelpers.set_fleet_route_mode(fl, nm)
			return true
		rmode = Uw2WorldHelpers.get_fleet_route_mode(fl)
		if (fix or fl != s.hero_fl()) and (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) != 0:
			if fix: s._delegate_direct_fallback = true
			Uw2WorldHelpers.set_fleet_route_mode(fl, (rmode & ~(Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"] | Uw2Flags.RouteMode["TO_MIDPOINT"])) | Uw2Flags.RouteMode["NODES_USED_UP"])
			fl["routeFlags"] = int(fl.get("routeFlags", 0)) & ~Uw2Flags.RouteFlag["NODES_LEFT"]
			if route_search(s, fl) and _advance_region_step(s, fl, w_ref):
				fl["midX"] = int(w_ref[0]); fl["midY"] = int(w_ref[1])
				Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) | Uw2Flags.RouteMode["RESET_LINE"] | Uw2Flags.RouteMode["TO_MIDPOINT"])
				return true
		Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) & ~Uw2Flags.RouteMode["TO_MIDPOINT"])
		return false

	rmode = Uw2WorldHelpers.get_fleet_route_mode(fl)
	if (rmode & Uw2Flags.RouteMode["NODES_USED_UP"]) != 0:
		if (rmode & Uw2Flags.RouteMode["FINAL_NODE"]) != 0:
			Uw2WorldHelpers.set_fleet_route_mode(fl, rmode | Uw2Flags.RouteMode["TO_DESTINATION"])
		elif not route_search(s, fl):
			return false
	if _advance_region_step(s, fl, w_ref):
		fl["midX"] = int(w_ref[0]); fl["midY"] = int(w_ref[1])
		Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) | Uw2Flags.RouteMode["RESET_LINE"] | Uw2Flags.RouteMode["TO_MIDPOINT"])
		return true
	rmode = Uw2WorldHelpers.get_fleet_route_mode(fl)
	if (fix or fl != s.hero_fl()) and (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) != 0:
		if fix: s._delegate_direct_fallback = true
		Uw2WorldHelpers.set_fleet_route_mode(fl, (rmode & ~(Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"] | Uw2Flags.RouteMode["TO_MIDPOINT"])) | Uw2Flags.RouteMode["NODES_USED_UP"])
		fl["routeFlags"] = int(fl.get("routeFlags", 0)) & ~Uw2Flags.RouteFlag["NODES_LEFT"]
		if route_search(s, fl) and _advance_region_step(s, fl, w_ref):
			fl["midX"] = int(w_ref[0]); fl["midY"] = int(w_ref[1])
			Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) | Uw2Flags.RouteMode["RESET_LINE"] | Uw2Flags.RouteMode["TO_MIDPOINT"])
			return true
	Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) & ~Uw2Flags.RouteMode["TO_MIDPOINT"])
	return false

static func route_fleet(s: Uw2SeaScene, fl: Dictionary) -> bool:
	var node_slot := int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODE_MASK"]
	var n := Uw2WorldHelpers.get_fleet_route_pt(fl, node_slot)
	var np := node_position(s, n)
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	if fx == int(fl.get("destX", 0)) and fy == int(fl.get("destY", 0)):
		return false
	var rmode := Uw2WorldHelpers.get_fleet_route_mode(fl)
	if np.x == fx and np.y == fy:
		next_node(fl, node_slot)
	elif (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) == 0 and (int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODES_LEFT"]) != 0:
		var nleft := int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODES_LEFT"]
		var multi_left := (nleft & (nleft - Uw2Flags.RouteFlag["NODE_STEP"])) != 0
		if (multi_left or (rmode & Uw2Flags.RouteMode["FINAL_NODE"]) == 0) and absi(s.wrap_delta_x(fx, np.x)) <= 2 and absi(np.y - fy) <= 2:
			if not in_region(s, np.x, np.y) or path_field(s, fl, np):
				next_node(fl, node_slot)
				Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) & ~Uw2Flags.RouteMode["TO_MIDPOINT"])
	if in_region(s, fx, fy):
		return region_route(s, fl)
	Uw2WorldHelpers.set_fleet_route_mode(fl, Uw2WorldHelpers.get_fleet_route_mode(fl) & ~Uw2Flags.RouteMode["TO_MIDPOINT"])
	rmode = Uw2WorldHelpers.get_fleet_route_mode(fl)
	if (rmode & Uw2Flags.RouteMode["NODES_USED_UP"]) == 0:
		return true
	if (rmode & Uw2Flags.RouteMode["FINAL_NODE"]) != 0:
		Uw2WorldHelpers.set_fleet_route_mode(fl, rmode | Uw2Flags.RouteMode["TO_DESTINATION"])
		return true
	return route_search(s, fl)

static func auto_steer(s: Uw2SeaScene, fl: Dictionary) -> int:
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	if fx == int(fl.get("destX", 0)) and fy == int(fl.get("destY", 0)):
		return 8
	if not route_fleet(s, fl):
		return 0xFF
	var rmode := Uw2WorldHelpers.get_fleet_route_mode(fl)
	var tx := 0; var ty := 0
	if (rmode & Uw2Flags.RouteMode["TO_MIDPOINT"]) != 0:
		tx = int(fl.get("midX", 0)); ty = int(fl.get("midY", 0))
	elif (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) != 0:
		tx = int(fl.get("destX", 0)); ty = int(fl.get("destY", 0))
	else:
		var np := node_position(s, Uw2WorldHelpers.get_fleet_route_pt(fl, int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODE_MASK"]))
		tx = np.x; ty = np.y
	tx = wrap_x(fx, tx)
	var fix_hero := _hero_fix_delegate(s, fl)
	var cell_key := "%d,%d,%d,%d,%d" % [fx, fy, tx, ty, rmode & (Uw2Flags.RouteMode["TO_DESTINATION"] | Uw2Flags.RouteMode["TO_MIDPOINT"])] if fix_hero else ""
	if fix_hero and (rmode & Uw2Flags.RouteMode["RESET_LINE"]) == 0 and s._hero_auto_cell_key == cell_key and s._hero_auto_dir >= 0 and s._hero_auto_dir <= 7:
		return s._hero_auto_dir
	var dist_x := absi(fx - tx); var dist_y := absi(fy - ty)
	var rerr := int(fl.get("routeErr", 0))
	if (rmode & Uw2Flags.RouteMode["RESET_LINE"]) != 0:
		var span := dist_y if (fix_hero and dist_y >= dist_x) else dist_x
		@warning_ignore("integer_division")
		rerr = -int(span / 2)
		Uw2WorldHelpers.set_fleet_route_mode(fl, rmode & ~Uw2Flags.RouteMode["RESET_LINE"])
	var ex := 0; var ey := 0
	if dist_y < dist_x:
		ex = signi(tx - fx)
		rerr += dist_y
		if rerr >= 0:
			rerr -= dist_x; ey = signi(ty - fy)
	else:
		ey = signi(ty - fy)
		rerr += dist_x
		if rerr >= 0:
			rerr -= dist_y; ex = signi(tx - fx)
	fl["routeErr"] = rerr
	var dir := heading_from_delta(ex, ey)
	if fix_hero:
		s._hero_auto_cell_key = cell_key
		s._hero_auto_dir = dir
	return dir

static func find_region_entry(s: Uw2SeaScene, fl: Dictionary, target: Vector2i) -> Variant:
	var sz := Uw2SeaMap.SEA_BUF_INNER
	var last := sz - 2
	var left := s.item * Uw2SeaMap.SEA_PAGE_W + s.buf_origin_x
	var top := s.buf_origin_y
	var tx := target.x - left; var ty := target.y - top
	var fx := tx + s.wrap_delta_x(target.x, int(fl.get("x", 0)))
	var fy := int(fl.get("y", 0)) - top
	var wx := mini(last, tx); var wy := mini(last, ty)
	var cross_fn := func(a: int, b: int) -> float:
		if a < 0: return float(-a) / float(b - a) if b != a else 0.0
		if a > last: return float(a - last) / float(a - b) if a != b else 0.0
		return 0.0
	var frac := maxf(cross_fn.call(fx, wx), cross_fn.call(fy, wy))
	var px := int(roundf(float(fx) + float(wx - fx) * frac))
	var py := int(roundf(float(fy) + float(wy - fy) * frac))
	if px >= 0 and px < sz and py >= 0 and py < sz and not s.land_at(left + px, top + py) and line_clear_in_region(s, px, py, tx, ty):
		return Vector2i(left + px, top + py)
	var blocked := PackedByteArray(); blocked.resize(sz * sz)
	for y in range(sz):
		for x in range(sz):
			blocked[y * sz + x] = 1 if s.land_at(left + x, top + y) else 0
	var starts: Array[int] = []
	if tx >= 0 and tx < sz and ty >= 0 and ty < sz and blocked[ty * sz + tx] == 0:
		starts.append(ty * sz + tx)
	else:
		for off in Uw2SeaScene.DOCK_OFFSETS:
			var x := tx + int(off.x); var y := ty + int(off.y)
			if x >= 0 and x < sz and y >= 0 and y < sz and blocked[y * sz + x] == 0:
				starts.append(y * sz + x)
	var res := _reachable_water(blocked, starts, true)
	var q_arr: Array = res["q"]
	var best: Variant = null
	var best_d := 1e18
	for idx_v in q_arr:
		var n := int(idx_v)
		var x := n % sz
		@warning_ignore("integer_division")
		var y := int(n / sz)
		if x > last or y > last or (x != 0 and x != last and y != 0 and y != last):
			continue
		var d := float((x - px) * (x - px) + (y - py) * (y - py))
		if d < best_d:
			best_d = d; best = Vector2i(left + x, top + y)
	return best

static func compute_continuous_route_heading(s: Uw2SeaScene, fl: Dictionary, wx: float, wy: float) -> Variant:
	var rmode := Uw2WorldHelpers.get_fleet_route_mode(fl)
	var tx := 0; var ty := 0
	if (rmode & Uw2Flags.RouteMode["TO_MIDPOINT"]) != 0:
		tx = int(fl.get("midX", 0)); ty = int(fl.get("midY", 0))
	elif (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) != 0:
		tx = int(fl.get("destX", 0)); ty = int(fl.get("destY", 0))
	else:
		var np := node_position(s, Uw2WorldHelpers.get_fleet_route_pt(fl, int(fl.get("routeFlags", 0)) & Uw2Flags.RouteFlag["NODE_MASK"]))
		tx = np.x; ty = np.y
	var dx := Uw2SeaPhysics.wrap_delta_x(wx, float(tx))
	var dy := float(ty) - wy
	var min_d2 := 0.25 if (fl == s.hero_fl() and (rmode & Uw2Flags.RouteMode["TO_DESTINATION"]) != 0 and (int(s.st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["AUTO_DESTINATION"]) != 0) else 0.04
	if dx * dx + dy * dy < min_d2:
		return null
	return Uw2SeaPhysics.normalize_angle(atan2(dx, -dy))

static func recover_delegate_route(s: Uw2SeaScene, fl: Dictionary) -> void:
	s._hero_auto_cell_key = ""
	s._hero_auto_dir = -1
	var rmode := Uw2WorldHelpers.get_fleet_route_mode(fl)
	Uw2WorldHelpers.set_fleet_route_mode(fl, (rmode & ~(Uw2Flags.RouteMode["FINAL_NODE"] | Uw2Flags.RouteMode["TO_DESTINATION"] | Uw2Flags.RouteMode["TO_MIDPOINT"])) | Uw2Flags.RouteMode["RESET_LINE"] | Uw2Flags.RouteMode["NODES_USED_UP"])
	fl["routeFlags"] = int(fl.get("routeFlags", 0)) & ~Uw2Flags.RouteFlag["NODES_LEFT"]
	route_search(s, fl)

static func reset_delegate_route_state(s: Uw2SeaScene, port_id: int = -1) -> void:
	s._hero_auto_cell_key = ""
	s._hero_auto_dir = -1
	s._delegate_direct_fallback = false
	s._last_direct_check_key = -1
	s._delegate_port_id = port_id

static func resolve_delegated_port_id(s: Uw2SeaScene, fl: Dictionary) -> int:
	if (int(s.st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["AUTO_DESTINATION"]) != 0:
		return -1
	if s._delegate_port_id >= 0 and s._delegate_port_id < Uw2WorldHelpers.TOTAL_PORTS:
		var pr := s.st.port(s._delegate_port_id)
		if int(pr.get("x", -1)) == int(fl.get("destX", -2)) and int(pr.get("y", -1)) == int(fl.get("destY", -2)):
			return s._delegate_port_id
	return s.port_id_at(int(fl.get("destX", 0)), int(fl.get("destY", 0)))

static func is_at_target_dock_ring(s: Uw2SeaScene, fl: Dictionary, target_pid: int) -> bool:
	if target_pid < 0 or target_pid >= Uw2WorldHelpers.TOTAL_PORTS:
		return false
	var pr := s.st.port(target_pid)
	var px := int(pr.get("x", 0)); var py := int(pr.get("y", 0))
	var fx := int(fl.get("x", 0)); var fy := int(fl.get("y", 0))
	for off in Uw2SeaScene.DOCK_OFFSETS:
		if fx == posmod(px + off.x, Uw2SeaMap.SEA_WORLD_W) and fy == py + off.y:
			return true
	return false

static func can_delegate(s: Uw2SeaScene) -> bool:
	if (int(s.st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		return false
	for i in range(Uw2Flags.PARTY_SLOTS):
		var n: Variant = s.st.party_crew(i)
		if n == null: continue
		var p := s.st.person(int(n))
		if int(p.get("role", 0)) == 3:
			return (int(p.get("skills", 0)) & Uw2Flags.SkillFlag["SURVEY"]) != 0
	return false

static func delegated_port_name(s: Uw2SeaScene) -> String:
	var sf2 := int(s.st.get_global("seaFlags2", 0))
	if (sf2 & Uw2Flags.SeaFlag2["DELEGATED"]) == 0 or (sf2 & Uw2Flags.SeaFlag2["AUTO_DESTINATION"]) != 0:
		return ""
	var fl := s.hero_fl()
	var pid := resolve_delegated_port_id(s, fl)
	if pid >= 0:
		return Uw2TextUtil.clean_text(str(s.st.port(pid).get("name", "")))
	for i in range(Uw2WorldHelpers.TOTAL_PORTS):
		var pr := s.st.port(i)
		if (int(pr.get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) == 0: continue
		if absi(s.wrap_delta_x(int(pr.get("x", 0)), int(fl.get("destX", 0)))) <= 2 and absi(int(pr.get("y", 0)) - int(fl.get("destY", 0))) <= 2:
			return Uw2TextUtil.clean_text(str(pr.get("name", "")))
	return ""

static func _apply_port_delegate(s: Uw2SeaScene, port_id: int) -> bool:
	if port_id < 0 or port_id >= Uw2WorldHelpers.TOTAL_PORTS:
		return false
	var pr := s.st.port(port_id)
	if (int(pr.get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) == 0:
		return false
	var fl := s.hero_fl()
	reset_delegate_route_state(s, port_id)
	fl["destX"] = int(pr.get("x", 0)); fl["destY"] = int(pr.get("y", 0))
	fl["routeFlags"] = Uw2Flags.RouteFlag["NEEDS_ROUTE"]; fl["mission"] = 0
	s.st.set_global("seaFlags2", (int(s.st.get_global("seaFlags2", 0)) & ~(Uw2Flags.SeaFlag2["STOPPED"] | Uw2Flags.SeaFlag2["AUTO_MASK"])) | Uw2Flags.SeaFlag2["DELEGATED"])
	s.state_changed.emit()
	return true

static func delegate_to_port(s: Uw2SeaScene, port_id: int) -> bool:
	if not can_delegate(s):
		return false
	return _apply_port_delegate(s, port_id)

static func delegate_to_coord(s: Uw2SeaScene, wx: int, wy: int) -> bool:
	if (int(s.st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		return false
	var cx := posmod(wx, Uw2SeaMap.SEA_WORLD_W)
	var cy := clampi(wy, 0, Uw2SeaMap.SEA_WORLD_H - 1)
	var pid := s.port_id_at(cx, cy)
	if pid >= 0:
		return _apply_port_delegate(s, pid)
	var fl := s.hero_fl()
	reset_delegate_route_state(s, -1)
	fl["destX"] = cx; fl["destY"] = cy
	fl["routeFlags"] = Uw2Flags.RouteFlag["NEEDS_ROUTE"] | Uw2Flags.RouteFlag["TO_DESTINATION"]
	fl["mission"] = 0
	s.st.set_global("seaFlags2", (int(s.st.get_global("seaFlags2", 0)) & ~(Uw2Flags.SeaFlag2["STOPPED"] | Uw2Flags.SeaFlag2["AUTO_MASK"])) | Uw2Flags.SeaFlag2["DELEGATED"] | Uw2Flags.SeaFlag2["AUTO_DESTINATION"])
	s.state_changed.emit()
	return true

static func cancel_delegate(s: Uw2SeaScene) -> void:
	s.st.set_global("seaFlags2", int(s.st.get_global("seaFlags2", 0)) & ~Uw2Flags.SeaFlag2["AUTO_MASK"])
	reset_delegate_route_state(s, -1)
	s.sea_panel()
	s.state_changed.emit()

static func heading_tick(s: Uw2SeaScene) -> Dictionary:
	var sf2 := int(s.st.get_global("seaFlags2", 0))
	if (sf2 & Uw2Flags.SeaFlag2["AUTO_MASK"]) == 0:
		return {}
	var fl := s.hero_fl()
	var target_pid := resolve_delegated_port_id(s, fl)
	var rem_dx := 0.0
	var rem_dy := 0.0
	var reached := false
	if target_pid >= 0:
		reached = is_at_target_dock_ring(s, fl, target_pid)
	else:
		var hb: Dictionary = s.physics.bodies.get(s.hero_fleet_ref, {})
		if not hb.is_empty():
			rem_dx = Uw2SeaPhysics.wrap_delta_x(float(hb["wx"]), float(fl.get("destX", 0)))
			rem_dy = float(fl.get("destY", 0)) - float(hb["wy"])
			reached = (rem_dx * rem_dx + rem_dy * rem_dy <= 0.25)
		reached = reached or (int(fl.get("x", 0)) == int(fl.get("destX", 0)) and int(fl.get("y", 0)) == int(fl.get("destY", 0)))
	if reached:
		var hb_arr: Dictionary = s.physics.bodies.get(s.hero_fleet_ref, {})
		if not hb_arr.is_empty():
			hb_arr["targetHeadingRad"] = float(hb_arr["headingRad"])
			hb_arr["vx"] = 0.0
			hb_arr["vy"] = 0.0
		if target_pid >= 0:
			return {"arrived_port": target_pid}
		s.stop_navigation()
		return {"arrived_coord": true}
	var dir := auto_steer(s, fl)
	if dir > 7:
		recover_delegate_route(s, fl)
		dir = auto_steer(s, fl)
	if dir > 7:
		s.stop_navigation()
		return {}
	fl["dir"] = dir
	s.needle = dir
	return {}
