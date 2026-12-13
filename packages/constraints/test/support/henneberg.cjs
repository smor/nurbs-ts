// Henneberg graphs for the solver's corpus (#320): minimally rigid frameworks of points and distances in the plane,
// grown from one fixed edge by the two Henneberg moves (L. Henneberg, "Die graphische Statik der starren Systeme", 1911;
// see also Sitharam, St. John and Sidman, "Handbook of Geometric Constraint Systems Principles", 2018, ch. 1):
//   type I:  a new vertex joined by two distances to two existing vertices;
//   type II: an existing distance (u, w) removed, and a new vertex joined to u, w and a third vertex.
// Both keep the count 2n - 3 of a minimally rigid (Laman) graph; type II makes graphs that no sequence of type I moves
// builds, so the corpus is not only triangle-decomposable.
//
// Each case is drawn from its seed alone (a fixed 32-bit generator, mulberry32), so the corpus in
// fixtures/henneberg-seeds.json is the same on every machine. Vertices 0 and 1 are fixed (both coordinates), which
// takes away the three rigid motions and the base distance between them; the other vertices start from the generating
// positions moved by up to `jitter` in each coordinate.

'use strict';

// mulberry32 (T. Ettinger, public domain): a small generator with a 32-bit state, enough to draw test cases
function mulberry32(seed) {
	let a = seed >>> 0;
	return function() {
		a = (a + 0x6D2B79F5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

// |sin| of the angle at p between the directions to q and r: kept away from 0 so no vertex is drawn nearly aligned
// with the two it hangs from (an ill-conditioned framework, whose solution could jump branch for a small start error)
function sinAt(p, q, r) {
	const ax = q[0] - p[0], ay = q[1] - p[1], bx = r[0] - p[0], by = r[1] - p[1];
	return Math.abs(ax * by - ay * bx) / Math.sqrt((ax * ax + ay * ay) * (bx * bx + by * by));
}

/**
 * The case of a seed: `vertices` points, `edges` [i, j, distance] with the base edge (0, 1) left out, the generating
 * `positions`, and the `start` positions (vertices 0 and 1 at their generating positions, the others moved).
 */
function henneberg(seed, vertices, { size = 100, jitter = 0.5, typeII = 0.3, minSin = 0.3 } = {}) {
	const rnd = mulberry32(seed);
	const pick = n => Math.floor(rnd() * n);
	const pos = [ [ 0, 0 ], [ size * (0.4 + 0.2 * rnd()), 0 ] ];
	let edges = [ ];        // [i, j], the base edge (0, 1) is implied by the two fixed vertices
	while (pos.length < vertices) {
		const k = pos.length;
		const useII = edges.length > 0 && rnd() < typeII;
		let p, u, w, third = -1, removed = -1;
		for (let tries = 0; ; tries++) {
			if (tries > 1000) throw new Error(`henneberg(${seed}): no well-shaped vertex after 1000 draws`);
			if (useII) {
				removed = pick(edges.length);
				[ u, w ] = edges[removed];
				do third = pick(k); while (third === u || third === w);
			} else {
				u = pick(k);
				do w = pick(k); while (w === u);
			}
			p = [ size * rnd(), size * rnd() ];
			if (sinAt(p, pos[u], pos[w]) < minSin) continue;
			if (useII && (sinAt(p, pos[u], pos[third]) < minSin || sinAt(p, pos[w], pos[third]) < minSin)) continue;
			break;
		}
		if (useII) edges.splice(removed, 1);
		pos.push(p);
		edges.push([ u, k ], [ w, k ]);
		if (useII) edges.push([ third, k ]);
	}
	const d = (i, j) => Math.sqrt((pos[i][0] - pos[j][0]) ** 2 + (pos[i][1] - pos[j][1]) ** 2);
	const start = pos.map((p, i) => i < 2 ? p.slice() : [ p[0] + jitter * (2 * rnd() - 1), p[1] + jitter * (2 * rnd() - 1) ]);
	return { seed, vertices, edges : edges.map(([ i, j ]) => [ i, j, d(i, j) ]), positions : pos, start };
}

/** The case as a system of @nurbs-ts/constraints: variables `p<i>.x`, `p<i>.y`; fixes of p0 and p1; one distance per edge. */
function toSystem(c, lib) {
	const s = new lib.System();
	const p = c.start.map((q, i) => ({ x : s.variable(`p${i}.x`, q[0]), y : s.variable(`p${i}.y`, q[1]) }));
	for (const i of [ 0, 1 ]) { s.fix(`fix p${i}.x`, p[i].x, c.start[i][0]); s.fix(`fix p${i}.y`, p[i].y, c.start[i][1]); }
	for (const [ i, j, dist ] of c.edges)
		s.equation(`d(p${i},p${j})`, p[i].x.expr.minus(p[j].x.expr).square().plus(p[i].y.expr.minus(p[j].y.expr).square()).sqrt().minus(dist));
	return { system : s, points : p };
}

/** The case as PlaneGCS primitives (points fixed or free, `p2p_distance` constraints). */
function toPlaneGcs(c) {
	return [
		...c.start.map((q, i) => ({ id : `p${i}`, type : 'point', x : q[0], y : q[1], fixed : i < 2 })),
		...c.edges.map(([ i, j, dist ], e) => ({ id : `d${e}`, type : 'p2p_distance', p1_id : `p${i}`, p2_id : `p${j}`, distance : dist })),
	];
}

module.exports = { henneberg, toSystem, toPlaneGcs, mulberry32 };
