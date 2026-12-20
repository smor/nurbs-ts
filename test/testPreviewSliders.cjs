// gate:fast draws: packages/draw-three/ src/model/Canonical.ts src/model/PreviewPlans.ts src/model/Model.ts src/model/Graph.ts editor/samples/ test/support/chrome.cjs test/support/previewPixels.cjs
var should = require('should');
var fs = require('fs'), os = require('os'), path = require('path');
var lib = require('../dist/index.js');
var chrome = require('./support/chrome.cjs');
var budget = require('./support/budget.cjs');
var pixels = require('./support/previewPixels.cjs');
var pages = require('../packages/draw-three/test/support/pages.cjs');

// The GPU preview follows every slider of the samples (#557). The owner dragged the wall bracket's Thickness and saw the
// preview lose the front of the base and the lip, and its bottom: those are faces two boxes of the union share, which the
// shader dropped on both boxes. For each editor sample whose part has a preview, and each of its sliders (a number with a
// range in `view.params`), at the range's two ends and its middle: the preview reached by dragging the slider there (one
// view, plan after plan, as the editor's `gpuPreview` updates it) draws the same picture as a fresh preview made at that
// value, and both lie on the exact part's view mesh within the pixel rules of the GPU preview band
// (test/support/previewPixels.cjs). Drawn in headless Chrome on SwiftShader; the pictures are data pictures (depth and
// outward normal per pixel), so that geometry is compared, not shading.

var ROOT = path.join(__dirname, '..');
var SAMPLES = 'editor/samples';
/** The pictures' size, the band's (test/testPreviewDraw.cjs). */
var W = 800, H = 600;
/** How many plans a drag passes through on its way from one value to the next, the last one at the value. */
var STEPS = 4;
/** The view's tolerance, the editor's (editor/gpuPreview.ts PREVIEW_TOLERANCE). */
var TOLERANCE = 0.01;
/** The test page's vertical field of view, in degrees (packages/draw-three/test/preview.ts). */
var FOV = 35;
/**
 * The depth step that makes an edge of the exact picture, as a number of pixels' widths at the camera's target. Besides
 * the band's edges (coverage, a crease of the normal), a face that hides a parallel one further back has an edge where the
 * depth jumps: the wall bracket's lip, whose top's back edge lies over the base's top, both facing up, 8 to 21 mm apart
 * there. Across one pixel, a face seen at up to 84 degrees from its normal moves in depth by tan 84 = 9.5 pixels'
 * widths; a step over 10 is an edge.
 */
var JUMP_PIXELS = 10;

var arr = function (a) { return Array.from(a); };
var read = function (file) { return JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8')); };

// every sample document under editor/samples, by its path from the root
var samples = function (dir) {
	var out = [];
	fs.readdirSync(path.join(ROOT, dir), { withFileTypes : true }).forEach(function (e) {
		var p = dir + '/' + e.name;
		if (e.isDirectory()) out = out.concat(samples(p)); else if (e.name.endsWith('.graph.json')) out.push(p);
	});
	return out.sort();
};
// the outputs of the samples that have a preview, each with its sliders: [{ file, output, sliders : [{ id, min, max, value }] }]
var CASES = [];
samples(SAMPLES).forEach(function (file) {
	var doc = read(file), params = (doc.view && doc.view.params) || {};
	Object.keys(doc.outputs || {}).forEach(function (output) {
		var tree = new lib.Graph().previewTree(doc, { output : output });
		if (tree.unsupported != null) return;
		var sliders = Object.keys(params).filter(function (id) {
			var m = params[id], n = doc.nodes[id];
			return n != null && n.type == 'number' && typeof n.in.value == 'number' && m.kind == null && typeof m.min == 'number' && typeof m.max == 'number';
		}).map(function (id) { return { id : id, min : params[id].min, max : params[id].max, value : doc.nodes[id].in.value }; });
		CASES.push({ file : file, output : output, sliders : sliders });
	});
});

describe('the GPU preview follows every slider of the samples, and lies on the exact part (#557)', function () {
	this.timeout(budget(600000));
	var dir, browser, page, sent = {};

	before(async function () {
		dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nurbs-preview-sliders-'));
		var pageUrl = pages.bundle('preview.ts', dir, 'preview', { width : W, height : 3 * H, background : '#fff' });
		browser = await chrome.chrome();
		page = await chrome.page(browser, pageUrl);
		await page.send('Emulation.setDeviceMetricsOverride', { width : W, height : 3 * H, deviceScaleFactor : 1, mobile : false });
	});
	after(async function () {
		if (browser) await chrome.close(browser);
		if (dir) fs.rmSync(dir, { recursive : true, force : true });
	});

	var make = function (name) { sent[name] = new Set(); return page.value('window.preview.make(' + JSON.stringify(name) + ',' + W + ',' + H + ',1)'); };
	var drop = function (name) { return page.value('window.preview.drop(' + JSON.stringify(name) + ')'); };
	// a plan given to a view, with the meshes the view does not have yet
	var update = function (name, plan) {
		var meshes = {};
		plan.leaves.forEach(function (l) {
			if (sent[name].has(l.meshKey)) return;
			sent[name].add(l.meshKey);
			meshes[l.meshKey] = { positions : arr(l.mesh.positions), normals : arr(l.mesh.normals), indices : arr(l.mesh.indices) };
		});
		var raw = { key : plan.key, glsl : plan.glsl, rows : arr(plan.rows), values : arr(plan.values), meshes : meshes,
			leaves : plan.leaves.map(function (l) { return { name : l.name, meshKey : l.meshKey, matrix : arr(l.matrix), scale : l.scale, taper : l.taper }; }) };
		return page.value('window.preview.update(' + JSON.stringify(name) + ',' + JSON.stringify(raw) + ')');
	};
	var image = async function (name, output) {
		var r = await page.value('window.preview.image(' + JSON.stringify(name) + ',' + JSON.stringify(output) + ')');
		return { width : r.width, height : r.height, data : new Uint8Array(Buffer.from(r.data, 'base64')) };
	};
	var pictures = async function (name, cam) {
		await page.value('window.preview.camera(' + JSON.stringify(name) + ',' + JSON.stringify(cam) + ')');
		return { depth : await image(name, 'depth'), normal : await image(name, 'normal') };
	};
	var differ = function (a, b) {
		var n = 0;
		for (var i = 0; i < a.data.length; i += 4) if (a.data[i] != b.data[i] || a.data[i + 1] != b.data[i + 1] || a.data[i + 2] != b.data[i + 2] || a.data[i + 3] != b.data[i + 3]) n++;
		return n;
	};
	// the exact part at the values: its view mesh, as the editor draws it, as a plan of one mesh
	var exactOf = async function (doc, output, n) {
		var replies = await lib.EngineClient.local().view('v').run({ doc : doc, output : output });
		var result = replies.find(function (r) { return r.kind == 'result'; }), refine = replies.find(function (r) { return r.kind == 'refine' && r.scene != null; });
		should(result.ok).equal(true, String(result.error));
		var part = lib.Scenes.parts((refine || result).scene)[0];
		return lib.PreviewPlans.ofMesh('exact ' + n, { positions : part.vertices.position, normals : part.vertices.normal, indices : part.index });
	};

	it('finds the wall bracket among the samples with a preview, with its six sliders', function () {
		var wall = CASES.filter(function (c) { return c.file == SAMPLES + '/wall-bracket.graph.json'; })[0];
		should.exist(wall);
		wall.sliders.map(function (s) { return s.id; }).should.eql([ 'width', 'depth', 'height', 't', 'lip_h', 'notch_w' ]);
	});

	CASES.forEach(function (c) {
		c.sliders.forEach(function (s) {
			var mid = (s.min + s.max) / 2, targets = [ s.min, mid, s.max ];
			it(c.file + ' (' + c.output + '): ' + s.id + ' dragged to ' + targets.join(', ') + ' draws the fresh preview\'s picture, on the exact part @slow', async function () {
				var doc = read(c.file), g = new lib.Graph();
				var docAt = function (v) { var d = JSON.parse(JSON.stringify(doc)); d.nodes[s.id].in.value = v; return d; };
				var planAt = function (v, previous) {
					var p = lib.PreviewPlans.plan(g.previewTree(docAt(v), { output : c.output }), { tolerance : TOLERANCE, previous : previous });
					should(p.unsupported).equal(undefined, s.id + ' = ' + v + ': ' + p.unsupported);
					return p;
				};
				await make('drag'); await make('exact');
				// the drag begins at the document's value
				var plan = planAt(s.value), at = s.value;
				(await update('drag', plan)).cost.should.equal('program');
				for (var k = 0; k < targets.length; k++) {
					var v = targets[k];
					for (var i = 1; i <= STEPS; i++) {
						plan = planAt(i == STEPS ? v : at + (v - at) * i / STEPS, plan);
						await update('drag', plan);
					}
					at = v;
					var exact = await exactOf(docAt(v), c.output, s.id + ' ' + v), cam = pixels.cameraFor(exact.leaves[0].mesh.positions);
					await update('exact', exact);
					await make('fresh');
					await update('fresh', lib.PreviewPlans.plan(new lib.Graph().previewTree(docAt(v), { output : c.output }), { tolerance : TOLERANCE }));
					var dragged = await pictures('drag', cam), fresh = await pictures('fresh', cam), part = await pictures('exact', cam);
					await drop('fresh');
					var width = 2 * lib.Vec.dist(cam.position, cam.target) * Math.tan(FOV * Math.PI / 360) / H, rule = { jump : JUMP_PIXELS * width };
					var r = pixels.compare(cam, dragged, part, rule), f = pixels.compare(cam, fresh, part, rule);
					var same = { depth : differ(dragged.depth, fresh.depth), normal : differ(dragged.normal, fresh.normal) };
					console.log('      ' + s.id + ' = ' + v + ': the part covers ' + r.part + ' pixels; the dragged preview differs from the exact part on ' + r.differing + ' (' + r.cover + ' covered by one only, '
						+ r.deep + ' deeper, ' + r.turned + ' turned; ' + r.offEdge + ' off an edge), the fresh one on ' + f.differing + '; dragged and fresh differ on ' + same.depth + ' depth and ' + same.normal + ' normal pixels');
					same.should.eql({ depth : 0, normal : 0 }, s.id + ' = ' + v + ': the dragged preview draws the fresh one\'s picture');
					r.part.should.be.above(5000);
					[ r, f ].forEach(function (x, j) {
						var which = (j == 0 ? 'the dragged' : 'the fresh') + ' preview at ' + s.id + ' = ' + v;
						(x.differing / x.part).should.be.below(pixels.LIMIT, which + ': ' + x.differing + ' of ' + x.part + ' pixels differ from the exact part');
						x.offEdge.should.equal(0, which + ': pixels that differ further than 2 px from an edge');
					});
				}
				await drop('drag'); await drop('exact');
			});
		});
	});
});
