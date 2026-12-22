var should = require('should');
var verb = require('../dist/index.js');
var slabs = require('../dist/solid/SurfaceSlab.js');
var Primitives = verb.Primitives, BrepBoolean = verb.BrepBoolean, SurfaceIntersect = verb.SurfaceIntersect, Eval = verb.Eval, Vec = verb.Vec;

// The slab that holds a face (offSlab, #706): a point more than eps outside it is off the face, known without
// projecting it. The batten bracket's edit was 23.5% slower because the active zones projected some 34000 points an
// edit onto flat faces they stand well off.

var EPS = 1e-6;
function distance(s, p) {
	var uv = SurfaceIntersect.project(s, p);
	return Vec.dist(Eval.rationalSurfacePoint(s, uv[0], uv[1]), p);
}
function prism(n, r, h, turn) {
	var pts = [];
	for (var i = 0; i < n; i++) pts.push([ r * Math.cos(turn + 2 * Math.PI * i / n), r * Math.sin(turn + 2 * Math.PI * i / n) ]);
	return Primitives.prism(verb.Profiles.polygon(pts), h);
}

describe('SurfaceSlab: the slab that holds a face (#706)', function () {

	it('never rules out a point of the face, and a point it rules out is farther than eps from the face', function () {
		var solids = { prism : prism(5, 7, 4, 0.3), cylinder : Primitives.cylinder(3, 5), sphere : Primitives.sphere(4), torus : Primitives.torus(5, 2) };
		Object.keys(solids).forEach(function (name) {
			var out = 0;
			solids[name].faces.forEach(function (f) {
				var s = f.surface, d = SurfaceIntersect.domain(s), i, j, k;
				for (i = 0; i <= 8; i++) for (j = 0; j <= 8; j++) {
					var p = Eval.rationalSurfacePoint(s, d[0] + (d[1] - d[0]) * i / 8, d[2] + (d[3] - d[2]) * j / 8);
					slabs.offSlab(f.surface, p, 1e-12).should.be.false(name + ': a point of the face');
				}
				for (i = 0; i <= 4; i++) for (j = 0; j <= 4; j++) for (k = 0; k <= 4; k++) {
					var q = [ -8 + 4 * i + 0.1, -8 + 4 * j + 0.2, -8 + 4 * k + 0.3 ];
					if (!slabs.offSlab(f.surface, q, EPS)) continue;
					out++;
					distance(s, q).should.be.above(EPS, name + ': a point ruled out');
				}
			});
			out.should.be.above(0, name);
		});
	});

	it('is as thin as rounding on a flat face, whichever way it slants', function () {
		// a point 1e-10 off the face's plane, on either side, is ruled out at a tolerance of 1e-12
		prism(7, 10, 4, 0.2).faces.forEach(function (f) {
			var s = f.surface, d = SurfaceIntersect.domain(s);
			var D = Eval.rationalSurfaceDerivatives(s, 0.6 * d[0] + 0.4 * d[1], 0.6 * d[2] + 0.4 * d[3], 1), n = Vec.normalized(Vec.cross(D[1][0], D[0][1]));
			[ -1e-10, 1e-10 ].forEach(function (h) { slabs.offSlab(s, Vec.add(D[0][0], Vec.mul(h, n)), 1e-12).should.be.true(); });
		});
	});

	it('a Boolean of 18 operands projects no point onto a flat face it stands off', function () {
		// a prism with slanted sides and a box flush with it on z = 0, and 16 boxes far away: past 16 operands the expression has no
		// truth table (#556)
		var solids = [ prism(5, 7, 4, 0.3), verb.BrepSolid.box([ -1.7, -3, 0 ], [ 6.3, 3, 3 ]) ], i;
		for (i = 0; i < 16; i++) solids.push(verb.BrepSolid.box([ 20 + 3 * i, 0, 0 ], [ 21 + 3 * i, 1, 1 ], 1));
		var asked = 0, project = SurfaceIntersect.project, onFace = BrepBoolean.onFace, face = null, projected = 0, off = 0;
		SurfaceIntersect.project = function (s, p) {
			if (face != null) {
				// every face here is flat: how far p is from its plane, from the surface at the middle of its domain
				var d = SurfaceIntersect.domain(s), D = Eval.rationalSurfaceDerivatives(s, 0.6 * d[0] + 0.4 * d[1], 0.6 * d[2] + 0.4 * d[3], 1);
				projected++;
				if (Math.abs(Vec.dot(Vec.normalized(Vec.cross(D[1][0], D[0][1])), Vec.sub(p, D[0][0]))) > 1e-3) off++;
			}
			return project.apply(SurfaceIntersect, arguments);
		};
		BrepBoolean.onFace = function (g) { face = g; try { return onFace.apply(BrepBoolean, arguments); } finally { face = null; } };
		try { var r = BrepBoolean.evaluate(solids, function (x) { asked++; return x.some(Boolean); }); }
		finally { SurfaceIntersect.project = project; BrepBoolean.onFace = onFace; }
		projected.should.be.above(500);
		off.should.equal(0, 'points projected onto a flat face from off its plane');
		// each question about the operands is asked of the expression once (4580 evaluations before, 382 since)
		asked.should.be.below(1000);
		// and the solid is the prism's and the box's union, and the 16 boxes
		r.report.manifold.closedManifold.should.be.true();
		var two = BrepBoolean.union(solids.slice(0, 2)).report.volume;
		r.report.volume.should.be.approximately(two + 16, 1e-9 * two);
	});

	it('the sides of a face that lie on another are found without projecting the points off it', function () {
		// a slanted side of a prism, against the prism's other faces (two of them sides, each sharing one edge with it) and
		// a small box in the empty corner of the slanted side's bounding box
		var solid = prism(5, 7, 4, 0.3), b = solid.faces[0].surface, box = SurfaceIntersect.box(b, 0);
		var others = solid.faces.slice(1, 5).map(function (f) { return f.surface; });
		var d = SurfaceIntersect.domain(b), D = Eval.rationalSurfaceDerivatives(b, (d[0] + d[1]) / 2, (d[2] + d[3]) / 2, 1);
		var n = Vec.normalized(Vec.cross(D[1][0], D[0][1])), height = function (p) { return Math.abs(Vec.dot(n, Vec.sub(p, D[0][0]))); };
		// the corner (x, y) of the bounding box farthest from the side's plane, and a box from it a tenth of the way in
		var corners = [ [ box.min[0], box.min[1] ], [ box.min[0], box.max[1] ], [ box.max[0], box.min[1] ], [ box.max[0], box.max[1] ] ];
		var c = corners.sort(function (p, q) { return height([ q[0], q[1], 2 ]) - height([ p[0], p[1], 2 ]); })[0];
		var e = [ 0.1 * (box.min[0] + box.max[0]) + 0.8 * c[0], 0.1 * (box.min[1] + box.max[1]) + 0.8 * c[1] ];
		var small = verb.BrepSolid.box([ Math.min(c[0], e[0]), Math.min(c[1], e[1]), 1 ], [ Math.max(c[0], e[0]), Math.max(c[1], e[1]), 2 ]);
		var off = 0, project = SurfaceIntersect.project;
		SurfaceIntersect.project = function (s, p) { if (s === b && height(p) > 1e-6) off++; return project.apply(SurfaceIntersect, arguments); };
		var sides = function (s) { return SurfaceIntersect.sidesOn({ surface : s }, { surface : b }, 0.5, 1e-6); };
		try { var shared = others.map(sides), none = small.faces.map(function (f) { return sides(f.surface); }); }
		finally { SurfaceIntersect.project = project; }
		shared.map(function (x) { return x.length; }).sort().should.eql([ 0, 0, 1, 1 ]);
		shared.forEach(function (x) { x.forEach(function (r) { r.c.points.forEach(function (p) { height(p).should.be.below(1e-9); }); }); });
		none.forEach(function (x) { x.length.should.equal(0); });
		off.should.equal(0, 'points projected onto the side from off its plane');
	});
});
