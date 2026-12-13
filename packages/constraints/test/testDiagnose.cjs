var should = require('should');
var lib = require('@nurbs-ts/constraints');
var { sketch, seeded, jacksonOwen } = require('./support/sketch2d.cjs');
var { bits } = require('./support/systems.cjs');
var perf = require('../../../test/support/perf.cjs');

// The diagnosis (#321): the rank of the full Jacobian at the solved point, its free directions split into displacements
// and flexions, its dependent groups as fundamental circuits in document order (redundant or in conflict), and the
// rigid parts. Expected values come from the geometry of each sketch, worked out by hand in the comments.

// J v for a direction v: every row of the full Jacobian, recomputed here from the constraints, applied to v
function jv(system, values, v) {
	return system.constraints.map(function(c){
		if (c.kind === 'merge') return v[c.a] - v[c.b];
		if (c.kind === 'fix') return v[c.variable];
		return c.expr.variables().reduce(function(s, i){ return s + c.expr.derivative(i).evaluate(values) * v[i]; }, 0);
	});
}
function maxAbs(a) { return a.reduce(function(m, x){ return Math.max(m, Math.abs(x)); }, 0); }

// A rectangle ABCD, A fixed at the origin, its sides held by two horizontals and two verticals (merges, which the solver
// eliminates), its width and height by distances, and a diagonal |AC| on top: one dimension too many. `only` keeps the
// constraints of those names; `order` permutes the declarations.
var RECTANGLE = [ 'A.x', 'A.y', 'AB horizontal', 'DC horizontal', 'AD vertical', 'BC vertical', 'width', 'height', 'diagonal' ];
function rectangle(diagonal, opts) {
	opts = opts || {};
	var k = sketch(lib);
	var A = k.point('A', 0, 0), B = k.point('B', 9, 0.5), C = k.point('C', 9.5, 4.6), D = k.point('D', 0.3, 5.2);
	var add = {
		'A.x' : function(){ k.fixX('A.x', A, 0); },
		'A.y' : function(){ k.fixY('A.y', A, 0); },
		'AB horizontal' : function(){ k.horizontal('AB horizontal', A, B); },
		'DC horizontal' : function(){ k.horizontal('DC horizontal', D, C); },
		'AD vertical' : function(){ k.vertical('AD vertical', A, D); },
		'BC vertical' : function(){ k.vertical('BC vertical', B, C); },
		'width' : function(){ k.distance('width', A, B, 10); },
		'height' : function(){ k.distance('height', A, D, 5); },
		'diagonal' : function(){ k.distance('diagonal', A, C, diagonal); },
		'width again' : function(){ k.distance('width again', A, B, opts.widthAgain); },
	};
	(opts.order || RECTANGLE.concat(opts.widthAgain === undefined ? [] : [ 'width again' ])).forEach(function(name){
		if (!opts.only || opts.only.indexOf(name) >= 0) add[name]();
	});
	return k;
}
function diagnosed(k) {
	var r = lib.solve(k.system);
	return { solved : r, d : lib.diagnose(k.system, r.values, { motions : k.motions(r.values) }) };
}

describe("diagnose (packages/constraints, #321)", function(){
	describe('a rectangle with one dimension too many', function(){
		// The diagonal is fixed by the width and the height through C = (B.x, D.y): its row is the combination of the
		// width's (B.x), the height's (D.y) and the merges that carry them to C, BC vertical and DC horizontal. A's fixes
		// are not in it (A's part of the diagonal is the opposite of C's, which the width and the height cancel), nor
		// are AB horizontal and AD vertical (the width's row has no A.y part when AB is horizontal).
		var GROUP = [ 'DC horizontal', 'BC vertical', 'width', 'height', 'diagonal' ];

		it('consistent (diagonal √125): rank 8 of 8 variables, nothing free, one redundant group of five, eliminated merges included', function(){
			var t = diagnosed(rectangle(Math.sqrt(125)));
			t.solved.status.should.equal('solved');
			t.d.variables.should.equal(8);
			t.d.rank.should.equal(8);
			t.d.freedom.should.equal(0);
			t.d.displacements.should.eql([]);
			t.d.flexions.should.eql([]);
			t.d.groups.should.eql([ { kind : 'redundant', constraint : 'diagonal', group : GROUP } ]);
			t.d.independent.should.eql(RECTANGLE.slice(0, 8));
			t.d.rankGap.should.equal(0);
			// the ninth singular value is a true zero, the eighth is not small: a clear gap at the threshold
			t.d.singularValues.length.should.equal(8);
			t.d.singularValues[7].should.be.above(0.1);
		});

		it('inconsistent (diagonal 12, where √125 ≈ 11.18 fits): the same group, now in conflict', function(){
			var t = diagnosed(rectangle(12));
			t.solved.status.should.equal('not-converged');
			t.d.groups.should.eql([ { kind : 'conflict', constraint : 'diagonal', group : GROUP } ]);
			t.d.freedom.should.equal(0);
		});

		it('gives the same group whatever the order of the constraints; the one named is the latest of the group', function(){
			var rnd = seeded(321);
			for (var trial = 0; trial < 30; trial++) {
				var order = RECTANGLE.slice();
				for (var i = order.length - 1; i > 0; i--) { var j = Math.floor(rnd() * (i + 1)); var x = order[i]; order[i] = order[j]; order[j] = x; }
				[ Math.sqrt(125), 12 ].forEach(function(diagonal){
					var d = diagnosed(rectangle(diagonal, { order : order })).d;
					d.groups.length.should.equal(1, order.join(', '));
					var expected = order.filter(function(n){ return GROUP.indexOf(n) >= 0; });
					d.groups[0].group.should.eql(expected, order.join(', '));
					d.groups[0].constraint.should.equal(expected[expected.length - 1]);
					d.groups[0].kind.should.equal(diagonal === 12 ? 'conflict' : 'redundant');
				});
			}
		});

		it('two dimensions too many give two groups, each minimal: without any one of its constraints, the rest is independent', function(){
			var d = diagnosed(rectangle(Math.sqrt(125), { widthAgain : 10 })).d;
			d.groups.should.eql([
				{ kind : 'redundant', constraint : 'diagonal', group : [ 'DC horizontal', 'BC vertical', 'width', 'height', 'diagonal' ] },
				// the second width depends on the first alone: the fundamental circuit is the smallest group, not one mixed
				// with the diagonal's, which a vector of the kernel of Jᵀ would give
				{ kind : 'redundant', constraint : 'width again', group : [ 'width', 'width again' ] },
			]);
			d.groups.forEach(function(g){
				g.group.forEach(function(left){
					var rest = g.group.filter(function(n){ return n !== left; });
					var sub = diagnosed(rectangle(Math.sqrt(125), { widthAgain : 10, only : rest.concat([ 'A.x', 'A.y' ]) })).d;
					sub.groups.should.eql([], 'without ' + left);
				});
			});
		});
	});

	describe('the merges and fixes put back as rows agree with the register of the elimination', function(){
		function check(build, expected) {
			var k = sketch(lib); build(k);
			var r = lib.solve(k.system);
			var d = lib.diagnose(k.system, r.values);
			var fromRegister = r.register.map(function(e){ return { kind : e.kind, constraint : e.constraint, group : e.group }; });
			fromRegister.should.eql(expected);
			d.groups.should.eql(expected);
		}
		it('a cycle of horizontals is redundant, by its three names', function(){
			check(function(k){
				var A = k.point('A', 0, 0), B = k.point('B', 1, 0.1), C = k.point('C', 2, 0.3);
				k.fix('A', A, 0, 0); k.fixX('B.x', B, 1); k.fixX('C.x', C, 2);
				k.horizontal('AB', A, B); k.horizontal('BC', B, C); k.horizontal('CA', C, A);
			}, [ { kind : 'redundant', constraint : 'CA', group : [ 'AB', 'BC', 'CA' ] } ]);
		});
		it('a value fixed twice through a merge: redundant when equal, a conflict when not', function(){
			[ [ 3, 'redundant' ], [ 4, 'conflict' ] ].forEach(function(c){
				check(function(k){
					var A = k.point('A', 0, 3), B = k.point('B', 1, 3);
					k.fixX('A.x', A, 0); k.fixX('B.x', B, 1);
					k.fixY('A.y = 3', A, 3); k.fixY('B.y', B, c[0]); k.horizontal('AB', A, B);
				}, [ { kind : c[1], constraint : 'AB', group : [ 'A.y = 3', 'B.y', 'AB' ] } ]);
			});
		});
	});

	describe('free directions: displacements and flexions', function(){
		it('a triangle of three distances, nothing fixed: 3 free directions, the 3 motions of the plane, no flexion, one rigid part', function(){
			var k = sketch(lib);
			var A = k.point('A', 0, 0), B = k.point('B', 4.2, 0.1), C = k.point('C', 1, 2.9);
			k.distance('|AB| = 4', A, B, 4); k.distance('|BC| = 3', B, C, 3); k.distance('|CA| = 5', C, A, 5);
			var t = diagnosed(k);
			t.d.freedom.should.equal(3);
			t.d.displacements.map(function(x){ return x.of; }).should.eql([
				[ { motion : 'slide along x', weight : 1 } ],
				[ { motion : 'slide along y', weight : 1 } ],
				[ { motion : 'turn about the origin', weight : 1 } ] ]);
			t.d.flexions.should.eql([]);
			lib.rigidParts(t.d, k.elements()).should.eql([ { elements : [ 'A', 'B', 'C' ] } ]);
			lib.fixedRelative(t.d, [ A.x, A.y ], [ C.x, C.y ]).should.be.true();
		});

		it('a point fixed at (1, 2) and two distances: one free direction, the turn about (1, 2), written as motions', function(){
			// the turn about (1, 2) moves a point p at (−(p.y − 2), p.x − 1) = turn about the origin + 2 × slide along x
			// − 1 × slide along y; led by the first motion it needs: slide along x + ½ turn − ½ slide along y
			var k = sketch(lib);
			var P = k.point('P', 1, 2), Q = k.point('Q', 4, 6.2), R = k.point('R', -1, 5);
			k.fix('P', P, 1, 2); k.distance('|PQ| = 5', P, Q, 5); k.distance('|QR| = 5', Q, R, 5); k.distance('|RP| = 3', R, P, 3);
			var t = diagnosed(k);
			t.d.freedom.should.equal(1);
			t.d.flexions.should.eql([]);
			var of = t.d.displacements[0].of;
			of.map(function(w){ return w.motion; }).should.eql([ 'slide along x', 'slide along y', 'turn about the origin' ]);
			of[0].weight.should.equal(1);
			of[1].weight.should.be.approximately(-0.5, 1e-12);
			of[2].weight.should.be.approximately(0.5, 1e-12);
			// P does not move in it
			t.d.displacements[0].moves.map(function(m){ return m.variable; }).should.not.containEql('P.x');
		});

		it('a four-bar with fixed ground pivots: one flexion, B turning about A and C about D, and its four bars as rigid parts', function(){
			var k = sketch(lib);
			var A = k.point('A', 0, 0), B = k.point('B', 0.3, 2), C = k.point('C', 3, 2.8), D = k.point('D', 4, 0);
			k.fix('A', A, 0, 0); k.fix('D', D, 4, 0);
			k.distance('crank', A, B, 2); k.distance('coupler', B, C, 4); k.distance('rocker', C, D, 3);
			var t = diagnosed(k), x = t.solved.values;
			t.d.freedom.should.equal(1);
			t.d.displacements.should.eql([]);
			t.d.flexions.length.should.equal(1);
			var f = t.d.flexions[0], v = f.vector;
			f.lead.should.equal('B.x');
			f.moves.map(function(m){ return m.variable; }).should.eql([ 'B.x', 'B.y', 'C.x', 'C.y' ]);
			maxAbs(jv(k.system, x, v)).should.be.below(1e-12);
			// B's velocity is perpendicular to AB, C's to DC, and B and C move alike along BC (the coupler keeps its length)
			var p = function(n){ return x[k.system.find(n).index]; };
			var vel = function(n){ return [ v[k.system.find(n + '.x').index], v[k.system.find(n + '.y').index] ]; };
			var B0 = [ p('B.x'), p('B.y') ], C0 = [ p('C.x'), p('C.y') ];
			(vel('B')[0] * B0[0] + vel('B')[1] * B0[1]).should.be.approximately(0, 1e-12);
			(vel('C')[0] * (C0[0] - 4) + vel('C')[1] * C0[1]).should.be.approximately(0, 1e-12);
			((vel('C')[0] - vel('B')[0]) * (C0[0] - B0[0]) + (vel('C')[1] - vel('B')[1]) * (C0[1] - B0[1])).should.be.approximately(0, 1e-12);
			lib.rigidParts(t.d, k.elements()).should.eql([
				{ elements : [ 'A', 'B' ] }, { elements : [ 'A', 'D' ] }, { elements : [ 'B', 'C' ] }, { elements : [ 'C', 'D' ] } ]);
			lib.fixedRelative(t.d, [ A.x, A.y ], [ B.x, B.y ]).should.be.true();
			lib.fixedRelative(t.d, [ A.x, A.y ], [ C.x, C.y ]).should.be.false();
			lib.fixedRelative(t.d, [ B.x, B.y ], [ D.x, D.y ]).should.be.false();
		});

		it('the same four-bar floating (no fix): 4 free directions, 3 displacements and the flexion, written with A and B held', function(){
			// the pins are A.x, A.y (the slides) and B.x (the turn): with them still, B cannot move either, since its
			// velocity is perpendicular to AB; so the flexion moves C and D only, with the bar AB standing where it is
			var k = sketch(lib);
			var A = k.point('A', 0, 0), B = k.point('B', 0.3, 2), C = k.point('C', 3, 2.8), D = k.point('D', 4, 0);
			k.distance('ground', A, D, 4); k.distance('crank', A, B, 2); k.distance('coupler', B, C, 4); k.distance('rocker', C, D, 3);
			var t = diagnosed(k);
			t.d.freedom.should.equal(4);
			t.d.displacements.length.should.equal(3);
			t.d.flexions.length.should.equal(1);
			var moving = t.d.flexions[0].moves.map(function(m){ return m.variable; });
			moving.should.eql([ 'C.x', 'C.y', 'D.x', 'D.y' ]);
			t.d.flexions[0].lead.should.equal('C.x');
			t.d.displacements[0].moves.should.eql([ 'A.x', 'B.x', 'C.x', 'D.x' ].map(function(n){ return { variable : n, rate : 1 }; }));
			maxAbs(jv(k.system, t.solved.values, t.d.flexions[0].vector)).should.be.below(1e-12);
		});

		it('every free direction is in the kernel, and the motions of the test sketch are free for a floating sketch of points and lines', function(){
			var k = sketch(lib);
			var p = k.point('p', 1, 2), q = k.point('q', -2, 0.5), l = k.line('l', 0.4, 1), m = k.line('m', -1.5, 3);
			k.onLine('p on l', p, l, 0.3); k.distance('|pq|', p, q, 3.5); k.angle('l to m', l, m, 0.7);
			var x = k.system.variables.map(function(v){ return v.start; });
			k.motions(x).forEach(function(mo){ maxAbs(jv(k.system, x, mo.velocity)).should.be.below(1e-12, mo.name); });
			var d = lib.diagnose(k.system, x, { motions : k.motions(x) });
			d.freedom.should.equal(8 - 3);
			d.displacements.length.should.equal(3);
			d.displacements.concat(d.flexions).forEach(function(f){ maxAbs(jv(k.system, x, f.vector)).should.be.below(1e-12); });
		});
	});

	describe('counts and rigidity in the degenerate cases', function(){
		function counts(build) {
			var k = sketch(lib); build(k);
			var x = k.system.variables.map(function(v){ return v.start; });
			var d = lib.diagnose(k.system, x, { motions : k.motions(x) });
			return [ d.freedom, d.displacements.length, d.flexions.length ];
		}
		it('displacements and flexions always add up to the freedom, even where motions move nothing or coincide', function(){
			// a free point: 2 free directions, both slides (the turn about the origin of a point at (1, 2) is a slide too)
			counts(function(k){ k.point('p', 1, 2); }).should.eql([ 2, 2, 0 ]);
			// a free point at the origin: the turn moves nothing
			counts(function(k){ k.point('p', 0, 0); }).should.eql([ 2, 2, 0 ]);
			// a free line: 2 free directions, both displacements
			counts(function(k){ k.line('l', 0.5, 1); }).should.eql([ 2, 2, 0 ]);
			// two points merged into one
			counts(function(k){ var p = k.point('p', 1, 2), q = k.point('q', 1, 2); k.coincident('p = q', p, q); }).should.eql([ 2, 2, 0 ]);
			// two parallel lines: the two slides both move only the offsets b. 3 free: the turn, one slide, and the gap
			// between the lines (a flexion)
			counts(function(k){ var l = k.line('l', 0.5, 1), m = k.line('m', 0.5, 3); k.angle('l ∥ m', l, m, 0); }).should.eql([ 3, 2, 1 ]);
			// a fixed point: nothing free (its turn about itself, written with the slides, cancels to rounding)
			counts(function(k){ var p = k.point('p', 1, 2); k.fix('p', p, 1, 2); }).should.eql([ 0, 0, 0 ]);
		});

		it('on 1200 random sketches of points and lines, at scales from 1e-3 to 1e6, displacements and flexions add up to the freedom', function(){
			var bad = [];
			[ 1e-3, 1, 1e3, 1e6 ].forEach(function(L){
				for (var seed = 1; seed <= 300; seed++) {
					var rnd = seeded(seed), k = sketch(lib), ps = [], ls = [];
					var np = 1 + Math.floor(rnd() * 4), nl = Math.floor(rnd() * 3);
					for (var i = 0; i < np; i++) ps.push(k.point('p' + i, rnd() < 0.2 ? 0 : (rnd() * 4 - 2) * L, rnd() < 0.2 ? 0 : (rnd() * 4 - 2) * L));
					for (var i = 0; i < nl; i++) ls.push(k.line('l' + i, rnd() * 2 - 1, (rnd() * 4 - 2) * L));
					var nc = Math.floor(rnd() * 6);
					for (var c = 0; c < nc; c++) {
						var t = rnd(), p = ps[Math.floor(rnd() * np)], q = ps[Math.floor(rnd() * np)];
						if (t < 0.25 && p !== q) k.distance('d' + c, p, q, (0.5 + rnd()) * L);
						else if (t < 0.4 && p !== q) k.coincident('c' + c, p, q);
						else if (t < 0.55 && ls.length) k.onLine('o' + c, p, ls[Math.floor(rnd() * nl)]);
						else if (t < 0.7 && ls.length > 1) k.angle('a' + c, ls[0], ls[1], 0);
						else if (t < 0.8) k.fix('f' + c, p, p.x.start, p.y.start);
						else if (t < 0.9 && p !== q) k.horizontal('h' + c, p, q);
						else if (p !== q) k.vertical('v' + c, p, q);
					}
					var x = lib.solve(k.system).values;
					var d = lib.diagnose(k.system, x, { motions : k.motions(x) });
					if (d.displacements.length + d.flexions.length !== d.freedom) bad.push(L + '/' + seed);
				}
			});
			bad.should.eql([]);
		});

		it('without motions, a fixed element is rigid: the four-bar\'s fixed pivots are fixed relative to each other, and form the only part', function(){
			var k = sketch(lib);
			var A = k.point('A', 0, 0), B = k.point('B', 0.3, 2), C = k.point('C', 3, 2.8), D = k.point('D', 4, 0);
			k.fix('A', A, 0, 0); k.fix('D', D, 4, 0);
			k.distance('crank', A, B, 2); k.distance('coupler', B, C, 4); k.distance('rocker', C, D, 3);
			var d = lib.diagnose(k.system, lib.solve(k.system).values);
			d.flexions.length.should.equal(1);
			lib.fixedRelative(d, [ A.x, A.y ], [ D.x, D.y ]).should.be.true();
			lib.fixedRelative(d, [ A.x, A.y ], [ B.x, B.y ]).should.be.false();
			lib.rigidParts(d, k.elements()).should.eql([ { elements : [ 'A', 'D' ] } ]);
		});

		it('rigidity does not depend on the unit: the four-bar a million times larger has the same four parts', function(){
			var k = sketch(lib), L = 1e6;
			var A = k.point('A', 0, 0), B = k.point('B', 0.3 * L, 2 * L), C = k.point('C', 3 * L, 2.8 * L), D = k.point('D', 4 * L, 0);
			k.fix('A', A, 0, 0); k.fix('D', D, 4 * L, 0);
			k.distance('crank', A, B, 2 * L); k.distance('coupler', B, C, 4 * L); k.distance('rocker', C, D, 3 * L);
			var x = lib.solve(k.system).values;
			var d = lib.diagnose(k.system, x, { motions : k.motions(x) });
			lib.rigidParts(d, k.elements()).map(function(p){ return p.elements.join(''); }).should.eql([ 'AB', 'AD', 'BC', 'CD' ]);
		});

		it('two equal widths stay redundant beside a wrong diagonal: a group is judged on its own constraints', function(){
			// at the least-squares point, the diagonal's error spreads onto the first width, which both groups share
			var d = diagnosed(rectangle(12, { widthAgain : 10 })).d;
			d.groups.should.eql([
				{ kind : 'conflict', constraint : 'diagonal', group : [ 'DC horizontal', 'BC vertical', 'width', 'height', 'diagonal' ] },
				{ kind : 'redundant', constraint : 'width again', group : [ 'width', 'width again' ] },
			]);
			// with distances (curved constraints): C at (3, 4) from |AC| = 5, |BC| = √41 and C.x = 3 is redundant, and
			// stays so beside a C.y that does not fit, however far off; only C.y's group conflicts
			[ 4.0001, 4.01, 4.5 ].forEach(function(cy){
				var k = sketch(lib);
				var A = k.point('A', 0, 0), B = k.point('B', 8, 0), C = k.point('C', 2.5, 4.4);
				k.fix('A', A, 0, 0); k.fix('B', B, 8, 0);
				k.distance('AC', A, C, 5); k.distance('BC', B, C, Math.sqrt(41)); k.fixX('C.x = 3', C, 3); k.fixY('C.y', C, cy);
				var t = diagnosed(k);
				t.d.groups.map(function(g){ return g.kind + ' ' + g.constraint; }).should.eql([ 'redundant C.x = 3', 'conflict C.y' ], 'C.y = ' + cy);
			});
			// and two widths that differ conflict, the diagonal fitting the first
			diagnosed(rectangle(Math.sqrt(125), { widthAgain : 10.5 })).d.groups[1].should.eql(
				{ kind : 'conflict', constraint : 'width again', group : [ 'width', 'width again' ] });
		});
	});

	describe('Jackson and Owen\'s count for points and lines', function(){
		it('three lines tied by three angles depend on one another (the angles of a triangle add up to 180°), though Laman\'s 2n − 3 calls them independent', function(){
			var k = sketch(lib);
			var t = function(a, b){ return (a - b) / (1 + a * b); };
			var l = k.line('l', 0.2, 0), m = k.line('m', 1.3, 1), n = k.line('n', -0.7, 2);
			k.angle('l to m', l, m, t(0.2, 1.3)); k.angle('m to n', m, n, t(1.3, -0.7)); k.angle('n to l', n, l, t(-0.7, 0.2));
			var x = k.system.variables.map(function(v){ return v.start; });
			var d = lib.diagnose(k.system, x, { motions : k.motions(x) });
			d.groups.should.eql([ { kind : 'redundant', constraint : 'n to l', group : [ 'l to m', 'm to n', 'n to l' ] } ]);
			jacksonOwen([ { u : 'l', v : 'm' }, { u : 'm', v : 'n' }, { u : 'n', v : 'l' } ], function(){ return true; })
				.should.eql([ true, true, false ]);
			// 6 variables, rank 2: the 3 motions, and one flexion (the triangle the lines make grows or shrinks)
			d.freedom.should.equal(4);
			d.displacements.length.should.equal(3);
			d.flexions.length.should.equal(1);
		});

		it('on 300 point-and-line sketches with generic values, the rank keeps and drops exactly the constraints the count does', function(){
			var rnd = seeded(321), dependent = 0, edges = 0;
			for (var trial = 0; trial < 300; trial++) {
				var k = sketch(lib), vs = [];
				var np = 1 + Math.floor(rnd() * 5), nl = Math.floor(rnd() * 4);
				for (var i = 0; i < np; i++) vs.push(k.point('p' + i, rnd() * 10 - 5, rnd() * 10 - 5));
				for (var i = 0; i < nl; i++) vs.push(k.line('l' + i, rnd() * 4 - 2, rnd() * 10 - 5));
				if (vs.length < 2) continue;
				var m = 3 + Math.floor(rnd() * 10), list = [];
				for (var e = 0; e < m; e++) {
					var u = Math.floor(rnd() * vs.length), w = Math.floor(rnd() * (vs.length - 1));
					if (w >= u) w++;
					var P = vs[u], Q = vs[w], s = function(v){ return v.start; }, name = 'e' + e;
					if (P.kind === 'point' && Q.kind === 'point') k.distance(name, P, Q, Math.hypot(s(P.x) - s(Q.x), s(P.y) - s(Q.y)));
					else if (P.kind === 'line' && Q.kind === 'line') k.angle(name, P, Q, (s(P.a) - s(Q.a)) / (1 + s(P.a) * s(Q.a)));
					else {
						var pt = P.kind === 'point' ? P : Q, ln = P.kind === 'point' ? Q : P;
						k.onLine(name, pt, ln, (s(pt.x) - s(ln.a) * s(pt.y) - s(ln.b)) / Math.sqrt(1 + s(ln.a) * s(ln.a)));
					}
					list.push({ u : P.name, v : Q.name });
				}
				var x = k.system.variables.map(s);
				var d = lib.diagnose(k.system, x, { motions : k.motions(x) });
				var count = jacksonOwen(list, function(id){ return id[0] === 'l'; });
				k.system.constraints.map(function(c){ return d.independent.indexOf(c.name) >= 0; }).should.eql(count, 'sketch ' + trial);
				d.rankGap.should.equal(0);
				d.groups.forEach(function(g){ g.kind.should.equal('redundant'); });
				edges += m; dependent += count.filter(function(b){ return !b; }).length;
			}
			// the corpus exercises both verdicts
			dependent.should.be.above(100);
			(edges - dependent).should.be.above(100);
		});
	});

	describe('edge cases', function(){
		it('a system with no constraint: every variable free', function(){
			var k = sketch(lib); k.point('p', 1, 2);
			var d = lib.diagnose(k.system, [ 1, 2 ]);
			d.rank.should.equal(0); d.freedom.should.equal(2); d.flexions.length.should.equal(2); d.groups.should.eql([]);
		});
		it('a distance between coincident points has no finite gradient: named, and left out', function(){
			var k = sketch(lib); var p = k.point('p', 1, 2), q = k.point('q', 1, 2);
			k.fix('p', p, 1, 2); k.distance('|pq| = 0', p, q, 0);
			var d = lib.diagnose(k.system, [ 1, 2, 1, 2 ]);
			d.notFinite.should.eql([ '|pq| = 0' ]);
			d.rank.should.equal(2);
		});
		it('an equation whose gradient vanishes is a group of its own, redundant where it holds', function(){
			var s = new lib.System(); var x = s.variable('x', 0);
			s.equation('x² = 0', x.expr.square());
			lib.diagnose(s, [ 0 ]).groups.should.eql([ { kind : 'redundant', constraint : 'x² = 0', group : [ 'x² = 0' ] } ]);
			lib.diagnose(s, [ 0 ]).freedom.should.equal(1);
		});
		it('refuses a point of the wrong length or with a value that is not finite, and motions of the wrong length', function(){
			var s = new lib.System(); s.variable('x', 0);
			(function(){ lib.diagnose(s, [ 0, 1 ]); }).should.throw(/1 variables/);
			(function(){ lib.diagnose(s, [ NaN ]); }).should.throw(/not finite/);
			(function(){ lib.diagnose(s, [ 0 ], { motions : [ { name : 'm', velocity : [ 1, 2 ] } ] }); }).should.throw(/2 velocities/);
		});
		it('a merge of a variable with itself is a zero row: a redundant group of its own, the variable still free', function(){
			var s = new lib.System(); var x = s.variable('x', 1);
			s.merge('x = x', x, x);
			var d = lib.diagnose(s, [ 1 ]);
			d.rank.should.equal(0);
			d.groups.should.eql([ { kind : 'redundant', constraint : 'x = x', group : [ 'x = x' ] } ]);
		});
		it('a row of huge entries keeps its direction: x = 0 and 1e200 x = 0 are one group of two', function(){
			var s = new lib.System(); var x = s.variable('x', 0);
			s.equation('x = 0', x.expr); s.equation('1e200 x = 0', x.expr.times(1e200));
			var d = lib.diagnose(s, [ 0 ]);
			d.rank.should.equal(1);
			d.groups.should.eql([ { kind : 'redundant', constraint : '1e200 x = 0', group : [ 'x = 0', '1e200 x = 0' ] } ]);
		});
		it('a row whose length overflows keeps its direction: x + y = 0 and 1.7e308 (x + y) = 0 are one group of two', function(){
			// the row (1.7e308, 1.7e308) has length 2.4e308, past the largest double; it must still be (1, 1)/√2
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0);
			s.equation('x + y = 0', x.expr.plus(y.expr));
			s.equation('1.7e308 (x + y) = 0', x.expr.times(1.7e308).plus(y.expr.times(1.7e308)));
			var d = lib.diagnose(s, [ 0, 0 ]);
			d.rank.should.equal(1);
			d.freedom.should.equal(1);
			d.groups.should.eql([ { kind : 'redundant', constraint : '1.7e308 (x + y) = 0', group : [ 'x + y = 0', '1.7e308 (x + y) = 0' ] } ]);
		});
		it('a motion whose length overflows is still a motion, with a finite weight', function(){
			var s = new lib.System(); var x = s.variable('x', 0); s.variable('y', 0);
			s.equation('x = 0', x.expr);
			var d = lib.diagnose(s, [ 0, 0 ], { motions : [ { name : 'up', velocity : [ 0, 1.7e308 ] }, { name : 'diagonal', velocity : [ 1.7e308, 1.7e308 ] } ] });
			d.displacements.length.should.equal(1);
			d.flexions.length.should.equal(0);
			// the displacement is the client's motion 'up' itself, with weight exactly 1, not a zeroed or infinite vector
			d.displacements[0].of.should.eql([ { motion : 'up', weight : 1 } ]);
			Array.from(d.displacements[0].vector).should.eql([ 0, 1.7e308 ]);
		});
		it('a motion (1.3e308, 1.3e308), whose length overflows, is the displacement and keeps the part rigid', function(){
			// x = y leaves one free direction, (1, 1); the client's motion moves along it, so it is a displacement, not a
			// flexion, and x, y are fixed relative to each other (the rigidity queries read the same unit motion)
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0);
			s.equation('x = y', x.expr.minus(y.expr));
			var d = lib.diagnose(s, [ 0, 0 ], { motions : [ { name : 'diagonal', velocity : [ 1.3e308, 1.3e308 ] } ] });
			d.displacements.length.should.equal(1);
			d.flexions.length.should.equal(0);
			lib.fixedRelative(d, [ x ], [ y ]).should.be.true();
			lib.rigidParts(d, [ { name : 'X', variables : [ x ] }, { name : 'Y', variables : [ y ] } ]).should.eql([ { elements : [ 'X', 'Y' ] } ]);
		});
		it('motions of size 1e-310 give finite weights: x + y = 0 with (1e-310, 0) and (0, 1e-310) moves by weights 1 and -1', function(){
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0);
			s.equation('x + y = 0', x.expr.plus(y.expr));
			var d = lib.diagnose(s, [ 0, 0 ], { motions : [ { name : 'right', velocity : [ 1e-310, 0 ] }, { name : 'up', velocity : [ 0, 1e-310 ] } ] });
			d.displacements.length.should.equal(1);
			d.displacements[0].of.should.eql([ { motion : 'right', weight : 1 }, { motion : 'up', weight : -1 } ]);
			Array.from(d.displacements[0].vector).should.eql([ 1e-310, -1e-310 ]);
		});
		it('a weight that a double holds is found even when a ratio of sizes would not be (1e-300 beside 1e25, 1e300 beside 1e-10)', function(){
			// 1e8 x + y = 0, motions (1e-300, 0) and (0, 1e25): the free direction (1, -1e8) needs a second weight of -1e-317
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0);
			s.equation('1e8 x + y = 0', x.expr.times(1e8).plus(y.expr));
			var d = lib.diagnose(s, [ 0, 0 ], { motions : [ { name : 'right', velocity : [ 1e-300, 0 ] }, { name : 'up', velocity : [ 0, 1e25 ] } ] });
			d.displacements.length.should.equal(1);
			var w = d.displacements[0].of;
			w[0].should.eql({ motion : 'right', weight : 1 });
			// -1e-317 is a subnormal double, held to about 2e6 steps of 5e-324: a relative error near 5e-7 is its own
			w[1].weight.should.be.below(0);
			(w[1].weight / -1e-317).should.be.within(1 - 1e-5, 1 + 1e-5);
			var v = d.displacements[0].vector; (v[1] / v[0] / -1e8).should.be.within(1 - 1e-5, 1 + 1e-5);
			// x + 1e8 y = 0, motions (1e300, 0) and (0, 1e-10): the second weight is about -1e302
			var t = new lib.System(); var a = t.variable('a', 0), b = t.variable('b', 0);
			t.equation('a + 1e8 b = 0', a.expr.plus(b.expr.times(1e8)));
			var e = lib.diagnose(t, [ 0, 0 ], { motions : [ { name : 'right', velocity : [ 1e300, 0 ] }, { name : 'up', velocity : [ 0, 1e-10 ] } ] });
			(e.displacements[0].of[1].weight / -1e302).should.be.within(1 - 1e-12, 1 + 1e-12);
		});
		it('refuses motions whose sizes differ beyond what a double holds, rather than report a weight of Infinity', function(){
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0);
			s.equation('x + y = 0', x.expr.plus(y.expr));
			(function(){ lib.diagnose(s, [ 0, 0 ], { motions : [ { name : 'right', velocity : [ 1e300, 0 ] }, { name : 'up', velocity : [ 0, 1e-300 ] } ] }); })
				.should.throw(/"right" and "up" differ in size/);
		});
		it('two fixes of one variable conflict as soon as their values differ, as in the elimination, even by 5e-11', function(){
			var s = new lib.System(); var x = s.variable('x', 0);
			s.fix('x = 0', x, 0); s.fix('x = 5e-11', x, 5e-11);
			var r = lib.solve(s);
			r.status.should.equal('conflict');
			lib.diagnose(s, r.values).groups.should.eql([ { kind : 'conflict', constraint : 'x = 5e-11', group : [ 'x = 0', 'x = 5e-11' ] } ]);
		});
		it('keeps a small coefficient that the dependency needs: y + 0.1 z = 1 depends on x = 0, x + 2e-9 y = 0 and z = 0', function(){
			// the row (0, 1, 0.1) is about 5e8 (x + 2e-9 y) − 5e8 x + 0.1 z: z's coefficient is 2e-10 of the largest, but
			// without it the rows kept do not give the row
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0), z = s.variable('z', 0);
			s.equation('x = 0', x.expr); s.equation('x + 2e-9 y = 0', x.expr.plus(y.expr.times(2e-9)));
			s.equation('z = 0', z.expr); s.equation('y + 0.1 z = 1', y.expr.plus(z.expr.times(0.1)).minus(1));
			lib.diagnose(s, [ 0, 0, 0 ]).groups.should.eql([
				{ kind : 'conflict', constraint : 'y + 0.1 z = 1', group : [ 'x = 0', 'x + 2e-9 y = 0', 'z = 0', 'y + 0.1 z = 1' ] } ]);
		});
		it('300 fixes repeated by 300 equations: 300 groups of two, in a few hundred milliseconds (the time is the SVD; each group costs O(k²))', function(){
			var s = new lib.System(), vs = [];
			for (var i = 0; i < 300; i++) { vs.push(s.variable('x' + i, i)); s.fix('x' + i + ' fixed', vs[i], i); }
			for (var i = 0; i < 300; i++) s.equation('x' + i + ' again', vs[i].expr.minus(i));
			var t0 = Date.now();
			var d = lib.diagnose(s, lib.solve(s).values);
			d.groups.length.should.equal(300);
			d.groups[299].should.eql({ kind : 'redundant', constraint : 'x299 again', group : [ 'x299 fixed', 'x299 again' ] });
			(Date.now() - t0).should.be.below(perf(3000));
		});
		it('a motion of huge or tiny size is still a motion', function(){
			var s = new lib.System(); s.variable('x', 0);
			[ 1, 1e200, 1e-200 ].forEach(function(size){
				var d = lib.diagnose(s, [ 0 ], { motions : [ { name : 'm', velocity : [ size ] } ] });
				d.displacements.length.should.equal(1, String(size));
				d.flexions.length.should.equal(0, String(size));
			});
		});
		it('the report keeps its own copy of the motions: changing the caller\'s array later changes nothing', function(){
			var s = new lib.System(); var x = s.variable('x', 0);
			var v = Float64Array.of(1);
			var d = lib.diagnose(s, [ 0 ], { motions : [ { name : 'm', velocity : v } ] });
			lib.fixedRelative(d, [ x ], []).should.be.true();
			v[0] = 0;
			lib.fixedRelative(d, [ x ], []).should.be.true();
		});
		it('rigid parts that see fewer motions than the whole: two coincident points beside a free one are one part', function(){
			var k = sketch(lib);
			var A = k.point('A', 1, 2), B = k.point('B', 1, 2); k.point('C', 4, 0);
			k.coincident('A = B', A, B);
			var x = k.system.variables.map(function(v){ return v.start; });
			var d = lib.diagnose(k.system, x, { motions : k.motions(x) });
			lib.rigidParts(d, k.elements()).should.eql([ { elements : [ 'A', 'B' ] } ]);
		});
		it('the anchor test and the whole system\'s motions use the same cutoff', function(){
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0);
			var d = lib.diagnose(s, [ 0, 0 ], { motions : [ { name : 'a', velocity : [ 1, 0 ] }, { name : 'b', velocity : [ 1, 1.7e-9 ] } ] });
			lib.rigidParts(d, [ { name : 'e', variables : [ x, y ] } ]).should.eql([ { elements : [ 'e' ] } ]);
		});
		it('the rigidity queries read their own copies, and refuse a variable of another system', function(){
			var s = new lib.System(); var x = s.variable('x', 0), y = s.variable('y', 0);
			s.fix('x = 0', x, 0);
			var d = lib.diagnose(s, [ 0, 0 ]);
			lib.fixedRelative(d, [ x ], []).should.be.true();
			d.kernel.forEach(function(k){ k.fill(0); });
			lib.fixedRelative(d, [ y ], []).should.be.false();
			var other = new lib.System(); other.variable('a', 0); var b = other.variable('b', 0);
			(function(){ lib.fixedRelative(d, [ b ], []); }).should.throw(/not one of the diagnosed system/);
		});
		it('refuses a variable of another system with the same name and index, and ignores edits to the report\'s names', function(){
			var s = new lib.System(); var x = s.variable('x', 0); s.variable('y', 0);
			s.fix('x = 0', x, 0);
			var d = lib.diagnose(s, [ 0, 0 ]);
			var other = new lib.System(); var x2 = other.variable('x', 0); var y2 = other.variable('y', 0);
			(function(){ lib.fixedRelative(d, [ x2 ], []); }).should.throw(/not one of the diagnosed system/);
			(function(){ lib.rigidParts(d, [ { name : 'P', variables : [ x2, y2 ] } ]); }).should.throw(/not one of the diagnosed system/);
			d.names[0] = 'renamed';
			lib.fixedRelative(d, [ x ], []).should.be.true();
		});
		it('gives the same bits twice', function(){
			var a = diagnosed(rectangle(12)).d, b = diagnosed(rectangle(12)).d;
			bits(a.singularValues).should.equal(bits(b.singularValues));
		});
	});
});
