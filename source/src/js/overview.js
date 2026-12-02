/* =====================================================================
   the overview strip (Show: Overview)
   A thin miniature of the whole circuit down the right edge of the panel, live: the current flowing in its colours,
   coils that are in and lights that are lit. The box on it is what the panel is showing; press or drag on the strip
   to move the view there. It shows only when the circuit is too long to fit (and not in columns view, where all of
   it is in view anyway); the panel narrows to make room for it.
   ===================================================================== */
const ovEl = document.getElementById('overview'), ovCanvas = document.getElementById('ov-canvas'), ovBox = document.getElementById('ov-view');
const OV_W = 72;
let ovGeom = null, ovTimer = 0, ovLast = 0, ovSize = null, ovBoxKey = '';
// does the strip belong on screen? (decided as if it were there, so showing it never makes it unneeded)
function overviewWanted() {
  if (!SHOW.overview || (!editing && viewMode === 'columns')) return false;
  const pane = document.getElementById('pane1'), w = Math.max(1, pane.clientWidth - OV_W), h = pane.clientHeight || 1;
  // (needed only when the whole circuit can't be fitted into the panel: fitted, the view zooms out no further than a
  // quarter: camera.js zMin)
  return canvasH() > camW() * h / w / .25 + 1;
}
function showOverview() {
  const want = overviewWanted();
  // (already showing: brought up to date a few times a second at most, as while running: the panel is drawn again
  // often, and redrawing the strip each time slowed big circuits, e.g. the drill station's timers in Real Time)
  if (ovEl.hidden === !want) { if (want) overviewTick(); return; }
  ovEl.hidden = !want; ovSize = null;
  document.getElementById('pane1').classList.toggle('with-ov', want);
  fit(editing || viewMode === 'normal'); draw();
}
function drawOverview() {
  if (ovEl.hidden) return;
  ovLast = performance.now();
  // (its size read only when it is shown or the window changes: reading it every time forces the browser to lay out the
  // whole page there and then, which with a big circuit running cost more than the drawing itself)
  if (!ovSize) { const b = ovEl.getBoundingClientRect(); ovSize = { width: b.width, height: b.height }; }
  const r = ovSize, dpr = window.devicePixelRatio || 1, cw = Math.max(1, Math.round(r.width * dpr)), ch = Math.max(1, Math.round(r.height * dpr));
  if (ovCanvas.width !== cw || ovCanvas.height !== ch) { ovCanvas.width = cw; ovCanvas.height = ch; }
  const H = canvasH(), pad = 6 * dpr, s = Math.min((cw - 2 * pad) / W, (ch - 2 * pad) / H), ox = (cw - W * s) / 2, oy = pad;
  ovGeom = { s: s / dpr, ox: ox / dpr, oy: oy / dpr };
  const c = ovCanvas.getContext('2d');
  c.clearRect(0, 0, cw, ch);
  c.setTransform(s, 0, 0, s, ox, oy);
  c.fillStyle = '#404040'; c.fillRect(0, 0, W, H);
  c.lineCap = 'round';
  // the wiring: a dark channel, then the wire (in its colour where current is flowing)
  c.strokeStyle = '#262626'; c.lineWidth = Math.max(22, 2 / s * dpr);
  c.beginPath(); for (const w of wires) { c.moveTo(w.x1, w.y1); c.lineTo(w.x2, w.y2); } c.stroke();
  c.lineWidth = Math.max(9, 1.4 / s * dpr);
  if (!editing && NET && NET.subs && typeof tl !== 'undefined' && tl && tl.length >= NET.nodes.length) {   // (once the run has started)
    // (one stroke for each colour: cheap enough to keep up while running, even on a slow computer)
    const by = new Map();
    for (const sb of NET.subs) { const col = lit(sb.a, simT) && lit(sb.b, simT) ? showCol(sb.b, simT) : null; if (!col) continue; let q = by.get(col); if (!q) by.set(col, q = []); q.push(sb); }
    for (const [col, q] of by) { c.strokeStyle = col; c.beginPath(); for (const sb of q) { c.moveTo(sb.x1, sb.y1); c.lineTo(sb.x2, sb.y2); } c.stroke(); }
  } else { c.strokeStyle = '#5e5e5e'; c.beginPath(); for (const w of wires) { c.moveTo(w.x1, w.y1); c.lineTo(w.x2, w.y2); } c.stroke(); }
  // the parts: buttons and selectors in their colour, coils and lights lit when in
  for (const p of parts) {
    const h = BODYH(p.t), on = !editing && LOADT(p.t) && coilOn[p.id];
    c.fillStyle = p.t === 'con' ? (!editing && CON[p.id] && CON[p.id].shut ? coilColour(p.L) : '#2a2a2a') : p.t === 'lamp' ? (on ? lampColour(p) : '#2a2a2a') : p.t === 'coil' || p.t === 'sol' ? (on ? p.color : '#2a2a2a') : (!editing && p.t === 'btn' && down[p.L] ? GREY : p.color);
    c.strokeStyle = p.t === 'con' ? coilColour(p.L) : p.t === 'lamp' ? lampColour(p) : p.color; c.lineWidth = Math.max(3, 1 / s * dpr);
    if (isPwr3(p) || p.t === 'mtr' || p.t === 'mt1') { const w = p.t === 'mtr' ? MTR_W : p.t === 'mt1' ? MT1_W : BOX; c.fillStyle = '#2a2a2a'; c.strokeStyle = p.t === 'mtr' || p.t === 'mt1' ? MTR_COL : pwrEdge(p); c.fillRect(p.x - w / 2, p.y - h / 2, w, h); c.strokeRect(p.x - w / 2, p.y - h / 2, w, h); }
    else if (p.t === 'xfm') { c.fillRect(p.x - XFM_W / 2, p.y - XFM_H / 2, XFM_W, XFM_H); c.strokeRect(p.x - XFM_W / 2, p.y - XFM_H / 2, XFM_W, XFM_H); }
    else if (LOADT(p.t) && !isSolT(p.t)) { c.beginPath(); c.arc(p.x, p.y, h / 2, 0, 2 * Math.PI); c.fill(); c.stroke(); }
    else { c.fillRect(p.x - h / 2, p.y - h / 2, h, h); c.strokeRect(p.x - h / 2, p.y - h / 2, h, h); }
  }
  if (barsOn()) { c.fillStyle = '#d9c27a'; c.fillRect(0, 0, BAR, H); c.fillRect(W - BAR, 0, BAR, H); }
  c.setTransform(1, 0, 0, 1, 0, 0);
  ovView();
}
// the box showing what the panel is looking at
function ovView() {
  if (ovEl.hidden || !ovGeom) return;
  const { s, ox, oy } = ovGeom, vw = viewW(), vh = viewH();
  const x = ox + Math.max(0, cam.x) * s, y = oy + Math.max(0, cam.y) * s, w = Math.min(W, vw) * s, h = Math.min(canvasH(), vh) * s;
  // (only when it has moved: setting its style marks the page for laying out again, and with a big circuit running the
  // next frame then paid for laying out the whole panel)
  const k = [x, y, w, h].map(v => Math.round(v * 10)).join(); if (k === ovBoxKey) return; ovBoxKey = k;
  Object.assign(ovBox.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
}
// while running, kept up with the current (a few times a second, not every frame)
function overviewTick() {
  if (ovEl.hidden) return;
  // (while current is still on the move, only every 2 s; then once it settles: a big circuit's run is not held up by
  // the strip, which on a slow computer would show in how fast the current travels)
  const busy = !editing && typeof busyQueue === 'function' && busyQueue();
  const due = (busy ? 2000 : 250) - (performance.now() - ovLast);
  if (due <= 0) drawOverview(); else if (!ovTimer) ovTimer = setTimeout(() => { ovTimer = 0; drawOverview(); }, due);
}
ovEl.addEventListener('pointerdown', e => {
  if (e.button !== 0 || !ovGeom) return;
  e.preventDefault(); try { ovEl.setPointerCapture(e.pointerId); } catch (_) {}
  const go = ev => { const r = ovEl.getBoundingClientRect(), x = (ev.clientX - r.left - ovGeom.ox) / ovGeom.s, y = (ev.clientY - r.top - ovGeom.oy) / ovGeom.s;
    cam.fit = false; cam.x = x - viewW() / 2; cam.y = y - viewH() / 2; applyCam(); };
  go(e);
  const up = () => { ovEl.removeEventListener('pointermove', go); ovEl.removeEventListener('pointerup', up); };
  ovEl.addEventListener('pointermove', go); ovEl.addEventListener('pointerup', up);
});
window.addEventListener('resize', () => { ovSize = null; showOverview(); });
