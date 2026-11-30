// Entry point: wires data -> scene -> navigation -> query playback -> UI, and runs the frame loop.
import * as THREE from 'three';
import { createStage, buildRoom, disposeObject, EYE_HEIGHT } from './scene.js';
import { loadDataset, modelFromFiles } from './data.js';
import { Archive } from './archive.js';
import { FloorPath } from './path.js';
import { NavGrid, FirstPerson, Tour } from './nav.js';
import { Playback } from './playback.js';
import { parseQuery, QueryError } from './query.js';
import { UI } from './ui.js';

const container = document.getElementById('app');
const app = {
  mode: 'manual',
  model: null,
  archive: null,
  room: null,
  nav: null,
  playback: null,
  pathPoints: null,
  repathTimer: 0,
  hovered: null,
  freeTarget: null, // cabinet chosen with "Take me there" (outside query playback)
  everLocked: false,
};

let stage;
try {
  stage = createStage(container);
} catch (e) {
  fatal('WebGL is not available in this browser, so The Archive cannot render. Try a recent Chrome, Edge, Firefox or Safari.');
  throw e;
}
const { camera, renderer } = stage;
const ui = new UI();
const fp = new FirstPerson(camera, renderer.domElement);
const tour = new Tour(camera);
const floorPath = new FloorPath(stage);
const raycaster = new THREE.Raycaster();

function fatal(msg) {
  const el = document.getElementById('fatal');
  el.textContent = msg;
  el.classList.remove('hidden');
}

// ---------------------------------------------------------------- dataset

function setModel(model) {
  if (app.archive) {
    disposeObject(app.archive.group);
    disposeObject(app.room);
  }
  tour.cancel();
  app.model = model;
  app.archive = new Archive(model, stage);
  app.room = buildRoom(stage, app.archive.bounds);
  app.nav = new NavGrid(app.archive);
  fp.nav = app.nav;
  app.playback = new Playback(app.archive);
  app.playback.on(onPlayback);
  app.freeTarget = null;
  app.hovered = null;
  floorPath.show(false);
  ui.setModel(model);
  if (app.loadedOnce && model.presets.length) ui.el.sql.value = model.presets[0].sql;
  app.loadedOnce = true;

  const b = app.archive.bounds;
  const cx = (b.minX + b.maxX) / 2;
  camera.position.set(cx, EYE_HEIGHT, b.maxZ - 2.2);
  camera.lookAt(cx, EYE_HEIGHT - 0.1, (b.minZ + b.maxZ) / 2);
}

// ---------------------------------------------------------------- playback wiring

function describeStop(stop, i, n) {
  if (!stop.edge) {
    return i === 0
      ? `Stop 1/${n}: find the ${stop.table} cabinet — follow the glowing path on the floor.`
      : `Stop ${i + 1}/${n}: walk to ${stop.table} (no foreign-key cable links it to ${stop.fromTable}).`;
  }
  const e = stop.edge;
  return `Stop ${i + 1}/${n}: ${stop.joinType || 'JOIN'} ${stop.table} — follow the pulsing cable from ${stop.fromTable} (${e.from}.${e.fromColumn} → ${e.to}.${e.toColumn}).`;
}

function onPlayback(ev) {
  const pb = app.playback;
  const warn = ev.query && ev.query.warnings.length ? `\n⚠ ${ev.query.warnings.join(' ')}` : '';
  switch (ev.type) {
    case 'start':
      ui.renderStops(ev);
      break;
    case 'guiding': {
      ui.renderStops(ev);
      ui.message(describeStop(pb.currentStop, ev.index, ev.stops.length) + warn, warn ? 'warn' : 'info');
      app.repathTimer = 0;
      floorPath.show(true);
      if (app.mode === 'auto') tourTo(pb.currentCabinet, () => pb.arrive());
      break;
    }
    case 'arrived':
      tour.cancel();
      ui.renderStops(ev);
      floorPath.show(false);
      ui.message(`Arrived at ${pb.currentStop.table}: drawer ${ev.drawer + 1} slides open.${warn}`, warn ? 'warn' : 'info');
      break;
    case 'done': {
      tour.cancel();
      ui.renderStops(ev);
      floorPath.show(false);
      const route = ev.stops.map((s) => s.table).join(' → ');
      ui.message(`Query complete: ${route}. Pick another preset, write your own, or press Reset.${warn}`, warn ? 'warn' : 'info');
      break;
    }
    case 'reset':
      ui.clearStops();
      ui.message('');
      floorPath.show(false);
      tour.cancel();
      break;
    default:
  }
}

function runQuery() {
  let parsed;
  try {
    parsed = parseQuery(ui.el.sql.value, app.model);
  } catch (e) {
    if (e instanceof QueryError) {
      ui.message(e.message, 'error');
      return;
    }
    throw e;
  }
  app.freeTarget = null;
  tour.cancel();
  app.dismissedOverlay = true;
  updateOverlay();
  app.playback.start(parsed);
}

function tourTo(cab, onDone) {
  if (!cab) return;
  fp.unlock();
  const pts = app.nav.findPath(camera.position.x, camera.position.z, cab.stand.x, cab.stand.z);
  tour.start(pts, cab.center, onDone);
}

function goTo(name) {
  const cab = app.archive.get(name);
  if (!cab) return;
  const busy = app.playback.state === 'guiding' || app.playback.state === 'arrived';
  if (busy) {
    ui.message('A query is playing — press Reset first to wander freely.', 'warn');
    return;
  }
  app.freeTarget = cab;
  app.repathTimer = 0;
  app.dismissedOverlay = true;
  updateOverlay();
  floorPath.show(true);
  if (app.mode === 'auto') tourTo(cab, () => { app.freeTarget = null; floorPath.show(false); });
  else ui.message(`Follow the path to ${name}.`, 'info');
}

function inspect(cab) {
  ui.openInspect(cab, {
    inspectTable: (name) => { const c = app.archive.get(name); if (c) inspect(c); },
    selectFrom: (name) => {
      ui.el.sql.value = `SELECT *\nFROM ${name}\nLIMIT 10;`;
      runQuery();
    },
    goTo,
  });
}

function setMode(mode) {
  app.mode = mode;
  ui.setMode(mode);
  if (mode === 'auto') {
    fp.unlock();
    const pb = app.playback;
    if (pb.state === 'guiding') tourTo(pb.currentCabinet, () => pb.arrive());
    else if (app.freeTarget) tourTo(app.freeTarget, () => { app.freeTarget = null; floorPath.show(false); });
  } else {
    tour.cancel();
  }
  updateOverlay();
}

// ---------------------------------------------------------------- input

function pick(ndcX, ndcY) {
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
  raycaster.far = 40;
  const hit = raycaster.intersectObjects(app.archive.pickables, false)[0];
  return hit ? hit.object.userData.cabinet : null;
}

function pickFromEvent(e) {
  const r = renderer.domElement.getBoundingClientRect();
  return pick(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
}

renderer.domElement.addEventListener('click', (e) => {
  if (!app.archive) return;
  if (fp.locked) {
    const cab = pick(0, 0);
    if (cab) inspect(cab);
    return;
  }
  const cab = pickFromEvent(e);
  if (cab) {
    app.dismissedOverlay = true;
    updateOverlay();
    inspect(cab);
    const busy = app.playback.state === 'guiding' || app.playback.state === 'arrived';
    if (app.mode === 'auto' && !busy) goTo(cab.name);
    return;
  }
  if (app.mode === 'manual') fp.lock();
});

renderer.domElement.addEventListener('mousemove', (e) => {
  if (!app.archive || fp.locked) return;
  setHover(pickFromEvent(e));
});

function setHover(cab) {
  if (app.hovered === cab) return;
  if (app.hovered) app.hovered.targets.hover = 0;
  app.hovered = cab;
  if (cab) cab.targets.hover = 1;
  renderer.domElement.style.cursor = cab && !fp.locked ? 'pointer' : 'default';
}

function updateOverlay() {
  const show = app.mode === 'manual' && !fp.locked && !app.everLocked && !app.dismissedOverlay;
  ui.el.overlay.classList.toggle('hidden', !show);
}

fp.controls.addEventListener('lock', () => {
  app.everLocked = true;
  document.body.classList.add('locked');
  updateOverlay();
});
fp.controls.addEventListener('unlock', () => {
  document.body.classList.remove('locked');
  updateOverlay();
});

window.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
  if (typing) {
    if (e.target === ui.el.sql && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      runQuery();
    }
    if (e.key === 'Escape') e.target.blur();
    return;
  }
  switch (e.code) {
    case 'Slash':
      e.preventDefault();
      fp.unlock();
      ui.el.sql.focus();
      break;
    case 'KeyT': setMode(app.mode === 'manual' ? 'auto' : 'manual'); break;
    case 'KeyN': app.playback.skip(); break;
    case 'KeyR': app.playback.reset(); break;
    case 'KeyH': ui.toggleHelp(); break;
    case 'Escape': ui.toggleHelp(false); ui.closeInspect(); break;
    default:
  }
});

ui.el.run.addEventListener('click', runQuery);
ui.el.skip.addEventListener('click', () => app.playback.skip());
ui.el.reset.addEventListener('click', () => app.playback.reset());
ui.el.manual.addEventListener('click', () => setMode('manual'));
ui.el.auto.addEventListener('click', () => setMode('auto'));
ui.el.bloom.addEventListener('change', () => { stage.bloomEnabled = ui.el.bloom.checked; });
ui.el.presets.addEventListener('change', () => {
  const p = app.model.presets[Number(ui.el.presets.value)];
  if (p) {
    ui.el.sql.value = p.sql;
    runQuery();
  }
  ui.el.presets.value = '';
});
ui.el.file.addEventListener('change', async () => {
  const files = [...ui.el.file.files];
  ui.el.file.value = '';
  if (!files.length) return;
  try {
    const curSchema = app.model ? app.model.rawSchema : null;
    setModel(await modelFromFiles(files, null, curSchema));
    ui.message(`Loaded ${app.model.name}.`, 'info');
  } catch (e) {
    ui.message(e.message, 'error');
  }
});

// ---------------------------------------------------------------- frame loop

const tmpCenter = new THREE.Vector3();

function updateGuidance(dt) {
  const pb = app.playback;
  const target = pb.state === 'guiding' ? pb.currentCabinet : app.freeTarget;
  if (!target) {
    app.pathPoints = null;
    return null;
  }
  app.repathTimer -= dt;
  if (app.repathTimer <= 0) {
    app.repathTimer = 0.2;
    app.pathPoints = app.nav.findPath(camera.position.x, camera.position.z, target.stand.x, target.stand.z);
    floorPath.setPoints(app.pathPoints);
  }
  if (!tour.active) {
    // Reaching the stop advances the sequence (manual mode, or auto mode after a manual detour).
    const dStand = Math.hypot(camera.position.x - target.stand.x, camera.position.z - target.stand.z);
    tmpCenter.set(camera.position.x - target.group.position.x, 0, camera.position.z - target.group.position.z);
    const inFront = tmpCenter.dot(target.forward) > target.size.z / 2;
    const near = tmpCenter.length() < target.size.z / 2 + 2.3;
    if (dStand < 1.4 || (inFront && near)) {
      if (pb.state === 'guiding' && target === pb.currentCabinet) pb.arrive();
      else if (target === app.freeTarget) {
        app.freeTarget = null;
        floorPath.show(false);
        ui.message('');
      }
    }
  }
  return target;
}

let last = performance.now();
let mapTimer = 0;
let hoverTimer = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  stage.shared.uTime.value += dt;

  if (app.archive) {
    if (tour.active) tour.update(dt);
    else fp.update(dt);
    app.playback.update(dt);
    app.archive.update(dt);
    const target = updateGuidance(dt);
    floorPath.update(dt);

    if (fp.locked) {
      hoverTimer -= dt;
      if (hoverTimer <= 0) { hoverTimer = 0.1; setHover(pick(0, 0)); }
    }
    mapTimer -= dt;
    if (mapTimer <= 0) {
      mapTimer = 1 / 20;
      ui.drawMinimap(app.archive, camera, app.pathPoints, target);
    }
  }
  stage.render();
  ui.tickFps(dt);
  requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- boot

(async function boot() {
  const params = new URLSearchParams(location.search);
  try {
    const model = await loadDataset(params.get('schema') || 'data/schema.json', params.get('log') || 'data/querylog.json');
    setModel(model);
    updateOverlay();
    if (params.get('mode') === 'auto') setMode('auto');
  } catch (e) {
    const hint = location.protocol === 'file:' ? ' Open it through a local web server (see README) — browsers block fetch() from file:// pages.' : '';
    fatal(`Couldn't load the dataset: ${e.message}.${hint}`);
    console.error(e);
    return;
  }
  requestAnimationFrame(frame);
})();

// Handy for debugging in the console and for automated tests.
window.__archive = { app, stage, ui, tour, fp, runQuery, setMode, goTo, inspect };
