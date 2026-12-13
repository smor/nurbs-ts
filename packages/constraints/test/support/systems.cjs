// Small systems shared by the solver's tests and its check page (#320): a triangle from three distances, a four-bar
// linkage driven by its crank, both written with @nurbs-ts/constraints, and their closed forms, computed here from the
// classical formulas (never from the solver).

'use strict';

/** The distance |pq| - d as an expression, p and q points of variables {x, y}. */
function distance(p, q, d) {
	return p.x.expr.minus(q.x.expr).square().plus(p.y.expr.minus(q.y.expr).square()).sqrt().minus(d);
}

function point(s, name, x, y) { return { x : s.variable(`${name}.x`, x), y : s.variable(`${name}.y`, y) }; }

/**
 * A triangle with sides a = |BC|, b = |CA|, c = |AB|: A fixed at the origin, B on the x axis (its y fixed), C free,
 * started from rough positions on the upper side.
 */
function triangle(lib, a, b, c, start = { b : [ c * 1.1, 0 ], c : [ c * 0.3, b * 0.8 ] }) {
	const s = new lib.System();
	const A = point(s, 'A', 0, 0), B = point(s, 'B', start.b[0], start.b[1]), C = point(s, 'C', start.c[0], start.c[1]);
	s.fix('A.x = 0', A.x, 0);
	s.fix('A.y = 0', A.y, 0);
	s.fix('B.y = 0', B.y, 0);
	s.equation('|AB| = c', distance(A, B, c));
	s.equation('|BC| = a', distance(B, C, a));
	s.equation('|CA| = b', distance(C, A, b));
	return s;
}

/** The triangle's closed form: B = (c, 0), C = ((b² + c² - a²) / 2c, +sqrt(b² - Cx²)). */
function triangleClosedForm(a, b, c) {
	const cx = (b * b + c * c - a * a) / (2 * c);
	return { B : [ c, 0 ], C : [ cx, Math.sqrt(b * b - cx * cx) ] };
}

/**
 * A four-bar linkage: ground pivots A = (0, 0) and D = (ground, 0), crank AB, coupler BC, rocker CD. With `theta` the
 * crank is driven: B lies on the ray of angle theta from A (the equation sin θ B.x - cos θ B.y = 0, linear in B), which
 * leaves no degree of freedom; without it the linkage keeps its one degree of freedom.
 */
function fourBar(lib, { crank = 2, coupler = 4, rocker = 3, ground = 4, theta = null, start }) {
	const s = new lib.System();
	const A = point(s, 'A', 0, 0), D = point(s, 'D', ground, 0);
	const B = point(s, 'B', start.B[0], start.B[1]), C = point(s, 'C', start.C[0], start.C[1]);
	s.fix('A.x = 0', A.x, 0);
	s.fix('A.y = 0', A.y, 0);
	s.fix('D.x = ground', D.x, ground);
	s.fix('D.y = 0', D.y, 0);
	s.equation('|AB| = crank', distance(A, B, crank));
	s.equation('|BC| = coupler', distance(B, C, coupler));
	s.equation('|CD| = rocker', distance(C, D, rocker));
	if (theta !== null) s.equation('crank angle', B.x.expr.times(Math.sin(theta)).minus(B.y.expr.times(Math.cos(theta))));
	return { system : s, A, B, C, D };
}

/** The two intersections of the circles (p, r) and (q, R), or null when they do not meet. */
function circles(p, r, q, R) {
	const dx = q[0] - p[0], dy = q[1] - p[1], d = Math.sqrt(dx * dx + dy * dy);
	const along = (d * d + r * r - R * R) / (2 * d), h2 = r * r - along * along;
	if (h2 < 0) return null;
	const h = Math.sqrt(h2), mx = p[0] + along * dx / d, my = p[1] + along * dy / d;
	return [ [ mx - h * dy / d, my + h * dx / d ], [ mx + h * dy / d, my - h * dx / d ] ];
}

/** The bits of a Float64Array, as a hex string: two results are equal bit for bit when these are equal. */
function bits(values) { return Buffer.from(values.buffer, values.byteOffset, values.byteLength).toString('hex'); }

module.exports = { distance, point, triangle, triangleClosedForm, fourBar, circles, bits };
