/* =====================================================================
   The wire model (stage 2 of the coordinates rework, Dallas, 2 Dec 2026: option A, as Print Builder keeps wires).
   A wire is one path from end to end with its bends in between, and each end records what it is fastened to:
     { pts: [[x, y], ...], a: end, b: end, f?: [[piece, fault], ...] }
       pts: the path, end to end (its corners and both ends; every piece level or upright, on the grid)
       end: { p: part (its place in the parts list), i: terminal } | { bar: 'L1' | 'L2' } | { n: junction } | null (loose)
       f:   faults planted on its pieces (piece k runs from pts[k] to pts[k + 1])
   plus the junctions, nodes: [[x, y], ...] (where wires meet that are not fastened to a part or a bar, the dot), and
   pj: [[p, i, q, j], ...], parts butted end to end with no wire between them.
   Wires join only through those records: two wires that cross, or a part that sits on a wire, are not joined.

   This first step (2a) only translates: from the straight pieces the editor still works with (joined where their
   ends meet, as network.js reads them) to the model, and back. modelOf(...) and piecesOf(...) are exact inverses up
   to the pieces being cut and joined differently (normalize tidies that), which the checks confirm on every
   ready-made circuit, the drill station and the test circuits. The editor moves over to the model in later steps.
   ===================================================================== */
function modelOf(ps = parts, ws = wires) {
  const K = (x, y) => x + ',' + y, bar = x => onBar(x);
  // where things are joined today: every wire end and every part's ends
  const term = new Map(), endN = new Map();
  ps.forEach((p, pi) => terms(p).forEach(([x, y], ti) => { const k = K(x, y); if (!term.has(k)) term.set(k, []); term.get(k).push([pi, ti]); }));
  for (const w of ws) for (const k of [K(w.x1, w.y1), K(w.x2, w.y2)]) endN.set(k, (endN.get(k) || 0) + 1);
  const shared = k => term.has(k) || endN.has(k);
  // 1. cut each wire where something joins it partway along (a tee, or a part's end sitting on it)
  const pieces = [];
  // (the points that can cut a wire, by row and by column, so each wire looks only along its own line)
  const byY = new Map(), byX = new Map();
  for (const k of new Set([...endN.keys(), ...term.keys()])) { const [x, y] = k.split(',').map(Number); if (!byY.has(y)) byY.set(y, []); byY.get(y).push(x); if (!byX.has(x)) byX.set(x, []); byX.get(x).push(y); }
  for (const w of ws) {
    const horiz = w.y1 === w.y2, cuts = [];
    if (horiz) { const lo = Math.min(w.x1, w.x2), hi = Math.max(w.x1, w.x2); for (const x of byY.get(w.y1) || []) if (x > lo && x < hi) cuts.push(x); }
    else { const lo = Math.min(w.y1, w.y2), hi = Math.max(w.y1, w.y2); for (const y of byX.get(w.x1) || []) if (y > lo && y < hi) cuts.push(y); }
    const dir = horiz ? Math.sign(w.x2 - w.x1) : Math.sign(w.y2 - w.y1);
    cuts.sort((a, b) => (a - b) * dir);
    let at = [w.x1, w.y1];
    for (const c of cuts) { const to = horiz ? [c, w.y1] : [w.x1, c]; pieces.push({ a: at, b: to, f: w.fault || null, src: w.id }); at = to; }
    pieces.push({ a: at, b: [w.x2, w.y2], f: w.fault || null, src: w.id, last: true });
    if (cuts.length && w.fault) { for (const q of pieces.slice(-cuts.length - 1)) q.f = null; pieces[pieces.length - 1 - Math.floor(cuts.length / 2)].f = w.fault; }   // (a fault stays on one piece: the middle one)
  }
  // 2. how many pieces end at each point; a point two pieces pass through, with nothing else there, is a bend
  const deg = new Map(), at = new Map();
  pieces.forEach((q, i) => { for (const [e, pt] of [['a', q.a], ['b', q.b]]) { const k = K(...pt); deg.set(k, (deg.get(k) || 0) + 1); if (!at.has(k)) at.set(k, []); at.get(k).push([i, e]); } });
  const isBend = k => deg.get(k) === 2 && !term.has(k) && !bar(+k.split(',')[0]);
  // 3. follow the pieces from each end that is not a bend into paths
  const used = new Set(), out = [], nodes = [], nodeAt = new Map();
  // (what joins what, for network.js: members 'w<id>@x,y' (a wire at a point of it), 't<part>:<terminal>', 'n<node>',
  // 'bar@x,y'; joined into groups. Here, as the pieces are read, everything at a shared point; once the editor keeps the
  // model itself, only what it records)
  const par = new Map(), find = a => { if (!par.has(a)) par.set(a, a); let r = a; while (par.get(r) !== r) r = par.get(r); while (par.get(a) !== r) { const n = par.get(a); par.set(a, r); a = n; } return r; };
  const join = (a, b) => { const x = find(a), y = find(b); if (x !== y) par.set(x, y); };
  const wAt = (q, pt) => 'w' + q.src + '@' + K(...pt);
  const endOf = pt => {
    const k = K(...pt);
    if (term.has(k)) { const [p, i] = term.get(k)[0]; return { p, i }; }
    if (bar(pt[0])) return { bar: bar(pt[0]) };
    if ((deg.get(k) || 0) >= 2) { if (!nodeAt.has(k)) { nodeAt.set(k, nodes.length); nodes.push([pt[0], pt[1]]); } return { n: nodeAt.get(k) }; }
    return null;
  };
  const walk = (i0, e0) => {
    const pts = [], f = []; let i = i0, from = e0, prevQ = null, first = null, last = null;
    for (let g = 0; g < 100000; g++) {
      const q = pieces[i]; used.add(i);
      const s = from === 'a' ? q.a : q.b, t = from === 'a' ? q.b : q.a;
      if (!pts.length) { pts.push([...s]); first = [q, s]; }
      last = [q, t];
      if (prevQ) join(wAt(prevQ, s), wAt(q, s));   // (a bend: the two pieces joined there)
      prevQ = q;
      if (q.f) f.push([pts.length - 1, q.f]);
      pts.push([...t]);
      const k = K(...t); if (!isBend(k)) break;
      const nx = at.get(k).find(([j]) => j !== i && !used.has(j)); if (!nx) break;
      i = nx[0]; from = nx[1];
    }
    // (corners only: a point that just carries straight on is dropped)
    const tidy = [pts[0]];
    for (let j = 1; j < pts.length - 1; j++) { const [a, b, c] = [tidy[tidy.length - 1], pts[j], pts[j + 1]]; if (!((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1]))) tidy.push(b); else for (const x of f) if (x[0] >= tidy.length) x[0]--; }
    tidy.push(pts[pts.length - 1]);
    const w = { pts: tidy, a: endOf(tidy[0]), b: endOf(tidy[tidy.length - 1]) };
    for (const [e, [q, pt]] of [[w.a, first], [w.b, last]]) { const m = wAt(q, pt); find(m); if (e) join(m, e.p != null ? 't' + ps[e.p].id + ':' + e.i : e.bar ? 'bar@' + K(...pt) : 'n' + e.n); }
    if (f.length) w.f = f.map(([k, v]) => [Math.min(k, tidy.length - 2), v]);
    out.push(w);
  };
  pieces.forEach((q, i) => { if (used.has(i)) return; for (const e of ['a', 'b']) if (!isBend(K(...q[e]))) { walk(i, e); return; } });
  pieces.forEach((q, i) => { if (!used.has(i)) walk(i, 'a'); });   // (a closed loop of bends only: started anywhere)
  // 4. parts' ends that meet with no wire between
  const pj = [];
  for (const [, list] of term) for (let j = 1; j < list.length; j++) { pj.push([...list[0], ...list[j]]); join('t' + ps[list[0][0]].id + ':' + list[0][1], 't' + ps[list[j][0]].id + ':' + list[j][1]); }
  // the groups at each point (network.js names a junction by its point, and a second group at the same point after it)
  const groupOf = new Map(), atPt = new Map();
  for (const a of par.keys()) { const r = find(a); if (!groupOf.has(r)) groupOf.set(r, []); groupOf.get(r).push(a); }
  const joins = new Map();   // member -> the junction's name
  for (const [r, ms] of groupOf) { if (ms.length < 2) continue;
    const at0 = ms.map(m => m.includes('@') ? m.split('@')[1] : null).find(Boolean) || (() => { const m = ms.find(s => s[0] === 't'); if (!m) return 'x'; const [pid, i] = m.slice(1).split(':'); const q = ps.find(z => String(z.id) === pid); return K(...terms(q)[+i]); })();
    const n = atPt.get(at0) || 0; atPt.set(at0, n + 1); const name = n ? at0 + '|' + n : at0;
    for (const m of ms) joins.set(m, name); }
  return { wires: out, nodes, pj, joins };
}
// back to straight pieces (the ends put where what they are fastened to is now)
function piecesOf(m, ps = parts) {
  const out = [];
  const place = (e, pt) => !e ? pt : e.p != null ? (terms(ps[e.p]) || [])[e.i] || pt : e.bar ? [barX(e.bar), pt[1]] : e.n != null ? m.nodes[e.n] || pt : pt;
  for (const w of m.wires) {
    const pts = w.pts.map(p => [...p]); pts[0] = place(w.a, pts[0]); pts[pts.length - 1] = place(w.b, pts[pts.length - 1]);
    const f = new Map(w.f || []);
    for (let k = 0; k < pts.length - 1; k++) { const s = Wr(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]); if (f.has(k)) s.fault = f.get(k); out.push(s); }
  }
  return out;
}
// (for the checks: what joins what, as network.js reads it, written out so two wirings can be compared)
function joinsOf(ps = parts, ws = wires) {
  const keep = [parts, wires]; parts = ps; wires = ws;
  try {
    const net = network(), f = components(net, e => e.kind === 'w'), groups = new Map();
    const add = (g, s) => { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); };
    ps.forEach((p, i) => { if (p._a != null) add(f(p._a), i + 'a'); if (p._b != null) add(f(p._b), i + 'b');
      if (Array.isArray(p._t)) p._t.forEach((n, j) => add(f(n), i + 't' + j));
      if (Array.isArray(p._poles)) p._poles.forEach((k, j) => { if (k._a != null) add(f(k._a), i + 'p' + j + 'a'); if (k._b != null) add(f(k._b), i + 'p' + j + 'b'); }); });
    add(f(net.L1), 'L1'); add(f(net.L2), 'L2');
    return [...groups.values()].map(a => a.sort().join(',')).filter(s => s.includes(',')).sort().join(' | ');
  } finally { [parts, wires] = keep; }
}
