// Shared day/night sun direction, sun color & sky ambient lighting for sea shaders.
// Expects uniforms: uDawnMix, uDuskMix, uNightMix, uOvercastMix.

vec3 calcEastSunDir() {
	const vec3 dDay = vec3(0.757731, 0.338985, 0.558328);
	const vec3 dDawn = vec3(0.839664, 0.339864, 0.419832);
	float wDay = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
	return normalize(dDay * (wDay + 0.0001) + dDawn * uDawnMix);
}

vec3 calcWestSunDir() {
	const vec3 dDusk = vec3(-0.865521, 0.322054, 0.382440);
	const vec3 dNight = vec3(-0.483416, 0.523701, 0.704982);
	return normalize(dDusk * (uDuskMix + 0.0001) + dNight * uNightMix);
}

vec3 calcSunDir() {
	float wEast = max(0.0, 1.0 - uDuskMix - uNightMix);
	float wWest = uDuskMix + uNightMix;
	return wEast >= wWest ? calcEastSunDir() : calcWestSunDir();
}

vec3 calcEastSunCol() {
	float wDay = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
	float wEast = wDay + uDawnMix;
	vec3 c = vec3(1.06, 1.00, 0.90) * wDay + vec3(1.12, 0.70, 0.50) * uDawnMix;
	return mix(c, vec3(0.68, 0.74, 0.84) * wEast, uOvercastMix * 0.70);
}

vec3 calcWestSunCol() {
	float wWest = uDuskMix + uNightMix;
	vec3 c = vec3(1.24, 0.66, 0.30) * uDuskMix + vec3(0.26, 0.36, 0.56) * uNightMix;
	return mix(c, vec3(0.68, 0.74, 0.84) * wWest, uOvercastMix * 0.70);
}

vec3 calcSunCol() {
	return calcEastSunCol() + calcWestSunCol();
}

vec3 calcSkyAmb() {
	float wDay = max(0.0, 1.0 - uDawnMix - uDuskMix - uNightMix);
	vec3 c = vec3(0.32, 0.36, 0.43) * wDay
		+ vec3(0.26, 0.24, 0.39) * uDawnMix
		+ vec3(0.23, 0.18, 0.34) * uDuskMix
		+ vec3(0.11, 0.15, 0.25) * uNightMix;
	return mix(c, vec3(0.28, 0.33, 0.42), uOvercastMix * 0.65);
}
