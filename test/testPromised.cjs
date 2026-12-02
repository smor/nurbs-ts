var should = require('should');
var lib = require('../dist/index.js');
var promised = require('../dist/geom/Promised.js').promised;

// verb's ...Async methods keep their promise API without upstream's worker dispatcher (#193): the value is computed at
// once on the calling thread, and a throw becomes a rejection.
describe("promised: the promise API of the ...Async methods", function(){

	it('runs the computation before it returns, on the calling thread', function(){
		var ran = false;
		var p = promised(function(){ ran = true; return 7; });
		ran.should.equal(true);
		return p.then(function(v){ v.should.equal(7); });
	});

	it('turns a throw into a rejection, never a throw at the call', function(){
		var p = promised(function(){ throw new Error('boom'); });
		return p.then(function(){ throw new Error('should have rejected'); }, function(e){ e.message.should.equal('boom'); });
	});

	it('gives an async method the value of its synchronous twin, exactly', function(){
		var crv = lib.NurbsCurve.byKnotsControlPointsWeights(2, [0,0,0,0.5,1,1,1], [[0,0,0],[1,2,0],[2,-1,0],[3,0,0]]);
		return crv.pointAsync(0.37).then(function(p){ p.should.eql(crv.point(0.37)); });
	});

	it('rejects an async method whose evaluation throws', function(){
		var crv = lib.NurbsCurve.byKnotsControlPointsWeights(2, [0,0,0,0.5,1,1,1], [[0,0,0],[1,2,0],[2,-1,0],[3,0,0]]);
		( function(){ crv.closestPoint(null); } ).should.throw();
		return crv.closestPointAsync(null).then(function(){ throw new Error('should have rejected'); }, function(e){ e.should.be.instanceof(Error); });
	});

	it('is gone from the library surface: no exe namespace and no dispatcher', function(){
		('exe' in lib.default).should.equal(false);
		('exe' in lib).should.equal(false);
		('Dispatcher' in lib).should.equal(false);
	});
});
