shader_type canvas_item;
render_mode unshaded, blend_mix;

uniform sampler2D uAlbTex : filter_linear, repeat_disable;
uniform sampler2D uNrmTex : filter_linear, repeat_disable;
uniform float uEntityMode = 0.0;

void fragment() {
	float a = textureLod(uAlbTex, UV, 0.0).a;
	if (a < 0.5) discard;
	float h = 0.78;
	if (uEntityMode < 0.5) {
		h = max(textureLod(uNrmTex, UV, 0.0).a, 0.52);
	} else if (uEntityMode > 2.5 && uEntityMode < 3.5) {
		h = clamp(textureLod(uNrmTex, UV, 0.0).a, 0.50, 0.90);
	}
	COLOR = vec4(h, 0.0, 0.0, 1.0);
}
