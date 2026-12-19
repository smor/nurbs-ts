// Runs the gates' watchdog (scripts/mocha-watchdog.mjs) on fixture specs, from the repository's root, for
// test/testGateWatchdog.cjs:  node test/fixtures/gate/drive.mjs <hooks|bare> <idle ms> <start ms> <spec>...
// `hooks` loads test/support/gateHooks.cjs as the gate's runs do; `bare` runs mocha without it, as before #272.
// <start ms> is the quiet time allowed while mocha starts, before its first output or finished test (#309).
// Exit code: 0 passed, 1 failed, 3 stopped as hung.
import path from 'node:path';
import { runWatched } from '../../../scripts/mocha-watchdog.mjs';

const [ hooks, idle, start, ...files ] = process.argv.slice(2);
const mocha = path.join('node_modules', '.bin', 'mocha');
const req = hooks === 'hooks' ? [ '--require', './test/support/gateHooks.cjs' ] : [];
const r = await runWatched({ label : 'fixture', cmd : mocha, argv : [ '--no-config', '--parallel', ...req, ...files ], files,
	rerun : f => [ mocha, [ '--no-config', ...req, f ] ], idleMs : Number(idle), startMs : Number(start) });
process.exit(r.ok ? 0 : r.hung ? 3 : 1);
