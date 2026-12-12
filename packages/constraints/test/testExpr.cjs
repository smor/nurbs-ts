var should = require('should');
var { Expr, num, System } = require('@nurbs-ts/constraints');

// Expression trees with exact derivatives (#320): the derivative of a tree is another tree, built by the rules of
// calculus, so its value is the exact derivative evaluated in floating point.
describe("Expr (packages/constraints, #320)", function(){
	var s = new System();
	var x = s.variable('x', 0).expr, y = s.variable('y', 0).expr;

	it('the derivative of a distance is the unit vector between its points, to the bit', function(){
		var s2 = new System();
		var p = [ s2.variable('a.x', 0), s2.variable('a.y', 0), s2.variable('b.x', 0), s2.variable('b.y', 0) ];
		var d = p[0].expr.minus(p[2].expr).square().plus(p[1].expr.minus(p[3].expr).square()).sqrt().minus(5);
		var pts = [ [ 3, 1, -1, 4 ], [ 0.1, 0.2, 0.3, 0.7 ], [ 1e3, -2e3, 17, 5 ] ];
		pts.forEach(function(v){
			var dx = v[0] - v[2], dy = v[1] - v[3], len = Math.sqrt(dx * dx + dy * dy);
			// d/dax (sqrt(dx² + dy²)) = dx / len: the tree computes (dx + dx) / (sqrt(...) * 2), which rounds the same
			d.derivative(0).evaluate(v).should.equal(dx / len);
			d.derivative(1).evaluate(v).should.equal(dy / len);
			d.derivative(2).evaluate(v).should.equal(-dx / len);
			d.derivative(3).evaluate(v).should.equal(-dy / len);
			d.evaluate(v).should.equal(len - 5);
		});
	});

	it('the quotient and product rules give exact values where they are representable', function(){
		// f = x y / (x + y); df/dx = y² / (x + y)², df/dy = x² / (x + y)²: at (1, 3), 9/16 and 1/16, both exact in binary
		var f = x.times(y).div(x.plus(y));
		f.evaluate([ 1, 3 ]).should.equal(0.75);
		f.derivative(0).evaluate([ 1, 3 ]).should.equal(9 / 16);
		f.derivative(1).evaluate([ 1, 3 ]).should.equal(1 / 16);
		// second derivative d²f/dx² = -2 y² / (x + y)³: at (1, 3), -18/64
		f.derivative(0).derivative(0).evaluate([ 1, 3 ]).should.equal(-18 / 64);
		// -(x²) - 3: derivative -2x
		x.square().neg().minus(3).derivative(0).evaluate([ 2.5, 0 ]).should.equal(-5);
	});

	it('the derivative agrees with a central difference on a tree of every kind of node', function(){
		var f = x.times(x).plus(y).sqrt().div(y.minus(x.times(0.5))).neg().plus(num(2).times(y));
		var at = [ 0.7, 2.3 ], h = 1e-6;
		[ 0, 1 ].forEach(function(i){
			var up = at.slice(), dn = at.slice(); up[i] += h; dn[i] -= h;
			var fd = (f.evaluate(up) - f.evaluate(dn)) / (2 * h);
			f.derivative(i).evaluate(at).should.be.approximately(fd, 1e-8);
		});
	});

	it('a tree that does not read a variable has the derivative 0, and lists its variables in order', function(){
		var f = y.times(3).plus(x.times(y));
		f.derivative(5).toString().should.equal('0');
		f.variables().should.eql([ 0, 1 ]);
		y.minus(2).variables().should.eql([ 1 ]);
	});

	it('the builders fold constants with the same arithmetic the evaluation uses', function(){
		num(0.1).plus(0.2).value.should.equal(0.1 + 0.2);
		num(2).times(x).times(1).plus(0).toString().should.equal('(2 * x0)');
		x.times(0).toString().should.equal('0');
		x.neg().neg().should.equal(x);
		num(9).sqrt().value.should.equal(3);
	});

	it('differentiates a quotient by a tiny or huge constant without squaring it', function(){
		// (x / 1e-200)' = 1e200 and (x / 1e200)' = 1e-200; the square of either denominator is out of range
		x.div(1e-200).derivative(0).evaluate([ 3, 0 ]).should.equal(1 / 1e-200);
		x.div(1e200).derivative(0).evaluate([ 3, 0 ]).should.equal(1 / 1e200);
		// (1 / y)' = -1 / y² at y = 1e160, where y² overflows (so -1 / y² would be -0): written (0 - (1 / y) * 1) / y, it is
		// the finite -1e-320
		num(1).div(y).derivative(1).evaluate([ 0, 1e160 ]).should.equal(-1e-320);
		// a quotient whose derivative overflows is kept as a node, not folded into a constant that would throw
		x.div(1e-310).derivative(0).evaluate([ 0, 0 ]).should.equal(Infinity);
	});

	it('as a residual, is NaN as soon as any node is not finite, even where a later operation brings it back', function(){
		var e = num(1).div(num(1).div(x)).minus(x); // 1 / (1 / x) - x
		e.evaluate([ 0, 0 ]).should.equal(0); // 1 / Infinity - 0
		e.residual([ 0, 0 ]).should.be.NaN();
		e.residual([ 2, 0 ]).should.equal(e.evaluate([ 2, 0 ]));
		x.minus(4).sqrt().residual([ 3, 0 ]).should.be.NaN();
		x.times(1e300).times(1e300).times(0.5e-300).residual([ 1, 0 ]).should.be.NaN(); // overflows on the way
	});

	it('visits a shared node once: a tree of 2^40 paths and 41 nodes is read, differentiated and evaluated at once', function(){
		var e = x;
		for (var i = 0; i < 40; i++) e = e.plus(e);
		var t0 = Date.now();
		e.variables().should.eql([ 0 ]);
		e.evaluate([ 1.5, 0 ]).should.equal(1.5 * Math.pow(2, 40));
		e.derivative(0).evaluate([ 1.5, 0 ]).should.equal(Math.pow(2, 40));
		(Date.now() - t0).should.be.below(1000);
	});

	it('refuses what would not be a finite number', function(){
		(function(){ num(NaN); }).should.throw(/finite/);
		(function(){ num(Infinity); }).should.throw(/finite/);
		(function(){ x.div(0); }).should.throw(/constant 0/);
		(function(){ num(-1).sqrt(); }).should.throw(/square root/);
		(function(){ Expr.variable(-1); }).should.throw(/whole number/);
		(function(){ x.plus(y).evaluate([ 1 ]); }).should.throw(/no value for variable 1/);
	});
});
