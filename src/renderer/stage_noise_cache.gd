class_name Uw2StageNoise
extends RefCounted
## Shared cached 256x256 procedural noise texture for port and sea shaders (generated once per session).

static var _cached_tex: ImageTexture = null

static func get_noise_texture() -> ImageTexture:
	if _cached_tex != null:
		return _cached_tex
	const S := 256
	var r_arr := _val_noise(S, 16, 0x9E3779B9)
	var g_arr := _val_noise(S, 32, 0x85EBCA6B)
	var data := PackedByteArray()
	data.resize(S * S * 4)
	for y in range(S):
		var ym := (y - 1 + S) & 255
		var yp := (y + 1) & 255
		for x in range(S):
			var xm := (x - 1 + S) & 255
			var xp := (x + 1) & 255
			var i := y * S + x
			var drdx := (r_arr[y * S + xp] - r_arr[y * S + xm]) * 0.5
			var drdy := (r_arr[yp * S + x] - r_arr[ym * S + x]) * 0.5
			var o := i * 4
			data[o] = clampi(int(round(r_arr[i] * 255.0)), 0, 255)
			data[o + 1] = clampi(int(round(g_arr[i] * 255.0)), 0, 255)
			data[o + 2] = clampi(int(round((0.5 + drdx * 8.0) * 255.0)), 0, 255)
			data[o + 3] = clampi(int(round((0.5 + drdy * 8.0) * 255.0)), 0, 255)
	_cached_tex = ImageTexture.create_from_image(Image.create_from_data(S, S, false, Image.FORMAT_RGBA8, data))
	return _cached_tex

static func _val_noise(S: int, period: int, seed_val: int) -> PackedFloat32Array:
	var grid := PackedFloat32Array()
	grid.resize(period * period)
	var st: int = seed_val & 0xFFFFFFFF
	if st == 0:
		st = 1
	for i in range(grid.size()):
		st = (st * 1664525 + 1013904223) & 0xFFFFFFFF
		grid[i] = float(st) / 4294967296.0
	var out := PackedFloat32Array()
	out.resize(S * S)
	var scale := float(period) / float(S)
	for y in range(S):
		var fy := float(y) * scale
		var iy0 := int(floor(fy)) % period
		var iy1 := (iy0 + 1) % period
		var ty: float = fy - floorf(fy)
		var wy: float = ty * ty * ty * (ty * (ty * 6.0 - 15.0) + 10.0)
		for x in range(S):
			var fx := float(x) * scale
			var ix0 := int(floor(fx)) % period
			var ix1 := (ix0 + 1) % period
			var tx: float = fx - floorf(fx)
			var wx: float = tx * tx * tx * (tx * (tx * 6.0 - 15.0) + 10.0)
			var ga: float = grid[iy0 * period + ix0]
			var gb: float = grid[iy0 * period + ix1]
			var gc: float = grid[iy1 * period + ix0]
			var gd: float = grid[iy1 * period + ix1]
			out[y * S + x] = (ga + (gb - ga) * wx) * (1.0 - wy) + (gc + (gd - gc) * wx) * wy
	return out
