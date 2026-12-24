class_name Uw2Messages
extends RefCounted
## Message catalog wrapper reading res://assets/text/message.json.

var _messages: Array = []

func load_from_assets(res_path: String = "res://assets/text/message.json") -> bool:
	var data: Variant = Uw2Assets.load_json(res_path)
	if data is Array:
		_messages = data
		return true
	return false

func message_text(n: int) -> String:
	if n >= 0 and n < _messages.size() and _messages[n] != null:
		return str(_messages[n])
	return ""

func message_string(n: int, args: Array = []) -> String:
	return Uw2TextUtil.clean_text(Uw2Printf.format_game_text(message_text(n), args))

func printf_string(fmt: String, args: Array = []) -> String:
	return Uw2TextUtil.clean_text(Uw2Printf.format_game_text(fmt, args))
