// The nightly speed table on main (#371; the owner's decision of 2026-12-14: no slowdown stays).
//
//   npm run speed:nightly [-- --ref <commit>] [--repo owner/name] [--plan] [--wait <minutes>]
//
// Run after `gate:full` has finished, never beside it: workbench.json's night job runs `wb nightly` and then this, in
// the nightly worktree (main as gate:full tested it). It times main (`--ref`, HEAD by default) against the last timed
// night's main, with the speed table's method unchanged (scripts/check-page/speed.mjs: the self-test before every
// verdict, 42 runs over 21 pairs of fresh processes, the balanced estimate, `--predictable-gc-schedule`), and only the
// samples whose source files changed (select.mjs, with the coverage map of map.mjs); the others are listed as skipped,
// with the reason. A sample with an open slowdown issue is timed again against that issue's baseline.
//
// 1. Quiet first (quiet.mjs): while a gate, a build, a test run, a headless browser or another repository's workbench
//    job runs, or the load is high, it waits (up to `--wait` minutes, 180 by default), saying why in the log, and then
//    refuses (exit 3, nothing timed). A heavy job that starts while a sample is timed stops that sample's processes; the
//    sample is timed again from the start once the machine is quiet.
// 2. Builds: a detached worktree per commit under the main checkout's `.claude/speed-nightly/`, `npm ci` and
//    `npm run build` in each (reused while their commit is needed).
// 3. The coverage map of tonight's main (`.cache/speed-nightly/map-<sha>.json`), made once per commit.
// 4. Each chosen sample timed by speed.mjs, one per invocation (`--only`: each with its own self-test), and judged by
//    report.mjs's `verdict`. A slower row opens an issue (perf, ready-for-agent), or comments on the open one; a row of
//    an open issue that no longer reads slower closes it.
// 5. Opening (#541, opening.mjs): the pottery shelf and one other sample with several outputs opened on tonight's main,
//    each in fresh processes, four moments each (first piece, all built, first piece sharp, all sharp), printed beside
//    the last reading of each. Read, not judged: no verdict and no issue. A heavy job still running when an opening ends
//    voids that reading; an opening that fails, or takes over 30 minutes, is that sample's "no reading", not the night's end.
// 6. The night's record: `.cache/speed-nightly/latest.md` and one line in `history.jsonl`. The last timed commit moves
//    to tonight's main only when every chosen sample got a verdict; otherwise the next night times the changes of both.
//
// Exit codes: 0 the night was timed (a slower row is an issue, not a failure), 1 an error, 3 refused (a busy machine).
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadSamples } from '../check-page/speed.mjs';
import { makeMap } from './map.mjs';
import { OPENING_SAMPLES, openingLine, timeOpening } from './opening.mjs';
import { busyNow } from './quiet.mjs';
import { commentText, issueText, mergedSince, openIssue, openSlowdowns, report, verdict } from './report.mjs';
import { changedFiles, MAP_VERSION, SAMPLE_SETTINGS, select } from './select.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** The exit code of a night refused because the machine stayed busy. */
export const REFUSED = 3;
/** How often a running sample checks that no heavy job has started, in ms. */
export const WATCH_MS = 30_000;
/** How many times a sample stopped by a heavy job is started again before the night gives it no verdict. */
export const RESTARTS = 3;

// git without the variables a hook sets (GIT_DIR would point every command at the hook's repository)
const cleanEnv = env => Object.fromEntries(Object.entries(env).filter(([ k ]) => !k.startsWith('GIT_')));
const gitIn = (cwd, env) => (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: cleanEnv(env) }).trim();

/** The main checkout of the repository around `cwd` (the folder of its common git directory). */
export function mainCheckout(cwd, env = process.env) {
	return path.dirname(gitIn(cwd, env)('rev-parse', '--path-format=absolute', '--git-common-dir'));
}

/** owner/name of a GitHub remote URL, or null. */
export function repoOf(url) {
	const m = /github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/.exec(url.trim());
	return m === null ? null : m[1];
}

const readJson = f => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

/**
 * The last reading of each sample's opening in `history.jsonl` (the `opening` of its lines, newest first): one row per
 * sample, from the last night that read it (a refused row is not a reading), or `[]`.
 */
export function lastOpenings(history) {
	if (!existsSync(history)) return [];
	const lines = readFileSync(history, 'utf8').split('\n').filter(Boolean), found = new Map();
	for (let i = lines.length - 1; i >= 0; i--) {
		let h;
		try { h = JSON.parse(lines[i]); } catch { continue; /* a torn line */ }
		for (const r of Array.isArray(h.opening) ? h.opening : []) if (!r.refused && !found.has(r.title)) found.set(r.title, r);
	}
	return [ ...found.values() ];
}

/**
 * A built tree of `sha`: a detached worktree under `work`, `npm ci` and `npm run build` in it; reused when it is already
 * at that commit, clean and built.
 */
export function buildOf({ main, work, sha, env, log }) {
	const dir = path.join(work, sha.slice(0, 12));
	const git = gitIn(main, env);
	if (existsSync(path.join(dir, '.git'))) {
		const at = gitIn(dir, env);
		if (at('rev-parse', 'HEAD') === sha && at('status', '--porcelain') === '' && existsSync(path.join(dir, 'dist', 'index.js'))) return dir;
		at('checkout', '-q', '--detach', sha);
		at('reset', '-q', '--hard', sha);
	} else {
		mkdirSync(work, { recursive: true });
		git('worktree', 'add', '-q', '--detach', dir, sha);
	}
	for (const [ cmd, args ] of [ [ 'npm', [ 'ci', '--prefer-offline', '--no-audit', '--no-fund' ] ], [ 'npm', [ 'run', 'build' ] ] ]) {
		const t0 = Date.now();
		const r = spawnSync(cmd, args, { cwd: dir, encoding: 'utf8', env: cleanEnv(env) });
		if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed in ${dir}:\n${(r.stdout + r.stderr).trim().split('\n').slice(-15).join('\n')}`);
		log(`built ${sha.slice(0, 8)}: ${cmd} ${args[0] === 'run' ? args.join(' ') : args[0]} in ${Math.round((Date.now() - t0) / 1000)} s`);
	}
	return dir;
}

/** Removes the worktrees under `work` whose commit is not in `keep` (only those this script made: one folder each). */
export function pruneBuilds({ main, work, keep, env, log }) {
	if (!existsSync(work)) return;
	for (const name of readdirSync(work)) {
		if (keep.some(sha => sha.startsWith(name))) continue;
		const dir = path.join(work, name);
		try { gitIn(main, env)('worktree', 'remove', '--force', dir); log(`removed the build of ${name.slice(0, 8)}`); } catch { /* not a worktree */ }
	}
}

/**
 * Waits until no heavy job runs (`quiet` returns the reasons, empty when quiet), saying so in the log when the reasons
 * change; returns the reasons still there when `budget` ms ran out (empty when quiet).
 */
export async function waitQuiet({ quiet, budget, poll, log }) {
	const end = Date.now() + budget;
	let told = '';
	for (;;) {
		const why = quiet();
		if (why.length === 0) { if (told !== '') log('the machine is quiet again'); return []; }
		if (Date.now() + poll > end) return why;
		const now = why.join('; ');
		if (now !== told) { log(`waiting, the machine is busy: ${now}`); told = now; }
		await sleep(poll);
	}
}

/**
 * Times one sample with speed.mjs in a process group of its own, stopping it when a heavy job starts. Resolves
 * `{ data }` (speed.mjs's record), `{ refused }` (speed.mjs refused: a failing self-test, an edit it cannot make) or
 * `{ stopped }` (a heavy job started: the reasons).
 */
export function timeSample({ argv, quiet, watchMs = WATCH_MS, env, log }) {
	return new Promise(resolve => {
		const out = argv[argv.indexOf('--out') + 1];
		const p = spawn(process.execPath, [ path.join(here, '..', 'check-page', 'speed.mjs'), ...argv ], { detached: true, stdio: [ 'ignore', 'ignore', 'pipe' ], env: cleanEnv(env) });
		let err = '', stopped = null;
		p.stderr.on('data', d => { err += d; for (const l of String(d).split('\n').filter(Boolean)) log(`  ${l}`); });
		const timer = setInterval(() => {
			const why = quiet();
			if (why.length > 0 && stopped === null) {
				stopped = why;
				log(`a heavy job started, stopping this sample: ${why.join('; ')}`);
				try { process.kill(-p.pid, 'SIGTERM'); } catch { /* already gone */ }
			}
		}, watchMs);
		p.on('close', code => {
			clearInterval(timer);
			if (stopped !== null) return resolve({ stopped });
			if (code === 0) return resolve({ data: JSON.parse(readFileSync(out, 'utf8')) });
			resolve({ refused: err.trim().split('\n').filter(l => !l.startsWith(' ')).at(-1) ?? `speed.mjs ended with ${code}` });
		});
	});
}

/** The settings of a run, in words, for the issues. */
const settingsOf = data => `${data.runs} runs over ${data.processes} pairs of processes, ${data.gc === 'predictable' ? '--predictable-gc-schedule' : `--gc ${data.gc}`}, a settling edit before each, the self-test first`;

/**
 * The night. Options are the command line's (`parse`); `deps` stand in for the parts a test replaces: `quiet()` (the
 * heavy jobs running), `speed(argv)` (one sample timed: `{ data } | { refused } | { stopped }`), `now()`.
 * @returns the exit code
 */
export async function nightly(o, deps = {}) {
	const env = o.env ?? process.env;
	const lines = [];
	const log = m => { lines.push(m); (o.log ?? console.log)(`speed:nightly: ${m}`); };
	const quiet = deps.quiet ?? (withLoad => busyNow({ env, withLoad }));
	const now = deps.now ?? (() => new Date());
	const main = o.main ?? mainCheckout(o.cwd, env);
	const state = o.state ?? path.join(main, '.cache', 'speed-nightly');
	const work = o.work ?? path.join(main, '.claude', 'speed-nightly');
	mkdirSync(state, { recursive: true });
	const git = gitIn(o.cwd, env);
	const after = git('rev-parse', `${o.ref}^{commit}`);
	const repo = o.repo ?? repoOf(git('remote', 'get-url', 'origin'));
	if (repo === null) throw new Error('give --repo owner/name: the origin remote is not on GitHub');
	const stateFile = path.join(state, 'state.json');
	const st = readJson(stateFile) ?? {};
	const night = now().toISOString().slice(0, 10);
	const record = extra => {
		const md = [ `# Speed, the night of ${night}: main ${after.slice(0, 8)}`, '', ...lines.map(l => `- ${l}`), '' ].join('\n');
		writeFileSync(path.join(state, 'latest.md'), md);
		appendFileSync(path.join(state, 'history.jsonl'), JSON.stringify({ at: now().toISOString(), after, ...extra }) + '\n');
	};

	// the baseline: the last timed night's main; on the first night, --before, or main as it was 24 hours ago
	let before = st.lastTimed ?? null;
	if (before === null) {
		const ago = o.before ?? git('rev-list', '-1', '--first-parent', '--before=24 hours ago', after);
		before = ago === '' ? after : git('rev-parse', `${ago}^{commit}`);
		log(`no night was timed before: main ${before.slice(0, 8)} is the baseline`);
	}
	const open = deps.open ?? (() => openSlowdowns(repo, env));
	const slowdowns = open();
	if (before === after && slowdowns.length === 0) {
		log(`nothing merged since the last timed night (${after.slice(0, 8)}), and no slowdown is open: nothing to time`);
		record({ before, timed: [], skipped: 'all', slower: [] });
		return 0;
	}

	// 1. quiet first
	const budget = o.wait * 60_000;
	let why = await waitQuiet({ quiet: () => quiet(true), budget, poll: o.poll, log });
	if (why.length > 0) {
		log(`refused: the machine stayed busy for ${o.wait} minutes (${why.join('; ')}); nothing timed, the next night times these changes too`);
		record({ before, refused: why });
		return REFUSED;
	}

	// 2. the builds
	const roots = new Map((o.rootOf ?? []).map(([ sha, dir ]) => [ git('rev-parse', `${sha}^{commit}`), dir ]));
	const rootOf = sha => {
		if (!roots.has(sha)) roots.set(sha, buildOf({ main, work, sha, env, log }));
		return roots.get(sha);
	};
	const afterRoot = rootOf(after);
	const titles = (await loadSamples(afterRoot)).map(s => s.title);

	// 3. the maps and the choice
	const mapFile = sha => path.join(state, `map-${sha}.json`);
	let afterMap = readJson(mapFile(after));
	if (afterMap === null || afterMap.version !== MAP_VERSION || afterMap.commit !== after) {
		afterMap = deps.makeMap ? await deps.makeMap(afterRoot) : await makeMap(afterRoot, { log });
		writeFileSync(mapFile(after), JSON.stringify(afterMap, null, '\t') + '\n');
	}
	const changed = before === after ? [] : changedFiles(o.cwd, before, after, cleanEnv(env));
	const choice = select({ titles, changed, maps: { before: readJson(mapFile(before)), after: afterMap }, commits: { before, after } });
	log(`${changed.length} files changed between ${before.slice(0, 8)} and ${after.slice(0, 8)}`);
	for (const t of choice.timed) log(`to time: ${t.title}: ${t.why}`);
	for (const t of choice.skipped) log(`skipped: ${t.title}: ${t.why}`);
	const jobs = choice.timed.map(t => ({ title: t.title, before, issue: null }));
	for (const s of slowdowns) {
		if (!titles.includes(s.title)) { log(`issue #${s.number}: its sample "${s.title}" is no longer in editor/samples.ts`); continue; }
		const sha = git('rev-parse', `${s.before}^{commit}`);
		const at = jobs.findIndex(j => j.title === s.title);
		const job = { title: s.title, before: sha, issue: s.number };
		if (at >= 0) jobs[at] = job; else jobs.push(job);
		log(`to time: ${s.title}: issue #${s.number} is open, against its baseline ${sha.slice(0, 8)}`);
	}
	if (o.plan) { log('--plan: nothing timed'); return 0; }

	// 4. each sample, its verdict and its issue
	const stamp = now().toISOString().replace(/[:.]/g, '-');
	const rows = path.join(state, 'nights', stamp);
	mkdirSync(rows, { recursive: true });
	const results = [];
	for (const [ i, job ] of jobs.entries()) {
		const beforeRoot = rootOf(job.before);
		const set = SAMPLE_SETTINGS[job.title] ?? {};
		const out = path.join(rows, `${i}.json`);
		const argv = [ '--root', afterRoot, '--before', beforeRoot, '--only', job.title, '--runs', String(o.runs), '--processes', String(set.processes ?? o.processes),
			...(set.edit ? [ '--edit', set.edit ] : []), '--out', out ];
		let r = { stopped: [ 'not started' ] };
		for (let k = 0; k <= RESTARTS && r.stopped; k++) {
			why = await waitQuiet({ quiet: () => quiet(true), budget, poll: o.poll, log });
			if (why.length > 0) { r = { refused: `the machine stayed busy (${why.join('; ')})` }; break; }
			log(`timing ${job.title} against ${job.before.slice(0, 8)}${k > 0 ? ` (again, ${k})` : ''}`);
			r = deps.speed ? await deps.speed(argv) : await timeSample({ argv, quiet: () => quiet(false), env, log });
		}
		if (r.stopped) r = { refused: `stopped ${RESTARTS + 1} times by heavy jobs` };
		if (r.refused) { log(`no verdict on ${job.title}: ${r.refused}`); results.push({ ...job, verdict: null, why: r.refused }); continue; }
		const data = r.data, row = data.samples.find(s => s.title === job.title);
		const selfTest = data.selfTest?.rows?.find(t => t.title === job.title) ?? null;
		const drawn = row?.beforeDraws ?? null;
		if (!row || row.edit === null || selfTest === null || !selfTest.ok || (drawn !== null && !drawn.ok)) {
			const w = !row ? 'no row' : row.edit === null ? row.reason : selfTest === null || !selfTest.ok ? 'no passing self-test on this sample'
				: `the before build ${job.before.slice(0, 8)} does not draw this sample: ${drawn.why}`;
			log(`no verdict on ${job.title}: ${w}`);
			results.push({ ...job, verdict: null, why: w });
			continue;
		}
		const v = { ...verdict(row, selfTest), selfTest };
		const commits = { before: job.before, after };
		log(`${job.title}: ${v.slower ? 'SLOWER' : 'not slower'}: balanced ${v.added >= 0 ? '+' : ''}${(100 * v.added).toFixed(2)}%; ${v.why}`);
		const text = { row, v, commits, night, settings: settingsOf(data) };
		if (job.issue !== null) {
			report(repo, job.issue, commentText(text), { env, close: !v.slower });
			log(`issue #${job.issue}: ${v.slower ? 'still slower, said so' : 'no longer slower, said so and closed it'}`);
		} else if (v.slower) {
			const n = openIssue(repo, issueText({ ...text, prs: mergedSince(o.cwd, job.before, after, cleanEnv(env)) }), env);
			log(`issue #${n} opened for ${job.title}`);
			job.issue = n;
		}
		results.push({ ...job, verdict: v.slower ? 'slower' : 'not slower', added: v.added, spread: v.spread });
	}

	// 5. opening, beside the last night's reading
	const was = lastOpenings(path.join(state, 'history.jsonl'));
	const opening = [];
	for (const c of OPENING_SAMPLES) {
		let row;
		if (!titles.includes(c.title)) row = { title: c.title, refused: 'it is no longer in editor/samples.ts' };
		else {
			why = await waitQuiet({ quiet: () => quiet(true), budget, poll: o.poll, log });
			if (why.length > 0) row = { title: c.title, refused: `the machine stayed busy (${why.join('; ')})` };
			else {
				log(`opening ${c.title} on ${after.slice(0, 8)}, ${c.runs} fresh process${c.runs === 1 ? '' : 'es'}`);
				// an opening that fails is that sample's "no reading", never the night's end: the verdicts above are recorded
				try { row = deps.opening ? await deps.opening({ root: afterRoot, title: c.title, runs: c.runs }) : timeOpening({ root: afterRoot, title: c.title, runs: c.runs }); }
				catch (e) { row = { title: c.title, refused: `it failed: ${e && e.message || e}` }; }
				const still = quiet(false);
				if (!row.refused && still.length > 0) row = { title: c.title, refused: `a heavy job was running when it ended (${still.join('; ')})` };
			}
		}
		log(openingLine(row, was.find(r => r.title === c.title) ?? null));
		opening.push(row);
	}

	// 6. the record, and the baseline of the next night
	const complete = results.every(x => x.verdict !== null);
	if (complete) {
		writeFileSync(stateFile, JSON.stringify({ lastTimed: after, at: now().toISOString() }, null, '\t') + '\n');
		log(`the last timed night is now main ${after.slice(0, 8)}`);
	} else log(`some samples got no verdict: the next night times the changes since ${before.slice(0, 8)} again`);
	if (o.rootOf === undefined) pruneBuilds({ main, work, keep: [ after, ...(complete ? [] : [ before ]), ...results.filter(x => x.issue !== null).map(x => x.before) ], env, log });
	record({ before, timed: results, skipped: choice.skipped.map(s => s.title), slower: results.filter(x => x.verdict === 'slower').map(x => x.title), opening });
	return 0;
}

/** The command line's options. */
export function parse(argv, cwd = process.cwd()) {
	const o = { cwd, ref: 'HEAD', repo: null, before: null, state: null, work: null, runs: 42, processes: 21, wait: 180, poll: 60_000, plan: false };
	const rootOf = [];
	for (let i = 0; i < argv.length; i++) {
		const a = argv[i];
		if (a === '--plan') o.plan = true;
		else if (a === '--root-of') { const [ sha, dir ] = argv[++i].split('='); rootOf.push([ sha, path.resolve(dir) ]); }
		else if ([ '--ref', '--repo', '--before', '--state', '--work' ].includes(a)) o[a.slice(2)] = argv[++i];
		else if ([ '--runs', '--processes', '--wait' ].includes(a)) o[a.slice(2)] = Number(argv[++i]);
		else if (a === '--poll') o.poll = Number(argv[++i]) * 1000;
		else throw new Error(`unknown option ${a}`);
	}
	for (const k of [ 'state', 'work' ]) if (o[k] !== null) o[k] = path.resolve(o[k]); else delete o[k];
	if (o.repo === null) delete o.repo;
	if (o.before === null) delete o.before;
	if (rootOf.length > 0) o.rootOf = rootOf;
	return o;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
	try {
		process.exit(await nightly(parse(process.argv.slice(2))));
	} catch (e) {
		console.error(`speed:nightly: ${e && e.message || e}`);
		process.exit(1);
	}
}
