// Shared by the shelf's specs (#650, slice 6: test/testRayShelf.cjs in Node, test/testRayDraw.cjs in Chrome): a
// revolution's volume by Pappus's theorem, the independent truth the volumes by rays are held to (never the part's reported
// volume, #612), and the pottery's shelf of pieces laid out from their exact boxes, as one tree and its plan.
var should = require('should');
var lib = require('../../dist/index.js');

// Gauss-Legendre nodes and weights on [-1, 1], 16 points (exact for polynomials of degree 31): A. N. Lowan, N. Davids and
// A. Levenson, "Table of the zeros of the Legendre polynomials of order 1-16 and the weight coefficients for Gauss'
// mechanical quadrature formula", Bulletin of the AMS 48, 1942. Computed here by Newton's method on P16.
var GAUSS = (function () {
	var n = 16, xs = [], ws = [];
	for (var i = 1; i <= n; i++) {
		var x = Math.cos(Math.PI * (i - 0.25) / (n + 0.5)), dp = 0;
		for (var it = 0; it < 100; it++) {
			var p0 = 1, p1 = x;
			for (var k = 2; k <= n; k++) { var p2 = ((2 * k - 1) * x * p1 - (k - 1) * p0) / k; p0 = p1; p1 = p2; }
			dp = n * (x * p1 - p0) / (x * x - 1);
			var dx = p1 / dp;
			x -= dx;
			if (Math.abs(dx) < 1e-16) break;
		}
		xs.push(x); ws.push(2 / ((1 - x * x) * dp * dp));
	}
	return { xs : xs, ws : ws };
})();

/**
 * The volume of a revolution leaf by Pappus's theorem in Green's form: the meridian region R (x the radius, y the height)
 * turned about the axis gives V = 2π ∬_R x dA = 2π |∮ x²/2 dy|, the boundary integral over each piece's curve by 16-point
 * Gauss-Legendre per knot span (the integrand is a rational function of low degree: the quadrature is exact to rounding).
 * A piece along the axis (x = 0) adds nothing, so a meridian from the axis to the axis is closed by it.
 */
var pappus = function (shape) {
	var sum = 0;
	shape.pieces.forEach(function (q) {
		var c = q.curve, k = c.knots, p = c.degree;
		for (var s = p; s < k.length - 1 - p; s++) {
			var a = k[s], b = k[s + 1];
			if (!(b > a)) continue;
			GAUSS.xs.forEach(function (x, i) {
				var u = 0.5 * (a + b) + 0.5 * (b - a) * x, d = lib.Eval.rationalCurveDerivatives(c, u, 1);
				sum += GAUSS.ws[i] * 0.5 * (b - a) * 0.5 * d[0][0] * d[0][0] * d[1][1];
			});
		}
	});
	return 2 * Math.PI * Math.abs(sum);
};

// the pottery's trees, its shelf of `n` pieces laid out from their exact boxes, the shelf's tree and its plan
var shelfOf = function (trees, names, spec, options) {
	var boxes = {};
	names.forEach(function (n) { boxes[n] = lib.RayPlans.box(trees[n]); });
	var L = lib.Shelf.layout(boxes, spec);
	var pieces = names.map(function (n) { return { name : n, tree : trees[n], move : L.move[n] }; });
	var s = lib.RayPlans.shelf(pieces);
	should(s.tree.unsupported).equal(undefined);
	var plan = lib.RayPlans.plan(s.tree, Object.assign({ islands : true }, options || {}));
	should(plan.unsupported).equal(undefined);
	return { boxes : boxes, layout : L, pieces : pieces, tree : s.tree, piece : s.piece, plan : plan };
};

module.exports = { GAUSS : GAUSS, pappus : pappus, shelfOf : shelfOf };
