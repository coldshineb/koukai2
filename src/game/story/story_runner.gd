class_name Uw2StoryRunner
extends RefCounted
## Complete Story VM executor +.

const SIG_NONE := { "type": "none" }
const SIG_STOP := { "type": "stop" }
const SIG_BREAK := { "type": "break" }
const SIG_CONTINUE := { "type": "continue" }

const WORLD_CHANGE_FIELDS := {
	"discoverPort": { "collection": "ports", "property": "region", "mask": 16 },
	"reserveScriptedPort": { "collection": "ports", "property": "region", "mask": 32 },
	"signPatronContract": { "collection": "nobles", "property": "flags", "mask": 16 },
	"equipItem": { "collection": "items", "property": "kindFlags", "mask": 16 },
	"activatePerson": { "collection": "persons", "property": "face", "mask": 32 },
	"enableFlagshipCannonClass": { "collection": "heroShip", "property": "flags", "mask": 4 },
}

var adapter: Uw2StoryAdapter
var host: Object # Provides open_window, close_window, clear_window_text, select_window, draw_face, show_text, wait_key, select_menu, confirm_yes_no, play_music, show_picture, sleep, screen_op, refresh_panels, recalc_fleet_strength, resume_fleet, run_duel, trigger_ending, launch_sea_fortress_battle

var seed: int = 1
var cur: int = -1
var stack: Array[int] = [0xFF, 0xFF, 0xFF, 0xFF]
var count: int = 0

var env: Dictionary = Uw2StoryAdapter.ENV_COMMON
var doc: Dictionary = {}
var chap: int = 0
var sec: int = 0
var handler: Dictionary = {}
var trigger_port: int = 0xFF
var building_kind: int = 0
var next_sec: int = 0
var next_chap: int = 0
var ret: int = 1
var last_text: String = ""
var blackout: bool = false
var locals: Dictionary = {}
var _pending_ship: Variant = null
var duel_hp_fn: Callable
var _story_docs: Dictionary = {}
var _run_depth: int = 0
var _story_log_entry: Dictionary = {}
var _win_faces: Dictionary = {}
var _win_speakers: Dictionary = {}

func _init(p_adapter: Uw2StoryAdapter, p_host: Object = null) -> void:
	adapter = p_adapter
	host = p_host

func st() -> Uw2GameState:
	return adapter.st

func is_gaiden() -> bool:
	return doc.get("campaign", "") == "gaiden" or adapter.is_gaiden()

func _progress() -> Dictionary:
	return adapter.progress(env)

func read_value(vname: String) -> Variant:
	if vname.begins_with("local."):
		return locals.get(vname, 0)
	return Uw2StoryProgress.read_story_value(_progress(), vname)

func read_number(vname: String) -> int:
	return int(read_value(vname))

func write_value(vname: String, val: Variant) -> void:
	if vname.begins_with("local."):
		locals[vname] = val
		return
	Uw2StoryProgress.write_story_value(_progress(), vname, val)

func read_flag(fname: String) -> bool:
	return Uw2StoryProgress.read_story_flag(_progress(), fname)

func write_flag(fname: String, on: bool) -> void:
	Uw2StoryProgress.write_story_flag(_progress(), fname, on)

func next_rand(rng_range: int) -> int:
	if rng_range <= 0:
		return 0
	seed = (seed * 0x5D588B65 + 1) & 0xFFFFFFFF
	return ((seed >> 8) & 0x7FFF) % rng_range

func _resolve_selection(s: Dictionary) -> Dictionary:
	var idx := int(read_expression(s["index"]))
	var prop := str(s["property"])
	if s.has("memberIndex") and s["memberIndex"] != null:
		var member := int(read_expression(s["memberIndex"]))
		prop = prop.replace("[0]", "[%d]" % member)
		if str(s["collection"]) == "party" and str(s["property"]) == "inventory[0]" and member == 20:
			return Uw2StoryFields.story_reference("party", 0, "inventory[20]")
		if str(s["collection"]) == "party" and str(s["property"]) == "crewIds[0]" and member == 30:
			return Uw2StoryFields.story_reference("party", 0, "crewIds[30]")
	return adapter.select(str(s["collection"]), idx, prop)

func read_expression(expr: Variant) -> Variant:
	if expr is int or expr is float:
		return int(expr)
	if not (expr is Dictionary):
		return 0
	if expr.has("variableValue"):
		return read_value(str(expr["variableValue"]))
	if expr.has("flag"):
		var on := read_flag(str(expr["flag"]))
		return (65535 if expr.get("asMask", false) else 1) if on else 0
	if expr.has("system"):
		var g := st().globals()
		match str(expr["system"]):
			"worldCell":
				var fl := Uw2WorldHelpers.hero_fleet(st())
				@warning_ignore("integer_division")
				return int(fl.get("x", 0) / 24) + int(fl.get("y", 0) / 24) * 90
			"year": return int(g.get("year", 0))
			"month": return int(g.get("month", 0))
			"day": return int(g.get("day", 0))
			"currentPort":
				var pv: Variant = g.get("port", null)
				return Uw2StoryFields.STORY_NONE if pv == null else int(pv)
			"duelHealth":
				return int(duel_hp_fn.call()) if duel_hp_fn.is_valid() else 0
			"hour":
				@warning_ignore("integer_division")
				var hr := int(int(g.get("time", 0)) / 3) if is_gaiden() else int(g.get("time", 0))
				return hr
	if expr.has("property"):
		return adapter.read_property(_resolve_selection(expr["property"]))
	if expr.has("selection"):
		return _resolve_selection(expr["selection"])
	if expr.has("goodsName"):
		return adapter.read_goods_name_reference(_resolve_selection(expr["goodsName"]))
	if expr.has("entityIndex"):
		var ref: Dictionary = read_expression(expr["entityIndex"]["entity"])
		return int(ref["index"])
	if expr.has("arrayMember"):
		var ref: Dictionary = read_expression(expr["arrayMember"]["entity"])
		var fld := str(ref["field"])
		var l_br := fld.find("[")
		var r_br := fld.find("]", l_br)
		if l_br >= 0 and r_br > l_br:
			return int(fld.substr(l_br + 1, r_br - l_br - 1))
		return 0
	if expr.has("arithmetic"):
		var a := int(read_expression(expr["left"]))
		var b := int(read_expression(expr["right"]))
		return _apply_alu(str(expr["arithmetic"]), a, b)
	return 0

func number_expression(expr: Variant) -> int:
	return int(read_expression(expr))

func name_expression(expr: Variant) -> String:
	var v: Variant = read_expression(expr)
	if not (v is Dictionary):
		return ""
	return adapter.read_string(v)

func _apply_alu(fn_name: String, a: int, b: int) -> int:
	match fn_name:
		"add": return a + b
		"sub": return a - b
		"mul": return a * b
		"div":
			if b == 0:
				return 65535
			@warning_ignore("integer_division")
			return int(a / b)
		"or": return a | b
		"and": return a & b
		"shr": return (a >> (b & 7)) if is_gaiden() else ((a & 0xFFFFFFFF) >> (b & 7))
		"shl": return a << (b & 7)
	return 0

func _test_predicate(p: Dictionary) -> bool:
	if p.has("invert"):
		return not _test_predicate(p["invert"])
	if p.has("all"):
		for sub in p["all"]:
			if not _test_predicate(sub):
				return false
		return true
	if p.has("any"):
		for sub in p["any"]:
			if _test_predicate(sub):
				return true
		return false
	var b: Variant = read_expression(p["right"])
	var a: Variant = read_expression(p["left"])
	var cmp := str(p["compare"])
	if a is Dictionary or b is Dictionary:
		var eq: bool = (a is Dictionary and b is Dictionary and a.get("table", "") == b.get("table", "") and int(a.get("index", -1)) == int(b.get("index", -2)) and a.get("field", "") == b.get("field", ""))
		return eq if cmp == "eq" else not eq
	var ai := int(a)
	var bi := int(b)
	match cmp:
		"eq": return ai == bi
		"ne": return ai != bi
		"ge": return ai >= bi
		"le": return ai <= bi
		"lt": return ai < bi
		"gt": return ai > bi
	return false

func _assign(to: Dictionary, expression: Variant) -> void:
	if to.has("variable"):
		write_value(str(to["variable"]), read_expression(expression))
	elif to.has("flag"):
		write_flag(str(to["flag"]), int(read_expression(expression)) != 0)
	elif to.has("property"):
		var ref := _resolve_selection(to["property"])
		adapter.write_property(ref, number_expression(expression))

func expand_text(raw: String) -> String:
	var hero := st().hero_id()
	var rx := RegEx.new()
	rx.compile("\\{\\{(hero\\.(?:givenName|familyName)|(?:name|value):[A-Za-z][A-Za-z0-9.]*)\\}\\}")
	var out := ""
	var last_end := 0
	for m in rx.search_all(raw):
		var start := m.get_start()
		if start > last_end:
			out += raw.substr(last_end, start - last_end)
		last_end = m.get_end()
		var tok := m.get_string(1)
		if tok.begins_with("hero."):
			out += adapter.read_string(Uw2StoryFields.story_reference("persons", hero, tok.substr(5)))
		else:
			var parts := tok.split(":")
			if parts[0] == "name":
				out += name_expression({ "variableValue": parts[1] })
			else:
				out += str(read_number(parts[1]))
	if last_end < raw.length():
		out += raw.substr(last_end)
	last_text = out
	return out

func _format_trigger_location() -> String:
	if trigger_port == 0xA0:
		return "海上（航行第 %d 天）" % building_kind
	if trigger_port == 0xA1:
		return "海战前"
	if trigger_port == 0xA2:
		return "海战后"
	if trigger_port >= 0 and trigger_port < Uw2WorldHelpers.TOTAL_PORTS:
		var pname := Uw2TextUtil.clean_text(str(st().port(trigger_port).get("name", "")))
		if pname.is_empty():
			pname = "港口#%d" % trigger_port
		if building_kind == 0x13:
			return "%s · 进港" % pname
		if building_kind == 0x15:
			return "%s · 王宫" % pname
		if building_kind >= 0 and building_kind <= 11:
			var col_ch: bool = (host != null and ("port_scene" in host) and host.port_scene != null and host.port_scene.port == trigger_port and host.port_scene.colony_church())
			var bl := Uw2SpeakerNames.get_port_building_label(building_kind, is_gaiden(), trigger_port, col_ch)
			if not bl.is_empty():
				return "%s · %s" % [pname, bl]
		return pname
	return "剧情"

func _record_story_line(raw_expanded: String) -> void:
	if _story_log_entry.is_empty():
		return
	var s := raw_expanded.strip_edges()
	if s.is_empty():
		return
	var parsed := Uw2SpeakerNames.extract_leading_speaker_tag(s)
	var tag := str(parsed.get("speaker", ""))
	var body := str(parsed.get("body", "")).strip_edges()
	var face_id := int(_win_faces.get(cur, -1))
	var sticky := str(_win_speakers.get(cur, ""))
	var fb := str(host.story_fallback_speaker) if (host != null and ("story_fallback_speaker" in host)) else ""
	var speaker := Uw2SpeakerNames.resolve_unified_speaker(st(), face_id, tag, sticky, fb)
	if not tag.is_empty():
		_win_speakers[cur] = speaker
	if body.is_empty():
		return
	var lines: Array = _story_log_entry["lines"]
	if not lines.is_empty():
		var prev: Dictionary = lines[lines.size() - 1]
		if str(prev.get("speaker", "")) == speaker and str(prev.get("text", "")) == body:
			return
	lines.append({"speaker": speaker, "text": body})

func _show_story_text(raw: String, has_win: bool) -> void:
	var expanded := expand_text(raw)
	_record_story_line(expanded)
	if is_gaiden() and blackout and count == 0 and (not has_win) and host != null and host.has_method("show_blackout_text"):
		await host.call("show_blackout_text", expanded)
	elif host != null and host.has_method("show_text"):
		host.call("show_text", expanded)

func win_open(b: int) -> void:
	if b >= 4:
		return
	if cur >= 0 and cur != 3 and host != null and host.has_method("clear_window_text"):
		host.call("clear_window_text", cur)
	cur = b
	for i in range(count):
		if stack[i] == b:
			if host != null and host.has_method("select_window"):
				host.call("select_window", cur)
			return
	if count >= 4:
		return
	stack[count] = b
	count += 1
	_win_faces.erase(b)
	_win_speakers.erase(b)
	if host != null and host.has_method("open_window"):
		host.call("open_window", b)
	if b != 3 and host != null and host.has_method("select_window"):
		host.call("select_window", b)

func _close_top() -> void:
	if count <= 0:
		return
	var id := stack[count - 1]
	if id == 0:
		cur = 0
	if host != null and host.has_method("close_window"):
		await host.call("close_window", id)
	count -= 1
	stack[count] = 0xFF

func close_all() -> void:
	while count > 0:
		await _close_top()
	if is_gaiden() and host != null and host.has_method("close_all_pictures"):
		host.call("close_all_pictures")
	cur = -1
	_win_faces.clear()
	_win_speakers.clear()

func load_story_doc(file_no: int) -> Dictionary:
	var camp := "gaiden" if is_gaiden() else "uw2"
	var key := "%s:%d" % [camp, file_no]
	if _story_docs.has(key):
		return _story_docs[key]
	var sub := "gaiden/scenario" if camp == "gaiden" else "scenario"
	var raw: Variant = Uw2Assets.load_json("res://assets/%s/story%d.json" % [sub, file_no])
	if raw is Dictionary:
		_story_docs[key] = raw
		return raw
	return {}

func check_trigger(p_env: Dictionary, port: int, building: int) -> bool:
	env = p_env
	adapter.clear_event(env)
	trigger_port = port
	building_kind = building
	var g := st().globals()
	if str(env["scope"]) == "hero" and (int(g.get("heroChap", 0)) == Uw2Flags.EMPTY_SLOT or (int(g.get("options", 0)) & 0x40) == 0):
		return false
	var ch_info := adapter.get_chapter(env)
	chap = int(ch_info["chap"])
	sec = int(ch_info["sec"])
	if chap == 0xFF:
		return false
	var file_no := 0 if str(env["scope"]) == "common" else int(g.get("hero", 0)) + 1
	doc = load_story_doc(file_no)
	var chapters: Array = doc.get("chapters", [])
	if chap < 0 or chap >= chapters.size() or not (chapters[chap] is Dictionary):
		return false
	var sections: Array = chapters[chap].get("sections", [])
	if sec < 0 or sec >= sections.size() or not (sections[sec] is Dictionary):
		return false
	var sec_obj: Dictionary = sections[sec]
	var triggers: Array = sec_obj.get("triggers", [])
	var handlers: Dictionary = sec_obj.get("handlers", {})
	var port_max := Uw2WorldHelpers.TOTAL_PORTS if is_gaiden() else int(env["portMax"])
	for tr in triggers:
		if not (tr is Dictionary):
			continue
		var tr_port := int(tr.get("port", -1))
		var tr_bld := int(tr.get("building", -1))
		if not (tr_port == port or (port < port_max and tr_port == 0xA3)):
			continue
		if not (tr_bld == building or tr_bld == 0xFF):
			continue
		var hname := str(tr.get("handler", ""))
		if handlers.has(hname):
			handler = handlers[hname]
			return true
	return false

func run_matched() -> int:
	if handler.is_empty():
		return 1
	_run_depth += 1
	var is_root_run := _run_depth == 1
	if is_root_run:
		_win_faces.clear()
		_win_speakers.clear()
		_story_log_entry = {
			"date": str(Uw2SaveFormat.save_date(st().globals())["dateStr"]),
			"chap": chap + 1,
			"where": _format_trigger_location(),
			"lines": [],
		}
	locals.clear()
	_pending_ship = null
	var hero := st().hero_person()
	var g := st().globals()
	var old_chap := int(adapter.get_chapter(env)["chap"])
	var v := (int(hero.get("navExp", 0)) + int(hero.get("navLevel", 1))) * int(g.get("month", 0)) * int(g.get("year", 0)) + int(g.get("day", 0))
	if env.get("addTime", false):
		v += int(g.get("time", 0))
	seed = (v << 8) & 0xFFFFFFFF
	next_sec = 0
	next_chap = 0
	ret = 1
	blackout = false
	var has_fallback_host := host != null and ("story_fallback_art_url" in host) and ("story_fallback_speaker" in host)
	var prev_fallback_art := str(host.story_fallback_art_url) if has_fallback_host else ""
	var prev_fallback_speaker := str(host.story_fallback_speaker) if has_fallback_host else ""
	if has_fallback_host:
		var is_port_bld := trigger_port < 0xA0 and building_kind >= 0 and building_kind <= 11
		if is_port_bld and host.has_method("apply_building_fallback"):
			host.call("apply_building_fallback", building_kind)
		else:
			host.story_fallback_art_url = ""
			host.story_fallback_speaker = ""
	await _exec_steps(handler.get("steps", []))
	blackout = false
	await close_all()
	if is_gaiden() and host != null and host.has_method("screen_op"):
		await host.call("screen_op", 1)
	_advance_section_or_chapter()
	if not env.get("addTime", false) and chap != old_chap:
		adapter.set_chapter(env, 0, 0)
	else:
		adapter.set_chapter(env, chap, sec)
	_run_depth -= 1
	if is_root_run:
		var logged_lines: Array = _story_log_entry.get("lines", [])
		if not logged_lines.is_empty():
			var rt := st().runtime()
			if not (rt.get("storyLogs", null) is Array):
				rt["storyLogs"] = []
			(rt["storyLogs"] as Array).append(_story_log_entry)
		_story_log_entry = {}
	if _run_depth == 0:
		if host != null and host.has_method("cleanup"):
			host.call("cleanup")
		elif has_fallback_host:
			host.story_fallback_art_url = ""
			host.story_fallback_speaker = ""
	elif has_fallback_host:
		host.story_fallback_art_url = prev_fallback_art
		host.story_fallback_speaker = prev_fallback_speaker
	return ret

func _advance_section_or_chapter() -> void:
	if next_sec != 0:
		sec += 1
	if next_chap != 0:
		chap += 1
		sec = 0
		Uw2StoryProgress.clear_chapter_flags(_progress())

func _exec_steps(steps: Array) -> Dictionary:
	for step in steps:
		if step is Dictionary:
			var sig: Dictionary = await _exec_one(step)
			if sig["type"] != "none":
				return sig
	return SIG_NONE

func _exec_one(step: Dictionary) -> Dictionary:
	var op := str(step.get("op", ""))
	match op:
		"if":
			if _test_predicate(step["predicate"]):
				return await _exec_steps(step.get("then", []))
			if step.has("else"):
				return await _exec_steps(step["else"])
			return SIG_NONE
		"loop":
			while true:
				var sig: Dictionary = await _exec_steps(step.get("body", []))
				if sig["type"] == "continue":
					continue
				if sig["type"] == "break":
					return SIG_NONE
				if sig["type"] != "none":
					return sig
			return SIG_NONE
		"break": return SIG_BREAK
		"continue": return SIG_CONTINUE
		"block":
			var sig: Dictionary = await _exec_steps(step.get("body", []))
			if sig["type"] == "exit" and sig.get("target", "") == str(step.get("label", "")):
				return SIG_NONE
			return sig
		"exit": return { "type": "exit", "target": str(step.get("target", "")) }
		"stop": return SIG_STOP
		"next_section": next_sec = 1; return SIG_NONE
		"next_chapter": next_chap = 1; return SIG_NONE
		"return0": ret = 0; return SIG_NONE
		"assign": _assign(step["to"], step["expression"]); return SIG_NONE
		"say":
			var has_win := step.has("win") and step["win"] != null
			if has_win:
				win_open(int(step["win"]))
			var mask := 0xFFFF if is_gaiden() else 0xFF
			if cur >= 0:
				var f_val := -1
				if step.has("face") and step["face"] != null:
					f_val = int(step["face"]) & mask
				elif step.has("portrait") and step["portrait"] != null:
					f_val = number_expression(step["portrait"]) & mask
				if f_val >= 0:
					if int(_win_faces.get(cur, -1)) != f_val:
						_win_speakers.erase(cur)
					_win_faces[cur] = f_val
					if host != null and host.has_method("draw_face"):
						host.call("draw_face", f_val, cur)
			await _show_story_text(str(step.get("text", "")), has_win)
			if step.get("wait", false) and host != null and host.has_method("wait_key"):
				await host.call("wait_key")
			return SIG_NONE
		"win_open": win_open(int(step["win"])); return SIG_NONE
		"win_close":
			if count > 0:
				await _close_top()
			cur = stack[count - 1] if count > 0 else -1
			return SIG_NONE
		"win_close_all": await close_all(); return SIG_NONE
		"win_select":
			var w := int(step["win"])
			if w < 4:
				for i in range(count):
					if stack[i] == w:
						cur = w
						if host != null and host.has_method("select_window"):
							host.call("select_window", cur)
						break
			return SIG_NONE
		"face":
			if cur >= 0:
				var f_val2 := int(step["face"]) & (0xFFFF if is_gaiden() else 0xFF)
				if int(_win_faces.get(cur, -1)) != f_val2:
					_win_speakers.erase(cur)
				_win_faces[cur] = f_val2
				if host != null and host.has_method("draw_face"):
					host.call("draw_face", f_val2, cur)
			return SIG_NONE
		"portrait":
			if cur >= 0:
				var f_val3 := number_expression(step["expression"]) & (0xFFFF if is_gaiden() else 0xFF)
				if int(_win_faces.get(cur, -1)) != f_val3:
					_win_speakers.erase(cur)
				_win_faces[cur] = f_val3
				if host != null and host.has_method("draw_face"):
					host.call("draw_face", f_val3, cur)
			return SIG_NONE
		"msg":
			await _show_story_text(str(step.get("text", "")), false)
			return SIG_NONE
		"msg_expand": expand_text(str(step.get("text", ""))); return SIG_NONE
		"wait_key":
			if host != null and host.has_method("wait_key"):
				await host.call("wait_key")
			return SIG_NONE
		"menu":
			if host != null and host.has_method("select_menu"):
				var res: int = await host.call("select_menu", step.get("options", []))
				write_value(str(step["result"]), res)
			return SIG_NONE
		"yes_no":
			if host != null and host.has_method("confirm_yes_no"):
				var yes: bool = await host.call("confirm_yes_no")
				write_flag(str(step["result"]), yes)
			return SIG_NONE
		"music":
			if host != null and host.has_method("play_music"):
				host.call("play_music", int(step["song"]), is_gaiden())
			return SIG_NONE
		"picture":
			if host != null and host.has_method("show_picture"):
				await host.call("show_picture", int(step["pic"]))
			return SIG_NONE
		"random": write_value(str(step["result"]), next_rand(int(step["range"]))); return SIG_NONE
		"seed_set": seed = (number_expression(step["expression"]) << 8) & 0xFFFFFFFF; return SIG_NONE
		"seed_get": write_value(str(step["result"]), (seed >> 8) & 0xFFFF); return SIG_NONE
		"money_set":
			st().globals()["money"] = mini(Uw2Flags.MAX_CASH, number_expression(step["amount"]))
			if host != null and host.has_method("refresh_panels"):
				host.call("refresh_panels")
			return SIG_NONE
		"money_add":
			st().globals()["money"] = mini(Uw2Flags.MAX_CASH, int(st().globals().get("money", 0)) + number_expression(step["amount"]))
			if host != null and host.has_method("refresh_panels"):
				host.call("refresh_panels")
			return SIG_NONE
		"money_sub":
			var sub_amt := maxi(0, number_expression(step["amount"]))
			var cur_m := int(st().globals().get("money", 0))
			st().globals()["money"] = 0 if sub_amt >= cur_m else (cur_m - sub_amt)
			if host != null and host.has_method("refresh_panels"):
				host.call("refresh_panels")
			return SIG_NONE
		"money_div10000":
			@warning_ignore("integer_division")
			write_value(str(step["result"]), int(int(st().globals().get("money", 0)) / 10000))
			return SIG_NONE
		"cargo_free", "cargo_load", "cargo_unload", "ship_new", "ship_name":
			return await _exec_cargo_or_ship_op(op, step)
		_:
			return await _exec_world_and_story_op(op, step)

func _exec_cargo_or_ship_op(op: String, step: Dictionary) -> Dictionary:
	match op:
		"cargo_free":
			var space := 0
			var fl := Uw2WorldHelpers.hero_fleet(st())
			var ships_arr: Array = fl.get("ships", [])
			var crew_slots: Array = st().tables()["crewSlots"]
			var is_freight := str(env["scope"]) == "common" and chap == 1 and sec == 0
			if is_freight:
				var subj := read_number("contractSubject")
				for t in _cargo_targets(subj):
					space += int(t["space"])
				if not is_gaiden():
					space = mini(space, 0xFFFF >> 3)
			else:
				for i in range(Uw2Flags.FLEET_SHIPS):
					if (int(ships_arr[i].get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
						space += _ship_free_cargo(i, ships_arr[i], crew_slots[i])
			write_value(str(step["result"]), space)
			return SIG_NONE
		"cargo_load":
			var goods := number_expression(step["goods"])
			var remaining := number_expression(step["amount"])
			var targets := _cargo_targets(goods)
			var total_cap := 0
			for t in targets:
				total_cap += int(t["space"])
			if remaining < 0 or remaining > total_cap:
				if str(env["scope"]) == "common" and chap == 1 and sec == 0:
					write_flag("chapter.cargoDelivered", false)
					write_value("eventHandled", 0)
				if cur >= 0 and host != null and host.has_method("clear_window_text"):
					host.call("clear_window_text", cur)
				if host != null and host.has_method("show_text"):
					host.call("show_text", "船上已经装不下这批货了。整理货舱后再来吧。")
				if host != null and host.has_method("wait_key"):
					await host.call("wait_key")
				return SIG_STOP
			var crew_slots: Array = st().tables()["crewSlots"]
			for t in targets:
				if remaining <= 0:
					break
				var n := mini(int(t["space"]), remaining)
				var cs: Dictionary = crew_slots[int(t["ship"])]
				cs["cargoGoods"][int(t["row"])] = goods
				cs["cargoAmts"][int(t["row"])] = int(t["held"]) + n
				remaining -= n
			return SIG_NONE
		"cargo_unload":
			var g_id := number_expression(step["goods"])
			var want := read_number(str(step["amount"]))
			write_value(str(step["amount"]), 0)
			var fl := Uw2WorldHelpers.hero_fleet(st())
			var ships_arr: Array = fl.get("ships", [])
			var crew_slots: Array = st().tables()["crewSlots"]
			for i in range(Uw2Flags.FLEET_SHIPS):
				if (int(ships_arr[i].get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
					continue
				var cs: Dictionary = crew_slots[i]
				for k in range(Uw2Flags.CARGO_SLOTS):
					if cs["cargoGoods"][k] == null or int(cs["cargoGoods"][k]) != g_id:
						continue
					var have := int(cs["cargoAmts"][k])
					var take := mini(want, have)
					var next_amt := have - take
					cs["cargoAmts"][k] = next_amt
					want -= take
					if next_amt == 0:
						cs["cargoGoods"][k] = null
					write_value(str(step["amount"]), read_number(str(step["amount"])) + next_amt)
			return SIG_NONE
		"ship_new":
			var port_v: Variant = st().globals().get("port", null)
			var port := trigger_port if port_v == null else int(port_v)
			if port >= Uw2WorldHelpers.NORMAL_PORTS:
				return SIG_STOP
			var rep_slot := int(step["replaceSlot"]) if step.has("replaceSlot") and step["replaceSlot"] != null else Uw2WorldHelpers.find_free_fleet_slot(st())
			if rep_slot < 0 or rep_slot >= Uw2Flags.FLEET_SHIPS:
				ret = 0
				return SIG_STOP
			var sv := Uw2WorldHelpers.hero_ship_slot(st(), rep_slot)
			var state := int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]
			if state == Uw2Flags.ShipSlotFlag["BUILDING"]:
				ret = 0
				return SIG_STOP
			var replacing := state == Uw2Flags.ShipSlotFlag["ACTIVE"]
			var record := Uw2WorldHelpers.find_ship_record(st(), rep_slot if replacing else -1)
			if record < 0:
				ret = 0
				return SIG_STOP
			var cs: Dictionary = st().tables()["crewSlots"][rep_slot]
			var cap: Variant = cs.get("captain", null) if replacing else null
			var stype: Dictionary = st().tables()["shipTypes"][int(step["type"])]
			var tmpl: Dictionary = st().tables()["ships"][int(step["type"]) + Uw2WorldHelpers.TOTAL_SHIPS]
			var ship: Dictionary = st().tables()["ships"][record]
			@warning_ignore("integer_division")
			var dur: int = int(9 * int(stype["durability"]) / 10)
			sv["maxDurability"] = dur
			sv["durability"] = dur
			sv["turn"] = int(stype["turn"])
			sv["propulsion"] = int(stype["propulsion"])
			sv["guns"] = 0
			sv["crew"] = 0
			sv["ship"] = record
			sv["flags"] = Uw2Flags.ShipSlotFlag["BUILDING"]
			cs["water"] = 0
			cs["food"] = 0
			cs["material"] = 0
			cs["ammo"] = 0
			cs["navRatio"] = 25
			cs["lookRatio"] = 50
			cs["captain"] = port | Uw2Flags.DOCKED_CAPTAIN
			cs["loadTotal"] = 0
			for k in range(Uw2Flags.CARGO_SLOTS):
				cs["cargoGoods"][k] = null
				cs["cargoAmts"][k] = 0
			ship["maxGuns"] = int(tmpl["maxGuns"])
			ship["type"] = int(step["type"])
			ship["flags"] = int(tmpl["flags"])
			ship["maxCrew"] = int(tmpl["maxCrew"])
			ship["maxCargo"] = int(stype["capacity"]) - int(ship["maxGuns"]) - int(ship["maxCrew"])
			var eco: Dictionary = st().tables()["portEconomy"][port]
			_pending_ship = { "slot": rep_slot, "captain": cap, "buildDays": eco.get("buildDays", null) }
			if eco.get("buildDays", null) == null:
				eco["buildDays"] = 0
			return SIG_NONE
		"ship_name":
			var sname := expand_text(str(step.get("text", "")))
			var pending: Variant = _pending_ship
			_pending_ship = null
			var slot := int(pending["slot"]) if pending is Dictionary else 0
			var port_v: Variant = st().globals().get("port", null)
			var port := trigger_port if port_v == null else int(port_v)
			if port >= Uw2WorldHelpers.NORMAL_PORTS:
				return SIG_STOP
			var tag := port | Uw2Flags.DOCKED_CAPTAIN
			var crew_slots: Array = st().tables()["crewSlots"]
			while slot < Uw2Flags.FLEET_SHIPS:
				var sv_chk := Uw2WorldHelpers.hero_ship_slot(st(), slot)
				if (int(sv_chk.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["BUILDING"] and int(crew_slots[slot].get("captain", -1)) == tag:
					break
				slot += 1
			if slot >= Uw2Flags.FLEET_SHIPS:
				ret = 0
				return SIG_STOP
			var sv := Uw2WorldHelpers.hero_ship_slot(st(), slot)
			st().tables()["ships"][int(sv["ship"])]["name"] = sname
			var avail := Uw2WorldHelpers.collect_available_captains(st())
			var cap: Variant = pending["captain"] if (pending is Dictionary and pending["captain"] != null) else (avail[0] if not avail.is_empty() else null)
			if cap == null:
				return SIG_NONE
			sv["flags"] = (int(sv["flags"]) & ~Uw2Flags.ShipSlotFlag["BUILDING"]) | Uw2Flags.ShipSlotFlag["ACTIVE"]
			crew_slots[slot]["captain"] = int(cap)
			st().person(int(cap))["role"] = 1 if int(cap) == st().hero_id() else 2
			st().tables()["portEconomy"][port]["buildDays"] = pending["buildDays"] if pending is Dictionary else null
			var fl := Uw2WorldHelpers.hero_fleet(st())
			Uw2WorldHelpers.update_fleet_strength(fl)
			return SIG_NONE
	return SIG_NONE

func _exec_world_and_story_op(op: String, step: Dictionary) -> Dictionary:
	match op:
		"observe_story_world":
			var ent := number_expression(step["entity"])
			var obs := str(step.get("observation", ""))
			var val := 0
			if obs == "tradeRegion":
				val = int(st().tables()["portEconomy"][ent].get("priceRegion", 0))
			elif obs == "opponentFleet":
				val = int(st().person(ent).get("fleet", 0))
			else:
				val = int(st().tables()["barmaids"][ent].get("affection", 0))
			write_value(str(step["contextResult"]), val)
			return SIG_NONE
		"apply_world_change":
			var ch: Dictionary = step["change"]
			var ev_name := str(ch.get("event", ""))
			var spec: Dictionary = {}
			if ev_name == "blockadeNation":
				spec = { "collection": "countries", "property": "treaties[%d]" % int(ch["rival"]), "mask": 16 }
			elif ev_name == "changeLuck":
				spec = { "collection": "persons", "property": "stats[7]", "delta": int(ch["delta"]) }
			elif WORLD_CHANGE_FIELDS.has(ev_name):
				spec = WORLD_CHANGE_FIELDS[ev_name]
			if not spec.is_empty():
				var fld_ref := adapter.select(str(spec["collection"]), int(ch["entity"]), str(spec["property"]))
				var cur_v := adapter.read_property(fld_ref)
				var next_v := (cur_v | int(spec["mask"])) if spec.has("mask") else (cur_v + int(spec["delta"]))
				if step.has("contextResult") and step["contextResult"] != null and step.has("contextBefore") and step["contextBefore"] != null:
					var ctx_v := (number_expression(step["contextBefore"]) & 0xFF00) | cur_v
					write_value(str(step["contextResult"]), (ctx_v | int(spec["mask"])) if spec.has("mask") else (ctx_v + int(spec["delta"])))
				adapter.write_property(fld_ref, next_v)
			return SIG_NONE
		"assess_commission_battle_target":
			Uw2StoryBusiness.assess_commission_battle_target(st())
			return SIG_NONE
		"choose_debtor":
			write_value(str(step["result"]), Uw2StoryBusiness.choose_debtor(st(), number_expression(step["difficulty"]), func(n: int): return next_rand(n)))
			return SIG_NONE
		"pay_commission", "receive_commission":
			if not Uw2StoryBusiness.receive_commission(st(), number_expression(step["amount"])):
				if cur < 0:
					win_open(0)
				write_value("eventHandled", 0)
				ret = 0
				if host != null and host.has_method("show_text"):
					host.call("show_text", "这笔款项将超过现金上限。请先存款或花掉一部分现金，再来领取。")
				if host != null and host.has_method("wait_key"):
					await host.call("wait_key")
				return SIG_STOP
			if host != null and host.has_method("refresh_panels"):
				host.call("refresh_panels")
			return SIG_NONE
		"choose_regional_trade_good":
			var reg := st().region_price(clampi(number_expression(step["region"]), 0, 12))
			var buy_goods: Array = reg.get("buyGoods", [])
			var valid_slots: Array[int] = []
			for gi in range(mini(6, buy_goods.size())):
				if buy_goods[gi] != null:
					valid_slots.append(gi)
			var picked_slot := valid_slots[next_rand(valid_slots.size())] if not valid_slots.is_empty() else Uw2Flags.EMPTY_SLOT
			write_value(str(step["selectionResult"]), picked_slot)
			write_value(str(step["goodsResult"]), Uw2Flags.EMPTY_SLOT if picked_slot == Uw2Flags.EMPTY_SLOT else int(buy_goods[picked_slot]))
			return SIG_NONE
		"configure_fleet_ship":
			var sl_i := number_expression(step["slot"])
			var fl_arr: Array = st().tables()["fleets"]
			var fl_idx := int(step["fleet"])
			var hull_idx := int(step["shipType"])
			var ship_idx := int(step["ship"])
			var hull := st().ship_type(hull_idx)
			var ship_rec := st().ship(ship_idx)
			if fl_idx >= 0 and fl_idx < fl_arr.size() and not hull.is_empty() and not ship_rec.is_empty():
				var fships: Array = fl_arr[fl_idx].get("ships", [])
				if sl_i >= 0 and sl_i < fships.size():
					var target: Dictionary = fships[sl_i]
					target["crew"] = int(step["crew"])
					target["durability"] = int(hull.get("durability", 0))
					target["maxDurability"] = int(hull.get("durability", 0))
					target["turn"] = int(hull.get("turn", 0))
					target["propulsion"] = int(hull.get("propulsion", 0))
					target["guns"] = int(ship_rec.get("maxGuns", 0))
					target["ship"] = ship_idx
					target["flags"] = int(step["flags"])
			return SIG_NONE
		"assign_ship_record_for_type":
			write_value(str(step["result"]), 40 + number_expression(step["shipType"]))
			return SIG_NONE
		"set_person_portrait_id":
			var p_rec := st().person(number_expression(step["person"]))
			if not p_rec.is_empty():
				p_rec["portrait"] = (int(p_rec.get("portrait", 0)) & ~int(Uw2Flags.Portrait["ID_MASK"])) | number_expression(step["portraitId"])
			return SIG_NONE
		"rename":
			var ref_v: Variant = read_expression(step["selection"])
			if ref_v is Dictionary:
				adapter.write_string(ref_v, last_text)
			return SIG_NONE
		"find_item_discovery":
			var first := number_expression(step["item"])
			var last_i := int(step.get("lastItem", first))
			var found_only := bool(step.get("foundOnly", false))
			var res := Uw2Flags.EMPTY_SLOT
			var discs: Array = st().tables()["discoveries"]
			for i in range(mini(Uw2WorldHelpers.TOTAL_DISCOVERIES, discs.size())):
				var d: Dictionary = discs[i]
				if found_only and (int(d.get("flags", 0)) & Uw2Flags.DiscoveryFlag["STATE_MASK"]) != Uw2Flags.DiscoveryFlag["FOUND"]:
					continue
				var di := int(d.get("item", 0))
				if di >= first and di <= last_i:
					res = i
					break
			write_value(str(step["result"]), res)
			return SIG_NONE
		"crew_join":
			var status := Uw2StoryCrew.request_story_crew(st(), int(step["person"]))
			if status == "pending":
				if cur < 0:
					win_open(0)
				elif host != null and host.has_method("clear_window_text"):
					host.call("clear_window_text", cur)
				if host != null and host.has_method("show_text"):
					host.call("show_text", "同伴名单已满。腾出名额后，这位同伴会自动加入。")
				if host != null and host.has_method("wait_key"):
					await host.call("wait_key")
			return SIG_NONE
		"barmaid_love":
			var bm: Dictionary = st().tables()["barmaids"][int(step["girl"])]
			bm["affection"] = mini(100, int(bm.get("affection", 0)) + int(step["amount"]))
			return SIG_NONE
		"resume_fleet":
			var k := number_expression(step["fleet"])
			if k >= 0 and k < Uw2WorldHelpers.TOTAL_FLEETS and host != null and host.has_method("resume_fleet"):
				host.call("resume_fleet", k)
			return SIG_NONE
		"duel":
			if host != null and host.has_method("run_duel"):
				var hp_arg: Variant = number_expression(step["health"]) if step.has("health") and step["health"] != null else null
				await host.call("run_duel", int(step["person"]), hp_arg)
			return SIG_NONE
		"sleep":
			if host != null and host.has_method("sleep"):
				await host.call("sleep", int(step["ticks"]))
			return SIG_NONE
		"screen_op":
			if is_gaiden():
				await close_all()
			blackout = int(step["mode"]) == 0
			if host != null and host.has_method("screen_op"):
				await host.call("screen_op", int(step["mode"]))
			return SIG_NONE
		"discard_item":
			if host != null and host.has_method("discard_item"):
				await host.call("discard_item")
			else:
				var inv: Array = st().party()["inventory"]
				var full := true
				for i in range(Uw2Flags.INV_SLOTS):
					if inv[i] == null:
						full = false
						break
				if full:
					Uw2InventoryRules.discard_inventory_slot(st(), Uw2Flags.INV_SLOTS - 1)
			return SIG_NONE
		"record_journal":
			var rec := Uw2StoryJournal.encode_story_journal(step["entry"], func(e: Variant): return number_expression(e))
			Uw2StoryJournal.append_trade_log(st(), rec[0], rec[1], rec[2], rec[3], rec[4])
			return SIG_NONE
		"read_regional_sell_price":
			var r_idx := clampi(number_expression(step["region"]), 0, 12)
			var g_idx := clampi(number_expression(step["goods"]), 0, 45)
			var rp: Dictionary = st().tables()["regionPrices"][r_idx]
			write_value(str(step["result"]), int(rp["sellBase"][g_idx]))
			return SIG_NONE
		"settle_pirate_tribute":
			var prev_total := read_number(str(step["total"]))
			var hd: Dictionary = st().tables()["heroData"][st().hero_id()]
			@warning_ignore("integer_division")
			var units10k := int(int(st().globals().get("money", 0)) / 10000)
			var thresholds := [30, 80, 200, 0]
			if units10k < 2:
				var r_cur := int(hd.get("rank", 0))
				var rem := maxi(0, int(thresholds[r_cur]) - prev_total) if r_cur < 3 else 0
				write_value(str(step["total"]), prev_total)
				write_value(str(step["payment"]), 0)
				write_value(str(step["remaining"]), rem)
			else:
				@warning_ignore("integer_division")
				var paid := int(units10k / 2)
				var new_tot := prev_total + paid
				var new_rank := 3 if new_tot >= 200 else (2 if new_tot >= 80 else (1 if new_tot >= 30 else 0))
				hd["rank"] = new_rank
				var rem := maxi(0, int(thresholds[new_rank]) - new_tot) if new_rank < 3 else 0
				write_value(str(step["total"]), new_tot)
				write_value(str(step["payment"]), paid)
				write_value(str(step["remaining"]), rem)
			return SIG_NONE
		"guild_job_prompt":
			var goods_id := number_expression(step["goods"])
			var qty := number_expression(step["quantity"])
			var months := number_expression(step["months"])
			var g_name := "商品#%d" % goods_id
			if adapter.gaiden_assets != null:
				var ga_goods: Array = adapter.gaiden_assets.script_names.get("goods", [])
				if goods_id >= 0 and goods_id < ga_goods.size():
					g_name = str(ga_goods[goods_id])
			var dest := "" if not step.has("destination") or step["destination"] == null else name_expression(step["destination"])
			if not step.has("portrait") or step["portrait"] == null:
				win_open(0)
				if host != null and host.has_method("show_text"):
					host.call("show_text", "§交易所老板§\n")
			else:
				win_open(1)
				if cur >= 0 and host != null and host.has_method("draw_face"):
					host.call("draw_face", number_expression(step["portrait"]), cur)
			var gmsg := ""
			match str(step.get("prompt", "")):
				"transportOffer": gmsg = "在%d个月以内，将%d箱%s运到%s港。" % [months, qty, g_name, dest]
				"transportReminder": gmsg = "还没有把%s送到%s港吗？" % [g_name, dest]
				"deliveryReminder": gmsg = "还没有运%s吗？" % g_name
				"purchaseOffer": gmsg = "在%d个月之内，购入%d箱%s。" % [months, qty, g_name]
				"purchaseReminder": gmsg = "还没有买来%d箱%s吗？" % [qty, g_name]
				"royalPurchaseOffer": gmsg = "这回试试你作为商人的本事。去买%d箱%s。" % [qty, g_name]
				"royalPurchaseReminder": gmsg = "还没有买来%d箱%s吗？难道你不想干了？" % [qty, g_name]
			if host != null and host.has_method("show_text"):
				host.call("show_text", gmsg)
			if host != null and host.has_method("wait_key"):
				await host.call("wait_key")
			return SIG_NONE
		"sea_fortress_battle":
			await close_all()
			var outcome := Uw2GaidenFortress.GAIDEN_FORTRESS_BATTLE_UNAVAILABLE
			if host != null and host.has_method("launch_sea_fortress_battle"):
				var res := int(await host.call("launch_sea_fortress_battle", self))
				if res in [0, 1, 2]:
					outcome = res
			write_value(str(step["result"]), outcome)
			if outcome == Uw2GaidenFortress.GAIDEN_FORTRESS_BATTLE_UNAVAILABLE:
				win_open(0)
				if host != null and host.has_method("show_text"):
					host.call("show_text", "洋上要塞海战暂时无法开始。请稍后再试。")
				if host != null and host.has_method("wait_key"):
					await host.call("wait_key")
			return SIG_NONE
		"voyage_to_algiers":
			if host != null and host.has_method("run_gaiden_algiers_voyage"):
				await host.call("run_gaiden_algiers_voyage")
			return SIG_NONE
		"refresh_port_building":
			await close_all()
			blackout = false
			if host != null and host.has_method("refresh_building"):
				await host.call("refresh_building", int(step["building"]))
			elif host != null and host.has_method("refresh_panels"):
				host.call("refresh_panels")
			return SIG_NONE
		"check_harbor_on_exit":
			if host != null and host.has_method("set_gaiden_harbor_check"):
				host.call("set_gaiden_harbor_check", true)
			return SIG_NONE
		"ending":
			blackout = false
			if is_gaiden():
				await close_all()
				if host != null and host.has_method("screen_op"):
					await host.call("screen_op", 1)
			if host != null and host.has_method("trigger_ending"):
				await host.call("trigger_ending", int(step["code"]))
			return SIG_STOP
	return SIG_NONE

func _ship_free_cargo(i: int, sv: Dictionary, cs: Dictionary) -> int:
	var ship_rec: Dictionary = st().tables()["ships"][int(sv["ship"])]
	var used := Uw2FleetRules.calc_cargo_used(
		int(cs.get("water", 0)), int(cs.get("food", 0)),
		int(cs.get("material", 0)), int(cs.get("ammo", 0)),
		cs.get("cargoGoods", []), cs.get("cargoAmts", [])
	)
	return maxi(0, int(ship_rec.get("maxCargo", 0)) - used)

func _cargo_targets(goods: int) -> Array:
	var targets := []
	if goods == Uw2Flags.EMPTY_SLOT:
		return targets
	var fl := Uw2WorldHelpers.hero_fleet(st())
	var ships_arr: Array = fl.get("ships", [])
	var crew_slots: Array = st().tables()["crewSlots"]
	for ship in range(Uw2Flags.FLEET_SHIPS):
		var sv: Dictionary = ships_arr[ship]
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var cs: Dictionary = crew_slots[ship]
		var row := -1
		for k in range(Uw2Flags.CARGO_SLOTS):
			var kind: Variant = cs["cargoGoods"][k]
			if kind != null and int(kind) == goods:
				row = k
				break
			if kind == null and row < 0:
				row = k
		if row < 0:
			continue
		var held := int(cs["cargoAmts"][row]) if (cs["cargoGoods"][row] != null and int(cs["cargoGoods"][row]) == goods) else 0
		var space := mini(_ship_free_cargo(ship, sv, cs), 0xFFFF - held)
		if space > 0:
			targets.append({ "ship": ship, "row": row, "held": held, "space": space })
	return targets
