class_name Uw2Updater
extends RefCounted
## Nightly build metadata, update check, commit log fetch & download helper.

const BUILD_INFO_PATH := "res://build_info.json"
const FALLBACK_INFO := {
	"version": "0.1.0",
	"sha": "",
	"shortSha": "local",
	"builtAt": "",
	"channel": "dev",
	"repo": "coldshineb/koukai2",
	"releaseTag": "nightly",
}

static var _cached_build_info: Dictionary = {}
static var _cached_result: Dictionary = {}
static var _has_cached_result: bool = false
static var _checking: bool = false
static var _startup_scheduled: bool = false
static var _listeners: Array[Callable] = []

static func clear_static_caches() -> void:
	_cached_build_info.clear()
	_cached_result.clear()
	_has_cached_result = false
	_checking = false
	_startup_scheduled = false
	_listeners.clear()

static func get_build_info() -> Dictionary:
	if not _cached_build_info.is_empty():
		return _cached_build_info.duplicate()
	var info := FALLBACK_INFO.duplicate()
	if FileAccess.file_exists(BUILD_INFO_PATH):
		var raw := FileAccess.get_file_as_string(BUILD_INFO_PATH)
		var parsed: Variant = JSON.parse_string(raw)
		if parsed is Dictionary:
			var d: Dictionary = parsed
			if not str(d.get("version", "")).is_empty():
				info["version"] = str(d["version"])
			info["sha"] = str(d.get("sha", ""))
			var ss := str(d.get("shortSha", ""))
			if ss.is_empty() and not str(info["sha"]).is_empty():
				ss = str(info["sha"]).substr(0, 7)
			info["shortSha"] = ss if not ss.is_empty() else "local"
			info["builtAt"] = str(d.get("builtAt", ""))
			info["channel"] = "nightly" if str(d.get("channel", "")) == "nightly" else "dev"
			if not str(d.get("repo", "")).is_empty():
				info["repo"] = str(d["repo"])
			if not str(d.get("releaseTag", "")).is_empty():
				info["releaseTag"] = str(d["releaseTag"])
	_cached_build_info = info
	return info.duplicate()

static func get_build_badge_label(info: Dictionary = {}) -> String:
	var bi := info if not info.is_empty() else get_build_info()
	var prefix := "Nightly" if str(bi.get("channel", "dev")) == "nightly" else "开发版"
	return "%s · %s" % [prefix, str(bi.get("shortSha", "local"))]

static func format_build_timestamp(iso: String) -> String:
	var s := iso.strip_edges()
	if s.is_empty():
		return "未知时间"
	if s.length() >= 16 and s[4] == "-" and s[7] == "-" and (s[10] == "T" or s[10] == " "):
		return "%s %s" % [s.substr(0, 10), s.substr(11, 5)]
	return s

static func get_cached_result() -> Dictionary:
	return _cached_result if _has_cached_result else {}

static func subscribe(cb: Callable) -> Callable:
	if cb.is_valid() and not _listeners.has(cb):
		_listeners.append(cb)
	return func() -> void: _listeners.erase(cb)

static func notify_state_changed() -> void:
	var res := get_cached_result()
	for cb in _listeners.duplicate():
		if cb.is_valid():
			cb.call(res)

static func is_update_available_for_user(res: Dictionary, prefs: Uw2Prefs = null) -> bool:
	if res.is_empty() or not bool(res.get("ok", false)) or str(res.get("status", "")) != "update-available":
		return false
	var latest: Variant = res.get("latest", null)
	if not (latest is Dictionary) or str((latest as Dictionary).get("sha", "")).is_empty():
		return false
	if prefs != null and not prefs.ignored_nightly_sha.is_empty() and prefs.ignored_nightly_sha == str((latest as Dictionary)["sha"]):
		return false
	return true

static func open_external_url(url: String) -> bool:
	if url.is_empty() or not url.begins_with("https://"):
		return false
	if Uw2Theme.is_headless():
		return true
	return OS.shell_open(url) == OK

static func _select_recommended_asset(assets: Dictionary, release_url: String) -> Dictionary:
	var os_name := OS.get_name()
	if os_name == "Android" and not str(assets.get("android", "")).is_empty():
		return {"url": str(assets["android"]), "label": "Android APK"}
	if os_name == "Windows" and not str(assets.get("win-x64", "")).is_empty():
		return {"url": str(assets["win-x64"]), "label": "Windows x64 ZIP"}
	if os_name == "macOS":
		if not str(assets.get("mac-universal", "")).is_empty():
			return {"url": str(assets["mac-universal"]), "label": "macOS Universal ZIP"}
		var arch := Engine.get_architecture_name().to_lower()
		var key := "mac-arm64" if arch.find("arm") >= 0 else "mac-x64"
		if not str(assets.get(key, "")).is_empty():
			return {"url": str(assets[key]), "label": "macOS Apple Silicon DMG" if key == "mac-arm64" else "macOS Intel DMG"}
	if os_name == "Linux":
		if not str(assets.get("linux-targz", "")).is_empty():
			return {"url": str(assets["linux-targz"]), "label": "Linux x64 tar.gz"}
		if not str(assets.get("linux-appimage", "")).is_empty():
			return {"url": str(assets["linux-appimage"]), "label": "Linux AppImage"}
	return {"url": release_url, "label": "Release 下载页"}

static func _normalize_commit(raw: Dictionary, is_new: bool = false) -> Dictionary:
	var sha := str(raw.get("sha", ""))
	var short_s := str(raw.get("short", ""))
	if short_s.is_empty():
		short_s = sha.substr(0, 7) if not sha.is_empty() else "—"
	var subj := str(raw.get("subject", "")).replace("\r\n", "\n").split("\n")[0].strip_edges()
	return {
		"sha": sha,
		"short": short_s,
		"date": str(raw.get("date", "")),
		"author": str(raw.get("author", "")),
		"subject": subj,
		"isNew": is_new or bool(raw.get("isNew", false)),
	}

static func _fetch_text(host: Node, url: String) -> Dictionary:
	if host == null or not is_instance_valid(host) or not host.is_inside_tree() or Uw2Theme.is_headless():
		return {"ok": false, "status": 0, "text": "", "error": "离线或无网络环境"}
	var req := HTTPRequest.new()
	req.timeout = 8.0
	host.add_child(req)
	var headers := PackedStringArray([
		"Accept: application/json",
		"User-Agent: UW2-Godot-Updater",
	])
	var err := req.request(url, headers, HTTPClient.METHOD_GET)
	if err != OK:
		req.queue_free()
		return {"ok": false, "status": 0, "text": "", "error": "请求发起失败 (%d)" % err}
	var sig: Array = await req.request_completed
	if is_instance_valid(req):
		req.queue_free()
	var res_code := int(sig[0])
	var http_code := int(sig[1])
	var body: PackedByteArray = sig[3]
	if res_code != HTTPRequest.RESULT_SUCCESS:
		return {"ok": false, "status": http_code, "text": "", "error": "网络请求超时或失败"}
	var txt := body.get_string_from_utf8()
	var ok := http_code >= 200 and http_code < 300
	return {"ok": ok, "status": http_code, "text": txt, "error": "" if ok else ("HTTP %d" % http_code)}

static func _fetch_manifest_primary(host: Node, info: Dictionary) -> Dictionary:
	@warning_ignore("integer_division")
	var ts := int(Time.get_unix_time_from_system() / 60.0)
	var url := "https://github.com/%s/releases/download/%s/nightly-manifest.json?t=%d" % [str(info["repo"]), str(info["releaseTag"]), ts]
	var res := await _fetch_text(host, url)
	if not bool(res["ok"]) or str(res["text"]).is_empty():
		return {}
	var parsed: Variant = JSON.parse_string(str(res["text"]))
	if not (parsed is Dictionary) or str((parsed as Dictionary).get("sha", "")).is_empty():
		return {}
	var d: Dictionary = parsed
	var rel_url := str(d.get("releaseUrl", ""))
	if rel_url.is_empty():
		rel_url = "https://github.com/%s/releases/tag/%s" % [str(info["repo"]), str(info["releaseTag"])]
	var commits: Array = []
	var raw_c: Variant = d.get("commits", [])
	if raw_c is Array:
		for cv in raw_c:
			if cv is Dictionary:
				commits.append(_normalize_commit(cv as Dictionary))
	return {
		"channel": str(d.get("channel", "nightly")),
		"tag": str(d.get("tag", info["releaseTag"])),
		"version": str(d.get("version", info["version"])),
		"sha": str(d["sha"]),
		"shortSha": str(d.get("shortSha", str(d["sha"]).substr(0, 7))),
		"builtAt": str(d.get("builtAt", "")),
		"repo": str(d.get("repo", info["repo"])),
		"releaseUrl": rel_url,
		"assets": d["assets"] if d.get("assets", null) is Dictionary else {},
		"commits": commits,
	}

static func _fetch_manifest_fallback(host: Node, info: Dictionary) -> Dictionary:
	var repo := str(info["repo"])
	var tag := str(info["releaseTag"])
	var rel_res := await _fetch_text(host, "https://api.github.com/repos/%s/releases/tags/%s" % [repo, tag])
	var com_res := await _fetch_text(host, "https://api.github.com/repos/%s/commits?sha=%s&per_page=30" % [repo, tag])
	if not bool(rel_res["ok"]) and not bool(com_res["ok"]):
		var em := str(rel_res.get("error", ""))
		if em.is_empty():
			em = str(com_res.get("error", ""))
		return {"manifest": {}, "error": em}
	var release_url := "https://github.com/%s/releases/tag/%s" % [repo, tag]
	var built_at := ""
	var assets := {}
	if bool(rel_res["ok"]) and not str(rel_res["text"]).is_empty():
		var rp: Variant = JSON.parse_string(str(rel_res["text"]))
		if rp is Dictionary:
			var rd: Dictionary = rp
			if not str(rd.get("html_url", "")).is_empty():
				release_url = str(rd["html_url"])
			if not str(rd.get("published_at", "")).is_empty():
				built_at = str(rd["published_at"])
			var ra: Variant = rd.get("assets", [])
			if ra is Array:
				for av in ra:
					if not (av is Dictionary):
						continue
					var nm := str((av as Dictionary).get("name", ""))
					var dl := str((av as Dictionary).get("browser_download_url", ""))
					if nm.is_empty() or dl.is_empty():
						continue
					if nm.ends_with("win-x64.zip"): assets["win-x64"] = dl
					elif nm.ends_with(".apk"): assets["android"] = dl
					elif nm.find("mac-universal") >= 0: assets["mac-universal"] = dl
					elif nm.find("mac-arm64") >= 0: assets["mac-arm64"] = dl
					elif nm.find("mac-x64") >= 0: assets["mac-x64"] = dl
					elif nm.ends_with(".AppImage"): assets["linux-appimage"] = dl
					elif nm.ends_with(".tar.gz"): assets["linux-targz"] = dl
	var commits: Array = []
	if bool(com_res["ok"]) and not str(com_res["text"]).is_empty():
		var cp: Variant = JSON.parse_string(str(com_res["text"]))
		if cp is Array:
			for cv in cp:
				if not (cv is Dictionary):
					continue
				var cd: Dictionary = cv
				var cm: Dictionary = cd["commit"] if cd.get("commit", null) is Dictionary else {}
				var au: Dictionary = cm["author"] if cm.get("author", null) is Dictionary else {}
				commits.append(_normalize_commit({
					"sha": str(cd.get("sha", "")),
					"date": str(au.get("date", "")),
					"author": str(au.get("name", "")),
					"subject": str(cm.get("message", "")),
				}))
	var head_sha := str((commits[0] as Dictionary).get("sha", "")) if not commits.is_empty() else ""
	if head_sha.is_empty() and built_at.is_empty():
		return {"manifest": {}, "error": "无法解析 Nightly 版本信息"}
	return {
		"manifest": {
			"channel": "nightly",
			"tag": tag,
			"version": str(info["version"]),
			"sha": head_sha,
			"shortSha": head_sha.substr(0, 7) if not head_sha.is_empty() else "nightly",
			"builtAt": built_at if not built_at.is_empty() else (str((commits[0] as Dictionary).get("date", "")) if not commits.is_empty() else ""),
			"repo": repo,
			"releaseUrl": release_url,
			"assets": assets,
			"commits": commits,
		},
		"error": "",
	}

static func _try_fetch_compare(host: Node, repo: String, base_sha: String, head_sha: String) -> Dictionary:
	var url := "https://api.github.com/repos/%s/compare/%s...%s" % [repo, base_sha.uri_encode(), head_sha.uri_encode()]
	var res := await _fetch_text(host, url)
	if not bool(res["ok"]) or str(res["text"]).is_empty():
		return {"relation": "unknown", "commits": []}
	var parsed: Variant = JSON.parse_string(str(res["text"]))
	if not (parsed is Dictionary):
		return {"relation": "unknown", "commits": []}
	var d: Dictionary = parsed
	var st_s := str(d.get("status", "unknown"))
	var rel := st_s if st_s in ["ahead", "identical", "behind", "diverged"] else "unknown"
	var out: Array = []
	var raw_c: Variant = d.get("commits", [])
	if raw_c is Array:
		for i in range((raw_c as Array).size() - 1, -1, -1):
			var cv: Variant = (raw_c as Array)[i]
			if not (cv is Dictionary):
				continue
			var cd: Dictionary = cv
			var cm: Dictionary = cd["commit"] if cd.get("commit", null) is Dictionary else {}
			var au: Dictionary = cm["author"] if cm.get("author", null) is Dictionary else {}
			out.append(_normalize_commit({
				"sha": str(cd.get("sha", "")),
				"date": str(au.get("date", "")),
				"author": str(au.get("name", "")),
				"subject": str(cm.get("message", "")),
			}, true))
	return {"relation": rel, "commits": out}

static func check_nightly_update(host: Node, force: bool = false) -> Dictionary:
	var now_ms := Time.get_ticks_msec()
	if not force and _has_cached_result and (now_ms - int(_cached_result.get("checkedAt", 0))) < 60000:
		return _cached_result
	if _checking and not force:
		return get_cached_result()
	_checking = true
	var current := get_build_info()
	var manifest := await _fetch_manifest_primary(host, current)
	var err_msg := ""
	if manifest.is_empty():
		var fb := await _fetch_manifest_fallback(host, current)
		manifest = fb["manifest"]
		err_msg = str(fb.get("error", ""))
	_checking = false

	if manifest.is_empty():
		var rel_fb := "https://github.com/%s/releases/tag/%s" % [str(current["repo"]), str(current["releaseTag"])]
		_cached_result = {
			"ok": false,
			"status": "error",
			"current": current,
			"latest": null,
			"newCommits": [],
			"allCommits": [],
			"compareUrl": rel_fb,
			"recommendedAssetUrl": rel_fb,
			"recommendedAssetLabel": "Release 下载页",
			"checkedAt": Time.get_ticks_msec(),
			"errorMessage": err_msg if not err_msg.is_empty() else "无法连接到 GitHub，请检查网络后重试。",
		}
		_has_cached_result = true
		notify_state_changed()
		return _cached_result

	var cur_sha := str(current.get("sha", ""))
	var cur_short := str(current.get("shortSha", ""))
	var man_sha := str(manifest.get("sha", ""))
	var man_short := str(manifest.get("shortSha", ""))
	var compare_url := ("https://github.com/%s/compare/%s...%s" % [str(manifest["repo"]), cur_sha.substr(0, 7), man_short]) if (not cur_sha.is_empty() and not man_sha.is_empty() and cur_sha != man_sha) else str(manifest["releaseUrl"])

	var status := "up-to-date"
	var new_commits: Array = []
	var all_commits: Array = []
	for cv in (manifest["commits"] as Array):
		all_commits.append((cv as Dictionary).duplicate())

	if cur_sha.is_empty():
		status = "dev-ahead"
	elif cur_sha == man_sha:
		status = "up-to-date"
	else:
		var idx := -1
		for i in range(all_commits.size()):
			var cd: Dictionary = all_commits[i]
			if str(cd["sha"]) == cur_sha or (not cur_short.is_empty() and str(cd["short"]) == cur_short):
				idx = i
				break
		if idx == 0:
			status = "up-to-date"
		elif idx > 0:
			status = "update-available"
			for i in range(all_commits.size()):
				(all_commits[i] as Dictionary)["isNew"] = i < idx
				if i < idx:
					new_commits.append((all_commits[i] as Dictionary).duplicate())
		else:
			var cmp := await _try_fetch_compare(host, str(manifest["repo"]), cur_sha, man_sha)
			var rel := str(cmp["relation"])
			var c_list: Array = cmp["commits"]
			if rel == "identical":
				status = "up-to-date"
			elif rel == "ahead" or rel == "diverged":
				status = "update-available"
				if not c_list.is_empty():
					new_commits = c_list
					if c_list.size() > all_commits.size():
						all_commits = c_list
					else:
						var new_set := {}
						for nc in c_list:
							new_set[str((nc as Dictionary)["sha"])] = true
						for ac in all_commits:
							(ac as Dictionary)["isNew"] = new_set.has(str((ac as Dictionary)["sha"]))
				else:
					for ac in all_commits:
						(ac as Dictionary)["isNew"] = true
						new_commits.append((ac as Dictionary).duplicate())
			elif rel == "behind":
				status = "dev-ahead"
			elif str(current["channel"]) == "nightly":
				status = "update-available"
				for ac in all_commits:
					(ac as Dictionary)["isNew"] = true
					new_commits.append((ac as Dictionary).duplicate())
			else:
				status = "dev-ahead"

	var rec := _select_recommended_asset(manifest["assets"] as Dictionary, str(manifest["releaseUrl"]))
	_cached_result = {
		"ok": true,
		"status": status,
		"current": current,
		"latest": manifest,
		"newCommits": new_commits,
		"allCommits": all_commits,
		"compareUrl": compare_url,
		"recommendedAssetUrl": str(rec["url"]),
		"recommendedAssetLabel": str(rec["label"]),
		"checkedAt": Time.get_ticks_msec(),
		"errorMessage": "",
	}
	_has_cached_result = true
	notify_state_changed()
	return _cached_result

static func maybe_run_startup_check(host: Node, prefs: Uw2Prefs = null) -> void:
	if _startup_scheduled:
		return
	_startup_scheduled = true
	if prefs != null and not prefs.auto_check_update:
		return
	var info := get_build_info()
	if str(info.get("channel", "dev")) != "nightly":
		return
	check_nightly_update(host, false)
