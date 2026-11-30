#include <common>
#include <fog_pars_fragment>
#include "common.glsl"
uniform float uTime, uGlow, uSeed, uGrow;
uniform float uActive, uVisited, uDim, uHover;   // eased 0..1 on the CPU, so state changes blend smoothly
uniform vec3 uSize, uBaseColor, uGlowColor, uActiveColor, uVisitedColor;
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;

void main() {
  vec3 N = normalize(vNormalW);
  vec3 toCam = cameraPosition - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.0001);

  // Lighting: a faint key light from above plus the visitor's "lantern" (light at the camera).
  vec3 L = normalize(vec3(0.35, 1.0, 0.5));
  float key = max(dot(N, L), 0.0);
  float lantern = max(dot(N, V), 0.0) * 1.6 / (1.0 + 0.3 * dist * dist);

  // Distance (in metres) to the nearest box edge on this face -> bevel lines.
  vec3 m = vLocal * vec3(uSize.x, uSize.y * uGrow, uSize.z);
  vec3 sz = vec3(uSize.x, uSize.y * uGrow, uSize.z);
  vec3 e = min(m, sz - m);
  float edgeDist = e.x + e.y + e.z - min(e.x, min(e.y, e.z)) - max(e.x, max(e.y, e.z));
  float edge = 1.0 - smoothstep(0.0, 0.035, edgeDist);

  // Brushed-metal streaks.
  float streak = 0.9 + 0.1 * hash11(floor(m.y * 70.0) + uSeed * 91.0);
  vec3 base = uBaseColor * (0.16 + 0.5 * key + lantern) * streak;

  // Frequency glow: hotter tables glow brighter and pulse faster.
  float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
  float pulse = 0.62 + 0.38 * sin(uTime * (1.0 + 4.5 * uGlow) + uSeed * 6.2831);
  float amt = (0.12 + uGlow) * pulse;
  vec3 glowCol = uGlowColor;

  amt = mix(amt, amt * 0.18, uDim);                        // dim: other cabinets during playback
  glowCol = mix(glowCol, uVisitedColor, uVisited);         // visited: soft green
  amt = max(amt, uVisited * 0.75);
  glowCol = mix(glowCol, uActiveColor, uActive);           // active: bright amber, fast heartbeat
  amt = mix(amt, 0.85 + 0.3 * sin(uTime * 5.0), uActive);
  amt += uHover * 0.35;

  vec3 col = base + glowCol * amt * (fres * 1.1 + edge * 1.0);
  // A thin glowing band at the base makes the cabinet read on the dark floor.
  col += glowCol * amt * 0.6 * (1.0 - smoothstep(0.0, 0.05, m.y));

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
