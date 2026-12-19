var should = require('should');
var fs = require('fs');
var path = require('path');
var lib = require('../dist/index.js');
var GridDensity = lib.GridDensity, Make = lib.Make, Eval = lib.Eval, Graph = lib.Graph, ShellBuilder = lib.ShellBuilder;
var budget = require('./support/budget.cjs');

// The proven grid density of a rational Bézier patch (#251): Zheng and Sederberg's bound (ACM TOG 19(1), 2000) and
// ETER's half pixel in object space (ACM TOG 42(4), 2023). The distances are measured on the real surface, evaluated
// by `Eval` on the NURBS surface the patches came from, never on the patches themselves.

var PI = Math.PI;

// The closest point of the triangle a, b, c to p: the nearest of the closest point of its plane region (Ericson,
// Real-Time Collision Detection, 2005, section 5.1.5) and the closest points of its three sides. Every candidate lies
// on the triangle, so the distance found is never below the true one, and the sides cover the slivers (two corners a
// rounding apart at a sphere's pole) where Ericson's barycentric steps lose their digits.
function closestOnTriangle(p, a, b, c) {
	var sub = function (x, y) { return [x[0] - y[0], x[1] - y[1], x[2] - y[2]]; }, dot = function (x, y) { return x[0] * y[0] + x[1] * y[1] + x[2] * y[2]; };
	var onSide = function (e0, e1) {
		var d = sub(e1, e0), dd = dot(d, d), t = dd > 0 ? Math.max(0, Math.min(1, dot(sub(p, e0), d) / dd)) : 0;
		return [e0[0] + d[0] * t, e0[1] + d[1] * t, e0[2] + d[2] * t];
	};
	var cands = [onSide(a, b), onSide(b, c), onSide(c, a)];
	var ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), bp = sub(p, b), cp = sub(p, c);
	var d1 = dot(ab, ap), d2 = dot(ac, ap), d3 = dot(ab, bp), d4 = dot(ac, bp), d5 = dot(ab, cp), d6 = dot(ac, cp);
	var va = d3 * d6 - d5 * d4, vb = d5 * d2 - d1 * d6, vc = d1 * d4 - d3 * d2;
	// inside the triangle's region of its plane: the foot of p
	if (va > 0 && vb > 0 && vc > 0) {
		var den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
		cands.push([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
	}
	var best = cands[0], bd = Infinity;
	cands.forEach(function (q) { var d = sub(p, q), dd = dot(d, d); if (dd < bd) { bd = dd; best = q; } });
	return best;
}

// Walks a patch's grid, each cell cut into two right triangles, and calls visit(s, t, uv) for the samples of each
// triangle: s the surface's point over the sample (evaluated by `Eval` on the NURBS surface the patch came from), t
// the triangle's point at the same barycentric place, with the triangle's corners and the sample's surface (u, v).
// Each triangle is sampled at the barycentric grid of n steps a side.
function walk(surface, patch, grid, n, visit) {
	var U = function (x) { return patch.u0 + (patch.u1 - patch.u0) * x; }, V = function (x) { return patch.v0 + (patch.v1 - patch.v0) * x; };
	for (var i = 0; i < grid.nu; i++) for (var j = 0; j < grid.nv; j++) {
		var uv = [[i / grid.nu, j / grid.nv], [(i + 1) / grid.nu, j / grid.nv], [(i + 1) / grid.nu, (j + 1) / grid.nv], [i / grid.nu, (j + 1) / grid.nv]];
		var c = uv.map(function (q) { return Eval.rationalSurfacePoint(surface, U(q[0]), V(q[1])); });
		[[0, 1, 2], [0, 2, 3]].forEach(function (t) {
			var tri = [c[t[0]], c[t[1]], c[t[2]]];
			for (var a = 0; a <= n; a++) for (var b = 0; a + b <= n; b++) {
				var l = [a / n, b / n, 1 - (a + b) / n];
				var u = l[0] * uv[t[0]][0] + l[1] * uv[t[1]][0] + l[2] * uv[t[2]][0], v = l[0] * uv[t[0]][1] + l[1] * uv[t[1]][1] + l[2] * uv[t[2]][1];
				var sp = Eval.rationalSurfacePoint(surface, U(u), V(v));
				var tp = [0, 1, 2].map(function (k) { return l[0] * tri[0][k] + l[1] * tri[1][k] + l[2] * tri[2][k]; });
				visit(sp, tp, tri, [U(u), V(v)]);
			}
		});
	}
}

var dist = function (x, y) { return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };

// The distance between a patch's grid triangles and the surface, both ways, which is what the bound bounds:
// - from the surface to its triangle: each surface sample against the closest point of its triangle (exact), at the
//   1,081 points of a barycentric grid of 45 steps a side per triangle (more than 32 x 32);
// - from the triangle to the surface: each triangle sample against the surface point Newton's method finds from the
//   sample's (u, v) (`ShellBuilder.projector`), at the 91 points of 12 steps a side (each costs a projection); that
//   point is on the surface, so its distance is at least the true one.
function distances(surface, patch, grid, project) {
	var toTriangle = 0, toSurface = 0;
	walk(surface, patch, grid, 45, function (sp, tp, tri) {
		toTriangle = Math.max(toTriangle, dist(sp, closestOnTriangle(sp, tri[0], tri[1], tri[2])));
	});
	walk(surface, patch, grid, 12, function (sp, tp, tri, uv) {
		toSurface = Math.max(toSurface, dist(tp, project(tp, uv).p));
	});
	return { toTriangle : toTriangle, toSurface : toSurface };
}

// Every patch of a surface: the grid for eps keeps both distances within its proven error, which is at most eps, and
// that bound is not loose by more than 4 (the error over the largest distance from the surface to its triangles,
// reported with the largest distance over eps that the issue asks for). The error is the bound at the grid's own
// steps, so the ratio measures the bound, not the rounding up of the cells.
function checkSurface(name, surface, eps, report) {
	var patches = GridDensity.bezierPatches(surface), ratios = [], worst = 0, project = ShellBuilder.projector(surface);
	patches.forEach(function (p) {
		var g = GridDensity.spacing(p.surface, eps);
		(g.nu * g.nv).should.be.belowOrEqual(400, name + ': a test patch this coarse should need few cells');
		g.error.should.be.belowOrEqual(eps);
		var d = distances(surface, p, g, project);
		d.toTriangle.should.be.belowOrEqual(g.error, name + ' patch at u ' + p.u0 + ', v ' + p.v0 + ', surface to triangle');
		d.toSurface.should.be.belowOrEqual(g.error, name + ' patch at u ' + p.u0 + ', v ' + p.v0 + ', triangle to surface');
		worst = Math.max(worst, d.toTriangle, d.toSurface);
		// a patch flat enough for one cell has nothing to be loose about
		if (g.nu * g.nv > 1) ratios.push(g.error / d.toTriangle);
	});
	if (ratios.length > 0) {
		var loosest = Math.max.apply(null, ratios);
		report.push(name + ': ' + patches.length + ' patches, largest distance / eps ' + (worst / eps).toFixed(2) + ', proven error / largest distance at most ' + loosest.toFixed(2));
		loosest.should.be.belowOrEqual(4, name + ': the bound is loose by ' + loosest.toFixed(2));
	}
	return ratios;
}

describe("verb.eval.GridDensity", function () {
	this.timeout(budget(120000));

	it('splits a NURBS surface into rational Bézier patches that are the surface, span by span', function () {
		var torus = Make.revolvedSurface(Make.arc([5, 0, 0], [1, 0, 0], [0, 0, 1], 1, 0, 2 * PI), [0, 0, 0], [0, 0, 1], 2 * PI);
		var patches = GridDensity.bezierPatches(torus);
		// a full circle is 4 quadratic arcs: 4 x 4 spans
		patches.length.should.equal(16);
		patches.forEach(function (p) {
			p.surface.controlPoints.length.should.equal(3); p.surface.controlPoints[0].length.should.equal(3);
			for (var a = 0; a <= 8; a++) for (var b = 0; b <= 8; b++) {
				var u = p.u0 + (p.u1 - p.u0) * a / 8, v = p.v0 + (p.v1 - p.v0) * b / 8;
				var x = Eval.rationalSurfacePoint(p.surface, u, v), y = Eval.rationalSurfacePoint(torus, u, v);
				Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]).should.be.belowOrEqual(1e-12);
			}
		});
		// an unclamped surface is refused
		var bad = Make.fourPointSurface([0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], 1);
		bad.knotsU = [0, 0.5, 1.5, 2];
		(function () { GridDensity.bezierPatches(bad); }).should.throw(/clamped/);
		// an inner knot repeated past the degree would shift the slicing of the net: refused too
		var arc = Make.arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 1, 0, PI);
		var twice = Make.extrudedSurface([0, 0, 1], 1, arc);
		var deg = 'V', ks = twice.knotsV.slice(), inner = ks.filter(function (k) { return k > ks[0] && k < ks[ks.length - 1]; });
		inner.length.should.be.above(0);
		var refined = lib.Modify.surfaceKnotRefine(twice, [inner[0]], deg == 'V');
		(function () { GridDensity.bezierPatches(refined); }).should.throw(/more than the degree/);
	});

	it('one torus patch, quickly: its grid within the proven error of the surface both ways, the error within eps', function () {
		var torus = Make.revolvedSurface(Make.arc([5, 0, 0], [1, 0, 0], [0, 0, 1], 1, 0, 2 * PI), [0, 0, 0], [0, 0, 1], 2 * PI);
		var p = GridDensity.bezierPatches(torus)[5], g = GridDensity.spacing(p.surface, 0.2);
		(g.nu * g.nv).should.be.above(1);
		g.error.should.be.belowOrEqual(0.2);
		var d = distances(torus, p, g, ShellBuilder.projector(torus));
		d.toTriangle.should.be.belowOrEqual(g.error); d.toSurface.should.be.belowOrEqual(g.error);
		(g.error / d.toTriangle).should.be.belowOrEqual(4);
	});

	it('the primitives as rational NURBS: every grid triangle within eps of the surface, the bound within 4 of the truth @slow', function () {
		var report = [];
		var surfaces = {
			plane : Make.fourPointSurface([0, 0, 0], [4, 0, 0], [4, 3, 0], [0, 3, 0], 3),
			cylinder : Make.cylindricalSurface([0, 0, 1], [1, 0, 0], [0, 0, 0], 5, 3),
			sphere : Make.sphericalSurface([0, 0, 0], [0, 0, 1], [1, 0, 0], 3),
			cone : Make.conicalSurface([0, 0, 1], [1, 0, 0], [0, 0, 0], 5, 3),
			torus : Make.revolvedSurface(Make.arc([5, 0, 0], [1, 0, 0], [0, 0, 1], 1, 0, 2 * PI), [0, 0, 0], [0, 0, 1], 2 * PI) };
		Object.keys(surfaces).forEach(function (k) { checkSurface(k, surfaces[k], 0.05, report); });
		// a flat bilinear patch is its own triangles: one cell
		var g = GridDensity.spacing(GridDensity.bezierPatches(surfaces.plane)[0].surface, 1e-9);
		[g.nu, g.nv].should.eql([1, 1]);
		console.log('      ' + report.join('\n      '));
	});

	it('fixture B-reps, a box\'s fillets and every face of the tulip lamp: within eps, the bound within 4 @slow', function () {
		this.timeout(budget(400000));
		var report = [];
		var box = { version : 2, meta : { name : 'rounded box' }, nodes : {
			k : { type : 'primitive/box', in : { width : 20, depth : 14, height : 10 } },
			r : { type : 'finish/round', in : { of : '@k', radius : 3 } } }, outputs : { r : '@r' } };
		var shell = ShellBuilder.fromResult(new Graph().evaluate(box).result);
		var round = shell.faces.filter(function (f) { return f.surface.degreeU > 1 || f.surface.degreeV > 1; });
		round.length.should.be.above(0);
		round.forEach(function (f, i) { checkSurface('rounded box face ' + i, f.surface, 0.05, report); });
		var lamp = JSON.parse(fs.readFileSync(path.join(__dirname, '../test/fixtures/samples/tulip-lamp.graph.json'), 'utf8'));
		var ls = ShellBuilder.fromResult(new Graph().evaluate(lamp).result);
		ls.faces.forEach(function (f, i) { checkSurface('tulip lamp face ' + i, f.surface, 0.5, report); });
		console.log('      ' + report.join('\n      '));
	});

	it('half a pixel on screen: the grid for ETER\'s object-space eps projects within 0.5 px of the surface @slow', function () {
		// a camera at the origin looking down -z, 60° vertical field of view, 1280 x 720
		var W = 1280, H = 720, fy = 1 / Math.tan(PI / 6), fx = fy * H / W, view = { a : fx, b : fy, width : W, height : H };
		var px = function (p) { return [(fx * p[0] / -p[2] + 1) * W / 2, (fy * p[1] / -p[2] + 1) * H / 2]; };
		// a sphere of radius 3, 20 in front of the camera and off to one side
		var sphere = Make.sphericalSurface([4, -2, -20], [0, 0, 1], [1, 0, 0], 3), worst = 0, cells = 0, project = ShellBuilder.projector(sphere);
		GridDensity.bezierPatches(sphere).forEach(function (p) {
			// the patch's box from its control points (its hull holds the patch: the weights are positive)
			var pts = p.surface.controlPoints.flat().map(function (h) { return [h[0] / h[3], h[1] / h[3], h[2] / h[3]]; });
			var box = { min : [0, 1, 2].map(function (k) { return Math.min.apply(null, pts.map(function (q) { return q[k]; })); }),
				max : [0, 1, 2].map(function (k) { return Math.max.apply(null, pts.map(function (q) { return q[k]; })); }) };
			var eps = GridDensity.screenTolerance(box, view);
			eps.should.be.above(0);
			var g = GridDensity.spacing(p.surface, eps);
			cells += g.nu * g.nv;
			// each surface sample against the closest point of its triangle, and each triangle sample against the
			// surface point Newton's method finds from it: both on screen
			walk(sphere, p, g, 6, function (sp, tp, tri, uv) {
				var a = px(sp), b = px(closestOnTriangle(sp, tri[0], tri[1], tri[2]));
				var c = px(tp), d = px(project(tp, uv).p);
				worst = Math.max(worst, Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(c[0] - d[0], c[1] - d[1]));
			});
		});
		worst.should.be.belowOrEqual(0.5);
		// and the grid is not needlessly fine: the worst point is more than a twentieth of a pixel off
		worst.should.be.above(0.05);
		console.log('      sphere r 3 at 20: ' + cells + ' cells, worst ' + worst.toFixed(3) + ' px');
		// a box that reaches the camera's plane has no distance that is enough
		GridDensity.screenTolerance({ min : [-1, -1, -2], max : [1, 1, 0.5] }, view).should.equal(0);
	});
});
