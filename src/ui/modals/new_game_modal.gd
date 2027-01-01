class_name Uw2NewGameModal
extends RefCounted
## New Game Hero Selection Modal.

const HERO_ORIGINS := [
	{ "origin": "葡萄牙 · 里斯本", "diff": "难度 ★★☆", "role": "探险贵族" },
	{ "origin": "西班牙 · 塞维利亚", "diff": "难度 ★★★", "role": "复仇女海盗" },
	{ "origin": "英格兰 · 伦敦", "diff": "难度 ★★★", "role": "私掠舰长" },
	{ "origin": "荷兰 · 阿姆斯特丹", "diff": "难度 ★★☆", "role": "制图学者" },
	{ "origin": "意大利 · 热那亚", "diff": "难度 ★★☆", "role": "冒险商人" },
	{ "origin": "奥斯曼 · 伊斯坦布尔", "diff": "难度 ★☆☆", "role": "商界雄主" },
]

const GAIDEN_HERO_ORIGINS := [
	{ "origin": "热那亚 · 贝尔蒂家", "diff": "难度 ★☆☆", "role": "少女冒险家" },
	{ "origin": "阿尔及尔 · 海盗总部", "diff": "难度 ★★★", "role": "地中海海盗" },
]

const GAIDEN_HERO_DEFS := [
	{
		"id": 0,
		"variant_path": "res://assets/gaiden/data/world_miranda.json",
		"portrait_id": 130,
		"name": "米兰达·贝尔蒂",
		"given": "米兰达",
		"family": "贝尔蒂",
		"skill": "会计",
		"intro": "",
	},
	{
		"id": 1,
		"variant_path": "res://assets/gaiden/data/world_salvador.json",
		"portrait_id": 131,
		"name": "萨尔瓦多·雷斯",
		"given": "萨尔瓦多",
		"family": "雷斯",
		"skill": "炮术",
		"intro": "",
	},
]

const UW2_HERO_PROFILES := [
	{ "id": 0, "intro_id": Uw2MessageId.JOAO_INTRODUCTION, "skill_id": Uw2Flags.SkillId.NEGOTIATION },
	{ "id": 1, "intro_id": Uw2MessageId.CATALINA_INTRODUCTION, "skill_id": Uw2Flags.SkillId.GUNNERY },
	{ "id": 2, "intro_id": Uw2MessageId.OTTO_INTRODUCTION, "skill_id": Uw2Flags.SkillId.GUNNERY },
	{ "id": 3, "intro_id": Uw2MessageId.ERNST_INTRODUCTION, "skill_id": Uw2Flags.SkillId.CARTOGRAPHY },
	{ "id": 4, "intro_id": Uw2MessageId.PIETRO_INTRODUCTION, "skill_id": Uw2Flags.SkillId.SURVEY },
	{ "id": 5, "intro_id": Uw2MessageId.ALI_INTRODUCTION, "skill_id": Uw2Flags.SkillId.ACCOUNTING },
]

static func _make_seal_chip(text_val: String, navy: bool = false) -> PanelContainer:
	var p := PanelContainer.new()
	p.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	p.theme_type_variation = &"SealChipNavy" if navy else &"SealChip"
	var lbl := Label.new()
	lbl.text = text_val
	lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
	lbl.add_theme_font_size_override("font_size", 11)
	lbl.add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_SOFT if navy else Uw2Theme.NOTICE_INFO_TITLE)
	p.add_child(lbl)
	return p

static func _build_hero_cards(
	art: Uw2ArtRegistry,
	messages: Uw2Messages,
	uw2_base_world: Dictionary,
	gaiden_assets: Uw2GaidenAssets
) -> Dictionary:
	var uw2_cards := []
	var persons: Array = uw2_base_world.get("tables", {}).get("persons", [])
	for p_def in UW2_HERO_PROFILES:
		var hid := int(p_def["id"])
		var rec: Dictionary = persons[hid] if hid < persons.size() else {}
		var given := str(rec.get("givenName", ""))
		var family := str(rec.get("familyName", ""))
		var full := messages.message_string(Uw2MessageId.PERSON_FULL_NAME, [given, family])
		if full.is_empty():
			full = (given + " " + family).strip_edges()
		uw2_cards.append({
			"campaign": "uw2",
			"id": hid,
			"name": full,
			"given": given,
			"family": family,
			"age": int(rec.get("age", 18)),
			"stats": rec.get("stats", []),
			"skill": Uw2NameCatalog.SKILLS[int(p_def["skill_id"])],
			"intro": messages.message_string(int(p_def["intro_id"])),
			"portrait_path": art.portrait_url(hid),
		})
	var gaiden_cards := []
	if gaiden_assets != null:
		gaiden_assets.load_bundle(uw2_base_world)
	for g_def in GAIDEN_HERO_DEFS:
		var gid := int(g_def["id"])
		var g_world: Dictionary = (gaiden_assets.world_miranda if gid == 0 else gaiden_assets.world_salvador) if gaiden_assets != null and gaiden_assets.loaded else {}
		var stats := [71, 70, 62, 88, 86, 61, 96] if gid == 0 else [86, 79, 67, 52, 88, 89, 92]
		var age := 16 if gid == 0 else 17
		if not g_world.is_empty():
			var g_persons: Array = g_world.get("tables", {}).get("persons", [])
			if gid < g_persons.size() and g_persons[gid] is Dictionary:
				stats = g_persons[gid].get("stats", stats)
				age = int(g_persons[gid].get("age", age))
		gaiden_cards.append({
			"campaign": "gaiden",
			"id": gid,
			"name": str(g_def["name"]),
			"given": str(g_def["given"]),
			"family": str(g_def["family"]),
			"age": age,
			"stats": stats,
			"skill": str(g_def["skill"]),
			"intro": str(g_def["intro"]),
			"portrait_path": art.gaiden_portrait_url(int(g_def["portrait_id"])),
		})
	return { "uw2": uw2_cards, "gaiden": gaiden_cards }

static func _build_hero_grid(grid: GridContainer, parent: Control, art: Uw2ArtRegistry, list: Array, origins: Array, is_gd: bool, state_box: Dictionary, picker_cache: Dictionary, sync_box: Array, launch_selected: Callable) -> void:
	picker_cache["cards"] = []
	for ch in grid.get_children():
		grid.remove_child(ch); ch.queue_free()
	var compact_ng := Uw2Theme.is_mobile_os() or (parent.is_inside_tree() and parent.get_viewport_rect().size.x <= 860.0)
	grid.columns = 2 if (is_gd or compact_ng) else 3
	grid.add_theme_constant_override("h_separation", 10 if compact_ng else (14 if is_gd else 10))
	grid.add_theme_constant_override("v_separation", 10 if compact_ng else (14 if is_gd else 10))
	var grp := ButtonGroup.new()
	for i in range(list.size()):
		var hero_card: Dictionary = list[i]
		var meta: Dictionary = origins[i]
		var card_sz := (Vector2(126, 168) if is_gd else Vector2(116, 154)) if compact_ng else (Vector2(182, 198) if is_gd else Vector2(119, 174))
		var card_slot := Control.new()
		card_slot.custom_minimum_size = card_sz
		card_slot.size_flags_horizontal = Control.SIZE_EXPAND_FILL if compact_ng else Control.SIZE_SHRINK_BEGIN
		card_slot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		grid.add_child(card_slot)

		var btn := Button.new()
		btn.set_meta("uw2_no_hover_fx", true); btn.toggle_mode = true; btn.button_group = grp; btn.focus_mode = Control.FOCUS_NONE
		if compact_ng: btn.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		else: btn.size = card_sz
		btn.custom_minimum_size = card_sz; btn.text = ""; btn.theme_type_variation = &"HeroPickCard"
		btn.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
		var ci := i
		btn.mouse_entered.connect(func() -> void: Uw2Theme.animate_hover_lift(btn, -2.0, 0.14))
		btn.mouse_exited.connect(func() -> void:
			if int(state_box["selected"]) == ci: return
			Uw2Theme.animate_hover_lift(btn, 0.0, 0.14)
		)
		Uw2WorkbenchShell.bind_double_click(
			btn,
			state_box,
			"%s:%d" % ["gd" if is_gd else "uw2", ci],
			func() -> void: state_box["selected"] = ci; launch_selected.call(),
			func() -> bool: return int(state_box["selected"]) == ci
		)
		btn.pressed.connect(func(): state_box["selected"] = ci; sync_box[0].call())
		card_slot.add_child(btn)

		var outer_halo := Panel.new()
		outer_halo.mouse_filter = Control.MOUSE_FILTER_IGNORE; outer_halo.show_behind_parent = true
		outer_halo.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		outer_halo.offset_left = -2; outer_halo.offset_right = 2; outer_halo.offset_top = -2; outer_halo.offset_bottom = 2
		outer_halo.theme_type_variation = &"HeroPickHalo"; btn.add_child(outer_halo)

		var inset_ring := Panel.new()
		inset_ring.mouse_filter = Control.MOUSE_FILTER_IGNORE; inset_ring.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		inset_ring.offset_left = 3; inset_ring.offset_right = -3; inset_ring.offset_top = 3; inset_ring.offset_bottom = -3
		inset_ring.theme_type_variation = &"HeroPickRing"; btn.add_child(inset_ring)

		var vb := VBoxContainer.new(); vb.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		var pad_v := 6 if compact_ng else 10
		vb.offset_left = 6 if compact_ng else 8; vb.offset_right = -(6 if compact_ng else 8); vb.offset_top = pad_v; vb.offset_bottom = -pad_v
		vb.mouse_filter = Control.MOUSE_FILTER_IGNORE; vb.alignment = BoxContainer.ALIGNMENT_CENTER
		vb.add_theme_constant_override("separation", 4 if compact_ng else 6); btn.add_child(vb)

		var p_sz := (Vector2(72, 90) if is_gd else Vector2(60, 75)) if compact_ng else (Vector2(96, 120) if is_gd else Vector2(78, 98))
		vb.add_child(Uw2Theme.make_framed_image(art.get_texture(str(hero_card["portrait_path"])), p_sz, 2, 2, Uw2Theme.GOLD_MID)["frame"])

		var nm_lbl := Label.new(); nm_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		nm_lbl.text = str(hero_card["name"]); nm_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		nm_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); nm_lbl.add_theme_font_size_override("font_size", 12)
		nm_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK); vb.add_child(nm_lbl)

		var tag_pill := PanelContainer.new(); tag_pill.mouse_filter = Control.MOUSE_FILTER_IGNORE
		tag_pill.size_flags_horizontal = Control.SIZE_SHRINK_CENTER; tag_pill.theme_type_variation = &"HeroPickTag"
		var tag_lbl := Label.new(); tag_lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE; tag_lbl.text = str(meta["role"])
		tag_lbl.add_theme_font_override("font", Uw2Theme.build_font(true)); tag_lbl.add_theme_font_size_override("font_size", 10)
		tag_pill.add_child(tag_lbl); vb.add_child(tag_pill)

		picker_cache["cards"].append({"btn": btn, "halo": outer_halo, "ring": inset_ring, "tag_pill": tag_pill, "tag_lbl": tag_lbl})

static func _build_dossier_widgets(dbox: VBoxContainer, state_box: Dictionary, custom_names: Dictionary, picker_cache: Dictionary) -> void:
	var head_row := HFlowContainer.new()
	head_row.add_theme_constant_override("h_separation", 12); head_row.add_theme_constant_override("v_separation", 6)
	var head_lbl := Label.new(); head_lbl.add_theme_font_override("font", Uw2Theme.build_display_font(true))
	head_lbl.add_theme_font_size_override("font_size", 21); head_lbl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	head_row.add_child(head_lbl)
	var chips := HBoxContainer.new(); chips.add_theme_constant_override("separation", 6); chips.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	head_row.add_child(chips); dbox.add_child(head_row)
	picker_cache["head_lbl"] = head_lbl; picker_cache["chips"] = chips

	var hdiv := ColorRect.new(); hdiv.color = Color(0.604, 0.467, 0.220, 0.24); hdiv.custom_minimum_size = Vector2(0, 1)
	dbox.add_child(hdiv)

	var nm_row := HBoxContainer.new(); nm_row.add_theme_constant_override("separation", 10); dbox.add_child(nm_row)
	var flat_sb := StyleBoxEmpty.new()
	for field_pair in [["名字", "given"], ["姓氏", "family"]]:
		var ink_pc := PanelContainer.new(); ink_pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; ink_pc.theme_type_variation = &"DossierInputBox"
		var fbox := HBoxContainer.new(); fbox.add_theme_constant_override("separation", 6)
		var flbl := Label.new(); flbl.text = field_pair[0]; flbl.add_theme_font_size_override("font_size", 12); flbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var finp := LineEdit.new(); finp.max_length = 6; finp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		finp.add_theme_stylebox_override("normal", flat_sb); finp.add_theme_stylebox_override("focus", flat_sb); finp.add_theme_stylebox_override("read_only", flat_sb)
		finp.add_theme_font_override("font", Uw2Theme.build_display_font(true)); finp.add_theme_font_size_override("font_size", 14); finp.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		var fkey: String = field_pair[1]
		finp.text_changed.connect(func(nt: String):
			custom_names[str(state_box["campaign"])][int(state_box["selected"])][fkey] = nt
		)
		finp.focus_entered.connect(func() -> void: ink_pc.theme_type_variation = &"DossierInputBoxFocus")
		finp.focus_exited.connect(func() -> void: ink_pc.theme_type_variation = &"DossierInputBox")
		fbox.add_child(flbl); fbox.add_child(finp); ink_pc.add_child(fbox); nm_row.add_child(ink_pc)
		picker_cache["inp_" + fkey] = finp

	var q_pc := PanelContainer.new(); q_pc.theme_type_variation = &"DossierQuoteBox"
	var intro_lbl := Label.new(); intro_lbl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	intro_lbl.add_theme_font_size_override("font_size", 13); intro_lbl.add_theme_color_override("font_color", Uw2Theme.WOOD)
	q_pc.add_child(intro_lbl); dbox.add_child(q_pc)
	picker_cache["intro_panel"] = q_pc; picker_cache["intro_lbl"] = intro_lbl

	var stats_grid := GridContainer.new(); stats_grid.columns = 2
	stats_grid.add_theme_constant_override("h_separation", 16); stats_grid.add_theme_constant_override("v_separation", 8)
	dbox.add_child(stats_grid)
	for si in range(7):
		var sb_col := VBoxContainer.new(); sb_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sb_col.add_theme_constant_override("separation", 3)
		var s_top := HBoxContainer.new()
		var s_name := Label.new(); s_name.text = Uw2NameCatalog.STATS[si]; s_name.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		s_name.add_theme_font_override("font", Uw2Theme.build_font(true)); s_name.add_theme_font_size_override("font_size", 12); s_name.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var s_num := Label.new(); s_num.add_theme_font_override("font", Uw2Theme.build_font(true)); s_num.add_theme_font_size_override("font_size", 12); s_num.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		s_top.add_child(s_name); s_top.add_child(s_num); sb_col.add_child(s_top)
		var pb := Uw2WorkbenchShell.make_bar(0.0, "green", 7); sb_col.add_child(pb); stats_grid.add_child(sb_col)
		picker_cache["stat_nums"].append(s_num); picker_cache["stat_fills"].append(pb); picker_cache["stat_rows"].append(sb_col)

static func open(
	parent: Control,
	preview_host: Control,
	art: Uw2ArtRegistry,
	messages: Uw2Messages,
	audio: Uw2AudioManager,
	uw2_base_world: Dictionary,
	gaiden_assets: Uw2GaidenAssets,
	on_start_uw2: Callable,
	on_start_gaiden: Callable,
	on_closed: Callable = Callable()
) -> Uw2WorkbenchShell:
	var sh := Uw2WorkbenchShell.new("开始新航海 · 选择主人公", "wide", "", true)
	sh.set_preferred_size(Vector2(990, 585))
	sh.set_banner_visible(false)
	parent.add_child(sh)
	if on_closed.is_valid():
		sh.closed_modal.connect(on_closed, CONNECT_ONE_SHOT)

	var body := sh.body_vbox
	var all_heroes := _build_hero_cards(art, messages, uw2_base_world, gaiden_assets)
	var state_box := { "campaign": "uw2", "selected": 0 }
	var custom_names := {
		"uw2": all_heroes["uw2"].map(func(c): return { "given": c["given"], "family": c["family"] }),
		"gaiden": all_heroes["gaiden"].map(func(c): return { "given": c["given"], "family": c["family"] }),
	}

	var tab_bar := HBoxContainer.new(); tab_bar.add_theme_constant_override("separation", 8); body.add_child(tab_bar)
	var tab_uw2 := Button.new(); tab_uw2.text = "本篇 · 1521 (6人)"; tab_uw2.custom_minimum_size = Vector2(0, 32)
	var tab_gd := Button.new(); tab_gd.text = "外传 · 1525 (2人)"; tab_gd.custom_minimum_size = Vector2(0, 32)
	var preview_btn := Button.new(); preview_btn.text = "播放外传开场动画"; preview_btn.icon = Uw2VectorIcon.make_texture("tri_right", 12, Color("#241506")); preview_btn.add_theme_constant_override("h_separation", 6); preview_btn.visible = false; Uw2WorkbenchShell.style_btn(preview_btn, false, true)
	var tb_sp := Control.new(); tb_sp.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	tab_bar.add_child(tab_uw2); tab_bar.add_child(tab_gd); tab_bar.add_child(tb_sp); tab_bar.add_child(preview_btn)
	sh.set_locked_body(true)

	var split := HBoxContainer.new()
	split.size_flags_horizontal = Control.SIZE_EXPAND_FILL; split.size_flags_vertical = Control.SIZE_EXPAND_FILL; split.add_theme_constant_override("separation", 14)
	body.add_child(split)

	var left_sc := ScrollContainer.new()
	left_sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; left_sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	left_sc.size_flags_stretch_ratio = 0.92; left_sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED; left_sc.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	split.add_child(left_sc)
	# The selected card lifts two pixels and its halo extends another two.
	var left_pad := MarginContainer.new()
	left_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	for side in ["left", "right", "top", "bottom"]:
		left_pad.add_theme_constant_override("margin_" + side, 6)
	left_sc.add_child(left_pad)
	var grid := GridContainer.new(); grid.columns = 3; grid.size_flags_horizontal = Control.SIZE_EXPAND_FILL; grid.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	grid.add_theme_constant_override("h_separation", 8); grid.add_theme_constant_override("v_separation", 8); left_pad.add_child(grid)

	var right_sc := ScrollContainer.new()
	right_sc.size_flags_horizontal = Control.SIZE_EXPAND_FILL; right_sc.size_flags_vertical = Control.SIZE_EXPAND_FILL
	right_sc.size_flags_stretch_ratio = 1.18; right_sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED; right_sc.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_AUTO
	split.add_child(right_sc)
	var right_pad := MarginContainer.new(); right_pad.size_flags_horizontal = Control.SIZE_EXPAND_FILL; right_pad.add_theme_constant_override("margin_top", 6); right_sc.add_child(right_pad)
	var dossier := PanelContainer.new(); dossier.theme_type_variation = &"ActionBox"; dossier.size_flags_horizontal = Control.SIZE_EXPAND_FILL; dossier.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	right_pad.add_child(dossier)
	var dbox := VBoxContainer.new(); dbox.add_theme_constant_override("separation", 12); dossier.add_child(dbox)

	var ok_btn := Button.new(); ok_btn.text = "开始航海"; Uw2WorkbenchShell.style_btn(ok_btn, true)
	sh.footer_right.add_child(ok_btn); sh.footer_bar.visible = true

	preview_btn.pressed.connect(func():
		var gip_cls: GDScript = load("res://src/ui/intro_ending/gaiden_intro_player.gd") as GDScript
		if gip_cls != null:
			await gip_cls.call("play_open_video", preview_host, audio)
	)

	var launch_selected := func():
		var camp: String = state_box["campaign"]; var idx: int = state_box["selected"]
		var card: Dictionary = all_heroes[camp][idx]; var nm: Dictionary = custom_names[camp][idx]
		var new_g := str(nm["given"]).strip_edges(); var new_f := str(nm["family"]).strip_edges()
		if camp == "uw2":
			art.clear_overlay()
			var named := uw2_base_world.duplicate(true)
			named["globals"]["hero"] = int(card["id"])
			if not new_g.is_empty(): named["tables"]["persons"][int(card["id"])]["givenName"] = new_g
			if not new_f.is_empty(): named["tables"]["persons"][int(card["id"])]["familyName"] = new_f
			var tmp_st := Uw2GameState.from_named_world(named)
			Uw2NewGame.init_new_game(tmp_st, Uw2Rng.new(), Uw2BinJson.load_map_nodes())
			sh.close()
			if on_start_uw2.is_valid(): on_start_uw2.call(tmp_st.capture_named_state(), str(card["name"]))
		elif gaiden_assets != null and gaiden_assets.load_bundle(uw2_base_world):
			art.set_campaign_overlay(gaiden_assets.art_manifest, "gaiden")
			var g_base: Dictionary = gaiden_assets.world_miranda if int(card["id"]) == 0 else gaiden_assets.world_salvador
			var tmp_st := Uw2GameState.from_named_world(g_base)
			if not new_g.is_empty(): tmp_st.hero_person()["givenName"] = new_g
			if not new_f.is_empty(): tmp_st.hero_person()["familyName"] = new_f
			Uw2NewGame.init_new_game(tmp_st, Uw2Rng.new(), Uw2BinJson.load_map_nodes())
			sh.close()
			if on_start_gaiden.is_valid(): on_start_gaiden.call(tmp_st.capture_named_state(), str(card["name"]), int(card["id"]))
	ok_btn.pressed.connect(launch_selected)

	var sync_box := [Callable()]
	sh.bind_cleanup(sync_box)
	var picker_cache := {"built_camp": "", "cards": [], "head_lbl": null, "chips": null, "inp_given": null, "inp_family": null, "intro_panel": null, "intro_lbl": null, "stat_nums": [], "stat_fills": [], "stat_rows": []}

	var sync_view := func():
		var camp: String = state_box["campaign"]; var idx: int = state_box["selected"]; var is_gd := camp == "gaiden"
		preview_btn.visible = is_gd
		Uw2WorkbenchShell.style_tab_button(tab_uw2, not is_gd); Uw2WorkbenchShell.style_tab_button(tab_gd, is_gd)
		var list: Array = all_heroes[camp]; var origins := GAIDEN_HERO_ORIGINS if is_gd else HERO_ORIGINS
		if str(picker_cache["built_camp"]) != camp:
			picker_cache["built_camp"] = camp
			_build_hero_grid(grid, parent, art, list, origins, is_gd, state_box, picker_cache, sync_box, launch_selected)
		var cards_arr: Array = picker_cache["cards"]
		for i in range(cards_arr.size()):
			var ce: Dictionary = cards_arr[i]; var is_sel := i == idx; var btn: Button = ce["btn"]
			btn.set_pressed_no_signal(is_sel); btn.theme_type_variation = &"HeroPickCardActive" if is_sel else &"HeroPickCard"
			(ce["halo"] as Panel).visible = is_sel; (ce["ring"] as Panel).visible = is_sel
			(ce["tag_pill"] as PanelContainer).theme_type_variation = &"HeroPickTagActive" if is_sel else &"HeroPickTag"
			(ce["tag_lbl"] as Label).add_theme_color_override("font_color", Uw2Theme.TEXT_GOLD_SOFT if is_sel else Uw2Theme.INK_BROWN)
			Uw2Theme.animate_hover_lift(btn, -2.0 if is_sel else 0.0, 0.10)
		if picker_cache["head_lbl"] == null:
			_build_dossier_widgets(dbox, state_box, custom_names, picker_cache)

		var cur: Dictionary = list[idx]; var cur_meta: Dictionary = origins[idx]; var nm_obj: Dictionary = custom_names[camp][idx]
		(picker_cache["head_lbl"] as Label).text = str(cur["name"])
		var chips_box: HBoxContainer = picker_cache["chips"]
		for ch in chips_box.get_children(): chips_box.remove_child(ch); ch.queue_free()
		chips_box.add_child(_make_seal_chip(str(cur_meta["origin"]), true))
		chips_box.add_child(_make_seal_chip(str(cur_meta["diff"]), false))
		chips_box.add_child(_make_seal_chip("%d岁 · %s" % [int(cur["age"]), str(cur["skill"])], false))
		var ig: LineEdit = picker_cache["inp_given"]; var ifm: LineEdit = picker_cache["inp_family"]
		if ig.text != str(nm_obj["given"]): ig.text = str(nm_obj["given"])
		if ifm.text != str(nm_obj["family"]): ifm.text = str(nm_obj["family"])
		var intro_txt := str(cur["intro"]).strip_edges()
		(picker_cache["intro_panel"] as Control).visible = not intro_txt.is_empty()
		(picker_cache["intro_lbl"] as Label).text = intro_txt
		var stats: Array = cur["stats"]
		for si in range(7):
			var visible_s := si < stats.size()
			(picker_cache["stat_rows"][si] as Control).visible = visible_s
			if not visible_s: continue
			var s_val := int(stats[si])
			(picker_cache["stat_nums"][si] as Label).text = str(s_val)
			var pb: ProgressBar = picker_cache["stat_fills"][si]
			pb.theme_type_variation = &"Uw2BarGold" if s_val >= 80 else &"Uw2BarGreen"
			Uw2Theme.animate_bar_value(pb, clampf(float(s_val), 0.0, 100.0), 0.24)

	tab_uw2.pressed.connect(func(): state_box["campaign"] = "uw2"; state_box["selected"] = 0; sync_view.call())
	tab_gd.pressed.connect(func(): state_box["campaign"] = "gaiden"; state_box["selected"] = 0; sync_view.call())
	sh.add_child(_NewGameKeyNav.new(sh, state_box, all_heroes, sync_view, launch_selected))
	sync_box[0] = sync_view
	sync_view.call()
	return sh

class _NewGameKeyNav extends Node:
	var sh: Uw2WorkbenchShell
	var state_box: Dictionary
	var all_heroes: Dictionary
	var sync_fn: Callable
	var launch_fn: Callable

	func _init(p_sh: Uw2WorkbenchShell, p_state: Dictionary, p_all: Dictionary, p_sync: Callable, p_launch: Callable) -> void:
		sh = p_sh; state_box = p_state; all_heroes = p_all; sync_fn = p_sync; launch_fn = p_launch

	func _input(event: InputEvent) -> void:
		if not is_instance_valid(sh) or not sh.visible or not sh._is_top_modal():
			return
		var focus_owner := get_viewport().gui_get_focus_owner()
		if focus_owner is LineEdit or focus_owner is TextEdit:
			return
		if event is InputEventKey and event.pressed and not event.echo:
			var kc := (event as InputEventKey).keycode
			var camp := str(state_box["campaign"])
			var list: Array = all_heroes[camp]
			var n := list.size()
			var cols := 2 if camp == "gaiden" else 3
			var cur := int(state_box["selected"])
			if kc in [KEY_LEFT, KEY_A]:
				state_box["selected"] = (cur - 1 + n) % n
				sync_fn.call()
				get_viewport().set_input_as_handled()
			elif kc in [KEY_RIGHT, KEY_D]:
				state_box["selected"] = (cur + 1) % n
				sync_fn.call()
				get_viewport().set_input_as_handled()
			elif kc in [KEY_UP, KEY_W]:
				state_box["selected"] = (cur - cols + n) % n
				sync_fn.call()
				get_viewport().set_input_as_handled()
			elif kc in [KEY_DOWN, KEY_S]:
				state_box["selected"] = (cur + cols) % n
				sync_fn.call()
				get_viewport().set_input_as_handled()
			elif kc in [KEY_Q, KEY_E, KEY_TAB]:
				state_box["campaign"] = "uw2" if camp == "gaiden" else "gaiden"
				state_box["selected"] = 0
				sync_fn.call()
				get_viewport().set_input_as_handled()
			elif kc in [KEY_ENTER, KEY_KP_ENTER]:
				launch_fn.call()
				get_viewport().set_input_as_handled()
