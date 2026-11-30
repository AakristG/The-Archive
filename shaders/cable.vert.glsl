#include <common>
#include <fog_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;                         // TubeGeometry: uv.x runs 0..1 along the cable
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
