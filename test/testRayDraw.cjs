// gate:fast draws: packages/draw-three/ src/model/Canonical.ts src/model/RayPlans.ts src/model/CanonicalSupport.ts test/support/shelf.cjs src/model/PreviewPlans.ts src/model/Model.ts src/model/CanonicalRegion.ts src/model/CanonicalPolyhedron.ts src/model/RayRoots.ts src/model/CanonicalRevolution.ts src/solid/Lathe.ts src/solid/primitives/Catalog.ts test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');
var shelfSupport = require('./support/shelf.cjs');

// The exact view by rays in the browser (#650, slice 2; XV-07): a part's operands drawn by `createRayView` (one ray per
// pixel against their formulas, WebGL 2, in headless Chrome on SwiftShader, the gate's device) beside the built part's view
// mesh drawn by the GPU preview's pass, from the same camera. The pictures compared are data pictures (the depth and the
// outward normal of each pixel), so that what is counted is geometry, not shading. Timings are printed and not judged:
// SwiftShader is a CPU, not the owner's GPU (the editor draws the mesh there, the next slice's fallback).

var ROOT = path.join(__dirname, '..');
var W = 640, H = 480;
var BRACKET = 'test/fixtures/samples/wall-bracket.graph.json';
var HOLES = 'test/fixtures/batten-bracket-holes.graph.json';
var PARTS = [ { name : 'the wall bracket', file : BRACKET } ].concat(['t2', 't5', 't8', 'rw2', 'L60'].map(function (o) { return { name : 'the batten bracket at ' + o, file : HOLES, output : o }; }));
// slice 3's shapes (#650): extrusions of sketched profiles (lines and arcs, a hole), the catalogue's sections and polyhedra
// through their descriptions (Catalog.describe), and parts that combine them with boxes and cylinders
var primitive = function (shape) { return { version : 1, features : { p : { type : 'primitive', shape : shape } }, output : 'p' }; };
PARTS = PARTS.concat([
	{ name : 'the sketched plate', file : 'editor/samples/sketched-plate.graph.json' },
	{ name : 'the TV support\'s attachment', file : 'editor/samples/support-tv-vivatech.graph.json', output : 'attache' },
	{ name : 'the six windows one by one', file : 'test/fixtures/507/D-six-windows.graph.json', output : 'one-by-one-6' },
	{ name : 'the catalogue\'s rounded polygon prism', doc : primitive('rounded polygon prism') },
	{ name : 'the catalogue\'s star pyramid', doc : primitive('star pyramid') },
	{ name : 'the catalogue\'s snub cube', doc : primitive('snubCube') },
	// revolutions (plan 03-02): the pottery's krater and amphora (sketched sections turned, 80 segments and more), the
	// catalogue's torus (a meridian off the axis) and egg (rational arcs). The pots are 220 mm across and thin-walled; their
	// meshes are made at 0.001 mm.
	{ name : 'the pottery\'s krater', file : 'editor/samples/ceramics/italy-by-period.graph.json', output : 'EIA2_krater', chordal : 0.001 },
	{ name : 'the pottery\'s amphora', file : 'editor/samples/ceramics/italy-by-period.graph.json', output : 'EBA_amphora', chordal : 0.001 },
	{ name : 'the catalogue\'s torus', doc : primitive('torus') },
	{ name : 'the catalogue\'s egg', doc : primitive('egg') },
	// pipes (plan 03-03): a pipe bent through four points (one cubic, halved into 7 segments by TUBE_TURN; the menu's thin
	// pipes cover too few pixels alone, and the whole art nouveau vase's program, its body turned too, took 417 s to
	// build on SwiftShader) and the helix tube (a pipe of 61 segments) from the Samples menu
	{ name : 'a pipe bent through four points', doc : { version : 1, features : { p : { type : 'pipe', through : [[0, 0, 0], [20, 0, 10], [30, 15, 30], [10, 30, 40]], radius : 5 } }, output : 'p' } },
	{ name : 'the helix tube', file : 'editor/samples/helix-frames.graph.json', output : 'tube' },
]);
// A pixel differs when one picture covers it and the other does not, when its depths are more than DEPTH apart, or when
// its normals are more than ANGLE apart. DEPTH, 0.1 mm: the rays meet the exact surfaces, the view mesh is within 0.01 mm
// of them, seen at up to 84 degrees from the normal (0.01 / cos 84 = 0.1). Where the built part's depth is steep (more
// than SLOPE mm a pixel: a silhouette, a face seen edge on), the rays' depth is held instead to the range of the built
// part's depths over the pixel and its 8 neighbours, widened by DEPTH: there the mesh, inscribed in the faces, moves the
// point a pixel samples by a fraction of a pixel, and with it the depth by far more than DEPTH, while both pictures show
// the same surface. A comparison pixel by pixel counted that slope sampling (1.10 % of the krater's pixels; its differing
// pixels lie where the depth changes by 4.1 mm a pixel at the 10th percentile, 8.3 at the median, and 95 % of their ray
// depths within the mesh's 3 x 3 range: #650, phase 3's review). Below SLOPE the pixel's own gap decides, so a face seen
// at an angle that is off by DEPTH is still caught (the tests of a leaf moved 0.1, 0.15 and 0.3 mm, below): with the range
// everywhere, a face at 54 degrees hid a shift of 0.15 mm in its own 3 x 3 range (the review's finding). SLOPE, 1 mm a
// pixel: a face seen at up to 78 degrees from its normal at this camera's 0.2 mm pixels, a quarter of the krater's 10th
// percentile. The slope is half the 3 x 3 range (it spans two pixels). ANGLE, 10 degrees: the view mesh's normals are
// interpolated over its triangles, a few degrees off the exact ones on the bores and the rounded corners.
var DEPTH = 0.1, ANGLE = 10, SLOPE = 1;
// The share of the part's pixels that may differ (#650's 1 %), each within 2 px of an edge of the built part's picture.
var LIMIT = 0.01;
// An edge of the built part's picture: a pixel one of whose 8 neighbours is not covered as it is (the outline), faces
// more than CREASE degrees another way (an edge between two faces), or lies more than STEP mm deeper or nearer (a face
// in front of another parallel to it: the lip's top over the bracket's base, both facing up). STEP, 3 mm: a pixel spans
// about 0.2 mm on these parts, so a face seen at up to 84 degrees from its normal moves 2 mm in depth from one pixel to
// the next; the parts' steps are 4 mm and more.
var CREASE = 20, STEP = 3;

// XV-06 holds the first crossing to 0.05 mm of the exact boundary. testRayPlans.cjs proves it for the TypeScript twin, in
// float64 (its largest gap among the rays it keeps is 0.046 mm, on the batten bracket at rw2); the shader computes in
// float32. So the shader's depth is held to the twin's for the same rays within SHADER_GAP, 0.001 mm: the twin's largest
// gap plus it stays under 0.05 mm. Read at every STRIDE-th pixel off the edges (the pixel and its neighbours FLAT px
// round name one face, so the same face is seen by both).
var SHADER_GAP = 0.001, STRIDE = 3, FLAT = 2;
/** The page's camera's vertical field of view, in degrees (packages/draw-three/test/rays.ts). */
var FOV_DEGREES = 35;

var dir, browser, page, vectors, device;
var arr = function (a) { return Array.from(a); };
var rawOf = function (plan) { return Object.assign({ key : plan.key, glsl : plan.glsl, rows : arr(plan.rows), values : arr(plan.values), faces : plan.faces, bounds : plan.bounds }, plan.texture ? { texture : true, dataWidth : plan.dataWidth } : {}); };
var image = async function (which, output) {
	var r = await page.value('window.rays.image(' + JSON.stringify(which) + ',' + JSON.stringify(output) + ')');
	return { width : r.width, height : r.height, data : new Uint8Array(Buffer.from(r.data, 'base64')) };
};
var docOf = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };
// the built part's view mesh, at FINE's chordal tolerance (0.005 mm) rather than the editor's 0.1: DEPTH below is meant
// for a mesh within 0.01 mm of the faces
var FINE = { meshes : { view : { chordal : 0.005 } } };
var partDoc = function (part) { return part.doc != null ? part.doc : docOf(part.file); };
// the built part of an output: its view mesh, as the editor draws it
var exactOf = async function (part) {
	var quality = part.chordal == null ? FINE : { meshes : { view : { chordal : part.chordal } } };
	var replies = await lib.EngineClient.local().view('v').run(part.output == null ? { doc : partDoc(part), quality : quality } : { doc : partDoc(part), output : part.output, quality : quality });
	var result = replies.find(function (r) { return r.kind == 'result'; }), refine = replies.find(function (r) { return r.kind == 'refine' && r.scene != null; });
	var p = lib.Scenes.parts((refine || result).scene)[0];
	return { name : part.name, meshKey : part.name, positions : arr(p.vertices.position), normals : arr(p.vertices.normal), indices : arr(p.index) };
};
// the ray view's own uniforms (RAY_OWN_VECTORS of @nurbs-ts/draw-three: 64 since slice 5, which lights the rays with three's material)
var OWN = 64;
// a camera that frames the positions from a fixed direction, its near and far planes just round them
var cameraFor = function (positions) {
	var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
	for (var i = 0; i < positions.length; i++) { lo[i % 3] = Math.min(lo[i % 3], positions[i]); hi[i % 3] = Math.max(hi[i % 3], positions[i]); }
	var c = [0, 1, 2].map(function (k) { return (lo[k] + hi[k]) / 2; }), R = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2;
	var d = lib.Vec.normalized([-0.55, -0.6, 0.58]), dist = 3.6 * R;
	return { position : [0, 1, 2].map(function (k) { return c[k] + dist * d[k]; }), target : c, near : dist - 1.05 * R, far : dist + 1.05 * R };
};

// the two views' data pictures compared, pixel by pixel
var compare = function (cam, a, b) {
	var n = W * H, range = cam.far - cam.near;
	var read = function (p) {
		var depth = new Float64Array(n), covered = new Uint8Array(n), normal = new Float64Array(3 * n);
		for (var i = 0; i < n; i++) {
			covered[i] = p.depth.data[4 * i + 3] > 0 ? 1 : 0;
			depth[i] = cam.near + range * (p.depth.data[4 * i] * 65536 + p.depth.data[4 * i + 1] * 256 + p.depth.data[4 * i + 2]) / 16777215;
			for (var k = 0; k < 3; k++) normal[3 * i + k] = p.normal.data[4 * i + k] / 127.5 - 1;
		}
		return { depth : depth, covered : covered, normal : normal };
	};
	var angle = function (u, i, v, j) {
		var dot = 0, lu = 0, lv = 0;
		for (var k = 0; k < 3; k++) { dot += u[3 * i + k] * v[3 * j + k]; lu += u[3 * i + k] * u[3 * i + k]; lv += v[3 * j + k] * v[3 * j + k]; }
		return Math.acos(Math.max(-1, Math.min(1, dot / Math.sqrt(lu * lv)))) * 180 / Math.PI;
	};
	var P = read(a), E = read(b), edge = new Uint8Array(n), x, y, i, dx, dy, X, Y;
	for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
		i = y * W + x;
		for (dy = -1; dy <= 1 && !edge[i]; dy++) for (dx = -1; dx <= 1; dx++) {
			X = x + dx; Y = y + dy;
			if ((dx == 0 && dy == 0) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
			var j = Y * W + X;
			if (E.covered[i] != E.covered[j] || (E.covered[i] && (angle(E.normal, i, E.normal, j) > CREASE || Math.abs(E.depth[i] - E.depth[j]) > STEP))) { edge[i] = 1; break; }
		}
	}
	var part = 0, differing = 0, offEdge = 0, cover = 0, deep = 0, turned = 0, off = [], pixelwise = 0;
	for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
		i = y * W + x;
		if (E.covered[i]) part++;
		if (!E.covered[i] && !P.covered[i]) continue;
		// the built part's depths over the pixel and its covered neighbours
		var lo = Infinity, hi = -Infinity;
		if (E.covered[i] && P.covered[i]) for (dy = -1; dy <= 1; dy++) for (dx = -1; dx <= 1; dx++) {
			X = x + dx; Y = y + dy;
			if (X < 0 || Y < 0 || X >= W || Y >= H || !E.covered[Y * W + X]) continue;
			lo = Math.min(lo, E.depth[Y * W + X]); hi = Math.max(hi, E.depth[Y * W + X]);
		}
		var turns = E.covered[i] && P.covered[i] && angle(E.normal, i, P.normal, i) > ANGLE;
		// (the comparison before, pixel by pixel, counted for the record)
		if (E.covered[i] != P.covered[i] || Math.abs(E.depth[i] - P.depth[i]) > DEPTH || turns) pixelwise++;
		var steep = (hi - lo) / 2 > SLOPE;
		var isDeep = steep ? P.depth[i] < lo - DEPTH || P.depth[i] > hi + DEPTH : Math.abs(E.depth[i] - P.depth[i]) > DEPTH;
		var why = E.covered[i] != P.covered[i] ? 'cover' : isDeep ? 'deep' : turns ? 'turned' : null;
		if (why == null) continue;
		differing++;
		if (why == 'cover') cover++; else if (why == 'deep') deep++; else turned++;
		var near = false;
		for (dy = -2; dy <= 2 && !near; dy++) for (dx = -2; dx <= 2; dx++) {
			X = x + dx; Y = y + dy;
			if (X >= 0 && Y >= 0 && X < W && Y < H && edge[Y * W + X]) { near = true; break; }
		}
		if (!near) { offEdge++; if (off.length < 8) off.push([x, y, why, E.depth[i].toFixed(2), P.depth[i].toFixed(2)].join(' ')); }
	}
	return { part : part, differing : differing, offEdge : offEdge, cover : cover, deep : deep, turned : turned, off : off, pixelwise : pixelwise };
};

// The shader's depth (its data picture: 24 bits over the near to far range) against the twin's (RayPlans.trace) for the
// ray through each pixel's centre, as three's camera casts it (the eye, looking at the target with z up, the page's field
// of view and the canvas's aspect, from the near plane): the largest and the mean gap, and how many pixels were read.
var shaderVsTwin = function (cam, plan, depth, leaf) {
	var sub = function (a, b) { return [ a[0] - b[0], a[1] - b[1], a[2] - b[2] ]; };
	var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
	var cross = function (a, b) { return [ a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0] ]; };
	var unit = function (a) { var l = Math.sqrt(dot(a, a)); return [ a[0] / l, a[1] / l, a[2] / l ]; };
	var f = unit(sub(cam.target, cam.position)), r = unit(cross(f, [ 0, 0, 1 ])), u = cross(r, f);
	var t = Math.tan(FOV_DEGREES * Math.PI / 360), aspect = W / H, range = cam.far - cam.near;
	var key = function (x, y) { var k = 4 * (y * W + x); return leaf.data[k + 3] > 0 ? leaf.data[k] * 256 + leaf.data[k + 1] : -1; };
	var worst = 0, sum = 0, n = 0, at = null, missed = [];
	for (var y = FLAT; y < H - FLAT; y += STRIDE) for (var x = FLAT; x < W - FLAT; x += STRIDE) {
		var k0 = key(x, y);
		if (k0 < 0) continue;
		var flat = true;
		for (var dy = -FLAT; dy <= FLAT && flat; dy++) for (var dx = -FLAT; dx <= FLAT; dx++) if (key(x + dx, y + dy) != k0) { flat = false; break; }
		if (!flat) continue;
		var nx = (x + 0.5) / W * 2 - 1, ny = 1 - (y + 0.5) / H * 2;
		var d = unit([0, 1, 2].map(function (c) { return f[c] + nx * t * aspect * r[c] + ny * t * u[c]; }));
		var o = [0, 1, 2].map(function (c) { return cam.position[c] + d[c] * cam.near / dot(d, f); });
		var hit = lib.RayPlans.trace(plan, o, d);
		// the shader hit this pixel's face: the twin must too
		if (hit == null) { missed.push([ x, y ]); continue; }
		var twin = dot(sub([0, 1, 2].map(function (c) { return o[c] + hit.t * d[c]; }), cam.position), f);
		var p = 4 * (y * W + x), shader = cam.near + range * (depth.data[p] * 65536 + depth.data[p + 1] * 256 + depth.data[p + 2]) / 16777215;
		var gap = Math.abs(shader - twin);
		sum += gap; n++;
		if (gap > worst) { worst = gap; at = [ x, y ]; }
	}
	return { worst : worst, mean : n > 0 ? sum / n : 0, n : n, at : at, missed : missed };
};

describe('the ray view draws the built part\'s pixels from the operands\' formulas (#650)', function () {
	this.timeout(budget(600000));

	before(async function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-rays-'));
		var pageUrl = pages.bundle('rays.ts', dir, 'rays', { width : W, height : 2 * H, background : '#fff' });
		// (RAYS_GPU=1: the device's own GPU, for tools/exact-view/shelf.cjs --coverage; the gate draws on SwiftShader)
		browser = await chrome.chrome(process.env.RAYS_GPU === '1' ? ['--enable-gpu'] : undefined);
		page = await chrome.page(browser, pageUrl);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : 2 * H, deviceScaleFactor : 1, mobile : false });
		vectors = await page.value('window.rays.make(' + W + ',' + H + ')');
		vectors.should.be.aboveOrEqual(224);
		console.log('      the device takes ' + vectors + ' uniform vectors in a fragment shader');
		device = await page.value('window.rays.renderer()');
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	PARTS.forEach(function (part) {
		it('on ' + part.name + ', the ray picture and the built part\'s differ on at most 1 % of the part\'s pixels, all within 2 px of an edge @slow', async function () {
			var tree = new lib.Graph().previewTree(partDoc(part), part.output == null ? {} : { output : part.output });
			var plan = lib.RayPlans.plan(tree, { maxVectors : vectors - OWN });
			should(plan.unsupported).equal(undefined);
			var exact = await exactOf(part), cam = cameraFor(exact.positions);
			var u = await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')');
			u.drawn.should.be.true('the program is compiled and drawn');
			await page.value('window.rays.exact(' + JSON.stringify(exact) + ')');
			await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
			var r = compare(cam, { depth : await image('rays', 'depth'), normal : await image('rays', 'normal') }, { depth : await image('exact', 'depth'), normal : await image('exact', 'normal') });
			console.log('      ' + part.name + ': the part covers ' + r.part + ' pixels; ' + r.differing + ' differ (' + (100 * r.differing / r.part).toFixed(3) + ' %: ' + r.cover + ' covered by one only, '
				+ r.deep + ' deeper than ' + DEPTH + ' mm (beyond the 3 x 3 depths where steep), ' + r.turned + ' turned more than ' + ANGLE + ' degrees), ' + r.offEdge + ' further than 2 px from an edge; the program on the canvas '
				+ u.drawnMs.toFixed(0) + ' ms after the plan (0 when the program was already built), on ' + device + '; pixel by pixel, as before, '
				+ r.pixelwise + ' (' + (100 * r.pixelwise / r.part).toFixed(3) + ' %)');
			r.part.should.be.above(15000);
			(r.differing / r.part).should.be.belowOrEqual(LIMIT);
			r.offEdge.should.equal(0, 'pixels off the edges (x, y, why, the built part\'s depth, the rays\'): ' + r.off.join('; '));
			// the shader, in float32, against the twin, in float64, ray for ray
			var g = shaderVsTwin(cam, plan, await image('rays', 'depth'), await image('rays', 'leaf'));
			console.log('      the shader\'s depth against the twin\'s at ' + g.n + ' pixels off the edges: largest ' + g.worst.toFixed(5) + ' mm (at ' + g.at + '), mean ' + g.mean.toFixed(5) + ' mm');
			g.n.should.be.above(1000, 'enough pixels are read');
			g.missed.length.should.equal(0, 'pixels the shader hits and the twin misses (x, y): ' + g.missed.slice(0, 8).join('; '));
			g.worst.should.be.belowOrEqual(SHADER_GAP, 'the shader\'s float32 first crossing is the twin\'s within ' + SHADER_GAP + ' mm');
		});
	});

	// Auto's measure (#650 slice 7, editor/auto.ts): a picture drawn offscreen and timed to the GPU's fence. On SwiftShader
	// the GPU is the processor, so a frame's time grows with its pixels; 16 times the pixels must take at least
	// FRAME_RATIO times as long (the medians of FRAMES frames each, against a frame's fixed costs)
	var FRAMES = 5, FRAME_RATIO = 2;
	it('times the latest plan\'s picture offscreen to the GPU\'s fence: positive, growing with its pixels, null with no plan @slow', async function () {
		(await page.value('window.rays.frameTimeUnplanned()') === null).should.be.true('no program: no frame');
		var plan = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET)), { maxVectors : vectors - OWN });
		var u = await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')');
		u.drawn.should.be.true();
		await page.value('window.rays.camera(' + JSON.stringify(cameraFor((await exactOf(PARTS[0])).positions)) + ')');
		var med = function (xs) { var a = xs.slice().sort(function (x, y) { return x - y; }); return a[a.length >> 1]; };
		var small = await page.value('window.rays.frameTimes(' + FRAMES + ', 160, 120)'), big = await page.value('window.rays.frameTimes(' + FRAMES + ', 640, 480)');
		console.log('      the wall bracket\'s frame on ' + device + ': 160 x 120 ' + small.map(function (x) { return x.toFixed(1); }).join(' ') + ' ms; 640 x 480 ' + big.map(function (x) { return x.toFixed(1); }).join(' ') + ' ms');
		small.concat(big).every(function (x) { return typeof x == 'number' && x > 0; }).should.be.true();
		med(big).should.be.aboveOrEqual(FRAME_RATIO * med(small));
	});

	// The comparison still sees a surface in the wrong place: the sketched plate's one leaf moved up its top face's normal
	// (its matrix's translation) by 0.1, 0.15 and 0.3 mm, against the built part where it is. The view sees the top face at
	// about 54 degrees from its normal, so its depth moves by about 1.7 times the shift, past DEPTH each time, and the face
	// is not steep there (about 0.28 mm a pixel), so each pixel's own gap decides.
	[0.1, 0.15, 0.3].forEach(function (shift) {
		it('a leaf moved ' + shift + ' mm along the normal of a flat face seen at an angle is seen: the top of the sketched plate differs far from any edge @slow', async function () {
			var part = PARTS.find(function (p) { return p.name == 'the sketched plate'; });
			var tree = new lib.Graph().previewTree(partDoc(part));
			tree.leaves.length.should.equal(1);
			tree.leaves[0].matrix[2][3] += shift;
			var plan = lib.RayPlans.plan(tree, { maxVectors : vectors - OWN });
			var exact = await exactOf(part), cam = cameraFor(exact.positions);
			(await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')')).drawn.should.be.true();
			await page.value('window.rays.exact(' + JSON.stringify(exact) + ')');
			await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
			var r = compare(cam, { depth : await image('rays', 'depth'), normal : await image('rays', 'normal') }, { depth : await image('exact', 'depth'), normal : await image('exact', 'normal') });
			console.log('      the plate moved ' + shift + ' mm: ' + r.differing + ' of its ' + r.part + ' pixels differ (' + (100 * r.differing / r.part).toFixed(1) + ' %: ' + r.deep + ' deeper than DEPTH), ' + r.offEdge + ' further than 2 px from an edge; pixel by pixel, ' + (100 * r.pixelwise / r.part).toFixed(1) + ' %');
			// the top face is most of the plate's picture: most of its pixels are flagged, far from the edges
			(r.differing / r.part).should.be.above(0.5);
			r.deep.should.be.above(0.5 * r.part);
			r.offEdge.should.be.above(0.4 * r.part);
		});
	});

	it('a slider that changes sizes alone (the screw holes\' diameter) updates uniforms only, and the picture follows it; another tree compiles while the picture before stays @slow', async function () {
		var g = new lib.Graph(), doc = docOf(HOLES), at = function (hole) { return lib.RayPlans.plan(g.previewTree(doc, { output : 't4', set : { hole : hole } })); };
		var exact = await exactOf({ name : 't4', file : HOLES, output : 't4' }), cam = cameraFor(exact.positions);
		// (the first plan builds the program, or keeps it from a test before of the same tree)
		var first = await page.value('window.rays.update(' + JSON.stringify(rawOf(at(4.5))) + ')');
		await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
		var count = async function () { var im = await image('rays', 'depth'), c = 0; for (var i = 3; i < im.data.length; i += 4) if (im.data[i] > 0) c++; return c; };
		var before = await count(), costs = [];
		for (var k = 1; k <= 10; k++) costs.push((await page.value('window.rays.updateNow(' + JSON.stringify(rawOf(at(4.5 + 0.25 * k))) + ')')));
		var after = await count();
		console.log('      the first plan "' + first.cost + '"; 10 steps of the hole\'s diameter, each "' + costs[0].cost + '"; the part covers ' + before + ' pixels at 4.5 mm and ' + after + ' at 7 mm');
		costs.forEach(function (c) { c.cost.should.equal('uniforms'); c.current.should.be.true('the program drawn is the plan\'s at once'); });
		// wider holes show more of what is behind the part: at this camera it covers fewer pixels
		after.should.be.below(before - 50);
		// another tree (the wall bracket): a new program, not on the canvas at once; the picture before stays until it is drawn
		// (the status and the picture read in the same turn of the page: the program cannot be swapped in between)
		var other = lib.RayPlans.plan(g.previewTree(docOf(BRACKET)));
		var now = await page.value('window.rays.updateNow(' + JSON.stringify(rawOf(other)) + ', true)');
		now.cost.should.equal('program');
		now.current.should.be.false('the new program is still compiling');
		now.covered.should.equal(after, 'the canvas still draws the program before, with its numbers');
		(await page.value('window.rays.drawn()')).should.be.true('the new program is drawn once compiled');
		(await page.value('window.rays.updateNow(' + JSON.stringify(rawOf(other)) + ')')).current.should.be.true('and it is the one on the canvas');
	});

	it('what lies beyond the camera\'s far plane is not drawn, not in the data pictures and not picked, as the mesh view clips it @slow', async function () {
		var plan = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET)), { maxVectors : vectors - OWN });
		(await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')')).drawn.should.be.true();
		var exact = await exactOf(PARTS[0]), cam = cameraFor(exact.positions);
		await page.value('window.rays.exact(' + JSON.stringify(exact) + ')');
		// the far plane through the middle of the part
		var cut = { position : cam.position, target : cam.target, near : cam.near, far : (cam.near + cam.far) / 2 };
		await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
		var whole = await image('rays', 'depth');
		await page.value('window.rays.camera(' + JSON.stringify(cut) + ')');
		var rays = await image('rays', 'depth'), mesh = await image('exact', 'depth');
		var nWhole = 0, nRays = 0, nMesh = 0, atFar = 0, gone = null, kept = null;
		for (var i = 0; i < W * H; i++) {
			var w = whole.data[4 * i + 3] > 0, r = rays.data[4 * i + 3] > 0;
			if (w) nWhole++;
			if (mesh.data[4 * i + 3] > 0) nMesh++;
			if (!r) { if (w && gone == null && i % W > 2 && i % W < W - 3) gone = [ i % W, Math.floor(i / W) ]; continue; }
			nRays++;
			if (kept == null) kept = [ i % W, Math.floor(i / W) ];
			if (rays.data[4 * i] == 255 && rays.data[4 * i + 1] == 255 && rays.data[4 * i + 2] == 255) atFar++;
		}
		console.log('      the far plane through the part: the rays cover ' + nRays + ' pixels (' + nWhole + ' with the whole range), the mesh view ' + nMesh + '; ' + atFar + ' at the far plane');
		atFar.should.equal(0, 'no pixel is drawn at the far plane\'s depth');
		nRays.should.be.below(nWhole - 1000);
		Math.abs(nRays - nMesh).should.be.belowOrEqual(LIMIT * nMesh);
		should(gone).not.equal(null);
		should(await page.value('window.rays.pick(' + (gone[0] + 0.5) + ',' + (gone[1] + 0.5) + ')')).equal(null, 'a pick beyond the far plane finds nothing');
		should(await page.value('window.rays.pick(' + (kept[0] + 0.5) + ',' + (kept[1] + 0.5) + ')')).not.equal(null, 'a pick within the range finds the part');
		await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
	});

	it('the ground grid past the camera\'s far plane is not drawn, and the grid within it still is @slow', async function () {
		var plan = rawOf(lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET)), { maxVectors : vectors - OWN }));
		// looking straight down at the ground from 100 mm: with the far plane at 10 mm, the ground and the part are past it
		var cut = await page.value('window.rays.grid(' + JSON.stringify(plan) + ',' + JSON.stringify({ position : [0, 0, 100], target : [0, 0, 0], up : [0, 1, 0], near : 1, far : 10 }) + ',' + W + ',' + H + ')');
		var whole = await page.value('window.rays.grid(' + JSON.stringify(plan) + ',' + JSON.stringify({ position : [0, 0, 100], target : [0, 0, 0], up : [0, 1, 0], near : 1, far : 1000 }) + ',' + W + ',' + H + ')');
		console.log('      the ground grid from 100 mm: ' + cut.marked + ' pixels drawn with the far plane at 10 mm, ' + whole.marked + ' at 1000 mm');
		cut.drawn.should.be.true(); whole.drawn.should.be.true();
		cut.marked.should.equal(0, 'nothing past the far plane, the grid included');
		whole.marked.should.be.above(1000);
	});

	it('a plan superseded while it compiles is never built again: its shader reaches WebGL once @slow', async function () {
		var box = function (kind) { return { leaves : [ { name : 'a', shape : kind == 'box' ? { kind : 'box', min : [0, 0, 0], max : [10, 10, 10] } : { kind : 'cylinder', from : [0, 0, 0], to : [0, 0, 10], radius : 5 }, matrix : lib.Canonical.IDENTITY } ], form : 0, parameters : {} }; };
		var marker = '// superseded ' + Date.now();
		var a = rawOf(lib.RayPlans.plan(box('box'))), b = rawOf(lib.RayPlans.plan(box('cylinder')));
		a.key += marker; a.glsl += '\n' + marker + '\n';
		b.key += ' then ' + marker; b.glsl += '\n// the plan after it\n';
		var r = await page.value('window.rays.superseded(' + JSON.stringify(a) + ',' + JSON.stringify(b) + ',' + JSON.stringify(marker) + ')');
		console.log('      the superseded plan\'s shader reached WebGL ' + r.built + ' time(s)');
		r.drawn.should.be.true('the plan after it is drawn');
		r.built.should.equal(1, 'compiled once in the background, never rebuilt to be drawn');
	});

	it('a plan whose shader does not compile is never drawn: drawn() is false, the failure has the driver\'s words, and the picture before stays @slow', async function () {
		var good = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET)), { maxVectors : vectors - OWN });
		(await page.value('window.rays.update(' + JSON.stringify(rawOf(good)) + ')')).drawn.should.be.true();
		var count = async function () { var im = await image('rays', 'depth'), c = 0; for (var i = 3; i < im.data.length; i += 4) if (im.data[i] > 0) c++; return c; };
		var before = await count();
		before.should.be.above(10000);
		var broken = rawOf(good);
		broken.key = 'broken ' + Date.now();
		broken.glsl = broken.glsl.replace('void rayTrace( vec3 o, vec3 d ) {', 'void rayTrace( vec3 o, vec3 d ) { this is not GLSL;');
		var u = await page.value('window.rays.update(' + JSON.stringify(broken) + ')');
		console.log('      the broken plan: drawn ' + u.drawn + ', current ' + u.current + ', failure "' + String(u.failure).split('\n')[0].slice(0, 120) + '"');
		u.cost.should.equal('program');
		u.drawn.should.be.false('a program that did not compile is not drawn');
		u.current.should.be.false();
		should(u.failure).be.a.String();
		u.failure.length.should.be.above(0);
		(await count()).should.equal(before, 'the picture before stays');
		// given again, the same broken plan fails at once, and the good one draws again
		var again = await page.value('window.rays.update(' + JSON.stringify(broken) + ')');
		again.drawn.should.be.false(); should(again.failure).equal(u.failure);
		var back = await page.value('window.rays.update(' + JSON.stringify(rawOf(good)) + ')');
		back.drawn.should.be.true(); should(back.failure).equal(null);
	});

	// XV-14 (#650, slice 4): the part's volume by rays on the GPU (`RayView.volume`: VOLUME_N x VOLUME_N parallel rays cast
	// up through the plan's box, jittered in their cells, the length of each inside summed), within 0.2 % (#650's bound) of
	// the exact volume: the wall bracket's from its exact faces; the EIA2 krater's from its print mesh at 0.002 mm (the
	// verdict's volume of a turned part reads its 64-facet mesh, 0.16 % low: #612); a plate with a bore from its closed form.
	// No ray of these grids fills the shader's list of crossings (counted with the twin, `RayPlans.crossings`, on a sparser
	// grid of the same box): a full list would drop crossings, and the length with them.
	var VOLUME_N = 480, VOLUME_LIMIT = 0.002, VOLUME_CHECK = 60;
	var stlVolume = function (data) {
		var dv = new DataView(data), n = dv.getUint32(80, true), v = 0;
		for (var i = 0; i < n; i++) {
			var o = 84 + 50 * i + 12, p = [];
			for (var k = 0; k < 9; k++) p.push(dv.getFloat32(o + 4 * k, true));
			v += (p[0] * (p[4] * p[8] - p[5] * p[7]) - p[1] * (p[3] * p[8] - p[5] * p[6]) + p[2] * (p[3] * p[7] - p[4] * p[6])) / 6;
		}
		return v;
	};
	var PLATE_R = 12, bored = function () {
		var leaves = [ { kind : 'box', min : [-50, -30, 0], max : [50, 30, 10] }, { kind : 'cylinder', from : [10, 5, -1], to : [10, 5, 11], radius : PLATE_R } ];
		return lib.RayPlans.plan({ leaves : leaves.map(function (sh, i) { return { name : 'l' + i, shape : sh, matrix : lib.Canonical.IDENTITY }; }), form : { op : 'difference', of : [0, 1] }, parameters : {} }, { maxVectors : vectors - OWN });
	};
	var VOLUMES = [
		{ name : 'the wall bracket', plan : function () { return lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET)), { maxVectors : vectors - OWN }); },
			exact : async function () { return new lib.Graph().evaluate(docOf(BRACKET)).result.report.volume; }, from : 'its exact faces' },
		{ name : 'the pottery\'s krater', plan : function () { return lib.RayPlans.plan(new lib.Graph().previewTree(docOf(KRATER_FILE), { output : 'EIA2_krater' }), { maxVectors : vectors - OWN }); },
			exact : async function () {
				var f = await lib.EngineClient.local().export({ doc : docOf(KRATER_FILE), output : 'EIA2_krater', format : 'stl', quality : { meshes : { print : { chordal : 0.002 } } } });
				f.ok.should.be.true(String(f.error));
				return stlVolume(f.data);
			}, from : 'its print mesh at 0.002 mm' },
		{ name : 'a plate with a bore', plan : bored, exact : async function () { return 100 * 60 * 10 - Math.PI * PLATE_R * PLATE_R * 10; }, from : 'its closed form' },
	];
	var KRATER_FILE = 'editor/samples/ceramics/italy-by-period.graph.json';
	VOLUMES.forEach(function (part) {
		it('on ' + part.name + ', the volume by ' + VOLUME_N + ' x ' + VOLUME_N + ' rays on the GPU is within 0.2 % of ' + part.from + ', and no ray fills its list of crossings (XV-14) @slow', async function () {
			var plan = part.plan(), exact = await part.exact();
			should.exist(plan.bounds, 'the plan gives a box');
			var r = await page.value('window.rays.volume(' + JSON.stringify(rawOf(plan)) + ',' + VOLUME_N + ')');
			should.exist(r.first, 'the device measured a volume');
			var off = r.first.volume / exact - 1;
			console.log('      ' + part.name + ': ' + r.first.volume.toFixed(1) + ' mm3 by rays, ' + exact.toFixed(1) + ' from ' + part.from + ', ' + (100 * off).toFixed(4) + ' %; measured again in ' + r.ms.toFixed(0) + ' ms (SwiftShader)');
			Math.abs(off).should.be.below(VOLUME_LIMIT);
			r.again.volume.should.equal(r.first.volume, 'the same rays give the same volume');
			var b = plan.bounds, full = 0;
			for (var i = 0; i < VOLUME_CHECK; i++) for (var j = 0; j < VOLUME_CHECK; j++) {
				var x = b.min[0] + (b.max[0] - b.min[0]) * (i + 0.5) / VOLUME_CHECK, y = b.min[1] + (b.max[1] - b.min[1]) * (j + 0.5) / VOLUME_CHECK;
				if (lib.RayPlans.crossings(plan, [x, y, b.min[2] - 1], [0, 0, 1]).length >= plan.hits) full++;
			}
			full.should.equal(0, 'rays whose crossings fill the list (' + plan.hits + ')');
		});
	});

	// Review of slice 4 (#650, B1): rays with more crossings than the shader's list keeps (32). A stack of 40 plates, whose
	// vertical rays cross 80 faces: the volume by rays is theirs, gathered window by window (`RayPlan.windows`), and none
	// at all (null, never too small) when the plan's windows are cut to one. A plate less a row of 40 slots whose tools
	// (boxes across the plate) stand above it, seen at a grazing angle: no pixel where the twin meets the plate shows the background.
	var leafOf = function (sh, i) { return { name : 'l' + i, shape : sh, matrix : lib.Canonical.IDENTITY }; };
	/** The shader's depth against the twin's at a grazing angle (the slot row's), in mm: twice SHADER_GAP (see the test). */
	var GRAZING_GAP = 0.002;
	var PLATES = 40, THICK = 0.5;
	var stack = function () {
		var leaves = [];
		for (var k = 0; k < PLATES; k++) leaves.push({ kind : 'box', min : [-20, -20, k], max : [20, 20, k + THICK] });
		return lib.RayPlans.plan({ leaves : leaves.map(leafOf), form : { op : 'union', of : leaves.map(function (_, i) { return i; }) }, parameters : {} }, { maxVectors : vectors - OWN });
	};
	it('on a stack of 40 plates (80 crossings a ray), the volume by rays on the GPU is theirs within 0.2 %, and none when the plan has one window @slow', async function () {
		var plan = stack(), exact = PLATES * 40 * 40 * THICK;
		plan.windows.should.be.above(2);
		var r = await page.value('window.rays.volume(' + JSON.stringify(rawOf(plan)) + ',' + VOLUME_N + ')');
		should.exist(r.first, 'the device measured a volume');
		console.log('      40 plates: ' + r.first.volume.toFixed(1) + ' mm3 by rays, ' + exact + ' exact, ' + (100 * (r.first.volume / exact - 1)).toFixed(4) + ' %');
		Math.abs(r.first.volume / exact - 1).should.be.below(VOLUME_LIMIT);
		var one = rawOf(plan);
		one.key += ' one window';
		one.glsl = one.glsl.replace(/const int RAY_WINDOWS = \d+;/, 'const int RAY_WINDOWS = 1;');
		one.glsl.should.containEql('const int RAY_WINDOWS = 1;');
		var cut = await page.value('window.rays.volume(' + JSON.stringify(one) + ',' + VOLUME_N + ')');
		should(cut.first).equal(null, 'rays whose crossings outrun the windows give no volume');
	});

	it('on a plate less a row of 40 slots whose tools stand above it, seen at a grazing angle, no pixel the twin sees the part in shows the background, and the shader\'s point past a full list is the twin\'s @slow', async function () {
		var leaves = [ { kind : 'box', min : [-100, -10, 0], max : [100, 10, 2] } ];
		for (var k = 0; k < 40; k++) leaves.push({ kind : 'box', min : [-98 + 5 * k, -12, -1], max : [-97 + 5 * k, 12, 30] });
		var plan = lib.RayPlans.plan({ leaves : leaves.map(leafOf), form : { op : 'difference', of : [0, { op : 'union', of : leaves.slice(1).map(function (_, i) { return i + 1; }) }] }, parameters : {} }, { maxVectors : vectors - OWN });
		should(plan.unsupported).equal(undefined);
		var cam = { position : [-180, 0, 9], target : [60, 0, 0], near : 1, far : 400 };
		(await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')')).drawn.should.be.true();
		await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
		var leaf = await image('rays', 'leaf'), depth = await image('rays', 'depth'), range = cam.far - cam.near, worst = 0;
		var sub = function (a, b) { return [ a[0] - b[0], a[1] - b[1], a[2] - b[2] ]; };
		var dot = function (a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; };
		var cross = function (a, b) { return [ a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0] ]; };
		var unit = function (a) { var l = Math.sqrt(dot(a, a)); return [ a[0] / l, a[1] / l, a[2] / l ]; };
		var f = unit(sub(cam.target, cam.position)), r = unit(cross(f, [ 0, 0, 1 ])), u = cross(r, f);
		var t = Math.tan(FOV_DEGREES * Math.PI / 360), aspect = W / H, all = Object.assign({}, plan, { hits : 1000 });
		var rayAt = function (x, y) {
			var nx = (x + 0.5) / W * 2 - 1, ny = 1 - (y + 0.5) / H * 2;
			var d = unit([0, 1, 2].map(function (c) { return f[c] + nx * t * aspect * r[c] + ny * t * u[c]; }));
			return { o : [0, 1, 2].map(function (c) { return cam.position[c] + d[c] * cam.near / dot(d, f); }), d : d };
		};
		var seen = 0, overflowed = 0, compared = 0, within = 0, background = [];
		for (var y = 2; y < H - 2; y += 2) for (var x = 2; x < W - 2; x += 6) {
			var ray = rayAt(x, y), hit = lib.RayPlans.trace(plan, ray.o, ray.d);
			if (hit == null) continue;
			// (a pixel by the part's outline may differ by a pixel's width: only those whose 3 x 3 the twin sees the part in)
			var whole = true;
			for (var dy = -1; dy <= 1 && whole; dy++) for (var dx = -1; dx <= 1; dx++) { var q = rayAt(x + dx, y + dy); if (lib.RayPlans.trace(plan, q.o, q.d) == null) { whole = false; break; } }
			if (!whole) continue;
			seen++;
			var p = 4 * (y * W + x);
			if (leaf.data[p + 3] == 0) { background.push([x, y]); continue; }
			var over = lib.RayPlans.crossings(all, ray.o, ray.d).filter(function (c) { return c.t < hit.t; }).length > plan.hits;
			if (!over) {
				var key0 = function (i, j) { var k = 4 * (j * W + i); return leaf.data[k] * 256 + leaf.data[k + 1]; }, flat0 = true;
				for (var fy = -1; fy <= 1; fy++) for (var fx = -1; fx <= 1; fx++) if (key0(x + fx, y + fy) != key0(x, y)) flat0 = false;
				if (flat0) {
					var tw = dot(sub([0, 1, 2].map(function (c) { return ray.o[c] + hit.t * ray.d[c]; }), cam.position), f);
					var sh = cam.near + range * (depth.data[p] * 65536 + depth.data[p + 1] * 256 + depth.data[p + 2]) / 16777215;
					within = Math.max(within, Math.abs(sh - tw));
				}
				continue;
			}
			// past a full list: the shader's point is the twin's (gathered again, not the last group's stand-in), read off the
			// faces' edges as in the parts above (a 3 x 3 of one face)
			overflowed++;
			var key = function (i, j) { var k = 4 * (j * W + i); return leaf.data[k] * 256 + leaf.data[k + 1]; }, flat = true;
			for (var ey = -1; ey <= 1; ey++) for (var ex = -1; ex <= 1; ex++) if (key(x + ex, y + ey) != key(x, y)) flat = false;
			if (!flat) continue;
			compared++;
			var twin = dot(sub([0, 1, 2].map(function (c) { return ray.o[c] + hit.t * ray.d[c]; }), cam.position), f);
			var shader = cam.near + range * (depth.data[p] * 65536 + depth.data[p + 1] * 256 + depth.data[p + 2]) / 16777215;
			worst = Math.max(worst, Math.abs(shader - twin));
		}
		console.log('      the slot row: ' + seen + ' pixels where the twin meets the part, ' + overflowed + ' of them past more than ' + plan.hits + ' crossings; ' + background.length + ' show the background; the shader\'s depth past a full list within ' + worst.toFixed(5) + ' mm of the twin\'s at ' + compared + ' of them off the faces\' edges (' + within.toFixed(5) + ' mm at the rays within one list)');
		overflowed.should.be.above(20, 'rays that overflow the list');
		compared.should.be.above(10, 'pixels compared past a full list');
		// at this grazing angle (a slope of about 1 in 27 on the plate's top), the float32 point's error along the plate is
		// the error across it times 27: the rays within one list differ from the twin by up to 0.0012 mm here (measured), so
		// past a full list the shader is held to GRAZING_GAP, not to SHADER_GAP (which holds the parts above, seen squarely)
		worst.should.be.belowOrEqual(GRAZING_GAP);
		// and the reason holds: the rays within one list are held to the same bound at this angle
		within.should.be.belowOrEqual(GRAZING_GAP, 'the rays within one list at this angle');
		background.length.should.equal(0, 'pixels showing the background (x, y): ' + background.slice(0, 8).join('; '));
	});
	// The shelf by rays (#650, slice 6, XV-20): three pots of different shapes (a cup, a jug, an amphora: open, handled,
	// necked) laid out from their exact boxes as one tree, in islands, drawn by one program; framed on each pot in turn
	// beside that pot's built view mesh moved where the shelf puts it. Pixels where the rays show another pot (a neighbour
	// in the frame) are left out of both pictures; the rest is held to the same rule as a part (at most 1 % of the pot's
	// pixels differ, all within 2 px of an edge). The 12 and the 73 pots: tools/exact-view/shelf.cjs --coverage, on a real
	// GPU (RAYS_GPU=1 RAYS_SHELF_ALL=1 run this spec over all 73; SwiftShader took 9 minutes for 12).
	var POTTERY = 'editor/samples/ceramics/italy-by-period.graph.json';
	var SHELF_POTS = process.env.RAYS_SHELF_ALL === '1' ? null : ['EBA_cup', 'EBA_jug', 'EBA_amphora'];
	var shelfFew = function (options) {
		var doc = docOf(POTTERY), names = SHELF_POTS || Object.keys(doc.outputs);
		var all = new lib.Graph().previewTrees(doc), trees = {};
		names.forEach(function (n) { trees[n] = all[n]; });
		return { doc : doc, names : names, shelf : shelfSupport.shelfOf(trees, names, doc.view.shelf, options) };
	};
	it('on a shelf of ' + (SHELF_POTS ? 'three' : 'all 73') + ' pots, each pot framed alone differs from its built part on at most 1 % of its pixels, all within 2 px of an edge @slow', async function () {
		// (on SwiftShader: the program of three pots, then about 40 s a pot, its built part made at 0.001 mm)
		var f = shelfFew({ maxVectors : vectors - OWN, dataTexture : true }), plan = f.shelf.plan;
		this.timeout(budget(120000 + f.names.length * 80000));
		var u = await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')');
		u.drawn.should.be.true('the shelf\'s program is compiled and drawn');
		console.log('      the shelf of ' + f.names.length + ': ' + (plan.islands || []).length + ' islands, ' + (plan.texture ? 'its numbers in a data texture' : 'its numbers in uniforms') + ', ' + plan.glsl.length + ' characters of GLSL; on the canvas '
			+ u.drawnMs.toFixed(0) + ' ms after the plan, on ' + device);
		for (var k = 0; k < f.names.length; k++) {
			var name = f.names[k], m = f.shelf.layout.move[name], leaf = f.shelf.piece.indexOf(k);
			var exact = await exactOf({ name : name, file : POTTERY, output : name, chordal : 0.001 });
			for (var i = 0; i < exact.positions.length; i++) exact.positions[i] += m[i % 3];
			var cam = cameraFor(exact.positions);
			await page.value('window.rays.exact(' + JSON.stringify(exact) + ')');
			await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
			var rd = await image('rays', 'depth'), rn = await image('rays', 'normal'), rl = await image('rays', 'leaf'), ed = await image('exact', 'depth'), en = await image('exact', 'normal');
			// (each pot is one leaf: the leaf picture's first byte is the leaf plus one)
			var others = 0;
			for (var p = 0; p < W * H; p++) if (rl.data[4 * p + 3] > 0 && rl.data[4 * p] - 1 != leaf) { rd.data[4 * p + 3] = 0; ed.data[4 * p + 3] = 0; others++; }
			var r = compare(cam, { depth : rd, normal : rn }, { depth : ed, normal : en });
			console.log('      ' + name + ': ' + r.part + ' pixels, ' + r.differing + ' differ (' + (100 * r.differing / r.part).toFixed(3) + ' %), ' + r.offEdge + ' off the edges; ' + others + ' of other pots left out');
			r.part.should.be.above(15000, name);
			(r.differing / r.part).should.be.belowOrEqual(LIMIT, name);
			r.offEdge.should.equal(0, name + ': pixels off the edges (x, y, why, the built part\'s depth, the rays\'): ' + r.off.join('; '));
		}
	});

	// The same three pots framed whole (cameraFor over the shelf's box, 640 x 480, SwiftShader): the pots covered 8,228
	// pixels when measured (the log line prints it); SHELF_COVERED, 95 % of that, keeps the equality below read on the
	// pots and fails when a change of the camera or the layout leaves the frame mostly background.
	var SHELF_COVERED = 7800;
	it('the shelf\'s numbers read from a data texture give the picture they give from uniforms, pixel for pixel @slow', async function () {
		this.timeout(budget(300000));
		var a = shelfFew({ maxVectors : 1e6 }).shelf.plan, b = shelfFew({ maxVectors : 64, dataTexture : true }).shelf.plan;
		should(a.texture).not.be.true();
		b.texture.should.be.true();
		var cam = cameraFor([a.bounds.min[0], a.bounds.min[1], a.bounds.min[2], a.bounds.max[0], a.bounds.max[1], a.bounds.max[2]]);
		var shots = [];
		for (var plan of [a, b]) {
			(await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')')).drawn.should.be.true();
			await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
			shots.push(await image('rays', 'depth'));
		}
		var covered = 0, differ = 0;
		for (var i = 0; i < W * H; i++) {
			if (shots[0].data[4 * i + 3] > 0) covered++;
			for (var c = 0; c < 4; c++) if (shots[0].data[4 * i + c] != shots[1].data[4 * i + c]) { differ++; break; }
		}
		console.log('      the shelf of three from uniforms and from a texture: ' + covered + ' pixels covered, ' + differ + ' differ');
		covered.should.be.above(SHELF_COVERED);
		differ.should.equal(0);
	});

	it('each pot\'s volume by 480 x 480 rays on the GPU over its own island is within 0.2 % of Pappus\'s theorem on its meridian, on the shelf of three @slow', async function () {
		this.timeout(budget(300000));
		var f = shelfFew({ maxVectors : vectors - OWN, dataTexture : true }), plan = f.shelf.plan;
		var r = await page.value('window.rays.volumes(' + JSON.stringify(rawOf(plan)) + ',' + VOLUME_N + ',' + JSON.stringify(plan.islands.map(function (g) { return g.box; })) + ')');
		var worst = 0;
		plan.islands.forEach(function (g, i) {
			g.leaves.length.should.equal(1, 'one pot an island');
			var leaf = f.shelf.tree.leaves[g.leaves[0]], name = f.names[f.shelf.piece[g.leaves[0]]], exact = shelfSupport.pappus(leaf.shape);
			should.exist(r.volumes[i], name + ': the device measured a volume');
			var off = r.volumes[i] / exact - 1;
			worst = Math.max(worst, Math.abs(off));
			Math.abs(off).should.be.below(VOLUME_LIMIT, name + ': ' + r.volumes[i] + ' by rays, ' + exact + ' by Pappus');
		});
		console.log('      ' + plan.islands.length + ' pots: the worst volume by rays ' + (100 * worst).toFixed(4) + ' % off Pappus; all measured in ' + r.ms.toFixed(0) + ' ms (SwiftShader)');
	});
});
