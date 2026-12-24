class_name Uw2StoryCrew
extends RefCounted
## Story crew enlistment and pending-roster queue

const QUEUE_LENGTH := 8

static func _roster_slot(st: Uw2GameState, person_id: Variant) -> int:
	var crew_ids: Array = st.party()["crewIds"]
	for i in range(Uw2Flags.PARTY_SLOTS):
		if crew_ids[i] == person_id:
			return i
	return -1

static func _enlist_crew(st: Uw2GameState, slot: int, id: int, stay_port: Variant) -> void:
	var person := st.person(id)
	var hero_fleet := int(st.hero_person().get("fleet", 0))
	var old_fleet := int(person.get("fleet", Uw2Flags.PersonFleet["NONE"]))
	if old_fleet < Uw2WorldHelpers.TOTAL_FLEETS and old_fleet != hero_fleet:
		var old := st.fleet(old_fleet)
		if old.get("admiral", null) != null and int(old["admiral"]) == id:
			old["flags"] = int(old.get("flags", 0)) & ~Uw2Flags.FleetFlag["AT_SEA"]
			old["admiral"] = null
	st.party()["crewIds"][slot] = id
	person["face"] = int(person.get("face", 0)) | Uw2Flags.PersonFace["ACTIVE"]
	person["role"] = 6
	person["fleet"] = hero_fleet
	person["stayPort"] = stay_port

static func _read_queue(st: Uw2GameState) -> Array:
	var pending := []
	var hero := st.hero_id()
	for id in st.runtime().get("pendingStoryCrew", []):
		if id != null and int(id) >= 0 and int(id) < 120 and int(id) != hero and not (int(id) in pending):
			pending.append(int(id))
	return pending

static func _write_queue(st: Uw2GameState, pending: Array) -> void:
	var q: Array = st.runtime()["pendingStoryCrew"]
	for i in range(QUEUE_LENGTH):
		q[i] = pending[i] if i < pending.size() else null

static func complete_pending_story_crew(st: Uw2GameState) -> void:
	var pending := _read_queue(st)
	if pending.is_empty():
		return
	var consumed := 0
	var hero_stay: Variant = st.hero_person().get("stayPort", null)
	for id in pending:
		if _roster_slot(st, id) < 0:
			var slot := _roster_slot(st, null)
			if slot < 0:
				break
			_enlist_crew(st, slot, id, hero_stay)
			st.party()["salaryUnits"][slot] = 0
		consumed += 1
	if consumed > 0:
		_write_queue(st, pending.slice(consumed))

static func request_story_crew(st: Uw2GameState, person_id: int) -> String:
	if person_id < 0 or person_id >= 120 or person_id == st.hero_id():
		return "unavailable"
	complete_pending_story_crew(st)
	if _roster_slot(st, person_id) >= 0:
		return "joined"
	var slot := _roster_slot(st, null)
	if slot >= 0:
		_enlist_crew(st, slot, person_id, st.hero_person().get("stayPort", null))
		return "joined"
	var pending := _read_queue(st)
	if person_id in pending:
		return "pending"
	if pending.size() >= QUEUE_LENGTH:
		return "unavailable"
	pending.append(person_id)
	_write_queue(st, pending)
	return "pending"
