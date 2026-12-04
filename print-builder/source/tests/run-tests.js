// Print Builder's checks: node tests/run-tests.js (after python3 build.py). Needs Playwright.
const { chromium } = require('playwright');
const PAGE = 'file://' + require('path').resolve(__dirname, process.argv.includes('--demo') ? '../dist/demo/Print_Builder.html' : '../dist/Print_Builder.html');   // (--demo: the demo build)
let passed = 0, failed = 0;
// The O³ tooltip style (Dallas, 3 Dec 2026; the review in the "O³ Tooltip Review" sheet): "Name:" alone on the first line, then the
// description on the next, starting with a capital and ending with a period (or a shortcut in brackets), in plain official wording.
const TIP_WORDS = /\b(you|your|pick|picked|picks|untick|till|for now|worked|let go)\b/i;
const tipProblem = t => !/^[^\n]+:\n[A-Z0-9({$VΩ]/.test(t) ? 'no "Name:" line with the description under it' : !/[.)]$/.test(t.trim()) ? 'does not end with a period' : TIP_WORDS.test(t) ? 'casual word: ' + t.match(TIP_WORDS)[0] : '';
(async () => {
  const b = await chromium.launch();
  async function check(name, fn) {
    const page = await b.newPage({ viewport: { width: 1600, height: 1000 } }), errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(PAGE); await page.evaluate(() => localStorage.clear()); await page.reload(); await page.waitForTimeout(300);
    let out = [];
    try { out = await fn(page) || []; } catch (e) { out = ['threw: ' + e.message]; }
    out.push(...errs.map(e => 'page error: ' + e));
    if (out.length) { failed++; console.log('FAIL ' + name + '\n  ' + out.join('\n  ')); } else { passed++; console.log('ok   ' + name); }
    await page.close();
  }
  const labels = p => p.evaluate(() => S.wires.map(w => A.label.get(A.wireRoot(S, w))).join(','));

  await check('Motor starter: power L/T numbers, X1, 1 and 2 off the transformer, the rest in reading order', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); });
    const got = await p.evaluate(() => { const by = {}; for (const w of S.wires) { const l = A.label.get(A.wireRoot(S, w)); const P = wirePts(S, w); (by[l] ||= []).push(P[0].join(',')); } return Object.keys(by).sort().join(' '); });
    const want = ['1', '2', '3', '4', '5', '6', '7', 'L1', 'L1A', 'L1B', 'L2', 'L2A', 'L2B', 'L3', 'L3A', 'L3B', 'T1', 'T1A', 'T2', 'T2A', 'T3', 'T3A', 'X1'].sort().join(' ');
    const out = got === want ? [] : ['numbers: ' + got];
    const rung1 = await p.evaluate(() => { const y = 1080; return S.wires.filter(w => wirePts(S, w).every(q => q[1] === y)).sort((a, b) => wirePts(S, a)[0][0] - wirePts(S, b)[0][0]).map(w => A.label.get(A.wireRoot(S, w))).filter((l, i, a) => l !== a[i - 1]).join(' '); });
    if (rung1 !== '1 3 4 5 2') out.push('rung 1 left to right: ' + rung1);
    const x = await p.evaluate(() => JSON.stringify(A.xref.get(S.parts.find(q => q.t === 'coil').id)));
    if (x !== '[{"n":2,"nc":false},{"n":3,"nc":false},{"n":4,"nc":true},{"n":"PWR","nc":false}]') out.push('cross-references: ' + x);
    return out;
  });

  await check('Primary fuses on the transformer, and a control rung moved about, change no control numbers', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); });
    const before = await p.evaluate(() => S.wires.filter(w => /^\d+$/.test(A.label.get(A.wireRoot(S, w)))).map(w => A.label.get(A.wireRoot(S, w))).sort().join(','));
    const r = await p.evaluate(() => {
      // fuses put into both primary leads (H1 and H2), then the stop button moved off its rung and back across another wire
      addPart(S, 'fuse', 860, 560, { rot: 90 }); addPart(S, 'fuse', 980, 560, { rot: 90 });
      const stop = S.parts.find(q => q.t === 'pb_nc'); moveItems(S, new Set([stop.id]), 0, 140); tidy(S); refresh();
      return [S.parts.filter(q => q.t === 'fuse').map(q => q.tag).join(','), S.wires.filter(w => /^\d+$/.test(A.label.get(A.wireRoot(S, w)))).map(w => A.label.get(A.wireRoot(S, w))).sort().join(','),
        S.wires.map(w => A.label.get(A.wireRoot(S, w))).filter(l => /^L[12]C$/.test(l)).length, ISSUES.filter(i => i.sev !== 'ok').map(i => i.title).join('; ')];
    });
    const out = [];
    if (r[0] !== 'FU4,FU5,FU6') out.push('the fuses’ tags (each its own): ' + r[0]);
    if (r[1] !== before) out.push('control numbers changed: ' + before + ' → ' + r[1]);
    if (r[2] < 2) out.push('the primary leads past their fuses are not L1C and L2C');
    if (r[3]) out.push('Check Print found: ' + r[3]);
    return out;
  });

  await check('Tags: fuses, overloads and coils each get the next number; contacts take their coil’s', async p => {
    const t = await p.evaluate(() => { loadDoc(template('blank')); const s = S;
      return ['fuse', 'fuse', 'fus3', 'ol', 'ol3', 'coil', 'con_no', 'coil', 'con_nc', 'pb_no', 'pb_nc', 'pl', 'pl'].map((t, i) => addPart(s, t, 400 + (i % 4) * 300, 400 + Math.floor(i / 4) * 200).tag).join(','); });
    return t === 'FU1,FU2,FU3,OL1,OL2,CR1,CR1,CR2,CR2,PB1,PB2,PL1,PL2' ? [] : ['tags: ' + t];
  });
  await check('Fuses: a block of three is FU1-FU3, then single fuses FU4, FU5, FU6; each fuse labelled on the sheet', async p => {
    const t = await p.evaluate(() => { loadDoc(template('blank')); const f = ['fus3', 'fuse', 'fuse', 'fuse'].map((t, i) => addPart(S, t, 400 + i * 300, 600).tag); refresh(); return [f.join(','), [...svg.querySelectorAll('text')].map(e => e.textContent).filter(x => /^FU\d$/.test(x)).sort().join(','), ISSUES.filter(i => /tagged/.test(i.title)).length]; });
    return t.join('|') === 'FU1,FU4,FU5,FU6|FU1,FU2,FU3,FU4,FU5,FU6|0' ? [] : ['tags | labels | duplicate errors: ' + t.join(' | ')];
  });

  await check('Dropping a symbol on a rung cuts it into the wire; taking it away heals the rung', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const L1 = S.parts[0], L2 = S.parts[1]; addWire(S, [[L1.x, 400], [L2.x, 400]]);
      const n0 = S.wires.length; const pb = addPart(S, 'pb_no', 600, 400); const n1 = S.wires.length; const c = addPart(S, 'coil', 1200, 400); const n2 = S.wires.length; refresh();
      const lab = S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join(',');
      removePart(S, pb.id); removePart(S, c.id); return [n0, n1, n2, S.wires.length, lab, S.nodes.length]; });
    return r.join('|') === '1|2|3|1|1,2,3|0' ? [] : ['wires after: rung, button, coil, both taken away; numbers; nodes = ' + r.join(' | ')];
  });

  await check('Moving a part never joins wires that were not joined (its wires bend to follow)', async p => {
    const r = await p.evaluate(() => { loadDoc(template('starter')); refresh(true);
      const count = () => new Set(S.wires.map(w => A.wireRoot(S, w))).size, n0 = count();
      const ids = S.parts.filter(q => ['pb_nc', 'pb_no', 'pl'].includes(q.t)).map(q => q.id);
      for (const [i, id] of ids.entries()) { moveItems(S, new Set([id]), (i % 2 ? -1 : 1) * 160, 120 * (i + 1)); tidy(S); }
      refresh(); const bad = S.wires.filter(w => { const P = wirePts(S, w); return P.some((q, k) => k < P.length - 1 && q[0] !== P[k + 1][0] && q[1] !== P[k + 1][1]) && !w.b.p?.startsWith?.('x'); }).length;
      return [n0, count(), ISSUES.filter(i => i.sev === 'e').map(i => i.title).join('; '), bad]; });
    const out = [];
    if (r[0] !== r[1]) out.push(`nets ${r[0]} → ${r[1]}`);
    if (r[2]) out.push('errors: ' + r[2]);
    if (r[3] > 3) out.push(r[3] + ' wires with slanting runs (only the motor leads should slant)');
    return out;
  });

  await check('Check Print: same tag twice, a contact with no coil, a rung with no load, a loose wire end, loads in series', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const L1 = S.parts[0], L2 = S.parts[1];
      addWire(S, [[L1.x, 400], [L2.x, 400]]); addPart(S, 'pb_no', 600, 400, { tag: 'PB1' }); addPart(S, 'spst', 900, 400, { tag: 'PB1' });
      addWire(S, [[L1.x, 600], [L2.x, 600]]); addPart(S, 'con_no', 600, 600, { tag: 'CR9' }); addPart(S, 'pl', 1000, 600); addPart(S, 'sol', 1400, 600);
      addWire(S, [[600, 800], [900, 800]]);
      refresh(); return ISSUES.filter(i => i.sev !== 'ok').map(i => i.title).join(' | '); });
    const out = [];
    for (const want of [/2 devices are tagged PB1/, /Contact CR9 has no coil/, /No load between 1 and 2/, /wire ends without reaching/, /PL1 and SOL1 are in series/]) if (!want.test(r)) out.push('missing ' + want + ' in: ' + r);
    return out;
  });

  await check('Drawing in the window: Rung tool, symbols dragged from the palette, a branch with the Wire tool', async p => {
    await p.click('#new-btn'); await p.click('[data-new="blank"]'); await p.waitForTimeout(100);
    const scr = (x, y) => p.evaluate(([x, y]) => { const m = svg.getScreenCTM(); return [m.a * x + m.e, m.d * y + m.f]; }, [x, y]);
    await p.click('[data-tool="rung"]'); const [rx, ry] = await scr(1000, 400); await p.mouse.move(rx, ry); await p.mouse.click(rx, ry);
    const drop = async (t, x, y) => { await p.evaluate(t => palShow(t), t); await p.locator(`.pt[data-t="${t}"]`).scrollIntoViewIfNeeded(); const tile = await p.locator(`.pt[data-t="${t}"]`).boundingBox(), [sx, sy] = await scr(x, y);
      await p.mouse.move(tile.x + 20, tile.y + 20); await p.mouse.down(); await p.mouse.move(sx, sy, { steps: 5 }); await p.mouse.up(); };
    await drop('pb_nc', 400, 400); await drop('pb_no', 700, 400); await drop('coil', 1400, 400);
    await p.click('[data-tool="wire"]');
    // (as in Circuit Builder: press and drag, one bend; the first way dragged goes first) down then across, then up
    for (const [[x0, y0], [x1, y1]] of [[[600, 400], [800, 520]], [[800, 520], [800, 400]]]) { const [a, b] = await scr(x0, y0), [c, d] = await scr(x1, y1);
      await p.mouse.move(a, b); await p.mouse.down(); await p.mouse.move(a, b + (d > b ? 12 : -12), { steps: 2 }); await p.mouse.move(c, d, { steps: 5 }); await p.mouse.up(); }
    await drop('con_no', 700, 520);
    const r = await p.evaluate(() => [S.parts.filter(q => q.t !== 'rail').map(q => q.tag).join(','), [...new Set(S.wires.map(w => A.label.get(A.wireRoot(S, w))))].sort().join(','), ISSUES.filter(i => i.sev !== 'ok').length]);
    return r.join('|') === 'PB1,PB2,CR1,CR1|1,2,3,4|0' ? [] : ['tags | numbers | issues: ' + r.join(' | ')];
  });

  await check('Motor: T1, T2, T3 come in level on the grid; selector uses the operator symbol; fused disconnect drawn at the size of a disconnect and a single fuse', async p => {
    const r = await p.evaluate(() => { loadDoc(template('starter')); refresh(true); const m = S.parts.find(q => q.t === 'motor');
      const ts = [0, 1, 2].map(i => termPos(m, i)), ws = [0, 1, 2].map(i => wiresAt(S, { p: m.id, i }).length);
      const level = [0, 1, 2].every(i => { const w = wiresAt(S, { p: m.id, i })[0]; const P = wirePts(S, w); return P.every(q => q[1] === ts[i][1]); });
      const tl = [...new Set(S.wires.filter(w => [w.a, w.b].some(e => e.p === m.id)).map(w => A.label.get(A.wireRoot(S, w))))].sort().join(',');
      return [ts.every(t => t[0] % 20 === 0 && t[1] % 20 === 0), ws.join(''), level, tl, LIB.sel.sym, termsOf('fdsc3').map(q => q[0]).join('/') === '-80/80/-80/80/-80/80' && /width="52" height="20"/.test(PSYM['3PH Fusible Disconnect'].b) && /r="10"/.test(PSYM['3PH Fusible Disconnect'].b)]; });
    return r.join('|') === 'true|111|true|T1A,T2A,T3A|Selector Switch Operator|true' ? [] : ['grid | wired | level | numbers | selector | fusible: ' + r.join(' | ')];
  });

  await check('Select: drag from a terminal draws a wire; dragging on the sheet highlights no text', async p => {
    await p.click('#new-btn'); await p.click('[data-new="blank"]'); await p.waitForTimeout(100);
    const scr = (x, y) => p.evaluate(([x, y]) => { const m = svg.getScreenCTM(); return [m.a * x + m.e, m.d * y + m.f]; }, [x, y]);
    await p.evaluate(() => { const L1 = S.parts[0]; addWire(S, [[L1.x, 400], [600, 400]]); addPart(S, 'pb_no', 640, 400); refresh(); });
    const [ax, ay] = await scr(680, 400), [bx, by] = await scr(900, 560);
    await p.mouse.move(ax, ay); await p.mouse.down(); await p.mouse.move(bx, by, { steps: 6 }); await p.mouse.up();
    const r = await p.evaluate(() => { const pb = S.parts.find(q => q.t === 'pb_no'); const w = wiresAt(S, { p: pb.id, i: 1 })[0]; return [tool, !!w, w ? wirePts(S, w).map(q => q.join(',')).join(' ') : '', String(getSelection()).length]; });
    return r.join('|') === 'select|true|680,400 900,400 900,560|0' ? [] : ['tool | wire | points | highlighted: ' + r.join(' | ')];
  });

  await check('Copy and paste: a coil and its contact get a new letter together; a contact copied alone keeps its coil', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const L1 = S.parts[0], L2 = S.parts[1];
      addWire(S, [[L1.x, 400], [L2.x, 400]]); const c = addPart(S, 'con_no', 500, 400, { tag: 'CR1' }); const k = addPart(S, 'coil', 1000, 400); refresh();
      sel = new Set([c.id, k.id]); copySel(); pasteClip([400, 700]);
      const tags = S.parts.filter(q => q.t !== 'rail').map(q => q.tag).join(',');
      sel = new Set([c.id]); copySel(); pasteClip([400, 900]);
      return [tags, S.parts.filter(q => q.t !== 'rail').map(q => q.tag).join(','), S.wires.length]; });
    return r.join('|') === 'CR1,CR1,CR2,CR2|CR1,CR1,CR2,CR2,CR1|4' ? [] : ['tags after each paste | wires: ' + r.join(' | ')];
  });

  await check('Wire numbers: clear of symbols and tags, once a straight run; one can be moved or hidden', async p => {
    const r = await p.evaluate(() => { loadDoc(template('starter')); refresh(true);
      const boxes = S.parts.filter(q => q.t !== 'rail').map(partBox), over = LABS.filter(L => boxes.some(b => L.x0 < b.x1 && L.x1 > b.x0 && L.y0 < b.y1 && L.y1 > b.y0)).map(L => L.l);
      const w = S.wires.find(w => A.label.get(A.wireRoot(S, w)) === '6'); const L = LABS.find(L => L.id === w.id || runWires(w).some(o => o.id === L.id));
      w.lab = [L.x + 40, L.y - 40]; drawInk(); const moved = LABS.some(L => L.l === '6' && L.x === w.lab[0]);
      for (const o of runWires(w)) o.hideNum = true; drawInk(); const hidden = !LABS.some(L => L.l === '6');
      return [over.join(','), moved, hidden]; });
    return r.join('|') === '|true|true' ? [] : ['over symbols | moved | hidden: ' + r.join(' | ')];
  });

  await check('Rung numbers: left of everything on the rung, even one fed by a wire instead of the L1 rail', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); S.parts = S.parts.filter(q => q.t !== 'rail');
      addWire(S, [[300, 300], [300, 600], [700, 600]]); addPart(S, 'estop', 740, 600); addWire(S, [[780, 600], [1200, 600]]); addPart(S, 'coil', 1240, 600); addWire(S, [[1280, 600], [1600, 600]]); refresh(true);
      const t = [...svg.querySelectorAll('g.ink text')].find(e => +e.getAttribute('y') === 609 && e.getAttribute('text-anchor') === 'end' && e.textContent === '1');
      return t ? +t.getAttribute('x') : null; });
    return r != null && r <= 260 ? [] : ['rung number x (should be left of the wire at 300): ' + r];
  });

  await check('App: the manifest and its icons are next to the page, under their new names', async p => {
    const fs = require('fs'), path = require('path'), dist = path.join(__dirname, '..', 'dist');
    const m = JSON.parse(fs.readFileSync(path.join(dist, 'print-builder.webmanifest'), 'utf8'));
    const missing = m.icons.map(i => i.src.split('?')[0]).filter(f => !fs.existsSync(path.join(dist, f)));
    const linked = await p.evaluate(() => document.querySelector('link[rel=manifest]').getAttribute('href'));
    return !missing.length && m.icons.every(i => i.src.includes('pb-')) && linked.startsWith('print-builder.webmanifest') ? [] : ['missing: ' + missing + ', linked: ' + linked];
  });

  await check('Fused disconnect: its fuses take FU numbers with the others, each labelled; relay coils as wide as contacts', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const d = addPart(S, 'fdsc3', 500, 400), f = addPart(S, 'fus3', 900, 400), one = addPart(S, 'fuse', 1200, 400); refresh();
      const lbl = [...svg.querySelectorAll('g.ink text')].map(e => e.textContent).filter(t => /^FU\d$/.test(t)).sort().join(',');
      return [d.tag + ':' + tagsOf(d).slice(1).join('/'), f.tag, one.tag, lbl, termsOf('coil').map(t => t[0]).join('/'), termsOf('con_no').map(t => t[0]).join('/')]; });
    return r.join('|') === 'DS1:FU1/FU2/FU3|FU4|FU7|FU1,FU2,FU3,FU4,FU5,FU6,FU7|-40/40|-40/40' ? [] : ['got: ' + r.join(' | ')];
  });

  await check('Cross-references: right of everything on the coil’s rung, even with no L2 rail', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); S.parts = S.parts.filter(q => q.t !== 'rail');
      addWire(S, [[200, 600], [1600, 600], [1600, 300]]); const c = addPart(S, 'coil', 800, 600, { pre: 'M' }); addPart(S, 'olc', 1100, 600, { tag: 'OL1' });
      addWire(S, [[200, 900], [1000, 900]]); addPart(S, 'con_no', 500, 900, { tag: c.tag }); refresh(true);
      const t = [...svg.querySelectorAll('g.ink text')].find(e => +e.getAttribute('y') === 609 && /^\d/.test(e.textContent) && e.getAttribute('text-anchor') !== 'end' && e.getAttribute('text-anchor') !== 'middle');
      return t ? +t.getAttribute('x') : null; });
    return r != null && r >= 1620 ? [] : ['cross-reference x (should be right of the wire at 1600): ' + r];
  });

  await check('Cross-references (Dallas, 17 Nov 2026): a coil with many contacts wraps its numbers onto more lines, all inside the border', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const L2 = S.parts.find(q => q.t === 'rail' && q.label === 'L2').x;
      addWire(S, [[200, 400], [L2, 400]]); const c = addPart(S, 'coil', L2 - 200, 400, { pre: 'CR' });
      for (let i = 0; i < 18; i++) { const y = 520 + i * 100; addWire(S, [[200, y], [L2, y]]); addPart(S, 'con_no', 500, y, { tag: c.tag }); }
      refresh(true); const mine = XREFS.filter(x => x.tag === c.tag);
      return { n: mine.length, right: Math.max(...mine.map(x => x.x1)), lines: new Set(mine.map(x => x.y0)).size, W: drawW(S) }; });
    const out = [];
    if (r.n < 3) out.push('only ' + r.n + ' numbers');
    if (r.right > r.W - 4) out.push('numbers reach ' + r.right + ', the border is at ' + r.W);
    if (r.lines < 2) out.push('the numbers were not wrapped (' + r.lines + ' line)');
    return out;
  });

  await check('Moving parts: wires step next to the part, never running along another wire', async p => {
    const r = await p.evaluate(() => { const out = [];
      for (const [t, dx, dy] of [['mst3', 0, 200], ['mst3', 0, -100], ['xfmr', 200, 0], ['fus3', 0, 60], ['coil', 0, -120], ['ol3', 0, 160]]) {
        loadDoc(template('starter')); const q = S.parts.find(x => x.t === t), orig = clone(S);
        for (let k = 1; k <= 5; k++) { doc.sheets[0] = S = clone(orig); moveItems(S, new Set([q.id]), snap(dx * k / 5), snap(dy * k / 5)); } tidy(S); A = analyse();
        const segs = S.wires.flatMap(w => { const P = wirePts(S, w), n = A.label.get(A.wireRoot(S, w)); return P.slice(1).map((b, i) => ({ n, a: P[i], b })); });
        let bad = 0;
        for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) { const u = segs[i], v = segs[j]; if (u.n === v.n) continue;
          const h = (g) => g.a[1] === g.b[1];
          if (h(u) && h(v) && u.a[1] === v.a[1] && Math.min(Math.max(u.a[0], u.b[0]), Math.max(v.a[0], v.b[0])) > Math.max(Math.min(u.a[0], u.b[0]), Math.min(v.a[0], v.b[0]))) bad++;
          if (!h(u) && !h(v) && u.a[0] === v.a[0] && Math.min(Math.max(u.a[1], u.b[1]), Math.max(v.a[1], v.b[1])) > Math.max(Math.min(u.a[1], u.b[1]), Math.min(v.a[1], v.b[1]))) bad++; }
        if (bad) out.push(`${t} ${dx},${dy}: ${bad} overlaps`); }
      return out; });
    return r;
  });

  await check('Clicking a part in the palette puts it in view in a clear spot; names and labels drag; the interface size changes', async p => {
    await p.click('#new-btn'); await p.click('[data-new="starter"]'); await p.waitForTimeout(100);
    await p.evaluate(() => palShow('pl')); await p.locator('.pt[data-t="pl"]').scrollIntoViewIfNeeded(); await p.click('.pt[data-t="pl"]'); await p.waitForTimeout(80);
    const a = await p.evaluate(() => { const q = S.parts.find(x => x.t === 'pl' && x.tag === 'PL3'); if (!q) return 'none';
      const b = partBox(q), hit = S.parts.filter(o => o !== q && o.t !== 'rail').some(o => { const c = partBox(o); return b.x0 < c.x1 && b.x1 > c.x0 && b.y0 < c.y1 && b.y1 > c.y0; });
      const onWire = [0, 1].some(i => wiresAt(S, { p: q.id, i }).length); return [hit, onWire, sel.has(q.id), tool].join(','); });
    // drag PB1's name up and to the right
    const scr = (x, y) => p.evaluate(([x, y]) => { const m = svg.getScreenCTM(); return [m.a * x + m.e, m.d * y + m.f]; }, [x, y]);
    const L = await p.evaluate(() => { const q = S.parts.find(x => x.tag === 'PB1'); const L = PLABS.find(L => L.id === q.id && L.which === 'tag'); return [(L.x0 + L.x1) / 2, (L.y0 + L.y1) / 2]; });
    const [x0, y0] = await scr(...L), [x1, y1] = await scr(L[0] + 60, L[1] - 40);
    await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x1, y1, { steps: 5 }); await p.mouse.up();
    const lt = await p.evaluate(() => JSON.stringify(S.parts.find(x => x.tag === 'PB1').lt));
    await p.selectOption('#ui-size', '1.5'); const z = await p.evaluate(() => [uiZoom(), localStorage.getItem(UIKEY)].join(','));
    await p.selectOption('#ui-size', '1.15');
    return [a, lt, z].join('|') === 'false,false,true,select|[60,-40]|1.5,1.5' ? [] : ['overlap,onWire,picked,tool | label offset | size: ' + [a, lt, z].join(' | ')];
  });

  await check('Fused disconnect and 3-phase fuses: the name and each fuse number drag on their own', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const d = addPart(S, 'fdsc3', 600, 500); refresh();
      const L = w => PLABS.find(L => L.id === d.id && L.which === w), before = ['tag', 'fu0', 'fu1', 'fu2'].map(w => L(w).x0);
      setLabOff(d, 'fu1', [40, 0]); drawInk(); const after = ['tag', 'fu0', 'fu1', 'fu2'].map(w => L(w).x0);
      return after.map((x, i) => x - before[i]).join(','); });
    return r === '0,0,40,0' ? [] : ['moved by (DS1, FU1, FU2, FU3): ' + r];
  });

  await check('Continuation arrows: A on sheet 1 and A on sheet 2 are one wire, each says where the other is (sheet, rung and wire: P1-R#-W#)', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const L1 = S.parts.find(q => q.label === 'L1');
      addWire(S, [[L1.x, 400], [500, 400]]); addPart(S, 'pb_no', 540, 400); addWire(S, [[580, 400], [900, 400]]); const o = addPart(S, 'cnt_out', 940, 400);
      const s2 = newSheet(); doc.sheets.push(s2); doc.cur = 1; S = s2; const L2 = S.parts.find(q => q.label === 'L2');
      const i = addPart(S, 'cnt_in', 400, 600); addWire(S, [[440, 600], [800, 600]]); addPart(S, 'coil', 840, 600); addWire(S, [[880, 600], [L2.x, 600]]); refresh(true);
      const A2 = analyse(), n1 = A2.label.get(A2.rootT(o, doc.sheets[0], 0)), n2 = A2.label.get(A2.rootT(i, doc.sheets[1], 0));
      const notes = [...svg.querySelectorAll('g.ink text')].map(e => e.textContent).filter(t => /SHEET|^P\d+-R/.test(t)).join(',');
      return [o.tag, i.tag, n1 === n2, notes === `P1-R${A2.rung.get(o.id)}-W${n1}` ? 'ok' : notes, checkPrint(A2).filter(x => /Continuation/.test(x.title)).length]; });
    return r.join('|') === 'A|A|true|ok|0' ? [] : ['out | in | same number | note on sheet 2 (want P1-R#-W#, Dallas 19 Nov 2026) | warnings: ' + r.join(' | ')];
  });

  await check('Save: writes back into the same file after the first save; Save As asks again', async p => {
    const r = await p.evaluate(async () => { let picks = 0; const writes = [];
      const handle = name => ({ name, createWritable: async () => ({ write: async t => writes.push(name), close: async () => {} }) });
      window.showSaveFilePicker = async () => handle('Print ' + (++picks) + '.o3print.json'); window.showOpenFilePicker = async () => [];
      forgetFile(); await saveToFile(false); await saveToFile(false); const lab1 = $('file-label').textContent;
      S.texts.push({ id: uid('t'), x: 300, y: 300, text: 'x' }); refresh(); const dirty = $('file-label').textContent;
      await saveToFile(false); await saveToFile(true);
      return [picks, writes.join(','), lab1, dirty]; });
    return r.join('|') === '2|Print 1.o3print.json,Print 1.o3print.json,Print 1.o3print.json,Print 2.o3print.json|Print 1.o3print.json|● Print 1.o3print.json' ? [] : ['picks | writes | label | after a change: ' + r.join(' | ')];
  });

  await check('From Circuit Builder: a lighted pushbutton, a pushbutton with two blocks, an on-delay timer’s contacts, a selector’s positions; pilot light as big as a relay', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); const L1 = S.parts.find(q => q.label === 'L1'), L2 = S.parts.find(q => q.label === 'L2');
      addWire(S, [[L1.x, 400], [L2.x, 400]]); const b1 = addPart(S, 'pb_no', 500, 400, { tag: 'PB1' }); Object.assign(addPart(S, 'coil', 1100, 400, { pre: 'TR', tag: 'TR1' }), { delay: 5 });
      addWire(S, [[L1.x, 600], [L2.x, 600]]); addPart(S, 'pb_no', 500, 600, { tag: 'PB1' }); addPart(S, 'tc_no', 700, 600, { tag: 'TR1' }); const pl = Object.assign(addPart(S, 'pl', 1100, 600), { inPB: 'PB1' });
      addWire(S, [[L1.x, 800], [L2.x, 800]]); Object.assign(addPart(S, 'sel', 500, 800, { tag: 'SS1' }), { pos: 'HAND/OFF/AUTO', closedIn: [0] }); addPart(S, 'pl', 1100, 800); refresh(true);
      const txt = [...svg.querySelectorAll('g.ink text')].map(e => e.textContent);
      const dup = ISSUES.some(i => /tagged PB1/.test(i.title)), con = S.parts.find(q => q.t === 'tc_no');
      return [dup, symOf(con), txt.includes('ON-DELAY 5 s'), txt.includes('IN PB1'), txt.includes('LIGHTED (' + pl.tag + ')'), txt.includes('CLOSED: HAND'), svg.querySelectorAll('g.ink polyline[stroke-dasharray="12 10"]').length >= 2, termsOf('pl').map(t => t[0]).join('/')]; });
    return r.join('|') === 'false|NO ND Switch|true|true|true|true|true|-40/40' ? [] : ['dup error | contact symbol | timer note | light note | button note | selector note | block link and light link | pilot light: ' + r.join(' | ')];
  });

  await check('Every Circuit Builder part is in the palette: timers, timed contacts, maintained buttons, low-temp switches, control source and return', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); S.parts = S.parts.filter(q => q.t !== 'rail');
      const want = ['pb_no', 'pb_nc', 'pbm_no', 'pbm_nc', 'estop', 'sel', 'ls_no', 'ls_nc', 'ls_hc', 'ls_ho', 'ts_no', 'ts_nc', 'ts_nol', 'ts_ncl', 'ps_no', 'ps_nc', 'coil', 'tmr_on', 'tmr_off', 'pl', 'sol', 'htr', 'motor',
        'con_no', 'con_nc', 'tc_no', 'tc_nc', 'mst3', 'olc', 'dsc3', 'fus3', 'fuse', 'ol3', 'sup', 'src_l1', 'src_l2', 'xfmr', 'cnt_out', 'cnt_in',
        'cb', 'cb2', 'cb3', 'spdt', 'dpst', 'dpdt', 'xover'];
      const missing = want.filter(t => !document.querySelector(`.pt[data-t="${t}"]`));
      // an off-delay timer and its timed contacts; a control source and return feeding a rung
      const tm = addPart(S, 'tmr_off', 1000, 400), c = addPart(S, 'tc_nc', 600, 600), s1 = addPart(S, 'src_l1', 300, 800), s2 = addPart(S, 'src_l2', 300, 900);
      addWire(S, [[300, 800], [500, 800]]); addPart(S, 'pb_no', 540, 800); addWire(S, [[580, 800], [800, 800]]); addPart(S, 'pl', 840, 800); addWire(S, [[880, 800], [1100, 800], [1100, 900], [300, 900]]);
      const pm = addPart(S, 'pbm_no', 540, 1100), tl = addPart(S, 'ts_nol', 900, 1100); refresh(true); const A2 = analyse();
      const lbl = A2.label.get(A2.rootT(S.parts.find(q => q.t === 'pb_no'), S, 0));
      return [missing.join(',') || 'none', tm.t + ':' + tm.tag + ':' + !!tm.tof, c.tag, symOf(c), lbl, noteOf(pm), noteOf(tl)]; });
    return r.join('|') === 'none|coil:TR1:true|TR1|NC FD Switch|1|MAINTAINED|LOW TEMP' ? [] : ['missing | timer | timed contact letter | its symbol | wire from source | maintained note | low temp note: ' + r.join(' | ')];
  });

  await check('Parts list: dragging its edge resizes it; Hide and » hide and show it; remembered', async p => {
    await p.evaluate(() => setPalette(224, false));
    const g = await p.locator('#pal-grip').boundingBox(), w0 = (await p.locator('#palette').boundingBox()).width;
    await p.mouse.move(g.x + 3, g.y + 200); await p.mouse.down(); await p.mouse.move(g.x + 120, g.y + 200, { steps: 4 }); await p.mouse.up();
    const w1 = (await p.locator('#palette').boundingBox()).width;
    await p.click('#pal-hide'); const hid = await p.evaluate(() => [getComputedStyle($('palette')).display, !$('pal-show').hidden, JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k => /:palette$/.test(k)))).hidden, $('desk').getBoundingClientRect().width > 600].join(','));
    await p.click('#pal-show'); const back = await p.evaluate(() => getComputedStyle($('palette')).display);
    const sb = await p.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    await p.evaluate(() => setPalette(224, false));
    return w1 > w0 + 100 && hid === 'none,true,true,true' && back !== 'none' && sb === 'dark' ? [] : ['widths ' + w0 + ' → ' + w1 + ' | hidden: ' + hid + ' | shown: ' + back + ' | color scheme: ' + sb];
  });

  await check('Title block: boxes added, changed and taken away show on the sheet; saved and opened again', async p => {
    await p.click('#tb-btn'); await p.click('#tb-add'); await p.keyboard.type('Instructor');
    await p.locator('.tbrow[data-i]').last().locator('[data-k=value]').fill('D. Boswell');
    await p.locator('.tbrow[data-i]').first().locator('[data-rm]').click(); await p.click('#tb-done');
    const r = await p.evaluate(() => [document.querySelector('#pagehost .pr-tb').textContent.includes('D. Boswell'), document.querySelector('#pagehost .pr-tb').textContent.includes('Drawing Title'),
      (() => { const j = JSON.stringify(doc); loadDoc(JSON.parse(j)); refresh(true); return document.querySelector('#pagehost .pr-tb').textContent.includes('Instructor'); })()]);
    return r.join() === 'true,false,true' ? [] : ['added shows, removed gone, survives saving: ' + r];
  });

  await check('Printing: every sheet a letter page, the right way round', async p => {
    await p.click('#addsheet-btn'); await p.click('#orient-btn'); await p.click('#orient-menu [data-land="1"]');
    await p.evaluate(() => { window.print = () => {}; printAll(); });
    const r = await p.evaluate(() => [...document.querySelectorAll('#print-host .pr-page')].map(e => e.classList.contains('land') ? 'L' : 'P').join(''));
    const rails = await p.evaluate(() => S.parts.filter(q => q.t === 'rail').every(r => r.y1 <= VB[1]));
    return r === 'PL' && rails ? [] : ['pages: ' + r + ', rails on the paper: ' + rails];
  });

  /* ---------- from Circuit Builder, second round ---------- */
  // where a point on the sheet is on the screen
  const scr = (p, x, y) => p.evaluate(([x, y]) => { const m = svg.getScreenCTM(); return [m.a * x + m.e, m.d * y + m.f]; }, [x, y]);

  await check('Print Preview: every sheet, Drawn By typed there kept for a new print, Esc closes; Ctrl+P opens it', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); });
    await p.click('#addsheet-btn'); await p.click('#orient-btn'); await p.click('#orient-menu [data-land="1"]');
    const x0 = await p.evaluate(() => (doc.cur = 0, S = doc.sheets[0], refresh(true), XREFS.length));
    await p.click('#print-btn');
    const r = await p.evaluate(() => [!$('pv').hidden, document.querySelectorAll('#pv-pages .pr-page').length, $('pv-n').textContent, XREFS.length]);
    await p.fill('#pv-drawn', 'Dallas Boswell'); await p.waitForTimeout(350);
    const dr = await p.evaluate(() => [doc.tb.fields.find(f => f.label === 'Drawn By').value, [...document.querySelectorAll('#pv-pages .pr-page')].every(e => e.textContent.includes('Dallas Boswell'))]);
    await p.keyboard.press('Escape');
    const shut = await p.evaluate(() => $('pv').hidden);
    await p.click('#new-btn'); await p.click('[data-new="blank"]');
    const nb = await p.evaluate(() => doc.tb.fields.find(f => f.label === 'Drawn By').value);
    await p.keyboard.press('Control+p');
    const kp = await p.evaluate(() => !$('pv').hidden); await p.keyboard.press('Escape');
    const out = [];
    if (r.join('|') !== `true|2|2 Letter sheets, 1 landscape|${x0}`) out.push('preview open | pages | count | cross-refs kept: ' + r.join(' | '));
    if (dr.join('|') !== 'Dallas Boswell|true') out.push('Drawn By: ' + dr.join(' | '));
    if (!shut) out.push('Esc did not close it'); if (nb !== 'Dallas Boswell') out.push('a new print’s Drawn By: ' + nb); if (!kp) out.push('Ctrl+P did not open it');
    return out;
  });

  await check('Power wire numbers explained in the notes where there is power wiring; the Title Block can turn it off', async p => {
    const r = await p.evaluate(() => { const has = () => [...document.querySelectorAll('#pagehost .pr-page')].some(e => /Power wires: L1, L2, L3/.test(e.textContent));
      loadDoc(template('starter')); refresh(true); const a = has(); loadDoc(template('blank')); refresh(true); const b = has();
      loadDoc(template('starter')); refresh(true); $('tb-btn').click(); const c = $('tb-powernote').checked; $('tb-powernote').click(); const d = has(); $('tb-dlg').close(); return [a, b, c, d, doc.tb.powerNote]; });
    return r.join('|') === 'true|false|true|false|false' ? [] : ['starter | blank | ticked | after unticking | stored: ' + r.join(' | ')];
  });

  await check('Ctrl+click adds a part to what is picked, or takes it out', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); fitZoom(); });
    const [a, b] = await p.evaluate(() => S.parts.filter(q => q.t === 'pl').map(q => [q.x, q.y]));
    const pa = await scr(p, a[0], a[1]), pb = await scr(p, b[0], b[1]);
    await p.mouse.click(...pa); await p.keyboard.down('Control'); await p.mouse.click(...pb); const two = await p.evaluate(() => sel.size);
    await p.mouse.click(...pa); await p.keyboard.up('Control'); const one = await p.evaluate(() => [...sel].map(id => partOf(S, id).tag).join());
    return two === 2 && /PL2/.test(one) && one.split(',').length === 1 ? [] : ['picked after ctrl+click: ' + two + ', after ctrl+click again: ' + one];
  });

  await check('Several parts of one kind picked: one Part tab changes them all; unlike parts get the plain one', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank'));
      const cs = [addPart(S, 'con_no', 400, 400, { tag: 'CR1' }), addPart(S, 'con_nc', 700, 400, { tag: 'CR2' }), addPart(S, 'con_no', 1000, 400, { tag: 'CR1' })]; addPart(S, 'coil', 1300, 600, { tag: 'CR1' }); addPart(S, 'coil', 1300, 800, { tag: 'CR2' });
      sel = new Set(cs.map(c => c.id)); refresh(); const h = $('props').querySelector('h4').textContent;
      $('props').querySelector('[data-mno="0"]').click(); const nc = S.parts.filter(q => q.t === 'con_nc').length;
      const of = $('m-of'); of.value = 'CR2'; of.dispatchEvent(new Event('change')); const tags = cs.map(c => partOf(S, c.id).tag).join();
      undo(); undo(); refresh(true); const back = cs.map(c => partOf(S, c.id).t + ':' + partOf(S, c.id).tag).join();
      sel = new Set([cs[0].id, S.parts.find(q => q.t === 'coil').id]); refresh(); const mixed = $('props').querySelector('h4').textContent;
      return [h, nc, tags, back, mixed]; });
    return r.join('|') === '3 Contacts|3|CR2,CR2,CR2|con_no:CR1,con_nc:CR2,con_no:CR1|2 things picked' ? [] : ['heading | NC | tags | undone | mixed: ' + r.join(' | ')];
  });

  await check('A coil renamed takes its contacts with it (unless another coil still has that name); a button its lights', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank'));
      const k = addPart(S, 'coil', 1300, 400, { tag: 'CR1' }), c1 = addPart(S, 'con_no', 400, 600, { tag: 'CR1' }), c2 = addPart(S, 'con_nc', 400, 800, { tag: 'CR1' });
      const b = addPart(S, 'pb_no', 400, 1000, { tag: 'PB1' }), l = Object.assign(addPart(S, 'pl', 1300, 1000), { inPB: 'PB1' });
      const ren = (p, t) => { sel = new Set([p.id]); refresh(); const i = $('p-tag'); i.focus(); i.value = t; i.dispatchEvent(new Event('input')); i.dispatchEvent(new Event('change')); };
      ren(k, 'CR7'); const a = [c1.tag, c2.tag, $('hint').textContent];
      undo(); refresh(true); const u = partOf(S, c1.id).tag;
      addPart(S, 'coil', 1300, 1200, { tag: 'CR1' }); const k2 = S.parts.find(q => q.id === k.id); ren(k2, 'CR8'); const stay = partOf(S, c1.id).tag;
      ren(partOf(S, b.id), 'PB4'); const lt = partOf(S, l.id).inPB;
      return [...a, u, stay, lt]; });
    return r.join('|') === 'CR7|CR7|Its 2 contacts now belong to CR7.|CR1|CR1|PB4' ? [] : ['contacts | message | undone | with another CR1 | light: ' + r.join(' | ')];
  });

  await check('Tooltips float under the button after a moment; the ribbon folds and remembers; full screen hides the title bar', async p => {
    await p.hover('#undo-btn'); await p.waitForTimeout(500);
    const tip = await p.evaluate(() => [!$('ftip').hidden, $('ftip').textContent, !document.querySelector('#undo-btn').hasAttribute('title')]);
    await p.click('#fold-btn'); const f1 = await p.evaluate(() => getComputedStyle($('ribbon')).display);
    await p.reload(); await p.waitForTimeout(300); const f2 = await p.evaluate(() => [getComputedStyle($('ribbon')).display, document.querySelector('.ribwrap').classList.contains('folded')]);
    await p.click('#rt-home'); const peek = await p.evaluate(() => getComputedStyle($('ribbon')).display);
    await p.mouse.click(900, 600); const back = await p.evaluate(() => getComputedStyle($('ribbon')).display);
    await p.click('#fold-btn'); await p.click('#fs-btn'); const fs = await p.evaluate(() => [getComputedStyle(document.querySelector('.top')).display, document.querySelector('.ribwrap').classList.contains('folded')]);
    await p.click('#fs-btn'); const nfs = await p.evaluate(() => [getComputedStyle(document.querySelector('.top')).display, document.querySelector('.ribwrap').classList.contains('folded')]);
    const r = [...tip, f1, ...f2, peek, back, ...fs, ...nfs].join('|');
    return r === 'true|Undo:\nReverse the last change. (Ctrl+Z)|true|none|none|true|flex|none|none|true|flex|false' ? [] : ['tip shown | text | title gone | folded | after reload | peek | click away | full screen | after: ' + r];
  });

  await check('A print file dropped on the window opens; anything else is turned away', async p => {
    const r = await p.evaluate(async () => { loadDoc(template('starter')); const json = JSON.stringify(doc); loadDoc(template('blank')); refresh(true);
      const drop = f => { const dt = new DataTransfer(); dt.items.add(f); window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); };
      drop(new File(['hello'], 'notes.txt')); await new Promise(r => setTimeout(r, 100)); const a = S.parts.length;
      drop(new File([json], 'Motor.o3print.json', { type: 'application/json' })); await new Promise(r => setTimeout(r, 300));
      return [a, S.parts.length > 10, $('hint').textContent]; });
    return r[0] === 2 && r[1] && /Opened Motor/.test(r[2]) ? [] : ['parts after a .txt | opened | hint: ' + r.join(' | ')];
  });

  await check('A cross-reference clicked goes to that rung (and flashes it); PWR goes to the starter; zoom goes down to 5%', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); fitZoom(); });
    const x = await p.evaluate(() => XREFS.find(r => r.n === 3)), pt = await scr(p, (x.x0 + x.x1) / 2, (x.y0 + x.y1) / 2);
    await p.mouse.click(...pt); const a = await p.evaluate(() => [FLASH && FLASH.y === A.rows[0].find(r => r.n === 3).y, $('hint').textContent, !!document.querySelector('#ed-over .flash')]);
    const pw = await p.evaluate(() => XREFS.find(r => r.n === 'PWR')), pp = await scr(p, (pw.x0 + pw.x1) / 2, (pw.y0 + pw.y1) / 2);
    await p.mouse.click(...pp); const b = await p.evaluate(() => [...sel].map(id => partOf(S, id).t).join());
    const z = await p.evaluate(() => { for (let i = 0; i < 40; i++) zoomBy(.8); return [zoom, $('z-lvl').textContent]; });
    const r = [...a, b, ...z].join('|');
    return /^true\|Rung 3.*\|true\|mst3\|0\.05\|5%$/.test(r) ? [] : ['flashed | hint | drawn | PWR picks | zoom: ' + r];
  });

  await check('Dashed links: dragged into a new shape, an end moved to another side; double-click puts it back', async p => {
    await p.evaluate(() => { loadDoc(template('blank')); const L1 = S.parts.find(q => q.label === 'L1'), L2 = S.parts.find(q => q.label === 'L2');
      addWire(S, [[L1.x, 400], [L2.x, 400]]); addPart(S, 'pb_no', 500, 400, { tag: 'PB1' }); addWire(S, [[L1.x, 800], [L2.x, 800]]); Object.assign(addPart(S, 'pl', 1100, 800), { inPB: 'PB1' }); refresh(true); fitZoom(); });
    const L = await p.evaluate(() => LINKS[0].pts), mid = L.length > 2 ? [(L[1][0] + L[2][0]) / 2, (L[1][1] + L[2][1]) / 2] : [(L[0][0] + L[1][0]) / 2, (L[0][1] + L[1][1]) / 2];
    const s0 = await scr(p, ...mid); await p.mouse.click(...s0);
    const head = await p.evaluate(() => [selL, $('props').querySelector('h4') && $('props').querySelector('h4').textContent]);
    await p.waitForTimeout(500); await p.mouse.move(...s0); await p.mouse.down(); const s1 = await scr(p, mid[0], mid[1] + 100); await p.mouse.move(s1[0], s1[1], { steps: 5 }); await p.mouse.up();
    const after = await p.evaluate(() => [JSON.stringify(partOf(S, selL).lk || null), UNDO.length]);
    const L2 = await p.evaluate(() => LINKS[0].pts); const m2 = L2.length > 2 ? [(L2[1][0] + L2[2][0]) / 2, (L2[1][1] + L2[2][1]) / 2] : [(L2[0][0] + L2[1][0]) / 2, (L2[0][1] + L2[1][1]) / 2];
    await p.mouse.dblclick(...await scr(p, ...m2));
    const reset = await p.evaluate(() => partOf(S, S.parts.find(q => q.t === 'pl').id).lk === undefined);
    const out = [];
    if (!head[0] || !/Dashed Link/.test(head[1] || '')) out.push('picked | heading: ' + head.join(' | '));
    if (!/"dy":100|"dy":-?\d+/.test(after[0])) out.push('shape after the drag: ' + after[0]);
    if (!reset) out.push('double-click did not put it back');
    return out;
  });

  await check('Clear takes everything off the sheet but its rails; Ctrl+Z brings it back. Names in Title Case', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); });
    const n = await p.evaluate(() => S.parts.length); await p.click('#clear-btn');
    const c = await p.evaluate(() => [S.parts.every(q => q.t === 'rail'), S.wires.length]); await p.keyboard.press('Control+z');
    const u = await p.evaluate(() => S.parts.length);
    const names = await p.evaluate(() => ['ol', 'src_l1', 'src_l2', 'cnt_out', 'cnt_in'].map(t => LIB[t] && LIB[t].name).join(';'));
    const out = [];
    if (!c[0] || c[1] || u !== n) out.push('cleared | wires left | parts after undo: ' + [...c, u + '/' + n].join(' | '));
    if (names !== 'Overload Heater (1 Line);Source L1 (Control);Return L2 (Control);Continues To (Out);Continued From (In)') out.push('names: ' + names);
    return out;
  });

  await check('Orientation: a menu with Portrait and Landscape, the current one ticked', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); });
    await p.click('#orient-btn'); const a = await p.evaluate(() => [!$('orient-menu').hidden, $('orient-btn').textContent.trim(), [...document.querySelectorAll('#orient-menu [data-land]')].map(b => b.getAttribute('aria-checked')).join()]);
    await p.click('#orient-menu [data-land="1"]'); const b = await p.evaluate(() => [S.land, $('orient-menu').hidden]);
    await p.click('#orient-btn'); const c = await p.evaluate(() => [...document.querySelectorAll('#orient-menu [data-land]')].map(b => b.getAttribute('aria-checked')).join());
    await p.click('#orient-menu [data-land="1"]'); const u = await p.evaluate(() => [S.land, UNDO.length]);
    await p.keyboard.press('Control+z'); const z = await p.evaluate(() => S.land);
    const r = [...a, ...b, c, u[0], z].join('|');
    return r === 'true|Orientation ▾|true,false|true|true|false,true|true|false' ? [] : ['open | label | ticks | landscape | closed | ticks after | same pick | undone: ' + r];
  });

  await check('A drag on the grey round the paper draws a selection box (it can start off the paper)', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); fitZoom(); });
    const r = await p.evaluate(() => { const b = svg.getBoundingClientRect(), pl = S.parts.filter(q => q.t === 'pl'), m = svg.getScreenCTM();
      return { x0: b.left - 30, y: m.d * (pl[0].y - 60) + m.f, x1: m.a * (pl[0].x + 60) + m.e, y1: m.d * (pl[1].y + 60) + m.f, gray: document.elementFromPoint(b.left - 30, m.d * (pl[0].y - 60) + m.f).id }; });
    await p.mouse.move(r.x0, r.y); await p.mouse.down(); await p.mouse.move(r.x1, r.y1, { steps: 6 });
    const mid = await p.evaluate(() => !!(drag && drag.box) && !!svg.querySelector('rect.selbox[vector-effect="non-scaling-stroke"]'));
    await p.mouse.up();
    const got = await p.evaluate(() => [...sel].map(id => partOf(S, id)).filter(Boolean).map(q => q.tag || q.t).sort().join());
    return mid && /PL1/.test(got) && /PL2/.test(got) && r.gray !== 'sv' ? [] : ['started on: ' + r.gray + ' | box: ' + mid + ' | picked: ' + got];
  });

  await check('Dallas’s breakers and multi-pole switches: in the palette, tagged CB and SW, numbered through, checked for shorts; the Disconnect drawn with his 3PST Switch', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); refresh(true);
      const pal = ['cb', 'cb2', 'cb3', 'spdt', 'dpst', 'dpdt', 'xover'].filter(t => !document.querySelector(`.pt[data-t="${t}"]`)).join(',') || 'none';
      const grp = ['cb', 'cb2', 'cb3'].every(t => LIB[t].cat === 'Protection') && ['spdt', 'dpst', 'dpdt', 'xover'].every(t => LIB[t].cat === 'Switches');
      const ds = PSYM['3PH Disconnect'].t.map(t => t[1]).join(), cb3t = PSYM['3PST Circuit Breaker'].t.map(t => t[1]).join(), dpdt = PSYM['DPDT Switch'].t.length;
      // power: L1-L3 in, through a 3-pole breaker
      S.parts = S.parts.filter(q => q.t !== 'rail');
      const ys = [200, 320, 440]; for (const [i, y] of ys.entries()) { addPart(S, 'sup', 300, y, { tag: 'L' + (i + 1) }); addWire(S, [[300, y], [460, y]]); }
      const cb = addPart(S, 'cb3', 500, 320); for (const y of ys) addWire(S, [[540, y], [700, y]]);
      // control: an SPDT feeding two lights, one each way
      const r1 = addPart(S, 'src_l1', 300, 800), r2 = addPart(S, 'src_l2', 300, 1100);
      addWire(S, [[300, 800], [560, 800]]); const sw = addPart(S, 'spdt', 600, 800);
      addWire(S, [[640, 760], [800, 760]]); addPart(S, 'pl', 840, 760); addWire(S, [[880, 760], [1100, 760], [1100, 1100], [300, 1100]]);
      addWire(S, [[640, 840], [800, 840], [800, 960]]); addPart(S, 'pl', 840, 960, { rot: 0 }); addWire(S, [[880, 960], [1100, 960]]);
      refresh(true); const A2 = analyse(), L = (q, i) => A2.label.get(A2.rootT(q, S, i));
      const pw = [0, 1, 2, 3, 4, 5].map(i => L(cb, i)).join(), ctl = [0, 1, 2].map(i => L(sw, i)).join();
      const short0 = ISSUES.filter(i => /No load/.test(i.title)).length;
      // a throw wired straight to 2: a short through the switch
      addWire(S, [[640, 840], [640, 1100]]); refresh(true); const short1 = ISSUES.filter(i => /No load/.test(i.title)).length;
      return [pal, grp, cb.tag, sw.tag, ds, cb3t, dpdt, pw, ctl, short0, short1]; });
    const want = 'none|true|CB1|SW1|-120,-120,0,0,120,120|-120,-120,0,0,120,120|6|L1,L1A,L2,L2A,L3,L3A';
    const got = r.join('|');
    return got.startsWith(want) && /^1,\d+,\d+$/.test(String(r[8])) && new Set(String(r[8]).split(',')).size === 3 && r[9] === 0 && r[10] === 1 ? [] : ['palette missing | groups | tags | disconnect poles | breaker poles | DPDT ends | power numbers | control numbers | shorts before | after: ' + got];
  });

  await check('The Switches menu is split by kind: each kind flies out beside it, inside the window, and its parts place as before', async p => {
    await p.setViewportSize({ width: 1132, height: 640 });
    await p.evaluate(() => { loadDoc(template('blank')); refresh(true); });
    await p.click('[data-menu="Switches"]');
    const rows = await p.evaluate(() => { const m = document.querySelector('[data-menu="Switches"]').nextElementSibling; return [[...m.querySelectorAll(':scope > button, :scope > .subwrap > .sub-row')].map(b => b.textContent.replace(/[▸\d]/g, '').trim()).join(';'), m.getBoundingClientRect().bottom <= innerHeight]; });
    await p.hover('.sub-row >> text=Toggle'); await p.waitForTimeout(250);
    const fly = await p.evaluate(() => { const f = [...document.querySelectorAll('.fly')].filter(x => !x.hidden), b = f[0] && f[0].getBoundingClientRect(); return [f.length, b && b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight, f[0] && f[0].querySelectorAll('button[data-t]').length]; });
    await p.hover('.sub-row >> text=Limit'); await p.waitForTimeout(250);
    const one = await p.evaluate(() => [...document.querySelectorAll('.fly')].filter(x => !x.hidden).map(x => x.querySelectorAll('button').length).join());
    await p.click('.fly:not([hidden]) button[data-t="ls_hc"]');
    const placed = await p.evaluate(() => [S.parts.at(-1).t, document.querySelectorAll('.dmenu:not([hidden])').length]);
    await p.setViewportSize({ width: 1600, height: 1000 });
    const r = [...rows, ...fly, one, ...placed].join('|');
    return r === 'Selector Switch;Limit Switches;Temperature Switches;Pressure Switches;Float Switches;Flow Switches;Proximity Switches;Toggle & Multi-Pole Switches|true|1|true|6|4|ls_hc|0' ? [] : ['kinds | menu fits | fly-outs open | fly-out fits | its parts | one open at a time | placed | menus left open: ' + r];
  });

  await check('Every long part menu is split by kind; SPDT and DPDT switches flip left to right (F, or Flip on the Part tab), their wires following', async p => {
    await p.evaluate(() => { loadDoc(template('blank')); refresh(true); });
    const kinds = await p.evaluate(() => Object.fromEntries(CATS.map(c => [c, [...document.querySelector(`[data-menu="${c}"]`).nextElementSibling.querySelectorAll(':scope > button, :scope > .subwrap > .sub-row')].map(b => b.dataset.t ? LIB[b.dataset.t].name : [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()).join(';')])));
    const want = { Buttons: 'Pushbuttons;Maintained Pushbuttons;Emergency Stop', Outputs: 'Relay Coil;Timers;Pilot Light;Solenoid;Heating Element;Motor;Single-Phase Motor', Contacts: 'Relay Contacts;Timed Contacts;Starter;OL Contact',
      Protection: 'Disconnects;Fuses;Circuit Breakers;Overloads', Power: 'Phase (L1, L2, L3);Control Source and Return;Transformers;Ground' };
    const out = []; for (const [c, w] of Object.entries(want)) if (kinds[c] !== w) out.push(c + ': ' + kinds[c]);
        // an SPDT with a wire on each end, flipped: its common moves to the right, its wires stay on the same ends; undo puts it back
    const r = await p.evaluate(() => { const a = addPart(S, 'spdt', 800, 600); addWire(S, [[600, 600], [760, 600]]); addWire(S, [[840, 560], [1000, 560]]); addWire(S, [[840, 640], [1000, 640]]);
      refresh(true); const ends = () => S.wires.map(w => [w.a, w.b].filter(e => e.p === a.id).map(e => e.i).join()).filter(Boolean).sort().join('/');
      const e0 = ends(); sel = new Set([a.id]); refresh(); const btn = !!$('p-flip'); return { id: a.id, e0, btn, loose: ISSUES.filter(i => /not wired|without reaching/.test(i.title)).length }; });
    await p.keyboard.press('f');
    const f = await p.evaluate(id => { const q = partOf(S, id); return [q.t + ':' + !!q.fx, termPos(q, 0).join(), S.wires.map(w => [w.a, w.b].filter(e => e.p === id).map(e => e.i).join()).filter(Boolean).sort().join('/'), ISSUES.filter(i => /not wired|without reaching/.test(i.title)).length]; }, r.id);
    await p.click('#p-flip'); const back = await p.evaluate(id => !!partOf(S, id).fx, r.id);
    await p.keyboard.press('Control+z'); const undone = await p.evaluate(id => !!partOf(S, id).fx, r.id);
    const got = [r.btn, f[0], f[1], f[2] === r.e0, f[3] === r.loose, back, undone].join('|');
    if (got !== 'true|spdt:true|840,600|true|true|false|true') out.push('Flip button | after F | common at | same ends | loose ends | Flip again | undo: ' + got);
    return out;
  });

  await check('Every part turns and flips (Dallas, 10 Nov 2026): 3-phase parts, the transformer, lines in; wires follow; numbering holds; old flipped switches open', async p => {
    const r = await p.evaluate(() => { loadDoc(template('starter')); refresh(true);
      const before = S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join();
      const turnable = Object.keys(LIB).filter(t => !LIB[t].hide).every(t => canTurn({ t }) && canFlip({ t }));
      const ds = S.parts.find(q => q.t === 'dsc3'), x = S.parts.find(q => q.t === 'xfmr'), l1 = S.parts.find(q => q.t === 'sup');
      // flipping the transformer and the disconnect keeps every wire on its end and every number as it was
      flipParts(S, new Set([ds.id, x.id])); refresh(true);
      const flipped = S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join();
      const loose = ISSUES.filter(i => /not wired|without reaching/.test(i.title)).length;
      flipParts(S, new Set([ds.id, x.id])); refresh(true);
      // a line in turned a half: its arrow points the other way along its wire
      rotateParts(S, new Set([l1.id]), 180); refresh(true); const lt = l1.rot;
      // a 3-phase part turned a quarter: its poles stand side by side
      const f3 = addPart(S, 'fus3', 1400, 1600); rotateParts(S, new Set([f3.id])); const tp = [0, 2, 4].map(i => termPos(f3, i)[1]).join();
      // a print saved in the demo with a flipped SPDT as a part of its own
      const d = JSON.parse(JSON.stringify(doc)); d.sheets[0].parts.push({ id: 'old1', t: 'spdt_m', x: 1400, y: 2000, rot: 0, tag: 'SW9' }); loadDoc(d); const o = S.parts.find(q => q.id === 'old1');
      return [turnable, before === flipped, loose, lt, tp, o.t + ':' + !!o.fx]; });
    const got = r.join('|');
    return got === 'true|true|0|180|1560,1560,1560|spdt:true' ? [] : ['all turn and flip | numbers kept | loose ends | line in turned | 3-phase poles | old flipped switch: ' + got];
  });

  await check('Paper Size: standard sizes and a custom one, per sheet; the page, rails, preview, printing and saving follow', async p => {
    await p.evaluate(() => { loadDoc(template('blank')); refresh(true); });
    await p.click('#paper-btn'); await p.click('#paper-menu [data-paper="tabloid"]');
    const a = await p.evaluate(() => [pageSize().join('x'), S.parts.find(q => q.label === 'L2').x > 2400, $('pageinfo').textContent, document.querySelector('#paper-menu [aria-checked="true"]').dataset.paper, document.querySelector('#pagehost .pr-page').style.width]);
    await p.click('#addsheet-btn'); const b = await p.evaluate(() => paperName(S));
    await p.click('#paper-btn'); await p.click('#paper-menu [data-paper="custom"]');
    await p.selectOption('#cp-unit', 'mm'); await p.fill('#cp-w', '50'); await p.fill('#cp-h', '300'); await p.click('#cp-form .primary');
    const bad = await p.evaluate(() => [$('cp-dlg').open, !$('cp-err').hidden]);
    await p.fill('#cp-w', '300'); await p.fill('#cp-h', '200'); await p.click('#cp-form .primary');
    const c = await p.evaluate(() => [$('cp-dlg').open, paperKey(S), paperIn(S).join('x'), $('pageinfo').textContent]);
    await p.click('#print-btn'); const pv = await p.evaluate(() => $('pv-n').textContent); await p.keyboard.press('Escape');
    const pr = await p.evaluate(() => { printAll = printAll; const ph = $('print-host'); const old = window.print; window.print = () => {}; printAll(); window.print = old; return $('print-page').textContent; });
    const rt = await p.evaluate(() => { const d = JSON.parse(JSON.stringify(doc)); loadDoc(d); return doc.sheets.map(paperName).join(' / '); });
    const got = [...a, b, ...bad, ...c, pv, /size: 11in 17in/.test(pr) && /size: 11\.81in 7\.87in|size: 11\.81in 7\.87in/.test(pr.replace(/(\d+\.\d\d)\d*/g, '$1')) || /size: 11in 17in/.test(pr), rt].join('|');
    return got === '1056x1632|true|Tabloid · Portrait|tabloid|11in|Tabloid|true|true|false|custom|11.81x7.87|11.81 × 7.87 in · Portrait|2 sheets|true|Tabloid / 11.81 × 7.87 in' ? [] : ['size | rails | info | ticked | page width | new sheet | bad size kept open | error | closed | key | inches | info | preview | print css | saved: ' + got];
  });

  await check('An open menu closes on a press anywhere outside it (the sheet too, where the press does nothing else) and on Esc', async p => {
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); fitZoom(); });
    const pl = await p.evaluate(() => { const b = svg.getBoundingClientRect(); sel = new Set(); refresh(); return [Math.min(b.right, innerWidth) - 60, Math.min(b.bottom, innerHeight) - 120]; });
    const covered = await p.evaluate(([x, y]) => { $('rt-home').click(); document.querySelector('[data-menu="Switches"]').click(); const hit = document.elementFromPoint(x, y); closeMenus(); return !!hit.closest('.dmenu'); }, pl);
    if (covered) return ['test set-up: the light is under the menu'];
    await p.click('[data-menu="Switches"]'); await p.mouse.click(...pl);
    const a = await p.evaluate(() => [menuOpen(), sel.size]);
    await p.click('#new-btn'); await p.click('#rt-check'); const b = await p.evaluate(() => menuOpen()); await p.click('#rt-home');
    await p.click('[data-menu="Protection"]'); await p.hover('.sub-row >> text=Fuses'); await p.waitForTimeout(200); await p.keyboard.press('Escape'); const c = await p.evaluate(() => menuOpen());
    await p.click('#orient-btn'); await p.mouse.click(30, 980); const d = await p.evaluate(() => menuOpen());
    const r = [...a, b, c, d].join('|');
    return r === 'false|0|false|false|false' ? [] : ['open after a press on the sheet | picked | after the ribbon tab | after Esc | after the grey: ' + r];
  });

  await check('Organize spreads a rung’s parts evenly between L1 and L2; a branch moves as a block; a part leading off stays; numbers hold; one undo', async p => {
    const r = await p.evaluate(() => { loadDoc(template('starter')); refresh(true); const labels = () => S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join();
      const l0 = labels(), dis = $('org-btn').disabled;
      const pb = S.parts.find(x => x.tag === 'PB1'); sel = new Set([pb.id]); refresh(); $('org-btn').click(); refresh(true);
      const r1 = ['PB1', 'PB2', 'M1', 'OL1'].map(t => S.parts.find(x => x.tag === t && x.y === 1080 && x.t !== 'motor')).map(q => q.x), seal = S.parts.find(x => x.t === 'con_no' && x.y === 1200).x;
      const L1 = S.parts.find(q => q.label === 'L1').x, L2 = S.parts.find(q => q.label === 'L2').x;
      const edges = [L1, ...[pb, ...['PB2', 'M1', 'OL1'].map(t => S.parts.find(x => x.tag === t && x.y === 1080 && x.t !== 'motor'))].flatMap(q => { const e = extOf(q); return [q.x + e.x0, q.x + e.x1]; }), L2];
      // (PB2 and its seal-in contact are one block: its joints are the block's ends)
      const gaps = []; for (let i = 0; i < edges.length; i += 2) gaps.push(edges[i + 1] - edges[i]);
      const same = labels() === l0, errs = ISSUES.filter(i => i.sev === 'e').length, sealWith = seal === r1[1];
      undo(); refresh(true); const back = S.parts.find(x => x.tag === 'PB1').x;
      // an SPDT on a rung (its throws lead off the line) stays put; the rest spread round it
      loadDoc(template('blank')); const a = S.parts.find(q => q.label === 'L1'), b = S.parts.find(q => q.label === 'L2'); const y = 600;
      addWire(S, [[a.x, y], [360, y]]); const sw = addPart(S, 'spdt', 400, y); addWire(S, [[440, y - 40], [600, y - 40]]); addWire(S, [[440, y + 40], [600, y + 40]]);
      addWire(S, [[a.x, 900], [300, 900]]); addPart(S, 'pb_no', 340, 900); addWire(S, [[380, 900], [500, 900]]); addPart(S, 'pl', 540, 900); addWire(S, [[580, 900], [b.x, 900]]);
      refresh(true); sel = new Set([sw.id]); refresh(); $('org-btn').click(); const swx = sw.x, hint = $('hint').textContent;
      return { dis, sealWith, same, errs, back, gaps, swx, hint }; });
    const out = [];
    if (!r.dis) out.push('Organize was on with nothing picked');
    if (!r.sealWith) out.push('the seal-in contact did not move with PB2');
    if (!r.same || r.errs) out.push('numbers changed or errors: ' + r.same + ' ' + r.errs);
    if (r.back !== 420) out.push('undo: PB1 at ' + r.back);
    if (Math.max(...r.gaps.slice(0, 1).concat(r.gaps.slice(-1))) - Math.min(...r.gaps.slice(0, 1).concat(r.gaps.slice(-1))) > 160) out.push('ends of the rung not evenly spaced: ' + r.gaps.join(','));
    if (r.swx !== 400) out.push('the SPDT moved: ' + r.swx + ' ' + r.hint);
    return out;
  });

  await check('Organize on a rung fed by bus wires (continuation arrows, no rails): it spreads bus to bus; a joint leading to another rung slides along, its branch following', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); S.parts = S.parts.filter(q => q.t !== 'rail');
      const XL = 300, XR = 2300, Y = 600;
      addPart(S, 'cnt_in', XL - 40, 400, { tag: 'A' }); addPart(S, 'cnt_in', XR - 40, 400, { tag: 'B' }); addWire(S, [[XL, 400], [XL, 1500]]); addWire(S, [[XR, 400], [XR, 1500]]);
      addWire(S, [[XL, Y], [400, Y]]); let x = 440; for (let i = 0; i < 7; i++) { addPart(S, 'con_no', x, Y); addWire(S, [[x + 40, Y], [x + 80, Y]]); x += 120; }
      addWire(S, [[x - 40, Y], [1400, Y]]); addPart(S, 'con_nc', 1440, Y); addWire(S, [[1480, Y], [1600, Y]]); addPart(S, 'tc_no', 1640, Y); addWire(S, [[1680, Y], [1900, Y]]); const c = addPart(S, 'coil', 1940, Y); addWire(S, [[1980, Y], [XR, Y]]);
      addWire(S, [[XL, 840], [800, 840]]); addPart(S, 'con_no', 840, 840); addWire(S, [[880, 840], [1300, 840], [1300, Y]]);
      addWire(S, [[XL, 1080], [1200, 1080]]); addPart(S, 'coil', 1240, 1080); addWire(S, [[1280, 1080], [XR, 1080]]);
      refresh(true); const L0 = S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join(), e0 = ISSUES.filter(i => i.sev === 'e').length;
      sel = new Set([c.id]); refresh(); $('org-btn').click(); refresh(true);
      const xs = S.parts.filter(q => q.y === Y).map(q => q.x).sort((a, b) => a - b);
      // (the branch from rung 2: the wire that runs from y 840 up to the rung; its end on the rung is the joint)
      const P0 = S.wires.map(w => wirePts(S, w)).find(P => P.some(q => q[1] === 840) && [P[0], P[P.length - 1]].some(q => q[1] === Y && q[0] > XL && q[0] < XR)), P = P0 && (P0[0][1] === Y && P0[0][0] > XL ? P0 : [...P0].reverse()), j = P && { x: P[0][0] };
      return { hint: $('hint').textContent, spread: xs[xs.length - 1] - xs[0], joint: j && j.x, between: j && j.x > xs[6] + 40 && j.x < xs[7] - 40, straightUp: !!P && P[1][0] === P[0][0] && P[1][1] !== Y,
        same: S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join() === L0, errs: ISSUES.filter(i => i.sev === 'e').length === e0 }; });
    return /organized/.test(r.hint) && r.spread > 1600 && r.between && r.straightUp && r.same && r.errs ? [] : ['result: ' + JSON.stringify(r)];
  });

  await check('Organize with two rungs picked (Dallas’s rungs 14 and 15): no branch wire ends up running through a part; wire numbers hold', async p => {
    const r = await p.evaluate(() => { loadDoc(template('blank')); S.parts = S.parts.filter(q => q.t !== 'rail');
      const XL = 300, XR = 2300, Y = 600, Y2 = 840;
      addPart(S, 'cnt_in', XL - 40, 400, { tag: 'A' }); addPart(S, 'cnt_in', XR - 40, 400, { tag: 'B' }); addWire(S, [[XL, 400], [XL, 1100]]); addWire(S, [[XR, 400], [XR, 1100]]);
      let x = 360; addWire(S, [[XL, Y], [x, Y]]);
      for (const t of ['pb_no', 'pb_no', 'tc_nc', 'tc_nc', 'tc_nc', 'con_no', 'con_no']) { addPart(S, t, x + 40, Y); addWire(S, [[x + 80, Y], [x + 120, Y]]); x += 120; }
      const J28 = x + 40; addWire(S, [[x, Y], [J28 + 40, Y]]); x = J28 + 40;
      for (const t of ['con_nc', 'con_no', 'tc_no']) { addPart(S, t, x + 40, Y); addWire(S, [[x + 80, Y], [x + 120, Y]]); x += 120; }
      const J31 = x + 40; addWire(S, [[x, Y], [J31 + 140, Y]]); addPart(S, 'coil', J31 + 180, Y, { tag: 'TR1' }); addWire(S, [[J31 + 220, Y], [XR, Y]]);
      addWire(S, [[XL, Y2], [1000, Y2]]); addPart(S, 'con_no', 1040, Y2, { tag: 'CR5' }); addWire(S, [[1080, Y2], [J28, Y2], [J28, Y]]);
      addWire(S, [[J31, Y], [J31, Y2], [J31 + 140, Y2]]); addPart(S, 'coil', J31 + 180, Y2, { tag: 'CR5' }); addWire(S, [[J31 + 220, Y2], [XR, Y2]]);
      refresh(true); const L0 = S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join(), e0 = ISSUES.filter(i => i.sev === 'e').length;
      sel = new Set(S.parts.filter(q => (q.y === Y || q.y === Y2) && q.t !== 'cnt_in').map(q => q.id)); refresh(); $('org-btn').click(); refresh(true);
      // every wire's runs against every part's box (bar its own ends): none may pass through a part
      const hits = [];
      for (const w of S.wires) { const P = wirePts(S, w); for (let i = 0; i < P.length - 1; i++) { const [a, b] = [P[i], P[i + 1]];
        for (const q of S.parts) { if (q.t === 'rail' || q.t === 'cnt_in') continue; const e = extOf(q), x0 = q.x + e.x0 + 6, x1 = q.x + e.x1 - 6, y0 = q.y - 16, y1 = q.y + 16;
          const sx0 = Math.min(a[0], b[0]), sx1 = Math.max(a[0], b[0]), sy0 = Math.min(a[1], b[1]), sy1 = Math.max(a[1], b[1]);
          if (sx1 > x0 && sx0 < x1 && sy1 > y0 && sy0 < y1) hits.push(q.tag || q.t); } } }
      return { hits: [...new Set(hits)], same: S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join() === L0, errs: ISSUES.filter(i => i.sev === 'e').length === e0, hint: $('hint').textContent }; });
    return !r.hits.length && r.same && r.errs && /Rungs 1, 2 organized/.test(r.hint) ? [] : ['result: ' + JSON.stringify(r)];
  });

  await check('Organize styles (Loads to the Right, Columns, Packed Left, Spread Evenly) line parts up across the picked rungs; Line Up puts picked parts in one column', async p => {
    const r = await p.evaluate(() => {
      const build = () => { loadDoc(template('blank')); const L1 = S.parts.find(q => q.label === 'L1'), L2 = S.parts.find(q => q.label === 'L2');
        const R = [[400, ['pb_nc', 'pb_no', 'ls_no', 'coil', 'olc']], [600, ['con_no', 'pl']], [800, ['ts_no', 'con_nc', 'sol']], [1000, ['ps_no', 'con_no', 'tc_no', 'coil']]];
        const raw = [[300, 520, 900, 1300, 1600], [460, 1200], [380, 760, 1350], [600, 820, 1000, 1640]];
        R.forEach(([y, ts], k) => { let px = L1.x; ts.forEach((t, i) => { addPart(S, t, raw[k][i], y); addWire(S, [[px, y], [raw[k][i] - 40, y]]); px = raw[k][i] + 40; }); addWire(S, [[px, y], [L2.x, y]]); });
        refresh(true); return S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join(); };
      const out = {};
      for (const st of ['loads', 'columns', 'packed', 'even']) { const L0 = build(); sel = new Set(S.parts.filter(q => q.t !== 'rail').map(q => q.id)); refresh();
        document.querySelector(`#org-menu [data-org="${st}"]`).click(); refresh(true);
        const loads = new Set(S.parts.filter(q => LIB[q.t] && ['coil', 'load'].includes(LIB[q.t].kind)).map(q => q.x)).size;
        const firsts = new Set([400, 600, 800, 1000].map(y => S.parts.filter(q => q.y === y).sort((a, b) => a.x - b.x)[0].x)).size;
        out[st] = [loads, firsts, S.wires.map(w => A.label.get(A.wireRoot(S, w))).sort().join() === L0, ISSUES.filter(i => i.sev === 'e').length, document.querySelector('#org-menu [aria-checked="true"]').dataset.org].join(':'); }
      // Line Up: PL1 and SOL1 under CR2 (the first picked); a part that would pass another on its rung stays put
      build(); const cr2 = S.parts.find(q => q.y === 1000 && q.t === 'coil'), pl = S.parts.find(q => q.t === 'pl'), so = S.parts.find(q => q.t === 'sol'), pb1 = S.parts.find(q => q.t === 'pb_nc');
      sel = new Set([cr2.id, pl.id, so.id]); refresh(); const dis = $('lineup-btn').disabled; $('lineup-btn').click();
      out.line = [dis, pl.x === cr2.x, so.x === cr2.x, ISSUES.filter(i => i.sev === 'e').length].join(':');
      sel = new Set([cr2.id, pb1.id]); refresh(); const x0 = pb1.x; $('lineup-btn').click(); out.stuck = [pb1.x === x0, /stayed put|would pass/.test($('hint').textContent)].join(':');
      return out; });
    const want = { loads: '1:', columns: '1:1:true:0:columns', packed: '1:1:true:0:packed', even: '', line: 'false:true:true:0', stuck: 'true:true' };
    const out = []; for (const [k, v] of Object.entries(want)) if (!String(r[k]).startsWith(v)) out.push(k + ': ' + r[k] + ' (want ' + v + '…)');
    if (!/:true:0:loads$/.test(r.loads) || !/:true:0:even$/.test(r.even)) out.push('numbers or errors: ' + r.loads + ' / ' + r.even);
    return out;
  });


  await check('The credit and license: footer line, About box (opens from the i button, Escape closes it), notice at the top of the code', async page => {
    const out = [];
    const src = require('fs').readFileSync(decodeURI(PAGE.slice(7)), 'utf8').slice(0, 1200);
    if (!/^<!doctype html>\n<!--[\s\S]*© 2026 Dallas Boswell[\s\S]*CC BY-NC-SA 4\.0[\s\S]*creativecommons\.org\/licenses\/by-nc-sa\/4\.0\//.test(src)) out.push('no license notice at the top of the page');
    const f = await page.evaluate(() => { const c = document.getElementById('credit'), r = c.getBoundingClientRect(), a = c.querySelector('a');
      const st = document.getElementById('stage'), sr = st && st.getBoundingClientRect();
      return { text: c.textContent.replace(/\s+/g, ' ').trim(), href: a && a.href, vis: r.width > 0 && r.height > 0 && r.bottom <= innerHeight && r.right <= innerWidth + 0.5,
        scroll: document.documentElement.scrollHeight - document.documentElement.clientHeight,
        under: !sr || (r.top >= sr.bottom - 0.5 && r.right <= sr.right + 0.5) };
    });
    if (f.text !== '© 2026 Dallas Boswell · Free for Educational Use · cc BY-NC-SA 4.0') out.push('footer reads: ' + f.text);
    if (f.href !== 'https://creativecommons.org/licenses/by-nc-sa/4.0/') out.push('footer link: ' + f.href);
    if (!f.vis) out.push('footer not fully on screen');
    if (!f.under) out.push('footer not under the panel, inside its right edge');
    if (f.scroll > 0) out.push('page scrolls by ' + f.scroll);
    await page.click('#about-btn'); await page.waitForTimeout(150);
    const d = await page.evaluate(() => { const g = document.getElementById('about-dlg'), t = g.textContent.replace(/\s+/g, ' ');
      return { open: g.open, t, links: [...g.querySelectorAll('a')].map(a => a.href + ' ' + a.target) }; });
    if (!d.open) out.push('About box did not open');
    for (const s of ['Made by Dallas Boswell', 'Industrial Electrical Technology', 'Illinois Central College', '© 2026 Dallas Boswell. Some rights reserved.', 'Attribution-NonCommercial-ShareAlike 4.0 International License', 'Attribution:', 'NonCommercial:', 'ShareAlike:', 'without warranty'])
      if (!d.t.includes(s)) out.push('About box lacks: ' + s);
    if (d.links.join('|') !== 'https://creativecommons.org/licenses/by-nc-sa/4.0/ _blank|https://github.com/DallasBoswell-ICC/OrderOfOperations _blank') out.push('About links: ' + d.links.join('|'));
    await page.keyboard.press('Escape'); await page.waitForTimeout(150);
    if (await page.evaluate(() => document.getElementById('about-dlg').open)) out.push('Escape did not close the About box');
    return out;
  });


  await check('Keyboard shortcuts (left hand): E/W/V/T tools (L, N too), X deletes, Q places another, A organizes, Shift+A lines up, Shift+C checks, Z fits, 1–9 sheets, F2 renames, arrows nudge (Shift: five) as one undo; F1 and the keyboard button show every key', async p => {
    const out = [];
    const tool_ = () => p.evaluate(() => tool);
    for (const [k, want] of [['w', 'wire'], ['v', 'rung'], ['t', 'note'], ['e', 'select'], ['l', 'rung'], ['n', 'note'], ['Escape', 'select']]) { await p.keyboard.press(k); const t = await tool_(); if (t !== want) out.push(`${k}: ${t}, not ${want}`); }
    const id = await p.evaluate(() => { const q = S.parts.find(q => q.t === 'coil'); sel = new Set([q.id]); selW = null; refresh(); return q.id; });
    const x0 = await p.evaluate(id => partOf(S, id).x, id), u0 = await p.evaluate(() => UNDO.length);
    for (const k of ['ArrowRight', 'ArrowRight', 'ArrowRight', 'Shift+ArrowLeft', 'ArrowDown']) await p.keyboard.press(k);
    const [dx, dy, du] = await p.evaluate(([id, x0, u0]) => [partOf(S, id).x - x0, 0, UNDO.length - u0], [id, x0, u0]);
    if (dx !== -40 || du !== 1) out.push(`nudge: moved ${dx} with ${du} undo steps (want -40, 1)`);
    await p.keyboard.press('Control+z'); if (await p.evaluate(([id, x0]) => partOf(S, id).x !== x0, [id, x0])) out.push('one Ctrl+Z did not undo the nudges');
    await p.evaluate(id => { sel = new Set([id]); refresh(); }, id);
    await p.keyboard.press('F2'); await p.waitForTimeout(80); if (await p.evaluate(() => document.activeElement.id) !== 'p-tag') out.push('F2 did not go to the Number box');
    await p.evaluate(() => document.activeElement.blur());
    const n0 = await p.evaluate(() => S.parts.length); await p.evaluate(id => { sel = new Set([id]); refresh(); }, id); await p.keyboard.press('x');
    if (await p.evaluate(() => S.parts.length) !== n0 - 1) out.push('X did not delete'); await p.keyboard.press('Control+z');
    await p.evaluate(() => placeInView('pl')); await p.keyboard.press('Escape'); await p.keyboard.press('q');
    if ((await p.evaluate(() => [tool, placing && placing.t])).join() !== 'place,pl') out.push('Q did not pick up another pilot light'); await p.keyboard.press('Escape');
    await p.evaluate(() => { $('addsheet-btn').click(); }); await p.keyboard.press('1'); if (await p.evaluate(() => doc.cur) !== 0) out.push('1 did not go to sheet 1');
    await p.keyboard.press('2'); if (await p.evaluate(() => doc.cur) !== 1) out.push('2 did not go to sheet 2'); await p.keyboard.press('1');
    await p.keyboard.press('Shift+C'); if (await p.evaluate(() => ribTab) !== 'check') out.push('Shift+C did not open Check Print');
    await p.evaluate(() => { zoom = 2; applyZoom(); }); await p.keyboard.press('z'); if (await p.evaluate(() => zoom) === 2) out.push('Z did not fit the page');
    // A and Shift+A work the Organize and Line Up buttons
    await p.evaluate(() => { sel = new Set(); selW = null; refresh(); }); await p.keyboard.press('a');
    if (!/Pick a rung first/.test(await p.evaluate(() => $('hint').textContent))) out.push('A with nothing picked did not say to pick a rung');
    await p.evaluate(() => { const q = S.parts.find(q => q.t === 'coil'); sel = new Set([q.id]); refresh(); window.__n = 0; $('org-btn').addEventListener('click', () => window.__n++); });
    await p.keyboard.press('a'); if (!(await p.evaluate(() => window.__n === 1))) out.push('A did not Organize the picked rung');
    await p.evaluate(() => { sel = new Set(); refresh(); }); await p.keyboard.press('Shift+A');
    if (!/Pick two or more parts/.test(await p.evaluate(() => $('hint').textContent))) out.push('Shift+A did not Line Up');
    // F1 and the button: the panel names every key, Shift and Ctrl ones too
    await p.keyboard.press('F1'); if (!(await p.evaluate(() => $('keys-dlg').open))) out.push('F1 did not open the shortcuts');
    const txt = await p.evaluate(() => $('keys-dlg').textContent);
    for (const s of ['Select', 'Wire', 'Rung', 'Note', 'Rotate', 'Flip', 'Delete', 'Place Again', 'Organize', 'Shift: Line Up', 'Shift: Check Print', 'Fit', 'Sheet 1', 'Rename', 'Nudge', 'Shift: five steps', 'Ctrl: Undo', 'Ctrl: Cut', 'Ctrl: Copy', 'Ctrl: Paste', 'Ctrl: Save', 'Ctrl: Duplicate', 'Hold + drag: Pan', 'Ctrl+P', 'Ctrl+Shift+S'])
      if (!txt.includes(s)) out.push('panel lacks: ' + s);
    await p.keyboard.press('w'); if (await tool_() !== 'select') out.push('a key went through to the sheet with the panel open');
    await p.keyboard.press('Escape'); if (await p.evaluate(() => $('keys-dlg').open)) out.push('Escape did not close the panel');
    await p.click('#keys-btn'); if (!(await p.evaluate(() => $('keys-dlg').open))) out.push('the keyboard button did not open the panel');
    await p.click('#keys-close');
    const tips = await p.evaluate(() => ['[data-tool="select"]', '[data-tool="rung"]', '[data-tool="note"]', '#del-btn', '#org-btn', '#lineup-btn', '#check-btn', '#z-fit'].map(q => { const b = document.querySelector(q); return b ? b.title || b.dataset.tip || '' : 'missing'; }));
    for (const [i, s] of [[0, '(E)'], [1, '(V or L)'], [2, '(T or N)'], [3, '(X or Delete)'], [4, '(A)'], [5, '(Shift+A)'], [6, '(Shift+C)'], [7, '(Z or Ctrl+0)']]) if (!(tips[i] || '').includes(s)) out.push(`tip ${i} lacks ${s}: ${tips[i]}`);
    return out;
  });

  await check('Keys fixed for now (Dallas, 12 Nov 2026): no Change Keys or Default Settings in the F1 box; a change left in this browser by the trial is not used', async p => {
    const out = [];
    await p.evaluate(() => localStorage.setItem(KB.store, JSON.stringify({ select: ['s'] }))); await p.reload(); await p.waitForTimeout(300);
    await p.mouse.move(800, 500); await p.keyboard.press('w'); await p.keyboard.press('e');
    if (await p.evaluate(() => tool) !== 'select' || await p.evaluate(() => KB_NOW.select[0]) !== 'e') out.push('the stored change was used');
    if (!(await p.evaluate(() => (t => t.startsWith('Select:\n') && t.endsWith('(E)'))(document.querySelector('[data-tool="select"]').title)))) out.push('tip');
    await p.keyboard.press('F1');
    if (await p.evaluate(() => !!document.querySelector('#keys-dlg .kmode').offsetParent || !!$('kb-reset').offsetParent || !!document.querySelector('#kb-lists .kchip'))) out.push('Change Keys or Default Settings showing');
    return out;
  });

  await check('Linked switches (Dallas, 12 Nov 2026): any button or switch given the same name as another of its kind is joined to it by a dashed link, with no "same tag" error; the link can be stepped out to one side and its upright moved, an end taken round to a side and slid along it, and a double-click puts it back', async p => {
    const out = [];
    await p.evaluate(() => { loadDoc(template('blank')); refresh(true);
      const r1 = S.parts.find(p => p.t === 'rail' && p.label === 'L1'), r2 = S.parts.find(p => p.t === 'rail' && p.label === 'L2');
      for (const y of [r1.y0 + 200, r1.y0 + 360, r1.y0 + 520]) addWire(S, [[r1.x, y], [r2.x, y]]); refresh(true);
      for (const [y, t] of [[r1.y0 + 200, 'ls_no'], [r1.y0 + 360, 'ls_nc'], [r1.y0 + 520, 'fs_no']]) { startPlacing(t); putDown([r1.x + 400, y], false); }
      for (const [y, t] of [[r1.y0 + 200, 'coil'], [r1.y0 + 360, 'pl'], [r1.y0 + 520, 'sol']]) { startPlacing(t); putDown([r2.x - 300, y], false); }
      sel = new Set(); refresh(true); });
    if (await p.evaluate(() => LINKS.length) !== 0) out.push('linked before renaming');
    // the second limit switch renamed LS1 in its Name box, as a student would
    const id = await p.evaluate(() => S.parts.filter(q => /^ls_/.test(q.t)).sort((a, b) => a.y - b.y)[1].id);
    await p.evaluate(id => { sel = new Set([id]); setRib('part'); refresh(); }, id);
    await p.fill('#p-tag', 'LS1'); await p.locator('#p-tag').blur(); await p.waitForTimeout(80);
    const r = await p.evaluate(() => [LINKS.length, LINKS[0] && LINKS[0].kind, ISSUES.filter(i => i.sev === 'e' && /tagged/.test(i.title)).length, $('props').textContent.includes('Another contact of LS1')]);
    if (r[0] !== 1 || r[1] !== 'block' || r[2] !== 0 || !r[3]) out.push('LS1 twice: links | kind | same-tag errors | note: ' + r.join(' | '));
    // a float switch is not a limit switch: FS1 never links to LS1
    await p.evaluate(() => { const f = S.parts.find(q => q.t === 'fs_no'); f.tag = 'LS1'; refresh(); });
    if (await p.evaluate(() => LINKS.length) !== 1) out.push('a float switch named LS1 linked to the limit switches');
    await p.evaluate(() => { S.parts.find(q => q.t === 'fs_no').tag = 'FS1'; sel = new Set(); refresh(); });
    const scr = (x, y) => p.evaluate(([x, y]) => { const m = svg.getScreenCTM(); return [m.a * x + m.e, m.d * y + m.f]; }, [x, y]);
    const drag = async (a, b, dbl) => { const [x0, y0] = await scr(...a), [x1, y1] = await scr(...b); await p.mouse.move(x0, y0); await p.mouse.down(); await p.mouse.move(x1, y1, { steps: 8 }); await p.mouse.up(); await p.waitForTimeout(60); };
    const pts = () => p.evaluate(() => LINKS[0].pts);
    // straight down at first; dragged well past the switches, it steps out beside them
    let P = await pts(); if (P.length !== 2) out.push('not straight at first: ' + JSON.stringify(P));
    const mid = [P[0][0], (P[0][1] + P[1][1]) / 2];
    await drag(mid, [mid[0] + 160, mid[1]]);
    P = await pts(); if (P.length !== 6 || !(P[2][0] > P[0][0] + 100)) out.push('not stepped out: ' + JSON.stringify(P));
    // its upright dragged further across
    const up = [P[2][0], (P[2][1] + P[3][1]) / 2], x0 = P[2][0];
    await drag(up, [up[0] + 100, up[1]]);
    P = await pts(); if (!(P[2][0] >= x0 + 80)) out.push('upright not moved: ' + JSON.stringify(P));
    // the lower end taken round to the switch's left side, then slid up it (zoomed in, as the run beside the switch is short)
    await p.evaluate(() => { const m = svg.getScreenCTM(), P = LINKS[0].pts[LINKS[0].pts.length - 1]; zoomBy(3, m.a * P[0] + m.e, m.d * P[1] + m.f); });
    await p.waitForTimeout(500);
    await p.evaluate(() => { const L = LINKS[0]; selL = L.own.id; drawEd(); });
    const E = P[5]; const lo = await p.evaluate(() => { const b = linkBox(LINKS[0].b); return [b.x0, (b.y0 + b.y1) / 2]; });
    await drag(E, [lo[0] - 4, lo[1]]);
    let lk = await p.evaluate(() => LINKS[0].own.lk || {}); if (!lk.eb || lk.eb.s !== 'left') out.push('end not taken to the left: ' + JSON.stringify(lk));
    await p.waitForTimeout(500);   // (not a double-click)
    P = await pts(); const yE = P[P.length - 1][1], last = P[P.length - 2];
    await drag([(last[0] + P[P.length - 1][0]) / 2, yE], [(last[0] + P[P.length - 1][0]) / 2, yE + 20]);
    P = await pts(); if (!(P[P.length - 1][1] > yE)) out.push('side end not slid down: ' + yE + ' -> ' + P[P.length - 1][1]);
    // a double-click puts it back as drawn
    await p.waitForTimeout(500);
    const any = [(P[1][0] + P[2][0]) / 2, (P[1][1] + P[2][1]) / 2], [sx, sy] = await scr(...any);
    await p.mouse.dblclick(sx, sy); await p.waitForTimeout(80);
    if ((await pts()).length !== 2) out.push('double-click did not put it back: ' + JSON.stringify(await pts()));
    return out;
  });

  await check('The look (Dallas, 12 Nov 2026): blue accents, not gold; Circuit Builder icons on the parts buttons; CR, TR and M in the menus; chevron boxes for lines in', async p => {
    const out = [];
    const acc = await p.evaluate(() => [getComputedStyle(document.querySelector('[data-tool="select"]')).outlineColor, getComputedStyle(document.documentElement).getPropertyValue('--acc').trim()]);
    if (acc[1].toLowerCase() !== '#4a9bff' || !/74, 155, 255/.test(acc[0])) out.push('accent: ' + acc.join(' | '));
    if (await p.evaluate(() => document.querySelectorAll('.rb[data-menu] .cat-ico').length) !== 7) out.push('icons on the parts buttons: ' + await p.evaluate(() => document.querySelectorAll('.rb[data-menu] .cat-ico').length));
    const marks = await p.evaluate(() => ['coil', 'tmr_on', 'tmr_off', 'motor', 'pl'].map(t => (document.querySelector(`#sym-menus [data-t="${t}"] svg text, #palette [data-t="${t}"] svg text`) || {}).textContent || ''));
    if (marks.join() !== 'CR,TR,TR,M,') out.push('CR / TR / M: ' + marks.join());
    await p.evaluate(() => { loadDoc(template('starter')); refresh(true); });
    const chev = await p.evaluate(() => [...svg.querySelectorAll('g[transform*="rotate"] rect[rx="7"]')].length);
    if (chev < 3) out.push('chevron boxes on the starter sheet: ' + chev);
    if (await p.evaluate(() => /<path d="M[^"]*Z" fill="#000" stroke="#000"/.test(svg.innerHTML))) out.push('an arrowhead is still drawn');
    return out;
  });

  await check('Grid (Dallas, 12 Nov 2026): Dots, Lines or None; Fine, Standard or Coarse; light to dark; kept in this browser. Snap off: a note goes anywhere, but parts still snap', async p => {
    const out = [];
    const under = () => p.evaluate(() => svg.querySelector('#ed-under').innerHTML);
    if (!/<circle/.test(await under())) out.push('dots not the default');
    await p.click('#grid-btn'); if (await p.evaluate(() => $('grid-menu').hidden)) out.push('menu did not open');
    await p.click('#grid-menu [data-v="lines"]'); if (!/<path d="M0 0H40/.test(await under())) out.push('lines: ' + (await under()).slice(0, 120));
    await p.click('#grid-menu [data-v="coarse"]'); if (!/width="100"/.test(await under())) out.push('coarse spacing');
    await p.click('#grid-menu [data-v="none"]'); if ((await under()).trim()) out.push('none still draws');
    await p.click('#grid-menu [data-v="dots"]'); await p.click('#grid-menu [data-v="fine"]');
    await p.evaluate(() => { $('grid-str').value = 90; $('grid-str').dispatchEvent(new Event('input')); });
    const dark = await p.evaluate(() => gridCol());
    if (!/^#[0-9a-f]{6}$/.test(dark) || parseInt(dark.slice(1, 3), 16) > 0x90) out.push('strength: ' + dark);
    if (await p.evaluate(() => $('grid-btn').textContent) !== 'Grid: Dots ▾') out.push('button: ' + await p.evaluate(() => $('grid-btn').textContent));
    await p.keyboard.press('Escape'); if (!(await p.evaluate(() => $('grid-menu').hidden))) out.push('Esc did not close it');
    await p.reload(); await p.waitForTimeout(300);
    if (await p.evaluate(() => [GRID.style, GRID.space, GRID.strength].join()) !== 'dots,fine,90') out.push('not kept: ' + await p.evaluate(() => JSON.stringify(GRID)));
    // snap off: a note put down off the grid stays there; a part still snaps
    await p.evaluate(() => setGrid('snap', false));
    const [nx, ny] = await p.evaluate(() => { const m = svg.getScreenCTM(); return [m.a * 513 + m.e, m.d * 707 + m.f]; });
    await p.click('[data-tool="note"]'); await p.mouse.click(nx, ny); await p.waitForTimeout(60);
    const nt = await p.evaluate(() => { const t = S.texts[S.texts.length - 1]; return [t.x, t.y]; });
    if (nt[0] % 20 === 0 && nt[1] % 20 === 0) out.push('note snapped with Snap off: ' + nt);
    const g = await p.evaluate(() => { placing = { t: 'coil' }; const g = ghostPart([513, 707]); placing = null; return g; }); if (g.x % 20 || g.y % 20) out.push('a part did not snap: ' + g.x + ',' + g.y);
    await p.evaluate(() => setGrid('snap', true));
    return out;
  });

  await check('Parts list (Dallas, 12 Nov 2026): a header for each kind in its colour, opening and closing; kinds with several parts in groups that open and close; what is open is kept', async p => {
    const out = [];
    const st = () => p.evaluate(() => [...document.querySelectorAll('#palette .pcat')].map(c => c.dataset.cat + (c.querySelector('.pbody').hidden ? '-' : '+')).join(' '));
    if (await st() !== 'Buttons+ Switches- Outputs- Contacts- Protection- Power- Continuation-') out.push('at first: ' + await st());
    await p.click('[data-cat="Switches"] .phd');
    const ls = '[data-sub="Switches/Limit Switches"]';
    if (await p.evaluate(ls => !document.querySelector(ls + ' .pg').hidden, ls)) out.push('Limit Switches open before clicked');
    await p.click(ls + ' .shd');
    if (!(await p.locator('.pt[data-t="ls_no"]').isVisible())) out.push('NO Limit Switch not in sight after opening its group');
    await p.click('[data-cat="Buttons"] .phd');
    await p.reload(); await p.waitForTimeout(300);
    if (await st() !== 'Buttons- Switches+ Outputs- Contacts- Protection- Power- Continuation-' || !(await p.locator('.pt[data-t="ls_no"]').isVisible())) out.push('not kept: ' + await st());
    const cols = await p.evaluate(() => [...document.querySelectorAll('#palette .pcat')].map(c => getComputedStyle(c).getPropertyValue('--c').trim()).join());
    if (cols !== '#E06C75,#E39B5B,#DDBF5E,#5FB97C,#5FA3E6,#A48BDB,#D47BB6') out.push('the kinds\' colours, the toned-down rainbow in order: ' + cols);
    // (option B: the header grey with the colour on its left edge; the ribbon icons grey with a bar in the colour)
    const hd = await p.evaluate(() => { const c = document.querySelector('#palette .pcat'), h = c.querySelector('.phd'); return [getComputedStyle(h).backgroundColor, getComputedStyle(c).borderLeftColor].join(); });
    if (hd !== 'rgb(43, 47, 52),rgb(224, 108, 117)') out.push('Buttons header not grey with a red edge: ' + hd);
    const ic = await p.evaluate(() => { const i = document.querySelector('.rb[data-menu="Buttons"] .cat-ico'); return getComputedStyle(i).boxShadow + ' | ' + /#E06C75/i.test(i.innerHTML); });
    if (!/224, 108, 117/.test(ic) || / true$/.test(ic)) out.push('Buttons icon not grey with a red bar: ' + ic);
    return out;
  });

  await check('Dallas\'s new symbols (15 Nov 2026): Ground (Power; one terminal at its top, no tag, wires to it) and his Motor (circle 80 across its leads, leads still a line apart at the same ends)', async p => {
    const out = [];
    const r = await p.evaluate(() => { loadDoc(template('blank')); refresh(true);
      const r1 = S.parts.find(q => q.t === 'rail' && q.label === 'L1');
      startPlacing('gnd'); putDown([r1.x + 400, r1.y0 + 400], false); const g = S.parts.at(-1);
      addWire(S, [[r1.x, g.y - 40], [g.x, g.y - 40]]); refresh(true);
      return { t: g.t, tag: g.tag, cat: LIB.gnd.cat, terms: termsOf('gnd'), sym: PSYM.Ground.b, inMenu: !!document.querySelector('#sym-menus [data-t="gnd"]'),
        motor: [PSYM.Motor.b, JSON.stringify(PSYM['Motor Leads'].t)] }; });
    if (r.t !== 'gnd' || r.tag !== '' || r.cat !== 'Power' || JSON.stringify(r.terms) !== '[[0,-40]]') out.push(JSON.stringify(r).slice(0, 200));
    if (!/M0 -40V-8M-30 -8H30M-20 8H20M-10 24H10/.test(r.sym)) out.push('ground drawing: ' + r.sym);
    if (!r.inMenu) out.push('Ground not in the Power menu');
    if (!/r="80"/.test(r.motor[0]) || r.motor[1] !== '[[-140,-120],[-140,0],[-140,120]]') out.push('motor: ' + r.motor);
    return out;
  });

  // ---- O³ link (Dallas, 16 Nov 2026): Circuit Builder and Print Builder open each other's work
  const SEAL = {"app":"order-of-operations-circuit-builder","v":1,"name":"Seal In","w":880,"parts":[["btn",120,200,"D",1,0,"FF9600"],["btn",300,200,"A",0,0,"FF0032"],["con",300,300,"X",0,1,""],["coil",700,200,"X",0,1,"FFDC00"]],"wires":[[0,200,80,200],[160,200,260,200],[340,200,640,200],[760,200,880,200],[220,300,260,300],[340,300,380,300],[220,200,220,300],[380,200,380,300]]};

  await check('Check Print (Dallas, 19 Nov 2026): two symbols on top of each other, a wire through a symbol, and a wire over a junction it isn\'t joined to are each found and ringed; the templates have none', async p => {
    return p.evaluate(() => { const out = [], W = /drawn on top of each other|runs through|runs over a junction/;
      for (const t of ['blank', 'starter']) { loadDoc(withDrawnBy(template(t))); refresh(true); const w = checkPrint().filter(i => W.test(i.title)); if (w.length) out.push(t + ' template: ' + w.map(i => i.title).join('; ')); }
      loadDoc(withDrawnBy(template('blank'))); const s = doc.sheets[0];
      addPart(s, 'pb_no', 600, 600); addPart(s, 'pb_no', 620, 600); addPart(s, 'coil', 600, 900);
      const nd = (x, y) => { const n = { id: uid('n'), x, y }; s.nodes.push(n); return n.id; };
      s.wires.push({ id: uid('w'), a: { n: nd(400, 900) }, b: { n: nd(800, 900) }, pts: [] });
      nd(600, 1200); s.wires.push({ id: uid('w'), a: { n: nd(400, 1200) }, b: { n: nd(800, 1200) }, pts: [] });
      refresh(true); const got = checkPrint();
      for (const [re, what] of [[/drawn on top of each other/, 'two buttons on each other'], [/runs through Coil|runs through CR|runs through/, 'a wire through the coil'], [/runs over a junction/, 'a wire over a junction']]) {
        const i = got.find(i => re.test(i.title)); if (!i) out.push('not found: ' + what); else if (!i.at.length) out.push('not ringed: ' + what); }
      if (got.some(i => /Nothing drawn on top/.test(i.title))) out.push('still says nothing is drawn on top of anything');
      return out; });
  });
  await check('Dashed links (Dallas, 19 Nov 2026): a link between a button\'s blocks steps around a symbol in its way instead of running through it; with nothing in the way it stays straight', async p => {
    return p.evaluate(() => { const out = [];
      const run = mid => { loadDoc(withDrawnBy(template('blank'))); const s = doc.sheets[0];
        const a = addPart(s, 'pb_no', 600, 600), b = addPart(s, 'pb_nc', 600, 1000); a.tag = b.tag = 'PB-A'; if (mid) addPart(s, 'coil', 600, 800);
        refresh(true); const L = LINKS.find(l => (l.a === a || l.a.id === a.id) && (l.b === b || l.b.id === b.id) || (l.a.id === b.id && l.b.id === a.id)); return [L, s]; };
      let [L] = run(false); if (!L) return ['no link drawn between the blocks'];
      if (L.pts.length !== 2) out.push('with nothing in the way the link is not straight: ' + JSON.stringify(L.pts));
      let s; [L, s] = run(true); if (!L) return ['no link drawn with a coil between'];
      const c = s.parts.find(q => q.t === 'coil'), o = linkBox(c);
      const thru = L.pts.slice(1).some((q, i) => { const a = L.pts[i]; return Math.max(a[0], q[0]) > o.x0 + 2 && Math.min(a[0], q[0]) < o.x1 - 2 && Math.max(a[1], q[1]) > o.y0 + 2 && Math.min(a[1], q[1]) < o.y1 - 2; });
      if (thru) out.push('the link runs through the coil: ' + JSON.stringify(L.pts));
      return out; });
  });
  await check('Safe open (Dallas, 19 Nov 2026): a saved sheet given by its id (or out of range) opens on that sheet or sheet 1, never frozen; a file with a broken part, junction or wire is refused with the reason and the open print kept', async p => {
    return p.evaluate(() => { const out = [], base = () => JSON.parse(JSON.stringify(template('starter')));
      for (const [cur, want] of [[0, 0], [base().sheets[0].id, 0], ['zz', 0], [7, 0], [-1, 0], [null, 0]]) { const d = base(); d.cur = cur;
        try { loadDoc(d); refresh(true); if (doc.cur !== want || S !== doc.sheets[want]) out.push('cur ' + JSON.stringify(cur) + ': on sheet ' + doc.cur); } catch (e) { out.push('cur ' + JSON.stringify(cur) + ': ' + e.message); } }
      const before = doc;
      for (const [name, spoil] of [['part with no place', d => { d.sheets[0].parts[0].x = 'a'; }], ['junction with no place', d => { d.sheets[0].nodes.push({ id: 'nz' }); }],
        ['wire with a bad bend', d => { d.sheets[0].wires.push({ id: 'wz', a: { n: 'x' }, b: { n: 'y' }, pts: [[1]] }); }], ['parts not a list', d => { d.sheets[0].parts = {}; }], ['no sheet', d => { d.sheets[0] = null; }]]) {
        const d = base(); spoil(d); let ok = false; try { loadDoc(d); } catch (e) { ok = /^sheet 1: /.test(e.message); }
        if (!ok) out.push(name + ': not refused with a reason'); if (doc !== before) out.push(name + ': the open print was replaced'); }
      return out; });
  });
  await check('O³ link: the symbol table shared with Circuit Builder (its stand-ins) matches Print Builder\'s own: each part\'s symbol, and the drawings of those Circuit Builder lacks', async p => {
    return p.evaluate(() => { const out = [];
      for (const [t, v] of Object.entries(LIB)) if (v.sym && LINK_PB_SYMN[t] !== v.sym) out.push(t + ': ' + LINK_PB_SYMN[t] + ' (want ' + v.sym + ')');
      for (const [n, v] of Object.entries(LINK_PB_PSYM)) if (JSON.stringify(PSYM[n]) !== JSON.stringify(v)) out.push(n + ': drawn differently');
      return out; });
  });
  await check('O³ link: the terminal table shared with Circuit Builder matches where Print Builder\'s parts really join (every symbol)', async p => {
    return p.evaluate(() => Object.keys(LIB).filter(t => t !== 'rail').flatMap(t => { const q = { id: 'q', t, x: 0, y: 0, rot: 0 }; const got = JSON.stringify(termsOf(t).map((_, i) => termPos(q, i))), want = JSON.stringify(LINK_PB_TERMS[t] || null); return got === want ? [] : [t + ': table ' + want + ', Print Builder ' + got]; }));
  });

  await check('O³ link: Open takes a circuit saved in Circuit Builder and draws it as a print: L1 and L2 rails, its parts tagged, every wire joined, a note of what was kept, and the rungs spread out', async p => {
    const out = [];
    await p.evaluate(async d => { await openFile(new File([JSON.stringify(d)], 'Seal In.json')); }, SEAL);
    const r = await p.evaluate(() => [$('link-dlg').open, fileName(), S.parts.map(q => q.t + ':' + (q.tag || q.label)).sort().join(' '), ISSUES.filter(i => i.sev === 'e').map(i => i.title).join('; '), [...new Set(S.parts.filter(q => q.t !== 'rail').map(q => q.y))].sort((a, b) => a - b).join(), !!doc.link]);
    if (!r[0]) out.push('no note on arriving');
    if (r[1] !== 'Seal In') out.push('title: ' + r[1]);
    if (r[2] !== 'coil:X con_no:X pb_nc:PB-D pb_no:PB-A rail:L1 rail:L2') out.push('parts: ' + r[2]);   // (tagged as Circuit Builder's own prints are (Dallas, 19 Nov 2026))
    if (r[3]) out.push('Check Print: ' + r[3]);
    const ys = r[4].split(',').map(Number); if (ys.length !== 2 || ys[1] - ys[0] < 160) out.push('rung and branch rows: ' + r[4]);
    if (!r[5]) out.push('the circuit is not kept with the print');
    return out;
  });

  await check('Export (Dallas, 19 Nov 2026): the Export button opens a window with Circuit Builder in it (its icon, what it does); its button hands the print over in a new tab and closes the window', async p => {
    const out = [];
    const h = await p.evaluate(() => { let url = null; const k0 = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (/from=link/.test(this.href)) url = this.target === '_blank' && this.rel === 'noopener' ? this.getAttribute('href') : 'not a new-tab noopener link: ' + this.href; else k0.call(this); }; $('export-btn').click(); const d = $('export-dlg'), opened = d.open;
      const card = d.querySelector('.xcard'), icon = card && card.querySelector('img').getAttribute('src'), txt = card ? card.textContent : '';
      $('export-cb').click(); const s = JSON.parse(localStorage.getItem('o3-link:handoff')); return [opened, /^data:image\/svg\+xml,/.test(icon || ''), /Circuit Builder/.test(txt), url, s && s.kind, d.open]; });
    if (!h[0]) out.push('the window did not open');
    if (!h[1] || !h[2]) out.push('the Circuit Builder card: icon ' + h[1] + ', named ' + h[2]);
    if (!/Circuit_Builder\.html\?from=link$/.test(h[3] || '')) out.push('opens: ' + h[3]);
    if (h[4] !== 'print') out.push('handed over: ' + h[4]);
    if (h[5]) out.push('the window stayed open');
    return out;
  });
  await check('O³ link: Save ▾ → Open in Circuit Builder hands the print over in a new tab; a page opened for a circuit draws it, once', async p => {
    const out = [];
    const h = await p.evaluate(() => { let url = null; const k0 = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (/from=link/.test(this.href)) url = this.target === '_blank' && this.rel === 'noopener' ? this.getAttribute('href') : 'not a new-tab noopener link: ' + this.href; else k0.call(this); }; $('save-more').click(); const shown = !$('save-menu').hidden && !!$('open-cb-btn'); $('open-cb-btn').click(); const s = JSON.parse(localStorage.getItem('o3-link:handoff')); return [url, shown, s && s.kind, s && s.data.kind, $('save-menu').hidden]; });
    if (!/Circuit_Builder\.html\?from=link$/.test(h[0] || '')) out.push('opens: ' + h[0]);
    if (!h[1]) out.push('not in the Save menu');
    if (h[2] !== 'print' || h[3] !== 'o3-print') out.push('handed over: ' + h.slice(2, 4));
    if (!h[4]) out.push('the menu stayed open');
    await p.evaluate(d => localStorage.setItem('o3-link:handoff', JSON.stringify({ kind: 'circuit', t: Date.now(), data: d })), SEAL);
    await p.goto(PAGE + '?from=link'); await p.waitForTimeout(400);
    const g = await p.evaluate(() => [$('link-dlg').open, S.parts.filter(q => q.t === 'coil').length, localStorage.getItem('o3-link:handoff'), location.search]);
    if (!g[0] || g[1] !== 1) out.push('opened for a circuit: ' + g.slice(0, 2));
    if (g[2]) out.push('the hand-over was left in storage');
    if (g[3]) out.push('the address still says ' + g[3]);
    await p.reload(); await p.waitForTimeout(300);
    if (await p.evaluate(() => $('link-dlg').open)) out.push('drawn again on reload');
    return out;
  });

  await check('Tooltips follow the O³ style (Dallas, 3 Dec 2026): the name on its own line, shown in bold, then the description', async p => {
    const out = [];
    // (the parts list shows each part's name alone, and the license link its title: not descriptions)
    const tips = await p.evaluate(() => [...document.querySelectorAll('[title], [data-tip]')].filter(e => !e.closest('a[href]') && !(e.closest('#palette') && e.id !== 'pal-hide') && !e.closest('.pr-page'))
      .map(e => [e.id || e.className, e.dataset.kbT !== undefined ? e.dataset.kbT : e.getAttribute('title') || e.dataset.tip || '']).filter(x => x[1]));
    if (tips.length < 35) out.push('only ' + tips.length + ' tooltips found');
    for (const [w, t] of tips) { const q = tipProblem(t); if (q) out.push(w + ': ' + q + ': ' + t.slice(0, 70).replace(/\n/g, ' / ')); }
    await p.hover('#undo-btn'); await p.waitForTimeout(600);
    const r = await p.evaluate(() => { const t = document.getElementById('ftip'), b = t.querySelector('.tipname'); return [t.hidden, b && b.textContent, b && +getComputedStyle(b).fontWeight, getComputedStyle(t).whiteSpace, t.textContent]; });
    if (r[0] || r[1] !== 'Undo:' || !(r[2] >= 700)) out.push('the name is not shown in bold: ' + JSON.stringify(r.slice(0, 3)));
    if (r[3] !== 'pre-line' || !/^Undo:\nReverse the last change\./.test(r[4])) out.push('the lines are not kept: ' + JSON.stringify(r.slice(3)));
    return out;
  });
  await b.close();
  console.log(`\n${passed} of ${passed + failed} checks passed.`);
  process.exit(failed ? 1 : 0);
})();
