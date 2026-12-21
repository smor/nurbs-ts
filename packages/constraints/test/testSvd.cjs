var should = require('should');
var path = require('path');
// the SVD is internal to the package (the diagnosis uses it); its built module, as the package's own code imports it
var Svd = require('../dist/Svd.js');
var Tol = require('../dist/Tolerances.js');

// The one-sided Jacobi SVD's convergence test (#416). A pair of columns counts as orthogonal when
// |gamma| <= sqrt(m) eps sqrt(alpha beta), m the number of rows: the test of LAPACK's dgesvj (Drmač and Veselić, "New
// fast and accurate Jacobi SVD algorithm I", SIAM J. Matrix Anal. Appl. 29(4), 2008). The rounding of an inner product of
// m terms is of that size, so a test at eps alone can be unreachable: on the Jacobian below it cycled past MAX_SWEEPS.

var fixture = require(path.join(__dirname, 'fixtures', 'svd-cycling-106.json'));
var dense = function (f) {
	var m = Array.from({ length : f.rows }, function () { return new Float64Array(f.cols); });
	f.entries.forEach(function (e) { m[e[0]][e[1]] = e[2]; });
	return m;
};

describe('the Jacobi SVD\'s convergence test (#416)', function () {
	it('takes sqrt(rows) eps as orthogonal', function () {
		Tol.orthogonalEnough(1).should.equal(Number.EPSILON);
		Tol.orthogonalEnough(0).should.equal(Number.EPSILON);
		Tol.orthogonalEnough(100).should.equal(10 * Number.EPSILON);
	});

	it('converges on a 106-row sketch Jacobian that cycled at eps, and its result is an SVD: V orthonormal, A^T A v = sigma^2 v, sorted', function () {
		var A = dense(fixture), n = fixture.cols;
		var s = Svd.svd(A, n);
		s.values.length.should.equal(n);
		for (var k = 1; k < n; k++) s.values[k].should.be.belowOrEqual(s.values[k - 1]);
		var dot = function (a, b) { var t = 0; for (var i = 0; i < a.length; i++) t += a[i] * b[i]; return t; };
		var Av = function (v) { return A.map(function (r) { return dot(r, v); }); };
		var top = s.values[0], worstOrtho = 0, worstEig = 0;
		for (var p = 0; p < n; p++) {
			var vp = s.vectors[p];
			for (var q = p; q < n; q++) worstOrtho = Math.max(worstOrtho, Math.abs(dot(vp, s.vectors[q]) - (p == q ? 1 : 0)));
			// A^T (A v) - sigma^2 v, relative to the largest sigma^2
			var w = Av(vp), atw = new Float64Array(n);
			A.forEach(function (r, i) { for (var j = 0; j < n; j++) atw[j] += r[j] * w[i]; });
			for (var j = 0; j < n; j++) worstEig = Math.max(worstEig, Math.abs(atw[j] - s.values[p] * s.values[p] * vp[j]) / (top * top));
		}
		worstOrtho.should.be.below(1e-12);
		worstEig.should.be.below(1e-12);
		// the norm of A v is sigma: the Frobenius norm is the root of the sum of the sigma^2
		var frob = 0; A.forEach(function (r) { for (var j = 0; j < n; j++) frob += r[j] * r[j]; });
		var sum = 0; for (var k2 = 0; k2 < n; k2++) sum += s.values[k2] * s.values[k2];
		sum.should.be.approximately(frob, 1e-12 * frob);
	});

	it('takes a matrix apart into its independent blocks: the values are the blocks\' own to the bit, each vector lies in its block', function () {
		// two blocks interleaved: columns 0, 2, 4 share rows, and so do 1, 3; the rows mixed in order
		var a = [[2, 0, 1, 0, 0], [0, 3, 0, 1, 0], [1, 0, 0, 0, 4], [0, 1, 0, 5, 0], [0, 0, 2, 0, 1]];
		var s = Svd.svd(a, 5);
		var b1 = Svd.svd([[2, 1, 0], [1, 0, 4], [0, 2, 1]], 3), b2 = Svd.svd([[3, 1], [1, 5]], 2);
		var own = Array.from(b1.values).concat(Array.from(b2.values)).sort(function (x, y) { return y - x; });
		Array.from(s.values).forEach(function (x, k) { Object.is(x, own[k]).should.be.true('value ' + k + ': ' + x + ' against ' + own[k]); });
		s.vectors.forEach(function (v) {
			var inFirst = v[0] !== 0 || v[2] !== 0 || v[4] !== 0, inSecond = v[1] !== 0 || v[3] !== 0;
			(inFirst !== inSecond).should.be.true('a vector in one block only: ' + Array.from(v));
		});
	});
});
