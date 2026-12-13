var should = require('should');
var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph, GraphError = lib.GraphError, Model = lib.Model;

// The sketch node (#323): a sketch document (#322) in a graph, its parameters as inputs, its regions into an extrusion
// whose side faces are named by the curves (boss.sk.a, decision D4 of #197), what it publishes as outputs, and the
// conversion that gives 507's rank-named profiles their ids. Every number below is measured on the built solid or the
// solved sketch, never retyped from the code.

var root = path.join(__dirname, '..');
var read = function (f) { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); };
var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
var PLATE = 'editor/samples/sketched-plate.graph.json', CHAMFER = 'editor/samples/sketched-plate-chamfer.graph.json';

// a rectangle w by h, corner A fixed at the origin, drawn a little off (the solve moves it), fully constrained
var rect = function (extra) {
	return Object.assign({ sketch : 1, params : { w : 40, h : 20 },
		entities : [
			{ id : 'A', kind : 'point', at : [0, 0] }, { id : 'B', kind : 'point', at : [41, 1] },
			{ id : 'C', kind : 'point', at : [40, 21] }, { id : 'D', kind : 'point', at : [-1, 19] },
			{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : 'B', to : 'C' },
			{ id : 'c', kind : 'segment', from : 'C', to : 'D' }, { id : 'd', kind : 'segment', from : 'D', to : 'A' } ],
		constraints : [
			{ kind : 'fixed', of : ['A'] }, { kind : 'horizontal', of : ['a'] }, { kind : 'horizontal', of : ['c'] },
			{ kind : 'vertical', of : ['b'] }, { kind : 'vertical', of : ['d'] },
			{ id : 'width', kind : 'length', of : ['a'], value : 'w' }, { id : 'height', kind : 'length', of : ['b'], value : 'h' } ] }, extra || {});
};
var boss = function (sketch, nodes) {
	return { version : 2, nodes : Object.assign({ sk : { type : 'sketch', sketch : sketch }, boss : { type : 'profile/extrude', in : { region : '@sk.regions', height : 10 } } }, nodes || {}),
		outputs : { boss : '@boss' } };
};
var built = function (doc) {
	var r = new Graph().evaluate(doc);
	r.verdict.kind.should.equal('buildable', (r.verdict.reasons || []).join('; '));
	return r;
};
var sketchValue = function (doc) {
	return new Graph().values(doc).values.filter(function (v) { return v.node == 'sk' && v.port == 'sketch'; })[0].value;
};
// the mesh's bounding box
var box = function (mesh) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	mesh.vertices.forEach(function (p) { for (var k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } });
	return { lo : lo, hi : hi };
};

describe('the sketch node (#323)', function () {
	this.timeout(budget(60000));

	describe('regions into an extrusion', function () {
		it('extrudes the sample plate into a closed 2-manifold whose volume is the plate less its hole, exactly as the solved sketch says', function () {
			var r = built(read(PLATE));
			r.result.report.manifold.closedManifold.should.be.true();
			// 60 by 30 less a hole of diameter 10, 8 high: the solid's volume is the mesh's, whose chords round the hole cut
			// inside it, so it may only be a little more than the exact one
			var exact = (60 * 30 - Math.PI * 25) * 8;
			r.result.report.volume.should.be.within(exact, exact * (1 + 1e-3));
			var b = box(r.result.mesh);
			b.lo.should.eql([0, 0, 0]);
			b.hi[0].should.be.approximately(60, 1e-12); b.hi[1].should.be.approximately(30, 1e-12); b.hi[2].should.be.approximately(8, 1e-12);
		});

		it('names each side face after its curve: the node, the sketch, the curve (plate.sk.bottom), and the hole after the circle', function () {
			var names = built(read(PLATE)).faceNames;
			names.should.containDeep(['plate.bottom', 'plate.top', 'plate.sk.bottom', 'plate.sk.right', 'plate.sk.top', 'plate.sk.left', 'plate.sk.hole']);
			names.filter(function (n) { return /^plate\.(outer|hole\d)/.test(n); }).should.eql([]);
		});

		it('keeps every other face name, on the same face, when a segment is inserted (a chamfer cut into a corner)', function () {
			var a = built(read(PLATE)), b = built(read(CHAMFER));
			var before = a.faceNames.filter(function (n, i, all) { return all.indexOf(n) == i; });
			var after = b.faceNames.filter(function (n, i, all) { return all.indexOf(n) == i; });
			after.filter(function (n) { return before.indexOf(n) < 0; }).should.eql(['plate.sk.chamfer']);
			before.filter(function (n) { return after.indexOf(n) < 0; }).should.eql([]);
			// the corner cut away is a right triangle of legs 6, 8 high: the volume tells the chamfer is where it was drawn
			(a.result.report.volume - b.result.report.volume).should.be.approximately(6 * 6 / 2 * 8, 1e-6);
			b.result.report.manifold.closedManifold.should.be.true();
		});

		it('revolves and sweeps a sketch\'s region, their side faces named by the curves too', function () {
			// a rectangle off the axis, revolved a full turn: a ring 10 to 50 out, 20 high
			var sk = rect({ params : { w : 40, h : 20 }, constraints : rect().constraints.slice(1).concat([{ kind : 'fixed', of : ['A'], at : [10, 0] }]) });
			var r = built({ version : 2, nodes : { sk : { type : 'sketch', sketch : sk }, ring : { type : 'profile/revolve', in : { region : '@sk.regions' } } }, outputs : { ring : '@ring' } });
			r.result.report.manifold.closedManifold.should.be.true();
			r.faceNames.filter(function (n) { return /^ring\.sk\.[abcd]$/.test(n); }).length.should.be.above(2);
			var exact = Math.PI * (50 * 50 - 10 * 10) * 20;
			r.result.report.volume.should.be.within(exact * 0.99, exact * 1.01);
		});
	});

	describe('published inputs: the parameters', function () {
		it('gives the node an input per parameter, by its name, holding the document\'s value', function () {
			var t = Graph.sketchType({ type : 'sketch', sketch : rect() }, 'sk');
			Object.keys(t.inputs).should.eql(['plane', 'w', 'h']);
			t.inputs.w.value.should.equal(40);
			t.inputs.h.value.should.equal(20);
		});

		it('solves a wired input bit for bit as the same value written in the document, and an input left alone with the document\'s value', function () {
			var wired = boss(rect(), { len : { type : 'number', in : { value : 52.3 } } });
			wired.nodes.sk.in = { w : '@len' };
			var written = boss(rect({ params : { w : 52.3, h : 20 } }));
			var a = built(wired), b = built(written);
			JSON.stringify(sketchValue(wired)).should.equal(JSON.stringify(sketchValue(written)));
			a.result.report.volume.should.equal(b.result.report.volume);
			a.result.mesh.vertices.length.should.be.above(0);
			JSON.stringify(a.result.mesh.vertices).should.equal(JSON.stringify(b.result.mesh.vertices));
			sketchValue(wired).points.B[0].should.equal(52.3);
			// left alone: the document's 40, as if 40 were wired
			var alone = boss(rect()), forty = boss(rect(), { len : { type : 'number', in : { value : 40 } } });
			forty.nodes.sk.in = { w : '@len' };
			JSON.stringify(sketchValue(alone)).should.equal(JSON.stringify(sketchValue(forty)));
			sketchValue(alone).points.B[0].should.equal(40);
		});

		it('takes an expression of number nodes on an input, and uses a parameter added to the document in a dimension', function () {
			var d = boss(rect({ params : { w : 40, h : 20, m : 3 } }), { k : { type : 'number', in : { value : 7 } } });
			d.nodes.sk.sketch.constraints[6] = { id : 'height', kind : 'length', of : ['b'], value : 'h + m' };
			d.nodes.sk.in = { w : 'k * 10' };
			var v = sketchValue(d);
			v.points.C[0].should.be.approximately(70, 1e-9);
			v.points.C[1].should.be.approximately(23, 1e-9);
		});

		it('refuses an input the sketch does not have, a parameter named like the plane, and a value that is not a number', function () {
			var d = boss(rect());
			d.nodes.sk.in = { depth : 3 };
			(function () { Graph.compile(d); }).should.throw(/depth/);
			(function () { Graph.sketchType({ type : 'sketch', sketch : rect({ params : { plane : 1 } }) }, 'sk'); }).should.throw(/plane input/);
			(function () { Graph.sketchType({ type : 'sketch', sketch : rect({ params : { w : 'x' } }) }, 'sk'); }).should.throw(/not a finite number/);
			(function () { Graph.sketchType({ type : 'sketch', sketch : rect({ params : { sin : 1 } }) }, 'sk'); }).should.throw(/function or a constant/);
		});
	});

	describe('published outputs', function () {
		it('has the standard outputs always, and only what the document publishes besides', function () {
			Object.keys(Graph.sketchType({ type : 'sketch', sketch : rect() }, 'sk').outputs).should.eql(['regions', 'sketch', 'report']);
			var t = Graph.sketchType({ type : 'sketch', sketch : rect({ publish : ['width', 'C', 'a'] }) }, 'sk');
			t.outputs.should.eql({ regions : 'region', sketch : 'sketch', report : 'text', width : 'number', C : 'point', a : 'curve' });
		});

		it('gives a published measured dimension the distance measured on the solved sketch', function () {
			var sk = rect({ publish : ['diag'] });
			sk.constraints = sk.constraints.concat([{ id : 'diag', kind : 'distance', of : ['A', 'C'], value : 0, drives : false }]);
			var d = boss(sk);
			var r = built(d), v = sketchValue(d);
			var dx = v.points.C[0] - v.points.A[0], dy = v.points.C[1] - v.points.A[1];
			r.parameters.sk_diag.should.equal(Math.hypot(dx, dy));
			r.parameters.sk_diag.should.be.approximately(Math.hypot(40, 20), 1e-9);
			// wired on: the measured value drives another node (a cylinder as tall as the diagonal)
			d.nodes.post = { type : 'primitive/cylinder', in : { radius : 2, height : '@sk.diag' } };
			d.outputs = { post : '@post' };
			var b = box(built(d).result.mesh);
			(b.hi[2] - b.lo[2]).should.be.approximately(Math.hypot(40, 20), 1e-9);
		});

		it('gives a published point and segment on the sketch\'s plane, moved with it', function () {
			var d = boss(rect({ publish : ['C', 'a'] }), { pl : { type : 'plane', in : { value : { origin : [5, 6, 7], x : [0, 1, 0], y : [0, 0, 1] } } } });
			d.nodes.sk.in = { plane : '@pl' };
			var vals = new Graph().values(d).values;
			var C = vals.filter(function (v) { return v.port == 'C'; })[0];
			C.type.should.equal('point');
			// C = (40, 20) in the sketch: 5 + 0, 6 + 40, 7 + 20
			C.value[0].should.be.approximately(5, 1e-12); C.value[1].should.be.approximately(46, 1e-12); C.value[2].should.be.approximately(27, 1e-12);
			vals.filter(function (v) { return v.port == 'a'; })[0].type.should.equal('curve');
			// the extrusion is built flat, then the plane moves it: 40 along y, 20 along z, 10 along x
			var b = box(built(d).result.mesh);
			b.lo[0].should.be.approximately(5, 1e-9); b.hi[0].should.be.approximately(15, 1e-9);
			b.lo[1].should.be.approximately(6, 1e-9); b.hi[1].should.be.approximately(46, 1e-9);
			b.lo[2].should.be.approximately(7, 1e-9); b.hi[2].should.be.approximately(27, 1e-9);
		});

		it('refuses to publish an id the sketch does not have, a constraint that takes no value, and an id named like a standard output', function () {
			(function () { Graph.sketchType({ type : 'sketch', sketch : rect({ publish : ['nope'] }) }, 'sk'); }).should.throw(/nope/);
			(function () { Graph.sketchType({ type : 'sketch', sketch : rect({ publish : ['horizontal(a)'] }) }, 'sk'); }).should.throw();
			var sk = rect({ publish : ['report'] });
			sk.entities = sk.entities.concat([{ id : 'report', kind : 'point', at : [5, 5] }]);
			(function () { Graph.sketchType({ type : 'sketch', sketch : sk }, 'sk'); }).should.throw(/standard outputs/);
		});
	});

	describe('fully constrained required, and what is refused', function () {
		it('refuses two published things that would share one hidden name (a point "a_from" and the start of a segment "a")', function () {
			var sk = rect({ publish : ['a', 'a_from'] });
			sk.entities = sk.entities.concat([{ id : 'a_from', kind : 'point', at : [5, 5] }]);
			sk.constraints = sk.constraints.concat([{ kind : 'fixed', of : ['a_from'] }]);
			(function () { Graph.compile(boss(sk)); }).should.throw(/two things that need the name "sk__a_from_u"/);
		});

		it('refuses a sketch the document requires fully constrained even when nothing uses it', function () {
			var loose = rect();
			loose.constraints = loose.constraints.filter(function (c) { return c.id != 'height'; });
			var d = boss(rect(), { spare : { type : 'sketch', sketch : loose } });
			built(d);
			d.requireFull = true;
			(function () { new Graph().evaluate(d); }).should.throw(/"spare" must be fully constrained/);
		});

		it('builds an under-constrained sketch, but refuses it once the document asks for a fully constrained one, saying what is missing', function () {
			var loose = rect();
			loose.constraints = loose.constraints.filter(function (c) { return c.id != 'height'; });
			var r = built(boss(loose));
			r.sketches.sk.state.should.not.equal('full');
			var strict = boss(loose);
			strict.requireFull = true;
			(function () { new Graph().evaluate(strict); }).should.throw(/fully constrained/);
		});

		it('refuses a profile written out next to a wired region, and a region from a sketch that has none', function () {
			var d = boss(rect());
			d.nodes.boss.in.profile = { outer : { kind : 'circle', center : [0, 0], r : 5 } };
			(function () { Graph.compile(d); }).should.throw(/would be ignored/);
			var open = rect();
			open.entities = open.entities.filter(function (e) { return e.id != 'd'; });
			open.constraints = open.constraints.filter(function (c) { return c.of.indexOf('d') < 0; });
			(function () { new Graph().evaluate(boss(open)); }).should.throw(/no closed loop/);
		});
	});

	// docs/roadmap.md, milestone 2: "a profile drawn as a sketch with constraints solves, says whether it is fully
	// constrained, and solves again when a dimension changes"
	it('the milestone-2 closing test, sketch part: the sample solves, says it is fully constrained, and solves again when a dimension changes', function () {
		var d = read(PLATE);
		var r = built(d);
		r.sketches.sk.status.should.equal('solved');
		r.sketches.sk.state.should.equal('full');
		r.sketches.sk.message.should.match(/fully constrained/);
		// a dimension changed in the document: the plate 40 high instead of 30, the hole still half way up
		d.nodes.sk.sketch.params.h = 40;
		var again = built(d);
		again.sketches.sk.state.should.equal('full');
		var b = box(again.result.mesh);
		b.hi[1].should.be.approximately(40, 1e-12);
		sketchValue(d).points.E[1].should.be.approximately(20, 1e-12);
		// and through the slider wired to w
		d.nodes.length.in.value = 80;
		box(built(d).result.mesh).hi[0].should.be.approximately(80, 1e-12);
	});
});

describe('the profile ids conversion (#323, scripts/convert-profile-ids.mjs)', function () {
	this.timeout(budget(120000));
	var dir;
	beforeEach(function () { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'profile-ids-')); });
	afterEach(function () { fs.rmSync(dir, { recursive : true, force : true }); });
	var run = function (args) {
		return cp.spawnSync(process.execPath, [path.join(root, 'scripts', 'convert-profile-ids.mjs')].concat(args), { encoding : 'utf8' });
	};

	it('gives each segment its rank as id, a circle "0", leaves a path with ids alone, and --check says what it would change', function () {
		var f = path.join(dir, 'm.json');
		fs.writeFileSync(f, JSON.stringify({ version : 1, parameters : {}, features : {
			e : { type : 'extrude', height : 1, profile : { outer : { kind : 'path', start : [0, 0], segments : [{ type : 'line', to : [1, 0] }, { type : 'line', to : [0, 1] }, { type : 'line', to : [0, 0] }] },
				holes : [{ kind : 'circle', center : [0.2, 0.2], r : 0.1 }] } },
			k : { type : 'extrude', height : 1, profile : { outer : { kind : 'path', start : [0, 0], segments : [{ type : 'line', to : [1, 0], id : 'x' }, { type : 'line', to : [0, 0], id : 'y' }] } } } },
			output : 'e' }));
		var c = run(['--check', f]);
		c.status.should.equal(1, c.stderr);
		c.stdout.should.containEql('4 change(s) to make');
		run([f]).status.should.equal(0);
		var m = JSON.parse(fs.readFileSync(f, 'utf8'));
		m.features.e.profile.outer.segments.map(function (s) { return s.id; }).should.eql(['0', '1', '2']);
		m.features.e.profile.holes[0].id.should.equal('0');
		m.features.k.profile.outer.segments.map(function (s) { return s.id; }).should.eql(['x', 'y']);
		run(['--check', f]).status.should.equal(0);
	});

	it('converts 507\'s documents (an extrusion, a revolve and a sweep, from its sentinel probes) into documents that build the same solids with the same face names, and sets "fully constrained required" @slow', function () {
		var from = path.join(root, 'test', 'fixtures', 'profile-ids');
		var files = fs.readdirSync(from).filter(function (f) { return /\.json$/.test(f); });
		files.length.should.equal(3);
		files.forEach(function (f) { fs.copyFileSync(path.join(from, f), path.join(dir, f)); });
		var r = run(['--require-full'].concat(files.map(function (f) { return path.join(dir, f); })));
		r.status.should.equal(0, r.stderr);
		r.stdout.should.containEql('3 of 3 file(s) changed');
		files.forEach(function (f) {
			var before = JSON.parse(fs.readFileSync(path.join(from, f), 'utf8')), after = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
			after.requireFull.should.be.true();
			JSON.stringify(after).should.match(/"id":"0"/);
			var a = new Graph().evaluate(before), b = new Graph().evaluate(after);
			b.result.report.volume.should.equal(a.result.report.volume, f);
			b.faceNames.should.eql(a.faceNames, f);
		});
	});
});
