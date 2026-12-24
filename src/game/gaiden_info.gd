class_name Uw2GaidenInfo
extends RefCounted
## Gaiden hero missions, contracts, fortune hint & journal entries

const GAIDEN_CONTRACT_NAMES := [
	"法雷尔公爵家", "摩力斯伯爵家", "亚历山大博物馆", "摩迪纳公爵家", "波尔多博物馆",
	"威尼斯会计事务所", "安特卫普天文研究所", "巴塞罗那地图工房", "帕尔马地图工房", "梅尔卡特和洛佩斯地图工房",
	"葡萄牙王宫", "西班牙王宫", "奥斯曼帝国王宫", "英格兰王宫", "热那亚总督府", "荷兰总督府",
	"", "", "朱亚诺秘密研究所", "沃尔夫火器研究所",
]

const GAIDEN_MIRANDA_LOGS := [
	"与那不勒斯的朱亚诺教授签订了合同。",
	"从朱亚诺教授那里接受了去探索狮身人面像的委托。",
	"从朱亚诺教授那里接受了去探索亚瑟王圣杯的委托。",
	"从朱亚诺教授那里接受了去探索幻鱼的委托。",
	"从朱亚诺教授那里接受了去新大陆探索遗迹的委托。",
	"从朱亚诺教授那里接受了去印度寻找艺术品的委托。",
	"从朱亚诺教授那里接受了去中国探索金缕玉衣的委托。",
	"从朱亚诺教授那里接受了去寻找珍兽的委托。",
	"向朱亚诺教授报告了狮身人面像。",
	"向朱亚诺教授报告了圣杯。",
	"向朱亚诺教授报告了幻鱼。",
	"向朱亚诺教授报告了纳斯卡地画。",
	"向朱亚诺教授报告了湿婆神像。",
	"向朱亚诺教授报告了金缕玉衣。",
	"向朱亚诺教授报告了鸭嘴兽。",
	"被海盗雅各布·威尔维克袭击，但是平安无事。",
	"救了无人岛上的海盗萨尔瓦多和他的伙伴。",
	"把萨尔瓦多他们送到阿尔及尔港。",
	"从恶汉手中救出了阿斯特克少女卡秋帕。",
	"受梅尔卡特的委托去寻找地理学者恩斯特。",
	"发现了失踪的地理学者恩斯特·洛佩斯。",
	"向梅尔卡特报告恩斯特平安的消息。",
	"受朱亚诺教授的委托去购买%d箱%s。",
	"帮助朱亚诺教授做成咖喱饭。",
	"得到皮耶德在马萨瓦港的消息。",
	"在马萨瓦港与皮耶德重逢。",
	"开始与皮耶德竞赛声望。",
	"接受葡萄牙人加斯帕尔帮助救出伙伴的委托。",
	"接受长谷平藏去寻找穿山甲的委托。",
	"作为冒险家的声望超过了皮耶德。",
	"得到了皮耶德已经去新大陆的情报。",
	"在新大陆的酒馆又见到皮耶德。",
	"开始寻找太阳石。",
	"与征服者的首领基尔·德·洛加遭遇。",
	"在哈瓦那的酒馆又见到皮耶德。",
	"请求海盗萨尔瓦多攻击征服者。",
	"海盗萨尔瓦多歼灭了征服者。",
]

const GAIDEN_SALVADOR_LOGS := [
	"被提拔为勇士。",
	"被提拔为猛士。",
	"被提拔为英雄。",
	"作为一个真正的海盗开始活动。",
	"与里奥诺·阿班吉拉会合。",
	"在休达的酒馆打听到海盗雅各布的情报。",
	"得到沃尔格·阿里要从斯德哥尔摩出发的情报。",
	"被召回阿尔及尔。",
	"受命与约克·德·席尔瓦竞争声望。",
	"在声望竞争中战胜约克，受命去讨伐沃尔格·阿里。",
	"在声望竞争中败给约克，受命去攻击奥斯曼舰队。",
	"得到了沃尔格·阿里去北欧的情报。",
	"决定在阿尔金岛附近伏击奥斯曼舰队。",
	"由于超过了期限，没有完成讨伐沃尔格·阿里的任务。",
	"由于超过了期限，没有完成攻击奥斯曼舰队的任务。",
	"报告讨伐沃尔格·阿里的成果。",
	"报告讨伐奥斯曼舰队的成果。",
	"决定攻击女海盗卡特琳娜。",
	"和卡特琳娜交战，可是让她逃走了。",
	"受命攻击穆罕默德·夏洛克。",
	"请求汉堡的沃尔夫博士开发新型炮。",
	"遭遇英国海军军官奥托。",
	"得到了优质火药的情报。",
	"遇见葡萄牙人加斯帕尔。",
	"与长谷平藏战斗后，得到了优质火药。",
	"沃尔夫博士的新型炮完成了。",
	"袭击夏洛克的总部尼科西亚。",
	"与穆罕默德·夏洛克交战，获得胜利。",
	"受命把火药送到汉堡的沃尔夫博士那里。",
	"从朱亚诺教授那里得到「鳞之地图」。",
	"得到了「恶龙之鳞」。",
	"从英国贵族吉尔巴特那里夺到「妖精之泪」。",
	"得到了铠甲地图。",
	"被人偷走了「恶龙之鳞」和「妖精之泪」。",
	"和奥托·斯宾诺拉的舰队遭遇了。",
	"和西班牙、葡萄牙联合舰队遭遇了。",
	"得到传说之铠。",
	"与里奥诺·阿班吉拉决斗，将其击毙。",
	"与里奥诺·阿班吉拉决斗，不分胜负。",
	"与希尔顿决战。",
	"遇见葡萄牙人加斯帕尔。",
	"在里斯本与加斯帕尔重逢。",
	"得到沃尔夫博士被绑架到卡宴的消息。",
	"救出了沃尔夫博士。",
	"得到了约克在新大陆的大河流域的情报。",
]

const GAIDEN_NATION_NAMES := ["葡萄牙", "西班牙", "奥斯曼", "英格兰", "意大利", "荷兰", "海盗"]
const GAIDEN_ROYAL_RECIPIENTS := [
	"葡萄牙王宫", "西班牙王宫", "奥斯曼帝国王宫", "英格兰王宫", "热那亚总督府", "荷兰总督府",
]

static func _has_map_contract(st: Uw2GameState) -> bool:
	var count := 22 if st.is_gaiden else 20
	for i in range(count):
		var nb := st.noble(i)
		if (int(nb.get("flags", 0)) & Uw2Flags.NobleFlag["CONTRACTED"]) != 0 and int(nb.get("kind", 0)) == 1:
			return true
	return false

static func _has_fleet_goods_qty(st: Uw2GameState, goods_id: int, need_qty: int) -> bool:
	var total := 0
	for i in range(Uw2Flags.FLEET_SHIPS):
		var sv := Uw2WorldHelpers.hero_ship_slot(st, i)
		if (int(sv.get("flags", 0)) & Uw2Flags.ShipSlotFlag["STATE_MASK"]) != Uw2Flags.ShipSlotFlag["ACTIVE"]:
			continue
		var cs := st.crew_slot(i)
		var cg: Array = cs.get("cargoGoods", [])
		var ca: Array = cs.get("cargoAmts", [])
		for k in range(Uw2Flags.CARGO_SLOTS):
			if k < cg.size() and cg[k] != null and int(cg[k]) == goods_id:
				total += int(ca[k]) if k < ca.size() else 0
	return total >= need_qty

static func _port_name(st: Uw2GameState, pid: int) -> String:
	if pid < 0 or pid >= 130:
		return ""
	return Uw2TextUtil.clean_text(str(st.port(pid).get("name", "")))

static func _person_full_name(st: Uw2GameState, pid: int) -> String:
	if pid < 0 or pid >= 120:
		return ""
	var p := st.person(pid)
	var g := Uw2TextUtil.clean_text(str(p.get("givenName", "")))
	var f := Uw2TextUtil.clean_text(str(p.get("familyName", "")))
	return "%s·%s" % [g, f] if not f.is_empty() else g

static func _item_name(st: Uw2GameState, iid: int) -> String:
	if iid < 0 or iid >= 100:
		return "宝物#%d" % iid
	return Uw2TextUtil.clean_text(str(st.get_item(iid).get("name", "宝物#%d" % iid)))

static func _goods_name(gaiden_assets: Uw2GaidenAssets, gid: int) -> String:
	if gaiden_assets != null:
		var gn: Variant = gaiden_assets.script_names.get("goods", null)
		if gn is Array and gid >= 0 and gid < gn.size():
			return str(gn[gid])
	if gid >= 0 and gid < Uw2NameCatalog.GOODS.size():
		return Uw2NameCatalog.GOODS[gid]
	return "商品#%d" % gid

static func _decode_deadline_ymd(serial: int) -> Dictionary:
	var s := maxi(0, serial)
	var day0 := s % 30
	@warning_ignore("integer_division")
	var m_tot := int(s / 30)
	var mon0 := m_tot % 12
	@warning_ignore("integer_division")
	var yr := int(m_tot / 12) + 1500
	var month_days := [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
	var max_day := int(month_days[mon0])
	return {"year": yr + 1, "month": mon0 + 1, "day": mini(max_day, day0 + 1)}

static func get_miranda_current_task(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets) -> String:
	var g := st.globals()
	var chap := int(g.get("heroChap", 0))
	var sec := int(g.get("heroSec", 0))
	var disc := func(id: int) -> bool:
		return (int(st.discovery(id).get("flags", 0)) & Uw2Flags.DiscoveryFlag["KNOWN"]) != 0
	match chap:
		1:
			var signed := _has_map_contract(st)
			if sec == 1 or sec == 2:
				return "给波尔多港的摩尔迪斯教授送去信件。"
			if sec == 3:
				return "向朱亚诺教授报告已经递送完信件。" if signed else "与地图工房签订合同。"
			if sec == 4 or sec == 5:
				return "" if signed else "与地图工房签订合同。"
		2:
			return "向朱亚诺教授报告狮身人面像。" if disc.call(2) else "调查埃及的狮身人面像。"
		3:
			if sec != 2: return ""
			return "向朱亚诺教授报告圣杯。" if disc.call(0x57) else "去寻找亚瑟王的圣杯。"
		4:
			if sec != 1: return ""
			if not disc.call(0x14): return "去寻找非洲的幻鱼。"
			return "" if Uw2StoryBusiness.get_hero_flag(st, "chapter.miranda.phantomFishReported") else "向朱亚诺教授报告幻鱼。"
		5:
			if sec < 1: return ""
			return "向朱亚诺教授报告纳斯卡地画。" if disc.call(0x3C) else "寻找新大陆的遗迹。"
		6:
			if sec == 1: return "去确认地理学者恩斯特·洛佩斯是否安然无恙。"
			if sec == 2: return "向梅尔卡特报告恩斯特平安无事。"
		7:
			if sec < 2: return ""
			return "向朱亚诺教授报告湿婆神像。" if disc.call(0x18) else "去印度寻找艺术品。"
		8:
			if sec < 2 or Uw2StoryBusiness.get_hero_progress(st, "miranda.purchaseStage") != 2:
				return ""
			var gid := Uw2StoryBusiness.get_hero_progress(st, "miranda.requestedGoods")
			var qty := Uw2StoryBusiness.get_hero_progress(st, "miranda.remainingGoods")
			var gname := _goods_name(gaiden_assets, gid)
			return "给朱亚诺教授送去%s。" % gname if _has_fleet_goods_qty(st, gid, qty) else "购入%d箱%s。" % [qty, gname]
		10:
			if sec < 2: return ""
			return "向朱亚诺教授报告金缕玉衣。" if disc.call(0x21) else "探索金缕玉衣。"
		11:
			if sec < 2: return ""
			return "向朱亚诺教授报告鸭嘴兽。" if disc.call(0x4D) else "寻找珍兽。"
	return ""

static func get_salvador_current_task(st: Uw2GameState) -> String:
	var g := st.globals()
	var chap := int(g.get("heroChap", 0))
	var sec := int(g.get("heroSec", 0))
	match chap:
		5:
			if sec == 2: return "返回阿尔及尔的海盗总部。"
			if sec == 3:
				if not Uw2StoryBusiness.get_hero_flag(st, "chapter.salvador.pirateFameMissionReady"):
					return "获得更多海盗声望（期限2个月）"
				return "返回阿尔及尔的海盗总部。" if Uw2StoryBusiness.get_hero_progress(st, "salvador.rivalMissionResolved") == 0 else ""
		6:
			if sec == 0:
				if Uw2StoryBusiness.get_hero_progress(st, "salvador.rivalMissionResolved") != 0: return ""
				var branch := Uw2StoryBusiness.get_hero_progress(st, "salvador.rivalMissionBranch")
				if branch == 0: return "消灭沃尔格·阿里舰队。"
				if branch == 1: return "消灭奥斯曼援军舰队。"
				return ""
			if sec == 1:
				return "消灭沃尔格·阿里舰队。" if Uw2StoryBusiness.get_hero_progress(st, "salvador.rivalMissionResolved") == 0 else ""
		7:
			if sec == 0:
				return "消灭奥斯曼援军舰队。" if (Uw2StoryBusiness.get_hero_progress(st, "salvador.rivalMissionResolved") == 0 and Uw2StoryBusiness.get_hero_progress(st, "salvador.rivalMissionBranch") == 1) else ""
			if sec == 1:
				return "消灭奥斯曼援军舰队。" if Uw2StoryBusiness.get_hero_progress(st, "salvador.rivalMissionResolved") == 0 else ""
		8:
			return "返回阿尔及尔的海盗总部。" if sec == 2 else ""
		9:
			return "消灭卡特琳娜舰队。" if sec == 2 else ""
		10:
			if sec == 5: return "去见汉堡的沃尔夫博士。"
			if sec == 6: return "去休达的酒馆搜集情报。"
		11:
			if sec == 0: return "得到优质火药。" if Uw2StoryBusiness.get_hero_progress(st, "salvador.gunpowderObtained") == 0 else ""
			if sec == 1: return "得到优质火药。"
			if sec == 5: return "带着火药去汉堡。" if not Uw2StoryBusiness.get_hero_flag(st, "chapter.salvador.gunpowderDeliveredToWolf") else ""
		12:
			if sec != 1: return ""
			if Uw2StoryBusiness.get_hero_progress(st, "salvador.gunpowderMissionResolved") != 0:
				return "返回阿尔及尔。"
			return "给汉堡的沃尔夫博士送去火药。" if Uw2StoryBusiness.get_hero_flag(st, "chapter.salvador.gunpowderDeliveryOrders") else ""
		13:
			return "袭击舰队。"
		14:
			if sec == 1: return "返回阿尔及尔的海盗总部。"
			if sec == 2 or sec == 3: return "潜入尼科西亚。"
		15:
			return "返回阿尔及尔的总部。" if sec == 0 else ""
	return ""

static func get_gaiden_guild_work(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets) -> String:
	var g := st.globals()
	if int(g.get("commonChap", 0)) == 0:
		return ""
	var sec := int(g.get("commonSec", 0))
	var kind := Uw2StoryBusiness.get_common_progress(st, "contractKind")
	var src_port := Uw2StoryBusiness.get_common_progress(st, "contractOriginPort")
	var dst_val := Uw2StoryBusiness.get_common_progress(st, "contractDestination")
	var param := Uw2StoryBusiness.get_common_progress(st, "contractSubject")
	var qty := Uw2StoryBusiness.get_common_progress(st, "contractQuantity")
	var reward := Uw2StoryBusiness.get_common_progress(st, "contractReward")
	var dl := _decode_deadline_ymd(Uw2StoryBusiness.get_common_progress(st, "contractDeadline"))
	var date_str := "%d年%d月%d日" % [int(dl["year"]), int(dl["month"]), int(dl["day"])]
	var pname := func(pid: int) -> String: return _port_name(st, pid)
	var nname := func(nid: int) -> String: return GAIDEN_NATION_NAMES[nid] if nid >= 0 and nid < GAIDEN_NATION_NAMES.size() else ""
	match kind:
		1:
			if sec == 0: return "去%s港接受运输商品的工作。" % pname.call(src_port)
			if sec == 1 and not Uw2StoryBusiness.get_common_flag(st, "chapter.cargoDelivered"):
				return "在%s之前，将%d箱%s运到%s港。" % [date_str, qty, _goods_name(gaiden_assets, param), pname.call(dst_val)]
			return "在%s港接受报酬%d枚金币。" % [pname.call(src_port), reward]
		2:
			if sec == 0: return "去%s港接受购买商品的工作。" % pname.call(src_port)
			return "在%s之前，将%d箱%s运到%s港。" % [date_str, qty, _goods_name(gaiden_assets, param), pname.call(src_port)]
		3:
			if Uw2StoryBusiness.get_common_flag(st, "chapter.completedOnTime"):
				return "在%s港接受报酬%d枚金币。" % [pname.call(src_port), reward]
			if Uw2StoryBusiness.get_common_flag(st, "chapter.completedLate"):
				return "在%s港接受一半报酬%d枚金币。" % [pname.call(src_port), reward >> 1]
			return "在%s之前，将信送到%s港的行会。" % [date_str, pname.call(dst_val)]
		4:
			if qty == 0:
				if Uw2StoryBusiness.get_common_flag(st, "chapter.completedLate"):
					return "在%s港接受一半报酬%d枚金币。" % [pname.call(src_port), reward >> 1]
				return "在%s港接受报酬%d枚金币。" % [pname.call(src_port), reward]
			return "在%s之前，消灭%d名海盗。" % [date_str, qty]
		5:
			if sec == 0: return "去%s港接受讨债的工作。" % pname.call(src_port)
			if param == 0xFF:
				return "在%s之前，从%s那里讨回欠债。" % [date_str, _person_full_name(st, dst_val)]
			return "在%s之前，在%s港的银行接受报酬%d枚金币。" % [date_str, pname.call(src_port), reward]
		6:
			return "购买%d箱%s，送到热那亚总督府。" % [qty, _goods_name(gaiden_assets, param)] if sec == 2 else ""
		7:
			if sec != 2: return ""
			if Uw2StoryBusiness.get_common_flag(st, "chapter.completedOnTime"): return "向佩特斯总督报告。"
			var rec: String = str(GAIDEN_ROYAL_RECIPIENTS[param]) if param >= 0 and param < GAIDEN_ROYAL_RECIPIENTS.size() else str(nname.call(param))
			return "向%s递交亲笔信。" % rec
		8:
			if sec != 2: return ""
			if Uw2StoryBusiness.get_common_flag(st, "chapter.completedOnTime"): return "向佩特斯总督报告。"
			return "与%s缔结条约。" % nname.call(param)
		9:
			return "结成%d个同盟港。" % qty if sec == 2 else ""
		10:
			return "向佩特斯总督报告发现物。" if sec == 2 else ""
		11:
			if sec != 2: return ""
			return "找到%s，并向佩特斯总督报告。" % _item_name(st, param)
		12:
			if sec != 2: return ""
			if Uw2StoryBusiness.get_common_flag(st, "chapter.completedLate"): return "向佩特斯总督报告梅尔卡特战胜的消息。"
			if param == 6: return "讨伐海盗，向佩特斯总督报告。"
			return "讨伐%s的战舰队，向佩特斯总督报告。" % nname.call(param)
	return ""

static func get_gaiden_active_missions(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets) -> Dictionary:
	var main_task := get_miranda_current_task(st, gaiden_assets) if st.hero_id() == 0 else get_salvador_current_task(st)
	var guild_task := get_gaiden_guild_work(st, gaiden_assets)
	return {"mainTask": main_task, "guildTask": guild_task}

static func get_gaiden_contracts(st: Uw2GameState) -> Dictionary:
	var scholar := "未签订合同"
	var mapmaker := "未签订合同"
	var count := 22 if st.is_gaiden else 20
	for i in range(count):
		var nb := st.noble(i)
		if (int(nb.get("flags", 0)) & Uw2Flags.NobleFlag["CONTRACTED"]) == 0:
			continue
		var label: String = str(GAIDEN_CONTRACT_NAMES[i]) if (i < GAIDEN_CONTRACT_NAMES.size() and not GAIDEN_CONTRACT_NAMES[i].is_empty()) else Uw2TextUtil.clean_text(str(nb.get("name", "")))
		if label.is_empty():
			continue
		var kind := int(nb.get("kind", 0))
		if kind == 0 or (st.is_gaiden and i == 18):
			scholar = label
		elif kind == 1:
			mapmaker = label
	return {"scholar": scholar, "mapmaker": mapmaker}

static func get_gaiden_fortune_fame_hint(st: Uw2GameState) -> String:
	if not st.is_gaiden:
		return ""
	var hd := st.get_hero_data()
	if st.hero_id() == 0:
		return "提高冒险的声望吧。\n那样的话，新的命运之门会向你敞开。" if int(hd.get("adventureFame", 0)) < 30000 else ""
	if st.hero_id() == 1:
		return "提高海盗的声望吧。\n那样的话，新的命运之门会向你敞开。" if int(hd.get("pirateFame", 0)) < 45000 else ""
	return ""

static func format_gaiden_log_entry(st: Uw2GameState, gaiden_assets: Uw2GaidenAssets, e: Dictionary) -> String:
	var t := int(e.get("type", 0))
	var a0 := int(e.get("arg4", 0))
	var a1 := int(e.get("arg6", 0))
	var a2 := int(e.get("arg8", 0))
	var a3 := int(e.get("arg10", 0))
	var pname := func(pid: int) -> String: return _port_name(st, pid)
	var nname := func(nid: int) -> String: return GAIDEN_NATION_NAMES[nid] if nid >= 0 and nid < GAIDEN_NATION_NAMES.size() else ""
	match t:
		60:
			if a0 == 22:
				return "受朱亚诺教授的委托去购买%d箱%s。" % [a2, _goods_name(gaiden_assets, a1)]
			return GAIDEN_MIRANDA_LOGS[a0] if (a0 >= 0 and a0 < GAIDEN_MIRANDA_LOGS.size()) else "米兰达冒险日志 (#%d)" % (a0 + 1)
		120:
			return GAIDEN_SALVADOR_LOGS[a0] if (a0 >= 0 and a0 < GAIDEN_SALVADOR_LOGS.size()) else "萨尔瓦多航海纪事 (#%d)" % (a0 + 1)
		13:
			return "接受了把信件送到%s的行会的工作。" % pname.call(a0 & 0xFF)
		14:
			return "接受了在%d个月内剿灭%d名海盗的工作。" % [a1, a0]
		15:
			var debtor_name := ""
			if gaiden_assets != null:
				var persons_v: Variant = gaiden_assets.script_names.get("persons", null)
				if persons_v is Array and a0 >= 0 and a0 < (persons_v as Array).size() and (persons_v as Array)[a0] is Dictionary:
					var g_entry: Dictionary = (persons_v as Array)[a0]
					var g_str := str(g_entry.get("given", ""))
					var f_str := ""
					if a1 >= 0 and a1 < (persons_v as Array).size() and (persons_v as Array)[a1] is Dictionary:
						f_str = str(((persons_v as Array)[a1] as Dictionary).get("family", ""))
					debtor_name = "%s·%s" % [g_str, f_str] if not f_str.is_empty() else g_str
			if debtor_name.is_empty():
				debtor_name = _person_full_name(st, a1 & 0xFF)
			return "接受了向%s讨债的工作。" % debtor_name
		16:
			if a0 == 0x7F:
				return "接受了在%d个月内购入%d箱%s的工作。" % [a2, a3, _goods_name(gaiden_assets, a1)]
			return "接受了在%d个月内把%d箱%s运到%s港的工作。" % [a2, a3, _goods_name(gaiden_assets, a1), pname.call(a0)]
		17:
			var work_names := ["", "运输商品", "购买商品", "送信", "剿灭海盗", "讨债"]
			var w_name: String = work_names[a1] if (a1 >= 0 and a1 < work_names.size() and not work_names[a1].is_empty()) else "委托"
			if a0 == 19 or a0 == 0: return "拒绝了%s的工作。" % w_name
			if a0 == 20 or a0 == 1: return "顺利完成了%s的工作。" % w_name
			if a0 == 21 or a0 == 2: return "虽然过了期限，%s的工作还是顺利平安完成了。" % w_name
			if a0 == 22 or a0 == 3: return "过了期限，没有完成%s的工作。" % w_name
			if a0 == 23 or a0 == 4: return "虽然完成了%s，但是把要回来的钱给花了。" % w_name
			return "%s工作记录。" % w_name
		18:
			match a0:
				0, 19: return "拒绝了王命。"
				1, 20: return "顺利地完成了王命。"
				2, 24: return "接受了购入%d箱%s的王命。" % [a2, _goods_name(gaiden_assets, a1)]
				3, 25:
					var rec: String = str(GAIDEN_ROYAL_RECIPIENTS[a1]) if a1 >= 0 and a1 < GAIDEN_ROYAL_RECIPIENTS.size() else str(nname.call(a1))
					return "接受了给%s送去亲笔信的王命。" % rec
				4, 26: return "受命作为使者，去与%s缔结条约。" % nname.call(a1)
				5, 27: return "受命去发展%d个同盟港。" % a1
				6, 28: return "受命去发现珍奇东西。"
				7, 29: return "受命去找%s。" % _item_name(st, a1)
				8, 30: return "受命去讨伐海盗。" if a1 == 6 else "受命去讨伐%s的战舰队。" % nname.call(a1)
				_: return "王命记录。"
		31:
			match a0:
				0x20: return "被%s士兵捉住，现金的大半被没收。" % nname.call(a1)
				0x21: return "在%s的王宫被捉住，现金的大半被没收。" % nname.call(a1)
				0x22: return "在%s港的造船厂建造新船。" % pname.call(a1)
				0x23: return "在%s港的造船厂，取回新造好的船。" % pname.call(a1)
				0x24: return "与敌舰队交战，获得了胜利。"
				0x25: return "和敌舰队交战，未分出胜负。"
				0x26: return "与敌舰队遭遇，回避了战斗。"
				0x27:
					var hemi := a2
					var lon := a3
					var lat := int(e.get("arg12", 0))
					var ns := "南纬" if (hemi & 2) != 0 else "北纬"
					var ew := "西经" if (hemi & 1) != 0 else "东经"
					var dname: String = str(Uw2ColonyAssets.colony_entry(st, gaiden_assets, a1).get("name", ""))
					if dname.is_empty(): dname = "发现物#%d" % a1
					return "在%s%d度·%s%d度的村落发现了%s。" % [ns, lat, ew, lon, dname]
	return ""
