// The owner's example of #350, "at x = 20, the angle a cannot exceed 45°", as a sketch: a triangle with |AB| = x
// (horizontal), |AC| = b = 10·√2 and the angle a at B. It samples (x, a) on a grid, asks the sketch solver at each point,
// compares with the closed form, and draws the picture.
// node ssa.mjs <root> [picture.svg]   (<root>: the repository, built)
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [root, out] = process.argv.slice(2);
const { solveSketch } = await import(pathToFileURL(resolve(root, 'packages/sketch/dist/index.js')).href);
const b = 10 * Math.SQRT2, R = Math.PI / 180;
const sketch = (C) => ({ sketch: 1, params: { x: 20, a: 30, b }, entities: [
    { id: 'A', kind: 'point', at: [0, 0] }, { id: 'B', kind: 'point', at: [20, 0] }, { id: 'C', kind: 'point', at: C },
    { id: 'ba', kind: 'segment', from: 'B', to: 'A' }, { id: 'bc', kind: 'segment', from: 'B', to: 'C' }, { id: 'ca', kind: 'segment', from: 'C', to: 'A' }],
  constraints: [{ kind: 'fixed', of: ['A'] }, { kind: 'horizontal', of: ['ba'] }, { id: 'x', kind: 'length', of: ['ba'], value: 'x' },
    { id: 'b', kind: 'length', of: ['ca'], value: 'b' }, { id: 'a', kind: 'angle', of: ['bc', 'ba'], value: 'a' }] });
// C = B + t·u, u = (−cos a, sin a); |AC| = b gives t = x cos a ± √(b² − x² sin² a): + is far from B (angle at C acute), − near.
const roots = (x, a) => { const d = b * b - (x * Math.sin(a * R)) ** 2; if (d < 0) return { far: null, near: null };
  const q = x * Math.cos(a * R), f = q + Math.sqrt(d), n = q - Math.sqrt(d); return { far: f > 1e-9 ? f : null, near: n > 1e-9 ? n : null }; };
const answer = (doc, x, a) => { const r = solveSketch(doc, { params: { x, a } }); if (r.status !== 'solved') return r.status;
  const t = Math.hypot(r.points.C[0] - x, r.points.C[1]), k = roots(x, a);
  return k.far !== null && Math.abs(t - k.far) < 1e-6 ? 'far' : k.near !== null && Math.abs(t - k.near) < 1e-6 ? 'near' : 'other'; };
const drawings = { far: [-3.66, 13.66], near: [13.66, 3.66] };
const counts = {}; const tGrid = performance.now();
for (const [want, C] of Object.entries(drawings)) {
  const doc = sketch(C); const c = counts[want] = {};
  for (let x = 10; x <= 30.0001; x += 0.5) for (let a = 1; a <= 89.0001; a += 1) {
    const got = answer(doc, x, a), inside = roots(x, a)[want] !== null;
    const k = `${inside ? 'inside' : 'outside'} the drawn branch's domain, ${got === want ? 'solved on it' : got === 'far' || got === 'near' ? 'solved on the other branch' : got}`;
    c[k] = (c[k] ?? 0) + 1; } }
const gridSeconds = (performance.now() - tGrid) / 1000;
// the edge at x = 20 by bisection on the solver's answer, timed (the grid above has warmed the code)
const far = sketch(drawings.far); let lo = 30, hi = 85, n = 0; const tB = performance.now();
while (hi - lo > 1e-10) { const m = (lo + hi) / 2; n++; if (answer(far, 20, m) === 'far') lo = m; else hi = m; }
const bisectionMs = performance.now() - tB;
// one solve inside the domain, timed over 400 solves
const tS = performance.now(); for (let i = 0; i < 400; i++) solveSketch(far, { params: { x: 20, a: 10 + i * 0.08 } });
const solveMs = (performance.now() - tS) / 400;
console.log(JSON.stringify({ counts, edgeAtX20: lo, closedForm: 45, solves: n, bisectionMs, solveMs, gridSolves: 2 * 41 * 89, gridSeconds }, null, 1));
if (out) {
  const W = 330, H = 260, L = 50, T = 34, PW = 260, PH = 190, X = (x) => L + (x - 10) / 20 * PW, Y = (a) => T + PH - a / 90 * PH;
  const col = { near: '#2f7d32', far: '#1f5fa8', flipped: '#e0a030', none: '#c9c9c9', jump: '#c62828' };
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${2 * W + 20} ${H + 80}" font-family="sans-serif" font-size="11">`;
  const panel = (ox, title, want) => { const doc = sketch(drawings[want]);
    let g = `<g transform="translate(${ox},0)"><text x="${L}" y="18" font-size="13" font-weight="bold">${title}</text>`;
    for (let x = 10; x <= 30.0001; x += 0.5) { let run = null;
      const flush = () => { if (run) g += `<rect x="${(X(x) - 3).toFixed(1)}" y="${(Y(run.a1) - 2.4).toFixed(1)}" width="6" height="${(Y(run.a0) - Y(run.a1) + 4.8).toFixed(1)}" fill="${run.c}"/>`; run = null; };
      for (let a = 1; a <= 89.0001; a += 1.5) { const got = answer(doc, x, a);
        const c = got === want ? col[want] : got === 'far' || got === 'near' || got === 'other' ? col.jump : got === 'flipped' ? col.flipped : col.none;
        if (run && run.c === c) run.a1 = a; else { flush(); run = { c, a0: a, a1: a }; } }
      flush(); }
    let p = ''; for (let a = Math.asin(b / 30) / R; a <= 89.99; a += 0.25) p += `${p ? 'L' : 'M'}${X(b / Math.sin(a * R)).toFixed(1)},${Y(a).toFixed(1)}`;
    g += `<path d="${p}" fill="none" stroke="#000" stroke-width="1.6"/>`;
    if (want === 'near') g += `<line x1="${X(b)}" y1="${Y(0)}" x2="${X(b)}" y2="${Y(90)}" stroke="#000" stroke-width="1.6" stroke-dasharray="4 3"/>`;
    g += `<rect x="${L}" y="${T}" width="${PW}" height="${PH}" fill="none" stroke="#555"/>`;
    for (const x of [10, 15, 20, 25, 30]) g += `<text x="${X(x)}" y="${T + PH + 14}" text-anchor="middle">${x}</text>`;
    for (const a of [0, 45, 90]) g += `<text x="${L - 6}" y="${Y(a) + 4}" text-anchor="end">${a}°</text>`;
    g += `<text x="${L + PW / 2}" y="${T + PH + 28}" text-anchor="middle">x = |AB| (mm)</text><text x="14" y="${T + PH / 2}" transform="rotate(-90 14 ${T + PH / 2})" text-anchor="middle">angle a at B</text>`;
    g += `<circle cx="${X(20)}" cy="${Y(45)}" r="3.5" fill="none" stroke="#000" stroke-width="1.5"/>`;
    // two sliders at once: (25, 40) fails, though a = 40 is inside a's slice at x = 20 and x = 25 inside x's slice at a = 30
    if (want === 'far') g += `<path d="M${X(25) - 4},${Y(40) - 4}L${X(25) + 4},${Y(40) + 4}M${X(25) - 4},${Y(40) + 4}L${X(25) + 4},${Y(40) - 4}" stroke="#000" stroke-width="1.8"/><text x="${X(25) + 6}" y="${Y(40) - 5}">(25, 40°)</text>`;
    return g + `</g>`; };
  s += panel(0, 'Drawn with C far from B (angle at C acute)', 'far') + panel(W + 20, 'Drawn with C near B (angle at C obtuse)', 'near');
  const lg = [['solved, on the drawn branch', col.far], ['solved, on the drawn branch', col.near], ['solved on the other branch, no error', col.jump], ['refused: flipped', col.flipped], ['refused: not converged', col.none]];
  let lx = 50, ly = 0, i = 0; s += `<g transform="translate(0,${H + 10})">`;
  for (const [t, c] of lg) { if (i++ === 3) { lx = 50; ly = 16; } s += `<rect x="${lx}" y="${ly}" width="10" height="10" fill="${c}"/><text x="${lx + 14}" y="${ly + 9}">${t}</text>`; lx += t.length * 5.6 + 34; }
  s += `<text x="50" y="44">|AC| = b = 14.142 mm. Black line: x·sin a = b (the circle touches the ray). Dashed: x = b. Circle: x = 20, a = 45°.</text>`;
  s += `<text x="50" y="60">Cross: x = 25, a = 40°, outside, although a = 40° is inside a's slice at x = 20 and x = 25 inside x's slice at a = 30°.</text></g></svg>`;
  writeFileSync(out, s); }
