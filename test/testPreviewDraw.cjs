// gate:fast draws: packages/draw-three/ src/model/Canonical.ts src/model/PreviewPlans.ts src/model/Model.ts scripts/check-page/png.mjs test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');

// The GPU preview in the browser (#497): the batten bracket fixture's operands drawn by the ray caster the editor uses
// (`createRayPreview`, from `PreviewPlans.plan` with `trace`: every operand from its formula, with no mesh; WebGL 2, in
// headless Chrome on SwiftShader) beside the exact part's view mesh drawn by `createPreview`, from the same camera, at 5
// settings. The pictures compared are data pictures (the depth and the outward normal of each pixel), so that what is
// counted is geometry, not shading. Timings are printed and not judged: SwiftShader is a CPU, not the owner's GPU.
// (The bracket's countersinks are revolutions, which have no display mesh: the mesh-drawn preview has no plan for it.)

var ROOT = path.join(__dirname, '..');
var W = 800, H = 600;
var HOLES = 'test/fixtures/batten-bracket-holes.graph.json';
var SETTINGS = ['t2', 't5', 't8', 'rw2', 'L60'];
// A pixel differs when one picture covers it and the other does not, when its depths are more than DEPTH apart, or its
// normals more than ANGLE apart. DEPTH, 0.1 mm: the preview's surfaces are the formulas' (in float32), the exact part's
// view mesh is within 0.01 mm of its surfaces, seen at up to 84 degrees from the normal (0.01 / cos 84 = 0.1); the part's
// depth spans about 100 mm, so 0.1 is a thousandth of it. ANGLE, 10 degrees: the view mesh's normals are interpolated
// over its triangles, a few degrees off the surface's on the bores and the rounded corners.
var DEPTH = 0.1, ANGLE = 10;
// The share of the part's pixels that may differ: the issue's 0.5 %.
var LIMIT = 0.005;
// An edge of the exact picture: a pixel one of whose 8 neighbours is not covered as it is (the outline), or faces more
// than CREASE degrees another way (an edge between two faces).
var CREASE = 20;

var png, dir, browser, page, pageUrl;
// The spec's page: the drawing package's preview page (`window.preview`: views drawn by `createPreview`, for the exact
// part's mesh), and beside it `window.ray`, the same calls for views drawn by `createRayPreview` (the preview).
var RAY_PAGE = [
	'import "./preview.ts";',
	'import { createRayPreview } from "../src/index.js";',
	'const views = {};',
	'window.ray = {',
	'	make(name, width, height, dim) {',
	'		const canvas = document.createElement("canvas");',
	'		canvas.style.width = width + "px"; canvas.style.height = height + "px"; canvas.style.display = "block";',
	'		document.getElementById("host").appendChild(canvas);',
	'		const v = createRayPreview(canvas, { maxPixelRatio : 1, fov : 35, color : "#8fa7bf", background : "#ffffff", dim : dim });',
	'		v.size(width, height);',
	'		views[name] = v;',
	'		return v.uniformVectors();',
	'	},',
	'	update(name, raw) {',
	'		const v = views[name], t0 = performance.now();',
	'		const cost = v.update({ key : raw.key, glsl : raw.glsl, trace : raw.trace, rows : new Float32Array(raw.rows), values : new Float32Array(raw.values), leaves : [] });',
	'		v.render();',
	'		return { cost : cost, ms : performance.now() - t0 };',
	'	},',
	'	camera(name, c) { views[name].camera(c); views[name].render(); },',
	'	image(name, output) {',
	'		const im = views[name].image(output);',
	'		let s = "";',
	'		for (let i = 0; i < im.data.length; i += 0x8000) s += String.fromCharCode(...im.data.subarray(i, i + 0x8000));',
	'		return { width : im.width, height : im.height, data : btoa(s) };',
	'	},',
	'};',
].join('\n');
var bundleRayPage = function (dir, view) {
	var esbuild = require('esbuild');
	var out = esbuild.buildSync({ stdin : { contents : RAY_PAGE, resolveDir : path.join(ROOT, 'packages', 'draw-three', 'test'), loader : 'ts', sourcefile : 'ray-preview-page.ts' },
		// (the package declares no side effects, which would drop the preview page imported for its own: kept)
		bundle : true, format : 'iife', write : false, logLevel : 'error', target : 'es2020', ignoreAnnotations : true });
	var file = path.join(dir, 'preview.html');
	fs.writeFileSync(file, '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:' + view.background + '}#host{width:' + view.width + 'px;height:' + view.height + 'px;position:relative}</style></head>' +
		'<body><div id="host"></div><script>' + out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script') + '</script></body></html>');
	return url.pathToFileURL(file).href;
};
var doc = function () { return JSON.parse(fs.readFileSync(path.join(ROOT, HOLES), 'utf8')); };
var arr = function (a) { return Array.from(a); };

// a plan as JSON for the page, with the meshes the page does not have yet
var sent = { preview : new Set(), exact : new Set() };
var rawOf = function (name, plan) {
	var meshes = {};
	plan.leaves.forEach(function (l) {
		if (sent[name].has(l.meshKey)) return;
		sent[name].add(l.meshKey);
		meshes[l.meshKey] = { positions : arr(l.mesh.positions), normals : arr(l.mesh.normals), indices : arr(l.mesh.indices) };
	});
	return { key : plan.key, glsl : plan.glsl, rows : arr(plan.rows), values : arr(plan.values), meshes : meshes,
		leaves : plan.leaves.map(function (l) { return { name : l.name, meshKey : l.meshKey, matrix : arr(l.matrix), scale : l.scale, taper : l.taper }; }) };
};
// the views drawn by the ray caster (the others by display meshes)
var RAY = { preview : true };
var api = function (name) { return RAY[name] ? 'window.ray' : 'window.preview'; };
var update = function (name, plan) {
	var raw = RAY[name] ? { key : plan.key, glsl : plan.glsl, trace : plan.trace, rows : arr(plan.rows), values : arr(plan.values) } : rawOf(name, plan);
	return page.value(api(name) + '.update(' + JSON.stringify(name) + ',' + JSON.stringify(raw) + ')');
};
var camera = function (name, cam) { return page.value(api(name) + '.camera(' + JSON.stringify(name) + ',' + JSON.stringify(cam) + ')'); };
var image = async function (name, output) {
	var r = await page.value(api(name) + '.image(' + JSON.stringify(name) + ',' + JSON.stringify(output) + ')');
	return { width : r.width, height : r.height, data : new Uint8Array(Buffer.from(r.data, 'base64')) };
};

// the exact part of an output: its view mesh, as the editor draws it, as a plan of one mesh
var exactOf = async function (output, n) {
	var replies = await lib.EngineClient.local().view('v').run({ doc : doc(), output : output });
	var result = replies.find(function (r) { return r.kind == 'result'; }), refine = replies.find(function (r) { return r.kind == 'refine' && r.scene != null; });
	var part = lib.Scenes.parts((refine || result).scene)[0];
	return lib.PreviewPlans.ofMesh('exact ' + n, { positions : part.vertices.position, normals : part.vertices.normal, indices : part.index });
};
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
	var P = read(a), E = read(b);
	// the exact picture's edges: where coverage changes, or the normal turns by more than CREASE between neighbours
	var edge = new Uint8Array(n);
	for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
		var i = y * W + x;
		for (var dy = -1; dy <= 1 && !edge[i]; dy++) for (var dx = -1; dx <= 1; dx++) {
			var X = x + dx, Y = y + dy;
			if ((dx == 0 && dy == 0) || X < 0 || Y < 0 || X >= W || Y >= H) continue;
			var j = Y * W + X;
			if (E.covered[i] != E.covered[j] || (E.covered[i] && angle(E.normal, i, E.normal, j) > CREASE)) { edge[i] = 1; break; }
		}
	}
	var part = 0, differing = 0, offEdge = 0, cover = 0, deep = 0, turned = 0, mark = new Uint8Array(n);
	for (y = 0; y < H; y++) for (x = 0; x < W; x++) {
		i = y * W + x;
		if (E.covered[i]) part++;
		if (!E.covered[i] && !P.covered[i]) continue;
		var why = E.covered[i] != P.covered[i] ? 'cover' : Math.abs(E.depth[i] - P.depth[i]) > DEPTH ? 'deep' : angle(E.normal, i, P.normal, i) > ANGLE ? 'turned' : null;
		if (why == null) continue;
		differing++;
		if (why == 'cover') cover++; else if (why == 'deep') deep++; else turned++;
		var near = false;
		for (dy = -2; dy <= 2 && !near; dy++) for (dx = -2; dx <= 2; dx++) {
			X = x + dx; Y = y + dy;
			if (X >= 0 && Y >= 0 && X < W && Y < H && edge[Y * W + X]) { near = true; break; }
		}
		mark[i] = near ? 1 : 2;
		if (!near) offEdge++;
	}
	return { part : part, differing : differing, offEdge : offEdge, cover : cover, deep : deep, turned : turned, mark : mark };
};

// the pictures of a setting, when PREVIEW_SPEC_OUT names a folder (the check page reads them): the preview as the owner
// sees it, the exact part, and the exact part with the differing pixels in red
var save = async function (output, r) {
	var o = process.env.PREVIEW_SPEC_OUT;
	if (!o) return;
	fs.mkdirSync(o, { recursive : true });
	var p = await image('preview', 'shaded'), e = await image('exact', 'shaded'), d = Buffer.from(e.data);
	for (var i = 0; i < W * H; i++) if (r.mark[i]) { d[4 * i] = 255; d[4 * i + 1] = 0; d[4 * i + 2] = 0; }
	fs.writeFileSync(path.join(o, output + '.preview.png'), png.encode({ width : W, height : H, rgba : Buffer.from(p.data) }));
	fs.writeFileSync(path.join(o, output + '.exact.png'), png.encode({ width : W, height : H, rgba : Buffer.from(e.data) }));
	fs.writeFileSync(path.join(o, output + '.diff.png'), png.encode({ width : W, height : H, rgba : d }));
	// what the check page's band reads first (scripts/check-page/build.mjs `previewBand`): the settings in order, the
	// pictures' size and the rule's limits
	fs.writeFileSync(path.join(o, 'run.json'), JSON.stringify({ spec : 'test/testPreviewDraw.cjs', settings : SETTINGS, width : W, height : H, depth : DEPTH, angle : ANGLE, limit : LIMIT }));
	fs.writeFileSync(path.join(o, output + '.json'), JSON.stringify({ output : output, part : r.part, differing : r.differing, offEdge : r.offEdge, cover : r.cover, deep : r.deep, turned : r.turned }));
};

describe('the GPU preview draws the part before it is computed (#497)', function () {
	this.timeout(budget(300000));

	before(async function () {
		png = await import(url.pathToFileURL(path.join(ROOT, 'scripts', 'check-page', 'png.mjs')).href);
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-preview-'));
		pageUrl = bundleRayPage(dir, { width : W, height : 2 * H, background : '#fff' });
		browser = await chrome.chrome();
		page = await chrome.page(browser, pageUrl);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : 2 * H, deviceScaleFactor : 1, mobile : false });
		// the preview dimmed, as the owner sees it; the exact part at full colour
		var vectors = await page.value('window.ray.make("preview",' + W + ',' + H + ',0.6)');
		(await page.value('window.preview.make("exact",' + W + ',' + H + ',1)')).should.be.aboveOrEqual(224);
		vectors.should.be.aboveOrEqual(224);
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	it('at 5 settings of the batten bracket, the preview and the exact part differ on under 0.5 % of the part\'s pixels, all within 2 px of an edge @slow', async function () {
		var g = new lib.Graph(), plan = null;
		for (var s = 0; s < SETTINGS.length; s++) {
			var output = SETTINGS[s];
			var tree = g.previewTree(doc(), { output : output });
			plan = lib.PreviewPlans.plan(tree, { tolerance : 0.01, previous : plan == null ? undefined : plan, trace : true });
			should(plan.unsupported).equal(undefined);
			var exact = await exactOf(output, s), cam = cameraFor(exact.leaves[0].mesh.positions);
			var cost = await update('preview', plan);
			await update('exact', exact);
			await camera('preview', cam);
			await camera('exact', cam);
			var r = compare(cam, { depth : await image('preview', 'depth'), normal : await image('preview', 'normal') }, { depth : await image('exact', 'depth'), normal : await image('exact', 'normal') });
			await save(output, r);
			console.log('      ' + output + ': the part covers ' + r.part + ' pixels; ' + r.differing + ' differ (' + (100 * r.differing / r.part).toFixed(3) + ' %: ' + r.cover + ' covered by one only, '
				+ r.deep + ' deeper than ' + DEPTH + ' mm, ' + r.turned + ' turned more than ' + ANGLE + ' degrees), ' + r.offEdge + ' further than 2 px from an edge; the update cost "' + cost.cost + '"');
			r.part.should.be.above(20000);
			(r.differing / r.part).should.be.below(LIMIT);
			r.offEdge.should.equal(0);
			// the first plan builds the program; the next ones keep it (the same tree, and a ray caster uploads no mesh): numbers alone
			cost.cost.should.equal(s == 0 ? 'program' : 'uniforms');
		}
	});

	it('a second mesh given under the name of the first is the one drawn, and the same mesh given again is not uploaded again @slow', async function () {
		// a mesh in the model's frame: a canonical shape's display mesh, placed
		var meshOf = function (shape) {
			var leaf = lib.PreviewPlans.plan({ leaves : [ { name : 'a', shape : shape, matrix : lib.Canonical.IDENTITY } ], form : 0 }, { tolerance : 0.01 }).leaves[0];
			return { positions : new Float32Array(lib.PreviewPlans.vertices(leaf)), normals : leaf.mesh.normals, indices : leaf.mesh.indices };
		};
		var small = meshOf({ kind : 'box', min : [-10, -10, -10], max : [10, 10, 10] }), large = meshOf({ kind : 'box', min : [-30, -30, -30], max : [30, 30, 30] });
		var cam = { position : [200, 150, 120], target : [0, 0, 0], near : 50, far : 500 };
		var covered = async function () { var im = await image('exact', 'depth'), c = 0; for (var i = 3; i < im.data.length; i += 4) if (im.data[i] > 0) c++; return c; };
		await update('exact', lib.PreviewPlans.ofMesh('part', small));
		await camera('exact', cam);
		var first = await covered();
		var second = await update('exact', lib.PreviewPlans.ofMesh('part', large)), then = await covered();
		var third = await update('exact', lib.PreviewPlans.ofMesh('part', { positions : large.positions.slice(), normals : large.normals.slice(), indices : large.indices.slice() })), again = await covered();
		console.log('      a box of 20 mm covers ' + first + ' pixels; a box of 60 mm under the same name covers ' + then + ' (the update cost "' + second.cost + '"); given again, ' + again + ' ("' + third.cost + '")');
		first.should.be.above(1000);
		// three times the size from the same camera: about nine times the pixels (more, being nearer the eye)
		then.should.be.above(8 * first);
		second.cost.should.equal('meshes');
		again.should.equal(then);
		third.cost.should.equal('uniforms');
	});

	it('a slider that changes sizes alone (the screw holes\' diameter) updates uniforms only, and the picture follows it @slow', async function () {
		var g = new lib.Graph(), at = function (hole) { return g.previewTree(doc(), { output : 't4', set : { hole : hole } }); };
		var first = lib.PreviewPlans.plan(at(4.5), { tolerance : 0.01, trace : true });
		var exact = await exactOf('t4', 'hole'), cam = cameraFor(exact.leaves[0].mesh.positions);
		await update('preview', first);
		await camera('preview', cam);
		var count = async function () { var im = await image('preview', 'depth'), c = 0; for (var i = 3; i < im.data.length; i += 4) if (im.data[i] > 0) c++; return c; };
		var before = await count(), plan = first, costs = [], ms = [];
		// the slider dragged from 4.5 to 7 mm in 10 steps
		for (var k = 1; k <= 10; k++) {
			plan = lib.PreviewPlans.plan(at(4.5 + 0.25 * k), { tolerance : 0.01, previous : plan, trace : true });
			var r = await update('preview', plan);
			costs.push(r.cost); ms.push(r.ms);
		}
		var after = await count();
		console.log('      10 steps of the hole\'s diameter: every update cost "' + costs[0] + '"; ' + (ms.reduce(function (a, b) { return a + b; }) / ms.length).toFixed(1)
			+ ' ms to take a plan and submit a frame on SwiftShader (a CPU, and the frame is not waited for: not the owner\'s frame time); the part covers ' + before + ' pixels at 4.5 mm and ' + after + ' at 7 mm');
		costs.should.eql(costs.map(function () { return 'uniforms'; }));
		// wider holes show more of what is behind the part: at this camera it covers fewer pixels
		after.should.be.below(before - 50);
	});
});
