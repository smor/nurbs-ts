// Times #66's case: 507/D's disc with N = 1 to 6 windows cut one after another (test/fixtures/507/D-six-windows.graph.json,
// outputs @c0 … @c5 added). For each N: a fresh Graph, best of `--runs` (default 3), the time of the cut (N minus N − 1),
// the face pairs intersected and skipped, the intersection curves, the volume against 23091 − N·1830.9 mm³ and whether
// the result is closed. Last, the ratio of the 6th cut to the 1st, which BOOL-02 wants at most 1.5.
//
// With --profile, one more run of N = 6 under the V8 sampling profiler gives the share of the Boolean's stages
// (inclusive time of the functions named in STAGES). Times are this machine's: nothing checks seconds.
//
//   npm run build && node scripts/bench-cuts.mjs [--runs 3] [--profile]
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Session } from 'node:inspector/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(new URL(import.meta.url).pathname), '..');
const lib = require(path.join(ROOT, 'dist', 'index.js'));
const argv = process.argv.slice(2);
const runs = argv.includes('--runs') ? Number(argv[argv.indexOf('--runs') + 1]) : 3;

const doc = JSON.parse(readFileSync(path.join(ROOT, 'test', 'fixtures', '507', 'D-six-windows.graph.json'), 'utf8'));
for (let n = 0; n < 6; n++) doc.outputs['n' + (n + 1)] = '@c' + n;

const build = n => new lib.Graph().evaluate(doc, { output : 'n' + n });
const rows = [];
let prev = 0, first = 0, last = 0;
for (let n = 1; n <= 6; n++) {
	let best = Infinity, r = null;
	for (let k = 0; k < runs; k++) {
		const t0 = performance.now();
		r = build(n);
		best = Math.min(best, performance.now() - t0);
	}
	const rep = r.result.report;
	const cut = best - prev;
	if (n == 1) first = cut;
	if (n == 6) last = cut;
	rows.push({ N : n, ms : Math.round(best), cut : Math.round(cut), pairs : rep.facePairs.intersected, skipped : rep.facePairs.skipped,
		curves : r.result.curves.filter(c => !c.trim).length, volume : rep.volume.toFixed(1), expected : (23091 - n * 1830.9).toFixed(1),
		closed : rep.manifold.closedManifold });
	prev = best;
}
console.table(rows);
console.log(`6th cut / 1st cut: ${(last / first).toFixed(2)} (BOOL-02: at most 1.5)`);

// the stages, by the name of the function that does each ("mesh Brep" is FaceMesher.mesh, in Brep.ts: meshing faces)
const STAGES = [ 'evaluate BrepBoolean', 'analyze SurfaceIntersect', 'sharedStretches', 'insertTriplePoints', 'alongEdges', 'activeBoxes',
	'classify', 'mesh Brep', 'tessellate' ];

if (argv.includes('--profile')) {
	const s = new Session();
	s.connect();
	await s.post('Profiler.enable');
	await s.post('Profiler.start');
	build(6);
	const { profile } = await s.post('Profiler.stop');
	const byId = new Map(profile.nodes.map(x => [ x.id, x ]));
	const parent = new Map();
	for (const x of profile.nodes) for (const c of x.children || []) parent.set(c, x.id);
	const time = new Map();
	profile.samples.forEach((id, i) => time.set(id, (time.get(id) || 0) + (profile.timeDeltas[i] || 0)));
	const total = [ ...time.values() ].reduce((a, b) => a + b, 0);
	const label = x => `${x.callFrame.functionName} ${path.basename(x.callFrame.url, '.js')}`;
	const share = new Map();
	for (const [ id, t ] of time) {
		const seen = new Set();
		for (let x = id; x != null; x = parent.get(x)) {
			const l = label(byId.get(x));
			const stage = STAGES.find(st => l.startsWith(st.split(' ')[0] + ' ') && (st.indexOf(' ') < 0 || l.endsWith(st.split(' ')[1])) || l.split(' ')[0] == st);
			if (stage && !seen.has(stage)) { seen.add(stage); share.set(stage, (share.get(stage) || 0) + t); }
		}
	}
	console.log(`\nN = 6 under the profiler: ${(total / 1000).toFixed(0)} ms in all; inclusive share of each stage:`);
	for (const st of STAGES) console.log(`  ${(100 * (share.get(st) || 0) / total).toFixed(1).padStart(5)} %  ${st}`);
}
