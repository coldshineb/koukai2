class_name Uw2BuildingsLogic
extends RefCounted
## Core building rules: Market, Bank, ItemShop, Shipyard, Wharf & shared helpers.
## Matches {buildings.

var st: Uw2GameState
var rt: Dictionary:
	get:
		return st.globals() if st != null else {}
var msg: Uw2Messages
var art: Uw2ArtRegistry
var gaiden_assets: Uw2GaidenAssets
var rng: Uw2Rng
var port_scene: Uw2PortScene
var story_host: Control = null

var tv_a: int = 0
var girl: int = 0
var aef0: int = 0
var delivery_captain: int = 0
var fleet_ship_count: int = 0
var captain_limit: int = 0
var docked_count: int = 0
var dock_capacity: int = 0
var dock_list: Array = [null, null, null, null, null]
var worship: int = 1
var mosque: int = 0

func _init(p_st: Uw2GameState, _p_rt: Dictionary, p_msg: Uw2Messages, p_art: Uw2ArtRegistry, p_ga: Uw2GaidenAssets, p_rng: Uw2Rng, p_ps: Uw2PortScene) -> void:
	st = p_st
	msg = p_msg
	art = p_art
	gaiden_assets = p_ga
	rng = p_rng
	port_scene = p_ps

var port_id: int:
	get:
		return int(st.get_global("port", 0))

var money: int:
	get:
		return int(st.get_global("money", 0))
	set(v):
		Uw2WorldHelpers.set_hero_money(st, v)

func cap_msg(id: int, args: Array = []) -> String:
	return msg.message_string(id, args).strip_edges()

func goods_name(g: int) -> String:
	if st.is_gaiden and gaiden_assets != null:
		var gn: Variant = gaiden_assets.script_names.get("goods", null)
		if gn is Array and g >= 0 and g < gn.size():
			return Uw2TextUtil.clean_text(str(gn[g]))
	if g >= 0 and g < Uw2NameCatalog.GOODS.size():
		return Uw2NameCatalog.GOODS[g]
	return ""

func nation_name(n: int) -> String:
	if n >= 0 and n < Uw2NameCatalog.COUNTRIES.size():
		return Uw2NameCatalog.COUNTRIES[n]
	return ""

func liquor_name(idx: int) -> String:
	if idx >= 0 and idx < Uw2NameCatalog.LIQUORS.size():
		return Uw2NameCatalog.LIQUORS[idx]
	return ""

func is_capital() -> bool:
	return Uw2WorldHelpers.is_capital_port(st, port_id)

func colony_church() -> bool:
	return port_scene != null and port_scene.colony_church()

func building_label(kind: int) -> String:
	return Uw2SpeakerNames.get_port_building_label(kind, st.is_gaiden, port_id, colony_church())

func building_art_url(kind: int) -> String:
	var is_mosque := kind == 10 and colony_church()
	var bld_id := 14 if is_mosque else kind
	var u := art.building_url(bld_id)
	if not u.is_empty():
		return u
	return art.graph_url("GRAPH.DAT", 0x14 if is_mosque else kind + 6)

func fleet_slots() -> Array[int]:
	var out: Array[int] = []
	for i in range(Uw2Flags.FLEET_SHIPS):
		var f := int(Uw2WorldHelpers.hero_ship_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]
		if f == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			out.append(i)
	return out

func slot_state(i: int) -> int:
	return int(Uw2WorldHelpers.hero_or_dock_slot(st, i).get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]

func swap_slots(a: int, b: int) -> void:
	Uw2WorldHelpers.swap_ship_and_crew_slots(st, a, b)

func compact_slots() -> void:
	for i in range(9):
		if slot_state(i) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		for j in range(i + 1, Uw2Flags.FLEET_SHIPS):
			if slot_state(j) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
				swap_slots(i, j)
				break
	for i in range(10, Uw2WorldHelpers.TOTAL_SHIPS - 1):
		var f := slot_state(i)
		if f == Uw2Flags.ShipSlotFlag["ACTIVE"] or f == Uw2Flags.ShipSlotFlag["BUILDING"]:
			continue
		for j in range(i + 1, Uw2WorldHelpers.TOTAL_SHIPS):
			if slot_state(j) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
				swap_slots(i, j)
				break

func free_slot_list() -> Array[int]:
	var out: Array[int] = []
	for i in range(10, 40):
		var f := slot_state(i)
		if f != Uw2Flags.ShipSlotFlag["ACTIVE"] and f != Uw2Flags.ShipSlotFlag["BUILDING"]:
			out.append(i)
	for i in range(10):
		var f := slot_state(i)
		if f != Uw2Flags.ShipSlotFlag["ACTIVE"] and f != Uw2Flags.ShipSlotFlag["BUILDING"]:
			out.append(i)
	return out

func hero_and_crew() -> Array[int]:
	var out: Array[int] = [st.hero_id()]
	for pid in Uw2WorldHelpers.party_members(st):
		out.append(int(pid))
	return out

func captain_candidates() -> Array:
	return Uw2WorldHelpers.collect_available_captains(st)

func role_member(role: int) -> int:
	for i in range(Uw2Flags.PARTY_SLOTS):
		var n: Variant = st.party_crew(i)
		if n != null and int(st.person(int(n)).get("role", 6)) == role:
			return int(n)
	return -1

func fleet_recalc() -> void:
	Uw2WorldHelpers.update_fleet_strength(Uw2WorldHelpers.hero_fleet(st))

func cargo_used(slot: int) -> int:
	var cs := st.crew_slot(slot)
	var cg: Array = cs.get("cargoGoods", [])
	var ca: Array = cs.get("cargoAmts", [])
	return Uw2FleetRules.calc_cargo_used(int(cs.get("water", 0)), int(cs.get("food", 0)), int(cs.get("material", 0)), int(cs.get("ammo", 0)), cg, ca)

func load_total(slot: int) -> int:
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
	var c_idx := int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["CANNON_MASK"]
	return Uw2FleetRules.calc_ship_load_total(cargo_used(slot), Uw2PortRules.cannon_weight(c_idx, st.is_gaiden), int(sv.get("guns", 0)), int(sv.get("crew", 0)))

func ship_speed(slot: int) -> int:
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
	var ship := st.ship(int(sv.get("ship", 0)))
	var t := int(ship.get("type", 0)) if ship.get("type", null) != null else 0
	var stype := st.ship_type(t)
	var cs := st.crew_slot(slot)
	var cap := st.person(int(cs.get("captain", st.hero_id())))
	var stats: Array = cap.get("stats", [])
	var sailing := int(stats[1]) if stats.size() > 1 else 50
	return Uw2FleetRules.calc_ship_speed({
		"speedRate": int(Uw2PortRules.SHIP_TYPE_SPEED_RATES[t]),
		"propulsion": int(sv.get("propulsion", 0)),
		"sailRatio": int(cs.get("lookRatio", 50)),
		"crew": int(sv.get("crew", 0)),
		"minCrew": int(stype.get("minCrew", 1)),
		"loadTotal": load_total(slot),
		"capacity": int(stype.get("capacity", 100)),
		"captainNavLevel": int(cap.get("navLevel", 1)),
		"captainSailing": sailing,
	})

func price_index() -> int:
	var eco := st.get_port_economy(port_id)
	var prices: Array = eco.get("prices", [])
	var v := 0
	for i in range(mini(10, prices.size())):
		v += int(prices[i])
	@warning_ignore("integer_division")
	return int(v / 10)

func ship_price(slot: int) -> int:
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
	var ship := st.ship(int(sv.get("ship", 0)))
	var tid := int(ship.get("type", 0)) if ship.get("type", null) != null else 0
	return Uw2FleetRules.calc_ship_price(ship, st.ship_type(tid), price_index())

func remove_ship(slot: int) -> void:
	var cs := st.crew_slot(slot)
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot)
	if Uw2WorldHelpers.can_release_ship_record(st, slot):
		var ship := st.ship(int(sv.get("ship", 0)))
		ship["type"] = null
		ship["maxGuns"] = 0
		ship["flags"] = 0
		ship["maxCargo"] = 0
		ship["maxCrew"] = 0
	sv["propulsion"] = 0xFF
	sv["turn"] = 0xFF
	sv["maxDurability"] = 0xFF
	sv["durability"] = 0xFF
	sv["guns"] = 0xFF
	sv["crew"] = 0
	sv["flags"] = 0
	cs["ammo"] = 0
	cs["material"] = 0
	cs["food"] = 0
	cs["water"] = 0
	var cg: Array = cs.get("cargoGoods", [])
	var ca: Array = cs.get("cargoAmts", [])
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k < cg.size(): cg[k] = null
		if k < ca.size(): ca[k] = 0
	cs["loadTotal"] = 0
	var cap_id := int(cs.get("captain", Uw2Flags.EMPTY_SLOT))
	if cap_id != st.hero_id() and cap_id < Uw2WorldHelpers.TOTAL_PERSONS:
		st.person(cap_id)["role"] = 6
	cs["captain"] = Uw2Flags.EMPTY_SLOT
	cs["morale"] = 0
	cs["figurehead"] = 0
	cs["navRatio"] = 25
	cs["lookRatio"] = 50

func invest(kind: String, amount: int) -> void:
	var eco := st.get_port_economy(port_id)
	var p := st.port(port_id)
	var old_owner := int(p.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	var key := "commerceInvest" if kind == "commerce" else "industryInvest"
	eco[key] = int(eco.get(key, 0)) + amount
	money = money - amount
	var nation := int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	var base_stat := maxi(1, int(eco.get(kind, 1)))
	Uw2WorldHelpers.transfer_port_influence(p, eco, nation, float(amount) / float(base_stat))
	_invest_owner(old_owner)

func _invest_owner(old: int = -1) -> void:
	var eco := st.get_port_economy(port_id)
	var p := st.port(port_id)
	var nat := int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["NATION_MASK"]
	var hd := st.get_hero_data()
	var cs_arr: Array = hd.get("countryStanding", [])
	if old < 0:
		old = int(p.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
	var owner := Uw2WorldHelpers.resolve_port_owner(p, eco, -1, port_id)
	if old != 6 and owner != old and old != nat and old < cs_arr.size():
		var cur_old := int(cs_arr[old])
		cs_arr[old] = cur_old - mini(5, cur_old)
	if old != nat and owner == nat:
		var tf := int(hd.get("tradeFame", 0))
		var add := int(eco.get("industry", 0)) + int(eco.get("commerce", 0))
		hd["tradeFame"] = tf + mini(Uw2Flags.MAX_FAME - tf, add)
		if nat < cs_arr.size():
			cs_arr[nat] = mini(int(cs_arr[nat]) + 5, 200)

# ---------------- Market (交易所) ----------------
func market_cat(g: int) -> int:
	return Uw2Economy.goods_category(g, Uw2PortRules.GOODS_CATEGORY_ENDS)

func market_sup(g: int) -> int:
	var prices: Array = st.get_port_economy(port_id).get("prices", [])
	var c := market_cat(g)
	return int(prices[c]) if c >= 0 and c < prices.size() else 50

func market_licensed() -> bool:
	return Uw2Economy.has_trade_license(int(st.port(port_id).get("region", 0)), Uw2WorldHelpers.inventory_items(st))

func market_buy_price(i: int) -> int:
	var eco := st.get_port_economy(port_id)
	var reg := st.region_price(int(eco.get("priceRegion", 0)))
	var buy_goods: Array = reg.get("buyGoods", [])
	var buy_base: Array = reg.get("buyBase", [])
	var regional: Variant = buy_goods[i] if (i < 9 and i < buy_goods.size()) else null
	var good := int(regional) if regional != null else (int(eco.get("specialtyGood", 0)) if eco.get("specialtyGood", null) != null else 0)
	var base := int(buy_base[i]) if (regional != null and i < buy_base.size()) else int(eco.get("specialtyBase", 0))
	return Uw2Economy.calc_buy_price(market_sup(good), base, market_licensed())

func market_sell_price(g: int) -> int:
	var eco := st.get_port_economy(port_id)
	var spec: Variant = eco.get("specialtyGood", null)
	var is_spec := spec != null and int(spec) == g
	var reg := st.region_price(int(eco.get("priceRegion", 0)))
	var sb: Array = reg.get("sellBase", [])
	var base := int(eco.get("specialtyBase", 0)) if is_spec else (int(sb[g]) if g < sb.size() else 0)
	return Uw2Economy.calc_sell_price(market_sup(g), base, is_spec)

func market_region_buy(g: int) -> int:
	var eco := st.get_port_economy(port_id)
	var reg := st.region_price(int(eco.get("priceRegion", 0)))
	var buy_goods: Array = reg.get("buyGoods", [])
	for i in range(mini(9, buy_goods.size())):
		if buy_goods[i] != null and int(buy_goods[i]) == g:
			return market_buy_price(i)
	return 0

func market_buy_goods() -> Array:
	var eco := st.get_port_economy(port_id)
	var reg := st.region_price(int(eco.get("priceRegion", 0)))
	var bg: Array = reg.get("buyGoods", [])
	var bl: Array = reg.get("buyLevels", [])
	var commerce := int(eco.get("commerce", 0))
	var out := []
	var g := 0
	while g < 9:
		var code_v: Variant = bg[g] if g < bg.size() else null
		if code_v == null:
			break
		var code := int(code_v)
		var lvl := int(bl[g]) if g < bl.size() else 0
		if 10 * lvl <= commerce:
			out.append({"v": g, "code": code, "name": goods_name(code), "price": market_buy_price(g), "idx": market_sup(code) + 50, "isSpec": false})
		g += 1
	var sg: Variant = eco.get("specialtyGood", null)
	if sg != null and 10 * int(eco.get("specialtyLevel", 0)) <= commerce and market_sup(int(sg)) < 90:
		var code := int(sg)
		out.append({"v": g, "code": code, "name": goods_name(code), "price": market_buy_price(g), "idx": market_sup(code) + 50, "isSpec": true})
	return out

func market_execute_buy(ship_slot: int, good_code: int, committed_qty: int, unit_price: int) -> bool:
	var cs := st.crew_slot(ship_slot)
	var ship := st.ship(int(Uw2WorldHelpers.hero_or_dock_slot(st, ship_slot).get("ship", 0)))
	var free := int(ship.get("maxCargo", 0)) - cargo_used(ship_slot)
	var held := int(Uw2CommodityCargo.inspect_commodity(cs, good_code)["quantity"])
	if committed_qty <= 0 or committed_qty > free or committed_qty * unit_price > money:
		return false
	if not Uw2CommodityCargo.set_commodity_quantity(cs, good_code, held + committed_qty):
		return false
	Uw2WorldHelpers.append_trade_log(st, rt, 0x0C, good_code, unit_price, committed_qty)
	money = money - committed_qty * unit_price
	var eco := st.get_port_economy(port_id)
	var shift := Uw2Economy.calc_buy_price_shift(committed_qty * unit_price, int(eco.get("commerce", 0)))
	var cat := market_cat(good_code)
	var prices: Array = eco.get("prices", [])
	prices[cat] = Uw2Economy.clamp_price_index_up(int(prices[cat]), int(shift["catDelta"]))
	for i in range(10):
		prices[i] = Uw2Economy.clamp_price_index_up(int(prices[i]), int(shift["allDelta"]))
	cs["loadTotal"] = load_total(ship_slot)
	return true

func market_execute_sell(ship_slot: int, good_code: int, committed_qty: int, unit_price: int) -> bool:
	var cs := st.crew_slot(ship_slot)
	var held := int(Uw2CommodityCargo.inspect_commodity(cs, good_code)["quantity"])
	var proceeds := committed_qty * unit_price
	if committed_qty <= 0 or committed_qty > held or proceeds <= 0 or proceeds > Uw2Flags.MAX_CASH - money:
		return false
	if not Uw2CommodityCargo.set_commodity_quantity(cs, good_code, held - committed_qty):
		return false
	money = money + proceeds
	var eco := st.get_port_economy(port_id)
	var shift := Uw2Economy.calc_sell_price_shift(proceeds, int(eco.get("commerce", 0)))
	var cat := market_cat(good_code)
	var prices: Array = eco.get("prices", [])
	prices[cat] = Uw2Economy.clamp_price_index_down(int(prices[cat]), int(shift["catDelta"]))
	for i in range(10):
		prices[i] = Uw2Economy.clamp_price_index_down(int(prices[i]), int(shift["allDelta"]))
	cs["loadTotal"] = load_total(ship_slot)
	return true

# ---------------- Bank (银行) ----------------
func bank_bal() -> int:
	return Uw2WorldHelpers.bank_balance(st)

func bank_store(v: int, mode: String = "normal") -> void:
	var enc := Uw2Economy.encode_bank_balance(v, mode)
	st.set_global("bankQuotient", int(enc["quotient"]))
	st.set_global("bankRem", int(enc["rem"]))

# ---------------- ItemShop (道具店) ----------------
func is_night_market() -> bool:
	var t := int(rt.get("time", 12))
	return t >= 6 and t < 9

func shop_items() -> Array[int]:
	var arr: Array = st.get_port_economy(port_id).get("shopItems", [])
	var n := 4 if is_night_market() else 3
	var out: Array[int] = []
	for i in range(mini(n, arr.size())):
		if arr[i] != null:
			out.append(int(arr[i]))
	return out

# ---------------- Shipyard (造船厂) ----------------
func shipyard_funds(trade_slot: int) -> int:
	@warning_ignore("integer_division")
	var rebate := 0 if trade_slot < 0 else int(ship_price(trade_slot) / 2)
	return money + rebate

func buildable_ship_types() -> Array[int]:
	var eco := st.get_port_economy(port_id)
	var ind := int(eco.get("industry", 0))
	var sr := int(eco.get("shipRegion", 0))
	var row: Array = Uw2PortRules.SHIP_TYPES_BY_REGION[sr] if sr >= 0 and sr < Uw2PortRules.SHIP_TYPES_BY_REGION.size() else []
	var out: Array[int] = []
	for t_v in row:
		var tid := int(t_v)
		if 10 * int(st.ship_type(tid).get("shipClass", 0)) <= ind:
			out.append(tid)
	return out

func used_ships() -> Array:
	var cache := st.used_ship_cache(0)
	var arr: Array = cache.get("shipTypes", [])
	var out := []
	for i in range(mini(5, arr.size())):
		if arr[i] != null:
			out.append({"cacheIdx": i, "type": int(arr[i])})
	return out

func alloc_ship_record(n: int, slot_idx: int, type_id: int, is_trade: bool, captain_id: int, ship_name: String) -> Dictionary:
	var tmpl := st.ship(type_id + Uw2WorldHelpers.TOTAL_SHIPS)
	var stype := st.ship_type(type_id)
	var sv := Uw2WorldHelpers.hero_or_dock_slot(st, slot_idx)
	var cs := st.crew_slot(slot_idx)
	var ship := st.ship(n)
	ship["maxGuns"] = int(stype.get("maxGuns", 0))
	ship["type"] = type_id
	ship["flags"] = int(tmpl.get("flags", 0))
	ship["maxCrew"] = int(tmpl.get("maxCrew", 0))
	ship["maxCargo"] = int(stype.get("capacity", 0)) - int(ship["maxGuns"]) - int(ship["maxCrew"])
	@warning_ignore("integer_division")
	var d := int(9 * int(stype.get("durability", 10)) / 10)
	@warning_ignore("integer_division")
	sv["maxDurability"] = d - int(d / 15)
	sv["durability"] = sv["maxDurability"]
	sv["turn"] = int(stype.get("turn", 0))
	sv["propulsion"] = int(stype.get("propulsion", 0))
	sv["guns"] = mini(int(sv.get("guns", 0)), int(ship["maxGuns"])) if is_trade else 0
	sv["crew"] = mini(int(sv.get("crew", 0)), int(ship["maxCrew"])) if is_trade else 0
	if int(sv["crew"]) == 0:
		cs["morale"] = 0
	sv["ship"] = n
	if not is_trade:
		sv["flags"] = Uw2Flags.ShipSlotFlag["ACTIVE"]
	elif int(sv["guns"]) == 0:
		sv["flags"] = int(sv.get("flags", 0)) & ~Uw2Flags.ShipSlotFlag["CANNON_MASK"]
	cs["water"] = (int(cs.get("water", 0)) % 10) if is_trade else 0
	cs["food"] = (int(cs.get("food", 0)) % 10) if is_trade else 0
	cs["material"] = 0
	cs["ammo"] = 0
	cs["navRatio"] = 25
	cs["lookRatio"] = 50
	cs["captain"] = captain_id
	cs["figurehead"] = 0
	var cg: Array = cs.get("cargoGoods", [])
	var ca: Array = cs.get("cargoAmts", [])
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k < cg.size(): cg[k] = null
		if k < ca.size(): ca[k] = 0
	cs["loadTotal"] = load_total(slot_idx)
	ship["name"] = ship_name
	return {"slot": sv, "crew": cs, "ship": ship}

func ship_leftovers(slot: int, remainder_slot: int = -1) -> Dictionary:
	var src := st.crew_slot(slot)
	var water := int(src.get("water", 0))
	var food := int(src.get("food", 0))
	if remainder_slot >= 0:
		var dst := st.crew_slot(remainder_slot)
		var dw := int(dst.get("water", 0))
		var df := int(dst.get("food", 0))
		water += dw % 10
		food += df % 10
		dst["water"] = dw - (dw % 10) + (water % 10)
		dst["food"] = df - (df % 10) + (food % 10)
	var size := 4 + Uw2Flags.CARGO_SLOTS
	var goods := []
	goods.resize(size)
	goods.fill(null)
	var amt := []
	amt.resize(size)
	amt.fill(0)
	var count := [0]
	var add := func(code: Variant, a: int) -> void:
		if code == null or a <= 0:
			return
		var idx: int = count[0]
		goods[idx] = int(code)
		amt[idx] = a
		count[0] = idx + 1
	@warning_ignore("integer_division")
	add.call(Uw2Flags.Supply["WATER"], int(water / 10))
	@warning_ignore("integer_division")
	add.call(Uw2Flags.Supply["FOOD"], int(food / 10))
	add.call(Uw2Flags.Supply["MATERIAL"], int(src.get("material", 0)))
	add.call(Uw2Flags.Supply["AMMO"], int(src.get("ammo", 0)))
	var cg: Array = src.get("cargoGoods", [])
	var ca: Array = src.get("cargoAmts", [])
	for k in range(Uw2Flags.CARGO_SLOTS):
		if k < cg.size() and k < ca.size():
			add.call(cg[k], int(ca[k]))
	return {"goods": goods, "amt": amt} if int(count[0]) > 0 else {}

func find_mate() -> bool:
	var cands := captain_candidates()
	if cands.is_empty():
		return false
	delivery_captain = int(cands[0])
	return true

func sell_done(slot: int, balance: int, captain_swap_slot: int = -1) -> void:
	var cs := st.crew_slot(slot)
	if captain_swap_slot >= 0:
		var cs2 := st.crew_slot(captain_swap_slot)
		cs["captain"] = cs2.get("captain", Uw2Flags.EMPTY_SLOT)
		cs2["captain"] = st.hero_id()
	money = balance
	remove_ship(slot)

## Sells several fleet ships in one go while keeping `keep_slot`.
## Merges leftovers by good code (preserving distinct items across ships), stops before exceeding
## MAX_CASH without double-counting earned gold, and reports the exact number of ships sold.
func sell_batch(slots: Array, keep_slot: int) -> Dictionary:
	var sellable: Array[int] = []
	for s_v in slots:
		var s := int(s_v)
		if s == keep_slot or slot_state(s) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		if not sellable.has(s):
			sellable.append(s)
	if sellable.is_empty():
		return {"left": {}, "gained": 0, "sold": 0}
	var gained := 0
	var sold := 0
	var left_order: Array[int] = []
	var left_totals := {}
	for s3 in sellable:
		@warning_ignore("integer_division")
		var price := int(ship_price(s3) / 2)
		if money + price > Uw2Flags.MAX_CASH:
			break
		if int(st.crew_slot(keep_slot).get("captain", Uw2Flags.EMPTY_SLOT)) != st.hero_id() and int(st.crew_slot(s3).get("captain", Uw2Flags.EMPTY_SLOT)) == st.hero_id():
			var cs_keep := st.crew_slot(keep_slot)
			var cs_hero := st.crew_slot(s3)
			var keep_cap := int(cs_keep.get("captain", Uw2Flags.EMPTY_SLOT))
			cs_keep["captain"] = st.hero_id()
			cs_hero["captain"] = keep_cap
		var l := ship_leftovers(s3, keep_slot)
		if not l.is_empty():
			var lg: Array = l["goods"]
			var la: Array = l["amt"]
			for k in range(mini(lg.size(), la.size())):
				if lg[k] == null or int(la[k]) <= 0:
					continue
				var code := int(lg[k])
				if not left_totals.has(code):
					left_totals[code] = 0
					left_order.append(code)
				left_totals[code] = int(left_totals[code]) + int(la[k])
		sell_done(s3, money + price)
		gained += price
		sold += 1
	var left: Dictionary = {}
	if not left_order.is_empty():
		var out_size := maxi(4 + Uw2Flags.CARGO_SLOTS, left_order.size())
		var out_goods := []
		out_goods.resize(out_size)
		out_goods.fill(null)
		var out_amt := []
		out_amt.resize(out_size)
		out_amt.fill(0)
		for idx in range(left_order.size()):
			var c := left_order[idx]
			out_goods[idx] = c
			out_amt[idx] = int(left_totals[c])
		left = {"goods": out_goods, "amt": out_amt}
	if sold > 0:
		compact_slots()
		fleet_recalc()
	return {"left": left, "gained": gained, "sold": sold}

# ---------------- Wharf (码头) ----------------
func wharf_unit_price(item_kind: int) -> int:
	var cat := Uw2Economy.get_wharf_supply_price_category(item_kind)
	if cat < 0:
		return 0
	var prices: Array = st.get_port_economy(port_id).get("prices", [])
	var p := int(prices[cat]) if cat < prices.size() else 50
	return Uw2Economy.calc_wharf_supply_unit_price(p, item_kind)

func dock_scan() -> void:
	fleet_ship_count = fleet_slots().size()
	captain_limit = mini(hero_and_crew().size(), 10)
	dock_list = [null, null, null, null, null]
	docked_count = 0
	var tag := port_id | Uw2Flags.DOCKED_CAPTAIN
	for i in range(10, Uw2WorldHelpers.TOTAL_SHIPS):
		if int(st.crew_slot(i).get("captain", Uw2Flags.EMPTY_SLOT)) == tag and slot_state(i) == Uw2Flags.ShipSlotFlag["ACTIVE"]:
			dock_list[docked_count] = i
			docked_count += 1
	dock_capacity = docked_count
	for i in range(10, Uw2WorldHelpers.TOTAL_SHIPS):
		if dock_capacity >= 5:
			break
		var f := slot_state(i)
		if f != Uw2Flags.ShipSlotFlag["ACTIVE"] and f != Uw2Flags.ShipSlotFlag["BUILDING"]:
			dock_list[dock_capacity] = i
			dock_capacity += 1
