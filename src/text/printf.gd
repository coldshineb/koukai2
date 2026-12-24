class_name Uw2Printf
extends RefCounted
## Game text printf formatter (%d %u %s %c %ld %-14s %02d).
## Full-width (> 127) counts as width 2, ASCII as width 1.

static func width_of(s: String) -> int:
	var n := 0
	for i in range(s.length()):
		n += 2 if s.unicode_at(i) > 127 else 1
	return n

static func _truncate_width(s: String, max_w: int) -> String:
	var used := 0
	var out := ""
	for i in range(s.length()):
		var ch := s[i]
		var w := 2 if ch.unicode_at(0) > 127 else 1
		if used + w > max_w:
			break
		used += w
		out += ch
	return out

static func _to_i16(n: int) -> int:
	var v := n & 0xFFFF
	if v >= 0x8000:
		v -= 0x10000
	return v

static func _to_i32(n: int) -> int:
	var v := n & 0xFFFFFFFF
	if v >= 0x80000000:
		v -= 0x100000000
	return v

static func format_game_text(fmt: String, args: Array) -> String:
	var rx := RegEx.new()
	rx.compile("%%|%(-?)(0?)(\\d*)(?:\\.(\\d+))?(l?)([cdsuwCDSUW])")
	var out := ""
	var last_end := 0
	var arg_idx := 0
	for m in rx.search_all(fmt):
		var start := m.get_start()
		if start > last_end:
			out += fmt.substr(last_end, start - last_end)
		last_end = m.get_end()
		var whole := m.get_string(0)
		if whole == "%%":
			out += "%"
			continue
		var left := not m.get_string(1).is_empty()
		var zero := not m.get_string(2).is_empty()
		var width_str := m.get_string(3)
		var width := int(width_str) if not width_str.is_empty() else 0
		var prec_str := m.get_string(4)
		var has_prec := not prec_str.is_empty()
		var is_long := not m.get_string(5).is_empty()
		var kind := m.get_string(6).to_lower()
		var arg: Variant = args[arg_idx] if arg_idx < args.size() else null
		arg_idx += 1

		var n: int = 0
		if arg is int or arg is float:
			n = int(arg)
		elif arg is String and str(arg).is_valid_int():
			n = int(str(arg))

		var val := ""
		match kind:
			"s":
				val = str(arg) if arg is String else ""
				if has_prec:
					val = _truncate_width(val, int(prec_str))
			"c":
				val = String.chr(n & 255)
			"d":
				val = str(_to_i32(n) if is_long else _to_i16(n))
			_:
				val = str((n & 0xFFFFFFFF) if is_long else (n & 0xFFFF))

		var pad := maxi(0, mini(65535, width - width_of(val)))
		if left:
			out += val + " ".repeat(pad)
		elif zero and val.begins_with("-"):
			out += "-" + "0".repeat(pad) + val.substr(1)
		else:
			out += ("0" if zero else " ").repeat(pad) + val
	if last_end < fmt.length():
		out += fmt.substr(last_end)
	return out
