// toolbar parts: drag one onto the panel, or click it to put it in a free spot there (see placeFree)
document.querySelectorAll('.tool[data-part]').forEach(b => {
  const kind = b.dataset.part;
  b.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !editing) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY; let moved = false, ghost = null;
    const sample = kind === 'coil' ? { t: 'coil', L: '?', color: '#FFDC00' } : kind.startsWith('timer') ? { t: 'coil', L: '?', color: '#FFDC00', delay: 5, tof: kind === 'timer-off' } : kind === 'lamp' ? { t: 'lamp', L: '', color: '#00B050' } : kind === 'sol' ? { t: 'sol', L: '?', color: SOL_COL } : kind === 'htr' ? { t: 'htr', L: '?', color: HTR_COL } : kind === 'jmp' ? { t: 'jmp', L: '?' } : kind === 'xfm' ? { t: 'xfm', L: '?' } : kind.startsWith('con') ? { t: 'con', L: '?', nc: kind.startsWith('con-nc') } : kind === 'sel' ? { t: 'sel', L: '?', n: 3, closedIn: [0], pos: 1, color: '#0070C0' } : kind.startsWith('src-') ? { t: kind.slice(4), L: '' } : kind.startsWith('psw') ? { t: 'psw', L: '?', nc: kind === 'psw-nc', color: PSW_COL } : kind.startsWith('fsw') ? { t: 'fsw', L: '?', nc: kind === 'fsw-nc', color: FSW_COL } : kind.startsWith('tsw') ? { t: 'tsw', L: '?', nc: kind.startsWith('tsw-nc'), low: kind.endsWith('l'), color: TSW_COL } : kind.startsWith('prx') ? { t: 'lsw', prox: true, L: '?', nc: kind === 'prx-nc', color: PRX_COL } : kind.startsWith('lsw') ? { t: 'lsw', L: '?', nc: kind === 'lsw-nc' || kind === 'lsw-nch', held: kind.endsWith('h'), color: LSW_COL } : kind.startsWith('ph-') ? { t: 'ph', L: kind.slice(3) } : ['dsc', 'fus', 'fu1', 'mst', 'olh', 'mtr', 'mt1'].includes(kind) ? { t: kind, L: kind === 'mst' ? 'M' : '?' } : kind === 'olc' ? { t: 'olc', L: '?', nc: true } : kind === 'btn-estop' ? { t: 'btn', L: '?', nc: true, maint: true, estop: true, color: ESTOP_COL } : { t: 'btn', L: '?', nc: kind.startsWith('btn-nc'), color: '#9a9a9a' };
    const mv = ev => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) { moved = true; closeMenus(); ghost = document.createElement('div'); ghost.className = 'ghost'; ghost.innerHTML = b.innerHTML; document.body.append(ghost); document.body.classList.add('dragging'); }
      if (!moved) return;
      ghost.style.left = ev.clientX + 'px'; ghost.style.top = ev.clientY + 'px';
      const r = pt(ev), box = svg.getBoundingClientRect();
      if (ev.clientY >= box.top && ev.clientY <= box.bottom && ev.clientX >= box.left && ev.clientX <= box.right) {
        const [x, y] = clampPart(r.x, r.y, sample.t);
        const T = WIDE(sample.t) ? 60 : 40, hits = [[x - T, y], [x + T, y]].filter(([a, c]) => connects(pointInfo(a, c)));
        preview = { part: { p: sample, x, y, bad: overlaps(null, x, y, sample.t) }, splice: !!spliceTarget(x, y, sample.t), hits }; drawPreview();
      } else { preview = null; view.overlay.innerHTML = ''; }
    };
    const up = ev => {
      document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up);
      if (moved) { ghost.remove(); document.body.classList.remove('dragging'); preview = null; view.overlay.innerHTML = '';
        const r = pt(ev), box = svg.getBoundingClientRect();
        if (ev.clientX >= box.left && ev.clientX <= box.right && ev.clientY >= box.top && ev.clientY <= box.bottom) { if (kind === 'ph-all') placeGroup(phAllGroup(), r.x, r.y); else placePart(kind, r.x, r.y); } }
      else { closeMenus(); setTool('select'); if (kind === 'ph-all') { placeFree('ph-1', phAllGroup()); say('Placed. Drag them where you want them.'); } else placeFree(kind); }   // (a click: it goes onto the panel, in a free spot)
    };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
  });
});
function setTool(t) {
  tool = t; closeMenus();
  document.querySelectorAll('.tool[data-tool], .tool[data-part]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.tool || b.dataset.part) === t)));
  svg.style.cursor = t === 'select' ? '' : 'crosshair';
  say(t !== 'select' && t !== 'wire' ? 'Click the panel to place it (or drag the tool onto the panel). Press Esc to cancel.' : '');
}
document.querySelectorAll('.tool[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
function del() {
  if (picDel()) return;
  if (!sel) return;
  snapshot();
  parts = parts.filter(q => !sel.parts.has(q.id));
  wires = wires.filter(w => !sel.wires.has(w.id));
  sel = null; draw();
}
document.getElementById('del').addEventListener('click', del);
document.getElementById('undo').addEventListener('click', undo);
document.getElementById('redo').addEventListener('click', redo);
document.getElementById('p-del').addEventListener('click', del);
document.getElementById('clear').addEventListener('click', () => { snapshot(); parts = []; wires = []; W_USER = null; sel = null; circuitName = ''; LINK_PRINT = null; CIRC_SPEED = null; startSpeed(); forgetFile(); draw(); });
document.addEventListener('keydown', e => {
  if (!editing || /SELECT|INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;   // (typing in a box, such as the Faults tab's work order: its keys are its own)
  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); del(); }
  else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'y' || e.shiftKey && e.key.toLowerCase() === 'z')) { e.preventDefault(); redo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
  else if (e.key === 'Escape') { setTool('select'); sel = null; draw(); }
});

/* ---------------- the ribbon ----------------
   Home while building (and the gold tab of the selected part), Simulation while running. Folded away, only the tabs
   show: pressing one opens the ribbon over the panel until you press somewhere else. */
function closeMenus() { document.body.classList.remove('ribbon-peek'); tpMenu(false); }
function showRibbon() {
  if (TS_MODE) return tsShowRibbon();   // (the Troubleshooter: its own tabs)
  const run = !editing, part = !run && selGroup().length > 0, tab = run ? 'run' : part && ribbonTab === 'part' ? 'part' : mainTab;
  const set = (id, shown, on) => { const b = document.getElementById(id); b.hidden = !shown; b.setAttribute('aria-pressed', String(on)); };
  set('rt-home', !run, tab === 'home'); set('rt-faults', !run, tab === 'faults'); set('rt-part', part, tab === 'part'); set('rt-run', run, tab === 'run');
  document.getElementById('toolbar').hidden = tab !== 'home';
  if (tab !== 'home') tpMenu(false);
  document.getElementById('editpanel').hidden = tab !== 'part';
  document.getElementById('faultbar').hidden = tab !== 'faults'; if (tab === 'faults') showFaults();
  document.getElementById('runbar').hidden = tab !== 'run';
}
for (const [id, t] of [['rt-home', 'home'], ['rt-faults', 'faults'], ['rt-part', 'part'], ['rt-run', 'run']])
  document.getElementById(id).addEventListener('click', () => {
    if (t !== 'run') ribbonTab = t;
    if (t === 'home' || t === 'faults') mainTab = t;
    if (document.body.classList.contains('ribbon-min') || document.body.classList.contains('fs')) document.body.classList.add('ribbon-peek');
    showRibbon();
  });
const RIBBON_KEY = 'oo-circuit-builder:ribbon-min';
function foldRibbon(min) {
  document.body.classList.toggle('ribbon-min', min); document.body.classList.remove('ribbon-peek');
  const b = document.getElementById('ribbon-toggle');
  b.setAttribute('aria-expanded', String(!min)); b.setAttribute('aria-label', min ? 'Pin the ribbon open' : 'Collapse the ribbon');
  b.dataset.tip = min ? 'Pin Ribbon:\nKeep the ribbon open.' : 'Collapse Ribbon:\nCollapse the ribbon. The tabs remain visible.';
  b.classList.toggle('down', min);
  try { localStorage.setItem(RIBBON_KEY, min ? '1' : ''); } catch (_) {}
  if (fit(editing)) { if (editing) fitView(); }
  draw();
}
document.getElementById('ribbon-toggle').addEventListener('click', () => foldRibbon(!document.body.classList.contains('ribbon-min')));
try { if (localStorage.getItem(RIBBON_KEY) === '1') { document.body.classList.add('ribbon-min'); const b = document.getElementById('ribbon-toggle'); b.setAttribute('aria-expanded', 'false'); b.classList.add('down'); b.dataset.tip = 'Pin Ribbon:\nKeep the ribbon open.'; b.setAttribute('aria-label', 'Pin the ribbon open'); } } catch (_) {}
document.addEventListener('pointerdown', e => { if (!e.target.closest('#ribbon, .tp-menu')) closeMenus(); }, true);   // (Bars, Boxes and the source colour in the Power menu keep it open)
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeMenus(); });
/* ---------------- pop-up descriptions ----------------
   Anything with a data-tip shows it in one floating box while the pointer rests on it (or it has the keyboard focus):
   below it, or above it when there is no room below, always inside the window, above the ribbon and the panel. */
const tipBox = document.createElement('div'); tipBox.className = 'tipbox'; tipBox.setAttribute('role', 'tooltip'); tipBox.hidden = true; document.body.append(tipBox);
let tipFor = null, tipTimer = 0;
/* A tooltip reads "Name:" on its first line, then the description (O³ tooltip style, 3 Dec 2026): the name is drawn in bold,
   and the line breaks in the description are kept. A tooltip without that first line is shown as it is. */
function fillTip(box, t) {
  box.textContent = ''; const m = /^([^\n]*:)\n([\s\S]*)$/.exec(t || '');
  if (!m) { box.textContent = t || ''; return; }
  const b = document.createElement('b'); b.className = 'tipname'; b.textContent = m[1]; box.append(b, document.createTextNode('\n' + m[2]));
}
function showTip(el) {
  tipFor = el; fillTip(tipBox, el.dataset.tip); tipBox.hidden = false;
  const r = el.getBoundingClientRect(), b = tipBox.getBoundingClientRect(), vw = document.documentElement.clientWidth, vh = window.innerHeight, gap = 8;
  let x = Math.min(Math.max(8, r.left), vw - b.width - 8), y = r.bottom + gap;
  if (y + b.height > vh - 8) y = Math.max(8, r.top - gap - b.height);
  tipBox.style.left = x + 'px'; tipBox.style.top = y + 'px';
}
function hideTip() { clearTimeout(tipTimer); tipFor = null; tipBox.hidden = true; }
document.addEventListener('pointerover', e => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if (el === tipFor) return;
  hideTip();
  if (!el || e.pointerType === 'touch' || document.body.classList.contains('dragging') || !el.dataset.tip) return;
  tipFor = el; tipTimer = setTimeout(() => { if (el.isConnected && tipFor === el) showTip(el); }, 350);
});
document.addEventListener('pointerout', e => { if (tipFor || tipTimer) { const to = e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-tip]'); if (to !== tipFor) hideTip(); } });
document.addEventListener('pointerdown', hideTip, true);
document.addEventListener('focusin', e => { const el = e.target.closest && e.target.closest('[data-tip]'); if (el && el.matches(':focus-visible')) showTip(el); else hideTip(); });
document.addEventListener('focusout', hideTip);
window.addEventListener('scroll', hideTip, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });

/* ---------------- power: the L1 and L2 bars, or supply boxes ----------------
   Each circuit is powered one way or the other (kept with it). With boxes the bars go: wires no longer connect at
   the edges of the sheet, and the L1 Supply and L2 Return boxes on the Home tab feed it instead. */
function showPower() {
  document.querySelectorAll('[data-power]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.power === POWER)));
  { const d = document.getElementById('pw-def'), on = POWER === powerDefault(); d.disabled = on; d.textContent = on ? (barsOn() ? 'Bars' : 'Boxes') + ' Is the Default' : 'Set As Default'; }
  document.querySelectorAll('.src-tool').forEach(b => b.hidden = barsOn()); document.getElementById('supply-grp').hidden = barsOn();
  const pm = document.getElementById('pw-menu'); if (!pm.hidden) placeMenu(pm);   // (the Power menu is wider with the supply boxes in it)
  document.querySelectorAll('[data-src]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.src === SRC_COL)));
  // the voltage system: the one chosen ticked; a split-phase supply has no L3, and its phase list says so
  document.querySelectorAll('[data-vs]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.vs === VSYS)));
  document.getElementById('bt-tint').setAttribute('aria-pressed', String(TINT_OPS));
  { const sp = VSYS_LIST[VSYS].ph === 2, b3 = document.querySelector('[data-part="ph-3"]'), bn = document.querySelector('[data-part="ph-N"]'); if (b3) b3.hidden = sp; if (bn) bn.hidden = !vsNeu();   // (a three-wire delta: no neutral)
    const it = b3 && b3.closest('.tl-sub'); if (it) { it.querySelector('.tl-n').textContent = sp ? 'Split-Phase' : 'Three Phase'; it.querySelector('.tl-c').textContent = VSYS_LIST[VSYS].ph + (vsNeu() ? 1 : 0) + 1; } }
  PH_COL.forEach((c, i) => { document.documentElement.style.setProperty(`--ph${i + 1}`, c); document.documentElement.style.setProperty(`--ph${i + 1}l`, lighten(c, .45)); });
}
// the source's colour: a swatch for each (see SRC_PAL)
for (const [name, hex] of SRC_PAL) {
  const b = document.createElement('button');
  b.type = 'button'; b.dataset.src = hex; b.style.background = hex; b.setAttribute('aria-label', name + ' source'); b.title = name;
  b.addEventListener('click', () => { if (!editing || hex === SRC_COL) return; snapshot(); SRC_COL = hex; say(`Source color: ${name}.`); draw(); });
  document.getElementById('src-swatches').appendChild(b);
}
document.getElementById('bt-tint').addEventListener('click', () => {
  if (!editing) return; snapshot(); TINT_OPS = !TINT_OPS;
  say(TINT_OPS ? 'Buttons and switches give the current their color.' : 'Buttons and switches pass the current on in the color it comes in.'); draw();
});
document.querySelectorAll('[data-vs]').forEach(b => b.addEventListener('click', () => {
  if (b.dataset.vs === VSYS || !editing) return;
  snapshot(); VSYS = b.dataset.vs; PH_COL = [...VSYS_LIST[VSYS].col]; normalize();
  say(`Voltage system: ${VSYS_LIST[VSYS].name}.`); draw();
}));
document.getElementById('pw-def').addEventListener('click', () => { try { localStorage.setItem(POWER_KEY, POWER); } catch (_) {} say(`New circuits on this computer now start with ${barsOn() ? 'the L1 and L2 bars' : 'supply boxes'}.`); draw(); });
document.querySelectorAll('[data-power]').forEach(b => b.addEventListener('click', () => {
  if (b.dataset.power === POWER || !editing) return;
  snapshot(); POWER = b.dataset.power; normalize(); sel = null;
  say(barsOn() ? 'Powered by the L1 and L2 bars.' : 'Powered by supply boxes: place an L1 Supply and an L2 Return, and wire to their left, right or bottom.');
  fitView(); fit(true); draw();
}));

/* the menus laid out as Print Builder's are (Dallas, 20 Nov 2026): a list down the menu, one row for each kind of part (its
   picture and name); a kind with several parts, its row opens a list of them out to its side (on hover, or a click or tap).
   A kind with one part is that part's own row (and the supply boxes, shown only with Boxes, two rows of their own). Power's Bars, Boxes and source colour stay as they were, on top. The parts'
   buttons are the same buttons, moved: dragging or clicking one places it as before. */
function listMenus() {
  const row = b => { b.classList.remove('big'); b.classList.add('tl-row'); b.setAttribute('role', 'menuitem');
    const sp = b.querySelector('span'); if (!sp) return; sp.querySelectorAll('br').forEach(br => br.replaceWith(' ')); if (b.dataset.name) sp.textContent = b.dataset.name; };
  for (const box of document.querySelectorAll('.tp-menu')) {
    if (!box.querySelector(':scope > .rgrp')) continue;
    const list = document.createElement('div'); list.className = 'tl-list';
    for (const g of [...box.querySelectorAll(':scope > .rgrp')]) {
      const name = g.querySelector('.gname')?.textContent || '', stack = g.querySelector('.stack');
      if (stack) { const d = document.createElement('div'); d.className = 'tl-block'; d.append(stack); list.append(d); continue; }
      const bs = [...g.querySelectorAll('.tool[data-part]')];
      if (bs.length === 1 && !g.id) { row(bs[0]); list.append(bs[0]); continue; }
      if (g.id) { const d = document.createElement('div'); d.className = 'tl-flat'; d.id = g.id; for (const b of bs) { row(b); d.append(b); } list.append(d); continue; }   // (the supply boxes: their own rows, shown with Boxes)
      const it = document.createElement('div'); it.className = 'tl-sub'; if (g.id) it.id = g.id;
      const hd = document.createElement('button'); hd.type = 'button'; hd.className = 'tool tl-row tl-hd'; hd.setAttribute('aria-haspopup', 'menu');
      hd.innerHTML = (bs[0].querySelector('svg')?.outerHTML || '') + `<span class="tl-n"></span><span class="tl-c">${bs.length}</span><span class="tl-car" aria-hidden="true">▸</span>`;
      hd.querySelector('.tl-n').textContent = name;
      hd.addEventListener('click', () => { const on = !it.classList.contains('open'); for (const o of box.querySelectorAll('.tl-sub.open')) o.classList.remove('open'); it.classList.toggle('open', on); });
      it.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') for (const o of box.querySelectorAll('.tl-sub.open')) if (o !== it) o.classList.remove('open'); });
      const fly = document.createElement('div'); fly.className = 'tl-fly'; fly.setAttribute('role', 'menu'); fly.setAttribute('aria-label', name);
      for (const b of bs) { row(b); fly.append(b); }
      it.append(hd, fly); list.append(it);
    }
    box.textContent = ''; box.append(list); box.classList.add('tl');
  }
}
listMenus();
/* drop-down menus of parts (Buttons, Switches, Outputs, Contacts, Protection, Power): the button drops its parts down under it; picking one (or
   dragging it out onto the panel) places it, as from the ribbon, and closes the menu. A press anywhere else, or Esc,
   closes it too. */
function tpMenu(open, id) {
  for (const box of document.querySelectorAll('.tp-menu')) {
    const btn = document.querySelector(`[aria-controls="${box.id}"]`), on = open && box.id === id;
    if (box.hidden === !on) continue;
    box.hidden = !on; if (btn) btn.setAttribute('aria-expanded', String(on));
    if (on) placeMenu(box); else for (const o of box.querySelectorAll('.tl-sub.open')) o.classList.remove('open');
  }
}
// (under its button, kept inside the window)
function placeMenu(box) { const r = document.querySelector(`[aria-controls="${box.id}"]`).getBoundingClientRect(), w = box.offsetWidth; box.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px'; box.style.top = (r.bottom + 6) + 'px'; box.classList.toggle('flip', box.getBoundingClientRect().right + 280 > innerWidth); }   // (flip: its side lists open to the left, near the window's right edge)
document.querySelectorAll('[aria-controls]').forEach(b => { const id = b.getAttribute('aria-controls'); if (document.getElementById(id)?.classList.contains('tp-menu')) b.addEventListener('click', () => { if (editing) tpMenu(document.getElementById(id).hidden, id); }); });
document.addEventListener('pointerdown', e => { if (![...document.querySelectorAll('.tp-menu, [aria-controls]')].some(m => m.contains(e.target))) tpMenu(false); }, true);
document.addEventListener('keydown', e => { if (e.key === 'Escape') tpMenu(false); });
window.addEventListener('resize', () => tpMenu(false));

// a ribbon row with more on it than fits (a part's settings in a narrow window): the scroll wheel moves it sideways,
// and its cut-off end fades out, so it is plain there is more to see
for (const rp of document.querySelectorAll('.rpanel')) {
  const edges = () => { const over = rp.scrollWidth > rp.clientWidth + 1, l = over && rp.scrollLeft > 1, r = over && rp.scrollLeft < rp.scrollWidth - rp.clientWidth - 1;
    const m = (l ? 'l' : '') + (r ? 'r' : ''); if ((rp.dataset.more || '') !== m) { if (m) rp.dataset.more = m; else delete rp.dataset.more; } };
  rp.addEventListener('scroll', edges, { passive: true });
  rp.addEventListener('wheel', e => {
    if (rp.scrollWidth <= rp.clientWidth + 1 || Math.abs(e.deltaX) >= Math.abs(e.deltaY) || e.ctrlKey) return;
    rp.scrollLeft += e.deltaY; e.preventDefault();
  }, { passive: false });
  if (window.ResizeObserver) { const ro = new ResizeObserver(edges); ro.observe(rp); for (const c of rp.children) ro.observe(c); }
  new MutationObserver(edges).observe(rp, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  edges();
}

/* Each ribbon group's buttons centred across and down the group, its name along the bottom (Dallas, 15 Nov 2026: first
   in the Fault Finder, then here and in Print Builder): the group's controls go into one box (.ts-ctl) that fills the
   room above its name. The Home tab's groups (.rgrp) are centred by their style alone. */
function centreGroups(bar) {
  for (const g of bar.querySelectorAll(':scope > .tgroup, :scope > .row')) {
    if (g.classList.contains('ts-g')) continue;
    const box = document.createElement('div'); box.className = 'ts-ctl';
    for (const c of [...g.children]) if (!c.classList.contains('label')) box.appendChild(c);
    g.insertBefore(box, g.firstChild); g.classList.add('ts-g');
  }
}
for (const id of ['faultbar', 'runbar']) centreGroups(document.getElementById(id));
for (const b of document.querySelectorAll('#editpanel .props')) centreGroups(b);   // (the part's own tab: each setting centred above its name)
