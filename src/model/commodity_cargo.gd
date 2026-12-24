class_name Uw2CommodityCargo
extends RefCounted
## Cargo slot inspection, mutation & auto-load planner

static func inspect_commodity(cargo: Dictionary, code: int) -> Dictionary:
	var goods: Array = cargo.get("cargoGoods", [])
	var amts: Array = cargo.get("cargoAmts", [])
	var matches: Array[int] = []
	var empty := -1
	var quantity := 0
	for i in range(Uw2Flags.CARGO_SLOTS):
		var kind: Variant = goods[i] if i < goods.size() else null
		if kind != null and int(kind) == code:
			matches.append(i)
			quantity += int(amts[i]) if i < amts.size() else 0
		elif kind == null and empty < 0:
			empty = i
	return {"quantity": quantity, "matches": matches, "empty": empty}

static func set_commodity_quantity(cargo: Dictionary, code: int, quantity: int) -> bool:
	if quantity < 0:
		return false
	var info := inspect_commodity(cargo, code)
	var matches: Array[int] = info["matches"]
	var empty: int = int(info["empty"])
	if matches.is_empty() and quantity > 0 and empty >= 0:
		matches.append(empty)
	if quantity > matches.size() * 0xFFFF:
		return false
	var goods: Array = cargo.get("cargoGoods", [])
	var amts: Array = cargo.get("cargoAmts", [])
	var left := quantity
	for i in matches:
		var n := mini(left, 0xFFFF)
		goods[i] = code if n > 0 else null
		amts[i] = n
		left -= n
	return true

static func _attempt_plan(st: Uw2GameState, ships: Array, pool: Dictionary, reserve_rows: bool) -> Dictionary:
	var holds := []
	for s in ships:
		var slot: int = int(s["slot"])
		var free: int = int(s["free"])
		var cs := st.crew_slot(slot)
		var g_src: Array = cs.get("cargoGoods", [])
		var goods := []
		for i in range(Uw2Flags.CARGO_SLOTS):
			goods.append(g_src[i] if i < g_src.size() else null)
		holds.append({"slot": slot, "free": free, "goods": goods})

	var accepts := func(h: Dictionary, code: int) -> bool:
		if int(h["free"]) <= 0:
			return false
		if (code & Uw2Flags.Supply["FLAG"]) != 0:
			return true
		var hg: Array = h["goods"]
		return hg.has(code) or hg.has(null)

	var order := pool.keys()
	if reserve_rows:
		order.sort_custom(func(a: int, b: int) -> bool:
			var fa := a & Uw2Flags.Supply["FLAG"]
			var fb := b & Uw2Flags.Supply["FLAG"]
			if fa != fb:
				return fa < fb
			var spare_a := -int(pool[a])
			var spare_b := -int(pool[b])
			for h in holds:
				if accepts.call(h, a):
					spare_a += int(h["free"])
				if accepts.call(h, b):
					spare_b += int(h["free"])
			return spare_a < spare_b
		)

	var moves := []
	var left := pool.duplicate()
	for code_v in order:
		var code: int = int(code_v)
		var amount: int = int(pool[code])
		var commodity := (code & Uw2Flags.Supply["FLAG"]) == 0
		var candidates := []
		for h in holds:
			if accepts.call(h, code):
				candidates.append(h)
		if reserve_rows and commodity and candidates.size() > 1:
			var pending := []
			for k_v in left.keys():
				var k := int(k_v)
				if k != code and (k & Uw2Flags.Supply["FLAG"]) == 0:
					pending.append(k)
			var options_after := func(h: Dictionary) -> int:
				var hg: Array = h["goods"]
				var empty_cnt := 0
				for gv in hg:
					if gv == null:
						empty_cnt += 1
				if empty_cnt > (0 if hg.has(code) else 1):
					return pending.size()
				var cnt := 0
				for k in pending:
					if hg.has(k):
						cnt += 1
				return cnt
			candidates.sort_custom(func(a: Dictionary, b: Dictionary) -> bool:
				var opt_a := 0
				var opt_b := 0
				for k in pending:
					if accepts.call(a, k):
						opt_a += 1
					if accepts.call(b, k):
						opt_b += 1
				if opt_a != opt_b:
					return opt_a < opt_b
				var fa := 1 if int(a["free"]) >= amount else 0
				var fb := 1 if int(b["free"]) >= amount else 0
				if fa != fb:
					return fa > fb
				var oa: int = int(options_after.call(a))
				var ob: int = int(options_after.call(b))
				if oa != ob:
					return (oa < ob) if int(a["free"]) < amount else (oa > ob)
				return int(a["free"]) > int(b["free"])
			)
		var remaining := amount
		for h in candidates:
			var take := mini(remaining, int(h["free"]))
			if commodity:
				var hg: Array = h["goods"]
				if not hg.has(code):
					var idx := hg.find(null)
					if idx >= 0:
						hg[idx] = code
				else:
					var insp := inspect_commodity(st.crew_slot(int(h["slot"])), code)
					var cur_q := int(insp["quantity"])
					var matches: Array = insp["matches"]
					@warning_ignore("integer_division")
					var need_slots := int((cur_q + take + 0xFFFE) / 0xFFFF)
					for mi in range(need_slots, matches.size()):
						hg[int(matches[mi])] = null
			moves.append({"slot": int(h["slot"]), "code": code, "amount": take})
			h["free"] = int(h["free"]) - take
			remaining -= take
			if remaining <= 0:
				break
		if remaining > 0:
			left[code] = remaining
		else:
			left.erase(code)

	var space := 0
	for h in holds:
		space += int(h["free"])
	return {"moves": moves, "left": left, "space": space}

static func plan_cargo_loading(st: Uw2GameState, ships: Array, items: Array) -> Array:
	var pool := {}
	for it in items:
		var code := int(it.get("code", 0))
		var amt := int(it.get("amt", 0))
		if amt > 0:
			pool[code] = int(pool.get(code, 0)) + amt
	var normal := _attempt_plan(st, ships, pool, false)
	var n_left: Dictionary = normal["left"]
	if n_left.is_empty() or int(normal["space"]) == 0:
		return normal["moves"]
	var retry := _attempt_plan(st, ships, pool, true)
	if int(retry["space"]) >= int(normal["space"]):
		return normal["moves"]
	var r_left: Dictionary = retry["left"]
	for code_v in r_left.keys():
		if int(r_left[code_v]) > int(n_left.get(code_v, 0)):
			return normal["moves"]
	return retry["moves"]
