shader_type canvas_item;
render_mode unshaded, blend_disabled;

uniform sampler2D uGroundMapTex : filter_nearest, repeat_disable;
uniform sampler2D uGroundAtlas : filter_linear_mipmap, repeat_disable;
uniform sampler2D uGroundNrmTex : filter_linear_mipmap, repeat_disable;
uniform sampler2D uNoiseTex : filter_linear, repeat_enable;
uniform sampler2D uShadowTex : filter_linear, repeat_disable;
uniform float uUseShadowTex = 0.0;
uniform vec2 uViewSize = vec2(1280.0, 720.0);
uniform vec2 uCamPx = vec2(0.0, 0.0);
uniform vec2 uMapSize = vec2(96.0, 96.0);
uniform float uTilePx = 32.0;
uniform float uPortStyle = 0.0;
uniform float uTimeSec = 0.0;
uniform float uAtmosphereLevel = 2.0;
uniform float uSimpleWater = 0.0;

uniform float uNightMix = 0.0;
uniform float uDawnMix = 0.0;
uniform float uDuskMix = 0.0;
uniform float uOvercastMix = 0.0;
uniform vec2 uHeroUv = vec2(0.5, 0.5);
uniform float uDirectFinal = 0.0;
uniform float uFade = 1.0;
uniform float uVignetteStrength = 0.42;

const float TAU_C = 6.28318530718;
const float INV_TAU_C = 0.15915494309;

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

float hash21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

void evalProcHarborWater(vec2 tc, out vec3 alb, out vec3 nrm) {
	float d1 = sin(tc.x * 1.15 + cos(tc.y * 0.95) * 1.3) * 0.5 + 0.5;
	float d2 = cos(tc.x * 0.48 - tc.y * 0.62) * 0.5 + 0.5;
	alb = mix(vec3(0.042, 0.195, 0.455), vec3(0.072, 0.275, 0.565), d1 * 0.55 + d2 * 0.45);
	nrm = vec3(0.5, 0.5, 1.0);
}

vec3 evalWaveNormal(vec2 worldPx, float t) {
	vec2 uv1 = worldPx * (1.0 / 224.0) + vec2(t * 0.014, t * 0.009);
	vec2 uv2 = worldPx * (1.0 / 120.0) + vec2(-t * 0.017, t * 0.020);
	vec2 g1 = texture(uNoiseTex, uv1).ba - 0.5;
	vec2 g2 = texture(uNoiseTex, uv2).ba - 0.5;
	float p1 = fract(worldPx.x * (0.060 * INV_TAU_C) + worldPx.y * (0.020 * INV_TAU_C) + fract(t * 0.16)) * TAU_C;
	float p2 = fract(worldPx.x * (-0.036 * INV_TAU_C) + worldPx.y * (0.052 * INV_TAU_C) - fract(t * 0.19)) * TAU_C;
	vec2 grad = g1 * 0.18 + g2 * 0.11 + vec2(cos(p1) * 0.026 - cos(p2) * 0.020, cos(p1) * 0.010 + cos(p2) * 0.024);
	return normalize(vec3(-grad.x, -grad.y, 1.0));
}

vec3 evalWaveNormalSimple(vec2 worldPx, float t) {
	float p1 = fract(worldPx.x * (0.060 * INV_TAU_C) + worldPx.y * (0.020 * INV_TAU_C) + fract(t * 0.16)) * TAU_C;
	float p2 = fract(worldPx.x * (-0.036 * INV_TAU_C) + worldPx.y * (0.052 * INV_TAU_C) - fract(t * 0.19)) * TAU_C;
	float gx = cos(p1) * 0.030 - cos(p2) * 0.022;
	float gy = cos(p1) * 0.012 + cos(p2) * 0.028;
	return normalize(vec3(-gx * 0.90, -gy * 0.90, 1.0));
}

void fragment() {
	vec2 screenPx = UV * uViewSize;
	vec2 worldPx = screenPx + uCamPx;
	vec2 tileCoord = worldPx / max(uTilePx, 1.0);

	vec2 gp = tileCoord - 0.5;
	ivec2 gi0 = ivec2(floor(gp));
	vec2 gf = fract(gp);
	float wx[4];
	float wy[4];
	for (int k = 0; k < 4; k++) {
		float fk = float(k - 1);
		wx[k] = smoothstep(2.0, 0.0, abs(fk - gf.x));
		wy[k] = smoothstep(2.0, 0.0, abs(fk - gf.y));
	}
	float wW = 0.0;
	float wG = 0.0;
	float wS = 0.0;
	float wR = 0.0;
	float wTot = 0.0;
	for (int dy = 0; dy < 4; dy++) {
		float wyv = wy[dy];
		int my = clamp(gi0.y + dy - 1, 0, int(uMapSize.y) - 1);
		for (int dx = 0; dx < 4; dx++) {
			float gw = wx[dx] * wyv;
			int mx = clamp(gi0.x + dx - 1, 0, int(uMapSize.x) - 1);
			int g = int(round(texelFetch(uGroundMapTex, ivec2(mx, my), 0).r * 255.0));
			wTot += gw;
			if (g == 0) wW += gw;
			else if (g == 1) wG += gw;
			else if (g == 2) wS += gw;
			else wR += gw;
		}
	}
	wW /= max(wTot, 0.0001);

	vec3 baseCol;
	vec3 nrmEnc;
	float isWater = 0.0;
	float specStr = 0.08;

	if (wW < 0.992) {
		float landSum = max(0.001, (wG + wS + wR));
		float nG = wG / landSum;
		float nS = wS / landSum;
		float nR = wR / landSum;

		float edgeNoise = sin(tileCoord.x * 6.5 + cos(tileCoord.y * 5.9) * 1.6) * 0.09
						+ sin(tileCoord.x * 16.3 - tileCoord.y * 14.9) * 0.05;
		float rSharpen = smoothstep(0.34, 0.64, nR + edgeNoise * 0.35);
		float gsSum = max(0.001, nG + nS);
		float gVsS = smoothstep(0.18, 0.82, (nG / gsSum) + edgeNoise * 1.15);

		bool needCobble = rSharpen > 0.001;
		bool needGS = rSharpen < 0.999;
		bool needGrass = needGS && gVsS > 0.001;
		bool needSand = needGS && gVsS < 0.999;

		vec2 tcLand = tileCoord / 4.2;
		vec2 gdx = dFdx(tcLand) * 0.5;
		vec2 gdy = dFdy(tcLand) * 0.5;
		vec2 pLocal = clamp(fract(tcLand) * 0.5, vec2(0.008), vec2(0.492));

		vec2 tcLand2 = vec2(tileCoord.x * 0.8 + tileCoord.y * 0.6, -tileCoord.x * 0.6 + tileCoord.y * 0.8) / 5.7 + vec2(0.37, 0.71);
		vec2 gdx2 = dFdx(tcLand2) * 0.5;
		vec2 gdy2 = dFdy(tcLand2) * 0.5;
		vec2 pLocal2 = clamp(fract(tcLand2) * 0.5, vec2(0.008), vec2(0.492));

		vec3 cGrass = vec3(0.0);
		vec3 nGrass = vec3(0.5, 0.5, 1.0);
		if (needGrass) {
			vec2 qGrass = (uPortStyle < 1.5) ? vec2(0.0, 0.0) : vec2(0.5, 0.0);
			cGrass = mix(
				textureGrad(uGroundAtlas, qGrass + pLocal, gdx, gdy).rgb,
				textureGrad(uGroundAtlas, qGrass + pLocal2, gdx2, gdy2).rgb,
				0.42
			);
			cGrass *= 1.0 + sin(tileCoord.x * 0.55 + tileCoord.y * 0.42) * cos(tileCoord.x * 0.27 - tileCoord.y * 0.61) * 0.045;
			if (uPortStyle < 0.5) cGrass *= vec3(1.03, 1.01, 0.93);
			else if (abs(uPortStyle - 1.0) < 0.4) cGrass *= vec3(0.92, 1.01, 1.04);
			else if (abs(uPortStyle - 2.0) < 0.4) cGrass *= vec3(1.06, 0.99, 0.88);
			else if (abs(uPortStyle - 3.0) < 0.4 || abs(uPortStyle - 4.0) < 0.4) cGrass *= vec3(0.97, 1.06, 0.92);
			else if (abs(uPortStyle - 5.0) < 0.4) cGrass *= vec3(0.95, 1.03, 0.98);
			nGrass = textureGrad(uGroundNrmTex, qGrass + pLocal, gdx, gdy).rgb;
		}

		vec2 tcCobble = tileCoord / 2.35;
		vec2 gcdx = dFdx(tcCobble) * 0.5;
		vec2 gcdy = dFdy(tcCobble) * 0.5;
		vec3 cCobble = vec3(0.0);
		vec3 nCobble = vec3(0.5, 0.5, 1.0);
		if (needCobble) {
			vec2 pCobble = clamp(fract(tcCobble) * 0.5, vec2(0.008), vec2(0.492));
			vec2 pMacro = clamp(fract(tileCoord * 0.11 + vec2(0.31, 0.67)) * 0.5, vec2(0.008), vec2(0.492));
			vec2 qCobble = vec2(0.0, 0.5);
			cCobble = textureGrad(uGroundAtlas, qCobble + pCobble, gcdx, gcdy).rgb;
			vec3 cCobbleM = textureGrad(uGroundAtlas, qCobble + pMacro, gdx * 0.4, gdy * 0.4).rgb;
			cCobble *= (0.94 + 0.12 * dot(cCobbleM, vec3(0.333)));
			if (abs(uPortStyle - 1.0) < 0.4 || abs(uPortStyle - 4.0) < 0.4 || abs(uPortStyle - 5.0) < 0.4) {
				cCobble *= vec3(0.84, 0.87, 0.93);
			}
			nCobble = textureGrad(uGroundNrmTex, qCobble + pCobble, gcdx, gcdy).rgb;
		}

		vec3 cSand = vec3(0.0);
		vec3 nSand = vec3(0.5, 0.5, 1.0);
		if (needSand) {
			vec2 qSand = vec2(0.5, 0.5);
			cSand = mix(
				textureGrad(uGroundAtlas, qSand + pLocal, gdx, gdy).rgb,
				textureGrad(uGroundAtlas, qSand + pLocal2, gdx2, gdy2).rgb,
				0.38
			);
			if (abs(uPortStyle - 1.0) < 0.4) cSand *= vec3(0.95, 0.97, 1.01);
			else if (uPortStyle < 0.5 || abs(uPortStyle - 2.0) < 0.4) cSand *= vec3(1.04, 0.99, 0.91);
			nSand = textureGrad(uGroundNrmTex, qSand + pLocal, gdx, gdy).rgb;
		}

		vec3 baseGS = mix(cSand, cGrass, gVsS);
		vec3 nrmGS = mix(nSand, nGrass, gVsS);
		float roadCrease = 1.0 - smoothstep(0.0, 0.25, abs(rSharpen - 0.5)) * 0.12 * step(0.02, rSharpen) * step(rSharpen, 0.98);
		vec3 landCol = mix(baseGS, cCobble, rSharpen) * roadCrease;
		vec3 landNrm = normalize(mix(nrmGS, nCobble, rSharpen) * 2.0 - 1.0) * 0.5 + 0.5;
		float landSpec = mix(mix(0.09, 0.04, gVsS), 0.18, rSharpen);

		if (wW > 0.008) {
			vec3 wAlb;
			vec3 wNrmEnc;
			evalProcHarborWater(tileCoord, wAlb, wNrmEnc);
			float coastNoise = sin(tileCoord.x * 3.1 + cos(tileCoord.y * 2.7)) * 0.08
							 + cos(tileCoord.x * 7.3 - tileCoord.y * 6.9) * 0.04;
			bool isQuayWall = (rSharpen > 0.58);
			float shoreMix = isQuayWall
				? smoothstep(0.42, 0.58, wW + coastNoise * 0.25)
				: smoothstep(0.18, 0.82, wW + coastNoise);
			float wallLip = isQuayWall ? (1.0 - smoothstep(0.0, 0.14, abs(wW - 0.50)) * 0.24) : 1.0;
			baseCol = mix(landCol * wallLip, wAlb, shoreMix);
			nrmEnc = mix(landNrm, wNrmEnc, shoreMix);
			isWater = shoreMix;
			specStr = mix(landSpec, 0.08, shoreMix);
		} else {
			baseCol = landCol;
			nrmEnc = landNrm;
			specStr = landSpec;
		}
	} else {
		evalProcHarborWater(tileCoord, baseCol, nrmEnc);
		isWater = 1.0;
	}

	vec3 N = normalize(nrmEnc * 2.0 - 1.0);
	vec3 sunDir = calcSunDir();
	vec3 sunCol = calcSunCol();
	vec3 skyAmb = calcSkyAmb();
	vec3 viewDir = normalize(vec3(0.0, -0.25, 1.0));
	vec3 albedo = pow(max(baseCol, vec3(0.001)), vec3(1.18));

	if (uSimpleWater < 0.5 && isWater < 0.30) {
		if (specStr >= 0.135) {
			vec2 slabSize = vec2(22.0, 14.0);
			float rowId = floor(worldPx.y / slabSize.y);
			vec2 cellUv = vec2(mod(worldPx.x + mod(rowId, 2.0) * slabSize.x * 0.5, slabSize.x) / slabSize.x, mod(worldPx.y, slabSize.y) / slabSize.y);
			float colId = floor((worldPx.x + mod(rowId, 2.0) * slabSize.x * 0.5) / slabSize.x);
			float slabRnd = hash21(vec2(colId, rowId));
			float dEdge = min(min(cellUv.x, 1.0 - cellUv.x) * slabSize.x, min(cellUv.y, 1.0 - cellUv.y) * slabSize.y);
			float mortar = 1.0 - smoothstep(0.6, 2.1, dEdge);
			vec2 bevelDir = vec2(
				cellUv.x < 0.12 ? -1.0 : (cellUv.x > 0.88 ? 1.0 : 0.0),
				cellUv.y < 0.16 ? 1.0 : (cellUv.y > 0.84 ? -1.0 : 0.0)
			);
			N = normalize(N + vec3(bevelDir * (1.0 - mortar) * 0.12, 0.0));
			vec2 sg = texture(uNoiseTex, worldPx * 0.008).rg;
			vec3 stoneCol = albedo * mix(vec3(0.93, 0.92, 0.90), vec3(1.06, 1.04, 1.01), slabRnd) * (0.94 + 0.12 * (sg.r * 0.65 + sg.g * 0.35));
			albedo = mix(albedo, mix(stoneCol, stoneCol * 0.62, mortar * 0.55), 0.82);
		} else if (specStr < 0.065) {
			float isGreenLawn = smoothstep(0.015, 0.085, baseCol.g - baseCol.r * 0.96);
			if (isGreenLawn > 0.02) {
				vec2 nGrass = texture(uNoiseTex, worldPx * 0.0045).rg;
				float glade = smoothstep(0.28, 0.72, texture(uNoiseTex, worldPx * 0.0009).r);
				float grassShade = mix(0.84, 1.12, clamp(nGrass.r * 0.52 + nGrass.g * 0.32 + glade * 0.28, 0.0, 1.0));
				albedo = mix(albedo, albedo * grassShade * vec3(0.95, 1.02, 0.90), isGreenLawn * 0.78);
			}
		} else {
			vec2 nSand = texture(uNoiseTex, worldPx * vec2(0.0028, 0.0068)).rg;
			albedo = mix(albedo, albedo * mix(0.94, 1.05, nSand.r * 0.68 + nSand.g * 0.32), 0.45);
		}
	}

	vec2 shAo = uUseShadowTex > 0.5 ? texture(uShadowTex, UV).rg : vec2(1.0);
	float sunShadow = shAo.r;
	float ao = shAo.g;
	float ambShadow = mix(0.66, 1.0, sunShadow);

	vec3 lit = vec3(0.0);
	if (isWater < 0.96) {
		float ndotlS = max(dot(N, sunDir), 0.0);
		float rimS = pow(1.0 - max(dot(N, viewDir), 0.0), 2.2) * (0.14 + 0.18 * uDuskMix + 0.12 * uDawnMix);
		vec3 halfVecS = normalize(sunDir + viewDir);
		float spec = pow(max(dot(N, halfVecS), 0.0), mix(12.0, 44.0, specStr)) * specStr * 0.45;
		vec3 direct = sunCol * (ndotlS * 0.95 + spec) * sunShadow;
		vec3 groundBounce = vec3(0.08, 0.06, 0.04) * (1.0 - uNightMix * 0.88);
		vec3 ambient = skyAmb * (0.78 + 0.22 * N.z) * ao * ambShadow + groundBounce * max(0.0, -N.y) * ao * ambShadow;
		lit = albedo * (ambient + direct) + sunCol * rimS * sunShadow;
	}

	if (isWater > 0.04) {
		vec3 wN = uSimpleWater > 0.5 ? evalWaveNormalSimple(worldPx, uTimeSec) : evalWaveNormal(worldPx, uTimeSec);
		vec3 surfN = normalize(mix(N, wN, 0.92));
		float deepMask = smoothstep(0.45, 0.95, isWater);
		vec3 oceanAlbedo = mix(albedo, vec3(0.032, 0.165, 0.42), deepMask * 0.62);
		if (isWater < 0.86) {
			float wJitter = 0.0;
			if (uSimpleWater < 0.5) {
				vec2 jv = texture(uNoiseTex, worldPx * 0.0035).rg;
				wJitter = jv.r * 0.65 + jv.g * 0.35;
			}
			float surfWave = sin(isWater * 20.0 + uTimeSec * 2.0 + wJitter * 2.6);
			float shoreEnv = smoothstep(0.04, 0.24, isWater) * (1.0 - smoothstep(0.38, 0.80, isWater));
			float dShore = (isWater - 0.22) * 6.0;
			float shoreLine = max(0.0, 1.0 - dShore * dShore) * smoothstep(0.15, 0.90, sin(isWater * 38.0 - uTimeSec * 2.6 + wJitter * 3.2)) * 0.34;
			float surfFoam = max(smoothstep(0.38, 0.92, surfWave) * shoreEnv * 0.48, shoreLine);
			float shelfTint = smoothstep(0.04, 0.36, isWater) * (1.0 - smoothstep(0.38, 0.82, isWater));
			oceanAlbedo = mix(oceanAlbedo, vec3(0.10, 0.44, 0.60), shelfTint * 0.52);
			oceanAlbedo = mix(oceanAlbedo, vec3(0.84, 0.94, 0.98), surfFoam * (1.0 - uNightMix * 0.45));
		}

		float wDayRefl = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
		vec3 skyRefl = vec3(0.26, 0.56, 0.90) * wDayRefl
			+ vec3(0.92, 0.52, 0.34) * uDuskMix
			+ vec3(0.84, 0.62, 0.70) * uDawnMix
			+ vec3(0.045, 0.085, 0.19) * uNightMix;
		skyRefl = mix(skyRefl, vec3(0.22, 0.28, 0.36), uOvercastMix * 0.75);

		vec3 waterLightDir = normalize(vec3(sunDir.x * 0.75, 0.72, 0.42));
		vec3 waterHalf = normalize(waterLightDir + vec3(0.0, -0.35, 1.0));
		float specBase = max(dot(wN, waterHalf), 0.0);
		float sparkle = pow(specBase, 220.0) * 3.2;
		float waveCrest = smoothstep(0.92, 0.995, specBase) * 0.45;
		float glintScale = mix(0.85, 0.42, uNightMix) * (1.0 - 0.75 * uOvercastMix);

		float ndotl = max(dot(surfN, sunDir), 0.0);
		float fresnel = pow(1.0 - max(dot(surfN, viewDir), 0.0), 2.6) * 0.42 + 0.14;
		float waterAmbOcc = mix(0.62, 1.0, sunShadow);
		vec3 waterBase = oceanAlbedo * (skyAmb * 1.25 * waterAmbOcc + sunCol * ndotl * 0.68 * sunShadow) * ao;
		vec3 waterLit = mix(waterBase, skyRefl * mix(0.72, 1.0, sunShadow), fresnel) + sunCol * (sparkle + waveCrest) * glintScale * sunShadow;
		lit = mix(lit, waterLit, smoothstep(0.06, 0.68, isWater));
	}

	float lanternPhase = uNightMix + uDuskMix * 0.52 + uDawnMix * 0.25;
	if (lanternPhase > 0.02) {
		vec2 dHero = (UV - uHeroUv) * vec2(uViewSize.x / max(uViewSize.y, 1.0), 1.0);
		float heroGlow = exp(-dot(dHero, dHero) * 32.0) * (uNightMix * 0.92 + uDuskMix * 0.25);
		lit += albedo * vec3(1.25, 0.84, 0.44) * heroGlow;
	}

	if (uAtmosphereLevel > 1.5 && uNightMix < 0.85 && uOvercastMix < 0.8) {
		float cornerMask = smoothstep(0.0, 0.85, 1.0 - UV.y) * smoothstep(1.0, 0.1, UV.x);
		if (cornerMask > 0.001) {
			float rayCoord = (UV.x * 0.72 + UV.y * 0.55) * 9.0 - uTimeSec * 0.14;
			float shafts = pow(max(0.0, sin(rayCoord) * 0.5 + 0.5), 3.0) * texture(uNoiseTex, vec2(rayCoord * 0.05, uTimeSec * 0.01)).r;
			lit += mix(vec3(0.42, 0.36, 0.24), vec3(0.65, 0.36, 0.16), uDuskMix) * shafts * cornerMask * (0.06 - 0.04 * uNightMix);
		}
	}

	if (uAtmosphereLevel > 1.5) {
		vec2 pCoord = vec2(UV.x, 1.0 - UV.y) * vec2(12.0, 7.0) + vec2(uTimeSec * 0.10, -uTimeSec * 0.06);
		vec2 cell = floor(pCoord);
		vec2 fcell = fract(pCoord);
		float rnd = hash21(cell);
		if (rnd > 0.89) {
			vec2 center = vec2(0.5) + 0.26 * vec2(sin(uTimeSec * 0.85 + rnd * 25.0), cos(uTimeSec * 0.65 + rnd * 19.0));
			float mote = smoothstep(0.075, 0.0, length(fcell - center)) * (0.35 + 0.65 * sin(uTimeSec * 2.0 + rnd * 30.0));
			vec3 moteCol = mix(vec3(1.10, 0.92, 0.58), vec3(1.30, 0.76, 0.26), uNightMix + uDuskMix * 0.5);
			lit += moteCol * mote * (0.12 + 0.30 * (uNightMix + uDuskMix));
		}
	}

	if (uPortStyle > 0.5) {
		vec3 styleFog = abs(uPortStyle - 1.0) < 0.4 ? vec3(0.58, 0.68, 0.78)
			: abs(uPortStyle - 2.0) < 0.4 ? vec3(0.82, 0.68, 0.48)
			: (abs(uPortStyle - 3.0) < 0.4 || abs(uPortStyle - 4.0) < 0.4) ? vec3(0.56, 0.74, 0.76)
			: vec3(0.64, 0.72, 0.78);
		float fogAmt = smoothstep(0.70, 1.0, 1.0 - UV.y) * 0.045 * (1.0 - uNightMix * 0.65);
		lit = mix(lit, styleFog, fogAmt);
	}

	COLOR = vec4(packFinalColor(lit, UV, FRAGCOORD.xy), 1.0);
}
