class_name Uw2TextUtil
extends RefCounted
## Display text sanitization & number formatting helpers

static func clean_text(text: Variant) -> String:
	if text == null:
		return ""
	var s := str(text)
	var out := ""
	for i in range(s.length()):
		var code := s.unicode_at(i)
		if code == 10 or (code >= 32 and code != 127):
			out += s[i]
	return out.strip_edges()

static func single_line(text: Variant) -> String:
	if text == null:
		return ""
	var s := str(text)
	var out := ""
	for i in range(s.length()):
		var code := s.unicode_at(i)
		if code >= 32 and code != 127:
			out += s[i]
	return out.strip_edges()

static func fmt_num(n: int) -> String:
	var neg := n < 0
	var s := str(absi(n))
	var out := ""
	var cnt := 0
	for i in range(s.length() - 1, -1, -1):
		if cnt > 0 and cnt % 3 == 0:
			out = "," + out
		out = s[i] + out
		cnt += 1
	return ("-" + out) if neg else out
