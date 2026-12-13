// One build's editing session for the speed table (#194, speed.mjs), in a Node process of its own: two builds in one
// process share one heap, and collecting it slows both (the owner's decision of 2026-12-11 on #194). Messages from the
// parent: `init` (`root`, the build's root; `wrap`, whether to time the scene, its kept scenes' copies included; answered
// once the session's warm-up has run, with its record), `run` (`doc`, `shelf`: one edit, answered
// with runOnce's record), `log` (the recorder's entries) and `close`. Each answer is `{ value }` or `{ error }`.
import { load } from './data.mjs';
import { PerformanceObserver } from 'node:perf_hooks';
let gcMs = 0, gcN = 0;
new PerformanceObserver(l => { for (const e of l.getEntries()) { gcMs += e.duration; gcN++; } }).observe({ entryTypes: [ 'gc' ] });
import { loadKept, session, wrapParts } from './speed.mjs';

let s = null;
// AA_SPINWAIT: between edits, keep this process's main thread busy in 1 ms slices (yielding to the event loop between
// them, so that the parent's next message is read at once), instead of sleeping in the event loop's poll
let spinning = false;
const spin = () => { if (!spinning) return; const t = performance.now(); while (performance.now() - t < 1) { /* busy */ } setImmediate(spin); };
const idle = on => { if (!process.env.AA_SPINWAIT) return; spinning = on; if (on) setImmediate(spin); };
process.on('message', async m => {
	try {
		if (m.type === 'init') {
			const lib = await load(m.root), wrapped = m.wrap ? wrapParts(lib, await loadKept(m.root)) : null;
			s = session(lib, wrapped === null ? null : wrapped.stats, null);
			process.send({ value: await s.warmup() });
		} else if (m.type === 'run') { idle(false); const g0 = gcMs, n0 = gcN; const ts = performance.now(); const v = await s.run(m.doc, m.shelf); if (process.env.AA_MARKS) console.error(`RUN ${process.pid} ${ts.toFixed(1)} ${performance.now().toFixed(1)} ${v.ms.toFixed(1)}`); await new Promise(r => setImmediate(r)); v.gc = { ms: gcMs - g0, n: gcN - n0 }; process.send({ value: v }); idle(true); }
		else if (m.type === 'log') process.send({ value: await s.log() });
		else if (m.type === 'close') { idle(false); await s.close(); process.send({ value: true }); process.exit(0); }
		else throw new Error(`unknown message ${m.type}`);
	} catch (e) {
		process.send({ error: String(e && e.message || e) });
	}
});
