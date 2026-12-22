// Workshop probe (#638): the 2D domain of two slider parameters of one sketch of the TV stand, on an N x N grid over
// today's guessed ranges, as rows of 0 and 1 (1: the sketch solves on its recorded signs with no failed check).
// domain-t-hh.svg was drawn from its output for facade_creux_cote, t and hh, N = 61.
// node grid.mjs <root> <sketch> <param x> <param y> <N>   (<root>: the repository, built)
import { readFileSync } from 'node:fs'; import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
const [root, sk, kx, ky, Ns] = process.argv.slice(2); const N = +Ns;
const { solveSketch } = await import(pathToFileURL(resolve(root, 'packages/sketch/dist/index.js')).href);
const g = JSON.parse(readFileSync(resolve(root, 'editor/samples/support-tv-vivatech.graph.json'), 'utf8'));
const n = g.nodes[sk], doc = n.sketch, P = { ...(doc.params ?? {}) };
for (const k of Object.keys(P)) { const w = n.in?.[k]; if (typeof w === 'string' && w.startsWith('@')) P[k] = g.nodes[w.slice(1)].in.value; }
const ok = (p) => { try { const r = solveSketch(doc, { params: p }); return r.status === 'solved' && r.checks.length === 0; } catch { return false; } };
const x0 = P[kx], y0 = P[ky], rx = [Math.min(0, x0), Math.max(4 * x0, 50)], ry = [Math.min(0, y0), Math.max(4 * y0, 50)];
const rows = []; for (let i = 0; i < N; i++) { let s = ''; for (let j = 0; j < N; j++) s += ok({ ...P, [kx]: rx[0] + (rx[1] - rx[0]) * i / (N - 1), [ky]: ry[0] + (ry[1] - ry[0]) * j / (N - 1) }) ? '1' : '0'; rows.push(s); }
console.log(JSON.stringify({ sk, kx, ky, x0, y0, rx, ry, N, rows, labels: Object.fromEntries(Object.entries(n.in).filter(([k, w]) => typeof w === 'string' && w.startsWith('@')).map(([k, w]) => [k, g.nodes[w.slice(1)].label])) }));
