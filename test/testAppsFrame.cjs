var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;

// The viewer's and the playground's cameras (#195): viewer/frame.ts and playground/frame.ts frame a sphere with plain
// numbers, where main's views framed what they drew with three.js's camera and vectors. They must put the camera where
// main did, to the bit, or every picture moves: here they are held to the frozen copies of main's frames
// (packages/draw-three/test/legacy/frames.ts) on boxes of many sizes and places, in wide, square and tall views. The
// spheres they are given are three.js's own (Box3's for the viewer, the geometry's for the playground), as the drawing
// adapter computes them.

var root = path.join(__dirname, '..');
var F, THREE;
before(function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, stdin : { contents : 'export { frame as viewerFrame } from "./viewer/frame.ts"; export { frame as playgroundFrame } from "./playground/frame.ts"; export * from "./packages/draw-three/test/legacy/frames.ts"; export * as THREE from "three";', resolveDir : root, loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	F = m.exports; THREE = F.THREE;
});

// a mesh of a few points from lo to hi (some inside), as both frames read it
var meshOf = function (lo, hi) {
	var mid = [ 0, 1, 2 ].map(function (k) { return lo[k] * 0.3 + hi[k] * 0.7; });
	var g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lo.concat(hi, mid, [ lo[0], hi[1], lo[2] ])), 3));
	return new THREE.Mesh(g);
};
var v3 = function (v) { return [ v.x, v.y, v.z ]; };
var same = function (got, want, what) {
	got.forEach(function (x, k) { Object.is(x, want[k]).should.be.true(what + ' ' + k + ': ' + x + ' vs ' + want[k]); });
};
var BOXES = [ [ [ 0, 0, 0 ], [ 60, 40, 30 ] ], [ [ -1e-3, -2e-3, 0 ], [ 1e-3, 2e-3, 5e-3 ] ], [ [ -500, 120, -7.25 ], [ 1500, 980.5, 333 ] ],
	[ [ 3.1, -2.7, 0.3 ], [ 3.3, 9.9, 0.31 ] ], [ [ -0.1, -0.1, -0.1 ], [ 0.1, 0.1, 0.1 ] ], [ [ 1e4, 1e4, 1e4 ], [ 1e4 + 3, 1e4 + 5, 1e4 + 1 ] ] ];
var ASPECTS = [ 800 / 600, 1, 320 / 338, 621 / 384, 375 / 812, 1920 / 1080, 700 / 768 ];

describe('the viewer and the playground frame what they show where main did (#195)', function () {
	it('the viewer: the camera, its target and its near and far planes, to the bit', function () {
		var n = 0;
		BOXES.forEach(function (b) {
			ASPECTS.forEach(function (aspect) {
				var group = new THREE.Group(); group.add(meshOf(b[0], b[1]));
				var camera = new THREE.PerspectiveCamera(35, aspect, 0.1, 20000), controls = { target : new THREE.Vector3() };
				camera.up.set(0, 0, 1);
				F.frameViewer(camera, controls, group);
				var s = new THREE.Box3().setFromObject(group).getBoundingSphere(new THREE.Sphere());
				var got = F.viewerFrame({ center : v3(s.center), radius : s.radius }, 35, aspect), what = JSON.stringify(b) + ' at ' + aspect;
				same(got.position, v3(camera.position), what + ': position');
				same(got.target, v3(controls.target), what + ': target');
				Object.is(got.near, camera.near).should.be.true(what + ': near');
				Object.is(got.far, camera.far).should.be.true(what + ': far');
				n++;
			});
		});
		n.should.equal(BOXES.length * ASPECTS.length);
	});

	it('the playground: the camera and its target to the bit; its near and far planes untouched', function () {
		BOXES.forEach(function (b) {
			ASPECTS.forEach(function (aspect) {
				var mesh = meshOf(b[0], b[1]), sun = new THREE.DirectionalLight(0xffffff, 1.4), floor = new THREE.Mesh(new THREE.CircleGeometry(1, 64));
				var camera = new THREE.PerspectiveCamera(35, aspect, 1, 5000), controls = { target : new THREE.Vector3() };
				camera.up.set(0, 0, 1);
				F.framePlayground(camera, controls, mesh, sun, floor);
				var g = mesh.geometry; g.computeBoundingSphere();
				var got = F.playgroundFrame({ center : v3(g.boundingSphere.center), radius : g.boundingSphere.radius }, 35, aspect), what = JSON.stringify(b) + ' at ' + aspect;
				same(got.position, v3(camera.position), what + ': position');
				same(got.target, v3(controls.target), what + ': target');
				should.not.exist(got.near); should.not.exist(got.far);
			});
		});
	});
});
