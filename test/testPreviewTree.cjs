var should = require('should');
var fs = require('fs'), path = require('path');
var lib = require('../dist/index.js');
var jitter = require('../dist/core/Jitter.js').jitter;
var budget = require('./support/budget.cjs');
var hash = require('./support/meshHash.cjs');

// The GPU preview's data (#497): Model.previewTree gives a part's operands and its Boolean expression as a structure,
// Canonical decides membership of each operand by formula, and PreviewPlans writes what a drawing needs. Here, in Node:
// the formulas against the exact operands, the crossings the ray caster keeps against the exact part (the software
// reference of its rule, cast along rays), and that asking for a preview leaves the exact result as it was. The drawing
// itself is tested in Chrome by test/testPreviewDraw.cjs.

var ROOT = path.join(__dirname, '..');
var V = lib.Vec;
var num = function (v) { return v; }, point = function (p) { return p; };

// ---- the exact reference of test (a): a point against a solid's own NURBS faces ----
// For each face, the closest point q of the face's surface (Analyze.rationalSurfaceClosestParam, Newton on the exact
// surface, kept inside its domain) and the face's outward normal n there. The nearest face decides: the point is inside
// when (p - q) . n < 0. Where several faces are as near (the closest point is on an edge they share), the one with the
// largest |(p - q) . n| decides: at a convex edge p - q is a positive combination of the two normals and at a reflex edge
// a negative one, and the larger of the two products then has the combination's sign. Returns the sign and the distance.
// BOUNDARY, in mm: a point nearer than this to the exact boundary is not counted (the issue's "except within 1e-9 of its
// boundary": there the two sides differ by rounding alone). TIE, in mm: two faces whose closest points are within this of
// each other's distance are taken as equally near (the closest point is on the edge they share, found from either face
// to Newton's precision), and the rule of the edges above decides.
var BOUNDARY = 1e-9, TIE = 1e-9;
// The band a shape's formula is exact outside of, in mm: BOUNDARY for the shapes decided in closed form (a box, a
// cylinder, a prism). A revolution (the catalogue's cone, since the exact view's experiment) is decided by bisection
// (`Canonical`'s regionInside: each generatrix segment searched in 16 pieces, then 24 halvings, the float32 shader's own
// precision, which the software reference keeps): its crossing is known to 2^-28 of the segment's parameter, which moves
// the point along the segment by at most |C'| 2^-28, and |C'| <= 3 times the longest leg of its control polygon <= 3
// times the polygon's length. Waived with that reason: a point within that band of the exact boundary is not counted,
// and the points near the boundary are drawn from 100 times the band outward, as they are from 100 times BOUNDARY.
// (Seen 2026-12-19: points 2e-9 to 6e-9 from the pointed cone's flank were classified from the wrong side.)
var bandOf = function (shape) {
	if (shape.kind != 'revolution') return BOUNDARY;
	var longest = 0;
	shape.pieces.forEach(function (q) {
		var pts = q.curve.controlPoints.map(function (h) { return [h[0] / h[3], h[1] / h[3]]; }), length = 0;
		for (var i = 1; i < pts.length; i++) length += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
		longest = Math.max(longest, length);
	});
	return Math.max(BOUNDARY, 3 * longest * Math.pow(2, -28));
};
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
// (GRID: the steps of that grid along each parameter. The search needs a start in the right basin: 24 gives a point every
// 15 degrees round a cylinder or a cone; with 12, points near the pointed cone's apex were classified from the wrong side)
var GRID = 24;
var grids = new Map();
var gridOf = function (f) {
	var g = grids.get(f);
	if (g == null) {
		var ku = f.surface.knotsU, kv = f.surface.knotsV, N = GRID;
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
	// (the kernel's search can also give no number at all, near the pole of a cap's patch: the test's own is kept then)
	return !(V.dist(p, qb) < V.dist(p, qa)) ? { uv : uv, q : qa } : { uv : k, q : qb };
};
var nearest = function (faces, p) {
	var all = faces.map(function (f) {
		var x = closest(f, p);
		return { d : V.dist(p, x.q), s : signed(f, x.uv, V.sub(p, x.q)) };
	});
	var d = Math.min.apply(null, all.map(function (x) { return x.d; }));
	var tied = all.filter(function (x) { return x.d <= d + TIE; });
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

// Points on or near an operand's boundary, placed by `matrix` (its leaf's map to the model's frame): `lo` and `hi`, the
// box of its drawn boundary, and `at(seed, k)`, a point of that boundary drawn from (seed, k). Where the operand has a
// display mesh (a box, a cylinder, a prism), a point of that mesh as the preview draws it; where it has none (a
// revolution, a tube, an extrusion, a polyhedron: only the ray caster draws them, `Canonical.meshRefusal`), a point of the
// exact solid's own faces: a triangle of a face's tessellation, a point of it in the face's parameters, and the face's
// NURBS surface evaluated there (on the exact boundary, not on a chord of it).
var boundaryOf = function (shape, matrix, solid, tolerance) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	var grow = function (q) { for (var c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], q[c]); hi[c] = Math.max(hi[c], q[c]); } };
	if (lib.Canonical.meshRefusal(shape, tolerance) == null) {
		var plan = lib.PreviewPlans.plan({ leaves : [ { name : 'a', shape : shape, matrix : matrix } ], form : 0 }, { tolerance : tolerance });
		var leaf = plan.leaves[0], v = lib.PreviewPlans.vertices(leaf), idx = leaf.mesh.indices;
		for (var i = 0; i < v.length; i += 3) grow([v[i], v[i + 1], v[i + 2]]);
		return { lo : lo, hi : hi, mesh : true, at : function (seed, k) {
			var t = Math.floor(jitter(seed, k, 10) * idx.length / 3), a = jitter(seed, k, 11), b = jitter(seed, k, 12);
			if (a + b > 1) { a = 1 - a; b = 1 - b; }
			return [0, 1, 2].map(function (c) {
				var A = v[3 * idx[3 * t] + c], B = v[3 * idx[3 * t + 1] + c], C = v[3 * idx[3 * t + 2] + c];
				return A + a * (B - A) + b * (C - A);
			});
		} };
	}
	// the faces' own tessellations (a welder given, so that every face is meshed), for their parameters
	var faces = solid.tessellation(new lib.Welder(solid.weldTolerance())).faces, tris = [];
	faces.forEach(function (t, f) {
		(solid.faces[f].trims == null).should.be.true('an untrimmed face: every point of its surface is on the solid');
		t.triangles.forEach(function (tri) { tris.push({ f : f, uv : tri.map(function (i) { return t.uv[i]; }) }); });
	});
	var place = function (q) { return lib.Canonical.apply(matrix, q); };
	solid.tessellate().vertices.forEach(function (q) { grow(place(q)); });
	return { lo : lo, hi : hi, mesh : false, at : function (seed, k) {
		var x = tris[Math.floor(jitter(seed, k, 10) * tris.length)], a = jitter(seed, k, 11), b = jitter(seed, k, 12);
		if (a + b > 1) { a = 1 - a; b = 1 - b; }
		var uv = [0, 1].map(function (c) { return x.uv[0][c] + a * (x.uv[1][c] - x.uv[0][c]) + b * (x.uv[2][c] - x.uv[0][c]); });
		return place(lib.Eval.rationalSurfacePoint(solid.faces[x.f].surface, uv[0], uv[1]));
	} };
};

// 10,000 points for a shape: half spread through its box grown by a fifth, half near its boundary (a point of its
// boundary, `boundaryOf`, moved along a drawn direction by a distance drawn between 100 times its band, `bandOf`: 1e-7 for
// a shape in closed form, and 0.1 mm, on a logarithmic scale, either way)
var pointsFor = function (shape, solid, seed) {
	var low = Math.log10(100 * bandOf(shape));
	var B = boundaryOf(shape, lib.Canonical.IDENTITY, solid, 0.001), lo = B.lo, hi = B.hi;
	var pts = [];
	for (var k = 0; k < 5000; k++) pts.push([0, 1, 2].map(function (c) { var w = hi[c] - lo[c]; return lo[c] - 0.2 * w + 1.4 * w * jitter(seed, k, c); }));
	for (k = 0; k < 5000; k++) {
		var dir = V.normalized([jitter(seed, k, 13) - 0.5, jitter(seed, k, 14) - 0.5, jitter(seed, k, 15) - 0.5]);
		var step = Math.pow(10, low + (-1 - low) * jitter(seed, k, 16)) * (jitter(seed, k, 17) < 0.5 ? -1 : 1);
		var q = B.at(seed, k);
		pts.push([0, 1, 2].map(function (c) { return q[c] + step * dir[c]; }));
	}
	return pts;
};

// A leaf's membership read from a plan's own numbers, as the shader reads its uniforms: the plan's rows bring the point
// to the leaf's formula frame and its packed values decide (in float32, as uniforms are).
var memberOf = function (tree, plan) {
	var starts = [], next = 0;
	tree.leaves.forEach(function (x) { starts.push(next); next += lib.Canonical.pack(x.shape).values.length; });
	return function (j, p) {
		var row = function (i) { return plan.rows[12 * j + 4 * i] * p[0] + plan.rows[12 * j + 4 * i + 1] * p[1] + plan.rows[12 * j + 4 * i + 2] * p[2] + plan.rows[12 * j + 4 * i + 3]; };
		return lib.Canonical.insidePacked(tree.leaves[j].shape.kind, plan.values, starts[j], [row(0), row(1), row(2)]);
	};
};

// (`kind`: the shape the tree describes the operand as; the catalogue's cone is a revolution of its generatrix, which only
// the ray caster draws, and its boundary points are then the exact solid's)
var CASES = [
	{ name : 'a box', kind : 'box', feature : { type : 'box', min : [-3, 1, 2], max : [9, 6.5, 4] } },
	{ name : 'a cylinder along a slanted axis', kind : 'cylinder', feature : { type : 'cylinder', from : [1, 2, 3], to : [7, -4, 9], radius : 2.25 } },
	{ name : 'a cone with a flat top (a countersink)', kind : 'revolution', feature : { type : 'primitive', shape : 'cone', values : { radius : 1.125, height : 3.075, 'top radius' : 4.2 } } },
	{ name : 'a pointed cone', kind : 'revolution', feature : { type : 'primitive', shape : 'cone', values : { radius : 6, height : 9 } } },
	{ name : 'a prism with sharp, rounded, convex and reflex corners (the bracket\'s profile at its defaults)', kind : 'prism', feature : null },
	{ name : 'a prism drawn clockwise with every corner rounded (an L)', kind : 'prism', feature : { type : 'prism', outline : [[0, 0, 1], [0, 20, 2], [8, 20, 3], [8, 8, 1.5], [20, 8, 2], [20, 0, 0.5]], height : 5 } },
];

var fixture = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
var HOLES = 'test/fixtures/batten-bracket-holes.graph.json';

describe('a preview\'s membership is the solid\'s (#497)', function () {
	this.timeout(budget(120000));

	CASES.forEach(function (c, ci) {
		// (a revolution's band, `bandOf`: 1.2e-7 for the pointed cone, 4.9e-8 for the countersink)
		it('the formula classifies 10,000 points like the exact faces of ' + c.name + ', outside ' + (c.kind == 'revolution' ? 'the bisection\'s 2^-28 of a generatrix segment (about 1e-7 mm)' : '1e-9') + ' of its boundary @slow', function () {
			var tree, solid;
			if (c.feature == null) {
				// the profile prism of the batten bracket, as the fixture's graph compiles it
				var whole = new lib.Graph().previewTree(fixture(HOLES), { output : 't4' });
				tree = { leaves : [ { name : 'profile', shape : whole.leaves[0].shape, matrix : lib.Canonical.IDENTITY } ], form : 0 };
				tree.leaves[0].shape.kind.should.equal('prism');
				tree.leaves[0].shape.outline.filter(function (p) { return p[2] > 0; }).length.should.equal(2);
				// the exact operand from the compiled graph's own feature (its expressions read at the graph's values),
				// not from the preview's outline and height, which are what is under test
				var compiled = lib.Graph.compile(fixture(HOLES), { output : 't4' }), profile = compiled.features[whole.leaves[0].name];
				profile.type.should.equal('prism');
				var resolved = function (v) { return typeof v == 'number' ? v : lib.Expr.evaluate(v, whole.parameters); };
				solid = lib.Model.primitive(profile, resolved, function (p) { return p.map(resolved); });
			} else tree = new lib.Model().previewTree({ version : 1, features : { a : c.feature }, output : 'a' });
			should(tree.unsupported).equal(undefined);
			var shape = tree.leaves[0].shape;
			shape.kind.should.equal(c.kind);
			// (the operand's formula frame is the feature's: its leaf is not moved)
			tree.leaves[0].matrix.should.eql(lib.Canonical.IDENTITY);
			// the exact operand: the solid Model builds for the feature (its private builder, called as `evaluate` calls it)
			if (c.feature != null) solid = lib.Model.primitive(c.feature, num, point);
			var reference = exact(solid, shape), band = bandOf(shape);
			var counted = 0, inside = 0, wrong = [];
			pointsFor(shape, solid, 100 + ci).forEach(function (p) {
				var e = reference(p);
				if (e.distance < band) return;
				counted++;
				if (e.inside) inside++;
				if (lib.Canonical.inside(shape, p) != e.inside) wrong.push({ p : p, exact : e });
			});
			console.log('      ' + c.name + ': ' + counted + ' points counted outside ' + band.toPrecision(2) + ' mm of the boundary (' + inside + ' inside), ' + wrong.length + ' classified differently');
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
		// a leaf with no formula: an extrusion whose top is turned
		var twisted = m.previewTree(doc({ b : box, x : { type : 'extrude', profile : { outer : { kind : 'circle', center : [5, 0], r : 8 } }, height : 12, twist : 90 }, u : { type : 'union', of : ['b', 'x'] } }, 'u'));
		twisted.feature.should.equal('x'); twisted.unsupported.should.match(/twisted or tapered extrusion has no formula/);
		// (the catalogue's sphere has one now: the revolution of its half circle, which only the ray caster draws)
		var sphere = m.previewTree(doc({ b : box, s : { type : 'primitive', shape : 'sphere' }, u : { type : 'union', of : ['b', 's'] } }, 'u'));
		should(sphere.unsupported).equal(undefined);
		sphere.leaves.map(function (l) { return l.shape.kind; }).should.eql(['box', 'revolution']);
		lib.PreviewPlans.plan(sphere, { tolerance : 0.01 }).unsupported.should.match(/a revolution has no display mesh \(only the ray caster draws it\)/);
		should(lib.PreviewPlans.plan(sphere, { tolerance : 0.01, trace : true }).unsupported).equal(undefined);
		// too many operands for the uniforms a drawing has: no plan, with the count
		var tree = m.previewTree(doc({ b : box, c : { type : 'cylinder', from : [5, 5, -1], to : [5, 5, 11], radius : 2 }, d : { type : 'difference', from : 'b', minus : ['c'] } }, 'd'));
		lib.PreviewPlans.plan(tree, { tolerance : 0.01, maxVectors : 8 }).unsupported.should.match(/2 operands need 9 uniform vectors, the limit is 8/);
		lib.PreviewPlans.plan(tree, { tolerance : 0.01, maxVectors : 9 }).leaves.length.should.equal(2);
	});

	it('an outline the exact part refuses is refused by its preview, with the same words: corners that overlap, a corner too flat to round, an outline that encloses no area', function () {
		var refused = [
			{ outline : [[0, 0, 8], [10, 0, 8], [10, 10], [0, 10]], says : /the rounded corners 0 and 1 overlap along their side/ },
			{ outline : [[0, 0], [5, 0, 1], [10, 0], [10, 10], [0, 10]], says : /outline corner 1 is too flat or too sharp to round/ },
			{ outline : [[0, 0], [10, 10], [10, 0], [0, 10]], says : /Extrusion: the outer path encloses no area/ },
		];
		var caught = function (f) { try { f(); } catch (e) { return e; } return null; };
		refused.forEach(function (c) {
			// under a transform and inside a difference, as a part has it
			var doc = { version : 1, output : 'd', features : {
				p : { type : 'prism', outline : c.outline, height : 5 }, tp : { type : 'transform', of : 'p', translate : [1, 2, 3] },
				b : { type : 'box', min : [-20, -20, 0], max : [20, 20, 4] }, d : { type : 'difference', from : 'b', minus : ['tp'] } } };
			var exact = caught(function () { new lib.Model().evaluate(doc); }), preview = caught(function () { new lib.Model().previewTree(doc); });
			should(exact).not.equal(null);
			should(preview).not.equal(null);
			exact.message.should.match(c.says);
			preview.message.should.equal(exact.message);
			preview.name.should.equal(exact.name);
			preview.feature.should.equal('p');
			exact.feature.should.equal('p');
		});
		// and the same outlines with what they are refused for taken away give a tree whose numbers are all finite
		[[[0, 0, 4], [10, 0, 4], [10, 10], [0, 10]], [[0, 0], [5, 1, 1], [10, 0], [10, 10], [0, 10]]].forEach(function (outline) {
			var tree = new lib.Model().previewTree({ version : 1, output : 'p', features : { p : { type : 'prism', outline : outline, height : 5 } } });
			var plan = lib.PreviewPlans.plan(tree, { tolerance : 0.01 });
			Array.from(plan.values).every(isFinite).should.be.true();
			Array.from(plan.leaves[0].mesh.positions).every(isFinite).should.be.true();
		});
	});

	it('a preview is refused where the exact part is: a box\'s or a cylinder\'s divisions that fail, an integer node that is not whole', function () {
		var caught = function (f) { try { f(); } catch (e) { return e; } return null; };
		[
			{ type : 'box', min : [0, 0, 0], max : [1, 1, 1], divs : 'missing' },
			{ type : 'cylinder', from : [0, 0, 0], to : [0, 0, 1], radius : 1, divs : [24, 'missing'] },
		].forEach(function (f) {
			var doc = { version : 1, output : 'a', features : { a : f } };
			var exact = caught(function () { new lib.Model().evaluate(doc); }), preview = caught(function () { new lib.Model().previewTree(doc); });
			should(exact).not.equal(null);
			should(preview).not.equal(null, f.type + ': the preview is refused too');
			// (for the same reason: the preview names the feature it was reading before it)
			preview.message.should.endWith(exact.message);
			preview.message.should.match(/unknown name "missing"/);
		});
		// an integer node given as an expression that is not whole (testWires' graph): the graph's own check, before any preview
		var graph = { version : 2, nodes : { i : { type : 'integer', in : { value : 'n / 2' } }, n : { type : 'number', in : { value : 5 } }, b : { type : 'primitive/box' } }, outputs : { s : '@b' } };
		var g = caught(function () { new lib.Graph().evaluate(graph); }), pv = caught(function () { new lib.Graph().previewTree(graph); });
		should(g).not.equal(null);
		should(pv).not.equal(null, 'the preview is refused at a value the exact part refuses');
		pv.message.should.equal('Graph: "i.value" takes an integer, but it is 2.5; give a whole number');
		pv.message.should.equal(g.message);
		pv.node.should.equal('i');
		// and at a whole value the same graph has its preview
		graph.nodes.n.in.value = 4;
		should(new lib.Graph().previewTree(graph).unsupported).equal(undefined);
	});

	it('a tolerance far below a corner\'s radius is refused before any mesh is made, and so is a plan past the uniforms, quickly', function () {
		// a quarter turn of radius 1 within 1e-17: 1 - t / r rounds to 1, where a step from acos would be 0
		var corner = { kind : 'prism', outline : [[0, 0, 1], [10, 0], [10, 10], [0, 10]], height : 1 };
		var t0 = Date.now(), r = lib.PreviewPlans.plan({ leaves : [ { name : 'a', shape : corner, matrix : lib.Canonical.IDENTITY } ], form : 0 }, { tolerance : 1e-17 });
		r.unsupported.should.match(/needs more than 1024 chords within 1e-17/);
		r.feature.should.equal('a');
		// a plan within the bound still draws the corner within its tolerance
		lib.PreviewPlans.plan({ leaves : [ { name : 'a', shape : corner, matrix : lib.Canonical.IDENTITY } ], form : 0 }, { tolerance : 1e-5 }).leaves.length.should.equal(1);
		// a prism of 1,000 points needs far more uniforms than the default limit: refused by count, its caps never cut
		var ring = Array.from({ length : 1000 }, function (_, i) { var a = 2 * Math.PI * i / 1000; return [10 * Math.cos(a), 10 * Math.sin(a)]; });
		var big = lib.PreviewPlans.plan({ leaves : [ { name : 'p', shape : { kind : 'prism', outline : ring, height : 1 }, matrix : lib.Canonical.IDENTITY } ], form : 0 }, { tolerance : 0.01 });
		big.unsupported.should.match(/uniform vectors, the limit is 200/);
		(Date.now() - t0).should.be.below(1000);
	});

	it('each leaf has its own placement, so that changing one changes no other and no later preview; a part with too many operands is refused as it is walked', function () {
		var doc = { version : 1, output : 'u', features : { a : { type : 'box', min : [0, 0, 0], max : [1, 1, 1] }, b : { type : 'box', min : [2, 0, 0], max : [3, 1, 1] }, u : { type : 'union', of : ['a', 'b'] } } };
		var m = new lib.Model(), first = m.previewTree(doc);
		first.leaves[0].matrix.should.not.equal(first.leaves[1].matrix);
		first.leaves[0].matrix[0][3] = 10;
		first.leaves[1].matrix[0][3].should.equal(0);
		m.previewTree(doc).leaves[0].matrix[0][3].should.equal(0);
		lib.Canonical.IDENTITY[0][3].should.equal(0);
		// 65 boxes under one union: past Model.PREVIEW_LEAVES
		var features = {}, of = [];
		for (var i = 0; i <= lib.Model.PREVIEW_LEAVES; i++) { features['b' + i] = { type : 'box', min : [i, 0, 0], max : [i + 0.5, 1, 1] }; of.push('b' + i); }
		features.u = { type : 'union', of : of };
		var many = m.previewTree({ version : 1, output : 'u', features : features });
		many.unsupported.should.match(/more than 64 operands/);
		many.feature.should.equal('b64');
	});

	it('a mesh given under a name it was given before has another key when its content differs, and the same key when it does not', function () {
		var meshOf = function (shape) {
			var leaf = lib.PreviewPlans.plan({ leaves : [ { name : 'a', shape : shape, matrix : lib.Canonical.IDENTITY } ], form : 0 }, { tolerance : 0.01 }).leaves[0];
			return { positions : new Float32Array(lib.PreviewPlans.vertices(leaf)), normals : leaf.mesh.normals, indices : leaf.mesh.indices };
		};
		var small = meshOf({ kind : 'box', min : [0, 0, 0], max : [10, 10, 10] }), large = meshOf({ kind : 'box', min : [0, 0, 0], max : [10, 10, 10.000001] });
		Array.from(large.positions).should.not.eql(Array.from(small.positions));
		var a = lib.PreviewPlans.ofMesh('part', small), b = lib.PreviewPlans.ofMesh('part', large);
		b.leaves[0].meshKey.should.not.equal(a.leaves[0].meshKey);
		// a copy with the same numbers: the same key, so a drawing uploads it once
		var copy = { positions : small.positions.slice(), normals : small.normals.slice(), indices : small.indices.slice() };
		lib.PreviewPlans.ofMesh('part', copy).leaves[0].meshKey.should.equal(a.leaves[0].meshKey);
		lib.PreviewPlans.ofMesh('other', small).leaves[0].meshKey.should.not.equal(a.leaves[0].meshKey);
		// the triangles alone changed (one turned over): another key too
		var turned = { positions : small.positions, normals : small.normals, indices : small.indices.slice() };
		var t = turned.indices[1]; turned.indices[1] = turned.indices[2]; turned.indices[2] = t;
		lib.PreviewPlans.ofMesh('part', turned).leaves[0].meshKey.should.not.equal(a.leaves[0].meshKey);
	});

	it('under a mirror, a scale that differs along each axis and a difference inside a difference, each operand\'s formula and the whole expression classify 2,400 points like the exact operands @slow', function () {
		var features = {
			b : { type : 'box', min : [-10, -6, -4], max : [10, 6, 4] },
			c : { type : 'cylinder', from : [1, 2, -9], to : [3, -1, 9], radius : 3 },
			// stretched by a different factor along each axis, then turned: the cylinder's section becomes an ellipse
			tc : { type : 'transform', of : 'c', scale : [1.5, 0.6, 1], rotate : { axis : [1, 1, 0], degrees : 30 } },
			k : { type : 'primitive', shape : 'cone', values : { radius : 2, height : 6, 'top radius' : 0.5 } },
			// mirrored through a plane and squashed: the cone points down
			tk : { type : 'transform', of : 'k', scale : [1, 2, -0.5], translate : [2, 0, 3] },
			l : { type : 'prism', outline : [[0, 0, 1], [0, 20, 2], [8, 20, 3], [8, 8, 1.5], [20, 8, 2], [20, 0, 0.5]], height : 5 },
			// mirrored: the L's outline turns the other way round
			tl : { type : 'transform', of : 'l', scale : [-1, 1, 1], translate : [6, -9, -2] },
			inner : { type : 'difference', from : 'tc', minus : ['tk'] },
			d : { type : 'difference', from : 'b', minus : ['inner', 'tl'] },
			// and the whole part mirrored and stretched again, over the Boolean
			out : { type : 'transform', of : 'd', scale : [1, -1, 1.3], rotate : { axis : [0, 1, 1], degrees : 50, about : [1, 2, 3] } },
		};
		var doc = { version : 1, features : features, output : 'out' };
		// (the plan the ray caster draws from: the cone is a revolution, which has no display mesh)
		var tree = new lib.Model().previewTree(doc), plan = lib.PreviewPlans.plan(tree, { tolerance : 0.001, trace : true });
		should(tree.unsupported).equal(undefined);
		should(plan.unsupported).equal(undefined);
		tree.leaves.map(function (x) { return x.name; }).should.eql(['out/b', 'out/tc/c', 'out/tk/k', 'out/tl/l']);
		tree.leaves.map(function (x) { return x.shape.kind; }).should.eql(['box', 'cylinder', 'revolution', 'prism']);
		// The exact side, from the document alone: a transform's own matrix (the one `evaluate` moves the solid by) is
		// inverted here, by Cramer's rule, to bring the point to the operand's frame, where the operand's own NURBS faces
		// decide; a Boolean combines its operands' answers. Each leaf's answer is kept, with its distance.
		var invert = function (M) {
			var a = M[0], b = M[1], c = M[2];
			var co = [[b[1] * c[2] - b[2] * c[1], a[2] * c[1] - a[1] * c[2], a[1] * b[2] - a[2] * b[1]], [b[2] * c[0] - b[0] * c[2], a[0] * c[2] - a[2] * c[0], a[2] * b[0] - a[0] * b[2]],
				[b[0] * c[1] - b[1] * c[0], a[1] * c[0] - a[0] * c[1], a[0] * b[1] - a[1] * b[0]]];
			var det = a[0] * co[0][0] + a[1] * co[1][0] + a[2] * co[2][0];
			return function (p) { var r = [p[0] - a[3], p[1] - b[3], p[2] - c[3]]; return co.map(function (row) { return V.dot(row, r) / det; }); };
		};
		// Far from an operand the nearest-face rule is not asked (its closest-point searches are made for points near
		// the solid: beyond a cone's cap, on its axis, they stop at the cap's pole): a point outside the box of the
		// control points of the solid's faces is outside the solid, exactly (a NURBS patch with positive weights lies in
		// the convex hull of its control points), at least as far from it as from the box.
		var boxed = function (solid, reference) {
			var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
			solid.faces.forEach(function (f) { f.surface.controlPoints.forEach(function (row) { row.forEach(function (h) {
				h[3].should.be.above(0);
				for (var c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], h[c] / h[3]); hi[c] = Math.max(hi[c], h[c] / h[3]); }
			}); }); });
			return function (q) {
				var out = Math.hypot.apply(null, [0, 1, 2].map(function (c) { return Math.max(lo[c] - q[c], 0, q[c] - hi[c]); }));
				return out > 0 ? { inside : false, distance : out } : reference(q);
			};
		};
		var back = {}, refs = {}, solids = {}, dets = [];
		Object.keys(features).forEach(function (id) {
			var f = features[id];
			if (f.type == 'transform') {
				var M = lib.Model.matrix(f, num, point);
				dets.push(M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]));
				back[id] = invert(M);
			} else if (f.type != 'difference') {
				var leaf = tree.leaves.filter(function (x) { return x.name.split('/').pop() == id; })[0];
				solids[id] = lib.Model.primitive(f, num, point);
				refs[id] = boxed(solids[id], exact(lib.Model.primitive(f, num, point), leaf.shape));
			}
		});
		// (the case is what it says: two of the four transforms mirror, and none scales alike along its axes)
		dets.filter(function (x) { return x < 0; }).length.should.be.aboveOrEqual(2);
		var member = function (id, p, seen) {
			var f = features[id];
			if (f.type == 'transform') return member(f.of, back[id](p), seen);
			if (f.type == 'difference') {
				var from = member(f.from, p, seen), cut = f.minus.map(function (m) { return member(m, p, seen); });
				return from && !cut.some(function (x) { return x; });
			}
			var e = refs[id](p);
			seen.push(e);
			return e.inside;
		};
		// The formula's side, from the numbers the shader is given (`memberOf`: the plan's rows and packed values, float32).
		var member0 = memberOf(tree, plan);
		var bits = function (p) { return tree.leaves.map(function (x, j) { return member0(j, p); }); };
		// The points: 300 near each operand's placed boundary (`boundaryOf`: its display mesh, or for the cone, which has
		// none, its exact faces; moved off it by 1e-4 to 0.1 mm either way: the plan's numbers are float32, about 1e-6 mm at
		// these sizes, and a display mesh is within 0.001 of the surface), and 1,200 through the part's box grown by a fifth.
		var NEAR = 300, SPREAD = 1200, pts = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
		tree.leaves.forEach(function (leaf, j) {
			var B = boundaryOf(leaf.shape, leaf.matrix, solids[leaf.name.split('/').pop()], 0.001);
			B.mesh.should.equal(leaf.shape.kind != 'revolution');
			for (var c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], B.lo[c]); hi[c] = Math.max(hi[c], B.hi[c]); }
			for (var k = 0; k < NEAR; k++) {
				var dir = V.normalized([jitter(700 + j, k, 13) - 0.5, jitter(700 + j, k, 14) - 0.5, jitter(700 + j, k, 15) - 0.5]);
				var step = Math.pow(10, -4 + 3 * jitter(700 + j, k, 16)) * (jitter(700 + j, k, 17) < 0.5 ? -1 : 1);
				var q = B.at(700 + j, k);
				pts.push([0, 1, 2].map(function (c) { return q[c] + step * dir[c]; }));
			}
		});
		for (var k = 0; k < SPREAD; k++) pts.push([0, 1, 2].map(function (c) { var w = hi[c] - lo[c]; return lo[c] - 0.2 * w + 1.4 * w * jitter(699, k, c); }));
		// FLOAT32, in mm: a point nearer than this to an operand's exact boundary (in the operand's own frame) is not
		// counted. The rows and values are single precision: a coordinate of up to 30 mm is known to 30 * 2^-24 = 2e-6,
		// through three terms of a row and a formula of a few operations; 1e-4 is fifty times that.
		var FLOAT32 = 1e-4;
		var counted = 0, inside = 0, perLeaf = tree.leaves.map(function () { return 0; }), wrongLeaf = [], wrongWhole = [];
		pts.forEach(function (p) {
			var seen = [], whole = member('out', p, seen);
			seen.length.should.equal(4);
			if (seen.some(function (e) { return e.distance < FLOAT32; })) return;
			counted++;
			if (whole) inside++;
			var x = bits(p);
			seen.forEach(function (e, j) { if (e.inside) perLeaf[j]++; if (x[j] != e.inside) wrongLeaf.push({ p : p, leaf : tree.leaves[j].name, exact : e }); });
			if (lib.Canonical.evaluate(tree.form, x) != whole) wrongWhole.push(p);
		});
		console.log('      ' + counted + ' of ' + pts.length + ' points counted, ' + inside + ' inside the part; inside each operand: ' + perLeaf.join(', ') + '; ' + wrongLeaf.length
			+ ' operand answers and ' + wrongWhole.length + ' answers of the whole differ');
		counted.should.be.above(pts.length * 0.9);
		inside.should.be.above(200);
		perLeaf.forEach(function (n) { n.should.be.above(100); });
		wrongLeaf.should.eql([]);
		wrongWhole.should.eql([]);
	});

	it('a change of sizes keeps the ray caster\'s key and program, and, drawn from display meshes, the unit meshes: only a prism whose outline changed gets a new mesh', function () {
		var g = new lib.Graph(), doc = fixture(HOLES);
		// t = 5: the profile's outline, the bores' lengths and the cones' places change; the window's outline does not
		var t4 = g.previewTree(doc, { output : 't4' }), t5 = g.previewTree(doc, { output : 't5' });
		// the plan the ray caster draws (the editor's): new numbers only, under the same key and the same GLSL
		var ra = lib.PreviewPlans.plan(t4, { tolerance : 0.01, trace : true }), rb = lib.PreviewPlans.plan(t5, { tolerance : 0.01, trace : true, previous : ra });
		should(rb.unsupported).equal(undefined);
		rb.key.should.equal(ra.key);
		rb.glsl.should.equal(ra.glsl);
		rb.trace.should.equal(ra.trace);
		rb.leaves.should.eql([]);
		Array.from(rb.values).should.not.eql(Array.from(ra.values));
		// The display meshes, on the operands that have one: the countersinks' cones are revolutions, which have none
		// (the mesh plan of the whole part is refused, and says so), so the part less its cones: the profile less the window
		// and the bores.
		lib.PreviewPlans.plan(t4, { tolerance : 0.01 }).unsupported.should.match(/a revolution has no display mesh/);
		var meshed = function (tree) {
			var leaves = tree.leaves.filter(function (l) { return l.shape.kind != 'revolution'; });
			leaves.map(function (l) { return l.shape.kind; }).should.eql(['prism', 'prism', 'cylinder', 'cylinder', 'cylinder', 'cylinder']);
			return { leaves : leaves, form : { op : 'difference', of : [0, { op : 'union', of : leaves.slice(1).map(function (_, i) { return i + 1; }) }] } };
		};
		var a = lib.PreviewPlans.plan(meshed(t4), { tolerance : 0.01 });
		var b = lib.PreviewPlans.plan(meshed(t5), { tolerance : 0.01, previous : a });
		b.key.should.equal(a.key);
		b.glsl.should.equal(a.glsl);
		var same = b.leaves.map(function (l, i) { return l.mesh === a.leaves[i].mesh; });
		same[0].should.be.false();
		same.slice(2).should.eql(same.slice(2).map(function () { return true; }));
		Array.from(b.values).should.not.eql(Array.from(a.values));
	});
});

// ---- test (b): the software reference of the ray caster's rule, along rays ----
var bvhOf = function (vertices, indices) {
	var m = new lib.TriMesh();
	for (var i = 0; i < vertices.length; i += 3) m.addVertex([vertices[i], vertices[i + 1], vertices[i + 2]]);
	for (i = 0; i < indices.length; i += 3) m.addTriangle(indices[i], indices[i + 1], indices[i + 2]);
	return new lib.MeshBVH(m);
};

describe('a preview draws each operand in its material\'s colour (#614)', function () {
	it('gives each leaf the colour the exact part\'s looks give the faces that leaf makes: copper handles, a glazed body, a cavity in the sample\'s raw stoneware @slow', function () {
		var doc = fixture('editor/samples/art-nouveau-vase.graph.json');
		doc.nodes.copper = { type : 'look/material', in : { of : '@handles', color : '#B87333', roughness : 0.3, metalness : 1, clearcoat : 0, grain : 0 } };
		doc.nodes.glaze = { type : 'look/material', in : { of : '@body', color : '#2e7d6b', roughness : 0.2, metalness : 0, clearcoat : 0.8, grain : 0 } };
		doc.nodes.withHandles.in = { a : '@glaze', b : '@copper' };
		var g = new lib.Graph(), tree = g.previewTree(doc), r = g.evaluate(doc);
		should(tree.unsupported).equal(undefined);
		// each exact face's colour: the last look over it (a later one covers an earlier one), none when no material does
		var colour = r.faceNames.map(function () { return null; });
		r.looks.filter(function (l) { return l.kind == 'material'; }).forEach(function (l) { l.faces.forEach(function (f) { colour[f] = String(l.values.color).toLowerCase(); }); });
		// the faces a leaf makes: those whose name starts with the leaf's path
		var seen = {};
		tree.leaves.forEach(function (leaf) {
			var mine = r.faceNames.map(function (n, i) { return n.indexOf(leaf.name + '.') == 0 ? i : -1; }).filter(function (i) { return i >= 0; });
			mine.length.should.be.above(0, leaf.name + ' makes faces of the part');
			var own = leaf.look && leaf.look.material ? leaf.look.material.color : null;
			mine.forEach(function (f) { should(own).equal(colour[f], leaf.name + ': ' + r.faceNames[f]); });
			seen[leaf.name] = own;
		});
		// the cavity keeps the sample's own stoneware (its look "inside", read from the document, not retyped)
		seen.should.eql({ body : '#2e7d6b', handle : '#b87333', 'handle2/handle' : '#b87333', 'cavity/cavityShape' : doc.nodes.inside.in.color.toLowerCase() });
	});
});

describe('the crossings a preview keeps are the part\'s boundary (#497)', function () {
	this.timeout(budget(600000));

	// The software reference of the ray caster (`PreviewPlans.plan` with `trace`, the editor's preview): along a ray, every
	// crossing of every operand's surface, and the nearest one the part's rule keeps (`PreviewPlans.kept`, read from the
	// plan's own numbers, as the shader's `previewKept`). An operand's crossings are found where its formula's membership
	// changes along the ray (`memberOf`, the plan's rows and packed values): each crossing of the operand's exact solid,
	// placed as the tree places it, read through the solid's own tessellation, seeds a bisection of the formula's
	// membership in a bracket round it, which ends on the formula's surface.
	//
	// How far apart the two first crossings may be along a ray, in mm. The preview's side is the formulas' surfaces; the
	// exact part is read through the Boolean result's own mesh (96 sides round a bore of radius 2.25 to 4.2: a sagitta of
	// 0.0012 to 0.0023; arcs within 0.01). Two surfaces 0.01 apart are crossed 0.01 / cos(a) apart by a ray at the angle a
	// from their normal: 0.05 allows rays up to 78 degrees off the normal, and the rays that graze more are counted and
	// bounded apart.
	var TOL = 0.05;
	// How far past a crossing the search for the ray's next crossing of the same mesh starts, in mm: far enough not to find
	// the same triangle again (a crossing's distance is known to about 1e-13 at these sizes), and far less than the
	// thinnest thing the ray can cross twice (an operand's tessellation, coarser than a display mesh, is still no thinner
	// than 0.001 mm anywhere).
	var STEP = 1e-9;
	// The brackets tried round a seed, in mm along the ray, smallest first: the operand's tessellation is within about 0.02
	// of its surface (24 sides round a bore: a sagitta of 0.019 at radius 2.25), crossed up to 25 times as far along a ray
	// that grazes it. The smallest bracket in which the membership differs at its two ends is bisected.
	var BRACKETS = [0.02, 0.1, 0.5];
	// Bisections of a bracket: 0.5 mm halved 40 times is 5e-13 mm, below the float32 numbers' own precision.
	var HALVINGS = 40;
	var SETTINGS = ['t2', 't5', 't8', 'rw2', 'L60'];

	SETTINGS.forEach(function (output, si) {
		it('at ' + output + ', the first crossing the ray caster keeps along each of 2,000 rays is the exact part\'s first crossing, on the same operand @slow', function () {
			var g = new lib.Graph(), doc = fixture(HOLES);
			var tree = g.previewTree(doc, { output : output }), plan = lib.PreviewPlans.plan(tree, { tolerance : 0.01, trace : true });
			should(plan.unsupported).equal(undefined);
			should(plan.trace).be.a.String();
			var r = g.evaluate(doc, { output : output });
			r.verdict.kind.should.not.equal('visual');
			// the exact part's boundary, by the operand each triangle comes from
			var res = r.result, by = tree.leaves.map(function () { return []; });
			res.mesh.triangles.forEach(function (t, k) { by[res.faces[res.faceOf[k]].solid].push(t[0], t[1], t[2]); });
			var flat = [];
			res.mesh.vertices.forEach(function (p) { flat.push(p[0], p[1], p[2]); });
			var exactOf = by.map(function (idx) { return idx.length == 0 ? null : bvhOf(flat, idx); });
			// each operand's exact solid, from the compiled graph's own feature (its expressions read at the graph's values),
			// placed by its leaf's map: the seeds of its crossings
			var compiled = lib.Graph.compile(doc, { output : output });
			var resolved = function (v) { return typeof v == 'number' ? v : lib.Expr.evaluate(v, tree.parameters); };
			var seeds = tree.leaves.map(function (l) {
				var ids = Object.keys(compiled.features).filter(function (k) { return l.name == k || l.name.endsWith('/' + k); });
				ids.length.should.equal(1, l.name + ': one feature');
				var m = lib.Model.primitive(compiled.features[ids[0]], resolved, function (p) { return p.map(resolved); }).tessellate(), flat = [], idx = [];
				m.vertices.forEach(function (q) { var p = lib.Canonical.apply(l.matrix, q); flat.push(p[0], p[1], p[2]); });
				m.triangles.forEach(function (t) { idx.push(t[0], t[1], t[2]); });
				return bvhOf(flat, idx);
			});
			var member = memberOf(tree, plan);
			// a seed's crossing on the formula's surface, or null when no bracket round it holds a change of membership
			var refine = function (j, from, d, t) {
				var at = function (u) { return member(j, V.add(from, V.mul(u, d))); };
				for (var w = 0; w < BRACKETS.length; w++) {
					var a = t - BRACKETS[w], b = t + BRACKETS[w], ia = at(a);
					if (ia == at(b)) continue;
					for (var h = 0; h < HALVINGS; h++) { var mid = (a + b) / 2; if (at(mid) == ia) a = mid; else b = mid; }
					return (a + b) / 2;
				}
				return null;
			};
			var bb = res.mesh.boundingBox(), c = V.mul(0.5, V.add(bb.min, bb.max)), R = V.dist(bb.min, bb.max);
			var rays = 2000, both = 0, agree = 0, operand = 0, missed = 0, far = [], worst = 0, crossings = 0, unrefined = 0;
			for (var k = 0; k < rays; k++) {
				var from = V.add(c, V.mul(R, V.normalized([jitter(si, k, 1) - 0.5, jitter(si, k, 2) - 0.5, jitter(si, k, 3) - 0.5])));
				var to = [0, 1, 2].map(function (i) { return bb.min[i] + (bb.max[i] - bb.min[i]) * jitter(si, k, 4 + i); });
				var d = V.normalized(V.sub(to, from));
				// the exact part's first crossing, and its operand
				var te = Infinity, oe = -1;
				exactOf.forEach(function (b, j) { if (b == null) return; var t = b.raycast(from, d); if (t < te) { te = t; oe = j; } });
				// the ray caster's: every crossing of every operand's formula, the nearest one the rule keeps
				var tp = Infinity, op = -1;
				seeds.forEach(function (b, j) {
					for (var t = b.raycast(from, d); t < Infinity && t < tp + BRACKETS[BRACKETS.length - 1]; t = b.raycast(from, d, t + STEP)) {
						crossings++;
						var u = refine(j, from, d, t);
						if (u == null) { unrefined++; continue; }
						if (u < tp && lib.PreviewPlans.kept(tree, plan, j, V.add(from, V.mul(u, d))) != 0) { tp = u; op = j; }
					}
				});
				if (te == Infinity && tp == Infinity) { missed++; continue; }
				both++;
				var gap = Math.abs(te - tp);
				if (gap <= TOL) { agree++; worst = Math.max(worst, gap); if (oe == op) operand++; } else far.push(gap);
			}
			console.log('      ' + output + ': ' + rays + ' rays, ' + missed + ' miss both, ' + agree + ' of ' + both + ' first crossings within ' + TOL + ' mm (largest ' + worst.toFixed(5) + '), '
				+ operand + ' of them on the same operand, ' + far.length + ' further apart; ' + unrefined + ' of ' + crossings + ' seeds with no change of the formula round them');
			both.should.be.above(rays / 10);
			// every crossing of an operand's solid is a crossing of its formula, but where a ray grazes it: at most 1 in 200
			unrefined.should.be.belowOrEqual(crossings / 200);
			// a ray that grazes a face or passes within a chord of an edge may meet one surface and miss the other: at most 1 in 200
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
