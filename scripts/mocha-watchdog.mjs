// Runs a mocha command for the gates and stops it when it hangs (#272), so that a gate ends red with the failure instead
// of reading as "still running". See test/README.md, "When a run hangs".
//
// The run is alive while it prints, or while its tests finish: test/support/gateHooks.cjs appends each finished test to
// the file named by GATE_PROGRESS, from whichever worker ran it (a parallel run prints a spec file's results only when
// the whole file is done). When neither happens for `idleMs`, the run is stopped (its process group: mocha and its
// workers), the failures it had recorded are printed, and each spec file that had not finished is run again on its own
// without --parallel, under the same watch, so that its failure is printed in full or the file that hangs is named. A run
// that was stopped fails, whatever the reruns give.
//
// Before its first sign of life (text printed or a test finished), a run is still starting: mocha loads its config and
// the spec files, which on a busy machine can take longer than a short quiet limit (#309: a serial rerun's start-up went
// past the watchdog test's 1.5 s at a load average of 24). The start-up has its own limit, `startMs`, which defaults to
// `idleMs`, so that a test can keep a short quiet limit without counting a slow start-up as a hang.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os, { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * How long a run may go without printing anything and without finishing a test before it is taken as hung: 10 minutes,
 * the longest time budget a test declares (`budget(600000)`, test/support/budget.cjs). A budget is the suite's own word
 * that a test may run that long, so a quieter limit could call a legal test hung; test/testGateWatchdog.cjs checks that
 * no declared budget exceeds it. The slowest test takes about 70 s on four cores (the nightly report, 2026-12-02), and
 * parallel workers finish tests all the time, so the limit only ever runs out on a real hang. Under coverage the gate
 * multiplies it by `budget.COVERAGE_SLOWDOWN`, as the budgets are.
 */
export const IDLE_LIMIT_MS = 10 * 60 * 1000;

// the signals a gate is ended by (Ctrl-C, workbench's SIGTERM, a closed terminal): forwarded to the run's group
const FORWARDED = [ 'SIGINT', 'SIGTERM', 'SIGHUP' ];

const sleep = ms => new Promise(res => setTimeout(res, ms));

// runs `cmd argv` in its own process group, its output passed through; resolves with its exit code, or with null and
// `hung` when it was quiet for `idleMs` after its first sign of life, or for `startMs` before it (the group is then
// killed); `quietMs` is the limit that ran out. `progress` is the file the hooks append to.
// The group is the run's own (so that a hung run is killed with all its workers), which also means it does not die with
// the gate: a signal that ends the gate is passed on to the group, and whatever ends the gate kills the group.
function watch(cmd, argv, { env = {}, idleMs, startMs, progress }) {
	return new Promise(resolve => {
		const child = spawn(cmd, argv, { stdio : [ 'ignore', 'pipe', 'pipe' ], detached : true, env : { ...process.env, ...env, GATE_PROGRESS : progress } });
		let closed = false;
		const killGroup = sig => { if (!closed) try { process.kill(-child.pid, sig); } catch { /* already gone */ } };
		const onExit = () => killGroup('SIGKILL');
		const onSignal = sig => { killGroup(sig); process.exit(128 + os.constants.signals[sig]); };
		process.on('exit', onExit);
		for (const s of FORWARDED) process.on(s, onSignal);
		let last = Date.now(), seen = 0, hung = false, alive = false;
		// mocha's reporter prints a blank line as the run starts, before any spec file is loaded: only printed text is a
		// sign of life
		const live = text => { alive = alive || text.trim() !== ''; last = Date.now(); };
		child.stdout.on('data', d => { live(String(d)); process.stdout.write(d); });
		child.stderr.on('data', d => { live(String(d)); process.stderr.write(d); });
		const timer = setInterval(() => {
			const n = progressLines(progress).length;
			if (n !== seen) { seen = n; alive = true; last = Date.now(); }
			if (Date.now() - last < (alive ? idleMs : startMs)) return;
			hung = true;
			clearInterval(timer);
			killGroup('SIGKILL');
		}, Math.min(5000, Math.max(100, Math.min(idleMs, startMs) / 10)));
		child.on('close', code => {
			closed = true;
			clearInterval(timer);
			process.off('exit', onExit);
			for (const s of FORWARDED) process.off(s, onSignal);
			resolve({ code : hung ? null : code, hung, quietMs : alive ? idleMs : startMs });
		});
	});
}

// the hooks' records so far, one JSON object per line; a line that does not parse (one being written as it is read) is
// skipped, not the whole file
function progressLines(file) {
	let text;
	try { text = readFileSync(file, 'utf8'); } catch { return []; }
	const out = [];
	for (const l of text.split('\n')) {
		if (l === '') continue;
		try { out.push(JSON.parse(l)); } catch { /* a partial line */ }
	}
	return out;
}

/**
 * Runs mocha under the watchdog.
 *
 * @param {object} o
 * @param {string} o.label what the gate calls this run (printed)
 * @param {string} o.cmd the command (mocha, or c8 around it)
 * @param {Array<string>} o.argv its arguments
 * @param {Array<string>} o.files the spec files the run covers, to tell which had not finished when it is stopped
 * @param {(file: string) => [string, Array<string>]} o.rerun the command and arguments that run one spec file on its own,
 *   without --parallel
 * @param {object} [o.env] added to the environment
 * @param {number} [o.idleMs] the quiet time that stops a run (default `IDLE_LIMIT_MS`)
 * @param {number} [o.startMs] the quiet time that stops a run before its first output or finished test, while mocha
 *   starts (default `idleMs`)
 * @returns {Promise<{ ok: boolean, hung: boolean, code: number | null, unfinished: Array<string> }>}
 */
export async function runWatched({ label, cmd, argv, files, rerun, env = {}, idleMs = IDLE_LIMIT_MS, startMs = idleMs }) {
	const dir = mkdtempSync(path.join(tmpdir(), 'gate-'));
	try {
		const progress = path.join(dir, 'progress.jsonl');
		const r = await watch(cmd, argv, { env, idleMs, startMs, progress });
		if (!r.hung) return { ok : r.code === 0, hung : false, code : r.code, unfinished : [] };

		const lines = progressLines(progress);
		const done = new Set(lines.filter(l => l.done).map(l => path.resolve(l.done)));
		const failed = lines.filter(l => l.failed);
		const unfinished = files.filter(f => !done.has(path.resolve(f)));
		console.log(`\n${label}: STOPPED: nothing printed and no test finished for ${Math.round(r.quietMs / 1000)} s (the run hung, test/README.md "When a run hangs").`);
		for (const f of failed) console.log(`${label}: failed before it stopped: ${path.relative(process.cwd(), f.failed)}: ${f.title}\n    ${f.message.split('\n').join('\n    ')}`);
		console.log(`${label}: ${unfinished.length} spec file(s) had not finished: ${unfinished.map(f => path.relative(process.cwd(), f)).join(' ') || 'none'}`);
		for (const [ i, f ] of unfinished.entries()) {
			const rel = path.relative(process.cwd(), f);
			console.log(`${label}: running ${rel} on its own, without --parallel`);
			const [ c, a ] = rerun(f);
			// each rerun has its own progress file: the lines of an earlier rerun would read as this one's sign of life
			const one = await watch(c, a, { env, idleMs, startMs, progress : path.join(dir, `rerun-${i}.jsonl`) });
			console.log(`${label}: ${rel} ${one.hung ? `HUNG on its own too (nothing for ${Math.round(one.quietMs / 1000)} s): stopped` : one.code === 0 ? 'passed on its own' : 'FAILED on its own (above)'}`);
		}
		return { ok : false, hung : true, code : null, unfinished };
	} finally {
		// let the killed group's pipes close before the folder goes
		await sleep(50);
		rmSync(dir, { recursive : true, force : true });
	}
}
