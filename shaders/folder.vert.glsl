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
