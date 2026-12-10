var should = require('should');
var fs = require('fs');
var path = require('path');
var crypto = require('crypto');
var lib = require('../dist/index.js');
var budget = require('./support/budget.cjs');
var Graph = lib.Graph, GraphError = lib.GraphError;

// Values on wires (#175): Graph.values gives every value of a document with the name its compiled value carries and, for the
// previewed ones, the data to draw them. The tests compare numbers: values with their expected JSON, polylines and triangles with
// exact curves and surfaces evaluated here, by formulas written in this file (not by the code under test), and names carried by
// built values across an edit of an upstream parameter, with a check that the comparison can fail.

var root = path.join(__dirname, '..');
var read = function (p) { return JSON.parse(fs.readFileSync(path.join(root, p), 'utf8')); };
var fixture = function (n) { return read('test/fixtures/wires/' + n + '.graph.json'); };
// a value as JSON, with typed arrays written as arrays
var plain = function (x) { return JSON.stringify(x, function (k, v) { return ArrayBuffer.isView(v) ? Array.from(v) : v; }); };
var byNode = function (r) { var out = {}; r.values.forEach(function (v) { out[v.node] = v; }); return out; };

// half a unit in the last place of a 32-bit float, for the largest coordinate m, in three dimensions: what packing a vertex moves it by
var f32 = function (m) { return Math.sqrt(3) * m * Math.pow(2, -24); };
var dist = function (a, b) { return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); };
var vertices = function (a) { var out = []; for (var i = 0; i < a.length; i += 3) out.push([a[i], a[i + 1], a[i + 2]]); return out; };
var largest = function (pts) { return pts.reduce(function (m, p) { return Math.max(m, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2]), 1); }, 1); };

// the distance from a point to the segment [a, b]
var toSegment = function (p, a, b) {
	var ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
	var len2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2];
	var s = len2 == 0 ? 0 : Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / len2));
	return Math.hypot(ap[0] - s * ab[0], ap[1] - s * ab[1], ap[2] - s * ab[2]);
};
// the distance from a point to a triangle: to its plane when the foot lies inside, else to its nearest edge
var toTriangle = function (p, a, b, c) {
	var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], w = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
	var d = function (x, y) { return x[0] * y[0] + x[1] * y[1] + x[2] * y[2]; };
	var uu = d(u, u), uv = d(u, v), vv = d(v, v), wu = d(w, u), wv = d(w, v), den = uu * vv - uv * uv;
	var edges = Math.min(toSegment(p, a, b), toSegment(p, b, c), toSegment(p, c, a));
	if (Math.abs(den) < 1e-300) return edges;
	var s = (vv * wu - uv * wv) / den, t = (uu * wv - uv * wu) / den;
	if (s < 0 || t < 0 || s + t > 1) return edges;
	return Math.hypot(w[0] - s * u[0] - t * v[0], w[1] - s * u[1] - t * v[1], w[2] - s * u[2] - t * v[2]);
};
// the distance from a point to a curve t -> point, t in [0, 1]: the nearest of many samples, then refined by golden sections
var toCurve = function (f, p) {
	var N = 4000, best = Infinity, bt = 0;
	for (var i = 0; i <= N; i++) { var q = dist(f(i / N), p); if (q < best) { best = q; bt = i / N; } }
	var lo = Math.max(0, bt - 1 / N), hi = Math.min(1, bt + 1 / N), g = (Math.sqrt(5) - 1) / 2;
	for (var k = 0; k < 60; k++) {
		var a = hi - g * (hi - lo), b = lo + g * (hi - lo);
		if (dist(f(a), p) < dist(f(b), p)) hi = b; else lo = a;
	}
	return Math.min(best, dist(f((lo + hi) / 2), p));
};
// the largest distance of the exact curve from a polyline, at many points of the curve (including the tenths of every segment's range)
var deviationOf = function (f, poly) {
	var M = 4000, worst = 0;
	for (var i = 0; i <= M; i++) {
		var p = f(i / M), near = Infinity;
		for (var s = 0; s + 1 < poly.length; s++) near = Math.min(near, toSegment(p, poly[s], poly[s + 1]));
		worst = Math.max(worst, near);
	}
	return worst;
};
// the NURBS of a document's JSON form as the kernel's data, and its point at u
var curveOfJson = function (c) { return new lib.NurbsCurveData(c.degree, c.knots, lib.Eval.homogenize1d(c.points, c.weights)); };
var nurbsAt = function (c, t) {
	var k = c.knots, p = c.degree, data = curveOfJson(c);
	return lib.Eval.rationalCurvePoint(data, k[p] + t * (k[k.length - 1 - p] - k[p]));
};

describe("values on wires (#175)", function () {
	this.timeout(budget(120000));

	describe("the value of every type, in its JSON form", function () {
		it('gives one entry for every value output of types.graph.json, none for its number and its solid, each with the JSON the types describe', function () {
			var r = new Graph().values(fixture('types'));
			should.not.exist(r.error);
			r.values.map(function (v) { return v.node; }).should.eql(['i', 'b', 't', 'c', 'd', 'dn', 'p', 'vp', 'v', 'pl', 'cv', 'sf']);
			var by = byNode(r);
			by.i.value.should.equal(7);
			by.b.value.should.equal(true);
			by.t.value.should.equal('line one "quoted"\néè ☃');
			by.c.value.should.equal('#A0b1C2');
			by.d.value.should.eql([2, 9.5]);
			by.v.value.should.eql([0, 1, 0]);
			by.p.value.should.eql([1, 2.5, -3]);
			by.cv.value.should.eql({ degree : 2, knots : [0, 0, 0, 1, 1, 1], points : [[0, 0, 0], [5, 10, 0], [10, 0, 0]], weights : [1, 0.7, 1] });
			by.sf.value.should.eql({ degreeU : 1, degreeV : 1, knotsU : [0, 0, 1, 1], knotsV : [0, 0, 1, 1], points : [[[0, 0, 0], [0, 10, 1]], [[10, 0, 2], [10, 10, 3]]], weights : [[1, 1], [1, 1]] });
			['integer', 'boolean', 'text', 'colour', 'domain', 'domain', 'point', 'vector', 'vector', 'plane', 'curve', 'surface'].forEach(function (type, i) {
				r.values[i].type.should.equal(type, r.values[i].node);
				r.values[i].port.should.equal('value');
			});
			by.cv.kind.should.equal('nurbs');
			// nothing is drawn unless asked
			r.values.forEach(function (v) { should.not.exist(v.preview, v.node); });
		});

		it('keeps every coordinate of a point wired into a vector bit for bit, and gives a number wired into a domain as [0, n]', function () {
			var p = [0.1 + 0.2, 1 / 3, -0, 123456789.123456789, 5e-324];
			var d = { version : 2, nodes : { n : { type : 'number', in : { value : 12 } }, p : { type : 'point', in : { value : [p[0], p[1], p[2]] } },
				q : { type : 'point', in : { value : [p[3], p[4], 1e300] } }, v : { type : 'vector', in : { value : '@p' } }, w : { type : 'vector', in : { value : '@q' } },
				dn : { type : 'domain', in : { value : '@n' } } }, outputs : {} };
			var by = byNode(new Graph().values(d));
			[0, 1, 2].forEach(function (i) { Object.is(by.v.value[i], p[i]).should.equal(true, 'v.' + i + ' ' + by.v.value[i]); });
			[3, 4].forEach(function (i) { Object.is(by.w.value[i - 3], p[i]).should.equal(true, 'w.' + i); });
			by.w.value[2].should.equal(1e300);
			by.dn.value.should.eql([0, 12]);
		});

		it('gives a plane with unit axes at right angles and z = x cross y, from axes that are neither', function () {
			var d = { version : 2, nodes : { n : { type : 'number', in : { value : 3 } }, pl : { type : 'plane', in : { value : { origin : [1, 2, 'n'], x : [3, 4, 0], y : [1, 1, 5] } } } }, outputs : {} };
			var f = byNode(new Graph().values(d)).pl.value;
			f.origin.should.eql([1, 2, 3]);
			var len = function (a) { return Math.hypot(a[0], a[1], a[2]); }, dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
			len(f.x).should.be.approximately(1, 1e-12);
			len(f.y).should.be.approximately(1, 1e-12);
			len(f.z).should.be.approximately(1, 1e-12);
			Math.abs(dot(f.x, f.y)).should.be.below(1e-12);
			f.x.forEach(function (c, i) { c.should.be.approximately([0.6, 0.8, 0][i], 1e-12); });
			var x = f.x, y = f.y, cross = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
			cross.forEach(function (c, i) { c.should.be.approximately(f.z[i], 1e-12); });
			// the second axis is the written one less its part along the first
			dot(f.y, [0, 0, 1]).should.be.approximately(5 / Math.hypot(0.16, -0.12, 5), 1e-12);
		});

		it('says when a plane was made square, with the angle and the lengths it had, and gives the squared plane (the owner, 2026-12-01 on #175)', function () {
			var plane = function (x, y) { return { type : 'plane', in : { value : { origin : [0, 0, 0], x : x, y : y } } }; };
			var d = { version : 2, nodes : { n : { type : 'number', in : { value : 2 } },
				long : plane(['n', 0, 0], [0, 1, 0]), slant : plane([1, 0, 0], [1, 1, 0]), both : plane([3, 4, 0], [1, 1, 5]),
				unit : plane([1, 0, 0], [0, 1, 0]), round : plane([0.6, 0.8, 0], [-0.8, 0.6, 0]), half : plane([Math.SQRT1_2, Math.SQRT1_2, 0], [-Math.SQRT1_2, Math.SQRT1_2, 0]) }, outputs : {} };
			var by = byNode(new Graph().values(d));
			// an x of length 2 given by a number node: evaluated, then said
			by.long.warning.should.equal('the plane was made square: its x axis was 2 long and was made 1 long');
			by.long.value.x.should.eql([1, 0, 0]);
			// a y at 45 degrees to x, and sqrt 2 long
			by.slant.warning.should.equal('the plane was made square: its y axis was at 45° to its x axis and was turned to 90°; its y axis was 1.41421 long and was made 1 long');
			by.slant.value.y[0].should.be.approximately(0, 1e-15);
			by.slant.value.y[1].should.be.approximately(1, 1e-15);
			// the angle measured independently: acos(x.y / |x||y|) for x = (3, 4, 0), y = (1, 1, 5)
			var angle = Math.acos(7 / (5 * Math.sqrt(27))) * 180 / Math.PI;
			by.both.warning.should.equal('the plane was made square: its y axis was at ' + Number(angle.toPrecision(6)) + '° to its x axis and was turned to 90°; its x axis was 5 long and was made 1 long; its y axis was ' + Number(Math.sqrt(27).toPrecision(6)) + ' long and was made 1 long');
			// a plane written square says nothing, nor one that is square up to rounding
			['unit', 'round', 'half'].forEach(function (k) { should.not.exist(by[k].warning, k); should.exist(by[k].value, k); });
		});

		it('says on a curve when the plane written on its own port was made square, and not when the plane comes by a wire', function () {
			var d = { version : 2, nodes : {
				own : { type : 'curve/arc', in : { plane : { origin : [0, 0, 0], x : [2, 0, 0], y : [0, 1, 0] }, radius : 5, angles : [0, 90] } },
				pl : { type : 'plane', in : { value : { origin : [0, 0, 0], x : [2, 0, 0], y : [0, 1, 0] } } },
				wired : { type : 'curve/circle', in : { plane : '@pl', radius : 5 } },
				fine : { type : 'curve/circle', in : { plane : { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0] }, radius : 5 } } }, outputs : {} };
			var by = byNode(new Graph().values(d));
			by.own.warning.should.equal('"plane": the plane was made square: its x axis was 2 long and was made 1 long');
			// the arc is built in the squared plane: its end at 90 degrees lies at (0, 5, 0)
			var pts = by.own.value.points, w = by.own.value.weights, last = pts[pts.length - 1];
			[last[0] / w[w.length - 1], last[1] / w[w.length - 1]].forEach(function (c, i) { c.should.be.approximately([0, 5][i], 1e-12); });
			// said once, on the plane node that wrote it
			by.pl.warning.should.match(/x axis was 2 long/);
			should.not.exist(by.wired.warning);
			should.not.exist(by.fine.warning);
		});

		it('says nothing on a plane node whose value is a wire from another plane, and gives it the same squared plane', function () {
			var d = { version : 2, nodes : {
				pl : { type : 'plane', in : { value : { origin : [0, 0, 0], x : [2, 0, 0], y : [0, 1, 0] } } },
				p2 : { type : 'plane', in : { value : '@pl' } } }, outputs : {} };
			var by = byNode(new Graph().values(d));
			by.pl.warning.should.match(/x axis was 2 long/);
			should.not.exist(by.p2.warning);
			by.p2.value.should.eql(by.pl.value);
		});

		it('never says a y axis "at 90°" was turned to 90°: an angle off 90° by less than 6 digits shows its digits', function () {
			// y tilted from the y axis by 1e-9 rad: |cos| = sin(1e-9) is above AS_WRITTEN (1e-12) and the angle rounds to 90 at 6 digits
			var t = 1e-9, d = { version : 2, nodes : { near : { type : 'plane', in : { value : { origin : [0, 0, 0], x : [1, 0, 0], y : [Math.sin(t), Math.cos(t), 0] } } } }, outputs : {} };
			var w = byNode(new Graph().values(d)).near.warning;
			var m = /its y axis was at ([0-9.e+-]+)° to its x axis/.exec(w);
			should.exist(m, w);
			Number(m[1]).should.not.equal(90);
			Number(m[1]).should.be.approximately(90 - t * 180 / Math.PI, 1e-9);
		});

		it('gives a plane whose axes lie along each other its own error and keeps the other values', function () {
			var d = { version : 2, nodes : { bad : { type : 'plane', in : { value : { origin : [0, 0, 0], x : [1, 0, 0], y : [2, 0, 0] } } }, p : { type : 'point', in : { value : [1, 2, 3] } } }, outputs : {} };
			var by = byNode(new Graph().values(d));
			by.bad.error.should.match(/"bad\.value" takes a plane/);
			by.bad.error.should.match(/its y axis lies along its x axis/);
			should.not.exist(by.bad.value);
			by.p.value.should.eql([1, 2, 3]);
		});

		it('gives the resolved numbers of parameters set from outside, and of expressions over them', function () {
			var d = fixture('geometry');
			var a = byNode(new Graph().values(d)), b = byNode(new Graph().values(d, { set : { r : 31 } }));
			a.tip.value.should.eql([8, 0, 4]);
			b.tip.value.should.eql([31, 0, 15.5]);
			a.pl.value.origin.should.eql([4, 0, 1]);
			b.pl.value.origin.should.eql([15.5, 0, 1]);
		});

		it('gives a function curve as its expressions with the parameters written in', function () {
			var d = { version : 2, nodes : { k : { type : 'number', in : { value : 4 } }, f : { type : 'curve/function', in : { x : 'k * cos(t)', y : '-k * sin(t)', z : '2 * t' } } }, outputs : {} };
			var f = byNode(new Graph().values(d)).f;
			f.kind.should.equal('function');
			f.value.should.eql({ variable : 't', x : '4 * cos(t)', y : '-4 * sin(t)', z : '2 * t' });
		});
	});

	describe("the exact curve", function () {
		it('lies on the arc\'s circle and in its plane at 50 parameters, and the pipe\'s wired arc is that curve', function () {
			var d = fixture('curve-kinds');
			d.nodes.pl = { type : 'plane', in : { value : { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0] } } };
			d.nodes.arc.in.plane = '@pl';
			d.nodes.arc.in.angles = [30, 300];
			// the pipe is fed by the arc: what it is given is the curve this value describes
			d.nodes.tube.in.path.should.equal('@arc');
			var r = byNode(new Graph().values(d));
			r.arc.kind.should.equal('arc');
			var c = r.arc.value;
			c.degree.should.equal(2);
			for (var i = 0; i <= 50; i++) {
				var p = nurbsAt(c, i / 50);
				Math.abs(Math.hypot(p[0], p[1]) - 20).should.be.below(1e-12, 'radius at ' + i);
				Math.abs(p[2]).should.be.below(1e-12, 'plane at ' + i);
			}
			var a0 = nurbsAt(c, 0), a1 = nurbsAt(c, 1);
			a0[0].should.be.approximately(20 * Math.cos(30 * Math.PI / 180), 1e-12);
			a0[1].should.be.approximately(20 * Math.sin(30 * Math.PI / 180), 1e-12);
			a1[0].should.be.approximately(20 * Math.cos(300 * Math.PI / 180), 1e-12);
			a1[1].should.be.approximately(20 * Math.sin(300 * Math.PI / 180), 1e-12);
			// the line, the circle, the polyline of degree 1 and the cubic are given too
			r.line.value.should.eql({ degree : 1, knots : [0, 0, 1, 1], points : [[0, 0, 0], [30, 40, 0]], weights : [1, 1] });
			r.circle.kind.should.equal('circle');
			for (var j = 0; j < 30; j++) {
				var q = nurbsAt(r.circle.value, j / 30);
				Math.abs(Math.hypot(q[0], q[1]) - 15).should.be.below(1e-12);
			}
			r.poly.value.degree.should.equal(1);
			r.cubic.value.degree.should.equal(3);
			r.cubic.value.weights.should.eql([1, 1, 1, 1, 1, 1]);
		});

		it('gives an arc that runs the other way round the same points, and refuses one that runs more than a full turn', function () {
			var d = { version : 2, nodes : { up : { type : 'curve/arc', in : { radius : 10, angles : [10, 200] } }, down : { type : 'curve/arc', in : { radius : 10, angles : [200, 10] } },
				twice : { type : 'curve/arc', in : { radius : 10, angles : [0, 720] } } }, outputs : { } };
			var r = byNode(new Graph().values(d));
			for (var i = 0; i <= 20; i++) {
				var a = nurbsAt(r.up.value, i / 20), b = nurbsAt(r.down.value, 1 - i / 20);
				dist(a, b).should.be.below(1e-12, 'at ' + i);
			}
			var start = nurbsAt(r.down.value, 0);
			start[0].should.be.approximately(10 * Math.cos(200 * Math.PI / 180), 1e-12);
			start[1].should.be.approximately(10 * Math.sin(200 * Math.PI / 180), 1e-12);
			r.twice.error.should.match(/more than a full turn/);
			should.not.exist(r.twice.value);
		});
	});

	describe("previews within the tolerance", function () {
		var exact = {
			arc : function (t) { var a = (30 + t * 270) * Math.PI / 180; return [20 * Math.cos(a), 20 * Math.sin(a), 0]; },
			circle : function (t) { var a = t * 2 * Math.PI; return [15 * Math.cos(a), 15 * Math.sin(a), 0]; },
			line : function (t) { return [30 * t, 40 * t, 5 * t]; },
			fn : function (t) { return [20 * Math.cos(2 * Math.PI * t), 20 * Math.sin(2 * Math.PI * t), 30 * t]; }
		};
		var cubic = { degree : 3, knots : [0, 0, 0, 0, 1, 3, 4, 4, 4, 4], points : [[0, 0, 0], [10, 20, 0], [20, -10, 5], [30, 15, 10], [40, 0, 5], [50, 10, 0]] };
		// a rational quadratic circle of radius 15 (the weights matter: without them the points leave the circle)
		var rational = { degree : 2, knots : [0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 4], weights : [1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1, Math.SQRT1_2, 1],
			points : [[15, 0, 0], [15, 15, 0], [0, 15, 0], [-15, 15, 0], [-15, 0, 0], [-15, -15, 0], [0, -15, 0], [15, -15, 0], [15, 0, 0]] };
		exact.rational = function (t) { return nurbsAt(rational, t); };
		exact.cubic = function (t) { return nurbsAt({ degree : 3, knots : cubic.knots, points : cubic.points, weights : [1, 1, 1, 1, 1, 1] }, t); };
		var doc = function () {
			return { version : 2, nodes : {
				arc : { type : 'curve/arc', in : { radius : 20, angles : [30, 300] } }, circle : { type : 'curve/circle', in : { radius : 15 } },
				line : { type : 'curve/line', in : { from : [0, 0, 0], to : [30, 40, 5] } }, cubic : { type : 'curve', in : { value : cubic } },
				fn : { type : 'curve/function', in : { x : '20 * cos(2 * pi * t)', y : '20 * sin(2 * pi * t)', z : '30 * t' } },
				rational : { type : 'curve', in : { value : rational } } }, outputs : {},
				view : { preview : ['arc', 'circle', 'line', 'cubic', 'fn', 'rational'] } };
		};
		var cases = ['arc', 'circle', 'line', 'cubic', 'fn', 'rational'];

		[0.1, 0.01].forEach(function (tol) {
			cases.forEach(function (name) {
				it('a ' + name + ' polyline, tolerance ' + tol + ': every vertex on the exact curve, deviation at most the tolerance, at most 65 536 vertices', function () {
					var r = byNode(new Graph().values(doc(), tol == 0.1 ? {} : { tolerance : tol }));
					var pre = r[name].preview;
					pre.polyline.should.be.instanceof(Float32Array);
					var poly = vertices(pre.polyline), slack = f32(largest(poly));
					poly.length.should.be.above(1).and.not.above(65536);
					// the vertices are on the curve, to the precision of the 32-bit floats they are packed in
					poly.forEach(function (p, i) { toCurve(exact[name], p).should.be.below(1e-9 + slack, 'vertex ' + i); });
					// the first and last vertices are the curve's ends
					dist(poly[0], exact[name](0)).should.be.below(1e-9 + slack);
					dist(poly[poly.length - 1], exact[name](1)).should.be.below(1e-9 + slack);
					// what the polyline says it measured is within the tolerance, and the curve measured against it independently agrees
					pre.deviation.should.not.be.above(tol);
					// the independent measure is at the tenths of each segment and everywhere between: a hair above the nine-point measure is allowed
					deviationOf(exact[name], poly).should.be.below(tol + slack + 1e-4 * tol, name + ' ' + tol);
					if (name == 'line') poly.length.should.equal(2);
				});
			});
		});

		it('a finer tolerance gives more vertices, and a curve is sampled at the parameter t the pipes sample', function () {
			var a = new Graph().values(doc()), b = new Graph().values(doc(), { tolerance : 0.001 });
			b.values[0].preview.polyline.length.should.be.above(a.values[0].preview.polyline.length);
			// a circle sampled at t = i / 8 has its vertices among the polyline's (the start of the refinement)
			var poly = vertices(byNode(a).circle.preview.polyline);
			for (var i = 0; i < 8; i++) {
				var p = exact.circle(i / 8);
				poly.some(function (q) { return dist(p, q) < 1e-6; }).should.equal(true, 'sample ' + i);
			}
		});

		it('draws only what view.preview lists, or what options.preview gives, and nothing for a point, a vector or a plane', function () {
			var d = doc();
			d.view = { preview : ['arc'] };
			d.nodes.p = { type : 'point', in : { value : [1, 2, 3] } };
			var r = byNode(new Graph().values(d));
			should.exist(r.arc.preview);
			['circle', 'line', 'cubic', 'fn', 'rational', 'p'].forEach(function (n) { should.not.exist(r[n].preview, n); });
			var s = byNode(new Graph().values(d, { preview : ['circle', 'p'] }));
			should.exist(s.circle.preview);
			should.not.exist(s.arc.preview);
			should.not.exist(s.p.preview);
			// a document that has no view.preview draws no preview
			delete d.view;
			should.not.exist(byNode(new Graph().values(d)).arc.preview);
		});

		it('stops a tiny tolerance at 65 536 vertices, and says how far from the curve it stayed', function () {
			var d = { version : 2, nodes : { w : { type : 'curve/function', in : { x : '5000 * sin(300 * t)', y : '5000 * cos(311 * t)', z : '0' } } }, outputs : {}, view : { preview : ['w'] } };
			var r = byNode(new Graph().values(d, { tolerance : 1e-9 })).w;
			var n = r.preview.polyline.length / 3;
			n.should.be.above(1000).and.not.above(65536);
			// the tolerance is raised to 0.001 mm: no segment is measured to be further than that, unless the cap stopped it
			(r.preview.deviation <= 0.001 || n >= 65000).should.equal(true, 'deviation ' + r.preview.deviation + ' at ' + n);
		});

		it('a surface literal: triangles = 2 x cells, every cell centre within the tolerance of the triangles, four boundary polylines', function () {
			var pts = [];
			for (var i = 0; i < 3; i++) { var row = []; for (var j = 0; j < 3; j++) row.push([10 * i, 10 * j, i == 1 && j == 1 ? 24 : 0]); pts.push(row); }
			var sf = { degreeU : 2, degreeV : 2, knotsU : [0, 0, 0, 1, 1, 1], knotsV : [0, 0, 0, 1, 1, 1], points : pts };
			var data = new lib.NurbsSurfaceData(2, 2, sf.knotsU, sf.knotsV, lib.Eval.homogenize2d(pts, null));
			var S = function (u, v) { return lib.Eval.rationalSurfacePoint(data, u, v); };
			var d = { version : 2, nodes : { s : { type : 'surface', in : { value : sf } } }, outputs : {}, view : { preview : ['s'] } };
			[0.1, 0.01].forEach(function (tol) {
				var pre = byNode(new Graph().values(d, { tolerance : tol })).s.preview;
				var tris = pre.idx.length / 3, cells = tris / 2, n = Math.round(Math.sqrt(cells));
				(n * n).should.equal(cells);
				(tris).should.equal(2 * cells);
				pre.pos.length.should.equal(3 * (n + 1) * (n + 1));
				pre.deviation.should.not.be.above(tol);
				var P = vertices(pre.pos), slack = f32(largest(P));
				// the surface at the centre of every cell of the uniform grid over its parameter range is near the triangles
				var worst = 0;
				for (var a = 0; a < n; a++) for (var b = 0; b < n; b++) {
					var c = S((a + 0.5) / n, (b + 0.5) / n), near = Infinity;
					for (var k = 0; k < tris; k++) near = Math.min(near, toTriangle(c, P[pre.idx[3 * k]], P[pre.idx[3 * k + 1]], P[pre.idx[3 * k + 2]]));
					worst = Math.max(worst, near);
				}
				worst.should.be.below(tol + slack, 'cell centres, ' + tol);
				// a plane would need one cell; this surface needs more, and a finer tolerance more still
				if (tol == 0.1) n.should.be.above(1);
				// the boundary: four polylines, closing up at the surface's corners
				pre.loops.length.should.equal(4);
				var corner = [S(0, 0), S(1, 0), S(1, 1), S(0, 1)];
				pre.loops.forEach(function (loop, i) {
					var q = vertices(loop);
					q.length.should.equal(n + 1);
					dist(q[0], corner[i]).should.be.below(slack + 1e-9);
					dist(q[q.length - 1], corner[(i + 1) % 4]).should.be.below(slack + 1e-9);
					// every boundary vertex is on the surface's edge
					var edge = [function (t) { return S(t, 0); }, function (t) { return S(1, t); }, function (t) { return S(1 - t, 1); }, function (t) { return S(0, 1 - t); }][i];
					q.forEach(function (p, k) { toCurve(edge, p).should.be.below(slack + 1e-9, 'loop ' + i + ' vertex ' + k); });
				});
			});
		});
	});

	describe("meshes from solids", function () {
		var doc = function () {
			return { version : 2, nodes : { box : { type : 'primitive/box', in : { width : 10, depth : 20, height : 30 } }, ms : { type : 'mesh/from-solid', in : { of : '@box' } },
				mv : { type : 'transform/move', in : { geometry : '@ms', x : 5 } } }, outputs : {}, view : { preview : ['ms', 'mv'] } };
		};
		var meshOf = function (pre) {
			var m = new lib.TriMesh();
			vertices(pre.pos).forEach(function (p) { m.addVertex(p); });
			for (var i = 0; i < pre.idx.length; i += 3) m.addTriangle(pre.idx[i], pre.idx[i + 1], pre.idx[i + 2]);
			return m;
		};

		it('a mesh from Solid to mesh of a 10 by 20 by 30 box is a closed 2-manifold of volume 6000, with its triangle count as its value', async function () {
			var r = byNode(new Graph().values(doc())).ms;
			r.type.should.equal('mesh');
			r.value.should.eql({ triangles : 12 });
			var m = meshOf(r.preview);
			m.triangles.length.should.equal(12);
			var rep = m.checkClosedManifold();
			rep.closedManifold.should.equal(true);
			rep.boundaryEdges.should.equal(0);
			Math.abs(m.signedVolume() - 6000).should.be.below(6000 * 1e-9);
			var Module = (await import('manifold-3d')).default, wasm = await Module();
			wasm.setup();
			var mf = new wasm.Manifold(new wasm.Mesh(m.toManifoldMesh()));
			try { mf.status().should.equal('NoError'); } finally { mf.delete(); }
		});

		it('moved by (5, 0, 0) through transform/move.geometry, every vertex has the unmoved x plus 5 exactly, y and z as they were, and the same volume', function () {
			var r = byNode(new Graph().values(doc()));
			var a = r.ms.preview, b = r.mv.preview;
			b.pos.length.should.equal(a.pos.length);
			for (var i = 0; i < a.pos.length; i += 3) {
				b.pos[i].should.equal(a.pos[i] + 5);
				b.pos[i + 1].should.equal(a.pos[i + 1]);
				b.pos[i + 2].should.equal(a.pos[i + 2]);
			}
			Array.from(b.idx).should.eql(Array.from(a.idx));
			var m = meshOf(b);
			m.checkClosedManifold().closedManifold.should.equal(true);
			Math.abs(m.signedVolume() - 6000).should.be.below(6000 * 1e-9);
			r.mv.name.should.equal('mv/ms');
			r.mv.value.should.eql({ triangles: 12 });
		});

		it('a mesh mirrored by a negative scale keeps its triangles facing outward: its volume is still 6000', function () {
			var d = doc();
			d.nodes.mv = { type : 'transform/scale', in : { geometry : '@ms', factor : -1 } };
			var m = meshOf(byNode(new Graph().values(d)).mv.preview);
			m.signedVolume().should.be.approximately(6000, 6000 * 1e-9);
		});

		it('gives a mesh whose solid cannot be built its own error, and the other values', function () {
			var d = doc();
			d.nodes.box.in.width = '1 / 0';
			d.nodes.p = { type : 'point', in : { value : [1, 2, 3] } };
			var r = byNode(new Graph().values(d));
			should.exist(r.ms.error);
			r.p.value.should.eql([1, 2, 3]);
		});
	});

	describe("a value that cannot be evaluated", function () {
		it('gives an integer whose expression is not whole its own error, naming the node, the port and both types, and the other values', function () {
			var d = { version : 2, nodes : { n : { type : 'number', in : { value : 10 } }, i : { type : 'integer', in : { value : 'n / 4' } }, j : { type : 'integer', in : { value : 'n / 5' } },
				p : { type : 'point', in : { value : [1, 2, 3] } } }, outputs : {} };
			var r = byNode(new Graph().values(d));
			r.i.error.should.equal('Graph: "i.value" takes an integer; converting "i.value" from a number failed: it is 2.5, which is not a whole number; change the value at "i.value" or connect another integer output');
			should.not.exist(r.i.value);
			r.j.value.should.equal(2);
			r.p.value.should.eql([1, 2, 3]);
		});

		it('gives the values of the nodes that do compile when the document is refused, with the error and the node at fault', function () {
			var r = new Graph().values(fixture('refused'));
			r.values.map(function (v) { return v.node; }).should.eql(['p']);
			r.values[0].value.should.eql([0, 0, 0]);
			r.error.should.match(/"u\.a" takes a solid, but "p\.value" is a point/);
			r.failure.should.eql({ stage : 'node', node : 'u', type : 'boolean/union', port : 'a' });
		});

		it('gives a value made of the failing node its own error, and the others theirs', function () {
			var d = fixture('refused');
			d.nodes.ms = { type : 'mesh/from-solid', in : { of : '@u' } };
			d.nodes.v = { type : 'vector', in : { value : '@p' } };
			var r = byNode(new Graph().values(d));
			r.p.value.should.eql([0, 0, 0]);
			r.v.value.should.eql([0, 0, 0]);
			r.ms.error.should.match(/"u\.a" takes a solid/);
			r.ms.type.should.equal('mesh');
		});

		it('gives a document with a key the format does not have its error, keeps its good values, and a model document has none', function () {
			var r = new Graph().values({ version : 2, nodes : { a : { type : 'point', in : { value : [0, 0, 0] } } }, outputs : {}, zzz : 1 });
			// the document is refused as a whole; the node in it that is fine still gives its value
			r.values.map(function (v) { return v.node; }).should.eql(['a']);
			r.error.should.match(/"zzz" is not a key/);
			r.failure.stage.should.equal('document');
			new Graph().values({ version : 1, parameters : {}, features : {}, output : 'x' }).should.eql({ values : [] });
		});
	});

	describe("documents without outputs, components and determinism", function () {
		it('gives the values of a document with no outputs: one curve and one point', function () {
			var d = { version : 2, nodes : { c : { type : 'curve/function', in : { x : 't', y : '0', z : '0' } }, p : { type : 'point', in : { value : [1, 2, 3] } } }, outputs : {}, view : { preview : ['c'] } };
			var r = new Graph().values(d);
			should.not.exist(r.error);
			r.values.map(function (v) { return v.node; }).should.eql(['c', 'p']);
			// a straight function curve needs no more than its eight starting segments
			var poly = vertices(r.values[0].preview.polyline);
			poly.length.should.equal(9);
			poly[0].should.eql([0, 0, 0]);
			poly[8].should.eql([1, 0, 0]);
			r.values[0].preview.deviation.should.be.below(1e-12);
			r.values[1].value.should.eql([1, 2, 3]);
			// a document that has no `outputs` key at all
			delete d.outputs;
			new Graph().values(d).values.length.should.equal(2);
		});

		it('does not list the values inside a component, only those of the top-level nodes', function () {
			var d = { version : 2, components : { part : { version : 2, nodes : { w : { type : 'number', in : { value : 5 } }, q : { type : 'point', in : { value : ['w', 0, 0] } }, b : { type : 'primitive/box' } }, outputs : { body : '@b' } } },
				nodes : { inst : { type : 'component', use : '#part' }, p : { type : 'point', in : { value : [1, 2, 3] } } }, outputs : { s : '@inst.body' } };
			new Graph().values(d).values.map(function (v) { return v.node; }).should.eql(['p']);
		});

		it('gives the same values twice and from two Graph instances: the same bytes once typed arrays are written as arrays', function () {
			var d = fixture('geometry');
			d.view = { preview : ['a', 'l', 'ms', 'mm', 'ci', 'cc'] };
			d.nodes.sf = { type : 'surface', in : { value : { degreeU : 1, degreeV : 1, knotsU : [0, 0, 1, 1], knotsV : [0, 0, 1, 1], points : [[[0, 0, 0], [0, 10, 1]], [[10, 0, 2], [10, 10, 3]]] } } };
			d.view.preview.push('sf');
			var g = new Graph();
			var a = plain(g.values(d)), b = plain(g.values(d)), c = plain(new Graph().values(d));
			a.should.equal(b);
			a.should.equal(c);
			a.length.should.be.above(1000);
		});
	});

	describe("names carried by built values (WIRE-03)", function () {
		var builds = function () {
			var d = fixture('geometry');
			return [new Graph().values(d), new Graph().values(d, { set : { r : 31 } }), new Graph().values(d, { set : { r : 5 } })].map(byNode);
		};
		// every value that depends on the number r: the plane, the point, the arc, the line from the point, the arc's four images, the image of an image and a curve of the arc
		var DOWN = ['pl', 'tip', 'a', 'l', 'm', 'ro', 'sc', 'pc', 'm2', 'cc'];
		var digest = function (v) { return crypto.createHash('sha256').update(JSON.stringify(v.value)).digest('hex').slice(0, 8); };

		it('keeps the names of the values built from an upstream parameter across three builds, while each value itself changes', function () {
			var b = builds(), d = fixture('geometry');
			DOWN.forEach(function (id) {
				// the edit reached the value: its JSON differs between every two builds
				[[0, 1], [0, 2], [1, 2]].forEach(function (pair) {
					JSON.stringify(b[pair[0]][id].value).should.not.equal(JSON.stringify(b[pair[1]][id].value), id + ' between builds ' + pair);
				});
				// and the name it carries is the same in all three
				b[0][id].name.should.not.equal('');
				b[1][id].name.should.equal(b[0][id].name, id);
				b[2][id].name.should.equal(b[0][id].name, id);
				// the name is the one the document alone predicts
				b[0][id].name.should.equal(Graph.resolvedType(d, id, b[0][id].port).name);
			});
			// names are unique and non-empty over every value of the document
			var seen = {};
			Object.keys(b[0]).forEach(function (id) {
				var n = b[0][id].name;
				n.length.should.be.above(0);
				should.not.exist(seen[n], n);
				seen[n] = true;
				b[1][id].name.should.equal(n);
				b[2][id].name.should.equal(n);
			});
			b[0].m.name.should.equal('m/a');
			b[0].m2.name.should.equal('m2/m/a');
		});

		it('names a value derived from the built value differ across the same edit: the comparison can fail', function () {
			var b = builds();
			DOWN.forEach(function (id) {
				var derived = b.map(function (x) { return x[id].name + '#' + digest(x[id]); });
				derived[1].should.not.equal(derived[0], id);
				derived[2].should.not.equal(derived[0], id);
				derived[2].should.not.equal(derived[1], id);
			});
		});
	});
});
