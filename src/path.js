// The glowing floor path: a ribbon mesh rebuilt from a list of XZ waypoints, drawn with the chevron shader.
import * as THREE from 'three';
import { pathVertex, pathFragment } from './shaders.js';
import { COLORS } from './archive.js';

const WIDTH = 0.7;
const MAX_POINTS = 600;

export class FloorPath {
  constructor(stage) {
    this.positions = new Float32Array(MAX_POINTS * 2 * 3);
    this.dist = new Float32Array(MAX_POINTS * 2);
    this.side = new Float32Array(MAX_POINTS * 2);
    const index = [];
    for (let i = 0; i < MAX_POINTS - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aDist', new THREE.BufferAttribute(this.dist, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setIndex(index);
    this.geometry.setDrawRange(0, 0);

    const uniforms = THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uTotal: { value: 1 }, uOpacity: { value: 0 }, uColor: { value: COLORS.active.clone() } },
    ]);
    uniforms.uTime = stage.shared.uTime;
    this.material = new THREE.ShaderMaterial({
      vertexShader: pathVertex,
      fragmentShader: pathFragment,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    stage.scene.add(this.mesh);
    this.visible = false;
    this.points = [];
  }

  /** points: array of {x, z}. Resamples into a smooth ribbon. */
  setPoints(points) {
    this.points = points;
    if (!points || points.length < 2) {
      this.geometry.setDrawRange(0, 0);
      return;
    }
    // Smooth corners with a centripetal Catmull-Rom, then sample every ~20 cm.
    const curvePts = points.map((p) => new THREE.Vector3(p.x, 0, p.z));
    const curve = curvePts.length > 2 ? new THREE.CatmullRomCurve3(curvePts, false, 'centripetal') : new THREE.LineCurve3(curvePts[0], curvePts[1]);
    const len = curve.getLength();
    const n = Math.min(MAX_POINTS, Math.max(2, Math.ceil(len / 0.2) + 1));
    const samples = curve.getSpacedPoints(n - 1);
    const tangent = new THREE.Vector3();
    let d = 0;
    for (let i = 0; i < n; i++) {
      const p = samples[i];
      if (i > 0) d += p.distanceTo(samples[i - 1]);
      const a = samples[Math.max(0, i - 1)];
      const b = samples[Math.min(n - 1, i + 1)];
      tangent.subVectors(b, a).setY(0).normalize();
      const nx = -tangent.z * (WIDTH / 2);
      const nz = tangent.x * (WIDTH / 2);
      const o = i * 6;
      this.positions[o] = p.x + nx;
      this.positions[o + 1] = 0.025;
      this.positions[o + 2] = p.z + nz;
      this.positions[o + 3] = p.x - nx;
      this.positions[o + 4] = 0.025;
      this.positions[o + 5] = p.z - nz;
      this.dist[i * 2] = this.dist[i * 2 + 1] = d;
      this.side[i * 2] = -1;
      this.side[i * 2 + 1] = 1;
    }
    this.material.uniforms.uTotal.value = d;
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aDist.needsUpdate = true;
    this.geometry.attributes.aSide.needsUpdate = true;
    this.geometry.setDrawRange(0, (n - 1) * 6);
    this.length = d;
  }

  show(on) {
    this.visible = on;
  }

  update(dt) {
    const u = this.material.uniforms.uOpacity;
    u.value += ((this.visible ? 1 : 0) - u.value) * (1 - Math.exp(-dt * 5));
    this.mesh.visible = u.value > 0.01;
  }
}
