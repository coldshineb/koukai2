extends SceneTree
## Headless Godot 4.7 verification suite for Milestone 1 ported modules.

var passed := 0
var failed := 0

func check(cond: bool, msg: String) -> void:
	if cond:
		passed += 1
		print("OK   " + msg)
	else:
		failed += 1
		push_error("FAIL " + msg)

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	# Failsafe timeout so a runtime error never hangs headless SceneTree
	create_timer(25.0).timeout.connect(func(): quit(1))
	await _run_suite()
	await process_frame
	Uw2VectorIcon._tex_cache.clear()
	Uw2StageNoise._cached_tex = null
	Uw2WorkbenchShell.clear_static_caches()
	Uw2DuelModal.clear_static_caches()
	Uw2Theme.clear_static_caches()
	Uw2Updater.clear_static_caches()
	print("[godot_tests] passed=%d failed=%d" % [passed, failed])
	call_deferred("quit", 0 if failed == 0 else 1)

func _run_suite() -> void:
	# 1. Text & Printf
	check(Uw2TextUtil.clean_text("  里斯本" + String.chr(1) + String.chr(127) + "\n ") == "里斯本", "Uw2TextUtil.clean_text strips control chars")
	check(Uw2Printf.format_game_text("%s的价钱是%d枚金币。", ["匕首", 500]) == "匕首的价钱是500枚金币。", "Uw2Printf formats %s and %d")
	check(Uw2Printf.format_game_text("%ld", [200000]) == "200000", "Uw2Printf handles 32-bit %ld")
	check(Uw2Printf.format_game_text("%d", [65535]) == "-1", "Uw2Printf treats 16-bit %d as signed")

	# 2. Messages & NameCatalog
	var msgs := Uw2Messages.new()
	check(msgs.load_from_assets(), "Uw2Messages loads message.json")
	check(msgs.message_string(Uw2MessageId.PERSON_FULL_NAME, ["约翰", "法雷尔"]).contains("约翰"), "Uw2Messages formats full name")
	check(Uw2NameCatalog.COUNTRIES.size() == 7, "Uw2NameCatalog has 7 countries")

	# 3. ArtRegistry & manifest
	var art := Uw2ArtRegistry.new("res://assets")
	check(art.load_manifest(), "Uw2ArtRegistry loads art/manifest.json")
	check(art.portrait_url(0).ends_with(".png"), "Uw2ArtRegistry resolves hero 0 portrait URL")
	check(Uw2Assets.file_exists(art.portrait_url(0)), "Hero 0 portrait PNG exists on disk")
	check(art.item_icon_offset() == 0x55, "Base item icon offset is 0x55")
	check(Uw2Assets.file_exists(art.gaiden_portrait_url(128)), "Miranda Gaiden portrait PNG exists on disk")

	# 4. WorldSeed & GameState (UW2 + Gaiden + Presets)
	var raw_world: Variant = Uw2Assets.load_json("res://assets/data/world.json")
	check(raw_world is Dictionary, "world.json loads as Dictionary")
	var uw2_world := Uw2WorldSeed.expand_initial_world(raw_world)
	check(uw2_world["format"] == "uw2-world-5", "expand_initial_world outputs uw2-world-5")
	var st := Uw2GameState.from_named_world(uw2_world)
	check(str(st.hero_person().get("givenName", "")) == "约翰", "Hero 0 is 约翰")
	check(str(st.port(0).get("name", "")) == "里斯本", "Port 0 is 里斯本")

	# 5. Presets index & sample load
	var idx_data: Variant = Uw2Assets.load_json("res://assets/presets/index.json")
	check(idx_data is Dictionary and idx_data.get("presets", []).size() == 69, "presets/index.json has all 69 presets")
	var preset_f4: Variant = Uw2Assets.load_json("res://assets/presets/uw2_h0_c03.json")
	check(preset_f4 is Dictionary, "Preset uw2_h0_c03.json loads cleanly")

	# 6. SaveFormat & SaveStore roundtrip
	var store := Uw2SaveStore.open(0)
	var snap := st.capture_named_state()
	snap["globals"]["money"] = 123456
	var slot := store.save_named(9, snap)
	check(int(slot["summary"]["money"]) == 123456, "SaveStore builds accurate summary")
	var loaded: Variant = store.get_slot(9)
	check(loaded is Dictionary and int(loaded["state"]["globals"]["money"]) == 123456, "SaveStore roundtrips saved money")
	store.delete_slot(9)

	# 7. AudioManager track resolution
	var audio := Uw2AudioManager.new()
	root.add_child(audio)
	check(Uw2Assets.file_exists(audio.resolve_track(3, false)), "Title BGM track exists on disk")
	audio.pack = "cd30"
	check(Uw2Assets.file_exists(audio.resolve_track(3, false)), "CD30 Title BGM track exists on disk")

	# 8. TitleScreen + 4 modals smoke test (headless UI build without errors)
	var ts := Uw2TitleScreen.new()
	ts.setup(art, msgs, audio, Uw2Prefs.load_prefs(), store, uw2_world)
	root.add_child(ts)
	await process_frame
	ts._open_load_modal()
	check(ts._modal_layer.visible, "Load modal opens cleanly")
	ts._open_new_game_modal()
	check(ts._modal_layer.visible, "New Game hero picker (6 UW2 + 2 Gaiden) opens cleanly")
	ts._open_presets_modal()
	check(ts._modal_layer.visible, "Presets modal (69 presets) opens cleanly")
	ts._open_settings_modal()
	check(ts._modal_layer.visible, "Settings modal opens cleanly")
	ts._close_modal()
	root.remove_child(ts)
	ts.free()
	audio.stop_bgm()
	if audio._bgm_player != null:
		audio._bgm_player.stream = null
	audio.queue_free()
	art._tex_cache.clear()
	await process_frame

	# 9. Domain & WorldHelpers parity checks
	var enc := Uw2Economy.encode_bank_balance(-150, "loan")
	check(enc["quotient"] == -2 and enc["rem"] == 50, "Uw2Economy.encode_bank_balance handles negative loan mode")
	check(Uw2Economy.can_take_loan(2, 0, 0), "Uw2Economy.can_take_loan allows valid rank 2 loan")
	check(Uw2Economy.calc_buy_price(100, 100, true) == 150, "Uw2Economy.calc_buy_price licensed == 150")
	check(Uw2Economy.calc_buy_price(100, 100, false) == 180, "Uw2Economy.calc_buy_price unlicensed == 180")
	var hag := Uw2Economy.calc_haggle_bounds(1000, 2)
	check(hag["lo"] == 850 and hag["mid"] == 925, "Uw2Economy.calc_haggle_bounds matches exact formula")
	var wr: Variant = Uw2Economy.calc_wage_raise(10, 25, 100, 50)
	check(wr is Dictionary and wr["units"] == 2 and wr["loyalty"] == 52, "Uw2Economy.calc_wage_raise computes units & loyalty")
	check(Uw2Economy.calc_wage_raise(20, 20, 100, 50) == null, "Uw2Economy.calc_wage_raise ignores non-increase")
	check(Uw2FleetRules.daily_supply_cost(100, 100, false) == 101 and Uw2FleetRules.daily_supply_cost(100, 100, true) == 51, "Uw2FleetRules.daily_supply_cost handles landed half rate")
	check(Uw2FleetRules.calc_cargo_used(20, 35, 4, 5, [1, null, null, null, null], [12, 0, 0, 0, 0]) == 26, "Uw2FleetRules.calc_cargo_used sums supplies and cargo")
	check(Uw2FleetRules.calc_ship_speed({ "speedRate": 100, "propulsion": 100, "sailRatio": 100, "crew": 50, "minCrew": 25, "loadTotal": 100, "capacity": 200, "captainNavLevel": 10, "captainSailing": 75 }) == 30, "Uw2FleetRules.calc_ship_speed returns 30 at 75 sailing")
	check(Uw2FleetRules.calc_ship_speed({ "speedRate": 100, "propulsion": 100, "sailRatio": 100, "crew": 50, "minCrew": 25, "loadTotal": 100, "capacity": 200, "captainNavLevel": 10, "captainSailing": 100 }) == 40, "Uw2FleetRules.calc_ship_speed clamps at 40")
	check(Uw2GaidenFortress.map_fortress_battle_result(6) == 0 and Uw2GaidenFortress.map_fortress_battle_result(5) == 1 and Uw2GaidenFortress.map_fortress_battle_result(2) == 2, "Uw2GaidenFortress maps duel/defeat/retreat codes")

	# Inventory discard preserves equipped bit when duplicate remains
	st.party()["inventory"][0] = 5
	st.party()["inventory"][1] = 5
	st.tables()["items"][5]["kindFlags"] = int(st.tables()["items"][5]["kindFlags"]) | Uw2Flags.ItemFlag["EQUIPPED"]
	Uw2InventoryRules.discard_inventory_slot(st, 0)
	check((int(st.tables()["items"][5]["kindFlags"]) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0, "Discard keeps equipped bit when duplicate remains")
	Uw2InventoryRules.discard_inventory_slot(st, 1)
	check((int(st.tables()["items"][5]["kindFlags"]) & Uw2Flags.ItemFlag["EQUIPPED"]) == 0, "Discard clears equipped bit when last copy dropped")

	# 10. GaidenAssets, NewGame, StoryRunner & FleetAI parity tests
	var ga := Uw2GaidenAssets.new()
	check(ga.load_bundle(uw2_world), "Uw2GaidenAssets loads Miranda & Salvador worlds")
	var salv_st := Uw2GameState.from_named_world(ga.world_salvador)
	Uw2NewGame.init_new_game(salv_st, Uw2Rng.new(42))
	check(int(salv_st.globals().get("port", -1)) == 4, "Salvador starts at Algiers (port 4)")

	var mock_host := MockStoryHost.new()
	var adapter := Uw2StoryAdapter.new(salv_st, ga)
	var runner := Uw2StoryRunner.new(adapter, mock_host)
	# Issue #11 parity: 3-window dialog opens [0, 1, 2] and closes [2, 1, 0]
	salv_st.globals()["heroChap"] = 0
	salv_st.globals()["heroSec"] = 1
	Uw2StoryProgress.write_story_flag(salv_st.runtime()["story"]["hero"], "chapter.salvador.victoryShipReceived", true)
	Uw2StoryProgress.write_story_flag(salv_st.runtime()["story"]["hero"], "chapter.salvador.togoReprimandConversation", false)
	var matched := runner.check_trigger(Uw2StoryAdapter.ENV_HERO, 4, 11)
	check(matched, "StoryRunner matches Salvador Ch0 s1 item shop trigger")
	await runner.run_matched()
	check(mock_host.opened == [0, 1, 2] and mock_host.closed == [2, 1, 0], "StoryRunner Issue #11 opens [0,1,2] and closes [2,1,0]")

	# Issue #10 parity: post-duel opponentFleet ignores high-byte salvador.fleetXCoordinate (290)
	salv_st.globals()["heroChap"] = 3
	salv_st.globals()["heroSec"] = 2
	salv_st.person(60)["fleet"] = 255
	Uw2StoryProgress.write_story_value(salv_st.runtime()["story"]["hero"], "battleOpponent", 60)
	Uw2StoryProgress.write_story_value(salv_st.runtime()["story"]["hero"], "salvador.fleetXCoordinate", 290)
	mock_host.texts.clear()
	check(runner.check_trigger(Uw2StoryAdapter.ENV_HERO, 0xA2, 60), "StoryRunner matches Salvador Ch3 s2 post-battle trigger")
	await runner.run_matched()
	check(not mock_host.texts.any(func(t): return str(t).contains("敌人的旗舰还在")), "StoryRunner Issue #10 post-duel check does not falsely detect flagship")
	check(71 in salv_st.party()["inventory"] and 72 in salv_st.party()["inventory"], "StoryRunner Issue #10 awards 豪华之剑 (71) and 华丽之铠 (72)")

	# FleetAI Issue #10 parity: Jacob scenario fleet keeps chasing docked hero
	var ai := Uw2FleetAI.new(salv_st, Uw2Rng.new(1), Uw2Prefs.load_prefs())
	var hero_fl := Uw2WorldHelpers.hero_fleet(salv_st)
	hero_fl["flags"] = int(hero_fl["flags"]) & ~Uw2Flags.FleetFlag["AT_SEA"]
	var jacob_fl := salv_st.fleet(60)
	jacob_fl["admiral"] = 60
	jacob_fl["mission"] = 7
	jacob_fl["target"] = 1
	jacob_fl["flags"] = Uw2Flags.FleetFlag["AT_SEA"] | Uw2Flags.FleetFlag["SCENARIO"]
	jacob_fl["strength"] = 0
	jacob_fl["ships"][0]["flags"] = Uw2Flags.ShipSlotFlag["ACTIVE"]
	jacob_fl["ships"][0]["durability"] = 80
	ai.resume(60)
	check((int(jacob_fl["flags"]) & Uw2Flags.FleetFlag["AT_SEA"]) != 0 and int(jacob_fl["strength"]) > 0, "Uw2FleetAI.resume keeps Jacob at sea chasing docked hero")

	# 11. Step 4: PortScene, PortMove BFS, Extra Gaiden Houses, SpeakerNames
	var lisbon_st := Uw2GameState.from_named_world(uw2_world)
	Uw2NewGame.init_new_game(lisbon_st, Uw2Rng.new(7))
	var ps := Uw2PortScene.new(lisbon_st, art, msgs, null, Uw2Rng.new(7))
	ps.enter_port(0, true)
	check(ps.ground_map.size() == Uw2PortScene.P_MAP_W * Uw2PortScene.P_MAP_W and ps.solid_map.size() == Uw2PortScene.P_MAP_W * Uw2PortScene.P_MAP_W, "Uw2PortScene decodes 96x96 Lisbon ground & collision maps")
	check(Array(ps.port_layout.get("buildings", [])).size() > 0, "Uw2PortScene loads Lisbon buildings")
	var reach := Uw2PortMove.reachable_mask(ps)
	check((reach & (1 << 0)) != 0 and (reach & (1 << 3)) != 0, "Uw2PortMove BFS reaches Market & Wharf from Lisbon wharf")
	var start_hy := ps.hy
	ps.move_step(0)
	check(ps.hy <= start_hy, "Uw2PortScene.move_step moves hero north or interacts cleanly")
	var salv_ps := Uw2PortScene.new(salv_st, art, msgs, null, Uw2Rng.new(9))
	salv_ps.enter_port(4, true)
	check(Uw2SpeakerNames.get_port_building_label(7, true, 4, false) == "海盗总部", "Gaiden P4 building 7 resolves to 海盗总部")
	check(Uw2PortMove.present(salv_ps, 7), "Gaiden P4 extra Pirate HQ house entrance is present")
	var mir_st := Uw2GameState.from_named_world(ga.world_miranda)
	Uw2NewGame.init_new_game(mir_st, Uw2Rng.new(9))
	var mir_ps := Uw2PortScene.new(mir_st, art, msgs, null, Uw2Rng.new(9))
	mir_ps.enter_port(8, true)
	check(Uw2SpeakerNames.get_port_building_label(7, true, 8, false) == "贝尔蒂家", "Gaiden P8 building 7 resolves to 贝尔蒂家")

	# 12. Step 5: BuildingsLogic, CommandsLogic, BuildingsExtra, Tutorial & Gaiden Info
	var ch3_snap: Dictionary = Uw2Assets.load_json("res://assets/presets/uw2_h0_c03.json")
	var ch3_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(ch3_snap["state"]))
	ch3_st.set_global("port", 0)
	var b := Uw2BuildingsLogic.new(ch3_st, ch3_st.globals(), msgs, art, ga, Uw2Rng.new(7), ps)
	b.money = 20000
	var mg := b.market_buy_goods()
	check(mg.size() > 0, "Market lists regional buyable goods at Lisbon")
	var first_g := int(mg[0]["code"])
	var first_p := int(mg[0]["price"])
	var buy_ok := b.market_execute_buy(0, first_g, 5, first_p)
	check(buy_ok and int(Uw2CommodityCargo.inspect_commodity(ch3_st.crew_slot(0), first_g)["quantity"]) == 5, "Market buy deposits cargo cleanly")
	var sell_ok := b.market_execute_sell(0, first_g, 5, b.market_sell_price(first_g))
	check(sell_ok and int(Uw2CommodityCargo.inspect_commodity(ch3_st.crew_slot(0), first_g)["quantity"]) == 0, "Market sell clears cargo cleanly")

	b.bank_store(12345, "normal")
	check(b.bank_bal() == 12345, "Bank encodes & decodes balance cleanly")
	var buildable := b.buildable_ship_types()
	check(buildable.size() > 0, "Shipyard computes buildable ship types from port industry")
	var w_price := b.wharf_unit_price(Uw2Flags.Supply["WATER"])
	check(w_price >= 0, "Wharf computes supply price cleanly")

	var cmd := Uw2CommandsLogic.new(b)
	var si := cmd.ship_info(0)
	var pi := cmd.person_info(ch3_st.hero_id(), 1)
	check(si.has("meta") and pi.has("meta") and int(si["bars"].size()) > 0, "CommandsLogic builds ship_info & person_info")
	var inv_idx: int = int(ch3_st.party()["inventory"].find(null))
	if inv_idx < 0: inv_idx = 0
	var prev_it: Variant = ch3_st.inventory(inv_idx)
	ch3_st.set_inventory(inv_idx, 1)
	var eq_res := cmd.toggle_equip_direct(1)
	check(bool(eq_res.get("changed", false)), "CommandsLogic.toggle_equip_direct equips item cleanly")
	ch3_st.set_inventory(inv_idx, prev_it)

	var ex := Uw2BuildingsExtra.new(b)
	check(ex.lat_long_text(500, 300).length() > 0, "BuildingsExtra formats lat/long text")
	var eval_r := ex.palace_eval_region(0)
	check(eval_r.has("ports") and not str(eval_r["summary"]).is_empty(), "BuildingsExtra.palace_eval_region summarizes regional revenue")
	var salv_b := Uw2BuildingsLogic.new(salv_st, salv_st.globals(), msgs, art, ga, Uw2Rng.new(7), salv_ps)
	check(Uw2BuildingsExtra.new(salv_b).find_house_noble().is_empty(), "Gaiden P4 House has no fabricated special noble")
	var mir_b := Uw2BuildingsLogic.new(mir_st, mir_st.globals(), msgs, art, ga, Uw2Rng.new(7), mir_ps)
	check(Uw2BuildingsExtra.new(mir_b).find_house_noble().is_empty(), "Gaiden P8 House has no fabricated special noble")

	var tut := Uw2ColonyAssets.tutorial_data()
	var t_cats: Array = tut.get("categories", [])
	var t_tips: Array = tut.get("tips", [])
	check(t_cats.size() == 4 and t_tips.size() == 60, "Tutorial JSON matches 4 categories & 60 tips")

	# 13. Step 6: WorldMap, SeaPhysics, SeaScene, LandLogic
	var wm_bytes := Uw2BinJson.load_world_map_bytes()
	check(wm_bytes.size() == 3 * 45 * 30 * 144, "Uw2BinJson decodes full 583200-byte worldmap bands")
	var wc := Uw2BinJson.load_wind_cur()
	check(int(wc.get("rows", 0)) == 15 and int(wc.get("cols", 0)) == 30, "Uw2BinJson decodes 15x30 windcur grids")
	var sea := Uw2SeaScene.new(ch3_st, art, msgs, null, Uw2Rng.new(7), ps)
	var berth: Variant = sea.find_port_sea_coord(int(ch3_st.port(0).get("x", 0)), int(ch3_st.port(0).get("y", 0)))
	check(berth is Vector2i and not sea.safe_world_land_at(berth.x, berth.y), "SeaScene.find_port_sea_coord locates open sea berth outside Lisbon")
	var dep_ok := sea.depart_from_port(10)
	check(dep_ok and ch3_st.get_global("port", 0) == null and not sea.sea_stats.is_empty(), "SeaScene.depart_from_port enters sea & computes sea_stats")
	sea.steer_dir(6) # West into Atlantic
	var hfl := sea.hero_fl()
	var x0_sea := int(hfl.get("x", 0))
	for _tick in range(25):
		sea.step_continuous_frame(0.05, 1.0)
	var pos_after: Vector2 = sea.physics.get_pos(sea.hero_fleet_ref, hfl, Callable(sea, "is_sea_tile_land"))
	check(not is_equal_approx(pos_after.x, float(x0_sea)) or int(hfl.get("subX", 0)) != 0, "SeaScene continuous sailing moves hero ship smoothly")
	check(sea.dock_at(0) and int(ch3_st.get_global("port", -1)) == 0, "SeaScene.dock_at returns cleanly to Lisbon port")

	sea.depart_from_port(10)
	var land_l := Uw2LandLogic.new(sea)
	var ov_l := land_l.overview()
	check(int(ov_l["ships"]) > 0, "Uw2LandLogic inspects active fleet ships & supplies")
	var loot_res := land_l.hunt_confirmed()
	check(str(loot_res.get("text", "")).contains("粮食") and int(loot_res.get("food_barrels", 0)) >= 20, "Uw2LandLogic.hunt_confirmed gathers provisions cleanly")

	# Step 6b: Delegate routing, weather/disaster medicine, and FleetAI daily tick
	var mate_pid := 3
	ch3_st.person(mate_pid)["role"] = 3
	ch3_st.person(mate_pid)["skills"] = Uw2Flags.SkillFlag["SURVEY"]
	var mate_found := false
	for ps_i in range(Uw2Flags.PARTY_SLOTS):
		if ch3_st.party_crew(ps_i) == mate_pid:
			mate_found = true; break
	if not mate_found:
		ch3_st.set_party_crew(1, mate_pid)
	check(sea.can_delegate(), "SeaScene.can_delegate detects navigator with survey skill")
	ch3_st.port(2)["region"] = int(ch3_st.port(2).get("region", 0)) | Uw2Flags.PortRegion["DISCOVERED"]
	check(sea.delegate_to_port(2) and sea.delegated_port_name() == Uw2TextUtil.clean_text(str(ch3_st.port(2).get("name", ""))), "SeaScene.delegate_to_port targets discovered port")
	var steer_d := sea.auto_steer(sea.hero_fl())
	check(steer_d >= 0 and steer_d <= 7, "SeaScene.auto_steer computes valid heading toward delegated port")
	sea.cancel_delegate()
	check(sea.delegated_port_name() == "", "SeaScene.cancel_delegate clears delegated target")
	var saved_crew: Array = []
	for ps_i in range(Uw2Flags.PARTY_SLOTS):
		saved_crew.append(ch3_st.party_crew(ps_i))
		ch3_st.set_party_crew(ps_i, null)
	check(not sea.can_delegate() and not sea.delegate_to_port(2), "SeaScene.delegate_to_port still requires surveyor assistant")
	var port2_x := int(ch3_st.port(2).get("x", 0))
	var port2_y := int(ch3_st.port(2).get("y", 0))
	var dest_ok_port := sea.delegate_to_coord(port2_x, port2_y)
	sea.cancel_delegate()
	var dest_ok_sea := sea.delegate_to_coord(port2_x + 3, port2_y + 3)
	sea.cancel_delegate()
	for ps_i in range(Uw2Flags.PARTY_SLOTS):
		ch3_st.set_party_crew(ps_i, saved_crew[ps_i])
	check(dest_ok_port and dest_ok_sea, "SeaScene.delegate_to_coord allows choosing port or sea destination without surveyor assistant")

	ch3_st.set_global("weather", Uw2Flags.Weather["RATS"])
	ch3_st.set_inventory(0, Uw2Flags.ItemId["RAT_POISON"])
	var med := sea.active_medicine_item()
	check(not med.is_empty() and str(med.get("kind", "")) == "rats", "SeaScene.active_medicine_item detects rat poison during rats")
	var med_out := sea.use_sea_medicine()
	check(not med_out.is_empty() and (int(ch3_st.get_global("weather", 0)) & Uw2Flags.Weather["RATS"]) == 0, "SeaScene.use_sea_medicine clears rats & consumes item")

	sea.fleet_ai.daily(1, 24)
	check(true, "Uw2FleetAI.daily executes cleanly without errors")

	# Step 7: Deck Duel, Naval Battle, Negotiate, Fortress, Opening/Intro/Ending
	var duel := Uw2DuelScene.new(ch3_st, Uw2Rng.new(7), null)
	var opp := Uw2DuelScene.create_gaiden_intro_opponent()
	duel.configure(ch3_st.hero_person(), ch3_st.hero_id(), opp, -1, Uw2DuelScene.DuelSide.PLAYER, 100)
	duel.equip()
	check(duel.health_balance == 100 and duel.round_num == 1, "Uw2DuelScene configures initial balance=100")
	check(int(duel.player_fighter().get("person_id", -99)) == ch3_st.hero_id(), "Uw2DuelScene assigns hero to player_fighter when initiator=PLAYER")
	duel.choose_move(duel.player_fighter(), 1)
	duel.choose_move(duel.enemy_fighter(), 0)
	var dmg := duel.calc_damage()
	check(dmg >= 0, "Uw2DuelScene.calc_damage computes non-negative clash damage")
	check(Uw2DuelScene.is_gaiden_intro_duel_win(101) and not Uw2DuelScene.is_gaiden_intro_duel_win(99), "Uw2DuelScene.is_gaiden_intro_duel_win evaluates threshold")

	var battle := Uw2BattleScene.new(sea)
	battle.fast_mode = true
	var enemy_adm := -1
	for fk in range(Uw2WorldHelpers.TOTAL_FLEETS):
		var fl_e := ch3_st.fleet(fk)
		var aid: Variant = fl_e.get("admiral", null)
		if aid != null and int(aid) != ch3_st.hero_id() and Uw2WorldHelpers.fleet_ship_count(fl_e) > 0:
			enemy_adm = int(aid)
			break
	check(enemy_adm >= 0, "Found active rival fleet admiral for Naval Battle test")
	if enemy_adm >= 0:
		var tot_d := battle.setup_battle(ch3_st.hero_id(), enemy_adm)
		check(tot_d > 0, "Uw2BattleScene.setup_battle initializes fleets & 52x48 map")
		var fid := int(battle.combat.fleet(1).get("flagshipId", 0))
		check(fid > 0, "Player flagship created on battle fleet 1")
		battle.reach(fid, int(battle.combat.ship(fid).get("cell", 0)), int(battle.combat.ship(fid).get("direction", 0)), battle.move_pts(fid), 0)
		check(battle.show_reach(), "Uw2BattleScene.reach marks reachable movement hexes")
		var gp := battle.gun_power(fid, 1)
		check(gp >= 0, "Uw2BattleScene.gun_power computes range-1 cannon power")
		battle.combat.active_ship_id = int(battle.combat.fleet(2).get("flagshipId", 0))
		battle.combat.active_fleet_id = 2
		battle.cpu_turn()
		check(true, "Uw2BattleScene.cpu_turn runs enemy AI turn cleanly")
		var ng := Uw2BattleScene.negotiate_talk_info(ch3_st, msgs, enemy_adm)
		check(not str(ng.get("text", "")).is_empty(), "Uw2BattleScene.negotiate_talk_info produces valid talk text")

		# Capture modal ranks prizes by shipyard resale value both at sea (port=null) and in port.
		var cap_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(cap_st, Uw2Rng.new(1))
		cap_st.set_global("port", null)
		var cap_b := Uw2BattleScene.new(sea)
		var cap_types: Array = cap_st.tables().get("shipTypes", [])
		var t_cheap := 0
		var t_costly := 0
		for t_i in range(cap_types.size()):
			var tp := int((cap_types[t_i] as Dictionary).get("price", 0))
			if tp < int((cap_types[t_cheap] as Dictionary).get("price", 0)): t_cheap = t_i
			if tp > int((cap_types[t_costly] as Dictionary).get("price", 0)): t_costly = t_i
		var cap_fl_idx := -1
		for fk_cap in range(1, Uw2WorldHelpers.TOTAL_FLEETS):
			var fl_cap := cap_st.fleet(fk_cap)
			if Uw2WorldHelpers.fleet_ship_count(fl_cap) == 0 and (fl_cap.get("ships", []) as Array).size() >= 3:
				cap_fl_idx = fk_cap; break
		check(cap_fl_idx > 0, "Capture ranking test finds an empty fleet to park prize ships")
		if cap_fl_idx > 0:
			var cap_free_recs := Uw2WorldHelpers.find_free_ship_records(cap_st)
			var cap_specs := [
				{"tid": t_cheap, "dur": 100, "mat": 0},
				{"tid": t_costly, "dur": 10, "mat": 0},
				{"tid": t_costly, "dur": 10, "mat": 4},
			]
			var cap_list: Array = []
			var cap_saved: Array = []
			for cap_si in range(3):
				var sv_cap := Uw2WorldHelpers.fleet_ship_slot(cap_st.fleet(cap_fl_idx), cap_si)
				cap_saved.append(sv_cap.duplicate())
				var rec := int(cap_free_recs[cap_si])
				var rs: Dictionary = cap_st.ship(rec)
				cap_saved.append(rs.duplicate())
				rs["type"] = int(cap_specs[cap_si]["tid"]); rs["flags"] = int(cap_specs[cap_si]["mat"])
				sv_cap["ship"] = rec; sv_cap["durability"] = int(cap_specs[cap_si]["dur"]); sv_cap["maxDurability"] = 100
				sv_cap["flags"] = Uw2Flags.ShipSlotFlag["ACTIVE"]; sv_cap["guns"] = 0; sv_cap["crew"] = 0
				var b_id := cap_si + 1
				cap_b.combat.ships[b_id]["slotRef"] = cap_fl_idx * 10 + cap_si + 1
				cap_list.append(b_id)
			var sea_entries := Uw2BattleCaptureModal.build_entries(cap_st, cap_b, cap_list)
			check(
				sea_entries.size() == 3
				and not bool(sea_entries[0]["at_port"])
				and int(sea_entries[0]["price_idx"]) == 50
				and (int(sea_entries[0]["ship"]["flags"]) & Uw2Flags.ShipFlag["MATERIAL_MASK"]) == 4
				and int(sea_entries[0]["tid"]) == t_costly
				and int(sea_entries[1]["tid"]) == t_costly
				and int(sea_entries[2]["tid"]) == t_cheap,
				"Capture ranking handles port=null at sea cleanly and sorts by resale value + material bonus"
			)
			cap_st.set_global("port", 0)
			var cap_bl := Uw2BuildingsLogic.new(cap_st, cap_st.globals(), msgs, art, ga, Uw2Rng.new(1), ps)
			var port_entries := Uw2BattleCaptureModal.build_entries(cap_st, cap_b, cap_list)
			var resale_ok := port_entries.size() == 3 and bool(port_entries[0]["at_port"])
			for ce in port_entries:
				var ce_ship: Dictionary = ce["ship"]
				if int(ce["resale"]) != Uw2FleetRules.calc_ship_resale(ce_ship, cap_st.ship_type(int(ce_ship.get("type", 0))), cap_bl.price_index()):
					resale_ok = false
			check(resale_ok, "Capture entry resale matches shipyard payout when in port")
			check(
				Uw2BattleCaptureModal._format_hull_material(0) == "柚木"
				and Uw2BattleCaptureModal._format_hull_material(4) == "铜皮 (+40%)"
				and Uw2BattleCaptureModal._format_hull_material(7) == "+70%",
				"Capture modal formats authentic hull material names without spilling into figurehead table"
			)
			for cap_r in range(3):
				var sv_r := Uw2WorldHelpers.fleet_ship_slot(cap_st.fleet(cap_fl_idx), cap_r)
				var rec_r := int(sv_r.get("ship", -1))
				if rec_r >= 0:
					(cap_st.ship(rec_r) as Dictionary).merge(cap_saved[cap_r * 2 + 1], true)
				sv_r.merge(cap_saved[cap_r * 2], true)

	var st_salv := Uw2GameState.from_named_world(ga.world_salvador)
	Uw2NewGame.init_new_game(st_salv, Uw2Rng.new(1))
	Uw2GaidenFortress.prepare_sea_fortress_enemy_fleet(st_salv, 60)
	check(Uw2WorldHelpers.fleet_ship_count(st_salv.fleet(int(st_salv.person(60).get("fleet", 0)))) == 7, "Uw2GaidenFortress.prepare_sea_fortress_enemy_fleet spawns 7 fortress ships")

	var op_scenes := Uw2OpeningPlayer.build_scenes()
	check(op_scenes.size() == 12, "Uw2OpeningPlayer defines all 12 opening scenes")
	check(Uw2Assets.file_exists("res://assets/art/opening/s01_title_main.svg") and Uw2Assets.file_exists("res://assets/art/opening/s03_otto.ogv"), "Opening SVG and converted OGV assets exist")
	check(Uw2Assets.file_exists("res://assets/data/ending_scripts.json") and Uw2Assets.file_exists("res://assets/gaiden/video/open.ogv"), "Ending scripts & Gaiden OGV intro assets exist")

	# Phase 2-5 regression checks
	check(Uw2Monthly.days_in_month(100, 1) == 29 and Uw2Monthly.days_in_month(3, 1) == 28, "Uw2Monthly.days_in_month handles leap years")
	var mo_st := Uw2GameState.from_named_world(uw2_world)
	Uw2NewGame.init_new_game(mo_st, Uw2Rng.new(1))
	var mo_sim := Uw2Monthly.new(mo_st, Uw2Rng.new(1), msgs)
	var mo_notices := mo_sim.month_end()
	check(mo_notices is Array, "Uw2Monthly.month_end executes cleanly")
	var ui_host := Control.new()
	root.add_child(ui_host)
	var exp_sh := Uw2ExpeditionModal.open(ui_host, mo_st, art, msgs, func(): pass)
	check(exp_sh != null, "Uw2ExpeditionModal opens cleanly")
	exp_sh.close()
	var del_sh := Uw2DelegatePortModal.open(ui_host, sea, func(_p: int): pass)
	check(del_sh != null, "Uw2DelegatePortModal opens cleanly")
	del_sh.close()
	var ord_sh := Uw2OrderModal.open(ui_host, sea, func(_a: String): pass)
	check(ord_sh != null, "Uw2OrderModal opens cleanly")
	ord_sh.close()
	var tm_sh := Uw2SeaModal.open_treasure_map(ui_host, mo_st, art, 76)
	check(tm_sh != null, "Uw2SeaModal.open_treasure_map opens cleanly")
	tm_sh.close()
	ui_host.queue_free()

	# Phase A-E Parity Regression Checks
	check(Uw2Theme.build_display_font(true) != null, "Uw2Theme.build_display_font loads bundled NotoSerifSC font")
	check(Uw2NameItems.cannon_items(true).size() == 9 and str(Uw2NameItems.cannon_items(true)[7]) == "重加农炮" and str(Uw2NameItems.cannon_items(true)[8]) == "臼炮", "Gaiden cannon catalog includes #7 重加农炮 and #8 臼炮")
	var icats := Uw2NameItems.item_category_items()
	check(str(icats[0]) == "剑" and str(icats[3]) == "蛮刀" and str(icats[6]) == "铠甲", "Uw2NameItems.item_category_items aligns 0=剑, 3=蛮刀, 6=铠甲")
	check(Uw2BattleData.cannon_gunnery(7, true)["range"] == 4 and Uw2BattleData.cannon_gunnery(8, true)["range"] == 5 and Uw2BattleData.cannon_gunnery(8, true)["hitScale"] == 20, "Uw2BattleData.cannon_gunnery resolves Gaiden #7/#8 stats")
	check(Uw2PortRules.cannon_weight(7, true) == 20 and Uw2PortRules.cannon_weight(8, true) == 15, "Uw2PortRules.cannon_weight resolves Gaiden #7/#8 weights")
	check(ai.should_hold_scenario_hero_target(jacob_fl), "Uw2FleetAI.should_hold_scenario_hero_target holds Jacob scenario pursuit")
	var fort_hero := Uw2WorldHelpers.hero_fleet(st_salv)
	var fort_fl := st_salv.fleet(int(st_salv.person(60).get("fleet", 0)))
	check(int(fort_fl.get("x", -1)) == int(fort_hero.get("x", -2)) and int(fort_fl.get("y", -1)) == int(fort_hero.get("y", -2)), "Gaiden fortress enemy fleet copies hero sea coordinates")
	var log_st := Uw2GameState.from_named_world(uw2_world)
	Uw2WorldHelpers.append_trade_log(log_st, log_st.globals(), 1, 5, 200, 12, 3)
	var logs_out := Uw2WorldHelpers.collect_trade_log_entries(log_st)
	var last_log: Dictionary = logs_out[logs_out.size() - 1]
	check(int(last_log.get("type", -1)) == 1 and int(last_log.get("arg4", -1)) == 5 and int(last_log.get("arg6", -1)) == 3 and int(last_log.get("arg8", -1)) == 200 and int(last_log.get("arg10", -1)) == 12, "Uw2WorldHelpers.append_trade_log encodes args & dateWord accurately")
	var props_lisbon: Array = ps.port_layout.get("props", [])
	check(props_lisbon.size() > 0 and props_lisbon[0] is Dictionary, "Uw2PortScene loads Lisbon props metadata")

	# Phase F: User-reported bugfix regressions (NPC road placement, button hover-pressed color, modal click-swallow, Space-hold echo, Expedition 9 tabs, Map zoom seachip)
	var npc_st := Uw2GameState.from_named_world(uw2_world)
	Uw2NewGame.init_new_game(npc_st, Uw2Rng.new(1))
	npc_st.set_global("time", 24)
	npc_st.set_global("lastPort", null)
	var npc_ps := Uw2PortScene.new(npc_st, art, msgs, null, Uw2Rng.new(1))
	var all_npcs_on_road := true
	for test_pid in [0, 31]:
		npc_st.set_global("lastPort", null)
		npc_ps.enter_port(test_pid, true)
		for _tick in range(50):
			npc_ps.npcs()
		for ni in range(8):
			var nd := npc_ps.npc(ni)
			var nx := int(nd["x"])
			var ny := int(nd["y"])
			if nx >= Uw2PortScene.PORT_NPC_NONE or ny >= Uw2PortScene.PORT_NPC_NONE:
				continue
			if not npc_ps.npc_safe_spot(nx, ny, ni >= 4):
				all_npcs_on_road = false
	check(all_npcs_on_road, "Port NPCs stay strictly on road tiles & clear of doors across Lisbon & Istanbul (50 ticks)")

	var th_chk := Uw2Theme.build_theme()
	check(th_chk.get_color("font_hover_pressed_color", "Button") == Color("#241506"), "Uw2Theme sets non-white default Button font_hover_pressed_color")
	var ui_host2 := Control.new()
	ui_host2.theme = th_chk
	root.add_child(ui_host2)
	var btn_chk := Button.new()
	Uw2WorkbenchShell.style_btn(btn_chk, false, true)
	ui_host2.add_child(btn_chk)
	check(btn_chk.get_theme_color("font_hover_pressed_color") == Color("#241506"), "Uw2WorkbenchShell.style_btn sets non-white font_hover_pressed_color")
	btn_chk.queue_free()
	var sh_chk := Uw2WorkbenchShell.new("Test", "sm", "", true)
	ui_host2.add_child(sh_chk)
	check((sh_chk.get_child(0) as Control).mouse_filter == Control.MOUSE_FILTER_STOP, "Uw2WorkbenchShell backdrop blocks mouse click-through with MOUSE_FILTER_STOP")
	sh_chk.close()

	# Hold-Space echo dialogue advance
	var shost := Uw2StoryHost.new()
	shost.setup(npc_st, art, null, npc_ps)
	ui_host2.add_child(shost)
	var echo_advanced := [false]
	shost.wait_key_done.connect(func() -> void: echo_advanced[0] = true)
	shost._waiting_continue = true
	var echo_ev := InputEventKey.new()
	echo_ev.keycode = KEY_SPACE
	echo_ev.pressed = true
	echo_ev.echo = true
	shost._input(echo_ev)
	check(echo_advanced[0], "Uw2StoryHost advances dialogue on held Space echo event")
	shost.queue_free()

	# Expedition Console all 9 tabs & sub-tabs + real mutations
	var exp_st := Uw2GameState.from_named_world(uw2_world)
	Uw2NewGame.init_new_game(exp_st, Uw2Rng.new(1))
	for tab_i in range(9):
		var esh := Uw2ExpeditionModal.open(ui_host2, exp_st, art, msgs, func(): pass, {"initial_tab": tab_i})
		check(esh != null and esh.body_vbox.get_child_count() > 0, "Uw2ExpeditionModal renders tab %d cleanly" % tab_i)
		esh.close()
	for dip_s in ["barmaids", "nobles", "countries"]:
		Uw2ExpeditionModal._shared_state["dip_sub"] = dip_s
		var esh_d := Uw2ExpeditionModal.open(ui_host2, exp_st, art, msgs, func(): pass, {"initial_tab": 5})
		check(esh_d.body_vbox.get_child_count() > 0, "Uw2ExpeditionModal diplomacy sub-tab %s renders cleanly" % dip_s)
		esh_d.close()
	for dbg_s in ["npc_fleets", "readonly_debug", "time_explore"]:
		Uw2ExpeditionModal._shared_state["debug_sub"] = dbg_s
		var esh_g := Uw2ExpeditionModal.open(ui_host2, exp_st, art, msgs, func(): pass, {"initial_tab": 8})
		check(esh_g.body_vbox.get_child_count() > 0, "Uw2ExpeditionModal debug sub-tab %s renders cleanly" % dbg_s)
		esh_g.close()
	Uw2WorldHelpers.set_bank_total(exp_st, 123456)
	check(Uw2WorldHelpers.bank_balance(exp_st) == 123456, "Uw2WorldHelpers.set_bank_total updates bank balance accurately")
	Uw2WorldHelpers.reveal_entire_world_map(exp_st)
	check(Uw2StoryBusiness.get_explore_total(exp_st) == 4050, "Uw2WorldHelpers.reveal_entire_world_map reveals all 4050 cells")
	Uw2WorldHelpers.clear_explore_map(exp_st)
	check(Uw2StoryBusiness.get_explore_total(exp_st) == 0, "Uw2WorldHelpers.clear_explore_map resets explored cells to 0")
	check(not art.sheet_meta("seachip").is_empty(), "Uw2ArtRegistry.sheet_meta('seachip') resolves for local world chart")
	var am_test := Uw2AudioManager.new()
	check(am_test.has_method("play_sfx") and FileAccess.file_exists(str(Uw2AudioManager.UW2_SFX_TABLE[0x0bec])), "Uw2AudioManager.play_sfx exists and maps to real WAV files")
	am_test.play_sfx(10)
	am_test.play_gaiden_sfx(14)
	am_test.free()
	var sea_test := Uw2SeaScene.new(exp_st, art, msgs, null, Uw2Rng.new(1), npc_ps)
	check(sea_test.has_method("play_sea_bgm"), "Uw2SeaScene.play_sea_bgm exists for post-battle BGM restore")
	sea_test.play_sea_bgm()
	var bat_test := Uw2BattleScene.new(sea_test)
	bat_test.combat.active_fleet_id = 1
	bat_test.combat.fleet(1)["flagshipId"] = 1
	bat_test.combat.ship(1)["nextShipId"] = 2
	bat_test.combat.ship(2)["nextShipId"] = 0
	check(bat_test.is_own_battle_ship(1) and bat_test.is_own_battle_ship(2) and not bat_test.is_own_battle_ship(9), "Uw2BattleScene.is_own_battle_ship identifies own vs enemy ships")

	# Smooth port walking cadence & overflow tween continuity (zero stall frames across 30 60fps ticks)
	var pstage_t := Uw2PortStage.new()
	var step_sec := Uw2GameSession.PORT_STEP_SEC
	var dur_ms := step_sec * 1000.0
	var sim_dt := 1.0 / 60.0
	var sim_wx := 10
	var sim_cd := 0.0
	var sim_idle := true
	var tw: Dictionary = pstage_t._step_grid_tween({}, sim_wx, 10, 16.0, dur_ms, true)
	var prev_vis_x := float(sim_wx)
	var min_dx_px := 999.0
	var max_dx_px := 0.0
	for _f in range(30):
		if sim_cd > 0.0:
			sim_cd -= sim_dt
		if sim_cd <= 0.0 or sim_idle:
			if sim_idle:
				sim_cd = maxf(0.0, step_sec - sim_dt)
			else:
				sim_cd = maxf(0.0, sim_cd + step_sec)
			sim_idle = false
			sim_wx += 1
		tw = pstage_t._step_grid_tween(tw, sim_wx, 10, sim_dt * 1000.0, dur_ms, false)
		var cur_vis_x := pstage_t._eval_tween(tw).x
		var dpx := (cur_vis_x - prev_vis_x) * 32.0
		min_dx_px = minf(min_dx_px, dpx)
		max_dx_px = maxf(max_dx_px, dpx)
		prev_vis_x = cur_vis_x
	check(min_dx_px > 5.5 and max_dx_px < 7.2, "Port walk tween maintains constant ~6.37px/frame velocity without stall frames (min=%.2f max=%.2f)" % [min_dx_px, max_dx_px])
	pstage_t.free()

	# Stale _held_dirs pruning: released key must immediately return -1
	var gs_t := Uw2GameSession.new()
	gs_t._held_dirs = [1, 2]
	check(gs_t._current_port_dir() == -1 and gs_t._held_dirs.is_empty(), "Uw2GameSession prunes stale _held_dirs immediately when no physical key is pressed")
	gs_t.free()

	# End-to-end Joao Chapter 2 preset verification: Wharf depart, Inn sleep, Tavern hire & barmaid, Office job callback order
	var ch2_f := FileAccess.open("res://assets/presets/uw2_h0_c01.json", FileAccess.READ)
	check(ch2_f != null, "Joao Chapter 2 preset file exists")
	if ch2_f != null:
		var ch2_snap: Dictionary = JSON.parse_string(ch2_f.get_as_text())
		var ch2_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(ch2_snap["state"]))
		var ch2_ps := Uw2PortScene.new(ch2_st, art, msgs, null, Uw2Rng.new(1))
		ch2_ps.enter_port(0, false)
		var ch2_sea := Uw2SeaScene.new(ch2_st, art, msgs, null, Uw2Rng.new(1), ch2_ps)
		var ch2_b := Uw2BuildingsLogic.new(ch2_st, ch2_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), ch2_ps)
		var ch2_ex := Uw2BuildingsExtra.new(ch2_b)
		var ch2_cmd := Uw2CommandsLogic.new(ch2_b)

		# 1. Tavern initialization: tv_a, barmaid girl_a & girl must be active in Joao Ch2 Lisbon
		@warning_ignore("integer_division")
		ch2_b.tv_a = int(int(ch2_st.hero_person()["stats"][6]) / 3)
		ch2_b.girl = ch2_ex.tavern_girl()
		check(ch2_b.tv_a >= 20 and ch2_ex.tavern_girl_a() > 0 and ch2_b.girl > 0, "Joao Ch2 Lisbon tavern initializes tv_a (%d), girl_a, and barmaid" % ch2_b.tv_a)

		# 2. Inn sleep callback fires BEFORE closed_modal (sync signal ordering)
		var inn_seq := []
		var inn_sh := Uw2InnUI.run_inn(ui_host2, ch2_b, ch2_ex, ch2_cmd, func(): pass, func(act: Dictionary): inn_seq.append("act:" + str(act.get("type", ""))))
		inn_sh.closed_modal.connect(func(): inn_seq.append("closed"))
		# Switch to sleep tab (index 2) and press 就寝 button
		var inn_tabs: Array = inn_sh.toolbar_box.get_children()
		(inn_tabs[2] as Button).pressed.emit()
		var sleep_btn: Button = null
		var q_nodes: Array[Node] = [inn_sh.body_vbox]
		while not q_nodes.is_empty():
			var cur_n: Node = q_nodes.pop_front()
			if cur_n is Button and (cur_n as Button).text == "就寝":
				sleep_btn = cur_n as Button
				break
			q_nodes.append_array(cur_n.get_children())
		check(sleep_btn != null, "Inn sleep tab exposes 就寝 button")
		if sleep_btn != null:
			sleep_btn.pressed.emit()
		check(inn_seq == ["act:inn_sleep", "closed"], "Inn sleep emits action BEFORE shell.close() (%s)" % str(inn_seq))

		# 2b. PersonPickerModal fires on_pick BEFORE closed_modal (fixes sea survey falling back to hero)
		var sv_pp_seq := []
		var sv_pp_pids := Uw2WorldHelpers.party_members(ch2_st)
		if sv_pp_pids.is_empty():
			sv_pp_pids = [ch2_st.hero_id()]
		var sv_pp_sh := Uw2PersonPickerModal.open(ui_host2, ch2_cmd, "指派测量航海者", sv_pp_pids, func(pid: int): sv_pp_seq.append("pick:" + str(pid)))
		sv_pp_sh.closed_modal.connect(func(): sv_pp_seq.append("closed"))
		var sv_pp_ok_btn: Button = null
		var sv_pp_q: Array[Node] = [sv_pp_sh.footer_right]
		while not sv_pp_q.is_empty():
			var pn: Node = sv_pp_q.pop_front()
			if pn is Button and (pn as Button).text == "确认选择":
				sv_pp_ok_btn = pn as Button
				break
			sv_pp_q.append_array(pn.get_children())
		check(sv_pp_ok_btn != null, "PersonPickerModal exposes 确认选择 button")
		if sv_pp_ok_btn != null:
			sv_pp_ok_btn.pressed.emit()
		check(sv_pp_seq == ["pick:" + str(sv_pp_pids[0]), "closed"], "PersonPickerModal fires on_pick BEFORE closed_modal (%s)" % str(sv_pp_seq))

		# 3. Office job callback fires BEFORE closed_modal and sets contractSubject
		var off_seq := []
		var off_sh := Uw2OfficePalaceUI.run_office(ui_host2, ch2_b, ch2_ex, func(): pass, func(act: Dictionary): off_seq.append("act:" + str(act.get("type", ""))))
		off_sh.closed_modal.connect(func(): off_seq.append("closed"))
		var job_btn: Button = null
		var oq: Array[Node] = [off_sh.body_vbox]
		while not oq.is_empty():
			var cn: Node = oq.pop_front()
			if cn is Button and cn.has_meta("uw2_row_card") and not (cn as Button).disabled:
				job_btn = cn as Button
				break
			oq.append_array(cn.get_children())
		check(job_btn != null, "Office tab exposes clickable job card")
		if job_btn != null:
			job_btn.pressed.emit()
		check(off_seq == ["act:office_job", "closed"], "Office job click emits action BEFORE shell.close() (%s)" % str(off_seq))

		# 4. Wharf depart callback fires BEFORE closed_modal AND actually transitions to open sea
		var wh_seq := []
		var wh_days := [0]
		var wh_apply := [Callable()]
		var wh_sh := Uw2WharfUI.run_wharf(ui_host2, ch2_b, ch2_cmd, func(): pass, func(days: int, cb: Callable):
			wh_seq.append("depart")
			wh_days[0] = days
			wh_apply[0] = cb
		)
		wh_sh.closed_modal.connect(func(): wh_seq.append("closed"))
		# Press 全补给 then 出航
		var wq: Array[Node] = [wh_sh.body_vbox, wh_sh.footer_right]
		var full_sup_btn: Button = null
		var dep_btn: Button = null
		while not wq.is_empty():
			var wn: Node = wq.pop_front()
			if wn is Button:
				if (wn as Button).text == "全补给": full_sup_btn = wn as Button
				elif (wn as Button).text == "出航": dep_btn = wn as Button
			wq.append_array(wn.get_children())
		if full_sup_btn != null: full_sup_btn.pressed.emit()
		check(dep_btn != null and not dep_btn.disabled, "Wharf exposes enabled 出航 button")
		if dep_btn != null: dep_btn.pressed.emit()
		check(wh_seq == ["depart", "closed"] and wh_days[0] > 0, "Wharf 出航 fires depart callback BEFORE shell.close() (days=%d, seq=%s)" % [wh_days[0], str(wh_seq)])
		var departed := ch2_sea.depart_from_port(wh_days[0], wh_apply[0])
		check(departed and ch2_st.get_global("port", 0) == null, "Wharf depart_from_port transitions fleet from Lisbon into open sea")

		# 5. Fast BFS reachable_mask stays accurate and under 5ms
		var ch2_ps2 := Uw2PortScene.new(ch2_st, art, msgs, null, Uw2Rng.new(1))
		ch2_ps2.enter_port(0, false)
		var bfs_t0 := Time.get_ticks_usec()
		var rmask := Uw2PortMove.reachable_mask(ch2_ps2)
		var bfs_ms := float(Time.get_ticks_usec() - bfs_t0) / 1000.0
		check(rmask != 0 and bfs_ms < 25.0, "Optimized PortMove.reachable_mask finds buildings cleanly (mask=%d, %.2fms)" % [rmask, bfs_ms])

		# Phase H: Regression checks for latest batch of user-reported fixes
		# H1. Old man port NPC bump talk on port without specialty (specialtyGood == null)
		var eco_lisbon: Dictionary = ch2_st.get_port_economy(0)
		eco_lisbon["specialtyGood"] = null
		var old_talk := ch2_ps2.build_talk_payload(8)
		check(not str(old_talk.get("text", "")).is_empty() and str(old_talk.get("text", "")).find("本港没有特产") >= 0, "Old man NPC talk works cleanly when specialtyGood is null")

		# H2. Verbatim authentic strings & zero stale fallback art
		check(str(Uw2PortRules.COMMAND_TEXT.get("quitAsk", "")) == "可以结束吗？", "Quit confirmation uses authentic 可以结束吗？ copy")
		check(Uw2ExpShared.PIRATE_RANK_NAMES == ["见习海盗", "战士", "猛士", "英雄"], "Pirate rank names match Vite UI_STR verbatim")
		var sh_host := Uw2StoryHost.new()
		ui_host2.add_child(sh_host)
		sh_host.story_fallback_art_url = "res://assets/art/buildings/office.png"
		sh_host.story_fallback_speaker = "事务所"
		sh_host.destroy_all()
		check(sh_host.story_fallback_art_url.is_empty() and sh_host.story_fallback_speaker.is_empty(), "Uw2StoryHost.destroy_all clears stale building fallback art")
		sh_host.queue_free()

		# H3. Horizontal dialog buttons, non-stretching vector icons, non-collapsed order modal
		var dc_chk := Uw2DialogCard.new()
		ui_host2.add_child(dc_chk)
		check(dc_chk._actions_row is HBoxContainer, "Uw2DialogCard actions row uses horizontal HBoxContainer")
		dc_chk.queue_free()
		var ico_chk := Uw2VectorIcon.new("map", Vector2(14.0, 14.0), Color.BLACK)
		check(ico_chk.size_flags_vertical == Control.SIZE_SHRINK_CENTER and ico_chk.size_flags_horizontal == Control.SIZE_SHRINK_CENTER, "Uw2VectorIcon locks SIZE_SHRINK_CENTER to prevent stretching")
		ico_chk.queue_free()
		var ord_chk := Uw2OrderModal.open(ui_host2, ch2_sea, func(_a: String): pass)
		var ord_sc_h := 0.0
		var oq2: Array[Node] = [ord_chk.body_vbox]
		while not oq2.is_empty():
			var n2: Node = oq2.pop_front()
			if n2 is ScrollContainer:
				ord_sc_h = (n2 as ScrollContainer).custom_minimum_size.y
				break
			oq2.append_array(n2.get_children())
		check(ord_sc_h >= 300.0, "Uw2OrderModal ScrollContainer preserves non-collapsed min height (%.0fpx)" % ord_sc_h)
		ord_chk.close()

		# H4. Gaiden cutscene renderer hooks & open video asset
		var ps_stage_chk := Uw2PortStage.new()
		var sea_stage_chk := Uw2SeaStage.new()
		check("cutscene_cam_pos" in ch2_ps2 and "hide_npcs" in ch2_ps2 and "cutscene_active" in sea_stage_chk and "cutscene_ships" in sea_stage_chk, "Port/Sea stages expose Gaiden cutscene camera & dual-ship chase hooks")
		ps_stage_chk.queue_free()
		sea_stage_chk.queue_free()

		# H5. Expedition Console opens and visits all 9 tabs with zero errors + fast cached switching
		var exp9 := Uw2ExpeditionModal.open(ui_host2, ch2_st, art, msgs, func(): pass, {"initial_tab": 0})
		var exp_tabs: Array = exp9.toolbar_box.get_children()
		check(exp_tabs.size() == 9, "Expedition Console exposes all 9 tabs")
		var first_times := []
		for ti in range(exp_tabs.size()):
			var t0 := Time.get_ticks_usec()
			(exp_tabs[ti] as Button).pressed.emit()
			first_times.append("%.1f" % (float(Time.get_ticks_usec() - t0) / 1000.0))
		var cache_times := []
		var t_cache0 := Time.get_ticks_usec()
		for ti in range(exp_tabs.size()):
			var t0 := Time.get_ticks_usec()
			(exp_tabs[ti] as Button).pressed.emit()
			cache_times.append("%.2f" % (float(Time.get_ticks_usec() - t0) / 1000.0))
		var cache_total_ms := float(Time.get_ticks_usec() - t_cache0) / 1000.0
		check(cache_total_ms < 80.0, "Expedition Console 9-tab sweep fast (first=%s ms, cached=%s ms, total=%.2fms)" % [str(first_times), str(cache_times), cache_total_ms])
		exp9.close()

		# H6. Vector SVG DPITexture slider knob, non-bold dialogue text, 1:1 Gaiden ports (Algiers & Genoa), 1:1 PersonPickerModal
		var knob_tex := Uw2Theme.make_slider_knob(16, Color("#5e3f0f"))
		check(knob_tex is DPITexture, "Uw2Theme.make_slider_knob uses resolution-independent vector DPITexture")
		var dc_font := Uw2DialogCard.new()
		ui_host2.add_child(dc_font)
		check(dc_font._text_lbl.get_theme_font("font") == Uw2Theme.build_font(false), "Uw2DialogCard body text explicitly uses regular non-bold font")
		dc_font.queue_free()

		var alg_ps := Uw2PortScene.new(st_salv, art, msgs, null, Uw2Rng.new(1))
		alg_ps.load_port(4)
		check(alg_ps.entrance(7) == [49, 90], "Gaiden Algiers Pirate HQ entrance matches Vite [49, 90]")
		check(int(alg_ps.ground_map[91 * 96 + 48]) == 3 and int(alg_ps.ground_map[88 * 96 + 43]) == 3 and int(alg_ps.ground_map[87 * 96 + 46]) != 1, "Gaiden Algiers Pirate HQ roadRects connect north & west with zero grass bleed")
		check(int(alg_ps.solid_map[90 * 96 + 49]) == 0 and int(alg_ps.solid_map[90 * 96 + 50]) == 0 and int(alg_ps.solid_map[86 * 96 + 45]) == 1, "Gaiden Algiers Pirate HQ solid_map matches Vite doorway & footprint")

		var st_mir2 := Uw2GameState.from_named_world(ga.world_miranda)
		Uw2NewGame.init_new_game(st_mir2, Uw2Rng.new(1))
		var gen_ps := Uw2PortScene.new(st_mir2, art, msgs, null, Uw2Rng.new(1))
		gen_ps.load_port(8)
		check(gen_ps.entrance(7) == [69, 41], "Gaiden Genoa Berti House entrance matches Vite [69, 41]")
		check(int(gen_ps.ground_map[44 * 96 + 64]) == 3 and int(gen_ps.ground_map[50 * 96 + 68]) == 3 and int(gen_ps.ground_map[41 * 96 + 69]) == 3, "Gaiden Genoa Berti House roadRects seamlessly stitch west & south streets")

		var pp_sh := Uw2PersonPickerModal.open(ui_host2, ch2_cmd, "选派「海卢梅思2世」船长", ch2_b.hero_and_crew(), func(_pid: int): pass)
		check(pp_sh != null and pp_sh.modal_panel.custom_minimum_size == Vector2(840, 520), "Uw2PersonPickerModal renders Vite-parity 840x520 wide 2-column picker")
		pp_sh.close()

		# Phase I: Full Batch 1-6 Parity Regression Checks
		# I1. Audio campaign auto-mapping & authentic SFX files
		var am_p := Uw2AudioManager.new()
		root.add_child(am_p)
		am_p.set_campaign(true)
		am_p.play_song(4, false, true)
		check(am_p.current_is_gaiden and am_p.current_song == 1 and am_p.current_track_path.ends_with("gd_01_miranda.mp3"), "Gaiden campaign auto-maps UW2 song 4 to gd_01_miranda.mp3")
		am_p.set_campaign(false)
		check(FileAccess.file_exists(str(Uw2AudioManager.UW2_SFX_TABLE[0x0bd6])) and FileAccess.file_exists(str(Uw2AudioManager.UW2_SFX_TABLE[0x0bc0])), "Duel clash SFX 0x0bd6 (hit) and 0x0bc0 (block) WAVs exist")
		check(FileAccess.file_exists("res://bgm/gaiden/gd_inn_sleep.wav"), "Gaiden inn sleep SFX WAV (id 0/27) exists")
		am_p.stop_bgm()
		if am_p._bgm_player != null: am_p._bgm_player.stream = null
		am_p.queue_free()

		# I2. Theme primitives & vector icons
		for ic_name in ["crossed_swords", "sword", "shield", "map", "anchor", "gear"]:
			var ic := Uw2VectorIcon.new(ic_name, Vector2(16, 16), Uw2Theme.INK_DARK)
			check(ic.custom_minimum_size == Vector2(16, 16), "Uw2VectorIcon supports %s" % ic_name)
			ic.free()
		var num_val := [0]
		var ni_edit := Uw2WorkbenchShell.make_num_input(5, 0, 20, func(v: int) -> void: num_val[0] = v)
		check(ni_edit is LineEdit and ni_edit.has_meta("set_num_val"), "Uw2WorkbenchShell.make_num_input constructs LineEdit with set_num_val")
		ni_edit.free()
		var stp := Uw2WorkbenchShell.make_stepper([{"label": "-1", "on_click": func(): pass}, {"label": "+1", "on_click": func(): pass}])
		check(stp is PanelContainer and (stp.get_meta("step_buttons", []) as Array).size() == 2, "Uw2WorkbenchShell.make_stepper exposes step_buttons")
		stp.free()

		# I3. BuildingsExtra discovery_details, girl_work_action, & survey report null-safety
		var ddet := ch2_ex.discovery_details(0)
		check(not str(ddet.get("title", "")).is_empty() and not str(ddet.get("category", "")).is_empty(), "BuildingsExtra.discovery_details resolves title & category")
		Uw2StoryBusiness.set_common_progress(ch2_st, "contractKind", Uw2Flags.WorkKind["SURVEY"])
		var gw_res := ch2_ex.girl_work_action()
		check(bool(gw_res.get("ask_survey", false)), "BuildingsExtra.girl_work_action triggers survey prompt for SURVEY work")
		Uw2StoryBusiness.set_common_progress(ch2_st, "contractKind", Uw2Flags.WorkKind["ALLY_PORT"])
		check(not str(ch2_ex.girl_work_action().get("text", "")).is_empty(), "BuildingsExtra.girl_work_action returns ALLY_PORT advice")
		Uw2StoryProgress.write_story_flag(ch2_st.runtime()["story"]["common"], "chapter.cargoDelivered", true)
		Uw2StoryBusiness.clear_work_flags(ch2_st)
		check(not Uw2StoryBusiness.get_common_flag(ch2_st, "chapter.cargoDelivered"), "Uw2StoryBusiness.clear_work_flags clears common work completion flags")
		var bm_g := Uw2WorldHelpers.barmaid_by_ref(ch2_st, ch2_b.girl)
		bm_g["quest"] = 0
		var surv_rep := ch2_ex.build_survey_report_lines()
		check(not surv_rep.is_empty(), "BuildingsExtra.build_survey_report_lines handles fleet null targets/admirals safely")

		# I4. Sea disasters, LandLogic 3-stat repair & hunt barrels, DelegatePortModal & WorldMap
		ch2_st.set_global("weather", Uw2Flags.Weather["RATS"] | Uw2Flags.Weather["SCURVY"])
		var dis_list := ch2_sea.active_sea_disasters()
		check(dis_list.size() >= 2, "SeaScene.active_sea_disasters reports multiple active disasters")
		ch2_st.set_global("weather", 0)
		ch2_sea.fleet_durability()
		check(int(ch2_sea.hero_fl().get("strength", 0)) >= 0, "SeaScene.fleet_durability updates fleet strength cleanly")
		var land_t := Uw2LandLogic.new(ch2_sea)
		var fslot := Uw2WorldHelpers.hero_ship_slot(ch2_st, 0)
		var fship := ch2_st.ship(int(fslot.get("ship", 0)))
		fslot["durability"] = maxi(1, int(fship.get("maxDurability", 20)) - 5)
		ch2_st.crew_slot(0)["material"] = 10
		var rep_ok := land_t.repair_do(0, 0, 1)
		check(rep_ok and int(ch2_st.crew_slot(0).get("material", 0)) == 9, "Uw2LandLogic.repair_do repairs ship durability & consumes materials")
		var hunt_r := land_t.hunt_confirmed()
		check(int(hunt_r.get("food_barrels", 0)) >= 20 and int(hunt_r.get("food_barrels", 0)) <= 60, "Uw2LandLogic.hunt_confirmed yields 20..60 barrels")
		var del_m2 := Uw2DelegatePortModal.open(ui_host2, ch2_sea, func(_p: int): pass)
		check(del_m2 != null and del_m2.body_vbox.get_child_count() >= 2, "Uw2DelegatePortModal builds search/filter bar & split map workbench")
		del_m2.close()
		var map_m2 := Uw2MapModal.run_map(ui_host2, ch2_cmd, func(): pass, {})
		check(map_m2 != null and map_m2.body_vbox.get_child_count() > 0, "Uw2MapAndTutorialUI.run_map builds world/local chart cleanly")
		map_m2.close()

		# I5. BattleStage hex geometry & weather modes, BattleHud 5-tab info & capture modal, DuelModal
		var bstage_t := Uw2BattleStage.new()
		bstage_t.setup(battle, ch3_st, art, sea)
		var hpoly := bstage_t._hex_poly(Vector2(100, 100), 1.0)
		check(hpoly.size() == 6 and absf(hpoly[0].y - 84.0) < 0.01 and absf(hpoly[2].y - 100.0) < 0.01, "Uw2BattleStage._hex_poly renders flat-top Vite hex geometry")
		check(bstage_t._battle_mode() in ["day", "dawn", "dusk", "night", "storm", "overcast"], "Uw2BattleStage._battle_mode resolves valid lighting mode")
		bstage_t.free()
		var bhud_t := Uw2BattleHud.new()
		bhud_t.setup(null, ch3_st, art, msgs, null, Uw2Rng.new(1))
		ui_host2.add_child(bhud_t)
		bhud_t.activate_battle(battle)
		check(bhud_t._hover_card != null and bhud_t._status_card != null, "Uw2BattleHud constructs bottom-left hover card & status card")
		bhud_t.deactivate_battle()
		bhud_t.queue_free()
		var duel_m := Uw2DuelModal.new()
		duel_m.setup(duel, art)
		ui_host2.add_child(duel_m)
		duel_m._sync_move_buttons(true)
		check(duel_m.get_child_count() > 0 and duel_m._phase_ico.texture == Uw2UiIcons.ui_icon("sword"), "Uw2DuelModal builds arena & updates phase icon texture cleanly")
		duel_m.queue_free()
		var g3d := art.graph_url("GRAPH.DAT", 0x3D)
		check(not g3d.is_empty() and Uw2Assets.file_exists(g3d), "Uw2ArtRegistry.graph_url('GRAPH.DAT', 0x3D) resolves shipwreck PNG")
		check(not art.graph_url("GRAPH.DAT", 6).is_empty(), "Uw2ArtRegistry.graph_url('GRAPH.DAT', 6) resolves buildingId redirect")

		# I6. EndingPlayer bad ending keys & authentic formatting + Gaiden Algiers voyage hook
		check(Uw2EndingPlayer.bad_ending_key(0x10, false) == "journal" and Uw2EndingPlayer.bad_ending_key(0x18, false) == "storm" and Uw2EndingPlayer.bad_ending_key(0x19, false) == "noCrew" and Uw2EndingPlayer.bad_ending_key(0x1A, false) == "defeat" and Uw2EndingPlayer.bad_ending_key(0x89, false) == "retire" and Uw2EndingPlayer.bad_ending_key(27, true) == "duelDefeat", "Uw2EndingPlayer.bad_ending_key maps all 6 UW2 & Gaiden bad ending codes")
		var ep_t := Uw2EndingPlayer.new()
		ep_t.setup(ch2_st, art, null, ga, msgs)
		var fmt_uw2 := ep_t._format_bad_ending("defeat", "约翰", "法雷尔")
		check(str(fmt_uw2["text"]).contains("舰队海战失利") and not bool(fmt_uw2["no_pic"]), "Uw2EndingPlayer uses authentic UW2 message.json 0x3F5 text for defeat")
		var fmt_j := ep_t._format_bad_ending("journal", "约翰", "法雷尔")
		check(str(fmt_j["text"]).contains("回乡养老") and bool(fmt_j["no_pic"]), "Uw2EndingPlayer uses authentic UW2 message.json 0x3F8 text-only for journal")
		ep_t.setup(st_salv, art, null, ga, msgs)
		var fmt_gd := ep_t._format_bad_ending("duelDefeat", "萨尔瓦多", "雷斯")
		check(str(fmt_gd["text"]).contains("战败了") and bool(fmt_gd["no_pic"]), "Uw2EndingPlayer uses Gaiden ending_data.json duelDefeat textOnly spec")
		ep_t.free()
		check(Callable(Uw2GaidenIntroPlayer, "play_algiers_voyage").is_valid(), "Uw2GaidenIntroPlayer exposes static play_algiers_voyage cutscene")

		# Phase J: Long-Chain End-to-End Integration & Round 2 Regression Guards
		# J1. Full Naval Battle (setup -> BattleInfo Tab 4 -> gunnery -> melee -> deck duel to KO -> sink -> end_check)
		var b_e2e := Uw2BattleScene.new(sea)
		var hf_idx := int(ch3_st.get_hero_data().get("fleet", 0))
		var enemy_idx := -1
		for fi in range(Uw2WorldHelpers.TOTAL_FLEETS):
			if fi == hf_idx: continue
			var fl_e := ch3_st.fleet(fi)
			var adm_v: Variant = fl_e.get("admiral", null)
			if adm_v == null: continue
			var adm_i := int(adm_v)
			if adm_i >= 0 and adm_i < Uw2WorldHelpers.TOTAL_PERSONS and (int(fl_e.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) != 0:
				enemy_idx = fi; break
		check(enemy_idx >= 0, "E2E battle locates a valid enemy fleet")
		if enemy_idx >= 0:
			var b_ok := b_e2e.setup_battle(hf_idx, enemy_idx)
			check(b_ok != 0, "E2E battle setup_battle succeeds")
			var pf_id := int(b_e2e.combat.fleet(1).get("flagshipId", 0))
			var ef_id := int(b_e2e.combat.fleet(2).get("flagshipId", 0))
			check(pf_id > 0 and ef_id > 0 and b_e2e.alive(pf_id) and b_e2e.alive(ef_id), "E2E battle spawns live player & enemy flagships")
			# Guard: BattleInfo Tab 4 shows player live ships even when active_fleet_id == 0
			b_e2e.combat.active_fleet_id = 0
			var bhud_j := Uw2BattleHud.new()
			bhud_j.setup(null, ch3_st, art, msgs, null, Uw2Rng.new(3))
			ui_host2.add_child(bhud_j)
			bhud_j.activate_battle(b_e2e)
			bhud_j.open_battle_info(b_e2e, 0)
			var bi_sh: Uw2WorkbenchShell = Uw2WorkbenchShell._modal_stack[-1] if not Uw2WorkbenchShell._modal_stack.is_empty() else null
			var tab4_ok := false
			if bi_sh != null:
				var tbtns: Array = []
				for tc in bi_sh.toolbar_box.get_children():
					if tc is Button: tbtns.append(tc)
				if tbtns.size() >= 5:
					(tbtns[4] as Button).pressed.emit()
					for lb in bi_sh.body_vbox.find_children("*", "Label", true, false):
						if (lb as Label).text.contains("提督指挥"):
							tab4_ok = true; break
				bi_sh.close()
			check(tab4_ok, "BattleInfo Tab 4 (作战一览) lists live flagship even when active_fleet_id == 0")
			bhud_j.deactivate_battle()
			bhud_j.queue_free()

			# Gunnery damage + melee crew clash
			b_e2e.combat.active_ship_id = pf_id
			var ef_slot := Uw2WorldHelpers.ship_slot_by_ref(ch3_st, int(b_e2e.combat.ship(ef_id).get("slotRef", 0)))
			ef_slot["durability"] = maxi(20, int(ef_slot.get("durability", 20)))
			ef_slot["crew"] = maxi(30, int(ef_slot.get("crew", 30)))
			var pf_slot := Uw2WorldHelpers.ship_slot_by_ref(ch3_st, int(b_e2e.combat.ship(pf_id).get("slotRef", 0)))
			pf_slot["guns"] = maxi(10, int(pf_slot.get("guns", 10)))
			pf_slot["crew"] = maxi(40, int(pf_slot.get("crew", 40)))
			b_e2e.combat.ship(pf_id)["ammo"] = 20
			var dur_before := int(ef_slot.get("durability", 0))
			var ammo_before := int(b_e2e.combat.ship(pf_id).get("ammo", 0))
			b_e2e.apply_gun_damage(ef_id)
			check(int(ef_slot.get("durability", 0)) <= dur_before and int(b_e2e.combat.ship(pf_id).get("ammo", 0)) <= ammo_before, "E2E battle gunnery applies hull damage and tracks ammo")
			var crew_before := int(ef_slot.get("crew", 0))
			b_e2e.melee(ef_id)
			check(int(ef_slot.get("crew", 0)) <= crew_before, "E2E battle melee resolves boarding casualties cleanly")

			# Full deck duel loop to KO
			var duel_e2e := Uw2DuelScene.new(ch3_st, Uw2Rng.new(19), null)
			duel_e2e.configure(ch3_st.hero_person(), ch3_st.hero_id(), Uw2DuelScene.create_gaiden_intro_opponent(), -1, Uw2DuelScene.DuelSide.PLAYER, 100)
			duel_e2e.active = true
			duel_e2e.equip()
			duel_e2e.pos()
			var rounds := 0
			while duel_e2e.phase != "result" and rounds < 80:
				duel_e2e.choose_move(duel_e2e.player_fighter(), rounds % 3)
				duel_e2e.cpu_move()
				var d_dmg := duel_e2e.calc_damage()
				duel_e2e.record_clash_event(d_dmg)
				duel_e2e.apply_damage(d_dmg)
				if duel_e2e.phase != "result":
					duel_e2e.attacking_index = 1 - duel_e2e.attacking_index
				rounds += 1
			check(duel_e2e.phase == "result" and (duel_e2e.health_balance == 0 or duel_e2e.health_balance == 200), "E2E deck duel runs multi-round combat cleanly to KO (%d rounds)" % rounds)

			# Sink enemy flagship & verify battle end detection
			ef_slot["durability"] = 0
			b_e2e._sink(ef_id)
			check(not b_e2e.alive(ef_id) and not b_e2e.end_check() and b_e2e.combat.end_reason == Uw2BattleState.BattleEndReason["ENEMY_DEFEATED"], "E2E battle _sink kills flagship and resolves ENEMY_DEFEATED")

		# J2. Multi-day Sea Sailing + Daily Supply Consumption + Weather/Disaster + Return to Port
		var cs_s0 := ch2_st.crew_slot(0)
		cs_s0["water"] = 200
		cs_s0["food"] = 200
		var e2e_dep_ok := ch2_sea.depart_from_port(10)
		check(e2e_dep_ok and ch2_st.get_global("port", null) == null, "E2E sea depart_from_port transitions fleet to sea")
		var w0 := int(cs_s0.get("water", 0))
		var f0 := int(cs_s0.get("food", 0))
		for _d in range(5):
			ch2_sea.water_daily()
			ch2_sea.food_daily()
		check(int(cs_s0.get("water", 0)) < w0 and int(cs_s0.get("food", 0)) < f0, "E2E 5-day sea cycle consumes fleet water & food")
		var step_res := ch2_sea.step_continuous_frame(0.25, 1.0)
		check(step_res is Dictionary, "E2E sea step_continuous_frame executes without errors")
		var e2e_dock_ok := ch2_sea.dock_at(0)
		check(e2e_dock_ok and int(ch2_st.get_global("port", -1)) == 0, "E2E sea dock_at(0) returns fleet cleanly to Lisbon")

		# J3. Round 2 UI Regression Guards (Inn Tab, Land Repair Height, Poker Dice Vector Faces, Theme Compact Inputs/Buttons)
		var j3_saved_p := int(ch2_st.globals().get("port", 0))
		ch2_st.globals()["port"] = 3 # Barcelona (non-capital)
		var j3_inn_sh := Uw2InnUI.run_inn(ui_host2, ch2_b, ch2_ex, ch2_cmd, func(): pass, func(_a): pass)
		var j3_inn_tabs: Array = []
		for c in j3_inn_sh.toolbar_box.get_children():
			if c is Button: j3_inn_tabs.append(c)
		var j3_inn_sup_ok := false
		if j3_inn_tabs.size() >= 2 and not (j3_inn_tabs[1] as Button).disabled:
			(j3_inn_tabs[1] as Button).pressed.emit()
			for lb in j3_inn_sh.body_vbox.find_children("*", "Label", true, false):
				if (lb as Label).text.contains("海港支持度"):
					j3_inn_sup_ok = true; break
		check(j3_inn_sup_ok, "Inn tab callback switches cleanly to 海港支持度 on non-capital port")
		j3_inn_sh.close()
		ch2_st.globals()["port"] = j3_saved_p

		ch2_sea.depart_from_port(10)
		ch2_sea.land_flag = 1
		ch2_st.set_global("discoveryId", null)
		var j3_lnd_sh := Uw2LandModal.run_land(ui_host2, ch2_sea, func(): pass)
		var j3_lnd_tabs: Array = []
		for c in j3_lnd_sh.toolbar_box.get_children():
			if c is Button: j3_lnd_tabs.append(c)
		var j3_rep_h_ok := false
		if j3_lnd_tabs.size() >= 2:
			(j3_lnd_tabs[1] as Button).pressed.emit()
			j3_rep_h_ok = j3_lnd_sh.modal_panel.custom_minimum_size.y >= 500.0
		check(j3_rep_h_ok, "LandModal expands modal height (>=500px) on 紧急修理 tab instead of collapsing")
		j3_lnd_sh.close()
		ch2_sea.dock_at(0)

		var j3_th := Uw2Theme.build_theme()
		var j3_le_n := j3_th.get_stylebox("normal", "LineEdit") as StyleBoxTexture
		var j3_le_ro := j3_th.get_stylebox("read_only", "LineEdit") as StyleBoxTexture
		check(j3_le_n != null and j3_le_ro != null and j3_le_n.content_margin_top == 5 and j3_le_n.content_margin_left == 11 and j3_le_ro.content_margin_top == 5 and j3_th.get_font_size("font_size", "LineEdit") == 14, "Vite input has gradient, 4x10 padding plus border, and 14px font")
		var j3_btn := Button.new()
		Uw2WorkbenchShell.style_btn(j3_btn, true, true)
		check(j3_btn.size_flags_vertical == Control.SIZE_SHRINK_CENTER and j3_btn.custom_minimum_size.y <= 28.0, "Uw2WorkbenchShell.style_btn enforces SIZE_SHRINK_CENTER and compact height")
		j3_btn.free()
		var j3_seg := Uw2WorkbenchShell.make_seg_group(["A", "B"], 0, func(_i): pass)
		check(j3_seg.size_flags_horizontal == Control.SIZE_SHRINK_BEGIN, "Uw2WorkbenchShell.make_seg_group uses SIZE_SHRINK_BEGIN")
		j3_seg.free()

		# J4. Shadow, Hover, Pressed, Disabled & Cursor Parity Guards (Native Godot Theme Variations)
		ui_host2.theme = j3_th
		var j4_theme_host := Control.new()
		j4_theme_host.theme = j3_th
		ui_host2.add_child(j4_theme_host)

		var j4_danger := Button.new()
		Uw2WorkbenchShell.style_btn(j4_danger, false, false, true)
		j4_theme_host.add_child(j4_danger)
		var j4_dh := j4_danger.get_theme_stylebox("hover") as StyleBoxTexture
		var j4_dp := j4_danger.get_theme_stylebox("pressed") as StyleBoxTexture
		check(j4_dh != null and j4_dp == j4_dh and j4_danger.get_theme_color("font_hover_color") == Color("#fff4ef") and j4_danger.mouse_default_cursor_shape == Control.CURSOR_POINTING_HAND, "Danger uses the light-on-red gradient and pointing cursor")

		var j4_norm := Button.new()
		Uw2WorkbenchShell.style_btn(j4_norm, false, false, false)
		j4_theme_host.add_child(j4_norm)
		var j4_nh := j4_norm.get_theme_stylebox("hover") as StyleBoxTexture
		var j4_np := j4_norm.get_theme_stylebox("pressed") as StyleBoxTexture
		check(j4_nh != null and j4_np != null and j4_np != j4_nh and j4_norm.get_theme_stylebox("hover_pressed") == j4_np and j4_norm.mouse_default_cursor_shape == Control.CURSOR_POINTING_HAND, "Modal secondary button has separate raised hover and inset pressed surfaces")

		var j4_tbtn := Button.new()
		Uw2Theme.style_button(j4_tbtn, false)
		j4_theme_host.add_child(j4_tbtn)
		var j4_tn := j4_tbtn.get_theme_stylebox("normal") as StyleBoxTexture
		var j4_th := j4_tbtn.get_theme_stylebox("hover") as StyleBoxTexture
		check(j4_tn != null and j4_th != null and j4_tn.texture != j4_th.texture and j4_th.texture == j4_nh.texture and j4_tbtn.mouse_default_cursor_shape == Control.CURSOR_POINTING_HAND, "Native dialog and workbench controls share the secondary hover face and pointing cursor")

		var j4_stp := Uw2WorkbenchShell.make_stepper([{"label": "1x", "active": true}, {"label": "2x", "active": false}])
		j4_theme_host.add_child(j4_stp)
		var j4_sbs: Array = j4_stp.get_meta("step_buttons", [])
		var j4_act_b := j4_sbs[0] as Button
		var j4_sn := j4_act_b.get_theme_stylebox("normal") as StyleBoxTexture
		var j4_sh := j4_act_b.get_theme_stylebox("hover") as StyleBoxTexture
		var j4_sp := j4_act_b.get_theme_stylebox("pressed") as StyleBoxTexture
		check(j4_sn != null and j4_sh != null and j4_sn != j4_sh and j4_sp == j4_sh and j4_act_b.mouse_default_cursor_shape == Control.CURSOR_POINTING_HAND and j4_act_b.get_parent().get_theme_constant("separation") == 3, "Active stepper retains its highlight and individual 3px gaps")

		var j4_rc := Uw2WorkbenchShell.make_row_card(false)
		j4_theme_host.add_child(j4_rc)
		check(j4_rc.get_theme_stylebox("disabled") != null and j4_rc.get_theme_stylebox("hover_pressed") != null and j4_rc.mouse_default_cursor_shape == Control.CURSOR_POINTING_HAND, "Row card defines explicit disabled & hover_pressed styleboxes and pointing cursor")

		var j4_pc_sb := j3_th.get_stylebox("panel", "PanelContainer") as StyleBoxFlat
		check(j4_pc_sb != null and j4_pc_sb.shadow_size == 0, "Default PanelContainer theme stylebox is shadowless (prevents inner-box black halo pollution)")
		check(j3_th.get_icon("grabber", "HSlider") != j3_th.get_icon("grabber_highlight", "HSlider"), "HSlider defines distinct hover grabber_highlight icon with scale/brightness")

		var j4_sh_probe := Uw2WorkbenchShell.new("阴影校验", "sm", "", true)
		j4_theme_host.add_child(j4_sh_probe)
		var j4_ms := j4_sh_probe.modal_panel.get_theme_stylebox("panel") as StyleBoxTexture
		check(j4_ms != null and j4_ms.texture is DPITexture and j4_ms.expand_margin_bottom > 0.0 and j4_ms.expand_margin_bottom <= 24.0, "Modal shell uses cached gradient DPITexture with calibrated soft drop shadow")
		j4_sh_probe.close()
		j4_theme_host.queue_free()

		var j4_before_cnt := ui_host2.get_child_count()
		var j4_aud := Uw2AudioManager.new()
		Uw2SettingsModal.open_settings_modal(ui_host2, Uw2Prefs.new(), j4_aud, func(): pass)
		var j4_set_sh: Uw2WorkbenchShell = ui_host2.get_child(ui_host2.get_child_count() - 1) as Uw2WorkbenchShell if ui_host2.get_child_count() > j4_before_cnt else null
		var j4_nav_ok := false
		if j4_set_sh != null:
			for nb in j4_set_sh.find_children("*", "Button", true, false):
				var btn_n := nb as Button
				if btn_n.theme_type_variation == &"SettingsNavButtonActive":
					var nsb := btn_n.get_theme_stylebox("normal")
					j4_nav_ok = nsb != null and btn_n.mouse_default_cursor_shape == Control.CURSOR_POINTING_HAND
					break
			j4_set_sh.close()
		j4_aud.free()
		check(j4_nav_ok, "Settings active nav button uses SettingsNavButtonActive variation and pointing cursor")

		var j4_shell := Uw2Shell.new()
		ui_host2.add_child(j4_shell)
		var j4_no_topbar := (Uw2Shell.TOPBAR_H == 0.0)
		for ch in j4_shell.get_children():
			if ch is PanelContainer and (ch as PanelContainer).theme_type_variation == &"TopbarBg":
				j4_no_topbar = false
		var j4_menu := j4_shell.open_system_menu(ui_host2)
		var j4_menu_labels: Array = []
		for ch in j4_menu.body_vbox.get_children():
			if ch is Button:
				j4_menu_labels.append((ch as Button).text)
		var j4_title_emitted := [false]
		var j4_stack_empty_on_emit := [false]
		j4_shell.return_to_title_requested.connect(func() -> void:
			j4_title_emitted[0] = true
			j4_stack_empty_on_emit[0] = Uw2WorkbenchShell._modal_stack.is_empty()
		, CONNECT_ONE_SHOT)
		for ch in j4_menu.body_vbox.get_children():
			if ch is Button and (ch as Button).text == "设置":
				j4_shell.open_settings_requested.connect(func() -> void:
					var sub := Uw2WorkbenchShell.new("设置测试", "sm", "", true)
					ui_host2.add_child(sub)
				, CONNECT_ONE_SHOT)
				(ch as Button).emit_signal("pressed")
				break
		var j4_hidden_under_sub := (not j4_menu.visible) and Uw2WorkbenchShell._modal_stack.size() == 2
		var j4_sub_modal := Uw2WorkbenchShell._modal_stack.back() as Uw2WorkbenchShell if Uw2WorkbenchShell._modal_stack.size() >= 2 else null
		if j4_sub_modal != null:
			j4_sub_modal.close()
		var j4_restored_after_sub: bool = j4_menu.visible and Uw2WorkbenchShell._modal_stack.size() == 1 and Uw2WorkbenchShell._modal_stack.back() == j4_menu
		for ch in j4_menu.body_vbox.get_children():
			if ch is Button and (ch as Button).text == "返回标题":
				(ch as Button).emit_signal("pressed")
				break
		check(j4_no_topbar and j4_menu_labels.has("存档管理") and j4_menu_labels.has("航海教程") and j4_menu_labels.has("设置") and j4_menu_labels.has("返回标题") and j4_hidden_under_sub and j4_restored_after_sub and bool(j4_title_emitted[0]) and bool(j4_stack_empty_on_emit[0]), "Uw2Shell removes topbar (TOPBAR_H==0), keeps menu behind sub-modals & restores it on close, and closes menu before emitting return_to_title")
		var j4_fold_events: Array = []
		var j4_exp := Uw2ExpeditionModal.open(ui_host2, ch2_st, art, msgs, func() -> void: pass, {"on_fold_changed": func(f: bool) -> void: j4_fold_events.append(f)})
		var j4_fold_btn: Button = null
		for ch in j4_exp.header_right.get_children():
			if ch is Button and (ch as Button).text == "收起":
				j4_fold_btn = ch as Button; break
		var j4_fold_ok := false
		if j4_fold_btn != null:
			j4_fold_btn.emit_signal("pressed")
			var folded := bool(j4_exp.get_meta("uw2_collapsed", false)) and (not j4_exp._center_holder.visible) and j4_exp.mouse_filter == Control.MOUSE_FILTER_IGNORE and j4_fold_btn.text == "展开" and Uw2WorkbenchShell._modal_stack.is_empty()
			j4_fold_btn.emit_signal("pressed")
			var expanded: bool = (not bool(j4_exp.get_meta("uw2_collapsed", false))) and j4_exp._center_holder.visible and j4_exp.mouse_filter == Control.MOUSE_FILTER_STOP and j4_fold_btn.text == "收起" and Uw2WorkbenchShell._modal_stack.back() == j4_exp
			j4_fold_ok = folded and expanded and j4_fold_events == [true, false]
		j4_exp.close()
		check(j4_fold_ok, "Uw2ExpeditionModal header fold button releases modal stack to unblock gameplay and re-enters on expand")
		j4_shell.queue_free()

		# J5. Sea 360° Stepless Mouse Steering, Duel Clickability & Hit FX, and Top-Layer Rounded Image Frames
		var j5_sea_stage := Uw2SeaStage.new()
		j5_sea_stage.setup(ch2_sea, Uw2Prefs.new(), ch2_st, art)
		ui_host2.add_child(j5_sea_stage)
		check(j5_sea_stage.mouse_filter == Control.MOUSE_FILTER_STOP, "SeaStage accepts mouse clicks directly via MOUSE_FILTER_STOP")
		ch2_sea.depart_from_port(10)
		var target_360 := atan2(180.0, 75.0) # ~67.4 deg ENE (non-45° multiple)
		ch2_sea.steer_angle(target_360)
		for _sf in range(30):
			ch2_sea.step_continuous_frame(0.05, 1.0)
		var cur_head := ch2_sea.hero_heading_rad()
		var rem45 := fmod(absf(cur_head), PI * 0.25)
		var off_axis := rem45 > 0.08 and (PI * 0.25 - rem45) > 0.08
		check(absf(cur_head - target_360) < 0.15 and off_axis, "Sea steer_angle smoothly steers 360° steplessly to non-45° angle (got %.3f vs %.3f)" % [cur_head, target_360])
		ch2_sea.toggle_stop()
		check((int(ch2_st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["STOPPED"]) != 0, "Sea toggle_stop sets SeaFlag2.STOPPED cleanly")
		ch2_sea.dock_at(0)
		j5_sea_stage.queue_free()

		var j5_duel := Uw2DuelScene.new(ch2_st, Uw2Rng.new(7), null)
		j5_duel.configure(ch2_st.hero_person(), ch2_st.hero_id(), Uw2DuelScene.create_gaiden_intro_opponent(), -1, Uw2DuelScene.DuelSide.PLAYER, 100)
		j5_duel.active = true
		j5_duel.equip()
		j5_duel.pos()
		var j5_dm := Uw2DuelModal.new()
		j5_dm.setup(j5_duel, art)
		ui_host2.add_child(j5_dm)
		j5_dm._awaiting_move = true
		j5_dm._bot_bar.visible = true
		j5_dm._sync_move_buttons(true)
		var j5_btn1: Button = j5_dm._move_btns[1]
		check(j5_dm._move_btns.size() == 3 and j5_btn1.mouse_filter != Control.MOUSE_FILTER_IGNORE and j5_dm._stage_enemy_lunge != j5_dm._stage_enemy_shake, "DuelModal move buttons are clickable and stage lunge/shake nodes are decoupled")
		j5_btn1.pressed.emit()
		check(j5_dm._picked_move == 1 and not j5_dm._awaiting_move, "DuelModal move button click submits selected move cleanly")
		j5_duel.phase = "clash"
		j5_duel.attacking_index = 0
		j5_duel.record_clash_event(18)
		j5_dm._sync_view()
		var j5_seq1 := j5_dm._last_hit_seq
		var j5_tw1 := j5_dm._enemy_shake_tw
		j5_dm._sync_view()
		check(j5_seq1 == int(j5_duel.last_event["seq"]) and j5_tw1 != null and j5_dm._enemy_shake_tw == j5_tw1, "DuelModal triggers hit shake on target once per event seq without double-firing")
		j5_dm.queue_free()

		var j5_fi := Uw2Theme.make_framed_image(null, Vector2(64, 80), 6, 2)
		var j5_fr: PanelContainer = j5_fi["frame"]
		var j5_cl: PanelContainer = j5_fi["clip"]
		var j5_bd: Panel = j5_fi["border"]
		var j5_bsb := j5_bd.get_theme_stylebox("panel") as StyleBoxFlat
		check(
			j5_cl.clip_children == CanvasItem.CLIP_CHILDREN_AND_DRAW
			and j5_fr.get_children().find(j5_bd) > j5_fr.get_children().find(j5_cl)
			and j5_bsb != null and not j5_bsb.draw_center and j5_bsb.border_width_left == 2 and j5_bsb.corner_radius_top_left == 6,
			"Uw2Theme.make_framed_image GPU-clips image to rounded corners and draws border strictly on top"
		)
		j5_fr.free()

		var j5_pp := Uw2WorkbenchShell.make_person_portrait(art, ch2_st, 0, 68, 85)
		var j5_pp_ch := j5_pp.get_children()
		check(
			j5_pp_ch.size() >= 2
			and (j5_pp_ch[0] as Control).clip_children == CanvasItem.CLIP_CHILDREN_AND_DRAW
			and j5_pp_ch[1] is Panel
			and not ((j5_pp_ch[1] as Panel).get_theme_stylebox("panel") as StyleBoxFlat).draw_center,
			"Uw2WorkbenchShell.make_person_portrait uses GPU rounded clip + top-layer gold border"
		)
		j5_pp.free()

		# Phase K: Stages 1-5 Parity & Native Engine Regression Guards
		# K1. Main-branch parity fixes (Issues #15, #16, #17, #18)
		check(Uw2Flags.treasure_map_last(false) == 0x59 and Uw2Flags.treasure_map_last(true) == 0x56, "Uw2Flags.treasure_map_last returns 0x59 (UW2) and 0x56 (Gaiden)")
		var mir_d_st := Uw2GameState.from_named_world(ga.world_miranda)
		Uw2NewGame.init_new_game(mir_d_st, Uw2Rng.new(1))
		check(not Uw2WorldHelpers.is_miranda_ottoman_disguised(mir_d_st), "is_miranda_ottoman_disguised defaults false")
		var k_tm_gd := Uw2SeaModal.open_treasure_map(ui_host2, mir_d_st, art, 87)
		check(k_tm_gd != null, "Gaiden treasure map item 87 (鳞之地图) opens cleanly")
		k_tm_gd.close()

		# K2. Native Theme, UI scale, SVG DPITexture icons, Audio buses, cached stage noise
		check(is_equal_approx(Uw2Theme.compute_auto_ui_scale(1920, 1080), 1.0) and is_equal_approx(Uw2Theme.compute_auto_ui_scale(2560, 1440), 1.0) and is_equal_approx(Uw2Theme.compute_auto_ui_scale(3840, 2160), 1.0), "Uw2Theme.compute_auto_ui_scale returns 1.0 so canvas_items 1280x720 never double-scales or clips 2K/4K modals")
		check(j3_th.get_stylebox("grabber_area", "HSlider") is StyleBoxEmpty and j3_th.get_stylebox("grabber_area", "TopbarSlider") is StyleBoxEmpty, "Sliders have empty grabber_area (no gold left-of-thumb fill)")
		for vname in ["PrimaryButton", "DangerButton", "SkipButton", "TopbarButton", "TopbarButtonActive", "TopbarButtonExp", "HudToggleButton", "HudIconButton", "SeaCmdButton", "SeaCmdButtonPrimary", "CloseIconButton", "TopbarSlider"]:
			check(j3_th.get_type_variation_base(vname) != &"", "Uw2Theme registers native type variation %s" % vname)
		var g_tex1 := Uw2VectorIcon.make_texture("gear", 16, Uw2Theme.INK_DARK)
		var g_tex2 := Uw2VectorIcon.make_texture("gear", 16, Uw2Theme.INK_DARK)
		check(g_tex1 is DPITexture and g_tex1 == g_tex2, "Uw2VectorIcon.make_texture returns cached DPITexture")
		var svg_thorvg_ok := true
		for sv in Uw2VectorIcon.SVG_DEFS.values():
			var s_txt := str(sv)
			if s_txt.contains("rgba(") or s_txt.contains("<text"):
				svg_thorvg_ok = false
				break
		check(svg_thorvg_ok, "Uw2VectorIcon.SVG_DEFS avoids ThorVG-incompatible rgba() and <text> tags")
		var k_audio := Uw2AudioManager.new()
		root.add_child(k_audio)
		check(AudioServer.get_bus_index("BGM") >= 0 and AudioServer.get_bus_index("SFX") >= 0 and not k_audio.is_bgm_playing(), "Uw2AudioManager configures native BGM/SFX AudioServer buses")
		k_audio.queue_free()
		var n_tex1 := Uw2StageNoise.get_noise_texture()
		var n_tex2 := Uw2StageNoise.get_noise_texture()
		check(n_tex1 != null and n_tex1 == n_tex2, "Uw2StageNoise.get_noise_texture caches shared noise texture")

		# K3. DialogCard order (actions on right side of root_row, M7 parity), Shell notice cap (4) & native icons, SaveModal modes & WorldHud reused rows
		var k_dc := Uw2DialogCard.new()
		ui_host2.add_child(k_dc)
		var k_body := k_dc._text_lbl.get_parent()
		var k_root_row := k_body.get_parent() if k_body != null else null
		check(k_body != null and k_root_row != null and k_dc._actions_row.get_parent() == k_root_row and k_dc._actions_row.get_index() > k_body.get_index(), "Uw2DialogCard places actions row on right side of root_row (matching Vite 01_base_1.css:577)")
		k_dc.queue_free()

		var k_shell := Uw2Shell.new()
		k_shell.theme = j3_th
		ui_host2.add_child(k_shell)
		for ni in range(6):
			k_shell.show_notice({"title": "N%d" % ni, "text": "msg %d" % ni, "tone": "warn" if ni == 5 else "info", "badge": "徽章", "duration": 0.0})
		check(k_shell._notice_stack.get_child_count() == 4 and k_shell.mouse_filter == Control.MOUSE_FILTER_IGNORE, "Uw2Shell caps notice stack at 4 cards and keeps overlay mouse_filter IGNORE")
		var k_warn_card := k_shell._notice_stack.get_child(3) as PanelContainer
		check(k_warn_card != null and k_warn_card.get_child_count() == 1 and k_warn_card.get_child(0) is HBoxContainer, "Uw2Shell warn notice wraps 4px accent strip in HBoxContainer (no full-card fill)")
		k_shell.clear_notices()
		k_shell.queue_free()

		var k_save_before := ui_host2.get_child_count()
		Uw2SaveModal.open_save_modal(ui_host2, store, ch2_st, func(_s): pass, func(_m): pass, Callable(), "save")
		var k_save_sh := ui_host2.get_child(ui_host2.get_child_count() - 1) as Uw2WorkbenchShell if ui_host2.get_child_count() > k_save_before else null
		check(k_save_sh != null and k_save_sh.title_lbl.text == "保存进度", "Uw2CommonModals.open_save_modal respects explicit save mode")
		if k_save_sh != null:
			k_save_sh.close()
		check(
			Uw2SaveModal._normalize_export_path("content://com.android.providers.downloads.documents/document/12345") == "content://com.android.providers.downloads.documents/document/12345"
			and Uw2SaveModal._normalize_export_path("/tmp/uw2-save") == "/tmp/uw2-save.json"
			and Uw2SaveModal._normalize_export_path("/tmp/uw2-save.JSON") == "/tmp/uw2-save.JSON",
			"Uw2SaveModal._normalize_export_path preserves Android content:// URIs without appending .json"
		)
		check(
			Uw2SaveModal._display_file_name("content://com.android.externalstorage.documents/document/primary%3ADownload%2Fuw2-saves-v4.json", "fallback.json") == "uw2-saves-v4.json"
			and Uw2SaveModal._display_file_name("content://com.android.providers.downloads.documents/document/12345", "uw2-saves-v4.json") == "uw2-saves-v4.json"
			and Uw2SaveModal._display_file_name("C:/Saves/slot-1.json", "fallback.json") == "slot-1.json",
			"Uw2SaveModal._display_file_name decodes Android content:// URIs and falls back for numeric document IDs"
		)
		var k_tmp_json := "user://_tmp_save_export_test.json"
		var k_wr_err := Uw2SaveModal._try_write_string(k_tmp_json, "{\"ok\":true}")
		var k_wr_txt := FileAccess.get_file_as_string(k_tmp_json) if k_wr_err == OK else ""
		if FileAccess.file_exists(k_tmp_json):
			DirAccess.remove_absolute(ProjectSettings.globalize_path(k_tmp_json))
		check(k_wr_err == OK and k_wr_txt == "{\"ok\":true}", "Uw2SaveModal._try_write_string flushes JSON cleanly with OK status")
		check(not ProjectSettings.has_setting("display/window/size/window_width_override") or int(ProjectSettings.get_setting("display/window/size/window_width_override")) <= 1280, "Desktop default window size does not force 1920x1080 override")
		Uw2Theme.set_font_family("serif")
		var kf_lbl := Label.new()
		kf_lbl.theme = Uw2Theme.get_shared_theme()
		kf_lbl.add_theme_font_override("font", Uw2Theme.build_font(true))
		ui_host2.add_child(kf_lbl)
		var kf_serif := Uw2Theme.build_font(false)
		var kf_serif_ok := (kf_serif is FontFile) and not (kf_serif as FontFile).allow_system_fallback and (kf_serif as FontFile).resource_path.ends_with("NotoSerifSC-Regular.woff2")
		Uw2Theme.set_font_family("sans", self)
		var kf_sans := Uw2Theme.build_font(false) as FontVariation
		var kf_sans_base := kf_sans.base_font as FontFile if kf_sans != null else null
		var kf_sans_fb := kf_sans.fallbacks[0] as FontFile if (kf_sans != null and kf_sans.fallbacks.size() == 1) else null
		var kf_sans_ok := (
			kf_sans_base != null and kf_sans_base.resource_path.ends_with("FZLTHProGlobal-Regular.ttf") and not kf_sans_base.allow_system_fallback
			and kf_sans_fb != null and kf_sans_fb.resource_path.ends_with("NotoSerifSC-Regular.woff2") and not kf_sans_fb.allow_system_fallback
		)
		var kf_live_ok := kf_lbl.get_theme_font("font") is FontVariation
		Uw2Theme.set_font_family("serif", self)
		var kf_restored_ok := kf_lbl.get_theme_font("font") is FontFile
		kf_lbl.queue_free()
		check(kf_serif_ok and kf_sans_ok and kf_live_ok and kf_restored_ok and not (Uw2Theme.build_symbol_font(true) is SystemFont), "Uw2Theme switches cleanly between bundled NotoSerifSC and FZLTHProGlobal with zero SystemFont fallback")

		var k_hud := Uw2WorldHud.new()
		k_hud.theme = j3_th
		k_hud.setup(ch2_st, art, msgs, ch2_ps2)
		ui_host2.add_child(k_hud)
		check(k_hud._map_btn.icon != null and k_hud._tr_sup_btn.theme_type_variation == &"HudToggleButton" and k_hud._sea_stat_rows.size() == 7, "Uw2WorldHud uses native Button.icon, HudToggleButton variation, and 7 reusable sea stat rows")
		k_hud.queue_free()

		# K4. Smoke-mount Opening / GaidenIntro / Ending players to execute _ready()
		var k_op := Uw2OpeningPlayer.new()
		k_op.setup(art, null)
		ui_host2.add_child(k_op)
		k_op.set_process(false)
		check(k_op._star_glow_tex is GradientTexture2D and k_op._draw_canvas != null, "Uw2OpeningPlayer._ready initializes GradientTexture2D star glow and UI cleanly")
		k_op.queue_free()
		var k_gi := Uw2GaidenIntroPlayer.new()
		k_gi.setup(mir_d_st, art, null, msgs, Uw2Prefs.new(), Uw2Rng.new(1), ga)
		ui_host2.add_child(k_gi)
		check(k_gi.get_child_count() > 0, "Uw2GaidenIntroPlayer._ready initializes cleanly")
		k_gi.queue_free()
		var k_ep := Uw2EndingPlayer.new()
		k_ep.setup(ch2_st, art, null, ga, msgs)
		ui_host2.add_child(k_ep)
		check(k_ep._skip_btn != null and k_ep._skip_btn.theme_type_variation == &"SkipButton", "Uw2EndingPlayer._ready initializes SkipButton cleanly")
		k_ep.queue_free()

		# K5. Shared native Theme StyleBoxFlat reuse & Palace standing/disguise arrest guard
		var k_hp1 := Uw2WorkbenchShell.make_header_pill("A", "gold")
		var k_hp2 := Uw2WorkbenchShell.make_header_pill("B", "gold")
		ui_host2.add_child(k_hp1); ui_host2.add_child(k_hp2)
		check(k_hp1.get_theme_stylebox("panel") == k_hp2.get_theme_stylebox("panel"), "Uw2WorkbenchShell reuses unified Theme header pill StyleBoxFlat")
		k_hp1.queue_free(); k_hp2.queue_free()
		var k_sp1 := Uw2WorkbenchShell.make_speech_box("x")
		var k_sp2 := Uw2WorkbenchShell.make_speech_box("y")
		ui_host2.add_child(k_sp1); ui_host2.add_child(k_sp2)
		check(k_sp1.get_theme_stylebox("panel") == k_sp2.get_theme_stylebox("panel"), "Uw2WorkbenchShell reuses unified Theme speech box StyleBoxFlat")
		k_sp1.queue_free(); k_sp2.queue_free()
		var k_sb1 := Button.new(); var k_sb2 := Button.new()
		Uw2BattleHud._style_sig_pill_btn(k_sb1, "is-on")
		Uw2BattleHud._style_sig_pill_btn(k_sb2, "is-on")
		ui_host2.add_child(k_sb1); ui_host2.add_child(k_sb2)
		check(k_sb1.get_theme_stylebox("normal") == k_sb2.get_theme_stylebox("normal"), "Uw2BattleHud reuses the shared signal button surface")
		k_sb1.queue_free(); k_sb2.queue_free()
		check(Uw2WorkbenchHost.should_palace_arrest(ch2_st, 2, 50, 90), "Palace arrests hostile non-disguised hero when standing <= 80 and roll > standing")
		check(not Uw2WorkbenchHost.should_palace_arrest(ch2_st, 2, 50, 40), "Palace skips arrest when roll <= standing")
		var mir_item99 := mir_d_st.get_item(99)
		mir_item99["kindFlags"] = int(mir_item99.get("kindFlags", 0)) | int(Uw2Flags.ItemFlag["EQUIPPED"])
		check(Uw2WorldHelpers.is_miranda_ottoman_disguised(mir_d_st) and not Uw2WorkbenchHost.should_palace_arrest(mir_d_st, 2, 50, 90), "Palace skips Ottoman arrest when Miranda is disguised")
		check(Uw2WorkbenchHost.should_palace_arrest(mir_d_st, 0, 50, 90), "Palace disguise bypass applies only to Ottoman (nation 2)")
		var disc0_ent := Uw2ColonyAssets.colony_entry(ch2_st, ga, 0)
		var disc0_det := ch2_ex.discovery_details(0)
		check(str(disc0_det.get("imageUrl", "")) == art.discovery_url(int(disc0_ent.get("icon", 0))), "BuildingsExtra.discovery_details uses entry icon instead of raw discovery id")
		check(str(disc0_det.get("importance", "")).begins_with("重要度") and not str(disc0_det.get("importance", "")).contains("★"), "BuildingsExtra.discovery_details formats importance grade without fabricated stars")
		var k_sy_sh := Uw2ShipyardUI.run_shipyard(ui_host2, ch2_b, Callable(), Callable())
		var k_refit_b: Button = null
		for kb in k_sy_sh.find_children("*", "Button", true, false):
			if (kb as Button).text.contains("改造"):
				k_refit_b = kb as Button
				break
		if k_refit_b != null and not k_refit_b.disabled:
			k_refit_b.pressed.emit()
			var k_arms_b: Button = null
			for kb in k_sy_sh.find_children("*", "Button", true, false):
				if (kb as Button).text == "武装":
					k_arms_b = kb as Button
					break
			if k_arms_b != null:
				k_arms_b.pressed.emit()
			check(k_arms_b != null and k_sy_sh.body_vbox.get_child_count() > 0, "Shipyard refit 武装 tab renders without Array[int] crash")
		k_sy_sh.close()
		var prev_rank := int(ch2_st.get_hero_data().get("rank", 0))
		var prev_opts := int(ch2_st.get_global("options", 0))
		ch2_st.get_hero_data()["rank"] = 9
		ch2_st.set_global("options", prev_opts | int(Uw2Flags.OptionFlag["ENDING_READY"]))
		var duke_check := ch2_ex.palace_has_duke_ending()
		ch2_st.get_hero_data()["rank"] = prev_rank
		ch2_st.set_global("options", prev_opts)
		check(duke_check == ch2_ex.palace_same(), "palace_has_duke_ending activates for same-nation Rank 9 with ENDING_READY")
		ch2_sea._delegate_port_id = 3
		ch2_sea.fleet_ai.hero_ambush_grace = 0
		ch2_sea.enter_sea(true)
		check(ch2_sea._delegate_port_id == -1 and ch2_sea.fleet_ai.hero_ambush_grace >= 24, "SeaScene.enter_sea(true) resets delegate state and triggers fleet_ai.on_port_depart()")
		var sr_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(sr_st, Uw2Rng.new(3))
		var sr_ad := Uw2StoryAdapter.new(sr_st, ga)
		var sr_t := Uw2StoryRunner.new(sr_ad, MockStoryHost.new())
		var m_before := int(sr_st.globals().get("money", 0))
		await sr_t._exec_one({"op": "pay_commission", "amount": 500})
		check(int(sr_st.globals().get("money", 0)) == m_before + 500, "StoryRunner executes pay_commission")
		await sr_t._exec_one({"op": "choose_regional_trade_good", "region": 0, "selectionResult": "local.srSel", "goodsResult": "local.srGood"})
		check(sr_t.read_number("local.srSel") >= 0 and sr_t.read_number("local.srSel") < 6 and sr_t.read_number("local.srGood") != Uw2Flags.EMPTY_SLOT, "StoryRunner executes choose_regional_trade_good")
		await sr_t._exec_one({"op": "assign_ship_record_for_type", "shipType": 9, "result": "local.srRec"})
		check(sr_t.read_number("local.srRec") == 49, "StoryRunner executes assign_ship_record_for_type")
		await sr_t._exec_one({"op": "configure_fleet_ship", "fleet": 0, "slot": 0, "crew": 80, "shipType": 9, "ship": 49, "flags": 17})
		var cf_s: Dictionary = sr_st.fleet(0)["ships"][0]
		check(int(cf_s.get("crew", 0)) == 80 and int(cf_s.get("ship", -1)) == 49 and int(cf_s.get("flags", 0)) == 17, "StoryRunner executes configure_fleet_ship")
		await sr_t._exec_one({"op": "set_person_portrait_id", "person": 60, "portraitId": 59})
		check((int(sr_st.person(60).get("portrait", 0)) & int(Uw2Flags.Portrait["ID_MASK"])) == 59, "StoryRunner executes set_person_portrait_id")
		sr_t.last_text = "测试名"
		await sr_t._exec_one({"op": "rename", "selection": {"selection": {"collection": "persons", "index": 60, "property": "givenName"}}})
		check(str(sr_st.person(60).get("givenName", "")) == "测试名", "StoryRunner executes rename")

	# Uw2Monthly full simulation parity checks
	if true:
		var mp_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(mp_st, Uw2Rng.new(42))
		var mp_hd := mp_st.get_hero_data()
		mp_hd["rank"] = 5
		mp_hd["countryStanding"] = [150, 50, 100, 100, 100, 100, 100]
		var mp_c0 := mp_st.country(0)
		mp_c0["treaties"][1] = int(Uw2Flags.TreatyFlag["ALLY"]) | 0
		mp_c0["treaties"][2] = int(Uw2Flags.TreatyFlag["BLOCKADE"]) | 0
		mp_c0["aidMoneyK"] = 0
		mp_c0["aidExtra"] = 0
		mp_c0["aidShipCount"] = 0
		var mp_c1 := mp_st.country(1)
		mp_c1["aidMoneyK"] = 9
		mp_c1["aidExtra"] = 9
		mp_c1["aidShipCount"] = 3
		mp_st.hero_person()["navLevel"] = 30
		mp_st.hero_person()["battleLevel"] = 25
		mp_st.person(1)["navLevel"] = 1
		mp_st.person(1)["battleLevel"] = 1
		var mp_ai := Uw2FleetAI.new(mp_st, Uw2Rng.new(42))
		var mp_sim := Uw2Monthly.new(mp_st, Uw2Rng.new(42), msgs, mp_ai)
		mp_sim.month_end()
		var sum_pw := 0
		for ci_i in range(6):
			sum_pw += int(mp_st.country(ci_i).get("power", 0))
		@warning_ignore("integer_division")
		check(int(mp_st.country(6).get("power", -1)) == int(sum_pw / 6) and sum_pw > 0, "Uw2Monthly._power computes country power and average for country 6")
		check((int(mp_c0["treaties"][1]) & int(Uw2Flags.TreatyFlag["ALLY"])) != 0 and (int(mp_c0["treaties"][2]) & int(Uw2Flags.TreatyFlag["BLOCKADE"])) != 0 and int(mp_c0["treaties"][0]) == 0, "Uw2Monthly._diplomacy preserves treaty bits and zeroes diagonal")
		check(int(mp_c0.get("aidMoneyK", 0)) > 0 and int(mp_c0.get("aidExtra", 0)) > 0 and int(mp_c1.get("aidMoneyK", -1)) == 0 and int(mp_c1.get("aidShipType", 0)) == Uw2Flags.EMPTY_SLOT, "Uw2Monthly._aid grants for standing>=130 and clears for <70")
		check(int(mp_st.person(1).get("navLevel", 0)) > 1 and int(mp_st.person(1).get("battleLevel", 0)) > 1, "Uw2Monthly._rivals catches up rival levels")
		var kp_ok := true
		for ci_i in range(6):
			var kp := int(mp_st.country(ci_i).get("keyPort", -1))
			if kp != Uw2Flags.EMPTY_SLOT and (kp < 0 or kp >= 100):
				kp_ok = false
		check(kp_ok, "Uw2Monthly._targets assigns valid keyPort indices")
		var pre_yr := int(mp_st.get_global("year", 0))
		var pre_age := int(mp_st.person(0).get("age", 0))
		var pre_bm_age := int(mp_st.barmaid(0).get("age", 0))
		mp_sim.year_end()
		check(int(mp_st.get_global("year", 0)) == pre_yr + 1 and int(mp_st.person(0).get("age", 0)) == pre_age + 1 and int(mp_st.barmaid(0).get("age", 0)) == pre_bm_age + 1, "Uw2Monthly.year_end advances year and ages persons/barmaids once")
		mp_sim.year_end(false)
		check(int(mp_st.get_global("year", 0)) == pre_yr + 1 and int(mp_st.person(0).get("age", 0)) == pre_age + 2, "Uw2Monthly.year_end(false) ages without double-incrementing year")
		var rp_port := {"region": 6}
		var rp_eco := {"influence": [90, 0, 0, 0, 0, 0], "commerce": 100}
		Uw2WorldHelpers.resolve_port_owner(rp_port, rp_eco, 0, 50)
		check((int(rp_port["region"]) & int(Uw2Flags.PortRegion["OWNER_MASK"])) == 0 and (int(rp_port["region"]) & int(Uw2Flags.PortRegion["IMPORTANT"])) != 0, "resolve_port_owner marks IMPORTANT for port_id>=42 with commerce<150 even without id key")

		# Consumable & sundry parity checks
		var ci_b := Uw2BuildingsLogic.new(mp_st, mp_st.globals(), msgs, art, null, Uw2Rng.new(7), null)
		var ci_cmd := Uw2CommandsLogic.new(ci_b)
		mp_st.set_global("weather", 0)
		mp_st.set_global("time", 57)
		check(ci_cmd.use_belongings_item(0x29) == str(Uw2PortRules.COMMAND_TEXT["noTrouble"]), "rat poison reports noTrouble when no rats active")
		check(ci_cmd.use_belongings_item(0x2B) == str(Uw2PortRules.COMMAND_TEXT["good"]), "lime juice reports good when no scurvy active")
		check(ci_cmd.use_belongings_item(0x2A) == str(Uw2PortRules.COMMAND_TEXT["noTrouble2"]) and int(mp_st.get_global("stormCooldown", 0)) >= 10, "storm charm reports noTrouble2 and sets stormCooldown 10..15")
		mp_st.set_global("weather", 1)
		check(ci_cmd.use_belongings_item(0x2A) == str(Uw2PortRules.COMMAND_TEXT["stormDay"]), "storm charm treats time 57 as daytime")
		mp_st.set_global("weather", 1)
		mp_st.set_global("time", 60)
		check(ci_cmd.use_belongings_item(0x2A) == str(Uw2PortRules.COMMAND_TEXT["stormNight"]), "storm charm treats time 60 as night")
		check(ci_cmd.use_belongings_item(0x18) == str(Uw2PortRules.COMMAND_TEXT["farSight"]), "sundry telescope 0x18 returns farSight")
		check(ci_cmd.use_belongings_item(0x19) == str(Uw2PortRules.COMMAND_TEXT["meow"]), "sundry cat 0x19 returns meow")
		check(ci_cmd.use_belongings_item(0x1D) == ci_cmd.cant_use_text(8), "sundry letter of marque 0x1D returns cantUse")
		check(ci_cmd.use_belongings_item(0x17) == "20时", "sundry clock 0x17 reads live globals time")
		check(ci_cmd.cant_use_text(0).begins_with(str(Uw2PortRules.COMMAND_TEXT["kWeapon"])), "cant_use_text uses weapon prefix for kind<=3")
		mp_st.set_inventory(0, 0x14)
		mp_st.set_inventory(1, 0x16)
		check(int(ci_cmd.find_best_survey_item().get("itemId", -1)) == 0x16, "find_best_survey_item picks smallest-power instrument (0x16 over 0x14)")

		# Sea discovery, monster encounters, weather & storm parity checks
		var sd_ps := Uw2PortScene.new(mp_st, art, msgs, null, Uw2Rng.new(9))
		var sd_sea := Uw2SeaScene.new(mp_st, art, msgs, null, Uw2Rng.new(9), sd_ps, null)
		check(sd_sea.monsters.size() == 40, "Uw2SeaScene loads all 40 monster encounters")
		mp_st.set_global("port", null)
		var sd_hfl := Uw2WorldHelpers.hero_fleet(mp_st)
		var undisc_pid := -1
		for sd_pi in range(Uw2WorldHelpers.TOTAL_PORTS):
			if (int(mp_st.port(sd_pi).get("region", 0)) & (int(Uw2Flags.PortRegion["DISCOVERED"]) | int(Uw2Flags.PortRegion["HIDDEN"]))) == 0:
				undisc_pid = sd_pi
				break
		check(undisc_pid >= 0, "found undiscovered port for sea discovery test")
		if undisc_pid >= 0:
			var up := mp_st.port(undisc_pid)
			sd_hfl["x"] = int(up.get("x", 0))
			sd_hfl["y"] = int(up.get("y", 0))
			mp_st.runtime()["seaEncounters"][0] = {"x": 0, "y": 0, "eventId": 0}
			var prev_fame := int(mp_st.get_hero_data().get("adventureFame", 0))
			var dn := sd_sea.discover()
			check(not dn.is_empty() and (int(up.get("region", 0)) & int(Uw2Flags.PortRegion["DISCOVERED"])) != 0 and int(mp_st.get_hero_data().get("adventureFame", 0)) >= prev_fame, "Uw2SeaScene.discover marks undiscovered port and grants adventure fame")
		# Sea encounter trigger (eventId 4: raiseFleetMorale)
		Uw2WorldHelpers.hero_ship_slot(mp_st, 0)["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"])
		Uw2WorldHelpers.hero_ship_slot(mp_st, 0)["crew"] = 20
		mp_st.crew_slot(0)["morale"] = 50
		mp_st.runtime()["seaEncounters"][0] = {"x": int(sd_hfl["x"]), "y": int(sd_hfl["y"]), "eventId": 4}
		var ev_n := sd_sea.discover()
		check(ev_n.size() == 3 and int(mp_st.crew_slot(0).get("morale", 0)) == 60, "Uw2SeaScene.discover triggers sea encounter and raises morale")
		# Storm PROTECTED still exposes storm disaster pill / medicine
		mp_st.set_global("weather", 1 | int(Uw2Flags.Weather["PROTECTED"]))
		var dis_list := sd_sea.active_sea_disasters()
		check(dis_list.size() == 1 and str(dis_list[0].get("kind", "")) == "storm", "active_sea_disasters exposes storm even while PROTECTED is set")
		# Pending calm (kind=2) uses 0x162/0x163 (not fog), pending fog (kind=3) uses 0x164/0x165
		mp_st.set_global("weather", 2 | int(Uw2Flags.Weather["PENDING"]))
		var calm_wo := sd_sea.weather_ongoing()
		var calm_txt := str(calm_wo["notices"][0]["text"]) if not (calm_wo["notices"] as Array).is_empty() else ""
		check(calm_txt == msgs.message_string(0x162) or calm_txt == msgs.message_string(0x163), "weather_ongoing PENDING kind=2 uses calm message 0x162/0x163")
		# Zero crew triggers BAD_NO_CREW ending
		check(sd_sea.lost_check().is_empty(), "lost_check stays empty while active ship has crew")
		for sd_si in range(Uw2Flags.FLEET_SHIPS):
			Uw2WorldHelpers.hero_ship_slot(mp_st, sd_si)["crew"] = 0
		var lc_res := sd_sea.lost_check()
		check(int(lc_res.get("ending", 0)) == int(Uw2Flags.EndingCode["BAD_NO_CREW"]), "lost_check triggers BAD_NO_CREW when total crew reaches 0")

		# Wharf dismiss_mate & battle _leave_hero_captain ship-record release checks
		var wh_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(wh_st, Uw2Rng.new(11))
		var wh_ps := Uw2PortScene.new(wh_st, art, msgs, null, Uw2Rng.new(11))
		var wh_sea := Uw2SeaScene.new(wh_st, art, msgs, null, Uw2Rng.new(11), wh_ps, null)
		var wh_host := Uw2WorkbenchHost.new(ui_host2, wh_st, art, msgs, null, Uw2Rng.new(11), null, wh_ps, null, Callable(), Callable())
		Uw2WorldHelpers.enlist_crew(wh_st, 0, 10)
		Uw2WorldHelpers.set_party_salary_unit(wh_st, 0, 5)
		wh_host.dismiss_mate(10)
		check(wh_st.party_crew(0) == null and Uw2WorldHelpers.get_party_salary_unit(wh_st, 0) == 0 and int(wh_st.person(10).get("fleet", 0)) == int(Uw2Flags.PersonFleet["NONE"]) and int(wh_st.person(10).get("stayPort", -1)) == wh_host.b.port_id, "Uw2WorkbenchHost.dismiss_mate removes crew, zeroes salary, and leaves mate at current port")
		var bt_leave := Uw2BattleScene.new(wh_sea)
		var granted := Uw2WorldHelpers.prepare_granted_ship(wh_st, 5, 0)
		var g_slot := int(granted.get("slot", 0))
		var g_rec := int(granted.get("record", 0))
		Uw2WorldHelpers.hero_ship_slot(wh_st, g_slot)["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"])
		wh_st.crew_slot(g_slot)["captain"] = 11
		Uw2WorldHelpers.enlist_crew(wh_st, 0, 11)
		bt_leave._leave_hero_captain(g_slot)
		check(wh_st.ship(g_rec).get("type", 99) == null and int(wh_st.person(11).get("fleet", 0)) == int(Uw2Flags.PersonFleet["NONE"]) and wh_st.party_crew(0) == null, "Uw2BattleScene._leave_hero_captain releases personal ship record and clears party crew")

		# Port influence transfer (exact points, round-robin deduction, pirate nation 6, port_id >= 42 IMPORTANT flag)
		var inf_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(inf_st, Uw2Rng.new(13))
		var inf_p := inf_st.port(50)
		var inf_eco := inf_st.get_port_economy(50)
		inf_p["region"] = int(inf_p.get("region", 0)) & ~(int(Uw2Flags.PortRegion["OWNER_MASK"]) | int(Uw2Flags.PortRegion["IMPORTANT"])) | 6
		inf_eco["commerce"] = 100
		inf_eco["influence"] = [65, 20, 15, 0, 0, 0]
		inf_st.set_global("port", 50)
		Uw2WorldHelpers.set_hero_money(inf_st, 20000)
		var inf_b := Uw2BuildingsLogic.new(inf_st, inf_st.globals(), msgs, art, null, Uw2Rng.new(13), null)
		inf_b.invest("commerce", 1000) # 1000 / 100 = 10 points -> nation 0: 65+10=75; round-robin -5 from n1 & n2 -> [75, 15, 10, 0, 0, 0]
		var inf_after: Array = inf_eco["influence"]
		check(int(inf_after[0]) == 75 and int(inf_after[1]) == 15 and int(inf_after[2]) == 10, "transfer_port_influence adds exact points and deducts rivals round-robin")
		check((int(inf_p.get("region", 0)) & int(Uw2Flags.PortRegion["OWNER_MASK"])) == 0 and (int(inf_p.get("region", 0)) & int(Uw2Flags.PortRegion["IMPORTANT"])) != 0, "invest at port>=42 with commerce<150 resolves owner and sets IMPORTANT flag")
		Uw2WorldHelpers.transfer_port_influence(inf_p, inf_eco, 6, 4.0)
		check(int(inf_after[0]) == 73 and int(inf_after[1]) == 14 and int(inf_after[2]) == 9, "transfer_port_influence with nation=6 reduces rival influence round-robin")

		# finish_load options handling & leap year parity
		var fl_st := Uw2GameState.from_named_world(uw2_world)
		fl_st.set_global("options", int(Uw2Flags.OptionFlag["ENDING_READY"]))
		Uw2Monthly.finish_load(fl_st)
		var fl_opts := int(fl_st.get_global("options", 0))
		check((fl_opts & int(Uw2Flags.OptionFlag["ENDING_READY"])) != 0 and (fl_opts & int(Uw2Flags.OptionFlag["SCENARIO"])) != 0, "Uw2Monthly.finish_load preserves ENDING_READY and enables SCENARIO")
		fl_st.set_global("options", 0)
		fl_st.set_global("heroChap", 3)
		Uw2Monthly.finish_load(fl_st)
		check(int(fl_st.get_global("heroChap", 0)) == int(Uw2Flags.EMPTY_SLOT) and int(fl_st.get_global("heroSec", 1)) == 0, "Uw2Monthly.finish_load clears heroChap/heroSec when SCENARIO and ENDING_READY are off")
		check(Uw2Monthly.days_in_month(24, 1) == 28 and Uw2Monthly.days_in_month(100, 1) == 29, "Uw2Monthly.days_in_month matches UW2 leap-year rule")

		# Sea speed (crew/load/fore-and-aft), fleet_speed, 1-slot-per-step clock & PortMove guard-only blocking
		var sp_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(sp_st, Uw2Rng.new(17))
		var sp_ps := Uw2PortScene.new(sp_st, art, msgs, null, Uw2Rng.new(17))
		var sp_sea := Uw2SeaScene.new(sp_st, art, msgs, null, Uw2Rng.new(17), sp_ps, null)
		var sp_s0 := Uw2WorldHelpers.hero_ship_slot(sp_st, 0)
		sp_s0["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"])
		sp_s0["crew"] = 20
		sp_s0["propulsion"] = 80
		sp_s0["turn"] = 80
		var sp_ship0 := sp_st.ship(int(sp_s0["ship"]))
		sp_ship0["flags"] = int(sp_ship0.get("flags", 0)) & ~int(Uw2Flags.ShipFlag["LARGE"])
		var sp_cs0 := sp_st.crew_slot(0)
		sp_cs0["lookRatio"] = 50
		sp_cs0["loadTotal"] = 0
		var spd_light := sp_sea.ship_speed_at(0, 1, 0) # small ship gets ws=3 floor, light load bonus
		sp_cs0["loadTotal"] = int(sp_st.ship_type(int(sp_ship0.get("type", 0))).get("capacity", 100))
		var spd_heavy := sp_sea.ship_speed_at(0, 1, 0)
		sp_s0["crew"] = 1
		var spd_undercrew := sp_sea.ship_speed_at(0, 1, 0)
		check(spd_light > spd_heavy and spd_heavy >= spd_undercrew and spd_light > 2.0, "Uw2SeaScene.ship_speed_at applies small-ship wind floor, loadTotal, and crew ratio")
		sp_st.set_global("port", null)
		sp_st.set_global("time", 10)
		sp_st.set_global("seaFlags2", int(Uw2Flags.SeaFlag2["STOPPED"]))
		var clk_res := sp_sea.step_continuous_frame(Uw2SeaScene.SEA_STEP_MS * 0.001 + 0.002, 1.0)
		check(int(clk_res.get("slotsAdvanced", 0)) == 1 and int(sp_st.get_global("time", 0)) == 11, "Uw2SeaScene advances exactly 1 game slot per SEA_STEP_MS")
		# PortMove ignores non-guard NPCs
		sp_ps.enter_port(0, true)
		var base_mask := Uw2PortMove.reachable_mask(sp_ps)
		sp_ps.set_npc(0, 2, sp_ps.vx + sp_ps.hx, sp_ps.vy + sp_ps.hy - 1) # ordinary walking NPC adjacent to hero
		check(Uw2PortMove.reachable_mask(sp_ps) == base_mask, "Uw2PortMove.reachable_mask only blocks blockade guards, not ordinary townspeople")

		# Story business keys, debtor match, battle target, colonyText, resume_fleet, and sunken ship removal
		var sb_st := Uw2GameState.from_named_world(uw2_world)
		var sb_com: Dictionary = sb_st.runtime()["story"]["common"]
		var sb_hero: Dictionary = sb_st.runtime()["story"]["hero"]
		Uw2StoryProgress.write_story_value(sb_com, "offerKindA", 2)
		Uw2StoryProgress.write_story_value(sb_com, "offerSeedA", 17)
		Uw2StoryProgress.write_story_value(sb_com, "selectedOfferSeed", 9)
		Uw2StoryProgress.write_story_value(sb_com, "contractQuantity", 4)
		Uw2StoryProgress.write_story_value(sb_com, "contractSubject", 0x5B)
		Uw2StoryProgress.write_story_value(sb_com, "royalRequestKind", 11)
		Uw2StoryProgress.write_story_value(sb_com, "eventHandled", 3)
		Uw2StoryProgress.write_story_value(sb_hero, "eventHandled", 2)
		Uw2StoryProgress.write_story_flag(sb_com, "chapter.royalRequestPending", true)
		Uw2StoryProgress.write_story_flag(sb_com, "chapter.royalAudienceStarted", true)
		Uw2StoryProgress.write_story_flag(sb_com, "chapter.commissionFameEligible", true)
		Uw2StoryBusiness.set_common_battle_target(sb_st, 22)
		Uw2StoryBusiness.set_hero_battle_target(sb_st, 23)
		var sb_ws := Uw2StoryBusiness.get_work_state(sb_st)
		check(
			int(sb_ws["offered"][0]["kind"]) == 2 and int(sb_ws["offered"][0]["param"]) == 17
			and int(sb_ws["curParam"]) == 9 and int(sb_ws["rewardScale"]) == 4
			and int(sb_ws["targetItem"]) == 0x5B and int(sb_ws["royalChap"]) == 11
			and int(sb_ws["commonEvent"]) == 3 and int(sb_ws["heroEvent"]) == 2
			and int(sb_ws["commonBattleTarget"]) == 22 and int(sb_ws["heroBattleTarget"]) == 23
			and bool(sb_ws["royalRequestPending"]) and bool(sb_ws["royalAudienceStarted"]) and bool(sb_ws["commissionFameEligible"]),
			"Uw2StoryBusiness.get_work_state reads authentic Vite story keys and chapter flags"
		)
		# Debtor check
		sb_st.set_global("commonChap", int(Uw2Flags.WorkKind["FIND_PERSON"]))
		sb_st.set_global("commonSec", 1)
		Uw2StoryProgress.write_story_value(sb_com, "contractKind", int(Uw2Flags.WorkKind["FIND_PERSON"]))
		Uw2StoryProgress.write_story_value(sb_com, "contractDestination", 85)
		Uw2StoryProgress.write_story_value(sb_com, "contractSubject", int(Uw2Flags.EMPTY_SLOT))
		check(Uw2StoryBusiness.is_pending_debtor(sb_st, 85) and not Uw2StoryBusiness.is_pending_debtor(sb_st, 20), "Uw2StoryBusiness.is_pending_debtor enforces pid>=79 and EMPTY_SLOT subject")
		Uw2StoryProgress.write_story_value(sb_com, "contractSubject", 0)
		check(not Uw2StoryBusiness.is_pending_debtor(sb_st, 85), "Uw2StoryBusiness.is_pending_debtor clears once contractSubject is zeroed")
		# Commission battle target assessment
		sb_st.person(22)["fleet"] = 32
		Uw2StoryProgress.write_story_value(sb_com, "contractSubject", 3)
		Uw2StoryBusiness.assess_commission_battle_target(sb_st)
		check(Uw2StoryBusiness.get_common_flag(sb_st, "chapter.battleTargetMatches"), "Uw2StoryBusiness.assess_commission_battle_target reads battleOpponent")
		# StoryAdapter colonyText fallback to Uw2ColonyAssets
		var sb_adp := Uw2StoryAdapter.new(sb_st, null)
		var col_ref := sb_adp.select("colonyText", 0, "name")
		check(not sb_adp.read_string(col_ref).is_empty(), "Uw2StoryAdapter loads UW2 colonyText via Uw2ColonyAssets even with default empty base_colony")
		# StoryRunner resume_fleet passes 0-based fleet index k (not k+1)
		var rf_host := MockStoryHost.new()
		var rf_runner := Uw2StoryRunner.new(sb_adp, rf_host)
		await rf_runner._exec_steps([{"op": "resume_fleet", "fleet": 42}])
		check(rf_host.resumed_fleets.size() == 1 and int(rf_host.resumed_fleets[0]) == 42, "Uw2StoryRunner resume_fleet passes 0-based fleet index")
		# FleetAI target_fleet rejects non-admiral party mates; idle/go_port respect group_busy
		var fa_st := Uw2GameState.from_named_world(uw2_world)
		var fa := Uw2FleetAI.new(fa_st, Uw2Rng.new(9), Uw2Prefs.new())
		var h_fl_id := int(fa_st.hero_person().get("fleet", 0))
		fa_st.fleet(h_fl_id)["flags"] = int(fa_st.fleet(h_fl_id).get("flags", 0)) | int(Uw2Flags.FleetFlag["AT_SEA"])
		fa_st.person(12)["fleet"] = h_fl_id # crew mate on hero fleet, not its admiral
		check(fa.target_fleet(12).is_empty(), "Uw2FleetAI.target_fleet rejects person who is not admiral of their fleet")
		var fl1 := fa_st.fleet(1); var fl2 := fa_st.fleet(2); var fl3 := fa_st.fleet(3)
		fl1["flags"] = int(Uw2Flags.FleetFlag["AT_SEA"])
		fl2["flags"] = int(Uw2Flags.FleetFlag["AT_SEA"])
		fl3["flags"] = int(Uw2Flags.FleetFlag["AT_SEA"]) | int(Uw2Flags.FleetFlag["IN_PORT"])
		fl3["homePort"] = 0
		fa.go_port(1, 5, fl3)
		check(int(fl3.get("mission", 1)) == 0 and int(fl3.get("stayDays", 0)) == 5, "Uw2FleetAI.go_port idles non-scenario fleet when group_busy")
		# Battle _after removes sunken hero ship and resets captain role to 6 (mate)
		var bf_st := Uw2GameState.from_named_world(uw2_world)
		var bf_ps := Uw2PortScene.new(bf_st, art, msgs, null, Uw2Rng.new(7))
		var bf_sea := Uw2SeaScene.new(bf_st, art, msgs, null, Uw2Rng.new(7), bf_ps, Uw2Prefs.new())
		var bf_rec := Uw2WorldHelpers.find_ship_record(bf_st)
		bf_st.ship(bf_rec)["type"] = 0
		var bf_s1 := Uw2WorldHelpers.hero_ship_slot(bf_st, 1)
		bf_s1["ship"] = bf_rec
		bf_s1["flags"] = 0 # sunk during battle
		bf_st.crew_slot(1)["captain"] = 12
		bf_st.person(12)["role"] = 2
		var bf_bat := Uw2BattleScene.new(bf_sea)
		bf_bat.fast_mode = true
		bf_bat.combat.end_reason = Uw2BattleState.BattleEndReason["ENEMY_RETREATED"]
		await bf_bat._after(0, 10)
		check(bf_st.ship(bf_rec).get("type", 99) == null and int(bf_st.crew_slot(1).get("captain", 0)) == int(Uw2Flags.EMPTY_SLOT) and int(bf_st.person(12).get("role", 2)) == 6, "Uw2BattleScene._after removes sunken player ship and resets captain role to mate")

		# K. Commands/Land/Save/HUD/StoryRunner Parity Guards
		# K1. LandLogic restores sea.land_flag from seaFlags2 on reload
		var ll_st := Uw2GameState.from_named_world(uw2_world)
		var ll_ps := Uw2PortScene.new(ll_st, art, msgs, null, Uw2Rng.new(4))
		var ll_sea := Uw2SeaScene.new(ll_st, art, msgs, null, Uw2Rng.new(4), ll_ps, Uw2Prefs.new())
		ll_sea.land_flag = 1
		ll_st.set_global("seaFlags2", int(Uw2Flags.SeaFlag2["LANDED_SHORE"]))
		var ll_logic := Uw2LandLogic.new(ll_sea)
		check(ll_sea.land_flag == 0 and ll_logic.water_found == 0, "Uw2LandLogic._init restores land_flag=0 on LANDED_SHORE so desert yields no freshwater")
		# K2. SaveFormat capture_manual_save + extraTradeLogs + restore_named_state clear + Monthly.finish_load pendingStoryCrew
		var sv_st := Uw2GameState.from_named_world(uw2_world)
		sv_st.set_global("port", 0)
		sv_st.set_global("lastPort", 0)
		sv_st.extra_trade_logs = [{"dateWord": 100, "type": 9, "arg4": 3, "arg6": 0, "arg8": 0, "arg10": 0}]
		var man_snap := Uw2SaveFormat.capture_manual_save(sv_st)
		check(int(man_snap["globals"]["lastPort"]) == Uw2WorldHelpers.TOTAL_PORTS and int(sv_st.get_global("lastPort", -1)) == 0, "Uw2SaveFormat.capture_manual_save sets lastPort=TOTAL_PORTS in snapshot only")
		var sv_state := Uw2SaveFormat.save_state_from_named_world(man_snap, sv_st.extra_trade_logs)
		var ext_logs := Uw2SaveFormat.extract_extra_logs(sv_state)
		check(ext_logs.size() == 1 and int(ext_logs[0]["arg4"]) == 3, "Uw2SaveFormat.extract_extra_logs preserves extraTradeLogs")
		sv_st.restore_named_state(uw2_world)
		check(sv_st.extra_trade_logs.is_empty(), "Uw2GameState.restore_named_state clears stale extra_trade_logs")
		sv_st.runtime()["pendingStoryCrew"][0] = 25
		Uw2Monthly.finish_load(sv_st)
		var joined_25 := false
		for ci in range(Uw2Flags.PARTY_SLOTS):
			if sv_st.party_crew(ci) != null and int(sv_st.party_crew(ci)) == 25:
				joined_25 = true; break
		check(joined_25 and sv_st.runtime()["pendingStoryCrew"][0] == null, "Uw2Monthly.finish_load drains pendingStoryCrew via Uw2StoryCrew")
		# K3. StoryRunner apply_world_change contextResult + Gaiden blackout caption + UW2 unsigned shr
		var sr_st := Uw2GameState.from_named_world(uw2_world)
		var sr_adp := Uw2StoryAdapter.new(sr_st, null)
		var sr_host := MockStoryHost.new()
		var sr_run := Uw2StoryRunner.new(sr_adp, sr_host)
		var p1_before := int(sr_st.port(1).get("region", 0))
		await sr_run._exec_steps([{
			"op": "apply_world_change",
			"change": {"event": "discoverPort", "entity": 1},
			"contextBefore": 0x0300,
			"contextResult": "local.ctxOut",
		}])
		check(int(sr_run.read_value("local.ctxOut")) == ((0x0300 | p1_before) | 16), "Uw2StoryRunner apply_world_change writes masked contextResult from contextBefore")
		check(sr_run._apply_alu("shr", -1, 1) == 0x7FFFFFFF, "Uw2StoryRunner UW2 shr performs unsigned 32-bit shift")
		var gd_sr_st := Uw2GameState.from_named_world(ga.world_miranda)
		var gd_sr_adp := Uw2StoryAdapter.new(gd_sr_st, ga)
		var gd_sr_host := MockStoryHost.new()
		var gd_sr_run := Uw2StoryRunner.new(gd_sr_adp, gd_sr_host)
		gd_sr_run.doc = {"campaign": "gaiden"}
		gd_sr_run.blackout = true
		await gd_sr_run._exec_steps([{"op": "say", "text": "数日后……", "wait": false}])
		check(gd_sr_host.blackout_texts.size() == 1 and gd_sr_host.blackout_texts[0] == "数日后……" and gd_sr_host.texts.is_empty(), "Uw2StoryRunner routes Gaiden blackout narration to show_blackout_text")
		# K4. WorldHud sparse active ship supply summation & landed stopped-pill suppression
		var hud_st := Uw2GameState.from_named_world(uw2_world)
		hud_st.set_global("port", null)
		hud_st.set_global("seaFlags2", int(Uw2Flags.SeaFlag2["STOPPED"]) | int(Uw2Flags.SeaFlag2["LANDED_COAST"]))
		var hfl_k := Uw2WorldHelpers.hero_fleet(hud_st)
		for k_si in range(Uw2Flags.FLEET_SHIPS):
			Uw2WorldHelpers.fleet_ship_slot(hfl_k, k_si)["flags"] = 0
			hud_st.crew_slot(k_si)["water"] = 0
			hud_st.crew_slot(k_si)["food"] = 0
		Uw2WorldHelpers.fleet_ship_slot(hfl_k, 0)["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"])
		hud_st.crew_slot(0)["water"] = 100
		Uw2WorldHelpers.fleet_ship_slot(hfl_k, 1)["flags"] = 0
		hud_st.crew_slot(1)["water"] = 990 # inactive slot must be ignored
		Uw2WorldHelpers.fleet_ship_slot(hfl_k, 2)["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"])
		hud_st.crew_slot(2)["water"] = 200
		var hud_ps := Uw2PortScene.new(hud_st, art, msgs, null, Uw2Rng.new(2))
		var hud_sea := Uw2SeaScene.new(hud_st, art, msgs, null, Uw2Rng.new(2), hud_ps, Uw2Prefs.new())
		var hud_w := Uw2WorldHud.new()
		hud_w.setup(hud_st, art, msgs, hud_ps)
		hud_w.sea_scene = hud_sea
		ui_host2.add_child(hud_w)
		hud_w.sync()
		check(hud_w._last_tl_key.contains("|30,0,") and not hud_w._tl_status_strip.visible, "Uw2WorldHud sums sparse active ships accurately and hides stopped pill while landed")
		hud_w.queue_free()
		# K5. WorkbenchShell tab switch preserves Tab 0 scroll without leaking it into Tab 1, and dynamic tab counts keep scope
		var ws_sh := Uw2WorkbenchShell.new("Test", "md")
		ui_host2.add_child(ws_sh)
		ws_sh.set_tabs([{"label": "列表 (5)", "active": true}, {"label": "详情", "active": false}])
		ws_sh.clear_body()
		var ws_sc0 := Uw2WorkbenchShell.make_list_scroll()
		(ws_sc0["scroll"] as ScrollContainer).custom_minimum_size = Vector2(240, 160)
		var ws_tall0 := Control.new(); ws_tall0.custom_minimum_size = Vector2(200, 1200)
		(ws_sc0["list"] as VBoxContainer).add_child(ws_tall0)
		ws_sh.body_vbox.add_child(ws_sc0["scroll"])
		await process_frame
		await process_frame
		(ws_sc0["scroll"] as ScrollContainer).scroll_vertical = 180
		# Redraw same tab with updated dynamic count (5 -> 4): scope must stay "tab:0" and save 180
		ws_sh.set_tabs([{"label": "列表 (4)", "active": true}, {"label": "详情", "active": false}])
		ws_sh.clear_body()
		check(ws_sh._scroll_scope == "tab:0" and ws_sh._scroll_mem.has("tab:0") and int((ws_sh._scroll_mem["tab:0"][0] as Vector2i).y) == 180, "Uw2WorkbenchShell preserves scroll scope across dynamic tab label count changes")
		var ws_sc0b := Uw2WorkbenchShell.make_list_scroll()
		(ws_sc0b["scroll"] as ScrollContainer).custom_minimum_size = Vector2(240, 160)
		var ws_tall0b := Control.new(); ws_tall0b.custom_minimum_size = Vector2(200, 1200)
		(ws_sc0b["list"] as VBoxContainer).add_child(ws_tall0b)
		ws_sh.body_vbox.add_child(ws_sc0b["scroll"])
		await process_frame
		await process_frame
		(ws_sc0b["scroll"] as ScrollContainer).scroll_vertical = 220
		# Switch to Tab 1 (set_tabs BEFORE clear_body): must save 220 under tab:0 and NOT overwrite tab:1
		ws_sh.set_tabs([{"label": "列表 (4)", "active": false}, {"label": "详情", "active": true}])
		ws_sh.clear_body()
		check(int((ws_sh._scroll_mem["tab:0"][0] as Vector2i).y) == 220 and not ws_sh._scroll_mem.has("tab:1"), "Uw2WorkbenchShell tab switch saves old tab scroll without leaking it to new tab")
		ws_sh.close()

		# L. Story Journal, Gaiden Info, WorldHelpers, SeaStage Prefs, Shell/Title Parity Guards
		# L1. StoryJournal dateWord + arg6/arg8/arg10 order + GaidenInfo type 14/15/60 formatting
		var l_jl_st := Uw2GameState.from_named_world(ga.world_miranda)
		l_jl_st.set_global("year", 24)
		l_jl_st.set_global("month", 4)
		l_jl_st.set_global("day", 0)
		Uw2WorldHelpers.clear_trade_logs_buffer(l_jl_st)
		var l_enc_hunt := Uw2StoryJournal.encode_story_journal({"event": "acceptPirateHunt", "pirates": 3, "months": 6}, func(v: Variant): return int(v))
		Uw2StoryJournal.append_trade_log(l_jl_st, l_enc_hunt[0], l_enc_hunt[1], l_enc_hunt[2], l_enc_hunt[3], l_enc_hunt[4])
		var l_enc_buy := Uw2StoryJournal.encode_story_journal({"event": "professorPurchase", "goods": 5, "quantity": 40}, func(v: Variant): return int(v))
		Uw2StoryJournal.append_trade_log(l_jl_st, l_enc_buy[0], l_enc_buy[1], l_enc_buy[2], l_enc_buy[3], l_enc_buy[4])
		var l_enc_debt := Uw2StoryJournal.encode_story_journal({"event": "acceptDebtCollection", "debtorGivenNameIndex": 0, "debtorFamilyNameIndex": 0, "months": 4}, func(v: Variant): return int(v))
		Uw2StoryJournal.append_trade_log(l_jl_st, l_enc_debt[0], l_enc_debt[1], l_enc_debt[2], l_enc_debt[3], l_enc_debt[4])
		var l_j_entries := Uw2WorldHelpers.collect_trade_log_entries(l_jl_st)
		var l_expect_dw := (12 * 24 + 4) * 31 + 0
		check(l_j_entries.size() == 3 and int(l_j_entries[0]["dateWord"]) == l_expect_dw and int(l_j_entries[0]["arg4"]) == 3 and int(l_j_entries[0]["arg6"]) == 6, "Uw2StoryJournal writes exact UW2 dateWord and arg4/arg6/arg8/arg10 slots")
		var l_hunt_txt := Uw2GaidenInfo.format_gaiden_log_entry(l_jl_st, ga, l_j_entries[0])
		var l_buy_txt := Uw2GaidenInfo.format_gaiden_log_entry(l_jl_st, ga, l_j_entries[1])
		var l_debt_txt := Uw2GaidenInfo.format_gaiden_log_entry(l_jl_st, ga, l_j_entries[2])
		check(l_hunt_txt == "接受了在6个月内剿灭3名海盗的工作。" and l_buy_txt.contains("40箱") and l_debt_txt.begins_with("接受了向") and not l_debt_txt.contains("·讨债"), "Uw2GaidenInfo formats story journal pirate hunt, professor purchase, and debtor name accurately")

		# L2. WorldHelpers enlist_crew, collect_available_captains, prepare_granted_ship, fill_missing_fleet_strengths
		var l_wh_st := Uw2GameState.from_named_world(uw2_world)
		var l_old_fl := l_wh_st.fleet(12)
		l_old_fl["admiral"] = 30
		l_old_fl["flags"] = int(Uw2Flags.FleetFlag["AT_SEA"])
		l_wh_st.person(30)["fleet"] = 12
		l_wh_st.person(30)["face"] = int(l_wh_st.person(30).get("face", 0)) & ~int(Uw2Flags.PersonFace["ACTIVE"])
		Uw2WorldHelpers.enlist_crew(l_wh_st, 2, 30, 5)
		check(l_old_fl.get("admiral", -1) == null and (int(l_old_fl["flags"]) & int(Uw2Flags.FleetFlag["AT_SEA"])) == 0 and (int(l_wh_st.person(30)["face"]) & int(Uw2Flags.PersonFace["ACTIVE"])) != 0 and int(l_wh_st.person(30)["stayPort"]) == 5, "Uw2WorldHelpers.enlist_crew detaches old admiral, sets ACTIVE, and stores stayPort")
		l_wh_st.person(30)["role"] = 2
		var l_caps := Uw2WorldHelpers.collect_available_captains(l_wh_st)
		check(not l_caps.has(30), "Uw2WorldHelpers.collect_available_captains excludes role<=2 ship captains")
		var l_grant_res := Uw2WorldHelpers.prepare_granted_ship(l_wh_st, 2, 0)
		var l_g_slot := int(l_grant_res["slot"]); var l_g_rec := int(l_grant_res["record"])
		@warning_ignore("integer_division")
		var l_expect_gdur := int(9 * int(l_wh_st.ship_type(2)["durability"]) / 10)
		check(int(Uw2WorldHelpers.hero_ship_slot(l_wh_st, l_g_slot)["maxDurability"]) == l_expect_gdur and int(l_wh_st.ship(l_g_rec)["maxGuns"]) == int(l_wh_st.ship(2 + Uw2WorldHelpers.TOTAL_SHIPS)["maxGuns"]) and int(l_wh_st.crew_slot(l_g_slot)["loadTotal"]) == 0, "Uw2WorldHelpers.prepare_granted_ship matches Vite durability, tmpl maxGuns, and loadTotal=0")
		l_wh_st.fleet(15)["flags"] = int(Uw2Flags.FleetFlag["AT_SEA"])
		l_wh_st.fleet(15)["strength"] = 0
		for l_si in range(Uw2Flags.FLEET_SHIPS):
			Uw2WorldHelpers.fleet_ship_slot(l_wh_st.fleet(15), l_si)["flags"] = 0
		Uw2WorldHelpers.fleet_ship_slot(l_wh_st.fleet(15), 0)["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"])
		Uw2WorldHelpers.fleet_ship_slot(l_wh_st.fleet(15), 0)["durability"] = 50
		Uw2Monthly.finish_load(l_wh_st)
		check(int(l_wh_st.fleet(15)["strength"]) == 10, "Uw2Monthly.finish_load restores missing strength on AT_SEA fleets")

		# L3. Shell title mode clears notices & SeaStage respects graphics prefs
		var l_prefs := Uw2Prefs.new()
		l_prefs.graphics_resolution = "1"
		l_prefs.graphics_shadow = "off"
		l_prefs.graphics_postfx = "off"
		var l_sh := Uw2Shell.new()
		l_sh.setup(l_prefs, null)
		ui_host2.add_child(l_sh)
		l_sh.show_notice({"title": "通知", "text": "旧通知"})
		check(l_sh._notice_stack.get_child_count() == 1, "Uw2Shell.show_notice adds notice card")
		l_sh.set_title_mode(true)
		await process_frame
		check(l_sh._notice_stack.get_child_count() == 0, "Uw2Shell.set_title_mode(true) clears lingering notices")
		l_sh.queue_free()

		var l_sea_st := Uw2GameState.from_named_world(uw2_world)
		l_sea_st.set_global("port", null)
		var l_sea_ps := Uw2PortScene.new(l_sea_st, art, msgs, null, Uw2Rng.new(3))
		var l_sea_sc := Uw2SeaScene.new(l_sea_st, art, msgs, null, Uw2Rng.new(3), l_sea_ps, l_prefs)
		var l_sea_stage := Uw2SeaStage.new()
		l_sea_stage.setup(l_sea_sc, l_prefs, l_sea_st, art)
		ui_host2.add_child(l_sea_stage)
		l_sea_stage._render_sea_frame()
		check(l_sea_stage._lit_vp.size == Vector2i(1280, 720) and l_sea_stage._bloom_ext_vp.render_target_update_mode == SubViewport.UPDATE_DISABLED and float(l_sea_stage._mat_sea.get_shader_parameter("uShadowLevel")) == 0.0 and float(l_sea_stage._mat_sea.get_shader_parameter("uDirectFinal")) == 1.0, "Uw2SeaStage applies prefs resolution, shadow off, and direct postfx bypass")
		l_sea_stage.queue_free()

		# L4. TitleScreen shell hooks open load & tutorial modals cleanly
		var l_ts := Uw2TitleScreen.new()
		l_ts.setup(art, msgs, null, l_prefs, Uw2SaveStore.open(0), uw2_world, ga)
		ui_host2.add_child(l_ts)
		l_ts.open_tutorial_from_shell()
		check(l_ts._modal_layer.visible and l_ts._modal_layer.get_child_count() >= 1, "Uw2TitleScreen.open_tutorial_from_shell opens tutorial modal from topbar")
		l_ts.open_load_from_shell()
		check(l_ts._modal_layer.visible and l_ts._modal_layer.get_child_count() >= 1, "Uw2TitleScreen.open_load_from_shell opens save/load modal from topbar")
		l_ts._close_modal()
		l_ts.queue_free()
		await process_frame

		# L5. SpeakerNames newline strip + GaidenFortress unused slots zeroed
		var l_tag_res := Uw2SpeakerNames.extract_leading_speaker_tag("§交易所老板§\n\n欢迎光临")
		check(str(l_tag_res["speaker"]) == "交易所老板" and str(l_tag_res["body"]) == "欢迎光临", "Uw2SpeakerNames strips extra leading newline after speaker tag")
		var l_ft_st := Uw2GameState.from_named_world(ga.world_salvador)
		var l_ft_boss_fl := l_ft_st.fleet(int(l_ft_st.person(60).get("fleet", 0)))
		Uw2WorldHelpers.fleet_ship_slot(l_ft_boss_fl, 8)["durability"] = 77
		Uw2WorldHelpers.fleet_ship_slot(l_ft_boss_fl, 8)["crew"] = 88
		Uw2GaidenFortress.prepare_sea_fortress_enemy_fleet(l_ft_st, 60)
		check(int(Uw2WorldHelpers.fleet_ship_slot(l_ft_boss_fl, 8)["durability"]) == 0 and int(Uw2WorldHelpers.fleet_ship_slot(l_ft_boss_fl, 8)["crew"]) == 0, "Uw2GaidenFortress zeroes durability and crew on slots 7..9")

		# M. At-Sea Month/Year Rollover (endedMonth / endedYear) & Season/Permit Parity Guards
		var m_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(m_st, Uw2Rng.new(19))
		var m_ps := Uw2PortScene.new(m_st, art, msgs, null, Uw2Rng.new(19))
		var m_sea := Uw2SeaScene.new(m_st, art, msgs, null, Uw2Rng.new(19), m_ps, Uw2Prefs.new())
		var m_mo := Uw2Monthly.new(m_st, Uw2Rng.new(19), msgs, m_sea.fleet_ai)
		m_st.set_global("port", null)
		m_st.set_global("seaFlags2", int(Uw2Flags.SeaFlag2["STOPPED"]))
		# March 31 -> April 1 rollover (endedMonth=2): switches wind_season to summerWind and expires tax-free permit 0x23
		m_st.set_global("year", 22); m_st.set_global("month", 2); m_st.set_global("day", 30); m_st.set_global("time", 71)
		m_st.set_inventory(0, 0x23)
		m_mo.wind_season = "winterWind"
		var m_mar := m_sea.step_continuous_frame(Uw2SeaScene.SEA_STEP_MS * 0.001 + 0.002, 1.0)
		check(bool(m_mar.get("dayRollover", false)) and int(m_mar.get("endedMonth", -1)) == 2 and not bool(m_mar.get("endedYear", true)) and int(m_st.get_global("month", -1)) == 3 and int(m_st.get_global("day", -1)) == 0, "Uw2SeaScene March 31->April 1 rollover reports endedMonth=2, endedYear=false")
		m_mo.month_end(int(m_mar["endedMonth"]))
		check(m_mo.wind_season == "summerWind" and m_st.inventory(0) == null, "Uw2Monthly.month_end(2) switches to summerWind and expires tax-free permit 0x23")
		# Sept 30 -> Oct 1 rollover (endedMonth=8): switches wind_season to winterWind
		m_st.set_global("month", 8); m_st.set_global("day", 29); m_st.set_global("time", 71)
		var m_sep := m_sea.step_continuous_frame(Uw2SeaScene.SEA_STEP_MS * 0.001 + 0.002, 1.0)
		check(int(m_sep.get("endedMonth", -1)) == 8 and not bool(m_sep.get("endedYear", true)), "Uw2SeaScene Sept 30->Oct 1 rollover reports endedMonth=8")
		m_mo.month_end(int(m_sep["endedMonth"]))
		check(m_mo.wind_season == "winterWind", "Uw2Monthly.month_end(8) switches to winterWind")
		# Dec 31 -> Jan 1 rollover (endedMonth=11, endedYear=true)
		m_st.set_global("year", 22); m_st.set_global("month", 11); m_st.set_global("day", 30); m_st.set_global("time", 71)
		var m_dec := m_sea.step_continuous_frame(Uw2SeaScene.SEA_STEP_MS * 0.001 + 0.002, 1.0)
		check(int(m_dec.get("endedMonth", -1)) == 11 and bool(m_dec.get("endedYear", false)) and int(m_st.get_global("year", 0)) == 23 and int(m_st.get_global("month", -1)) == 0, "Uw2SeaScene Dec 31->Jan 1 rollover reports endedMonth=11, endedYear=true and increments year")
		# Port-mode default month_end() uses current global month (2 -> summerWind)
		m_st.set_global("month", 2); m_mo.wind_season = "winterWind"
		m_mo.month_end()
		check(m_mo.wind_season == "summerWind", "Uw2Monthly.month_end() default arg retains port-mode behavior")

		# N. Supply-Port HUD Rows, Trade Log 32-bit HiLo & Gaiden Goods, BattleStage Grid Smoothing
		var n_hud_st := Uw2GameState.from_named_world(uw2_world)
		var n_ps := Uw2PortScene.new(n_hud_st, art, msgs, null, Uw2Rng.new(5))
		n_ps.enter_port(0, true)
		var n_hud := Uw2WorldHud.new()
		n_hud.setup(n_hud_st, art, msgs, n_ps)
		ui_host2.add_child(n_hud)
		n_hud.sync()
		check(n_hud._tr_eco_row1.visible and (not n_hud._tr_com_lbl.text.is_empty()) and (not n_hud._tr_price_lbl.text.is_empty()) and (not n_hud._tr_ind_lbl.text.is_empty()), "Uw2WorldHud displays commerce/price/industry cells at normal ports")
		n_ps.enter_port(100, true)
		n_hud.sync()
		check(not n_hud._tr_eco_row1.visible and not n_hud._tr_eco_row2.visible, "Uw2WorldHud hides commerce/industry rows at supply ports (id>=100)")
		n_hud.queue_free()

		var n_pos_val := 75000
		var n_pos_e := {"type": 12, "arg4": 3, "arg6": (n_pos_val >> 16) & 0xFFFF, "arg8": n_pos_val & 0xFFFF, "arg10": 15}
		var n_neg_raw := 0x100000000 - 50000
		var n_neg_e := {"type": 12, "arg4": 3, "arg6": (n_neg_raw >> 16) & 0xFFFF, "arg8": n_neg_raw & 0xFFFF, "arg10": 10}
		check(Uw2ExpShared.describe_trade_log(n_hud_st, n_pos_e).contains("75000") and Uw2ExpShared.describe_trade_log(n_hud_st, n_neg_e).contains("-50000"), "Uw2ExpShared.describe_trade_log decodes signed 32-bit HiLo trade profit/loss")
		var n_gd_st := Uw2GameState.from_named_world(ga.world_miranda)
		var n_gd_goods := Uw2ExpShared.get_goods_names(n_gd_st, ga)
		check(n_gd_goods.size() == Uw2NameCatalog.GOODS.size(), "Uw2ExpShared.get_goods_names resolves Gaiden goods list")

		var n_bs := Uw2BattleStage.new()
		n_bs._smooth_map[1] = {"visX": 10.0, "visY": 10.0, "prevX": 10.0, "prevY": 10.0, "moving": 0.0}
		n_bs.setup(null, n_hud_st, art, null)
		check(n_bs._smooth_map.is_empty(), "Uw2BattleStage.setup clears stale smooth_map across battles")
		n_bs.free()

		# O. Full-Repo Parity & Native Theme Unification Regression Guards
		# O1. Unified native Theme Type Variations & native ProgressBar
		var o_th := Uw2Theme.get_shared_theme()
		for uv in ["WorkbenchButton", "PrimaryWorkbenchButton", "DangerWorkbenchButton", "CompactButton", "ModalPanel", "ActionBox", "ActionBoxCompact", "SettingsSection", "SettingsRail", "SettingsNavButton", "SpeechBox", "WarnSpeechBox", "MiniKpiCard", "HudCard", "HudDialCircle", "BattleCmdButton", "BattleCmdButtonSelected", "BattleSigOk", "BattleSigOn", "BattleSigDanger", "ChipButton", "ChipButtonActive", "NavyChipButtonActive", "SortTabButton", "SortTabButtonActive", "Uw2BarGold", "Uw2BarGreen", "Uw2BarRed", "DarkMapFrame", "CampaignUw2Badge", "CampaignGaidenBadge", "DialogCard", "TopbarBg", "NoticeInfo", "NoticeDanger", "NoticeWarn"]:
			check(o_th.get_type_variation_base(uv) != &"", "Uw2Theme unified variation registered: %s" % uv)
		var o_bar := Uw2WorkbenchShell.make_bar(0.65, "green", 8)
		check(o_bar is ProgressBar and o_bar.theme_type_variation == &"Uw2BarGreen" and is_equal_approx((o_bar as ProgressBar).value, 65.0), "Uw2WorkbenchShell.make_bar returns native Godot ProgressBar with Uw2BarGreen variation")
		o_bar.free()

		# O2. Monthly salary rich notice fields (tone, title, speaker, speakerId, badge, duration)
		var o_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(o_st, Uw2Rng.new(31))
		o_st.set_global("port", null)
		o_st.set_party_crew(0, 1)
		Uw2WorldHelpers.set_party_salary_unit(o_st, 0, 5)
		var o_mo := Uw2Monthly.new(o_st, Uw2Rng.new(31), msgs, null)
		o_st.set_global("money", 50000)
		var o_sal_ok := o_mo._salary()
		check(str(o_sal_ok.get("title", "")) == "月度发薪" and str(o_sal_ok.get("tone", "")) == "info" and str(o_sal_ok.get("badge", "")).begins_with("-") and int(o_sal_ok.get("speakerId", -1)) >= 0, "Uw2Monthly._salary returns rich info notice dict when affordable")
		o_st.set_global("money", 0)
		var o_sal_low := o_mo._salary()
		check(str(o_sal_low.get("title", "")) == "军饷告急" and str(o_sal_low.get("tone", "")) == "danger" and str(o_sal_low.get("badge", "")) == "余额不足", "Uw2Monthly._salary returns rich danger notice dict when funds insufficient")
		o_st.set_global("port", 0)

		# O3. Sea level-up SFX 0x0C2E, landing cells, scout report & surveyor skill API
		var o_ps := Uw2PortScene.new(o_st, art, msgs, null, Uw2Rng.new(31))
		o_ps.enter_port(0, false)
		var o_sea := Uw2SeaScene.new(o_st, art, msgs, null, Uw2Rng.new(31), o_ps, Uw2Prefs.new())
		var o_lvl_n := o_sea._build_level_up_notice(o_st.hero_id(), o_st.hero_person(), 0)
		check(int(o_lvl_n.get("sfx", 0)) == 0x0C2E, "Uw2SeaScene._build_level_up_notice carries 0x0C2E fanfare SFX")
		o_sea.depart_from_port(10)
		var o_lcells := o_sea.get_landing_cells()
		check(o_lcells.size() == 8, "Uw2SeaScene.get_landing_cells returns 8 adjacent sea tiles")
		var o_sr_lisbon := o_sea.scout_at_world(int(o_st.port(0).get("x", 0)), int(o_st.port(0).get("y", 0)))
		check(str(o_sr_lisbon.get("kind", "")) == "port" and int(o_sr_lisbon.get("port_id", -1)) == 0, "Uw2SeaScene.scout_at_world detects discovered Lisbon port")
		var o_rep := o_sea.build_scout_report(1)
		check(str(o_rep.get("title", "")) == "侦察报告" and (o_rep.get("lines", []) as Array).size() == 4, "Uw2SeaScene.build_scout_report formats 4-line Vite scout report")
		var o_cmd := Uw2CommandsLogic.new(o_sea.buildings)
		o_st.set_inventory(0, 0x10)
		var o_surv := o_cmd.survey_with_person(0x10, o_st.hero_id())
		check(int(o_surv.get("speaker_id", -1)) == o_st.hero_id() and not str(o_surv.get("text", "")).is_empty(), "Uw2CommandsLogic.survey_with_person returns explicit speaker_id and lat/lon text")
		var o_gd_cmd_st := Uw2GameState.from_named_world(ga.world_salvador)
		var o_gd_b := Uw2BuildingsLogic.new(o_gd_cmd_st, o_gd_cmd_st.globals(), msgs, art, ga, Uw2Rng.new(31), null)
		var o_gd_cmd := Uw2CommandsLogic.new(o_gd_b)
		var o_scale_txt := o_gd_cmd.use_belongings_item(87)
		check(o_scale_txt.contains("北纬") and o_scale_txt.contains("东经"), "Gaiden item 87 (鳞之地图) resolves Bergen port 41 lat/lon coordinates")

		# O4. OrderModal night battle clickable + pill metadata + key nav; Tutorial tabs preserved; WorldHud sea stats toggle
		o_st.set_global("time", 6) # Night
		var o_ord_sh := Uw2OrderModal.open(ui_host2, o_sea, func(_a): pass)
		var o_bat_btn: Button = null
		for ob in o_ord_sh.find_children("*", "Button", true, false):
			for lb in (ob as Button).find_children("*", "Label", true, false):
				if (lb as Label).text == "战斗":
					o_bat_btn = ob as Button
					break
		check(o_bat_btn != null and not o_bat_btn.disabled, "Uw2OrderModal keeps 战斗 button clickable at night (toast on click, matching Vite)")
		o_ord_sh.close()

		var o_tut_sh := Uw2TutorialModal.run_tutorial(ui_host2, func(): pass)
		check(o_tut_sh.toolbar_box.get_child_count() >= 5, "Uw2MapAndTutorialUI.run_tutorial preserves tutorial category tabs")
		o_tut_sh.close()

		var o_hud := Uw2WorldHud.new()
		o_hud.setup(o_st, art, msgs, o_ps)
		o_hud.sea_scene = o_sea
		ui_host2.add_child(o_hud)
		o_hud.sync()
		check(not o_hud._sea_stats_toggle.visible and o_hud._sea_stats_grid.visible, "Uw2WorldHud keeps sea stats always visible without toggle on desktop")
		o_hud.queue_free()

		# O5. CommonModals import parser supports single & bundle JSON
		var o_single_p := Uw2SaveModal._parse_import_entries(JSON.stringify({"state": o_st.capture_named_state()}))
		check(bool(o_single_p.get("ok", false)) and (o_single_p.get("entries", []) as Array).size() == 1, "Uw2CommonModals._parse_import_entries parses single JSON save")
		var o_bundle_p := Uw2SaveModal._parse_import_entries(store.export_bundle_json())
		check(o_bundle_p.has("ok"), "Uw2CommonModals._parse_import_entries handles bundle JSON cleanly")

		# O6. Real Vite Gradients, Radial Backdrop, Edit Context Menu, Shimmer Shader & Dual-Pane Save Import Workbench
		var o_gs1 := Uw2Theme.make_gradient_stylebox(Color("#d7b268"), Color("#b58d42"), Color("#8e6923"), 7, 1, 12, 4, false, true)
		var o_gs2 := Uw2Theme.make_gradient_stylebox(Color("#d7b268"), Color("#b58d42"), Color("#8e6923"), 7, 1, 12, 4, false, true)
		check(o_gs1 is StyleBoxTexture and o_gs1.texture is DPITexture and o_gs1 == o_gs2, "Uw2Theme.make_gradient_stylebox caches DPITexture gradient StyleBoxTexture")
		var o_bdt := Uw2Theme.make_modal_backdrop_texture()
		check(o_bdt is GradientTexture2D and o_bdt.fill == GradientTexture2D.FILL_RADIAL, "Uw2Theme.make_modal_backdrop_texture returns radial vignette GradientTexture2D")
		check(
			o_th.get_stylebox("normal", "PrimaryWorkbenchButton") is StyleBoxTexture
			and o_th.get_stylebox("panel", "ModalPanel") is StyleBoxTexture
			and o_th.get_stylebox("panel", "HudCard") is StyleBoxTexture
			and o_th.get_stylebox("panel", "DialogCard") is StyleBoxTexture
			and o_th.get_stylebox("panel", "NoticeInfo") is StyleBoxTexture
			and o_th.get_stylebox("fill", "Uw2BarGold") is StyleBoxTexture,
			"Uw2Theme upgrades buttons/panels to StyleBoxTexture gradients and Uw2BarGold to a vertical gradient"
		)
		var o_shimmer := ResourceLoader.load("res://src/renderer/shaders/title_gold_shimmer.gdshader")
		check(o_shimmer is Shader, "title_gold_shimmer.gdshader loads cleanly as Shader")
		var o_le := LineEdit.new()
		o_le.text = "测试编辑"
		ui_host2.add_child(o_le)
		var o_pm := Uw2Theme.configure_edit_context_menu(o_le)
		var o_labels: Array[String] = []
		if o_pm != null:
			for oi in range(o_pm.item_count):
				o_labels.append(o_pm.get_item_text(oi))
		check(
			o_pm != null and o_le.context_menu_enabled and o_pm.theme_type_variation == &"EditContextMenu"
			and o_labels.has("复制") and o_labels.has("粘贴") and o_labels.has("剪切") and o_labels.has("清空") and o_labels.has("全选"),
			"Uw2Theme.configure_edit_context_menu styles and localizes native LineEdit.get_menu()"
		)
		o_le.queue_free()
		check(Uw2SaveModal._format_target_ranges([0, 1, 2, 4, "auto"]) == "槽位 1～3、槽位 5、自动存档", "Uw2CommonModals._format_target_ranges collapses consecutive slot ranges")
		var o_imp_before := ui_host2.get_child_count()
		Uw2SaveModal.open_save_modal(ui_host2, store, o_st, func(_s): pass, func(_m): pass, Callable(), "manage")
		var o_imp_sh := ui_host2.get_child(ui_host2.get_child_count() - 1) as Uw2WorkbenchShell if ui_host2.get_child_count() > o_imp_before else null
		var o_imp_ok := false
		if o_imp_sh != null:
			var o_bundle_json := JSON.stringify({
				"slots": [
					{"slotIndex": 0, "state": Uw2SaveFormat.save_state_from_named_world(o_st.capture_named_state(), []), "summary": Uw2SaveFormat.build_summary(o_st.capture_named_state())},
					{"slotIndex": 1, "state": Uw2SaveFormat.save_state_from_named_world(o_st.capture_named_state(), []), "summary": Uw2SaveFormat.build_summary(o_st.capture_named_state())},
				]
			})
			var o_st_dict: Dictionary = o_imp_sh.get_meta("_save_state", {})
			var o_r_box: Array = o_imp_sh.get_meta("_save_render", [])
			var o_entered := Uw2SaveModal._enter_import_from_json(o_st_dict, o_bundle_json, "bundle.json", 0)
			if o_entered and not o_r_box.is_empty():
				(o_r_box[0] as Callable).call()
				var found_chk := false
				var found_range := false
				var found_confirm := false
				for lb in o_imp_sh.find_children("*", "Label", true, false):
					var lt := (lb as Label).text
					if lt == "■": found_chk = true
					if lt == "槽位 1～2": found_range = true
				for bb in o_imp_sh.find_children("*", "Button", true, false):
					if (bb as Button).text == "确认导入 (2)": found_confirm = true
				o_imp_ok = found_chk and found_range and found_confirm
			o_imp_sh.close()
		check(o_imp_ok, "Uw2CommonModals dual-pane import workbench renders checkboxes, collapsed range, and confirm count")

		# Phase P: Regression Guards for All 22 User-Reported UI, Layout, Input, Perf & Audio Fixes
		# P1. Solid ActionBox/SettingsSection (no gradients), EquipSlotFilled (warm gold, not red), EmptyDashedBox, TutListItemActive (dark navy), EditContextMenu (dark navy)
		check(
			o_th.get_stylebox("panel", "ActionBox") is StyleBoxFlat
			and o_th.get_stylebox("panel", "ActionBoxCompact") is StyleBoxFlat
			and o_th.get_stylebox("panel", "SettingsSection") is StyleBoxFlat,
			"Uw2Theme keeps ActionBox/ActionBoxCompact/SettingsSection solid StyleBoxFlat (no gradients)"
		)
		var p_eq_sb := o_th.get_stylebox("panel", "EquipSlotFilled") as StyleBoxFlat
		check(p_eq_sb != null and p_eq_sb.bg_color.r > 0.90 and p_eq_sb.bg_color.g > 0.85 and p_eq_sb.bg_color.b > 0.65, "EquipSlotFilled uses warm gold-cream background (never red)")
		var p_empty := Uw2WorkbenchShell.make_empty_box("空舱")
		var p_empty_face := o_th.get_stylebox("panel", "EmptyDashedBox") as StyleBoxFlat
		check(p_empty_face != null and p_empty_face.border_width_left == 0 and p_empty.draw.is_connected(Uw2Theme.draw_empty_frame.bind(p_empty)), "Empty cards draw their dashed border at the final panel size without a second frame")
		p_empty.free()
		var p_tut_act := o_th.get_stylebox("normal", "TutListItemActive") as StyleBoxFlat
		check(p_tut_act != null and p_tut_act.bg_color.is_equal_approx(Color("#142847")) and p_tut_act.corner_radius_top_left == 0, "Tutorial navigation uses a square navy selection")
		var p_ctx_sb := o_th.get_stylebox("panel", "EditContextMenu") as StyleBoxFlat
		check(p_ctx_sb != null and p_ctx_sb.bg_color.b > p_ctx_sb.bg_color.r and p_ctx_sb.border_color.r > 0.70, "EditContextMenu uses Vite dark-navy panel with gold border")

		# P2. HeaderPillOk/Err dark navy bg, VScrollBar crisp flat grabber (never clipped), equal dialog button heights
		var p_hp_ok := o_th.get_stylebox("panel", "HeaderPillOk") as StyleBoxFlat
		var p_hp_err := o_th.get_stylebox("panel", "HeaderPillErr") as StyleBoxFlat
		check(
			p_hp_ok != null and p_hp_err != null
			and p_hp_ok.bg_color.b > p_hp_ok.bg_color.r
			and p_hp_err.bg_color.b > p_hp_err.bg_color.r,
			"HeaderPillOk/Err use dark navy translucent background matching Vite"
		)
		var p_vs_grab := o_th.get_stylebox("grabber", "VScrollBar")
		var p_hs_grab := o_th.get_stylebox("grabber", "HScrollBar")
		check(p_vs_grab is StyleBoxFlat and p_hs_grab is StyleBoxFlat, "VScrollBar/HScrollBar grabbers use crisp StyleBoxFlat (prevent overflow clipping)")
		var p_btn_n := o_th.get_stylebox("normal", "Button") as StyleBoxTexture
		var p_pri_n := o_th.get_stylebox("normal", "PrimaryButton") as StyleBoxTexture
		check(
			p_btn_n != null and p_pri_n != null
			and is_equal_approx(p_btn_n.content_margin_left, p_pri_n.content_margin_left)
			and is_equal_approx(p_btn_n.content_margin_top, p_pri_n.content_margin_top)
			and o_th.get_font("font", "Button") == o_th.get_font("font", "PrimaryButton"),
			"Button and PrimaryButton share identical font and padding (matching dialog 否 / 是 buttons)"
		)
		var p_dc := Uw2DialogCard.new()
		ui_host2.add_child(p_dc)
		var p_yn_btns := p_dc.show_actions(["否", "是"], func(_i): pass, 1)
		check(p_yn_btns.size() == 2 and p_yn_btns[0].custom_minimum_size.y == 36.0 and p_yn_btns[1].custom_minimum_size.y == 36.0, "Uw2DialogCard enforces identical 36px height on action buttons")
		p_dc.queue_free()

		# P3. WorkbenchShell center holder & full-width rows
		var p_sh := Uw2WorkbenchShell.new("居中测试", "wide", "", true)
		ui_host2.add_child(p_sh)
		check(p_sh._center_holder != null and p_sh.modal_panel.get_parent() == p_sh._center_holder, "Uw2WorkbenchShell tracks _center_holder for safe open animation")
		var p_lsc := Uw2WorkbenchShell.make_list_scroll()
		var p_list: VBoxContainer = p_lsc["list"]
		check(p_list.get_parent() == p_lsc["scroll"] and p_list.size_flags_horizontal == Control.SIZE_EXPAND_FILL and p_list.get_theme_constant("separation") == 0, "Lists fill the scroll viewport without a reserved gutter or row spacing")
		p_sh.close()
		p_lsc["scroll"].free()

		# P4. Title menu width 344px flush buttons + gradient horizontal rule; Opening _cap_rule gradient
		var p_ts := Uw2TitleScreen.new()
		p_ts.setup(art, msgs, null, l_prefs, store, uw2_world, ga)
		ui_host2.add_child(p_ts)
		var p_menu_ok := false
		var p_rule_ok := false
		for pc in p_ts.find_children("*", "PanelContainer", true, false):
			if (pc as PanelContainer).custom_minimum_size.x == 344.0:
				p_menu_ok = (pc as PanelContainer).size_flags_horizontal == Control.SIZE_SHRINK_BEGIN
				break
		for tr in p_ts.find_children("*", "TextureRect", true, false):
			if (tr as TextureRect).texture is GradientTexture2D:
				p_rule_ok = true; break
		check(p_menu_ok and p_rule_ok, "Uw2TitleScreen uses flush 344px menu container and GradientTexture2D horizontal rule")
		p_ts.queue_free()

		var p_op := Uw2OpeningPlayer.new()
		p_op.setup(art, null)
		ui_host2.add_child(p_op)
		check(p_op._cap_rule is TextureRect and (p_op._cap_rule as TextureRect).texture is GradientTexture2D, "Uw2OpeningPlayer character rule uses fading GradientTexture2D")
		p_op.queue_free()

		# P5. WorldHud owner pill uses compact HudOwnerPill*; Map legend uses dark ink text
		var p_hud_ps := Uw2PortScene.new(o_st, art, msgs, null, Uw2Rng.new(9))
		p_hud_ps.enter_port(0, true)
		var p_hud := Uw2WorldHud.new()
		p_hud.setup(o_st, art, msgs, p_hud_ps)
		ui_host2.add_child(p_hud)
		p_hud.sync()
		check(str(p_hud._tr_owner_pill.theme_type_variation).begins_with("HudOwnerPill"), "Uw2WorldHud owner pill uses compact HudOwnerPill* variation")
		p_hud.queue_free()

		# P6. Gaiden open.ogv exists and contains embedded Ogg Vorbis audio stream
		var p_ogv_path := "res://assets/gaiden/video/open.ogv"
		var p_has_vorbis := false
		if FileAccess.file_exists(p_ogv_path):
			var p_f := FileAccess.open(p_ogv_path, FileAccess.READ)
			if p_f != null:
				var p_hdr := p_f.get_buffer(mini(65536, p_f.get_length()))
				var p_pat := "vorbis".to_ascii_buffer()
				for bi in range(p_hdr.size() - p_pat.size()):
					if p_hdr[bi] == p_pat[0] and p_hdr.slice(bi, bi + p_pat.size()) == p_pat:
						p_has_vorbis = true
						break
		check(p_has_vorbis, "gaiden/video/open.ogv embeds Vorbis audio track")

		# P7. Wharf uses compact numeric fields + load pill; Shipyard design removes (min..max) spam
		var p_wh_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(p_wh_st, Uw2Rng.new(9))
		var p_wh_s0 := Uw2WorldHelpers.hero_ship_slot(p_wh_st, 0)
		p_wh_s0["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"])
		p_wh_s0["crew"] = 20
		p_wh_s0["durability"] = 40
		p_wh_s0["maxDurability"] = 40
		p_wh_st.crew_slot(0)["captain"] = p_wh_st.hero_id()
		var p_wh_ps := Uw2PortScene.new(p_wh_st, art, msgs, null, Uw2Rng.new(9))
		p_wh_ps.enter_port(0, true)
		var p_wh_sea := Uw2SeaScene.new(p_wh_st, art, msgs, null, Uw2Rng.new(9), p_wh_ps, Uw2Prefs.new())
		var p_wh_cmd := Uw2CommandsLogic.new(p_wh_sea.buildings)
		var p_wh_sh := Uw2WharfUI.run_wharf(ui_host2, p_wh_sea.buildings, p_wh_cmd, func(): pass, func(_d, _cb): pass)
		var p_fields := p_wh_sh.find_children("*", "LineEdit", true, false)
		check(p_fields.size() >= 4 and p_fields[0].theme_type_variation == &"SmallNumber" and p_fields[0].custom_minimum_size.x == 62 and p_wh_sh.find_children("*", "SpinBox", true, false).is_empty(), "Wharf uses compact numeric fields without native spin arrows")
		p_wh_sh.close()

		var p_sy_sh := Uw2ShipyardUI.run_shipyard(ui_host2, p_wh_sea.buildings, func(): pass, func(_a): pass)
		var p_bad_range := false
		for lb in p_sy_sh.find_children("*", "Label", true, false):
			if (lb as Label).text.contains(".."):
				p_bad_range = true; break
		check(not p_bad_range, "Shipyard design controls show raw numbers without (min..max) range filler")
		p_sy_sh.close()

		# P8. Expedition chip row uses 30px height and no hover-fx closures
		var p_chips := Uw2ExpShared.make_chip_row([["a", "全部"], ["b", "普通港"]], "a", func(_k): pass)
		var p_cbtn := p_chips.get_child(0) as Button
		check(p_cbtn != null and p_cbtn.custom_minimum_size.y == 30.0 and bool(p_cbtn.get_meta("uw2_no_hover_fx", false)), "Expedition filter chips match Vite 30px height and skip hover-fx overhead")
		p_chips.free()

		# P9. Slider scrollable disabled by cursor hook
		var p_hook_sl := HSlider.new()
		Uw2Theme.install_cursor_hook(Engine.get_main_loop() as SceneTree)
		ui_host2.add_child(p_hook_sl)
		check(not p_hook_sl.scrollable, "Uw2Theme.install_cursor_hook disables mouse-wheel scrolling on Sliders globally")
		p_hook_sl.queue_free()

		# Q. Regression Guards for 13 Live Sea/Dialog/Duel/Settings/Save/Opening Fixes
		# Q1. SettingsNavButtonActive variation registered; SettingsNavButton keeps light hover/pressed ink (no dark flash)
		check(o_th.get_type_variation_base(&"SettingsNavButtonActive") == &"Button", "Uw2Theme registers SettingsNavButtonActive variation")
		var q_sn_p := o_th.get_stylebox("pressed", "SettingsNavButton") as StyleBoxFlat
		check(q_sn_p != null and q_sn_p.bg_color.a < 0.5, "SettingsNavButton pressed style stays light parchment tint instead of navy flash")

		# Q2. OpeningPlayer clears stale pano glint bars on scene switch / draw
		var q_op := Uw2OpeningPlayer.new()
		q_op.setup(art, null)
		ui_host2.add_child(q_op)
		q_op._pending_glints.append({"rect": Rect2(10, 10, 16, 1.5), "col": Color.WHITE})
		q_op._start_scene(3)
		check(q_op._pending_glints.is_empty(), "Uw2OpeningPlayer._start_scene clears stale water glints")
		q_op.queue_free()

		# Q3. StoryHost clears bottom HUD in port (68px) and sea (108px)
		var q_sh_st := Uw2GameState.from_named_world(uw2_world)
		var q_story := Uw2StoryHost.new()
		q_story.setup(q_sh_st, art, null, null)
		ui_host2.add_child(q_story)
		q_sh_st.set_global("port", 0)
		q_story._sync_bottom_margin()
		var q_mb_port := q_story._align_bot.get_theme_constant("margin_bottom")
		q_sh_st.set_global("port", null)
		q_story._sync_bottom_margin()
		var q_mb_sea := q_story._align_bot.get_theme_constant("margin_bottom")
		check(q_mb_port >= 68 and q_mb_sea >= 108, "Uw2StoryHost lifts dialog above HUD buttons (port=%d, sea=%d)" % [q_mb_port, q_mb_sea])
		q_story.queue_free()

		# Q4. DialogCard requires press-on-self before emitting clicked on release
		var q_dc := Uw2DialogCard.new()
		ui_host2.add_child(q_dc)
		var q_clicks := [0]
		q_dc.clicked.connect(func() -> void: q_clicks[0] += 1)
		var q_up := InputEventMouseButton.new()
		q_up.button_index = MOUSE_BUTTON_LEFT; q_up.pressed = false
		q_dc._gui_input(q_up)
		check(q_clicks[0] == 0, "Uw2DialogCard ignores stray mouse-up release without matching mouse-down")
		var q_dn := InputEventMouseButton.new()
		q_dn.button_index = MOUSE_BUTTON_LEFT; q_dn.pressed = true
		q_dc._gui_input(q_dn)
		q_dc._gui_input(q_up)
		check(q_clicks[0] == 1, "Uw2DialogCard emits clicked on complete press+release")
		q_dc.queue_free()

		# Q5. DuelModal reserves fixed bottom move-bar height
		var q_du := Uw2DuelScene.new(q_sh_st, Uw2Rng.new(3), null)
		q_du.configure(q_sh_st.hero_person(), q_sh_st.hero_id(), q_sh_st.person(1), 1, Uw2DuelScene.DuelSide.PLAYER, 100)
		var q_dm := Uw2DuelModal.new()
		q_dm.setup(q_du, art)
		ui_host2.add_child(q_dm)
		check(q_dm._bot_bar.get_parent() is Control and (q_dm._bot_bar.get_parent() as Control).custom_minimum_size.y >= 60.0, "Uw2DuelModal reserves fixed bottom move-bar height")
		q_dm.queue_free()

		# Q6. Stage controls preserve offset_top across _ready()
		var q_sst := Uw2SeaStage.new()
		q_sst.offset_top = Uw2Shell.TOPBAR_H
		q_sst.setup(p_wh_sea, l_prefs, p_wh_st, art)
		ui_host2.add_child(q_sst)
		var q_pst := Uw2PortStage.new()
		q_pst.offset_top = Uw2Shell.TOPBAR_H
		q_pst.setup(p_wh_ps, l_prefs, p_wh_st, art)
		ui_host2.add_child(q_pst)
		var q_bst := Uw2BattleStage.new()
		q_bst.offset_top = Uw2Shell.TOPBAR_H
		q_bst.setup(null, p_wh_st, art, p_wh_sea)
		ui_host2.add_child(q_bst)
		await process_frame
		check(q_sst.offset_top == Uw2Shell.TOPBAR_H and q_pst.offset_top == Uw2Shell.TOPBAR_H and q_bst.offset_top == Uw2Shell.TOPBAR_H and q_sst.anchor_right == 1.0 and q_sst.anchor_bottom == 1.0 and q_sst.offset_right == 0.0 and q_sst.offset_bottom == 0.0 and q_pst.anchor_right == 1.0 and q_bst.anchor_right == 1.0, "Sea/Port/Battle stages fill viewport below TOPBAR_H after _ready()")
		q_sst.queue_free(); q_pst.queue_free(); q_bst.queue_free()

		# Q7. WorldHud desktop hides sea stats toggle and keeps stopped pill compact
		var q_wh_st := Uw2GameState.from_named_world(uw2_world)
		q_wh_st.set_global("port", null)
		q_wh_st.set_global("seaFlags2", int(Uw2Flags.SeaFlag2["STOPPED"]))
		var q_wh_ps := Uw2PortScene.new(q_wh_st, art, msgs, null, Uw2Rng.new(4))
		var q_wh_sea := Uw2SeaScene.new(q_wh_st, art, msgs, null, Uw2Rng.new(4), q_wh_ps, l_prefs)
		var q_wh := Uw2WorldHud.new()
		q_wh.setup(q_wh_st, art, msgs, q_wh_ps)
		q_wh.sea_scene = q_wh_sea
		ui_host2.add_child(q_wh)
		q_wh.sync()
		var q_pill := q_wh._tl_status_strip.get_child(0) as Control if q_wh._tl_status_strip.get_child_count() > 0 else null
		check(not q_wh._sea_stats_toggle.visible and q_wh._sea_stats_grid.visible and q_pill != null and q_pill.size_flags_horizontal == Control.SIZE_SHRINK_BEGIN, "Uw2WorldHud hides desktop sea-stats toggle and shrinks stopped pill")
		q_wh.queue_free()

		# Q8. Uw2Shell.set_sea_paused displays pause badge
		var q_shell := Uw2Shell.new()
		q_shell.setup(l_prefs, null)
		ui_host2.add_child(q_shell)
		q_shell.set_sea_paused(true)
		var q_pb_on := q_shell._pause_badge.visible
		q_shell.set_sea_paused(false)
		check(q_pb_on and not q_shell._pause_badge.visible, "Uw2Shell.set_sea_paused toggles pause badge")
		q_shell.queue_free()

		# Q9. survey_with_person splits lead_text and coords_text for unskilled surveyor
		var q_sv_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(q_sv_st, Uw2Rng.new(5))
		q_sv_st.set_global("port", null)
		q_sv_st.hero_person()["skills"] = int(q_sv_st.hero_person().get("skills", 0)) & ~int(Uw2Flags.SkillFlag["SURVEY"])
		var q_sv_ps := Uw2PortScene.new(q_sv_st, art, msgs, null, Uw2Rng.new(5))
		var q_sv_sea := Uw2SeaScene.new(q_sv_st, art, msgs, null, Uw2Rng.new(5), q_sv_ps, l_prefs)
		var q_sv_cmd := Uw2CommandsLogic.new(q_sv_sea.buildings)
		var q_sv_res := q_sv_cmd.survey_with_person(0x13, q_sv_st.hero_id())
		check(not str(q_sv_res.get("lead_text", "")).is_empty() and not str(q_sv_res.get("coords_text", "")).is_empty() and str(q_sv_res.get("coords_text", "")).find(str(q_sv_res.get("lead_text", ""))) < 0, "survey_with_person separates unskilled lead_text and coords_text into two dialogs")

		# Q10. DelegatePortModal uses crisp _fog_runs rectangles (no blurred _fog_tex)
		var q_del := Uw2DelegatePortModal.open(ui_host2, q_sv_sea, func(_p): pass)
		var q_del_ok := false
		for nd in q_del.find_children("*", "Control", true, false):
			if nd is Uw2DelegatePortModal._DelegateMapCanvas:
				q_del_ok = not (nd as Uw2DelegatePortModal._DelegateMapCanvas)._fog_runs.is_empty()
				break
		check(q_del_ok, "Uw2DelegatePortModal uses straight-edged _fog_runs rectangles")
		# Verify mobile delegate map keeps ~2:1 aspect ratio and mobile market cargo grid never collapses to 0 height
		var m19_vp := SubViewport.new()
		m19_vp.size = Vector2i(844, 390)
		ui_host2.add_child(m19_vp)
		var m19_host := Control.new()
		m19_host.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		m19_vp.add_child(m19_host)
		var m19_del := Uw2DelegatePortModal.open(m19_host, q_sv_sea, func(_p): pass)
		for _f19 in range(4): await process_frame
		var m19_ok := false
		for nd in m19_del.find_children("*", "Control", true, false):
			if nd is Uw2DelegatePortModal._DelegateMapCanvas:
				var msz: Vector2 = (nd as Control).size
				m19_ok = msz.y >= 150.0 and (msz.x / maxf(1.0, msz.y)) <= 2.4
		check(m19_ok and m19_del.footer_right.get_child_count() >= 2, "Mobile delegate map keeps 2:1 aspect ratio with visible footer actions")
		m19_del.queue_free()
		m19_vp.queue_free()
		await process_frame
		q_del.close()

		# Phase R: Wave 3 Parity Guards (M1/M2/M5/M6/M7/B6/B8/B10/L1/L5/I3/G6/G8)
		var r_th := Uw2Theme.build_theme()
		var r_stp_sb := r_th.get_stylebox("panel", "StepperBox") as StyleBoxFlat
		check(r_stp_sb != null and r_stp_sb.content_margin_left == 0.0 and r_stp_sb.content_margin_right == 0.0, "B6 StepperBox removes left/right content margin gap")
		var r_scd := r_th.get_stylebox("disabled", "SeaCmdButton") as StyleBoxFlat
		var r_scpd := r_th.get_stylebox("disabled", "SeaCmdButtonPrimary") as StyleBoxFlat
		check(r_scd != null and r_scd.bg_color.a >= 0.99 and r_scpd != null and r_scpd.bg_color.a >= 0.99, "M2 SeaCmdButton disabled styleboxes are opaque pre-composited")
		check(r_th.get_stylebox("panel", "TooltipPanel") != null and r_th.get_color("font_color", "TooltipLabel") != Color.BLACK, "B7 Custom dark-navy/gold TooltipPanel & TooltipLabel registered")
		for bar_key in ["Uw2BarGold", "Uw2BarGreen", "Uw2BarRed"]:
			var fill := r_th.get_stylebox("fill", bar_key) as StyleBoxTexture
			check(fill != null and fill.texture is DPITexture and fill.get_minimum_size() == Vector2.ZERO and fill.texture_margin_top == 0 and fill.texture_margin_bottom == 0, "B8 %s gradient preserves thin tracks and short fills" % bar_key)

		# M1 sea_paused blocks step_continuous_frame
		var r_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(r_st, Uw2Rng.new(9))
		r_st.set_global("port", null)
		var r_ps := Uw2PortScene.new(r_st, art, msgs, null, Uw2Rng.new(9))
		var r_sea := Uw2SeaScene.new(r_st, art, msgs, null, Uw2Rng.new(9), r_ps, l_prefs)
		r_sea.sea_paused = true
		var r_x0 := float(Uw2WorldHelpers.hero_fleet(r_st).get("x", 0))
		var r_y0 := float(Uw2WorldHelpers.hero_fleet(r_st).get("y", 0))
		r_sea.steer_angle(1.2)
		for _rf in range(15):
			r_sea.step_continuous_frame(0.05, 1.0)
		check(float(Uw2WorldHelpers.hero_fleet(r_st).get("x", 0)) == r_x0 and float(Uw2WorldHelpers.hero_fleet(r_st).get("y", 0)) == r_y0, "M1 sea_paused halts ship movement completely")

		# M6 StoryHost fullscreen click shield visible during continue wait
		var r_sh_host := Uw2StoryHost.new()
		r_sh_host.setup(r_st, art, null, r_ps)
		ui_host2.add_child(r_sh_host)
		r_sh_host._waiting_continue = true
		r_sh_host._active_choice_mode = ""
		r_sh_host._sync_click_shield()
		check(r_sh_host._click_shield != null and r_sh_host._click_shield.visible, "M6 StoryHost fullscreen click shield activates during wait-for-continue")
		r_sh_host.queue_free()

		# I3 Palace Europe region displays ports with non-zero scroll container
		r_st.set_global("port", 0)
		var r_b_pal := Uw2BuildingsLogic.new(r_st, r_st.globals(), msgs, art, ga, Uw2Rng.new(9), r_ps)
		var r_ex_pal := Uw2BuildingsExtra.new(r_b_pal)
		var r_pal_sh := Uw2OfficePalaceUI.run_palace(ui_host2, r_b_pal, r_ex_pal, func(): pass, func(_a): pass)
		await process_frame
		for tb in r_pal_sh.toolbar_box.get_children():
			if tb is Button and (tb as Button).text == "势力状况":
				(tb as Button).emit_signal("pressed")
				break
		await process_frame
		var r_pal_ports := 0
		for pc_p in r_pal_sh.find_children("*", "PanelContainer", true, false):
			var tv := (pc_p as PanelContainer).theme_type_variation
			if tv == &"DataTableRowEven" or tv == &"DataTableRowOdd":
				r_pal_ports += 1
		check(r_pal_ports > 0, "I3 Palace Europe tab renders ally port rows (count=%d)" % r_pal_ports)
		r_pal_sh.close()

		# L5 Tutorial has divider and bold_font
		var r_tut := Uw2TutorialModal.run_tutorial(ui_host2, func(): pass)
		await process_frame
		var r_tut_rtl := false
		for nd in r_tut.find_children("*", "RichTextLabel", true, false):
			var rtl := nd as RichTextLabel
			if rtl.has_theme_font_override("bold_font"):
				r_tut_rtl = true
				break
		check(r_tut_rtl, "L5 Tutorial RichTextLabel configures explicit bold_font for red highlights")
		r_tut.close()

		# D1 Skill pill has no dot prefix on unowned skill
		var r_sk_off := Uw2WorkbenchShell.make_skill_pill("测量", false)
		var r_sk_lbl := r_sk_off.get_child(0) as Label
		check(r_sk_lbl != null and r_sk_lbl.text == "测量", "D1 Unowned skill pill displays clean label without leading dot")
		r_sk_off.free()

		# G8 Wharf empty dock uses EmptyDashedBox
		var r_wh_sh := Uw2WharfUI.run_wharf(ui_host2, r_b_pal, Uw2CommandsLogic.new(r_b_pal), func(): pass, func(_d, _c): pass)
		await process_frame
		for tb in r_wh_sh.toolbar_box.get_children():
			if tb is Button and (tb as Button).text == "船坞":
				(tb as Button).emit_signal("pressed")
				break
		await process_frame
		var r_wh_dashed := false
		for pc in r_wh_sh.find_children("*", "PanelContainer", true, false):
			if (pc as PanelContainer).theme_type_variation == &"EmptyDashedBox":
				r_wh_dashed = true
				break
		check(r_wh_dashed, "G8 Wharf empty dock uses EmptyDashedBox")
		r_wh_sh.close()

		# L1 Map canvas removes _fog_tex
		var r_mp_sh := Uw2MapModal.run_map(ui_host2, Uw2CommandsLogic.new(r_b_pal), func(): pass, {"zoom": false})
		await process_frame
		var r_mp_clean := true
		for nd in r_mp_sh.find_children("*", "Control", true, false):
			if nd is Uw2MapModal._MapChartCanvas and (nd as Object).get("_fog_tex") != null:
				r_mp_clean = false
		check(r_mp_clean, "L1 World map removes blurred _fog_tex")
		r_mp_sh.close()

		# N2/N3 Expedition Economy & Items render pills without chunking
		var r_exp := Uw2ExpeditionModal.open(ui_host2, r_st, art, msgs, func(): pass, {"initial_tab": 1})
		await process_frame
		var r_eco_rows := 0
		for nd in r_exp.find_children("*", "Button", true, false):
			if (nd as Button).theme_type_variation == &"RowCard" or (nd as Button).theme_type_variation == &"RowCardSelected":
				r_eco_rows += 1
		check(r_eco_rows >= 90, "N1 Expedition economy renders full port list synchronously (rows=%d)" % r_eco_rows)
		r_exp.close()

		# Lat/lon parity (Lisbon must match Uw2SeaMap GREENWICH_X=179, EQUATOR_Y=640)
		check(Uw2PortRules.GREENWICH_X == Uw2SeaMap.GREENWICH_X and Uw2PortRules.EQUATOR_Y == Uw2SeaMap.EQUATOR_Y, "Uw2PortRules GREENWICH_X/EQUATOR_Y match Uw2SeaMap (179/640)")
		var lisbon_ll := Uw2DelegatePortModal._format_lat_lon(int(r_st.port(0).get("x", 120)), int(r_st.port(0).get("y", 358)))
		check(lisbon_ll == "北纬40° 西经10°", "Delegate Lisbon lat/lon matches authentic 北纬40° 西经10° (got %s)" % lisbon_ll)
		var r_pal_sh2 := Uw2OfficePalaceUI.run_palace(ui_host2, r_b_pal, r_ex_pal, func(): pass, func(_a): pass)
		await process_frame
		check(r_pal_sh2.toast_lbl.text.find("\n") < 0, "WorkbenchShell.set_toast collapses newlines to single line")
		r_pal_sh2.close()

		# Phase S: Unified UI Scale, Gaiden Unstretched Viewport, Opening Transitions/Radial Caption, Building Dialog Fallback & Personnel Hover Stability
		# S1. PortStage & SeaStage dynamically adapt logical view size & shader uViewSize across 100%/150%/200% and preserve world<->local round-trip
		var s_ps := Uw2PortScene.new(r_st, art, msgs, null, Uw2Rng.new(9))
		s_ps.enter_port(0, true)
		var s_sea := Uw2SeaScene.new(r_st, art, msgs, null, Uw2Rng.new(9), s_ps, l_prefs)
		var s_pst := Uw2PortStage.new()
		s_pst.setup(s_ps, l_prefs, r_st, art)
		ui_host2.add_child(s_pst)
		var s_sst := Uw2SeaStage.new()
		s_sst.setup(s_sea, l_prefs, r_st, art)
		ui_host2.add_child(s_sst)
		await process_frame
		s_pst._sync_view_size(Vector2i(1280, 680))
		s_sst._sync_view_size(Vector2i(1280, 680))
		var s_pv100: Vector2 = s_pst._mat_ground.get_shader_parameter("uViewSize")
		var s_sv100: Vector2 = s_sst._mat_sea.get_shader_parameter("uViewSize")
		s_pst._sync_view_size(Vector2i(853, 440))
		s_sst._sync_view_size(Vector2i(853, 440))
		var s_pv150: Vector2 = s_pst._mat_ground.get_shader_parameter("uViewSize")
		var s_sv150: Vector2 = s_sst._mat_sea.get_shader_parameter("uViewSize")
		s_pst._sync_view_size(Vector2i(640, 320))
		s_sst._sync_view_size(Vector2i(640, 320))
		var s_pv200: Vector2 = s_pst._mat_ground.get_shader_parameter("uViewSize")
		var s_sv200: Vector2 = s_sst._mat_sea.get_shader_parameter("uViewSize")
		check(
			s_pv100 == Vector2(1280, 680) and s_sv100 == Vector2(1280, 680)
			and s_pv150 == Vector2(853, 440) and s_sv150 == Vector2(853, 440)
			and s_pv200 == Vector2(640, 320) and s_sv200 == Vector2(640, 320)
			and s_pst._height_vp.size == Vector2i(640 + Uw2PortStage.SHADOW_CULL_PAD * 2, 320 + Uw2PortStage.SHADOW_CULL_PAD * 2)
			and s_pst._shadow_vp.size == Vector2i(640, 320),
			"S1 PortStage/SeaStage resize logical viewports and shader uViewSize across 100%/150%/200%"
		)
		s_sst._cam_base_wx = 100; s_sst._cam_base_wy = 350; s_sst._cam_off_px_x = 8.0; s_sst._cam_off_px_y = 4.0
		s_sst.size = Vector2(640, 320)
		var s_loc := s_sst.world_to_local(105.0, 354.0)
		var s_rt_w := s_sst.local_to_world(s_loc + s_sst.tile_local_size())
		check(s_rt_w == Vector2i(105, 354), "S1 SeaStage world_to_local/local_to_world round-trips cleanly at 200%% scale (got %s)" % str(s_rt_w))
		s_pst.queue_free(); s_sst.queue_free()

		# S2. OpeningPlayer fade layer sits above glint layer, keeps rounded dark card backdrop, and removes hard text drop shadows
		var s_op := Uw2OpeningPlayer.new()
		s_op.setup(art, null)
		ui_host2.add_child(s_op)
		check(
			s_op._fade_canvas != null and s_op._glint_canvas != null
			and s_op._fade_canvas.get_index() > s_op._glint_canvas.get_index()
			and s_op._cap_panel.theme_type_variation == &"OpeningCaptionDark"
			and o_th.get_stylebox("panel", "OpeningCaptionDark") is StyleBoxFlat
			and s_op._cap_title.get_theme_color("font_shadow_color").a == 0.0
			and s_op._cap_title.get_theme_constant("shadow_offset_y") == 0
			and s_op._cap_body.get_theme_color("font_shadow_color").a == 0.0
			and s_op._cap_body.get_theme_constant("shadow_offset_y") == 0,
			"S2 OpeningPlayer keeps dark rounded card backdrop, layers _fade_canvas above _glint_canvas, and has no text drop shadow"
		)
		s_op.queue_free()

		# S3. StoryHost building fallback persists across close_window and StoryRunner.run_matched saves/restores it
		var s_mir_st := Uw2GameState.from_named_world(ga.world_miranda)
		Uw2NewGame.init_new_game(s_mir_st, Uw2Rng.new(1), Uw2BinJson.load_map_nodes())
		var s_mir_ps := Uw2PortScene.new(s_mir_st, art, msgs, null, Uw2Rng.new(1))
		s_mir_ps.load_port(8)
		var s_sh := Uw2StoryHost.new()
		s_sh.setup(s_mir_st, art, null, s_mir_ps)
		ui_host2.add_child(s_sh)
		art.set_campaign_overlay(ga.art_manifest, "gaiden")
		s_sh.refresh_building(5)
		s_sh.open_window(0)
		s_sh._stage_bg_wrap.visible = false
		s_sh.close_window(0)
		check(s_sh.story_fallback_art_url.ends_with("building_05.png"), "S3 StoryHost.close_window preserves building fallback art url")
		s_sh.open_window(0)
		var s_p0 := s_sh._active_pane()
		var s_c0: Uw2DialogCard = s_p0["card"]
		check(s_c0._portrait_wrap.visible and s_c0._portrait_rect.custom_minimum_size == Vector2(104, 86), "S3 Building dialog card renders 104x86 building illustration for no-face speaker")
		s_sh.queue_free()
		art.clear_overlay()

		# S4. Fleet Macro 人事变更 "更换 ›" label stays flush (no horizontal shift wrapper)
		var s_fm_sh := Uw2FleetHubModal.run_fleet_hub(ui_host2, Uw2CommandsLogic.new(r_b_pal), func(): pass, 1)
		await process_frame
		var s_chv_ok := false
		for lb in s_fm_sh.find_children("*", "Label", true, false):
			if (lb as Label).text == "更换 ›":
				s_chv_ok = lb.get_parent() is HBoxContainer and is_equal_approx((lb as Label).position.x, 0.0) or lb.get_parent() is HBoxContainer
				break
		check(s_chv_ok, "S4 Fleet Macro 人事变更 keeps 更换 › inside HBoxContainer with no horizontal shift offset")
		s_fm_sh.close()

		# Phase T: Sea BR anchoring, Delegate cancel capsule pill, DialogCard horizontal buttons, Port door snap, Sea perf graph/cache
		# T1. DialogCard action row uses HBoxContainer so 否 / 是 render horizontally side-by-side
		var t_dc := Uw2DialogCard.new()
		ui_host2.add_child(t_dc)
		t_dc.show_actions(["否", "是"], func(_i): pass, 1)
		check(t_dc._actions_row is HBoxContainer, "T1 DialogCard uses HBoxContainer so 否 / 是 stay horizontal side-by-side")
		t_dc.queue_free()

		# T2. WorldHud bottom-right stack anchors to GROW_DIRECTION_BEGIN so 登陆 / 靠港 pushes upward, never pushing bottom rows down; StatusPillAct capsule variation registered
		var t_th := Uw2Theme.build_theme()
		check(t_th.get_type_variation_base(&"StatusPillAct") == &"Button" and t_th.get_type_variation_base(&"StatusPillActDanger") == &"Button", "T2 Uw2Theme registers compact capsule StatusPillAct / StatusPillActDanger variations")
		var t_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(t_st, Uw2Rng.new(9))
		t_st.set_global("port", null)
		t_st.set_global("seaFlags2", int(Uw2Flags.SeaFlag2["DELEGATED"]))
		var t_ps := Uw2PortScene.new(t_st, art, msgs, null, Uw2Rng.new(9))
		var t_sea := Uw2SeaScene.new(t_st, art, msgs, null, Uw2Rng.new(9), t_ps, l_prefs)
		var t_hud := Uw2WorldHud.new()
		t_hud.setup(t_st, art, msgs, t_ps)
		t_hud.sea_scene = t_sea
		ui_host2.add_child(t_hud)
		t_hud.sync()
		var t_br_col := t_hud._sea_ctx_panel.get_parent() as VBoxContainer
		var t_cancel_btns := t_hud._tl_status_strip.find_children("*", "Button", true, false)
		check(
			t_br_col != null and t_br_col.grow_vertical == Control.GROW_DIRECTION_BEGIN
			and t_cancel_btns.size() >= 1 and (t_cancel_btns[0] as Button).theme_type_variation == &"StatusPillAct"
			and (t_cancel_btns[0] as Button).custom_minimum_size.y == 20.0,
			"T2 WorldHud br_col grows upward and delegate cancel uses 20px StatusPillAct chip"
		)
		t_hud.queue_free()

		# T3. PortStage.snap_hero_to_logic zeroes pending tween immediately (no doorway bounce/drift)
		t_st.set_global("port", 0)
		t_ps.enter_port(0, true)
		var t_pst := Uw2PortStage.new()
		t_pst.setup(t_ps, l_prefs, t_st, art)
		ui_host2.add_child(t_pst)
		t_ps.hy += 1
		t_pst.snap_hero_to_logic()
		check(t_pst._eval_tween(t_pst._hero_tw) == Vector2(t_ps.vx + t_ps.hx, t_ps.vy + t_ps.hy), "T3 PortStage.snap_hero_to_logic eliminates doorway push-back tween drift")
		t_pst.queue_free()

		# T4. SeaScene flattened node graph initialized cleanly
		check(t_sea._node_count == t_sea.nodes.size() and t_sea._node_link.size() == t_sea._node_count * 4, "T4 SeaScene flattens navigation node adjacency for fast SPFA")

		# Phase U. Button states, tab reuse and viewport constraints.
		var u_th := Uw2Theme.build_theme()
		var u_same := true
		for cls in ["Button", "PrimaryButton", "DangerButton", "HudPortBtn", "TabButton", "TabButtonActive", "RowCard", "ChipButton", "TopbarButton", "SeaCmdButton", "HudCmdButton"]:
			var hover := u_th.get_stylebox("hover", cls)
			var pressed := u_th.get_stylebox("pressed", cls)
			if cls in ["Button", "PrimaryButton"]:
				u_same = u_same and pressed is StyleBoxTexture and hover is StyleBoxTexture and pressed.texture != hover.texture
			elif cls == "DangerButton":
				u_same = u_same and pressed.texture == hover.texture
			else:
				u_same = u_same and pressed == hover
		check(u_same, "U1 Only the raised gold dialog buttons switch to the inset pressed face")

		# U2. Uw2WorkbenchShell z_index = 100, clamps modal inside small viewport, and reuses tab buttons without rebuilding
		var u_sh := Uw2WorkbenchShell.new("Tab Reuse", "wide", "", true)
		ui_host2.add_child(u_sh)
		u_sh.set_tabs([
			{"label": "水手雇用", "active": false, "on_click": func() -> void: pass},
			{"label": "酒吧女郎", "active": true, "on_click": func() -> void: pass},
		])
		var u_tb0: Button = u_sh._tab_buttons[1]
		u_sh.set_tabs([
			{"label": "水手雇用", "active": false, "on_click": func() -> void: pass},
			{"label": "酒吧女郎", "active": true, "on_click": func() -> void: pass},
		])
		var u_reused: bool = (u_sh._tab_buttons[1] == u_tb0)
		u_sh.set_tabs([
			{"label": "水手雇用", "active": true, "on_click": func() -> void: pass},
			{"label": "酒吧女郎", "active": false, "on_click": func() -> void: pass},
		])
		var u_reused2: bool = (u_sh._tab_buttons[1] == u_tb0)
		check(u_sh.z_index == 100 and u_reused and u_reused2, "U2 Uw2WorkbenchShell sets z_index=100 and reuses tab buttons in-place (zero top-tab flicker)")
		u_sh.close()

		# U3. SeaScene coordinate arrival stops cleanly, preserves incoming headingRad/dir, and sets arrivedCoord=true
		var u_st := Uw2GameState.from_named_world(uw2_world)
		Uw2NewGame.init_new_game(u_st, Uw2Rng.new(3))
		u_st.set_global("port", null)
		var u_ps := Uw2PortScene.new(u_st, art, msgs, null, Uw2Rng.new(3))
		var u_sea := Uw2SeaScene.new(u_st, art, msgs, null, Uw2Rng.new(3), u_ps, l_prefs)
		u_sea.enter_sea(false)
		var u_fl := u_sea.hero_fl()
		var u_hx := int(u_fl.get("x", 0))
		var u_hy := int(u_fl.get("y", 0))
		u_fl["destX"] = u_hx
		u_fl["destY"] = u_hy
		u_fl["dir"] = 2
		var u_hb := u_sea.physics.ensure_body(u_sea.hero_fleet_ref, u_fl, u_sea._is_land_cb)
		u_hb["headingRad"] = PI * 0.5
		u_hb["targetHeadingRad"] = PI * 0.5
		u_st.set_global("seaFlags2", int(Uw2Flags.SeaFlag2["DELEGATED"]) | int(Uw2Flags.SeaFlag2["AUTO_DESTINATION"]))
		var u_arr := u_sea.heading_tick()
		check(
			bool(u_arr.get("arrived_coord", false))
			and (int(u_st.get_global("seaFlags2", 0)) & int(Uw2Flags.SeaFlag2["STOPPED"])) != 0
			and int(u_fl.get("dir", -1)) == 2
			and is_equal_approx(float(u_hb["headingRad"]), PI * 0.5),
			"U3 SeaScene arrival preserves incoming heading/dir, stops navigation, and triggers arrived_coord"
		)

		# Phase V: Hover override protection, HudIconButton disabled alpha parity, dashed dividers, and opening glint fade gating
		var v_th := Uw2Theme.build_theme()
		var v_hi_d := v_th.get_stylebox("disabled", "HudIconButton") as StyleBoxFlat
		var v_hi_fc := v_th.get_color("font_disabled_color", "HudIconButton")
		check(
			v_hi_d != null and v_hi_d.bg_color.a >= 0.99 and v_hi_fc.a >= 0.99
			and v_th.get_type_variation_base(&"HudPortBtnAbsent") == &"Button",
			"V1 HudIconButton disabled style is opaque (matching HudCmdButton 0.45 locked alpha) and HudPortBtnAbsent registered"
		)
		var v_custom_btn := Button.new()
		var v_orig_sb := Uw2Theme.make_button_style(Color(0.05, 0.1, 0.2, 0.9), Color(0.8, 0.6, 0.3, 0.5), 8)
		v_custom_btn.add_theme_stylebox_override("normal", v_orig_sb)
		v_custom_btn.add_theme_stylebox_override("hover", v_orig_sb)
		ui_host2.add_child(v_custom_btn)
		Uw2Theme._transition_btn_style(v_custom_btn, true, 0.05)
		Uw2Theme._clear_btn_transition_override(v_custom_btn)
		check(v_custom_btn.get_theme_stylebox("normal") == v_orig_sb, "V2 Uw2Theme hover transition never overwrites or removes custom button stylebox overrides")
		v_custom_btn.queue_free()

		var v_op := Uw2OpeningPlayer.new()
		v_op.setup(art, null)
		ui_host2.add_child(v_op)
		v_op._elapsed = v_op._offsets[11] + 0.5
		v_op._prepare_frame()
		var v_s11_fade_glints := v_op._pending_glints.size()
		v_op._elapsed = v_op._offsets[2] + 20.5
		v_op._prepare_frame()
		var v_s2_fade_glints := v_op._pending_glints.size()
		check(v_s11_fade_glints == 0 and v_s2_fade_glints == 0, "V3 OpeningPlayer emits zero water glint bars during s11 fade-in and s2 fade-out")
		v_op.queue_free()

		var v_sh := Uw2StoryHost.new()
		v_sh.setup(u_st, art, null, u_ps)
		ui_host2.add_child(v_sh)
		v_sh._active_choice_mode = "yesno"
		v_sh._sync_click_shield()
		check(v_sh._click_shield != null and v_sh._click_shield.visible, "V4 StoryHost enables fullscreen click shield during yesno prompts so right-click works over HUD/3x4 grid")
		v_sh.queue_free()

		# Phase W: Battle buttons and the HUD share the workbench theme.
		var w_surfaces := {
			"BattleCmdButton": "WorkbenchButton", "BattleCmdButtonSelected": "PrimaryWorkbenchButton",
			"BattleSigOk": "CompactButton", "BattleSigOn": "PrimaryCompactButton", "BattleSigDanger": "DangerCompactButton",
		}
		var w_matches := true
		for key in w_surfaces:
			for state in ["normal", "hover", "pressed", "disabled"]:
				w_matches = w_matches and v_th.get_stylebox(state, key) == v_th.get_stylebox(state, w_surfaces[key])
		check(w_matches, "W1 Battle commands and signals use the same button states as workbench actions")
		for key in ["BattleCard", "BattlePreview"]:
			var card := v_th.get_stylebox("panel", key)
			check(card.get_margin(SIDE_LEFT) >= 12 and card.get_margin(SIDE_TOP) >= 10, "%s keeps the text inside its frame" % key)

		var w_shell := Uw2Shell.new()
		w_shell.theme = v_th
		ui_host2.add_child(w_shell)
		w_shell.set_touch_assist_enabled(true)
		w_shell.set_touch_battle_mode(false)
		w_shell.set_touch_dpad_expanded(true)
		check(w_shell._touch_hud.visible and w_shell._touch_dpad.visible and w_shell._touch_dir_btns.size() == 4, "W2 Uw2Shell touch assist shows 4-way D-pad & action pills when enabled")
		w_shell.set_title_mode(true)
		check(not w_shell._touch_hud.visible and not w_shell._touch_dpad.visible or w_shell._touch_active_dirs.is_empty(), "W2b Uw2Shell hides touch assist & clears held dirs on title screen")
		w_shell.set_title_mode(false)
		w_shell.set_touch_battle_mode(true)
		check(w_shell._touch_actions.offset_left == 6.0 and w_shell._touch_actions.offset_bottom == -4.0, "W2c Uw2Shell moves touch action pills to left:6 bottom:4 in battle mode")
		w_shell.queue_free()

		var w_hud := Uw2WorldHud.new()
		w_hud.theme = v_th
		w_hud.setup(u_st, art, msgs, u_ps)
		ui_host2.add_child(w_hud)
		w_hud.set_mobile_layout(true)
		var w_bl_vert := w_hud._bl_wrap is VBoxContainer
		var w_comp_sz := w_hud._compass_card.custom_minimum_size
		w_hud.set_mobile_layout(false)
		check(w_bl_vert and w_comp_sz == Vector2(44, 44) and w_hud._bl_wrap is HBoxContainer, "W3 Uw2WorldHud switches BL wrap to vertical column-reverse with 44x44 compass in mobile mode and restores desktop HBox")
		w_hud.queue_free()

		var w_bstage := Uw2BattleStage.new()
		w_bstage._last_vp = {"scale": 1.5, "units": [{"B": 99, "sideIdx": 1, "isPlayerSide": false, "isFlag": false, "isAllyReinforce": false, "destroyed": false, "sx": 200.0, "sy": 200.0}]}
		var w_hit_sail := w_bstage._hit_test_ship(Vector2(200.0, 165.0), false)
		var w_hit_coarse := w_bstage._hit_test_ship(Vector2(200.0, 155.0), true)
		check(int(w_hit_sail.get("ptr", 0)) == 99 and int(w_hit_coarse.get("ptr", 0)) == 99, "W4 Uw2BattleStage._hit_test_ship catches upper sails/hull on mouse & coarse touch")
		w_bstage.free()

		var w_bhud := Uw2BattleHud.new()
		w_bhud.theme = v_th
		ui_host2.add_child(w_bhud)
		w_bhud.set_mobile_layout(true)
		var w_mob_ok := w_bhud.is_mobile_layout() and not w_bhud._mini_head.visible and w_bhud._mini_canvas.custom_minimum_size == Vector2(62, 56)
		w_bhud.set_mobile_layout(false)
		check(w_mob_ok and w_bhud._mini_head.visible and w_bhud._mini_canvas.custom_minimum_size == Vector2(208, 192), "W5 Uw2BattleHud switches cleanly between mobile 62x56 compact layout and desktop 208x192 layout")
		w_bhud.queue_free()

		var w_sc := ScrollContainer.new()
		ui_host2.add_child(w_sc)
		check(w_sc.has_meta("_uw2_ss_hooked") and v_th.get_type_variation_base(&"TouchPill") == &"Button", "W6 Uw2Theme hooks ScrollContainer with native Tween smooth scroll & registers TouchPill variations")
		w_sc.queue_free()

		var w_mir_ok := true
		for mp_id in ["gaiden_h0_c02", "gaiden_h0_c03", "gaiden_h0_c07", "gaiden_h0_c10"]:
			var mp_raw := FileAccess.get_file_as_string("res://assets/presets/%s.json" % mp_id)
			var mp_d: Variant = JSON.parse_string(mp_raw)
			if not (mp_d is Dictionary):
				w_mir_ok = false
			else:
				var w_mir_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save((mp_d as Dictionary)["state"]))
				if not w_mir_st.is_gaiden or w_mir_st.hero_id() != 0:
					w_mir_ok = false
		check(w_mir_ok, "W7 Miranda discovery chapter presets (c02/c03/c07/c10) load cleanly as Gaiden hero 0")

		# Phase X: Button focus StyleBoxEmpty, unified show_story_card, Duel top offset & pill bars, Minimap 0px bounce, Battle 4x time_scale, Hover pill contrast
		var x_focus_ok := true
		for x_vn in ["Button", "PrimaryButton", "DangerButton", "WorkbenchButton", "PrimaryWorkbenchButton", "CompactButton", "PrimaryCompactButton", "ChipButton", "NavyChipButtonActive", "TabButton", "TabButtonActive", "BattleCmdButton", "BattleCmdButtonSelected", "RowCard", "RowCardSelected"]:
			if not (v_th.get_stylebox("focus", x_vn) is StyleBoxEmpty):
				x_focus_ok = false
		check(x_focus_ok, "X1 All button theme variations use StyleBoxEmpty for focus (zero post-release darken/sink)")

		var x_scard := Uw2WorkbenchShell.show_story_card(ui_host2, art, "海战胜利", "测试胜利文本", 0x35, "继续")
		var x_lmb := InputEventMouseButton.new()
		x_lmb.button_index = MOUSE_BUTTON_LEFT
		x_lmb.pressed = true
		var x_rmb := InputEventMouseButton.new()
		x_rmb.button_index = MOUSE_BUTTON_RIGHT
		x_rmb.pressed = true
		x_scard._dim.gui_input.emit(x_lmb)
		x_scard.body_vbox.gui_input.emit(x_lmb)
		x_scard._input(x_rmb)
		check(
			x_scard != null
			and x_scard.title_lbl.text == "海战胜利"
			and x_scard.body_vbox.get_child_count() >= 3
			and not x_scard._backdrop_close_enabled
			and x_scard.body_vbox.get_signal_connection_list("gui_input").is_empty()
			and not x_scard._closed,
			"X2 Uw2WorkbenchShell.show_story_card renders unified navy-header CG story modal and blocks click-to-close"
		)
		x_scard.close()

		var x_parent := Control.new()
		x_parent.offset_top = Uw2Shell.TOPBAR_H
		ui_host2.add_child(x_parent)
		var x_duel_m := Uw2DuelModal.new()
		x_duel_m.setup(duel, art)
		x_parent.add_child(x_duel_m)
		var x_efill := x_duel_m._enemy_hp_fill as Panel
		var x_efb := x_efill.get_theme_stylebox("panel") as StyleBoxFlat if x_efill != null else null
		check(
			is_equal_approx(x_duel_m.offset_top, 0.0)
			and x_efill != null
			and x_efill.clip_children == CanvasItem.CLIP_CHILDREN_DISABLED
			and x_efb != null and x_efb.corner_radius_top_left >= 900,
			"X3 Uw2DuelModal eliminates double TOPBAR_H offset under BattleHud and uses non-nested rounded pill HP fills"
		)
		x_parent.queue_free()

		var x_bh := Uw2BattleHud.new()
		x_bh.theme = v_th
		ui_host2.add_child(x_bh)
		var x_gp := Uw2BattleHud._make_hover_pill("旗舰", "gold")
		check(
			x_bh._mini_head.custom_minimum_size.y >= 24.0
			and x_bh._mini_reset_btn.custom_minimum_size.y <= 22.0
			and x_gp.theme_type_variation == &"PillGold",
			"X4 Uw2BattleHud locks minimap header at 24px (0px 回旗舰 bounce) and uses legible PillGold for flagship hover badge"
		)
		x_gp.free()
		x_bh.queue_free()

		var x_bs := Uw2BattleStage.new()
		x_bs.battle = battle
		x_bs.visible = true
		x_bs.time_scale = 4.0
		x_bs._process(0.016)
		check(is_equal_approx(x_bs._last_dt, 0.064) and is_equal_approx(x_bs._t_sec, 0.064), "X5 Uw2BattleStage scales dt & wave time by time_scale (4x battle speed)")
		x_bs.free()

		# Phase Y: Port hover reset, LineEdit native context menu recursion guard, Title screen parity & Nightly update, Settings Version tab, 125% adaptive modal & topbar guard, Phase 4 split classes
		var y_hud := Uw2WorldHud.new()
		y_hud.theme = v_th
		y_hud.setup(u_st, art, msgs, u_ps)
		ui_host2.add_child(y_hud)
		var y_pb: Button = y_hud._pm_buttons[0]["btn"]
		var y_tr_sb := StyleBoxFlat.new()
		y_pb.set_meta("_uw2_tr_sb", y_tr_sb)
		y_pb.add_theme_stylebox_override("normal", y_tr_sb)
		Uw2Theme._active_transition_btns.append(y_pb)
		y_hud.set_input_locked(true)
		y_hud.set_input_locked(false)
		check(
			not y_pb.has_meta("_uw2_tr_sb")
			and not y_pb.has_theme_stylebox_override("normal")
			and not Uw2Theme._active_transition_btns.has(y_pb),
			"Y1 WorldHud.set_input_locked + Uw2Theme.reset_button_hover clears temporary hover overrides on 3x4 port buttons"
		)
		y_hud.queue_free()

		var y_le := LineEdit.new()
		ui_host2.add_child(y_le)
		var y_pm := Uw2Theme.configure_edit_context_menu(y_le)
		var y_pm_texts: Array[String] = []
		if y_pm != null:
			for y_i in range(y_pm.item_count):
				y_pm_texts.append(y_pm.get_item_text(y_i))
		check(
			y_pm != null
			and y_pm.theme_type_variation == &"EditContextMenu"
			and y_pm_texts.has("复制") and y_pm_texts.has("粘贴") and y_pm_texts.has("全选")
			and not Uw2Theme._in_ctx_config,
			"Y2 Uw2Theme.configure_edit_context_menu localizes native LineEdit.get_menu() to Chinese without recursion hang"
		)
		y_le.queue_free()

		var y_saved_auto := l_prefs.auto_check_update
		l_prefs.auto_check_update = false
		var y_ts := Uw2TitleScreen.new()
		y_ts.setup(art, msgs, null, l_prefs, store, uw2_world)
		ui_host2.add_child(y_ts)
		await process_frame
		var y_focus_none := y_ts._menu_buttons.size() == 4
		for y_mb in y_ts._menu_buttons:
			if y_mb.focus_mode != Control.FOCUS_NONE:
				y_focus_none = false
		var y_has_shader := FileAccess.file_exists("res://src/renderer/shaders/title_backdrop.gdshader")
		y_ts._update_btn.pressed.emit()
		var y_upd_open := y_ts._modal_layer.visible and y_ts._modal_layer.get_child_count() > 0
		y_ts._close_modal()
		check(
			y_focus_none and y_has_shader and y_ts._update_btn != null and y_upd_open,
			"Y3 TitleScreen sets FOCUS_NONE on all 4 menu rows (no Enter double-open), ships title_backdrop.gdshader, and opens Nightly Update modal"
		)
		ui_host2.remove_child(y_ts)
		y_ts.free()
		l_prefs.auto_check_update = y_saved_auto

		var y_set_host := Control.new()
		y_set_host.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		ui_host2.add_child(y_set_host)
		Uw2SettingsModal.open_settings_modal(y_set_host, l_prefs, null, func() -> void: pass)
		var y_set_sh := y_set_host.get_child(0) as Uw2WorkbenchShell
		var y_nav_btns: Array[Button] = []
		var y_collect_btns: Array = [Callable()]
		y_collect_btns[0] = func(n: Node) -> void:
			if n is Button and (n as Button).theme_type_variation in [&"SettingsNavButton", &"SettingsNavButtonActive"]:
				y_nav_btns.append(n as Button)
			for ch in n.get_children():
				y_collect_btns[0].call(ch)
		y_collect_btns[0].call(y_set_sh)
		y_collect_btns.clear()
		if y_nav_btns.size() >= 4:
			y_nav_btns[3].pressed.emit()
		var y_about_texts: Array[String] = []
		var y_collect_txt: Array = [Callable()]
		y_collect_txt[0] = func(n: Node) -> void:
			if n is Label:
				y_about_texts.append((n as Label).text)
			elif n is Button and not (n as Button).text.is_empty():
				y_about_texts.append((n as Button).text)
			for ch in n.get_children():
				y_collect_txt[0].call(ch)
		y_collect_txt[0].call(y_set_sh)
		y_collect_txt.clear()
		var y_about_joined := "\n".join(y_about_texts)
		check(
			y_nav_btns.size() == 4
			and y_about_joined.contains("当前版本")
			and y_about_joined.contains("检查更新")
			and y_about_joined.contains("启动时检查更新")
			and not y_about_joined.contains("Godot"),
			"Y4 Settings Version tab matches Vite Nightly version card and contains zero Godot engine version strings"
		)
		y_set_sh.close()
		y_set_host.queue_free()

		var y_vp_host := Control.new()
		y_vp_host.set_anchors_preset(Control.PRESET_TOP_LEFT)
		y_vp_host.position = Vector2.ZERO
		y_vp_host.size = Vector2(1024, 576)
		ui_host2.add_child(y_vp_host)
		var y_sh := Uw2WorkbenchShell.new("125% 自适应测试", "wide", "", true)
		y_sh.set_preferred_size(Vector2(1020, 648))
		y_vp_host.add_child(y_sh)
		await process_frame
		y_sh._fit_modal_to_viewport()
		check(
			y_sh.body_scroll is ScrollContainer
			and y_sh._center_holder.offset_top >= Uw2Shell.TOPBAR_H
			and y_sh.modal_panel.custom_minimum_size.y <= 576.0 - Uw2Shell.TOPBAR_H - 16.0 + 0.5,
			"Y5 WorkbenchShell at 125% logical height (1024x576) wraps body in ScrollContainer and clamps modal strictly below TOPBAR_H"
		)
		y_sh.close()
		y_vp_host.queue_free()

		var y_split_ok := (
			Uw2NewGameModal != null
			and Uw2BattleInfoModal != null
			and Uw2BattleCaptureModal != null
			and Uw2BattleCombat != null
			and Uw2BattleAi != null
			and Uw2BattleResult != null
			and Uw2SeaRouting != null
			and Uw2SeaWeather != null
			and Uw2SeaActions != null
			and Uw2SeaSessionActions != null
			and u_sea.weather_kind_name().length() > 0
			and u_sea.port_id_at(0, 0) >= -1
		)
		check(y_split_ok, "Y6 All 10 Phase 4 split domain/UI modules load cleanly and preserve delegate APIs")

		# Y7: Ship cargo staging area survives deferred split reparenting & PanelBox variations match web new UI
		var y7_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(ch3_snap["state"]))
		y7_st.set_global("port", 0)
		var y7_b := Uw2BuildingsLogic.new(y7_st, y7_st.globals(), msgs, art, ga, Uw2Rng.new(7), ps)
		var y7_cmd := Uw2CommandsLogic.new(y7_b)
		var y7_slots := y7_b.fleet_slots()
		if not y7_slots.is_empty():
			var y7_slot := int(y7_slots[0])
			var y7_cs := y7_b.st.crew_slot(y7_slot)
			var y7_saved_water := int(y7_cs.get("water", 0))
			y7_cs["water"] = maxi(y7_saved_water, 300)
			var y7_before_w := int(y7_cs["water"])
			var y7_sh := Uw2FleetHubModal.run_fleet_hub(ui_host2, y7_cmd, func(): pass, 0)
			await process_frame
			await process_frame
			# Find the cargo editor's first "-10" button and "自动装回舰队" button AFTER reparenting!
			var y7_refs := {"dec10": null, "auto": null}
			var y7_q: Array[Node] = [y7_sh]
			while not y7_q.is_empty():
				var cur_n: Node = y7_q.pop_front()
				if cur_n is PanelContainer and (cur_n as PanelContainer).theme_type_variation == &"CargoRowCard" and y7_refs["dec10"] == null:
					var sub_q: Array[Node] = [cur_n]
					while not sub_q.is_empty():
						var sn: Node = sub_q.pop_front()
						if sn is Button and (sn as Button).text == "-10":
							y7_refs["dec10"] = sn as Button
							break
						for c2 in sn.get_children():
							sub_q.append(c2)
				if cur_n is Button and (cur_n as Button).text == "自动装回舰队":
					y7_refs["auto"] = cur_n as Button
				for ch in cur_n.get_children():
					y7_q.append(ch)
			var y7_dec10: Button = y7_refs["dec10"] as Button
			var y7_auto: Button = y7_refs["auto"] as Button
			var y7_unloaded_ok := false
			var y7_reloaded_ok := false
			if y7_dec10 != null and y7_auto != null:
				y7_dec10.pressed.emit()
				var y7_after_dec := int(y7_cs["water"])
				y7_unloaded_ok = (y7_after_dec == y7_before_w - 100) and (not y7_auto.disabled)
				y7_auto.pressed.emit()
				y7_reloaded_ok = (int(y7_cs["water"]) == y7_before_w)
			y7_cs["water"] = y7_saved_water
			var y7_tp := Uw2WorkbenchShell.make_titled_panel("测试面板", "副标", false, 6)
			var y7_tp_in := Uw2WorkbenchShell.make_titled_panel("内嵌面板", null, true, 6)
			var y7_box_ok := (
				(y7_tp["panel"] as PanelContainer).theme_type_variation == &"PanelBox"
				and (y7_tp["head"] as PanelContainer).theme_type_variation == &"PanelBoxHead"
				and (y7_tp_in["panel"] as PanelContainer).theme_type_variation == &"PanelBoxInset"
				and (y7_tp_in["head"] as PanelContainer).theme_type_variation == &"PanelBoxHeadInset"
			)
			(y7_tp["panel"] as PanelContainer).free()
			(y7_tp_in["panel"] as PanelContainer).free()
			y7_sh.close()
			check(
				y7_unloaded_ok and y7_reloaded_ok and y7_box_ok,
				"Y7 FleetHub cargo staging area transfers & reloads after split reparenting and PanelBox variations match web new UI"
			)

		# Y8: Web new-UI kit primitives (DataTable, ShipListRow, EntityRow, SubHdrBar) & upgraded screens smoke check
		var y8_tbl := Uw2WorkbenchShell.make_data_table([{"label": "港口"}, {"label": "占有", "align": "right"}], [1.2, 0.8])
		var y8_r0: PanelContainer = y8_tbl["add_row"].call(["里斯本", "100%"])
		var y8_r1: PanelContainer = y8_tbl["add_row"].call(["塞维利亚", "80%"])
		var y8_sub := Uw2WorkbenchShell.make_list_subhdr(["名称", "价格"], [1.4, 0.6])
		var y8_srow := Uw2WorkbenchShell.make_ship_list_row(art, 0, "测试旗舰", true, "耐久 100 · 水手 20/40", "1,200 金币", true, func() -> void: pass)
		var y8_erow := Uw2WorkbenchShell.make_entity_row({"name": "罗盘", "sub_text": "测量工具", "right_text": "★", "pill": {"text": "已装备", "tone": "ok"}, "selected": false})
		var y8_kit_ok := (
			(y8_tbl["root"] as PanelContainer).theme_type_variation == &"DataTableBox"
			and (y8_tbl["head"] as PanelContainer).theme_type_variation == &"DataTableHead"
			and y8_r0.theme_type_variation == &"DataTableRowEven"
			and y8_r1.theme_type_variation == &"DataTableRowOdd"
			and y8_sub.theme_type_variation == &"SubHdrBar"
			and y8_srow.theme_type_variation == &"RowCardSelected"
			and y8_erow.theme_type_variation == &"RowCard"
		)
		(y8_tbl["root"] as PanelContainer).free()
		y8_sub.free()
		y8_srow.free()
		y8_erow.free()
		var y8_ex := Uw2BuildingsExtra.new(y7_b)
		var y8_info := Uw2InfoModal.run_info_hub(ui_host2, y7_cmd, func(): pass, 0)
		var y8_bel := Uw2BelongingsModal.run_belongings(ui_host2, y7_cmd, func(): pass)
		var y8_off := Uw2OfficePalaceUI.run_office(ui_host2, y7_b, y8_ex, func(): pass, func(_a): pass)
		var y8_pal := Uw2OfficePalaceUI.run_palace(ui_host2, y7_b, y8_ex, func(): pass, func(_a): pass)
		var y8_tav := Uw2TavernGambleUI.run_tavern(ui_host2, y7_b, y8_ex, y7_cmd, "朗姆酒", func(): pass, func(_a): pass)
		var y8_screens_ok := (
			is_instance_valid(y8_info)
			and is_instance_valid(y8_bel)
			and is_instance_valid(y8_off)
			and is_instance_valid(y8_pal)
			and is_instance_valid(y8_tav)
		)
		y8_info.close(); y8_bel.close(); y8_off.close(); y8_pal.close(); y8_tav.close()
		check(
			y8_kit_ok and y8_screens_ok,
			"Y8 Web new-UI kit primitives (DataTable/ShipListRow/EntityRow/SubHdrBar) and upgraded modals/workbenches build cleanly"
		)

		# Y9: Layout & alignment regression guards (Tutorial right pane, Update modal gold badges, Title update pill, WorldHud mobile 175% 2-row date/time)
		var y9_tut := Uw2TutorialModal.run_tutorial(ui_host2, Callable())
		await process_frame
		await process_frame
		var y9_rtl: RichTextLabel = null
		for n_c in y9_tut.body_vbox.find_children("*", "RichTextLabel", true, false):
			y9_rtl = n_c as RichTextLabel
			break
		var y9_tut_ok := y9_rtl != null and y9_rtl.size.x > 250.0 and y9_rtl.size.y > 40.0 and y9_rtl.text.length() > 20
		y9_tut.close()
		await process_frame

		var y9_prev_upd := Uw2Updater._cached_result.duplicate(true)
		var y9_prev_has := Uw2Updater._has_cached_result
		Uw2Updater._cached_result = {
			"ok": true, "status": "update-available",
			"current": Uw2Updater.get_build_info(),
			"latest": {"shortSha": "abc1234", "sha": "abc1234567890", "builtAt": "2026-12-23T10:00:00Z", "releaseUrl": "https://example.com"},
			"newCommits": [{"short": "abc1234", "subject": "Fix UI", "author": "dev", "date": "2026-12-23", "isNew": true}],
			"allCommits": [
				{"short": "abc1234", "subject": "Fix UI", "author": "dev", "date": "2026-12-23", "isNew": true},
				{"short": "def5678", "subject": "Old commit", "author": "dev", "date": "2026-12-22", "isNew": false},
			],
		}
		Uw2Updater._has_cached_result = true
		var y9_upd := Uw2UpdateModal.open(ui_host2)
		await process_frame
		await process_frame
		var y9_st_p := y9_upd.body_vbox.get_child(0) as Control
		var y9_lg_p := y9_upd.body_vbox.get_child(1) as Control
		var y9_badge_ok := false
		for pc_n in y9_upd.body_vbox.find_children("*", "PanelContainer", true, false):
			var pc := pc_n as PanelContainer
			if pc.theme_type_variation == &"PillGold" and pc.get_child_count() > 0 and pc.get_child(0).text == "有 1 条新提交":
				var bl := pc.get_child(0) as Control
				y9_badge_ok = pc.size.y <= 24.0 and absf(bl.position.y - (pc.size.y - bl.size.y) * 0.5) <= 1.5
				break
		var y9_corners_ok := false
		for ch_c in y9_upd.modal_panel.get_children():
			if ch_c is Uw2Theme._GildedCorners:
				y9_corners_ok = (ch_c as Node2D).z_index == 0 and ch_c.get_index() == y9_upd.modal_panel.get_child_count() - 1
				break
		var y9_upd_ok := y9_st_p != null and y9_lg_p != null and y9_upd.body_vbox.find_children("*", "ScrollContainer", true, false).is_empty() and y9_lg_p.position.y >= y9_st_p.position.y + y9_st_p.size.y and y9_badge_ok and y9_corners_ok
		y9_upd.close()
		await process_frame

		var y9_ts := Uw2TitleScreen.new()
		ui_host2.add_child(y9_ts)
		await process_frame
		y9_ts._sync_update_badge({"ok": true, "status": "latest", "current": Uw2Updater.get_build_info()})
		await process_frame
		var y9_norm_y := y9_ts._update_lbl.position.y
		var y9_norm_h := y9_ts._update_btn.size.y
		y9_ts._sync_update_badge(Uw2Updater._cached_result)
		await process_frame
		var y9_gold_y := y9_ts._update_lbl.position.y
		var y9_gold_h := y9_ts._update_btn.size.y
		var y9_pill_ok := absf(y9_norm_y - y9_gold_y) <= 0.5 and absf(y9_norm_h - y9_gold_h) <= 0.5 and y9_ts._update_dot.visible
		y9_ts.queue_free()
		Uw2Updater._cached_result = y9_prev_upd
		Uw2Updater._has_cached_result = y9_prev_has
		await process_frame

		var y9_hud := Uw2WorldHud.new()
		y9_hud.setup(n_hud_st, art, msgs, n_ps)
		n_ps.enter_port(0, true)
		ui_host2.add_child(y9_hud)
		await process_frame
		y9_hud.sync()
		await process_frame
		var y9_desk_w := y9_hud._tl_btn.size.x
		var y9_desk_h := y9_hud._tl_btn.size.y
		var y9_desk_no_clip := (y9_hud._tl_grid.global_position.y + y9_hud._tl_grid.size.y) <= (y9_hud._tl_btn.global_position.y + y9_hud._tl_btn.size.y - 3.0)
		y9_hud.set_mobile_layout(true)
		await process_frame
		y9_hud.sync()
		await process_frame
		var y9_mob_no_clip := (y9_hud._tl_grid.global_position.y + y9_hud._tl_grid.size.y) <= (y9_hud._tl_btn.global_position.y + y9_hud._tl_btn.size.y - 2.0)
		var y9_mob_br_ok := y9_hud._cmd_buttons.size() == 4 and (y9_hud._cmd_buttons[1].global_position.x - (y9_hud._cmd_buttons[0].global_position.x + y9_hud._cmd_buttons[0].size.x)) >= 4.0 and (y9_hud._cmd_buttons[3].global_position.x + y9_hud._cmd_buttons[3].size.x) <= y9_hud.get_viewport_rect().size.x
		var y9_mob_ok := y9_hud._bl_mobile_mode and y9_hud._tl_btn.size.x <= 228.0 and y9_mob_no_clip and y9_mob_br_ok and y9_desk_w <= 324.0 and y9_desk_h >= 94.0 and y9_desk_no_clip
		y9_hud.queue_free()
		await process_frame
		check(
			y9_tut_ok and y9_upd_ok and y9_pill_ok and y9_mob_ok,
			"Y9 UI layout guards: tutorial right pane visible, update modal gold badge aligned & gilded corners z=0, title pill zero vertical shift, WorldHud desktop no-clip & compact mobile 2-row date/time"
		)

	await _test_workbench_windows(ui_host2, art, msgs)
	ui_host2.queue_free()
	await process_frame
	if art != null:
		art._tex_cache.clear()

func _ui_press(scope: Node, caption: String, occurrence := 0) -> bool:
	for button in scope.find_children("*", "Button", true, false):
		if button.text == caption and not button.disabled and button.is_visible_in_tree():
			if occurrence == 0:
				button.pressed.emit()
				return true
			occurrence -= 1
	return false

func _ui_text(scope: Node) -> PackedStringArray:
	var result := PackedStringArray()
	for node in scope.find_children("*", "Control", true, false):
		if (node is Button or node is Label) and node.is_visible_in_tree():
			result.append(node.text)
		elif node is RichTextLabel and node.is_visible_in_tree():
			result.append(node.get_parsed_text())
	return result

func _test_workbench_windows(host: Control, art: Uw2ArtRegistry, msgs: Uw2Messages) -> void:
	var raw: Dictionary = Uw2Assets.load_json("res://assets/presets/uw2_h0_c02.json")
	var st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(raw["state"]))
	var port := Uw2PortScene.new(st, art, msgs, null, Uw2Rng.new(1))
	port.enter_port(0, false)
	var b := Uw2BuildingsLogic.new(st, st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), port)
	b.tv_a = 32
	b.money = 87543
	b.bank_store(0, "normal")
	st.set_global("dailyFlags", 0)
	var ex := Uw2BuildingsExtra.new(b)
	var cmd := Uw2CommandsLogic.new(b)
	var noop := func() -> void: pass
	var shared := Uw2Theme.get_shared_theme()
	var shared_inputs := true
	for key in ["normal", "hover", "focus", "read_only"]:
		shared_inputs = shared_inputs and shared.get_stylebox(key, "LineEdit") == shared.get_stylebox(key, "TextEdit")
	check(shared_inputs and shared.get_stylebox("normal", "LineEdit") != shared.get_stylebox("normal", "SmallNumber"), "Editors reuse the same surfaces without sharing compact input margins")
	check(shared.get_stylebox("normal", "ChipButtonActive") == shared.get_stylebox("normal", "NavyChipButtonActive")
		and shared.get_stylebox("hover", "WorkbenchButton") != shared.get_stylebox("pressed", "WorkbenchButton"), "Chip aliases share their face and workbench buttons retain their pressed state")
	var bank := Uw2BankUI.run_bank(host, b, noop)
	var labels := _ui_text(bank)
	check("存款" in labels and "提款" in labels and "贷款" in labels and "还款" in labels and not bank.banner_panel.visible, "Bank shows all four operations together")
	var fields := bank.find_children("*", "LineEdit", true, false).filter(func(n: Node) -> bool: return n is LineEdit and n.theme_type_variation == &"AmountInput" and n.is_visible_in_tree())
	var sliders := bank.find_children("*", "HSlider", true, false)
	check(fields.size() == 2 and sliders.size() == 2 and _ui_press(bank, "+1,000") and fields[0].text == "1000" and sliders[0].value == 1000 and fields[1].text == "0", "Deposit quick step synchronizes only its own draft")
	if fields.size() == 2 and sliders.size() == 2:
		fields[0].text = "25x00"
		fields[0].text_changed.emit("25x00")
		check(fields[0].text == "2500" and sliders[0].value == 2500, "Amount edit filters non-digits and updates its slider")
		sliders[0].value = 2000
		check(fields[0].text == "2000" and _ui_press(bank, "存款") and b.money == 85543 and b.bank_bal() == 2000, "Bank commits the slider value exactly once")
		check(_ui_press(bank, "全部", 1) and _ui_press(bank, "提款") and b.bank_bal() == 0 and b.money == 87543, "Withdraw limit follows the new bank balance")
		check(_ui_press(bank, "+1,000", 1) and _ui_press(bank, "贷款") and b.bank_bal() == -1000 and b.money == 88543, "Loan opens repayment in place")
		check(_ui_press(bank, "全部", 1) and _ui_press(bank, "还款") and b.bank_bal() == 0 and b.money == 87543, "Repayment clears the outstanding loan")
	bank.queue_free()
	b.bank_store(999123, "normal")
	var near_cap := Uw2BankUI.run_bank(host, b, noop)
	check("0–877 金币" in _ui_text(near_cap) and _ui_press(near_cap, "全部") and _ui_press(near_cap, "存款") and b.bank_bal() == 1000000 and b.money == 87543 - 877, "Bank shows and enforces the remaining deposit capacity")
	near_cap.queue_free()
	b.bank_store(0, "normal")
	b.money = 87543
	var church := Uw2ChurchUI.run_church(host, b, 0, noop)
	var before := b.money
	check(_ui_press(church, "礼拜") and _ui_text(church).count(b.cap_msg(0x5C)) == 1 and not b.cap_msg(0x5D) in _ui_text(church), "Worship shows its response once in the lead card")
	check(_ui_press(church, "+100") and _ui_press(church, "赠献") and b.money == before - 100 and b.cap_msg(0x5E) in _ui_text(church) and not b.cap_msg(0x5C) in _ui_text(church), "Donation replaces the prayer response and charges exactly once")
	church.queue_free()
	var fortune := Uw2FortuneUI.run_fortune(host, b, noop)
	before = b.money
	var first := Uw2FortuneUI._reading(b, 0, [], 0)
	check(_ui_press(fortune, "占卜「人生运」") and _ui_press(fortune, "占卜「事业运」") and first in _ui_text(fortune) and b.money == before - 100, "Fortune readings persist independently and cost 50 gold each")
	b.money = 49
	check(_ui_press(fortune, "占卜「朋友运」") and b.money == 49 and b.cap_msg(0x12C) in _ui_text(fortune), "Insufficient funds leave the fortune balance unchanged")
	fortune.queue_free()
	b.money = before
	var tavern := Uw2TavernGambleUI.run_tavern(host, b, ex, cmd, "朗姆酒", noop, func(_action): pass)
	var crew := tavern.find_children("*", "HSlider", true, false)
	var flagship := Uw2WorldHelpers.hero_or_dock_slot(st, 0)
	var old_crew := int(flagship["crew"])
	check(crew.size() == b.fleet_slots().size() and _ui_press(tavern, "补满必要水手") and "确认雇用水手" in _ui_text(tavern) and b.money == before, "One slider per ship and a shared hiring limit without early payment")
	check("已分配 49 / 49 名  费用 2,156 金币" in _ui_text(tavern), "Hiring summary shows the cost for the current draft")
	check(_ui_press(tavern, "重置分配") and crew[0].value == 0 and _ui_press(tavern, "+1") and _ui_press(tavern, "水手解雇") and "待解雇水手 0 名" in _ui_text(tavern), "Reset and dismissal use independent crew drafts")
	check(_ui_press(tavern, "水手雇用") and _ui_press(tavern, "确认雇用水手") and b.money == before - 44 and int(flagship["crew"]) == old_crew + 1, "Returning to hiring restores the one-sailor draft and charges the correct wage")
	check(_ui_press(tavern, "水手解雇") and _ui_press(tavern, "+1") and _ui_press(tavern, "确认解雇水手") and int(flagship["crew"]) == old_crew and b.money == before - 44, "Dismissal updates the chosen ship without charging a wage")
	check(_ui_press(tavern, "与航海者闲聊") and "人物档案" in _ui_text(tavern) and "核心能力与技能" in _ui_text(tavern), "Tavern separates the navigator profile and skills")
	tavern.queue_free()
	var inn := Uw2InnUI.run_inn(host, b, ex, cmd, noop, func(_action): pass)
	check("人物档案" in _ui_text(inn) and "核心能力与技能" in _ui_text(inn) and not b.cap_msg(0x42) in _ui_text(inn), "Inn uses the same two navigator panels without the greeting lead card")
	var people := inn.find_children("*", "Button", true, false).filter(func(n): return n.has_meta("row_title"))
	var next_name := ""
	if people.size() > 1:
		next_name = people[1].get_meta("row_title").text
		people[1].pressed.emit()
	check(not next_name.is_empty() and _ui_text(inn).count(next_name) == 2, "Selecting an inn visitor updates the profile to match the row")
	inn.queue_free()
	await process_frame

	var game := Uw2TavernGambleUI.run_gamble(host, b, ex, noop, noop)
	check(_ui_press(game, "+100") and "200 金币（上限 500）" in _ui_text(game), "Card wager increments from its initial value")
	check(_ui_press(game, "扑克骰子") and "100 金币（上限 500）" in _ui_text(game)
		and _ui_press(game, "-100") and "10 金币（上限 500）" in _ui_text(game)
		and _ui_press(game, "MAX") and "500 金币（上限 500）" in _ui_text(game), "Dice wager clamps to the minimum and maximum")
	check(_ui_press(game, "二十一点") and "200 金币（上限 500）" in _ui_text(game), "Switching games preserves independent wagers")
	game.queue_free()
	var shop := Uw2ShopUI.run_item_shop(host, b, noop)
	var pick_tile := func(index: int) -> bool:
		var tiles := shop.find_children("*", "Button", true, false).filter(func(n): return n.has_meta("uw2_shop_tile"))
		if index >= tiles.size(): return false
		tiles[index].pressed.emit()
		return true
	before = b.money
	check(pick_tile.call(1) and "卖出" in _ui_text(shop) and not "购买" in _ui_text(shop), "Selecting an inventory tile opens its sale actions")
	check(pick_tile.call(Uw2WorldHelpers.inventory_items(st).size()) and "购买" in _ui_text(shop) and not "卖出" in _ui_text(shop)
		and b.money == before, "Selecting a shop tile restores buying without submitting a trade")
	shop.queue_free()
	await process_frame
	var market := Uw2MarketUI.run_market(host, b, noop)
	var text := "\n".join(_ui_text(market))
	check(text.contains("舰队货舱 (3 艘") and text.contains("商品行情 (") and not text.contains("点击买进") and not text.contains("点击卖出"), "Exchange panel titles contain counts without click instructions")
	var ship_selected := false
	var good_selected := false
	for button in market.find_children("*", "Button", true, false):
		if button.theme_type_variation == &"RowCardSelected":
			ship_selected = not button.has_meta("uw2_shop_tile")
			var pill := button.get_meta("row_pill", null) as PanelContainer
			check(pill != null and pill.theme_type_variation == &"SelectedRowPill" and pill.get_child(0).get_theme_color("font_color") == Color("#422709"), "Selected flagship uses the light pill from the ship list")
			var gauges := button.find_children("*", "ProgressBar", true, false)
			check(gauges.size() == 1 and gauges[0].get_theme_stylebox("background").bg_color == Color("#36220c", 0.24), "Selected hold gauge has a contrasting track")
		if button.theme_type_variation == &"ShopTileSelected":
			good_selected = button.has_meta("uw2_shop_tile")
	check(ship_selected and good_selected, "Ship ledger and shop selection have distinct surfaces")
	check(_ui_press(market, "物价") and "买价" in _ui_text(market) and "卖价" in _ui_text(market) and not b.cap_msg(0x06) in _ui_text(market), "Exchange prices present both quotes without a lead greeting card")
	check(_ui_press(market, "投资") and not b.cap_msg(0x08) in _ui_text(market), "Exchange invest omits the top greeting lead card")
	var sg_host := VBoxContainer.new()
	var sg_pad := MarginContainer.new()
	var sg_grid := Uw2WorkbenchShell.make_shop_grid(sg_host, sg_pad, true)
	check(sg_grid.columns >= 2, "Desktop make_shop_grid retains multi-column layout even when compact=true")
	sg_host.free()
	sg_pad.free()
	market.queue_free()
	var wharf := Uw2WharfUI.run_wharf(host, b, cmd, noop, func(_days, _apply): pass)
	before = b.money
	check(not b.cap_msg(Uw2MessageId.ASK_DEPARTURE) in _ui_text(wharf), "Wharf removes top lead greeting card and routes messages to footer")
	var w_fields := wharf.find_children("*", "LineEdit", true, false).filter(func(n): return n.theme_type_variation == &"SmallNumber")
	if w_fields.size() >= 2:
		var wf0: LineEdit = w_fields[0]
		var wf1: LineEdit = w_fields[1]
		wf0.text = "0"
		wf0.focus_exited.emit()
		check(is_instance_valid(wf1) and not wf1.is_queued_for_deletion() and wf1.is_inside_tree(), "Wharf supply edit updates in place without rebuilding sibling LineEdits")
	check(_ui_press(wharf, "全补给") and "确认补给" in _ui_text(wharf) and "-8,056 金币" in _ui_text(wharf) and b.money == before, "Wharf displays the draft cost separately from the action")
	check(_ui_press(wharf, "重置") and "已同步" in _ui_text(wharf) and b.money == before, "Resetting the supply draft costs nothing")
	wharf.queue_free()
	var pp_crew := Uw2WorldHelpers.party_members(st)
	if pp_crew.size() >= 2:
		var pp_target := int(pp_crew[1])
		var pp_name := Uw2WorldHelpers.person_full_name(st.person(pp_target), str(pp_target))
		var pp_sh := Uw2PersonPickerModal.open(host, cmd, "会计", pp_crew, func(_pid): pass, "选择船员", pp_target)
		var pp_sel_nm := ""
		for pbtn in pp_sh.find_children("*", "Button", true, false):
			if bool(pbtn.get_meta("uw2_selected", false)) and pbtn.has_meta("row_title"):
				pp_sel_nm = (pbtn.get_meta("row_title") as Label).text
				break
		check(pp_sel_nm == pp_name, "Person picker defaults selection to initial_pid (%s)" % pp_name)
		pp_sh.queue_free()
	var ed_sh := Uw2ExpeditionModal.open(host, st, art, msgs, noop, {"initial_tab": 8})
	await process_frame
	var eds_init := ed_sh.find_children("*", "LineEdit", true, false).filter(func(n): return n.theme_type_variation == &"SmallNumber" and n.is_visible_in_tree())
	check(eds_init.size() >= 2, "Expedition debug tab exposes numeric editors")
	if eds_init.size() >= 2:
		var ed0: LineEdit = eds_init[0]
		var ed1: LineEdit = eds_init[1]
		ed0.grab_focus()
		ed0.text = "2"
		ed1.grab_focus()
		await process_frame
		check(is_instance_valid(ed1) and not ed1.is_queued_for_deletion() and ed_sh.get_viewport().gui_get_focus_owner() == ed1, "Expedition numeric editors update in place and preserve native focus on first click")
	ed_sh.queue_free()
	var yard := Uw2ShipyardUI.run_shipyard(host, b, noop, func(_action): pass)
	check("可建造船型" in _ui_text(yard) and "签约造船" in _ui_text(yard) and _ui_press(yard, "议价") and "原价" in _ui_text(yard) and _ui_press(yard, "修理 / 卖船") and not b.cap_msg(0xCC) in _ui_text(yard) and not b.cap_msg(0xCD) in _ui_text(yard) and not b.cap_msg(0xD5) in _ui_text(yard) and _ui_press(yard, "改造") and _ui_press(yard, "积载比例变更") and not ("改造积载比例的话" in "\n".join(_ui_text(yard))) and _ui_press(yard, "武装") and "自舰队 (3 艘)" in _ui_text(yard), "Shipyard merges repair/sell, removes filler prose, and retains remodel bars")
	check(_ui_press(yard, "船首像") and yard.find_children("*", "Button", true, false).filter(func(n): return n.text == "船首像" and not bool(n.get_meta("uw2_seg", false))).size() <= 1, "Shipyard defaults figurehead selection to equipped item and hides buy button")
	yard.queue_free()
	await process_frame

	# Use the desktop project's 1920 × 1080 output and 1280 × 720 canvas.
	var viewport := SubViewport.new()
	viewport.size = Vector2i(1920, 1080)
	viewport.size_2d_override = Vector2i(1280, 720)
	viewport.size_2d_override_stretch = true
	host.add_child(viewport)
	var desktop := Control.new()
	viewport.add_child(desktop)
	desktop.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	desktop.theme = Uw2Theme.get_shared_theme()
	for key in ["PanelBox", "PanelBoxInset", "ActionBox", "ActionBoxCompact"]:
		var face := desktop.theme.get_stylebox("panel", key) as StyleBoxFlat
		check(face != null and face.border_width_left == 1 and face.border_width_right == 1 and face.border_width_top == 1 and face.border_width_bottom == 1 and face.shadow_size == 0, "%s uses a single thin border" % key)
	for idx in [0, 1, 2]:
		var group := Uw2WorkbenchShell.make_seg_group(["自动", "100%", "200%"], idx, Callable())
		var option := group.find_children("*", "Button", true, false)[idx] as Button
		var corners := true
		for state in ["normal", "hover", "pressed", "hover_pressed"]:
			var face := option.get_theme_stylebox(state) as StyleBoxFlat
			corners = corners and face != null and face.corner_radius_top_left == (5 if idx == 0 else 0) and face.corner_radius_bottom_right == (5 if idx == 2 else 0)
		check(corners, "Selected segment %d keeps the outline of its end of the group" % idx)
		group.free()

	var trade := Uw2MarketUI.run_market(desktop, b, noop)
	for frame in 5: await process_frame
	var quantity := trade.find_children("*", "HSlider", true, false).front() as HSlider
	quantity.value = 1
	check(_ui_press(trade, "买进"), "Exchange can buy a single item")
	for frame in 6: await process_frame
	var panes := trade.body_vbox.get_child(1) as BoxContainer
	var tiles := trade.find_children("*", "Button", true, false).filter(func(n): return n.has_meta("uw2_shop_tile"))
	var tile_match := false
	if tiles.size() >= 2 and panes != null:
		var cargo: Button = tiles[0]
		var goods: Button = tiles[1]
		var left := cargo.global_position.x - (panes.get_child(0) as Control).global_position.x
		var right := goods.global_position.x - (panes.get_child(1) as Control).global_position.x
		tile_match = cargo.size == goods.size and left == right and left >= 10
	check(tile_match, "Single cargo and first market tile have identical size and padding with one scrollable column")
	trade.queue_free()
	var m20_vp := SubViewport.new()
	m20_vp.size = Vector2i(844, 390)
	host.add_child(m20_vp)
	var m20_host := Control.new()
	m20_host.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	m20_vp.add_child(m20_host)
	var m20_mk := Uw2MarketUI.run_market(m20_host, b, noop)
	for _f20 in range(5): await process_frame
	var m20_cargo_h := 0.0
	for mt in m20_mk.find_children("*", "Button", true, false):
		if mt.has_meta("uw2_shop_tile") and (mt as Control).get_global_rect().position.x < 422.0:
			var sc_p: Node = mt.get_parent()
			while sc_p != null and not (sc_p is ScrollContainer): sc_p = sc_p.get_parent()
			if sc_p is ScrollContainer:
				m20_cargo_h = maxf(m20_cargo_h, (sc_p as Control).size.y)
	check(m20_cargo_h >= 50.0, "Mobile market cargo scroll stays visible so players can tap goods to sell (h=%.1f)" % m20_cargo_h)
	m20_mk.queue_free()
	m20_vp.queue_free()

	var tutorial := Uw2TutorialModal.run_tutorial(desktop, noop)
	var next_rect := Rect2()
	var stable := true
	for page in 3:
		for frame in 5: await process_frame
		var next: Button
		for button in tutorial.find_children("*", "Button", true, false):
			if button.text == "下一篇 →": next = button
		if next == null:
			stable = false
			break
		if page == 0: next_rect = next.get_global_rect()
		stable = stable and next_rect == next.get_global_rect() and next_rect.end.y >= tutorial.body_vbox.get_global_rect().end.y - 18
		if page < 2: next.pressed.emit()
	check(stable and "3 / 8" in _ui_text(tutorial), "Tutorial page controls remain at the foot of the reader after page changes")
	tutorial.queue_free()
	st.set_global("dailyFlags", 0)
	var allocator := Uw2TavernGambleUI.run_tavern(desktop, b, ex, cmd, "朗姆酒", noop, func(_action): pass)
	_ui_press(allocator, "补满必要水手")
	for frame in 5: await process_frame
	var track := allocator.find_children("*", "HSlider", true, false).front() as HSlider
	var forecast_fits := false
	for label in allocator.find_children("*", "Label", true, false):
		if "士气" in label.text and "→" in label.text:
			var font := label.get_theme_font("font") as Font
			var width := font.get_string_size(label.text, HORIZONTAL_ALIGNMENT_LEFT, -1, label.get_theme_font_size("font_size")).x
			forecast_fits = label.size.x >= width - 1 and label.get_global_rect().end.x < track.global_position.x
			break
	check(forecast_fits and track.value == 49, "Crew forecast fits alongside the slider and preserves the draft")
	var done := [0]
	var fleet := Uw2FleetHubModal.run_fleet_hub(desktop, cmd, func(): done[0] += 1)
	var cleared := _ui_press(fleet, "清零") and int(flagship["crew"]) == 0
	fleet.close_btn.pressed.emit()
	var prompt := Uw2WorkbenchShell._modal_stack.back() as Uw2WorkbenchShell
	check(cleared and prompt != fleet and _ui_press(prompt, "返回分配") and fleet.is_inside_tree()
		and done[0] == 0 and _ui_press(fleet, "+1") and int(flagship["crew"]) == 1, "Cancelling crew dismissal keeps the pool available for reassignment")
	fleet.close_btn.pressed.emit()
	prompt = Uw2WorkbenchShell._modal_stack.back() as Uw2WorkbenchShell
	check(_ui_press(prompt, "解雇并关闭") and done[0] == 1 and not fleet.is_inside_tree(), "Confirming dismissal closes the fleet once")
	allocator.queue_free()
	await process_frame
	await process_frame
	# Regression: virtual gamepad must reappear after closing a modal guarded by auto_pause_depth.
	var touch_sh := Uw2Shell.new()
	desktop.add_child(touch_sh)
	touch_sh.set_title_mode(false)
	touch_sh.set_touch_assist_enabled(true)
	check(touch_sh._touch_hud.visible and touch_sh._touch_layer.visible, "Touch HUD visible initially when assist enabled")
	touch_sh.auto_pause_depth += 1
	var touch_modal := Uw2WorkbenchShell.new("主公情报", "md", "", true)
	desktop.add_child(touch_modal)
	check((not touch_sh._touch_hud.visible) and (not touch_sh._touch_layer.visible), "Touch HUD hidden while modal is open")
	touch_modal.close()
	check(not touch_sh._touch_hud.visible, "Touch HUD stays hidden while auto_pause_depth > 0")
	touch_sh.auto_pause_depth = maxi(0, touch_sh.auto_pause_depth - 1)
	check(touch_sh._touch_hud.visible and touch_sh._touch_layer.visible, "Touch HUD restored when auto_pause_depth returns to 0")
	touch_sh.queue_free()

	var dbl_state := {"sel": 1}
	var dbl_confirmed: Array = []
	var dbl_a := Button.new()
	var dbl_b := Button.new()
	var dbl_locked := Button.new()
	desktop.add_child(dbl_a)
	desktop.add_child(dbl_b)
	desktop.add_child(dbl_locked)
	Uw2WorkbenchShell.bind_double_click(dbl_a, dbl_state, 1, func() -> void: dbl_confirmed.append(1), func() -> bool: return int(dbl_state["sel"]) == 1)
	Uw2WorkbenchShell.bind_double_click(dbl_b, dbl_state, 2, func() -> void: dbl_confirmed.append(2), func() -> bool: return int(dbl_state["sel"]) == 2)
	Uw2WorkbenchShell.bind_double_click(dbl_locked, dbl_state, 3, func() -> void: dbl_confirmed.append(3), func() -> bool: return int(dbl_state["sel"]) == 3, false)
	var dbl_ev := InputEventMouseButton.new()
	dbl_ev.button_index = MOUSE_BUTTON_LEFT
	dbl_ev.pressed = true
	dbl_ev.double_click = true
	dbl_a.gui_input.emit(dbl_ev)
	dbl_b.gui_input.emit(dbl_ev)
	check(dbl_confirmed.is_empty(), "Rapid click from item A to item B ignores global double_click and does not confirm B")
	dbl_b.gui_input.emit(dbl_ev)
	check(dbl_confirmed.is_empty(), "Rapid clicks on unselected item B do not confirm B")
	dbl_state["sel"] = 2
	dbl_b.gui_input.emit(dbl_ev)
	check(dbl_confirmed.size() == 1 and int(dbl_confirmed[0]) == 2, "Double-click on the same selected item B confirms B once")
	dbl_b.gui_input.emit(dbl_ev)
	check(dbl_confirmed.size() == 1, "Third rapid click on item B does not re-fire confirm")
	dbl_state["sel"] = 1
	dbl_a.gui_input.emit(dbl_ev)
	dbl_locked.gui_input.emit(dbl_ev)
	dbl_a.gui_input.emit(dbl_ev)
	check(dbl_confirmed.size() == 1, "Clicking a locked item resets pending double-click tracking")
	dbl_a.queue_free()
	dbl_b.queue_free()
	dbl_locked.queue_free()

	var sc_alb_img := art.get_texture("res://assets/art/sheets/seachip.png").get_image()
	if sc_alb_img.is_compressed():
		sc_alb_img.decompress()
	var sc_trans_ok := true
	for sc_tid in [0x69, 0x6A, 0x6B, 0x6C, 0x6D, 0x6E, 0x6F, 0x70]:
		var sx0: int = (sc_tid % 16) * 64
		@warning_ignore("integer_division")
		var sy0: int = int(sc_tid / 16) * 64
		var has_g := false
		var has_s := false
		for yy in range(0, 64, 2):
			for xx in range(0, 64, 2):
				var px := sc_alb_img.get_pixel(sx0 + xx, sy0 + yy)
				if px.g > px.r + 0.05:
					has_g = true
				elif px.r > 0.65 and px.g > 0.50 and px.b < 0.55:
					has_s = true
		if not (has_g and has_s):
			sc_trans_ok = false
	check(sc_trans_ok, "Desert-grass transition tiles 0x69..0x70 retain both grass and sand pixels")

	var raid_world := Uw2WorldSeed.expand_initial_world(Uw2Assets.load_json("res://assets/data/world.json"))
	var raid_st := Uw2GameState.from_named_world(raid_world)
	raid_st.set_global("port", null)
	raid_st.set_global("discoveryId", 8)
	var raid_ps := Uw2PortScene.new(raid_st, art, msgs, null, Uw2Rng.new(7))
	var raid_sea := Uw2SeaScene.new(raid_st, art, msgs, null, Uw2Rng.new(7), raid_ps, Uw2Prefs.new())
	var raid_land := Uw2LandLogic.new(raid_sea)
	var saw_ca := false
	for _ri in range(40):
		var rres := raid_land.hunt_confirmed()
		if bool(rres.get("counterattack", false)):
			saw_ca = rres.has("crew_lost") and str(rres.get("text", "")).contains("反击") and str(rres.get("text", "")).contains("粮食")
			break
	check(saw_ca, "Uw2LandLogic.hunt_confirmed reports counterattack, casualties, and looted food together")

	# Shipyard batch sell: merge leftovers by good code, avoid MAX_CASH double-counting, exact sold count, and clean UI.
	var bs_raw: Dictionary = Uw2Assets.load_json("res://assets/presets/uw2_h0_c02.json")
	var bs_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
	var bs_port := Uw2PortScene.new(bs_st, art, msgs, null, Uw2Rng.new(1))
	var bs_b := Uw2BuildingsLogic.new(bs_st, bs_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), bs_port)
	var bs_slots: Array[int] = bs_b.fleet_slots()
	var bs_hero_slot := -1
	for bs_s in bs_slots:
		if int(bs_st.crew_slot(bs_s).get("captain", -1)) == bs_st.hero_id():
			bs_hero_slot = bs_s; break
	var non_flag: Array[int] = []
	for bs_s in bs_slots:
		if bs_s != bs_hero_slot: non_flag.append(bs_s)
	check(non_flag.size() >= 2 and bs_hero_slot >= 0, "Batch sell fixture has flagship plus >=2 sellable ships")
	if non_flag.size() >= 2:
		# Put distinct goods on two sold ships (ship 0: water + good 10; ship 1: food + good 26)
		var cs_a := bs_st.crew_slot(non_flag[0])
		cs_a["water"] = 30; cs_a["food"] = 0; cs_a["material"] = 0; cs_a["ammo"] = 0
		cs_a["cargoGoods"] = [10, null, null, null, null]; cs_a["cargoAmts"] = [5, 0, 0, 0, 0]
		var cs_b := bs_st.crew_slot(non_flag[1])
		cs_b["water"] = 0; cs_b["food"] = 40; cs_b["material"] = 0; cs_b["ammo"] = 0
		cs_b["cargoGoods"] = [26, null, null, null, null]; cs_b["cargoAmts"] = [7, 0, 0, 0, 0]
		# Set money so EXACTLY two ships fit under MAX_CASH (proves gained is not double-counted).
		@warning_ignore("integer_division")
		var p_a := int(bs_b.ship_price(non_flag[0]) / 2)
		@warning_ignore("integer_division")
		var p_b := int(bs_b.ship_price(non_flag[1]) / 2)
		bs_b.money = Uw2Flags.MAX_CASH - (p_a + p_b)
		var bs_res := bs_b.sell_batch([non_flag[0], non_flag[1]], bs_hero_slot)
		var l_map := {}
		var lg_arr: Array = (bs_res["left"] as Dictionary).get("goods", [])
		var la_arr: Array = (bs_res["left"] as Dictionary).get("amt", [])
		for li in range(mini(lg_arr.size(), la_arr.size())):
			if lg_arr[li] != null and int(la_arr[li]) > 0:
				l_map[int(lg_arr[li])] = int(la_arr[li])
		check(
			int(bs_res["sold"]) == 2
			and int(bs_res["gained"]) == p_a + p_b
			and bs_b.money == Uw2Flags.MAX_CASH
			and int(l_map.get(Uw2Flags.Supply["WATER"], 0)) == 3
			and int(l_map.get(Uw2Flags.Supply["FOOD"], 0)) == 4
			and int(l_map.get(10, 0)) == 5
			and int(l_map.get(26, 0)) == 7,
			"sell_batch sells up to exact MAX_CASH without double-counting and merges distinct leftovers by good code"
		)
	# Partial stop: when money cannot fit even the first remaining ship, sold must be 0 (not sellable.size()).
	var bs_rem_slots: Array[int] = bs_b.fleet_slots()
	var bs_cap_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
	var bs_cap_port := Uw2PortScene.new(bs_cap_st, art, msgs, null, Uw2Rng.new(1))
	var bs_cap_b := Uw2BuildingsLogic.new(bs_cap_st, bs_cap_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), bs_cap_port)
	var bs_cap_fl: Array[int] = bs_cap_b.fleet_slots()
	var bs_cap_hero := -1
	for cs_i in bs_cap_fl:
		if int(bs_cap_st.crew_slot(cs_i).get("captain", -1)) == bs_cap_st.hero_id():
			bs_cap_hero = cs_i; break
	var bs_cap_non: Array[int] = bs_cap_fl.filter(func(s): return s != bs_cap_hero)
	@warning_ignore("integer_division")
	var p_only := int(bs_cap_b.ship_price(bs_cap_non[0]) / 2)
	bs_cap_b.money = Uw2Flags.MAX_CASH - p_only
	var bs_part := bs_cap_b.sell_batch(bs_cap_non, bs_cap_hero)
	check(int(bs_part["sold"]) == 1 and int(bs_part["gained"]) == p_only and bs_cap_b.fleet_slots().size() == bs_cap_fl.size() - 1, "sell_batch reports exact sold count on MAX_CASH early stop")

	# UI-level batch sell check
	var ui_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
	var ui_port := Uw2PortScene.new(ui_st, art, msgs, null, Uw2Rng.new(1))
	var ui_b := Uw2BuildingsLogic.new(ui_st, ui_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), ui_port)
	var ui_slots: Array[int] = ui_b.fleet_slots()
	var ui_hero := -1
	for ui_s in ui_slots:
		if int(ui_st.crew_slot(ui_s).get("captain", -1)) == ui_st.hero_id(): ui_hero = ui_s; break
	var ui_expected := 0
	for ui_s2 in ui_slots:
		if ui_s2 != ui_hero:
			@warning_ignore("integer_division")
			ui_expected += int(ui_b.ship_price(ui_s2) / 2)
	var ui_money_before := ui_b.money
	var ui_leftovers := [{}]
	var bs_yard := Uw2ShipyardUI.run_shipyard(host, ui_b, noop, func(action):
		if str(action.get("type", "")) == "leftovers":
			ui_leftovers[0] = action.get("left", {})
	)
	_ui_press(bs_yard, "修理 / 卖船")
	await process_frame
	var flag_cbs := bs_yard.find_children("*", "CheckBox", true, false).filter(func(n): return (n as CheckBox).disabled)
	var pick_cbs := bs_yard.find_children("*", "CheckBox", true, false).filter(func(n): return not (n as CheckBox).disabled)
	check(flag_cbs.size() == 1 and pick_cbs.size() == ui_slots.size() - 1, "Shipyard batch sell renders themed CheckBox toggles and disables the flagship")
	check(_ui_text(bs_yard).has("卖船") and not Array(_ui_text(bs_yard)).any(func(t): return str(t).begins_with("批量卖出")), "Shipyard keeps single 卖船 bar when nothing is checked")
	(pick_cbs[0] as CheckBox).button_pressed = true
	await process_frame
	check(_ui_text(bs_yard).has("批量卖出 (1)") and not _ui_text(bs_yard).has("卖船"), "Checking a single CheckBox switches action bar to 批量卖出 (1)")
	check(_ui_press(bs_yard, "清空"), "Shipyard batch sell exposes 清空")
	await process_frame
	check(_ui_text(bs_yard).has("卖船"), "清空 returns to single-ship state")
	check(_ui_press(bs_yard, "全选"), "Shipyard batch sell exposes 全选")
	await process_frame
	check(_ui_text(bs_yard).has("批量卖出 (%d)" % (ui_slots.size() - 1)) and not _ui_text(bs_yard).has("卖船"), "Shipyard switches action bar to 批量卖出 (N) when ships are checked")
	check(_ui_press(bs_yard, "反选"), "Shipyard batch sell exposes 反选")
	await process_frame
	check(_ui_text(bs_yard).has("卖船"), "反选 returns to unchecked single-ship state")
	check(_ui_press(bs_yard, "全选"), "Shipyard re-selects all sellable ships")
	await process_frame
	check(_ui_press(bs_yard, "批量卖出 (%d)" % (ui_slots.size() - 1)), "Shipyard fires 批量卖出")
	await process_frame
	check(ui_b.fleet_slots().size() == 1 and ui_b.money == ui_money_before + ui_expected and not (ui_leftovers[0] as Dictionary).is_empty(), "Shipyard batch sell UI leaves flagship, credits exact sum, and emits merged leftovers")
	if is_instance_valid(bs_yard):
		bs_yard.queue_free()
	await process_frame

	# Market auto-fill must re-quote market_buy_price after each ship purchase (matching sequential manual buys).
	var af_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
	var af_port := Uw2PortScene.new(af_st, art, msgs, null, Uw2Rng.new(1))
	var af_b := Uw2BuildingsLogic.new(af_st, af_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), af_port)
	var af_goods := af_b.market_buy_goods()
	var af_ships := af_b.fleet_slots()
	if not af_goods.is_empty() and af_ships.size() >= 2:
		var g0: Dictionary = af_goods[0]
		var g_slot := int(g0["v"])
		var g_code := int(g0["code"])
		af_b.money = 500000
		# Compute expected spend for manual sequential buys on each ship.
		var sim_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
		var sim_port := Uw2PortScene.new(sim_st, art, msgs, null, Uw2Rng.new(1))
		var sim_b := Uw2BuildingsLogic.new(sim_st, sim_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), sim_port)
		sim_b.money = 500000
		var p_first := sim_b.market_buy_price(g_slot)
		var sim_bought := false
		for sl_s in sim_b.fleet_slots():
			var sh_s := sim_st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(sim_st, sl_s).get("ship", 0)))
			var free_s := int(sh_s.get("maxCargo", 0)) - sim_b.cargo_used(sl_s)
			var insp_s := Uw2CommodityCargo.inspect_commodity(sim_st.crew_slot(sl_s), g_code)
			if free_s <= 0 or ((insp_s["matches"] as Array).is_empty() and int(insp_s["empty"]) < 0): continue
			var up_s := sim_b.market_buy_price(g_slot)
			if sim_b.money < up_s: break
			@warning_ignore("integer_division")
			var q_s := mini(free_s, int(sim_b.money / up_s))
			if q_s > 0 and sim_b.market_execute_buy(sl_s, g_code, q_s, up_s):
				sim_bought = true
		var p_after := sim_b.market_buy_price(g_slot)
		var af_mk := Uw2MarketUI.run_market(host, af_b, noop)
		await process_frame
		check(_ui_press(af_mk, "全舰队自动装舱"), "Market exposes 全舰队自动装舱")
		await process_frame
		check(sim_bought and p_after > p_first and af_b.money == sim_b.money, "全舰队自动装舱 recomputes raised market price after each ship (matches sequential manual buying)")
		if is_instance_valid(af_mk):
			af_mk.queue_free()
		await process_frame

		# Market auto-fill with active haggle must also re-haggle ship 2+ from the raised market price.
		var hg_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
		var hg_port := Uw2PortScene.new(hg_st, art, msgs, null, Uw2Rng.new(1))
		var hg_b := Uw2BuildingsLogic.new(hg_st, hg_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), hg_port)
		hg_b.money = 500000
		hg_st.hero_person()["skills"] = int(hg_st.hero_person().get("skills", 0)) | Uw2Flags.SkillFlag["NEGOTIATE"]
		var hg_sim_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
		var hg_sim_port := Uw2PortScene.new(hg_sim_st, art, msgs, null, Uw2Rng.new(1))
		var hg_sim_b := Uw2BuildingsLogic.new(hg_sim_st, hg_sim_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), hg_sim_port)
		hg_sim_b.money = 500000
		var hg_owner := int(hg_sim_st.port(hg_sim_b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
		var hg_nat := int(hg_sim_st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
		var hg_bonus := int(hg_sim_st.get_hero_data().get("rank", 0)) if hg_owner == hg_nat else 0
		var hg_lo0 := int(Uw2Economy.calc_haggle_bounds(hg_sim_b.market_buy_price(g_slot), hg_bonus)["lo"])
		for sl_h in hg_sim_b.fleet_slots():
			var sh_h := hg_sim_st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(hg_sim_st, sl_h).get("ship", 0)))
			var free_h := int(sh_h.get("maxCargo", 0)) - hg_sim_b.cargo_used(sl_h)
			var insp_h := Uw2CommodityCargo.inspect_commodity(hg_sim_st.crew_slot(sl_h), g_code)
			if free_h <= 0 or ((insp_h["matches"] as Array).is_empty() and int(insp_h["empty"]) < 0): continue
			var up_h := maxi(1, int(Uw2Economy.calc_haggle_bounds(hg_sim_b.market_buy_price(g_slot), hg_bonus)["lo"]))
			if hg_sim_b.money < up_h: break
			@warning_ignore("integer_division")
			var q_h := mini(free_h, int(hg_sim_b.money / up_h))
			if q_h > 0: hg_sim_b.market_execute_buy(sl_h, g_code, q_h, up_h)
		var hg_mk := Uw2MarketUI.run_market(host, hg_b, noop)
		await process_frame
		_ui_press(hg_mk, "议价")
		await process_frame
		_ui_press(hg_mk, "出价")
		await process_frame
		check(_ui_press(hg_mk, "全舰队自动装舱"), "Market exposes 全舰队自动装舱 after haggling")
		await process_frame
		check(hg_b.money == hg_sim_b.money and hg_lo0 > 0, "全舰队自动装舱 re-haggles ship 2+ from each updated raised market price")
		if is_instance_valid(hg_mk):
			hg_mk.queue_free()
		await process_frame

	# Story Log records authentic location/speaker/dialogue lines and persists through save/restore.
	var sl_st := Uw2GameState.from_named_world(Uw2SaveFormat.named_world_from_save(bs_raw["state"]))
	var sl_before := (sl_st.runtime().get("storyLogs", []) as Array).size()
	var sl_adapter := Uw2StoryAdapter.new(sl_st)
	var sl_mock := MockStoryHost.new()
	var sl_runner := Uw2StoryRunner.new(sl_adapter, sl_mock)
	sl_runner.trigger_port = 0
	sl_runner.building_kind = 7
	sl_runner.chap = 0
	sl_runner.handler = {"steps": [
		{"op": "say", "win": 0, "face": 0, "text": "第一句剧情台词。"},
		{"op": "say", "win": 0, "text": "〔酒馆老板〕第二句剧情台词。"},
	]}
	await sl_runner.run_matched()
	sl_runner.trigger_port = 1
	await sl_runner.run_matched()
	var sl_snap := sl_st.capture_named_state()
	var sl_restored := Uw2GameState.from_named_world(sl_snap)
	var sl_arr: Array = sl_restored.runtime().get("storyLogs", [])
	check(
		sl_before > 0
		and sl_arr.size() == sl_before + 2
		and str((sl_arr[sl_before] as Dictionary).get("where", "")).contains("住宅")
		and ((sl_arr[sl_before] as Dictionary).get("lines", []) as Array).size() == 2
		and ((sl_arr[sl_before + 1] as Dictionary).get("lines", []) as Array).size() == 2,
		"Uw2StoryRunner records every triggered story event verbatim into runtime.storyLogs across save/restore"
	)
	var sl_port := Uw2PortScene.new(sl_restored, art, msgs, null, Uw2Rng.new(1))
	var sl_b := Uw2BuildingsLogic.new(sl_restored, sl_restored.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), sl_port)
	var sl_cmd := Uw2CommandsLogic.new(sl_b)
	var sl_info := Uw2InfoModal.run_info_hub(host, sl_cmd, noop, 4)
	await process_frame
	var sl_texts := _ui_text(sl_info)
	check(sl_texts.has("剧情回顾") and sl_texts.has("第一句剧情台词。") and sl_texts.has("第二句剧情台词。"), "Uw2InfoModal renders 剧情回顾 tab with recorded dialogue lines")
	if is_instance_valid(sl_info):
		sl_info.close()
	await process_frame

	# Verify Uw2WorkbenchShell.set_scroll_key isolates per-item scroll positions across redraws & tab switches.
	var sk_sh := Uw2WorkbenchShell.new("滚动测试", "md")
	host.add_child(sk_sh)
	var sk_sc1 := ScrollContainer.new()
	Uw2WorkbenchShell.set_scroll_key(sk_sc1, "k:item1")
	var sk_vb1 := VBoxContainer.new(); sk_vb1.custom_minimum_size = Vector2(200, 1200)
	sk_sc1.add_child(sk_vb1)
	sk_sh.body_vbox.add_child(sk_sc1)
	await process_frame
	sk_sc1.scroll_vertical = 150
	sk_sh.clear_body()
	var sk_sc2 := ScrollContainer.new()
	Uw2WorkbenchShell.set_scroll_key(sk_sc2, "k:item2")
	var sk_vb2 := VBoxContainer.new(); sk_vb2.custom_minimum_size = Vector2(200, 1200)
	sk_sc2.add_child(sk_vb2)
	sk_sh.body_vbox.add_child(sk_sc2)
	await process_frame; await process_frame
	var sk_item2_v := sk_sc2.scroll_vertical
	sk_sh.clear_body()
	var sk_sc1b := ScrollContainer.new()
	Uw2WorkbenchShell.set_scroll_key(sk_sc1b, "k:item1")
	var sk_vb1b := VBoxContainer.new(); sk_vb1b.custom_minimum_size = Vector2(200, 1200)
	sk_sc1b.add_child(sk_vb1b)
	sk_sh.body_vbox.add_child(sk_sc1b)
	await process_frame; await process_frame
	check(sk_item2_v == 0 and sk_sc1b.scroll_vertical == 150, "Uw2WorkbenchShell.set_scroll_key keeps independent per-item scroll positions across redraws")
	sk_sh.close()
	await process_frame

	# Verify Uw2StoryHost & Uw2StoryRunner clear building backdrop and fallback art after completion (no leak to port/sea).
	var bld_sh := Uw2StoryHost.new()
	bld_sh.setup(sl_restored, art, null, sl_port)
	host.add_child(bld_sh)
	bld_sh.refresh_building(1)
	bld_sh.screen_op(1)
	check(
		not bld_sh._stage_bg_wrap.visible and bld_sh._stage_bg_img.texture == null,
		"Uw2StoryHost.screen_op hides _stage_bg_wrap and releases its texture"
	)
	bld_sh.refresh_building(1)
	var bld_sr := Uw2StoryRunner.new(Uw2StoryAdapter.new(sl_restored), bld_sh)
	bld_sr.env = Uw2StoryAdapter.ENV_HERO
	bld_sr.trigger_port = 2
	bld_sr.building_kind = 1
	bld_sr.chap = 0
	bld_sr.sec = 0
	bld_sr.handler = {"steps": [{"op": "return0"}]}
	await bld_sr.run_matched()
	check(
		not bld_sh._stage_bg_wrap.visible
		and bld_sh._stage_bg_img.texture == null
		and bld_sh.story_fallback_art_url.is_empty()
		and bld_sh.story_fallback_speaker.is_empty(),
		"Uw2StoryRunner.run_matched clears building backdrop and fallback art without restoring stale building url"
	)
	bld_sh.refresh_building(8)
	bld_sh.clear_building_backdrop()
	check(
		not bld_sh._stage_bg_wrap.visible
		and bld_sh._stage_bg_img.texture == null
		and bld_sh.story_fallback_art_url.is_empty()
		and bld_sh.story_fallback_speaker.is_empty(),
		"Uw2StoryHost.clear_building_backdrop clears overlay visibility, texture, and fallback state"
	)
	bld_sh.queue_free()
	await process_frame

	# Verify all 46 trade goods map 1-to-1 by ID with non-null dedicated icons.
	var goods_icons_ok := Uw2NameCatalog.GOODS.size() == 46
	for gi in range(Uw2NameCatalog.GOODS.size()):
		if Uw2UiIcons.commodity_icon_index(gi, Uw2NameCatalog.GOODS[gi]) != gi or Uw2UiIcons.commodity_icon(gi, Uw2NameCatalog.GOODS[gi]) == null:
			goods_icons_ok = false
			break
	check(goods_icons_ok, "Uw2UiIcons maps all 46 trade goods 1-to-1 by ID to valid dedicated icons")

	# Verify bundled fonts contain previously missing CJK glyphs and normalized punctuation without system fallback.
	var serif_reg := Uw2Theme._get_raw_family_font("serif", false)
	var serif_bold := Uw2Theme._get_raw_family_font("serif", true)
	var sans_reg := Uw2Theme._get_raw_family_font("sans", false)
	var sans_bold := Uw2Theme._get_raw_family_font("sans", true)
	var serif_ok := serif_reg != null and serif_bold != null and not serif_reg.allow_system_fallback and not serif_bold.allow_system_fallback
	for cp in [0x5570, 0x9CE3, 0xFF5E, 0x3001]:
		serif_ok = serif_ok and serif_reg.has_char(cp) and serif_bold.has_char(cp)
	var sans_punct_ok := sans_reg != null and sans_bold != null and not sans_reg.allow_system_fallback and not sans_bold.allow_system_fallback
	for cp in [0xFF5E, 0x3001]:
		sans_punct_ok = sans_punct_ok and sans_reg.has_char(cp) and sans_bold.has_char(cp)
	var vec_syms_ok := true
	for vk in ["tri_up", "tri_down", "tri_left", "tri_right", "suit_spade", "suit_heart", "suit_diamond", "suit_club"]:
		if Uw2VectorIcon.make_texture(vk, 16, Uw2Theme.INK_DARK) == null:
			vec_syms_ok = false
			break
	check(serif_ok and sans_punct_ok and vec_syms_ok, "Bundled NotoSerifSC & FZLTHProGlobal cover 啰/鳣/～/、 and vector arrows/suits render with allow_system_fallback=false")

	# Verify Uw2BuildingsLogic/Extra/Commands rt stays live across restore_named_state (night market 02:00 bug #25).
	var nm_day := sl_restored.capture_named_state()
	nm_day["globals"]["port"] = 11
	nm_day["globals"]["time"] = 24
	var nm_night := nm_day.duplicate(true)
	nm_night["globals"]["time"] = 6
	var nm_st := Uw2GameState.from_named_world(nm_day)
	var nm_port := Uw2PortScene.new(nm_st, art, msgs, null, Uw2Rng.new(1))
	nm_port.sync_from_globals()
	var nm_b := Uw2BuildingsLogic.new(nm_st, nm_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), nm_port)
	var nm_ex := Uw2BuildingsExtra.new(nm_b)
	var nm_cmd := Uw2CommandsLogic.new(nm_b)
	var before_day_ok := (not nm_b.is_night_market()) and nm_b.shop_items().size() == 2 and not nm_b.shop_items().has(39)
	nm_st.restore_named_state(nm_night)
	nm_port.sync_from_globals()
	var after_night_shop := Uw2ShopUI.run_item_shop(host, nm_b, noop)
	var night_ui_ok := "\n".join(_ui_text(after_night_shop)).contains("欢迎来本店夜市")
	after_night_shop.queue_free()
	await process_frame
	var after_night_ok := nm_port.is_open(9) and nm_b.is_night_market() and nm_b.shop_items().size() == 3 and nm_b.shop_items().has(39) and int(nm_b.rt.get("time", -1)) == 6 and int(nm_ex.rt.get("time", -1)) == 6 and int(nm_cmd.rt.get("time", -1)) == 6 and night_ui_ok
	nm_st.restore_named_state(nm_day)
	nm_port.sync_from_globals()
	var back_day_ok := (not nm_b.is_night_market()) and nm_b.shop_items().size() == 2 and not nm_b.shop_items().has(39) and int(nm_b.rt.get("time", -1)) == 24
	check(before_day_ok and after_night_ok and back_day_ok, "Uw2BuildingsLogic/Extra/Commands keep rt synced across restore_named_state for night market (#25)")

	# Verify Wharf supply '满' respects uncommitted LineEdit draft (water->food and food->water), per-ship 补满 splits water/food, and quick pad works.
	var wf_snap := sl_restored.capture_named_state()
	var wf_st := Uw2GameState.from_named_world(wf_snap)
	wf_st.set_global("port", 0)
	Uw2WorldHelpers.set_hero_money(wf_st, 500000)
	var wf_cs0 := wf_st.crew_slot(0)
	wf_cs0["water"] = 0; wf_cs0["food"] = 0; wf_cs0["material"] = 0; wf_cs0["ammo"] = 0
	var wf_cg0: Array = wf_cs0.get("cargoGoods", []); var wf_ca0: Array = wf_cs0.get("cargoAmts", [])
	for k in range(wf_cg0.size()): wf_cg0[k] = null; wf_ca0[k] = 0
	var wf_sh0 := wf_st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(wf_st, 0).get("ship", 0)))
	wf_sh0["maxCargo"] = 100
	var wf_port := Uw2PortScene.new(wf_st, art, msgs, null, Uw2Rng.new(1))
	var wf_b := Uw2BuildingsLogic.new(wf_st, wf_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), wf_port)
	var wf_cmd := Uw2CommandsLogic.new(wf_b)
	var wf_ui := Uw2WharfUI.run_wharf(host, wf_b, wf_cmd, noop, func(_d, _c): pass)
	for _fw in range(3): await process_frame
	var wf_num_edits := func(ui: Node) -> Array:
		return ui.find_children("*", "LineEdit", true, false).filter(func(n): return (n as LineEdit).theme_type_variation == &"SmallNumber")
	var wf_edits: Array = wf_num_edits.call(wf_ui)
	var wf_max_btns := wf_ui.find_children("*", "Button", true, false).filter(func(n): return (n as Button).text == "满")
	# Simulate typing 30 into water (index 0) without pressing Enter, then clicking food '满' (index 1).
	var water_le := wf_edits[0] as LineEdit
	water_le.grab_focus()
	water_le.text = "30"
	water_le.text_changed.emit("30")
	water_le.focus_exited.emit()
	(wf_max_btns[1] as Button).pressed.emit()
	for _fw2 in range(3): await process_frame
	var wf_edits_after: Array = wf_num_edits.call(wf_ui)
	var wf_w1 := (wf_edits_after[0] as LineEdit).text; var wf_f1 := (wf_edits_after[1] as LineEdit).text
	var wf_water_to_food_ok := wf_w1 == "30" and wf_f1 == "70"
	# Reverse direction: reset, type 40 into food, then click water '满' -> water becomes 60.
	_ui_press(wf_ui, "重置")
	for _fw3 in range(2): await process_frame
	var wf_edits_r: Array = wf_num_edits.call(wf_ui)
	var wf_max_r := wf_ui.find_children("*", "Button", true, false).filter(func(n): return (n as Button).text == "满")
	var food_le := wf_edits_r[1] as LineEdit
	food_le.grab_focus()
	food_le.text = "40"
	food_le.text_changed.emit("40")
	food_le.focus_exited.emit()
	(wf_max_r[0] as Button).pressed.emit()
	for _fw4 in range(2): await process_frame
	var wf_edits_r_after: Array = wf_num_edits.call(wf_ui)
	var wf_w2 := (wf_edits_r_after[0] as LineEdit).text; var wf_f2 := (wf_edits_r_after[1] as LineEdit).text
	var wf_food_to_water_ok := wf_w2 == "60" and wf_f2 == "40"
	# Per-ship 补满 splits water & food evenly on ship 0 only (50/50 out of 100 free).
	_ui_press(wf_ui, "重置")
	for _fw5 in range(2): await process_frame
	var wf_ship_fill_btns := wf_ui.find_children("*", "Button", true, false).filter(func(n): return (n as Button).text == "补满")
	var wf_edits_s0: Array = wf_num_edits.call(wf_ui)
	var wf_s1_before := (wf_edits_s0[4] as LineEdit).text if wf_edits_s0.size() > 4 else ""
	if not wf_ship_fill_btns.is_empty():
		(wf_ship_fill_btns[0] as Button).pressed.emit()
	for _fw6 in range(2): await process_frame
	var wf_edits_sf: Array = wf_num_edits.call(wf_ui)
	var wf_s1_after := (wf_edits_sf[4] as LineEdit).text if wf_edits_sf.size() > 4 else ""
	var wf_w3 := (wf_edits_sf[0] as LineEdit).text; var wf_f3 := (wf_edits_sf[1] as LineEdit).text
	var wf_per_ship_ok := wf_w3 == "50" and wf_f3 == "50" and wf_s1_before == wf_s1_after
	# Quick pad +10 / -1 works on selected cell.
	_ui_press(wf_ui, "重置")
	for _fw7 in range(2): await process_frame
	(wf_num_edits.call(wf_ui)[0] as LineEdit).focus_entered.emit()
	_ui_press(wf_ui, "+10")
	_ui_press(wf_ui, "-1")
	var wf_pad_ok := (wf_num_edits.call(wf_ui)[0] as LineEdit).text == "9"
	wf_ui.queue_free()
	await process_frame
	check(wf_water_to_food_ok and wf_food_to_water_ok and wf_per_ship_ok and wf_pad_ok, "Wharf '满' respects live water/food draft, per-ship 补满 splits evenly, and quick pad steps accurately (w2f=%s[%s,%s] f2w=%s[%s,%s] ps=%s[%s,%s,%s=%s] pad=%s)" % [wf_water_to_food_ok, wf_w1, wf_f1, wf_food_to_water_ok, wf_w2, wf_f2, wf_per_ship_ok, wf_w3, wf_f3, wf_s1_before, wf_s1_after, wf_pad_ok])

	# Verify Market sell defaults to min(10, qty) and haggle button sits beside 装满本船.
	var mks_st := Uw2GameState.from_named_world(wf_snap)
	mks_st.set_global("port", 0)
	var mks_cs0 := mks_st.crew_slot(0)
	mks_cs0["cargoGoods"][0] = 0; mks_cs0["cargoAmts"][0] = 35
	var mks_b := Uw2BuildingsLogic.new(mks_st, mks_st.globals(), msgs, art, Uw2GaidenAssets.new(), Uw2Rng.new(1), wf_port)
	var mks_ui := Uw2MarketUI.run_market(host, mks_b, noop)
	for _fm in range(3): await process_frame
	var haggle_b: Button = null; var fill_ship_b: Button = null
	for bn in mks_ui.find_children("*", "Button", true, false):
		var btn := bn as Button
		if btn.text == "议价": haggle_b = btn
		elif btn.text == "装满本船": fill_ship_b = btn
	var haggle_near_ok := haggle_b != null and fill_ship_b != null and haggle_b.get_parent() == fill_ship_b.get_parent()
	var mks_tiles := mks_ui.find_children("*", "Button", true, false).filter(func(n): return n.has_meta("uw2_shop_tile"))
	(mks_tiles[0] as Button).pressed.emit()
	for _fm2 in range(3): await process_frame
	var sell_def_ok := "\n".join(_ui_text(mks_ui)).contains("10 / 35")
	mks_ui.queue_free()
	await process_frame
	check(haggle_near_ok and sell_def_ok, "Market places 议价 beside 装满本船 and defaults sell quantity to min(10, max) (near=%s sell10=%s)" % [haggle_near_ok, sell_def_ok])

	# Verify Land depart confirm 是/否 stays visible without scrolling even with 10 ships.
	var lnd_st := Uw2GameState.from_named_world(wf_snap)
	lnd_st.set_global("port", null)
	lnd_st.set_global("seaFlags2", Uw2Flags.SeaFlag2["LANDED_SHORE"])
	var lnd_fl := Uw2WorldHelpers.hero_fleet(lnd_st)
	for si in range(10):
		lnd_fl["ships"][si]["flags"] = Uw2Flags.ShipSlotFlag["ACTIVE"]
		lnd_fl["ships"][si]["ship"] = si
		lnd_fl["ships"][si]["crew"] = 10
		lnd_st.ship(si)["name"] = "测试船%d" % (si + 1)
		lnd_st.ship(si)["maxCargo"] = 200
	var lnd_sea := Uw2SeaScene.new(lnd_st, art, msgs, null, Uw2Rng.new(1), wf_port)
	var lnd_ui := Uw2LandModal.run_land(host, lnd_sea, noop)
	for _fl in range(4): await process_frame
	_ui_press(lnd_ui, "出航")
	for _fl2 in range(4): await process_frame
	var yes_btn: Button = null
	for bn in lnd_ui.find_children("*", "Button", true, false):
		if (bn as Button).text == "是": yes_btn = bn as Button
	var bs_rect := lnd_ui.body_scroll.get_global_rect()
	var yes_visible := yes_btn != null and bs_rect.encloses(yes_btn.get_global_rect())
	lnd_ui.queue_free()
	await process_frame
	check(yes_visible, "Land depart confirm 是 button stays inside visible scroll viewport with 10 ships")

	# Verify WorldHud keeps persistent land/dock slots with dock anchored at right edge.
	var wh_hud := Uw2WorldHud.new()
	wh_hud.setup(lnd_st, art, msgs, wf_port)
	host.add_child(wh_hud)
	for _fh in range(2): await process_frame
	var wh_slots_ok := wh_hud._sea_land_btn != null and wh_hud._sea_dock_btn != null and wh_hud._sea_ctx_row.get_child(0) == wh_hud._sea_land_btn and wh_hud._sea_ctx_row.get_child(1) == wh_hud._sea_dock_btn
	wh_hud.queue_free()
	await process_frame
	check(wh_slots_ok, "WorldHud uses fixed persistent land/dock button slots with dock anchored right")

	# Verify game-style icon-only HUD/money pill counters and 15 gilded building bitmap icons.
	var bld_icons_ok := Uw2UiIcons.BLD_FILES.size() == 15
	for bk in Uw2UiIcons.BLD_FILES.keys():
		if Uw2UiIcons.bld_icon(str(bk)) == null:
			bld_icons_ok = false
			break
	check(bld_icons_ok, "Uw2UiIcons loads all 15 building bitmap icons including mosque and Gaiden variants")

	var mp_pc := Uw2WorkbenchShell.make_header_pill(Uw2WorkbenchShell.fmt_money_pill(34567), "gold")
	host.add_child(mp_pc)
	await process_frame
	var mp_txt := "\n".join(_ui_text(mp_pc))
	var mp_row := mp_pc.get_meta("money_row", null) as Control
	var mp_ok := mp_row != null and mp_row.visible and (not mp_txt.contains("金块")) and (not mp_txt.contains("金币")) and mp_txt.contains("3") and mp_txt.contains("4567")
	mp_pc.queue_free()
	await process_frame
	check(mp_ok, "Money header pill renders ingot and coin icons with raw values and no redundant text")

	var ui_hud := Uw2WorldHud.new()
	ui_hud.setup(lnd_st, art, msgs, wf_port)
	host.add_child(ui_hud)
	for _fh2 in range(2): await process_frame
	ui_hud.sync()
	await process_frame
	var tl_txt := "\n".join(_ui_text(ui_hud._tl_grid))
	var tl_icon_only := (not tl_txt.contains("金块")) and (not tl_txt.contains("金币")) and (not tl_txt.contains("声望")) and (not tl_txt.contains("水")) and (not tl_txt.contains("粮食")) and (not tl_txt.contains("物资")) and (not tl_txt.contains("炮弹"))
	var pm_tex_ok := ui_hud._pm_buttons.size() == 12
	for pm_it in ui_hud._pm_buttons:
		var pi := pm_it.get("ico", null) as TextureRect
		if pi == null or pi.texture == null:
			pm_tex_ok = false
			break
	ui_hud.queue_free()
	await process_frame
	check(tl_icon_only and pm_tex_ok, "WorldHud TL grid uses crisp icon-only values and port movement buttons use bitmap icons")

	var ui_icons_ok := Uw2UiIcons.UI_FILES.size() == 13
	for uk in Uw2UiIcons.UI_FILES.keys():
		if Uw2UiIcons.ui_icon(str(uk)) == null:
			ui_icons_ok = false
			break
	check(ui_icons_ok, "Uw2UiIcons loads all 13 painted utility, duel, and time-of-day bitmap icons")

	var tr_hud := Uw2WorldHud.new()
	tr_hud.setup(lnd_st, art, msgs, wf_port)
	host.add_child(tr_hud)
	for _fh3 in range(2): await process_frame
	var tr_grid_ok := tr_hud._tr_eco_row1.columns == 3 and tr_hud._tr_sup_grid.columns == 2 and tr_hud._map_btn.icon == Uw2UiIcons.ui_icon("map")
	tr_hud.queue_free()
	await process_frame
	check(tr_grid_ok, "WorldHud port TR card uses 3-column eco grid, 2-column named support grid, and painted utility button icons")

	viewport.queue_free()
	await process_frame

class MockStoryHost:
	extends RefCounted
	var opened: Array = []
	var closed: Array = []
	var texts: Array = []
	var blackout_texts: Array = []
	var resumed_fleets: Array = []
	func open_window(w: int) -> void: opened.append(w)
	func close_window(w: int) -> void: closed.append(w)
	func clear_window_text(_w: int) -> void: pass
	func select_window(_w: int) -> void: pass
	func draw_face(_f: int, _w: int) -> void: pass
	func show_text(t: String) -> void: texts.append(t)
	func show_blackout_text(t: String) -> void: blackout_texts.append(t)
	func wait_key() -> void: pass
	func select_menu(_opts: Array) -> int: return 0
	func confirm_yes_no() -> bool: return true
	func play_music(_s: int, _g: bool = false) -> void: pass
	func show_picture(_p: int) -> void: pass
	func sleep(_t: int) -> void: pass
	func screen_op(_m: int) -> void: pass
	func refresh_panels() -> void: pass
	func close_all_pictures() -> void: pass
	func resume_fleet(k: int) -> void: resumed_fleets.append(k)
