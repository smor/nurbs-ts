// The batten bracket sample (#281): its document with values set, its parameters' values, and the part in closed form
// from the sketch, apart from the graph's expressions. Used by test/testBattenBracket.cjs and testBattenBracketSliders.cjs.
var should = require('should');
var fs = require('fs'), path = require('path');

var FILE = path.join(__dirname, '..', '..', 'test', 'fixtures', 'samples', 'batten-bracket.graph.json');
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

// The part in closed form, built from the sketch (2026-12-09), the owner's decision on a minimum wall (2026-12-14, on
// #285) and the parameters alone. The strap C-A-B, AB = AC = L, angle BAC = alpha, t thick on the inside of the angle
// (the battens lie on the outside). The brace's outer face joins the inner faces of the legs at D and E, square from
// the strap's outer lines at AD = AE = kd L; it is t thick, so the window is the triangle between the legs' inner faces
// and the brace's inner face, its corners rounded by rw. Screws L and J sit square to the legs at AL = AJ = kd L / 2
// where they can: their countersinks keep a wall (gap) from the window's corner arcs, and the slot, centred on the
// bisector, reaches as far along the brace as either face of the brace meets their axes, plus a head and its play, and
// keeps the same wall from the window's corner arcs on the brace. Otherwise they sit at the nearest place along the
// legs that keeps both walls, and where there is none, L, J and the slot are left out; the window too where its sides
// have no straight part of a wall's length. Returns the volume: the profile less the window, times the width; less the
// holes (a cylinder through the strap and a 90° countersink flush with its inner face), the slot (a stadium through the
// brace, t thick there), and the four end corners (r^2 (1 - pi / 4) each, through the strap); and the genus: one
// handle per hole, the window and the slot.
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
	// an arc of radius r in a corner of angle c leaves its sides r / tan(c / 2) from the corner
	var cutA = p.rw / Math.tan(corner(WC, Ai, WB) / 2), cutB = p.rw / Math.tan(corner(Ai, WB, WC) / 2);
	// the window's side, signed: where the brace's inner face crosses the legs' inner faces before Ai, there is none
	var side = dot([ WB[0] - Ai[0], WB[1] - Ai[1] ], uB);
	var winFits = side > 0 && Math.min(side - cutA - cutB, dist(WB, WC) - 2 * cutB) > p.gap;
	var rh = p.hole / 2, rH = p.head / 2, hc = rH - rh;
	// the slot's centre on each face of the brace (on the bisector); half the straight part of its inner face
	var M = add(D, ub, bl / 2), Mi = add(M, nb, t), reach = (dist(Mi, WB) - cutB) - p.gap - (p.head + p.play) / 2;
	// each wall is a linear function of s = AL; a constraint lo(s) >= 0, written by its values at s = 0 and 1
	var lin = function (f) { var f0 = f(0); return [ f0, f(1) - f0 ]; };
	var along = function (s) { return dot([ add(A, uB, s)[0] - Ai[0], add(A, uB, s)[1] - Ai[1] ], uB); };
	var axis = function (face, mid) { return function (s) { var x = cross(add(A, uB, s), nB, face, ub); return dot([ x[0] - mid[0], x[1] - mid[1] ], ub); }; };
	var walls = [ function (s) { return along(s) - rH - cutA - p.gap; }, function (s) { return dist(Ai, WB) - cutB - p.gap - along(s) - rH; },
		function (s) { return reach - axis(D, M)(s); }, function (s) { return reach + axis(D, M)(s); },
		function (s) { return reach - axis(Di, Mi)(s); }, function (s) { return reach + axis(Di, Mi)(s); } ];
	var lo = -Infinity, hi = Infinity;
	walls.forEach(function (f) { var c = lin(f); if (c[1] > 0) lo = Math.max(lo, -c[0] / c[1]); else hi = Math.min(hi, -c[0] / c[1]); });
	var fits = winFits && hi > lo, s = Math.max(lo, Math.min(hi, p.kd * L / 2));
	var profile = roundedArea([ C, A, B, add(B, nB, t), D.concat([ p.rj ]), E.concat([ p.rj ]), add(C, nC, t) ]);
	var win = winFits ? roundedArea([ Ai.concat([ p.rw ]), WC.concat([ p.rw ]), WB.concat([ p.rw ]) ]) : 0;
	var hole = PI * rh * rh * t + PI * hc / 3 * (rH * rH + rH * rh + rh * rh) - PI * rh * rh * hc;
	var slotV = 0;
	if (fits) {
		var slot = 2 * Math.max(Math.abs(axis(D, M)(s)), Math.abs(axis(Di, Mi)(s))) + p.head + p.play;
		slotV = ((slot - p.slotW) * p.slotW + PI * p.slotW * p.slotW / 4) * t;
	}
	return { volume : (profile - win) * p.w - (fits ? 4 : 2) * hole - slotV - 4 * p.rEnd * p.rEnd * (1 - PI / 4) * t,
		genus : 2 + (winFits ? 1 : 0) + (fits ? 3 : 0), at : fits ? s : null, quarter : p.kd * L / 2 };
}

// the values the graph gives its number nodes (sa, fits, winFits...), evaluated by the library from the compiled model's
// parameters: what the part is built from
function evaluated(d) {
	var lib = require('../../dist/index.js'), P = lib.Graph.compile(d).parameters, v = {}, left = Object.keys(P);
	for (var pass = 0; pass < 50 && left.length; pass++) {
		left = left.filter(function (k) {
			try { v[k] = typeof P[k] == 'number' ? P[k] : lib.Expr.evaluate(String(P[k]), v); return false; } catch (e) { return true; }
		});
	}
	left.should.eql([]);
	return v;
}

module.exports = { FILE : FILE, doc : doc, numbers : numbers, expected : expected, evaluated : evaluated };
