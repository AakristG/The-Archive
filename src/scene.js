// Renderer, the archive room (floor, walls, ceiling lamps, fog), dust motes and the bloom pipeline.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { pointsVertex, pointsFragment } from './shaders.js';

export const FOG_COLOR = 0x05070b;
export const EYE_HEIGHT = 1.65;

export function createStage(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FOG_COLOR);
  scene.fog = new THREE.FogExp2(FOG_COLOR, 0.034);

  const camera = new THREE.PerspectiveCamera(70, container.clientWidth / container.clientHeight, 0.05, 200);
  camera.position.set(0, EYE_HEIGHT, 13);

  // The visitor carries a dim lantern so nearby surfaces read in the dark.
  const lantern = new THREE.PointLight(0xffe2b8, 6, 9, 1.6);
  camera.add(lantern);
  scene.add(camera);
  scene.add(new THREE.HemisphereLight(0x3a4a66, 0x07080a, 0.35));

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(container.clientWidth, container.clientHeight), 0.7, 0.45, 0.5);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  const stage = {
    renderer,
    scene,
    camera,
    composer,
    bloom,
    bloomEnabled: true,
    shared: { uTime: { value: 0 }, uPixelRatio: { value: renderer.getPixelRatio() } },
    resize() {
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      stage.shared.uPixelRatio.value = renderer.getPixelRatio();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    },
    render() {
      if (stage.bloomEnabled) composer.render();
      else renderer.render(scene, camera);
    },
  };
  window.addEventListener('resize', () => stage.resize());
  return stage;
}

function gridTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#1a1e26';
  g.fillRect(0, 0, 256, 256);
  // subtle concrete noise
  for (let i = 0; i < 2600; i++) {
    const v = 20 + Math.random() * 16;
    g.fillStyle = `rgba(${v},${v + 2},${v + 6},0.35)`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }
  g.strokeStyle = 'rgba(120,150,190,0.16)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Builds the room around the given XZ bounds. Returns a group you can dispose when the dataset changes. */
export function buildRoom(stage, bounds) {
  const group = new THREE.Group();
  group.name = 'room';
  const w = bounds.maxX - bounds.minX;
  const d = bounds.maxZ - bounds.minZ;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const H = bounds.height;

  const tex = gridTexture();
  tex.repeat.set(w / 2, d / 2);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.62, metalness: 0.15 }),
  );
  floor.position.set(cx, 0, cz);
  group.add(floor);

  const wallMat = new THREE.MeshStandardMaterial({ color: 0x0f1218, roughness: 0.95, side: THREE.BackSide });
  const shell = new THREE.Mesh(new THREE.BoxGeometry(w, H, d), wallMat);
  // Keep the shell's bottom face slightly below y = 0 so it never occludes the floor plane.
  shell.position.set(cx, H / 2 - 0.01, cz);
  group.add(shell);

  // Glowing skirting strip so the room's edge is readable through the fog.
  const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2a6f9a).multiplyScalar(1.3) });
  const strips = [
    [w, 0.05, 0.02, cx, cz - d / 2 + 0.02],
    [w, 0.05, 0.02, cx, cz + d / 2 - 0.02],
    [0.02, 0.05, d, cx - w / 2 + 0.02, cz],
    [0.02, 0.05, d, cx + w / 2 - 0.02, cz],
  ];
  for (const [sx, sy, sz, x, z] of strips) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), stripMat);
    m.position.set(x, 0.12, z);
    group.add(m);
  }

  // A few hanging lamps: warm pools of light down the aisles.
  const lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffc887).multiplyScalar(2.2) });
  const lampGeo = new THREE.CylinderGeometry(0.28, 0.4, 0.12, 20);
  const cordGeo = new THREE.CylinderGeometry(0.01, 0.01, 1.4, 4);
  const cordMat = new THREE.MeshBasicMaterial({ color: 0x111111 });
  const cols = Math.max(2, Math.round(w / 14));
  const rows = Math.max(2, Math.round(d / 12));
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const x = bounds.minX + (w * (i + 0.5)) / cols;
      const z = bounds.minZ + (d * (j + 0.5)) / rows;
      const lamp = new THREE.Mesh(lampGeo, lampMat);
      lamp.position.set(x, H - 1.5, z);
      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.set(x, H - 0.75, z);
      const light = new THREE.PointLight(0xffb070, 9, 11, 1.5);
      light.position.set(x, H - 1.7, z);
      group.add(lamp, cord, light);
    }
  }

  // Dust motes drifting in the lamp light.
  const N = 700;
  const pos = new Float32Array(N * 3);
  const seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = bounds.minX + Math.random() * w;
    pos[i * 3 + 1] = 0.3 + Math.random() * (H - 1);
    pos[i * 3 + 2] = bounds.minZ + Math.random() * d;
    seed[i] = Math.random();
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const dustMat = new THREE.ShaderMaterial({
    vertexShader: pointsVertex,
    fragmentShader: pointsFragment,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      { uColor: { value: new THREE.Color(0xc9d6ff) }, uOpacity: { value: 0.28 }, uSize: { value: 26 }, uDrift: { value: 0.6 } },
    ]),
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: true,
  });
  dustMat.uniforms.uTime = stage.shared.uTime;
  dustMat.uniforms.uPixelRatio = stage.shared.uPixelRatio;
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  group.add(dust);

  stage.scene.add(group);
  return group;
}

export function disposeObject(root) {
  const geos = new Set();
  const mats = new Set();
  const texs = new Set();
  root.traverse((o) => {
    if (o.geometry) geos.add(o.geometry);
    if (o.material) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) {
        mats.add(m);
        if (m.map) texs.add(m.map);
        if (m.uniforms) {
          for (const u of Object.values(m.uniforms)) {
            if (u && u.value && u.value.isTexture) texs.add(u.value);
          }
        }
      }
    }
  });
  for (const t of texs) t.dispose();
  for (const m of mats) m.dispose();
  for (const g of geos) g.dispose();
  if (root.parent) root.parent.remove(root);
}
