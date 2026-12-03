/* =====================================================================
   Page Layout (Dallas, 1 Dec 2026): the sheets of paper drawn over the circuit while building, so you can see before you print what goes on which sheet.
   The print (Print, and Open in Print Builder: since 3 Dec 2026 one print, Print Builder's) breaks its sheets where these pages break,
   in their orientation, each sheet laid out with the print's own spacing.
   - Each circuit keeps its own page setup (saved in its file as pg): its Scale (Fit Width, the largest of the steps
     that puts the whole width on one sheet, or a percentage: 100% = Print Builder's own size, a unit 1/312.5 in), and
     Portrait or Landscape (letter paper).
   - Pages run across, then down. Across, a page is as wide as the paper lets it be. Down, each page ends at a
     suggested break: the lowest gap between rungs on it (nothing cut in two). A break can be dragged up (or down, as
     far as the page reaches) to put it where you want it; it is then yours (drawn solid) and kept in the file;
     double-click one of yours to give it back to the program; Reset Breaks gives them all back.
   - Pages start at the top of the sheet (y = 0) and just left of the L1 bar's rung numbers (x = PG_X0).
   The drawing area of a sheet is Print Builder's: the paper less its margins and frame, and the title block.
   ===================================================================== */
const PG_KEY = 'oo-circuit-builder:page-view';
const PG_STEPS = [100, 90, 80, 75, 70, 67, 60, 50, 40, 33, 25];
const PG_AREA = { P: [2331, 2722], L: [3112, 1941] };   // (a letter sheet's room for the drawing, in print units: Print Builder's drawW and drawH)
const PG_X0 = -100;
var PAGEV = false;                       // the page view shown (a setting of this computer's)
var PAGE = { s: 'fit', l: false, b: [] }; // the circuit's page setup: scale ('fit' or a percentage), landscape, the breaks set by hand
try { PAGEV = localStorage.getItem(PG_KEY) === '1'; } catch (_) {}
const pageDefault = () => ({ s: 'fit', l: false, b: [] });
// (in the circuit's file: only what isn't the default)
const pageSave = () => PAGE.s === 'fit' && !PAGE.l && !PAGE.b.length ? null : { ...(PAGE.s !== 'fit' ? { s: PAGE.s } : {}), ...(PAGE.l ? { l: 1 } : {}), ...(PAGE.b.length ? { b: PAGE.b.slice() } : {}) };
function pageRead(o) {
  const p = pageDefault(); if (!o || typeof o !== 'object') return p;
  if (PG_STEPS.includes(+o.s)) p.s = +o.s;
  p.l = !!o.l;
  if (Array.isArray(o.b)) p.b = [...new Set(o.b.map(Number).filter(v => Number.isFinite(v) && v > 0 && v < 1e6).map(v => Math.round(v)))].sort((a, c) => a - c).slice(0, 200);
  return p;
}

// how far the print reaches: as the Print Diagram draws it (on the bars, L2 just past the last part; a coil's
// cross-references to its right)
function pageExtent() {
  const bars = barsOn(), xs = [], ys = [];
  for (const p of parts) for (const t of terms(p)) { xs.push(t[0]); ys.push(t[1]); }
  for (const w of wires) { for (const x of [w.x1, w.x2]) if (!bars || x !== W) xs.push(x); ys.push(w.y1, w.y2); }
  if (!xs.length) return { r: 400, b: 300 };
  const RX = bars ? Math.min(W, Math.ceil((Math.max(...xs) + 120) / G) * G) : Math.max(...xs);
  return { r: RX + (parts.some(p => p.t === 'coil') ? 190 : 0) + 60, b: Math.max(...ys) + 70 };
}
// the scale in use (1 = 100%)
function pageScale(ext = pageExtent()) {
  if (PAGE.s !== 'fit') return PAGE.s / 100;
  const room = PG_AREA[PAGE.l ? 'L' : 'P'][0];
  for (const s of PG_STEPS) if ((ext.r - PG_X0) * s / 100 <= room) return s / 100;
  return PG_STEPS[PG_STEPS.length - 1] / 100;
}
// where a page may end: not through a part (or its name), nor just over a level wire (its number sits above it);
// and how many wires run on over a break there (a long upright, a rail, counts for little). Both kept as arrays down
// the circuit, 5 units a step, so finding the breaks costs next to nothing (Dallas, 1 Dec 2026: the page view was slow)
function pageRows(bottom) {
  const N = Math.max(1, Math.ceil(bottom / 5) + 2), busy = new Int32Array(N + 1), cross = new Float64Array(N + 1), at = y => Math.max(0, Math.min(N, Math.floor(y / 5)));
  const mark = (a, b) => { const i = Math.ceil(a / 5 + 1e-9), j = Math.floor(b / 5 - 1e-9); if (j >= i && i <= N) { busy[Math.max(0, i)]++; busy[Math.min(N, j + 1)]--; } };   // (open interval (a, b))
  for (const p of parts) { const r = selRect(p); mark(r.y - 6, r.y + r.height + 6); }
  for (const w of wires) {
    if (w.y1 === w.y2) mark(w.y1 - 34, w.y1 + 10);
    else if (!onBar(w.x1)) { const a = Math.min(w.y1, w.y2), b = Math.max(w.y1, w.y2), v = b - a > 600 ? .2 : 1, i = Math.ceil(a / 5 + 1e-9), j = Math.floor(b / 5 - 1e-9); if (j >= i) { cross[at(i * 5)] += v; cross[Math.min(N, j + 1)] -= v; } }
  }
  for (let i = 1; i <= N; i++) { busy[i] += busy[i - 1]; cross[i] += cross[i - 1]; }
  return { free: y => y % 5 === 0 && y / 5 <= N ? busy[y / 5] === 0 : true, cross: y => y / 5 <= N ? cross[y / 5] : 0 };
}
// the pages: their scale, size (in circuit units), columns (left edges) and rows (each page's top, and the next one's).
// Worked out once each time the panel is drawn (draw clears it); the print works it out afresh
var PG_GEOM = null;
function pageGeom(fresh) {
  if (PG_GEOM && !fresh) return PG_GEOM;
  const ext = pageExtent(), f = pageScale(ext), [aw, ah] = PG_AREA[PAGE.l ? 'L' : 'P'];
  const FW = aw / f, FH = ah / f, cols = Math.max(1, Math.ceil((ext.r - PG_X0) / FW));
  const xs = Array.from({ length: cols }, (_, i) => PG_X0 + i * FW);
  const R = pageRows(ext.b + FH), cuts = [0], mine = [];
  let t = 0;
  while (t + FH < ext.b) {
    const lim = t + FH, own = PAGE.b.find(y => y > t + 20 && y <= lim);
    let c = own;
    // (suggested: a gap between rungs where the fewest wires run on over the break (each one a pair of arrows; a long
    // upright, a rail, counts for little, so a rung is kept with its branches), weighed against the room it would leave
    // empty at the foot of the page)
    if (c == null) { c = lim; let best = Infinity;
      for (let y = Math.floor(lim / 5) * 5; y > t + FH * .35; y -= 5) if (R.free(y)) { const n = R.cross(y) + 3 * (lim - y) / FH; if (n < best - 1e-9) { best = n; c = y; } } }
    cuts.push(c); mine.push(own != null); t = c;
  }
  cuts.push(t + FH);   // (the last page: all of it, so you can see the room left on it)
  return (PG_GEOM = { f, land: PAGE.l, FW, FH, xs, cuts, mine, ext });
}
// the camera: the pages kept in view (see camera.js, views.js)
const pgOn = () => PAGEV && editing && !LAYOUT;
const pgCamX0 = () => pgOn() ? PG_X0 - 60 : -SHEET_M;
function pgCamW() { if (!pgOn()) return 0; const g = pageGeom(); return Math.max(W + SHEET_M, g.xs[g.xs.length - 1] + g.FW + 60) - pgCamX0(); }
function pgBottom() { if (!pgOn()) return 0; const g = pageGeom(); return g.cuts[g.cuts.length - 1] + 60; }

// ---- drawn over the circuit (from draw, after everything else)
function drawPages(target) {
  if (!pgOn()) return;
  const g = pageGeom(), k = 1 / g.f, x0 = g.xs[0], x1 = g.xs[g.xs.length - 1] + g.FW, y1 = g.cuts[g.cuts.length - 1], P = 1e5;
  const L = el('g', { class: 'pg-layer' }, target);
  el('path', { d: `M${x0 - P} ${-P}H${x1 + P}V${y1 + P}H${x0 - P}Z M${x0} 0V${y1}H${x1}V0Z`, 'fill-rule': 'evenodd', fill: 'rgba(16,19,24,.6)', 'pointer-events': 'none' }, L);
  const n = g.cuts.length - 1;
  for (let r = 0; r < n; r++) for (let c = 0; c < g.xs.length; c++) {
    const x = g.xs[c], y = g.cuts[r], h = g.cuts[r + 1] - y, num = r * g.xs.length + c + 1;
    el('text', { x: x + g.FW / 2, y: y + Math.min(h, g.FH) / 2 + 150 * k, 'text-anchor': 'middle', 'font-size': 440 * k, 'font-weight': 800, fill: 'rgba(120,170,255,.13)', 'pointer-events': 'none', 'font-family': 'Arial, sans-serif' }, L).textContent = 'Page ' + num;
    el('text', { x: x + 24 * k, y: y + 70 * k, 'font-size': 56 * k, 'font-weight': 700, fill: '#7fb2ff', 'pointer-events': 'none', 'font-family': 'Arial, sans-serif' }, L).textContent = `Sheet ${num}`;
  }
  // the outline, and the lines between pages across (fixed: the paper's width)
  el('rect', { x: x0, y: 0, width: x1 - x0, height: y1, fill: 'none', stroke: '#3d8bff', 'stroke-width': 6 * k, 'pointer-events': 'none' }, L);
  for (let c = 1; c < g.xs.length; c++) el('line', { x1: g.xs[c], y1: 0, x2: g.xs[c], y2: y1, stroke: '#3d8bff', 'stroke-width': 5 * k, 'stroke-dasharray': `${40 * k} ${24 * k}`, 'pointer-events': 'none' }, L);
  // the breaks down: dashed where the program put them, solid where you did; drag one to move it
  for (let i = 1; i < n; i++) {
    const y = g.cuts[i], own = g.mine[i - 1], bg = el('g', { class: 'pg-break', 'data-i': i, cursor: 'ns-resize' }, L);
    el('line', { x1: x0, y1: y, x2: x1, y2: y, stroke: 'transparent', 'stroke-width': Math.max(24, 30 * k) }, bg);
    el('line', { x1: x0, y1: y, x2: x1, y2: y, stroke: '#3d8bff', 'stroke-width': (own ? 7 : 5) * k, ...(own ? {} : { 'stroke-dasharray': `${40 * k} ${24 * k}` }) }, bg);
    bg.addEventListener('pointerdown', e => pageBreakDrag(e, i, g));
    bg.addEventListener('dblclick', e => { e.stopPropagation(); if (!own) return; snapshot(); PAGE.b = PAGE.b.filter(v => v !== y); draw(); say('That page break is the program\'s again'); });
  }
}
// dragging a break: it goes where you let go (no further down than its page reaches, no higher than a tenth of it)
function pageBreakDrag(e, i, g) {
  if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
  const was = g.cuts[i], top = g.cuts[i - 1], lo = top + g.FH * .1, hi = top + g.FH, line = e.currentTarget.lastChild, hit = e.currentTarget.firstChild;
  let y = was;
  const mv = ev => { y = Math.round(Math.min(hi, Math.max(lo, pt(ev).y)) / 5) * 5; for (const q of [line, hit]) { q.setAttribute('y1', y); q.setAttribute('y2', y); } };
  const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
    if (y === was) return;
    snapshot(); PAGE.b = PAGE.b.filter(v => v !== was && !(v > top && v <= y)); PAGE.b.push(y); PAGE.b.sort((a, c) => a - c);
    draw(); say(`Page ${i} now ends there (double-click the line to give it back)`); };
  document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
}

// ---- the Page group on the Home tab
function showPageUI() {
  const b = document.getElementById('pg-toggle'); if (!b) return;
  b.setAttribute('aria-pressed', String(PAGEV));
  const sc = document.getElementById('pg-scale'), ext = pageExtent();
  sc.options[0].textContent = PAGE.s === 'fit' ? `Fit Width (${Math.round(pageScale(ext) * 100)}%)` : 'Fit Width';
  sc.value = String(PAGE.s);
  for (const o of document.querySelectorAll('[data-pgo]')) o.setAttribute('aria-pressed', String((o.dataset.pgo === 'L') === PAGE.l));
  document.getElementById('pg-reset').disabled = !PAGE.b.length;
}
function setPageView(on) {
  PAGEV = on; try { localStorage.setItem(PG_KEY, on ? '1' : '0'); } catch (_) {}
  // (turned on: zoomed out so a whole page is in view, at the top left of the first)
  if (on) { const g = pageGeom(); cam = { x: pgCamX0(), y: 0, z: Math.min(1, Math.max(ZFAR, VIS_H1 / (g.FH + 120))), fit: false }; } else fitView();
  draw();
}
{
  const b = document.getElementById('pg-toggle');
  if (b) {
    b.addEventListener('click', () => setPageView(!PAGEV));
    document.getElementById('pg-scale').addEventListener('change', e => { snapshot(); PAGE.s = e.target.value === 'fit' ? 'fit' : +e.target.value; draw(); });
    for (const o of document.querySelectorAll('[data-pgo]')) o.addEventListener('click', () => { const l = o.dataset.pgo === 'L'; if (l === PAGE.l) return; snapshot(); PAGE.l = l; draw(); });
    document.getElementById('pg-reset').addEventListener('click', () => { if (!PAGE.b.length) return; snapshot(); PAGE.b = []; draw(); say('Every page break is the program\'s again'); });
  }
}
