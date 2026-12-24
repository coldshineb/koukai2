shader_type canvas_item;
render_mode unshaded, blend_disabled;

uniform sampler2D uLitTex : filter_linear, repeat_disable;

void fragment() {
	vec3 c = texture(uLitTex, UV).rgb * 2.0;
	float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
	float soft = smoothstep(1.06, 1.65, lum);
	COLOR = vec4(c * soft * 0.5, 1.0);
}
