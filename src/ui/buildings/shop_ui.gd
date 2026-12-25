class_name Uw2ShopUI
extends RefCounted
## Item shop UI — 道具店单页买卖合一工作台（左随身物品 / 右本店商品 / 下物品详情与交易）

static func run_item_shop(parent: Control, b: Uw2BuildingsLogic, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var art_url := b.building_art_url(9)
	var shell := Uw2WorkbenchShell.new("%s · 道具店" % port_name, "wide", "")
	shell.set_banner_visible(false)
	var money_pill := shell.add_header_pill("")
	var init_greet := b.cap_msg(0x2FC if b.is_night_market() else 0xEB)
	var state := {
		"side": "shop", "sel_shop": 0, "sel_inv": 0,
		"lead_speech": init_greet, "receipt": "", "haggle": {},
	}
	var item_cats := Uw2NameItems.item_category_items()

	var is_owned_non_tool := func(it: int) -> bool:
		var item := st.get_item(it)
		if (int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]) >= Uw2Flags.ItemKind["SURVEY"]:
			return false
		return Uw2WorldHelpers.inventory_items(st).has(it)

	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.set_toast(str(state["receipt"]), true)
		shell.clear_body()

		var shop_ids: Array[int] = b.shop_items()
		var inv_ids: Array[int] = Uw2WorldHelpers.inventory_items(st)
		if int(state["sel_shop"]) >= shop_ids.size(): state["sel_shop"] = maxi(0, shop_ids.size() - 1)
		if int(state["sel_inv"]) >= inv_ids.size(): state["sel_inv"] = maxi(0, inv_ids.size() - 1)
		if str(state["side"]) == "shop" and shop_ids.is_empty() and not inv_ids.is_empty(): state["side"] = "inv"
		if str(state["side"]) == "inv" and inv_ids.is_empty() and not shop_ids.is_empty(): state["side"] = "shop"
		var active_side := str(state["side"])

		# 1. 顶部引导卡
		shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(art_url, str(state["lead_speech"])))

		# 2. 上半双栏：左 随身物品 / 右 本店商品
		var compact_shop := Uw2WorkbenchShell.is_compact_viewport(shell)
		shell.body_vbox.add_theme_constant_override("separation", 6 if compact_shop else 10)
		var split := Uw2WorkbenchShell.make_split(0.5)
		split.size_flags_vertical = Control.SIZE_EXPAND_FILL

		var select_item := func(side: String, index: int) -> void:
			state["side"] = side
			state["sel_" + side] = index
			state["haggle"] = {}
			state["lead_speech"] = init_greet
			state["receipt"] = ""
			render_fn[0].call()

		for side in ["inv", "shop"]:
			var inventory: bool = side == "inv"
			var ids := inv_ids if inventory else shop_ids
			var title := "随身物品 (%d/%d)" % [ids.size(), Uw2Flags.INV_SLOTS] if inventory else "本店商品 (%d)" % ids.size()
			var pane := Uw2WorkbenchShell.make_titled_panel(title, null, false, 6)
			pane["panel"].size_flags_stretch_ratio = 0.5
			split.add_child(pane["panel"])
			if ids.is_empty():
				pane["box"].add_child(Uw2WorkbenchShell.make_empty_box(b.cap_msg(0xF3) if inventory else "暂无商品"))
				continue
			var grid := Uw2WorkbenchShell.make_shop_grid(pane["box"], pane["body_pad"], compact_shop)
			for i in range(ids.size()):
				var it := ids[i]
				var item := st.get_item(it)
				var price_base := int(item.get("priceDiv100", 0))
				var price := Uw2Economy.calc_item_sell_base_price(price_base) if inventory else Uw2Economy.calc_item_buy_price(price_base)
				var flags := int(item.get("kindFlags", 0))
				var equipped := (flags & Uw2Flags.ItemFlag["EQUIPPED"]) != 0
				var owned: bool = not inventory and is_owned_non_tool.call(it)
				var unsellable := inventory and int(item.get("power", 0)) == 0
				var kind := flags & Uw2Flags.ItemFlag["KIND_MASK"]
				var category := str(item_cats[kind]) if kind >= 0 and kind < item_cats.size() else ""
				var url := b.art.item_url(int(item.get("icon", 0)))
				var texture := Uw2Assets.load_texture(url) if not url.is_empty() else null
				grid.add_child(Uw2WorkbenchShell.make_shop_card(
					texture, Uw2TextUtil.clean_text(str(item.get("name", ""))), Uw2Theme.INK_DARK,
					"已装备" if equipped else ("已持有" if owned else ""), "ok" if equipped else "",
					category, Uw2Theme.INK_MUTED,
					"不可出售" if unsellable else "%s 金币" % Uw2WorkbenchShell.fmt_num(price),
					Uw2Theme.NOTICE_DANGER_TITLE if unsellable else Uw2Theme.SECTION_GOLD,
					active_side == side and i == int(state["sel_" + side]), select_item.bind(side, i), compact_shop
				))
			Uw2WorkbenchShell.pad_shop_grid(grid, 6 if compact_shop else 8, compact_shop)
		shell.body_vbox.add_child(split)

		# 3. 底栏：横贯全宽的物品详情与买卖操作区
		var tags := HBoxContainer.new()
		tags.add_theme_constant_override("separation", 6)
		var detail_tp := Uw2WorkbenchShell.make_titled_panel("物品详情", tags, true, 6)
		var detail_panel: PanelContainer = detail_tp["panel"]
		detail_panel.size_flags_vertical = Control.SIZE_SHRINK_END
		var dbox: VBoxContainer = detail_tp["box"]

		var active_ids: Array[int] = shop_ids if active_side == "shop" else inv_ids
		var active_idx := int(state["sel_" + active_side])
		if active_ids.is_empty():
			dbox.add_child(Uw2WorkbenchShell.make_empty_box("—"))
		else:
			var it := active_ids[active_idx]
			var item := st.get_item(it)
			var nm := Uw2TextUtil.clean_text(str(item.get("name", "")))
			var k := int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
			var pwr := int(item.get("power", 0))
			var eq := (int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0
			var owned: bool = active_side == "shop" and is_owned_non_tool.call(it)
			var img_url := b.art.item_url(int(item.get("icon", 0)))

			if k >= 0 and k < item_cats.size(): tags.add_child(Uw2WorkbenchShell.make_pill(str(item_cats[k])))
			var grades := Uw2MenuItems.get_menu(Uw2Flags.MenuId["ITEM_GRADES"])
			if k <= 3 and grades.size() >= 5:
				@warning_ignore("integer_division")
				var g_i := 4 if pwr >= 35 else clampi(int((pwr - 5) / 6), 0, 4)
				tags.add_child(Uw2WorkbenchShell.make_pill("攻击力 %s" % Uw2TextUtil.clean_text(str(grades[g_i])), "gold"))
			elif k == 6 and grades.size() >= 5:
				@warning_ignore("integer_division")
				var g_i := 4 if pwr > 40 else clampi(int((pwr - 10) / 10), 0, 4)
				tags.add_child(Uw2WorkbenchShell.make_pill("防御力 %s" % Uw2TextUtil.clean_text(str(grades[g_i])), "gold"))
			if eq: tags.add_child(Uw2WorkbenchShell.make_pill("已装备", "ok"))
			elif owned: tags.add_child(Uw2WorkbenchShell.make_pill("已持有"))
			if active_side == "inv" and pwr == 0: tags.add_child(Uw2WorkbenchShell.make_pill("不可出售", "err"))

			var row := HBoxContainer.new()
			row.add_theme_constant_override("separation", 8 if compact_shop else 12)
			row.alignment = BoxContainer.ALIGNMENT_CENTER
			if compact_shop:
				Uw2WorkbenchShell._set_panel_padding(detail_tp["body_pad"], Vector2i(8, 5))
			if not img_url.is_empty():
				var tex := Uw2Assets.load_texture(img_url)
				if tex != null:
					var ic_sz := Vector2(38, 38) if compact_shop else Vector2(64, 64)
					var imf := Uw2Theme.make_framed_image(tex, ic_sz, 2, 2, Uw2Theme.GOLD_MID, Uw2Theme.NAVY_PANEL, TextureRect.STRETCH_KEEP_ASPECT_COVERED, 0)
					imf["frame"].size_flags_vertical = Control.SIZE_SHRINK_CENTER
					row.add_child(imf["frame"])

			var info_col := VBoxContainer.new()
			info_col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			info_col.add_theme_constant_override("separation", 2 if compact_shop else 3)
			var tl := Uw2Theme.make_label(nm, 13 if compact_shop else 15, true, Uw2Theme.INK_DARK)
			info_col.add_child(tl)
			var raw_d := Uw2ColonyAssets.item_description(st, b.gaiden_assets, it).strip_edges()
			if not raw_d.is_empty():
				var dl := Uw2Theme.make_label(raw_d, 11 if compact_shop else 12, false, Uw2Theme.INK_MUTED)
				dl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				if compact_shop:
					dl.max_lines_visible = 2
					dl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
				info_col.add_child(dl)
			row.add_child(info_col)

			var trade := VBoxContainer.new()
			trade.custom_minimum_size.x = 148 if compact_shop else 210
			trade.add_theme_constant_override("separation", 4 if compact_shop else 7)
			var act_col := HBoxContainer.new()
			act_col.add_theme_constant_override("separation", 8)
			act_col.alignment = BoxContainer.ALIGNMENT_END
			if active_side == "shop":
				var price := Uw2Economy.calc_item_buy_price(int(item.get("priceDiv100", 0)))
				var full := inv_ids.size() >= Uw2Flags.INV_SLOTS
				var buy_btn := Button.new()
				trade.add_child(Uw2WorkbenchShell.make_kv_row("买价", "%s 金币" % Uw2WorkbenchShell.fmt_num(price), Uw2Theme.SECTION_GOLD))
				buy_btn.text = "购买"
				Uw2WorkbenchShell.style_btn(buy_btn, true)
				buy_btn.pressed.connect(func() -> void:
					state["receipt"] = ""
					if b.money == 0: state["lead_speech"] = b.cap_msg(0xEC); render_fn[0].call(); return
					if full: state["lead_speech"] = b.cap_msg(0xED); render_fn[0].call(); return
					if owned: state["lead_speech"] = b.cap_msg(0x14C); render_fn[0].call(); return
					if price > b.money: state["lead_speech"] = b.cap_msg(0xEF); render_fn[0].call(); return
					b.money = b.money - price
					for i in range(Uw2Flags.INV_SLOTS):
						if st.inventory(i) == null: st.set_inventory(i, it); break
					if on_panels.is_valid(): on_panels.call()
					state["lead_speech"] = b.cap_msg(0xF2)
					state["receipt"] = ""
					render_fn[0].call()
				)
				act_col.add_child(buy_btn)
			else:
				var base_p := Uw2Economy.calc_item_sell_base_price(int(item.get("priceDiv100", 0)))
				var hag: Dictionary = state["haggle"]
				var active_p := int(hag["price"]) if (int(hag.get("it", -1)) == it and bool(hag.get("accepted", false))) else base_p
				var room := maxi(0, Uw2Flags.MAX_CASH - b.money)
				var block := "本店不收购此道具。" if active_p <= 0 else ("" if active_p <= room else ("持有现金已达上限，暂时无法卖出。" if room <= 0 else "钱包还能收取 %s 金币，不足以收取全部卖价。" % Uw2WorkbenchShell.fmt_num(room)))
				if not eq and pwr != 0 and int(hag.get("it", -1)) != it:
					var hb := Button.new()
					hb.text = "议价"
					Uw2WorkbenchShell.style_btn(hb)
					hb.pressed.connect(func() -> void:
						var hstats: Array = st.hero_person().get("stats", [])
						var luk := int(hstats[7]) if hstats.size() > 7 else 50
						var s6 := int(hstats[6]) if hstats.size() > 6 else 50
						if b.rng.random(100) <= luk:
							var np := Uw2Economy.calc_item_haggle_sell_price(base_p, s6)
							state["haggle"] = {"it": it, "price": np, "accepted": true}
							state["lead_speech"] = (b.cap_msg(Uw2MessageId.ITEM_BARGAIN_ACCEPTED) + "%d" % np + b.cap_msg(Uw2MessageId.BARGAIN_AMOUNT_SUFFIX)).replace("\n", " ")
						else:
							state["haggle"] = {"it": it, "price": base_p, "accepted": false}
							state["lead_speech"] = init_greet
						render_fn[0].call()
					)
					act_col.add_child(hb)
				var sell_btn := Button.new()
				sell_btn.text = "卖出"
				if pwr == 0:
					trade.add_child(Uw2WorkbenchShell.make_kv_row("交易状态", "不可出售", Uw2Theme.DANGER_RED))
				else:
					trade.add_child(Uw2WorkbenchShell.make_kv_row("基础卖价", "%s 金币" % Uw2WorkbenchShell.fmt_num(base_p)))
					if active_p != base_p:
						trade.add_child(Uw2WorkbenchShell.make_kv_row("议价后", "%s 金币" % Uw2WorkbenchShell.fmt_num(active_p), Uw2Theme.SECTION_GOLD))
					if not eq and not block.is_empty():
						trade.add_child(Uw2WorkbenchShell.make_prose_line(block))
				Uw2WorkbenchShell.style_btn(sell_btn, true)
				sell_btn.disabled = not eq and pwr != 0 and not block.is_empty()
				sell_btn.pressed.connect(func() -> void:
					if eq: state["lead_speech"] = b.cap_msg(0x14D); render_fn[0].call(); return
					if pwr == 0: state["lead_speech"] = b.cap_msg(0x3A1); render_fn[0].call(); return
					if not block.is_empty(): state["lead_speech"] = block; render_fn[0].call(); return
					var removed := false
					for i in range(Uw2Flags.INV_SLOTS):
						if st.inventory(i) != null and int(st.inventory(i)) == it:
							st.set_inventory(i, null); removed = true; break
					if not removed: render_fn[0].call(); return
					b.money = b.money + active_p; state["haggle"] = {}
					if on_panels.is_valid(): on_panels.call()
					state["lead_speech"] = b.cap_msg(0xF8)
					state["receipt"] = "%s  +%s 金币" % [nm, Uw2WorkbenchShell.fmt_num(active_p)]
					render_fn[0].call()
				)
				act_col.add_child(sell_btn)
			trade.add_child(act_col)
			dbox.add_child(Uw2WorkbenchShell.make_detail_row(row, trade))

		shell.body_vbox.add_child(detail_panel)

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell
