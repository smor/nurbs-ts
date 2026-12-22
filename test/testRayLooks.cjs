// gate:fast draws: packages/draw-three/ src/model/RayPlans.ts src/model/Graph.ts test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');

// Looks by rays (#650, slice 5; XV-17): each face the rays draw wears the looks the exact part gives it, lit as the mesh
// view lights it. The ray view's program is three's own physical material with the ray's hit in place of a rasterised
// fragment (packages/draw-three/src/RayView.ts), so its colours are the mesh view's by construction; these specs hold it
// on real pictures: the mesh view (`createDrawing`, the editor's solid with its exact normals) and the ray view of the
// same part, from the same camera, in headless Chrome on SwiftShader (the gate's device).

var ROOT = path.join(__dirname, '..');
var W = 480, H = 360;
/**
 * The largest gap between the two views' mean colours over a face (levels of 255, per channel), off its edges. Both run
 * three's lighting on the exact normal; the mesh view's is taken at the triangle's interpolated (u, v), a little off the
 * pixel's own point (docs/architecture.md, "Exact shading"), and both pictures round to 8 bits: a face's mean stays
 * within a level or two. Measured (#650, slice 5, SwiftShader): the worst face's mean gap over every spec here is 0.07.
 */
var LOOK_MEAN = 3;
/**
 * The share of a face's pixels whose three channels are each within LOOK_PIXEL levels of the mesh view's. The grain's
 * noise and the motifs' edges are read at the point each view takes for the pixel: the ray's exact hit, or the view
 * mesh's point, up to its chordal tolerance off the surface and so off the noise's lattice: a few pixels of a speckle or
 * of a motif's edge differ by more. Measured: the worst face has 98.52 % of its pixels within 8 levels (the ten SVG
 * motifs' upper wall, their edges), the dressed pot's glazed wall 99.6 %, a plain face 100 %.
 */
var LOOK_PIXEL = 8, LOOK_PIXEL_SHARE = 0.98;
/**
 * The view mesh's chordal tolerance, in mm: fine (the editor's is 0.1), so that the point the mesh view paints a pixel at
 * lies within 0.005 mm (`chordal`) of the exact surface the ray meets, and the grain's speckle (cells of a third of a mm) is read at
 * nearly the same place by both.
 */
var CHORDAL = { chordal : 0.005 };
/** How far from an edge of the ray picture (a change of leaf, face or cover) a pixel must be to be compared, in pixels. */
var OFF_EDGE = 2;
/** The fewest pixels a face must show off its edges to be compared. */
var MIN_FACE_PIXELS = 200;
/** By how many levels a pixel's red must pass its blue to be the frieze's gilt (#c2a35a), not the glaze's teal (red under blue). */
var GILT = 20;
/** The fewest gilt pixels a frieze must paint, and by which two motifs' gilt must differ, at this framing (a band 40 % of the pot's height). */
var MIN_GILT = 500;
/** The uniform vectors a plan may take here (any GPU's 1,024, less the ray view's own: RAY_OWN_VECTORS of @nurbs-ts/draw-three). */
var RAY_OWN_VECTORS = 64, MAX_VECTORS = 1024 - RAY_OWN_VECTORS;

// A dressed part the rays draw (cylinders and a box, a union and a difference): a glazed body with a dark band and a
// frieze of each organic motif, a copper handle, raw grainy stoneware inside the cavity.
var dressed = function (motif, height) {
	return { version : 2, nodes : {
		body : { type : 'primitive/cylinder', in : { radius : 30, height : height || 60 } },
		glaze : { type : 'look/material', in : { of : '@body', color : '#1d4e5f', roughness : 0.1, metalness : 0.3, clearcoat : 1, grain : 0.06 } },
		band : { type : 'look/band', in : { of : '@glaze', color : '#22302a', from : 0.1, to : 0.2 } },
		frieze : { type : 'look/motif', in : { of : '@band', motif : motif, color : '#c2a35a', from : 0.4, to : 0.8, count : 6 } },
		handle : { type : 'primitive/box', in : { width : 16, depth : 8, height : 30 } },
		placed : { type : 'transform/move', in : { of : '@handle', x : 34, z : 30 } },
		copper : { type : 'look/material', in : { of : '@placed', color : '#b87333', roughness : 0.3, metalness : 1, clearcoat : 0, grain : 0 } },
		joined : { type : 'boolean/union', in : { a : '@frieze', b : '@copper' } },
		cavity : { type : 'primitive/cylinder', in : { radius : 24, height : 60 } },
		raised : { type : 'transform/move', in : { of : '@cavity', z : 8 } },
		stoneware : { type : 'look/material', in : { of : '@raised', color : '#9c7b62', roughness : 0.92, metalness : 0, clearcoat : 0, grain : 0.9 } },
		pot : { type : 'boolean/difference', in : { from : '@joined', minus : '@stoneware' } } },
		outputs : { pot : '@pot' } };
};
var plainDoc = function () {
	var d = dressed('vine');
	['glaze', 'band', 'frieze', 'copper', 'stoneware'].forEach(function (k) { delete d.nodes[k]; });
	d.nodes.joined.in = { a : '@body', b : '@placed' };
	d.nodes.pot.in = { from : '@joined', minus : '@raised' };
	return d;
};

// Ten SVG motifs (#650, slice 5; XV-18): two stacked cylinders, five bands of SVG motifs on each one's wall, each band in
// its own hue (ten hues 36 degrees apart) on a dark matte body; half given as a path's data, half as whole documents.
var SVGS = [ 'M 0 100 L 50 0 L 100 100 Z', 'M 0 0 H 100 V 50 H 0 Z', 'M 50 0 L 100 50 L 50 100 L 0 50 Z', 'M 0 0 L 100 0 L 0 100 Z', 'M 20 0 H 80 V 100 H 20 Z',
	'<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#fff"/></svg>', '<svg viewBox="0 0 10 10"><rect x="0" y="5" width="10" height="5" fill="#fff"/></svg>',
	'<svg viewBox="0 0 10 10"><path d="M0 0 L10 10 L10 0 Z" fill="#fff"/></svg>', '<svg viewBox="0 0 10 10"><rect x="0" y="0" width="5" height="10" fill="#fff"/></svg>',
	'<svg viewBox="0 0 10 10"><polygon points="5,0 10,10 0,10" fill="#fff"/></svg>' ];
var hueOf = function (i) { var h = i * 36, c = function (n) { var k = (n + h / 60) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))); }; return '#' + [5, 3, 1].map(function (n) { return ('0' + c(n).toString(16)).slice(-2); }).join(''); };
var svgPot = function () {
	var nodes = {
		low : { type : 'primitive/cylinder', in : { radius : 30, height : 40 } },
		high : { type : 'primitive/cylinder', in : { radius : 30, height : 40 } },
		up : { type : 'transform/move', in : { of : '@high', z : 40 } } };
	[ [ 'low', 0 ], [ 'up', 5 ] ].forEach(function (p) {
		var last = p[0] + 'Clay';
		nodes[last] = { type : 'look/material', in : { of : '@' + p[0], color : '#202020', roughness : 1, metalness : 0, clearcoat : 0, grain : 0 } };
		for (var k = 0; k < 5; k++) {
			var i = p[1] + k, name = 'svg' + i, from = (i + 0.15) / 10;
			nodes[name] = { type : 'look/motif', in : { of : '@' + last, motif : 'svg', svg : SVGS[i], color : hueOf(i), from : from, to : from + 0.07, count : 4 } };
			last = name;
		}
	});
	nodes.pot = { type : 'boolean/union', in : { a : '@svg4', b : '@svg9' } };
	return { version : 2, nodes : nodes, outputs : { pot : '@pot' } };
};
/** How many times the SVG motif is edited in the atlas spec (more than any history-dependent cap would let through unseen). */
var SVG_EDITS = 20;
/** The fewest pixels each SVG's band must paint in its hue, and the least saturation of a pixel counted as painted. */
var MIN_SVG_PIXELS = 150, SVG_SATURATION = 0.45;
/**
 * How much the pixels of an SVG's hue may differ between the views, as a share of the mesh view's: the motif's edge is
 * read where each view puts the pixel's point (the ray's exact hit; the view mesh's interpolated point, within its chordal
 * tolerance of the surface), and the edge's pixels, half in the motif, fall either side of the saturation that counts them.
 * Measured: the rays count 1 to 3 % more (#650, slice 5, the ten bands on SwiftShader).
 */
var SVG_COVER = 0.05;
// how many pixels of each SVG's hue a picture has: the saturated pixels, by the nearest of the ten hues
var hueBins = function (im) {
	var bins = SVGS.map(function () { return 0; });
	for (var i = 0; i < im.width * im.height; i++) {
		if (im.data[4 * i + 3] == 0) continue;
		var r = im.data[4 * i] / 255, g = im.data[4 * i + 1] / 255, b = im.data[4 * i + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
		if (mx < 0.15 || (mx - mn) / mx < SVG_SATURATION) continue;
		var d = mx - mn, h = mx == r ? ((g - b) / d + 6) % 6 : mx == g ? (b - r) / d + 2 : (r - g) / d + 4;
		bins[Math.round(h * 60 / 36) % 10]++;
	}
	return bins;
};

/** The camera's vertical field of view, in degrees: the editor's (editor/fit.ts), which the page gives both views. */
var FOV_DEGREES = 35;
/** Sample pixels for the analysis shadings: every ANALYSIS_STRIDE-th pixel in x and y, and the fewest a part must give. */
var ANALYSIS_STRIDE = 7, MIN_SAMPLES = 100;
/** How far the rays' hit, read from their depth picture (24 bits over the camera's range), may lie from the built face, in mm. */
var ON_SURFACE = 0.01;
/**
 * The share of samples whose closest point on the built faces may not be found (the kernel's Newton search,
 * Analyze.rationalSurfaceClosestParam, stops short at a cap's centre, where the disc's parametrisation is degenerate, and
 * at a closed surface's seam; seen on 7 of the cylinder's 700 samples): those are left out, the rest must lie within
 * ON_SURFACE of a face.
 */
var UNFOUND = 0.02;
/**
 * The zebra (ExactSurface.ts's): STRIPES round the view, as the mesh view's default; a sample is judged when it lies past
 * the smoothing of a stripe's edge over its pixel, by STRIPE_MARGIN more (the depth's rounding in the hit); light where its green passes ZEBRA_SPLIT levels (light stripes are 0.97 x a shade of 0.35 and more, plus 0.03:
 * 94 levels at least; dark ones 0.09: 23).
 */
var STRIPES = 12, STRIPE_MARGIN = 0.1, ZEBRA_SPLIT = 60;
/**
 * The mean curvature by the rays' probes against the exact surface's (CURVATURE_TOL of the plan): within CURVATURE_SHARE of
 * the exact value plus CURVATURE_ABS /mm. The probes' central differences at 0.02 mm err by O(h² κ³), under 1e-4 of the
 * value for the radii here; the rest is float32 in the shader (the probes' hits within 1e-5 mm, over 0.04 mm).
 * POLE_DISTANCE: samples nearer the z axis (a revolved surface's poles, where the parametrisation is degenerate) are left out.
 */
var CURVATURE_SHARE = 0.02, CURVATURE_ABS = 2e-4, POLE_DISTANCE = 2;
var primitive = function (shape) { return { version : 1, features : { p : { type : 'primitive', shape : shape } }, output : 'p' }; };
// a ring: a short cylinder with a bore of 15 mm through it, whose far wall the camera sees through the hole (concave)
var boreDoc = function () { return { version : 2, nodes : { c : { type : 'primitive/cylinder', in : { radius : 40, height : 20 } }, h : { type : 'primitive/cylinder', in : { radius : 15, height : 20 } },
	r : { type : 'boolean/difference', in : { from : '@c', minus : '@h' } } }, outputs : { r : '@r' } }; };
var cylinderDoc = function () { return { version : 2, nodes : { c : { type : 'primitive/cylinder', in : { radius : 25, height : 50 } } }, outputs : { c : '@c' } }; };

var arr = function (a) { return Array.from(a); };
// the output a document draws: a version 1 document's own, a version 2 document's first
var outputOf = function (doc) { return doc.output || Object.keys(doc.outputs)[0]; };
// a part's scene with its exact data and looks, as the engine writes it, read back (as testDrawExact.cjs builds it)
var build = function (doc) {
	var g = new lib.Graph(), out = outputOf(doc);
	var r = g.evaluate(doc, { output : out }), shell = g.shellOf(r), view = lib.Meshes.view(g, r, { uv : true }, CHORDAL);
	// (a closed surface of one face with no loop, the catalogue's egg, has no exact data in a scene yet: Scenes.part
	// refuses it, and the mesh view draws it from its mesh)
	var scene = function (opts) { return lib.Scenes.parts(lib.Scenes.fromGlb(lib.Scenes.toGlb(lib.Parts.of(out, r, view, lib.Parts.lines(r), opts).scene)))[0]; };
	var part;
	try { part = scene({ shell : shell }); } catch (e) { if (!/has no loop/.test(e.message)) throw e; part = scene(null); }
	var raw = { names : part.names, position : arr(part.vertices.position), normal : arr(part.vertices.normal), face : arr(part.vertices.face), index : arr(part.index),
		exact : part.brep == null ? undefined : { cornerUV : arr(part.cornerUV), brepFace : arr(part.brepFace), faces : part.brep.faces.map(function (f) { var s = f.surface;
			return { surface : { degreeU : s.degreeU, degreeV : s.degreeV, countU : s.countU, countV : s.countV, knotsU : arr(s.knotsU), knotsV : arr(s.knotsV), points : arr(s.points), weights : arr(s.weights) } }; }) } };
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	for (var i = 0; i < raw.position.length; i++) { lo[i % 3] = Math.min(lo[i % 3], raw.position[i]); hi[i % 3] = Math.max(hi[i % 3], raw.position[i]); }
	var plan = lib.RayPlans.plan(new lib.Graph().previewTree(doc, { output : out }), { maxVectors : MAX_VECTORS });
	should.not.exist(plan.unsupported, 'the rays draw the part');
	return { raw : raw, looks : part.looks || [], box : { min : lo, max : hi }, plan : plan,
		rawPlan : { key : plan.key, glsl : plan.glsl, rows : arr(plan.rows), values : arr(plan.values), faces : plan.faces, bounds : plan.bounds } };
};
// a camera that looks down into the pot from the front right, framing its box
var cameraFor = function (box) {
	var c = [0, 1, 2].map(function (k) { return (box.min[k] + box.max[k]) / 2; }), R = Math.hypot(box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]) / 2;
	var d = lib.Vec.normalized([0.55, -0.75, 0.75]), dist = 3.2 * R;
	return { position : [0, 1, 2].map(function (k) { return c[k] + dist * d[k]; }), target : c, near : dist - 1.2 * R, far : dist + 1.2 * R };
};
var decode = function (p) { return { width : p.width, height : p.height, data : new Uint8Array(Buffer.from(p.data, 'base64')) }; };

// The two lit pictures compared face by face, the faces read from the ray view's leaf picture (its leaf and face, named by
// the plan), each pixel at least OFF_EDGE from a change of leaf, face or cover in either picture.
var compareFaces = function (pics, plan) {
	var mesh = decode(pics.mesh), rays = decode(pics.rays), leaf = decode(pics.leaf);
	var key = function (x, y) {
		var k = 4 * (y * W + x);
		if (leaf.data[k + 3] == 0 || mesh.data[k + 3] == 0) return -1;
		return leaf.data[k] * 256 + leaf.data[k + 1];
	};
	var faces = {};
	for (var y = OFF_EDGE; y < H - OFF_EDGE; y++) for (var x = OFF_EDGE; x < W - OFF_EDGE; x++) {
		var k0 = key(x, y);
		if (k0 < 0) continue;
		var flat = true;
		for (var dy = -OFF_EDGE; dy <= OFF_EDGE && flat; dy++) for (var dx = -OFF_EDGE; dx <= OFF_EDGE; dx++) if (key(x + dx, y + dy) != k0) { flat = false; break; }
		if (!flat) continue;
		var l = (k0 >> 8) - 1, f = (k0 & 255) - 1, name = plan.faces[l][f];
		var s = faces[name] || (faces[name] = { n : 0, mesh : [0, 0, 0], rays : [0, 0, 0], close : 0, worst : 0 });
		var p = 4 * (y * W + x), gap = 0;
		for (var c = 0; c < 3; c++) { s.mesh[c] += mesh.data[p + c]; s.rays[c] += rays.data[p + c]; gap = Math.max(gap, Math.abs(mesh.data[p + c] - rays.data[p + c])); }
		s.n++;
		if (gap <= LOOK_PIXEL) s.close++;
		s.worst = Math.max(s.worst, gap);
	}
	return Object.keys(faces).sort().map(function (name) {
		var s = faces[name];
		var m = s.mesh.map(function (v) { return v / s.n; }), r = s.rays.map(function (v) { return v / s.n; });
		return { name : name, n : s.n, mesh : m, rays : r, meanGap : Math.max.apply(null, [0, 1, 2].map(function (c) { return Math.abs(m[c] - r[c]); })), share : s.close / s.n, worst : s.worst };
	});
};

describe('looks by rays: the style of each face the rays draw (#650, slice 5)', function () {
	var Looks;
	before(function () {
		var out = require('esbuild').buildSync({ entryPoints : [ path.join(ROOT, 'packages', 'draw-three', 'src', 'Looks.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		Looks = m.exports;
	});

	it('on the dressed art nouveau vase, every face of the plan wears what the built part\'s looks give the face of that name: bronze handles, the glaze and its paint on the body, raw stoneware in the cavity @slow', function () {
		var doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'test', 'fixtures', 'art-nouveau-vase-dressed.graph.json'), 'utf8'));
		var r = new lib.Graph().evaluate(doc);
		var looks = r.looks.map(function (l) { return { id : l.id, kind : l.kind, values : l.values, faces : l.faces.map(function (i) { return r.faceNames[i]; }) }; });
		var plan = lib.RayPlans.plan(new lib.Graph().previewTree(doc), { maxVectors : MAX_VECTORS });
		should.not.exist(plan.unsupported);
		var st = Looks.lookStyles(plan.faces, looks);
		var wears = function (name) {
			var l = plan.faces.findIndex(function (fs) { return fs.indexOf(name) >= 0; });
			l.should.be.aboveOrEqual(0, name + ' is a face of the plan');
			var i = st.of[l][plan.faces[l].indexOf(name)];
			return i < 0 ? null : st.styles[i];
		};
		// each face the built part names: its last material and its paint in order, read from the looks directly
		var expected = function (name) {
			var mat = null, paint = [];
			looks.forEach(function (l) { if (l.faces.indexOf(name) >= 0) { if (l.kind == 'material') mat = l.id; else paint.push(l.id); } });
			return { material : mat, paint : paint };
		};
		var named = 0;
		plan.faces.forEach(function (fs) { fs.forEach(function (name) {
			if (r.faceNames.indexOf(name) < 0) return;
			named++;
			var s = wears(name), e = expected(name);
			var material = s == null || s.material == null ? null : looks.find(function (l) { return l.kind == 'material' && l.values === s.material; }).id;
			({ material : material, paint : s == null ? [] : s.paint.map(function (p) { return p.id; }) }).should.eql(e, name);
		}); });
		named.should.equal(r.faceNames.length, 'every face of the built part is a face of the plan');
		wears('handle.tube').material.color.should.equal('#8c6a3c');
		wears('handle2/handle.tube').material.color.should.equal('#8c6a3c');
		wears('body.wall').material.color.should.equal('#1d4e5f');
		wears('body.wall').paint.map(function (p) { return p.id; }).should.eql(['root', 'vine', 'dragonflies', 'scrolls', 'lip']);
		wears('cavity/cavityShape.wall').material.color.should.equal('#9c7b62');
		wears('cavity/cavityShape.wall').paint.should.eql([]);
	});

	// every motif number the looks' texture holds is compiled into the ray program (#650, slice 5's re-review: an SVG frieze
	// whose atlas has no canvas is a band, 0, which the program's features left out, so the rays drew nothing there)
	it('every look a part wears is among what its ray program is compiled for, also when the SVG atlas has no canvas', function () {
		var out = require('esbuild').buildSync({ entryPoints : [ path.join(ROOT, 'packages', 'draw-three', 'src', 'RayLooks.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		var R = m.exports, LAYERS = 8, NONE = 99;
		var MOTIFS = [ 'band', 'meander', 'wave', 'zigzag', 'dots', 'rays', 'checker', 'vine', 'flower', 'feather', 'spiral', 'svg', 'unknown' ];
		// atlases: one whose canvas was refused (every SVG a plain band, 0), one that draws each SVG in a cell, one that has
		// not drawn it yet (no cell: covers nothing)
		var atlases = { failed : { motif : function () { return 0; }, find : function () { return 0; } },
			drawn : { motif : function () { return 103; }, find : function () { return 103; } },
			pending : { motif : function () { return NONE; }, find : function () { return NONE; } } };
		var plain = { color : '#8fa7bf', roughness : 0.45, metalness : 0.15 }, checked = 0;
		Object.keys(atlases).forEach(function (which) {
			// each motif alone on a face, then all of them over one face (the last 8 drawn), with a glaze and a grain
			var cases = MOTIFS.map(function (motif) { return [ motif ]; }).concat([ MOTIFS ]);
			cases.forEach(function (motifs) {
				var looks = [ { id : 'ware', kind : 'material', values : { color : '#deb58d', roughness : 0.8, metalness : 0, clearcoat : 0.4, grain : 0.15 }, faces : [ 'body.wall' ] } ];
				motifs.forEach(function (motif, k) {
					looks.push(motif == 'band' ? { id : 'b' + k, kind : 'band', values : { color : '#7a3520', from : 0.1, to : 0.2 }, faces : [ 'body.wall' ] }
						: { id : 'm' + k, kind : 'motif', values : { motif : motif, svg : 'M 10 90 L 50 10 L 90 90 Z', color : '#7a3520', from : 0.3, to : 0.5, count : 6 }, faces : [ 'body.wall' ] });
				});
				var t = R.lookData([ [ 'body.wall', 'body.+z' ] ], looks, plain, atlases[which]), f = t.features, glsl = R.lookGlsl(f);
				f.looked.should.be.true();
				f.coat.should.be.true(which + ': a glaze compiles the clear coat');
				f.grain.should.be.true(which + ': a grain compiles the grain');
				f.layers.should.equal(Math.min(motifs.length, LAYERS));
				// the motif numbers the texture holds: the style's layers, in rows 5 + 2 k, alpha; then the row of each leaf's
				// own paint box (a shelf's piece, #650 slice 6)
				var rows = 5 + 2 * LAYERS + 1, width = t.width, style = 0, layers = t.data[4 * (4 * width + style)];
				layers.should.equal(f.layers);
				for (var k = 0; k < layers; k++) {
					var kind = Math.round(t.data[4 * ((5 + 2 * k) * width + style) + 3]);
					if (kind > NONE) glsl.should.match(/return lookSvg\( kind, u, v \)/, which + ': SVG motif ' + kind + ' is compiled');
					else if (kind < NONE) glsl.should.containEql('if (kind == ' + kind + ')', which + ': motif ' + kind + ' (' + motifs.slice(-LAYERS)[k] + ') is compiled');
					f.kinds.should.containEql(kind > NONE ? NONE + 1 : kind);
					checked++;
				}
				rows.should.equal(R.LOOK_ROWS);
			});
		});
		// a shelf's leaf boxes (#650 slice 6): each leaf's centre x, y, bottom and top in the last row, none where a leaf has
		// no box (top not above bottom: the part's box places its paint)
		var boxed = R.lookData([ [ 'a.wall' ], [ 'b.wall' ] ], [], plain, atlases.drawn, [ { min : [10, 20, 0], max : [30, 60, 50] }, null ]);
		var row = R.LOOK_ROWS - 1;
		Array.from(boxed.data.slice(4 * (row * boxed.width), 4 * (row * boxed.width) + 4)).should.eql([20, 40, 0, 50]);
		var none = Array.from(boxed.data.slice(4 * (row * boxed.width + 1), 4 * (row * boxed.width + 1) + 4));
		(none[3] > none[2]).should.be.false('a leaf with no box has none in the texture');
		console.log('      ' + checked + ' layers on three atlases: every motif number in the texture is compiled');
		checked.should.be.above(50);
	});

	it('the SVG atlas has no cap: n cells always fit within the device\'s largest texture, at full size while they can, smaller only past it', function () {
		var out = require('esbuild').buildSync({ entryPoints : [ path.join(ROOT, 'packages', 'draw-three', 'src', 'SvgMotifs.ts') ], bundle : true, format : 'cjs', platform : 'node', write : false, logLevel : 'error' });
		var m = { exports : {} };
		new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require);
		var layout = m.exports.svgLayout, checked = 0;
		[ 256, 1024, 4096, 16384 ].forEach(function (max) {
			for (var n = 1; n <= 3000; n += (n < 40 ? 1 : 37)) {
				var l = layout(n, max);
				(l.columns * l.rows).should.be.aboveOrEqual(n, n + ' cells at ' + max + ': every cell has a place');
				(l.columns * l.cell).should.be.belowOrEqual(max);
				(l.rows * l.cell).should.be.belowOrEqual(max, n + ' cells at ' + max + ': the atlas fits the texture');
				// full size (256 px) whenever n cells of 256 fit; otherwise the largest halving that fits
				(l.columns * l.rows * l.cell * l.cell).should.be.belowOrEqual(m.exports.SVG_AREA, n + ' cells at ' + max + ': within the canvas\'s area');
				// full size (256 px) whenever n cells of 256 fit the texture and the area; otherwise the largest halving that fits
				var fits = function (cell) { var columns = Math.min(n, Math.floor(max / cell)); return columns >= 1 && Math.ceil(n / columns) * cell <= max && columns * Math.ceil(n / columns) * cell * cell <= m.exports.SVG_AREA; };
				if (fits(256)) l.cell.should.equal(256, n + ' cells at ' + max);
				else fits(2 * l.cell).should.be.false(n + ' cells at ' + max + ': cells twice as large would not fit');
				checked++;
			}
		});
		// the spike's ninth SVG: a cell of its own, at full size, on any device
		layout(9, 4096).should.eql({ cell : 256, columns : 9, rows : 1 });
		layout(17, 4096).should.eql({ cell : 256, columns : 16, rows : 2 });
		// the canvas's area bounds it too (SVG_AREA: Safari for iOS gives no 2D canvas past 4096 x 4096 pixels)
		[ 1, 100, 256, 257, 2000 ].forEach(function (n) { var l = layout(n, 16384); (l.columns * l.rows * l.cell * l.cell).should.be.belowOrEqual(m.exports.SVG_AREA, n + ' cells on a 16384 px device'); });
		layout(257, 16384).cell.should.equal(128, 'past 256 full cells, halved for the area though the texture could be wider');
		checked.should.be.above(300);
	});

	it('a look on a face the exact part splits into pieces ("base.+z#2") covers the ray\'s whole face, and faces that wear the same share one style', function () {
		var st = Looks.lookStyles([[ 'a.top', 'a.side' ], [ 'b.top' ]], [ { id : 'm', kind : 'material', values : { color : '#ff0000' }, faces : [ 'a.top#1', 'a.top#2', 'b.top' ] } ]);
		st.of.should.eql([[ 0, -1 ], [ 0 ]]);
		st.styles.length.should.equal(1);
	});
});

describe('looks by rays: each face lit in its looks as the mesh view lights it (#650, slice 5)', function () {
	// (per test: the longest, the egg's curvature, takes about 200 s on four cores with SwiftShader; within the gate watchdog's quiet limit)
	this.timeout(budget(300000));
	var dir, browser, page;

	before(async function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-ray-looks-'));
		var address = pages.bundle('looks.ts', dir, 'looks', { width : W, height : H, background : '#fff' });
		browser = await chrome.chrome();
		page = await chrome.page(browser, address);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : 2 * H, deviceScaleFactor : 1, mobile : false });
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	var drawBoth = async function (doc) {
		var b = build(doc);
		var r = await page.value('window.looks.part(' + JSON.stringify(b.raw) + ',' + JSON.stringify(b.rawPlan) + ',' + JSON.stringify(b.looks) + ',' + JSON.stringify(b.box) + ')');
		should(r.failure).equal(null);
		r.drawn.should.be.true();
		return { b : b, pics : await page.value('window.looks.pictures(' + JSON.stringify(cameraFor(b.box)) + ')') };
	};
	var judge = function (label, faces) {
		faces.forEach(function (f) {
			console.log('      ' + label + ', ' + f.name + ': ' + f.n + ' px, mean mesh ' + f.mesh.map(function (v) { return v.toFixed(1); }).join('/') + ', rays ' + f.rays.map(function (v) { return v.toFixed(1); }).join('/') +
				', mean gap ' + f.meanGap.toFixed(2) + ', within ' + LOOK_PIXEL + ' levels ' + (100 * f.share).toFixed(2) + ' %, worst ' + f.worst);
		});
		faces.filter(function (f) { return f.n >= MIN_FACE_PIXELS; }).forEach(function (f) {
			f.meanGap.should.be.belowOrEqual(LOOK_MEAN, label + ', ' + f.name + ': the mean colours differ');
			f.share.should.be.aboveOrEqual(LOOK_PIXEL_SHARE, label + ', ' + f.name + ': too many pixels differ');
		});
	};

	it('on a dressed pot (copper handle, glazed body with a band and a vine frieze, raw stoneware inside), each face seen in both views has the mesh view\'s colours @slow', async function () {
		var d = await drawBoth(dressed('vine'));
		var faces = compareFaces(d.pics, d.b.plan);
		judge('dressed pot', faces);
		// the faces that wear each look are among those compared
		var seen = faces.filter(function (f) { return f.n >= MIN_FACE_PIXELS; }).map(function (f) { return f.name; });
		seen.should.containEql('placed/handle.+x');
		seen.should.containEql('body.tube');
		seen.should.containEql('raised/cavity.tube');
	});

	it('each organic motif (vine, flower, feather, spiral) is painted by the rays as by the mesh view, and each paints its own shape @slow', async function () {
		var masks = {};
		for (var motif of ['vine', 'flower', 'feather', 'spiral']) {
			var d = await drawBoth(dressed(motif));
			judge(motif, compareFaces(d.pics, d.b.plan).filter(function (f) { return f.name == 'body.tube'; }));
			// the frieze's gilt, on the glaze's dark teal: pixels whose red passes their blue by GILT levels, in each picture
			var rays = decode(d.pics.rays), mesh = decode(d.pics.mesh), leaf = decode(d.pics.leaf), mask = new Uint8Array(W * H), gilt = 0, both = 0, either = 0;
			for (var i = 0; i < W * H; i++) {
				// (on the body's wall only, as the rays name it: the copper and the stoneware are reddish too)
				if (leaf.data[4 * i + 3] == 0 || d.b.plan.faces[leaf.data[4 * i] - 1][leaf.data[4 * i + 1] - 1] != 'body.tube') continue;
				var r = rays.data[4 * i] - rays.data[4 * i + 2] > GILT, m = mesh.data[4 * i + 3] > 0 && mesh.data[4 * i] - mesh.data[4 * i + 2] > GILT;
				if (r) { mask[i] = 1; gilt++; }
				if (r && m) both++;
				if (r || m) either++;
			}
			console.log('      ' + motif + ': ' + gilt + ' gilt pixels by rays on the body\'s wall, ' + (100 * both / either).toFixed(2) + ' % of the gilt in either picture is in both');
			gilt.should.be.above(MIN_GILT, motif + ': the frieze is drawn');
			(both / either).should.be.aboveOrEqual(LOOK_PIXEL_SHARE, motif + ': the two views paint the same places');
			masks[motif] = mask;
		}
		var names = Object.keys(masks);
		for (var a = 0; a < names.length; a++) for (var b = a + 1; b < names.length; b++) {
			var differ = 0;
			for (var k = 0; k < W * H; k++) if (masks[names[a]][k] != masks[names[b]][k]) differ++;
			differ.should.be.above(MIN_GILT, names[a] + ' and ' + names[b] + ' paint the same pixels');
		}
	});

	it('while the pot\'s height is dragged from 60 to 90 mm, before it is built, its paint follows it: the rays at 90 paint as the mesh view paints the part built at 90 @slow', async function () {
		var a = await drawBoth(dressed('vine', 60));
		var b = build(dressed('vine', 90));
		// the plan at 90 given alone: the looks and box given with the plan at 60 are kept, the box moved with the plan's bounds
		var r = await page.value('window.looks.drag(' + JSON.stringify(b.raw) + ',' + JSON.stringify(b.rawPlan) + ',' + JSON.stringify(b.looks) + ')');
		r.cost.should.equal('uniforms', 'a dragged value changes numbers alone');
		r.drawn.should.be.true();
		var pics = await page.value('window.looks.pictures(' + JSON.stringify(cameraFor(b.box)) + ')');
		judge('dragged to 90', compareFaces(pics, b.plan));
		a.b.plan.key.should.equal(b.plan.key);
	});

	it('the ray program\'s own uniforms, counted from the linked program, fit in RAY_OWN_VECTORS, which a plan\'s budget leaves for them', async function () {
		await drawBoth(plainDoc());
		var own = await page.value('window.looks.ownVectors()');
		console.log('      the ray program\'s own uniforms take ' + own.vectors + ' vec4 slots: ' + own.names.join(', '));
		own.vectors.should.be.above(0);
		own.vectors.should.be.belowOrEqual(RAY_OWN_VECTORS);
	});

	it('ten SVG motifs, more than the spike\'s 8, each painted in its own band by the rays as by the mesh view @slow', async function () {
		var d = await drawBoth(svgPot());
		judge('ten SVGs', compareFaces(d.pics, d.b.plan));
		var rays = hueBins(decode(d.pics.rays)), mesh = hueBins(decode(d.pics.mesh));
		console.log('      pixels of each SVG\'s hue, rays: ' + rays.join(' ') + '; mesh view: ' + mesh.join(' '));
		for (var i = 0; i < SVGS.length; i++) {
			rays[i].should.be.above(MIN_SVG_PIXELS, 'SVG ' + (i + 1) + ' is drawn by the rays');
			mesh[i].should.be.above(MIN_SVG_PIXELS, 'SVG ' + (i + 1) + ' is drawn by the mesh view');
			(Math.abs(rays[i] - mesh[i]) / mesh[i]).should.be.belowOrEqual(SVG_COVER, 'SVG ' + (i + 1) + ' covers as much in both views');
		}
	});

	// The analysis shadings by rays (XV-19), read against the exact surfaces of the built part: at sample pixels (every
	// ANALYSIS_STRIDE-th, OFF_EDGE off the leaf picture's edges) the rays' hit is read back from their depth picture, and
	// its nearest built face gives the exact normal and mean curvature there (closest point; the derivatives to order 2).
	var analysisSamples = async function (doc, shading, camera) {
		var b = build(doc), cam = camera || cameraFor(b.box);
		var r = await page.value('window.looks.part(' + JSON.stringify(b.raw) + ',' + JSON.stringify(b.rawPlan) + ',[],null)');
		r.drawn.should.be.true();
		var pics = await page.value('window.looks.pictures(' + JSON.stringify(cam) + ',' + JSON.stringify(shading) + ')');
		var depth = decode(await page.value('window.looks.image("depth")')), curvature = decode(await page.value('window.looks.image("curvature")'));
		var range = await page.value('window.looks.curvatureRange');
		var leaf = decode(pics.leaf), rays = decode(pics.rays), mesh = decode(pics.mesh);
		var g = new lib.Graph(), res = g.evaluate(doc, { output : outputOf(doc) }), shell = g.shellOf(res);
		var V = lib.Vec, f = V.normalized(V.sub(cam.target, cam.position)), rt = V.normalized(V.cross(f, [0, 0, 1])), up = V.cross(rt, f);
		var t = Math.tan(FOV_DEGREES * Math.PI / 360), aspect = W / H;
		var key = function (x, y) { var k = 4 * (y * W + x); return leaf.data[k + 3] > 0 ? leaf.data[k] * 256 + leaf.data[k + 1] : -1; };
		var samples = [];
		for (var y = OFF_EDGE; y < H - OFF_EDGE; y += ANALYSIS_STRIDE) for (var x = OFF_EDGE; x < W - OFF_EDGE; x += ANALYSIS_STRIDE) {
			var k0 = key(x, y);
			if (k0 < 0) continue;
			var flat = true;
			for (var dy = -OFF_EDGE; dy <= OFF_EDGE && flat; dy++) for (var dx = -OFF_EDGE; dx <= OFF_EDGE; dx++) if (key(x + dx, y + dy) != k0) { flat = false; break; }
			if (!flat) continue;
			var at = sampleAt(x, y);
			if (at == null) continue;
			if (shading == 'zebra') { var ax = sampleAt(x + 1, y), ay = sampleAt(x, y + 1); at.fwidth = ax == null || ay == null ? Infinity : Math.abs(zebraF(ax) - zebraF(at)) + Math.abs(zebraF(ay) - zebraF(at)); }
			samples.push(at);
		}
		return { b : b, pics : pics, samples : samples, mesh : mesh };
		function sampleAt(x, y) {
			var nx = (x + 0.5) / W * 2 - 1, ny = 1 - (y + 0.5) / H * 2;
			var d = V.normalized([0, 1, 2].map(function (c) { return f[c] + nx * t * aspect * rt[c] + ny * t * up[c]; }));
			var q = 4 * (y * W + x), z = cam.near + (cam.far - cam.near) * (depth.data[q] * 65536 + depth.data[q + 1] * 256 + depth.data[q + 2]) / 16777215;
			var p = V.add(cam.position, V.mul(z / V.dot(d, f), d));
			// the nearest built face, its exact normal (turned to the eye) and mean curvature with that normal
			var best = null;
			shell.faces.forEach(function (face) {
				var uv = lib.Analyze.rationalSurfaceClosestParam(face.surface, p);
				if (!isFinite(uv[0]) || !isFinite(uv[1])) return;
				var D = lib.Eval.rationalSurfaceDerivatives(face.surface, uv[0], uv[1], 2), gap = V.norm(V.sub(D[0][0], p));
				if (best == null || gap < best.gap) best = { gap : gap, D : D };
			});
			if (best == null) return null;
			var n = V.normalized(V.cross(best.D[1][0], best.D[0][1])), c = lib.Inspect.surfaceCurvature(best.D), side = V.dot(n, d) > 0 ? -1 : 1;
			var hc = curvature.data[q] * 65536 + curvature.data[q + 1] * 256 + curvature.data[q + 2];
			return ({ x : x, y : y, p : p, gap : best.gap, n : V.mul(side, n), H : side * c.mean, view : [ V.dot(V.sub(p, cam.position), rt), V.dot(V.sub(p, cam.position), up), -V.dot(V.sub(p, cam.position), f) ],
				viewN : [ side * V.dot(n, rt), side * V.dot(n, up), -side * V.dot(n, f) ], rays : [ rays.data[q], rays.data[q + 1], rays.data[q + 2] ],
				raysH : curvature.data[q + 3] > 0 ? (hc / 16777215 * 2 - 1) * range : null });
		}
	};
	// the mesh view's zebra coordinate (ExactSurface.ts) at a sample: the reflected view ray's angle round the view's
	// vertical axis, in stripes
	var zebraF = function (s) {
		var i = lib.Vec.normalized(s.view), dn = lib.Vec.dot(i, s.viewN), r = lib.Vec.sub(i, lib.Vec.mul(2 * dn, s.viewN));
		return Math.atan2(r[0], -r[2]) / Math.PI * STRIPES;
	};

	it('zebra by rays: at sample pixels of a torus and a cylinder, off the stripes\' edges, each pixel is dark or light as the mesh view\'s formula gives for the exact normal at the hit @slow', async function () {
		for (var c of [ { name : 'the catalogue\'s torus', doc : primitive('torus') }, { name : 'a cylinder', doc : cylinderDoc() } ]) {
			var a = await analysisSamples(c.doc, 'zebra'), judged = 0, wrong = [], far = 0;
			a.samples.forEach(function (s) {
				if (s.gap > ON_SURFACE) { far++; return; }
				// the mesh view's zebra (ExactSurface.ts): the reflected view ray's angle round the view's vertical axis
				// judged where the stripe is decided: past its edge's smoothing over the pixel (fwidth of the coordinate, from the
				// exact normals of the next pixels, as the shader takes it), by STRIPE_MARGIN
				var fr = zebraF(s), band = Math.abs(fr - Math.floor(fr) - 0.5) * 2;
				if (Math.abs(band - 0.5) < s.fwidth + STRIPE_MARGIN) return;
				judged++;
				var light = s.rays[1] > ZEBRA_SPLIT;
				if (light != band > 0.5) wrong.push([s.x, s.y, s.rays[1], band.toFixed(3)]);
			});
			console.log('      zebra, ' + c.name + ': ' + judged + ' sample pixels judged, ' + wrong.length + ' wrong, ' + far + ' off the built faces' + (wrong.length > 0 ? ': ' + JSON.stringify(wrong.slice(0, 5)) : ''));
			far.should.be.belowOrEqual(UNFOUND * a.samples.length, 'the hits lie on the built faces');
			judged.should.be.above(MIN_SAMPLES);
			wrong.length.should.equal(0);
		}
	});

	// (one test per shape, so that each has the time budget to itself where Chrome draws in software on few cores, #705)
	[ { name : 'the catalogue\'s egg', doc : primitive('egg') }, { name : 'the catalogue\'s torus', doc : primitive('torus') }, { name : 'a cylinder', doc : cylinderDoc() },
		// (the ring seen steeply from above, so that its bore's far wall fills more of the picture)
		{ name : 'a ring\'s bore (concave)', doc : boreDoc(), concave : true, camera : { position : [ 0, -45, 75 ], target : [ 0, 0, 10 ], near : 30, far : 130 } } ].forEach(function (c) {
		it('curvature by rays: at sample pixels of ' + c.name + ' (off edges, 2 mm from the poles), the mean curvature by probes is the exact surface\'s within 2 % and 2e-4 /mm, and the shading has the mesh view\'s colours @slow', async function () {
			var a = await analysisSamples(c.doc, 'curvature', c.camera), concave = 0, judged = 0, unknown = 0, worst = 0, bad = [], far = 0;
			a.samples.forEach(function (s) {
				if (Math.hypot(s.p[0], s.p[1]) < POLE_DISTANCE || !isFinite(s.H)) return;
				if (s.gap > ON_SURFACE) { far++; return; }
				if (s.raysH == null) { unknown++; return; }
				judged++;
				if (s.H > CURVATURE_ABS) concave++;
				var gap = Math.abs(s.raysH - s.H), allowed = CURVATURE_SHARE * Math.abs(s.H) + CURVATURE_ABS;
				worst = Math.max(worst, gap / allowed);
				if (gap > allowed) bad.push([s.x, s.y, s.raysH.toExponential(4), s.H.toExponential(4)]);
			});
			console.log('      curvature, ' + c.name + ': ' + judged + ' sample pixels, ' + unknown + ' unknown (both probes of a tangent off the face), ' + far + ' whose closest point was not found, ' + concave + ' concave, worst gap ' + (100 * worst).toFixed(1) + ' % of the allowed' + (bad.length > 0 ? '; ' + JSON.stringify(bad.slice(0, 5)) : ''));
			far.should.be.belowOrEqual(UNFOUND * a.samples.length, 'the hits lie on the built faces');
			judged.should.be.above(MIN_SAMPLES);
			if (c.concave) concave.should.be.above(MIN_SAMPLES, 'the bore\'s concave wall is sampled');
			unknown.should.be.belowOrEqual(0.02 * (judged + unknown), 'the probes stay on the face off its edges, one-sided by an edge');
			bad.length.should.equal(0);
			// against the mesh view's curvature from the same exact surfaces (where the scene carries them)
			if (a.b.raw.exact != null) judge('curvature, ' + c.name, compareFaces(a.pics, a.b.plan));
		});
	});

	it('an SVG motif edited 20 times: each view\'s atlas holds only the ten SVGs the pot wears, at full size, and both views paint them alike @slow', async function () {
		var last = null, states = [];
		for (var k = 0; k < SVG_EDITS; k++) {
			// the frieze's SVG as a person types it: a triangle whose apex moves at each edit
			var doc = svgPot(), svg = 'M 0 100 L ' + (10 + 4 * k) + ' 0 L 100 100 Z';
			doc.nodes.svg0.in.svg = svg;
			var b = build(doc);
			last = await page.value('window.looks.part(' + JSON.stringify(b.raw) + ',' + JSON.stringify(b.rawPlan) + ',' + JSON.stringify(b.looks) + ',' + JSON.stringify(b.box) + ')');
			states.push(last.motifs);
		}
		console.log('      after ' + SVG_EDITS + ' edits: the mesh view\'s atlas ' + JSON.stringify(last.motifs.mesh) + ', the rays\' ' + JSON.stringify(last.motifs.rays));
		states.forEach(function (s, k) {
			// the pot wears ten SVGs; each edit replaces one of them
			s.mesh.cells.should.equal(SVGS.length, 'edit ' + (k + 1) + ': the mesh view holds the SVGs in use only');
			s.rays.cells.should.equal(SVGS.length, 'edit ' + (k + 1) + ': the rays hold the SVGs in use only');
			s.mesh.cell.should.equal(256, 'edit ' + (k + 1) + ': cells at full size');
			s.rays.cell.should.equal(256);
			should(s.mesh.failure).equal(null);
			should(s.rays.failure).equal(null);
		});
		var pics = await page.value('window.looks.pictures(' + JSON.stringify(cameraFor(build(svgPot()).box)) + ')');
		judge('after the edits', compareFaces(pics, build(svgPot()).plan));
	});

	it('curvature by rays by an edge: within the probes\' step of a cylinder\'s rim, the difference is one-sided, and the mean curvature is still the exact one @slow', async function () {
		// the camera 1 mm from the rim of a cylinder of 25 mm, its pixels about 0.002 mm across: the sample pixels next to
		// the rim lie within CURVATURE's 0.02 mm step of the cap, where one probe of the tangent along the axis leaves the tube
		var rim = [25, 0, 50], cam = { position : [ 25.7, -0.5, 50.5 ], target : rim, near : 0.1, far : 5 };
		var a = await analysisSamples(cylinderDoc(), 'curvature', cam), judged = 0, near = 0, unknown = 0, bad = [];
		a.samples.forEach(function (s) {
			if (s.gap > ON_SURFACE || Math.abs(s.H + 1 / 50) > 1e-3) return;
			if (s.raysH == null) { unknown++; return; }
			judged++;
			if (50 - s.p[2] < 0.02) near++;
			if (Math.abs(s.raysH - s.H) > CURVATURE_SHARE * Math.abs(s.H) + CURVATURE_ABS) bad.push([s.x, s.y, (50 - s.p[2]).toFixed(4), s.raysH.toExponential(4)]);
		});
		console.log('      by the rim: ' + judged + ' tube samples, ' + near + ' within 0.02 mm of the cap (one-sided), ' + unknown + ' unknown' + (bad.length > 0 ? '; ' + JSON.stringify(bad.slice(0, 5)) : ''));
		near.should.be.above(10, 'samples within the probes\' step of the rim');
		unknown.should.equal(0);
		bad.length.should.equal(0);
	});

	it('a plain part (no look) is lit as the mesh view lights its plain material @slow', async function () {
		var d = await drawBoth(plainDoc());
		judge('plain pot', compareFaces(d.pics, d.b.plan));
	});
});
