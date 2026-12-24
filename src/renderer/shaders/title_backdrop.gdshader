shader_type canvas_item;
// Smooth, banding-free sky gradient, horizon golden radial glow, and vignette
// matching web/src/ui/title_screen/menu.ts & 05_hud_2.css 1:1.

uniform int u_pass = 0; // 0 = sky + worldmap + sun glow, 1 = vignette overlay
uniform vec2 u_size = vec2(1280.0, 720.0);
uniform sampler2D u_map_tex : filter_linear, repeat_disable;
uniform bool u_has_map = false;
uniform vec2 u_map_size = vec2(1.0, 1.0);

float ign_dither(vec2 p) {
	return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))) - 0.5;
}

void fragment() {
	vec2 uv = UV;
	vec2 px = uv * max(u_size, vec2(1.0));
	float dith = ign_dither(FRAGCOORD.xy) / 255.0;

	if (u_pass == 0) {
		// 1. Deep twilight sky-to-sea vertical gradient (exact menu.ts stops)
		vec3 c0 = vec3(0.020, 0.043, 0.086); // #050b16
		vec3 c1 = vec3(0.043, 0.102, 0.188); // #0b1a30
		vec3 c2 = vec3(0.098, 0.176, 0.290); // #192d4a
		vec3 c3 = vec3(0.243, 0.216, 0.227); // #3e373a
		vec3 c4 = vec3(0.051, 0.125, 0.220); // #0d2038
		vec3 c5 = vec3(0.020, 0.047, 0.094); // #050c18
		vec3 col;
		if (uv.y < 0.36) {
			col = mix(c0, c1, uv.y / 0.36);
		} else if (uv.y < 0.55) {
			col = mix(c1, c2, (uv.y - 0.36) / 0.19);
		} else if (uv.y < 0.58) {
			col = mix(c2, c3, (uv.y - 0.55) / 0.03);
		} else if (uv.y < 0.75) {
			col = mix(c3, c4, (uv.y - 0.58) / 0.17);
		} else {
			col = mix(c4, c5, (uv.y - 0.75) / 0.25);
		}

		// 2. Subtle worldmap watermark overlay (alpha 0.08, exact menu.ts crop 0.08..0.92, 0.10..0.90)
		if (u_has_map) {
			vec2 crop_sz = u_map_size * vec2(0.84, 0.80);
			float sc = max((u_size.x + 48.0) / max(crop_sz.x, 1.0), (u_size.y + 48.0) / max(crop_sz.y, 1.0));
			vec2 dst_sz = crop_sz * sc;
			vec2 dst_pos = (u_size - dst_sz) * 0.5;
			vec2 m_uv = (px - dst_pos) / max(dst_sz, vec2(1.0));
			if (m_uv.x >= 0.0 && m_uv.x <= 1.0 && m_uv.y >= 0.0 && m_uv.y <= 1.0) {
				vec2 sample_uv = vec2(0.08, 0.10) + m_uv * vec2(0.84, 0.80);
				vec4 mcol = texture(u_map_tex, sample_uv);
				col = mix(col, mcol.rgb, 0.08 * mcol.a);
			}
		}

		// 3. Smooth atmospheric horizon golden radial glow (menu.ts: r = cw * 0.36, zero discrete rings)
		vec2 sun_p = vec2(u_size.x * 0.72, u_size.y * 0.56);
		float r0 = 8.0;
		float r1 = max(u_size.x * 0.36, 16.0);
		float d = clamp((length(px - sun_p) - r0) / max(r1 - r0, 1.0), 0.0, 1.0);
		vec4 g0 = vec4(1.000, 0.800, 0.463, 0.42); // rgba(255,204,118,0.42)
		vec4 g1 = vec4(0.855, 0.565, 0.282, 0.18); // rgba(218,144,72,0.18)
		vec4 g2 = vec4(0.071, 0.133, 0.227, 0.00); // rgba(18,34,58,0)
		vec4 glow = d < 0.35 ? mix(g0, g1, d / 0.35) : mix(g1, g2, (d - 0.35) / 0.65);
		col = mix(col, glow.rgb, glow.a);

		COLOR = vec4(clamp(col + vec3(dith), 0.0, 1.0), 1.0);
	} else {
		// 05_hud_2.css .uw2-title-vignette (linear left-to-right + elliptical radial at 68% 48%)
		vec4 lin;
		if (uv.x < 0.44) {
			lin = mix(vec4(0.020, 0.047, 0.094, 0.82), vec4(0.027, 0.063, 0.125, 0.54), uv.x / 0.44);
		} else {
			lin = mix(vec4(0.027, 0.063, 0.125, 0.54), vec4(0.027, 0.063, 0.125, 0.14), (uv.x - 0.44) / 0.56);
		}
		// CSS radial-gradient(ellipse at 68% 48%, transparent 35%, rgba(4,9,18,0.72) 100%)
		// Farthest-corner ellipse semi-axes from (0.68, 0.48) are rx=0.68*sqrt(2), ry=0.52*sqrt(2)
		vec2 delta = (uv - vec2(0.68, 0.48)) / vec2(0.68 * 1.41421356, 0.52 * 1.41421356);
		float rd = clamp((length(delta) - 0.35) / 0.65, 0.0, 1.0);
		vec4 rad = vec4(0.016, 0.035, 0.071, rd * 0.72);
		// Porter-Duff source-over: lin over rad (matches CSS background layer order)
		float out_a = lin.a + rad.a * (1.0 - lin.a);
		vec3 out_rgb = out_a > 0.0001
			? (lin.rgb * lin.a + rad.rgb * rad.a * (1.0 - lin.a)) / out_a
			: vec3(0.0);
		COLOR = vec4(clamp(out_rgb + vec3(dith), 0.0, 1.0), clamp(out_a + dith * 0.5, 0.0, 1.0));
	}
}
