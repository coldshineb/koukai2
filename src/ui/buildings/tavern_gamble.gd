class_name Uw2TavernGambleUI
extends RefCounted
## Port workbench 1 (Tavern + Barmaid) and Gamble (Blackjack / Poker Dice).
## Matches {tavern.

const SUITS := ["♠", "♥", "♦", "♣"]
const RANKS := ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"]
const HAND_NAMES := ["无牌型", "一对", "两对", "三条", "顺子", "葫芦", "四条", "五条"]

class _DieFaceControl extends Control:
	var face: int = 1
	var held: bool = false
	var die_px: float = 36.0

	func _init(p_face: int, p_held: bool = false, p_px: float = 36.0) -> void:
		face = clampi(p_face, 1, 6)
		held = p_held
		die_px = p_px
		custom_minimum_size = Vector2(p_px, p_px)
		mouse_filter = Control.MOUSE_FILTER_IGNORE

	func _draw() -> void:
		var s := die_px
		var sb := Uw2Theme.make_badge_style(
			Uw2Theme.SURFACE_IVORY,
			Uw2Theme.GOLD_BORDER if held else Uw2Theme.INK_SUBTLE,
			maxi(1, int(roundf(s * 0.055))),
			maxi(3, int(roundf(s * 0.19)))
		)
		draw_style_box(sb, Rect2(Vector2.ZERO, Vector2(s, s)))
		var pip_col := Uw2Theme.DANGER_RED if (face == 1 or face == 4) else Uw2Theme.INK_DARK
		var r := s * (0.13 if face == 1 else 0.095)
		var lo := s * 0.27
		var mid := s * 0.50
		var hi := s * 0.73
		var pts: Array[Vector2] = []
		match face:
			1: pts = [Vector2(mid, mid)]
			2: pts = [Vector2(lo, lo), Vector2(hi, hi)]
			3: pts = [Vector2(lo, lo), Vector2(mid, mid), Vector2(hi, hi)]
			4: pts = [Vector2(lo, lo), Vector2(hi, lo), Vector2(lo, hi), Vector2(hi, hi)]
			5: pts = [Vector2(lo, lo), Vector2(hi, lo), Vector2(mid, mid), Vector2(lo, hi), Vector2(hi, hi)]
			6: pts = [Vector2(lo, lo), Vector2(hi, lo), Vector2(lo, mid), Vector2(hi, mid), Vector2(lo, hi), Vector2(hi, hi)]
		for pt in pts:
			draw_circle(pt, r, pip_col)

static func _make_dice_strip(vals: Array, px: float = 22.0) -> HBoxContainer:
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 5)
	for v_v in vals:
		hb.add_child(_DieFaceControl.new(int(v_v), false, px))
	return hb

static func _bj_sum(cards: Array) -> int:
	var s := 0; var ace := false
	for c_v in cards:
		var v := mini((int(c_v) % 13) + 1, 10)
		if v == 1: ace = true
		s += v
	return s + 10 if (ace and s <= 11) else s

static func _eval_dice(d: Array) -> Array:
	var cnt := [0, 0, 0, 0, 0, 0, 0]
	for v_v in d: cnt[int(v_v)] += 1
	var groups := []
	for f in [6, 5, 4, 3, 2, 1]:
		if cnt[f] > 0: groups.append(f)
	groups.sort_custom(func(a: int, b: int) -> bool:
		if cnt[a] != cnt[b]: return cnt[a] > cnt[b]
		return a > b
	)
	var counts := []
	for g in groups: counts.append(cnt[int(g)])
	var sorted := d.duplicate(); sorted.sort()
	var is_straight := true
	for i in range(1, sorted.size()):
		if int(sorted[i]) != int(sorted[i - 1]) + 1: is_straight = false; break
	var c0 := int(counts[0]) if counts.size() > 0 else 0
	var c1 := int(counts[1]) if counts.size() > 1 else 0
	var cat := 7 if c0 == 5 else (6 if c0 == 4 else (5 if (c0 == 3 and c1 == 2) else (4 if is_straight else (3 if c0 == 3 else (2 if (c0 == 2 and c1 == 2) else (1 if c0 == 2 else 0))))))
	var res := [cat]; res.append_array(groups); return res

static func _cmp_dice(a: Array, b: Array) -> int:
	var n := maxi(a.size(), b.size())
	for i in range(n):
		var va := int(a[i]) if i < a.size() else 0
		var vb := int(b[i]) if i < b.size() else 0
		if va != vb: return va - vb
	return 0

static func _make_card_tile(c: int, hidden: bool = false) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.custom_minimum_size = Vector2(56, 78)
	pc.theme_type_variation = &"GambleCardBack" if hidden else &"GambleCardFace"
	var vb := VBoxContainer.new(); vb.alignment = BoxContainer.ALIGNMENT_CENTER
	pc.add_child(vb)
	if hidden:
		var lbl := Label.new(); lbl.text = "★"; lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		lbl.add_theme_color_override("font_color", Uw2Theme.GOLD_BRIGHT); lbl.add_theme_font_size_override("font_size", 22)
		vb.add_child(lbl)
	else:
		@warning_ignore("integer_division")
		var suit := int(c / 13) & 3
		var rank := c % 13
		var fg := Uw2Theme.DANGER if (suit == 1 or suit == 2) else Uw2Theme.INK_DARK
		var sl := Label.new(); sl.text = SUITS[suit]; sl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		sl.add_theme_color_override("font_color", fg); sl.add_theme_font_size_override("font_size", 16)
		var rl := Label.new(); rl.text = RANKS[rank]; rl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		rl.add_theme_color_override("font_color", fg); rl.add_theme_font_size_override("font_size", 18)
		vb.add_child(sl); vb.add_child(rl)
	return pc

static func _make_portrait_badge(art: Uw2ArtRegistry, st: Uw2GameState, pid: int, name_txt: String, sub_txt: String = "", w: int = 44, h: int = 54) -> HBoxContainer:
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 10)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	if pid >= 0 and pid < Uw2WorldHelpers.TOTAL_PERSONS:
		hb.add_child(Uw2WorkbenchShell.make_person_portrait(art, st, pid, w, h))
	else:
		var purl := art.portrait_url(absi(pid))
		if not purl.is_empty():
			var tex := art.get_texture(purl)
			if tex != null:
				var pf := Uw2Theme.make_framed_image(tex, Vector2(w, h), 6, 2)
				hb.add_child(pf["frame"])
	var vb := VBoxContainer.new(); vb.add_theme_constant_override("separation", 2); vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var nl := Label.new(); nl.text = name_txt; nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 14)
	vb.add_child(nl)
	if not sub_txt.is_empty():
		var sl := Label.new(); sl.text = sub_txt; sl.add_theme_font_size_override("font_size", 12); sl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		vb.add_child(sl)
	hb.add_child(vb)
	return hb

static func _make_composed_badge(art: Uw2ArtRegistry, style_in: int, parts: int, name_txt: String, sub_txt: String = "", w: int = 44, h: int = 54) -> HBoxContainer:
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 10)
	hb.alignment = BoxContainer.ALIGNMENT_CENTER
	var tex := art.get_composed_portrait_texture(style_in, parts) if art != null else null
	if tex != null:
		var pf := Uw2Theme.make_framed_image(tex, Vector2(w, h), 6, 2)
		hb.add_child(pf["frame"])
	var vb := VBoxContainer.new(); vb.add_theme_constant_override("separation", 2); vb.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var nl := Label.new(); nl.text = name_txt; nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 14)
	vb.add_child(nl)
	if not sub_txt.is_empty():
		var sl := Label.new(); sl.text = sub_txt; sl.add_theme_font_size_override("font_size", 12); sl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		vb.add_child(sl)
	hb.add_child(vb)
	return hb

static func run_gamble(parent: Control, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, on_panels: Callable, on_back: Callable) -> Uw2WorkbenchShell:
	var shell := Uw2WorkbenchShell.new("酒馆 · 赌博", "wide", b.art.graph_url("GRAPH.DAT", 0x1B))
	var money_pill := shell.add_header_pill("")
	var rng := b.rng
	var gen_face := func() -> Dictionary:
		return {"type": rng.random(7), "parts": rng.random(Uw2Flags.Portrait["PARTS_MASK"]) | Uw2Flags.Portrait["COMPOSED"]}
	var dealer_face: Dictionary = gen_face.call()
	var opp1_face: Dictionary = gen_face.call()
	var opp2_face: Dictionary = gen_face.call()
	var state := {
		"tab": 0, "bj_deck": [], "bj_p": [], "bj_d": [], "bj_phase": "bet", "bj_bet": mini(100, ex.gamble_max_bet()), "bj_msg": "请下注后开始发牌。",
		"dc_phase": "bet", "dc_bet": mini(100, ex.gamble_max_bet()), "dc_rerolls": 2,
		"dc_p": [1, 2, 3, 4, 5], "dc_hold": [false, false, false, false, false],
		"dc_o1": [1, 1, 1, 1, 1], "dc_o2": [1, 1, 1, 1, 1], "dc_msg": "请下注后掷骰。",
	}
	var roll_five := func() -> Array:
		var arr := []; for _i in range(5): arr.append(rng.random(6) + 1)
		return arr

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	var finish_bj := func() -> void:
		var deck: Array = state["bj_deck"]; var bp: Array = state["bj_p"]; var bd: Array = state["bj_d"]
		var pt := _bj_sum(bp)
		if pt <= 21:
			var idx := bp.size() + bd.size()
			while _bj_sum(bd) < 17 and bd.size() < 6 and idx < deck.size():
				bd.append(deck[idx]); idx += 1
		var dt := _bj_sum(bd)
		state["bj_phase"] = "done"
		var bet := int(state["bj_bet"])
		if pt > 21:
			b.money = b.money - bet; state["bj_msg"] = "爆牌（%d 点），输掉 %d 金币。" % [pt, bet]
		elif dt > 21 or pt > dt:
			@warning_ignore("integer_division")
			var win_amt := int(bet * 5 / 2) if (pt == 21 and bp.size() == 2) else bet * 2
			b.money = b.money + (win_amt - bet); state["bj_msg"] = "获胜！赢得 %d 金币。" % (win_amt - bet)
		elif pt == dt:
			state["bj_msg"] = "平局，退回赌注 %d 金币。" % bet
		else:
			b.money = b.money - bet; state["bj_msg"] = "庄家胜（%d 点），输掉 %d 金币。" % [dt, bet]
		if on_panels.is_valid(): on_panels.call()
		render_fn[0].call()

	var finish_dice := func() -> void:
		var pr := _eval_dice(state["dc_p"]); var o1r := _eval_dice(state["dc_o1"]); var o2r := _eval_dice(state["dc_o2"])
		var best_opp := o1r if _cmp_dice(o1r, o2r) >= 0 else o2r
		var cmp := _cmp_dice(pr, best_opp)
		state["dc_phase"] = "done"
		var bet := int(state["dc_bet"])
		if cmp > 0:
			b.money = b.money + bet * 2; state["dc_msg"] = "大获全胜！赢得 %d 金币。" % (bet * 2)
		elif cmp == 0:
			@warning_ignore("integer_division")
			var share := bet if _cmp_dice(o1r, o2r) == 0 else int((bet * 3) / 2)
			b.money = b.money + (share - bet); state["dc_msg"] = "平分彩池，获得 %d 金币。" % share
		else:
			b.money = b.money - bet; state["dc_msg"] = "落败，输掉 %d 金币。" % bet
		if on_panels.is_valid(): on_panels.call()
		render_fn[0].call()

	render_fn[0] = func() -> void:
		var tab := int(state["tab"])
		var in_round := (tab == 0 and str(state["bj_phase"]) == "play") or (tab == 1 and str(state["dc_phase"]) == "roll")
		var act_bet := int(state["bj_bet"]) if (tab == 0 and str(state["bj_phase"]) == "play") else (int(state["dc_bet"]) if (tab == 1 and str(state["dc_phase"]) == "roll") else 0)
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money - act_bet))
		shell.set_toast(str(state["bj_msg"] if tab == 0 else state["dc_msg"]), true)
		var specs := []
		var labels := ["二十一点", "扑克骰子"]
		for i in range(2):
			var idx := i
			specs.append({"label": labels[i], "active": tab == i, "disabled": i != tab and in_round, "on_click": func() -> void:
				state["tab"] = idx; state["bj_phase"] = "bet"; state["dc_phase"] = "bet"; render_fn[0].call()
			})
		shell.set_tabs(specs)
		shell.clear_body()
		var max_bet := ex.gamble_max_bet()
		var st_g := b.st
		var hid := st_g.hero_id()
		var hero_name := Uw2TextUtil.clean_text(str(st_g.hero_person().get("givenName", "我方")))

		if tab == 0:
			if str(state["bj_phase"]) == "bet":
				var ab := Uw2WorkbenchShell.make_action_box(10)
				if max_bet < 10:
					ab["box"].add_child(Uw2WorkbenchShell.make_speech_box("金币不足 10，无法继续下注。"))
				else:
					state["bj_bet"] = clampi(int(state["bj_bet"]), 10, max_bet)
					var kv := Uw2WorkbenchShell.make_kv_row("下注金额", "%s 金币（上限 %s）" % [Uw2WorkbenchShell.fmt_num(int(state["bj_bet"])), Uw2WorkbenchShell.fmt_num(max_bet)], Uw2Theme.SECTION_GOLD)
					var sl := HSlider.new(); sl.min_value = 10; sl.max_value = max_bet; sl.step = 10; sl.value = int(state["bj_bet"])
					var sync_b_ref := [Callable()]
					var bet_seg := Uw2WorkbenchShell.make_stepper([
						{"label": "-100", "on_click": func() -> void: sync_b_ref[0].call(int(state["bj_bet"]) - 100)},
						{"label": "-10", "on_click": func() -> void: sync_b_ref[0].call(int(state["bj_bet"]) - 10)},
						{"label": "+10", "on_click": func() -> void: sync_b_ref[0].call(int(state["bj_bet"]) + 10)},
						{"label": "+100", "on_click": func() -> void: sync_b_ref[0].call(int(state["bj_bet"]) + 100)},
						{"label": "MAX", "on_click": func() -> void: sync_b_ref[0].call(max_bet)},
					])
					var step_bs: Array = bet_seg.get_meta("step_buttons", [])
					var sync_b := func(v: int) -> void:
						var nv := max_bet if v >= max_bet else clampi(int(roundf(float(v) / 10.0) * 10), 10, max_bet)
						state["bj_bet"] = nv; sl.set_value_no_signal(nv)
						(kv.get_child(1) as Label).text = "%s 金币（上限 %s）" % [Uw2WorkbenchShell.fmt_num(nv), Uw2WorkbenchShell.fmt_num(max_bet)]
						for si in range(step_bs.size()):
							(step_bs[si] as Button).disabled = (nv <= 10) if si < 2 else (nv >= max_bet)
					sync_b_ref[0] = sync_b
					sl.value_changed.connect(func(v: float) -> void: sync_b.call(int(v)))
					var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 6); row.alignment = BoxContainer.ALIGNMENT_BEGIN
					row.add_child(bet_seg)
					var go := Button.new(); go.text = "发牌"; Uw2WorkbenchShell.style_btn(go, true)
					go.pressed.connect(func() -> void:
						var deck := ex.gamble_shuffle()
						state["bj_deck"] = deck; state["bj_p"] = [deck[0], deck[2]]; state["bj_d"] = [deck[1], deck[3]]
						state["bj_phase"] = "play"; state["bj_msg"] = "当前点数：%d" % _bj_sum(state["bj_p"])
						if _bj_sum(state["bj_p"]) == 21: finish_bj.call()
						else: render_fn[0].call()
					)
					sync_b.call(int(state["bj_bet"]))
					var go_row := HBoxContainer.new(); go_row.alignment = BoxContainer.ALIGNMENT_BEGIN; go_row.add_child(go)
					ab["box"].add_child(kv); ab["box"].add_child(sl); ab["box"].add_child(row); ab["box"].add_child(go_row)
				shell.body_vbox.add_child(ab["panel"])
			else:
				var split := Uw2WorkbenchShell.make_split(0.5)
				var d_show := str(state["bj_phase"]) == "done"
				var dp := Uw2WorkbenchShell.make_pane("庄家")
				var dab := Uw2WorkbenchShell.make_action_box(10)
				dab["box"].add_child(_make_composed_badge(b.art, int(dealer_face["type"]), int(dealer_face["parts"]), "庄家", ("%d 点" % _bj_sum(state["bj_d"])) if d_show else "暗牌"))
				var drow := HBoxContainer.new(); drow.add_theme_constant_override("separation", 8)
				var bd: Array = state["bj_d"]
				for i in range(bd.size()): drow.add_child(_make_card_tile(int(bd[i]), not d_show and i == 0))
				dab["box"].add_child(drow); dp["root"].add_child(dab["panel"])

				var pp := Uw2WorkbenchShell.make_pane("我方")
				var pab := Uw2WorkbenchShell.make_action_box(10)
				pab["box"].add_child(_make_portrait_badge(b.art, st_g, hid, hero_name, "%d 点 · 赌注 %d 金币" % [_bj_sum(state["bj_p"]), int(state["bj_bet"])]))
				var prow := HBoxContainer.new(); prow.add_theme_constant_override("separation", 8)
				for c_v in state["bj_p"]: prow.add_child(_make_card_tile(int(c_v), false))
				pab["box"].add_child(prow); pp["root"].add_child(pab["panel"])
				split.add_child(dp["root"]); split.add_child(pp["root"])
				shell.body_vbox.add_child(split)

				var acts := HBoxContainer.new(); acts.add_theme_constant_override("separation", 10); acts.alignment = BoxContainer.ALIGNMENT_END
				if str(state["bj_phase"]) == "play":
					var st_b := Button.new(); st_b.text = "停牌"; Uw2WorkbenchShell.style_btn(st_b)
					st_b.pressed.connect(func() -> void: finish_bj.call())
					var hit_b := Button.new(); hit_b.text = "要牌"; Uw2WorkbenchShell.style_btn(hit_b, true)
					hit_b.pressed.connect(func() -> void:
						var bp: Array = state["bj_p"]; var next_i := bp.size() + (state["bj_d"] as Array).size()
						bp.append((state["bj_deck"] as Array)[next_i])
						var pt := _bj_sum(bp)
						if pt >= 21 or bp.size() >= 6: finish_bj.call()
						else: state["bj_msg"] = "当前点数：%d" % pt; render_fn[0].call()
					)
					acts.add_child(st_b); acts.add_child(hit_b)
				else:
					var ag := Button.new(); ag.text = "再来一局"; Uw2WorkbenchShell.style_btn(ag, true)
					ag.pressed.connect(func() -> void: state["bj_phase"] = "bet"; state["bj_msg"] = "请下注后开始发牌。"; render_fn[0].call())
					acts.add_child(ag)
				shell.body_vbox.add_child(acts)
		else:
			if str(state["dc_phase"]) == "bet":
				var ab := Uw2WorkbenchShell.make_action_box(10)
				if max_bet < 10:
					ab["box"].add_child(Uw2WorkbenchShell.make_speech_box("金币不足 10，无法继续下注。"))
				else:
					state["dc_bet"] = clampi(int(state["dc_bet"]), 10, max_bet)
					var kv := Uw2WorkbenchShell.make_kv_row("下注金额", "%s 金币（上限 %s）" % [Uw2WorkbenchShell.fmt_num(int(state["dc_bet"])), Uw2WorkbenchShell.fmt_num(max_bet)], Uw2Theme.SECTION_GOLD)
					var sl := HSlider.new(); sl.min_value = 10; sl.max_value = max_bet; sl.step = 10; sl.value = int(state["dc_bet"])
					var sync_d_ref := [Callable()]
					var bet_seg := Uw2WorkbenchShell.make_stepper([
						{"label": "-100", "on_click": func() -> void: sync_d_ref[0].call(int(state["dc_bet"]) - 100)},
						{"label": "-10", "on_click": func() -> void: sync_d_ref[0].call(int(state["dc_bet"]) - 10)},
						{"label": "+10", "on_click": func() -> void: sync_d_ref[0].call(int(state["dc_bet"]) + 10)},
						{"label": "+100", "on_click": func() -> void: sync_d_ref[0].call(int(state["dc_bet"]) + 100)},
						{"label": "MAX", "on_click": func() -> void: sync_d_ref[0].call(max_bet)},
					])
					var step_bs: Array = bet_seg.get_meta("step_buttons", [])
					var sync_d := func(v: int) -> void:
						var nv := max_bet if v >= max_bet else clampi(int(roundf(float(v) / 10.0) * 10), 10, max_bet)
						state["dc_bet"] = nv; sl.set_value_no_signal(nv)
						(kv.get_child(1) as Label).text = "%s 金币（上限 %s）" % [Uw2WorkbenchShell.fmt_num(nv), Uw2WorkbenchShell.fmt_num(max_bet)]
						for si in range(step_bs.size()):
							(step_bs[si] as Button).disabled = (nv <= 10) if si < 2 else (nv >= max_bet)
					sync_d_ref[0] = sync_d
					sl.value_changed.connect(func(v: float) -> void: sync_d.call(int(v)))
					var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 6); row.alignment = BoxContainer.ALIGNMENT_BEGIN
					row.add_child(bet_seg)
					var go := Button.new(); go.text = "掷骰"; Uw2WorkbenchShell.style_btn(go, true)
					go.pressed.connect(func() -> void:
						state["dc_p"] = roll_five.call(); state["dc_o1"] = roll_five.call(); state["dc_o2"] = roll_five.call()
						state["dc_hold"] = [false, false, false, false, false]; state["dc_rerolls"] = 2
						state["dc_phase"] = "roll"; state["dc_msg"] = "点击骰子可保留，再点重掷或直接开牌。"; render_fn[0].call()
					)
					sync_d.call(int(state["dc_bet"]))
					var go_row := HBoxContainer.new(); go_row.alignment = BoxContainer.ALIGNMENT_BEGIN; go_row.add_child(go)
					ab["box"].add_child(kv); ab["box"].add_child(sl); ab["box"].add_child(row); ab["box"].add_child(go_row)
				shell.body_vbox.add_child(ab["panel"])
			else:
				var pbox := Uw2WorkbenchShell.make_action_box(10)
				var prank := int(_eval_dice(state["dc_p"])[0])
				pbox["box"].add_child(_make_portrait_badge(b.art, st_g, hid, "%s · %s" % [hero_name, HAND_NAMES[prank]], "赌注 %d 金币 · 剩余重掷 %d 次" % [int(state["dc_bet"]), int(state["dc_rerolls"])]))
				var drow := HBoxContainer.new(); drow.add_theme_constant_override("separation", 10)
				var d_arr: Array = state["dc_p"]; var h_arr: Array = state["dc_hold"]
				for i in range(5):
					var idx := i
					var is_held := bool(h_arr[i])
					var btn := Button.new()
					btn.custom_minimum_size = Vector2(78, 84)
					btn.disabled = str(state["dc_phase"]) != "roll"
					Uw2WorkbenchShell.style_btn(btn, is_held)
					var vb_d := VBoxContainer.new()
					vb_d.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
					vb_d.alignment = BoxContainer.ALIGNMENT_CENTER
					vb_d.add_theme_constant_override("separation", 6)
					vb_d.mouse_filter = Control.MOUSE_FILTER_IGNORE
					var cc := CenterContainer.new(); cc.mouse_filter = Control.MOUSE_FILTER_IGNORE
					cc.add_child(_DieFaceControl.new(int(d_arr[i]), is_held, 38.0))
					var dlbl := Label.new()
					dlbl.text = "保留" if is_held else "重掷"
					dlbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
					dlbl.add_theme_font_size_override("font_size", 12)
					dlbl.add_theme_color_override("font_color", Uw2Theme.INK_WARM if is_held else Uw2Theme.INK_DARK)
					dlbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
					vb_d.add_child(cc); vb_d.add_child(dlbl)
					btn.add_child(vb_d)
					btn.pressed.connect(func() -> void: h_arr[idx] = not bool(h_arr[idx]); render_fn[0].call())
					drow.add_child(btn)
				pbox["box"].add_child(drow)
				shell.body_vbox.add_child(pbox["panel"])

				if str(state["dc_phase"]) == "done":
					var obox := Uw2WorkbenchShell.make_action_box(8)
					var o1_row := _make_composed_badge(b.art, int(opp1_face["type"]), int(opp1_face["parts"]), "对手 A · %s" % HAND_NAMES[int(_eval_dice(state["dc_o1"])[0])], "", 36, 44)
					o1_row.get_child(o1_row.get_child_count() - 1).add_child(_make_dice_strip(state["dc_o1"], 22.0))
					var o2_row := _make_composed_badge(b.art, int(opp2_face["type"]), int(opp2_face["parts"]), "对手 B · %s" % HAND_NAMES[int(_eval_dice(state["dc_o2"])[0])], "", 36, 44)
					o2_row.get_child(o2_row.get_child_count() - 1).add_child(_make_dice_strip(state["dc_o2"], 22.0))
					obox["box"].add_child(o1_row)
					obox["box"].add_child(o2_row)
					shell.body_vbox.add_child(obox["panel"])

				var acts := HBoxContainer.new(); acts.add_theme_constant_override("separation", 10); acts.alignment = BoxContainer.ALIGNMENT_END
				if str(state["dc_phase"]) == "roll":
					var rr := Button.new(); rr.text = "重掷未保留"; Uw2WorkbenchShell.style_btn(rr); rr.disabled = int(state["dc_rerolls"]) <= 0
					rr.pressed.connect(func() -> void:
						if int(state["dc_rerolls"]) <= 0: return
						for i in range(5):
							if not bool(h_arr[i]): d_arr[i] = rng.random(6) + 1
						state["dc_rerolls"] = int(state["dc_rerolls"]) - 1
						if int(state["dc_rerolls"]) <= 0: finish_dice.call()
						else: render_fn[0].call()
					)
					var sh := Button.new(); sh.text = "开牌"; Uw2WorkbenchShell.style_btn(sh, true)
					sh.pressed.connect(func() -> void: finish_dice.call())
					acts.add_child(rr); acts.add_child(sh)
				else:
					var ag := Button.new(); ag.text = "再来一局"; Uw2WorkbenchShell.style_btn(ag, true)
					ag.pressed.connect(func() -> void: state["dc_phase"] = "bet"; state["dc_msg"] = "请下注后掷骰。"; render_fn[0].call())
					acts.add_child(ag)
				shell.body_vbox.add_child(acts)

	shell.set_callbacks(func() -> void: shell.close(); if on_back.is_valid(): on_back.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func _render_tavern_crew_tab(shell: Uw2WorkbenchShell, b: Uw2BuildingsLogic, eco: Dictionary, fleet_now: Array, hired_now: bool, is_hire: bool, tab_label: String, state: Dictionary, on_panels: Callable, refresh: Callable) -> void:
	var st := b.st
	var ships := []
	for slot in fleet_now:
		var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot); var cs := st.crew_slot(slot)
		var ship := st.ship(int(sv.get("ship", 0))); var stype := st.ship_type(int(ship.get("type", 0)))
		ships.append({
			"slot": slot, "sv": sv, "cs": cs, "ship": ship, "stype": stype,
			"name": Uw2TextUtil.clean_text(str(ship.get("name", ""))),
			"cap": Uw2TextUtil.clean_text(str(st.person(int(cs.get("captain", 0))).get("givenName", ""))),
			"cur": int(sv.get("crew", 0)), "room": maxi(0, int(ship.get("maxCrew", 0)) - int(sv.get("crew", 0))),
		})
	var eco0 := int(eco.get("commerce", 0))
	@warning_ignore("integer_division")
	var apps := int((b.tv_a * eco0) / 500)
	var hire_limit := mini((int(st.get_hero_data().get("rank", 0)) + 1) * b.tv_a, apps)
	@warning_ignore("integer_division")
	var wage := int(eco0 / 20) + 5
	var total_room := 0; for s in ships: total_room += int(s["room"])
	@warning_ignore("integer_division")
	var by_money := int(b.money / wage) if wage > 0 else total_room
	var lim := mini(by_money, mini(hire_limit, total_room)) if (is_hire and not hired_now and b.money >= 10) else 0
	var dmap: Dictionary = state["hire_adds"] if is_hire else state["dismiss_subs"]

	var head := Uw2WorkbenchShell.make_action_box(8)
	if is_hire and not hired_now:
		var msg_t := b.cap_msg(0x1D) if total_room == 0 else (b.cap_msg(0x1E) if b.money < 10 else ((b.cap_msg(0x1F) + " ") if b.tv_a < 30 else "") + "%s %s %s" % [b.cap_msg(0x79 if hire_limit >= 0x14 else (0x7A if hire_limit > 0 else 0x7B), [hire_limit]), b.cap_msg(0x7C, [wage]), b.cap_msg(0x7D, [lim])])
		head["box"].add_child(Uw2WorkbenchShell.make_speech_box(msg_t.strip_edges()))
	var sbar := HBoxContainer.new(); sbar.add_theme_constant_override("separation", 8); sbar.alignment = BoxContainer.ALIGNMENT_CENTER
	var tl := Label.new()
	tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tl.add_theme_font_override("font", Uw2Theme.build_font(true)); tl.add_theme_font_size_override("font_size", 15)
	sbar.add_child(tl)
	var sync_crew_cards := [Callable()]
	shell.bind_cleanup(sync_crew_cards)
	if is_hire:
		var fbtn := Button.new(); fbtn.text = "最大"; Uw2WorkbenchShell.style_btn(fbtn, false, true); fbtn.disabled = lim <= 0
		fbtn.pressed.connect(func() -> void:
			dmap.clear(); var left_l := lim
			for pass_idx in [0, 1]:
				for s in ships:
					if left_l <= 0: break
					var sl_i := int(s["slot"]); var prev := int(dmap.get(sl_i, 0))
					var need := maxi(0, int(s["stype"].get("minCrew", 0)) - (int(s["cur"]) + prev)) if pass_idx == 0 else maxi(0, int(s["room"]) - prev)
					var take := mini(left_l, need)
					if take > 0: dmap[sl_i] = prev + take; left_l -= take
			sync_crew_cards[0].call()
		)
		sbar.add_child(fbtn)
	var cbtn := Button.new(); cbtn.text = "0"; Uw2WorkbenchShell.style_btn(cbtn, false, true)
	cbtn.pressed.connect(func() -> void: dmap.clear(); sync_crew_cards[0].call())
	var commit := Button.new(); commit.text = tab_label; Uw2WorkbenchShell.style_btn(commit, true)
	commit.pressed.connect(func() -> void:
		var cur_tot := 0
		for s in ships: cur_tot += int(dmap.get(int(s["slot"]), 0))
		if cur_tot <= 0: return
		if is_hire:
			if hired_now or cur_tot > lim: return
			if wage * cur_tot > b.money: state["notice"] = "金币不足，请重新选择雇用人数。"; refresh.call(); return
			b.money = b.money - wage * cur_tot
			for s in ships:
				var add := int(dmap.get(int(s["slot"]), 0))
				if add <= 0: continue
				var old := int(s["cur"]); s["sv"]["crew"] = old + add; s["cs"]["loadTotal"] = b.load_total(int(s["slot"]))
				var now_c := old + add
				if old < now_c:
					@warning_ignore("integer_division")
					s["cs"]["morale"] = int(((now_c - old) * 60 + int(s["cs"].get("morale", 0)) * old) / now_c)
			st.set_global("dailyFlags", int(st.get_global("dailyFlags", 0)) | Uw2Flags.DailyFlag["HIRED_SAILORS"])
			dmap.clear(); state["notice"] = "+%d（%s 金币）" % [cur_tot, Uw2WorkbenchShell.fmt_num(cur_tot * wage)]
		else:
			for s in ships:
				var sub := int(dmap.get(int(s["slot"]), 0))
				if sub <= 0: continue
				s["sv"]["crew"] = maxi(0, int(s["cur"]) - sub); s["cs"]["loadTotal"] = b.load_total(int(s["slot"]))
				if int(s["sv"]["crew"]) == 0: s["cs"]["morale"] = 0
			dmap.clear(); state["notice"] = "-%d" % cur_tot
		if on_panels.is_valid(): on_panels.call()
		refresh.call()
	)
	sbar.add_child(cbtn); sbar.add_child(commit)
	head["box"].add_child(sbar); shell.body_vbox.add_child(head["panel"])

	var ll := Uw2WorkbenchShell.make_list_scroll()
	var card_syncers: Array[Callable] = []
	for s in ships:
		var sl_i := int(s["slot"])
		var cur_c := int(s["cur"]); var mx_c := int(s["ship"].get("maxCrew", 0)); var min_c := int(s["stype"].get("minCrew", 0))
		var cur_mor := int(s["cs"].get("morale", 0))
		var card := Uw2WorkbenchShell.make_action_box(6)
		var hb := HBoxContainer.new(); hb.add_theme_constant_override("separation", 10); hb.alignment = BoxContainer.ALIGNMENT_CENTER
		var surl := b.art.ship_url(int(s["ship"].get("type", 0)))
		if not surl.is_empty():
			var stex := b.art.get_texture(surl)
			if stex != null:
				var sf := Uw2Theme.make_framed_image(stex, Vector2(56, 42), 6, 1, Color(0.604, 0.467, 0.220, 0.35), Uw2Theme.NAVY_SOFT, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
				hb.add_child(sf["frame"])
		var info_v := VBoxContainer.new(); info_v.custom_minimum_size = Vector2(268, 0); info_v.add_theme_constant_override("separation", 2)
		var nl := Label.new(); nl.text = "%s（船长 %s）" % [str(s["name"]), str(s["cap"])]
		nl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		nl.add_theme_font_override("font", Uw2Theme.build_font(true)); nl.add_theme_font_size_override("font_size", 14)
		var sub_l := Label.new(); sub_l.add_theme_font_size_override("font_size", 12); sub_l.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		sub_l.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		info_v.add_child(nl); info_v.add_child(sub_l); hb.add_child(info_v)
		var sl_c := HSlider.new(); sl_c.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sl_c.size_flags_vertical = Control.SIZE_SHRINK_CENTER; sl_c.step = 1
		var set_slot_v := func(nv_raw: int) -> void:
			var other_tot := 0
			for sx in ships:
				if int(sx["slot"]) != sl_i: other_tot += int(dmap.get(int(sx["slot"]), 0))
			var avail_now := mini(int(s["room"]), maxi(0, lim - other_tot)) if is_hire else cur_c
			var nv := clampi(nv_raw, 0, avail_now)
			if nv > 0: dmap[sl_i] = nv
			else: dmap.erase(sl_i)
			sync_crew_cards[0].call()
		sl_c.value_changed.connect(func(v: float) -> void: set_slot_v.call(int(v)))
		var st_neg := Uw2WorkbenchShell.make_stepper([
			{"label": "-5", "on_click": func() -> void: set_slot_v.call(int(dmap.get(sl_i, 0)) - 5)},
			{"label": "-1", "on_click": func() -> void: set_slot_v.call(int(dmap.get(sl_i, 0)) - 1)},
		])
		var st_pos := Uw2WorkbenchShell.make_stepper([
			{"label": "+1", "on_click": func() -> void: set_slot_v.call(int(dmap.get(sl_i, 0)) + 1)},
			{"label": "+5", "on_click": func() -> void: set_slot_v.call(int(dmap.get(sl_i, 0)) + 5)},
			{"label": "满" if is_hire else "全", "on_click": func() -> void: set_slot_v.call(9999)},
		])
		var neg_btns: Array = st_neg.get_meta("step_buttons", [])
		var pos_btns: Array = st_pos.get_meta("step_buttons", [])
		var dv_l := Label.new(); dv_l.custom_minimum_size = Vector2(44, 0); dv_l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		dv_l.add_theme_font_override("font", Uw2Theme.build_font(true)); dv_l.add_theme_font_size_override("font_size", 14)
		hb.add_child(sl_c); hb.add_child(st_neg); hb.add_child(st_pos); hb.add_child(dv_l)
		card["box"].add_child(hb); ll["list"].add_child(card["panel"])
		card_syncers.append(func(tot_now: int) -> void:
			var cur_v := int(dmap.get(sl_i, 0))
			var avail_now := mini(int(s["room"]), maxi(0, lim - (tot_now - cur_v))) if is_hire else cur_c
			if cur_v > avail_now:
				cur_v = avail_now
				if cur_v > 0: dmap[sl_i] = cur_v
				else: dmap.erase(sl_i)
			var next_c := (cur_c + cur_v) if is_hire else maxi(0, cur_c - cur_v)
			@warning_ignore("integer_division")
			var next_mor := int((cur_v * 60 + cur_mor * cur_c) / next_c) if (is_hire and cur_v > 0 and next_c > 0) else (0 if (not is_hire and next_c == 0) else cur_mor)
			var c_str := ("%d→%d/%d" % [cur_c, next_c, mx_c]) if cur_v > 0 else ("%d/%d" % [cur_c, mx_c])
			var m_str := ("%d→%d" % [cur_mor, next_mor]) if next_mor != cur_mor else ("%d" % cur_mor)
			sub_l.text = "水手 %s（必要 %d）· 士气 %s" % [c_str, min_c, m_str]
			sl_c.min_value = 0; sl_c.max_value = maxi(1, avail_now); sl_c.set_value_no_signal(cur_v); sl_c.editable = avail_now > 0
			for nb in neg_btns: (nb as Button).disabled = cur_v <= 0
			for pb in pos_btns: (pb as Button).disabled = avail_now <= 0 or cur_v >= avail_now
			dv_l.text = (("+%d" % cur_v) if is_hire else ("-%d" % cur_v)) if cur_v > 0 else "0"
			dv_l.add_theme_color_override("font_color", Uw2Theme.SUCCESS_GREEN if (cur_v > 0 and is_hire) else (Uw2Theme.DANGER_RED if cur_v > 0 else Uw2Theme.INK_MUTED))
		)
	sync_crew_cards[0] = func() -> void:
		var tot_now := 0
		for sx in ships: tot_now += int(dmap.get(int(sx["slot"]), 0))
		tl.text = ("+%d（%s 金币）" % [tot_now, Uw2WorkbenchShell.fmt_num(tot_now * wage)]) if is_hire else "-%d" % tot_now
		cbtn.disabled = tot_now <= 0
		commit.disabled = tot_now <= 0 or (is_hire and lim <= 0)
		for fn in card_syncers: fn.call(tot_now)
	sync_crew_cards[0].call()
	shell.body_vbox.add_child(ll["scroll"])

static func _render_tavern_drink_tab(shell: Uw2WorkbenchShell, b: Uw2BuildingsLogic, liq_idx: int, drink: String, drink_price: int, state: Dictionary, on_action: Callable) -> void:
	var ab := Uw2WorkbenchShell.make_action_box(10)
	var budget := b.money % 10000
	if b.money >= 10000: budget += 10000
	@warning_ignore("integer_division")
	var max_r := mini(50, int(budget / drink_price)) if drink_price > 0 else 50
	state["rounds"] = clampi(int(state["rounds"]), 0, max_r)
	var drink_lbl := Label.new()
	drink_lbl.text = b.cap_msg(0x13, [b.liquor_name(liq_idx), drink_price]).replace("\n", " ")
	drink_lbl.add_theme_font_size_override("font_size", 14)
	drink_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	ab["box"].add_child(drink_lbl)
	var rrow := HBoxContainer.new(); rrow.add_theme_constant_override("separation", 12)
	var sl := HSlider.new(); sl.min_value = 0; sl.max_value = maxi(1, max_r); sl.value = int(state["rounds"]); sl.editable = max_r > 0
	sl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var badge := Label.new(); badge.text = "%d 杯（%d 金币）" % [int(state["rounds"]), int(state["rounds"]) * drink_price]
	sl.value_changed.connect(func(v: float) -> void: state["rounds"] = int(v); badge.text = "%d 杯（%d 金币）" % [int(v), int(v) * drink_price])
	rrow.add_child(sl); rrow.add_child(badge); ab["box"].add_child(rrow)
	var btn := Button.new(); btn.text = "请大家喝%s并打听传闻" % Uw2TextUtil.clean_text(drink); btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
	btn.disabled = max_r <= 0
	btn.pressed.connect(func() -> void:
		var r := int(state["rounds"]); if r <= 0: return
		on_action.call({"type": "tavern_drink", "rounds": r, "price": drink_price}); shell.close()
	)
	ab["box"].add_child(btn); shell.body_vbox.add_child(ab["panel"])

static func _render_tavern_chat_tab(shell: Uw2WorkbenchShell, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, cmd: Uw2CommandsLogic, tab_label: String, state: Dictionary, on_action: Callable, refresh: Callable) -> void:
	var st := b.st
	var tt := ex.tavern_talkers(); var pids: Array = tt["talkers"]
	if not pids.has(int(state["chat_pid"])): state["chat_pid"] = int(pids[0]) if not pids.is_empty() else -1
	var chat_pid := int(state["chat_pid"])
	if int(state["greet_pid"]) != chat_pid:
		state["greet_pid"] = chat_pid; state["greet"] = ex.chat_intro_text(chat_pid) if chat_pid >= 0 else ""
	var split := Uw2WorkbenchShell.make_split(0.32)
	var lp := Uw2WorkbenchShell.make_pane(tab_label, 0.34)
	if pids.is_empty():
		lp["root"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x26 if b.tv_a >= 50 else 0x27)))
	else:
		var ll := Uw2WorkbenchShell.make_list_scroll(); var roles := Uw2NameItems.crew_role_items()
		var sel_btn: Button = null
		for pid_v in pids:
			var pid := int(pid_v); var pv := st.person(pid)
			var g_n := Uw2TextUtil.clean_text(str(pv.get("givenName", "")))
			var f_n := Uw2TextUtil.clean_text(str(pv.get("familyName", "")))
			var nm := ("%s·%s" % [g_n, f_n]) if not f_n.is_empty() else g_n
			var r_idx := int(pv.get("role", 0))
			var role_s := Uw2TextUtil.clean_text(str(roles[r_idx])) if r_idx >= 0 and r_idx < roles.size() else ""
			var btn := Uw2WorkbenchShell.make_row_card(pid == chat_pid, func() -> void: state["chat_pid"] = pid; refresh.call())
			if pid == chat_pid:
				sel_btn = btn
			var hb := HBoxContainer.new(); hb.set_anchors_preset(Control.PRESET_FULL_RECT)
			hb.offset_left = 10; hb.offset_right = -10; hb.alignment = BoxContainer.ALIGNMENT_CENTER
			hb.mouse_filter = Control.MOUSE_FILTER_IGNORE; hb.add_theme_constant_override("separation", 10)
			hb.add_child(Uw2WorkbenchShell.make_person_portrait(b.art, st, pid, 36, 44))
			var tv := VBoxContainer.new()
			tv.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			tv.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			tv.alignment = BoxContainer.ALIGNMENT_CENTER
			tv.add_theme_constant_override("separation", 2)
			tv.mouse_filter = Control.MOUSE_FILTER_IGNORE
			var nml := Label.new(); nml.text = nm; nml.add_theme_font_override("font", Uw2Theme.build_font(true)); nml.add_theme_font_size_override("font_size", 14); nml.mouse_filter = Control.MOUSE_FILTER_IGNORE
			tv.add_child(nml)
			if not role_s.is_empty():
				var rml := Label.new(); rml.text = role_s; rml.add_theme_font_size_override("font_size", 12)
				rml.add_theme_color_override("font_color", Uw2Theme.INK_MUTED); rml.mouse_filter = Control.MOUSE_FILTER_IGNORE
				tv.add_child(rml)
			hb.add_child(tv)
			btn.text = ""; btn.custom_minimum_size = Vector2(0, 62); btn.add_child(hb); ll["list"].add_child(btn)
		lp["root"].add_child(ll["scroll"])
		if sel_btn != null:
			var sc_w: ScrollContainer = ll["scroll"]
			var sb_ref: WeakRef = weakref(sel_btn)
			var sc_ref: WeakRef = weakref(sc_w)
			sc_w.tree_entered.connect(func() -> void:
				var tr := sc_w.get_tree()
				if tr != null:
					tr.process_frame.connect(func() -> void:
						var sc2 := sc_ref.get_ref() as ScrollContainer
						var b2 := sb_ref.get_ref() as Control
						if sc2 != null and b2 != null and sc2.is_inside_tree() and b2.is_inside_tree():
							sc2.ensure_control_visible(b2)
					, CONNECT_ONE_SHOT)
			, CONNECT_ONE_SHOT)
	var rp := Uw2WorkbenchShell.make_pane("", 0.66)
	if chat_pid >= 0:
		var same_f := int(st.hero_person().get("fleet", 0)) == int(st.person(chat_pid).get("fleet", Uw2Flags.PersonFleet["NONE"]))
		var lbls := Uw2MenuItems.get_menu(Uw2Flags.MenuId["TAVERN_CHAT"])
		var acts := []
		if not same_f:
			acts = [
				{"label": str(lbls[0]), "primary": true, "on_click": func() -> void: on_action.call({"type": "tavern_talk", "pid": chat_pid, "action": "treat"}); shell.close()},
				{"label": str(lbls[1]), "on_click": func() -> void: on_action.call({"type": "tavern_talk", "pid": chat_pid, "action": "info"}); shell.close()},
				{"label": str(lbls[2]), "on_click": func() -> void: on_action.call({"type": "tavern_talk", "pid": chat_pid, "action": "hire"}); shell.close()},
			]
		rp["root"].add_child(Uw2InnUI.render_person_stat_card(b, cmd, chat_pid, str(state["greet"]), acts))
	split.add_child(lp["root"]); split.add_child(rp["root"]); shell.body_vbox.add_child(split)

static func run_tavern(parent: Control, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, cmd: Uw2CommandsLogic, drink: String, on_panels: Callable, on_action: Callable, persist: Dictionary = {}) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 酒馆" % port_name, "wide", b.building_art_url(1))
	var money_pill := shell.add_header_pill("")
	var tabs := ["水手雇用", "水手解雇", "饮酒叙话", "与航海者闲聊", "酒吧女郎", "赌博"]
	var eco := st.get_port_economy(b.port_id)
	var liq_idx := int(eco.get("liquor", 0))
	var drink_price := int(Uw2PortRules.LIQUOR_PRICES[liq_idx]) if liq_idx < Uw2PortRules.LIQUOR_PRICES.size() else 2
	var has_fleet := not b.fleet_slots().is_empty()
	var hired_today := (int(st.get_global("dailyFlags", 0)) & Uw2Flags.DailyFlag["HIRED_SAILORS"]) != 0
	if persist.is_empty():
		persist["tab"] = 0 if (has_fleet and not hired_today) else 2
		persist["rounds"] = 1
		persist["notice"] = b.cap_msg(0x12, [drink])
		persist["chat_pid"] = -1
		persist["greet_pid"] = -1
		persist["greet"] = ""
		persist["hire_adds"] = {}
		persist["dismiss_subs"] = {}
		persist["bm_init"] = false
		persist["bm_view"] = 0
		persist["bm_prev_view"] = 0
		persist["bm_admitted"] = false
		persist["bm_disc"] = -1
		persist["bm_gift"] = -1
		persist["bm_survey"] = null
		persist["bm_shared"] = {}
		persist["bm_resp"] = ["", "", "", ""]
	var state := persist

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["notice"]), true)
		var hired_now := (int(st.get_global("dailyFlags", 0)) & Uw2Flags.DailyFlag["HIRED_SAILORS"]) != 0
		var fleet_now := b.fleet_slots()
		var has_fl := not fleet_now.is_empty()
		var has_girl := b.girl != 0
		var tab := int(state["tab"])
		var specs := []
		for i in range(tabs.size()):
			var idx := i
			specs.append({
				"label": tabs[i], "active": tab == i,
				"disabled": (i == 0 and (hired_now or not has_fl)) or (i == 1 and not has_fl) or (i == 4 and not has_girl),
				"on_click": func() -> void:
					if idx == 4 and tab != 4:
						state["bm_init"] = true
						var v0 := 0 if ex.girl_offers_voyage_gift() else 2
						state["bm_view"] = v0
						state["bm_prev_view"] = v0
						state["bm_disc"] = -1; state["bm_gift"] = -1; state["bm_survey"] = null
						state["bm_resp"] = ["", "", "", ""]
						state["bm_admitted"] = ex.pay_girl_admission()
						if bool(state["bm_admitted"]) and on_panels.is_valid(): on_panels.call()
					state["tab"] = idx; render_fn[0].call(),
			})
		shell.set_tabs(specs)
		if tab == 4:
			shell.set_scroll_scope("barmaid:%d" % int(state["bm_view"]))
		shell.clear_body()

		if tab == 0 or tab == 1:
			_render_tavern_crew_tab(shell, b, eco, fleet_now, hired_now, tab == 0, tabs[tab], state, on_panels, render_fn[0])
		elif tab == 2:
			_render_tavern_drink_tab(shell, b, liq_idx, drink, drink_price, state, on_action)
		elif tab == 3:
			_render_tavern_chat_tab(shell, b, ex, cmd, tabs[3], state, on_action, render_fn[0])
		elif tab == 4:
			_mount_barmaid_view(shell, b, ex, state, render_fn[0])
		else:
			var ab := Uw2WorkbenchShell.make_action_box(10)
			var btn := Button.new(); btn.text = "赌博"; btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(btn, true)
			btn.pressed.connect(func() -> void: on_action.call({"type": "tavern_gamble"}); shell.close())
			ab["box"].add_child(btn); shell.body_vbox.add_child(ab["panel"])

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call(), func() -> bool:
		if int(state["tab"]) == 4 and state["bm_survey"] != null:
			state["bm_survey"] = null; render_fn[0].call(); return true
		return false
	)
	parent.add_child(shell)
	render_fn[0].call()
	return shell

static func _mount_barmaid_view(shell: Uw2WorkbenchShell, b: Uw2BuildingsLogic, ex: Uw2BuildingsExtra, state: Dictionary, refresh: Callable) -> void:
	var st := b.st; var girl := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
	var labels := Uw2MenuItems.get_menu(Uw2Flags.MenuId["BARMAID"])
	var prof := Uw2WorkbenchShell.make_action_box(8)
	var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 12)
	var purl := b.art.portrait_url(ex.girl_face())
	if not purl.is_empty():
		var tex := b.art.get_texture(purl)
		if tex != null:
			var pf := Uw2Theme.make_framed_image(tex, Vector2(68, 85), 6, 2)
			head.add_child(pf["frame"])
	var ident := VBoxContainer.new(); ident.size_flags_horizontal = Control.SIZE_EXPAND_FILL; ident.add_theme_constant_override("separation", 6)
	var qv: Variant = girl.get("quest", null)
	var has_q := qv != null
	var q_txt := "待命"
	if has_q:
		var qn := int(qv) & Uw2Flags.BarmaidQuest["NATION_MASK"]; var qk := int(qv) >> Uw2Flags.BarmaidQuest["KIND_SHIFT"]
		var kinds := ex.survey_fleet_kinds(qn)
		var qd := int(girl.get("questDays", 0)) if girl.get("questDays", null) != null else 0
		q_txt = "%s · %s · %s" % [b.nation_name(qn), str(kinds[qk]) if qk < kinds.size() else "", ("剩余 %d 天" % qd) if qd > 0 else "报告可领取"]
	var nm := Label.new(); nm.text = Uw2TextUtil.clean_text(str(girl.get("name", "")))
	nm.add_theme_font_override("font", Uw2Theme.build_font(true)); nm.add_theme_font_size_override("font_size", 17)
	var aff_lbl := Label.new(); aff_lbl.text = "好感 %d / 100" % int(girl.get("affection", 0))
	aff_lbl.add_theme_font_size_override("font_size", 13); aff_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var q_sub := Label.new(); q_sub.text = "委托调查 · %s" % q_txt
	q_sub.add_theme_font_size_override("font_size", 12); q_sub.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	ident.add_child(nm)
	ident.add_child(aff_lbl)
	ident.add_child(q_sub)
	ident.add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x92, [str(girl.get("name", ""))])))
	head.add_child(ident); prof["box"].add_child(head)

	if not bool(state["bm_admitted"]):
		prof["box"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x93)))
		shell.body_vbox.add_child(prof["panel"]); return

	var view := int(state["bm_view"])
	var prev_view := int(state.get("bm_prev_view", view))
	state["bm_prev_view"] = view
	var nav := HBoxContainer.new(); nav.add_theme_constant_override("separation", 6)
	nav.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	var keys := [0, 1, 2, 3] if ex.girl_offers_voyage_gift() else [2, 3]
	for idx in keys:
		var bi := Button.new(); bi.text = str(labels[idx])
		bi.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var is_cur: bool = (view == int(idx))
		var was_cur: bool = (prev_view == int(idx) and prev_view != view)
		Uw2WorkbenchShell.style_tab_button(bi, is_cur, false)
		var k := int(idx); bi.pressed.connect(func() -> void: state["bm_view"] = k; state["bm_survey"] = null; refresh.call())
		nav.add_child(bi)
		if is_cur and prev_view != view:
			Uw2Theme.animate_tab_transition(bi, &"TabButton", &"TabButtonActive", 0.14)
		elif was_cur:
			Uw2Theme.animate_tab_transition(bi, &"TabButtonActive", &"TabButton", 0.14)
	prof["box"].add_child(nav); shell.body_vbox.add_child(prof["panel"])

	var split := Uw2WorkbenchShell.make_split(0.38)
	var lp := Uw2WorkbenchShell.make_pane(str(labels[view]), 0.38); var ll := Uw2WorkbenchShell.make_list_scroll()
	var rp := Uw2WorkbenchShell.make_pane("", 0.62); var det := Uw2WorkbenchShell.make_action_box(8)
	var resp: Array = state["bm_resp"]; var shared: Dictionary = state["bm_shared"]

	if state["bm_survey"] != null:
		var sv: Dictionary = state["bm_survey"]
		var nat: Variant = sv.get("nation", null)
		var choices: Array = Uw2NameCatalog.COUNTRIES if nat == null else ex.survey_fleet_kinds(int(nat))
		if nat != null:
			var nhead := HBoxContainer.new(); nhead.add_theme_constant_override("separation", 8)
			nhead.add_child(Uw2WorkbenchShell.make_pill("已选国家：%s" % b.nation_name(int(nat)), "gold"))
			det["box"].add_child(nhead)
		det["box"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x216 if nat == null else 0x217)))
		for i in range(choices.size()):
			var ci := i
			var btn := Uw2WorkbenchShell.make_row_card(false, func() -> void:
				if nat == null: state["bm_survey"] = {"nation": ci}
				else: ex.start_girl_survey(int(nat), ci); resp[view] = b.cap_msg(0x218, [int(girl.get("questDays", 1))]); state["bm_survey"] = null
				refresh.call()
			)
			btn.text = str(choices[i]); ll["list"].add_child(btn)
		var cbtn := Button.new(); cbtn.text = "取消委托"; cbtn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(cbtn)
		cbtn.pressed.connect(func() -> void: state["bm_survey"] = null; refresh.call())
		det["box"].add_child(cbtn)
	elif view == 0:
		var ch := ex.girl_voyage_choices()
		if not ch.has(int(state["bm_disc"])): state["bm_disc"] = int(ch[0]) if not ch.is_empty() else -1
		for id in ch:
			var ce := Uw2ColonyAssets.colony_entry(st, b.gaiden_assets, id)
			var did := id
			var btn := Uw2WorkbenchShell.make_row_card(did == int(state["bm_disc"]), func() -> void: state["bm_disc"] = did; resp[0] = ""; refresh.call())
			Uw2WorkbenchShell.fill_row_card_lr(btn, str(ce["name"]), "已分享" if shared.has(did) else "", Uw2Theme.INK_DARK, Uw2Theme.SUCCESS_GREEN)
			ll["list"].add_child(btn)
		var sel_d := int(state["bm_disc"])
		if sel_d < 0: det["box"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x138)))
		else:
			var dd := ex.discovery_details(sel_d); var drec := st.discovery(sel_d)
			var d_head := HBoxContainer.new(); d_head.add_theme_constant_override("separation", 12)
			var du := str(dd.get("imageUrl", ""))
			if not du.is_empty():
				var dtex := b.art.get_texture(du)
				if dtex != null:
					var df := Uw2Theme.make_framed_image(dtex, Vector2(76, 76), 8, 2, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_CENTERED, 4)
					df["frame"].size_flags_vertical = Control.SIZE_SHRINK_BEGIN
					d_head.add_child(df["frame"])
			var d_meta := VBoxContainer.new(); d_meta.size_flags_horizontal = Control.SIZE_EXPAND_FILL; d_meta.add_theme_constant_override("separation", 6)
			var d_tl := Label.new(); d_tl.text = str(dd.get("title", "")); d_tl.add_theme_font_override("font", Uw2Theme.build_font(true)); d_tl.add_theme_font_size_override("font_size", 16)
			var d_tags := HFlowContainer.new(); d_tags.add_theme_constant_override("h_separation", 6); d_tags.add_theme_constant_override("v_separation", 4)
			if not str(dd.get("category", "")).is_empty(): d_tags.add_child(Uw2WorkbenchShell.make_pill(str(dd["category"])))
			d_tags.add_child(Uw2WorkbenchShell.make_pill(str(dd.get("importance", "")), "gold"))
			d_tags.add_child(Uw2WorkbenchShell.make_pill("本次酒馆内已分享" if shared.has(sel_d) else "未分享", "ok" if shared.has(sel_d) else ""))
			d_meta.add_child(d_tl); d_meta.add_child(d_tags)
			if not str(dd.get("description", "")).is_empty():
				var dl := Label.new(); dl.text = str(dd["description"]); dl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; dl.add_theme_font_size_override("font_size", 13)
				d_meta.add_child(dl)
			d_head.add_child(d_meta); det["box"].add_child(d_head)
			var cb := Button.new(); cb.text = "确认讲述"; cb.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(cb, true)
			cb.pressed.connect(func() -> void:
				st.globals()["discoveryId"] = sel_d
				var lvl := (int(girl.get("flags", 0)) & Uw2Flags.BarmaidFlag["LEVEL_MASK"]) >> Uw2Flags.BarmaidFlag["LEVEL_SHIFT"]
				@warning_ignore("integer_division")
				var v := int(int(drec.get("importance", 0)) / 10) + 1
				var out_l := [b.cap_msg(Uw2MessageId.RARE_GIFT_REACTION)]
				var msg_ids := [0x13A, 0x13B, 0x13C, 0x13D, 0x13E, 0x13F, 0x140, 0x13B]
				if lvl >= 2:
					v = v << 1; out_l.append(b.cap_msg(msg_ids[int(drec.get("flags", 0)) & Uw2Flags.DiscoveryFlag["KIND_MASK"]]))
					st.set_global("dailyFlags", int(st.get_global("dailyFlags", 0)) & ~Uw2Flags.DailyFlag["BARMAID_HEARD"])
				if (int(st.get_global("dailyFlags", 0)) & Uw2Flags.DailyFlag["BARMAID_HEARD"]) == 0:
					girl["affection"] = mini(int(girl.get("affection", 0)) + v, 100)
					st.set_global("dailyFlags", int(st.get_global("dailyFlags", 0)) | Uw2Flags.DailyFlag["BARMAID_HEARD"])
				shared[sel_d] = true; resp[0] = "\n".join(out_l); refresh.call()
			)
			det["box"].add_child(cb)
	elif view == 1:
		var stock := {}
		for id in ex.girl_gift_choices(): stock[id] = int(stock.get(id, 0)) + 1
		var skeys := stock.keys()
		if not skeys.has(int(state["bm_gift"])): state["bm_gift"] = int(skeys[0]) if not skeys.is_empty() else -1
		for id_v in skeys:
			var gid := int(id_v)
			var btn := Uw2WorkbenchShell.make_row_card(gid == int(state["bm_gift"]), func() -> void: state["bm_gift"] = gid; resp[1] = ""; refresh.call())
			Uw2WorkbenchShell.fill_row_card_lr(btn, Uw2TextUtil.clean_text(str(st.get_item(gid).get("name", ""))), "× %d" % int(stock[gid]))
			ll["list"].add_child(btn)
		var sel_g := int(state["bm_gift"])
		if sel_g < 0: det["box"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x14A if (int(girl.get("flags", 0)) & 1) != 0 else 0x14B)))
		else:
			var g_item := st.get_item(sel_g)
			var eff := ex.girl_gift_effect(sel_g)
			var g_head := HBoxContainer.new(); g_head.add_theme_constant_override("separation", 12)
			var gu := b.art.item_url(int(g_item.get("icon", 0)))
			if not gu.is_empty():
				var gtex := b.art.get_texture(gu)
				if gtex != null:
					var gf := Uw2Theme.make_framed_image(gtex, Vector2(68, 68), 8, 2, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_CENTERED, 4)
					gf["frame"].size_flags_vertical = Control.SIZE_SHRINK_BEGIN
					g_head.add_child(gf["frame"])
			var g_meta := VBoxContainer.new(); g_meta.size_flags_horizontal = Control.SIZE_EXPAND_FILL; g_meta.add_theme_constant_override("separation", 4)
			var g_tl := Label.new(); g_tl.text = Uw2TextUtil.clean_text(str(g_item.get("name", ""))); g_tl.add_theme_font_override("font", Uw2Theme.build_font(true)); g_tl.add_theme_font_size_override("font_size", 16)
			var g_sub := Label.new(); g_sub.text = "持有 %d 件 · 赠送消耗 1 件 · 好感 +%d" % [int(stock.get(sel_g, 0)), mini(int(eff["add"]), maxi(0, 100 - int(girl.get("affection", 0))))]
			g_sub.add_theme_font_size_override("font_size", 12); g_sub.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			var gl_t := Label.new(); gl_t.text = "\n".join(ex.item_info_lines(sel_g, 0)); gl_t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; gl_t.add_theme_font_size_override("font_size", 13)
			g_meta.add_child(g_tl); g_meta.add_child(g_sub); g_meta.add_child(gl_t); g_head.add_child(g_meta)
			det["box"].add_child(g_head)
			var gb := Button.new(); gb.text = "确认赠送"; gb.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(gb, true)
			gb.pressed.connect(func() -> void:
				var out := [b.cap_msg(Uw2MessageId.HAPPY_GIFT_REACTION)]
				if int(eff["msg"]) != 0:
					out.append(b.cap_msg(int(eff["msg"])))
					if int(girl.get("affection", 0)) >= 80: out.append(b.cap_msg(Uw2MessageId.BARMAID_RETURN_GIFT))
				girl["affection"] = mini(int(girl.get("affection", 0)) + int(eff["add"]), 100)
				for i in range(Uw2Flags.INV_SLOTS):
					if st.inventory(i) != null and int(st.inventory(i)) == sel_g: st.set_inventory(i, null); break
				resp[1] = "\n".join(out); refresh.call()
			)
			det["box"].add_child(gb)
	elif view == 2:
		if has_q and girl.get("questDays", null) != null and int(girl.get("questDays", 0)) > 0:
			det["box"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x219)))
		elif has_q:
			var rb := Uw2WorkbenchShell.make_row_card(false, func() -> void: resp[2] = ex.build_survey_report_lines(); refresh.call())
			rb.text = "领取调查报告"; ll["list"].add_child(rb)
		elif int(girl.get("affection", 0)) < ex.girl_survey_minimum():
			det["box"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0x215)))
		else:
			var ab2 := Uw2WorkbenchShell.make_row_card(false, func() -> void: state["bm_survey"] = {"nation": null}; refresh.call())
			ab2.text = "委托调查"; ll["list"].add_child(ab2)
	else:
		var bi := Uw2MenuItems.get_menu(Uw2Flags.MenuId["BARMAID_INFO"])
		var b_work := Uw2WorkbenchShell.make_row_card(false, func() -> void:
			var w_res := ex.girl_work_action()
			if bool(w_res.get("ask_survey", false)):
				state["bm_survey"] = {"nation": null}
			else:
				resp[3] = str(w_res.get("text", ""))
			refresh.call()
		)
		b_work.text = str(bi[0]); b_work.disabled = not ex.girl_work_available()
		var b_like := Uw2WorkbenchShell.make_row_card(false, func() -> void:
			var lvl := (int(girl.get("flags", 0)) & Uw2Flags.BarmaidFlag["LEVEL_MASK"]) >> Uw2Flags.BarmaidFlag["LEVEL_SHIFT"]
			if b.rng.random(50) < int(girl.get("affection", 0)):
				resp[3] = b.cap_msg(Uw2MessageId.BARMAID_GIFT_PREFERENCE + lvl)
				girl["affection"] = mini(int(girl.get("affection", 0)) + ((lvl & 0xFE) + 2), 100)
			else: resp[3] = b.cap_msg(Uw2MessageId.BARMAID_AGE_SECRET)
			refresh.call()
		)
		b_like.text = str(bi[1])
		var b_age := Uw2WorkbenchShell.make_row_card(false, func() -> void:
			resp[3] = b.cap_msg(Uw2MessageId.BARMAID_AGE_REVEAL, [int(girl.get("age", 18))]) if int(girl.get("affection", 0)) > 80 else b.cap_msg(Uw2MessageId.BARMAID_AGE_SECRET)
			refresh.call()
		)
		b_age.text = str(bi[2])
		ll["list"].add_child(b_work); ll["list"].add_child(b_like); ll["list"].add_child(b_age)

	if state["bm_survey"] == null:
		var rtxt := str(resp[view]) if not str(resp[view]).is_empty() else (b.cap_msg(0x18E) if view == 3 else "")
		if not rtxt.is_empty(): det["box"].add_child(Uw2WorkbenchShell.make_speech_box(rtxt))
	lp["root"].add_child(ll["scroll"]); rp["root"].add_child(det["panel"])
	split.add_child(lp["root"]); split.add_child(rp["root"]); shell.body_vbox.add_child(split)
