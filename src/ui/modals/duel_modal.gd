class_name Uw2DuelModal
extends Control
## Fullscreen 1:1 Deck Duel UI & flow.

signal duel_finished(health_balance: int)

static func clear_static_caches() -> void:
	pass

var duel: Uw2DuelScene
var art: Uw2ArtRegistry
var shell_ref: Uw2Shell = null
var _bg_tex: TextureRect
var _enemy_card: PanelContainer
var _hero_card: PanelContainer
var _enemy_port: TextureRect
var _hero_port: TextureRect
var _enemy_name: Label
var _hero_name: Label
var _enemy_hp_lbl: Label
var _hero_hp_lbl: Label
var _enemy_wep_lbl: Label
var _enemy_arm_lbl: Label
var _hero_wep_lbl: Label
var _hero_arm_lbl: Label
var _enemy_hp_fill: Control
var _hero_hp_fill: Control
var _round_lbl: Label
var _tug_enemy_fill: Control
var _tug_hero_fill: Control

var _stage_enemy_lunge: Control
var _stage_enemy_shake: Control
var _stage_hero_lunge: Control
var _stage_hero_shake: Control
var _stage_enemy_port: TextureRect
var _stage_hero_port: TextureRect
var _stage_enemy_move: PanelContainer
var _stage_enemy_move_lbl: Label
var _stage_hero_move: PanelContainer
var _stage_hero_move_lbl: Label
var _clash_badge: PanelContainer
var _clash_ico: Uw2VectorIcon
var _clash_lbl: Label

var _bot_bar: PanelContainer
var _phase_badge: PanelContainer
var _phase_ico: Uw2VectorIcon
var _phase_lbl: Label
var _move_btns: Array[Button] = []
var _move_selected: int = 0
var _awaiting_move: bool = false
var _picked_move: int = -1
var _last_hit_seq: int = 0
var _last_badge_seq: int = 0
var _bars_initialized: bool = false
var _hp_tw: Tween
var _lunge_tw: Tween
var _enemy_shake_tw: Tween
var _hero_shake_tw: Tween

func setup(p_duel: Uw2DuelScene, p_art: Uw2ArtRegistry, p_shell: Uw2Shell = null) -> void:
	duel = p_duel
	art = p_art
	shell_ref = p_shell

func _ready() -> void:
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	var parent_top := 0.0
	var anc: Node = get_parent()
	while anc is Control:
		parent_top += (anc as Control).offset_top
		anc = anc.get_parent()
	offset_top = maxf(0.0, Uw2Shell.TOPBAR_H - parent_top)
	mouse_filter = Control.MOUSE_FILTER_STOP
	z_index = 45
	_build_ui()
	_sync_view()

func _build_ui() -> void:
	var bg_base := ColorRect.new()
	bg_base.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	bg_base.color = Uw2Theme.NAVY_DEEP
	add_child(bg_base)

	_bg_tex = TextureRect.new()
	_bg_tex.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	_bg_tex.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	_bg_tex.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
	_bg_tex.texture = _resolve_bg_texture()
	add_child(_bg_tex)

	var top_grad := Gradient.new()
	top_grad.colors = PackedColorArray([Color(0.03, 0.05, 0.09, 0.62), Color(0.03, 0.05, 0.09, 0.0)])
	var top_gt := GradientTexture2D.new()
	top_gt.gradient = top_grad; top_gt.fill_from = Vector2(0.5, 0.0); top_gt.fill_to = Vector2(0.5, 1.0); top_gt.width = 4; top_gt.height = 160
	var top_vig := TextureRect.new()
	top_vig.set_anchors_and_offsets_preset(Control.PRESET_TOP_WIDE)
	top_vig.custom_minimum_size = Vector2(0, 160)
	top_vig.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	top_vig.texture = top_gt
	top_vig.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(top_vig)

	var bot_grad := Gradient.new()
	bot_grad.colors = PackedColorArray([Color(0.03, 0.05, 0.09, 0.0), Color(0.03, 0.05, 0.09, 0.64)])
	var bot_gt := GradientTexture2D.new()
	bot_gt.gradient = bot_grad; bot_gt.fill_from = Vector2(0.5, 0.0); bot_gt.fill_to = Vector2(0.5, 1.0); bot_gt.width = 4; bot_gt.height = 140
	var bot_vig := TextureRect.new()
	bot_vig.set_anchors_and_offsets_preset(Control.PRESET_BOTTOM_WIDE)
	bot_vig.custom_minimum_size = Vector2(0, 140)
	bot_vig.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	bot_vig.texture = bot_gt
	bot_vig.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(bot_vig)

	var duel_vp := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
	var duel_safe := Uw2Theme.get_safe_area_insets(get_viewport() if is_inside_tree() else null)
	var duel_compact := Uw2Theme.is_mobile_os() or duel_vp.y <= 500.0
	var root := MarginContainer.new()
	root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	root.add_theme_constant_override("margin_left", int(roundf((12.0 if duel_compact else 20.0) + float(duel_safe["left"]))))
	root.add_theme_constant_override("margin_right", int(roundf((12.0 if duel_compact else 20.0) + float(duel_safe["right"]))))
	root.add_theme_constant_override("margin_top", 6 if duel_compact else 12)
	root.add_theme_constant_override("margin_bottom", int(roundf((8.0 if duel_compact else 18.0) + float(duel_safe["bottom"]))))
	add_child(root)

	var col := VBoxContainer.new()
	col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	col.size_flags_vertical = Control.SIZE_EXPAND_FILL
	root.add_child(col)

	# Top Bar: Enemy Card | Crest | Hero Card
	var top_row := HBoxContainer.new()
	top_row.add_theme_constant_override("separation", 12)
	col.add_child(top_row)

	var e_built := _build_top_fighter_card(true)
	_enemy_card = e_built["card"]
	_enemy_port = e_built["port"]
	_enemy_name = e_built["name"]
	_enemy_hp_lbl = e_built["hp"]
	_enemy_wep_lbl = e_built["wep"]
	_enemy_arm_lbl = e_built["arm"]
	_enemy_hp_fill = e_built["fill"]
	var e_holder := Control.new()
	e_holder.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	e_holder.custom_minimum_size = Vector2(0, 74 if duel_compact else 92)
	e_holder.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_enemy_card.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	e_holder.add_child(_enemy_card)
	top_row.add_child(e_holder)

	var crest := PanelContainer.new()
	crest.theme_type_variation = &"DuelCardRound"
	crest.custom_minimum_size = Vector2(154, 0)
	var c_vb := VBoxContainer.new()
	c_vb.alignment = BoxContainer.ALIGNMENT_CENTER
	c_vb.add_theme_constant_override("separation", 6)
	crest.add_child(c_vb)
	var ch_row := HBoxContainer.new()
	ch_row.alignment = BoxContainer.ALIGNMENT_CENTER
	ch_row.add_theme_constant_override("separation", 6)
	ch_row.add_child(Uw2VectorIcon.new("crossed_swords", Vector2(15, 15), Uw2Theme.SECTION_GOLD))
	_round_lbl = Label.new()
	_round_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_round_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	_round_lbl.add_theme_font_size_override("font_size", 14)
	_round_lbl.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD)
	ch_row.add_child(_round_lbl)
	c_vb.add_child(ch_row)

	var tug_built := _make_pill_bar_track(128.0, &"DuelTugTrack")
	c_vb.add_child(tug_built["track"])
	var tug_inner: Control = tug_built["mask"]
	_tug_enemy_fill = _make_bar_fill(Uw2Theme.DANGER, Uw2Theme.DANGER_LIGHT, false)
	_tug_enemy_fill.anchor_left = 0.0; _tug_enemy_fill.anchor_right = 0.5; _tug_enemy_fill.anchor_top = 0.0; _tug_enemy_fill.anchor_bottom = 1.0
	_tug_hero_fill = _make_bar_fill(Uw2Theme.SUCCESS_BRIGHT, Uw2Theme.SUCCESS_GREEN, false)
	_tug_hero_fill.anchor_left = 0.5; _tug_hero_fill.anchor_right = 1.0; _tug_hero_fill.anchor_top = 0.0; _tug_hero_fill.anchor_bottom = 1.0
	var mid_mark := ColorRect.new(); mid_mark.color = Uw2Theme.TEXT_CREAM
	mid_mark.anchor_left = 0.5; mid_mark.anchor_right = 0.5; mid_mark.anchor_top = 0.0; mid_mark.anchor_bottom = 1.0
	mid_mark.offset_left = -1.0; mid_mark.offset_right = 1.0
	tug_inner.add_child(_tug_enemy_fill); tug_inner.add_child(_tug_hero_fill); tug_inner.add_child(mid_mark)
	top_row.add_child(crest)

	var h_built := _build_top_fighter_card(false)
	_hero_card = h_built["card"]
	_hero_port = h_built["port"]
	_hero_name = h_built["name"]
	_hero_hp_lbl = h_built["hp"]
	_hero_wep_lbl = h_built["wep"]
	_hero_arm_lbl = h_built["arm"]
	_hero_hp_fill = h_built["fill"]
	var h_holder := Control.new()
	h_holder.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	h_holder.custom_minimum_size = Vector2(0, 74 if duel_compact else 92)
	h_holder.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hero_card.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	h_holder.add_child(_hero_card)
	top_row.add_child(h_holder)

	# Center Duel Stage
	var center_wrap := CenterContainer.new()
	center_wrap.size_flags_vertical = Control.SIZE_EXPAND_FILL
	col.add_child(center_wrap)

	var stage_row := HBoxContainer.new()
	stage_row.add_theme_constant_override("separation", 32)
	stage_row.alignment = BoxContainer.ALIGNMENT_CENTER
	center_wrap.add_child(stage_row)

	var se_built := _build_stage_fighter(true)
	_stage_enemy_lunge = se_built["lunge"]
	_stage_enemy_shake = se_built["shake"]
	_stage_enemy_port = se_built["port"]
	_stage_enemy_move = se_built["pill"]
	_stage_enemy_move_lbl = se_built["pill_lbl"]
	stage_row.add_child(se_built["root"])

	_clash_badge = PanelContainer.new()
	_clash_badge.theme_type_variation = &"DuelClashIdle"
	var clash_row := HBoxContainer.new()
	clash_row.alignment = BoxContainer.ALIGNMENT_CENTER
	clash_row.add_theme_constant_override("separation", 8)
	_clash_ico = Uw2VectorIcon.new("crossed_swords", Vector2(18, 18), Uw2Theme.PARCHMENT_PANEL)
	_clash_lbl = Label.new()
	_clash_lbl.text = "VS"
	_clash_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	_clash_lbl.add_theme_font_size_override("font_size", 24)
	_clash_lbl.add_theme_color_override("font_color", Uw2Theme.PARCHMENT_PANEL)
	clash_row.add_child(_clash_ico)
	clash_row.add_child(_clash_lbl)
	_clash_badge.add_child(clash_row)
	var clash_c := CenterContainer.new()
	clash_c.custom_minimum_size = Vector2(150, 72)
	clash_c.add_child(_clash_badge)
	stage_row.add_child(clash_c)

	var sh_built := _build_stage_fighter(false)
	_stage_hero_lunge = sh_built["lunge"]
	_stage_hero_shake = sh_built["shake"]
	_stage_hero_port = sh_built["port"]
	_stage_hero_move = sh_built["pill"]
	_stage_hero_move_lbl = sh_built["pill_lbl"]
	stage_row.add_child(sh_built["root"])

	# Bottom Move Bar (reserve fixed height so center portraits never jump between turns)
	var bot_center := CenterContainer.new()
	bot_center.custom_minimum_size = Vector2(0, 48 if duel_compact else 62)
	col.add_child(bot_center)
	_bot_bar = PanelContainer.new()
	_bot_bar.theme_type_variation = &"DuelCardFooter"
	_bot_bar.visible = false
	bot_center.add_child(_bot_bar)

	var b_hb := HBoxContainer.new()
	b_hb.add_theme_constant_override("separation", 10)
	_bot_bar.add_child(b_hb)

	_phase_badge = PanelContainer.new()
	_phase_badge.theme_type_variation = &"DuelPhaseAtk"
	var ph_row := HBoxContainer.new(); ph_row.alignment = BoxContainer.ALIGNMENT_CENTER; ph_row.add_theme_constant_override("separation", 5)
	_phase_ico = Uw2VectorIcon.new("sword", Vector2(13, 13), Color.WHITE)
	_phase_lbl = Label.new(); _phase_lbl.text = "进攻"
	_phase_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	_phase_lbl.add_theme_font_size_override("font_size", 13)
	_phase_lbl.add_theme_color_override("font_color", Color.WHITE)
	ph_row.add_child(_phase_ico); ph_row.add_child(_phase_lbl)
	_phase_badge.add_child(ph_row)
	b_hb.add_child(_phase_badge)

	_move_btns.clear()
	for i in range(3):
		var m_slot := Control.new()
		m_slot.custom_minimum_size = Vector2(126, 36)
		m_slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var btn := Button.new()
		btn.text = ""
		btn.focus_mode = Control.FOCUS_NONE
		btn.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		var ci := i
		btn.pressed.connect(func(): _submit_move(ci))
		btn.mouse_entered.connect(func():
			if _awaiting_move and _move_selected != ci:
				_move_selected = ci
				_sync_move_buttons(duel.side() == 0)
		)
		var row := HBoxContainer.new()
		row.set_anchors_preset(Control.PRESET_FULL_RECT)
		row.offset_left = 10; row.offset_right = -10
		row.add_theme_constant_override("separation", 7)
		row.alignment = BoxContainer.ALIGNMENT_CENTER
		row.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var cap_pc := PanelContainer.new()
		cap_pc.custom_minimum_size = Vector2(20, 20)
		cap_pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
		cap_pc.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var cap_lbl := Label.new()
		cap_lbl.text = str(i + 1)
		cap_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		cap_lbl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		cap_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
		cap_lbl.add_theme_font_size_override("font_size", 11)
		cap_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		cap_pc.add_child(cap_lbl)
		var nm_lbl := Label.new()
		nm_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
		nm_lbl.add_theme_font_size_override("font_size", 14)
		nm_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		nm_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var star_lbl := Label.new()
		star_lbl.text = "★"
		star_lbl.visible = false
		star_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
		star_lbl.add_theme_font_size_override("font_size", 12)
		star_lbl.add_theme_color_override("font_color", Uw2Theme.DIALOG_SPEAKER)
		star_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		row.add_child(cap_pc); row.add_child(nm_lbl); row.add_child(star_lbl)
		btn.add_child(row)
		btn.set_meta("cap_pc", cap_pc)
		btn.set_meta("cap_lbl", cap_lbl)
		btn.set_meta("nm_lbl", nm_lbl)
		btn.set_meta("star_lbl", star_lbl)
		m_slot.add_child(btn)
		b_hb.add_child(m_slot)
		_move_btns.append(btn)

static func _make_pill_bar_track(min_w: float, track_var: StringName) -> Dictionary:
	var track := PanelContainer.new()
	track.custom_minimum_size = Vector2(min_w, 10)
	track.theme_type_variation = track_var
	var mask := Panel.new()
	mask.custom_minimum_size = Vector2(maxf(0.0, min_w - 2.0), 8)
	mask.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	mask.size_flags_vertical = Control.SIZE_EXPAND_FILL
	mask.clip_children = CanvasItem.CLIP_CHILDREN_ONLY
	mask.mouse_filter = Control.MOUSE_FILTER_IGNORE
	mask.theme_type_variation = &"DuelBarMask"
	track.add_child(mask)
	return {"track": track, "mask": mask}

static func _make_bar_fill(left_col: Color, right_col: Color, rounded_ends: bool = true, fill_var: StringName = &"") -> Control:
	if rounded_ends:
		var pill := Panel.new()
		pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
		pill.theme_type_variation = fill_var
		return pill
	var g := Gradient.new()
	g.colors = PackedColorArray([left_col, right_col])
	var gt := GradientTexture2D.new()
	gt.gradient = g
	gt.width = 64
	gt.height = 4
	gt.fill_from = Vector2(0.0, 0.5)
	gt.fill_to = Vector2(1.0, 0.5)
	var tr := TextureRect.new()
	tr.texture = gt
	tr.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	tr.stretch_mode = TextureRect.STRETCH_SCALE
	tr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return tr

func _build_top_fighter_card(is_enemy: bool) -> Dictionary:
	var card := PanelContainer.new()
	card.theme_type_variation = &"DuelCard"
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 12)
	card.add_child(hb)

	var pf_d := Uw2Theme.make_framed_image(null, Vector2(52, 64), 6, 2, Uw2Theme.GOLD_MID)
	var port_fr: PanelContainer = pf_d["frame"]
	var port: TextureRect = pf_d["img"]

	var info := VBoxContainer.new()
	info.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	info.add_theme_constant_override("separation", 4)

	var head := HBoxContainer.new()
	var nm := Label.new(); nm.add_theme_font_override("font", Uw2Theme.build_font(true)); nm.add_theme_font_size_override("font_size", 16); nm.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var hp := Label.new(); hp.add_theme_font_override("font", Uw2Theme.build_font(true)); hp.add_theme_font_size_override("font_size", 20); hp.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var sp := Control.new(); sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	if is_enemy:
		head.add_child(nm); head.add_child(sp); head.add_child(hp)
	else:
		head.add_child(hp); head.add_child(sp); head.add_child(nm)
	info.add_child(head)

	var eq_row := HBoxContainer.new()
	eq_row.add_theme_constant_override("separation", 10)
	if not is_enemy:
		eq_row.alignment = BoxContainer.ALIGNMENT_END
	var wep := Label.new(); wep.add_theme_font_size_override("font_size", 12); wep.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var arm := Label.new(); arm.add_theme_font_size_override("font_size", 12); arm.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var w_row := HBoxContainer.new(); w_row.add_theme_constant_override("separation", 4)
	w_row.add_child(Uw2VectorIcon.new("sword", Vector2(12, 12), Uw2Theme.INK_MUTED))
	w_row.add_child(wep)
	var a_row := HBoxContainer.new(); a_row.add_theme_constant_override("separation", 4)
	a_row.add_child(Uw2VectorIcon.new("shield", Vector2(12, 12), Uw2Theme.INK_MUTED))
	a_row.add_child(arm)
	eq_row.add_child(w_row); eq_row.add_child(a_row)
	info.add_child(eq_row)

	var tr_built := _make_pill_bar_track(0.0, &"DuelBarTrack")
	var inner: Control = tr_built["mask"]
	var fill := _make_bar_fill(Uw2Theme.NOTICE_DANGER_TITLE, Uw2Theme.DANGER_LIGHT, true, &"DuelBarFillEnemy") if is_enemy else _make_bar_fill(Uw2Theme.SUCCESS_BRIGHT, Uw2Theme.SUCCESS_GREEN, true, &"DuelBarFillHero")
	fill.anchor_left = 0.0
	fill.anchor_right = 1.0
	fill.anchor_top = 0.0
	fill.anchor_bottom = 1.0
	inner.add_child(fill)
	info.add_child(tr_built["track"])

	if is_enemy:
		hb.add_child(port_fr); hb.add_child(info)
	else:
		hb.add_child(info); hb.add_child(port_fr)

	return {"card": card, "port": port, "name": nm, "hp": hp, "wep": wep, "arm": arm, "fill": fill}

func _build_stage_fighter(is_enemy: bool) -> Dictionary:
	var dvp := get_viewport_rect().size if is_inside_tree() else Vector2(1280.0, 720.0)
	var dc := Uw2Theme.is_mobile_os() or dvp.y <= 500.0
	var sw := 136.0 if dc else 172.0
	var sh := 156.0 if dc else 200.0
	var slot := Control.new()
	slot.custom_minimum_size = Vector2(sw, sh + (12.0 if dc else 14.0))
	slot.mouse_filter = Control.MOUSE_FILTER_IGNORE

	var lunge := Control.new()
	lunge.position = Vector2.ZERO
	lunge.custom_minimum_size = Vector2(sw, sh)
	lunge.size = Vector2(sw, sh)
	lunge.mouse_filter = Control.MOUSE_FILTER_IGNORE
	slot.add_child(lunge)

	var shake := Control.new()
	shake.position = Vector2.ZERO
	shake.custom_minimum_size = Vector2(sw, sh)
	shake.size = Vector2(sw, sh)
	shake.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lunge.add_child(shake)

	var box := PanelContainer.new()
	box.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	box.theme_type_variation = &"DuelStageEnemy" if is_enemy else &"DuelStageHero"
	var p_d := Uw2Theme.make_framed_image(null, Vector2(112, 136) if dc else Vector2(144, 176), 10, 0, Color(0, 0, 0, 0), Uw2Theme.NAVY_PANEL)
	var port: TextureRect = p_d["img"]
	box.add_child(p_d["frame"])
	shake.add_child(box)

	var pill := PanelContainer.new()
	pill.visible = false
	pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
	pill.set_anchors_preset(Control.PRESET_CENTER_BOTTOM)
	pill.grow_horizontal = Control.GROW_DIRECTION_BOTH
	pill.offset_top = -14.0
	pill.offset_bottom = 14.0
	var pill_lbl := Label.new()
	pill_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	pill_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	pill_lbl.add_theme_font_size_override("font_size", 13)
	pill_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
	pill.add_child(pill_lbl)
	shake.add_child(pill)
	return {"lunge": lunge, "shake": shake, "root": slot, "port": port, "pill": pill, "pill_lbl": pill_lbl}

func _resolve_bg_texture() -> Texture2D:
	if art == null:
		return null
	var mode := duel.duel_bg_mode()
	if mode == "cliff":
		var t := art.get_texture(art.background_url("ending_cliff"))
		if t != null: return t
	elif mode == "port":
		var gu := art.graph_url("GRAPH.DAT", 0x18)
		if not gu.is_empty():
			var pt := art.get_texture(gu)
			if pt != null: return pt
	var du_bg := art.background_url("duel_bg")
	if not du_bg.is_empty():
		var dt := art.get_texture(du_bg)
		if dt != null: return dt
	return art.get_texture("res://assets/art/backgrounds/duel_sea.png")

func _full_name(p: Dictionary) -> String:
	var g := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
	var f := Uw2TextUtil.clean_text(str(p.get("familyName", "")))
	return "%s·%s" % [g, f] if f != "" else g

func _item_label(id: int) -> String:
	if id == Uw2Flags.EMPTY_SLOT or id < 0:
		return "无"
	return Uw2TextUtil.clean_text(str(duel.st.get_item(id).get("name", "无")))

func _sync_view() -> void:
	if duel == null:
		return
	var pf := duel.player_fighter()
	var ef := duel.enemy_fighter()
	var hp_p: Dictionary = pf.get("person", {})
	var ep_p: Dictionary = ef.get("person", {})
	var p_id := int(pf.get("person_id", -1))
	var e_id := int(ef.get("person_id", -1))
	var is_gd := duel.st.is_gaiden

	_enemy_name.text = _full_name(ep_p)
	_hero_name.text = _full_name(hp_p)
	var v := duel.health_balance
	var e_hp := (200 - v) if duel.initiator == 0 else v
	var h_hp := v if duel.initiator == 0 else (200 - v)
	_enemy_hp_lbl.text = str(e_hp)
	_hero_hp_lbl.text = str(h_hp)

	var eeq: Dictionary = ef.get("equipment", {})
	var peq: Dictionary = pf.get("equipment", {})
	_enemy_wep_lbl.text = _item_label(int(eeq.get("weapon", Uw2Flags.EMPTY_SLOT)))
	_enemy_arm_lbl.text = _item_label(int(eeq.get("armor", Uw2Flags.EMPTY_SLOT)))
	_hero_wep_lbl.text = _item_label(int(peq.get("weapon", Uw2Flags.EMPTY_SLOT)))
	_hero_arm_lbl.text = _item_label(int(peq.get("armor", Uw2Flags.EMPTY_SLOT)))

	var e_pct := clampf(float(e_hp) / 200.0, 0.0, 1.0)
	var h_pct := clampf(float(h_hp) / 200.0, 0.0, 1.0)
	_enemy_hp_fill.anchor_left = 0.0
	_hero_hp_fill.anchor_right = 1.0
	_tug_enemy_fill.anchor_left = 0.0
	_tug_hero_fill.anchor_right = 1.0
	if not _bars_initialized or not is_inside_tree():
		_bars_initialized = true
		_enemy_hp_fill.anchor_right = e_pct
		_hero_hp_fill.anchor_left = 1.0 - h_pct
		_tug_enemy_fill.anchor_right = e_pct
		_tug_hero_fill.anchor_left = 1.0 - h_pct
	else:
		if _hp_tw != null and _hp_tw.is_valid():
			_hp_tw.kill()
		_hp_tw = create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
		_hp_tw.tween_property(_enemy_hp_fill, "anchor_right", e_pct, 0.24)
		_hp_tw.tween_property(_hero_hp_fill, "anchor_left", 1.0 - h_pct, 0.24)
		_hp_tw.tween_property(_tug_enemy_fill, "anchor_right", e_pct, 0.24)
		_hp_tw.tween_property(_tug_hero_fill, "anchor_left", 1.0 - h_pct, 0.24)

	_round_lbl.text = "第 %d 回合" % clampi(duel.round_num, 1, 10)

	if art != null:
		var etex := art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(ep_p), is_gd, e_id)
		if etex == null and ep_p.has("portrait"):
			var ep_pid := int(ep_p["portrait"]) & int(Uw2Flags.Portrait["ID_MASK"])
			if ep_pid >= 128:
				etex = art.get_texture(art.gaiden_portrait_url(ep_pid))
		var htex := art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(hp_p), is_gd, p_id)
		_enemy_port.texture = etex; _stage_enemy_port.texture = etex
		_hero_port.texture = htex; _stage_hero_port.texture = htex

	var show_moves := duel.phase == "clash" or duel.phase == "result"
	var e_atk := duel.side() == 1
	var h_atk := duel.side() == 0
	_stage_enemy_move.visible = show_moves
	_stage_hero_move.visible = show_moves
	if show_moves:
		_style_move_pill(_stage_enemy_move, _stage_enemy_move_lbl, e_atk, int(ef.get("move", 0)))
		_style_move_pill(_stage_hero_move, _stage_hero_move_lbl, h_atk, int(pf.get("move", 0)))

	var ev := duel.last_event
	var ev_seq := int(ev.get("seq", 0))
	var ev_kind := str(ev.get("kind", ""))
	var ev_target := int(ev.get("targetSide", -1))
	if not ev.is_empty() and show_moves:
		var dmg := int(ev.get("dmg", 0))
		_clash_ico.visible = false
		_clash_lbl.add_theme_font_size_override("font_size", 28)
		if ev_kind == "hit":
			_clash_lbl.text = "-%d" % dmg
			_clash_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_CREAM)
			_clash_badge.theme_type_variation = &"DuelClashHit"
		elif ev_kind == "block":
			_clash_lbl.text = "格挡"
			_clash_lbl.add_theme_color_override("font_color", Uw2Theme.INFO_LIGHT)
			_clash_badge.theme_type_variation = &"DuelClashBlock"
		elif ev_kind == "ko":
			_clash_lbl.text = "-%d" % dmg
			_clash_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_SOFT)
			_clash_badge.theme_type_variation = &"DuelClashKo"
		elif ev_kind == "draw":
			_clash_lbl.text = "平局"
			_clash_lbl.add_theme_color_override("font_color", Uw2Theme.INFO_LIGHT)
			_clash_badge.theme_type_variation = &"DuelClashBlock"
		if ev_seq != _last_badge_seq and is_inside_tree():
			_last_badge_seq = ev_seq
			_clash_badge.pivot_offset = _clash_badge.size * 0.5
			_clash_badge.scale = Vector2(0.84, 0.84)
			var btw := create_tween().set_trans(Tween.TRANS_BACK).set_ease(Tween.EASE_OUT)
			btw.tween_property(_clash_badge, "scale", Vector2.ONE, 0.16)
	else:
		_clash_ico.visible = true
		_clash_lbl.text = "VS"
		_clash_lbl.add_theme_font_size_override("font_size", 22)
		_clash_lbl.add_theme_color_override("font_color", Uw2Theme.PARCHMENT_PANEL)
		_clash_badge.theme_type_variation = &"DuelClashIdle"

	# lunge pose during clash (translateX(±18px) scale(1.03))
	_sync_stage_lunge(duel.phase == "clash" and e_atk, duel.phase == "clash" and h_atk)

	# hit shake (uw2-duel-shake 0.34s ease-out) once per hit seq on BOTH top card & stage box
	if not ev.is_empty() and show_moves and ev_kind == "hit" and ev_seq != _last_hit_seq:
		_last_hit_seq = ev_seq
		if ev_target == 0:
			_play_hit_shake(true)
		elif ev_target == 1:
			_play_hit_shake(false)

func _sync_stage_lunge(enemy_lunge: bool, hero_lunge: bool) -> void:
	if not is_inside_tree():
		return
	_stage_enemy_lunge.pivot_offset = _stage_enemy_lunge.size * 0.5
	_stage_hero_lunge.pivot_offset = _stage_hero_lunge.size * 0.5
	if _lunge_tw != null and _lunge_tw.is_valid():
		_lunge_tw.kill()
	_lunge_tw = create_tween().set_parallel(true).set_trans(Tween.TRANS_CUBIC).set_ease(Tween.EASE_OUT)
	_lunge_tw.tween_property(_stage_enemy_lunge, "position:x", 18.0 if enemy_lunge else 0.0, 0.16)
	_lunge_tw.tween_property(_stage_enemy_lunge, "scale", Vector2(1.03, 1.03) if enemy_lunge else Vector2.ONE, 0.16)
	_lunge_tw.tween_property(_stage_hero_lunge, "position:x", -18.0 if hero_lunge else 0.0, 0.16)
	_lunge_tw.tween_property(_stage_hero_lunge, "scale", Vector2(1.03, 1.03) if hero_lunge else Vector2.ONE, 0.16)

func _play_hit_shake(hit_enemy: bool) -> void:
	if not is_inside_tree():
		return
	var def_box := _stage_enemy_shake if hit_enemy else _stage_hero_shake
	var def_card := _enemy_card if hit_enemy else _hero_card
	var old_tw := _enemy_shake_tw if hit_enemy else _hero_shake_tw
	if old_tw != null and old_tw.is_valid():
		old_tw.kill()
	# Match CSS @keyframes uw2-duel-shake (0.34s ease-out): 0 -> -6px (+brightness 1.12) -> +6px -> -4px -> 0
	var tw := create_tween().set_trans(Tween.TRANS_SINE).set_ease(Tween.EASE_OUT)
	if hit_enemy:
		_enemy_shake_tw = tw
	else:
		_hero_shake_tw = tw
	var bright := Color(1.22, 1.16, 1.10, 1.0)
	var mid_b := Color(1.08, 1.04, 1.01, 1.0)
	tw.set_parallel(true)
	tw.tween_property(def_box, "position:x", -6.0, 0.068)
	tw.tween_property(def_box, "modulate", bright, 0.068)
	tw.tween_property(def_card, "offset_left", -6.0, 0.068)
	tw.tween_property(def_card, "offset_right", -6.0, 0.068)
	tw.tween_property(def_card, "modulate", bright, 0.068)
	tw.chain().set_parallel(true)
	tw.tween_property(def_box, "position:x", 6.0, 0.085)
	tw.tween_property(def_box, "modulate", mid_b, 0.085)
	tw.tween_property(def_card, "offset_left", 6.0, 0.085)
	tw.tween_property(def_card, "offset_right", 6.0, 0.085)
	tw.tween_property(def_card, "modulate", mid_b, 0.085)
	tw.chain().set_parallel(true)
	tw.tween_property(def_box, "position:x", -4.0, 0.085)
	tw.tween_property(def_box, "modulate", Color.WHITE, 0.085)
	tw.tween_property(def_card, "offset_left", -4.0, 0.085)
	tw.tween_property(def_card, "offset_right", -4.0, 0.085)
	tw.tween_property(def_card, "modulate", Color.WHITE, 0.085)
	tw.chain().set_parallel(true)
	tw.tween_property(def_box, "position:x", 0.0, 0.102)
	tw.tween_property(def_card, "offset_left", 0.0, 0.102)
	tw.tween_property(def_card, "offset_right", 0.0, 0.102)

func _style_move_pill(pill: PanelContainer, lbl: Label, is_atk: bool, mv: int) -> void:
	pill.theme_type_variation = &"DuelMovePillAtk" if is_atk else &"DuelMovePillDef"
	lbl.text = str(Uw2DuelScene.ATTACK_LABELS[mv & 3] if is_atk else Uw2DuelScene.DEFEND_LABELS[mv & 3])

func _sync_move_buttons(is_attack: bool) -> void:
	var labels := Uw2DuelScene.ATTACK_LABELS if is_attack else Uw2DuelScene.DEFEND_LABELS
	_phase_badge.theme_type_variation = &"DuelPhaseAtk" if is_attack else &"DuelPhaseDef"
	_phase_ico.kind = "sword" if is_attack else "shield"
	_phase_ico.queue_redraw()
	_phase_lbl.text = "进攻" if is_attack else "防守"
	var wk := duel.weapon_kind(0)
	for i in range(3):
		var btn := _move_btns[i]
		var is_sel := i == _move_selected
		btn.set_meta("uw2_no_hover_fx", true)
		btn.theme_type_variation = &"DuelMoveBtnActive" if is_sel else &"DuelMoveBtn"
		Uw2Theme.animate_hover_lift(btn, -1.5 if is_sel else 0.0, 0.10)
		var cap_pc: PanelContainer = btn.get_meta("cap_pc")
		var cap_lbl: Label = btn.get_meta("cap_lbl")
		var nm_lbl: Label = btn.get_meta("nm_lbl")
		var star_lbl: Label = btn.get_meta("star_lbl")
		cap_pc.theme_type_variation = &"DuelMoveCapActive" if is_sel else &"DuelMoveCap"
		cap_lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_SOFT if is_sel else Uw2Theme.INFO_NAVY)
		nm_lbl.text = str(labels[i])
		star_lbl.visible = is_attack and wk > 0 and wk == i + 1

func _submit_move(idx: int) -> void:
	if not _awaiting_move:
		return
	_picked_move = idx
	_awaiting_move = false

func _input(event: InputEvent) -> void:
	if not _awaiting_move or not (event is InputEventKey):
		return
	if not Uw2WorkbenchShell._modal_stack.is_empty():
		return
	var kev := event as InputEventKey
	if not kev.pressed or kev.echo:
		return
	if kev.keycode == KEY_LEFT or kev.keycode == KEY_A:
		_move_selected = (_move_selected + 2) % 3
		_sync_move_buttons(duel.side() == 0)
		get_viewport().set_input_as_handled()
	elif kev.keycode == KEY_RIGHT or kev.keycode == KEY_D:
		_move_selected = (_move_selected + 1) % 3
		_sync_move_buttons(duel.side() == 0)
		get_viewport().set_input_as_handled()
	elif kev.keycode == KEY_1 or kev.keycode == KEY_KP_1:
		_submit_move(0); get_viewport().set_input_as_handled()
	elif kev.keycode == KEY_2 or kev.keycode == KEY_KP_2:
		_submit_move(1); get_viewport().set_input_as_handled()
	elif kev.keycode == KEY_3 or kev.keycode == KEY_KP_3:
		_submit_move(2); get_viewport().set_input_as_handled()
	elif kev.keycode in [KEY_ENTER, KEY_KP_ENTER, KEY_SPACE]:
		_submit_move(_move_selected); get_viewport().set_input_as_handled()

func _wait_ticks(ticks: int) -> void:
	if ticks <= 0 or not is_inside_tree():
		return
	var rem := maxf(0.05, float(ticks) * 0.055)
	while rem > 0.0 and is_inside_tree():
		await get_tree().process_frame
		var sp := shell_ref.speed if shell_ref != null else 1
		if sp > 0:
			rem -= minf(get_process_delta_time(), 0.05) * float(sp)

func run_duel_loop(interactive: bool = true) -> int:
	duel.active = true
	duel.equip()
	duel.pos()
	duel.phase = "enter"
	_sync_view()
	await _wait_ticks(4)

	var turn := 0
	while turn < 20:
		duel.attacking_index = turn % 2
		@warning_ignore("integer_division")
		duel.round_num = int(turn / 2) + 1
		var is_atk := duel.side() == 0
		duel.phase = "attack" if is_atk else "defend"
		_sync_view()
		duel.cpu_move()

		var p_mv := 0
		if interactive:
			_move_selected = 0
			_picked_move = -1
			_awaiting_move = true
			_bot_bar.visible = true
			_sync_move_buttons(is_atk)
			while _awaiting_move:
				await get_tree().process_frame
			_bot_bar.visible = false
			p_mv = clampi(_picked_move, 0, 2)
		duel.choose_move(duel.player_fighter(), p_mv)

		duel.phase = "clash"
		var dmg := duel.calc_damage()
		duel.record_clash_event(dmg)
		if duel.audio != null:
			duel.audio.play_sfx(0x0bd6 if dmg > 0 else 0x0bc0)
		_sync_view()
		await _wait_ticks(10)

		var finished := duel.apply_damage(dmg)
		_sync_view()
		if finished:
			await _wait_ticks(18)
			break
		if dmg > 0:
			await _wait_ticks(8)
		turn += 1

	if turn >= 20:
		duel.record_draw_event()
		_sync_view()
		await _wait_ticks(12)

	duel.active = false
	duel_finished.emit(duel.health_balance)
	return duel.health_balance
