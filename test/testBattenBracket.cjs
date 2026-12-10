var should = require('should');
var fs = require('fs'), path = require('path');
var verb = require('../dist/index.js');
var Graph = verb.Graph, ShellBuilder = verb.ShellBuilder;
var budget = require('./support/budget.cjs');

// The batten bracket (équerre de liteaux), an editor sample and a configurator (#281): a side profile (a strap C-A-B
// bent at A, a brace E-D leaving a triangular window) extruded across the width, four countersunk screws square to
// the legs, a slot in the brace to drive the two near A, the ends' corners rounded in the strap's face.

var FILE = path.join(__dirname, '..', 'editor', 'samples', 'batten-bracket.graph.json');
function doc(values) {
	var d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
	Object.keys(values).forEach(function (k) { d.nodes[k].in.value = values[k]; });
	return d;
}
function numbers(d) {
	var p = {};
	Object.keys(d.nodes).forEach(function (k) { if (d.nodes[k].type == 'number' && typeof d.nodes[k].in.value == 'number') p[k] = d.nodes[k].in.value; });
	return p;
}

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

// Plane geometry, kept apart from the graph so that the closed form below is built from the owner's sketch and not
// from the graph's expressions.
function add(p, q, k) { return [ p[0] + k * q[0], p[1] + k * q[1] ]; }
function dot(p, q) { return p[0] * q[0] + p[1] * q[1]; }
function dist(p, q) { return Math.hypot(p[0] - q[0], p[1] - q[1]); }
// where the lines p + s u and q + r v cross (Cramer's rule)
function cross(p, u, q, v) {
	var det = u[0] * -v[1] - u[1] * -v[0], dx = q[0] - p[0], dy = q[1] - p[1];
	return add(p, u, (dx * -v[1] - dy * -v[0]) / det);
}
// the angle at b between b->a and b->c
function corner(a, b, c) {
	var u = [ a[0] - b[0], a[1] - b[1] ], v = [ c[0] - b[0], c[1] - b[1] ];
	return Math.acos(dot(u, v) / Math.hypot(u[0], u[1]) / Math.hypot(v[0], v[1]));
}

// The part's volume in closed form, built from the sketch (2026-12-09) and the parameters alone. The strap C-A-B,
// AB = AC = L, angle BAC = alpha, t thick on the inside of the angle (the battens lie on the outside). The brace's
// outer face joins the inner faces of the legs at D and E, square from the strap's outer lines at AD = AE = kd L; it
// is t thick, so the window is the triangle between the legs' inner faces and the brace's inner face. The screws L
// and J sit at AL = AJ = kd L / 2, square to the legs; the slot, centred on the bisector, reaches as far along the
// brace as either face of the brace meets their axes, plus a head and its play. The volume is the profile less the
// window, times the width; less the four holes (a cylinder through the strap and a 90° countersink flush with its
// inner face), the slot (a stadium through the brace, t thick there), and the four end corners (r^2 (1 - pi / 4)
// each, through the strap).
function expected(p) {
	var PI = Math.PI, a = p.alpha * PI / 180, t = p.t, L = p.L, A = [ 0, 0 ];
	var uC = [ 0, -1 ], uB = [ -Math.sin(a), -Math.cos(a) ];
	// each leg's inner normal points to the other leg
	var inward = function (u, other) { var n = [ -u[1], u[0] ]; return dot(n, other) > 0 ? n : [ -n[0], -n[1] ]; };
	var nC = inward(uC, uB), nB = inward(uB, uC);
	var C = add(A, uC, L), B = add(A, uB, L);
	var D = add(add(A, uB, p.kd * L), nB, t), E = add(add(A, uC, p.kd * L), nC, t); // on the legs' inner faces
	var Ai = cross(add(A, nC, t), uC, add(A, nB, t), uB); // the inner corner at A
	var brace = [ E[0] - D[0], E[1] - D[1] ], bl = Math.hypot(brace[0], brace[1]);
	var ub = [ brace[0] / bl, brace[1] / bl ], nb = inward(ub, [ Ai[0] - D[0], Ai[1] - D[1] ]);
	var Di = add(D, nb, t);
	var WB = cross(Di, ub, Ai, uB), WC = cross(Di, ub, Ai, uC); // the window's corners on the brace's inner face
	var profile = roundedArea([ C, A, B, add(B, nB, t), D.concat([ p.rj ]), E.concat([ p.rj ]), add(C, nC, t) ]);
	var win = roundedArea([ Ai.concat([ p.rw ]), WC.concat([ p.rw ]), WB.concat([ p.rw ]) ]);
	var rh = p.hole / 2, rH = p.head / 2, hc = rH - rh;
	var hole = PI * rh * rh * t + PI * hc / 3 * (rH * rH + rH * rh + rh * rh) - PI * rh * rh * hc;
	// the slot's centre on each face of the brace (on the bisector), and where screw L's axis meets each face
	var M = add(D, ub, bl / 2), Mi = add(M, nb, t), Ls = add(A, uB, p.kd * L / 2);
	var reach = Math.max(Math.abs(dot([ cross(Ls, nB, D, ub)[0] - M[0], cross(Ls, nB, D, ub)[1] - M[1] ], ub)),
		Math.abs(dot([ cross(Ls, nB, Di, ub)[0] - Mi[0], cross(Ls, nB, Di, ub)[1] - Mi[1] ], ub)));
	var slot = 2 * reach + p.head + p.play;
	// the slot must end where the brace is t thick, before the window's corner arcs, or this volume would not be the
	// part's: an arc of radius r in a corner of angle c leaves its side r / tan(c / 2) from the corner
	var straight = 2 * (dist(Mi, WB) - p.rw / Math.tan(corner(Ai, WB, WC) / 2));
	slot.should.be.below(straight);
	var slotV = ((slot - p.slotW) * p.slotW + PI * p.slotW * p.slotW / 4) * t;
	return (profile - win) * p.w - 4 * hole - slotV - 4 * p.rEnd * p.rEnd * (1 - PI / 4) * t;
}

describe('the batten bracket sample (#281)', function () {
	[{}, { alpha : 105, L : 100, t : 5, w : 25 }].forEach(function (values) {
		it('is a closed 2-manifold of genus 6 whose exact volume is the closed form, to 1e-6, at ' + JSON.stringify(values) + ' @slow', function () {
			this.timeout(budget(90000));
			var d = doc(values), r = new Graph().evaluate(d);
			var m = r.result.mesh.checkClosedManifold();
			m.closedManifold.should.be.true();
			m.genus.should.equal(6); // the window, four screw holes, the slot
			var V = ShellBuilder.volume(ShellBuilder.fromResult(r.result, { tolerance : 1e-4 }), 12), E = expected(numbers(d));
			Math.abs(V - E).should.be.below(E * 1e-6);
		});
	});

	it('offers its parameters on sliders, grouped, each with a range that holds its value', function () {
		var d = JSON.parse(fs.readFileSync(FILE, 'utf8'));
		var params = d.view.params;
		Object.keys(params).length.should.equal(13);
		Object.keys(params).forEach(function (k) {
			d.nodes[k].type.should.equal('number');
			d.view.groups.should.containEql(params[k].group);
			d.nodes[k].in.value.should.be.within(params[k].min, params[k].max);
		});
	});
});
