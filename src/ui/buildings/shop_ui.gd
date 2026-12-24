class_name Uw2ShopUI
extends RefCounted
## Item shop UI

static func run_item_shop(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var shell := Uw2WorkbenchShell.new("%s · 道具店" % port_name, "wide", b.building_art_url(9))
	var money_pill := shell.add_header_pill("")
	var tabs := ["买进", "卖出"]
	var state := {"tab": 0, "sel": [0, 0], "notice": b.cap_msg(0x2FC if b.is_night_market() else 0xEB), "haggle": {}}

	var is_owned_non_tool := func(it: int) -> bool:
		var item := st.get_item(it)
		if (int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]) >= Uw2Flags.ItemKind["SURVEY"]:
			return false
		return Uw2WorldHelpers.inventory_items(st).has(it)

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["notice"]), true)
		var tab := int(state["tab"])
		var tab_specs := []
		for i in range(tabs.size()):
			var idx := i
			tab_specs.append({"label": tabs[i], "active": tab == i, "on_click": func() -> void: state["tab"] = idx; state["haggle"] = {}; render_fn[0].call()})
		shell.set_tabs(tab_specs)
		shell.clear_body()

		var ids: Array[int] = b.shop_items() if tab == 0 else Uw2WorldHelpers.inventory_items(st)
		var sel_idx := int(state["sel"][tab])
		if sel_idx >= ids.size(): sel_idx = maxi(0, ids.size() - 1); state["sel"][tab] = sel_idx

		var split := Uw2WorkbenchShell.make_split(0.45)
		var lp := Uw2WorkbenchShell.make_pane("本店商品" if tab == 0 else "随身物品", 0.45)
		var ll := Uw2WorkbenchShell.make_list_scroll()
		if ids.is_empty():
			ll["list"].add_child(Uw2WorkbenchShell.make_speech_box(b.cap_msg(0xF3) if tab == 1 else "暂无商品"))
		else:
			for i in range(ids.size()):
				var it := ids[i]; var item := st.get_item(it)
				var p := Uw2Economy.calc_item_buy_price(int(item.get("priceDiv100", 0))) if tab == 0 else Uw2Economy.calc_item_sell_base_price(int(item.get("priceDiv100", 0)))
				var unsell := tab == 1 and int(item.get("power", 0)) == 0
				var eq := (int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0
				var is_own: bool = tab == 0 and is_owned_non_tool.call(it)
				var idx := i
				var btn := Uw2WorkbenchShell.make_row_card(i == sel_idx, func() -> void: state["sel"][tab] = idx; state["haggle"] = {}; render_fn[0].call())
				var hb_i := HBoxContainer.new(); hb_i.set_anchors_preset(Control.PRESET_FULL_RECT)
				hb_i.offset_left = 12; hb_i.offset_right = -12; hb_i.alignment = BoxContainer.ALIGNMENT_CENTER
				hb_i.add_theme_constant_override("separation", 6); hb_i.mouse_filter = Control.MOUSE_FILTER_IGNORE
				var nl_i := Label.new(); nl_i.text = Uw2TextUtil.clean_text(str(item.get("name", "")))
				nl_i.add_theme_font_override("font", Uw2Theme.build_font(true)); nl_i.add_theme_font_size_override("font_size", 14)
				nl_i.mouse_filter = Control.MOUSE_FILTER_IGNORE
				hb_i.add_child(nl_i)
				if eq:
					var ep := Uw2WorkbenchShell.make_pill("已装备", "ok"); ep.mouse_filter = Control.MOUSE_FILTER_IGNORE; hb_i.add_child(ep)
				elif is_own:
					var op := Uw2WorkbenchShell.make_pill("已持有"); op.mouse_filter = Control.MOUSE_FILTER_IGNORE; hb_i.add_child(op)
				var sp_i := Control.new(); sp_i.size_flags_horizontal = Control.SIZE_EXPAND_FILL; sp_i.mouse_filter = Control.MOUSE_FILTER_IGNORE
				hb_i.add_child(sp_i)
				var rl_i := Label.new(); rl_i.text = "不可出售" if unsell else "%s 金币" % Uw2WorkbenchShell.fmt_num(p)
				rl_i.add_theme_font_override("font", Uw2Theme.build_font(true)); rl_i.add_theme_font_size_override("font_size", 13)
				rl_i.add_theme_color_override("font_color", Uw2Theme.NOTICE_DANGER_TITLE if unsell else Uw2Theme.SECTION_GOLD)
				rl_i.mouse_filter = Control.MOUSE_FILTER_IGNORE
				hb_i.add_child(rl_i)
				btn.text = ""; btn.custom_minimum_size = Vector2(0, 40); btn.add_child(hb_i)
				ll["list"].add_child(btn)
		lp["root"].add_child(ll["scroll"])

		var rp := Uw2WorkbenchShell.make_pane("物品详情", 0.55)
		var ab := Uw2WorkbenchShell.make_action_box(10)
		var box: VBoxContainer = ab["box"]
		if not ids.is_empty():
			var it := ids[sel_idx]; var item := st.get_item(it)
			var nm := Uw2TextUtil.clean_text(str(item.get("name", "")))
			var k := int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
			var pwr := int(item.get("power", 0))
			var eq := (int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0
			var owned: bool = tab == 0 and is_owned_non_tool.call(it)
			var img_url := b.art.item_url(int(item.get("icon", 0)))
			var head := HBoxContainer.new(); head.add_theme_constant_override("separation", 14)
			if not img_url.is_empty():
				var tex := Uw2Assets.load_texture(img_url)
				if tex != null:
					var imf := Uw2Theme.make_framed_image(tex, Vector2(70, 70), 8, 2, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
					imf["frame"].size_flags_vertical = Control.SIZE_SHRINK_BEGIN
					head.add_child(imf["frame"])
			var tbox := VBoxContainer.new(); tbox.size_flags_horizontal = Control.SIZE_EXPAND_FILL; tbox.add_theme_constant_override("separation", 6)
			var tl := Label.new(); tl.text = nm; tl.add_theme_font_override("font", Uw2Theme.build_font(true)); tl.add_theme_font_size_override("font_size", 17)
			var tags := HFlowContainer.new(); tags.add_theme_constant_override("h_separation", 6); tags.add_theme_constant_override("v_separation", 4)
			var item_cats := Uw2NameItems.item_category_items()
			if k >= 0 and k < item_cats.size(): tags.add_child(Uw2WorkbenchShell.make_pill(str(item_cats[k])))
			var grades := Uw2MenuItems.get_menu(Uw2Flags.MenuId["ITEM_GRADES"])
			if k <= 3 and grades.size() >= 5:
				@warning_ignore("integer_division")
				var g_i := 4 if pwr >= 35 else clampi(int((pwr - 5) / 6), 0, 4)
				tags.add_child(Uw2WorkbenchShell.make_pill("攻击力 · %s" % Uw2TextUtil.clean_text(str(grades[g_i])), "gold"))
			elif k == 6 and grades.size() >= 5:
				@warning_ignore("integer_division")
				var g_i := 4 if pwr > 40 else clampi(int((pwr - 10) / 10), 0, 4)
				tags.add_child(Uw2WorkbenchShell.make_pill("防御力 · %s" % Uw2TextUtil.clean_text(str(grades[g_i])), "gold"))
			if eq: tags.add_child(Uw2WorkbenchShell.make_pill("已装备", "ok"))
			elif owned: tags.add_child(Uw2WorkbenchShell.make_pill("已持有"))
			if tab == 1 and pwr == 0: tags.add_child(Uw2WorkbenchShell.make_pill("不可出售", "err"))
			tbox.add_child(tl); tbox.add_child(tags)
			var raw_d := Uw2ColonyAssets.item_description(st, b.gaiden_assets, it).strip_edges()
			if not raw_d.is_empty():
				var dl := Label.new(); dl.text = raw_d; dl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART; dl.add_theme_font_size_override("font_size", 13)
				tbox.add_child(dl)
			head.add_child(tbox); box.add_child(head)

			if tab == 0:
				var price := Uw2Economy.calc_item_buy_price(int(item.get("priceDiv100", 0)))
				var full := Uw2WorldHelpers.inventory_items(st).size() >= Uw2Flags.INV_SLOTS
				box.add_child(Uw2WorkbenchShell.make_kv_row("买价", "%s 金币" % Uw2WorkbenchShell.fmt_num(price), Uw2Theme.SECTION_GOLD))
				var ask := b.cap_msg(Uw2MessageId.ITEM_PURCHASE_PRICE_PREFIX, [str(item.get("name", ""))]) + "%d" % price + b.cap_msg(Uw2MessageId.GOLD_AMOUNT_SUFFIX)
				box.add_child(Uw2WorkbenchShell.make_speech_box(ask))
				var buy_btn := Button.new(); buy_btn.text = "购买 (%s 金币)" % Uw2WorkbenchShell.fmt_num(price); buy_btn.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(buy_btn, true)
				buy_btn.pressed.connect(func() -> void:
					if b.money == 0: state["notice"] = b.cap_msg(0xEC); render_fn[0].call(); return
					if full: state["notice"] = b.cap_msg(0xED); render_fn[0].call(); return
					if owned: state["notice"] = b.cap_msg(0x14C); render_fn[0].call(); return
					if price > b.money: state["notice"] = b.cap_msg(0xEF); render_fn[0].call(); return
					b.money = b.money - price
					for i in range(Uw2Flags.INV_SLOTS):
						if st.inventory(i) == null: st.set_inventory(i, it); break
					if on_panels.is_valid(): on_panels.call()
					state["notice"] = b.cap_msg(0xF2); render_fn[0].call()
				)
				box.add_child(buy_btn)
			else:
				var base_p := Uw2Economy.calc_item_sell_base_price(int(item.get("priceDiv100", 0)))
				var hag: Dictionary = state["haggle"]
				var active_p := int(hag["price"]) if (int(hag.get("it", -1)) == it and bool(hag.get("accepted", false))) else base_p
				var room := maxi(0, Uw2Flags.MAX_CASH - b.money)
				var block := "本店不收购此道具。" if active_p <= 0 else ("" if active_p <= room else ("持有现金已达上限，暂时无法卖出。" if room <= 0 else "钱包还能收取 %s 金币，不足以收取全部卖价。" % Uw2WorkbenchShell.fmt_num(room)))
				if int(item.get("power", 0)) == 0:
					box.add_child(Uw2WorkbenchShell.make_kv_row("交易状态", "不可出售", Uw2Theme.DANGER_RED))
				else:
					box.add_child(Uw2WorkbenchShell.make_kv_row("基础卖价", "%s 金币" % Uw2WorkbenchShell.fmt_num(base_p)))
					if int(hag.get("it", -1)) == it and bool(hag.get("accepted", false)):
						box.add_child(Uw2WorkbenchShell.make_kv_row("议价后", "%s 金币" % Uw2WorkbenchShell.fmt_num(active_p), Uw2Theme.SECTION_GOLD))
					if not eq and not block.is_empty():
						box.add_child(Uw2WorkbenchShell.make_kv_row("暂不可卖", block, Uw2Theme.DANGER_RED))
				var ask := (b.cap_msg(Uw2MessageId.ITEM_BARGAIN_ACCEPTED) + "%d" % active_p + b.cap_msg(Uw2MessageId.BARGAIN_AMOUNT_SUFFIX) if (int(hag.get("it", -1)) == it and bool(hag.get("accepted", false))) else ("抱歉，这件物品实在不能再加价了。" if (int(hag.get("it", -1)) == it and not bool(hag.get("accepted", false))) else (b.cap_msg(Uw2MessageId.ITEM_SALE_PRICE_PREFIX, [str(item.get("name", ""))]) + "%d" % active_p + b.cap_msg(Uw2MessageId.BARGAIN_AMOUNT_SUFFIX)))).replace("\n", " ")
				box.add_child(Uw2WorkbenchShell.make_speech_box(ask))
				var row := HBoxContainer.new(); row.add_theme_constant_override("separation", 10)
				var sell_btn := Button.new(); sell_btn.text = "卖出 (%s 金币)" % Uw2WorkbenchShell.fmt_num(active_p); Uw2WorkbenchShell.style_btn(sell_btn, true)
				sell_btn.disabled = not eq and int(item.get("power", 0)) != 0 and not block.is_empty()
				sell_btn.pressed.connect(func() -> void:
					if eq: state["notice"] = b.cap_msg(0x14D); render_fn[0].call(); return
					if int(item.get("power", 0)) == 0: state["notice"] = b.cap_msg(0x3A1); render_fn[0].call(); return
					if not block.is_empty(): state["notice"] = block; render_fn[0].call(); return
					var removed := false
					for i in range(Uw2Flags.INV_SLOTS):
						if st.inventory(i) != null and int(st.inventory(i)) == it:
							st.set_inventory(i, null); removed = true; break
					if not removed:
						render_fn[0].call(); return
					b.money = b.money + active_p; state["haggle"] = {}
					if on_panels.is_valid(): on_panels.call()
					state["notice"] = "%s  +%s 金币" % [nm, Uw2WorkbenchShell.fmt_num(active_p)]; render_fn[0].call()
				)
				row.add_child(sell_btn)
				if not eq and int(item.get("power", 0)) != 0 and int(hag.get("it", -1)) != it:
					var hb := Button.new(); hb.text = "议价"; Uw2WorkbenchShell.style_btn(hb)
					hb.pressed.connect(func() -> void:
						var hstats: Array = st.hero_person().get("stats", [])
						var luk := int(hstats[7]) if hstats.size() > 7 else 50
						var s6 := int(hstats[6]) if hstats.size() > 6 else 50
						if b.rng.random(100) <= luk:
							state["haggle"] = {"it": it, "price": Uw2Economy.calc_item_haggle_sell_price(base_p, s6), "accepted": true}
							state["notice"] = ""
						else:
							state["haggle"] = {"it": it, "price": base_p, "accepted": false}
							state["notice"] = "抱歉，这件物品实在不能再加价了。"
						render_fn[0].call()
					)
					row.add_child(hb)
				box.add_child(row)
		rp["root"].add_child(ab["panel"])
		split.add_child(lp["root"]); split.add_child(rp["root"])
		shell.body_vbox.add_child(split)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell
