class_name Uw2BuildingsExtra
extends RefCounted
## Tavern, Gamble, Inn, Church, Fortune, House, Office, Palace & Story Talk helpers.
## Matches {tavern/*.

var b: Uw2BuildingsLogic
var st: Uw2GameState
var rt: Dictionary:
	get:
		return b.rt if b != null else {}
var msg: Uw2Messages
var art: Uw2ArtRegistry
var gaiden_assets: Uw2GaidenAssets
var rng: Uw2Rng

var mate_no: int = 0

func _init(p_b: Uw2BuildingsLogic) -> void:
	b = p_b
	st = b.st
	msg = b.msg
	art = b.art
	gaiden_assets = b.gaiden_assets
	rng = b.rng

func lat_long_text(x: int, y: int) -> String:
	var v := Uw2PortRules.EQUATOR_Y - y
	var lon_msg := 0x80
	var lon_off := (x + (Uw2PortRules.SEA_WORLD_W - Uw2PortRules.GREENWICH_X)) % Uw2PortRules.SEA_WORLD_W
	if lon_off > int(Uw2PortRules.SEA_WORLD_W / 2):
		lon_msg = 0x81
		lon_off = Uw2PortRules.SEA_WORLD_W - lon_off
	@warning_ignore("integer_division")
	var lat_deg := int((absi(v) << 3) / 0x39)
	@warning_ignore("integer_division")
	var lon_deg := int(lon_off / 6)
	var lat_s := b.cap_msg(0x7E if v >= 0 else 0x7F, [lat_deg])
	var lon_s := b.cap_msg(lon_msg, [lon_deg])
	return lat_s + lon_s

func port_persons_all() -> Array[int]:
	var g := st.globals()
	var hero := st.hero_id()
	var p_rec := st.port(b.port_id)
	var px := int(p_rec.get("x", 0))
	var py := int(p_rec.get("y", 0))
	var h_fleet := int(st.hero_person().get("fleet", 0))
	var out: Array[int] = []
	for i in range(Uw2WorldHelpers.TOTAL_PERSONS):
		if i == hero:
			continue
		var p := st.person(i)
		if (int(p.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) == 0:
			continue
		var f := int(p.get("fleet", 0))
		var sp: Variant = p.get("stayPort", null)
		if (sp != null and int(sp) == b.port_id) or f == h_fleet:
			out.append(i)
			continue
		if f >= Uw2WorldHelpers.TOTAL_FLEETS:
			continue
		var fl := st.fleet(f)
		if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["IN_PORT"]) != 0 and int(fl.get("x", -1)) == px and int(fl.get("y", -1)) == py:
			out.append(i)
	return out

func port_talkers() -> Dictionary:
	var all := port_persons_all()
	var talkers: Array[int] = []
	for pid in all:
		if (int(st.person(pid).get("flags", 0)) & Uw2Flags.PersonTrait["IN_TAVERN"]) == 0:
			talkers.append(pid)
	return {"talkers": talkers, "total": all.size()}

func tavern_talkers() -> Dictionary:
	var all := port_persons_all()
	var talkers: Array[int] = []
	for pid in all:
		if (int(st.person(pid).get("flags", 0)) & Uw2Flags.PersonTrait["IN_TAVERN"]) != 0:
			talkers.append(pid)
	return {"talkers": talkers, "total": all.size()}

func inn_greet_text(n: int) -> String:
	var hero := st.hero_person()
	var mate := st.person(n)
	var f := int(mate.get("fleet", Uw2Flags.PersonFleet["NONE"]))
	if int(hero.get("fleet", 0)) == f:
		return b.cap_msg(Uw2MessageId.CREW_GLAD_TO_BE_ASHORE + rng.random(3))
	if f < 70 and f >= 60:
		return b.cap_msg(Uw2MessageId.HOSTILE_CAPTAIN_WARNING + rng.random(2))
	var lead := b.cap_msg(Uw2MessageId.ASK_CREW_BUSINESS)
	if f == Uw2Flags.EMPTY_SLOT:
		return "%s\n%s" % [lead, b.cap_msg(Uw2MessageId.INTRODUCE_DRIFTER)]
	var kinds := Uw2MenuItems.get_menu(Uw2Flags.MenuId["FLEET_KINDS"])
	var r := f % 10
	@warning_ignore("integer_division")
	var kind_idx := (int(r / 5) + 1) if r != 0 else 0
	var kind := str(kinds[kind_idx]) if kind_idx < kinds.size() else ""
	@warning_ignore("integer_division")
	var nation := b.nation_name(int(f / 10))
	var role := int(mate.get("role", 6))
	var roles := Uw2NameItems.crew_role_items()
	var gname := str(mate.get("givenName", ""))
	var body := b.cap_msg(Uw2MessageId.INTRODUCE_CAPTAIN, [nation, kind, gname]) if role == 1 else b.cap_msg(Uw2MessageId.INTRODUCE_CREW_MEMBER, [nation, kind, roles[role] if role < roles.size() else "", gname])
	return "%s\n%s" % [lead, body]

func chat_intro_text(who: int) -> String:
	var mate := st.person(who)
	b.aef0 = 0
	var hero := st.hero_person()
	var f := int(mate.get("fleet", Uw2Flags.PersonFleet["NONE"]))
	if int(hero.get("fleet", 0)) == f:
		var r := rng.random(3)
		return b.cap_msg(0x86 if r == 0 else (0x87 if r == 1 else 0x88))
	if f < 70 and f >= 60:
		b.aef0 = 1
		return b.cap_msg(Uw2MessageId.HOSTILE_CAPTAIN_WARNING + rng.random(2))
	var lead := b.cap_msg(Uw2MessageId.ASK_BUSINESS)
	if f == Uw2Flags.EMPTY_SLOT:
		return "%s\n%s" % [lead, b.cap_msg(Uw2MessageId.DRIFTER_INTRODUCTION)]
	var kinds := Uw2MenuItems.get_menu(Uw2Flags.MenuId["TAVERN_FLEET_KINDS"])
	var r := f % 10
	@warning_ignore("integer_division")
	var kind_idx := (int(r / 5) + 1) if r != 0 else 0
	var kind := str(kinds[kind_idx]) if kind_idx < kinds.size() else ""
	@warning_ignore("integer_division")
	var nation := b.nation_name(int(f / 10))
	var role := int(mate.get("role", 6))
	var roles := Uw2NameItems.crew_role_items()
	var gname := str(mate.get("givenName", ""))
	var body := b.cap_msg(Uw2MessageId.INTRODUCE_NAVIGATOR, [nation, kind, gname]) if role == 1 else b.cap_msg(Uw2MessageId.INTRODUCE_NAVIGATOR_WITH_TITLE, [nation, kind, roles[role] if role < roles.size() else "", gname])
	return "%s\n%s" % [lead, body]

func tavern_girl_a() -> int:
	if (int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["FEMALE"]) != 0:
		return 0
	var arr: Array = st.tables().get("barmaids", [])
	for i in range(arr.size()):
		var bm: Dictionary = arr[i]
		var fl := int(bm.get("flags", 0))
		if int(bm.get("port", -1)) == b.port_id and (fl & Uw2Flags.BarmaidFlag["IN_SHOP"]) != 0 and (fl & Uw2Flags.BarmaidFlag["SPECIAL"]) != 0:
			return i + 1
	return 0

func tavern_girl() -> int:
	var hero_face := int(st.hero_person().get("face", 0))
	var arr: Array = st.tables().get("barmaids", [])
	for i in range(arr.size()):
		var bm: Dictionary = arr[i]
		var fl := int(bm.get("flags", 0))
		if int(bm.get("port", -1)) == b.port_id and (fl & Uw2Flags.BarmaidFlag["IN_SHOP"]) != 0 and (fl & Uw2Flags.BarmaidFlag["SPECIAL"]) == 0:
			if (hero_face & Uw2Flags.PersonFace["FEMALE"]) != 0 and (fl & 1) == 0:
				return 0
			return i + 1
	return 0

func girl_face() -> int:
	return b.girl - 1 + 97

func girl_offers_voyage_gift() -> bool:
	return (int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["FEMALE"]) == 0

func pay_girl_admission() -> bool:
	if b.money < 10:
		return false
	b.money = b.money - 10
	return true

func girl_voyage_choices() -> Array[int]:
	var out: Array[int] = []
	for i in range(90):
		var f := int(st.discovery(i).get("flags", 0))
		if (f & Uw2Flags.DiscoveryFlag["FOUND"]) == 0 and (f & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0:
			out.append(i)
	return out

func girl_gift_choices() -> Array[int]:
	var out: Array[int] = []
	for i in range(Uw2Flags.INV_SLOTS):
		var it: Variant = st.inventory(i)
		if it == null:
			continue
		var k := int(st.get_item(int(it)).get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
		if k == Uw2Flags.ItemKind["GIFT_A"] or k == Uw2Flags.ItemKind["GIFT_B"]:
			out.append(int(it))
	return out

func girl_gift_effect(it: int) -> Dictionary:
	var g := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
	var lvl := (int(g.get("flags", 0)) & Uw2Flags.BarmaidFlag["LEVEL_MASK"]) >> Uw2Flags.BarmaidFlag["LEVEL_SHIFT"]
	var item := st.get_item(it)
	var k := int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
	var add := mini(int(item.get("power", 0)), 10)
	var m_id := 0
	if lvl == 0 and k == Uw2Flags.ItemKind["GIFT_A"]:
		m_id = 0x142
	elif lvl == 1 and k == Uw2Flags.ItemKind["GIFT_B"]:
		m_id = 0x143
	elif lvl == 3:
		m_id = 0x144
	if m_id != 0:
		add = add << 1
	return {"add": add, "msg": m_id}

func girl_survey_minimum() -> int:
	var g := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
	if (int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["FEMALE"]) != 0:
		return 0
	@warning_ignore("integer_division")
	return int(80 / ((int(g.get("flags", 0)) & 1) + 1))

func survey_fleet_kinds(n: int) -> Array:
	return Uw2MenuItems.get_menu(Uw2Flags.MenuId["PIRATE_FLEET_TYPES"] if n == 6 else Uw2Flags.MenuId["NATIONAL_FLEET_TYPES"])

func start_girl_survey(n: int, k: int) -> void:
	var g := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
	g["quest"] = n | (k << 4)
	var r := rng.random(3)
	var div := ((int(st.hero_person().get("face", 0)) & Uw2Flags.PersonFace["FEMALE"]) + 1) * 5
	@warning_ignore("integer_division")
	g["questDays"] = r + int((110 - int(g.get("affection", 0))) / div)

func build_survey_report_lines() -> String:
	var g := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
	var v := int(g.get("quest", 0)) if g.get("quest", null) != null else 0
	var nat := v & Uw2Flags.BarmaidQuest["NATION_MASK"]
	var k := v >> Uw2Flags.BarmaidQuest["KIND_SHIFT"]
	var items := survey_fleet_kinds(nat)
	var lines: Array[String] = [b.cap_msg(Uw2MessageId.BARMAID_INVESTIGATION_COMPLETE)]
	var k_label := str(items[k]) if k < items.size() else ""
	if nat != 6:
		lines.append(b.cap_msg(Uw2MessageId.INFORMATION_SUBJECT_PREFIX, [b.nation_name(nat)]) + b.cap_msg(Uw2MessageId.INFORMATION_SUBJECT_SUFFIX, [k_label]))
	else:
		lines.append(b.cap_msg(Uw2MessageId.INFORMATION_SUBJECT_SUFFIX, [k_label]))
	var lo := int(Uw2PortRules.FLEET_SURVEY_BOUNDARIES[k])
	var hi := int(Uw2PortRules.FLEET_SURVEY_BOUNDARIES[k + 1])
	for i in range(lo, hi):
		var fl := st.fleet(nat * 10 + i)
		if (int(fl.get("flags", 0)) & Uw2Flags.FleetFlag["AT_SEA"]) == 0:
			lines.append(b.cap_msg(Uw2MessageId.FLEET_DESTROYED, [i - lo + 1]))
			continue
		var mission := int(fl.get("mission", 0))
		var q_v: Variant = fl.get("target", null)
		var q := int(q_v) if q_v != null else 0
		var pname := str(st.port(q).get("name", ""))
		var who_name := str(st.person(q).get("familyName", ""))
		var adm_v: Variant = fl.get("admiral", null)
		var adm := st.person(int(adm_v)) if adm_v != null else {}
		var desc := b.cap_msg(Uw2MessageId.CAPTAIN_FLEET_DESCRIPTION, [str(adm.get("familyName", ""))])
		if mission <= 2: desc += b.cap_msg(Uw2MessageId.FLEET_DESTINATION, [pname])
		elif mission == 3: desc += b.cap_msg(Uw2MessageId.FLEET_AMBUSH_AT_PORT, [pname])
		elif mission == 4: desc += b.cap_msg(Uw2MessageId.FLEET_ATTACKS_MERCHANTS)
		elif mission <= 7: desc += b.cap_msg(Uw2MessageId.FLEET_INTENDS_ATTACK, [who_name])
		elif mission == 8: desc += b.cap_msg(Uw2MessageId.FLEET_ESCORTING_CAPTAIN, [who_name])
		elif mission == 9: desc += b.cap_msg(Uw2MessageId.FLEET_PROTECTING_PORT, [pname])
		lines.append(desc)
		var cg: Variant = fl.get("cargoGood", null)
		if cg != null:
			lines.append(b.cap_msg(Uw2MessageId.FLEET_CARGO_RUMOR, [b.goods_name(int(cg))]))
		lines.append(b.cap_msg(Uw2MessageId.FLEET_LOCATION_RUMOR) + lat_long_text(int(fl.get("x", 0)), int(fl.get("y", 0))) + b.cap_msg(Uw2MessageId.NEAR_LOCATION_SUFFIX))
	g["quest"] = null
	g["questDays"] = null
	return "\n".join(lines)

func girl_work_available() -> bool:
	return int(st.get_global("commonChap", 0)) != 0 and int(st.get_global("commonSec", 0)) != 0

func discovery_details(disc_id: int) -> Dictionary:
	if disc_id < 0 or disc_id >= Uw2WorldHelpers.TOTAL_DISCOVERIES:
		return {}
	var d := st.discovery(disc_id)
	var ent := Uw2ColonyAssets.colony_entry(st, gaiden_assets, disc_id)
	var kind_idx := int(d.get("flags", 0)) & Uw2Flags.DiscoveryFlag["KIND_MASK"]
	var cats := Uw2NameItems.disc_category_items()
	var cat_name := str(cats[kind_idx]) if kind_idx >= 0 and kind_idx < cats.size() else ""
	var imp := int(d.get("importance", 0))
	var grades := Uw2MenuItems.get_menu(Uw2Flags.MenuId["ITEM_GRADES"])
	@warning_ignore("integer_division")
	var imp_idx := int(imp / 25)
	var imp_grade := Uw2TextUtil.clean_text(str(grades[imp_idx])) if imp_idx >= 0 and imp_idx < grades.size() else ""
	var img_url := art.discovery_url(int(ent.get("icon", 0))) if art != null else ""
	return {
		"id": disc_id,
		"title": Uw2TextUtil.clean_text(str(ent.get("name", ""))),
		"category": cat_name,
		"importance": "重要度%s" % imp_grade,
		"importanceVal": imp,
		"description": Uw2TextUtil.clean_text(str(ent.get("description", ""))),
		"imageUrl": img_url,
	}

func girl_age_text() -> String:
	var g := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
	if int(g.get("affection", 0)) > 80:
		return b.cap_msg(Uw2MessageId.BARMAID_AGE_REVEAL, [int(g.get("age", 20))])
	return b.cap_msg(Uw2MessageId.BARMAID_AGE_SECRET)

func girl_work_action() -> Dictionary:
	##
	## Returns {"ask_survey": true} or {"text": "..."}.
	var gv := st.globals()
	var w := Uw2StoryBusiness.get_work_state(st)
	var g := Uw2WorldHelpers.barmaid_by_ref(st, b.girl)
	var t := int(w.get("curKind", 0))
	var a := int(w.get("targetPerson", 0)) & 0xFF
	var c8 := int(w.get("targetItemWord", 0))
	if t == Uw2Flags.WorkKind["SURVEY"] or t == Uw2Flags.WorkKind["COMBAT"]:
		return {"ask_survey": true}
	if t == Uw2Flags.WorkKind["ALLY_PORT"]:
		return {"text": b.cap_msg(Uw2MessageId.INVEST_TO_ALLY_PORT)}
	if t == Uw2Flags.WorkKind["RARE_DISCOVERY"]:
		return {"text": b.cap_msg(Uw2MessageId.RARE_DISCOVERY_HINT)}
	if t == Uw2Flags.WorkKind["TREASURE_MAP"]:
		for i in range(Uw2Flags.INV_SLOTS):
			var it_v: Variant = st.inventory(i)
			if it_v == null:
				continue
			var it := int(it_v)
			if it == c8 - 10:
				return {"text": b.cap_msg(Uw2MessageId.BARMAID_DISCOVERY_MAP_HINT, [Uw2TextUtil.clean_text(str(st.get_item(it).get("name", "")))])}
			if it == c8:
				var txt := b.cap_msg(Uw2MessageId.BARMAID_DISCOVERY_CONGRATULATIONS, [Uw2TextUtil.clean_text(str(st.get_item(it).get("name", "")))])
				if (int(gv.get("dailyFlags", 0)) & Uw2Flags.DailyFlag["BARMAID_HEARD"]) == 0:
					g["affection"] = mini(int(g.get("affection", 0)) + 10, 100)
					gv["dailyFlags"] = int(gv.get("dailyFlags", 0)) | Uw2Flags.DailyFlag["BARMAID_HEARD"]
				return {"text": txt}
		return {"text": b.cap_msg(0x24C if int(w.get("targetPerson", 0)) == 0xFF else 0x24D)}
	if t == 5:
		return {"text": b.cap_msg(Uw2MessageId.ASK_AT_TAVERN)}
	var p_rec := st.port(clampi(a, 0, Uw2WorldHelpers.TOTAL_PORTS - 1))
	var eco := st.get_port_economy(clampi(a, 0, Uw2WorldHelpers.NORMAL_PORTS - 1))
	var where_s := lat_long_text(int(p_rec.get("x", 0)), int(p_rec.get("y", 0))) + b.cap_msg(Uw2MessageId.PORT_VICINITY_SUFFIX)
	if t == 3:
		return {"text": b.cap_msg(Uw2MessageId.PORT_HINT_PREFIX) + where_s}
	if t == 7 or t == 8:
		if gv.get("port", null) != null and a == int(gv["port"]):
			return {"text": b.cap_msg(Uw2MessageId.WORK_AT_CURRENT_PORT)}
		var s := b.cap_msg(0x250 if c8 >= 4 else 0x24F, [b.nation_name(c8)])
		s += b.cap_msg(Uw2MessageId.PORT_NAME_SUFFIX, [Uw2TextUtil.clean_text(str(p_rec.get("name", "")))])
		s += where_s
		return {"text": s}
	var h := st.hero_person()
	var h_stats: Array = h.get("stats", [])
	var charm := int(h_stats[6]) if h_stats.size() > 6 else 50
	var is_fem := (int(h.get("face", 0)) & Uw2Flags.PersonFace["FEMALE"]) != 0
	var lucky := (charm + int(g.get("affection", 0)) > rng.random(150)) or is_fem
	if t == 1:
		if gv.get("port", null) != null and a == int(gv["port"]):
			return {"text": b.cap_msg(Uw2MessageId.WORK_AT_CURRENT_PORT)}
		if not lucky:
			return {"text": b.cap_msg(Uw2MessageId.INFORMATION_UNKNOWN)}
		var s1 := b.cap_msg(Uw2MessageId.PORT_RUMOR_PREFIX, [Uw2TextUtil.clean_text(str(p_rec.get("name", "")))])
		s1 += b.cap_msg(Uw2MessageId.IBERIA_REGION + int(eco.get("priceRegion", 0)))
		s1 += b.cap_msg(Uw2MessageId.SMALL_PORT_DESCRIPTION)
		return {"text": s1}
	if t == 2 or t == 6:
		if not lucky:
			return {"text": b.cap_msg(Uw2MessageId.INFORMATION_UNKNOWN)}
		var found := -1
		for i in range(40):
			var e := st.get_port_economy(i)
			var sg: Variant = e.get("specialtyGood", null)
			if sg != null and int(sg) == c8 and int(e.get("specialtyLevel", 0)) * 10 <= int(e.get("commerce", 0)):
				found = i
				break
		if found >= 0:
			return {"text": b.cap_msg(Uw2MessageId.GOODS_LOCATION_RUMOR, [b.goods_name(c8), Uw2TextUtil.clean_text(str(st.port(found).get("name", "")))])}
		for k in range(12, -1, -1):
			var rp := st.region_price(k)
			var bgs: Array = rp.get("buyGoods", [])
			for j in range(mini(9, bgs.size())):
				if bgs[j] != null and int(bgs[j]) == c8:
					found = k
					break
		if found < 0:
			return {"text": b.cap_msg(Uw2MessageId.INFORMATION_UNKNOWN)}
		var s2 := b.cap_msg(Uw2MessageId.BARMAID_HEARD_OF_GOODS, [b.goods_name(c8)])
		s2 += b.cap_msg(Uw2MessageId.IBERIA_REGION + found)
		s2 += b.cap_msg(Uw2MessageId.BARMAID_MERCHANT_RUMOR)
		return {"text": s2}
	return {"text": b.cap_msg(Uw2MessageId.INFORMATION_UNKNOWN)}

func item_info_lines(it: int, flag: int = 0) -> Array[String]:
	var item := st.get_item(it)
	var kind := int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["KIND_MASK"]
	var v := int(item.get("power", 0))
	var cats := Uw2NameItems.item_category_items()
	var cat_name: String = str(cats[kind]) if kind >= 0 and kind < cats.size() else ""
	var hdr := "%s (%s)" % [Uw2TextUtil.clean_text(str(item.get("name", ""))), cat_name]
	if flag != 0 and (int(item.get("kindFlags", 0)) & Uw2Flags.ItemFlag["EQUIPPED"]) != 0:
		hdr += "  装备"
	var lines: Array[String] = [hdr]
	var lv := Uw2MenuItems.get_menu(Uw2Flags.MenuId["ITEM_GRADES"])
	if kind <= 3:
		@warning_ignore("integer_division")
		var idx := 4 if v >= 35 else clampi(int((v - 5) / 6), 0, 4)
		lines.append("攻击力 %s" % str(lv[idx]))
	elif kind == 6:
		@warning_ignore("integer_division")
		var idx := 4 if v > 40 else clampi(int((v - 10) / 10), 0, 4)
		lines.append("防御力 %s" % str(lv[idx]))
	var raw_desc := Uw2ColonyAssets.item_description(st, gaiden_assets, it).replace("{00}", "").strip_edges()
	for ln in raw_desc.split("\n"):
		var s := ln.strip_edges()
		if not s.is_empty():
			lines.append(s)
	return lines

# ---------------- Gamble (赌博) ----------------
func gamble_max_bet() -> int:
	return 500 if b.money > 500 else b.money

func gamble_shuffle() -> Array[int]:
	var d: Array[int] = []
	for i in range(52):
		d.append(i)
	var i := 0
	for n in range(208):
		var j := rng.random(52)
		if j != i:
			var tmp := d[i]
			d[i] = d[j]
			d[j] = tmp
		i = (n + 1) % 52
	return d.slice(0, 24)

# ---------------- House (住宅) ----------------
func house_fee() -> int:
	var charm_arr: Array = st.hero_person().get("stats", [])
	var charm := int(charm_arr[Uw2Flags.PersonStat.CHARM]) if charm_arr.size() > Uw2Flags.PersonStat.CHARM else 50
	@warning_ignore("integer_division")
	var d1 := int(charm / 5) + 1
	@warning_ignore("integer_division")
	return mini((int(5000 / d1) + 200) * 100, 60000)

func find_house_noble() -> Dictionary:
	var max_nobles := 22 if st.is_gaiden else 20
	for i in range(max_nobles):
		var nb := st.noble(i)
		if int(nb.get("port", -1)) != b.port_id:
			continue
		var k := int(nb.get("kind", 0))
		if k > 3:
			continue
		return {"mode": "normal", "nobleIdx": i, "noble": nb}
	return {}

# ---------------- Palace (王宫) ----------------
func palace_nation() -> int:
	return int(st.port(b.port_id).get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]

func palace_same(mask: int = 0x0F) -> bool:
	return ((palace_nation() ^ int(st.hero_person().get("face", 0))) & mask) == 0

func palace_inv_slot(target: int) -> int:
	var slot := -2
	for i in range(Uw2Flags.INV_SLOTS):
		var v: Variant = st.inventory(i)
		if v != null and int(v) == target:
			return -1
		if v == null:
			slot = i
	return slot

func palace_eval_region(sel: int) -> Dictionary:
	var n := palace_nation()
	var ports := []
	var A := []
	A.resize(64)
	A.fill(0)
	var B := []
	B.resize(64)
	B.fill(0)
	for q in range(100):
		var p := st.port(q)
		var eco := st.get_port_economy(q)
		var owner := int(p.get("region", 0)) & Uw2Flags.PortRegion["OWNER_MASK"]
		var rg := int(eco.get("regionGroup", 0))
		var k := (owner * 8 + rg) & 63
		var ind := int(eco.get("industry", 0))
		var com := int(eco.get("commerce", 0))
		A[k] = int(A[k]) + ind
		B[k] = int(B[k]) + (2 if (int(p.get("region", 0)) & Uw2Flags.PortRegion["IMPORTANT"]) != 0 else 1) * com
		if rg == sel and owner == n:
			var inf_arr: Array = eco.get("influence", [])
			var inf := int(inf_arr[owner]) if owner < inf_arr.size() else 0
			ports.append({
				"name": Uw2TextUtil.clean_text(str(p.get("name", ""))),
				"inf": inf,
				"ind": ind,
				"com": com,
			})
	var check_a := func(i: int) -> bool: return int(A[n * 8 + i]) >= 300
	var ok := false
	if sel <= 2:
		ok = check_a.call(sel)
	elif sel == 3:
		ok = (check_a.call(2) or check_a.call(4)) and check_a.call(3)
	elif sel <= 7:
		ok = true
		for i in range(4, sel + 1):
			if not check_a.call(i):
				ok = false
	var summary := b.cap_msg(Uw2MessageId.EUROPE_REGION + sel)
	if ports.is_empty():
		summary += b.cap_msg(Uw2MessageId.NO_NATIONAL_PORTS)
	elif ok:
		@warning_ignore("integer_division")
		var rev := int(int(B[n * 8 + sel]) / int(Uw2PortRules.REGION_INCOME_DIVISORS[sel]))
		summary += b.cap_msg(Uw2MessageId.REGIONAL_REVENUE, [rev])
	else:
		summary += b.cap_msg(Uw2MessageId.TRADE_ROUTE_INTERRUPTED)
	return {"ports": ports, "summary": summary}

func palace_make_ship(t: int) -> int:
	var eco := st.get_port_economy(b.port_id)
	if Uw2WorldHelpers.get_port_eco_extra(eco)["buildDays"] != null:
		return -1
	var granted := Uw2WorldHelpers.prepare_granted_ship(st, t, b.port_id)
	if granted.is_empty():
		return -1
	var rec := int(granted["record"])
	st.ship(rec)["name"] = st.ship(t + Uw2WorldHelpers.TOTAL_SHIPS).get("name", "")
	eco["buildDays"] = 0
	return rec

func palace_has_duke_ending() -> bool:
	return st.campaign == "uw2" and palace_same() and int(st.get_hero_data().get("rank", 0)) == 9 and (int(st.get_global("options", 0)) & Uw2Flags.OptionFlag["ENDING_READY"]) != 0
