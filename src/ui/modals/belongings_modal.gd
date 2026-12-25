class_name Uw2BelongingsModal
extends RefCounted
## Belongings modal

static func run_belongings(parent: Control, cmd: Uw2CommandsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var b := cmd.b
	var st := b.st
	var shell := Uw2WorkbenchShell.new("随身物", "wide")
	shell.set_banner_visible(false)
	parent.add_child(shell)

	var state_box := {"sel_idx": 0, "notice": "", "list_scroll_ref": null, "list_scroll_v": 0}
	shell.set_callbacks(func() -> void:
		shell.close()
		if on_panels.is_valid(): on_panels.call()
	)

	var lv_items := Uw2MenuItems.get_menu(Uw2Flags.MenuId["ITEM_GRADES"])
	var redraw_box := [Callable()]
	shell.bind_cleanup(redraw_box)
	var redraw := func() -> void:
		if is_instance_valid(state_box["list_scroll_ref"]):
			state_box["list_scroll_v"] = (state_box["list_scroll_ref"] as ScrollContainer).scroll_vertical
		state_box["list_scroll_ref"] = null
		shell.clear_body()
		shell.set_toast("")
		var item_ids := Uw2WorldHelpers.inventory_items(st)
		if int(state_box["sel_idx"]) >= item_ids.size():
			state_box["sel_idx"] = maxi(0, item_ids.size() - 1)

		# Top equipped strip: 武器 (k <= 3) / 护甲 (k == 6)
		var weapon_id := -1; var armor_id := -1
		for it_v in item_ids:
			var it_id := int(it_v); var iv := st.get_item(it_id)
			var kf := int(iv.get("kindFlags", 0))
			if (kf & Uw2Flags.ItemFlag["EQUIPPED"]) == 0: continue
			var k := kf & Uw2Flags.ItemFlag["KIND_MASK"]
			if k <= 3: weapon_id = it_id
			elif k == 6: armor_id = it_id
		var strip := HBoxContainer.new(); strip.add_theme_constant_override("separation", 10)
		for pair in [["武器", weapon_id], ["护甲", armor_id]]:
			var sab := Uw2WorkbenchShell.make_action_box(2, true); sab["panel"].size_flags_horizontal = Control.SIZE_EXPAND_FILL
			var eid := int(pair[1])
			(sab["panel"] as PanelContainer).theme_type_variation = &"EquipSlotFilled" if eid >= 0 else &"EquipSlot"
			var ename := Uw2TextUtil.clean_text(str(st.get_item(eid).get("name", ""))) if eid >= 0 else "—"
			sab["box"].add_child(Uw2WorkbenchShell.make_kv_row(str(pair[0]), ename, Uw2Theme.INK_DARK if eid >= 0 else Uw2Theme.INK_MUTED))
			strip.add_child(sab["panel"])
		var equipped := Uw2WorkbenchShell.make_titled_panel("当前装备")
		equipped["box"].add_child(strip)
		shell.body_vbox.add_child(equipped["panel"])

		if item_ids.is_empty():
			shell.body_vbox.add_child(Uw2WorkbenchShell.make_empty_box("—"))
			return

		var split := Uw2WorkbenchShell.make_split(0.36)
		var lp := Uw2WorkbenchShell.make_titled_panel("随身物 (%d)" % item_ids.size(), null, false, 4, true)
		var lp_panel: PanelContainer = lp["panel"]
		lp_panel.size_flags_stretch_ratio = 0.7
		var sc := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc["list"]
		for i in range(item_ids.size()):
			var it_id := int(item_ids[i]); var it := st.get_item(it_id)
			var eq := (int(it.get("kindFlags", 0)) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0
			var idx := i
			var ico_u := b.art.item_url(int(it.get("icon", 0)))
			var ico_t: Texture2D = b.art.get_texture(ico_u) if not ico_u.is_empty() else null
			var row_opts := {
				"name": Uw2TextUtil.clean_text(str(it.get("name", ""))),
				"icon_tex": ico_t,
				"icon_size": 22,
				"selected": i == int(state_box["sel_idx"]),
				"on_click": func() -> void:
					state_box["sel_idx"] = idx; state_box["notice"] = ""; redraw_box[0].call(),
			}
			row_opts["star"] = eq
			lst.add_child(Uw2WorkbenchShell.make_entity_row(row_opts))
		lp["box"].add_child(sc["scroll"])
		state_box["list_scroll_ref"] = sc["scroll"]
		Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int(state_box["list_scroll_v"]))

		var sel := int(item_ids[int(state_box["sel_idx"])])
		var item := st.get_item(sel)
		var kf := int(item.get("kindFlags", 0))
		var item_type := kf & Uw2Flags.ItemFlag["KIND_MASK"]
		var item_val := int(item.get("power", 0))
		var is_eq := (kf & Uw2Flags.ItemFlag["EQUIPPED"]) != 0
		var item_cats := Uw2NameItems.item_category_items()
		var type_name := str(item_cats[item_type]) if item_type >= 0 and item_type < item_cats.size() else ""
		var power_badge := ""
		if item_type <= 3:
			@warning_ignore("integer_division")
			var g_idx := 4 if item_val >= 35 else clampi(int((item_val - 5) / 6), 0, 4)
			power_badge = "攻击力 %s" % (Uw2TextUtil.clean_text(str(lv_items[g_idx])) if g_idx < lv_items.size() else "")
		elif item_type == 6:
			@warning_ignore("integer_division")
			var g_idx := 4 if item_val > 40 else clampi(int((item_val - 10) / 10), 0, 4)
			power_badge = "防御力 %s" % (Uw2TextUtil.clean_text(str(lv_items[g_idx])) if g_idx < lv_items.size() else "")

		var compact_b := Uw2WorkbenchShell.is_compact_viewport(shell)
		var rp := Uw2WorkbenchShell.make_titled_panel("物品详情", null, true, 6 if compact_b else 10)
		var rp_panel: PanelContainer = rp["panel"]
		rp_panel.size_flags_stretch_ratio = 1.35
		var bx: VBoxContainer = rp["box"]

		var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 10 if compact_b else 16)
		var iurl := b.art.item_url(int(item.get("icon", 0)))
		if not iurl.is_empty():
			var itex := b.art.get_texture(iurl)
			if itex != null:
				var isz := Vector2(56, 56) if compact_b else Vector2(88, 88)
				var imf := Uw2Theme.make_framed_image(itex, isz, 2, 1, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_CENTERED)
				head.add_child(imf["frame"])
		var col := VBoxContainer.new(); col.size_flags_horizontal = Control.SIZE_EXPAND_FILL; col.add_theme_constant_override("separation", 5 if compact_b else 8)
		var nm := Label.new(); nm.text = Uw2TextUtil.clean_text(str(item.get("name", "")))
		nm.add_theme_font_override("font", Uw2Theme.build_font(true)); nm.add_theme_font_size_override("font_size", 16 if compact_b else 18)
		col.add_child(nm)
		var tags := HBoxContainer.new(); tags.add_theme_constant_override("separation", 6)
		if not type_name.is_empty(): tags.add_child(Uw2WorkbenchShell.make_pill(type_name))
		if is_eq: tags.add_child(Uw2WorkbenchShell.make_pill("已装备", "ok"))
		if not power_badge.is_empty(): tags.add_child(Uw2WorkbenchShell.make_pill(power_badge, "gold"))
		col.add_child(tags)
		head.add_child(col); bx.add_child(head)
		var desc := Uw2ColonyAssets.item_description(st, cmd.gaiden_assets, sel)
		if not desc.is_empty():
			var dl := Label.new(); dl.text = desc
			dl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			dl.custom_minimum_size.x = 0.0
			dl.autowrap_mode = TextServer.AUTOWRAP_ARBITRARY
			dl.add_theme_font_size_override("font_size", 13 if compact_b else 14)
			dl.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
			bx.add_child(dl)

		if not str(state_box["notice"]).is_empty():
			bx.add_child(Uw2WorkbenchShell.make_speech_box(str(state_box["notice"])))

		var is_equipable := item_type < Uw2Flags.ItemKind["SURVEY"] or (st.is_gaiden and sel == 99)
		var is_usable := (
			item_type == Uw2Flags.ItemKind["SURVEY"] or
			(item_type == Uw2Flags.ItemKind["SUNDRY"] and sel >= Uw2Flags.ItemId["NAV_TOOL_FIRST"] and sel <= Uw2Flags.ItemId["NAV_TOOL_LAST"]) or
			(item_type == Uw2Flags.ItemKind["CONSUMABLE"] and (sel == Uw2Flags.ItemId["RAT_POISON"] or sel == Uw2Flags.ItemId["STORM_CHARM"] or sel == Uw2Flags.ItemId["LIME_JUICE"])) or
			item_type == Uw2Flags.ItemKind["TREASURE_MAP"]
		)
		var survey_in_port := item_type == Uw2Flags.ItemKind["SURVEY"] and st.get_global("port", null) != null
		if survey_in_port:
			var wl := Label.new(); wl.text = b.cap_msg(Uw2MessageId.SURVEY_REQUIRES_SHIP)
			wl.add_theme_font_size_override("font_size", 12); wl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			bx.add_child(wl)

		if is_equipable or is_usable:
			var brow := HBoxContainer.new(); brow.add_theme_constant_override("separation", 8); brow.alignment = BoxContainer.ALIGNMENT_END
			if is_equipable:
				var eqb := Button.new(); eqb.text = "卸下" if is_eq else Uw2FleetHubModal.BELONGINGS_ACTIONS[0]
				Uw2WorkbenchShell.style_btn(eqb, not is_eq)
				eqb.pressed.connect(func() -> void:
					var res := cmd.toggle_equip_direct(sel)
					state_box["notice"] = str(res.get("text", ""))
					redraw_box[0].call()
				)
				brow.add_child(eqb)
			if is_usable:
				var usb := Button.new(); usb.text = Uw2FleetHubModal.BELONGINGS_ACTIONS[1]; usb.disabled = survey_in_port
				Uw2WorkbenchShell.style_btn(usb, true)
				usb.pressed.connect(func() -> void:
					if item_type == Uw2Flags.ItemKind["TREASURE_MAP"]:
						Uw2SeaModal.open_treasure_map(parent, st, b.art, sel)
						return
					if item_type == Uw2Flags.ItemKind["SURVEY"] and not cmd.hero_has_survey_skill():
						var crew := Uw2WorldHelpers.party_members(st)
						if not crew.is_empty():
							Uw2FleetHubModal._open_person_picker(parent, cmd, b.cap_msg(Uw2MessageId.CHOOSE_SURVEYOR), crew, func(picked_pid: int) -> void:
								if (int(st.person(picked_pid).get("skills", 0)) & int(Uw2Flags.SkillFlag["SURVEY"])) != 0:
									state_box["notice"] = str(cmd.survey_with_person(sel, picked_pid).get("text", ""))
								else:
									state_box["notice"] = b.cap_msg(Uw2MessageId.COMPANION_CANNOT_SURVEY)
								if on_panels.is_valid(): on_panels.call()
								redraw_box[0].call()
							)
							return
					state_box["notice"] = cmd.use_belongings_item(sel)
					if on_panels.is_valid(): on_panels.call()
					redraw_box[0].call()
				)
				brow.add_child(usb)
			Uw2WorkbenchShell.add_action_bar(rp, [brow])

		split.add_child(lp_panel); split.add_child(rp_panel)
		shell.body_vbox.add_child(split)

	redraw_box[0] = func() -> void: redraw.call()
	redraw.call()
	return shell
