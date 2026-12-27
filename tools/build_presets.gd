extends SceneTree
## tools/build_presets.gd — 生成本篇 6 主角与外传 2 主角全章节预制剧本存档 (uw2-save-v4)
## 用法：godot --headless --path . --script res://tools/build_presets.gd
## 通过真实的 Uw2Monthly + Uw2FleetAI 世界推演、mapnodes 连续航道探索、
## 差异化航海士招募与原版成长曲线构造贴近实机进度的预制存档。

const OUT_DIR := "res://assets/presets"
const HULL_SUFFIX := ["", "二号", "三号", "四号", "五号", "六号", "七号"]
const RESERVED_PERSON_IDS := {
	0: true, 1: true, 2: true, 3: true, 4: true, 5: true,
	60: true, 61: true, 62: true, 63: true, 64: true, 65: true, 66: true, 67: true, 68: true,
	69: true, 70: true, 71: true, 72: true, 73: true, 74: true, 75: true, 76: true, 77: true, 78: true,
}

# 外传米兰达 ch0 必定解锁的 10 个剧情发现物与按章汇报顺序
const MIRANDA_STORY_DISCOVERIES := [2, 87, 20, 60, 24, 33, 77, 68, 85, 61]
const MIRANDA_REPORTED_BY_CHAPTER := [
	{"minChap": 3, "ids": [2]},
	{"minChap": 4, "ids": [87]},
	{"minChap": 5, "ids": [20]},
	{"minChap": 6, "ids": [60]},
	{"minChap": 8, "ids": [24]},
	{"minChap": 11, "ids": [85, 33]},
	{"minChap": 12, "ids": [77]},
]

var _map_nodes: Array = []
var _map_adj: Array = []

func _initialize() -> void:
	call_deferred("_run")

func _run() -> void:
	var t_start := Time.get_ticks_msec()
	var ok := await _build_all()
	var elapsed := float(Time.get_ticks_msec() - t_start) / 1000.0
	if ok:
		print("[build_presets] Done in %.2fs" % elapsed)
		call_deferred("quit", 0)
	else:
		push_error("[build_presets] Failed")
		call_deferred("quit", 1)

class _PresetStoryHost:
	extends RefCounted
	var story_fallback_speaker: String = ""
	var harbor_check: bool = false
	func open_window(_w: int) -> void: pass
	func close_window(_w: int) -> void: pass
	func clear_window_text(_w: int) -> void: pass
	func select_window(_w: int) -> void: pass
	func draw_face(_f: int, _w: int) -> void: pass
	func show_text(_t: String) -> void: pass
	func show_blackout_text(_t: String) -> void: pass
	func wait_key() -> void: pass
	func select_menu(_opts: Array) -> int: return 0
	func confirm_yes_no() -> bool: return true
	func play_music(_s: int, _g: bool = false) -> void: pass
	func show_picture(_p: int) -> void: pass
	func sleep(_t: int) -> void: pass
	func screen_op(_m: int) -> void: pass
	func refresh_panels() -> void: pass
	func close_all_pictures() -> void: pass
	func resume_fleet(_k: int) -> void: pass
	func recalc_fleet_strength() -> void: pass
	func run_duel(_p: int, _h = null) -> int: return 1
	func launch_sea_fortress_battle() -> int: return 1
	func trigger_ending(_e = 0) -> void: pass
	func set_gaiden_harbor_check(v: bool) -> void: harbor_check = v
	func cleanup() -> void: pass

static func _replay_story_sig(st: Uw2GameState) -> String:
	var rt_s: Dictionary = st.runtime().get("story", {})
	return JSON.stringify([st.globals().get("heroChap"), st.globals().get("heroSec"), rt_s.get("hero", {})])

static func _advance_replay_day(g: Dictionary, days: int) -> void:
	var d := int(g.get("day", 0)) + days
	var m := int(g.get("month", 0))
	var y := int(g.get("year", 0))
	while d >= 28:
		d -= 28
		m += 1
		if m >= 12:
			m = 0
			y += 1
	g["day"] = d
	g["month"] = m
	g["year"] = y

func _replay_hero_story_logs(seed_world: Dictionary, hero_def: Dictionary, ga: Uw2GaidenAssets) -> Array:
	var hero_id := int(hero_def["heroId"])
	var st := Uw2GameState.from_named_world(seed_world.duplicate(true))
	var g := st.globals()
	g["hero"] = hero_id
	g["options"] = int(g.get("options", 0)) | int(Uw2Flags.OptionFlag["SCENARIO"])
	Uw2NewGame.init_new_game(st, Uw2Rng.new(100 + hero_id), _map_nodes)
	var home_port := int(Uw2WorldHelpers.hero_fleet(st).get("homePort", 0))
	var host := _PresetStoryHost.new()
	var runner := Uw2StoryRunner.new(Uw2StoryAdapter.new(st, ga), host)
	var doc := runner.load_story_doc(hero_id + 1)
	var chapters: Array = doc.get("chapters", [])
	var extra_ports: Array[int] = [home_port, 0, 1, 2, 3, 4, 8, 10, 11, 24, 26, 29, 30, 33, 35, 48, 49, 55, 65, 86, 97, 98]
	var time_phases := [24, 66, 36, 48, 60, 0, 12]
	var kept_logs: Array = []
	var seen_lines := {}
	var seen_sigs := {}
	seen_sigs[_replay_story_sig(st)] = true

	for target_c in range(chapters.size()):
		var ch_o: Variant = chapters[target_c]
		if not (ch_o is Dictionary):
			continue
		var secs: Array = (ch_o as Dictionary).get("sections", [])
		if int(g.get("heroChap", 0)) < target_c:
			g["heroChap"] = target_c
			g["heroSec"] = 0
			Uw2StoryProgress.clear_chapter_flags(st.runtime()["story"]["hero"])
		_apply_story_prerequisites(st, hero_def, target_c)
		for target_s in range(secs.size()):
			if not (secs[target_s] is Dictionary):
				continue
			if int(g.get("heroChap", 0)) > target_c:
				break
			if int(g.get("heroChap", 0)) == target_c and int(g.get("heroSec", 0)) < target_s:
				g["heroSec"] = target_s
			var sec_steps := 0
			while sec_steps < 12 and int(g.get("heroChap", 0)) == target_c and int(g.get("heroSec", 0)) == target_s:
				var sec_o: Dictionary = secs[target_s]
				var trs: Array = sec_o.get("triggers", [])
				var progressed := false
				for phase in range(3):
					if progressed:
						break
					var hours := [int(g.get("time", 24))] if phase == 0 else time_phases
					if phase == 2:
						var hi := st.get_hero_data()
						hi["adventureFame"] = maxi(int(hi.get("adventureFame", 0)), 50000)
						hi["tradeFame"] = maxi(int(hi.get("tradeFame", 0)), 50000)
						hi["pirateFame"] = maxi(int(hi.get("pirateFame", 0)), 50000)
						hi["rank"] = maxi(int(hi.get("rank", 0)), 8)
						Uw2WorldHelpers.set_hero_money(st, maxi(int(g.get("money", 0)), 2000000))
						var nobles: Array = st.tables().get("nobles", [])
						for nb_v in nobles:
							if nb_v is Dictionary:
								(nb_v as Dictionary)["flags"] = int((nb_v as Dictionary).get("flags", 0)) | 16
						_advance_replay_day(g, 15)
					for hr in hours:
						if progressed:
							break
						g["time"] = hr
						for tr_v in trs:
							if progressed:
								break
							var tr: Dictionary = tr_v
							var tp := int(tr["port"])
							var tb := int(tr["building"])
							var p_list: Array = extra_ports if tp == 0xA3 else [tp]
							for ep_v in p_list:
								var ep := int(ep_v)
								if ep < 0xA0:
									g["port"] = ep
								var eb := 1 if tb == 0xFF else tb
								if not runner.check_trigger(Uw2StoryAdapter.ENV_HERO, ep, eb):
									continue
								var before := _replay_story_sig(st)
								st.runtime()["storyLogs"] = []
								host.harbor_check = false
								await runner.run_matched()
								if host.harbor_check and ep < 0xA0:
									host.harbor_check = false
									if runner.check_trigger(Uw2StoryAdapter.ENV_HERO, ep, 0x13):
										await runner.run_matched()
								var after := _replay_story_sig(st)
								var new_evs: Array = st.runtime().get("storyLogs", [])
								if after != before and not seen_sigs.has(after):
									seen_sigs[after] = true
									for nev in new_evs:
										var d: Dictionary = (nev as Dictionary).duplicate(true)
										var ls := JSON.stringify(d.get("lines", []))
										if not seen_lines.has(ls):
											seen_lines[ls] = true
											d["_sec"] = target_s
											kept_logs.append(d)
									progressed = true
									sec_steps += 1
									break
				if not progressed:
					break
	return kept_logs

func _hero_defs() -> Array:
	var sf := Uw2Flags.SkillFlag
	return [
		{
			"campaign": "uw2", "heroId": 0, "name": "约翰·法雷尔", "given": "约翰", "family": "法雷尔",
			"storyFile": "res://assets/scenario/story1.json", "archetype": "explorer",
			"ownNation": 0, "preferredNations": [0, 4, 5], "flagshipName": "海卢梅思2世", "ch1ShipType": 5,
			"skillsOrder": [sf["NEGOTIATE"], sf["SURVEY"], sf["CARTOGRAPHY"], sf["ACCOUNTING"], sf["GUNNERY"]],
			"fleetPools": [[5], [11, 8, 5], [10, 11, 14, 19], [15, 16, 14, 10, 11], [15, 16, 20, 14, 15, 16, 17]],
		},
		{
			"campaign": "uw2", "heroId": 1, "name": "卡特琳娜·艾兰茨", "given": "卡特琳娜", "family": "艾兰茨",
			"storyFile": "res://assets/scenario/story2.json", "archetype": "combat",
			"ownNation": 6, "preferredNations": [6, 0, 3, 4], "flagshipName": "瑞贝尔", "ch1ShipType": 10,
			"skillsOrder": [sf["GUNNERY"], sf["SURVEY"], sf["NEGOTIATE"], sf["CARTOGRAPHY"], sf["ACCOUNTING"]],
			"fleetPools": [[10], [10, 9, 14], [14, 10, 19, 9], [15, 20, 14, 10, 15], [22, 15, 20, 14, 15, 20, 14]],
		},
		{
			"campaign": "uw2", "heroId": 2, "name": "奥托·斯宾诺拉", "given": "奥托", "family": "斯宾诺拉",
			"storyFile": "res://assets/scenario/story3.json", "archetype": "combat",
			"ownNation": 3, "preferredNations": [3, 5, 0], "flagshipName": "巴克斯", "ch1ShipType": 10,
			"skillsOrder": [sf["GUNNERY"], sf["SURVEY"], sf["NEGOTIATE"], sf["ACCOUNTING"], sf["CARTOGRAPHY"]],
			"fleetPools": [[10], [10, 14, 9], [15, 14, 10, 19, 14], [15, 22, 14, 15, 10, 14], [22, 15, 22, 14, 15, 20, 14]],
		},
		{
			"campaign": "uw2", "heroId": 3, "name": "恩斯特·洛佩斯", "given": "恩斯特", "family": "洛佩斯",
			"storyFile": "res://assets/scenario/story4.json", "archetype": "explorer",
			"ownNation": 5, "preferredNations": [5, 3, 0], "flagshipName": "梅尔卡特", "ch1ShipType": 5,
			"skillsOrder": [sf["CARTOGRAPHY"], sf["SURVEY"], sf["NEGOTIATE"], sf["ACCOUNTING"], sf["GUNNERY"]],
			"fleetPools": [[5], [19, 11, 13], [19, 11, 14, 10], [15, 16, 19, 14, 11], [15, 16, 19, 14, 17, 16]],
		},
		{
			"campaign": "uw2", "heroId": 4, "name": "皮耶德·康迪", "given": "皮耶德", "family": "康迪",
			"storyFile": "res://assets/scenario/story5.json", "archetype": "explorer",
			"ownNation": 4, "preferredNations": [4, 0, 2], "flagshipName": "法尔孔", "ch1ShipType": 5,
			"skillsOrder": [sf["SURVEY"], sf["CARTOGRAPHY"], sf["NEGOTIATE"], sf["ACCOUNTING"], sf["GUNNERY"]],
			"fleetPools": [[5], [11, 19, 13], [20, 11, 14, 19], [20, 15, 14, 16, 11], [20, 15, 16, 14, 17, 20]],
		},
		{
			"campaign": "uw2", "heroId": 5, "name": "阿兰·维斯特", "given": "阿兰", "family": "维斯特",
			"storyFile": "res://assets/scenario/story6.json", "archetype": "merchant",
			"ownNation": 2, "preferredNations": [2, 4, 0], "flagshipName": "友谊", "ch1ShipType": 5,
			"skillsOrder": [sf["ACCOUNTING"], sf["NEGOTIATE"], sf["SURVEY"], sf["CARTOGRAPHY"], sf["GUNNERY"]],
			"fleetPools": [[5], [10, 8, 11], [16, 10, 20, 11], [16, 16, 15, 20, 10], [16, 16, 15, 20, 16, 15]],
		},
		{
			"campaign": "gaiden", "heroId": 0, "name": "米兰达·贝尔蒂", "given": "米兰达", "family": "贝尔蒂",
			"storyFile": "res://assets/gaiden/scenario/story1.json",
			"seedFile": "res://assets/gaiden/data/world_miranda.json", "archetype": "explorer",
			"ownNation": 4, "preferredNations": [4, 0, 5], "flagshipName": "南风", "ch1ShipType": 5,
			"skillsOrder": [sf["ACCOUNTING"], sf["SURVEY"], sf["CARTOGRAPHY"], sf["NEGOTIATE"], sf["GUNNERY"]],
			"fleetPools": [[5], [11, 13, 8], [20, 11, 14, 19], [20, 15, 14, 16, 11], [20, 15, 16, 14, 17, 20]],
		},
		{
			"campaign": "gaiden", "heroId": 1, "name": "萨尔瓦多·雷斯", "given": "萨尔瓦多", "family": "雷斯",
			"storyFile": "res://assets/gaiden/scenario/story2.json",
			"seedFile": "res://assets/gaiden/data/world_salvador.json", "archetype": "combat",
			"ownNation": 6, "preferredNations": [6, 2, 1, 4], "flagshipName": "胜利者", "ch1ShipType": 19,
			"skillsOrder": [sf["GUNNERY"], sf["SURVEY"], sf["NEGOTIATE"], sf["CARTOGRAPHY"], sf["ACCOUNTING"]],
			"fleetPools": [[19], [19, 14, 10], [15, 20, 14, 19, 10], [22, 20, 15, 14, 20, 15], [22, 20, 15, 22, 14, 20, 23]],
		},
	]

const CHAPTER_META := {
	# 本篇 0: 约翰·法雷尔
	"uw2_h0_c00": {"title": "启程里斯本", "desc": "奉父亲莱昂公爵之命寻找普莱斯特·约翰国，在里斯本结识洛克、恩里克与多明戈，筹备首航。"},
	"uw2_h0_c01": {"title": "营救多明戈", "desc": "发现同伴多明戈失踪并查明其王子身份，一路追寻线索将其救出并护送回里斯本王宫。"},
	"uw2_h0_c02": {"title": "卡特琳娜追击", "desc": "海上遭遇卡特琳娜伏击，在伊斯坦堡与中东港口周旋脱身，同时协助打听萨莎下落。"},
	"uw2_h0_c03": {"title": "马沙华防卫战", "desc": "远航至红海马沙华，结识麦克白并卷入当地防卫战，迎战来犯敌舰。"},
	"uw2_h0_c04": {"title": "东航寻踪路琪亚", "desc": "路琪亚遭绑架，恩里克请求东航日本，舰队向长崎等东方海域追查线索。"},
	"uw2_h0_c05": {"title": "决战马丁内斯", "desc": "追踪至界港与远海，与卡特琳娜联手营救路琪亚，在最终海战与单挑中击败马丁内斯。", "port": 98},

	# 本篇 1: 卡特琳娜·艾兰茨
	"uw2_h1_c00": {"title": "叛离塞维尔", "desc": "获悉哥哥舰队遇袭内幕，与桑多中尉在塞维尔夺船「瑞贝尔」脱逃，踏上复仇之路。"},
	"uw2_h1_c01": {"title": "艾泽格围剿", "desc": "遭西班牙司令艾泽格率舰队围捕，激战突围并收服海盗安德鲁·纪德加入麾下。"},
	"uw2_h1_c02": {"title": "追查法雷尔之子", "desc": "从港口传闻中得知莱昂公爵之子约翰已出海，开始搜寻其行踪。"},
	"uw2_h1_c03": {"title": "港口仗义相助", "desc": "途中遇人遭围攻出手解围，继续在各地王宫与码头打听法雷尔家族动向。"},
	"uw2_h1_c04": {"title": "佩罗的情报", "desc": "通过佩罗获取约翰行踪与关键线索，在各地酒馆与王宫间追查真相。"},
	"uw2_h1_c05": {"title": "休达与亚力山卓追踪", "desc": "循线追至里斯本、休达与亚力山卓，逐步揭开马丁内斯幕后阴谋并与敌舰交锋。"},
	"uw2_h1_c06": {"title": "马沙华并肩守城", "desc": "追抵红海马沙华，得知约翰守城经历并与其并肩击退敌舰，化解旧怨。"},
	"uw2_h1_c07": {"title": "联手终结阴谋", "desc": "赴里斯本面见公爵夫人，与约翰联手营救路琪亚，在最终海战与单挑中清算马丁内斯。"},

	# 本篇 2: 奥托·斯宾诺拉
	"uw2_h2_c00": {"title": "英王密令与潜入塞维尔", "desc": "接受亨利八世私掠密令，与马休在伦敦整备后潜入塞维尔侦察西班牙舰队动向。"},
	"uw2_h2_c01": {"title": "神秘商船跟踪", "desc": "航行途中遭可疑商船尾随，在港口调查并在海上迎战来袭敌舰。"},
	"uw2_h2_c02": {"title": "密会卡特琳娜", "desc": "获知卡特琳娜行踪并设法与其在港口会面交涉，商讨对抗西班牙舰队之策。"},
	"uw2_h2_c03": {"title": "伦敦酒馆探情", "desc": "返回伦敦酒馆打探军情，围绕西班牙舰队的新动向展开调查与备战。"},
	"uw2_h2_c04": {"title": "受领终极王命", "desc": "奉亨利八世召见返回伦敦王宫受领军令，出击迎战西班牙主力舰队。"},
	"uw2_h2_c05": {"title": "决战艾泽格", "desc": "在酒馆与王宫敲定决战部署，率领英国私掠舰队与艾泽格舰队展开最终较量。"},

	# 本篇 3: 恩斯特·洛佩斯
	"uw2_h3_c00": {"title": "梅尔卡特之托", "desc": "在阿姆斯特丹受地理学家梅尔卡特所托，与路德·斯塔特驾「梅尔卡特」号启程测绘海图。"},
	"uw2_h3_c01": {"title": "海图初成扬名", "desc": "首批测绘成果在欧洲大获成功，继续远航探索未知海域并向梅尔卡特汇报。"},
	"uw2_h3_c02": {"title": "结识少女劳拉", "desc": "带着神秘少女劳拉拜访梅尔卡特，一边推进世界地图绘制一边探寻她的身世。"},
	"uw2_h3_c03": {"title": "世界地图风靡", "desc": "梅尔卡特地图在各国出版热销，舰队筹备跨越印度洋、深入东方的远航。"},
	"uw2_h3_c04": {"title": "东航长安寻亲", "desc": "循着黄金之国与东亚线索一路东行至长安，解开劳拉身世之谜并完成环球测绘。"},

	# 本篇 4: 皮耶德·康迪
	"uw2_h4_c00": {"title": "热那亚举债与受助", "desc": "在热那亚与好友凯麦隆筹款还债，赴里斯本获公爵夫人资助，驾「法尔孔」号出海。"},
	"uw2_h4_c01": {"title": "金质奖章之谜", "desc": "途中听闻神秘的「金质奖章」传闻，在各地酒馆与码头搜集探险线索。"},
	"uw2_h4_c02": {"title": "寻访圣人手杖", "desc": "拿到圣人手杖藏宝图，经占卜师与酒馆指引远赴红海马沙华追寻秘宝。"},
	"uw2_h4_c03": {"title": "黄金国与东航寻踪", "desc": "深入南美追查黄金国并在海上救起遇险者，随后远航日本与东亚揭晓真相。"},

	# 本篇 5: 阿兰·维斯特
	"uw2_h5_c00": {"title": "伊斯坦堡筹资启航", "desc": "在伊斯坦堡与萨达姆借贷筹资，购得商船「友谊」号，踏上经商与寻找妹妹萨莎之旅。"},
	"uw2_h5_c01": {"title": "偿债与初获声望", "desc": "在伊斯坦堡清偿酒馆、银行旧债，逐步建立商业信用并持续打听萨莎下落。"},
	"uw2_h5_c02": {"title": "重逢萨莎的线索", "desc": "应对战时商税与海上袭击，找到酷似妹妹的少女萨莎并努力取得她的信任。"},
	"uw2_h5_c03": {"title": "远航界港寻皮耶德", "desc": "经银行出纳拉迪楠提示，为查证身世信物远航至日本界港寻访冒险家皮耶德。"},
	"uw2_h5_c04": {"title": "苏丹召见与信物", "desc": "受奥斯曼苏丹召见，为向萨莎证明亲兄身份而奔走寻找关键信物。"},
	"uw2_h5_c05": {"title": "兄妹团聚购置宅邸", "desc": "战云之下妥善安置萨莎，筹足巨款向夏洛克行长买下伊斯坦堡大宅，迎来团圆。"},

	# 外传 0: 米兰达·贝尔蒂
	"gaiden_h0_c00": {"title": "热那亚追夫启程", "desc": "听闻皮耶德出海，在热那亚拉上青梅竹马托尼，筹得帆船「南风」号扬帆追寻。"},
	"gaiden_h0_c01": {"title": "那不勒斯结识朱亚诺", "desc": "前往那不勒斯拜访朱亚诺教授，接下地图与遗迹调查委托，正式踏上冒险之路。"},
	"gaiden_h0_c02": {"title": "狮身人面像首航", "desc": "启程前往埃及一带调查狮身人面像，完成初次远航勘察并向教授复命。"},
	"gaiden_h0_c03": {"title": "英伦圣杯调查", "desc": "奉教授之托赴伦敦酒馆打探圣杯线索，体验登陆探索并遭遇海盗伏击。", "port": 29},
	"gaiden_h0_c04": {"title": "获封爵位与新动向", "desc": "凭借发现物获封爵位、受到热那亚总督嘉奖，并打听到皮耶德的最新去向。"},
	"gaiden_h0_c05": {"title": "韦拉克路斯救人", "desc": "海上出手相助遇险少女，远航新大陆韦拉克路斯追查烟雾岛与玛雅遗迹线索。"},
	"gaiden_h0_c06": {"title": "阿姆斯特丹与非洲考据", "desc": "赴阿姆斯特丹红鲸亭打听恩斯特下落，循线索向好望角与马达加斯加进发。"},
	"gaiden_h0_c07": {"title": "印度湿婆神像之谜", "desc": "携带同伴卡秋帕深入印度洋，在各地酒馆搜集湿婆神像与印度奇观情报。"},
	"gaiden_h0_c08": {"title": "新大陆特产采购", "desc": "奉教授之命赴危险港口采购稀缺特产，途中险象环生并初次品尝咖喱。"},
	"gaiden_h0_c09": {"title": "马萨瓦追踪皮耶德", "desc": "经玛琪露塔与里斯本情报追踪至红海马萨瓦，在旅馆与码头探寻皮耶德踪迹。"},
	"gaiden_h0_c10": {"title": "东航大明与日本长崎", "desc": "突破大明海禁并抵达日本长崎与界港，在酒馆与旅馆中卷入当地风波。"},
	"gaiden_h0_c11": {"title": "教授的奇梦委托", "desc": "返回那不勒斯听取朱亚诺教授的奇异梦境，展开新一轮秘宝线索调查。"},
	"gaiden_h0_c12": {"title": "太阳石封印与终章", "desc": "声望超越皮耶德后赴韦拉克路斯酒馆汇合，直奔封印湖决战并封印太阳石。", "port": 49, "sec": 6},

	# 外传 1: 萨尔瓦多·雷斯
	"gaiden_h1_c00": {"title": "阿尔及尔违令出战", "desc": "擅自出战遭黑胡子希尔顿斥责，获赠「胜利者」号与土耳其弯刀，开启海盗生涯。"},
	"gaiden_h1_c01": {"title": "塞维利亚初试锋芒", "desc": "袭击商船积累海盗名声，按父亲派来的密使指引前往塞维利亚周边活动。"},
	"gaiden_h1_c02": {"title": "休达酒馆密探", "desc": "遭阿尔及尔据点禁入，前往休达酒馆打探新目标与海上情报。"},
	"gaiden_h1_c03": {"title": "那不勒斯伏击雅各布", "desc": "赴那不勒斯海域搜寻并截击雅各布舰队，途中与米兰达一行不期而遇。"},
	"gaiden_h1_c04": {"title": "首次缴纳贡金", "desc": "遭遇总部催收贡金，继续劫掠商船扩充实力以赢得希尔顿重视。"},
	"gaiden_h1_c05": {"title": "讨伐风波与挽回声望", "desc": "阿尔及尔派约克抢先立功，萨尔瓦多受命出击以挽回海盗声望。"},
	"gaiden_h1_c06": {"title": "北欧追击沃尔格·阿里", "desc": "经休达与里斯本获取高价情报，一路北上斯德哥尔摩追击沃尔格·阿里。", "port": 26},
	"gaiden_h1_c07": {"title": "截击奥斯曼舰队", "desc": "围绕阿尔金与休达追踪奥斯曼舰队动向，迎战增援舰队夺取海战胜利。", "port": 26},
	"gaiden_h1_c08": {"title": "归港受冷与新冲突", "desc": "击溃奥斯曼舰队凯旋却遭冷遇，在休达与港口遭遇挑衅冲突。"},
	"gaiden_h1_c09": {"title": "新大陆追寻卡特琳娜", "desc": "远赴新大陆海域搜寻活跃中的海盗卡特琳娜并展开海上交锋。", "port": 48},
	"gaiden_h1_c10": {"title": "红港潜行与突围", "desc": "违抗待命命令在阿尔及尔与汉堡一带暗中侦察，深夜潜行并迎战拦截舰队。"},
	"gaiden_h1_c11": {"title": "东航泉州长崎寻火药", "desc": "跨越好望角与印度洋，深入大明泉州与日本长崎打听新型火药下落。"},
	"gaiden_h1_c12": {"title": "交付火药与备战尼科西亚", "desc": "将火药运抵汉堡交予沃尔夫博士，新型火炮完工，阿尔及尔宣布对尼科西亚开战。"},
	"gaiden_h1_c13": {"title": "新大陆催贡与英雄门槛", "desc": "再次遭遇总部催缴贡金，为获得参加尼科西亚大战的资格而提升海盗威名。"},
	"gaiden_h1_c14": {"title": "奇袭尼科西亚夏洛克", "desc": "潜入尼科西亚与托哥会合，在造船厂与酒馆摸清敌情后迎战夏洛克舰队。"},
	"gaiden_h1_c15": {"title": "战后归返与质询", "desc": "击破夏洛克后得知同伴受牵连，决定返回阿尔及尔向养父希尔顿当面问明真相。"},
	"gaiden_h1_c16": {"title": "追寻传说之铠", "desc": "赴那不勒斯、卑尔根与波尔多调查传说之铠与龙鳞线索，与神秘女盗再会。"},
	"gaiden_h1_c17": {"title": "突围英国舰队", "desc": "海上突遭舰队合围，强行突围击退英国舰队后全速追击阿尔及尔主力。"},
	"gaiden_h1_c18": {"title": "卡特琳娜伏击战", "desc": "再次陷入海上包围圈，与出动的卡特琳娜舰队正面交锋。"},
	"gaiden_h1_c19": {"title": "汉堡重逢里奥诺", "desc": "追抵斯德哥尔摩与汉堡造船厂，与失散的里奥诺重逢并直面希尔顿追兵。"},
	"gaiden_h1_c20": {"title": "里斯本线索与终极决战", "desc": "在里斯本与卡宴寻访生还海员与沃尔夫博士，引出阿尔及尔主力迎来最终海上决战。"},
}

func _load_map_nodes() -> void:
	var raw: Variant = Uw2Assets.load_json("res://assets/data/mapnodes.json")
	var nodes_raw: Array = raw.get("nodes", []) if raw is Dictionary else []
	_map_nodes.clear()
	_map_adj.clear()
	for i in range(nodes_raw.size()):
		var n: Dictionary = nodes_raw[i]
		_map_nodes.append({"x": int(n.get("x", 0)), "y": int(n.get("y", 0))})
		_map_adj.append([])
	for i in range(nodes_raw.size()):
		var links: Array = nodes_raw[i].get("links", [])
		for nb_v in links:
			if nb_v == null:
				continue
			var nb := int(nb_v)
			if nb >= 0 and nb < nodes_raw.size() and nb != i:
				if not (_map_adj[i] as Array).has(nb):
					(_map_adj[i] as Array).append(nb)
				if not (_map_adj[nb] as Array).has(i):
					(_map_adj[nb] as Array).append(i)

static func _wrap_dx(x1: float, x2: float) -> float:
	var d := fmod(x2 - x1, 2160.0)
	d = fmod(d + 3240.0, 2160.0) - 1080.0
	return d

func _nearest_map_node(x: int, y: int) -> int:
	var best := 0
	var best_d2 := INF
	for i in range(_map_nodes.size()):
		var n: Dictionary = _map_nodes[i]
		var dx := _wrap_dx(float(x), float(n["x"]))
		var dy := float(int(n["y"]) - y)
		var d2 := dx * dx + dy * dy
		if d2 < best_d2:
			best_d2 = d2
			best = i
	return best

func _bfs_map_node_path(start_node: int, end_node: int) -> Array:
	if start_node == end_node:
		return [start_node]
	var prev := PackedInt32Array()
	prev.resize(_map_nodes.size())
	prev.fill(-1)
	prev[start_node] = start_node
	var q: Array[int] = [start_node]
	var head := 0
	while head < q.size():
		var cur := q[head]
		head += 1
		for nb in (_map_adj[cur] as Array):
			if prev[nb] != -1:
				continue
			prev[nb] = cur
			if nb == end_node:
				var path_out: Array[int] = []
				var p := end_node
				while p != start_node:
					path_out.append(p)
					p = prev[p]
				path_out.append(start_node)
				path_out.reverse()
				return path_out
			q.append(nb)
	return [start_node, end_node]

static func _paint_world_point(st: Uw2GameState, x: float, y: float, radius: int = 1) -> void:
	var wx := int(round(x)) % 2160
	if wx < 0:
		wx += 2160
	var wy := clampi(int(round(y)), 0, 1079)
	@warning_ignore("integer_division")
	var cx0 := int(wx / 24)
	@warning_ignore("integer_division")
	var cy0 := int(wy / 24)
	for dy in range(-radius, radius + 1):
		for dx in range(-radius, radius + 1):
			var cx := (cx0 + dx + 90) % 90
			var cy := clampi(cy0 + dy, 0, 44)
			Uw2WorldHelpers.discover_world_cell_if_unseen(st, cx, cy)

func _paint_sea_route_between_ports(st: Uw2GameState, port_a: int, port_b: int) -> void:
	var p_a := st.port(port_a)
	var p_b := st.port(port_b)
	var ax := int(p_a.get("x", 0))
	var ay := int(p_a.get("y", 0))
	var bx := int(p_b.get("x", 0))
	var by := int(p_b.get("y", 0))
	var n_a := _nearest_map_node(ax, ay)
	var n_b := _nearest_map_node(bx, by)
	var node_path := _bfs_map_node_path(n_a, n_b)
	var waypoints: Array = [{"x": ax, "y": ay}]
	var loc_nodes: Array = st.runtime().get("exploration", {}).get("locationNodes", [])
	for idx in node_path:
		waypoints.append(_map_nodes[idx])
		if idx >= 0 and idx < loc_nodes.size():
			loc_nodes[idx] = true
	waypoints.append({"x": bx, "y": by})
	for i in range(waypoints.size() - 1):
		var a: Dictionary = waypoints[i]
		var b: Dictionary = waypoints[i + 1]
		var dx := _wrap_dx(float(a["x"]), float(b["x"]))
		var dy := float(int(b["y"]) - int(a["y"]))
		var dist := sqrt(dx * dx + dy * dy)
		var steps := maxi(1, int(ceil(dist / 12.0)))
		for s in range(steps + 1):
			var t := float(s) / float(steps)
			_paint_world_point(st, float(a["x"]) + dx * t, float(a["y"]) + dy * t, 1)

static func _has_story_progress(node: Variant) -> bool:
	if node is Array:
		for item in (node as Array):
			if _has_story_progress(item):
				return true
		return false
	if node is Dictionary:
		var d: Dictionary = node
		var op := str(d.get("op", ""))
		if op in ["next_section", "next_chapter", "ending", "sea_fortress_battle", "voyage_to_algiers"]:
			return true
		for v in d.values():
			if _has_story_progress(v):
				return true
	return false

static func _collect_progress_ports(section: Variant) -> Array[int]:
	var out: Array[int] = []
	if not (section is Dictionary):
		return out
	var sec: Dictionary = section
	var handlers: Dictionary = sec.get("handlers", {})
	for tr_v in sec.get("triggers", []):
		if not (tr_v is Dictionary):
			continue
		var tr: Dictionary = tr_v
		if not tr.has("port") or tr["port"] == null:
			continue
		var port_id := int(tr["port"])
		if port_id < 0 or port_id >= 130:
			continue
		var hv: Variant = handlers.get(str(tr.get("handler", "")), null)
		if hv == null or not _has_story_progress(hv):
			continue
		if not out.has(port_id):
			out.append(port_id)
	return out

static func _resolve_chapter_port(chap_obj: Dictionary, home_port: int) -> int:
	var sections: Array = []
	for s in chap_obj.get("sections", []):
		if s is Dictionary:
			sections.append(s)
	if not sections.is_empty():
		var s0_ports := _collect_progress_ports(sections[0])
		if not s0_ports.is_empty():
			for p in s0_ports:
				if p != home_port:
					return p
			return s0_ports[0]
	var all_ports: Array[int] = []
	for sec in sections:
		for p in _collect_progress_ports(sec):
			if not all_ports.has(p):
				all_ports.append(p)
	if not all_ports.is_empty():
		for p in all_ports:
			if p != home_port:
				return p
		return all_ports[0]
	return home_port

static func _resolve_chapter_plan(hero_def: Dictionary, chap_no: int, ratio: float) -> Dictionary:
	var campaign := str(hero_def["campaign"])
	var hero_id := int(hero_def["heroId"])
	var archetype := str(hero_def["archetype"])
	var is_combat := archetype == "combat"
	var is_explorer := archetype == "explorer"

	var primary_fame := int(round(1800.0 + pow(ratio, 1.25) * 43000.0))
	var rank := clampi(int(round(1.0 + ratio * 7.0)), 1, 8)
	var money := int(round(25000.0 + pow(ratio, 1.55) * 650000.0))
	var bank := int(round(pow(ratio, 1.8) * 500000.0))
	var sim_months := 2 if chap_no == 1 else maxi(4, int(round(3.0 + ratio * 30.0)))
	var ship_count := 1
	if chap_no > 1:
		if ratio <= 0.28: ship_count = 2
		elif ratio <= 0.48: ship_count = 3
		elif ratio <= 0.68: ship_count = 5 if is_combat else 4
		elif ratio <= 0.85: ship_count = 6 if is_combat else 5
		else: ship_count = 7 if is_combat else 6
	var nav_level := int(round((5.0 + ratio * 32.0) if is_explorer else (4.0 + ratio * 25.0)))
	var battle_level := int(round((6.0 + ratio * 32.0) if is_combat else (3.0 + ratio * 22.0)))
	var ottoman_allied := 0

	if campaign == "uw2":
		match hero_id:
			0:
				var f := [0, 2600, 9500, 18500, 32500, 43500]
				var r := [0, 1, 2, 4, 6, 8]
				var s := [0, 1, 3, 4, 5, 7]
				var mo := [0, 2, 8, 15, 22, 30]
				if chap_no < f.size(): primary_fame = f[chap_no]
				if chap_no < r.size(): rank = r[chap_no]
				if chap_no < s.size(): ship_count = s[chap_no]
				if chap_no < mo.size(): sim_months = mo[chap_no]
			1:
				var f := [0, 1200, 2600, 5200, 9500, 14000, 22000, 36000]
				var r := [0, 1, 2, 3, 4, 5, 6, 7]
				var s := [0, 1, 2, 3, 4, 5, 6, 7]
				var mo := [0, 2, 6, 10, 14, 18, 24, 30]
				if chap_no < f.size(): primary_fame = f[chap_no]
				if chap_no < r.size(): rank = r[chap_no]
				if chap_no < s.size(): ship_count = s[chap_no]
				if chap_no < mo.size(): sim_months = mo[chap_no]
			2:
				var f := [0, 2500, 7500, 22000, 32500, 42000]
				var r := [0, 1, 3, 5, 6, 8]
				var s := [0, 1, 3, 5, 6, 7]
				var mo := [0, 2, 8, 16, 24, 30]
				if chap_no < f.size(): primary_fame = f[chap_no]
				if chap_no < r.size(): rank = r[chap_no]
				if chap_no < s.size(): ship_count = s[chap_no]
				if chap_no < mo.size(): sim_months = mo[chap_no]
				if chap_no == 3: money = maxi(money, 180000)
			3:
				var f := [0, 2200, 8000, 23500, 43000]
				var r := [0, 1, 3, 5, 7]
				var s := [0, 1, 3, 4, 6]
				var mo := [0, 2, 10, 20, 30]
				if chap_no < f.size(): primary_fame = f[chap_no]
				if chap_no < r.size(): rank = r[chap_no]
				if chap_no < s.size(): ship_count = s[chap_no]
				if chap_no < mo.size(): sim_months = mo[chap_no]
			4:
				var f := [0, 3200, 14500, 42500]
				var r := [0, 1, 4, 7]
				var s := [0, 1, 4, 6]
				var mo := [0, 3, 14, 28]
				if chap_no < f.size(): primary_fame = f[chap_no]
				if chap_no < r.size(): rank = r[chap_no]
				if chap_no < s.size(): ship_count = s[chap_no]
				if chap_no < mo.size(): sim_months = mo[chap_no]
			5:
				var f := [0, 3500, 12000, 24000, 34000, 44000]
				var r := [0, 1, 2, 4, 6, 8]
				var s := [0, 1, 3, 4, 5, 6]
				var mo := [0, 2, 9, 17, 25, 32]
				var cash := [0, 120000, 1180000, 750000, 1650000, 3400000]
				var allied := [0, 0, 0, 32, 52, 55]
				if chap_no < f.size(): primary_fame = f[chap_no]
				if chap_no < r.size(): rank = r[chap_no]
				if chap_no < s.size(): ship_count = s[chap_no]
				if chap_no < mo.size(): sim_months = mo[chap_no]
				if chap_no < cash.size(): money = cash[chap_no]
				bank = int(round(ratio * 900000.0))
				if chap_no < allied.size(): ottoman_allied = allied[chap_no]
	elif campaign == "gaiden":
		if hero_id == 0:
			var f := [0, 400, 1200, 2600, 4200, 5600, 6800, 8800, 12500, 18000, 27500, 33500, 46500]
			var r := [0, 1, 1, 1, 1, 2, 2, 3, 4, 5, 6, 7, 8]
			var s := [0, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6]
			var mo := [0, 2, 4, 6, 8, 11, 14, 17, 20, 23, 27, 30, 34]
			if chap_no < f.size(): primary_fame = f[chap_no]
			if chap_no < r.size(): rank = r[chap_no]
			if chap_no < s.size(): ship_count = s[chap_no]
			if chap_no < mo.size(): sim_months = mo[chap_no]
			if chap_no >= 3: money = maxi(money, 45000)
		elif hero_id == 1:
			var f := [0, 2400, 4600, 6500, 8200, 10200, 12200, 14200, 16200, 18200, 21800, 24200, 26500, 29000, 32200, 34200, 37200, 39800, 42200, 44500, 48000]
			var r := [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3]
			var s := [0, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7]
			var mo := [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40]
			if chap_no < f.size(): primary_fame = f[chap_no]
			if chap_no < r.size(): rank = r[chap_no]
			if chap_no < s.size(): ship_count = s[chap_no]
			if chap_no < mo.size(): sim_months = mo[chap_no]
			if chap_no == 6: money = maxi(money, 60000)

	return {
		"primaryFame": primary_fame,
		"rank": rank,
		"money": money,
		"bank": bank,
		"simMonths": sim_months,
		"shipCount": ship_count,
		"navLevel": nav_level,
		"battleLevel": battle_level,
		"ottomanAlliedPorts": ottoman_allied,
	}

static func _resolve_cannon_type(hero_def: Dictionary, chap_no: int, ratio: float, is_flagship: bool) -> int:
	if str(hero_def["campaign"]) == "gaiden":
		if int(hero_def["heroId"]) == 1 and chap_no >= 13: return 7
		if ratio >= 0.7: return 6
		if ratio >= 0.4: return 4
		return 2
	if ratio >= 0.85 and str(hero_def["archetype"]) == "combat":
		return 7 if is_flagship else 6
	if ratio >= 0.65: return 6
	if ratio >= 0.35: return 4
	return 2

static func _pick_ship_types(hero_def: Dictionary, chap_no: int, ship_count: int, ratio: float) -> Array:
	if chap_no == 1:
		return [int(hero_def["ch1ShipType"])]
	var pools: Array = hero_def["fleetPools"]
	var tier_idx := mini(pools.size() - 1, maxi(1, int(floor(ratio * float(pools.size())))))
	var pool: Array = pools[tier_idx]
	var out: Array = []
	for i in range(ship_count):
		out.append(int(pool[i % pool.size()]))
	return out

static func _resolve_figurehead(ratio: float, is_flagship: bool, rng: Uw2Rng) -> int:
	if ratio < 0.2: return (1 + rng.random(2)) if is_flagship else 0
	if ratio < 0.5: return (3 + rng.random(3)) if is_flagship else (1 + rng.random(3))
	if ratio < 0.8: return (6 + rng.random(3)) if is_flagship else (3 + rng.random(4))
	return (8 + rng.random(2)) if is_flagship else (5 + rng.random(4))

static func _assign_ship_to_slot(
	st: Uw2GameState, fl: Dictionary, slot_idx: int, ship_type_id: int,
	ship_display_name: String, captain_id: int, cannon_type: int,
	figurehead: int, is_combat: bool, exact_ch1_compat: bool, rng: Uw2Rng
) -> String:
	var stype := st.ship_type(ship_type_id)
	var tmpl := st.ship(ship_type_id + 0x28)
	var ship_idx := Uw2WorldHelpers.find_ship_record(st)
	assert(ship_idx >= 0, "预设第 %d 船没有可用的船只记录" % slot_idx)

	var ship := st.ship(ship_idx)
	ship["name"] = ship_display_name if not ship_display_name.is_empty() else str(tmpl.get("name", ""))
	ship["type"] = ship_type_id
	ship["flags"] = int(tmpl.get("flags", 0))
	ship["maxGuns"] = int(tmpl.get("maxGuns", 0))
	ship["maxCrew"] = int(tmpl.get("maxCrew", 0))
	ship["maxCargo"] = maxi(0, int(stype.get("capacity", 0)) - int(ship["maxGuns"]) - int(ship["maxCrew"]))

	var sv := Uw2WorldHelpers.fleet_ship_slot(fl, slot_idx)
	var dur_factor := 0.9 if exact_ch1_compat else (0.86 + float(rng.random(12)) / 100.0)
	var stype_dur := int(stype.get("durability", 10))
	var dur := maxi(10, mini(stype_dur, int(float(stype_dur) * dur_factor)))
	sv["maxDurability"] = dur
	sv["durability"] = dur
	sv["turn"] = int(stype.get("turn", 0))
	sv["propulsion"] = int(stype.get("propulsion", 0))
	var gun_jitter := 0.0 if exact_ch1_compat else float(rng.random(11) - 5) / 100.0
	var crew_jitter := 0.0 if exact_ch1_compat else float(rng.random(9) - 4) / 100.0
	var gun_ratio := clampf((0.88 if is_combat else 0.68) + gun_jitter, 0.45, 1.0)
	var crew_ratio := clampf((0.84 if is_combat else 0.70) + crew_jitter, 0.5, 0.96)
	sv["guns"] = mini(int(ship["maxGuns"]), maxi(5, int(round(float(ship["maxGuns"]) * gun_ratio))))
	sv["crew"] = mini(int(ship["maxCrew"]), maxi(int(stype.get("minCrew", 1)) + 10, int(round(float(ship["maxCrew"]) * crew_ratio))))
	sv["ship"] = ship_idx
	sv["flags"] = int(Uw2Flags.ShipSlotFlag["ACTIVE"]) | (cannon_type & int(Uw2Flags.ShipSlotFlag["CANNON_MASK"]))

	var cs := st.crew_slot(slot_idx)
	var max_cargo := maxi(20, int(ship["maxCargo"]))
	var water_units := mini(int(floor(float(max_cargo) * 0.32)), 60) * 10
	var food_units := mini(int(floor(float(max_cargo) * 0.32)), 60) * 10
	var material := mini(int(floor(float(max_cargo) * 0.12)), 25)
	var ammo := mini(int(floor(float(max_cargo) * (0.18 if is_combat else 0.12))), 40)
	cs["water"] = water_units
	cs["food"] = food_units
	cs["material"] = material
	cs["ammo"] = ammo
	cs["navRatio"] = 25 if exact_ch1_compat else (25 + rng.random(16))
	cs["lookRatio"] = 50 if exact_ch1_compat else (35 + rng.random(21))
	@warning_ignore("integer_division")
	cs["loadTotal"] = int(water_units / 10) + int(food_units / 10) + material + ammo
	cs["captain"] = captain_id
	cs["morale"] = 90 if exact_ch1_compat else (88 + rng.random(11))
	cs["figurehead"] = figurehead
	var cg: Array = cs.get("cargoGoods", [])
	var ca: Array = cs.get("cargoAmts", [])
	for k in range(mini(Uw2Flags.CARGO_SLOTS, mini(cg.size(), ca.size()))):
		cg[k] = null
		ca[k] = 0
	return str(ship["name"])

static func _grow_person_like_real_play(p: Dictionary, target_nav_lv: int, target_bat_lv: int, rng: Uw2Rng) -> void:
	var cur_nav := int(p.get("navLevel", 1))
	var cur_bat := int(p.get("battleLevel", 1))
	var nav_gain := maxi(0, target_nav_lv - cur_nav)
	var bat_gain := maxi(0, target_bat_lv - cur_bat)
	p["navLevel"] = maxi(cur_nav, target_nav_lv)
	p["battleLevel"] = maxi(cur_bat, target_bat_lv)

	var stats: Array = p.get("stats", [])
	var add_stat := func(idx: int, steps: int, chance_pct: int) -> void:
		if idx >= stats.size():
			return
		var cur := int(stats[idx])
		for _i in range(steps):
			if rng.random(100) < chance_pct:
				cur = mini(100, cur + 1 + rng.random(2))
		stats[idx] = cur

	add_stat.call(0, int(round(float(nav_gain + bat_gain) * 0.35)), 48)
	add_stat.call(1, nav_gain, 55)
	add_stat.call(2, nav_gain, 45)
	add_stat.call(3, nav_gain, 42)
	add_stat.call(4, bat_gain, 55)
	add_stat.call(5, bat_gain, 52)

	var nl := mini(int(p["navLevel"]), 18)
	var bl := mini(int(p["battleLevel"]), 18)
	var nav_need := nl * nl * 30
	var bat_need := bl * bl * 30
	p["navExp"] = mini(60000, int(round(float(nav_need) * (0.12 + float(rng.random(72)) / 100.0))))
	p["battleExp"] = mini(60000, int(round(float(bat_need) * (0.12 + float(rng.random(72)) / 100.0))))

static func _find_free_party_slot(st: Uw2GameState) -> int:
	for i in range(Uw2Flags.PARTY_SLOTS):
		if st.party_crew(i) == null:
			return i
	return -1

static func _hire_tavern_officer(
	st: Uw2GameState, hero_def: Dictionary, role: int,
	target_nav_lv: int, target_bat_lv: int, rng: Uw2Rng, used_ids: Dictionary
) -> Variant:
	var slot := _find_free_party_slot(st)
	if slot < 0:
		return null
	var pref: Array = hero_def.get("preferredNations", [int(hero_def["ownNation"])])
	var candidates: Array = []
	var pf_active := int(Uw2Flags.PersonFace["ACTIVE"])
	var pf_nat_mask := int(Uw2Flags.PersonFace["NATION_MASK"])
	var pf_none := int(Uw2Flags.PersonFleet["NONE"])
	var sf := Uw2Flags.SkillFlag
	for id in range(6, Uw2WorldHelpers.TOTAL_PERSONS):
		if RESERVED_PERSON_IDS.has(id) or used_ids.has(id):
			continue
		var p := st.person(id)
		var face := int(p.get("face", 0))
		if (face & pf_active) == 0 or int(p.get("fleet", pf_none)) != pf_none:
			continue
		if str(p.get("givenName", "")).is_empty() and str(p.get("familyName", "")).is_empty():
			continue
		var nat := face & pf_nat_mask
		var nat_bonus := 55.0 if nat == int(pref[0]) else (28.0 if pref.has(nat) else 0.0)
		var s: Array = p.get("stats", [0, 0, 0, 0, 0, 0, 0, 0])
		var skills := int(p.get("skills", 0))
		var role_score := float(int(s[0]) + int(s[1]))
		if role == 2:
			role_score = float(s[0]) * 1.3 + float(s[1]) + float(s[4]) * 0.8
		elif role == 5:
			role_score = float(s[2]) * 1.4 + float(s[6]) + (45.0 if (skills & int(sf["ACCOUNTING"])) != 0 else 0.0)
		elif role == 4:
			role_score = float(s[1]) * 1.2 + float(s[3]) * 1.2 + (45.0 if (skills & int(sf["SURVEY"])) != 0 else 0.0)
		elif role == 6:
			role_score = float(s[4]) * 1.3 + float(s[5]) * 1.1
		var hero_salt := float((id * 37 + (int(hero_def["heroId"]) + 1) * 89 + (41 if str(hero_def["campaign"]) == "gaiden" else 7) + role * 19) % 53)
		var total := role_score + nat_bonus + hero_salt + float(rng.random(25))
		candidates.append({"id": id, "total": total})
	if candidates.is_empty():
		return null
	candidates.sort_custom(func(a: Dictionary, b: Dictionary) -> bool: return float(a["total"]) > float(b["total"]))
	var pick := int(candidates[rng.random(mini(3, candidates.size()))]["id"])
	used_ids[pick] = true
	Uw2WorldHelpers.enlist_crew(st, slot, pick, null)
	var p := st.person(pick)
	p["role"] = role
	p["loyalty"] = 86 + rng.random(12)
	p["face"] = int(p.get("face", 0)) & ~int(Uw2Flags.PersonFace["UNPAID"])
	_grow_person_like_real_play(p, target_nav_lv, target_bat_lv, rng)
	if role == 5:
		p["skills"] = int(p.get("skills", 0)) | int(sf["ACCOUNTING"])
	elif role == 4:
		p["skills"] = int(p.get("skills", 0)) | int(sf["SURVEY"])
	elif role == 2 and str(hero_def["archetype"]) == "combat":
		p["skills"] = int(p.get("skills", 0)) | int(sf["GUNNERY"])
	var sal := clampi(int(round(float(int(p["navLevel"]) + int(p["battleLevel"])) / 4.0)), 1, 25)
	Uw2WorldHelpers.set_party_salary_unit(st, slot, sal)
	return pick

static func _equip_stage_gear(st: Uw2GameState, hero_def: Dictionary, chap_no: int, ratio: float) -> Dictionary:
	var inv_slots := Uw2Flags.INV_SLOTS
	for i in range(inv_slots):
		st.set_inventory(i, null)
	var eq_flag := int(Uw2Flags.ItemFlag["EQUIPPED"])
	for i in range(100):
		var it := st.get_item(i)
		if not it.is_empty():
			it["kindFlags"] = int(it.get("kindFlags", 0)) & ~eq_flag

	var is_gaiden := str(hero_def["campaign"]) == "gaiden"
	var hid := int(hero_def["heroId"])
	var weapon_id := 2
	var armor_id := 17
	var extras: Array[int] = []
	if ratio < 0.25:
		weapon_id = 7 if (is_gaiden and hid == 1) else 2
		armor_id = 17
		extras.append_array([21 if is_gaiden else 20, 24, 25])
	elif ratio < 0.65:
		weapon_id = 27 if is_gaiden else 11
		armor_id = 19
		extras.append_array([21, 23, 24, 25, 42])
	elif ratio < 0.85:
		weapon_id = (28 if hid == 0 else 73) if is_gaiden else 74
		armor_id = 48 if is_gaiden else 78
		extras.append_array([21 if is_gaiden else 22, 23, 24, 25, 42, 43])
	else:
		weapon_id = (28 if hid == 0 else 49) if is_gaiden else 76
		armor_id = (46 if hid == 0 else 75) if is_gaiden else 75
		extras.append_array([21 if is_gaiden else 22, 23, 24, 25, 42, 43])

	if not is_gaiden and hid == 2 and chap_no >= 1:
		extras.append(32)
	if not is_gaiden and hid == 5 and chap_no >= 2:
		extras.append(37)

	var bag: Array[int] = [weapon_id, armor_id]
	bag.append_array(extras)
	for i in range(mini(bag.size(), inv_slots)):
		st.set_inventory(i, bag[i])
	var wp := st.get_item(weapon_id)
	var ar := st.get_item(armor_id)
	wp["kindFlags"] = int(wp.get("kindFlags", 0)) | eq_flag
	ar["kindFlags"] = int(ar.get("kindFlags", 0)) | eq_flag
	return {"weaponName": str(wp.get("name", "")), "armorName": str(ar.get("name", ""))}

static func _resolve_story_crew(campaign: String, hero_id: int, chap_no: int) -> Array:
	if chap_no <= 0:
		return []
	if campaign == "uw2":
		match hero_id:
			0:
				var list := [{"personId": 69, "role": 3}]
				if chap_no <= 4: list.append({"personId": 70, "role": 4})
				if chap_no == 1: list.append({"personId": 71, "role": 6})
				return list
			1:
				var list := [{"personId": 72, "role": 3}]
				if chap_no >= 2: list.append({"personId": 73, "role": 4})
				return list
			2: return [{"personId": 75, "role": 3}]
			3: return [{"personId": 77, "role": 3}]
			4: return [{"personId": 76, "role": 3}]
			5: return [{"personId": 78, "role": 3}]
	elif campaign == "gaiden":
		if hero_id == 0:
			return [{"personId": 69, "role": 3}]
		if hero_id == 1:
			var list := [{"personId": 70, "role": 3}]
			if chap_no >= 2 and chap_no <= 15:
				list.append({"personId": 71, "role": 4})
			return list
	return []

static func _ensure_ottoman_allied_ports(st: Uw2GameState, target_count: int, bump_economy: bool = false) -> void:
	if target_count <= 0:
		return
	var owner_mask := int(Uw2Flags.PortRegion["OWNER_MASK"])
	var current := 0
	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		if (int(st.port(p).get("region", 0)) & owner_mask) == 2:
			current += 1
	if current >= target_count:
		return
	var order: Array = []
	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		if Uw2WorldHelpers.is_capital_port(st, p):
			continue
		if (int(st.port(p).get("region", 0)) & owner_mask) == 2:
			continue
		var grp := int(st.get_port_economy(p).get("regionGroup", 0))
		var prio := 0 if grp == 4 else (1 if grp == 0 else (2 if grp == 5 else (3 if grp == 3 else 4)))
		order.append({"p": p, "prio": prio})
	order.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
		return int(a["prio"]) < int(b["prio"]) if int(a["prio"]) != int(b["prio"]) else int(a["p"]) < int(b["p"])
	)
	for entry in order:
		if current >= target_count:
			break
		var p := int(entry["p"])
		var port := st.port(p)
		var eco := st.get_port_economy(p)
		var inf: Array = eco.get("influence", [])
		for n in range(mini(6, inf.size())):
			inf[n] = 85 if n == 2 else mini(int(inf[n]), 5)
		if bump_economy:
			eco["commerce"] = mini(1000, int(eco.get("commerce", 0)) + 120)
			eco["industry"] = mini(1000, int(eco.get("industry", 0)) + 80)
		Uw2WorldHelpers.resolve_port_owner(port, eco, 2, p)
		current += 1

func _apply_geography_discoveries_and_logs(
	st: Uw2GameState, hero_def: Dictionary, chap_no: int, ratio: float,
	target_port: int, home_port: int, sim_months: int, rng: Uw2Rng
) -> void:
	var g := st.globals()
	var target_group := int(st.get_port_economy(target_port).get("regionGroup", 0)) if target_port < Uw2WorldHelpers.NORMAL_PORTS else 0
	var home_group := int(st.get_port_economy(home_port).get("regionGroup", 0)) if home_port < Uw2WorldHelpers.NORMAL_PORTS else 0
	var groups := {0: true, home_group: true, target_group: true}
	if ratio >= 0.3: groups[2] = true
	if ratio >= 0.4: groups[1] = true
	if ratio >= 0.55:
		groups[3] = true
		groups[4] = true
	if ratio >= 0.72: groups[5] = true
	if ratio >= 0.85:
		groups[6] = true
		groups[7] = true

	var discover_chance := 0.32 if chap_no == 1 else minf(0.92, 0.45 + ratio * 0.5)
	var visit_chance := 0.14 if chap_no == 1 else minf(0.62, 0.2 + ratio * 0.42)
	var visited_ports: Array[int] = []
	var pr_disc := int(Uw2Flags.PortRegion["DISCOVERED"])
	var pr_vis := int(Uw2Flags.PortRegion["VISITED"])

	for p in range(Uw2WorldHelpers.NORMAL_PORTS):
		var port := st.port(p)
		var grp := int(st.get_port_economy(p).get("regionGroup", 0))
		if not groups.has(grp):
			continue
		var must_inc := p == home_port or p == target_port or Uw2WorldHelpers.is_capital_port(st, p)
		if must_inc or float(rng.random(100)) < discover_chance * 100.0:
			port["region"] = int(port.get("region", 0)) | pr_disc
			if must_inc or float(rng.random(100)) < visit_chance * 100.0:
				port["region"] = int(port.get("region", 0)) | pr_vis
				visited_ports.append(p)

	var route_stops: Array[int] = [home_port]
	var hubs: Array[int] = []
	for p in visited_ports:
		if p != home_port and p != target_port:
			hubs.append(p)
	hubs.sort_custom(func(a: int, b: int) -> bool:
		var ga := int(st.get_port_economy(a).get("regionGroup", 0))
		var gb := int(st.get_port_economy(b).get("regionGroup", 0))
		return ga < gb if ga != gb else a < b
	)
	var max_hops := mini(hubs.size(), 4 if chap_no == 1 else int(round(6.0 + ratio * 16.0)))
	@warning_ignore("integer_division")
	var step := maxi(1, int(hubs.size() / max_hops)) if max_hops > 0 else 1
	var hi_idx := 0
	while hi_idx < hubs.size() and route_stops.size() <= max_hops:
		route_stops.append(hubs[hi_idx])
		hi_idx += step
	if target_port != home_port:
		route_stops.append(target_port)

	for i in range(route_stops.size() - 1):
		_paint_sea_route_between_ports(st, route_stops[i], route_stops[i + 1])
	var connected_ports := {}
	for rs_p in route_stops:
		connected_ports[int(rs_p)] = true
	for p in visited_ports:
		if not connected_ports.has(p):
			var pr_c := st.port(p)
			var px := float(pr_c.get("x", 0))
			var py := float(pr_c.get("y", 0))
			var best_anchor := home_port
			var best_d2 := INF
			for ap in connected_ports.keys():
				var apr := st.port(int(ap))
				var dx := _wrap_dx(px, float(apr.get("x", 0)))
				var dy := float(apr.get("y", 0)) - py
				var d2 := dx * dx + dy * dy
				if d2 < best_d2:
					best_d2 = d2
					best_anchor = int(ap)
			_paint_sea_route_between_ports(st, best_anchor, p)
			connected_ports[p] = true
		var pr := st.port(p)
		_paint_world_point(st, float(pr.get("x", 0)), float(pr.get("y", 0)), 1)
	var tp_r := st.port(target_port)
	var hp_r := st.port(home_port)
	_paint_world_point(st, float(tp_r.get("x", 0)), float(tp_r.get("y", 0)), 2)
	_paint_world_point(st, float(hp_r.get("x", 0)), float(hp_r.get("y", 0)), 2)

	# 写入与推演时间线对齐的真实航海日志
	var end_days := (int(g.get("year", 0)) * 12 + int(g.get("month", 0))) * 30 + int(g.get("day", 0))
	var start_days := maxi(30, end_days - maxi(40, sim_months * 28))
	var sample_stops := route_stops.slice(1)
	var log_count := mini(14, maxi(4, sample_stops.size() + 3))
	for i in range(log_count):
		var t := float(i + 1) / float(log_count + 1)
		var abs_day := mini(end_days - 1, maxi(start_days, int(round(float(start_days) + float(end_days - start_days) * t))))
		@warning_ignore("integer_division")
		var yr := int(abs_day / 360)
		var rem := abs_day % 360
		@warning_ignore("integer_division")
		var mo := int(rem / 30)
		var dy := rem % 30
		var rt := {"year": yr, "month": mo, "day": dy}
		var stop_port: int = int(sample_stops[i % sample_stops.size()]) if not sample_stops.is_empty() else target_port
		if i % 4 == 0 and stop_port != home_port:
			Uw2WorldHelpers.append_trade_log(st, rt, 9, stop_port, 0, 0)
		elif i % 4 == 1:
			Uw2WorldHelpers.append_trade_log(st, rt, 0, 4 + rng.random(18), 0, 0, stop_port)
		elif i % 4 == 2 and (str(hero_def["archetype"]) == "combat" or ratio >= 0.45):
			var enemy_fleet := (11 + rng.random(8)) if int(hero_def["ownNation"]) == 6 else (61 + rng.random(9))
			Uw2WorldHelpers.append_trade_log(st, rt, 2, enemy_fleet, 0, 0, 0)
		else:
			var eco := st.get_port_economy(stop_port if stop_port < Uw2WorldHelpers.NORMAL_PORTS else home_port)
			var good_id := 10 + rng.random(20)
			var rp := st.region_price(int(eco.get("priceRegion", 0)))
			var sb: Array = rp.get("sellBase", [])
			var base_p := maxi(20, int(sb[good_id]) if good_id < sb.size() else 80)
			var qty := 20 + rng.random(90)
			Uw2WorldHelpers.append_trade_log(st, rt, 12, good_id, base_p, qty)
	if target_port != home_port or chap_no > 1:
		Uw2WorldHelpers.append_trade_log(st, {"year": int(g["year"]), "month": int(g["month"]), "day": maxi(0, int(g["day"]) - 1)}, 0, 3 + rng.random(12), 0, 0, target_port)

	# 保护与设置剧情发现物
	var df := Uw2Flags.DiscoveryFlag
	var protected := {}
	if str(hero_def["campaign"]) == "gaiden" and int(hero_def["heroId"]) == 0:
		for did in MIRANDA_STORY_DISCOVERIES:
			protected[did] = true
			var d := st.discovery(did)
			d["flags"] = (int(d.get("flags", 0)) & int(df["KIND_MASK"])) | int(df["FOUND"])
		for step_d in MIRANDA_REPORTED_BY_CHAPTER:
			if chap_no >= int(step_d["minChap"]):
				for did in (step_d["ids"] as Array):
					var d := st.discovery(int(did))
					d["flags"] = int(d.get("flags", 0)) | int(df["FOUND"]) | int(df["SEEN_AT_SEA"]) | int(df["KNOWN"]) | int(df["REPORTED"])
	elif str(hero_def["campaign"]) == "gaiden" and int(hero_def["heroId"]) == 1:
		protected[19] = true
		var d19 := st.discovery(19)
		d19["flags"] = (int(d19.get("flags", 0)) & int(df["KIND_MASK"])) | int(df["FOUND"])
		if chap_no >= 17:
			d19["flags"] = int(d19["flags"]) | int(df["SEEN_AT_SEA"]) | int(df["KNOWN"]) | int(df["REPORTED"])

	var target_disc := (3 if str(hero_def["archetype"]) == "explorer" else 1) if chap_no == 1 else int(round((36.0 if str(hero_def["archetype"]) == "explorer" else 16.0) * ratio))
	var marked := 0
	for i in range(Uw2WorldHelpers.MAP_DISCOVERIES):
		if marked >= target_disc:
			break
		if protected.has(i):
			continue
		var d := st.discovery(i)
		var flg := int(d.get("flags", 0))
		if (flg & int(df["FOUND"])) == 0 or (flg & int(df["REPORTED"])) != 0 or int(d.get("item", 0)) >= 0x5A:
			continue
		var dx := int(d.get("x", -1))
		var dy := int(d.get("y", -1))
		if dx < 0 or dy < 0:
			continue
		@warning_ignore("integer_division")
		var dcx := (int(dx / 24) + 90) % 90
		@warning_ignore("integer_division")
		var dcy := clampi(int(dy / 24), 0, 44)
		if not Uw2WorldHelpers.is_world_cell_explored(st, dcx, dcy):
			continue
		if rng.random(100) < 55:
			d["flags"] = flg | int(df["SEEN_AT_SEA"]) | int(df["KNOWN"]) | int(df["REPORTED"])
			marked += 1

static func _apply_story_prerequisites(st: Uw2GameState, hero_def: Dictionary, chap_no: int) -> void:
	var g := st.globals()
	var hero_prog: Dictionary = st.runtime().get("story", {}).get("hero", {})
	var today := (int(g.get("year", 0)) * 12 + int(g.get("month", 0))) * 30 + int(g.get("day", 0))
	var hid := int(hero_def["heroId"])
	var nf_contract := int(Uw2Flags.NobleFlag["CONTRACTED"])

	if str(hero_def["campaign"]) == "uw2":
		match hid:
			0:
				if chap_no == 2: Uw2StoryProgress.write_story_value(hero_prog, "john.lockeSearchPort", 2)
				if chap_no == 3: Uw2StoryProgress.write_story_value(hero_prog, "john.staffWaitUntilMonth", (int(g["month"]) + 1) % 12)
			1:
				if chap_no == 5: Uw2StoryProgress.write_story_value(hero_prog, "catarina.johnSearchPort", 0)
			2:
				if chap_no == 1: Uw2StoryProgress.write_story_value(hero_prog, "otto.openingMissionBranch", 0)
				if chap_no == 5: Uw2StoryProgress.write_story_value(hero_prog, "otto.missionDeadline", today + 90)
			3:
				st.noble(9)["flags"] = int(st.noble(9).get("flags", 0)) | nf_contract
			4:
				st.noble(0)["flags"] = int(st.noble(0).get("flags", 0)) | nf_contract
			5:
				if chap_no >= 3: Uw2StoryProgress.write_story_value(hero_prog, "ali.loanAccepted", 1)
		return

	if hid == 0:
		if chap_no >= 2: st.noble(18)["flags"] = int(st.noble(18).get("flags", 0)) | nf_contract
		if chap_no >= 7: st.noble(9)["flags"] = int(st.noble(9).get("flags", 0)) | nf_contract
		if chap_no >= 6: Uw2StoryProgress.write_story_value(hero_prog, "miranda.discoveryStoryBits", 1)
		if chap_no == 12: Uw2StoryProgress.write_story_value(hero_prog, "miranda.missionDeadline", today + 180)
		return

	if hid == 1:
		var tribute_totals := [0, 0, 0, 0, 0, 30, 30, 50, 60, 70, 80, 100, 120, 150, 200, 200, 200, 200, 200, 200, 200]
		var tribute := int(tribute_totals[chap_no]) if chap_no < tribute_totals.size() else 200
		if tribute > 0:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.tributeTotal", tribute)
		var days_since := 45 if (chap_no == 4 or chap_no == 13) else 15
		Uw2StoryProgress.write_story_value(hero_prog, "salvador.tributeDate", maxi(1, today - days_since))
		if chap_no == 6:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionResolved", 0)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionBranch", 0)
		elif chap_no == 7 or chap_no == 8:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionResolved", 0)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionBranch", 1)
		elif chap_no == 9:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionResolved", 1)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionBranch", 1)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.ottomanFleetResolved", 1)
		elif chap_no == 10:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionResolved", 1)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionBranch", 1)
		elif chap_no == 11:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.gunpowderObtained", 0)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.gunpowderMissionResolved", 0)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.missionDeadline", today + 180)
		elif chap_no == 12:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.gunpowderObtained", 1)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.gunpowderMissionResolved", 0)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.missionDeadline", today + 120)
		elif chap_no >= 13:
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.gunpowderObtained", 1)
			Uw2StoryProgress.write_story_value(hero_prog, "salvador.gunpowderMissionResolved", 1)
			if chap_no >= 17: Uw2StoryProgress.write_story_value(hero_prog, "salvador.gunpowderClueResolved", 1)
			if chap_no == 17: Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionBranch", 0)
			if chap_no == 18: Uw2StoryProgress.write_story_value(hero_prog, "salvador.rivalMissionBranch", 1)
			if chap_no == 20: Uw2StoryProgress.write_story_value(hero_prog, "salvador.finalDiscoveryResolved", 0)

func _simulate_world(st: Uw2GameState, hero_def: Dictionary, sim_months: int, target_port: int, rng: Uw2Rng) -> void:
	var g := st.globals()
	var prefs := Uw2Prefs.new()
	var ai := Uw2FleetAI.new(st, rng, prefs)
	var mon := Uw2Monthly.new(st, rng, null, ai)
	mon.wind_season = "summerWind" if (int(g.get("month", 0)) >= 3 and int(g.get("month", 0)) < 9) else "winterWind"

	var hf := Uw2WorldHelpers.hero_fleet(st)
	var hf_idx := int(st.hero_person().get("fleet", 0))
	var ff_sea := int(Uw2Flags.FleetFlag["AT_SEA"])
	var ff_port := int(Uw2Flags.FleetFlag["IN_PORT"])
	var ff_arr := int(Uw2Flags.FleetFlag["ARRIVED"])
	var ff_scen := int(Uw2Flags.FleetFlag["SCENARIO"])

	g["port"] = int(hf.get("homePort", 0))
	hf["flags"] = ff_sea | ff_port

	var pirate_cap := int(st.country(6).get("capitalPort", 0))
	for k in range(61, 70):
		var pf := st.fleet(k)
		pf["homePort"] = pirate_cap
		if int(pf.get("mission", 0)) == 0:
			pf["target"] = pirate_cap
		pf["stayDays"] = k % 9
	if hf_idx != 60:
		st.fleet(60)["flags"] = int(st.fleet(60).get("flags", 0)) & ~ff_sea

	Uw2WorldHelpers.fill_missing_fleet_strengths(st)
	mon._power()
	mon._enemies()
	mon._policy()
	mon._targets()

	for _mo in range(sim_months):
		for d in range(30):
			g["day"] = d
			for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
				ai.cur_fleet = k
				ai.daily(k, k + 1)
		mon._season(int(g["month"]))
		mon._economy()
		mon._power()
		mon._enemies()
		mon._policy()
		mon._targets()
		mon._diplomacy()
		mon._reinforce(0)
		mon._reinforce(1)
		mon._reinforce(2)
		mon._launch()
		mon._aid()
		mon._persons()
		mon._rivals()
		mon._upgrade()

		g["month"] = (int(g["month"]) + 1) % 12
		if int(g["month"]) == 0:
			g["year"] = mini(50, int(g["year"]) + 1)
			mon.year_end(false)
		mon.wind_season = "summerWind" if (int(g["month"]) >= 3 and int(g["month"]) < 9) else "winterWind"

	prefs.fix_pirate_chase = false
	g["port"] = null
	hf["flags"] = ff_sea
	hf["stayDays"] = 0
	hf["x"] = 1650
	hf["y"] = 760
	g["seaViewX"] = 1639
	g["seaViewY"] = 749

	var need_fl1 := str(hero_def["campaign"]) == "uw2" and int(hero_def["heroId"]) == 0
	for extra_day in range(45):
		g["day"] = (int(g["day"]) + 1) % 28
		for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
			ai.cur_fleet = k
			ai.daily(k, k + 1)
		var pirates := 0
		var nations := 0
		for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
			if k == hf_idx:
				continue
			var fl := st.fleet(k)
			var flg := int(fl.get("flags", 0))
			if (flg & ff_sea) != 0 and (flg & ff_port) == 0:
				if k >= 61: pirates += 1
				elif k < 60: nations += 1
		var fl1_flg := int(st.fleet(1).get("flags", 0))
		var fl1_ok := (not need_fl1) or ((fl1_flg & ff_sea) != 0 and (fl1_flg & ff_port) == 0)
		if extra_day >= 10 and pirates >= 3 and nations >= 15 and fl1_ok:
			break
		if extra_day >= 18 and pirates < 3:
			for k in range(61, 70):
				var pf := st.fleet(k)
				if (int(pf.get("flags", 0)) & ff_port) != 0 and int(pf.get("stayDays", 0)) > 1:
					pf["stayDays"] = 1
		if need_fl1 and extra_day >= 18 and not fl1_ok and int(st.fleet(1).get("stayDays", 0)) > 1:
			st.fleet(1)["stayDays"] = 1

	var tp := st.port(target_port)
	var tpx := float(tp.get("x", 0))
	var tpy := float(tp.get("y", 0))
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		if k == hf_idx:
			continue
		var fl := st.fleet(k)
		var flg := int(fl.get("flags", 0))
		if (flg & ff_sea) == 0 or (flg & ff_scen) != 0:
			continue
		var dx := _wrap_dx(tpx, float(fl.get("x", 0)))
		var dy := float(fl.get("y", 0)) - tpy
		if (flg & ff_port) == 0 and absf(dx) <= 5.0 and absf(dy) <= 5.0:
			ai.cur_fleet = k
			ai.go_port(0, int(fl.get("homePort", 0)), fl)

	if need_fl1:
		var pf_active := int(Uw2Flags.PersonFace["ACTIVE"])
		var pf_none := int(Uw2Flags.PersonFleet["NONE"])
		for k in [1, 2]:
			var flk := st.fleet(k)
			var adm: Variant = flk.get("admiral", null)
			var need_adm := adm == null
			if not need_adm:
				var ap := st.person(int(adm))
				var pt := Uw2WorldHelpers.person_portrait(ap)
				need_adm = str(pt.get("kind", "")) == "composed"
			if need_adm:
				for pid in range(6, 60):
					var pv := st.person(pid)
					var pt := Uw2WorldHelpers.person_portrait(pv)
					if (int(pv.get("face", 0)) & pf_active) != 0 and str(pt.get("kind", "")) != "composed" and int(pv.get("fleet", pf_none)) == pf_none:
						pv["fleet"] = k
						pv["stayPort"] = null
						pv["role"] = 1
						flk["admiral"] = pid
						flk["flags"] = int(flk.get("flags", 0)) | ff_sea
						break
			if (int(flk.get("flags", 0)) & ff_port) != 0:
				var dest_port := 1 if k == 1 else 3
				var dp := st.port(dest_port)
				flk["mission"] = 2
				flk["target"] = dest_port
				flk["destX"] = int(dp.get("x", 0))
				flk["destY"] = int(dp.get("y", 0))
				flk["flags"] = (int(flk.get("flags", 0)) & ~(ff_port | ff_arr)) | ff_sea
		var fl61 := st.fleet(61)
		if (int(fl61.get("flags", 0)) & ff_port) != 0:
			fl61["flags"] = (int(fl61.get("flags", 0)) & ~(ff_port | ff_arr)) | ff_sea

	if hf_idx != 60:
		st.fleet(60)["flags"] = int(st.fleet(60).get("flags", 0)) & ~ff_sea
	for k in range(Uw2WorldHelpers.TOTAL_FLEETS):
		var fl := st.fleet(k)
		if (int(fl.get("flags", 0)) & ff_sea) != 0:
			Uw2WorldHelpers.update_fleet_strength(fl)

func _build_all() -> bool:
	_load_map_nodes()
	DirAccess.make_dir_recursive_absolute(OUT_DIR)

	var existing_saved_at := {}
	var dir := DirAccess.open(OUT_DIR)
	if dir != null:
		dir.list_dir_begin()
		var fname := dir.get_next()
		while not fname.is_empty():
			if fname.ends_with(".json") and fname != "index.json":
				var parsed: Variant = Uw2Assets.load_json(OUT_DIR + "/" + fname)
				if parsed is Dictionary:
					var summ: Variant = (parsed as Dictionary).get("summary", {})
					if summ is Dictionary and not str((summ as Dictionary).get("savedAt", "")).is_empty():
						existing_saved_at[fname] = str((summ as Dictionary)["savedAt"])
			fname = dir.get_next()
		dir.list_dir_end()

	var raw_uw2: Variant = Uw2Assets.load_json("res://assets/data/world.json")
	if not (raw_uw2 is Dictionary):
		push_error("Failed to load res://assets/data/world.json")
		return false
	var uw2_seed := Uw2WorldSeed.expand_initial_world(raw_uw2)
	var raw_miranda: Variant = Uw2Assets.load_json("res://assets/gaiden/data/world_miranda.json")
	var raw_salvador: Variant = Uw2Assets.load_json("res://assets/gaiden/data/world_salvador.json")
	if not (raw_miranda is Dictionary and raw_salvador is Dictionary):
		push_error("Failed to load gaiden world JSON assets")
		return false
	var gaiden_miranda := Uw2WorldSeed.expand_gaiden_world(uw2_seed, raw_miranda)
	var gaiden_salvador := Uw2WorldSeed.expand_gaiden_start(gaiden_miranda, raw_salvador)

	var ga := Uw2GaidenAssets.new()
	var generated_files := {"index.json": true}
	var index_entries: Array = []

	for hero_def in _hero_defs():
		var is_gaiden := str(hero_def["campaign"]) == "gaiden"
		var seed_world: Dictionary = uw2_seed
		if is_gaiden:
			seed_world = gaiden_miranda if int(hero_def["heroId"]) == 0 else gaiden_salvador
		var hero_story_logs: Array = await _replay_hero_story_logs(seed_world, hero_def, ga)
		var story_doc: Variant = Uw2Assets.load_json(str(hero_def["storyFile"]))
		if not (story_doc is Dictionary):
			push_error("Failed to load " + str(hero_def["storyFile"]))
			return false
		var chapters: Array = []
		for ch in (story_doc as Dictionary).get("chapters", []):
			if ch is Dictionary:
				chapters.append(ch)
		var max_idx := maxi(1, chapters.size() - 1)

		for idx in range(chapters.size()):
			var chap_obj: Dictionary = chapters[idx]
			var chap_no := int(chap_obj.get("chapter", idx))
			var ratio := float(idx) / float(max_idx)
			var id := "%s_h%d_c%02d" % [str(hero_def["campaign"]), int(hero_def["heroId"]), chap_no]
			var meta: Dictionary = CHAPTER_META.get(id, {})

			var st := Uw2GameState.from_named_world(seed_world.duplicate(true))
			var g := st.globals()
			g["hero"] = int(hero_def["heroId"])
			g["options"] = int(g.get("options", 0)) | int(Uw2Flags.OptionFlag["SCENARIO"])

			var rng := Uw2Rng.new((2000 if is_gaiden else 100) + int(hero_def["heroId"]) * 97 + chap_no * 13)
			Uw2NewGame.init_new_game(st, rng, _map_nodes)

			g["heroChap"] = chap_no
			g["heroSec"] = int(meta["sec"]) if meta.has("sec") else 0

			var hp := st.hero_person()
			var hi := st.get_hero_data()
			var fl := Uw2WorldHelpers.hero_fleet(st)
			var home_port := int(fl.get("homePort", 0))
			var target_port := int(meta["port"]) if meta.has("port") else (home_port if chap_no == 0 else _resolve_chapter_port(chap_obj, home_port))

			var ship_count := 0
			var ship_name := ""
			var weapon_name := ""
			var armor_name := ""
			var crew_names: Array[String] = []

			if chap_no == 0:
				var port_rec := st.port(target_port)
				g["port"] = target_port
				g["lastPort"] = null
				port_rec["region"] = int(port_rec.get("region", 0)) | int(Uw2Flags.PortRegion["DISCOVERED"]) | int(Uw2Flags.PortRegion["VISITED"])
				fl["x"] = int(port_rec.get("x", 0))
				fl["y"] = int(port_rec.get("y", 0))
				Uw2NewGame.map_view(st)
				Uw2WorldHelpers.fill_missing_fleet_strengths(st)
			else:
				var plan := _resolve_chapter_plan(hero_def, chap_no, ratio)
				_grow_person_like_real_play(hp, int(plan["navLevel"]), int(plan["battleLevel"]), rng)

				var skills_order: Array = hero_def["skillsOrder"]
				var skill_count := mini(skills_order.size(), 1 + int(floor(ratio * 4.5)))
				for s in range(skill_count):
					hp["skills"] = int(hp.get("skills", 0)) | int(skills_order[s])

				hi["rank"] = int(plan["rank"])
				var primary := int(plan["primaryFame"])
				var sec_a := mini(48000, int(round(float(primary) * 0.42)))
				var sec_b := mini(48000, int(round(float(primary) * 0.28)))
				if str(hero_def["archetype"]) == "combat":
					hi["pirateFame"] = maxi(int(hi.get("pirateFame", 0)), primary)
					hi["adventureFame"] = maxi(int(hi.get("adventureFame", 0)), sec_a)
					hi["tradeFame"] = maxi(int(hi.get("tradeFame", 0)), sec_b)
				elif str(hero_def["archetype"]) == "merchant":
					hi["tradeFame"] = maxi(int(hi.get("tradeFame", 0)), primary)
					hi["adventureFame"] = maxi(int(hi.get("adventureFame", 0)), sec_a)
					hi["pirateFame"] = maxi(int(hi.get("pirateFame", 0)), sec_b)
				else:
					hi["adventureFame"] = maxi(int(hi.get("adventureFame", 0)), primary)
					hi["tradeFame"] = maxi(int(hi.get("tradeFame", 0)), sec_a)
					hi["pirateFame"] = maxi(int(hi.get("pirateFame", 0)), sec_b)
				if is_gaiden and int(hero_def["heroId"]) == 0 and chap_no == 6:
					hi["adventureFame"] = primary

				var standings: Array = hi.get("countryStanding", [])
				for n in range(mini(7, standings.size())):
					if n == int(hero_def["ownNation"]):
						standings[n] = mini(200, int(round(125.0 + ratio * 75.0)))
					elif n == 6:
						standings[n] = mini(200, int(round(145.0 + ratio * 55.0))) if int(hero_def["ownNation"]) == 6 else maxi(40, int(round(95.0 - ratio * 45.0)))
					else:
						standings[n] = mini(160, int(round(100.0 + ratio * 25.0)))
				if not is_gaiden and int(hero_def["heroId"]) == 1:
					standings[1] = 0
					standings[0] = mini(170, int(round(115.0 + ratio * 45.0)))
				elif not is_gaiden and int(hero_def["heroId"]) == 2:
					standings[1] = 20
				elif is_gaiden and int(hero_def["heroId"]) == 1:
					for n in range(mini(6, standings.size())):
						standings[n] = maxi(35, int(round(80.0 - ratio * 35.0)))

				# 剧情同伴入队 + 差异化招募酒馆航海士
				var used_crew := {int(hero_def["heroId"]): true}
				var story_crew := _resolve_story_crew(str(hero_def["campaign"]), int(hero_def["heroId"]), chap_no)
				var crew_nav_lv := maxi(2, int(round(float(hp["navLevel"]) * 0.8)))
				var crew_bat_lv := maxi(2, int(round(float(hp["battleLevel"]) * 0.8)))
				var filled_roles := {}
				for sc in story_crew:
					var pid := int(sc["personId"])
					var role := int(sc["role"])
					var status := Uw2StoryCrew.request_story_crew(st, pid)
					if status == "joined":
						used_crew[pid] = true
						filled_roles[role] = true
						var p := st.person(pid)
						p["role"] = role
						p["loyalty"] = 95
						p["face"] = int(p.get("face", 0)) & ~int(Uw2Flags.PersonFace["UNPAID"])
						_grow_person_like_real_play(p, crew_nav_lv, crew_bat_lv, rng)
						var gn := str(p.get("givenName", ""))
						var fn := str(p.get("familyName", ""))
						var full_n := (gn + "·" + fn) if (not gn.is_empty() and not fn.is_empty()) else (gn + fn)
						if not full_n.is_empty():
							crew_names.append(full_n)

				var ship_types := _pick_ship_types(hero_def, chap_no, int(plan["shipCount"]), ratio)
				var is_combat := str(hero_def["archetype"]) == "combat"
				var exact_ch1 := (not is_gaiden) and int(hero_def["heroId"]) == 0 and chap_no == 1
				var class_counts := {}
				for slot in range(ship_types.size()):
					var cap_id := int(hero_def["heroId"])
					if slot > 0:
						var hired: Variant = _hire_tavern_officer(st, hero_def, 2, crew_nav_lv, crew_bat_lv, rng, used_crew)
						if hired == null:
							break
						cap_id = int(hired)
					var st_id := int(ship_types[slot])
					var cannon := _resolve_cannon_type(hero_def, chap_no, ratio, slot == 0)
					var fig := _resolve_figurehead(ratio, slot == 0, rng)
					var disp_name := str(hero_def["flagshipName"])
					if slot > 0:
						var base_name := str(st.ship(st_id + 0x28).get("name", ""))
						var cnt := int(class_counts.get(st_id, 0)) + 1
						class_counts[st_id] = cnt
						if cnt == 1:
							disp_name = base_name
						else:
							disp_name = base_name + (HULL_SUFFIX[cnt - 1] if cnt - 1 < HULL_SUFFIX.size() else str(cnt))
					var s_name := _assign_ship_to_slot(st, fl, slot, st_id, disp_name, cap_id, cannon, fig, is_combat, exact_ch1, rng)
					if slot == 0:
						ship_name = s_name
					ship_count += 1
				hp["role"] = 1

				if ship_count >= 3:
					for extra_role in [5, 4, 6]:
						if filled_roles.has(extra_role):
							continue
						var hired: Variant = _hire_tavern_officer(st, hero_def, extra_role, maxi(3, crew_nav_lv - 2), maxi(2, crew_bat_lv - 2), rng, used_crew)
						if hired != null:
							filled_roles[extra_role] = true
				Uw2WorldHelpers.update_fleet_strength(fl)

				if int(plan["ottomanAlliedPorts"]) > 0:
					_ensure_ottoman_allied_ports(st, int(plan["ottomanAlliedPorts"]), true)

				_simulate_world(st, hero_def, int(plan["simMonths"]), target_port, rng)

				if int(plan["ottomanAlliedPorts"]) > 0:
					_ensure_ottoman_allied_ports(st, int(plan["ottomanAlliedPorts"]), false)

				var port_rec := st.port(target_port)
				g["port"] = target_port
				g["lastPort"] = null
				g["time"] = 24
				port_rec["region"] = int(port_rec.get("region", 0)) | int(Uw2Flags.PortRegion["DISCOVERED"]) | int(Uw2Flags.PortRegion["VISITED"])
				fl["x"] = int(port_rec.get("x", 0))
				fl["y"] = int(port_rec.get("y", 0))
				fl["flags"] = int(Uw2Flags.FleetFlag["AT_SEA"])
				fl["stayDays"] = 0
				Uw2NewGame.map_view(st)

				Uw2WorldHelpers.set_hero_money(st, maxi(int(g.get("money", 0)), int(plan["money"])))
				Uw2WorldHelpers.set_bank_total(st, int(plan["bank"]))

				var gear := _equip_stage_gear(st, hero_def, chap_no, ratio)
				weapon_name = str(gear["weaponName"])
				armor_name = str(gear["armorName"])

				_apply_geography_discoveries_and_logs(st, hero_def, chap_no, ratio, target_port, home_port, int(plan["simMonths"]), rng)
				_apply_story_prerequisites(st, hero_def, chap_no)

				for i in range(Uw2Flags.PARTY_SLOTS):
					var pid_v: Variant = st.party_crew(i)
					if pid_v != null:
						var pv := st.person(int(pid_v))
						pv["face"] = int(pv.get("face", 0)) & ~int(Uw2Flags.PersonFace["UNPAID"])
						if int(pv.get("loyalty", 0)) < 85:
							pv["loyalty"] = 90
				Uw2WorldHelpers.update_fleet_strength(fl)

			var preset_sec := int(meta["sec"]) if meta.has("sec") else 0
			var prior_logs: Array = []
			for lv in hero_story_logs:
				var ev: Dictionary = lv
				var ev_ch := int(ev.get("chap", 0))
				var ev_sec := int(ev.get("_sec", 0))
				if ev_ch <= chap_no or (ev_ch == chap_no + 1 and ev_sec < preset_sec):
					var clean_ev := ev.duplicate(true)
					clean_ev.erase("_sec")
					prior_logs.append(clean_ev)
			if not prior_logs.is_empty():
				st.runtime()["storyLogs"] = prior_logs

			var snap := st.capture_named_state()
			var save_state := Uw2SaveFormat.save_state_from_named_world(snap)
			var file := id + ".json"
			var prev_ts := str(existing_saved_at.get(file, ""))
			var slot_obj := {
				"format": Uw2SaveFormat.SAVE_FORMAT,
				"version": Uw2SaveFormat.SAVE_VERSION,
				"slotIndex": 0,
				"summary": Uw2SaveFormat.build_summary(save_state, prev_ts),
				"state": save_state,
			}

			generated_files[file] = true
			var out_path := OUT_DIR + "/" + file
			var next_raw := JSON.stringify(slot_obj)
			var prev_raw := FileAccess.get_file_as_string(out_path) if FileAccess.file_exists(out_path) else ""
			if prev_raw != next_raw:
				var wf := FileAccess.open(out_path, FileAccess.WRITE)
				if wf == null:
					push_error("Failed to write " + out_path)
					return false
				wf.store_string(next_raw)

			var summ: Dictionary = slot_obj["summary"]
			index_entries.append({
				"id": id,
				"campaign": str(hero_def["campaign"]),
				"heroId": int(hero_def["heroId"]),
				"heroName": str(hero_def["name"]),
				"chapterNo": chap_no,
				"chapterLabel": "第 %d 章" % (chap_no + 1),
				"chapterTitle": str(meta.get("title", "第 %d 章" % (chap_no + 1))),
				"desc": str(meta.get("desc", "%s 第 %d 章剧情节点" % [str(hero_def["name"]), chap_no + 1])),
				"file": file,
				"dateStr": str(summ["dateStr"]),
				"year": int(summ["year"]),
				"month": int(summ["month"]),
				"day": int(summ["day"]),
				"portId": summ["portId"],
				"portName": str(summ["portName"]),
				"money": int(summ["money"]),
				"shipCount": ship_count,
				"shipName": ship_name,
				"weaponName": weapon_name,
				"armorName": armor_name,
				"crewNames": crew_names,
				"navLevel": int(hp["navLevel"]),
				"battleLevel": int(hp["battleLevel"]),
			})

	var idx_path := OUT_DIR + "/index.json"
	var next_idx := JSON.stringify({"format": "uw2-presets-v1", "presets": index_entries}, "  ") + "\n"
	var prev_idx := FileAccess.get_file_as_string(idx_path) if FileAccess.file_exists(idx_path) else ""
	if prev_idx != next_idx:
		var iwf := FileAccess.open(idx_path, FileAccess.WRITE)
		if iwf == null:
			push_error("Failed to write " + idx_path)
			return false
		iwf.store_string(next_idx)

	if dir != null:
		dir.list_dir_begin()
		var fname := dir.get_next()
		while not fname.is_empty():
			if fname.ends_with(".json") and not generated_files.has(fname):
				dir.remove(fname)
			fname = dir.get_next()
		dir.list_dir_end()

	print("[build_presets] Generated %d validated presets in %s" % [index_entries.size(), OUT_DIR])
	return true
