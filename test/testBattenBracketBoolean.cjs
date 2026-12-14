var should = require('should');
var fs = require('fs'), path = require('path');
var verb = require('../dist/index.js');
var Graph = verb.Graph, ShellBuilder = verb.ShellBuilder;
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

// The volume in closed form, from the bracket's sketch and the parameters alone, not from the graph's expressions: the
// strap C-A-B, AB = AC = L, angle BAC = alpha, t thick on the inside of the angle; the brace's outer face joins the
// legs' inner faces at D and E, AD = AE = kd L, rounded there by rj; the brace is t thick, and the window is the
// triangle between the legs' inner faces and the brace's inner face, its corners rounded by rw. The profile less the
// window, times the width w.
function expected(L) {
	var a = P.alpha * Math.PI / 180, t = P.t, A = [ 0, 0 ];
	var uC = [ 0, -1 ], uB = [ -Math.sin(a), -Math.cos(a) ];
	// each leg's inner normal points to the other leg
	var inward = function (u, other) { var n = [ -u[1], u[0] ]; return dot(n, other) > 0 ? n : [ -n[0], -n[1] ]; };
	var nC = inward(uC, uB), nB = inward(uB, uC);
	var C = add(A, uC, L), B = add(A, uB, L);
	var D = add(add(A, uB, P.kd * L), nB, t), E = add(add(A, uC, P.kd * L), nC, t);
	var Ai = cross(add(A, nC, t), uC, add(A, nB, t), uB); // the inner corner at A
	var brace = [ E[0] - D[0], E[1] - D[1] ], bl = Math.hypot(brace[0], brace[1]);
	var ub = [ brace[0] / bl, brace[1] / bl ], nb = inward(ub, [ Ai[0] - D[0], Ai[1] - D[1] ]);
	var Di = add(D, nb, t);
	var WB = cross(Di, ub, Ai, uB), WC = cross(Di, ub, Ai, uC);
	var profile = roundedArea([ C, A, B, add(B, nB, t), D.concat([ P.rj ]), E.concat([ P.rj ]), add(C, nC, t) ]);
	var win = roundedArea([ Ai.concat([ P.rw ]), WC.concat([ P.rw ]), WB.concat([ P.rw ]) ]);
	return (profile - win) * P.w;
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
