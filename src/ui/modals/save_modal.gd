class_name Uw2SaveModal
extends RefCounted
## Save/Load/Import/Export modal

static func _ask_yes_no(parent: Control, title: String, msg: String, yes_lbl: String, no_lbl: String, yes_danger: bool, on_yes: Callable) -> void:
	Uw2WorkbenchShell.show_confirm_modal(parent, title, msg, yes_lbl, no_lbl, on_yes, Callable(), 440.0, yes_danger)

static func _make_campaign_badge(is_gd: bool) -> PanelContainer:
	var p := PanelContainer.new()
	p.theme_type_variation = &"CampaignGaidenBadge" if is_gd else &"CampaignUw2Badge"
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	p.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var l := Label.new()
	l.text = "外传" if is_gd else "本篇"
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	l.add_theme_font_override("font", Uw2Theme.build_font(true))
	l.add_theme_font_size_override("font_size", 11)
	l.add_theme_color_override("font_color", Uw2Theme.TEXT_LIGHT if is_gd else Uw2Theme.INFO_LIGHT)
	p.add_child(l)
	return p

static func _normalize_export_path(path: String) -> String:
	if path.begins_with("content://") or path.to_lower().ends_with(".json"):
		return path
	return path + ".json"

static func _display_file_name(path: String, fallback: String) -> String:
	if not path.begins_with("content://"):
		var f := path.get_file()
		return f if not f.is_empty() else fallback
	var decoded := path.uri_decode()
	var after_colon := decoded.get_slice(":", decoded.get_slice_count(":") - 1) if decoded.contains(":") else decoded
	var name_part := after_colon.replace("\\", "/").get_file().strip_edges()
	if name_part.is_empty() or name_part.is_valid_int():
		return fallback
	return name_part

static func _try_write_string(path: String, text: String) -> Error:
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		return FileAccess.get_open_error()
	f.store_string(text)
	f.flush()
	var err := f.get_error()
	f.close()
	return err

static func _write_json_to_path(path: String, default_name: String, json_text: String, on_done: Callable, allow_android_dl_fallback: bool = false) -> void:
	var out_path := _normalize_export_path(path)
	var err := _try_write_string(out_path, json_text)
	if err == OK:
		on_done.call("saved", _display_file_name(out_path, default_name))
		return
	if allow_android_dl_fallback:
		var dl_dir := OS.get_system_dir(OS.SYSTEM_DIR_DOWNLOADS).replace("\\", "/")
		if not dl_dir.is_empty():
			var dl_path := dl_dir.path_join(default_name)
			var dl_err := _try_write_string(dl_path, json_text)
			if dl_err == OK:
				on_done.call("saved", "Download/" + default_name)
				return
			err = dl_err
	on_done.call("error", error_string(err))

static func _export_json_file(parent: Control, default_name: String, json_text: String, on_done: Callable) -> void:
	if Uw2Theme.is_headless():
		DisplayServer.clipboard_set(json_text)
		on_done.call("saved", default_name)
		return
	if OS.has_feature("android"):
		var dl_hint := OS.get_system_dir(OS.SYSTEM_DIR_DOWNLOADS).replace("\\", "/")
		var err := DisplayServer.file_dialog_show(
			"导出 JSON",
			dl_hint,
			default_name,
			false,
			DisplayServer.FILE_DIALOG_MODE_SAVE_FILE,
			PackedStringArray(["*.json ; JSON 存档文件 ; application/json"]),
			func(status: bool, selected_paths: PackedStringArray, _filter_idx: int) -> void:
				if not status or selected_paths.is_empty():
					on_done.call("canceled", "")
					return
				_write_json_to_path(selected_paths[0], default_name, json_text, on_done, true)
		)
		if err != OK:
			if not dl_hint.is_empty() and _try_write_string(dl_hint.path_join(default_name), json_text) == OK:
				on_done.call("saved", "Download/" + default_name)
			else:
				on_done.call("error", error_string(err))
		return
	var fd := FileDialog.new()
	fd.file_mode = FileDialog.FILE_MODE_SAVE_FILE
	fd.access = FileDialog.ACCESS_FILESYSTEM
	fd.use_native_dialog = true
	fd.title = "导出 JSON"
	fd.current_file = default_name
	fd.filters = PackedStringArray(["*.json ; JSON 存档文件 ; application/json"])
	parent.add_child(fd)
	fd.file_selected.connect(func(path: String) -> void:
		_write_json_to_path(path, default_name, json_text, on_done, false)
		fd.queue_free()
	, CONNECT_ONE_SHOT)
	fd.canceled.connect(func() -> void:
		on_done.call("canceled", "")
		fd.queue_free()
	, CONNECT_ONE_SHOT)
	fd.popup_centered(Vector2i(720, 480))

static func _legacy_save_dir() -> String:
	var appdata := OS.get_environment("APPDATA").strip_edges()
	if not appdata.is_empty():
		var d := appdata.path_join("uw2-remake/saves").replace("\\", "/")
		if DirAccess.dir_exists_absolute(d):
			return d
	return OS.get_system_dir(OS.SYSTEM_DIR_DOCUMENTS).replace("\\", "/")

static func _pick_import_json_file(parent: Control, on_loaded: Callable, dialog_title: String = "导入存档", initial_dir: String = "") -> void:
	if Uw2Theme.is_headless():
		on_loaded.call("", DisplayServer.clipboard_get())
		return
	if OS.has_feature("android"):
		var err := DisplayServer.file_dialog_show(
			dialog_title,
			"",
			"",
			false,
			DisplayServer.FILE_DIALOG_MODE_OPEN_FILE,
			PackedStringArray(["*.json ; JSON 存档文件 ; application/json", "*/* ; 所有文件 ; */*"]),
			func(status: bool, selected_paths: PackedStringArray, _filter_idx: int) -> void:
				if not status or selected_paths.is_empty():
					return
				var p := selected_paths[0]
				var txt := FileAccess.get_file_as_string(p)
				on_loaded.call(_display_file_name(p, "import.json"), txt)
		)
		if err != OK:
			on_loaded.call("", "")
		return
	var fd := FileDialog.new()
	fd.file_mode = FileDialog.FILE_MODE_OPEN_FILE
	fd.access = FileDialog.ACCESS_FILESYSTEM
	fd.use_native_dialog = true
	fd.title = dialog_title
	if not initial_dir.is_empty() and DirAccess.dir_exists_absolute(initial_dir):
		fd.current_dir = initial_dir
	fd.filters = PackedStringArray(["*.json ; JSON 存档文件 ; application/json"])
	parent.add_child(fd)
	fd.file_selected.connect(func(path: String) -> void:
		var txt := FileAccess.get_file_as_string(path)
		on_loaded.call(_display_file_name(path, "import.json"), txt)
		fd.queue_free()
	, CONNECT_ONE_SHOT)
	fd.canceled.connect(func() -> void:
		fd.queue_free()
	, CONNECT_ONE_SHOT)
	fd.popup_centered(Vector2i(720, 480))

static func _fmt_saved_at(iso: String) -> String:
	var s := iso.strip_edges()
	if s.length() >= 16 and s[4] == "-" and s[7] == "-" and (s[10] == "T" or s[10] == " "):
		return "%s/%s/%s %s" % [s.substr(0, 4), s.substr(5, 2), s.substr(8, 2), s.substr(11, 5)]
	return s

static func _slot_label(key: Variant) -> String:
	return "自动存档" if (typeof(key) == TYPE_STRING and str(key) == "auto") else ("槽位 %d" % (int(key) + 1))

static func _same_slot_key(a: Variant, b: Variant) -> bool:
	return typeof(a) == typeof(b) and a == b

static func _format_target_ranges(keys: Array) -> String:
	var ranges: PackedStringArray = []
	var i := 0
	while i < keys.size():
		var start: Variant = keys[i]
		if typeof(start) == TYPE_STRING and str(start) == "auto":
			ranges.append("自动存档")
			i += 1
			continue
		var s_i := int(start)
		var e_i := s_i
		while i + 1 < keys.size() and typeof(keys[i + 1]) != TYPE_STRING and int(keys[i + 1]) == e_i + 1:
			e_i += 1
			i += 1
		ranges.append(("槽位 %d" % (s_i + 1)) if e_i == s_i else ("槽位 %d～%d" % [s_i + 1, e_i + 1]))
		i += 1
	return "、".join(ranges)

static func _plan_save_import(chosen: Array, target_mode: String, target_start: int) -> Array:
	var plan: Array = []
	var cursor := maxi(0, target_start)
	for ent_v in chosen:
		var ent: Dictionary = ent_v
		var tkey: Variant = ent["source_key"] if target_mode == "original" else cursor
		if target_mode != "original":
			cursor += 1
		if typeof(tkey) != TYPE_STRING or str(tkey) != "auto":
			tkey = maxi(0, int(tkey))
		plan.append({"orig_idx": int(ent.get("orig_idx", -1)), "source_key": ent["source_key"], "target": tkey, "slot": ent["slot"]})
	return plan

static func _enter_import_from_json(state: Dictionary, raw_json: String, file_name: String, append_idx: int) -> bool:
	var parsed := _parse_import_entries(raw_json)
	if not bool(parsed.get("ok", false)):
		state["notice"] = "未找到有效存档"
		return false
	var entries: Array = parsed["entries"]
	var sel_arr: Array = []
	for _i in range(entries.size()):
		sel_arr.append(true)
	state["pending_import"] = {
		"file_name": file_name,
		"kind": str(parsed.get("kind", "json-single")),
		"entries": entries,
		"selected": sel_arr,
		"target_mode": "original",
		"target_start": maxi(0, append_idx),
	}
	var label_name := file_name if not file_name.is_empty() else ("JSON 存档包" if parsed["kind"] == "json-bundle" else "JSON 存档")
	state["notice"] = "%s（%d 份）" % [label_name, entries.size()]
	return true

static func _pick_list_dialog(parent: Control, title: String, labels: Array, on_pick: Callable) -> void:
	Uw2WorkbenchShell.show_pick_list_modal(parent, title, labels, on_pick, {"pref_size": Vector2(460, 420)})

static func _parse_import_entries(raw_json: String) -> Dictionary:
	var parsed: Variant = JSON.parse_string(raw_json.strip_edges())
	if not (parsed is Dictionary):
		return {"ok": false, "err": "未找到有效存档"}
	var d: Dictionary = parsed
	var entries: Array = []
	var kind := "json-single"
	if d.has("slots") and d["slots"] is Array:
		kind = "json-bundle"
		var b_slots: Array = d["slots"]
		for si in range(b_slots.size()):
			var sv: Variant = b_slots[si]
			if sv is Dictionary and (sv as Dictionary).get("state", null) is Dictionary:
				var sst: Dictionary = (sv as Dictionary)["state"]
				if sst.has("globals"):
					var src_k: Variant = (sv as Dictionary).get("slotIndex", si)
					entries.append({"source_key": src_k, "slot": sv})
		var b_auto: Variant = d.get("autoSave", null)
		if b_auto is Dictionary and (b_auto as Dictionary).get("state", null) is Dictionary:
			var ast: Dictionary = (b_auto as Dictionary)["state"]
			if ast.has("globals"):
				entries.append({"source_key": "auto", "slot": b_auto})
		if entries.is_empty():
			return {"ok": false, "err": "未找到有效存档"}
	else:
		var save_st: Variant = d.get("state", d)
		if not (save_st is Dictionary) or not (save_st as Dictionary).has("globals"):
			return {"ok": false, "err": "未找到有效存档"}
		var wrapped: Dictionary = d if d.has("state") else {"state": save_st, "summary": Uw2SaveFormat.build_summary(save_st)}
		var src_k: Variant = d.get("slotIndex", 0)
		entries.append({"source_key": src_k, "slot": wrapped})
	return {"ok": true, "kind": kind, "entries": entries}

static func _fmt_hero_name(s: Dictionary) -> String:
	var hn := str(s.get("heroName", "")).strip_edges()
	if hn.is_empty():
		return "主角 #%d" % (int(s.get("heroId", 0)) + 1)
	return "·".join(hn.split(" ", false))

static func _fmt_port_name(s: Dictionary) -> String:
	var pn := str(s.get("portName", ""))
	return pn if not pn.is_empty() else "海上"

static func _rebuild_save_toolbar(
	sh: Uw2WorkbenchShell,
	parent: Control,
	save_store: Uw2SaveStore,
	state: Dictionary,
	can_save: bool,
	has_imp: bool,
	used_cnt: int,
	auto_slot: Variant,
	next_empty_slot_index: Callable,
	next_append_index: Callable,
	do_save_confirmed: Callable,
	on_toast: Callable,
	render_fn: Array
) -> void:
	for ch in sh.toolbar_box.get_children():
		sh.toolbar_box.remove_child(ch)
		ch.queue_free()
	sh.set_banner_visible(true)

	if can_save and not has_imp:
		var new_idx: int = next_empty_slot_index.call()
		var new_btn := Button.new()
		new_btn.text = "+ 新建存档 (槽位 %d)" % (new_idx + 1)
		Uw2WorkbenchShell.style_btn(new_btn, true, false)
		new_btn.custom_minimum_size.y = 30.0
		new_btn.pressed.connect(func() -> void: do_save_confirmed.call(new_idx))
		sh.toolbar_box.add_child(new_btn)

	var imp_is_legacy := has_imp and bool((state["pending_import"] as Dictionary).get("is_legacy", false))
	var imp_btn := Button.new()
	imp_btn.text = "导入存档"
	Uw2WorkbenchShell.style_tab_button(imp_btn, has_imp and not imp_is_legacy, false)
	imp_btn.custom_minimum_size.y = 30.0
	imp_btn.pressed.connect(func() -> void:
		_pick_import_json_file(parent, func(fname: String, txt: String) -> void:
			_enter_import_from_json(state, txt, fname, int(next_append_index.call()))
			render_fn[0].call()
		)
	)
	sh.toolbar_box.add_child(imp_btn)

	var exp_all_btn := Button.new()
	exp_all_btn.text = "导出全部"
	exp_all_btn.disabled = (used_cnt == 0 and auto_slot == null)
	Uw2WorkbenchShell.style_tab_button(exp_all_btn, false, false)
	exp_all_btn.custom_minimum_size.y = 30.0
	exp_all_btn.pressed.connect(func() -> void:
		_export_json_file(parent, "uw2-saves-v4.json", save_store.export_bundle_json(), func(status: String, fname: String) -> void:
			if status == "canceled":
				state["notice"] = "已取消导出"
			elif status == "saved":
				state["notice"] = "已导出 %s" % fname
			else:
				state["notice"] = "导出失败：%s" % fname
			on_toast.call(str(state["notice"]))
			render_fn[0].call()
		)
	)
	sh.toolbar_box.add_child(exp_all_btn)

	if not (OS.has_feature("android") or OS.has_feature("ios")):
		var open_dir_btn := Button.new()
		open_dir_btn.text = "打开存档目录"
		Uw2WorkbenchShell.style_tab_button(open_dir_btn, false, false)
		open_dir_btn.custom_minimum_size.y = 30.0
		open_dir_btn.pressed.connect(func() -> void:
			var err := OS.shell_open(Uw2SaveStore.save_dir_path())
			if err != OK:
				state["notice"] = "无法直接打开存档目录，请查看底部路径"
				render_fn[0].call()
		)
		sh.toolbar_box.add_child(open_dir_btn)

		var migrate_btn := Button.new()
		migrate_btn.text = "迁移旧版存档"
		Uw2WorkbenchShell.style_tab_button(migrate_btn, imp_is_legacy, false)
		migrate_btn.custom_minimum_size.y = 30.0
		migrate_btn.pressed.connect(func() -> void:
			_pick_import_json_file(parent, func(fname: String, txt: String) -> void:
				if _enter_import_from_json(state, txt, fname, int(next_append_index.call())):
					(state["pending_import"] as Dictionary)["is_legacy"] = true
				render_fn[0].call()
			, "迁移旧版存档", _legacy_save_dir())
		)
		sh.toolbar_box.add_child(migrate_btn)

static func _render_import_view(
	sh: Uw2WorkbenchShell,
	parent: Control,
	save_store: Uw2SaveStore,
	state: Dictionary,
	next_append_index: Callable,
	on_toast: Callable,
	render_fn: Array
) -> void:
	var imp: Dictionary = state["pending_import"]
	var entries: Array = imp["entries"]
	var selected: Array = imp["selected"]
	var target_mode := str(imp.get("target_mode", "original"))
	var append_i: int = int(next_append_index.call())
	var manual_start: int = append_i if target_mode == "append" else int(imp.get("target_start", append_i))
	var chosen: Array = []
	for ei in range(entries.size()):
		if ei < selected.size() and bool(selected[ei]):
			var e_copy: Dictionary = (entries[ei] as Dictionary).duplicate()
			e_copy["orig_idx"] = ei
			chosen.append(e_copy)
	var plan := _plan_save_import(chosen, target_mode, manual_start)
	var dest_by_idx: Dictionary = {}
	var target_keys: Array = []
	for pl_v in plan:
		var pl: Dictionary = pl_v
		dest_by_idx[int(pl["orig_idx"])] = pl["target"]
		target_keys.append(pl["target"])

	var imp_split := Uw2WorkbenchShell.make_split(0.46)
	var kind_title := "JSON 存档包" if str(imp.get("kind", "")) == "json-bundle" else "JSON 存档"
	var imp_lp := Uw2WorkbenchShell.make_pane(kind_title, 0.95)
	var imp_sc := Uw2WorkbenchShell.make_list_scroll()
	var imp_lst: VBoxContainer = imp_sc["list"]

	for ei in range(entries.size()):
		var ent: Dictionary = entries[ei]
		var slot_d: Dictionary = ent["slot"]
		var s: Dictionary = slot_d.get("summary", {})
		var is_gd := str(s.get("campaign", (slot_d.get("state", {}) as Dictionary).get("campaign", "uw2"))) == "gaiden"
		var is_sel := ei < selected.size() and bool(selected[ei])
		var src_k: Variant = ent["source_key"]
		var cap_i := ei
		var rbtn := Uw2WorkbenchShell.make_row_card(is_sel, func() -> void:
			selected[cap_i] = not bool(selected[cap_i])
			render_fn[0].call()
		)
		var hb := HBoxContainer.new()
		hb.set_anchors_preset(Control.PRESET_FULL_RECT)
		hb.offset_left = 16; hb.offset_right = -10
		hb.alignment = BoxContainer.ALIGNMENT_CENTER
		hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
		hb.add_theme_constant_override("separation", 6)
		var chk := Label.new()
		chk.text = "■" if is_sel else "□"
		chk.mouse_filter = Control.MOUSE_FILTER_IGNORE
		chk.add_theme_font_override("font", Uw2Theme.build_font(true))
		chk.add_theme_font_size_override("font_size", 14)
		chk.add_theme_color_override("font_color", Uw2Theme.SECTION_GOLD if is_sel else Uw2Theme.INK_MUTED)
		hb.add_child(chk)
		hb.add_child(_make_campaign_badge(is_gd))
		var tl := Label.new()
		tl.text = "%s · %s" % [_slot_label(src_k), _fmt_hero_name(s)]
		tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
		tl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		tl.add_theme_font_override("font", Uw2Theme.build_font(true))
		tl.add_theme_font_size_override("font_size", 13)
		tl.add_theme_color_override("font_color", Uw2Theme.ROW_TITLE_SELECTED if is_sel else Uw2Theme.INK_DARK)
		var meta_txt := "%s · %s" % [str(s.get("dateStr", "")), _fmt_port_name(s)]
		if is_sel and dest_by_idx.has(ei) and not _same_slot_key(dest_by_idx[ei], src_k):
			meta_txt += " → %s" % _slot_label(dest_by_idx[ei])
		var ml := Label.new()
		ml.text = meta_txt
		ml.mouse_filter = Control.MOUSE_FILTER_IGNORE
		ml.add_theme_font_size_override("font_size", 12)
		ml.add_theme_color_override("font_color", Uw2Theme.ROW_META_SELECTED if is_sel else Uw2Theme.INK_MUTED)
		hb.add_child(tl); hb.add_child(ml)
		rbtn.add_child(hb)
		imp_lst.add_child(rbtn)
	imp_lp["root"].add_child(imp_sc["scroll"])
	state["list_scroll_ref"] = imp_sc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(imp_sc["scroll"], int(state["list_scroll_v"]))

	var imp_rp := Uw2WorkbenchShell.make_pane("目标槽位", 1.05)
	var bx := VBoxContainer.new()
	bx.add_theme_constant_override("separation", 10)

	var mode_row := HFlowContainer.new()
	mode_row.add_theme_constant_override("h_separation", 8)
	mode_row.add_theme_constant_override("v_separation", 8)
	for mp in [
		["original", "按原槽位恢复"],
		["append", "追加到手动槽（%d 起）" % (append_i + 1)],
		["slot", "指定手动槽"],
	]:
		var mk := str(mp[0])
		var mb := Button.new()
		mb.text = str(mp[1])
		Uw2WorkbenchShell.style_tab_button(mb, target_mode == mk, true)
		mb.pressed.connect(func() -> void:
			imp["target_mode"] = mk
			if mk == "append":
				imp["target_start"] = append_i
			render_fn[0].call()
		)
		mode_row.add_child(mb)
	bx.add_child(mode_row)

	if target_mode == "slot":
		var pick_row := HBoxContainer.new()
		pick_row.add_theme_constant_override("separation", 10)
		pick_row.alignment = BoxContainer.ALIGNMENT_CENTER
		var plbl := Label.new()
		plbl.text = "起始槽位" if plan.size() > 1 else "目标槽位"
		plbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		plbl.add_theme_font_size_override("font_size", 13)
		plbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		var pbtn := Button.new()
		pbtn.text = _slot_label(int(imp.get("target_start", 0)))
		Uw2WorkbenchShell.style_btn(pbtn, false, true)
		pbtn.pressed.connect(func() -> void:
			var n := maxi(save_store.slot_count() + 5, maxi(15, int(imp.get("target_start", 0)) + 2))
			var labels: Array = []
			for si in range(n):
				var ex: Variant = save_store.get_slot(si)
				if ex is Dictionary:
					var es: Dictionary = (ex as Dictionary).get("summary", {})
					labels.append("槽位 %d · %s (%s)" % [si + 1, _fmt_hero_name(es), str(es.get("dateStr", ""))])
				else:
					labels.append("槽位 %d（空）" % (si + 1))
			_pick_list_dialog(parent, "选择手动槽位", labels, func(picked_i: int) -> void:
				imp["target_start"] = picked_i
				render_fn[0].call()
			)
		)
		pick_row.add_child(plbl); pick_row.add_child(pbtn)
		bx.add_child(pick_row)

	var destinations := _format_target_ranges(target_keys)
	bx.add_child(Uw2WorkbenchShell.make_kv_row("导入范围", destinations if not destinations.is_empty() else "—"))

	var arow := HBoxContainer.new()
	arow.add_theme_constant_override("separation", 10)
	var okb := Button.new()
	okb.text = "确认导入 (%d)" % plan.size()
	okb.disabled = plan.is_empty()
	Uw2WorkbenchShell.style_btn(okb, true)
	okb.pressed.connect(func() -> void:
		if plan.is_empty():
			return
		var conflicts: Array = []
		for pl_v in plan:
			var tk: Variant = (pl_v as Dictionary)["target"]
			if typeof(tk) == TYPE_STRING and str(tk) == "auto":
				if save_store.get_slot("auto") != null:
					conflicts.append("auto")
			else:
				if save_store.get_slot(int(tk)) != null:
					conflicts.append(int(tk))
		var commit_import := func() -> void:
			var first_sel: Variant = null
			for pl_v in plan:
				var it: Dictionary = pl_v
				var tk: Variant = it["target"]
				var sd: Dictionary = it["slot"]
				var sst: Dictionary = sd["state"]
				var named := Uw2SaveFormat.named_world_from_save(sst)
				var exl := Uw2SaveFormat.extract_extra_logs(sst)
				if typeof(tk) == TYPE_STRING and str(tk) == "auto":
					save_store.save_auto(named, exl)
				else:
					save_store.save_named(int(tk), named, exl)
				if state["last_deleted"] is Dictionary and _same_slot_key((state["last_deleted"] as Dictionary)["key"], tk):
					state["last_deleted"] = null
				if first_sel == null:
					first_sel = tk
			state["pending_import"] = null
			state["sel"] = first_sel
			state["notice"] = "已导入 %d 份（%s）" % [plan.size(), destinations]
			on_toast.call(str(state["notice"]))
			render_fn[0].call()
		if not conflicts.is_empty():
			_ask_yes_no(
				parent,
				"导入覆盖确认",
				"%s已有进度。确认用所选备份覆盖吗？其他槽位不变。" % _format_target_ranges(conflicts),
				"确认覆盖",
				"取消",
				true,
				commit_import
			)
		else:
			commit_import.call()
	)
	var ccb := Button.new()
	ccb.text = "取消"
	Uw2WorkbenchShell.style_btn(ccb)
	ccb.pressed.connect(func() -> void:
		state["pending_import"] = null
		state["notice"] = ""
		render_fn[0].call()
	)
	arow.add_child(okb); arow.add_child(ccb)
	bx.add_child(arow)
	imp_rp["root"].add_child(bx)
	imp_split.add_child(imp_lp["root"]); imp_split.add_child(imp_rp["root"])
	sh.body_vbox.add_child(imp_split)

static func _render_slot_list_pane(
	save_store: Uw2SaveStore,
	state: Dictionary,
	auto_slot: Variant,
	can_save: bool,
	eff_mode: String,
	exec_load_slot: Callable,
	do_save_confirmed: Callable,
	next_append_index: Callable,
	render_fn: Array
) -> Control:
	var lp := Uw2WorkbenchShell.make_pane("存档列表", 0.95)
	var sc := Uw2WorkbenchShell.make_list_scroll(); var lst: VBoxContainer = sc["list"]

	var add_row := func(key: Variant, title_s: String, meta_s: String, is_empty: bool = false, has_camp: bool = false, is_gd: bool = false, slot_ref: Variant = null, item_lbl: String = "") -> void:
		var is_sel: bool = typeof(state["sel"]) == typeof(key) and state["sel"] == key
		var btn := Uw2WorkbenchShell.make_row_card(is_sel, func() -> void: state["sel"] = key; render_fn[0].call())
		if is_empty: btn.modulate.a = 0.72
		if has_camp:
			var hb := HBoxContainer.new()
			hb.set_anchors_preset(Control.PRESET_FULL_RECT)
			hb.offset_left = 16; hb.offset_right = -10
			hb.alignment = BoxContainer.ALIGNMENT_CENTER
			hb.mouse_filter = Control.MOUSE_FILTER_IGNORE
			hb.add_theme_constant_override("separation", 6)
			hb.add_child(_make_campaign_badge(is_gd))
			var tl := Label.new()
			tl.text = title_s
			tl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			tl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
			tl.mouse_filter = Control.MOUSE_FILTER_IGNORE
			tl.add_theme_font_override("font", Uw2Theme.build_font(true))
			tl.add_theme_font_size_override("font_size", 13)
			tl.add_theme_color_override("font_color", Uw2Theme.ROW_TITLE_SELECTED if is_sel else Uw2Theme.INK_DARK)
			var ml := Label.new()
			ml.text = meta_s
			ml.mouse_filter = Control.MOUSE_FILTER_IGNORE
			ml.add_theme_font_size_override("font_size", 12)
			ml.add_theme_color_override("font_color", Uw2Theme.ROW_META_SELECTED if is_sel else Uw2Theme.INK_MUTED)
			hb.add_child(tl); hb.add_child(ml)
			btn.add_child(hb)
		else:
			Uw2WorkbenchShell.fill_row_card_lr(btn, title_s, meta_s)
		var can_dbl := false
		var on_dbl := Callable()
		if eff_mode == "load" and not is_empty and slot_ref is Dictionary:
			can_dbl = true
			on_dbl = func() -> void: exec_load_slot.call(slot_ref, item_lbl)
		elif eff_mode == "save" and not (typeof(key) == TYPE_STRING and key == "auto"):
			can_dbl = true
			on_dbl = func() -> void:
				var target_i: int = next_append_index.call() if (typeof(key) == TYPE_STRING and key == "new") else int(key)
				do_save_confirmed.call(target_i)
		elif eff_mode == "manage":
			if not is_empty and slot_ref is Dictionary:
				can_dbl = true
				on_dbl = func() -> void: exec_load_slot.call(slot_ref, item_lbl)
			elif can_save:
				can_dbl = true
				on_dbl = func() -> void:
					var target_i: int = next_append_index.call() if (typeof(key) == TYPE_STRING and key == "new") else int(key)
					do_save_confirmed.call(target_i)
		Uw2WorkbenchShell.bind_double_click(
			btn,
			state,
			key,
			on_dbl,
			func() -> bool: return typeof(state["sel"]) == typeof(key) and state["sel"] == key,
			can_dbl
		)
		lst.add_child(btn)

	if auto_slot is Dictionary and eff_mode != "save":
		var s: Dictionary = auto_slot.get("summary", {})
		var is_gd := str(s.get("campaign", (auto_slot.get("state", {}) as Dictionary).get("campaign", "uw2"))) == "gaiden"
		add_row.call("auto", "自动存档  %s" % _fmt_hero_name(s), "%s  %s" % [str(s.get("dateStr", "")), _fmt_port_name(s)], false, true, is_gd, auto_slot, "自动存档")

	var total_n := maxi(save_store.slot_count(), 1 if eff_mode == "save" else 0)
	for i in range(total_n):
		var slot: Variant = save_store.get_slot(i)
		if slot == null and eff_mode == "load": continue
		if slot == null and eff_mode == "manage" and i >= 10: continue
		if slot == null:
			add_row.call(i, "槽位 %d" % (i + 1), "空", true)
		else:
			var sd: Dictionary = slot
			var s: Dictionary = sd.get("summary", {})
			var is_gd := str(s.get("campaign", (sd.get("state", {}) as Dictionary).get("campaign", "uw2"))) == "gaiden"
			add_row.call(i, "槽位 %d  %s" % [i + 1, _fmt_hero_name(s)], "%s  %s" % [str(s.get("dateStr", "")), _fmt_port_name(s)], false, true, is_gd, sd, "槽位 %d" % (i + 1))

	if can_save:
		add_row.call("new", "+ 槽位 %d" % (int(next_append_index.call()) + 1), "新建", false)

	if lst.get_child_count() == 0:
		lst.add_child(Uw2WorkbenchShell.make_empty_box("暂无存档"))
	lp["root"].add_child(sc["scroll"])
	state["list_scroll_ref"] = sc["scroll"]
	Uw2WorkbenchShell.restore_scroll_pos(sc["scroll"], int(state["list_scroll_v"]))
	return lp["root"]

static func _render_slot_detail_pane(
	parent: Control,
	save_store: Uw2SaveStore,
	state: Dictionary,
	auto_slot: Variant,
	can_save: bool,
	eff_mode: String,
	exec_load_slot: Callable,
	do_save_confirmed: Callable,
	next_append_index: Callable,
	on_toast: Callable,
	render_fn: Array
) -> Control:
	var rp := Uw2WorkbenchShell.make_pane("详情", 1.05)
	var bx := VBoxContainer.new()
	bx.add_theme_constant_override("separation", 10)
	var sel_key: Variant = state["sel"]
	var cur_slot: Variant = null
	if typeof(sel_key) == TYPE_STRING and sel_key == "auto":
		cur_slot = auto_slot
	elif typeof(sel_key) == TYPE_INT:
		cur_slot = save_store.get_slot(int(sel_key))

	if typeof(sel_key) == TYPE_STRING and sel_key == "new":
		var idx: int = next_append_index.call()
		var tl := Label.new(); tl.text = "槽位 %d" % (idx + 1); tl.add_theme_font_size_override("font_size", 18)
		bx.add_child(tl)
		var sb := Button.new(); sb.text = "保存"; sb.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(sb, true)
		sb.pressed.connect(func() -> void: do_save_confirmed.call(idx))
		bx.add_child(sb)
	elif cur_slot == null:
		var idx := int(sel_key) if typeof(sel_key) == TYPE_INT else 0
		var tl := Label.new(); tl.text = "槽位 %d" % (idx + 1); tl.add_theme_font_size_override("font_size", 18)
		bx.add_child(tl)
		bx.add_child(Uw2WorkbenchShell.make_empty_box("空槽位"))
		if can_save:
			var sb := Button.new(); sb.text = "保存"; sb.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN; Uw2WorkbenchShell.style_btn(sb, true)
			sb.pressed.connect(func() -> void: do_save_confirmed.call(idx))
			bx.add_child(sb)
	else:
		var slot_d: Dictionary = cur_slot
		var s: Dictionary = slot_d.get("summary", {})
		var is_auto: bool = typeof(sel_key) == TYPE_STRING and sel_key == "auto"
		var item_label := "自动存档" if is_auto else ("槽位 %d" % (int(sel_key) + 1))
		var is_gd := str(s.get("campaign", (slot_d.get("state", {}) as Dictionary).get("campaign", "uw2"))) == "gaiden"
		var tl := Label.new(); tl.text = "%s  %s" % [item_label, _fmt_hero_name(s)]; tl.add_theme_font_size_override("font_size", 18)
		bx.add_child(tl)
		bx.add_child(Uw2WorkbenchShell.make_kv_row("篇章", "外传 · 1525" if is_gd else "本篇 · 1521"))
		bx.add_child(Uw2WorkbenchShell.make_kv_row("日期", str(s.get("dateStr", ""))))
		bx.add_child(Uw2WorkbenchShell.make_kv_row("港口", _fmt_port_name(s)))
		var mon := int(s.get("money", 0))
		@warning_ignore("integer_division")
		var bars := int(mon / 10000)
		bx.add_child(Uw2WorkbenchShell.make_kv_row("资金", "金块 %d · 金币 %s" % [bars, Uw2TextUtil.fmt_num(mon % 10000)], Uw2Theme.SECTION_GOLD))
		var saved_at := _fmt_saved_at(str(s.get("savedAt", "")))
		if not saved_at.is_empty():
			bx.add_child(Uw2WorkbenchShell.make_kv_row("保存", saved_at))

		var arow := HBoxContainer.new(); arow.add_theme_constant_override("separation", 10)
		if eff_mode != "save":
			var lbtn := Button.new(); lbtn.text = "读取"; Uw2WorkbenchShell.style_btn(lbtn, true)
			lbtn.pressed.connect(func() -> void: exec_load_slot.call(slot_d, item_label))
			arow.add_child(lbtn)

		if can_save and typeof(sel_key) == TYPE_INT:
			var idx := int(sel_key)
			var ovb := Button.new(); ovb.text = "覆盖"; Uw2WorkbenchShell.style_btn(ovb, eff_mode == "save")
			ovb.pressed.connect(func() -> void: do_save_confirmed.call(idx))
			arow.add_child(ovb)

		var expb := Button.new(); expb.text = "导出 JSON"; Uw2WorkbenchShell.style_btn(expb)
		expb.pressed.connect(func() -> void:
			var fname := "uw2-auto-save.json" if is_auto else ("uw2-slot-%d.json" % (int(sel_key) + 1))
			_export_json_file(parent, fname, JSON.stringify(slot_d, "\t"), func(status: String, out_name: String) -> void:
				if status == "canceled":
					state["notice"] = "已取消导出"
				elif status == "saved":
					state["notice"] = "已导出 %s" % out_name
				else:
					state["notice"] = "导出失败：%s" % out_name
				on_toast.call(str(state["notice"]))
				render_fn[0].call()
			)
		)
		arow.add_child(expb)

		var delb := Button.new(); delb.text = "删除"; Uw2WorkbenchShell.style_btn(delb, false, false, true)
		delb.pressed.connect(func() -> void:
			_ask_yes_no(parent, "删除确认", "确定删除「%s · %s (%s)」吗？" % [item_label, _fmt_hero_name(s), str(s.get("dateStr", ""))], "确认删除", "取消", true, func() -> void:
				state["last_deleted"] = {"key": sel_key, "slot": slot_d.duplicate(true), "label": item_label}
				save_store.delete_slot(sel_key)
				state["notice"] = "已删除%s" % item_label
				on_toast.call(str(state["notice"]))
				render_fn[0].call()
			)
		)
		arow.add_child(delb)
		bx.add_child(arow)

	rp["root"].add_child(bx)
	return rp["root"]

static func open_save_modal(
	parent: Control,
	save_store: Uw2SaveStore,
	game_state: Uw2GameState,
	on_load_slot: Callable,
	on_toast: Callable,
	on_closed: Callable = Callable(),
	mode: String = ""
) -> void:
	var eff_mode := mode if not mode.is_empty() else ("manage" if game_state != null else "load")
	var can_save := (eff_mode == "save" or eff_mode == "manage") and game_state != null
	var title_txt := "读取进度" if eff_mode == "load" else ("保存进度" if eff_mode == "save" else "存档管理")
	var sh := Uw2WorkbenchShell.new(title_txt, "wide", "", true)
	parent.add_child(sh)
	if on_closed.is_valid():
		sh.closed_modal.connect(on_closed, CONNECT_ONE_SHOT)

	var count_pill := sh.add_header_pill("存档 0")
	sh.toast_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sh.toast_lbl.size_flags_stretch_ratio = 1.0
	sh.toast_lbl.autowrap_mode = TextServer.AUTOWRAP_OFF
	sh.toast_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	sh.toast_lbl.max_lines_visible = 1
	sh.toast_lbl.custom_minimum_size.x = 180
	var undo_btn := Button.new()
	undo_btn.text = "撤回删除"
	undo_btn.visible = false
	undo_btn.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	Uw2WorkbenchShell.style_btn(undo_btn, false, true)
	var frow := sh.toast_lbl.get_parent()
	if frow != null:
		frow.add_child(undo_btn)
		frow.move_child(undo_btn, sh.toast_lbl.get_index() + 1)
	var loc_lbl := Label.new()
	loc_lbl.text = "存档位置：%s" % Uw2SaveStore.save_dir_path()
	loc_lbl.add_theme_font_size_override("font_size", 12)
	loc_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	loc_lbl.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	loc_lbl.autowrap_mode = TextServer.AUTOWRAP_OFF
	loc_lbl.max_lines_visible = 1
	loc_lbl.custom_minimum_size.x = 0
	loc_lbl.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	loc_lbl.size_flags_stretch_ratio = 1.8
	loc_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	sh.footer_right.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	sh.footer_right.size_flags_stretch_ratio = 1.8
	sh.footer_right.alignment = BoxContainer.ALIGNMENT_END
	sh.footer_right.add_child(loc_lbl)

	var next_empty_slot_index := func() -> int:
		var n := save_store.slot_count()
		for i in range(n):
			if save_store.get_slot(i) == null:
				return i
		return n

	var default_sel: Variant = 0
	if eff_mode == "load":
		default_sel = "auto" if save_store.get_slot("auto") != null else 0
		if typeof(default_sel) == TYPE_INT:
			for i in range(save_store.slot_count()):
				if save_store.get_slot(i) != null:
					default_sel = i
					break
	elif can_save:
		var free_i: int = next_empty_slot_index.call()
		default_sel = free_i if free_i < save_store.slot_count() else "new"
	else:
		default_sel = "auto" if save_store.get_slot("auto") != null else 0

	var state := {
		"sel": default_sel,
		"last_deleted": null,
		"pending_import": null,
		"notice": "",
		"list_scroll_ref": null,
		"list_scroll_v": 0,
	}

	var next_append_index := func() -> int:
		var last_used := -1
		var n := save_store.slot_count()
		for i in range(n):
			if save_store.get_slot(i) != null:
				last_used = i
		return last_used + 1

	var render_fn := [Callable()]
	sh.bind_cleanup(render_fn)
	sh.set_meta("_save_state", state)
	sh.set_meta("_save_render", render_fn)
	sh.set_meta("_save_next_append", next_append_index)

	undo_btn.pressed.connect(func() -> void:
		if not (state["last_deleted"] is Dictionary):
			return
		var ld: Dictionary = state["last_deleted"]
		save_store.restore_slot_raw(ld["key"], ld["slot"])
		state["sel"] = ld["key"]
		state["last_deleted"] = null
		state["notice"] = "已撤回删除，恢复%s" % str(ld["label"])
		on_toast.call(str(state["notice"]))
		render_fn[0].call()
	)

	var do_save_confirmed := func(idx: int) -> void:
		var exec_save := func() -> void:
			save_store.save_named(idx, Uw2SaveFormat.capture_manual_save(game_state), game_state.extra_trade_logs)
			if state["last_deleted"] is Dictionary and typeof((state["last_deleted"] as Dictionary)["key"]) == TYPE_INT and int((state["last_deleted"] as Dictionary)["key"]) == idx:
				state["last_deleted"] = null
			state["sel"] = idx
			state["notice"] = "已保存到槽位 %d" % (idx + 1)
			on_toast.call(str(state["notice"]))
			if eff_mode == "save":
				sh.close()
			else:
				render_fn[0].call()
		var existing: Variant = save_store.get_slot(idx)
		if existing is Dictionary:
			var es: Dictionary = (existing as Dictionary).get("summary", {})
			_ask_yes_no(
				parent,
				"覆盖确认",
				"确定用当前进度覆盖「槽位 %d · %s (%s)」吗？" % [idx + 1, _fmt_hero_name(es), str(es.get("dateStr", ""))],
				"确认覆盖",
				"取消",
				false,
				exec_save
			)
		else:
			exec_save.call()

	var exec_load_slot := func(slot_d: Dictionary, item_label: String) -> void:
		var do_go := func() -> void:
			sh.close()
			var save_st: Variant = slot_d.get("state", null)
			if save_st is Dictionary:
				var sst_d: Dictionary = save_st
				on_load_slot.call({
					"snapshot": Uw2SaveFormat.named_world_from_save(sst_d),
					"extraTradeLogs": Uw2SaveFormat.extract_extra_logs(sst_d),
				})
		if can_save:
			var ss: Dictionary = slot_d.get("summary", {})
			_ask_yes_no(parent, "读取确认", "确定读取「%s · %s (%s)」吗？当前未保存的进度将会丢失。" % [item_label, _fmt_hero_name(ss), str(ss.get("dateStr", ""))], "确认读取", "取消", false, do_go)
		else:
			do_go.call()

	render_fn[0] = func() -> void:
		if is_instance_valid(state["list_scroll_ref"]):
			state["list_scroll_v"] = (state["list_scroll_ref"] as ScrollContainer).scroll_vertical
		state["list_scroll_ref"] = null
		var used_cnt := 0
		for i in range(save_store.slot_count()):
			if save_store.get_slot(i) != null:
				used_cnt += 1
		var auto_slot: Variant = save_store.get_slot("auto")
		Uw2WorkbenchShell.set_header_pill(count_pill, "存档 %d" % used_cnt)

		var notice_txt := str(state["notice"])
		var notice_ok := notice_txt != "未找到有效存档" and not notice_txt.begins_with("导出失败") and not notice_txt.begins_with("读取失败") and not notice_txt.begins_with("无法直接打开")
		sh.set_toast(notice_txt, notice_ok)
		var has_imp: bool = state["pending_import"] is Dictionary
		var can_undo: bool = (state["last_deleted"] is Dictionary) and not has_imp
		undo_btn.visible = can_undo
		if can_undo:
			undo_btn.text = "撤回删除 (%s)" % str((state["last_deleted"] as Dictionary)["label"])
		sh.footer_bar.visible = true

		_rebuild_save_toolbar(sh, parent, save_store, state, can_save, has_imp, used_cnt, auto_slot, next_empty_slot_index, next_append_index, do_save_confirmed, on_toast, render_fn)
		sh.clear_body()

		if has_imp:
			_render_import_view(sh, parent, save_store, state, next_append_index, on_toast, render_fn)
			return

		var split := Uw2WorkbenchShell.make_split(0.46)
		split.add_child(_render_slot_list_pane(save_store, state, auto_slot, can_save, eff_mode, exec_load_slot, do_save_confirmed, next_append_index, render_fn))
		split.add_child(_render_slot_detail_pane(parent, save_store, state, auto_slot, can_save, eff_mode, exec_load_slot, do_save_confirmed, next_append_index, on_toast, render_fn))
		sh.body_vbox.add_child(split)

	render_fn[0].call()
