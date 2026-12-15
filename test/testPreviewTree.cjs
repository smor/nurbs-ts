var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var jitter = require('../dist/core/Jitter.js').jitter;
var budget = require('./support/budget.cjs');
var hash = require('./support/meshHash.cjs');

// The GPU preview's data (#497): Model.previewTree gives a part's operands and its Boolean expression as a structure,
// Canonical decides membership of each operand by formula, and PreviewPlans writes what a drawing needs. Here, in Node:
// the formulas against the exact operands, the kept fragments against the exact part (the software reference of the
// shader's rule, cast along rays), and that asking for a preview leaves the exact result as it was. The drawing itself
// is tested in Chrome by test/testPreviewDraw.cjs.

var ROOT = path.join(__dirname, '..');
var V = lib.Vec;
var num = function (v) { return v; }, point = function (p) { return p; };

// ---- the exact reference of test (a): a point against a solid's own NURBS faces ----
// For each face, the closest point q of the face's surface (Analyze.rationalSurfaceClosestParam, Newton on the exact
// surface, kept inside its domain) and the face's outward normal n there. The nearest face decides: the point is inside
// when (p - q) . n < 0. Where several faces are as near (the closest point is on an edge they share), the one with the
// largest |(p - q) . n| decides: at a convex edge p - q is a positive combination of the two normals and at a reflex edge
// a negative one, and the larger of the two products then has the combination's sign. Returns the sign and the distance.
var normalAt = function (f, uv) {
	var d = lib.Eval.rationalSurfaceDerivatives(f.surface, uv[0], uv[1], 1);
	var n = V.cross(d[1][0], d[0][1]);
	return f.reversed ? V.mul(-1, n) : n;
};
// (p - q) . n at a face's point: at a pole of the patch (a cap's centre, a cone's apex), where the patch has a normal
// for every value of the parameter that does not move the point, the product of largest size over 64 of them, a little
// way off the pole (the rule of the edges, for a vertex of the solid)
var signed = function (f, uv, r) {
	var d = lib.Eval.rationalSurfaceDerivatives(f.surface, uv[0], uv[1], 1), n = normalAt(f, uv), l = V.norm(n);
	if (l > 1e-9) return V.dot(r, n) / l;
	var ku = f.surface.knotsU, kv = f.surface.knotsV, U = [ku[0], ku[ku.length - 1]], W = [kv[0], kv[kv.length - 1]];
	var alongU = V.norm(d[1][0]) < V.norm(d[0][1]), best = 0;
	for (var k = 0; k < 64; k++) {
		var at = alongU ? [U[0] + (U[1] - U[0]) * k / 64, uv[1] + ((W[0] + W[1]) / 2 - uv[1]) * 1e-3] : [uv[0] + ((U[0] + U[1]) / 2 - uv[0]) * 1e-3, W[0] + (W[1] - W[0]) * k / 64];
		var m = normalAt(f, at), x = V.dot(r, m) / V.norm(m);
		if (Math.abs(x) > Math.abs(best)) best = x;
	}
	return best;
};
// The closest point of a face to p: the kernel's Newton search, and a Gauss-Newton search of the test's own started at the
// nearest of a grid of the face's points (the kernel's search can stop at a far stationary point, on the other side of a
// cylinder); the nearer of the two.
var grids = new Map();
var gridOf = function (f) {
	var g = grids.get(f);
	if (g == null) {
		var ku = f.surface.knotsU, kv = f.surface.knotsV, N = 24;
		g = { u : [ku[0], ku[ku.length - 1]], v : [kv[0], kv[kv.length - 1]], pts : [] };
		for (var i = 0; i <= N; i++) for (var j = 0; j <= N; j++) {
			var uv = [g.u[0] + (g.u[1] - g.u[0]) * i / N, g.v[0] + (g.v[1] - g.v[0]) * j / N];
			// (a pole is no place to start from: one of its parameters does not move the point)
			if (V.norm(normalAt(f, uv)) > 1e-9) g.pts.push({ uv : uv, q : lib.Eval.rationalSurfacePoint(f.surface, uv[0], uv[1]) });
		}
		grids.set(f, g);
	}
	return g;
};
var closest = function (f, p) {
	var g = gridOf(f), best = g.pts[0], bd = Infinity;
	g.pts.forEach(function (x) { var d = V.distSquared(x.q, p); if (d < bd) { bd = d; best = x; } });
	var uv = best.uv.slice();
	for (var it = 0; it < 40; it++) {
		var D = lib.Eval.rationalSurfaceDerivatives(f.surface, uv[0], uv[1], 1), r = V.sub(p, D[0][0]), Su = D[1][0], Sv = D[0][1];
		var a = V.dot(Su, Su), b = V.dot(Su, Sv), c = V.dot(Sv, Sv), e = V.dot(Su, r), h = V.dot(Sv, r), det = a * c - b * b;
		var du, dv;
		if (Math.abs(det) > 1e-14 * (a * c + 1e-300)) { du = (e * c - h * b) / det; dv = (a * h - b * e) / det; }
		else { du = a > 1e-300 ? e / a : 0; dv = c > 1e-300 ? h / c : 0; }
		// the step, halved until it brings the point nearer (a full step can run past a pole and stay there)
		var now = V.dot(r, r), next = null;
		for (var half = 0, w = 1; half < 30 && next == null; half++, w /= 2) {
			var nu = Math.min(g.u[1], Math.max(g.u[0], uv[0] + w * du)), nv = Math.min(g.v[1], Math.max(g.v[0], uv[1] + w * dv));
			if (V.distSquared(lib.Eval.rationalSurfacePoint(f.surface, nu, nv), p) < now) next = [nu, nv];
		}
		if (next == null) break;
		uv = next;
	}
	var k = lib.Analyze.rationalSurfaceClosestParam(f.surface, p);
	var qa = lib.Eval.rationalSurfacePoint(f.surface, uv[0], uv[1]), qb = lib.Eval.rationalSurfacePoint(f.surface, k[0], k[1]);
	return V.dist(p, qa) <= V.dist(p, qb) ? { uv : uv, q : qa } : { uv : k, q : qb };
};
var nearest = function (faces, p) {
	var all = faces.map(function (f) {
		var x = closest(f, p);
		return { d : V.dist(p, x.q), s : signed(f, x.uv, V.sub(p, x.q)) };
	});
	var d = Math.min.apply(null, all.map(function (x) { return x.d; }));
	var tied = all.filter(function (x) { return x.d <= d + 1e-9; });
	var best = tied.reduce(function (a, b) { return Math.abs(b.s) > Math.abs(a.s) ? b : a; });
	return { inside : best.s < 0, distance : d };
};
// a solid's containment and distance to its boundary; a prism (a straight extrusion: side faces between two flat caps)
// is decided across its sides at mid height, where the closest point of a side is at the point's own height, and
// between the planes of its caps, read from the caps' own surfaces
var exact = function (solid, shape) {
	if (shape.kind != 'prism') return function (p) { return nearest(solid.faces, p); };
	var caps = solid.faces.filter(function (f) { return f.name == 'bottom' || f.name == 'top'; });
	caps.length.should.equal(2);
	var sides = solid.faces.filter(function (f) { return caps.indexOf(f) < 0; });
	var z = caps.map(function (f) { var ku = f.surface.knotsU, kv = f.surface.knotsV; return lib.Eval.rationalSurfacePoint(f.surface, (ku[0] + ku[ku.length - 1]) / 2, (kv[0] + kv[kv.length - 1]) / 2)[2]; }).sort(function (a, b) { return a - b; });
	return function (p) {
		var across = nearest(sides, [p[0], p[1], (z[0] + z[1]) / 2]);
		return { inside : across.inside && p[2] > z[0] && p[2] < z[1], distance : Math.min(across.distance, Math.abs(p[2] - z[0]), Math.abs(p[2] - z[1])) };
	};
};

// 10,000 points for a shape: half spread through its box grown by a fifth, half near its boundary (a point of its display
// mesh moved along a drawn direction by a distance drawn between 1e-7 and 0.1 mm, on a logarithmic scale, either way)
var pointsFor = function (shape, seed) {
	var plan = lib.PreviewPlans.plan({ leaves : [ { name : 'a', shape : shape, matrix : lib.Canonical.IDENTITY } ], form : 0 }, { tolerance : 0.001 });
	var leaf = plan.leaves[0], v = lib.PreviewPlans.vertices(leaf), idx = leaf.mesh.indices;
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	for (var i = 0; i < v.length; i++) { lo[i % 3] = Math.min(lo[i % 3], v[i]); hi[i % 3] = Math.max(hi[i % 3], v[i]); }
	var pts = [];
	for (var k = 0; k < 5000; k++) pts.push([0, 1, 2].map(function (c) { var w = hi[c] - lo[c]; return lo[c] - 0.2 * w + 1.4 * w * jitter(seed, k, c); }));
	for (k = 0; k < 5000; k++) {
		var t = Math.floor(jitter(seed, k, 10) * idx.length / 3), a = jitter(seed, k, 11), b = jitter(seed, k, 12);
		if (a + b > 1) { a = 1 - a; b = 1 - b; }
		var dir = V.normalized([jitter(seed, k, 13) - 0.5, jitter(seed, k, 14) - 0.5, jitter(seed, k, 15) - 0.5]);
		var step = Math.pow(10, -7 + 6 * jitter(seed, k, 16)) * (jitter(seed, k, 17) < 0.5 ? -1 : 1);
		pts.push([0, 1, 2].map(function (c) {
			var A = v[3 * idx[3 * t] + c], B = v[3 * idx[3 * t + 1] + c], C = v[3 * idx[3 * t + 2] + c];
			return A + a * (B - A) + b * (C - A) + step * dir[c];
		}));
	}
	return pts;
};

var CASES = [
	{ name : 'a box', feature : { type : 'box', min : [-3, 1, 2], max : [9, 6.5, 4] } },
	{ name : 'a cylinder along a slanted axis', feature : { type : 'cylinder', from : [1, 2, 3], to : [7, -4, 9], radius : 2.25 } },
	{ name : 'a cone with a flat top (a countersink)', feature : { type : 'primitive', shape : 'cone', values : { radius : 1.125, height : 3.075, 'top radius' : 4.2 } } },
	{ name : 'a pointed cone', feature : { type : 'primitive', shape : 'cone', values : { radius : 6, height : 9 } } },
	{ name : 'a prism with sharp, rounded, convex and reflex corners (the bracket\'s profile at its defaults)', feature : null },
	{ name : 'a prism drawn clockwise with every corner rounded (an L)', feature : { type : 'prism', outline : [[0, 0, 1], [0, 20, 2], [8, 20, 3], [8, 8, 1.5], [20, 8, 2], [20, 0, 0.5]], height : 5 } },
];

var fixture = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var HOLES = 'test/fixtures/batten-bracket-holes.graph.json';

describe('a preview\'s membership is the solid\'s (#497)', function () {
	this.timeout(budget(120000));

	CASES.forEach(function (c, ci) {
		it('the formula classifies 10,000 points like the exact faces of ' + c.name + ', outside 1e-9 of its boundary @slow', function () {
			var tree;
			if (c.feature == null) {
				// the profile prism of the batten bracket, as the fixture's graph compiles it
				var whole = new lib.Graph().previewTree(fixture(HOLES), { output : 't4' });
				tree = { leaves : [ { name : 'profile', shape : whole.leaves[0].shape, matrix : lib.Canonical.IDENTITY } ], form : 0 };
				tree.leaves[0].shape.kind.should.equal('prism');
				tree.leaves[0].shape.outline.filter(function (p) { return p[2] > 0; }).length.should.equal(2);
			} else tree = new lib.Model().previewTree({ version : 1, features : { a : c.feature }, output : 'a' });
			should(tree.unsupported).equal(undefined);
			var shape = tree.leaves[0].shape;
			// the exact operand: the solid Model builds for the feature (its private builder, called as `evaluate` calls it)
			var feature = c.feature != null ? c.feature : { type : 'prism', outline : shape.outline, height : shape.height };
			var solid = lib.Model.primitive(feature, num, point), reference = exact(solid, shape);
			var counted = 0, inside = 0, wrong = [];
			pointsFor(shape, 100 + ci).forEach(function (p) {
				var e = reference(p);
				if (e.distance < 1e-9) return;
				counted++;
				if (e.inside) inside++;
				if (lib.Canonical.inside(shape, p) != e.inside) wrong.push({ p : p, exact : e });
			});
			console.log('      ' + c.name + ': ' + counted + ' points counted (' + inside + ' inside), ' + wrong.length + ' classified differently');
			counted.should.be.above(9900);
			inside.should.be.above(1000);
			(counted - inside).should.be.above(1000);
			wrong.should.eql([]);
		});
	});

	it('a tree with a round, a shell, or a leaf with no formula gives no preview, and says which feature and why', function () {
		var doc = function (features, output) { return { version : 1, features : features, output : output }; };
		var box = { type : 'box', min : [0, 0, 0], max : [10, 10, 10] }, m = new lib.Model();
		var round = m.previewTree(doc({ b : box, r : { type : 'round', of : 'b', rules : [ { edges : '*', radius : 1 } ] } }, 'r'));
		round.feature.should.equal('r'); round.unsupported.should.match(/round/);
		var shell = m.previewTree(doc({ b : box, s : { type : 'shell', of : 'b', thickness : 1 }, c : { type : 'cylinder', from : [5, 5, -1], to : [5, 5, 11], radius : 2 }, d : { type : 'difference', from : 's', minus : ['c'] } }, 'd'));
		shell.feature.should.equal('s'); shell.unsupported.should.match(/shell/);
		var sphere = m.previewTree(doc({ b : box, s : { type : 'primitive', shape : 'sphere' }, u : { type : 'union', of : ['b', 's'] } }, 'u'));
		sphere.feature.should.equal('s'); sphere.unsupported.should.match(/sphere/);
		// too many operands for the uniforms a drawing has: no plan, with the count
		var tree = m.previewTree(doc({ b : box, c : { type : 'cylinder', from : [5, 5, -1], to : [5, 5, 11], radius : 2 }, d : { type : 'difference', from : 'b', minus : ['c'] } }, 'd'));
		lib.PreviewPlans.plan(tree, { tolerance : 0.01, maxVectors : 8 }).unsupported.should.match(/2 operands need 9 uniform vectors, the limit is 8/);
		lib.PreviewPlans.plan(tree, { tolerance : 0.01, maxVectors : 9 }).leaves.length.should.equal(2);
	});

	it('a change of sizes keeps the plan\'s key and its unit meshes, and only a prism whose outline changed gets a new mesh', function () {
		var g = new lib.Graph(), doc = fixture(HOLES);
		var a = lib.PreviewPlans.plan(g.previewTree(doc, { output : 't4' }), { tolerance : 0.01 });
		// t = 5: the profile's outline, the bores' lengths and the cones' places change; the window's outline does not
		var b = lib.PreviewPlans.plan(g.previewTree(doc, { output : 't5' }), { tolerance : 0.01, previous : a });
		b.key.should.equal(a.key);
		b.glsl.should.equal(a.glsl);
		var same = b.leaves.map(function (l, i) { return l.mesh === a.leaves[i].mesh; });
		same[0].should.be.false();
		same.slice(2).should.eql(same.slice(2).map(function () { return true; }));
		Array.from(b.values).should.not.eql(Array.from(a.values));
	});
});

// ---- test (b): the software reference of the shader's rule, along rays ----
var bvhOf = function (vertices, indices) {
	var m = new lib.TriMesh();
	for (var i = 0; i < vertices.length; i += 3) m.addVertex([vertices[i], vertices[i + 1], vertices[i + 2]]);
	for (i = 0; i < indices.length; i += 3) m.addTriangle(indices[i], indices[i + 1], indices[i + 2]);
	return new lib.MeshBVH(m);
};

describe('the fragments a preview keeps are the part\'s boundary (#497)', function () {
	this.timeout(budget(600000));

	// How far apart the two first crossings may be along a ray, in mm. Both sides are meshes: the preview's operands are
	// display meshes (96 sides round a bore of radius 2.25 to 4.2: a sagitta of 0.0012 to 0.0023; arcs within 0.01), and
	// the exact part is read through the Boolean result's own mesh, whose chords are as fine. Two surfaces 0.01 apart are
	// crossed 0.01 / cos(a) apart by a ray at the angle a from their normal: 0.05 allows rays up to 78 degrees off the
	// normal, and the rays that graze more are counted and bounded apart.
	var TOL = 0.05;
	var SETTINGS = ['t2', 't5', 't8', 'rw2', 'L60'];

	SETTINGS.forEach(function (output, si) {
		it('at ' + output + ', the first kept fragment along each of 2,000 rays is the exact part\'s first crossing, on the same operand @slow', function () {
			var g = new lib.Graph(), doc = fixture(HOLES);
			var tree = g.previewTree(doc, { output : output }), plan = lib.PreviewPlans.plan(tree, { tolerance : 0.01 });
			should(plan.unsupported).equal(undefined);
			var r = g.evaluate(doc, { output : output });
			r.verdict.kind.should.not.equal('visual');
			// the exact part's boundary, by the operand each triangle comes from
			var res = r.result, by = tree.leaves.map(function () { return []; });
			res.mesh.triangles.forEach(function (t, k) { by[res.faces[res.faceOf[k]].solid].push(t[0], t[1], t[2]); });
			var flat = [];
			res.mesh.vertices.forEach(function (p) { flat.push(p[0], p[1], p[2]); });
			var exactOf = by.map(function (idx) { return idx.length == 0 ? null : bvhOf(flat, idx); });
			var leaves = plan.leaves.map(function (l) { return bvhOf(lib.PreviewPlans.vertices(l), l.mesh.indices); });
			var bb = res.mesh.boundingBox(), c = V.mul(0.5, V.add(bb.min, bb.max)), R = V.dist(bb.min, bb.max);
			var rays = 2000, both = 0, agree = 0, operand = 0, missed = 0, far = [], worst = 0;
			for (var k = 0; k < rays; k++) {
				var from = V.add(c, V.mul(R, V.normalized([jitter(si, k, 1) - 0.5, jitter(si, k, 2) - 0.5, jitter(si, k, 3) - 0.5])));
				var to = [0, 1, 2].map(function (i) { return bb.min[i] + (bb.max[i] - bb.min[i]) * jitter(si, k, 4 + i); });
				var d = V.normalized(V.sub(to, from));
				// the exact part's first crossing, and its operand
				var te = Infinity, oe = -1;
				exactOf.forEach(function (b, j) { if (b == null) return; var t = b.raycast(from, d); if (t < te) { te = t; oe = j; } });
				// the preview's: every crossing of every operand's display mesh, the nearest one the rule keeps
				var tp = Infinity, op = -1;
				leaves.forEach(function (b, j) {
					for (var t = b.raycast(from, d); t < tp; t = b.raycast(from, d, t + 1e-9)) {
						if (lib.PreviewPlans.kept(tree, plan, j, V.add(from, V.mul(t, d))) != 0) { tp = t; op = j; }
					}
				});
				if (te == Infinity && tp == Infinity) { missed++; continue; }
				both++;
				var gap = Math.abs(te - tp);
				if (gap <= TOL) { agree++; worst = Math.max(worst, gap); if (oe == op) operand++; } else far.push(gap);
			}
			console.log('      ' + output + ': ' + rays + ' rays, ' + missed + ' miss both, ' + agree + ' of ' + both + ' first crossings within ' + TOL + ' mm (largest ' + worst.toFixed(5) + '), '
				+ operand + ' of them on the same operand, ' + far.length + ' further apart');
			both.should.be.above(rays / 10);
			// a ray that grazes a face or passes within a chord of an edge may meet one mesh and miss the other: at most 1 in 200
			far.length.should.be.belowOrEqual(both / 200);
			// where two operands' faces meet at an edge the nearer of two coincident crossings names either: at most 1 in 100
			operand.should.be.aboveOrEqual(agree * 0.99);
		});
	});
});

describe('a preview stays a preview (#497)', function () {
	this.timeout(budget(120000));

	it('the exact result has the same digest whether previews were asked first, between two evaluations, or never @slow', function () {
		var doc = fixture(HOLES);
		var plain = new lib.Graph().evaluate(doc, { output : 't4' });
		var g = new lib.Graph();
		// previews at the same and at other settings before the exact part, as a slider would ask them
		['t4', 't5', 't2'].forEach(function (o) { should(g.previewTree(doc, { output : o }).unsupported).equal(undefined); });
		var after = g.evaluate(doc, { output : 't4' });
		hash.hashOf(after).should.equal(hash.hashOf(plain));
		after.faceNames.should.eql(plain.faceNames);
		after.result.report.volume.should.equal(plain.result.report.volume);
		// and a preview asked after it changes nothing of what was built: the next evaluation is all from the cache, the same
		g.previewTree(doc, { output : 't4' });
		var again = g.evaluate(doc, { output : 't4' });
		hash.hashOf(again).should.equal(hash.hashOf(plain));
		Object.values(again.features).filter(function (f) { return f.built; }).length.should.equal(0);
	});
});
