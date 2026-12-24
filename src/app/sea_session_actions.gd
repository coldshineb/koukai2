class_name Uw2SeaSessionActions
extends RefCounted
## Sea interactive command flows (land, survey, choose destination, scout, negotiate, battle)
## extracted from Uw2GameSession to keep session orchestration concise and cohesive.

static func crew_speaker_info(gs: Uw2GameSession) -> Dictionary:
	var cid := gs.sea_scene.crew_speaks_id()
	var crec := gs.game_state.person(cid)
	return {
		"id": cid,
		"name": Uw2TextUtil.clean_text(str(crec.get("givenName", ""))),
		"tex": gs.art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(crec), gs.game_state.is_gaiden, cid),
	}

static func handle_sea_land(gs: Uw2GameSession) -> void:
	var already := (int(gs.game_state.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0
	if not already:
		var cells := gs.sea_scene.get_landing_cells()
		if cells.is_empty():
			return
		var valid_idxs: Array[int] = []
		for i in range(cells.size()):
			if bool(cells[i].get("valid", false)):
				valid_idxs.append(i)
		var sel := -1
		if valid_idxs.size() == 1:
			sel = valid_idxs[0]
		else:
			gs._reset_movement_and_block_input()
			gs._story_busy = true
			gs.shell.auto_pause_depth += 1
			gs.world_hud.set_input_locked(true)
			sel = await gs.sea_stage.pick_landing_cell(cells, "请选择登陆地点")
			gs._story_busy = false
			gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
			gs.world_hud.set_input_locked(gs.story_host.is_locked() or gs._busy_modal)
		if sel < 0 or sel >= cells.size():
			gs.world_hud.sync()
			return
		var chosen: Dictionary = cells[sel]
		var res := gs.sea_scene.try_land_at(int(chosen["wx"]), int(chosen["wy"]))
		if bool(res.get("dock", false)):
			var dpid := gs.sea_scene.port_id_at(int(chosen["wx"]), int(chosen["wy"]))
			if dpid < 0:
				dpid = gs.sea_scene.nearby_dock_port()
			if dpid >= 0:
				var spk := crew_speaker_info(gs)
				var pname := Uw2TextUtil.clean_text(str(gs.game_state.port(dpid).get("name", "")))
				gs._story_busy = true
				if await gs._confirm_sea_dlg(str(spk["name"]), gs.messages.message_string(Uw2MessageId.CONFIRM_DOCK_AT_PORT, [pname]), spk["tex"]):
					gs.sea_scene.dock_at(dpid)
				gs._story_busy = false
			gs.world_hud.sync()
			return
		if not bool(res.get("ok", false)):
			var spk := crew_speaker_info(gs)
			gs._story_busy = true
			await gs.story_host.prompt_dialog(str(spk["name"]), gs.messages.message_string(Uw2MessageId.CANNOT_LAND), spk["tex"], false)
			gs._story_busy = false
			gs.world_hud.sync()
			return
		var spk := crew_speaker_info(gs)
		var lmsg := (gs.messages.message_string(Uw2MessageId.LAND_FROM_VILLAGE_PREFIX) if bool(res.get("has_discovery", false)) else "") + gs.messages.message_string(Uw2MessageId.CONFIRM_LANDING)
		gs._story_busy = true
		var ok_land := await gs._confirm_sea_dlg(str(spk["name"]), lmsg, spk["tex"])
		gs._story_busy = false
		if not ok_land:
			gs.game_state.globals()["discoveryId"] = null
			gs.world_hud.sync()
			return
	else:
		gs.sea_scene.prepare_landing()
	gs._reset_movement_and_block_input()
	gs._busy_modal = true
	gs.shell.auto_pause_depth += 1
	gs.world_hud.set_input_locked(true)
	var lsh := Uw2LandModal.run_land(gs, gs.sea_scene, func(): gs.world_hud.sync())
	await lsh.closed_modal
	gs._busy_modal = false
	gs._reset_movement_and_block_input()
	gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
	gs.world_hud.set_input_locked(gs.story_host.is_locked())
	gs.world_hud.sync()

static func handle_sea_survey(gs: Uw2GameSession) -> void:
	var cmd := Uw2CommandsLogic.new(gs.sea_scene.buildings)
	var best := cmd.find_best_survey_item()
	if best.is_empty():
		return
	var item_id := int(best["itemId"])
	var surveyor_pid := gs.game_state.hero_id()
	if not cmd.hero_has_survey_skill():
		var crew := Uw2WorldHelpers.party_members(gs.game_state)
		if not crew.is_empty():
			gs._story_busy = true
			await gs.story_host.prompt_dialog("", gs.messages.message_string(Uw2MessageId.CHOOSE_SURVEYOR), null, false)
			gs._story_busy = false
			while true:
				gs._reset_movement_and_block_input()
				gs._busy_modal = true
				gs.shell.auto_pause_depth += 1
				gs.world_hud.set_input_locked(true)
				var picked := [-1]
				var psh := Uw2PersonPickerModal.open(gs, cmd, "指派测量航海者", crew, func(pid: int) -> void: picked[0] = pid)
				await psh.closed_modal
				gs._busy_modal = false
				gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
				gs.world_hud.set_input_locked(gs.story_host.is_locked())
				if int(picked[0]) < 0:
					surveyor_pid = gs.game_state.hero_id()
					break
				if (int(gs.game_state.person(int(picked[0])).get("skills", 0)) & int(Uw2Flags.SkillFlag["SURVEY"])) != 0:
					surveyor_pid = int(picked[0])
					break
				gs._story_busy = true
				await gs.story_host.prompt_dialog("", gs.messages.message_string(Uw2MessageId.COMPANION_CANNOT_SURVEY), null, false)
				gs._story_busy = false
	var res := cmd.survey_with_person(item_id, surveyor_pid)
	var sp_id := int(res.get("speaker_id", -1))
	var sp_name := ""
	var ptex: Texture2D = null
	if sp_id >= 0:
		var srec := gs.game_state.person(sp_id)
		sp_name = Uw2TextUtil.clean_text(str(srec.get("givenName", "")))
		ptex = gs.art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(srec), gs.game_state.is_gaiden, sp_id)
	var lead_txt := str(res.get("lead_text", "")).strip_edges()
	var coords_txt := str(res.get("coords_text", res.get("text", "")))
	gs._story_busy = true
	if not lead_txt.is_empty():
		await gs.story_host.prompt_dialog(sp_name, lead_txt, ptex, false)
	await gs.story_host.prompt_dialog("", coords_txt, null, false)
	gs._story_busy = false
	gs.world_hud.sync()

static func handle_sea_choose_dest(gs: Uw2GameSession) -> void:
	if gs._is_input_locked() or not Uw2WorkbenchShell._modal_stack.is_empty():
		return
	if gs.game_state.get_global("port", null) != null:
		return
	if (int(gs.game_state.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		return
	var hfl := gs.sea_scene.hero_fl()
	var deleg := (int(gs.game_state.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["AUTO_MASK"]) != 0
	if not deleg:
		gs.game_state.set_global("seaFlags2", int(gs.game_state.get_global("seaFlags2", 0)) | Uw2Flags.SeaFlag2["STOPPED"])
		gs.world_hud.sync()
	gs._reset_movement_and_block_input()
	gs._story_busy = true
	gs.shell.auto_pause_depth += 1
	gs.world_hud.set_input_locked(true)
	var pt: Variant = await gs.sea_stage.pick_world_target(int(hfl.get("x", 0)), int(hfl.get("y", 0)), "" if deleg else "请指定目的地")
	gs._story_busy = false
	gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
	gs.world_hud.set_input_locked(gs.story_host.is_locked() or gs._busy_modal)
	if pt != null and pt is Vector2i:
		var pos: Vector2i = pt
		if not gs.sea_scene.can_delegate():
			var cid := gs.sea_scene.crew_speaks_id()
			var mid := 0x358 if cid != gs.game_state.hero_id() else 0x357
			gs.shell.show_toast(gs.messages.message_string(mid))
		elif gs.sea_scene.delegate_to_coord(pos.x, pos.y):
			gs.sea_scene.sea_paused = false
			gs.shell.set_sea_paused(false)
			var dest_pid := gs.sea_scene.port_id_at(pos.x, pos.y)
			if dest_pid >= 0:
				gs.shell.show_toast("已指定目的地：%s" % Uw2TextUtil.clean_text(str(gs.game_state.port(dest_pid).get("name", ""))))
			else:
				gs.shell.show_toast("已指定航行目的地")
	gs.world_hud.sync()

static func pick_admiral_from_list(gs: Uw2GameSession, title: String, adms: Array) -> int:
	if adms.is_empty():
		return -1
	if adms.size() == 1:
		return int(adms[0])
	gs._busy_modal = true
	gs.shell.auto_pause_depth += 1
	gs.world_hud.set_input_locked(true)
	var picked := [-1]
	var done_sig := [false]
	var items: Array = []
	for adm_id in adms:
		var aid := int(adm_id)
		var p := gs.game_state.person(aid)
		var nat_idx := clampi(int(p.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"], 0, Uw2NameCatalog.COUNTRIES.size() - 1)
		var full_adm := Uw2WorldHelpers.person_full_name(p)
		var fl := gs.game_state.fleet(int(p.get("fleet", 0)))
		items.append({
			"left": "%s · %s" % [str(Uw2NameCatalog.COUNTRIES[nat_idx]), full_adm],
			"right": "%d 艘" % Uw2WorldHelpers.fleet_ship_count(fl),
		})
	var sh := Uw2WorkbenchShell.show_pick_list_modal(gs, title, items, func(ci: int) -> void:
		picked[0] = int(adms[ci])
		done_sig[0] = true
	, {"scroll_min_h": clampf(float(adms.size()) * 52.0 + 16.0, 120.0, 360.0)})
	sh.closed_modal.connect(func() -> void: done_sig[0] = true)
	while not done_sig[0] and gs.is_inside_tree():
		await gs.get_tree().process_frame
	gs._busy_modal = false
	gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
	gs.world_hud.set_input_locked(gs.story_host.is_locked())
	return picked[0]

static func show_info_lines_modal(gs: Uw2GameSession, title: String, lines: Array) -> void:
	gs._busy_modal = true
	gs.shell.auto_pause_depth += 1
	gs.world_hud.set_input_locked(true)
	var sh := Uw2WorkbenchShell.show_info_lines_modal(gs, title, lines, "确定")
	await sh.closed_modal
	gs._busy_modal = false
	gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
	gs.world_hud.set_input_locked(gs.story_host.is_locked())

static func handle_sea_scout(gs: Uw2GameSession) -> void:
	var hfl := gs.sea_scene.hero_fl()
	var init_wx := int(hfl.get("x", 0))
	var init_wy := int(hfl.get("y", 0))
	while true:
		gs._reset_movement_and_block_input()
		gs._story_busy = true
		gs.shell.auto_pause_depth += 1
		gs.world_hud.set_input_locked(true)
		var pt: Variant = await gs.sea_stage.pick_world_target(init_wx, init_wy, "请选择侦察目标")
		gs._story_busy = false
		gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
		gs.world_hud.set_input_locked(gs.story_host.is_locked() or gs._busy_modal)
		if pt == null or not (pt is Vector2i):
			gs.world_hud.sync()
			return
		var pos: Vector2i = pt
		init_wx = pos.x; init_wy = pos.y
		var sr := gs.sea_scene.scout_at_world(pos.x, pos.y)
		var kind := str(sr.get("kind", "none"))
		if kind == "port":
			gs._story_busy = true
			await gs.story_host.prompt_dialog("", "船长，那是%s港。" % str(sr.get("port_name", "")), null, false)
			gs._story_busy = false
		elif kind == "fleets":
			var adms: Array = sr.get("admirals", [])
			var adm_id := await pick_admiral_from_list(gs, "选择目标舰队", adms)
			if adm_id < 0:
				continue
			var rep := gs.sea_scene.build_scout_report(adm_id)
			await show_info_lines_modal(gs, str(rep.get("title", "侦察报告")), rep.get("lines", []))
			var susp := str(rep.get("suspect_msg", ""))
			if not susp.is_empty():
				var spk := crew_speaker_info(gs)
				gs._story_busy = true
				await gs.story_host.prompt_dialog(str(spk["name"]), susp, spk["tex"], false)
				gs._story_busy = false
		else:
			gs._story_busy = true
			await gs.story_host.prompt_dialog("", gs.messages.message_string(Uw2MessageId.NO_SHIPS_VISIBLE), null, false)
			gs._story_busy = false
	gs.world_hud.sync()

static func pick_nearby_admiral(gs: Uw2GameSession, title: String) -> int:
	var near := gs.sea_scene.near_admirals(2)
	if near.is_empty():
		gs.shell.show_toast(gs.messages.message_string(Uw2MessageId.NO_FLEET_TO_NEGOTIATE))
		return -1
	return await pick_admiral_from_list(gs, title, near)

static func handle_sea_negotiate(gs: Uw2GameSession) -> void:
	while true:
		var near := gs.sea_scene.near_admirals(2)
		if near.is_empty():
			gs.shell.show_toast(gs.messages.message_string(Uw2MessageId.NO_FLEET_TO_NEGOTIATE))
			return
		var adm_id := await pick_admiral_from_list(gs, "选择目标舰队", near)
		if adm_id < 0:
			gs.world_hud.sync()
			return
		var w := Uw2StoryBusiness.get_work_state(gs.game_state)
		if int(gs.game_state.get_global("commonChap", 0)) != 0 and int(w.get("curKind", 0)) == Uw2Flags.WorkKind["TREASURE_MAP"] and (int(w.get("targetPerson", 0)) & 0xFF) == adm_id:
			gs._story_busy = true
			gs.world_hud.set_input_locked(true)
			await gs.workbench_host._run_quest_item(adm_id)
			gs._story_busy = false
			gs.world_hud.set_input_locked(gs._busy_modal)
			gs.world_hud.sync()
			if near.size() <= 1:
				return
			continue
		var info := Uw2BattleScene.negotiate_talk_info(gs.game_state, gs.messages, adm_id)
		var p := gs.game_state.person(adm_id)
		var ptex := gs.art.get_person_portrait_texture(Uw2WorldHelpers.person_portrait(p), gs.game_state.is_gaiden, adm_id)
		var sp := Uw2WorldHelpers.person_full_name(p)
		gs._story_busy = true
		gs.world_hud.set_input_locked(true)
		await gs.story_host.prompt_dialog(sp, str(info.get("text", "")), ptex, false)
		gs._story_busy = false
		gs.world_hud.set_input_locked(gs._busy_modal)
		if bool(info.get("hostile", false)):
			await gs._run_naval_battle(adm_id, gs.game_state.hero_id())
			gs.world_hud.sync()
			return
		gs.world_hud.sync()
		if near.size() <= 1:
			return

static func confirm_admiral_battle_preview(gs: Uw2GameSession, adm_id: int) -> bool:
	gs._busy_modal = true
	gs.shell.auto_pause_depth += 1
	gs.world_hud.set_input_locked(true)
	var p := gs.game_state.person(adm_id)
	var fl := gs.game_state.fleet(int(p.get("fleet", 0)))
	var sh := Uw2WorkbenchShell.new("提督情报", "wide", "", true)
	sh.set_banner_visible(false)
	sh.add_header_pill("%d 艘" % Uw2WorldHelpers.fleet_ship_count(fl), "gold")
	gs.add_child(sh)
	var ans := [false]
	var actions := [
		{"label": "取消", "primary": false, "on_click": func() -> void: ans[0] = false; sh.close()},
		{"label": "开战", "primary": true, "on_click": func() -> void: ans[0] = true; sh.close()},
	]
	sh.body_vbox.add_child(Uw2InnUI.render_person_stat_card(gs.sea_scene.buildings, gs.workbench_host.cmd, adm_id, "", actions))
	await sh.closed_modal
	gs._busy_modal = false
	gs.shell.auto_pause_depth = maxi(0, gs.shell.auto_pause_depth - 1)
	gs.world_hud.set_input_locked(gs.story_host.is_locked())
	return bool(ans[0])

static func handle_sea_battle(gs: Uw2GameSession) -> void:
	var t := int(gs.game_state.get_global("time", 24)) % 72
	if t < 15 or t >= 60:
		gs.shell.show_toast(gs.messages.message_string(781))
		return
	var near := gs.sea_scene.near_admirals(2)
	if near.is_empty():
		gs.shell.show_toast(gs.messages.message_string(778))
		return
	while true:
		var adm_id := await pick_nearby_admiral(gs, "选择目标舰队")
		if adm_id < 0:
			return
		if not await confirm_admiral_battle_preview(gs, adm_id):
			if near.size() <= 1:
				return
			continue
		@warning_ignore("integer_division")
		var nat := int(int(gs.game_state.person(adm_id).get("fleet", 0)) / 10)
		var hn := int(gs.game_state.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
		if nat == hn and hn != 6:
			gs._story_busy = true
			var ok_c := await gs._confirm_sea_dlg("", gs.messages.message_string(782))
			gs._story_busy = false
			if not ok_c:
				if near.size() <= 1:
					return
				continue
		await gs._run_naval_battle(gs.game_state.hero_id(), adm_id)
		return
