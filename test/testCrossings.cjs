// Crossings of plane curves (#327): one test per degenerate case, the counts that the theory gives for a line and a
// circle and for two circles, the same answers from the NURBS path, and the symmetry of the result.
const should = require('should');
const verb = require('../dist/index.js').default;

const { Crossings, CrossingError, Make, Divide } = verb.eval;
const TOL = 1e-6;
const seg = (from, to) => ({ kind : 'segment', from, to });
const circle = (centre, radius) => ({ kind : 'circle', centre, radius });
const arc = (centre, radius, start, sweep) => ({ kind : 'arc', centre, radius, start, sweep });
const nurbs = curve => ({ kind : 'nurbs', curve });
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const points = r => r.filter(c => c.kind === 'point');

// the NURBS form of a primitive, through the library's own constructors (not Crossings' internal one)
function asNurbs(c) {
	if (c.kind === 'segment') return nurbs(Make.polyline([ c.from, c.to ]));
	if (c.kind === 'circle') return nurbs(Make.arc(c.centre, [ 1, 0 ], [ 0, 1 ], c.radius, 0, 2 * Math.PI));
	const a = c.start * Math.PI / 180, b = (c.start + c.sweep) * Math.PI / 180;
	const n = Make.arc(c.centre, [ 1, 0 ], [ 0, 1 ], c.radius, Math.min(a, b), Math.max(a, b));
	return nurbs(c.sweep < 0 ? verb.eval.Modify.curveReverse(n) : n);
}

// distance from a point to a primitive, in closed form, to check that a result lies on both curves
function distTo(c, p) {
	if (c.kind === 'segment') {
		const d = [ c.to[0] - c.from[0], c.to[1] - c.from[1] ];
		const t = Math.max(0, Math.min(1, ((p[0] - c.from[0]) * d[0] + (p[1] - c.from[1]) * d[1]) / (d[0] * d[0] + d[1] * d[1])));
		return dist(p, [ c.from[0] + t * d[0], c.from[1] + t * d[1] ]);
	}
	const radial = Math.abs(dist(p, c.centre) - c.radius);
	if (c.kind === 'circle') return radial;
	// an arc: radial inside its angular range, else the nearer end
	const ang = Math.atan2(p[1] - c.centre[1], p[0] - c.centre[0]) * 180 / Math.PI;
	const turned = (((Math.sign(c.sweep) * (ang - c.start)) % 360) + 360) % 360;
	if (turned <= Math.abs(c.sweep)) return radial;
	const end = a => [ c.centre[0] + c.radius * Math.cos(a * Math.PI / 180), c.centre[1] + c.radius * Math.sin(a * Math.PI / 180) ];
	return Math.min(dist(p, end(c.start)), dist(p, end(c.start + c.sweep)));
}

describe('Crossings of plane curves (#327)', () => {

	describe('transversal crossings', () => {
		it('two segments crossing in an X meet at their exact intersection', () => {
			const r = Crossings.of(seg([ 0, 0 ], [ 2, 2 ]), seg([ 0, 2 ], [ 2, 0 ]), TOL);
			r.length.should.equal(1);
			r[0].should.match({ kind : 'point', contact : 'cross', u0 : 0.5, u1 : 0.5, end0 : null, end1 : null });
			r[0].point0.should.eql([ 1, 1 ]);
		});

		it('a line meets a circle at d < r − tol in two crossings on both curves to 1e-15', () => {
			const r = Crossings.of(seg([ -2, 0.5 ], [ 2, 0.5 ]), circle([ 0, 0 ], 1), TOL);
			r.map(c => c.contact).should.eql([ 'cross', 'cross' ]);
			const x = Math.sqrt(0.75);
			dist(r[0].point0, [ -x, 0.5 ]).should.be.below(1e-15);
			dist(r[1].point0, [ x, 0.5 ]).should.be.below(1e-15);
			r[0].u1.should.be.approximately(150, 1e-12);
			r[1].u1.should.be.approximately(30, 1e-12);
		});
	});

	describe('counts that match the theory', () => {
		// a line at distance d from the centre of a circle of radius r: 2 crossings when d < r − tol, one touch when
		// r − tol ≤ d ≤ r + tol, none beyond. Margins of 1e-3 tol on either side of each threshold.
		const r = 1, cases = [];
		for (const d of [ 0, 0.3, 0.7, 0.99, 1.5 ]) cases.push([ d, d < r - TOL ? 2 : d > r + TOL ? 0 : 1 ]);
		for (const k of [ -1.001, -0.999, 0, 0.999, 1.001 ]) cases.push([ r + k * TOL, k < -1 ? 2 : k > 1 ? 0 : 1 ]);
		for (const [ d, n ] of cases) {
			it(`line at d = ${ d } from a circle of radius 1 meets it ${ n } time(s)`, () => {
				const res = Crossings.of(seg([ -3, d ], [ 3, d ]), circle([ 0, 0 ], r), TOL);
				res.length.should.equal(n);
				for (const c of res) {
					c.contact.should.equal(n === 2 ? 'cross' : 'touch');
					distTo(circle([ 0, 0 ], r), c.point0).should.be.belowOrEqual(TOL);
					if (n === 2) Math.abs(dist(c.point0, [ 0, 0 ]) - r).should.be.below(1e-15);
					if (n === 1) c.point0.should.eql([ 0, d ]); // the foot of the centre, exactly
				}
			});
		}

		// two circles of radii 1 and 0.6 with centres D apart: none when D > 1.6 + tol, a touch at 1.6 ± tol, two
		// crossings between 0.4 + tol and 1.6 − tol, a touch at 0.4 ± tol, none inside
		const r0 = 1, r1 = 0.6, cc = [];
		for (const D of [ 0.1, 0.5, 1, 1.5, 2 ]) cc.push([ D, D < 0.4 - TOL || D > 1.6 + TOL ? 0 : D > 0.4 + TOL && D < 1.6 - TOL ? 2 : 1 ]);
		for (const T of [ 0.4, 1.6 ]) for (const k of [ -1.001, -0.999, 0.999, 1.001 ]) {
			const n = Math.abs(k) < 1 ? 1 : (T === 0.4) === (k > 0) ? 2 : 0;
			cc.push([ T + k * TOL, n ]);
		}
		for (const [ D, n ] of cc) {
			it(`circles of radii 1 and 0.6 at ${ D } apart meet ${ n } time(s)`, () => {
				const res = Crossings.of(circle([ 0, 0 ], r0), circle([ D, 0 ], r1), TOL);
				res.length.should.equal(n);
				for (const c of res) {
					c.contact.should.equal(n === 2 ? 'cross' : 'touch');
					distTo(circle([ D, 0 ], r1), c.point0).should.be.belowOrEqual(TOL);
					if (n === 2) {
						// both points on both circles to round-off, mirror images about the line of centres
						Math.abs(dist(c.point0, [ 0, 0 ]) - r0).should.be.below(1e-15);
						Math.abs(dist(c.point0, [ D, 0 ]) - r1).should.be.below(1e-14);
					}
				}
				if (n === 2) res[0].point0[1].should.be.approximately(-res[1].point0[1], 1e-15);
			});
		}
	});

	describe('degenerate cases', () => {
		it('tangent contact: a line on a circle is one touch at the exact foot', () => {
			const r = Crossings.of(seg([ -2, 1 ], [ 2, 1 ]), circle([ 0, 0 ], 1), TOL);
			r.length.should.equal(1);
			r[0].should.match({ kind : 'point', contact : 'touch', u0 : 0.5, u1 : 90 });
			r[0].point0.should.eql([ 0, 1 ]);
			r[0].point1.should.eql([ 0, 1 ]);
		});

		it('tangent contact: circles touching outside and inside are one touch each', () => {
			const out = Crossings.of(circle([ 0, 0 ], 1), circle([ 2, 0 ], 1), TOL);
			out.length.should.equal(1);
			out[0].should.match({ contact : 'touch', u0 : 0, u1 : 180 });
			out[0].point0.should.eql([ 1, 0 ]);
			const inside = Crossings.of(circle([ 0, 0 ], 2), circle([ 1, 0 ], 1), TOL);
			inside.length.should.equal(1);
			inside[0].should.match({ contact : 'touch', u0 : 0, u1 : 0 });
			inside[0].point0.should.eql([ 2, 0 ]);
		});

		it('a tangent within tol that dips across is still one touch, not two crossings', () => {
			const r = Crossings.of(seg([ -2, 1 - TOL / 2 ], [ 2, 1 - TOL / 2 ]), circle([ 0, 0 ], 1), TOL);
			r.map(c => c.contact).should.eql([ 'touch' ]);
		});

		it('collinear overlap, same and opposite directions, with matched parameters', () => {
			const same = Crossings.of(seg([ 0, 0 ], [ 2, 0 ]), seg([ 1, 0 ], [ 3, 0 ]), TOL);
			same.should.eql([ { kind : 'overlap', u0 : [ 0.5, 1 ], u1 : [ 0, 0.5 ], sameDirection : true } ]);
			const opp = Crossings.of(seg([ 0, 0 ], [ 2, 0 ]), seg([ 3, 0 ], [ 1, 0 ]), TOL);
			opp.should.eql([ { kind : 'overlap', u0 : [ 0.5, 1 ], u1 : [ 1, 0.5 ], sameDirection : false } ]);
		});

		it('collinear segments that only meet end to end give one end point, not an overlap', () => {
			const r = Crossings.of(seg([ 0, 0 ], [ 1, 0 ]), seg([ 1, 0 ], [ 2, 0 ]), TOL);
			r.should.have.length(1);
			r[0].should.match({ kind : 'point', contact : 'end', u0 : 1, u1 : 0, end0 : 'end', end1 : 'start' });
		});

		it('arcs of one circle overlap on their common part; an arc on a circle overlaps across its seam', () => {
			Crossings.of(arc([ 0, 0 ], 1, 0, 90), arc([ 0, 0 ], 1, 45, 90), TOL)
				.should.eql([ { kind : 'overlap', u0 : [ 45, 90 ], u1 : [ 0, 45 ], sameDirection : true } ]);
			Crossings.of(arc([ 0, 0 ], 1, 300, 90), circle([ 0, 0 ], 1), TOL)
				.should.eql([ { kind : 'overlap', u0 : [ 0, 90 ], u1 : [ 300, 390 ], sameDirection : true } ]);
			const cw = Crossings.of(arc([ 0, 0 ], 1, 90, -90), circle([ 0, 0 ], 1), TOL);
			cw.should.eql([ { kind : 'overlap', u0 : [ 0, 90 ], u1 : [ 90, 0 ], sameDirection : false } ]);
			Crossings.of(circle([ 0, 0 ], 1), circle([ 0, 0 ], 1), TOL)
				.should.eql([ { kind : 'overlap', u0 : [ 0, 360 ], u1 : [ 0, 360 ], sameDirection : true } ]);
		});

		it('T-junction: a segment ending on another is one end point, exactly at its end', () => {
			const r = Crossings.of(seg([ 0, 0 ], [ 2, 0 ]), seg([ 1, 0 ], [ 1, 1 ]), TOL);
			r.should.have.length(1);
			r[0].should.match({ contact : 'end', u0 : 0.5, u1 : 0, end0 : null, end1 : 'start' });
			r[0].point1.should.eql([ 1, 0 ]);
		});

		it('an end lying on a curve: an arc ending on a line, a segment starting on a circle', () => {
			const a = Crossings.of(arc([ 0, 0 ], 1, 0, 90), seg([ -2, 0 ], [ 2, 0 ]), TOL);
			a.should.have.length(1);
			a[0].should.match({ contact : 'end', u0 : 0, u1 : 0.75, end0 : 'start', end1 : null });
			a[0].point0.should.eql([ 1, 0 ]);
			const s = Crossings.of(seg([ 0, 1 ], [ 0, 3 ]), circle([ 0, 0 ], 1), TOL);
			s.should.have.length(1);
			s[0].should.match({ contact : 'end', u0 : 0, u1 : 90, end0 : 'start', end1 : null });
		});

		it('an end short of a curve by less than tol still lies on it; by more, it does not', () => {
			Crossings.of(seg([ 0, 0 ], [ 2, 0 ]), seg([ 1, 0.9 * TOL ], [ 1, 1 ]), TOL).map(c => c.contact).should.eql([ 'end' ]);
			Crossings.of(seg([ 0, 0 ], [ 2, 0 ]), seg([ 1, 1.1 * TOL ], [ 1, 1 ]), TOL).should.have.length(0);
		});

		it('a shared corner names both ends', () => {
			const r = Crossings.of(seg([ 0, 0 ], [ 2, 0 ]), seg([ 2, 0 ], [ 2, 1 ]), TOL);
			r.should.have.length(1);
			r[0].should.match({ contact : 'end', u0 : 1, u1 : 0, end0 : 'end', end1 : 'start' });
		});

		it('a segment ending at a shallow angle within tol of another is one end point, not a crossing and an end', () => {
			// the carrier lines cross 0.5 beyond the end; the end itself is 0.5·1e-6·... within tol of the first segment
			const slope = TOL, r = Crossings.of(seg([ 0, 0 ], [ 2, 0 ]), seg([ 1, slope * 0.5 ], [ 0.2, slope * 1.3 ]), TOL);
			r.should.have.length(1);
			r[0].contact.should.equal('end');
		});
	});

	describe('the NURBS path', () => {
		const pairs = [
			[ 'an X of segments', seg([ 0, 0 ], [ 2, 2 ]), seg([ 0, 2 ], [ 2, 0 ]) ],
			[ 'a line crossing a circle', seg([ -2, 0.5 ], [ 2, 0.5 ]), circle([ 0, 0 ], 1) ],
			[ 'a line tangent to a circle', seg([ -2, 1 ], [ 2, 1 ]), circle([ 0, 0 ], 1) ],
			[ 'two crossing circles', circle([ 0, 0 ], 1), circle([ 1.5, 0 ], 1) ],
			[ 'two circles touching outside', circle([ 0, 0 ], 1), circle([ 2, 0 ], 1) ],
			[ 'collinear segments', seg([ 0, 0 ], [ 2, 0 ]), seg([ 3, 0 ], [ 1, 0 ]) ],
			[ 'a T-junction', seg([ 0, 0 ], [ 2, 0 ]), seg([ 1, 0 ], [ 1, 1 ]) ],
			[ 'an arc ending on a line', arc([ 0, 0 ], 1, 0, 90), seg([ -2, 0 ], [ 2, 0 ]) ],
			[ 'two arcs of one circle', arc([ 0, 0 ], 1, 0, 90), arc([ 0, 0 ], 1, 45, 90) ],
		];
		for (const [ name, a, b ] of pairs) {
			it(`finds what the closed form finds for ${ name }, NURBS against NURBS and mixed`, () => {
				const want = Crossings.of(a, b, TOL);
				for (const [ x, y ] of [ [ asNurbs(a), asNurbs(b) ], [ a, asNurbs(b) ], [ asNurbs(a), b ] ]) {
					const got = Crossings.of(x, y, TOL);
					got.map(c => c.kind + (c.contact ?? '')).should.eql(want.map(c => c.kind + (c.contact ?? '')));
					got.forEach((g, i) => {
						const w = want[i];
						if (g.kind === 'point') {
							dist(g.point0, w.point0).should.be.below(1e-12);
							should(g.end0).equal(w.end0); should(g.end1).equal(w.end1);
							if (x.kind !== 'nurbs') g.u0.should.be.approximately(w.u0, 1e-9);
							if (y.kind !== 'nurbs') g.u1.should.be.approximately(w.u1, 1e-9);
						} else {
							g.sameDirection.should.equal(w.sameDirection);
							if (x.kind !== 'nurbs') g.u0.forEach((u, k) => u.should.be.approximately(w.u0[k], 1e-9));
							if (y.kind !== 'nurbs') g.u1.forEach((u, k) => u.should.be.approximately(w.u1[k], 1e-9));
						}
					});
				}
			});
		}

		// y = x³ − x for x in [−1.5, 1.5], as a cubic Bézier (exact): it crosses y = 0 at −1, 0 and 1
		const cubic = Make.rationalBezierCurve([ [ -1.5, -1.875 ], [ -0.5, 3.875 ], [ 0.5, -3.875 ], [ 1.5, 1.875 ] ]);

		it('a cubic crosses a line three times, at its roots to 1e-15', () => {
			const r = Crossings.of(nurbs(cubic), seg([ -2, 0 ], [ 2, 0 ]), TOL);
			r.map(c => c.contact).should.eql([ 'cross', 'cross', 'cross' ]);
			r.map(c => c.point0[0]).forEach((x, i) => x.should.be.approximately([ -1, 0, 1 ][i], 1e-15));
			r.forEach(c => Math.abs(c.point0[1]).should.be.below(1e-15));
		});

		it('a parabola touching a line is one touch; a cubic inflecting on its tangent is one cross', () => {
			// y = x², x in [−1, 1]; y = x³, x in [−1, 1]: both tangent to y = 0 at the origin
			const parabola = Make.rationalBezierCurve([ [ -1, 1 ], [ 0, -1 ], [ 1, 1 ] ]);
			const inflect = Make.rationalBezierCurve([ [ -1, -1 ], [ -1 / 3, 0 ], [ 1 / 3, 0 ], [ 1, 1 ] ]);
			const line = seg([ -2, 0 ], [ 2, 0 ]);
			const t = Crossings.of(nurbs(parabola), line, TOL);
			t.map(c => c.contact).should.eql([ 'touch' ]);
			dist(t[0].point0, [ 0, 0 ]).should.be.below(1e-12);
			const c = Crossings.of(nurbs(inflect), line, TOL);
			c.map(x => x.contact).should.eql([ 'cross' ]);
			dist(c[0].point0, [ 0, 0 ]).should.be.below(1e-5); // y = x³ stays within tol for |x| ≤ 1e-2: a flat zone
			Math.abs(c[0].point0[1]).should.be.belowOrEqual(TOL);
		});

		it('a cubic and a piece of itself overlap on that piece', () => {
			const [ left ] = Divide.curveSplit(cubic, 0.25);
			const r = Crossings.of(nurbs(cubic), nurbs(left), TOL);
			r.should.have.length(1);
			r[0].kind.should.equal('overlap');
			r[0].sameDirection.should.equal(true);
			r[0].u0[0].should.equal(0);
			r[0].u0[1].should.be.approximately(0.25, 1e-6);
			r[0].u1[0].should.equal(0);
			r[0].u1[1].should.equal(0.25); // curveSplit keeps the parent's parameters: the piece runs over [0, 0.25]
		});

		it('a straight NURBS run at uneven speed crosses where it really is, not where its chord parameter says', () => {
			// found by CodeRabbit: x(u) = 10u / (1 + 9u) is straight but not linear in u; it reaches x = 0.5 at u = 1/11
			const line = { degree : 1, knots : [ 0, 0, 1, 1 ], controlPoints : [ [ 0, 0, 1 ], [ 10, 0, 10 ] ] };
			const r = Crossings.of(nurbs(line), seg([ 0.5, -1 ], [ 0.5, 1 ]), TOL);
			r.map(c => c.contact).should.eql([ 'cross' ]);
			r[0].u0.should.be.approximately(1 / 11, 1e-15);
			dist(r[0].point0, [ 0.5, 0 ]).should.be.below(1e-15);
		});

		it('an arc keeps its two ends against a NURBS curve, however near they are', () => {
			// found by CodeRabbit: the arc's ends are 1.7e-7 apart; its NURBS form must not be taken for a closed curve
			const a = arc([ 0, 0 ], 1, 0, 359.99999), want = Crossings.of(a, seg([ 1, -1 ], [ 1, 1 ]), TOL);
			want.map(c => c.end0).should.eql([ 'start', 'end' ]);
			Crossings.of(a, asNurbs(seg([ 1, -1 ], [ 1, 1 ])), TOL).map(c => c.end0).should.eql([ 'start', 'end' ]);
		});

		it('an open curve running once round a circle and away gives an overlap inside its own domain', () => {
			// found by CodeRabbit: a line in along y = −1, a whole turn of the unit circle (parameters 1 to 5), a line out
			const w = Math.SQRT1_2, pts = [ [ -2, -1, 1 ], [ -1, -1, 1 ], [ 0, -1, 1 ] ];
			const q = [ [ 1, -1 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ -1, 1 ], [ -1, 0 ], [ -1, -1 ], [ 0, -1 ] ];
			for (let i = 0; i < 4; i++) pts.push([ q[2 * i][0] * w, q[2 * i][1] * w, w ], [ q[2 * i + 1][0], q[2 * i + 1][1], 1 ]);
			pts.push([ 1, -1, 1 ], [ 2, -1, 1 ]);
			const loop = { degree : 2, knots : [ 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6 ], controlPoints : pts };
			const r = Crossings.of(circle([ 0, 0 ], 1), nurbs(loop), TOL);
			r.should.have.length(1);
			r[0].should.match({ kind : 'overlap', sameDirection : true });
			// the turn starts and ends at the bottom, where the lines are tangent: known there to √(2·tol) ≈ 1.4e-3
			r[0].u1[0].should.be.approximately(1, 2e-3);
			r[0].u1[1].should.be.approximately(5, 2e-3);
			// each end of the stretch on the circle matches its end on the open curve, within the contact distance (and the
			// chords' tol/8)
			const onCircle = u => [ Math.cos(u * Math.PI / 180), Math.sin(u * Math.PI / 180) ];
			r[0].u0.forEach((u, k) => dist(onCircle(u), verb.eval.Eval.rationalCurvePoint(loop, r[0].u1[k])).should.be.belowOrEqual(1.25 * TOL));
			r[0].u0[0].should.be.approximately(270, 0.2);
			r[0].u0[1].should.be.approximately(630, 0.2);
		});

		it('an open polyline round a closed square, leaving a gap of 1.5·tol, matches both ends of its stretch', () => {
			// found by CodeRabbit: the far end of the stretch was put one whole period on, not projected
			const d = 0.75 * TOL;
			const poly = p => ({ degree : 1, knots : [ 0, ...p.map((_, i) => i), p.length - 1 ], controlPoints : p.map(q => [ q[0], q[1], 1 ]) });
			const square = poly([ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ] ]);
			const open = poly([ [ 0.5 + d, -1 ], [ 0.5 + d, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ], [ 0.5 - d, 0 ], [ 0.5 - d, -1 ] ]);
			// and the same with a later stretch along part of one edge, whose parameter span is the longest: the loop still wins
			const longer = poly([ [ 0.5 + d, -1 ], [ 0.5 + d, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ], [ 0.5 - d, 0 ], [ 0.5 - d, -1 ], [ 0.2, -1 ], [ 0.2, 0 ], [ 0.4, 0 ], [ 0.4, -1 ] ]);
			for (const b of [ open, longer ]) {
				const r = Crossings.of(nurbs(square), nurbs(b), TOL);
				r.should.have.length(1);
				r[0].kind.should.equal('overlap');
				r[0].u1[0].should.be.approximately(1, 1e-5);
				r[0].u1[1].should.be.approximately(6, 1e-5);
				// the stretch ends where the curves are exactly tol apart: tol, to round-off
				r[0].u0.forEach((u, k) => dist(verb.eval.Eval.rationalCurvePoint(square, u % 4), verb.eval.Eval.rationalCurvePoint(b, r[0].u1[k])).should.be.belowOrEqual(TOL * (1 + 1e-9)));
			}
		});

		it('a segment whose two ends project onto the same point of a circle is one point, not a whole turn', () => {
			// found by CodeRabbit: both projections at 0° once read as a full turn
			const s = seg([ 1 - 0.9 * TOL, 0 ], [ 1 + 0.9 * TOL, 0 ]), c = circle([ 0, 0 ], 1);
			for (const r of [ Crossings.of(s, c, TOL), Crossings.of(c, s, TOL) ]) r.map(x => x.kind).should.eql([ 'point' ]);
		});

		it('the open curve round a circle, turned a quarter, still gives a whole turn across the seam', () => {
			// found by CodeRabbit: the stretch now starts just below 360° and ends just above 0°, and lifting the far end by
			// one period once left an overlap of 0.16°
			const w = Math.SQRT1_2, turn = ([ x, y, h ]) => [ -y, x, h ], pts = [ [ -2, -1, 1 ], [ -1, -1, 1 ], [ 0, -1, 1 ] ];
			const q = [ [ 1, -1 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ -1, 1 ], [ -1, 0 ], [ -1, -1 ], [ 0, -1 ] ];
			for (let i = 0; i < 4; i++) pts.push([ q[2 * i][0] * w, q[2 * i][1] * w, w ], [ q[2 * i + 1][0], q[2 * i + 1][1], 1 ]);
			pts.push([ 1, -1, 1 ], [ 2, -1, 1 ]);
			const loop = { degree : 2, knots : [ 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 6 ], controlPoints : pts.map(turn) };
			const r = Crossings.of(circle([ 0, 0 ], 1), nurbs(loop), TOL);
			r.should.have.length(1);
			r[0].kind.should.equal('overlap');
			(r[0].u0[1] - r[0].u0[0]).should.be.approximately(360, 0.4);
			const onCircle = u => [ Math.cos(u * Math.PI / 180), Math.sin(u * Math.PI / 180) ];
			r[0].u0.forEach((u, k) => dist(onCircle(u), verb.eval.Eval.rationalCurvePoint(loop, r[0].u1[k])).should.be.belowOrEqual(1.25 * TOL));
		});

		it('a short stretch past a closed polyline\'s seam is measured once, not as two pieces', () => {
			// found by CodeRabbit: both ends lifted past the seam once added their distances to it, 0.2·tol + 0.9·tol
			const sq = { degree : 1, knots : [ 0, 0, 1, 2, 3, 4, 5, 5 ],
				controlPoints : [ [ 0.5, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ], [ 0.5, 0 ] ].map(p => [ p[0], p[1], 1 ]) };
			const s = seg([ 0.5 + 0.2 * TOL, -0.5 * TOL ], [ 0.5 + 0.9 * TOL, 0.5 * TOL ]);
			for (const r of [ Crossings.of(s, nurbs(sq), TOL), Crossings.of(nurbs(sq), s, TOL) ]) r.map(x => x.kind).should.eql([ 'point' ]);
		});

		it('a closed square against a closed loop that leaves it in a detour: the overlap leaves the detour out', () => {
			// found by CodeRabbit: the square is wholly within tol of the loop, but not the loop of the square, and a whole
			// period of the loop (detour included) was once reported as shared
			const d = 0.75 * TOL;
			const poly = p => ({ degree : 1, knots : [ 0, ...p.map((_, i) => i), p.length - 1 ], controlPoints : p.map(q => [ q[0], q[1], 1 ]) });
			const square = poly([ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ] ]);
			const detour = poly([ [ 0.5 + d, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ], [ 0.5 - d, 0 ], [ 0.5 - d, -1 ], [ 0.5 + d, -1 ], [ 0.5 + d, 0 ] ]);
			const r = Crossings.of(nurbs(square), nurbs(detour), TOL);
			r.should.have.length(1);
			r[0].should.match({ kind : 'overlap', sameDirection : true });
			// on the loop: from tol down its rising side, round the square, to tol down its falling side (no detour)
			r[0].u1[0].should.be.approximately(8 - TOL, 1e-9);
			r[0].u1[1].should.be.approximately(13 + TOL, 1e-9);
			r[0].u0[0].should.be.approximately(0.5 + d, 1e-9);
			r[0].u0[1].should.be.approximately(4.5 - d, 1e-9);
			r[0].u0.forEach((u, k) => dist(verb.eval.Eval.rationalCurvePoint(square, u % 4), verb.eval.Eval.rationalCurvePoint(detour, r[0].u1[k] % 8)).should.be.belowOrEqual(TOL * (1 + 1e-8)));
			// two closed loops that are wholly within tol of each other still share a whole period
			const again = Crossings.of(nurbs(square), nurbs(poly([ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ] ])), TOL);
			again.should.have.length(1);
			(again[0].u1[1] - again[0].u1[0]).should.be.approximately(4, 1e-12);
		});

		it('a closed curve whose domain does not start at 0 measures a stretch at its seam (no endless recursion)', () => {
			// found by CodeRabbit: with knots from 0.1 to 0.4, round-off at the seam bounced the length between two periods
			const t = 1 / 1024;
			const sq = { degree : 1, knots : [ 0.1, 0.1, 0.2, 0.25, 0.3, 0.4, 0.4 ],
				controlPoints : [ [ 0, 0, 1 ], [ 1, 0, 1 ], [ 1, 1, 1 ], [ 0, 1, 1 ], [ 0, 0, 1 ] ] };
			for (const r of [ Crossings.of(nurbs(sq), seg([ -t, 0 ], [ -1, 0 ]), t), Crossings.of(seg([ -t, 0 ], [ -1, 0 ]), nurbs(sq), t) ]) {
				r.should.have.length(1);
				r[0].should.match({ kind : 'point', contact : 'end' });
			}
		});

		it('the square and the loop with a detour agree on their direction wherever the square\'s seam is', () => {
			// found by CodeRabbit: with the square's seam facing the detour, its direction was read there (at right angles)
			const t = 1 / 1024, d = 0.75 * t, c = 0.5 - 0.25 * t;
			const poly = p => ({ degree : 1, knots : [ 0, ...p.map((_, i) => i), p.length - 1 ], controlPoints : p.map(q => [ q[0], q[1], 1 ]) });
			const detour = poly([ [ 0.5 + d, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ], [ 0.5 - d, 0 ], [ 0.5 - d, -1 ], [ 0.5 + d, -1 ], [ 0.5 + d, 0 ] ]);
			for (const square of [ poly([ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ] ]), poly([ [ c, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ], [ c, 0 ] ]) ]) {
				const r = Crossings.of(nurbs(square), nurbs(detour), t);
				r.should.have.length(1);
				r[0].should.match({ kind : 'overlap', sameDirection : true });
				r[0].u1[0].should.be.approximately(8 - t, 1e-9);
				r[0].u1[1].should.be.approximately(13 + t, 1e-9);
			}
		});

		it('an open polyline that leaves a segment and comes back across a gap under 2·tol: two overlaps, nothing across the gap', () => {
			// found by CodeRabbit: the segment sees one zone, so the stretch between the polyline's two ends was an overlap,
			// detour included. The polyline's own stretches of contact are judged apart, and its corners where it leaves and
			// comes back end an overlap as its ends do (#344): one overlap on each side of the detour, in either order
			const d = 0.75 * TOL;
			const poly = p => ({ degree : 1, knots : [ 0, ...p.map((_, i) => i), p.length - 1 ], controlPoints : p.map(q => [ q[0], q[1], 1 ]) });
			const b = nurbs(poly([ [ 1, 0 ], [ 5 - d, 0 ], [ 5 - d, -1 ], [ 5 + d, -1 ], [ 5 + d, 0 ], [ 9, 0 ] ])), a = seg([ 0, 0 ], [ 10, 0 ]);
			const r = Crossings.of(a, b, TOL);
			r.map(c => c.kind).should.eql([ 'overlap', 'overlap' ]);
			r[0].u0[0].should.be.approximately(0.1, 1e-12);
			r[0].u0[1].should.be.approximately(0.5 - d / 10, 1e-12);
			r[1].u0[0].should.be.approximately(0.5 + d / 10, 1e-12);
			r[1].u0[1].should.be.approximately(0.9, 1e-12);
			r.map(c => c.u1).should.eql([ [ 0, 1 ], [ 4, 5 ] ]);
			// nothing across the detour: the first overlap ends before the second begins
			r[0].u0[1].should.be.below(r[1].u0[0]);
			const s = Crossings.of(b, a, TOL);
			s.map(c => c.kind).should.eql([ 'overlap', 'overlap' ]);
			s.map(c => c.u0).should.eql([ [ 0, 1 ], [ 4, 5 ] ]);
			s[0].u1[0].should.be.approximately(0.1, 1e-12);
			s[1].u1[1].should.be.approximately(0.9, 1e-12);
		});

		describe('a corner of a NURBS curve ends an overlap, like a curve end (#344)', () => {
			const poly = p => ({ degree : 1, knots : [ 0, ...p.map((_, i) => i), p.length - 1 ], controlPoints : p.map(q => [ q[0], q[1], 1 ]) });
			const at = (c, u) => verb.eval.Eval.rationalCurvePoint(c, u);
			// each end of an overlap lies on both curves, within tol of its counterpart
			const matched = (r, c0, c1) => r.u0.forEach((u, k) => dist(at(c0, u), at(c1, r.u1[k])).should.be.belowOrEqual(TOL));

			it('an L-shaped polyline whose first leg lies on a segment: one overlap from x = 1 to x = 9, in both orders', () => {
				const L = poly([ [ 1, 0 ], [ 9, 0 ], [ 9, -5 ] ]), s = seg([ 0, 0 ], [ 10, 0 ]), S = asNurbs(s).curve;
				const r = Crossings.of(s, nurbs(L), TOL);
				r.should.have.length(1);
				r[0].should.match({ kind : 'overlap', sameDirection : true });
				r[0].u0[0].should.be.approximately(0.1, 1e-12);
				r[0].u0[1].should.be.approximately(0.9, 1e-12);
				r[0].u1.should.eql([ 0, 1 ]);
				matched(r[0], S, L);
				const q = Crossings.of(nurbs(L), s, TOL);
				q.should.have.length(1);
				q[0].should.match({ kind : 'overlap', sameDirection : true });
				q[0].u0.should.eql([ 0, 1 ]);
				q[0].u1[0].should.be.approximately(0.1, 1e-12);
				q[0].u1[1].should.be.approximately(0.9, 1e-12);
				matched(q[0], L, S);
				// the same, run backwards: the overlap still runs from the corner to the end
				const back = poly([ [ 9, -5 ], [ 9, 0 ], [ 1, 0 ] ]), t = Crossings.of(s, nurbs(back), TOL);
				t.should.have.length(1);
				t[0].should.match({ kind : 'overlap', sameDirection : false });
				t[0].u1.should.eql([ 2, 1 ]);
			});

			it('a polyline whose middle leg lies on a segment: one overlap between its two corners', () => {
				const Z = poly([ [ 2, 3 ], [ 2, 0 ], [ 7, 0 ], [ 7, -3 ] ]), s = seg([ 0, 0 ], [ 10, 0 ]);
				for (const [ r, mine, theirs ] of [ [ Crossings.of(s, nurbs(Z), TOL)[0], 'u1', 'u0' ], [ Crossings.of(nurbs(Z), s, TOL)[0], 'u0', 'u1' ] ]) {
					r.kind.should.equal('overlap');
					r[mine].should.eql([ 1, 2 ]);
					r[theirs][0].should.be.approximately(0.2, 1e-12);
					r[theirs][1].should.be.approximately(0.7, 1e-12);
				}
				Crossings.of(s, nurbs(Z), TOL).should.have.length(1);
				Crossings.of(nurbs(Z), s, TOL).should.have.length(1);
			});

			it('a closed square against one of its own edges as a segment: one overlap along that edge, in both orders', () => {
				const square = poly([ [ 0, 0 ], [ 1, 0 ], [ 1, 1 ], [ 0, 1 ], [ 0, 0 ] ]), edge = seg([ 1, 0 ], [ 1, 1 ]);
				const r = Crossings.of(nurbs(square), edge, TOL);
				r.should.have.length(1);
				r[0].should.match({ kind : 'overlap', sameDirection : true });
				r[0].u0[0].should.be.approximately(1, 1e-12);
				r[0].u0[1].should.be.approximately(2, 1e-12);
				const q = Crossings.of(edge, nurbs(square), TOL);
				q.should.have.length(1);
				q[0].should.match({ kind : 'overlap', sameDirection : true });
				q[0].u1[0].should.be.approximately(1, 1e-12);
				q[0].u1[1].should.be.approximately(2, 1e-12);
			});

			it('a vertex touching the segment inside a detour stays a touch, in both orders (found by review)', () => {
				// the detour above, with a vertex rising to touch the segment from below in the middle of the gap
				const d = 0.75 * TOL, s = seg([ 0, 0 ], [ 10, 0 ]);
				const b = nurbs(poly([ [ 1, 0 ], [ 5 - d, 0 ], [ 5 - d, -1 ], [ 5, 0 ], [ 5 + d, -1 ], [ 5 + d, 0 ], [ 9, 0 ] ]));
				for (const r of [ Crossings.of(s, b, TOL), Crossings.of(b, s, TOL) ]) r.map(c => c.kind + (c.contact ?? '')).should.eql([ 'overlap', 'pointtouch', 'overlap' ]);
			});

			it('a repeated vertex, or a chamfer shorter than tol, at the corner is still one corner (found by review)', () => {
				const s = seg([ 0, 0 ], [ 10, 0 ]);
				for (const L of [ poly([ [ 1, 0 ], [ 9, 0 ], [ 9, 0 ], [ 9, -5 ] ]), poly([ [ 1, 0 ], [ 9 - 1e-7, 0 ], [ 9, -1e-7 ], [ 9, -5 ] ]) ]) {
					const r = Crossings.of(s, nurbs(L), TOL), q = Crossings.of(nurbs(L), s, TOL);
					r.should.have.length(1); q.should.have.length(1);
					r[0].kind.should.equal('overlap'); q[0].kind.should.equal('overlap');
					r[0].u0[0].should.be.approximately(0.1, 1e-12);
					r[0].u0[1].should.be.approximately(0.9, 1e-7);
					q[0].u1[1].should.be.approximately(0.9, 1e-7);
					matched(r[0], asNurbs(s).curve, L); matched(q[0], L, asNurbs(s).curve);
				}
			});

			it('a corner alone is no end: a polyline\'s vertex on a line still touches or crosses it', () => {
				const s = seg([ 0, 0 ], [ 10, 0 ]);
				const vee = poly([ [ 3, 2 ], [ 5, 0 ], [ 7, 2 ] ]), zig = poly([ [ 3, 2 ], [ 5, 0 ], [ 7, -2 ] ]);
				for (const r of [ Crossings.of(s, nurbs(vee), TOL), Crossings.of(nurbs(vee), s, TOL) ]) r.map(c => c.kind + c.contact).should.eql([ 'pointtouch' ]);
				for (const r of [ Crossings.of(s, nurbs(zig), TOL), Crossings.of(nurbs(zig), s, TOL) ]) r.map(c => c.kind + c.contact).should.eql([ 'pointcross' ]);
			});

			it('a curve that bends away smoothly is unchanged: its start on the segment is one end point (a known limit)', () => {
				// a quadratic starting along the segment and curving off: no corner, so the contact ends where it leaves,
				// which is no end of either curve; the rule still gives one end point, its start
				const smooth = { degree : 2, knots : [ 0, 0, 0, 1, 1, 1 ], controlPoints : [ [ 1, 0, 1 ], [ 5, 0, 1 ], [ 9, 4, 1 ] ] };
				const s = seg([ 0, 0 ], [ 10, 0 ]);
				for (const [ r, key ] of [ [ Crossings.of(s, nurbs(smooth), TOL), 'end1' ], [ Crossings.of(nurbs(smooth), s, TOL), 'end0' ] ]) {
					r.should.have.length(1);
					r[0].should.match({ kind : 'point', contact : 'end', [key] : 'start' });
				}
			});

			it('a turn too small to tell from straight at tol is no corner: the polyline leaves as a smooth curve does', () => {
				// the second leg turns by 1e-9 rad: 4 units along each leg from the knot (the shorter leg), the legs are 4e-9
				// apart, far under tol, so the knot is no corner, and the overlap does not stop there. The second leg leaves the
				// segment only about 1000 units on, which is no end: one end point, as for a smooth departure (the known limit)
				const bent = poly([ [ 1, 0 ], [ 5, 0 ], [ 10005, 1e-5 ] ]), s = seg([ 0, 0 ], [ 2000, 0 ]);
				for (const [ r, key ] of [ [ Crossings.of(s, nurbs(bent), TOL), 'end1' ], [ Crossings.of(nurbs(bent), s, TOL), 'end0' ] ]) {
					r.should.have.length(1);
					r[0].should.match({ kind : 'point', contact : 'end', [key] : 'start' });
				}
			});
		});

		it('refuses curves that are not plane, not finite, or with a weight that is not positive', () => {
			const lift = Make.polyline([ [ 0, 0, 0 ], [ 1, 1, 1 ] ]);
			(() => Crossings.of(nurbs(lift), seg([ 0, 1 ], [ 1, 0 ]), TOL)).should.throw(CrossingError, { reason : 'not-planar' });
			const flat3 = Make.polyline([ [ 0, 0, 0 ], [ 1, 1, 0 ] ]);
			Crossings.of(nurbs(flat3), seg([ 0, 1 ], [ 1, 0 ]), TOL).map(c => c.contact).should.eql([ 'cross' ]);
			const w0 = { degree : 2, knots : [ 0, 0, 0, 1, 1, 1 ], controlPoints : [ [ 0, 0, 1 ], [ 0, 0, 0 ], [ 1, 0, 1 ] ] };
			(() => Crossings.of(nurbs(w0), seg([ 0, 1 ], [ 1, 0 ]), TOL)).should.throw(CrossingError, { reason : 'bad-weight' });
		});
	});

	describe('input and symmetry', () => {
		it('names what it refuses: tolerance, short curves, non-finite values', () => {
			(() => Crossings.of(seg([ 0, 0 ], [ 1, 0 ]), seg([ 0, 1 ], [ 1, 0 ]), 0)).should.throw(CrossingError, { reason : 'bad-tolerance' });
			(() => Crossings.of(seg([ 0, 0 ], [ TOL / 2, 0 ]), seg([ 0, 1 ], [ 1, 0 ]), TOL)).should.throw(CrossingError, { reason : 'too-short' });
			(() => Crossings.of(circle([ 0, 0 ], TOL), seg([ 0, 1 ], [ 1, 0 ]), TOL)).should.throw(CrossingError, { reason : 'too-short' });
			(() => Crossings.of(seg([ 0, NaN ], [ 1, 0 ]), seg([ 0, 1 ], [ 1, 0 ]), TOL)).should.throw(CrossingError, { reason : 'not-finite' });
			(() => Crossings.of(arc([ 0, 0 ], 1, 0, 400), seg([ 0, 1 ], [ 1, 0 ]), TOL)).should.throw(CrossingError, { reason : 'not-finite' });
			// a whole turn has no ends: it is a circle, not an arc
			(() => Crossings.of(arc([ 0, 0 ], 1, 0, 360), seg([ 1, -1 ], [ 1, 1 ]), TOL)).should.throw(CrossingError, { reason : 'not-finite' });
			(() => Crossings.of(arc([ 0, 0 ], 1, 30, -360), seg([ 1, -1 ], [ 1, 1 ]), TOL)).should.throw(CrossingError, { reason : 'not-finite' });
		});

		it('a 45° corner whose ends are just over tol apart is never an overlap; each end lies on the other, in either order', () => {
			// found by review: the end of the first projects 1.2·tol inside the second, but only 0.85·tol along itself; the
			// two ends are 1.2·tol apart, so they are no corner: each is an end point on the other curve, its pair within tol
			const a = seg([ 1, 0 ], [ 0.5, 0.5 + 1.2 * TOL ]), b = seg([ 0.5, 1 ], [ 0.5, 0.5 ]);
			for (const r of [ Crossings.of(a, b, TOL), Crossings.of(b, a, TOL) ]) {
				r.map(c => c.kind + c.contact).should.eql([ 'pointend', 'pointend' ]);
				r.map(c => (c.end0 ? 'a' : '') + (c.end1 ? 'b' : '')).sort().should.eql([ 'a', 'b' ]);
				r.forEach(c => dist(c.point0, c.point1).should.be.belowOrEqual(TOL));
			}
			const c = seg([ 0, 0 ], [ 1, 0 ]), d = seg([ 1 - 1.2 * TOL, 0 ], [ 2 - 1.2 * TOL, 1 ]);
			for (const r of [ Crossings.of(c, d, TOL), Crossings.of(d, c, TOL) ]) {
				r.map(x => x.kind + x.contact).should.eql([ 'pointend', 'pointend' ]);
				r.forEach(x => dist(x.point0, x.point1).should.be.belowOrEqual(TOL));
			}
		});

		it('two ends each on the other curve but more than tol apart give two end points, each pair within tol', () => {
			// found by CodeRabbit: one zone holds both starts, 1.2·tol apart; a single point could not keep its pair within tol
			const a = seg([ 0, 0 ], [ 1, 0 ]), b = seg([ 0.8 * TOL, 0.9 * TOL ], [ 0.8 * TOL, -1 ]);
			for (const r of [ Crossings.of(a, b, TOL), Crossings.of(b, a, TOL) ]) {
				r.should.have.length(2);
				r.forEach(c => { c.contact.should.equal('end'); dist(c.point0, c.point1).should.be.belowOrEqual(TOL); });
			}
		});

		it('a short segment across a circle\'s seam is one point, not an overlap measured the long way round', () => {
			// found by CodeRabbit: its contact runs 1.8·tol along the segment but 0.2·tol along the circle, across 0°
			const s = seg([ 1 - 0.9 * TOL, -0.1 * TOL ], [ 1 + 0.9 * TOL, 0.1 * TOL ]), c = circle([ 0, 0 ], 1);
			for (const r of [ Crossings.of(s, c, TOL), Crossings.of(c, s, TOL) ]) r.map(x => x.kind).should.eql([ 'point' ]);
		});

		it('of(a, b) and of(b, a) find the same points, swapped, on 300 drawn pairs', () => {
			// a fixed linear congruential generator: the same 300 pairs on every run
			let s = 12345;
			const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
			const pick = () => {
				const k = rnd();
				const p = () => [ Math.round(rnd() * 8) / 2, Math.round(rnd() * 8) / 2 ];
				if (k < 0.4) { let a = p(), b = p(); while (dist(a, b) === 0) b = p(); return seg(a, b); }
				if (k < 0.7) return circle(p(), 0.5 + Math.round(rnd() * 4) / 2);
				return arc(p(), 0.5 + Math.round(rnd() * 4) / 2, 45 * Math.round(rnd() * 8), 45 * (1 + Math.round(rnd() * 6)) * (rnd() < 0.5 ? -1 : 1));
			};
			let seen = 0;
			for (let i = 0; i < 300; i++) {
				const a = pick(), b = pick(), ab = points(Crossings.of(a, b, TOL)), ba = points(Crossings.of(b, a, TOL));
				ab.length.should.equal(ba.length, `pair ${ i }: ${ JSON.stringify([ a, b ]) }`);
				for (const c of ab) {
					seen++;
					distTo(a, c.point0).should.be.belowOrEqual(TOL);
					distTo(b, c.point1).should.be.belowOrEqual(TOL);
					ba.some(d => d.contact === c.contact && dist(d.point1, c.point0) <= 2 * TOL && d.end0 === c.end1 && d.end1 === c.end0)
						.should.equal(true, `pair ${ i }: ${ JSON.stringify([ a, b, c ]) }`);
				}
			}
			seen.should.be.above(100);
		});

		it('of(a, b) and of(b, a) agree, overlaps included, on 2000 pairs jittered by ±1.5 tol', () => {
			let s = 777;
			const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
			const j = () => (rnd() * 2 - 1) * 1.5 * TOL;
			const p = () => [ Math.round(rnd() * 4) / 2 + j(), Math.round(rnd() * 4) / 2 + j() ];
			const pick = () => {
				const k = rnd();
				if (k < 0.5) { const a = p(); let b = p(); while (dist(a, b) < 0.1) b = p(); return seg(a, b); }
				if (k < 0.75) return circle(p(), 0.5 + Math.round(rnd() * 2) / 2 + j());
				return arc(p(), 0.5 + Math.round(rnd() * 2) / 2 + j(), 45 * Math.round(rnd() * 8), 45 * (1 + Math.round(rnd() * 6)) * (rnd() < 0.5 ? -1 : 1));
			};
			const sig = r => r.map(c => c.kind === 'point' ? c.contact : 'overlap').sort().join(',');
			let overlaps = 0;
			for (let i = 0; i < 2000; i++) {
				const a = pick(), b = pick(), ab = Crossings.of(a, b, TOL), ba = Crossings.of(b, a, TOL);
				sig(ab).should.equal(sig(ba), `pair ${ i }: ${ JSON.stringify([ a, b ]) }`);
				overlaps += ab.filter(c => c.kind === 'overlap').length;
			}
			overlaps.should.be.above(5);
		});
	});
});
