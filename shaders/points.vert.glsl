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
