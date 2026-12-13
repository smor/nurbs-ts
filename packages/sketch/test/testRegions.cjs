var should = require('should');

// The closed regions of a solved sketch and what it publishes (#323): curves joined into loops, loops nested into an
// outside and holes, loose curves named, never dropped. Expected values come from the drawing (which piece follows which,
// a point's place against a circle), never from the code under test.
describe("Sketch regions and published outputs (packages/sketch, #323)", function(){
	var lib = require('@nurbs-ts/sketch');
	var S = require('./support/sketches.cjs');
	var regions = function (doc) { return lib.sketchRegions(doc, lib.solveSketch(doc)); };
	var ids = function (loop) { return loop.pieces.map(function (p) { return p.id; }); };
	var withHole = function (r) {
		var d = S.rectangle();
		d.entities = d.entities.concat([{ id : 'E', kind : 'point', at : [10, 10] }, { id : 'h', kind : 'circle', centre : 'E', radius : r }]);
		d.constraints = d.constraints.concat([{ kind : 'fixed', of : ['E'] }, { kind : 'radius', of : ['h'], value : r }]);
		return d;
	};

	it('joins a rectangle\'s four sides into one loop, in document order, each piece starting where the one before ends', function(){
		var r = regions(S.rectangle());
		r.loose.should.eql([]);
		r.regions.length.should.equal(1);
		ids(r.regions[0].outer).should.eql(['a', 'b', 'c', 'd']);
		r.regions[0].holes.should.eql([]);
		var p = r.regions[0].outer.pieces;
		p.forEach(function (q, i) { q.to.should.eql(p[(i + 1) % p.length].from); });
	});

	it('makes a circle inside the rectangle its hole, and a circle outside it a region of its own', function(){
		var r = regions(withHole(3));
		r.regions.length.should.equal(1);
		ids(r.regions[0].holes[0]).should.eql(['h']);
		var d = withHole(3);
		d.constraints = d.constraints.map(function (c) { return c.kind == 'fixed' && c.of[0] == 'E' ? { kind : 'fixed', of : ['E'], at : [100, 10] } : c; });
		var apart = regions(d);
		apart.regions.length.should.equal(2);
		apart.regions.map(function (g) { return ids(g.outer); }).should.eql([['a', 'b', 'c', 'd'], ['h']]);
	});

	it('counts a point on an arc\'s chord once: a disc of two half circles holds a concentric circle as its hole', function(){
		// the two chords lie on the u axis, through the hole's test point (2, 0): inside the disc, so winding 1 either way round
		var d = { sketch : 1,
			entities : [ { id : 'O', kind : 'point', at : [0, 0] }, { id : 'P', kind : 'point', at : [10, 0] }, { id : 'Q', kind : 'point', at : [-10, 0] },
				{ id : 'top', kind : 'arc', centre : 'O', from : 'P', to : 'Q' }, { id : 'bottom', kind : 'arc', centre : 'O', from : 'Q', to : 'P' },
				{ id : 'h', kind : 'circle', centre : 'O', radius : 2 } ],
			constraints : [ { kind : 'fixed', of : ['O'] }, { kind : 'fixed', of : ['P'] }, { kind : 'fixed', of : ['Q'] }, { kind : 'radius', of : ['h'], value : 2 } ] };
		var r = regions(d);
		r.regions.length.should.equal(1);
		ids(r.regions[0].outer).should.eql(['top', 'bottom']);
		ids(r.regions[0].holes[0]).should.eql(['h']);
		var loop = r.regions[0].outer;
		[[2, 0], [-9.5, 0], [0, 0]].forEach(function (q) { lib.winding(loop, q).should.equal(1, String(q)); });
		[[11, 0], [-11, 0], [0, 10.5]].forEach(function (q) { lib.winding(loop, q).should.equal(0, String(q)); });
		// run the other way round: −1 on the chord too
		var back = { pieces : loop.pieces.slice().reverse().map(function (p) { return Object.assign({}, p, { from : p.to, to : p.from, ccw : !p.ccw }); }) };
		lib.winding(back, [2, 0]).should.equal(-1);
	});

	it('joins a slot\'s segments and arcs, the winding about its centre 1 (or −1) and 0 outside, the arcs\' bulges counted exactly', function(){
		var r = regions(S.slot());
		r.regions.length.should.equal(1);
		var loop = r.regions[0].outer;
		ids(loop).should.eql(['bottom', 'right', 'top', 'left']);
		Math.abs(lib.winding(loop, [15, 0])).should.equal(1);
		// inside the left half circle but outside the polygon through the pieces' ends: only the arc's segment counts it
		Math.abs(lib.winding(loop, [-5, 0])).should.equal(1);
		lib.winding(loop, [-7, 0]).should.equal(0);
		lib.winding(loop, [15, 7]).should.equal(0);
	});

	it('puts the middle of an arc on its circle, on the side it bulges', function(){
		var r = regions(S.slot());
		r.regions[0].outer.pieces.filter(function (p) { return p.kind == 'arc'; }).forEach(function (a) {
			var m = lib.arcMiddle(a);
			Math.hypot(m[0] - a.centre[0], m[1] - a.centre[1]).should.be.approximately(a.radius, 1e-9);
			// the slot's arcs bulge away from the other centre: the middle is farther from x = 15 than the centre
			Math.abs(m[0] - 15).should.be.above(Math.abs(a.centre[0] - 15));
		});
	});

	it('names the curves in no loop, open or branched, and leaves auxiliary curves out', function(){
		var open = regions(S.partial());
		open.regions.should.eql([]);
		open.loose.map(function (l) { return l.curve + ':' + l.why; }).sort().should.eql(['a:open', 'b:open']);
		var d = S.rectangle();
		d.entities = d.entities.concat([{ id : 'x', kind : 'segment', from : 'A', to : 'C' }]);
		var branched = regions(d);
		branched.loose.map(function (l) { return l.curve + ':' + l.why; }).sort().should.eql(['a:branch', 'b:branch', 'c:branch', 'd:branch', 'x:branch']);
		d.entities[d.entities.length - 1] = { id : 'x', kind : 'segment', from : 'A', to : 'C', auxiliary : true };
		regions(d).regions.length.should.equal(1);
	});

	it('reads what a document publishes, with its kind, and refuses an unknown id, a constraint without a value, and a duplicate', function(){
		var d = S.rectangle();
		lib.publishedOf(d).should.eql([]);
		d.publish = ['width', 'C', 'a'];
		lib.publishedOf(d).should.eql([{ id : 'width', kind : 'dimension' }, { id : 'C', kind : 'point' }, { id : 'a', kind : 'segment' }]);
		var bad = function (publish) { var e = S.rectangle(); e.publish = publish; return function () { lib.publishedOf(e); }; };
		bad(['nope']).should.throw(lib.SketchError);
		bad(['horizontal(a)']).should.throw(lib.SketchError);
		bad(['C', 'C']).should.throw(lib.SketchError);
		bad('C').should.throw(lib.SketchError);
	});
});
