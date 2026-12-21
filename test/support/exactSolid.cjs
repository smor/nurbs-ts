var should = require('should');
var lib = require('../../dist/index.js');
var V = lib.Vec;

// The exact side of a point against a solid's own NURBS faces, shared by test/testPreviewTree.cjs (#497) and
// test/testRayShapes.cjs (#650): what a shape's formula is held to.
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
// a descent from uv to the face's point nearest p: Gauss-Newton steps, each halved until it brings the point nearer (a full
// step can run past a pole and stay there), clamped to the face's domain
var descend = function (f, g, p, uv) {
	uv = uv.slice();
	for (var it = 0; it < 40; it++) {
		var D = lib.Eval.rationalSurfaceDerivatives(f.surface, uv[0], uv[1], 1), r = V.sub(p, D[0][0]), Su = D[1][0], Sv = D[0][1];
		var a = V.dot(Su, Su), b = V.dot(Su, Sv), c = V.dot(Sv, Sv), e = V.dot(Su, r), h = V.dot(Sv, r), det = a * c - b * b;
		var du, dv;
		if (Math.abs(det) > 1e-14 * (a * c + 1e-300)) { du = (e * c - h * b) / det; dv = (a * h - b * e) / det; }
		else { du = a > 1e-300 ? e / a : 0; dv = c > 1e-300 ? h / c : 0; }
		// held at a border by the step: Newton's step along the edge, with the curvature's term (Gauss-Newton's step alone
		// swings across the nearest point of an edge seen from far, as a circle seen from 13 mm off a radius of 16 is)
		var outU = (uv[0] == g.u[0] && du < 0) || (uv[0] == g.u[1] && du > 0), outV = (uv[1] == g.v[0] && dv < 0) || (uv[1] == g.v[1] && dv > 0);
		if (outU != outV) {
			var D2 = lib.Eval.rationalSurfaceDerivatives(f.surface, uv[0], uv[1], 2), S2 = outU ? D2[0][2] : D2[2][0], S1 = outU ? Sv : Su;
			var curv = V.dot(S1, S1) - V.dot(r, S2), step = curv > 1e-300 ? V.dot(S1, r) / curv : 0;
			du = outU ? 0 : step; dv = outU ? step : 0;
		}
		var now = V.dot(r, r), next = null;
		for (var half = 0, w = 1; half < 30 && next == null; half++, w /= 2) {
			var nu = Math.min(g.u[1], Math.max(g.u[0], uv[0] + w * du)), nv = Math.min(g.v[1], Math.max(g.v[0], uv[1] + w * dv));
			if (V.distSquared(lib.Eval.rationalSurfacePoint(f.surface, nu, nv), p) < now) next = [nu, nv];
		}
		if (next == null) break;
		uv = next;
	}
	return { uv : uv, q : lib.Eval.rationalSurfacePoint(f.surface, uv[0], uv[1]) };
};
// The closest point of a face to p: descents of the test's own started at the nearest of a grid of the face's points and
// at the nearest grid point on each of the domain's four borders (where the nearest point is on an edge of the face, a
// descent from inside can stop at a stationary point inside, and the edge's other face would then decide alone, from its
// side); the nearest of them. With `kernel`, also the kernel's Newton search (Analyze.rationalSurfaceClosestParam, which
// can stop at a far stationary point, on the other side of a cylinder, but finds now and then a nearer point than the
// descents), at a cost: the jug's 4,000 points took 155 s with it on every face.
var closest = function (f, p, kernel) {
	var g = gridOf(f), best = g.pts[0], bd = Infinity, rims = [null, null, null, null], rd = [Infinity, Infinity, Infinity, Infinity];
	g.pts.forEach(function (x) {
		var d = V.distSquared(x.q, p);
		if (d < bd) { bd = d; best = x; }
		[x.uv[0] == g.u[0], x.uv[0] == g.u[1], x.uv[1] == g.v[0], x.uv[1] == g.v[1]].forEach(function (on, k) { if (on && d < rd[k]) { rd[k] = d; rims[k] = x; } });
	});
	var found = [descend(f, g, p, best.uv)];
	rims.forEach(function (x) { if (x != null && x != best) found.push(descend(f, g, p, x.uv)); });
	if (kernel) {
		var k = lib.Analyze.rationalSurfaceClosestParam(f.surface, p);
		found.push({ uv : k, q : lib.Eval.rationalSurfacePoint(f.surface, k[0], k[1]) });
	}
	var x = found.reduce(function (a, b) { return V.dist(p, b.q) < V.dist(p, a.q) ? b : a; });
	return { uv : x.uv, q : x.q };
};
// The nearest face decides (above). The kernel's search (94 ms a point on the jug, five faces each searched) is called
// only on every face when the nearest lies within KERNEL_NEAR of the point, a few TIE past BOUNDARY, where a point is
// counted at all. What was measured, over every case of testRayShapes.cjs and testPreviewTree.cjs (about 102,000 points,
// #650, phase 3's review): the kernel found a point nearer than the descents' on up to 8 % of a face's searches, by at
// most 0.79 mm; with the kernel dropped altogether, or kept only for the faces within 1 mm of the nearest, 0 points
// changed side. That is a measurement on these cases, not a proof for every solid. Calling the kernel where the descents
// of a face end apart saved nothing: the descents from the borders end on the border, apart from the inner one, on most
// faces.
var KERNEL_NEAR = 4 * TIE;
var nearest = function (faces, p) {
	var xs = faces.map(function (f) { return closest(f, p, false); });
	var d0 = Math.min.apply(null, xs.map(function (x) { return V.dist(p, x.q); }));
	if (d0 <= KERNEL_NEAR) xs = faces.map(function (f) { return closest(f, p, true); });
	var all = xs.map(function (x, i) { return { d : V.dist(p, x.q), s : signed(faces[i], x.uv, V.sub(p, x.q)) }; });
	var d = Math.min.apply(null, all.map(function (x) { return x.d; }));
	var tied = all.filter(function (x) { return x.d <= d + TIE; });
	var best = tied.reduce(function (a, b) { return Math.abs(b.s) > Math.abs(a.s) ? b : a; });
	return { inside : best.s < 0, distance : d };
};
// a solid's containment and distance to its boundary. A straight extrusion (a "prism" or an "extrusion" shape: side
// faces between flat caps) is decided across its sides at mid height, where the closest point of a side is at the
// point's own height, and between the planes of its caps, read from the caps' own surfaces. Its caps are the faces named
// as the shape names them ("bottom" and "top" unless it says otherwise), or those names followed by ".k" where a cap is
// split in several faces (a profile of several loops). Any other shape: the nearest of all its faces.
var exact = function (solid, shape) {
	if (shape.kind != 'prism' && shape.kind != 'extrusion') return function (p) { return nearest(solid.faces, p); };
	var names = shape.caps != null ? shape.caps : ['bottom', 'top'];
	var isCap = function (f) { return names.some(function (n) { return f.name == n || f.name.indexOf(n + '.') == 0; }); };
	var caps = solid.faces.filter(isCap);
	caps.length.should.be.aboveOrEqual(2);
	var sides = solid.faces.filter(function (f) { return !isCap(f); });
	var heights = caps.map(function (f) { var ku = f.surface.knotsU, kv = f.surface.knotsV; return lib.Eval.rationalSurfacePoint(f.surface, (ku[0] + ku[ku.length - 1]) / 2, (kv[0] + kv[kv.length - 1]) / 2)[2]; });
	var z = [Math.min.apply(null, heights), Math.max.apply(null, heights)];
	return function (p) {
		var across = nearest(sides, [p[0], p[1], (z[0] + z[1]) / 2]);
		return { inside : across.inside && p[2] > z[0] && p[2] < z[1], distance : Math.min(across.distance, Math.abs(p[2] - z[0]), Math.abs(p[2] - z[1])) };
	};
};

module.exports = { BOUNDARY : BOUNDARY, TIE : TIE, nearest : nearest, closest : closest, exact : exact };
