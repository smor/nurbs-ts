var should = require('should');
var lib = require('@nurbs-ts/constraints');
var { triangle, triangleClosedForm, fourBar, circles, distance, point, bits } = require('./support/systems.cjs');
var { henneberg, toSystem } = require('./support/henneberg.cjs');
var TOL = lib.RESIDUAL_TOLERANCE;

// The solver (#320): Levenberg–Marquardt with minimum-norm steps from the recorded start, the soft constraint of
// dragging, and a result that names each constraint and how it holds.
describe("solve (packages/constraints, #320)", function(){
	describe('a triangle from three distances', function(){
		[ [ 4, 3, 5 ], [ 7, 8, 11.5 ], [ 1, 1, 1 ], [ 25.4, 12.7, 30 ] ].forEach(function(sides){
			it('matches its closed form to 1e-12, sides ' + sides.join(', '), function(){
				var r = lib.solve(triangle(lib, sides[0], sides[1], sides[2]));
				r.status.should.equal('solved');
				var exact = triangleClosedForm(sides[0], sides[1], sides[2]);
				r.value('B.x').should.be.approximately(exact.B[0], 1e-12);
				r.value('B.y').should.equal(0);
				r.value('C.x').should.be.approximately(exact.C[0], 1e-12);
				r.value('C.y').should.be.approximately(exact.C[1], 1e-12);
				// each constraint named, with how it holds
				r.constraints.map(function(c){ return c.name + ': ' + c.by + ', ' + c.status; }).should.eql([
					'A.x = 0: elimination, held', 'A.y = 0: elimination, held', 'B.y = 0: elimination, held',
					'|AB| = c: residual, held', '|BC| = a: residual, held', '|CA| = b: residual, held' ]);
				r.maxResidual.should.be.below(1e-13);
				r.components.length.should.equal(1);
				r.components[0].unknowns.should.eql([ 'B.x', 'C.x', 'C.y' ]);
			});
		});

		it('leaves the system as it was: its starts are the recorded positions, never the solution', function(){
			var s = triangle(lib, 4, 3, 5);
			var before = s.variables.map(function(v){ return v.start; });
			var first = lib.solve(s);
			s.variables.map(function(v){ return v.start; }).should.eql(before);
			bits(lib.solve(s).values).should.equal(bits(first.values));
		});

		it('an impossible triangle is not converged, and each residual says by how much it fails', function(){
			var r = lib.solve(triangle(lib, 1, 1, 5));
			r.status.should.equal('not-converged');
			r.components[0].converged.should.be.false();
			var held = r.constraints.filter(function(c){ return c.status === 'not-held'; });
			held.length.should.be.above(0);
			// the residuals reported are those of the values returned: recomputed here from the points
			var p = function(n){ return [ r.value(n + '.x'), r.value(n + '.y') ]; };
			var d = function(u, v){ return Math.hypot(u[0] - v[0], u[1] - v[1]); };
			r.constraints[3].residual.should.be.approximately(d(p('A'), p('B')) - 5, 1e-12);
			r.constraints[4].residual.should.be.approximately(d(p('B'), p('C')) - 1, 1e-12);
			r.constraints[5].residual.should.be.approximately(d(p('C'), p('A')) - 1, 1e-12);
			// the least-squares point of 1 + 1 against 5: the residuals are not small
			r.maxResidual.should.be.above(0.5);
		});
	});

	describe('a four-bar linkage with one degree of freedom', function(){
		it('driven by its crank (one more equation, no freedom left) over a full turn, moves along its curve with every constraint held', function(){
			// crank 2, coupler 4, rocker 3, ground 4: a crank-rocker (Grashof: 2 + 4 <= 3 + 4)
			var prev = { B : [ 2, 0 ], C : circles([ 2, 0 ], 4, [ 4, 0 ], 3)[0] };
			var largestJump = 0;
			for (var k = 0; k <= 72; k++) {
				var theta = 2 * Math.PI * k / 72;
				var m = fourBar(lib, { theta : theta, start : prev });
				var r = lib.solve(m.system);
				r.status.should.equal('solved');
				r.constraints.forEach(function(c){ Math.abs(c.residual).should.be.belowOrEqual(TOL); });
				var B = [ r.value('B.x'), r.value('B.y') ], C = [ r.value('C.x'), r.value('C.y') ];
				// the closed form: B on the crank circle at theta, C where the coupler and rocker circles meet, on the branch
				// nearest the previous position
				B[0].should.be.approximately(2 * Math.cos(theta), 1e-12);
				B[1].should.be.approximately(2 * Math.sin(theta), 1e-12);
				var both = circles(B, 4, [ 4, 0 ], 3);
				var near = both.slice().sort(function(u, v){ return Math.hypot(u[0] - prev.C[0], u[1] - prev.C[1]) - Math.hypot(v[0] - prev.C[0], v[1] - prev.C[1]); })[0];
				C[0].should.be.approximately(near[0], 1e-12);
				C[1].should.be.approximately(near[1], 1e-12);
				largestJump = Math.max(largestJump, Math.hypot(C[0] - prev.C[0], C[1] - prev.C[1]));
				prev = { B : B, C : C };
			}
			// continuous: 5° of crank never moves the coupler point by more than the crank's own arc (2 × 5° = 0.175)
			largestJump.should.be.below(0.35);
			// and the linkage is back where it started
			prev.C[1].should.be.above(0);
		});

		it('dragged by its crank pin, follows the mouse as far as the linkage allows, and forgets the drag', function(){
			var start = { B : [ 2, 0 ], C : circles([ 2, 0 ], 4, [ 4, 0 ], 3)[0] };
			var m = fourBar(lib, { start : start });
			var constraintsBefore = m.system.constraints.length;
			var plain = lib.solve(m.system);
			// the mouse at 2.5 from A, at 60°: out of the crank's reach
			var to = [ 2.5 * Math.cos(Math.PI / 3), 2.5 * Math.sin(Math.PI / 3) ];
			var r = lib.solve(m.system, { drag : [ { variable : m.B.x, to : to[0] }, { variable : m.B.y, to : to[1] } ] });
			r.status.should.equal('solved');
			r.constraints.forEach(function(c){ Math.abs(c.residual).should.be.belowOrEqual(TOL); });
			// B on its circle, near the radial projection of the mouse (the nearest point the linkage allows)
			var B = [ r.value('B.x'), r.value('B.y') ];
			Math.hypot(B[0], B[1]).should.be.approximately(2, 1e-12);
			Math.atan2(B[1], B[0]).should.be.approximately(Math.PI / 3, 1e-4);
			r.drags.map(function(d){ return d.variable + ' ' + d.free; }).should.eql([ 'B.x true', 'B.y true' ]);
			// the drag is not stored: the system has the same constraints, and solving it again gives the plain result
			m.system.constraints.length.should.equal(constraintsBefore);
			bits(lib.solve(m.system).values).should.equal(bits(plain.values));
		});
	});

	describe('the soft constraint of dragging', function(){
		it('keeps the dragged point near the mouse and moves the rest instead', function(){
			var s = new lib.System();
			var P = point(s, 'P', 0, 0), Q = point(s, 'Q', 10, 0);
			s.equation('|PQ| = 10', distance(P, Q, 10));
			var r = lib.solve(s, { drag : [ { variable : P.x, to : 3 }, { variable : P.y, to : 4 } ] });
			r.status.should.equal('solved');
			var p = [ r.value('P.x'), r.value('P.y') ], q = [ r.value('Q.x'), r.value('Q.y') ];
			Math.hypot(p[0] - q[0], p[1] - q[1]).should.be.approximately(10, TOL);
			// from where the mouse put it, P moves DRAG_WEIGHT times less than Q moves from where it was (the weighted
			// minimum-norm step, to first order: within 1 %)
			var moveP = Math.hypot(p[0] - 3, p[1] - 4), moveQ = Math.hypot(q[0] - 10, q[1]);
			moveQ.should.be.above(1);
			(moveQ / moveP).should.be.approximately(lib.DRAG_WEIGHT, lib.DRAG_WEIGHT / 100);
		});

		it('does nothing to a fixed variable, and refuses two different targets for one unknown', function(){
			var s = new lib.System();
			var x = s.variable('x', 1), y = s.variable('y', 1);
			s.fix('x = 1', x, 1);
			s.merge('x = y', x, y);
			var r = lib.solve(s, { drag : [ { variable : y, to : 5 } ] });
			r.value('y').should.equal(1);
			r.drags[0].free.should.be.false();
			var t = new lib.System();
			var u = t.variable('u', 0), v = t.variable('v', 0);
			t.merge('u = v', u, v);
			(function(){ lib.solve(t, { drag : [ { variable : u, to : 1 }, { variable : v, to : 2 } ] }); }).should.throw(/different values/);
			(function(){ lib.solve(t, { drag : [ { variable : u, to : NaN } ] }); }).should.throw(/finite/);
		});
	});

	describe('a start where no step can be taken', function(){
		it('reports an equation computed through an infinity as not held, never as held', function(){
			var s = new lib.System();
			var x = s.variable('x', 0);
			s.equation('1/(1/x) = x', lib.num(1).div(lib.num(1).div(x.expr)).minus(x.expr));
			var r = lib.solve(s);
			r.status.should.equal('not-converged');
			r.constraints[0].status.should.equal('not-held');
			r.maxResidual.should.equal(Infinity);
		});

		it('a drag to where the Jacobian of an unsatisfied equation is zero stops at once, not converged', function(){
			var s = new lib.System();
			var x = s.variable('x', 1);
			s.equation('x² = 1', x.expr.square().minus(1));
			var r = lib.solve(s, { drag : [ { variable : x, to : 0 } ] });
			r.status.should.equal('not-converged');
			r.value('x').should.equal(0);
			r.constraints[0].status.should.equal('not-held');
			lib.solve(s).status.should.equal('solved'); // without the drag, from the recorded x = 1
		});
	});

	describe('minimum-norm steps from the start', function(){
		it('a point held only on a circle moves straight to it, the shortest way', function(){
			[ [ 3, 4 ], [ -0.5, 0.25 ], [ 100, -1 ] ].forEach(function(at){
				var s = new lib.System();
				var O = point(s, 'O', 0, 0), P = point(s, 'P', at[0], at[1]);
				s.fix('O.x', O.x, 0);
				s.fix('O.y', O.y, 0);
				s.equation('|OP| = 2', distance(O, P, 2));
				var r = lib.solve(s);
				var len = Math.hypot(at[0], at[1]);
				r.value('P.x').should.be.approximately(2 * at[0] / len, 1e-12);
				r.value('P.y').should.be.approximately(2 * at[1] / len, 1e-12);
			});
		});

		it('solves independent components apart, and reports each', function(){
			var s = new lib.System();
			var A = point(s, 'A', 0, 0), B = point(s, 'B', 1, 0.1), C = point(s, 'C', 5, 5), D = point(s, 'D', 6, 5.2);
			s.fix('A.x', A.x, 0); s.fix('A.y', A.y, 0); s.fix('C.x', C.x, 5); s.fix('C.y', C.y, 5);
			s.equation('|AB| = 2', distance(A, B, 2));
			s.equation('|CD| = 3', distance(C, D, 3));
			s.equation('A.y + 7 = 0', A.y.expr.plus(7));   // reads only a fixed variable: no component, a residual of 7
			var r = lib.solve(s);
			r.components.map(function(c){ return c.equations.join(); }).should.eql([ '|AB| = 2', '|CD| = 3' ]);
			r.components.map(function(c){ return c.unknowns.join(); }).should.eql([ 'B.x,B.y', 'D.x,D.y' ]);
			r.constraints[6].residual.should.equal(7);
			r.constraints[6].status.should.equal('not-held');
			r.status.should.equal('not-converged');
		});
	});

	describe('extreme values', function(){
		it('solves an equation whose slope is 1e154, where the QR reflector would overflow unscaled', function(){
			var s = new lib.System();
			var v = s.variable('x', 0);
			s.equation('1e154 x = 1', v.expr.times(1e154).minus(1));
			var r = lib.solve(s);
			r.status.should.equal('solved');
			r.value('x').should.be.approximately(1e-154, 1e-169);
		});

		it('an equation whose derivative overflows is reported, and the other components are still solved', function(){
			var s = new lib.System();
			var v = s.variable('x', 1), w = s.variable('w', 0);
			s.equation('x / 1e-310 = 0', v.expr.div(1e-310));
			s.equation('w = 2', w.expr.minus(2));
			var r = lib.solve(s);
			r.status.should.equal('not-converged');
			r.constraints[0].status.should.equal('not-held');
			r.value('w').should.equal(2);
			r.constraints[1].status.should.equal('held');
		});

		it('a NaN residual is never forgotten: its component and the result are not converged', function(){
			var s = new lib.System();
			var v = s.variable('x', -1);
			s.fix('x = -1', v, -1);
			var w = s.variable('w', -1);
			s.equation('sqrt(w) = 0', w.expr.sqrt());
			s.equation('w + 1 = 0', w.expr.plus(1));
			var r = lib.solve(s);
			r.status.should.equal('not-converged');
			r.components[0].converged.should.be.false();
			r.maxResidual.should.equal(Infinity);
		});
	});

	describe('determinism', function(){
		it('gives the same bits on a second run and in another process', function(){
			var cases = [ [ 2654435761, 6 ], [ 387276917, 7 ], [ 2606174792, 60 ] ];
			var digest = function(){
				return cases.map(function(c){ return bits(lib.solve(toSystem(henneberg(c[0], c[1]), lib).system).values); }).join('|')
					+ '|' + bits(lib.solve(triangle(lib, 7, 8, 11.5)).values);
			};
			var first = digest();
			digest().should.equal(first);
			var child = require('child_process').execFileSync(process.execPath, [ '-e', [
				"var lib = require('@nurbs-ts/constraints');",
				"var { henneberg, toSystem } = require('./support/henneberg.cjs');",
				"var { triangle, bits } = require('./support/systems.cjs');",
				"var cases = " + JSON.stringify(cases) + ";",
				"process.stdout.write(cases.map(function(c){ return bits(lib.solve(toSystem(henneberg(c[0], c[1]), lib).system).values); }).join('|') + '|' + bits(lib.solve(triangle(lib, 7, 8, 11.5)).values));",
			].join('\n') ], { cwd : __dirname, encoding : 'utf8' });
			child.should.equal(first);
		});
	});
});
