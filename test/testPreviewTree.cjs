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
// BOUNDARY, in mm: a point nearer than this to the exact boundary is not counted (the issue's "except within 1e-9 of its
// boundary": there the two sides differ by rounding alone). TIE, in mm: two faces whose closest points are within this of
// each other's distance are taken as equally near (the closest point is on the edge they share, found from either face
// to Newton's precision), and the rule of the edges above decides.
var BOUNDARY = 1e-9, TIE = 1e-9;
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
	return V.dist(p, qa) <= V.dist(p, qb) ? { uv : uv, q : qa } : { uv : k, q : qb };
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
			// the exact operand: the solid Model builds for the feature (its private builder, called as `evaluate` calls it)
			if (c.feature != null) solid = lib.Model.primitive(c.feature, num, point);
			var reference = exact(solid, shape);
			var counted = 0, inside = 0, wrong = [];
			pointsFor(shape, 100 + ci).forEach(function (p) {
				var e = reference(p);
				if (e.distance < BOUNDARY) return;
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

	// #618, phase 1: a leaf with no formula is built alone, through the model's cache, and placed by its matrix
	describe('with build, a leaf with no formula is the feature built alone (#618)', function () {
		// a plate less a rounded block moved into it, and a sphere on top: the round and the sphere have no formula
		var part = function (dx) {
			return { version : 1, output : 'd', machine : 'fdm', features : {
				plate : { type : 'box', min : [0, 0, 0], max : [40, 30, 10] },
				block : { type : 'box', min : [0, 0, 0], max : [12, 8, 20] },
				r : { type : 'round', of : 'block', rules : [ { edges : '*', radius : 2 } ] },
				t : { type : 'transform', of : 'r', translate : [dx, 11, -5] },
				s : { type : 'primitive', shape : 'sphere', values : { radius : 6 } },
				ts : { type : 'transform', of : 's', translate : [30, 15, 10] },
				u : { type : 'union', of : ['plate', 'ts'] },
				d : { type : 'difference', from : 'u', minus : ['t'] } } };
		};
		// (each mesh searched through its own bounding volumes, `MeshBVH`, which casts the same three rays as `TriMesh.containsPoint`)
		var bvhs = new Map();
		var bvh = function (mesh) { if (!bvhs.has(mesh)) bvhs.set(mesh, new lib.MeshBVH(mesh)); return bvhs.get(mesh); };
		var insideLeaf = function (l, p) {
			var q = lib.Canonical.apply(lib.Canonical.inverse(l.matrix), p);
			return l.built != null ? bvh(l.built.result.mesh).contains(q) : lib.Canonical.inside(l.shape, q);
		};

		it('refuses nothing, keeps the formulas, and each built leaf is the feature\'s own result: closed, manifold, the volume of the feature built alone', function () {
			var m = new lib.Model(), tree = m.previewTree(part(6), { build : true });
			should(tree.unsupported).equal(undefined);
			tree.leaves.map(function (l) { return l.name + (l.built != null ? ' (built)' : ''); }).should.eql(['plate', 'ts/s (built)', 't/r (built)']);
			// without the option the same part still gives no preview, and names the first leaf with no formula
			m.previewTree(part(6)).feature.should.equal('s');
			// and a graph's preview passes the option on
			new lib.Graph().previewTree(part(6), {}, { build : true }).leaves.length.should.equal(3);
			var alone = { r : new lib.Model().evaluate(Object.assign(part(6), { output : 'r', machine : undefined })),
			              s : new lib.Model().evaluate(Object.assign(part(6), { output : 's', machine : undefined })) };
			tree.leaves.filter(function (l) { return l.built != null; }).forEach(function (l) {
				var mesh = l.built.result.mesh;
				mesh.checkClosedManifold().closedManifold.should.equal(true, l.name + ' is a closed 2-manifold');
				l.built.result.report.volume.should.be.approximately(alone[l.feature].result.report.volume, 1e-9 * alone[l.feature].result.report.volume);
				l.built.result.faces.length.should.equal(alone[l.feature].result.faces.length);
			});
			// the matrices are the transforms above each leaf
			tree.leaves[2].matrix.map(function (row) { return row[3]; }).should.eql([6, 11, -5]);
			tree.leaves[1].matrix.map(function (row) { return row[3]; }).should.eql([30, 15, 10]);
		});

		var classify = function (doc, box) {
			var m = new lib.Model(), tree = m.previewTree(doc, { build : true }), whole = bvh(new lib.Model().evaluate(doc).result.mesh);
			var exact = { containsPoint : function (p) { return whole.contains(p); } };
			// NEAR, in mm: more than the meshes' chords stray from the exact faces (the radius-2 round's chords stray about
			// 0.02), so that a point counted is on the same side of every mesh
			var NEAR = 0.1;
			var near = function (p, b) {
				return [0, 1, 2].some(function (ax) { return [-NEAR, NEAR].some(function (d) { var q = p.slice(); q[ax] += d; return exact.containsPoint(q) != b; }); });
			};
			var wrong = [], counted = 0, inside = 0, skipped = 0, N = 24;
			for (var i = 0; i < N; i++) for (var j = 0; j < N; j++) for (var k = 0; k < N; k++) {
				// a grid over the part's box, its steps not multiples of any of its sizes (no point on a face)
				var p = [0, 1, 2].map(function (a) { return box[0][a] + (box[1][a] - box[0][a]) * ([i, j, k][a] + [0.37, 0.41, 0.43][a]) / N; });
				var b = exact.containsPoint(p);
				// both sides are meshes, each within its chords of the exact faces: a point whose side changes within NEAR
				// of it along an axis is too near the boundary to tell, and is not counted
				if (near(p, b)) { skipped++; continue; }
				var bits = tree.leaves.map(function (l) { return insideLeaf(l, p); });
				var a = lib.Canonical.evaluate(tree.form, bits);
				counted++; if (b) inside++;
				if (a != b) wrong.push(p);
			}
			console.log('      ' + counted + ' points (' + skipped + ' within ' + NEAR + ' mm of the boundary left out), ' + inside + ' inside the built part, ' + wrong.length + ' classified differently');
			skipped.should.be.below(counted / 10);
			wrong.should.eql([]);
			return inside;
		};
		it('the expression over the placed leaves classifies points as the built part does @slow', function () {
			classify(part(6), [[-1, -1, -6], [44, 32, 17]]).should.be.above(2000);
		});
		it('an output that is a moved round (lifted over its transform when prepared) is the whole part, where the built part is', function () {
			var doc = { version : 1, output : 't', features : {
				block : { type : 'box', min : [0, 0, 0], max : [12, 8, 20] },
				r : { type : 'round', of : 'block', rules : [ { edges : '*', radius : 2 } ] },
				t : { type : 'transform', of : 'r', translate : [100, 0, 0] } } };
			var tree = new lib.Model().previewTree(doc, { build : true });
			tree.leaves.length.should.equal(1);
			classify(doc, [[99, -1, -1], [113, 9, 21]]).should.be.above(1000);
		});
		it('a lattice is still refused: its result is the solid it fills, not the lattice', function () {
			var doc = { version : 1, output : 'l', features : { b : { type : 'box', min : [0, 0, 0], max : [20, 20, 20] },
				l : { type : 'lattice', of : 'b', pattern : 'gyroid', cell : 10, wall : 1 } } };
			var tree = new lib.Model().previewTree(doc, { build : true });
			tree.feature.should.equal('l'); tree.unsupported.should.match(/lattice/);
		});

		it('a leaf that only moves gets a new matrix and is not rebuilt @slow', function () {
			var m = new lib.Model();
			m.previewTree(part(6), { build : true });
			var moved = m.previewTree(part(20), { build : true });
			var r = moved.leaves.filter(function (l) { return l.feature == 'r'; })[0];
			r.matrix.map(function (row) { return row[3]; }).should.eql([20, 11, -5]);
			Object.keys(r.built.features).forEach(function (id) { r.built.features[id].built.should.equal(false, id + ' came from the cache'); });
			// and the exact part built after it is the one built without any preview
			new lib.Model().evaluate(part(20)).result.report.volume.should.be.approximately(m.evaluate(part(20)).result.report.volume, 1e-9);
		});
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
		var tree = new lib.Model().previewTree(doc), plan = lib.PreviewPlans.plan(tree, { tolerance : 0.001 });
		should(tree.unsupported).equal(undefined);
		tree.leaves.map(function (x) { return x.name; }).should.eql(['out/b', 'out/tc/c', 'out/tk/k', 'out/tl/l']);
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
		var back = {}, refs = {}, dets = [];
		Object.keys(features).forEach(function (id) {
			var f = features[id];
			if (f.type == 'transform') {
				var M = lib.Model.matrix(f, num, point);
				dets.push(M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]));
				back[id] = invert(M);
			} else if (f.type != 'difference') {
				var leaf = tree.leaves.filter(function (x) { return x.name.split('/').pop() == id; })[0];
				refs[id] = boxed(lib.Model.primitive(f, num, point), exact(lib.Model.primitive(f, num, point), leaf.shape));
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
		// The formula's side, from the numbers the shader is given: the plan's rows bring the point to each formula's frame
		// and its packed values decide (in float32, as uniforms are).
		var starts = [], next = 0;
		tree.leaves.forEach(function (x) { starts.push(next); next += lib.Canonical.pack(x.shape).values.length; });
		var bits = function (p) {
			return tree.leaves.map(function (x, j) {
				var row = function (i) { return plan.rows[12 * j + 4 * i] * p[0] + plan.rows[12 * j + 4 * i + 1] * p[1] + plan.rows[12 * j + 4 * i + 2] * p[2] + plan.rows[12 * j + 4 * i + 3]; };
				return lib.Canonical.insidePacked(x.shape.kind, plan.values, starts[j], [row(0), row(1), row(2)]);
			});
		};
		// The points: 300 near each operand's placed display mesh (moved off it by 1e-4 to 0.1 mm either way: the plan's
		// numbers are float32, about 1e-6 mm at these sizes, and the display mesh is within 0.001 of the surface), and
		// 1,200 through the part's box grown by a fifth.
		var NEAR = 300, SPREAD = 1200, pts = [], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
		plan.leaves.forEach(function (leaf, j) {
			var v = lib.PreviewPlans.vertices(leaf), idx = leaf.mesh.indices;
			for (var i = 0; i < v.length; i++) { lo[i % 3] = Math.min(lo[i % 3], v[i]); hi[i % 3] = Math.max(hi[i % 3], v[i]); }
			for (var k = 0; k < NEAR; k++) {
				var t = Math.floor(jitter(700 + j, k, 10) * idx.length / 3), a = jitter(700 + j, k, 11), b = jitter(700 + j, k, 12);
				if (a + b > 1) { a = 1 - a; b = 1 - b; }
				var dir = V.normalized([jitter(700 + j, k, 13) - 0.5, jitter(700 + j, k, 14) - 0.5, jitter(700 + j, k, 15) - 0.5]);
				var step = Math.pow(10, -4 + 3 * jitter(700 + j, k, 16)) * (jitter(700 + j, k, 17) < 0.5 ? -1 : 1);
				pts.push([0, 1, 2].map(function (c) {
					var A = v[3 * idx[3 * t] + c], B = v[3 * idx[3 * t + 1] + c], C = v[3 * idx[3 * t + 2] + c];
					return A + a * (B - A) + b * (C - A) + step * dir[c];
				}));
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
	// How far past a crossing the search for the ray's next crossing of the same mesh starts, in mm: far enough not to find
	// the same triangle again (a crossing's distance is known to about 1e-13 at these sizes), and far less than the
	// thinnest thing the ray can cross twice (a display mesh's chord error, 0.001 mm).
	var STEP = 1e-9;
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
					for (var t = b.raycast(from, d); t < tp; t = b.raycast(from, d, t + STEP)) {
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
