/* ---------------- run mode ---------------- */
let prevT = performance.now();
// (whatever goes wrong in one frame, the next is always asked for: one fault must never stop the clock for good, which
// would leave the panel frozen even after Reset)
function frame(now) {
  try { frameBody(now); if (TS_MODE) tsTick(now); } catch (e) { console.error(e); } finally { requestAnimationFrame(frame); }
}
function frameBody(now) {
  const real = Math.min(.5, Math.max(0, (now - prevT) / 1000)), dt = Math.min(.1, real); prevT = now;
  if (!editing) {
    // at high speed a busy circuit (a buzzer, say) can have more to do in one frame than the computer can manage: it
    // does what it can in a set time and carries on from there next frame, so the page never stalls
    const target = simT + dt * speed, ran = eventsRun, was = simT;
    tickRealTimers(real);   // (timers counting real time go by the clock; one timing out now is acted on below)
    if (runEvents(target, performance.now() + 12)) simT = target;
    flowTick(real);   // (flow switches' water, by the clock)
    pvTick(was, simT, dt);   // (heaters and the like moving their process values on: by the circuit's time, or in real time)
    if (mode === 'click') for (const L in autoRel) if (!busyQueue() && simT > busyUntil + .5) { delete autoRel[L]; press(L, false); }
    // once the circuit has settled (nothing on its way, and the last coil, light and contact has finished changing)
    // nothing on the panel moves, so it is not painted again until something happens: an idle circuit costs nothing
    // (at high speed a whole chain of changes can start and finish within one frame: whatever happened is painted)
    // (and once more as it settles, so whatever was moving is painted where it stopped, even when a fast clock went past
    // the end of the movement within one frame)
    if (needPaint || eventsRun !== ran || busyQueue() || simT <= busyUntil + 0.6 || was <= busyUntil + 0.6 || simT <= paintUntil + 0.6 || was <= paintUntil + 0.6) { paint(); needPaint = false; }
    else if (anyTiming()) paintTimers();   // (a timer counting down: only its readout changes)
  }
}
/* option 1 (Dallas, 26 Nov 2026): motion means current, colour means voltage. A stretch of wire moves (1 the way it was drawn,
   -1 the other) only where current goes through it: its colour is not a dimmed one, and the current's way along it is known */
function vMove(s, c) {
  if (!c || !vOn() || V_DS.has(c)) return 0;
  return vWay(s.a, s.b);
}
/* the dashes (Dallas, 26 Nov 2026): MV_DASH long every MV_P, moving MV_P every MV_DUR seconds. Every stretch's dashes are set by how
   far the current has come to its start, and all keep one clock, so where stretches meet (a corner, a riser, a lead into a part)
   the dashes run on unbroken, and a stretch that starts moving is revealed in step rather than starting afresh */
const MV_DASH = 13, MV_P = 30; let MV_DUR = 0.3;
function mvAttrs(n, fwd, ink, cls = 'mv', back = 0) {   // (back: the drawn line starts this far before n)
  const D = (vDirAt(n) || [0, 0])[1] + (fwd ? -back : back), o = fwd ? D : MV_DASH - D, m = ((o % MV_P) + MV_P) % MV_P;
  return { class: cls, stroke: ink, 'stroke-dashoffset': m.toFixed(2), 'data-o': m.toFixed(2), 'data-f': fwd ? 1 : 0 };
}
/* every stretch's dashes on the page's one clock (all started at its time 0), so stretches drawn at different moments, a wire
   and the lead it runs into, stay exactly in step (CSS animations start whenever each is first drawn, a few frames apart) */
const MV_SLOW = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 4 : 1;
function mvGo(e) {
  if (!e.animate) return e; const o = +e.getAttribute('data-o');
  const a = e.animate([{ strokeDashoffset: o + 'px' }, { strokeDashoffset: (o - MV_P) + 'px' }], { duration: MV_DUR * 1000 * MV_SLOW, iterations: Infinity, direction: e.getAttribute('data-f') === '1' ? 'normal' : 'reverse' });
  try { a.startTime = 0; } catch (_) {}
  return e;
}
function mvSpeed() { if (!document.getAnimations) return; for (const a of document.getAnimations()) { const t = a.effect && a.effect.target; if (t && t.classList && t.classList.contains('mv')) { a.effect.updateTiming({ duration: MV_DUR * 1000 * MV_SLOW }); a.startTime = 0; } } }
// a part's lead with current through it (in at a load's hot side, out at its return; through a contact from its higher side)
function paintLeadMv(L, p, n) {
  const c = showCol(n, simT), A = vDirAt(n), full = L.full;
  let way = 0;
  if (c && A && !V_DS.has(c) && full) {
    if (LOADT(p.t)) way = A[2] === 'h' ? 1 : A[2] === 'r' ? -1 : 0;
    else { const m = n === p._a ? p._b : p._a, B = vDirAt(m), cm = showCol(m, simT); if (B && cm && !V_DS.has(cm)) way = vWay(n, m) || (A[1] !== B[1] ? (A[1] < B[1] ? 1 : -1) : 0); }   // (or, level, from the end the current reaches first)
  }
  const k = way ? way + ':' + c + ':' + (A[1] | 0) : '';
  if (k === L.mk) return; L.mk = k;
  if (L.mv) { L.mv.remove(); L.mv = null; }
  if (!way) return;
  // (over the lead's own line, and from as far out as its round end reaches over the wire)
  const cap = 4.45, x1 = L.term + (L.term < L.body ? -cap : cap);
  L.mv = el('line', { x1, x2: L.body, y1: L.y, y2: L.y, ...mvAttrs(n, way > 0, mvInk(c), 'mv', cap) });
  const top = [L.cur, L.old].reduce((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? b : a));
  top.parentNode.insertBefore(L.mv, top.nextSibling); mvGo(L.mv);
}
/* a part's plain leads (a motor's, a transformer's, a fuse's, a breaker's, a toggle switch's, a supply box's...): the moving
   dashes of the wire that meets it carry on along the lead into the part's body (or out of it), in step, over the lead's round
   end, so the current is never seen to pass under it (Dallas, 5 Dec 2026). Which way: as the wire's own dashes go at that end. */
function stubEnds(V) {
  const M = new Map(), add = (n, inn) => { let e = M.get(n); if (!e) M.set(n, e = { i: 0, o: 0 }); if (inn) e.i++; else e.o++; };
  for (const it of V.runs || []) { const mv = it.mvs; if (!mv) continue; it.subs.forEach((s, i) => { const w = mv[i]; if (w) { add(s.b, w > 0); add(s.a, w < 0); } }); }
  return M;
}
function paintStubsMv(p, v, M) {
  let T = null;
  for (const q of [...(v.src || []), ...(v.stub || [])]) {
    const n = q.n, c = M && showCol(n, simT), e = c && !V_DS.has(c) && M.get(n);
    let way = e ? (e.i && !e.o ? 1 : e.o && !e.i ? -1 : 0) : 0;
    if (e && !way) { const A = vDirAt(n); way = A && A[2] === 'h' ? 1 : A && A[2] === 'r' ? -1 : 0; }   // (a wire going on past the terminal: as the part's side says)
    const k = way ? way + ':' + c + ':' + ((vDirAt(n) || [0, 0])[1] | 0) : '';
    if (k === q.mk) continue; q.mk = k;
    if (q.mv) { q.mv.remove(); q.mv = null; }
    if (!way) continue;
    // (the lead's two ends: the one on a terminal, and the body's)
    T = T || terms(p); const ln = q.ln, P = ['x1', 'y1', 'x2', 'y2'].map(a => +ln.getAttribute(a));
    const atT = (x, y) => T.some(([tx, ty]) => Math.abs(tx - x) < .6 && Math.abs(ty - y) < .6);
    const [tx, ty, bx, by] = atT(P[0], P[1]) || !atT(P[2], P[3]) ? P : [P[2], P[3], P[0], P[1]];
    const L = Math.hypot(bx - tx, by - ty); if (L < 1) continue;
    const cap = 4.45, ux = (tx - bx) / L, uy = (ty - by) / L;
    q.mv = el('line', { x1: tx + ux * cap, y1: ty + uy * cap, x2: bx, y2: by, ...mvAttrs(n, way > 0, mvInk(c), 'mv', cap) });
    ln.parentNode.insertBefore(q.mv, ln.nextSibling); mvGo(q.mv);
  }
}
function vDirE(n) { const a = VTL.get(n); if (!a) return undefined; for (let i = a.length - 1; i >= 0; i--) if (a[i][0] <= simT + 1e-9) return a[i]; }
function vDirAt(n) { const e = vDirE(n); return e && e[3]; }
// which way the current goes from junction a to its neighbour b (1 toward b, -1 toward a, 0 neither or unknown): as the more
// recently recorded of the two says
function vWay(a, b) {
  const A = vDirE(a), B = vDirE(b); if (!A || !B || !A[3] || !B[3]) return 0;
  const wa = A[3][3] && A[3][3][b], wb = B[3][3] && B[3][3][a] ? -B[3][3][a] : undefined;
  if (wa && wb && wa !== wb) return A[0] >= B[0] ? wa : wb;
  return wa || wb || 0;
}
// (the dashes: dark on a light wire, light on a dark one)
const MV_INK = new Map();
// (solid, so where a lead's dashes and its wire's overlap they don't darken)
function mvInk(c) { let k = MV_INK.get(c); if (k === undefined) { const L = oklab(c)[0]; k = L > 0.72 ? mixOk(c, '#000000', .55) : mixOk(c, '#ffffff', .8); MV_INK.set(c, k); } return k; }
function paint() {
  for (const V of VIEWS) paintView(V);
  paintStation(); overviewTick();
  const fl = document.getElementById('fault');
  // (no notice for a short a fuse is about to clear: the blown fuse shows it)
  const msg = shortNow && !shortFuses().length ? 'Short circuit! L1 is connected straight to L2 with no coil in between. In a real panel the fuse or breaker would open. Release the button or change the wiring to clear it.'
    : phFault ? phFault + ' In a real panel the fuses or breaker would open. Change the wiring to clear it.' : '';
  if (fl.hidden !== !msg || fl.textContent !== msg) { fl.hidden = !msg; fl.textContent = msg; }
}
// one drawing of the circuit (the main view, or the second pane in split view): the wires and the parts
function paintView(V) {
  if (!V.runs) return;
  // only the wires in view are recoloured (a whole machine's print has hundreds; scrolling or zooming asks for a paint,
  // so a wire coming into view catches up at once). In Columns view the wires are moved about, so every one is.
  const R = LAYOUT ? null : V === view ? [cam.x, cam.y, viewW(), viewH()] : V === view2 && !pane2.hidden ? [cam2.x, cam2.y, viewW2(), viewH2()] : null, M = 60;
  if (!TS_MODE) for (const it of V.runs) {
    if (R && it.bb && (it.bb[2] < R[0] - M || it.bb[0] > R[0] + R[2] + M || it.bb[3] < R[1] - M || it.bb[1] > R[1] + R[3] + M)) continue;
    const cols = it.subs.map(s => lit(s.a, simT) && lit(s.b, simT) ? showCol(s.b, simT) : null), mv = it.subs.map((s, i) => vMove(s, cols[i])), k = cols.join('|') + mv.join('');
    it.mvs = mv;   // (kept: a part's plain leads carry on these dashes, below)
    if (k === it.last) continue; it.last = k;
    // each lit stretch of the wire is one smooth stroke, shaded along its length with a gradient
    it.g.innerHTML = '';
    for (let i = 0, k = 0; i < cols.length;) {
      if (!cols[i]) { i++; continue; }
      let j = i; while (j + 1 < cols.length && cols[j + 1]) j++;
      const a = it.subs[i], b = it.subs[j], id = `rg${V.tag}${it.n}_${k++}`, n = j - i + 1;
      const gr = el('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: a.x1, y1: a.y1, x2: b.x2, y2: b.y2 }, it.g);
      for (let m = i; m <= j; m++) if (m === i || m === j || cols[m] !== cols[m - 1] || cols[m] !== cols[m + 1]) el('stop', { offset: ((m - i + .5) / n).toFixed(4), 'stop-color': cols[m] }, gr);
      el('path', { d: V.shape(a.x1, a.y1, b.x2, b.y2), fill: 'none', stroke: `url(#${id})`, 'stroke-width': 8.9, 'stroke-linecap': 'round' }, it.g);
      i = j + 1;
    }
    // (where current goes through it: dashes moving the way it goes, over the colour (option 1, Dallas 26 Nov 2026))
    it.mg.innerHTML = '';
    for (let i = 0; i < mv.length;) {
      if (!mv[i]) { i++; continue; }
      let j = i; while (j + 1 < mv.length && mv[j + 1] === mv[i]) j++;
      const a = it.subs[i], b = it.subs[j], hz = a.y1 === b.y2 && a.x1 !== b.x2;
      // (a level wire is drawn left to right; an upright one from its first stretch's start)
      const fwd = hz ? (b.x2 > a.x1) === (mv[i] > 0) : mv[i] > 0, start = hz && b.x2 < a.x1 ? b.b : a.a, ink = mvInk(cols[i]);   // (where the drawn path starts)
      if (hz || a.x1 !== b.x2) mvGo(el('path', { d: V.shape(a.x1, a.y1, b.x2, b.y2), ...mvAttrs(start, fwd, ink) }, it.mg));
      else {   // (upright: in pieces, leaving a gap where a level wire hops over it)
        const x = a.x1, y0 = a.y1, y1 = b.y2, dn = y1 > y0 ? 1 : -1, cut = NET.hops.filter(([hx, hy]) => hx === x && (hy - y0) * dn > 0 && (y1 - hy) * dn > -20).map(([, hy]) => [hy - 20, hy + 2]).sort((u, w) => (u[0] - w[0]) * dn);
        let from = y0; const seg = (u, w) => { if ((w - u) * dn <= 0.5) return; mvGo(el('path', { d: `M${x} ${u}L${x} ${w}`, ...mvAttrs(start, fwd, ink, 'mv', -Math.abs(u - y0)) }, it.mg)); };
        for (const [lo, hi] of cut) { const [p, q] = dn > 0 ? [lo, hi] : [hi, lo]; seg(from, dn > 0 ? Math.min(p, y1) : Math.max(p, y1)); from = q; }
        seg(from, y1);
      }
      i = j + 1;
    }
  }
  if (!TS_MODE && V.jdots) for (const d of V.jdots) {
    if (R && (d.x < R[0] - M || d.x > R[0] + R[2] + M || d.y < R[1] - M || d.y > R[1] + R[3] + M)) continue;
    const c = lit(d.n, simT) ? showCol(d.n, simT) : null, f = c && vOn() && !V_DS.has(c) ? c : 'transparent';
    if (f !== d.c) d.el.setAttribute('fill', d.c = f); }
  // (which way current moves at each wire's ends, for the plain leads of parts below)
  const ENDS = TS_MODE || !vOn() ? null : stubEnds(V);
  // parts: each one is only touched when how it looks has changed (redrawing a part, with its shadow, is costly)
  for (const p of parts) {
    const v = V.parts.get(p.id); if (!v || p.t === 'stand') continue;
    if ((v.src && v.src.length) || v.stub) paintStubsMv(p, v, ENDS);
    if (v.burn) { const b = BLOWN[p.id] ? 'inline' : 'none'; if (v.burn.getAttribute('display') !== b) v.burn.setAttribute('display', b); }   // (burned out)
    if (p.t === 'xfm') { paintXfm(p, v); continue; }
    if (isPwr3(p)) { paintPwr(p, v); continue; }
    if (p.t === 'mtr') { paintMtr(p, v); continue; }
    if (p.t === 'mt1') { paintMt1(p, v); continue; }
    if (p.t === 'cbd' || p.t === 'cbt') { for (const q of v.src) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); }
      setBreaker(v, p, lswPos(p), !!BLOWN[p.id], (p._poles || []).map(cbkPole), lswClosed(p)); continue; }   // (a DPST or 3PST circuit breaker: each pole as a single one's, below)
    if (isTglN(p)) { for (const q of v.src) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); } if (p.t === 'xov') setXover(v, p, lswPos(p)); else if (p.t === 'dps' || p.t === 'tps') setDpst(v, p, lswPos(p)); else if (p.t === 'dpd') setDpdt(v, p, lswPos(p)); else setSpdt(v, p, lswPos(p)); continue; }
    if (isJmp(p)) {
      for (const q of v.src || []) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); }
      const c = (p._c !== undefined && showCol(p._c, simT)) || '#8a8a8a'; if (c !== v.cc) { v.cc = c; for (const ch of v.chev) ch.setAttribute('stroke', c); }
      continue;
    }
    if (isSrc(p) || isPh(p) || isGnd(p)) { if (v.src) for (const q of v.src) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); } continue; }
    // (a load across the phases or a phase and the neutral: each lead the colour of the phase at its end)
    for (const S of ['A', 'B']) { const n = S === 'A' ? p._a : p._b, k = LOADT(p.t) && PARR.size ? phaseOfAt(n, simT) : 0; if (vOn()) { paintLead(v.lead[S], vLead(p, n)); if (!TS_MODE) paintLeadMv(v.lead[S], p, n); continue; } paintLead(v.lead[S], k ? [{ t0: -1e9, col: (PARR.get(n) || PDARK.get(n) || {}).c || phColK(k), from: 'term' }] : p._lead && p._lead[S]); }
    let k;
    if (p.t === 'btn') paintBtn(p, v, p.x, p.y);
    else if (p.t === 'lsw') setLimit(v, p, lswPos(p), lswClosed(p));
    else if (p.t === 'tsw') setTemp(v, p, lswPos(p), lswClosed(p));
    else if (p.t === 'psw') setPress(v, p, lswPos(p), lswClosed(p));
    else if (p.t === 'fsw') setFlow(v, p, lswPos(p), lswClosed(p));
    else if (p.t === 'flt') setFloat(v, p, lswPos(p), lswClosed(p));
    else if (p.t === 'tgl') setToggle(v, p, lswPos(p), lswClosed(p));
    else if (p.t === 'cbk') {
      // (the end current comes in at (its line side): open, or moving, the colour waiting there lights it up to its contact; even
      // while what is past it drains away, so it never flickers grey as it is switched (Dallas, 22 Nov 2026))
      setBreaker(v, p, lswPos(p), !!BLOWN[p.id], [cbkPole(p)], lswClosed(p)); }   // (the colour through it: shown only while its arc is down)
    else if (p.t === 'con' || p.t === 'olc') {
      const s = p.t === 'olc' ? olState(p.L) : CON[p.id]; if (!s) continue;
      const f = clamp01((simT - s.t0) / SWING), e = f * f * (3 - 2 * f);   // ease in and out
      const lift = (s.closing ? lerp(OPEN_LIFT, 0, e) : lerp(0, OPEN_LIFT, e)).toFixed(2);
      k = lift + (s.shut ? 's' : 'o');
      if (k === v.k) continue; v.k = k;
      v.blade.setAttribute('transform', `translate(0 ${-lift})`);
      v.bladeShape.setAttribute('fill', s.shut ? v.col : BLADE_GREY);
      if (v.arrow) { v.arrow.setAttribute('fill', s.shut ? v.col : BLADE_GREY); v.arrow.setAttribute('stroke', s.shut ? v.col : BLADE_GREY); }
      v.posts.setAttribute('fill', s.shut ? v.col : GREY);
    } else if (p.t === 'sel') paintSel(p, v);
    else if (p.t === 'fu1') paintFu1(p, v);
    else if (isSolT(p.t)) paintSol(p, v);
    else if (p.t === 'lamp') {
      const lit = litOf(p); k = lit.toFixed(3);
      if (k === v.k) continue; v.k = k;
      v.fill.setAttribute('fill', mixRgb(GREY, v.col, lit));
      v.glow.setAttribute('opacity', (lit * .55).toFixed(3));
      v.fil.setAttribute('stroke', lit > .5 ? 'rgba(255,255,255,.85)' : 'rgba(30,30,30,.55)');
    } else {
      const on = !!coilOn[p.id], f = p._chg == null ? 1 : clamp01((simT - p._chg) / .5);
      k = (on ? 1 : 0) + ':' + f.toFixed(3) + (v.timer ? ':' + timerLeft(p) + timerLit(p) : '');
      if (k === v.k) continue; v.k = k;
      v.fill.setAttribute('fill', on ? mixRgb(GREY, p.color, f) : mixRgb(p.color, GREY, f));
      v.text.style.fill = (on ? f : 1 - f) > .5 ? DARK_TEXT : LIGHT_TEXT;
      if (v.timer) paintTimer(p, v, on ? f : 1 - f);
    }
  }
}
// a pushbutton's cap (on the circuit, or on the operator station: v is that drawing, centred at x, y)
function paintBtn(p, v, x, y) {
  if (v.nb) return paintNewBtn(p, v, x, y);
  // a button with a light built in: its cap is dim while the light is off, and lights up with it
  let k; const pr = !!down[p.L], lit = v.lit ? Math.max(0, ...lampsOf(p.L).map(litOf)) : 0; k = (pr ? 1 : 0) + ':' + lit.toFixed(3);
  if (k === v.k) return; v.k = k;
  if (v.sec) {   // a secondary drawing pressed: its rim and letter go grey (where the main one's whole cap goes grey)
    v.fill.setAttribute('fill', pr ? SEC_PRESSED : v.secFill);
    v.fill.setAttribute('stroke', pr ? SEC_PRESSED_RIM : p.color);
    v.text.style.fill = pr ? SEC_PRESSED_RIM : p.color;
  } else if (p.estop) {   // an emergency stop latched in: its head darker, the twist-to-release badge showing
    v.fill.setAttribute('fill', pr ? 'url(#gEsHeadIn)' : 'url(#gEsHead)'); v.shine.setAttribute('opacity', pr ? 0 : .28);
    v.text.style.fill = pr ? '#ffb3b8' : '#fff';
  } else {
    v.fill.setAttribute('fill', v.lit ? mixOk(pr ? GREY : mixOk(p.color, GREY, .55), p.color, lit) : pr ? GREY : p.color);
    v.text.style.fill = pr && lit < .5 ? LIGHT_TEXT : DARK_TEXT;
  }
  if (v.lit) {
    v.halo.setAttribute('opacity', (lit * .6).toFixed(3));
    v.badge.setAttribute('fill', mixRgb(GREY, p.color, lit));
    v.badgeFil.setAttribute('stroke', lit > .5 ? 'rgba(255,255,255,.85)' : 'rgba(30,30,30,.55)');
  }
  if (v.twist) v.twist.style.display = pr ? '' : 'none';
  v.press.setAttribute('transform', pr ? `translate(${x} ${y}) scale(${p.estop ? .86 : .93}) translate(${-x} ${-y})` : '');
}
/* a redesigned pushbutton (Dallas, 28 Nov 2026): its NEMA contact lights up like a contact's or a switch's: made (an NO
   pressed, an NC at rest), its leads, rings, bar and stem in the button's own colour; open, grey. No current shows through
   it (the current's colour and dashes stop at its ends, as at a contact). */
function paintNewBtn(p, v, x, y) {
  const es = !!p.estop, pr = !!down[p.L], made = p.nc || es ? !pr : pr, col = es ? ESTOP_COL : p.color || (p.nc ? '#FF0032' : '#00B050');
  const lit = v.lit ? Math.max(0, ...lampsOf(p.L).map(litOf)) : 0;
  const k = `${pr}|${col}|${lit.toFixed(3)}`; if (k === v.k) return; v.k = k;
  const on = made ? col : GREY, bar = made ? col : BLADE_GREY;
  v.sA.setAttribute('fill', on); v.sB.setAttribute('fill', on); v.rA.setAttribute('stroke', on); v.rB.setAttribute('stroke', on);
  v.stem.setAttribute('fill', bar); v.blade.setAttribute('fill', bar);
  if (v.dome) v.dome.setAttribute('stroke', bar);
  v.bar.setAttribute('transform', pr ? `translate(0 ${NB_TRAVEL})` : '');
  if (v.cmp) {} else if (es) { v.fill.setAttribute('fill', pr ? 'url(#gEsHeadIn)' : 'url(#gEsHead)'); v.shine.setAttribute('opacity', pr ? 0 : .28); v.text.style.fill = pr ? '#ffb3b8' : '#fff'; }
  else if (v.sec) { v.fill.setAttribute('fill', pr ? SEC_PRESSED : '#1c1c1c'); v.fill.setAttribute('stroke', pr ? SEC_PRESSED_RIM : col); v.text.style.fill = pr ? SEC_PRESSED_RIM : col; }
  else if (v.lit) { const base = pr ? mixOk(col, '#000000', .28) : mixOk(col, GREY, .55); v.fill.setAttribute('fill', mixOk(base, col, lit)); v.shine.setAttribute('opacity', pr ? 0 : .28); v.text.style.fill = pr && lit < .5 ? LIGHT_TEXT : DARK_TEXT;
    v.halo.setAttribute('opacity', (lit * .6).toFixed(3)); v.badge.setAttribute('fill', mixRgb(GREY, col, lit)); v.badgeFil.setAttribute('stroke', lit > .5 ? 'rgba(255,255,255,.85)' : 'rgba(30,30,30,.55)'); }
  else { v.fill.setAttribute('fill', pr ? mixOk(col, '#000000', .28) : col); v.shine.setAttribute('opacity', pr ? 0 : .28); v.text.style.fill = pr ? LIGHT_TEXT : DARK_TEXT; }
  if (v.twist) v.twist.style.display = pr ? '' : 'none';
  if (!v.cmp) v.press.setAttribute('transform', pr ? `translate(${x} ${v.nb.ky}) scale(${es ? .86 : .87}) translate(${-x} ${-v.nb.ky})` : '');
  v.mvg.innerHTML = '';
}
// a selector switch's handle turning, and its position names
function paintSel(p, v) {
  const T = SELTURN[p.L], pos = selPos(p.L), A = SEL_ANG[selN(p)];
  let ang = A[pos];
  if (T) { const f = clamp01((simT - T.t0) / SEL_TURN), e = f * f * (3 - 2 * f); ang = A[T.from] + (A[T.to] - A[T.from]) * e; }
  const k = pos + ':' + ang.toFixed(2);
  if (k === v.k) return; v.k = k;
  setSelector(v, p, pos, ang);
}
// a part's lead: the latest change flows along it from where it started (the part's end, or its body), at the same
// speed as along a wire; ahead of it, the lead still shows what it had before
/* a solenoid: once it has pulled in, its colour fills it from the end the current comes in at, as the current fills a
   wire (taking as long as the current takes to cross its body), and drains away the same way once the current has
   gone. Current through it without pulling it in (too little voltage, in series) leaves it grey. */
function paintSol(p, v) {
  const Ls = TERM(p) - BODYH(p.t) / 2, at = e => e.t0 + Ls / V;
  // (across the phases or a phase and the neutral: it fills as it comes on, and empties as it goes off)
  const pe = p._pf ? (coilOn[p.id] ? [{ t0: (p._chg ?? -1e9) - Ls / V, col: 'on' }] : [{ t0: -1e9, col: 'on' }, { t0: (p._chg ?? -1e9) - Ls / V, col: null }]) : null;
  const S = p._inS || 'A', evs = pe || (p._lead && p._lead[S]);
  let i = -1; if (evs) for (let k = 0; k < evs.length; k++) if (at(evs[k]) <= simT + 1e-9) i = k;
  const show = !!coilOn[p.id] || !COND[p.id], c = e => show && e && e.col ? v.col : null;
  const cur = i >= 0 ? evs[i] : null, now = c(cur), prev = i > 0 ? c(evs[i - 1]) : null;
  const f = cur ? clamp01((simT - at(cur)) * V / BODYH(p.t)) : 0;
  if (v.glow) { const o = coilOn[p.id] ? (.9 * Math.min(1, (p._sh ?? 1) / ratedShare(p)) ** 2).toFixed(3) : '0'; if (v.glow.style.opacity !== o) v.glow.style.opacity = o; }   // (a heating element glows while it heats)
  const k = `${S}|${f.toFixed(3)}|${now}|${prev}`;
  if (k === v.k) return; v.k = k;
  const htr = p.t === 'htr', LEN = htr ? HTR_LEN : SOL_LEN, d = (htr ? HTR_D : SOL_D)[S === 'A' ? 0 : 1], n = f * LEN;
  for (const [lns, col, dash] of [[v.cur, now, `${n} ${LEN + 1}`], [v.old, prev, `0 ${n} ${LEN + 1}`]]) for (const ln of lns) {
    if (ln.getAttribute('d') !== d) ln.setAttribute('d', d);
    ln.setAttribute('stroke', col || 'transparent'); ln.setAttribute('stroke-dasharray', dash);
  }
}
/* a single fuse: the current crosses it from the end it comes in at, as along a wire (the new colour behind its front,
   what was there before ahead of it). Blown: the line half stays lit, and the load half goes dark from the break out
   to its end; put back: the current carries on from the break to the load end. Either way the front reaches the load
   end just as the change sets off along the lead beyond (so it flows on without a pause). */
// a stretch of a fuse's way through, from a to b (0 at the end its current comes in at, 1 at the other) in colour c
function fuseSpan(v, S, L, a, b, c) { if (S === 'B') [a, b] = [1 - b, 1 - a]; L.r.setAttribute('x', (v.x0 + a * v.span).toFixed(2)); L.r.setAttribute('width', (Math.max(0, b - a) * v.span).toFixed(2)); L.g.setAttribute('fill', c || 'transparent'); }
/* a fuse on a line of the three-phase supply (a pole of the three-pole fuses, or a single fuse on a line): the phase
   crossing it from its line side as it arrives there (over the time it takes to cross the pole); blown, the load half
   going dark from the break; put back, on from the break */
function paintPhaseFuse(q, k, cl) {
  if (TS_MODE) return tsFuse(q, cl);
  const ln = PLINE.get(k) ?? k._a, S = ln === k._a ? 'A' : 'B', lc = showCol(ln, simT), at = PARR.get(ln);
  const T0 = FU1T[k.id], g = T0 === undefined ? 1 : clamp01((simT - T0) * V / (q.span / 2));
  const f = !lc ? 0 : at ? clamp01((simT - at.t) * V / 80) : 1;
  const key = `${lc}|${f.toFixed(3)}|${cl}|${g.toFixed(3)}`; if (key === q.k) return; q.k = key;
  if (!cl) { fuseSpan(q, S, q.cur, 0, .5, lc); fuseSpan(q, S, q.old, .5 + .5 * g, 1, g < 1 ? lc : null); }
  else if (g < 1) { fuseSpan(q, S, q.cur, 0, .5 + .5 * g, lc); fuseSpan(q, S, q.old, .5 + .5 * g, 1, null); }
  else { fuseSpan(q, S, q.cur, 0, f, lc); fuseSpan(q, S, q.old, f, 1, null); }
  q.mark.setAttribute('display', cl ? 'none' : '');
}
// (the Troubleshooter: no current through a fuse, only whether it has blown)
function tsFuse(v, cl) { const k = 'ts' + cl; if (k === v.k) return; v.k = k; for (const L of [v.cur, v.old]) L.g.setAttribute('fill', 'transparent'); v.mark.setAttribute('display', cl ? 'none' : ''); }
function paintFu1(p, v) {
  if (TS_MODE) return tsFuse(v, closed(p));
  // (on a line of the three-phase supply, the phase reaching it: as a pole of the three-pole fuses)
  const pl = PLINE.get(p); if (pl !== undefined && [p._a, p._b].some(n => PARR.has(n) || PDARK.has(n))) return paintPhaseFuse(v, p, closed(p));
  const cl = closed(p), d = DIRS.find(x => x.e.part === p), S = d && d.from === p._b ? 'B' : 'A', outS = S === 'A' ? 'B' : 'A';
  const inN = S === 'A' ? p._a : p._b, outN = S === 'A' ? p._b : p._a;
  // (spans along it, from the end the current comes in at: 0 there, 1 at the other)
  const set = (L, a, b, c) => fuseSpan(v, S, L, a, b, c);
  const T0 = FU1T[p.id], ev = T0 !== undefined && p._lead && p._lead[outS].find(e => e.from === 'body' && e.t0 >= T0 - 1e-9);
  const end = ev ? ev.t0 : T0 + v.span / 2 / V, g = T0 === undefined ? 1 : clamp01((simT - T0) / Math.max(end - T0, 1e-6));
  let k;
  if (!cl) {
    // (the load end keeps its old colour a moment longer than the fuse, until the dark has run out along its lead: the
    // load half takes it again only once that has gone, so it never flashes back on behind the dark)
    const Ls = TERM(p) - BOX / 2, gone = T0 === undefined || simT >= end + Ls / V + 1e-6;
    const a = showCol(inN, simT), b = gone ? showCol(outN, simT) : null; k = `x|${a}|${b}|${g.toFixed(3)}`; if (k === v.k) return; v.k = k;
    set(v.cur, 0, .5, a); if (g < 1) set(v.old, .5 + .5 * g, 1, a); else set(v.old, .5, 1, b);   // (the load half going dark from the break)
  } else if (g < 1) {
    const a = showCol(inN, simT); k = `r|${a}|${g.toFixed(3)}`; if (k === v.k) return; v.k = k;
    set(v.cur, 0, .5 + .5 * g, a); set(v.old, .5 + .5 * g, 1, showCol(outN, simT));   // (put back: on from the break)
  } else {
    const evs = p._lead && p._lead[S], Ls = TERM(p) - BOX / 2, at = e => e.t0 + Ls / V;
    let i = -1; if (evs) for (let n = 0; n < evs.length; n++) if (at(evs[n]) <= simT + 1e-9) i = n;
    const cur = i >= 0 ? evs[i] : null, now = cur && cur.col, prev = i > 0 ? evs[i - 1].col : null;
    const f = cur ? clamp01((simT - at(cur)) * V / v.span) : 0;
    k = `${S}|${f.toFixed(3)}|${now}|${prev}`; if (k === v.k) return; v.k = k;
    set(v.cur, 0, f, now); set(v.old, f, 1, prev);
  }
  v.mark.setAttribute('display', cl ? 'none' : '');
}
/* a transformer: what reaches its terminals lights their leads; the primary fills as the solenoid's bolt does, in the
   colour of the current coming in, from the end it comes in at, and drains the same way; once the primary is fed the
   secondary fills from X1 in the source's colour (the supply it now is), and drains back toward X1 when it is not */
function paintXfm(p, v) {
  for (const q of v.src || []) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); }
  if (TS_MODE) return;   // (the Troubleshooter: no current shown in its windings)
  const S = p._inS || 'A', evs = p._lead && p._lead[S], body = 2 * TERM(p);
  let i = -1; if (evs) for (let k = 0; k < evs.length; k++) if (evs[k].t0 <= simT + 1e-9) i = k;
  const cur = i >= 0 ? evs[i] : null, f = cur ? clamp01((simT - cur.t0) * V / body) : 0;
  const on = !!coilOn[p.id], g = p._chg == null ? 1 : clamp01((simT - p._chg) * V / body);
  const P = p._ph, h = P ? (P.off == null ? clamp01((simT - P.t0) * V / (body / 2)) : 1 - clamp01((simT - P.off) * V / (body / 2))) : 0;
  const pri = P ? ['ph', h.toFixed(3), P.a, P.b] : [S === 'A' ? 0 : 1, f, cur && cur.col, i > 0 ? evs[i - 1].col : null], sc = v.secCol || SRC_COL, sec = [0, g, on ? sc : null, on || p._chg == null ? null : sc];
  const k = pri.join('|') + '/' + sec.join('|');
  if (k === v.k) return; v.k = k;
  const fillW = (W, dir, f, now, before) => {
    const d = W.d[dir], n = f * XFM_LEN;
    for (const ln of [W.old, W.cur]) if (ln.getAttribute('d') !== d) ln.setAttribute('d', d);
    W.cur.setAttribute('stroke', now || 'transparent'); W.cur.setAttribute('stroke-dasharray', f >= 1 ? 'none' : `${n} ${XFM_LEN + 2}`);   // (filled: no dashes, round where the turns meet)
    W.old.setAttribute('stroke', f >= 1 ? 'transparent' : before || 'transparent'); W.old.setAttribute('stroke-dasharray', `0 ${n} ${XFM_LEN + 2}`);
    W.dots[dir].setAttribute('fill', (f > 0 ? now : before) || 'transparent'); W.dots[1 - dir].setAttribute('fill', (f >= 1 ? now : before) || 'transparent');
  };
  if (P) {   // (old: the far half, from H2, in H2's phase)
    const W = v.pri, n = h * XFM_LEN / 2 + (h >= 1 ? 1 : 0);
    W.cur.setAttribute('d', W.d[0]); W.old.setAttribute('d', W.d[1]);
    W.grad.stops[0].setAttribute('stop-color', P.a); W.grad.stops[1].setAttribute('stop-color', P.b);
    for (const ln of [W.cur, W.old]) { ln.setAttribute('stroke', h > 0 ? `url(#${W.grad.id})` : 'transparent'); ln.setAttribute('stroke-dasharray', `${n} ${XFM_LEN + 2}`); }
    W.dots[0].setAttribute('fill', h > 0 ? P.a : 'transparent'); W.dots[1].setAttribute('fill', h > 0 ? P.b : 'transparent');
  } else fillW(v.pri, ...pri);
  fillW(v.sec, ...sec);
  if (v.tap) { const c = g >= .5 && on ? NEU_COL : g < .5 && !on && p._chg != null ? NEU_COL : 'transparent'; v.tap.setAttribute('stroke', c); v.tapDot.setAttribute('fill', c); }   // (a centre tap: the neutral's white while it's on)
}
// a circuit breaker's pole (a single breaker, or one of a DPST's two): the colour through it, and, open, the colour waiting at the end
// current comes in at (0 its left, 1 its right)
function cbkPole(k) { const a = showCol(k._a, simT), b = showCol(k._b, simT), d = DIRS.find(x => x.e.part === k);
  // (on a phase or the neutral: the end the phase is still at, whichever way it comes (Dallas, 22 Nov 2026: from the right); in a
  // control circuit, the end its current comes in at)
  const pa = PARR.has(k._a), pb = PARR.has(k._b), side = pa !== pb ? (pb ? 1 : 0) : d ? (d.from === k._b ? 1 : 0) : a ? 0 : b ? 1 : 0, w = side ? b : a; return { flow: a || b, wait: w ? { side, col: w } : null }; }
function paintLead(L, evs) {
  if (TS_MODE) return;
  let i = -1; if (evs) for (let k = 0; k < evs.length; k++) if (evs[k].t0 <= simT + 1e-9) i = k;
  const cur = i >= 0 ? evs[i] : null, prev = i > 0 ? evs[i - 1].col : null;
  const len = Math.abs(L.term - L.body), from = cur && cur.from === 'body' ? L.body : L.term, to = from === L.term ? L.body : L.term;
  const f = cur ? clamp01((simT - cur.t0) * V / Math.max(len, 1)) : 0, mid = from + (to - from) * f;
  L.full = !!cur && f >= 1; const k = `${from}|${mid.toFixed(1)}|${cur && cur.col}|${prev}`;
  if (k === L.k) return; L.k = k;   // nothing has changed: leave it alone
  const set = (ln, x1, x2, c) => { const show = c && Math.abs(x2 - x1) > 0.5; ln.setAttribute('x1', x1); ln.setAttribute('x2', x2); ln.setAttribute('y1', L.y); ln.setAttribute('y2', L.y); ln.setAttribute('stroke', show ? c : 'transparent'); };
  set(L.cur, from, mid, cur && cur.col); set(L.old, mid, to, prev);
}
function bindButton(g, p) {
  g.setAttribute('class', 'dev'); g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); g.setAttribute('aria-label', captionOf(p));
  const K = opKey(p);   // (a pushbutton's letter; a limit switch's number; a temperature switch's T and its number)
  const linkedSay = () => { const v = pvOf(p); say(`${captionOf(p)} is worked by ${v.name}: set it in the Process window.`); };
  const dn = () => {
    if (pvLinked(p)) return linkedSay();   // (worked by its process value, not by hand)
    if (isBrk(p) && BLOWN[p.id]) { delete BLOWN[p.id]; FU1T[p.id] = simT; if (!lswAct(p)) press(K, !down[K]); else switched(isMulti(p) ? p._poles || [] : [p], simT); needPaint = true; return; }   // (a tripped circuit breaker: a click resets it, on)
    if (p.maint) return press(K, !down[K]);
    if (mode === 'latch') return press(K, !down[K]);   // (the Troubleshooter's Click to Hold: a click holds it down, another lets it go)
    if (mode === 'click') { if (down[K]) return; press(K, true); autoRel[K] = true; } else press(K, true);
  };
  const up = () => { if (mode === 'hold' && !p.maint && !pvLinked(p)) press(K, false); };
  g.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); try { g.setPointerCapture(e.pointerId); } catch (_) {} dn(); });
  g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
  g.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); dn(); } });
  g.addEventListener('keyup', e => { if (e.key === 'Enter' || e.key === ' ') up(); });
}

// a timer's badge (lit while it is energized) and its readout (the whole seconds left, in the timer's colour; dim
// while it is off)
function paintTimer(p, v, lit) {
  v.badge.setAttribute('fill', mixRgb(GREY, p.color, lit));
  v.glass.setAttribute('stroke', lit > .5 ? '#1c1c1c' : '#d8d8d8'); v.sand.setAttribute('fill', lit > .5 ? '#1c1c1c' : '#d8d8d8');
  setReadout(v, p, timerLeft(p), timerLit(p));
}
function paintTimers() { for (const V of VIEWS) if (V.parts) for (const p of parts) if (isTimer(p)) { const v = V.parts.get(p.id); if (v && v.timer) setReadout(v, p, timerLeft(p), timerLit(p)); } }

// a selector switch while running: press a position's name to turn it straight there; anywhere else on its left half
// turns it one position left, its right half one right (or the arrow keys when it has the focus)
function bindSelector(g, p) {
  g.setAttribute('class', 'dev'); g.setAttribute('tabindex', '0'); g.setAttribute('role', 'slider'); g.setAttribute('aria-label', captionOf(p) + ': turn left or right');
  g.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); const at = e.target.closest && e.target.closest('[data-pos]'); if (at) return turn(p.L, +at.dataset.pos); const r = g.getBoundingClientRect(); turn(p.L, selPos(p.L) + (e.clientX < r.left + r.width / 2 ? -1 : 1)); });
  g.addEventListener('keydown', e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); turn(p.L, selPos(p.L) + (e.key === 'ArrowLeft' ? -1 : 1)); } });
}

// an overload's contacts: shut until it trips, lifting off over a moment (as a relay contact's bar)
const olState = L => { const o = OLTRIP[L], r = OLRESET[L]; return o ? { t0: o.t, closing: false, shut: false } : { t0: r ?? -1e9, closing: true, shut: true }; };
// a three-phase part: what reaches each of its ends lights its leads; each pole shows its state, lit where the
// phase goes through it
function paintPwr(p, v) {
  for (const q of v.src) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); }
  if (!p._poles) return;
  const ease = t0 => { const f = clamp01((simT - t0) / SWING); return f * f * (3 - 2 * f); };
  let lev = null;
  if (p.t === 'dsc') { const t0 = DSC_T[p.id] ?? -1e9, e = ease(t0), off = !!DSC[p.id]; lev = off ? lerp(0, 1, e) : lerp(1, 0, e); }
  p._poles.forEach((k, i) => {
    const q = v.poles[i], a = showCol(k._a, simT), b = showCol(k._b, simT), cl = closed(k), c = a || b;
    let key;
    if (p.t === 'dsc') {
      key = `${a}|${b}|${cl}|${lev.toFixed(3)}`; if (key === q.k) return; q.k = key;
      q.bg.setAttribute('transform', `rotate(${(-32 * lev).toFixed(2)} ${q.px} ${q.py})`);
      q.blade.setAttribute('fill', cl && c ? c : BLADE_GREY); q.pa.setAttribute('fill', a || GREY); q.pb.setAttribute('fill', b || GREY);
    } else if (p.t === 'fus') {
      paintPhaseFuse(q, k, cl);
    } else if (p.t === 'mst') {
      const s = CON[p.id] || { t0: -1e9, closing: false, shut: false }, e = ease(s.t0), lift = (s.closing ? lerp(OPEN_LIFT, 0, e) : lerp(0, OPEN_LIFT, e)).toFixed(2);
      key = `${lift}|${s.shut}`; if (key === q.k) return; q.k = key;   // (exactly as a NO relay contact: its coil's colour once shut)
      const col = coilColour(p.L);
      q.bg.setAttribute('transform', `translate(0 ${-lift})`); q.blade.setAttribute('fill', s.shut ? col : BLADE_GREY);
      q.pa.setAttribute('fill', s.shut ? col : GREY); q.pb.setAttribute('fill', s.shut ? col : GREY);
    } else {
      key = `${c}`; if (key === q.k) return; q.k = key;
      q.e.setAttribute('stroke', c || GREY);
    }
  });
  if (v.lever) { v.lever.setAttribute('transform', `rotate(${(45 - 90 * lev).toFixed(2)} ${v.hx} ${v.hy})`); v.onT.setAttribute('fill', lev < .5 ? DSC_HANDLE : '#6a6a6a'); v.offT.setAttribute('fill', lev < .5 ? '#6a6a6a' : DSC_HANDLE); }
  if (v.trip) v.trip.setAttribute('display', OLTRIP[p.L] ? '' : 'none');
}
// a motor: each third of its ring in the phase at its terminal; its fan turning, or shaking, as it runs or hums
function paintMtr(p, v) {
  for (const q of v.src) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); }
  let m = MOT[p.id] || { st: 'off', dir: 0 };
  // (each phase runs on in along its lead and out both ways round its winding from the lug, at the current's speed; and
  // drains the same way when it goes)
  const fr = (p._t || []).map(n => { const on = PARR.get(n), off = PDARK.get(n), e = on && on.t <= simT + 1e-9 ? on : off && off.t <= simT + 1e-9 ? off : null;
    if (!e) return null; const lit = (simT - e.t) * V, dark = e.off != null && e.off <= simT ? (simT - e.off) * V : 0; return { c: e.c || phColK(e.k), lit, dark }; });
  if (m.st !== 'off' && !fr.every((f, i) => !f || f.lit >= v.ldLen[i] || f.dark > 0)) m = { st: 'off', dir: 0 };   // (it starts once the current has reached its windings)
  const key = fr.map(f => f ? f.c + Math.min(f.lit, 999).toFixed(0) + ':' + Math.min(f.dark, 999).toFixed(0) : '-').join('|') + m.st + m.dir; if (key === v.k) return; v.k = key;
  const span = (el_, L, a, b, c) => { a = Math.max(0, Math.min(L, a)); b = Math.max(0, Math.min(L, b)); el_.setAttribute('stroke', c && b > a ? c : 'transparent'); el_.setAttribute('stroke-dasharray', `0 ${a.toFixed(1)} ${(b - a).toFixed(1)} ${L + 2}`); };
  fr.forEach((f, i) => { const Ll = v.ldLen[i];
    span(v.ld[i], Ll + 1, f ? f.dark : 0, f ? f.lit : 0, f && f.c);
    const open = faultOf(p) === 'w' + (i + 1); for (const w of v.wd[i]) span(w, v.wLen + 1, f ? f.dark - Ll : 0, f && !open ? f.lit - Ll : 0, f && f.c);
    const full = f && f.lit >= Ll && f.dark < Ll; v.lug[i].setAttribute('stroke', full ? f.c : GREY); });
  spinFan(v, m.st === 'run' || m.st === 'hot' ? (m.dir < 0 ? 'rev' : 'fwd') : m.st === 'hum' || m.st === 'stall' ? 'hum' : '');
  v.arrow.setAttribute('display', m.st === 'run' || m.st === 'hot' ? '' : 'none');
  v.arrowPath.setAttribute('transform', m.dir < 0 ? `translate(0 ${2 * v.cy}) scale(1 -1)` : '');   // (backward: turned over, pointing up the right side)
  v.dir.textContent = m.st === 'hot' ? (m.dir < 0 ? 'REVERSE' : 'FORWARD') + ': Overheating' : m.dir < 0 ? 'REVERSE' : 'FORWARD';
  v.dir.setAttribute('fill', m.st === 'hot' ? '#ffb347' : '#9be03a');
  v.hum.setAttribute('display', m.st === 'hum' || m.st === 'stall' ? '' : 'none');
  v.hum.textContent = m.st === 'stall' ? 'Stalled: too little voltage' : 'Humming: a phase is missing';
}
// a single-phase motor: the current runs in along the lead at the end it comes in at, round the winding and out along
// the other lead (in the motor's own colour, as a solenoid fills), and drains the same way; it turns once it's through,
// shakes while it hasn't the voltage to start, and shows burned out
function paintMt1(p, v) {
  for (const q of v.src) { const c = showCol(q.n, simT) || 'transparent'; if (c !== q.c) q.ln.setAttribute('stroke', q.c = c); }
  const on = !!coilOn[p.id], t0 = p._chg, D = t0 == null ? (on ? 1e6 : 0) : Math.max(0, (simT - t0) * V), burnt = !!BLOWN[p.id];
  const a = p._inS === 'B' ? 1 : 0, b = 1 - a, La = v.ldLen[a], Lw = v.wLen, Lb = v.ldLen[b], T = La + Lw + Lb;
  const lit = on ? D : t0 == null ? 0 : T, dark = on ? 0 : t0 == null ? 0 : D, stall = !on && !!COND[p.id] && !burnt;
  const key = `${a}|${Math.min(lit, T + 1).toFixed(0)}|${Math.min(dark, T + 1).toFixed(0)}|${stall}|${burnt}`; if (key === v.k) return; v.k = key;
  // (lit from s to e along a stretch of length L, the stretch run forward or back)
  const span = (e_, L, s, e, back) => { s = Math.max(0, Math.min(L, s)); e = Math.max(0, Math.min(L, e)); if (back) [s, e] = [L - e, L - s];
    e_.setAttribute('stroke', e > s ? MT1_COL : 'transparent'); e_.setAttribute('stroke-dasharray', `0 ${s.toFixed(1)} ${(e - s).toFixed(1)} ${L + 2}`); };
  span(v.ld[a], La, dark, lit, false);
  span(v.w, Lw, dark - La, lit - La, a === 1);
  span(v.ld[b], Lb, dark - La - Lw, lit - La - Lw, true);
  v.lug[a].setAttribute('stroke', lit >= La && dark < La ? MT1_COL : GREY); v.lug[b].setAttribute('stroke', lit >= La + Lw && dark < La + Lw ? MT1_COL : GREY);
  const run = on && lit >= T && !burnt;
  spinFan(v, run ? 'fwd' : stall ? 'hum' : '');
  v.dir.setAttribute('display', run ? '' : 'none'); v.hum.setAttribute('display', stall ? '' : 'none');
  v.burn.setAttribute('display', burnt ? '' : 'none');
}
// a three-phase part clicked while running (see workPower): the pole nearest where it was clicked
function bindPower(g, p) {
  g.setAttribute('class', 'dev'); g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button');
  g.setAttribute('aria-label', captionOf(p) + (p.t === 'dsc' ? ': turn on or off' : p.t === 'fus' || p.t === 'fu1' ? ': blow a fuse, or put it back' : p.t === 'olh' ? ': trip it, or reset it' : ': reset its overload'));
  g.addEventListener('pointerdown', e => { if (e.button !== 0) return; e.preventDefault(); const q = pt(e); workPower(p, Math.max(0, Math.min(2, Math.round((q.y - p.y) / PWR_DY) + 1))); });
  g.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) { e.preventDefault(); workPower(p, 1); } });
}

// a motor's fan: turning about its hub (an SVG animation: smooth, and no painting needed while it turns), the other way
// backward, or shaking while it hums; still otherwise. (It turns even where the computer asks for less motion: whether,
// and which way, a motor runs is what it shows.)
function spinFan(v, how) {
  if (v.anim === how) return; v.anim = how;
  for (const a of v.rotor.querySelectorAll('animateTransform')) a.remove();
  if (!how) return;
  const a = el('animateTransform', how === 'hum' ? { attributeName: 'transform', type: 'translate', values: '0 0;1.1 -.7;-1.1 .7;0 0', dur: '.08s', repeatCount: 'indefinite' }
    : { attributeName: 'transform', type: 'rotate', from: how === 'rev' ? '360' : '0', to: how === 'rev' ? '0' : '360', dur: '.9s', repeatCount: 'indefinite' }, v.rotor);
  try { a.beginElement(); } catch (_) {}
}
