// Turns the data model into the room's contents: one cabinet per table, one cable per foreign key.
import * as THREE from 'three';
import {
  cabinetVertex, cabinetFragment, drawerVertex, drawerFragment, folderVertex, folderFragment,
  labelVertex, labelFragment, cableVertex, cableFragment, pointsVertex, pointsFragment,
} from './shaders.js';

export const COLORS = {
  base: new THREE.Color(0x2a3140),
  glow: new THREE.Color(0x4fc8ff),
  active: new THREE.Color(0xffb13d),
  visited: new THREE.Color(0x5cf2b0),
  cable: new THREE.Color(0x3fa9e6),
};

const CAB_DEPTH = 1.0;
const MIN_H = 1.4;
const MAX_H = 4.0;
const LABEL_BAND = 0.42;
const SLIDE_DIST = 0.62;

const ease = (cur, target, dt, rate = 6) => cur + (target - cur) * (1 - Math.exp(-dt * rate));

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967295;
}

/** Hand-tuned positions from the schema when present, otherwise a tidy grid with aisles. */
export function layoutTables(model) {
  const missing = model.tables.filter((t) => !t.position);
  const cols = Math.max(1, Math.ceil(Math.sqrt(missing.length * 1.5)));
  const placed = new Map();
  missing.forEach((t, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    const nRows = Math.ceil(missing.length / cols);
    placed.set(t.name, [(c - (cols - 1) / 2) * 8, (r - (nRows - 1) / 2) * -8, 0]);
  });
  for (const t of model.tables) {
    if (t.position) placed.set(t.name, [t.position[0], t.position[1], t.position[2] || 0]);
  }
  return placed;
}

function heightFor(model, rows) {
  const lo = Math.log10(Math.max(1, model.minRows));
  const hi = Math.log10(Math.max(1, model.maxRows));
  const k = hi - lo < 1e-6 ? 0.5 : (Math.log10(Math.max(1, rows)) - lo) / (hi - lo);
  return MIN_H + k * (MAX_H - MIN_H);
}

function formatRows(n) {
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M rows`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k rows`;
  return `${n} rows`;
}

function labelTexture(name, rows) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#e9dcc0';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#6b5a3a';
  g.lineWidth = 6;
  g.strokeRect(6, 6, 500, 116);
  g.fillStyle = '#231c10';
  let size = 54;
  g.font = `700 ${size}px "Courier New", monospace`;
  const label = name.toUpperCase();
  while (g.measureText(label).width > 470 && size > 20) {
    size -= 2;
    g.font = `700 ${size}px "Courier New", monospace`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 256, 54);
  g.font = '500 24px "Courier New", monospace';
  g.fillStyle = '#5a4a2c';
  g.fillText(formatRows(rows), 256, 100);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function fogUniforms(extra) {
  return THREE.UniformsUtils.merge([THREE.UniformsLib.fog, extra]);
}

class Cabinet {
  constructor(table, model, placement, shared, assets) {
    this.table = table;
    this.name = table.name;
    const [x, z, ry] = placement;
    const h = heightFor(model, table.rowCount);
    const w = 1.25 + Math.min(table.columns.length, 14) * 0.035;
    this.size = new THREE.Vector3(w, h, CAB_DEPTH);
    this.group = new THREE.Group();
    this.group.position.set(x, 0, z);
    this.group.rotation.y = ry;
    this.group.name = `cabinet:${table.name}`;
    this.targets = { active: 0, visited: 0, dim: 0, hover: 0 };
    this.grow = 0;
    this.growDelay = 0.15 + hashString(table.name) * 0.6;

    const seed = hashString(table.name + '#');
    this.uniforms = fogUniforms({
      uSize: { value: this.size.clone() },
      uGrow: { value: 0 },
      uGlow: { value: table.freq },
      uSeed: { value: seed },
      uActive: { value: 0 },
      uVisited: { value: 0 },
      uDim: { value: 0 },
      uHover: { value: 0 },
      uBaseColor: { value: COLORS.base },
      uGlowColor: { value: COLORS.glow },
      uActiveColor: { value: COLORS.active },
      uVisitedColor: { value: COLORS.visited },
    });
    this.uniforms.uTime = shared.uTime;
    const bodyMat = new THREE.ShaderMaterial({ vertexShader: cabinetVertex, fragmentShader: cabinetFragment, uniforms: this.uniforms, fog: true });
    this.body = new THREE.Mesh(assets.unitBoxBase, bodyMat);
    this.body.frustumCulled = false; // real size only exists in the vertex shader
    this.body.visible = false;
    this.group.add(this.body);

    // Drawers: count and size follow the cabinet height (row count).
    const usable = h - LABEL_BAND - 0.12;
    const n = Math.max(2, Math.min(6, Math.round(usable / 0.55)));
    const dh = usable / n;
    this.drawers = [];
    for (let i = 0; i < n; i++) {
      const cy = 0.12 + dh * (n - i - 0.5); // top drawer first
      const dSize = new THREE.Vector3(w - 0.12, dh - 0.05, CAB_DEPTH * 0.9);
      const dOffset = new THREE.Vector3(0, cy, CAB_DEPTH / 2 - dSize.z / 2 + 0.012);
      const slide = { value: 0 };
      const du = fogUniforms({
        uSize: { value: dSize },
        uOffset: { value: dOffset },
        uSlideDist: { value: SLIDE_DIST },
        uBaseColor: { value: COLORS.base },
        uGlowColor: { value: COLORS.glow },
        uActiveColor: { value: COLORS.active },
        uVisitedColor: { value: COLORS.visited },
      });
      Object.assign(du, {
        uTime: shared.uTime, uSlide: slide, uGrow: this.uniforms.uGrow, uGlow: this.uniforms.uGlow,
        uActive: this.uniforms.uActive, uVisited: this.uniforms.uVisited, uDim: this.uniforms.uDim,
      });
      const drawer = new THREE.Mesh(assets.unitBox, new THREE.ShaderMaterial({ vertexShader: drawerVertex, fragmentShader: drawerFragment, uniforms: du, fog: true }));
      drawer.frustumCulled = false;
      drawer.visible = false;

      const rise = { value: 0 };
      const fSize = new THREE.Vector3(dSize.x * 0.62, Math.min(0.34, dSize.y * 0.8), 0.02);
      const fOffset = new THREE.Vector3(0, cy + dSize.y / 2 - fSize.y / 2 - 0.02, dOffset.z + dSize.z * 0.25);
      const fu = fogUniforms({ uSize: { value: fSize }, uOffset: { value: fOffset }, uSlideDist: { value: SLIDE_DIST }, uActiveColor: { value: COLORS.active } });
      Object.assign(fu, { uTime: shared.uTime, uSlide: slide, uRise: rise, uGrow: this.uniforms.uGrow });
      const folder = new THREE.Mesh(assets.unitPlane, new THREE.ShaderMaterial({ vertexShader: folderVertex, fragmentShader: folderFragment, uniforms: fu, fog: true, side: THREE.DoubleSide }));
      folder.frustumCulled = false;
      folder.visible = false;
      this.group.add(drawer, folder);
      this.drawers.push({ mesh: drawer, folder, slide, rise, slideTarget: 0 });
    }

    // Emissive label on the front band (custom GLSL fragment shader).
    const labelW = Math.min(w - 0.16, 1.3);
    const labelH = 0.3;
    this.labelY = h - LABEL_BAND / 2 - 0.02;
    const lu = fogUniforms({
      uMap: { value: labelTexture(table.label || table.name, table.rowCount) },
      uSize: { value: new THREE.Vector2(labelW, labelH) },
      uOffset: { value: new THREE.Vector3(0, this.labelY, CAB_DEPTH / 2 + 0.006) },
      uGlowColor: { value: COLORS.glow },
      uActiveColor: { value: COLORS.active },
      uVisitedColor: { value: COLORS.visited },
    });
    Object.assign(lu, {
      uTime: shared.uTime, uGrow: this.uniforms.uGrow, uGlow: this.uniforms.uGlow,
      uActive: this.uniforms.uActive, uVisited: this.uniforms.uVisited,
      uDim: this.uniforms.uDim, uHover: this.uniforms.uHover,
    });
    this.labelMat = new THREE.ShaderMaterial({ vertexShader: labelVertex, fragmentShader: labelFragment, uniforms: lu, fog: true });
    this.label = new THREE.Mesh(assets.unitPlane, this.labelMat);
    this.label.frustumCulled = false;
    this.label.visible = false;
    this.group.add(this.label);

    // Invisible proxy with the real dimensions, used for click picking.
    this.pick = new THREE.Mesh(new THREE.BoxGeometry(w, h, CAB_DEPTH + 0.1), assets.pickMaterial);
    this.pick.position.y = h / 2;
    this.pick.userData.cabinet = this;
    this.group.add(this.pick);

    this.group.updateMatrixWorld(true);
    const fwd = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    this.forward = fwd;
    this.center = new THREE.Vector3(x, h * 0.55, z);
    this.stand = new THREE.Vector3(x, 0, z).addScaledVector(fwd, CAB_DEPTH / 2 + 1.5 + h * 0.3);
    this.top = new THREE.Vector3(x, h, z).addScaledVector(fwd, -0.15);
    // Axis-aligned footprint (of the possibly rotated box) for collision and path finding.
    const c = Math.abs(Math.cos(ry));
    const s = Math.abs(Math.sin(ry));
    const hx = (w * c + CAB_DEPTH * s) / 2;
    const hz = (w * s + CAB_DEPTH * c) / 2;
    this.aabb = { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
  }

  openDrawer(index) {
    this.drawers.forEach((d, i) => (d.slideTarget = i === index ? 1 : 0));
  }

  closeDrawers() {
    for (const d of this.drawers) d.slideTarget = 0;
  }

  update(dt, elapsed) {
    if (elapsed > this.growDelay && this.grow < 1) {
      this.grow = Math.min(1, this.grow + dt * 0.9);
      const g = 1 - Math.pow(1 - this.grow, 3);
      this.uniforms.uGrow.value = g;
      const shown = g > 0.005;
      this.body.visible = shown;
      this.label.visible = g > 0.04;
      for (const d of this.drawers) d.mesh.visible = shown;
    }
    const u = this.uniforms;
    u.uActive.value = ease(u.uActive.value, this.targets.active, dt, 5);
    u.uVisited.value = ease(u.uVisited.value, this.targets.visited, dt, 3);
    u.uDim.value = ease(u.uDim.value, this.targets.dim, dt, 3);
    u.uHover.value = ease(u.uHover.value, this.targets.hover, dt, 10);
    for (const d of this.drawers) {
      // Slide with a slight overshoot-free ease; the folder rises once the drawer is mostly out.
      d.slide.value = ease(d.slide.value, d.slideTarget, dt, d.slideTarget > d.slide.value ? 4 : 6);
      const riseTarget = d.slideTarget > 0.5 && d.slide.value > 0.8 ? 1 : 0;
      d.rise.value = ease(d.rise.value, riseTarget, dt, 5);
      d.folder.visible = d.mesh.visible && d.slide.value > 0.02;
    }
  }
}

class Cable {
  constructor(fk, a, b, lane, shared) {
    this.fk = fk;
    this.from = fk.from;
    this.to = fk.to;
    this.targets = { active: 0, visited: 0, dim: 0 };
    const p0 = a.top.clone();
    const p3 = b.top.clone();
    const dist = p0.distanceTo(p3);
    const peak = Math.max(p0.y, p3.y) + 0.9 + dist * 0.1 + lane * 0.45;
    const p1 = new THREE.Vector3(p0.x, peak, p0.z).lerp(p3, 0.15);
    const p2 = new THREE.Vector3(p3.x, peak, p3.z).lerp(p0, 0.15);
    this.curve = new THREE.CubicBezierCurve3(p0, p1, p2, p3);
    this.length = this.curve.getLength();
    this.uniforms = fogUniforms({
      uActive: { value: 0 },
      uVisited: { value: 0 },
      uDim: { value: 0 },
      uDir: { value: 1 },
      uGlow: { value: (a.table.freq + b.table.freq) / 2 },
      uColor: { value: COLORS.cable },
      uActiveColor: { value: COLORS.active },
      uVisitedColor: { value: COLORS.visited },
    });
    this.uniforms.uTime = shared.uTime;
    this.mesh = new THREE.Mesh(
      new THREE.TubeGeometry(this.curve, 96, 0.03, 8, false),
      new THREE.ShaderMaterial({ vertexShader: cableVertex, fragmentShader: cableFragment, uniforms: this.uniforms, fog: true }),
    );
    this.mesh.name = `cable:${fk.from}.${fk.fromColumn}->${fk.to}`;

    // Small anchor plates where the cable meets each cabinet top.
    const plateGeo = new THREE.CylinderGeometry(0.07, 0.09, 0.05, 12);
    this.plateMat = new THREE.MeshBasicMaterial({ color: COLORS.cable.clone().multiplyScalar(0.6) });
    this.plates = [p0, p3].map((p) => {
      const m = new THREE.Mesh(plateGeo, this.plateMat);
      m.position.copy(p);
      return m;
    });

    // Stretch goal: "row particles" that stream along the cable during a JOIN.
    const N = 28;
    this.particleT = new Float32Array(N).map((_, i) => i / N);
    const pos = new Float32Array(N * 3);
    const seed = new Float32Array(N).map(() => Math.random());
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const pu = fogUniforms({ uColor: { value: new THREE.Color(0xffd27a) }, uOpacity: { value: 0 }, uSize: { value: 70 }, uDrift: { value: 0 } });
    pu.uTime = shared.uTime;
    pu.uPixelRatio = shared.uPixelRatio;
    this.particles = new THREE.Points(geo, new THREE.ShaderMaterial({
      vertexShader: pointsVertex, fragmentShader: pointsFragment, uniforms: pu,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: true,
    }));
    this.particles.frustumCulled = false;
    this.particles.visible = false;
    this._tmp = new THREE.Vector3();
  }

  /** Direction +1 means the pulse travels fk.from -> fk.to. */
  activate(fromTable) {
    this.targets.active = 1;
    this.uniforms.uDir.value = fromTable === this.from ? 1 : -1;
  }

  update(dt, visible = true) {
    const u = this.uniforms;
    u.uActive.value = ease(u.uActive.value, this.targets.active, dt, 4);
    u.uVisited.value = ease(u.uVisited.value, this.targets.visited, dt, 3);
    u.uDim.value = ease(u.uDim.value, this.targets.dim, dt, 3);
    this.plateMat.color.copy(COLORS.cable).lerp(COLORS.active, u.uActive.value).multiplyScalar(0.6 + u.uActive.value * 1.4);
    const op = u.uActive.value;
    this.particles.visible = visible && op > 0.02;
    if (this.particles.visible) {
      this.particles.material.uniforms.uOpacity.value = op;
      const attr = this.particles.geometry.attributes.position;
      const dir = u.uDir.value;
      const speed = 3.2 / this.length;
      for (let i = 0; i < this.particleT.length; i++) {
        this.particleT[i] = (this.particleT[i] + dt * speed * (0.7 + 0.6 * ((i * 7) % 5) / 5)) % 1;
        const t = dir > 0 ? this.particleT[i] : 1 - this.particleT[i];
        this.curve.getPointAt(t, this._tmp);
        attr.setXYZ(i, this._tmp.x, this._tmp.y, this._tmp.z);
      }
      attr.needsUpdate = true;
    }
  }
}

export class Archive {
  constructor(model, stage) {
    this.model = model;
    this.group = new THREE.Group();
    this.group.name = 'archive';
    this.cabinets = new Map();
    this.cables = [];
    this.pickables = [];
    this.elapsed = 0;

    // Per-archive shared geometries/materials so disposing an old dataset never corrupts the next one.
    const assets = {
      unitBox: new THREE.BoxGeometry(1, 1, 1),
      unitBoxBase: new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0),
      unitPlane: new THREE.PlaneGeometry(1, 1),
      pickMaterial: new THREE.MeshBasicMaterial({ visible: false }),
    };

    const placement = layoutTables(model);
    for (const t of model.tables) {
      const cab = new Cabinet(t, model, placement.get(t.name), stage.shared, assets);
      this.cabinets.set(t.name, cab);
      this.group.add(cab.group);
      this.pickables.push(cab.pick);
    }
    const lanes = new Map();
    for (const fk of model.fks) {
      if (fk.self) continue;
      const key = [fk.from, fk.to].sort().join('|');
      const lane = lanes.get(key) || 0;
      lanes.set(key, lane + 1);
      const cable = new Cable(fk, this.cabinets.get(fk.from), this.cabinets.get(fk.to), lane, stage.shared);
      this.cables.push(cable);
      this.group.add(cable.mesh, cable.particles, ...cable.plates);
    }

    // Room bounds: cabinets plus generous margins so there is space to walk around.
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxH = 0;
    for (const c of this.cabinets.values()) {
      minX = Math.min(minX, c.aabb.minX);
      maxX = Math.max(maxX, c.aabb.maxX);
      minZ = Math.min(minZ, c.aabb.minZ);
      maxZ = Math.max(maxZ, c.aabb.maxZ);
      maxH = Math.max(maxH, c.size.y);
    }
    let cablePeak = 0;
    for (const c of this.cables) cablePeak = Math.max(cablePeak, c.curve.getPoint(0.5).y);
    this.bounds = {
      minX: minX - 6, maxX: maxX + 6, minZ: minZ - 5, maxZ: maxZ + 8,
      height: Math.max(7.5, maxH + 3, cablePeak + 1.5),
    };
    stage.scene.add(this.group);
  }

  get(name) {
    return this.cabinets.get(name);
  }

  cableFor(fk) {
    return fk ? this.cables.find((c) => c.fk === fk) : null;
  }

  update(dt) {
    this.elapsed += dt;
    for (const c of this.cabinets.values()) c.update(dt, this.elapsed);
    const cablesIn = this.elapsed > 1.9; // string the cables once the cabinets have grown in
    for (const c of this.cables) {
      c.mesh.visible = cablesIn;
      for (const p of c.plates) p.visible = cablesIn;
      c.update(dt, cablesIn);
    }
  }
}
