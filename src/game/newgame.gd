class_name Uw2NewGame
extends RefCounted
## New game world initialization NewGame.init().

static func init_new_game(st: Uw2GameState, rng: Uw2Rng, map_nodes: Array = []) -> void:
	var g := st.globals()
	var p := st.hero_person()
	var fl := Uw2WorldHelpers.hero_fleet(st)
	fl["flags"] = int(fl.get("flags", 0)) | Uw2Flags.FleetFlag["AT_SEA"]
	p["stats"][7] = rng.random(101)
	if st.campaign == "gaiden":
		fl["homePort"] = int(g["port"])
		g["lastPort"] = null
	else:
		g["port"] = int(fl["homePort"])
	var pid := int(g["port"])
	var port_rec := st.port(pid)
	port_rec["region"] = int(port_rec.get("region", 0)) | Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["VISITED"]
	shuffle_discoveries(st, rng)
	map_view(st)
	explore_start(st, map_nodes)
	Uw2WorldHelpers.clear_trade_logs_buffer(st)

static func shuffle_discoveries(st: Uw2GameState, rng: Uw2Rng) -> void:
	var discs: Array = st.tables()["discoveries"]
	var items: Array = st.tables()["items"]
	for i in range(Uw2WorldHelpers.MAP_DISCOVERIES):
		discs[i]["flags"] = int(discs[i].get("flags", 0)) | Uw2Flags.DiscoveryFlag["FOUND"]
	var cleared := 0
	while cleared < 50:
		var k := rng.random(Uw2WorldHelpers.MAP_DISCOVERIES)
		if (int(discs[k]["flags"]) & Uw2Flags.DiscoveryFlag["FOUND"]) != 0:
			discs[k]["flags"] = int(discs[k]["flags"]) & ~Uw2Flags.DiscoveryFlag["FOUND"]
			cleared += 1
	var mapped := 0
	var treasure_count := Uw2Flags.treasure_map_last(st.is_gaiden) - int(Uw2Flags.ItemId["TREASURE_MAP_FIRST"]) + 1
	while mapped < treasure_count:
		var k := rng.random(Uw2WorldHelpers.MAP_DISCOVERIES)
		if (int(discs[k]["flags"]) & Uw2Flags.DiscoveryFlag["FOUND"]) != 0 and int(discs[k].get("item", 0)) < 0x5A:
			discs[k]["item"] = mapped + 0x5A
			items[0x50 + mapped]["power"] = k
			mapped += 1

static func map_view(st: Uw2GameState) -> void:
	var g := st.globals()
	var fl := Uw2WorldHelpers.hero_fleet(st)
	var x := int(fl.get("x", 0))
	var y := int(fl.get("y", 0))
	@warning_ignore("integer_division")
	var base: int = int(x / 720) * 720
	var vx := clampi(x - 11, base, base + 720 - 24)
	var vy := clampi(y - 11, 0, 1080 - 24)
	g["seaViewX"] = vx
	g["seaViewY"] = vy

static func explore_start(st: Uw2GameState, map_nodes: Array = []) -> void:
	var exp_dict: Dictionary = st.runtime()["exploration"]
	var cells: Array = exp_dict["cells"]
	for row in cells:
		row.fill(false)
	var explored_count := 0
	for row in range(8, 18):
		for col in range(4, 17):
			cells[row][col % 90] = true
			explored_count += 1
	exp_dict["total"] = explored_count
	var loc_nodes: Array = st.runtime()["exploration"]["locationNodes"]
	for i in range(mini(map_nodes.size(), loc_nodes.size())):
		var node: Dictionary = map_nodes[i]
		@warning_ignore("integer_division")
		var cx := int(floorf(float(node.get("x", 0)) / 24.0)) % 90
		@warning_ignore("integer_division")
		var cy := int(int(node.get("y", 0)) / 24)
		if cy >= 0 and cy < 45 and cells[cy][cx]:
			loc_nodes[i] = true
