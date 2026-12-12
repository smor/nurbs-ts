// One build's editing session of one editor sample (as sample.mjs), with timers on the engine's stages inside each timed
// window: Graph.evaluate, Meshes.analysis (or pack), Parts.lines, Parts.of, KeptScenes' methods; the rest is the window
// less these. Usage: node stages.mjs <after root> <root> <title> <runs>
import path from 'path'; import fs from 'fs'; const require_fs = () => fs; import { pathToFileURL } from 'url';
const [ after, root, title, runs, patch ] = process.argv.slice(2);
const S = await import(pathToFileURL(path.join(after, 'scripts/check-page/speed.mjs')).href);
const D = await import(pathToFileURL(path.join(after, 'scripts/check-page/data.mjs')).href);
const lib = await D.load(root), libAfter = await D.load(after);
if (patch) {
	const K = (await import(pathToFileURL(path.join(root, 'dist/engine/KeptScenes.js')).href)).KeptScenes;
	if (patch === 'nokeep') K.prototype.sceneOf = function (kind, name, r, build) { return build(); };
	if (patch === 'nosurfaces') K.surfaces = () => new Float64Array(0);
	if (patch === 'nocopy') K.copy = s => s;
	console.log('patched', patch);
}
const acc = {}; let active = false, depth = 0;
const wrap = (owner, name, label) => {
	if (owner == null || typeof owner[name] !== 'function') return;
	const fn = owner[name];
	owner[name] = function (...a) {
		if (!active || depth > 0) return fn.apply(this, a);
		depth++; const t = performance.now();
		try { return fn.apply(this, a); } finally { depth--; acc[label] = (acc[label] ?? 0) + performance.now() - t; }
	};
};
wrap(lib.Graph.prototype, 'evaluate', 'evaluate');
wrap(lib.Meshes, 'analysis', 'analysis');
if (lib.Parts) { wrap(lib.Parts, 'lines', 'lines'); wrap(lib.Parts, 'of', 'of'); }
if (lib.KeptScenes) for (const k of Object.getOwnPropertyNames(lib.KeptScenes.prototype)) if (k !== 'constructor') wrap(lib.KeptScenes.prototype, k, 'kept.' + k);
const sample = (await S.loadSamples(after)).find(s => s.title === title);
const shelf = sample.doc.view != null && sample.doc.view.shelf != null;
const { edit } = process.env.EDIT ? { edit: { keys: process.env.EDIT.split('.') } } : await S.findEdit(libAfter, sample.doc, shelf, Number(runs) + 2, null);
const s = S.session(lib, null, null);
await s.warmup();
const rows = [];
const prof = process.env.PROF ? await (async () => {
	const { Session } = await import('node:inspector/promises');
	const ss = new Session(); ss.connect();
	await ss.post('Profiler.enable'); await ss.post('Profiler.setSamplingInterval', { interval: 100 });
	const self = new Map();
	return { start: () => ss.post('Profiler.start'), stop: async () => {
		const { profile: p } = await ss.post('Profiler.stop');
		const byId = new Map(p.nodes.map(n => [ n.id, n ]));
		for (let i = 0; i < p.samples.length; i++) { const c = byId.get(p.samples[i]).callFrame; const k = `${c.functionName || '(anon)'} ${c.url.split('/').slice(-2).join('/')}:${c.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + (p.timeDeltas[i + 1] ?? 0) / 1000); }
	}, self };
})() : null;
for (let j = 0; j < Number(runs) + 2; j++) {
	for (const k of Object.keys(acc)) acc[k] = 0;
	if (prof && j >= 2) await prof.start();
	active = true;
	const r = await s.run(S.editedDocument(sample.doc, edit.keys, j + 1), shelf);
	active = false;
	if (prof && j >= 2) await prof.stop();
	if (r.error) throw new Error(r.error);
	if (j >= 2) rows.push({ ms: r.ms, ...acc });
}
await s.close();
const med = xs => { const a = [ ...xs ].sort((x, y) => x - y); return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2; };
const keys = Object.keys(rows[0]);
console.log(path.basename(root), keys.map(k => `${k} ${med(rows.map(r => r[k] ?? 0)).toFixed(2)}`).join(', '), `rest ${med(rows.map(r => r.ms - keys.filter(k => k !== 'ms').reduce((a, k) => a + (r[k] ?? 0), 0))).toFixed(2)}`);
if (prof) require_fs().writeFileSync(process.env.PROF, JSON.stringify([ ...prof.self ]));
process.exit(0);
