var should = require('should');
var fs = require('fs'), path = require('path');
var verb = require('../dist/index.js');
var Graph = verb.Graph, ShellBuilder = verb.ShellBuilder, Vec = verb.Vec;
var budget = require('./support/budget.cjs');

// The batten bracket's side profile less its window (#284, fault 1), from a trimmed copy of the sample of PR #285:
// test/fixtures/batten-bracket-window.graph.json, one output per length L from 40 to 200 mm, alpha 135 and the sample's
// other values. Both prisms stand on the plane z = 0; the window, a triangle with corners rounded by rw = 1, runs t
// inside the profile's sides and through it from z = -1 to w + 1. From L = 120 to 190 the difference was open: each
// rounded corner of the window meets the profile's caps in a branch 1.9 mm long, shorter than the caps' grid cells (7.6
// mm at L = 140), and the intersection took it for a closed loop, so neither cap was cut and both were dropped.

var FILE = path.join(__dirname, 'fixtures', 'batten-bracket-window.graph.json');
var DOC = JSON.parse(fs.readFileSync(FILE, 'utf8'));
var P = { alpha : 135, t : 4, w : 20, kd : 0.5, rw : 1, rj : 3 };

// The area of a polygon whose corners are rounded by tangent arcs, each [x, y, r]: the shoelace area less, at each
// corner, the area between its two sides and its arc, r^2 (tan(a / 2) - a / 2) for a turn of a (negative where the
// corner is concave, which adds).
function roundedArea(pts) {
	var n = pts.length, A = 0, cut = 0, i;
	for (i = 0; i < n; i++) A += pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1];
	var s = Math.sign(A);
	for (i = 0; i < n; i++) {
		var a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
		var u = [b[0] - a[0], b[1] - a[1]], v = [c[0] - b[0], c[1] - b[1]];
		var turn = s * Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]), r = b[2] || 0;
		cut += r * r * (Math.tan(turn / 2) - turn / 2);
	}
	return Math.abs(A) / 2 - cut;
}

function add(p, q, k) { return [ p[0] + k * q[0], p[1] + k * q[1] ]; }
function dot(p, q) { return p[0] * q[0] + p[1] * q[1]; }
// where the lines p + s u and q + r v cross (Cramer's rule)
function cross(p, u, q, v) {
	var det = u[0] * -v[1] - u[1] * -v[0], dx = q[0] - p[0], dy = q[1] - p[1];
	return add(p, u, (dx * -v[1] - dy * -v[0]) / det);
}

// The bracket's sketch in closed form, from the parameters alone, not from the graph's expressions: the strap C-A-B,
// AB = AC = L, angle BAC = alpha, t thick on the inside of the angle; the brace's outer face joins the legs' inner faces
// at D and E, AD = AE = kd L, rounded there by rj; the brace is t thick, and the window is the triangle Ai, WC, WB
// between the legs' inner faces and the brace's inner face, its corners rounded by rw. The areas of the profile and of
// the window, and the window's corners.
function sketch(Q) {
	var a = Q.alpha * Math.PI / 180, t = Q.t, L = Q.L, A = [ 0, 0 ];
	var uC = [ 0, -1 ], uB = [ -Math.sin(a), -Math.cos(a) ];
	// each leg's inner normal points to the other leg
	var inward = function (u, other) { var n = [ -u[1], u[0] ]; return dot(n, other) > 0 ? n : [ -n[0], -n[1] ]; };
	var nC = inward(uC, uB), nB = inward(uB, uC);
	var C = add(A, uC, L), B = add(A, uB, L);
	var D = add(add(A, uB, Q.kd * L), nB, t), E = add(add(A, uC, Q.kd * L), nC, t);
	var Ai = cross(add(A, nC, t), uC, add(A, nB, t), uB); // the inner corner at A
	var brace = [ E[0] - D[0], E[1] - D[1] ], bl = Math.hypot(brace[0], brace[1]);
	var ub = [ brace[0] / bl, brace[1] / bl ], nb = inward(ub, [ Ai[0] - D[0], Ai[1] - D[1] ]);
	var Di = add(D, nb, t);
	var WB = cross(Di, ub, Ai, uB), WC = cross(Di, ub, Ai, uC);
	return {
		profile : roundedArea([ C, A, B, add(B, nB, t), D.concat([ Q.rj ]), E.concat([ Q.rj ]), add(C, nC, t) ]),
		window : roundedArea([ Ai.concat([ Q.rw ]), WC.concat([ Q.rw ]), WB.concat([ Q.rw ]) ]),
		Ai : Ai, WC : WC, WB : WB
	};
}

// The volume of the profile less the window, times the width w, at length L.
function expected(L) {
	var s = sketch(Object.assign({ L : L }, P));
	return (s.profile - s.window) * P.w;
}

describe('the batten bracket\'s profile less its window, at every length (#284, fault 1)', function () {
	it('holds the values the closed form is written for, and L from 40 to 200 mm by 10', function () {
		Object.keys(P).forEach(function (k) { DOC.nodes[k].in.value.should.equal(P[k]); });
		var Ls = Object.keys(DOC.outputs).map(function (o) { return DOC.nodes[DOC.outputs[o].slice(1).split('.')[0]].in.L; });
		Ls.slice().sort(function (a, b) { return a - b; }).should.eql([ 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200 ]);
		Object.keys(DOC.outputs).forEach(function (o, k) { o.should.equal('L' + Ls[k]); });
	});

	Object.keys(DOC.outputs).forEach(function (o) {
		var L = Number(o.slice(1));
		it('is a closed 2-manifold of genus 1 whose exact volume is the closed form, to 1e-6, at L = ' + L, function () {
			this.timeout(budget(30000));
			var r = new Graph().evaluate(DOC, { output : o });
			var m = r.result.mesh.checkClosedManifold();
			m.closedManifold.should.be.true();
			m.genus.should.equal(1); // the window
			// both caps are kept, each cut by the window: a face holding the window's outline as a hole
			var caps = r.result.faces.filter(function (f) { return f.solid == 0 && (f.name == 'bottom' || f.name == 'top'); });
			caps.length.should.equal(2);
			caps.forEach(function (f) { f.loops.length.should.equal(2); });
			var V = ShellBuilder.volume(ShellBuilder.fromResult(r.result, { tolerance : 1e-4 }), 12), E = expected(L);
			Math.abs(V - E).should.be.below(E * 1e-6);
		});
	});

	// the cause, on its own: the branch of a window's rounded corner with the profile's bottom cap is an open arc that
	// ends on both sides of the corner's face, from one straight side of the window to the next
	it('finds each rounded corner\'s branch with a cap as an open arc from side to side of the corner, at L = 140', function () {
		this.timeout(budget(30000));
		var r = new Graph().evaluate(DOC, { output : 'L140' });
		var corners = r.result.curves.filter(function (c) { return c.solids[0] == 0 && c.solids[1] == 1 && (c.faces[0] == 0 || c.faces[0] == 1) && [ 2, 4, 6 ].indexOf(c.faces[1]) >= 0; });
		corners.length.should.equal(6); // three corners, two caps
		corners.forEach(function (c) {
			c.curve.closed.should.be.false();
			var u = c.curve.uvB.map(function (p) { return p[0]; });
			Math.min(Math.abs(u[0]), Math.abs(u[u.length - 1])).should.be.below(1e-9);
			Math.min(Math.abs(u[0] - 1), Math.abs(u[u.length - 1] - 1)).should.be.below(1e-9);
		});
	});
});

// The batten bracket's profile less the union of its window and its four countersunk screw holes (#284, fault 2), from a
// trimmed copy of the sample of PR #285: test/fixtures/batten-bracket-holes.graph.json, one output per case, each value
// alone, the others at the sample's defaults. Each hole is a bore (a cylinder) united with a 90-degree countersink (a
// cone) whose top lies in the bore's end cap plane, `over` past the strap's inner face. The holes J and L, a quarter of
// the way along each leg, open into the window; from t = 5.5 (and at kd = 0.4, rw = 2, L = 50 or 60) their end caps
// straddle the window's rounded corner at WC (at WB for L), so the bore's cap and the countersink's top, coplanar, both
// cross the corner's face along the same line. Their two branches with it were sampled each on its own, and where two
// samples fell within snapping distance of each other neither took the other's: the corner's face had both, the bore's
// cap one, and the union was open there.
var HOLES = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'batten-bracket-holes.graph.json'), 'utf8'));
var H = { L : 80, alpha : 135, t : 4, w : 20, kd : 0.5, hole : 4.5, head : 8, ends : 10, rw : 1, rj : 3, over : 0.2 };

// Gauss-Legendre nodes and weights on [-1, 1], by Newton's method on the Legendre polynomial (Press et al., "Numerical
// Recipes", 3rd ed., 4.6.1, 2007)
function gaussLegendre(n) {
	var x = [], w = [];
	for (var i = 1; i <= n; i++) {
		var z = Math.cos(Math.PI * (i - 0.25) / (n + 0.5)), dp = 1;
		for (var it = 0; it < 100; it++) {
			var p1 = 1, p2 = 0;
			for (var j = 1; j <= n; j++) { var p3 = p2; p2 = p1; p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j; }
			dp = n * (z * p1 - p2) / (z * z - 1);
			var z1 = z;
			z = z1 - p1 / dp;
			if (Math.abs(z - z1) < 1e-15) break;
		}
		x.push(z); w.push(2 / ((1 - z * z) * dp * dp));
	}
	return [ x, w ];
}
var GL16 = gaussLegendre(16);
// the integral of f over [a, b], on m equal pieces, 16 nodes each
function integral(f, a, b, m) {
	var s = 0, h = (b - a) / m;
	for (var k = 0; k < m; k++) for (var i = 0; i < 16; i++) s += GL16[1][i] * f(a + (k + 0.5) * h + GL16[0][i] * h / 2) * h / 2;
	return s;
}

// The volume in closed form: the profile less the window, times w, less the four holes where they are in the part.
// A hole's section at depth d from the strap's outer face is a disc of radius rho(d) = max(hole / 2, d - t + head / 2)
// (the bore, and the countersink flush with the inner face at d = t). From d = 0 to t it is all in the strap:
// pi (rh^2 (t - R + rh) + (R^3 - rh^3) / 3), with rh = hole / 2 and R = head / 2. From t to t + over it is past the
// strap's inner face. There the holes H and F, near the ends, are in the air; J and L (equal, the bracket being
// symmetric about the bisector of A) are in the part only below the window's corner at WC: its arc, of centre
// (-t - rw, yA) with yA = WC_y + rw / tan(phi / 2) (phi the corner's angle), bounds the window at y_lo(x) =
// yA - sqrt(rw^2 - (x - cx)^2) for x between -t - rw and -t. The disc's part below that line is a circular segment,
// G(c) - G(-rho) with G(v) = v sqrt(rho^2 - v^2) + rho^2 asin(v / rho) and c = y_lo - y_J, integrated over d by
// Gauss-Legendre (64 pieces of 16 nodes; the integrand is smooth but where the line leaves the disc).
function expectedHoles(Q) {
	var s = sketch(Q), t = Q.t, rh = Q.hole / 2, R = Q.head / 2;
	var inStrap = Math.PI * (rh * rh * (t - R + rh) + (R * R * R - rh * rh * rh) / 3);
	var u1 = [ s.Ai[0] - s.WC[0], s.Ai[1] - s.WC[1] ], u2 = [ s.WB[0] - s.WC[0], s.WB[1] - s.WC[1] ];
	var phi = Math.acos(dot(u1, u2) / Math.hypot(u1[0], u1[1]) / Math.hypot(u2[0], u2[1]));
	var cx = -t - Q.rw, cy = s.WC[1] + Q.rw / Math.tan(phi / 2), yJ = -Q.kd * Q.L / 2;
	var tip = integral(function (d) {
		var rho = d - t + R, x = -d, c = cy - Math.sqrt(Q.rw * Q.rw - (x - cx) * (x - cx)) - yJ;
		if (c <= -rho) return 0;
		if (c >= rho) return Math.PI * rho * rho;
		var G = function (v) { return v * Math.sqrt(rho * rho - v * v) + rho * rho * Math.asin(v / rho); };
		return G(c) - G(-rho);
	}, t, t + Q.over, 64);
	return (s.profile - s.window) * Q.w - 4 * inStrap - 2 * tip;
}

describe('the batten bracket\'s profile less its window and screw holes (#284, fault 2)', function () {
	var CASES = { t2 : { t : 2 }, t3 : { t : 3 }, t4 : { t : 4 }, t5 : { t : 5 }, t5_5 : { t : 5.5 }, t6 : { t : 6 }, t7 : { t : 7 }, t8 : { t : 8 },
	              kd0_4 : { kd : 0.4 }, rw2 : { rw : 2 }, L50 : { L : 50 }, L60 : { L : 60 } };
	var at = function (o) { return HOLES.nodes[HOLES.outputs[o].slice(1).split('.')[0]].in; };

	it('holds the values the closed form is written for, one output per case', function () {
		Object.keys(H).forEach(function (k) { HOLES.nodes[k].in.value.should.equal(H[k]); });
		Object.keys(CASES).forEach(function (o) {
			Object.keys(H).forEach(function (k) { at(o)[k].should.equal(k in CASES[o] ? CASES[o][k] : '@' + k); });
		});
		Object.keys(HOLES.outputs).should.eql(Object.keys(CASES).concat([ 'cutters_t6' ]));
	});

	Object.keys(CASES).forEach(function (o) {
		var Q = Object.assign({}, H, CASES[o]);
		// the window and the four holes, each through the strap; at t = 8 the window's corner has moved up past J's and
		// L's tops, which stop in the brace, blind
		var genus = Q.t == 8 ? 3 : 5;
		it('is a closed 2-manifold of genus ' + genus + ' whose exact volume is the closed form, to 1e-6, at ' + JSON.stringify(CASES[o]).replace(/[{}"]/g, '').replace(':', ' = ') + ' @slow', function () {
			this.timeout(budget(90000));
			var r = new Graph().evaluate(HOLES, { output : o });
			var m = r.result.mesh.checkClosedManifold();
			m.closedManifold.should.be.true();
			m.genus.should.equal(genus);
			var V = ShellBuilder.volume(ShellBuilder.fromResult(r.result, { tolerance : 1e-4 }), 8), E = expectedHoles(Q);
			Math.abs(V - E).should.be.below(E * 1e-6);
		});
	});

	// the cause, on its own: the window's corner face crosses the plane of J's bore cap and countersink top in one line;
	// its branch with the cap lies along its branch with the top, and the two share every sample along it
	it('gives the window\'s corner one set of samples along the line where J\'s bore cap and countersink top cross it, at t = 6 @slow', function () {
		this.timeout(budget(30000));
		var r = new Graph().evaluate(HOLES, { output : 'cutters_t6' });
		var m = r.result.mesh.checkClosedManifold();
		m.closedManifold.should.be.true();
		m.genus.should.equal(-2); // three pieces: H, F, and the window with J and L
		var x = -6 - H.over, line = r.result.curves.filter(function (c) {
			return !c.trim && c.solids[0] == 0 && c.curve.points.every(function (p) { return Math.abs(p[0] - x) < 1e-9; });
		});
		line.length.should.equal(2); // the corner with the bore's cap, and with the countersink's top
		line.sort(function (a, b) { return a.curve.points.length - b.curve.points.length; });
		line[0].faces[0].should.equal(line[1].faces[0]);
		var cap = line[0].curve.points, top = line[1].curve.points;
		var zs = cap.map(function (p) { return p[2]; }), lo = Math.min.apply(null, zs), hi = Math.max.apply(null, zs);
		var shares = function (p, q) { return q.some(function (o) { return Vec.dist(o, p) < 1e-12; }); };
		cap.forEach(function (p) { shares(p, top).should.be.true(); });
		top.filter(function (p) { return p[2] >= lo && p[2] <= hi; }).forEach(function (p) { shares(p, cap).should.be.true(); });
	});
});

// The batten bracket's profile less the union of its window, the slot in its brace and the end corners of both legs
// (#284, fault 3), from a trimmed copy of the sample of PR #285: test/fixtures/batten-bracket-slot.graph.json, one
// output per angle alpha, the sample's other values at their defaults, no screw holes. The slot is a stadium-ended
// prism across the brace, from 1 mm outside its outer face to 1 mm inside the window; the end corners are a box less a
// cylinder tangent to the strap's end and side. Before the fix the window united with the slot was open at alpha 137,
// 144 and 145, where the slot's rounded ends reach the window's rounded corners:
// - at 144 and 145 a branch of a corner with a slot's end, 0.8 mm long at 145, was traced in one step of 0.9 mm, and
//   its far end was put on the side it had started from, so the branch came back on itself and cut the slot's face
//   twice;
// - at 137 the slot's end passes the corner's tangent line by 1.7e-3 mm, and its branch with the corner, that close to
//   the straight edge between the corner and the window's side, counted as running along that edge, so the corner
//   was not cut where the slot was.
// The end corners opened the part from alpha 140 when the issue was filed; they have closed since #414.
var SLOT = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'batten-bracket-slot.graph.json'), 'utf8'));
var S = { L : 80, t : 4, w : 20, kd : 0.5, head : 8, play : 1, slotW : 10, rw : 1, rj : 3, rEnd : 3 };

// The volume in closed form: the profile less the window, times w, less the slot where it is in the part, less the
// four end corners, r^2 (1 - pi / 4) t each.
// - The slot, in the brace's frame (s along the outer face from the midpoint M of its corners E and D, n across it
//   towards A), spans n from -1 to t + 1 and |s| <= h(z) = H - rho + sqrt(rho^2 - (z - w / 2)^2), with rho = slotW / 2
//   and H its half length (the sample's: the farther of the two projections that clear the screws' heads, plus
//   (head + play) / 2). Below n = 0 it is in the air (it stops short of the rounded joints at E and D, where the
//   legs' inner faces leave the outer face's line); from 0 to t it is in the brace; from t to t + 1 in the brace's part
//   beyond the window, which lies in n >= t, symmetric about M. So the slot takes 2 h (t + 1) - W(h) of each section,
//   W(h) the window's area there.
// - W(h) = 2 (min(h, c) + F(min(h, c + q) - c)) for h > c (2 h below): the window's side on the brace runs to c from M,
//   where the rounded corner's centre is (t + rw above the outer face); past it the arc rises above n = t + 1 at
//   q = sqrt(rw^2 - (rw - 1)^2) from c (rw >= 1, as here), and F(u) = (u sqrt(rw^2 - u^2) + rw^2 asin(u / rw)) / 2 -
//   (rw - 1) u is the area between the arc and n = t + 1 out to u.
// - The integral over z is taken over theta, z - w / 2 = rho sin(theta), by Gauss-Legendre on pieces split where h
//   crosses c and c + q, where W has a kink.
function expectedSlot(Q) {
	var s = sketch(Q), t = Q.t, a = Q.alpha * Math.PI / 180, h2 = a / 2, rw = Q.rw;
	var ay = -t / Math.tan(h2), kL = Q.kd * Q.L - t / Math.tan(h2), kw = kL - t / Math.cos(h2), sa = Q.kd * Q.L / 2;
	var cFar = (kL - sa - ay) / Math.sin(h2) - kL * Math.sin(h2), cWin = (kw - sa - ay) / Math.sin(h2) - kw * Math.sin(h2);
	var H = Math.max(Math.abs(cFar), Math.abs(cWin)) + (Q.head + Q.play) / 2, rho = Q.slotW / 2;
	// the brace's outer corners, and the window's side on the brace
	var uB = [ -Math.sin(a), -Math.cos(a) ], E = [ -t, ay - kL ], D = [ -t + kL * uB[0], ay + kL * uB[1] ];
	var M = [ (E[0] + D[0]) / 2, (E[1] + D[1]) / 2 ], ED = Math.hypot(D[0] - E[0], D[1] - E[1]);
	var u = [ (D[0] - E[0]) / ED, (D[1] - E[1]) / ED ], n = [ u[1], -u[0] ];
	if (dot(n, [ -M[0], -M[1] ]) < 0) n = [ -n[0], -n[1] ];
	var u1 = [ s.Ai[0] - s.WC[0], s.Ai[1] - s.WC[1] ], u2 = [ s.WB[0] - s.WC[0], s.WB[1] - s.WC[1] ];
	var phi = Math.acos(dot(u1, u2) / Math.hypot(u1[0], u1[1]) / Math.hypot(u2[0], u2[1]));
	var c = Math.hypot(u2[0], u2[1]) / 2 - rw / Math.tan(phi / 2), q = Math.sqrt(rw * rw - (rw - 1) * (rw - 1));
	// (the window's side is on n = t, and the slot stays inside the brace and the legs: short of the rounded joints at
	// E and D, and with its corners inside the legs' outer faces)
	Math.abs(dot([ s.WC[0] - M[0], s.WC[1] - M[1] ], n) - t).should.be.below(1e-9);
	Math.abs(dot([ s.WB[0] - M[0], s.WB[1] - M[1] ], n) - t).should.be.below(1e-9);
	// (the joint at E, between the outer face and leg C's inner face, along -y, at an angle delta, is tangent to the
	// outer face's line at rj tan(delta / 2) from E)
	H.should.be.below(ED / 2 - Q.rj * Math.tan(Math.acos(Math.abs(u[1])) / 2));
	var nB = dot([ -uB[1], uB[0] ], [ 0, -1 ]) > 0 ? [ -uB[1], uB[0] ] : [ uB[1], -uB[0] ]; // leg B's normal towards leg C
	[ -1, 1 ].forEach(function (sg) { [ -1, t + 1 ].forEach(function (m) {
		var P = add(add(M, u, sg * H), n, m);
		P[0].should.be.below(0); // inside leg C's outer face, x = 0
		dot(P, nB).should.be.above(0); // and leg B's
	}); });
	var F = function (x) { return (x * Math.sqrt(rw * rw - x * x) + rw * rw * Math.asin(x / rw)) / 2 - (rw - 1) * x; };
	var W = function (h) { return h <= c ? 2 * h : 2 * (c + F(Math.min(h, c + q) - c)); };
	var hz = function (th) { return H - rho + rho * Math.cos(th); };
	// the pieces of theta in [-pi/2, pi/2] between the kinks (h = H - rho + rho cos(theta) runs from H - rho to H)
	var cuts = [ -Math.PI / 2, Math.PI / 2 ];
	[ c, c + q ].forEach(function (x) { var k = (x - H + rho) / rho; if (k > 0 && k < 1) { var th = Math.acos(k); cuts.push(-th, th); } });
	cuts.sort(function (x, y) { return x - y; });
	var slot = 0;
	for (var i = 0; i + 1 < cuts.length; i++) slot += integral(function (th) { var h = hz(th); return (2 * h * (t + 1) - W(h)) * rho * Math.cos(th); }, cuts[i], cuts[i + 1], 32);
	return (s.profile - s.window) * Q.w - slot - 4 * Q.rEnd * Q.rEnd * (1 - Math.PI / 4) * t;
}

describe('the batten bracket\'s profile less its window, slot and end corners, at every angle (#284, fault 3)', function () {
	var at = function (o) { return SLOT.nodes[SLOT.outputs[o].slice(1).split('.')[0]].in; };
	var ANGLES = [ 90, 95, 100, 105, 110, 115, 120, 125, 130, 135, 137, 140, 144, 145, 150 ];

	it('holds the values the closed form is written for, one output per angle', function () {
		Object.keys(S).forEach(function (k) { SLOT.nodes[k].in.value.should.equal(S[k]); });
		ANGLES.forEach(function (A) {
			at('a' + A).alpha.should.equal(A);
			Object.keys(S).forEach(function (k) { at('a' + A)[k].should.equal('@' + k); });
		});
		Object.keys(SLOT.outputs).should.eql(ANGLES.map(function (A) { return 'a' + A; }).concat([ 'cutters_a145', 'cutters_a137' ]));
	});

	ANGLES.forEach(function (A) {
		var Q = Object.assign({ alpha : A }, S);
		it('is a closed 2-manifold of genus 2 whose exact volume is the closed form, to 1e-6, at alpha = ' + A + ' @slow', function () {
			this.timeout(budget(60000));
			var r = new Graph().evaluate(SLOT, { output : 'a' + A });
			var m = r.result.mesh.checkClosedManifold();
			m.closedManifold.should.be.true();
			m.genus.should.equal(2); // the window, and the slot through the brace into it
			var V = ShellBuilder.volume(ShellBuilder.fromResult(r.result, { tolerance : 1e-4 }), 8), E = expectedSlot(Q);
			Math.abs(V - E).should.be.below(E * 1e-6);
		});
	});

	// the causes, each on its own, on the union of the window and the slot
	it('traces each branch of the window\'s corner with the slot\'s rounded end once, never back onto itself, at alpha = 145', function () {
		this.timeout(budget(30000));
		var r = new Graph().evaluate(SLOT, { output : 'cutters_a145' });
		var m = r.result.mesh.checkClosedManifold();
		m.closedManifold.should.be.true();
		m.genus.should.equal(0);
		var branches = r.result.curves.filter(function (c) { return !c.trim && c.solids[0] == 0 && c.solids[1] == 1; });
		branches.length.should.be.above(0);
		branches.forEach(function (c) {
			var P = c.curve.points;
			if (!c.curve.closed) Vec.dist(P[0], P[P.length - 1]).should.be.above(1e-6);
			for (var i = 0; i + 2 < P.length; i++) {
				var a = Vec.sub(P[i + 1], P[i]), b = Vec.sub(P[i + 2], P[i + 1]);
				Vec.dot(a, b).should.be.above(-0.866 * Vec.norm(a) * Vec.norm(b)); // no turn back past 150 degrees
			}
		});
	});

	it('cuts the window\'s rounded corner where the slot\'s end passes its tangent line by 1.7e-3 mm, at alpha = 137', function () {
		this.timeout(budget(30000));
		var r = new Graph().evaluate(SLOT, { output : 'cutters_a137' });
		var m = r.result.mesh.checkClosedManifold();
		m.closedManifold.should.be.true();
		m.genus.should.equal(0);
		// the slot's tips: the ends of its branches with the window at mid-width, z = w / 2, where its rounded end is
		// farthest out; each 1.7e-3 mm from the window's edge between its side on the brace and its corner
		var branches = r.result.curves.filter(function (c) { return !c.trim && c.solids[0] == 0 && c.solids[1] == 1; });
		var edges = r.result.curves.filter(function (c) { return c.trim && c.solids[0] == 0 && c.solids[1] == 0; });
		var toEdges = function (p) { var best = Infinity; edges.forEach(function (e) { for (var k = 1; k < e.curve.points.length; k++) {
			var a = e.curve.points[k - 1], ab = Vec.sub(e.curve.points[k], a), x = Math.max(0, Math.min(1, Vec.dot(Vec.sub(p, a), ab) / Vec.dot(ab, ab)));
			best = Math.min(best, Vec.dist(p, Vec.add(a, Vec.mul(x, ab))));
		} }); return best; };
		var tips = [];
		branches.forEach(function (c) { [ c.curve.points[0], c.curve.points[c.curve.points.length - 1] ].forEach(function (p) {
			if (Math.abs(p[2] - S.w / 2) < 1e-9 && !tips.some(function (q) { return Vec.dist(p, q) < 1e-9; })) tips.push(p);
		}); });
		tips.length.should.equal(2); // one at each end of the slot
		tips.forEach(function (p) { toEdges(p).should.be.within(1e-3, 3e-3); });
		// each tip is a vertex of a triangle of the window's faces and of one of the slot's
		var V = r.result.mesh.vertices, T = r.result.mesh.triangles, faces = r.result.faces;
		tips.forEach(function (p) {
			var solids = {};
			T.forEach(function (tri, k) { if (tri.some(function (v) { return Vec.dist(V[v], p) < 1e-9; })) solids[faces[r.result.faceOf[k]].solid] = true; });
			Object.keys(solids).sort().should.eql([ '0', '1' ]);
		});
	});
});
