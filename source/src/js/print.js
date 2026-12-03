/* =====================================================================
   Print: the circuit as a print, previewed, then the browser's print window (which can also save a PDF). Opened from
   Print on the quick access toolbar (or Ctrl+P). Since 3 Dec 2026 (Dallas: one print for both programs) it is the print
   Print Builder makes of the circuit, drawn by Print Builder's own code built in (PBKIT; see build.py and
   src/pbkit/kit-tail.js): the same sheets, symbols, spacing, wire numbers, title block and notes as Open in Print Builder.
   (The old print drawn here, printSheet, was taken out the same day.)
   ===================================================================== */
const PRINT_NAME_KEY = 'oo-circuit-builder:print-drawn-by';
/* ---------------- the preview, and printing ---------------- */
const printDlg = document.getElementById('print-dlg'), printHost = document.getElementById('print-host');
let printLand = false;
/* The preview shows the print Print Builder makes of the circuit (Dallas, 3 Dec 2026, one print for both programs): drawn by
   Print Builder's own code, built in (PBKIT, see build.py), from the circuit as Open in Print Builder hands it over (its
   Page Layout's breaks and orientation too). Rungs too long for letter portrait are drawn as chosen (Long rungs, shown only
   then; the choice is remembered), as Print Builder asks. */
const PRINT_LONG_KEY = 'oo-circuit-builder:print-long';
let printLong = 'tight';
try { const v = localStorage.getItem(PRINT_LONG_KEY); if (['land', 'tight', 'wrap', 'cont'].includes(v)) printLong = v; } catch (_) {}
let printPages = null;   // (the last print made: its pages' @page rules)
function printKit() { const by = document.getElementById('pd-name').value; return PBKIT.print(pbHand(), { by, long: printLong }); }
// (each page's drawing laid out to its room, as Print Builder does; the host shown off the screen while it is)
function fitPages(host) { const was = host.style.cssText; if (getComputedStyle(host).display === 'none') host.style.cssText = 'display:block;position:fixed;left:-30000px;top:0';
  for (const e of host.children) e.style.zoom = ''; for (const pg of host.querySelectorAll('.pr-page')) PBKIT.fitDraw(pg); host.style.cssText = was; }
function showPrint() {
  const s = printKit(); printPages = s.pageCSS; printLand = s.sheets.some(q => q[2]);
  const lf = document.getElementById('pd-long-f'); lf.hidden = !s.ask; document.getElementById('pd-long').value = printLong;
  const n = s.sheets.length, size = q => q[0] === 8.5 && q[1] === 11 ? 'letter' : `${q[0]} × ${q[1]} in`;
  document.getElementById('pd-count').textContent = `${n} ${[...new Set(s.sheets.map(size))].join(', ')} sheet${n > 1 ? 's' : ''}`;
  const view = document.getElementById('pd-view'), keep = [view.scrollLeft, view.scrollTop]; view.classList.add('pbk'); view.innerHTML = s.html; fitPages(view);
  // (each sheet scaled to the zoom chosen, or to fit the preview's height; more than one, they stack, and the preview scrolls)
  requestAnimationFrame(() => { applyPrintZoom(); view.scrollLeft = keep[0]; view.scrollTop = keep[1]; });
  return s;
}
document.getElementById('pd-long').addEventListener('change', e => { printLong = e.target.value; try { localStorage.setItem(PRINT_LONG_KEY, printLong); } catch (_) {} showPrint(); });
/* ---- zooming the preview: −, +, Fit (and the size, as a percentage of the real sheet), Ctrl + the wheel over the sheets, or
   Ctrl + plus, minus, 0; while zoomed in, the sheets can also be dragged about. Each time the preview opens, it fits. */
const PZ_STEPS = [.25, .33, .5, .67, .75, .9, 1, 1.25, 1.5, 2, 2.5, 3];
let printZoom = null;   // (null: fit)
const fitZoom = () => { const view = document.getElementById('pd-view'), pg = view.firstElementChild; if (!pg) return 1;
  const r = view.getBoundingClientRect(), z0 = parseFloat(pg.style.zoom) || 1; return Math.min((r.width - 32) / (pg.offsetWidth), (r.height - 32) / (pg.offsetHeight), 1.4); };
function applyPrintZoom() {
  const view = document.getElementById('pd-view'); for (const e of view.children) e.style.zoom = '';
  const z = printZoom ?? fitZoom(); for (const e of view.children) e.style.zoom = z.toFixed(3);
  document.getElementById('pz-level').textContent = Math.round(z * 100) + '%';
  document.getElementById('pz-fit').setAttribute('aria-pressed', String(printZoom == null));
  view.classList.toggle('zoomed', view.scrollWidth > view.clientWidth + 1 || view.scrollHeight > view.clientHeight + 1);
}
// (zoom to z, keeping the point under (cx, cy) on the screen where it is)
function zoomPrint(z, cx, cy) {
  const view = document.getElementById('pd-view'), r = view.getBoundingClientRect(), z0 = printZoom ?? fitZoom();
  z = Math.max(PZ_STEPS[0], Math.min(PZ_STEPS[PZ_STEPS.length - 1], z));
  if (cx == null) { cx = r.left + r.width / 2; cy = r.top + r.height / 2; }
  const ox = view.scrollLeft + cx - r.left, oy = view.scrollTop + cy - r.top;
  printZoom = z; applyPrintZoom();
  view.scrollLeft = ox * z / z0 - (cx - r.left); view.scrollTop = oy * z / z0 - (cy - r.top);
}
const stepZoom = (d, cx, cy) => { const z0 = printZoom ?? fitZoom(); const next = d > 0 ? PZ_STEPS.find(v => v > z0 + .001) : [...PZ_STEPS].reverse().find(v => v < z0 - .001); zoomPrint(next ?? z0, cx, cy); };
document.getElementById('pz-in').addEventListener('click', () => stepZoom(1));
document.getElementById('pz-out').addEventListener('click', () => stepZoom(-1));
document.getElementById('pz-fit').addEventListener('click', () => { printZoom = null; applyPrintZoom(); });
document.getElementById('pz-level').addEventListener('click', () => zoomPrint(1));   // (the percentage: the real size)
document.getElementById('pd-view').addEventListener('wheel', e => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); stepZoom(e.deltaY < 0 ? 1 : -1, e.clientX, e.clientY); }, { passive: false });
printDlg.addEventListener('keydown', e => { if (!(e.ctrlKey || e.metaKey) || e.target.tagName === 'INPUT') return;
  if (e.key === '=' || e.key === '+') { e.preventDefault(); stepZoom(1); } else if (e.key === '-') { e.preventDefault(); stepZoom(-1); } else if (e.key === '0') { e.preventDefault(); printZoom = null; applyPrintZoom(); } });
// (dragging the sheets about, when they are bigger than the preview)
{ const view = document.getElementById('pd-view'); let d = null;
  view.addEventListener('pointerdown', e => { if (e.button !== 0 || !view.classList.contains('zoomed')) return; d = [e.clientX, e.clientY, view.scrollLeft, view.scrollTop]; view.setPointerCapture(e.pointerId); view.classList.add('panning'); });
  view.addEventListener('pointermove', e => { if (!d) return; view.scrollLeft = d[2] - (e.clientX - d[0]); view.scrollTop = d[3] - (e.clientY - d[1]); });
  const up = () => { d = null; view.classList.remove('panning'); }; view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up); }
window.addEventListener('resize', () => { if (printDlg.open && printZoom == null) applyPrintZoom(); });
function openPrint() {
  if (!parts.length && !wires.length) { say('Nothing to print yet: build a circuit first.'); return; }
  closeMenus(); const box = document.getElementById('pd-name');
  try { box.value = localStorage.getItem(PRINT_NAME_KEY) ?? 'Student Name'; } catch (_) { box.value = 'Student Name'; }
  printZoom = null; printDlg.showModal(); showPrint();
}
document.getElementById('print-btn').addEventListener('click', openPrint);
// (a name typed in: only the title blocks drawn again, the print kept as it is laid out (a big circuit takes a while to lay out))
document.getElementById('pd-name').addEventListener('input', e => { try { localStorage.setItem(PRINT_NAME_KEY, e.target.value); } catch (_) {}
  const html = PBKIT.again(e.target.value); if (html == null) { showPrint(); return; } const view = document.getElementById('pd-view'), keep = [view.scrollLeft, view.scrollTop];
  view.innerHTML = html; fitPages(view); applyPrintZoom(); view.scrollLeft = keep[0]; view.scrollTop = keep[1]; });
document.getElementById('pd-close').addEventListener('click', () => printDlg.close());
document.getElementById('pd-print').addEventListener('click', () => {
  // (the sheets, alone, each on a page the right way round; the browser's print window can save them as a PDF too)
  // (the print in the preview, not laid out again)
  const html = PBKIT.again(document.getElementById('pd-name').value); printHost.classList.add('pbk'); printHost.innerHTML = html; fitPages(printHost);
  document.getElementById('print-page').textContent = printPages;
  printDlg.close(); setTimeout(() => window.print(), 30);
});
window.addEventListener('afterprint', () => { printHost.innerHTML = ''; });
// Ctrl+P: the diagram, not a printout of the builder's screen
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'p') { e.preventDefault(); if (!printDlg.open) openPrint(); } });
