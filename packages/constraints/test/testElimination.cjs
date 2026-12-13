var should = require('should');
var { System, solve, eliminate } = require('@nurbs-ts/constraints');

// Exact elimination and its register (#320): merges and fixes become unknowns with no equation; the one too many of a
// group is named, with every constraint of the group, by name, in document order.
describe("Elimination and its register (packages/constraints, #320)", function(){
	it('merges and fixes hold exactly: merged variables are one number, fixed ones the given number', function(){
		var s = new System();
		var a = s.variable('a', 1.5), b = s.variable('b', 7), c = s.variable('c', -2), d = s.variable('d', 3);
		s.merge('a=b', a, b);
		s.merge('b=c', b, c);
		s.fix('d=0.1', d, 0.1);
		var r = solve(s);
		r.status.should.equal('solved');
		r.register.should.eql([]);
		// the class takes the start of its first variable
		r.value('a').should.equal(1.5); r.value('b').should.equal(1.5); r.value('c').should.equal(1.5);
		r.value('d').should.equal(0.1);
		r.constraints.forEach(function(k){ k.by.should.equal('elimination'); k.status.should.equal('held'); k.residual.should.equal(0); });
		var e = eliminate(s);
		e.classes.length.should.equal(2);
		e.classes[0].members.should.eql([ 0, 1, 2 ]);
		should(e.classes[0].value).equal(null);
		e.classes[1].value.should.equal(0.1);
		e.classes[1].fixedBy.should.equal('d=0.1');
	});

	it('a cycle of merges is redundant, named with the whole cycle', function(){
		var s = new System();
		var p = [ 'p', 'q', 'r', 't' ].map(function(n, i){ return s.variable(n, i); });
		s.merge('m1', p[0], p[1]);
		s.merge('m2', p[2], p[3]);
		s.merge('m3', p[1], p[2]);
		s.merge('m4', p[3], p[0]);   // closes p - q - r - t - p
		var r = solve(s);
		r.status.should.equal('solved');
		r.register.should.eql([ { kind : 'redundant', reason : 'cycle-of-merges', constraint : 'm4', group : [ 'm1', 'm2', 'm3', 'm4' ] } ]);
		r.constraints[3].status.should.equal('redundant');
		r.constraints[3].residual.should.equal(0);
	});

	it('the cycle names only the merges on it, not the others of the class', function(){
		var s = new System();
		var p = [ 'p', 'q', 'r', 't' ].map(function(n, i){ return s.variable(n, i); });
		s.merge('m1', p[0], p[1]);
		s.merge('m2', p[0], p[2]);
		s.merge('m3', p[0], p[3]);
		s.merge('m4', p[1], p[2]);   // the cycle p - q, p - r, q - r; m3 is not on it
		solve(s).register[0].group.should.eql([ 'm1', 'm2', 'm4' ]);
	});

	it('two fixes of one variable: redundant when the numbers are equal, a conflict otherwise', function(){
		var s = new System();
		var x = s.variable('x', 0);
		s.fix('x=2', x, 2);
		s.fix('x=2 again', x, 2);
		var r = solve(s);
		r.status.should.equal('solved');
		r.register.should.eql([ { kind : 'redundant', reason : 'fixed-twice', constraint : 'x=2 again', group : [ 'x=2', 'x=2 again' ] } ]);

		var t = new System();
		var y = t.variable('y', 0);
		t.fix('y=2', y, 2);
		t.fix('y=3', y, 3);
		var q = solve(t);
		q.status.should.equal('conflict');
		q.register.should.eql([ { kind : 'conflict', reason : 'fixed-twice', constraint : 'y=3', group : [ 'y=2', 'y=3' ] } ]);
		// the first in document order holds; the one too many is not applied, and its residual says by how much it fails
		q.value('y').should.equal(2);
		q.constraints[0].status.should.equal('held');
		q.constraints[1].status.should.equal('conflict');
		q.constraints[1].residual.should.equal(-1);
	});

	it('fixes that meet through merges are named with the merges between them', function(){
		var s = new System();
		var a = s.variable('a', 0), b = s.variable('b', 0), c = s.variable('c', 0), d = s.variable('d', 0);
		s.fix('a=1', a, 1);
		s.merge('a=b', a, b);
		s.merge('b=c', b, c);
		s.merge('c=d', c, d);         // not on the path from a to c
		s.fix('c=1', c, 1);
		var r = solve(s);
		r.status.should.equal('solved');
		r.register.should.eql([ { kind : 'redundant', reason : 'fixed-twice', constraint : 'c=1', group : [ 'a=1', 'a=b', 'b=c', 'c=1' ] } ]);
		r.value('d').should.equal(1);
	});

	it('a merge of two fixed variables with different values is the conflict, and it is not applied', function(){
		var s = new System();
		var x = s.variable('x', 0), y = s.variable('y', 0);
		s.fix('x=1', x, 1);
		s.fix('y=2', y, 2);
		s.merge('x=y', x, y);
		var r = solve(s);
		r.status.should.equal('conflict');
		r.register.should.eql([ { kind : 'conflict', reason : 'fixed-twice', constraint : 'x=y', group : [ 'x=1', 'y=2', 'x=y' ] } ]);
		r.value('x').should.equal(1);
		r.value('y').should.equal(2);
		r.constraints[2].residual.should.equal(-1);
	});

	it('the one too many is the later in document order, whatever the group', function(){
		var build = function(order){
			var s = new System();
			var x = s.variable('x', 0), y = s.variable('y', 0), z = s.variable('z', 0);
			var all = { 'x=y' : function(){ s.merge('x=y', x, y); }, 'y=z' : function(){ s.merge('y=z', y, z); }, 'z=x' : function(){ s.merge('z=x', z, x); } };
			order.forEach(function(n){ all[n](); });
			return solve(s).register[0];
		};
		build([ 'x=y', 'y=z', 'z=x' ]).constraint.should.equal('z=x');
		build([ 'z=x', 'x=y', 'y=z' ]).constraint.should.equal('y=z');
		build([ 'y=z', 'z=x', 'x=y' ]).group.should.eql([ 'y=z', 'z=x', 'x=y' ]);
	});

	it('refuses names used twice, variables of another system and numbers that are not finite', function(){
		var s = new System(), o = new System();
		var x = s.variable('x', 0), w = o.variable('w', 0);
		(function(){ s.variable('x', 1); }).should.throw(/declared twice/);
		(function(){ s.variable('v', NaN); }).should.throw(/finite/);
		s.fix('f', x, 1);
		(function(){ s.fix('f', x, 1); }).should.throw(/declared twice/);
		(function(){ s.fix('g', x, Infinity); }).should.throw(/finite/);
		(function(){ s.merge('m', x, w); }).should.throw(/another system/);
		(function(){ s.equation('e', w.expr.plus(o.variable('w2', 0).expr)); }).should.throw(/does not declare/);
	});
});
