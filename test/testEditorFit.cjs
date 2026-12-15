var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;

// The editor's camera (#195): editor/fit.ts frames a sphere with plain numbers, where main's view framed the drawn object
// with three.js's camera and vectors. It must put the camera where main did, to the bit, or every picture moves: here it is
// held to the frozen copy of main's fit (packages/draw-three/test/legacy/fit.ts) on boxes of many sizes and places, in
// wide, square and tall views, from the side (one solid) and from the front (the shelf).

var root = path.join(__dirname, '..');
var F, THREE;
before(function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, stdin : { contents : 'export * from "./editor/fit.ts"; export { fit as frozenFit } from "./packages/draw-three/test/legacy/fit.ts"; export * as THREE from "three";', resolveDir : root, loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	F = m.exports; THREE = F.THREE;
});

// a mesh whose box runs from lo to hi, as main's fit read it (Box3.setFromObject), and the sphere round that box
var box = function (lo, hi) {
	var g = new THREE.BufferGeometry();
	g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(lo.concat(hi)), 3));
	return new THREE.Mesh(g);
};
var sphereOf = function (o) {
	var s = new THREE.Box3().setFromObject(o).getBoundingSphere(new THREE.Sphere());
	return { center : [ s.center.x, s.center.y, s.center.z ], radius : s.radius };
};

describe('the editor frames what it shows where main did (#195)', function () {
	it('puts the camera, its target and its near and far planes where main\'s fit did, to the bit', function () {
		var boxes = [ [ [ 0, 0, 0 ], [ 60, 40, 30 ] ], [ [ -1e-3, -2e-3, 0 ], [ 1e-3, 2e-3, 5e-3 ] ], [ [ -500, 120, -7.25 ], [ 1500, 980.5, 333 ] ],
			[ [ 3.1, -2.7, 0.3 ], [ 3.3, 9.9, 0.31 ] ], [ [ -0.1, -0.1, -0.1 ], [ 0.1, 0.1, 0.1 ] ] ];
		var aspects = [ 800 / 600, 1, 320 / 338, 621 / 384, 375 / 812, 1920 / 1080 ];
		var n = 0;
		boxes.forEach(function (b) {
			aspects.forEach(function (aspect) {
				[ false, true ].forEach(function (front) {
					var o = box(b[0], b[1]);
					var camera = new THREE.PerspectiveCamera(35, aspect, 1, 5000), controls = { target : new THREE.Vector3(), update : function () {} };
					camera.up.set(0, 0, 1);
					F.frozenFit(camera, controls, o, front);
					var got = F.fitCamera(sphereOf(o), aspect, front), what = JSON.stringify(b) + ' at ' + aspect + (front ? ', front' : '');
					// Object.is: the same double, bit for bit (and -0 apart from 0)
					[ 0, 1, 2 ].forEach(function (k) {
						Object.is(got.position[k], camera.position.getComponent(k)).should.be.true(what + ': position ' + k + ' ' + got.position[k] + ' vs ' + camera.position.getComponent(k));
						Object.is(got.target[k], controls.target.getComponent(k)).should.be.true(what + ': target ' + k);
					});
					Object.is(got.near, camera.near).should.be.true(what + ': near');
					Object.is(got.far, camera.far).should.be.true(what + ': far');
					n++;
				});
			});
		});
		n.should.equal(60);
	});

	it('hands the drawing the tangent of half the field of view that main\'s camera had', function () {
		F.FOV.should.equal(new THREE.PerspectiveCamera(35).fov);
		// main's marks kept their screen size with this tangent (worldPerPixel in packages/draw-three/test/legacy/previews.ts,
		// line 346), and three's camera projects through the same half angle (updateProjectionMatrix)
		var camera = new THREE.PerspectiveCamera(35);
		Object.is(F.TAN_HALF_FOV, Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)).should.be.true();
		Object.is(F.TAN_HALF_FOV, Math.tan(THREE.MathUtils.DEG2RAD * 0.5 * camera.fov)).should.be.true();
	});
});
