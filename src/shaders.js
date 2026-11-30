// All custom GLSL lives here. Every material is a THREE.ShaderMaterial so the scene fog, tone mapping
// and colour space still apply (via three's shader chunks).
//
//   cabinet   vertex: scales a unit box by row-count-driven size (+ grow-in animation)
//             fragment: brushed metal, Fresnel edge glow, pulse by query frequency, dim/active/visited states
//   drawer    vertex: slide-out displacement along the cabinet's forward axis
//             fragment: procedural handle + card slot, seams glow when open
//   folder    vertex: rides the drawer and rises out of it on arrival; fragment: glowing manila folder
//   cable     fragment: pulse travelling along the FK cable using a time uniform, on during a JOIN
//   path      fragment: animated chevrons scrolling toward the next stop
//   points    sprites for dust motes and the "row particles" that run along an active cable

const COMMON = /* glsl */ `
float hash11(float p) { p = fract(p * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }
`;

export const cabinetVertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform vec3 uSize;     // width, height, depth in metres (height comes from the table's row count)
uniform float uGrow;    // 0..1 intro animation
varying vec3 vNormalW;
varying vec3 vWorldPos;
varying vec3 vLocal;    // 0..1 inside the box
void main() {
  vLocal = position + vec3(0.5, 0.0, 0.5);          // geometry is a unit box with its base at y = 0
  vec3 p = position * vec3(uSize.x, uSize.y * uGrow, uSize.z);
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorldPos = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);  // axis-aligned faces: non-uniform scale keeps normals valid
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

export const cabinetFragment = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
${COMMON}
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
  vec3 V = toCam / dist;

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
`;

export const drawerVertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform vec3 uSize;       // drawer box size in metres
uniform vec3 uOffset;     // drawer centre inside the cabinet (cabinet space)
uniform float uSlide;     // 0 = closed, 1 = fully open
uniform float uSlideDist;
uniform float uGrow;
varying vec3 vNormalW;
varying vec3 vObjNormal;
varying vec3 vWorldPos;
varying vec3 vLocal;
void main() {
  vLocal = position + 0.5;
  vObjNormal = normal;
  vec3 p = position * uSize + uOffset;
  p.z += uSlide * uSlideDist;      // slide-out displacement
  p.y *= uGrow;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorldPos = world.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 mvPosition = viewMatrix * world;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

export const drawerFragment = /* glsl */ `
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
  vec3 V = toCam / dist;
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
`;

export const folderVertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform vec3 uSize;
uniform vec3 uOffset;
uniform float uSlide, uSlideDist, uRise, uGrow;
varying vec2 vUv;
varying vec3 vObjNormal;
void main() {
  vUv = uv;
  vObjNormal = normal;
  vec3 p = position * uSize + uOffset;
  p.z += uSlide * uSlideDist;
  p.y += uRise * uSize.y * 0.85;   // the folder lifts out of the open drawer
  p.y *= uGrow;
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

export const folderFragment = /* glsl */ `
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
`;

export const cableVertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;                         // TubeGeometry: uv.x runs 0..1 along the cable
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

export const cableFragment = /* glsl */ `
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
`;

export const pathVertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute float aDist;   // metres travelled along the path
attribute float aSide;   // -1 .. 1 across the ribbon
varying float vDist;
varying float vSide;
void main() {
  vDist = aDist;
  vSide = aSide;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

export const pathFragment = /* glsl */ `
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
`;

export const pointsVertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
uniform float uTime, uSize, uPixelRatio, uDrift;
attribute float aSeed;
varying float vSeed;
void main() {
  vSeed = aSeed;
  vec3 p = position;
  p += uDrift * vec3(sin(uTime * 0.21 + aSeed * 40.0), sin(uTime * 0.17 + aSeed * 23.0) * 0.6, cos(uTime * 0.19 + aSeed * 31.0));
  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  gl_PointSize = uSize * uPixelRatio / max(0.1, -mvPosition.z);
  #include <fog_vertex>
}
`;

export const pointsFragment = /* glsl */ `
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
`;
