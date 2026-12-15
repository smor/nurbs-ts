var should = require('should');
var path = require('path');
var esbuild = require('esbuild');
var PACKAGE_ALIAS = require('../scripts/bundle-alias.cjs').PACKAGE_ALIAS;
var budget = require('./support/budget.cjs');

// The 3D drawings of previewed values (packages/draw-three/src/Overlay.ts since #195; editor/previews.ts before, #175, D-10): the objects built per type, read from the built three.js
// objects (kinds, counts, colours, widths, no dashes, the occluded copies, 10,000 points in one batch). three.js builds them
// without a renderer, so the test bundles Overlay.ts (and editor/previews.ts's colours) with esbuild as test/testEditorValues.cjs bundles values.ts. The sizes and
// colours are the UI spec's (04-UI-SPEC.md, "3D preview per type").

var root = path.join(__dirname, '..');
var P, THREE;
before(function () {
	var out = esbuild.buildSync({ alias : PACKAGE_ALIAS, stdin : { contents : 'export * from "../packages/draw-three/src/Overlay.ts"; export { tokens, viewLabel } from "./previews.ts"; export { TAN_HALF_FOV } from "./fit.ts"; export * as THREE from "three";', resolveDir : path.join(root, 'editor'), loader : 'ts' },
		bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
	var m = { exports : {} };
	new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
	P = m.exports; THREE = P.THREE;
});

var LIGHT = { '--w-placement' : '#3d24a8', '--w-curve' : '#0a9275', '--w-text' : '#a81f6e', '--solid' : '#8fa7bf', '--ink' : '#1b2430', '--panel' : '#ffffff' };
var DARK = { '--w-placement' : '#6a58d6', '--w-curve' : '#00d6a3', '--w-text' : '#e83381', '--solid' : '#7f97b0', '--ink' : '#e3e8ee', '--panel' : '#1a2028' };
var tokens = function (t) { return P.tokens({ getPropertyValue : function (n) { return t[n] == null ? '' : ' ' + t[n] + ' '; } }); };
var RES = { width : 400, height : 300, pixelRatio : 1 };

var value = function (type, v, extra) { return Object.assign({ node : 'n', port : 'value', type : type, name : 'n', value : v }, extra); };
var curve = function (pts, name) { return value('curve', { degree : 1 }, { node : name || 'c', name : name || 'c', kind : 'arc', preview : { polyline : new Float32Array(pts), deviation : 0 } }); };
var point = function (x, y, z, name) { return value('point', [x, y, z], { node : name || 'p', name : name || 'p' }); };
var build = function (values, t) { return P.buildPreviews(values, tokens(t || LIGHT), RES); };

// every object of a group, with whether it is the copy drawn where a solid hides it
var ghost = function (o) { for (var x = o; x != null; x = x.parent) if (x.userData.ghost === true) return true; return false; };
var all = function (g, test, wantGhost) { var out = []; g.traverse(function (o) { if (test(o) && ghost(o) === !!wantGhost) out.push(o); }); return out; };
var lines = function (g, wantGhost) { return all(g, function (o) { return o.isLine2 === true; }, wantGhost); };
var segments = function (g, wantGhost) { return all(g, function (o) { return o.isLineSegments2 === true && o.isLine2 !== true; }, wantGhost); };
var pointsOf = function (g, wantGhost) { return all(g, function (o) { return o.isPoints === true; }, wantGhost); };
var meshes = function (g, wantGhost, type) { return all(g, function (o) { return o.isMesh === true && o.isLineSegments2 !== true && (type == null || o.geometry.type == type); }, wantGhost); };
var marks = function (g, wantGhost) { return all(g, function (o) { return o.userData.mark === true; }, wantGhost); };
var hex = function (c) { return '#' + c.getHexString(); };
var ends = function (line) { var a = line.geometry.attributes, n = a.instanceStart.count, last = n - 1; return { start : [a.instanceStart.getX(0), a.instanceStart.getY(0), a.instanceStart.getZ(0)], end : [a.instanceEnd.getX(last), a.instanceEnd.getY(last), a.instanceEnd.getZ(last)], segments : n }; };
var near = function (a, b, tol) { a.length.should.equal(b.length); for (var i = 0; i < a.length; i++) Math.abs(a[i] - b[i]).should.be.below(tol || 1e-5); };
var materialsOf = function (g) { var out = []; g.traverse(function (o) { if (o.material) out.push(o.material); }); return out; };

describe('the 3D drawings of previewed values (#175, D-10)', function () {
	this.timeout(budget(60000));

	describe('the colours', function () {
		it('reads the six tokens from a style, trimmed, and the light theme where one is missing', function () {
			var t = tokens(DARK);
			t.should.eql({ placement : '#6a58d6', curve : '#00d6a3', text : '#e83381', solid : '#7f97b0', ink : '#e3e8ee', panel : '#1a2028' });
			var none = tokens({});
			none.curve.should.equal('#0a9275');
			none.panel.should.equal('#ffffff');
		});

		it('draws in the tokens it is given: the same curve is another colour after a theme change', function () {
			var c = curve([0, 0, 0, 10, 0, 0]);
			hex(lines(build([c], LIGHT))[0].material.color).should.equal('#0a9275');
			hex(lines(build([c], DARK))[0].material.color).should.equal('#00d6a3');
		});
	});

	describe('a curve', function () {
		it('is a 2 px solid line in the curve colour, not tone-mapped, with a 6 px start dot and an 8 px arrowhead at its end', function () {
			var g = build([curve([0, 0, 0, 10, 0, 0, 10, 10, 0])]);
			var l = lines(g);
			l.length.should.equal(1);
			var m = l[0].material;
			m.linewidth.should.equal(2);
			hex(m.color).should.equal('#0a9275');
			m.dashed.should.equal(false);
			m.toneMapped.should.equal(false);
			var e = ends(l[0]);
			e.segments.should.equal(2);
			near(e.start, [0, 0, 0]); near(e.end, [10, 10, 0]);
			var d = pointsOf(g);
			d.length.should.equal(1);
			d[0].geometry.attributes.position.count.should.equal(1);
			d[0].material.uniforms.uSize.value.should.equal(6);
			near([d[0].geometry.attributes.position.getX(0), d[0].geometry.attributes.position.getY(0)], [0, 0]);
			var arrows = meshes(g, false, 'ConeGeometry');
			arrows.length.should.equal(1);
			arrows[0].geometry.parameters.height.should.equal(8);
			hex(arrows[0].material.color).should.equal('#0a9275');
			// the head sits at the curve's end and points along its last segment (+y)
			var head = arrows[0].parent;
			near(head.position.toArray(), [10, 10, 0]);
			near(new THREE.Vector3(0, 0, 1).applyQuaternion(head.quaternion).toArray(), [0, 1, 0]);
		});

		it('is a closed curve with its dot and no arrowhead', function () {
			var g = build([curve([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0])]);
			pointsOf(g).length.should.equal(1);
			meshes(g, false, 'ConeGeometry').length.should.equal(0);
			lines(g).length.should.equal(1);
		});

		it('points its arrowhead along the last segment that has a length (a repeated end vertex does not turn it)', function () {
			var g = build([curve([0, 0, 0, 10, 0, 0, 10, 0, 0])]);
			var head = meshes(g, false, 'ConeGeometry')[0].parent;
			near(new THREE.Vector3(0, 0, 1).applyQuaternion(head.quaternion).toArray(), [1, 0, 0]);
		});
	});

	describe('points', function () {
		it('draws three points as one Points object of 3 vertices: a round 8 px sprite with a 1.5 px panel outline, constant screen size', function () {
			var g = build([point(1, 2, 3, 'a'), point(4, 5, 6, 'b'), point(7, 8, 9, 'c')]);
			var p = pointsOf(g);
			p.length.should.equal(1);
			p[0].geometry.attributes.position.count.should.equal(3);
			near(Array.from(p[0].geometry.attributes.position.array), [1, 2, 3, 4, 5, 6, 7, 8, 9]);
			var u = p[0].material.uniforms;
			u.uSize.value.should.equal(8 + 2 * 1.5);
			u.uRimWidth.value.should.equal(1.5);
			hex(u.uColor.value).should.equal('#3d24a8');
			hex(u.uRim.value).should.equal('#ffffff');
			p[0].material.toneMapped.should.equal(false);
			g.userData.count.should.equal(3);
		});

		it('draws 10,000 points as one Points object of 10,000 vertices (one draw call)', function () {
			var many = [];
			for (var i = 0; i < 10000; i++) many.push(point(i % 100, Math.floor(i / 100), 0, 'p' + i));
			var g = build(many);
			pointsOf(g).length.should.equal(1);
			pointsOf(g)[0].geometry.attributes.position.count.should.equal(10000);
			pointsOf(g, true).length.should.equal(1);
			g.userData.count.should.equal(10000);
		});

		it('draws nothing for a point whose value is not three finite numbers', function () {
			var g = build([value('point', [1, 2]), value('point', [1, NaN, 3]), value('point', null), value('point', 'x')]);
			g.children.length.should.equal(0);
			g.userData.count.should.equal(0);
		});
	});

	describe('a vector', function () {
		it('is a 2 px shaft from the origin of the true length, with a 10 px head at its tip', function () {
			var g = build([value('vector', [3, 4, 0])]);
			var l = lines(g);
			l.length.should.equal(1);
			l[0].material.linewidth.should.equal(2);
			hex(l[0].material.color).should.equal('#3d24a8');
			var e = ends(l[0]);
			near(e.start, [0, 0, 0]); near(e.end, [3, 4, 0]);
			new THREE.Vector3(...e.end).length().should.be.approximately(5, 1e-6);
			var h = meshes(g, false, 'ConeGeometry');
			h.length.should.equal(1);
			h[0].geometry.parameters.height.should.equal(10);
			near(h[0].parent.position.toArray(), [3, 4, 0]);
			near(new THREE.Vector3(0, 0, 1).applyQuaternion(h[0].parent.quaternion).toArray(), [0.6, 0.8, 0]);
		});

		it('draws a zero vector as a 6 px diamond and no shaft', function () {
			var g = build([value('vector', [0, 0, 0])]);
			lines(g).length.should.equal(0);
			var d = meshes(g, false, 'OctahedronGeometry');
			d.length.should.equal(1);
			(2 * d[0].geometry.parameters.radius).should.equal(6);
			meshes(g, false, 'ConeGeometry').length.should.equal(0);
		});
	});

	describe('a plane', function () {
		var plane = function (o, x, y) { var z = new THREE.Vector3(...x).cross(new THREE.Vector3(...y)).toArray(); return value('plane', { origin : o, x : x, y : y, z : z }); };

		it('is a 56 px glyph at its origin: a 1.5 px square outline, an 18% fill, ticks of 28, 20 and 24 px, and a 6 px dot at the normal tick', function () {
			var g = build([plane([1, 2, 3], [1, 0, 0], [0, 1, 0])]);
			var glyph = marks(g)[0];
			near(glyph.position.toArray(), [1, 2, 3]);
			var fill = meshes(g, false, 'PlaneGeometry')[0];
			fill.geometry.parameters.width.should.equal(56);
			fill.geometry.parameters.height.should.equal(56);
			fill.material.opacity.should.be.approximately(0.18, 1e-9);
			hex(fill.material.color).should.equal('#3d24a8');
			fill.material.toneMapped.should.equal(false);
			var l = lines(g);
			l.length.should.equal(4);
			l.forEach(function (x) { x.material.linewidth.should.equal(1.5); x.material.dashed.should.equal(false); x.material.toneMapped.should.equal(false); hex(x.material.color).should.equal('#3d24a8'); });
			var square = l.filter(function (x) { return ends(x).segments == 4; });
			square.length.should.equal(1);
			var ticks = l.filter(function (x) { return ends(x).segments == 1; }).map(function (x) { return ends(x).end; });
			ticks.map(function (e) { return Math.hypot(e[0], e[1], e[2]); }).sort(function (a, b) { return a - b; }).map(function (n) { return Math.round(n); }).should.eql([20, 24, 28]);
			var dot = pointsOf(g)[0];
			dot.material.uniforms.uSize.value.should.equal(6);
			near([dot.geometry.attributes.position.getX(0), dot.geometry.attributes.position.getY(0), dot.geometry.attributes.position.getZ(0)], [0, 0, 24]);
		});

		it('turns its glyph to the plane: the x tick along the plane\'s x axis and the normal tick along its normal', function () {
			var g = build([plane([0, 0, 0], [0, 1, 0], [0, 0, 1])]);
			var q = marks(g)[0].quaternion;
			near(new THREE.Vector3(1, 0, 0).applyQuaternion(q).toArray(), [0, 1, 0]);
			near(new THREE.Vector3(0, 0, 1).applyQuaternion(q).toArray(), [1, 0, 0]);
		});

		it('draws nothing for a plane whose axes are missing or have no length', function () {
			build([value('plane', { origin : [0, 0, 0], x : [0, 0, 0], y : [0, 1, 0], z : [0, 0, 1] })]).children.length.should.equal(0);
			build([value('plane', { origin : [0, 0, 0] })]).children.length.should.equal(0);
		});
	});

	describe('lines are solid, and a solid hides them faintly', function () {
		var everything = function () {
			return build([curve([0, 0, 0, 10, 0, 0, 10, 10, 0], 'c'), value('vector', [3, 4, 0]), point(1, 1, 1, 'q'), value('plane', { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0], z : [0, 0, 1] })]);
		};

		it('has no dashed line and no dashed material anywhere', function () {
			materialsOf(everything()).forEach(function (m) {
				m.type.should.not.match(/Dashed/);
				if (m.isLineMaterial) m.dashed.should.equal(false);
			});
			lines(everything()).length.should.be.above(0);
		});

		it('draws a second copy of every line and point that a solid hides, with the greater-depth test, at 30%, writing no depth', function () {
			var g = everything();
			lines(g, true).length.should.equal(lines(g).length);
			pointsOf(g, true).length.should.equal(pointsOf(g).length);
			meshes(g, true, 'ConeGeometry').length.should.equal(meshes(g, false, 'ConeGeometry').length);
			lines(g, true).forEach(function (l) { l.material.depthFunc.should.equal(THREE.GreaterDepth); l.material.depthWrite.should.equal(false); l.material.transparent.should.equal(true); l.material.opacity.should.be.approximately(0.3, 1e-9); });
			pointsOf(g, true).forEach(function (p) { p.material.depthFunc.should.equal(THREE.GreaterDepth); p.material.depthWrite.should.equal(false); p.material.opacity.should.be.approximately(0.3, 1e-9); p.material.uniforms.uOpacity.value.should.be.approximately(0.3, 1e-9); });
			// the drawn copy itself: the ordinary depth test, opaque
			lines(g).forEach(function (l) { l.material.depthFunc.should.equal(THREE.LessEqualDepth); l.material.opacity.should.equal(1); });
		});

		it('keeps the 30% of the fill and of a faint line on top of its own opacity (18% fill hidden: 5.4%)', function () {
			var g = build([value('plane', { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 1, 0], z : [0, 0, 1] })]);
			meshes(g, true, 'PlaneGeometry')[0].material.opacity.should.be.approximately(0.18 * 0.3, 1e-9);
		});
	});

	describe('a value without what it needs draws nothing', function () {
		it('draws nothing for a curve with no preview data, an error, no value, or a polyline that is not points', function () {
			var plain = value('curve', { degree : 1 });
			var failed = value('curve', undefined, { error : 'x' });
			var bad = value('curve', { degree : 1 }, { preview : { polyline : [0, 0, 0, 1, 1, 1], deviation : 0 } });
			var short = value('curve', { degree : 1 }, { preview : { polyline : new Float32Array([0, 0, 0]), deviation : 0 } });
			var g = build([plain, failed, bad, short, value('vector', [1, 0, 0], { error : 'x' }), value('domain', [0, 1]), value('number', 3)]);
			g.children.length.should.equal(0);
			g.userData.count.should.equal(0);
		});
	});

	describe('screen sizes', function () {
		it('sets the resolution of every line material, and the pixel ratio of every point', function () {
			var g = build([curve([0, 0, 0, 10, 0, 0]), point(0, 0, 0)]);
			P.setResolution(g, 800, 600, 2);
			materialsOf(g).filter(function (m) { return m.isLineMaterial; }).forEach(function (m) { near([m.resolution.x, m.resolution.y], [800, 600]); });
			materialsOf(g).filter(function (m) { return m.uniforms && m.uniforms.uRatio; }).forEach(function (m) { m.uniforms.uRatio.value.should.equal(2); });
		});

		it('scales a mark from its distance to the camera, so it keeps its size in pixels (10 px of the 600 px view)', function () {
			var cam = new THREE.PerspectiveCamera(35, 1, 1, 5000); P.setTanHalfFov(cam, P.TAN_HALF_FOV);
			cam.position.set(0, -100, 0); cam.up.set(0, 0, 1); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
			var g = build([value('vector', [0, 0, 0])]);
			var d = marks(g)[0];
			P.scaleMarks(g, cam, 600);
			var perPixel = 2 * 100 * Math.tan(THREE.MathUtils.degToRad(35) / 2) / 600;
			d.scale.x.should.be.approximately(perPixel, 1e-9);
			cam.position.set(0, -200, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
			P.scaleMarks(g, cam, 600);
			d.scale.x.should.be.approximately(2 * perPixel, 1e-9);
		});
	});

	describe('disposing', function () {
		it('frees each geometry and material once, whatever the copies share', function () {
			var g = build([curve([0, 0, 0, 10, 0, 0, 10, 10, 0]), value('vector', [3, 4, 0]), point(1, 1, 1)]);
			var count = new Map();
			var watch = function (x) { if (!count.has(x)) { count.set(x, 0); x.addEventListener('dispose', function () { count.set(x, count.get(x) + 1); }); } };
			g.traverse(function (o) { if (o.geometry) watch(o.geometry); if (o.material) watch(o.material); });
			P.dispose(g);
			count.size.should.be.above(6);
			Array.from(count.values()).every(function (n) { return n == 1; }).should.equal(true);
		});
	});

	describe('a surface', function () {
		var square = function (loops) {
			return value('surface', { degreeU : 1 }, { node : 's', name : 's', preview : { pos : new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]), idx : new Uint32Array([0, 1, 2, 0, 2, 3]),
				loops : loops === undefined ? [new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0, 0, 0, 0])] : loops, deviation : 0 } });
		};

		it('is an opaque double-sided sheet in the solid colour with its back 40% darker', function () {
			var g = build([square()]);
			var m = meshes(g, false);
			m.length.should.equal(2);
			var front = m.find(function (x) { return x.material.side == THREE.FrontSide; }), back = m.find(function (x) { return x.material.side == THREE.BackSide; });
			should.exist(front); should.exist(back);
			[front, back].forEach(function (x) { x.material.transparent.should.equal(false); x.material.opacity.should.equal(1); });
			hex(front.material.color).should.equal('#8fa7bf');
			['r', 'g', 'b'].forEach(function (c) { back.material.color[c].should.be.approximately(front.material.color[c] * 0.6, 1e-9); });
			front.geometry.attributes.normal.count.should.equal(4);
			front.geometry.index.count.should.equal(6);
		});

		it('draws its boundary as one 1.5 px line per loop in the ink colour at 60%', function () {
			var g = build([square([new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0]), new Float32Array([2, 2, 0, 4, 2, 0, 4, 4, 0, 2, 2, 0])])]);
			var l = lines(g);
			l.length.should.equal(2);
			l.forEach(function (x) { x.material.linewidth.should.equal(1.5); hex(x.material.color).should.equal('#1b2430'); x.material.opacity.should.be.approximately(0.6, 1e-9); x.material.transparent.should.equal(true); x.material.dashed.should.equal(false); });
			lines(build([square([])])).length.should.equal(0);
		});

		it('draws nothing for a surface with no positions, no triangles, or a triangle that names a vertex it does not have', function () {
			var bad = value('surface', {}, { preview : { pos : new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0]), idx : new Uint32Array([0, 1, 3]) } });
			var none = value('surface', {}, {});
			build([bad, none]).children.length.should.equal(0);
		});
	});

	describe('a mesh', function () {
		// a tetrahedron: 4 vertices, 4 triangles, 6 edges
		var tetra = function () {
			return value('mesh', { triangles : 4 }, { node : 'm', name : 'm', preview : { pos : new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]),
				idx : new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]) } });
		};

		it('is flat-shaded triangles in the solid colour, as many as the index holds, each with its own normal', function () {
			var g = build([tetra()]);
			var m = meshes(g, false);
			m.length.should.equal(1);
			m[0].geometry.index == null ? m[0].geometry.attributes.position.count.should.equal(12) : should.fail('indexed');
			(m[0].geometry.attributes.position.count / 3).should.equal(4);
			m[0].material.flatShading.should.equal(true);
			hex(m[0].material.color).should.equal('#8fa7bf');
			m[0].material.transparent.should.equal(false);
			var n = m[0].geometry.attributes.normal;
			for (var t = 0; t < 4; t++) for (var k = 1; k < 3; k++) near([n.getX(3 * t + k), n.getY(3 * t + k), n.getZ(3 * t + k)], [n.getX(3 * t), n.getY(3 * t), n.getZ(3 * t)]);
		});

		it('draws its triangle edges as 1 px lines in the ink colour at 25%, each edge once', function () {
			var g = build([tetra()]);
			var e = segments(g);
			e.length.should.equal(1);
			e[0].material.linewidth.should.equal(1);
			hex(e[0].material.color).should.equal('#1b2430');
			e[0].material.opacity.should.be.approximately(0.25, 1e-9);
			e[0].material.dashed.should.equal(false);
			e[0].geometry.attributes.instanceStart.count.should.equal(6);
			lines(g).length.should.equal(0);
		});

		it('draws the same copy at 30% where a solid hides it', function () {
			var g = build([tetra()]);
			meshes(g, true).length.should.equal(1);
			segments(g, true).length.should.equal(1);
			meshes(g, true)[0].material.depthFunc.should.equal(THREE.GreaterDepth);
			segments(g, true)[0].material.opacity.should.be.approximately(0.25 * 0.3, 1e-9);
		});
	});

	describe('picking', function () {
		var cam = function () {
			var c = new THREE.PerspectiveCamera(35, 4 / 3, 1, 5000); P.setTanHalfFov(c, P.TAN_HALF_FOV);
			c.position.set(0, -30, 0); c.up.set(0, 0, 1); c.lookAt(0, 0, 0); c.updateMatrixWorld(); c.updateProjectionMatrix();
			return c;
		};
		var ray = function (c, at) { var r = new THREE.Raycaster(); r.setFromCamera(at.clone().project(c), c); return r; };
		var ndc = function (c, x, y) { var r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(x, y), c); return r; };

		it('gives the value of the curve under the pointer, and null in empty space so the solid\'s own picking runs', function () {
			var c = curve([-10, 0, 0, 10, 0, 0], 'rail');
			var g = build([c]), camera = cam();
			P.pickPreview(g, ndc(camera, 0, 0)).should.equal(c);
			should.not.exist(P.pickPreview(g, ndc(camera, 0, 0.5)));
			should.not.exist(P.pickPreview(g, ndc(camera, 0.9, -0.9)));
		});

		it('picks a line a little beside its 2 px, and not far from it', function () {
			var c = curve([-10, 0, 0, 10, 0, 0], 'rail');
			var g = build([c]), camera = cam();
			// 3 px above the line's centre in a 300 px high view: ndc 3 / 150 = 0.02; 40 px above it: 0.27
			P.pickPreview(g, ndc(camera, 0, 0.02)).should.equal(c);
			should.not.exist(P.pickPreview(g, ndc(camera, 0, 0.27)));
		});

		it('does not pick what a solid hides: only what is nearer than the solid\'s own hit', function () {
			var c = curve([-10, 0, 0, 10, 0, 0], 'rail');
			var g = build([c]), camera = cam();
			should.not.exist(P.pickPreview(g, ndc(camera, 0, 0), 20));
			P.pickPreview(g, ndc(camera, 0, 0), 31).should.equal(c);
		});

		it('picks a vector by its shaft, a point by its sprite among 10,000, a sheet by its face and a plane by its glyph', function () {
			var v = value('vector', [8, 0, 6], { node : 'v', name : 'v' });
			var g = build([v]), camera = cam();
			P.pickPreview(g, ray(camera, new THREE.Vector3(4, 0, 3))).should.equal(v);
			var many = [];
			for (var i = 0; i < 10000; i++) many.push(point(i % 100, Math.floor(i / 100), 0, 'p' + i));
			var cloud = build(many), far = new THREE.PerspectiveCamera(35, 4 / 3, 1, 5000); P.setTanHalfFov(far, P.TAN_HALF_FOV);
			far.position.set(50, 50, 150); far.up.set(0, 1, 0); far.lookAt(50, 50, 0); far.updateMatrixWorld(); far.updateProjectionMatrix();
			P.pickPreview(cloud, ray(far, new THREE.Vector3(37, 61, 0))).should.equal(many[61 * 100 + 37]);
			P.pickPreview(cloud, ray(far, new THREE.Vector3(80.5, 20, 0))).should.be.ok();
			var sheet = value('surface', {}, { node : 's', name : 's', preview : { pos : new Float32Array([-5, 0, -5, 5, 0, -5, 5, 0, 5, -5, 0, 5]), idx : new Uint32Array([0, 1, 2, 0, 2, 3]), loops : [] } });
			var s = build([sheet]);
			P.pickPreview(s, ray(camera, new THREE.Vector3(1, 0, 1))).should.equal(sheet);
			var pl = value('plane', { origin : [0, 0, 0], x : [1, 0, 0], y : [0, 0, 1], z : [0, -1, 0] }, { node : 'pl', name : 'pl' });
			var glyph = build([pl]);
			P.scaleMarks(glyph, camera, 300);
			P.pickPreview(glyph, ndc(camera, 0.05, 0.05)).should.equal(pl);
			// the 56 px glyph is 28 px each side of its centre: 60 px (ndc 0.4 of a 150 px half height) up is outside it
			should.not.exist(P.pickPreview(glyph, ndc(camera, 0, 0.6)));
		});
	});

	describe('lighting what the pointer is on', function () {
		it('lights one curve in the lit colour at 4 px and puts it back, leaving the others alone', function () {
			var a = curve([0, 0, 0, 10, 0, 0], 'a'), b = curve([0, 5, 0, 10, 5, 0], 'b');
			var g = build([a, b]);
			var la = lines(g).find(function (l) { return ends(l).end[1] == 0; }), lb = lines(g).find(function (l) { return ends(l).end[1] == 5; });
			P.light(g, a).should.equal(true);
			la.material.linewidth.should.equal(4);
			['r', 'g', 'b'].forEach(function (c) { la.material.color[c].should.be.approximately(P.LIT[c], 1e-9); });
			lb.material.linewidth.should.equal(2);
			hex(lb.material.color).should.equal('#0a9275');
			P.light(g, a).should.equal(false);
			P.light(g, b).should.equal(true);
			la.material.linewidth.should.equal(2);
			hex(la.material.color).should.equal('#0a9275');
			lb.material.linewidth.should.equal(4);
			P.light(g, null).should.equal(true);
			lb.material.linewidth.should.equal(2);
		});

		it('lights one point of many: its own vertex only', function () {
			var ps = [point(0, 0, 0, 'a'), point(1, 0, 0, 'b'), point(2, 0, 0, 'c')];
			var g = build(ps);
			var lit = pointsOf(g)[0].geometry.attributes.aLit;
			P.light(g, ps[1]).should.equal(true);
			Array.from(lit.array).should.eql([0, 1, 0]);
			P.light(g, ps[2]);
			Array.from(lit.array).should.eql([0, 0, 1]);
			P.light(g, null);
			Array.from(lit.array).should.eql([0, 0, 0]);
			// the lit sprite is drawn at 12 px
			pointsOf(g)[0].material.uniforms.uLitSize.value.should.equal(12 + 2 * 1.5);
		});

		it('lights a sheet by tinting its colour, and puts it back', function () {
			var sheet = value('surface', {}, { node : 's', name : 's', preview : { pos : new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), idx : new Uint32Array([0, 1, 2]), loops : [] } });
			var g = build([sheet]);
			var m = meshes(g, false)[0];
			var before = hex(m.material.color);
			P.light(g, sheet).should.equal(true);
			hex(m.material.color).should.not.equal(before);
			P.light(g, null);
			hex(m.material.color).should.equal(before);
		});
	});

	describe('the 3D view\'s name', function () {
		it('counts the previews drawn, and keeps the released name when none is', function () {
			P.viewLabel(3).should.equal('3D view of the shown solid and 3 previews');
			P.viewLabel(0).should.equal('3D view of the shown solid');
			P.viewLabel(1).should.equal('3D view of the shown solid and 1 preview');
			build([curve([0, 0, 0, 1, 0, 0]), point(0, 0, 0), value('vector', [1, 0, 0]), value('domain', [0, 1])]).userData.count.should.equal(3);
		});
	});
});
