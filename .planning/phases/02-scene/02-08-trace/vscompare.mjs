// ViewScene.of of the old and the new source on every viewer example's View: the glTF JSON and the buffer, byte for byte
import path from 'path'; import { createRequire } from 'module';
const [root, S] = [process.argv[2], process.argv[3]];
const require = createRequire(path.join(root, 'package.json'));
const lib = require(path.join(root, 'dist/index.js'));
const OLD = require(path.join(S, 'trace/viewscene-old.cjs')).ViewScene, NEW = require(path.join(S, 'trace/viewscene-new.cjs')).ViewScene;
const { build } = require('esbuild');
const out = await build({ entryPoints: [path.join(root, 'viewer', 'worker.ts')], absWorkingDir: root, bundle: true, format: 'cjs', platform: 'node', write: false, logLevel: 'silent', external: ['../src/index.js'] });
let captured = null;
const wrapped = Object.assign({}, lib, { ViewScene: new Proxy(lib.ViewScene, { get: (t, k) => k === 'of' ? (v => { captured = v; return t.of(v); }) : t[k] }) });
const posted = [], self = { postMessage: m => posted.push(m) }, m = { exports: {} };
new Function('module', 'exports', 'require', 'self', out.outputFiles[0].text)(m, m.exports, p => p === '../src/index.js' ? wrapped : require(p), self);
let id = 0, same = 0;
for (const e of m.exports.EXAMPLES) {
	captured = null; self.onmessage({ data: { id: ++id, example: e.id } });
	const a = OLD.of(captured), b = NEW.of(captured);
	const ja = JSON.stringify(a.gltf), jb = JSON.stringify(b.gltf);
	const ba = a.buffers.map(x => Buffer.from(x)), bb = b.buffers.map(x => Buffer.from(x));
	const ok = ja === jb && ba.length === bb.length && ba.every((x, i) => Buffer.compare(x, bb[i]) === 0);
	if (ok) same++; else console.log('DIFFERS', e.id);
}
// the refusals, with the same messages
const base = { name: 't', kind: 'mesh', color: '#888888', visible: true, positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] };
const cases = { 'index 1.5': { indices: [0, 1.5, 2] }, 'index -1': { indices: [0, -1, 2] }, 'index 3': { indices: [0, 1, 3] }, 'index "1"': { indices: [0, '1', 2] }, 'position NaN': { positions: [0, 0, 0, 1, NaN, 0, 0, 1, 0] }, 'position 1e39': { positions: [0, 0, 0, 1, 0, 0, 0, 1e39, 0] },
	'pick 0.5': { pick: [0, 0.5, 1] }, 'pick 2^24': { pick: [0, 1 << 24, 1] }, 'field marker': { fields: { f: { values: [0, -3.4028234663852886e38, 1], unit: '', symmetric: false } } }, 'field Infinity': { fields: { f: { values: [0, Infinity, 1], unit: '', symmetric: false } } } };
let agree = 0;
for (const [k, c] of Object.entries(cases)) {
	const v = { title: 't', kind: 'surface', facts: [], items: [], layers: [{ ...base, ...c }] };
	const run = V => { try { const s = V.of(v); return 'ok ' + JSON.stringify(s.gltf) + Buffer.from(s.buffers[0] ?? new ArrayBuffer(0)).toString('hex'); } catch (err) { return 'refused ' + err.message; } };
	const x = run(OLD), y = run(NEW);
	if (x === y) agree++; else console.log('CASE DIFFERS', k, '\n  old', x.slice(0, 150), '\n  new', y.slice(0, 150));
}
console.log(`${same} of ${m.exports.EXAMPLES.length} examples the same bytes; ${agree} of ${Object.keys(cases).length} edge cases the same answer`);
