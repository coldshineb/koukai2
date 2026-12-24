shader_type canvas_item;
render_mode unshaded, blend_disabled;

uniform sampler2D uMapTex : filter_nearest, repeat_disable;
uniform sampler2D uAlbTex : filter_linear_mipmap, repeat_disable;
uniform sampler2D uNrmTex : filter_linear_mipmap, repeat_disable;
uniform sampler2D uMatTex : filter_linear_mipmap, repeat_disable;
uniform sampler2D uNoiseTex : filter_linear, repeat_enable;

uniform vec2 uViewSize = vec2(1280.0, 720.0);
uniform vec2 uCamPx = vec2(64.0, 64.0);
uniform vec2 uWorldOriginPx = vec2(0.0, 0.0);
uniform vec2 uMapSize = vec2(44.0, 27.0);
uniform vec2 uAtlasGrid = vec2(16.0, 16.0);
uniform float uTilePx = 32.0;
uniform float uSeaMip = 0.0;
uniform vec2 uSeaPadHalf = vec2(0.01, 0.01);
uniform float uTimeSec = 0.0;
uniform float uStormMix = 0.0;
uniform vec2 uHeroMoveDir = vec2(0.0, 0.0);
uniform vec2 uOceanDrift = vec2(0.0, 0.0);
uniform vec2 uOceanVel = vec2(0.0, 0.0);
uniform float uAtmosphereLevel = 2.0;
uniform float uSimpleWater = 0.0;
uniform float uShadowLevel = 2.0;

uniform float uNightMix = 0.0;
uniform float uDawnMix = 0.0;
uniform float uDuskMix = 0.0;
uniform float uOvercastMix = 0.0;
uniform vec2 uHeroUv = vec2(0.5, 0.5);
uniform float uDirectFinal = 1.0;
uniform float uFade = 1.0;
uniform float uVignetteStrength = 0.42;

const float TAU_C = 6.28318530718;
const float INV_TAU_C = 0.15915494309;
const vec3 SEA_TILE0_ALB = vec3(0.055, 0.23, 0.52);
const vec3 SEA_VIEW_DIR = vec3(0.0, -0.2425356, 0.9701425);

#include "res://src/renderer/shaders/sea_lighting.gdshaderinc"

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

int fetchMapId(ivec2 mc) {
	return int(floor(texelFetch(uMapTex, mc, 0).r * 255.0 + 0.5));
}

bool isHazardTile(int tid) {
	return tid >= 48 && tid <= 50; // 0x30..0x32
}

bool isSeaArchTile(int tid) {
	return tid >= 113 && tid <= 127; // 0x71..0x7f
}

bool isUniformSeaTile(int tid) {
	return tid == 0 || tid == 65 || tid == 73 || tid == 81 || tid == 89 || tid == 97 || tid == 114;
}

bool isTallSeaTile(int tid) {
	return (tid >= 52 && tid <= 63) || (tid >= 113 && tid <= 127);
}

vec2 tileAtlasUV(int tid, vec2 tc, vec2 padHalf) {
	vec2 padL = clamp(fract(tc), padHalf, vec2(1.0) - padHalf);
	int gx = max(1, int(uAtlasGrid.x));
	float col = float(tid % gx);
	float row = float(tid / gx);
	return (vec2(col, row) + padL) / uAtlasGrid;
}

float sampleSeaHeight(vec2 tc, vec2 padHalf, float mip) {
	ivec2 mc = clamp(ivec2(floor(tc)), ivec2(0), ivec2(uMapSize) - 1);
	int tid = fetchMapId(mc);
	if (tid == 0) return 0.0;
	if (isUniformSeaTile(tid)) return 0.14;
	return textureLod(uNrmTex, tileAtlasUV(tid, tc, padHalf), mip).a;
}

vec3 gammaApprox(vec3 c, float k) {
	return c * mix(vec3(1.0), c, k);
}

vec3 evalSeaWaveNormal(vec2 worldPx, float t, float amp, vec2 drift, out float depthVar) {
	vec2 p = worldPx - drift;
	float ux = fract(p.x / 69120.0);
	vec2 uv1 = vec2(ux * 96.0 + t * 0.009, p.y * (1.0 / 720.0) + t * 0.005);
	vec2 uv2 = vec2(ux * 216.0 - t * 0.012, p.y * (1.0 / 320.0) + t * 0.015);
	vec4 n1 = texture(uNoiseTex, uv1);
	vec2 g1 = n1.ba - 0.5;
	vec2 g2 = texture(uNoiseTex, uv2).ba - 0.5;
	depthVar = n1.r * 0.65 + n1.g * 0.35;
	vec2 grad = (g1 * 0.22 + g2 * 0.14) * amp;
	return normalize(vec3(-grad.x, -grad.y, 1.0));
}

vec3 evalSeaWaveNormalSimple(vec2 worldPx, float t, float amp, vec2 drift) {
	vec2 p = worldPx - drift;
	float ux = fract(p.x / 69120.0);
	float p1 = fract(ux * 310.0 + p.y * (0.011 * INV_TAU_C) + fract(t * 0.13)) * TAU_C;
	float p2 = fract(ux * -230.0 + p.y * (0.033 * INV_TAU_C) - fract(t * 0.18)) * TAU_C;
	float gx = (cos(p1) * 0.024 - cos(p2) * 0.018) * amp;
	float gy = (cos(p1) * 0.010 + cos(p2) * 0.022) * amp;
	return normalize(vec3(-gx * 0.95, -gy * 0.95, 1.0));
}

vec3 shadeOceanSurface(
	vec3 albedo,
	vec3 N,
	float isWater,
	float sunShadow,
	float ao,
	vec3 sunDir,
	vec3 sunCol,
	vec3 skyAmb,
	vec2 worldPx,
	vec2 screenPx,
	vec3 baseLit
) {
	float depthVar = 0.5;
	float tWave = uTimeSec * (1.0 + uStormMix * 0.9);
	float ampWave = 1.0 + uStormMix * 0.85;
	vec3 wN = uSimpleWater > 0.5
		? evalSeaWaveNormalSimple(worldPx, tWave, ampWave, uOceanDrift)
		: evalSeaWaveNormal(worldPx, tWave, ampWave, uOceanDrift, depthVar);
	vec3 surfN = normalize(mix(N, wN, 0.88));
	float deepMask = smoothstep(0.45, 0.95, isWater);
	float absLat = abs(worldPx.y - 20480.0);
	float tropicMix = 1.0 - smoothstep(1800.0, 6400.0, absLat);
	float polarMix = smoothstep(10500.0, 16500.0, absLat);
	vec3 pureOcean = mix(vec3(0.032, 0.17, 0.45), vec3(0.068, 0.28, 0.60), depthVar);
	pureOcean = mix(pureOcean, vec3(0.050, 0.31, 0.57), tropicMix * 0.24);
	pureOcean = mix(pureOcean, vec3(0.035, 0.16, 0.36), polarMix * 0.28);
	pureOcean = mix(pureOcean, vec3(0.028, 0.11, 0.26), uStormMix * 0.72);
	vec3 oceanAlbedo = mix(albedo, pureOcean, deepMask * 0.85);
	oceanAlbedo *= 1.0 + clamp((wN.x + wN.y) * 0.42, -0.18, 0.34) * deepMask;

	float curMag = length(uOceanVel);
	if (uSimpleWater < 0.5 && curMag > 0.16) {
		vec2 curDir = uOceanVel / curMag;
		vec2 curSide = vec2(-curDir.y, curDir.x);
		float along = dot(worldPx, curDir);
		float across = dot(worldPx, curSide);
		vec2 st = texture(uNoiseTex, vec2(along * 0.0018 - uTimeSec * 0.055, across * 0.0075)).rg;
		float streak = smoothstep(0.62, 0.88, st.r * 0.65 + st.g * 0.35) * min(1.0, curMag);
		oceanAlbedo = mix(oceanAlbedo, vec3(0.14, 0.42, 0.72), streak * deepMask * 0.065 * (1.0 - uNightMix * 0.45));
	}

	float surfFoam = 0.0;
	if (isWater < 0.78) {
		float wJitter = 0.0;
		if (uSimpleWater < 0.5) {
			vec2 jv = texture(uNoiseTex, worldPx * 0.0026).rg;
			wJitter = jv.r * 0.65 + jv.g * 0.35;
		}
		float surfWave = sin(isWater * 26.0 + uTimeSec * 2.3 + wJitter * 3.0);
		float shoreEnv = smoothstep(0.05, 0.22, isWater) * (1.0 - smoothstep(0.34, 0.76, isWater));
		surfFoam = smoothstep(0.32, 0.90, surfWave) * shoreEnv * 0.72;
		float shelfTint = smoothstep(0.04, 0.35, isWater) * (1.0 - smoothstep(0.35, 0.78, isWater));
		vec3 shelfCol = mix(vec3(0.11, 0.46, 0.62), vec3(0.08, 0.58, 0.68), tropicMix);
		oceanAlbedo = mix(oceanAlbedo, shelfCol, shelfTint * 0.45);
	}

	if (length(uHeroMoveDir) > 0.1) {
		vec2 heroPx = uHeroUv * uViewSize + vec2(0.0, 6.0);
		vec2 rel = screenPx - heroPx;
		vec2 back = -normalize(uHeroMoveDir);
		vec2 side = vec2(-back.y, back.x);
		float b = dot(rel, back);
		float s = dot(rel, side);
		if (b > 4.0 && b < 88.0) {
			vec2 wN2 = texture(uNoiseTex, (worldPx - uHeroMoveDir * uTimeSec * 9.0) * 0.008).rg;
			float froth = smoothstep(0.28, 0.78, wN2.r * 0.65 + wN2.g * 0.45);
			float armWidth = mix(3.2, 8.5, clamp(b / 80.0, 0.0, 1.0));
			float arm = abs(abs(s) - (5.0 + b * 0.34 + (wN2.r - 0.5) * 4.5));
			float vArm = smoothstep(armWidth, 0.5, arm) * smoothstep(4.0, 14.0, b) * (1.0 - smoothstep(18.0, 86.0, b));
			float centerWake = smoothstep(6.5, 0.8, abs(s)) * (1.0 - smoothstep(8.0, 58.0, b)) * 0.60;
			float ripple = 0.55 + 0.45 * sin(b * 0.42 - uTimeSec * 6.0 + wN2.r * 4.0);
			surfFoam = max(surfFoam, clamp((vArm + centerWake) * froth * ripple * 0.92, 0.0, 0.78));
		}
	}

	if (uStormMix > 0.1) {
		surfFoam = max(surfFoam, smoothstep(0.20, 0.48, wN.y - abs(wN.x) * 0.4) * uStormMix * deepMask * 0.52);
	}
	oceanAlbedo = mix(oceanAlbedo, vec3(0.76, 0.88, 0.94), surfFoam * (1.0 - uNightMix * 0.45));

	float wDayRefl = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
	vec3 skyRefl = vec3(0.26, 0.56, 0.90) * wDayRefl
		+ vec3(0.92, 0.52, 0.34) * uDuskMix
		+ vec3(0.84, 0.62, 0.70) * uDawnMix
		+ vec3(0.045, 0.085, 0.19) * uNightMix;
	skyRefl = mix(skyRefl, vec3(0.22, 0.28, 0.36), uOvercastMix * 0.75);

	vec3 eastDir = calcEastSunDir();
	vec3 westDir = calcWestSunDir();
	vec3 eastCol = calcEastSunCol();
	vec3 westCol = calcWestSunCol();

	vec3 wldE = normalize(vec3(eastDir.x * 0.75, 0.72, 0.42));
	vec3 whE = normalize(wldE + vec3(0.0, -0.35, 1.0));
	float sbE = max(dot(wN, whE), 0.0);
	float spE = max(0.0, (sbE - 0.92) * 12.5);
	float spE2 = spE * spE;
	float glintE = spE2 * spE2 * spE2 * 1.85 + smoothstep(0.90, 0.995, sbE) * 0.34;

	vec3 wldW = normalize(vec3(westDir.x * 0.75, 0.72, 0.42));
	vec3 whW = normalize(wldW + vec3(0.0, -0.35, 1.0));
	float sbW = max(dot(wN, whW), 0.0);
	float spW = max(0.0, (sbW - 0.92) * 12.5);
	float spW2 = spW * spW;
	float glintW = spW2 * spW2 * spW2 * 1.85 + smoothstep(0.90, 0.995, sbW) * 0.34;

	float glintScale = mix(0.85, 0.42, uNightMix) * (1.0 - 0.75 * uOvercastMix);
	vec3 directOcean = eastCol * max(dot(surfN, eastDir), 0.0) + westCol * max(dot(surfN, westDir), 0.0);
	vec3 specOcean = (eastCol * glintE + westCol * glintW) * glintScale * sunShadow;
	float f1 = 1.0 - max(dot(surfN, SEA_VIEW_DIR), 0.0);
	float fresnel = f1 * f1 * f1 * 0.42 + 0.14;
	float waterAmbOcc = mix(0.62, 1.0, sunShadow);
	vec3 waterBase = oceanAlbedo * (skyAmb * 1.50 * waterAmbOcc + directOcean * 0.88 * sunShadow) * ao;
	vec3 waterLit = mix(waterBase, skyRefl * mix(0.72, 1.0, sunShadow), fresnel * (1.0 - surfFoam * 0.7)) + specOcean;
	return mix(baseLit, waterLit, smoothstep(0.06, 0.68, isWater));
}

vec4 finishSeaFrag(vec3 lit, vec3 albedo, float cloudVal, vec2 worldPx, vec2 screenUV, vec2 fragPx) {
	float lanternPhase = uNightMix + uDuskMix * 0.52 + uDawnMix * 0.25;
	if (lanternPhase > 0.02) {
		vec2 dHero = (screenUV - uHeroUv) * vec2(uViewSize.x / uViewSize.y, 1.0);
		float heroGlow = exp(-dot(dHero, dHero) * 240.0) * (uNightMix * 0.42 + uDuskMix * 0.14);
		lit += albedo * vec3(1.25, 0.84, 0.44) * heroGlow;
	}

	float glY = 1.0 - screenUV.y;
	float rayFade = smoothstep(0.95, 0.55, uNightMix) * smoothstep(0.85, 0.45, uOvercastMix);
	if (uAtmosphereLevel > 1.5 && rayFade > 0.001) {
		float cornerMask = smoothstep(0.0, 0.85, glY) * smoothstep(1.0, 0.1, screenUV.x);
		if (cornerMask > 0.001) {
			float rayCoord = (screenUV.x * 0.72 + screenUV.y * 0.55) * 9.0 - uTimeSec * 0.14;
			float gs = max(0.0, sin(rayCoord) * 0.5 + 0.5);
			float shafts = gs * gs * gs * cloudVal;
			lit += mix(vec3(0.42, 0.36, 0.24), vec3(0.65, 0.36, 0.16), uDuskMix) * shafts * cornerMask * 0.06 * rayFade;
		}
	}

	float polarMix = smoothstep(10500.0, 16500.0, abs(worldPx.y - 20480.0));
	float horizonFog = smoothstep(0.76, 1.0, glY) * (0.08 + polarMix * 0.045) * (1.0 - uNightMix * 0.55);
	float wDayFog = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
	vec3 fogCol = vec3(0.42, 0.64, 0.86) * wDayFog
		+ vec3(0.76, 0.46, 0.36) * uDuskMix
		+ vec3(0.74, 0.58, 0.66) * uDawnMix
		+ vec3(0.10, 0.16, 0.28) * uNightMix;
	fogCol = mix(fogCol, vec3(0.56, 0.72, 0.88), polarMix * 0.38 * (1.0 - uDuskMix * 0.6) * (1.0 - uNightMix * 0.7));
	lit = mix(lit, fogCol, horizonFog);
	return vec4(packFinalColor(lit, screenUV, fragPx), 1.0);
}

void fragment() {
	vec2 screenPx = UV * uViewSize;
	vec2 tileCoord = (screenPx + uCamPx) / uTilePx;
	vec2 worldPx = screenPx + uWorldOriginPx;
	float mip = uSeaMip;
	vec2 padHalf = uSeaPadHalf;

	ivec2 mMax = ivec2(uMapSize) - 1;
	ivec2 mcSelf = clamp(ivec2(floor(tileCoord)), ivec2(0), mMax);
	int tileId = fetchMapId(mcSelf);

	bool skipNeighborBlend = false;
	if (isUniformSeaTile(tileId)) {
		vec2 cf = fract(tileCoord);
		int sx = cf.x < 0.19 ? -1 : (cf.x > 0.81 ? 1 : 0);
		int sy = cf.y < 0.19 ? -1 : (cf.y > 0.81 ? 1 : 0);
		if (sx == 0 && sy == 0) {
			skipNeighborBlend = true;
		} else {
			bool sameAll = true;
			if (sx != 0 && fetchMapId(clamp(mcSelf + ivec2(sx, 0), ivec2(0), mMax)) != tileId) sameAll = false;
			if (sameAll && sy != 0 && fetchMapId(clamp(mcSelf + ivec2(0, sy), ivec2(0), mMax)) != tileId) sameAll = false;
			if (sameAll && sx != 0 && sy != 0 && fetchMapId(clamp(mcSelf + ivec2(sx, sy), ivec2(0), mMax)) != tileId) sameAll = false;
			skipNeighborBlend = sameAll;
		}
	}

	vec3 sunDir = calcSunDir();
	vec3 sunCol = calcSunCol();
	vec3 skyAmb = calcSkyAmb();

	float cloudVal = 0.5;
	float cloudShadow = 1.0;
	float cloudFade = smoothstep(0.95, 0.55, uNightMix) * smoothstep(0.85, 0.45, uOvercastMix);
	if (uAtmosphereLevel > 0.5 && cloudFade > 0.001) {
		vec2 cn = texture(uNoiseTex, vec2(worldPx.x * (18.0 / 69120.0) + uTimeSec * 0.004, worldPx.y * (1.0 / 3840.0) + uTimeSec * 0.0018)).rg;
		cloudVal = cn.r;
		float cNoise = cn.r * 0.65 + cn.g * 0.35;
		cloudShadow = 1.0 - smoothstep(0.54, 0.82, cNoise) * 0.28 * cloudFade;
	}

	bool fastOpen = false;
	if (tileId == 0 && skipNeighborBlend) {
		bool noShadow = uShadowLevel <= 0.5 || uOvercastMix >= 0.85;
		if (!noShadow) {
			vec2 sdir = vec2(sunDir.x, -sunDir.y);
			float stepTiles = 0.62 / uTilePx;
			ivec2 mc2 = clamp(ivec2(floor(tileCoord + sdir * (18.0 * stepTiles))), ivec2(0), mMax);
			if (mc2 == mcSelf) {
				noShadow = true;
			} else {
				int t2 = fetchMapId(mc2);
				ivec2 mc1 = clamp(ivec2(floor(tileCoord + sdir * (9.0 * stepTiles))), ivec2(0), mMax);
				int t1 = fetchMapId(mc1);
				noShadow = (t1 == 0 && t2 == 0);
			}
		}
		if (noShadow) {
			vec3 openAlb = gammaApprox(SEA_TILE0_ALB, 0.16);
			vec3 litOpen = shadeOceanSurface(openAlb, vec3(0.0, 0.0, 1.0), 1.0, cloudShadow, 1.0, sunDir, sunCol, skyAmb, worldPx, screenPx, vec3(0.0));
			COLOR = finishSeaFrag(litOpen, openAlb, cloudVal, worldPx, UV, FRAGCOORD.xy);
			fastOpen = true;
		}
	}

	if (!fastOpen) {
		vec4 alb; vec4 nrm; vec4 mat;
		if (tileId == 0) {
			alb = vec4(SEA_TILE0_ALB, 1.0);
			nrm = vec4(0.5, 0.5, 1.0, 0.0);
			mat = vec4(1.0, 0.0, 0.08, 1.0);
		} else {
			vec2 selfUV = tileAtlasUV(tileId, tileCoord, padHalf);
			alb = textureLod(uAlbTex, selfUV, mip);
			nrm = textureLod(uNrmTex, selfUV, mip);
			mat = textureLod(uMatTex, selfUV, mip);
		}

		bool selfProtected = isHazardTile(tileId) || (isSeaArchTile(tileId) && mat.b > 0.85);
		if (selfProtected) skipNeighborBlend = false;

		if (!skipNeighborBlend && !selfProtected) {
			vec2 wTile = worldPx / uTilePx;
			float wobble = sin(wTile.x * (TAU_C * 1478.0 / 2160.0) + wTile.y * 2.9) * 0.024
			             + cos(wTile.x * (TAU_C * 722.0 / 2160.0) - wTile.y * 4.7) * 0.020;
			float rd = (0.14 + wobble) * 0.85;

			float wSelf = 0.90;
			float wSum = wSelf;
			float wWater = mat.r * wSelf;
			vec3 watAlbAcc = (mat.r > 0.5) ? alb.rgb * wSelf : vec3(0.0);
			float watCnt = (mat.r > 0.5) ? wSelf : 0.0;
			vec3 lndAlbAcc = (mat.r <= 0.5) ? alb.rgb * wSelf : vec3(0.0);
			float biomeAcc = (mat.r <= 0.5) ? mat.b * wSelf : 0.0;
			float lndCnt = (mat.r <= 0.5) ? wSelf : 0.0;
			float elevAcc = (mat.r <= 0.5) ? nrm.a * wSelf : 0.0;

			for (int i = 0; i < 4; i++) {
				vec2 off = vec2((i & 1) == 0 ? -rd : rd, i < 2 ? -rd : rd);
				vec2 ntc = tileCoord + off;
				int ntid = fetchMapId(clamp(ivec2(floor(ntc)), ivec2(0), mMax));
				if (isHazardTile(ntid)) continue;
				if (ntid == 0) {
					wSum += 1.0; wWater += 1.0;
					watAlbAcc += SEA_TILE0_ALB; watCnt += 1.0;
				} else {
					vec2 nUV = tileAtlasUV(ntid, ntc, padHalf);
					vec3 na = textureLod(uAlbTex, nUV, mip).rgb;
					vec4 nm = textureLod(uMatTex, nUV, mip);
					bool nArchStruct = isSeaArchTile(ntid) && (nm.b > 0.85);
					wSum += 1.0;
					if (nArchStruct) {
						lndAlbAcc += vec3(0.173, 0.447, 0.243);
						biomeAcc += 0.25; lndCnt += 1.0; elevAcc += 0.14;
					} else {
						wWater += nm.r;
						if (nm.r > 0.5) {
							watAlbAcc += na; watCnt += 1.0;
						} else {
							lndAlbAcc += na; biomeAcc += nm.b; elevAcc += 0.14; lndCnt += 1.0;
						}
					}
				}
			}
			if (wSum > 0.0) {
				float sw = wWater / wSum;
				if (watCnt > 0.001 && lndCnt > 0.001) {
					float waterBlend = smoothstep(0.22, 0.58, sw);
					alb.rgb = mix(lndAlbAcc / lndCnt, watAlbAcc / watCnt, waterBlend);
					mat.b = mix(biomeAcc / lndCnt, 0.08, waterBlend);
					nrm.a = mix(elevAcc / lndCnt, 0.06, waterBlend);
					mat.r = smoothstep(0.18, 0.68, sw);
				} else {
					if (mat.r < 0.35 && lndCnt > 0.0) {
						float nbBiome = biomeAcc / lndCnt;
						if (abs(nbBiome - mat.b) > 0.06) {
							alb.rgb = mix(alb.rgb, lndAlbAcc / lndCnt, 0.45);
							mat.b = mix(mat.b, nbBiome, 0.45);
						}
					}
					mat.r = sw;
				}
			}
		}

		vec3 N = normalize(nrm.rgb * 2.0 - 1.0);
		float isWater = mat.r;
		float specStr = mat.b;
		vec3 albedo = gammaApprox(max(alb.rgb, vec3(0.001)), specStr > 0.88 ? 0.04 : 0.16);

		float sunShadow = 1.0;
		float ao = 1.0;
		if (uShadowLevel > 0.5 && nrm.a < 0.36 && uOvercastMix < 0.85) {
			vec2 sdir = vec2(sunDir.x, -sunDir.y);
			float stepTiles = 0.62 / uTilePx;
			ivec2 mc1 = clamp(ivec2(floor(tileCoord + sdir * (9.0 * stepTiles))), ivec2(0), mMax);
			ivec2 mc2 = clamp(ivec2(floor(tileCoord + sdir * (18.0 * stepTiles))), ivec2(0), mMax);
			int t0 = tileId;
			int t1 = fetchMapId(mc1);
			int t2 = fetchMapId(mc2);
			bool allOcean = (t0 == 0 && t1 == 0 && t2 == 0);
			bool allFlatLand = (!allOcean && isUniformSeaTile(t0) && t0 != 0 && isUniformSeaTile(t1) && t1 != 0 && isUniformSeaTile(t2) && t2 != 0);
			if (!allOcean && !allFlatLand) {
				bool highShadow = uShadowLevel > 1.5;
				bool hasTall = isTallSeaTile(t0) || isTallSeaTile(t1) || isTallSeaTile(t2);
				float maxHit = 0.0;
				if (!hasTall) {
					for (int s = 0; s < 2; s++) {
						float fs = (s == 0) ? 1.5 : 3.0;
						float sh = sampleSeaHeight(tileCoord + sdir * (fs * stepTiles), padHalf, mip);
						float needed = nrm.a + fs * 0.036;
						maxHit = max(maxHit, smoothstep(needed, needed + 0.13, sh) * 0.92);
					}
				} else {
					int maxSteps = highShadow ? 6 : 4;
					for (int s = 0; s < 6; s++) {
						if (s >= maxSteps) break;
						float fs = highShadow
							? (s == 0 ? 1.5 : s == 1 ? 3.0 : s == 2 ? 5.5 : s == 3 ? 8.5 : s == 4 ? 12.0 : 16.0)
							: (s == 0 ? 2.5 : s == 1 ? 6.5 : s == 2 ? 11.5 : 16.0);
						float sh = sampleSeaHeight(tileCoord + sdir * (fs * stepTiles), padHalf, mip);
						float needed = nrm.a + fs * 0.036;
						float occ = smoothstep(needed, needed + 0.13, sh);
						float atten = smoothstep(23.0, 9.0, fs);
						maxHit = max(maxHit, occ * atten * 0.92);
						if (maxHit > 0.90) break;
					}
				}
				sunShadow = clamp(1.0 - maxHit * mix(1.0, 0.40, uOvercastMix), 0.54, 1.0);
				if (highShadow && nrm.a < 0.30) {
					float aoRad = 4.5 / uTilePx;
					float occ = 0.0;
					occ += max(0.0, sampleSeaHeight(tileCoord + vec2(aoRad, 0.0), padHalf, mip) - nrm.a);
					occ += max(0.0, sampleSeaHeight(tileCoord + vec2(0.0, -aoRad), padHalf, mip) - nrm.a);
					ao = clamp(1.0 - occ * 0.52, 0.72, 1.0);
				}
			}
		}
		sunShadow *= cloudShadow;

		if (uSimpleWater < 0.5 && isWater < 0.45 && specStr > 0.14 && specStr < 0.88) {
			float forestW = 1.0 - smoothstep(0.28, 0.50, specStr);
			float duneW = smoothstep(0.38, 0.58, specStr) * (1.0 - smoothstep(0.66, 0.76, specStr));
			if (forestW > 0.02) {
				float fx = fract(worldPx.x / 69120.0);
				vec4 fTex = texture(uNoiseTex, vec2(fx * 140.0, worldPx.y * 0.0020));
				vec2 gradT = (fTex.ba - 0.5) * 0.26 * forestW;
				N = normalize(N + vec3(-gradT.x, -gradT.y, 0.0));
				vec3 procForest = mix(vec3(0.14, 0.32, 0.14), vec3(0.32, 0.54, 0.22), fTex.r);
				float isGreenish = smoothstep(-0.02, 0.05, alb.g - alb.r * 0.88);
				albedo = mix(albedo, procForest, isGreenish * 0.20 * forestW * (1.0 - isWater));
			}
			if (duneW > 0.02) {
				float fx = fract(worldPx.x / 69120.0);
				vec4 wTex = texture(uNoiseTex, vec2(fx * 64.0, worldPx.y * 0.0011));
				vec2 duneGrad = (wTex.ba - 0.5) * 0.28 * duneW;
				N = normalize(N + vec3(-duneGrad.x, -duneGrad.y, 0.0));
				vec3 procDune = mix(vec3(0.56, 0.42, 0.25), vec3(0.78, 0.64, 0.41), smoothstep(0.25, 0.82, wTex.r));
				albedo = mix(albedo, procDune, 0.18 * duneW * (1.0 - isWater));
			}
		}

		vec3 lit = vec3(0.0);
		if (isWater < 0.96) {
			vec3 eastDirL = calcEastSunDir();
			vec3 westDirL = calcWestSunDir();
			vec3 eastColL = calcEastSunCol();
			vec3 westColL = calcWestSunCol();
			float r1 = 1.0 - max(dot(N, SEA_VIEW_DIR), 0.0);
			float rimS = r1 * r1 * (0.14 + 0.18 * uDuskMix + 0.12 * uDawnMix);
			float matSpec = specStr > 0.88 ? 0.10 : specStr;
			float shE = max(dot(N, normalize(eastDirL + SEA_VIEW_DIR)), 0.0);
			float shE2 = shE * shE; float shE4 = shE2 * shE2;
			float specE = shE4 * shE4 * mix(shE4, shE4 * shE4 * shE4, matSpec) * matSpec * 0.45;
			float shW = max(dot(N, normalize(westDirL + SEA_VIEW_DIR)), 0.0);
			float shW2 = shW * shW; float shW4 = shW2 * shW2;
			float specW = shW4 * shW4 * mix(shW4, shW4 * shW4 * shW4, matSpec) * matSpec * 0.45;
			vec3 direct = (eastColL * (max(dot(N, eastDirL), 0.0) * 0.95 + specE) + westColL * (max(dot(N, westDirL), 0.0) * 0.95 + specW)) * sunShadow;
			float ambShadow = mix(0.66, 1.0, sunShadow);
			vec3 groundBounce = vec3(0.08, 0.06, 0.04) * (1.0 - uNightMix * 0.88);
			vec3 ambient = skyAmb * (0.78 + 0.22 * N.z) * ao * ambShadow + groundBounce * max(0.0, -N.y) * ao * ambShadow;
			lit = albedo * (ambient + direct) + sunCol * rimS * sunShadow;
		}
		if (isWater > 0.04) {
			lit = shadeOceanSurface(albedo, N, isWater, sunShadow, ao, sunDir, sunCol, skyAmb, worldPx, screenPx, lit);
		}
		COLOR = finishSeaFrag(lit, albedo, cloudVal, worldPx, UV, FRAGCOORD.xy);
	}
}
