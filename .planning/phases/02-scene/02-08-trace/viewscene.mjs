// The viewer's scene in Node: each example's View captured from the viewer's worker (bundled as speed.mjs does), then
// ViewScene.of on it N times; prints the median per example. Run with --cpu-prof for where the time goes.
// Usage: node viewscene.mjs <root> <n> <id,id,...>
import path from 'path'; import { createRequire } from 'module';
const [root, n, ids] = [process.argv[2], Number(process.argv[3]), process.argv[4].split(',')];
const require = createRequire(path.join(root, 'package.json'));
const lib = require(path.join(root, 'dist/index.js'));
const { build } = require('esbuild');
const out = await build({ entryPoints: [path.join(root, 'viewer', 'worker.ts')], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: ['../src/index.js'] });
let captured = null;
const view = new Proxy(lib.ViewScene, { get: (t, k) => k === 'of' ? (v => { captured = v; return t.of(v); }) : t[k] });
const wrapped = Object.assign({}, lib, { ViewScene: view });
const posted = [], self = { postMessage: m => posted.push(m) };
const m = { exports: {} };
new Function('module', 'exports', 'require', 'self', out.outputFiles[0].text)(m, m.exports, p => p === '../src/index.js' ? wrapped : require(p), self);
let id = 0;
for (const ex of ids) {
	captured = null; self.onmessage({ data: { id: ++id, example: ex } });
	const v = captured, t = [];
	const L = v.layers.concat(v.items.flatMap(i => i.overlay));
	const stats = { layers: L.length, positions: L.reduce((a, l) => a + l.positions.length, 0), indices: L.reduce((a, l) => a + (l.indices?.length ?? 0), 0), normals: L.reduce((a, l) => a + (l.normals?.length ?? 0), 0), fields: L.reduce((a, l) => a + Object.values(l.fields ?? {}).reduce((b, f) => b + f.values.length, 0), 0), pick: L.reduce((a, l) => a + (l.pick?.length ?? 0), 0), items: v.items.length };
	for (let j = 0; j < n; j++) { const s = performance.now(); lib.ViewScene.of(v); t.push(performance.now() - s); }
	t.sort((a, b) => a - b);
	console.log(ex.padEnd(12), 'ViewScene.of median', t[t.length >> 1].toFixed(2), 'ms', JSON.stringify(stats));
}
