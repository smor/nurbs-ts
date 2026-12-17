// Opening a sample end to end, as the editor's engine answers it (#541, track P1 of #540).
//
//   node scripts/speed/opening.mjs --root <build> [--before <build>] [--only <title>]… [--runs <n>] [--out <file>]
//
// The speed table (scripts/check-page/speed.mjs) times edits; this times opening. Each run is a fresh Node process
// (`--predictable-gc-schedule`, as the table's runs) that loads a build's `dist/`, sends its `Engine` one evaluate
// request for every output of the sample (`shelf: true`, what the editor asks for a shelf) and notes when each reply
// arrives, from just before the request. Four moments are read from the replies, in the order the engine sends them
// (src/engine/Engine.ts, `shelf`: every analysis mesh, the summary, then every view mesh):
//
//   first       the first output's analysis mesh (the first `part`): the first piece is on screen
//   built       the `shelf` reply: every output built, each with its analysis mesh
//   firstSharp  the first view mesh (the first `part` with `refine`): the first piece is sharp
//   sharp       `done`: every output with its view mesh
//
// With `--before`, each run opens the sample on both builds, in fresh processes, the order alternating from run to run
// (before then after, then after then before), so that a machine that slows down during the runs weighs on both.
//
// A run whose request is refused, ends with an error, or lacks one of the four, is refused, naming why. The numbers are
// read, never judged: there is no verdict and no issue. speed:nightly prints them beside the last night's
// (scripts/speed/nightly.mjs), and a check page shows them before and after (`npm run check-page -- --opening <file>`).
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { commitOf, load, refusal, stateOf } from '../check-page/data.mjs';
import { GC_FLAGS, loadSamples, median } from '../check-page/speed.mjs';

const here = fileURLToPath(import.meta.url);

/** The four moments of an opening, in the order the engine reaches them. */
export const MOMENTS = Object.freeze([ 'first', 'built', 'firstSharp', 'sharp' ]);

/** The moments in words, for the logs and the tables. */
export const MOMENT_WORDS = Object.freeze({ first: 'first piece', built: 'all built', firstSharp: 'first piece sharp', sharp: 'all sharp' });

/**
 * The samples whose opening every night reads, with the fresh processes each gets: the pottery shelf (73 outputs, the
 * one #540 is about; 3.4 minutes a run on the owner's Mac, 2026-12-17) and one other sample with several outputs, so that
 * the measure is not tuned to the shelf (507: six windows, 5 outputs, 15 s a run).
 */
export const OPENING_SAMPLES = Object.freeze([
	Object.freeze({ title: 'Pottery of ancient Italy, by period and form', runs: 1 }),
	Object.freeze({ title: '507: six windows', runs: 3 }),
]);

/**
 * The four moments of one opening, in ms from the request, read from its replies (`{ kind, refine?, error?,
 * superseded?, at }`, in the order they came): `{ first, built, firstSharp, sharp }`, or `{ refused }` naming what is
 * missing or wrong.
 */
export function momentsOf(replies) {
	const refused = replies.find(r => r.kind === 'refused');
	if (refused !== undefined) return { refused: `the request was refused: ${refused.error}` };
	const done = replies.find(r => r.kind === 'done');
	if (done === undefined) return { refused: 'no done reply' };
	if (done.error != null) return { refused: `it ended with an error: ${done.error}` };
	if (done.superseded) return { refused: 'it was superseded' };
	const first = replies.find(r => r.kind === 'part' && r.refine !== true);
	const built = replies.find(r => r.kind === 'shelf');
	const sharp = replies.find(r => r.kind === 'part' && r.refine === true);
	const m = { first: first?.at, built: built?.at, firstSharp: sharp?.at, sharp: done.at };
	const missing = MOMENTS.filter(k => m[k] === undefined);
	if (missing.length > 0) return { refused: `no ${missing.map(k => MOMENT_WORDS[k]).join(', no ')} in the replies` };
	return m;
}

/**
 * Opens `doc` once with the engine of `lib` (a build's `dist/`): `{ moments, outputs, failed }` (`moments` as
 * `momentsOf`, `failed` the outputs that did not build, from the shelf reply).
 */
export async function openOnce(lib, doc, now = () => performance.now()) {
	const engine = new lib.Engine(), replies = [];
	const t0 = now();
	await engine.handle({ kind: 'evaluate', view: 'opening', seq: 1, doc, shelf: true }, r => {
		replies.push({ kind: r.kind, refine: r.refine, error: r.error, superseded: r.superseded, failures: r.failures, at: now() - t0 });
	});
	const shelf = replies.find(r => r.kind === 'shelf');
	return { moments: momentsOf(replies), outputs: Object.keys(doc.outputs ?? {}).length, failed: (shelf?.failures ?? []).map(f => f.output) };
}

/**
 * How long one opening may take before its process is stopped, in ms: the pottery shelf takes 3.4 minutes on the owner's
 * Mac (2026-12-17) and 10 in a 4-core cloud container (#540); a build that hangs must not stall the night.
 */
export const OPENING_TIMEOUT_MS = 30 * 60_000;

/** One opening of `title` on the build at `root`, in a fresh process: openOnce's record, or `{ refused }`. */
export function openFresh(root, title, env = process.env, timeout = OPENING_TIMEOUT_MS) {
	const r = spawnSync(process.execPath, [ ...GC_FLAGS.predictable, here, '--child', '--root', root, '--only', title ], { encoding: 'utf8', env, maxBuffer: 1 << 24, timeout, killSignal: 'SIGKILL' });
	if (r.error?.code === 'ETIMEDOUT' || r.signal === 'SIGKILL') return { refused: `it did not finish in ${Math.round(timeout / 60_000)} minutes` };
	if (r.status !== 0) return { refused: (r.stderr || r.stdout || `the process ended with ${r.status}`).trim().split('\n').at(-1) };
	let one;
	try { one = JSON.parse(r.stdout); } catch { return { refused: 'its process wrote no record' }; }
	return one.moments.refused ? { refused: one.moments.refused } : one;
}

/** A side's row from its runs: `{ outputs, failed, runs: [moments…], median }`. */
const rowOf = ones => ({ outputs: ones[0].outputs, failed: ones[0].failed, runs: ones.map(o => o.moments),
	median: Object.fromEntries(MOMENTS.map(k => [ k, median(ones.map(o => o.moments[k])) ])) });

/**
 * Opens the sample `title` `runs` times on the build at `root`, and on `before` when given (the order alternating):
 * `{ title, after: row, before: row | null }` (each row `{ outputs, failed, runs, median }`), or `{ title, refused }`.
 * `open(root, title)` stands in for openFresh in the tests.
 */
export function timeOpening({ root, before = null, title, runs, open = openFresh }) {
	const got = { after: [], before: [] };
	for (let j = 0; j < runs; j++) {
		const sides = before === null ? [ 'after' ] : j % 2 === 0 ? [ 'before', 'after' ] : [ 'after', 'before' ];
		for (const side of sides) {
			const one = open(side === 'after' ? root : before, title);
			if (one.refused) return { title, refused: `${before === null ? '' : `the ${side} build: `}${one.refused}` };
			got[side].push(one);
		}
	}
	return { title, after: rowOf(got.after), before: before === null ? null : rowOf(got.before) };
}

const s = ms => `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} s`;

/** One line for a timed opening, with `was` (an earlier row of the same sample, the last night's) beside it. */
export function openingLine(row, was = null) {
	if (row.refused) return `opening ${row.title}: no reading: ${row.refused}`;
	const a = row.after, w = was && !was.refused ? was.after.median : null;
	const n = a.runs.length;
	return `opening ${row.title} (${a.outputs} outputs${a.failed.length ? `, ${a.failed.length} failed` : ''}, ${n} run${n === 1 ? '' : 's'}): ` +
		MOMENTS.map(k => `${MOMENT_WORDS[k]} ${s(a.median[k])}${w ? ` (was ${s(w[k])})` : ''}`).join(', ');
}

/** The command line's options. */
export function parse(argv) {
	const o = { root: process.cwd(), before: null, only: [], runs: null, out: null, child: false };
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--child') o.child = true;
		else if (a === '--root' || a === '--before' || a === '--out') o[a.slice(2)] = path.resolve(argv[++i]);
		else if (a === '--only') o.only.push(argv[++i]);
		else if (a === '--runs') o.runs = Number(argv[++i]);
		else throw new Error(`unknown option ${a}`);
	}
	if (o.runs !== null && !(Number.isInteger(o.runs) && o.runs >= 1)) throw new Error(`refused: --runs ${o.runs}; give a whole number, 1 or more`);
	return o;
}

async function main(o) {
	if (o.child) {
		const found = (await loadSamples(o.root)).find(x => x.title === o.only[0]);
		if (!found) throw new Error(`no sample is titled ${JSON.stringify(o.only[0])}`);
		process.stdout.write(JSON.stringify(await openOnce(await load(o.root), found.doc)));
		return;
	}
	for (const [ root, label ] of [ [ o.root, 'the tree' ], ...(o.before ? [ [ o.before, 'the before tree' ] ] : []) ]) {
		const why = refusal({ ...stateOf(root), label });
		if (why !== null) throw new Error(`refused: ${why} (${root})`);
	}
	const titles = new Set((await loadSamples(o.root)).map(x => x.title));
	const chosen = o.only.length === 0 ? OPENING_SAMPLES.map(x => ({ ...x })) : o.only.map(title => ({ title, runs: OPENING_SAMPLES.find(x => x.title === title)?.runs ?? 1 }));
	for (const c of chosen) if (!titles.has(c.title)) throw new Error(`no sample is titled ${JSON.stringify(c.title)}`);
	const rows = [];
	for (const c of chosen) {
		const row = timeOpening({ root: o.root, before: o.before, title: c.title, runs: o.runs ?? c.runs });
		console.log(openingLine(row, row.before ? { after: row.before } : null).replace(/\(was /g, '(before '));
		rows.push(row);
	}
	const record = { made: new Date().toISOString(), after: commitOf(o.root), before: o.before ? commitOf(o.before) : null, rows };
	if (o.out !== null) writeFileSync(o.out, JSON.stringify(record, null, '\t') + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		await main(parse(process.argv.slice(2)));
	} catch (e) {
		console.error(`opening: ${e && e.message || e}`);
		process.exit(1);
	}
}
