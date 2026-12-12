var should = require('should');
var lib = require('../dist/index.js');
var Degrees = lib.Degrees, Model = lib.Model, Expr = lib.Expr, Extrusion = lib.Extrusion, Graph = lib.Graph;

// Exact quarter turns (#231). A turn in degrees used to go through Math.cos(d * Math.PI / 180), which leaves 6.1e-17 at 90
// degrees and 1.2e-16 at 180; Degrees.sinCos reduces the angle exactly to within 45 degrees of a quarter turn first (the
// reduction of sinpi / cospi, IEEE 754-2008 section 9.2). These tests read the built solids, never constants retyped from
// the code.

// a box turned by a transform feature: its mesh's vertices
var turned = function (axis, degrees, times) {
	var features = { b : { type : 'box', min : [1, 2, 3], max : [4, 6, 8] } }, last = 'b';
	for (var i = 0; i < (times || 1); i++) { features['t' + i] = { type : 'transform', of : last, rotate : { axis : axis, degrees : degrees } }; last = 't' + i; }
	return new Model().evaluate({ version : 1, features : features, output : last }).result.mesh.vertices;
};
// the box's corners after quarter turns, by integer arithmetic (a quarter turn about an axis swaps two coordinates and
// changes one sign: the expected values are integers, exact in any arithmetic)
var quarter = function (p, axis, k) {
	var q = p.slice();
	for (var i = 0; i < ((k % 4) + 4) % 4; i++) {
		if (axis == 0) q = [q[0], -q[2], q[1]];
		else if (axis == 1) q = [q[2], q[1], -q[0]];
		else q = [-q[1], q[0], q[2]];
	}
	return q;
};
var key = function (p) { return p.map(function (c) { return Object.is(c, -0) ? '-0' : String(c); }).join(','); };
var AXES = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

describe('exact quarter turns (#231)', function () {

	describe('Degrees.sinCos', function () {
		it('gives exactly 0 and 1 or -1 at every multiple of 90 degrees from -720 to 720, never -0', function () {
			for (var k = -8; k <= 8; k++) {
				var t = Degrees.sinCos(90 * k), m = ((k % 4) + 4) % 4;
				Object.is(t.sin, [0, 1, 0, -1][m]).should.equal(true, (90 * k) + ' sin ' + t.sin);
				Object.is(t.cos, [1, 0, -1, 0][m]).should.equal(true, (90 * k) + ' cos ' + t.cos);
			}
			// what the old formula gave, so the test shows what it guards against
			Math.cos(90 * Math.PI / 180).should.not.equal(0);
			Math.sin(180 * Math.PI / 180).should.not.equal(0);
		});

		it('gives exactly 0.5 where the value is a double: sin 30, sin 150, cos 60, cos 300 and their negatives', function () {
			Degrees.sin(30).should.equal(0.5); Degrees.sin(150).should.equal(0.5); Degrees.sin(-30).should.equal(-0.5); Degrees.sin(210).should.equal(-0.5);
			Degrees.cos(60).should.equal(0.5); Degrees.cos(300).should.equal(0.5); Degrees.cos(120).should.equal(-0.5); Degrees.cos(240).should.equal(-0.5);
		});

		it('is as exact for a huge angle as for its remainder: 3 600 090 degrees is 90, and 1e17 + 90 is a whole number of turns', function () {
			Degrees.sinCos(3600090).should.eql({ sin : 1, cos : 0 });
			Degrees.sinCos(-3600180).should.eql({ sin : 0, cos : -1 });
			// Math.cos loses digits as the radians grow; the reduction keeps them
			Math.abs(Math.cos(3600090 * Math.PI / 180)).should.be.above(1e-12);
		});

		it('agrees with Math.sin and Math.cos of the radians to 2e-15 at 7201 angles, and sin^2 + cos^2 is 1 to 2 units in the last place', function () {
			// 2e-15: the old formula's own error, the rounding of d pi / 180 up to |d pi / 180| eps = 1.4e-15 at 360 degrees
			for (var i = 0; i <= 7200; i++) {
				var d = -360 + i * 0.1, t = Degrees.sinCos(d);
				Math.abs(t.sin - Math.sin(d * Math.PI / 180)).should.be.belowOrEqual(2e-15, d + ' sin');
				Math.abs(t.cos - Math.cos(d * Math.PI / 180)).should.be.belowOrEqual(2e-15, d + ' cos');
				Math.abs(t.sin * t.sin + t.cos * t.cos - 1).should.be.belowOrEqual(2 * Number.EPSILON, d + ' norm');
			}
		});

		it('gives NaN for an angle that is not finite, and a tangent of Infinity at 90', function () {
			Degrees.sinCos(Infinity).sin.should.be.NaN();
			Degrees.tan(90).should.equal(Infinity);
			Degrees.tan(180).should.equal(0);
		});
	});

	describe('solids turned by a transform feature', function () {
		it('puts every corner of a box turned 90, 180 and 270 degrees about x, y and z exactly where integer arithmetic puts it', function () {
			AXES.forEach(function (axis, a) {
				[1, 2, 3].forEach(function (k) {
					// the unturned mesh's vertices, turned by swapping coordinates and changing signs, which is exact in floating point
					var want = turned(axis, 0).map(function (p) { return key(quarter(p, a, k)); }).sort();
					turned(axis, 90 * k).map(key).sort().should.eql(want, axis + ' ' + 90 * k);
				});
			});
		});

		it('gives the box back bit for bit after a chain of 100 quarter turns about z, and after 4 of 90 about each axis', function () {
			var start = turned([0, 0, 1], 0).map(key).sort();
			turned([0, 0, 1], 90, 100).map(key).sort().should.eql(start);
			AXES.forEach(function (axis) { turned(axis, 90, 4).map(key).sort().should.eql(start, String(axis)); });
		});

		it('leaves the coordinate along the axis exactly as it was at any angle: a box turned 91, 93.5, 96.5, 101.1 and 27.432 degrees about x, y and z (#239)', function () {
			// c + (1 - c) k^2 rounded 1 - c and added c back: (1 - c) + c is not 1 at 364 of the 3599 tenths of a degree
			// below 360 (91, 93.5, 96.5, 101.1 among them), and a cube turned so about z had its top at 9.999999999999998
			var start = turned([0, 0, 1], 0);
			AXES.forEach(function (axis, a) {
				[91, 93.5, 96.5, 101.1, 27.432].forEach(function (d) {
					var along = function (ps) { return ps.map(function (p) { return p[a]; }).sort(function (x, y) { return x - y; }); };
					along(turned(axis, d)).should.eql(along(start), axis + ' ' + d);
				});
			});
		});

		it('keeps the drift of a chain of 8 turns of 45 degrees about z, a full turn, under 8 units in the last place of the largest coordinate', function () {
			// 45 degrees has no exact sine: each turn rounds, and the roundings add up along the chain (docs/formats.md, Units)
			var start = turned([0, 0, 1], 0), end = turned([0, 0, 1], 45, 8), ulp = Math.pow(2, -52) * 8;
			var worst = 0;
			end.forEach(function (p) {
				var near = start.reduce(function (b, q) { var d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); return d < b ? d : b; }, Infinity);
				worst = Math.max(worst, near);
			});
			worst.should.be.above(0);
			worst.should.be.belowOrEqual(8 * ulp);
		});
	});

	describe('poses, twists and expressions', function () {
		it('turns a pose of 90 degrees about z exactly: two boxes posed a quarter turn about a far point stand exactly 5 apart', function () {
			var pair = { version : 2, nodes : { a : { type : 'primitive/box', in : { width : 10, depth : 10, height : 10 } }, b : { type : 'primitive/box', in : { width : 10, depth : 10, height : 10 } } }, outputs : { a : '@a', b : '@b' } };
			// both boxes stand on the z axis (x and y in [-5, 5]); b turned a quarter turn about (0, 1000) lands on x in [-5, 5],
			// y in [995, 1005], then moves down by 985: its near face at y = 10, a's at y = 5. The old formula left the face at
			// 10 - 1.1e-13 (cos 90 = 6.1e-17 times the 1000 to the centre of the turn), so the distance was 4.999999999999886
			var r = new Graph().clearance(pair, 'a', 'b', { poseB : { rotate : { axis : [0, 0, 1], degrees : 90, about : [0, 1000, 0] }, translate : [-1000, -985, 0] } });
			r.distance.should.equal(5);
		});

		it('turns the top of a 90 degree twisted extrusion exactly: the top edge that turns onto x = 0 lies exactly on it', function () {
			var sq = { kind : 'path', start : [0, 0], segments : [{ type : 'line', to : [10, 0] }, { type : 'line', to : [10, 10] }, { type : 'line', to : [0, 10] }, { type : 'line', to : [0, 0] }] };
			var m = Extrusion.shell({ outer : sq }, 20, 0, { twist : 90 }).mesh;
			// the bottom edge from (0, 0) to (10, 0) turns onto the y axis at the top; the old formula put its far end at x = 6.1e-16
			var edge = m.vertices.filter(function (p) { return p[2] == 20 && Math.abs(p[0]) < 1e-6; });
			edge.length.should.be.aboveOrEqual(2);
			edge.forEach(function (p) { Object.is(p[0], 0).should.equal(true, String(p)); });
			edge.some(function (p) { return p[1] == 10; }).should.be.true();
		});

		it('gives sind, cosd and tand in expressions, exact at quarter turns, where sin(rad(...)) is not', function () {
			Expr.evaluate('cosd(90)', {}).should.equal(0);
			Expr.evaluate('sind(a)', { a : 180 }).should.equal(0);
			Expr.evaluate('cosd(60) * 2', {}).should.equal(1);
			Expr.evaluate('tand(45 * 4)', {}).should.equal(0);
			Expr.evaluate('sin(rad(180))', {}).should.not.equal(0);
			(function () { Expr.evaluate('tand(90)', {}); }).should.throw();
		});
	});
});
