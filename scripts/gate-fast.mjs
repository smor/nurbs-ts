// The everyday gate's tests (`npm run gate:fast`): the untagged tests of the spec files the change can reach, plus the
// @slow tests of the spec files that the change touches. The nightly run (`npm run gate:full`) runs everything. See
// test/README.md, "Two levels".
//
// The change is the difference between the working tree (committed or not, untracked files included) and its merge
// base with the base branch: `--onto <ref>`, origin/main by default. Deleted and renamed files count by both names.
//
// Which untagged specs run is chosen by what changed (#337). Each changed file falls in one case:
//   - a spec file (test/*.cjs, packages/*/test/*.cjs): that spec;
//   - docs (Markdown anywhere, docs/**, an image outside a src/ folder: the rule of scripts/docs-only.mjs, which the
//     check page shares): no spec, except the specs that write the file's path as a string, in quotes (testScene
//     reads 'docs/scene.md'; a bare path in a comment does not count, a quoted one does: the search reads the text,
//     not the code, and errs toward running a spec);
//   - a workspace package's file (packages/<p>/**): the specs of <p> and of the packages that depend on it (by their
//     manifests, or by their sources naming it in any form), and every spec that names "@nurbs-ts/<p>" or one of those
//     dependents; but every spec when the library's src/ names <p> or one of those dependents, since a library spec
//     then reaches it through dist/ without naming it;
//   - a library module src/**/X.ts (#567): the specs that reach it, through the names they use from dist/ and src/'s
//     import graph, and every spec whose reach cannot be decided (scripts/spec-reach.mjs says how, and when it errs
//     toward running a spec). src/index.ts, a deleted module or a src/ file that is not a module: every spec;
//   - an editor file that a spec's esbuild bundle includes (#567): the specs whose bundles include it (esbuild's
//     metafile), and those that reach the editor without naming the files (scripts/spec-reach.mjs). An editor file in no
//     bundle (editor/dev.mjs, editor/build.mjs): every spec;
//   - anything else (scripts/**, test/support/**, package.json, the lock file, a tsconfig, .mocharc.cjs, an unknown
//     file): every spec. An unknown file means "run everything", never "run nothing"; so does a change with no file at
//     all.
// `--list` names, for each spec chosen without "everything", the changed file that pulled it in.
// The specs of all the changed files run together.
//
// Which @slow tests a change pulls in is read from the files, so it stays repeatable and needs no table to maintain:
//   - a changed spec file brings its own @slow tests;
//   - a changed source file src/**/X.ts brings the @slow tests of every spec file that names X as a word; a package's
//     packages/<p>/src/**/X.ts, those of the specs that name X and are the package's own or name "@nurbs-ts/<p>";
//   - a spec that draws names the paths that reach its drawing on a line `// gate:fast draws: <prefix> <prefix> …`
//     (root-relative, space-separated; any number of such lines): a changed file that starts with one of them brings
//     that spec's @slow tests (#195). So a change to an app, the check page's tools or the drawing adapter cannot skip
//     the drawing tests, which a word search would miss (an app's file name is no word the spec writes).
// `--list` prints both choices and runs nothing. Expects a fresh build in dist/ (the npm script builds first).
//
// A change under editor/ also gets the editor's type check (`npm run typecheck:editor`, tsc -p editor, about 3 s, #604):
// the editor is built by esbuild, which does not check types, and `npm run typecheck` reads src/ only. It runs before
// the tests and fails the gate on an error; the nightly gate:full runs it on every night.
//
// After green tests, a change under src/ or packages/ gets the quick speed reading (scripts/speed/quick.mjs, #371): a
// short timing of the editor samples it touches against the merge base, printed, never failing the gate, and stopped
// at QUICK_LIMIT_S. The verdict on speed is the nightly table's (docs/check-pages.md, "Speed is proven every night").
//
// When the editor's type check or the untagged tests fail, the @slow tests are not run (#659): the gate is already red,
// and it says so ("@slow tests not run: an earlier step failed", also in the wb-summary line). gate:full runs them all.
//
// The tests run on `testWorkers()` mocha workers (test/support/workers.cjs, #658: the performance cores on a Mac, the
// cores less one elsewhere, GATE_WORKERS=<n> by hand), with GOMAXPROCS=2 so that the esbuild each spec may start does not
// take every core. The gate prints the count first ("gate:fast: 4 workers (…)").
//
// Each mocha run is watched (scripts/mocha-watchdog.mjs, #272): a run that prints nothing and finishes no test for
// `IDLE_LIMIT_MS` is stopped, its failures so far are printed, the spec files it had not finished are run again one at a
// time without --parallel, and the gate fails.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
// what counts as docs is shared with the check page (#364), which builds no parts for a docs-only change
import { isDoc } from './docs-only.mjs';
import { runWatched } from './mocha-watchdog.mjs';
import { editorInputs, importers, libraryGraph, prefetch, readText, specReach } from './spec-reach.mjs';
import { specFiles } from './specs.mjs';

const args = process.argv.slice(2);
const at = args.indexOf('--onto');
const onto = at >= 0 ? args[at + 1] : 'origin/main';
const listOnly = args.includes('--list');
// the workers and esbuild's thread cap, from the one place that sets them (also read by .mocharc.cjs)
const { testWorkers, workerEnv } = createRequire(import.meta.url)('../test/support/workers.cjs');
const workers = testWorkers();
console.log(`gate:fast: ${workers.count} worker${workers.count === 1 ? '' : 's'} (${workers.why}), esbuild ${workerEnv().GOMAXPROCS} threads in each`);
/** The longest the quick speed reading may add to the gate, in s (#371: about 2 minutes; scripts/speed/quick.mjs). */
const QUICK_LIMIT_S = 120;

const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const lines = s => s.split('\n').filter(Boolean);

const base = git('merge-base', 'HEAD', onto);
// every path the change names, deleted ones included (a deleted source file must still pull its specs in)
const named = [ ...new Set([ ...lines(git('diff', '--name-only', '--no-renames', base)), ...lines(git('ls-files', '--others', '--exclude-standard')) ]) ].sort();
const changed = named.filter(f => existsSync(f));

const specs = specFiles();
const packageDirs = existsSync('packages') ? readdirSync('packages', { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name).sort() : [];
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const codeFiles = dir => existsSync(dir) ? readdirSync(dir, { recursive : true, withFileTypes : true })
	.filter(e => e.isFile() && CODE.test(e.name)).map(e => path.join(e.parentPath ?? e.path, e.name)) : [];
// the files read below in any case (the specs, their helpers, the code of src/ and of each package), read first, 16 at a
// time (scripts/spec-reach.mjs, prefetch, #668). libuv's thread pool, which opens them, has 4 threads unless told more
// before its first use; the setting is taken back at once, so that the tests run below get the environment they had.
const pool = process.env.UV_THREADPOOL_SIZE;
if (pool === undefined) process.env.UV_THREADPOOL_SIZE = '16';
await prefetch([ ...specs, ...codeFiles(path.join('test', 'support')), ...codeFiles('src'), ...packageDirs.flatMap(p => codeFiles(path.join('packages', p, 'src'))) ]);
if (pool === undefined) delete process.env.UV_THREADPOOL_SIZE;
const source = new Map(specs.map(f => [ f, readText(f) ]));
const hasSlow = f => source.get(f).includes('@slow');

// --- the untagged specs: by the case of each changed file ---

// the workspace packages by folder (packageDirs, above): their package name, and the packages they use. A package uses
// another when its manifest lists it or when its sources name it: npm's workspaces link every package at the root, so an
// import works even when the manifest forgets it.
const manifest = p => {
	const f = path.join('packages', p, 'package.json');
	return existsSync(f) ? JSON.parse(readText(f)) : {};
};
// the packages a folder's code may import: every "@nurbs-ts/<name>" its text names, in any form (from "…", import(`…`),
// require('…'), a comment). Reading the text, not the import syntax, can only find a use too many, never miss one
const NAMED = /@nurbs-ts\/[\w.-]+/g;
const importsOf = dir => new Set(codeFiles(dir).flatMap(f => readText(f).match(NAMED) ?? []));
const packages = new Map(packageDirs.map(p => {
	const m = manifest(p);
	return [ p, { name : m.name ?? `@nurbs-ts/${p}`, uses : [ ...Object.keys({ ...m.dependencies, ...m.devDependencies, ...m.peerDependencies }), ...importsOf(path.join('packages', p, 'src')) ] } ];
}));
// the packages the library's own sources import: a change to one of them (or to what they use) can reach any library
// spec through dist/, whether or not the spec names the package, so it runs every spec
const libraryUses = importsOf('src');
// <p> and every package that depends on it, directly or through another
function withDependents(p) {
	const out = new Set([ p ]);
	for (let grew = true; grew;) {
		grew = false;
		for (const [ q, { uses } ] of packages) {
			if (!out.has(q) && [ ...out ].some(o => uses.includes(packages.get(o).name))) { out.add(q); grew = true; }
		}
	}
	return [ ...out ];
}

// what the specs reach under src/ and editor/ (#567), read only when a change needs it
const once = fn => { let v; return () => (v ??= fn()); };
const library = once(() => libraryGraph());
const reaches = new Map();
const reach = s => { if (!reaches.has(s)) reaches.set(s, specReach(s)); return reaches.get(s); };
const bundles = new Map();
const inputs = e => { if (!bundles.has(e)) bundles.set(e, editorInputs(e)); return bundles.get(e); };
// every editor file some spec's bundle includes
const bundled = once(() => new Set(specs.flatMap(s => { const e = reach(s).editor; return e instanceof Set ? [ ...e ] : []; })
	.flatMap(e => [ ...(inputs(e) ?? []) ])));

// the case of one file: its name in the summary, and the specs it needs (null: every spec)
function caseOf(f) {
	if (source.has(f)) return { kind : 'spec', specs : [ f ] };
	if (isDoc(f)) {
		// a spec reads a doc by its path written as a string ('docs/scene.md'). A bare path in a comment is not taken; a
		// quoted path in a comment is, which runs a spec too many, never one too few (no parser to get wrong)
		const quoted = new RegExp('([\'"`])' + f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\1');
		return { kind : 'docs', specs : specs.filter(s => quoted.test(source.get(s))) };
	}
	const m = /^packages\/([^/]+)\//.exec(f);
	if (m !== null && packages.has(m[1])) {
		const reached = withDependents(m[1]);
		const inLibrary = reached.find(p => libraryUses.has(packages.get(p).name));
		if (inLibrary !== undefined) return { kind : 'everything', specs : null, why : `${f}: src/ imports ${packages.get(inLibrary).name}` };
		const own = reached.map(p => path.join('packages', p, 'test') + path.sep);
		const names = reached.map(p => packages.get(p).name);
		return { kind : `package ${m[1]}`, specs : specs.filter(s => own.some(d => s.startsWith(d)) || names.some(n => source.get(s).includes(n))) };
	}
	if (/^src\/.*\.tsx?$/.test(f) && f !== 'src/index.ts' && library().imports.has(f)) {
		const reached = importers(library(), f);
		const words = [ ...library().names ].filter(([ , from ]) => [ ...from ].some(m => reached.has(m))).map(([ n ]) => n);
		return { kind : 'src', specs : specs.filter(s => {
			const r = reach(s);
			return r.every !== null || [ ...r.direct ].some(d => reached.has(d)) || words.some(w => r.words.has(w));
		}) };
	}
	if (f.startsWith('editor/') && bundled().has(f)) {
		return { kind : 'editor', specs : specs.filter(s => {
			const e = reach(s).editor;
			return e === 'all' || (e !== null && [ ...e ].some(x => inputs(x) === null || inputs(x).has(f)));
		}) };
	}
	return { kind : 'everything', specs : null, why : f };
}

const cases = named.map(caseOf);
const everything = cases.find(c => c.specs === null) ?? (named.length === 0 ? { why : 'no change' } : null);
const picked = everything !== null ? specs : specs.filter(s => cases.some(c => c.specs.includes(s)));
// the cases met, specs first and docs last: "docs only", "spec only", "package sketch", "spec, package sketch, docs"
const order = k => k === 'spec' ? 0 : k === 'docs' ? 2 : 1;
const kinds = [ ...new Set(cases.map(c => c.kind)) ].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
const caseName = everything !== null ? `everything (${everything.why})`
	: kinds.length === 1 && (kinds[0] === 'docs' || kinds[0] === 'spec') ? `${kinds[0]} only` : kinds.join(', ');
const count = n => `${n} spec${n === 1 ? '' : 's'}`;
const untagged = `${caseName}: ${count(picked.length)}`;

// --- the @slow tests: of the touched spec files and of the specs that name a touched source file ---

// the prefixes a spec's `// gate:fast draws:` lines name
const DRAWS = /^\s*\/\/\s*gate:fast draws:(.*)$/gm;
const drawsFrom = spec => [ ...source.get(spec).matchAll(DRAWS) ].flatMap(m => m[1].trim().split(/\s+/).filter(Boolean));
const draws = new Map(specs.filter(hasSlow).map(s => [ s, drawsFrom(s) ]).filter(e => e[1].length > 0));

const slow = new Set();
for (const f of changed) {
	if (source.has(f) && hasSlow(f)) slow.add(f);
	const m = /^(?:packages\/([^/]+)\/)?src\/(?:.*\/)?([A-Za-z0-9_]+)\.ts$/.exec(f);
	if (m === null) continue;
	const word = new RegExp('\\b' + m[2] + '\\b');
	// a package's file is looked for only in the specs that can reach it: its own, and those that name the package
	const reaches = s => m[1] === undefined || s.startsWith(path.join('packages', m[1], 'test')) || source.get(s).includes(`@nurbs-ts/${m[1]}`);
	for (const s of specs) if (hasSlow(s) && reaches(s) && word.test(source.get(s))) slow.add(s);
}
// a drawing path deleted or renamed counts too, by both names
for (const f of named) for (const [ s, prefixes ] of draws) if (prefixes.some(p => f.startsWith(p))) slow.add(s);
const slowSpecs = [ ...slow ].sort();

// --- the editor's type check: when a file under editor/ changes (#604), deleted ones included ---
const editorFiles = named.filter(f => f.startsWith('editor/'));
const editorTypes = editorFiles.length > 0;

const names = list => list.map(f => path.basename(f)).join(' ') || 'none';
console.log(`gate:fast: ${named.length} files changed since ${onto} (${base.slice(0, 8)})`);
console.log(`gate:fast: untagged tests, ${untagged}${everything !== null ? '' : `: ${names(picked)}`}`);
console.log(`gate:fast: @slow tests of ${slowSpecs.length} spec files: ${names(slowSpecs)}`);
console.log(`gate:fast: editor type check: ${editorTypes ? `yes (${editorFiles.length} file${editorFiles.length === 1 ? '' : 's'} under editor/)` : 'no (nothing under editor/ changed)'}`);
// the changed file that pulled each chosen spec in (the first, in path order)
if (everything === null) for (const s of picked) console.log(`gate:fast:   ${path.basename(s)} <- ${named[cases.findIndex(c => c.specs.includes(s))]}`);
if (listOnly) process.exit(0);

const mocha = path.join('node_modules', '.bin', 'mocha');
// mocha adds the files named on its command line to the config's spec list, so the runs that name files take their
// settings from here (the config's, root hooks included)
const config = createRequire(import.meta.url)(path.resolve('.mocharc.cjs'));
const own = [ '--no-config', '--forbid-only', '--timeout', String(config.timeout), ...config.require.flatMap(r => [ '--require', r ]) ];
const jobs = [ '--jobs', String(workers.count) ];
async function run(label, grep, argv, files) {
	const t0 = Date.now();
	const r = await runWatched({ label : `gate:fast: ${label}`, cmd : mocha, argv : [ ...grep, ...jobs, ...argv ], files, env : workerEnv(),
		rerun : f => [ mocha, [ ...own, ...grep, f ] ] });
	const s = Math.round((Date.now() - t0) / 1000);
	console.log(`gate:fast: ${label} ${r.ok ? 'passed' : r.hung ? 'HUNG and was stopped' : 'FAILED'} in ${s} s`);
	return r.ok;
}

const notSlow = [ '--grep', '@slow', '--invert' ];
let ok = true;
if (editorTypes) {
	const t0 = Date.now();
	const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
	ok = spawnSync(npm, [ 'run', '--silent', 'typecheck:editor' ], { stdio : 'inherit' }).status === 0;
	console.log(`gate:fast: editor type check ${ok ? 'passed' : 'FAILED'} in ${Math.round((Date.now() - t0) / 1000)} s`);
}
// every spec: the config's own list (mocha would add files named here to it); some: named, with the config's settings
if (everything !== null) ok = await run('untagged tests', notSlow, [], specs) && ok;
else if (picked.length > 0) ok = await run(`untagged tests (${untagged})`, notSlow, [ ...own, '--parallel', ...picked ], picked) && ok;
else console.log(`gate:fast: untagged tests: none to run (${untagged})`);
// once a step is red the gate's verdict is known: the @slow run would only load the machine (#659). gate:full still runs
// every test and reports every failure
const slowSkipped = !ok && slowSpecs.length > 0;
if (slowSkipped) console.log('gate:fast: @slow tests not run: an earlier step failed');
else if (slowSpecs.length > 0) ok = await run('@slow tests of the touched spec files', [ '--grep', '@slow' ], [ ...own, '--parallel', ...slowSpecs ], slowSpecs) && ok;

// the quick speed reading of the samples a change under src/ or packages/ touches (#371): a hint printed after green
// tests, never a verdict and never a failure; stopped, with its processes, at QUICK_LIMIT_S
if (ok && named.some(f => f.startsWith('src/') || f.startsWith('packages/'))) {
	await new Promise(resolve => {
		const p = spawn(process.execPath, [ path.join('scripts', 'speed', 'quick.mjs'), '--onto', onto ], { stdio: 'inherit', detached: true });
		const stop = setTimeout(() => { console.log(`speed:quick: stopped at ${QUICK_LIMIT_S} s`); try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } }, QUICK_LIMIT_S * 1000);
		p.on('close', () => { clearTimeout(stop); resolve(); });
		p.on('error', () => { clearTimeout(stop); resolve(); });
	});
}

// workbench reads this line into the commit's Tested-Affected trailer
const slowPart = `@slow of ${slowSpecs.map(f => path.basename(f, '.cjs')).join(', ') || 'none'}${slowSkipped ? ' not run, an earlier step failed' : ''}`;
console.log(`wb-summary: gate:fast (untagged tests of ${untagged}, ${slowPart}${editorTypes ? ', editor types' : ''})`);
process.exit(ok ? 0 : 1);
