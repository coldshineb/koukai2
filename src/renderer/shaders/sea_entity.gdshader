shader_type canvas_item;
render_mode unshaded;

uniform sampler2D uNrmTex : filter_linear, repeat_disable;
uniform sampler2D uMatTex : filter_linear, repeat_disable;
uniform sampler2D uSeaMapTex : filter_nearest, repeat_disable;
uniform vec2 uViewSize = vec2(1280.0, 720.0);
uniform vec2 uCamPx = vec2(64.0, 64.0);
uniform vec2 uMapSize = vec2(44.0, 27.0);
uniform float uTilePx = 32.0;
uniform vec2 uAtlasGrid = vec2(16.0, 8.0);
uniform float uShadowMode = 0.0;
uniform float uAlphaCut = 0.04;
uniform float uShadowAlpha = 0.35;
uniform float uTimeSec = 0.0;

uniform float uNightMix = 0.0;
uniform float uDawnMix = 0.0;
uniform float uDuskMix = 0.0;
uniform float uOvercastMix = 0.0;
uniform float uDirectFinal = 0.0;
uniform float uFade = 1.0;
uniform float uVignetteStrength = 0.42;

#include "res://src/renderer/shaders/sea_lighting.gdshaderinc"

vec3 packEntityColor(vec3 lit, vec2 screenUV, vec2 fragPx) {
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
	vec2 screenUV = SCREEN_UV;
	vec2 screenPx = SCREEN_UV * uViewSize;

	if (uShadowMode > 3.5) {
		vec2 p = UV * 2.0 - 1.0;
		float d2 = dot(p, p);
		if (d2 >= 1.0) discard;
		float beaconPhase = uShadowAlpha;
		if (beaconPhase <= 0.01) discard;
		float falloff = exp(-d2 * 5.2) * smoothstep(1.0, 0.20, sqrt(d2));
		float pulse = 0.82 + 0.18 * sin(uTimeSec * 1.9 + screenUV.x * 13.0 + screenUV.y * 7.0);
		float alpha = falloff * pulse * beaconPhase * 0.62;
		vec3 glowCol = mix(vec3(1.05, 0.74, 0.34), vec3(1.18, 0.82, 0.38), uNightMix);
		COLOR = vec4(glowCol * uFade * (uDirectFinal > 0.5 ? 1.0 : 0.75), alpha);
	} else if (uShadowMode > 2.5) {
		vec2 wakeDir = COLOR.rg * 2.0 - 1.0;
		vec2 back = -normalize(wakeDir + vec2(0.0, -0.0001));
		vec2 side = vec2(-back.y, back.x);
		vec2 lp = (UV * 2.0 - 1.0) * 34.0 + back * 22.0;
		float b = dot(lp, back);
		float s = dot(lp, side);
		if (b <= 3.0 || b >= 54.0) discard;
		float armWidth = mix(2.4, 5.8, clamp(b / 52.0, 0.0, 1.0));
		float arm = abs(abs(s) - (4.0 + b * 0.34));
		float vArm = smoothstep(armWidth, 0.4, arm) * smoothstep(3.0, 11.0, b) * (1.0 - smoothstep(14.0, 52.0, b));
		float centerWake = smoothstep(4.5, 0.5, abs(s)) * (1.0 - smoothstep(6.0, 38.0, b)) * 0.50;
		float ripple = 0.60 + 0.40 * sin(b * 0.46 - uTimeSec * 6.0);
		float alpha = clamp((vArm + centerWake) * ripple * 0.62, 0.0, 0.62) * (1.0 - uNightMix * 0.45);
		if (alpha <= 0.01) discard;
		vec3 wakeCol = mix(vec3(0.78, 0.90, 0.96), vec3(0.42, 0.56, 0.72), uNightMix * 0.65);
		COLOR = vec4(packEntityColor(wakeCol, screenUV, FRAGCOORD.xy), alpha);
	} else if (uShadowMode > 1.5) {
		vec2 shipGrid = vec2(8.0, 4.0);
		vec2 cellMin = floor(clamp(UV, vec2(0.0), vec2(0.9999)) * shipGrid) / shipGrid;
		vec2 cellSize = 1.0 / shipGrid;
		vec2 cellMax = cellMin + cellSize;
		vec2 localUV = (UV - cellMin) * shipGrid;
		vec2 tileCoord = (screenPx + uCamPx) / max(uTilePx, 1.0);
		ivec2 mMax = max(ivec2(uMapSize) - 1, ivec2(0));
		int tid = int(floor(texelFetch(uSeaMapTex, clamp(ivec2(floor(tileCoord)), ivec2(0), mMax), 0).r * 255.0 + 0.5));
		float waterMask = 1.0;
		if (tid != 0) {
			vec2 cellF = clamp(fract(tileCoord), vec2(0.02), vec2(0.98));
			vec2 mUV = (vec2(float(tid % max(1, int(uAtlasGrid.x))), float(tid / max(1, int(uAtlasGrid.x)))) + cellF) / max(uAtlasGrid, vec2(1.0));
			waterMask = smoothstep(0.20, 0.72, texture(uMatTex, mUV).r);
			if (waterMask < 0.02) discard;
		}
		float depth = clamp(localUV.y, 0.0, 1.0);
		vec2 wavePx = screenPx + uCamPx;
		float wave = sin(wavePx.y * 0.36 + uTimeSec * 3.1 + wavePx.x * 0.032) * 0.62
		           + sin(wavePx.y * 0.74 - uTimeSec * 4.2 - wavePx.x * 0.055) * 0.38;
		float rippleX = wave * (0.010 + 0.030 * depth) * cellSize.x;
		float rippleY = cos(wavePx.y * 0.30 + uTimeSec * 2.5) * 0.010 * depth * cellSize.y;
		float srcY = mix(cellMax.y - 0.002, cellMin.y + 0.002, clamp(localUV.y / 0.94, 0.0, 1.0));
		vec2 rUV = clamp(vec2(UV.x + rippleX, srcY + rippleY), cellMin + vec2(0.001), cellMax - vec2(0.001));
		vec4 rAlb = texture(TEXTURE, rUV);
		if (rAlb.a < uAlphaCut) discard;
		vec3 sunCol = calcSunCol();
		vec3 skyAmb = calcSkyAmb();
		vec3 rAlbedo = pow(max(rAlb.rgb, vec3(0.001)), vec3(1.04));
		float wDayTint = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
		vec3 waterTint = vec3(0.54, 0.76, 0.94) * wDayTint
			+ vec3(0.86, 0.60, 0.48) * uDuskMix
			+ vec3(0.76, 0.64, 0.74) * uDawnMix
			+ vec3(0.30, 0.42, 0.62) * uNightMix;
		waterTint = mix(waterTint, vec3(0.62, 0.68, 0.74), uOvercastMix * 0.65);
		vec3 reflLit = rAlbedo * (skyAmb * 0.90 + sunCol * 0.50) * waterTint;
		float fadeY = 1.0 - smoothstep(0.04, 0.96, depth);
		float rippleBreak = 0.76 + 0.24 * sin(wavePx.y * 0.50 - uTimeSec * 3.8 + wavePx.x * 0.038);
		float reflAlpha = rAlb.a * waterMask * fadeY * rippleBreak * mix(0.46, 0.28, uNightMix) * (1.0 - uOvercastMix * 0.18);
		COLOR = vec4(packEntityColor(reflLit, screenUV, FRAGCOORD.xy), reflAlpha);
	} else {
		vec4 alb = texture(TEXTURE, UV);
		if (alb.a < uAlphaCut) discard;
		vec3 nrmSample = texture(uNrmTex, UV).rgb;
		vec3 N = normalize(nrmSample * 2.0 - 1.0);
		vec3 skyAmb = calcSkyAmb();
		vec3 direct = calcEastSunCol() * max(dot(N, calcEastSunDir()), 0.0) + calcWestSunCol() * max(dot(N, calcWestSunDir()), 0.0);
		vec3 albedo = alb.rgb * mix(vec3(1.0), alb.rgb, 0.12);
		vec3 lit = albedo * (skyAmb * (0.78 + 0.22 * N.z) + direct * 0.95);
		COLOR = vec4(packEntityColor(lit, screenUV, FRAGCOORD.xy), alb.a);
	}
}
