var should = require('should');
var lib = require('../dist/index.js');
var Graph = lib.Graph, Fit = lib.Fit, Eval = lib.Eval, Lathe = lib.Lathe, Extrusion = lib.Extrusion, ProfileOffset = lib.ProfileOffset;

// A spline drawn through points (#415): the kernel's curve through points (`Fit.throughPoints`, shared with the curve
// node of #181), and a sketch's spline turned, extruded and swept as one exact face named by the spline. Every number
// is measured on the built curve, surface or solid; the expected ones come from geometry (a sphere's radius, Steiner's
// formula), never from the code under test.

var at = function (c, u) { return Eval.rationalCurvePoint(c, u); };
var d1 = function (c, u) { return Eval.rationalCurveDerivatives(c, u, 1)[1]; };
var cross2 = function (a, b) { return a[0] * b[1] - a[1] * b[0]; };
// a half circle of radius R in the (r, z) half-plane, from the south pole to the north, through n points
var halfCircle = function (n, R) {
	var pts = [];
	for (var k = 0; k < n; k++) { var t = Math.PI * k / (n - 1); pts.push([k == 0 || k == n - 1 ? 0 : R * Math.sin(t), -R * Math.cos(t)]); }
	return pts;
};
var ball = function (n, R) {
	var pts = halfCircle(n, R);
	return { outer : { kind : 'path', start : pts[0], segments : [{ type : 'spline', through : pts.slice(1, n - 1), to : pts[n - 1], id : 'w' }, { type : 'line', to : pts[0], id : 'axis' }] } };
};
// the largest distance of a face's surface from the sphere of radius R about the origin, on a grid of its parameters
var offSphere = function (solid, R) {
	var worst = 0;
	solid.faces.forEach(function (f) {
		var s = f.surface, u0 = s.knotsU[0], u1 = s.knotsU[s.knotsU.length - 1], v0 = s.knotsV[0], v1 = s.knotsV[s.knotsV.length - 1];
		for (var i = 0; i <= 64; i++) for (var j = 0; j <= 16; j++) {
			var p = Eval.rationalSurfacePoint(s, u0 + (u1 - u0) * i / 64, v0 + (v1 - v0) * j / 16);
			worst = Math.max(worst, Math.abs(Math.hypot(p[0], p[1], p[2]) - R));
		}
	});
	return worst;
};

describe('the curve through points (Fit.throughPoints, #415)', function () {
	// unevenly spaced points, as a hand or a measure places them
	var pts = [[0, 0, 0], [3, 7, 0], [4, 7.5, 0], [12, 9, 0], [20, 2, 0], [21, -4, 0]];

	it('passes through every point, in order, its parameter from 0 at the first to 1 at the last', function () {
		var c = Fit.throughPoints(pts);
		c.degree.should.equal(3);
		c.knots[0].should.equal(0); c.knots[c.knots.length - 1].should.equal(1);
		// the parameters it passes at: found on the curve, then each point compared with it there
		var u = 0;
		pts.forEach(function (p, k) {
			var best = Infinity, bu = u;
			for (var i = 0; i <= 40000; i++) { var q = at(c, i / 40000), dd = Math.hypot(q[0] - p[0], q[1] - p[1]); if (dd < best) { best = dd; bu = i / 40000; } }
			bu.should.be.aboveOrEqual(u);
			u = bu;
			best.should.be.below(2e-3);
		});
		at(c, 0).should.eql([0, 0, 0]); at(c, 1).should.eql([21, -4, 0]);
	});

	it('meets each point to 1e-9 at the parameters it gives them (centripetal: steps as the square roots of the chords)', function () {
		var c = Fit.throughPoints(pts);
		var steps = pts.slice(1).map(function (p, k) { return Math.sqrt(Math.hypot(p[0] - pts[k][0], p[1] - pts[k][1])); });
		var total = steps.reduce(function (a, b) { return a + b; }, 0), u = 0;
		pts.forEach(function (p, k) {
			if (k > 0) u += steps[k - 1] / total;
			var q = at(c, k == pts.length - 1 ? 1 : u);
			Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]).should.be.below(1e-9);
		});
	});

	it('leaves the first point and reaches the last along the directions given, whatever their length', function () {
		var c = Fit.throughPoints(pts, [0, 5, 0], [1, -1, 0]);
		var a = d1(c, 0), b = d1(c, 1);
		Math.abs(cross2(a, [0, 1])).should.be.below(1e-12 * Math.hypot(a[0], a[1])); a[1].should.be.above(0);
		Math.abs(cross2(b, [1, -1])).should.be.below(1e-12 * Math.hypot(b[0], b[1])); b[0].should.be.above(0);
		Fit.throughPoints(pts, [0, 0.001, 0], [7, -7, 0]).controlPoints.should.eql(c.controlPoints);
	});

	it('makes a line of two points, a parabola of two with one direction, and a cubic of two with both', function () {
		var line = Fit.throughPoints([[0, 0, 0], [10, 0, 0]]);
		line.degree.should.equal(1); line.controlPoints.length.should.equal(2);
		var p = Fit.throughPoints([[0, 0, 0], [10, 0, 0]], [0, 1, 0]);
		p.degree.should.equal(2); at(p, 1).should.eql([10, 0, 0]);
		var h = Fit.throughPoints([[0, 0, 0], [10, 0, 0]], [0, 1, 0], [0, -1, 0]);
		h.degree.should.equal(3);
		// symmetric directions, symmetric curve: its middle is above the middle of the chord
		var m = at(h, 0.5);
		m[0].should.be.approximately(5, 1e-12); m[1].should.be.above(0);
	});

	it('refuses one point, two consecutive points at one place, a direction of no length, and points of different dimensions', function () {
		(function () { Fit.throughPoints([[0, 0, 0]]); }).should.throw(/two points or more/);
		(function () { Fit.throughPoints([[0, 0, 0], [1, 1, 0], [1, 1, 0]]); }).should.throw(/points 1 and 2 are at the same place/);
		(function () { Fit.throughPoints([[0, 0, 0], [1, 1, 0]], [0, 0, 0]); }).should.throw(/start direction/);
		(function () { Fit.throughPoints([[0, 0, 0], [1, 1]]); }).should.throw(/point 1 has 2 coordinates, point 0 has 3/);
	});
});

describe('a sketch\'s spline in the profile nodes (#415)', function () {
	this.timeout(60000);

	it('turns a spline through points of a half circle into a sphere: one face, within 1e-4 of the radius with 16 points, closer with 32', function () {
		var a = Lathe.solid(ball(16, 10)), b = Lathe.solid(ball(32, 10));
		a.faces.length.should.equal(1);
		a.faces[0].name.should.equal('outer.w');
		var ea = offSphere(a, 10), eb = offSphere(b, 10);
		ea.should.be.below(1e-4 * 10);
		eb.should.be.below(ea / 8);
	});

	// the pot of the package's tests, in a graph: a fully constrained section whose wall w is a spline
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
	var graph = function (sketch, node, inputs, belly) {
		var nodes = { sk : { type : 'sketch', sketch : sketch, in : belly == null ? {} : { belly : belly } }, part : { type : node, in : Object.assign({ region : '@sk.regions' }, inputs || {}) } };
		return { version : 2, nodes : nodes, outputs : { part : '@part' } };
	};
	var evaluate = function (doc) { return new Graph().evaluate(doc); };
	var built = function (doc) {
		var r = evaluate(doc);
		r.verdict.kind.should.equal('buildable', (r.verdict.reasons || []).join('; '));
		return r;
	};
	var hi = function (mesh, k) { return mesh.vertices.reduce(function (m, p) { return Math.max(m, p[k]); }, -Infinity); };

	it('revolves the pot into a closed 2-manifold, its wall one face named after the spline', function () {
		var r = built(graph(pot(), 'profile/revolve'));
		r.result.report.manifold.closedManifold.should.be.true();
		r.faceNames.filter(function (n) { return n == 'part.sk.w'; }).length.should.equal(1);
		r.faceNames.filter(function (n) { return /^part\.sk\./.test(n); }).sort().should.eql(['part.sk.a', 'part.sk.c', 'part.sk.w']);
		// the wall passes through the rim's corner (44 out, 60 up) and the belly (42 out): the widest place is at least that
		hi(r.result.mesh, 2).should.be.approximately(60, 1e-9);
		hi(r.result.mesh, 0).should.be.aboveOrEqual(44 - 1e-9);
	});

	it('follows its belly dimension, wired on the node: the wall goes through the new place, its face keeps its name', function () {
		var a = built(graph(pot(), 'profile/revolve')), b = built(graph(pot(), 'profile/revolve', {}, 70));
		hi(b.result.mesh, 0).should.be.aboveOrEqual(70 - 1e-9);
		b.result.report.volume.should.be.above(a.result.report.volume);
		b.faceNames.should.eql(a.faceNames);
		b.result.report.manifold.closedManifold.should.be.true();
	});

	it('extrudes and sweeps the pot\'s section with the spline as one side face', function () {
		var e = built(graph(pot(), 'profile/extrude', { height : 10 }));
		e.result.report.manifold.closedManifold.should.be.true();
		e.faceNames.filter(function (n) { return n == 'part.sk.w'; }).length.should.equal(1);
		// along a straight rail up x, the section held up z
		var s = built(graph(pot(), 'profile/sweep', { x : '200 * t', y : '0', z : '0', axis : 'z', frame : 'up', samples : 8 }));
		s.result.report.manifold.closedManifold.should.be.true();
		s.faceNames.filter(function (n) { return n == 'part.sk.w'; }).length.should.equal(1);
	});

	it('refuses a spline that crosses another curve of the sketch, naming both, and builds nothing', function () {
		var doc = pot({ entities : [{ id : 'X', kind : 'point', at : [20, 30] }, { id : 'Y', kind : 'point', at : [60, 30] }, { id : 'x', kind : 'segment', from : 'X', to : 'Y' }],
			constraints : [{ kind : 'fixed', of : ['X'] }, { kind : 'fixed', of : ['Y'] }] });
		(function () { evaluate(graph(doc, 'profile/revolve')); }).should.throw(/curves that cross: w and x at/);
	});

	it('turns a profile with a spline exactly (its points and directions turned), and offsets it as Steiner says for a convex region', function () {
		// a half disc of radius 20 by a spline through 33 points, leaving and reaching its diameter square to it, closed
		// by the diameter: convex
		var pts = halfCircle(33, 20).map(function (p) { return [p[1], p[0]]; });
		var spec = { outer : { kind : 'path', start : pts[0], segments : [{ type : 'spline', through : pts.slice(1, 32), to : pts[32], start : [0, 1], end : [0, -1], id : 'w' }, { type : 'line', to : pts[0], id : 'd' }] } };
		var turned = ProfileOffset.rotated(spec, Math.PI / 6);
		var c0 = Extrusion.loops(spec)[0].pieces[0].curve, c1 = Extrusion.loops(turned)[0].pieces[0].curve;
		var cs = Math.cos(Math.PI / 6), sn = Math.sin(Math.PI / 6);
		for (var i = 0; i <= 50; i++) {
			var p = at(c0, i / 50), q = at(c1, i / 50);
			Math.hypot(cs * p[0] - sn * p[1] - q[0], sn * p[0] + cs * p[1] - q[1]).should.be.below(1e-9);
		}
		// grown by 1: area A + P + π, with A = π 20² / 2 and P = π 20 + 40 (the region's own area and perimeter)
		var grown = ProfileOffset.region(spec, 1, 1e-4);
		var area = Extrusion.shell(grown, 1).shell.volume, expected = Math.PI * 200 + (Math.PI * 20 + 40) + Math.PI;
		Math.abs(area - expected).should.be.below(1e-3 * expected);
	});
});
