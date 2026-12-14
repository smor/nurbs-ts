var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var validator = require('gltf-validator');

// The viewer draws from a glTF scene its worker writes (viewer/worker.ts, #194, D-13, D-17; reading 2 of
// issuecomment-7601860089: the viewer's examples are code, so its worker writes their scene until #195). The worker is
// bundled with esbuild and run against the built library with a stand-in `self`, as test/support/workerFields.cjs runs the
// editor's; the library's ViewScene.of is wrapped so the test also sees the Inspect view the worker turned into the scene.
// What the page reads (ViewScene.read of the posted scene) is compared with what the worker packed before the scene: its
// pack() at commit 8f7c34a (the phase's base), re-typed below.

var ROOT = path.join(__dirname, '..');

// pack() of viewer/worker.ts at 8f7c34a, one layer: Float32Array of positions and normals, Uint32Array of indices,
// Int32Array of pick, field values with non-finite ones as NaN
var packed = function (l) {
	var fields = {};
	for (var k in (l.fields || {})) { var f = l.fields[k]; fields[k] = { values : new Float32Array(f.values.map(function (x) { return isFinite(x) ? x : NaN; })), unit : f.unit, symmetric : f.symmetric }; }
	return { name : l.name, kind : l.kind, color : l.color, visible : l.visible, dashed : !!l.dashed, itemColors : !!l.itemColors,
		pos : new Float32Array(l.positions), idx : l.indices != null ? new Uint32Array(l.indices) : null, pick : l.pick != null ? new Int32Array(l.pick) : null,
		nrm : l.normals != null ? new Float32Array(l.normals) : null, fields : fields };
};
var bytes = function (a) { return Buffer.from(a.buffer, a.byteOffset, a.byteLength); };
// typed arrays byte for byte (NaN patterns and -0 included), both null or both not
var sameBytes = function (got, want, label) {
	if (want == null) { (got === null).should.be.true(label + ' is null'); return; }
	(got != null).should.be.true(label + ' is there');
	got.constructor.should.equal(want.constructor, label + ' type');
	Buffer.compare(bytes(got), bytes(want)).should.equal(0, label + ' byte for byte');
};
// a lines or mesh layer with an empty index list draws nothing, and ViewScene reads it back empty (its documented limit,
// src/view/ViewScene.ts): the page draws nothing from it either way
var drawsNothing = function (ref) { return ref.pos.length == 0 || (ref.kind != 'points' && ref.idx != null && ref.idx.length == 0); };
var checkLayer = function (got, l, label) {
	var want = packed(l);
	['name', 'kind', 'color', 'visible', 'dashed', 'itemColors'].forEach(function (k) { should(got[k]).equal(want[k], label + ' ' + k); });
	if (drawsNothing(want)) {
		got.pos.length.should.equal(0, label + ': draws nothing, read back empty');
		if (want.kind != 'points') got.idx.length.should.equal(0, label + ': no index');
		return;
	}
	sameBytes(got.pos, want.pos, label + ' positions');
	sameBytes(got.nrm, want.nrm, label + ' normals');
	// an index list in order (0, 1, 2, ...) may travel as no index; the page draws the same
	if (want.idx != null && got.idx == null) want.idx.every(function (x, i) { return x == i; }).should.be.true(label + ': indices in order');
	else sameBytes(got.idx, want.idx, label + ' indices');
	if (want.pick == null) (got.pick === null).should.be.true(label + ' pick');
	else Array.from(got.pick).should.eql(Array.from(want.pick), label + ' pick, number for number');
	Object.keys(got.fields).sort().should.eql(Object.keys(want.fields).sort(), label + ' fields');
	for (var k in want.fields) {
		got.fields[k].unit.should.equal(want.fields[k].unit, label + ' ' + k + ' unit');
		got.fields[k].symmetric.should.equal(want.fields[k].symmetric, label + ' ' + k + ' symmetric');
		sameBytes(got.fields[k].values, want.fields[k].values, label + ' field ' + k);
	}
};

// every ArrayBuffer reachable from a message
var buffersIn = function (x, out, seen) {
	if (x == null || typeof x != 'object' || seen.has(x)) return out;
	seen.add(x);
	if (x instanceof ArrayBuffer) out.push(x);
	else if (ArrayBuffer.isView(x)) out.push(x.buffer);
	else for (var k in x) buffersIn(x[k], out, seen);
	return out;
};

// the viewer's worker, bundled, with the views it turned into scenes: run(id) gives { message, transfer, view }
var worker = function () {
	var code = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(ROOT, 'viewer', 'worker.ts')], bundle : true, format : 'cjs', platform : 'node',
		write : false, logLevel : 'error', external : ['../src/index.js'] }).outputFiles[0].text;
	var views = [], posted = [];
	var wrapped = Object.assign({}, lib, { ViewScene : { of : function (v) { views.push(v); return lib.ViewScene.of(v); }, read : lib.ViewScene.read } });
	var self = { postMessage : function (message, transfer) { posted.push({ message : message, transfer : transfer || [] }); } };
	var m = { exports : {} };
	new Function('module', 'exports', 'require', 'self', code)(m, m.exports, function (p) { return p == '../src/index.js' ? wrapped : require(p); }, self);
	return {
		examples : m.exports.EXAMPLES,
		run : function (q) {
			views.length = 0; posted.length = 0;
			self.onmessage({ data : q });
			posted.length.should.equal(1, 'one message a request');
			return { message : posted[0].message, transfer : posted[0].transfer, view : views.length > 0 ? views[0] : null };
		}
	};
};

describe('the viewer draws from a glTF scene its worker writes (viewer/worker.ts, #194, D-13)', function () {
	this.timeout(budget(600000));
	var w = null;
	before(function () { w = worker(); });

	it('reads every example back as the arrays its worker packed before, every buffer handed over once, each scene valid @slow', async function () {
		w.examples.length.should.equal(20, 'the viewer has 20 examples');
		for (var i = 0; i < w.examples.length; i++) {
			var id = w.examples[i].id, got = w.run({ id : i + 1, example : id }), msg = got.message, label = 'example ' + id;
			msg.ok.should.equal(true, label + ': ' + msg.message);
			Object.keys(msg).sort().should.eql(['id', 'ms', 'ok', 'scene', 'solid'], label + ': the message carries the scene, not the arrays');
			msg.id.should.equal(i + 1);
			(got.view != null).should.be.true(label + ': the worker wrote the scene with ViewScene.of');
			// every buffer reachable from the message is in the transfer list, once
			var reach = buffersIn(msg, [], new Set());
			reach.length.should.be.above(0, label + ' has a buffer');
			reach.forEach(function (b) { got.transfer.filter(function (t) { return t === b; }).length.should.equal(1, label + ': a buffer is transferred once'); });
			got.transfer.length.should.equal(new Set(got.transfer).size, label + ': no buffer twice in the transfer list');
			got.transfer.forEach(function (t) { reach.indexOf(t).should.be.above(-1, label + ': the transfer list holds only the message\'s buffers'); });
			// what the page reads
			var v = got.view, back = lib.ViewScene.read(msg.scene);
			back.title.should.equal(v.title, label + ' title'); back.kind.should.equal(v.kind, label + ' kind'); back.facts.should.eql(v.facts, label + ' facts');
			back.layers.length.should.equal(v.layers.length, label + ' layers');
			v.layers.forEach(function (l, j) { checkLayer(back.layers[j], l, label + ' layer ' + l.name); });
			back.items.length.should.equal(v.items.length, label + ' items');
			v.items.forEach(function (it, k) {
				back.items[k].label.should.equal(it.label); back.items[k].type.should.equal(it.type); back.items[k].facts.should.eql(it.facts, label + ' item ' + k + ' facts');
				back.items[k].overlay.length.should.equal(it.overlay.length);
				it.overlay.forEach(function (l, j) { checkLayer(back.items[k].overlay[j], l, label + ' item ' + k + ' overlay ' + l.name); });
			});
			// the scene as a .glb, through the Khronos glTF Validator
			var report = await validator.validateBytes(new Uint8Array(lib.Scenes.toGlb(msg.scene)), { maxIssues : 0, writeTimestamp : false, format : 'glb' });
			var first = report.issues.messages.filter(function (x) { return x.severity == 0; })[0];
			if (report.issues.numErrors != 0) throw new Error(label + ': the Khronos validator found ' + report.issues.numErrors + ' errors, the first ' + first.code + ' at ' + first.pointer + ': ' + first.message);
		}
	});

	it('says why it cannot show a file, and only a B-rep can be written as STEP', function () {
		var bad = w.run({ id : 1, file : { name : 'x.txt', data : new ArrayBuffer(0) } }).message;
		bad.ok.should.equal(false);
		bad.message.should.match(/Drop an \.stl or \.obj mesh/);
		var curve = w.run({ id : 2, example : 'circle' }).message;
		curve.solid.should.equal(false, 'a curve is no solid');
		var step = w.run({ id : 3, step : true }).message;
		step.ok.should.equal(false);
		step.message.should.match(/Only B-rep examples/);
	});
});
