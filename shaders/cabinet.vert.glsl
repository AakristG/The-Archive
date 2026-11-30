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
