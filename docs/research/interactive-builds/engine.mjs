// One process, one engine session through EngineClient.local(): the default build, then edits (--set id=value, each one
// request, the last flag `--back` asks the defaults again). For each request: ms to result, to refine, to done, the
// engine's own `ms`, and the nodes built. JSON on stdout.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
const [root, file, ...rest] = process.argv.slice(2);
const { Engine, EngineClient } = await import(join(root, 'dist/index.js'));
const doc = JSON.parse(readFileSync(file, 'utf8'));
let output; const edits = [{}];
for (let i = 0; i < rest.length; i++) { if (rest[i] === '--set') { const s = {}; for (const kv of rest[++i].split(',')) { const [k, v] = kv.split('='); s[k] = Number(v); } edits.push(s); } else if (rest[i] === '--back') edits.push({}); else output = rest[i]; }
const withSets = (d, s) => { const c = structuredClone(d); for (const [k, v] of Object.entries(s)) c.nodes[k].in.value = v; return c; };
const resolve = (use) => JSON.parse(readFileSync(join(dirname(file), use), 'utf8'));
const client = EngineClient.local(new Engine({ resolve }));
const view = client.view('m');
const out = [];
for (const s of edits) {
	const rec = { sets: s }; const t0 = performance.now();
	await new Promise(res => {
		const off = view.listen(r => {
			const at = performance.now() - t0;
			if (r.kind === 'result') { rec.result = at; rec.ok = r.ok; rec.engineMs = r.ms; rec.error = r.error; if (r.ok) { const st = {}; for (const v of Object.values(r.nodes)) st[v] = (st[v] || 0) + 1; rec.nodes = st; rec.built = Object.entries(r.nodes).filter(([, v]) => v === 'built').map(([k]) => k); rec.volume = r.volume; } }
			else if (r.kind === 'refine') { rec.refine = at; rec.deviation = r.deviation; }
			else if (r.kind === 'done') { rec.done = at; off(); res(); }
		});
		view.evaluate({ doc: withSets(doc, s), ...(output ? { output } : {}) });
	});
	out.push(rec);
}
client.close();
console.log(JSON.stringify(out));
