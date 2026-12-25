var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var jitter = require('../dist/core/Jitter.js').jitter;
var budget = require('./support/budget.cjs');

// The exact view by rays (#650, slice 2; XV-05, XV-06, and the volume of XV-14): a part's preview tree (Model.previewTree)
// turned into a ray caster's plan (RayPlans.plan), and the software reference of what its shader computes, read from the
// plan's own float32 numbers (RayPlans.trace, inside and length, Canonical.hits). Here, in Node: each crossing a shape's
// formula gives lies on that shape's boundary; the first point the ray caster keeps along a ray lies on the built part's
// boundary and is named as the built part names the face there; the volume by rays is the exact one; a slider that changes
// sizes alone keeps the program. The shader itself is drawn and compared in Chrome by test/testRayDraw.cjs.
// The membership of each shape's formula against the exact solid (XV-05, 10,000 points per shape) is
// test/testPreviewTree.cjs's, on the same `Canonical.insidePacked` the ray caster's `rayMember` reads.

var ROOT = path.join(__dirname, '..');
var V = lib.Vec;
var fixture = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var BRACKET = 'test/fixtures/samples/wall-bracket.graph.json';
var HOLES = 'test/fixtures/batten-bracket-holes.graph.json';
var SETTINGS = ['t2', 't5', 't8', 'rw2', 'L60'];
// every part the slice covers: the wall bracket (boxes, two bores, a notch: unions and differences) and the batten
// bracket at five settings (a prism with rounded corners, a window, countersunk screw holes: cylinders and cones)
var PARTS = [ { name : 'the wall bracket', file : BRACKET, output : undefined } ].concat(SETTINGS.map(function (o) { return { name : 'the batten bracket at ' + o, file : HOLES, output : o }; }));

var bvhOf = function (vertices, triangles) {
	var m = new lib.TriMesh();
	vertices.forEach(function (p) { m.addVertex(p); });
	triangles.forEach(function (t) { m.addTriangle(t[0], t[1], t[2]); });
	return new lib.MeshBVH(m);
};
// rays aimed at a box: from a point on the sphere round it (radius its diagonal) to a point drawn inside it
var rayOf = function (bb, seed, k) {
	var c = V.mul(0.5, V.add(bb.min, bb.max)), R = V.dist(bb.min, bb.max);
	var from = V.add(c, V.mul(R, V.normalized([jitter(seed, k, 1) - 0.5, jitter(seed, k, 2) - 0.5, jitter(seed, k, 3) - 0.5])));
	var to = [0, 1, 2].map(function (i) { return bb.min[i] + (bb.max[i] - bb.min[i]) * jitter(seed, k, 4 + i); });
	return { from : from, d : V.normalized(V.sub(to, from)) };
};
// the name of a face without its piece ("base.+z#2" is "base.+z"): the ray caster names a leaf's face, not the pieces the
// exact part splits it into (RayPlan.faces)
var whole = function (name) { return name.replace(/#[0-9]+$/, ''); };

describe('each crossing a shape\'s formula gives lies on that shape\'s boundary (#650)', function () {
	this.timeout(budget(60000));

	// How far either side of a crossing its membership is read, as a share of the shape's size: far above float64's
	// rounding of the crossing (1e-16 of the size) and far below any feature of the shapes (their smallest corner radius
	// is 0.5 mm in 20). A crossing that grazes a face (its ray within 1e-9 of the face's plane) may read the same on both sides.
	var SIDE = 1e-7;
	var SHAPES = [
		{ name : 'a box', shape : { kind : 'box', min : [-3, 1, 2], max : [9, 6.5, 4] } },
		{ name : 'a cylinder along a slanted axis', shape : { kind : 'cylinder', from : [1, 2, 3], to : [7, -4, 9], radius : 2.25 } },
		{ name : 'a cone with a flat top (a countersink)', shape : { kind : 'cone', radius : 1.125, top : 4.2, height : 3.075 } },
		{ name : 'a pointed cone', shape : { kind : 'cone', radius : 6, top : 0, height : 9 } },
		{ name : 'a prism with every corner rounded, convex and reflex (an L drawn clockwise)', shape : { kind : 'prism', outline : [[0, 0, 1], [0, 20, 2], [8, 20, 3], [8, 8, 1.5], [20, 8, 2], [20, 0, 0.5]], height : 5 } },
	];
	SHAPES.forEach(function (c, si) {
		it('on 2,000 rays through ' + c.name + ', the membership differs either side of every crossing, and the crossings come in and out in turn', function () {
			var k = lib.Canonical.pack(c.shape), inv = lib.Canonical.inverse(k.frame);
			var inside = function (p) { return lib.Canonical.insidePacked(k.kind, k.values, 0, p); };
			// the shape's box in its formula's frame, from its own display mesh
			var plan = lib.PreviewPlans.plan({ leaves : [ { name : 'a', shape : c.shape, matrix : lib.Canonical.IDENTITY } ], form : 0 }, { tolerance : 0.01 });
			var v = lib.PreviewPlans.vertices(plan.leaves[0]), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
			for (var i = 0; i < v.length; i++) { var p = i % 3; lo[p] = Math.min(lo[p], v[i]); hi[p] = Math.max(hi[p], v[i]); }
			var size = V.dist(lo, hi), eps = SIDE * size, crossings = 0, flips = 0, turns = 0, rays = 0, most = 0;
			for (var r = 0; r < 2000; r++) {
				var ray = rayOf({ min : lo, max : hi }, 10 + si, r);
				// the ray in the formula's frame (the cylinder's has z along its axis)
				var o = lib.Canonical.apply(inv, ray.from), d = V.sub(lib.Canonical.apply(inv, V.add(ray.from, ray.d)), o), out = [];
				lib.Canonical.hits(k.kind, k.values, 0, o, d, out);
				out.sort(function (a, b) { return a.t - b.t; });
				if (out.length > 0) rays++;
				most = Math.max(most, out.length);
				out.length.should.be.belowOrEqual(lib.Canonical.maxHits(k.kind, k.values, 0));
				var was = false;
				out.forEach(function (h) {
					crossings++;
					var at = function (t) { return [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]; };
					var before = inside(at(h.t - eps)), after = inside(at(h.t + eps));
					if (before != after) flips++;
					// in, out, in, out along the ray: each crossing enters when the one before left
					if (after != was) turns++;
					was = after;
					h.face.should.be.aboveOrEqual(0);
				});
				was.should.be.false('the ray ends outside the shape');
			}
			console.log('      ' + c.name + ': ' + rays + ' of 2000 rays meet it, ' + crossings + ' crossings (at most ' + most + ' on a ray), ' + flips + ' with the membership different either side, ' + turns + ' in turn');
			rays.should.be.above(400);
			// at most 1 crossing in 1,000 grazes a face so closely that both sides read alike
			flips.should.be.aboveOrEqual(crossings * 0.999);
			turns.should.be.aboveOrEqual(crossings * 0.999);
		});
	});
});

describe('the first point the ray caster keeps is the built part\'s boundary (#650)', function () {
	this.timeout(budget(600000));

	// How far apart the two first crossings may be along a ray, in mm (#650's 0.05). The ray caster's side is the formulas'
	// surfaces; the built part is read through its own mesh, within 0.01 mm of its faces (96 sides round a bore of radius
	// 2.25: a sagitta of 0.0012). Two surfaces 0.01 apart are crossed 0.01 / cos(a) apart by a ray at the angle a from their
	// normal: 0.05 allows rays up to 78 degrees off the normal, and the rays that graze more are counted and bounded apart.
	var TOL = 0.05;

	PARTS.forEach(function (part, pi) {
		it('on ' + part.name + ', the first point kept along each of 2,000 rays is the built part\'s first crossing, within ' + TOL + ' mm, on the face the built part names there @slow', function () {
			var g = new lib.Graph(), doc = fixture(part.file), opts = part.output == null ? {} : { output : part.output };
			var tree = g.previewTree(doc, opts), plan = lib.RayPlans.plan(tree);
			should(plan.unsupported).equal(undefined);
			var r = g.evaluate(doc, opts);
			r.verdict.kind.should.not.equal('visual');
			var res = r.result, verts = res.mesh.vertices;
			// the built part's faces, each its own tree of triangles, to name the face a ray meets first
			var byFace = res.faces.map(function () { return []; });
			res.mesh.triangles.forEach(function (t, k) { byFace[res.faceOf[k]].push(t); });
			var faces = byFace.map(function (ts) { return ts.length == 0 ? null : bvhOf(verts, ts); });
			var bb = res.mesh.boundingBox();
			var both = 0, agree = 0, missed = 0, far = [], worst = 0, sameFace = 0, other = [];
			for (var k = 0; k < 2000; k++) {
				var ray = rayOf(bb, 100 + pi, k);
				var te = Infinity, fe = -1;
				faces.forEach(function (b, f) { if (b == null) return; var t = b.raycast(ray.from, ray.d); if (t < te) { te = t; fe = f; } });
				var h = lib.RayPlans.trace(plan, ray.from, ray.d), tp = h == null ? Infinity : h.t;
				if (te == Infinity && tp == Infinity) { missed++; continue; }
				both++;
				var gap = Math.abs(te - tp);
				if (!(gap <= TOL)) { far.push(gap); continue; }
				agree++;
				worst = Math.max(worst, gap);
				var named = plan.faces[h.leaf][h.face], exact = whole(r.faceNames[fe]);
				if (named == exact) sameFace++; else other.push(named + ' / ' + exact);
				// the normal the ray caster gives looks at the ray (the face is seen from outside)
				V.dot(h.normal, ray.d).should.be.below(0);
			}
			console.log('      ' + part.name + ': ' + missed + ' of 2000 rays miss both; ' + agree + ' of ' + both + ' first crossings within ' + TOL + ' mm (largest ' + worst.toFixed(5) + '), '
				+ sameFace + ' of them on the face the built part names there, ' + far.length + ' further apart' + (other.length > 0 ? ' (other names: ' + other.slice(0, 4).join(', ') + ')' : ''));
			both.should.be.above(400);
			// a ray that grazes a face or passes within a chord of an edge may meet one surface and miss the other: at most 1 in 200
			far.length.should.be.belowOrEqual(both / 200);
			// where two faces meet at an edge, the crossing within a chord of it may name either: at most 1 in 100
			sameFace.should.be.aboveOrEqual(agree * 0.99);
		});
	});
});

describe('the volume by rays is the exact volume (#650)', function () {
	this.timeout(budget(300000));

	// #650's bound: within 0.2 % of the exact volume
	var LIMIT = 0.002;
	// The rays: one upward per cell of an N x N grid over the part's box, at a place in its cell drawn from the cell's index
	// (a grid of centres lines up with a part's straight edges and errs the same way all along them; drawn, the errors
	// cancel). At 300, a cell of the bracket is 0.2 by 0.13 mm.
	var N = 300;
	PARTS.forEach(function (part, pi) {
		it('on ' + part.name + ', ' + N + ' x ' + N + ' rays measure the volume within 0.2 % of the exact one @slow', function () {
			var g = new lib.Graph(), doc = fixture(part.file), opts = part.output == null ? {} : { output : part.output };
			var plan = lib.RayPlans.plan(g.previewTree(doc, opts)), res = g.evaluate(doc, opts).result, bb = res.mesh.boundingBox();
			var w = bb.max[0] - bb.min[0], h = bb.max[1] - bb.min[1], sum = 0;
			for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) {
				var x = bb.min[0] + w * (i + jitter(200 + pi, i * N + j, 1)) / N, y = bb.min[1] + h * (j + jitter(200 + pi, i * N + j, 2)) / N;
				sum += lib.RayPlans.length(plan, [x, y, bb.min[2] - 1], [0, 0, 1]);
			}
			var volume = sum * (w / N) * (h / N), exact = res.report.volume, off = volume / exact - 1;
			console.log('      ' + part.name + ': ' + volume.toFixed(2) + ' mm3 by rays, ' + exact.toFixed(2) + ' exact, ' + (100 * off).toFixed(4) + ' %');
			Math.abs(off).should.be.below(LIMIT);
		});
	});
});

describe('a ray plan keeps its program while sizes change (#650)', function () {
	it('the screw holes\' diameter dragged in 10 steps keeps the key and the shader, and changes the numbers; another outline changes the key', function () {
		var g = new lib.Graph(), doc = fixture(HOLES), at = function (hole) { return lib.RayPlans.plan(g.previewTree(doc, { output : 't4', set : { hole : hole } })); };
		var first = at(4.5);
		should(first.unsupported).equal(undefined);
		for (var k = 1; k <= 10; k++) {
			var p = at(4.5 + 0.25 * k);
			p.key.should.equal(first.key);
			p.glsl.should.equal(first.glsl);
			p.values.length.should.equal(first.values.length);
			Array.from(p.values).should.not.eql(Array.from(first.values));
		}
		// other operands are another program: the wall bracket (boxes and cylinders), and the batten bracket's profile with
		// one more corner
		lib.RayPlans.plan(g.previewTree(fixture(BRACKET))).key.should.not.equal(first.key);
		var more = fixture(HOLES), tree = g.previewTree(more, { output : 't4' }), prism = tree.leaves[0].shape;
		prism.kind.should.equal('prism');
		var bent = { leaves : tree.leaves.map(function (l, i) { return i > 0 ? l : { name : l.name, matrix : l.matrix, shape : { kind : 'prism', height : prism.height, outline : prism.outline.concat([ [ prism.outline[0][0], prism.outline[0][1] - 1, 0 ] ]) } }; }),
			form : tree.form, parameters : tree.parameters };
		lib.RayPlans.plan(bent).key.should.not.equal(first.key);
	});

	it('a tree past the uniforms gives no plan, and says why; past the crossings the shader keeps, the nearest are kept; a tree with no formula keeps its own reason', function () {
		var box = function (i) { return { name : 'b' + i, shape : { kind : 'box', min : [i, 0, 0], max : [i + 0.5, 1, 1] }, matrix : lib.Canonical.IDENTITY }; };
		var many = { leaves : [], form : { op : 'union', of : [] }, parameters : {} };
		for (var i = 0; i < 20; i++) { many.leaves.push(box(i)); many.form.of.push(i); }
		// 20 boxes: 60 vec4 of rows and 40 of values; 64 at most
		lib.RayPlans.plan(many, { maxVectors : 64 }).unsupported.should.match(/too many operands to be drawn by rays \(20 operands need 100 uniform vectors, the limit is 64\)/);
		var crowd = { leaves : [], form : { op : 'union', of : [] }, parameters : {} };
		for (i = 0; i < 65; i++) { crowd.leaves.push(box(i)); crowd.form.of.push(i); }
		// 65 boxes in a row: a ray along the row crosses them 130 times, more than the 32 the shader keeps; the plan keeps
		// the nearest, so from either end the ray still sees the first box it meets
		var row = lib.RayPlans.plan(crowd, { maxVectors : 10000 });
		should(row.unsupported).equal(undefined);
		row.hits.should.equal(32);
		var ahead = lib.RayPlans.trace(row, [-1, 0.5, 0.5], [1, 0, 0]), back = lib.RayPlans.trace(row, [70, 0.5, 0.5], [-1, 0, 0]);
		ahead.leaf.should.equal(0); ahead.t.should.be.approximately(1, 1e-12);
		back.leaf.should.equal(64); back.t.should.be.approximately(5.5, 1e-12);
		lib.RayPlans.plan({ unsupported : 'a round is not drawn by a preview: it waits for the exact part', feature : 'r' }).should.eql({ unsupported : 'a round is not drawn by a preview: it waits for the exact part', feature : 'r' });
	});
});

// CodeRabbit's cases on the first rays (#650, PR #654): each a ray the caster missed or measured wrong before its fix.
describe('the ray caster holds on grazing, near-axis, scaled, thin and inside rays (#650)', function () {
	var one = function (shape, matrix) { return lib.RayPlans.plan({ leaves : [ { name : 'a', shape : shape, matrix : matrix || lib.Canonical.IDENTITY } ], form : 0, parameters : {} }); };
	var hitsOf = function (shape, o, d) {
		var k = lib.Canonical.pack(shape), out = [];
		lib.Canonical.hits(k.kind, k.values, 0, o, d, out);
		return out.map(function (h) { return h.t; }).sort(function (a, b) { return a - b; });
	};

	it('a ray in the plane of a box\'s face crosses the box on its max face as on its min face, and a ray parallel to a face outside its slab misses', function () {
		var box = { kind : 'box', min : [-1, -1, -1], max : [1, 1, 1] };
		// along x, in the plane z = 1 and z = -1 (with d.z of either sign of zero): in at t = 4, out at t = 6
		[ [ [-5, 0, 1], [1, 0, 0] ], [ [-5, 0, -1], [1, 0, 0] ], [ [-5, 0, 1], [1, 0, -0] ], [ [-5, 0, -1], [1, 0, -0] ], [ [-5, 1, 0], [1, 0, 0] ] ].forEach(function (r) {
			hitsOf(box, r[0], r[1]).should.eql([4, 6], 'the ray from ' + r[0] + ' along ' + r[1]);
		});
		hitsOf(box, [-5, 0, 1.5], [1, 0, 0]).should.eql([]);
		hitsOf(box, [-5, 0, -1.5], [1, 0, 0]).should.eql([]);
	});

	it('a ray within 1e-9 of a cone\'s axis enters its side where the radius meets it, as a ray on the axis does', function () {
		// radius 1 at z = 0 down to 0 at z = 1; the ray x = 0.5 + 1e-9 t, z = 10 - t meets the side (radius 1 - z) at
		// t = 9.5 / (1 - 1e-9); on the ray x = 0.5, z = 10 - t, at 9.5
		var cone = { kind : 'cone', radius : 1, top : 0, height : 1 };
		var near = hitsOf(cone, [0.5, 0, 10], [1e-9, 0, -1]), axial = hitsOf(cone, [0.5, 0, 10], [0, 0, -1]);
		axial[0].should.be.approximately(9.5, 1e-12);
		near.length.should.be.above(0);
		near[0].should.be.approximately(9.5 / (1 - 1e-9), 1e-9);
		var hit = lib.RayPlans.trace(one(cone), [0.5, 0, 10], [1e-9, 0, -1]);
		should(hit).not.equal(null);
		hit.t.should.be.approximately(9.5, 1e-6);
	});

	it('a cylinder scaled up 2,000,000 times is crossed where the same cylinder drawn at its size is', function () {
		// radius and height 5e-5 scaled by 2e6: 100 mm, its axis along z; the ray along x at z = 50 enters at x = -100
		var s = 2e6, scaled = one({ kind : 'cylinder', from : [0, 0, 0], to : [0, 0, 5e-5], radius : 5e-5 }, [[s, 0, 0, 0], [0, s, 0, 0], [0, 0, s, 0]]);
		var plain = one({ kind : 'cylinder', from : [0, 0, 0], to : [0, 0, 100], radius : 100 });
		var a = lib.RayPlans.trace(plain, [-300, 0, 50], [1, 0, 0]), b = lib.RayPlans.trace(scaled, [-300, 0, 50], [1, 0, 0]);
		should(a).not.equal(null);
		a.t.should.be.approximately(200, 1e-9);
		should(b).not.equal(null);
		b.t.should.be.approximately(200, 1e-4);
		lib.RayPlans.length(scaled, [-300, 0, 50], [1, 0, 0]).should.be.approximately(200, 1e-3);
	});

	it('a plate 0.01 mm thick seen face on is hit at 1,000 mm as at 100 mm', function () {
		var plate = one({ kind : 'box', min : [-50, -50, 0], max : [50, 50, 0.01] });
		[100, 1000, 10000].forEach(function (dist) {
			var hit = lib.RayPlans.trace(plate, [3, 4, dist + 0.01], [0, 0, -1]);
			should(hit).not.equal(null, 'the plate at ' + dist + ' mm');
			hit.t.should.be.approximately(dist, 1e-9 * dist);
			hit.face.should.equal(5);
		});
	});

	it('the length of a ray in a part counts the span from its origin when the origin is inside', function () {
		var box = one({ kind : 'box', min : [-1, -1, -1], max : [1, 1, 1] });
		lib.RayPlans.length(box, [0, 0, 0], [1, 0, 0]).should.be.approximately(1, 1e-12);
		lib.RayPlans.length(box, [-5, 0, 0], [1, 0, 0]).should.be.approximately(2, 1e-12);
		lib.RayPlans.length(box, [5, 0, 0], [1, 0, 0]).should.equal(0);
	});
});

describe('a crossing a leaf finds twice is kept once (#650)', function () {
	// a disc of radius 1, one piece (a full circle, rational quadratic), extruded from z = 0 to 1; a ray within 1e-14 of
	// its tangent y = 1 crosses the circle twice, 3e-7 mm apart (the two roots of a near-double root): one crossing. The
	// plan's numbers are float32: its crossings are held to 1e-6
	var w = Math.SQRT1_2, circle = [[1, 0, 0, 1], [w, w, 0, w], [0, 1, 0, 1], [-w, w, 0, w], [-1, 0, 0, 1], [-w, -w, 0, w], [0, -1, 0, 1], [w, -w, 0, w], [1, 0, 0, 1]];
	var disc = { kind : 'extrusion', z0 : 0, z1 : 1, pieces : [ { name : 'side', curve : { degree : 2, knots : [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4], controlPoints : circle } } ] };
	var one = function (shape) { return lib.RayPlans.plan({ leaves : [ { name : 'a', shape : shape, matrix : lib.Canonical.IDENTITY } ], form : 0, parameters : {} }); };

	it('a ray grazing a disc\'s side gives one crossing where the formula finds two within the hair, and a ray through it still two', function () {
		var plan = one(disc), raw = [], k = lib.Canonical.pack(disc);
		should(plan.unsupported).equal(undefined);
		lib.Canonical.hits(k.kind, k.values, 0, [-3, 1 - 1e-14, 0.5], [1, 0, 0], raw);
		raw.length.should.equal(2);
		Math.abs(raw[0].t - raw[1].t).should.be.below(1e-6);
		var c = lib.RayPlans.crossings(plan, [-3, 1 - 1e-14, 0.5], [1, 0, 0]);
		c.length.should.equal(1);
		c[0].t.should.be.approximately(3, 1e-6);
		var through = lib.RayPlans.crossings(plan, [-3, w, 0.5], [1, 0, 0]);
		through.map(function (x) { return x.face; }).should.eql([2, 2]);
		through[0].t.should.be.approximately(3 - w, 1e-6);
		through[1].t.should.be.approximately(3 + w, 1e-6);
	});

	it('a plate thinner than the hair keeps its entry and its exit: two faces, never merged', function () {
		var thin = one({ kind : 'box', min : [-1, -1, 0], max : [1, 1, 1e-6] });
		lib.RayPlans.crossings(thin, [0, 0, 5], [0, 0, -1]).map(function (x) { return x.face; }).should.eql([5, 4]);
	});
});

// The one rule by which the ray caster groups crossings (RayPlans.trace, the shader's rayResolve; CodeRabbit's second
// pass on PR #654): crossings within a hair (RAY_HAIR_ABS + RAY_HAIR_REL t) are one when they come from different
// operands or from the same face of one operand; two different faces of one operand are never one.
describe('the ray caster groups crossings by one rule (#650)', function () {
	var tree = function (leaves, form) { return lib.RayPlans.plan({ leaves : leaves.map(function (s, i) { return { name : 'l' + i, shape : s, matrix : lib.Canonical.IDENTITY }; }), form : form, parameters : {} }); };

	it('a ray down a pointed cone\'s axis meets its apex at t = 9 with a normal of unit length facing the eye', function () {
		var hit = lib.RayPlans.trace(tree([ { kind : 'cone', radius : 1, top : 0, height : 1 } ], 0), [0, 0, 10], [0, 0, -1]);
		should(hit).not.equal(null);
		hit.t.should.be.approximately(9, 1e-12);
		Math.hypot(hit.normal[0], hit.normal[1], hit.normal[2]).should.be.approximately(1, 1e-12);
		(hit.normal[2]).should.be.above(0);
	});

	it('a plate 0.01 mm thick left between two operands is hit at 100 mm, where the hair (0.0021 mm) is thinner than it, and taken as their shared face at 1,000 mm (0.0201 mm)', function () {
		var plate = tree([ { kind : 'box', min : [-50, -50, 0], max : [50, 50, 100] }, { kind : 'box', min : [-60, -60, 0.01], max : [60, 60, 101] } ], { op : 'difference', of : [0, 1] });
		var near = lib.RayPlans.trace(plate, [3, 4, 100], [0, 0, -1]);
		should(near).not.equal(null);
		near.t.should.be.approximately(99.99, 1e-9);
		should(lib.RayPlans.trace(plate, [3, 4, 1000], [0, 0, -1])).equal(null);
	});

	it('the two roots a ray grazing a cylinder finds on its side within a hair are one crossing: no sliver is drawn; a chord of 0.28 mm is', function () {
		var cyl = tree([ { kind : 'cylinder', from : [0, 0, 0], to : [0, 0, 10], radius : 1 } ], 0);
		// a chord of 2 sqrt(1 - y^2): 2e-6 mm at y = 1 - 5e-13, 0.28 mm at y = 0.99
		should(lib.RayPlans.trace(cyl, [-5, 1 - 5e-13, 5], [1, 0, 0])).equal(null);
		lib.RayPlans.trace(cyl, [-5, 0.99, 5], [1, 0, 0]).t.should.be.approximately(5 - Math.sqrt(1 - 0.99 * 0.99), 1e-9);
	});
});

// Review of slice 4 (#650, B1): a ray that meets more crossings than the shader's list keeps (RAY_MAX_HITS, 32). Its
// crossings are gathered again beyond the last group a full list held whole (`RayPlan.windows`); past the last window, the
// length is not known (NaN, and the volume by rays gives no number) and the ray is never taken to miss the part.
describe('a ray with more crossings than its list keeps is followed past them, and never gives a wrong length or a miss (#650)', function () {
	var leafOf = function (sh, i) { return { name : 'l' + i, shape : sh, matrix : lib.Canonical.IDENTITY }; };
	// 40 plates 0.5 mm thick, 1 mm apart along z: a vertical ray crosses them 80 times
	var PLATES = 40, THICK = 0.5;
	var stack = function () {
		var leaves = [];
		for (var k = 0; k < PLATES; k++) leaves.push({ kind : 'box', min : [-20, -20, k], max : [20, 20, k + THICK] });
		return lib.RayPlans.plan({ leaves : leaves.map(leafOf), form : { op : 'union', of : leaves.map(function (_, i) { return i; }) }, parameters : {} }, { maxVectors : 10000 });
	};
	// a plate less a row of 40 holes, their tools standing 28 mm above it: a ray at a grazing angle crosses tens of tools'
	// walls (outside the part) before it reaches the plate's top between two holes
	var HOLES = 40;
	var holeRow = function () {
		var leaves = [ { kind : 'box', min : [-100, -10, 0], max : [100, 10, 2] } ];
		for (var k = 0; k < HOLES; k++) leaves.push({ kind : 'cylinder', from : [-97.5 + 5 * k, 0, -1], to : [-97.5 + 5 * k, 0, 30], radius : 1.5 });
		return lib.RayPlans.plan({ leaves : leaves.map(leafOf), form : { op : 'difference', of : [0, { op : 'union', of : leaves.slice(1).map(function (_, i) { return i + 1; }) }] }, parameters : {} }, { maxVectors : 10000 });
	};
	var unit = function (a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
	// the first point of the part on the ray by marching its membership in steps of 1e-3 mm, then halving: no list at all
	var marched = function (plan, o, d, to) {
		var at = function (t) { return [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]; };
		for (var t = 0; t < to; t += 1e-3) if (lib.RayPlans.inside(plan, at(t))) {
			var a = t - 1e-3, b = t;
			for (var i = 0; i < 40; i++) { var m = 0.5 * (a + b); if (lib.RayPlans.inside(plan, at(m))) b = m; else a = m; }
			return b;
		}
		return null;
	};

	it('a vertical ray through a stack of 40 plates (80 crossings) gives their whole thickness, and NaN when its windows run out', function () {
		var plan = stack();
		plan.hits.should.equal(32);
		plan.windows.should.be.above(2, 'windows enough for 80 crossings');
		var o = [0.3, -0.7, -1], d = [0, 0, 1];
		lib.RayPlans.crossings(plan, o, d).length.should.equal(32, 'the first window is full');
		lib.RayPlans.length(plan, o, d).should.be.approximately(PLATES * THICK, 1e-9);
		// the same plan with one window: the length is not known, never a part of it
		lib.RayPlans.length(Object.assign({}, plan, { windows : 1 }), o, d).should.be.NaN();
		// and the volume over a grid of such rays is the plates' (40 x 40 x 0.5 each)
		var n = 8, sum = 0;
		for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) sum += lib.RayPlans.length(plan, [-20 + 40 * (i + 0.5) / n, -20 + 40 * (j + 0.5) / n, -1], d);
		(sum * (40 / n) * (40 / n)).should.be.approximately(PLATES * 40 * 40 * THICK, 1e-6);
	});

	it('a ray at a grazing angle across a row of 40 holes\' tools reaches the plate where marching its membership does, and is never a miss with one window', function () {
		var plan = holeRow();
		plan.hits.should.equal(32);
		var o = [-120, 0, 12], d = unit([180, 0.2, -12]);
		var met = 0;
		lib.RayPlans.crossings(Object.assign({}, plan, { hits : 1000 }), o, d).forEach(function (x) { if (x.t < 160) met++; });
		met.should.be.above(32, 'crossings before the plate');
		var truth = marched(plan, o, d, 250);
		should.exist(truth, 'the ray meets the plate');
		var hit = lib.RayPlans.trace(plan, o, d);
		should.exist(hit, 'the ray caster sees the plate');
		hit.t.should.be.approximately(truth, 1e-6);
		hit.leaf.should.equal(0, 'the plate\'s top');
		// with one window, the ray is taken to enter the part at its last group: never a miss, and never past the truth's point
		var one = lib.RayPlans.trace(Object.assign({}, plan, { windows : 1 }), o, d);
		should.exist(one, 'an overflowed list never gives a miss');
		one.t.should.be.belowOrEqual(truth + 1e-9);
	});
});

// Review of slice 4 (#650, second look): the tube's false position near a rail's end. A straight pipe 10 mm long, radius 1;
// rays from inside it near its end leave through the wall at slopes from 1 in 50 to 3 in 1: each crossing of the wall
// before the end is found within 1e-6 mm of the closed form (the cylinder's quadratic). The march's bracket and each value
// of its false position are clamped to the bracket's length (a point past the last grown sphere reads an unbounded
// step); here the wall stays about 0.4 r inside that sphere, farther than a floor step, so the clamp is a guard.
describe('a tube\'s march reaches the wall near its rail\'s end (#650)', function () {
	it('620 rays from inside a straight pipe near its end cross its wall where the cylinder\'s quadratic says, within 1e-6 mm', function () {
		var k = lib.Canonical.pack({ kind : 'tube', rail : { degree : 1, knots : [0, 0, 1, 1], controlPoints : [[0, 0, 0, 1], [10, 0, 0, 1]] }, radius : 1 });
		var n = 0, off = [];
		for (var i = 0; i < 20; i++) for (var j = 0; j < 20; j++) {
			var x0 = 8 + 1.95 * i / 19, a = 2 * Math.PI * j / 20, o = [x0, 0.3 * Math.cos(a), 0.3 * Math.sin(a)];
			[0.02, 0.05, 0.1, 0.3, 1, 3].forEach(function (el) {
				var d = [1, el * Math.cos(a + 0.4), el * Math.sin(a + 0.4)];
				var A = d[1] * d[1] + d[2] * d[2], B = 2 * (o[1] * d[1] + o[2] * d[2]), C = o[1] * o[1] + o[2] * o[2] - 1;
				var t = (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
				// only the crossings of the wall itself, before the end cap (1e-3 mm short of it)
				if (!(o[0] + t * d[0] < 10 - 1e-3)) return;
				n++;
				var out = [];
				lib.Canonical.hits('tube', k.values, 0, o, d, out);
				var near = out.filter(function (h) { return h.face == 0; }).map(function (h) { return Math.abs(h.t - t); });
				if (!(Math.min.apply(null, near.concat([Infinity])) <= 1e-6)) off.push([o, d]);
			});
		}
		n.should.equal(620);
		off.should.eql([], 'rays whose wall crossing was missed or misplaced');
	});
});

// Slice 7b of #650: the shader skips a leaf whose box the ray's line misses, and takes a point outside a leaf's box as out
// of it (RayPlan.boxAt). That changes no picture only if no leaf ever gives a crossing, or takes a point in, outside the box
// the plan carries for it. Held here on the twin, in float64 from the plan's float32 numbers, on every kind of leaf the
// samples and the catalogue draw; the shader's own float32 is held by testRayDraw.cjs, the pictures with the levers
// against the reference plan's, byte for byte.
describe('a leaf the rays skip has nothing to give them (#650, slice 7b)', function () {
	this.timeout(budget(300000));

	var primitive = function (shape) { return { version : 1, features : { p : { type : 'primitive', shape : shape } }, output : 'p' }; };
	var TV = 'editor/samples/support-tv-vivatech.graph.json', FLYWHEEL = 'test/fixtures/507/A-pin-overhanging-window.graph.json', WINDOWS = 'test/fixtures/507/D-six-windows.graph.json';
	var CULLED = [
		{ name : 'the TV stand\'s assemblage', file : TV, output : 'assemblage' }, { name : 'the TV stand\'s façade', file : TV, output : 'facade' },
		{ name : 'the TV stand\'s support', file : TV, output : 'support' }, { name : 'the TV stand\'s clip', file : TV, output : 'attache' },
		{ name : 'the 507 flywheel', file : FLYWHEEL, output : 'flywheel' }, { name : 'the 507 wheel', file : FLYWHEEL, output : 'wheel' },
		{ name : 'six windows, union-of-6', file : WINDOWS, output : 'union-of-6' }, { name : 'six windows, one-by-one-6', file : WINDOWS, output : 'one-by-one-6' },
		{ name : 'the wall bracket', file : BRACKET }, { name : 'the batten bracket at rw2', file : HOLES, output : 'rw2' },
		{ name : 'the vine column', file : 'editor/samples/vine-column.graph.json', slow : true }, { name : 'the fern sprout', file : 'editor/samples/fern-sprout.graph.json', slow : true },
		// one leaf alone carries no box (nothing to skip): each kind is put beside a far box, so that its plan carries one
		{ name : 'the pottery\'s krater (a revolution)', file : 'editor/samples/ceramics/italy-by-period.graph.json', output : 'EIA2_krater', beside : true, slow : true },
		{ name : 'the helix tube (a pipe)', file : 'editor/samples/helix-frames.graph.json', output : 'tube', beside : true, slow : true },
		{ name : 'the sketched plate (an extrusion)', file : 'editor/samples/sketched-plate.graph.json', beside : true },
		{ name : 'the catalogue\'s snub cube (a polyhedron)', doc : primitive('snubCube'), beside : true },
		{ name : 'the catalogue\'s rounded polygon prism', doc : primitive('rounded polygon prism'), beside : true },
		{ name : 'the catalogue\'s star pyramid', doc : primitive('star pyramid'), beside : true },
		{ name : 'the catalogue\'s torus', doc : primitive('torus'), beside : true },
		{ name : 'the catalogue\'s egg', doc : primitive('egg'), beside : true },
	];
	var treeOf = function (c) {
		var t = new lib.Graph().previewTree(c.doc || fixture(c.file), c.output == null ? {} : { output : c.output });
		if (!c.beside) return t;
		var far = { name : 'far', shape : { kind : 'box', min : [5000, 5000, 5000], max : [5001, 5001, 5001] }, matrix : lib.Canonical.IDENTITY };
		return { leaves : t.leaves.concat([ far ]), form : { op : 'union', of : [ t.form, t.leaves.length ] }, parameters : t.parameters };
	};
	var RAYS = 2000;

	CULLED.forEach(function (c, ci) {
		it('on ' + c.name + ', every crossing a leaf gives and every point it takes in lie in the box its plan carries for it, along ' + RAYS + ' rays' + (c.slow ? ' @slow' : ''), function () {
			var tree = treeOf(c), plan = lib.RayPlans.plan(tree, { maxVectors : 1e6 });
			should(plan.unsupported).equal(undefined);
			plan.boxAt.should.be.a.Number();
			var n = plan.kinds.length, v = plan.values;
			var boxOf = function (j) { var b = 4 * (plan.boxAt + 2 * j); return { min : [v[b], v[b + 1], v[b + 2]], max : [v[b + 4], v[b + 5], v[b + 6]] }; };
			var boxes = []; for (var j = 0; j < n; j++) boxes.push(boxOf(j));
			var holds = function (b, p) { return [0, 1, 2].every(function (i) { return p[i] >= b.min[i] && p[i] <= b.max[i]; }); };
			// whether the ray's line meets a box (the shader's rayLeafMet, in float64)
			var met = function (b, o, d) {
				var a = -Infinity, e = Infinity;
				for (var i = 0; i < 3; i++) { if (!(Math.abs(d[i]) > 1e-20)) continue; var t0 = (b.min[i] - o[i]) / d[i], t1 = (b.max[i] - o[i]) / d[i]; a = Math.max(a, Math.min(t0, t1)); e = Math.min(e, Math.max(t0, t1)); }
				return a <= e;
			};
			// a leaf's membership at a model point, from the plan's own numbers (the shader's rayMember without its box)
			var member = function (j, p) {
				var r = function (i, k) { return plan.rows[12 * j + 4 * i + k]; };
				var q = [0, 1, 2].map(function (i) { return r(i, 0) * p[0] + r(i, 1) * p[1] + r(i, 2) * p[2] + r(i, 3); });
				return lib.Canonical.insidePacked(plan.kinds[j], v, 4 * plan.offsets[j], q);
			};
			// the part's box: the union of the leaves' boxes but the far one
			var part = boxes.slice(0, c.beside ? n - 1 : n).reduce(function (a, b) { return { min : [0, 1, 2].map(function (i) { return Math.min(a.min[i], b.min[i]); }), max : [0, 1, 2].map(function (i) { return Math.max(a.max[i], b.max[i]); }) }; });
			var crossings = 0, points = 0, inside = 0, pairs = 0, skipped = 0, outside = [];
			for (var k = 0; k < RAYS; k++) {
				var ray = rayOf(part, 700 + ci, k), o = ray.from, d = ray.d;
				var at = function (t) { return [o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2]]; };
				for (j = 0; j < n; j++) { pairs++; if (!met(boxes[j], o, d)) skipped++; }
				var xs = lib.RayPlans.crossings(plan, o, d), ts = [0];
				xs.forEach(function (x) {
					crossings++;
					if (!holds(boxes[x.leaf], at(x.t))) outside.push('crossing of leaf ' + x.leaf + ' at t ' + x.t);
					ts.push(x.t);
				});
				// every point the shader may judge: between crossings, before the first, past the last, and 16 more along the ray
				var far = ts[ts.length - 1] + 1, samples = [];
				for (var i = 1; i < ts.length; i++) samples.push(0.5 * (ts[i - 1] + ts[i]));
				samples.push(far);
				for (i = 0; i < 16; i++) samples.push(far * jitter(900 + ci, k, i));
				samples.forEach(function (t) {
					var p = at(t);
					for (j = 0; j < n; j++) {
						points++;
						if (!member(j, p)) continue;
						inside++;
						if (!holds(boxes[j], p)) outside.push('point in leaf ' + j + ' at t ' + t);
					}
				});
			}
			console.log('      ' + c.name + ': ' + n + ' leaves; ' + crossings + ' crossings and ' + inside + ' of ' + points + ' points in a leaf, all in its box; ' + skipped + ' of ' + pairs + ' leaf and ray pairs skipped (' + (100 * skipped / pairs).toFixed(0) + ' %)');
			outside.length.should.equal(0, outside.slice(0, 5).join('; '));
			crossings.should.be.above(RAYS / 2);
			inside.should.be.above(RAYS / 4);
		});
	});

	it('a plan carries each leaf\'s placed control-point box, grown by RAY_CULL_PAD_REL of its diagonal; one leaf, the reference plan and boxes past the uniforms carry none, and the last is not refused', function () {
		var box = function (i) { return { name : 'b' + i, shape : { kind : 'box', min : [i, 0, 0], max : [i + 0.5, 1, 1] }, matrix : lib.Canonical.IDENTITY }; };
		var row = { leaves : [], form : { op : 'union', of : [] }, parameters : {} };
		for (var i = 0; i < 20; i++) { row.leaves.push(box(i)); row.form.of.push(i); }
		// 20 boxes: 60 vec4 of rows, 40 of values and 40 of culling boxes
		var culled = lib.RayPlans.plan(row, { maxVectors : 140 });
		culled.boxAt.should.equal(40);
		culled.key.should.match(/ cull$/);
		// (the faster program culls; the first, drawn while it compiles, is the reference program)
		culled.fast.should.match(/if \(!rayLeafMet\( j, o, d \)\) return;/);
		culled.fast.should.match(/if \(!rayLeafHolds\( j, p \)\) return false;/);
		culled.glsl.should.not.match(/rayLeafMet|rayLeafHolds/);
		// leaf 3's box: [3, 3.5] x [0, 1] x [0, 1] (its diagonal 1.5), grown on every side, by a hair against the leaf (that
		// every point of a leaf is in its box is held by the 2000 rays above, not by retyping the pad's arithmetic here)
		var b = 4 * (40 + 2 * 3), v = culled.values, HAIR = 0.01 * 1.5;
		[v[b], v[b + 1], v[b + 2], v[b + 4], v[b + 5], v[b + 6]].forEach(function (x, k) {
			var grown = k < 3 ? [3, 0, 0][k] - x : x - [3.5, 1, 1][k - 3];
			grown.should.be.above(0, 'the box is grown');
			grown.should.be.below(HAIR, 'by a hair against the leaf');
		});
		// at the limit without them: the same plan, not culled, not refused
		var tight = lib.RayPlans.plan(row, { maxVectors : 100 });
		should(tight.unsupported).equal(undefined);
		should(tight.boxAt).equal(undefined);
		tight.glsl.should.not.match(/rayLeafMet/);
		should(tight.fast).equal(undefined, 'boxes alone, nothing culled: no faster program');
		tight.values.length.should.equal(4 * 40);
		var ref = lib.RayPlans.plan(row, { maxVectors : 140, reference : true });
		should(ref.boxAt).equal(undefined);
		ref.key.should.match(/ reference$/);
		var one = lib.RayPlans.plan({ leaves : [ box(0) ], form : 0, parameters : {} });
		should(one.boxAt).equal(undefined);
		one.glsl.should.not.match(/rayLeafMet/);
		should(one.fast).equal(undefined);
	});

	it('the plan\'s first program is the reference program; its faster one culls and calls the solver written for each degree, 3 for a region and 6 for a revolution; the reference plan has no faster one @slow', function () {
		var krater = new lib.Graph().previewTree(fixture('editor/samples/ceramics/italy-by-period.graph.json'), { output : 'EIA2_krater' });
		var plan = lib.RayPlans.plan(krater, { maxVectors : 1e6 }), ref = lib.RayPlans.plan(krater, { maxVectors : 1e6, reference : true });
		plan.glsl.should.match(/raySolve\( 3, /);
		plan.glsl.should.match(/raySolve\( 6, /);
		plan.glsl.should.not.match(/raySolve3|raySolve6/);
		plan.fast.should.match(/int raySolve3\( float p0, float p1 \)/);
		plan.fast.should.match(/int raySolve6\( float p0, float p1 \)/);
		plan.fast.should.not.match(/raySolve\( [36], /);
		// the first program is the reference program: the same text but for the length of the values' array, which holds
		// the culling boxes too
		var sized = function (g) { return g.replace(/uniform vec4 uPreviewValues\[\d+\];/, ''); };
		sized(plan.glsl).should.equal(sized(ref.glsl));
		ref.glsl.should.not.match(/raySolve3|raySolve6/);
		should(ref.fast).equal(undefined);
		// (a part of boxes and cylinders solves no polynomial: its faster program only culls)
		var bracket = lib.RayPlans.plan(new lib.Graph().previewTree(fixture(BRACKET)), { maxVectors : 1e6 });
		bracket.fast.should.match(/rayLeafMet/);
		bracket.fast.should.not.match(/raySolve[36]/);
		(function () { lib.RayRoots.glslFor(7); }).should.throw(/degree 7/);
	});
});

// Slice 7c (#650): one generic program draws every plan, reading the plan's tree (`RayPlan.code`) from a float texture
// with its rows and values (`RayPlans.genericData`). Its tables are read here as the shader reads them (texels of 4
// floats: the header, each leaf's kind, offset and island, the postfix, the islands' starts and leaves), and its postfix
// is run as the shader runs it, on a uint's bits, against `Canonical.evaluate` on random leaf bits
describe('the generic program reads each plan\'s tree from its texture (#650, slice 7c)', function () {
	var KINDS = { box : 0, cylinder : 1, cone : 2, prism : 3, extrusion : 4, polyhedron : 5, revolution : 6, tube : 7 };
	var primitive = function (shape) { return { version : 1, features : { p : { type : 'primitive', shape : shape } }, output : 'p' }; };
	var TV = 'test/fixtures/samples/rays/support-tv-vivatech.graph.json';
	var CASES = [
		{ name : 'the wall bracket', file : BRACKET }, { name : 'the batten bracket at rw2', file : HOLES, output : 'rw2' },
		{ name : 'the TV stand\'s assemblage', file : TV, output : 'assemblage' }, { name : 'the TV stand\'s façade', file : TV, output : 'facade' },
		{ name : 'the 507 flywheel', file : 'test/fixtures/507/A-pin-overhanging-window.graph.json', output : 'flywheel' },
		{ name : 'six windows, one-by-one-6', file : 'test/fixtures/507/D-six-windows.graph.json', output : 'one-by-one-6' },
		{ name : 'the sketched plate', file : 'test/fixtures/samples/sketched-plate.graph.json' }, { name : 'the catalogue\'s snub cube', doc : primitive('snubCube') },
	];
	// the shader's reading of a texture of texels (generic data), and of its header (rayGeneric)
	var texel = function (data, i) { return [ data[4 * i], data[4 * i + 1], data[4 * i + 2], data[4 * i + 3] ]; };
	var headerOf = function (data) {
		var a = texel(data, 0), b = texel(data, 1), c = texel(data, 2);
		return { leaves : a[0], hits : a[1], windows : a[2], islands : a[3], rowsAt : b[0], valuesAt : b[1], leafAt : b[2], codeAt : b[3], codeLength : c[0], startAt : c[1], listAt : c[2], islandAt : c[3] };
	};
	// the shader's rayInside on given leaf bits, island `island` traced: a postfix of bits in a uint (32 bits)
	var run = function (data, h, bits, island) {
		var s = 0;
		for (var i = 0; i < h.codeLength; i++) {
			var c = texel(data, h.codeAt + i), op = c[0];
			if (op == 0) { var j = c[1], b = texel(data, h.leafAt + j)[2] == island && bits[j]; s = ((s << 1) | (b ? 1 : 0)) >>> 0; continue; }
			var bb = s & 1, aa = (s >>> 1) & 1;
			s = (((s >>> 2) << 1) | (op == 1 ? aa | bb : op == 2 ? aa & bb : aa & (1 - bb))) >>> 0;
		}
		return (s & 1) == 1;
	};
	var check = function (plan, n, islands) {
		var g = lib.RayPlans.genericData(plan), data = g.data, h = headerOf(data);
		g.width.should.equal(lib.RayPlans.GENERIC_WIDTH);
		h.leaves.should.equal(n);
		h.hits.should.equal(Math.max(1, plan.hits));
		h.windows.should.equal(plan.windows);
		h.islands.should.equal(islands == null ? 1 : islands.length);
		h.rowsAt.should.equal(plan.code.length / 4, 'the rows follow the tree');
		h.valuesAt.should.equal(h.rowsAt + plan.rows.length / 4, 'the values follow the rows');
		for (var k = 0; k < plan.rows.length; k++) data[4 * h.rowsAt + k].should.equal(plan.rows[k]);
		for (k = 0; k < plan.values.length; k++) data[4 * h.valuesAt + k].should.equal(plan.values[k]);
		plan.kinds.forEach(function (kind, j) {
			var l = texel(data, h.leafAt + j);
			l[0].should.equal(KINDS[kind]);
			l[1].should.equal(plan.offsets[j]);
		});
		// each island's leaves, by its start in the list; a part is one island whose box holds every ray
		var groups = islands || [ { leaves : plan.kinds.map(function (_, j) { return j; }) } ];
		groups.forEach(function (gr, i) {
			var from = texel(data, h.startAt + i)[0], to = texel(data, h.startAt + i + 1)[0], list = [];
			for (var q = from; q < to; q++) list.push(texel(data, h.listAt + q)[0]);
			list.should.eql(gr.leaves);
			gr.leaves.forEach(function (j) { texel(data, h.leafAt + j)[2].should.equal(i); });
			var lo = texel(data, h.valuesAt + h.islandAt + 2 * i), hi = texel(data, h.valuesAt + h.islandAt + 2 * i + 1);
			if (islands == null) { lo.slice(0, 3).should.eql([ -1e30, -1e30, -1e30 ].map(Math.fround)); hi.slice(0, 3).should.eql([ 1e30, 1e30, 1e30 ].map(Math.fround)); }
			else { lo.slice(0, 3).should.eql(gr.box.min.map(Math.fround)); hi.slice(0, 3).should.eql(gr.box.max.map(Math.fround)); }
		});
		// the postfix on 200 random sets of bits, on each island, against the expression; another island's leaves false
		var agree = 0;
		for (var r = 0; r < 200; r++) groups.forEach(function (gr, i) {
			var bits = plan.kinds.map(function (_, j) { return jitter(7, r, j) < 0.5; }), own = bits.map(function (b, j) { return b && gr.leaves.indexOf(j) >= 0; });
			run(data, h, bits, i).should.equal(lib.Canonical.evaluate(plan.form, own), 'random bits ' + r + ', island ' + i);
			agree++;
		});
		return agree;
	};

	CASES.forEach(function (c) {
		it('on ' + c.name + ', the tables read back as the plan\'s kinds, offsets, rows and values, and the postfix gives the expression\'s answer on 200 random sets of leaf bits', function () {
			var tree = new lib.Graph().previewTree(c.doc || fixture(c.file), c.output == null ? {} : { output : c.output });
			var plan = lib.RayPlans.plan(tree, { maxVectors : 1e6 });
			should(plan.unsupported).equal(undefined);
			plan.code.should.be.instanceOf(Float32Array);
			check(plan, tree.leaves.length, null).should.equal(200);
		});
	});

	it('a shelf\'s islands are read back with their leaves and boxes, and each island judged by its own leaves alone', function () {
		var box = function (x) { return { name : 'b' + x, shape : { kind : 'box', min : [ x, 0, 0 ], max : [ x + 10, 10, 10 ] }, matrix : lib.Canonical.IDENTITY }; };
		var cyl = function (x) { return { name : 'c' + x, shape : { kind : 'cylinder', from : [ x + 5, 5, -1 ], to : [ x + 5, 5, 11 ], radius : 2 }, matrix : lib.Canonical.IDENTITY }; };
		var tree = { leaves : [ box(0), cyl(0), box(100), cyl(100), box(200) ], form : { op : 'union', of : [ { op : 'difference', of : [ 0, 1 ] }, { op : 'difference', of : [ 2, 3 ] }, 4 ] }, parameters : {} };
		var plan = lib.RayPlans.plan(tree, { maxVectors : 1e6, islands : true, dataTexture : true });
		should(plan.unsupported).equal(undefined);
		plan.islands.length.should.equal(3);
		check(plan, 5, plan.islands).should.equal(600);
	});

	it('a form whose postfix keeps 31 bits at once has a code; one that keeps 32 has none, and the plan still has its own program', function () {
		var nest = function (depth) {
			var leaves = [], form = 0;
			for (var k = 0; k <= depth; k++) leaves.push({ name : 'b' + k, shape : { kind : 'box', min : [ 0, 0, k ], max : [ 10, 10, k + 1 ] }, matrix : lib.Canonical.IDENTITY });
			// each level a union whose second operand holds the rest: a right-leaning tree, the postfix's worst case
			var f = depth;
			for (k = depth - 1; k >= 0; k--) f = { op : k % 2 ? 'union' : 'difference', of : [ k, f ] };
			form = f;
			return { leaves : leaves, form : form, parameters : {} };
		};
		var ok = lib.RayPlans.plan(nest(30), { maxVectors : 1e6 }), deep = lib.RayPlans.plan(nest(31), { maxVectors : 1e6 });
		lib.RayPlans.postfix(nest(30).form).depth.should.equal(31);
		lib.RayPlans.postfix(nest(31).form).depth.should.equal(32);
		ok.code.should.be.instanceOf(Float32Array);
		check(ok, 31, null).should.equal(200);
		should(deep.code).equal(undefined);
		should(lib.RayPlans.genericData(deep)).equal(null);
		deep.glsl.should.be.a.String();
	});

	it('the generic program declares what a view reads (rayTrace, RAY_UNBOUNDED, rayLength under RAY_VOLUME) and reads its numbers from the texture alone', function () {
		var g = lib.RayPlans.GENERIC;
		g.should.match(/uniform highp sampler2D uPreviewData;/);
		g.should.match(/void rayTrace\( vec3 o, vec3 d \)/);
		g.should.match(/const float RAY_UNBOUNDED = /);
		g.should.match(/#ifdef RAY_VOLUME\nfloat rayLength\( vec3 o, vec3 d \)/);
		g.should.match(/#define RAY_ISLANDS/);
		g.should.not.match(/uPreviewRows|uPreviewValues/);
		// every kind's membership and crossings, the generic solver only
		[ 'previewBox', 'previewCylinder', 'previewCone', 'previewPrism', 'rayExtrusion', 'rayPolyhedron', 'rayRevolution', 'rayTube',
		  'rayHitBox', 'rayHitRound', 'rayHitPrism', 'rayHitExtrusion', 'rayHitPolyhedron', 'rayHitRevolution', 'rayHitTube' ].forEach(function (f) { g.should.containEql(f + '('); });
		g.should.not.match(/raySolve[36]\(|rayLeafMet/);
		lib.RayPlans.GENERIC.should.equal(g, 'the same text every time: one program');
	});
});
