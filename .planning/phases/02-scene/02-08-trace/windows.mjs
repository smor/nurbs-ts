// Per-edit analysis of a trace.json made by trace.mjs (with edits.json): each traced edit's window, from its mark E<k> to
// F<k>; per thread (the page's main thread, the worker), its busy time (top-level tasks), its self time by function from
// the CPU samples, the GC time, and the page's WebGL bufferData time; the worker messages' arrival on the page.
// Usage: node windows.mjs <dir> [top=15]
import { readFileSync } from 'node:fs';
import path from 'node:path';
const [ dir, top = '15' ] = process.argv.slice(2);
const { traceEvents: ev } = JSON.parse(readFileSync(path.join(dir, 'trace.json'), 'utf8'));
const E = JSON.parse(readFileSync(path.join(dir, 'edits.json'), 'utf8'));
const names = new Map();
for (const e of ev) if (e.ph === 'M' && e.name === 'thread_name') names.set(e.pid + ':' + e.tid, e.args.name);
const th = e => names.get(e.pid + ':' + e.tid) ?? '?';
const marks = new Map();
for (const e of ev) if (/^[EF][0-9]+$/.test(e.name) && (e.cat || '').includes('user_timing')) marks.set(e.name, e.ts);
// samples with absolute times
const prof = new Map(), samples = [];
for (const e of ev) {
	if (e.name === 'Profile') prof.set(e.pid + ':' + e.id, { thread: th(e), t: e.args.data.startTime, nodes: new Map() });
	if (e.name === 'ProfileChunk') {
		const p = prof.get(e.pid + ':' + e.id); if (!p) continue;
		const c = e.args.data.cpuProfile ?? {};
		for (const n of c.nodes ?? []) p.nodes.set(n.id, n.callFrame);
		const d = e.args.data.timeDeltas ?? [];
		(c.samples ?? []).forEach((sid, i) => { p.t += d[i] ?? 0; const f = p.nodes.get(sid); samples.push({ thread: p.thread, t: p.t, f: f ? `${f.functionName || '(anon)'} ${path.basename(f.url || '')}:${f.lineNumber + 1}` : '?', dt: d[i + 1] ?? d[i] ?? 0 }); });
	}
}
const clip = (a, b, w0, w1) => Math.max(0, Math.min(b, w1) - Math.max(a, w0));
for (let k = 1; marks.has('E' + k); k++) {
	const w0 = marks.get('E' + k), w1 = marks.get('F' + k), T = E.times[k - 1];
	console.log(`\n=== edit ${k}: ${((w1 - w0) / 1000).toFixed(0)} ms window; timed ${T.ms.toFixed(0)} ms (reply ${T.reply.toFixed(0)}, page ${T.page.toFixed(0)})`);
	const busy = {}, gc = {}, bd = { n: 0, ms: 0 };
	for (const e of ev) {
		if (e.ph !== 'X' || e.ts > w1 || e.ts + (e.dur || 0) < w0) continue;
		const t = th(e);
		if (e.name === 'ThreadControllerImpl::RunTask' || e.name === 'RunTask') busy[t] = (busy[t] ?? 0) + clip(e.ts, e.ts + e.dur, w0, w1) / 1000;
		if (/^(MajorGC|MinorGC)$/.test(e.name)) { const key = t + ' ' + e.name; gc[key] = gc[key] ?? { n: 0, ms: 0 }; gc[key].n++; gc[key].ms += clip(e.ts, e.ts + e.dur, w0, w1) / 1000; }
	}
	console.log('  busy: ' + Object.entries(busy).filter(([ t ]) => /Main|Worker/.test(t)).map(([ t, v ]) => `${t} ${v.toFixed(0)} ms`).join('; '));
	console.log('  gc: ' + Object.entries(gc).map(([ k2, v ]) => `${k2} ${v.n}x ${v.ms.toFixed(0)} ms`).join('; '));
	const by = {};
	for (const s of samples) if (s.t >= w0 && s.t <= w1 && !/^\((idle|program)\)/.test(s.f)) { by[s.thread] = by[s.thread] ?? new Map(); by[s.thread].set(s.f, (by[s.thread].get(s.f) ?? 0) + s.dt / 1000); }
	for (const [ t, m ] of Object.entries(by)) if (/Main|Worker/.test(t)) {
		const tot = [ ...m.values() ].reduce((a, b) => a + b, 0);
		console.log(`  ${t}: ${tot.toFixed(0)} ms sampled\n    ` + [ ...m.entries() ].sort((a, b) => b[1] - a[1]).slice(0, Number(top)).map(([ f, v ]) => `${v.toFixed(0)} ${f}`).join('\n    '));
	}
	const R = E.replies[k - 1], e0 = R.marks.find(m => m[0] === 'E' + k)[1];
	const kinds = {};
	for (const r of R.replies) { const key = r.kind; kinds[key] = kinds[key] ?? []; kinds[key].push(r.t - e0); }
	console.log('  messages on the page (ms after the mark): ' + Object.entries(kinds).map(([ kk, ts ]) => `${kk} ${ts.length}x first ${ts[0].toFixed(0)} last ${ts[ts.length - 1].toFixed(0)}`).join('; '));
}
