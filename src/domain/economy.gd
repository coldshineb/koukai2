class_name Uw2Economy
extends RefCounted
## Pure business formulas for Bank / Market / Haggling / ItemShop / Wharf supplies.

static func encode_bank_balance(balance: int, mode: String = "normal") -> Dictionary:
	@warning_ignore("integer_division")
	var q: int = int(balance / 100)
	if mode == "loan" and balance < 0:
		q -= 1
	elif mode == "repay" and balance != 0:
		q -= 1
	return { "quotient": q, "rem": balance - 100 * q }

static func calc_loan_limit(rank: int, balance: int) -> int:
	return 10000 * rank * rank + balance + 1000

static func calc_deposit_limit(bank_quotient: int, bank_rem: int, cash: int) -> int:
	var max_amt := (10000 - bank_quotient) * 100 - bank_rem
	return cash if max_amt > cash else max_amt

static func can_take_loan(rank: int, bank_quotient: int, bank_rem: int = 0) -> bool:
	var balance := 100 * bank_quotient + bank_rem
	return balance <= 0 and calc_loan_limit(rank, balance) > 0

static func calc_wage_raise(current: int, requested: float, max_val: int, loyalty: int) -> Variant:
	if is_nan(requested) or is_inf(requested):
		return null
	var units := int(floorf(minf(requested, float(max_val)) / 10.0))
	var increase := units * 10 - current
	if increase <= 0:
		return null
	@warning_ignore("integer_division")
	return { "units": units, "loyalty": mini(100, loyalty + int(increase / 5)) }

static func goods_category(goods_id: int, cat_end: Array) -> int:
	for i in range(10):
		if int(cat_end[i]) > goods_id:
			return i
	return 0

static func has_trade_license(port_region: int, inventory: Array) -> bool:
	var n := port_region & 7
	if n >= 6:
		return false
	for item in inventory:
		if item != null and int(item) - n == 35:
			return true
	return false

static func calc_buy_price(price_index: int, base_price: int, licensed: bool) -> int:
	@warning_ignore("integer_division")
	var v: int = int((price_index + 50) * base_price / 100)
	@warning_ignore("integer_division")
	return int((v * (10 if licensed else 12)) / 10)

static func calc_sell_price(price_index: int, base_price: int, is_specialty: bool) -> int:
	var denom := 200 if is_specialty else 100
	@warning_ignore("integer_division")
	return int((price_index + 50) * base_price / denom)

static func calc_haggle_bounds(price: int, bonus: int) -> Dictionary:
	@warning_ignore("integer_division")
	var lo: int = int((price * (19 - bonus)) / 20)
	var mid := price - ((price - lo) >> 1)
	return { "lo": lo, "mid": mid }

static func calc_buy_price_shift(total_cost: int, commerce: int) -> Dictionary:
	@warning_ignore("integer_division")
	var cat_d: int = mini(10, int(total_cost / (commerce + 500)))
	@warning_ignore("integer_division")
	var all_d: int = mini(3, int(total_cost / 1000))
	return { "catDelta": cat_d, "allDelta": all_d }

static func calc_sell_price_shift(total_revenue: int, commerce: int) -> Dictionary:
	@warning_ignore("integer_division")
	var cat_d: int = mini(10, int(total_revenue / (commerce + 500)))
	@warning_ignore("integer_division")
	var all_d: int = mini(3, int(total_revenue / 1000))
	return { "catDelta": cat_d, "allDelta": all_d }

static func clamp_price_index_up(cur: int, delta: int) -> int:
	return mini(100, cur + delta)

static func clamp_price_index_down(cur: int, delta: int) -> int:
	return cur - mini(cur, delta)

static func calc_item_buy_price(price_div_100: int) -> int:
	return 100 * price_div_100

static func calc_item_sell_base_price(price_div_100: int) -> int:
	@warning_ignore("integer_division")
	return int(price_div_100 / 2) * 100

static func calc_item_haggle_sell_price(base_price: int, stat6: int) -> int:
	@warning_ignore("integer_division")
	return base_price + int((base_price * stat6) / 200)

static func get_wharf_supply_price_category(item_kind: int) -> int:
	if item_kind == 1 or item_kind == 3:
		return 2
	if item_kind == 2:
		return 9
	return -1

static func calc_wharf_supply_unit_price(price_index: int, item_kind: int) -> int:
	var base := 20 if item_kind == 1 else (90 if item_kind == 2 else (120 if item_kind == 3 else 0))
	if base == 0:
		return 0
	@warning_ignore("integer_division")
	return int(((price_index + 50) * base) / 100)
