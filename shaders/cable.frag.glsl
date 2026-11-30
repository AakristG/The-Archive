#include <common>
#include <fog_pars_fragment>
uniform float uTime, uActive, uVisited, uDim, uDir, uGlow;
uniform vec3 uColor, uActiveColor, uVisitedColor;
varying vec2 vUv;
void main() {
  float x = uDir > 0.0 ? vUv.x : 1.0 - vUv.x;          // 0 at the cabinet we came from
  float idle = 0.55 + 0.45 * sin(vUv.x * 30.0 - uTime * 1.2);
  vec3 col = mix(uColor, uVisitedColor, uVisited) * (0.25 + 0.6 * uGlow + uVisited * 0.5) * idle;
  col *= mix(1.0, 0.25, uDim);

  // JOIN pulse: evenly spaced bands plus one bright "packet" travelling from source to destination.
  float ph = fract(x * 4.0 - uTime * 1.1);
  float bands = smoothstep(0.0, 0.06, ph) * (1.0 - smoothstep(0.06, 0.32, ph));
  float head = fract(uTime * 0.5);
  float packet = exp(-pow((x - head) * 12.0, 2.0));
  col += uActiveColor * uActive * (0.45 + bands * 1.6 + packet * 4.0);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
