#include <common>
#include <fog_pars_fragment>
uniform vec3 uColor;
uniform float uOpacity, uTime;
varying float vSeed;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = (1.0 - smoothstep(0.1, 0.5, d)) * uOpacity * (0.6 + 0.4 * sin(uTime * 2.0 + vSeed * 50.0));
  gl_FragColor = vec4(uColor * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
