// What the glTF scene costs the editor's edit-to-redraw time, and whether every array is handed over (#194, D-07, D-08).
//
//   node scripts/check-page/speed.mjs --before <root> [--root <root>] [--runs N] [--only <title> [--edit <path>]] --out speed.json
//   node scripts/check-page/speed.mjs --apps viewer [--root <root>] [--runs N] [--only <id>] --out speed.json
//
// (`--apps viewer`: the scene time of each of the viewer's examples, see `viewerSceneTimes`; `--apps editor,viewer` both.)
//
// For each of the editor's samples (editor/samples.ts), in Node: the engine as the editor drives it (one `EngineClient`
// per sample and build, kept across runs as an editing session is, over a real `node:worker_threads` MessageChannel), each
// build in a Node process of its own (speed-child.mjs; the owner's decision of 2026-12-11 on #194: two builds in one
// process share one heap, and collecting it slowed both and inflated the after build's extra memory),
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
import { fork } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { MessageChannel } from 'node:worker_threads';
import { build } from 'esbuild';
import { commitOf, load, refusal, stateOf } from './data.mjs';

const require = createRequire(import.meta.url);
const hash = require('../../test/support/engineHash.cjs');

/** The time the after build adds to a sample's edit, at most this share of the before time, is a tick (D-07: 5% is a signal, not noise). */
export const SHARE_LIMIT = 0.05;
/** The fewest timed runs the scripts accept (this one's --runs, screens.mjs's --time): 4 in each order. */
export const MIN_RUNS = 8;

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

// the timed runs (their indices) whose pair began with `first`, in `order(n)`
const runsFirst = (n, first) => order(n).flatMap((p, j) => p[0] === first ? [ j ] : []);

// refuses runs that do not pair, or whose count is odd (each build must run first in as many runs as the other)
const paired = (before, after) => {
	if (before.length !== after.length || before.length === 0) throw new Error(`the two builds have ${before.length} and ${after.length} runs: they must pair`);
	if (before.length % 2 !== 0) throw new Error(`${before.length} runs, an odd count: each build must run first in as many runs as the other`);
};

/**
 * What the after build adds, balanced over the order the builds ran in (#194, the owner's decision of 2026-12-12). The
 * build that runs second in a pair is helped by the first (a warmer cache, a processor already at speed: about 25 ms of
 * a 160 ms edit for "507: rim and spoke" in Node), so the paired differences of the runs where the before build ran first
 * and of those where the after build ran first form two clusters, and the median of all of them lands on the inner edge
 * of either cluster, swinging with the noise. With a first-run cost `e` common to both builds, the before-first
 * differences are about d + e and the after-first ones d - e, so the mean of the two orders' medians is d, whatever e is;
 * the median within each order keeps the estimate robust to a stray run. `added` is that mean over the median of every
 * before run; each order's own `added` is its median over the same before median, so `added` is their mean.
 * @param before the before build's times, timed run by timed run, in `order`'s order (run j paired with the after's run j)
 * @param after the after build's
 * @returns `{ beforeFirst, afterFirst, added, after }`: per order `{ runs, before, after, pairDiff, added }` (the two
 * builds' medians in that order, the spread of its paired differences, its added share); `after`, the mean of the two
 * orders' after medians (the balanced after time, which the scene's share divides)
 */
export function balanced(before, after) {
	paired(before, after);
	const base = median(before);
	const side = first => {
		const js = runsFirst(before.length, first), pairs = js.map(j => after[j] - before[j]), d = spread(pairs);
		return { runs: js.length, before: median(js.map(j => before[j])), after: median(js.map(j => after[j])), pairDiff: d, added: d.median / base };
	};
	const beforeFirst = side('before'), afterFirst = side('after');
	return { beforeFirst, afterFirst, added: (beforeFirst.pairDiff.median + afterFirst.pairDiff.median) / 2 / base, after: (beforeFirst.after + afterFirst.after) / 2 };
}

/**
 * A quantity measured once per timed run of the after build (its scene time, its scene share), balanced as `balanced` is:
 * the mean of its medians over the runs where the before build ran first and over those where the after build did.
 */
export function balancedMedian(xs) {
	if (xs.length === 0 || xs.length % 2 !== 0) throw new Error(`${xs.length} runs: an even count is needed, each build first in half of them`);
	const pick = first => runsFirst(xs.length, first).map(j => xs[j]);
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

// the first-output meshes a request's replies carry (a shelf's parts too), as one string: what the edit changed
function fingerprint(replies) {
	const refused = replies.find(r => r.kind === 'refused');
	if (refused) return 'refused: ' + refused.error;
	return replies.filter(r => (r.kind === 'result' || r.kind === 'part') && !r.refine && hasMesh(r))
		.map(r => (r.part || '') + ':' + (r.scene != null ? hash.digest(r) : hash.flatDigest(r))).sort().join(',');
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
		const ask = async d => fingerprint(await view.run({ doc: d, shelf }));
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
			if (ok) return { edit: { path: p.join('.'), keys: p, base: base0, given: given !== null }, reason: null };
		}
		return { edit: null, reason: given === null ? 'no edit found: no number of the nodes changes the mesh by each of ' + count + ' factors' : `the edit ${given} does not change the mesh by each of ${count} factors` };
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

// one untimed request of the warm-up on its own view, until done: its replies counted, nothing timed or counted as scene
function warmOnce(client, view, seq, shelf) {
	return new Promise((resolve, reject) => {
		let replies = 0;
		const stop = view.listen(r => {
			if (r.seq !== seq) return;
			replies++;
			if (r.kind === 'refused') { stop(); reject(new Error(`the warm-up was refused: ${r.error}`)); }
			if (r.kind === 'done') { stop(); resolve(replies); }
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
		close: async () => { await warm.catch(() => null); client.close(); channel.port1.close(); channel.port2.close(); },
	};
}

// The same session in a Node process of its own (speed-child.mjs), on the build at `root`; `wrap` times the scene there.
// Only numbers and plain records cross; the times are taken in the child.
function apart(root, wrap) {
	const child = fork(path.join(path.dirname(fileURLToPath(import.meta.url)), 'speed-child.mjs'), [], { stdio: [ 'ignore', 'inherit', 'inherit', 'ipc' ], execArgv: (process.env.AA_FLAGS || '').split(' ').filter(x => x) });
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
		close: async () => { try { await ready; await ask({ type: 'close' }); } catch { /* already gone */ } child.kill(); },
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
		fingerprint: fingerprint(got.replies), entries, meshReplies: meshes.length, calls: stats ? stats.calls - calls0 : null,
		// every mesh reply of the after build carries a scene whose parts keep every corner's exact normal: read now, so
		// that no run keeps its scenes alive (the pottery sample's 73 outputs would fill the heap)
		cornerNormals: !stats || meshes.every(r => r.scene != null && s.lib.Scenes.parts(r.scene).every(p => p.cornerNormals != null)),
	};
}

/**
 * Measures one sample on both builds: the runs of `order`, the scene's share inside each, the bytes handed over and
 * whether every buffer was handed over.
 *
 * @param sample `{ title, doc }`
 * @param builds `{ before, after }`: two loaded libraries, measured in this process (the same one is allowed; the tests'
 * way, with `filter`), or `{ roots: { before, after } }`, two build roots, each measured in a process of its own (the
 * script's way)
 * @param opt `runs` timed runs (after `warmups` discarded ones), the `edit` (`findEdit`'s) and `filter` (see `recorder`,
 * applied to the after build's port; in this process only)
 */
export async function measureSample(sample, builds, { runs, warmups = 2, edit, filter = null }) {
	if (runs % 2 !== 0) throw new Error(`${runs} runs, an odd count: each build must run first in as many runs as the other`);
	const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
	if (builds.roots !== undefined && filter !== null) throw new Error('a filter works in this process only');
	const wrapped = builds.roots === undefined ? wrapParts(builds.after) : null;
	const sessions = builds.roots === undefined
		? { before: session(builds.before, null, null), after: session(builds.after, wrapped.stats, filter) }
		: { before: apart(builds.roots.before, false), after: apart(builds.roots.after, true) };
	const done = { before: [], after: [] };
	const fingerprints = [];
	try {
		const total = warmups + runs;
		for (let j = 0; j < total; j++) {
			const timed = j >= warmups, sequence = process.env.AA_SEQ === 'abab' ? [ 'before', 'after' ] : timed ? order(runs)[j - warmups] : [ 'before', 'after' ];
			const doc = editedDocument(sample.doc, edit.keys, j + 1);
			const pair = {};
			for (const b of sequence) { if (Number(process.env.AA_PAUSE || 0) > 0) await new Promise(r => setTimeout(r, Number(process.env.AA_PAUSE))); if (Number(process.env.AA_THRASH || 0) > 0) { const n = Number(process.env.AA_THRASH) * 131072; const big = globalThis.AA_BIG ??= new Float64Array(n); for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i += 8) big[i] += 1; } const t0 = performance.now(); pair[b] = await sessions[b].run(doc, shelf); (globalThis.AA_LOG ??= []).push({ j, b, t0, t1: performance.now(), ms: pair[b].ms, gc: pair[b].gc }); }
			for (const b of [ 'before', 'after' ]) {
				const r = pair[b];
				if (r.error) throw new Error(`${sample.title}: the ${b} build gave ${r.error}`);
				if (b === 'after') fingerprints.push(r.fingerprint);
				done[b].push(r);
			}
		}
		const all = b => done[b], timedRuns = b => done[b].slice(warmups);
		const ms = b => timedRuns(b).map(r => r.ms);
		// the bytes of one run, the middle one by total (the lower of the two middle ones for an even count): medians taken
		// field by field need not add up, as a scene's size is not in step with its triangles (it lists only the corners
		// whose exact normal is not their vertex's)
		const bytesOf = b => {
			const rs = [ ...timedRuns(b) ].sort((x, y) => x.bytes.total - y.bytes.total), r = rs[Math.floor((rs.length - 1) / 2)];
			return { total: r.bytes.total, scene: r.bytes.scene, flat: r.bytes.flat, triangles: r.triangles };
		};
		const after = timedRuns('after'), shares = after.map(r => r.share), sh = spread(shares), scenes = after.map(r => r.scene);
		let meshReplies = 0, calls = 0;
		for (const r of all('after')) { meshReplies += r.meshReplies; calls += r.calls; }
		const cornerNormals = all('after').every(r => r.cornerNormals);
		const b = ms('before'), a = ms('after'), pairs = a.map((x, i) => x - b[i]), bal = balanced(b, a), added = bal.added;
		return {
			title: sample.title, group: sample.group, shelf, edit: { path: edit.path, base: edit.base, given: edit.given === true }, runs,
			before: { ...spread(b), all: b }, after: { ...spread(a), all: a },
			diff: median(a) - median(b), pairDiff: spread(pairs),
			// the verdict: what the after build adds to the edit, balanced over the order the builds ran in (`balanced`), and
			// both orders' medians
			added, addedOk: added <= SHARE_LIMIT, orders: { beforeFirst: bal.beforeFirst, afterFirst: bal.afterFirst },
			share: { ...sh, balanced: balancedMedian(shares), all: shares },
			// the scene's own time in each run, in ms (what the browser's share divides, screens.mjs --time: `balanced`)
			sceneMs: { ...spread(scenes), balanced: balancedMedian(scenes), all: scenes },
			bytes: { before: bytesOf('before'), after: bytesOf('after') },
			transferred: transferOf(await sessions.after.log()), transferredBefore: transferOf(await sessions.before.log()),
			distinct: new Set(fingerprints).size === fingerprints.length,
			// the warm-up each build's session ran before its first run (WARMUP_DOC): its time, its replies, and the scene
			// time and Parts.of calls it added to the counted ones (none: it runs before the timers count)
			warmup: { before: await sessions.before.warmup(), after: await sessions.after.warmup() },
			wrapped: { calls, meshReplies }, cornerNormals,
			// the process each build ran in
			processes: { before: sessions.before.pid, after: sessions.after.pid },
		};
	} finally {
		if (wrapped !== null) wrapped.restore();
		await sessions.before.close();
		await sessions.after.close();
	}
}

// ------------------------------------------------------------------------------------------------ the samples and the script

/** The editor's samples (editor/samples.ts of `root`, bundled with esbuild against the built library): `{ group, title, doc }`. */
export async function loadSamples(root) {
	const out = await build({ entryPoints: [ path.join(root, 'editor', 'samples.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: [ '../src/index.js' ] });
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
	const out = await build({ entryPoints: [ path.join(root, 'viewer', 'worker.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: [ '../src/index.js' ] });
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
 * @returns `{ data, out }` as data.mjs's `run`
 */
export async function run(argv, log = () => {}) {
	const opt = { root: process.cwd(), before: null, out: null, runs: '10', only: null, edit: null, apps: 'editor' };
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
	opt.root = path.resolve(opt.root);
	if (opt.before) opt.before = path.resolve(opt.before);
	for (const [ root, label ] of [ [ opt.root, 'the tree' ], ...(editor ? [ [ opt.before, 'the before tree' ] ] : []) ]) {
		const why = refusal({ ...stateOf(root), label });
		if (why !== null) throw new Error(`refused: ${why} (${root})`);
	}
	const rows = [];
	if (editor) {
		const after = await load(opt.root);
		const all = await loadSamples(opt.root);
		const samples = opt.only === null ? all : all.filter(s => s.title === opt.only);
		if (samples.length === 0) throw new Error(`no sample is titled ${JSON.stringify(opt.only)}`);
		for (const s of samples) {
			const shelf = s.doc.view != null && s.doc.view.shelf != null;
			const { edit, reason } = await findEdit(after, s.doc, shelf, runs + 2, opt.edit);
			if (edit === null) { rows.push({ title: s.title, group: s.group, shelf, edit: null, reason }); log(`${s.title}: ${reason}`); continue; }
			const r = await measureSample(s, { roots: { before: opt.before, after: opt.root } }, { runs, edit });
			rows.push(r);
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
		data: { machine: machine(), runs, warmups: 2, limit: SHARE_LIMIT, commit: commitOf(opt.root), before: editor ? commitOf(opt.before) : null, samples: rows, ...(viewer ? { viewer } : {}) },
		out: opt.out,
	};
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		const { data, out } = await run(process.argv.slice(2), m => console.error(m));
		const text = JSON.stringify(data);
		if (out) writeFileSync(out, text); else process.stdout.write(text + '\n');
		const over = data.samples.filter(s => s.edit !== null && !s.addedOk);
		console.error(`speed: ${data.samples.length} samples at ${data.commit.short}, ${over.length} over ${100 * SHARE_LIMIT}%`);
	} catch (e) {
		console.error(e.message);
		process.exit(1);
	}
}
