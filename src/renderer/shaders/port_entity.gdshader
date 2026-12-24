shader_type canvas_item;
render_mode unshaded, blend_mix;

uniform sampler2D uAlbTex : filter_linear_mipmap, repeat_disable;
uniform sampler2D uNrmTex : filter_linear_mipmap, repeat_disable;
uniform sampler2D uMatTex : filter_linear_mipmap, repeat_disable;
uniform sampler2D uShadowTex : filter_linear, repeat_disable;
uniform float uUseShadowTex = 0.0;
uniform float uHasMatTex = 0.0;
uniform vec2 uViewSize = vec2(1280.0, 720.0);
uniform float uEntityMode = 0.0; // 0=building, 1=doorArrow, 2=groundProp, 3=uprightProp, 4=mooredShip, 5=character
uniform float uShadowMode = 0.0; // 0=entity, 1=footShadow
uniform float uAlphaCut = 0.04;
uniform float uShadowAlpha = 0.28;
uniform float uTimeSec = 0.0;

uniform float uNightMix = 0.0;
uniform float uDawnMix = 0.0;
uniform float uDuskMix = 0.0;
uniform float uOvercastMix = 0.0;
uniform vec2 uHeroUv = vec2(0.5, 0.5);
uniform float uDirectFinal = 0.0;
uniform float uFade = 1.0;
uniform float uVignetteStrength = 0.42;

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

vec3 calcSunCol() {
	float wDay = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
	vec3 c = vec3(1.06, 1.00, 0.90) * wDay
		+ vec3(1.12, 0.70, 0.50) * uDawnMix
		+ vec3(1.24, 0.66, 0.30) * uDuskMix
		+ vec3(0.26, 0.36, 0.56) * uNightMix;
	return mix(c, vec3(0.68, 0.74, 0.84), uOvercastMix * 0.70);
}

vec3 calcSkyAmb() {
	float wDay = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
	vec3 c = vec3(0.32, 0.36, 0.43) * wDay
		+ vec3(0.26, 0.24, 0.39) * uDawnMix
		+ vec3(0.23, 0.18, 0.34) * uDuskMix
		+ vec3(0.11, 0.15, 0.25) * uNightMix;
	return mix(c, vec3(0.28, 0.33, 0.42), uOvercastMix * 0.65);
}

vec3 packFinalColor(vec3 lit, vec2 screenUV, vec2 fragPx) {
	float ign = fract(52.9829189 * fract(dot(fragPx, vec2(0.06711056, 0.00583715))));
	if (uDirectFinal > 0.5) {
		vec3 x = lit * 0.95;
		vec3 mapped = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
		mapped = mix(mapped, mapped * mapped * (3.0 - 2.0 * mapped), 0.18);
		vec2 vig = screenUV - 0.5;
		mapped *= clamp(1.0 - dot(vig, vig) * uVignetteStrength, 0.65, 1.0) * uFade;
		return clamp(mapped + (ign - 0.5) / 255.0, 0.0, 1.0);
	}
	return clamp(lit * 0.5 + (ign - 0.5) / 255.0, 0.0, 1.0);
}

void fragment() {
	vec4 alb = texture(uAlbTex, UV);
	if (alb.a < uAlphaCut) discard;

	if (uShadowMode > 0.5) {
		vec3 shCol = uDirectFinal > 0.5 ? vec3(0.03, 0.05, 0.10) * uFade : vec3(0.0);
		COLOR = vec4(shCol, alb.a * uShadowAlpha);
	} else {
		vec3 nrm = texture(uNrmTex, UV).rgb;
		vec3 N = normalize(nrm * 2.0 - 1.0);
		vec3 sunDir = calcSunDir();
		vec3 sunCol = calcSunCol();
		vec3 skyAmb = calcSkyAmb();
		vec3 viewDir = normalize(vec3(0.0, -0.25, 1.0));

		float specStr = uEntityMode > 4.5 ? 0.05 : 0.04;
		vec3 albedo = pow(max(alb.rgb, vec3(0.001)), vec3(1.04));

		float sunShadow = 1.0;
		float ao = 1.0;
		if (uUseShadowTex > 0.5 && uEntityMode > 1.5 && uEntityMode < 2.5) {
			vec2 shAo = texture(uShadowTex, SCREEN_UV).rg;
			sunShadow = shAo.r;
			ao = shAo.g;
		}
		float ambShadow = mix(0.66, 1.0, sunShadow);

		float ndotl = max(dot(N, sunDir), 0.0);
		float rim = pow(1.0 - max(dot(N, viewDir), 0.0), 2.2) * (0.14 + 0.18 * uDuskMix + 0.12 * uDawnMix);
		vec3 halfVec = normalize(sunDir + viewDir);
		float spec = pow(max(dot(N, halfVec), 0.0), mix(12.0, 44.0, specStr)) * specStr * 0.45;
		vec3 direct = sunCol * (ndotl * 0.95 + spec) * sunShadow;
		vec3 groundBounce = vec3(0.08, 0.06, 0.04) * (1.0 - uNightMix * 0.88);
		vec3 ambient = skyAmb * (0.78 + 0.22 * N.z) * ao * ambShadow + groundBounce * max(0.0, -N.y) * ao * ambShadow;
		vec3 lit = albedo * (ambient + direct) + sunCol * rim * sunShadow;

		if (uEntityMode > 0.5 && uEntityMode < 1.5) {
			lit = mix(lit, albedo * 0.88, uNightMix * 0.52 + uDuskMix * 0.20);
		}

		float lanternPhase = uNightMix + uDuskMix * 0.52 + uDawnMix * 0.25;
		if (lanternPhase > 0.02) {
			if (uEntityMode < 0.5 && uHasMatTex > 0.5) {
				float emissive = texture(uMatTex, UV).g;
				if (emissive > 0.01) {
					float flicker = 0.95 + 0.05 * sin(uTimeSec * 4.5 + SCREEN_UV.x * 40.0 + SCREEN_UV.y * 30.0);
					vec3 emTint = mix(vec3(1.18, 0.78, 0.36), albedo * 1.15 + vec3(0.10, 0.08, 0.04), 0.62);
					lit += emTint * emissive * lanternPhase * 0.78 * flicker;
				}
			}
			vec2 dHero = (SCREEN_UV - uHeroUv) * vec2(uViewSize.x / max(uViewSize.y, 1.0), 1.0);
			float glowRadius = uEntityMode > 4.5 ? 120.0 : 32.0;
			float heroGlow = exp(-dot(dHero, dHero) * glowRadius) * (uNightMix * 0.65 + uDuskMix * 0.20);
			lit += albedo * vec3(1.25, 0.84, 0.44) * heroGlow;
		}

		COLOR = vec4(packFinalColor(lit, SCREEN_UV, FRAGCOORD.xy), alb.a);
	}
}
