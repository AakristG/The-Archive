#include <common>
#include <fog_pars_fragment>

uniform sampler2D uMap;
uniform float uTime;
uniform float uGlow;
uniform float uActive;
uniform float uVisited;
uniform float uDim;
uniform float uHover;
uniform vec3 uGlowColor;
uniform vec3 uActiveColor;
uniform vec3 uVisitedColor;

varying vec2 vUv;

void main() {
  vec3 texColor = texture2D(uMap, vUv).rgb;

  // State tint for the emissive border around the label card.
  vec3 accent = mix(uGlowColor, uVisitedColor, uVisited);
  accent = mix(accent, uActiveColor, uActive);

  // Keep the paper face below the bloom threshold so the table name stays sharp even when active.
  float pulse = 0.9 + 0.1 * sin(uTime * (1.2 + 3.5 * uGlow));
  float brightness = 0.34 + 0.08 * uGlow * pulse + 0.10 * uActive + 0.06 * uVisited + 0.08 * uHover;
  brightness *= mix(1.0, 0.45, uDim);

  // Thin emissive border that responds to query frequency and playback state.
  float edgeX = min(vUv.x, 1.0 - vUv.x);
  float edgeY = min(vUv.y, 1.0 - vUv.y);
  float border = 1.0 - smoothstep(0.015, 0.04, min(edgeX, edgeY * 0.3));
  float borderGlow = (0.25 + 0.55 * uGlow + 0.9 * uActive + 0.5 * uVisited + 0.4 * uHover) * mix(1.0, 0.2, uDim);

  vec3 col = texColor * brightness + accent * border * borderGlow;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
