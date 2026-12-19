// For each slider of the TV stand sample (#620): every sketch it feeds, that sketch's own 1D slice for the parameter
// (the other sliders at their defaults), found by stepping out from the default and bisecting on the solver's answer,
// and their intersection. Prints JSON; draws the picture.
// node tv-slices.mjs <root> [picture.svg]   (<root>: the repository, built)
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [root, out] = process.argv.slice(2);
const { solveSketch } = await import(pathToFileURL(resolve(root, 'packages/sketch/dist/index.js')).href);
const g = JSON.parse(readFileSync(resolve(root, 'editor/samples/support-tv-vivatech.graph.json'), 'utf8'));
// null when the sketch solves on its recorded signs with no check; otherwise why not
const why = (doc, p) => { let r; try { r = solveSketch(doc, { params: p }); } catch (e) { return 'refused: ' + (e.reason ?? e.message); }
  return r.status === 'solved' && r.checks.length === 0 ? null : r.status !== 'solved' ? r.status : r.checks[0].kind; };
const sliders = {}; let solves = 0; const t0 = performance.now();
for (const [id, n] of Object.entries(g.nodes)) if (n.type === 'number') sliders[id] = { label: n.label, value: n.in.value, feeds: [] };
for (const [id, n] of Object.entries(g.nodes)) {
  if (n.type !== 'sketch') continue;
  const doc = n.sketch, P = { ...(doc.params ?? {}) }, src = {};
  for (const k of Object.keys(P)) { const w = n.in?.[k]; if (typeof w === 'string' && w.startsWith('@') && sliders[w.slice(1)]) { src[k] = w.slice(1); P[k] = sliders[src[k]].value; } }
  if (why(doc, P)) continue;
  for (const k of Object.keys(src)) {
    const v0 = P[k];
    const side = (dir) => { let step = Math.max(Math.abs(v0) * 0.01, 0.01), lo = v0, hi = null, w = null;
      for (let i = 0; i < 40 && Math.abs(lo) < 1e4; i++) { const v = v0 + dir * step; const r = why(doc, { ...P, [k]: v }); solves++; if (r) { hi = v; w = r; break; } lo = v; step *= 1.6; }
      if (hi === null) return { edge: null, why: null };
      for (let i = 0; i < 60 && Math.abs(hi - lo) > 1e-7 * Math.max(1, Math.abs(v0)); i++) { const m = (lo + hi) / 2; const r = why(doc, { ...P, [k]: m }); solves++; if (r) { hi = m; w = r; } else lo = m; }
      return { edge: lo, why: w }; };
    const L = side(-1), H = side(1);
    sliders[src[k]].feeds.push({ sketch: id, param: k, lo: L.edge, loWhy: L.why, hi: H.edge, hiWhy: H.why }); } }
const ms = performance.now() - t0;
for (const s of Object.values(sliders)) {
  let lo = -Infinity, hi = Infinity, loBy = null, hiBy = null;
  for (const f of s.feeds) { if (f.lo !== null && f.lo > lo) { lo = f.lo; loBy = `${f.sketch}: ${f.loWhy}`; } if (f.hi !== null && f.hi < hi) { hi = f.hi; hiBy = `${f.sketch}: ${f.hiWhy}`; } }
  Object.assign(s, { lo, hi, loBy, hiBy, guess: [Math.min(0, s.value), Math.max(4 * s.value, 50)] }); }
console.log(JSON.stringify({ solves, ms: Math.round(ms), sliders }, null, 1));
if (out) {
  const rows = Object.entries(sliders), W = 1000, rowH = 34, top = 40, L = 190, BW = 330;
  const fmt = (v) => Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${top + rows.length * rowH + 50}" font-family="sans-serif" font-size="11">`;
  s += `<text x="10" y="18" font-size="13" font-weight="bold">TV stand: each slider's guessed range (grey) and where every sketch it feeds still solves (blue)</text>`;
  rows.forEach(([id, r], i) => {
    const y = top + i * rowH, [g0, g1] = r.guess, X = (v) => L + (Math.min(Math.max(v, g0), g1) - g0) / (g1 - g0) * BW;
    s += `<text x="10" y="${y + 13}">${r.label}</text><text x="10" y="${y + 26}" fill="#777" font-size="10">${id}, feeds ${r.feeds.length} sketch${r.feeds.length === 1 ? '' : 'es'}</text>`;
    s += `<rect x="${L}" y="${y + 5}" width="${BW}" height="12" fill="#ddd"/>`;
    if (r.feeds.length) s += `<rect x="${X(r.lo).toFixed(1)}" y="${y + 5}" width="${(X(r.hi) - X(r.lo)).toFixed(1)}" height="12" fill="#1f5fa8"/>`;
    s += `<line x1="${X(r.value)}" y1="${y + 1}" x2="${X(r.value)}" y2="${y + 21}" stroke="#000" stroke-width="2"/>`;
    s += `<text x="${L}" y="${y + 30}" fill="#777" font-size="9">${fmt(g0)}</text><text x="${L + BW}" y="${y + 30}" fill="#777" font-size="9" text-anchor="end">${fmt(g1)}</text>`;
    const end = (by) => by ? by.split(': ').slice(1).join(': ') : 'none';
    const txt = r.feeds.length ? `${isFinite(r.lo) ? fmt(r.lo) : '−∞'} to ${isFinite(r.hi) ? fmt(r.hi) : '∞'}: low end ${end(r.loBy)}, high end ${end(r.hiBy)}` : 'feeds no sketch: only the built solids can say (not computed here)';
    s += `<text x="${L + BW + 12}" y="${y + 15}">${txt}</text>`;
    if (r.feeds.length) s += `<text x="${L + BW + 12}" y="${y + 28}" fill="#777" font-size="9">${[...new Set([r.loBy, r.hiBy].filter(Boolean).map(t => t.split(': ')[0]))].join(', ')}</text>`; });
  s += `<text x="10" y="${top + rows.length * rowH + 20}" fill="#444">Black tick: the default. Each sketch's slice found by stepping out from the default and bisecting on the solver's answer (other sliders at their defaults);</text>`;
  s += `<text x="10" y="${top + rows.length * rowH + 36}" fill="#444">${solves} solves, ${(ms / 1000).toFixed(1)} s. Guessed range: 0 to max(4 × value, 50), the range Graph gives a sketch parameter today.</text></svg>`;
  writeFileSync(out, s); }
