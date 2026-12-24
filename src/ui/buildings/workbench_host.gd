class_name Uw2WorkbenchHost
extends RefCounted
## Orchestrates all 12 Port Workbenches, entry guards, post-action dialogues, and Global Modals.
## Matches {buildings.

var host_ui: Control
var st: Uw2GameState
var art: Uw2ArtRegistry
var msg: Uw2Messages
var audio: Uw2AudioManager
var rng: Uw2Rng
var gaiden_assets: Uw2GaidenAssets
var port_scene: Uw2PortScene
var sea_scene: Uw2SeaScene = null
var story_host: Uw2StoryHost
var on_panels: Callable
var on_advance_time: Callable
var on_sail_away: Callable

var b: Uw2BuildingsLogic
var ex: Uw2BuildingsExtra
var cmd: Uw2CommandsLogic
var active_shell: Uw2WorkbenchShell = null
var slept_at_inn: bool = false

func _init(
	p_host_ui: Control,
	p_st: Uw2GameState,
	p_art: Uw2ArtRegistry,
	p_msg: Uw2Messages,
	p_audio: Uw2AudioManager,
	p_rng: Uw2Rng,
	p_ga: Uw2GaidenAssets,
	p_ps: Uw2PortScene,
	p_sh: Uw2StoryHost,
	p_on_panels: Callable,
	p_on_advance_time: Callable,
	p_on_sail_away: Callable = Callable()
) -> void:
	host_ui = p_host_ui
	st = p_st
	art = p_art
	msg = p_msg
	audio = p_audio
	rng = p_rng
	gaiden_assets = p_ga
	port_scene = p_ps
	story_host = p_sh
	on_panels = p_on_panels
	on_advance_time = p_on_advance_time
	on_sail_away = p_on_sail_away

	b = Uw2BuildingsLogic.new(st, st.globals(), msg, art, gaiden_assets, rng, port_scene)
	b.story_host = story_host
	ex = Uw2BuildingsExtra.new(b)
	cmd = Uw2CommandsLogic.new(b)

func _wait_shell_closed(sh: Uw2WorkbenchShell) -> void:
	if sh == null:
		return
	active_shell = sh
	await sh.closed_modal
	if active_shell == sh:
		active_shell = null

func open_global_modal(kind: String, initial_tab: int = 0) -> void:
	match kind:
		"lord":
			await _wait_shell_closed(Uw2LordModal.run_lord(host_ui, cmd, on_panels))
		"info":
			await _wait_shell_closed(Uw2InfoModal.run_info_hub(host_ui, cmd, on_panels, initial_tab))
		"manage":
			await _wait_shell_closed(Uw2FleetHubModal.run_fleet_hub(host_ui, cmd, on_panels, initial_tab))
		"belongings":
			await _wait_shell_closed(Uw2BelongingsModal.run_belongings(host_ui, cmd, on_panels))
		"map":
			var at_sea := st.get_global("port", null) == null
			var m_opts := {"zoom": false}
			if at_sea and sea_scene != null and sea_scene.can_delegate():
				m_opts["can_delegate"] = true
				m_opts["on_delegate_port"] = func(pid: int) -> void:
					if sea_scene.delegate_to_port(pid):
						sea_scene.sea_paused = false
						if on_panels.is_valid(): on_panels.call()
			await _wait_shell_closed(Uw2MapModal.run_map(host_ui, cmd, on_panels, m_opts))
		"tutorial":
			await _wait_shell_closed(Uw2TutorialModal.run_tutorial(host_ui, on_panels))

func _building_tex(kind: int) -> Texture2D:
	var u := b.building_art_url(kind)
	return art.get_texture(u) if not u.is_empty() else null

func _show_dlg(speaker: String, text: String, kind: int = -1, pid: int = -1, custom_tex: Texture2D = null) -> void:
	var tex: Texture2D = null
	var is_bld := false
	if custom_tex != null:
		tex = custom_tex
	elif pid >= 0:
		tex = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(st.person(pid)), st.is_gaiden, pid)
	elif kind >= 0:
		tex = _building_tex(kind)
		is_bld = true
	await story_host.prompt_dialog(speaker, text, tex, is_bld)

func _check_hostile_refused(kind: int) -> bool:
	var g := st.globals()
	var P := b.port_id
	var p := st.port(P)
	var owner := int(p.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	var hd := st.get_hero_data()
	var cs_arr: Variant = hd.get("countryStanding", [])
	var standing := int(cs_arr[owner]) if (cs_arr is Array and owner >= 0 and owner < cs_arr.size()) else 0
	var hero := st.hero_person()
	var hero_nat := int(hero.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	var disguised: bool = owner == 2 and Uw2WorldHelpers.is_miranda_ottoman_disguised(st)
	if kind == 2 and (int(g.get("dailyFlags", 0)) & Uw2Flags.DailyFlag["SHIPYARD_ANGRY"]) != 0:
		await _show_dlg(b.building_label(2), b.cap_msg(0xF9), 2)
		return true
	if kind == 10:
		var is_m := b.colony_church()
		if not is_m and hero_nat == 2:
			await _show_dlg(b.building_label(10), b.cap_msg(0x5A), 10)
			return true
		if is_m and hero_nat != 2:
			await _show_dlg(b.building_label(10), b.cap_msg(0x322), 10)
			return true
	if not (kind in [5, 7, 3, 10]) and owner != 6 and not disguised and standing < 80:
		var crew_id := st.hero_id()
		for i in range(1, Uw2Flags.PARTY_SLOTS):
			var cid: Variant = st.party_crew(i)
			if cid == null:
				continue
			var cp := st.person(int(cid))
			if int(cp.get("role", 0)) >= 1 and int(cp.get("role", 0)) <= 3:
				crew_id = int(cid)
				break
		var crew_name := Uw2TextUtil.clean_text(str(st.person(crew_id).get("givenName", "")))
		if rng.random(3) == 0 and rng.random(100) > standing + 20:
			await _show_dlg(crew_name, b.cap_msg(Uw2MessageId.SUSPICIOUS_PEOPLE_APPROACH), kind, crew_id)
			var fam := Uw2TextUtil.clean_text(str(hero.get("familyName", "")))
			await _show_dlg(b.building_label(kind), b.cap_msg(0x348, [fam]), kind)
			var stats: Array = hero.get("stats", [])
			var s5 := int(stats[5]) if stats.size() > 5 else 50
			var blv := int(hero.get("battleLevel", 1))
			var strength := s5 + int(float(blv * s5) / 100.0)
			var r := rng.random(150)
			var hid := st.hero_id()
			var hname := Uw2TextUtil.clean_text(str(hero.get("givenName", "")))
			if strength < r:
				await _show_dlg(hname, b.cap_msg(Uw2MessageId.SURROUNDED), kind, hid)
				await _show_dlg(b.building_label(kind), b.cap_msg(0x34D), kind)
				var cur_money := b.money
				b.money = maxi(0, cur_money - int(float(cur_money) * 3.0 / 4.0))
				if cs_arr is Array and owner >= 0 and owner < cs_arr.size():
					cs_arr[owner] = standing + 20
			else:
				await _show_dlg(hname, b.cap_msg(Uw2MessageId.REFUSE_CAPTURE), kind, hid)
				await _show_dlg(crew_name, b.cap_msg(Uw2MessageId.ESCAPED_CAPTURE), kind, crew_id)
			return true
		var nat_name := str(Uw2NameCatalog.COUNTRIES[owner]) if owner >= 0 and owner < Uw2NameCatalog.COUNTRIES.size() else ""
		await _show_dlg(crew_name, b.cap_msg(Uw2MessageId.HOSTILE_PORT_WARNING, [nat_name]), kind, crew_id)
	return false

func enter_building(kind: int) -> void:
	slept_at_inn = false
	if await _check_hostile_refused(kind):
		return

	match kind:
		0: # Market
			await _wait_shell_closed(Uw2MarketUI.run_market(host_ui, b, on_panels))
		8: # Bank
			await _wait_shell_closed(Uw2BankUI.run_bank(host_ui, b, on_panels))
		9: # ItemShop
			await _wait_shell_closed(Uw2ShopUI.run_item_shop(host_ui, b, on_panels))
		10: # Church / Mosque
			var is_mosque := 1 if b.colony_church() else 0
			b.mosque = is_mosque
			b.worship = 1
			await _wait_shell_closed(Uw2ChurchUI.run_church(host_ui, b, is_mosque * 712, on_panels))
		11: # Fortune
			await _wait_shell_closed(Uw2FortuneUI.run_fortune(host_ui, b, on_panels))
		4: # Inn
			rng.random(0x3FFF)
			await _run_inn_loop()
		7: # House
			var info := ex.find_house_noble()
			if info.is_empty():
				await _show_dlg(b.building_label(7), b.cap_msg(Uw2MessageId.HOUSE_LOCKED), 7)
				return
			while true:
				var pending_act := [{}]
				await _wait_shell_closed(Uw2HouseUI.run_house(host_ui, b, ex, info, on_panels, func(act: Dictionary): pending_act[0] = act))
				if str(pending_act[0].get("type", "")) == "world_map_story":
					var map_sh := Uw2WorkbenchShell.show_story_card(host_ui, art, "世界地图完成", str(pending_act[0].get("text", "")), 0x3F, "继续")
					await _wait_shell_closed(map_sh)
					if on_panels.is_valid(): on_panels.call()
					continue
				break
		6: # Office
			await _run_office_loop()
		5: # Palace
			await _run_palace_loop()
		1: # Tavern
			await _run_tavern_loop()
		2: # Shipyard
			await _run_shipyard_loop()
		3: # Wharf
			await _run_wharf_pre_checks()
			var depart_info := [{}]
			await _wait_shell_closed(Uw2WharfUI.run_wharf(host_ui, b, cmd, on_panels, func(days: int, apply_cb: Callable):
				depart_info[0] = {"days": days, "apply": apply_cb}
			))
			if not depart_info[0].is_empty():
				var apply_cb: Callable = depart_info[0]["apply"]
				if on_sail_away.is_valid():
					await on_sail_away.call(int(depart_info[0]["days"]), apply_cb)
				elif apply_cb.is_valid():
					apply_cb.call()
				if on_panels.is_valid():
					on_panels.call()

func _run_wharf_guards() -> void:
	##
	var t := int(st.get_global("time", 24))
	if not (t <= 18 or t >= 54):
		return
	if rng.random(3) != 0:
		return
	var nation := int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	if nation >= Uw2WorldHelpers.TOTAL_COUNTRIES:
		return
	@warning_ignore("integer_division")
	var fn := int(int(st.hero_person().get("fleet", 0)) / 10)
	var treaties: Array = st.country(nation).get("treaties", [])
	if fn < 0 or fn >= treaties.size() or (int(treaties[fn]) & Uw2Flags.TreatyFlag["BLOCKADE"]) == 0:
		return
	if b.port_scene == null:
		return
	var extra := 0
	for i in range(4):
		if i == 3:
			extra += 1
		var ent: Array[int] = b.port_scene.entrance(i + extra)
		var door_x := int(ent[0])
		var door_y := int(ent[1])
		var gy := b.port_scene.door_entry_y(door_y) + 1
		st.set_port_npc(4 + i, i, door_x + 2, gy)
		if i == 2:
			st.set_port_npc(4 + i, i, Uw2PortScene.PORT_NPC_HIDDEN, Uw2PortScene.PORT_NPC_HIDDEN)

func dismiss_mate(who: int) -> void:
	##
	for i in range(Uw2Flags.PARTY_SLOTS):
		if st.party_crew(i) != null and int(st.party_crew(i)) == who:
			st.set_party_crew(i, null)
			Uw2WorldHelpers.set_party_salary_unit(st, i, 0)
			break
	var p := st.person(who)
	p["role"] = 0
	p["fleet"] = Uw2Flags.PersonFleet["NONE"]
	p["stayPort"] = b.port_id

func _run_wharf_crew_demands() -> void:
	##
	for who_v in b.captain_candidates():
		var who := int(who_v)
		var p := st.person(who)
		if int(p.get("loyalty", 50)) >= 30:
			continue
		var temp_div := maxi(1, 4 - (int(p.get("flags", 0)) & Uw2Flags.PersonTrait["TEMPER_MASK"]))
		if rng.random(temp_div) != 0:
			continue
		for slot in range(Uw2Flags.PARTY_SLOTS):
			var pc: Variant = st.party_crew(slot)
			if pc == null or int(pc) != who:
				continue
			var unit := Uw2WorldHelpers.get_party_salary_unit(st, slot)
			if unit >= 19:
				continue
			var wname := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
			await _show_dlg(wname, b.cap_msg(Uw2MessageId.CREW_WANTS_TO_LEAVE), -1, who)
			var spk_id := Uw2WorldHelpers.pick_crew_speaker(st, [3, 4, 5, 2, 6])
			var spk_name := Uw2TextUtil.clean_text(str(st.person(spk_id).get("givenName", "")))
			var ask_txt := b.cap_msg(Uw2MessageId.CREW_ASKS_TO_STAY) if spk_id == who else b.cap_msg(Uw2MessageId.CONFIRM_RETAIN_CREW, [wname])
			if await _confirm_dlg(spk_name, ask_txt, spk_id):
				if await _confirm_dlg(wname, b.cap_msg(Uw2MessageId.CREW_REQUESTS_RAISE, [(unit + 1) * 10]), who):
					Uw2WorldHelpers.set_party_salary_unit(st, slot, unit + 1)
					p["loyalty"] = 30
					continue
			dismiss_mate(who)
			if on_panels.is_valid(): on_panels.call()

func _run_wharf_pre_checks() -> void:
	##
	if b.port_id >= Uw2WorldHelpers.NORMAL_PORTS and b.port_id < Uw2WorldHelpers.TOTAL_PORTS:
		return
	_run_wharf_guards()
	await _run_wharf_crew_demands()
	var g := st.globals()
	var w := Uw2StoryBusiness.get_work_state(st)
	var hero := st.hero_person()
	var port_nat := int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	var hero_nat := int(hero.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	if int(g.get("commonChap", 0)) == 0 and (bool(w.get("commissionFameEligible", false)) or bool(w.get("royalRequestPending", false))) and not bool(w.get("royalAudienceStarted", false)) and port_nat == hero_nat:
		var s := b.cap_msg(0x199) + b.cap_msg(Uw2MessageId.KING_MANUEL + hero_nat) + b.cap_msg(Uw2MessageId.SEEKING_HERO_SUFFIX)
		await _show_dlg(b.building_label(3), s, 3)
		Uw2StoryProgress.write_story_flag(st.runtime()["story"]["common"], "chapter.royalRequestPending", true)

func _run_inn_loop() -> void:
	var inn_persist := {}
	while true:
		var act_box := [{}]
		await _wait_shell_closed(Uw2InnUI.run_inn(host_ui, b, ex, cmd, on_panels, func(act: Dictionary): act_box[0] = act, inn_persist))
		var act: Dictionary = act_box[0]
		if act.is_empty():
			break
		var typ := str(act.get("type", ""))
		if typ == "inn_sleep":
			var wake_hr := clampi(int(act.get("wakeHour", 8)), 0, 23)
			var cur_slot := int(st.get_global("time", 24))
			var wake_slot := wake_hr * 3
			var delta := (72 - cur_slot) + wake_slot
			var g := st.globals()
			g["dailyFlags"] = int(g.get("dailyFlags", 0)) | Uw2Flags.DailyFlag["SLEPT_AT_INN"]
			slept_at_inn = true
			story_host.screen_op(0)
			if audio != null:
				await audio.play_jingle_and_wait("res://bgm/gaiden/gd_inn_sleep.wav", 7.5)
			story_host.screen_op(1)
			if on_advance_time.is_valid():
				on_advance_time.call(delta)
			if on_panels.is_valid(): on_panels.call()
			break
		elif typ == "inn_talk":
			var pid := int(act.get("pid", 0))
			var mode := str(act.get("action", "info"))
			await _run_mate_chat_action(pid, mode, 0)

func _run_mate_story(pid: int, need_item: bool) -> int:
	## Returns -1 if no story action.
	if int(st.get_global("commonChap", 0)) == 0:
		return -1
	var w := Uw2StoryBusiness.get_work_state(st)
	if (int(w.get("targetPerson", 0)) & 0xFF) != pid:
		return -1
	var ev := int(w.get("curKind", 0))
	if ev == Uw2Flags.WorkKind["TREASURE_MAP"] and (not need_item or int(w.get("targetItemWord", 0)) != 0):
		await _run_quest_item(pid)
		return 1
	if Uw2StoryBusiness.is_pending_debtor(st, pid):
		return await _run_quest_reward(pid)
	return -1

func _run_quest_item(pid: int) -> void:
	##
	var w := Uw2StoryBusiness.get_work_state(st)
	var item := int(w.get("targetItem", 0))
	var map_id := Uw2Flags.ItemId["TREASURE_MAP_FIRST"] + item - Uw2Flags.ItemId["TREASURE_DISCOVERY_BASE"]
	if map_id < Uw2Flags.ItemId["TREASURE_MAP_FIRST"] or map_id > Uw2Flags.treasure_map_last(st.is_gaiden):
		return
	var is_office := pid < 0
	var bld_kind := 6 if is_office else -1
	var pname := b.building_label(6) if is_office else Uw2TextUtil.clean_text(str(st.person(pid).get("givenName", "")))
	for i in range(Uw2Flags.INV_SLOTS):
		var v: Variant = st.inventory(i)
		if v != null and (int(v) == map_id or int(v) == item):
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.MAP_ALREADY_PURCHASED), bld_kind, pid)
			return
	var it_name := Uw2TextUtil.clean_text(str(st.get_item(item).get("name", "")))
	await _show_dlg(pname, b.cap_msg(Uw2MessageId.MAP_SELLER_INTRODUCTION, [it_name]), bld_kind, pid)
	if not await _confirm_dlg(pname, b.cap_msg(Uw2MessageId.MAP_SALE_OFFER), pid, bld_kind):
		return
	if b.money < 1000:
		await _show_dlg(pname, b.cap_msg(Uw2MessageId.MAP_SALE_INSUFFICIENT_FUNDS), bld_kind, pid)
		return
	for i in range(Uw2Flags.INV_SLOTS):
		if st.inventory(i) == null:
			var site_id := int(st.get_item(map_id).get("power", 0))
			st.set_inventory(i, map_id)
			var site := st.discovery(site_id)
			site["flags"] = int(site.get("flags", 0)) | Uw2Flags.DiscoveryFlag["KNOWN"]
			b.money = b.money - 1000
			if on_panels.is_valid(): on_panels.call()
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.MAP_SALE_ACCEPTED), bld_kind, pid)
			return
	await _show_dlg(pname, b.cap_msg(Uw2MessageId.INVENTORY_FULL), bld_kind, pid)

func _run_quest_reward(pid: int) -> int:
	##
	if not Uw2StoryBusiness.is_pending_debtor(st, pid):
		return 1
	var w := Uw2StoryBusiness.get_work_state(st)
	var m_rec := st.person(pid)
	var h_rec := st.hero_person()
	var hid := st.hero_id()
	var hname := Uw2TextUtil.clean_text(str(h_rec.get("givenName", "")))
	var m_gn := Uw2TextUtil.clean_text(str(m_rec.get("givenName", "")))
	var m_fn := Uw2TextUtil.clean_text(str(m_rec.get("familyName", "")))
	await _show_dlg(hname, b.cap_msg(Uw2MessageId.DEBT_COLLECTION_INTRODUCTION, [m_gn, m_fn]), -1, hid)
	var n := int(w.get("rewardScale", 1))
	if 50000 * n > Uw2Flags.MAX_CASH - b.money:
		await _show_dlg(hname, "这笔欠款将超过现金上限。请先腾出足够的现金额度再来。", -1, hid)
		return 1
	var h_stats: Array = h_rec.get("stats", [])
	var luck := int(h_stats[7]) if h_stats.size() > 7 else 50
	var escaped := rng.random(100) > luck and rng.random(3) == 0
	if not escaped:
		if not Uw2StoryBusiness.receive_commission(st, 50000 * n):
			return 1
		Uw2StoryBusiness.set_common_progress(st, "contractSubject", 0)
		if on_panels.is_valid(): on_panels.call()
	if escaped:
		await _show_dlg(m_gn, b.cap_msg(Uw2MessageId.DEBTOR_ESCAPES), -1, pid)
	else:
		await _show_dlg(m_gn, b.cap_msg(Uw2MessageId.DEBT_PAID, [5 * n]), -1, pid)
	await _show_dlg(hname, b.cap_msg(0x265 if escaped else 0x266), -1, hid)
	if escaped:
		var sp: Variant = m_rec.get("stayPort", null)
		m_rec["stayPort"] = (rng.random(58) + 42) if (sp == null or int(sp) >= 42) else rng.random(42)
		return 0
	return 1

func _run_mate_chat_action(pid: int, action: String, strict: int) -> int:
	##:11-174.
	var p := st.person(pid)
	var pname := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
	var h := st.hero_person()
	var hid := st.hero_id()
	var hname := Uw2TextUtil.clean_text(str(h.get("givenName", "")))
	if action == "treat":
		var liq_k := int(st.get_port_economy(b.port_id).get("liquor", 0))
		var price := int(Uw2PortRules.LIQUOR_PRICES[liq_k]) if liq_k >= 0 and liq_k < Uw2PortRules.LIQUOR_PRICES.size() else 10
		if b.money < price:
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.INSUFFICIENT_GOLD), -1, pid)
			return 1
		b.money = b.money - price
		if on_panels.is_valid(): on_panels.call()
		var sc := await _run_mate_story(pid, true)
		if sc >= 0:
			return sc
		var same_temp := ((int(h.get("flags", 0)) ^ int(p.get("flags", 0))) & Uw2Flags.PersonTrait["TEMPER_MASK"]) == 0
		var mul := 3 if same_temp else 1
		var greet_id := (Uw2MessageId.BATTLE_PIRATE_DEMAND * b.aef0 + 0x2C) if same_temp else (Uw2MessageId.BATTLE_REJECT_PIRATE_DEMAND * b.aef0 + 0x2D)
		var warm := 2 if (int(p.get("flags", 0)) & Uw2Flags.PersonTrait["WARM"]) != 0 else 1
		p["loyalty"] = mini(warm * 6 * mul + int(p.get("loyalty", 0)), 100)
		await _show_dlg(pname, b.cap_msg(greet_id), -1, pid)
		var p_stats: Array = p.get("stats", [])
		var mx := 0; var best := 0
		for i in range(mini(5, p_stats.size())):
			if int(p_stats[i]) > mx:
				mx = int(p_stats[i]); best = i
		if int(p.get("loyalty", 0)) > 30 and mx > 75:
			var stat_names := Uw2NameItems.stat_items()
			var sn := str(stat_names[best]) if best < stat_names.size() else ""
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.FORMER_OCCUPATION) + b.cap_msg(Uw2MessageId.CONFIDENT_IN_SKILL, [sn]), -1, pid)
		return 1
	elif action == "info":
		var sc := await _run_mate_story(pid, false)
		if sc >= 0:
			return sc
		var q := mini(99, rng.random(8) + b.port_id)
		q = q - mini(rng.random(4), q)
		var found_rec: Dictionary = {}
		for i in range(Uw2WorldHelpers.TOTAL_PERSONS):
			var rec := st.person(i)
			var sp: Variant = rec.get("stayPort", null)
			if sp != null and int(sp) == q and (int(rec.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) != 0:
				found_rec = rec
				break
		var p_name := Uw2TextUtil.clean_text(str(st.port(q).get("name", "")))
		if q == b.port_id:
			var liq := b.liquor_name(int(st.get_port_economy(b.port_id).get("liquor", 0)))
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.ASK_LOCAL_INTEREST, [liq]), -1, pid)
		elif not found_rec.is_empty():
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.AVAILABLE_NAVIGATOR_AT_PORT, [p_name, Uw2TextUtil.clean_text(str(found_rec.get("familyName", "")))]), -1, pid)
		else:
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.NO_NAVIGATOR_AT_PORT, [p_name]), -1, pid)
		return 1
	elif action == "hire":
		var sc := await _run_mate_story(pid, false)
		if sc >= 0:
			return sc
		await _show_dlg(hname, b.cap_msg(Uw2MessageId.INVITE_NEXT_VOYAGE), -1, hid)
		if int(p.get("role", 0)) != 0:
			await _show_dlg(pname, b.cap_msg(0x31), -1, pid)
			return 1
		var free_slot := -1
		for i in range(Uw2Flags.PARTY_SLOTS):
			if st.party_crew(i) == null:
				free_slot = i
				break
		if free_slot < 0:
			await _show_dlg(pname, b.cap_msg(0x8C), -1, pid)
			return 1
		if strict != 0 and int(p.get("loyalty", 0)) <= 30:
			await _show_dlg(pname, b.cap_msg(0x8D), -1, pid)
			return 1
		var p_stats: Array = p.get("stats", [])
		var h_stats: Array = h.get("stats", [])
		var mx := 0; var best := 0
		for i in range(mini(7, p_stats.size())):
			if int(p_stats[i]) > mx:
				mx = int(p_stats[i]); best = i
		var worth := int(p_stats[best]) * (int(p.get("navLevel", 1)) + int(p.get("battleLevel", 1)))
		var hs_b := int(h_stats[best]) if best < h_stats.size() else 50
		var need := hs_b * (int(h.get("navLevel", 1)) + int(h.get("battleLevel", 1)))
		@warning_ignore("integer_division")
		need = need + int(need * int(st.get_hero_data().get("rank", 0)) / 10)
		if (rng.random(20) + worth) >= need:
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.RECRUITMENT_EXPERIENCE_TOO_LOW), -1, pid)
			return 1
		var r := rng.random(3)
		@warning_ignore("integer_division")
		var fee := mini(int(worth / 400) + r + 1, 20) * 10
		if not await _confirm_dlg(pname, b.cap_msg(Uw2MessageId.ASK_RECRUITMENT_SALARY, [fee]), pid):
			await _show_dlg(pname, b.cap_msg(Uw2MessageId.RECRUITMENT_REGRET), -1, pid)
			return 1
		Uw2WorldHelpers.enlist_crew(st, free_slot, pid)
		p["loyalty"] = mini(int(p.get("loyalty", 0)) + 10, 100)
		@warning_ignore("integer_division")
		Uw2WorldHelpers.set_party_salary_unit(st, free_slot, int(fee / 10))
		if on_panels.is_valid(): on_panels.call()
		await _show_dlg(pname, b.cap_msg(Uw2MessageId.RECRUITMENT_ACCEPTED), -1, pid)
		return 0
	return 1

func _run_tavern_rumor(heat: int) -> void:
	##
	var g := st.globals()
	var w := Uw2StoryBusiness.get_work_state(st)
	var eco := st.get_port_economy(b.port_id)
	var h := st.hero_person()
	var hd := st.get_hero_data()
	var kinds := Uw2MenuItems.get_menu(Uw2Flags.MenuId["NAVIGATOR_FAME_TYPES"])
	var fames := [int(hd.get("tradeFame", 0)), int(hd.get("pirateFame", 0)), int(hd.get("adventureFame", 0))]
	var fame := 0; var fame_kind := 0
	for i in range(3):
		if fames[i] > fame:
			fame_kind = i; fame = fames[i]
	var h_gn := Uw2TextUtil.clean_text(str(h.get("givenName", "")))
	var h_fn := Uw2TextUtil.clean_text(str(h.get("familyName", "")))
	var spk := "酒馆客人"
	var rtex := art.get_composed_portrait_texture(rng.random(7), rng.random(Uw2Flags.Portrait["PARTS_MASK"]) | Uw2Flags.Portrait["COMPOSED"])
	if fame < 1000:
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.THANK_FOR_DRINKS), -1, -1, rtex)
	elif fame < 5000:
		var fk := str(kinds[fame_kind]) if fame_kind < kinds.size() else ""
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.RECOGNIZE_FAMOUS_NAVIGATOR, [fk, h_gn, h_fn]), -1, -1, rtex)
	else:
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.THANK_FAMOUS_NAVIGATOR_FOR_DRINKS, [h_gn, h_fn]), -1, -1, rtex)

	var done := false
	if int(g.get("commonChap", 0)) != 0:
		done = await _run_rumor_story(spk, rtex)
	elif (bool(w.get("commissionFameEligible", false)) or bool(w.get("royalRequestPending", false))) and not bool(w.get("royalAudienceStarted", false)):
		var h_nat := int(h.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
		var s := b.cap_msg(Uw2MessageId.ROYAL_SUMMONS_RUMOR_PREFIX) + b.cap_msg(Uw2MessageId.KING_MANUEL + h_nat) + b.cap_msg(Uw2MessageId.SEEKING_HERO_SUFFIX)
		await _show_dlg(spk, s, -1, -1, rtex)
		Uw2StoryProgress.write_story_flag(st.runtime()["story"]["common"], "chapter.royalRequestPending", true)
		done = true

	if not done:
		var found := -1
		var h_stats: Array = h.get("stats", [])
		var luck := int(h_stats[7]) if h_stats.size() > 7 else 50
		if rng.random(200) < luck:
			for i in range(7):
				if rng.random(3) == 0:
					continue
				var pol := int(st.country(i).get("policy", 0))
				if pol == 3 or pol == 7:
					found = i
					break
		if found >= 0:
			await _show_dlg(spk, b.cap_msg(Uw2MessageId.HOWEVER) + b.cap_msg(Uw2MessageId.BEING_PURSUED, [b.nation_name(found)]), -1, -1, rtex)
		elif rng.random(maxi(1, 1300 - 12 * mini(100, heat))) > int(eco.get("commerce", 0)):
			await _run_rumor_port(spk, rtex)
		else:
			await _run_rumor_trade(spk, rtex)

func _run_rumor_story(spk: String, rtex: Texture2D = null) -> bool:
	var w := Uw2StoryBusiness.get_work_state(st)
	var ev := int(w.get("curKind", 0))
	var who := int(w.get("targetPerson", 0))
	var item := int(w.get("targetItemWord", 0))
	if ev == Uw2Flags.WorkKind["TREASURE_MAP"] and who != 0xFF:
		for i in range(Uw2Flags.INV_SLOTS):
			var v: Variant = st.inventory(i)
			if v != null and (int(v) == item - 10 or int(v) == item):
				return false
	if not ((ev == Uw2Flags.WorkKind["TREASURE_MAP"] and who != 0xFF) or Uw2StoryBusiness.is_pending_debtor(st, who)):
		return false
	if who % 3 != b.port_id % 3:
		return false
	var m_rec := st.person(who)
	var m_gn := Uw2TextUtil.clean_text(str(m_rec.get("givenName", "")))
	var m_fn := Uw2TextUtil.clean_text(str(m_rec.get("familyName", "")))
	var sp: Variant = m_rec.get("stayPort", null)
	if sp != null:
		var pr := st.port(int(sp))
		var pn := Uw2TextUtil.clean_text(str(pr.get("name", "")))
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.PERSON_AT_PORT, [m_gn, m_fn, pn]), -1, -1, rtex)
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.PORT_LOCATION_PREFIX, [pn]) + ex.lat_long_text(int(pr.get("x", 0)), int(pr.get("y", 0))) + b.cap_msg(Uw2MessageId.PORT_LOCATION_SUFFIX), -1, -1, rtex)
	else:
		var kinds := Uw2MenuItems.get_menu(Uw2Flags.MenuId["TAVERN_FLEET_KINDS"])
		var f := int(m_rec.get("fleet", 0))
		var r := f % 10
		@warning_ignore("integer_division")
		var ki := (int(r / 5) + 1) if r != 0 else 0
		@warning_ignore("integer_division")
		var nat := b.nation_name(int(f / 10))
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.PERSON_COMMANDS_FLEET, [m_gn, m_fn, nat, str(kinds[ki]) if ki < kinds.size() else ""]), -1, -1, rtex)
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.ASK_BARMAID_FOR_LOCATION), -1, -1, rtex)
	return true

func _run_rumor_port(spk: String, rtex: Texture2D = null) -> void:
	for _n in range(10):
		var a := rng.random(5)
		var dir_b := rng.random(2)
		if dir_b == 0 and a > b.port_id: continue
		if dir_b != 0 and a + b.port_id > 99: continue
		var q := (b.port_id + a) if dir_b != 0 else (b.port_id - a)
		if (int(st.port(q).get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) != 0:
			continue
		var pr := st.port(q)
		var eco := st.get_port_economy(q)
		var pn := Uw2TextUtil.clean_text(str(pr.get("name", "")))
		await _show_dlg(spk, b.cap_msg(Uw2MessageId.HOWEVER) + ex.lat_long_text(int(pr.get("x", 0)), int(pr.get("y", 0))) + b.cap_msg(Uw2MessageId.ASK_VISITED_PORT, [pn]), -1, -1, rtex)
		var sg: Variant = eco.get("specialtyGood", null)
		if sg != null:
			await _show_dlg(spk, b.cap_msg(Uw2MessageId.FAMOUS_PORT_PRODUCT, [b.goods_name(int(sg))]), -1, -1, rtex)
		else:
			await _show_dlg(spk, b.cap_msg(Uw2MessageId.VISIT_SUGGESTION), -1, -1, rtex)
		return

func _run_rumor_trade(spk: String, rtex: Texture2D = null) -> void:
	var g_id: Variant = null
	for _n in range(50):
		var cs := st.crew_slot(rng.random(10))
		var cg: Array = cs.get("cargoGoods", [])
		var k := rng.random(5)
		if k < cg.size() and cg[k] != null:
			g_id = int(cg[k])
			break
	if g_id == null:
		await _run_rumor_port(spk, rtex)
		return
	var top := 0; var best := 0
	for r in range(8):
		var rp := st.region_price(r)
		var sb: Array = rp.get("sellBase", [])
		var v := int(sb[int(g_id)]) if int(g_id) < sb.size() else 0
		if v > top and rng.random(8) != 0:
			top = v; best = r
	var s := b.cap_msg(Uw2MessageId.GOODS_PRICE_ADVICE_PREFIX, [b.goods_name(int(g_id))]) + b.cap_msg(Uw2MessageId.IBERIA_REGION + best) + b.cap_msg(Uw2MessageId.SUGGEST_SELLING_ELSEWHERE)
	await _show_dlg(spk, s, -1, -1, rtex)

func _confirm_dlg(speaker: String, text: String, pid: int = -1, building_kind: int = -1) -> bool:
	var tex: Texture2D = null
	var is_bld := false
	if pid >= 0:
		tex = art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(st.person(pid)), st.is_gaiden, pid)
	elif building_kind >= 0:
		var url := b.building_art_url(building_kind)
		if not url.is_empty():
			tex = art.get_texture(url)
			is_bld = true
	story_host.open_window(2)
	var card: Uw2DialogCard = story_host._active_pane()["card"]
	card.set_portrait(tex, is_bld)
	card.set_speaker(speaker)
	card.set_text(text)
	var ans := await story_host.confirm_yes_no()
	story_host.close_window(2)
	return ans

func _run_tavern_loop() -> void:
	var hero := st.hero_person()
	var h_stats: Array = hero.get("stats", [])
	@warning_ignore("integer_division")
	b.tv_a = int(int(h_stats[6]) / 3) if h_stats.size() > 6 else 10
	var girl_a := ex.tavern_girl_a()
	b.girl = ex.tavern_girl()
	var liq_idx := int(st.get_port_economy(b.port_id).get("liquor", 0))
	var drink_name := b.liquor_name(liq_idx)

	var wk_ev := Uw2StoryBusiness.get_work_state(st)
	var no_event := int(wk_ev.get("commonEvent", 0)) == 0 and int(wk_ev.get("heroEvent", 0)) == 0
	if no_event:
		if girl_a != 0:
			var bm0 := Uw2WorldHelpers.barmaid_by_ref(st, 1)
			var bm0_name := Uw2TextUtil.clean_text(str(bm0.get("name", "")))
			var bm0_tex := art.get_texture(art.portrait_url(0x61))
			var hero_given := Uw2TextUtil.clean_text(str(hero.get("givenName", "")))
			await story_host.prompt_dialog(bm0_name, b.cap_msg(0x11, [hero_given, drink_name]), bm0_tex, false)
		if b.girl != 0 and (int(hero.get("face", 0)) & Uw2Flags.PersonFace["FEMALE"]) != 0:
			var bmg := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
			var bmg_name := Uw2TextUtil.clean_text(str(bmg.get("name", "")))
			var bmg_tex := art.get_texture(art.portrait_url(ex.girl_face()))
			var qd_v: Variant = bmg.get("questDays", null)
			var q_ready := bmg.get("quest", null) != null and qd_v != null and int(qd_v) == 0
			await story_host.prompt_dialog(bmg_name, b.cap_msg(0x133 if q_ready else 0x134), bmg_tex, false)

	var tavern_persist := {}
	while true:
		var act_box := [{}]
		await _wait_shell_closed(Uw2TavernGambleUI.run_tavern(host_ui, b, ex, cmd, drink_name, on_panels, func(act: Dictionary): act_box[0] = act, tavern_persist))
		var act: Dictionary = act_box[0]
		if act.is_empty():
			break
		var typ := str(act.get("type", ""))
		if typ == "tavern_gamble":
			if b.money == 0:
				var rtex := art.get_composed_portrait_texture(rng.random(7), rng.random(Uw2Flags.Portrait["PARTS_MASK"]) | Uw2Flags.Portrait["COMPOSED"])
				await story_host.prompt_dialog("酒馆客人", b.cap_msg(Uw2MessageId.GAMBLING_INSUFFICIENT_FUNDS), rtex, false)
			else:
				await _wait_shell_closed(Uw2TavernGambleUI.run_gamble(host_ui, b, ex, on_panels, Callable()))
		elif typ == "tavern_drink":
			var r := int(act.get("rounds", 1))
			var pr := int(act.get("price", 0))
			var cost := r * pr
			if b.money < cost:
				await _show_dlg(b.building_label(1), b.cap_msg(Uw2MessageId.INSUFFICIENT_GOLD), 1)
			else:
				var eco_c := maxi(1, int(st.get_port_economy(b.port_id).get("commerce", 1)))
				@warning_ignore("integer_division")
				var heat := mini(100, int(r * 200 / eco_c))
				var hs_tv: Array = st.hero_person().get("stats", [])
				var charm_tv := int(hs_tv[6]) if hs_tv.size() > 6 else 50
				@warning_ignore("integer_division")
				b.tv_a = mini(100, int(heat * charm_tv / 10) + b.tv_a)
				b.money = b.money - cost
				if on_panels.is_valid(): on_panels.call()
				await _run_tavern_rumor(heat)
		elif typ == "tavern_talk":
			var pid := int(act.get("pid", 0))
			var sub := str(act.get("action", "info"))
			await _run_mate_chat_action(pid, sub, 1)

func _run_office_loop() -> void:
	while true:
		var act_box := [{}]
		await _wait_shell_closed(Uw2OfficePalaceUI.run_office(host_ui, b, ex, on_panels, func(act: Dictionary): act_box[0] = act))
		var act: Dictionary = act_box[0]
		if act.is_empty():
			break
		var typ := str(act.get("type", ""))
		if typ == "office_map":
			await _run_quest_item(-1)
		elif typ == "office_job":
			var idx := int(act.get("idx", 0))
			var wk2 := Uw2StoryBusiness.get_work_state(st)
			var offered: Array = wk2.get("offered", [])
			var picked_kind := int(offered[idx].get("kind", 0)) if idx < offered.size() else 0
			var picked_param := int(offered[idx].get("param", 0)) if idx < offered.size() else 0
			st.set_global("commonSec", picked_kind + 1)
			Uw2StoryBusiness.set_work_cur_param(st, picked_param)
			var sr: Uw2StoryRunner = b.port_scene.story_runner if b.port_scene != null else null
			if sr != null and sr.check_trigger(Uw2StoryAdapter.ENV_COMMON, b.port_id, 6):
				await sr.run_matched()
				st.set_global("commonChap", int(Uw2StoryBusiness.get_work_state(st).get("curKind", 0)))
			st.set_global("commonSec", 0)
			if on_panels.is_valid(): on_panels.call()

static func should_palace_arrest(p_st: Uw2GameState, nation: int, standing: int, roll: int) -> bool:
	if nation == 2 and Uw2WorldHelpers.is_miranda_ottoman_disguised(p_st):
		return false
	return standing <= 80 and roll > standing

func _run_palace_loop() -> void:
	var nation := ex.palace_nation()
	var hd := st.get_hero_data()
	var cs_arr: Variant = hd.get("countryStanding", [])
	var standing := int(cs_arr[nation]) if (cs_arr is Array and nation >= 0 and nation < cs_arr.size()) else 100
	var hero := st.hero_person()
	var hero_fam := Uw2TextUtil.clean_text(str(hero.get("familyName", "")))
	var hid := st.hero_id()
	var hname := Uw2TextUtil.clean_text(str(hero.get("givenName", "")))
	if should_palace_arrest(st, nation, standing, rng.random(100)):
		await _show_dlg(b.building_label(5), b.cap_msg(0x1BB, [hero_fam]), 5)
		var bal := b.bank_bal()
		var stats: Array = hero.get("stats", [])
		var stat5 := int(stats[5]) if stats.size() > 5 else 50
		var blv := int(hero.get("battleLevel", 1))
		@warning_ignore("integer_division")
		var a := int((blv * stat5) / 100) + stat5
		var r := rng.random(150)
		if a >= r:
			var crew_id := Uw2WorldHelpers.pick_crew_speaker(st, [3, 4, 5, 2, 6])
			if crew_id < 0 or crew_id >= Uw2WorldHelpers.TOTAL_PERSONS:
				crew_id = hid
			var crew_name := Uw2TextUtil.clean_text(str(st.person(crew_id).get("givenName", "")))
			await _show_dlg(hname, b.cap_msg(Uw2MessageId.CAPTURE_REFUSAL), 5, hid)
			await _show_dlg(crew_name, b.cap_msg(Uw2MessageId.CAPTURE_ESCAPE), 5, crew_id)
			return
		await _show_dlg(hname, b.cap_msg(Uw2MessageId.CAPTURE_DESPAIR), 5, hid)
		var king_rec := st.noble(nation + 10)
		var king_name := Uw2TextUtil.clean_text(str(king_rec.get("name", "")))
		if king_name.is_empty():
			king_name = b.building_label(5)
		var kurl := art.portrait_url(int(king_rec.get("portrait", 0)) & Uw2Flags.Portrait["ID_MASK"])
		var ktex := art.get_texture(kurl) if not kurl.is_empty() else _building_tex(5)
		var k_is_bld := kurl.is_empty()
		await story_host.prompt_dialog(king_name, b.cap_msg(0x1C1, [hero_fam]), ktex, k_is_bld)
		await story_host.prompt_dialog(king_name, b.cap_msg(0x1C2), ktex, k_is_bld)
		await story_host.prompt_dialog(king_name, b.cap_msg(0x1C3), ktex, k_is_bld)
		await story_host.prompt_dialog(king_name, b.cap_msg(0x1C4), ktex, k_is_bld)
		@warning_ignore("integer_division")
		b.money = int(b.money / 5)
		@warning_ignore("integer_division")
		var nb := bal + int((bal * 4) / -5)
		@warning_ignore("integer_division")
		var q := int(nb / 100)
		var g := st.globals()
		g["bankQuotient"] = q
		g["bankRem"] = nb - 100 * q
		if cs_arr is Array and nation >= 0 and nation < cs_arr.size():
			cs_arr[nation] = 100
		if on_panels.is_valid(): on_panels.call()
		return
	if int(hd.get("rank", 0)) == 0 and (int(hero.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]) != 6:
		var wk0 := Uw2StoryBusiness.get_work_state(st)
		if not ex.palace_same() or not (bool(wk0.get("royalRequestPending", false)) or bool(wk0.get("royalAudienceStarted", false))):
			await _show_dlg(b.building_label(5), b.cap_msg(0x54), 5)
			return
	while true:
		var act_box := [{}]
		await _wait_shell_closed(Uw2OfficePalaceUI.run_palace(host_ui, b, ex, on_panels, func(act: Dictionary): act_box[0] = act))
		var act: Dictionary = act_box[0]
		if act.is_empty():
			break
		if str(act.get("type", "")) == "palace_audience":
			var sr: Uw2StoryRunner = b.port_scene.story_runner if b.port_scene != null else null
			var wk := Uw2StoryBusiness.get_work_state(st)
			var chap := int(st.get_global("commonChap", 0))
			var intercepted := false
			if sr != null:
				if ex.palace_same() and chap == 0 and bool(wk.get("royalRequestPending", false)):
					st.set_global("commonChap", int(wk.get("royalChap", 0)))
					st.set_global("commonSec", 0)
					if sr.check_trigger(Uw2StoryAdapter.ENV_COMMON, b.port_id, 5):
						await sr.run_matched()
				if sr.check_trigger(Uw2StoryAdapter.ENV_HERO, b.port_id, 0x15):
					if await sr.run_matched() == 0:
						intercepted = true
				if not intercepted and sr.check_trigger(Uw2StoryAdapter.ENV_COMMON, b.port_id, 0x15):
					if await sr.run_matched() == 0:
						intercepted = true
			if not intercepted:
				if ex.palace_has_duke_ending():
					if story_host != null:
						await story_host.trigger_ending(Uw2Flags.EndingCode["RANK9"])
					return
				await _show_dlg(b.building_label(5), b.cap_msg(0x1C5, [hero_fam]), 5)
			if on_panels.is_valid(): on_panels.call()

func _run_shipyard_loop() -> void:
	while true:
		var act_box := [{}]
		await _wait_shell_closed(Uw2ShipyardUI.run_shipyard(host_ui, b, on_panels, func(act: Dictionary): act_box[0] = act))
		var act: Dictionary = act_box[0]
		if act.is_empty():
			break
		var typ := str(act.get("type", ""))
		if typ == "shipyard_kicked_out":
			await _show_dlg(b.building_label(2), b.cap_msg(0xC5), 2)
			break
		elif typ == "leftovers":
			var left: Dictionary = act.get("left", {})
			var lg: Array = left.get("goods", [])
			var la: Array = left.get("amt", [])
			if not lg.is_empty():
				await _wait_shell_closed(Uw2ShipyardParts.run_leftovers(host_ui, b, lg, la, on_panels))
			if (int(st.get_global("dailyFlags", 0)) & Uw2Flags.DailyFlag["SHIPYARD_ANGRY"]) != 0:
				break
