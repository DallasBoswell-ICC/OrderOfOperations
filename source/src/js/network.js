/* ---------------- connectivity ----------------
   Wires are traced point by point. Points where a wire ends or a part's end sits are shared, so everything
   at that point joins; wires that merely cross stay apart. A wire end on the left edge is fed from L1, on the
   right edge it returns to L2. */
function network() {
  // (what joins what comes from the wire model (wiremodel.js, stage 2 step 1, Dallas 2 Dec 2026): a wire's point and a
  // part's end are joined only where the model joins them; elsewhere each is a point of its own. For now the model is
  // kept by the editor: wiremodel.js, reconcile)
  const J = (M => M.J || (M.J = joinsFor(M)))(ensureModel());
  const WJ = new Map(); for (const [m, n] of J) if (m[0] === 'w') { const at = m.indexOf('@'), id = m.slice(1, at); if (!WJ.has(id)) WJ.set(id, new Map()); WJ.get(id).set(m.slice(at + 1), n); }
  const wk = (w, x, y) => { const j = WJ.get(String(w.id)); return j ? j.get(key(x, y)) ?? null : null; };
  const tk = (p, i, x, y) => J.get('t' + p.id + ':' + i) ?? (onBar(x) ? key(x, y) : key(x, y) + '#t' + p.id + ':' + i);
  const shared = new Set(J.values());
  const nodes = [], index = new Map();
  const node = (x, y, k) => { if (!index.has(k)) { index.set(k, nodes.length); nodes.push({ x, y, k }); } return index.get(k); };
  const L1 = node(-1, 0, 'L1'), L2 = node(W + 1, 0, 'L2');
  const edges = [], subs = [];
  // jedges: the same wiring seen as junctions (wire ends, part ends, T-points) joined by runs of wire and by parts
  const jedges = [];
  const toL2 = [], toGnd = [];   // (wires shorted to L2, or to ground: the points where they are)
  for (const w of wires) {
    const len = Math.abs(w.x2 - w.x1) + Math.abs(w.y2 - w.y1), n = Math.max(1, Math.round(len / SUB));
    // (a fault planted on the wire, while running: open, broken at its middle; or shorted to L2 there)
    const wf = faultOf(w), brk = wf ? Math.max(1, Math.ceil(n / 2)) : -1;
    let prev = null, chain = [];
    for (let i = 0; i <= n; i++) {
      const x = w.x1 + (w.x2 - w.x1) * i / n, y = w.y1 + (w.y2 - w.y1) * i / n, k0 = key(x, y);
      const jn = wk(w, x, y), id = node(x, y, jn ?? k0 + '#' + w.id);
      if (prev && i === brk && wf === 'open') {   // the break: drawn, but no way across it
        subs.push({ a: prev.id, b: id, x1: prev.x, y1: prev.y, x2: x, y2: y, wire: w });
        if (chain.length > 1) jedges.push({ kind: 'seg', a: chain[0], b: prev.id, len: (chain.length - 1) * len / n, chain });
        // (for the current's display, the break is a switch that never closes (w._brk, t 'brk'): the ways through it
        // still count as ways from L1 to L2, so the current reaches the break from either side and stops there, as it
        // does at an open button, rather than the wiring that leads to it going dark (Dallas, 15 Nov 2026: a broken
        // neutral). It conducts nothing: there is no electrical edge across it.)
        jedges.push({ kind: 'part', a: prev.id, b: id, len: len / n, part: w._brk || (w._brk = { t: 'brk', id: 'brk' + w.id, w }) });
        chain = [id]; prev = { id, x, y }; continue;
      }
      if (prev) { edges.push({ a: prev.id, b: id, w: len / n, kind: 'w' }); subs.push({ a: prev.id, b: id, x1: prev.x, y1: prev.y, x2: x, y2: y, wire: w }); }
      chain.push(id);
      const sh = i === brk && (wf === 'l2' || wf === 'gnd');
      if ((jn != null || sh) && chain.length > 1) { jedges.push({ kind: 'seg', a: chain[0], b: id, len: (chain.length - 1) * len / n, chain }); chain = [id]; }
      if (sh) (wf === 'gnd' ? toGnd : toL2).push(id);
      prev = { id, x, y };
    }
  }
  for (const p of parts) {
    if (isBox(p) || isPwr3(p) || p.t === 'mtr' || p.t === 'stand' || isMulti(p) || isGnd(p)) continue;   // (a stand-in: drawn, not run; supply boxes are not a way through: their connection points are L1 or L2, below; continuations: further down)
    const [[ax, ay], [bx, by]] = terms(p);
    p._a = node(ax, ay, tk(p, 0, ax, ay)); p._b = node(bx, by, tk(p, 1, bx, by));
    // (a fault planted on a load, while running: open, no way through it electrically; shorted, its ends joined straight through
    // electrically (a dead short: what conducts, the voltages, the fuse that blows), though the current is still shown
    // reaching it and going on past it as it would through a load, so the wiring up to it lights as before)
    const f = FAULT_LOADS.includes(p.t) ? faultOf(p) : null;
    if (f === 'open') { jedges.push({ kind: 'part', a: p._a, b: p._b, len: 2 * TERM(p), part: p }); continue; }   // (open: no current through it; still a load for the current's display, so the wiring up to it lights and the current goes up to it and stops)
    if (f === 'short') { edges.push({ a: p._a, b: p._b, w: 1, kind: 'w' }); jedges.push({ kind: 'part', a: p._a, b: p._b, len: 2 * TERM(p), part: p }); continue; }
    edges.push({ a: p._a, b: p._b, w: 2 * TERM(p), kind: 'part', part: p });
    jedges.push({ kind: 'part', a: p._a, b: p._b, len: p.t === 'cbk' ? 2 : 2 * TERM(p), part: p });   // (a circuit breaker: the current, or its going, crosses it at once, so the wire past it goes dark the moment it opens (Dallas, 22 Nov 2026))
  }
  // continuations: each box's connection points join at its middle, and the middles of all the boxes with the same
  // number join one another (a very short run, so the current is through at once)
  const jmps = {};
  for (const p of parts) if (isJmp(p)) {
    p._c = node(p.x, p.y, 'jmp' + p.id);
    p._t = terms(p).map(([x, y], j) => { const i = node(x, y, tk(p, j, x, y)); edges.push({ a: i, b: p._c, w: TERM(p), kind: 'w' }); jedges.push({ kind: 'seg', a: i, b: p._c, len: TERM(p), chain: [i, p._c] }); return i; });
    (jmps[p.L] = jmps[p.L] || []).push(p);
  }
  for (const k in jmps) for (let i = 1; i < jmps[k].length; i++) {
    const a = jmps[k][i - 1]._c, b = jmps[k][i]._c;
    edges.push({ a, b, w: 1, kind: 'w' }); jedges.push({ kind: 'seg', a, b, len: 1, chain: [a, b], jump: true });
  }
  // a transformer's secondary: X1 joins L1 and X2 joins L2 through two switches inside it (p._sw: the same two objects
  // from one drawing to the next, so the simulation can work them), closed while its primary is fed (see closed)
  const xfmFeeds = [];
  for (const p of parts) if (p.t === 'xfm') {
    p._t = terms(p).map(([x, y], j) => node(x, y, tk(p, j, x, y)));
    if (p.ct) continue;   // (a centre-tapped one feeds its own split-phase supply, not the control circuit: below)
    const f1 = node(p.x, p.y - 1, 'xf1-' + p.id), f2 = node(p.x, p.y + 1, 'xf2-' + p.id);
    edges.push({ a: L1, b: f1, w: 0, kind: 'w' }, { a: L2, b: f2, w: 0, kind: 'w' }); xfmFeeds.push([f1, 1], [f2, 0]);
    p._sw = p._sw || [{ t: 'xsw', id: 'xa' + p.id }, { t: 'xsw', id: 'xb' + p.id }];
    Object.assign(p._sw[0], { x: p, _a: f1, _b: p._t[2] }); Object.assign(p._sw[1], { x: p, _a: p._t[3], _b: f2 });
    for (const k of p._sw) { edges.push({ a: k._a, b: k._b, w: 2, kind: 'part', part: k }); jedges.push({ kind: 'part', a: k._a, b: k._b, len: 2, part: k }); }
  }
  // three-phase parts: each pole of one is a switch inside it (p._poles: the same three objects from one drawing to the
  // next, like a transformer's), between its two ends on that line; a motor's terminals lead nowhere (see motorsNow)
  for (const p of parts) if (isPwr3(p)) {
    p._t = terms(p).map(([x, y], j) => node(x, y, tk(p, j, x, y)));
    p._poles = p._poles || [0, 1, 2].map(i => ({ t: 'pp', id: p.id + '.' + i, i }));
    p._poles.forEach((k, i) => { Object.assign(k, { x: p, _a: p._t[2 * i], _b: p._t[2 * i + 1] }); edges.push({ a: k._a, b: k._b, w: 80, kind: 'part', part: k }); jedges.push({ kind: 'part', a: k._a, b: k._b, len: 80, part: k }); });
  }
  // an SPDT toggle switch (Dallas, 21 Nov 2026): its common and two throws; two ways through it (p._poles), common to throw
  // 1 (closed with the lever up) and common to throw 2 (closed with it down)
  for (const p of parts) if (p.t === 'sp2') {
    p._t = terms(p).map(([x, y], j) => node(x, y, tk(p, j, x, y)));
    p._poles = p._poles || [0, 1].map(i => ({ t: 'pp', id: p.id + '.' + i, i }));
    p._poles.forEach((k, i) => { Object.assign(k, { x: p, _a: p._t[0], _b: p._t[i + 1] }); edges.push({ a: k._a, b: k._b, w: 120, kind: 'part', part: k }); jedges.push({ kind: 'part', a: k._a, b: k._b, len: 120, part: k }); });
  }
  // a crossover (Dallas, 21 Nov 2026): its four ends (top left, top right, bottom left, bottom right) and four ways through it: straight
  // across (top to top, bottom to bottom) as it starts, lever up; crossed (top left to bottom right, bottom left to top right), lever down
  // a DPDT (Dallas, 21 Nov 2026, option A): two SPDTs worked together, the second 180 below the first: its ends the top common,
  // its throws 1 and 2, the bottom common, its throws 1 and 2; four ways through, each common to its throw 1 or 2
  for (const p of parts) if (p.t === 'dpd') {
    p._t = terms(p).map(([x, y], j) => node(x, y, tk(p, j, x, y)));
    p._poles = p._poles || [0, 1, 2, 3].map(i => ({ t: 'pp', id: p.id + '.' + i, i }));
    p._poles.forEach((k, i) => { const c = i < 2 ? 0 : 3; Object.assign(k, { x: p, _a: p._t[c], _b: p._t[c + 1 + (i % 2)] }); edges.push({ a: k._a, b: k._b, w: 120, kind: 'part', part: k }); jedges.push({ kind: 'part', a: k._a, b: k._b, len: 120, part: k }); });
  }
  // (a crossover's or DPDT's two crossing ways are longer than its straight ones; a 3PST's third pole is as long as its
  // other two (Dallas, 26 Nov 2026: L3 had run out behind L1 and L2))
  for (const p of parts) if (p.t === 'xov' || p.t === 'dps' || p.t === 'tps' || isBrk(p) && p.t !== 'cbk') {
    p._t = terms(p).map(([x, y], j) => node(x, y, tk(p, j, x, y)));
    p._poles = p._poles || (p.t === 'dps' || p.t === 'cbd' ? [0, 1] : p.t === 'tps' || p.t === 'cbt' ? [0, 1, 2] : [0, 1, 2, 3]).map(i => ({ t: 'pp', id: p.id + '.' + i, i }));
    const ends = p.t === 'tps' || p.t === 'cbt' ? [[0, 1], [2, 3], [4, 5]] : [[0, 1], [2, 3], [0, 3], [2, 1]].slice(0, p.t === 'dps' || p.t === 'cbd' ? 2 : 4);   // (a DPST: its two poles, top and bottom, across; a 3PST: its three)
    p._poles.forEach((k, i) => { Object.assign(k, { x: p, _a: p._t[ends[i][0]], _b: p._t[ends[i][1]] }); const w = i < 2 || p.t === 'tps' || p.t === 'cbt' ? 120 : 170; edges.push({ a: k._a, b: k._b, w, kind: 'part', part: k }); jedges.push({ kind: 'part', a: k._a, b: k._b, len: isBrk(p) ? 2 : w, part: k }); });   // (a DPST or 3PST circuit breaker: crossed at once, as a single one is)
  }
  for (const p of parts) if (p.t === 'mtr') p._t = terms(p).map(([x, y], j) => node(x, y, tk(p, j, x, y)));
  const jadj = new Map(), feedV = new Map();
  for (const [i, v] of xfmFeeds) feedV.set(i, v);
  for (const i of toL2) { edges.push({ a: L2, b: i, w: 0, kind: 'w' }); feedV.set(i, 0); }   // (a wire shorted to L2)
  jedges.forEach((e, i) => { e.i = i; for (const v of [e.a, e.b]) { if (!jadj.has(v)) jadj.set(v, []); jadj.get(v).push(e); } });
  const feeds = [];
  for (const [k, i] of index) {
    if (k.includes('#')) continue;
    const n = nodes[i];
    if (barsOn() && n.x === 0) { edges.push({ a: L1, b: i, w: 0, kind: 'w' }); feeds.push({ x: 0, y: n.y, t: 'L1', bar: true }); feedV.set(i, 1); }
    if (barsOn() && n.x === W) { edges.push({ a: L2, b: i, w: 0, kind: 'w' }); feeds.push({ x: W, y: n.y, t: 'L2', bar: true }); feedV.set(i, 0); }
  }
  // the phase boxes: every connection point of one is its phase (PH: a node for each phase in use, joined to all of them;
  // three-phase power is kept apart from L1 and L2, see phasesNow)
  const PH = {};
  for (const p of parts) if (isPh(p)) {
    const h = PH[p.L] ?? (PH[p.L] = node(-10 - phK(p.L), 0, 'PH' + p.L));
    p._t = terms(p).map(([x, y], j) => { const i = node(x, y, tk(p, j, x, y)); edges.push({ a: h, b: i, w: 0, kind: 'w' }); return i; });
  }
  // a centre-tapped transformer's secondary: a split-phase supply of its own, X1, X2 and X0 (its middle) each a 'phase' (S1:,
  // S2: and S0: with its id, see phK), joined to its terminal through a switch inside it, closed while its primary is fed
  for (const p of parts) if (p.t === 'xfm' && p.ct) {
    const ks = ['S1:', 'S2:', 'S0:'].map((s, i) => { const L = s + p.id; return PH[L] = node(-20 - i, 0, 'PH' + L); });
    if (!p._sw || p._sw.length !== 3) p._sw = [0, 1, 2].map(i => ({ t: 'xsw', id: 'xc' + i + p.id }));
    p._sw.forEach((k, i) => { Object.assign(k, { x: p, _a: ks[i], _b: p._t[[2, 3, 4][i]] }); edges.push({ a: k._a, b: k._b, w: 2, kind: 'part', part: k });
      const je = { kind: 'part', a: k._a, b: k._b, len: 2, part: k, i: jedges.length }; jedges.push(je); for (const v of [je.a, je.b]) { if (!jadj.has(v)) jadj.set(v, []); jadj.get(v).push(je); } });   // (the runs of wire are listed already)
  }
  // the supply boxes: every connection point of an L1 box is L1, of an L2 box L2
  for (const p of parts) if (isSrc(p)) {
    const one = p.t === 'l1';
    p._t = terms(p).map(([x, y], j) => { const i = node(x, y, tk(p, j, x, y)); edges.push({ a: one ? L1 : L2, b: i, w: 0, kind: 'w' }); feeds.push({ x, y, t: one ? 'L1' : 'L2', box: p }); feedV.set(i, one ? 1 : 0); return i; });
  }
  // ground: each Ground part's end is earth (the meter holds it at 0 V; the circuit itself sends no current into it)
  const GND = [];
  for (const p of parts) if (isGnd(p)) { p._t = terms(p).map(([x, y], j) => node(x, y, tk(p, j, x, y))); GND.push(p._t[0]); }
  // a wire shorted to ground (Dallas, 24 Nov 2026): in the control circuit, as shorted to L2 (its L2 is grounded) unless
  // every transformer feeding it has its secondary ungrounded; in the power circuit, joined to the earth (EARTH), which
  // the voltage system bonds to its neutral or its grounded phase (a short, so the fuse blows), or, ungrounded, to nothing
  // (one fault: nothing trips; the meter shows it)
  let EARTH;
  if (toGnd.length) {
    const par = nodes.map((_, i) => i), f = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
    for (const e of edges) { const a = f(e.a), b = f(e.b); if (a !== b) par[a] = b; }
    const phs = new Set(Object.values(PH).map(f)), ctl = new Set([f(L1), f(L2)]);
    const xs = parts.filter(p => p.t === 'xfm' && !p.ct), ctlGnd = !xs.length || xs.some(p => !p.ug);
    for (const i of toGnd) {
      if (!phs.has(f(i)) && ctl.has(f(i))) { if (ctlGnd) { edges.push({ a: L2, b: i, w: 0, kind: 'w' }); feedV.set(i, 0); } continue; }
      if (EARTH === undefined) { EARTH = node(-40, 0, 'EARTH'); GND.push(EARTH); }
      edges.push({ a: EARTH, b: i, w: 0, kind: 'w' });
    }
    const g = vsGnd();
    if (EARTH !== undefined && g) { const h = PH[g] ?? (PH[g] = node(-10 - phK(g), 0, 'PH' + g)); edges.push({ a: EARTH, b: h, w: 0, kind: 'w' }); }   // (bonded at the supply, whether or not its box is on the panel)
  }
  const adj = nodes.map(() => []);
  edges.forEach((e, i) => { e.i = i; adj[e.a].push(i); adj[e.b].push(i); });
  // wires that cross without joining: the horizontal one hops over the vertical one
  const hops = [];
  for (const v of wires) if (v.x1 === v.x2) for (const h of wires) if (h.y1 === h.y2) {
    const x = v.x1, y = h.y1;
    if (x > Math.min(h.x1, h.x2) && x < Math.max(h.x1, h.x2) && y > Math.min(v.y1, v.y2) && y < Math.max(v.y1, v.y2) && !(wk(h, x, y) != null && wk(h, x, y) === wk(v, x, y))) hops.push([x, y]);
  }
  return { nodes, edges, adj, subs, L1, L2, feeds, hops, jedges, jadj, feedV, PH, GND, EARTH, J };
}
function components(net, ok) {
  const par = net.nodes.map((_, i) => i);
  const f = i => { while (par[i] !== i) { par[i] = par[par[i]]; i = par[i]; } return i; };
  net.edges.forEach(e => { if (ok(e)) { const a = f(e.a), b = f(e.b); if (a !== b) par[a] = b; } });
  return f;
}
// build-mode check: with every button passing current, is each coil wired from L1 to L2? (A load in series with
// others is fine, with a note of the voltage it gets: { note }.)
// a load not on the voltage it's made for (Dallas, 23 Nov 2026): what it gets, what it's made for, and whether it'll burn out
const voltNote = (p, v, R) => `On ${Math.round(v * 10) / 10} V, made for ${R} V` + (v > BURN_OVER * R + 1e-6 ? ': it will burn out' : p.t === 'mt1' && v < PULL_IN * R - 1e-6 ? ': it will stall' : '');
// the control circuit's voltage while building: 120 V, or what its transformer gives as wired (its primary across the phases
// it's on, against its rating)
function ctrlVolts(net, f0) {
  const p = parts.find(q => q.t === 'xfm' && !q.ct && q._a !== undefined); if (!p) return SUPPLY_V;
  const a = phaseAt(net, f0, p._a), b = phaseAt(net, f0, p._b), across = a > 0 && b > 0 && a !== b ? phAcross(a, b) : SUPPLY_V, r = p.pr ? +p.pr : across;
  return (p.s24 ? 24 : SUPPLY_V) * across / r;
}
function wiringIssues(net) {
  const f = components(net, e => e.kind === 'w' || isSw(e.part)), l1 = f(net.L1), l2 = f(net.L2), out = new Map();
  if (l1 === l2) out.set('short', true);
  const S = l1 === l2 ? null : loadShares(f, net);
  /* three-phase power: starters are never all in at once (a reversing pair is interlocked), so the phases are looked
     at with every switch closed but the starters (V[0]), and then with each starter closed on its own. A short is
     one with no starter in, or one that closing a single starter makes; a motor or transformer is fed if it is in
     any of them */
  const sts = parts.filter(q => q.t === 'mst'), isSt = e => e.part && e.part.t === 'pp' && e.part.x.t === 'mst';
  const fixed = e => e.kind === 'w' || (isSw(e.part) && !isSt(e)), V = [components(net, fixed), ...sts.map(m => components(net, e => fixed(e) || (isSt(e) && e.part.x === m)))];
  const f0 = V[0], k1 = f0(net.L1), k2 = f0(net.L2);
  sts.forEach((m, i) => { const fm = V[i + 1], hs = Object.keys(net.PH);
    for (const a of hs) for (const b of hs) if (a < b && fm(net.PH[a]) === fm(net.PH[b]) && f0(net.PH[a]) !== f0(net.PH[b]) && !out.has(m.id)) out.set(m.id, `Closing it joins ${phName(a)} to ${phName(b)}`); });
  // (a part with an end sitting on wiring it is not joined to: moved onto a wire, it is not put into it (stage 2))
  if (net.J) for (const p of parts) if (!isBox(p) && p.t !== 'stand') {
    const bad = terms(p).some(([x, y], i) => { const g = net.J.get('t' + p.id + ':' + i), k = key(x, y);
      return wires.some(w => (isEnd(w, x, y) || onSeg(w, x, y)) && (g == null || net.J.get('w' + w.id + '@' + k) !== g)); });
    if (bad) out.set(p.id, 'Sits on a wire it is not joined to');
  }
  for (const p of parts) {
    if (out.has(p.id)) continue;
    if (p.t === 'stand') { out.set(p.id, { note: 'A stand-in: drawn, not run' }); continue; }
    if (isSrc(p)) { if (!p._t.some(i => net.adj[i].length > 1)) out.set(p.id, 'Not wired to anything'); continue; }
    if (p.t === 'xov' || p.t === 'dps' || p.t === 'tps' || p.t === 'cbd' || p.t === 'cbt') { if (p._t.some(i => net.adj[i].length < 2)) out.set(p.id, 'An end is not connected'); continue; }
    if (p.t === 'dpd') { if ([0, 3].some(c => net.adj[p._t[c]].length < 2 || !p._t.slice(c + 1, c + 3).some(i => net.adj[i].length > 1))) out.set(p.id, 'An end is not connected'); continue; }
    if (p.t === 'sp2') { if (net.adj[p._t[0]].length < 2 || !p._t.slice(1).some(i => net.adj[i].length > 1)) out.set(p.id, 'An end is not connected'); continue; }
    if (isPwr3(p)) {
      if (!p._t.some(i => net.adj[i].length > 1)) out.set(p.id, 'Not wired to anything');
      else if (p.t === 'mst' && !parts.some(q => q.t === 'coil' && q.L === p.L)) out.set(p.id, `No ${p.L} coil`);
      continue;
    }
    if (p.t === 'mtr') {
      if (!p._t.some(i => net.adj[i].length > 0)) out.set(p.id, 'Not wired to anything');
      else if (!V.some(fv => new Set(p._t.map(i => phaseAt(net, fv, i)).filter(k => k > 0 && k < 4)).size === 3)) out.set(p.id, 'Not fed all three phases');
      else if (p.rv) { const fv = V.find(fv => new Set(p._t.map(i => phaseAt(net, fv, i)).filter(k => k > 0 && k < 4)).size === 3), v = phAcross(phaseAt(net, fv, p._t[0]), phaseAt(net, fv, p._t[1]));   // (on the wrong voltage for its nameplate)
        if (Math.abs(v - p.rv) > 2) out.set(p.id, { note: `On ${Math.round(v * 10) / 10} V, made for ${p.rv} V` + (v < MTR_LOW * p.rv ? ': it will stall' : v > MTR_HIGH * p.rv ? ': it will overheat' : '') }); }
      continue;
    }
    if (isPh(p)) {
      const c = f0(net.PH[p.L]), o = Object.keys(net.PH).filter(k => k !== p.L && f0(net.PH[k]) === c);
      if (!phLive(phK(p.L))) out.set(p.id, `No ${phName(p.L)} in a ${VSYS_LIST[VSYS].name} system`);   // (an L3 box on a split-phase supply)
      else if (o.length) { out.set(p.id, `Shorted to ${phName(o[0])}`); out.set('phshort', `${phName(p.L)} connects straight to ${phName(o[0])}`); }
      else if (c === k1 || c === k2) { out.set(p.id, 'Joined to the control circuit'); out.set('phshort', `${phName(p.L)} connects straight to the control circuit's ${c === k1 ? 'L1' : 'L2'}`); }
      else if (!p._t.some(i => net.adj[i].length > 1)) out.set(p.id, 'Not wired to anything');
      continue;
    }
    if (isGnd(p)) { const k = phaseAt(net, f0, p._t[0]); if (!net.adj[p._t[0]].length) out.set(p.id, 'Not wired to anything'); else if (k > 0 && k < 4 && String(k) !== vsGnd()) out.set(p.id, `${phName(k)} is joined straight to ground`); else if (f0(p._t[0]) === k1) out.set(p.id, 'L1 is joined straight to ground'); continue; }
    if (isJmp(p)) { if (!p._t.some(i => net.adj[i].length > 1)) out.set(p.id, 'Not wired to anything'); else if (!parts.some(q => q !== p && isJmp(q) && q.L === p.L)) out.set(p.id, `No other continuation ${p.L}`); continue; }
    const a = f(p._a), b = f(p._b);
    // (a transformer's primary, or a light, coil, solenoid or heater, across two phases or a phase and the neutral (Dallas, 22
    // Nov 2026): fine; one not on the voltage it's made for gets a note)
    if (LOADT(p.t)) { const fv = V.find(fv => phaseFed(net, fv, p)); if (fv) { const v = phAcross(phaseAt(net, fv, p._a), phaseAt(net, fv, p._b));
      if (p.t !== 'xfm' && p.rv && Math.abs(v - p.rv) > 2) out.set(p.id, { note: voltNote(p, v, p.rv) }); continue; } }
    // (a light, coil, solenoid or heater from a phase to ground (Dallas, 24 Nov 2026: ground-detector lights): fine; on a grounded
    // system, a note when it isn't made for the voltage from that phase to ground)
    if (RATED(p.t)) { const gs = new Set((net.GND || []).map(f0)), ka = phaseAt(net, f0, p._a), kb = phaseAt(net, f0, p._b), ga = gs.has(f0(p._a)), gb = gs.has(f0(p._b));
      if ((ga && kb > 0 && kb < 4) || (gb && ka > 0 && ka < 4)) { const g = vsGnd(); if (g && p.rv) { const v = phAcross(ga ? kb : ka, phK(g)); if (Math.abs(v - p.rv) > 2) out.set(p.id, { note: voltNote(p, v, p.rv) }); } continue; } }
    if (LOADT(p.t)) {
      const sh = S ? S.share.get(p.id) || 0 : 1;
      if (sh < 1e-9) out.set(p.id, p.t === 'xfm' && (phaseAt(net, f0, p._a) || phaseAt(net, f0, p._b)) ? 'Not wired across two phases' : phaseAt(net, f0, p._a) > 0 || phaseAt(net, f0, p._b) > 0 ? 'Not wired across a phase and the neutral or another phase' : 'Not wired from L1 to L2');
      else { const v = sh * ctrlVolts(net, f0), R = p.rv || ctrlNomK() * SUPPLY_V; if (RATED(p.t) && Math.abs(v - R) > 2 && (sh >= 1 - 1e-6 || p.rv || v > BURN_OVER * R)) out.set(p.id, { note: (sh < 1 - 1e-6 ? 'In series: ' : '') + voltNote(p, v, R) });
        else if (sh < 1 - 1e-6) out.set(p.id, { note: `In series: ${Math.round(sh * SUPPLY_V * 10) / 10} V` }); }
    }
    else if (net.adj[p._a].length < 2 || net.adj[p._b].length < 2) out.set(p.id, 'An end is not connected');
  }
  return out;
}
// the phase that junction n is joined to through f (0: none; -1: more than one, or a phase and the control circuit)
function phaseAt(net, f, n) {
  let k = 0; const c = f(n);
  for (const L in net.PH) if (f(net.PH[L]) === c && phLive(phK(L))) { if (k) return -1; k = phK(L); }
  return k && (c === f(net.L1) || c === f(net.L2)) ? -1 : k;
}
// a transformer whose primary is across two different phases
const phaseFed = (net, f, p) => { const a = phaseAt(net, f, p._a), b = phaseAt(net, f, p._b); return a > 0 && b > 0 && a !== b; };
