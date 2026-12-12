// Whether the exact circle's scene time in the speed table is the circle's or the first example's: the viewer's worker
// driven as speed.mjs's viewerSceneTimes drives it (ViewScene.of timed, 2 warm-ups then 9 runs per example), on the four
// curve examples in two orders, each in a fresh process: ORDER=first (the circle first, as speed.mjs does) or ORDER=last.
// Usage: ORDER=first|last node circle-order.mjs <root>
import path from 'path'; import { createRequire } from 'module'; import { build } from 'esbuild';
const root = process.argv[2], require = createRequire(import.meta.url);
const lib = require(path.join(root, 'dist/index.js'));
const out = await build({ entryPoints: [ path.join(root, 'viewer', 'worker.ts') ], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: [ '../src/index.js' ] });
let acc = 0, bytes = 0;
const of = function (...a) { const s = performance.now(); try { const r = lib.ViewScene.of(...a); bytes = r.buffers.reduce((x, b) => x + b.byteLength, 0); return r; } finally { acc += performance.now() - s; } };
const wrapped = Object.assign({}, lib, { ViewScene: new Proxy(lib.ViewScene, { get: (t, k) => k === 'of' ? of : t[k] }) });
const posted = [], self = { postMessage: m => posted.push(m) }, m = { exports: {} };
new Function('module', 'exports', 'require', 'self', out.outputFiles[0].text)(m, m.exports, p => p === '../src/index.js' ? wrapped : require(p), self);
const ids = [ 'circle', 'trefoil', 'superellipse', 'rail' ];
if (process.env.ORDER === 'last') ids.push(ids.shift());
const med = a => { const s = [ ...a ].sort((x, y) => x - y); return s[s.length >> 1]; };
let id = 0;
for (const e of ids) {
	const t = [];
	for (let j = 0; j < 11; j++) { posted.length = 0; acc = 0; self.onmessage({ data: { id: ++id, example: e } }); if (!posted[0].ok) throw new Error(posted[0].message); t.push(acc); }
	console.log(`${process.env.ORDER}\t${e}\tscene median of 9 after 2: ${med(t.slice(2)).toFixed(3)} ms\tfirst call ${t[0].toFixed(3)} ms\t${bytes} bytes`);
}
