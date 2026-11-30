#include <common>
#include <fog_pars_vertex>

uniform vec2 uSize;      // label width and height in metres
uniform vec3 uOffset;    // label centre on the cabinet front (cabinet space)
uniform float uGrow;     // 0..1 intro animation

varying vec2 vUv;

void main() {
  vUv = uv;

  // Scale and lift the label with the cabinet so it stays attached during grow-in.
  vec3 p = vec3(position.x * uSize.x, position.y * uSize.y, 0.0) + uOffset;
  p.y *= uGrow;

  vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
