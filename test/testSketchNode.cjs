var should = require('should');
var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var Graph = lib.Graph, GraphError = lib.GraphError, Model = lib.Model;

// The sketch node (#323): a sketch document (#322) in a graph, its parameters as inputs, its regions into an extrusion
// whose side faces are named by the curves (boss.sk.a, decision D4 of #197), what it publishes as outputs, and the
// conversion that gives 507's rank-named profiles their ids. Every number below is measured on the built solid or the
// solved sketch, never retyped from the code.

var root = path.join(__dirname, '..');
var read = function (f) { return JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')); };
var clone = function (x) { return JSON.parse(JSON.stringify(x)); };
var PLATE = 'test/fixtures/samples/sketched-plate.graph.json', CHAMFER = 'test/fixtures/samples/sketched-plate-chamfer.graph.json';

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
			clone(t.outputs).should.eql({ regions : 'region', sketch : 'sketch', report : 'text', width : 'number', C : 'point', a : 'curve' });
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

	describe('what the second review found (CodeRabbit on PR #351)', function () {
		var loose = function () { var l = rect(); l.constraints = l.constraints.filter(function (c) { return c.id != 'height'; }); return l; };
		var measured = function (id, of) { return { id : id, kind : 'distance', of : of, value : 0, drives : false }; };

		it('refuses two sketches whose number outputs would share one name in expressions ("a_b".c2 and "a".b_c2)', function () {
			var s1 = rect({ publish : ['c2'] }), s2 = rect({ publish : ['b_c2'] });
			s1.constraints.push(measured('c2', ['A', 'C'])); s2.constraints.push(measured('b_c2', ['A', 'B']));
			(function () { Graph.compile({ version : 2, nodes : { a_b : { type : 'sketch', sketch : s1 }, a : { type : 'sketch', sketch : s2 },
				boss : { type : 'profile/extrude', in : { region : '@a.regions', height : 1 } } }, outputs : { boss : '@boss' } }); })
				.should.throw(/would both be "a_b_c2"/);
		});

		it('reads "@sk.value" in an expression as the published dimension "value", as its wire does', function () {
			var sk = rect({ publish : ['value'] });
			sk.constraints.push(measured('value', ['A', 'C']));
			var d = boss(sk, { post : { type : 'primitive/cylinder', in : { radius : 2, height : '@sk.value * 2' } } });
			d.outputs = { post : '@post' };
			var b = box(built(d).result.mesh);
			(b.hi[2] - b.lo[2]).should.be.approximately(2 * Math.hypot(40, 20), 1e-9);
		});

		it('moves a published segment wired into a transform\'s geometry (not the regions)', function () {
			var d = boss(rect({ publish : ['a'] }), { mv : { type : 'transform/move', in : { geometry : '@sk.a', x : 1, y : 2, z : 3 } } });
			var v = new Graph().values(d).values.filter(function (x) { return x.node == 'mv'; })[0];
			should(v.error).be.undefined();
			v.type.should.equal('curve');
			v.name.should.equal('mv/sk/a');
		});

		it('still gives a sketch\'s values when another node does not compile, and keeps "fully constrained required" for them', function () {
			var bad = { bad : { type : 'primitive/cylinder', in : { radius : '@nope', height : 2 } } };
			var r = new Graph().values(boss(rect(), bad));
			r.error.should.match(/nope/);
			r.values.filter(function (v) { return v.node == 'sk' && v.error == null; }).map(function (v) { return v.port; }).should.eql(['sketch', 'report']);
			// the same with a loose sketch the document requires fully constrained: refused, never drawn as if it were allowed
			var d = boss(loose(), Object.assign({ m : { type : 'mesh/from-solid', in : { of : '@boss' } } }, bad));
			d.requireFull = true;
			var vals = new Graph().values(d).values;
			vals.filter(function (v) { return v.node == 'm'; })[0].error.should.match(/must be fully constrained/);
			vals.filter(function (v) { return v.node == 'sk' && v.port == 'sketch'; })[0].error.should.match(/must be fully constrained/);
		});

		it('does not call a sketch that is redundant and still free "fully constrained"', function () {
			var sk = rect();
			sk.constraints = sk.constraints.filter(function (c) { return c.kind != 'fixed'; }).concat([{ id : 'again', kind : 'horizontal', of : ['a'] }]);
			var s = built(boss(sk)).sketches.sk;
			s.state.should.equal('redundant');
			s.freedom.should.equal(2);
			s.message.should.not.match(/fully constrained/);
			s.message.should.match(/2 degrees of freedom left, with redundant constraints/);
		});

		it('refuses, in a model document, an unused sketch whose own document requires it fully constrained', function () {
			var l = loose(); l.requireFull = true;
			var m = { version : 1, sketches : { spare : { document : l } }, features : { b : { type : 'box', min : [0, 0, 0], max : [1, 1, 1] } }, output : 'b' };
			(function () { new Model().evaluate(m); }).should.throw(/"spare" must be fully constrained/);
			delete l.requireFull;
			new Model().evaluate(m).verdict.should.be.ok();
		});

		it('does not build a switch\'s branch that is left out, even from a sketch it cannot build from', function () {
			var open = rect();
			open.entities = open.entities.filter(function (e) { return e.id != 'd'; });
			open.constraints = open.constraints.filter(function (c) { return c.of.indexOf('d') < 0; });
			var m = { version : 1, sketches : { open : { document : open } }, features : {
				b : { type : 'box', min : [0, 0, 0], max : [1, 1, 1] }, e : { type : 'extrude', height : 1, profile : { sketch : 'open' } },
				c : { type : 'choose', when : 1, then : 'b', else : 'e' } }, output : 'c' };
			var r = new Model().evaluate(m);
			r.chosen.c.should.be.true();
			r.sketches.open.loose.length.should.be.above(0);
			m.features.c.when = 0;
			(function () { new Model().evaluate(m); }).should.throw(/no closed loop/);
		});

		it('keeps a sketch and a parameter named "__proto__" as entries like the others', function () {
			var doc = rect({ params : JSON.parse('{"__proto__": 10, "h": 20}') });
			doc.constraints[5] = { id : 'width', kind : 'length', of : ['a'], value : '__proto__' };
			var sketches = JSON.parse('{"__proto__": {}}');
			sketches['__proto__'].document = doc;
			sketches['__proto__'].params = JSON.parse('{"__proto__": 5}');
			var m = { version : 1, sketches : sketches, parameters : { w : { sketch : '__proto__', measure : 'B.u' } },
				features : { b : { type : 'box', min : [0, 0, 0], max : ['w', 1, 1] } }, output : 'b' };
			var r = new Model().evaluate(m);
			r.parameters.w.should.equal(5);
			Object.keys(r.sketches).should.eql(['__proto__']);
			JSON.parse(JSON.stringify(r.sketches)).should.have.ownProperty('__proto__');
		});

		it('describes a compiled model\'s sketches and measured parameters in the model schema', function () {
			var Ajv2020 = require('ajv/dist/2020').default;
			var valid = new Ajv2020({ allErrors : true, strict : true, allowUnionTypes : true }).compile(read('schema/model.v1.schema.json'));
			var c = Graph.compile(read(PLATE));
			var m = { version : 1, sketches : c.sketches, parameters : c.parameters, features : { b : { type : 'box', min : [0, 0, 0], max : [1, 1, 1] } }, output : 'b' };
			valid(m).should.equal(true, JSON.stringify(valid.errors));
			m.sketches.sk.extra = 1;
			valid(m).should.equal(false);
		});
	});

	// docs/roadmap.md, milestone 2: "a profile drawn as a sketch with constraints solves, says whether it is fully
	// constrained, and solves again when a dimension changes"
	describe('what the third review found (CodeRabbit on PR #351, pass 2)', function () {
		var pipeOn = function (sk, seg) { return { type : 'freeform/pipe', in : { path : '@' + sk + '.' + seg, radius : 1 } }; };

		it('refuses, in a model document, an unused sketch whose own document requires it fully constrained and that conflicts', function () {
			var c = rect(); c.constraints.push({ kind : 'length', of : ['c'], value : 50 });
			c.requireFull = true;
			var m = { version : 1, sketches : { spare : { document : c } }, features : { b : { type : 'box', min : [0, 0, 0], max : [1, 1, 1] } }, output : 'b' };
			(function () { new Model().evaluate(m); }).should.throw(/spare/);
			delete c.requireFull;
			new Model().evaluate(m).verdict.should.be.ok();
		});

		it('refuses two sketches whose published curves would share one hidden name for the same point ("a__b".c and "a".b__c, both from A)', function () {
			var s1 = rect({ publish : ['c'] }), s2 = rect({ publish : ['b__c'] });
			s1.entities[6].from = 'A'; s2.entities[6].from = 'A'; s2.entities[6].id = 'b__c';
			(function () { Graph.compile({ version : 2, nodes : { a__b : { type : 'sketch', sketch : s1 }, a : { type : 'sketch', sketch : s2 },
				p1 : pipeOn('a__b', 'c'), p2 : pipeOn('a', 'b__c') }, outputs : { p1 : '@p1', p2 : '@p2' } }); })
				.should.throw(/two things that need the name "a__b__c_from_u"/);
		});

		it('refuses a published curve whose hidden name an instance\'s parameter has already ("i__sk".a and the instance "i" of a part with "sk".a)', function () {
			var part = { version : 2, nodes : { sk : { type : 'sketch', sketch : rect({ publish : ['a'] }) }, p : pipeOn('sk', 'a') }, outputs : { p : '@p' } };
			var doc = { version : 2, components : { part : part }, nodes : { i : { type : 'component', use : '#part' },
				i__sk : { type : 'sketch', sketch : rect({ publish : ['a'] }) }, q : pipeOn('i__sk', 'a') }, outputs : { i : '@i.p', q : '@q' } };
			(function () { Graph.compile(doc); }).should.throw(/"i__sk__a_from_u" for what it publishes, and a parameter has it/);
			doc.nodes.j__sk = doc.nodes.i__sk; delete doc.nodes.i__sk; doc.nodes.q.in.path = '@j__sk.a';
			Graph.compile(doc).parameters.should.have.ownProperty('i__sk__a_from_u');
		});

		it('solves a sketch at its input "__proto__" written on the node, and gives the node that input and that output', function () {
			var s = rect({ params : JSON.parse('{"__proto__": 10, "h": 20}'), publish : ['__proto__'] });
			s.constraints[5].value = '__proto__';
			s.constraints.push({ id : '__proto__', kind : 'distance', of : ['A', 'B'], value : 0, drives : false });
			var d = boss(s);
			d.nodes.sk.in = JSON.parse('{"__proto__": 5}');
			var b = box(built(d).result.mesh);
			b.hi[0].should.be.approximately(5, 1e-9);
			delete d.nodes.sk.in;
			box(built(d).result.mesh).hi[0].should.be.approximately(10, 1e-9);
			var t = Graph.sketchType(d.nodes.sk, 'sk');
			Object.keys(t.inputs).should.eql(['plane', '__proto__', 'h']);
			Object.keys(t.outputs).should.containEql('__proto__');
			t.outputs['__proto__'].should.equal('number');
		});
	});

	describe('what the fourth review found (CodeRabbit on PR #351, pass 3)', function () {
		var loose = function () { var l = rect(); l.constraints = l.constraints.filter(function (c) { return c.id != 'height'; }); return l; };

		it('refuses a node named "__proto__" rather than dropping it (an unused loose sketch would escape "fully constrained required")', function () {
			var d = boss(rect());
			d.nodes = Object.assign(JSON.parse('{"__proto__": {"type": "sketch"}}'), d.nodes);
			d.nodes['__proto__'].sketch = loose();
			Object.keys(d.nodes).should.containEql('__proto__');
			(function () { Graph.compile(d); }).should.throw(/"__proto__" cannot be a node id/);
		});

		it('refuses a sweep whose hidden end values take a published dimension\'s name, in either order (sketch "s_" publishing "start_dx", sweep "s")', function () {
			var sk = rect({ publish : ['start_dx'] });
			sk.constraints.push({ id : 'start_dx', kind : 'distance', of : ['A', 'C'], value : 0, drives : false });
			var sweep = { type : 'profile/sweep', in : { x : '10 + t', y : '0', z : '0', profile : { outer : { kind : 'circle', center : [0, 0], r : 0.5 } } } };
			var order = function (sketchFirst) {
				var nodes = sketchFirst ? { s_ : { type : 'sketch', sketch : sk }, s : sweep } : { s : sweep, s_ : { type : 'sketch', sketch : sk } };
				nodes.c = { type : 'primitive/box', in : { width : '@s_.start_dx', depth : 1, height : 1 } };
				return { version : 2, nodes : nodes, outputs : { c : '@c', s : '@s' } };
			};
			(function () { Graph.compile(order(true)); }).should.throw(/s__start_dx/);
			(function () { Graph.compile(order(false)); }).should.throw(/s__start_dx/);
		});

		it('refuses two instances whose parameters would meet once flattened (an instance "a" of a part with "b__c", one "a__b" of a part with "c")', function () {
			var part = function (num) { var nodes = { b : { type : 'primitive/box', in : { width : '@' + num, depth : 1, height : 1 } } }; nodes[num] = { type : 'number', in : { value : 2 } };
				return { version : 2, nodes : nodes, outputs : { b : '@b' } }; };
			var doc = { version : 2, components : { p1 : part('b__c'), p2 : part('c') },
				nodes : { a : { type : 'component', use : '#p1' }, a__b : { type : 'component', use : '#p2' } }, outputs : { a : '@a.b', ab : '@a__b.b' } };
			(function () { Graph.compile(doc); }).should.throw(/would be named "a__b__c", which another parameter already is/);
			doc.nodes.x = doc.nodes.a__b; delete doc.nodes.a__b; doc.outputs.ab = '@x.b';
			Graph.compile(doc).parameters.should.have.ownProperty('a__b__c');
		});
	});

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

	it('writes anew the pin of a component of the same file once its profile has ids, so it still builds, with the same face names', function () {
		var part = { version : 2, nodes : { p : { type : 'profile/extrude', in : { height : 1, profile : { outer : { kind : 'path', start : [0, 0],
			segments : [{ type : 'line', to : [2, 0] }, { type : 'line', to : [0, 2] }, { type : 'line', to : [0, 0] }] } } } } }, outputs : { p : '@p' } };
		var doc = { version : 2, components : { part : part }, nodes : { i : { type : 'component', use : '#part', hash : Graph.hash(part) } }, outputs : { i : '@i.p' } };
		var before = built(doc).faceNames;
		var f = path.join(dir, 'c.json');
		fs.writeFileSync(f, JSON.stringify(doc));
		var r = run([f]);
		r.status.should.equal(0, r.stderr);
		r.stdout.should.containEql('its hash as a component is now');
		var after = JSON.parse(fs.readFileSync(f, 'utf8'));
		after.nodes.i.hash.should.not.equal(doc.nodes.i.hash);
		after.nodes.i.hash.should.equal(Graph.hash(after.components.part));
		built(after).faceNames.should.eql(before);
		run(['--check', f]).status.should.equal(0);
	});

	it('leaves alone a pin that was already stale before the conversion (it pinned another version of the component)', function () {
		var part = { version : 2, nodes : { p : { type : 'profile/extrude', in : { height : 1, profile : { outer : { kind : 'path', start : [0, 0],
			segments : [{ type : 'line', to : [2, 0] }, { type : 'line', to : [0, 2] }, { type : 'line', to : [0, 0] }] } } } } }, outputs : { p : '@p' } };
		var doc = { version : 2, components : { part : part }, nodes : {
			i : { type : 'component', use : '#part', hash : Graph.hash(part) }, old : { type : 'component', use : '#part', hash : 'sha256:stale' } }, outputs : { i : '@i.p' } };
		var f = path.join(dir, 's.json');
		fs.writeFileSync(f, JSON.stringify(doc));
		var r = run([f]);
		r.status.should.equal(0, r.stderr);
		var after = JSON.parse(fs.readFileSync(f, 'utf8'));
		after.nodes.i.hash.should.equal(Graph.hash(after.components.part));
		after.nodes.old.hash.should.equal('sha256:stale');
	});

	it('follows a chain of pins to the final versions (the root pins A, A pins B, both converted), whatever order they are visited in', function () {
		var tri = function (h) { return { outer : { kind : 'path', start : [0, 0], segments : [{ type : 'line', to : [h, 0] }, { type : 'line', to : [0, h] }, { type : 'line', to : [0, 0] }] } }; };
		var b = { version : 2, nodes : { p : { type : 'profile/extrude', in : { height : 1, profile : tri(2) } } }, outputs : { p : '@p' } };
		var a = { version : 2, nodes : { p : { type : 'profile/extrude', in : { height : 1, profile : tri(3) } }, j : { type : 'component', use : '#b', hash : Graph.hash(b) } },
			outputs : { p : '@p', q : '@j.p' } };
		var doc = { version : 2, components : { a : a, b : b }, nodes : { i : { type : 'component', use : '#a', hash : Graph.hash(a) } }, outputs : { i : '@i.p', k : '@i.q' } };
		var before = built(doc).faceNames;
		var f = path.join(dir, 'chain.json');
		fs.writeFileSync(f, JSON.stringify(doc));
		var r = run([f]);
		r.status.should.equal(0, r.stderr);
		var after = JSON.parse(fs.readFileSync(f, 'utf8'));
		after.components.a.nodes.j.hash.should.equal(Graph.hash(after.components.b));
		after.nodes.i.hash.should.equal(Graph.hash(after.components.a));
		built(after).faceNames.should.eql(before);
	});

	it('bundles the library with one copy of the kernel, from its sources, when the bundle takes the alias (owner\'s decision of 2026-12-14)', function () {
		var esbuild = require('esbuild');
		var r = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(root, 'src', 'index.ts')], bundle : true, format : 'cjs', platform : 'node',
			write : false, metafile : true, logLevel : 'error', absWorkingDir : root });
		var inputs = Object.keys(r.metafile.inputs);
		inputs.filter(function (f) { return /^(dist|packages\/[^/]+\/dist)\//.test(f); }).should.eql([]);
		inputs.should.containEql('src/core/Vec.ts');
		inputs.filter(function (f) { return /^build\/lib\/sketch\//.test(f); }).length.should.be.above(0);
	});

	it('keeps the editor\'s sketch card usable on a null constraint, and refuses a parameter named "__proto__"', function () {
		var esbuild = require('esbuild');
		var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(root, 'editor', 'sketch.ts')], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error',
			external : ['../src/index.js'] });
		var m = { exports : {} };
		// the editor's "../src/index.js" is the built library
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, function (id) { return id == '../src/index.js' ? lib : require(id); });
		var node = { type : 'sketch', sketch : rect() };
		node.sketch.constraints = node.sketch.constraints.concat([null]);
		m.exports.dimensionsOf(node).map(function (d) { return d.name; }).should.eql(['width', 'height']);
		// a measured dimension is told apart, so the card shows its measured value, not its placeholder 0
		var plate = read(PLATE).nodes.sk;
		m.exports.dimensionsOf(plate).filter(function (d) { return d.measured; }).map(function (d) { return d.name; }).should.eql(['diagonal']);
		m.exports.addParameter(node, '__proto__', 3).should.match(/__proto__/);
		// a malformed constraint is not listed as a dimension to edit (CodeRabbit on PR #351, pass 2)
		var bad = { type : 'sketch', sketch : rect() };
		bad.sketch.constraints = bad.sketch.constraints.concat([{ id : 'x', kind : 'length', of : ['a'], value : {} }, { id : 'y', kind : 3, of : ['a'], value : 1 },
			{ id : 'z', kind : 'length', of : [1], value : 1 }, { id : 'u', kind : 'length', of : 'a', value : 1 },
			{ id : 'v', kind : 'length', value : 1 }, { id : 'n', kind : 'length', of : null, value : 1 }]);
		m.exports.dimensionsOf(bad).map(function (d) { return d.name; }).should.eql(['width', 'height']);
		// a parameter set on the card goes to the document unless the node overrides it; there it stays on the node, so
		// writing the value a drag started from restores both
		var p = { type : 'sketch', sketch : rect() };
		m.exports.setInput(p, 'w', 50);
		p.sketch.params.w.should.equal(50); should(p.in).be.undefined();
		p.in = { w : 30 };
		m.exports.setInput(p, 'w', 45); p.in.w.should.equal(45); p.sketch.params.w.should.equal(50);
		m.exports.setInput(p, 'w', 30); p.in.w.should.equal(30); p.sketch.params.w.should.equal(50);
		// a measured dimension's value only when the sketch publishes it, never another number node of the same name
		var pl = clone(plate);
		m.exports.measuredValue(pl, 'sk', 'diagonal', { sk_diagonal : 67.08 }).should.equal(67.08);
		pl.sketch.publish = pl.sketch.publish.filter(function (x) { return x != 'diagonal'; });
		should(m.exports.measuredValue(pl, 'sk', 'diagonal', { sk_diagonal : 999 })).be.null();
		m.exports.setInput(p, 'h', 'w / 2'); p.in.h.should.equal('w / 2'); p.sketch.params.h.should.equal(20);
		should(m.exports.addParameter(node, 'depth', 3)).be.null();
		node.sketch.params.depth.should.equal(3);
	});

	it('draws a solved sketch in 2D for its card (#416): the section of a pot fitted to the card, v up, its splines through their solved points, helper lines marked (drawn faint) and out of the box', async function () {
		var esbuild = require('esbuild');
		var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, entryPoints : [path.join(root, 'editor', 'sketch.ts')], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error',
			external : ['../src/index.js'] });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, function (id) { return id == '../src/index.js' ? lib : require(id); });
		var VS = await import('../scripts/vessel-sketch.mjs');
		// a bowl 30 high, 50 wide at its rim, its cavity a spline up from the axis 4 above the ground (profiles are listed bottom up)
		var sketch = VS.vesselSketch([[20, 0], [24, 15], [25, 30]], [[0, 4], [18, 12], [22, 30]], null);
		var doc = { version : 2, nodes : { sk : { type : 'sketch', sketch : sketch }, pot : { type : 'profile/revolve', in : { region : '@sk.regions' } } }, outputs : { pot : '@pot' } };
		var value = sketchValue(doc);
		value.state.should.equal('full');
		var pic = m.exports.sketchPicture(sketch, value, 240, 8);
		// the box drawn is the section (r from 0 to 25, z from 0 to 30), not the helper lines 100 long
		var k = (240 - 16) / 30;
		pic.width.should.equal(240);
		pic.height.should.equal(Math.ceil(16 + 30 * k));
		var helpers = pic.strokes.filter(function (s) { return s.auxiliary; }).map(function (s) { return s.id; }).sort();
		helpers.should.eql(['axis_line', 'ground_line']);
		var xy = function (d) { return d.match(/-?[0-9.]+/g).map(Number); };
		// every curve drawn inside the card's margins, the section touching the left (the axis), top (the rim) and bottom (the ground)
		var xs = [], ys = [];
		pic.strokes.filter(function (s) { return !s.auxiliary; }).forEach(function (s) {
			var n = xy(s.d);
			for (var i = 0; i < n.length; i += 2) { xs.push(n[i]); ys.push(n[i + 1]); }
		});
		Math.min.apply(null, xs).should.be.approximately(8, 0.05); Math.max.apply(null, xs).should.be.within(8 + 25 * k - 0.05, 232 + 0.05);
		Math.min.apply(null, ys).should.be.approximately(8, 0.05); Math.max.apply(null, ys).should.be.approximately(8 + 30 * k, 0.05);
		// each spline runs from its first solved point to its last, drawn v up (z = 0 at the bottom)
		['outer', 'cavity'].forEach(function (id) {
			var through = value.splines[id].through, n = xy(pic.strokes.filter(function (s) { return s.id == id; })[0].d);
			var a = through[0], b = through[through.length - 1];
			n[0].should.be.approximately(8 + a[0] * k, 0.05); n[1].should.be.approximately(8 + (30 - a[1]) * k, 0.05);
			n[n.length - 2].should.be.approximately(8 + b[0] * k, 0.05); n[n.length - 1].should.be.approximately(8 + (30 - b[1]) * k, 0.05);
		});
		// the helper points far out (Z at 100 high, X at 100 out) are not dotted; the origin is
		var dots = pic.dots.map(function (d) { return d.id; });
		dots.should.containEql('O'); dots.should.not.containEql('Z'); dots.should.not.containEql('X');
		// no value yet (the sketch not solved): no picture
		should(m.exports.sketchPicture(sketch, null)).be.null();
		should(m.exports.sketchPicture(sketch, { status : 'x' })).be.null();
		// a malformed document arriving with the solve of the one before it: no picture, or the usable curves only
		should(m.exports.sketchPicture({ entities : null }, value)).be.null();
		m.exports.sketchPicture(Object.assign({}, sketch, { entities : [null].concat(sketch.entities) }), value).strokes.length.should.equal(pic.strokes.length);
		// the values handed out are copies: changing one does not change the next answer for the same document
		var g = new lib.Graph(), first = g.values(doc).values.filter(function (x) { return x.port == 'sketch'; })[0].value;
		var o0 = first.points.O[0]; first.points.O[0] = 99; first.splines.outer.through[0][0] = 99;
		var again = g.values(doc).values.filter(function (x) { return x.port == 'sketch'; })[0].value;
		again.points.O[0].should.equal(o0); again.splines.outer.through[0][0].should.not.equal(99);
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
