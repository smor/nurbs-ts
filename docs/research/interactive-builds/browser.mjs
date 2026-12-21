// Chromium (Playwright's, headless) on this machine: today's configurator worker (scripts/check-page) against a worker
// that runs Engine.serve, on one document's `bracket` output. JSON on stdout.
//   PLAYWRIGHT_BROWSERS_PATH=<browsers> PLAYWRIGHT_MODULE=<.../playwright/index.mjs> node browser.mjs <root> <doc> <param=value>
// Playwright is not a dependency of this repository: give the path of an installed one.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createRequire } from 'node:module';
const [root, file, edit] = process.argv.slice(2);
const require = createRequire(path.join(root, 'package.json'));
const { build } = await import(require.resolve('esbuild'));
const { configuratorBundle } = await import(path.join(root, 'scripts/check-page/build.mjs'));
if (!process.env.PLAYWRIGHT_MODULE) throw new Error('give PLAYWRIGHT_MODULE, the path of playwright/index.mjs');
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
const tmp = path.join(os.tmpdir(), 'interactive-builds-' + process.pid);
(await import('node:fs')).mkdirSync(tmp, { recursive: true });
const today = await configuratorBundle(root);
const entry = path.join(tmp, 'engine-worker.mjs');
writeFileSync(entry, `import { Engine } from ${JSON.stringify(path.join(root, 'dist/index.js'))};\nEngine.serve(self);\n`);
const eng = await build({ entryPoints: [entry], bundle: true, format: 'iife', minify: true, write: false, platform: 'browser', target: 'es2020', logLevel: 'silent', absWorkingDir: root });
const engineText = eng.outputFiles[0].text;
const doc = JSON.parse(readFileSync(file, 'utf8'));
const [ek, ev] = edit.split('=');
const html = `<!doctype html><meta charset=utf-8><title>m449</title><script>
const TODAY = ${JSON.stringify(today.text)}, ENGINE = ${JSON.stringify(engineText)}, DOC = ${JSON.stringify(doc)};
const urlOf = t => URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
const withSet = (k, v) => { const d = structuredClone(DOC); if (k) d.nodes[k].in.value = v; return d; };
const now = () => performance.now();
// today's worker: one eval, resolved with the wall time
const evalToday = (w, doc, seq) => new Promise(res => { const t0 = now(); w.onmessage = e => res({ wall: now() - t0, ms: e.data.ms, ok: e.data.ok }); w.postMessage({ kind: 'eval', seq, doc, output: 'bracket' }); });
// the engine's worker: one evaluate, resolved at done with the times of result and refine
const evalEngine = (w, doc, seq, view = 'm') => new Promise(res => { const t0 = now(), at = {}; const on = e => { const r = e.data; if (r.seq !== seq || r.view !== view) return; if (r.kind === 'result') { at.result = now() - t0; at.ok = r.ok; at.ms = r.ms; } else if (r.kind === 'refine') at.refine = now() - t0; else if (r.kind === 'done') { at.done = now() - t0; at.superseded = r.superseded; w.removeEventListener('message', on); res(at); } }; w.addEventListener('message', on); w.postMessage({ kind: 'evaluate', view, seq, doc, output: 'bracket' }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function run(k, v) {
	const out = { ua: navigator.userAgent, cores: navigator.hardwareConcurrency, bundles: { today: TODAY.length, engine: ENGINE.length } };
	// 1. an engine worker's start: to the reply to a request it refuses (parsing the bundle)
	{ const t0 = now(); const w = new Worker(urlOf(ENGINE)); await new Promise(res => { w.onmessage = () => res(); w.postMessage({ kind: 'nothing' }); }); out.engineStart = now() - t0; w.onmessage = null;
	  // 2. the engine, one worker kept: defaults, the edit, the defaults again
	  out.engine = [await evalEngine(w, withSet(), 1), await evalEngine(w, withSet(k, v), 2), await evalEngine(w, withSet(), 3)]; w.terminate(); }
	// 3. today's worker kept (no move while it builds): defaults, the edit, the defaults again
	{ const w = new Worker(urlOf(TODAY)); out.todayKept = [await evalToday(w, withSet(), 1), await evalToday(w, withSet(k, v), 2), await evalToday(w, withSet(), 3)]; w.terminate(); }
	// 4. today's drag: a build is running, each move ends the worker and starts another (10 moves, 100 ms apart); the
	//    time from the last move to its result
	{ let w = new Worker(urlOf(TODAY)); await evalToday(w, withSet(), 1); let last;
	  for (let i = 0; i < 10; i++) { if (i > 0) { w.terminate(); w = new Worker(urlOf(TODAY)); } last = evalToday(w, withSet(k, v + i * 1e-3), 2 + i); if (i < 9) await sleep(100); }
	  out.todayDrag = await last; w.terminate(); }
	// 5. the engine's drag, the editor's rule (slow build: on release): the worker is kept, one request at the release
	{ const w = new Worker(urlOf(ENGINE)); await evalEngine(w, withSet(), 1); await sleep(900); out.engineDrag = await evalEngine(w, withSet(k, v + 9e-3), 2); w.terminate(); }
	// 6. two builds side by side (before and after), each in its own worker, at once
	{ const a = new Worker(urlOf(ENGINE)), b = new Worker(urlOf(ENGINE)); out.twoAtOnce = await Promise.all([evalEngine(a, withSet(), 1), evalEngine(b, withSet(), 1)]); out.twoAtOnceEdit = await Promise.all([evalEngine(a, withSet(k, v), 2), evalEngine(b, withSet(k, v), 2)]); a.terminate(); b.terminate(); }
	return out;
}
</script>`;
writeFileSync(path.join(tmp, 'page.html'), html);
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
page.on('pageerror', e => console.error('pageerror', e.message)); page.on('console', m => { if (m.type() === 'error') console.error('console', m.text()); });
await page.goto('file://' + path.join(tmp, 'page.html'));
const out = await page.evaluate(([k, v]) => run(k, v), [ek, Number(ev)]);
await browser.close();
console.log(JSON.stringify(out));
