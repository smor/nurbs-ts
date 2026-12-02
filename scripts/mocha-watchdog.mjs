// Runs a mocha command for the gates and stops it when it hangs (#272), so that a gate ends red with the failure instead
// of reading as "still running". See test/README.md, "When a run hangs".
//
// The run is alive while it prints, or while its tests finish: test/support/gateHooks.cjs appends each finished test to
// the file named by GATE_PROGRESS, from whichever worker ran it (a parallel run prints a spec file's results only when
// the whole file is done). When neither happens for `idleMs`, the run is stopped (its process group: mocha and its
// workers), the failures it had recorded are printed, and each spec file that had not finished is run again on its own
// without --parallel, under the same watch, so that its failure is printed in full or the file that hangs is named. A run
// that was stopped fails, whatever the reruns give.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * How long a run may go without printing anything and without finishing a test before it is taken as hung: 3 minutes.
 * The longest single test of the suite takes about 70 s on four cores (the nightly report, 2026-12-02), and parallel
 * workers finish tests all the time, so a working run is never this quiet. Under coverage the gate multiplies it by
 * `budget.COVERAGE_SLOWDOWN`, as the slow suites' budgets are.
 */
export const IDLE_LIMIT_MS = 3 * 60 * 1000;

const sleep = ms => new Promise(res => setTimeout(res, ms));

// runs `cmd argv` in its own process group, its output passed through; resolves with its exit code, or with null and
// `hung` when it was quiet for `idleMs` (the group is then killed). `progress` is the file the hooks append to.
function watch(cmd, argv, { env = {}, idleMs, progress }) {
	return new Promise(resolve => {
		const child = spawn(cmd, argv, { stdio : [ 'ignore', 'pipe', 'pipe' ], detached : true, env : { ...process.env, ...env, GATE_PROGRESS : progress } });
		let last = Date.now(), seen = 0, hung = false;
		child.stdout.on('data', d => { last = Date.now(); process.stdout.write(d); });
		child.stderr.on('data', d => { last = Date.now(); process.stderr.write(d); });
		const timer = setInterval(() => {
			const n = progressLines(progress).length;
			if (n !== seen) { seen = n; last = Date.now(); }
			if (Date.now() - last < idleMs) return;
			hung = true;
			clearInterval(timer);
			try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
		}, Math.min(5000, Math.max(100, idleMs / 10)));
		child.on('close', code => { clearInterval(timer); resolve({ code : hung ? null : code, hung }); });
	});
}

function progressLines(file) {
	try { return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)); } catch { return []; }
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
 * @returns {Promise<{ ok: boolean, hung: boolean, code: number | null, unfinished: Array<string> }>}
 */
export async function runWatched({ label, cmd, argv, files, rerun, env = {}, idleMs = IDLE_LIMIT_MS }) {
	const dir = mkdtempSync(path.join(tmpdir(), 'gate-'));
	try {
		const progress = path.join(dir, 'progress.jsonl');
		const r = await watch(cmd, argv, { env, idleMs, progress });
		if (!r.hung) return { ok : r.code === 0, hung : false, code : r.code, unfinished : [] };

		const lines = progressLines(progress);
		const done = new Set(lines.filter(l => l.done).map(l => path.resolve(l.done)));
		const failed = lines.filter(l => l.failed);
		const unfinished = files.filter(f => !done.has(path.resolve(f)));
		console.log(`\n${label}: STOPPED: nothing printed and no test finished for ${Math.round(idleMs / 1000)} s (the run hung, test/README.md "When a run hangs").`);
		for (const f of failed) console.log(`${label}: failed before it stopped: ${path.relative(process.cwd(), f.failed)}: ${f.title}\n    ${f.message.split('\n').join('\n    ')}`);
		console.log(`${label}: ${unfinished.length} spec file(s) had not finished: ${unfinished.map(f => path.relative(process.cwd(), f)).join(' ') || 'none'}`);
		for (const f of unfinished) {
			const rel = path.relative(process.cwd(), f);
			console.log(`${label}: running ${rel} on its own, without --parallel`);
			const [ c, a ] = rerun(f);
			const one = await watch(c, a, { env, idleMs, progress : path.join(dir, 'rerun.jsonl') });
			console.log(`${label}: ${rel} ${one.hung ? `HUNG on its own too (nothing for ${Math.round(idleMs / 1000)} s): stopped` : one.code === 0 ? 'passed on its own' : 'FAILED on its own (above)'}`);
		}
		return { ok : false, hung : true, code : null, unfinished };
	} finally {
		// let the killed group's pipes close before the folder goes
		await sleep(50);
		rmSync(dir, { recursive : true, force : true });
	}
}
