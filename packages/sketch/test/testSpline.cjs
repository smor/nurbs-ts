var should = require('should');

// The spline of a sketch, drawn through points (#415): it passes through its points, its ends follow a tangent segment
// or arc with no corner, it closes regions like any curve (its bulge counted exactly, not its chords), its crossings are
// named, and what the format refuses is refused by name. Expected values come from the drawing (where the points are,
// which side of a circle a point lies), never from the code under test.
describe("Sketch splines through points (packages/sketch, #415)", function(){
	var lib = require('@nurbs-ts/sketch');
	var Eval = require('../../../dist/eval/Eval.js').Eval;
	var solve = function (doc, params) { return lib.solveSketch(doc, params ? { params : params } : {}); };
	var regions = function (doc) { return lib.sketchRegions(doc, solve(doc)); };
	var crossings = function (r) { return r.checks.filter(function (c) { return c.kind == 'crossing'; }); };
	var at = function (c, u) { var p = Eval.rationalCurvePoint(c, u); return [p[0], p[1]]; };
	var derivative = function (c, u) { var d = Eval.rationalCurveDerivatives(c, u, 1)[1]; return [d[0], d[1]]; };
	var cross = function (a, b) { return a[0] * b[1] - a[1] * b[0]; };
	var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1]; };

	// A pot's half-section in the (r, z) plane, fully constrained: the base a from the axis out to B, the wall w a spline
	// through B, W1, W2 and T, the rim c back to the axis, and the axis d down to O. W1 is `belly` from the axis and 20
	// above the base; W2 38 out and 45 up; the pot is H high with a rim of 44.
	var pot = function (extra) {
		var d = { sketch : 1, params : { belly : 42, H : 60 },
			entities : [
				{ id : 'O', kind : 'point', at : [0, 0] }, { id : 'B', kind : 'point', at : [31, 1] },
				{ id : 'W1', kind : 'point', at : [41, 19] }, { id : 'W2', kind : 'point', at : [39, 44] },
				{ id : 'T', kind : 'point', at : [45, 61] }, { id : 'U', kind : 'point', at : [1, 59] },
				{ id : 'a', kind : 'segment', from : 'O', to : 'B' },
				{ id : 'w', kind : 'spline', through : ['B', 'W1', 'W2', 'T'] },
				{ id : 'c', kind : 'segment', from : 'T', to : 'U' }, { id : 'd', kind : 'segment', from : 'U', to : 'O' } ],
			constraints : [
				{ kind : 'fixed', of : ['O'] }, { kind : 'horizontal', of : ['a'] }, { kind : 'vertical', of : ['d'] }, { kind : 'horizontal', of : ['c'] },
				{ kind : 'length', of : ['a'], value : 30 }, { kind : 'length', of : ['c'], value : 44 }, { id : 'height', kind : 'length', of : ['d'], value : 'H' },
				{ kind : 'distance', of : ['W1', 'a'], value : 20 }, { id : 'belly', kind : 'distance', of : ['W1', 'd'], value : 'belly' },
				{ kind : 'distance', of : ['W2', 'a'], value : 45 }, { kind : 'distance', of : ['W2', 'd'], value : 38 } ] };
		if (extra) { d.entities = d.entities.concat(extra.entities || []); d.constraints = d.constraints.concat(extra.constraints || []); }
		return d;
	};

	it('solves a pot whose wall is a spline, fully constrained, its spline through its solved points, ends included', function(){
		var r = solve(pot());
		r.status.should.equal('solved');
		r.state.should.equal('full');
		crossings(r).should.eql([]);
		var s = r.splines.w;
		s.through.should.eql(['B', 'W1', 'W2', 'T'].map(function (p) { return r.points[p]; }));
		should(s.start).be.null(); should(s.end).be.null();
		var c = lib.splineCurve(s);
		// the drawing's numbers: B (30, 0), W1 (42, 20), W2 (38, 45), T (44, 60)
		[[30, 0], [42, 20], [38, 45], [44, 60]].forEach(function (q) {
			var best = Infinity;
			for (var i = 0; i <= 20000; i++) { var p = at(c, i / 20000); best = Math.min(best, Math.hypot(p[0] - q[0], p[1] - q[1])); }
			best.should.be.below(1e-2);
		});
		at(c, 0)[0].should.be.approximately(30, 1e-9); at(c, 1)[1].should.be.approximately(60, 1e-9);
	});

	it('moves the curve with a dimension of one of its points, and keeps it passing through the new place', function(){
		var r = solve(pot(), { belly : 50 });
		r.status.should.equal('solved');
		r.points.W1[0].should.be.approximately(50, 1e-9);
		var c = lib.splineCurve(r.splines.w), best = Infinity;
		for (var i = 0; i <= 20000; i++) { var p = at(c, i / 20000); best = Math.min(best, Math.hypot(p[0] - 50, p[1] - 20)); }
		best.should.be.below(1e-2);
	});

	it('closes a region with segments, run in document order, the spline a piece of it from B to T', function(){
		var r = regions(pot());
		r.loose.should.eql([]);
		r.regions.length.should.equal(1);
		var pieces = r.regions[0].outer.pieces;
		pieces.map(function (p) { return p.id; }).should.eql(['a', 'w', 'c', 'd']);
		pieces[1].kind.should.equal('spline');
		pieces[1].from.should.eql(pieces[0].to); pieces[2].from.should.eql(pieces[1].to);
	});

	it('leaves the base along it with no corner when tangent to it, held by construction with no equation', function(){
		var r = solve(pot({ constraints : [{ kind : 'tangent', of : ['w', 'a'] }] }));
		r.status.should.equal('solved');
		var t = r.constraints.filter(function (c) { return c.id == 'tangent(w,a)'; })[0];
		t.status.should.equal('held'); t.residual.should.equal(0);
		// the base runs from O out to B: the wall leaves B going on outwards, along +u
		r.splines.w.start.should.eql([1, 0]);
		var d = derivative(lib.splineCurve(r.splines.w), 0);
		Math.abs(cross(d, [1, 0])).should.be.below(1e-12 * Math.hypot(d[0], d[1]));
		dot(d, [1, 0]).should.be.above(0);
		// a tangent pair is no corner: no orientation recorded between them
		r.signs.filter(function (s) { return s.name == 'corner(a|w)' || s.name == 'corner(w|a)'; }).should.eql([]);
		// with no tangent, the corner between the base and the wall is recorded and kept
		var plain = solve(pot());
		plain.signs.filter(function (s) { return /^corner\((a\|w|w\|a)\)$/.test(s.name); }).map(function (s) { return s.state; }).should.eql(['kept']);
	});

	it('arrives at an arc\'s end along the arc', function(){
		// a quarter circle k from E (20, 0) round to F (0, 20) about the origin, then the spline from F through G to H
		var doc = { sketch : 1, entities : [
				{ id : 'Z', kind : 'point', at : [0, 0] }, { id : 'E', kind : 'point', at : [20, 0] }, { id : 'F', kind : 'point', at : [0, 20] },
				{ id : 'G', kind : 'point', at : [-15, 25] }, { id : 'H', kind : 'point', at : [-30, 20] },
				{ id : 'k', kind : 'arc', centre : 'Z', from : 'E', to : 'F' }, { id : 's', kind : 'spline', through : ['H', 'G', 'F'] } ],
			constraints : [{ kind : 'fixed', of : ['Z'] }, { kind : 'fixed', of : ['E'] }, { kind : 'fixed', of : ['F'] }, { kind : 'fixed', of : ['G'] }, { kind : 'fixed', of : ['H'] },
				{ kind : 'tangent', of : ['k', 's'] }] };
		var r = solve(doc);
		r.status.should.equal('solved');
		// the arc leaves F (its end) going on counter-clockwise, along −u; the spline, which ends at F, arrives along +u
		r.splines.s.end.should.eql([1, 0]);
		should(r.splines.s.start).be.null();
		var d = derivative(lib.splineCurve(r.splines.s), 1);
		Math.abs(d[1]).should.be.below(1e-12 * Math.abs(d[0]));
		d[0].should.be.above(0);
	});

	it('counts the bulge of a spline, not its chords, when it nests loops', function(){
		// a spline through 9 points of a half circle of radius 20 about the origin, closed by its diameter, drawn first so
		// that its own point to test is on the spline; around it a rectangle; and a small circle between the spline and
		// the chords through its points: 19.75 from the origin, where the chords are 20 cos(π/16) = 19.62 away
		var halfDisc = function (radius) {
		var ents = [], cons = [], ids = [];
		for (var k = 0; k <= 8; k++) {
			var t = Math.PI * k / 8, id = 'P' + k;
			ids.push(id);
			ents.push({ id : id, kind : 'point', at : [20 * Math.cos(t), 20 * Math.sin(t)] });
			cons.push({ kind : 'fixed', of : [id] });
		}
		var m = Math.PI / 2 + Math.PI / 16;
		ents = ents.concat([{ id : 'half', kind : 'spline', through : ids }, { id : 'diameter', kind : 'segment', from : 'P8', to : 'P0' },
			{ id : 'M', kind : 'point', at : [radius * Math.cos(m), radius * Math.sin(m)] }, { id : 'pin', kind : 'circle', centre : 'M', radius : 0.1 },
			{ id : 'R1', kind : 'point', at : [-30, -10] }, { id : 'R2', kind : 'point', at : [30, -10] }, { id : 'R3', kind : 'point', at : [30, 30] }, { id : 'R4', kind : 'point', at : [-30, 30] },
			{ id : 'r1', kind : 'segment', from : 'R1', to : 'R2' }, { id : 'r2', kind : 'segment', from : 'R2', to : 'R3' },
			{ id : 'r3', kind : 'segment', from : 'R3', to : 'R4' }, { id : 'r4', kind : 'segment', from : 'R4', to : 'R1' }]);
		cons = cons.concat(['M', 'R1', 'R2', 'R3', 'R4'].map(function (p) { return { kind : 'fixed', of : [p] }; }), [{ kind : 'radius', of : ['pin'], value : 0.1 }]);
		return { sketch : 1, entities : ents, constraints : cons };
		};
		var r = regions(halfDisc(19.75));
		r.loose.should.eql([]);
		// the rectangle with the half disc as its hole; the pin, inside the half disc, an island of its own (in document
		// order: the pin is drawn before the rectangle)
		r.regions.length.should.equal(2);
		r.regions[0].outer.pieces.map(function (p) { return p.id; }).should.eql(['pin']);
		r.regions[0].holes.should.eql([]);
		r.regions[1].outer.pieces.map(function (p) { return p.id; }).should.eql(['r1', 'r2', 'r3', 'r4']);
		r.regions[1].holes.length.should.equal(1);
		r.regions[1].holes[0].pieces.map(function (p) { return p.id; }).should.eql(['half', 'diameter']);
		// moved out past the spline, 20.25 from the origin, the pin is a second hole of the rectangle
		var out = regions(halfDisc(20.25));
		out.regions.length.should.equal(1);
		out.regions[0].holes.map(function (h) { return h.pieces[0].id; }).should.eql(['half', 'pin']);
	});

	it('names a spline that crosses a segment, and one that crosses itself', function(){
		var doc = pot({ entities : [{ id : 'X', kind : 'point', at : [20, 30] }, { id : 'Y', kind : 'point', at : [60, 30] }, { id : 'x', kind : 'segment', from : 'X', to : 'Y', auxiliary : false }],
			constraints : [{ kind : 'fixed', of : ['X'] }, { kind : 'fixed', of : ['Y'] }] });
		var k = crossings(solve(doc));
		k.length.should.equal(1);
		k[0].curves.should.eql(['w', 'x']);
		k[0].contact.should.equal('cross');
		// a curve through the corners of a square in the order of a Z: it crosses itself between the second and third
		var z = { sketch : 1, entities : [['A', 0, 0], ['B', 20, 20], ['C', 20, 0], ['D', 0, 20]].map(function (p) { return { id : p[0], kind : 'point', at : [p[1], p[2]] }; })
			.concat([{ id : 'z', kind : 'spline', through : ['A', 'B', 'C', 'D'] }]),
			constraints : ['A', 'B', 'C', 'D'].map(function (p) { return { kind : 'fixed', of : [p] }; }) };
		var self = crossings(solve(z));
		self.length.should.equal(1);
		self[0].curves.should.eql(['z', 'z']);
	});

	it('reports two consecutive points made one as a spline of no length, and checks its crossings no further', function(){
		var doc = pot({ entities : [{ id : 'V', kind : 'point', at : [43, 21] }], constraints : [{ kind : 'coincident', of : ['W1', 'V'] }] });
		doc.entities = doc.entities.map(function (e) { return e.id == 'w' ? { id : 'w', kind : 'spline', through : ['B', 'W1', 'V', 'W2', 'T'] } : e; });
		var r = solve(doc);
		var z = r.checks.filter(function (c) { return c.kind == 'zero-length'; });
		z.length.should.equal(1);
		z[0].entity.should.equal('w'); z[0].by.should.equal('elimination');
		crossings(r).should.eql([]);
		// with a hole inside, the regions still nest (the spline is taken through its distinct places) instead of throwing
		doc.entities.push({ id : 'K', kind : 'point', at : [15, 30] }, { id : 'k', kind : 'circle', centre : 'K', radius : 4 });
		var g = lib.sketchRegions(doc, solve(doc));
		g.regions.length.should.equal(1);
		g.regions[0].holes.length.should.equal(1);
	});

	it('reports a spline end lying on the inside of the segment it is tangent to: the tangency explains only the shared end', function(){
		var doc = { sketch : 1, entities : [
			{ id : 'A', kind : 'point', at : [-10, 0] }, { id : 'B', kind : 'point', at : [0, 0] }, { id : 'P', kind : 'point', at : [0, 10] }, { id : 'C', kind : 'point', at : [-5, 0] },
			{ id : 'a', kind : 'segment', from : 'A', to : 'B' }, { id : 's', kind : 'spline', through : ['B', 'P', 'C'] }],
			constraints : [{ kind : 'tangent', of : ['s', 'a'] }] };
		var x = crossings(solve(doc));
		x.length.should.equal(1);
		x[0].curves.should.eql(['a', 's']);
		x[0].at[0].should.be.approximately(-5, 1e-9); x[0].at[1].should.be.approximately(0, 1e-9);
	});

	it('reports a tangent to a curve of no length as not held, its spline end free', function(){
		var doc = { sketch : 1, entities : [
			{ id : 'Q', kind : 'point', at : [29, 1] }, { id : 'B', kind : 'point', at : [30, 0] }, { id : 'P', kind : 'point', at : [40, 20] }, { id : 'T', kind : 'point', at : [44, 60] },
			{ id : 'q', kind : 'segment', from : 'Q', to : 'B', auxiliary : true }, { id : 's', kind : 'spline', through : ['B', 'P', 'T'] }],
			constraints : [{ kind : 'horizontal', of : ['q'] }, { kind : 'vertical', of : ['q'] }, { id : 't', kind : 'tangent', of : ['s', 'q'] }] };
		var r = solve(doc);
		should(r.splines.s.start).be.null();
		r.constraints.find(function (c) { return c.id == 't'; }).status.should.equal('not-held');
		r.checks.filter(function (c) { return c.kind == 'zero-length'; }).map(function (c) { return c.entity; }).should.eql(['q']);
	});

	it('refuses by name what it cannot draw yet: another mode, one point, a closed spline, a tangent with no shared end or between splines, a curve meeting both its ends, two tangents at one end, publishing a spline', function(){
		var refuse = function (doc, reason, words) {
			var e = null;
			try { lib.sketchRegions(doc, lib.solveSketch(doc)); lib.publishedOf(doc); } catch (x) { e = x; }
			should(e).not.be.null();
			e.name.should.equal('SketchError');
			e.reason.should.equal(reason);
			e.message.should.match(words);
		};
		var spline = function (s) { var d = pot(); d.entities = d.entities.map(function (e) { return e.id == 'w' ? s : e; }); return d; };
		refuse(spline({ id : 'w', kind : 'spline', mode : 'pen', through : ['B', 'T'] }), 'format', /#372/);
		refuse(spline({ id : 'w', kind : 'spline', through : ['B'] }), 'format', /two points or more/);
		refuse(spline({ id : 'w', kind : 'spline', through : ['B', 'W1', 'B'] }), 'bad-value', /ends where it starts/);
		refuse(spline({ id : 'w', kind : 'spline', through : ['B', 'W1', 'W1', 'T'] }), 'bad-value', /twice in a row/);
		refuse(pot({ constraints : [{ kind : 'tangent', of : ['w', 'd'] }] }), 'wrong-kind', /no end at the same place/);
		refuse(pot({ entities : [{ id : 'v', kind : 'spline', through : ['T', 'U'] }], constraints : [{ kind : 'tangent', of : ['w', 'v'] }] }), 'wrong-kind', /two splines/);
		refuse(pot({ entities : [{ id : 'Q', kind : 'point', at : [10, 0] }, { id : 'q', kind : 'segment', from : 'Q', to : 'B', auxiliary : true }],
			constraints : [{ kind : 'tangent', of : ['w', 'a'] }, { kind : 'tangent', of : ['w', 'q'] }] }), 'bad-value', /already tangent to "a"/);
		refuse(pot({ entities : [{ id : 'q', kind : 'segment', from : 'T', to : 'B', auxiliary : true }],
			constraints : [{ kind : 'tangent', of : ['w', 'q'] }] }), 'wrong-kind', /"q" meets both ends of the spline "w"/);
		var pub = pot(); pub.publish = ['w'];
		refuse(pub, 'wrong-kind', /#181/);
	});
});
