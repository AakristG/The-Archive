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
