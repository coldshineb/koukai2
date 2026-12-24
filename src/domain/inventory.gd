class_name Uw2InventoryRules
extends RefCounted
## Inventory discard and equipment bit integrity

static func discard_inventory_slot(st: Uw2GameState, slot: int) -> void:
	if slot < 0 or slot >= Uw2Flags.INV_SLOTS:
		return
	var inv: Array = st.party()["inventory"]
	var id: Variant = inv[slot]
	if id == null:
		return
	inv[slot] = null
	var item_id := int(id)
	var items: Array = st.tables()["items"]
	if item_id < 0 or item_id >= items.size():
		return
	for i in range(Uw2Flags.INV_SLOTS):
		if inv[i] != null and int(inv[i]) == item_id:
			return
	items[item_id]["kindFlags"] = int(items[item_id].get("kindFlags", 0)) & ~Uw2Flags.ItemFlag["EQUIPPED"]
