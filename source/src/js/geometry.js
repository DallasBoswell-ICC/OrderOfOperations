/* ---------------- geometry ---------------- */
const snap = v => Math.round(v / G) * G;
const key = (x, y) => x + ',' + y;
// (a continuation can be turned, p.rot quarter turns clockwise: its connection points turn with it)
const rotQ = (p, dx, dy) => { for (let k = 0; k < (p.rot || 0); k++) [dx, dy] = [-dy, dx]; return [p.x + dx, p.y + dy]; };
// (a supply box: left, right and bottom; a continuation its top too)
const terms = p => p.t === 'tps' || p.t === 'cbt' ? [[-60, -120], [60, -120], [-60, 0], [60, 0], [-60, 120], [60, 120]].map(([u, v]) => [p.x + (p.fx ? -u : u), p.y + v]) : p.t === 'dpd' ? [[-60, 0], [60, -SP2_DY], [60, SP2_DY], [-60, DPD_DY], [60, DPD_DY - SP2_DY], [60, DPD_DY + SP2_DY]].map(([u, v]) => [p.x + (p.fx ? -u : u), p.y + v]) : p.t === 'xov' || p.t === 'dps' || p.t === 'cbd' ? [[-60, -SP2_DY], [60, -SP2_DY], [-60, SP2_DY], [60, SP2_DY]].map(([u, v]) => [p.x + (p.fx ? -u : u), p.y + v]) : p.t === 'sp2' ? [[-60, 0], [60, -SP2_DY], [60, SP2_DY]].map(([u, v]) => [p.x + (p.fx ? -u : u), p.y + v]) : p.t === 'stand' ? (p.st || []).map(([u, v]) => [p.x + u, p.y + v]) : isPwr3(p) ? [-PWR_DY, 0, PWR_DY].flatMap(dy => [[p.x - 40, p.y + dy], [p.x + 40, p.y + dy]]) : p.t === 'mtr' ? [-PWR_DY, 0, PWR_DY].map(dy => [p.x - TERM(p), p.y + dy]) : p.t === 'mt1' ? [-MT1_DY, MT1_DY].map(dy => [p.x - TERM(p), p.y + dy]) : p.t === 'xfm' ? [[-XFM_TX, -XFM_TY], [XFM_TX, -XFM_TY], [-XFM_TX, XFM_TY], [XFM_TX, XFM_TY], ...(p.ct ? [[0, XFM_TY]] : [])].map(([dx, dy]) => [p.x + dx, p.y + dy]) : p.t === 'gnd' ? [[0, -TERM(p)]].map(([dx, dy]) => rotQ(p, dx, dy)) : p.t === 'fu1' ? [[-TERM(p), 0], [TERM(p), 0]].map(([dx, dy]) => rotQ(p, dx, dy)) : isBox(p) ? [[-TERM(p), 0], [TERM(p), 0], [0, TERM(p)], ...(isJmp(p) ? [[0, -TERM(p)]] : [])].map(([dx, dy]) => rotQ(p, dx, dy)) : [[-TERM(p), 0], [TERM(p), 0]].map(([dx, dy]) => rotQ(p, dx, dy));   // (a supply box: left, right and bottom; a two-ended part, turned)
/* Fixed coordinates (Dallas, 2 Dec 2026, stage 1 of the coordinates rework): the circuit's own numbers never depend on
   the window. L1 is always x = 0 and the top of the sheet y = 0; the L2 bar is at x = W, just past the last part (never
   narrower than W_MIN), or where it was put by hand (W_USER, until a bar's handle is double-clicked). Fitting the
   circuit to the panel is the camera's job alone (camera.js): on a wide screen the circuit sits at its own width.
   (Superseded: the L2 bar moved out to the panel's right edge and the wires on it stretched to meet it.) */
let W = W_MIN, W_USER = null;
// the bars: which one (if any) a point at x is on. L1 is always at x = 0 and L2 at x = W (on supply boxes, neither)
const onBar = x => !barsOn() ? null : x === 0 ? 'L1' : x === W ? 'L2' : null;
const barX = b => b === 'L1' ? 0 : W;
function contentRight(floor = W_MIN) {
  let m = floor;
  for (const p of parts) m = Math.max(m, p.x + TERM(p) + 40);
  for (const w of wires) for (const x of [w.x1, w.x2]) if (x !== W || !barsOn()) m = Math.max(m, x + 20);
  m = Math.max(m, picExt().r + 30);   // (pictures on the panel)
  return Math.ceil(m / G) * G;
}
const contentH = () => { let m = picExt().b - 60; for (const p of parts) m = Math.max(m, p.y + 60); for (const w of wires) m = Math.max(m, w.y1, w.y2); return Math.max(400, snap(m + 120)); };
// move the L2 bar to x = nw: wire ends on it move with it
function setWidth(nw) {
  if (nw === W) return false;
  if (barsOn()) for (const w of wires) { if (w.x1 === W) w.x1 = nw; if (w.x2 === W) w.x2 = nw; }
  W = nw; normalize();
  return true;
}
// the circuit's own width: the L2 bar just past the last part, or where it was put
// (with supply boxes there's no L2 bar: the sheet is just as wide as the circuit)
function fitWidth() { return !barsOn() ? contentRight() + 120 : W_USER ? Math.max(contentRight(BAR_MIN), W_USER) : contentRight(); }
const BAR_MIN = 240;   // the shortest a circuit can be made by moving the bars
// how far right the L1 bar can move: up to 40 units short of the first part or wire corner
function leftRoom() {
  let m = Infinity;
  for (const p of parts) m = Math.min(m, p.x - TERM(p));
  for (const w of wires) for (const x of [w.x1, w.x2]) if (x !== 0) m = Math.min(m, x);
  return isFinite(m) ? Math.max(0, Math.floor((m - 40) / G) * G) : W - BAR_MIN;
}
// move the L1 bar dx to the right (or left, if dx is negative): the circuit stays where it is and the wires fastened
// to L1 shorten (or lengthen); as L1 is always x = 0, everything else shifts by -dx
function shiftL1(dx) {
  if (!dx) return;
  for (const p of parts) p.x -= dx;
  for (const v of PV) if (v.pic) v.pic.x -= dx;
  for (const w of wires) { if (w.x1 !== 0) w.x1 -= dx; if (w.x2 !== 0) w.x2 -= dx; }
  W -= dx; normalize();
}
// the panel's height in panel units: room for everything on it, and at least as tall as the window shows
let VIS_H1 = 400;   // how many panel units tall the view is at normal zoom (set by layoutStage)
function canvasH() {
  let m = editing && typeof cam !== 'undefined' && !cam.fit ? cam.y + VIS_H1 / cam.z : 0;   // (zoomed out while building: down to the bottom of the view, room to build in)
  for (const p of parts) m = Math.max(m, p.y + 60);
  for (const w of wires) m = Math.max(m, w.y1, w.y2);
  m = Math.max(m, picExt().b - 100);   // (pictures on the panel: room below them too)
  return Math.max(400, VIS_H1, snap(m + 120));
}
// how far right things can go: to the L2 bar, or with supply boxes, on past the sheet's edge (which then moves out)
const rightEdge = () => barsOn() ? W : Math.max(W + 400, workW());
// how wide the sheet is drawn: building on supply boxes, out to the right of the view, so there is room to build in
const workW = () => editing && !barsOn() && typeof cam !== 'undefined' ? Math.max(W, Math.ceil((cam.x + camW() / cam.z) / G) * G) : W;
function overlaps(p, x, y, t) {
  return parts.some(q => q !== p && Math.abs(q.x - x) < halfW(t) + halfW(q.t) && vClash(t, y, q.t, q.y));
}
// a part's spot: on the grid (or its ends would be off it, and no wire could meet them), clear of the bars and the top
const clampPart = (x, y, t) => { const h = halfW(t), up = n => Math.ceil(n / G) * G, down = n => Math.floor(n / G) * G;
  return [Math.min(down(rightEdge() - h - 40), Math.max(up(h + 40), snap(x))), Math.max(up(roomUp(t) + 20), snap(y))]; };
const clampX = x => Math.min(rightEdge(), Math.max(0, snap(x))), clampY = y => Math.max(40, snap(y));
