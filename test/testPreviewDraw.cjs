// gate:fast draws: packages/draw-three/ src/model/Canonical.ts src/model/PreviewPlans.ts src/model/Model.ts scripts/check-page/png.mjs test/support/chrome.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path'), url = require('url');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pixels = require('./support/previewPixels.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');

// The GPU preview in the browser (#497): the batten bracket fixture's operands drawn by `createPreview` (WebGL 2, in
// headless Chrome on SwiftShader) beside the exact part's view mesh drawn by the same pass, from the same camera, at 5
// settings. The pictures compared are data pictures (the depth and the outward normal of each pixel), so that what is
// counted is geometry, not shading. Timings are printed and not judged: SwiftShader is a CPU, not the owner's GPU.

var ROOT = path.join(__dirname, '..');
var W = 800, H = 600;
var HOLES = 'test/fixtures/batten-bracket-holes.graph.json';
var SETTINGS = ['t2', 't5', 't8', 'rw2', 'L60'];
// the pixel rule of the band (DEPTH, ANGLE, LIMIT and the edges): test/support/previewPixels.cjs
var DEPTH = pixels.DEPTH, ANGLE = pixels.ANGLE, LIMIT = pixels.LIMIT;
var cameraFor = pixels.cameraFor;
var png, dir, browser, page, pageUrl;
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
var update = function (name, plan) { return page.value('window.preview.update(' + JSON.stringify(name) + ',' + JSON.stringify(rawOf(name, plan)) + ')'); };
var image = async function (name, output) {
	var r = await page.value('window.preview.image(' + JSON.stringify(name) + ',' + JSON.stringify(output) + ')');
	return { width : r.width, height : r.height, data : new Uint8Array(Buffer.from(r.data, 'base64')) };
};

// the exact part of an output: its view mesh, as the editor draws it, as a plan of one mesh
var exactOf = async function (output, n) {
	var replies = await lib.EngineClient.local().view('v').run({ doc : doc(), output : output });
	var result = replies.find(function (r) { return r.kind == 'result'; }), refine = replies.find(function (r) { return r.kind == 'refine' && r.scene != null; });
	var part = lib.Scenes.parts((refine || result).scene)[0];
	return lib.PreviewPlans.ofMesh('exact ' + n, { positions : part.vertices.position, normals : part.vertices.normal, indices : part.index });
};
// the two views' data pictures compared, pixel by pixel
var compare = pixels.compare;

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
		pageUrl = pages.bundle('preview.ts', dir, 'preview', { width : W, height : 2 * H, background : '#fff' });
		browser = await chrome.chrome();
		page = await chrome.page(browser, pageUrl);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : 2 * H, deviceScaleFactor : 1, mobile : false });
		// the preview dimmed, as the owner sees it; the exact part at full colour
		var vectors = await page.value('window.preview.make("preview",' + W + ',' + H + ',0.6)');
		await page.value('window.preview.make("exact",' + W + ',' + H + ',1)');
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
			plan = lib.PreviewPlans.plan(tree, { tolerance : 0.01, previous : plan == null ? undefined : plan });
			should(plan.unsupported).equal(undefined);
			var exact = await exactOf(output, s), cam = cameraFor(exact.leaves[0].mesh.positions);
			var cost = await update('preview', plan);
			await update('exact', exact);
			await page.value('window.preview.camera("preview",' + JSON.stringify(cam) + ')');
			await page.value('window.preview.camera("exact",' + JSON.stringify(cam) + ')');
			var r = compare(cam, { depth : await image('preview', 'depth'), normal : await image('preview', 'normal') }, { depth : await image('exact', 'depth'), normal : await image('exact', 'normal') });
			await save(output, r);
			console.log('      ' + output + ': the part covers ' + r.part + ' pixels; ' + r.differing + ' differ (' + (100 * r.differing / r.part).toFixed(3) + ' %: ' + r.cover + ' covered by one only, '
				+ r.deep + ' deeper than ' + DEPTH + ' mm, ' + r.turned + ' turned more than ' + ANGLE + ' degrees), ' + r.offEdge + ' further than 2 px from an edge; the update cost "' + cost.cost + '"');
			r.part.should.be.above(20000);
			(r.differing / r.part).should.be.below(LIMIT);
			r.offEdge.should.equal(0);
			// the first plan builds the program; the next ones keep it (the same tree), and upload a prism's mesh at most
			cost.cost.should.equal(s == 0 ? 'program' : 'meshes');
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
		await page.value('window.preview.camera("exact",' + JSON.stringify(cam) + ')');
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
		var first = lib.PreviewPlans.plan(at(4.5), { tolerance : 0.01 });
		sent.preview = new Set();
		var exact = await exactOf('t4', 'hole'), cam = cameraFor(exact.leaves[0].mesh.positions);
		await update('preview', first);
		await page.value('window.preview.camera("preview",' + JSON.stringify(cam) + ')');
		var count = async function () { var im = await image('preview', 'depth'), c = 0; for (var i = 3; i < im.data.length; i += 4) if (im.data[i] > 0) c++; return c; };
		var before = await count(), plan = first, costs = [], ms = [];
		// the slider dragged from 4.5 to 7 mm in 10 steps
		for (var k = 1; k <= 10; k++) {
			plan = lib.PreviewPlans.plan(at(4.5 + 0.25 * k), { tolerance : 0.01, previous : plan });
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
