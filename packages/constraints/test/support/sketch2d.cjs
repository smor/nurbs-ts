// A small 2D sketch written with @nurbs-ts/constraints, for the diagnosis's tests and its check page (#321): points,
// lines, the usual constraints, the three motions of the plane, and Jackson and Owen's combinatorial count. The package
// knows no geometry; this file is the geometry a sketch client (#322) will bring.

'use strict';

/**
 * A sketch: `point(name, x, y)` declares a point, `line(name, a, b)` a line x = a y + b (Jackson and Owen's form, which
 * every line that is not horizontal has), and the constraint helpers add named constraints. `motions(values)` gives the
 * velocity of every variable under the two translations and the rotation about the origin.
 */
function sketch(lib) {
	const s = new lib.System();
	const points = [], lines = [];
	const self = {
		system : s, points, lines,
		point(name, x, y) {
			const p = { name, kind : 'point', x : s.variable(`${name}.x`, x), y : s.variable(`${name}.y`, y) };
			points.push(p);
			return p;
		},
		line(name, a, b) {
			const l = { name, kind : 'line', a : s.variable(`${name}.a`, a), b : s.variable(`${name}.b`, b) };
			lines.push(l);
			return l;
		},
		fix(name, p, x, y) { s.fix(`${name}.x`, p.x, x); s.fix(`${name}.y`, p.y, y); },
		fixX(name, p, x) { s.fix(name, p.x, x); },
		fixY(name, p, y) { s.fix(name, p.y, y); },
		horizontal(name, p, q) { s.merge(name, p.y, q.y); },
		vertical(name, p, q) { s.merge(name, p.x, q.x); },
		coincident(name, p, q) { s.merge(`${name}.x`, p.x, q.x); s.merge(`${name}.y`, p.y, q.y); },
		/** |pq| = d. */
		distance(name, p, q, d) { s.equation(name, distance(p, q, d)); },
		/** The signed distance from p to l equals d: (x − a y − b) / sqrt(1 + a²) − d. */
		onLine(name, p, l, d = 0) {
			const e = p.x.expr.minus(l.a.expr.times(p.y.expr)).minus(l.b.expr).div(l.a.expr.square().plus(1).sqrt());
			s.equation(name, d === 0 ? e : e.minus(d));
		},
		/** The angle from l to m has tangent t: (a_l − a_m) / (1 + a_l a_m) − t (the tangent of atan a_l − atan a_m). */
		angle(name, l, m, t) {
			s.equation(name, l.a.expr.minus(m.a.expr).div(l.a.expr.times(m.a.expr).plus(1)).minus(t));
		},
		/** The element of each point and line, for rigidParts and fixedRelative. */
		elements() {
			return [ ...points.map(p => ({ name : p.name, variables : [ p.x, p.y ] })),
				...lines.map(l => ({ name : l.name, variables : [ l.a, l.b ] })) ];
		},
		/**
		 * The velocities of the three motions of the plane at `values`: slide along x, slide along y, turn about the
		 * origin. A point (x, y) moves at (1, 0), (0, 1) and (−y, x). A line x = a y + b moves at (0, 1), (0, −a) and
		 * (−(1 + a²), −a b): under the turn by ε, (x, y) goes to (x − ε y, y + ε x), and the line through the turned
		 * points is x = (a − ε (1 + a²)) y + b − ε a b to first order.
		 */
		motions(values) {
			const n = s.variables.length;
			const tx = new Float64Array(n), ty = new Float64Array(n), rot = new Float64Array(n);
			for (const p of points) {
				tx[p.x.index] = 1; ty[p.y.index] = 1;
				rot[p.x.index] = -values[p.y.index]; rot[p.y.index] = values[p.x.index];
			}
			for (const l of lines) {
				const a = values[l.a.index], b = values[l.b.index];
				tx[l.b.index] = 1; ty[l.b.index] = -a;
				rot[l.a.index] = -(1 + a * a); rot[l.b.index] = -a * b;
			}
			return [ { name : 'slide along x', velocity : tx }, { name : 'slide along y', velocity : ty },
				{ name : 'turn about the origin', velocity : rot } ];
		},
	};
	return self;
}

function distance(p, q, d) {
	return p.x.expr.minus(q.x.expr).square().plus(p.y.expr.minus(q.y.expr).square()).sqrt().minus(d);
}

/** A reproducible generator of numbers in [0, 1) (a 32-bit linear congruential generator, Numerical Recipes). */
function seeded(seed) {
	let x = seed >>> 0;
	return () => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x / 4294967296; };
}

/**
 * Jackson and Owen's count for a point–line graph ("A characterisation of the generic rigidity of 2-dimensional
 * point–line frameworks", J. Combin. Theory Ser. B 119, 2016, Theorem 4.8; Handbook of Geometric Constraint Systems
 * Principles, 2018, ch. 22). Edges are { u, v } pairs of vertex ids, with `isLine(id)`. A set S of edges is independent
 * when every nonempty S' ⊆ S has |S'| ≤ ρ(S') + ν_L(S') − 1, where ν_P and ν_L count the points and lines S' touches
 * and ρ(S') is the least Σ (2 ν_P(A_i) + ν_L(A_i) − 2) over the partitions of S' into parts A_i (their Lemma 3.5). The
 * count is computed by brute force over subsets (fine for a dozen edges), and the greedy independent set in the given
 * order is returned: true for an edge kept, false for one that depends on the earlier ones.
 */
function jacksonOwen(edges, isLine) {
	const m = edges.length;
	if (m > 14) throw new Error('jacksonOwen: brute force is for a dozen edges');
	const nu = (mask) => {
		const ps = new Set(), ls = new Set();
		for (let i = 0; i < m; i++) if (mask & (1 << i)) for (const x of [ edges[i].u, edges[i].v ]) (isLine(x) ? ls : ps).add(x);
		return { p : ps.size, l : ls.size };
	};
	const g = new Map(), rho = new Map([ [ 0, 0 ] ]);
	const gOf = (mask) => { if (!g.has(mask)) { const c = nu(mask); g.set(mask, 2 * c.p + c.l - 2); } return g.get(mask); };
	// ρ(S) = min over the part T holding S's lowest edge of g(T) + ρ(S \ T)
	const rhoOf = (mask) => {
		if (rho.has(mask)) return rho.get(mask);
		const low = mask & -mask, rest = mask ^ low;
		let best = Infinity;
		for (let sub = rest; ; sub = (sub - 1) & rest) {
			const t = sub | low;
			best = Math.min(best, gOf(t) + rhoOf(mask ^ t));
			if (sub === 0) break;
		}
		rho.set(mask, best);
		return best;
	};
	const popcount = (x) => { let c = 0; while (x) { x &= x - 1; c++; } return c; };
	const ok = (mask) => popcount(mask) <= rhoOf(mask) + nu(mask).l - 1;
	let kept = 0;
	return edges.map((_, i) => {
		const e = 1 << i, all = kept | e;
		// independent when every subset holding the new edge passes (the subsets without it passed already)
		for (let sub = kept; ; sub = (sub - 1) & kept) {
			if (!ok(sub | e)) return false;
			if (sub === 0) break;
		}
		kept = all;
		return true;
	});
}

module.exports = { sketch, seeded, jacksonOwen, distance };
