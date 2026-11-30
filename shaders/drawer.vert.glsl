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
