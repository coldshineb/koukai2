class_name Uw2SpeakerNames
extends RefCounted
## Speaker label resolution & script prefix stripping

const BUILDING_LABELS := [
	"交易所", "酒馆", "造船厂", "码头", "旅馆", "王宫",
	"事务所", "住宅", "银行", "道具店", "教会", "占卜师",
]

const INCOGNITO_ALIASES := [
	"搭船者", "英武的骑士", "印象坏的男子", "凶残的男人",
	"面貌凶恶的男人", "相貌凶恶的男人", "敌船长",
]

const UW2_STORY_FACE_NAMES := {
	18: "莱昂·法雷尔公爵", 19: "法雷尔公爵夫人", 21: "阿尔伯特皇太子", 22: "法布利斯·法雷尔",
	23: "马丁内斯侯爵", 25: "艾泽格司令", 59: "刺客", 93: "夏洛克行长",
	94: "塔法利一世", 95: "麦克白", 96: "佩罗", 97: "卡蕾珞娃", 98: "路琪亚", 99: "蒂迪亚",
}

const GAIDEN_FACE_NAMES := {
	0: "约翰·法雷尔", 1: "卡特琳娜·艾兰茨", 2: "奥托·斯宾诺拉", 3: "恩斯特·洛佩斯",
	4: "皮耶德·康迪", 5: "阿兰·维斯特", 7: "摩力斯伯爵", 8: "拉纳·杰姆",
	10: "摩尔迪斯教授", 15: "梅尔卡特", 16: "朱亚诺教授", 17: "沃尔夫博士",
	18: "莱昂·法雷尔公爵", 26: "埃德蒙多·基尔伯特男爵", 36: "马休·路易", 37: "佩特斯总督",
	54: "张·郎姆", 55: "尼克·斯蒂芬", 58: "雅各布·威尔维克", 88: "希尔顿·雷斯",
	89: "艾登·雷斯", 90: "穆罕默德·夏洛克", 91: "沃尔格·阿里", 97: "卡蕾洛娃",
	102: "玛琪露塔·罗西", 106: "安娜", 130: "米兰达·贝尔蒂", 131: "萨尔瓦多·雷斯",
	132: "托尼·罗西", 133: "霍莱斯·迪斯塔尔蒂", 134: "里奥诺·阿班吉拉", 135: "基尔·德·洛加",
	136: "约克·德·席尔瓦", 137: "吕蓓卡·卡特兰德", 138: "加斯帕尔·比利", 139: "潮见风吉",
	140: "刘魁星", 141: "长谷平藏", 142: "罗德里格斯·比戈尔", 143: "冈萨雷斯·比戈尔",
	144: "托莱伯尔·埃斯蒂普拉", 145: "托哥·格利马尼", 146: "奥斯瓦尔多·雷明顿", 147: "格斯·德卡德",
	150: "卡秋帕", 151: "卡秋帕的哥哥", 152: "弗里奥·贝尔蒂", 153: "贝尔蒂夫人",
	154: "艾丝米拉达", 155: "何塞", 156: "刘魁星之母",
}

static func get_building_label(building_kind: int, is_colony_church: bool = false) -> String:
	if building_kind < 0 or building_kind >= BUILDING_LABELS.size():
		return ""
	if building_kind == 10 and is_colony_church:
		return "清真寺"
	return BUILDING_LABELS[building_kind]

static func get_port_building_label(building_kind: int, is_gaiden: bool, port_id: int, is_colony_church: bool = false) -> String:
	if building_kind == 7 and is_gaiden:
		if port_id == 4:
			return "海盗总部"
		if port_id == 8:
			return "贝尔蒂家"
	return get_building_label(building_kind, is_colony_church)

static func normalize_speaker_label(name: String) -> String:
	var rx := RegEx.new()
	rx.compile("\\s+")
	return rx.sub(name.replace("•", "·").replace("・", "·"), " ", true).strip_edges()

static func extract_leading_speaker_tag(raw: String) -> Dictionary:
	var s := raw.trim_prefix("\uFEFF")
	var rx := RegEx.new()
	rx.compile("^\\s*(?:〔([^〕\\r\\n]{1,32})〕|§([^§\\r\\n]{1,32})§)(?:[ \\t\\r]*\\n|[ \\t" + String.chr(0x3000) + "]+)?([\\s\\S]*)$")
	var m := rx.search(s)
	if m == null:
		return { "speaker": "", "body": s }
	var tag := m.get_string(1) if not m.get_string(1).is_empty() else m.get_string(2)
	var body := m.get_string(3)
	if body.begins_with("\r\n"):
		body = body.substr(2)
	elif body.begins_with("\n"):
		body = body.substr(1)
	return { "speaker": normalize_speaker_label(tag), "body": body }

static func _format_person_name(person: Dictionary) -> String:
	if person.is_empty():
		return ""
	var given := Uw2TextUtil.clean_text(str(person.get("givenName", "")))
	var family := Uw2TextUtil.clean_text(str(person.get("familyName", "")))
	var parts: Array[String] = []
	if not given.is_empty():
		parts.append(given)
	if not family.is_empty():
		parts.append(family)
	return normalize_speaker_label("·".join(parts))

static func resolve_face_speaker_name(st: Uw2GameState, face_id: int) -> String:
	if face_id < 0 or face_id == 0xFF or face_id == 0xFFFF:
		return ""
	var is_gaiden := st != null and st.is_gaiden
	if (face_id & int(Uw2Flags.Portrait["COMPOSED"])) != 0:
		if st != null:
			for i in range(Uw2WorldHelpers.TOTAL_PERSONS):
				var p := st.person(i)
				if int(p.get("portrait", 0)) == face_id:
					var nm := _format_person_name(p)
					if not nm.is_empty():
						return nm
		return ""
	if st != null:
		var hero := st.hero_person()
		var hp := int(hero.get("portrait", 0))
		if (hp & int(Uw2Flags.Portrait["COMPOSED"])) == 0 and (hp & int(Uw2Flags.Portrait["ID_MASK"])) == face_id:
			var hnm := _format_person_name(hero)
			if not hnm.is_empty():
				return hnm
	if is_gaiden and GAIDEN_FACE_NAMES.has(face_id):
		return str(GAIDEN_FACE_NAMES[face_id])
	if not is_gaiden and st != null and st.hero_id() == 0 and (face_id == 18 or face_id == 19):
		var fam := Uw2TextUtil.clean_text(str(st.hero_person().get("familyName", "")))
		if not fam.is_empty():
			return normalize_speaker_label("%s公爵" % fam if face_id == 18 else "%s公爵夫人" % fam)
	if st != null:
		for i in range(Uw2WorldHelpers.TOTAL_PERSONS):
			var p := st.person(i)
			var pp := int(p.get("portrait", 0))
			if (pp & int(Uw2Flags.Portrait["COMPOSED"])) == 0 and (pp & int(Uw2Flags.Portrait["ID_MASK"])) == face_id:
				var nm := _format_person_name(p)
				if not nm.is_empty():
					return nm
		var nobles: Variant = st.tables().get("nobles", [])
		if nobles is Array:
			var n_cnt := 22 if is_gaiden else 20
			for i in range(mini(n_cnt, nobles.size())):
				var nb: Variant = nobles[i]
				if nb is Dictionary and (int(nb.get("portrait", 0)) & int(Uw2Flags.Portrait["ID_MASK"])) == face_id:
					var nm := Uw2TextUtil.clean_text(str(nb.get("name", "")))
					if not nm.is_empty():
						return normalize_speaker_label(nm)
		if face_id >= 97 and face_id < 127:
			var bms: Variant = st.tables().get("barmaids", [])
			var bi := face_id - 97
			if bms is Array and bi < bms.size() and bms[bi] is Dictionary:
				var nm := Uw2TextUtil.clean_text(str(bms[bi].get("name", "")))
				if not nm.is_empty():
					return normalize_speaker_label(nm)
	return str(UW2_STORY_FACE_NAMES.get(face_id, ""))

static func resolve_unified_speaker(
	st: Uw2GameState,
	face_id: int,
	extracted_tag: String = "",
	sticky_speaker: String = "",
	fallback_speaker: String = ""
) -> String:
	var has_face := face_id >= 0 and face_id != 0xFF and face_id != 0xFFFF
	if has_face:
		var canonical := resolve_face_speaker_name(st, face_id)
		if not extracted_tag.is_empty():
			if canonical.is_empty() or (normalize_speaker_label(extracted_tag) in INCOGNITO_ALIASES):
				return extracted_tag
			return canonical
		if not sticky_speaker.is_empty():
			if canonical.is_empty() or (normalize_speaker_label(sticky_speaker) in INCOGNITO_ALIASES):
				return sticky_speaker
			return canonical
		if not canonical.is_empty():
			return canonical
		return fallback_speaker
	if not extracted_tag.is_empty():
		return extracted_tag
	if not sticky_speaker.is_empty():
		return sticky_speaker
	return fallback_speaker
