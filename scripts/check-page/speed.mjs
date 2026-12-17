// What the glTF scene costs the editor's edit-to-redraw time, and whether every array is handed over (#194, D-07, D-08).
//
//   node scripts/check-page/speed.mjs --before <root> [--root <root>] [--runs N] [--only <title> [--edit <path>]] --out speed.json
//   node scripts/check-page/speed.mjs --apps viewer [--root <root>] [--runs N] [--only <id>] --out speed.json
//
// (`--apps viewer`: the scene time of each of the viewer's examples, see `viewerSceneTimes`; `--apps editor,viewer` both.)
//
// For each of the editor's samples (editor/samples.ts), in Node: the engine as the editor drives it (one `EngineClient`
// per sample and build, kept across the runs of one pair of processes as an editing session is, over a real
// `node:worker_threads` MessageChannel), each build in a Node process of its own (speed-child.mjs; the owner's decision
// of 2026-12-11 on #194: two builds in one process share one heap, and collecting it slowed both and inflated the after
// build's extra memory), each sample's runs split over PROCESSES pairs of new, short-lived processes (the owner's
// decision of 2026-12-13 on #194, issuecomment-7671671985, replacing the long-lived process per build of 2026-12-11),
// from sending an edited document to receiving the reply that redraws the picture (`result` for one output, `shelf` for a
// document with a shelf view), before (`--before`, a build of main as it was before the phase) and after (`--root`, this
// build). Each run edits the document to a value never evaluated before. The runs alternate the builds (before then after
// on even runs, after then before on odd runs), so that drift falls on both; their count is even, so that each build
// runs first in half of them (the owner's decision of 2026-12-12 on #194).
//
// The verdict (D-07, read by the owner on 2026-12-11 as the whole edit) is the time the after build adds, balanced over
// the order the builds ran in (`balanced`, the owner's decision of 2026-12-12): the mean of the median paired difference
// (after minus before, run by run) of the runs where the before build ran first and of those where the after build ran
// first, over the before build's median, at most 5%. Both orders' medians are recorded and printed. Beside it, as
// information, the scene's share is measured inside each run: on the after build,
// `Parts.lines` and `Parts.of` are wrapped with timers (the engine calls them through the class), and a run's share is the
// time spent inside them until the redraw reply, over the rest of that run's time. The same runs check that every
// ArrayBuffer of every reply is in its transfer list once and reads byteLength 0 after the post, and count the bytes handed
// over until the redraw reply.
//
// The time of this script's own recording (walking each reply for its buffers) is taken out of every run's time. The
// numbers are of one machine and Node, not of the browser: see docs/check-pages.md, "The speed table".
import { createHash } from 'node:crypto';
import { fork } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MessageChannel } from 'node:worker_threads';
import { build } from 'esbuild';
import { PACKAGE_ALIAS } from '../bundle-alias.mjs';
import { commitOf, load, refusal, stateOf } from './data.mjs';

const require = createRequire(import.meta.url);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const hash = require('../../test/support/engineHash.cjs');

/** The time the after build adds to a sample's edit, at most this share of the before time, is a tick (D-07: 5% is a signal, not noise). */
export const SHARE_LIMIT = 0.05;
/** The fewest timed runs the scripts accept (this one's --runs, screens.mjs's --time): 4 in each order. */
export const MIN_RUNS = 8;

/**
 * The garbage collector's schedule in each build's process (Node flags, `--gc`; docs/check-pages.md, "How speed is
 * measured"). V8 times its collections partly by the clock: how fast a process allocated per millisecond, how long it sat
 * idle, what it can do while idle. A process's history in time then changes how much collecting falls inside its next
 * edit, and the alternating order gives the two places in a pair different histories: the first build of a pair runs
 * straight after itself, the second after sitting idle through the other build's edit. Both moved the times by more than
 * the 5% the verdict reads (A/A runs, one build against a copy of itself: "507: rim and spoke" -13% and +12% by order,
 * "Fern sprout" +6% and -7%), and by different amounts for builds that allocate differently, which the balanced estimate
 * cannot cancel.
 * - `predictable` (the default): `--predictable-gc-schedule`, V8's own switch that "fixes heap growing, idle, and memory
 *   reducing behavior", so that collections follow the allocations alone. It removed both effects (rim and spoke +0.55%
 *   and -0.04%, fern +0.40% and +2.51%, with no pause), at the price of more collecting in every edit (rim and spoke
 *   177 ms against 157 ms).
 * - `single`: the same, with `--single-threaded-gc` (all of the collecting on the main thread). It read the same, and
 *   made the heavy edits slower (fern 800 ms against 668 ms); `--single-threaded-gc` alone did not remove the effect
 *   of a long edit (fern +6.55% and -0.67%).
 * - `v8`: no flag, V8's clock-driven schedule (what the browser runs), for comparison only: its order effects are above.
 */
export const GC_FLAGS = { predictable: [ '--predictable-gc-schedule' ], single: [ '--single-threaded-gc', '--predictable-gc-schedule' ], v8: [] };
/** The collector the table runs with unless `--gc` says otherwise. */
export const DEFAULT_GC = 'predictable';

/**
 * The pause before each edit, in ms, in each build's process alike (`--pause`). With V8's own schedule, an edit that
 * ended with a marking cycle still under way left it running, and a process asked again at once paid for it: 16 of 21
 * such runs began with marking in progress, 0 of 23 runs that followed the other build's, about 20 ms of a 160 ms edit;
 * those cycles ended within 54 ms, and a 50 ms pause removed that effect. The predictable schedule removes it with no
 * pause; the pause is kept as cheap insurance (A/A: the same with it and without it). It stays short: 100 ms and more of
 * idle let the processor slow down (an edit took 169 ms after 100 ms, 197 ms after 200 ms, against 162 ms after 50 ms).
 */
export const PAUSE_MS = 50;

/**
 * Whether each timed edit comes right after an untimed edit of the same process, to a value of its own (`measureSample`;
 * `--settle`, on by default). In the alternating order, the first build of a pair runs straight after itself and the
 * second after the other build's edit. While a process waits, the other's edit takes back the pages the waiting process
 * had freed but kept (macOS reclaims such pages when another process asks for memory), and the waiting process faults
 * them in again in its next edit: on the pottery shelf, A/A, the edit after the other's took 2148 ms against 1494 ms back
 * to back, with 486 655 minor page faults against 56 033 and 1764 ms of system time against 144 ms; a pause of 3 s
 * before every edit changed nothing (+30.65% / -30.65%), as the cost is the other process's memory, not the time. With
 * the settling edit, every timed edit follows its own process's edit: the same A/A read 1564 ms back to back and 1602 ms
 * after the other, with about 100 000 faults in both (`.planning/phases/02-scene/02-08-trace12/`).
 */
export const SETTLE = true;

/**
 * How far from 0% the self-test may read in each order (`selfTestVerdict`): one build timed against itself, as the table
 * times two builds. See docs/check-pages.md, "How speed is measured", for the A/A runs it was chosen from.
 */
export const SELF_TEST_TOL = 0.03;

/**
 * The pairs of processes a sample's runs are split over (`--processes`; `measureSample`). Two processes of one build can
 * differ in speed for their whole life (where their memory lies, which core they land on): in A/A runs of "507: rim and
 * spoke" with one pair, the second copy read +4.51% and +4.59% in the two orders; pair by pair, the copies of one pair
 * differed by -3.1% to +5.7%. Iterations inside one process do not average that out (Kalibera and Jones, "Rigorous
 * Benchmarking in Reasonable Time", ISMM 2013: variation between executions is a level of its own); new processes do.
 * With 42 runs, the same self-test read balanced 1.94% and -3.16% over 3 pairs, from -3.36% to 1.99% over 7 pairs, and
 * 0.09%, 0.37%, 0.21% and 0.66% over 21 pairs of 2 runs (one in each order), the default: the owner's decision of
 * 2026-12-13 on #194 (issuecomment-7671671985), replacing the long-lived process per build of 2026-12-11.
 */
export const PROCESSES = 21;

/** The self-test times every sample whose edit takes less than this, in ms (findEdit's rough time; see `run`). */
export const SELF_TEST_MAX_MS = 1000;

/**
 * Why a count of timed runs is refused, or null: it must be a whole number, even (each build runs first in half of the
 * runs, the owner's decision of 2026-12-12 on #194) and at least MIN_RUNS.
 */
export function runsRefusal(n) {
	if (!Number.isInteger(n) || n < MIN_RUNS) return `at least ${MIN_RUNS} are needed, an even count, for a median and a spread in each order`;
	if (n % 2 !== 0) return `an odd count: each build must run first in as many runs as the other (an even count, at least ${MIN_RUNS})`;
	return null;
}

// ------------------------------------------------------------------------------------------------ statistics

/**
 * The p-th percentile (p from 0 to 1) of a list, by linear interpolation between the closest ranks. NaN for an empty list.
 */
export function percentile(xs, p) {
	const s = [ ...xs ].sort((a, b) => a - b);
	if (s.length === 0) return NaN;
	const r = (s.length - 1) * p, lo = Math.floor(r), hi = Math.ceil(r);
	return s[lo] + (s[hi] - s[lo]) * (r - lo);
}

/** The median of a list. */
export const median = xs => percentile(xs, 0.5);

/** The median with the 25th and 75th percentile. */
export const spread = xs => ({ median: median(xs), p25: percentile(xs, 0.25), p75: percentile(xs, 0.75) });

/**
 * The order the two builds run in for `n` timed runs: before then after on even runs, after then before on odd runs.
 */
export const order = n => Array.from({ length: n }, (_, j) => j % 2 === 0 ? [ 'before', 'after' ] : [ 'after', 'before' ]);

// the number of ones in the binary digits of a non-negative integer
const ones = j => { let c = 0; for (let x = j; x > 0; x = Math.floor(x / 2)) c += x % 2; return c; };

/**
 * The order the browser's builds run in for `n` timed runs (#194, the owner's decision of 2026-12-13,
 * issuecomment-7670186422): the before build first in run j when j has an even number of ones in binary, the after build
 * first otherwise. That is the Thue-Morse sequence t(j) (A. Thue, "Uber die gegenseitige Lage gleicher Teile gewisser
 * Zeichenreihen", 1912; E. Prouhet, 1851): before, after, after, before, after, before, before, after, ... Runs 2k and
 * 2k + 1 always differ (t(2k + 1) = 1 - t(2k)), so every even count has each build first in exactly half its runs, with no
 * padding. And t(2k) = t(k): the runs of every second edit follow the same sequence again, so an effect that comes back
 * every 2nd (or 4th, 8th) edit of one build falls in both orders (6 and 5 for 22 runs), where the alternating `order`
 * put all of it in one (the browser's "Appliance lid", docs/check-pages.md). Every 3rd run is split less evenly (for 22
 * runs: 7 and 1, 1 and 6, 3 and 4, by offset), though never all in one order. With 11 runs an order, a 6 and 5 split still
 * leaves most of one order's runs slow when only one build has such a period: the order's median then reads it (the
 * limit written in docs/check-pages.md); the self-test, and the two orders shown under each row, are what show it.
 */
export const thueMorse = n => Array.from({ length: n }, (_, j) => ones(j) % 2 === 0 ? [ 'before', 'after' ] : [ 'after', 'before' ]);

/** The run orders by the name a record keeps (`order` in times.json; a record without one ran `alternating`). */
export const ORDERS = Object.freeze({ alternating: order, 'thue-morse': thueMorse });

/** The run order of a name in `ORDERS`; an unknown name is refused. */
export function orderOf(name) {
	if (!Object.hasOwn(ORDERS, name)) throw new Error(`refused: no run order "${name}"; give ${Object.keys(ORDERS).join(' or ')}`);
	return ORDERS[name];
}

// the timed runs (their indices) whose pair began with `first`, in `ord(n)`
const runsFirst = (n, first, ord = order) => ord(n).flatMap((p, j) => p[0] === first ? [ j ] : []);

// refuses runs that do not pair, or whose count is odd (each build must run first in as many runs as the other)
const paired = (before, after) => {
	if (before.length !== after.length || before.length === 0) throw new Error(`the two builds have ${before.length} and ${after.length} runs: they must pair`);
	if (before.length % 2 !== 0) throw new Error(`${before.length} runs, an odd count: each build must run first in as many runs as the other`);
};

/**
 * What the after build adds, balanced over the order the builds ran in (#194, the owner's decision of 2026-12-12). When
 * the order moves the times (in this phase, the first build of a pair ran straight after itself and paid for the garbage
 * collection its last edit left running: about 20 ms of a 160 ms edit for "507: rim and spoke", see PAUSE_MS), the
 * paired differences of the runs where the before build ran first and of those where the after build ran first form two
 * clusters, and the median of all of them lands on the inner edge of either cluster, swinging with the noise. With a
 * first-run cost `e` common to both builds, the before-first differences are about d + e and the after-first ones d - e,
 * so the mean of the two orders' medians is d, whatever e is; the median within each order keeps the estimate robust to
 * a stray run. It cannot cancel an `e` that differs between the builds, which is why the self-test (`selfTestVerdict`)
 * must find no order effect first. `added` is that mean over the median of every
 * before run; each order's own `added` is its median over the same before median, so `added` is their mean.
 * @param before the before build's times, timed run by timed run, in `order`'s order (run j paired with the after's run j)
 * @param after the after build's
 * @param ord the run order the runs were made in (`order`, the Node table's, by default; the browser's is `thueMorse`)
 * @returns `{ beforeFirst, afterFirst, added, after }`: per order `{ runs, before, after, pairDiff, added }` (the two
 * builds' medians in that order, the spread of its paired differences, its added share); `after`, the mean of the two
 * orders' after medians (the balanced after time, which the scene's share divides)
 */
export function balanced(before, after, ord = order) {
	paired(before, after);
	const base = median(before);
	const side = first => {
		const js = runsFirst(before.length, first, ord), pairs = js.map(j => after[j] - before[j]), d = spread(pairs);
		return { runs: js.length, before: median(js.map(j => before[j])), after: median(js.map(j => after[j])), pairDiff: d, added: d.median / base };
	};
	const beforeFirst = side('before'), afterFirst = side('after');
	return { beforeFirst, afterFirst, added: (beforeFirst.pairDiff.median + afterFirst.pairDiff.median) / 2 / base, after: (beforeFirst.after + afterFirst.after) / 2 };
}

/**
 * The self-test's verdict (#194, the owner's decision of 2026-12-12): the after build timed against itself must read
 * within `tol` of 0% in each order, not only balanced. The balanced estimate cancels an order effect only when it is the
 * same size in both orders; one order reading far from 0% while timing a build against itself is an effect of the tool
 * or the machine (the order effect traced in docs/check-pages.md read -13% and +12% here), and no verdict of the table can
 * be trusted while it is there.
 * @param orders `balanced`'s `{ beforeFirst, afterFirst }` of the self-test's runs
 * @returns `{ ok, why, tol, beforeFirst, afterFirst }` (each order's added share; `why` null when ok)
 */
export function selfTestVerdict(orders, tol = SELF_TEST_TOL) {
	const bf = orders.beforeFirst.added, af = orders.afterFirst.added;
	const off = [ [ 'before first', bf ], [ 'after first', af ] ].filter(([ , x ]) => !(Math.abs(x) <= tol));
	const pct = x => `${x >= 0 ? '+' : ''}${(100 * x).toFixed(2)}%`;
	const why = off.length === 0 ? null
		: `the build timed against itself reads ${off.map(([ n, x ]) => `${pct(x)} ${n}`).join(' and ')}, beyond ${(100 * tol).toFixed(1)}% of 0%: the order the builds run in moves the times on this machine, so no verdict is given`;
	return { ok: why === null, why, tol, beforeFirst: bf, afterFirst: af };
}

/**
 * A quantity measured once per timed run of the after build (its scene time, its scene share), balanced as `balanced` is:
 * the mean of its medians over the runs where the before build ran first and over those where the after build did.
 */
export function balancedMedian(xs, ord = order) {
	if (xs.length === 0 || xs.length % 2 !== 0) throw new Error(`${xs.length} runs: an even count is needed, each build first in half of them`);
	const pick = first => runsFirst(xs.length, first, ord).map(j => xs[j]);
	return (median(pick('before')) + median(pick('after'))) / 2;
}

// ------------------------------------------------------------------------------------------------ edits

/**
 * The numbers of a document's nodes that an edit may change, in order: the `in.value` of each `number` node first (what a
 * slider changes), then every other finite number in the nodes' fields, in document order. Each is a path of keys.
 */
export function candidates(doc) {
	const found = [], seen = new Set();
	const add = p => { const k = JSON.stringify(p); if (!seen.has(k)) { seen.add(k); found.push(p); } };
	const nodes = doc.nodes || {};
	for (const [ id, n ] of Object.entries(nodes)) if (n && n.type === 'number' && n.in && Number.isFinite(n.in.value)) add([ 'nodes', id, 'in', 'value' ]);
	const walk = (x, p) => {
		if (typeof x === 'number') { if (Number.isFinite(x)) add(p); return; }
		if (x === null || typeof x !== 'object') return;
		for (const k of Object.keys(x)) walk(x[k], [ ...p, Array.isArray(x) ? Number(k) : k ]);
	};
	for (const [ id, n ] of Object.entries(nodes)) walk(n, [ 'nodes', id ]);
	return found;
}

const valueAt = (doc, p) => p.reduce((x, k) => x[k], doc);

// the first number written in a text, as a profile such as "17 0; 23.2 3.9" writes its points
const TOKEN = /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/;

/**
 * The document of run `k`: a copy with the number at `p` multiplied by 1 + k/1000, so that run k's value is one that no
 * other run has. At a text (a freeform vessel's profile is one), the first number written in it is multiplied, to 12
 * significant digits.
 */
export function editedDocument(doc, p, k) {
	const d = structuredClone(doc);
	const parent = valueAt(d, p.slice(0, -1)), key = p[p.length - 1], f = 1 + k / 1000;
	if (typeof parent[key] === 'string') parent[key] = parent[key].replace(TOKEN, t => String(Number((Number(t) * f).toPrecision(12))));
	else parent[key] *= f;
	return d;
}

// whether a reply carries a mesh: a scene (since ENGINE_PROTOCOL 2, #194, the only one), or the flat arrays of a build before
const hasMesh = r => r.scene != null || r.pos instanceof Float32Array;

/**
 * Whether the before build drew a sample (#461): every edit it ran gave a mesh, the same parts as the after build's at
 * each edit (`sameParts`, #467), and no two edits of one pair of processes, nor two timed edits, gave the same one. The after build is held to the same (`distinct`); the before build must be too,
 * or a sample it cannot draw, such as one using a node type newer than it, times its empty answer as the before time.
 *
 * @param perPair each pair of processes' before fingerprints, in run order (warm-ups, settling and timed edits)
 * @param timed the before fingerprints of the timed edits, all pairs
 * @param parts the parts both builds drew at each edit (`sameParts`'s `edits`); none by default
 * @returns `{ ok, why }`, `why` null when it drew the sample, else in words
 */
export function beforeDraws(perPair, timed, parts = []) {
	const all = perPair.flat();
	const refused = all.find(f => f.startsWith('refused'));
	if (refused !== undefined) return { ok: false, why: `an edit was ${refused}` };
	const empty = all.filter(f => f === '').length;
	if (empty > 0) return { ok: false, why: `${empty} of its ${all.length} edits gave no mesh` };
	const unlike = sameParts(parts);
	if (!unlike.ok) return unlike;
	const same = perPair.findIndex(fs => new Set(fs).size !== fs.length);
	if (same >= 0) return { ok: false, why: `two edits of pair ${same + 1} gave the same mesh` };
	if (new Set(timed).size !== timed.length) return { ok: false, why: 'two timed edits gave the same mesh' };
	return { ok: true, why: null };
}

/**
 * The parts an edit's replies draw, by name, sorted (#467): each first answer (`result`, or a shelf's `part`, not its
 * `refine`) that carries a mesh, or the fingerprint of one the page already holds (#315); a result's name is "". An
 * output that failed, or whose scene could not be built (`sceneError`), is not drawn.
 */
export function drawnParts(replies) {
	const drawn = r => r.sceneError === undefined && (hasMesh(r) || typeof r.fingerprint === 'string');
	return replies.filter(r => (r.kind === 'result' || r.kind === 'part') && !r.refine && drawn(r)).map(r => r.part ?? '').sort();
}

/**
 * Whether the before build drew the same parts as the after build at every edit (#467): `edits` holds, for each edit both
 * builds made, `{ before, after }`, the names of the parts each drew (`drawnParts`). A shelf sample whose before build
 * cannot build one part (a node type newer than it) still gives distinct meshes, as its other parts change: its time is
 * then that of a smaller shelf, and would read as a slowdown. `why` names the parts that differ, the first time they do.
 *
 * @returns `{ ok, why }`, `why` null when every edit drew the same parts
 */
export function sameParts(edits) {
	const name = n => n === '' ? 'the result' : `"${n}"`;
	for (let k = 0; k < edits.length; k++) {
		const { before, after } = edits[k], b = new Set(before), a = new Set(after);
		const missing = [ ...a ].filter(n => !b.has(n)), extra = [ ...b ].filter(n => !a.has(n));
		if (missing.length === 0 && extra.length === 0) continue;
		const said = [];
		if (missing.length > 0) said.push(`it does not draw ${missing.map(name).join(', ')}, which the after build draws`);
		if (extra.length > 0) said.push(`it draws ${extra.map(name).join(', ')}, which the after build does not`);
		return { ok: false, why: `at edit ${k + 1} of ${edits.length}, ${said.join(', and ')}` };
	}
	return { ok: true, why: null };
}

// the first-output meshes a request's replies carry (a shelf's parts too), as one string: what the edit changed
function fingerprint(replies) {
	const refused = replies.find(r => r.kind === 'refused');
	if (refused) return 'refused: ' + refused.error;
	return replies.filter(r => (r.kind === 'result' || r.kind === 'part') && !r.refine && hasMesh(r))
		.map(r => (r.part || '') + ':' + (r.scene != null ? sceneDigest(r.scene) : hash.flatDigest(r))).sort().join(',');
}

/**
 * A scene's digest for `fingerprint`: its glTF JSON and its buffers' bytes, read where they lie. It allocates nothing the
 * size of the scene (#194): reading the scene's parts (`Scenes.parts`, as engineHash's `digest` does) materialises every
 * corner's normal, 36 bytes a triangle, and that garbage, made after each edit in the after build's process only, was
 * collected in its next timed edit. Two scenes with the same bytes and JSON have the same meshes, and two edits that
 * give different meshes give different bytes, which is all `fingerprint` is for.
 */
export function sceneDigest(scene) {
	const h = createHash('sha256');
	h.update(JSON.stringify(scene.gltf));
	for (const b of scene.buffers) h.update(new Uint8Array(b));
	return h.digest('hex').slice(0, 16);
}

/**
 * Whether every mesh of a scene carries its corners' exact normals (`extras["nurbs-ts"].cornerNormals`), read from its
 * glTF JSON: what `Scenes.parts` would turn into each part's `cornerNormals`, without materialising them (see
 * `sceneDigest`). The normals themselves are checked by the page's "Every corner's exact normal".
 */
export function keepsCornerNormals(scene) {
	const meshes = scene.gltf.meshes ?? [];
	return meshes.length > 0 && meshes.every(m => m.extras?.['nurbs-ts']?.cornerNormals !== undefined);
}

// the triangles of a scene, read from its glTF JSON: the index counts of its triangle primitives (not its edges or seams)
function sceneTriangles(scene) {
	let n = 0;
	for (const m of scene.gltf.meshes ?? []) for (const p of m.primitives) {
		const role = p.extras?.['nurbs-ts']?.role;
		if ((p.mode ?? 4) === 4 && role !== 'edges' && role !== 'seams' && p.indices != null) n += scene.gltf.accessors[p.indices].count / 3;
	}
	return n;
}

/**
 * The edit of a document: the first number (`candidates` order) whose change by every factor 1 + k/1000 for k = 1 to
 * `count` gives a mesh no other k gives and different from the unedited document's, found with one evaluation per k and
 * candidate on `lib`. `null` when none does.
 *
 * @param lib the built library
 * @param doc the document
 * @param shelf whether the editor asks for the shelf of this document
 * @param count how many edits are needed
 * @param given the dotted path of the one number (or text) to edit, when the caller names it: it is checked as a candidate
 * is, and `null` when it fails
 */
export async function findEdit(lib, doc, shelf, count, given = null) {
	const client = lib.EngineClient.local();
	try {
		const view = client.view('edit');
		const times = [];
		const ask = async d => { const t = performance.now(), f = fingerprint(await view.run({ doc: d, shelf })); times.push(performance.now() - t); return f; };
		const base = await ask(doc);
		if (base.startsWith('refused')) return { edit: null, reason: base };
		for (const p of given === null ? candidates(doc) : [ given.split('.') ]) {
			const base0 = valueAt(doc, p);
			const seen = new Set([ base ]);
			let ok = true;
			for (let k = 1; k <= count && ok; k++) {
				const f = await ask(editedDocument(doc, p, k));
				if (f.startsWith('refused') || seen.has(f)) ok = false;
				seen.add(f);
			}
			// `ms`: the median time of the edits just tried, in this process (a rough one: it chooses the self-test's sample)
			if (ok) return { edit: { path: p.join('.'), keys: p, base: base0, given: given !== null }, reason: null, ms: median(times.slice(-count)) };
		}
		return { edit: null, ms: null, reason: given === null ? 'no edit found: no number of the nodes changes the mesh by each of ' + count + ' factors' : `the edit ${given} does not change the mesh by each of ${count} factors` };
	} finally {
		client.close();
	}
}

// ------------------------------------------------------------------------------------------------ the buffers of a reply

/**
 * Every ArrayBuffer reachable from a message (a typed array's buffer, or an ArrayBuffer itself), each once, with the field
 * it was first reached by (`scene.buffers[0]`, `pos`, ...).
 */
export function reachable(message) {
	const seen = new Set(), found = new Map();
	const walk = (x, p) => {
		if (x === null || typeof x !== 'object' || seen.has(x)) return;
		seen.add(x);
		if (x instanceof ArrayBuffer) { if (!found.has(x)) found.set(x, p); return; }
		if (ArrayBuffer.isView(x)) { if (!found.has(x.buffer)) found.set(x.buffer, p); return; }
		for (const k of Object.keys(x)) walk(x[k], Array.isArray(x) ? `${p}[${k}]` : p ? `${p}.${k}` : k);
	};
	walk(message, '');
	return found;
}

/**
 * The port the engine posts to: it records, for every reply, what the post did to the buffers reachable from it, and hands
 * the reply to `channel.port1` as a real `MessagePort` does. `filter` (a test's way to drop a buffer from the transfer list)
 * changes the list that is posted. The time spent recording is kept in `overhead`.
 */
export function recorder(channel, { filter = null, snap = () => ({}) } = {}) {
	const log = [], me = { log, overhead: 0 };
	me.port = {
		postMessage(message, transfer) {
			const t0 = performance.now();
			const all = reachable(message), listed = filter ? filter(transfer) : transfer;
			const unique = [ ...new Set(listed) ];
			const entry = {
				kind: message.kind, refine: message.refine === true, triangles: message.idx ? message.idx.length / 3 : message.scene ? sceneTriangles(message.scene) : 0,
				duplicates: listed.length - unique.length,
				unreached: unique.filter(b => !all.has(b)).length,
				buffers: [ ...all ].map(([ b, field ]) => ({ field, bytes: b.byteLength, listed: unique.includes(b) })),
				...snap(),
			};
			entry.overhead = me.overhead;
			const mid = performance.now();
			// the post itself is the engine's own cost: it stays in the run's time
			channel.port1.postMessage(message, unique);
			const t1 = performance.now();
			entry.after = [ ...all.keys() ].map(b => b.byteLength);
			me.overhead += (mid - t0) + (performance.now() - t1);
			entry.overhead = me.overhead;
			log.push(entry);
		},
		addEventListener: (type, listener) => channel.port1.addEventListener(type, listener),
		start: () => channel.port1.start(),
	};
	return me;
}

/**
 * Whether every reply of `entries` handed its buffers over: each reachable buffer is in the transfer list, once, nothing is
 * listed that no field reaches, and each reads byteLength 0 after the post. `{ ok, reason }`, the reason naming the first
 * reply and field that fails.
 */
export function transferOf(entries) {
	for (const e of entries) {
		const at = `the ${e.kind}${e.refine ? ' (refine)' : ''} reply`;
		const out = e.buffers.find(b => !b.listed);
		if (out) return { ok: false, reason: `${at}: the field ${out.field} (${out.bytes} bytes) is not in the transfer list` };
		if (e.duplicates > 0) return { ok: false, reason: `${at}: ${e.duplicates} buffer(s) listed twice in the transfer list` };
		if (e.unreached > 0) return { ok: false, reason: `${at}: ${e.unreached} buffer(s) listed that no field reaches` };
		const kept = e.buffers.findIndex((b, i) => b.bytes > 0 && e.after[i] !== 0);
		if (kept >= 0) return { ok: false, reason: `${at}: the field ${e.buffers[kept].field} still has ${e.after[kept]} bytes after the post (cloned, not handed over)` };
	}
	return { ok: true, reason: null };
}

// ------------------------------------------------------------------------------------------------ the scene's timers

/**
 * Wraps `Parts.lines` and `Parts.of` of a loaded library with timers (the engine calls them through the class, so replacing
 * the static property wraps the engine's calls). A call counts only while `stats.active`, and a call inside another is part
 * of the outer one. `Parts.of` calls `Scenes.part`, so its time holds the whole glTF scene as built: the per-face split,
 * its normals, the corners whose exact normal is not their vertex's, the feature IDs, the materials, the JSON and the buffer.
 *
 * With `kept` (the build's `KeptScenes` class, src/engine/KeptScenes.ts, when it has one), `KeptScenes.copy` and
 * `KeptScenes.surfaces` are timed too: the engine sends an output it left unchanged as a copy of the scene it kept, after
 * checking its surfaces, and that is the scene's time on such an output.
 *
 * @returns the stats (`acc` ms spent, `calls` of Parts.of) and `restore`
 */
export function wrapParts(lib, kept = null) {
	const P = lib.Parts, orig = { lines: P.lines, of: P.of }, stats = { acc: 0, calls: 0, depth: 0, active: false };
	const timed = (owner, fn, count) => function (...a) {
		if (!stats.active) return fn.apply(owner, a);
		if (count) stats.calls++;
		if (stats.depth++ > 0) { try { return fn.apply(owner, a); } finally { stats.depth--; } }
		const t = performance.now();
		try { return fn.apply(owner, a); } finally { stats.acc += performance.now() - t; stats.depth--; }
	};
	P.lines = timed(P, orig.lines, false);
	P.of = timed(P, orig.of, true);
	const K = kept, korig = K === null ? null : { copy: K.copy, surfaces: K.surfaces };
	if (K !== null) { K.copy = timed(K, korig.copy, false); K.surfaces = timed(K, korig.surfaces, false); }
	return { stats, restore() { P.lines = orig.lines; P.of = orig.of; if (K !== null) { K.copy = korig.copy; K.surfaces = korig.surfaces; } } };
}

/** The `KeptScenes` class of the library built in `root`, or null when the build has none (main before #194's cut). */
export async function loadKept(root) {
	const file = path.join(root, 'dist', 'engine', 'KeptScenes.js');
	return existsSync(file) ? (await import(pathToFileURL(file).href)).KeptScenes : null;
}

// ------------------------------------------------------------------------------------------------ a session and its runs

/**
 * The warm-up document (the owner's decision of 2026-12-12 on #194): a box and a cylinder, two outputs, made by every
 * build. Before a session times anything, its engine evaluates it once as a shelf and once as one output, untimed and
 * uncounted, each on a view of its own (so that the timed view starts with nothing kept, and each request builds): the
 * engine's scene path (the meshes, their edges, `Parts.of`, the hand-over) is then compiled before the first sample's
 * first run, on both builds alike, as the browser's timings warm up their pages before timing.
 */
export const WARMUP_DOC = Object.freeze({
	version: 2,
	nodes: { a: { type: 'primitive/box', in: { width: 30, depth: 20, height: 10 } }, b: { type: 'primitive/cylinder', in: { radius: 12, height: 25 } } },
	outputs: { A: '@a', B: '@b' },
});

/**
 * Why a reply of the warm-up says it failed, or null (#353): a refusal, a result or shelf with `ok` false, a reply with
 * an `error` or a `sceneError` (a part whose scene could not be built), or a `done` that was superseded. A warm-up that failed did not warm the scene path up, so the session
 * refuses it rather than report it complete and time runs on an engine that never built a part.
 *
 * @param r one reply of the engine, on the warm-up's view
 */
export function warmupFailure(r) {
	if (r.kind === 'refused') return `the warm-up was refused: ${r.error}`;
	if (typeof r.error === 'string') return `the warm-up's ${r.kind} reply failed: ${r.error}`;
	if (typeof r.sceneError === 'string') return `the warm-up's ${r.kind} reply has no scene: ${r.sceneError}`;
	if ((r.kind === 'result' || r.kind === 'shelf') && r.ok === false) return `the warm-up's ${r.kind} reply is not ok`;
	if (r.kind === 'done' && r.superseded === true) return 'the warm-up was superseded before it finished';
	return null;
}

// one untimed request of the warm-up on its own view, until done: its replies counted, nothing timed or counted as scene;
// refused when a reply says it failed (warmupFailure)
function warmOnce(client, view, seq, shelf) {
	return new Promise((resolve, reject) => {
		let replies = 0, failed = null;
		const stop = view.listen(r => {
			if (r.seq !== seq) return;
			replies++;
			failed ??= warmupFailure(r);
			if (r.kind === 'refused') { stop(); reject(new Error(failed ?? 'the warm-up was refused')); }
			if (r.kind === 'done') { stop(); if (failed !== null) reject(new Error(failed)); else resolve(replies); }
		});
		view.evaluate({ doc: structuredClone(WARMUP_DOC), seq, shelf, ...(shelf ? {} : { output: 'A' }) });
	});
}

// an engine served on a real MessageChannel, and a client of it: what an editing session is. `warmup` is the warm-up
// (WARMUP_DOC, run once when the session starts, before any run), `run` one edit (runOnce), `log` the recorder's entries,
// `close` ends it.
export function session(lib, stats, filter) {
	const channel = new MessageChannel();
	const rec = recorder(channel, { filter, snap: () => ({ scene: stats ? stats.acc : 0 }) });
	lib.Engine.serve(rec.port);
	const client = new lib.EngineClient(channel.port2);
	const s = { lib, channel, rec, client, view: client.view('speed'), seq: 0 };
	const warm = (async () => {
		if (stats && stats.active) throw new Error('the warm-up must not be timed');
		// each request on a view of its own, so that the second builds its scenes too rather than take the first one's
		const t = performance.now(), scene0 = stats ? stats.acc : 0, calls0 = stats ? stats.calls : 0;
		const replies = await warmOnce(client, client.view('warm-up shelf'), 1, true) + await warmOnce(client, client.view('warm-up one'), 1, false);
		return { ms: performance.now() - t, replies, sceneCounted: stats ? stats.acc - scene0 : 0, callsCounted: stats ? stats.calls - calls0 : 0 };
	})();
	return {
		pid: process.pid,
		warmup: () => warm,
		run: async (doc, shelf) => { await warm; return runOnce(s, doc, shelf, stats); },
		log: async () => rec.log,
		flags: async () => process.execArgv,
		close: async () => { await warm.catch(() => null); client.close(); channel.port1.close(); channel.port2.close(); },
	};
}

// The same session in a Node process of its own (speed-child.mjs), on the build at `root`; `wrap` times the scene there.
// Only numbers and plain records cross; the times are taken in the child.
// `flags`: the child's Node flags (its execArgv: GC_FLAGS', and nothing of this process's). Closing waits for the child to
// have exited, so that the next sample's processes never start beside a process still ending.
function apart(root, wrap, flags) {
	const child = fork(path.join(path.dirname(fileURLToPath(import.meta.url)), 'speed-child.mjs'), [], { stdio: [ 'ignore', 'inherit', 'inherit', 'ipc' ], execArgv: flags });
	const exited = new Promise(resolve => child.once('exit', resolve));
	let pending = null;
	child.on('message', m => { const p = pending; pending = null; if (p) (m.error !== undefined ? p.reject(new Error(m.error)) : p.resolve(m.value)); });
	child.on('exit', code => { if (pending) { pending.reject(new Error(`the ${root} process ended (${code})`)); pending = null; } });
	const ask = message => new Promise((resolve, reject) => { pending = { resolve, reject }; child.send(message); });
	const ready = ask({ type: 'init', root, wrap });
	return {
		pid: child.pid,
		warmup: () => ready,
		run: async (doc, shelf) => { await ready; return ask({ type: 'run', doc, shelf }); },
		log: async () => { await ready; return ask({ type: 'log' }); },
		flags: async () => { await ready; return ask({ type: 'flags' }); },
		close: async () => { try { await ready; await ask({ type: 'close' }); } catch { /* already gone */ } child.kill(); await exited; },
	};
}

// one edit: the document sent, and every reply until done, with the times
async function runOnce(s, doc, shelf, stats) {
	const seq = ++s.seq, start = s.rec.log.length, redraw = shelf ? 'shelf' : 'result';
	const overhead0 = s.rec.overhead, scene0 = stats ? stats.acc : 0, calls0 = stats ? stats.calls : 0;
	if (stats) stats.active = true;
	const got = await new Promise(resolve => {
		const replies = [];
		let t = null;
		const stop = s.view.listen(r => {
			if (r.seq !== seq) return;
			// only a reference is kept here: nothing is computed while the engine still works on this request
			if (t === null && r.kind === redraw) t = performance.now();
			if (r.kind === 'refused' && t === null) t = performance.now();
			replies.push(r);
			if (r.kind === 'done' || r.kind === 'refused') { stop(); resolve({ replies, t }); }
		});
		s.t0 = performance.now();
		s.view.evaluate({ doc, seq, shelf });
	});
	if (stats) stats.active = false;
	const entries = s.rec.log.slice(start), at = entries.findIndex(e => e.kind === redraw);
	const refused = got.replies.find(r => r.kind === 'refused');
	if (refused || at < 0) return { error: refused ? refused.error : 'no ' + redraw + ' reply', entries };
	const upTo = entries.slice(0, at + 1), e = entries[at];
	const ms = got.t - s.t0 - (e.overhead - overhead0);
	const scene = stats ? e.scene - scene0 : null;
	const sum = f => upTo.reduce((a, x) => a + x.buffers.filter(f).reduce((b, y) => b + y.bytes, 0), 0);
	const meshes = got.replies.filter(hasMesh);
	return {
		ms, scene, share: scene === null ? null : scene / (ms - scene),
		bytes: { total: sum(() => true), scene: sum(b => b.field.startsWith('scene.')), flat: sum(b => !b.field.startsWith('scene.')) },
		triangles: upTo.reduce((a, x) => a + x.triangles, 0),
		fingerprint: fingerprint(got.replies), parts: drawnParts(got.replies), entries, meshReplies: meshes.length, calls: stats ? stats.calls - calls0 : null,
		// every mesh reply of the after build carries a scene whose meshes keep every corner's exact normal: read now, so
		// that no run keeps its scenes alive (the pottery sample's 73 outputs would fill the heap), and from the JSON, so
		// that the check makes no garbage for the next edit to collect (keepsCornerNormals)
		cornerNormals: !stats || meshes.every(r => r.scene != null && keepsCornerNormals(r.scene)),
	};
}

/**
 * Why `runs` timed runs cannot be split over `processes` pairs of processes, or null: each pair runs `runs / processes`
 * of them, an even count, so that each build runs first in half of every pair's runs.
 */
export function processesRefusal(runs, processes) {
	if (!Number.isInteger(processes) || processes < 1) return `${processes} pairs of processes: give a whole number, 1 or more`;
	if (runs % (2 * processes) !== 0) return `${runs} runs do not split into ${processes} pairs of processes with an even count each (give a multiple of ${2 * processes})`;
	return null;
}

/**
 * Measures one sample on both builds: the runs of `order`, the scene's share inside each, the bytes handed over and
 * whether every buffer was handed over.
 *
 * With separate processes, the runs are split over `processes` pairs of them, one after the other (PROCESSES): each pair
 * is two new processes, warmed up, with `warmups` discarded runs, then its share of the timed runs, in `order`'s order
 * (run j of the whole sample is before first when j is even, as with one pair). Each process sees each edited value once.
 *
 * @param sample `{ title, doc }`
 * @param builds `{ before, after }`: two loaded libraries, measured in this process (the same one is allowed; the tests'
 * way, with `filter`), or `{ roots: { before, after } }`, two build roots, each measured in a process of its own (the
 * script's way)
 * @param opt `runs` timed runs (after `warmups` discarded ones per pair of processes), the `edit` (`findEdit`'s), `filter`
 * (see `recorder`, applied to the after build's port; in this process only), `pause` (ms before each edit of either build,
 * PAUSE_MS by default), `gc` (a key of GC_FLAGS: the collector of both builds' processes; DEFAULT_GC by default, separate
 * processes only), `processes` (the pairs of processes; PROCESSES by default with separate processes, 1 in this process)
 * and `alike` (separate processes only: the before build's process times its scene too, so that both run the same code:
 * the self-test's way)
 */
export async function measureSample(sample, builds, { runs, warmups = 2, edit, filter = null, pause = PAUSE_MS, gc = DEFAULT_GC, alike = false, processes = null, settle = SETTLE }) {
	if (runs % 2 !== 0) throw new Error(`${runs} runs, an odd count: each build must run first in as many runs as the other`);
	if (!Object.hasOwn(GC_FLAGS, gc)) throw new Error(`no collector "${gc}": give ${Object.keys(GC_FLAGS).join(' or ')}`);
	if (!(Number.isFinite(pause) && pause >= 0)) throw new Error(`a pause of ${pause} ms: give a number of ms, 0 or more`);
	const apartBuilds = builds.roots !== undefined;
	const pairsOf = processes ?? (apartBuilds ? PROCESSES : 1);
	if (!apartBuilds && pairsOf !== 1) throw new Error('in this process there is one pair of sessions');
	const why = processesRefusal(runs, pairsOf);
	if (why !== null) throw new Error(why);
	const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
	if (apartBuilds && filter !== null) throw new Error('a filter works in this process only');
	const wrapped = apartBuilds ? null : wrapParts(builds.after);
	const open = () => apartBuilds
		? { before: apart(builds.roots.before, alike, GC_FLAGS[gc]), after: apart(builds.roots.after, true, GC_FLAGS[gc]) }
		: { before: session(builds.before, null, null), after: session(builds.after, wrapped.stats, filter) };
	const per = runs / pairsOf, timedOrder = order(runs);
	// the timed runs of the whole sample, and every run of the after build (warm-ups included), by build; each pair of
	// processes' record
	const done = { before: [], after: [] }, everyAfter = [], timedFingerprints = [], pairs = [], settled = { before: 0, after: 0 };
	// the before build's meshes, checked as the after's are (#461): a before build that cannot draw the sample (a node
	// type it does not know) answers at once with no mesh, and its time would read as a huge slowdown of the after
	const beforeTimed = [];
	// the parts each build drew at each edit both made, warm-ups, settling and timed edits alike (#467)
	const drawn = [];
	try {
		for (let p = 0; p < pairsOf; p++) {
			const sessions = open();
			try {
				const fingerprints = [], beforeFingerprints = [];
				for (let k = 0; k < warmups + per; k++) {
					const timed = k >= warmups, j = p * per + k - warmups;
					const sequence = timed ? timedOrder[j] : [ 'before', 'after' ];
					// the warm-ups edit to the values 1 to `warmups` in every pair; the timed runs to values never used before
					const doc = editedDocument(sample.doc, edit.keys, timed ? warmups + j + 1 : k + 1);
					const pair = {}, settledParts = {};
					for (const b of sequence) {
						// before a timed edit, an untimed one of the same process (SETTLE), to a value of its own that no
						// other run uses (after every warm-up and timed value), its mesh checked distinct below
						if (timed && settle) {
							if (pause > 0) await sleep(pause);
							const r = await sessions[b].run(editedDocument(sample.doc, edit.keys, warmups + runs + j + 1), shelf);
							if (r.error) throw new Error(`${sample.title}: the ${b} build's settling edit gave ${r.error}`);
							(b === 'after' ? fingerprints : beforeFingerprints).push(r.fingerprint);
							settledParts[b] = r.parts;
							settled[b]++;
						}
						// the same pause before every edit of both builds (PAUSE_MS)
						if (pause > 0) await sleep(pause);
						pair[b] = await sessions[b].run(doc, shelf);
					}
					for (const b of [ 'before', 'after' ]) {
						const r = pair[b];
						if (r.error) throw new Error(`${sample.title}: the ${b} build gave ${r.error}`);
						if (b === 'after') { fingerprints.push(r.fingerprint); everyAfter.push(r); if (timed) timedFingerprints.push(r.fingerprint); }
						else { beforeFingerprints.push(r.fingerprint); if (timed) beforeTimed.push(r.fingerprint); }
						if (timed) done[b].push(r);
					}
					if (settledParts.before !== undefined) drawn.push({ before: settledParts.before, after: settledParts.after });
					drawn.push({ before: pair.before.parts, after: pair.after.parts });
				}
				pairs.push({
					transferred: transferOf(await sessions.after.log()), transferredBefore: transferOf(await sessions.before.log()),
					distinct: new Set(fingerprints).size === fingerprints.length,
					beforeFingerprints,
					warmup: { before: await sessions.before.warmup(), after: await sessions.after.warmup() },
					processes: { before: sessions.before.pid, after: sessions.after.pid },
					flags: { before: await sessions.before.flags(), after: await sessions.after.flags() },
				});
			} finally {
				await sessions.before.close();
				await sessions.after.close();
			}
		}
	} finally {
		if (wrapped !== null) wrapped.restore();
	}
	const timedRuns = b => done[b], ms = b => timedRuns(b).map(r => r.ms);
	// the bytes of one run, the middle one by total (the lower of the two middle ones for an even count): medians taken
	// field by field need not add up, as a scene's size is not in step with its triangles (it lists only the corners
	// whose exact normal is not their vertex's)
	const bytesOf = b => {
		const rs = [ ...timedRuns(b) ].sort((x, y) => x.bytes.total - y.bytes.total), r = rs[Math.floor((rs.length - 1) / 2)];
		return { total: r.bytes.total, scene: r.bytes.scene, flat: r.bytes.flat, triangles: r.triangles };
	};
	const after = timedRuns('after'), shares = after.map(r => r.share), sh = spread(shares), scenes = after.map(r => r.scene);
	let meshReplies = 0, calls = 0;
	for (const r of everyAfter) { meshReplies += r.meshReplies; calls += r.calls; }
	const cornerNormals = everyAfter.every(r => r.cornerNormals);
	const b = ms('before'), a = ms('after'), diffs = a.map((x, i) => x - b[i]), bal = balanced(b, a), added = bal.added;
	const firstBad = key => (pairs.find(x => !x[key].ok) ?? pairs[0])[key];
	if (pairs.some(x => JSON.stringify(x.flags) !== JSON.stringify(pairs[0].flags))) throw new Error('the pairs of processes ran with different flags');
	return {
		title: sample.title, group: sample.group, shelf, edit: { path: edit.path, base: edit.base, given: edit.given === true }, runs,
		before: { ...spread(b), all: b }, after: { ...spread(a), all: a },
		diff: median(a) - median(b), pairDiff: spread(diffs),
		// the verdict: what the after build adds to the edit, balanced over the order the builds ran in (`balanced`), and
		// both orders' medians
		added, addedOk: added <= SHARE_LIMIT, orders: { beforeFirst: bal.beforeFirst, afterFirst: bal.afterFirst },
		share: { ...sh, balanced: balancedMedian(shares), all: shares },
		// the scene's own time in each run, in ms (what the browser's share divides, screens.mjs --time: `balanced`)
		sceneMs: { ...spread(scenes), balanced: balancedMedian(scenes), all: scenes },
		bytes: { before: bytesOf('before'), after: bytesOf('after') },
		// every pair's: the first that failed, if any
		transferred: firstBad('transferred'), transferredBefore: firstBad('transferredBefore'),
		distinct: pairs.every(x => x.distinct) && new Set(timedFingerprints).size === timedFingerprints.length,
		// whether the before build drew the sample: a mesh at every edit, a different one at each (#461)
		beforeDraws: beforeDraws(pairs.map(x => x.beforeFingerprints), beforeTimed, drawn),
		// the warm-up each build's session ran before its first run (WARMUP_DOC), in the first pair of processes: its time,
		// its replies, and the scene time and Parts.of calls it added to the counted ones (none: it runs before the timers count)
		warmup: pairs[0].warmup,
		wrapped: { calls, meshReplies }, cornerNormals,
		// the processes each build ran in (the first pair's, and every pair's), their Node flags as they saw them
		// (process.execArgv), the collector and the pause before each edit
		processes: pairs[0].processes, processPairs: pairs.map(x => x.processes),
		// whether each timed edit followed a settling edit of its process (SETTLE), and how many each build ran
		gc: apartBuilds ? gc : null, flags: pairs[0].flags, pause, settle, settled,
	};
}

// ------------------------------------------------------------------------------------------------ the samples and the script

/** The editor's samples (editor/samples.ts of `root`, bundled with esbuild against the built library): `{ group, title, doc }`. */
export async function loadSamples(root) {
	const out = await build({ alias: PACKAGE_ALIAS, entryPoints: [ path.join(root, 'editor', 'samples.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: [ '../src/index.js' ] });
	const m = { exports: {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, p => p === '../src/index.js' ? {} : require(p));
	return m.exports.SAMPLES;
}

/**
 * The scene's own time in a row's timed runs, in ms, with its median, its spread and its balanced median
 * (`balancedMedian`, the time the browser's share divides): the row's `sceneMs`, or, for a row written before it was
 * recorded, each run's from its share and time (a run's share is scene / (ms - scene), so its scene time is
 * share * ms / (1 + share)). A row of an odd count of runs has no balanced median and is refused.
 */
export function sceneMsOf(row) {
	const all = row.sceneMs != null ? row.sceneMs.all : row.after.all.map((ms, i) => row.share.all[i] * ms / (1 + row.share.all[i]));
	return { ...spread(all), balanced: balancedMedian(all), all };
}

// a static method of a library class wrapped with a timer that adds to `stats.acc` (a call inside another counts once)
const timedStatic = (owner, name, stats) => {
	const fn = owner[name];
	return function (...a) {
		if (stats.depth++ > 0) { try { return fn.apply(owner, a); } finally { stats.depth--; } }
		const t = performance.now();
		try { return fn.apply(owner, a); } finally { stats.acc += performance.now() - t; stats.depth--; }
	};
};

/**
 * The scene's own time for each of the viewer's examples, in Node (#194, plan 02-08): the viewer's worker
 * (viewer/worker.ts of `root`), bundled with esbuild against the built library and run with a stand-in `self`, as
 * test/testViewerScene.cjs runs it, answers `{ id, example }` as it does in the page; the time spent in `ViewScene.of` (the
 * Inspect view made into a glTF scene) and `Scenes.transfer` (its buffers listed for the hand-over) is the scene's. Each
 * example is first asked once, untimed, all of them before any is timed (the warm-up, `warmup` on the returned list:
 * the examples answered and the scene time set aside), then each is asked `warmups` times, then `runs` timed times (the
 * worker keeps its caches, as in the page). There is no build
 * before to compare with here: the viewer's scene is new in this phase, and the browser's before-and-after times are
 * screens.mjs --time's.
 * @returns per example `{ id, title, group, runs, sceneMs, workerMs }` (`workerMs`: the worker's whole answer, its `ms`)
 */
export async function viewerSceneTimes(root, { runs, warmups = 2, only = null } = {}) {
	const lib = await load(root);
	const out = await build({ alias: PACKAGE_ALIAS, entryPoints: [ path.join(root, 'viewer', 'worker.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: [ '../src/index.js' ] });
	const stats = { acc: 0, depth: 0 };
	const of = timedStatic(lib.ViewScene, 'of', stats), transfer = timedStatic(lib.Scenes, 'transfer', stats);
	const view = new Proxy(lib.ViewScene, { get: (t, k) => k === 'of' ? of : t[k] });
	const scenes = new Proxy(lib.Scenes, { get: (t, k) => k === 'transfer' ? transfer : t[k] });
	const wrapped = Object.assign({}, lib, { ViewScene: view, Scenes: scenes });
	const posted = [], self = { postMessage: m => posted.push(m) };
	const m = { exports: {} };
	new Function('module', 'exports', 'require', 'self', out.outputFiles[0].text)(m, m.exports, p => p === '../src/index.js' ? wrapped : require(p), self);
	const examples = only === null ? m.exports.EXAMPLES : m.exports.EXAMPLES.filter(e => e.id === only || e.name === only);
	if (examples.length === 0) throw new Error(`no viewer example ${JSON.stringify(only)}`);
	const rows = [];
	let id = 0;
	// the warm-up (the owner's decision of 2026-12-12 on #194): one untimed answer for every example, before any is timed,
	// so that ViewScene.of is compiled before the first example's runs and the first example does not pay for it alone (the
	// exact circle's 0.19 ms, against 0.024 ms timed after the other curves). Its scene time is set aside, not counted
	const warm = { examples: 0, sceneMs: 0 };
	for (const e of examples) {
		posted.length = 0; stats.acc = 0;
		self.onmessage({ data: { id: ++id, example: e.id } });
		if (posted.length !== 1 || !posted[0].ok) throw new Error(`the viewer's worker could not show ${e.id} in the warm-up`);
		warm.examples++; warm.sceneMs += stats.acc;
	}
	stats.acc = 0;
	rows.warmup = warm;
	for (const e of examples) {
		const scene = [], worker = [];
		for (let j = 0; j < warmups + runs; j++) {
			posted.length = 0; stats.acc = 0;
			self.onmessage({ data: { id: ++id, example: e.id } });
			const msg = posted[0];
			if (posted.length !== 1 || !msg.ok) throw new Error(`the viewer's worker could not show ${e.id}: ${msg ? msg.message : posted.length + ' messages'}`);
			if (j >= warmups) { scene.push(stats.acc); worker.push(msg.ms); }
		}
		rows.push({ id: e.id, title: e.name, group: e.group, runs, sceneMs: { ...spread(scene), all: scene }, workerMs: { ...spread(worker), all: worker } });
	}
	return rows;
}

/**
 * The self-test (#194, the owner's decision of 2026-12-12): the build at `root` timed against itself, each copy in a
 * process of its own, as `measureSample` times two builds (the same order, pause and collector), both copies timing
 * their scene (`alike`: the after build's timers alone cost box less a cone about 3% in A/A runs, which is the table's
 * to count against the after build, not the self-test's to read as an order effect), and judged by `selfTestVerdict`. The table gives no verdict unless it passes (`run`).
 * @returns `{ title, edit, runs, pause, gc, processes, settle, flags, before, after, orders, added, ok, why, tol, beforeFirst, afterFirst }`
 */
export async function selfTest(sample, root, { runs, edit, pause = PAUSE_MS, gc = DEFAULT_GC, processes = PROCESSES, settle = SETTLE }) {
	const r = await measureSample(sample, { roots: { before: root, after: root } }, { runs, edit, pause, gc, processes, settle, alike: true });
	return { title: sample.title, edit: r.edit.path, runs, pause, gc, processes, settle, flags: r.flags, before: r.before, after: r.after, orders: r.orders, added: r.added, ...selfTestVerdict(r.orders) };
}

/** One sample's self-test in one line, for the log and the refusal. */
export const selfTestLine = t => `self-test on "${t.title}" (the build against itself, ${t.runs} runs): ${orderLine(t.orders)}; ${t.ok ? `within ${(100 * t.tol).toFixed(1)}% of 0% in both orders` : t.why}`;

/**
 * The self-tests of a run together (`selfTest`'s records, one per sample tested): `{ ok, why, tol, rows }`, ok when every
 * one passed, `why` naming those that did not (null when ok).
 */
export function selfTestSummary(rows) {
	if (rows.length === 0) throw new Error('no self-test was run');
	const failed = rows.filter(t => !t.ok);
	return { ok: failed.length === 0, why: failed.length === 0 ? null : failed.map(selfTestLine).join('; '), tol: SELF_TEST_TOL, rows };
}

/** Both orders' medians in one line, for the log: `before first: 160.2 -> 162.0 ms, +1.10%; after first: ...`. */
export const orderLine = orders => [ [ 'before first', orders.beforeFirst ], [ 'after first', orders.afterFirst ] ]
	.map(([ name, o ]) => `${name}: ${o.before.toFixed(1)} -> ${o.after.toFixed(1)} ms, ${o.added >= 0 ? '+' : ''}${(100 * o.added).toFixed(2)}%`).join('; ');

/** The machine the numbers come from. */
export const machine = () => ({ cpu: os.cpus()[0].model, cores: os.cpus().length, node: process.version, platform: `${process.platform} ${os.arch()}` });

/**
 * Runs the measurement from command-line arguments, refusing a dirty tree, a stale build, or a run count that is odd or
 * below MIN_RUNS (`runsRefusal`).
 * `--apps editor` (the default) measures the editor's samples against `--before`; `--apps viewer` the scene time of the
 * viewer's examples on `--root` alone (`viewerSceneTimes`), written under `viewer`; `--apps editor,viewer` both.
 * `--pause <ms>` (PAUSE_MS by default), `--gc predictable|single|v8` (DEFAULT_GC), `--processes <n>` (PROCESSES: the
 * pairs of processes each sample's runs are split over) and `--settle on|off` (SETTLE: an untimed edit of the same process
 * before each timed one) apply to both builds alike.
 * Before any editor sample is timed, the self-test (`selfTest`) runs on every sample whose edit takes less than
 * SELF_TEST_MAX_MS (or, when none does, on the quickest): a cost of a few ms that the order adds weighs most on a short
 * edit. When any fails, the run is refused with the reasons, and no verdict is given.
 * @param hooks for the tests only: `selfTest(sample, edit, settings)`, run in place of each measured self-test (to check
 * what the script does with a failing or passing one without timing a build twice)
 * @returns `{ data, out }` as data.mjs's `run`
 */
export async function run(argv, log = () => {}, hooks = {}) {
	const opt = { root: process.cwd(), before: null, out: null, runs: '42', only: null, edit: null, apps: 'editor', pause: String(PAUSE_MS), gc: DEFAULT_GC, processes: String(PROCESSES), settle: SETTLE ? 'on' : 'off' };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i].slice(2);
		if (argv[i].startsWith('--') && a in opt) opt[a] = argv[++i];
		else throw new Error(`unknown option ${argv[i]}`);
	}
	const apps = opt.apps.split(',');
	for (const a of apps) if (a !== 'editor' && a !== 'viewer') throw new Error(`no app "${a}": give --apps editor, viewer or editor,viewer`);
	const editor = apps.includes('editor');
	if (editor && !opt.before) throw new Error('give --before <root>: a build of main as it was before the phase');
	const runs = Number(opt.runs);
	const why = runsRefusal(runs);
	if (why !== null) throw new Error(`refused: ${opt.runs} runs; ${why}`);
	if (opt.edit !== null && opt.only === null) throw new Error('refused: --edit names the edit of one sample: give --only <title> with it');
	const pause = Number(opt.pause);
	if (opt.pause.trim() === '' || !(Number.isFinite(pause) && pause >= 0)) throw new Error(`refused: --pause ${opt.pause}; give a number of ms, 0 or more`);
	if (!Object.hasOwn(GC_FLAGS, opt.gc)) throw new Error(`refused: --gc ${opt.gc}; give ${Object.keys(GC_FLAGS).join(' or ')}`);
	const processes = Number(opt.processes);
	// the pairs of processes split the editor's runs only: the viewer's examples are timed on one build, in this process
	// (viewerSceneTimes), so a viewer-only run does not check them (#353)
	const split = editor ? processesRefusal(runs, processes) : null;
	if (split !== null) throw new Error(`refused: --processes ${opt.processes}; ${split}`);
	if (opt.settle !== 'on' && opt.settle !== 'off') throw new Error(`refused: --settle ${opt.settle}; give on or off`);
	const settings = { pause, gc: opt.gc, processes, settle: opt.settle === 'on' };
	opt.root = path.resolve(opt.root);
	if (opt.before) opt.before = path.resolve(opt.before);
	for (const [ root, label ] of [ [ opt.root, 'the tree' ], ...(editor ? [ [ opt.before, 'the before tree' ] ] : []) ]) {
		const why = refusal({ ...stateOf(root), label });
		if (why !== null) throw new Error(`refused: ${why} (${root})`);
	}
	const rows = [];
	let tested = null;
	if (editor) {
		const after = await load(opt.root);
		const all = await loadSamples(opt.root);
		const samples = opt.only === null ? all : all.filter(s => s.title === opt.only);
		if (samples.length === 0) throw new Error(`no sample is titled ${JSON.stringify(opt.only)}`);
		const found = [];
		for (const s of samples) {
			const shelf = s.doc.view != null && s.doc.view.shelf != null;
			found.push({ s, shelf, ...await findEdit(after, s.doc, shelf, runs + 2, opt.edit) });
		}
		const editable = found.filter(f => f.edit !== null);
		if (editable.length > 0) {
			const short = editable.filter(f => f.ms < SELF_TEST_MAX_MS);
			const chosen = short.length > 0 ? short : [ editable.reduce((a, f) => f.ms < a.ms ? f : a) ];
			const done = [];
			for (const f of chosen) {
				const t = hooks.selfTest ? await hooks.selfTest(f.s, f.edit, settings) : await selfTest(f.s, opt.root, { runs, edit: f.edit, ...settings });
				log(selfTestLine(t));
				done.push(t);
			}
			tested = selfTestSummary(done);
			if (!tested.ok) throw new Error(`refused: ${tested.why}`);
		}
		const beforeShort = commitOf(opt.before).short;
		for (const { s, shelf, edit, reason } of found) {
			if (edit === null) { rows.push({ title: s.title, group: s.group, shelf, edit: null, reason }); log(`${s.title}: ${reason}`); continue; }
			const r = await measureSample(s, { roots: { before: opt.before, after: opt.root } }, { runs, edit, ...settings });
			rows.push(r);
			if (r.beforeDraws && !r.beforeDraws.ok) { log(`${s.title}: no verdict: the before build ${beforeShort} does not draw this sample: ${r.beforeDraws.why} (before ${r.before.median.toFixed(1)} ms, after ${r.after.median.toFixed(1)} ms)`); continue; }
			log(`${s.title}: before ${r.before.median.toFixed(1)} ms, after ${r.after.median.toFixed(1)} ms, added ${(100 * r.added).toFixed(2)}% balanced, ${r.addedOk ? 'ok' : 'OVER 5%'} (${orderLine(r.orders)}; the scene's own share ${(100 * r.share.balanced).toFixed(2)}%), transferred ${r.transferred.ok ? 'ok' : r.transferred.reason}`);
		}
	}
	let viewer;
	if (apps.includes('viewer')) {
		const examples = await viewerSceneTimes(opt.root, { runs, warmups: 2, only: editor ? null : opt.only });
		for (const e of examples) log(`viewer ${e.title}: the scene ${e.sceneMs.median.toFixed(2)} ms of the worker's ${e.workerMs.median.toFixed(1)} ms`);
		viewer = { commit: commitOf(opt.root), runs, warmups: 2, warmup: examples.warmup, examples };
	}
	return {
		data: { machine: machine(), runs, warmups: 2, limit: SHARE_LIMIT, pause, gc: opt.gc, processes, settle: settings.settle, selfTest: tested, commit: commitOf(opt.root), before: editor ? commitOf(opt.before) : null, samples: rows, ...(viewer ? { viewer } : {}) },
		out: opt.out,
	};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		const { data, out } = await run(process.argv.slice(2), m => console.error(m));
		const text = JSON.stringify(data);
		if (out) writeFileSync(out, text); else process.stdout.write(text + '\n');
		const over = data.samples.filter(s => s.edit !== null && !s.addedOk && !(s.beforeDraws && !s.beforeDraws.ok));
		console.error(`speed: ${data.samples.length} samples at ${data.commit.short}, ${over.length} over ${100 * SHARE_LIMIT}%`);
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
