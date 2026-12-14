// The coverage map of the editor's samples (#371, Wanted 2): for each sample of editor/samples.ts, the source files its
// edit runs, read from V8's own coverage of the built `dist/` and mapped back to `src/`.
//
//   node scripts/speed/map.mjs [--root <root>] [--only <title>] --out map.json
//
// Each sample is read in a Node process of its own (`--child`), on the build at <root>, as the speed table drives it: an
// engine client in the same realm (`EngineClient.local`), the document evaluated once, then edited twice to values just past
// the table's own (the number the speed table edits: speed.mjs's `findEdit`, or the one SAMPLE_SETTINGS names). V8's
// precise coverage (the inspector's Profiler domain, call counts per function) is taken, and its counters reset, after
// the first evaluation, so only what the edits ran counts: a file whose code the unchanged part of the document ran
// once, and that the cache then answers, cannot change the time of an edit. A file counts when one of its functions ran
// at least once during the edits; `dist/<p>.js` stands for `src/<p>.ts` (tsconfig.json's rootDir and outDir), and
// `packages/<n>/dist/<p>.js` for `packages/<n>/src/<p>.ts`.
//
// The map records the commit it was made at; select.mjs treats a map of another commit as stale and then times every
// sample. A sample whose edit cannot be read is recorded with its error, and is timed every night.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import inspector from 'node:inspector/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as speed from '../check-page/speed.mjs';
import { MAP_VERSION, SAMPLE_SETTINGS } from './select.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The values the map's edits use are k = MAP_FIRST_VALUE + 1 and + 2 (the factor 1 + k/1000): just past the table's own
 * (its two warm-ups 1 and 2, its 42 timed runs 3 to 44, their settling edits 45 to 86), so that the map reads the edit
 * of the same size as the table times, and the branches it takes, with values new to the engine.
 */
export const MAP_FIRST_VALUE = 86;

/** How many edits are read after the first evaluation (two: the first edit after a full evaluation may differ from the rest). */
export const MAP_EDITS = 2;

/** The source file a built file stands for, relative to `root`, or null when it is not the library's or a package's. */
export function sourceOf(root, url) {
	if (!url.startsWith('file:')) return null;
	const rel = path.relative(root, fileURLToPath(url)).split(path.sep).join('/');
	let m = /^dist\/(.+)\.js$/.exec(rel);
	if (m !== null) return `src/${m[1]}.ts`;
	m = /^packages\/([^/]+)\/dist\/(.+)\.js$/.exec(rel);
	if (m !== null) return `packages/${m[1]}/src/${m[2]}.ts`;
	return null;
}

/** The source files of a coverage (the inspector's `Profiler.takePreciseCoverage` result) that ran at least once. */
export function filesRun(root, coverage) {
	const out = new Set();
	for (const s of coverage.result) {
		const f = sourceOf(root, s.url);
		if (f !== null && s.functions.some(fn => fn.ranges.length > 0 && fn.ranges[0].count > 0)) out.add(f);
	}
	return [ ...out ].sort();
}

// one sample, in this process: what its edits run
async function child(root, title) {
	const lib = await import(pathToFileURL(path.join(root, 'dist', 'index.js')).href);
	const sample = (await speed.loadSamples(root)).find(s => s.title === title);
	if (sample === undefined) throw new Error(`no sample is titled ${JSON.stringify(title)}`);
	const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
	const given = SAMPLE_SETTINGS[title]?.edit ?? null;
	let keys, ms = null;
	if (given !== null) keys = given.split('.');
	else {
		// the edit the speed table makes: the same search, over as many values as its 42 runs and two warm-ups need; its
		// rough time (the median of the edits tried, without coverage) lets the quick reading pick the short edits
		const found = await speed.findEdit(lib, sample.doc, shelf, 44);
		if (found.edit === null) throw new Error(found.reason);
		keys = found.edit.keys;
		ms = Math.round(found.ms * 10) / 10;
	}
	// precise coverage from here on (the search above runs at full speed without it); what ran before it is not read, as
	// the counters are reset after the first evaluation anyway
	const session = new inspector.Session();
	session.connect();
	await session.post('Profiler.enable');
	await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false });
	const client = lib.EngineClient.local();
	try {
		const view = client.view('map');
		const refused = rs => rs.find(r => r.kind === 'refused');
		const first = await view.run({ doc: sample.doc, shelf });
		if (refused(first)) throw new Error(`refused: ${refused(first).error}`);
		await session.post('Profiler.takePreciseCoverage');
		for (let k = 1; k <= MAP_EDITS; k++) {
			const rs = await view.run({ doc: speed.editedDocument(sample.doc, keys, MAP_FIRST_VALUE + k), shelf });
			if (refused(rs)) throw new Error(`the edit was refused: ${refused(rs).error}`);
		}
		const files = filesRun(root, await session.post('Profiler.takePreciseCoverage'));
		return { edit: keys.join('.'), ms, files };
	} finally {
		client.close();
		session.disconnect();
	}
}

// one sample in a process of its own: its record, or its error
function readSample(root, title) {
	return new Promise(resolve => {
		const p = spawn(process.execPath, [ path.join(here, 'map.mjs'), '--child', root, title ], { stdio: [ 'ignore', 'pipe', 'pipe' ] });
		let out = '', err = '';
		p.stdout.on('data', d => { out += d; });
		p.stderr.on('data', d => { err += d; });
		p.on('close', code => {
			try { if (code === 0) return resolve(JSON.parse(out)); } catch { /* fall through */ }
			resolve({ error: (err.trim().split('\n').at(-1) || `the process ended with ${code}`).slice(0, 300) });
		});
	});
}

/**
 * The coverage map of the build at `root` (a clean tree at a commit, freshly built): `{ version, commit, made, samples }`,
 * each sample `{ edit, ms, files }` (`ms`: the edit's rough time, null for an edit named in SAMPLE_SETTINGS) or `{ error }`.
 */
export async function makeMap(root, { only = null, log = () => {} } = {}) {
	const titles = (await speed.loadSamples(root)).map(s => s.title).filter(t => only === null || t === only);
	const samples = {};
	for (const t of titles) {
		const t0 = Date.now();
		samples[t] = await readSample(root, t);
		log(`map: ${t}: ${samples[t].error ? `no map (${samples[t].error})` : `${samples[t].files.length} source files`} in ${Math.round((Date.now() - t0) / 1000)} s`);
	}
	// without the variables a git hook sets (the pre-push gate runs this): GIT_DIR would name the hook's repository
	const env = Object.fromEntries(Object.entries(process.env).filter(([ k ]) => !k.startsWith('GIT_')));
	const commit = execFileSync('git', [ 'rev-parse', 'HEAD' ], { cwd: root, encoding: 'utf8', env }).trim();
	return { version: MAP_VERSION, commit, made: new Date().toISOString(), samples };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const argv = process.argv.slice(2);
	if (argv[0] === '--child') {
		try {
			process.stdout.write(JSON.stringify(await child(path.resolve(argv[1]), argv[2])));
			process.exit(0);
		} catch (e) {
			console.error(e && e.message || String(e));
			process.exit(1);
		}
	}
	const opt = { root: process.cwd(), only: null, out: null };
	for (let i = 0; i < argv.length; i++) {
		const k = argv[i].slice(2);
		if (argv[i].startsWith('--') && k in opt) opt[k] = argv[++i];
		else { console.error(`unknown option ${argv[i]}`); process.exit(1); }
	}
	const root = path.resolve(opt.root);
	if (!existsSync(path.join(root, 'dist', 'index.js'))) { console.error(`${root} has no build: run npm run build`); process.exit(1); }
	const map = await makeMap(root, { only: opt.only, log: m => console.error(m) });
	if (opt.out) writeFileSync(opt.out, JSON.stringify(map, null, '\t') + '\n'); else process.stdout.write(JSON.stringify(map, null, '\t') + '\n');
}
