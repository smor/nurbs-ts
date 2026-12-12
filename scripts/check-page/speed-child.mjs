// One build's editing session for the speed table (#194, speed.mjs), in a Node process of its own: two builds in one
// process share one heap, and collecting it slows both (the owner's decision of 2026-12-11 on #194). Messages from the
// parent: `init` (`root`, the build's root; `wrap`, whether to time the scene, its kept scenes' copies included; answered
// once the session's warm-up has run, with its record), `run` (`doc`, `shelf`: one edit, answered
// with runOnce's record), `log` (the recorder's entries), `flags` (this process's Node flags, process.execArgv) and `close`. Each answer is `{ value }` or `{ error }`.
import { load } from './data.mjs';
import { loadKept, session, wrapParts } from './speed.mjs';

let s = null;
process.on('message', async m => {
	try {
		if (m.type === 'init') {
			const lib = await load(m.root), wrapped = m.wrap ? wrapParts(lib, await loadKept(m.root)) : null;
			s = session(lib, wrapped === null ? null : wrapped.stats, null);
			process.send({ value: await s.warmup() });
		} else if (m.type === 'run') process.send({ value: await s.run(m.doc, m.shelf) });
		else if (m.type === 'log') process.send({ value: await s.log() });
		else if (m.type === 'flags') process.send({ value: process.execArgv });
		else if (m.type === 'close') { await s.close(); process.send({ value: true }); process.exit(0); }
		else throw new Error(`unknown message ${m.type}`);
	} catch (e) {
		process.send({ error: String(e && e.message || e) });
	}
});
