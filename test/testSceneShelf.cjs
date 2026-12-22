var should = require('should');
var fs = require('fs');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var validator = require('gltf-validator');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Worker = require('worker_threads').Worker;

// one engine's shelf evaluation of a document in a worker thread: it posts the engine's replies as they come (#442)
var SHELF_WORKER = [
	"var wt = require('worker_threads'), lib = require(wt.workerData.lib);",
	"var view = lib.EngineClient.local().view('shelf');",
	"view.listen(function (r) { wt.parentPort.postMessage(r.kind == 'part' ? { kind : r.kind, part : r.part, refine : r.refine === true, scene : r.scene } : { kind : r.kind }); });",
	"view.evaluate({ seq : 1, doc : wt.workerData.doc, shelf : true });",
].join('\n');
// how many engines share the pottery sample's outputs: fixed, so the split is the same on every machine
var SHELF_ENGINES = 4;
// the shelf workers still running: all stopped when one fails or the test ends, so none keeps a core busy afterwards
var workers = [];
var stopWorkers = function () { workers.splice(0).forEach(function (w) { w.terminate(); }); };
after(stopWorkers);

// The shelf on a glTF scene (#194, SCN-03; the owner's decisions of 2026-12-03 and 2026-12-09): src/scene/Shelf.ts lays
// the parts of a merged scene out by writing a `translation` on each part's node, from each part's bounds (the POSITION
// accessor's min and max), and keeps every field it does not know. On the pottery sample through the engine, each
// part's bounds are the box three.js gives on the geometry the editor draws, and the moves are the ones the editor's
// layout of main gave on those boxes, so the shelf stands exactly as before.

var root = path.join(__dirname, '..');
var E, THREE;
before(function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, stdin : { contents : 'export * from "../packages/draw-three/src/Parts.ts"; export * as THREE from "three";', resolveDir : path.join(root, 'editor'), loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error', external : ['../src/index.js'] });
	var m = { exports : {} };
	var req = function (p) { return p == '../src/index.js' ? lib : require(p); };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, req);
	E = m.exports; THREE = E.THREE;
});

// editor/shelf.ts `layout` as it stands on main at 8f7c34a (the phase's base), re-typed here: the reference the moves are
// checked against, sharing no code with src/scene/Shelf.ts
var GAP = 0.25;
function mainLayout(boxes, spec, minGap) {
	if (minGap === undefined) minGap = 5;
	var names = Object.keys(boxes);
	var size = function (b) { return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]; };
	var largest = Math.max.apply(null, [1].concat(names.map(function (n) { return Math.max.apply(null, size(boxes[n])); })));
	var gap = Math.max(minGap, GAP * largest);
	var rows, columns, at = {};
	if (spec != null) {
		rows = spec.rows.slice(); columns = spec.columns.slice();
		var extra = [];
		names.forEach(function (n) {
			var p = spec.place[n];
			var r = p == null ? -1 : rows.findIndex(function (x) { return x.key == p[0]; }), c = p == null ? -1 : columns.findIndex(function (x) { return x.key == p[1]; });
			if (r < 0 || c < 0) extra.push(n); else at[n] = [r, c];
		});
		if (extra.length > 0) {
			rows.push({ key : '', label : '' });
			extra.forEach(function (n, i) { while (columns.length <= i) columns.push({ key : '', label : '' }); at[n] = [rows.length - 1, i]; });
		}
	} else {
		var k = Math.max(1, Math.ceil(Math.sqrt(names.length)));
		rows = Array.from({ length : Math.ceil(names.length / k) }, function () { return { key : '', label : '' }; });
		columns = Array.from({ length : Math.min(k, names.length) }, function () { return { key : '', label : '' }; });
		names.forEach(function (n, i) { at[n] = [Math.floor(i / k), i % k]; });
	}
	var height = rows.map(function () { return 0; }), width = columns.map(function () { return 0; });
	names.forEach(function (n) { var rc = at[n], s = size(boxes[n]); height[rc[0]] = Math.max(height[rc[0]], s[2]); width[rc[1]] = Math.max(width[rc[1]], s[0], s[1]); });
	var xs = [], zs = [], x = 0, z = 0;
	for (var c = 0; c < columns.length; c++) { xs.push(x); x += (width[c] || largest * 0.3) + gap; }
	for (var r = 0; r < rows.length; r++) { z -= (height[r] || largest * 0.3); zs.push(z); z -= gap; }
	var move = {};
	names.forEach(function (n) { var rc = at[n], b = boxes[n], cx = xs[rc[1]] + (width[rc[1]] || largest * 0.3) / 2; move[n] = [cx - (b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, zs[rc[0]] - b.min[2]]; });
	return { move : move, size : [x - gap, -(z + gap)] };
}

var validate = async function (scene, label) {
	var report = await validator.validateBytes(new Uint8Array(lib.Scenes.toGlb(scene)), { maxIssues : 0, writeTimestamp : false, format : 'glb' });
	var first = report.issues.messages.filter(function (m) { return m.severity == 0; })[0];
	if (report.issues.numErrors != 0) throw new Error(label + ': the Khronos validator found ' + report.issues.numErrors + ' errors, the first ' + first.code + ' at ' + first.pointer + ': ' + first.message);
};
var none = function () { return { pos : new Float32Array(0), idx : new Uint32Array(0) }; };
// a part of one quad (two triangles on one face) spanning the box from `min` to `max` (z from min[2] to max[2] on a slope)
var quad = function (id, min, max) {
	var pos = Float32Array.from([min[0], min[1], min[2], max[0], min[1], min[2], max[0], max[1], max[2], min[0], max[1], max[2]]);
	return lib.Scenes.part({ id : id, mesh : { pos : pos, idx : Uint32Array.from([0, 1, 2, 0, 2, 3]), face : Uint32Array.from([0, 0]), names : ['f'],
		normal : new Float32Array(18) }, edges : none(), seams : none(), looks : [] });
};
var emptyPart = function (id) {
	return lib.Scenes.part({ id : id, mesh : { pos : new Float32Array(0), idx : new Uint32Array(0), face : new Uint32Array(0), names : [], normal : new Float32Array(0) }, edges : none(), seams : none(), looks : [] });
};
var partNode = function (scene, name) { return scene.gltf.nodes.find(function (n) { return n.name == name && n.extras && n.extras['nurbs-ts'] && n.extras['nurbs-ts'].part; }); };

describe('the shelf on a glTF scene\'s part nodes (src/scene/Shelf.ts, #194, SCN-03)', function () {
	this.timeout(budget(600000));

	it('writes each part node\'s translation as the layout\'s move, keeps every unknown field, shares the buffers and leaves an empty part in place', async function () {
		var boxes = { a : { min : [0, 0, 0], max : [10, 20, 30] }, b : { min : [-5, -5, 2], max : [5, 5, 12] }, c : { min : [100, 0, -4], max : [140, 8, 4] } };
		var merged = lib.Scenes.merge([quad('a', boxes.a.min, boxes.a.max), quad('b', boxes.b.min, boxes.b.max), emptyPart('nothing'), quad('c', boxes.c.min, boxes.c.max)]);
		// an extra and an unknown extension on a node, on its mesh and on the root
		var na = partNode(merged, 'a');
		na.extras.mine = { keep : [1, 2] }; na.extensions = { ACME_thing : { x : 1 } };
		merged.gltf.meshes[na.mesh].extras.mine = 'mesh extra'; merged.gltf.meshes[na.mesh].extensions = { ACME_thing : { y : 2 } };
		merged.gltf.extras = { mine : 'root extra' }; merged.gltf.extensions.ACME_thing = { z : 3 };
		merged.gltf.extensionsUsed.push('ACME_thing');
		var before = JSON.stringify(merged.gltf);
		var spec = { rows : [{ key : 'r1', label : 'One' }, { key : 'r2', label : 'Two' }], columns : [{ key : 'k1', label : 'K' }], place : { a : ['r1', 'k1'], b : ['r2', 'k1'] } };
		var got = lib.Shelf.arrange(merged, spec), want = mainLayout(boxes, spec);
		// the input is not changed; the output has the same buffers, not copies
		JSON.stringify(merged.gltf).should.equal(before);
		got.scene.buffers.length.should.equal(merged.buffers.length);
		got.scene.buffers.forEach(function (b, i) { b.should.equal(merged.buffers[i]); });
		['a', 'b', 'c'].forEach(function (n) { partNode(got.scene, n).translation.should.eql(want.move[n], n); });
		got.layout.move.should.eql(want.move);
		got.layout.size.should.eql(want.size);
		// the boxes the layout is made of, read alone: the same layout, and the empty part listed
		var read = lib.Shelf.boxes(merged);
		read.boxes.should.eql(boxes); read.empty.should.eql(['nothing']);
		lib.Shelf.layout(read.boxes, spec).should.eql(got.layout);
		got.layout.rows.map(function (r) { return r.label; }).should.eql(['One', 'Two', '']);
		// the part with no triangles: no box, no move, listed
		got.empty.should.eql(['nothing']);
		should.not.exist(partNode(got.scene, 'nothing').translation);
		// every other field kept
		var ga = partNode(got.scene, 'a');
		ga.extras.mine.should.eql({ keep : [1, 2] }); ga.extensions.should.eql({ ACME_thing : { x : 1 } });
		got.scene.gltf.meshes[ga.mesh].extras.mine.should.equal('mesh extra'); got.scene.gltf.meshes[ga.mesh].extensions.should.eql({ ACME_thing : { y : 2 } });
		got.scene.gltf.extras.should.eql({ mine : 'root extra' }); got.scene.gltf.extensions.ACME_thing.should.eql({ z : 3 });
		var strip = function (g) { var c = JSON.parse(JSON.stringify(g)); c.nodes.forEach(function (n) { delete n.translation; }); return JSON.stringify(c); };
		strip(got.scene.gltf).should.equal(before);
		// what a reader sees: each part's transform is its move
		lib.Scenes.parts(got.scene).filter(function (p) { return p.id != 'nothing'; }).forEach(function (p) { p.transform.slice(12, 15).should.eql(want.move[p.id]); });
		await validate(got.scene, 'the arranged scene');
		// a part turned or scaled is refused: its box under the model frame would not be its bounds
		partNode(merged, 'b').scale = [2, 2, 2];
		(function () { lib.Shelf.arrange(merged, null); }).should.throw(/part "b".*scale/);
	});

	it('lays parts out in the scene\'s order whatever their names: "10" before "2", and a part named __proto__ moved like any other (#353)', function () {
		var bx = { min : [0, 0, 0], max : [10, 10, 10] };
		// a null spec: a grid in the scene's order, so "10" (first in the scene) takes the first cell, x = 0
		var merged = lib.Scenes.merge([quad('10', bx.min, bx.max), quad('2', bx.min, bx.max), quad('__proto__', bx.min, bx.max), quad('constructor', bx.min, bx.max)]);
		var got = lib.Shelf.arrange(merged, null);
		var x = function (n) { return partNode(got.scene, n).translation[0]; }, z = function (n) { return partNode(got.scene, n).translation[2]; };
		// a 2 x 2 grid: "10" then "2" on the first row, "__proto__" then "constructor" on the second
		x('10').should.equal(0); (x('2') > x('10')).should.be.true();
		z('10').should.equal(z('2')); (z('__proto__') < z('10')).should.be.true();
		x('__proto__').should.equal(x('10')); x('constructor').should.equal(x('2'));
		// every translation is three numbers (a part named __proto__ used to get an undefined one)
		['10', '2', '__proto__', 'constructor'].forEach(function (n) {
			partNode(got.scene, n).translation.should.have.length(3);
			partNode(got.scene, n).translation.forEach(function (v) { Number.isFinite(v).should.be.true(n); });
			Object.prototype.hasOwnProperty.call(got.layout.move, n).should.be.true(n);
		});
		// the boxes read alone give their names in the scene's order, and the same layout as a Map in that order
		var read = lib.Shelf.boxes(merged);
		read.order.should.eql(['10', '2', '__proto__', 'constructor']);
		Object.prototype.hasOwnProperty.call(read.boxes, '__proto__').should.be.true();
		lib.Shelf.layout(new Map(read.order.map(function (n) { return [n, read.boxes[n]]; })), null).move['10'].should.eql(got.layout.move['10']);
		// a spec placing "__proto__" and "constructor": their places are read, not Object.prototype's
		var spec = { rows : [{ key : 'r', label : 'R' }], columns : [{ key : 'a', label : 'A' }, { key : 'b', label : 'B' }], place : JSON.parse('{"__proto__":["r","b"],"10":["r","a"]}') };
		var L = lib.Shelf.layout(new Map(read.order.map(function (n) { return [n, read.boxes[n]]; })), spec);
		(L.move['__proto__'][0] > L.move['10'][0]).should.be.true();
		L.move['__proto__'][2].should.equal(L.move['10'][2]);
		// unplaced "2" and "constructor" go to the extra row, in the scene's order
		(L.move['constructor'][0] > L.move['2'][0]).should.be.true();
	});

	it('the pottery sample: every part\'s bounds are three\'s box of the geometry the editor draws, and the moves are main\'s layout on them @slow', async function () {
		var d = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/samples/ceramics/italy-by-period.graph.json'), 'utf8'));
		var spec = d.view.shelf, names = Object.keys(d.outputs);
		var sets = { analysis : { scenes : {}, boxes : {} }, view : { scenes : {}, boxes : {} } }, checked = { analysis : 0, view : 0 };
		var arrangeSet = function (which) {
			var s = sets[which];
			// the parts in the document's order, as one engine sends them
			var scenes = names.filter(function (n) { return s.scenes[n] != null; }).map(function (n) { return s.scenes[n]; });
			var boxes = {};
			names.forEach(function (n) { if (s.boxes[n] != null) boxes[n] = s.boxes[n]; });
			var got = lib.Shelf.arrange(lib.Scenes.merge(scenes), spec), want = mainLayout(boxes, spec);
			got.empty.should.eql([]);
			// what the editor does as parts arrive: each part's box read once from its own scene, then the layout of them all
			var one = {};
			scenes.forEach(function (sc) { var b = lib.Shelf.boxes(sc); b.empty.should.eql([]); Object.keys(b.boxes).forEach(function (k) { one[k] = b.boxes[k]; }); });
			lib.Shelf.layout(one, spec).should.eql(got.layout);
			Object.keys(boxes).forEach(function (n) { partNode(got.scene, n).translation.should.eql(want.move[n], which + ' ' + n); });
			return Object.keys(boxes).length;
		};
		var take = function (r) {
			should.exist(r.scene, r.part + ': a scene');
			var which = r.refine ? 'view' : 'analysis', part = lib.Scenes.parts(r.scene)[0], g = E.geometryOf(part);
			g.computeBoundingBox();
			var b = { min : g.boundingBox.min.toArray(), max : g.boundingBox.max.toArray() };
			part.bounds.should.eql(b, which + ' ' + r.part + ': the bounds are three\'s box of the drawn geometry');
			should.not.exist(sets[which].boxes[r.part], which + ' ' + r.part + ': sent once');
			sets[which].boxes[r.part] = b; sets[which].scenes[r.part] = r.scene; checked[which]++;
		};
		// The 73 outputs take about 11 minutes of one core (670 s measured on 2026-12-15 in a 4-core cloud container, most
		// of it in the Boolean and the view mesh), more than the limit, so they are shared between engines in worker threads,
		// each running the same shelf evaluation on its share of the outputs (#442). Each engine's replies are checked in
		// order (its analysis parts, its shelf, its view parts, done), and the boxes and the layout are checked here on all
		// the parts together, as before.
		var n = SHELF_ENGINES;
		var shares = Array.from({ length : n }, function () { return []; });
		names.forEach(function (name, i) { shares[i % n].push(name); });
		await Promise.all(shares.map(function (share) {
			var doc = Object.assign({}, d, { outputs : {} });
			share.forEach(function (name) { doc.outputs[name] = d.outputs[name]; });
			return new Promise(function (resolve, reject) {
				var w = new Worker(SHELF_WORKER, { eval : true, workerData : { lib : require.resolve('../dist/index.js'), doc : doc } });
				workers.push(w);
				var seen = { analysis : [], view : [] }, shelf = false, failed = null, finished = false;
				var fail = function (e) { if (failed == null) { failed = e; stopWorkers(); reject(e); } };
				w.on('message', function (r) {
					try {
						if (r.kind == 'part') {
							(r.refine ? shelf : !shelf).should.equal(true, r.part + (r.refine ? ': a view part after the shelf' : ': an analysis part before the shelf'));
							take(r); seen[r.refine ? 'view' : 'analysis'].push(r.part);
						} else if (r.kind == 'shelf') { shelf.should.equal(false, 'one shelf'); shelf = true; }
						else if (r.kind == 'done') {
							shelf.should.equal(true, 'done after the shelf');
							seen.analysis.should.eql(share, 'every output of the share, in order');
							seen.view.should.eql(share, 'every view part of the share, in order');
							finished = true; resolve(); w.terminate();
						}
					} catch (e) { fail(e); }
				});
				w.on('error', fail);
				w.on('exit', function (code) { if (!finished) fail(new Error('a shelf worker stopped (exit ' + code + ') before done')); });
			});
		}));
		var counts = { analysis : arrangeSet('analysis'), view : arrangeSet('view') };
		counts.analysis.should.equal(names.length);
		counts.view.should.equal(counts.analysis);
		checked.view.should.equal(checked.analysis);
	});

	it('editor/shelf.ts re-exports the scene\'s layout, so the editor and test/testCeramics.cjs use the moved code', function () {
		var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(root, 'editor', 'shelf.ts')], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		m.exports.GAP.should.equal(lib.Shelf.GAP);
		var boxes = { p : { min : [0, 0, 0], max : [3, 4, 5] }, q : { min : [1, 1, 1], max : [9, 2, 3] }, r : { min : [-2, -2, 0], max : [2, 2, 8] } };
		m.exports.layout(boxes, null).should.eql(lib.Shelf.layout(boxes, null));
		lib.Shelf.layout(boxes, null).move.should.eql(mainLayout(boxes, null).move);
	});
});
