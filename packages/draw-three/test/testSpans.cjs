var should = require('should');
var path = require('path'), url = require('url');

// The plan of an exact curve (#255, packages/draw-three/src/Spans.ts), in Node: the spans are the curve (every span's
// point equals the kernel's NURBS point at the matching parameter, to 1e-12 of the curve's size), and the plan for a
// view keeps every chord within a quarter of a pixel of the projected curve, measured at 64 points inside each
// segment, on curves of degree 1 to 5, rational and not, seen at zooms from 1x to 10,000x; the plan leaves out what is
// off the screen, and refuses the curves it cannot draw exactly.
var ROOT = path.join(__dirname, '..', '..', '..');
var lib = require(path.join(ROOT, 'dist', 'index.js'));
var S;

var W = 800, H = 600, FOV = 35;

// three.js's look-at perspective camera, column-major, in double precision: clip from model
var clipOf = function (eye, target, near, far) {
	var sub = function (a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; };
	var unit = function (a) { var l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };
	var cross = function (a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };
	var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
	var z = unit(sub(eye, target)), x = unit(cross([0, 0, 1], z)), y = cross(z, x);
	var view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
	var f = 1 / Math.tan(FOV / 2 * Math.PI / 180), a = W / H;
	var proj = [f / a, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
	var out = new Array(16).fill(0);
	for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) for (var k = 0; k < 4; k++) out[4 * c + r] += proj[4 * k + r] * view[4 * c + k];
	return out;
};
// a clip matrix moved to the spans' origin (the plan reads points about it)
var about = function (m, o) {
	var t = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0], o[1], o[2], 1], out = new Array(16).fill(0);
	for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) for (var k = 0; k < 4; k++) out[4 * c + r] += m[4 * k + r] * t[4 * c + k];
	return out;
};
var pixel = function (m, p) {
	var cx = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], cy = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], cw = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
	return cw > 0 ? [(cx / cw + 1) / 2 * W, (cy / cw + 1) / 2 * H] : null;
};

// the test curves, as the editor's values give them (WireNurbs)
var wire = function (c) { return { degree : c.degree, knots : c.knots.slice(), points : lib.Eval.dehomogenize1d(c.controlPoints), weights : lib.Eval.weight1d(c.controlPoints) }; };
var curves = function () {
	var circle = lib.Make.arc([5, -3, 2], [1, 0, 0], [0, Math.sqrt(0.5), Math.sqrt(0.5)], 40, 0, 2 * Math.PI);
	var out = [ { name : 'circle', c : wire(circle) } ];
	// degrees 1 to 5, inner knots, uneven weights
	[1, 2, 3, 4, 5].forEach(function (p) {
		var n = p + 4, pts = [], w = [];
		for (var i = 0; i < n; i++) { pts.push([12 * i - 30, 25 * Math.sin(1.3 * i), 9 * Math.cos(0.7 * i)]); w.push(1 + 0.6 * ((i * 7) % 3)); }
		var knots = [];
		for (var k = 0; k <= p; k++) knots.push(0);
		for (var j = 1; j < n - p; j++) knots.push(j * j);
		for (var k2 = 0; k2 <= p; k2++) knots.push((n - p) * (n - p));
		out.push({ name : 'degree ' + p, c : { degree : p, knots : knots, points : pts, weights : w } });
	});
	return out;
};
var kernelPoint = function (c, u) { return lib.Eval.rationalCurvePoint(new lib.NurbsCurveData(c.degree, c.knots, lib.Eval.homogenize1d(c.points, c.weights)), u); };

describe('exact curves: spans and their plan (#255)', function () {
	before(async function () { S = await import(url.pathToFileURL(path.join(ROOT, 'packages', 'draw-three', 'dist', 'Spans.js')).href); });

	it('cuts a curve into spans that are the curve itself', function () {
		curves().forEach(function (k) {
			var c = k.c, set = S.spansOf(c);
			should.exist(set, k.name);
			var distinct = c.knots.filter(function (u, i) { return i == 0 || u != c.knots[i - 1]; });
			set.count.should.equal(distinct.length - 1, k.name);
			var worst = 0;
			for (var s = 0; s < set.count; s++) for (var i = 0; i <= 16; i++) {
				var t = i / 16, u = distinct[s] + t * (distinct[s + 1] - distinct[s]);
				var a = S.spanPoint(set, s, t), b = kernelPoint(c, u);
				worst = Math.max(worst, Math.hypot(a[0] + set.origin[0] - b[0], a[1] + set.origin[1] - b[1], a[2] + set.origin[2] - b[2]));
			}
			worst.should.be.below(1e-12 * 100, k.name + ': ' + worst);
			// the ends and the end tangent
			var e = kernelPoint(c, distinct[distinct.length - 1]);
			Math.hypot(set.last[0] - e[0], set.last[1] - e[1], set.last[2] - e[2]).should.be.below(1e-9);
		});
	});

	it('keeps every planned chord within a quarter of a pixel of the projected curve, at zooms from 1x to 10,000x', function () {
		var worst = 0, segments = [];
		curves().forEach(function (k) {
			var set = S.spansOf(k.c), n = set.degree + 1;
			[1, 10, 100, 1000, 10000].forEach(function (zoom) {
				var target = zoom == 1 ? set.origin : S.spanPoint(set, 0, 0.37).map(function (x, j) { return x + set.origin[j]; });
				var d = [-0.45, -0.7, 0.55], L = Math.hypot(d[0], d[1], d[2]), dist = 400 / zoom;
				var eye = [0, 1, 2].map(function (j) { return target[j] + dist * d[j] / L; });
				var model = clipOf(eye, target, dist / 100, dist * 4 + 400), clip = about(model, set.origin);
				var plan = { segments : new Float32Array(4), count : 0 };
				S.planSpans(set, { clip : clip, width : W, height : H, sag : 0.25, margin : 4 }, plan);
				plan.count.should.be.above(0, k.name + ' at ' + zoom + 'x');
				segments.push(plan.count);
				for (var i = 0; i < plan.count; i++) {
					var s = Math.round(plan.segments[4 * i] / n), t0 = plan.segments[4 * i + 2], t1 = plan.segments[4 * i + 3];
					plan.segments[4 * i + 1].should.equal(set.degree);
					var a = pixel(clip, S.spanPoint(set, s, t0)), b = pixel(clip, S.spanPoint(set, s, t1));
					if (a == null || b == null) continue;
					for (var j = 1; j < 64; j++) {
						var p = pixel(clip, S.spanPoint(set, s, t0 + (t1 - t0) * j / 64));
						if (p == null) continue;
						// the distance from the curve's point to the chord
						var ab = [b[0] - a[0], b[1] - a[1]], ap = [p[0] - a[0], p[1] - a[1]], l2 = ab[0] * ab[0] + ab[1] * ab[1];
						var f = l2 == 0 ? 0 : Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1]) / l2));
						worst = Math.max(worst, Math.hypot(ap[0] - f * ab[0], ap[1] - f * ab[1]));
					}
				}
			});
		});
		console.log('      farthest chord from the curve: ' + worst.toFixed(4) + ' px; segments per view: ' + Math.min.apply(null, segments) + ' to ' + Math.max.apply(null, segments));
		worst.should.be.belowOrEqual(0.25);
	});

	it('plans nothing for a curve off the screen or behind the eye', function () {
		var set = S.spansOf(curves()[0].c);
		var plan = { segments : new Float32Array(4), count : 0 };
		// looking away from the circle
		S.planSpans(set, { clip : about(clipOf([0, 0, 500], [0, 0, 1000], 1, 2000), set.origin), width : W, height : H, sag : 0.25, margin : 4 }, plan);
		plan.count.should.equal(0);
		// looking at a point 1,000 mm beside it
		S.planSpans(set, { clip : about(clipOf([1000, 0, 300], [1000, 0, 0], 1, 2000), set.origin), width : W, height : H, sag : 0.25, margin : 4 }, plan);
		plan.count.should.equal(0);
	});

	it('refuses what it cannot draw exactly, so the polyline is drawn as before', function () {
		var good = curves()[1].c;
		should(S.spansOf(Object.assign({}, good, { knots : [0].concat(good.knots.slice(1, -1)).concat([99, 100]) }))).be.null(); // ends not clamped
		should(S.spansOf(Object.assign({}, good, { weights : good.weights.map(function (w, i) { return i == 1 ? 0 : w; }) }))).be.null(); // a weight of 0
		should(S.spansOf(Object.assign({}, good, { degree : 12 }))).be.null(); // past the shader's degree
		should(S.spansOf(Object.assign({}, good, { points : good.points.slice(1) }))).be.null(); // counts that disagree
		should(S.spansOf(Object.assign({}, good, { knots : good.knots.slice().reverse() }))).be.null(); // knots that decrease
	});
});
