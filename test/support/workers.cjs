// How many mocha workers the test runs use, and how many threads esbuild may take inside them (#658). One place for the
// gates (scripts/gate-fast.mjs, scripts/gate-full.mjs) and for a plain `mocha` run (.mocharc.cjs, which `npm test` and
// the coverage run read). See test/README.md, "Two levels".
//
// mocha's default for --parallel is the number of logical cores less one. On an Apple silicon Mac that counts the
// efficiency cores as full ones (an M5 with 4 performance and 6 efficiency cores gets 9 workers), and each worker can
// start an esbuild that uses every core: one gate:fast loaded the owner's Mac to 38 (2026-12-20). So:
//   - the workers are the performance cores on macOS (`sysctl -n hw.perflevel0.physicalcpu`, which machines without
//     core levels, such as an Intel Mac, do not answer), and elsewhere the logical cores less one, as before;
//   - esbuild, a Go program, reads GOMAXPROCS for the threads it runs: the test processes get GOMAXPROCS=2.
// GATE_WORKERS=<n> in the environment sets the count by hand, to time the gate at another value.
const { execFileSync } = require('child_process');
const os = require('os');

/** The threads esbuild may use inside a test process (GOMAXPROCS). */
const ESBUILD_THREADS = 2;

/** The performance cores of this Mac, or null when the machine is no Mac or does not say. */
function performanceCores() {
	if (process.platform !== 'darwin') return null;
	try {
		// by its full path: a launchd job's PATH may leave out /usr/sbin, and the Mac would fall back to every core
		const n = Number(execFileSync('/usr/sbin/sysctl', [ '-n', 'hw.perflevel0.physicalcpu' ], { encoding : 'utf8', stdio : [ 'ignore', 'pipe', 'ignore' ] }).trim());
		return Number.isInteger(n) && n > 0 ? n : null;
	} catch {
		return null;
	}
}

/**
 * The mocha workers for this machine, with the reason in words: `{ count, why }`.
 * @returns {{ count : number, why : string }}
 */
function testWorkers() {
	const asked = process.env.GATE_WORKERS;
	if (asked !== undefined && asked !== '') {
		const n = /^[0-9]+$/.test(asked) ? Number(asked) : NaN;
		if (!Number.isInteger(n) || n < 1) throw new Error(`GATE_WORKERS must be a whole number of 1 or more, not "${asked}"`);
		return { count : n, why : 'GATE_WORKERS' };
	}
	const perf = performanceCores();
	if (perf !== null) return { count : perf, why : 'the performance cores, hw.perflevel0.physicalcpu' };
	const cores = os.availableParallelism();
	return { count : Math.max(1, cores - 1), why : `${cores} cores less one` };
}

/** The environment the test processes add: esbuild's thread cap. */
function workerEnv() {
	return { GOMAXPROCS : String(ESBUILD_THREADS) };
}

module.exports = { ESBUILD_THREADS, testWorkers, workerEnv };
