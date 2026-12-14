// Whether the machine is quiet enough to time (#371, Wanted 1): no gate, build, test run, headless browser or other
// repository's workbench job is running, and the load is low. The speed table refuses to start, and stops a sample to
// time it again later, while one runs, and says which in its log.
//
// What runs is read from `ps` (the one on the PATH, so that a test can stand one in) and from workbench's slots (the
// governor's files, `~/.cache/workbench/slots` or `$WB_SLOTS_DIR`: each holds the pid of a heavy job of some
// repository). This process, its ancestors (the night job's shell, whose command line names `wb nightly`) and its
// descendants (the table's own processes) never count.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** The command lines of heavy jobs: a pattern and the name the log gives it. */
export const HEAVY = Object.freeze([
	[ /\bgate:(?:fast|full)\b|scripts\/gate-(?:fast|full)\.mjs|scripts\/push-gate\.mjs/, 'a gate' ],
	[ /\bnpm(?:\.cmd)?\s+(?:run\s+)?(?:build|test|check|coverage|apps|editor|viewer|playground)\b/, 'a build or a test run' ],
	[ /\/tsc(?:\s|$)|\btsc\s+(?:-p|-b|--build|--noEmit)\b/, 'a TypeScript build' ],
	[ /\/(?:mocha|vitest|jest|c8)(?:\s|$)|\bnode_modules\/mocha\/lib\/cli\/cli\.js/, 'a test run' ],
	[ /--headless\b|chrome-headless-shell|\/ms-playwright\//, 'a headless browser' ],
	[ /\bwb\.js\s+(?:nightly|commit|land|run|line)\b|\bwb\s+(?:nightly|commit|land|run|line)\b/, "a workbench job" ],
	[ /\bxcodebuild\b|\bcargo\s+(?:build|test)\b|\bswift-build\b/, 'a native build' ],
]);

/**
 * The load at which the machine counts as busy before a sample starts: the 1-minute load average per core. The table's
 * own processes add about 2 (two builds' processes, one at a time each, and this one); 0.5 a core leaves room for them
 * and refuses a machine where several cores are already taken by something this list does not name.
 */
export const QUIET_LOAD_PER_CORE = 0.5;

/** The processes of a `ps -axww -o pid=,ppid=,command=` listing: `{ pid, ppid, command }`. */
export function parsePs(text) {
	return text.split('\n').map(l => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter(m => m !== null)
		.map(m => ({ pid: Number(m[1]), ppid: Number(m[2]), command: m[3] }));
}

/** The pids that never count for `self`: itself, its ancestors and its descendants, read from the listing. */
export function family(procs, self) {
	const parent = new Map(procs.map(p => [ p.pid, p.ppid ]));
	// the subtree under this process first: the ancestors' other children (another command of the night job's shell) are
	// not ours
	const down = new Set([ self ]);
	for (let grew = true; grew;) {
		grew = false;
		for (const p of procs) if (!down.has(p.pid) && down.has(p.ppid)) { down.add(p.pid); grew = true; }
	}
	for (let p = parent.get(self); p !== undefined && p > 1 && !down.has(p); p = parent.get(p)) down.add(p);
	return down;
}

/**
 * The heavy jobs running, as lines for the log (empty when quiet).
 * @param procs `parsePs`'s processes
 * @param self this process's pid
 * @param slots workbench's slot holders `{ pid, label, repo }`
 * @param load the 1-minute load average and the cores, or null not to judge the load (while a sample runs, its own
 * processes are in it)
 */
export function busy({ procs, self, slots = [], load = null }) {
	const ours = family(procs, self);
	// one line per kind of job: how many processes, and the first one's command
	const kinds = new Map();
	for (const p of procs) {
		if (ours.has(p.pid)) continue;
		const hit = HEAVY.find(([ re ]) => re.test(p.command));
		if (hit) kinds.set(hit[1], [ ...(kinds.get(hit[1]) ?? []), p ]);
	}
	const found = [ ...kinds ].map(([ name, ps ]) => `${name} (${ps.length === 1 ? '' : `${ps.length} processes, `}pid ${ps[0].pid}: ${ps[0].command.slice(0, 100)})`);
	for (const s of slots) if (!ours.has(s.pid)) found.push(`a workbench job of ${s.repo ?? 'a repository'} holds a slot: pid ${s.pid}, ${s.label ?? ''}`.trim());
	if (load !== null && load.avg >= QUIET_LOAD_PER_CORE * load.cores) found.push(`the load is ${load.avg.toFixed(2)} on ${load.cores} cores (busy from ${(QUIET_LOAD_PER_CORE * load.cores).toFixed(1)})`);
	return found;
}

const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

/** Workbench's slot holders that are alive (the governor's files; a stale one is left to workbench). */
export function slotHolders(dir = process.env.WB_SLOTS_DIR || path.join(os.homedir(), '.cache', 'workbench', 'slots')) {
	if (!existsSync(dir)) return [];
	const out = [];
	for (const n of readdirSync(dir).filter(x => x.startsWith('slot-'))) {
		try {
			const h = JSON.parse(readFileSync(path.join(dir, n), 'utf8'));
			if (Number.isInteger(h.pid) && alive(h.pid)) out.push(h);
		} catch { /* being written, or not a slot */ }
	}
	return out;
}

/** The heavy jobs running now, read from the machine (`ps` on the PATH of `env`, the slots, the load when `withLoad`). */
export function busyNow({ env = process.env, withLoad = true } = {}) {
	const text = execFileSync('ps', [ '-axww', '-o', 'pid=,ppid=,command=' ], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
	return busy({ procs: parsePs(text), self: process.pid, slots: slotHolders(env.WB_SLOTS_DIR || undefined),
		load: withLoad ? { avg: os.loadavg()[0], cores: os.availableParallelism() } : null });
}
