// Workshop probe (#638): for each sketch of the TV stand fed by two or more sliders, and each pair of its slider
// parameters, the 2D domain on an N x N grid over today's guessed ranges, timed (a sketch that does not solve at its
// defaults is skipped); the most pieces a y-slice has, and how many x have a y-slice in two pieces or more; what "the nearest valid y" does when x moves with y held; and the largest box of independent ranges around
// the default (grown greedily, so not always the largest). Prints JSON.
// node probe2d.mjs <root> [N]   (<root>: the repository, built; N defaults to 61, the workshop used 41)
import { readFileSync } from 'node:fs'; import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const [root, Ns] = process.argv.slice(2); const N = +(Ns ?? 61);
const { solveSketch } = await import(pathToFileURL(resolve(root, 'packages/sketch/dist/index.js')).href);
const g = JSON.parse(readFileSync(resolve(root, 'editor/samples/support-tv-vivatech.graph.json'), 'utf8'));
const ok = (doc, p) => { try { const r = solveSketch(doc, { params: p }); return r.status === 'solved' && r.checks.length === 0; } catch { return false; } };
const sliders = {}; for (const [id, n] of Object.entries(g.nodes)) if (n.type === 'number') sliders[id] = n.in.value;
const out = [];
for (const [id, n] of Object.entries(g.nodes)) {
  if (n.type !== 'sketch') continue;
  const doc = n.sketch, P = { ...(doc.params ?? {}) }, src = [];
  for (const k of Object.keys(P)) { const w = n.in?.[k]; if (typeof w === 'string' && w.startsWith('@') && w.slice(1) in sliders) { src.push(k); P[k] = sliders[w.slice(1)]; } }
  if (src.length < 2 || !ok(doc, P)) continue;
  for (let a = 0; a < src.length; a++) for (let b = a + 1; b < src.length; b++) {
    const [kx, ky] = [src[a], src[b]], x0 = P[kx], y0 = P[ky];
    const rx = [Math.min(0, x0), Math.max(4 * x0, 50)], ry = [Math.min(0, y0), Math.max(4 * y0, 50)];
    const X = (i) => rx[0] + (rx[1] - rx[0]) * i / (N - 1), Y = (j) => ry[0] + (ry[1] - ry[0]) * j / (N - 1);
    const t0 = performance.now(), G = [];
    for (let i = 0; i < N; i++) { const row = []; for (let j = 0; j < N; j++) row.push(ok(doc, { ...P, [kx]: X(i), [ky]: Y(j) })); G.push(row); }
    const ms = performance.now() - t0, inside = G.flat().filter(Boolean).length;
    if (inside < 2) { out.push({ sketch: id, kx, ky, ms: Math.round(ms), inside }); continue; }
    // pieces of the y-slice at each x, and the most
    const pieces = G.map(r => r.reduce((c, v, j) => c + (v && (j === 0 || !r[j - 1]) ? 1 : 0), 0));
    // the default cell
    const i0 = Math.round((x0 - rx[0]) / (rx[1] - rx[0]) * (N - 1)), j0 = Math.round((y0 - ry[0]) / (ry[1] - ry[0]) * (N - 1));
    // move x from the default across all rows with y held: where y leaves its slice, the nearest valid y and its jump
    const moves = []; for (let i = 0; i < N; i++) { if (G[i][j0]) continue; let best = null; for (let j = 0; j < N; j++) if (G[i][j] && (best === null || Math.abs(j - j0) < Math.abs(best - j0))) best = j; moves.push(best === null ? null : Math.abs(Y(best) - y0)); }
    const jumps = moves.filter(v => v !== null), empty = moves.filter(v => v === null).length;
    // largest box [i1,i2]x[j1,j2] around the default, all valid (grow greedily on the four sides)
    let i1 = i0, i2 = i0, j1 = j0, j2 = j0; const full = (a1, a2, b1, b2) => { for (let i = a1; i <= a2; i++) for (let j = b1; j <= b2; j++) if (!G[i]?.[j]) return false; return true; };
    if (G[i0]?.[j0]) for (let grew = true; grew;) { grew = false;
      if (i1 > 0 && full(i1 - 1, i1 - 1, j1, j2)) { i1--; grew = true; } if (i2 < N - 1 && full(i2 + 1, i2 + 1, j1, j2)) { i2++; grew = true; }
      if (j1 > 0 && full(i1, i2, j1 - 1, j1 - 1)) { j1--; grew = true; } if (j2 < N - 1 && full(i1, i2, j2 + 1, j2 + 1)) { j2++; grew = true; } }
    // 1D slices at the default (full x-slice at y0, full y-slice at x0) on the grid, to compare with the box
    const xs = G.map(r => r[j0]).filter(Boolean).length, ys = G[i0].filter(Boolean).length;
    out.push({ sketch: id, kx, ky, grid: `${N}x${N}`, ms: Math.round(ms), perSolveMs: +(ms / N / N).toFixed(3), insideShare: +(inside / N / N).toFixed(3),
      maxPiecesPerRow: Math.max(...pieces), rowsWithTwoOrMore: pieces.filter(p => p >= 2).length,
      xMovesThatBreakY: moves.length, nearestJumpMedian: jumps.length ? +jumps.sort((p, q) => p - q)[jumps.length >> 1].toFixed(2) : null, nearestJumpMax: jumps.length ? +Math.max(...jumps).toFixed(2) : null, rowsWithNoValidY: empty,
      boxX: [+X(i1).toFixed(2), +X(i2).toFixed(2)], boxY: [+Y(j1).toFixed(2), +Y(j2).toFixed(2)], boxCells: (i2 - i1 + 1) * (j2 - j1 + 1),
      sliceCellsX: xs, sliceCellsY: ys, boxShareOfInside: +(((i2 - i1 + 1) * (j2 - j1 + 1)) / inside).toFixed(3), default: [x0, y0] }); } }
console.log(JSON.stringify(out, null, 1));
