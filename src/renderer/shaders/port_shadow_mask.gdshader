shader_type canvas_item;
render_mode unshaded, blend_disabled;

uniform sampler2D uHeightTex : filter_linear, repeat_disable;
uniform vec2 uViewSize = vec2(1280.0, 720.0);
uniform float uHeightPad = 48.0;
uniform float uNightMix = 0.0;
uniform float uDawnMix = 0.0;
uniform float uDuskMix = 0.0;
uniform float uOvercastMix = 0.0;
uniform float uShadowLevel = 2.0;
uniform float uMobileShadow = 0.0;

vec3 calcSunDir() {
	const vec3 dDay = vec3(0.757731, 0.338985, 0.558328);
	const vec3 dDawn = vec3(0.839664, 0.339864, 0.419832);
	const vec3 dDusk = vec3(-0.865521, 0.322054, 0.382440);
	const vec3 dNight = vec3(-0.483416, 0.523701, 0.704982);
	return normalize(
		dDay * max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix)
		+ dDawn * uDawnMix
		+ dDusk * uDuskMix
		+ dNight * uNightMix
	);
}

void fragment() {
	vec3 sunDir = calcSunDir();
	vec2 hSize = uViewSize + vec2(uHeightPad * 2.0);
	vec2 hTexel = 1.0 / hSize;
	vec2 hUV = (UV * uViewSize + vec2(uHeightPad)) * hTexel;
	float elev = 0.04;

	float sunShadow = 1.0;
	if (uShadowLevel > 0.5 && uOvercastMix < 0.85) {
		bool highShadow = uShadowLevel > 1.5;
		bool mobHigh = highShadow && uMobileShadow > 0.5;
		float stepPx = mobHigh ? 2.60 : (highShadow ? 1.30 : 2.40);
		int maxSteps = (highShadow && !mobHigh) ? 24 : 12;
		float maxHit = 0.0;
		for (int s = 1; s <= 24; s++) {
			if (s > maxSteps) break;
			float distPx = float(s) * stepPx;
			vec2 suv = clamp(hUV + vec2(sunDir.x, -sunDir.y) * hTexel * distPx, vec2(0.001), vec2(0.999));
			float sh = texture(uHeightTex, suv).r;
			float needed = elev + distPx * 0.0129;
			float occ = smoothstep(needed, needed + 0.13, sh);
			float atten = smoothstep(34.0, 14.0, distPx);
			maxHit = max(maxHit, occ * atten * 0.92);
			if (maxHit > 0.92) break;
		}
		float shadowFloor = mix(0.32, 0.52, uNightMix);
		sunShadow = clamp(1.0 - maxHit * mix(1.0, 0.40, uOvercastMix), shadowFloor, 1.0);
	}

	float ao = 1.0;
	if (uShadowLevel > 1.5) {
		float occ = 0.0;
		vec2 aoStep = hTexel * 5.3;
		occ += max(0.0, texture(uHeightTex, clamp(hUV + vec2( aoStep.x,  aoStep.y), vec2(0.001), vec2(0.999))).r - elev);
		occ += max(0.0, texture(uHeightTex, clamp(hUV + vec2(-aoStep.x,  aoStep.y), vec2(0.001), vec2(0.999))).r - elev);
		occ += max(0.0, texture(uHeightTex, clamp(hUV + vec2(-aoStep.x, -aoStep.y), vec2(0.001), vec2(0.999))).r - elev);
		occ += max(0.0, texture(uHeightTex, clamp(hUV + vec2( aoStep.x, -aoStep.y), vec2(0.001), vec2(0.999))).r - elev);
		ao = clamp(1.0 - occ * 0.26, 0.56, 1.0);
	}

	COLOR = vec4(sunShadow, ao, 0.0, 1.0);
}
