var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var jitter = require('../dist/core/Jitter.js').jitter;
var budget = require('./support/budget.cjs');

// The shelf by rays (#650, slice 6; XV-20 to XV-23), in Node, on the software reference of the shader (RayPlans.trace,
// inside and length read from the plan's own float32 numbers). Every output's preview tree from one prepared document
// (Graph.previewTrees); each piece's exact box from its shapes' support functions (RayPlans.box) against the built part's
// export mesh; the shelf's plan, its pieces in islands and its numbers past the uniforms in a data texture, ray for ray
// against each piece's own plan; the volume of each piece by rays against Pappus's theorem, an independent truth (never the
// part's reported volume, which a revolve reads from a coarse view mesh, #612). The shader itself is drawn in Chrome by
// test/testRayDraw.cjs.

var ROOT = path.join(__dirname, '..');
var POTTERY = 'editor/samples/ceramics/italy-by-period.graph.json';
var HOLES = 'test/fixtures/batten-bracket-holes.graph.json';
var fixture = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var primitive = function (shape) { return { version : 1, features : { p : { type : 'primitive', shape : shape } }, output : 'p' }; };
// the pottery's first pieces, a shelf small enough for the gate; all 73 in the @slow specs
var FEW = 12;

// the box of a mesh's vertices
var boxOf = function (vertices) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	vertices.forEach(function (p) { for (var c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); } });
	return { min : lo, max : hi };
};

var support = require('./support/shelf.cjs'), pappus = support.pappus, shelfOf = support.shelfOf;

describe('every output\'s preview tree from one prepared document (#650, slice 6, XV-23)', function () {
	it('on the batten bracket\'s five outputs, Graph.previewTrees gives each output\'s previewTree', function () {
		var doc = fixture(HOLES), all = new lib.Graph().previewTrees(doc), g = new lib.Graph();
		Object.keys(all).should.eql(Object.keys(doc.outputs));
		Object.keys(doc.outputs).forEach(function (o) { JSON.stringify(all[o]).should.equal(JSON.stringify(g.previewTree(doc, { output : o }))); });
	});

	it('of several outputs, one that cannot be read is said for that output alone, the others given (Model.previewTrees)', function () {
		var doc = { version : 1, features : { good : { type : 'box', min : [0, 0, 0], max : [1, 2, 3] }, bad : { type : 'box', min : [0, 0, 0], max : [-1, 2, 3] } }, output : 'good' };
		var trees = new lib.Model().previewTrees(doc, ['good', 'bad']);
		should(trees[0].unsupported).equal(undefined);
		trees[0].leaves.length.should.equal(1);
		trees[1].unsupported.should.match(/max must exceed its min/);
		trees[1].feature.should.equal('bad');
		// one output alone throws, as previewTree always has
		(function () { new lib.Model().previewTrees(doc, ['bad']); }).should.throw(/max must exceed its min/);
	});

	it('of several outputs, one whose preparation fails (an expression that cannot be read) is said alone, the others given', function () {
		var doc = { version : 1, features : { good : { type : 'box', min : [0, 0, 0], max : [1, 2, 3] }, bad : { type : 'box', min : [0, 0, 0], max : ['no_such_name', 2, 3] } }, output : 'good' };
		(function () { new lib.Model().previewTree(Object.assign({}, doc, { output : 'bad' })); }).should.throw();
		var trees = new lib.Model().previewTrees(doc, ['good', 'bad']);
		should(trees[0].unsupported).equal(undefined);
		trees[0].leaves.length.should.equal(1);
		trees[1].feature.should.equal('bad');
		trees[1].unsupported.should.match(/no_such_name/);
	});

	it('when the outputs\' union cannot be prepared although each output can, each output\'s tree is its previewTree, and the union is not tried again for the same features', function () {
		// (no document of the menu or the fixtures makes the union fail alone, 2026-12-21: the failure is injected into the
		// union's preparation, the one step the fallback depends on; the trees are the kernel's own)
		var doc = { version : 1, parameters : { w : 4 }, features : { a : { type : 'box', min : [0, 0, 0], max : ['w', 2, 3] }, b : { type : 'box', min : [10, 0, 0], max : [12, 2, 3] },
			c : { type : 'difference', from : 'a', minus : ['b'] } }, output : 'a' }, outs = ['a', 'b', 'c'];
		var m = new lib.Model(), prepared = m.prepared, unions = 0, warned = [];
		m.prepared = function (given) {
			if (given.features[given.output] != null && given.features[given.output].type == 'union' && /^outputs_*$/.test(given.output)) { unions++; throw new Error('the union failed (injected)'); }
			return prepared.apply(this, arguments);
		};
		var warn = console.warn, trees, again; console.warn = function (w) { warned.push(w); };
		try { trees = m.previewTrees(doc, outs); again = m.previewTrees(doc, outs); } finally { console.warn = warn; }
		var alone = new lib.Model();
		outs.forEach(function (o, i) {
			should(trees[i].unsupported).equal(undefined);
			JSON.stringify(trees[i]).should.equal(JSON.stringify(alone.previewTree(Object.assign({}, doc, { output : o }))));
			JSON.stringify(again[i]).should.equal(JSON.stringify(trees[i]));
		});
		unions.should.equal(1, 'the union is tried once for these features');
		warned.length.should.equal(1);
		warned[0].should.match(/the union failed \(injected\)/);
	});

	it('on the pottery, every one of the 73 trees is its output\'s previewTree, and after edits of a pot\'s height the 73 trees equal a fresh Graph\'s; the time after an edit is printed @slow', function () {
		this.timeout(budget(120000));
		var doc = fixture(POTTERY), g = new lib.Graph(), all = g.previewTrees(doc), one = new lib.Graph(), names = Object.keys(doc.outputs);
		names.length.should.equal(73);
		names.forEach(function (o) { JSON.stringify(all[o]).should.equal(JSON.stringify(one.previewTree(doc, { output : o }))); });
		var sketches = Object.keys(doc.nodes).filter(function (k) { return doc.nodes[k].type == 'sketch'; }), times = [], last = null, edited = null;
		for (var i = 0; i < 50; i++) {
			edited = JSON.parse(JSON.stringify(doc));
			edited.nodes[sketches[(7 * i) % sketches.length]].sketch.params.H *= 1 + 0.002 * (1 + (i % 5));
			var t = performance.now();
			last = g.previewTrees(edited);
			times.push(performance.now() - t);
		}
		times.sort(function (a, b) { return a - b; });
		console.log('      the 73 trees after an edit: median ' + times[25].toFixed(1) + ' ms, 90th ' + times[45].toFixed(1) + ' ms (50 edits)');
		// the last edit's trees, from a Graph that never saw the document: the cache's texts give the same solves
		var fresh = new lib.Graph().previewTrees(edited);
		names.forEach(function (o) { JSON.stringify(last[o]).should.equal(JSON.stringify(fresh[o])); });
	});
});

describe('a piece\'s box from its shapes\' support functions is the built part\'s (#650, slice 6, XV-21)', function () {
	// The built part read through its export mesh at a chord of 0.002 mm (0.01 mm on the pots, a third of the time a pot;
	// at 0.002 the 73 pots took 33 minutes, their worst gap 3.9e-3 mm, seen 2026-12-22): its vertices lie on the built part's faces, so the
	// mesh's box lies inside the exact box, by at most the mesh's sag where an extreme falls between vertices. The exact box
	// must hold the mesh's to the mesh's own stated deviation from the faces (`export.deviation`: a revolve's built surface
	// stands off the turned formula by up to 3e-4 mm on the pottery, seen 2026-12-22) and stand within TOL of it.
	var TOL = 0.05, CHORDAL = 0.002, POT_CHORDAL = 0.01;
	var check = function (doc, output, chordal, graph) {
		var g = graph || new lib.Graph(), opts = output == null ? {} : { output : output };
		var tree = g.previewTree(doc, opts);
		should(tree.unsupported).equal(undefined);
		var b = lib.RayPlans.box(tree), r = g.evaluate(doc, Object.assign({ mesh : { chordal : chordal || CHORDAL } }, opts)), m = boxOf(r.export.mesh.vertices);
		var worst = 0, MESH_IN = Math.max(1e-9, r.export.deviation || 0);
		for (var c = 0; c < 3; c++) {
			b.min[c].should.be.belowOrEqual(m.min[c] + MESH_IN, 'min ' + c);
			b.max[c].should.be.aboveOrEqual(m.max[c] - MESH_IN, 'max ' + c);
			worst = Math.max(worst, m.min[c] - b.min[c], b.max[c] - m.max[c]);
		}
		worst.should.be.below(TOL);
		return worst;
	};
	// every kind: boxes, cylinders and cones (the bracket), prisms with rounded corners (the batten bracket), extrusions,
	// polyhedra, revolutions and tubes (the catalogue, the samples), a rotated and scaled leaf (the TV support, the vine)
	var PARTS = [
		{ name : 'the wall bracket (boxes, bores)', doc : fixture('test/fixtures/samples/wall-bracket.graph.json') },
		{ name : 'the batten bracket at t5 (a rounded prism, cones)', doc : fixture(HOLES), output : 't5' },
		{ name : 'the sketched plate (an extrusion)', doc : fixture('editor/samples/sketched-plate.graph.json') },
		{ name : 'the catalogue\'s torus (a revolution)', doc : primitive('torus') },
		{ name : 'the catalogue\'s egg (a rational meridian)', doc : primitive('egg') },
		{ name : 'the catalogue\'s icosahedron (a polyhedron)', doc : primitive('icosahedron') },
		{ name : 'the catalogue\'s heart prism (arcs)', doc : primitive('heart prism') },
		{ name : 'the helix tube (a tube)', doc : fixture('editor/samples/helix-frames.graph.json'), output : 'tube' },
		{ name : 'a rotated and scaled torus', doc : { version : 1, features : { p : { type : 'primitive', shape : 'torus' }, t : { type : 'transform', of : 'p', rotate : { axis : [1, 2, 0.5], degrees : 37 }, scale : [1.5, 1, 0.7] } }, output : 't' } },
		{ name : 'a rotated cylinder', doc : { version : 1, features : { c : { type : 'cylinder', from : [1, 2, 3], to : [20, -5, 12], radius : 4 }, t : { type : 'transform', of : 'c', rotate : { axis : [0.3, -1, 2], degrees : 33 } } }, output : 't' } },
	];
	PARTS.forEach(function (part) {
		it('on ' + part.name + ', the box holds the export mesh and stands within 0.05 mm of it @slow', function () {
			this.timeout(budget(60000));
			console.log('      ' + part.name + ': ' + check(part.doc, part.output).toExponential(2) + ' mm');
		});
	});
	// (one test per pot, all 73, so that each has a time budget to itself: together they take over 10 minutes on four slow
	// cores. A new Graph every POTS_A_GRAPH pots: one Graph for all kept what it built for each, about 50 MB a pot, and the
	// worker reached 6 GB and was killed for lack of memory, #705)
	var potDoc = fixture(POTTERY), POTS_A_GRAPH = 8, potGraph = null, potsBuilt = 0;
	Object.keys(potDoc.outputs).forEach(function (o) {
		it('on the pottery\'s ' + o + ', the box holds the export mesh and stands within 0.05 mm of it @slow', function () {
			this.timeout(budget(120000));
			if (potsBuilt++ % POTS_A_GRAPH == 0) potGraph = new lib.Graph();
			console.log('      ' + o + ': ' + check(potDoc, o, POT_CHORDAL, potGraph).toExponential(2) + ' mm');
		});
	});
	after(function () { potGraph = null; });
	// The pots' boxes against the turned meridian itself, densely sampled (no mesh, no chord): a pot at the identity turns
	// its meridian (x the radius, y the height) about z, so its box is [-R, R] x [-R, R] x [y0, y1], R the meridian's
	// largest |x|. Each box must hold every sample and reach the samples' extremes within MERIDIAN_TOL, 1e-4 mm (4,000
	// samples a piece: a sampled maximum falls short of the true one by a few 1e-6 mm on these curves).
	var MERIDIAN_TOL = 1e-4, MERIDIAN_SAMPLES = 4000, potTrees = null;
	// (the 73 trees read once, cold: about 3.4 s)
	before(function () { this.timeout(budget(60000)); potTrees = new lib.Graph().previewTrees(fixture(POTTERY)); });
	it('on all 73 pots, each box holds the densely sampled turned meridian and reaches its extremes within 1e-4 mm', function () {
		this.timeout(budget(30000));
		var trees = potTrees, worst = 0;
		Object.keys(trees).forEach(function (o) {
			var t = trees[o], leaf = t.leaves[0];
			t.leaves.length.should.equal(1); leaf.shape.kind.should.equal('revolution');
			var R = 0, y0 = Infinity, y1 = -Infinity;
			leaf.shape.pieces.forEach(function (q) {
				var c = q.curve, k = c.knots, a = k[c.degree], e = k[k.length - 1 - c.degree];
				for (var i = 0; i <= MERIDIAN_SAMPLES; i++) {
					var p = lib.Eval.rationalCurvePoint(c, a + (e - a) * i / MERIDIAN_SAMPLES);
					R = Math.max(R, Math.abs(p[0])); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]);
				}
			});
			var b = lib.RayPlans.box(t), want = { min : [-R, -R, y0], max : [R, R, y1] };
			for (var c = 0; c < 3; c++) {
				b.min[c].should.be.belowOrEqual(want.min[c] + 1e-9, o + ' min ' + c);
				b.max[c].should.be.aboveOrEqual(want.max[c] - 1e-9, o + ' max ' + c);
				worst = Math.max(worst, want.min[c] - b.min[c], b.max[c] - want.max[c]);
			}
		});
		console.log('      worst gap to the sampled meridian: ' + worst.toExponential(2) + ' mm');
		worst.should.be.below(MERIDIAN_TOL);
	});
});

describe('the shelf\'s plan: islands and a data texture, ray for ray each piece\'s own plan (#650, slice 6, XV-20)', function () {
	var doc = fixture(POTTERY), trees = null;
	before(function () { this.timeout(budget(60000)); trees = new lib.Graph().previewTrees(doc); });

	it('a part\'s plan is the same with and without the shelf\'s code: no islands, no texture, the same key and program', function () {
		var t = trees.EBA_jug, a = lib.RayPlans.plan(t, { maxVectors : 100000 }), b = lib.RayPlans.plan(t, { maxVectors : 100000, dataTexture : true });
		should(a.islands).equal(undefined);
		should(a.texture).equal(undefined);
		b.key.should.equal(a.key);
		b.glsl.should.equal(a.glsl);
	});

	it('each pot is an island of its own, its box its exact box grown by the pad; a plan past the uniforms reads a texture', function () {
		var names = Object.keys(doc.outputs).slice(0, FEW), s = shelfOf(trees, names, doc.view.shelf, { maxVectors : 200, dataTexture : true });
		s.plan.islands.length.should.equal(FEW);
		s.plan.texture.should.equal(true);
		s.plan.glsl.should.match(/uniform highp sampler2D uPreviewData;/);
		s.plan.glsl.should.not.match(/uPreviewValues\[/);
		s.plan.glsl.should.not.match(/uPreviewRows\[/);
		s.plan.islands.forEach(function (g, i) {
			g.leaves.should.eql([i]);
			var b = s.boxes[names[i]], m = s.layout.move[names[i]];
			for (var c = 0; c < 3; c++) {
				(b.min[c] + m[c] - g.box.min[c]).should.be.within(0, 0.01);
				(g.box.max[c] - b.max[c] - m[c]).should.be.within(0, 0.01);
			}
		});
		// without the texture, past the uniforms: refused, as before
		lib.RayPlans.plan(s.tree, { islands : true, maxVectors : 200 }).unsupported.should.match(/uniform vectors/);
	});

	// how many float32 units of the shelf's largest coordinate a t may differ by (see compare)
	var SHELF_ULPS = 4;
	var compare = function (names, N, seed) {
		var s = shelfOf(trees, names, doc.view.shelf, { maxVectors : 200, dataTexture : true });
		var own = names.map(function (n) { return lib.RayPlans.plan(trees[n], { maxVectors : 100000 }); });
		var bb = s.plan.bounds, worst = 0, hits = 0;
		for (var k = 0; k < N; k++) {
			// a ray from in front of the shelf (-y), up and down and across, through a point of the shelf's box
			var to = [0, 1, 2].map(function (i) { return bb.min[i] + (bb.max[i] - bb.min[i]) * jitter(seed, k, i); });
			var from = [to[0] + 400 * (jitter(seed, k, 3) - 0.5), bb.min[1] - 300, to[2] + 400 * (jitter(seed, k, 4) - 0.5)];
			var d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]], l = Math.hypot(d[0], d[1], d[2]);
			d = d.map(function (x) { return x / l; });
			var h = lib.RayPlans.trace(s.plan, from, d), best = null;
			names.forEach(function (n, i) {
				var m = s.layout.move[n], o = [from[0] - m[0], from[1] - m[1], from[2] - m[2]], x = lib.RayPlans.trace(own[i], o, d);
				if (x != null && (best == null || x.t < best.t)) best = { t : x.t, leaf : x.leaf, face : x.face, piece : i };
			});
			if (best == null) { should(h).equal(null); continue; }
			should(h).not.equal(null);
			hits++;
			s.piece[h.leaf].should.equal(best.piece);
			h.face.should.equal(best.face);
			worst = Math.max(worst, Math.abs(h.t - best.t));
		}
		// The leaf's rows carry its move in float32, so a t differs by the rounding of the shelf's coordinates, which grows
		// with the shelf's size: held to SHELF_ULPS float32 units (2^-23 of the largest coordinate, `far`) of the shelf, and
		// never past 0.005 mm, a tenth of XV-06's 0.05. (On the 12 pots, reaching 1.8 m, 1.4e-4 mm of 8.4e-4 allowed; on the
		// 73, reaching 3.5 m from the origin, 1.04e-3 mm of 1.65e-3 allowed.)
		var far = Math.max.apply(null, bb.min.concat(bb.max).map(Math.abs)), bound = Math.min(0.005, SHELF_ULPS * far * Math.pow(2, -23));
		console.log('      the shelf reaches ' + far.toFixed(0) + ' mm from the origin: t held to ' + bound.toExponential(2) + ' mm');
		worst.should.be.below(bound);
		hits.should.be.above(N / 10);
		// membership: a point is in the shelf iff it is in the piece whose box holds it
		for (var q = 0; q < 2 * N; q++) {
			var p = [0, 1, 2].map(function (i) { return bb.min[i] + (bb.max[i] - bb.min[i]) * jitter(seed + 1, q, i); });
			var want = names.some(function (n, i) { var m = s.layout.move[n]; return lib.RayPlans.inside(own[i], [p[0] - m[0], p[1] - m[1], p[2] - m[2]]); });
			lib.RayPlans.inside(s.plan, p).should.equal(want);
		}
		return { worst : worst, hits : hits };
	};
	it('on a shelf of ' + FEW + ' pots, 2,000 rays find each piece\'s own first point, leaf and face, and 4,000 points the same membership', function () {
		this.timeout(budget(120000));
		var r = compare(Object.keys(doc.outputs).slice(0, FEW), 2000, 1700);
		console.log('      ' + r.hits + ' hits, largest gap in t ' + r.worst.toExponential(2) + ' mm');
	});
	it('on the whole shelf, 73 pots, 1,000 rays and 2,000 points the same', function () {
		// (about 1.5 s: the 73 pots' plans and 1,000 rays)
		this.timeout(budget(10000));
		var r = compare(Object.keys(doc.outputs), 1000, 1800);
		console.log('      ' + r.hits + ' hits, largest gap in t ' + r.worst.toExponential(2) + ' mm');
	});
});

describe('the volume of each piece on the shelf by rays is its exact volume (#650, slice 6, XV-22)', function () {
	// Rays up the z axis over each piece's island box, from under it, their length counted in that island alone (the
	// shader's gLengthIsland): the other pieces of its column are never counted. The truth is Pappus's theorem on the pot's
	// meridian (`pappus`).
	// One Graph for the trees and the jug's mesh: the pottery's sketches, solved for the trees, are not solved again in the
	// jug's test, which ran past its 60 s beside two other workers (#705).
	var LIMIT = 0.002, N = 200, doc = fixture(POTTERY), graph = null, trees = null;
	before(function () { this.timeout(budget(60000)); graph = new lib.Graph(); trees = graph.previewTrees(doc); });
	after(function () { graph = trees = null; });
	var measure = function (names, seed) {
		var s = shelfOf(trees, names, doc.view.shelf, { maxVectors : 200, dataTexture : true }), worst = 0;
		names.forEach(function (n, pi) {
			var g = s.plan.islands[pi], b = g.box, w = b.max[0] - b.min[0], h = b.max[1] - b.min[1], sum = 0;
			s.piece[g.leaves[0]].should.equal(pi, 'the island of this pot');
			for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) {
				var o = [b.min[0] + w * (i + jitter(seed + pi, i * N + j, 1)) / N, b.min[1] + h * (j + jitter(seed + pi, i * N + j, 2)) / N, b.min[2] - 1];
				sum += lib.RayPlans.length(s.plan, o, [0, 0, 1], pi);
			}
			var volume = sum * (w / N) * (h / N), leaf = trees[n].leaves[0];
			trees[n].leaves.length.should.equal(1);
			leaf.shape.kind.should.equal('revolution');
			var exact = pappus(leaf.shape), off = volume / exact - 1;
			worst = Math.max(worst, Math.abs(off));
			Math.abs(off).should.be.below(LIMIT, n);
		});
		return worst;
	};
	it('on a shelf of ' + FEW + ' pots, each within 0.2 % of Pappus @slow', function () {
		this.timeout(budget(300000));
		console.log('      worst of ' + FEW + ': ' + (100 * measure(Object.keys(doc.outputs).slice(0, FEW), 2100)).toFixed(4) + ' %');
	});
	it('Pappus agrees with the export mesh at 0.002 mm on the jug, within the mesh\'s shortfall (a check of the truth) @slow', function () {
		this.timeout(budget(60000));
		var ex = graph.evaluate(doc, { output : 'EBA_jug', mesh : { chordal : 0.002 } }).export, v = 0;
		ex.mesh.triangles.forEach(function (t) { var a = ex.mesh.vertices[t[0]], b = ex.mesh.vertices[t[1]], c = ex.mesh.vertices[t[2]]; v += lib.Vec.dot(a, lib.Vec.cross(b, c)) / 6; });
		var p = pappus(trees.EBA_jug.leaves[0].shape);
		console.log('      the jug: Pappus ' + p.toFixed(2) + ' mm3, export mesh ' + v.toFixed(2) + ' mm3');
		// the mesh's vertices lie on the surface and its chords inside it: a little short, never over
		(v / p - 1).should.be.within(-0.001, 1e-9);
	});
});
