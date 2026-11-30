#include <common>
#include <fog_pars_fragment>
uniform float uTime, uTotal, uOpacity;
uniform vec3 uColor;
varying float vDist;
varying float vSide;
void main() {
  const float spacing = 0.9;
  // Chevrons: tip at the centre line points toward the destination; the pattern scrolls forward.
  float f = fract(vDist / spacing + abs(vSide) * 0.45 - uTime * 1.4);
  float chevron = smoothstep(0.0, 0.05, f) * (1.0 - smoothstep(0.22, 0.3, f));
  float rails = smoothstep(0.82, 0.95, abs(vSide)) * (1.0 - smoothstep(0.97, 1.0, abs(vSide)));
  float fadeStart = smoothstep(0.0, 1.2, vDist);
  float fadeEnd = 1.0 - smoothstep(uTotal - 0.6, uTotal, vDist);
  float a = (chevron * 0.9 + rails * 0.35 + 0.06) * fadeStart * fadeEnd * uOpacity;
  gl_FragColor = vec4(uColor * a * 1.6, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
