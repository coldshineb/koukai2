class_name Uw2WorldMap
extends RefCounted
## World sea map region & coastline decoder

const LAND_MIN := 0x10 # Uw2SeaMap.SeaTile["LAND_MIN"]
const CHART_LAND_MIN := 0x10
const PLAIN_TROPIC := 0x00
const PLAIN_TEMPERATE := 0x20
const PLAIN_POLAR := 0x40
const PLAIN_SHORE := 0x60

var codes: PackedByteArray
var _cs_buf: PackedByteArray = PackedByteArray()
var _l_buf: PackedByteArray = PackedByteArray()
var _c26_raw: PackedByteArray = PackedByteArray()
var _c26_l: PackedByteArray = PackedByteArray()
var _pos_st_ref: WeakRef = null
var _port_pos_map: Dictionary = {}
var _disc_pos_map: Dictionary = {}
var _tile_land_min: int = 0
var _tile_chart_land_min: int = 0
var _tile_tropic: int = 0
var _tile_temperate: int = 0
var _tile_polar: int = 0
var _tile_shore: int = 0
var _tile_consts_ready: bool = false

func _init(p_codes: PackedByteArray = PackedByteArray()) -> void:
	codes = p_codes
	_ensure_tile_consts()

func _ensure_tile_consts() -> void:
	if _tile_consts_ready:
		return
	_tile_land_min = int(Uw2SeaMap.SeaTile["LAND_MIN"])
	_tile_chart_land_min = int(Uw2SeaMap.SeaTile["CHART_LAND_MIN"])
	_tile_tropic = int(Uw2SeaMap.SeaTile["PLAIN_TROPIC"])
	_tile_temperate = int(Uw2SeaMap.SeaTile["PLAIN_TEMPERATE"])
	_tile_polar = int(Uw2SeaMap.SeaTile["PLAIN_POLAR"])
	_tile_shore = int(Uw2SeaMap.SeaTile["PLAIN_SHORE"])
	_tile_consts_ready = true

func _ensure_pos_maps(st: Uw2GameState) -> void:
	if _pos_st_ref != null and _pos_st_ref.get_ref() == st:
		return
	_pos_st_ref = weakref(st)
	_port_pos_map.clear()
	_disc_pos_map.clear()
	var ports: Array = st.tables().get("ports", [])
	for i in range(ports.size()):
		var p: Dictionary = ports[i]
		var px := int(p.get("x", -1))
		var py := int(p.get("y", -1))
		if px >= 0 and py >= 0:
			var k := (py << 12) | px
			if not _port_pos_map.has(k):
				_port_pos_map[k] = i
	var discs: Array = st.tables().get("discoveries", [])
	for i in range(discs.size()):
		var d: Dictionary = discs[i]
		var dx := int(d.get("x", -1))
		var dy := int(d.get("y", -1))
		if dx >= 0 and dy >= 0:
			var k := (dy << 12) | dx
			if not _disc_pos_map.has(k):
				_disc_pos_map[k] = i

func terrain_tile(code: int, quadrant: int) -> int:
	if code < 0 or code >= Uw2SeaTiles.TERRAIN_QUAD_NW.size():
		return 0
	match quadrant:
		0: return Uw2SeaTiles.TERRAIN_QUAD_NW[code]
		1: return Uw2SeaTiles.TERRAIN_QUAD_NE[code]
		2: return Uw2SeaTiles.TERRAIN_QUAD_SW[code]
		_: return Uw2SeaTiles.TERRAIN_QUAD_SE[code]

func cells(item: int, idx: int) -> PackedByteArray:
	if _cs_buf.size() != 36 * 36:
		_cs_buf.resize(36 * 36)
	_cs_buf.fill(0)
	if codes.is_empty():
		return _cs_buf
	var c_sz := codes.size()
	for r in range(3):
		for c in range(3):
			var src := (item * 1350 + idx + r * 30 + c) * 144
			for y in range(12):
				var dst := (r * 12 + y) * 36 + c * 12
				var srow := src + y * 12
				if srow + 12 <= c_sz:
					for x in range(12):
						_cs_buf[dst + x] = codes[srow + x]
	return _cs_buf

func port_at(st: Uw2GameState, x: int, y: int) -> int:
	_ensure_pos_maps(st)
	return int(_port_pos_map.get((y << 12) | x, 65535))

func disc_at(st: Uw2GameState, x: int, y: int) -> int:
	_ensure_pos_maps(st)
	return int(_disc_pos_map.get((y << 12) | x, 65535))

func decode_chunk_24(st: Uw2GameState, wcol: int, wrow: int, out24: PackedByteArray) -> void:
	## Decodes a single 24x24 sea tile chunk bit-for-bit identically to extracting it from decode().
	_ensure_tile_consts()
	_ensure_pos_maps(st)
	if out24.size() != 576:
		out24.resize(576)
	if _c26_raw.size() != 676:
		_c26_raw.resize(676)
		_c26_l.resize(676)
	if codes.is_empty():
		out24.fill(0)
		return
	var land_min := _tile_land_min
	var chart_min := _tile_chart_land_min
	var tropic := _tile_tropic
	var temp_off := _tile_temperate - tropic
	var polar_off := _tile_polar - tropic
	var shore := _tile_shore
	var shore_off := shore - tropic
	var q_nw := Uw2SeaTiles.TERRAIN_QUAD_NW
	var q_ne := Uw2SeaTiles.TERRAIN_QUAD_NE
	var q_sw := Uw2SeaTiles.TERRAIN_QUAD_SW
	var q_se := Uw2SeaTiles.TERRAIN_QUAD_SE
	var coast_land := Uw2SeaTiles.COAST_LAND_CENTER
	var coast_water := Uw2SeaTiles.COAST_WATER_CENTER
	@warning_ignore("integer_division")
	var it_idx := int(wcol / 30)
	var lc := wcol % 30
	var min_x := it_idx * 720
	var max_x := min_x + 719
	var wx0 := wcol * 24
	var wy0 := wrow * 24
	var c_sz := codes.size()
	var it_base := it_idx * 1350
	for ty in range(26):
		var wy := clampi(wy0 + ty - 1, 0, 1079)
		@warning_ignore("integer_division")
		var cy := int(wy / 24)
		@warning_ignore("integer_division")
		var sy := int((wy % 24) / 2)
		var ybit := wy & 1
		var ro26 := ty * 26
		var cy_base := it_base + cy * 30
		for tx in range(26):
			var wx := clampi(wx0 + tx - 1, min_x, max_x)
			var lx := wx - min_x
			@warning_ignore("integer_division")
			var cx := int(lx / 24)
			@warning_ignore("integer_division")
			var sx := int((lx % 24) / 2)
			var c_idx := (cy_base + cx) * 144 + sy * 12 + sx
			var v := codes[c_idx] if c_idx < c_sz else 0
			var quad := (ybit << 1) | (wx & 1)
			var rv := 0
			if v >= 0x10:
				var qt: int = int(q_nw[v]) if quad == 0 else (int(q_ne[v]) if quad == 1 else (int(q_sw[v]) if quad == 2 else int(q_se[v])))
				rv = qt if qt >= land_min else 0
			else:
				rv = tropic if (v & (8 >> quad)) != 0 else 0
			_c26_raw[ro26 + tx] = rv
			_c26_l[ro26 + tx] = 1 if rv >= chart_min else 0
	var row_off := polar_off if (wrow == 0 or wrow == 44) else (0 if (wrow >= 14 and wrow <= 30) else temp_off)
	var sea := tropic + row_off
	var total_ports := Uw2WorldHelpers.TOTAL_PORTS
	var total_discs := Uw2WorldHelpers.TOTAL_DISCOVERIES
	for ry in range(24):
		var y26 := ry + 1
		var ro26 := y26 * 26
		var out_ro := ry * 24
		var wy := wy0 + ry
		for rx in range(24):
			var x26 := rx + 1
			var idx26 := ro26 + x26
			var raw_v := _c26_raw[idx26]
			var val := raw_v
			if raw_v < shore:
				var m := (
					_c26_l[idx26 - 26]
					| (_c26_l[idx26 - 25] << 1)
					| (_c26_l[idx26 + 1] << 2)
					| (_c26_l[idx26 + 27] << 3)
					| (_c26_l[idx26 + 26] << 4)
					| (_c26_l[idx26 + 25] << 5)
					| (_c26_l[idx26 - 1] << 6)
					| (_c26_l[idx26 - 27] << 7)
				)
				var cv: int = int(coast_land[m]) if _c26_l[idx26] != 0 else int(coast_water[m])
				var near_s := (
					_c26_raw[idx26 - 26] == shore
					or _c26_raw[idx26 - 1] == shore
					or _c26_raw[idx26 + 1] == shore
					or _c26_raw[idx26 + 26] == shore
				)
				val = 0 if cv == 0 else (cv + (shore_off if near_s else row_off))
			# Re-apply terrain/port/discovery overlay (matches decode() pass 2)
			var lx := (wx0 + rx) - min_x
			@warning_ignore("integer_division")
			var cx := int(lx / 24)
			@warning_ignore("integer_division")
			var sx := int((lx % 24) / 2)
			@warning_ignore("integer_division")
			var sy := int(ry / 2)
			var c_idx := (it_base + wrow * 30 + cx) * 144 + sy * 12 + sx
			var v := codes[c_idx] if c_idx < c_sz else 0
			if v >= 0x10:
				if v == 0x10 or v == 0x12:
					var px := ((wx0 + rx) & ~1)
					var py := (wy & ~1)
					var id := int(_port_pos_map.get((py << 12) | px, 65535))
					var preg := int(st.port(id).get("region", 0)) if id < total_ports else 0
					if (preg & 16) == 0:
						val = sea
				elif v == 0x11:
					var dx := ((wx0 + rx) & ~1)
					var dy := (wy & ~1)
					var id := int(_disc_pos_map.get((dy << 12) | dx, 65535))
					var dflg := int(st.discovery(id).get("flags", 0)) if id < total_discs else 0
					if (dflg & 64) == 0:
						var prev_is_shore := (rx > 0 and out24[out_ro + rx - 1] == shore) or (rx == 0 and _c26_raw[idx26 - 1] == shore)
						val = shore if prev_is_shore else sea
				else:
					var quad := ((ry & 1) << 1) | (rx & 1)
					val = q_nw[v] if quad == 0 else (q_ne[v] if quad == 1 else (q_sw[v] if quad == 2 else q_se[v]))
			out24[out_ro + rx] = val

func decode(st: Uw2GameState, item: int, idx: int, buf: PackedByteArray) -> void:
	_ensure_tile_consts()
	_ensure_pos_maps(st)
	if buf.size() < Uw2SeaMap.SEA_BUF_SIZE:
		buf.resize(Uw2SeaMap.SEA_BUF_SIZE)
	var cs := cells(item, idx)
	var land_min := _tile_land_min
	var tropic := _tile_tropic
	var temp := _tile_temperate
	var polar := _tile_polar
	var shore := _tile_shore
	var buf_w := Uw2SeaMap.SEA_BUF_W
	var q_nw := Uw2SeaTiles.TERRAIN_QUAD_NW
	var q_ne := Uw2SeaTiles.TERRAIN_QUAD_NE
	var q_sw := Uw2SeaTiles.TERRAIN_QUAD_SW
	var q_se := Uw2SeaTiles.TERRAIN_QUAD_SE
	var p := 0
	var k := 0
	for r in range(36):
		for c in range(36):
			var v := cs[k]
			if v >= 0x10:
				var nw: int = int(q_nw[v])
				var ne: int = int(q_ne[v])
				var sw: int = int(q_sw[v])
				var se: int = int(q_se[v])
				buf[p] = nw if nw >= land_min else 0
				buf[p + 1] = ne if ne >= land_min else 0
				buf[p + buf_w] = sw if sw >= land_min else 0
				buf[p + buf_w + 1] = se if se >= land_min else 0
			else:
				buf[p] = tropic if (v & 8) != 0 else 0
				buf[p + buf_w] = tropic if (v & 2) != 0 else 0
				buf[p + 1] = tropic if (v & 4) != 0 else 0
				buf[p + buf_w + 1] = tropic if (v & 1) != 0 else 0
			k += 1
			p += 2
		p += 120

	@warning_ignore("integer_division")
	var y0 := int(idx / 30) * 24
	var x0 := ((idx % 30) + 30 * item) * 24
	@warning_ignore("integer_division")
	var map_row := int(y0 / 24)
	coast(buf, map_row)

	var sea := 0
	var total_ports := Uw2WorldHelpers.TOTAL_PORTS
	var total_discs := Uw2WorldHelpers.TOTAL_DISCOVERIES
	p = 0
	k = 0
	for r in range(36):
		if r % 12 == 0:
			if map_row == 0 or map_row == 44:
				sea = polar
			elif map_row >= 14 and map_row <= 30:
				sea = tropic
			else:
				sea = temp
			map_row += 1
		for c in range(36):
			var v := cs[k]
			if v >= 0x10:
				var fill := -1
				if v == 0x10 or v == 0x12:
					var id := int(_port_pos_map.get(((r * 2 + y0) << 12) | (c * 2 + x0), 65535))
					var preg := int(st.port(id).get("region", 0)) if id < total_ports else 0
					if (preg & 16) == 0:
						fill = sea
				elif v == 0x11:
					var id := int(_disc_pos_map.get(((r * 2 + y0) << 12) | (c * 2 + x0), 65535))
					var dflg := int(st.discovery(id).get("flags", 0)) if id < total_discs else 0
					if (dflg & 64) == 0:
						fill = shore if (p > 0 and buf[p - 1] == shore) else sea
				else:
					buf[p] = q_nw[v]
					buf[p + 1] = q_ne[v]
					buf[p + buf_w] = q_sw[v]
					buf[p + buf_w + 1] = q_se[v]
				if fill >= 0:
					buf[p] = fill
					buf[p + 1] = fill
					buf[p + buf_w] = fill
					buf[p + buf_w + 1] = fill
			k += 1
			p += 2
		p += 120

func decode_chart(item: int, idx: int, buf: PackedByteArray) -> void:
	if buf.size() < Uw2SeaMap.SEA_BUF_SIZE:
		buf.resize(Uw2SeaMap.SEA_BUF_SIZE)
	var cs := cells(item, idx)
	var p := 0
	var k := 0
	for r in range(36):
		for c in range(36):
			var v := int(cs[k])
			if v >= 0x10:
				var nw := terrain_tile(v, 0); var ne := terrain_tile(v, 1)
				var sw := terrain_tile(v, 2); var se := terrain_tile(v, 3)
				buf[p] = nw if nw >= Uw2SeaMap.SeaTile["LAND_MIN"] else 0
				buf[p + 1] = ne if ne >= Uw2SeaMap.SeaTile["LAND_MIN"] else 0
				buf[p + Uw2SeaMap.SEA_BUF_W] = sw if sw >= Uw2SeaMap.SeaTile["LAND_MIN"] else 0
				buf[p + Uw2SeaMap.SEA_BUF_W + 1] = se if se >= Uw2SeaMap.SeaTile["LAND_MIN"] else 0
			else:
				buf[p] = Uw2SeaMap.SeaTile["PLAIN_TROPIC"] if (v & 8) != 0 else 0
				buf[p + Uw2SeaMap.SEA_BUF_W] = Uw2SeaMap.SeaTile["PLAIN_TROPIC"] if (v & 2) != 0 else 0
				buf[p + 1] = Uw2SeaMap.SeaTile["PLAIN_TROPIC"] if (v & 4) != 0 else 0
				buf[p + Uw2SeaMap.SEA_BUF_W + 1] = Uw2SeaMap.SeaTile["PLAIN_TROPIC"] if (v & 1) != 0 else 0
			k += 1
			p += 2
		p += 120
	@warning_ignore("integer_division")
	var map_row := int(idx / 30)
	coast(buf, map_row)
	var sea := 0
	p = 0
	k = 0
	for r in range(36):
		if r % Uw2SeaMap.SEA_CELL == 0:
			if map_row == 0 or map_row == 44:
				sea = Uw2SeaMap.SeaTile["PLAIN_POLAR"]
			elif map_row >= 14 and map_row <= 30:
				sea = Uw2SeaMap.SeaTile["PLAIN_TROPIC"]
			else:
				sea = Uw2SeaMap.SeaTile["PLAIN_TEMPERATE"]
			map_row += 1
		for c in range(36):
			var v := int(cs[k])
			if v >= 0x10:
				if v == 0x10 or v == 0x12:
					var fill := Uw2SeaMap.SeaTile["PLAIN_SHORE"] if (p > 0 and buf[p - 1] == Uw2SeaMap.SeaTile["PLAIN_SHORE"]) else sea
					buf[p] = fill; buf[p + 1] = fill; buf[p + Uw2SeaMap.SEA_BUF_W] = fill; buf[p + Uw2SeaMap.SEA_BUF_W + 1] = fill
				else:
					buf[p] = terrain_tile(v, 0)
					buf[p + 1] = terrain_tile(v, 1)
					buf[p + Uw2SeaMap.SEA_BUF_W] = terrain_tile(v, 2)
					buf[p + Uw2SeaMap.SEA_BUF_W + 1] = terrain_tile(v, 3)
			k += 1
			p += 2
		p += 120

func coast(buf: PackedByteArray, row: int) -> void:
	_ensure_tile_consts()
	var N := 72
	if _l_buf.size() != N * N:
		_l_buf.resize(N * N)
	var L := _l_buf
	var buf_w := Uw2SeaMap.SEA_BUF_W
	var chart_min := _tile_chart_land_min
	var tropic := _tile_tropic
	var temp_off := _tile_temperate - tropic
	var polar_off := _tile_polar - tropic
	var shore := _tile_shore
	var shore_off := shore - tropic
	var coast_land := Uw2SeaTiles.COAST_LAND_CENTER
	var coast_water := Uw2SeaTiles.COAST_WATER_CENTER
	for y in range(N):
		var src_ro := y * buf_w
		var dst_ro := y * N
		for x in range(N):
			L[dst_ro + x] = 1 if buf[src_ro + x] >= chart_min else 0
	var off := polar_off if (row == 0 or row == 44) else (0 if (row >= 14 and row <= 30) else temp_off)
	for y in range(N):
		if y > 0 and (y % 24) == 0:
			row += 1
			off = polar_off if (row == 0 or row == 44) else (0 if (row >= 14 and row <= 30) else temp_off)
		var l_ro := y * N
		var b_ro := y * buf_w
		var y_int := y > 0 and y < 71
		var ym := (y - 1) * N if y > 0 else 0
		var yp := (y + 1) * N if y < 71 else 71 * N
		for x in range(N):
			var p := b_ro + x
			if buf[p] >= shore:
				continue
			var lidx := l_ro + x
			var m: int
			var near_shore: bool
			if y_int and x > 0 and x < 71:
				m = (
					L[lidx - N]
					| (L[lidx - N + 1] << 1)
					| (L[lidx + 1] << 2)
					| (L[lidx + N + 1] << 3)
					| (L[lidx + N] << 4)
					| (L[lidx + N - 1] << 5)
					| (L[lidx - 1] << 6)
					| (L[lidx - N - 1] << 7)
				)
				near_shore = (buf[p - buf_w] == shore or buf[p - 1] == shore or buf[p + 1] == shore or buf[p + buf_w] == shore)
			else:
				var xm := x - 1 if x > 0 else 0
				var xp := x + 1 if x < 71 else 71
				m = (
					L[ym + x]
					| (L[ym + xp] << 1)
					| (L[l_ro + xp] << 2)
					| (L[yp + xp] << 3)
					| (L[yp + x] << 4)
					| (L[yp + xm] << 5)
					| (L[l_ro + xm] << 6)
					| (L[ym + xm] << 7)
				)
				near_shore = (
					(y > 0 and buf[p - buf_w] == shore)
					or (x > 0 and buf[p - 1] == shore)
					or (x < 71 and buf[p + 1] == shore)
					or (y < 71 and buf[p + buf_w] == shore)
				)
			var v: int = coast_land[m] if L[lidx] != 0 else coast_water[m]
			buf[p] = 0 if v == 0 else (v + (shore_off if near_shore else off))
