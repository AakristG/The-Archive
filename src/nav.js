// Navigation: an occupancy grid with A* (floor-path waypoints), first-person WASD + mouse controls
// with collision, and the auto-tour camera that glides along a path with easing.
import * as THREE from 'three';
import { PointerLockControls } from 'three/addons/controls/PointerLockControls.js';
import { EYE_HEIGHT } from './scene.js';

const CELL = 0.4;
const CLEARANCE = 0.65; // keep paths this far from cabinets
const PLAYER_R = 0.35;

export class NavGrid {
  constructor(archive) {
    const b = archive.bounds;
    this.bounds = b;
    this.cols = Math.ceil((b.maxX - b.minX) / CELL);
    this.rows = Math.ceil((b.maxZ - b.minZ) / CELL);
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.boxes = [...archive.cabinets.values()].map((c) => c.aabb);
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const x = b.minX + (c + 0.5) * CELL;
        const z = b.minZ + (r + 0.5) * CELL;
        let blocked = x < b.minX + 0.8 || x > b.maxX - 0.8 || z < b.minZ + 0.8 || z > b.maxZ - 0.8;
        for (const a of this.boxes) {
          if (blocked) break;
          if (x > a.minX - CLEARANCE && x < a.maxX + CLEARANCE && z > a.minZ - CLEARANCE && z < a.maxZ + CLEARANCE) blocked = true;
        }
        this.blocked[r * this.cols + c] = blocked ? 1 : 0;
      }
    }
  }

  cellOf(x, z) {
    const c = Math.min(this.cols - 1, Math.max(0, Math.floor((x - this.bounds.minX) / CELL)));
    const r = Math.min(this.rows - 1, Math.max(0, Math.floor((z - this.bounds.minZ) / CELL)));
    return [c, r];
  }

  center(c, r) {
    return { x: this.bounds.minX + (c + 0.5) * CELL, z: this.bounds.minZ + (r + 0.5) * CELL };
  }

  free(c, r) {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows && !this.blocked[r * this.cols + c];
  }

  nearestFree(c, r) {
    if (this.free(c, r)) return [c, r];
    for (let rad = 1; rad < 12; rad++) {
      for (let dr = -rad; dr <= rad; dr++) {
        for (let dc = -rad; dc <= rad; dc++) {
          if (Math.max(Math.abs(dc), Math.abs(dr)) === rad && this.free(c + dc, r + dr)) return [c + dc, r + dr];
        }
      }
    }
    return [c, r];
  }

  /** Line of sight on the grid (samples every 10 cm). */
  clear(a, b) {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.1);
    for (let i = 1; i < steps; i++) {
      const [c, r] = this.cellOf(a.x + (dx * i) / steps, a.z + (dz * i) / steps);
      if (!this.free(c, r)) return false;
    }
    return true;
  }

  /** A* from (sx, sz) to (tx, tz). Returns smoothed waypoints [{x, z}, ...] including both ends. */
  findPath(sx, sz, tx, tz) {
    const start = { x: sx, z: sz };
    const goal = { x: tx, z: tz };
    if (this.clear(start, goal)) return [start, goal];
    const [sc, sr] = this.nearestFree(...this.cellOf(sx, sz));
    const [gc, gr] = this.nearestFree(...this.cellOf(tx, tz));
    const N = this.cols * this.rows;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const open = new MinHeap();
    const si = sr * this.cols + sc;
    const gi = gr * this.cols + gc;
    g[si] = 0;
    open.push(si, 0);
    const h = (i) => {
      const c = i % this.cols;
      const r = (i / this.cols) | 0;
      const dx = Math.abs(c - gc);
      const dz = Math.abs(r - gr);
      return Math.max(dx, dz) + 0.4142 * Math.min(dx, dz);
    };
    const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
    let found = false;
    while (open.size) {
      const cur = open.pop();
      if (cur === gi) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;
      const c = cur % this.cols;
      const r = (cur / this.cols) | 0;
      for (const [dc, dr, cost] of dirs) {
        const nc = c + dc;
        const nr = r + dr;
        if (!this.free(nc, nr)) continue;
        if (dc && dr && (!this.free(c + dc, r) || !this.free(c, r + dr))) continue; // no corner cutting
        const ni = nr * this.cols + nc;
        const ng = g[cur] + cost;
        if (ng < g[ni]) {
          g[ni] = ng;
          came[ni] = cur;
          open.push(ni, ng + h(ni));
        }
      }
    }
    if (!found) return [start, goal];
    const cells = [];
    for (let i = gi; i !== -1; i = came[i]) cells.push(this.center(i % this.cols, (i / this.cols) | 0));
    cells.reverse();
    const raw = [start, ...cells, goal];
    // String-pulling: keep only the waypoints needed to stay in line of sight.
    const out = [raw[0]];
    let anchor = 0;
    for (let i = 2; i < raw.length; i++) {
      if (!this.clear(raw[anchor], raw[i])) {
        out.push(raw[i - 1]);
        anchor = i - 1;
      }
    }
    out.push(raw[raw.length - 1]);
    return out;
  }

  /** Push a circle at (pos.x, pos.z) out of cabinets and walls. */
  collide(pos) {
    const b = this.bounds;
    pos.x = Math.min(b.maxX - 0.5, Math.max(b.minX + 0.5, pos.x));
    pos.z = Math.min(b.maxZ - 0.5, Math.max(b.minZ + 0.5, pos.z));
    for (const a of this.boxes) {
      const cx = Math.min(a.maxX, Math.max(a.minX, pos.x));
      const cz = Math.min(a.maxZ, Math.max(a.minZ, pos.z));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < PLAYER_R * PLAYER_R) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x = cx + (dx / d) * PLAYER_R;
          pos.z = cz + (dz / d) * PLAYER_R;
        } else {
          // centre inside the box: push out along the shallowest axis
          const pen = [pos.x - a.minX, a.maxX - pos.x, pos.z - a.minZ, a.maxZ - pos.z];
          const k = pen.indexOf(Math.min(...pen));
          if (k === 0) pos.x = a.minX - PLAYER_R;
          else if (k === 1) pos.x = a.maxX + PLAYER_R;
          else if (k === 2) pos.z = a.minZ - PLAYER_R;
          else pos.z = a.maxZ + PLAYER_R;
        }
      }
    }
  }
}

class MinHeap {
  constructor() { this.items = []; this.prio = []; }
  get size() { return this.items.length; }
  push(item, p) {
    const a = this.items, q = this.prio;
    a.push(item); q.push(p);
    let i = a.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (q[parent] <= q[i]) break;
      [a[i], a[parent]] = [a[parent], a[i]];
      [q[i], q[parent]] = [q[parent], q[i]];
      i = parent;
    }
  }
  pop() {
    const a = this.items, q = this.prio;
    const top = a[0];
    const lastI = a.pop(), lastP = q.pop();
    if (a.length) {
      a[0] = lastI; q[0] = lastP;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && q[l] < q[m]) m = l;
        if (r < a.length && q[r] < q[m]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]];
        [q[i], q[m]] = [q[m], q[i]];
        i = m;
      }
    }
    return top;
  }
}

/** Manual mode: pointer-lock mouse look + WASD with eased velocity and collision. */
export class FirstPerson {
  constructor(camera, dom) {
    this.camera = camera;
    this.controls = new PointerLockControls(camera, dom);
    this.controls.pointerSpeed = 0.8;
    // Keep pitch slightly away from straight up/down so horizontal forward never becomes zero.
    this.controls.minPolarAngle = 0.08;
    this.controls.maxPolarAngle = Math.PI - 0.08;
    this.keys = new Set();
    this.velocity = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._want = new THREE.Vector3();
    this.enabled = true;
    this.bob = 0;
    this.nav = null;
    const isTyping = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    window.addEventListener('keydown', (e) => { if (!isTyping(e)) this.keys.add(e.code); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get locked() {
    return this.controls.isLocked;
  }

  lock() {
    try { this.controls.lock(); } catch (e) { /* pointer lock unavailable (e.g. iframe); keyboard still works */ }
  }

  unlock() {
    if (this.controls.isLocked) this.controls.unlock();
  }

  update(dt) {
    const cam = this.camera;
    const k = this.keys;
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const strafe = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const speed = k.has('ShiftLeft') || k.has('ShiftRight') ? 6.5 : 3.4;
    const dir = this._dir;
    cam.getWorldDirection(dir);
    dir.y = 0;
    if (dir.lengthSq() > 1e-6) dir.normalize();
    const right = this._right.set(-dir.z, 0, dir.x);
    const want = this._want.set(0, 0, 0).addScaledVector(dir, fwd).addScaledVector(right, strafe);
    if (want.lengthSq() > 0) want.normalize().multiplyScalar(speed);
    if (!this.enabled) want.set(0, 0, 0);
    this.velocity.lerp(want, 1 - Math.exp(-dt * 9)); // camera easing: accelerate/decelerate smoothly
    cam.position.addScaledVector(this.velocity, dt);
    if (this.nav) this.nav.collide(cam.position);
    const moving = this.velocity.length();
    this.bob += dt * moving * 2.2;
    cam.position.y = EYE_HEIGHT + Math.sin(this.bob) * 0.025 * Math.min(1, moving / 3);
  }
}

const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Auto-tour: glide the camera along waypoints and turn to face the target cabinet. */
export class Tour {
  constructor(camera) {
    this.camera = camera;
    this.active = false;
    this.holdT = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._look = new THREE.Vector3();
    this._ahead = new THREE.Vector3();
  }

  start(points, lookAt, onDone) {
    const cam = this.camera;
    const pts = [new THREE.Vector3(cam.position.x, EYE_HEIGHT, cam.position.z), ...points.slice(1).map((p) => new THREE.Vector3(p.x, EYE_HEIGHT, p.z))];
    if (pts.length < 2 || pts[0].distanceTo(pts[pts.length - 1]) < 0.25) {
      this.curve = null;
      this.duration = 1.0;
    } else {
      this.curve = pts.length > 2 ? new THREE.CatmullRomCurve3(pts, false, 'centripetal') : new THREE.LineCurve3(pts[0], pts[1]);
      const len = this.curve.getLength();
      this.duration = THREE.MathUtils.clamp(len / 3.6, 1.4, 10);
    }
    this.lookAt = lookAt.clone();
    this.t = 0;
    this.holdT = 0;
    this.onDone = onDone;
    this.active = true;
  }

  cancel() {
    this.active = false;
    this.holdT = 0;
    this.onDone = null;
  }

  update(dt) {
    if (!this.active) return;
    const cam = this.camera;
    this.t = Math.min(1, this.t + dt / this.duration);
    const u = easeInOut(this.t);
    if (this.curve) {
      this.curve.getPointAt(u, cam.position);
      this.curve.getPointAt(Math.min(1, u + 0.06), this._ahead);
      if (this._ahead.distanceToSquared(cam.position) < 1e-4) this._ahead.copy(this.lookAt);
      this._ahead.y = EYE_HEIGHT - 0.1;
    } else {
      this._ahead.copy(this.lookAt);
    }
    // Look along the path, then turn to the cabinet for the last stretch.
    const blend = this.curve ? THREE.MathUtils.smoothstep(u, 0.5, 0.95) : 1;
    this._look.lerpVectors(this._ahead, this.lookAt, blend);
    this._m.lookAt(cam.position, this._look, cam.up);
    this._q.setFromRotationMatrix(this._m);
    cam.quaternion.slerp(this._q, 1 - Math.exp(-dt * (this.curve ? 5 : 4)));
    if (this.t >= 1) {
      this.holdT = (this.holdT || 0) + dt;
      if (this.holdT > 0.35) {
        this.holdT = 0;
        this.active = false;
        const done = this.onDone;
        this.onDone = null;
        if (done) done();
      }
    }
  }
}
