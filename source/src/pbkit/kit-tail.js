/* =====================================================================
   The print kit's own part (Dallas, 3 Dec 2026, option 1: one print for both programs). Built into Circuit Builder
   inside one closure with Print Builder's own drawing of a print (print-builder/source/src/js: psym, symbols, model,
   nets, render; see build.py), so the Print button shows exactly the print Open in Print Builder makes.
   PBKIT.print(circuit, { long, by }) -> { html, sheets: [[width, height in inches, landscape]], ask, notes }
   ===================================================================== */
let A = null;
const isDrawnByK = f => /drawn\s*by/i.test(String(f.label || ''));
function kitPrint(d, o = {}) {
  const r = circuitToPrint(d, { uid, defaultTB, tidy, long: o.long || 'tight' });
  doc = r.doc; S = doc.sheets[0];
  if (o.by != null && doc.tb) for (const f of doc.tb.fields) if (isDrawnByK(f)) f.value = o.by;
  A = analyse();
  return { html: doc.sheets.map((s, k) => pageHTML(s, k, A)).join(''), sheets: doc.sheets.map(s => [...paperIn(s), !!s.land]), ask: !!r.ask, notes: r.notes,
    pageCSS: [...new Set(doc.sheets.map(s => paperIn(s).join('x')))].map(z => { const [w, h] = z.split('x'); return `@page ${pageName(w, h)} { size: ${w}in ${h}in; margin: 0; }`; }).join(' ') + ' @page { margin: 0; }' };
}
// (the same print again with another name in Drawn by: the circuit not laid out again)
function kitAgain(by) { if (!doc) return null; if (doc.tb) for (const f of doc.tb.fields) if (isDrawnByK(f)) f.value = by; return doc.sheets.map((s, k) => pageHTML(s, k, A)).join(''); }
// (the wire numbers on the last print made, for the tests)
const kitLabels = () => A ? [...new Set(A.label.values())] : [];
return { print: kitPrint, again: kitAgain, fitDraw, labels: kitLabels };
