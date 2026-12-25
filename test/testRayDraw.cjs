// gate:fast draws: packages/draw-three/ src/model/Canonical.ts src/model/RayPlans.ts src/model/PreviewPlans.ts src/model/Model.ts src/model/CanonicalRegion.ts src/model/CanonicalPolyhedron.ts src/model/RayRoots.ts src/model/CanonicalRevolution.ts src/solid/Lathe.ts src/solid/primitives/Catalog.ts test/support/chrome.cjs test/support/rayDraw.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');
var draw = require('./support/rayDraw.cjs');

// The exact view by rays in the browser (#650, slice 2; XV-07): a part's operands drawn by `createRayView` (one ray per
// pixel against their formulas, WebGL 2, in headless Chrome on SwiftShader, the gate's device) beside the built part's view
// mesh drawn by the GPU preview's pass, from the same camera. The pictures compared are data pictures (the depth and the
// outward normal of each pixel), so that what is counted is geometry, not shading. Timings are printed and not judged:
// SwiftShader is a CPU, not the owner's GPU (the editor draws the mesh there, the next slice's fallback).

var ROOT = draw.ROOT, W = draw.W, H = draw.H;
// (the comparison's thresholds, the camera, the built part's mesh and the plan's form for the page: test/support/rayDraw.cjs)
var DEPTH = draw.DEPTH, ANGLE = draw.ANGLE, LIMIT = draw.LIMIT, OWN = draw.OWN;
var arr = draw.arr, rawOf = draw.rawOf, docOf = draw.docOf, partDoc = draw.partDoc, exactOf = draw.exactOf, cameraFor = draw.cameraFor, compare = draw.compare, image = null;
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
// XV-06 holds the first crossing to 0.05 mm of the exact boundary. testRayPlans.cjs proves it for the TypeScript twin, in
// float64 (its largest gap among the rays it keeps is 0.046 mm, on the batten bracket at rw2); the shader computes in
// float32. So the shader's depth is held to the twin's for the same rays within SHADER_GAP, 0.001 mm: the twin's largest
// gap plus it stays under 0.05 mm. Read at every STRIDE-th pixel off the edges (the pixel and its neighbours FLAT px
// round name one face, so the same face is seen by both).
var SHADER_GAP = 0.001, STRIDE = 3, FLAT = 2;
/** The page's camera's vertical field of view, in degrees (packages/draw-three/test/rays.ts). */
var FOV_DEGREES = 35;

var dir, browser, page, vectors, device;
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
		var pageUrl = pages.bundle('rays.ts', dir, 'rays', { width : W, height : 2 * H, background : '#fff' }, { RAY_WORKER_SOURCE : 'rayWorker.ts' });
		// (RAYS_GPU=1: the device's own GPU, for tools/exact-view/shelf.cjs --coverage; the gate draws on SwiftShader)
		browser = await chrome.chrome(process.env.RAYS_GPU === '1' ? ['--enable-gpu'] : undefined);
		page = await chrome.page(browser, pageUrl);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : 2 * H, deviceScaleFactor : 1, mobile : false });
		// (RAYS_WORKER=1: every spec on the ray view drawn in a worker, as the editor draws it since #650 slice 7b)
		vectors = await page.value('window.rays.make(' + W + ',' + H + ',' + (process.env.RAYS_WORKER === '1') + ')');
		vectors.should.be.aboveOrEqual(224);
		console.log('      the device takes ' + vectors + ' uniform vectors in a fragment shader');
		device = await page.value('window.rays.renderer()');
		image = draw.imageOf(page);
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

	// Slice 7b's levers (#650): the leaves a ray's line cannot meet are skipped, a point outside a leaf's box is out of it,
	// and, in the plan's faster program (`RayPlan.fast`), the roots are solved by a solver written for their degree. None
	// may change a pixel: the depth, normal, leaf and shaded pictures with them, by the first program and by the faster
	// one, are the reference plan's (RayPlanOptions.reference, without them), byte for byte, from a
	// camera framing the plan's box. Booleans of extrusions, cylinders and a revolution, and a revolution alone (the solver
	// of degree 6, with no culling: one leaf).
	var LEVERS = [ { name : 'the TV support', file : 'editor/samples/support-tv-vivatech.graph.json', output : 'support' },
		{ name : 'the six windows one by one', file : 'test/fixtures/507/D-six-windows.graph.json', output : 'one-by-one-6' },
		{ name : 'the 507 flywheel', file : 'test/fixtures/507/A-pin-overhanging-window.graph.json', output : 'flywheel' },
		{ name : 'the pottery\'s krater', file : 'editor/samples/ceramics/italy-by-period.graph.json', output : 'EIA2_krater' } ];
	LEVERS.forEach(function (part) {
		it('on ' + part.name + ', the pictures with slice 7b\'s levers are the reference plan\'s, byte for byte @slow', async function () {
			var tree = new lib.Graph().previewTree(partDoc(part), { output : part.output });
			var fast = lib.RayPlans.plan(tree, { maxVectors : vectors - OWN }), ref = lib.RayPlans.plan(tree, { maxVectors : vectors - OWN, reference : true });
			should(fast.unsupported).equal(undefined);
			should(ref.unsupported).equal(undefined);
			(tree.leaves.length > 1).should.equal(fast.boxAt != null, 'a plan of several leaves culls');
			var b = fast.bounds, corners = [];
			for (var c = 0; c < 8; c++) corners.push(c & 1 ? b.max[0] : b.min[0], c & 2 ? b.max[1] : b.min[1], c & 4 ? b.max[2] : b.min[2]);
			var cam = cameraFor(corners), shots = async function (plan) {
				(await page.value('window.rays.update(' + JSON.stringify(rawOf(plan)) + ')')).drawn.should.be.true();
				await page.value('window.rays.camera(' + JSON.stringify(cam) + ')');
				var out = {};
				for (var k of ['depth', 'normal', 'leaf', 'shaded']) out[k] = await image('rays', k);
				return out;
			};
			// (each has a faster program, `fast`, its solver written for its degrees: drawn on its own)
			fast.fast.should.be.a.String();
			var r = await shots(ref), covered = 0, programs = [['first', fast]].concat(fast.fast != null ? [['faster', Object.assign({}, fast, { key : fast.key + ' fast', glsl : fast.fast })]] : []);
			for (var i = 3; i < r.depth.data.length; i += 4) if (r.depth.data[i] > 0) covered++;
			covered.should.be.above(15000);
			for (var pr of programs) {
				var a = await shots(pr[1]), differ = {};
				['depth', 'normal', 'leaf', 'shaded'].forEach(function (k) {
					var n = 0;
					for (var p = 0; p < r[k].data.length; p += 4) if ([0, 1, 2, 3].some(function (q) { return a[k].data[p + q] != r[k].data[p + q]; })) n++;
					differ[k] = n;
				});
				console.log('      ' + part.name + ': ' + covered + ' pixels covered; pixels that differ with the levers, ' + pr[0] + ' program, ' + JSON.stringify(differ));
				differ.should.eql({ depth : 0, normal : 0, leaf : 0, shaded : 0 });
			}
		});
	});

	// Slice 7b (#650): a plan draws its first program at once, then the view compiles its faster one in the background and
	// swaps it in. The first picture waits for no other compile; the two pictures are the same bytes; a
	// frame is timed only on the program kept; and a second open of the plan, after another, draws the kept program at once
	it('draws a plan\'s first program at once, swaps its faster one in with the same bytes, times frames on the program kept, and opens it again on that program @slow', async function () {
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg')), { maxVectors : vectors - OWN }), plate = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('snubCube')), { maxVectors : vectors - OWN });
		egg.fast.should.be.a.String();
		should(plate.fast).equal(undefined);
		await page.value('window.rays.camera(' + JSON.stringify(cameraFor([egg.bounds.min[0], egg.bounds.min[1], egg.bounds.min[2], egg.bounds.max[0], egg.bounds.max[1], egg.bounds.max[2]])) + ')');
		var raw = Object.assign(rawOf(egg), { fast : egg.fast });
		var u = await page.value('window.rays.upgrade(' + JSON.stringify(raw) + ',' + JSON.stringify(rawOf(plate)) + ',"int raySolve6(")');
		console.log('      the egg: ' + JSON.stringify(u));
		u.drawn.should.be.true();
		u.drawnBeforeFast.should.be.true('the first picture is drawn before the faster program is handed to WebGL');
		u.keepingAtFirst.should.be.false('the first program is not the one kept');
		u.kept.should.be.true();
		u.keeping.should.be.true();
		u.covered.should.be.above(5000);
		u.differ.should.equal(0, 'the first and the faster program draw the same bytes');
		u.frame.should.be.a.Number();
		u.otherDrawn.should.be.true();
		u.againDrawn.should.be.true();
		u.keepingAgain.should.be.true('opened again: the program kept, at once');
		u.againFirst.should.equal(0, 'opened again: no shader of the first program');
		u.againFast.should.be.belowOrEqual(u.fastShaders, 'opened again: the faster program\'s shaders at most as many as the first open\'s');
	});

	// the egg's plan with shader texts and a key of its own (a comment): a program an earlier spec compiled is not compiled
	// again, nor its faster program kept already, which would hide the compile these specs count
	var freshEgg = function (egg, tag) {
		var mark = '\n// ' + tag + '\n';
		return Object.assign(rawOf(egg), { key : egg.key + ' ' + tag, glsl : egg.glsl + mark, fast : egg.fast + mark });
	};
	// Slice 7b (#650, review): another tree given while a plan waits to compile its faster program: that faster program is
	// not compiled while the other tree's first program compiles (the first picture waits for no other compile), nor after
	it('compiles no faster program of a plan left for another tree while that tree\'s first program compiles @slow', async function () {
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg')), { maxVectors : vectors - OWN }), cube = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('snubCube')), { maxVectors : vectors - OWN });
		await page.value('window.rays.camera(' + JSON.stringify(cameraFor([egg.bounds.min[0], egg.bounds.min[1], egg.bounds.min[2], egg.bounds.max[0], egg.bounds.max[1], egg.bounds.max[2]])) + ')');
		var raw = freshEgg(egg, 'superseded'), other = rawOf(cube);
		var u = await page.value('window.rays.supersededUpgrade(' + JSON.stringify(raw) + ',' + JSON.stringify(other) + ',"int raySolve6(")');
		console.log('      the egg, then the snub cube: ' + JSON.stringify(u));
		u.drawn.should.be.true();
		u.otherDrawn.should.be.true();
		u.otherMs.should.be.above(1500, 'the other tree\'s compile outlasts the rest the faster program waits for (RAY_SWAP_IDLE_MS)');
		u.during.should.equal(0, 'no shader of the egg\'s faster program while the snub cube\'s first program compiles');
	});

	// The same, the drag coming back (review of finding 3): the egg, the cube, the egg again before the cube is drawn; the
	// egg's faster program is still asked and kept once the input rests, not left on the first program for good
	it('a plan given again before the other tree is drawn still gets its faster program kept @slow', async function () {
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg')), { maxVectors : vectors - OWN }), cube = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('snubCube')), { maxVectors : vectors - OWN });
		await page.value('window.rays.camera(' + JSON.stringify(cameraFor([egg.bounds.min[0], egg.bounds.min[1], egg.bounds.min[2], egg.bounds.max[0], egg.bounds.max[1], egg.bounds.max[2]])) + ')');
		var u = await page.value('window.rays.returnedUpgrade(' + JSON.stringify(freshEgg(egg, 'returned')) + ',' + JSON.stringify(rawOf(cube)) + ',"int raySolve6(")');
		console.log('      the egg, the cube, the egg again: ' + JSON.stringify(u));
		u.drawn.should.be.true();
		u.kept.should.be.true('the egg\'s faster program is kept');
		u.keeping.should.be.true();
		u.fast.should.be.above(0, 'its shaders handed to WebGL');
	});

	// Slice 7c (#650): one generic program (nurbs-ts RayPlans.GENERIC) draws every part's first picture, reading the part's
	// tree, rows and values from a texture, so that no first picture waits on a compile; the part's own program takes over.
	// Its pictures must be the own program's, byte for byte: on a second view made with it (`makeGeneric`), each part is
	// drawn by the generic program (role `front`) and by its own program (role `back`: its faster one where it has one),
	// from a camera framing the plan's box, and its depth, normal, leaf and shaded pictures compared. A kind of leaf each,
	// Booleans of several, and a part dressed in looks with a glaze, a grain, a band and a motif (the generic program is
	// compiled for every look feature; the own program for the part's)
	var genericRawOf = draw.genericRawOf, generic = null;
	var withGeneric = async function () {
		if (generic == null) {
			generic = await page.value('window.rays.makeGeneric(' + W + ',' + H + ',' + JSON.stringify(lib.RayPlans.GENERIC) + ',' + lib.RayPlans.GENERIC_WIDTH + ')');
			console.log('      the generic program compiled and drawn once in ' + generic.ms.toFixed(0) + ' ms on ' + device);
		}
		generic.ok.should.be.true('the generic program compiles and draws');
	};
	var boxCamera = function (b) {
		var corners = [];
		for (var c = 0; c < 8; c++) corners.push(c & 1 ? b.max[0] : b.min[0], c & 2 ? b.max[1] : b.min[1], c & 4 ? b.max[2] : b.min[2]);
		return cameraFor(corners);
	};
	var bytesOf = function (b64) { return new Uint8Array(Buffer.from(b64, 'base64')); };
	// the pixels of two pictures that differ in any byte, and the pixels the first covers (alpha past 0)
	var differing = function (a, b) {
		var x = bytesOf(a), y = bytesOf(b), n = 0, covered = 0;
		x.length.should.equal(y.length);
		for (var p = 0; p < x.length; p += 4) {
			if (x[p + 3] > 0) covered++;
			if (x[p] != y[p] || x[p + 1] != y[p + 1] || x[p + 2] != y[p + 2] || x[p + 3] != y[p + 3]) n++;
		}
		return { n : n, covered : covered };
	};
	// the krater dressed: a glazed, grainy body on half its faces, a smooth bare one (roughness 0.02, under three's floor)
	// on the others, a band and a vine frieze over all
	var dressed = function (plan) {
		var names = [].concat.apply([], plan.faces).filter(function (n) { return n != ''; }), half = Math.ceil(names.length / 2);
		return { looks : [
			{ id : 'glaze', kind : 'material', values : { color : '#1d4e5f', roughness : 0.1, metalness : 0.3, clearcoat : 1, grain : 0.06 }, faces : names.slice(0, half) },
			{ id : 'bare', kind : 'material', values : { color : '#9c7b62', roughness : 0.02, metalness : 0, clearcoat : 0, grain : 0 }, faces : names.slice(half) },
			{ id : 'band', kind : 'band', values : { color : '#c9a227', from : 0.1, to : 0.2 }, faces : names },
			{ id : 'vine', kind : 'motif', values : { motif : 'vine', color : '#2e5e1e', from : 0.4, to : 0.7, count : 6 }, faces : names } ], box : plan.bounds };
	};
	var KRATER = { file : 'test/fixtures/samples/ceramics/italy-by-period.graph.json', output : 'EIA2_krater' };
	var GENERIC_PARTS = [
		{ name : 'the wall bracket (boxes, cylinders)', file : BRACKET },
		{ name : 'the batten bracket at rw2 (a prism, cylinders, cones)', file : HOLES, output : 'rw2' },
		{ name : 'the sketched plate (an extrusion)', file : 'test/fixtures/samples/sketched-plate.graph.json' },
		{ name : 'the catalogue\'s rounded polygon prism (a prism)', doc : primitive('rounded polygon prism') },
		{ name : 'the catalogue\'s snub cube (a polyhedron)', doc : primitive('snubCube') },
		{ name : 'the pottery\'s krater (a revolution)', file : KRATER.file, output : KRATER.output },
		{ name : 'the catalogue\'s egg (a revolution of rational arcs)', doc : primitive('egg') },
		{ name : 'a pipe bent through four points (a tube)', doc : { version : 1, features : { p : { type : 'pipe', through : [[0, 0, 0], [20, 0, 10], [30, 15, 30], [10, 30, 40]], radius : 5 } }, output : 'p' } },
		{ name : 'the TV support', file : 'test/fixtures/samples/rays/support-tv-vivatech.graph.json', output : 'support' },
		{ name : 'the six windows one by one', file : 'test/fixtures/507/D-six-windows.graph.json', output : 'one-by-one-6' },
		{ name : 'the 507 flywheel', file : 'test/fixtures/507/A-pin-overhanging-window.graph.json', output : 'flywheel' },
		{ name : 'the pottery\'s krater dressed in looks', file : KRATER.file, output : KRATER.output, dressed : true },
	];
	var OUTPUTS = ['depth', 'normal', 'leaf', 'shaded'];
	GENERIC_PARTS.forEach(function (part, pi) {
		it('on ' + part.name + ', the generic program draws the part\'s own program\'s pictures, byte for byte, with no shader handed to WebGL for its first picture @slow', async function () {
			await withGeneric();
			var tree = new lib.Graph().previewTree(part.doc || partDoc(part), part.output == null ? {} : { output : part.output });
			var plan = lib.RayPlans.plan(tree, { maxVectors : vectors - OWN });
			should(plan.unsupported).equal(undefined);
			plan.code.should.be.instanceOf(Float32Array);
			var cam = boxCamera(plan.bounds), looks = part.dressed ? ',' + JSON.stringify(dressed(plan)) : '';
			var g = await page.value('window.rays.genericPictures(' + JSON.stringify(genericRawOf(plan, 'generic ' + pi)) + ',"front",' + JSON.stringify(cam) + ',' + JSON.stringify(OUTPUTS) + looks + ')');
			var o = await page.value('window.rays.genericPictures(' + JSON.stringify(genericRawOf(plan, 'own ' + pi)) + ',"back",' + JSON.stringify(cam) + ',' + JSON.stringify(OUTPUTS) + looks + ')');
			g.drawn.should.be.true();
			g.generic.should.be.true('the first picture is the generic program\'s');
			g.compiled.should.equal(0, 'no ray shader handed to WebGL between the plan and its first picture');
			o.drawn.should.be.true();
			o.generic.should.be.false('then the part\'s own program');
			o.keeping.should.be.true('which the view keeps');
			o.compiled.should.be.above(0);
			var differ = {}, covered = 0;
			OUTPUTS.forEach(function (k) { var d = differing(o.pictures[k], g.pictures[k]); differ[k] = d.n; if (k == 'depth') covered = d.covered; });
			console.log('      ' + part.name + ': ' + covered + ' pixels covered; pixels that differ between the generic and the own program ' + JSON.stringify(differ));
			covered.should.be.above(5000);
			differ.should.eql({ depth : 0, normal : 0, leaf : 0, shaded : 0 });
		});
	});

	// A drag back to a tree (#650 slice 7c): the part's own program, put aside while the generic program draws another
	// tree, draws its tree again with no compile, and is kept
	it('a view made with the generic program draws a tree it left by the program it kept aside, with no compile and the same bytes @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg'), {}), { maxVectors : vectors - OWN });
		var bracket = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : vectors - OWN });
		var r = await page.value('window.rays.genericReturn(' + JSON.stringify(genericRawOf(egg, 'return ' + Date.now())) + ',' + JSON.stringify(genericRawOf(bracket, 'return ' + Date.now())) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ')');
		console.log('      back to the egg: ' + JSON.stringify(r));
		r.kept.should.be.true('the egg kept on its own program');
		r.other.should.be.true();
		r.otherGeneric.should.be.true('the bracket drawn by the generic program');
		r.drawn.should.be.true();
		r.compiled.should.equal(0, 'no ray shader handed to WebGL for the egg the second time');
		r.generic.should.be.false('drawn by its own program');
		r.keeping.should.be.true('which is kept');
		r.same.should.be.true('the same picture, byte for byte');
	});

	// another tree given and the first given again in the same turn: the generic program on screen for the first is not let
	// go with the other tree's plan, which shared it
	it('a view made with the generic program, given another tree and the first again in one turn, still draws the first by it, with the same bytes @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg'), {}), { maxVectors : vectors - OWN });
		var bracket = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : vectors - OWN });
		var r = await page.value('window.rays.genericBackInTurn(' + JSON.stringify(genericRawOf(egg, 'turn ' + Date.now())) + ',' + JSON.stringify(genericRawOf(bracket, 'turn ' + Date.now())) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ')');
		console.log('      the bracket and the egg again in one turn: ' + JSON.stringify(r));
		r.drawn.should.be.true();
		r.generic.should.be.true('drawn by the generic program');
		r.same.should.be.true('the same picture, byte for byte');
	});

	// the part's own program swapped in over the generic program's picture is kept only once the GPU has finished its own
	// first picture (a review's finding on #718): with the GPU's fences held, the view does not say it keeps it
	it('a view made with the generic program keeps a part\'s own program only once the GPU has finished its first picture @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg'), {}), { maxVectors : vectors - OWN });
		var r = await page.value('window.rays.genericSwapKeeping(' + JSON.stringify(genericRawOf(egg, 'swap ' + Date.now())) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ')');
		console.log('      the own program swapped in: ' + JSON.stringify(r));
		r.swapped.should.be.true('its own program swapped in');
		r.during.should.be.false('not kept while its first picture is not finished');
		r.kept.should.be.true('kept once it is');
		r.after.should.be.true();
	});

	// the same, then kept: the first tree's own program, whose compile was dropped when the other tree was given, is asked
	// again when the first comes back before the other is shown, and the part is kept on it (a review's finding on #718)
	it('a view made with the generic program, given another tree and the first again in one turn, is then kept on the first\'s own program, with the same bytes @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg'), {}), { maxVectors : vectors - OWN });
		var bracket = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : vectors - OWN });
		var r = await page.value('window.rays.genericBackKept(' + JSON.stringify(genericRawOf(egg, 'kept ' + Date.now())) + ',' + JSON.stringify(genericRawOf(bracket, 'kept ' + Date.now())) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ')');
		console.log('      the bracket and the egg again in one turn, then kept: ' + JSON.stringify(r));
		r.drawn.should.be.true();
		r.held.should.be.true('drawn by the generic program while its own compiles');
		r.kept.should.be.true('kept on its own program');
		r.keeping.should.be.true();
		r.generic.should.be.false('drawn by its own program');
		r.same.should.be.true('the same picture, byte for byte');
	});

	// a tree whose program did not compile, given while the generic program's plan of another tree is pending: the generic
	// program, kept for the next part, is not released with that plan (it would be compiled again, and draw nothing meanwhile)
	it('a view made with the generic program, given a tree whose program failed while its plan of another tree is pending, keeps the generic program, with no compile @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg'), {}), { maxVectors : vectors - OWN });
		var bracket = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : vectors - OWN });
		var broken = rawOf(bracket);
		broken.key = 'broken pending ' + Date.now();
		broken.glsl = broken.glsl.replace('void rayTrace( vec3 o, vec3 d ) {', 'void rayTrace( vec3 o, vec3 d ) { this is not GLSL;');
		var r = await page.value('window.rays.genericFailedPending(' + JSON.stringify(genericRawOf(egg, 'failed ' + Date.now())) + ',' + JSON.stringify(genericRawOf(bracket, 'failed ' + Date.now())) + ',' + JSON.stringify(broken) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ')');
		console.log('      the bracket, the broken plan and the egg again in one turn, then the bracket: ' + JSON.stringify(r));
		r.brokenDrawn.should.be.false('the broken plan is not drawn');
		r.failed.should.be.true('and its failure is said');
		r.drawn.should.be.true();
		r.generic.should.be.true('the bracket then drawn by the generic program');
		r.compiledGeneric.should.equal(0, 'the generic program not compiled again');
	});

	// the volume by rays: the generic program's volume program (drawn while it draws the part) measures the part's own
	// volume program's number, to the last bit
	[ { name : 'the TV support', file : 'test/fixtures/samples/rays/support-tv-vivatech.graph.json', output : 'support' }, { name : 'the pottery\'s krater', file : KRATER.file, output : KRATER.output } ].forEach(function (part, pi) {
		it('on ' + part.name + ', the volume by the generic program\'s rays is the part\'s own program\'s, to the last bit @slow', async function () {
			await withGeneric();
			var plan = lib.RayPlans.plan(new lib.Graph().previewTree(partDoc(part), { output : part.output }), { maxVectors : vectors - OWN });
			var g = await page.value('window.rays.genericVolume(' + JSON.stringify(genericRawOf(plan, 'volume generic ' + pi)) + ',"front",' + VOLUME_N + ')');
			var o = await page.value('window.rays.genericVolume(' + JSON.stringify(genericRawOf(plan, 'volume own ' + pi)) + ',"back",' + VOLUME_N + ')');
			console.log('      ' + part.name + ': the generic program\'s volume ' + JSON.stringify(g.volume) + ', the own program\'s ' + JSON.stringify(o.volume));
			g.generic.should.be.true();
			o.generic.should.be.false();
			should(g.volume).not.equal(null);
			g.volume.volume.should.be.above(0);
			g.volume.should.eql(o.volume);
		});
	});

	// a view alone made with the generic program (the page path, or one worker): a new part's first picture is the generic
	// program's, with no shader handed to WebGL before it; then its own program is compiled, swapped in with the same bytes,
	// kept, and a frame is timed on it
	it('a view made with the generic program draws a new part\'s first picture by it, with no compile, then swaps the part\'s own program in with the same bytes and keeps it @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg')), { maxVectors : vectors - OWN });
		var u = await page.value('window.rays.genericWhole(' + JSON.stringify(genericRawOf(egg, 'whole')) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ')');
		console.log('      the egg: shaders before its first picture ' + u.compiledFirst + ', by its kept program ' + u.compiledKept + '; frame ' + u.frame);
		u.drawn.should.be.true();
		u.compiledFirst.should.equal(0, 'no ray shader before the first picture');
		u.genericFirst.should.be.true('the first picture is the generic program\'s');
		u.keepingFirst.should.be.false('which is not the program kept');
		u.kept.should.be.true();
		u.genericKept.should.be.false('the program kept is the part\'s own');
		u.keeping.should.be.true();
		u.compiledKept.should.be.above(0, 'the part\'s own program compiled after the first picture');
		differing(u.first.depth, u.then.depth).n.should.equal(0, 'the swap shows nothing: the same depth bytes');
		differing(u.first.shaded, u.then.shaded).n.should.equal(0, 'and the same shaded bytes');
		u.frame.should.be.a.Number();
	});

	// a view alone made with the generic program, during a drag: a new tree is drawn at once by the generic program, and its
	// first program is compiled at once and takes its place while the drag goes on, with the same bytes, as slice 7b
	// compiles a new tree's first program at once (the drag is not left on the generic program until it rests)
	it('a view made with the generic program, during a drag, has a new tree\'s own program compiled at once and swapped in before the drag ends, with the same bytes @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg')), { maxVectors : vectors - OWN });
		// (how long the drag waits for the egg's own program: its compile on SwiftShader, well within)
		var DRAG_WAIT_MS = 240000;
		// (the egg dressed, its programs' keys carrying their looks; during the drag, the bracket, and back to the egg)
		var bracket = lib.RayPlans.plan(new lib.Graph().previewTree(docOf(BRACKET), {}), { maxVectors : vectors - OWN });
		var u = await page.value('window.rays.genericDrag(' + JSON.stringify(genericRawOf(egg, 'drag ' + Date.now())) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ',' + DRAG_WAIT_MS + ',' + JSON.stringify(genericRawOf(bracket, 'drag ' + Date.now())) + ')');
		console.log('      the egg during a drag: generic first ' + u.genericFirst + ', its own program in ' + u.waited.toFixed(0) + ' ms (' + u.own + '), shaders ' + u.compiled);
		u.drawn.should.be.true();
		u.genericFirst.should.be.true('the first picture is the generic program\'s');
		u.own.should.be.true('the part\'s own program swapped in while the drag goes on');
		u.compiled.should.be.above(0);
		differing(u.first, u.then).n.should.equal(0, 'the same shaded bytes');
		console.log('      the bracket then the egg again: ' + JSON.stringify(u.returned));
		console.log('      its volume during the drag ' + u.dragVolume + ' (volume programs compiled ' + u.dragVolumes + '), at rest ' + u.restVolume + ' (' + u.restVolumes + ')');
		// back to the egg before its faster program was compiled: drawn by its first program put aside, with no compile,
		// and its faster program still asked once the drag has ended
		u.returned.otherGeneric.should.be.true('the bracket drawn by the generic program');
		u.returned.compiled.should.equal(0, 'no shader handed to WebGL for the egg the second time');
		u.returned.generic.should.be.false('the egg drawn again by its first program');
		u.returned.keeping.should.be.false('which is not the one kept yet');
		u.kept.should.be.true('its faster program kept once the drag has ended');
		// the volume asked during the drag: measured by the generic program's volume program, already compiled, not by a
		// volume program compiled then (a program's first draw holds the GPU process's main thread, which the picture on
		// screen waits for too); at rest by its own, compiled then, with the same number to the last bit
		u.dragVolume.should.be.a.Number().and.above(0);
		u.dragVolumes.should.equal(0, 'no volume program compiled for a volume asked during the drag');
		u.restVolumes.should.equal(1, 'its own volume program compiled at rest');
		u.restVolume.should.equal(u.dragVolume, 'the same volume, to the last bit');
	});

	// A render asked when nothing changed draws nothing (#650 slice 7c): a new tree's picture is drawn as its program is
	// swapped in, and the render asked behind it drew it again, holding the next value on the GPU and the worker's thread
	it('a view draws no picture for a render asked with nothing changed since its last whole picture (the same camera and size given again), and one after a camera change @slow', async function () {
		await withGeneric();
		var egg = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('egg')), { maxVectors : vectors - OWN });
		var u = await page.value('window.rays.genericRedraw(' + JSON.stringify(genericRawOf(egg, 'redraw ' + Date.now())) + ',' + JSON.stringify(boxCamera(egg.bounds)) + ')');
		console.log('      a render with nothing changed: ' + u.afterSame + ' pictures; after a camera change: ' + u.afterCamera);
		u.drawn.should.be.true();
		u.afterSame.should.equal(0, 'no picture drawn again for the same view');
		u.afterCamera.should.equal(1, 'one picture after the camera moved');
	});

	// Auto's measure (#650 slice 7, editor/auto.ts): a picture drawn offscreen and timed to the GPU's fence. On SwiftShader
	// the GPU is the processor, so a frame's time grows with its pixels; 16 times the pixels must take at least
	// FRAME_RATIO times as long (the medians of FRAMES frames each, against a frame's fixed costs)
	var FRAMES = 5, FRAME_RATIO = 2;
	// An SVG motif read after the part's first picture is painted in the motifs' atlas with no new layout (its version the
	// same): the next render draws it, though nothing else changed since that picture (a view on the page, whose SVG reads
	// the spec holds; in a worker, the same view reads them through the page)
	it('a view draws the picture again at the next render once an SVG motif read late is painted, and not before @slow', async function () {
		var box = lib.RayPlans.plan(new lib.Graph().previewTree(primitive('box')), { maxVectors : vectors - OWN });
		var u = await page.value('window.rays.motifLate(' + JSON.stringify(rawOf(box)) + ',' + JSON.stringify(boxCamera(box.bounds)) + ',' + JSON.stringify('M 10 90 L 50 10 L 90 90 Z') + ',' + W + ',' + H + ')');
		console.log('      a render before the motif is read: ' + u.idle + ' pictures; once it is painted: ' + u.read);
		u.drawn.should.be.true();
		u.idle.should.equal(0, 'no picture drawn again before the motif is read');
		u.read.should.equal(1, 'one picture once it is painted in the atlas');
	});

	it('times the latest plan\'s picture offscreen to the GPU\'s fence: positive, growing with its pixels, none with no plan @slow', async function () {
		(await page.value('window.rays.frameTimeUnplanned()')).should.equal('superseded', 'no program: no frame, to be asked again');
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

	// Slice 7b (#650): the volume is drawn once the GPU has finished the picture before it. Sent right behind it, a driver
	// may run the two as one batch, and the picture is seen only once the volume is done too (the vine column in a worker:
	// a picture's fence and its volume's ended together, 15 to 50 ms late). Its value is the same.
	it('draws a part\'s volume only once the GPU has finished the picture before it, and measures the same volume @slow', async function () {
		var plan = stack();
		var r = await page.value('window.rays.volumeAfterPicture(' + JSON.stringify(rawOf(plan)) + ',' + VOLUME_N + ')');
		should.exist(r.first, 'the device measured a volume');
		r.after.length.should.be.above(0, 'the volume drawn');
		r.after.forEach(function (done, i) { done.should.be.true('the volume\'s draw ' + i + ' waited for the picture\'s fence'); });
		r.again.volume.should.equal(r.first.volume, 'the same rays give the same volume');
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
});
