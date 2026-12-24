shader_type canvas_item;
render_mode unshaded, blend_disabled;

uniform sampler2D uTex : filter_linear, repeat_disable;
uniform vec2 uDir = vec2(0.001, 0.0);

void fragment() {
	vec3 acc = texture(uTex, UV).rgb * 0.227027;
	acc += texture(uTex, UV + uDir * 1.384615).rgb * 0.316216;
	acc += texture(uTex, UV - uDir * 1.384615).rgb * 0.316216;
	acc += texture(uTex, UV + uDir * 3.230769).rgb * 0.070270;
	acc += texture(uTex, UV - uDir * 3.230769).rgb * 0.070270;
	COLOR = vec4(acc, 1.0);
}
