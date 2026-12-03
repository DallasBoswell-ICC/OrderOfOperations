/* ---------------- keeping wires attached ----------------
   A wire attached to a part is followed back along its run of straight pieces (through plain corners) to the first
   place it really joins something: another part, a junction, a bar. When the part moves, that whole run is redrawn
   from there to the part's new position with tidy right-angle bends, so wires never pile up into staircases. */
const onSeg = (w, x, y) => (w.y1 === w.y2 && y === w.y1 && x > Math.min(w.x1, w.x2) && x < Math.max(w.x1, w.x2)) || (w.x1 === w.x2 && x === w.x1 && y > Math.min(w.y1, w.y2) && y < Math.max(w.y1, w.y2));
const isEnd = (w, x, y) => (w.x1 === x && w.y1 === y) || (w.x2 === x && w.y2 === y);
function pointInfo(x, y, skip = new Set(), skipPart = null) {
  let ends = 0, interior = false, term = false;
  const skipP = skipPart instanceof Set ? skipPart : new Set(skipPart ? [skipPart] : []);
  for (const w of wires) { if (skip.has(w)) continue; if (isEnd(w, x, y)) ends++; else if (onSeg(w, x, y)) interior = true; }
  for (const q of parts) if (!skipP.has(q)) for (const [tx, ty] of terms(q)) if (tx === x && ty === y) term = true;
  return { ends, interior, term, bar: !!onBar(x) };
}
const connects = i => i.ends > 0 || i.interior || i.term || i.bar;
function chainFrom(S, w, stop) {
  const segs = [w]; let cur = w, at = S;
  for (let guard = 0; guard < 200; guard++) {
    const o = cur.x1 === at[0] && cur.y1 === at[1] ? [cur.x2, cur.y2] : [cur.x1, cur.y1];
    const inf = pointInfo(o[0], o[1]);
    if (inf.term || inf.interior || inf.bar || inf.ends !== 2) return { segs, far: o };
    const next = wires.find(x => x !== cur && isEnd(x, o[0], o[1]));
    if (!next || segs.includes(next) || (stop && stop.has(next))) return { segs, far: o };
    segs.push(next); cur = next; at = o;
  }
  return { segs, far: at };
}
// a tidy path from F to M: straight if they line up, otherwise one or two right-angle bends, arriving level with M
function route(F, fOri, M, xKeep) {
  if (F[0] === M[0] && F[1] === M[1]) return [];
  if (F[0] === M[0] || F[1] === M[1]) return [[F[0], F[1], M[0], M[1]]];
  if (fOri === 'v') return [[F[0], F[1], F[0], M[1]], [F[0], M[1], M[0], M[1]]];
  const lo = Math.min(F[0], M[0]), hi = Math.max(F[0], M[0]);
  const xm = xKeep !== null && xKeep > lo && xKeep < hi ? xKeep : Math.min(hi - G, Math.max(lo + G, snap((F[0] + M[0]) / 2)));
  return [[F[0], F[1], xm, F[1]], [xm, F[1], xm, M[1]], [xm, M[1], M[0], M[1]]].filter(q => q[0] !== q[2] || q[1] !== q[3]);
}
// the wiring with a group of parts and wires shifted by (dx, dy): wires joining the group to the rest of the
// circuit are redrawn from where they join the rest; also where the moved part ends would make new connections
/* a wire that something joins partway along (another wire's end, or a part's end) is cut there first, so a run
   being redrawn stops at that junction instead of carrying on past it (the pieces join up again afterwards) */
function splitAtJoints(ws, wireIds) {
  const pts = [];
  for (const w of ws) pts.push([w.x1, w.y1], [w.x2, w.y2]);
  for (const q of parts) pts.push(...terms(q));
  const out = [];
  for (const w of ws) {
    const cut = pts.filter(([x, y]) => onSeg(w, x, y)).map(([x, y]) => w.y1 === w.y2 ? x : y);
    if (!cut.length) { out.push(w); continue; }
    const hz = w.y1 === w.y2, a = hz ? w.x1 : w.y1, b = hz ? w.x2 : w.y2, dir = Math.sign(b - a);
    const stops = [...new Set(cut)].sort((u, v) => (u - v) * dir).concat([b]);
    let prev = a;
    stops.forEach((c, i) => {
      const seg = hz ? [prev, w.y1, c, w.y1] : [w.x1, prev, w.x1, c];
      const piece = i === 0 ? { id: w.id, x1: seg[0], y1: seg[1], x2: seg[2], y2: seg[3] } : Wr(...seg);
      if (i > 0 && wireIds && wireIds.has(w.id)) wireIds.add(piece.id);
      out.push(piece); prev = c;
    });
  }
  return out;
}
/* Moving (stage 2 step 3, Dallas, 2 Dec 2026): what follows a moved part is what the wire model records as fastened to
   it. A wire that only passes over a part's end, or a part's end that only sits on a wire, is left where it is. Each
   piece of wiring is cut where the recorded paths are cut (a junction), not wherever something touches it, and a run
   being redrawn is followed along its own path to where that path ends. The paths redrawn are handed to the model
   as they are (WM_DRAWN), keeping what each end is fastened to, so the move adds no joins along the way. */
function movedGroup(partIds, wireIds0, dx, dy, termIds) {
  const M = ensureModel(), saved = wires, wireIds = new Set(wireIds0);
  const segP = new Map(); wires = splitByPath(wires, wireIds, M, segP);
  try { const r = movedGroup1(partIds, wireIds, dx, dy, termIds || new Set(), M, segP); WM_DRAWN = r.paths; return r; } finally { wires = saved; }
}
// (each piece of wiring cut where the recorded paths along it change; segP: the path each piece is on)
function splitByPath(ws, wireIds, M, segP) {
  const idx = new Map();   // line ('h' + y or 'v' + x) -> [lo, hi, path]
  for (const w of M.wires) for (let k = 0; k < w.pts.length - 1; k++) { const [p1, p2] = [w.pts[k], w.pts[k + 1]]; if (p1[0] === p2[0] && p1[1] === p2[1]) continue;
    const h = p1[1] === p2[1], key = h ? 'h' + p1[1] : 'v' + p1[0], lo = h ? Math.min(p1[0], p2[0]) : Math.min(p1[1], p2[1]), hi = h ? Math.max(p1[0], p2[0]) : Math.max(p1[1], p2[1]);
    if (!idx.has(key)) idx.set(key, []); idx.get(key).push([lo, hi, w]); }
  const out = [];
  for (const w of ws) {
    const h = w.y1 === w.y2, key = h ? 'h' + w.y1 : 'v' + w.x1, a = h ? w.x1 : w.y1, b = h ? w.x2 : w.y2, lo = Math.min(a, b), hi = Math.max(a, b);
    const on = (idx.get(key) || []).filter(([u, v]) => u < hi && v > lo);
    const cuts = [...new Set([lo, hi, ...on.flatMap(([u, v]) => [u, v]).filter(c => c > lo && c < hi)])].sort((u, v) => u - v);
    let runs = [];
    for (let i = 0; i < cuts.length - 1; i++) { const m = (cuts[i] + cuts[i + 1]) / 2, P = (on.find(([u, v]) => u < m && v > m) || [])[2] || null, l = runs[runs.length - 1];
      if (l && l[2] === P) l[1] = cuts[i + 1]; else runs.push([cuts[i], cuts[i + 1], P]); }
    if (b < a) runs = runs.reverse().map(([u, v, P]) => [v, u, P]);
    runs.forEach(([u, v, P], i) => {
      const seg = h ? [u, w.y1, v, w.y1] : [w.x1, u, w.x1, v];
      const piece = i === 0 ? { ...w, x1: seg[0], y1: seg[1], x2: seg[2], y2: seg[3] } : Wr(...seg);
      if (i > 0 && wireIds.has(w.id)) wireIds.add(piece.id);
      segP.set(piece, P); out.push(piece); });
  }
  return out;
}
function movedGroup1(partIds, wireIds, dx, dy, termIds, M, segP) {
  const P = parts.filter(p => partIds.has(p.id)), PS = new Set(P), K = (x, y) => x + ',' + y;
  // a selected terminal on a bar moves with the group, but only up or down: it slides along its bar
  const onSelBar = (x, y) => !!onBar(x) && termIds.has(termKey(x, y));
  const to = (x, y) => onSelBar(x, y) ? [x, y + dy] : [x + dx, y + dy];
  const endPt = (w, s) => s === 'a' ? w.pts[0] : w.pts[w.pts.length - 1];
  // where a recorded path is fastened to a part that is staying put, or to a bar
  const fixed = new Set(); for (const w of M.wires) for (const s of ['a', 'b']) { const e = w[s], [x, y] = endPt(w, s);
    if (e && ((e.pid != null && !partIds.has(e.pid)) || (e.bar && !onSelBar(x, y)))) fixed.add(K(x, y)); }
  // a selected wire fastened to a part that is staying put (or to a bar) stays fastened: it is redrawn, not carried along
  const WS = wires.filter(w => wireIds.has(w.id) && !fixed.has(K(w.x1, w.y1)) && !fixed.has(K(w.x2, w.y2)));
  const pts = new Map(), free = new Set();   // (free: points moved because a carried wire ends there: anything ending there follows)
  for (const p of P) for (const [x, y] of terms(p)) pts.set(K(x, y), [x + dx, y + dy]);
  for (const w of WS) for (const [x, y] of [[w.x1, w.y1], [w.x2, w.y2]]) { pts.set(K(x, y), to(x, y)); free.add(K(x, y)); }
  for (const k of termIds) { const [s, y] = k.split(':'), x = s === 'L1' ? 0 : W; if (wires.some(w => isEnd(w, x, +y))) { pts.set(K(x, +y), [x, +y + dy]); free.add(K(x, +y)); } }
  // does this piece's path follow a moved point? (at a part's end, only a path fastened to that part there, or loose)
  const follows = (w, x, y) => { const Pw = segP.get(w); if (!Pw) return true; if (free.has(K(x, y))) return true;
    for (const s of ['a', 'b']) { const [ex, ey] = endPt(Pw, s); if (ex === x && ey === y) { const e = Pw[s]; return !e || (e.pid != null && partIds.has(e.pid)); } }
    return false; };
  // a run followed along its own path from a point to where the path ends (or something already moving)
  const chain = (S, w, used) => pathChain(S, w, segP, used);
  const used = new Set(WS), add = WS.map(w => Object.assign([...to(w.x1, w.y1), ...to(w.x2, w.y2)], { id: w.id, P: segP.get(w) }));
  const tag = (pieces, Pw) => pieces.map(q => Object.assign(q, { P: Pw }));
  for (const [k, NM] of pts) {
    const [x, y] = k.split(',').map(Number);
    for (const w of wires) {
      if (used.has(w) || !isEnd(w, x, y) || !follows(w, x, y)) continue;
      const ch = chain([x, y], w, used); ch.segs.forEach(q => used.add(q));
      if (pts.has(K(...ch.far))) { ch.segs.forEach(q => add.push(Object.assign([q.x1 + dx, q.y1 + dy, q.x2 + dx, q.y2 + dy], { P: segP.get(q) }))); continue; }
      const last = ch.segs[ch.segs.length - 1], fOri = last.y1 === last.y2 ? 'h' : 'v';
      const v = [...ch.segs].reverse().find(q => q.x1 === q.x2);
      add.push(...tag(route(ch.far, fOri, NM, v ? v.x1 : null), segP.get(w)));
    }
    // an end sitting right on the end of a part that stays put (or on a bar), joined with no wire between: a wire is
    // drawn to keep them joined
    if ((dx || dy) && !onSelBar(x, y) && (!!onBar(x) || parts.some(q => !partIds.has(q.id) && terms(q).some(([a, b]) => a === x && b === y))) && joinedThere(M, x, y, partIds))
      add.push(...route([x, y], 'h', NM, null));
  }
  // where a moved part's end comes down on something it will be joined to: another part's end, a bar, or a loose end
  const hits = [];
  if (dx || dy) for (const p of P) for (const [x, y] of terms(p)) { const n = [x + dx, y + dy]; if (pts.has(K(...n))) continue;
    const loose = M.wires.some(w => ['a', 'b'].some(s => !w[s] && endPt(w, s)[0] === n[0] && endPt(w, s)[1] === n[1]) && wires.some(q => segP.get(q) === w && !used.has(q)));
    if (loose || !!onBar(n[0]) || parts.some(q => !PS.has(q) && terms(q).some(([a, b]) => a === n[0] && b === n[1]))) hits.push(n); }
  // each recorded path the move redrew, as one path again with its ends fastened as before (moved with what they are on)
  const paths = [];
  const byP = new Map(); for (const q of used) if (segP.get(q) && !byP.has(segP.get(q))) byP.set(segP.get(q), []);
  for (const q of add) if (q.P) { if (!byP.has(q.P)) byP.set(q.P, []); byP.get(q.P).push(q); }
  for (const [Pw, list] of byP) {
    const pieces = list.concat(wires.filter(q => segP.get(q) === Pw && !used.has(q)).map(q => [q.x1, q.y1, q.x2, q.y2])).filter(q => q[0] !== q[2] || q[1] !== q[3]);
    const moveEnd = s => { const [x, y] = endPt(Pw, s), e = Pw[s]; return pts.has(K(x, y)) && (!e || e.n != null || (e.pid != null && partIds.has(e.pid)) || (e.bar && onSelBar(x, y))) ? pts.get(K(x, y)) : [x, y]; };
    const A = moveEnd('a'), B = moveEnd('b'), left = new Set(pieces.keys()), out = [A]; let at = A;
    if (!pieces.length) { if (A[0] === B[0] && A[1] === B[1]) paths.push({ pts: [A], a: Pw.a && { ...Pw.a }, b: Pw.b && { ...Pw.b } }); continue; }   // (drawn up to nothing: its two ends now one)
    while (left.size) { const i = [...left].find(j => { const q = pieces[j]; return (q[0] === at[0] && q[1] === at[1]) || (q[2] === at[0] && q[3] === at[1]); }); if (i == null) break;
      const q = pieces[i]; left.delete(i); at = q[0] === at[0] && q[1] === at[1] ? [q[2], q[3]] : [q[0], q[1]]; out.push(at); }
    if (left.size || at[0] !== B[0] || at[1] !== B[1]) continue;   // (not one path any more: read afresh)
    paths.push({ pts: out, a: Pw.a && { ...Pw.a }, b: Pw.b && { ...Pw.b } });
  }
  return { wires: wires.filter(w => !used.has(w)).concat(add.map(q => q.id ? { id: q.id, x1: q[0], y1: q[1], x2: q[2], y2: q[3] } : Wr(q[0], q[1], q[2], q[3]))), hits, paths };
}
// a run followed along its own recorded path, from a point on it to where the path ends (or something already moving)
function pathChain(S, w, segP, used = new Set()) {
  const Pw = segP.get(w), segs = [w], at0 = s => s === 'a' ? Pw.pts[0] : Pw.pts[Pw.pts.length - 1]; let cur = w, at = S;
  for (let g = 0; g < 400; g++) {
    const o = cur.x1 === at[0] && cur.y1 === at[1] ? [cur.x2, cur.y2] : [cur.x1, cur.y1];
    if (!Pw || (at0('a')[0] === o[0] && at0('a')[1] === o[1]) || (at0('b')[0] === o[0] && at0('b')[1] === o[1])) return { segs, far: o };
    const next = wires.find(x => x !== cur && segP.get(x) === Pw && isEnd(x, o[0], o[1]));
    if (!next || segs.includes(next) || used.has(next)) return { segs, far: o };
    segs.push(next); cur = next; at = o;
  }
  return { segs, far: at };
}
// (two parts' ends, or a part's end and a bar, recorded as joined with no wire between)
function joinedThere(M, x, y, partIds) {
  const here = parts.flatMap(q => terms(q).map(([a, b], i) => a === x && b === y ? 't' + q.id + ':' + i : null)).filter(Boolean);
  if (onBar(x)) return here.length > 0;
  return (M.pj || []).some(([a, i, b, j]) => here.includes('t' + a + ':' + i) && here.includes('t' + b + ':' + j) && (partIds.has(a) !== partIds.has(b)));
}
function movedWires(p, nx, ny) { return movedGroup(new Set([p.id]), new Set(), nx - p.x, ny - p.y); }
const stateOf = () => JSON.stringify({ parts, wires, W, WU: W_USER, PW: POWER, SC: SRC_COL, PC: PH_COL, VS: VSYS, BT: TINT_OPS, PV, SP: CIRC_SPEED, PG: PAGE, WM: (M => ({ wires: M.wires, nodes: M.nodes, pj: M.pj }))(ensureModel()), SN: [SCEN, SCEN_N, SCEN_WO, WORK_ORDER] }, (k, v) => k.startsWith('_') ? undefined : v);
function restore(st) { const o = JSON.parse(st); parts = o.parts; wires = o.wires; CIRC_SPEED = o.SP ?? null; PAGE = o.PG || pageDefault(); WM = o.WM || null; WM_DRAWN = null; if (o.SN) [SCEN, SCEN_N, SCEN_WO, WORK_ORDER] = o.SN; if (o.W) W = o.W; W_USER = o.WU ?? null; POWER = o.PW || 'bars'; SRC_COL = o.SC || SRC_DEFAULT; VSYS = o.VS || '480'; TINT_OPS = o.BT ?? true; PH_COL = o.PC || [...VSYS_LIST[VSYS].col]; PV = o.PV || []; if (WM) WM.sig = wmSig(); }   // (as it was saved: up to date with the wiring saved with it)

// a wire running across a part's body (other than the run it sits in, along its own line): a part can't go there, as
// the wire would be hidden under it and cut
function wireInTheWay(p) {
  const h = BODYH(p.t) / 2, L = p.x - TERM(p), R = p.x + TERM(p);
  if (vert(p)) { const T = p.y - TERM(p), Bm = p.y + TERM(p), hl = p._nb ? nbBox(p).l : h, hr = p._nb ? nbBox(p).r : h;   // (standing upright: the same, on its side)
    return wires.some(w => w.y1 === w.y2
      ? w.y1 > T && w.y1 < Bm && Math.max(w.x1, w.x2) > p.x - hl && Math.min(w.x1, w.x2) < p.x + hr
      : w.x1 !== p.x && w.x1 > p.x - hl && w.x1 < p.x + hr && Math.max(w.y1, w.y2) > T && Math.min(w.y1, w.y2) < Bm); }
  const T = isTglT(p.t) || p._nb ? p.y - bodyUp(p) : p.y - h, Bm = isTglT(p.t) || p._nb ? p.y + bodyDown(p) : p.y + h;   // (a toggle switch: its whole body, high above its wire and far below)
  return wires.some(w => w.x1 === w.x2
    ? w.x1 > L && w.x1 < R && Math.max(w.y1, w.y2) > T && Math.min(w.y1, w.y2) < Bm
    : w.y1 !== p.y && w.y1 > T && w.y1 < Bm && Math.max(w.x1, w.x2) > L && Math.min(w.x1, w.x2) < R);
}
