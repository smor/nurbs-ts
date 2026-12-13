// Runs the gates' watchdog (scripts/mocha-watchdog.mjs) on fixture specs, from the repository's root, for
// test/testGateWatchdog.cjs:  node test/fixtures/gate/drive.mjs <hooks|bare> <idle ms> <spec>...
// `hooks` loads test/support/gateHooks.cjs as the gate's runs do; `bare` runs mocha without it, as before #272.
// Exit code: 0 passed, 1 failed, 3 stopped as hung.
import path from 'node:path';
import { runWatched } from '../../../scripts/mocha-watchdog.mjs';

const [ hooks, idle, ...files ] = process.argv.slice(2);
const mocha = path.join('node_modules', '.bin', 'mocha');
const req = hooks === 'hooks' ? [ '--require', './test/support/gateHooks.cjs' ] : [];
const r = await runWatched({ label : 'fixture', cmd : mocha, argv : [ '--no-config', '--parallel', ...req, ...files ], files,
	rerun : f => [ mocha, [ '--no-config', ...req, f ] ], idleMs : Number(idle) });
process.exit(r.ok ? 0 : r.hung ? 3 : 1);
