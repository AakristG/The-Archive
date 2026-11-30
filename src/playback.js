// Query state machine.  idle -> guiding(stop i) -> arrived(stop i) -> guiding(stop i+1) ... -> done
//
//   guiding : target cabinet is active (amber), everything else dims, the floor path points to it.
//             For a JOIN stop the FK cable from the previous table pulses and both cabinets light up.
//   arrived : the drawer slides open and the folder glows; after a short dwell the sequence advances.
//   done    : visited cabinets stay green and the opened drawers stay out until the next query / reset.

const DWELL = 1.9;

function hashString(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

export class Playback {
  constructor(archive) {
    this.archive = archive;
    this.state = 'idle';
    this.stops = [];
    this.index = -1;
    this.listeners = [];
    this.timer = 0;
    this.query = null;
  }

  on(fn) {
    this.listeners.push(fn);
  }

  emit(type, extra = {}) {
    for (const fn of this.listeners) fn({ type, state: this.state, index: this.index, stops: this.stops, query: this.query, ...extra });
  }

  get currentStop() {
    return this.stops[this.index] || null;
  }

  get currentCabinet() {
    const s = this.currentStop;
    return s ? this.archive.get(s.table) : null;
  }

  start(parsed) {
    this.clearVisuals();
    this.query = parsed;
    this.stops = parsed.stops;
    this.index = -1;
    this.state = 'idle';
    for (const c of this.archive.cabinets.values()) c.targets.dim = 1;
    for (const c of this.archive.cables) c.targets.dim = 1;
    this.emit('start');
    this.advance();
  }

  advance() {
    const prev = this.currentStop;
    if (prev) {
      const cab = this.archive.get(prev.table);
      cab.targets.active = 0;
      cab.targets.visited = 1;
      if (prev.edge) {
        const cable = this.archive.cableFor(prev.edge);
        if (cable) { cable.targets.active = 0; cable.targets.visited = 1; }
        const from = this.archive.get(prev.fromTable);
        if (from) from.targets.active = 0;
      }
    }
    this.index += 1;
    const stop = this.currentStop;
    if (!stop) {
      this.state = 'done';
      this.emit('done');
      return;
    }
    this.state = 'guiding';
    const cab = this.archive.get(stop.table);
    cab.targets.active = 1;
    cab.targets.dim = 0;
    if (stop.edge) {
      // JOIN: both cabinets light up and the cable pulses from the previous table toward this one.
      const cable = this.archive.cableFor(stop.edge);
      if (cable) { cable.activate(stop.fromTable); cable.targets.dim = 0; }
      const from = this.archive.get(stop.fromTable);
      if (from) { from.targets.active = 0.55; from.targets.dim = 0; }
    }
    this.emit('guiding');
  }

  /** Called by navigation when the visitor reaches the current stop (or the tour finishes). */
  arrive() {
    if (this.state !== 'guiding') return;
    this.state = 'arrived';
    const stop = this.currentStop;
    const cab = this.archive.get(stop.table);
    const drawer = hashString((this.query.where || '') + stop.table) % cab.drawers.length;
    cab.openDrawer(drawer);
    this.timer = DWELL;
    this.emit('arrived', { drawer });
  }

  skip() {
    if (this.state === 'guiding') this.arrive();
    else if (this.state === 'arrived') this.timer = 0;
  }

  update(dt) {
    if (this.state === 'arrived') {
      this.timer -= dt;
      if (this.timer <= 0) this.advance();
    }
  }

  clearVisuals() {
    for (const c of this.archive.cabinets.values()) {
      Object.assign(c.targets, { active: 0, visited: 0, dim: 0 });
      c.closeDrawers();
    }
    for (const c of this.archive.cables) Object.assign(c.targets, { active: 0, visited: 0, dim: 0 });
  }

  reset() {
    this.clearVisuals();
    this.state = 'idle';
    this.stops = [];
    this.index = -1;
    this.query = null;
    this.emit('reset');
  }
}
