var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var verb = require('../dist/index.js');

// The playground's STL export writes main's bytes (#195): playground/stl.ts computes each facet's normal with plain
// numbers, where main's binarySTL used three.js's vectors (packages/draw-three/test/legacy/stl.ts, main's as it was).
// Both are bundled and given the same triangles; the files must be equal byte for byte.
var ROOT = path.join(__dirname, '..');
function load(file) {
	var out = esbuild.buildSync({ entryPoints : [ path.join(ROOT, file) ], absWorkingDir : ROOT, bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'silent' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	return m.exports.binarySTL;
}
function pack(mesh) {
	var pos = new Float32Array(mesh.vertices.length * 3), idx = new Uint32Array(mesh.triangles.length * 3);
	mesh.vertices.forEach(function (v, i) { pos[3 * i] = v[0]; pos[3 * i + 1] = v[1]; pos[3 * i + 2] = v[2]; });
	mesh.triangles.forEach(function (t, i) { idx[3 * i] = t[0]; idx[3 * i + 1] = t[1]; idx[3 * i + 2] = t[2]; });
	return { pos : pos, idx : idx };
}

describe('the playground\'s STL export (#195)', function () {
	var now, main;
	before(function () { now = load('playground/stl.ts'); main = load('packages/draw-three/test/legacy/stl.ts'); });

	var CUBE = { pos : new Float32Array([ 0,0,0, 10,0,0, 10,10,0, 0,10,0, 0,0,10, 10,0,10, 10,10,10, 0,10,10 ]),
		idx : new Uint32Array([ 0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4, 1,2,6, 1,6,5, 2,3,7, 2,7,6, 3,0,4, 3,4,7 ]) };
	// a triangle with two corners on one point and one with three points on a line: zero normals, written as 0, 0, 0
	var DEGENERATE = { pos : new Float32Array([ 0,0,0, 1,2,3, 1,2,3, 2,4,6 ]), idx : new Uint32Array([ 0,1,2, 0,1,3, 1,0,3 ]) };

	[ [ 'a cube', function () { return CUBE; } ], [ 'degenerate triangles', function () { return DEGENERATE; } ],
		[ 'a sphere', function () { return pack(verb.Primitives.sphere(5).tessellate()); } ],
		[ 'a sphere far from the origin, in thousandths', function () { var m = pack(verb.Primitives.sphere(0.37).tessellate()); for (var i = 0; i < m.pos.length; i++) m.pos[i] += 1234.567; return m; } ],
	].forEach(function (c) {
		it('writes main\'s bytes for ' + c[0], function () {
			var m = c[1](), a = now(m.pos, m.idx), b = main(m.pos, m.idx);
			a.length.should.equal(84 + 50 * m.idx.length / 3);
			Buffer.compare(Buffer.from(a), Buffer.from(b)).should.equal(0);
		});
	});

	it('writes unit normals that point out of the cube', function () {
		var s = now(CUBE.pos, CUBE.idx), dv = new DataView(s.buffer);
		for (var t = 0; t < 12; t++) {
			var o = 84 + 50 * t, n = [ dv.getFloat32(o, true), dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true) ];
			Math.hypot(n[0], n[1], n[2]).should.be.approximately(1, 1e-6);
			var c = [ 0, 1, 2 ].map(function (k) { return (dv.getFloat32(o + 12 + 4 * k, true) + dv.getFloat32(o + 24 + 4 * k, true) + dv.getFloat32(o + 36 + 4 * k, true)) / 3 - 5; });
			(n[0] * c[0] + n[1] * c[1] + n[2] * c[2]).should.be.above(0);
		}
	});
});
