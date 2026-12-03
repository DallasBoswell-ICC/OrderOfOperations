/* ---------------- copy, cut and paste ----------------
   Ctrl+C copies the selected parts and wires, Ctrl+X cuts them, Ctrl+V pastes (or the Copy and Paste buttons).
   The copy goes in where the pointer is (or near the top of the view), moved down past anything already there so it
   never joins up with what is there by accident (wires that ran to L1 or L2 still do: a copied rung is a new rung),
   and it is left selected, ready to drag where it is wanted.
   Pasted buttons and coils get letters of their own, so the copy works on its own: a contact copied with its coil
   goes with the new coil, and a light built into a copied button goes with the new button. A contact or light
   copied without its coil or button stays with the original. */
let clip = null;
// where the pointer last was over the panel (null when it is off it): where a paste goes
let pastePt = null;
svg.addEventListener('pointermove', e => { pastePt = pt(e); });
svg.addEventListener('pointerleave', () => { pastePt = null; });
function copySel() {
  if (!sel || !selCount()) { say('Select something to copy first.'); return false; }
  const ps = parts.filter(p => sel.parts.has(p.id)), ws = wires.filter(w => sel.wires.has(w.id));
  clip = JSON.parse(JSON.stringify({ parts: ps, wires: ws }, (k, v) => k.startsWith('_') ? undefined : v));
  // (stage 2 step 4: the recorded paths lying wholly in the copied wiring go with it, with what their ends are
  // fastened to among the copied parts, so the copy is joined just as the original is, and no more)
  { const L = new Map(); for (const w of ws) { const h = w.y1 === w.y2, k = h ? 'h' + w.y1 : 'v' + w.x1; if (!L.has(k)) L.set(k, []); L.get(k).push(h ? [Math.min(w.x1, w.x2), Math.max(w.x1, w.x2)] : [Math.min(w.y1, w.y2), Math.max(w.y1, w.y2)]); }
    for (const [k, l] of L) { l.sort((a, b) => a[0] - b[0]); const o = []; for (const iv of l) { const z = o[o.length - 1]; if (z && iv[0] <= z[1]) z[1] = Math.max(z[1], iv[1]); else o.push([...iv]); } L.set(k, o); }
    const inside = (p1, p2) => { const h = p1[1] === p2[1], k = h ? 'h' + p1[1] : 'v' + p1[0], lo = h ? Math.min(p1[0], p2[0]) : Math.min(p1[1], p2[1]), hi = h ? Math.max(p1[0], p2[0]) : Math.max(p1[1], p2[1]); return (L.get(k) || []).some(([a, b]) => a <= lo && b >= hi); };
    const pi = new Map(ps.map((p, i) => [p.id, i])), end = e => !e ? null : e.pid != null ? (pi.has(e.pid) ? { p: pi.get(e.pid), i: e.i } : undefined) : e.bar ? { bar: e.bar } : { n: e.n };
    clip.paths = ensureModel().wires.filter(w => w.pts.every((q, j) => !j || inside(w.pts[j - 1], q))).map(w => ({ pts: w.pts.map(q => [...q]), a: end(w.a), b: end(w.b) })); }
  const n = ps.length + ws.length; say(`Copied ${n} item${n > 1 ? 's' : ''}. Press Ctrl+V (or Paste) to put a copy in.`);
  updateClipButtons(); return true;
}
function cutSel() { if (copySel()) { del(); say('Cut. Press Ctrl+V (or Paste) to put it back in.'); } }
function pasteClip() {
  if (!clip || !(clip.parts.length + clip.wires.length)) { say('Copy something first.'); return; }
  snapshot();
  // new letters: each button letter and coil letter in the copy gets an unused one (the same for every drawing of it)
  const used = new Set([...opLetters(), ...coilLetters()]), map = {};
  const fresh = pref => { const L = [...pref, ...LETTERS].find(c => !used.has(c)); used.add(L); return L; };
  for (const p of clip.parts) if (p.t === 'btn' && !map['b' + p.L]) map['b' + p.L] = fresh('ABCDEFGH');
  for (const p of clip.parts) if (p.t === 'sel' && !map['s' + p.L]) map['s' + p.L] = fresh('SJKMN');
  for (const p of clip.parts) if (p.t === 'coil' && !map['c' + p.L]) map['c' + p.L] = fresh('XYZW');
  // where you are looking: its top at the pointer (or a third of the way down the view, if the pointer is not over
  // the panel), lined up with where it came from; then moved down past anything already there, so it never joins
  // up with what is on the panel by accident
  const ys = [...clip.parts.map(p => p.y - BODYH(p.t) / 2), ...clip.wires.flatMap(w => [w.y1, w.y2])], top0 = Math.min(...ys);
  const xs = [...clip.parts.flatMap(p => [p.x - TERM(p), p.x + TERM(p)]), ...clip.wires.flatMap(w => [w.x1, w.x2])], x1 = Math.min(...xs), x2 = Math.max(...xs);
  const h = Math.max(...clip.parts.map(p => p.y + BODYH(p.t) / 2), ...clip.wires.flatMap(w => [w.y1, w.y2])) - top0;
  const aim = pastePt ? pastePt.y : cam.y + viewH() / 3;
  const busy = y0 => parts.some(p => p.x + TERM(p) >= x1 - 20 && p.x - TERM(p) <= x2 + 20 && p.y + BODYH(p.t) / 2 + 40 >= y0 && p.y - BODYH(p.t) / 2 - 40 <= y0 + h)
    || wires.some(w => Math.max(w.x1, w.x2) >= x1 - 20 && Math.min(w.x1, w.x2) <= x2 + 20 && Math.max(w.y1, w.y2) + 40 >= y0 && Math.min(w.y1, w.y2) - 40 <= y0 + h && !(w.x1 === w.x2 && onBar(w.x1)));
  let y0 = Math.max(60, snap(aim));
  for (let k = 0; k < 2000 && busy(y0); k++) y0 += G;
  const dy = snap(y0 - top0);
  const fx = x => x === 0 ? 0 : x >= W ? W : x;   // (wires to the bars stay on the bars)
  const np0 = [], jm = {}, xf = [];
  const np = clip.parts.map(p => {
    const q = { ...p, id: nextId++, y: p.y + dy }; if (p.ls) q.ls = [...p.ls];
    if (p.t === 'btn') q.L = map['b' + p.L];
    if (p.t === 'coil') q.L = map['c' + p.L];
    if (p.t === 'sel') { q.L = map['s' + p.L]; q.closedIn = [...(p.closedIn || [])]; if (p.names) q.names = [...p.names]; }
    if (p.t === 'con' && map['c' + p.L]) q.L = map['c' + p.L];
    if (p.t === 'lamp' && p.L && map['b' + p.L]) q.L = map['b' + p.L];
    if (p.t === 'jmp') { if (!jm[p.L]) jm[p.L] = nextNum(new Set([...parts.filter(isJmp).map(q => q.L), ...Object.values(jm)])); q.L = jm[p.L]; }   // (pasted continuations pair among themselves)
    // (numbered parts get the next number of their own; fuses, single or three-pole, count together, so a pasted fuse is never FU2 twice)
    if (p.t === 'fus' || p.t === 'fu1') { const k = p.t === 'fus' ? 3 : 1; q.L = nextFuse(k, fuseNums(null, xf.filter(([t]) => t === 'fuse').map(([, L]) => L))); for (let i = 0; i < k; i++) xf.push(['fuse', String(+q.L + i)]); }
    else if (['dsc', 'olh', 'mtr', 'mt1', 'lsw', 'tsw', 'psw', 'fsw', 'flt', 'tgl', 'sp2', 'xov', 'dps', 'dpd', 'tps', 'cbk', 'cbd', 'cbt'].includes(p.t)) { const grp = (t, z) => t === 'fu1' ? 'fus' : t === 'cbd' || t === 'cbt' ? 'cbk' : t === 'mt1' ? 'mtr' : t === 'lsw' && z && z.prox ? 'prx' : t, g = grp(p.t, p);   // (proximity switches numbered apart from limit switches)
      q.L = nextNum(new Set([...parts.filter(z => grp(z.t, z) === g).map(z => z.L), ...xf.filter(([t]) => t === g).map(([, L]) => L)])); xf.push([g, q.L]); }
    if (p.t === 'xfm') { q.L = nextNum(new Set([...parts.filter(z => z.t === 'xfm').map(z => z.L), ...xf.filter(([t]) => t === 'xfm').map(([, L]) => L)])); xf.push(['xfm', q.L]); }   // (a pasted transformer gets a number of its own)
    if (p.t === 'htr') { q.L = nextNum(new Set([...parts.filter(z => z.t === 'htr').map(z => z.L), ...xf.filter(([t]) => t === 'htr').map(([, L]) => L)])); xf.push(['htr', q.L]); }
    if (p.t === 'sol') { q.L = nextSol(new Set([...solNums(), ...np0])); np0.push(q.L); }   // (a pasted solenoid gets a number of its own)
    return q;
  });
  const nw = clip.wires.map(w => Wr(fx(w.x1), w.y1 + dy, fx(w.x2), w.y2 + dy));
  parts.push(...np); wires.push(...nw);
  if (clip.paths) { const nn = new Map(), end = e => e === undefined ? undefined : !e ? null : e.p != null ? { pid: np[e.p].id, i: e.i } : e.bar ? { bar: e.bar } : { n: nn.has(e.n) ? nn.get(e.n) : (nn.set(e.n, WM_ID++), nn.get(e.n)) };
    WM_DRAWN = clip.paths.map(w => ({ pts: w.pts.map(([x, y]) => [fx(x), y + dy]), a: end(w.a), b: end(w.b) })); }
  const ids = new Set(nw.map(w => w.id));
  normalize();
  sel = { parts: new Set(np.map(p => p.id)), wires: new Set(wires.filter(w => ids.has(w.id)).map(w => w.id)) };
  if (!selCount()) sel = null;
  const renamed = Object.keys(map).length;
  say(`Pasted` + (renamed ? ', with letters of its own' : '') + '. Drag it where you want it.');
  if (!cam.fit && (y0 < cam.y || y0 > cam.y + viewH() - 80)) cam.y = y0 - 80;   // (bring it into view, if it went below)
  draw();
}
function updateClipButtons() { const b = document.getElementById('paste'); if (b) b.disabled = !clip; const c = document.getElementById('copy'); if (c) c.disabled = !selCount(); const x = document.getElementById('cut'); if (x) x.disabled = !selCount(); }
document.getElementById('cut').addEventListener('click', cutSel);
document.getElementById('copy').addEventListener('click', copySel);
document.getElementById('paste').addEventListener('click', pasteClip);
document.addEventListener('keydown', e => {
  if (!editing || /SELECT|INPUT|TEXTAREA/.test(document.activeElement.tagName) || !(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (k === 'c') { e.preventDefault(); copySel(); }
  else if (k === 'x') { e.preventDefault(); cutSel(); }
  else if (k === 'v') { e.preventDefault(); pasteClip(); }
});
