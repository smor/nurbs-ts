var should = require('should');

// Sketch v0 (#322): documents written in code or JSON, solved, diagnosed and checked. Every expected value here is worked
// out from the geometry (a closed form, a count), never read back from the solver.
describe("Sketch v0 (packages/sketch, #322)", function(){
	var lib = require('@nurbs-ts/sketch');
	var S = require('./support/sketches.cjs');
	var solve = lib.solveSketch;
	var sameBits = (a, b) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
	var dist = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
	var rad = d => d * Math.PI / 180;
	var byId = (r, id) => r.constraints.find(c => c.id === id);

	describe("a fully constrained 40 × 20 rectangle", function(){
		var r = solve(S.rectangle());

		it('has no degree of freedom left, and says it is fully constrained', function(){
			r.status.should.equal('solved');
			r.state.should.equal('full');
			r.freedom.should.equal(0);
			r.flexions.should.have.length(0);
			r.missing.should.have.length(0);
			r.groups.should.have.length(0);
		});

		it('puts its corners at (0, 0), (40, 0), (40, 20), (0, 20) to 1e-12', function(){
			var want = { A : [ 0, 0 ], B : [ 40, 0 ], C : [ 40, 20 ], D : [ 0, 20 ] };
			for (var id in want) {
				Math.abs(r.points[id][0] - want[id][0]).should.be.below(1e-12, id);
				Math.abs(r.points[id][1] - want[id][1]).should.be.below(1e-12, id);
			}
		});

		it('holds its horizontals and verticals exactly, by elimination', function(){
			r.points.A[1].should.equal(r.points.B[1]);
			r.points.C[1].should.equal(r.points.D[1]);
			r.points.B[0].should.equal(r.points.C[0]);
			r.points.D[0].should.equal(r.points.A[0]);
			for (var id of [ 'horizontal(a)', 'vertical(b)', 'horizontal(c)', 'vertical(d)', 'fixed(A)' ]) {
				byId(r, id).by.should.equal('elimination');
				byId(r, id).residual.should.equal(0);
			}
		});

		it('reports each dimension with its value and the value measured', function(){
			byId(r, 'width').value.should.equal(40);
			Math.abs(byId(r, 'width').measured - 40).should.be.below(1e-12);
			byId(r, 'height').status.should.equal('held');
		});

		it('records the turn at each of its four corners, all kept', function(){
			var corners = r.signs.filter(s => s.kind === 'corner');
			corners.should.have.length(4);
			corners.every(s => s.state === 'kept').should.be.true();
			// at each corner the two legs leave the corner along the two sides; the drawing is near the solution, so each
			// recorded turn is the sign of the solved one
			corners.map(s => s.recorded * Math.sign(s.value)).should.eql([ 1, 1, 1, 1 ]);
			// and for the corner at B, legs B→A = (−40, 0) and B→C = (0, 20): cross = −40 · 20 < 0
			var b = corners.find(s => s.of.includes('a') && s.of.includes('b'));
			b.value.should.equal(-1);
		});
	});

	describe("persistence", function(){
		it('gives the same bits after a dimension is changed and changed back', function(){
			var first = solve(S.rectangle(), { params : { w : 40, h : 20 } }).solve.values;
			var other = solve(S.rectangle(), { params : { w : 52.5, h : 20 } });
			Math.abs(other.points.C[0] - 52.5).should.be.below(1e-12);
			var back = solve(S.rectangle(), { params : { w : 40, h : 20 } }).solve.values;
			sameBits(first, back).should.be.true();
		});

		it('never rewrites the document, and a JSON round trip solves to the same bits', function(){
			var doc = S.hoffmann();
			var text = JSON.stringify(doc);
			var r = solve(doc);
			JSON.stringify(doc).should.equal(text);
			sameBits(r.solve.values, solve(JSON.parse(text)).solve.values).should.be.true();
		});
	});

	describe("Hoffmann's flip (angles 45° and 68° towards 20°)", function(){
		// the closed form of the profile: B = (40, 0), C = B + 25 (cos 112°, sin 112°); the sides meet at the apex P; the arc
		// touches them at C and D, |PD| = |PC|, its centre O on the bisector at the apex, at r = |PC| tan(apex / 2)
		function closed(alpha, beta) {
			var B = [ 40, 0 ], C = [ 40 + 25 * Math.cos(rad(180 - beta)), 25 * Math.sin(rad(180 - beta)) ];
			var t = 40 * Math.sin(rad(alpha)) / Math.sin(rad(180 - alpha - beta));    // |BP|, by the law of sines
			var P = [ 40 - t * Math.cos(rad(beta)), t * Math.sin(rad(beta)) ];
			var pc = t - 25;
			var D = [ P[0] - pc * Math.cos(rad(alpha)), P[1] - pc * Math.sin(rad(alpha)) ];
			return { B, C, D, P };
		}

		it('solves the profile as drawn, its arc touching both sides at C and D', function(){
			var r = solve(S.hoffmann());
			r.status.should.equal('solved');
			r.state.should.equal('full');
			r.flips.should.have.length(0);
			var want = closed(45, 68);
			for (var id of [ 'C', 'D' ])
				dist(r.points[id], want[id]).should.be.below(1e-12, id);
			// the radius to each contact is at right angles to its side
			var O = r.points.O, C = r.points.C, D = r.points.D, A = r.points.A, B = r.points.B;
			Math.abs((C[0] - B[0]) * (C[0] - O[0]) + (C[1] - B[1]) * (C[1] - O[1])).should.be.below(1e-12);
			Math.abs((A[0] - D[0]) * (D[0] - O[0]) + (A[1] - D[1]) * (D[1] - O[1])).should.be.below(1e-12);
			// and the centre is inside the profile: left of AB, BC and DA, walked counter-clockwise
			var left = (p, q, s) => (q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]);
			left(A, B, O).should.be.above(0); left(B, C, O).should.be.above(0); left(D, A, O).should.be.above(0);
			r.checks.should.have.length(0);
		});

		it('follows a change that keeps the drawing (40° and 60°)', function(){
			var r = solve(S.hoffmann(), { params : { alpha : 40, beta : 60 } });
			r.status.should.equal('solved');
			var want = closed(40, 60);
			dist(r.points.D, want.D).should.be.below(1e-12);
		});

		it('reports the flip at 20° and 20°, naming the sides that changed, instead of returning the mirror', function(){
			// at 20°, |BP| = 20 / cos 20° ≈ 21.28 < 25: C lies past the apex, so no arc can touch both sides from inside
			(20 / Math.cos(rad(20))).should.be.below(25);
			var r = solve(S.hoffmann(), { params : { alpha : 20, beta : 20 } });
			r.status.should.equal('flipped');
			r.flips.map(s => s.name).should.eql([ 'side(b|c)', 'side(b|d)' ]);
			r.flips.every(s => s.recorded * s.value < 0).should.be.true();
			// and the profile now crosses itself: BC and DA cross at the apex
			var crossing = r.checks.filter(c => c.kind === 'crossing');
			crossing.should.have.length(1);
			crossing[0].curves.should.eql([ 'c', 'd' ]);
			crossing[0].contact.should.equal('cross');
			dist(crossing[0].at, closed(20, 20).P).should.be.below(1e-9);
		});
	});

	describe("partial sketches (decision D5)", function(){
		var r = solve(S.partial());

		it('are accepted, with their free directions by entity', function(){
			r.status.should.equal('solved');
			r.state.should.equal('free');
			// B has u only (AB horizontal), C has u and v: three flexions, and A fixed leaves no displacement
			r.freedom.should.equal(3);
			r.flexions.should.have.length(3);
			r.displacements.should.have.length(0);
			r.flexions.map(f => f.lead).should.eql([ 'B', 'C', 'C' ]);
		});

		it('list one missing dimension per free direction: both lengths and the angle at B', function(){
			r.missing.map(m => m.kind + '(' + m.of.join(',') + ')').should.eql([ 'length(a)', 'length(b)', 'angle(a,b)' ]);
			Math.abs(r.missing[0].value - 30).should.be.below(1e-12);
		});

		it('become fully constrained when the missing dimensions are added, at the values measured', function(){
			var doc = S.partial();
			var added = Object.assign({}, doc, { constraints : doc.constraints.concat(r.missing.map(m => ({ kind : m.kind, of : m.of, value : m.value }))) });
			var full = solve(added);
			full.state.should.equal('full');
			full.freedom.should.equal(0);
			// and nothing moves: the values were measured on the drawing
			for (var id of [ 'A', 'B', 'C' ]) dist(full.points[id], r.points[id]).should.be.below(1e-9);
		});

		it('fail with a named status when the document requires a fully constrained sketch and freedom is left', function(){
			var r2 = solve(Object.assign({}, S.partial(), { requireFull : true }));
			r2.status.should.equal('not-fully-constrained');
			r2.missing.should.have.length(3);
			// a sketch with no freedom left passes, even with a redundant dimension (a diagonal that fits)
			var rect = S.rectangle();
			var redundant = solve(Object.assign({}, rect, { requireFull : true,
				entities : rect.entities.concat([ { id : 'e', kind : 'segment', from : 'A', to : 'C', auxiliary : true } ]),
				constraints : rect.constraints.concat([ { kind : 'length', of : [ 'e' ], value : Math.sqrt(2000) } ]) }));
			redundant.state.should.equal('redundant');
			redundant.status.should.equal('solved');
		});

		it('say along which curve a point on it slides', function(){
			var doc = {
				sketch : 1,
				entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 5 ] }, { id : 'P', kind : 'point', at : [ 4, 2.2 ] },
					{ id : 'a', kind : 'segment', from : 'A', to : 'B' } ],
				constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'fixed', of : [ 'B' ] }, { kind : 'on', of : [ 'P', 'a' ] } ],
			};
			var r3 = solve(doc);
			r3.freedom.should.equal(1);
			var move = r3.flexions[0].moves.find(m => m.entity === 'P');
			move.along.should.equal('a');
			// the direction is AB's: dv / du = 5 / 10
			Math.abs(move.dv / move.du - 0.5).should.be.below(1e-12);
		});
	});

	describe("redundant and conflicting dimensions", function(){
		function withDiagonal(value) {
			var doc = S.rectangle();
			return Object.assign({}, doc, {
				entities : doc.entities.concat([ { id : 'e', kind : 'segment', from : 'A', to : 'C', auxiliary : true } ]),
				constraints : doc.constraints.concat([ { id : 'diagonal', kind : 'length', of : [ 'e' ], value } ]),
			});
		}

		it('a diagonal that fits makes one redundant group, eliminated constraints included', function(){
			var r = solve(withDiagonal(Math.sqrt(40 * 40 + 20 * 20)));
			r.state.should.equal('redundant');
			r.groups.should.have.length(1);
			r.groups[0].kind.should.equal('redundant');
			r.groups[0].constraint.should.equal('diagonal');
			// with A fixed, C.u − A.u = (C.u − B.u) + (B.u − A.u): BC vertical and the width; C.v − A.v = (C.v − B.v) +
			// (B.v − A.v): the height and AB horizontal. Those four decide the diagonal; A's fix, CD and DA play no part
			r.groups[0].group.should.eql([ 'horizontal(a)', 'vertical(b)', 'width', 'height', 'diagonal' ]);
		});

		it('a diagonal that does not fit is a conflict, the same group', function(){
			var r = solve(withDiagonal(50));
			r.state.should.equal('conflict');
			r.groups.should.have.length(1);
			r.groups[0].kind.should.equal('conflict');
			r.groups[0].constraint.should.equal('diagonal');
			r.groups[0].group.should.eql([ 'horizontal(a)', 'vertical(b)', 'width', 'height', 'diagonal' ]);
		});

		it('horizontal and vertical on one segment: a zero length found by elimination, both named', function(){
			var doc = {
				sketch : 1,
				entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 3, 4 ] }, { id : 'a', kind : 'segment', from : 'A', to : 'B' } ],
				constraints : [ { kind : 'horizontal', of : [ 'a' ] }, { kind : 'vertical', of : [ 'a' ] } ],
			};
			var r = solve(doc);
			var z = r.checks.find(c => c.kind === 'zero-length');
			z.entity.should.equal('a');
			z.by.should.equal('elimination');
			z.constraints.should.eql([ 'vertical(a)', 'horizontal(a)' ]);
			z.length.should.equal(0);
		});
	});

	describe("orientations recorded from the drawing (decision D1)", function(){
		it('a triangle of three distances keeps the order it was drawn in', function(){
			function tri(at) {
				return {
					sketch : 1,
					entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 0 ] }, { id : 'C', kind : 'point', at : at } ],
					constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'horizontal', of : [ 'A', 'B' ] },
						{ kind : 'distance', of : [ 'A', 'B' ], value : 10 }, { kind : 'distance', of : [ 'A', 'C' ], value : 8 }, { kind : 'distance', of : [ 'B', 'C' ], value : 6 } ],
				};
			}
			// a 6-8-10 right triangle: C at (6.4, ±4.8)
			var up = solve(tri([ 6, 4 ])), down = solve(tri([ 6, -4 ]));
			up.status.should.equal('solved'); down.status.should.equal('solved');
			Math.abs(up.points.C[1] - 4.8).should.be.below(1e-12);
			Math.abs(down.points.C[1] + 4.8).should.be.below(1e-12);
			Math.abs(up.points.C[0] - 6.4).should.be.below(1e-12);
			up.signs.find(s => s.kind === 'triangle').recorded.should.equal(-down.signs.find(s => s.kind === 'triangle').recorded);
		});

		it('a fixed point moved across a triangle reverses it: its three corners flip', function(){
			function tri(at) {
				return {
					sketch : 1,
					entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 0 ] }, { id : 'C', kind : 'point', at : [ 5, 5 ] },
						{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : 'B', to : 'C' }, { id : 'c', kind : 'segment', from : 'C', to : 'A' } ],
					constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'fixed', of : [ 'B' ] }, { kind : 'fixed', of : [ 'C' ], at : at } ],
				};
			}
			solve(tri([ 4, 3 ])).status.should.equal('solved');
			var r = solve(tri([ 4, -3 ]));
			r.status.should.equal('flipped');
			// the three corners and the order of the three points tied by the segments
			r.flips.map(s => s.kind).sort().should.eql([ 'corner', 'corner', 'corner', 'triangle' ]);
		});

		it('an arc pushed past a half turn flips its side', function(){
			var doc = {
				sketch : 1,
				entities : [ { id : 'O', kind : 'point', at : [ 0, 0 ] }, { id : 'P', kind : 'point', at : [ 5, 0 ] }, { id : 'Q', kind : 'point', at : [ 0, 5 ] },
					{ id : 'k', kind : 'arc', centre : 'O', from : 'P', to : 'Q' } ],
				constraints : [ { kind : 'fixed', of : [ 'O' ] }, { kind : 'fixed', of : [ 'P' ] }, { kind : 'fixed', of : [ 'Q' ], at : [ 3, -4 ] } ],
			};
			// counter-clockwise from (5, 0) to (3, −4) is 360° − 53.13°: past a half turn, where the drawing was 90°
			var r = solve(doc);
			r.status.should.equal('flipped');
			r.flips.map(s => s.name).should.eql([ 'arc(k)' ]);
		});

		it('a driving angle typed past a half turn is what was asked: no flip', function(){
			function bent(deg) {
				return {
					sketch : 1, params : { deg },
					entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 0 ] }, { id : 'C', kind : 'point', at : [ 9, 2 ] },
						{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : 'A', to : 'C' } ],
					constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'horizontal', of : [ 'a' ] }, { kind : 'length', of : [ 'a' ], value : 10 },
						{ kind : 'length', of : [ 'b' ], value : 10 }, { id : 'turn', kind : 'angle', of : [ 'a', 'b' ], value : 'deg' } ],
				};
			}
			var r = solve(bent(330));
			r.status.should.equal('solved');
			// C at 10 (cos 330°, sin 330°) = (5√3, −5)
			dist(r.points.C, [ 5 * Math.sqrt(3), -5 ]).should.be.below(1e-12);
			Math.abs(byId(r, 'turn').measured - 330).should.be.below(1e-12);
		});

		it('an angle of 90° is exact: the dot product of the two directions is 0 to rounding', function(){
			var doc = {
				sketch : 1,
				entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 0.5 ] }, { id : 'C', kind : 'point', at : [ 1, 7 ] },
					{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : 'A', to : 'C' } ],
				constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'horizontal', of : [ 'a' ] }, { kind : 'length', of : [ 'a' ], value : 10 },
					{ kind : 'length', of : [ 'b' ], value : 7 }, { kind : 'angle', of : [ 'a', 'b' ], value : 90 } ],
			};
			var r = solve(doc);
			r.state.should.equal('full');
			Math.abs(r.points.C[0]).should.be.below(1e-12);
			Math.abs(r.points.C[1] - 7).should.be.below(1e-12);
			r.signs.find(s => s.kind === 'angle').state.should.equal('kept');
		});
	});

	describe("circles and arcs", function(){
		it('a slot: two arcs tangent to two segments, radii equal, centres 30 apart', function(){
			var r = solve(S.slot());
			r.state.should.equal('full');
			r.radii.left.should.be.approximately(6, 1e-12);
			r.radii.right.should.be.approximately(6, 1e-12);
			// the segments run along y = ±6, from x = 0 to x = 30
			var want = { P1 : [ 0, -6 ], P2 : [ 30, -6 ], P3 : [ 30, 6 ], P4 : [ 0, 6 ] };
			for (var id in want) dist(r.points[id], want[id]).should.be.below(1e-12, id);
			r.checks.should.have.length(0);
		});

		it('a circle tangent to a line it does not share a point with: centre at the radius from the line', function(){
			var doc = {
				sketch : 1,
				entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 20, 3 ] }, { id : 'O', kind : 'point', at : [ 8, 6 ] },
					{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'k', kind : 'circle', centre : 'O', radius : 4 } ],
				constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'fixed', of : [ 'B' ] }, { kind : 'tangent', of : [ 'a', 'k' ] },
					{ kind : 'diameter', of : [ 'k' ], value : 9 }, { kind : 'distance', of : [ 'A', 'O' ], value : 12 } ],
			};
			var r = solve(doc);
			r.state.should.equal('full');
			r.radii.k.should.equal(4.5); // the diameter halved, exactly, and held by elimination
			byId(r, 'diameter(k)').by.should.equal('elimination');
			var A = r.points.A, B = r.points.B, O = r.points.O;
			var d = Math.abs((B[0] - A[0]) * (O[1] - A[1]) - (B[1] - A[1]) * (O[0] - A[0])) / dist(A, B);
			Math.abs(d - 4.5).should.be.below(1e-12);
			r.signs.find(s => s.name === 'side(k|a)').state.should.equal('kept');
			// the circle touches the segment: a touch the tangency explains, so not reported
			r.checks.should.have.length(0);
		});

		it('equal radii of two circles and concentric circles are merges: exactly equal', function(){
			var doc = {
				sketch : 1,
				entities : [ { id : 'O', kind : 'point', at : [ 0, 0 ] }, { id : 'Q', kind : 'point', at : [ 0.3, -0.2 ] }, { id : 'R', kind : 'point', at : [ 20, 1 ] },
					{ id : 'k1', kind : 'circle', centre : 'O', radius : 5 }, { id : 'k2', kind : 'circle', centre : 'Q', radius : 9 },
					{ id : 'k3', kind : 'circle', centre : 'R', radius : 4.5 } ],
				constraints : [ { kind : 'fixed', of : [ 'O' ] }, { kind : 'concentric', of : [ 'k1', 'k2' ] }, { kind : 'equal', of : [ 'k1', 'k3' ] },
					{ kind : 'radius', of : [ 'k3' ], value : 'sqrt(2)' } ],
			};
			var r = solve(doc);
			r.points.Q.should.eql(r.points.O);
			r.radii.k1.should.equal(r.radii.k3);
			r.radii.k1.should.equal(Math.SQRT2);
			byId(r, 'equal(k1,k3)').by.should.equal('elimination');
		});

		it('two arcs touching at a shared end keep the side they were drawn on', function(){
			// an S: arc p counter-clockwise about (0, 0) from (5, 0) to (0, 5) ... then arc q about (0, 10) back towards (5, 10)
			var doc = {
				sketch : 1,
				entities : [ { id : 'O1', kind : 'point', at : [ 0, 0 ] }, { id : 'O2', kind : 'point', at : [ 0.5, 10.5 ] },
					{ id : 'P', kind : 'point', at : [ 5, 0 ] }, { id : 'Q', kind : 'point', at : [ 0.2, 5.1 ] }, { id : 'T', kind : 'point', at : [ 5.5, 10 ] },
					{ id : 'p', kind : 'arc', centre : 'O1', from : 'P', to : 'Q' }, { id : 'q', kind : 'arc', centre : 'O2', from : 'T', to : 'Q' } ],
				constraints : [ { kind : 'fixed', of : [ 'O1' ] }, { kind : 'fixed', of : [ 'P' ] }, { kind : 'vertical', of : [ 'O1', 'O2' ] },
					{ kind : 'tangent', of : [ 'p', 'q' ] }, { kind : 'radius', of : [ 'q' ], value : 5 }, { kind : 'horizontal', of : [ 'O2', 'T' ] } ],
			};
			var r = solve(doc);
			r.state.should.equal('full');
			// the centres and the contact on one line: Q = (0, 5), O2 = (0, 10)
			dist(r.points.Q, [ 0, 5 ]).should.be.below(1e-12);
			dist(r.points.O2, [ 0, 10 ]).should.be.below(1e-12);
			var touch = r.signs.find(s => s.kind === 'touch');
			touch.recorded.should.equal(1); // outside: Q between the centres
			touch.state.should.equal('kept');
		});
	});

	describe("measured dimensions and expressions", function(){
		it('a measured dimension reads its value and leaves the freedom as it was', function(){
			var doc = S.partial();
			var r0 = solve(doc);
			var r = solve(Object.assign({}, doc, { constraints : doc.constraints.concat([ { id : 'ac', kind : 'distance', of : [ 'A', 'C' ], value : 0, drives : false } ]) }));
			r.freedom.should.equal(r0.freedom);
			var m = byId(r, 'ac');
			m.status.should.equal('measured');
			Math.abs(m.measured - Math.hypot(28, 15)).should.be.below(1e-12);
		});

		it('evaluates a dimension written over the parameters', function(){
			var doc = S.rectangle({ w : 40, h : 20 });
			doc.constraints[6] = { id : 'height', kind : 'length', of : [ 'b' ], value : 'w / 4 + 5' };
			Math.abs(solve(doc).points.C[1] - 15).should.be.below(1e-12);
		});
	});

	describe("checks after solving", function(){
		it('a bow tie crosses itself where nothing joins its curves, and says where', function(){
			var doc = {
				sketch : 1,
				entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 10 ] }, { id : 'C', kind : 'point', at : [ 10, 0 ] },
					{ id : 'D', kind : 'point', at : [ 0, 10 ] },
					{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : 'B', to : 'C' },
					{ id : 'c', kind : 'segment', from : 'C', to : 'D' }, { id : 'd', kind : 'segment', from : 'D', to : 'A' } ],
				constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'fixed', of : [ 'B' ] }, { kind : 'fixed', of : [ 'C' ] }, { kind : 'fixed', of : [ 'D' ] } ],
			};
			var r = solve(doc);
			var x = r.checks.filter(c => c.kind === 'crossing');
			x.should.have.length(1);
			x[0].curves.should.eql([ 'a', 'c' ]);
			dist(x[0].at, [ 5, 5 ]).should.be.below(1e-12);
		});

		it('a T-junction meant by `midpoint` or by `on` through a coincidence is no crossing', function(){
			function tee(extra, foot) {
				return {
					sketch : 1,
					entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 0 ] }, { id : 'M', kind : 'point', at : [ 4.5, 0.2 ] },
						{ id : 'N', kind : 'point', at : [ 4.6, 0.1 ] }, { id : 'T', kind : 'point', at : [ 5, 8 ] },
						{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 'b', kind : 'segment', from : foot, to : 'T' } ],
					constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'fixed', of : [ 'B' ] }, { kind : 'vertical', of : [ 'b' ] },
						{ kind : 'length', of : [ 'b' ], value : 8 } ].concat(extra),
				};
			}
			var mid = solve(tee([ { kind : 'midpoint', of : [ 'M', 'a' ] }, { kind : 'fixed', of : [ 'N' ] } ], 'M'));
			mid.state.should.equal('full');
			dist(mid.points.M, [ 5, 0 ]).should.be.below(1e-12);
			mid.checks.should.eql([]);
			var on = solve(tee([ { kind : 'on', of : [ 'M', 'a' ] }, { kind : 'coincident', of : [ 'M', 'N' ] }, { kind : 'distance', of : [ 'A', 'N' ], value : 4 } ], 'N'));
			dist(on.points.N, [ 4, 0 ]).should.be.below(1e-12);
			on.checks.should.eql([]);
			// and the same junction with nothing to mean it is reported
			var bare = solve(tee([ { kind : 'fixed', of : [ 'M' ], at : [ 4, 0 ] }, { kind : 'fixed', of : [ 'N' ] } ], 'M'));
			bare.checks.filter(c => c.kind === 'crossing').map(c => c.contact).should.eql([ 'end' ]);
		});

		it('three points aligned with no constraint to explain it are flagged; with `on`, they are not', function(){
			function doc(withOn) {
				return {
					sketch : 1,
					entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 10, 0 ] }, { id : 'P', kind : 'point', at : [ 4, 0 ] },
						{ id : 'a', kind : 'segment', from : 'A', to : 'B' } ],
					constraints : [ { kind : 'fixed', of : [ 'A' ] }, { kind : 'fixed', of : [ 'B' ] } ].concat(withOn ? [ { kind : 'on', of : [ 'P', 'a' ] } ] : []),
				};
			}
			solve(doc(false)).checks.should.eql([ { kind : 'aligned-by-chance', points : [ 'A', 'B', 'P' ] } ]);
			solve(doc(true)).checks.should.eql([]);
		});

		it('two points in the same place by chance are flagged; made coincident, they are one point', function(){
			var base = {
				sketch : 1,
				entities : [ { id : 'A', kind : 'point', at : [ 0, 0 ] }, { id : 'B', kind : 'point', at : [ 0, 0 ] } ],
				constraints : [ { kind : 'fixed', of : [ 'A' ] } ],
			};
			solve(base).checks.should.eql([ { kind : 'coincident-by-chance', points : [ 'A', 'B' ] } ]);
			solve(Object.assign({}, base, { constraints : base.constraints.concat([ { kind : 'coincident', of : [ 'A', 'B' ] } ]) })).checks.should.eql([]);
		});
	});

	describe("edge cases found in review (CodeRabbit, first pass)", function(){
		var P = (id, at) => ({ id, kind : 'point', at });
		var seg = (id, from, to) => ({ id, kind : 'segment', from, to });
		var fix = id => ({ kind : 'fixed', of : [ id ] });

		it('a merge that elimination refuses joins nothing: two fixed ends made coincident are a conflict, not a zero-length segment', function(){
			var r = solve({ sketch : 1, entities : [ P('A', [ 0, 0 ]), P('B', [ 3, 4 ]), seg('a', 'A', 'B') ],
				constraints : [ fix('A'), fix('B'), { kind : 'coincident', of : [ 'A', 'B' ] } ] });
			r.state.should.equal('conflict');
			r.checks.filter(c => c.kind === 'zero-length').should.eql([]);
			dist(r.points.A, r.points.B).should.equal(5);
		});

		it('a held dimension that its group names as one too many is reported redundant', function(){
			var r = solve({ sketch : 1, entities : [ P('A', [ 0, 0 ]), P('B', [ 3, 4 ]) ],
				constraints : [ fix('A'), fix('B'), { kind : 'distance', of : [ 'A', 'B' ], value : 5 } ] });
			r.state.should.equal('redundant');
			r.groups.map(g => g.constraint).should.eql([ 'distance(A,B)' ]);
			byId(r, 'distance(A,B)').status.should.equal('redundant');
			byId(r, 'fixed(A)').status.should.equal('held');
		});

		it('curves too small for the contact distance are named as not checked, and the report still comes back', function(){
			// an arc of radius 1 sweeping 1e-7 rad (length 1e-7 mm), a segment of 5e-7 mm crossed by another
			var r = solve({ sketch : 1,
				entities : [ P('O', [ 0, 0 ]), P('E', [ 1, 0 ]), P('F', [ Math.cos(1e-7), Math.sin(1e-7) ]), { id : 'k', kind : 'arc', centre : 'O', from : 'E', to : 'F' },
					P('A', [ 5, 0 ]), P('B', [ 5 + 5e-7, 0 ]), seg('a', 'A', 'B'), P('C', [ 5 + 2.5e-7, -1 ]), P('D', [ 5 + 2.5e-7, 1 ]), seg('c', 'C', 'D') ],
				constraints : [ 'O', 'E', 'F', 'A', 'B', 'C', 'D' ].map(fix) });
			var small = r.checks.filter(c => c.kind === 'not-checked');
			small.map(c => c.entity).should.eql([ 'k', 'a' ]);
			Math.abs(small[0].size - 1e-7).should.be.below(1e-12);
			Math.abs(small[1].size - 5e-7).should.be.below(1e-12);
			r.checks.filter(c => c.kind === 'crossing' || c.kind === 'zero-length').should.eql([]);
		});

		it('two ends at one spot, unjoined, are meant when one is put `on` the other curve; otherwise reported', function(){
			function doc(withOn) {
				return { sketch : 1, entities : [ P('A', [ 0, 0 ]), P('Q', [ 5, 0 ]), P('S', [ 5, 0 ]), P('T', [ 5, 8 ]), seg('h', 'A', 'Q'), seg('v', 'S', 'T') ],
					constraints : [ fix('A'), fix('Q'), fix('T'), { kind : 'vertical', of : [ 'v' ] } ].concat(withOn ? [ { kind : 'on', of : [ 'S', 'h' ] } ] : [ fix('S') ]) };
			}
			solve(doc(true)).checks.filter(c => c.kind === 'crossing').should.eql([]);
			solve(doc(false)).checks.filter(c => c.kind === 'crossing').map(c => c.contact).should.eql([ 'end' ]);
		});

		it('says when the candidates cannot complete a partial sketch: two free points drawn at one place', function(){
			var r = solve({ sketch : 1, entities : [ P('A', [ 0, 0 ]), P('B', [ 0, 0 ]) ], constraints : [] });
			r.state.should.equal('free');
			r.missing.should.eql([]);
			r.missingComplete.should.equal(false);
			solve(S.partial()).missingComplete.should.equal(true);
		});

		it('gives a suggestion its own id when the default one is taken, so that it can be appended as it is', function(){
			var doc = { sketch : 1, entities : [ P('A', [ 0, 0 ]), P('B', [ 3, 0 ]), seg('a', 'A', 'B') ],
				constraints : [ fix('A'), { kind : 'horizontal', of : [ 'a' ] }, { kind : 'length', of : [ 'a' ], value : 3, drives : false } ] };
			var r = solve(doc);
			r.missing.should.eql([ { kind : 'length', of : [ 'a' ], value : 3, id : 'length_a' } ]);
			var full = solve(Object.assign({}, doc, { constraints : doc.constraints.concat(r.missing) }));
			full.state.should.equal('full');
			full.points.B.should.eql([ 3, 0 ]);
		});

		it('a conflict wins over a redundancy when two groups name one constraint', function(){
			// sym's u equation is one too many (redundant), its v equation contradicts on(P, a) (conflict)
			var r = solve({ sketch : 1, entities : [ P('S', [ 0, 0 ]), P('T', [ 2, 0 ]), P('P', [ 1, 1 ]), P('Q', [ 3, 1 ]), P('M', [ 2, 1 ]), seg('a', 'S', 'T') ],
				constraints : [ { kind : 'on', of : [ 'P', 'a' ] } ].concat([ 'S', 'T', 'P', 'Q', 'M' ].map(fix), [ { kind : 'symmetric', of : [ 'P', 'Q' ], about : 'M', id : 'sym' } ]) });
			r.state.should.equal('conflict');
			byId(r, 'sym').status.should.equal('conflict');
		});

		it('suggests only dimensions that read back: no length on a segment drawn with none', function(){
			// B is drawn at C's place and moved by its fix: the suggestion is a distance, which can be appended
			var doc = { sketch : 1, entities : [ P('B', [ 0, 0 ]), P('C', [ 0, 0 ]), seg('b', 'B', 'C') ],
				constraints : [ { kind : 'fixed', of : [ 'B' ], at : [ 3, 0 ] }, { kind : 'horizontal', of : [ 'b' ] } ] };
			var r = solve(doc);
			r.missing.map(m => m.kind).should.eql([ 'distance' ]);
			r.missingComplete.should.equal(true);
			solve(Object.assign({}, doc, { constraints : doc.constraints.concat(r.missing) })).state.should.equal('full');
		});

		it('suggests no radius that is not positive: it could not be driven', function(){
			// the centres fixed 2 apart from radii 1 and 5 drawn: the solve lands on c2 = -1, c1 = 3, the radii still free together
			var doc = { sketch : 1, entities : [ P('O2', [ 10, 0 ]), { id : 'c2', kind : 'circle', centre : 'O2', radius : 1 }, P('O1', [ 0, 0 ]), { id : 'c1', kind : 'circle', centre : 'O1', radius : 5 } ],
				constraints : [ fix('O1'), { kind : 'fixed', of : [ 'O2' ], at : [ 2, 0 ] }, { kind : 'tangent', of : [ 'c1', 'c2' ] } ] };
			var r = solve(doc);
			r.radii.c2.should.be.below(0);
			r.missing.map(m => m.of[0]).should.eql([ 'c1' ]);
			r.missingComplete.should.equal(true);
			solve(Object.assign({}, doc, { constraints : doc.constraints.concat(r.missing) })).state.should.equal('full');
		});

		it('keeps a parameter named `__proto__`', function(){
			var r = solve({ sketch : 1, params : JSON.parse('{"__proto__":10}'), entities : [ P('A', [ 0, 0 ]), P('B', [ 9, 0 ]) ],
				constraints : [ fix('A'), { kind : 'horizontal', of : [ 'A', 'B' ] }, { kind : 'distance', of : [ 'A', 'B' ], value : '__proto__' } ] });
			r.points.B.should.eql([ 10, 0 ]);
		});
	});

	describe("documents that cannot be read fail with a named error", function(){
		function reason(doc) {
			try { solve(doc); } catch (e) { e.should.be.instanceOf(lib.SketchError); return [ e.reason, e.at ]; }
			throw new Error('no error');
		}
		var point = (id, at) => ({ id, kind : 'point', at : at || [ 0, 0 ] });

		it('names the id at fault', function(){
			reason({ sketch : 2, entities : [], constraints : [] }).should.eql([ 'format', null ]);
			reason({ sketch : 1, entities : [ point('A'), point('A') ], constraints : [] }).should.eql([ 'duplicate-id', 'A' ]);
			reason({ sketch : 1, entities : [ point('1A') ], constraints : [] }).should.eql([ 'bad-id', '1A' ]);
			reason({ sketch : 1, entities : [ point('A') ], constraints : [ { kind : 'fixed', of : [ 'Z' ] } ] }).should.eql([ 'unknown-entity', 'fixed(Z)' ]);
			reason({ sketch : 1, entities : [ point('A'), point('B', [ 1, 0 ]) ], constraints : [ { kind : 'parallel', of : [ 'A', 'B' ] } ] }).should.eql([ 'wrong-kind', 'parallel(A,B)' ]);
			reason({ sketch : 1, entities : [ point('A'), point('B', [ 1, 0 ]) ], constraints : [ { kind : 'distance', of : [ 'A', 'B' ], value : 'w' } ] }).should.eql([ 'expression', 'distance(A,B)' ]);
			reason({ sketch : 1, entities : [ point('A'), point('B', [ 1, 0 ]) ], constraints : [ { kind : 'distance', of : [ 'A', 'B' ], value : 0 } ] }).should.eql([ 'bad-value', 'distance(A,B)' ]);
			reason({ sketch : 1, entities : [ point('A'), point('B', [ 1, 0 ]) ], constraints : [ { kind : 'horizontal', of : [ 'A', 'B' ] }, { kind : 'horizontal', of : [ 'A', 'B' ] } ] })
				.should.eql([ 'duplicate-id', 'horizontal(A,B)' ]);
			reason({ sketch : 1, entities : [ point('A'), point('B'), { id : 'a', kind : 'segment', from : 'A', to : 'B' } ], constraints : [ { kind : 'length', of : [ 'a' ], value : 3 } ] })
				.should.eql([ 'degenerate-drawing', 'a' ]);
			reason(null).should.eql([ 'format', null ]);
			reason({ sketch : 1, params : [ 1 ], entities : [], constraints : [] }).should.eql([ 'format', null ]);
			reason({ sketch : 1, entities : [ point('A'), point('B', [ 1, 0 ]) ], constraints : [ { kind : 'distance', of : [ 'A', 'B' ], value : 1, drives : 'no' } ] })
				.should.eql([ 'format', 'distance(A,B)' ]);
			reason({ sketch : 1, requireFull : 'yes', entities : [], constraints : [] }).should.eql([ 'format', null ]);
			reason({ sketch : 1, entities : [ Object.assign(point('A'), { auxiliary : 'true' }) ], constraints : [] }).should.eql([ 'format', 'A' ]);
			// holes, which JSON cannot write but a program can: in a list of ids, and in the list of constraints
			var holed = [ 'A' ]; holed.length = 2;
			reason({ sketch : 1, entities : [ point('A') ], constraints : [ { kind : 'coincident', of : holed } ] }).should.eql([ 'format', null ]);
			reason({ sketch : 1, entities : [ point('A') ], constraints : new Array(1) }).should.eql([ 'format', null ]);
		});

		it('takes any id as a plain key, `__proto__` included', function(){
			var r = solve({ sketch : 1, entities : [ { id : '__proto__', kind : 'point', at : [ 1, 2 ] } ], constraints : [] });
			Object.keys(r.points).should.eql([ '__proto__' ]);
			r.points['__proto__'].should.eql([ 1, 2 ]);
		});
	});
});
