class_name Uw2SeaActions
extends RefCounted
## Sea docking, landing, scouting, discoveries, sea events, and map teleports.
## Extracted from Uw2SeaScene.

static func port_id_at(s: Uw2SeaScene, x: int, y: int) -> int:
	var wx := posmod(x, Uw2SeaMap.SEA_WORLD_W)
	for i in range(Uw2WorldHelpers.TOTAL_PORTS):
		var r := s.st.port(i)
		if posmod(int(r.get("x", -1)), Uw2SeaMap.SEA_WORLD_W) == wx and int(r.get("y", -1)) == y:
			return i
	return -1

static func nearby_dock_port(s: Uw2SeaScene) -> int:
	if (int(s.st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		return -1
	var fl := s.hero_fl()
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	for off in Uw2SeaScene.DOCK_OFFSETS:
		var tx := posmod(fx + off.x, Uw2SeaMap.SEA_WORLD_W)
		var ty: int = fy + off.y
		var t := s.get_global_sea_tile(tx, ty)
		if Uw2SeaMap.is_dock_tile(t):
			var pid := port_id_at(s, tx, ty)
			if pid >= 0:
				return pid
	return -1

static func disc_near(s: Uw2SeaScene, x: int, y: int) -> int:
	var dis: Array = s.st.tables().get("discoveries", [])
	for i in range(dis.size()):
		var d: Dictionary = dis[i]
		if (int(d.get("flags", 0)) & Uw2Flags.DiscoveryFlag["FOUND"]) != 0:
			continue
		if absi(s.wrap_delta_x(x, int(d.get("x", -999)))) <= 2 and absi(int(d.get("y", -999)) - y) <= 2:
			return i
	return -1

static func disc_at_tile(s: Uw2SeaScene, tx: int, ty: int) -> Variant:
	var dis: Array = s.st.tables().get("discoveries", [])
	var wx := posmod(tx, Uw2SeaMap.SEA_WORLD_W)
	for i in range(dis.size()):
		var d: Dictionary = dis[i]
		var dx := s.wrap_delta_x(int(d.get("x", -999)), wx)
		var dy := ty - int(d.get("y", -999))
		if dx >= 0 and dx < 2 and dy >= 0 and dy < 2:
			return i
	return null

static func prepare_landing(s: Uw2SeaScene) -> Dictionary:
	##:102-124.
	var g := s.st.globals()
	var landed := int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]
	if landed != 0:
		s.land_flag = 0 if landed == Uw2Flags.SeaFlag2["LANDED_SHORE"] else 1
		if landed == Uw2Flags.SeaFlag2["LANDED_DISCOVERY"] and g.get("discoveryId", null) == null:
			var fl0 := s.hero_fl()
			var d0 := disc_near(s, int(fl0.get("x", 0)), int(fl0.get("y", 0)))
			if d0 >= 0:
				g["discoveryId"] = d0
		var did0: Variant = g.get("discoveryId", null)
		var has_disc0 := did0 != null and (int(s.st.discovery(int(did0)).get("flags", 0)) & Uw2Flags.DiscoveryFlag["FOUND"]) == 0
		return {"ok": true, "already_landed": true, "has_discovery": has_disc0}
	var fl := s.hero_fl()
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var best_tx := -1; var best_ty := -1; var best_tile := -1; var best_disc: Variant = null
	for off in Uw2SeaScene.LANDING_OFFSETS:
		var tx := posmod(fx + off.x, Uw2SeaMap.SEA_WORLD_W)
		var ty: int = fy + off.y
		var t := s.get_global_sea_tile(tx, ty)
		if not (Uw2SeaMap.is_plain_tile(t) or Uw2SeaMap.is_site_tile(t)):
			continue
		var d_hit: Variant = disc_at_tile(s, tx, ty)
		if d_hit != null:
			best_tx = tx; best_ty = ty; best_tile = t; best_disc = d_hit
			break
		if best_tile < 0:
			best_tx = tx; best_ty = ty; best_tile = t
	if best_tile < 0:
		return {"ok": false, "already_landed": false, "has_discovery": false}
	if best_disc == null:
		var near_d := disc_near(s, fx, fy)
		if near_d >= 0:
			best_disc = near_d
	g["discoveryId"] = best_disc
	s.land_flag = 0 if best_tile == Uw2SeaMap.SeaTile["PLAIN_SHORE"] else 1
	var has_disc := best_disc != null and (int(s.st.discovery(int(best_disc)).get("flags", 0)) & Uw2Flags.DiscoveryFlag["FOUND"]) == 0
	return {"ok": true, "already_landed": false, "has_discovery": has_disc}

static func get_landing_cells(s: Uw2SeaScene) -> Array[Dictionary]:
	## (8 adjacent landing cells around hero).
	var out: Array[Dictionary] = []
	var fl := s.hero_fl()
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	for off in Uw2SeaScene.LANDING_OFFSETS:
		var tx := posmod(fx + off.x, Uw2SeaMap.SEA_WORLD_W)
		var ty: int = fy + off.y
		if ty < 0 or ty >= Uw2SeaMap.SEA_WORLD_H:
			continue
		var t := s.get_global_sea_tile(tx, ty)
		out.append({
			"wx": tx,
			"wy": ty,
			"tile": t,
			"valid": Uw2SeaMap.is_plain_tile(t) or Uw2SeaMap.is_site_tile(t),
		})
	return out

static func try_land_at(s: Uw2SeaScene, tx: int, ty: int) -> Dictionary:
	## for a chosen world tile.
	var g := s.st.globals()
	if (int(g.get("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0:
		var cur_d: Variant = g.get("discoveryId", null)
		var hd := cur_d != null and (int(s.st.discovery(int(cur_d)).get("flags", 0)) & Uw2Flags.DiscoveryFlag["FOUND"]) == 0
		return {"ok": true, "already_landed": true, "has_discovery": hd, "dock": false}
	var t := s.get_global_sea_tile(tx, ty)
	var d_hit: Variant = null
	for d in range(Uw2WorldHelpers.TOTAL_DISCOVERIES):
		var dr := s.st.discovery(d)
		var dx := s.wrap_delta_x(int(dr.get("x", 0)), tx)
		var dy := ty - int(dr.get("y", 0))
		if dx >= 0 and dx <= 1 and dy >= 0 and dy <= 1:
			d_hit = d
			break
	if d_hit == null:
		var fl := s.hero_fl()
		var near_d := disc_near(s, int(fl.get("x", 0)), int(fl.get("y", 0)))
		if near_d >= 0:
			d_hit = near_d
	g["discoveryId"] = d_hit
	s.land_flag = 0 if t == Uw2SeaMap.SeaTile["PLAIN_SHORE"] else 1
	if Uw2SeaMap.is_plain_tile(t) or Uw2SeaMap.is_site_tile(t):
		var has_disc := d_hit != null and (int(s.st.discovery(int(d_hit)).get("flags", 0)) & Uw2Flags.DiscoveryFlag["FOUND"]) == 0
		return {"ok": true, "already_landed": false, "has_discovery": has_disc, "dock": false}
	if t >= Uw2SeaMap.SeaTile["PORT_MIN"] and t < Uw2SeaMap.SeaTile["SITE_MIN"]:
		return {"ok": false, "already_landed": false, "has_discovery": false, "dock": true}
	return {"ok": false, "already_landed": false, "has_discovery": false, "dock": false}

static func fleet_speed_for(s: Uw2SeaScene, fl: Dictionary) -> int:
	##
	var g := s.st.globals()
	var pf := int(g.get("portFlags", 0))
	var wc := int(g.get("windCur", 0))
	var w_dir := (pf >> 3) & 7
	var w_str := pf & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var c_b := wc & Uw2Flags.SeaWind["STRENGTH_MASK"]
	var c_a := (wc >> 3) & 7
	var adm_v: Variant = fl.get("admiral", null)
	if adm_v == null:
		return 0
	var p := s.st.person(int(adm_v))
	var lv := int(p.get("navLevel", 1))
	var stats: Array = p.get("stats", [])
	var sk := int(stats[1]) if stats.size() > 1 else 50
	var hd := int(fl.get("dir", 0))
	var best := 255
	var fore := 0
	var k := absi(w_dir - hd)
	var k2 := absi(c_a - hd)
	var beat := k >= 3 and k <= 5
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sl := Uw2WorldHelpers.fleet_ship_slot(fl, i)
		if (int(sl.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var sh := s.st.ship(int(sl.get("ship", 0)))
		if (int(sh.get("flags", 0)) & Uw2Flags.ShipFlag["LARGE"]) == 0:
			fore += 1
		var ty := s.st.ship_type(int(sh.get("type", 0)))
		var wf := s.wind_factor(k, int(ty.get("buildLevel", 0)))
		@warning_ignore("integer_division")
		var v := int((wf * int(sl.get("propulsion", 0)) * w_str) / 150)
		@warning_ignore("integer_division")
		v = mini(30, int((v * lv) / 10) + v)
		@warning_ignore("integer_division")
		v = mini(40, int((v * sk) / 75))
		if beat:
			@warning_ignore("integer_division")
			v = int((int(sl.get("turn", 0)) * v) / 100)
		if v < best:
			best = v
	if best < 2 or best == 255:
		best = 2
	if k2 == 0 or k2 == 1 or k2 >= 7:
		best += mini(40 - best, c_b)
	elif k2 >= 3 and k2 <= 5:
		best -= mini(best - 1, c_b)
	return 0 if (w_str == 0 and fore == 0) else best

static func build_scout_report(s: Uw2SeaScene, admiral_id: int) -> Dictionary:
	##
	var p := s.st.person(admiral_id)
	var fl_idx := int(p.get("fleet", 0))
	var fl := s.st.fleet(fl_idx)
	var nat := int(p.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	if nat == 6:
		nat = admiral_id % 6
	var ty := fl_idx % 10
	@warning_ignore("integer_division")
	ty = (int(ty / 5) + 1) if ty != 0 else 0
	var types := Uw2MenuItems.get_menu(Uw2Flags.MenuId["SCOUTED_FLEET_TYPES"])
	var heads := Uw2MenuItems.get_menu(Uw2Flags.MenuId["COMPASS_HEADINGS"])
	var full_nm := Uw2WorldHelpers.person_full_name(p)
	var nat_nm := str(Uw2NameCatalog.COUNTRIES[nat]) if nat >= 0 and nat < Uw2NameCatalog.COUNTRIES.size() else ""
	var type_nm := Uw2TextUtil.clean_text(str(types[ty])) if ty >= 0 and ty < types.size() else ""
	var fdir := int(fl.get("dir", 0))
	var head_nm := Uw2TextUtil.clean_text(str(heads[fdir])) if fdir >= 0 and fdir < heads.size() else ""
	var spd := fleet_speed_for(s, fl)
	var ship_names: PackedStringArray = []
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sl := Uw2WorldHelpers.fleet_ship_slot(fl, i)
		if (int(sl.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		ship_names.append(Uw2TextUtil.clean_text(str(s.st.ship(int(sl.get("ship", 0))).get("name", ""))))
	@warning_ignore("integer_division")
	var lines: Array[String] = [
		"提督：%s" % full_nm,
		"所属：%s %s" % [nat_nm, type_nm],
		"航速：%d 节　航向：%s" % [int(spd / 2), head_nm],
		"舰船 (%d)：%s" % [ship_names.size(), "、".join(ship_names)],
	]
	var suspect_msg := ""
	@warning_ignore("integer_division")
	if int(fl_idx / 10) == 6 and fl_idx != 60:
		var mx := 0
		for pid in Uw2WorldHelpers.party_members(s.st):
			var st_arr: Array = s.st.person(int(pid)).get("stats", [])
			if st_arr.size() > 2:
				mx = maxi(mx, int(st_arr[2]))
		if s.rng.random(90) < mx and s.msgs != null:
			suspect_msg = s.msgs.message_string(Uw2MessageId.SUSPECTED_PIRATE_FLEET, [nat_nm, type_nm])
	return {"title": "侦察报告", "lines": lines, "suspect_msg": suspect_msg}

static func scout_at_world(s: Uw2SeaScene, wx: int, wy: int) -> Dictionary:
	##
	var g := s.st.globals()
	var hero := int(g.get("hero", 0))
	var probes := [Vector2i(0, 0), Vector2i(-1, 0), Vector2i(0, -1), Vector2i(-1, -1), Vector2i(1, 0), Vector2i(0, 1)]
	for d in probes:
		var tx := posmod(wx + d.x, Uw2SeaMap.SEA_WORLD_W)
		var ty: int = wy + d.y
		if ty < 0 or ty >= Uw2SeaMap.SEA_WORLD_H:
			continue
		for pid in range(Uw2WorldHelpers.TOTAL_PORTS):
			var pr := s.st.port(pid)
			if posmod(int(pr.get("x", 0)), Uw2SeaMap.SEA_WORLD_W) != tx or int(pr.get("y", 0)) != ty:
				continue
			if (int(pr.get("region", 0)) & Uw2Flags.PortRegion["DISCOVERED"]) == 0:
				continue
			return {"kind": "port", "port_id": pid, "port_name": Uw2TextUtil.clean_text(str(pr.get("name", "")))}
		var adm_list: Array[int] = []
		for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
			var fl := s.st.fleet(k)
			var ff := int(fl.get("flags", 0))
			if (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (ff & Uw2Flags.FleetFlag["IN_PORT"]) != 0:
				continue
			var adm: Variant = fl.get("admiral", null)
			if adm == null or int(adm) == hero:
				continue
			if posmod(int(fl.get("x", 0)), Uw2SeaMap.SEA_WORLD_W) == tx and int(fl.get("y", 0)) == ty:
				adm_list.append(int(adm))
		if not adm_list.is_empty():
			return {"kind": "fleets", "admirals": adm_list}
	return {"kind": "none"}

static func nearby_land_info(s: Uw2SeaScene) -> Dictionary:
	var fl := s.hero_fl()
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var d_id := disc_near(s, fx, fy)
	var d_name := ""
	if d_id >= 0:
		var df := int(s.st.discovery(d_id).get("flags", 0))
		if (df & (Uw2Flags.DiscoveryFlag["KNOWN"] | Uw2Flags.DiscoveryFlag["FOUND"])) != 0:
			d_name = str(Uw2ColonyAssets.colony_entry(s.st, s.gaiden_assets, d_id).get("name", ""))
	var landed := (int(s.st.get_global("seaFlags2", 0)) & Uw2Flags.SeaFlag2["LANDED_MASK"]) != 0
	if landed:
		return {"landed": true, "count": 1, "discoveryId": d_id, "discoveryName": d_name}
	var cnt := 0
	for off in Uw2SeaScene.LANDING_OFFSETS:
		var tx := posmod(fx + off.x, Uw2SeaMap.SEA_WORLD_W)
		var ty: int = fy + off.y
		var t := s.get_global_sea_tile(tx, ty)
		if Uw2SeaMap.is_plain_tile(t) or Uw2SeaMap.is_site_tile(t):
			cnt += 1
	return {"landed": false, "count": cnt, "discoveryId": d_id, "discoveryName": d_name}

static func _apply_nav_exp(s: Uw2SeaScene, p: Dictionary, exp_gain: int) -> bool:
	var n := 0
	var cur_exp := int(p.get("navExp", 0)) + exp_gain
	var lv := int(p.get("navLevel", 1))
	while true:
		var m_lv := mini(lv, 18)
		var need := m_lv * m_lv * 30
		if need > cur_exp:
			break
		if lv >= 100:
			cur_exp = 0
			break
		n += 1
		cur_exp -= need
		lv += 1
	p["navExp"] = cur_exp
	p["navLevel"] = lv
	if n > 0:
		var stats: Array = p.get("stats", [])
		for i in range(mini(4, stats.size())):
			var v := int(stats[i])
			stats[i] = v + mini(s.rng.random(3), 100 - v)
	return n > 0

static func _location_bits(s: Uw2SeaScene) -> void:
	var exp_dict: Dictionary = s.st.runtime().get("exploration", {})
	var cells: Array = exp_dict.get("cells", [])
	var loc_nodes: Array = exp_dict.get("locationNodes", [])
	for i in range(mini(s.nodes.size(), loc_nodes.size())):
		var nd: Dictionary = s.nodes[i]
		@warning_ignore("integer_division")
		var cx := int(floorf(float(nd.get("x", 0)) / 24.0)) % 90
		@warning_ignore("integer_division")
		var cy := int(int(nd.get("y", 0)) / 24)
		if cy >= 0 and cy < cells.size() and cx < (cells[cy] as Array).size() and bool(cells[cy][cx]):
			loc_nodes[i] = true

static func _sync_used_ships(s: Uw2SeaScene, pid: int) -> void:
	if pid < 0 or pid >= Uw2WorldHelpers.NORMAL_PORTS:
		return
	var cache: Array = s.st.tables().get("usedShipCache", [])
	if cache.is_empty():
		return
	var c0_p: Variant = cache[0].get("port", -1) if cache[0] is Dictionary else -1
	if c0_p != null and int(c0_p) == pid:
		return
	var ci := 0
	while ci < cache.size():
		var ci_p: Variant = cache[ci].get("port", -1) if cache[ci] is Dictionary else -1
		if ci_p != null and int(ci_p) == pid:
			break
		ci += 1
	if ci < cache.size():
		var hit: Dictionary = cache[ci]
		for k in range(ci, 0, -1):
			cache[k] = cache[k - 1]
		cache[0] = hit
		return
	for k in range(cache.size() - 1, 0, -1):
		cache[k] = cache[k - 1]
	var eco_v: Variant = s.st.get_port_economy(pid)
	if eco_v == null or not (eco_v is Dictionary):
		return
	var eco: Dictionary = eco_v
	var sreg := int(eco.get("shipRegion", 0))
	var reg_list: Array = Uw2PortRules.SHIP_TYPES_BY_REGION[sreg] if sreg >= 0 and sreg < Uw2PortRules.SHIP_TYPES_BY_REGION.size() else []
	var ind := int(eco.get("industry", 0))
	var valid_types: Array[int] = []
	for t in reg_list:
		if 10 * int(s.st.ship_type(int(t)).get("shipClass", 0)) <= ind:
			valid_types.append(int(t))
	var new_arr: Array = [null, null, null, null, null]
	var idx := 0
	if not valid_types.is_empty():
		for _n in range(3):
			new_arr[idx] = valid_types[s.rng.random(valid_types.size())]
			idx += 1
	var com_max := int(floorf(float(mini(int(eco.get("commerce", 0)), 680)) / 40.0)) + 1
	for _n in range(2):
		if idx < 5:
			var r_idx := clampi(s.rng.random(com_max), 0, Uw2SeaScene.USED_SHIPYARD_BY_COMMERCE.size() - 1)
			new_arr[idx] = int(Uw2SeaScene.USED_SHIPYARD_BY_COMMERCE[r_idx])
			idx += 1
	cache[0] = {"port": pid, "shipTypes": new_arr}

static func _build_level_up_notice(s: Uw2SeaScene, pid: int, p: Dictionary, kind: int) -> Dictionary:
	var sp_id := s.crew_speaks_id()
	var who_lbl := "助手" if sp_id == pid else ("船长" if kind == 0 else Uw2TextUtil.clean_text(str(p.get("givenName", ""))))
	var txt := "%s的航海等级有所提高。" % who_lbl
	var stats: Array = p.get("stats", [])
	var stat_names := Uw2NameCatalog.STATS
	var raised := ""
	for i in range(mini(3, stats.size())):
		var cur := int(stats[i])
		var v := mini(s.rng.random(3), 100 - cur)
		if v <= 0:
			continue
		stats[i] = cur + v
		if i < stat_names.size():
			raised += "%s、" % str(stat_names[i])
	if not raised.is_empty():
		txt += "\n" + raised + "上升。"
	return {"speaker_id": sp_id, "text": txt, "sfx": 0x0C2E}

static func dock_at(s: Uw2SeaScene, pid: int) -> bool:
	if pid < 0 or pid >= Uw2WorldHelpers.TOTAL_PORTS:
		return false
	var g := s.st.globals()
	g["port"] = pid
	s.stop_navigation()
	Uw2WorldHelpers.append_trade_log(s.st, g, 0, int(g.get("daysAtSea", 0)), 0, 0, pid)
	var p := s.st.port(pid)
	p["region"] = int(p.get("region", 0)) | Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["VISITED"]
	g["weather"] = int(g.get("weather", 0)) & (Uw2Flags.Weather["PENDING"] | Uw2Flags.Weather["PROTECTED"])
	if s.audio != null:
		s.audio.sfx_off()
	s.last_arrival_notices.clear()
	var days := int(g.get("daysAtSea", 0))
	var a := mini(days, 70)
	var b2 := mini(days, 100)
	var g1 := (a * a) << 1
	var g2 := b2 * b2
	var hid := s.st.hero_id()
	var h := s.st.hero_person()
	if _apply_nav_exp(s, h, g1):
		s.last_arrival_notices.append(_build_level_up_notice(s, hid, h, 0))
	for k in range(Uw2Flags.PARTY_SLOTS):
		var n: Variant = s.st.party_crew(k)
		if n == null:
			continue
		var nid := int(n)
		var pv := s.st.person(nid)
		var rl := int(pv.get("role", 0))
		if _apply_nav_exp(s, pv, g1 if (rl == 2 or rl == 3) else g2):
			s.last_arrival_notices.append(_build_level_up_notice(s, nid, pv, 1 if (rl == 2 or rl == 3) else 2))
	_location_bits(s)
	_sync_used_ships(s, pid)
	s.port_scene.enter_port(pid, false)
	s.docked_at_port.emit(pid)
	s.state_changed.emit()
	return true

static func near_admirals(s: Uw2SeaScene, radius: int = 2) -> Array[int]:
	var out: Array[int] = []
	var hero := s.st.hero_id()
	var fl := s.hero_fl()
	var hx := int(fl.get("x", 0))
	var hy := int(fl.get("y", 0))
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		var f := s.st.fleet(k)
		var ff := int(f.get("flags", 0))
		if (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (ff & Uw2Flags.FleetFlag["IN_PORT"]) != 0:
			continue
		var adm: Variant = f.get("admiral", null)
		if adm == null or int(adm) == hero:
			continue
		if absi(s.wrap_delta_x(hx, int(f.get("x", 0)))) <= radius and absi(int(f.get("y", 0)) - hy) <= radius:
			out.append(int(adm))
	return out

static func teleport_to_port(s: Uw2SeaScene, pid: int) -> bool:
	if pid < 0 or pid >= Uw2WorldHelpers.TOTAL_PORTS:
		return false
	var g := s.st.globals()
	var p := s.st.port(pid)
	var fl := s.hero_fl()
	var berth: Variant = s.find_port_sea_coord(int(p.get("x", 0)), int(p.get("y", 0)))
	if berth is Vector2i:
		fl["x"] = berth.x; fl["y"] = berth.y
	else:
		fl["x"] = int(p.get("x", 0)); fl["y"] = int(p.get("y", 0))
	fl["subX"] = 0; fl["subY"] = 0; fl["dir"] = 8; fl["mission"] = 0; fl["routeFlags"] = 0
	p["region"] = int(p.get("region", 0)) | Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["VISITED"]
	s.stop_navigation()
	fl["flags"] = (int(fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["IN_PORT"]) | Uw2Flags.FleetFlag["AT_SEA"]
	g["lastPort"] = null
	g["port"] = pid
	_sync_used_ships(s, pid)
	s.port_scene.enter_port(pid, true)
	s.docked_at_port.emit(pid)
	s.state_changed.emit()
	return true

static func teleport_to_sea_near(s: Uw2SeaScene, tx: int, ty: int) -> bool:
	var pos: Variant = s.find_nearest_sea_coord(tx, ty)
	if not (pos is Vector2i):
		return false
	var fl := s.hero_fl()
	var g := s.st.globals()
	if g.get("port", null) != null:
		g["daysAtSea"] = 0
	g["port"] = null
	g["lastPort"] = null
	s.leave_land_for_map_travel()
	s.stop_navigation()
	fl["x"] = pos.x; fl["y"] = pos.y; fl["subX"] = 0; fl["subY"] = 0; fl["dir"] = 8; fl["mission"] = 0; fl["routeFlags"] = 0
	fl["flags"] = (int(fl.get("flags", 0)) & ~Uw2Flags.FleetFlag["IN_PORT"]) | Uw2Flags.FleetFlag["AT_SEA"]
	s.enter_sea(false)
	s.state_changed.emit()
	return true

static func near(s: Uw2SeaScene, r: int, x: int, y: int) -> bool:
	var fl := s.hero_fl()
	return absi(s.wrap_delta_x(int(fl.get("x", 0)), x)) <= r and absi(int(fl.get("y", 0)) - y) <= r

static func in_sight(s: Uw2SeaScene, r: int, x: int, y: int) -> bool:
	var g := s.st.globals()
	if (int(g.get("weather", 0)) & Uw2Flags.Weather["KIND_MASK"]) == 3:
		return false
	if not near(s, r, x, y):
		return false
	var vx := int(g.get("seaViewX", 0))
	var vy := int(g.get("seaViewY", 0))
	return x >= vx and x < vx + 24 and y >= vy and y < vy + 24

static func _found_notice(s: Uw2SeaScene, kind: int, id: int) -> Dictionary:
	var fame := 50
	if s.region != 0xFFFF:
		s.wm.decode(s.st, s.item, s.region, s.sea_buf)
		s._rebuild_region_cache()
		var fx_u := int(s.st.port(id).get("x", s.hero_fl().get("x", 0))) if kind == 0 else int(s.hero_fl().get("x", 0))
		var fy_u := int(s.st.port(id).get("y", s.hero_fl().get("y", 0))) if kind == 0 else int(s.hero_fl().get("y", 0))
		@warning_ignore("integer_division")
		var uc := int(posmod(fx_u, Uw2SeaMap.SEA_WORLD_W) / 24)
		@warning_ignore("integer_division")
		var ur := int(clampi(fy_u, 0, Uw2SeaMap.SEA_WORLD_H - 1) / 24)
		for dr in range(-1, 2):
			for dc in range(-1, 2):
				var rr := ur + dr
				if rr >= 0 and rr < Uw2SeaMap.SEA_CELL_ROWS:
					s._sea_chunk_cache.erase(rr * Uw2SeaMap.SEA_CELL_COLS + posmod(uc + dc, Uw2SeaMap.SEA_CELL_COLS))
		s._disc_sig = s.calc_disc_sig()
	var txt := Uw2SeaScene.SEA_TEXT_CAPTAIN
	if kind == 0:
		var pname := Uw2TextUtil.clean_text(str(s.st.port(id).get("name", "")))
		txt += Uw2SeaScene.SEA_TEXT_FOUND_PORT % pname
		fame = 50 if id >= Uw2WorldHelpers.NORMAL_PORTS else (25 * int(s.st.get_port_economy(id).get("regionGroup", 0)))
	else:
		txt += Uw2SeaScene.SEA_TEXT_FOUND_VILLAGE
	var hd := s.st.get_hero_data()
	var cur_fame := int(hd.get("adventureFame", 0))
	var gain := mini(Uw2Flags.MAX_FAME - cur_fame, fame)
	if gain > 0:
		hd["adventureFame"] = cur_fame + gain
		if s.msgs != null:
			txt += s.msgs.message_string(Uw2MessageId.ADVENTURE_FAME_INCREASED, [gain])
	return {"speaker_id": -1, "text": txt.strip_edges()}

static func _monster_read(s: Uw2SeaScene, i: int) -> void:
	var rt := s.st.runtime()
	var encs: Array = rt.get("seaEncounters", [])
	var idx := int(rt.get("seaEncounterIndex", 0))
	if i < 0 or i >= encs.size() or idx < 0 or idx >= s.monsters.size():
		return
	var entry: Variant = s.monsters[idx]
	if entry == null or not (entry is Dictionary):
		encs[i] = {"x": 0, "y": 0, "eventId": 0}
	else:
		var d: Dictionary = entry
		encs[i] = {
			"x": int(d.get("x", 0)),
			"y": int(d.get("y", 0)),
			"eventId": int(Uw2BinJson.SEA_ENCOUNTERS.get(str(d.get("event", "")), 0)),
		}

static func _sea_event_fn(s: Uw2SeaScene, n: int) -> bool:
	var hid := s.st.hero_id()
	var find_other := func() -> int:
		for i in range(9, -1, -1):
			var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
			if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"] and int(s.st.crew_slot(i).get("captain", hid)) != hid:
				return i
		return -1
	match n:
		0:
			for i in range(Uw2Flags.FLEET_SHIPS):
				var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
				if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
					continue
				var c := int(sv.get("crew", 0))
				@warning_ignore("integer_division")
				sv["crew"] = c - int((25 * c) / 100)
			return true
		1:
			for id in s.buildings.hero_and_crew():
				var p := s.st.person(id)
				var stats: Array = p.get("stats", [])
				if stats.size() > 4:
					var cur := int(stats[4])
					stats[4] = cur - mini(cur, 10)
			return true
		2:
			var oi := int(find_other.call())
			if oi < 0:
				return false
			s.buildings.remove_ship(oi)
			s.buildings.fleet_recalc()
			return true
		3:
			return true
		4:
			for slot in s.buildings.fleet_slots():
				var cs := s.st.crew_slot(slot)
				var mo := int(cs.get("morale", 0))
				cs["morale"] = mo + mini(10, 100 - mo)
			return true
		5:
			var oi := int(find_other.call())
			if oi < 0:
				return false
			var sv := Uw2WorldHelpers.hero_ship_slot(s.st, oi)
			sv["propulsion"] = int(sv.get("propulsion", 0)) >> 1
			return true
		6:
			for i in range(Uw2Flags.FLEET_SHIPS):
				var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
				if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
					continue
				var cs := s.st.crew_slot(i)
				var cg: Array = cs.get("cargoGoods", [])
				var ca: Array = cs.get("cargoAmts", [])
				for k in range(Uw2Flags.CARGO_SLOTS):
					if k < cg.size(): cg[k] = null
					if k < ca.size(): ca[k] = 0
			return true
		7:
			for i in range(Uw2Flags.FLEET_SHIPS):
				var sv := Uw2WorldHelpers.hero_ship_slot(s.st, i)
				if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
					continue
				var cs := s.st.crew_slot(i)
				var mo := int(cs.get("morale", 0))
				cs["morale"] = mo - mini(mo, 10)
			return true
		8:
			var oi := int(find_other.call())
			if oi < 0:
				return false
			var sv := Uw2WorldHelpers.hero_ship_slot(s.st, oi)
			sv["durability"] = maxi(1, int(sv.get("durability", 1)) >> 1)
			s.fleet_durability()
			return true
		9:
			var p := s.st.hero_person()
			var stats: Array = p.get("stats", [])
			if stats.size() > 7:
				var v := int(stats[7])
				stats[7] = v - mini(v, 30)
			return true
	return false

static func discover(s: Uw2SeaScene) -> Array[Dictionary]:
	var out: Array[Dictionary] = []
	var g := s.st.globals()
	if g.get("port", null) != null:
		return out
	var fl := s.hero_fl()
	var fx := int(fl.get("x", 0))
	var fy := int(fl.get("y", 0))
	var eff_sight := maxi(s.sight, 2)
	var rt := s.st.runtime()
	var encs: Array = rt.get("seaEncounters", [])
	for i in range(mini(10, encs.size())):
		var enc: Dictionary = encs[i]
		if int(enc.get("x", -1)) != fx or int(enc.get("y", -1)) != fy:
			continue
		var ev_id := int(enc.get("eventId", 0))
		enc["x"] = 0
		enc["y"] = 0
		if _sea_event_fn(s, ev_id):
			if s.audio != null:
				s.audio.play_sfx(0x0C44)
			out.append({"speaker_id": -1, "text": Uw2SeaScene.SEA_TEXT_SEA_EVENT})
			if s.msgs != null:
				out.append({"speaker_id": -1, "text": s.msgs.message_string((ev_id + 255) * 2)})
				out.append({"speaker_id": -1, "text": s.msgs.message_string((ev_id + 255) * 2 + 1)})
			s.sea_panel()
		_monster_read(s, i)
		rt["seaEncounterIndex"] = int(rt.get("seaEncounterIndex", 0)) + 1
		return out
	var h_stats: Array = s.st.hero_person().get("stats", [])
	var skill := int(h_stats[3]) if h_stats.size() > 3 else 50
	for i in range(Uw2Flags.PARTY_SLOTS):
		var n: Variant = s.st.party_crew(i)
		if n == null:
			continue
		var ps: Array = s.st.person(int(n)).get("stats", [])
		if ps.size() > 3 and int(ps[3]) > skill:
			skill = int(ps[3])
	var d_scan_key := "%d|%d|%d|%d" % [fx, fy, eff_sight, s._disc_sig]
	if d_scan_key == s._last_disc_scan_key and not s._disc_has_sight_cand:
		return out
	var has_cand := false
	for port_id in range(Uw2WorldHelpers.TOTAL_PORTS):
		var pr := s.st.port(port_id)
		var reg := int(pr.get("region", 0))
		if (reg & (Uw2Flags.PortRegion["DISCOVERED"] | Uw2Flags.PortRegion["HIDDEN"])) != 0:
			continue
		var px := int(pr.get("x", 0))
		var py := int(pr.get("y", 0))
		if not near(s, 2, px, py):
			if not in_sight(s, eff_sight, px, py):
				continue
			has_cand = true
			if s.rng.random(200) >= skill:
				continue
		Uw2WorldHelpers.append_trade_log(s.st, g, 9, port_id, 0, 0)
		pr["region"] = reg | Uw2Flags.PortRegion["DISCOVERED"]
		s._last_disc_scan_key = ""
		out.append(_found_notice(s, 0, port_id))
		return out
	for disc_id in range(Uw2WorldHelpers.TOTAL_DISCOVERIES):
		var dr := s.st.discovery(disc_id)
		var df := int(dr.get("flags", 0))
		if (df & (Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"] | Uw2Flags.DiscoveryFlag["FOUND"])) != 0:
			continue
		var dx := int(dr.get("x", 0))
		var dy := int(dr.get("y", 0))
		if not near(s, 2, dx, dy):
			if not in_sight(s, eff_sight, dx, dy):
				continue
			has_cand = true
			if s.rng.random(200) >= skill:
				continue
		dr["flags"] = df | Uw2Flags.DiscoveryFlag["SEEN_AT_SEA"]
		s._last_disc_scan_key = ""
		out.append(_found_notice(s, 1, 0))
		return out
	s._last_disc_scan_key = d_scan_key
	s._disc_has_sight_cand = has_cand
	return out

static func scout_nearby_summary(s: Uw2SeaScene) -> Array[String]:
	var lines: Array[String] = []
	var fl := s.hero_fl()
	var hx := int(fl.get("x", 0))
	var hy := int(fl.get("y", 0))
	var g := s.st.globals()
	var pf := int(g.get("portFlags", 0))
	var wc := int(g.get("windCur", 0))
	var types := Uw2MenuItems.get_menu(Uw2Flags.MenuId["SCOUTED_FLEET_TYPES"])
	var heads := Uw2MenuItems.get_menu(Uw2Flags.MenuId["COMPASS_HEADINGS"])
	var max_know := 0
	for pid in Uw2WorldHelpers.party_members(s.st):
		var ps: Array = s.st.person(int(pid)).get("stats", [])
		if ps.size() > 2:
			max_know = maxi(max_know, int(ps[2]))
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		if k == s.hero_fleet_ref: continue
		var f := s.st.fleet(k)
		var ff := int(f.get("flags", 0))
		if (ff & Uw2Flags.FleetFlag["AT_SEA"]) == 0 or (ff & Uw2Flags.FleetFlag["IN_PORT"]) != 0: continue
		var dx := s.wrap_delta_x(hx, int(f.get("x", 0)))
		var dy := int(f.get("y", 0)) - hy
		if absi(dx) > 20 or absi(dy) > 20: continue
		var adm: Variant = f.get("admiral", null)
		if adm == null: continue
		var adm_id := int(adm)
		var p := s.st.person(adm_id)
		var name_s := Uw2WorldHelpers.person_full_name(p)
		var nat_idx := int(p.get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
		if nat_idx == 6:
			nat_idx = adm_id % 6
		nat_idx = clampi(nat_idx, 0, Uw2NameCatalog.COUNTRIES.size() - 1)
		var nat_s := str(Uw2NameCatalog.COUNTRIES[nat_idx])
		var ty_rem := k % 10
		@warning_ignore("integer_division")
		var ty := (int(ty_rem / 5) + 1) if ty_rem != 0 else 0
		var ty_s := Uw2TextUtil.clean_text(str(types[ty])) if ty < types.size() else ""
		var spd := int(s.fleet_speed(f, (pf >> 3) & 7, pf & 7, wc & 7, (wc >> 3) & 7) / 2.0)
		var dir_idx := clampi(int(f.get("dir", 0)), 0, heads.size() - 1)
		var head_s := Uw2TextUtil.clean_text(str(heads[dir_idx])) if not heads.is_empty() else ""
		var ships_arr: Array[String] = []
		for si in range(Uw2Flags.FLEET_SHIPS):
			var sv := Uw2WorldHelpers.fleet_ship_slot(f, si)
			if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
				ships_arr.append(Uw2TextUtil.clean_text(str(s.st.ship(int(sv.get("ship", 0))).get("name", ""))))
		var entry := "提督：%s\n所属：%s %s\n航速：%d 节　航向：%s\n舰船 (%d)：%s" % [name_s, nat_s, ty_s, spd, head_s, ships_arr.size(), "、".join(ships_arr)]
		@warning_ignore("integer_division")
		if int(k / 10) == 6 and k != 60 and s.rng.random(90) < max_know and s.msgs != null:
			entry += "\n" + s.msgs.message_string(Uw2MessageId.SUSPECTED_PIRATE_FLEET, [nat_s, ty_s])
		lines.append(entry)
	return lines
