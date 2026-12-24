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

static func _make_badge(text: String, cls: String) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
	pc.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	var fg := Uw2Theme.INK_DARK
	match cls:
		"available":
			pc.theme_type_variation = &"UpdateBadgeAvailable"
			fg = Uw2Theme.INK_DARK
		"latest":
			pc.theme_type_variation = &"UpdateBadgeLatest"
			fg = Uw2Theme.SUCCESS_DARK
		"error":
			pc.theme_type_variation = &"UpdateBadgeError"
			fg = Uw2Theme.DANGER_DARK
		_:
			pc.theme_type_variation = &"UpdateBadge"
	var l := Label.new()
	l.text = text
	l.add_theme_font_override("font", Uw2Theme.build_font(true))
	l.add_theme_font_size_override("font_size", 12)
	l.add_theme_color_override("font_color", fg)
	pc.add_child(l)
	return pc

static func _make_ver_card(k_txt: String, v_txt: String, sub_txt: String) -> PanelContainer:
	var pc := PanelContainer.new()
	pc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	pc.theme_type_variation = &"UpdateVerCard"
	var vb := VBoxContainer.new()
	vb.add_theme_constant_override("separation", 2)
	var lk := Label.new()
	lk.text = k_txt
	lk.add_theme_font_override("font", Uw2Theme.build_font(true))
	lk.add_theme_font_size_override("font_size", 11)
	lk.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	var lv := Label.new()
	lv.text = v_txt
	lv.add_theme_font_override("font", Uw2Theme.build_font(true))
	lv.add_theme_font_size_override("font_size", 14)
	lv.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
	var ls := Label.new()
	ls.text = sub_txt
	ls.add_theme_font_size_override("font_size", 12)
	ls.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	vb.add_child(lk); vb.add_child(lv); vb.add_child(ls)
	pc.add_child(vb)
	return pc

static func open(parent: Control, prefs: Uw2Prefs = null, on_closed: Callable = Callable()) -> Uw2WorkbenchShell:
	var sh := Uw2WorkbenchShell.new("Nightly 更新与提交日志", "wide", "", true)
	sh.set_banner_visible(false)
	parent.add_child(sh)
	if on_closed.is_valid():
		sh.closed_modal.connect(on_closed, CONNECT_ONE_SHOT)

	var bi := Uw2Updater.get_build_info()
	sh.toast_lbl.text = "仓库 %s · Tag: %s" % [str(bi["repo"]), str(bi["releaseTag"])]
	sh.toast_lbl.add_theme_font_override("font", Uw2Theme.build_font(false))
	sh.toast_lbl.add_theme_font_size_override("font_size", 12)
	sh.toast_lbl.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
	sh.footer_bar.visible = true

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

		var ab := Uw2WorkbenchShell.make_action_box(10)
		var bx: VBoxContainer = ab["box"]

		# Head row
		var head := HBoxContainer.new()
		head.add_theme_constant_override("separation", 10)
		head.alignment = BoxContainer.ALIGNMENT_CENTER
		head.add_child(_make_badge(str(meta["badge"]), str(meta["cls"])))
		var hmsg := Label.new()
		hmsg.text = str(meta["title"])
		hmsg.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		hmsg.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		hmsg.add_theme_font_override("font", Uw2Theme.build_font(true))
		hmsg.add_theme_font_size_override("font_size", 14)
		hmsg.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
		head.add_child(hmsg)
		bx.add_child(head)

		# 2-column Version Grid
		var vgrid := GridContainer.new()
		vgrid.columns = 2
		vgrid.add_theme_constant_override("h_separation", 10)
		vgrid.add_theme_constant_override("v_separation", 10)
		vgrid.add_child(_make_ver_card(
			"当前版本",
			Uw2Updater.get_build_badge_label(info),
			"构建时间：%s" % Uw2Updater.format_build_timestamp(str(info.get("builtAt", "")))
		))
		if cur_res.get("latest", null) is Dictionary:
			var lat: Dictionary = cur_res["latest"]
			vgrid.add_child(_make_ver_card(
				"最新 Nightly",
				"Nightly · %s" % str(lat.get("shortSha", "")),
				"发布时间：%s" % Uw2Updater.format_build_timestamp(str(lat.get("builtAt", "")))
			))
		else:
			vgrid.add_child(_make_ver_card(
				"最新 Nightly",
				"读取中…" if loading else "暂未获取到",
				"点击下方按钮重新拉取清单"
			))
		bx.add_child(vgrid)

		# Action Buttons Row
		var arow := HFlowContainer.new()
		arow.add_theme_constant_override("h_separation", 8)
		arow.add_theme_constant_override("v_separation", 8)

		var re_btn := Button.new()
		re_btn.text = "检查中…" if loading else "重新检查"
		re_btn.disabled = loading
		Uw2WorkbenchShell.style_btn(re_btn)
		re_btn.pressed.connect(func() -> void: check_box[0].call(true))
		arow.add_child(re_btn)

		var res_ok := bool(cur_res.get("ok", false))
		var is_avail := str(cur_res.get("status", "")) == "update-available"
		var rec_url := str(cur_res.get("recommendedAssetUrl", ""))
		if res_ok and not rec_url.is_empty():
			var dl_btn := Button.new()
			dl_btn.text = "下载新版 (%s)" % str(cur_res.get("recommendedAssetLabel", "Release 下载页"))
			Uw2WorkbenchShell.style_btn(dl_btn, is_avail)
			dl_btn.pressed.connect(func() -> void: Uw2Updater.open_external_url(rec_url))
			arow.add_child(dl_btn)

		var rel_url := str(cur_res.get("compareUrl", ""))
		if rel_url.is_empty() and cur_res.get("latest", null) is Dictionary:
			rel_url = str((cur_res["latest"] as Dictionary).get("releaseUrl", ""))
		if rel_url.is_empty():
			rel_url = "https://github.com/%s/releases/tag/%s" % [str(info["repo"]), str(info["releaseTag"])]
		var cmp_btn := Button.new()
		cmp_btn.text = "查看 GitHub 对比" if is_avail else "打开发布页"
		Uw2WorkbenchShell.style_btn(cmp_btn)
		cmp_btn.pressed.connect(func() -> void: Uw2Updater.open_external_url(rel_url))
		arow.add_child(cmp_btn)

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
				arow.add_child(ign_btn)

		bx.add_child(arow)
		sh.body_vbox.add_child(ab["panel"])

		# Commit Log Title + Scroll List
		var commits: Array = cur_res.get("allCommits", [])
		var new_cnt := (cur_res.get("newCommits", []) as Array).size()
		var lt := Label.new()
		if res_ok:
			lt.text = ("提交日志（含 %d 条未更新提交 · 共 %d 条）" % [new_cnt, commits.size()]) if new_cnt > 0 else ("近期提交日志（%d 条）" % commits.size())
		else:
			lt.text = "提交日志"
		lt.add_theme_font_override("font", Uw2Theme.build_font(true))
		lt.add_theme_font_size_override("font_size", 12)
		lt.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
		sh.body_vbox.add_child(lt)

		var lst := VBoxContainer.new()
		lst.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		lst.add_theme_constant_override("separation", 6)
		sh.body_vbox.add_child(lst)
		if loading and commits.is_empty():
			var el := Label.new()
			el.text = "正在拉取 Nightly 提交记录…"
			el.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			el.add_theme_font_size_override("font_size", 13)
			el.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			lst.add_child(el)
		elif commits.is_empty():
			var el := Label.new()
			el.text = "暂无提交记录。" if res_ok else "获取失败，可点击「打开发布页」直接在浏览器查看。"
			el.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
			el.add_theme_font_size_override("font_size", 13)
			el.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
			lst.add_child(el)
		else:
			for cv in commits:
				var c: Dictionary = cv
				var is_new := bool(c.get("isNew", false))
				var row := PanelContainer.new()
				row.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				row.theme_type_variation = &"UpdateCommitCardNew" if is_new else &"UpdateCommitCard"
				var rv := VBoxContainer.new()
				rv.add_theme_constant_override("separation", 3)
				var top := HBoxContainer.new()
				top.add_theme_constant_override("separation", 6)
				top.alignment = BoxContainer.ALIGNMENT_BEGIN
				if is_new:
					var np := PanelContainer.new()
					np.size_flags_vertical = Control.SIZE_SHRINK_CENTER
					np.theme_type_variation = &"UpdateNewTag"
					var nl := Label.new(); nl.text = "NEW"
					nl.add_theme_font_override("font", Uw2Theme.build_font(true))
					nl.add_theme_font_size_override("font_size", 10)
					nl.add_theme_color_override("font_color", Uw2Theme.SURFACE_IVORY)
					np.add_child(nl)
					top.add_child(np)
				var sp := PanelContainer.new()
				sp.size_flags_vertical = Control.SIZE_SHRINK_CENTER
				sp.theme_type_variation = &"UpdateShaBadge"
				var sl := Label.new(); sl.text = str(c.get("short", "—"))
				sl.add_theme_font_override("font", Uw2Theme.build_font(true))
				sl.add_theme_font_size_override("font_size", 11)
				sl.add_theme_color_override("font_color", Uw2Theme.NOTICE_INFO_TITLE)
				sp.add_child(sl)
				top.add_child(sp)
				var sj := Label.new()
				sj.text = str(c.get("subject", "")) if not str(c.get("subject", "")).is_empty() else "(无提交说明)"
				sj.size_flags_horizontal = Control.SIZE_EXPAND_FILL
				sj.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
				sj.add_theme_font_override("font", Uw2Theme.build_font(true))
				sj.add_theme_font_size_override("font_size", 13)
				sj.add_theme_color_override("font_color", Uw2Theme.INK_DARK)
				top.add_child(sj)
				rv.add_child(top)
				var auth := str(c.get("author", ""))
				var ml := Label.new()
				ml.text = ("%s · " % auth if not auth.is_empty() else "") + Uw2Updater.format_build_timestamp(str(c.get("date", "")))
				ml.add_theme_font_size_override("font_size", 11)
				ml.add_theme_color_override("font_color", Uw2Theme.INK_MUTED)
				rv.add_child(ml)
				row.add_child(rv)
				lst.add_child(row)

	check_box[0] = func(force: bool) -> void:
		state["loading"] = true
		render_box[0].call()
		var res := await Uw2Updater.check_nightly_update(sh, force)
		state["res"] = res
		state["loading"] = false
		render_box[0].call()

	check_box[0].call(false)
	return sh
