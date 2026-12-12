// Traces N edits of one sample in one build's app, in headless Chrome as screens.mjs --time makes them: a DevTools trace
// (every thread: the page, the worker, the GPU) with V8's CPU sampling and its GC events, saved as trace.json (opens in
// Chrome's Performance panel or Perfetto), and a summary: per thread, the self time by function from the CPU samples, and
// the GC time by kind, per edit. Usage:
//   node trace.mjs <screens.mjs> <app> <sample id> <root> <out dir> [edits=3] [warmups=2] [speed.json]
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
const [ screens, app, id, root, out, edits = '3', warmups = '2', speedFile = null ] = process.argv.slice(2);
const S = await import(screens);
const P = await import(path.join(path.dirname(screens), 'speed.mjs'));
mkdirSync(out, { recursive: true });
const shot = S.pick(await S.shotsOf(app, root), id)[0];
let plan = { how: app === 'viewer' ? 'example' : null }, doc = null, redraw = null;
if (app === 'editor') {
	const sample = (await P.loadSamples(root)).find(x => S.slug(x.title) === shot.id);
	doc = sample.doc;
	redraw = doc.view != null && doc.view.shelf != null ? 'shelf' : 'result';
	const speed = speedFile ? JSON.parse(readFileSync(speedFile, 'utf8')) : { samples: [] };
	const e = S.editorEdit(doc, (speed.samples || []).find(r => r.title === sample.title) ?? null);
	plan = { how: 'field', path: e.path, node: e.node, key: e.key };
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
const p = await S.openApp(app, shot, { timeout: 1800000 });
const cdp = p.b.cdp;
const log = m => console.error(`${new Date().toISOString().slice(11, 19)} ${m}`);
try {
	log(`opened ${app} ${shot.id} at ${root} in ${((Date.now() - p.t0) / 1000).toFixed(1)} s`);
	if (plan.how === 'field') {
		const base = plan.path.reduce((x, k) => x[k], doc);
		plan.control = await p.value(`(() => {
			const byId = document.getElementById(${JSON.stringify(`p-${plan.node}-${plan.key}`)});
			if (byId !== null && byId.tagName === 'INPUT') return { selector: '#' + CSS.escape(byId.id), index: 0 };
			const selector = '.react-flow__node[data-id=' + JSON.stringify(${JSON.stringify(plan.node)}) + '] input';
			const all = [ ...document.querySelectorAll(selector) ], index = all.findIndex(e => e.value.trim() === ${JSON.stringify(String(base).trim())});
			return index < 0 ? null : { selector, index };
		})()`);
		if (plan.control === null) throw new Error('no field');
	}
	const edit = async k => {
		await p.value('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))');
		await sleep(S.WAKE_MS);
		await p.value(`(window.__shots.timing = ${JSON.stringify({ app, redraw, watch: plan.how === 'field' ? plan.path : null })}, true)`);
		if (plan.how === 'field') {
			const want = plan.path.reduce((x, key) => x[key], P.editedDocument(doc, plan.path, k));
			await p.value(`(() => { const e = document.querySelectorAll(${JSON.stringify(plan.control.selector)})[${plan.control.index}]; e.focus(); e.select(); return true; })()`);
			await p.send('Input.insertText', { text: String(want) });
			const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 };
			await p.send('Input.dispatchKeyEvent', { type: 'keyDown', text: '\r', ...enter });
			await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...enter });
		} else await p.value(`(() => { const e = document.getElementById('example'); e.value = ${JSON.stringify(shot.id)}; e.dispatchEvent(new Event('change', { bubbles: true })); return e.value; })()`);
		for (;;) {
			const T = JSON.parse(await p.value('JSON.stringify(window.__shots.timing)'));
			if (T !== null && T.error) throw new Error(T.error);
			if (T !== null && T.end !== undefined) { await p.value('(window.__shots.timing = null, true)'); return S.timeOf(T); }
			await sleep(50);
		}
	};
	await p.value(`(() => { const C = window.__up = { n: 0, bytes: 0, ms: 0, sub: 0, subBytes: 0, draws: 0, bySize: {} };
		for (const G of [ WebGL2RenderingContext, WebGLRenderingContext ]) {
			const bd = G.prototype.bufferData, bs = G.prototype.bufferSubData;
			G.prototype.bufferData = function (t, d, ...r) { const s = performance.now(); const x = bd.call(this, t, d, ...r); C.ms += performance.now() - s; C.n++; const b = d && d.byteLength !== undefined ? d.byteLength : (typeof d === 'number' ? d : 0); C.bytes += b; const k = d && d.constructor ? d.constructor.name + (d.byteOffset ? '@offset' : '') + (d.buffer && d.buffer.byteLength !== b ? '(view of ' + Math.round(d.buffer.byteLength / 1048576) + ' MB)' : '') : typeof d; C.bySize[k] = (C.bySize[k] || 0) + 1; return x; };
			G.prototype.bufferSubData = function (...a) { C.sub++; const d = a[2]; C.subBytes += d && d.byteLength || 0; return bs.apply(this, a); };
		}
		return true; })()`);
	const counts = async () => JSON.parse(await p.value('JSON.stringify(window.__up)'));
	const reset = () => p.value('(Object.assign(window.__up, { n: 0, bytes: 0, ms: 0, sub: 0, subBytes: 0, bySize: {} }), true)');
	for (let k = 1; k <= Number(warmups); k++) { const t = await edit(k); log(`warm-up ${k}: ${t.ms.toFixed(1)} ms (reply ${t.reply.toFixed(1)}, page ${t.page.toFixed(1)})`); }
	const events = [];
	const off = cdp.on(m => { if (m.method === 'Tracing.dataCollected') events.push(...m.params.value); });
	const done = new Promise(r => { const o = cdp.on(m => { if (m.method === 'Tracing.tracingComplete') { o(); r(); } }); });
	const NOTRACE = process.env.NOTRACE === '1';
	if (!NOTRACE) await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordContinuously', includedCategories: [ 'devtools.timeline', 'disabled-by-default-devtools.timeline', 'v8', 'v8.execute', 'disabled-by-default-v8.gc', 'disabled-by-default-v8.cpu_profiler', 'blink.user_timing', 'toplevel', 'gpu' ] } });
	const times = [];
	const replies = [];
	for (let k = 1; k <= Number(edits); k++) {
		const from = await p.value(`(performance.mark('E${k}'), window.__shots.replies.length)`);
		await reset();
		const t = await edit(Number(warmups) + k);
		t.uploadsToDraw = await counts();
		await sleep(Number(process.env.SETTLE || 0));
		t.uploadsAll = await counts();
		const got = await p.value(`(performance.mark('F${k}'), JSON.stringify({ marks: performance.getEntriesByType('mark').filter(m => m.name === 'E${k}' || m.name === 'F${k}').map(m => [ m.name, m.startTime ]), replies: window.__shots.replies.slice(${from}) }))`);
		replies.push(JSON.parse(got)); times.push(t); log(`traced ${k}: ${t.ms.toFixed(1)} ms (reply ${t.reply.toFixed(1)}, page ${t.page.toFixed(1)})`);
	}
	writeFileSync(path.join(out, 'edits.json'), JSON.stringify({ times, replies }));
	if (NOTRACE) { writeFileSync(path.join(out, 'edits.json'), JSON.stringify({ times, replies })); log('no trace: edits.json written'); process.exitCode = 0; }
	else { await cdp.send('Tracing.end');
	await done; off(); }
	if (!NOTRACE) {
	{ const { openSync, writeSync, closeSync } = await import('node:fs'); const fd = openSync(path.join(out, 'trace.json'), 'w'); writeSync(fd, '{"traceEvents":[');
	  for (let i = 0; i < events.length; i += 10000) writeSync(fd, (i ? ',' : '') + events.slice(i, i + 10000).map(e => JSON.stringify(e)).join(','));
	  writeSync(fd, ']}'); closeSync(fd); }
	// threads
	const names = new Map();
	for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') names.set(e.pid + ':' + e.tid, e.args.name);
	const thread = e => names.get(e.pid + ':' + e.tid) ?? `${e.pid}:${e.tid}`;
	// GC by kind and thread
	const gc = {};
	for (const e of events) if (e.ph === 'X' && /^(MajorGC|MinorGC|V8\.GC_MARK_COMPACTOR|V8\.GC_SCAVENGER|V8\.GC_MC_INCREMENTAL|V8\.GCFinalizeMC|V8\.GC_MINOR_MARK_SWEEPER)$/.test(e.name)) {
		const k = thread(e) + ' ' + e.name; gc[k] = gc[k] ?? { n: 0, ms: 0 }; gc[k].n++; gc[k].ms += e.dur / 1000;
	}
	// CPU samples: self time by function, per thread
	const profiles = new Map();
	for (const e of events) {
		if (e.name === 'Profile') profiles.set(e.pid + ':' + e.id, { thread: thread(e), nodes: new Map(), self: new Map() });
		if (e.name === 'ProfileChunk') {
			const pr = profiles.get(e.pid + ':' + e.id); if (pr === undefined) continue;
			const c = e.args.data.cpuProfile ?? {};
			for (const n of c.nodes ?? []) pr.nodes.set(n.id, n.callFrame);
			const deltas = e.args.data.timeDeltas ?? [];
			(c.samples ?? []).forEach((sid, i) => { const f = pr.nodes.get(sid); const key = f ? `${f.functionName || '(anonymous)'} ${path.basename(f.url || '')}:${f.lineNumber + 1}` : '?'; pr.self.set(key, (pr.self.get(key) ?? 0) + (deltas[i] ?? 0) / 1000); });
		}
	}
	const n = Number(edits);
	const summary = { app, id: shot.id, root, edits: n, times, gc: Object.fromEntries(Object.entries(gc).map(([ k, v ]) => [ k, { perEdit: +(v.n / n).toFixed(2), msPerEdit: +(v.ms / n).toFixed(1) } ])), cpu: {} };
	for (const pr of profiles.values()) {
		const top = [ ...pr.self.entries() ].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([ k, ms ]) => [ k, +(ms / n).toFixed(1) ]);
		const total = [ ...pr.self.values() ].reduce((a, b) => a + b, 0) / n;
		summary.cpu[pr.thread + ' (' + total.toFixed(0) + ' ms/edit sampled)'] = top;
	}
	writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1));
	log(`trace: ${events.length} events; summary.json written`);
	}
} finally {
	await p.b.close();
}
