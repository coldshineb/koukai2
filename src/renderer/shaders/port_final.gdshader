shader_type canvas_item;
render_mode unshaded, blend_disabled;

uniform sampler2D uLitTex : filter_linear, repeat_disable;
uniform sampler2D uBloomTex : filter_linear, repeat_disable;
uniform vec2 uViewSize = vec2(1280.0, 720.0);
uniform float uFade = 1.0;
uniform float uDofStrength = 0.45;
uniform float uBloomStrength = 0.38;
uniform float uVignetteStrength = 0.42;

vec3 acesFilm(vec3 x) {
	float a = 2.51;
	float b = 0.03;
	float c = 2.43;
	float d = 0.59;
	float e = 0.14;
	return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void fragment() {
	float focusDist = max(0.0, abs(UV.y - 0.50) - 0.22) / 0.28;
	float coc = smoothstep(0.0, 1.0, focusDist) * uDofStrength;

	vec3 hdr;
	if (coc > 0.02) {
		vec2 rad = (coc * 1.35 * 0.75) / max(uViewSize, vec2(1.0));
		vec3 sum = texture(uLitTex, UV).rgb;
		sum += texture(uLitTex, UV + vec2(rad.x, rad.y)).rgb;
		sum += texture(uLitTex, UV + vec2(-rad.x, rad.y)).rgb;
		sum += texture(uLitTex, UV + vec2(rad.x, -rad.y)).rgb;
		sum += texture(uLitTex, UV + vec2(-rad.x, -rad.y)).rgb;
		hdr = (sum * 0.2) * 2.0;
	} else {
		hdr = texture(uLitTex, UV).rgb * 2.0;
	}

	if (uBloomStrength > 0.001) {
		vec3 bloom = texture(uBloomTex, UV).rgb * 2.0;
		hdr += bloom * uBloomStrength;
	}

	vec3 mapped = acesFilm(hdr * 0.95);
	mapped = mix(mapped, mapped * mapped * (3.0 - 2.0 * mapped), 0.18);
	vec2 vig = UV - 0.5;
	float vigMul = 1.0 - dot(vig, vig) * uVignetteStrength;
	mapped *= clamp(vigMul, 0.65, 1.0) * uFade;

	float finalIgn = fract(52.9829189 * fract(dot(FRAGCOORD.xy, vec2(0.06711056, 0.00583715))));
	mapped = clamp(mapped + (finalIgn - 0.5) / 255.0, 0.0, 1.0);
	COLOR = vec4(mapped, 1.0);
}
