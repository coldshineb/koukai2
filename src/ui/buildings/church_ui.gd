class_name Uw2ChurchUI
extends RefCounted
## Church UI

static func run_church(parent: Control, b: Uw2BuildingsLogic, base: int, on_panels: Callable) -> Uw2WorkbenchShell:
	var st := b.st
	var port_name := Uw2TextUtil.clean_text(str(st.port(b.port_id).get("name", "")))
	var art_url := b.building_art_url(10)
	var shell := Uw2WorkbenchShell.new("%s · %s" % [port_name, "清真寺" if b.mosque != 0 else "教会"], "wide", "")
	var money_pill := shell.add_header_pill("")
	shell.set_banner_visible(false)
	var greeting := b.cap_msg(base + 0x5B)
	var state := {"amt": 0, "notice": greeting}
	var render_fn := [Callable()]
	shell.bind_cleanup(render_fn)
	render_fn[0] = func() -> void:
		Uw2WorkbenchShell.set_header_pill(money_pill, Uw2WorkbenchShell.fmt_money_pill(b.money))
		shell.clear_body()
		shell.body_vbox.add_child(Uw2WorkbenchShell.make_lead_card(art_url, state["notice"]))
		var cards := HBoxContainer.new()
		cards.add_theme_constant_override("separation", 12)
		shell.body_vbox.add_child(cards)
		var worship := Uw2WorkbenchShell.make_action_box()
		worship["panel"].size_flags_stretch_ratio = 0.25
		worship["box"].alignment = BoxContainer.ALIGNMENT_CENTER
		var pray := Uw2WorkbenchShell.make_action_button("礼拜")
		pray.pressed.connect(func() -> void:
			if b.worship != 0:
				var stats: Array = st.hero_person().get("stats", [])
				if stats.size() > 7:
					stats[7] = mini(100, int(stats[7]) + b.rng.random(2))
				b.worship = 0
			state["notice"] = b.cap_msg(base + 0x5C)
			render_fn[0].call()
		)
		pray.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
		worship["box"].add_child(pray)
		cards.add_child(worship["panel"])

		var offering := Uw2WorkbenchShell.make_action_box()
		var box: VBoxContainer = offering["box"]
		state["amt"] = mini(int(state["amt"]), b.money)
		var quick := [["清空", 0], ["+100", 100], ["+1,000", 1000], ["全部", b.money]]
		box.add_child(Uw2WorkbenchShell.make_amount_control(state["amt"], b.money, quick, func(v: int) -> void: state["amt"] = v))
		var donate := Uw2WorkbenchShell.make_action_button("赠献")
		donate.pressed.connect(func() -> void:
			var amt := int(state["amt"])
			if amt <= 0 or amt > b.money:
				return
			@warning_ignore("integer_division")
			var ratio := int(b.money / amt)
			state["notice"] = b.cap_msg(base + 0x5E if ratio > 10 else base + 0x5F)
			if ratio <= 10 and amt >= (b.rng.random(5) + 1) * 100:
				var stats: Array = st.hero_person().get("stats", [])
				if stats.size() > 7:
					stats[7] = mini(100, int(stats[7]) - ratio + 11)
			b.money -= amt
			state["amt"] = 0
			if on_panels.is_valid():
				on_panels.call()
			render_fn[0].call()
		)
		donate.size_flags_horizontal = Control.SIZE_SHRINK_END
		box.add_child(donate)
		cards.add_child(offering["panel"])

	shell.set_callbacks(func() -> void: shell.close(); if on_panels.is_valid(): on_panels.call())
	parent.add_child(shell)
	render_fn[0].call()
	return shell
