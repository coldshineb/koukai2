class_name Uw2VectorIcon
extends Control
## Crisp SVG vector icons

const SVG_DEFS := {
	"compass": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><circle cx="32" cy="32" r="28" fill="none" stroke="#b3873a" stroke-opacity="0.55" stroke-width="1.5"/></svg>',
	"compass_needle": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><polygon points="32,14 36,32 28,32" fill="#c93b2b"/><polygon points="32,50 36,32 28,32" fill="#3a4c66"/><circle cx="32" cy="32" r="3" fill="#e5c170"/></svg>',
	"dial_arrow": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><polygon points="14,4 18.5,18 14,15 9.5,18" fill="currentColor"/></svg>',
	"dial_dot": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28"><circle cx="14" cy="14" r="3" fill="currentColor"/></svg>',
	"crown": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 18h16l-1.5-9-4 3.5L12 6l-2.5 6.5-4-3.5L4 18z"/></svg>',
	"map": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/></svg>',
	"survey": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="7"/><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><circle cx="12" cy="12" r="2"/></svg>',
	"gear": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
	"settings": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
	"monitor": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
	"sliders": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/></svg>',
	"info_circle": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4M12 8h.01"/></svg>',
	"menu": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><line x1="4" y1="6.5" x2="20" y2="6.5"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="17.5" x2="20" y2="17.5"/></svg>',
	"pause": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.2" height="15" rx="1"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1"/></svg>',
	"warning_crest": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 14"><polygon points="7,1.1 13.1,12.5 0.9,12.5" fill="#b83d3d" stroke="#e6c67c" stroke-width="1.2" stroke-linejoin="round"/><line x1="7" y1="4.6" x2="7" y2="8.6" stroke="#fff8e8" stroke-width="1.65" stroke-linecap="round"/><circle cx="7" cy="10.7" r="0.95" fill="#fff8e8"/></svg>',
	"title_anchor": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.2"/><path d="M12 7.2V21"/><path d="M7.5 10.5h9"/><path d="M5 14.5a7 7 0 0 0 14 0"/><path d="M3.5 15.5 5 14.5l1.5 1.5"/><path d="M17.5 16 19 14.5l1.5 1.5"/></svg>',
	"title_compass": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.8 8.2 13.7 13.7 8.2 15.8 10.3 10.3 15.8 8.2"/></svg>',
	"title_helm": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M4.9 4.9l2.9 2.9m8.4 8.4 2.9 2.9M19.1 4.9l-2.9 2.9M7.8 16.2l-2.9 2.9"/></svg>',
	"bld_0": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18"/><path d="M5 7h14"/><path d="M3 14l2-7 2 7a2 2 0 0 1-4 0z"/><path d="M17 14l2-7 2 7a2 2 0 0 1-4 0z"/><path d="M8 21h8"/></svg>',
	"bld_1": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h10v9a5 5 0 0 1-10 0V4z"/><path d="M16 7h2a2 2 0 0 1 0 4h-2"/><path d="M5 20h12"/></svg>',
	"bld_2": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M19.1 4.9l-2.8 2.8M7.7 16.3l-2.8 2.8"/></svg>',
	"bld_3": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.5"/><path d="M12 7.5V21"/><path d="M5 13a7 7 0 0 0 14 0"/><path d="M8 10h8"/></svg>',
	"anchor": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2.5"/><path d="M12 7.5V21"/><path d="M5 13a7 7 0 0 0 14 0"/><path d="M8 10h8"/></svg>',
	"bld_4": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8"/><path d="M3 14h18"/><path d="M7 10v4"/></svg>',
	"bld_5": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h18l-1.5-9-4.5 4L12 5l-3 8-4.5-4L3 18z"/></svg>',
	"bld_6": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 4h11a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/><path d="M8 9h7M8 13h7M8 17h4"/></svg>',
	"bld_7": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="12" r="3.5"/><path d="M11 12h9"/><path d="M16 12v3.5"/><path d="M19 12v2.5"/></svg>',
	"bld_8": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="10" width="18" height="10" rx="2"/><path d="M3 10l9-6 9 6"/><path d="M8 14v3M12 14v3M16 14v3"/></svg>',
	"bld_9": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3h5"/><path d="M10.5 3v4.5l-.3 2.3a5.5 5.5 0 1 0 3.6 0l-.3-2.3V3"/><path d="M7.2 14.5h9.6"/></svg>',
	"bld_10": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v7"/><path d="M9 6h6"/><path d="M6 21V11l6-3 6 3v10"/><path d="M10 21v-4h4v4"/></svg>',
	"bld_11": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="10" r="6"/><path d="M9 10a3 3 0 0 1 3-3"/><path d="M7 20h10l-1.5-3h-7L7 20z"/></svg>',
	"sword": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/></svg>',
	"shield": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
	"crossed_swords": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="M9.5 17.5 21 6V3h-3L6.5 14.5"/><path d="M3 21l4-4"/><path d="M21 21l-4-4"/></svg>',
	"arrow_up": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="4"/><polyline points="6 10 12 4 18 10"/></svg>',
	"tri_up": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><polygon points="8,3 13.5,12 2.5,12" fill="currentColor"/></svg>',
	"tri_down": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><polygon points="8,13 13.5,4 2.5,4" fill="currentColor"/></svg>',
	"tri_left": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><polygon points="3.5,8 12,2.5 12,13.5" fill="currentColor"/></svg>',
	"tri_right": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><polygon points="12.5,8 4,2.5 4,13.5" fill="currentColor"/></svg>',
	"suit_spade": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 2.5C9.5 6.8 4 10.2 4 14.3a4.3 4.3 0 0 0 6.9 3.4c-.3 1.4-1.2 2.6-2.5 3.3h7.2c-1.3-.7-2.2-1.9-2.5-3.3a4.3 4.3 0 0 0 6.9-3.4c0-4.1-5.5-7.5-8-11.8z" fill="currentColor"/></svg>',
	"suit_heart": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M12 20.6l-1.3-1.2C5.4 14.7 2.5 11.9 2.5 8.4A5 5 0 0 1 7.5 3.5c1.8 0 3.5.9 4.5 2.3 1-1.4 2.7-2.3 4.5-2.3a5 5 0 0 1 5 4.9c0 3.5-2.9 6.3-8.2 11l-1.3 1.2z" fill="currentColor"/></svg>',
	"suit_diamond": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><polygon points="12,2.2 20.4,12 12,21.8 3.6,12" fill="currentColor"/></svg>',
	"suit_club": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><circle cx="12" cy="7.4" r="4.1" fill="currentColor"/><circle cx="7.4" cy="13.2" r="3.9" fill="currentColor"/><circle cx="16.6" cy="13.2" r="3.9" fill="currentColor"/><path d="M10.8 14.2h2.4c.2 2.7 1.1 5 2.5 6.8H8.3c1.4-1.8 2.3-4.1 2.5-6.8z" fill="currentColor"/></svg>',
	"check": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M3.2 8.4L6.4 11.6L12.8 4.8" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>',
	"chevron_down": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><path d="M3.5 6L8 10.5L12.5 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
	"moon": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
	"dawn": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v4M4.93 10.93l2.83 2.83M19.07 10.93l-2.83 2.83M2 18h20M7 18a5 5 0 0 1 10 0"/></svg>',
	"sun": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>',
	"dusk": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 10V2M4.93 10.93l2.83 2.83M19.07 10.93l-2.83 2.83M2 18h20M17 18a5 5 0 0 0-10 0"/></svg>',
	"title_compass_outer": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 260 260"><circle cx="130" cy="130" r="122" fill="none" stroke="#e8c06b" stroke-opacity="0.22" stroke-width="1.2" stroke-dasharray="3 6"/><circle cx="130" cy="130" r="102" fill="none" stroke="#e8c06b" stroke-opacity="0.16" stroke-width="1"/><polygon points="130,8 142,118 252,130 142,142 130,252 118,142 8,130 118,118" fill="#e8c06b" fill-opacity="0.06" stroke="#e8c06b" stroke-opacity="0.26" stroke-width="1"/><polygon points="130,36 138,122 224,130 138,138 130,224 122,138 36,130 122,122" fill="#ffde94" fill-opacity="0.05"/></svg>',
	"title_compass_inner": '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><circle cx="100" cy="100" r="92" fill="none" stroke="#e8c06b" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="10 4 2 4"/><circle cx="100" cy="100" r="64" fill="none" stroke="#e8c06b" stroke-opacity="0.14" stroke-width="1"/></svg>',
}

static var _tex_cache: Dictionary = {}

static func make_texture(p_kind: String, px: int = 16, p_color: Color = Uw2Theme.NOTICE_INFO_TITLE) -> Texture2D:
	var svg_raw: String = str(SVG_DEFS.get(p_kind, ""))
	if svg_raw.is_empty():
		return null
	var side := maxi(8, px)
	var col_hex := "#" + p_color.to_html(false)
	var key := "%s_%d_%s" % [p_kind, side, col_hex]
	if _tex_cache.has(key):
		return _tex_cache[key]
	var svg := svg_raw.replace("currentColor", col_hex)
	svg = svg.replacen('<svg ', '<svg width="%d" height="%d" ' % [side, side])
	var tex: Texture2D = DPITexture.create_from_string(svg, 1.0)
	_tex_cache[key] = tex
	return tex

var kind: String = "bld_0"
var icon_color: Color = Uw2Theme.NOTICE_INFO_TITLE
var angle_deg: float = 0.0

func _init(p_kind: String = "bld_0", p_size: Vector2 = Vector2(16, 16), p_color: Color = Uw2Theme.NOTICE_INFO_TITLE) -> void:
	kind = p_kind
	icon_color = p_color
	custom_minimum_size = p_size
	size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	size_flags_vertical = Control.SIZE_SHRINK_CENTER
	mouse_filter = Control.MOUSE_FILTER_IGNORE

func _draw() -> void:
	var sz := size
	if sz.x <= 1.0 or sz.y <= 1.0:
		return
	var side := minf(sz.x, sz.y)
	var ox := (sz.x - side) * 0.5
	var oy := (sz.y - side) * 0.5
	var px := maxi(8, int(roundf(side * (4.0 if kind == "compass" else 2.0))))
	if kind == "compass":
		var rose_tex := Uw2UiIcons.compass_rose()
		if rose_tex != null:
			draw_texture_rect(rose_tex, Rect2(ox, oy, side, side), false)
		else:
			var dial_tex := make_texture("compass", px, icon_color)
			if dial_tex != null:
				draw_texture_rect(dial_tex, Rect2(ox, oy, side, side), false)
			var fnt := Uw2Theme.build_font(true)
			var fsz := maxi(7, int(roundf(side * 9.0 / 64.0)))
			var lbl_col := Uw2Theme.HUD_HEAD_GOLD
			var s := side / 64.0
			var asc := fnt.get_ascent(fsz)
			var dsc := fnt.get_descent(fsz)
			var half_h := (asc - dsc) * 0.5
			for item in [["N", 32.0, 10.5], ["S", 32.0, 54.0], ["W", 10.0, 32.0], ["E", 54.0, 32.0]]:
				var txt: String = str(item[0])
				var tw := fnt.get_string_size(txt, HORIZONTAL_ALIGNMENT_LEFT, -1, fsz).x
				draw_string(fnt, Vector2(ox + float(item[1]) * s - tw * 0.5, oy + float(item[2]) * s + half_h), txt, HORIZONTAL_ALIGNMENT_LEFT, -1, fsz, lbl_col)
		var needle_tex := make_texture("compass_needle", px, icon_color)
		if needle_tex != null:
			draw_set_transform(Vector2(ox + side * 0.5, oy + side * 0.5), deg_to_rad(angle_deg))
			draw_texture_rect(needle_tex, Rect2(-side * 0.5, -side * 0.5, side, side), false)
			draw_set_transform(Vector2.ZERO, 0.0)
		return
	var tex := make_texture(kind, px, icon_color)
	if tex == null:
		return
	if absf(angle_deg) > 0.01:
		draw_set_transform(Vector2(ox + side * 0.5, oy + side * 0.5), deg_to_rad(angle_deg))
		draw_texture_rect(tex, Rect2(-side * 0.5, -side * 0.5, side, side), false)
		draw_set_transform(Vector2.ZERO, 0.0)
	else:
		draw_texture_rect(tex, Rect2(ox, oy, side, side), false)
