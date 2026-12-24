class_name Uw2StoryBusiness
extends RefCounted
## Common story work / commission helpers

const WORK_FLAG_NAMES := ["chapter.cargoDelivered", "chapter.completedOnTime", "chapter.completedLate", "chapter.battleTargetMatches"]
const OFFER_KIND_NAMES := ["offerKindA", "offerKindB", "offerKindC"]
const OFFER_SEED_NAMES := ["offerSeedA", "offerSeedB", "offerSeedC"]

static func receive_commission(st: Uw2GameState, amount: int) -> bool:
	var g := st.globals()
	var money := int(g.get("money", 0))
	if amount < 0 or amount > Uw2Flags.MAX_CASH - money:
		return false
	g["money"] = money + amount
	return true

static func choose_debtor(st: Uw2GameState, difficulty: int, rand_fn: Callable) -> int:
	var first := 79
	var count := Uw2Flags.TOTAL_PERSONS - first
	var candidates := []
	var persons: Array = st.tables()["persons"]
	for id in range(first, mini(Uw2Flags.TOTAL_PERSONS, persons.size())):
		var person: Dictionary = persons[id]
		var port_v: Variant = person.get("stayPort", null)
		if (int(person.get("face", 0)) & Uw2Flags.PersonFace["ACTIVE"]) == 0:
			continue
		if int(person.get("fleet", 0)) != Uw2Flags.PersonFleet["NONE"]:
			continue
		if port_v == null:
			continue
		var port := int(port_v)
		if port < 0 or port >= Uw2WorldHelpers.NORMAL_PORTS:
			continue
		if (port >= 42) == (difficulty >= 1):
			candidates.append(id)
	if candidates.is_empty():
		return Uw2Flags.EMPTY_SLOT
	for _i in range(count):
		var cid := first + int(rand_fn.call(count))
		if cid in candidates:
			return cid
	return int(candidates[int(rand_fn.call(candidates.size()))])

static func assess_commission_battle_target(st: Uw2GameState) -> void:
	var progress: Dictionary = st.runtime()["story"]["common"]
	var target_id := int(Uw2StoryProgress.read_story_value(progress, "battleOpponent"))
	var enemy := st.person(target_id)
	@warning_ignore("integer_division")
	var enemy_nation := int(int(enemy.get("fleet", 0)) / 10)
	var target_nation := int(Uw2StoryProgress.read_story_value(progress, "contractSubject"))
	Uw2StoryProgress.write_story_flag(progress, "chapter.battleTargetMatches", enemy_nation == target_nation)

static func get_explore_total(st: Uw2GameState) -> int:
	return int(st.runtime().get("exploration", {}).get("total", 0))

static func get_explore_unrep(st: Uw2GameState) -> int:
	return int(st.runtime().get("exploration", {}).get("unreported", 0))

static func get_hero_progress(st: Uw2GameState, key: String) -> int:
	return int(Uw2StoryProgress.read_story_value(st.runtime()["story"]["hero"], key))

static func get_hero_flag(st: Uw2GameState, key: String) -> bool:
	return Uw2StoryProgress.read_story_flag(st.runtime()["story"]["hero"], key)

static func get_common_progress(st: Uw2GameState, key: String) -> int:
	return int(Uw2StoryProgress.read_story_value(st.runtime()["story"]["common"], key))

static func set_common_progress(st: Uw2GameState, key: String, v: int) -> void:
	Uw2StoryProgress.write_story_value(st.runtime()["story"]["common"], key, v)

static func get_common_flag(st: Uw2GameState, key: String) -> bool:
	return Uw2StoryProgress.read_story_flag(st.runtime()["story"]["common"], key)

static func get_work_state(st: Uw2GameState) -> Dictionary:
	var com: Dictionary = st.runtime().get("story", {}).get("common", {})
	var hero_prog: Dictionary = st.runtime().get("story", {}).get("hero", {})
	var offered := []
	for i in range(3):
		offered.append({
			"kind": int(Uw2StoryProgress.read_story_value(com, OFFER_KIND_NAMES[i])),
			"param": int(Uw2StoryProgress.read_story_value(com, OFFER_SEED_NAMES[i])),
		})
	var subj := int(Uw2StoryProgress.read_story_value(com, "contractSubject"))
	return {
		"curKind": int(Uw2StoryProgress.read_story_value(com, "contractKind")),
		"curParam": int(Uw2StoryProgress.read_story_value(com, "selectedOfferSeed")),
		"rewardScale": int(Uw2StoryProgress.read_story_value(com, "contractQuantity")),
		"targetItem": subj,
		"targetItemWord": subj,
		"targetPerson": int(Uw2StoryProgress.read_story_value(com, "contractDestination")),
		"targetPort": int(Uw2StoryProgress.read_story_value(com, "contractOriginPort")),
		"randRange": int(Uw2StoryProgress.read_story_value(com, "contractDifficulty")),
		"commonEvent": int(Uw2StoryProgress.read_story_value(com, "eventHandled")),
		"heroEvent": int(Uw2StoryProgress.read_story_value(hero_prog, "eventHandled")),
		"commonBattleTarget": int(Uw2StoryProgress.read_story_value(com, "battleOpponent")),
		"heroBattleTarget": int(Uw2StoryProgress.read_story_value(hero_prog, "battleOpponent")),
		"royalChap": int(Uw2StoryProgress.read_story_value(com, "royalRequestKind")),
		"royalRequestPending": Uw2StoryProgress.read_story_flag(com, "chapter.royalRequestPending"),
		"royalAudienceStarted": Uw2StoryProgress.read_story_flag(com, "chapter.royalAudienceStarted"),
		"commissionFameEligible": Uw2StoryProgress.read_story_flag(com, "chapter.commissionFameEligible"),
		"exploreTotal": get_explore_total(st),
		"exploreUnrep": get_explore_unrep(st),
		"offered": offered,
	}

static func set_work_cur_param(st: Uw2GameState, v: int) -> void:
	set_common_progress(st, "selectedOfferSeed", v)

static func set_common_battle_target(st: Uw2GameState, v: int) -> void:
	Uw2StoryProgress.write_story_value(st.runtime()["story"]["common"], "battleOpponent", v)

static func set_hero_battle_target(st: Uw2GameState, v: int) -> void:
	Uw2StoryProgress.write_story_value(st.runtime()["story"]["hero"], "battleOpponent", v)

static func clear_work_flags(st: Uw2GameState) -> void:
	var com: Dictionary = st.runtime().get("story", {}).get("common", {})
	if com.is_empty():
		return
	Uw2StoryProgress.write_story_flag(com, "chapter.cargoDelivered", false)
	Uw2StoryProgress.write_story_flag(com, "chapter.completedOnTime", false)
	Uw2StoryProgress.write_story_flag(com, "chapter.completedLate", false)

static func is_pending_debtor(st: Uw2GameState, pid: int) -> bool:
	var ws := get_work_state(st)
	var g := st.globals()
	return (
		pid >= 79 and pid < Uw2WorldHelpers.TOTAL_PERSONS
		and int(g.get("commonChap", 0)) == Uw2Flags.WorkKind["FIND_PERSON"]
		and int(g.get("commonSec", 0)) == 1
		and int(ws["curKind"]) == Uw2Flags.WorkKind["FIND_PERSON"]
		and int(ws["targetPerson"]) == pid
		and int(ws["targetItemWord"]) == Uw2Flags.EMPTY_SLOT
	)
