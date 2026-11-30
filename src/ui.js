// DOM side: inspect panel, query console (presets, stop chips, messages), minimap and FPS readout.
import { COLORS } from './archive.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Number(n).toLocaleString('en-US');

export class UI {
  constructor() {
    this.el = {
      dataset: $('dataset-name'), sql: $('sql'), presets: $('presets'), run: $('run'), skip: $('skip'), reset: $('reset'),
      status: $('status'), stops: $('stops'), message: $('message'), inspect: $('inspect'), inspectBody: $('inspect-body'),
      minimap: $('minimap'), fps: $('fps'), targetName: $('target-name'), manual: $('mode-manual'), auto: $('mode-auto'),
      bloom: $('bloom-toggle'), file: $('file-input'), help: $('help'), overlay: $('start-overlay'),
    };
    this.ctx = this.el.minimap.getContext('2d');
    this.inspected = null;
    $('inspect-close').addEventListener('click', () => this.closeInspect());
    $('help-btn').addEventListener('click', () => this.toggleHelp());
    $('help-close').addEventListener('click', () => this.toggleHelp(false));
    this.frames = 0;
    this.fpsTime = 0;
  }

  setModel(model) {
    this.model = model;
    this.el.dataset.textContent = `${model.name} · ${model.tables.length} tables · ${model.fks.filter((f) => !f.self).length} foreign keys`;
    const sel = this.el.presets;
    sel.innerHTML = '<option value="">Presets…</option>';
    model.presets.forEach((p, i) => {
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = p.label || p.sql.slice(0, 40);
      sel.appendChild(o);
    });
    this.closeInspect();
    this.clearStops();
    this.message('');
  }

  toggleHelp(force) {
    const show = force ?? this.el.help.classList.contains('hidden');
    this.el.help.classList.toggle('hidden', !show);
  }

  setMode(mode) {
    this.el.manual.classList.toggle('active', mode === 'manual');
    this.el.auto.classList.toggle('active', mode === 'auto');
  }

  message(text, kind = 'info') {
    this.el.message.textContent = text;
    this.el.message.className = text ? kind : '';
  }

  status(text) {
    this.el.status.textContent = text;
  }

  clearStops() {
    this.el.stops.innerHTML = '';
    this.status('');
    this.el.targetName.textContent = '';
  }

  /** Render the stop chips: customers ⟿ orders ⟿ ... */
  renderStops(ev) {
    const { stops, index, state } = ev;
    const ol = this.el.stops;
    ol.innerHTML = '';
    stops.forEach((s, i) => {
      if (i > 0) {
        const c = document.createElement('li');
        c.className = 'cable' + (i === index && state === 'guiding' && s.edge ? ' active' : '');
        c.textContent = s.edge ? '⟿' : '→';
        c.title = s.edge ? `${s.edge.from}.${s.edge.fromColumn} → ${s.edge.to}.${s.edge.toColumn}` : 'no foreign key cable';
        ol.appendChild(c);
      }
      const li = document.createElement('li');
      li.textContent = s.table;
      if (i < index || state === 'done') li.className = 'visited';
      else if (i === index) li.className = state === 'arrived' ? 'visited current' : 'current';
      ol.appendChild(li);
    });
    const n = stops.length;
    if (state === 'guiding') {
      const s = stops[index];
      this.status(`Stop ${index + 1}/${n}`);
      this.el.targetName.textContent = `→ ${s.table}`;
    } else if (state === 'arrived') {
      this.status(`Stop ${index + 1}/${n} · drawer open`);
    } else if (state === 'done') {
      this.status(`Done · ${n} stop${n > 1 ? 's' : ''}`);
      this.el.targetName.textContent = '';
    }
  }

  openInspect(cab, handlers) {
    const t = cab.table;
    const m = this.model;
    this.inspected = cab;
    const share = m.totalCalls ? (100 * t.calls) / m.totalCalls : 0;
    const cols = t.columns.map((c) => {
      const badges = (c.pk ? '<span class="badge pk">PK</span>' : '') + (c.fk ? `<span class="badge fk" title="references ${esc(c.fk)}">FK</span>` : '');
      return `<tr><td>${esc(c.name)}${badges}</td><td class="type">${esc(c.type)}</td></tr>`;
    }).join('');
    const idx = t.indexes.length
      ? t.indexes.map((ix) => `<tr><td>${esc(ix.name)}${ix.unique ? '<span class="badge uq">UNIQUE</span>' : ''}</td><td class="type">${esc(ix.columns ? ix.columns.join(', ') : ix.definition)}</td></tr>`).join('')
      : '<tr><td class="type">No indexes listed</td></tr>';
    const rel = [
      ...t.fksOut.map((f) => `<tr><td>${esc(f.fromColumn)} →</td><td><span class="link" data-table="${esc(f.to)}">${esc(f.to)}</span>.${esc(f.toColumn)}</td></tr>`),
      ...t.fksIn.map((f) => `<tr><td>← <span class="link" data-table="${esc(f.from)}">${esc(f.from)}</span>.${esc(f.fromColumn)}</td><td class="type">references ${esc(f.toColumn)}</td></tr>`),
    ].join('') || '<tr><td class="type">No foreign keys</td></tr>';

    this.el.inspectBody.innerHTML = `
      <h2>${esc(t.label || t.name)}</h2>
      ${t.description ? `<p class="desc">${esc(t.description)}</p>` : ''}
      <div class="stats">
        <div class="stat"><b>${fmt(t.rowCount)}</b><span>rows</span></div>
        <div class="stat"><b>${fmt(t.calls)}</b><span>query calls · ${share.toFixed(1)}% of log</span><div class="heat"><i style="width:${(t.freq * 100).toFixed(0)}%"></i></div></div>
        <div class="stat"><b>${t.columns.length}</b><span>columns</span></div>
        <div class="stat"><b>${t.indexes.length}</b><span>indexes</span></div>
      </div>
      <h3>Columns</h3><table>${cols}</table>
      <h3>Indexes</h3><table>${idx}</table>
      <h3>Relationships</h3><table>${rel}</table>
      <div class="inspect-actions">
        <button data-act="select">Run SELECT here</button>
        <button data-act="go">Take me there</button>
      </div>`;
    this.el.inspect.classList.remove('hidden');
    this.el.inspectBody.querySelectorAll('.link').forEach((a) => a.addEventListener('click', () => handlers.inspectTable(a.dataset.table)));
    this.el.inspectBody.querySelector('[data-act="select"]').addEventListener('click', () => handlers.selectFrom(t.name));
    this.el.inspectBody.querySelector('[data-act="go"]').addEventListener('click', () => handlers.goTo(t.name));
  }

  closeInspect() {
    this.inspected = null;
    this.el.inspect.classList.add('hidden');
  }

  tickFps(dt) {
    this.frames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.el.fps.textContent = `${Math.round(this.frames / this.fpsTime)} fps`;
      this.frames = 0;
      this.fpsTime = 0;
    }
  }

  /** Top-down map: cabinets coloured by glow/state, cables, the floor path and the visitor. */
  drawMinimap(archive, camera, pathPoints, target) {
    const ctx = this.ctx;
    const cv = this.el.minimap;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.round(220 * dpr);
    const ch = Math.round(180 * dpr);
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = 220, H = 180, pad = 8;
    const b = archive.bounds;
    const s = Math.min((W - pad * 2) / (b.maxX - b.minX), (H - pad * 2) / (b.maxZ - b.minZ));
    const ox = (W - (b.maxX - b.minX) * s) / 2;
    const oz = (H - (b.maxZ - b.minZ) * s) / 2;
    const X = (x) => ox + (x - b.minX) * s;
    const Z = (z) => oz + (z - b.minZ) * s;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(20,26,36,0.9)';
    ctx.fillRect(X(b.minX), Z(b.minZ), (b.maxX - b.minX) * s, (b.maxZ - b.minZ) * s);
    ctx.strokeStyle = 'rgba(79,200,255,0.25)';
    ctx.strokeRect(X(b.minX) + 0.5, Z(b.minZ) + 0.5, (b.maxX - b.minX) * s - 1, (b.maxZ - b.minZ) * s - 1);

    // cables
    for (const c of archive.cables) {
      const a = c.curve.v0, d = c.curve.v3;
      const act = c.uniforms.uActive.value;
      ctx.strokeStyle = act > 0.1 ? `rgba(255,177,61,${0.4 + act * 0.6})` : `rgba(63,169,230,${0.12 + c.uniforms.uVisited.value * 0.3})`;
      ctx.lineWidth = act > 0.1 ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(X(a.x), Z(a.z));
      ctx.lineTo(X(d.x), Z(d.z));
      ctx.stroke();
    }
    // path
    if (pathPoints && pathPoints.length > 1) {
      ctx.strokeStyle = 'rgba(255,177,61,0.9)';
      ctx.setLineDash([3, 3]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      pathPoints.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Z(p.z)) : ctx.moveTo(X(p.x), Z(p.z))));
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // cabinets
    for (const c of archive.cabinets.values()) {
      const u = c.uniforms;
      let col;
      if (u.uActive.value > 0.3) col = `#${COLORS.active.getHexString()}`;
      else if (u.uVisited.value > 0.3) col = `#${COLORS.visited.getHexString()}`;
      else {
        const k = 0.25 + 0.75 * c.table.freq * (1 - u.uDim.value * 0.7);
        col = `rgba(79,200,255,${k.toFixed(2)})`;
      }
      ctx.fillStyle = col;
      const a = c.aabb;
      ctx.fillRect(X(a.minX), Z(a.minZ), Math.max(2, (a.maxX - a.minX) * s), Math.max(2, (a.maxZ - a.minZ) * s));
      if (c === target) {
        ctx.strokeStyle = '#ffd08a';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(X(a.minX) - 2.5, Z(a.minZ) - 2.5, (a.maxX - a.minX) * s + 5, (a.maxZ - a.minZ) * s + 5);
      }
    }
    // visitor
    const px = X(camera.position.x), pz = Z(camera.position.z);
    const dir = { x: 0, z: -1 };
    const e = camera.matrixWorld.elements; // -Z column = view direction
    dir.x = -e[8]; dir.z = -e[10];
    const ang = Math.atan2(dir.z, dir.x);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(px, pz);
    ctx.arc(px, pz, 26, ang - 0.6, ang + 0.6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(px, pz, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}
