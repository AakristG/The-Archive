#include <common>
#include <fog_pars_fragment>
uniform float uTime, uRise;
uniform vec3 uActiveColor;
varying vec2 vUv;
varying vec3 vObjNormal;
void main() {
  vec3 manila = vec3(0.95, 0.78, 0.45);
  // "Typed lines" on the folder face.
  float lines = step(0.55, fract(vUv.y * 9.0)) * step(0.12, vUv.x) * step(vUv.x, 0.88) * step(vUv.y, 0.8);
  float edge = 1.0 - smoothstep(0.0, 0.05, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
  float shimmer = 0.85 + 0.15 * sin(uTime * 6.0 + vUv.y * 12.0);
  vec3 col = manila * (0.18 + 0.4 * uRise) * (1.0 - lines * 0.45);
  col += uActiveColor * (edge * 0.9 + 0.12) * uRise * shimmer;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
