// gate:fast draws: packages/draw-three/src/Patches.ts src/scene/ src/engine/Parts.ts
var should = require('should');
var fs = require('fs'), path = require('path'), url = require('url');

// The exact surfaces' packing for the GPU (#256, packages/draw-three/src/Patches.ts), in Node: the rational Bézier
// patches are the faces' surfaces. patchEval reads the packed (single-precision) patches as the shader does, and at
// 17 x 17 points of every face of the tulip lamp and of the box with G2 fillets, and of a hand-made sphere and
// cylinder, its point, unit normal, mean and Gaussian curvature must equal the kernel's (Eval.rationalSurfaceDerivatives,
// second order, with the first and second fundamental forms), and the sphere's and cylinder's curvatures their radius'.
// It refuses what the shader cannot evaluate (degree over 7, unclamped or decreasing knots, a weight not above 0, two
// knots that single precision rounds to one, a knot or a span it cannot hold), but packs weights too small for it by scaling them alike, and
// those faces keep their mesh normals.
var ROOT = path.join(__dirname, '..', '..', '..');
// the kernel (the root build, `npm run build`) and the packer (packages/draw-three/dist), loaded when a test of this spec runs
var lib, P;

var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
var cross = function (a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };

// the kernel's point, unit normal, and mean and Gaussian curvature with that normal (do Carmo, "Differential Geometry of
// Curves and Surfaces", 1976, 3-3); null at a pole
var kernelAt = function (S, u, v) {
	var D = lib.Eval.rationalSurfaceDerivatives(S, u, v, 2), c = cross(D[1][0], D[0][1]), l = Math.sqrt(dot(c, c));
	var E = dot(D[1][0], D[1][0]), F = dot(D[1][0], D[0][1]), G = dot(D[0][1], D[0][1]);
	if (!(l > 0)) return null;
	var n = [c[0] / l, c[1] / l, c[2] / l], L = dot(D[2][0], n), M = dot(D[1][1], n), N = dot(D[0][2], n), det = E * G - F * F;
	return { point : D[0][0], normal : n, mean : (L * G - 2 * M * F + N * E) / (2 * det), gauss : (L * N - M * M) / det };
};

// a scene surface (SceneSurface: points not weighted) from the kernel's
var sceneOf = function (S) {
	var cp = S.controlPoints, nu = cp.length, nv = cp[0].length, points = [], weights = [];
	for (var i = 0; i < nu; i++) for (var j = 0; j < nv; j++) { var h = cp[i][j]; points.push(h[0] / h[3], h[1] / h[3], h[2] / h[3]); weights.push(h[3]); }
	return { degreeU : S.degreeU, degreeV : S.degreeV, countU : nu, countV : nv, knotsU : S.knotsU.slice(), knotsV : S.knotsV.slice(), points : points, weights : weights };
};

// a kernel surface from rows of (x, y, z, w) with the points not weighted
var surfaceOf = function (p, q, ku, kv, rows) {
	return { degreeU : p, degreeV : q, knotsU : ku, knotsV : kv, controlPoints : rows.map(function (r) { return r.map(function (a) { return [a[0] * a[3], a[1] * a[3], a[2] * a[3], a[3]]; }); }) };
};
var R = Math.SQRT1_2;
// a quarter circle of radius r about the z axis, as (x, y, w)
var arc = function (r) { return [[r, 0, 1], [r, r, R], [0, r, 1]]; };
// a cylinder, radius 5, height 12 (a quarter turn by a line)
var cylinder = surfaceOf(2, 1, [0, 0, 0, 1, 1, 1], [0, 0, 1, 1], arc(5).map(function (a) { return [[a[0], a[1], 0, a[2]], [a[0], a[1], 12, a[2]]]; }));
// a sphere, radius 7: a quarter meridian turned a quarter round the z axis, then a second quarter turn after a knot
var meridian = [[7, 0, 1], [7, 7, R], [0, 7, 1]];
var sphere = surfaceOf(2, 2, [0, 0, 0, 1, 1, 1], [0, 0, 0, 0.5, 0.5, 1, 1, 1], meridian.map(function (m) {
	// m: (radius from the axis, height, weight)
	return [[m[0], 0, m[1], m[2]], [m[0], m[0], m[1], m[2] * R], [0, m[0], m[1], m[2]], [-m[0], m[0], m[1], m[2] * R], [-m[0], 0, m[1], m[2]]];
}));

// the worst differences between patchEval and the kernel over 17 x 17 points of every face
var compare = function (surfaces) {
	var pack = P.packPatches(surfaces.map(sceneOf)), w = { point : 0, normal : 0, mean : 0, gauss : 0, n : 0, poles : 0, size : 0 };
	surfaces.forEach(function (S, f) {
		var ku = S.knotsU, kv = S.knotsV, u0 = ku[0], u1 = ku[ku.length - 1], v0 = kv[0], v1 = kv[kv.length - 1];
		var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
		S.controlPoints.forEach(function (r) { r.forEach(function (h) { for (var j = 0; j < 3; j++) { lo[j] = Math.min(lo[j], h[j] / h[3]); hi[j] = Math.max(hi[j], h[j] / h[3]); } }); });
		var size = Math.sqrt(dot([hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]));
		w.size = Math.max(w.size, size);
		for (var i = 0; i <= 16; i++) for (var j = 0; j <= 16; j++) {
			var u = u0 + (u1 - u0) * i / 16, v = v0 + (v1 - v0) * j / 16, K = kernelAt(S, u, v), G = P.patchEval(pack, f, u, v);
			if (K == null) continue;
			// left to the mesh normal: a pole or a collapsed edge (Tolerances.ts), counted
			if (G == null) { w.poles++; continue; }
			var p = [G.point[0] + pack.origin[0] - K.point[0], G.point[1] + pack.origin[1] - K.point[1], G.point[2] + pack.origin[2] - K.point[2]];
			w.point = Math.max(w.point, Math.sqrt(dot(p, p)) / size);
			w.normal = Math.max(w.normal, Math.acos(Math.min(1, dot(G.normal, K.normal))) * 180 / Math.PI);
			w.mean = Math.max(w.mean, Math.abs(G.mean - K.mean));
			w.gauss = Math.max(w.gauss, Math.abs(G.gauss - K.gauss));
			w.n++;
		}
	});
	return { pack : pack, worst : w };
};

var partOf = function (file, g2) {
	var d = JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
	if (g2) Object.keys(d.nodes).forEach(function (k) { if (d.nodes[k].type == 'finish/round') d.nodes[k].in.shape = 'curvature'; });
	var g = new lib.Graph(), out = Object.keys(d.outputs)[0], r = g.evaluate(d, { output : out }), view = lib.Meshes.view(g, r, { uv : true });
	var part = lib.Scenes.parts(lib.Scenes.fromGlb(lib.Scenes.toGlb(lib.Parts.of(out, r, view, lib.Parts.lines(r), { shell : g.shellOf(r) }).scene)))[0];
	return part.brep.faces.map(function (f) { return lib.Parts.toSurface(f.surface); });
};

describe('exact surfaces packed for the GPU (#256)', function () {
	this.timeout(120000);
	before(async function () { lib = require(path.join(ROOT, 'dist', 'index.js')); P = await import(url.pathToFileURL(path.join(ROOT, 'packages', 'draw-three', 'dist', 'Patches.js')).href); });

	it('packs the sphere and the cylinder exactly: the curvatures are their radius\'', function () {
		var r = compare([sphere, cylinder]);
		console.log('      sphere and cylinder: ' + r.worst.n + ' points; worst point ' + r.worst.point.toExponential(2) + ' of the size, normal ' + r.worst.normal.toExponential(2) + ' deg, mean ' + r.worst.mean.toExponential(2) + ', Gauss ' + r.worst.gauss.toExponential(2) + ' (per mm, per mm squared); left to the mesh normal: ' + r.worst.poles);
		r.pack.packed.should.equal(2);
		// the sphere's pole is one row of 17 points
		r.worst.poles.should.be.below(18);
		r.worst.point.should.be.below(1e-6); r.worst.normal.should.be.below(1e-3); r.worst.mean.should.be.below(1e-6); r.worst.gauss.should.be.below(1e-6);
		// against the radius: the sphere's mean curvature is 1/7 and its Gaussian 1/49, the cylinder's 1/10 and 0 (the
		// sign of the mean follows S_u x S_v, which points into the sphere here and out of the cylinder)
		var pack = r.pack;
		[[0.3, 0.2], [0.5, 0.5], [0.9, 0.7]].forEach(function (t) {
			var s = P.patchEval(pack, 0, t[0], t[1]), c = P.patchEval(pack, 1, t[0], t[1]);
			Math.abs(Math.abs(s.mean) - 1 / 7).should.be.below(1e-5); Math.abs(s.gauss - 1 / 49).should.be.below(1e-5);
			Math.abs(Math.abs(c.mean) - 1 / 10).should.be.below(1e-5); Math.abs(c.gauss).should.be.below(1e-5);
		});
	});

	[ { name : 'tulip lamp', file : 'test/fixtures/samples/tulip-lamp.graph.json', g2 : false }, { name : 'box with G2 fillets', file : 'test/fixtures/formats/cone-cut.graph.json', g2 : true } ].forEach(function (c) {
		it('packs every face of the ' + c.name + ' as the kernel evaluates it, curvatures included @slow', function () {
			var surfaces = partOf(c.file, c.g2), r = compare(surfaces);
			console.log('      ' + c.name + ': ' + r.pack.packed + ' of ' + surfaces.length + ' faces packed, ' + r.worst.n + ' points; worst point ' + r.worst.point.toExponential(2) + ' of the size, normal ' + r.worst.normal.toExponential(2) + ' deg, mean ' + r.worst.mean.toExponential(2) + ', Gauss ' + r.worst.gauss.toExponential(2) + ' (per mm, per mm squared); left to the mesh normal: ' + r.worst.poles);
			r.pack.packed.should.equal(surfaces.length);
			// at most the rows on collapsed edges: two of 17 points a face
			r.worst.poles.should.not.be.above(34 * surfaces.length);
			// single-precision control points: the point to 1e-6 of the face's size, the normal to a hundredth of a degree,
			// the curvatures to 0.004 per mm (per mm squared), 4 % of the curvature view's full colour (0.1 per mm). A wrong
			// formula is off by the curvature itself; the measured worst is about half the bound (G2 corner blends)
			r.worst.point.should.be.below(1e-6); r.worst.normal.should.be.below(1e-2); r.worst.mean.should.be.below(4e-3); r.worst.gauss.should.be.below(4e-3);
		});
	});

	it('refuses the faces the shader cannot evaluate, and keeps the others', function () {
		var flat = sceneOf(cylinder);
		var high = Object.assign({}, flat, { degreeU : 8, knotsU : [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 1], countU : 9, points : new Array(27 * 2).fill(1), weights : new Array(18).fill(1) });
		var unclamped = Object.assign({}, flat, { knotsU : [0, 0, 0.5, 1, 1, 1] });
		var falling = Object.assign({}, flat, { knotsV : [0, 0, 1, 0.5] });
		var zero = Object.assign({}, flat, { weights : flat.weights.map(function (w, i) { return i == 2 ? 0 : w; }) });
		// two inner knots that single precision rounds to one
		var merged = Object.assign({}, flat, { countV : 4, knotsV : [0, 0, 0.5, 0.50000001, 1, 1], points : flat.points.concat(flat.points), weights : flat.weights.concat(flat.weights) });
		// a break that single precision cannot hold
		var huge = Object.assign({}, flat, { knotsV : [0, 0, 1e40, 1e40] });
		// two breaks single precision holds, whose span it cannot
		var wide = Object.assign({}, flat, { knotsV : [-3e38, -3e38, 3e38, 3e38] });
		var pack = P.packPatches([high, flat, unclamped, falling, zero, merged, huge, wide]);
		pack.packed.should.equal(1);
		[0, 2, 3, 4, 5, 6, 7].forEach(function (f) { pack.faces[8 * f + 6].should.equal(0); should(P.patchEval(pack, f, 0.5, 0.5)).equal(null); });
		should.exist(P.patchEval(pack, 1, 0.5, 0.5));
		// every weight scaled alike, so small that single precision would hold 0: the same surface, packed and evaluated alike
		var tiny = Object.assign({}, flat, { weights : flat.weights.map(function (w) { return w * 1e-50; }) }), both = P.packPatches([flat, tiny]);
		both.packed.should.equal(2);
		var a = P.patchEval(both, 0, 0.3, 0.6), b = P.patchEval(both, 1, 0.3, 0.6);
		for (var k = 0; k < 3; k++) { Math.abs(a.point[k] - b.point[k]).should.be.below(1e-5); Math.abs(a.normal[k] - b.normal[k]).should.be.below(1e-6); }
	});
});
