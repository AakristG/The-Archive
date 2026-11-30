#include <common>
#include <fog_pars_fragment>
uniform float uTime, uSlide, uActive, uVisited, uDim, uGlow;
uniform vec3 uSize, uBaseColor, uGlowColor, uActiveColor, uVisitedColor;
varying vec3 vNormalW;
varying vec3 vObjNormal;
varying vec3 vWorldPos;
varying vec3 vLocal;

float sdRoundBox(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

void main() {
  vec3 N = normalize(vNormalW);
  vec3 toCam = cameraPosition - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 0.0001);
  float key = max(dot(N, normalize(vec3(0.35, 1.0, 0.5))), 0.0);
  float lantern = max(dot(N, V), 0.0) * 1.6 / (1.0 + 0.3 * dist * dist);
  vec3 base = uBaseColor * 1.15 * (0.16 + 0.5 * key + lantern);

  vec3 glowCol = mix(mix(uGlowColor, uVisitedColor, uVisited), uActiveColor, max(uActive, uSlide));
  float glow = mix(0.25 + 0.5 * uGlow, 0.08, uDim) + uSlide * 0.9 + uActive * 0.25;

  vec3 col = base;
  float front = step(0.5, vObjNormal.z);
  if (front > 0.5) {
    vec2 q = (vLocal.xy - vec2(0.5, 0.5)) * uSize.xy;           // metres from drawer-front centre
    float handle = 1.0 - smoothstep(0.0, 0.008, sdRoundBox(q - vec2(0.0, uSize.y * 0.12), vec2(0.16, 0.022), 0.02));
    float slot = sdRoundBox(q - vec2(0.0, -uSize.y * 0.18), vec2(0.11, 0.035), 0.005);
    float slotFill = 1.0 - smoothstep(0.0, 0.006, slot);
    float slotRim = (1.0 - smoothstep(0.0, 0.006, abs(slot))) * (1.0 - slotFill);
    float seam = 1.0 - smoothstep(0.0, 0.02, min(min(vLocal.x, 1.0 - vLocal.x) * uSize.x, min(vLocal.y, 1.0 - vLocal.y) * uSize.y));
    col = mix(col, vec3(0.62, 0.6, 0.55) * (0.3 + lantern), slotFill * 0.7);
    col += glowCol * glow * (handle * 0.9 + slotRim * 0.5 + seam * 0.6);
  } else {
    // Sides/top of the drawer only show when it is pulled out: give them a warm inner glow.
    col += uActiveColor * uSlide * 0.15;
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}
