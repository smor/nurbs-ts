// The quick speed reading at push time (#371, Wanted 5): for a change under src/ or packages/, `gate:fast` ends with a
// short reading of the samples the change touches, against the merge base. It never blocks: it prints, and exits 0.
//
//   node scripts/speed/quick.mjs [--onto origin/main] [--budget <s>]
//
// It is a hint, not the verdict: the verdict is the nightly table's (nightly.mjs). It shows large changes (a few
// percent) at once, so that a slowdown is seen before the night. Within `--budget` seconds (110 by default, so that it
// adds at most about 2 minutes to the gate):
//
// 1. Not while a heavy job runs (quiet.mjs, without the load: the gate's own tests have just raised it); it says so.
// 2. The merge base built once in a worktree under the main checkout's `.claude/speed-quick/`, with this tree's
//    node_modules linked in (a change to package-lock.json gets no reading: the two builds would share one set of
//    dependencies). This tree's dist/ is the one the gate just built; uncommitted changes are read too, as the gate's.
// 3. The samples the change touches, by the newest coverage map the nightly table left (every sample when the change is
//    to shared code; no reading before the first map), quickest first by the map's rough time, those whose edit takes
//    under QUICK_MAX_MS, as many as the budget allows, each with the map's edit; the others are named.
// 4. Each one as the table times it, with fewer runs: the self-test (the change against itself), then the change against
//    the merge base, QUICK_RUNS runs over QUICK_PROCESSES pairs of fresh processes, --predictable-gc-schedule, a
//    settling edit before each. The line gives both orders, the balanced value and the self-test's spread.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadSamples, measureSample, orderLine, selfTest } from '../check-page/speed.mjs';
import { busyNow } from './quiet.mjs';
import { spreadOf, verdict } from './report.mjs';
import { BUILD_SETTINGS, isSource, MAP_VERSION, SHARED } from './select.mjs';

/** The runs of the quick reading: the fewest the table accepts (MIN_RUNS), over 4 pairs of processes (2 runs each). */
export const QUICK_RUNS = 8;
export const QUICK_PROCESSES = 4;
/** The longest edit the quick reading times, in ms: a longer one would take the whole budget alone. */
export const QUICK_MAX_MS = 600;
/** The whole reading's budget, in s: the gate's two minutes, with room for the gate's own end. */
export const QUICK_BUDGET_S = 110;

const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([ k ]) => !k.startsWith('GIT_')));
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: cleanEnv() }).trim();
const pct = x => `${x >= 0 ? '+' : ''}${(100 * x).toFixed(2)}%`;

/** The file a finished merge-base build holds (ignored by git: the worktree's .git/info is shared, so it is named as a build output). */
export const QUICK_BUILT = 'dist/.speed-quick-built';

/** How many merge-base builds the quick reading keeps (each lane may be on its own base). */
export const QUICK_KEEP = 3;

/** Removes all but the `keep` newest merge-base builds under `dir` (worktrees of the repository at `main`). */
export function pruneQuick(main, dir, keep) {
	const builds = readdirSync(dir).map(n => path.join(dir, n)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
	for (const d of builds.slice(keep)) {
		try { git(main, 'worktree', 'remove', '--force', d); } catch { /* not a worktree, or in use */ }
	}
}

/** The newest coverage map the nightly table left in `state`, or null. */
export function newestMap(state) {
	if (!existsSync(state)) return null;
	const files = readdirSync(state).filter(f => /^map-[0-9a-f]+\.json$/.test(f)).map(f => path.join(state, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
	for (const f of files) {
		try { const m = JSON.parse(readFileSync(f, 'utf8')); if (m.version === MAP_VERSION) return m; } catch { /* next */ }
	}
	return null;
}

/** The samples a change touches, by one map: `{ titles, why }` (`why` when every sample is touched). */
export function touched(titles, changed, map) {
	const sources = changed.filter(isSource);
	const shared = sources.find(f => SHARED.some(d => f.startsWith(d)));
	if (map === null) return { titles, why: 'there is no coverage map yet' };
	if (shared !== undefined) return { titles, why: `a change to shared code (${shared})` };
	return { titles: titles.filter(t => { const e = map.samples[t]; return !e || !Array.isArray(e.files) || sources.some(f => e.files.includes(f)); }), why: null };
}

async function run(argv, log) {
	const t0 = Date.now();
	const opt = { onto: 'origin/main', budget: String(QUICK_BUDGET_S) };
	for (let i = 0; i < argv.length; i++) {
		const k = argv[i].slice(2);
		if (argv[i].startsWith('--') && k in opt) opt[k] = argv[++i]; else throw new Error(`unknown option ${argv[i]}`);
	}
	const left = () => Number(opt.budget) * 1000 - (Date.now() - t0);
	const root = git(process.cwd(), 'rev-parse', '--show-toplevel');
	const base = git(root, 'merge-base', 'HEAD', opt.onto);
	const changed = [ ...new Set([ ...git(root, 'diff', '--name-only', '--no-renames', base).split('\n'), ...git(root, 'ls-files', '--others', '--exclude-standard').split('\n') ]) ].filter(Boolean);
	if (!changed.some(isSource)) return log('no change under src/ or packages/: no reading');
	if (changed.some(f => BUILD_SETTINGS.test(f))) return log('the build\'s settings changed (a package.json, the lock file or a tsconfig): no reading; the nightly table times every sample');
	const busy = busyNow({ withLoad: false });
	if (busy.length > 0) return log(`no reading, the machine is busy: ${busy.join('; ')}`);

	const main = path.dirname(git(root, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
	const before = path.join(main, '.claude', 'speed-quick', base.slice(0, 12));
	// a build counts once it finished (QUICK_BUILT, written last): one stopped half-way is made again
	if (!existsSync(path.join(before, QUICK_BUILT))) {
		if (!existsSync(path.join(before, '.git'))) git(main, 'worktree', 'add', '-q', '--detach', before, base);
		if (!existsSync(path.join(before, 'node_modules'))) symlinkSync(path.join(root, 'node_modules'), path.join(before, 'node_modules'));
		const b = spawnSync('npm', [ 'run', 'build' ], { cwd: before, encoding: 'utf8', env: cleanEnv() });
		if (b.status !== 0) return log(`no reading: the merge base ${base.slice(0, 8)} does not build`);
		writeFileSync(path.join(before, QUICK_BUILT), new Date().toISOString() + '\n');
		log(`built the merge base ${base.slice(0, 8)} in ${Math.round((Date.now() - t0) / 1000)} s`);
		pruneQuick(main, path.dirname(before), QUICK_KEEP);
	}

	const map = newestMap(path.join(main, '.cache', 'speed-nightly'));
	if (map === null) return log('no reading: there is no coverage map yet (the nightly table makes one)');
	const samples = await loadSamples(root);
	const pick = touched(samples.map(s => s.title), changed, map);
	log(`${pick.titles.length} of ${samples.length} samples touched${pick.why ? ` (${pick.why})` : ''}, by the coverage map of ${map.commit.slice(0, 8)}`);
	// the short edits first, by the map's rough time; the edit is the map's (the number the table edits)
	const chosen = [];
	for (const s of samples.filter(x => pick.titles.includes(x.title))) {
		const e = map.samples[s.title];
		if (!e || typeof e.ms !== 'number' || e.ms >= QUICK_MAX_MS) { log(`not read: ${s.title} (${!e || e.error ? 'not in the map' : typeof e.ms !== 'number' ? 'an edit named by hand' : `an edit of ${Math.round(e.ms)} ms`}; the nightly table times it)`); continue; }
		chosen.push({ s, e });
	}
	chosen.sort((x, y) => x.e.ms - y.e.ms);
	for (const { s, e } of chosen) {
		// a self-test and a table: 2 x 4 pairs of processes (about 3 s each to start) and about 100 edits of `ms` in all
		if (left() < 25_000 + 100 * e.ms) { log(`not read: ${s.title} (out of time)`); continue; }
		const keys = e.edit.split('.');
		const edit = { path: e.edit, keys, base: keys.reduce((x, k) => x?.[k], s.doc), given: false };
		if (edit.base === undefined) { log(`not read: ${s.title} (the map's edit ${e.edit} is not in its document any more)`); continue; }
		const settings = { runs: QUICK_RUNS, edit, processes: QUICK_PROCESSES };
		const st = await selfTest(s, root, settings);
		const row = await measureSample(s, { roots: { before, after: root } }, settings);
		const v = verdict(row, st);
		// a before build that cannot draw the sample times an empty answer (#461): no hint from that
		if (row.beforeDraws && !row.beforeDraws.ok) { log(`not read: ${s.title} (the before build does not draw it: ${row.beforeDraws.why})`); continue; }
		log(`${s.title}: ${pct(row.added)} balanced (${orderLine(row.orders)}); self-test ±${(100 * spreadOf(st)).toFixed(2)}%${st.ok ? '' : ' (failed: the machine is noisy, read nothing into it)'}; ${v.slower ? 'LOOKS SLOWER' : 'not slower'}`);
	}
	log(`done in ${Math.round((Date.now() - t0) / 1000)} s. A hint only: the nightly table on main is the verdict (docs/check-pages.md, "Speed is proven every night")`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	const log = m => console.log(`speed:quick: ${m}`);
	try { await run(process.argv.slice(2), log); } catch (e) { log(`no reading: ${e && e.message || e}`); }
	process.exit(0);
}
