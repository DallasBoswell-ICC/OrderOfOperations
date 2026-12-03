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
function modelOf(ps = parts, ws = wires, extra = []) {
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
  for (const k of new Set([...endN.keys(), ...term.keys(), ...extra.map(([x, y]) => K(x, y))])) { const [x, y] = k.split(',').map(Number); if (!byY.has(y)) byY.set(y, []); byY.get(y).push(x); if (!byX.has(x)) byX.set(x, []); byX.get(x).push(y); }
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
  const cutAt = new Set(extra.map(([x, y]) => K(x, y)));   // (where a kept path ends: wiring through there ends there, to be fastened to it)
  const isBend = k => deg.get(k) === 2 && !term.has(k) && !bar(+k.split(',')[0]) && !cutAt.has(k);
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
  const keep = [parts, wires, WM]; parts = ps; wires = ws; WM = null;   // (read afresh: joined where ends meet)
  try {
    const net = network(), f = components(net, e => e.kind === 'w'), groups = new Map();
    const add = (g, s) => { if (!groups.has(g)) groups.set(g, []); groups.get(g).push(s); };
    ps.forEach((p, i) => { if (p._a != null) add(f(p._a), i + 'a'); if (p._b != null) add(f(p._b), i + 'b');
      if (Array.isArray(p._t)) p._t.forEach((n, j) => add(f(n), i + 't' + j));
      if (Array.isArray(p._poles)) p._poles.forEach((k, j) => { if (k._a != null) add(f(k._a), i + 'p' + j + 'a'); if (k._b != null) add(f(k._b), i + 'p' + j + 'b'); }); });
    add(f(net.L1), 'L1'); add(f(net.L2), 'L2');
    return [...groups.values()].map(a => a.sort().join(',')).filter(s => s.includes(',')).sort().join(' | ');
  } finally { [parts, wires, WM] = keep; }
}

/* ---------------- the model kept by the editor (stage 2 step 2) ----------------
   WM is the wiring as recorded: paths with ids, whose ends are fastened to { pid, i } (a part, by its id, and its end),
   { bar }, { n } (a junction, by its id) or nothing; junctions { id, x, y }; parts butted together pj.
   The straight pieces the editor draws and moves are still kept in `wires`. After any change, reconcile() brings the
   model up to date: a path whose wiring is all still there, and whose ends are still on what they are fastened to,
   is kept exactly as recorded (so a part moved onto it, or a wire drawn across it, does not join it); wiring that is
   new or was changed is read as joined where its ends meet things (as wires were always read), and fastened onto the
   kept paths where it ends on them. network.js joins only what the model joins. */
var WM = null, WM_ID = 1;
const wmCell = (x1, y1, x2, y2) => x1 < x2 || (x1 === x2 && y1 < y2) ? x1 + ',' + y1 + ',' + x2 + ',' + y2 : x2 + ',' + y2 + ',' + x1 + ',' + y1;
function wmCells(x1, y1, x2, y2, out) { const n = Math.round((Math.abs(x2 - x1) + Math.abs(y2 - y1)) / SUB), dx = (x2 - x1) / n, dy = (y2 - y1) / n; for (let i = 0; i < n; i++) out.push(wmCell(x1 + dx * i, y1 + dy * i, x1 + dx * (i + 1), y1 + dy * (i + 1))); return out; }
const wmPathCells = w => { const out = []; for (let k = 0; k < w.pts.length - 1; k++) wmCells(...w.pts[k], ...w.pts[k + 1], out); return out; };
// (a fingerprint of the wiring (its pieces' ids too: what joins what is looked up by them) and of where every part's ends are: the model is brought up to date when it changes)
const wmSig = () => wires.map(w => w.id + ':' + w.x1 + ',' + w.y1 + ',' + w.x2 + ',' + w.y2).join(';') + '|' + parts.map(p => p.id + ':' + terms(p).join(',')).join(';') + '|' + W + POWER;
var WM_DRAWN = null;   // (a wire just drawn, as its path: fastened only at its ends when the model next catches up)
function ensureModel() { const s = wmSig(); if (!WM || WM.sig !== s) { WM = reconcile(WM, WM_DRAWN || []); WM.sig = s; } WM_DRAWN = null; return WM; }
function reconcile(old, drawn = []) {
  const K = (x, y) => x + ',' + y, byId = new Map(parts.map(p => [p.id, p]));
  // (a model left from another circuit, as when the parts and wires are replaced wholesale: none of the parts it is
  // fastened to is here. It is not used: the wiring is read afresh)
  if (old) { const ids = new Set(); for (const w of old.wires) for (const e of [w.a, w.b]) if (e && e.pid != null) ids.add(e.pid); if (ids.size && ![...ids].some(id => byId.has(id))) old = null; }
  // the wiring now, line by line: on each row (h) and column (v), the stretches covered (merged), and where wires end
  const L = new Map(), E = new Map();
  const lk = (x1, y1, x2, y2) => y1 === y2 ? ['h' + y1, Math.min(x1, x2), Math.max(x1, x2)] : ['v' + x1, Math.min(y1, y2), Math.max(y1, y2)];
  for (const w of wires) { if (w.x1 === w.x2 && w.y1 === w.y2) continue; const [k, lo, hi] = lk(w.x1, w.y1, w.x2, w.y2); if (!L.has(k)) { L.set(k, []); E.set(k, new Set()); } L.get(k).push([lo, hi]); E.get(k).add(lo).add(hi); }
  for (const [k, list] of L) { list.sort((a, b) => a[0] - b[0]); const out = []; for (const iv of list) { const l = out[out.length - 1]; if (l && iv[0] <= l[1]) l[1] = Math.max(l[1], iv[1]); else out.push([...iv]); } L.set(k, out); }
  const covered = (k, lo, hi) => (L.get(k) || []).some(([a, b]) => a <= lo && b >= hi);
  const take = (k, lo, hi) => { const out = []; for (const [a, b] of L.get(k)) { if (b <= lo || a >= hi) out.push([a, b]); else { if (a < lo) out.push([a, lo]); if (b > hi) out.push([hi, b]); } } L.set(k, out); };
  const pieces = w => { const out = []; for (let k = 0; k < w.pts.length - 1; k++) { const [p1, p2] = [w.pts[k], w.pts[k + 1]]; if (p1[0] !== p2[0] && p1[1] !== p2[1]) return null; if (p1[0] === p2[0] && p1[1] === p2[1]) continue; out.push(lk(...p1, ...p2)); } return out; };
  const nodes = new Map();   // id -> { id, x, y }
  const ok = (e, pt) => !e || (e.pid != null ? (() => { const q = byId.get(e.pid), t = q && terms(q)[e.i]; return !!t && t[0] === pt[0] && t[1] === pt[1]; })()
    : e.bar ? onBar(pt[0]) === e.bar : e.n != null ? !!(old.nodes || []).find(n => n.id === e.n && n.x === pt[0] && n.y === pt[1]) : false);
  const termAt = new Map(); for (const p of parts) terms(p).forEach(([x, y], i) => { const k = K(x, y); if (!termAt.has(k)) termAt.set(k, { pid: p.id, i }); });
  const endAt = pt => termAt.has(K(...pt)) ? { ...termAt.get(K(...pt)) } : onBar(pt[0]) ? { bar: onBar(pt[0]) } : null;
  const kept = [];
  if (old) for (const w of old.wires) {
    const ps = pieces(w);
    if (ps && ps.length && ps.every(([k, lo, hi]) => covered(k, lo, hi)) && ok(w.a, w.pts[0]) && ok(w.b, w.pts[w.pts.length - 1])) { kept.push({ ...w, pts: w.pts.map(p => [...p]), a: w.a && { ...w.a }, b: w.b && { ...w.b } }); for (const [k, lo, hi] of ps) take(k, lo, hi); }
  }
  // (a loose end a part's end has come to (put, moved or flipped there), or a bar, is fastened to it)
  for (const w of kept) for (const [s, pt] of [['a', w.pts[0]], ['b', w.pts[w.pts.length - 1]]]) if (!w[s]) w[s] = endAt(pt);
  for (const w of kept) for (const e of [w.a, w.b]) if (e && e.n != null && !nodes.has(e.n)) { const n = old.nodes.find(m => m.id === e.n); nodes.set(n.id, { ...n }); }
  // a wire just drawn (stage 2 step 2): one path, fastened only at its two ends (a part's end, a bar, or wiring it ends
  // on), so whatever it passes over on its way is not joined to it
  const drawnW = [];
  // (and paths a move redrew (stage 2 step 3): fastened as they were, if what they were fastened to is there)
  const given = (e, pt) => e === undefined ? endAt(pt) : !e ? null : e.pid != null ? (ok(e, pt) ? { ...e } : endAt(pt)) : e.bar ? (onBar(pt[0]) === e.bar ? { ...e } : endAt(pt))
    : e.n != null ? ((nodes.get(e.n) && (nodes.get(e.n).x !== pt[0] || nodes.get(e.n).y !== pt[1])) ? endAt(pt) : (nodes.set(e.n, { id: e.n, x: pt[0], y: pt[1] }), { n: e.n })) : null;
  // (a path laid partly along wiring already recorded (a run redrawn down a wire that was there): the stretch from each
  // end up to that wiring is kept, ending on it (and joined to it there); an end right on it is joined to it (taps))
  const taps = [];
  const densify = P => { const d = [P[0]]; for (let k = 0; k < P.length - 1; k++) { const [p1, p2] = [P[k], P[k + 1]], n = Math.round((Math.abs(p2[0] - p1[0]) + Math.abs(p2[1] - p1[1])) / SUB); for (let i = 1; i <= n; i++) d.push([p1[0] + (p2[0] - p1[0]) * i / n, p1[1] + (p2[1] - p1[1]) * i / n]); } return d; };
  const tidyPts = ps => { const o = [ps[0]]; for (let j = 1; j < ps.length - 1; j++) { const [a, b, c] = [o[o.length - 1], ps[j], ps[j + 1]]; if (!((a[0] === b[0] && b[0] === c[0]) || (a[1] === b[1] && b[1] === c[1]))) o.push(b); } o.push(ps[ps.length - 1]); return o; };
  const merges = [];   // (a path a move drew up to nothing: what its two ends were fastened to are joined)
  for (const d of drawn) { if (d.pts.length === 1) { merges.push([given(d.a, d.pts[0]), given(d.b, d.pts[0])]); continue; }
    const w = { pts: d.pts.map(q => [...q]) }, ps = pieces(w); if (!ps || !ps.length) continue;
    if (ps.every(([k, lo, hi]) => covered(k, lo, hi))) { for (const [k, lo, hi] of ps) take(k, lo, hi); drawnW.push({ id: WM_ID++, pts: w.pts, a: given(d.a, w.pts[0]), b: given(d.b, w.pts[w.pts.length - 1]) }); continue; }
    const dense = densify(w.pts);
    const cov = []; for (let i = 0; i < dense.length - 1; i++) cov.push(covered(...lk(...dense[i], ...dense[i + 1])));
    let i0 = 0; while (i0 < cov.length && cov[i0]) i0++;
    let i1 = cov.length; while (i1 > i0 && cov[i1 - 1]) i1--;
    for (const [from, upto, e, endPt] of [[0, i0, d.a, dense[0]], [i1, cov.length, d.b, dense[dense.length - 1]]]) {
      if (upto > from) { const seg = tidyPts(dense.slice(from, upto + 1)); for (let i = from; i < upto; i++) take(...lk(...dense[i], ...dense[i + 1]));
        const atStart = from === 0, rec = given(e, endPt); drawnW.push({ id: WM_ID++, pts: atStart ? seg : seg, a: atStart ? rec : null, b: atStart ? null : rec }); }
      else { const rec = given(e, endPt); if (rec) taps.push([endPt, rec]); } } }
  // what is left of a recorded path that was cut, shortened or partly redrawn (stage 2 step 4: a wire deleted, a run
  // slid, an end pulled off, a part turned): each stretch of it still there is kept as recorded, so it is joined to
  // nothing it only passes over; it keeps what its own ends were fastened to (a part's end there now if that has moved:
  // a flipped switch), and a stretch's cut end is fastened to a part's end or bar there (a part put into the wire), or else loose until wiring
  // drawn on from it is fastened there
  if (old) { const keptIds = new Set(kept.map(w => w.id));
    for (const w of old.wires) { if (keptIds.has(w.id) || !pieces(w)) continue;
      const dense = densify(w.pts), cov = []; for (let i = 0; i < dense.length - 1; i++) cov.push(covered(...lk(...dense[i], ...dense[i + 1])));
      for (let i = 0; i < cov.length;) { if (!cov[i]) { i++; continue; } let j = i; while (j < cov.length && cov[j]) j++;
        for (let c = i; c < j; c++) take(...lk(...dense[c], ...dense[c + 1]));
        const end = (s, pt) => { const e = w[s]; if (e && ok(e, pt)) { if (e.n != null && !nodes.has(e.n)) { const n = old.nodes.find(m => m.id === e.n); nodes.set(n.id, { ...n }); } return { ...e }; } return endAt(pt); };
        kept.push({ id: WM_ID++, pts: tidyPts(dense.slice(i, j + 1)), a: i === 0 ? end('a', dense[0]) : endAt(dense[i]), b: j === cov.length ? end('b', dense[dense.length - 1]) : endAt(dense[j]) });
        i = j; } } }
  // the rest of the wiring, as straight pieces again (broken where a wire ended: two wires meeting end to end at a
  // junction stay two)
  const R = [];
  for (const [k, list] of L) { const h = k[0] === 'h', at = +k.slice(1), es = [...E.get(k)].sort((a, b) => a - b);
    for (const [a, b] of list) { let s = a; for (const c of es) if (c > s && c < b) { R.push(h ? Wr(s, at, c, at) : Wr(at, s, at, c)); s = c; } if (b > s) R.push(h ? Wr(s, at, b, at) : Wr(at, s, at, b)); } }
  // read as wires were always read: joined where their ends meet (cut where a kept path ends on them, too)
  const keptEnds = []; for (const w of kept.concat(drawnW)) keptEnds.push(w.pts[0], w.pts[w.pts.length - 1]);
  const m = R.length ? modelOf(parts, R, keptEnds) : { wires: [], nodes: [], pj: modelOf(parts, []).pj };
  const nodeAt = new Map(); for (const n of nodes.values()) nodeAt.set(K(n.x, n.y), n.id);
  const nodeHere = (x, y) => { const k = K(x, y); if (!nodeAt.has(k)) { const id = WM_ID++; nodes.set(id, { id, x, y }); nodeAt.set(k, id); } return nodeAt.get(k); };
  const conv = e => !e ? null : e.p != null ? { pid: parts[e.p].id, i: e.i } : e.bar ? { bar: e.bar } : { n: nodeHere(...m.nodes[e.n]) };
  const fresh = m.wires.map(w => ({ id: WM_ID++, pts: w.pts, a: conv(w.a), b: conv(w.b) }));
  // fastened onto the kept paths where they end on them: at a kept path's end, or partway along one (it is cut there)
  const all = kept.concat(drawnW, fresh);
  const fasten = list => { for (const w of list) for (const end of ['a', 'b']) {
    const e = w[end], pt = end === 'a' ? w.pts[0] : w.pts[w.pts.length - 1];
    if (e && (e.pid != null || e.bar)) continue;
    for (const k of kept.slice()) {
      const ka = K(...k.pts[0]) === K(...pt), kb = K(...k.pts[k.pts.length - 1]) === K(...pt);
      if (ka || kb) { const ke = ka ? k.a : k.b;
        if (ke && (ke.pid != null || ke.bar)) { w[end] = { ...ke }; break; }
        const n = ke && ke.n != null ? ke.n : e ? e.n : nodeHere(...pt);
        if (ka) k.a = { n }; else k.b = { n }; w[end] = { n }; if (e && e.n != null && e.n !== n) for (const z of all) for (const s of ['a', 'b']) if (z[s] && z[s].n === e.n) z[s] = { n };
        continue; }
      // partway along (or at a corner of it): the kept path is cut there
      let cut = null;
      for (let j = 0; j < k.pts.length - 1 && !cut; j++) { const [p1, p2] = [k.pts[j], k.pts[j + 1]];
        if (j > 0 && K(...p1) === K(...pt)) cut = [k.pts.slice(0, j + 1), k.pts.slice(j)];
        else if ((p1[0] === p2[0] && pt[0] === p1[0] && pt[1] > Math.min(p1[1], p2[1]) && pt[1] < Math.max(p1[1], p2[1])) || (p1[1] === p2[1] && pt[1] === p1[1] && pt[0] > Math.min(p1[0], p2[0]) && pt[0] < Math.max(p1[0], p2[0])))
          cut = [[...k.pts.slice(0, j + 1), [...pt]], [[...pt], ...k.pts.slice(j + 1)]]; }
      if (!cut) continue;
      const n = e && e.n != null ? e.n : nodeHere(...pt);
      const second = { id: WM_ID++, pts: cut[1].map(q => [...q]), a: { n }, b: k.b };
      k.pts = cut[0].map(q => [...q]); k.b = { n }; kept.push(second); all.push(second); w[end] = { n };
      break;
    }
  } };
  for (const d of drawnW) { fasten([d]); kept.push(d); }   // (each onto what is recorded so far, those drawn before it too)
  fasten(fresh);
  for (const [ra, rb] of merges) { const [nd, other] = ra && ra.n != null && rb && rb.n == null ? [ra, rb] : rb && rb.n != null && ra && ra.n == null ? [rb, ra] : [];
    if (nd) for (const z of all) for (const s of ['a', 'b']) if (z[s] && z[s].n === nd.n) z[s] = { ...other }; }
  // the taps: an end that came down right on wiring it is joined to (a loose end there takes it; partway along, the
  // path is cut there and both halves are fastened to it)
  for (const [pt, rec] of taps) for (const k of all.slice()) {
    if (K(...k.pts[0]) === K(...pt) || K(...k.pts[k.pts.length - 1]) === K(...pt)) { const s = K(...k.pts[0]) === K(...pt) ? 'a' : 'b'; if (!k[s]) { k[s] = { ...rec }; break; } continue; }
    let cut = null;
    for (let j = 0; j < k.pts.length - 1 && !cut; j++) { const [p1, p2] = [k.pts[j], k.pts[j + 1]];
      if (j > 0 && K(...p1) === K(...pt)) cut = [k.pts.slice(0, j + 1), k.pts.slice(j)];
      else if ((p1[0] === p2[0] && pt[0] === p1[0] && pt[1] > Math.min(p1[1], p2[1]) && pt[1] < Math.max(p1[1], p2[1])) || (p1[1] === p2[1] && pt[1] === p1[1] && pt[0] > Math.min(p1[0], p2[0]) && pt[0] < Math.max(p1[0], p2[0])))
        cut = [[...k.pts.slice(0, j + 1), [...pt]], [[...pt], ...k.pts.slice(j + 1)]]; }
    if (!cut) continue;
    const second = { id: WM_ID++, pts: cut[1].map(q => [...q]), a: { ...rec }, b: k.b };
    k.pts = cut[0].map(q => [...q]); k.b = { ...rec }; all.push(second); break;
  }
  // parts butted together: as read (only where their ends meet)
  const pj = m.pj.map(([a, i, b, j]) => [parts[a].id, i, parts[b].id, j]);
  return { wires: all.filter(w => w.pts.length > 1), nodes: [...nodes.values()].filter(n => all.some(w => (w.a && w.a.n === n.id) || (w.b && w.b.n === n.id))), pj };
}
// what joins what, for network.js, from the model: members 'w<id>@x,y' (a piece of wiring at a point of it),
// 't<part>:<end>', 'n<junction>', 'bar@x,y'; joined into groups, each named by its point
function joinsFor(M, ws = wires) {
  const K = (x, y) => x + ',' + y;
  const par = new Map(), find = a => { if (!par.has(a)) par.set(a, a); let r = a; while (par.get(r) !== r) r = par.get(r); while (par.get(a) !== r) { const n = par.get(a); par.set(a, r); a = n; } return r; };
  const join = (a, b) => { const x = find(a), y = find(b); if (x !== y) par.set(x, y); };
  // the first cell of a path out of a point, toward its next point
  const step = (P, Q) => { const dx = Math.sign(Q[0] - P[0]) * SUB, dy = Math.sign(Q[1] - P[1]) * SUB; return wmCell(P[0], P[1], P[0] + dx, P[1] + dy); };
  const cAt = (P, Q) => 'c' + step(P, Q) + '@' + K(...P), pts = new Set();
  for (const w of M.wires) {
    const n = w.pts.length;
    for (const [e, P, Q] of [[w.a, w.pts[0], w.pts[1]], [w.b, w.pts[n - 1], w.pts[n - 2]]]) { const c = cAt(P, Q); find(c); pts.add(K(...P));
      if (e) join(c, e.pid != null ? 't' + e.pid + ':' + e.i : e.bar ? 'bar@' + K(...P) : 'n' + e.n); }
    for (let k = 1; k < n - 1; k++) { join(cAt(w.pts[k], w.pts[k - 1]), cAt(w.pts[k], w.pts[k + 1])); pts.add(K(...w.pts[k])); }
  }
  for (const [a, i, b, j] of M.pj || []) join('t' + a + ':' + i, 't' + b + ':' + j);
  // each piece of wiring, at each of those points on it, takes the group of the path cells it covers there
  const byY = new Map(), byX = new Map();
  for (const k of pts) { const [x, y] = k.split(',').map(Number); if (!byY.has(y)) byY.set(y, []); byY.get(y).push(x); if (!byX.has(x)) byX.set(x, []); byX.get(x).push(y); }
  for (const w of ws) {
    const h = w.y1 === w.y2, lo = h ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2), hi = h ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2);
    for (const v of (h ? byY.get(w.y1) : byX.get(w.x1)) || []) { if (v < lo || v > hi) continue;
      const P = h ? [v, w.y1] : [w.x1, v], kp = K(...P);
      for (const d of [-1, 1]) { const Q = h ? [v + d * SUB, w.y1] : [w.x1, v + d * SUB], q = h ? Q[0] : Q[1]; if (q < lo || q > hi) continue;
        const c = 'c' + wmCell(...P, ...Q) + '@' + kp; if (par.has(c)) join('w' + w.id + '@' + kp, c); } }
  }
  // the groups, named by their point (a second group at the same point after it)
  const groups = new Map(), atPt = new Map(), out = new Map();
  for (const a of par.keys()) { const r = find(a); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(a); }
  for (const ms of groups.values()) {
    const real = ms.filter(s => s[0] !== 'c'); if (real.length < 2 && !real.some(s => s.startsWith('bar'))) continue;
    const at0 = ms.map(s => s.includes('@') ? s.split('@')[1] : null).find(Boolean) || (() => { const s = ms.find(z => z[0] === 't'); const [pid, i] = s.slice(1).split(':'); const q = parts.find(z => String(z.id) === pid); return q ? K(...terms(q)[+i]) : 'x'; })();
    const c = atPt.get(at0) || 0; atPt.set(at0, c + 1); const name = c ? at0 + '|' + c : at0;
    for (const s of real) out.set(s, name);
  }
  return out;
}
