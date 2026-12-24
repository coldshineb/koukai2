class_name Uw2DuelScene
extends RefCounted
## Deck Duel business logic.

enum DuelMove { FIRST = 0, SECOND = 1, THIRD = 2 }
enum DuelSide { PLAYER = 0, COMPUTER = 1 }

const GAIDEN_INTRO_DUEL_WIN_THRESHOLD := 100
const ATTACK_LABELS := ["劈刺", "横斩", "力劈"]
const DEFEND_LABELS := ["化解", "力敌", "闪躲"]

var st: Uw2GameState
var rng: Uw2Rng
var audio: Uw2AudioManager

var fighters: Array = [{}, {}]
var initiator: int = DuelSide.PLAYER
var attacking_index: int = 0
var position_idx: int = 0
var health_balance: int = 100
var round_num: int = 1
var phase: String = "enter"
var bg_mode_override: String = ""
var equipment_override: Dictionary = {}
var last_event: Dictionary = {}
var _ev_seq: int = 0
var active: bool = false

func _init(p_state: Uw2GameState, p_rng: Uw2Rng = null, p_audio: Uw2AudioManager = null) -> void:
	st = p_state
	rng = p_rng if p_rng != null else Uw2Rng.new()
	audio = p_audio
	fighters = [_make_fighter(), _make_fighter()]

static func _make_equip() -> Dictionary:
	return {"weapon": Uw2Flags.EMPTY_SLOT, "armor": Uw2Flags.EMPTY_SLOT, "weaponKind": 0, "weaponPower": 0, "armorPower": 0}

static func _make_fighter() -> Dictionary:
	return {"person": {}, "person_id": -1, "equipment": _make_equip(), "previousMove": DuelMove.FIRST, "move": DuelMove.SECOND}

func _rnd(n: int) -> int:
	return rng.random(n) if (rng != null and n > 0) else 0

func side() -> int:
	return (attacking_index + initiator) % 2

func player_fighter() -> Dictionary:
	return fighters[initiator]

func enemy_fighter() -> Dictionary:
	return fighters[1 - initiator]

func configure(first_person: Dictionary, first_id: int, second_person: Dictionary, second_id: int, p_initiator: int, health: int) -> void:
	fighters[0] = _make_fighter()
	fighters[1] = _make_fighter()
	fighters[0]["person"] = first_person
	fighters[0]["person_id"] = first_id
	fighters[1]["person"] = second_person
	fighters[1]["person_id"] = second_id
	initiator = p_initiator
	health_balance = clampi(health, 0, 200)
	round_num = 1
	phase = "enter"
	last_event = {}
	pos()

func choose_move(f: Dictionary, mv: int) -> void:
	f["previousMove"] = int(f.get("move", DuelMove.SECOND))
	f["move"] = mv & 3

func weapon_kind(side_idx: int) -> int:
	var f: Dictionary = player_fighter() if side_idx == 0 else enemy_fighter()
	return int(f.get("equipment", {}).get("weaponKind", 0))

func duel_bg_mode() -> String:
	if bg_mode_override != "":
		return bg_mode_override
	if st.get_global("port", null) != null:
		return "port"
	if st.is_gaiden:
		var opp: Dictionary = fighters[1].get("person", {})
		if (int(opp.get("portrait", 0)) & int(Uw2Flags.Portrait["ID_MASK"])) == 0x87:
			return "cliff"
	return "sea"

func equip() -> void:
	var apply_override := func(dst: Dictionary, spec: Dictionary) -> void:
		if spec.has("weapon") and int(spec["weapon"]) != Uw2Flags.EMPTY_SLOT:
			var wid := int(spec["weapon"])
			var wp: Dictionary = st.get_item(wid)
			dst["weapon"] = wid
			dst["weaponKind"] = int(wp.get("kindFlags", 0)) & int(Uw2Flags.ItemFlag["KIND_MASK"])
			dst["weaponPower"] = int(wp.get("power", 0))
		if spec.has("armor") and int(spec["armor"]) != Uw2Flags.EMPTY_SLOT:
			var aid := int(spec["armor"])
			dst["armor"] = aid
			dst["armorPower"] = int(st.get_item(aid).get("power", 0))

	var pf := player_fighter()
	var peq := _make_equip()
	pf["equipment"] = peq
	if equipment_override.has("player") and equipment_override["player"] is Dictionary:
		apply_override.call(peq, equipment_override["player"])
	else:
		for i in range(Uw2Flags.INV_SLOTS):
			var n: Variant = st.inventory(i)
			if n == null: continue
			var nid := int(n)
			var it: Dictionary = st.get_item(nid)
			var kf := int(it.get("kindFlags", 0))
			if (kf & int(Uw2Flags.ItemFlag["EQUIPPED"])) == 0: continue
			var kind := kf & int(Uw2Flags.ItemFlag["KIND_MASK"])
			if kind < 4:
				peq["weapon"] = nid; peq["weaponKind"] = kind; peq["weaponPower"] = int(it.get("power", 0))
			if kind == 6:
				peq["armor"] = nid; peq["armorPower"] = int(peq["armorPower"]) + int(it.get("power", 0))

	var ef := enemy_fighter()
	var eeq := _make_equip()
	ef["equipment"] = eeq
	var opp: Dictionary = ef.get("person", {})
	if equipment_override.has("enemy") and equipment_override["enemy"] is Dictionary:
		apply_override.call(eeq, equipment_override["enemy"])
	else:
		var a := mini(int(opp.get("battleLevel", 1)), 24)
		var b := mini(int(opp.get("navLevel", 1)), 24)
		var weapons := [15, 7, 13, 12, 14, 11]
		var armors := [17, 18, 19, 19]
		var w_idx := (int(opp.get("navLevel", 0)) % 3 + 3) if a == 24 else (a >> 3)
		var wid := int(weapons[clampi(w_idx, 0, weapons.size() - 1)])
		var wp: Dictionary = st.get_item(wid)
		eeq["weapon"] = wid
		eeq["weaponKind"] = int(wp.get("kindFlags", 0)) & int(Uw2Flags.ItemFlag["KIND_MASK"])
		eeq["weaponPower"] = int(wp.get("power", 0))
		var aid := int(armors[clampi(b >> 3, 0, armors.size() - 1)])
		eeq["armor"] = aid
		eeq["armorPower"] = int(st.get_item(aid).get("power", 0))

func pos() -> void:
	@warning_ignore("integer_division")
	position_idx = int((200 - health_balance) / 20) if (initiator % 2 == 0) else int(floorf(float(health_balance) / 20.0))

func cpu_move() -> int:
	var eq: Dictionary = enemy_fighter().get("equipment", {})
	var kind := int(eq.get("weaponKind", 0))
	var armor := int(eq.get("armorPower", 0))
	var lo := 3; var hi := 6
	match kind:
		1: lo = 6; hi = 7
		2: lo = 2; hi = 7
		3: lo = 2; hi = 3
		_: lo = 3; hi = 6
	var dlo := 2; var dhi := 3
	if armor >= 60:
		dlo = 6; dhi = 7
	elif armor >= 20:
		dlo = 2; dhi = 7
	var r := 1
	var v := _rnd(10)
	if side() != 0:
		if v < lo: r = 0
		if v > hi: r = 2
	else:
		if v < dlo: r = 0
		if v > dhi: r = 2
	choose_move(enemy_fighter(), r)
	return r

func power(p: Dictionary) -> int:
	var stats: Array = p.get("stats", [])
	var a := int(stats[5]) if stats.size() > 5 else 50
	var bl := int(p.get("battleLevel", 1))
	@warning_ignore("integer_division")
	return int((bl * a) / 50) + (a >> 1)

func calc_damage() -> int:
	var k := attacking_index
	var attacker: Dictionary = fighters[k]
	var defender: Dictionary = fighters[1 - k]
	var att: Dictionary = attacker.get("person", {})
	var def_p: Dictionary = defender.get("person", {})
	var a_prev := int(attacker.get("previousMove", 0))
	var d_prev := int(defender.get("previousMove", 0))
	var a_cur := int(attacker.get("move", 0))
	var d_cur := int(defender.get("move", 0))
	var strength := power(att)
	var attack_prev := 4 - a_prev
	var weapon: Dictionary = attacker.get("equipment", {})
	var w_pow := int(weapon.get("weaponPower", 0))
	var w_kind := int(weapon.get("weaponKind", 0))
	var rate := 50 if w_pow >= 1 else 0
	rate += a_cur * 25
	if (w_kind - a_cur) - 1 == 0:
		rate += w_pow
	var t := (w_pow + strength) * attack_prev
	var attack := int(floorf(float((t >> 2) * rate) / 100.0))
	var defend_prev := (4 - d_prev) << 1
	var defend_move := d_cur * 2 + 5
	var armor := int(defender.get("equipment", {}).get("armorPower", 0))
	var half_armor := armor >> 1
	var defense := (2 - d_cur) * 5 + armor + mini(int(def_p.get("battleLevel", 1)), 20)
	var att_bl := int(att.get("battleLevel", 1))
	var bonus := _rnd(att_bl >> 1)
	@warning_ignore("integer_division")
	var q := int(((100 - defense) * attack) / 100)
	var dmg := bonus + mini(q, 50)
	var roll := _rnd(100)
	if (defend_move * defend_prev - half_armor) >= roll:
		dmg = 0
	return maxi(0, dmg)

func record_clash_event(dmg: int) -> void:
	_ev_seq += 1
	last_event = {
		"seq": _ev_seq,
		"kind": "hit" if dmg > 0 else "block",
		"targetSide": 0 if side() == 0 else 1,
		"dmg": dmg,
	}

func apply_damage(dmg: int) -> bool:
	if dmg <= 0:
		return false
	if attacking_index == 0:
		health_balance = mini(health_balance + dmg, 200)
	else:
		health_balance = health_balance - mini(dmg, health_balance)
	pos()
	if health_balance == 0 or health_balance == 200:
		phase = "result"
		_ev_seq += 1
		last_event = {
			"seq": _ev_seq,
			"kind": "ko",
			"targetSide": 0 if side() == 0 else 1,
			"dmg": dmg,
		}
		return true
	return false

func record_draw_event() -> void:
	phase = "result"
	_ev_seq += 1
	last_event = {"seq": _ev_seq, "kind": "draw", "targetSide": 1, "dmg": 0}

func apply_exp(player_challenged: int) -> bool:
	var won := (player_challenged == 0 and health_balance == 0) or (player_challenged != 0 and health_balance == 200)
	var opp: Dictionary = fighters[1 if player_challenged != 0 else 0].get("person", {})
	var opp_bl := int(opp.get("battleLevel", 1))
	var gain := (10 * opp_bl) if won else (3 * opp_bl)
	var hero := st.hero_person()
	var up := level_up(hero, gain)
	var h_stats: Array = hero.get("stats", [])
	var o_stats: Array = opp.get("stats", [])
	var h_sw := int(h_stats[5]) if h_stats.size() > 5 else 50
	var o_sw := int(o_stats[5]) if o_stats.size() > 5 else 50
	if up > 0 or o_sw >= h_sw:
		if h_stats.size() > 5:
			h_stats[5] = mini(int(h_stats[5]) + _rnd(3), 100)
		if h_stats.size() > 4:
			h_stats[4] = mini(int(h_stats[4]) + _rnd(3), 100)
	return won

func level_up(p: Dictionary, gain: int) -> int:
	var n := 0
	p["battleExp"] = int(p.get("battleExp", 0)) + gain
	while true:
		var lv := int(p.get("battleLevel", 1))
		var m := mini(lv, 18)
		var need := m * m * 30
		if need > int(p["battleExp"]):
			break
		if lv >= 100:
			p["battleExp"] = 0
			break
		n += 1
		p["battleExp"] = int(p["battleExp"]) - need
		p["battleLevel"] = lv + 1
	if n > 0:
		var stats: Array = p.get("stats", [])
		for i in range(mini(4, stats.size())):
			stats[i] = int(stats[i]) + mini(_rnd(3), 100 - int(stats[i]))
	return n

static func is_gaiden_intro_duel_win(hp_bal: int) -> bool:
	return hp_bal > GAIDEN_INTRO_DUEL_WIN_THRESHOLD

static func create_gaiden_intro_opponent() -> Dictionary:
	return {
		"givenName": "敌船长",
		"familyName": "",
		"portrait": 151,
		"face": 0,
		"navLevel": 1,
		"battleLevel": 2,
		"stats": [50, 50, 50, 50, 50, 55, 50, 50],
	}
