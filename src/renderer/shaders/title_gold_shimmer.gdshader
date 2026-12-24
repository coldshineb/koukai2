shader_type canvas_item;
// 1:1 port of Vite .uw2-title-main diagonal 110deg gold shimmer (6s loop)

uniform vec2 u_size = vec2(420.0, 68.0);
varying vec2 v_pos;

void vertex() {
	v_pos = VERTEX;
}

void fragment() {
	vec2 p = v_pos / max(u_size, vec2(1.0));
	float phase = fract(p.x * 0.55 + p.y * 0.20 - TIME / 6.0);
	vec3 c0 = vec3(0.839, 0.651, 0.306); // #d6a64e
	vec3 c1 = vec3(0.925, 0.776, 0.447); // #ecc672
	vec3 c2 = vec3(1.000, 0.969, 0.863); // #fff7dc
	vec3 c3 = vec3(0.941, 0.792, 0.463); // #f0ca76
	vec3 col = c0;
	if (phase < 0.22) {
		col = mix(c0, c1, phase / 0.22);
	} else if (phase < 0.35) {
		col = mix(c1, c2, (phase - 0.22) / 0.13);
	} else if (phase < 0.48) {
		col = mix(c2, c3, (phase - 0.35) / 0.13);
	} else if (phase < 0.62) {
		col = mix(c3, c0, (phase - 0.48) / 0.14);
	} else if (phase < 0.78) {
		col = mix(c0, c1, (phase - 0.62) / 0.16);
	} else if (phase < 0.90) {
		col = mix(c1, c2, (phase - 0.78) / 0.12);
	} else {
		col = mix(c2, c0, (phase - 0.90) / 0.10);
	}
	// Preserve dark shadow glyphs while tinting bright label glyphs across the full label width
	float lum = dot(COLOR.rgb, vec3(0.299, 0.587, 0.114));
	vec3 final_rgb = mix(COLOR.rgb, col, smoothstep(0.12, 0.35, lum));
	COLOR = vec4(final_rgb, COLOR.a);
}
