class_name Uw2Assets
extends RefCounted
## Synchronous & cached JSON / text / image loading from res://.

static func load_json(res_path: String) -> Variant:
	if not FileAccess.file_exists(res_path):
		push_warning("Missing JSON asset: " + res_path)
		return null
	var f := FileAccess.open(res_path, FileAccess.READ)
	if f == null:
		push_warning("Failed to open JSON asset: " + res_path)
		return null
	var text := f.get_as_text()
	var parsed: Variant = JSON.parse_string(text)
	if parsed == null:
		push_warning("Invalid JSON in: " + res_path)
	return parsed

static func load_text(res_path: String) -> String:
	if not FileAccess.file_exists(res_path):
		return ""
	var f := FileAccess.open(res_path, FileAccess.READ)
	return f.get_as_text() if f != null else ""

static func file_exists(res_path: String) -> bool:
	return FileAccess.file_exists(res_path) or ResourceLoader.exists(res_path)

static func load_texture(res_path: String) -> Texture2D:
	if res_path.is_empty():
		return null
	if ResourceLoader.exists(res_path):
		var res := ResourceLoader.load(res_path)
		if res is Texture2D:
			return res
	if FileAccess.file_exists(res_path):
		var bytes := FileAccess.get_file_as_bytes(res_path)
		if not bytes.is_empty():
			var img := Image.new()
			var err := ERR_FILE_UNRECOGNIZED
			var low := res_path.to_lower()
			if low.ends_with(".png"):
				err = img.load_png_from_buffer(bytes)
			elif low.ends_with(".webp"):
				err = img.load_webp_from_buffer(bytes)
			elif low.ends_with(".jpg") or low.ends_with(".jpeg"):
				err = img.load_jpg_from_buffer(bytes)
			elif low.ends_with(".svg"):
				err = img.load_svg_from_buffer(bytes)
			if err == OK and not img.is_empty():
				return ImageTexture.create_from_image(img)
	return null
