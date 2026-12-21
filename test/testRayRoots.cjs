var should = require('should');
var lib = require('../dist/index.js');
var jitter = require('../dist/core/Jitter.js').jitter;

// The ray caster's root finder (#650, slice 3): RayRoots.solve, Yuksel's method (the roots of each derivative split [0, 1]
// into intervals where the level below is monotone; bracketed Newton steps in each). Its shader twin, `raySolve`, is the
// same text in GLSL and is drawn by test/testRayDraw.cjs (the extrusions' sides are its roots). Here, in Node, against
// polynomials built from known roots, and against a dense float64 search on random ones.

var RayRoots = lib.RayRoots;
// the power-form coefficients of prod (x - r) times the quadratics x^2 + b x + c with no real root
var fromRoots = function (real, quads) {
	var c = [1];
	var times = function (f) { var out = new Array(c.length + f.length - 1).fill(0); c.forEach(function (a, i) { f.forEach(function (b, j) { out[i + j] += a * b; }); }); c = out; };
	real.forEach(function (r) { times([-r, 1]); });
	quads.forEach(function (q) { times([q[1], q[0], 1]); });
	return c;
};
var value = function (c, x) { var y = 0; for (var i = c.length - 1; i >= 0; i--) y = y * x + c[i]; return y; };
var solve = function (c) { var roots = [], turns = []; var k = RayRoots.solve(c, c.length - 1, c[0], value(c, 1), roots, turns); return { roots : roots.slice(0, k), turns : turns.slice() }; };

describe('the ray caster\'s root finder (#650)', function () {
	it('finds each simple root in [0, 1] of polynomials of degree 1 to 6 to 1e-12, and none outside', function () {
		var cases = [
			[[0.3], []],
			[[0.25, 0.75], []],
			[[0.1, 0.5, 0.9], []],
			[[0.2, 0.4, 0.6, 0.8], []],
			[[0.05, 0.3, 0.55, 0.8, 0.95], []],
			[[0.01, 0.2, 0.4, 0.6, 0.8, 0.99], []],
			// roots outside [0, 1] and complex pairs are not reported
			[[-0.5, 0.4, 1.5], [[0.2, 1]]],
			[[0.7], [[-1, 0.5], [0.4, 0.3]]],
		];
		cases.forEach(function (cs) {
			var got = solve(fromRoots(cs[0], cs[1])).roots, want = cs[0].filter(function (r) { return r >= 0 && r <= 1; });
			got.length.should.equal(want.length, 'roots of ' + JSON.stringify(cs));
			want.forEach(function (r, i) { got[i].should.be.approximately(r, 1e-12); });
		});
	});

	it('separates two roots 1e-6 apart, which a sampled search misses, finds an odd triple root, and gives a touching root an even count', function () {
		var close = solve(fromRoots([0.5, 0.500001, 0.8], [])).roots;
		close.length.should.equal(3);
		close[0].should.be.approximately(0.5, 1e-10);
		close[1].should.be.approximately(0.500001, 1e-10);
		// a triple root changes sign and is found, as well as float64 can: (x - 0.3)^3 is below the rounding of its own
		// evaluation (1e-17 with these coefficients) within the cube root of it, 2e-6, of the root
		var triple = solve(fromRoots([0.3, 0.3, 0.3], [])).roots;
		triple.length.should.equal(1);
		triple[0].should.be.approximately(0.3, 1e-5);
		// a double root only touches zero: with coefficients that round (0.36 - 1.2 x + x^2) the polynomial crosses zero
		// twice beside it or not at all, and with exact ones ((x - 0.5)^2) its zero is met from both sides. Either way an
		// even count, each within the square root of the rounding (1e-8) of it: a ray's parity is kept
		[0.6, 0.5].forEach(function (r) {
			var touch = solve(fromRoots([r, r], [])).roots;
			(touch.length % 2).should.equal(0);
			touch.forEach(function (x) { x.should.be.approximately(r, 1e-7); });
		});
	});

	it('returns a root that a Newton step lands on exactly (the bracket\'s end moves onto it; halvings would walk away)', function () {
		// the cubic of a rounded polygon prism's side at a point 4.8e-7 mm inside it: Newton's first step lands on the
		// root and the value there is exactly 0; the root was returned 1e-7 short of it before
		var b = [2.353751861330071, 0.43110213051969914, -1.4915476002906747, -3.4141973311010467];
		var c = [b[0], 3 * (b[1] - b[0]), 3 * (b[0] - 2 * b[1] + b[2]), b[3] - b[0] + 3 * (b[1] - b[2])];
		var roots = [], turns = [];
		RayRoots.solve(c, 3, b[0], b[3], roots, turns).should.equal(1);
		Math.abs(value(c, roots[0])).should.be.below(1e-14);
	});

	it('gives the turns of p (the roots of p\') with the roots of p', function () {
		var c = fromRoots([0.2, 0.5, 0.9], []), r = solve(c);
		// p' = 3x^2 - 3.2x + 0.73 (the derivative of (x - 0.2)(x - 0.5)(x - 0.9)), its roots by the quadratic formula
		var A = 3, B = -2 * 1.6, C = 0.2 * 0.5 + 0.2 * 0.9 + 0.5 * 0.9, s = Math.sqrt(B * B - 4 * A * C);
		r.turns.length.should.equal(2);
		r.turns[0].should.be.approximately((-B - s) / (2 * A), 1e-12);
		r.turns[1].should.be.approximately((-B + s) / (2 * A), 1e-12);
	});

	it('on 3,000 random polynomials of degree 1 to 6, finds the sign changes a dense float64 search finds, each to 1e-9', function () {
		var N = 20000, checked = 0, roots = 0;
		for (var k = 0; k < 3000; k++) {
			var n = 1 + (k % 6), c = [];
			for (var i = 0; i <= n; i++) c.push(2 * jitter(700, k, i) - 1);
			// the reference: sign changes on a grid of N + 1 points, each closed by 100 halvings
			var want = [], prev = value(c, 0);
			for (var j = 1; j <= N; j++) {
				var x = j / N, f = value(c, x);
				if ((prev > 0) != (f > 0)) {
					var lo = (j - 1) / N, hi = x, flo = prev;
					for (var h = 0; h < 100; h++) { var m = 0.5 * (lo + hi), fm = value(c, m); if ((fm > 0) == (flo > 0)) { lo = m; flo = fm; } else hi = m; }
					want.push(0.5 * (lo + hi));
				}
				prev = f;
			}
			var got = solve(c).roots;
			// two roots closer than the grid's step are invisible to the reference and counted by the finder: such a case
			// is skipped (never seen with these seeds; a skip is counted)
			if (got.length != want.length) { got.length.should.be.above(want.length); continue; }
			want.forEach(function (r, i) { got[i].should.be.approximately(r, 1e-9); });
			checked++;
			roots += want.length;
		}
		console.log('      ' + checked + ' of 3000 polynomials checked, ' + roots + ' roots');
		checked.should.be.above(2990);
	});
});
