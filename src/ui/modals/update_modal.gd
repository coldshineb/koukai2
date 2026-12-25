class_name Uw2UpdateModal
extends RefCounted
## Nightly Update Check & Commit Log Modal.

static func _status_meta(res: Dictionary, loading: bool) -> Dictionary:
	if loading:
		return {"badge": "检查中", "cls": "checking", "title": "正在查询最新 Nightly 版本与提交日志…"}
	if res.is_empty() or not bool(res.get("ok", false)):
		var em := str(res.get("errorMessage", ""))
		return {
			"badge": "检查失败",
			"cls": "error",
			"title": em if not em.is_empty() else "无法获取更新信息，请检查网络连接后重试。",
		}
	var st := str(res.get("status", ""))
	if st == "update-available" and res.get("latest", null) is Dictionary:
		var lat: Dictionary = res["latest"]
		var cnt := (res.get("newCommits", []) as Array).size()
		return {
			"badge": ("有 %d 条新提交" % cnt) if cnt > 0 else "发现新版本",
			"cls": "available",
			"title": "最新 Nightly (%s) 已发布，可下载更新。" % str(lat.get("shortSha", "")),
		}
	if st == "dev-ahead":
		return {
			"badge": "本地构建",
			"cls": "dev",
			"title": "当前为本地开发构建，下方列出远端最新 Nightly 的近期提交。",
		}
	return {"badge": "已是最新", "cls": "latest", "title": "当前已是最新 Nightly 构建。"}

static func _make_badge(text: String, status: String) -> PanelContainer:
	var tone := "gold" if status == "available" else "ok" if status == "latest" else "err" if status == "error" else ""
	return Uw2WorkbenchShell.make_pill(text, tone)

static func _make_ver_card(k_txt: String, v_txt: String, date_key: String, date_value: String) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.theme_type_variation = &"UpdateVerCard"
	var vb := VBoxContainer.new()
	vb.add_child(Uw2WorkbenchShell.make_kv_row(k_txt, v_txt, Uw2Theme.SECTION_GOLD))
	vb.add_child(Uw2WorkbenchShell.make_kv_row(date_key, date_value))
	pc.add_child(vb)
	return pc

static func open(parent: Control, prefs: Uw2Prefs = null, on_closed: Callable = Callable()) -> Uw2WorkbenchShell:
	var sh := Uw2WorkbenchShell.new("Nightly 更新与提交日志", "wide", "", true)
	sh.set_banner_visible(false)
	parent.add_child(sh)
	if on_closed.is_valid():
		sh.closed_modal.connect(on_closed, CONNECT_ONE_SHOT)

	var bi := Uw2Updater.get_build_info()
	sh.add_header_pill("%s · %s" % [str(bi["repo"]), str(bi["releaseTag"])])

	var state := {
		"settled": false,
		"loading": true,
		"res": Uw2Updater.get_cached_result(),
	}
	sh.closed_modal.connect(func() -> void: state["settled"] = true, CONNECT_ONE_SHOT)

	var render_box := [Callable()]
	var check_box := [Callable()]
	sh.bind_cleanup(render_box)
	sh.bind_cleanup(check_box)

	render_box[0] = func() -> void:
		if bool(state["settled"]) or not is_instance_valid(sh):
			return
		sh.clear_body()
		var cur_res: Dictionary = state["res"]
		var loading := bool(state["loading"])
		var info: Dictionary = cur_res["current"] if (cur_res.get("current", null) is Dictionary) else Uw2Updater.get_build_info()
		var meta := _status_meta(cur_res, loading)

		var status_tp := Uw2WorkbenchShell.make_titled_panel("版本状态", _make_badge(str(meta["badge"]), str(meta["cls"])), true, 8)
		var bx: VBoxContainer = status_tp["box"]

		# Head message
		var hmsg := Label.new()
		hmsg.text = str(meta["title"])
		hmsg.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		hmsg.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		hmsg.add_theme_font_override("font", Uw2Theme.build_font(true))
		hmsg.add_theme_font_size_override("font_size", 14)
		hmsg.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		bx.add_child(hmsg)

		# 2-column Version Grid
		var vgrid := GridContainer.new()
		vgrid.columns = 2
		vgrid.add_theme_constant_override("h_separation", 10)
		vgrid.add_theme_constant_override("v_separation", 10)
		vgrid.add_child(_make_ver_card(
			"当前版本",
			Uw2Updater.get_build_badge_label(info),
			"构建时间", Uw2Updater.format_build_timestamp(str(info.get("builtAt", "")))
		))
		if cur_res.get("latest", null) is Dictionary:
			var lat: Dictionary = cur_res["latest"]
			vgrid.add_child(_make_ver_card(
				"最新 Nightly",
				"Nightly · %s" % str(lat.get("shortSha", "")),
				"发布时间", Uw2Updater.format_build_timestamp(str(lat.get("builtAt", "")))
			))
		else:
			vgrid.add_child(_make_ver_card(
				"最新 Nightly",
				"读取中…" if loading else "暂未获取到",
				"发布时间", "-"
			))
		bx.add_child(vgrid)

		# Action Buttons Row
		var left := HBoxContainer.new()
		left.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		var right := HBoxContainer.new()
		left.add_theme_constant_override("separation", 8)
		right.add_theme_constant_override("separation", 8)
		var re_btn := Button.new()
		re_btn.text = "检查中…" if loading else "重新检查"
		re_btn.disabled = loading
		Uw2WorkbenchShell.style_btn(re_btn)
		re_btn.pressed.connect(func() -> void: check_box[0].call(true))
		left.add_child(re_btn)

		var res_ok := bool(cur_res.get("ok", false))
		var is_avail := str(cur_res.get("status", "")) == "update-available"
		var rec_url := str(cur_res.get("recommendedAssetUrl", ""))
		if res_ok and not rec_url.is_empty() and not str(cur_res.get("recommendedAssetLabel", "")).is_empty():
			var dl_btn := Button.new()
			dl_btn.text = "下载新版 (%s)" % str(cur_res["recommendedAssetLabel"])
			Uw2WorkbenchShell.style_btn(dl_btn, is_avail)
			dl_btn.pressed.connect(func() -> void: Uw2Updater.open_external_url(rec_url))
			right.add_child(dl_btn)

		var rel_url := str(cur_res.get("compareUrl", ""))
		if rel_url.is_empty() and cur_res.get("latest", null) is Dictionary:
			rel_url = str((cur_res["latest"] as Dictionary).get("releaseUrl", ""))
		if rel_url.is_empty():
			rel_url = "https://github.com/%s/releases/tag/%s" % [str(info["repo"]), str(info["releaseTag"])]
		var cmp_btn := Button.new()
		cmp_btn.text = "查看 GitHub 对比" if is_avail else "打开发布页"
		Uw2WorkbenchShell.style_btn(cmp_btn)
		cmp_btn.pressed.connect(func() -> void: Uw2Updater.open_external_url(rel_url))
		right.add_child(cmp_btn)
		right.move_child(cmp_btn, 0)

		if res_ok and is_avail and cur_res.get("latest", null) is Dictionary and prefs != null:
			var lat_sha := str((cur_res["latest"] as Dictionary).get("sha", ""))
			if not lat_sha.is_empty() and prefs.ignored_nightly_sha != lat_sha:
				var ign_btn := Button.new()
				ign_btn.text = "忽略此版本"
				Uw2WorkbenchShell.style_btn(ign_btn)
				ign_btn.pressed.connect(func() -> void:
					prefs.ignored_nightly_sha = lat_sha
					prefs.save_prefs()
					Uw2Updater.notify_state_changed()
					render_box[0].call()
				)
				left.add_child(ign_btn)

		Uw2WorkbenchShell.add_action_bar(status_tp, [left, right])
		sh.body_vbox.add_child(status_tp["panel"])

		# Commit Log Titled Panel
		var commits: Array = cur_res.get("allCommits", [])
		var new_cnt := (cur_res.get("newCommits", []) as Array).size()
		var log_right := ("%d 条未更新 · 共 %d 条" % [new_cnt, commits.size()]) if (res_ok and new_cnt > 0) else (("共 %d 条" % commits.size()) if res_ok else "未获取")
		var log_tp := Uw2WorkbenchShell.make_titled_panel("提交日志", log_right, false, 0, true, false)
		var lst: VBoxContainer = log_tp["box"]
		sh.body_vbox.add_child(log_tp["panel"])
		if loading and commits.is_empty():
			var el := Label.new()
			el.text = "正在拉取 Nightly 提交记录…"
			el.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			el.add_theme_font_size_override("font_size", 13)
			el.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			lst.add_child(el)
		elif commits.is_empty():
			lst.add_child(Uw2WorkbenchShell.make_empty_box("暂无提交记录" if res_ok else "获取失败"))
		else:
			var rows := VBoxContainer.new()
			rows.size_flags_horizontal = Control.SIZE_EXPAND_FILL
			rows.add_theme_constant_override("separation", 0)
			lst.add_child(rows)
			for cv in commits:
				var c: Dictionary = cv
				var is_new := bool(c.get("isNew", false))
				var row := PanelContainer.new()
				row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				row.theme_type_variation = &"UpdateCommitCardNew" if is_new else &"UpdateCommitCardEven" if rows.get_child_count() % 2 else &"UpdateCommitCard"
				var rv := HBoxContainer.new()
				rv.add_theme_constant_override("separation", 12)
				var top := HBoxContainer.new()
				top.add_theme_constant_override("separation", 7)
				top.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				top.alignment = BoxContainer.ALIGNMENT_BEGIN
				if is_new:
					top.add_child(Uw2WorkbenchShell.make_pill("NEW", "gold", true))
				var sp := PanelContainer.new()
				sp.custom_minimum_size = Vector2(0, 18)
				sp.size_flags_vertical = Control.SIZE_SHRINK_CENTER
				sp.theme_type_variation = &"UpdateShaBadge"
				var sl := Label.new(); sl.text = str(c.get("short", "—"))
				sl.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
				sl.add_theme_font_override("font", Uw2Theme.build_font(true))
				sl.add_theme_font_size_override("font_size", 12)
				sl.add_theme_color_override("font_color", Uw2Theme.NOTICE_INFO_TITLE)
				sp.add_child(sl)
				top.add_child(sp)
				var sj := Label.new()
				sj.text = str(c.get("subject", "")) if not str(c.get("subject", "")).is_empty() else "(无提交说明)"
				sj.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				sj.size_flags_vertical = Control.SIZE_SHRINK_CENTER
				sj.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
				sj.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
				sj.clip_text = true
				sj.add_theme_font_override("font", Uw2Theme.build_font(true))
				sj.add_theme_font_size_override("font_size", 13)
				sj.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
				top.add_child(sj)
				rv.add_child(top)
				var auth := str(c.get("author", ""))
				var ml := Label.new()
				ml.text = ("%s · " % auth if not auth.is_empty() else "") + Uw2Updater.format_build_timestamp(str(c.get("date", "")))
				ml.add_theme_font_size_override("font_size", 12)
				ml.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
				rv.add_child(ml)
				row.add_child(rv)
				rows.add_child(row)

	check_box[0] = func(force: bool) -> void:
		state["loading"] = true
		render_box[0].call()
		var res := await Uw2Updater.check_nightly_update(sh, force)
		state["res"] = res
		state["loading"] = false
		render_box[0].call()

	check_box[0].call(false)
	return sh
